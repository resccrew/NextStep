import logging

from django.core.management.base import BaseCommand

from jobs.models import Company, Job
from jobs.scraper import PracaPlScraper
from jobs.theprotocol_scraper import TheProtocolScraper

SCRAPERS = {'praca.pl': PracaPlScraper, 'theprotocol.it': TheProtocolScraper}


class Command(BaseCommand):
    help = 'Fill Company.logo_url for existing companies by re-reading one of their job pages.'

    def add_arguments(self, parser):
        parser.add_argument('--limit', type=int, default=200, help='Max companies to process.')

    def handle(self, *args, **options):
        scrapers = {}
        filled = 0
        companies = Company.objects.filter(logo_url='')[:options['limit']]
        for company in companies:
            job = Job.objects.filter(company=company, source__name__in=SCRAPERS).select_related('source').first()
            if job is None:
                continue
            scraper = scrapers.setdefault(job.source.name, SCRAPERS[job.source.name]())
            try:
                detail = scraper.get_job_detail(job.original_url)
            except Exception as exc:
                logging.warning('Logo backfill failed for %s: %s', company.name, exc)
                continue
            logo_url = (detail or {}).get('logo_url', '')
            if not logo_url:
                continue
            company.logo_url = logo_url
            company.save(update_fields=['logo_url'])
            filled += 1
        self.stdout.write(f'Filled logos for {filled} companies.')
