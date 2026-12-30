import os
from datetime import timedelta
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

# settings/base.py 기준: config/settings/base.py → parent×3 = backend/
BASE_DIR = Path(__file__).resolve().parent.parent.parent

# claude 수정 (2026-12-13): 기본값을 상수로 분리 — production.py 가 이 값(저장소에 공개됨)으로 기동하지 못하게 막는다
INSECURE_DEFAULT_SECRET_KEY = 'django-insecure-change-me-in-production'
SECRET_KEY = os.environ.get('DJANGO_SECRET_KEY', INSECURE_DEFAULT_SECRET_KEY)

DEBUG = os.environ.get('DEBUG', 'False') == 'True'

ALLOWED_HOSTS = os.environ.get('ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',')

INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'rest_framework',
    'rest_framework_simplejwt',
    'corsheaders',
    'django_filters',
    'django_apscheduler',
    'mozilla_django_oidc',
    'api.apps.ApiConfig',
]

MIDDLEWARE = [
    'django.middleware.security.SecurityMiddleware',
    'corsheaders.middleware.CorsMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
]

ROOT_URLCONF = 'config.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'config.wsgi.application'

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.mysql',
        'NAME': os.environ.get('MYSQL_DB', 'requestdb'),
        'USER': os.environ.get('MYSQL_USER', 'requestuser'),
        'PASSWORD': os.environ.get('MYSQL_PASSWORD', 'requestpass'),
        'HOST': os.environ.get('MYSQL_HOST', 'db'),
        'PORT': os.environ.get('MYSQL_PORT', '3306'),
        'OPTIONS': {
            'charset': 'utf8mb4',
            'init_command': "SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci",
        },
    }
}

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator'},
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator'},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

LANGUAGE_CODE = 'ko-kr'
TIME_ZONE = 'Asia/Seoul'
USE_I18N = True
USE_TZ = True

STATIC_URL = '/static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
STATICFILES_DIRS = [BASE_DIR / 'static']

MEDIA_URL = '/media/'
MEDIA_ROOT = BASE_DIR / 'media'

# 업로드 용량 제한 (가이드 동영상 50MB 허용, 폼 데이터 여유분 포함)
DATA_UPLOAD_MAX_MEMORY_SIZE = 55 * 1024 * 1024  # 55MB

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

AUTH_USER_MODEL = 'api.UserProfile'

# claude 수정 (2026-10-23): 기본 권한을 비로그인 읽기 허용 → 로그인 필수로(권한 지정을 빠뜨린 API·라우터 루트의 API 목록 비공개),
# Bearer(simplejwt) 인증은 아래 AUTH_MODE 판정 뒤 dev 에서만 추가한다
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'api.authentication.CookieJWTAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
    ],
    'DEFAULT_FILTER_BACKENDS': [
        'django_filters.rest_framework.DjangoFilterBackend',
        'rest_framework.filters.SearchFilter',
        'rest_framework.filters.OrderingFilter',
    ],
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.PageNumberPagination',
    'PAGE_SIZE': 20,
}

CORS_ALLOWED_ORIGINS = os.environ.get(
    'CORS_ALLOWED_ORIGINS',
    'https://localhost:10010,https://127.0.0.1:10010,https://localhost:3000,https://127.0.0.1:3000,https://cc.company.net:10010'
).split(',')

CORS_ALLOW_CREDENTIALS = True

EMAIL_BACKEND = 'django.core.mail.backends.smtp.EmailBackend'
EMAIL_HOST = os.environ.get('EMAIL_HOST', 'smtp.gmail.com')
EMAIL_PORT = int(os.environ.get('EMAIL_PORT', '587'))
EMAIL_USE_TLS = os.environ.get('EMAIL_USE_TLS', 'True') == 'True'
EMAIL_HOST_USER = os.environ.get('EMAIL_HOST_USER', '')
EMAIL_HOST_PASSWORD = os.environ.get('EMAIL_HOST_PASSWORD', '')
DEFAULT_FROM_EMAIL = os.environ.get('DEFAULT_FROM_EMAIL', 'noreply@project.com')

