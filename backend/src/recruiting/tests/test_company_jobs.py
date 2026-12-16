from datetime import timedelta
from unittest import mock

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from jobs.tests.factories import JobFactory
from recruiting.models import Application, JobClaim, RecruiterProfile
from recruiting.services import company_search
from recruiting.services.company import normalize_company_name, same_company
from recruiting.tasks import scrape_company_jobs
from recruiting.tests.factories import CandidateFactory, OwnJobFactory, RecruiterFactory
from users.tests.test_email_codes_api import inline_mail  # noqa: F401 (fixture)

pytestmark = pytest.mark.django_db

STATUS = '/api/recruiting/company-jobs/status/'
REFRESH = '/api/recruiting/company-jobs/refresh/'
CLAIMS = '/api/recruiting/claims/'


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def company_job(name, **kw):
    from jobs.models import Company
    company, _ = Company.objects.get_or_create(name=name, defaults={'logo_letter': name[:1]})
    return JobFactory(company=company, **kw)


@pytest.mark.parametrize('raw,expected', [
    ('Nordwave Software Sp. z o.o.', 'nordwave software'),
    ('„Nordwave Software” sp.z o.o.', 'nordwave software'),
    ('NORDWAVE SOFTWARE S.A.', 'nordwave software'),
    ('Acme Ltd', 'acme'),
    ('Acme Sp. k.', 'acme'),
    ('Visa', 'visa'),
])
def test_normalize_company_name(raw, expected):
    assert normalize_company_name(raw) == expected


def test_same_company():
    assert same_company('Nordwave', 'Nordwave Software Sp. z o.o.')
    assert not same_company('Nordwave', 'Nordwavex Labs')
    assert not same_company('Acme', 'Acmeco')
    assert not same_company('', 'Acme')


@pytest.fixture
def recruiter():
    return RecruiterFactory(company_name='Nordwave Software')


@pytest.fixture
def stored_jobs():
    return {
        'a': company_job('Nordwave Software Sp. z o.o.'),
        'b': company_job('NORDWAVE SOFTWARE S.A.'),
        'other': company_job('Nordwavex Labs'),
        'closed': company_job('Nordwave Software', is_active=False),
    }


def test_task_scrapes_both_portals_and_creates_pending_claims(recruiter, stored_jobs):
    with mock.patch('jobs.theprotocol_scraper.TheProtocolScraper.scrape_single_kw') as tp, \
            mock.patch('jobs.scraper.PracaPlScraper.scrape_single_kw') as pp:
        scrape_company_jobs(recruiter.pk, False)
    tp.assert_called_once_with('Nordwave Software')
    pp.assert_called_once_with('Nordwave Software')
    claims = JobClaim.objects.filter(recruiter=recruiter.user)
    assert {c.job_id for c in claims} == {stored_jobs['a'].id, stored_jobs['b'].id}
    assert all(c.status == 'pending' and not c.is_new for c in claims)
    recruiter.refresh_from_db()
    assert recruiter.company_scrape_status == 'completed'
    assert recruiter.scrape_finished_at is not None


def test_refresh_marks_only_new_jobs_and_keeps_decisions(recruiter, stored_jobs):
    with mock.patch('jobs.theprotocol_scraper.TheProtocolScraper.scrape_single_kw'), \
            mock.patch('jobs.scraper.PracaPlScraper.scrape_single_kw'):
        scrape_company_jobs(recruiter.pk, False)
        JobClaim.objects.filter(job=stored_jobs['a']).update(status='rejected')
        fresh = company_job('Nordwave Software')
        scrape_company_jobs(recruiter.pk, True)
    claims = {c.job_id: c for c in JobClaim.objects.filter(recruiter=recruiter.user)}
    assert len(claims) == 3
    assert claims[stored_jobs['a'].id].status == 'rejected'
    assert claims[fresh.id].is_new is True and claims[stored_jobs['b'].id].is_new is False


def test_both_scrapers_crash_and_nothing_found_is_failed(recruiter):
    with mock.patch('jobs.theprotocol_scraper.TheProtocolScraper.scrape_single_kw', side_effect=RuntimeError), \
            mock.patch('jobs.scraper.PracaPlScraper.scrape_single_kw', side_effect=RuntimeError):
        scrape_company_jobs(recruiter.pk, False)
    recruiter.refresh_from_db()
    assert recruiter.company_scrape_status == 'failed'


