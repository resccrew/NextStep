from django.urls import path
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView
from employers.views import CandidateInvitationListView, CandidateInvitationRespondView
from .views import (
    AvatarView, ChangePasswordView, CoverView, CustomTokenObtainPairView, ManageCVView, MeView,
    ProfilePostDetailView, ProfilePostListCreateView, PublicProfileView, RegisterView,
    GoogleLoginView, SaveOnboardingView, SaveSettingsView, SavedVacancyDestroyView,
    SavedVacancyListCreateView, SearchPreferenceView, PasswordResetRequestView,
    PasswordResetConfirmView,
)

urlpatterns = [
    path('register/', RegisterView.as_view(), name='register'),
    path('login/', CustomTokenObtainPairView.as_view(), name='login'),
    path('token/refresh/', TokenRefreshView.as_view(), name='token_refresh'),
    path('me/', MeView.as_view(), name='me'),
    path('avatar/', AvatarView.as_view(), name='user_avatar'),
    path('cover/', CoverView.as_view(), name='user_cover'),
    path('posts/', ProfilePostListCreateView.as_view(), name='profile_posts'),
    path('posts/<int:pk>/', ProfilePostDetailView.as_view(), name='profile_post_detail'),
    path('profiles/<int:user_id>/', PublicProfileView.as_view(), name='public_profile'),
    path('change-password/', ChangePasswordView.as_view(), name='change_password'),
    path('my-cv/', ManageCVView.as_view(), name='manage_cv'),
    path('google/', GoogleLoginView.as_view(), name='google_login'),
    path('onboarding/', SaveOnboardingView.as_view(), name='save_onboarding'),
    path('saved-vacancies/', SavedVacancyListCreateView.as_view(), name='saved_vacancies_list_create'),
    path('saved-vacancies/<int:pk>/', SavedVacancyDestroyView.as_view(), name='saved_vacancy_delete'),
    path('search-preference/', SearchPreferenceView.as_view(), name='search_preference'),
    path('invitations/', CandidateInvitationListView.as_view(), name='candidate_invitations'),
    path('invitations/<int:pk>/respond/', CandidateInvitationRespondView.as_view(), name='candidate_invitation_respond'),
    path('password-reset/', PasswordResetRequestView.as_view(), name='password_reset'),
    path('password-reset/confirm/', PasswordResetConfirmView.as_view(), name='password_reset_confirm'),
    path('settings/', SaveSettingsView.as_view(), name='save_settings'),
]