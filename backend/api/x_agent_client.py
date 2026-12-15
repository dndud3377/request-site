"""VM 의 X 에이전트 서버(자체 JSON API) 호출 — 포피바라 질문을 비동기로 접수하고 결과를 조회한다.

claude 수정 (2026-12-11): 포피바라 질문을 X 가 먼저 분석하도록 신설 — 접수(세션 생성 + 질문 전송)·조회·중단·정리.
설정은 settings.X_BASE_URL / X_API_KEY / X_AGENT_ID / X_PROJECT_DIR(.env). X_API_KEY 는 필수다(2026-12-13).
질문·답변·토큰은 로그에 남기지 않는다(실패 종류·HTTP 코드만).
"""
import fnmatch
import logging
import posixpath
import re
import time

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

# 접수(세션 생성 + 질문 전송)를 합쳐 이 시간 안에 못 끝내면 X 가 응답하지 않는 것으로 본다(사용자 결정 2026-12-11).
ACCEPT_TIMEOUT_SECONDS = 30.0
# 접수 뒤 상태·답변 조회, 중단·정리 한 번의 대기 시간.
REQUEST_TIMEOUT_SECONDS = 10.0

SESSION_PATH = '/api/session'
OUTCOME_SUCCEEDED = 'succeeded'
MESSAGE_TYPE_ASSISTANT = 'assistant'
CONTENT_TYPE_TEXT = 'text'
# X 가 돌려주는 세션 id 는 URL 경로에 들어가므로 이 형식만 받는다.
SESSION_ID_PATTERN = re.compile(r'^[A-Za-z0-9_-]{1,128}$')

# claude 수정 (2026-12-15): 세션마다 접근 금지 규칙을 강제로 보내고(에이전트 설정과 중복 방어), 답을 돌려받을 때 도구 기록을 검사한다.
# 세션 쪽은 deny 만 보낸다 — allow 는 에이전트 설정(.x/agents/popybara)에만 둔다(병합 순서가 문서화돼 있지 않아 어느 쪽이든 deny 가 되게).
EFFECT_DENY = 'deny'
ANY_RESOURCE = '*'
ACTION_READ = 'read'
ACTION_GLOB = 'glob'
ACTION_GREP = 'grep'
ACTION_EXTERNAL_DIRECTORY = 'external_directory'
# 포피바라가 쓰는 읽기 계열 도구. 이 밖의 도구가 실행 완료되면 답을 버린다.
ALLOWED_TOOLS = frozenset({ACTION_READ, ACTION_GLOB, ACTION_GREP})
DENIED_TOOLS = ('edit', 'shell', 'subagent', 'skill', 'webfetch', 'websearch')
# 읽기 금지 경로 — 작업 폴더(X_PROJECT_DIR) 기준 상대경로 패턴. '*' 는 '/' 를 포함한 0자 이상, '?' 는 1자. 대소문자 구분.
# 항목을 더할 때는 에이전트 설정의 read deny 목록에도 같은 값을 넣는다.
DENIED_PATHS = (
    # 비밀값·인증서
    '*.env', '*.env.*', '*.key', '*.pem', '*.crt', '*.p12', '*.pfx',
    'nginx/ssl.*', 'nginx/certs/*', 'nginx/*.conf',
    # 설정·배포
    'backend/config/settings/*', 'mysql/*', 'docker-compose*.yml', 'scripts/deploy/*',
    # 저장소·에이전트 설정
    '.git/*', '.x/*',
    # 데이터·업로드 파일
    '*.sql', '*.dump', '*.sqlite3', 'media/*',
    # 개발 도구
    '.claude/*', 'CLAUDE.md', 'AGENTS.md',
)
SESSION_PERMISSIONS = (
    [{'action': tool, 'resource': ANY_RESOURCE, 'effect': EFFECT_DENY} for tool in DENIED_TOOLS]
    + [{'action': ACTION_EXTERNAL_DIRECTORY, 'resource': ANY_RESOURCE, 'effect': EFFECT_DENY}]
    + [{'action': ACTION_READ, 'resource': path, 'effect': EFFECT_DENY} for path in DENIED_PATHS]
)
PART_TYPE_TOOL = 'tool'
TOOL_STATUS_COMPLETED = 'completed'
TOOL_INPUT_PATH = 'path'
TOOL_INPUT_PATTERN = 'pattern'
VIOLATION_KIND_TOOL = 'tool'
VIOLATION_KIND_PATH = 'path'


