from rest_framework.permissions import BasePermission


def _account_type(request):
    user = request.user
    return user.account_type if user and user.is_authenticated else None


class IsCandidate(BasePermission):
    message = 'Ta funkcja jest dostępna tylko dla kandydatów.'

    def has_permission(self, request, view):
        return _account_type(request) == 'candidate'


class IsRecruiter(BasePermission):
    message = 'Ta funkcja jest dostępna tylko dla rekruterów.'

    def has_permission(self, request, view):
        return _account_type(request) == 'recruiter'


class IsCompanyRecruiter(BasePermission):
    """Company recruiter whose corporate e-mail is confirmed."""
    message = 'Najpierw potwierdź firmowy adres e-mail.'

    def has_permission(self, request, view):
        if _account_type(request) != 'recruiter':
            return False
        profile = getattr(request.user, 'recruiter_profile', None)
        return profile is not None and profile.kind == 'company' and profile.email_verified
