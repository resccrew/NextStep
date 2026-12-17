from django.contrib.auth.models import AbstractUser
import copy

from django.db import models
from django.utils import timezone
from jobs.models import Job
from jobs.services.skills import normalize_skills

class User(AbstractUser):
    ACCOUNT_TYPES = [
        ('candidate', 'Candidate'),
        ('employer', 'Employer'),
        ('recruiter', 'Recruiter'),
    ]

    email = models.EmailField(unique=True)
    onboarding_done = models.BooleanField(default=False)
    account_type = models.CharField(max_length=20, choices=ACCOUNT_TYPES, default='candidate')
    
    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['username']

    def __str__(self):
        return self.email


class UserProfile(models.Model):
    EXPERIENCE_CHOICES = [
        ('junior', 'Junior'),
        ('middle', 'Middle'),
        ('senior', 'Senior'),
        ('lead', 'Lead / Expert'),
    ]

    THEME_CHOICES = [
        ('light', 'Light'),
        ('dark', 'Dark'),
        ('system', 'System Default')
    ]
    
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='profile')
    avatar = models.FileField(upload_to='avatars/', blank=True, null=True)
    cover = models.FileField(upload_to='covers/', blank=True, null=True)
    bio = models.TextField(max_length=600, blank=True, default='')
    cv_text = models.TextField(blank=True, null=True)
    
    role = models.CharField(max_length=255, blank=True, null=True, db_index=True)
    experience = models.CharField(max_length=20, choices=EXPERIENCE_CHOICES, blank=True, null=True, db_index=True)
    salary = models.IntegerField(null=True, blank=True, db_index=True)
    
    skills = models.JSONField(default=list, blank=True)
    formats = models.JSONField(default=list, blank=True)

    theme = models.CharField(max_length=20, choices=THEME_CHOICES, default='light')
    visible_to_employers = models.BooleanField(default=False)
    # Recruiter cabinet: a recruiter sees a candidate only if they applied or this is on.
    open_to_offers = models.BooleanField(default=False, db_index=True)
    matching_updated_at = models.DateTimeField(null=True, blank=True)
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    MATCHING_FIELDS = ('skills', 'formats', 'salary', 'experience', 'role', 'visible_to_employers')

    @classmethod
    def from_db(cls, db, field_names, values):
        instance = super().from_db(db, field_names, values)
        instance._matching_snapshot = {
            f: copy.deepcopy(instance.__dict__[f]) for f in cls.MATCHING_FIELDS if f in instance.__dict__
        }
        return instance

    def save(self, *args, **kwargs):
        normalized = normalize_skills(self.skills or [])
        skills_changed = normalized != (self.skills or [])
        if skills_changed:
            self.skills = normalized
        update_fields = kwargs.get('update_fields')

        watched = [f for f in self.MATCHING_FIELDS if update_fields is None or f in update_fields]
        snapshot = getattr(self, '_matching_snapshot', None)
        matching_changed = snapshot is None or any(
            f in self.__dict__ and snapshot.get(f) != self.__dict__[f] for f in watched
        )
        if matching_changed:
            self.matching_updated_at = timezone.now()
        self._matching_changed = matching_changed

        if update_fields is not None:
            extra = (['skills'] if skills_changed else []) + (['matching_updated_at'] if matching_changed else [])
            kwargs['update_fields'] = list({*update_fields, *extra})
        super().save(*args, **kwargs)
        self._matching_snapshot = {**(snapshot or {}), **{
            f: copy.deepcopy(self.__dict__[f]) for f in watched if f in self.__dict__
        }}

    def __str__(self):
        return f"Profile of {self.user.email}"


class SearchPreference(models.Model):
    user = models.OneToOneField(
        User, 
        on_delete=models.CASCADE, 
        related_name='search_preference'
    )
    query = models.CharField(max_length=255, blank=True, default='')
    active_tags = models.JSONField(default=list, blank=True)
    format = models.CharField(max_length=20, default='all', blank=True)
    min_match = models.IntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"SearchPreference of {self.user.email}"

class SavedVacancy(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='saved_vacancies')
    job = models.ForeignKey(Job, on_delete=models.CASCADE, null=True, blank=True)
    title = models.CharField(max_length=255, blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('user', 'job')
        ordering = ['-created_at']


class EmailCode(models.Model):
    """One-time 6-digit code sent by e-mail. Only a keyed hash is stored; a new code
    replaces the previous one for the same user and purpose."""

    PURPOSE_VERIFY_EMAIL = 'verify_email'
    PURPOSE_PASSWORD_RESET = 'password_reset'
    PURPOSE_CHOICES = [
        (PURPOSE_VERIFY_EMAIL, 'Verify e-mail'),
        (PURPOSE_PASSWORD_RESET, 'Password reset'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='email_codes')
    purpose = models.CharField(max_length=20, choices=PURPOSE_CHOICES)
    code_hash = models.CharField(max_length=64)
    attempts = models.PositiveSmallIntegerField(default=0)
    sent_at = models.DateTimeField(default=timezone.now)
    expires_at = models.DateTimeField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['user', 'purpose'], name='unique_email_code_per_purpose'),
        ]

    def __str__(self):
        return f"{self.purpose} code for {self.user.email}"


class ProfilePost(models.Model):
    """Short status/thought post shown in the side feed of a user's profile."""

    author = models.ForeignKey(User, on_delete=models.CASCADE, related_name='posts')
    content = models.TextField(max_length=1000)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"Post #{self.pk} by {self.author.email}"
