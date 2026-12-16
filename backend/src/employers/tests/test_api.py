import json
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from employers.models import CandidateMatch, EmployerProfile, Invitation
from employers.serializers import AI_DISCLAIMER
from employers.services.matching import recompute_matches
from employers.tests.factories import EmployerProfileFactory, LinkedJobFactory, UserProfileFactory
from jobs.serializers import JobSerializer
from jobs.tests.factories import CompanyFactory, JobFactory
from users.tests.factories import UserFactory

pytestmark = pytest.mark.django_db

DISPATCH = 'employers.views.dispatch_after_commit'


def api(user=None):
    client = APIClient()
    if user is not None:
        client.force_authenticate(user)
    return client


@pytest.fixture
def employer():
    return EmployerProfileFactory()


@pytest.fixture
def job(employer):
    return LinkedJobFactory(employer=employer, required_skills=['Python', 'Django'], nice_skills=[])


@pytest.fixture
def candidate():
    return UserProfileFactory(user__email='secret.person@example.com', user__username='secretuser',
                              user__first_name='Anna', user__last_name='Nowak',
                              cv_text='CV: ten tekst jest prywatny', salary=11111)


def candidates_url(job):
    return reverse('employer_candidates', args=[job.pk])


# --- registration / profile -------------------------------------------------

def test_register_with_account_type(client):
    resp = client.post(reverse('register'), {'username': 'boss', 'email': 'b@example.com',
                                             'password': 'StrongPass123!', 'account_type': 'employer'})
    assert resp.status_code == 201
    assert resp.json()['user']['account_type'] == 'employer'


def test_register_defaults_to_candidate(client):
    resp = client.post(reverse('register'), {'username': 'c', 'email': 'c@example.com',
                                             'password': 'StrongPass123!'})
    assert resp.json()['user']['account_type'] == 'candidate'


def test_register_rejects_unknown_account_type(client):
    resp = client.post(reverse('register'), {'username': 'c', 'email': 'c@example.com',
                                             'password': 'StrongPass123!', 'account_type': 'admin'})
    assert resp.status_code == 400


def test_create_employer_profile_is_pending_and_reuses_company():
    company = CompanyFactory(name='Acme')
    user = UserFactory()
    resp = api(user).post(reverse('employer_profile'), {'company_name': 'Acme'}, format='json')
    assert resp.status_code == 201
    assert resp.json()['status'] == 'pending'
    assert EmployerProfile.objects.get(user=user).company == company
    user.refresh_from_db()
    assert user.account_type == 'employer'
    assert api(user).get(reverse('employer_profile')).json()['company'] == 'Acme'


def test_get_employer_profile_missing_is_404():
    assert api(UserFactory()).get(reverse('employer_profile')).status_code == 404


def test_employer_profile_requires_auth():
    assert api().get(reverse('employer_profile')).status_code == 401


def test_settings_roundtrip_visible_to_employers():
    profile = UserProfileFactory(visible_to_employers=False)
    client = api(profile.user)
    resp = client.patch(reverse('save_settings'), {'visible_to_employers': True}, format='json')
    assert resp.status_code == 200 and resp.json()['visible_to_employers'] is True
    profile.refresh_from_db()
    assert profile.visible_to_employers is True


def test_login_returns_visible_to_employers(client):
    profile = UserProfileFactory(visible_to_employers=True, user__email='l@example.com')
    resp = client.post(reverse('login'), {'email': 'l@example.com', 'password': 'testpass123'})
    assert resp.json()['user']['visible_to_employers'] is True
    assert resp.json()['user']['account_type'] == 'candidate'


def test_profile_skills_are_normalized_on_save():
    profile = UserProfileFactory(skills=['ReactJS', 'react', 'TS'])
    profile.refresh_from_db()
    assert profile.skills == ['React', 'TypeScript']


# --- link / unlink -----------------------------------------------------------

