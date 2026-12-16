import json
from unittest import mock

import pytest
from rest_framework.test import APIClient

from recruiting.models import Application, TalentSearch
from recruiting.services import query_parser
from recruiting.tests.factories import CandidateFactory, OwnJobFactory, RecruiterFactory

pytestmark = pytest.mark.django_db

URL = '/api/recruiting/talent-search/'
QUERY = 'Szukam seniora Python/Django do pracy zdalnej, mile widziany PostgreSQL. Warszawa.'


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


class FakeLLM:
    """Answers the query parser with ``parse_answer`` and the matcher with ``match_answer``."""

    def __init__(self, parse_answer, match_answer=None):
        self.parse_answer, self.match_answer = parse_answer, match_answer
        self.prompts = []

    def complete(self, prompt, max_tokens=150, **kw):
        self.prompts.append(prompt)
        if 'Recruiter text' in prompt:
            if isinstance(self.parse_answer, Exception):
                raise self.parse_answer
            return self.parse_answer
        if self.match_answer is None:
            raise RuntimeError('matcher down')
        return self.match_answer


def patched(llm):
    return mock.patch.multiple('recruiting.services.query_parser', get_llm_client=lambda: llm), \
        mock.patch('recruiting.services.candidates.get_llm_client', return_value=llm)


GOOD_PARSE = json.dumps({'role': 'Backend Developer', 'skills': ['python', 'Django', 'PostgreSQL'],
                         'experience': 'senior', 'formats': ['remote', 'moon'], 'location': 'Warszawa'})


@pytest.fixture
def people():
    rec = RecruiterFactory().user
    best = CandidateFactory(skills=['Python', 'Django', 'PostgreSQL'], experience='senior', formats=['remote'],
                            role='Senior Python Developer')
    php = CandidateFactory(skills=['PHP'], experience='junior', formats=['office'], role='PHP Developer')
    closed = CandidateFactory(open_to_offers=False, skills=['Python', 'Django'])
    return {'rec': rec, 'best': best, 'php': php, 'closed': closed}


def run(client, payload, llm):
    a, b = patched(llm)
    with a, b:
        return client.post(URL, payload, format='json')


def test_llm_parse_rank_and_save(people):
    llm = FakeLLM(GOOD_PARSE)
    resp = run(client_for(people['rec']), {'query': QUERY}, llm)
    assert resp.status_code == 200
    data = resp.json()
    assert data['parsed'] == {'role': 'Backend Developer', 'skills': ['Python', 'Django', 'PostgreSQL'],
                              'experience': 'senior', 'formats': ['remote'], 'location': 'Warszawa'}
    ids = [c['id'] for c in data['results']]
    assert ids[0] == people['best'].user_id
    assert people['closed'].user_id not in ids
    assert all(c['is_anonymous'] for c in data['results'])
    assert data['ai_disclaimer'].startswith('AI tylko rekomenduje')
    search = TalentSearch.objects.get(pk=data['id'])
    assert search.recruiter == people['rec'] and search.query_text == QUERY


def test_llm_never_gets_candidate_identity(people):
    llm = FakeLLM(GOOD_PARSE, '{"match_percent": 60}')
    run(client_for(people['rec']), {'query': QUERY}, llm)
    joined = '\n'.join(llm.prompts)
    for key in ('best', 'php'):
        user = people[key].user
        assert user.email not in joined and user.first_name not in joined
        assert people[key].role not in joined
    assert 'SECRET CV' not in joined


def test_llm_down_falls_back_to_keywords(people):
    resp = run(client_for(people['rec']), {'query': QUERY}, FakeLLM(RuntimeError('down')))
    assert resp.status_code == 200
    parsed = resp.json()['parsed']
    assert {'Python', 'Django', 'PostgreSQL'} <= set(parsed['skills'])
    assert parsed['experience'] == 'senior'
    assert parsed['formats'] == ['remote']
    assert parsed['location'] == 'Warszawa'
    assert parsed['role'] == 'Backend Developer'
    assert resp.json()['results'][0]['id'] == people['best'].user_id


def test_llm_garbage_is_sanitized(people):
    garbage = json.dumps({'role': 'x' * 500, 'skills': 'Python', 'experience': 'god', 'formats': 'remote',
                          'location': ['W']})
    resp = run(client_for(people['rec']), {'query': QUERY}, FakeLLM(garbage))
    parsed = resp.json()['parsed']
    assert len(parsed['role']) == 100
    assert parsed['experience'] == 'senior'  # from the keyword fallback
    assert 'Python' in parsed['skills']


