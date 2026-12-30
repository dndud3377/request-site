"""상세 모달 XXXXXX '정규' 탭 — J-ayer 행과 XXXXXX 행의 Layer 매칭.

claude 수정 (2026-12-28): 신설 — 다른 시스템이 XXXXXX 중 실제로 필요한 행만 받아 쓰도록, J-ayer 행과 1:1 로 짝짓는다.

- 대상 J-ayer 행: SD 가 settings.JAYER_EXTRA_MATCH_SD_KEYWORDS 중 하나를 포함하고(대소문자 무관·부분 일치) ST 가 'X' 가
  아닌 행. ST 'X' 행은 개수에도 넣지 않는다. 키워드가 비면 기능이 꺼진다(표시·합의 차단·외부 전달 모두 없음).
- XXXXXX 행: 상신 시점 스냅샷(RequestDocument.extra_layer_snapshot). Layer 는 앞뒤 공백만 빼고 완전히 같아야 한다.
- 같은 Layer 에 서로 1개씩이면 자동 매칭, 한쪽이라도 여러 개면 P팀이 고른다. XXXXXX 1개는 J-ayer 1개에만 쓴다.
- 저장(RequestDocument.extra_layer_match):
  `{"choices": {Layer: {"jayer": [행 key], "extra": [행 key], "picks": {J 행 key: XXXXXX 행 key | ""}}},
    "confirmed": {"round", "at", "keywords", "pairs": [{"jayer": 행, "extra": 행 | null, "source": "P"|"auto"}],
                  "baseline": [pairs 와 같은 형식], "last_change": {"by", "at"}}}`
  - choices: P팀이 고른 값. 재상신해도 남고, 그 Layer 의 행 구성(SP·SD·Layer·PP)이 달라지면 쓰지 않는다(다시 확인).
  - confirmed: P 단계가 끝난 시점의 결과. 새 회차를 상신하면 지운다(`clear_confirmation`).
  - confirmed.baseline: P 합의 당시 pairs. 확정 뒤 처음 고칠 때 남긴다(없으면 pairs 가 곧 당시 값).
  - confirmed.last_change: 확정 뒤 매칭이 마지막으로 바뀐 때와 바꾼 사람(`record_change`).
- 행 key 는 내용(Layer·SP·SD·PP)으로 만든다 — J-ayer 행 id 는 재상신 때 새로 붙을 수 있어 쓰지 않는다. Update 날짜는 넣지 않는다.
- J-ayer 정보는 읽기만 하고 바꾸지 않는다. 상세는 docs/APPROVAL.md "XXXXXX '정규' 매칭".
"""
import hashlib
import json

from django.conf import settings
from django.utils import timezone

from .models import UserProfile

# 행 상태 — 프론트 types/index.ts ExtraMatchStatus 와 같아야 한다
STATUS_AUTO = 'auto'
STATUS_DONE = 'done'
STATUS_NEED = 'need'
STATUS_NONE = 'none'

SOURCE_P = 'P'
SOURCE_AUTO = 'auto'

# 매칭에서 빼는 J-ayer 행의 ST
EXCLUDED_ST = 'X'
# '대상 없음' 을 고른 값
NO_MATCH = ''

ROW_KEY_LENGTH = 16
ROW_KEY_SEPARATOR = '\x1f'

P_AGENT = 'P'
PV_AGENT = 'PV'
# claude 수정 (2026-12-28): TE_Q 도 같은 P팀이라 매칭을 고칠 수 있다(확정·잠금 시점은 P 단계 완료 그대로)
TEAM_ROLES = UserProfile.P_TEAM_ROLES
# 확정 결과를 인정하는 문서 상태 — 반려·임시저장 문서는 미확정으로 본다
CONFIRMED_STATUSES = ('under_review', 'pause', 'approved')

ERROR_STALE = '의뢰서 내용이 바뀌어 저장할 수 없습니다. 창을 닫고 다시 열어 주세요.'
ERROR_DUPLICATE = '같은 XXXXXX 를 두 번 고를 수 없습니다. (Layer {layer})'


