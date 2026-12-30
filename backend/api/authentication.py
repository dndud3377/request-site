"""
Cookie 기반 JWT 인증 클래스
"""
import hmac
from collections import Counter
from functools import lru_cache
from typing import NamedTuple
from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed
import jwt
from jwt.exceptions import ExpiredSignatureError, InvalidTokenError
import logging

logger = logging.getLogger(__name__)

# claude 수정 (2026-10-23): 인증 실패 응답 고정 문구 — 예외 원문 대신 (B-78)
INVALID_TOKEN_MESSAGE = '유효하지 않은 토큰입니다.'
AUTH_ERROR_MESSAGE = '인증 오류가 발생했습니다.'
# claude 수정 (2026-12-18): refresh 토큰의 type 값 — 로그인 확인(access)에는 받지 않는다
REFRESH_TOKEN_TYPE = 'refresh'
# claude 수정 (2026-12-30): 외부 API 이름(EXTERNAL_API_KEY 에 적는 이름 = 주소의 마지막 단어). 외부 API 를 새로 만들면 여기에 더한다
EXTERNAL_API_DOCUMENTS = 'documents'
EXTERNAL_API_EXTRA_MATCHES = 'extra-matches'
EXTERNAL_API_NAMES = (EXTERNAL_API_DOCUMENTS, EXTERNAL_API_EXTRA_MATCHES)
# EXTERNAL_API_KEY 구분 글자 — 'loginid:key:API이름+API이름'
EXTERNAL_KEY_FIELD_SEPARATOR = ':'
EXTERNAL_KEY_API_SEPARATOR = '+'
EXTERNAL_KEY_FIELD_COUNT = 3
EXTERNAL_AUTH_MESSAGE = '유효하지 않은 API Key입니다.'


class CookieJWTAuthentication(BaseAuthentication):
    """
    HttpOnly Cookie에 저장된 JWT를 사용하여 인증하는 클래스
    """
    keyword = 'Bearer'
    
    def authenticate(self, request):
        # Cookie에서 토큰 가져오기
        token = request.COOKIES.get('approval_system_token')
        
        logger.info(f"[Auth] Cookie token exists: {bool(token)}")
        
        if not token:
            return None  # 인증 안 함
        
        return self.authenticate_token(token)
    
    def authenticate_token(self, token):
        service_jwt_secret = getattr(settings, 'SERVICE_JWT_SECRET_KEY', '')
        service_jwt_algorithm = getattr(settings, 'SERVICE_JWT_ALGORITHM', 'HS256')
        
        if not service_jwt_secret:
            logger.error("[Auth] SERVICE_JWT_SECRET_KEY is not configured")
            raise AuthenticationFailed('JWT 시크릿 키가 설정되지 않았습니다.')
        
        try:
            # 토큰 디코딩 (서명 검증)
            payload = jwt.decode(
                token,
                service_jwt_secret,
                algorithms=[service_jwt_algorithm],
                options={'verify_exp': True}
            )

            # claude 수정 (2026-12-18): refresh 토큰(7일)을 access 쿠키 자리에 넣어도 로그인으로 통과하던 문제 —
            # refresh 는 /api/auth/refresh/ 에서만 쓴다. 기존 access 토큰에는 type 이 없으므로 영향 없음
            # (InvalidTokenError 로 던져 아래 except 에서 '유효하지 않은 토큰입니다.' 401 로 응답)
            if payload.get('type') == REFRESH_TOKEN_TYPE:
                raise InvalidTokenError('refresh token used as access token')

            # 사용자 조회
            User = get_user_model()
            username = payload.get('username')
            
            logger.info(f"[Auth] Token payload username: {username}")
            
            if not username:
                raise AuthenticationFailed('Invalid token payload')
            
            try:
                user = User.objects.get(loginid=username)
                logger.info(f"[Auth] User found: {user.loginid}, id: {user.id}")
            except User.DoesNotExist:
                logger.error(f"[Auth] User not found: {username}")
                # 사용자가 없으면 Cookie를 삭제하고 None 반환 (SSO 로그인 시도)
                from django.http import HttpResponse
                response = HttpResponse(status=401)
                response.delete_cookie('approval_system_token')
                response.delete_cookie('approval_system_refresh')
                # 인증 실패를 나타내는 special return
                return None
            
            return (user, token)
            
        except ExpiredSignatureError:
            raise AuthenticationFailed('토큰이 만료되었습니다.')
        # claude 수정 (2026-10-23): 예외 원문(JWT 라이브러리 사유·DB 접속 정보 등)을 응답에 싣지 않고 로그로만 남긴다 (B-78)
        except InvalidTokenError as e:
            logger.warning(f"[Auth] Invalid token: {e}")
            raise AuthenticationFailed(INVALID_TOKEN_MESSAGE)
        except Exception as e:
            logger.error(f"[Auth] Token authentication error: {e}")
            raise AuthenticationFailed(AUTH_ERROR_MESSAGE)

    # claude 수정 (2026-12-17): 로그인 안 됨·토큰 만료를 403 이 아니라 401 로 응답한다 — 프론트가 401 에서만
    # refresh 재발급·SSO 재로그인을 하므로, 403 이면 사용자는 'HTTP 403' 토스트만 보고 원인을 알 수 없었다
    def authenticate_header(self, request):
        """401 응답에 실을 WWW-Authenticate 스킴.

        이 메서드가 없으면 DRF 는 NotAuthenticated·AuthenticationFailed 를 **403** 으로 낮춰 응답한다
        (`rest_framework.views.APIView.permission_denied` / `exception_handler`).
        로그인한 사용자의 권한 부족(PermissionDenied)은 그대로 403 이다.
        """
        return self.keyword