class XAgentError(Exception):
    """X 호출 실패(설정 없음·네트워크·HTTP 오류·응답 형식 오류). 메시지에 질문·답변·토큰을 담지 않는다."""


# claude 수정 (2026-12-13): X_API_KEY 필수 — 토큰 없이 도는 X 는 내부망에서 직접 불려 backend 방어를 모두 건너뛸 수 있어 쓰지 않는다
def is_configured():
    """X 주소, X 가 읽을 프로젝트 경로, X 접속 토큰(X_API_KEY)이 모두 설정돼 있는가."""
    return bool((settings.X_BASE_URL or '').strip() and (settings.X_PROJECT_DIR or '').strip()
                and (settings.X_API_KEY or '').strip())


def _headers():
    return {'Content-Type': 'application/json', 'Authorization': f'Bearer {settings.X_API_KEY.strip()}'}


def _session_url(session_id='', suffix=''):
    if not is_configured():
        raise XAgentError('X 가 설정되지 않았습니다.')
    base = settings.X_BASE_URL.strip().rstrip('/') + SESSION_PATH
    if not session_id:
        return base
    if not SESSION_ID_PATTERN.match(session_id):
        raise XAgentError('X 세션 id 형식이 올바르지 않습니다.')
    return f'{base}/{session_id}{suffix}'


def _call(method, url, timeout, payload=None):
    """X 를 부르고 응답 JSON 을 돌려준다(본문이 없으면 None). 실패하면 XAgentError."""
    try:
        resp = requests.request(method, url, headers=_headers(), json=payload, timeout=timeout)
    except requests.RequestException as exc:
        logger.warning('[X] %s 호출 실패: %s', method, type(exc).__name__)
        raise XAgentError('X 호출에 실패했습니다.') from exc
    if resp.status_code not in (200, 204):
        logger.warning('[X] %s HTTP %s', method, resp.status_code)
        raise XAgentError(f'X 응답 오류(HTTP {resp.status_code}).')
    if resp.status_code == 204 or not resp.content:
        return None
    try:
        return resp.json()
    except ValueError as exc:
        logger.warning('[X] %s 응답 형식 오류', method)
        raise XAgentError('X 응답 형식이 올바르지 않습니다.') from exc


def _data(body):
    if not isinstance(body, dict) or 'data' not in body:
        raise XAgentError('X 응답 형식이 올바르지 않습니다.')
    return body['data']


def start(text):
    """세션을 만들고 질문을 보낸다(분석 완료를 기다리지 않는다). 두 호출을 합쳐 30초 안에 끝나야 한다.

    돌려주는 값은 세션 id(작업 id). 질문 전송이 실패하면 만든 세션을 지우고 XAgentError.
    """
    deadline = time.monotonic() + ACCEPT_TIMEOUT_SECONDS
    # claude 수정 (2026-12-15): 세션 생성 때 접근 금지 규칙(SESSION_PERMISSIONS)을 함께 보낸다
    session = _data(_call('POST', _session_url(), ACCEPT_TIMEOUT_SECONDS, {
        'agent': settings.X_AGENT_ID,
        'location': {'directory': settings.X_PROJECT_DIR.strip()},
        'permissions': SESSION_PERMISSIONS,
    }))
    session_id = session.get('id') if isinstance(session, dict) else None
    if not isinstance(session_id, str) or not SESSION_ID_PATTERN.match(session_id):
        logger.warning('[X] 세션 생성 응답에 올바른 id 가 없음')
        raise XAgentError('X 세션 생성 응답이 올바르지 않습니다.')
    remaining = deadline - time.monotonic()
    try:
        if remaining <= 0:
            raise XAgentError('X 접수 시간이 지났습니다.')
        _call('POST', _session_url(session_id, '/prompt'), remaining, {'text': text})
    except XAgentError:
        discard(session_id)
        raise
    return session_id


def get_outcome(session_id):
    """세션 결과(data.outcome)를 돌려준다 — None 이면 아직 분석 중, 그 밖에는 'succeeded'·'failed'·'interrupted'."""
    session = _data(_call('GET', _session_url(session_id), REQUEST_TIMEOUT_SECONDS))
    if not isinstance(session, dict):
        raise XAgentError('X 세션 응답 형식이 올바르지 않습니다.')
    return session.get('outcome')


