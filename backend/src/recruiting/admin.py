from django.contrib import admin

from .models import RecruiterProfile


@admin.register(RecruiterProfile)
class RecruiterProfileAdmin(admin.ModelAdmin):
    list_display = ('user', 'kind', 'company_name', 'email_domain', 'email_verified', 'company_scrape_status')
    list_filter = ('kind', 'email_verified', 'company_scrape_status')
    search_fields = ('user__email', 'company_name', 'email_domain')
