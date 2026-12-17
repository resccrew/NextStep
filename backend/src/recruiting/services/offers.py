"""Sending offers: who may receive one, and what sending does (conversation + message)."""

from django.db import transaction

from chat.services import get_or_open_conversation, post_message
from users.serializers import resolve_avatar_url
from recruiting.models import Application, Offer
from recruiting.services.candidates import (
    applicant_ids, candidate_label, candidate_pool, revealed_candidate_ids,
)
from recruiting.services.jobs import owned_jobs

MAX_RECIPIENTS = 50


def reachable_candidates(recruiter, candidate_ids):
    """{user_id: profile} of requested candidates the recruiter may contact: applicants of
    the recruiter's jobs and candidates open to offers (the same pool as the lists)."""
    applied = applicant_ids(owned_jobs(recruiter).values_list('id', flat=True))
    pool = candidate_pool(applied).filter(user_id__in=list(candidate_ids))
    return {profile.user_id: profile for profile in pool}


def send_offers(recruiter, candidate_ids, *, title, terms, text, job=None, talent_search=None):
    """One offer per candidate. Returns (sent offers, failed [{candidate_id, reason}])."""
    reachable = reachable_candidates(recruiter, candidate_ids)
    active = set(Offer.objects.filter(recruiter=recruiter, candidate_id__in=list(candidate_ids), job=job,
                                      status__in=Offer.ACTIVE_STATUSES).values_list('candidate_id', flat=True))
    sent, failed = [], []
    for candidate_id in candidate_ids:
        profile = reachable.get(candidate_id)
        if profile is None:
            failed.append({'candidate_id': candidate_id, 'reason': 'not_available'})
            continue
        if candidate_id in active:
            failed.append({'candidate_id': candidate_id, 'reason': 'already_sent'})
            continue
        with transaction.atomic():
            conversation = get_or_open_conversation(recruiter, profile.user, job)
            offer = Offer.objects.create(recruiter=recruiter, candidate=profile.user, job=job,
                                         talent_search=talent_search, conversation=conversation,
                                         title=title, terms=terms, text=text)
            message = f'[{title}] {text}' if not terms else f'[{title}] {text}\n\n{terms}'
            post_message(conversation, recruiter, message[:5000])
            if job is not None:
                Application.objects.filter(job=job, candidate=profile.user).update(status='offer_sent')
        sent.append(offer)
    return sent, failed


def recruiter_display(recruiter):
    profile = getattr(recruiter, 'recruiter_profile', None)
    name = recruiter.get_full_name() or recruiter.username
    return {'company_name': (profile.company_name if profile else '') or name, 'recruiter_name': name}


def offer_payload(offer, viewer, revealed_ids=None):
    """Offer as the cabinet shows it; candidate identity follows ``revealed_candidate_ids``."""
    if revealed_ids is None:
        revealed_ids = revealed_candidate_ids(offer.recruiter, [offer.candidate_id])
    revealed = viewer.id == offer.candidate_id or offer.candidate_id in revealed_ids
    return {
        'id': offer.id,
        'recruiter_id': offer.recruiter_id,
        'candidate_id': offer.candidate_id,
        'job_id': offer.job_id,
        'talent_search_id': offer.talent_search_id,
        'conversation_id': offer.conversation_id,
        'title': offer.title,
        'terms': offer.terms,
        'text': offer.text,
        'status': offer.status,
        'created_at': offer.created_at.isoformat(),
        'candidate_name': candidate_label(offer.candidate, revealed),
        'candidate_is_anonymous': not revealed,
        'candidate_avatar_url': resolve_avatar_url(offer.candidate) if revealed else None,
        'candidate_avatar_variant': None,
        'job_title': offer.job.title if offer.job_id else '',
        **recruiter_display(offer.recruiter),
    }
