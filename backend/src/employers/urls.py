from django.urls import path

from .views import (
    CandidateCardListView, CandidateFullProfileView, EmployerJobLinkView, EmployerJobListView,
    EmployerProfileView, InviteCandidateView,
)

urlpatterns = [
    path('profile/', EmployerProfileView.as_view(), name='employer_profile'),
    path('jobs/', EmployerJobListView.as_view(), name='employer_jobs'),
    path('jobs/<int:pk>/link/', EmployerJobLinkView.as_view(), {'link': True}, name='employer_job_link'),
    path('jobs/<int:pk>/unlink/', EmployerJobLinkView.as_view(), {'link': False}, name='employer_job_unlink'),
    path('jobs/<int:pk>/candidates/', CandidateCardListView.as_view(), name='employer_candidates'),
    path('jobs/<int:pk>/candidates/<int:match_id>/invite/', InviteCandidateView.as_view(), name='employer_invite'),
    path('jobs/<int:pk>/candidates/<int:match_id>/profile/', CandidateFullProfileView.as_view(),
         name='employer_candidate_profile'),
]
