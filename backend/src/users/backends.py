from django.contrib.auth import get_user_model
from django.contrib.auth.backends import ModelBackend

User = get_user_model()


def _find_user(identifier):
    """Exact e-mail, then case-insensitive e-mail (only if unambiguous), then username."""
    if not identifier:
        return None
    user = User.objects.filter(email=identifier).first()
    if user is None:
        matches = list(User.objects.filter(email__iexact=identifier.strip())[:2])
        user = matches[0] if len(matches) == 1 else None
    if user is None:
        user = User.objects.filter(username=identifier).first()
    return user


class EmailOrUsernameModelBackend(ModelBackend):
    def authenticate(self, request, username=None, password=None, **kwargs):
        # SimpleJWT's login serializer passes the identifier as USERNAME_FIELD ('email').
        user = _find_user(username or kwargs.get(User.USERNAME_FIELD))
        if user is not None and user.check_password(password) and self.user_can_authenticate(user):
            return user
        return None