def test_link_and_unlink_own_company_job(employer):
    job = JobFactory(company=employer.company)
    client = api(employer.user)
    with patch(DISPATCH):
        resp = client.post(reverse('employer_job_link', args=[job.pk]))
    assert resp.status_code == 200 and resp.json()['linked'] is True
    job.refresh_from_db()
    assert job.employer == employer

    resp = client.post(reverse('employer_job_unlink', args=[job.pk]))
    assert resp.status_code == 200 and resp.json()['linked'] is False
    job.refresh_from_db()
    assert job.employer is None


def test_unlink_deletes_cached_matches(employer, job, candidate):
    recompute_matches(job)
    assert CandidateMatch.objects.filter(job=job).exists()
    api(employer.user).post(reverse('employer_job_unlink', args=[job.pk]))
    assert not CandidateMatch.objects.filter(job=job).exists()


def test_cannot_link_job_of_other_company(employer):
    other_job = JobFactory(company=CompanyFactory())
    resp = api(employer.user).post(reverse('employer_job_link', args=[other_job.pk]))
    assert resp.status_code == 404
    other_job.refresh_from_db()
    assert other_job.employer is None


def test_cannot_link_job_already_linked_to_other_employer(employer):
    other = EmployerProfileFactory(company=employer.company)
    job = JobFactory(company=employer.company, employer=other)
    assert api(employer.user).post(reverse('employer_job_link', args=[job.pk])).status_code == 403


def test_cannot_unlink_other_employers_job(employer):
    other = EmployerProfileFactory(company=employer.company)
    job = JobFactory(company=employer.company, employer=other)
    assert api(employer.user).post(reverse('employer_job_unlink', args=[job.pk])).status_code == 403
    job.refresh_from_db()
    assert job.employer == other


def test_unverified_employer_cannot_link():
    pending = EmployerProfileFactory(status='pending')
    job = JobFactory(company=pending.company)
    assert api(pending.user).post(reverse('employer_job_link', args=[job.pk])).status_code == 403


def test_employer_jobs_list_shows_only_own_company(employer):
    mine = JobFactory(company=employer.company)
    JobFactory(company=CompanyFactory())
    resp = api(employer.user).get(reverse('employer_jobs'))
    assert [j['id'] for j in resp.json()['results']] == [mine.pk]


def test_employer_on_skillproof_flag(employer):
    plain = JobFactory()
    linked = JobFactory(company=employer.company, employer=employer)
    assert JobSerializer(plain).data['employer_on_skillproof'] is False
    assert JobSerializer(linked).data['employer_on_skillproof'] is True
    employer.status = 'pending'
    employer.save()
    linked.refresh_from_db()
    assert JobSerializer(linked).data['employer_on_skillproof'] is False


# --- anonymous candidate cards ----------------------------------------------

def test_candidate_cards_are_anonymous(employer, job, candidate):
    recompute_matches(job)
    resp = api(employer.user).get(candidates_url(job))
    assert resp.status_code == 200
    body = resp.json()
    assert body['ai_disclaimer'] == AI_DISCLAIMER
    assert len(body['candidates']) == 1
    card = body['candidates'][0]
    assert set(card) == {'candidate_id', 'match_percent', 'level', 'matched_skills', 'missing_skills',
                         'certificate_grade', 'ai_summary', 'invitation_status', 'ai_disclaimer'}
    assert card['certificate_grade'] is None
    assert card['candidate_id'] == CandidateMatch.objects.get().pk

    raw = json.dumps(body, ensure_ascii=False).casefold()
    user = candidate.user
    for pii in (user.email, user.username, 'secret.person', 'anna', 'nowak', 'ten tekst jest prywatny',
                '11111', 'backend developer', f'"{user.pk}"'):
        assert pii.casefold() not in raw
    assert f'"user_id"' not in raw and '"email"' not in raw and '"name"' not in raw


def test_cards_sorted_by_score_plus_adjustment(employer, job):
    UserProfileFactory(skills=['Python', 'Django'])
    UserProfileFactory(skills=['Python'])
    recompute_matches(job)
    low = CandidateMatch.objects.order_by('score').first()
    high = CandidateMatch.objects.order_by('-score').first()
    low.ai_adjustment = 5
    low.save()
    high.ai_adjustment = -5
    high.save()
    cards = api(employer.user).get(candidates_url(job)).json()['candidates']
    assert [c['candidate_id'] for c in cards] == sorted(
        [low.pk, high.pk], key=lambda pk: -CandidateMatch.objects.get(pk=pk).rank)


