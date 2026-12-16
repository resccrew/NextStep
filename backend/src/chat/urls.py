from django.urls import path

from .views import ConversationListView, MarkReadView, MessageListView

urlpatterns = [
    path('conversations/', ConversationListView.as_view(), name='chat_conversations'),
    path('conversations/<int:pk>/messages/', MessageListView.as_view(), name='chat_messages'),
    path('conversations/<int:pk>/read/', MarkReadView.as_view(), name='chat_read'),
]
