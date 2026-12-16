from django.db import IntegrityError, transaction
from django.db.models import F
from django.shortcuts import get_object_or_404
from rest_framework.pagination import PageNumberPagination
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from jobs.models import Job
from recruiting.models import Application, JobClaim, Offer, RecruiterProfile, TalentSearch
from recruiting.serializers import (
    ApplicationCreateSerializer, OfferCreateSerializer, OfferGenerateSerializer, OfferStatusSerializer,
    OwnJobSerializer, RecruiterRegisterSerializer, TalentSearchSerializer, VerifyEmailSerializer,
)
from recruiting.services import candidates as candidate_service
from recruiting.services import company_search, offer_writer, query_parser
from recruiting.services import offers as offer_service
from recruiting.services.jobs import can_apply_direct, job_payload, new_platform_job, owned_jobs
from users.code_responses import check_failed_response, cooldown_response
from users.models import EmailCode, User
from users.permissions import IsCandidate, IsRecruiter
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
        with transaction.atomic():
            profile.email_verified = True
            profile.save(update_fields=['email_verified'])
            if profile.kind == RecruiterProfile.KIND_COMPANY:
                company_search.start_company_search(profile, refresh=False)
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


class ListPagination(PageNumberPagination):
    page_size = 50
    page_size_query_param = 'page_size'
    max_page_size = 100


class MyJobListView(APIView):
    """Jobs published on the platform by the current user (any role, F18)."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        jobs = (Job.objects.filter(posted_by=request.user)
                .select_related('company', 'source').order_by('-published_at', '-id'))
        paginator = ListPagination()
        page = paginator.paginate_queryset(jobs, request, view=self)
        return paginator.get_paginated_response([job_payload(j) for j in page])

    def post(self, request):
        serializer = OwnJobSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            job = serializer.save_to(new_platform_job(request.user))
        return Response(job_payload(job), status=status.HTTP_201_CREATED)


class MyJobDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get_job(self, request, pk):
        return get_object_or_404(Job.objects.select_related('company', 'source'), pk=pk, posted_by=request.user)

    def get(self, request, pk):
        return Response(job_payload(self.get_job(request, pk)))

    def patch(self, request, pk, partial=True):
        job = self.get_job(request, pk)
        serializer = OwnJobSerializer(job, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        serializer.save_to(job)
        return Response(job_payload(job))

    def put(self, request, pk):
        return self.patch(request, pk, partial=False)

    def delete(self, request, pk):
        self.get_job(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def application_payload(app):
    return {'id': app.id, 'job_id': app.job_id, 'candidate_id': app.candidate_id,
            'status': app.status, 'created_at': app.created_at.isoformat()}


class ApplicationListView(APIView):
    """Candidate: own direct applications (GET) and "Apply directly via NextStep" (POST)."""

    def get_permissions(self):
        if self.request.method == 'POST':
            return [IsAuthenticated(), IsCandidate()]
        return [IsAuthenticated()]

    def get(self, request):
        apps = Application.objects.filter(candidate=request.user)
        return Response({'count': apps.count(), 'results': [application_payload(a) for a in apps]})

    def post(self, request):
        serializer = ApplicationCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        job = Job.objects.filter(pk=serializer.validated_data['job']).first()
        if job is None or not can_apply_direct(job):
            return Response({'detail': 'Na tę ofertę nie można aplikować bezpośrednio przez NextStep.'},
                            status=status.HTTP_400_BAD_REQUEST)
        try:
            with transaction.atomic():
                app = Application.objects.create(job=job, candidate=request.user)
        except IntegrityError:
            return Response({'detail': 'Już aplikowałeś na tę ofertę.'}, status=status.HTTP_409_CONFLICT)
        return Response(application_payload(app), status=status.HTTP_201_CREATED)


def _choice(request, name, allowed, default):
    value = request.query_params.get(name, default)
    return value if value in allowed else default


class JobCandidatesView(APIView):
    """Applicants + "Open to offers" candidates for one of the recruiter's jobs."""
    permission_classes = [IsAuthenticated, IsRecruiter]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'talent_search'

    def get_throttles(self):
        return super().get_throttles() if self.request.query_params.get('mode') == 'ai' else []

    def get(self, request, pk):
        job = get_object_or_404(owned_jobs(request.user).select_related('company', 'source'), pk=pk)
        mode = _choice(request, 'mode', ('classic', 'ai'), 'classic')
        source = _choice(request, 'source', candidate_service.SOURCES, 'all')
        cards = candidate_service.rank_for_job(request.user, job, mode=mode, source=source)
        return Response({'job': job_payload(job), 'mode': mode, 'source': source,
                         'ai_disclaimer': candidate_service.AI_DISCLAIMER, 'count': len(cards), 'results': cards})


