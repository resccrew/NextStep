from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from chat.models import Conversation, Message
from chat.services import mark_read, message_payload, post_message
from recruiting.models import Offer
from users.serializers import resolve_avatar_url
from recruiting.services.candidates import candidate_label, revealed_candidate_ids
from recruiting.services.offers import recruiter_display

MAX_HISTORY = 500
FORBIDDEN = {'detail': 'Brak dostępu do tej rozmowy.'}


def my_conversations(user):
    return Conversation.objects.filter(Q(recruiter=user) | Q(candidate=user))


def get_conversation(user, pk):
    """Participants only; anyone else gets 403 (as in the frontend contract)."""
    conversation = get_object_or_404(Conversation.objects.select_related('recruiter', 'candidate'), pk=pk)
    return conversation if conversation.has_participant(user) else None


class ConversationListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        conversations = list(
            my_conversations(user)
            .select_related('recruiter__recruiter_profile', 'candidate')
            .annotate(unread_count=Count('messages', filter=Q(messages__read_at__isnull=True)
                                         & ~Q(messages__sender=user)))
            .order_by('-last_message_at', '-id')[:200])
        ids = [c.id for c in conversations]
        last_messages = {}
        for message in Message.objects.filter(conversation_id__in=ids).order_by('conversation_id', '-id'):
            last_messages.setdefault(message.conversation_id, message)
        offer_titles = {}
        for offer in Offer.objects.filter(conversation_id__in=ids).order_by('conversation_id', '-created_at'):
            offer_titles.setdefault(offer.conversation_id, offer.title)
        revealed = set()
        as_recruiter = [c.candidate_id for c in conversations if c.recruiter_id == user.id]
        if as_recruiter:
            revealed = revealed_candidate_ids(user, as_recruiter)

        results = []
        for c in conversations:
            last = last_messages.get(c.id)
            is_recruiter_view = c.recruiter_id == user.id
            peer_revealed = c.candidate_id in revealed
            display = recruiter_display(c.recruiter)
            peer = c.candidate if is_recruiter_view else c.recruiter
            peer_avatar = resolve_avatar_url(peer, request) if (not is_recruiter_view or peer_revealed) else None
            results.append({
                'id': c.id,
                'recruiter_id': c.recruiter_id,
                'candidate_id': c.candidate_id,
                'peer_name': candidate_label(c.candidate, peer_revealed) if is_recruiter_view
                else display['recruiter_name'],
                'peer_is_anonymous': is_recruiter_view and not peer_revealed,
                'peer_avatar_url': peer_avatar,
                'peer_avatar_variant': None,
                'company_name': display['company_name'],
                'offer_title': offer_titles.get(c.id, ''),
                'last_message': last.text if last else '',
                'last_message_at': (last.created_at if last else c.last_message_at).isoformat(),
                'unread_count': c.unread_count,
            })
        return Response({'count': len(results), 'results': results})


class MessageSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=Message.MAX_LENGTH, trim_whitespace=True,
                                 error_messages={'blank': 'Wiadomość nie może być pusta.',
                                                 'required': 'Wiadomość nie może być pusta.'})


class MessageListView(APIView):
    """History / new messages (``?after=<id>`` for polling) and sending."""
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'chat_messages'

    def get_throttles(self):
        return super().get_throttles() if self.request.method == 'POST' else []

    def get(self, request, pk):
        conversation = get_conversation(request.user, pk)
        if conversation is None:
            return Response(FORBIDDEN, status=status.HTTP_403_FORBIDDEN)
        after = request.query_params.get('after', '0')
        after = int(after) if after.isdigit() else 0
        newest = list(conversation.messages.filter(id__gt=after).order_by('-id')[:MAX_HISTORY])
        results = [message_payload(m) for m in reversed(newest)]
        return Response({'count': len(results), 'results': results})

    def post(self, request, pk):
        conversation = get_conversation(request.user, pk)
        if conversation is None:
            return Response(FORBIDDEN, status=status.HTTP_403_FORBIDDEN)
        serializer = MessageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message = post_message(conversation, request.user, serializer.validated_data['text'])
        return Response(message_payload(message), status=status.HTTP_201_CREATED)


class MarkReadView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        conversation = get_conversation(request.user, pk)
        if conversation is None:
            return Response(FORBIDDEN, status=status.HTTP_403_FORBIDDEN)
        return Response({'marked_read': mark_read(conversation, request.user)})
