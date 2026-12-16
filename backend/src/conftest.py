import pytest


@pytest.fixture(autouse=True)
def fast_password_hasher(settings):
    settings.PASSWORD_HASHERS = ['django.contrib.auth.hashers.MD5PasswordHasher']


@pytest.fixture(autouse=True)
def clear_throttle_cache():
    """DRF throttles count requests in the default cache; tests must not share counts."""
    from django.core.cache import cache
    cache.clear()
    yield
    cache.clear()
