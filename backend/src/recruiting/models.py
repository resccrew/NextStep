from django.conf import settings
from django.db import models


class RecruiterProfile(models.Model):
    KIND_COMPANY = 'company'
    KIND_INDEPENDENT = 'independent'
    KIND_CHOICES = [(KIND_COMPANY, 'Company recruiter'), (KIND_INDEPENDENT, 'Independent recruiter')]

    SCRAPE_STATUS_CHOICES = [
        ('idle', 'Idle'),
        ('pending', 'Pending'),
        ('in_progress', 'In progress'),
        ('completed', 'Completed'),
        ('failed', 'Failed'),
    ]

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='recruiter_profile')
    kind = models.CharField(max_length=20, choices=KIND_CHOICES)
    company_name = models.CharField(max_length=255, blank=True)
    company = models.ForeignKey('jobs.Company', on_delete=models.SET_NULL, null=True, blank=True,
                                related_name='recruiters')
    email_domain = models.CharField(max_length=255, db_index=True)
    email_verified = models.BooleanField(default=False)
    company_scrape_status = models.CharField(max_length=20, choices=SCRAPE_STATUS_CHOICES, default='idle')
    created_at = models.DateTimeField(auto_now_add=True)

    def has_vacancies(self):
        """True once the company job search found at least one job not rejected by the
        recruiter; the frontend hides "My company jobs" otherwise. Claims arrive later."""
        return False

    def __str__(self):
        return f'{self.get_kind_display()}: {self.user.email}'


class Application(models.Model):
    """"Apply directly via NextStep": a candidate applied to a job published on the platform."""
    STATUS_CHOICES = [
        ('new', 'New'),
        ('viewed', 'Viewed'),
        ('offer_sent', 'Offer sent'),
        ('rejected', 'Rejected'),
    ]

    job = models.ForeignKey('jobs.Job', on_delete=models.CASCADE, related_name='applications')
    candidate = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='applications')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='new')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [models.UniqueConstraint(fields=['job', 'candidate'], name='unique_application_per_job')]

    def __str__(self):
        return f'{self.candidate_id} -> job {self.job_id} ({self.status})'
