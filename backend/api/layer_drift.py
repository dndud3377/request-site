"""J-layer/O-layer/XXXXXX 자동 채움 값의 '변경 감지' — 마스터 DB(PhotoStepS*) 드리프트 계산.

배경: 요청서 작성 화면은 라인+조리법(process_id)을 고르면 `PhotoStepS{1,3,4,5}`(eqptype='PMAINF')/
`PhotoStepS{1,3,4,5}Ov`(eqptype='POVLAY')를 조회해 J-layer/O-layer 표의 sp(STEPSEQ)/sd(설명)/
pp(레시피ID)/layerid(Layer)를 자동으로 채운다(`views.py` form_options_job_file_layer/ovl_layer와
프론트 `RequestPage/index.tsx` fetchJobFileLayerAndPopulateJayer/fetchOvlLayerAndPopulateOayer).

상신 이후 마스터 DB 값이 바뀌면 문서에 저장된 값과 어긋날 수 있다. 이 모듈은 결재 진행중
문서의 저장값과 현재 마스터 DB 값을 stepseq(sp) 기준으로 비교해 값 변경/행 삭제/신규 행 추가를
감지하고, 결과를 RequestDocument.layer_drift_* 필드에 캐시한다(스케줄러 10분 주기 갱신 —
`scheduler.py` sync_rtdb_options() 끝에서 호출, docs/CHANGE_STATUS.md 와 같은 "지연 허용" 철학).

XXXXXX(`PhotoStepS{1,3,4,5}Cd`, eqptype 임시값)는 Jayer/Oayer와 달리 요청서에 사용자가 편집하는
표가 없어 "저장값"이 없다. 대신 상신 계열 액션(submit/resubmit/requester-resubmit/peer-submit)
시점에 마스터 DB 값을 `RequestDocument.extra_layer_snapshot`에 스냅샷으로 캡처해두고, 그 값을
저장값 대용으로 삼아 동일하게 비교한다(`capture_extra_layer_snapshot`/`reset_document_drift` 참고).
"""
import json
import logging

from django.conf import settings
from django.db import transaction
from django.db.models import Max
from django.utils import timezone

from . import mailer, rejection_snapshots
from .models import (
    PhotoStepS1, PhotoStepS3, PhotoStepS4, PhotoStepS5,
    PhotoStepS1Ov, PhotoStepS3Ov, PhotoStepS4Ov, PhotoStepS5Ov,
    PhotoStepS1Cd, PhotoStepS3Cd, PhotoStepS4Cd, PhotoStepS5Cd,
    ApprovalStep, LayerFilterSet, PauseRequest, RequestDocument, WithdrawRequest,
)

logger = logging.getLogger(__name__)

# views.py form_options_job_file_layer/ovl_layer 의 라인별 모델 매핑과 동일해야 한다.
JOB_FILE_MODEL_MAP = {
    'line1': PhotoStepS1, 'line3': PhotoStepS3, 'line4': PhotoStepS4, 'line5': PhotoStepS5,
}
OVL_MODEL_MAP = {
    'line1': PhotoStepS1Ov, 'line3': PhotoStepS3Ov, 'line4': PhotoStepS4Ov, 'line5': PhotoStepS5Ov,
}
# XXXXXX(임시값, STEP_EXTRA_EQPTYPE) 전용 — Jayer/Oayer와 달리 요청서에 사용자가 편집하는 표가
# 없어 "저장값"이 없다. 대신 상신 시점에 이 맵으로 조회한 결과를 RequestDocument.extra_layer_snapshot
# 에 캡처해두고, 그 스냅샷을 저장값 대용으로 삼아 드리프트를 비교한다(capture_extra_layer_snapshot 참고).
EXTRA_MODEL_MAP = {
    'line1': PhotoStepS1Cd, 'line3': PhotoStepS3Cd, 'line4': PhotoStepS4Cd, 'line5': PhotoStepS5Cd,
}

# 결재 진행중으로 보는 상태 — 완료(approved)·반려(rejected)·임시저장(draft)은 대상에서 뺀다.
IN_PROGRESS_STATUSES = ('submitted', 'under_review', 'pause')

# 자동 반려 대상 상태 — 중단(pause)도 포함한다. 철회 확인 대기 중인 문서는 상태와 무관하게
# auto_reject_document 에서 제외한다(배지만 띄우고, 철회가 취소되면 바로 재판정).
AUTO_REJECT_STATUSES = ('under_review', 'pause')

# 자동 반려 단계 의견 머리말은 mailer 가 '자동 반려 문서' 판별(메일 제목·수신자)에도 쓴다.
AUTO_REJECT_COMMENT_PREFIX = mailer.AUTO_REJECT_COMMENT_PREFIX
# 반려 이력(RejectionSnapshot)에 남기는 반려자 — (loginid, 이름). 사람이 누른 반려가 아니다.
SYSTEM_REJECTER = ('system', '시스템(자동반려)')
# claude 수정 (2026-11-20): 자동 반려 단계의 처리자 이름 — 결재 경로 탭 등에서 담당자가 반려한 것처럼 보이지 않게 한다
# 반려 단계 ApprovalStep.acted_by_name 에 저장한다(System R 의 SYSTEM_R_ACTOR_NAME 과 같은 방식).
AUTO_REJECT_ACTOR_NAME = '변경 감지'

# 이 단계들이 현재 회차에서 전부 합의(approved)했으면 자동 반려하지 않고 배지만 띄운다.
# 문서에 없는 단계(예: ADI CD 변경의 O)는 비교 대상에서 빠진다.
PJO_AGENTS = ('P', 'PV', 'J', 'O')

