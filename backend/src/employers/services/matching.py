"""Candidate matching for employers.

Pipeline: (1) hard filter -> (2) formula score 0-100 -> (3) AI re-rank of the
top 20 (see ``rerank.py``). Weights: required skills 45, nice-to-have 15,
level 15, salary 10, format 5, verified skills 10.
"""

from django.db.models import Q, QuerySet
from django.utils import timezone

from employers.models import CandidateMatch, Invitation
from employers.services.verified_skills import get_verified_skills
from jobs.models import Job
from jobs.services.skills import normalize_skill, normalize_skills, skill_key
from users.models import UserProfile

LEVELS = ['junior', 'middle', 'senior', 'lead']
SALARY_TOLERANCE_PERCENT = 20

W_REQUIRED = 45
W_NICE = 15
W_LEVEL = 15
W_SALARY = 10
W_FORMAT = 5
W_VERIFIED = 10
COMPARABLE_CURRENCIES = ('PLN', '')
ADJACENT_LEVEL_SHARE = 0.5
NEUTRAL_SALARY_SHARE = 0.5


def _job_level_index(job):
    level = (job.experience_level or '').strip().casefold()
    return LEVELS.index(level) if level in LEVELS else None


def _normalized_formats(values) -> set:
    return {skill_key(v) for v in (values or []) if isinstance(v, str) and v.strip()}


def _skill_keys(skills) -> set:
    return {skill_key(s) for s in normalize_skills(skills)}


def _required_keys(job) -> set:
    """Keys of the vacancy's required skills (tags fallback, as in scoring); empty means no skill rule."""
    return {skill_key(s) for s in job_skill_lists(job)[0]}


def _salary_cap(job):
    """Max acceptable candidate salary, or None when salary must not be used.

    Candidate salaries are PLN, so jobs priced in another currency are not compared.
    """
    if not job.salary_max or job.salary_currency not in COMPARABLE_CURRENCIES:
        return None
    return job.salary_max * (100 + SALARY_TOLERANCE_PERCENT) // 100


def filter_candidates(job) -> QuerySet:
    """Return visible candidate profiles that pass the hard criteria for ``job``.

    Level and salary are filtered in the database (plain columns). Work format
    is stored as a JSON list, and JSON containment/overlap lookups are not
    portable between PostgreSQL and SQLite, so that single criterion is
    evaluated in Python over (id, formats) pairs and folded back into the
    queryset with ``pk__in``. ``passes_filter`` is the single-profile twin.
    """
    qs = UserProfile.objects.filter(visible_to_employers=True, user__is_active=True)

    level_index = _job_level_index(job)
    if level_index is not None:
        qs = qs.filter(experience__in=_allowed_levels(level_index))

    cap = _salary_cap(job)
    if cap is not None:
        qs = qs.filter(Q(salary__isnull=True) | Q(salary__lte=cap))

    work_mode = skill_key(job.work_mode)
    if work_mode:
        matching_ids = [
            pk for pk, formats in qs.values_list('pk', 'formats')
            if work_mode in _normalized_formats(formats)
        ]
        qs = qs.filter(pk__in=matching_ids)

    required_keys = _required_keys(job)
    if required_keys:
        skilled_ids = [
            pk for pk, skills in qs.values_list('pk', 'skills')
            if required_keys & _skill_keys(skills)
        ]
        qs = qs.filter(pk__in=skilled_ids)

    return qs


def _allowed_levels(level_index):
    return LEVELS[max(0, level_index - 1):level_index + 2]


def passes_filter(job, profile) -> bool:
    """Pure-Python equivalent of ``filter_candidates`` for one profile (no queries beyond ``profile.user``)."""
    if not profile.visible_to_employers or not profile.user.is_active:
        return False
    level_index = _job_level_index(job)
    if level_index is not None and profile.experience not in _allowed_levels(level_index):
        return False
    cap = _salary_cap(job)
    if cap is not None and profile.salary is not None and profile.salary > cap:
        return False
    work_mode = skill_key(job.work_mode)
    if work_mode and work_mode not in _normalized_formats(profile.formats):
        return False
    required_keys = _required_keys(job)
    if required_keys and not required_keys & _skill_keys(profile.skills):
        return False
    return True