EXTERNAL_DB_HOST = os.environ.get('EXTERNAL_DB_HOST', '')
EXTERNAL_DB_PORT = os.environ.get('EXTERNAL_DB_PORT', '3306')
EXTERNAL_DB_USER = os.environ.get('EXTERNAL_DB_USER', '')
EXTERNAL_DB_PASSWORD = os.environ.get('EXTERNAL_DB_PASSWORD', '')

APPROVAL_EMAIL_LIST = os.environ.get('APPROVAL_EMAIL_LIST', '').split(',')

# 고정 후결자(RFG 팀) loginid — 모든 의뢰서에 항상 후결자로 포함된다.
# C가문(only_prodc=YES) 문서는 이 고정 후결자에 더해 상신 시 지정한 PL(들)이 추가된다.
POST_APPROVER_LOGINID = os.environ.get('POST_APPROVER_LOGINID', '')

# claude 수정 (2026-11-04): 중복 상신 차단 on/off — 반려 문서를 두고 새 요청서로 다시 상신해 문서가 쌓이는 것을 막는다.
# 기본은 켜짐. 'False' 일 때만 끈다 — 개발환경에서 결재 케이스 러너(scripts/approval_cases)를 돌릴 때만 끈다
# (러너는 같은 마스터 데이터 조합으로 여러 문서를 상신하고 지우지 않는다). 상세는 docs/APPROVAL.md "중복 상신 차단".
DUPLICATE_SUBMIT_CHECK_ENABLED = os.environ.get('DUPLICATE_SUBMIT_CHECK_ENABLED', 'True') != 'False'

# claude 수정 (2026-11-11): '숫자 확인 필수' 기준값을 2개로 — STEP2 숫자 확인 값 드롭다운 보기 '<이상 기준> 이상' / '<이하 기준> 이하'.
# '이상'을 고르면 사진 증빙(2장 이상)이 필수다. 이상 기준 기본값 10 → 13, 이하 기준(기본 9) 신설.
# 비어 있거나 숫자가 아니면 기본값. 바꾼 뒤 backend 재시작이 필요하다(화면은 /api/form-options/num-check-config/ 로 읽는다).
NUM_CHECK_IMAGE_THRESHOLD_DEFAULT = 13.0
NUM_CHECK_LOWER_THRESHOLD_DEFAULT = 9.0
try:
    NUM_CHECK_IMAGE_THRESHOLD = float(os.environ.get('NUM_CHECK_IMAGE_THRESHOLD', '') or NUM_CHECK_IMAGE_THRESHOLD_DEFAULT)
except ValueError:
    NUM_CHECK_IMAGE_THRESHOLD = NUM_CHECK_IMAGE_THRESHOLD_DEFAULT
try:
    NUM_CHECK_LOWER_THRESHOLD = float(os.environ.get('NUM_CHECK_LOWER_THRESHOLD', '') or NUM_CHECK_LOWER_THRESHOLD_DEFAULT)
except ValueError:
    NUM_CHECK_LOWER_THRESHOLD = NUM_CHECK_LOWER_THRESHOLD_DEFAULT

# claude 수정 (2026-11-16): J/O-ayer '자동 미진행' 키워드 — SD 또는 PP 가 이 문구를 포함하면(대소문자 무관·부분 일치)
# '다음'·'상신' 때 그 행을 ST 'X' + 요청 기준 '미진행'으로 바꾸고 잠근다(MASTER 제외). 표의 모든 행이 이 키워드로
# X·미진행이면(또는 마스터 DB 도 0건인 0행 표면) 그 표의 결재 단계(J/O)를 만들지 않는다. 쉼표 구분, 비우면 기능 꺼짐.
# 바꾼 뒤 backend 재시작이 필요하다(화면은 /api/form-options/layer-np-keywords/ 로 읽는다). 상세는 docs/REQUEST.md.
def _keyword_list(env_name):
    """쉼표로 구분된 환경변수를 앞뒤 공백을 지운 비지 않은 문구 목록으로 돌려준다."""
    return [w.strip() for w in os.environ.get(env_name, '').split(',') if w.strip()]


