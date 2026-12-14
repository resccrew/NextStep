from django.db.models.signals import post_save
from django.dispatch import receiver

from employers.models import CandidateMatch
from employers.services.dispatch import dispatch_after_commit
from jobs.models import Job
from users.models import UserProfile

JOB_SIGNIFICANT_FIELDS = {
    'title', 'description', 'tags', 'required_skills', 'nice_skills', 'experience_level',
    'work_mode', 'salary', 'salary_min', 'salary_max', 'salary_currency', 'employer', 'is_active',
}


@receiver(post_save, sender=Job)
def job_saved(sender, instance, created, update_fields=None, **kwargs):
    if instance.employer_id is None:
        return
    if update_fields is not None and not (set(update_fields) & JOB_SIGNIFICANT_FIELDS):
        return
    from employers.tasks import recompute_job_matches
    dispatch_after_commit(recompute_job_matches, instance.pk)


@receiver(post_save, sender=UserProfile)
def profile_saved(sender, instance, created, update_fields=None, **kwargs):
    """Recompute only when matching-relevant fields really changed (see UserProfile.save)."""
    if not getattr(instance, '_matching_changed', False):
        return
    relevant = instance.visible_to_employers or CandidateMatch.objects.filter(profile=instance).exists()
    if not relevant or not Job.objects.filter(employer__isnull=False).exists():
        return
    from employers.tasks import recompute_profile_job_matches
    dispatch_after_commit(recompute_profile_job_matches, instance.pk)
