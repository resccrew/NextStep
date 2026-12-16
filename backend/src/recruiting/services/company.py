"""Find scraped jobs of the recruiter's company and turn them into pending claims."""

import re
import unicodedata

from jobs.models import Job

LEGAL_SUFFIXES = [
    r'sp\.?\s*z\s*o\.?\s*o\.?', r'spółka\s+z\s+ograniczoną\s+odpowiedzialnością', r'sp\.?\s*k\.?\s*a\.?',
    r'sp\.?\s*j\.?', r'sp\.?\s*k\.?', r'spółka\s+akcyjna', r's\.?\s*a\.?', r's\.?\s*c\.?',
    r'ltd\.?', r'limited', r'gmbh', r'inc\.?', r'llc', r'b\.?\s*v\.?', r'plc', r'sa',
]
_SUFFIX_RE = re.compile(r'[\s,]+(?:' + '|'.join(LEGAL_SUFFIXES) + r')\s*$', re.IGNORECASE)
_QUOTES_RE = re.compile(r'["\'„”“«»`]')


def normalize_company_name(name):
    """'„Nordwave Software” Sp. z o.o.' -> 'nordwave software'."""
    value = unicodedata.normalize('NFKC', name or '')
    value = _QUOTES_RE.sub('', value).strip()
    previous = None
    while previous != value:  # "X S.A. Sp. k." style chains
        previous = value
        value = _SUFFIX_RE.sub('', value).strip(' ,.-')
    return re.sub(r'\s+', ' ', value).casefold()


def same_company(a, b):
    """Equal after normalization, or one is the other plus extra words ('nordwave' / 'nordwave software')."""
    a, b = normalize_company_name(a), normalize_company_name(b)
    if not a or not b:
        return False
    return a == b or a.startswith(b + ' ') or b.startswith(a + ' ')


def company_jobs(company_name):
    """Active scraped jobs (not platform ones) whose company matches ``company_name``."""
    normalized = normalize_company_name(company_name)
    if len(normalized) < 2:
        return []
    first_word = normalized.split(' ')[0]
    candidates = (Job.objects.filter(is_active=True, posted_by__isnull=True, company__name__icontains=first_word)
                  .select_related('company'))
    return [job for job in candidates if same_company(job.company.name, company_name)]


def create_claims(profile, *, mark_new):
    """Pending claims for matching jobs not yet claimed by this recruiter; returns how many."""
    from recruiting.models import JobClaim

    known = set(JobClaim.objects.filter(recruiter_id=profile.user_id).values_list('job_id', flat=True))
    new = [JobClaim(recruiter_id=profile.user_id, job=job, is_new=mark_new)
           for job in company_jobs(profile.company_name) if job.id not in known]
    JobClaim.objects.bulk_create(new, ignore_conflicts=True)
    return len(new)