def current_keywords():
    """지금 설정된 매칭 대상 SD 키워드 목록."""
    return [w for w in getattr(settings, 'JAYER_EXTRA_MATCH_SD_KEYWORDS', []) or [] if w]


def _text(value):
    return str(value if value is not None else '').strip()


def _with_keys(rows):
    """행마다 내용 기반 key 를 붙인다. 내용이 완전히 같은 행은 나온 순서로 구분한다."""
    seen = {}
    result = []
    for row in rows:
        content = ROW_KEY_SEPARATOR.join((row['layer'], row['sp'], row['sd'], row['pp']))
        order = seen.get(content, 0)
        seen[content] = order + 1
        digest = hashlib.sha256(f'{content}{ROW_KEY_SEPARATOR}{order}'.encode('utf-8')).hexdigest()
        result.append({'key': digest[:ROW_KEY_LENGTH], **row})
    return result


def _jayer_targets(document, keywords):
    """매칭 대상 J-ayer 행 — SD 에 키워드가 있고 ST 가 'X' 가 아닌 행."""
    words = [w.lower() for w in keywords]
    rows = document.get_detail().get('jayerRows') or []
    return _with_keys([
        {'layer': _text(r.get('layerid')), 'sp': _text(r.get('sp')), 'sd': _text(r.get('sd')), 'pp': _text(r.get('pp'))}
        for r in rows
        if isinstance(r, dict) and _text(r.get('st')) != EXCLUDED_ST
        and any(w in _text(r.get('sd')).lower() for w in words)
    ])


def _extra_rows(document):
    """상신 시점 XXXXXX 스냅샷 행."""
    try:
        rows = json.loads(document.extra_layer_snapshot or '[]')
    except (TypeError, ValueError):
        rows = []
    return _with_keys([
        {'layer': _text(r.get('layerid')), 'sp': _text(r.get('stepseq')),
         'sd': _text(r.get('descript')), 'pp': _text(r.get('recipeid'))}
        for r in (rows if isinstance(rows, list) else []) if isinstance(r, dict)
    ])


def _by_layer(rows):
    grouped = {}
    for row in rows:
        grouped.setdefault(row['layer'], []).append(row)
    return grouped


def _layer_order(layer):
    """Layer 정렬 기준 — 숫자는 숫자 크기로, 그 밖은 뒤에 글자 순으로."""
    return (0, int(layer), layer) if layer.isdecimal() else (1, 0, layer)


def _keys(rows):
    return sorted(row['key'] for row in rows)


def _stored(document):
    data = document.extra_layer_match
    return data if isinstance(data, dict) else {}


def active_confirmation(document):
    """이번 회차의 확정 결과. 없거나 반려·임시저장 문서면 None."""
    confirmed = _stored(document).get('confirmed')
    return confirmed if confirmed and document.status in CONFIRMED_STATUSES else None


def _resolve_open(row, j_rows, x_rows, choice):
    """확정 전 J 행 하나의 (고른 XXXXXX key, 상태, 내용 변경 여부)를 정한다."""
    if not x_rows:
        return NO_MATCH, STATUS_NONE, False
    is_single = len(j_rows) == 1 and len(x_rows) == 1
    stale = bool(choice) and (choice['jayer'] != _keys(j_rows) or choice['extra'] != _keys(x_rows))
    if choice and not stale and row['key'] in choice['picks']:
        pick = choice['picks'][row['key']]
        return pick, STATUS_DONE if pick else STATUS_NONE, False
    if is_single:
        # P팀이 1:1 자동 매칭을 '대상 없음' 으로 바꿔 둔 Layer 는 내용이 바뀌어도 자동으로 되살리지 않고 다시 확인받는다
        overridden = (stale and len(choice['jayer']) == 1 and len(choice['extra']) == 1
                      and NO_MATCH in choice['picks'].values())
        if not overridden:
            return x_rows[0]['key'], STATUS_AUTO, False
    return NO_MATCH, STATUS_NEED, stale


