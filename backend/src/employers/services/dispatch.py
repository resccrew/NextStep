"""Safe Celery dispatch: an unavailable broker must never break a database save."""

import logging

from django.db import transaction

logger = logging.getLogger(__name__)


def _send(task, args):
    try:
        task.apply_async(args=args, retry=False, ignore_result=True)
    except Exception as exc:  # broker errors differ by transport; none may propagate
        logger.warning('Could not dispatch %s%s: %s', task.name, args, exc)


def dispatch_after_commit(task, *args):
    """Queue ``task`` once the surrounding transaction commits; swallow broker errors."""
    transaction.on_commit(lambda: _send(task, args))