# 3구역(CLAUDE.md "용어 정리") 단계 — 현재 회차에 이 중 하나라도 생성돼 있으면 3구역에 진입한 것이다.
# 단계는 구역이 열릴 때 만들어지므로 존재 여부로 판정한다. 'MAP 삭제'의 R/RV 는 P·J·O 와 함께
# 열리므로 여기 넣지 않아도 판정이 같다(일반 경로의 R/RV 는 2구역이라 넣으면 안 된다).
# 1·2구역 문서는 변경이 감지돼도 자동 반려하지 않고 배지만 띄운다.
# claude 수정 (2026-12-01): 후결자 분리 — 제품 후결자(PA)도 3구역 단계
ZONE3_AGENTS = ('P', 'PV', 'J', 'O', 'E', 'EV', 'RA', 'PA')

# 요청 기준(new_or_copy)이 이 값인 J/O-layer 행은 변경 감지 비교에서 뺀다(배지·자동 반려 모두 없음).
DRIFT_EXCLUDED_NEW_OR_COPY = ('layer삭제', '미진행')

# claude 수정 (2026-12-22): 미진행 행 비교 예외를 J 표의 J 공유 필터(LayerFilterSet) 행으로 한정(사용자 결정)
# J 공유 필터에 걸리는 미진행 행은 같은 J 표의 다른 행이 같은 layerid 를 ST O 계열로 진행하면 비교한다 — 그 Layer 는
# 실제로 진행되므로 마스터 DB 변경을 놓치지 않기 위함이다. O 표의 미진행 행과 layer삭제 행은 예외 없이 계속 뺀다.
DRIFT_NOT_PROCEEDING = '미진행'
# 위 예외에 쓰는 공유 필터의 대상 표(LayerFilterSet.table) — J 만.
DRIFT_FILTER_TABLE = 'J'
# ST 'O 계열' — 프론트 constants.ts isStO 와 같다('O' 또는 'O (D)').
DRIFT_ACTIVE_ST_VALUES = ('O', 'O (D)')

# claude 수정 (2026-10-22): stepseq 끝 문구로 변경 감지에서 빼는 예외 추가 — 값 변경·행 삭제·신규 추가 모두 무시
# stepseq(sp)가 이 문구로 끝나면(대소문자 무관) J-layer/O-layer/XXXXXX 모두 변경 감지 비교에서 뺀다
# (배지·자동 반려 모두 없음). 상신 후 마스터 DB 에 새로 생긴 행도 감지하지 않는다.
DRIFT_IGNORED_STEPSEQ_SUFFIXES = ('XYZ',)


def _is_ignored_stepseq(stepseq):
    """stepseq 가 DRIFT_IGNORED_STEPSEQ_SUFFIXES 중 하나로 끝나는가(대소문자 무관)."""
    value = str(stepseq or '').strip().upper()
    return bool(value) and any(
        suffix and value.endswith(suffix.upper()) for suffix in DRIFT_IGNORED_STEPSEQ_SUFFIXES
    )

LAYER_KEYS = ('jayer', 'oayer', 'extra')
LAYER_LABELS = {'jayer': 'J-layer', 'oayer': 'O-layer', 'extra': 'XXXXXX'}
# 반려 사유(단계 의견)에 나열하는 변경 건수 상한 — 초과분은 '외 N건' 으로 줄인다.
AUTO_REJECT_COMMENT_MAX_ITEMS = 5


def _row_dict(item, line, process):
    return {
        'line': line,
        'process': process,
        'processid': item.processid,
        'stepseq': item.stepseq,
        'descript': item.descript,
        'recipeid': item.recipeid,
        'areaname': item.areaname or '',
        'layerid': item.layerid or '',
        'updated': item.updated or '',
    }


def get_job_file_layer_rows(line, process):
    """views.py form_options_job_file_layer 와 동일한 조회(eqptype='PMAINF', stepseq 오름차순)."""
    model = JOB_FILE_MODEL_MAP.get(line)
    if not model:
        return []
    queryset = model.objects.filter(eqptype='PMAINF', processid=process).order_by('stepseq')
    return [_row_dict(item, line, process) for item in queryset]


def get_ovl_layer_rows(line, process):
    """views.py form_options_ovl_layer 와 동일한 조회(eqptype='POVLAY', stepseq 오름차순)."""
    model = OVL_MODEL_MAP.get(line)
    if not model:
        return []
    queryset = model.objects.filter(eqptype='POVLAY', processid=process).order_by('stepseq')
    return [_row_dict(item, line, process) for item in queryset]


def get_extra_layer_rows(line, process):
    """views.py form_options_extra_layer 와 동일한 조회(eqptype=XXXXXX 임시값, stepseq 오름차순).

    eqptype 값은 scheduler.STEP_EXTRA_EQPTYPE(TODO: 실제 값 확정 전 임시값)을 그대로 재사용한다.
    scheduler.py 가 모듈 최상단에서 `from . import layer_drift` 를 하므로, 여기서 scheduler를
    모듈 최상단에서 import하면 순환 import가 된다 — 호출 시점에만 필요한 상수라 함수 내부에서
    지연 import한다.
    """
    from .scheduler import STEP_EXTRA_EQPTYPE
    model = EXTRA_MODEL_MAP.get(line)
    if not model:
        return []
    queryset = model.objects.filter(eqptype=STEP_EXTRA_EQPTYPE, processid=process).order_by('stepseq')
    return [_row_dict(item, line, process) for item in queryset]


