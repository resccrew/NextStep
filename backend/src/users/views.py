import os
from rest_framework import generics, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.tokens import RefreshToken
from google.oauth2 import id_token
from google.auth.transport import requests as google_requests
from django.contrib.auth import get_user_model
from dotenv import load_dotenv

from rest_framework.throttling import ScopedRateThrottle

from users.code_responses import check_failed_response, invalid_code
from users.pagination import SavedVacancyPagination
from users.models import EmailCode, ProfilePost, SearchPreference, UserProfile
from users.services import email_codes
from users.services.accounts import unique_username
from .serializers import (
    AvatarUploadSerializer, CoverUploadSerializer, OnboardingSerializer, ProfilePostSerializer, RegisterSerializer,
    CustomTokenObtainPairSerializer, CVSerializer, SavedVacancySerializer, SearchPreferenceSerializer,
    SettingsSerializer, ChangePasswordSerializer, PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer, build_user_payload, display_name, resolve_avatar_url, resolve_cover_url,
)

load_dotenv()
User = get_user_model()

class MeView(APIView):
    """Always-fresh user snapshot (theme, search_preference, saved_vacancies, profile fields).
    The frontend reads this on every page load instead of trusting its own localStorage
    copy, which otherwise only reflects whatever was true at the last login."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(build_user_payload(request.user, request))

class GoogleLoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        token = request.data.get('token')
        CLIENT_ID = os.getenv('CLIENT_ID')

        try:
            idinfo = id_token.verify_oauth2_token(token, google_requests.Request(), CLIENT_ID)
            email = idinfo['email']
            first_name = idinfo.get('given_name', '')
            last_name = idinfo.get('family_name', '')

            user = User.objects.filter(email=email).select_related('profile').first()

            if not user:
                user = User(
                    username=unique_username(email),
                    email=email, 
                    first_name=first_name,
                    last_name=last_name
                )
                user.set_unusable_password()
                user.save()

            refresh = RefreshToken.for_user(user)
            return Response({
                'refresh': str(refresh),
                'access': str(refresh.access_token),
                'user': build_user_payload(user, request),
            }, status=status.HTTP_200_OK)

        except ValueError:
            return Response({'error': 'Nieprawidłowy token Google.'}, status=status.HTTP_400_BAD_REQUEST)


class SavedVacancyListCreateView(generics.ListCreateAPIView):
    serializer_class = SavedVacancySerializer
    permission_classes = [IsAuthenticated]
    pagination_class = SavedVacancyPagination

    def get_queryset(self):
        return self.request.user.saved_vacancies.all()

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

class SearchPreferenceView(generics.RetrieveUpdateAPIView):
    serializer_class = SearchPreferenceSerializer
    permission_classes = [IsAuthenticated]

    def get_object(self):
        pref, _ = SearchPreference.objects.get_or_create(
            user=self.request.user
        )
        return pref

class SavedVacancyDestroyView(generics.DestroyAPIView):
    serializer_class = SavedVacancySerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return self.request.user.saved_vacancies.all()

class RegisterView(generics.CreateAPIView):
    queryset = User.objects.all()
    permission_classes = (AllowAny,)
    serializer_class = RegisterSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()

        refresh = RefreshToken.for_user(user)

        return Response({
            'refresh': str(refresh),
            'access': str(refresh.access_token),
            'user': build_user_payload(user, request),
        }, status=status.HTTP_201_CREATED)

class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data)
        if serializer.is_valid():
            user = request.user
            if not user.check_password(serializer.validated_data.get("old_password")):
                return Response(
                    {"old_password": ["Obecne hasło jest nieprawidłowe."]}, 
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            user.set_password(serializer.validated_data.get("new_password"))
            user.save()
            
            return Response({"message": "Hasło zostało zmienione."}, status=status.HTTP_200_OK)
            
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

class CustomTokenObtainPairView(TokenObtainPairView):
    serializer_class = CustomTokenObtainPairSerializer


class SaveOnboardingView(generics.RetrieveUpdateAPIView):
    serializer_class = OnboardingSerializer
    permission_classes = [IsAuthenticated]

    def get_object(self):
        profile, created = UserProfile.objects.get_or_create(user=self.request.user)
        return profile

    def perform_update(self, serializer):
        serializer.save()
        user = self.request.user
        if not user.onboarding_done:
            user.onboarding_done = True
            user.save(update_fields=['onboarding_done'])


class ManageCVView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = CVSerializer
    permission_classes = [IsAuthenticated]

    def get_object(self):
        profile, created = UserProfile.objects.get_or_create(user=self.request.user)
        return profile

    def perform_destroy(self, instance):
        instance.cv_text = ""
        instance.save(update_fields=['cv_text'])

class SaveSettingsView(generics.UpdateAPIView):
    serializer_class = SettingsSerializer
    permission_classes = [IsAuthenticated]

    def get_object(self):
        profile, created = UserProfile.objects.get_or_create(user=self.request.user)
        return profile

RESET = EmailCode.PURPOSE_PASSWORD_RESET


class PasswordResetRequestView(APIView):
    """Always the same answer, so the endpoint does not reveal which e-mails have accounts."""
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'email_codes'

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = User.objects.filter(email__iexact=serializer.validated_data['email'], is_active=True).first()
        if user is not None and email_codes.resend_wait_seconds(user, RESET) == 0:
            email_codes.issue_code(user, RESET)
        return Response({'detail': 'Jeśli konto istnieje, wysłaliśmy kod na podany adres.'})


class PasswordResetConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'email_codes'

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = User.objects.filter(email__iexact=data['email'], is_active=True).first()
        if user is None:
            return invalid_code()
        check = email_codes.check_code(user, RESET, data['code'])
        if check.status != email_codes.OK:
            return check_failed_response(check)
        user.set_password(data['new_password'])
        user.save(update_fields=['password'])
        return Response({'detail': 'Hasło zostało zmienione.'})


class AvatarView(APIView):
    """Upload or remove the authenticated user's avatar image."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = AvatarUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile, _ = UserProfile.objects.get_or_create(user=request.user)
        if profile.avatar:
            profile.avatar.delete(save=False)
        profile.avatar = serializer.validated_data['avatar']
        profile.save(update_fields=['avatar', 'updated_at'])
        return Response({'avatar_url': resolve_avatar_url(request.user, request)}, status=status.HTTP_200_OK)

    def delete(self, request):
        profile, _ = UserProfile.objects.get_or_create(user=request.user)
        if profile.avatar:
            profile.avatar.delete(save=False)
            profile.avatar = None
            profile.save(update_fields=['avatar', 'updated_at'])
        return Response({'avatar_url': None}, status=status.HTTP_200_OK)


