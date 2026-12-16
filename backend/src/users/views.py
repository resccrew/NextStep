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
from users.models import EmailCode, SearchPreference, UserProfile
from users.services import email_codes
from users.services.accounts import unique_username
from .serializers import (
    OnboardingSerializer, RegisterSerializer, CustomTokenObtainPairSerializer,
    CVSerializer, SavedVacancySerializer, SearchPreferenceSerializer, SettingsSerializer, ChangePasswordSerializer,
    PasswordResetConfirmSerializer, PasswordResetRequestSerializer, build_user_payload
)

load_dotenv()
User = get_user_model()

class MeView(APIView):
    """Always-fresh user snapshot (theme, search_preference, saved_vacancies, profile fields).
    The frontend reads this on every page load instead of trusting its own localStorage
    copy, which otherwise only reflects whatever was true at the last login."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(build_user_payload(request.user))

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
                'user': build_user_payload(user),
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
            'user': build_user_payload(user),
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