def _saved_entry(stepseq, saved):
    """저장된 J/O-layer 행(sp/sd/pp/layerid)을 변경 현황(PhotoStepChangeRow)과 같은 모양으로 변환.

    저장된 행에는 areaname 이 없어(J/O-layer 표에 그 컬럼이 없다) 빈 값으로 채운다.
    """
    return {'stepseq': stepseq, 'descript': saved.get('sd', ''), 'recipeid': saved.get('pp', ''),
            'areaname': '', 'layerid': saved.get('layerid', '')}


def _live_entry(live):
    return {'stepseq': live['stepseq'], 'descript': live['descript'], 'recipeid': live['recipeid'],
            'areaname': live.get('areaname', ''), 'layerid': live['layerid']}


def _layerid_key(row):
    """행의 layerid 를 앞뒤 공백을 뺀 문자열로 돌려준다(같은 Layer 판정용)."""
    return str(row.get('layerid') or '').strip()


def _is_active_st(row):
    """행의 ST 가 'O 계열'(DRIFT_ACTIVE_ST_VALUES)인가."""
    return str(row.get('st') or '').strip() in DRIFT_ACTIVE_ST_VALUES


# claude 수정 (2026-12-22): 미진행 행 비교 예외 판정용 J 공유 필터 키워드 조회 추가
def _get_jayer_filter_words():
    """지금 저장된 J 공유 필터들의 키워드(words) 목록."""
    return list(LayerFilterSet.objects.filter(table=DRIFT_FILTER_TABLE).values_list('words', flat=True))


# claude 수정 (2026-12-22): 미진행 행은 공유 필터(filter_words_list)에 걸릴 때만 예외로 비교하도록 조건 추가
def _drift_excluded_seqs(saved_rows, filter_words_list=()):
    """변경 감지 비교에서 뺄 stepseq 집합 — 요청 기준이 DRIFT_EXCLUDED_NEW_OR_COPY 인 저장 행의 sp.

    단 '미진행' 행은 아래 두 조건을 모두 만족하면 빼지 않고 일반 행처럼 비교한다(배지·자동 반려 모두).
      - filter_words_list(공유 필터 키워드 목록) 중 하나에 걸린다. 행에는 미진행이 된 이유가 저장되지 않으므로
        **지금 저장된** 필터와 행의 SP·SD·PP 로 판정한다. 목록이 비면(O 표 포함) 미진행 행은 모두 뺀다.
      - 같은 표의 **다른 행**이 같은 layerid(공백 제외, 빈 값 아님)를 ST O 계열로 갖고 있다 — 그 Layer 는 진행된다.
    """
    active_counts = {}
    for row in saved_rows:
        layerid = _layerid_key(row)
        if layerid and _is_active_st(row):
            active_counts[layerid] = active_counts.get(layerid, 0) + 1

    excluded = set()
    for row in saved_rows:
        if not row.get('sp') or row.get('new_or_copy') not in DRIFT_EXCLUDED_NEW_OR_COPY:
            continue
        if row.get('new_or_copy') == DRIFT_NOT_PROCEEDING:
            layerid = _layerid_key(row)
            others = active_counts.get(layerid, 0) - (1 if _is_active_st(row) else 0)
            if layerid and others > 0 and any(LayerFilterSet.row_matches(words, row) for words in filter_words_list):
                continue
        excluded.add(row.get('sp'))
    return excluded


# claude 수정 (2026-12-22): 미진행 행 비교 예외에 쓸 공유 필터 키워드(filter_words_list) 인자 추가 — J 표만 넘긴다
def _diff_rows(saved_rows, live_rows, filter_words_list=()):
    """저장된 행 전체(자동채움 + 수동입력)와 현재 마스터 DB 행을 stepseq(sp) 기준으로 비교해
    `docs/CHANGE_STATUS.md`(변경 현황) 화면과 같은 {removed, added} 모양으로 반환한다.

    행 삭제(저장에는 있는데 DB에 없음)·신규 행 추가(DB에는 있는데 저장에 없음)는 각각 그대로
    removed/added 한 건씩이고, 값 변경(sd/pp/layerid)은 변경 현황과 동일하게 옛 값 removed +
    새 값 added 한 쌍으로 표현한다 — PhotoStepChangeLog 도 값이 바뀐 행을 이렇게 남긴다.

    요청 기준(new_or_copy)이 DRIFT_EXCLUDED_NEW_OR_COPY(layer삭제·미진행)인 저장 행의 stepseq 는
    저장값·마스터 값 양쪽에서 빼고 비교한다 — 저장 행만 빼면 마스터에 남은 같은 stepseq 가
    '신규 추가'로 잡히기 때문이다. 단 filter_words_list(공유 필터 키워드)에 걸리고 같은 표에 같은
    layerid 의 ST O 계열 행이 있는 '미진행' 행은 빼지 않는다(`_drift_excluded_seqs`).
    DRIFT_IGNORED_STEPSEQ_SUFFIXES 로 끝나는 stepseq 도 같은 이유로 양쪽에서 뺀다.
    """
    excluded_seqs = _drift_excluded_seqs(saved_rows, filter_words_list)
    saved_by_seq = {row.get('sp'): row for row in saved_rows
                    if row.get('sp') and row.get('sp') not in excluded_seqs
                    and not _is_ignored_stepseq(row.get('sp'))}
    live_by_seq = {row['stepseq']: row for row in live_rows
                   if row.get('stepseq') and row['stepseq'] not in excluded_seqs
                   and not _is_ignored_stepseq(row['stepseq'])}

    removed = []
    added = []
    for stepseq, saved in saved_by_seq.items():
        live = live_by_seq.get(stepseq)
        saved_entry = _saved_entry(stepseq, saved)
        if live is None:
            removed.append(saved_entry)
            continue
        live_entry = _live_entry(live)
        if (saved_entry['descript'], saved_entry['recipeid'], saved_entry['layerid']) \
                != (live_entry['descript'], live_entry['recipeid'], live_entry['layerid']):
            removed.append(saved_entry)
            added.append(live_entry)

    for stepseq, live in live_by_seq.items():
        if stepseq not in saved_by_seq:
            added.append(_live_entry(live))

    return {'removed': removed, 'added': added}