def test_invisible_profile_not_listed(employer, job):
    UserProfileFactory(visible_to_employers=False)
    visible = UserProfileFactory()
    recompute_matches(job)
    cards = api(employer.user).get(candidates_url(job)).json()['candidates']
    assert len(cards) == 1
    assert CandidateMatch.objects.get(pk=cards[0]['candidate_id']).profile == visible


def test_profile_hidden_after_match_cached_disappears_from_list(employer, job, candidate):
    recompute_matches(job)
    candidate.visible_to_employers = False
    candidate.save()
    assert api(employer.user).get(candidates_url(job)).json()['candidates'] == []


def test_unverified_employer_gets_403(job, candidate):
    pending = EmployerProfileFactory(status='pending')
    assert api(pending.user).get(candidates_url(job)).status_code == 403


def test_non_employer_and_anonymous_denied(job):
    assert api(UserFactory()).get(candidates_url(job)).status_code == 403
    assert api().get(candidates_url(job)).status_code == 401


def test_other_employer_cannot_see_candidates(job, candidate):
    intruder = EmployerProfileFactory()
    recompute_matches(job)
    assert api(intruder.user).get(candidates_url(job)).status_code == 404


def test_unlinked_job_has_no_candidates(employer):
    job = JobFactory(company=employer.company)
    assert api(employer.user).get(candidates_url(job)).status_code == 404


def test_first_request_queues_computation_and_returns_computing(employer, job, candidate):
    with patch(DISPATCH) as dispatch:
        resp = api(employer.user).get(candidates_url(job))
        again = api(employer.user).get(candidates_url(job))
    assert resp.json()['status'] == 'computing' and resp.json()['candidates'] == []
    assert again.json()['status'] == 'computing'
    dispatch.assert_called_once()
    assert not CandidateMatch.objects.exists()


# --- invitations and full profile -------------------------------------------

def invite(employer, job, match, kind='interview', message='Zapraszamy'):
    url = reverse('employer_invite', args=[job.pk, match.pk])
    return api(employer.user).post(url, {'kind': kind, 'message': message}, format='json')


def profile_url(job, match):
    return reverse('employer_candidate_profile', args=[job.pk, match.pk])


def test_full_profile_flow_respects_consent_and_visibility(employer, job, candidate):
    recompute_matches(job)
    match = CandidateMatch.objects.get()
    client = api(employer.user)

    assert client.get(profile_url(job, match)).status_code == 403

    resp = invite(employer, job, match)
    assert resp.status_code == 201
    assert client.get(profile_url(job, match)).status_code == 403

    inv = Invitation.objects.get()
    assert api(candidate.user).post(reverse('candidate_invitation_respond', args=[inv.pk]),
                                    {'accept': True}, format='json').status_code == 200

    resp = client.get(profile_url(job, match))
    assert resp.status_code == 200
    data = resp.json()
    assert data['email'] == 'secret.person@example.com'
    assert data['name'] == 'Anna Nowak'
    assert data['cv_text'] == 'CV: ten tekst jest prywatny'
    assert data['ai_disclaimer'] == AI_DISCLAIMER

    candidate.visible_to_employers = False
    candidate.save()
    assert client.get(profile_url(job, match)).status_code == 403


def test_declined_invitation_does_not_release_profile(employer, job, candidate):
    recompute_matches(job)
    match = CandidateMatch.objects.get()
    invite(employer, job, match)
    inv = Invitation.objects.get()
    api(candidate.user).post(reverse('candidate_invitation_respond', args=[inv.pk]), {'accept': False},
                             format='json')
    inv.refresh_from_db()
    assert inv.status == 'declined' and inv.responded_at is not None
    assert api(employer.user).get(profile_url(job, match)).status_code == 403


