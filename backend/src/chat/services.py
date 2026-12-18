import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction
from django.utils import timezone

from chat.consumers import conversation_group, user_group
from chat.models import Conversation, Message

logger = logging.getLogger(__name__)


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
    transaction.on_commit(lambda: broadcast_message(conversation, message))
    return message


def mark_read(conversation, reader):
    marked = (Message.objects.filter(conversation=conversation, read_at__isnull=True)
              .exclude(sender=reader).update(read_at=timezone.now()))
    if marked:
        transaction.on_commit(lambda: broadcast_conversation(conversation, [reader.id]))
    return marked


# --- WebSocket push (chat.consumers). REST stays the source of truth: a push that fails
# (no Redis, etc.) is logged and never breaks sending; clients then fall back to polling.

def unread_count(conversation, user_id):
    return (Message.objects.filter(conversation=conversation, read_at__isnull=True)
            .exclude(sender_id=user_id).count())


def conversation_update(conversation, user_id, last=None):
    """List item delta for one participant; the full item (peer name, anonymity) stays in REST."""
    last = last or conversation.messages.order_by('-id').first()
    return {'id': conversation.id, 'last_message': last.text if last else '',
            'last_message_at': (last.created_at if last else conversation.last_message_at).isoformat(),
            'unread_count': unread_count(conversation, user_id)}


def _group_send(group, event):
    async_to_sync(get_channel_layer().group_send)(group, event)


def broadcast_conversation(conversation, user_ids, last=None):
    try:
        for user_id in user_ids:
            _group_send(user_group(user_id), {'type': 'conversation.updated',
                                              'conversation': conversation_update(conversation, user_id, last)})
    except Exception:  # noqa: BLE001 - push is best effort
        logger.exception('chat push for conversation %s failed', conversation.id)


def broadcast_message(conversation, message):
    try:
        _group_send(conversation_group(conversation.id),
                    {'type': 'message.new', 'message': message_payload(message)})
    except Exception:  # noqa: BLE001 - push is best effort
        logger.exception('chat push for conversation %s failed', conversation.id)
    broadcast_conversation(conversation, [conversation.recruiter_id, conversation.candidate_id], message)