# claude 수정 (2026-10-22): DRIFT_IGNORED_STEPSEQ_SUFFIXES 로 끝나는 stepseq 를 스냅샷·마스터 값 양쪽에서 제외
def _diff_snapshot_rows(saved_rows, live_rows):
    """상신 시점 스냅샷(saved_rows)과 현재 마스터 DB 값(live_rows)을 stepseq 기준으로 비교한다.

    XXXXXX(CD) 전용 — Jayer/Oayer의 `_diff_rows()`와 달리 saved_rows도 이미 `_row_dict()`와 같은
    포맷(stepseq/descript/recipeid/areaname/layerid)이라 `_saved_entry()` 같은 포맷 변환이 필요
    없다. 비교 값은 Jayer/Oayer와 동일하게 descript/recipeid/layerid 세 컬럼만 쓴다.
    DRIFT_IGNORED_STEPSEQ_SUFFIXES 로 끝나는 stepseq 는 `_diff_rows()` 와 같이 양쪽에서 뺀다.
    """
    saved_by_seq = {row['stepseq']: row for row in saved_rows
                    if row.get('stepseq') and not _is_ignored_stepseq(row['stepseq'])}
    live_by_seq = {row['stepseq']: row for row in live_rows
                   if row.get('stepseq') and not _is_ignored_stepseq(row['stepseq'])}

    removed = []
    added = []
    for stepseq, saved in saved_by_seq.items():
        live = live_by_seq.get(stepseq)
        saved_entry = _live_entry(saved)
        if live is None:
            removed.append(saved_entry)
            continue
        live_entry = _live_entry(live)
        if (saved_entry['descript'], saved_entry['recipeid'], saved_entry['layerid']) \
                != (live_entry['descript'], live_entry['recipeid'], live_entry['layerid']):
            removed.append(saved_entry)
            added.append(live_entry)

    for stepseq, live in live_by_seq.items():
        if stepseq not in saved_by_seq:
            added.append(_live_entry(live))

    return {'removed': removed, 'added': added}


# claude 수정 (2026-12-22): 미진행 행 비교 예외용 J 공유 필터 키워드(jayer_filter_words) 인자 추가 — O 표에는 적용하지 않는다
def compute_document_layer_drift(document, job_file_rows=None, ovl_rows=None, extra_rows=None,
                                 jayer_filter_words=None):
    """문서 하나의 J-layer/O-layer/XXXXXX diff 를 계산한다. line/process_id 가 없으면 빈 결과.

    job_file_rows/ovl_rows/extra_rows 를 넘기면(배치 조회 결과) DB 를 다시 조회하지 않고 그대로
    쓴다 — recompute_all_in_progress 의 라인당 배치 조회 결과를 문서별로 재사용하기 위함.
    None 이면(단일 문서 호출부는 그대로) 기존처럼 문서 하나 기준으로 직접 조회한다.
    jayer_filter_words(J 공유 필터 키워드 목록)도 같은 방식이다 — J-layer 비교에만 쓴다.

    Only MAP·MAP 삭제 요청서는 검토 대상에서 제외한다 — 프론트가 이 두 목적에서는 J-layer/
    O-layer 표를 강제로 비우지만(작성 화면에 그 표 자체가 없다) line/process_id 는 그대로
    남아 있어, XXXXXX(CD) 구분만으로도 이 문서들에 '변경 감지' 배지가 뜰 수 있었다(2026-09).

    ADI CD 변경 요청서도 J-layer/O-layer 표가 없어(작성 화면에 렌더되지 않는다) 그 두 구분은
    비교하지 않고 XXXXXX(CD)만 비교한다(2026-09) — Only MAP·MAP 삭제(검토 자체를 제외)와 달리
    이 목적은 P·J 결재 단계가 실제로 존재하므로 XXXXXX 변경 감지는 계속 의미가 있다.
    """
    empty_group = {'removed': [], 'added': []}
    if document.is_only_map() or document.is_map_delete_edit():
        return {'jayer': dict(empty_group), 'oayer': dict(empty_group), 'extra': dict(empty_group)}

    data = document.get_detail()
    detail = data.get('detail', {}) or {}
    line = detail.get('line') or ''
    process = detail.get('process_id') or ''
    if not line or not process:
        return {'jayer': dict(empty_group), 'oayer': dict(empty_group), 'extra': dict(empty_group)}

    skip_jayer_oayer = document.is_adi_cd_change()

    if skip_jayer_oayer:
        jayer_diff = dict(empty_group)
        oayer_diff = dict(empty_group)
    else:
        # 자동채움(loaded=true) 행뿐 아니라 수동 입력 행(loaded=false)도 비교 대상에 포함한다(2026-09).
        jayer_saved = data.get('jayerRows') or []
        oayer_saved = data.get('oayerRows') or []
        if job_file_rows is None:
            job_file_rows = get_job_file_layer_rows(line, process)
        if ovl_rows is None:
            ovl_rows = get_ovl_layer_rows(line, process)
        if jayer_filter_words is None:
            jayer_filter_words = _get_jayer_filter_words()
        jayer_diff = _diff_rows(jayer_saved, job_file_rows, jayer_filter_words)
        oayer_diff = _diff_rows(oayer_saved, ovl_rows)

    if extra_rows is None:
        extra_rows = get_extra_layer_rows(line, process)

    if document.extra_layer_snapshot:
        try:
            extra_saved = json.loads(document.extra_layer_snapshot)
        except (json.JSONDecodeError, TypeError):
            extra_saved = []
        extra_diff = _diff_snapshot_rows(extra_saved, extra_rows)
    else:
        # 스냅샷을 한 번도 캡처한 적 없는 문서(이 기능이 생기기 전에 이미 상신된 문서) — 빈
        # 문자열은 "캡처했는데 0건이었다"(그 경우엔 capture_extra_layer_snapshot이 `'[]'`를
        # 저장하므로 non-empty 문자열이 된다)와 구분되는, "비교 기준 자체가 없다"는 뜻이다.
        # 비교 기준이 없는 상태에서 그냥 빈 리스트로 취급해 비교하면 현재 마스터 DB에 있는
        # XXXXXX 행이 전부 '신규 추가'로 오탐된다 — 대신 비교 자체를 하지 않는다. 다음
        # 상신 계열 액션(reset_document_drift)이 스냅샷을 캡처하면 그때부터 정상 비교된다.
        extra_diff = dict(empty_group)

    return {'jayer': jayer_diff, 'oayer': oayer_diff, 'extra': extra_diff}