def test_accepted_consent_survives_recompute_but_not_hidden_profile(employer, job, candidate):
    recompute_matches(job)
    match = CandidateMatch.objects.get()
    invite(employer, job, match)
    Invitation.objects.update(status='accepted')
    candidate.visible_to_employers = False
    candidate.save()
    recompute_matches(job)
    assert CandidateMatch.objects.filter(pk=match.pk).exists()
    assert api(employer.user).get(profile_url(job, match)).status_code == 403
    assert api(employer.user).get(candidates_url(job)).json()['candidates'] == []


def test_other_employer_cannot_open_profile_or_invite(job, candidate):
    recompute_matches(job)
    match = CandidateMatch.objects.get()
    Invitation.objects.create(job=job, profile=candidate, kind='test', status='accepted')
    intruder = EmployerProfileFactory()
    assert api(intruder.user).get(profile_url(job, match)).status_code == 404
    assert invite(intruder, job, match).status_code == 404


def test_duplicate_active_invitation_conflicts(employer, job, candidate):
    recompute_matches(job)
    match = CandidateMatch.objects.get()
    assert invite(employer, job, match).status_code == 201
    assert invite(employer, job, match).status_code == 409
    assert invite(employer, job, match, kind='test').status_code == 201
    assert Invitation.objects.count() == 2


def test_can_reinvite_after_cooldown_expires(employer, job, candidate):
    recompute_matches(job)
    match = CandidateMatch.objects.get()
    invite(employer, job, match)
    Invitation.objects.update(status='declined', responded_at=timezone.now() - timedelta(days=31))
    assert invite(employer, job, match).status_code == 201


def test_invite_validates_kind(employer, job, candidate):
    recompute_matches(job)
    match = CandidateMatch.objects.get()
    assert invite(employer, job, match, kind='spam').status_code == 400


def test_invite_hidden_candidate_is_404(employer, job, candidate):
    recompute_matches(job)
    match = CandidateMatch.objects.get()
    candidate.visible_to_employers = False
    candidate.save()
    assert invite(employer, job, match).status_code == 404


def test_invitation_status_visible_on_card(employer, job, candidate):
    recompute_matches(job)
    match = CandidateMatch.objects.get()
    invite(employer, job, match)
    card = api(employer.user).get(candidates_url(job)).json()['candidates'][0]
    assert card['invitation_status'] == 'pending'


def test_candidate_sees_only_own_invitations(employer, job, candidate):
    other = UserProfileFactory()
    Invitation.objects.create(job=job, profile=candidate, kind='test', message='Cześć')
    Invitation.objects.create(job=job, profile=other, kind='test', message='Inny')
    resp = api(candidate.user).get(reverse('candidate_invitations'))
    items = resp.json()
    assert len(items) == 1
    assert items[0]['company'] == employer.company.name
    assert items[0]['message'] == 'Cześć'
    assert set(items[0]) == {'id', 'company', 'job_id', 'job_title', 'kind', 'message', 'status',
                             'created_at', 'responded_at'}


def test_only_owner_can_respond(employer, job, candidate):
    inv = Invitation.objects.create(job=job, profile=candidate, kind='test')
    stranger = UserProfileFactory()
    resp = api(stranger.user).post(reverse('candidate_invitation_respond', args=[inv.pk]), {'accept': True},
                                   format='json')
    assert resp.status_code == 404
    inv.refresh_from_db()
    assert inv.status == 'pending'


def test_cannot_respond_twice(employer, job, candidate):
    inv = Invitation.objects.create(job=job, profile=candidate, kind='test')
    client = api(candidate.user)
    url = reverse('candidate_invitation_respond', args=[inv.pk])
    assert client.post(url, {'accept': True}, format='json').status_code == 200
    assert client.post(url, {'accept': False}, format='json').status_code == 409


def test_respond_requires_accept_flag(employer, job, candidate):
    inv = Invitation.objects.create(job=job, profile=candidate, kind='test')
    assert api(candidate.user).post(reverse('candidate_invitation_respond', args=[inv.pk]), {},
                                    format='json').status_code == 400


# --- signals ----------------------------------------------------------------