# claude 수정 (2026-12-30): 사람마다 다른 키를 주고 그 키에 쓸 수 있는 API 를 적는 방식 — 키를 함께 쓰면 남의 loginid 를 적어 쓸 수 있어서 바꿨다
class ExternalApiClient(NamedTuple):
    """외부 API 사용자 한 명. loginid 가 '' 이면 종전 형식으로 키만 적은 기존 사용자다."""
    loginid: str
    key: str
    apis: frozenset


@lru_cache(maxsize=1)
def _parse_external_api_clients(raw):
    """'loginid:key:API이름+API이름,…' 를 ExternalApiClient 목록으로 바꾼다(설정값이 같으면 한 번만 해석한다).

    - 키만 적은 항목은 **맨 앞 1개만** 의뢰서 전체를 여는 기존 키로 인정한다. 뒤에 있으면 무시한다
      (잘못 적은 키로 의뢰서 전체가 열리지 않게 한다).
    - 형식이 틀린 항목과 모르는 API 이름은 무시한다. loginid 나 키가 겹치면 누구 것인지 정할 수 없으므로 겹친 항목을 모두 무시한다.
      맨 앞의 기존 키는 영향받지 않는다.
    - 키 값은 로그에 남기지 않는다.
    """
    legacy = []
    entries = []
    for order, item in enumerate((i.strip() for i in raw.split(',')), start=1):
        if not item:
            continue
        if order == 1 and EXTERNAL_KEY_FIELD_SEPARATOR not in item:
            legacy.append(ExternalApiClient('', item, frozenset((EXTERNAL_API_DOCUMENTS,))))
            continue
        fields = [f.strip() for f in item.split(EXTERNAL_KEY_FIELD_SEPARATOR)]
        if len(fields) != EXTERNAL_KEY_FIELD_COUNT or not all(fields):
            logger.warning('[ExternalAPI] EXTERNAL_API_KEY %d번째 항목이 loginid:key:API이름 형식이 아니어서 무시합니다', order)
            continue
        loginid, key, names = fields
        requested = {n.strip() for n in names.split(EXTERNAL_KEY_API_SEPARATOR) if n.strip()}
        apis = requested.intersection(EXTERNAL_API_NAMES)
        if requested != apis or not apis:
            logger.warning('[ExternalAPI] EXTERNAL_API_KEY %d번째 항목에 없는 API 이름이 있어 그 이름은 무시합니다', order)
        if apis:
            entries.append(ExternalApiClient(loginid, key, frozenset(apis)))

    loginid_counts = Counter(c.loginid for c in entries)
    key_counts = Counter(c.key for c in [*legacy, *entries])
    clients = list(legacy)
    for client in entries:
        if loginid_counts[client.loginid] > 1 or key_counts[client.key] > 1:
            logger.warning('[ExternalAPI] EXTERNAL_API_KEY 의 loginid=%s 항목은 loginid 나 키가 겹쳐 무시합니다', client.loginid)
        else:
            clients.append(client)
    return tuple(clients)


def external_api_clients():
    """지금 설정된 외부 API 사용자(ExternalApiClient) 목록."""
    return _parse_external_api_clients(getattr(settings, 'EXTERNAL_API_KEY', '') or '')


class ExternalApiKeyAuthentication(BaseAuthentication):
    """외부 읽기 전용 API 공통 인증 — `X-API-Key` 값으로 누구의 키인지 찾는다.

    사람마다 키가 다르므로 키가 곧 신원이다(loginid 를 따로 받지 않는다). 사이트 로그인 계정과 무관하므로 AnonymousUser 를
    반환하고, 찾은 ExternalApiClient 는 request.auth 에 담는다. 그 API 를 쓸 수 있는지는 views.HasExternalApiKey 가 판단한다.
    """

    def authenticate(self, request):
        provided = request.headers.get('X-API-Key', '')
        if not provided:
            return None  # 헤더 없음 → 인증 시도 안 함(permission 에서 401 처리)

        # 헤더에 한글 등 ASCII 가 아닌 글자가 오면 str 비교는 예외가 나므로 bytes 로 상수시간 비교한다
        matched = [c for c in external_api_clients()
                   if hmac.compare_digest(provided.encode('utf-8'), c.key.encode('utf-8'))]
        if not matched:
            raise AuthenticationFailed(EXTERNAL_AUTH_MESSAGE)
        return (AnonymousUser(), matched[0])

    def authenticate_header(self, request):
        """401 응답에 실을 WWW-Authenticate 스킴.

        이 메서드가 없으면 DRF 는 AuthenticationFailed 를 **403** 으로 낮춰 응답한다
        (`rest_framework.views.exception_handler`). 잘못된 키는 "권한 없음"이 아니라
        "인증 실패"이므로 401 이 맞다.
        """
        return 'X-API-Key'