def recompute_document(document, job_file_rows=None, ovl_rows=None, extra_rows=None):
    """문서 하나의 drift 를 다시 계산해 캐시 필드를 채운다(저장은 호출부 책임). 감지 여부(bool) 반환.

    job_file_rows/ovl_rows/extra_rows 는 compute_document_layer_drift 와 동일 — 배치 조회 결과
    재사용용. 단일 문서 호출부(예: 온디맨드 API)는 그대로 인자 없이 호출하면 되고, 이 함수가
    바로 save 까지 한다(하위 호환). recompute_all_in_progress 는 저장을 bulk_update 로 묶으므로
    이 함수를 직접 쓰지 않고 compute_document_layer_drift 를 쓴다.
    """
    diff = compute_document_layer_drift(document, job_file_rows=job_file_rows, ovl_rows=ovl_rows, extra_rows=extra_rows)
    detected = any(diff[layer][kind] for layer in ('jayer', 'oayer', 'extra') for kind in ('removed', 'added'))
    document.layer_drift_detected = detected
    document.layer_drift_detail = json.dumps(diff, ensure_ascii=False) if detected else ''
    document.layer_drift_checked_at = timezone.now()
    document.save(update_fields=['layer_drift_detected', 'layer_drift_detail', 'layer_drift_checked_at'])
    return detected


# claude 수정 (2026-12-11): .env 칸별 '자동 반려 제외' 키워드 판정 추가 — 걸리는 행은 배지만 띄우고 반려하지 않는다
def _is_no_reject_entry(entry):
    """diff 항목(stepseq/descript/recipeid/layerid)의 값 중 하나라도 그 칸의 '자동 반려 제외' 키워드를
    포함하는가(대소문자 무관·부분 일치). 키워드는 settings.LAYER_DRIFT_NO_REJECT_KEYWORDS — 비어 있으면 늘 False.
    """
    if not entry:
        return False
    keywords_by_field = getattr(settings, 'LAYER_DRIFT_NO_REJECT_KEYWORDS', None) or {}
    for field, keywords in keywords_by_field.items():
        value = str(entry.get(field) or '').upper()
        if value and any(keyword and keyword.upper() in value for keyword in keywords or ()):
            return True
    return False


def _critical_changes(diff):
    """diff 에서 자동 반려 대상인 변경만 뽑아 정렬된 튜플 리스트로 돌려준다.

    대상: stepseq 행 삭제·신규 추가, 같은 stepseq 의 recipeid·layerid 변경. descript(설명)만 바뀐
    경우는 배지만 띄우고 자동 반려하지 않으므로 여기서 제외된다. 값 변경은 diff 에서 옛 값
    removed + 새 값 added 한 쌍으로 표현되므로 stepseq 로 묶어서 판정한다.

    '자동 반려 제외' 키워드(`_is_no_reject_entry`)가 옛 값·새 값 어느 쪽에든 걸리는 행도 제외한다
    (2026-12-11) — 배지·diff 는 그대로 남고, 나머지 변경만으로 2연속 판정·반려 사유를 만든다.

    튜플: (layer, stepseq, kind, 옛 recipeid, 옛 layerid, 새 recipeid, 새 layerid) — kind 는
    'removed'/'added'/'changed'. '같은 변경이 연속 감지됐는지' 비교에도 그대로 쓴다.
    """
    changes = []
    for layer in LAYER_KEYS:
        group = (diff or {}).get(layer) or {}
        removed = {e.get('stepseq'): e for e in group.get('removed') or []}
        added = {e.get('stepseq'): e for e in group.get('added') or []}
        for stepseq in set(removed) | set(added):
            old = removed.get(stepseq)
            new = added.get(stepseq)
            if _is_no_reject_entry(old) or _is_no_reject_entry(new):
                continue
            if old is not None and new is not None:
                if (old.get('recipeid', ''), old.get('layerid', '')) != (new.get('recipeid', ''), new.get('layerid', '')):
                    changes.append((layer, stepseq, 'changed', old.get('recipeid', ''), old.get('layerid', ''),
                                    new.get('recipeid', ''), new.get('layerid', '')))
            elif old is not None:
                changes.append((layer, stepseq, 'removed', old.get('recipeid', ''), old.get('layerid', ''), '', ''))
            else:
                changes.append((layer, stepseq, 'added', '', '', new.get('recipeid', ''), new.get('layerid', '')))
    return sorted(changes)