# claude 수정 (2026-12-26): '숫자 확인 필수' 제외 분류 — 홈 '연간 제품별 의뢰 현황'의 디자인룰 분류를 화면에 보이는 나노 숫자로 적는다
# (쉼표 구분, 예: 28,65). 조합법이 이 분류면 PPPP 가 있어도 '해당 없음'이다. 미분류 조합법은 제외하지 않는다. 비우면 기능 꺼짐.
# 숫자가 아닌 항목은 경고 로그 후 무시한다(판정은 api/design_rule_stats.py). 바꾼 뒤 backend 재시작이 필요하다.
NUM_CHECK_EXCLUDED_NANO = _keyword_list('NUM_CHECK_EXCLUDED_NANO')

LAYER_NP_KEYWORDS = {
    'J': {'sd': _keyword_list('JAYER_AUTO_NP_SD_KEYWORDS'), 'pp': _keyword_list('JAYER_AUTO_NP_PP_KEYWORDS')},
    'O': {'sd': _keyword_list('OAYER_AUTO_NP_SD_KEYWORDS'), 'pp': _keyword_list('OAYER_AUTO_NP_PP_KEYWORDS')},
}

# claude 수정 (2026-12-11): 변경 감지 '자동 반려 제외' 키워드 — 칸별 키워드가 행의 값에 포함되면(대소문자 무관·부분 일치,
# 변경 전·후 값 어느 쪽이든) 그 행의 변경은 '변경 감지' 배지만 띄우고 자동 반려 판정에서 뺀다. J-layer/O-layer/XXXXXX 공통.
# 쉼표 구분, 비우면 기능 꺼짐. 변경 후 backend 재시작 필요. 판정은 api/layer_drift.py, 상세는 docs/APPROVAL.md.
LAYER_DRIFT_NO_REJECT_KEYWORDS = {
    'descript': _keyword_list('LAYER_DRIFT_NO_REJECT_SD_KEYWORDS'),
    'stepseq': _keyword_list('LAYER_DRIFT_NO_REJECT_STEPSEQ_KEYWORDS'),
    'recipeid': _keyword_list('LAYER_DRIFT_NO_REJECT_RECIPEID_KEYWORDS'),
    'layerid': _keyword_list('LAYER_DRIFT_NO_REJECT_LAYERID_KEYWORDS'),
}

# claude 수정 (2026-12-28): 상세 XXXXXX '정규' 탭 매칭 대상 — J-ayer 행의 SD 가 이 문구를 포함하면(대소문자 무관·부분 일치) 같은 Layer 의
# XXXXXX 행과 짝짓는다. 쉼표 구분, 비우면 기능 꺼짐(하위 탭·P 최종 합의 차단·외부 API 확정 모두 없음). 변경 후 backend 재시작 필요.
# 판정은 api/extra_match.py, 상세는 docs/APPROVAL.md.
JAYER_EXTRA_MATCH_SD_KEYWORDS = _keyword_list('JAYER_EXTRA_MATCH_SD_KEYWORDS')

# claude 수정 (2026-12-07): 상세 '공정' 탭 '적용된 Map Option' — MapName.AAA5 값('|' 구분)의 키워드 → Map Option 번호(1~11) 규칙.
# 형식 '키워드:번호,키워드:번호'(예: XYZ:3,ABC:5). 키워드 하나에 번호 하나, 대소문자 무관·'|' 로 나눈 값과 정확히 같을 때만 매칭.
# 해석·검증은 api/applied_map_option.py 가 한다(잘못된 항목은 경고 로그 후 무시). 비우면 매칭 없음. 변경 후 backend 재시작 필요.
APPLIED_MAP_OPTION_KEYWORDS = os.environ.get('APPLIED_MAP_OPTION_KEYWORDS', '')

