"""상세 '공정' 탭 적용된 Map Option — MapName.AAA5 를 키워드 규칙으로 읽어 Map Option 번호로 바꿔 회차별로 기록한다.

claude 수정 (2026-12-07): 신설(이름 'Map Type' → '적용된 Map Option' — MAP 목적 map_type 과 헷갈려 바꿈) — CLONE/EXISTING 은 의뢰서에서 Map Option 을 고를 수 없어 실제 MAP 에 어떤 옵션이
적용됐는지 알 수 없었다. 3구역이 열리는 시점(2구역 R·RS 합의 완료, 'Overlay만 변경' 단독은 PL 합의 직후)의
MapName.AAA5 를 환경변수 APPLIED_MAP_OPTION_KEYWORDS('키워드:번호,…')로 읽어 RequestDocument.applied_map_option_snapshots 에 남긴다.

- 매칭: AAA5 를 '|' 로 나눈 각 값이 키워드와 **정확히** 같을 때만(대소문자 무관) 그 번호로 본다.
  부분 일치는 쓰지 않는다 — 키워드 '1' 이 '12' 에 걸리는 일을 막는다(사용자 결정 2026-12-07).
- claude 수정 (2026-12-08): MapName.AAA8(숫자 1개)도 같은 키워드 규칙으로 매칭해 AAA5 결과와 합집합으로 기록한다 — 특정 옵션 정보가
  AAA8 에 따로 들어온다. AAA8 은 숫자로 비교한다('03' = '3' = '3.0'). AAA5 매칭 방식은 바꾸지 않았다.
- 시점: 회차마다 한 번만 기록하고 이후에는 바꾸지 않는다. 그때 MapName 행이 없으면 '행 없음'으로 기록하고 끝낸다
  (일반·Only MAP 은 System R 이 행이 생길 때까지 2구역을 막으므로 실제로는 'Overlay만 변경' 단독·MASTER 의 RS 수동 합의에서만 생긴다).
- MAP 삭제·ADI CD 변경 문서는 기록하지 않는다(화면 '해당 없음').
상세는 docs/APPROVAL.md '공정 탭 적용된 Map Option' 절.
"""
import logging
import re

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
# claude 수정 (2026-12-08): AAA8 숫자 비교용 — 정수 또는 '.0' 으로 끝나는 값(외부 DB 숫자 컬럼이 NULL 섞이면 3.0 으로 올 수 있다)
INTEGER_LIKE_PATTERN = re.compile(r'^\d+(?:\.0+)?$')
DECIMAL_POINT = '.'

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


# claude 수정 (2026-12-08): AAA8 매칭 추가 — 값 1개를 숫자로 비교한다(앞자리 0·'.0' 무시)
def _integer_key(value):
    """'03'·'3'·'3.0' → '3'. 정수 형태가 아니면 None."""
    text = str(value).strip()
    if not INTEGER_LIKE_PATTERN.match(text):
        return None
    return str(int(text.split(DECIMAL_POINT, 1)[0]))


def match_aaa8(aaa8, rules):
    """AAA8(값 1개)이 규칙의 키워드와 같으면 그 Map Option 번호 목록(오름차순)을 돌려준다.

    둘 다 정수 형태면 숫자로 비교하고('03' = '3' = '3.0'), 아니면 AAA5 처럼 대소문자 무관 정확 일치로 비교한다.
    """
    if aaa8 is None:
        return []
    token = str(aaa8).strip()
    if not token:
        return []
    token_key = _integer_key(token)
    matched = set()
    for keyword, number in rules.items():
        if keyword == token.upper() or (token_key is not None and _integer_key(keyword) == token_key):
            matched.add(number)
    return sorted(matched)


# claude 수정 (2026-12-09): 화면 표시를 '지금 등록된 규칙' 기준으로 — 키워드를 나중에 추가·삭제해도 기존 요청서에 반영되도록(사용자 결정)
def current_rules():
    """지금 설정(APPLIED_MAP_OPTION_KEYWORDS)의 키워드 규칙."""
    return parse_keyword_rules(getattr(settings, 'APPLIED_MAP_OPTION_KEYWORDS', ''))


def registered_options(rules=None):
    """지금 규칙에 등록된 Map Option 번호(중복 없이 오름차순) — 공정 탭 안내 문구 '<번호들> 옵션의 적용 여부를 보여줍니다'."""
    rules = current_rules() if rules is None else rules
    return sorted(set(rules.values()))


def rematch_snapshots(snapshots, rules=None):
    """회차 기록에 남은 AAA5·AAA8 원본을 지금 규칙으로 다시 매칭한 사본을 돌려준다(DB 기록은 바꾸지 않는다).

    - 행 없음(no_entry) 기록은 원본이 없으므로 그대로 둔다.
    - aaa8 원본이 없는 2026-12-08 이전 기록은 AAA5 만으로 매칭한다.
    """
    if not snapshots:
        return snapshots
    rules = current_rules() if rules is None else rules
    result = {}
    for round_key, snapshot in snapshots.items():
        if not isinstance(snapshot, dict) or snapshot.get('status') != STATUS_MATCHED:
            result[round_key] = snapshot
            continue
        options = set(match_options(snapshot.get('aaa5'), rules)) | set(match_aaa8(snapshot.get('aaa8'), rules))
        result[round_key] = {**snapshot, 'options': sorted(options)}
    return result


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
            'status': STATUS_NO_ENTRY, 'aaa5': '', 'aaa8': '', 'options': [], 'partid': '', 'captured_at': captured_at,
        }
    else:
        # claude 수정 (2026-12-08): options = AAA5 매칭 ∪ AAA8 매칭, AAA8 원본도 남긴다
        rules = parse_keyword_rules(getattr(settings, 'APPLIED_MAP_OPTION_KEYWORDS', ''))
        options = set(match_options(entry.AAA5, rules)) | set(match_aaa8(entry.AAA8, rules))
        snapshot = {
            'status': STATUS_MATCHED,
            'aaa5': '' if entry.AAA5 is None else str(entry.AAA5),
            'aaa8': '' if entry.AAA8 is None else str(entry.AAA8),
            'options': sorted(options),
            'partid': entry.partid,
            'captured_at': captured_at,
        }
    snapshots[key] = snapshot
    document.applied_map_option_snapshots = snapshots
    document.save(update_fields=['applied_map_option_snapshots'])
    return snapshot
