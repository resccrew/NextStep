"""Recruiter <-> candidate conversations. Transport-agnostic: REST polling now, a
WebSocket layer can be added later without schema changes."""

from django.conf import settings
from django.db import models
from django.utils import timezone


class Conversation(models.Model):
    """Opened only by a recruiter's offer (recruiting.services.offers); never by a candidate."""
    recruiter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                                  related_name='recruiter_conversations')
    candidate = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
                                  related_name='candidate_conversations')
    job = models.ForeignKey('jobs.Job', on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    created_at = models.DateTimeField(default=timezone.now)
    last_message_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['recruiter', 'candidate'], name='unique_conversation_pair')]

    def has_participant(self, user):
        return user.id in (self.recruiter_id, self.candidate_id)

    def __str__(self):
        return f'conversation {self.pk}: {self.recruiter_id} <-> {self.candidate_id}'


class Message(models.Model):
    MAX_LENGTH = 5000

    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name='messages')
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='+')
    text = models.TextField(max_length=MAX_LENGTH)
    created_at = models.DateTimeField(default=timezone.now)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['id']
        indexes = [models.Index(fields=['conversation', 'id'])]

    def __str__(self):
        return f'message {self.pk} in {self.conversation_id}'
