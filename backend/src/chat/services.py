from django.db import transaction
from django.utils import timezone

from chat.models import Conversation, Message


def message_payload(message):
    return {'id': message.id, 'conversation_id': message.conversation_id, 'sender_id': message.sender_id,
            'text': message.text, 'created_at': message.created_at.isoformat(),
            'read_at': message.read_at.isoformat() if message.read_at else None}


def get_or_open_conversation(recruiter, candidate, job=None):
    """Only offer sending calls this; there is no endpoint that opens a conversation."""
    conversation, _ = Conversation.objects.get_or_create(
        recruiter=recruiter, candidate=candidate, defaults={'job': job})
    return conversation


def post_message(conversation, sender, text):
    with transaction.atomic():
        message = Message.objects.create(conversation=conversation, sender=sender, text=text)
        Conversation.objects.filter(pk=conversation.pk).update(last_message_at=message.created_at)
    conversation.last_message_at = message.created_at
    return message


def mark_read(conversation, reader):
    return (Message.objects.filter(conversation=conversation, read_at__isnull=True)
            .exclude(sender=reader).update(read_at=timezone.now()))