class CandidateCatalogView(APIView):
    """"Kandydaci": every candidate the recruiter may see, optionally for one own job;
    in AI mode a free-text ``q`` (without a job) is parsed and used as the criteria."""
    permission_classes = [IsAuthenticated, IsRecruiter]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'talent_search'

    def get_throttles(self):
        # only the LLM-backed variants count against the limit
        has_llm = self.request.query_params.get('mode', 'ai') == 'ai' and (
            self.request.query_params.get('q') or self.request.query_params.get('job_id'))
        return super().get_throttles() if has_llm else []

    def get(self, request):
        mode = _choice(request, 'mode', ('classic', 'ai'), 'ai')
        source = _choice(request, 'source', candidate_service.SOURCES, 'all')
        job_id = request.query_params.get('job_id')
        jobs = owned_jobs(request.user).select_related('company', 'source')
        if job_id:
            if not job_id.isdigit():
                return Response({'job_id': ['Nieprawidłowa oferta.']}, status=status.HTTP_400_BAD_REQUEST)
            job = get_object_or_404(jobs, pk=int(job_id))
            cards = candidate_service.rank_for_job(request.user, job, mode=mode, source=source)
            job_data, parsed = job_payload(job), None
        elif mode == 'ai' and request.query_params.get('q', '').strip():
            query = request.query_params['q'].strip()[:query_parser.MAX_QUERY]
            parsed, llm_ok = query_parser.parse_query_with_status(query)
            cards = candidate_service.rank_for_query(request.user, parsed, query, mode=mode, source=source,
                                                     llm_available=llm_ok)
            job_data = None
        else:
            cards = candidate_service.rank_catalog(request.user, list(jobs), source=source)
            job_data, parsed = None, None
        return Response({'job': job_data, 'mode': mode, 'source': source, 'parsed': parsed,
                         'ai_disclaimer': candidate_service.AI_DISCLAIMER, 'count': len(cards), 'results': cards})


def claim_payload(claim):
    return {'id': claim.id, 'status': claim.status, 'is_new': claim.is_new,
            'created_at': claim.created_at.isoformat(), 'job': job_payload(claim.job)}


class CompanyJobsStatusView(APIView):
    """Polled by "My company jobs" while the search runs."""
    permission_classes = [IsAuthenticated, IsRecruiter]

    def get(self, request):
        profile = RecruiterProfile.objects.get(user=request.user)
        claims = JobClaim.objects.filter(recruiter=request.user)
        return Response({
            'status': company_search.effective_status(profile),
            'has_vacancies': profile.has_vacancies(),
            'company_approved': profile.company_approved,
            'pending_claims': claims.filter(status='pending').count(),
            'confirmed_claims': claims.filter(status='confirmed').count(),
            'started_at': profile.scrape_started_at.isoformat() if profile.scrape_started_at else None,
            'finished_at': profile.scrape_finished_at.isoformat() if profile.scrape_finished_at else None,
            'refresh_available_in': company_search.refresh_wait_seconds(profile),
        })