def _cached_critical_changes(document):
    """직전 주기에 캐시된 layer_drift_detail 의 자동 반려 대상 변경. 캐시가 없거나 깨졌으면 빈 리스트."""
    try:
        cached = json.loads(document.layer_drift_detail) if document.layer_drift_detail else {}
    except (json.JSONDecodeError, TypeError):
        cached = {}
    return _critical_changes(cached)


def _auto_reject_comment(changes):
    """반려 사유(단계 의견). 머리말 + 변경 요약(최대 AUTO_REJECT_COMMENT_MAX_ITEMS건)."""
    parts = []
    for layer, stepseq, kind, old_recipe, old_layer, new_recipe, new_layer in changes[:AUTO_REJECT_COMMENT_MAX_ITEMS]:
        label = f'{LAYER_LABELS[layer]} STEP {stepseq}'
        if kind == 'removed':
            parts.append(f'{label} 삭제')
        elif kind == 'added':
            parts.append(f'{label} 추가')
        else:
            parts.append(f'{label} recipeid {old_recipe}→{new_recipe}, layerid {old_layer}→{new_layer}')
    extra = len(changes) - AUTO_REJECT_COMMENT_MAX_ITEMS
    suffix = f' 외 {extra}건' if extra > 0 else ''
    return f'{AUTO_REJECT_COMMENT_PREFIX} 마스터 DB 변경 감지: ' + '; '.join(parts) + suffix


def is_pjo_agreed(document):
    """현재 회차의 P(PV 포함)·J·O 단계가 하나 이상 있고 전부 합의(approved)했는지.

    합의가 끝난 문서는 마스터 DB 변경이 감지돼도 자동 반려하지 않고 '변경 감지' 배지만 띄운다.
    E/EV·RA·PA·R/RV 단계는 보지 않는다.
    """
    max_round = ApprovalStep.objects.filter(document=document).aggregate(Max('round'))['round__max']
    if max_round is None:
        return False
    actions = list(ApprovalStep.objects.filter(
        document=document, round=max_round, agent__in=PJO_AGENTS,
    ).values_list('action', flat=True))
    return bool(actions) and all(action == 'approved' for action in actions)


def is_in_zone3(document):
    """현재 회차가 3구역에 진입했는지 — 3구역 단계(ZONE3_AGENTS)가 하나라도 생성돼 있으면 True.

    자동 반려는 3구역 진입 문서에만 적용한다. 1구역(PL·SA)·2구역(R/RV) 진행 중인 문서는
    '변경 감지' 배지만 띄운다.
    """
    max_round = ApprovalStep.objects.filter(document=document).aggregate(Max('round'))['round__max']
    if max_round is None:
        return False
    return ApprovalStep.objects.filter(
        document=document, round=max_round, agent__in=ZONE3_AGENTS,
    ).exists()


def auto_reject_document(document_id, changes):
    """마스터 DB 변경이 확정된 문서를 자동 반려한다. 반려했으면 True, 건너뛰면 False.

    기존 반려(`reject_step`)와 같은 경로를 그대로 쓴다 — 단계 rejected 표시 → 문서 rejected →
    반려 이력(RejectionSnapshot) 적재 → 반려 메일. 반려를 누른 사람이 없으므로 현재 회차의 가장
    앞선 대기 단계 하나를 반려 단계로 삼고(변경된 레이어와 맞추지 않는다), 단계 의견에
    `[자동반려]` 머리말과 변경 요약을 남긴다.

    건너뛰는 경우: 저장된 감지값이 더 이상 이 변경이 아님(그 사이 재상신으로 초기화됨) ·
    이미 상태가 바뀜(under_review/pause 아님) · 철회 확인 대기 중(결재 동결 —
    철회가 취소되면 cancel_withdraw 가 다시 판정한다) · 3구역 미진입(1·2구역 — 배지만 띄운다 —
    `is_in_zone3`) · P·J·O 합의 완료(배지만 띄운다 — `is_pjo_agreed`) · 대기 단계가 없음.
    """
    with transaction.atomic():
        document = RequestDocument.objects.select_for_update().get(pk=document_id)
        if document.status not in AUTO_REJECT_STATUSES:
            return False
        if _cached_critical_changes(document) != changes:
            return False
        if WithdrawRequest.objects.filter(document=document, state='requested').exists():
            return False
        if not is_in_zone3(document):
            return False
        if is_pjo_agreed(document):
            return False

        max_round = ApprovalStep.objects.filter(document=document).aggregate(Max('round'))['round__max']
        step = ApprovalStep.objects.select_for_update().filter(
            document=document, round=max_round, action='pending',
        ).order_by('id').first()
        if step is None:
            logger.warning(f"[layer_drift] 문서 {document_id} 자동 반려 불가 — 현재 회차에 대기 단계가 없다")
            return False

        # claude 수정 (2026-11-20): 처리자를 '변경 감지'로 기록 — 화면·메일 본문에 담당자 대신 표시(수신자 판정은 그대로)
        step.action = 'rejected'
        step.acted_at = timezone.now()
        step.comment = _auto_reject_comment(changes)
        step.acted_by = None
        step.acted_by_name = AUTO_REJECT_ACTOR_NAME
        step.save()

        # 반려로 회차가 종료되면 진행 중이던 중단 요청은 무효 처리한다. 중단(pause) 문서는 확정된
        # 요청(confirmed)까지 닫아야 재상신 후 새 중단 요청이 막히지 않는다.
        PauseRequest.objects.filter(
            document=document, state__in=('requested', 'confirmed'),
        ).update(state='cancelled')

        document.status = 'rejected'
        document.save()

        rejection_snapshots.create_from_reject(
            document, step, actor=SYSTEM_REJECTER, layer_drift_detected=True,
        )
        mailer.enqueue_rejected(document)
    logger.info(f"[layer_drift] 문서 {document_id} 자동 반려 완료 — {len(changes)}건")
    return True


