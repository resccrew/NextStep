from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from users.models import ProfilePost, SavedVacancy, SearchPreference, User, UserProfile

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
    bio = serializers.CharField(max_length=600, required=False, allow_blank=True, default='')

    class Meta:
        model = UserProfile
        fields = ['role', 'experience', 'skills', 'formats', 'salary', 'bio']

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


def resolve_avatar_url(user, request=None):
    profile = getattr(user, 'profile', None)
    if not profile or not profile.avatar:
        return None
    try:
        url = profile.avatar.url
    except ValueError:
        return None
    return request.build_absolute_uri(url) if request is not None else url


def resolve_cover_url(user, request=None):
    profile = getattr(user, 'profile', None)
    if not profile or not profile.cover:
        return None
    try:
        url = profile.cover.url
    except ValueError:
        return None
    return request.build_absolute_uri(url) if request is not None else url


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


def build_user_payload(user, request=None):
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
        'avatar_url': resolve_avatar_url(user, request),
        'cover_url': resolve_cover_url(user, request),
        'bio': profile.bio if profile else '',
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
        data['user'] = build_user_payload(self.user, self.context.get('request'))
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


MAX_AVATAR_BYTES = 3 * 1024 * 1024  # 3 MB
ALLOWED_AVATAR_EXTENSIONS = {'.png', '.jpg', '.jpeg', '.webp'}


def _is_valid_image_header(head):
    if head.startswith(b'\x89PNG\r\n\x1a\n'):
        return True
    if head.startswith(b'\xff\xd8\xff'):
        return True
    if len(head) >= 12 and head[:4] == b'RIFF' and head[8:12] == b'WEBP':
        return True
    return False


class AvatarUploadSerializer(serializers.Serializer):
    avatar = serializers.FileField()

    def validate_avatar(self, file):
        return _validate_image_file(file, MAX_AVATAR_BYTES, '3 MB')


MAX_COVER_BYTES = 5 * 1024 * 1024  # 5 MB


def _validate_image_file(file, max_bytes, max_label):
    if file.size > max_bytes:
        raise serializers.ValidationError(f'Plik jest za duży (maksymalnie {max_label}).')
    import os
    ext = os.path.splitext(file.name or '')[1].lower()
    if ext not in ALLOWED_AVATAR_EXTENSIONS:
        raise serializers.ValidationError('Obsługiwane formaty: PNG, JPG, WEBP.')
    pos = file.tell() if hasattr(file, 'tell') else 0
    head = file.read(16)
    if hasattr(file, 'seek'):
        file.seek(pos)
    if not _is_valid_image_header(head):
        raise serializers.ValidationError('Nieprawidłowy plik graficzny.')
    return file


class CoverUploadSerializer(serializers.Serializer):
    cover = serializers.FileField()

    def validate_cover(self, file):
        return _validate_image_file(file, MAX_COVER_BYTES, '5 MB')


class ProfilePostSerializer(serializers.ModelSerializer):
    author_id = serializers.IntegerField(source='author.id', read_only=True)
    author_name = serializers.SerializerMethodField()
    author_avatar_url = serializers.SerializerMethodField()
    author_role = serializers.SerializerMethodField()
    is_owner = serializers.SerializerMethodField()

    class Meta:
        model = ProfilePost
        fields = [
            'id', 'author_id', 'author_name', 'author_avatar_url',
            'author_role', 'content', 'created_at', 'updated_at', 'is_owner',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate_content(self, value):
        cleaned = (value or '').strip()
        if not cleaned:
            raise serializers.ValidationError('Treść posta nie może być pusta.')
        if len(cleaned) > 1000:
            raise serializers.ValidationError('Post może mieć maksymalnie 1000 znaków.')
        return cleaned

    def get_author_name(self, obj):
        return display_name(obj.author)

    def get_author_avatar_url(self, obj):
        return resolve_avatar_url(obj.author, self.context.get('request'))

    def get_author_role(self, obj):
        profile = getattr(obj.author, 'profile', None)
        return (profile.role or '') if profile else ''

    def get_is_owner(self, obj):
        req = self.context.get('request')
        return bool(req and req.user.is_authenticated and req.user.id == obj.author_id)