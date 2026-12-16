"""Company job search lifecycle: idle -> pending -> in_progress -> completed | failed."""

import logging
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from recruiting.models import RecruiterProfile
from recruiting.services.company import create_claims

logger = logging.getLogger(__name__)

RUNNING = ('pending', 'in_progress')
# A search still "running" after this long is treated as failed (worker died, broker lost).
STALE_AFTER = timedelta(minutes=30)


def refresh_cooldown_seconds():
    return int(getattr(settings, 'RECRUITER_REFRESH_COOLDOWN', 300))


def is_running(profile):
    if profile.company_scrape_status not in RUNNING:
        return False
    started = profile.scrape_started_at
    return started is not None and timezone.now() - started < STALE_AFTER


def effective_status(profile):
    if profile.company_scrape_status in RUNNING and not is_running(profile):
        return 'failed'
    return profile.company_scrape_status


def refresh_wait_seconds(profile):
    if profile.last_refresh_at is None:
        return 0
    ready = profile.last_refresh_at + timedelta(seconds=refresh_cooldown_seconds())
    return max(0, int((ready - timezone.now()).total_seconds() + 0.999))


def _set(profile_id, **fields):
    RecruiterProfile.objects.filter(pk=profile_id).update(**fields)


def start_company_search(profile, *, refresh):
    """Mark the search pending and queue it after commit. Without a broker (dev stand) only
    already stored jobs are matched, inline, so the status never hangs on "pending"."""
    from recruiting.tasks import scrape_company_jobs

    now = timezone.now()
    fields = {'company_scrape_status': 'pending', 'scrape_started_at': now, 'scrape_finished_at': None}
    if refresh:
        fields['last_refresh_at'] = now
    _set(profile.pk, **fields)
    for key, value in fields.items():
        setattr(profile, key, value)

    def _send():
        try:
            scrape_company_jobs.apply_async(args=(profile.pk, refresh), retry=False, ignore_result=True)
        except Exception as exc:  # broker errors differ by transport
            logger.warning('Broker unavailable (%s): matching stored jobs for recruiter %s inline', exc, profile.pk)
            match_stored_jobs(profile.pk, refresh)

    transaction.on_commit(_send)


def match_stored_jobs(profile_id, mark_new):
    profile = RecruiterProfile.objects.filter(pk=profile_id).first()
    if profile is None:
        return 0
    found = create_claims(profile, mark_new=mark_new)
    _set(profile_id, company_scrape_status='completed', scrape_finished_at=timezone.now())
    return found


def run_company_search(profile_id, refresh):
    """Scrape both sources for the company name, then create pending claims."""
    from jobs.scraper import PracaPlScraper
    from jobs.theprotocol_scraper import TheProtocolScraper

    profile = RecruiterProfile.objects.filter(pk=profile_id).first()
    if profile is None or not profile.company_name:
        return 0
    _set(profile_id, company_scrape_status='in_progress')
    failures = 0
    for scraper_class in (TheProtocolScraper, PracaPlScraper):
        try:
            scraper_class().scrape_single_kw(profile.company_name)
        except Exception as exc:
            failures += 1
            logger.warning('[recruiting] %s failed for recruiter %s: %s', scraper_class.__name__, profile_id, exc)
    try:
        found = create_claims(profile, mark_new=refresh)
    except Exception:
        logger.exception('[recruiting] claim creation failed for recruiter %s', profile_id)
        _set(profile_id, company_scrape_status='failed', scrape_finished_at=timezone.now())
        raise
    status = 'failed' if failures == 2 and found == 0 else 'completed'
    _set(profile_id, company_scrape_status=status, scrape_finished_at=timezone.now())
    return found
