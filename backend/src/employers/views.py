from datetime import timedelta

from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models import F
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from employers.models import CandidateMatch, EmployerProfile, Invitation
from employers.permissions import IsVerifiedEmployer
from employers.serializers import (
    AI_DISCLAIMER, CandidateInvitationSerializer, EmployerJobSerializer, EmployerProfileSerializer,
    InvitationResponseSerializer, InviteInputSerializer,
)
from employers.services.dispatch import dispatch_after_commit
from employers.services.matching import best_certificate_grade
from employers.tasks import recompute_job_matches
from jobs.models import Company, Job
from jobs.tasks import split_job_requirements
from users.models import UserProfile


class EmployerProfileView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        profile = getattr(request.user, 'employer_profile', None)
        if profile is None:
            return Response({'detail': 'Brak profilu pracodawcy.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(EmployerProfileSerializer(profile).data)

    def post(self, request):
        if getattr(request.user, 'employer_profile', None) is not None:
            return Response({'detail': 'Profil pracodawcy już istnieje.'}, status=status.HTTP_409_CONFLICT)
        serializer = EmployerProfileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        name = serializer.validated_data['company_name'].strip()
        if not name:
            return Response({'company_name': ['Podaj nazwę firmy.']}, status=status.HTTP_400_BAD_REQUEST)
        company, _ = Company.objects.get_or_create(name=name, defaults={'logo_letter': name[:1].upper()})
        try:
            with transaction.atomic():
                profile = EmployerProfile.objects.create(user=request.user, company=company)
        except IntegrityError:
            return Response({'detail': 'Profil pracodawcy już istnieje.'}, status=status.HTTP_409_CONFLICT)
        if request.user.account_type != 'employer':
            request.user.account_type = 'employer'
            request.user.save(update_fields=['account_type'])
        return Response(EmployerProfileSerializer(profile).data, status=status.HTTP_201_CREATED)


class EmployerJobListView(APIView):
    permission_classes = [IsVerifiedEmployer]

    def get(self, request):
        employer = request.user.employer_profile
        jobs = Job.objects.filter(company=employer.company).order_by('-scraped_at')
        data = EmployerJobSerializer(jobs, many=True, context={'employer': employer}).data
        return Response({'results': data})


class EmployerJobLinkView(APIView):
    """Link (or unlink) a job of the employer's own company to SkillProof matching."""

    permission_classes = [IsVerifiedEmployer]

    def post(self, request, pk, link):
        employer = request.user.employer_profile
        job = get_object_or_404(Job, pk=pk, company=employer.company)

        if link:
            if job.employer_id not in (None, employer.pk):
                return Response({'detail': 'Oferta jest powiązana z innym pracodawcą.'},
                                status=status.HTTP_403_FORBIDDEN)
            job.employer = employer
            job.save(update_fields=['employer'])
            if not job.required_skills:
                dispatch_after_commit(split_job_requirements, job.pk)
        else:
            if job.employer_id is not None and job.employer_id != employer.pk:
                return Response({'detail': 'Oferta jest powiązana z innym pracodawcą.'},
                                status=status.HTTP_403_FORBIDDEN)
            if job.employer_id is not None:
                job.employer = None
                job.save(update_fields=['employer'])
            protected = Invitation.objects.filter(
                job=job, status__in=Invitation.ACTIVE_STATUSES).values('profile_id')
            CandidateMatch.objects.filter(job=job).exclude(profile_id__in=protected).delete()

        return Response(EmployerJobSerializer(job, context={'employer': employer}).data)


def _own_linked_job(request, pk) -> Job:
    return get_object_or_404(Job, pk=pk, employer=request.user.employer_profile)


def _latest_invitation_statuses(job, profile_ids) -> dict:
    statuses = {}
    for inv in Invitation.objects.filter(job=job, profile_id__in=profile_ids).order_by('created_at'):
        statuses[inv.profile_id] = inv.status
    return statuses


def _card(match, invitation_status) -> dict:
    return {
        'candidate_id': match.pk,
        'match_percent': max(0, min(100, match.score + match.ai_adjustment)),
        'level': match.profile.experience or '',
        'matched_skills': match.matched_skills,
        'missing_skills': match.missing_skills,
        'certificate_grade': best_certificate_grade(match.profile),
        'ai_summary': match.ai_summary,
        'invitation_status': invitation_status,
        'ai_disclaimer': AI_DISCLAIMER,
    }


REINVITE_COOLDOWN_DAYS = 30
DEFAULT_PAGE_SIZE = 50
MAX_PAGE_SIZE = 100
COMPUTE_GUARD_TTL = 60


def _int_param(request, name, default, minimum, maximum):
    try:
        value = int(request.query_params.get(name, default))
    except (TypeError, ValueError):
        return default
    return max(minimum, min(maximum, value))


class CandidateCardListView(APIView):
    """Anonymous, ranked, paginated candidate cards. Never exposes identity or contact data.

    The request never computes matches itself: when the job has not been scored
    yet it queues the computation (at most once per COMPUTE_GUARD_TTL) and answers
    with ``status: 'computing'`` and an empty list.
    """

    permission_classes = [IsVerifiedEmployer]

    def get(self, request, pk):
        job = _own_linked_job(request, pk)
        limit = _int_param(request, 'limit', DEFAULT_PAGE_SIZE, 1, MAX_PAGE_SIZE)
        offset = _int_param(request, 'offset', 0, 0, 10**9)

        if job.matches_computed_at is None:
            if cache.add(f'employers:compute-guard:{job.pk}', 1, COMPUTE_GUARD_TTL):
                dispatch_after_commit(recompute_job_matches, job.pk)
            return Response({
                'job_id': job.pk, 'status': 'computing', 'count': 0, 'limit': limit, 'offset': offset,
                'candidates': [], 'ai_disclaimer': AI_DISCLAIMER,
            })

        queryset = (
            CandidateMatch.objects.filter(job=job, profile__visible_to_employers=True,
                                          profile__user__is_active=True)
            .select_related('profile')
            .annotate(rank_value=F('score') + F('ai_adjustment'))
            .order_by('-rank_value', 'id')
        )
        total = queryset.count()
        matches = list(queryset[offset:offset + limit])
        statuses = _latest_invitation_statuses(job, [m.profile_id for m in matches])
        return Response({
            'job_id': job.pk,
            'status': 'ready',
            'count': total,
            'limit': limit,
            'offset': offset,
            'candidates': [_card(m, statuses.get(m.profile_id)) for m in matches],
            'ai_disclaimer': AI_DISCLAIMER,
        })


class InviteCandidateView(APIView):
    permission_classes = [IsVerifiedEmployer]

    def post(self, request, pk, match_id):
        job = _own_linked_job(request, pk)
        match = get_object_or_404(
            CandidateMatch.objects.select_related('profile'),
            pk=match_id, job=job, profile__visible_to_employers=True,
        )
        serializer = InviteInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        kind = serializer.validated_data['kind']

        cooldown_start = timezone.now() - timedelta(days=REINVITE_COOLDOWN_DAYS)
        if Invitation.objects.filter(job=job, profile=match.profile, kind=kind, status='declined',
                                     responded_at__gt=cooldown_start).exists():
            return Response(
                {'detail': f'Kandydat odrzucił to zaproszenie. Możesz zaprosić ponownie po {REINVITE_COOLDOWN_DAYS} dniach.'},
                status=status.HTTP_409_CONFLICT)

        try:
            with transaction.atomic():
                invitation, created = Invitation.objects.get_or_create(
                    job=job, profile=match.profile, kind=kind,
                    status__in=Invitation.ACTIVE_STATUSES,
                    defaults={'message': serializer.validated_data['message']},
                )
        except IntegrityError:
            created = False
            invitation = Invitation.objects.filter(
                job=job, profile=match.profile, kind=kind, status__in=Invitation.ACTIVE_STATUSES
            ).first()
        if not created:
            return Response({'detail': 'Zaproszenie już istnieje.', 'invitation_status': invitation.status},
                            status=status.HTTP_409_CONFLICT)
        return Response({'id': invitation.pk, 'kind': invitation.kind, 'status': invitation.status,
                         'candidate_id': match.pk}, status=status.HTTP_201_CREATED)


class CandidateFullProfileView(APIView):
    """Full candidate profile for the employer.

    Released only while BOTH hold: the candidate accepted an invitation for this
    job AND the profile is still visible to employers. Privacy beats an older
    consent: switching ``visible_to_employers`` off immediately returns 403.
    """

    permission_classes = [IsVerifiedEmployer]

    def get(self, request, pk, match_id):
        job = _own_linked_job(request, pk)
        match = get_object_or_404(CandidateMatch.objects.select_related('profile__user'), pk=match_id, job=job)
        profile = match.profile
        consented = Invitation.objects.filter(job=job, profile=profile, status='accepted').exists()
        if not consented or not profile.visible_to_employers:
            return Response({'detail': 'Brak zgody kandydata na udostępnienie profilu.'},
                            status=status.HTTP_403_FORBIDDEN)
        user = profile.user
        return Response({
            'candidate_id': match.pk,
            'name': user.get_full_name() or user.username,
            'email': user.email,
            'role': profile.role,
            'skills': profile.skills,
            'formats': profile.formats,
            'salary': profile.salary,
            'experience': profile.experience,
            'cv_text': profile.cv_text,
            'ai_disclaimer': AI_DISCLAIMER,
        })


class CandidateInvitationListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        profile = UserProfile.objects.filter(user=request.user).first()
        if profile is None:
            return Response([])
        invitations = (
            Invitation.objects.filter(profile=profile).exclude(status='withdrawn')
            .select_related('job__company')
        )
        return Response(CandidateInvitationSerializer(invitations, many=True).data)


class CandidateInvitationRespondView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        invitation = get_object_or_404(Invitation, pk=pk, profile__user=request.user)
        serializer = InvitationResponseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_status = 'accepted' if serializer.validated_data['accept'] else 'declined'
        updated = Invitation.objects.filter(pk=invitation.pk, status='pending').update(
            status=new_status, responded_at=timezone.now())
        if updated == 0:
            return Response({'detail': 'Na to zaproszenie już odpowiedziano.'}, status=status.HTTP_409_CONFLICT)
        invitation.refresh_from_db()
        return Response(CandidateInvitationSerializer(invitation).data)