def test_verify_email_starts_search(inline_mail, stored_jobs, django_capture_on_commit_callbacks):  # noqa: F811
    with inline_mail.capture():
        resp = APIClient().post('/api/recruiting/register/', {
            'email': 'anna@nordwave.pl', 'password': 'nextstep123', 'name': 'Anna',
            'company_name': 'Nordwave Software'}, format='json')
    user_id = resp.json()['user']['id']
    client = client_for(RecruiterProfile.objects.get(user_id=user_id).user)
    with mock.patch('recruiting.tasks.scrape_company_jobs.apply_async') as dispatch, \
            django_capture_on_commit_callbacks(execute=True):
        verify = client.post('/api/recruiting/verify-email/', {'code': inline_mail.last_code()}, format='json')
    assert verify.json()['user']['recruiter']['company_scrape_status'] == 'pending'
    profile = RecruiterProfile.objects.get(user_id=user_id)
    dispatch.assert_called_once()
    assert dispatch.call_args.kwargs['args'] == (profile.pk, False)
    assert profile.last_refresh_at is None  # the first search does not start a cooldown


def test_without_broker_stored_jobs_are_matched_inline(recruiter, stored_jobs, django_capture_on_commit_callbacks):
    client = client_for(recruiter.user)
    with mock.patch('recruiting.tasks.scrape_company_jobs.apply_async', side_effect=OSError('no broker')), \
            django_capture_on_commit_callbacks(execute=True):
        resp = client.post(REFRESH)
    assert resp.status_code == 202
    status_data = client.get(STATUS).json()
    assert status_data['status'] == 'completed'
    assert status_data['pending_claims'] == 2
    assert status_data['has_vacancies'] is True


def test_refresh_rules(recruiter, django_capture_on_commit_callbacks):
    client = client_for(recruiter.user)
    with mock.patch('recruiting.tasks.scrape_company_jobs.apply_async'), \
            django_capture_on_commit_callbacks(execute=True):
        first = client.post(REFRESH)
        running = client.post(REFRESH)
    assert first.status_code == 202 and first.json() == {'status': 'pending'}
    assert running.status_code == 202  # already running: no second search

    RecruiterProfile.objects.filter(pk=recruiter.pk).update(company_scrape_status='completed')
    cooldown = client.post(REFRESH)
    assert cooldown.status_code == 429
    assert cooldown.json()['code'] == 'refresh_cooldown'
    assert 0 < cooldown.json()['retry_after'] <= 300
    assert client.get(STATUS).json()['refresh_available_in'] > 0

    RecruiterProfile.objects.filter(pk=recruiter.pk).update(last_refresh_at=timezone.now() - timedelta(seconds=301))
    with mock.patch('recruiting.tasks.scrape_company_jobs.apply_async'), \
            django_capture_on_commit_callbacks(execute=True):
        assert client.post(REFRESH).status_code == 202


def test_stale_search_reports_failed_and_can_restart(recruiter, django_capture_on_commit_callbacks):
    RecruiterProfile.objects.filter(pk=recruiter.pk).update(
        company_scrape_status='in_progress', scrape_started_at=timezone.now() - timedelta(hours=1))
    client = client_for(recruiter.user)
    assert client.get(STATUS).json()['status'] == 'failed'
    fresh_user = type(recruiter.user).objects.get(pk=recruiter.user_id)  # as a real request loads it
    assert client_for(fresh_user).get('/api/users/me/').json()['recruiter']['company_scrape_status'] == 'failed'
    with mock.patch('recruiting.tasks.scrape_company_jobs.apply_async'), \
            django_capture_on_commit_callbacks(execute=True):
        assert client.post(REFRESH).json() == {'status': 'pending'}


def test_refresh_forbidden_for_independent_and_unverified():
    indie = RecruiterFactory(kind='independent', company_name='')
    assert client_for(indie.user).post(REFRESH).status_code == 403
    unverified = RecruiterFactory(email_verified=False)
    resp = client_for(unverified.user).post(REFRESH)
    assert resp.status_code == 403 and resp.json()['code'] == 'email_not_verified'
    assert client_for(CandidateFactory().user).get(STATUS).status_code == 403


def test_claims_list_filter_and_decide(recruiter, stored_jobs):
    other = RecruiterFactory()
    for job in (stored_jobs['a'], stored_jobs['b']):
        JobClaim.objects.create(recruiter=recruiter.user, job=job)
    foreign = JobClaim.objects.create(recruiter=other.user, job=stored_jobs['a'])
    client = client_for(recruiter.user)

    listing = client.get(CLAIMS, {'status': 'pending'}).json()
    assert listing['count'] == 2
    first = listing['results'][0]
    assert set(first) == {'id', 'status', 'is_new', 'created_at', 'job'}
    assert first['job']['company']['name'].lower().startswith('nordwave')

    resp = client.patch(f'{CLAIMS}{first["id"]}/', {'status': 'confirmed'}, format='json')
    assert resp.status_code == 200 and resp.json()['status'] == 'confirmed'
    assert client.get(CLAIMS, {'status': 'pending'}).json()['count'] == 1
    assert client.patch(f'{CLAIMS}{first["id"]}/', {'status': 'mine'}, format='json').status_code == 400
    assert client.get(CLAIMS, {'status': 'mine'}).status_code == 400
    assert client.patch(f'{CLAIMS}{foreign.id}/', {'status': 'confirmed'}, format='json').status_code == 404