def _resolve_confirmed(row, x_rows, pairs):
    """확정 뒤 J 행 하나의 (고른 XXXXXX key, 상태, 내용 변경 여부) — 확정 결과만 본다(자동 매칭을 새로 하지 않는다)."""
    if not x_rows:
        return NO_MATCH, STATUS_NONE, False
    pair = pairs.get(row['key'])
    if pair is None:
        return NO_MATCH, STATUS_NEED, True
    if not pair['extra']:
        return NO_MATCH, STATUS_NONE, False
    if pair['extra']['key'] not in {x['key'] for x in x_rows}:
        return NO_MATCH, STATUS_NEED, True
    return pair['extra']['key'], STATUS_DONE if pair['source'] == SOURCE_P else STATUS_AUTO, False


def evaluate(document):
    """매칭 결과를 계산한다(DB 를 바꾸지 않는다).

    반환 `{'enabled', 'keywords', 'rows': [{key, layer, sp, sd, pp, options, pick, status, changed}], 'extras': [...]}`.
    확정 뒤에는 확정 당시 키워드를 쓴다 — 나중에 키워드를 바꿔도 끝난 문서의 결과가 흔들리지 않는다.
    """
    confirmed = active_confirmation(document)
    keywords = confirmed['keywords'] if confirmed else current_keywords()
    if not keywords:
        return {'enabled': False, 'keywords': [], 'rows': [], 'extras': []}
    targets = _jayer_targets(document, keywords)
    extras = _extra_rows(document)
    j_by_layer, x_by_layer = _by_layer(targets), _by_layer(extras)
    choices = _stored(document).get('choices') or {}
    pairs = {p['jayer']['key']: p for p in confirmed['pairs']} if confirmed else {}

    rows = []
    for row in targets:
        # Layer 가 빈 행끼리는 같은 Layer 로 보지 않는다
        x_rows = x_by_layer.get(row['layer'], []) if row['layer'] else []
        if confirmed:
            pick, status, changed = _resolve_confirmed(row, x_rows, pairs)
        else:
            pick, status, changed = _resolve_open(row, j_by_layer[row['layer']], x_rows, choices.get(row['layer']))
        rows.append({**row, 'options': [x['key'] for x in x_rows], 'pick': pick, 'status': status, 'changed': changed})
    rows.sort(key=lambda r: _layer_order(r['layer']))
    return {'enabled': True, 'keywords': keywords, 'rows': rows, 'extras': extras}


def unresolved_layers(document):
    """P팀 확인이 남은 Layer 목록(중복 없이 Layer 순서)."""
    return list(dict.fromkeys(r['layer'] for r in evaluate(document)['rows'] if r['status'] == STATUS_NEED))


def _p_stage_steps(document):
    """이번 회차의 P·PV 단계 목록."""
    steps = list(document.approval_steps.all())
    max_round = max((s.round for s in steps), default=0)
    return [s for s in steps if s.round == max_round and s.agent in (P_AGENT, PV_AGENT)]


def can_edit(user, document):
    """매칭 수정 인가 — P 단계가 열린 뒤 최종 합의 전까지는 P팀 누구나(검토자 포함), 그 뒤에는 MASTER 만.

    MASTER 는 P 단계가 열린 뒤면 결재 완료 문서도 고칠 수 있다. 반려·중단 문서는 아무도 고칠 수 없다.
    """
    role = getattr(user, 'role', '')
    if role not in (*TEAM_ROLES, 'MASTER') or document.status not in ('under_review', 'approved'):
        return False
    steps = _p_stage_steps(document)
    if not any(s.agent == P_AGENT for s in steps):
        return False
    if role == 'MASTER':
        return True
    return document.status == 'under_review' and any(s.action == 'pending' for s in steps)


