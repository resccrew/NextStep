from rest_framework import serializers

from employers.models import EmployerProfile, Invitation
from jobs.models import Job

AI_DISCLAIMER = 'AI tylko rekomenduje — decyzję podejmuje człowiek.'


class EmployerProfileSerializer(serializers.ModelSerializer):
    company_name = serializers.CharField(write_only=True, max_length=255)
    company = serializers.CharField(source='company.name', read_only=True)

    class Meta:
        model = EmployerProfile
        fields = ['id', 'company', 'company_name', 'status', 'created_at', 'verified_at']
        read_only_fields = ['id', 'status', 'created_at', 'verified_at']


class EmployerJobSerializer(serializers.ModelSerializer):
    linked = serializers.SerializerMethodField()

    class Meta:
        model = Job
        fields = [
            'id', 'title', 'location', 'salary', 'work_mode', 'experience_level', 'tags',
            'required_skills', 'nice_skills', 'salary_min', 'salary_max', 'salary_currency',
            'is_active', 'linked',
        ]

    def get_linked(self, obj) -> bool:
        return obj.employer_id is not None and obj.employer_id == self.context['employer'].pk


class InviteInputSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=[k for k, _ in Invitation.KIND_CHOICES])
    message = serializers.CharField(required=False, allow_blank=True, max_length=1000, default='')


class InvitationResponseSerializer(serializers.Serializer):
    accept = serializers.BooleanField()


class CandidateInvitationSerializer(serializers.ModelSerializer):
    """What a candidate sees: the offer itself, never other candidates' data."""

    company = serializers.CharField(source='job.company.name', read_only=True)
    job_id = serializers.IntegerField(source='job.id', read_only=True)
    job_title = serializers.CharField(source='job.title', read_only=True)

    class Meta:
        model = Invitation
        fields = ['id', 'company', 'job_id', 'job_title', 'kind', 'message', 'status',
                  'created_at', 'responded_at']