def test_has_vacancies_false_when_all_rejected(recruiter, stored_jobs):
    JobClaim.objects.create(recruiter=recruiter.user, job=stored_jobs['a'], status='rejected')
    me = client_for(recruiter.user).get('/api/users/me/').json()
    assert me['recruiter']['has_vacancies'] is False


def test_confirmed_job_is_owned_and_accepts_direct_applications(recruiter, stored_jobs):
    job = stored_jobs['a']
    claim = JobClaim.objects.create(recruiter=recruiter.user, job=job)
    rec_client = client_for(recruiter.user)
    cand = CandidateFactory(open_to_offers=False)
    cand_client = client_for(cand.user)

    # pending: not owned, no direct apply
    assert rec_client.get(f'/api/recruiting/jobs/{job.id}/candidates/').status_code == 404
    assert cand_client.get(f'/api/jobs/{job.id}/').json()['can_apply_direct'] is False
    assert cand_client.post('/api/recruiting/applications/', {'job': job.id}, format='json').status_code == 400

    claim.status = 'confirmed'
    claim.save()
    listed = [j for j in cand_client.get('/api/jobs/').json()['results'] if j['id'] == job.id]
    assert listed[0]['can_apply_direct'] is True
    assert cand_client.post('/api/recruiting/applications/', {'job': job.id}, format='json').status_code == 201
    data = rec_client.get(f'/api/recruiting/jobs/{job.id}/candidates/').json()
    assert [c['id'] for c in data['results']] == [cand.user_id]
    assert data['results'][0]['is_anonymous'] is False
    assert data['job']['original_url'] == job.original_url

    # the platform job of the same recruiter still counts too
    own = OwnJobFactory(posted_by=recruiter.user)
    Application.objects.create(job=own, candidate=CandidateFactory(open_to_offers=False).user)
    catalog = rec_client.get('/api/recruiting/candidates/', {'source': 'applied'}).json()
    assert catalog['count'] == 2


def test_unapproved_company_confirmed_jobs_are_not_owned(stored_jobs):
    """The company name is self-declared: until an admin approves it, a confirmed claim
    gives no access to applicants and opens no direct applications."""
    impostor = RecruiterFactory(company_name='Nordwave Software', email_domain='evil.pl', company_approved=False)
    job = stored_jobs['a']
    JobClaim.objects.create(recruiter=impostor.user, job=job, status='confirmed')
    cand_client = client_for(CandidateFactory(open_to_offers=False).user)
    rec_client = client_for(impostor.user)

    assert cand_client.get(f'/api/jobs/{job.id}/').json()['can_apply_direct'] is False
    assert rec_client.get(f'/api/recruiting/jobs/{job.id}/candidates/').status_code == 404
    assert rec_client.get(STATUS).json()['company_approved'] is False

    # an approved recruiter of the real company confirms the same job; the impostor still sees nothing
    real = RecruiterFactory(company_name='Nordwave Software')
    JobClaim.objects.create(recruiter=real.user, job=job, status='confirmed')
    assert cand_client.post('/api/recruiting/applications/', {'job': job.id}, format='json').status_code == 201
    assert rec_client.get(f'/api/recruiting/jobs/{job.id}/candidates/').status_code == 404
    applied = rec_client.get('/api/recruiting/candidates/', {'source': 'applied'}).json()
    assert applied['count'] == 0
    assert client_for(real.user).get(f'/api/recruiting/jobs/{job.id}/candidates/').json()['count'] >= 1


def test_revoking_approval_removes_access(recruiter, stored_jobs):
    job = stored_jobs['a']
    JobClaim.objects.create(recruiter=recruiter.user, job=job, status='confirmed')
    client = client_for(recruiter.user)
    assert client.get(f'/api/recruiting/jobs/{job.id}/candidates/').status_code == 200
    RecruiterProfile.objects.filter(pk=recruiter.pk).update(company_approved=False)
    assert client.get(f'/api/recruiting/jobs/{job.id}/candidates/').status_code == 404


def test_admin_approve_action_only_for_verified_company_recruiters(client):
    from users.tests.factories import UserFactory
    client.force_login(UserFactory(is_staff=True, is_superuser=True))
    admin_client = client
    pending = RecruiterFactory(company_approved=False)
    unverified = RecruiterFactory(company_approved=False, email_verified=False)
    indie = RecruiterFactory(company_approved=False, kind='independent', company_name='')
    resp = admin_client.post('/admin/recruiting/recruiterprofile/', {
        'action': 'approve_company', '_selected_action': [pending.pk, unverified.pk, indie.pk]})
    assert resp.status_code == 302
    assert list(RecruiterProfile.objects.filter(company_approved=True).values_list('pk', flat=True)) == [pending.pk]
