"""Jobs a recruiter owns and jobs published on the platform."""

import uuid

from django.db.models import Q
from django.utils import timezone

from jobs.models import Company, Job, ScrapingSource

PLATFORM_SOURCE = 'NextStep'
PLATFORM_URL = 'https://nextstep.local'


def confirmed_claim_job_ids(user=None):
    """Jobs confirmed as "mine" by a recruiter whose company an admin approved."""
    from recruiting.models import JobClaim
    claims = JobClaim.objects.filter(status='confirmed', recruiter__recruiter_profile__company_approved=True)
    if user is not None:
        claims = claims.filter(recruiter=user)
    return claims.values('job_id')


def owned_jobs_q(user):
    """Jobs whose candidates ``user`` may see: published by them or confirmed company jobs."""
    return Q(posted_by=user) | Q(id__in=confirmed_claim_job_ids(user))


def owned_jobs(user):
    return Job.objects.filter(owned_jobs_q(user))


def can_apply_direct(job, confirmed_job_ids=None):
    """Platform jobs and company jobs a recruiter confirmed accept direct applications.
    Pass ``confirmed_job_ids`` (a set) to avoid one query per job in lists."""
    if not job.is_active:
        return False
    if job.posted_by_id is not None:
        return True
    if confirmed_job_ids is not None:
        return job.id in confirmed_job_ids
    return confirmed_claim_job_ids().filter(job_id=job.id).exists()


def platform_source():
    source, _ = ScrapingSource.objects.get_or_create(name=PLATFORM_SOURCE, defaults={'base_url': PLATFORM_URL})
    return source


def poster_company(user):
    """Company shown on an own job: the recruiter's company, else the poster's name."""
    profile = getattr(user, 'recruiter_profile', None)
    name = (profile.company_name if profile else '') or user.get_full_name() or user.username
    company, _ = Company.objects.get_or_create(name=name[:255], defaults={'logo_letter': name[:1].upper()})
    return company


def format_pln(value):
    return f'{value:,}'.replace(',', ' ')


def salary_text(salary_min, salary_max):
    if salary_min and salary_max:
        return f'{format_pln(salary_min)} – {format_pln(salary_max)} zł brutto/mies.'
    if salary_min:
        return f'od {format_pln(salary_min)} zł brutto/mies.'
    if salary_max:
        return f'do {format_pln(salary_max)} zł brutto/mies.'
    return ''


def new_platform_job(user):
    return Job(
        posted_by=user,
        company=poster_company(user),
        source=platform_source(),
        original_url=f'{PLATFORM_URL}/jobs/{uuid.uuid4()}',
        published_at=timezone.now(),
        employment_type='full_time',
    )


def job_payload(job):
    """Job shape used by the recruiter cabinet (frontend/mocks.js jobPayload)."""
    company = job.company
    return {
        'id': job.id,
        'title': job.title,
        'company': {'name': company.name, 'logo_letter': company.logo_letter or company.name[:1],
                    'logo_url': company.logo_url},
        'location': job.location,
        'work_mode': job.work_mode,
        'experience_level': job.experience_level,
        'salary': job.salary or 'do negocjacji',
        'salary_min': job.salary_min,
        'salary_max': job.salary_max,
        'tags': job.tags,
        'required_skills': job.required_skills or job.tags,
        'description': job.description,
        'source_name': job.source.name if job.source_id else '',
        'original_url': '' if job.posted_by_id else job.original_url,
        'published_at': (job.published_at or job.scraped_at).isoformat() if (job.published_at or job.scraped_at) else None,
        'status': 'active' if job.is_active else 'closed',
        'posted_by': job.posted_by_id,
        'can_apply_direct': can_apply_direct(job),
    }