def auto_reject_if_confirmed(document):
    """문서 하나를 지금 다시 판정해, 직전 주기 캐시와 같은 변경이 계속되면 자동 반려한다.

    철회 요청이 취소된 직후처럼 '다음 스케줄러 주기를 기다리지 않고 바로' 판정해야 할 때 쓴다.
    스케줄러와 같은 규칙(같은 변경이 2번 연속 감지돼야 반려)을 따르므로, 직전 주기에 아직
    감지되지 않았던 변경은 반려하지 않고 다음 주기 판정에 맡긴다. 반려했으면 True.
    """
    changes = _critical_changes(compute_document_layer_drift(document))
    if not changes or changes != _cached_critical_changes(document):
        return False
    return auto_reject_document(document.pk, changes)


def _batch_fetch_layer_rows(lines_and_processes):
    """(line, process) 조합 집합을 받아 라인당 1쿼리(processid__in)로 job_file/ovl/extra 행을
    미리 조회한다.

    반환: (job_file_cache, ovl_cache, extra_cache) — 각각 {(line, process): [row, ...]} 딕셔너리.
    문서 수(N)에 비례하지 않고 실제 등장하는 라인 수(최대 4개)에만 비례한 쿼리를 낸다.
    """
    from .scheduler import STEP_EXTRA_EQPTYPE

    lines = {line for line, _process in lines_and_processes}

    def _build_cache(model_map, eqptype):
        cache = {}
        for line in lines:
            model = model_map.get(line)
            if not model:
                continue
            processes = {process for l, process in lines_and_processes if l == line}
            if not processes:
                continue
            queryset = model.objects.filter(
                eqptype=eqptype, processid__in=processes,
            ).order_by('processid', 'stepseq')
            for item in queryset:
                cache.setdefault((line, item.processid), []).append(_row_dict(item, line, item.processid))
        return cache

    job_file_cache = _build_cache(JOB_FILE_MODEL_MAP, 'PMAINF')
    ovl_cache = _build_cache(OVL_MODEL_MAP, 'POVLAY')
    extra_cache = _build_cache(EXTRA_MODEL_MAP, STEP_EXTRA_EQPTYPE)
    return job_file_cache, ovl_cache, extra_cache


def recompute_all_in_progress():
    """결재 진행중 문서 전체를 다시 계산한다 — 스케줄러(sync_rtdb_options) 주기마다 호출.

    이미 감지된 문서도 스킵하지 않고 매번 다시 계산해, 배지가 떠 있는 동안에도 최신 diff 로
    갱신되도록 한다. 문서 하나가 실패해도 나머지 문서 계산·저장에 영향 주지 않는다(실패한
    문서만 bulk_update 대상에서 빠진다).

    N개 문서 개별 조회(2N 쿼리) + 개별 save(N 쿼리) 대신, 라인당 배치 조회(최대 8쿼리) +
    bulk_update(청크당 1쿼리)로 묶어 문서 수에 비례하던 쿼리 수를 줄인다.

    계산 도중 재상신된 문서(reset_document_drift 가 layer_drift_checked_at 을 바꾼 문서)는 옛
    저장값으로 계산한 결과이므로 이번 주기의 저장·반려에서 뺀다 — 재상신 직후의 초기화를 덮어쓰거나
    옛 결과로 반려하지 않도록. 다음 주기부터 다시 정상 감지 대상이다.
    """
    documents = list(RequestDocument.objects.filter(status__in=IN_PROGRESS_STATUSES))
    loaded_checked_at = {document.pk: document.layer_drift_checked_at for document in documents}

    doc_lines_processes = []
    for document in documents:
        detail = (document.get_detail().get('detail') or {})
        line = detail.get('line') or ''
        process = detail.get('process_id') or ''
        if line and process:
            doc_lines_processes.append((line, process))

    job_file_cache, ovl_cache, extra_cache = _batch_fetch_layer_rows(doc_lines_processes)
    # claude 수정 (2026-12-22): J 공유 필터 키워드는 주기마다 한 번만 읽어 모든 문서에 쓴다
    jayer_filter_words = _get_jayer_filter_words()

    to_update = []
    to_reject = []
    for document in documents:
        try:
            detail = (document.get_detail().get('detail') or {})
            line = detail.get('line') or ''
            process = detail.get('process_id') or ''
            job_rows = job_file_cache.get((line, process), [])
            ovl_rows = ovl_cache.get((line, process), [])
            extra_rows = extra_cache.get((line, process), [])
            # 직전 주기 캐시는 아래에서 덮어쓰기 전에 읽는다 — 같은 변경이 2번 연속 감지돼야 반려한다.
            previous_changes = _cached_critical_changes(document)
            diff = compute_document_layer_drift(
                document, job_file_rows=job_rows, ovl_rows=ovl_rows, extra_rows=extra_rows,
                jayer_filter_words=jayer_filter_words,
            )
            detected = any(diff[layer][kind] for layer in LAYER_KEYS for kind in ('removed', 'added'))
            document.layer_drift_detected = detected
            document.layer_drift_detail = json.dumps(diff, ensure_ascii=False) if detected else ''
            document.layer_drift_checked_at = timezone.now()
            to_update.append(document)

            changes = _critical_changes(diff)
            if changes and changes == previous_changes:
                to_reject.append((document.id, changes))
        except Exception as e:
            logger.error(f"[layer_drift] 문서 {document.id} 변경 감지 계산 실패: {e}", exc_info=True)

    if to_update:
        with transaction.atomic():
            # 저장 직전에 잠그고 다시 읽어, 목록 조회 이후 재상신된 문서를 걸러낸다(pk 순서로 잠근다).
            current_checked_at = dict(
                RequestDocument.objects.select_for_update()
                .filter(pk__in=[document.pk for document in to_update])
                .order_by('pk').values_list('pk', 'layer_drift_checked_at')
            )
            stale_ids = {
                pk for pk, checked_at in loaded_checked_at.items()
                if pk in current_checked_at and current_checked_at[pk] != checked_at
            }
            to_update = [document for document in to_update if document.pk not in stale_ids]
            to_reject = [(document_id, changes) for document_id, changes in to_reject
                         if document_id not in stale_ids]
            if to_update:
                RequestDocument.objects.bulk_update(
                    to_update, ['layer_drift_detected', 'layer_drift_detail', 'layer_drift_checked_at'],
                )

    # 캐시(배지)를 먼저 저장한 뒤 반려한다. 문서마다 별도 트랜잭션이라 한 문서가 실패해도 나머지는 계속된다.
    for document_id, changes in to_reject:
        try:
            auto_reject_document(document_id, changes)
        except Exception as e:
            logger.error(f"[layer_drift] 문서 {document_id} 자동 반려 실패: {e}", exc_info=True)