def test_job_save_dispatches_recompute_after_commit(employer, django_capture_on_commit_callbacks):
    with patch('employers.services.dispatch._send') as send:
        with django_capture_on_commit_callbacks(execute=True):
            LinkedJobFactory(employer=employer)
    assert send.called


def test_unlinked_job_save_does_not_dispatch(django_capture_on_commit_callbacks):
    with patch('employers.services.dispatch._send') as send:
        with django_capture_on_commit_callbacks(execute=True):
            JobFactory()
    send.assert_not_called()


def test_dispatch_swallows_broker_errors(employer, django_capture_on_commit_callbacks):
    with patch('employers.tasks.recompute_job_matches.apply_async', side_effect=OSError('redis down')):
        with django_capture_on_commit_callbacks(execute=True):
            job = LinkedJobFactory(employer=employer)
    assert job.pk is not None


def test_profile_save_dispatches_when_linked_jobs_exist(employer, django_capture_on_commit_callbacks):
    LinkedJobFactory(employer=employer)
    profile = UserProfileFactory()
    with patch('employers.services.dispatch._send') as send:
        with django_capture_on_commit_callbacks(execute=True):
            profile.skills = ['Python']
            profile.save()
    assert send.called


def test_profile_theme_change_does_not_dispatch(employer, django_capture_on_commit_callbacks):
    LinkedJobFactory(employer=employer)
    profile = UserProfileFactory()
    with patch('employers.services.dispatch._send') as send:
        with django_capture_on_commit_callbacks(execute=True):
            profile.theme = 'light'
            profile.save(update_fields=['theme'])
    send.assert_not_called()


# --- iteration 2: review fixes ------------------------------------------------

def test_cannot_reinvite_during_cooldown(employer, job, candidate):
    recompute_matches(job)
    match = CandidateMatch.objects.get()
    invite(employer, job, match)
    Invitation.objects.update(status='declined', responded_at=timezone.now() - timedelta(days=5))
    resp = invite(employer, job, match)
    assert resp.status_code == 409
    assert '30' in resp.json()['detail']
    assert Invitation.objects.count() == 1


def test_accept_then_decline_conflicts_and_keeps_accepted(employer, job, candidate):
    inv = Invitation.objects.create(job=job, profile=candidate, kind='test')
    url = reverse('candidate_invitation_respond', args=[inv.pk])
    client = api(candidate.user)
    assert client.post(url, {'accept': True}, format='json').status_code == 200
    assert client.post(url, {'accept': False}, format='json').status_code == 409
    inv.refresh_from_db()
    assert inv.status == 'accepted'


def test_candidates_pagination_defaults_and_cap(employer, job):
    for _ in range(3):
        UserProfileFactory()
    recompute_matches(job)
    client = api(employer.user)
    body = client.get(candidates_url(job)).json()
    assert (body['count'], body['limit'], body['offset'], body['status']) == (3, 50, 0, 'ready')
    assert client.get(candidates_url(job), {'limit': 1000}).json()['limit'] == 100
    page = client.get(candidates_url(job), {'limit': 2, 'offset': 2}).json()
    assert len(page['candidates']) == 1 and page['count'] == 3
    assert client.get(candidates_url(job), {'limit': 'abc'}).json()['limit'] == 50


def test_candidate_list_query_count_does_not_grow(employer, job, django_assert_num_queries):
    from django.db import connection
    from django.test.utils import CaptureQueriesContext
    for _ in range(2):
        UserProfileFactory()
    recompute_matches(job)
    client = api(employer.user)
    with CaptureQueriesContext(connection) as ctx:
        client.get(candidates_url(job))
    baseline = len(ctx)
    for _ in range(8):
        UserProfileFactory()
    recompute_matches(job)
    with django_assert_num_queries(baseline):
        client.get(candidates_url(job))


