"""Free-text talent query -> {role, skills, experience, formats, location}.

The LLM reads only the recruiter's own text. Its answer is untrusted: every field is
validated and clipped. Any failure (or an empty skill list) falls back to keyword
extraction, so a search always gets criteria.
"""

import json
import logging
import re

from jobs.llm.factory import get_llm_client
from jobs.scraper_utils import extract_experience, extract_tags, infer_level
from jobs.services.skills import normalize_skills

logger = logging.getLogger(__name__)

MAX_QUERY = 1000
MAX_SKILLS = 20
LEVELS = ('junior', 'middle', 'senior', 'lead')
FORMATS = ('remote', 'hybrid', 'office')
CITIES = ['Warszawa', 'Kraków', 'Wrocław', 'Gdańsk', 'Poznań', 'Łódź', 'Katowice', 'Lublin', 'Szczecin',
          'Bydgoszcz', 'Białystok', 'Rzeszów', 'Gdynia', 'Toruń']
ROLE_RULES = [
    (r'full.?stack', 'Full-Stack Developer'),
    (r'front.?end|react|angular|vue|next\.?js', 'Frontend Developer'),
    (r'devops|kubernetes|terraform|\bsre\b|cloud', 'DevOps / Cloud Engineer'),
    (r'\bqa\b|tester|test(?:y|ów|ing)|playwright|selenium', 'QA Engineer'),
    (r'data engineer|spark|airflow|etl|hurtowni', 'Data Engineer'),
    (r'machine learning|\bml\b|\bai\b|pytorch|data scien', 'ML Engineer'),
    (r'android|ios|flutter|mobile|kotlin|swift', 'Mobile Developer'),
    (r'design|figma|\bux\b|\bui\b', 'Product Designer'),
    (r'back.?end|java\b|spring|python|django|golang|\bgo\b|node|php|\.net|c#', 'Backend Developer'),
]

PARSE_PROMPT = """A recruiter describes the IT candidate they are looking for (often in Polish).
Extract the search criteria. Return ONLY JSON, no other text:
{{"role": "short role name in English, e.g. Backend Developer",
  "skills": ["technologies and tools explicitly mentioned"],
  "experience": "junior" | "middle" | "senior" | "lead" | "",
  "formats": subset of ["remote", "hybrid", "office"],
  "location": "city or empty string"}}

Recruiter text:
\"\"\"{query}\"\"\""""


def _clean_str(value, limit):
    return re.sub(r'\s+', ' ', value).strip()[:limit] if isinstance(value, str) else ''


def sanitize(parsed):
    """Validate criteria from the LLM or from the frontend's edited ``parsed`` object."""
    parsed = parsed if isinstance(parsed, dict) else {}
    skills = parsed.get('skills') if isinstance(parsed.get('skills'), list) else []
    skills = normalize_skills([_clean_str(s, 40) for s in skills if isinstance(s, str) and s.strip()])[:MAX_SKILLS]
    formats = parsed.get('formats') if isinstance(parsed.get('formats'), list) else []
    experience = parsed.get('experience') if parsed.get('experience') in LEVELS else ''
    return {
        'role': _clean_str(parsed.get('role'), 100),
        'skills': skills,
        'experience': experience,
        'formats': [f for f in FORMATS if f in formats],
        'location': _clean_str(parsed.get('location'), 60),
    }


def keyword_parse(text):
    low = text.lower()
    years = extract_experience(text)['min']
    level = infer_level('', text, years)
    if re.search(r'\blead\b|principal|architekt|architect|ekspert|expert', low):
        level = 'lead'
    elif re.search(r'\bmid\b|regular|średnio', low):
        level = 'middle'
    formats = []
    if re.search(r'zdaln|remote', low):
        formats.append('remote')
    if re.search(r'hybryd|hybrid', low):
        formats.append('hybrid')
    if re.search(r'biur|stacjonar|office|on-?site', low):
        formats.append('office')
    role = next((name for pattern, name in ROLE_RULES if re.search(pattern, low)), 'Software Engineer')
    location = next((c for c in CITIES if c.lower()[:5] in low), '')
    return sanitize({'role': role, 'skills': extract_tags(text), 'experience': level if level in LEVELS else '',
                     'formats': formats, 'location': location})


def _llm_parse(text):
    raw = get_llm_client().complete(PARSE_PROMPT.format(query=text), max_tokens=300)
    start, end = raw.find('{'), raw.rfind('}')
    return sanitize(json.loads(raw[start:end + 1] if start != -1 else raw))


def parse_query(text):
    return parse_query_with_status(text)[0]


def parse_query_with_status(text):
    """(criteria, llm_answered). A failed LLM call means: skip AI scoring for this request."""
    text = (text or '').strip()[:MAX_QUERY]
    fallback = keyword_parse(text)
    try:
        parsed = _llm_parse(text)
    except json.JSONDecodeError as exc:  # the LLM answered, just not with JSON
        logger.warning('Talent query parsing by LLM returned no JSON, using keywords: %s', exc)
        return fallback, True
    except Exception as exc:  # provider down, timeout, anything
        logger.warning('Talent query parsing by LLM failed, using keywords: %s', exc)
        return fallback, False
    if not parsed['skills']:
        parsed['skills'] = fallback['skills']
    for key in ('role', 'experience', 'location'):
        parsed[key] = parsed[key] or fallback[key]
    parsed['formats'] = parsed['formats'] or fallback['formats']
    return parsed, True
