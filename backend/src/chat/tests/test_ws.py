"""Chat WebSocket push (phase 6): ws/chat/<id>/ (message.new) and ws/chat/ (conversation.updated).

Async scenarios run through async_to_sync; REST calls inside them go through sync_to_async, so
the on_commit push runs on the same event loop as the communicators (as under daphne)."""

from unittest import mock

import pytest
from asgiref.sync import async_to_sync, sync_to_async
from channels.layers import channel_layers
from channels.testing import WebsocketCommunicator
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from base.asgi import application
from chat.consumers import CLOSE_FORBIDDEN, CLOSE_UNAUTHENTICATED
from recruiting.tests.factories import CandidateFactory, RecruiterFactory
from users.tests.factories import UserFactory

pytestmark = pytest.mark.django_db(transaction=True)

CONVS = '/api/chat/conversations/'
ORIGIN = (b'origin', b'http://localhost:5500')


@pytest.fixture(autouse=True)
def in_memory_layer(settings):
    settings.CHANNEL_LAYERS = {'default': {'BACKEND': 'channels.layers.InMemoryChannelLayer'}}
    channel_layers.backends = {}
    yield
    channel_layers.backends = {}


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def send_offer(rec_client, candidate_id, title='Propozycja'):
    return rec_client.post('/api/recruiting/offers/', {'candidate_ids': [candidate_id], 'title': title,
                                                       'text': 'Treść oferty dla kandydata.'}, format='json')


@pytest.fixture
def chat():
    rec = RecruiterFactory().user
    cand = CandidateFactory().user
    rec_client, cand_client = client_for(rec), client_for(cand)
    send_offer(rec_client, cand.id)
    conv_id = rec_client.get(CONVS).json()['results'][0]['id']
    return {'rec': rec, 'cand': cand, 'rc': rec_client, 'cc': cand_client, 'id': conv_id}


def socket(path, user=None, token=None, origin=ORIGIN):
    if user is not None:
        token = str(AccessToken.for_user(user))
    query = f'?token={token}' if token else ''
    return WebsocketCommunicator(application, f'{path}{query}', headers=[origin] if origin else [])


async def connect(communicator):
    connected, code = await communicator.connect()
    return connected, code


def test_participant_gets_new_message(chat):
    async def scenario():
        ws = socket(f'/ws/chat/{chat["id"]}/', chat['rec'])
        assert (await connect(ws))[0]
        resp = await sync_to_async(chat['cc'].post)(f'{CONVS}{chat["id"]}/messages/', {'text': 'Cześć!'},
                                                     format='json')
        assert resp.status_code == 201
        event = await ws.receive_json_from(timeout=2)
        assert event == {'type': 'message.new', 'message': resp.json()}
        await ws.send_json_to({'text': 'ignored'})  # sending stays REST
        assert await ws.receive_nothing(timeout=0.2)
        await ws.disconnect()
    async_to_sync(scenario)()


def test_user_stream_unread_counts(chat):
    async def scenario():
        rec_ws, cand_ws = socket('/ws/chat/', chat['rec']), socket('/ws/chat/', chat['cand'])
        outsider_ws = socket('/ws/chat/', await sync_to_async(UserFactory)())
        for ws in (rec_ws, cand_ws, outsider_ws):
            assert (await connect(ws))[0]
        await sync_to_async(chat['rc'].post)(f'{CONVS}{chat["id"]}/messages/', {'text': 'Druga wiadomość'},
                                             format='json')
        cand_event = await cand_ws.receive_json_from(timeout=2)
        assert cand_event['type'] == 'conversation.updated'
        assert cand_event['conversation']['id'] == chat['id']
        assert cand_event['conversation']['last_message'] == 'Druga wiadomość'
        assert cand_event['conversation']['unread_count'] == 2  # offer message + this one
        rec_event = await rec_ws.receive_json_from(timeout=2)
        assert rec_event['conversation']['unread_count'] == 0
        assert await outsider_ws.receive_nothing(timeout=0.2)

        await sync_to_async(chat['cc'].post)(f'{CONVS}{chat["id"]}/read/')
        read_event = await cand_ws.receive_json_from(timeout=2)
        assert read_event['conversation']['unread_count'] == 0
        assert await rec_ws.receive_nothing(timeout=0.2)  # only the reader's own stream
        for ws in (rec_ws, cand_ws, outsider_ws):
            await ws.disconnect()
    async_to_sync(scenario)()


def test_new_offer_reaches_candidate_stream():
    rec = RecruiterFactory().user
    cand = CandidateFactory().user

    async def scenario():
        ws = socket('/ws/chat/', cand)
        assert (await connect(ws))[0]
        resp = await sync_to_async(send_offer)(client_for(rec), cand.id, title='Nowa oferta')
        assert resp.status_code == 201
        event = await ws.receive_json_from(timeout=2)
        assert event['type'] == 'conversation.updated'
        assert event['conversation']['last_message'].startswith('[Nowa oferta]')
        assert event['conversation']['unread_count'] == 1
        await ws.disconnect()
    async_to_sync(scenario)()


@pytest.mark.parametrize('path', ['/ws/chat/', '/ws/chat/{id}/'])
def test_without_valid_token_closed_4401(chat, path):
    path = path.format(id=chat['id'])

    async def scenario():
        for ws in (socket(path), socket(path, token='not-a-jwt')):
            connected, code = await connect(ws)
            assert not connected and code == CLOSE_UNAUTHENTICATED
    async_to_sync(scenario)()


def test_inactive_user_closed_4401(chat):
    token = str(AccessToken.for_user(chat['cand']))
    chat['cand'].is_active = False
    chat['cand'].save(update_fields=['is_active'])

    async def scenario():
        connected, code = await connect(socket(f'/ws/chat/{chat["id"]}/', token=token))
        assert not connected and code == CLOSE_UNAUTHENTICATED
    async_to_sync(scenario)()


def test_outsider_and_missing_conversation_closed_4403(chat):
    outsider = UserFactory()

    async def scenario():
        for path in (f'/ws/chat/{chat["id"]}/', '/ws/chat/999999/'):
            connected, code = await connect(socket(path, outsider))
            assert not connected and code == CLOSE_FORBIDDEN
    async_to_sync(scenario)()


@pytest.mark.parametrize('origin', [(b'origin', b'http://evil.example'), (b'origin', b'http://localhost:8080'),
                                    None])
def test_foreign_origin_rejected(chat, origin):
    async def scenario():
        connected, _ = await connect(socket(f'/ws/chat/{chat["id"]}/', chat['rec'], origin=origin))
        assert not connected
    async_to_sync(scenario)()


def test_push_failure_does_not_break_sending(chat):
    with mock.patch('chat.services._group_send', side_effect=ConnectionError('redis down')):
        resp = chat['cc'].post(f'{CONVS}{chat["id"]}/messages/', {'text': 'Mimo wszystko'}, format='json')
        assert resp.status_code == 201
        assert chat['cc'].post(f'{CONVS}{chat["id"]}/read/').status_code == 200
    assert chat['rc'].get(f'{CONVS}{chat["id"]}/messages/').json()['results'][-1]['text'] == 'Mimo wszystko'
