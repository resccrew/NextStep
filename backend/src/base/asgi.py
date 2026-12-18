"""
ASGI config: HTTP goes to Django, WebSockets (chat push, see chat.routing) through an origin
check and JWT auth by ``?token=``. With 'daphne' in INSTALLED_APPS, `runserver` serves this.
"""

import os

from django.core.asgi import get_asgi_application

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'base.settings')

django_asgi_app = get_asgi_application()  # before importing anything that touches models

from channels.routing import ProtocolTypeRouter, URLRouter  # noqa: E402
from channels.security.websocket import OriginValidator  # noqa: E402
from django.conf import settings  # noqa: E402

from chat.routing import websocket_urlpatterns  # noqa: E402
from chat.ws_auth import JWTQueryAuthMiddleware  # noqa: E402


application = ProtocolTypeRouter({
    'http': django_asgi_app,
    'websocket': OriginValidator(
        JWTQueryAuthMiddleware(URLRouter(websocket_urlpatterns)),
        # the frontend origins, as for CORS (scheme + host + port): other sites can't open a socket
        settings.CORS_ALLOWED_ORIGINS,
    ),
})