def save_picks(document, picks):
    """P팀이 고른 값을 저장한다. picks = {J 행 key: XXXXXX 행 key | ''}. 문제가 있으면 저장하지 않고 error 문자열을 돌려준다.

    보내지 않은 행은 지금 값을 그대로 둔다. 확정 뒤(MASTER)면 확정 결과도 함께 고친다.
    """
    result = evaluate(document)
    rows = {r['key']: r for r in result['rows']}
    for row_key, pick in picks.items():
        row = rows.get(row_key)
        if row is None or not row['options'] or (pick != NO_MATCH and pick not in row['options']):
            return ERROR_STALE

    data = _stored(document)
    choices = dict(data.get('choices') or {})
    x_by_layer = _by_layer(result['extras'])
    for layer in {rows[key]['layer'] for key in picks}:
        layer_rows = [r for r in result['rows'] if r['layer'] == layer]
        final = {r['key']: picks.get(r['key'], r['pick'])
                 for r in layer_rows if r['key'] in picks or r['status'] != STATUS_NEED}
        chosen = [x for x in final.values() if x]
        if len(chosen) != len(set(chosen)):
            return ERROR_DUPLICATE.format(layer=layer)
        choices[layer] = {'jayer': _keys(layer_rows), 'extra': _keys(x_by_layer[layer]), 'picks': final}

    updated = {**data, 'choices': choices}
    confirmed = active_confirmation(document)
    if confirmed:
        extras = {x['key']: x for x in result['extras']}
        kept = [p for p in confirmed['pairs'] if p['jayer']['key'] not in picks]
        changed = [_pair(rows[key], extras.get(pick), SOURCE_P) for key, pick in picks.items()]
        # claude 수정 (2026-12-30): P 합의 당시 값과 비교해 보여주려고 처음 고칠 때 원래 결과를 남긴다
        updated['confirmed'] = {
            **confirmed, 'baseline': confirmed.get('baseline', confirmed['pairs']), 'pairs': kept + changed,
        }
    document.extra_layer_match = updated
    document.save(update_fields=['extra_layer_match'])
    return None


def _row_content(row):
    return {k: row[k] for k in ('key', 'layer', 'sp', 'sd', 'pp')}


def _pair(row, extra, source):
    return {'jayer': _row_content(row), 'extra': _row_content(extra) if extra else None, 'source': source}


def confirm(document, round_no):
    """P 단계가 끝난 시점의 매칭 결과를 확정해 기록한다. 기능이 꺼져 있거나 확인이 남았으면 아무것도 하지 않는다."""
    result = evaluate(document)
    if not result['enabled'] or any(r['status'] == STATUS_NEED for r in result['rows']):
        return
    extras = {x['key']: x for x in result['extras']}
    document.extra_layer_match = {
        **_stored(document),
        'confirmed': {
            'round': round_no,
            'at': timezone.now().isoformat(),
            'keywords': result['keywords'],
            'pairs': [
                _pair(r, extras.get(r['pick']), SOURCE_AUTO if r['status'] == STATUS_AUTO else SOURCE_P)
                for r in result['rows'] if r['options']
            ],
        },
    }
    document.save(update_fields=['extra_layer_match'])


def clear_confirmation(document):
    """새 회차 상신 시 이전 회차의 확정 결과를 지운다(P팀이 고른 값은 남긴다). 저장은 호출부 책임."""
    document.extra_layer_match = {k: v for k, v in _stored(document).items() if k != 'confirmed'}


# claude 수정 (2026-12-30): P 합의 뒤 바뀐 매칭을 상세 모달에 표시하기 위해 추가 — 변경 시점 기록(record_change)과 당시 값 비교
def current_matches(document):
    """확정된 문서의 지금 매칭 {J 행 key: (고른 XXXXXX key, 확인 필요 여부)}. 확정 전이면 None."""
    if not active_confirmation(document):
        return None
    return {r['key']: (r['pick'], r['status'] == STATUS_NEED)
            for r in evaluate(document)['rows'] if r['pick'] or r['status'] == STATUS_NEED}


def record_change(document, before, user):
    """확정 뒤 매칭이 바뀌었으면 바꾼 사람과 때를 남긴다. before = 바꾸기 전 `current_matches`."""
    if before is None or current_matches(document) in (None, before):
        return
    data = _stored(document)
    by = getattr(user, 'username', '') or getattr(user, 'loginid', '')
    document.extra_layer_match = {
        **data,
        'confirmed': {**data['confirmed'], 'last_change': {'by': by, 'at': timezone.now().isoformat()}},
    }
    document.save(update_fields=['extra_layer_match'])


def _shown(row):
    return row['layer'], row['sp'], row['sd']


