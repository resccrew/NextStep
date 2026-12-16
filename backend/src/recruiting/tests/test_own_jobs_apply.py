import pytest
from rest_framework.test import APIClient

from jobs.models import Job
from recruiting.models import Application
from recruiting.tests.factories import CandidateFactory, OwnJobFactory, RecruiterFactory
from users.tests.factories import UserFactory

pytestmark = pytest.mark.django_db

MY_JOBS = '/api/recruiting/my-jobs/'
APPLY = '/api/recruiting/applications/'

VALID_JOB = {
    'title': 'Backend Developer (Python)',
    'description': 'Szukamy osoby do zespołu, który buduje platformę rekrutacyjną w Django i PostgreSQL.',
    'tags': ['python', 'Django', 'PostgreSQL'],
    'experience_level': 'middle',
    'work_mode': 'remote',
    'salary_min': 14000,
    'salary_max': 19000,
}


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def recruiter():
    return RecruiterFactory().user


def test_create_own_job_and_payload(recruiter):
    resp = client_for(recruiter).post(MY_JOBS, VALID_JOB, format='json')
    assert resp.status_code == 201
    data = resp.json()
    assert data['company']['name'] == 'Nordwave Software'
    assert data['source_name'] == 'NextStep'
    assert data['status'] == 'active'
    assert data['posted_by'] == recruiter.id
    assert data['can_apply_direct'] is True
    assert data['location'] == 'Zdalnie'
    assert data['salary'] == '14 000 – 19 000 zł brutto/mies.'
    assert data['tags'] == ['Python', 'Django', 'PostgreSQL']  # normalized
    assert data['original_url'] == ''
    job = Job.objects.get(pk=data['id'])
    assert job.original_url.startswith('https://nextstep.local/jobs/')
    assert (job.salary_min, job.salary_max, job.salary_currency) == (14000, 19000, 'PLN')


def test_independent_recruiter_job_uses_own_name():
    rec = RecruiterFactory(kind='independent', company_name='').user
    data = client_for(rec).post(MY_JOBS, VALID_JOB, format='json').json()
    assert data['company']['name'] == 'Anna Rekruter'


@pytest.mark.parametrize('field,value', [
    ('title', 'abc'), ('description', 'za krótki'), ('tags', []),
    ('experience_level', 'guru'), ('work_mode', 'moon'),
])
def test_create_validation(recruiter, field, value):
    resp = client_for(recruiter).post(MY_JOBS, {**VALID_JOB, field: value}, format='json')
    assert resp.status_code == 400
    assert field in resp.json()


def test_salary_range_validation(recruiter):
    resp = client_for(recruiter).post(MY_JOBS, {**VALID_JOB, 'salary_min': 20000, 'salary_max': 10000},
                                      format='json')
    assert resp.status_code == 400
    assert 'salary_max' in resp.json()


def test_list_patch_close_delete_only_own(recruiter):
    client = client_for(recruiter)
    job_id = client.post(MY_JOBS, VALID_JOB, format='json').json()['id']
    OwnJobFactory()  # someone else's

    listing = client.get(MY_JOBS).json()
    assert listing['count'] == 1 and listing['results'][0]['id'] == job_id

    closed = client.patch(f'{MY_JOBS}{job_id}/', {'status': 'closed'}, format='json')
    assert closed.status_code == 200
    assert closed.json()['status'] == 'closed'
    assert closed.json()['can_apply_direct'] is False
    assert closed.json()['title'] == VALID_JOB['title']  # partial update keeps the rest

    bad = client.patch(f'{MY_JOBS}{job_id}/', {'salary_min': 50000}, format='json')
    assert bad.status_code == 400  # above the stored salary_max

    other = client_for(UserFactory())
    assert other.get(f'{MY_JOBS}{job_id}/').status_code == 404
    assert other.delete(f'{MY_JOBS}{job_id}/').status_code == 404

    assert client.delete(f'{MY_JOBS}{job_id}/').status_code == 204
    assert not Job.objects.filter(pk=job_id).exists()


def test_closed_job_hidden_from_candidate_search(recruiter):
    client = client_for(recruiter)
    job_id = client.post(MY_JOBS, VALID_JOB, format='json').json()['id']
    candidate = client_for(CandidateFactory().user)
    ids = [j['id'] for j in candidate.get('/api/jobs/').json()['results']]
    assert job_id in ids
    client.patch(f'{MY_JOBS}{job_id}/', {'status': 'closed'}, format='json')
    ids = [j['id'] for j in candidate.get('/api/jobs/').json()['results']]
    assert job_id not in ids


def test_apply_directly_flow():
    job = OwnJobFactory()
    cand_user = CandidateFactory().user
    client = client_for(cand_user)

    detail = client.get(f'/api/jobs/{job.id}/').json()
    assert detail['can_apply_direct'] is True and detail['applied'] is False

    resp = client.post(APPLY, {'job': job.id}, format='json')
    assert resp.status_code == 201
    assert resp.json()['status'] == 'new'
    assert resp.json()['job_id'] == job.id

    assert client.post(APPLY, {'job': job.id}, format='json').status_code == 409
    assert client.get(f'/api/jobs/{job.id}/').json()['applied'] is True
    listed = [j for j in client.get('/api/jobs/').json()['results'] if j['id'] == job.id]
    assert listed and listed[0]['applied'] is True
    assert client.get(APPLY).json()['count'] == 1


def test_cannot_apply_to_scraped_or_closed_job():
    from jobs.tests.factories import JobFactory
    client = client_for(CandidateFactory().user)
    scraped = JobFactory()
    assert client.post(APPLY, {'job': scraped.id}, format='json').status_code == 400
    closed = OwnJobFactory(is_active=False)
    assert client.post(APPLY, {'job': closed.id}, format='json').status_code == 400
    assert client.post(APPLY, {'job': 999999}, format='json').status_code == 400


def test_only_candidates_apply():
    job = OwnJobFactory()
    rec = RecruiterFactory().user
    assert client_for(rec).post(APPLY, {'job': job.id}, format='json').status_code == 403
    assert APIClient().post(APPLY, {'job': job.id}, format='json').status_code == 401
    assert Application.objects.count() == 0