# claude 수정 (2026-12-10): 포피바라 질문 답변용 사내 LLM 프록시(OpenAI 호환 /chat/completions).
# LLM_PROXY_URL 은 기본 주소(코드가 /chat/completions 를 붙인다 — 이미 그 경로로 끝나면 그대로 쓴다).
# URL·키 중 하나라도 비면 LLM 을 부르지 않고 가이드 검색 결과만 돌려준다. 변경 후 backend 재시작 필요.
LLM_PROXY_URL = os.environ.get('LLM_PROXY_URL', '')
LLM_API_KEY = os.environ.get('LLM_API_KEY', '')
LLM_MODEL = os.environ.get('LLM_MODEL', '') or 'model-a'
LLM_TIMEOUT_SECONDS_DEFAULT = 30.0
try:
    LLM_TIMEOUT_SECONDS = float(os.environ.get('LLM_TIMEOUT_SECONDS', '') or LLM_TIMEOUT_SECONDS_DEFAULT)
except ValueError:
    LLM_TIMEOUT_SECONDS = LLM_TIMEOUT_SECONDS_DEFAULT

# claude 수정 (2026-12-11): 포피바라 질문을 먼저 VM 의 X 에이전트(문서·코드를 직접 읽는 읽기 전용 에이전트)가 분석한다.
# X_BASE_URL 은 기본 주소(예: http://<host>:<port>), X_PROJECT_DIR 은 X 가 읽을 VM 의 프로젝트 경로(세션 location.directory).
# 둘 중 하나라도 비면 X 를 건너뛰고 위 사내 LLM 으로 답한다. X_API_KEY 는 X 서버가 토큰을 요구할 때만 채운다(Bearer).
# 분석 시간 상한은 두지 않는다(사용자가 화면에서 중단하고 LLM 으로 바꿀 수 있다). 변경 후 backend 재시작 필요.
X_BASE_URL = os.environ.get('X_BASE_URL', '')
X_API_KEY = os.environ.get('X_API_KEY', '')
X_AGENT_ID = os.environ.get('X_AGENT_ID', '') or 'popybara'
X_PROJECT_DIR = os.environ.get('X_PROJECT_DIR', '')

# DXHUB 메일 API (결재 알림 발송)
DXHUB_MAIL_URL = os.environ.get('DXHUB_MAIL_URL', '')
DXHUB_API_KEY = os.environ.get('DXHUB_API_KEY', '')
# 메일 본문에 포함할 웹 서비스 주소 (개발 http://localhost:10011 / 운영 https://...:10010)
FRONTEND_URL = os.environ.get('FRONTEND_URL', 'http://localhost:10011')
# 설정 시 모든 결재 알림 메일을 이 주소로 강제 발송 (개발/검증용). 비우면 실제 수신자에게 발송.
MAIL_REDIRECT_TO = os.environ.get('MAIL_REDIRECT_TO', '')
# RTDB(MAIN) 동기화 실패 시 알림 메일 수신자 (콤마 구분, 예: "a@company.com,b@company.com").
# 비우면 실패해도 메일을 보내지 않는다(scheduler.sync_rtdb_options → mailer.enqueue_rtdb_sync_failed).
RTDB_SYNC_ALERT_MAIL = os.environ.get('RTDB_SYNC_ALERT_MAIL', '')

SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(hours=12),
    'REFRESH_TOKEN_LIFETIME': timedelta(days=7),
    'ROTATE_REFRESH_TOKENS': True,
    'BLACKLIST_AFTER_ROTATION': True,
}

# ============================================
# ADFS OIDC SSO 설정
# ============================================
OIDC_RP_CLIENT_ID = os.environ.get('OIDC_RP_CLIENT_ID', '')
OIDC_RP_CLIENT_SECRET = os.environ.get('OIDC_RP_CLIENT_SECRET', '')