def job_skill_lists(job):
    """(required, nice) canonical lists; required falls back to tags."""
    required = normalize_skills(job.required_skills) or normalize_skills(job.tags)
    required_keys = {skill_key(s) for s in required}
    nice = [s for s in normalize_skills(job.nice_skills) if skill_key(s) not in required_keys]
    return required, nice


def _ratio(matched, total):
    return len(matched) / len(total) if total else 0.0


def score_candidate(job, profile) -> dict:
    """Score one candidate against one job (0-100) with a per-component breakdown.

    Conventions: with no required skills the skills component is 0 (nothing to
    judge); with no nice-to-have skills that component follows the required
    ratio so a tags-only job can still reach 100; unspecified level/salary/format
    requirements give full (level, format) or half (salary) credit.
    """
    required, nice = job_skill_lists(job)
    candidate_keys = {skill_key(s) for s in normalize_skills(profile.skills)}

    required_hit = [s for s in required if skill_key(s) in candidate_keys]
    nice_hit = [s for s in nice if skill_key(s) in candidate_keys]
    required_ratio = _ratio(required_hit, required)

    required_points = W_REQUIRED * required_ratio
    nice_points = W_NICE * (_ratio(nice_hit, nice) if nice else required_ratio)

    level_points = _level_points(job, profile)
    salary_points = _salary_points(job, profile)
    format_points = _format_points(job, profile)
    verified_points = _verified_points(profile, required)

    components = {
        'required_skills': round(required_points, 1),
        'nice_skills': round(nice_points, 1),
        'level': round(level_points, 1),
        'salary': round(salary_points, 1),
        'format': round(format_points, 1),
        'verified_skills': round(verified_points, 1),
    }
    total = int(round(min(100.0, sum([required_points, nice_points, level_points,
                                       salary_points, format_points, verified_points]))))
    return {
        'total': total,
        'components': components,
        'matched_skills': required_hit + nice_hit,
        'missing_skills': [s for s in required if skill_key(s) not in candidate_keys],
        'required_total': len(required),
        'required_matched': len(required_hit),
    }


def _level_points(job, profile) -> float:
    job_index = _job_level_index(job)
    if job_index is None:
        return float(W_LEVEL)
    experience = (profile.experience or '').casefold()
    if experience not in LEVELS:
        return 0.0
    distance = abs(LEVELS.index(experience) - job_index)
    if distance == 0:
        return float(W_LEVEL)
    if distance == 1:
        return W_LEVEL * ADJACENT_LEVEL_SHARE
    return 0.0


def _salary_points(job, profile) -> float:
    if not job.salary_max or not profile.salary or job.salary_currency not in COMPARABLE_CURRENCIES:
        return W_SALARY * NEUTRAL_SALARY_SHARE
    if profile.salary <= job.salary_max:
        return float(W_SALARY)
    cap = job.salary_max * (100 + SALARY_TOLERANCE_PERCENT) / 100
    if profile.salary <= cap:
        return W_SALARY * 0.5
    return 0.0


def _format_points(job, profile) -> float:
    work_mode = skill_key(job.work_mode)
    if not work_mode:
        return float(W_FORMAT)
    return float(W_FORMAT) if work_mode in _normalized_formats(profile.formats) else 0.0


def verified_required_ratio(profile, required) -> float:
    verified = {skill_key(normalize_skill(k)) for k in (get_verified_skills(profile) or {})}
    hit = [s for s in required if skill_key(s) in verified]
    return _ratio(hit, required)


def _verified_points(profile, required) -> float:
    return W_VERIFIED * verified_required_ratio(profile, required)


def best_certificate_grade(profile):
    """Grade of the highest-scoring verified skill, or None while SkillProof has no data."""
    verified = get_verified_skills(profile) or {}
    graded = [v for v in verified.values() if isinstance(v, dict) and v.get('grade')]
    if not graded:
        return None
    return max(graded, key=lambda v: v.get('score') or 0)['grade']


