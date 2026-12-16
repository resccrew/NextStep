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
