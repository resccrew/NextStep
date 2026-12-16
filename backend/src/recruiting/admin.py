from django.contrib import admin

from .models import Application, JobClaim, Offer, RecruiterProfile, TalentSearch


@admin.register(RecruiterProfile)
class RecruiterProfileAdmin(admin.ModelAdmin):
    list_display = ('user', 'kind', 'company_name', 'email_domain', 'email_verified', 'company_approved',
                    'company_scrape_status')
    list_filter = ('kind', 'company_approved', 'email_verified', 'company_scrape_status')
    search_fields = ('user__email', 'company_name', 'email_domain')
    actions = ['approve_company', 'revoke_company']

    @admin.action(description='Approve company (name matches the verified e-mail domain)')
    def approve_company(self, request, queryset):
        updated = queryset.filter(kind='company', email_verified=True).update(company_approved=True)
        self.message_user(request, f'Approved: {updated}. Only company recruiters with a verified e-mail qualify.')

    @admin.action(description='Revoke company approval')
    def revoke_company(self, request, queryset):
        self.message_user(request, f'Revoked: {queryset.update(company_approved=False)}.')


@admin.register(JobClaim)
class JobClaimAdmin(admin.ModelAdmin):
    list_display = ('recruiter', 'job', 'status', 'is_new', 'created_at')
    list_filter = ('status', 'is_new')
    search_fields = ('recruiter__email', 'job__title', 'job__company__name')
    raw_id_fields = ('recruiter', 'job')


@admin.register(Application)
class ApplicationAdmin(admin.ModelAdmin):
    list_display = ('candidate', 'job', 'status', 'created_at')
    list_filter = ('status',)
    raw_id_fields = ('candidate', 'job')


@admin.register(TalentSearch)
class TalentSearchAdmin(admin.ModelAdmin):
    list_display = ('recruiter', 'query_text', 'created_at')
    raw_id_fields = ('recruiter',)


@admin.register(Offer)
class OfferAdmin(admin.ModelAdmin):
    list_display = ('id', 'recruiter', 'candidate', 'job', 'status', 'created_at')
    list_filter = ('status',)
    raw_id_fields = ('recruiter', 'candidate', 'job', 'talent_search', 'conversation')