class CompanyJobsRefreshView(APIView):
    """"Fetch new jobs" button: one search at a time, then a cooldown."""
    permission_classes = [IsAuthenticated, IsRecruiter]

    def post(self, request):
        profile = RecruiterProfile.objects.get(user=request.user)
        if profile.kind != RecruiterProfile.KIND_COMPANY:
            return Response({'detail': 'Pobieranie ofert firmy jest dostępne tylko dla kont firmowych.'},
                            status=status.HTTP_403_FORBIDDEN)
        if not profile.email_verified:
            return Response({'code': 'email_not_verified', 'detail': 'Najpierw potwierdź adres e-mail.'},
                            status=status.HTTP_403_FORBIDDEN)
        with transaction.atomic():
            profile = RecruiterProfile.objects.select_for_update().get(pk=profile.pk)
            if company_search.is_running(profile):
                return Response({'status': profile.company_scrape_status}, status=status.HTTP_202_ACCEPTED)
            wait = company_search.refresh_wait_seconds(profile)
            if wait > 0:
                return cooldown_response(wait, 'refresh_cooldown', f'Nowe oferty możesz pobrać za {wait} s.')
            company_search.start_company_search(profile, refresh=True)
        return Response({'status': 'pending'}, status=status.HTTP_202_ACCEPTED)


class ClaimListView(APIView):
    permission_classes = [IsAuthenticated, IsRecruiter]

    def get(self, request):
        claims = (JobClaim.objects.filter(recruiter=request.user)
                  .select_related('job__company', 'job__source')
                  .order_by(F('job__published_at').desc(nulls_last=True), '-job__scraped_at', '-id'))
        wanted = request.query_params.get('status')
        if wanted:
            if wanted not in dict(JobClaim.STATUS_CHOICES):
                return Response({'status': ['Nieprawidłowy status.']}, status=status.HTTP_400_BAD_REQUEST)
            claims = claims.filter(status=wanted)
        paginator = ListPagination()
        page = paginator.paginate_queryset(claims, request, view=self)
        return paginator.get_paginated_response([claim_payload(c) for c in page])


class ClaimDetailView(APIView):
    """"This is my job" / "not mine" (and back to pending)."""
    permission_classes = [IsAuthenticated, IsRecruiter]

    def patch(self, request, pk):
        claim = get_object_or_404(JobClaim.objects.select_related('job__company', 'job__source'),
                                  pk=pk, recruiter=request.user)
        new_status = request.data.get('status')
        if new_status not in dict(JobClaim.STATUS_CHOICES):
            return Response({'status': ['Nieprawidłowy status.']}, status=status.HTTP_400_BAD_REQUEST)
        claim.status = new_status
        claim.save(update_fields=['status', 'updated_at'])
        return Response(claim_payload(claim))


class TalentSearchView(APIView):
    """Free-text search: the LLM turns the text into criteria (or the recruiter sends edited
    ``parsed`` criteria), then applicants + open-to-offers candidates are ranked."""
    permission_classes = [IsAuthenticated, IsRecruiter]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'talent_search'

    def post(self, request):
        serializer = TalentSearchSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        query = serializer.validated_data.get('query', '').strip()
        override = serializer.validated_data.get('parsed')
        if override:
            parsed, llm_ok = query_parser.sanitize(override), True
        else:
            parsed, llm_ok = query_parser.parse_query_with_status(query)
        search = TalentSearch.objects.create(recruiter=request.user, query_text=query, parsed=parsed)
        cards = candidate_service.rank_for_query(request.user, parsed, query, mode='ai', llm_available=llm_ok)
        return Response({'id': search.id, 'query': query, 'parsed': parsed,
                         'ai_disclaimer': candidate_service.AI_DISCLAIMER, 'count': len(cards), 'results': cards})


