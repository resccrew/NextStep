import logging

from celery import shared_task

from employers.services.dispatch import dispatch_after_commit
from employers.services.matching import recompute_matches, recompute_profile_matches
from employers.services.rerank import rerank_top
from jobs.models import Job
from users.models import UserProfile

logger = logging.getLogger(__name__)


@shared_task
def recompute_job_matches(job_id):
    job = Job.objects.filter(pk=job_id, employer__status='verified').first()
    if job is None:
        return f'[employers] job {job_id} not found or not linked'
    count = recompute_matches(job)
    dispatch_after_commit(rerank_top20, job.pk)
    return f'[employers] job {job_id}: {count} candidates scored'


@shared_task
def recompute_profile_job_matches(profile_id):
    profile = UserProfile.objects.filter(pk=profile_id).first()
    if profile is None:
        return f'[employers] profile {profile_id} not found'
    touched = recompute_profile_matches(profile)
    for job_id in touched:
        dispatch_after_commit(rerank_top20, job_id)
    return f'[employers] profile {profile_id}: {len(touched)} jobs refreshed'


@shared_task
def rerank_top20(job_id):
    job = Job.objects.filter(pk=job_id, employer__status='verified').first()
    if job is None:
        return f'[employers] job {job_id} not found or not linked'
    result = rerank_top(job)
    return f'[employers] rerank job {job_id}: {result.status}'
