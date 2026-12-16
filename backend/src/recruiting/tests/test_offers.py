import json
from unittest import mock

import pytest
from rest_framework.test import APIClient

from chat.models import Conversation, Message
from recruiting.models import Application, Offer, TalentSearch
from recruiting.tests.factories import CandidateFactory, OwnJobFactory, RecruiterFactory

pytestmark = pytest.mark.django_db

OFFERS = '/api/recruiting/offers/'
GENERATE = '/api/recruiting/offers/generate/'
TEXT = 'Cześć! Mamy dla Ciebie ciekawą propozycję pracy w zespole platformy.'


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def ctx():
    rec = RecruiterFactory().user
    job = OwnJobFactory(posted_by=rec)
    open_cand = CandidateFactory(user__first_name='Ola', user__last_name='Otwarta')
    closed = CandidateFactory(open_to_offers=False)
    applicant = CandidateFactory(open_to_offers=False)
    Application.objects.create(job=job, candidate=applicant.user)
    return {'rec': rec, 'job': job, 'open': open_cand, 'closed': closed, 'applicant': applicant}


def send(client, ids, **extra):
    return client.post(OFFERS, {'candidate_ids': ids, 'title': 'Propozycja: Python', 'terms': '15–20 tys. · Zdalnie',
                                'text': TEXT, **extra}, format='json')


def test_send_opens_conversation_with_first_message(ctx):
    resp = send(client_for(ctx['rec']), [ctx['open'].user_id, ctx['applicant'].user_id], job_id=ctx['job'].id)
    assert resp.status_code == 201
    data = resp.json()
    assert len(data['sent']) == 2 and data['failed'] == []
    offer = data['sent'][0]
    assert offer['status'] == 'sent' and offer['job_title'] == ctx['job'].title
    assert offer['company_name'] == 'Nordwave Software'
    conv = Conversation.objects.get(recruiter=ctx['rec'], candidate=ctx['open'].user)
    msg = Message.objects.get(conversation=conv)
    assert msg.sender == ctx['rec'] and msg.text.startswith('[Propozycja: Python] Cześć!')
    assert Application.objects.get(candidate=ctx['applicant'].user).status == 'offer_sent'


def test_only_reachable_candidates_and_no_duplicates(ctx):
    client = client_for(ctx['rec'])
    first = send(client, [ctx['open'].user_id, ctx['closed'].user_id, 999999, ctx['open'].user_id]).json()
    assert [o['candidate_id'] for o in first['sent']] == [ctx['open'].user_id]
    assert {f['candidate_id']: f['reason'] for f in first['failed']} == {
        ctx['closed'].user_id: 'not_available', 999999: 'not_available'}
    again = send(client, [ctx['open'].user_id]).json()
    assert again['sent'] == [] and again['failed'][0]['reason'] == 'already_sent'
    assert Conversation.objects.count() == 1


def test_send_validation_and_permissions(ctx):
    client = client_for(ctx['rec'])
    assert client.post(OFFERS, {'candidate_ids': [], 'text': TEXT}, format='json').status_code == 400
    assert 'text' in client.post(OFFERS, {'candidate_ids': [1], 'text': 'krótko'}, format='json').json()
    foreign_job = OwnJobFactory()
    assert send(client, [ctx['open'].user_id], job_id=foreign_job.id).status_code == 400
    other_search = TalentSearch.objects.create(recruiter=RecruiterFactory().user, parsed={})
    assert send(client, [ctx['open'].user_id], talent_search_id=other_search.id).status_code == 400
    assert send(client_for(ctx['open'].user), [ctx['closed'].user_id]).status_code == 403
    assert not Offer.objects.exists()


def test_candidate_flow_accept_reveals_identity(ctx):
    rec_client = client_for(ctx['rec'])
    send(rec_client, [ctx['open'].user_id])
    cand_client = client_for(ctx['open'].user)

    received = cand_client.get(OFFERS).json()
    assert received['count'] == 1
    offer = received['results'][0]
    assert offer['recruiter_name'] == 'Anna Rekruter'

    mine = rec_client.get(OFFERS).json()['results'][0]
    assert mine['candidate_is_anonymous'] is True and mine['candidate_name'] == f'Kandydat #{ctx["open"].user_id}'
    card = next(c for c in rec_client.get('/api/recruiting/candidates/').json()['results']
                if c['id'] == ctx['open'].user_id)
    assert card['is_anonymous'] is True and card['offer_status'] == 'sent' and card['conversation_id']

    assert cand_client.patch(f'{OFFERS}{offer["id"]}/', {'status': 'viewed'}, format='json').json()['status'] == 'viewed'
    accepted = cand_client.patch(f'{OFFERS}{offer["id"]}/', {'status': 'accepted'}, format='json').json()
    assert accepted['status'] == 'accepted'

    mine = rec_client.get(OFFERS).json()['results'][0]
    assert mine['candidate_is_anonymous'] is False and mine['candidate_name'] == 'Ola Otwarta'
    card = next(c for c in rec_client.get('/api/recruiting/candidates/').json()['results']
                if c['id'] == ctx['open'].user_id)
    assert card['is_anonymous'] is False and card['email'] == ctx['open'].user.email
    assert card['offer_status'] == 'accepted'

    cand_client.patch(f'{OFFERS}{offer["id"]}/', {'status': 'declined'}, format='json')
    assert rec_client.get(OFFERS).json()['results'][0]['candidate_is_anonymous'] is True


