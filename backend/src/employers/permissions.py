from rest_framework.permissions import BasePermission


class IsVerifiedEmployer(BasePermission):
    message = 'Konto pracodawcy nie zostało zweryfikowane.'

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        profile = getattr(user, 'employer_profile', None)
        return profile is not None and profile.status == 'verified'
