from django.urls import path

from chat.consumers import ConversationConsumer, UserStreamConsumer

websocket_urlpatterns = [
    path('ws/chat/', UserStreamConsumer.as_asgi()),
    path('ws/chat/<int:conversation_id>/', ConversationConsumer.as_asgi()),
]
