from django.conf import settings
from django.db import models
from django.db.models import Q


class EmployerProfile(models.Model):
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('verified', 'Verified'),
        ('rejected', 'Rejected'),
    ]

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='employer_profile')
    company = models.ForeignKey('jobs.Company', on_delete=models.CASCADE, related_name='employer_profiles')
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending', db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    verified_at = models.DateTimeField(null=True, blank=True)

    def save(self, *args, **kwargs):
        super().save(*args, **kwargs)
        if self.status != 'verified':
            self.detach_jobs()

    def detach_jobs(self):
        """Unlink all jobs and drop cached matches: only verified employers may see candidates."""
        CandidateMatch.objects.filter(job__employer=self).delete()
        self.linked_jobs.update(employer=None)

    def __str__(self):
        return f"{self.company.name} ({self.status})"


class CandidateMatch(models.Model):
    """Cached score of one visible candidate against one employer job.

    ``id`` is the opaque candidate identifier exposed to employers; the user id
    never leaves the backend.
    """

    job = models.ForeignKey('jobs.Job', on_delete=models.CASCADE, related_name='candidate_matches')
    profile = models.ForeignKey('users.UserProfile', on_delete=models.CASCADE, related_name='job_matches')
    score = models.PositiveSmallIntegerField(default=0)
    components = models.JSONField(default=dict)
    matched_skills = models.JSONField(default=list)
    missing_skills = models.JSONField(default=list)
    ai_adjustment = models.SmallIntegerField(default=0)
    ai_summary = models.CharField(max_length=300, blank=True)
    computed_at = models.DateTimeField(auto_now=True)
    ai_computed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['job', 'profile'], name='unique_match_per_job_profile'),
        ]

    @property
    def rank(self) -> int:
        return self.score + self.ai_adjustment


class Invitation(models.Model):
    KIND_CHOICES = [
        ('test', 'Test'),
        ('interview', 'Interview'),
    ]
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('accepted', 'Accepted'),
        ('declined', 'Declined'),
        ('withdrawn', 'Withdrawn'),
    ]
    ACTIVE_STATUSES = ('pending', 'accepted')

    job = models.ForeignKey('jobs.Job', on_delete=models.CASCADE, related_name='invitations')
    profile = models.ForeignKey('users.UserProfile', on_delete=models.CASCADE, related_name='invitations')
    kind = models.CharField(max_length=20, choices=KIND_CHOICES)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending')
    message = models.TextField(blank=True, max_length=1000)
    created_at = models.DateTimeField(auto_now_add=True)
    responded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['job', 'profile', 'kind'],
                condition=Q(status__in=['pending', 'accepted']),
                name='unique_active_invitation',
            ),
        ]
