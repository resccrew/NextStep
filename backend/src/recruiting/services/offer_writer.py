"""AI draft of an offer (title, terms, text) in Polish, with a template fallback.

The LLM gets the job / search criteria, the recruiter's company and, for a chosen
candidate, only skills and level: never the candidate's name, e-mail, CV or ids.
"""

import json
import logging

from jobs.llm.factory import get_llm_client

logger = logging.getLogger(__name__)

PROMPT = """Napisz krótką, uprzejmą propozycję współpracy od rekrutera IT do kandydata (po polsku).
Firma: {company}
Stanowisko: {role}
Wymagane umiejętności: {skills}
Warunki (jeśli znane): {terms}
Opis oferty: {description}
Profil kandydata (anonimowy): poziom {level}; umiejętności: {candidate_skills}
Wariant stylu: {variant} (1 = ciepły i bezpośredni, 2 = formalny, 3 = krótki i konkretny)

Nie zwracaj się do kandydata po imieniu. Nie wymyślaj kwot, jeśli warunki są nieznane.
Zwróć WYŁĄCZNIE JSON:
{{"title": "do 80 znaków", "terms": "do 120 znaków, np. widełki · forma pracy", "text": "2-3 krótkie akapity"}}"""

OPENINGS = [
    'Cześć! Zespół {company} szuka osoby na stanowisko {role} i Twój profil świetnie pasuje do naszych wymagań.',
    'Dzień dobry! W {company} rozglądamy się za osobą na rolę {role}. Twoje doświadczenie od razu przykuło naszą uwagę.',
    'Dzień dobry, {company} rekrutuje na stanowisko {role}. Chętnie porozmawiamy o współpracy.',
]
INDEPENDENT_OPENINGS = [
    'Cześć! Rekrutuję na stanowisko {role} dla jednego z moich klientów i Twój profil świetnie pasuje do wymagań.',
    'Dzień dobry! Prowadzę rekrutację na rolę {role} i Twoje doświadczenie od razu przykuło moją uwagę.',
    'Dzień dobry, szukam osoby na stanowisko {role}. Chętnie porozmawiam o współpracy.',
]
BODY = ('\n\nOferujemy pracę nad realnym produktem, przejrzysty proces rekrutacyjny i szybki feedback. '
        'Szczegóły chętnie omówimy na krótkiej rozmowie.\n\n'
        'Jeśli temat Cię interesuje, zaakceptuj ofertę albo odpisz tutaj na czacie.')
WORK_MODE_LABEL = {'remote': 'Zdalnie', 'hybrid': 'Hybrydowo', 'office': 'Biuro'}


def context_for(recruiter, job=None, talent_search=None, candidate_profile=None, variant=1):
    profile = getattr(recruiter, 'recruiter_profile', None)
    company = (profile.company_name if profile else '').strip()
    parsed = talent_search.parsed if talent_search else {}
    role = (job.title if job else '') or parsed.get('role') or 'Software Engineer'
    skills = (job.required_skills or job.tags) if job else parsed.get('skills', [])
    if job:
        terms = ' · '.join(x for x in [job.salary, WORK_MODE_LABEL.get(job.work_mode, ''), job.location] if x)
    else:
        terms = ' · '.join(WORK_MODE_LABEL[f] for f in parsed.get('formats', []) if f in WORK_MODE_LABEL)
    return {
        'company': company[:120] or 'niezależny rekruter (bez nazwy firmy)', 'has_company': bool(company),
        'role': role[:120], 'skills': ', '.join(skills[:15]) or 'nie podano',
        'terms': terms[:200], 'description': (job.description[:1500] if job else '') or 'brak',
        'level': (candidate_profile.experience if candidate_profile else '') or 'nieznany',
        'candidate_skills': ', '.join((candidate_profile.skills or [])[:15]) if candidate_profile else 'nieznane',
        'variant': max(1, min(3, int(variant or 1))),
    }


def template_offer(ctx):
    openings = OPENINGS if ctx['has_company'] else INDEPENDENT_OPENINGS
    opening = openings[(ctx['variant'] - 1) % len(openings)].format(company=ctx['company'], role=ctx['role'])
    return {'title': f"Propozycja współpracy: {ctx['role']}"[:200],
            'terms': ctx['terms'] or 'Do ustalenia', 'text': opening + BODY}


def _clip(value, limit):
    return value.strip()[:limit] if isinstance(value, str) else ''


def generate_offer(ctx):
    fallback = template_offer(ctx)
    try:
        raw = get_llm_client().complete(PROMPT.format(**ctx), max_tokens=600, temperature=0.6)
        start, end = raw.find('{'), raw.rfind('}')
        data = json.loads(raw[start:end + 1])
    except Exception as exc:  # provider down, bad JSON: the template is good enough
        logger.warning('Offer generation by LLM failed, using the template: %s', exc)
        return fallback
    text = _clip(data.get('text'), 4000)
    if len(text) < 40:
        return fallback
    return {'title': _clip(data.get('title'), 200) or fallback['title'],
            'terms': _clip(data.get('terms'), 300) or fallback['terms'], 'text': text}
