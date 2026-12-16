"""HTTP answers for e-mail code checks; codes match the frontend contract (mocks.js)."""

from rest_framework import status
from rest_framework.response import Response

from users.services import email_codes

CODE_EXPIRED = {'code': 'code_expired', 'detail': 'Kod wygasł. Wyślij nowy kod.'}
TOO_MANY = {'code': 'too_many_attempts', 'detail': 'Przekroczono limit 5 prób. Wyślij nowy kod.'}


def invalid_code(attempts_left=None):
    body = {'code': 'invalid_code', 'detail': 'Nieprawidłowy kod.'}
    if attempts_left is not None:
        body['detail'] = f'Nieprawidłowy kod. Pozostało prób: {attempts_left}.'
        body['attempts_left'] = attempts_left
    return Response(body, status=status.HTTP_400_BAD_REQUEST)


def check_failed_response(check):
    """Response for a failed ``email_codes.check_code`` result."""
    if check.status == email_codes.TOO_MANY:
        return Response(TOO_MANY, status=status.HTTP_429_TOO_MANY_REQUESTS)
    if check.status in (email_codes.EXPIRED, email_codes.MISSING):
        return Response(CODE_EXPIRED, status=status.HTTP_400_BAD_REQUEST)
    return invalid_code(check.attempts_left)


def cooldown_response(wait, code, detail):
    return Response({'code': code, 'detail': detail, 'retry_after': wait},
                    status=status.HTTP_429_TOO_MANY_REQUESTS, headers={'Retry-After': str(wait)})
