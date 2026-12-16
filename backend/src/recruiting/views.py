from django.db import transaction
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from recruiting.models import RecruiterProfile
from recruiting.serializers import RecruiterRegisterSerializer, VerifyEmailSerializer
from users.code_responses import check_failed_response, cooldown_response
from users.models import EmailCode, User
from users.permissions import IsRecruiter
from users.serializers import build_user_payload
from users.services import email_codes
from users.services.accounts import unique_username

VERIFY = EmailCode.PURPOSE_VERIFY_EMAIL


class RecruiterRegisterView(APIView):
    """Corporate domain -> company recruiter, unverified until the e-mail code is entered;
    public domain (gmail.com, wp.pl, ...) -> independent recruiter, usable right away."""
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'email_codes'

    def post(self, request):
        serializer = RecruiterRegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            user = User.objects.create_user(
                username=unique_username(data['email']),
                email=data['email'],
                password=data['password'],
                first_name=data['name'].strip(),
                account_type='recruiter',
                onboarding_done=True,
            )
            RecruiterProfile.objects.create(
                user=user,
                kind=RecruiterProfile.KIND_COMPANY if data['corporate'] else RecruiterProfile.KIND_INDEPENDENT,
                company_name=data['company_name'],
                email_domain=data['domain'],
                email_verified=not data['corporate'],
            )
            if data['corporate']:
                email_codes.issue_code(user, VERIFY)
        refresh = RefreshToken.for_user(user)
        return Response({'refresh': str(refresh), 'access': str(refresh.access_token),
                         'user': build_user_payload(user)}, status=status.HTTP_201_CREATED)


class VerifyEmailView(APIView):
    permission_classes = [IsAuthenticated, IsRecruiter]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'email_codes'

    def post(self, request):
        profile = request.user.recruiter_profile
        if profile.email_verified:
            return Response({'detail': 'Adres e-mail jest już potwierdzony.', 'user': build_user_payload(request.user)})
        serializer = VerifyEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        check = email_codes.check_code(request.user, VERIFY, serializer.validated_data['code'])
        if check.status != email_codes.OK:
            return check_failed_response(check)
        profile.email_verified = True
        profile.save(update_fields=['email_verified'])
        return Response({'detail': 'Adres e-mail potwierdzony.', 'user': build_user_payload(request.user)})


class ResendCodeView(APIView):
    permission_classes = [IsAuthenticated, IsRecruiter]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'email_codes'

    def post(self, request):
        if request.user.recruiter_profile.email_verified:
            return Response({'detail': 'Adres e-mail jest już potwierdzony.'}, status=status.HTTP_400_BAD_REQUEST)
        wait = email_codes.resend_wait_seconds(request.user, VERIFY)
        if wait > 0:
            return cooldown_response(wait, 'resend_cooldown', f'Nowy kod możesz wysłać za {wait} s.')
        email_codes.issue_code(request.user, VERIFY)
        return Response({'detail': 'Wysłaliśmy nowy kod.',
                         'resend_available_in': email_codes.RESEND_COOLDOWN_SECONDS})
