from rest_framework import serializers

from recruiting.services.email_domains import email_domain, is_public_domain
from users.models import User


class RecruiterRegisterSerializer(serializers.Serializer):
    email = serializers.EmailField(error_messages={'invalid': 'Podaj poprawny adres e-mail.'})
    password = serializers.CharField(
        write_only=True, min_length=8, error_messages={'min_length': 'Hasło musi mieć co najmniej 8 znaków.'})
    name = serializers.CharField(max_length=150)
    company_name = serializers.CharField(max_length=255, required=False, allow_blank=True)

    def validate_email(self, value):
        value = value.strip().lower()
        if User.objects.filter(email__iexact=value).exists():
            raise serializers.ValidationError('Konto z tym adresem e-mail już istnieje.')
        return value

    def validate(self, attrs):
        domain = email_domain(attrs['email'])
        attrs['corporate'] = bool(domain) and not is_public_domain(domain)
        attrs['domain'] = domain
        company = attrs.get('company_name', '').strip()
        if attrs['corporate'] and not company:
            raise serializers.ValidationError({'company_name': ['Podaj nazwę firmy.']})
        attrs['company_name'] = company if attrs['corporate'] else ''
        return attrs


class VerifyEmailSerializer(serializers.Serializer):
    code = serializers.RegexField(r'^\d{6}$', error_messages={'invalid': 'Kod składa się z 6 cyfr.'})


LEVELS = ['junior', 'middle', 'senior', 'lead']
WORK_MODES = ['remote', 'hybrid', 'office']


class OwnJobSerializer(serializers.Serializer):
    """Create / edit a job published on the platform. Messages follow validateJob in mocks.js."""
    title = serializers.CharField(max_length=255, trim_whitespace=True)
    description = serializers.CharField(max_length=20000, trim_whitespace=True)
    tags = serializers.ListField(child=serializers.CharField(max_length=60), max_length=30, allow_empty=True)
    experience_level = serializers.CharField()
    work_mode = serializers.CharField()
    location = serializers.CharField(max_length=255, required=False, allow_blank=True, default='')
    salary_min = serializers.IntegerField(min_value=0, max_value=10_000_000, required=False, allow_null=True)
    salary_max = serializers.IntegerField(min_value=0, max_value=10_000_000, required=False, allow_null=True)
    status = serializers.ChoiceField(choices=['active', 'closed'], required=False, default='active',
                                     error_messages={'invalid_choice': 'Nieprawidłowy status.'})

    def validate_title(self, value):
        if len(value) < 5:
            raise serializers.ValidationError('Tytuł musi mieć co najmniej 5 znaków.')
        return value

    def validate_description(self, value):
        if len(value) < 50:
            raise serializers.ValidationError('Opis musi mieć co najmniej 50 znaków.')
        return value

    def validate_tags(self, value):
        value = [t.strip() for t in value if t and t.strip()]
        if not value:
            raise serializers.ValidationError('Dodaj co najmniej jedną umiejętność.')
        return value

    def validate_experience_level(self, value):
        if value not in LEVELS:
            raise serializers.ValidationError('Wybierz poziom.')
        return value

    def validate_work_mode(self, value):
        if value not in WORK_MODES:
            raise serializers.ValidationError('Wybierz format pracy.')
        return value

    def validate(self, attrs):
        instance = self.instance
        low = attrs.get('salary_min', getattr(instance, 'salary_min', None))
        high = attrs.get('salary_max', getattr(instance, 'salary_max', None))
        if low and high and low > high:
            raise serializers.ValidationError({'salary_max': ['Kwota „do” nie może być mniejsza niż „od”.']})
        return attrs

    def save_to(self, job):
        """Apply validated data to ``job`` (new or existing) and save it."""
        from recruiting.services.jobs import salary_text
        data = self.validated_data
        for field in ('title', 'description', 'experience_level', 'work_mode'):
            if field in data:
                setattr(job, field, data[field])
        if 'tags' in data:
            job.tags = data['tags']
            job.required_skills = data['tags']
        if 'location' in data or job.pk is None:
            location = data.get('location', job.location or '').strip()
            job.location = location or ('Zdalnie' if job.work_mode == 'remote' else '')
        for field in ('salary_min', 'salary_max'):
            if field in data:
                setattr(job, field, data[field] or None)
        job.salary_currency = 'PLN' if (job.salary_min or job.salary_max) else ''
        job.salary = salary_text(job.salary_min, job.salary_max)
        if 'status' in data:
            job.is_active = data['status'] == 'active'
        job.save()
        return job


class ApplicationCreateSerializer(serializers.Serializer):
    job = serializers.IntegerField(min_value=1)


class TalentSearchSerializer(serializers.Serializer):
    query = serializers.CharField(max_length=1000, required=False, allow_blank=True, default='')
    parsed = serializers.DictField(required=False, allow_null=True)

    def validate(self, attrs):
        if not attrs.get('query', '').strip() and not attrs.get('parsed'):
            raise serializers.ValidationError({'query': ['Opisz, kogo szukasz.']})
        return attrs


class OfferGenerateSerializer(serializers.Serializer):
    candidate_id = serializers.IntegerField(required=False, allow_null=True)
    job_id = serializers.IntegerField(required=False, allow_null=True)
    talent_search_id = serializers.IntegerField(required=False, allow_null=True)
    variant = serializers.IntegerField(required=False, default=1, min_value=1, max_value=1000)


class OfferCreateSerializer(serializers.Serializer):
    candidate_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), allow_empty=False, max_length=50,
        error_messages={'empty': 'Wybierz co najmniej jednego kandydata.',
                        'max_length': 'Możesz wysłać ofertę do maksymalnie 50 kandydatów naraz.'})
    title = serializers.CharField(max_length=200, required=False, allow_blank=True, default='Propozycja współpracy')
    terms = serializers.CharField(max_length=300, required=False, allow_blank=True, default='')
    text = serializers.CharField(max_length=4000)
    job_id = serializers.IntegerField(required=False, allow_null=True)
    talent_search_id = serializers.IntegerField(required=False, allow_null=True)

    def validate_text(self, value):
        if len(value.strip()) < 10:
            raise serializers.ValidationError('Wpisz treść oferty.')
        return value.strip()

    def validate_candidate_ids(self, value):
        return list(dict.fromkeys(value))  # drop duplicates, keep order


class OfferStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=['viewed', 'accepted', 'declined'],
                                     error_messages={'invalid_choice': 'Nieprawidłowy status.'})
