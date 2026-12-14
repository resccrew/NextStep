import pytest
from bs4 import BeautifulSoup

from jobs.models import Company
from jobs.scraper import PracaPlScraper
from jobs.scraper_utils import save_to_db
from jobs.theprotocol_scraper import TheProtocolScraper

pytestmark = pytest.mark.django_db


def job_dict(**kw):
    base = {'title': 'Dev', 'company': 'Acme', 'logo': 'A', 'location': 'Warszawa', 'salary': '',
            'tags': [], 'url': 'https://example.com/1', 'posted': None}
    base.update(kw)
    return base


def test_praca_parser_reads_company_logo():
    html = ('<h1 class="app-offer__title">Dev</h1><div class="app-offer__employer-data">Acme</div>'
            '<img class="app-offer__logo-img" src="https://static.praca.pl/a/b/acme.png">')
    result = PracaPlScraper().parse_job_detail(BeautifulSoup(html, 'html.parser'), 'https://www.praca.pl/x_1.html')
    assert result['logo_url'] == 'https://static.praca.pl/a/b/acme.png'


def test_praca_parser_ignores_placeholder_logo():
    html = ('<h1 class="app-offer__title">Dev</h1><div class="app-offer__employer-data">Acme</div>'
            '<img class="app-offer__logo-img" src="/praca2/assets/images/offer/building.svg">')
    result = PracaPlScraper().parse_job_detail(BeautifulSoup(html, 'html.parser'), 'https://www.praca.pl/x_1.html')
    assert result['logo_url'] == ''


def test_save_to_db_stores_logo_url_for_new_company():
    save_to_db([job_dict(logo_url='https://logos.example/acme.png')], 'praca.pl', 'https://www.praca.pl')
    assert Company.objects.get(name='Acme').logo_url == 'https://logos.example/acme.png'


def test_save_to_db_backfills_logo_for_existing_company():
    Company.objects.create(name='Acme', logo_letter='A')
    save_to_db([job_dict(logo_url='https://logos.example/acme.png')], 'praca.pl', 'https://www.praca.pl')
    assert Company.objects.get(name='Acme').logo_url == 'https://logos.example/acme.png'