class CoverView(APIView):
    """Upload or remove the authenticated user's profile cover background image."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = CoverUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile, _ = UserProfile.objects.get_or_create(user=request.user)
        if profile.cover:
            profile.cover.delete(save=False)
        profile.cover = serializer.validated_data['cover']
        profile.save(update_fields=['cover', 'updated_at'])
        return Response({'cover_url': resolve_cover_url(request.user, request)}, status=status.HTTP_200_OK)

    def delete(self, request):
        profile, _ = UserProfile.objects.get_or_create(user=request.user)
        if profile.cover:
            profile.cover.delete(save=False)
            profile.cover = None
            profile.save(update_fields=['cover', 'updated_at'])
        return Response({'cover_url': None}, status=status.HTTP_200_OK)


class ProfilePostListCreateView(generics.ListCreateAPIView):
    """List posts for a user (?user_id=<id>, defaults to self) or publish a new post."""
    serializer_class = ProfilePostSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        user_id = self.request.query_params.get('user_id')
        qs = ProfilePost.objects.select_related('author', 'author__profile')
        if user_id:
            try:
                return qs.filter(author_id=int(user_id))
            except (TypeError, ValueError):
                return qs.none()
        return qs.filter(author=self.request.user)

    def perform_create(self, serializer):
        serializer.save(author=self.request.user)


class ProfilePostDetailView(generics.RetrieveUpdateDestroyAPIView):
    """Retrieve any post, or edit/delete only your own post."""
    serializer_class = ProfilePostSerializer
    permission_classes = [IsAuthenticated]
    queryset = ProfilePost.objects.select_related('author', 'author__profile')

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.author_id != request.user.id:
            return Response({'detail': 'Możesz edytować tylko własne posty.'}, status=status.HTTP_403_FORBIDDEN)
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.author_id != request.user.id:
            return Response({'detail': 'Możesz usuwać tylko własne posty.'}, status=status.HTTP_403_FORBIDDEN)
        return super().destroy(request, *args, **kwargs)


class PublicProfileView(APIView):
    """Open user profile visible to any authenticated platform participant:
    skills, role, experience, bio, CV summary/text, and recent posts."""
    permission_classes = [IsAuthenticated]

    def get(self, request, user_id):
        target = User.objects.filter(pk=user_id, is_active=True).select_related('profile').first()
        if target is None:
            return Response({'detail': 'Nie znaleziono profilu użytkownika.'}, status=status.HTTP_404_NOT_FOUND)
        profile = getattr(target, 'profile', None)
        posts_qs = ProfilePost.objects.filter(author=target).select_related('author', 'author__profile')
        posts_count = posts_qs.count()
        posts = ProfilePostSerializer(posts_qs[:20], many=True, context={'request': request}).data
        return Response({
            'id': target.id,
            'username': target.username,
            'name': display_name(target),
            'account_type': target.account_type,
            'avatar_url': resolve_avatar_url(target, request),
            'cover_url': resolve_cover_url(target, request),
            'bio': profile.bio if profile else '',
            'role': profile.role if profile else '',
            'experience': profile.experience if profile else '',
            'skills': profile.skills if profile else [],
            'formats': profile.formats if profile else [],
            'cv_text': (profile.cv_text or '') if profile else '',
            'posts_count': posts_count,
            'posts': posts,
            'is_me': target.id == request.user.id,
        })
