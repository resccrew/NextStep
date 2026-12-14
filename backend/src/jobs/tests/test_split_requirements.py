from unittest.mock import MagicMock, patch

import pytest

from jobs.tasks import split_job_requirements
from jobs.tests.factories import JobFactory

pytestmark = pytest.mark.django_db


def _llm(response=None, error=None):
    client = MagicMock()
    if error:
        client.complete.side_effect = error
    else:
        client.complete.return_value = response
    return client


@patch('jobs.tasks.get_llm_client')
def test_split_uses_llm_answer(mock_get):
    mock_get.return_value = _llm('{"required": ["ReactJS", "ts"], "nice": ["Docker", "react"]}')
    job = JobFactory(description='We need React and TS; Docker is a plus', tags=['React'])

    result = split_job_requirements(job.pk)

    job.refresh_from_db()
    assert job.required_skills == ['React', 'TypeScript']
    assert job.nice_skills == ['Docker']
    assert isinstance(result, str) and 'llm' in result


@patch('jobs.tasks.get_llm_client')
def test_split_falls_back_on_llm_error(mock_get):
    mock_get.return_value = _llm(error=RuntimeError('LLM down'))
    job = JobFactory(description='text', tags=['NodeJS', 'Postgres'])

    result = split_job_requirements(job.pk)

    job.refresh_from_db()
    assert job.required_skills == ['Node.js', 'PostgreSQL']
    assert job.nice_skills == []
    assert 'fallback' in result


@patch('jobs.tasks.get_llm_client')
def test_split_falls_back_on_garbage(mock_get):
    mock_get.return_value = _llm('not json at all')
    job = JobFactory(description='text', tags=['Python'])
    split_job_requirements(job.pk)
    job.refresh_from_db()
    assert job.required_skills == ['Python']


@patch('jobs.tasks.get_llm_client')
def test_split_is_idempotent(mock_get):
    mock_get.return_value = _llm(error=RuntimeError('x'))
    job = JobFactory(description='text', tags=['Python'])
    split_job_requirements(job.pk)
    assert 'unchanged' in split_job_requirements(job.pk)


def test_split_missing_job_returns_status():
    assert 'not found' in split_job_requirements(999999)
