import hashlib
from django.conf import settings
from django.db import models

from jobs.services.salary import parse_salary
from jobs.services.skills import normalize_skills

class Company(models.Model):
    name = models.CharField(max_length=255)
    domain = models.CharField(max_length=255, blank=True)
    logo_letter = models.CharField(max_length=1, blank=True)
    logo_url = models.URLField(max_length=500, blank=True)

    class Meta:
        unique_together = ('name',)

    def __str__(self):
        return self.name


class ScrapingSource(models.Model):
    name = models.CharField(max_length=100)
    base_url = models.URLField()
    is_active = models.BooleanField(default=True)
    last_scraped_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return self.name


class Job(models.Model):
    EXPERIENCE_LEVELS = [
        ('junior', 'Junior'),
        ('middle', 'Middle'),
        ('senior', 'Senior'),
        ('lead', 'Lead / Expert'),
        ('any', 'Any / Not specified'),
    ]

    EMPLOYMENT_TYPES = [
        ('full_time', 'Full-time'),
        ('part_time', 'Part-time'),
        ('contract', 'Contract'),
        ('internship', 'Internship'),
    ]

    company = models.ForeignKey(Company, on_delete=models.CASCADE, related_name='jobs')
    source = models.ForeignKey(ScrapingSource, on_delete=models.SET_NULL, null=True)

    title = models.CharField(max_length=255)
    description = models.TextField(blank=True)
    location = models.CharField(max_length=255, blank=True)
    salary = models.CharField(max_length=100, blank=True)
    employment_type = models.CharField(max_length=20, choices=EMPLOYMENT_TYPES, blank=True)
    experience_level = models.CharField(
        max_length=20,
        choices=EXPERIENCE_LEVELS,
        default='any',
        db_index=True
    )
    experience_years_min = models.PositiveSmallIntegerField(null=True, blank=True)
    experience_years_max = models.PositiveSmallIntegerField(null=True, blank=True)
    work_mode = models.CharField(max_length=50, blank=True)  # remote/hybrid/office
    tags = models.JSONField(default=list)
    required_skills = models.JSONField(default=list, blank=True)
    nice_skills = models.JSONField(default=list, blank=True)
    salary_min = models.PositiveIntegerField(null=True, blank=True)
    salary_max = models.PositiveIntegerField(null=True, blank=True)
    salary_currency = models.CharField(max_length=3, blank=True)

    employer = models.ForeignKey(
        'employers.EmployerProfile',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='linked_jobs',
    )

    # Set for jobs created on the platform (recruiter cabinet); scraped jobs have None.
    posted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='posted_jobs',
    )

    original_url = models.URLField(max_length=1000)
    url_hash = models.CharField(max_length=64, unique=True, db_index=True)

    is_active = models.BooleanField(default=True)
    scraped_at = models.DateTimeField(auto_now_add=True)
    published_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True, null=True)
    matches_computed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-scraped_at']

    def normalize_derived_fields(self):
        """Normalize skill lists and derive the numeric salary range; returns changed field names."""
        changed = []
        for field in ('tags', 'required_skills', 'nice_skills'):
            current = getattr(self, field) or []
            normalized = normalize_skills(current)
            if normalized != current:
                setattr(self, field, normalized)
                changed.append(field)
        changed.extend(self._sync_salary_range())
        return changed

    @classmethod
    def from_db(cls, db, field_names, values):
        instance = super().from_db(db, field_names, values)
        if 'salary' in instance.__dict__:
            instance._loaded_salary = instance.salary
        return instance

    def _sync_salary_range(self):
        """Derive salary_min/max/currency from the ``salary`` text.

        New jobs: parse when no numeric range was given. Loaded jobs whose text
        changed: re-parse only if the stored range is empty or still equals the
        parse of the OLD text (i.e. it was derived, not set by hand); a manually
        entered range is never overwritten.
        """
        current = (self.salary_min, self.salary_max, self.salary_currency)
        loaded = getattr(self, '_loaded_salary', None)
        if loaded is not None and self.salary != loaded:
            reparse = current == parse_salary(loaded) or current[:2] == (None, None)
        else:
            reparse = bool(self.salary) and current[:2] == (None, None)
        if not reparse:
            return []
        derived = parse_salary(self.salary)
        if derived == current:
            return []
        self.salary_min, self.salary_max, self.salary_currency = derived
        return ['salary_min', 'salary_max', 'salary_currency']

    def save(self, *args, **kwargs):
        if not self.url_hash:
            self.url_hash = hashlib.sha256(self.original_url.encode()).hexdigest()
        changed = self.normalize_derived_fields()
        update_fields = kwargs.get('update_fields')
        if update_fields is not None:
            kwargs['update_fields'] = list({*update_fields, *changed, 'updated_at'})
        super().save(*args, **kwargs)
        self._loaded_salary = self.salary

    def __str__(self):
        return f"{self.title} @ {self.company.name}"
    

class SearchQueryCache(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('completed', 'Completed'),
        ('failed', 'Failed'),
    ]

    query_text = models.CharField(max_length=255, unique=True, db_index=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = 'Search Query Cache'

    def __str__(self):
        return f"{self.query_text} [{self.status}]"

    def is_fresh(self, max_age_hours=12):
        from django.utils import timezone
        from datetime import timedelta
        return (timezone.now() - self.updated_at) < timedelta(hours=max_age_hours)