def test_viewed_does_not_undo_a_decision_and_only_candidate_decides(ctx):
    rec_client = client_for(ctx['rec'])
    offer_id = send(rec_client, [ctx['open'].user_id]).json()['sent'][0]['id']
    cand_client = client_for(ctx['open'].user)
    cand_client.patch(f'{OFFERS}{offer_id}/', {'status': 'declined'}, format='json')
    assert cand_client.patch(f'{OFFERS}{offer_id}/', {'status': 'viewed'}, format='json').json()['status'] == 'declined'
    assert cand_client.patch(f'{OFFERS}{offer_id}/', {'status': 'sent'}, format='json').status_code == 400
    assert rec_client.patch(f'{OFFERS}{offer_id}/', {'status': 'accepted'}, format='json').status_code == 404
    other = client_for(CandidateFactory().user)
    assert other.patch(f'{OFFERS}{offer_id}/', {'status': 'accepted'}, format='json').status_code == 404


class FakeLLM:
    def __init__(self, answer):
        self.answer, self.prompts = answer, []

    def complete(self, prompt, max_tokens=500, temperature=0.2):
        self.prompts.append(prompt)
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def test_generate_with_llm_and_no_personal_data(ctx):
    llm = FakeLLM(json.dumps({'title': 'Python w Nordwave', 'terms': '15–20 tys. zł · Zdalnie',
                              'text': 'Dzień dobry! ' + 'Mamy ciekawą rolę dla Ciebie. ' * 3}))
    with mock.patch('recruiting.services.offer_writer.get_llm_client', return_value=llm):
        resp = client_for(ctx['rec']).post(GENERATE, {'candidate_id': ctx['open'].user_id, 'job_id': ctx['job'].id,
                                                      'variant': 2}, format='json')
    assert resp.status_code == 200
    assert resp.json()['title'] == 'Python w Nordwave'
    prompt = llm.prompts[0]
    assert ctx['job'].title in prompt and 'Nordwave Software' in prompt
    user = ctx['open'].user
    assert user.first_name not in prompt and user.email not in prompt and 'SECRET CV' not in prompt
    assert ctx['open'].role not in prompt


def test_generate_falls_back_to_template(ctx):
    with mock.patch('recruiting.services.offer_writer.get_llm_client', return_value=FakeLLM(RuntimeError('down'))):
        data = client_for(ctx['rec']).post(GENERATE, {'job_id': ctx['job'].id, 'variant': 2}, format='json').json()
    assert data['title'] == f'Propozycja współpracy: {ctx["job"].title}'
    assert data['text'].startswith('Dzień dobry! W Nordwave Software')
    search = TalentSearch.objects.create(recruiter=ctx['rec'], parsed={'role': 'Data Engineer', 'formats': ['remote']})
    with mock.patch('recruiting.services.offer_writer.get_llm_client', return_value=FakeLLM('not json')):
        data = client_for(ctx['rec']).post(GENERATE, {'talent_search_id': search.id}, format='json').json()
    assert data['title'] == 'Propozycja współpracy: Data Engineer' and data['terms'] == 'Zdalnie'


def test_generate_ignores_unreachable_candidate(ctx):
    llm = FakeLLM(RuntimeError('down'))
    with mock.patch('recruiting.services.offer_writer.get_llm_client', return_value=llm):
        resp = client_for(ctx['rec']).post(GENERATE, {'candidate_id': ctx['closed'].user_id}, format='json')
    assert resp.status_code == 200
    assert 'nieznane' in llm.prompts[0]  # no skills of a candidate the recruiter may not contact


def test_independent_recruiter_template_has_no_fake_company():
    from recruiting.models import RecruiterProfile
    indie = RecruiterFactory(kind=RecruiterProfile.KIND_INDEPENDENT, company_name='').user
    search = TalentSearch.objects.create(recruiter=indie, parsed={'role': 'QA Engineer'})
    with mock.patch('recruiting.services.offer_writer.get_llm_client', return_value=FakeLLM(RuntimeError('x'))):
        data = client_for(indie).post(GENERATE, {'talent_search_id': search.id}, format='json').json()
    assert data['text'].startswith('Cześć! Rekrutuję na stanowisko QA Engineer')
    assert 'Zespół' not in data['text']