def test_settings_patch_with_only_theme_does_not_recompute_or_touch_cache(
        employer, job, django_capture_on_commit_callbacks):
    candidate = UserProfileFactory()
    recompute_matches(job)
    candidate.refresh_from_db()
    stamp = candidate.matching_updated_at
    with patch('employers.services.dispatch._send') as send:
        with django_capture_on_commit_callbacks(execute=True):
            resp = api(candidate.user).patch(reverse('save_settings'), {'theme': 'light'}, format='json')
    assert resp.status_code == 200
    send.assert_not_called()
    candidate.refresh_from_db()
    assert candidate.theme == 'light' and candidate.matching_updated_at == stamp


def test_settings_patch_visibility_does_dispatch(employer, job, django_capture_on_commit_callbacks):
    candidate = UserProfileFactory(visible_to_employers=False)
    candidate.refresh_from_db()
    with patch('employers.services.dispatch._send') as send:
        with django_capture_on_commit_callbacks(execute=True):
            api(candidate.user).patch(reverse('save_settings'), {'visible_to_employers': True}, format='json')
    assert send.called


def test_onboarding_validation(candidate):
    client = api(candidate.user)
    url = reverse('save_onboarding')
    assert client.patch(url, {'skills': ['x'] * 51}, format='json').status_code == 400
    assert client.patch(url, {'skills': ['x' * 61]}, format='json').status_code == 400
    assert client.patch(url, {'formats': 'remote'}, format='json').status_code == 400
    assert client.patch(url, {'role': 'r' * 101}, format='json').status_code == 400
    assert client.patch(url, {'skills': ['Python'], 'role': 'Dev'}, format='json').status_code == 200


def test_rejecting_employer_unlinks_jobs_and_drops_matches(employer, job, candidate):
    recompute_matches(job)
    employer.status = 'rejected'
    employer.save()
    job.refresh_from_db()
    assert job.employer is None
    assert not CandidateMatch.objects.exists()


def test_admin_reject_action_unlinks_jobs(employer, job, client):
    from django.contrib.auth import get_user_model
    from django.urls import reverse as r
    admin = get_user_model().objects.create_superuser(username='root', email='root@example.com', password='pass12345')
    client.force_login(admin)
    resp = client.post(r('admin:employers_employerprofile_changelist'),
                             {'action': 'reject', '_selected_action': [employer.pk]})
    assert resp.status_code == 302
    job.refresh_from_db()
    employer.refresh_from_db()
    assert employer.status == 'rejected' and job.employer is None
    page = client.get(r('admin:employers_employerprofile_changelist'))
    assert employer.user.email.encode() in page.content


def test_recompute_task_skips_unverified_employer(employer, job, candidate):
    from employers.tasks import recompute_job_matches
    EmployerProfile.objects.filter(pk=employer.pk).update(status='pending')
    assert 'not found' in recompute_job_matches(job.pk)
    assert not CandidateMatch.objects.exists()


def test_employer_profile_race_returns_409():
    from django.db import IntegrityError
    user = UserFactory()
    with patch('employers.views.EmployerProfile.objects.create', side_effect=IntegrityError):
        resp = api(user).post(reverse('employer_profile'), {'company_name': 'Acme'}, format='json')
    assert resp.status_code == 409


def test_unlink_keeps_matches_with_active_invitation(employer, job, candidate):
    other = UserProfileFactory()
    recompute_matches(job)
    Invitation.objects.create(job=job, profile=candidate, kind='test', status='accepted')
    api(employer.user).post(reverse('employer_job_unlink', args=[job.pk]))
    assert list(CandidateMatch.objects.values_list('profile_id', flat=True)) == [candidate.pk]
    assert other.pk not in CandidateMatch.objects.values_list('profile_id', flat=True)


def test_search_queryset_uses_select_related(django_assert_num_queries):
    from jobs.views import _get_jobs_for_query

    def serialize():
        return JobSerializer(list(_get_jobs_for_query('python')), many=True).data

    for _ in range(2):
        LinkedJobFactory(title='Python Dev')
    from django.db import connection
    from django.test.utils import CaptureQueriesContext
    with CaptureQueriesContext(connection) as ctx:
        serialize()
    baseline = len(ctx)
    for _ in range(5):
        LinkedJobFactory(title='Python Dev')
    with django_assert_num_queries(baseline):
        serialize()
