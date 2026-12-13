from django.core.exceptions import ImproperlyConfigured

from .base import *

# claude 수정 (2026-10-27): 고정 후결자는 모든 의뢰서(MAP 삭제·ADI CD 변경 제외)에 반드시 들어가야 한다 —
# 비어 있으면 후결 단계가 조용히 사라지므로(B-04) 기동하지 않는다.
if not POST_APPROVER_LOGINID.strip():
    raise ImproperlyConfigured(
        'POST_APPROVER_LOGINID(고정 후결자 loginid)가 비어 있습니다. .env 에 반드시 설정해야 합니다.'
    )

# claude 수정 (2026-12-13): DJANGO_SECRET_KEY 가 비었거나 저장소에 공개된 값(base.py 기본값·.env 예시값)이면 기동하지 않는다 —
# 공개된 키로는 서명값(포피바라 작업 id, OIDC state 등)을 누구나 위조할 수 있다(포피바라 취약점 분석 발견 ④).
PUBLIC_SECRET_KEYS = (
    INSECURE_DEFAULT_SECRET_KEY,
    'your-very-secret-key-change-me-in-production',  # .env.example 예시값
    'your-very-secret-key-change-me',                # .env.dev.example 예시값
)
if not SECRET_KEY.strip() or SECRET_KEY.strip() in PUBLIC_SECRET_KEYS:
    raise ImproperlyConfigured(
        'DJANGO_SECRET_KEY 가 비어 있거나 저장소에 공개된 예시·기본값입니다. .env 에 추측할 수 없는 값을 반드시 설정해야 합니다.'
    )

SECURE_SSL_REDIRECT = True
# claude 수정 (2026-12-07): B-79 — 컨테이너 안 Docker healthcheck(http://localhost:8000/api/health/)가 301 을 받아 DB 상태와 무관하게 healthy 로 보이던 문제.
# health 만 HTTPS 리다이렉트에서 뺀다. 외부·nginx 경유 요청은 health_check 뷰가 계속 403 으로 막는다(루프백 + X-Forwarded-For 없음만 허용).
SECURE_REDIRECT_EXEMPT = [r'^api/health/$']
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_HSTS_SECONDS = 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True

# claude 수정 (2026-10-23): /media/ 파일 전송을 nginx internal 경로에 맡긴다 (api.views.serve_media 가 인증 후 X-Accel-Redirect, B-34)
# nginx/nginx.conf 의 `location /protected-media/ { internal; ... }` 와 값이 같아야 한다.
MEDIA_X_ACCEL_PREFIX = '/protected-media/'
