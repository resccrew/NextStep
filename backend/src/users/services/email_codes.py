"""One-time e-mail codes: recruiter e-mail verification and password reset.

Rules (shared with the frontend mock): 6 digits, valid 15 minutes, 5 wrong attempts
per code, a new code at most once per 60 seconds. Only an HMAC of the code is stored.
"""

import hashlib
import hmac
import logging
import secrets
from dataclasses import dataclass
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from users.models import EmailCode

logger = logging.getLogger(__name__)

CODE_TTL = timedelta(minutes=15)
MAX_ATTEMPTS = 5
RESEND_COOLDOWN_SECONDS = 60

# check_code() outcomes
OK = 'ok'
MISSING = 'missing'
EXPIRED = 'expired'
TOO_MANY = 'too_many'
INVALID = 'invalid'


@dataclass(frozen=True)
class CodeCheck:
    status: str
    attempts_left: int = 0


def _hash(user, purpose, code):
    message = f'{user.pk}:{purpose}:{code}'.encode()
    return hmac.new(settings.SECRET_KEY.encode(), message, hashlib.sha256).hexdigest()


def resend_wait_seconds(user, purpose):
    """Seconds until a new code may be sent (0 = now)."""
    current = EmailCode.objects.filter(user=user, purpose=purpose).first()
    if current is None:
        return 0
    ready_at = current.sent_at + timedelta(seconds=RESEND_COOLDOWN_SECONDS)
    return max(0, int((ready_at - timezone.now()).total_seconds() + 0.999))


def issue_code(user, purpose):
    """Create a fresh code (replacing any previous one) and queue the e-mail."""
    code = f'{secrets.randbelow(1_000_000):06d}'
    now = timezone.now()
    EmailCode.objects.update_or_create(
        user=user, purpose=purpose,
        defaults={'code_hash': _hash(user, purpose, code), 'attempts': 0,
                  'sent_at': now, 'expires_at': now + CODE_TTL},
    )
    deliver_code(user.pk, purpose, code)
    return code


def check_code(user, purpose, code):
    """Validate ``code``; a wrong code costs an attempt, a correct one is consumed."""
    with transaction.atomic():
        current = EmailCode.objects.select_for_update().filter(user=user, purpose=purpose).first()
        if current is None:
            return CodeCheck(MISSING)
        if current.attempts >= MAX_ATTEMPTS:
            return CodeCheck(TOO_MANY)
        if current.expires_at <= timezone.now():
            return CodeCheck(EXPIRED)
        if not hmac.compare_digest(current.code_hash, _hash(user, purpose, str(code))):
            current.attempts += 1
            current.save(update_fields=['attempts'])
            left = MAX_ATTEMPTS - current.attempts
            return CodeCheck(TOO_MANY) if left <= 0 else CodeCheck(INVALID, left)
        current.delete()
        return CodeCheck(OK)


def deliver_code(user_id, purpose, code):
    """Send the e-mail through Celery after commit; without a broker send it inline,
    so the dev stand (console e-mail backend, no Celery) still shows the code."""
    from users.tasks import send_code_email

    def _send():
        try:
            send_code_email.apply_async(args=(user_id, purpose, code), retry=False, ignore_result=True)
        except Exception as exc:  # broker errors differ by transport
            logger.warning('Broker unavailable (%s), sending %s e-mail inline', exc, purpose)
            send_code_email.apply(args=(user_id, purpose, code))

    transaction.on_commit(_send)
