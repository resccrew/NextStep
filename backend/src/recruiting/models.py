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
    # The company name is self-declared: an admin checks it against the e-mail domain before
    # confirmed company jobs count as the recruiter's (applicants, direct apply). Revoking
    # the approval takes that access away at once.
    company_approved = models.BooleanField(default=False, db_index=True)
    company_scrape_status = models.CharField(max_length=20, choices=SCRAPE_STATUS_CHOICES, default='idle')
    scrape_started_at = models.DateTimeField(null=True, blank=True)
    scrape_finished_at = models.DateTimeField(null=True, blank=True)
    last_refresh_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def has_vacancies(self):
        """True once the company job search found at least one job the recruiter did not
        reject; the frontend hides "My company jobs" otherwise."""
        return JobClaim.objects.filter(recruiter_id=self.user_id).exclude(status='rejected').exists()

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


class JobClaim(models.Model):
    """A scraped job that may belong to the recruiter's company: "mine" / "not mine"."""
    STATUS_CHOICES = [('pending', 'Pending'), ('confirmed', 'Confirmed'), ('rejected', 'Rejected')]

    recruiter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='job_claims')
    job = models.ForeignKey('jobs.Job', on_delete=models.CASCADE, related_name='claims')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending', db_index=True)
    # Found by a manual refresh (not by the first search after e-mail verification).
    is_new = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['recruiter', 'job'], name='unique_claim_per_recruiter')]

    def __str__(self):
        return f'claim {self.recruiter_id} -> job {self.job_id} ({self.status})'


class TalentSearch(models.Model):
    """A free-text candidate search; offers can refer to it (phase 5)."""
    recruiter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='talent_searches')
    query_text = models.TextField(blank=True)
    parsed = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f'talent search {self.pk} by {self.recruiter_id}'


class Offer(models.Model):
    """A recruiter's proposal to one candidate. Sending it opens (or reuses) the chat
    conversation of the pair and posts the offer as the first message there."""
    STATUS_CHOICES = [('sent', 'Sent'), ('viewed', 'Viewed'), ('accepted', 'Accepted'), ('declined', 'Declined')]
    ACTIVE_STATUSES = ('sent', 'viewed')

    recruiter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='sent_offers')
    candidate = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='received_offers')
    job = models.ForeignKey('jobs.Job', on_delete=models.SET_NULL, null=True, blank=True, related_name='offers')
    talent_search = models.ForeignKey(TalentSearch, on_delete=models.SET_NULL, null=True, blank=True,
                                      related_name='offers')
    conversation = models.ForeignKey('chat.Conversation', on_delete=models.SET_NULL, null=True, blank=True,
                                     related_name='offers')
    title = models.CharField(max_length=200)
    terms = models.CharField(max_length=300, blank=True)
    text = models.TextField(max_length=5000)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='sent', db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at', '-id']

    def __str__(self):
        return f'offer {self.pk}: {self.recruiter_id} -> {self.candidate_id} ({self.status})'
