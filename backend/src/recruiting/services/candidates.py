"""Candidates a recruiter may see, scored against a job.

Visibility: only candidates who applied to one of the recruiter's jobs, or who turned
on "Open to offers". Identity (name, e-mail, CV, salary) is revealed only to the
recruiter of a job the candidate applied to; everyone else sees "Kandydat #<id>".
The LLM gets skills, level, formats and salary only: never name, e-mail, CV, role or ids.
"""

import json
import logging
import re
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import timedelta

from django.db.models import Q
from django.utils import timezone

from jobs.llm.factory import get_llm_client
from jobs.services.ai_matcher import MATCH_PROMPT
from jobs.services.skills import normalize_skills, skill_key
from jobs.services.tag_matcher import fallback_tag_match
from recruiting.models import Application
from users.models import UserProfile
from users.serializers import resolve_avatar_url

logger = logging.getLogger(__name__)

AI_DISCLAIMER = 'AI tylko rekomenduje — decyzję podejmuje człowiek.'
AI_TOP = 20
AI_WORKERS = 5
AI_BUDGET_SECONDS = 20
NEW_CANDIDATE_WINDOW = timedelta(hours=72)
LEVEL_LABEL = {'junior': 'Junior', 'middle': 'Mid-level', 'senior': 'Senior', 'lead': 'Lead'}
SOURCES = ('all', 'applied', 'open')


def job_requirements(job):
    return {
        'title': job.title,
        'company': job.company.name if job.company_id else '',
        'description': (job.description or '')[:4000],
        'tags': job.required_skills or job.tags or [],
        'work_mode': job.work_mode,
        'experience_level': job.experience_level,
        'salary': job.salary,
    }


def applicant_ids(job_ids):
    return set(Application.objects.filter(job_id__in=list(job_ids)).values_list('candidate_id', flat=True))


def candidate_pool(applied_ids):
    return (UserProfile.objects
            .filter(user__account_type='candidate', user__is_active=True)
            .filter(Q(open_to_offers=True) | Q(user_id__in=applied_ids))
            .select_related('user'))


def _skill_lists(profile_skills, required):
    have = {skill_key(s) for s in normalize_skills(profile_skills or [])}
    wanted = normalize_skills(required or [])
    return [s for s in wanted if skill_key(s) in have], [s for s in wanted if skill_key(s) not in have]


def score(profile, req):
    match = fallback_tag_match(profile, req)
    matched, missing = _skill_lists(profile.skills, req['tags'])
    return {'match_percent': int(match['match_percent']), 'matched_skills': matched, 'missing_skills': missing}


def why_text(result, profile):
    matched, missing, pct = result['matched_skills'], result['missing_skills'], result['match_percent']
    level = LEVEL_LABEL.get(profile.experience or '', profile.experience or 'nieokreślony')
    if not matched:
        return f'Dopasowanie {pct}% na podstawie poziomu ({level}) i preferowanego formatu pracy.'
    tail = f'; do uzupełnienia: {", ".join(missing[:2])}.' if missing else ' — pełne pokrycie wymagań.'
    return f'Dopasowanie {pct}%: umiejętności {", ".join(matched[:3])} i poziom {level}{tail}'


def _llm_profile(profile):
    return {'skills': list(profile.skills or [])[:30], 'experience': profile.experience,
            'formats': list(profile.formats or []), 'salary': profile.salary}


def _ai_percent(profile, req):
    """LLM match percent, or None on any failure. Calls the client directly: the shared
    ``get_ai_match`` hides provider errors behind the formula fallback, and the circuit
    breaker in ``apply_ai`` needs to see them."""
    data = _llm_profile(profile)
    prompt = MATCH_PROMPT.format(
        role='not specified',
        skills=', '.join(data['skills']) or 'not specified',
        experience=data['experience'] or 'not specified',
        work_format=', '.join(data['formats']) or 'not specified',
        salary=data['salary'] or 'not specified',
        job_title=req['title'], company=req['company'] or 'not specified',
        job_description=req['description'] or ' ',
        job_format=req['work_mode'] or ', '.join(req.get('formats') or []) or 'not specified',
        job_salary=req['salary'] or 'not specified',
    )
    try:
        raw = get_llm_client().complete(prompt=prompt, max_tokens=150)
        start, end = raw.find('{'), raw.rfind('}')
        value = json.loads(raw[start:end + 1]).get('match_percent')
        if isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value <= 100:
            return int(round(value))
        logger.warning('AI match returned no usable match_percent, keeping formula score')
    except Exception as exc:  # provider down, timeout, bad JSON: keep the formula score
        logger.warning('AI match failed, keeping formula score: %s', exc)
    return None


