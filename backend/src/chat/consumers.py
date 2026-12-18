"""Server -> client push for the chat. Sending stays REST (validation, throttle, one place);
frames from the client are ignored. Events are produced by chat.services.broadcast_*."""

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer

from chat.models import Conversation

CLOSE_UNAUTHENTICATED = 4401
CLOSE_FORBIDDEN = 4403


def conversation_group(conversation_id):
    return f'chat_{conversation_id}'


def user_group(user_id):
    return f'user_{user_id}'


@database_sync_to_async
def is_participant(user, conversation_id):
    conversation = Conversation.objects.filter(pk=conversation_id).first()
    return conversation is not None and conversation.has_participant(user)


class _PushConsumer(AsyncJsonWebsocketConsumer):
    group = None

    async def connect(self):
        user = self.scope.get('user')
        if user is None or not user.is_authenticated:
            await self.close(code=CLOSE_UNAUTHENTICATED)
            return
        group = await self.group_for(user)
        if group is None:
            await self.close(code=CLOSE_FORBIDDEN)
            return
        self.group = group
        await self.channel_layer.group_add(group, self.channel_name)
        await self.accept()

    async def disconnect(self, code):
        if self.group:
            await self.channel_layer.group_discard(self.group, self.channel_name)

    async def receive_json(self, content, **kwargs):
        """Messages are sent with POST /api/chat/conversations/<id>/messages/."""

    async def group_for(self, user):
        raise NotImplementedError


class ConversationConsumer(_PushConsumer):
    """ws/chat/<id>/: new messages of one conversation, participants only."""

    async def group_for(self, user):
        conversation_id = self.scope['url_route']['kwargs']['conversation_id']
        if not await is_participant(user, conversation_id):
            return None
        return conversation_group(conversation_id)

    async def message_new(self, event):
        await self.send_json({'type': 'message.new', 'message': event['message']})


class UserStreamConsumer(_PushConsumer):
    """ws/chat/: list updates (preview, unread count, new conversations) for one user."""

    async def group_for(self, user):
        return user_group(user.id)

    async def conversation_updated(self, event):
        await self.send_json({'type': 'conversation.updated', 'conversation': event['conversation']})
