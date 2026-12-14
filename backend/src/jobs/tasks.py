import hashlib
import json
import logging
import random
import re
import time
from celery import shared_task, chain, group
from django.utils import timezone
from .scraper import PracaPlScraper
from jobs.llm.factory import get_llm_client
from jobs.services.skills import normalize_skills, skill_key
from .models import Job, Company, ScrapingSource, SearchQueryCache
from .theprotocol_scraper import TheProtocolScraper

@shared_task
def scrape_theprotocol_task(keywords):
    if isinstance(keywords, str):
        keywords = [keywords]
    logging.info(f"[THEPROTOCOL] Celery task for: {keywords}")
    
    saved_count = TheProtocolScraper().scrape(keywords, remote_only=False)
    return f"[THEPROTOCOL] Saved {saved_count} new jobs."

@shared_task
def scrape_theprotocol_task_single(keyword):
    logging.info(f"[THEPROTOCOL] Celery task for: {keyword}")
        
    saved_count = TheProtocolScraper().scrape_single_kw(keyword, remote_only=False)
    return f"[THEPROTOCOL] Saved {saved_count} new jobs."

@shared_task(max_retries=3, default_retry_delay=60)
def scrape_praca_pl(keywords):
    if isinstance(keywords, str):
        keywords = [keywords]
    logging.info(f"[Praca.pl] Celery task for: {keywords}")
    
    saved_count = PracaPlScraper().scrape(keywords, remote_only=False)
    return f"[Praca.pl] Saved {saved_count} new jobs."

@shared_task
def scrape_praca_pl_single(keyword):
    logging.info(f"[Praca.pl] Celery task for: {keyword}")
        
    saved_count = PracaPlScraper().scrape_single_kw(keyword, remote_only=False)
    return f"[Praca.pl] Saved {saved_count} new jobs."

@shared_task
def scrape_all_sources_parallel_task(keywords):
    if isinstance(keywords, str):
        keywords = [keywords]
    tasks = [scrape_theprotocol_task_single.s(kw) for kw in keywords] + \
            [scrape_praca_pl_single.s(kw) for kw in keywords]
    group(tasks).apply_async()
    return f"[ORCHESTRATOR] {len(tasks)} tasks dispatched in parallel ({len(keywords)} keywords x 2 sources)."


SPLIT_PROMPT = """Split the skills of this job posting into required and nice-to-have.
Title: {title}
Known tags: {tags}
Description:
{description}

Return ONLY JSON: {{"required": ["skill", ...], "nice": ["skill", ...]}}"""

SPLIT_DESCRIPTION_LIMIT = 4000


def _parse_requirements(raw):
    """Return (required, nice) normalized lists from an LLM answer, or None when unusable."""
    if not isinstance(raw, str):
        return None
    block = re.search(r'\{.*\}', raw, re.DOTALL)
    if not block:
        return None
    try:
        data = json.loads(block.group(0))
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict):
        return None
    required, nice = data.get('required'), data.get('nice')
    if not isinstance(required, list) or not isinstance(nice, list):
        return None
    required = normalize_skills([s for s in required if isinstance(s, str)])
    required_keys = {skill_key(s) for s in required}
    nice = [s for s in normalize_skills([s for s in nice if isinstance(s, str)]) if skill_key(s) not in required_keys]
    if not required:
        return None
    return required, nice


@shared_task
def split_job_requirements(job_id):
    """Fill Job.required_skills / nice_skills; idempotent, falls back to tags when the LLM fails."""
    job = Job.objects.filter(pk=job_id).first()
    if job is None:
        return f"[SPLIT] job {job_id} not found"

    parsed = None
    source = 'llm'
    if job.description:
        prompt = SPLIT_PROMPT.format(
            title=job.title,
            tags=", ".join(job.tags or []) or "-",
            description=job.description[:SPLIT_DESCRIPTION_LIMIT],
        )
        try:
            parsed = _parse_requirements(get_llm_client().complete(prompt=prompt, max_tokens=400))
        except Exception as exc:
            logging.warning(f"[SPLIT] LLM failed for job {job_id}: {exc}")

    if parsed is None:
        parsed = (normalize_skills(job.tags), [])
        source = 'fallback'

    required, nice = parsed
    if job.required_skills == required and job.nice_skills == nice:
        return f"[SPLIT] job {job_id} unchanged ({source})"

    job.required_skills, job.nice_skills = required, nice
    job.save(update_fields=['required_skills', 'nice_skills'])
    return f"[SPLIT] job {job_id}: {len(required)} required, {len(nice)} nice ({source})"