def template_summary(required_total: int, required_matched: int, missing: list) -> str:
    """Polish one-liner used when the LLM is unavailable or its text is rejected."""
    if required_total == 0:
        return 'Brak zdefiniowanych wymaganych umiejętności.'
    if not missing:
        return f'Spełnia wszystkie wymagane umiejętności ({required_matched} z {required_total}).'
    return f"Spełnia {required_matched} z {required_total} wymaganych umiejętności; brak: {', '.join(missing[:5])}."


def template_for_match(job, missing_skills) -> str:
    required, _ = job_skill_lists(job)
    return template_summary(len(required), len(required) - len(missing_skills), missing_skills)


def _match_values(job, profile) -> dict:
    result = score_candidate(job, profile)
    return {
        'score': result['total'],
        'components': result['components'],
        'matched_skills': result['matched_skills'],
        'missing_skills': result['missing_skills'],
        'ai_summary': template_summary(result['required_total'], result['required_matched'],
                                       result['missing_skills']),
    }


BATCH_SIZE = 500
# Fields refreshed on recompute. AI fields (ai_adjustment, ai_computed_at) are never
# touched; ai_summary is refreshed only while it is still the formula template.
SCORE_FIELDS = ['score', 'components', 'matched_skills', 'missing_skills', 'computed_at']


def _write_matches(existing, profiles_with_job):
    """Create/update matches in bulk. ``profiles_with_job`` is a list of (job, profile)."""
    now = timezone.now()
    to_create, to_update, to_update_summary = [], [], []
    for job, profile in profiles_with_job:
        values = _match_values(job, profile)
        match = existing.get((job.pk, profile.pk))
        if match is None:
            to_create.append(CandidateMatch(job=job, profile=profile, computed_at=now, **values))
            continue
        for key, value in values.items():
            if key != 'ai_summary':
                setattr(match, key, value)
        match.computed_at = now
        if match.ai_computed_at is None:
            match.ai_summary = values['ai_summary']
            to_update_summary.append(match)
        else:
            to_update.append(match)
    CandidateMatch.objects.bulk_create(to_create, batch_size=BATCH_SIZE)
    CandidateMatch.objects.bulk_update(to_update, SCORE_FIELDS, batch_size=BATCH_SIZE)
    CandidateMatch.objects.bulk_update(to_update_summary, SCORE_FIELDS + ['ai_summary'], batch_size=BATCH_SIZE)


def _protected_profile_ids(job):
    return set(Invitation.objects.filter(
        job=job, status__in=Invitation.ACTIVE_STATUSES
    ).values_list('profile_id', flat=True))


def recompute_matches(job) -> int:
    """Score every candidate passing the filter and drop stale matches (constant query count).

    Matches of candidates with an active invitation are kept even if they no
    longer pass the filter, so an accepted consent is not silently orphaned
    (their profile endpoint keeps answering 403 rather than turning into 404);
    visibility is re-checked on every read.
    """
    profiles = list(filter_candidates(job))
    existing = {(m.job_id, m.profile_id): m for m in CandidateMatch.objects.filter(job=job)}
    _write_matches(existing, [(job, p) for p in profiles])
    keep = {p.pk for p in profiles} | _protected_profile_ids(job)
    CandidateMatch.objects.filter(job=job).exclude(profile_id__in=keep).delete()
    Job.objects.filter(pk=job.pk).update(matches_computed_at=timezone.now())
    return len(profiles)


def recompute_profile_matches(profile) -> list:
    """Refresh one candidate's matches across all verified employer-linked jobs; returns touched job ids."""
    jobs = list(Job.objects.filter(employer__status='verified', is_active=True))
    existing = {(m.job_id, m.profile_id): m for m in CandidateMatch.objects.filter(profile=profile)}
    protected = set(Invitation.objects.filter(
        profile=profile, status__in=Invitation.ACTIVE_STATUSES).values_list('job_id', flat=True))
    passing = [(job, profile) for job in jobs if passes_filter(job, profile)]
    _write_matches(existing, passing)
    passing_ids = {job.pk for job, _ in passing}
    stale = [m.pk for (job_id, _), m in existing.items() if job_id not in passing_ids and job_id not in protected]
    CandidateMatch.objects.filter(pk__in=stale).delete()
    return sorted(passing_ids)
