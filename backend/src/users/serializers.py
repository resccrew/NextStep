from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from users.models import SavedVacancy, SearchPreference, User, UserProfile

# Recruiters register only through /api/recruiting/register/ (domain check + e-mail code).
PUBLIC_ACCOUNT_TYPES = [(k, v) for k, v in User.ACCOUNT_TYPES if k != 'recruiter']


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)
    account_type = serializers.ChoiceField(choices=PUBLIC_ACCOUNT_TYPES, required=False, default='candidate')
    name = serializers.CharField(max_length=150, required=False, allow_blank=True, write_only=True)

    class Meta:
        model = User
        fields = ('username', 'email', 'password', 'account_type', 'name')

    def create(self, validated_data):
        user = User.objects.create_user(
            username=validated_data['username'],
            email=validated_data['email'],
            password=validated_data['password'],
            account_type=validated_data['account_type'],
            first_name=validated_data.get('name', '').strip(),
        )
        return user
    
class ChangePasswordSerializer(serializers.Serializer):
    old_password = serializers.CharField(required=True)
    new_password = serializers.CharField(required=True, min_length=8)

class SavedVacancySerializer(serializers.ModelSerializer):
    class Meta:
        model = SavedVacancy
        fields = ['id', 'job', 'title', 'created_at']
        read_only_fields = ['id', 'created_at']

MAX_LIST_ITEMS = 50
MAX_ITEM_LENGTH = 60
MAX_ROLE_LENGTH = 100


def _validate_string_list(value, field_name):
    if not isinstance(value, list):
        raise serializers.ValidationError(f'{field_name} must be a list.')
    if len(value) > MAX_LIST_ITEMS:
        raise serializers.ValidationError(f'At most {MAX_LIST_ITEMS} items allowed.')
    for item in value:
        if not isinstance(item, str):
            raise serializers.ValidationError('Every item must be a string.')
        if len(item) > MAX_ITEM_LENGTH:
            raise serializers.ValidationError(f'Items may be at most {MAX_ITEM_LENGTH} characters long.')
    return value


class OnboardingSerializer(serializers.ModelSerializer):
    role = serializers.CharField(max_length=MAX_ROLE_LENGTH, required=False, allow_blank=True, allow_null=True)

    class Meta:
        model = UserProfile
        fields = ['role', 'experience', 'skills', 'formats', 'salary']

    def validate_skills(self, value):
        return _validate_string_list(value, 'skills')

    def validate_formats(self, value):
        return _validate_string_list(value, 'formats')

class SearchPreferenceSerializer(serializers.ModelSerializer):
    class Meta:
        model = SearchPreference
        fields = ['query', 'active_tags', 'format', 'min_match', 'updated_at']
        read_only_fields = ['updated_at']


def display_name(user):
    return f"{user.first_name} {user.last_name}".strip() or user.username


def recruiter_payload(user):
    from recruiting.services.company_search import effective_status
    profile = getattr(user, 'recruiter_profile', None)
    if profile is None:
        return None
    return {
        'kind': profile.kind,
        'company_name': profile.company_name,
        'email_domain': profile.email_domain,
        'email_verified': profile.email_verified,
        'company_approved': profile.company_approved,
        'company_scrape_status': effective_status(profile),
        'has_vacancies': profile.has_vacancies(),
    }


def build_user_payload(user):
    """Full, always-fresh user snapshot: login and /me/ return this same shape so the
    frontend never has to fall back to a stale localStorage copy for theme/search/saves."""
    profile = getattr(user, 'profile', None)
    saved_vacancies = SavedVacancySerializer(user.saved_vacancies.all(), many=True).data
    search_pref = getattr(user, 'search_preference', None)

    return {
        'id': user.id,
        'username': user.username,
        'email': user.email,
        'name': display_name(user),
        'onboarding_done': user.onboarding_done,
        'account_type': user.account_type,
        'visible_to_employers': profile.visible_to_employers if profile else False,
        'open_to_offers': profile.open_to_offers if profile else False,
        'role': profile.role if profile else None,
        'experience': profile.experience if profile else None,
        'skills': profile.skills if profile else [],
        'formats': profile.formats if profile else [],
        'salary': profile.salary if profile else None,
        'theme': profile.theme if profile else 'light',
        'saved_vacancies': saved_vacancies,
        'search_preference': SearchPreferenceSerializer(search_pref).data if search_pref else None,
        'recruiter': recruiter_payload(user) if user.account_type == 'recruiter' else None,
    }


class CustomTokenObtainPairSerializer(TokenObtainPairSerializer):
    default_error_messages = {
        'no_active_account': 'Nieprawidłowy e-mail lub hasło.',
    }

    def validate(self, attrs):
        data = super().validate(attrs)
        data['user'] = build_user_payload(self.user)
        return data

class CVSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserProfile
        fields = ['cv_text']

class SettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserProfile
        fields = ['theme', 'visible_to_employers', 'open_to_offers']


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField(error_messages={'invalid': 'Podaj poprawny adres e-mail.'})


class PasswordResetConfirmSerializer(serializers.Serializer):
    email = serializers.EmailField(error_messages={'invalid': 'Podaj poprawny adres e-mail.'})
    code = serializers.CharField(max_length=6)
    new_password = serializers.CharField(
        min_length=8, error_messages={'min_length': 'Hasło musi mieć co najmniej 8 znaków.'})