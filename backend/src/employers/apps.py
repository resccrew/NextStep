from django.apps import AppConfig


class EmployersConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'employers'

    def ready(self):
        from employers import signals  # noqa: F401
