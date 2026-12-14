import pytest

from jobs.services.salary import parse_salary
from jobs.tests.factories import JobFactory

pytestmark = pytest.mark.django_db


@pytest.mark.parametrize('raw,expected', [
    ('10 000 - 15 000 PLN', (10000, 15000, 'PLN')),
    ('15k–20k zł', (15000, 20000, 'PLN')),
    ('od 12000 PLN', (12000, None, 'PLN')),
    ('do 18000', (None, 18000, '')),
    ('10 000 – 14 000 zł brutto B2B', (10000, 14000, 'PLN')),
    ('8000-12000 EUR netto', (8000, 12000, 'EUR')),
    ('10-15k PLN', (10000, 15000, 'PLN')),
    ('9 500 zł/mc', (9500, 9500, 'PLN')),
    ('', (None, None, '')),
    ('Do uzgodnienia', (None, None, '')),
    ('abc 123', (None, None, '')),
    ('150 PLN/h', (None, None, '')),
    (None, (None, None, '')),
])
def test_parse_salary(raw, expected):
    assert parse_salary(raw) == expected


def test_job_save_fills_salary_range():
    job = JobFactory(salary='10 000 - 15 000 PLN', tags=['ReactJS', 'react'])
    job.refresh_from_db()
    assert (job.salary_min, job.salary_max, job.salary_currency) == (10000, 15000, 'PLN')
    assert job.tags == ['React']


def test_job_save_keeps_explicit_salary_range():
    job = JobFactory(salary='10 000 - 15 000 PLN', salary_min=1, salary_max=2, salary_currency='EUR')
    job.refresh_from_db()
    assert (job.salary_min, job.salary_max, job.salary_currency) == (1, 2, 'EUR')


@pytest.mark.parametrize('raw,expected', [
    ('120 000 PLN rocznie', (10000, 10000, 'PLN')),
    ('96000 - 144000 PLN per year', (8000, 12000, 'PLN')),
    ('60k EUR annual', (5000, 5000, 'EUR')),
    ('2024', (None, None, '')),
    ('Oferta z 2024-01-05', (None, None, '')),
    ('10 000 PLN + 23% VAT', (10000, 10000, 'PLN')),
    ('15 000 zł + VAT 23', (15000, 15000, 'PLN')),
    ('€4,500', (4500, 4500, 'EUR')),
    ('$120,000 - $150,000', (120000, 150000, 'USD')),
    ('10.000 - 15.000 zł', (10000, 15000, 'PLN')),
    ('4,5k EUR', (4500, 4500, 'EUR')),
    ('2000 PLN', (2000, 2000, 'PLN')),
])
def test_parse_salary_extra_formats(raw, expected):
    assert parse_salary(raw) == expected


def test_salary_text_change_recomputes_derived_range():
    job = JobFactory(salary='10 000 - 15 000 PLN')
    job = type(job).objects.get(pk=job.pk)
    job.salary = '20 000 - 25 000 PLN'
    job.save()
    job.refresh_from_db()
    assert (job.salary_min, job.salary_max) == (20000, 25000)


def test_salary_text_change_keeps_manual_range():
    job = JobFactory(salary='10 000 - 15 000 PLN', salary_min=1111, salary_max=2222, salary_currency='EUR')
    job = type(job).objects.get(pk=job.pk)
    job.salary = '20 000 - 25 000 PLN'
    job.save()
    job.refresh_from_db()
    assert (job.salary_min, job.salary_max, job.salary_currency) == (1111, 2222, 'EUR')


def test_salary_text_cleared_clears_derived_range():
    job = JobFactory(salary='10 000 - 15 000 PLN')
    job = type(job).objects.get(pk=job.pk)
    job.salary = 'Do uzgodnienia'
    job.save()
    job.refresh_from_db()
    assert (job.salary_min, job.salary_max, job.salary_currency) == (None, None, '')