def capture_extra_layer_snapshot(document):
    """상신 시점 XXXXXX(CD) 마스터 DB 값을 스냅샷으로 캡처해 인스턴스 필드에 채운다(저장은
    호출부 책임 — reset_document_drift 가 다른 필드와 함께 한 번에 save 한다).

    Jayer/Oayer는 요청서 작성 화면에 사용자가 편집하는 표가 있어 그 저장값을 드리프트 비교의
    기준으로 쓰지만, XXXXXX는 그런 입력 화면이 없다. 대신 이 시점(상신 계열 액션)의 마스터 DB
    값을 그대로 스냅샷으로 캡처해 다음 비교의 기준점(저장값 대용)으로 삼는다.
    """
    detail = (document.get_detail().get('detail') or {})
    line = detail.get('line') or ''
    process = detail.get('process_id') or ''
    rows = get_extra_layer_rows(line, process) if line and process else []
    document.extra_layer_snapshot = json.dumps(rows, ensure_ascii=False)


# claude 수정 (2026-12-22): ACS check — XXXXXX 스냅샷에서 Layer 가 중복된 행 중 하나를 고르는 판정
def acs_duplicate_layers(document):
    """XXXXXX 스냅샷에서 Layer 가 2행 이상 겹치는 묶음을 `{layerid: [행 순번, ...]}` 로 돌려준다.

    Layer 는 앞뒤 공백을 빼고 비교하며, 빈 값끼리는 중복으로 보지 않는다. 스냅샷이 없거나
    깨져 있으면 중복이 없는 것으로 본다. 프론트 `acsDuplicateLayers`(utils/acsCheck.ts)와 같은 규칙이다.
    """
    try:
        rows = json.loads(document.extra_layer_snapshot or '[]')
    except (TypeError, ValueError):
        return {}
    if not isinstance(rows, list):
        return {}
    groups = {}
    for index, row in enumerate(rows):
        layerid = _layerid_key(row) if isinstance(row, dict) else ''
        if layerid:
            groups.setdefault(layerid, []).append(index)
    return {layerid: indexes for layerid, indexes in groups.items() if len(indexes) > 1}


def is_acs_selection_complete(document, selections):
    """selections 가 중복 Layer 를 빠짐없이, 묶음 안의 행 하나씩으로 채웠는지 여부."""
    if not isinstance(selections, dict):
        return False
    groups = acs_duplicate_layers(document)
    # bool 은 int 의 하위 타입이라 True 가 1번 행으로 통과하지 않게 타입을 정확히 본다.
    return set(selections) == set(groups) and all(
        type(selections[layerid]) is int and selections[layerid] in indexes
        for layerid, indexes in groups.items()
    )


def is_acs_check_done(document):
    """이 문서의 ACS check 가 끝났는지 여부 — 중복 Layer 가 없으면 할 일이 없으므로 True."""
    return is_acs_selection_complete(document, (document.acs_check or {}).get('selections') or {})


def reset_document_drift(document):
    """재상신 시점에 배지를 무조건 초기화하고(재계산이 아니라 리셋 — 다음 스케줄러 주기부터 다시
    감지 대상) XXXXXX 스냅샷도 이 시점 값으로 새로 캡처한다.
    """
    capture_extra_layer_snapshot(document)
    # claude 수정 (2026-12-22): ACS check 선택은 스냅샷 행 순번을 가리키므로 스냅샷과 함께 비운다(재상신하면 다시 고른다)
    document.acs_check = {}
    document.layer_drift_detected = False
    document.layer_drift_detail = ''
    document.layer_drift_checked_at = timezone.now()
    document.save(update_fields=[
        'extra_layer_snapshot', 'acs_check', 'layer_drift_detected', 'layer_drift_detail', 'layer_drift_checked_at',
    ])
