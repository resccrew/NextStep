from django.urls import path

from .views import RecruiterRegisterView, ResendCodeView, VerifyEmailView

urlpatterns = [
    path('register/', RecruiterRegisterView.as_view(), name='recruiter_register'),
    path('verify-email/', VerifyEmailView.as_view(), name='recruiter_verify_email'),
    path('resend-code/', ResendCodeView.as_view(), name='recruiter_resend_code'),
]
