from celery import shared_task

from recruiting.services.company_search import run_company_search


@shared_task
def scrape_company_jobs(profile_id, refresh=False):
    found = run_company_search(profile_id, refresh)
    return f'[recruiting] recruiter profile {profile_id}: {found} new company jobs to confirm'
