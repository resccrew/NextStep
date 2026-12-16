from unittest.mock import patch

import pytest
from django.urls import reverse

from jobs.models import SearchQueryCache
from jobs.tests.factories import JobFactory

pytestmark = pytest.mark.django_db

APPLY = 'jobs.views.scrape_all_sources_parallel_task.apply_async'


def test_search_answers_from_database_when_broker_is_down(client):
    JobFactory(title='Python Developer')
    with patch(APPLY, side_effect=OSError('redis down')):
        resp = client.get(reverse('job_search'), {'q': 'python', 'mode': 'ai'})
    body = resp.json()
    assert resp.status_code == 200
    assert body['status'] == 'completed'
    assert body['source'] == 'database'
    assert body['count'] == 1
    assert SearchQueryCache.objects.get(query_text='python').status == 'failed'


def test_search_without_title_match_uses_tag_fallback_instead_of_crashing(client):
    JobFactory(title='Inzynier', tags=['rustacean'])
    with patch(APPLY, side_effect=OSError('redis down')):
        resp = client.get(reverse('job_search'), {'q': 'rustacean', 'mode': 'classic'})
    assert resp.status_code == 200
    assert resp.json()['count'] == 1


def test_search_queues_scraper_without_waiting_for_result(client):
    with patch(APPLY) as apply_async:
        apply_async.return_value.id = 'task-1'
        resp = client.get(reverse('job_search'), {'q': 'python', 'mode': 'classic'})
    assert resp.status_code == 202
    assert resp.json()['status'] == 'pending'
    assert apply_async.call_args.kwargs['ignore_result'] is True
    assert apply_async.call_args.kwargs['retry'] is False
