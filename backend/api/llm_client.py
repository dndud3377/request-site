"""사내 LLM 프록시(OpenAI 호환 `/chat/completions`) 호출.

claude 수정 (2026-12-10): 포피바라 질문 답변용으로 신설 — 새 의존성 없이 이미 쓰는 requests 로 부른다.
설정은 settings.LLM_PROXY_URL / LLM_API_KEY / LLM_MODEL / LLM_TIMEOUT_SECONDS(.env).
API 키와 대화 내용은 로그에 남기지 않는다.
"""
import logging

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

CHAT_COMPLETIONS_PATH = '/chat/completions'
DEFAULT_TEMPERATURE = 0.3


class LLMError(Exception):
    """LLM 호출 실패(네트워크·HTTP 오류·응답 형식 오류). 메시지에 키·대화 내용을 담지 않는다."""


def is_configured():
    """프록시 주소와 API 키가 모두 설정돼 있는가."""
    return bool((settings.LLM_PROXY_URL or '').strip() and (settings.LLM_API_KEY or '').strip())


def chat_completions_url():
    """설정된 주소에 `/chat/completions` 를 붙인다(이미 그 경로로 끝나면 그대로)."""
    base = (settings.LLM_PROXY_URL or '').strip().rstrip('/')
    if base.endswith(CHAT_COMPLETIONS_PATH):
        return base
    return base + CHAT_COMPLETIONS_PATH


def chat(messages, temperature=DEFAULT_TEMPERATURE):
    """messages(`[{role, content}]`)를 보내고 첫 응답 문자열을 돌려준다. 실패하면 LLMError."""
    if not is_configured():
        raise LLMError('LLM 이 설정되지 않았습니다.')
    try:
        resp = requests.post(
            chat_completions_url(),
            headers={
                'Authorization': f'Bearer {settings.LLM_API_KEY.strip()}',
                'Content-Type': 'application/json',
            },
            json={'model': settings.LLM_MODEL, 'messages': messages, 'temperature': temperature},
            timeout=settings.LLM_TIMEOUT_SECONDS,
        )
    except requests.RequestException as exc:
        logger.warning('[LLM] 호출 실패: %s', type(exc).__name__)
        raise LLMError('LLM 호출에 실패했습니다.') from exc
    if resp.status_code != 200:
        logger.warning('[LLM] HTTP %s (model=%s)', resp.status_code, settings.LLM_MODEL)
        raise LLMError(f'LLM 응답 오류(HTTP {resp.status_code}).')
    try:
        content = resp.json()['choices'][0]['message']['content']
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        logger.warning('[LLM] 응답 형식 오류 (model=%s)', settings.LLM_MODEL)
        raise LLMError('LLM 응답 형식이 올바르지 않습니다.') from exc
    if not isinstance(content, str) or not content.strip():
        raise LLMError('LLM 응답이 비어 있습니다.')
    return content.strip()
