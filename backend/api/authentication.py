"""
Cookie 기반 JWT 인증 클래스
"""
import hmac
from collections import Counter
from functools import lru_cache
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
# claude 수정 (2026-12-30): '정규' 매칭 외부 API 거부 문구 — loginid·API Key 중 어느 쪽이 틀렸는지 알려 주지 않는다
EXTERNAL_MATCH_AUTH_MESSAGE = '유효하지 않은 loginid 또는 API Key입니다.'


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


# claude 수정 (2026-12-30): EXTERNAL_API_KEY 하나에 의뢰서 전체용 키와 '정규' 전용 loginid 별 키를 함께 적을 수 있게 해석
@lru_cache(maxsize=1)
def _parse_external_api_keys(raw):
    """'기존키,loginid:key,loginid:key' 를 (의뢰서 전체용 키, {loginid: '정규' 전용 키}) 로 나눈다(설정값이 같으면 한 번만 해석한다).

    - loginid 없는 키는 **맨 앞 1개만** 의뢰서 전체용으로 인정한다. 뒤에 있으면 loginid 를 빠뜨린 것으로 보고 무시한다
      (실수로 의뢰서 전체가 열리지 않게 한다).
    - loginid 나 키가 겹치면 누구 것인지 정할 수 없으므로 겹친 loginid 항목을 모두 무시한다. 의뢰서 전체용 키는 영향받지 않는다.
    - 키 값은 로그에 남기지 않는다.
    """
    full_key = ''
    pairs = []
    for order, item in enumerate((i.strip() for i in raw.split(',')), start=1):
        if not item:
            continue
        if order == 1 and ':' not in item:
            full_key = item
            continue
        loginid, _, key = (part.strip() for part in item.partition(':'))
        if loginid and key:
            pairs.append((loginid, key))
        else:
            logger.warning('[ExternalAPI] EXTERNAL_API_KEY %d번째 항목이 loginid:key 형식이 아니어서 무시합니다', order)

    loginid_counts = Counter(loginid for loginid, _ in pairs)
    key_counts = Counter([full_key, *(key for _, key in pairs)])
    match_keys = {}
    for loginid, key in pairs:
        if loginid_counts[loginid] > 1 or key_counts[key] > 1:
            logger.warning('[ExternalAPI] EXTERNAL_API_KEY 의 loginid=%s 항목은 loginid 나 키가 겹쳐 무시합니다', loginid)
        else:
            match_keys[loginid] = key
    return full_key, match_keys


def external_api_keys():
    """지금 설정된 (의뢰서 전체용 키, {loginid: '정규' 전용 키})."""
    return _parse_external_api_keys(getattr(settings, 'EXTERNAL_API_KEY', '') or '')


class ExternalApiKeyAuthentication(BaseAuthentication):
    """외부 읽기 전용 API용 고정 키 인증.

    요청 헤더 `X-API-Key` 값을 settings.EXTERNAL_API_KEY 맨 앞의 의뢰서 전체용 키와 상수시간 비교(hmac.compare_digest)한다.
    로그인 계정과 무관하므로 인증 성공 시 AnonymousUser 를 반환하고, 권한 판단은
    이 인증 성공 여부만 보는 별도 permission 클래스(views.HasExternalApiKey)에 위임한다.
    """

    def authenticate(self, request):
        provided = request.headers.get('X-API-Key', '')
        expected, _ = external_api_keys()

        if not provided:
            return None  # 헤더 없음 → 인증 시도 안 함(permission 에서 403 처리)

        # claude 수정 (2026-12-30): 키에 한글 등 ASCII 가 아닌 글자가 오면 str 비교가 예외를 내 500 이 나가던 것을 bytes 비교로 바꿔 401 로 응답
        if not expected or not hmac.compare_digest(provided.encode('utf-8'), expected.encode('utf-8')):
            raise AuthenticationFailed('유효하지 않은 API Key입니다.')

        return (AnonymousUser(), None)

    def authenticate_header(self, request):
        """401 응답에 실을 WWW-Authenticate 스킴.

        이 메서드가 없으면 DRF 는 AuthenticationFailed 를 **403** 으로 낮춰 응답한다
        (`rest_framework.views.exception_handler`). 잘못된 키는 "권한 없음"이 아니라
        "인증 실패"이므로 401 이 맞다.
        """
        return 'X-API-Key'


# claude 수정 (2026-12-30): '정규' 매칭 외부 API 용 loginid 별 키 — 키를 받은 loginid 만 쓸 수 있게 추가
class ExternalMatchKeyAuthentication(BaseAuthentication):
    """'정규' 매칭 외부 API 용 loginid + API Key 인증.

    `X-Login-Id` 의 loginid 에 발급된 키와 `X-API-Key` 값이 같을 때만 통과한다 — 다른 사람의 키는 쓸 수 없다.
    사이트 로그인 계정과 무관하므로 AnonymousUser 를 돌려주고, 통과한 loginid 는 request.auth 에 담는다.
    """

    def authenticate(self, request):
        loginid = request.headers.get('X-Login-Id', '')
        provided = request.headers.get('X-API-Key', '')
        if not loginid and not provided:
            return None  # 인증 시도 안 함(permission 에서 401 처리)

        _, match_keys = external_api_keys()
        expected = match_keys.get(loginid, '')
        # 헤더에 ASCII 가 아닌 글자가 오면 str 비교는 예외가 나므로 bytes 로 비교한다
        matched = hmac.compare_digest(provided.encode('utf-8'), expected.encode('utf-8'))
        if not expected or not matched:
            raise AuthenticationFailed(EXTERNAL_MATCH_AUTH_MESSAGE)
        return (AnonymousUser(), loginid)

    def authenticate_header(self, request):
        """인증 실패를 403 이 아니라 401 로 응답하게 한다(ExternalApiKeyAuthentication 과 같은 이유)."""
        return 'X-API-Key'
