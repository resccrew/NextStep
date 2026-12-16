from django.urls import path

from .views import (
    ApplicationListView, CandidateCatalogView, ClaimDetailView, ClaimListView, CompanyJobsRefreshView,
    CompanyJobsStatusView, OfferDetailView, OfferGenerateView, OfferListView, JobCandidatesView, MyJobDetailView, MyJobListView,
    RecruiterRegisterView, ResendCodeView, TalentSearchView, VerifyEmailView,
)

urlpatterns = [
    path('register/', RecruiterRegisterView.as_view(), name='recruiter_register'),
    path('verify-email/', VerifyEmailView.as_view(), name='recruiter_verify_email'),
    path('resend-code/', ResendCodeView.as_view(), name='recruiter_resend_code'),
    path('my-jobs/', MyJobListView.as_view(), name='recruiter_my_jobs'),
    path('my-jobs/<int:pk>/', MyJobDetailView.as_view(), name='recruiter_my_job'),
    path('applications/', ApplicationListView.as_view(), name='recruiter_applications'),
    path('jobs/<int:pk>/candidates/', JobCandidatesView.as_view(), name='recruiter_job_candidates'),
    path('company-jobs/status/', CompanyJobsStatusView.as_view(), name='recruiter_company_jobs_status'),
    path('company-jobs/refresh/', CompanyJobsRefreshView.as_view(), name='recruiter_company_jobs_refresh'),
    path('claims/', ClaimListView.as_view(), name='recruiter_claims'),
    path('claims/<int:pk>/', ClaimDetailView.as_view(), name='recruiter_claim'),
    path('talent-search/', TalentSearchView.as_view(), name='recruiter_talent_search'),
    path('offers/generate/', OfferGenerateView.as_view(), name='recruiter_offer_generate'),
    path('offers/', OfferListView.as_view(), name='recruiter_offers'),
    path('offers/<int:pk>/', OfferDetailView.as_view(), name='recruiter_offer'),
    path('candidates/', CandidateCatalogView.as_view(), name='recruiter_candidates'),
]
