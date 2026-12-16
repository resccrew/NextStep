from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from recruiting.models import RecruiterProfile
from users.models import EmailCode, User
from users.tests.factories import UserFactory
from users.tests.test_email_codes_api import inline_mail, wrong  # noqa: F401 (fixture)

pytestmark = pytest.mark.django_db

REGISTER = '/api/recruiting/register/'
VERIFY = '/api/recruiting/verify-email/'
RESEND = '/api/recruiting/resend-code/'


def register(client, **overrides):
    payload = {'email': 'anna@nordwave.pl', 'password': 'nextstep123', 'name': 'Anna Kowalska',
               'company_name': 'Nordwave Software', **overrides}
    return client.post(REGISTER, payload, format='json')


def authed(user_json, client=None):
    client = client or APIClient()
    client.force_authenticate(User.objects.get(pk=user_json['id']))
    return client


def test_corporate_email_creates_unverified_company_recruiter_and_mails_code(inline_mail):
    with inline_mail.capture():
        resp = register(APIClient())
    assert resp.status_code == 201
    body = resp.json()
    assert body['access'] and body['refresh']
    user = body['user']
    assert user['account_type'] == 'recruiter'
    assert user['name'] == 'Anna Kowalska'
    assert user['recruiter'] == {
        'kind': 'company', 'company_name': 'Nordwave Software', 'email_domain': 'nordwave.pl',
        'email_verified': False, 'company_approved': False, 'company_scrape_status': 'idle',
        'has_vacancies': False,
    }
    assert len(inline_mail.outbox) == 1
    assert inline_mail.outbox[0].to == ['anna@nordwave.pl']


def test_public_email_creates_verified_independent_recruiter_without_code(inline_mail):
    with inline_mail.capture():
        resp = register(APIClient(), email='Piotr.Z@Gmail.com', company_name='Ignored Ltd')
    assert resp.status_code == 201
    rec = resp.json()['user']['recruiter']
    assert rec['kind'] == 'independent'
    assert rec['email_verified'] is True
    assert rec['company_name'] == ''
    assert resp.json()['user']['email'] == 'piotr.z@gmail.com'
    assert inline_mail.outbox == []
    assert not EmailCode.objects.exists()


def test_corporate_email_requires_company_name():
    resp = register(APIClient(), company_name='  ')
    assert resp.status_code == 400
    assert 'company_name' in resp.json()


@pytest.mark.parametrize('field,value', [('password', 'short'), ('name', ''), ('email', 'not-an-email')])
def test_register_validation(field, value):
    resp = register(APIClient(), **{field: value})
    assert resp.status_code == 400
    assert field in resp.json()


def test_register_duplicate_email_case_insensitive():
    UserFactory(email='anna@nordwave.pl')
    resp = register(APIClient(), email='ANNA@nordwave.pl')
    assert resp.status_code == 400
    assert 'email' in resp.json()


def test_login_returns_recruiter_block():
    register(APIClient(), email='piotr@gmail.com')
    resp = APIClient().post('/api/users/login/', {'email': 'piotr@gmail.com', 'password': 'nextstep123'}, format='json')
    assert resp.status_code == 200
    assert resp.json()['user']['recruiter']['kind'] == 'independent'


def test_verify_with_right_code(inline_mail):
    with inline_mail.capture():
        user = register(APIClient()).json()['user']
    client = authed(user)
    resp = client.post(VERIFY, {'code': inline_mail.last_code()}, format='json')
    assert resp.status_code == 200
    assert resp.json()['user']['recruiter']['email_verified'] is True
    assert RecruiterProfile.objects.get(user_id=user['id']).email_verified
    # verifying again is harmless
    again = client.post(VERIFY, {'code': '000000'}, format='json')
    assert again.status_code == 200


def test_verify_wrong_code_limit(inline_mail):
    with inline_mail.capture():
        user = register(APIClient()).json()['user']
    client = authed(user)
    bad = wrong(inline_mail.last_code())
    first = client.post(VERIFY, {'code': bad}, format='json')
    assert first.status_code == 400
    assert first.json() == {'code': 'invalid_code', 'detail': 'Nieprawidłowy kod. Pozostało prób: 4.',
                            'attempts_left': 4}
    for _ in range(3):
        client.post(VERIFY, {'code': bad}, format='json')
    assert client.post(VERIFY, {'code': bad}, format='json').json()['code'] == 'too_many_attempts'
    locked = client.post(VERIFY, {'code': inline_mail.last_code()}, format='json')
    assert locked.status_code == 429


def test_verify_expired_code(inline_mail):
    with inline_mail.capture():
        user = register(APIClient()).json()['user']
    EmailCode.objects.update(expires_at=timezone.now() - timedelta(minutes=1))
    resp = authed(user).post(VERIFY, {'code': inline_mail.last_code()}, format='json')
    assert resp.status_code == 400
    assert resp.json()['code'] == 'code_expired'


def test_verify_code_format():
    user = register(APIClient()).json()['user']
    resp = authed(user).post(VERIFY, {'code': '12ab'}, format='json')
    assert resp.status_code == 400
    assert resp.json()['code'] == ['Kod składa się z 6 cyfr.']


@pytest.mark.parametrize('url', [VERIFY, RESEND])
def test_code_endpoints_are_recruiter_only(url):
    client = APIClient()
    client.force_authenticate(UserFactory())
    assert client.post(url, {'code': '123456'}, format='json').status_code == 403
    assert APIClient().post(url, {}, format='json').status_code == 401


def test_resend_cooldown_then_new_code_replaces_old(inline_mail):
    with inline_mail.capture():
        user = register(APIClient()).json()['user']
    old_code = inline_mail.last_code()
    client = authed(user)
    cooldown = client.post(RESEND, {}, format='json')
    assert cooldown.status_code == 429
    assert cooldown.json()['code'] == 'resend_cooldown'
    assert 0 < cooldown.json()['retry_after'] <= 60
    assert cooldown['Retry-After'] == str(cooldown.json()['retry_after'])

    EmailCode.objects.update(sent_at=timezone.now() - timedelta(seconds=61))
    with inline_mail.capture():
        resp = client.post(RESEND, {}, format='json')
    assert resp.status_code == 200
    assert resp.json()['resend_available_in'] == 60
    new_code = inline_mail.last_code()
    if new_code != old_code:
        assert client.post(VERIFY, {'code': old_code}, format='json').json()['code'] == 'invalid_code'
    assert client.post(VERIFY, {'code': new_code}, format='json').status_code == 200


def test_resend_for_verified_recruiter_is_rejected():
    user = register(APIClient(), email='piotr@gmail.com').json()['user']
    resp = authed(user).post(RESEND, {}, format='json')
    assert resp.status_code == 400


def test_registration_is_throttled(monkeypatch):
    from rest_framework.throttling import ScopedRateThrottle
    monkeypatch.setattr(ScopedRateThrottle, 'THROTTLE_RATES', {'email_codes': '2/hour'})
    client = APIClient()
    register(client, email='a@gmail.com')
    register(client, email='b@gmail.com')
    assert register(client, email='c@gmail.com').status_code == 429
