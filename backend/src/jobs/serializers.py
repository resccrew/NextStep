from rest_framework import serializers

from .services.tag_matcher import fallback_tag_match
from .models import Job, Company, SearchQueryCache

class CompanySerializer(serializers.ModelSerializer):
    class Meta:
        model = Company
        fields = ['id', 'name', 'logo_letter', 'logo_url']

class JobSerializer(serializers.ModelSerializer):
    company = CompanySerializer(read_only=True)
    source_name = serializers.CharField(source='source.name', read_only=True)
    employer_on_skillproof = serializers.SerializerMethodField()
    can_apply_direct = serializers.SerializerMethodField()
    applied = serializers.SerializerMethodField()

    class Meta:
        model = Job
        fields = [
            'id', 'title', 'company', 'location', 'salary',
            'employment_type', 'work_mode', 'experience_level', 'tags', 'description',
            'original_url', 'is_active', 'scraped_at', 'source_name',
            'required_skills', 'nice_skills', 'salary_min', 'salary_max', 'salary_currency',
            'employer_on_skillproof', 'published_at', 'posted_by', 'can_apply_direct', 'applied',
        ]

    def get_employer_on_skillproof(self, obj) -> bool:
        if obj.employer_id is None:
            return False
        return obj.employer.status == 'verified'

    def get_can_apply_direct(self, obj) -> bool:
        from recruiting.services.jobs import can_apply_direct, confirmed_claim_job_ids
        if '_confirmed_job_ids' not in self.context:
            self.context['_confirmed_job_ids'] = set(confirmed_claim_job_ids().values_list('job_id', flat=True))
        return can_apply_direct(obj, self.context['_confirmed_job_ids'])

    def get_applied(self, obj) -> bool:
        """Whether the current user applied via NextStep; ids loaded once per response."""
        if '_applied_job_ids' not in self.context:
            request = self.context.get('request')
            user = getattr(request, 'user', None)
            ids = set()
            if user is not None and user.is_authenticated:
                from recruiting.models import Application
                ids = set(Application.objects.filter(candidate=user).values_list('job_id', flat=True))
            self.context['_applied_job_ids'] = ids
        return obj.id in self.context['_applied_job_ids']

    def to_representation(self, instance):
        data = super().to_representation(instance)
        
        request = self.context.get('request')
        
        profile = {}
        if request and hasattr(request, 'user') and request.user.is_authenticated:
            user_profile = getattr(request.user, 'profile', None)
            profile = {
                'skills': getattr(user_profile, 'skills', []),
                'work_format': getattr(user_profile, 'work_format', ''),
                'level': getattr(user_profile, 'level', '')
            }

        match_info = fallback_tag_match(profile, data)
        
        data.update({
            "match_percent": match_info["match_percent"],
            "matched_skills": match_info["matched_skills"],
            "missing_skills": match_info["missing_skills"],
            "reasoning": match_info["reasoning"],
        })
        
        return data

class SearchQueryCacheSerializer(serializers.ModelSerializer):
    class Meta:
        model = SearchQueryCache
        fields = ['query_text', 'status', 'updated_at']