# claude 수정 (2026-12-15): 답과 도구 기록을 한 번에 검사하도록 메시지 조회(get_messages)와 답 추출(answer_text)로 나눴다
def get_messages(session_id):
    """세션의 메시지 목록을 돌려준다(형식이 틀리면 XAgentError)."""
    messages = _data(_call('GET', _session_url(session_id, '/message'), REQUEST_TIMEOUT_SECONDS))
    if not isinstance(messages, list):
        raise XAgentError('X 메시지 응답 형식이 올바르지 않습니다.')
    return messages


def answer_text(messages):
    """마지막 assistant 메시지의 content 중 type 'text' 항목만 이어붙여 돌려준다(없으면 '')."""
    last = next((m for m in reversed(messages)
                 if isinstance(m, dict) and m.get('type') == MESSAGE_TYPE_ASSISTANT), None)
    content = last.get('content') if last else None
    texts = [c.get('text') for c in content or []
             if isinstance(c, dict) and c.get('type') == CONTENT_TYPE_TEXT and isinstance(c.get('text'), str)]
    return ''.join(texts).strip()


def _relative_path(raw):
    """도구에 넘어간 경로를 작업 폴더 기준 상대경로로 바꾼다(../ 정규화). 작업 폴더 밖이면 None."""
    path = posixpath.normpath(raw.strip().replace('\\', '/'))
    if posixpath.isabs(path):
        project = posixpath.normpath(settings.X_PROJECT_DIR.strip()).rstrip('/')
        if path == project:
            return '.'
        if not path.startswith(project + '/'):
            return None
        path = path[len(project) + 1:]
    if path == '..' or path.startswith('../'):
        return None
    return path


def is_denied_path(raw):
    """경로가 작업 폴더 밖이거나 DENIED_PATHS 에 걸리는가."""
    relative = _relative_path(raw)
    if relative is None:
        return True
    return any(fnmatch.fnmatchcase(relative, pattern) for pattern in DENIED_PATHS)


def audit_tools(messages):
    """assistant 메시지의 도구 기록에서 금지 접근을 찾는다.

    돌려주는 값: [{tool, path, pattern, kind, blocked}] — kind 는 'tool'(허용 밖 도구)·'path'(금지 경로).
    blocked=True 는 실제로 실행 완료된 것이다(허용 밖 도구 실행, 금지 경로 read) — 답을 버려야 한다.
    blocked=False 는 시도만 한 것(X 가 거부했거나, 내용이 아닌 이름만 다루는 glob·grep)이다 — 기록만 한다.
    """
    found = []
    for message in messages:
        if not isinstance(message, dict) or message.get('type') != MESSAGE_TYPE_ASSISTANT:
            continue
        for part in message.get('content') or []:
            if not isinstance(part, dict) or part.get('type') != PART_TYPE_TOOL:
                continue
            name = part.get('name') if isinstance(part.get('name'), str) else ''
            state = part.get('state') if isinstance(part.get('state'), dict) else {}
            tool_input = state.get('input') if isinstance(state.get('input'), dict) else {}
            completed = state.get('status') == TOOL_STATUS_COMPLETED
            path = tool_input.get(TOOL_INPUT_PATH) if isinstance(tool_input.get(TOOL_INPUT_PATH), str) else ''
            pattern = tool_input.get(TOOL_INPUT_PATTERN) if isinstance(tool_input.get(TOOL_INPUT_PATTERN), str) else ''
            if name not in ALLOWED_TOOLS:
                found.append({'tool': name, 'path': path, 'pattern': pattern,
                              'kind': VIOLATION_KIND_TOOL, 'blocked': completed})
            elif path and is_denied_path(path):
                found.append({'tool': name, 'path': path, 'pattern': pattern, 'kind': VIOLATION_KIND_PATH,
                              'blocked': completed and name == ACTION_READ})
    return found


def discard(session_id, interrupt=False):
    """세션을 (진행 중이면 먼저 중단하고) 지운다. 정리는 할 수 있는 만큼만 하고 실패해도 예외를 내지 않는다.

    돌려주는 값은 중단 요청이 실제로 분석을 멈췄는지(interrupt=False 면 항상 False).
    """
    interrupted = False
    if interrupt:
        try:
            body = _call('POST', _session_url(session_id, '/interrupt'), REQUEST_TIMEOUT_SECONDS)
            interrupted = bool(isinstance(body, dict) and body.get('interrupted'))
        except XAgentError:
            pass
    try:
        _call('DELETE', _session_url(session_id), REQUEST_TIMEOUT_SECONDS)
    except XAgentError:
        pass
    return interrupted
