"""Shared helpers + password reset (users) tests for one-time e-mail codes."""

import re
from datetime import timedelta

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from users.models import EmailCode
from users.tasks import send_code_email
from users.tests.factories import UserFactory

pytestmark = pytest.mark.django_db


@pytest.fixture
def inline_mail(monkeypatch, django_capture_on_commit_callbacks, mailoutbox):
    """Run the e-mail task inline (no broker) and expose a helper returning the last code."""
    monkeypatch.setattr(send_code_email, 'apply_async',
                        lambda args, **kw: send_code_email.apply(args=args))

    class Mail:
        outbox = mailoutbox

        @staticmethod
        def capture():
            return django_capture_on_commit_callbacks(execute=True)

        @staticmethod
        def last_code():
            return re.search(r'\b(\d{6})\b', mailoutbox[-1].body).group(1)

    return Mail


def wrong(code):
    return f'{(int(code) + 1) % 1_000_000:06d}'


def test_reset_unknown_email_gives_same_answer_and_sends_nothing(inline_mail):
    with inline_mail.capture():
        resp = APIClient().post('/api/users/password-reset/', {'email': 'nobody@example.com'}, format='json')
    assert resp.status_code == 200
    assert 'Jeśli konto istnieje' in resp.json()['detail']
    assert inline_mail.outbox == []


def test_reset_flow_changes_password_once(inline_mail):
    user = UserFactory(email='kasia@example.com')
    client = APIClient()
    with inline_mail.capture():
        assert client.post('/api/users/password-reset/', {'email': 'KASIA@example.com'}, format='json').status_code == 200
    code = inline_mail.last_code()
    stored = EmailCode.objects.get(user=user)
    assert code not in stored.code_hash  # only a hash is kept

    resp = client.post('/api/users/password-reset/confirm/',
                       {'email': 'kasia@example.com', 'code': code, 'new_password': 'NoweHaslo123'}, format='json')
    assert resp.status_code == 200
    user.refresh_from_db()
    assert user.check_password('NoweHaslo123')

    again = client.post('/api/users/password-reset/confirm/',
                        {'email': 'kasia@example.com', 'code': code, 'new_password': 'Inne12345'}, format='json')
    assert again.status_code == 400
    assert again.json()['code'] == 'code_expired'


def test_reset_wrong_code_counts_attempts_then_locks(inline_mail):
    UserFactory(email='kasia@example.com')
    client = APIClient()
    with inline_mail.capture():
        client.post('/api/users/password-reset/', {'email': 'kasia@example.com'}, format='json')
    bad = wrong(inline_mail.last_code())
    payload = {'email': 'kasia@example.com', 'code': bad, 'new_password': 'NoweHaslo123'}
    first = client.post('/api/users/password-reset/confirm/', payload, format='json')
    assert first.status_code == 400
    assert first.json()['code'] == 'invalid_code'
    assert first.json()['attempts_left'] == 4
    for _ in range(3):
        client.post('/api/users/password-reset/confirm/', payload, format='json')
    fifth = client.post('/api/users/password-reset/confirm/', payload, format='json')
    assert fifth.status_code == 429
    assert fifth.json()['code'] == 'too_many_attempts'
    # even the right code is refused now
    payload['code'] = inline_mail.last_code()
    assert client.post('/api/users/password-reset/confirm/', payload, format='json').status_code == 429


def test_reset_expired_code(inline_mail):
    user = UserFactory(email='kasia@example.com')
    client = APIClient()
    with inline_mail.capture():
        client.post('/api/users/password-reset/', {'email': 'kasia@example.com'}, format='json')
    EmailCode.objects.filter(user=user).update(expires_at=timezone.now() - timedelta(seconds=1))
    resp = client.post('/api/users/password-reset/confirm/',
                       {'email': 'kasia@example.com', 'code': inline_mail.last_code(), 'new_password': 'NoweHaslo123'},
                       format='json')
    assert resp.status_code == 400
    assert resp.json()['code'] == 'code_expired'


def test_reset_short_password_is_a_field_error(inline_mail):
    resp = APIClient().post('/api/users/password-reset/confirm/',
                            {'email': 'kasia@example.com', 'code': '123456', 'new_password': 'short'}, format='json')
    assert resp.status_code == 400
    assert 'new_password' in resp.json()


def test_reset_request_within_cooldown_keeps_the_first_code(inline_mail):
    UserFactory(email='kasia@example.com')
    client = APIClient()
    with inline_mail.capture():
        client.post('/api/users/password-reset/', {'email': 'kasia@example.com'}, format='json')
        client.post('/api/users/password-reset/', {'email': 'kasia@example.com'}, format='json')
    assert len(inline_mail.outbox) == 1


def test_settings_toggle_open_to_offers_shows_in_me():
    user = UserFactory()
    client = APIClient()
    client.force_authenticate(user)
    resp = client.patch('/api/users/settings/', {'open_to_offers': True}, format='json')
    assert resp.status_code == 200
    assert resp.json()['open_to_offers'] is True
    me = client.get('/api/users/me/').json()
    assert me['open_to_offers'] is True
    assert me['recruiter'] is None


def test_public_register_cannot_create_recruiter():
    resp = APIClient().post('/api/users/register/', {
        'username': 'x', 'email': 'x@firma.pl', 'password': 'StrongPass123!', 'account_type': 'recruiter'},
        format='json')
    assert resp.status_code == 400
    assert 'account_type' in resp.json()


def test_public_register_stores_name():
    resp = APIClient().post('/api/users/register/', {
        'username': 'kasia', 'email': 'kasia@example.com', 'password': 'StrongPass123!', 'name': 'Kasia Wójcik'},
        format='json')
    assert resp.status_code == 201
    assert resp.json()['user']['name'] == 'Kasia Wójcik'


def test_login_email_is_case_insensitive():
    UserFactory(email='anna@nordwave.pl')
    resp = APIClient().post('/api/users/login/', {'email': ' Anna@Nordwave.PL', 'password': 'testpass123'},
                            format='json')
    assert resp.status_code == 200


def test_login_ambiguous_case_needs_exact_email():
    UserFactory(email='Anna@nordwave.pl')
    UserFactory(email='anna@nordwave.pl')
    client = APIClient()
    assert client.post('/api/users/login/', {'email': 'ANNA@nordwave.pl', 'password': 'testpass123'},
                       format='json').status_code == 401
    assert client.post('/api/users/login/', {'email': 'Anna@nordwave.pl', 'password': 'testpass123'},
                       format='json').status_code == 200
