"""상세 '공정' 탭 적용된 Map Option — MapName.AAA5 를 키워드 규칙으로 읽어 Map Option 번호로 바꿔 회차별로 기록한다.

claude 수정 (2026-12-07): 신설(이름 'Map Type' → '적용된 Map Option' — MAP 목적 map_type 과 헷갈려 바꿈) — CLONE/EXISTING 은 의뢰서에서 Map Option 을 고를 수 없어 실제 MAP 에 어떤 옵션이
적용됐는지 알 수 없었다. 3구역이 열리는 시점(2구역 R·RS 합의 완료, 'Overlay만 변경' 단독은 PL 합의 직후)의
MapName.AAA5 를 환경변수 APPLIED_MAP_OPTION_KEYWORDS('키워드:번호,…')로 읽어 RequestDocument.applied_map_option_snapshots 에 남긴다.

- 매칭: AAA5 를 '|' 로 나눈 각 값이 키워드와 **정확히** 같을 때만(대소문자 무관) 그 번호로 본다.
  부분 일치는 쓰지 않는다 — 키워드 '1' 이 '12' 에 걸리는 일을 막는다(사용자 결정 2026-12-07).
- 시점: 회차마다 한 번만 기록하고 이후에는 바꾸지 않는다. 그때 MapName 행이 없으면 '행 없음'으로 기록하고 끝낸다
  (일반·Only MAP 은 System R 이 행이 생길 때까지 2구역을 막으므로 실제로는 'Overlay만 변경' 단독·MASTER 의 RS 수동 합의에서만 생긴다).
- MAP 삭제·ADI CD 변경 문서는 기록하지 않는다(화면 '해당 없음').
상세는 docs/APPROVAL.md '공정 탭 적용된 Map Option' 절.
"""
import logging

from django.conf import settings
from django.utils import timezone

from .system_r import find_map_name_entry

logger = logging.getLogger(__name__)

# Map Option 번호 범위 — 의뢰서 Map Option 1~11번(system_r.MAP_OPTION_FIELDS 와 같다)
OPTION_MIN = 1
OPTION_MAX = 11
# 환경변수 형식 '키워드:번호,키워드:번호'
RULE_SEPARATOR = ','
KEYWORD_NUMBER_SEPARATOR = ':'
# AAA5 저장 형식 '값|값|값' 의 구분자
AAA5_SEPARATOR = '|'

# 회차 기록의 status — 프론트 types/index.ts MAP_TYPE_STATUS_* 와 같아야 한다
STATUS_MATCHED = 'matched'
STATUS_NO_ENTRY = 'no_entry'


def parse_keyword_rules(raw):
    """'XYZ:3,abc:5' → {'XYZ': 3, 'ABC': 5}. 키워드는 대문자로 맞춘다.

    번호가 1~11 정수가 아니거나 형식이 틀린 항목, 이미 나온 키워드의 중복 항목은 경고 로그를 남기고 무시한다
    (키워드 하나에 번호 하나 — 먼저 나온 항목을 쓴다).
    """
    rules = {}
    for item in str(raw or '').split(RULE_SEPARATOR):
        item = item.strip()
        if not item:
            continue
        keyword, sep, number_text = item.rpartition(KEYWORD_NUMBER_SEPARATOR)
        keyword = keyword.strip().upper()
        number_text = number_text.strip()
        if not sep or not keyword or not number_text.isdigit():
            logger.warning('[applied_map_option] APPLIED_MAP_OPTION_KEYWORDS 형식 오류 항목을 무시합니다: %r', item)
            continue
        number = int(number_text)
        if not OPTION_MIN <= number <= OPTION_MAX:
            logger.warning('[applied_map_option] APPLIED_MAP_OPTION_KEYWORDS 번호 범위(%d~%d) 밖 항목을 무시합니다: %r',
                           OPTION_MIN, OPTION_MAX, item)
            continue
        if keyword in rules:
            logger.warning('[applied_map_option] APPLIED_MAP_OPTION_KEYWORDS 중복 키워드를 무시합니다(먼저 나온 값 사용): %r', item)
            continue
        rules[keyword] = number
    return rules


def match_options(aaa5, rules):
    """AAA5 '값|값' 에서 규칙의 키워드와 정확히 같은 값을 찾아 Map Option 번호 목록(오름차순·중복 없음)을 돌려준다."""
    if aaa5 is None:
        return []
    tokens = {token.strip().upper() for token in str(aaa5).split(AAA5_SEPARATOR) if token.strip()}
    return sorted({rules[token] for token in tokens if token in rules})


def is_applicable(document):
    """적용된 Map Option 을 기록하는 문서 유형인가 — MAP 삭제·ADI CD 변경은 3구역 시점 기록이 없다."""
    return not (document.is_map_delete_edit() or document.is_adi_cd_change())


def capture_snapshot(document, round_no):
    """3구역이 열리는 회차에 적용된 Map Option 을 한 번 기록한다. 기록했으면 그 값, 아니면 None.

    이미 그 회차 기록이 있거나 대상 문서 유형이 아니면 아무것도 하지 않는다.
    """
    key = str(round_no)
    snapshots = dict(document.applied_map_option_snapshots or {})
    if key in snapshots or not is_applicable(document):
        return None
    detail = document.get_detail().get('detail') or {}
    line = str(detail.get('line') or '').strip()
    product = str(detail.get('partid_selection') or '').strip()
    entry = find_map_name_entry(line, product)
    captured_at = timezone.now().isoformat()
    if entry is None:
        snapshot = {
            'status': STATUS_NO_ENTRY, 'aaa5': '', 'options': [], 'partid': '', 'captured_at': captured_at,
        }
    else:
        rules = parse_keyword_rules(getattr(settings, 'APPLIED_MAP_OPTION_KEYWORDS', ''))
        snapshot = {
            'status': STATUS_MATCHED,
            'aaa5': '' if entry.AAA5 is None else str(entry.AAA5),
            'options': match_options(entry.AAA5, rules),
            'partid': entry.partid,
            'captured_at': captured_at,
        }
    snapshots[key] = snapshot
    document.applied_map_option_snapshots = snapshots
    document.save(update_fields=['applied_map_option_snapshots'])
    return snapshot