def test_edited_parsed_skips_llm_parsing(people):
    llm = FakeLLM(RuntimeError('must not be called'))
    resp = run(client_for(people['rec']), {'query': '', 'parsed': {
        'role': 'PHP Developer', 'skills': ['PHP'], 'experience': 'junior', 'formats': ['office']}}, llm)
    assert resp.status_code == 200
    assert resp.json()['results'][0]['id'] == people['php'].user_id
    assert not any('Recruiter text' in p for p in llm.prompts)


def test_validation_and_permissions(people):
    client = client_for(people['rec'])
    resp = client.post(URL, {'query': '  '}, format='json')
    assert resp.status_code == 400 and 'query' in resp.json()
    assert client_for(people['best'].user).post(URL, {'query': 'x'}, format='json').status_code == 403


def test_applicants_of_own_jobs_are_in_and_revealed(people):
    job = OwnJobFactory(posted_by=people['rec'])
    Application.objects.create(job=job, candidate=people['closed'].user)
    data = run(client_for(people['rec']), {'query': QUERY}, FakeLLM(GOOD_PARSE)).json()
    card = next(c for c in data['results'] if c['id'] == people['closed'].user_id)
    assert card['source'] == 'applied' and card['is_anonymous'] is False


def test_catalog_q_in_ai_mode(people):
    a, b = patched(FakeLLM(GOOD_PARSE))
    with a, b:
        data = client_for(people['rec']).get('/api/recruiting/candidates/', {'mode': 'ai', 'q': QUERY}).json()
    assert data['parsed']['skills'] == ['Python', 'Django', 'PostgreSQL']
    assert data['results'][0]['id'] == people['best'].user_id
    assert not TalentSearch.objects.exists()  # only explicit talent searches are stored


def test_throttled(people, monkeypatch):
    from rest_framework.throttling import ScopedRateThrottle
    monkeypatch.setattr(ScopedRateThrottle, 'THROTTLE_RATES', {'talent_search': '2/hour', 'email_codes': '30/hour'})
    client = client_for(people['rec'])
    llm = FakeLLM(GOOD_PARSE)
    assert run(client, {'query': QUERY}, llm).status_code == 200
    assert run(client, {'query': QUERY}, llm).status_code == 200
    assert run(client, {'query': QUERY}, llm).status_code == 429
    # the plain catalog does not spend the LLM budget
    assert client.get('/api/recruiting/candidates/').status_code == 200


@pytest.mark.parametrize('text,expected', [
    ('Junior QA, testy Playwright, biuro Kraków', {'experience': 'junior', 'formats': ['office'],
                                                    'location': 'Kraków', 'role': 'QA Engineer'}),
    ('Lead Frontend React, hybrydowo', {'experience': 'lead', 'formats': ['hybrid'], 'role': 'Frontend Developer'}),
    ('DevOps z 5 lat doświadczenia, AWS i Kubernetes', {'experience': 'senior', 'role': 'DevOps / Cloud Engineer'}),
])
def test_keyword_parse(text, expected):
    parsed = query_parser.keyword_parse(text)
    for key, value in expected.items():
        assert parsed[key] == value


def test_llm_down_means_one_attempt_only(people):
    """A dead provider must not be called 21 times per search."""
    llm = FakeLLM(RuntimeError('down'))
    run(client_for(people['rec']), {'query': QUERY}, llm)
    assert len(llm.prompts) == 1


def test_matcher_down_stops_after_probe(people):
    for _ in range(5):
        CandidateFactory(skills=['Python'])
    llm = FakeLLM(GOOD_PARSE, match_answer=None)  # parser fine, matcher raises
    resp = run(client_for(people['rec']), {'query': QUERY}, llm)
    assert resp.status_code == 200
    assert len(llm.prompts) == 2  # parse + one probe


def test_ai_budget_keeps_formula_for_slow_answers(people, monkeypatch):
    import time
    from recruiting.services import candidates
    monkeypatch.setattr(candidates, 'AI_BUDGET_SECONDS', 0.2)
    for _ in range(3):
        CandidateFactory(skills=['Python'])
    calls = []

    class SlowLLM(FakeLLM):
        def complete(self, prompt, max_tokens=150, **kw):
            if 'Recruiter text' not in prompt:
                calls.append(1)
                if len(calls) > 1:
                    time.sleep(1)
            return super().complete(prompt, max_tokens)

    llm = SlowLLM(GOOD_PARSE, '{"match_percent": 3}')
    started = time.monotonic()
    data = run(client_for(people['rec']), {'query': QUERY}, llm).json()
    assert time.monotonic() - started < 1.0
    assert sum(1 for c in data['results'] if c['match_percent'] == 3) == 1  # only the probe made it
