from unittest import mock

import pytest
from rest_framework.test import APIClient

from recruiting.models import Application
from recruiting.tests.factories import CandidateFactory, OwnJobFactory, RecruiterFactory

pytestmark = pytest.mark.django_db


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def setup():
    rec = RecruiterFactory().user
    job = OwnJobFactory(posted_by=rec)
    strong = CandidateFactory(skills=['Python', 'Django', 'PostgreSQL'], experience='senior',
                              user__first_name='Ola', user__last_name='Mocna')
    weak = CandidateFactory(skills=['PHP'], experience='junior')
    applicant = CandidateFactory(open_to_offers=False, skills=['Python'], user__first_name='Piotr',
                                 user__last_name='Aplikant', salary=15000)
    hidden = CandidateFactory(open_to_offers=False, skills=['Python', 'Django', 'PostgreSQL'])
    Application.objects.create(job=job, candidate=applicant.user)
    return {'rec': rec, 'job': job, 'strong': strong, 'weak': weak, 'applicant': applicant, 'hidden': hidden}


def url(job):
    return f'/api/recruiting/jobs/{job.id}/candidates/'


def test_only_applicants_and_open_to_offers(setup):
    data = client_for(setup['rec']).get(url(setup['job'])).json()
    ids = [c['id'] for c in data['results']]
    assert setup['hidden'].user_id not in ids
    assert set(ids) == {setup['strong'].user_id, setup['weak'].user_id, setup['applicant'].user_id}
    assert ids[0] == setup['strong'].user_id  # best match first
    assert data['ai_disclaimer'] == 'AI tylko rekomenduje — decyzję podejmuje człowiek.'
    assert data['job']['id'] == setup['job'].id and data['mode'] == 'classic'


def test_recruiter_never_sees_other_roles(setup):
    RecruiterFactory()  # recruiter users have no candidate profile; an employer with a profile:
    CandidateFactory(user__account_type='employer', skills=['Python'])
    ids = [c['id'] for c in client_for(setup['rec']).get(url(setup['job'])).json()['results']]
    assert len(ids) == 3


def test_anonymous_unless_applied(setup):
    cards = {c['id']: c for c in client_for(setup['rec']).get(url(setup['job'])).json()['results']}
    anon = cards[setup['strong'].user_id]
    assert anon['is_anonymous'] is True
    assert anon['display_name'] == f'Kandydat #{setup["strong"].user_id}'
    assert anon['name'] is None and anon['email'] is None and anon['cv_text'] is None and anon['salary'] is None
    assert anon['source'] == 'open_to_offers'
    assert anon['matched_skills'] == ['Python', 'Django', 'PostgreSQL']
    assert anon['missing_skills'] == []
    assert 'Ola' not in str(anon)

    applied = cards[setup['applicant'].user_id]
    assert applied['is_anonymous'] is False
    assert applied['name'] == 'Piotr Aplikant'
    assert applied['email'] == setup['applicant'].user.email
    assert applied['cv_text'] and applied['salary'] == 15000
    assert applied['source'] == 'applied'
    assert applied['missing_skills'] == ['Django', 'PostgreSQL']


@pytest.mark.parametrize('source,expected', [('applied', {'applicant'}), ('open', {'strong', 'weak'})])
def test_source_filter(setup, source, expected):
    data = client_for(setup['rec']).get(url(setup['job']), {'source': source}).json()
    assert {c['id'] for c in data['results']} == {setup[k].user_id for k in expected}
    assert data['source'] == source


def test_only_owner_sees_candidates(setup):
    other = RecruiterFactory().user
    assert client_for(other).get(url(setup['job'])).status_code == 404
    assert client_for(setup['strong'].user).get(url(setup['job'])).status_code == 403


def test_ai_mode_uses_llm_score_without_personal_data(setup):
    prompts = []

    class FakeClient:
        def complete(self, prompt, max_tokens=150):
            prompts.append(prompt)
            return '{"match_percent": 77, "matched_skills": [], "missing_skills": [], "reasoning": "ok"}'

    with mock.patch('recruiting.services.candidates.get_llm_client', return_value=FakeClient()):
        data = client_for(setup['rec']).get(url(setup['job']), {'mode': 'ai'}).json()
    assert data['mode'] == 'ai'
    assert all(c['match_percent'] == 77 for c in data['results'])
    joined = '\n'.join(prompts)
    for profile in (setup['strong'], setup['applicant']):
        assert profile.user.email not in joined
        assert profile.user.first_name not in joined
        assert 'SECRET CV' not in joined
        assert profile.role not in joined


def test_ai_failure_keeps_formula_score(setup):
    classic = {c['id']: c['match_percent'] for c in client_for(setup['rec']).get(url(setup['job'])).json()['results']}
    with mock.patch('recruiting.services.candidates.get_llm_client', side_effect=RuntimeError('provider down')):
        data = client_for(setup['rec']).get(url(setup['job']), {'mode': 'ai'}).json()
    assert {c['id']: c['match_percent'] for c in data['results']} == classic


def test_catalog_scores_against_best_own_job(setup):
    OwnJobFactory(posted_by=setup['rec'], title='PHP Developer', tags=['PHP'], required_skills=['PHP'],
                  experience_level='junior')
    data = client_for(setup['rec']).get('/api/recruiting/candidates/').json()
    assert data['job'] is None and data['parsed'] is None and data['mode'] == 'ai'
    cards = {c['id']: c for c in data['results']}
    assert setup['hidden'].user_id not in cards
    assert cards[setup['weak'].user_id]['matched_skills'] == ['PHP']
    assert cards[setup['strong'].user_id]['matched_skills'] == ['Python', 'Django', 'PostgreSQL']
    assert cards[setup['applicant'].user_id]['is_anonymous'] is False


def test_catalog_without_jobs_lists_open_candidates_only(setup):
    lonely = RecruiterFactory().user
    data = client_for(lonely).get('/api/recruiting/candidates/').json()
    ids = {c['id'] for c in data['results']}
    assert ids == {setup['strong'].user_id, setup['weak'].user_id}  # applicant applied elsewhere
    assert all(c['is_anonymous'] for c in data['results'])
    assert all(c['match_percent'] == 0 for c in data['results'])


def test_catalog_job_filter_and_ownership(setup):
    client = client_for(setup['rec'])
    data = client.get('/api/recruiting/candidates/', {'job_id': setup['job'].id, 'source': 'applied'}).json()
    assert data['job']['id'] == setup['job'].id
    assert [c['id'] for c in data['results']] == [setup['applicant'].user_id]
    foreign = OwnJobFactory()
    assert client.get('/api/recruiting/candidates/', {'job_id': foreign.id}).status_code == 404
    assert client.get('/api/recruiting/candidates/', {'job_id': 'x'}).status_code == 400


def test_provider_connection_error_stops_after_probe(setup):
    """Real outages raise requests errors; they must trip the breaker too (one call, not 20)."""
    import requests

    calls = []

    class DownClient:
        def complete(self, prompt, max_tokens=150):
            calls.append(prompt)
            raise requests.ConnectionError('refused')

    with mock.patch('recruiting.services.candidates.get_llm_client', return_value=DownClient()):
        resp = client_for(setup['rec']).get(url(setup['job']), {'mode': 'ai'})
    assert resp.status_code == 200
    assert len(calls) == 1