OIDC_OP_AUTHORIZATION_ENDPOINT = os.environ.get('OIDC_OP_AUTHORIZATION_ENDPOINT', '')
OIDC_OP_TOKEN_ENDPOINT = os.environ.get('OIDC_OP_TOKEN_ENDPOINT', '')
OIDC_OP_USER_ENDPOINT = os.environ.get('OIDC_OP_USER_ENDPOINT', '')
OIDC_OP_JWKS_ENDPOINT = os.environ.get('OIDC_OP_JWKS_ENDPOINT', '')
OIDC_OP_ISSUER = os.environ.get('OIDC_OP_ISSUER', '')  # id_token iss 와 정확히 같은 값
OIDC_OP_LOGOUT_ENDPOINT = os.environ.get('OIDC_OP_LOGOUT_ENDPOINT', '')

OIDC_RP_SIGN_ALGORITHM = os.environ.get('OIDC_RP_SIGN_ALGORITHM', 'RS256')
OIDC_CALLBACK_BASE_URL = os.environ.get('OIDC_CALLBACK_BASE_URL', 'http://localhost:8000')

# ============================================
# 서비스용 JWT 설정
# ============================================
SERVICE_JWT_SECRET_KEY = os.environ.get('SERVICE_JWT_SECRET_KEY', '')
SERVICE_JWT_ALGORITHM = os.environ.get('SERVICE_JWT_ALGORITHM', 'HS256')
SERVICE_JWT_ACCESS_TOKEN_LIFETIME = timedelta(hours=12)
SERVICE_JWT_REFRESH_TOKEN_LIFETIME = timedelta(days=7)

# Auth Mode (dev: 개발용 드롭다운, sso: 운영용 OIDC)
AUTH_MODE = os.environ.get('AUTH_MODE', 'sso')

# claude 수정 (2026-10-23): Bearer 토큰은 dev-login(AUTH_MODE=dev 전용)만 발급하므로 dev 에서만 받는다 —
# 운영 접근 경로는 SSO 로그인 쿠키와 외부 API Key(/api/external/) 두 가지뿐이어야 한다
if AUTH_MODE == 'dev':
    REST_FRAMEWORK['DEFAULT_AUTHENTICATION_CLASSES'].append(
        'rest_framework_simplejwt.authentication.JWTAuthentication'
    )

# ============================================
# 외부 조회용 API Key (읽기 전용 /api/external/ 접근)
# ============================================
# claude 수정 (2026-12-30): API 마다 키 하나와 쓸 수 있는 loginid 목록을 적는다 — 형식 'API이름:key:loginid+loginid,API이름:key:loginid'
#  - API 이름은 주소의 마지막 단어(documents, extra-matches). 권한은 그 API 의 loginid 목록에 더하거나 빼서 준다
#  - 종전처럼 키만 적은 것(맨 앞 1개)은 loginid 없이 의뢰서 전체(/api/external/v1/documents/)를 여는 키로 계속 인정한다
# 해석·검증은 api/authentication.py 가 한다(잘못되거나 겹치는 항목은 경고 로그 후 무시). 변경 후 backend 재시작 필요. 상세는 docs/EXTERNAL_API.md.
EXTERNAL_API_KEY = os.environ.get('EXTERNAL_API_KEY', '')

SESSION_COOKIE_HTTPONLY = True
CSRF_USE_SESSIONS = True

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'verbose': {
            'format': '{levelname} {asctime} {module} {message}',
            'style': '{',
        },
    },
    'handlers': {
        'console': {
            'level': 'INFO',
            'class': 'logging.StreamHandler',
            'formatter': 'verbose',
        },
    },
    'root': {
        'handlers': ['console'],
        'level': 'INFO',
    },
    'loggers': {
        'api.auth_views': {
            'handlers': ['console'],
            'level': 'INFO',
            'propagate': False,
        },
    },
}