def apply_ai(scored, req):
    """Re-score the formula top 20 with the LLM; failures keep the formula value.

    The first call is a probe: if the LLM is down, the other 19 are not attempted. The
    rest share one time budget; whatever is not back by then keeps the formula score."""
    top = sorted(scored, key=lambda item: item[1]['match_percent'], reverse=True)[:AI_TOP]
    if not top:
        return False
    first_pct = _ai_percent(top[0][0], req)
    if first_pct is None:
        return False
    top[0][1]['match_percent'] = first_pct
    pool = ThreadPoolExecutor(max_workers=AI_WORKERS)
    futures = {pool.submit(_ai_percent, profile, req): result for profile, result in top[1:]}
    done, _ = wait(futures, timeout=AI_BUDGET_SECONDS)
    for future in done:
        pct = future.result()
        if pct is not None:
            futures[future]['match_percent'] = pct
    pool.shutdown(wait=False, cancel_futures=True)
    return True


def build_card(profile, result, *, applied, revealed, offer_meta=None):
    """``applied``: applied to the job(s) of this list (source label); ``revealed``: from
    ``revealed_candidate_ids`` (applied to any of the recruiter's jobs or accepted an offer)."""
    offer_meta = offer_meta or {}
    user = profile.user
    name = candidate_label(user, True)
    created = profile.created_at
    return {
        'id': user.id,
        'display_name': name if revealed else f'Kandydat #{user.id}',
        'is_anonymous': not revealed,
        'name': name if revealed else None,
        'email': user.email if revealed else None,
        'cv_text': (profile.cv_text or '') if revealed else None,
        'bio': (profile.bio or '') if revealed else '',
        'salary': profile.salary if revealed else None,
        'avatar_url': resolve_avatar_url(user) if revealed else None,
        'avatar_variant': None,
        'role': profile.role or '',
        'experience': profile.experience or '',
        'years_exp': '',
        'certificate_grade': None,
        'is_new': bool(created and created >= timezone.now() - NEW_CANDIDATE_WINDOW),
        'created_at': created.isoformat() if created else None,
        'skills': profile.skills or [],
        'matched_skills': result['matched_skills'],
        'missing_skills': result['missing_skills'],
        'formats': profile.formats or [],
        'location': '',
        'match_percent': result['match_percent'],
        'source': 'applied' if applied else 'open_to_offers',
        'offer_status': offer_meta.get('status'),
        'conversation_id': offer_meta.get('conversation_id'),
        'why': result.get('why') or why_text(result, profile),
    }


def offer_info(recruiter, candidate_ids):
    """{candidate_id: {'status', 'accepted', 'conversation_id'}} for the recruiter's offers;
    ``status`` is the latest offer's, ``accepted`` is true if any offer was accepted."""
    from recruiting.models import Offer

    info = {}
    offers = (Offer.objects.filter(recruiter=recruiter, candidate_id__in=list(candidate_ids))
              .order_by('-created_at', '-id').values('candidate_id', 'status', 'conversation_id'))
    for offer in offers:
        entry = info.setdefault(offer['candidate_id'], {'status': offer['status'], 'accepted': False,
                                                         'conversation_id': offer['conversation_id']})
        entry['accepted'] = entry['accepted'] or offer['status'] == 'accepted'
    return info


def revealed_candidate_ids(recruiter, candidate_ids):
    """The single identity rule: a recruiter sees a candidate's name, e-mail, CV and salary
    only if the candidate applied to one of the recruiter's jobs or accepted their offer."""
    from recruiting.models import Offer
    from recruiting.services.jobs import owned_jobs

    candidate_ids = list(candidate_ids)
    applied = set(Application.objects.filter(job__in=owned_jobs(recruiter), candidate_id__in=candidate_ids)
                  .values_list('candidate_id', flat=True))
    accepted = set(Offer.objects.filter(recruiter=recruiter, candidate_id__in=candidate_ids, status='accepted')
                   .values_list('candidate_id', flat=True))
    return applied | accepted


