import pytest
from rest_framework.test import APIClient

from recruiting.tests.factories import CandidateFactory, RecruiterFactory

pytestmark = pytest.mark.django_db

CONVS = '/api/chat/conversations/'


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def chat():
    rec = RecruiterFactory().user
    cand = CandidateFactory(user__first_name='Ola', user__last_name='Otwarta')
    rec_client, cand_client = client_for(rec), client_for(cand.user)
    rec_client.post('/api/recruiting/offers/', {'candidate_ids': [cand.user_id], 'title': 'Propozycja',
                                                'text': 'Treść oferty dla kandydata.'}, format='json')
    conv_id = rec_client.get(CONVS).json()['results'][0]['id']
    return {'rec': rec, 'cand': cand, 'rc': rec_client, 'cc': cand_client, 'id': conv_id}


def test_lists_for_both_sides(chat):
    rec_view = chat['rc'].get(CONVS).json()['results'][0]
    assert rec_view['peer_name'] == f'Kandydat #{chat["cand"].user_id}' and rec_view['peer_is_anonymous'] is True
    assert rec_view['offer_title'] == 'Propozycja' and rec_view['unread_count'] == 0
    cand_view = chat['cc'].get(CONVS).json()['results'][0]
    assert cand_view['peer_name'] == 'Anna Rekruter' and cand_view['company_name'] == 'Nordwave Software'
    assert cand_view['unread_count'] == 1
    assert cand_view['last_message'].startswith('[Propozycja]')


def test_messages_polling_and_read(chat):
    url = f'{CONVS}{chat["id"]}/messages/'
    first = chat['cc'].get(url).json()['results']
    assert len(first) == 1
    reply = chat['cc'].post(url, {'text': '  Chętnie porozmawiam!  '}, format='json')
    assert reply.status_code == 201 and reply.json()['text'] == 'Chętnie porozmawiam!'
    newer = chat['rc'].get(url, {'after': first[0]['id']}).json()['results']
    assert [m['text'] for m in newer] == ['Chętnie porozmawiam!']
    assert chat['rc'].get(CONVS).json()['results'][0]['unread_count'] == 1
    assert chat['rc'].post(f'{CONVS}{chat["id"]}/read/').json() == {'marked_read': 1}
    assert chat['rc'].get(CONVS).json()['results'][0]['unread_count'] == 0
    assert chat['cc'].post(f'{CONVS}{chat["id"]}/read/').json() == {'marked_read': 1}
    assert chat['cc'].post(f'{CONVS}{chat["id"]}/read/').json() == {'marked_read': 0}


def test_outsiders_get_403(chat):
    outsider = client_for(CandidateFactory().user)
    for method, path in [('get', 'messages/'), ('post', 'messages/'), ('post', 'read/')]:
        resp = getattr(outsider, method)(f'{CONVS}{chat["id"]}/{path}', {'text': 'hi'}, format='json')
        assert resp.status_code == 403
    assert outsider.get(CONVS).json()['count'] == 0
    assert client_for(RecruiterFactory().user).get(f'{CONVS}{chat["id"]}/messages/').status_code == 403


def test_empty_message_rejected(chat):
    resp = chat['cc'].post(f'{CONVS}{chat["id"]}/messages/', {'text': '   '}, format='json')
    assert resp.status_code == 400 and 'text' in resp.json()


def test_candidate_cannot_open_conversations():
    from django.urls import NoReverseMatch, reverse
    cand = client_for(CandidateFactory().user)
    assert cand.post(CONVS, {'recruiter_id': 1}, format='json').status_code == 405
    with pytest.raises(NoReverseMatch):
        reverse('chat_conversation_create')


def test_accepted_offer_reveals_peer_name(chat):
    offer_id = chat['cc'].get('/api/recruiting/offers/').json()['results'][0]['id']
    chat['cc'].patch(f'/api/recruiting/offers/{offer_id}/', {'status': 'accepted'}, format='json')
    rec_view = chat['rc'].get(CONVS).json()['results'][0]
    assert rec_view['peer_name'] == 'Ola Otwarta' and rec_view['peer_is_anonymous'] is False
