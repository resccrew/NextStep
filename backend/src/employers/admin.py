from django.contrib import admin
from django.utils import timezone

from .models import CandidateMatch, EmployerProfile, Invitation


@admin.register(EmployerProfile)
class EmployerProfileAdmin(admin.ModelAdmin):
    list_display = ('user', 'user_email', 'email_domain', 'company', 'company_domain', 'status',
                    'created_at', 'verified_at')
    list_filter = ('status',)
    actions = ['verify', 'reject']

    @admin.display(description='User email')
    def user_email(self, obj):
        return obj.user.email

    @admin.display(description='Email domain')
    def email_domain(self, obj):
        return obj.user.email.rsplit('@', 1)[-1]

    @admin.display(description='Company domain')
    def company_domain(self, obj):
        return obj.company.domain

    @admin.action(description='Verify selected employers')
    def verify(self, request, queryset):
        for profile in queryset:
            profile.status = 'verified'
            profile.verified_at = timezone.now()
            profile.save()

    @admin.action(description='Reject selected employers (also unlinks their jobs)')
    def reject(self, request, queryset):
        for profile in queryset:
            profile.status = 'rejected'
            profile.verified_at = None
            profile.save()


@admin.register(CandidateMatch)
class CandidateMatchAdmin(admin.ModelAdmin):
    list_display = ('id', 'job', 'score', 'ai_adjustment', 'computed_at')


@admin.register(Invitation)
class InvitationAdmin(admin.ModelAdmin):
    list_display = ('id', 'job', 'kind', 'status', 'created_at')
    list_filter = ('kind', 'status')