def _changes_after_confirm(rows, confirmed):
    """P 합의 당시와 달라진 매칭. 없으면 None.

    반환 `{'count', 'by', 'at', 'rows': {J 행 key: 당시 pair | None}, 'removed': [당시 pair]}`.
    - rows 의 None 은 당시에 없던 행이다. J-ayer 내용이 바뀌어 key 가 달라진 행은 SP 로 당시 행을 찾는다.
    - removed: 당시 짝이 있었는데 매칭 대상에서 빠진 행(ST 'X'·행 삭제·SD 키워드 없음).
    """
    baseline = {p['jayer']['key']: p for p in confirmed.get('baseline', confirmed['pairs'])}
    row_keys = {r['key'] for r in rows}
    left = [p for key, p in baseline.items() if key not in row_keys]
    changed = {}
    for row in rows:
        before = baseline.get(row['key'])
        if before is None:
            before = next((p for p in left if p['jayer']['sp'] == row['sp']), None)
            if before:
                left.remove(before)
        extra = before['extra'] if before else None
        if (row['status'] == STATUS_NEED or row['pick'] != (extra['key'] if extra else NO_MATCH)
                or (extra and _shown(before['jayer']) != _shown(row))):
            changed[row['key']] = before
    removed = [p for p in left if p['extra']]
    if not changed and not removed:
        return None
    last = confirmed.get('last_change') or {}
    return {'count': len(changed) + len(removed), 'by': last.get('by', ''), 'at': last.get('at'),
            'rows': changed, 'removed': removed}


def detail_payload(document, user):
    """상세 응답용 — 화면이 그대로 그리는 매칭 결과."""
    confirmed = active_confirmation(document)
    result = evaluate(document)
    return {
        **result,
        'changes': _changes_after_confirm(result['rows'], confirmed) if confirmed else None,
        'confirmed': bool(confirmed),
        'can_edit': bool(user) and can_edit(user, document),
    }


# claude 수정 (2026-12-30): '정규' 전용 외부 API 도 함께 쓰도록 external_payload 안에서 밖으로 뺐다
def _public_row(row):
    """외부로 내보내는 행 — 내부 key 는 뺀다."""
    return {'sp': row['sp'], 'sd': row['sd'], 'layer': row['layer'], 'pp': row['pp']}


def external_payload(document):
    """외부 API 응답용 — P팀 최종 합의 전에는 미확정, 뒤에는 짝이 있는 행만 내보낸다."""
    confirmed = active_confirmation(document)
    if not confirmed:
        return {'confirmed': False, 'confirmed_at': None, 'round': None, 'items': []}
    result = evaluate(document)
    extras = {x['key']: x for x in result['extras']}

    return {
        'confirmed': True,
        'confirmed_at': confirmed['at'],
        'round': confirmed['round'],
        'items': [
            {
                'layer': r['layer'],
                'source': SOURCE_AUTO if r['status'] == STATUS_AUTO else SOURCE_P,
                'extra': _public_row(extras[r['pick']]),
                'jayer': _public_row(r),
            }
            for r in result['rows'] if r['pick']
        ],
    }


# claude 수정 (2026-12-30): '정규' 매칭 전용 외부 API(/api/external/v1/extra-matches/) — 결재 진행 중 문서의 '정규' 탭 행 전부를 보낸다
def external_tab_payload(document):
    """'정규' 전용 외부 API 의 의뢰서 한 건.

    `external_payload` 와 달리 확정 전 문서와 짝이 없는 행도 보낸다 — 확정 여부는 `confirmed`, 행 상태는 `status` 로 구분한다.
    """
    confirmed = active_confirmation(document)
    result = evaluate(document)
    extras = {x['key']: x for x in result['extras']}
    return {
        'id': document.id,
        'title': document.title,
        'product_name': document.product_name,
        'status': document.status,
        'confirmed': bool(confirmed),
        'confirmed_at': confirmed['at'] if confirmed else None,
        'round': confirmed['round'] if confirmed else None,
        'rows': [
            {
                'layer': r['layer'],
                'status': r['status'],
                'jayer': _public_row(r),
                'extra': _public_row(extras[r['pick']]) if r['pick'] else None,
            }
            for r in result['rows']
        ],
    }
