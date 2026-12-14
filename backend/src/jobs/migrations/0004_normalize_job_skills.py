from django.db import migrations

from jobs.services.salary import parse_salary
from jobs.services.skills import normalize_skills

BATCH_SIZE = 500
FIELDS = ['tags', 'required_skills', 'nice_skills', 'salary_min', 'salary_max', 'salary_currency']


def normalize_existing_jobs(apps, schema_editor):
    Job = apps.get_model('jobs', 'Job')
    batch = []
    for job in Job.objects.all().iterator(chunk_size=BATCH_SIZE):
        changed = False
        for field in ('tags', 'required_skills', 'nice_skills'):
            current = getattr(job, field) or []
            normalized = normalize_skills(current)
            if normalized != current:
                setattr(job, field, normalized)
                changed = True
        if job.salary_min is None and job.salary_max is None and job.salary:
            low, high, currency = parse_salary(job.salary)
            if low is not None or high is not None:
                job.salary_min, job.salary_max, job.salary_currency = low, high, currency
                changed = True
        if changed:
            batch.append(job)
        if len(batch) >= BATCH_SIZE:
            Job.objects.bulk_update(batch, FIELDS, batch_size=BATCH_SIZE)
            batch = []
    if batch:
        Job.objects.bulk_update(batch, FIELDS, batch_size=BATCH_SIZE)


class Migration(migrations.Migration):
    # Not atomic: a long table rewrite must not hold one transaction; each batch is idempotent.
    atomic = False

    dependencies = [
        ('jobs', '0003_job_employer_job_nice_skills_job_required_skills_and_more'),
    ]

    operations = [
        # Reverse is a no-op: the original spelling of skills is lost once normalized.
        migrations.RunPython(normalize_existing_jobs, migrations.RunPython.noop),
    ]
