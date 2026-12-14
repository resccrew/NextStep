from rest_framework import generics
from rest_framework.permissions import AllowAny
from rest_framework.pagination import PageNumberPagination
from django_filters.rest_framework import DjangoFilterBackend
from rest_framework.filters import SearchFilter
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response
import logging

from django.db.models import Q
from jobs.tasks import scrape_all_sources_parallel_task
from .pagination import JobPagination
from .models import Job, SearchQueryCache
from .serializers import JobSerializer, SearchQueryCacheSerializer
from .services.tag_matcher import fallback_tag_match
from jobs.services.ai_matcher import get_ai_match
from jobs.services.query_expander import expand_search_query
from jobs.services.matching import annotate_match_data

logger = logging.getLogger(__name__)

QUERY_MAP = {
        'frontend': ['frontend', 'react', 'vue', 'angular', 'javascript'],
        'backend': ['backend', 'backend developer', 'backend engineer'],
        'data': ['data', 'analityk', 'data engineer', 'data scientist', 'data analyst'],
        'devops': ['devops', 'linux', 'docker', 'kubernetes', 'administrator'],
        'designer': ['designer', 'ux', 'ui', 'figma', 'grafik'],
        'qa': ['qa', 'tester', 'quality'],
        'mobile': ['android', 'ios', 'kotlin', 'swift', 'mobile'],
    }

class JobListView(generics.ListAPIView):
    serializer_class = JobSerializer
    permission_classes = [AllowAny]
    pagination_class = JobPagination
    filter_backends = [DjangoFilterBackend, SearchFilter]
    filterset_fields = ['work_mode', 'employment_type']
    search_fields = ['title', 'company__name', 'tags']

    def get_queryset(self):
        return Job.objects.filter(is_active=True).select_related('company', 'source', 'employer')

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        page_objects = self.paginator.page.object_list if self.paginator and self.paginator.page else []
        response.data['results'] = annotate_match_data(
            response.data['results'], page_objects, request
        )
        return response

class JobDetailView(generics.RetrieveAPIView):
    serializer_class = JobSerializer
    permission_classes = [AllowAny]
    queryset = Job.objects.filter(is_active=True).select_related('company', 'employer')

def _build_jobs_response(query, work_mode, request, status, source=None):
    jobs_qs = _get_jobs_for_query(query, work_mode)
    paginator = JobPagination()
    page = paginator.paginate_queryset(jobs_qs, request)
    serializer = JobSerializer(page, many=True, context={'request': request})
    data = annotate_match_data(serialized_data=serializer.data, job_objects=page, request=request)

    response = {
        'status': status,
        'count': paginator.page.paginator.count,
        'next': paginator.get_next_link(),
        'previous': paginator.get_previous_link(),
        'results': data,
    }
    if source:
        response['source'] = source
    return Response(response)

def _resolve_search_terms(query: str, mode: str):
    if query.lower() in QUERY_MAP:
        return QUERY_MAP[query.lower()]

    if mode == "ai":
        try:
            return expand_search_query(role=query, skills=[])
        except Exception:
            pass

    return [query]

def _get_jobs_for_query(query, work_mode=''):
    search_terms = QUERY_MAP.get(query.lower(), [query])

    title_filter = Q()
    for term in search_terms:
        title_filter |= Q(title__icontains=term)

    jobs_qs = Job.objects.filter(is_active = True).filter(title_filter).select_related('company', 'source', 'employer')
    if not jobs_qs.exists():
        broad_filter = Q()
        for term in search_terms:
            broad_filter |= Q(tags__icontains=term) | Q(description__icontains=term)
        jobs_qs = Job.objects.filter(is_active=True).filter(broad_filter).select_related('company', 'source', 'employer')

    if work_mode:
        jobs_qs = jobs_qs.filter(work_mode=work_mode)

    return jobs_qs


@api_view(['GET'])
@permission_classes([AllowAny])
def search_jobs(request):
    query = request.query_params.get('q', '').strip().lower()
    if not query:
        return Response({'error': 'Query parameter "q" is required.'}, status=400)

    mode = request.query_params.get('mode', 'clasic')
    work_mode = request.query_params.get('work_mode', '')
    cache_entry = SearchQueryCache.objects.filter(query_text=query).first()

    if cache_entry and cache_entry.status == 'completed' and cache_entry.is_fresh():
        return _build_jobs_response(query=query, work_mode=work_mode, request=request, status='completed', source='cache')

    if cache_entry and cache_entry.status == 'pending':
        from django.utils import timezone
        from datetime import timedelta
        stuck = (timezone.now() - cache_entry.updated_at) > timedelta(minutes=5)
        if not stuck:
            return Response({'status': 'pending', 'message': 'Scraping in progress.'})

    search_terms = _resolve_search_terms(query, mode)

    SearchQueryCache.objects.update_or_create(
        query_text=query,
        defaults={'status': 'pending'}
    )
    try:
        task = scrape_all_sources_parallel_task.apply_async(args=[search_terms], retry=False, ignore_result=True)
    except Exception as exc:  # broker errors differ by transport; the search must still answer
        logger.warning('Could not queue the scraper for %r: %s', query, exc)
        SearchQueryCache.objects.filter(query_text=query).update(status='failed')
        return _build_jobs_response(query=query, work_mode=work_mode, request=request,
                                    status='completed', source='database')

    return Response({
        'status': 'pending',
        'task_id': str(task.id),
        'mode': mode,
        'message': f'Scraping started for "{query}".',
    }, status=202)


@api_view(['GET'])
@permission_classes([AllowAny])
def search_status(request):
    query = request.query_params.get('q', '').strip().lower()
    if not query:
        return Response({'error': 'Missing "q" parameter.'}, status=400)

    cache_entry = SearchQueryCache.objects.filter(query_text=query).first()
    if not cache_entry:
        return Response({'status': 'not_found'}, status=404)

    if cache_entry.status == 'completed':
        work_mode = request.query_params.get('work_mode', '')
        return _build_jobs_response(query=query, work_mode=work_mode, request=request, status="completed")

    return Response({
        'status': cache_entry.status,
        'updated_at': cache_entry.updated_at,
    })