def _own_context(request, job_id, talent_search_id):
    """(job, talent_search) owned by the recruiter, or a 400 Response."""
    job = talent_search = None
    if job_id:
        job = owned_jobs(request.user).filter(pk=job_id).first()
        if job is None:
            return None, None, Response({'job_id': ['Nie znaleziono Twojej oferty pracy.']},
                                        status=status.HTTP_400_BAD_REQUEST)
    if talent_search_id:
        talent_search = TalentSearch.objects.filter(pk=talent_search_id, recruiter=request.user).first()
        if talent_search is None:
            return None, None, Response({'talent_search_id': ['Nie znaleziono wyszukiwania.']},
                                        status=status.HTTP_400_BAD_REQUEST)
    return job, talent_search, None


class OfferGenerateView(APIView):
    """AI draft of an offer; the template answers when the LLM cannot."""
    permission_classes = [IsAuthenticated, IsRecruiter]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'talent_search'

    def post(self, request):
        serializer = OfferGenerateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        job, talent_search, error = _own_context(request, data.get('job_id'), data.get('talent_search_id'))
        if error:
            return error
        candidate_profile = None
        if data.get('candidate_id'):
            # only a candidate the recruiter may contact; otherwise write a generic draft
            candidate_profile = offer_service.reachable_candidates(request.user, [data['candidate_id']]).get(
                data['candidate_id'])
        ctx = offer_writer.context_for(request.user, job, talent_search, candidate_profile, data['variant'])
        return Response({**offer_writer.generate_offer(ctx), 'ai_disclaimer': candidate_service.AI_DISCLAIMER})


class OfferListView(APIView):
    """Recruiter: sent offers (POST sends). Candidate: received offers."""
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'offers'

    def get_throttles(self):
        return super().get_throttles() if self.request.method == 'POST' else []

    def get(self, request):
        user = request.user
        if user.account_type == 'recruiter':
            offers = Offer.objects.filter(recruiter=user)
        else:
            offers = Offer.objects.filter(candidate=user)
        offers = list(offers.select_related('candidate', 'recruiter__recruiter_profile', 'job')[:500])
        revealed = {}
        if user.account_type == 'recruiter':
            revealed = candidate_service.revealed_candidate_ids(user, {o.candidate_id for o in offers})
        results = [offer_service.offer_payload(o, user, revealed) for o in offers]
        return Response({'count': len(results), 'results': results})

    def post(self, request):
        if request.user.account_type != 'recruiter':
            return Response({'detail': 'Ta funkcja jest dostępna tylko dla rekruterów.'},
                            status=status.HTTP_403_FORBIDDEN)
        serializer = OfferCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        job, talent_search, error = _own_context(request, data.get('job_id'), data.get('talent_search_id'))
        if error:
            return error
        sent, failed = offer_service.send_offers(
            request.user, data['candidate_ids'], title=data['title'].strip() or 'Propozycja współpracy',
            terms=data['terms'].strip(), text=data['text'], job=job, talent_search=talent_search)
        revealed = candidate_service.revealed_candidate_ids(request.user, [o.candidate_id for o in sent])
        return Response({'sent': [offer_service.offer_payload(o, request.user, revealed) for o in sent],
                         'failed': failed}, status=status.HTTP_201_CREATED)


class OfferDetailView(APIView):
    """Candidate marks an offer viewed / accepted / declined. Accepting reveals the
    candidate's identity to that recruiter; declining later hides it again."""
    permission_classes = [IsAuthenticated]

    def patch(self, request, pk):
        offer = get_object_or_404(Offer.objects.select_related('candidate', 'recruiter__recruiter_profile', 'job'),
                                  pk=pk, candidate=request.user)
        serializer = OfferStatusSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_status = serializer.validated_data['status']
        if new_status == 'viewed':
            if offer.status == 'sent':
                offer.status = 'viewed'
        else:
            offer.status = new_status
        offer.save(update_fields=['status', 'updated_at'])
        return Response(offer_service.offer_payload(offer, request.user))
