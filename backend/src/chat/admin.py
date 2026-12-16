from django.contrib import admin

from .models import Conversation, Message


@admin.register(Conversation)
class ConversationAdmin(admin.ModelAdmin):
    list_display = ('id', 'recruiter', 'candidate', 'job', 'last_message_at')
    raw_id_fields = ('recruiter', 'candidate', 'job')


@admin.register(Message)
class MessageAdmin(admin.ModelAdmin):
    list_display = ('id', 'conversation', 'sender', 'created_at', 'read_at')
    raw_id_fields = ('conversation', 'sender')