def candidate_label(user, revealed):
    return (user.get_full_name() or user.username) if revealed else f'Kandydat #{user.id}'


def _cards(recruiter, scored, applied):
    ids = [p.user_id for p, _ in scored]
    offers = offer_info(recruiter, ids)
    revealed = revealed_candidate_ids(recruiter, ids)
    return [build_card(p, r, applied=p.user_id in applied, revealed=p.user_id in revealed,
                       offer_meta=offers.get(p.user_id)) for p, r in scored]


def filter_source(cards, source):
    if source == 'applied':
        return [c for c in cards if c['source'] == 'applied']
    if source == 'open':
        return [c for c in cards if c['source'] == 'open_to_offers']
    return cards


def rank_for_job(recruiter, job, *, mode='classic', source='all'):
    req = job_requirements(job)
    applied = applicant_ids([job.id])
    scored = [(p, score(p, req)) for p in candidate_pool(applied)]
    if mode == 'ai':
        apply_ai(scored, req)
    cards = _cards(recruiter, scored, applied)
    cards = filter_source(cards, source)
    cards.sort(key=lambda c: (-c['match_percent'], c['id']))
    return cards


def query_requirements(parsed, query_text=''):
    """A parsed talent query shaped like a job, for scoring and the LLM."""
    return {
        'title': parsed.get('role') or 'Specjalista IT',
        'company': '',
        'description': (query_text or '')[:1000],
        'tags': parsed.get('skills') or [],
        'work_mode': '',
        'experience_level': parsed.get('experience') or '',
        'salary': '',
        'formats': parsed.get('formats') or [],
        'role': parsed.get('role') or '',
    }


def score_query(profile, req):
    """Skills (if any were asked for), level, work format and role word overlap."""
    if req['tags']:
        result = score(profile, req)
    else:
        level = req['experience_level']
        pct = 50
        if level and profile.experience:
            pct += 10 if profile.experience == level else -5
        result = {'match_percent': pct, 'matched_skills': [], 'missing_skills': []}
    pct = result['match_percent']
    if req['formats'] and set(req['formats']) & set(profile.formats or []):
        pct += 10
    role_words = {w for w in re.findall(r'[a-ząćęłńóśźż+#.]{3,}', req['role'].lower())}
    if role_words and role_words & set(re.findall(r'[a-ząćęłńóśźż+#.]{3,}', (profile.role or '').lower())):
        pct += 10
    result['match_percent'] = max(0, min(100, pct))
    return result


def rank_for_query(recruiter, parsed, query_text='', *, mode='ai', source='all', llm_available=True):
    """Talent search: applicants of the recruiter's jobs + open-to-offers candidates."""
    from recruiting.services.jobs import owned_jobs

    req = query_requirements(parsed, query_text)
    applied = applicant_ids(owned_jobs(recruiter).values_list('id', flat=True))
    scored = [(p, score_query(p, req)) for p in candidate_pool(applied)]
    if mode == 'ai' and llm_available:
        apply_ai(scored, req)
    cards = _cards(recruiter, scored, applied)
    cards = filter_source(cards, source)
    cards.sort(key=lambda c: (-c['match_percent'], c['id']))
    return cards


def rank_catalog(recruiter, jobs, *, source='all'):
    """All visible candidates, each scored against the recruiter's best-fitting own job."""
    reqs = [job_requirements(j) for j in jobs]
    applied = applicant_ids([j.id for j in jobs])
    cards_input = []
    for profile in candidate_pool(applied):
        best = None
        for req in reqs:
            result = score(profile, req)
            if best is None or result['match_percent'] > best['match_percent']:
                best = result
        if best is None:
            best = {'match_percent': 0, 'matched_skills': [], 'missing_skills': [],
                    'why': 'Dodaj ofertę pracy, aby zobaczyć dopasowanie kandydatów.'}
        cards_input.append((profile, best))
    cards = _cards(recruiter, cards_input, applied)
    cards = filter_source(cards, source)
    cards.sort(key=lambda c: (-c['match_percent'], c['id']))
    return cards
