"""
⚠️ MASKING 처리된 파일

이 파일에 포함된 비즈니스 용어는 {{ko.json}} 키로 마스킹되어 있습니다.
원래 용어를 확인하려면 다음 파일을 참조하세요:
- frontend/src/locales/ko.json

"""
import os
import time
import uuid
import logging
# claude 수정 (2026-11-30): _write_table_if_changed() 행 비교(중복 건수 포함)용
from collections import Counter
import pandas as pd
from sqlalchemy import text
from dotenv import load_dotenv
from django.utils import timezone
from django.utils.translation import gettext_lazy as _

from .models import PhotoStepChangeLog
from . import layer_drift
from . import system_r
from .utils import (
    ensure_dcq_session,
    get_django_engine,
    get_data_from_dcq,
    get_rtdb_token,
    get_data_from_rtdb,
    external_sync_lock,
    LINE_SUFFIX_MAP,
    LINE_TO_LINEID_MAP,
)

logger = logging.getLogger(__name__)
load_dotenv()

# nv 는 RTDB(MAIN)+DCQ(fallback) 구조를 그대로 쓰지만 스텝 테이블이 없다.
# (Line 마스터·프론트엔드 표기와 일치하도록 공백 없는 'nv' 로 저장한다.)
LINE_NV = 'nv'

LINES = ['라인1', '라인3', '라인4', '라인5', LINE_NV]

# 라인2 는 소스 테이블 구조가 달라 RTDB 를 쓰지 않고 DCQ 단독으로 동기화한다.
# (Line 마스터·프론트엔드 표기와 일치하도록 공백 없는 '라인2' 로 저장한다.)
LINE2 = '라인2'
# 숫자(정수·소수)로만 이루어진 값 판정용 정규식.
# 백슬래시가 Python·Impala 문자열 리터럴에서 이스케이프로 해석되지 않도록 `\.` 대신 `[.]` 를 쓴다.
LINE2_NUMERIC_ONLY_RE = "'^[0-9]+([.][0-9]*)?$|^[.][0-9]+$'"
# product_design_rule 을 공정명으로 쓸 수 없는 조건. 해당하면 product_desc 로 대체한다.
# CASE(그대로) 와 WHERE(NOT 부정형) 양쪽에서 재사용하여 두 곳의 판정 기준이 어긋나지 않게 한다.
LINE2_DR_UNUSABLE = (
    "product_design_rule IS NULL"
    " OR TRIM(product_design_rule) = ''"
    " OR TRIM(product_design_rule) = '-'"
    f" OR TRIM(product_design_rule) REGEXP {LINE2_NUMERIC_ONLY_RE}"
)
LINE2_PP_QUERY = f"""
    SELECT DISTINCT
        product_id,
        CASE
            WHEN {LINE2_DR_UNUSABLE}
            THEN product_desc
            ELSE product_design_rule
        END AS product_design_rule
    FROM M.L
    WHERE product_id IS NOT NULL AND product_id != ''
      AND (
            NOT ({LINE2_DR_UNUSABLE})
         OR (product_desc IS NOT NULL AND TRIM(product_desc) != '')
      )
"""
LINE2_PC_QUERY = """
    SELECT DISTINCT product_id, process_id
    FROM M.L
    WHERE product_id IS NOT NULL AND product_id != ''
      AND process_id IS NOT NULL AND process_id != ''
"""

# sync_form_options() 가 다루는 데이터 종류. DCQ 로그인 자체가 실패하면 이 4개 전부를
# 실패로 기록한다(mailer.enqueue_dcq_sync_failed 대상). context 는 라인 개념이 없으면 '-'.
FORM_OPTIONS_TARGETS = [
    {'context': '-', 'target': '바코드-품목'},
    {'context': '-', 'target': 'MAP 이름'},
    {'context': '-', 'target': 'MAP 테이블'},
    {'context': LINE2, 'target': '공정-품목'},
    {'context': LINE2, 'target': '품목-공정ID'},
]

# claude 수정 (2026-11-16): sync_form_options 주기 1시간 → 10분 — PL 합의 뒤 System R(RS) 판정 대기를 최대 10분으로 줄인다
SYNC_FORM_OPTIONS_INTERVAL_MINUTES = 10

# RTDB(MAIN) 조회 파라미터 - table_name 은 소스별로 다르며 {suffix} 는 라인 접미사로 치환된다.
RTDB_TARGET = "realtimedb"
RTDB_PP_SELECT = ["partnumber, descript, pkgtype_2"]   # 공정-품목
RTDB_PP_FILTER = {"X": {"$eq": "Y"}}
RTDB_PP_TABLE = "A_{suffix}.B"
RTDB_PC_SELECT = ["partnumber, processid"]             # 품목-공정ID
RTDB_PC_FILTER = {"X": {"$neq": " "}}
RTDB_PC_TABLE = "X_{suffix}.Y"
RTDB_STEP_SELECT = ["processid, stepseq, descript, recipeid, areaname, eqptype, updated, layerid"]  # 스텝
# 2026-09 변경: eqptype(PMAINF/POVLAY/XXXXXX)별로 독립 조회하도록 바뀌면서, 아래는 세 조회가 공유하는
# 베이스 조건만 담는다. 실제 호출 시 eqptype 조건("eqptype": {"$eq": <값>})을 추가로 합쳐 쓴다
# (STEP_EQPTYPE_TARGETS 참고) - 라인 전체 eqptype 을 한 번에 받다 응답이 커져 과부하로 불완전하게
# 오는 문제(§"배치 스트리밍 에러 감지")를 줄이려고 조회 자체를 쪼갰다.
RTDB_STEP_FILTER_BASE = {
    "a": {"$eq": "aaaaaa"},
    "e": {"$neq": " "},
    "l": {"$neq": " "},
    "p": {"$neq": " "},
    "r": {"$neq": " "},
    "s": {"$neq": " "},
}
RTDB_STEP_TABLE = "O_{suffix}.W"

# 스텝(라인별 단독 테이블) 매핑 - 라인별로 서로 다른 테이블에 저장한다.
# (2026-09 수정: PhotoStepS1~S5 모델은 db_table 을 지정하지 않아 Django 기본 규칙대로
#  api_photosteps{N} 이 실제 테이블명이다. 이전에는 이 맵이 api_teps1/api_steps3~5 라는
#  다른 문자열을 가리켜, 스케줄러가 쓰는 테이블과 views.py 의 ORM 조회 테이블이 서로 달랐다.)
STEP_TABLE_MAP = {
    '라인1': 'api_photosteps1',
    '라인3': 'api_photosteps3',
    '라인4': 'api_photosteps4',
    '라인5': 'api_photosteps5',
}
STEP_COLUMNS = ['processid', 'stepseq', 'descript', 'recipeid', 'areaname', 'eqptype', 'updated', 'layerid']

# 변경 이력(PhotoStepChangeLog) diff 에서 제외할 컬럼 (2026-09 추가).
#  - updated: 원본이 내용은 그대로 둔 채 갱신시각만 올리는 일이 잦다. 이 값까지 비교하면
#    화면의 상세표가 보여주는 5개 컬럼이 전부 같은 "삭제 1건 + 추가 1건" 이 매번 쌓여,
#    사용자에게는 똑같은 내용이 삭제·추가된 것처럼 보인다(의미 없는 잡음).
#  - eqptype: 2026-09 부터 세 테이블이 eqptype 별로 분리되어 한 테이블 안에서는 값이
#    항상 같다. 비교에 넣어도 diff 가 생길 수 없어 의미가 없다.
# ⚠️ 이 두 컬럼은 "비교"에서만 빠진다 - 테이블 저장(STEP_COLUMNS)과 이력에 기록되는
#    값에는 그대로 남는다. 재적재 여부(skip 판정)도 STEP_COLUMNS 전체로 판정하므로
#    저장된 updated 값은 항상 최신이다(의뢰서 J-ayer/O-ayer 의 'Update 날짜' 컬럼이 이 값을 쓴다).
STEP_DIFF_IGNORED_COLUMNS = ('eqptype', 'updated')
STEP_DIFF_COLUMNS = [c for c in STEP_COLUMNS if c not in STEP_DIFF_IGNORED_COLUMNS]

# 2026-09 추가: STEP_TABLE_MAP(위) 테이블에 저장할 eqptype. 이전에는 조회 결과의 eqptype 을
# 전부 섞어서 저장했으나, 이 테이블을 읽는 조회 API(views.py 의 job-file-layer / bb-external /
# layer-ids)가 모두 eqptype='PMAINF' 로만 필터해 읽어가므로 나머지 eqptype 행은 아무도 쓰지
# 않는 데이터였다. 저장 시점에 걸러 PMAINF 전용 테이블로 만든다.
STEP_MAIN_EQPTYPE = 'PMAINF'

# 2026-09 추가: 위 STEP_TABLE_MAP 테이블과 별개로, eqptype='POVLAY' 행만 별도로 라인별 전용
# 테이블에도 저장한다 - 모델은 PhotoStepS{N}Ov(models.py), db_table 을 STEP_OVL_TABLE_MAP 값과
# 동일하게 명시적으로 맞춰뒀다 (STEP_TABLE_MAP 이전 불일치 재발 방지).
STEP_OVL_EQPTYPE = 'POVLAY'
STEP_OVL_TABLE_MAP = {
    '라인1': 'api_photosteps1_ov',
    '라인3': 'api_photosteps3_ov',
    '라인4': 'api_photosteps4_ov',
    '라인5': 'api_photosteps5_ov',
}

# 2026-09 추가: eqptype 기준 3번째 분리 - 실제 eqptype 값이 아직 확정되지 않아 'XXXXXX' 를
# 임시값으로 쓴다. 값이 정해지면 이 상수만 실제 값으로 교체하면 된다(모델/테이블명은 변경 불필요).
STEP_EXTRA_EQPTYPE = 'XXXXXX'  # TODO: 실제 eqptype 값으로 교체 필요
STEP_EXTRA_TABLE_MAP = {
    '라인1': 'api_photosteps1_cd',
    '라인3': 'api_photosteps3_cd',
    '라인4': 'api_photosteps4_cd',
    '라인5': 'api_photosteps5_cd',
}

# RTDB(MAIN) 조회 실패/빈 결과 시 실패 목록에 남길 데이터 종류 라벨.
# (2026-08부터 DCQ fallback 대신 실패 목록을 모아 알림 메일로 보낸다 - mailer.enqueue_rtdb_sync_failed)
TARGET_LABEL_PP = "{{request.process_selection}}-{{request.partid_selection}}"
TARGET_LABEL_PC = "{{request.partid_selection}}-{{request.process_id}}"
TARGET_LABEL_STEP = "{{request.col_step}}"

# eqptype별 개별 라벨 (2026-09 변경). 실패 목록/로그에서 어느 eqptype 조회가 실패했는지 바로
# 구분할 수 있도록 PMAINF/POVLAY/XXXXXX 세 구분 모두 대칭적으로 라벨링한다 - 예전에는 PMAINF만
# 라벨 없이 TARGET_LABEL_STEP 그대로 쓰고 POVLAY/XXXXXX만 "(POVLAY)"/"(XXXXXX)"를 붙여, 실패해도
# 어느 eqptype인지 로그로만 구분 가능했고 라인 단위로 뭉뚱그려 기록됐다.
TARGET_LABEL_STEP_MF = f"{TARGET_LABEL_STEP}({STEP_MAIN_EQPTYPE})"
TARGET_LABEL_STEP_OV = f"{TARGET_LABEL_STEP}({STEP_OVL_EQPTYPE})"
TARGET_LABEL_STEP_CD = f"{TARGET_LABEL_STEP}({STEP_EXTRA_EQPTYPE})"

# 라인당 스텝 조회를 eqptype별로 나눠 독립적으로 수행하기 위한 매핑.
# (eqptype 값, 저장 대상 테이블맵, PhotoStepChangeLog.table_type 코드, 실패/로그 라벨) 튜플 목록.
STEP_EQPTYPE_TARGETS = [
    (STEP_MAIN_EQPTYPE, STEP_TABLE_MAP, PhotoStepChangeLog.TABLE_TYPE_MF, TARGET_LABEL_STEP_MF),
    (STEP_OVL_EQPTYPE, STEP_OVL_TABLE_MAP, PhotoStepChangeLog.TABLE_TYPE_OV, TARGET_LABEL_STEP_OV),
    (STEP_EXTRA_EQPTYPE, STEP_EXTRA_TABLE_MAP, PhotoStepChangeLog.TABLE_TYPE_CD, TARGET_LABEL_STEP_CD),
]

# 스텝 동기화에서 제외할 processid 목록을 담은 환경변수 이름(콤마 구분, 예: "A001,B002").
# 여기에 적힌 processid 행은 RTDB 조회 결과에서 버려 스텝 테이블(12개)에 저장하지 않는다 - 변경 현황
# 이력에도, 의뢰서 작성 화면의 J/O-layer 조회에도 나타나지 않는다. 값을 추가하려면 `.env` 만 고치고
# 스케줄러(backend)를 재시작하면 된다(코드 수정 불필요). 비우면 아무것도 제외하지 않는다.
STEP_EXCLUDED_PROCESSIDS_ENV = 'PHOTOSTEP_EXCLUDED_PROCESSIDS'

# RTDB 조회가 0건/실패일 때 재시도 횟수와 재시도 간격(초). (2026-08 추가 - 불규칙한 RTDB 조회
# 실패 대응) get_data_from_rtdb() 는 예외도 내부에서 잡아 None 으로 통일해 반환하므로, 여기서는
# "결과가 None 이거나 0건"이라는 단일 조건으로 예외·빈 결과를 함께 재시도 대상으로 다룬다.
RTDB_FETCH_MAX_RETRIES = 3
RTDB_FETCH_RETRY_DELAY_SEC = 5

# 스텝(col_step) 조회 직전 대기 시간(초). RTDB 쪽 데이터 갱신이 늦게 반영되는 경우를 대비해
# 조회 전 잠깐 대기한다. (2026-08 추가)
RTDB_STEP_PRE_FETCH_DELAY_SEC = 3

# 스텝 조회 결과가 기존 테이블 건수 대비 이 비율 미만이면 "누락 의심"(RTDB 응답이 일부만 채워진
# 채 내려온 경우)으로 보고 재시도 대상에 포함시킨다 - 0건은 아니지만 비정상적으로 적은 응답을
# 그대로 전체 재적재(DELETE+INSERT)해 스텝 데이터가 유실되는 것을 막기 위함이다(2026-09 추가).
# 기존 건수가 0건(최초 동기화)이면 비교 대상이 없으므로 이 검사를 적용하지 않는다.
#
# 주의(2026-09): `api_photosteps{N}` 이 PMAINF 전용으로 바뀌면서 비교의 두 항이 서로 다른
# 모집단이 됐다 - 기준값(prev_count)은 PMAINF 만 담긴 테이블 건수인데, 비교 대상은 eqptype 이
# 섞인 RTDB 응답 전체 건수다. 그만큼 임계값이 느슨해져 급감 감지가 약해진다(안전한 쪽으로
# 틀리지는 않는다 - 놓칠 뿐 오탐은 늘지 않는다). 의도적으로 현행 유지한 것이다.
RTDB_STEP_COUNT_DROP_RATIO = 0.1


def _write_if_changed(engine, table, line, df, key_cols, order_cols):
    """
    df 의 key_cols 집합이 table(해당 line)과 동일하면 쓰기를 건너뛰고 None 을 반환한다.
    다르면 트랜잭션 내에서 DELETE(line) → INSERT 후 저장 건수를 반환한다.
    (table/컬럼명은 코드 내부 상수만 전달되므로 SQL 인젝션 대상이 아니다.)
    """
    with engine.connect() as conn:
        rows = conn.execute(
            text(f"SELECT {', '.join(key_cols)} FROM {table} WHERE line = :line"),
            {"line": line}
        ).fetchall()
    old_keys = set(tuple(r) for r in rows)
    new_keys = set(df[key_cols].itertuples(index=False, name=None))
    if new_keys == old_keys:
        return None

    df = df.copy()
    df['line'] = line
    df['last_synced'] = pd.Timestamp.now()
    df = df[order_cols]
    with engine.begin() as db_conn:
        db_conn.execute(text(f"DELETE FROM {table} WHERE line = :line"), {"line": line})
        df.to_sql(table, db_conn, if_exists='append', index=False)
    return len(df)


def _drop_excluded_processids(df):
    """`PHOTOSTEP_EXCLUDED_PROCESSIDS` 환경변수에 적힌 processid 행을 df 에서 제거해 반환한다.

    콤마로 구분하고 각 값의 앞뒤 공백은 무시하며, 비교는 정확 일치(대소문자 구분)다.
    환경변수가 비었거나 없으면 df 를 그대로 돌려준다. 호출 시점마다 읽으므로 테스트에서
    환경변수만 바꿔 검증할 수 있다(운영에서는 프로세스 시작 시점의 값이 쓰인다).
    """
    raw = os.environ.get(STEP_EXCLUDED_PROCESSIDS_ENV, '')
    excluded = {p.strip() for p in raw.split(',') if p.strip()}
    if not excluded:
        return df
    return df[~df['processid'].isin(excluded)]


def _by_diff_key(keys, key_cols):
    """`key_cols` 순서의 행 튜플 집합을 {STEP_DIFF_COLUMNS 튜플: 행 dict} 로 바꾼다.

    diff 는 좁은 키(STEP_DIFF_COLUMNS)로 판정하되 기록에는 전체 컬럼값을 쓰기 위한 변환이다.
    좁은 키가 겹치는 행(= updated 만 다른 같은 행)은 하나로 합쳐진다 - 합쳐지는 것이 의도다.
    """
    idx = [key_cols.index(c) for c in STEP_DIFF_COLUMNS]
    return {
        tuple(key[i] for i in idx): dict(zip(key_cols, key))
        for key in keys
    }


def _record_step_changes(line, table_type, added, removed):
    """
    스텝 테이블 diff(added/removed 행 dict 목록)를 `PhotoStepChangeLog` 에 기록한다.
    같은 diff 호출에서 나온 행들은 하나의 sync_run_id 로 묶여, 변경 현황 화면에서
    라인·테이블 구분·processid 단위로 그룹핑해 보여줄 수 있다.

    added/removed 는 `STEP_COLUMNS` 전체를 담은 행 dict 목록이다 - diff 판정은
    `STEP_DIFF_COLUMNS`(6개)로 하되, 기록에는 eqptype/updated 원본값까지 남긴다.
    """
    if not added and not removed:
        return
    sync_run_id = uuid.uuid4()
    detected_at = timezone.now()
    rows = []
    for change_type, entries in (
        (PhotoStepChangeLog.CHANGE_ADDED, added),
        (PhotoStepChangeLog.CHANGE_REMOVED, removed),
    ):
        for values in entries:
            rows.append(PhotoStepChangeLog(
                sync_run_id=sync_run_id,
                line=line,
                table_type=table_type,
                change_type=change_type,
                processid=values.get('processid', ''),
                stepseq=values.get('stepseq', ''),
                descript=values.get('descript', ''),
                recipeid=values.get('recipeid', ''),
                areaname=values.get('areaname', ''),
                eqptype=values.get('eqptype', ''),
                layerid=values.get('layerid', ''),
                updated=values.get('updated', ''),
                detected_at=detected_at,
            ))
    PhotoStepChangeLog.objects.bulk_create(rows)


def _write_step_if_changed(engine, table, df, key_cols, line=None, table_type=None):
    """
    df 의 key_cols 집합이 table(스텝 - 라인별 단독 테이블) 전체와 동일하면 쓰기를 건너뛰고
    None 을 반환한다. 다르면 트랜잭션 내에서 DELETE(전체) → INSERT 후 저장 건수를 반환한다.
    스텝 테이블은 공용 line 컬럼이 없는 라인별 전용 테이블이라 `_write_if_changed()`와 달리
    라인 필터 없이 테이블 전체를 대상으로 비교·갱신한다(2026-09 추가).
    (table/컬럼명은 코드 내부 상수만 전달되므로 SQL 인젝션 대상이 아니다.)

    line/table_type 이 함께 전달되면, 변경 감지 시 added/removed diff 를
    `PhotoStepChangeLog`(변경 현황 화면용)에 기록한다. 이 기록이 실패해도 본 동기화
    쓰기(DELETE→INSERT)는 계속 진행한다 - 변경 이력은 부가 기능이라 동기화 자체를 막지 않는다.

    ⚠️ 재적재 여부(skip 판정)와 이력 diff 는 기준이 다르다.
      - skip 판정: key_cols(=STEP_COLUMNS) 전체. updated 만 바뀌어도 재적재하므로
        테이블의 updated 값은 항상 최신이다.
      - 이력 diff : STEP_DIFF_COLUMNS(updated/eqptype 제외). 갱신시각만 바뀐 행은
        이력을 남기지 않는다 - 화면에서 삭제·추가가 똑같아 보이는 잡음을 막기 위함이다.
    """
    with engine.connect() as conn:
        rows = conn.execute(text(f"SELECT {', '.join(key_cols)} FROM {table}")).fetchall()
    old_keys = set(tuple(r) for r in rows)
    new_keys = set(df[key_cols].itertuples(index=False, name=None))
    if new_keys == old_keys:
        return None

    if line and table_type:
        try:
            old_diff = _by_diff_key(old_keys, key_cols)
            new_diff = _by_diff_key(new_keys, key_cols)
            _record_step_changes(
                line, table_type,
                [new_diff[k] for k in new_diff.keys() - old_diff.keys()],
                [old_diff[k] for k in old_diff.keys() - new_diff.keys()],
            )
        except Exception as e:
            logger.error(_("[scheduler] {{request.col_step}} 변경 이력 기록 실패: {e}").format(e=e), exc_info=True)

    df = df.copy()
    df['last_synced'] = pd.Timestamp.now()
    df = df[key_cols + ['last_synced']]
    with engine.begin() as db_conn:
        db_conn.execute(text(f"DELETE FROM {table}"))
        df.to_sql(table, db_conn, if_exists='append', index=False)
    return len(df)


# claude 수정 (2026-11-30): line 컬럼 없는 DCQ 단독 테이블 6종에도 변경 감지(같으면 skip) 적용 — 같은 데이터를
# 매 회차 DELETE→INSERT 하며 id(AUTO_INCREMENT, 운영 DB 일부 테이블은 INT)를 소비해 최대치를 넘어 적재가 실패했다.
# 비교 키는 last_synced 를 뺀 저장 컬럼 전체다(저장 컬럼 순서와 같다).
PRODUCT_BARCODE_COLUMNS = [
    'n7mto_date', 'n7cancel_date', 'n7cancel_ok', 'n7c_layer_num', 'n7prod_code', 'n7barcode', 'n7material_spec',
]
MAP_NAME_COLUMNS = ['lineid', 'partid', 'AAA1', 'AAA2', 'AAA3', 'AAA4', 'AAA5', 'AAA6']
MAP_TABLE_COLUMNS = ['lineid', 'partid', 'm', 's']
HOLIDAY_COLUMNS = ['date_name', 'isholiday', 'act_date']
DESIGN_RULE_COLUMNS = ['process', 'design_rule']
MAP_SCHEDULE_COLUMNS = ['line', 'process', 'product', 'scheduled_date']


def _normalize_compare_value(value):
    """비교 전용 값 정규화 — NULL/NaN/NaT 는 None, 나머지는 문자열로 맞춘다.

    DCQ 결과(pandas)는 빈 값이 NaN 으로, DB 조회 결과는 None 으로 오고, 날짜·숫자 타입도 서로 다를 수 있어
    그대로 비교하면 같은 데이터도 항상 '다름'으로 판정돼 skip 이 동작하지 않는다. 저장 값은 바꾸지 않는다.
    """
    if value is None:
        return None
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    return str(value)


def _write_table_if_changed(engine, table, df, key_cols, with_last_synced=True):
    """
    df 의 key_cols 행 목록이 table 전체와 같으면 쓰기를 건너뛰고 None 을 반환한다.
    다르면 트랜잭션 내에서 DELETE(전체) → INSERT 후 저장 건수를 반환한다.

    line 컬럼이 없는 테이블(바코드-품목/MAP 이름/MAP 테이블/공휴일/공정-디자인룰/MAP 예정일)용이다.
    행 비교는 중복 건수까지 본다(Counter). 값은 `_normalize_compare_value()` 로 맞춘 뒤 비교한다.
    with_last_synced=False 면 last_synced 컬럼을 붙이지 않는다(api_holiday 는 그 컬럼이 없다).
    (table/컬럼명은 코드 내부 상수만 전달되므로 SQL 인젝션 대상이 아니다.)
    """
    with engine.connect() as conn:
        rows = conn.execute(text(f"SELECT {', '.join(key_cols)} FROM {table}")).fetchall()
    old_rows = Counter(tuple(_normalize_compare_value(v) for v in r) for r in rows)
    new_rows = Counter(
        tuple(_normalize_compare_value(v) for v in r)
        for r in df[key_cols].itertuples(index=False, name=None)
    )
    if new_rows == old_rows:
        return None

    df = df[key_cols].copy()
    if with_last_synced:
        df['last_synced'] = pd.Timestamp.now()
    with engine.begin() as db_conn:
        db_conn.execute(text(f"DELETE FROM {table}"))
        df.to_sql(table, db_conn, if_exists='append', index=False)
    return len(df)


def _send_sync_failure_alert(mailer_func_name, failures):
    """동기화 실패 알림 메일 적재 (RTDB/DCQ 공통 진입점).

    failures 가 비어 있으면 아무 것도 하지 않는다. 메일 적재 자체가 실패해도
    그 때문에 동기화 잡이 죽지 않도록 예외를 여기서 잡아 로그만 남긴다.
    """
    if not failures:
        return
    try:
        from . import mailer
        getattr(mailer, mailer_func_name)(failures)
    except Exception as e:
        logger.error(_("[scheduler] 동기화 실패 알림 메일 적재 실패: {e}").format(e=e), exc_info=True)


def sync_rtdb_options():
    """
    RTDB(REST API) 로 {{request.process_selection}}-{{request.partid_selection}} /
    {{request.partid_selection}}-{{request.process_id}} 데이터를 10 분 주기로 동기화한다.
    - RTDB 조회가 0건이거나 실패(예외)이면 `RTDB_FETCH_RETRY_DELAY_SEC`(5초) 대기 후 재조회하며,
      `RTDB_FETCH_MAX_RETRIES`(3회)까지 반복한다. 그래도 실패하면 그 데이터는 이번 주기에
      동기화하지 않고 실패로 기록한다(2026-08 추가 - 불규칙한 RTDB 조회 실패 대응).
      (DCQ fallback 은 쓰지 않는다 - 실패 목록을 모아 사이클 종료 시
      `mailer.enqueue_rtdb_sync_failed()` 로 알림 메일 1통을 큐에 적재한다. 수신자는
      `.env` 의 `RTDB_SYNC_ALERT_MAIL`. RTDB 장애가 이어지는 동안은 10 분 주기마다 매번 발송된다.)
    - 스텝(col_step) 조회 직전에는 `RTDB_STEP_PRE_FETCH_DELAY_SEC`(3초) 대기한다 - RTDB 쪽 데이터
      갱신이 늦게 반영되는 경우를 대비한다(2026-08 추가). 2026-09부터 스텝 조회가 eqptype별
      독립 호출로 나뉘면서, 이 대기도 호출마다(라인당 최대 3회) 적용된다 - 총 대기시간은 늘지만
      안정적으로 데이터를 받아오는 것을 우선한다.
    - 조회 결과가 기존 테이블과 동일하면 쓰기를 건너뛴다(변경 감지). 다르면 DELETE(line) → INSERT로
      전체 재적재한다 - 항상 RTDB 응답을 현재 상태의 원본으로 취급해, 원본에서 실제로 빠진(단종 등)
      데이터가 남아있지 않도록 한다(2026-08: "없는 것만 추가"하는 diff 병합 방식을 시도했다가,
      실제로 없어진 데이터까지 계속 남아있게 되는 문제가 있어 다시 이 방식으로 되돌렸다).
      스텝(`api_photosteps1`/`api_photosteps3~5`)도 2026-09부터 동일하게 변경 감지 후 쓰기를
      적용한다(`_write_step_if_changed()` - 공용 `line` 컬럼이 없는 라인별 전용 테이블이라
      테이블 전체를 대상으로 비교한다는 점만 `_write_if_changed()`와 다르다).
    - (2026-09 도입, 2026-09 재변경) 스텝은 eqptype(`STEP_EQPTYPE_TARGETS`: PMAINF/POVLAY/XXXXXX)별로
      **독립적인 RTDB 조회**를 거쳐 각각의 라인별 전용 테이블에 저장한다.
        - `STEP_MAIN_EQPTYPE`('PMAINF') → `STEP_TABLE_MAP`(`api_photosteps{N}`)
        - `STEP_OVL_EQPTYPE`('POVLAY') → `STEP_OVL_TABLE_MAP`(`api_photosteps{N}_ov`)
        - `STEP_EXTRA_EQPTYPE`(현재 임시값 'XXXXXX') → `STEP_EXTRA_TABLE_MAP`(`api_photosteps{N}_cd`)
      `STEP_TABLE_MAP` 테이블은 한때 eqptype 전체를 섞어 저장했으나, 이 테이블을 읽는 조회 API
      3곳(job-file-layer / bb-external / layer-ids)이 모두 eqptype='PMAINF' 로만 필터해 읽어가
      나머지 eqptype 행은 아무도 쓰지 않았다 - 저장 시점에 걸러 PMAINF 전용 테이블로 만든 이유다.
      (2026-09 재변경 이전에는 라인당 RTDB 조회 1번으로 세 eqptype을 한꺼번에 받아온 뒤 파이썬에서
      나눠 썼으나, 라인 전체 데이터를 한 번에 받다 응답이 커져 과부하로 불완전하게 오는 문제
      (§"배치 스트리밍 에러 감지")가 있어, eqptype마다 필터(`"eqptype": {"$eq": ...}`)를 걸어
      **라인당 최대 3번**(각 eqptype 1번씩) 독립 조회하도록 바꿨다. 응답은 안전장치로 한 번 더
      eqptype으로 걸러 쓴다. 조회·재시도·쓰기 예외는 eqptype별로 완전히 격리된다 - 하나(예: POVLAY)가
      3회 재시도 후에도 실패하거나 쓰기 중 예외가 나도, 나머지 eqptype 저장에는 영향이 없고
      `failures`에도 `TARGET_LABEL_STEP_MF`/`_OV`/`_CD`로 개별 기록된다(예전에는 라인 단위로
      뭉뚱그려 `TARGET_LABEL_STEP` 하나로만 기록되어 로그를 봐야 어느 eqptype이 실패했는지 알 수
      있었다).
    - 스텝 조회는 0건/실패뿐 아니라 **기존 테이블 대비 결과 건수가 `RTDB_STEP_COUNT_DROP_RATIO`
      (10%) 미만으로 급감한 경우도 "누락 의심"으로 보고 동일하게 재시도**한다(2026-09 추가).
      RTDB 가 0건은 아니지만 일부만 채워진 채 응답하는 경우, 그 불완전한 데이터로 스텝 테이블
      전체를 덮어써 유실되는 것을 막기 위함이다. 재시도 후에도 기준 미달이면 이번 주기에 쓰지
      않고(기존 데이터 보존) 실패 목록에 기록한다(→ RTDB 동기화 실패 알림 메일 대상에 포함).
      기존 건수가 0건(최초 동기화)이면 이 검사를 적용하지 않는다. eqptype별 독립 조회로 바뀌면서
      `prev_count`/응답 건수 비교의 두 항이 이제 **같은 eqptype 모집단**이라 급감 감지 정확도도
      함께 개선됐다(예전에는 PMAINF 전용 테이블 건수와 eqptype 혼재 응답 전체 건수를 비교해
      기준이 느슨했다).
    - RTDB 토큰은 주기당 1회만 `utils.get_rtdb_token()`으로 받아 소스·라인 반복에서 재사용한다.
      (2026-08부터 매 주기 풀 로그인 대신, 캐시된 refresh_token 이 유효하면 가벼운 refresh API로
      갱신한다. refresh_token 유효기간이 얼마 안 남았거나 refresh 자체가 실패하면 풀 로그인으로
      폴백해 access_token·refresh_token 을 모두 새로 받는다. 상세는 `utils.get_rtdb_token()` 참고.)
    - DCQ 동기화(sync_form_options/sync_holidays/sync_design_rule)와 겹쳐 돌지 않도록
      `utils.external_sync_lock()` 으로 감싼다(2026-08 추가).
    """
    engine = None
    try:
        engine = get_django_engine()
    except Exception as e:
        logger.error(_("[scheduler] Django DB 엔진 생성 실패: {e}").format(e=e), exc_info=True)
        return

    with external_sync_lock():
        rtdb_token = get_rtdb_token()
        if not rtdb_token:
            logger.warning(_("[scheduler] RTDB 로그인/토큰 갱신 실패 - 이번 주기 동기화를 건너뜁니다"))

        # 이번 사이클에서 RTDB 조회가 (재시도 후에도) 실패/빈 결과였던 (context=line, target) 목록.
        # 사이클 종료 시 하나라도 있으면 알림 메일 1통으로 모아 보낸다.
        failures = []

        def fetch(rtdb_select, rtdb_filter, rtdb_table, suffix, line, target_label, min_count=None):
            """RTDB 조회. 0건/실패면 최대 RTDB_FETCH_MAX_RETRIES 회까지 RTDB_FETCH_RETRY_DELAY_SEC
            초 간격으로 재시도한다. 그래도 실패하면 None 을 반환하고 실패 목록에 기록한다
            (DCQ fallback 없음). get_data_from_rtdb() 는 예외도 내부에서 잡아 None 으로 통일해
            반환하므로, 여기서는 "None 이거나 0건"이라는 단일 조건으로 재시도를 판단한다.

            min_count 가 주어지면(스텝 전용 - RTDB_STEP_COUNT_DROP_RATIO 참고), 0건은 아니지만
            결과 건수가 min_count 미만인 경우도 "누락 의심"으로 보고 동일하게 재시도 대상에
            포함시킨다. 재시도 후에도 여전히 min_count 미만이면 실패로 처리한다(2026-09 추가).
            """
            for attempt in range(1, RTDB_FETCH_MAX_RETRIES + 1):
                df = None
                if rtdb_token:
                    payload = {
                        "query": {
                            "select": rtdb_select,
                            "table_name": rtdb_table.format(suffix=suffix),
                            "filter": rtdb_filter,
                        },
                        "target": RTDB_TARGET,
                    }
                    df = get_data_from_rtdb(payload, rtdb_token)
                suspect_incomplete = (
                    min_count is not None and df is not None and len(df) > 0 and len(df) < min_count
                )
                if df is not None and len(df) > 0 and not suspect_incomplete:
                    return df
                if attempt < RTDB_FETCH_MAX_RETRIES:
                    if suspect_incomplete:
                        logger.warning(
                            _("[scheduler] RTDB 조회 건수 급감(누락 의심, {count}건 < 기준 {min_count}건) - "
                              "{delay}초 후 재시도 ({attempt}/{max_retries}회, line={line}, target={target})")
                            .format(count=len(df), min_count=min_count, delay=RTDB_FETCH_RETRY_DELAY_SEC,
                                    attempt=attempt, max_retries=RTDB_FETCH_MAX_RETRIES, line=line, target=target_label)
                        )
                    else:
                        logger.warning(
                            _("[scheduler] RTDB 조회 실패/빈 결과 - {delay}초 후 재시도 "
                              "({attempt}/{max_retries}회, line={line}, target={target})")
                            .format(delay=RTDB_FETCH_RETRY_DELAY_SEC, attempt=attempt,
                                    max_retries=RTDB_FETCH_MAX_RETRIES, line=line, target=target_label)
                        )
                    time.sleep(RTDB_FETCH_RETRY_DELAY_SEC)
            if suspect_incomplete:
                logger.warning(
                    _("[scheduler] RTDB 조회 건수 급감(누락 의심) - {max_retries}회 재시도 후에도 "
                      "기준({min_count}건) 미달로 실패 처리 (line={line}, target={target})")
                    .format(max_retries=RTDB_FETCH_MAX_RETRIES, min_count=min_count, line=line, target=target_label)
                )
            else:
                logger.warning(
                    _("[scheduler] RTDB 조회 실패/빈 결과 - {max_retries}회 재시도 후에도 실패 "
                      "(line={line}, target={target})")
                    .format(max_retries=RTDB_FETCH_MAX_RETRIES, line=line, target=target_label)
                )
            failures.append({'context': line, 'target': target_label})
            return None

        try:
            for line in LINES:
                suffix = LINE_SUFFIX_MAP[line]

                # --- 공정-품목 (api_processproduct) ---
                try:
                    df_cp = fetch(RTDB_PP_SELECT, RTDB_PP_FILTER, RTDB_PP_TABLE, suffix, line, TARGET_LABEL_PP)
                    if df_cp is not None:
                        df_cp = df_cp.rename(columns={'descript': 'process', 'partnumber': 'product_name'})
                        count = _write_if_changed(
                            engine, 'api_processproduct', line, df_cp,
                            ['process', 'product_name'],
                            ['line', 'process', 'product_name', 'last_synced'],
                        )
                        if count is None:
                            logger.info(_("[scheduler] {line} {{request.process_selection}}-{{request.partid_selection}} 변경 없음 - skip").format(line=line))
                        else:
                            logger.info(_("[scheduler] {line} {{request.process_selection}}-{{request.partid_selection}} {count}건 동기화 완료").format(line=line, count=count))
                except Exception as e:
                    logger.error(_("[scheduler] {line} {{request.process_selection}}-{{request.partid_selection}} 동기화 실패: {e}").format(line=line, e=e), exc_info=True)

                # --- 품목-공정ID (api_productprocessid) ---
                try:
                    df_pc = fetch(RTDB_PC_SELECT, RTDB_PC_FILTER, RTDB_PC_TABLE, suffix, line, TARGET_LABEL_PC)
                    if df_pc is not None:
                        df_pc = df_pc.rename(columns={'partnumber': 'product_name', 'processid': 'process_id'})
                        count = _write_if_changed(
                            engine, 'api_productprocessid', line, df_pc,
                            ['product_name', 'process_id'],
                            ['line', 'product_name', 'process_id', 'last_synced'],
                        )
                        if count is None:
                            logger.info(_("[scheduler] {line} {{request.partid_selection}}-{{request.process_id}} 변경 없음 - skip").format(line=line))
                        else:
                            logger.info(_("[scheduler] {line} {{request.partid_selection}}-{{request.process_id}} {count}건 동기화 완료").format(line=line, count=count))
                except Exception as e:
                    logger.error(_("[scheduler] {line} {{request.partid_selection}}-{{request.process_id}} 동기화 실패: {e}").format(line=line, e=e), exc_info=True)

                # --- 스텝 (api_photosteps: 라인별 단독 테이블, eqptype별 독립 조회) ---
                # 스텝 테이블이 없는 라인(nv)은 조회 자체를 건너뛴다(실패로 기록하지 않는다).
                if line not in STEP_TABLE_MAP:
                    logger.info(_("[scheduler] {line} {{request.col_step}} 테이블 없음 - skip").format(line=line))
                else:
                    # (2026-09 변경) PMAINF/POVLAY/XXXXXX 를 한 번에 조회해 나누던 방식에서, eqptype별
                    # 독립 조회로 바꿨다 - 라인 전체 eqptype 을 한 번에 받다 응답이 커져 과부하로
                    # 불완전하게 오는 문제를 줄이는 것이 목적이다(대기시간이 3배로 늘어나는 것은
                    # 감수한다 - 안정적으로 받아오는 것이 우선). 각 eqptype 은 조회(재시도 포함)·쓰기
                    # 예외를 독립된 try/except 로 처리해 서로 영향을 주지 않는다 - outer 에 별도
                    # try/except 를 두지 않는 이유이기도 하다(두면 여기서 잡은 예외가 다시 한 번
                    # failures 에 중복 기록될 수 있다).
                    for eqptype_value, table_map, table_type, target_label in STEP_EQPTYPE_TARGETS:
                        table_name = table_map.get(line)
                        if not table_name:
                            continue
                        try:
                            # RTDB 쪽 스텝 데이터 갱신이 늦게 반영되는 경우를 대비해 조회 전 잠깐
                            # 대기한다 - eqptype별 호출마다 매번 대기한다.
                            time.sleep(RTDB_STEP_PRE_FETCH_DELAY_SEC)
                            with engine.connect() as conn:
                                prev_count = conn.execute(text(f"SELECT COUNT(*) FROM {table_name}")).scalar()
                            min_count = int(prev_count * RTDB_STEP_COUNT_DROP_RATIO) if prev_count else None
                            rtdb_filter = {**RTDB_STEP_FILTER_BASE, "eqptype": {"$eq": eqptype_value}}
                            df_sub = fetch(
                                RTDB_STEP_SELECT, rtdb_filter, RTDB_STEP_TABLE, suffix, line, target_label,
                                min_count=min_count,
                            )
                            if df_sub is not None:
                                # RTDB eqptype 필터를 신뢰하되, 혹시 섞여올 수 있는 다른 eqptype 행에
                                # 대한 안전장치로 한 번 더 걸러서 쓴다.
                                df_sub = df_sub[df_sub['eqptype'] == eqptype_value]
                                df_sub = _drop_excluded_processids(df_sub)
                                count = _write_step_if_changed(
                                    engine, table_name, df_sub, STEP_COLUMNS,
                                    line=line, table_type=table_type,
                                )
                                if count is None:
                                    logger.info(_("[scheduler] {line} {target} 변경 없음 - skip").format(line=line, target=target_label))
                                else:
                                    logger.info(_("[scheduler] {line} {target} {count}건 동기화 완료").format(line=line, target=target_label, count=count))
                        except Exception as e:
                            logger.error(_("[scheduler] {line} {target} 동기화 실패: {e}").format(line=line, target=target_label, e=e), exc_info=True)
                            failures.append({'context': line, 'target': target_label})
        finally:
            if engine:
                engine.dispose()

        _send_sync_failure_alert('enqueue_rtdb_sync_failed', failures)

    # 스텝(job-file-layer/ovl-layer) 동기화가 끝난 직후, 결재 진행중 문서의 J/O-layer '변경 감지'
    # 배지를 다시 계산한다(docs/REQUEST.md "레이어 정보 변경 감지" 참고). 이 재계산이 실패해도
    # 위 RTDB 동기화 자체는 이미 끝난 뒤이므로 별도로 감싸 로그만 남긴다.
    try:
        layer_drift.recompute_all_in_progress()
    except Exception as e:
        logger.error(_("[scheduler] 레이어 정보 변경 감지 재계산 실패: {e}").format(e=e), exc_info=True)


def sync_form_options():
    """
    DCQ 를 사용하여 외부 DB 에서 바코드-품목 / MAP 이름 / MAP 테이블 데이터와
    라인2 의 공정-품목 / 품목-공정ID 데이터를 DataFrame 으로 가져와 Django DB 에 저장한다.
    (라인1·3~5 의 공정-품목·품목-공정ID·스텝은 RTDB MAIN + DCQ fallback 구조로 sync_rtdb_options 로 분리.
     라인2 는 소스 테이블이 달라 RTDB 를 지원하지 않으므로 DCQ 단독으로 여기서 처리한다.)
    - 5개 데이터(바코드-품목/MAP 이름/MAP 테이블/라인2 공정-품목/라인2 품목-공정ID) 중 예외이거나
      빈 결과인 항목은 실패로 기록하고, 함수 종료 시 하나라도 있으면 `mailer.enqueue_dcq_sync_failed()`
      로 알림 메일 1통을 큐에 적재한다(수신자는 RTDB 와 동일하게 `.env` 의 `RTDB_SYNC_ALERT_MAIL`).
      DCQ 로그인 자체가 실패하면 `FORM_OPTIONS_TARGETS` 5개 전부를 실패로 기록한다.
    """
    engine = None

    try:
        engine = get_django_engine()
    except Exception as e:
        logger.error(_("[scheduler] Django DB 엔진 생성 실패: {e}").format(e=e), exc_info=True)
        return

    with external_sync_lock():
        dcq_id = ensure_dcq_session()
        if not dcq_id:
            _send_sync_failure_alert('enqueue_dcq_sync_failed', FORM_OPTIONS_TARGETS)
            logger.error(_("[scheduler] DCQ 세션 확보 실패로 인해 작업을 중단합니다"))
            return

        failures = []

        try:
            try:
                query_pb = """
                    SELECT DISTINCT n7mto_date, n7cancel_date, n7cancel_ok, n7c_layer_num, n7prod_code, n7barcode, n7material_spec
                    FROM A.B
                    WHERE n7barcode IS NOT NULL AND n7barcode != ''
                      AND n7c_layer_num IS NOT NULL AND n7c_layer_num != ''
                """
                df_pb = get_data_from_dcq(query_pb, dcq_id)

                if df_pb is None or len(df_pb) == 0:
                    logger.warning(_("[scheduler] 바코드-품목 데이터가 없습니다"))
                    failures.append({'context': '-', 'target': '바코드-품목'})
                else:
                    # 값이 없을 수 있는 컬럼은 None으로 통일
                    for col in ['n7mto_date', 'n7cancel_date', 'n7cancel_ok', 'n7material_spec']:
                        df_pb[col] = df_pb[col].where(df_pb[col].notna() & (df_pb[col] != ''), other=None)

                    # claude 수정 (2026-11-30): 같은 데이터면 쓰기 skip — 매 회차 재적재로 id(AUTO_INCREMENT) 최대치 초과 방지
                    count = _write_table_if_changed(engine, 'api_productbarcode', df_pb, PRODUCT_BARCODE_COLUMNS)
                    if count is None:
                        logger.info(_("[scheduler] 바코드-품목 변경 없음 - skip"))
                    else:
                        logger.info(_("[scheduler] 바코드-품목 {count}건 동기화 완료").format(count=count))
            except Exception as e:
                logger.error(_("[scheduler] 바코드-품목 동기화 실패: {e}").format(e=e), exc_info=True)
                failures.append({'context': '-', 'target': '바코드-품목'})

            # claude 수정 (2026-11-13): MAP 이름 조회·저장 컬럼에 AAA4·AAA5·AAA6 추가 — System R 검증 비교용
            # (AAA4 ↔ 숫자 확인 값, AAA5 ↔ Map Option, AAA6 ↔ MAP 목적 CLONE). AAA5·AAA6 은 값이 없을 수 있어
            # 조건에 넣지 않는다 — 비어 있어도 행을 그대로 불러와 NULL 로 저장한다.
            try:
                lineid_list = list(LINE_TO_LINEID_MAP.values())
                placeholders = ' OR '.join([f"lineid = '{lid}'" for lid in lineid_list])
                query_mn = f"""
                    SELECT DISTINCT lineid, partid, AAA1, AAA2, AAA3, AAA4, AAA5, AAA6
                    FROM X.Y
                    WHERE ({placeholders})
                      AND partid IS NOT NULL AND partid != ''
                """
                df_mn = get_data_from_dcq(query_mn, dcq_id)

                if df_mn is None or len(df_mn) == 0:
                    logger.warning(_("[scheduler] MAP 이름 데이터가 없습니다"))
                    failures.append({'context': '-', 'target': 'MAP 이름'})
                else:
                    # claude 수정 (2026-11-30): 같은 데이터면 쓰기 skip — 매 회차 재적재로 id(AUTO_INCREMENT) 최대치 초과 방지
                    count = _write_table_if_changed(engine, 'api_mapname', df_mn, MAP_NAME_COLUMNS)
                    if count is None:
                        logger.info(_("[scheduler] MAP 이름 변경 없음 - skip"))
                    else:
                        logger.info(_("[scheduler] MAP 이름 {count}건 동기화 완료").format(count=count))
            except Exception as e:
                logger.error(_("[scheduler] MAP 이름 동기화 실패: {e}").format(e=e), exc_info=True)
                failures.append({'context': '-', 'target': 'MAP 이름'})

            try:
                query_mt = """
                    SELECT DISTINCT lineid, partid, m, s
                    FROM S.D
                """
                df_mt = get_data_from_dcq(query_mt, dcq_id)

                if df_mt is None or len(df_mt) == 0:
                    logger.warning(_("[scheduler] MAP 테이블 데이터가 없습니다"))
                    failures.append({'context': '-', 'target': 'MAP 테이블'})
                else:
                    # claude 수정 (2026-11-30): 같은 데이터면 쓰기 skip — 매 회차 재적재로 id(AUTO_INCREMENT) 최대치 초과 방지
                    count = _write_table_if_changed(engine, 'api_maptable', df_mt, MAP_TABLE_COLUMNS)
                    if count is None:
                        logger.info(_("[scheduler] MAP 테이블 변경 없음 - skip"))
                    else:
                        logger.info(_("[scheduler] MAP 테이블 {count}건 동기화 완료").format(count=count))
            except Exception as e:
                logger.error(_("[scheduler] MAP 테이블 동기화 실패: {e}").format(e=e), exc_info=True)
                failures.append({'context': '-', 'target': 'MAP 테이블'})

            # --- 라인2 공정-품목 (api_processproduct) ---
            try:
                df_l2_cp = get_data_from_dcq(LINE2_PP_QUERY, dcq_id)

                if df_l2_cp is None or len(df_l2_cp) == 0:
                    logger.warning(_("[scheduler] {line} 공정-품목 데이터가 없습니다").format(line=LINE2))
                    failures.append({'context': LINE2, 'target': '공정-품목'})
                else:
                    df_l2_cp = df_l2_cp.rename(
                        columns={'product_design_rule': 'process', 'product_id': 'product_name'}
                    )
                    count = _write_if_changed(
                        engine, 'api_processproduct', LINE2, df_l2_cp,
                        ['process', 'product_name'],
                        ['line', 'process', 'product_name', 'last_synced'],
                    )
                    if count is None:
                        logger.info(_("[scheduler] {line} 공정-품목 변경 없음 - skip").format(line=LINE2))
                    else:
                        logger.info(_("[scheduler] {line} 공정-품목 {count}건 동기화 완료").format(line=LINE2, count=count))
            except Exception as e:
                logger.error(_("[scheduler] {line} 공정-품목 동기화 실패: {e}").format(line=LINE2, e=e), exc_info=True)
                failures.append({'context': LINE2, 'target': '공정-품목'})

            # --- 라인2 품목-공정ID (api_productprocessid) ---
            try:
                df_l2_pc = get_data_from_dcq(LINE2_PC_QUERY, dcq_id)

                if df_l2_pc is None or len(df_l2_pc) == 0:
                    logger.warning(_("[scheduler] {line} 품목-공정ID 데이터가 없습니다").format(line=LINE2))
                    failures.append({'context': LINE2, 'target': '품목-공정ID'})
                else:
                    df_l2_pc = df_l2_pc.rename(columns={'product_id': 'product_name'})
                    count = _write_if_changed(
                        engine, 'api_productprocessid', LINE2, df_l2_pc,
                        ['product_name', 'process_id'],
                        ['line', 'product_name', 'process_id', 'last_synced'],
                    )
                    if count is None:
                        logger.info(_("[scheduler] {line} 품목-공정ID 변경 없음 - skip").format(line=LINE2))
                    else:
                        logger.info(_("[scheduler] {line} 품목-공정ID {count}건 동기화 완료").format(line=LINE2, count=count))
            except Exception as e:
                logger.error(_("[scheduler] {line} 품목-공정ID 동기화 실패: {e}").format(line=LINE2, e=e), exc_info=True)
                failures.append({'context': LINE2, 'target': '품목-공정ID'})

        finally:
            if engine:
                engine.dispose()

        _send_sync_failure_alert('enqueue_dcq_sync_failed', failures)

    # claude 수정 (2026-11-13): 숫자 확인 자동 반려 → 대기 중인 System R(RS) 판정으로 교체
    # (docs/APPROVAL.md "System R"). 판정이 실패해도 위 동기화는 이미 끝났으므로 로그만 남긴다.
    try:
        system_r.judge_pending()
    except Exception as e:
        logger.error(_("[scheduler] System R 판정 실패: {e}").format(e=e), exc_info=True)


def sync_holidays():
    """
    DCQ 에서 대한민국 공휴일 데이터를 가져와 api_holiday 테이블에 저장
    - 로그인 실패/계정 조회 실패/조회 예외/빈 결과 모두 실패로 기록하고
      `mailer.enqueue_dcq_sync_failed()` 로 알림 메일을 큐에 적재한다.
      (알림 적재는 항상 그 아래의 `_(...)` 로그 호출보다 먼저 실행한다.)
    """
    engine = None
    try:
        engine = get_django_engine()
    except Exception as e:
        logger.error(_("[scheduler] Django DB 엔진 생성 실패: {e}").format(e=e), exc_info=True)
        return

    with external_sync_lock():
        dcq_id = ensure_dcq_session()
        if not dcq_id:
            _send_sync_failure_alert('enqueue_dcq_sync_failed', [{'context': '-', 'target': '공휴일'}])
            logger.error(_("[scheduler] DCQ 세션 확보 실패로 인해 공휴일 동기화를 중단합니다"))
            return

        try:
            query = """
                SELECT DISTINCT date_name, isholiday, act_date
                FROM A.B
            """
            df = get_data_from_dcq(query, dcq_id)

            if df is None or len(df) == 0:
                _send_sync_failure_alert('enqueue_dcq_sync_failed', [{'context': '-', 'target': '공휴일'}])
                logger.warning(_("[scheduler] 공휴일 데이터가 없습니다"))
                return

            df = df[df['isholiday'] == 'Y'].copy()
            df['act_date'] = pd.to_datetime(df['act_date'], errors='coerce').dt.date
            # act_date 는 UNIQUE 제약이므로 같은 날짜 중복 행(예: 성탄절/기독탄신일)은 한 건만 남긴다.
            # 변환 실패(NaT)로 생긴 결측 날짜 행도 제거한다.
            df = df[df['act_date'].notna()]
            df = df.drop_duplicates(subset=['act_date'], keep='first')

            # claude 수정 (2026-11-30): 같은 데이터면 쓰기 skip — 매 회차 재적재로 id(AUTO_INCREMENT) 최대치 초과 방지
            # (api_holiday 는 last_synced 컬럼이 없다)
            count = _write_table_if_changed(engine, 'api_holiday', df, HOLIDAY_COLUMNS, with_last_synced=False)
            if count is None:
                logger.info(_("[scheduler] 공휴일 변경 없음 - skip"))
            else:
                logger.info(_("[scheduler] 공휴일 {count}건 동기화 완료").format(count=count))
        except Exception as e:
            _send_sync_failure_alert('enqueue_dcq_sync_failed', [{'context': '-', 'target': '공휴일'}])
            logger.error(_("[scheduler] 공휴일 동기화 실패: {e}").format(e=e), exc_info=True)
        finally:
            if engine:
                engine.dispose()


def sync_design_rule():
    """
    DCQ 에서 공정-디자인룰 매핑 데이터를 매일 1회 가져와 api_designrule 테이블에 저장
    - 로그인 실패/계정 조회 실패/조회 예외/빈 결과 모두 실패로 기록하고
      `mailer.enqueue_dcq_sync_failed()` 로 알림 메일을 큐에 적재한다.
    """
    engine = None
    try:
        engine = get_django_engine()
    except Exception as e:
        logger.error(_("[scheduler] Django DB 엔진 생성 실패: {e}").format(e=e), exc_info=True)
        return

    with external_sync_lock():
        dcq_id = ensure_dcq_session()
        if not dcq_id:
            _send_sync_failure_alert('enqueue_dcq_sync_failed', [{'context': '-', 'target': '공정-디자인룰'}])
            logger.error(_("[scheduler] DCQ 세션 확보 실패로 인해 공정-디자인룰 동기화를 중단합니다"))
            return

        try:
            query = """
                SELECT DISTINCT n7process, n7design_rule
                FROM S.M
                WHERE n7use_yn = 'Y'
                  AND n7process IS NOT NULL AND n7process != ''
                  AND n7design_rule IS NOT NULL AND n7design_rule != ''
            """
            df = get_data_from_dcq(query, dcq_id)

            if df is None or len(df) == 0:
                _send_sync_failure_alert('enqueue_dcq_sync_failed', [{'context': '-', 'target': '공정-디자인룰'}])
                logger.warning(_("[scheduler] 공정-디자인룰 데이터가 없습니다"))
                return

            df = df.rename(columns={'n7process': 'process', 'n7design_rule': 'design_rule'})

            # claude 수정 (2026-11-30): 같은 데이터면 쓰기 skip — 매 회차 재적재로 id(AUTO_INCREMENT) 최대치 초과 방지
            count = _write_table_if_changed(engine, 'api_designrule', df, DESIGN_RULE_COLUMNS)
            if count is None:
                logger.info(_("[scheduler] 공정-디자인룰 변경 없음 - skip"))
            else:
                logger.info(_("[scheduler] 공정-디자인룰 {count}건 동기화 완료").format(count=count))
        except Exception as e:
            _send_sync_failure_alert('enqueue_dcq_sync_failed', [{'context': '-', 'target': '공정-디자인룰'}])
            logger.error(_("[scheduler] 공정-디자인룰 동기화 실패: {e}").format(e=e), exc_info=True)
        finally:
            if engine:
                engine.dispose()


MAP_SCHEDULE_ALERT_TARGET = [{'context': '-', 'target': 'MAP 예정일'}]


# claude 수정 (2026-10-29): 결재현황 MAP 목적 'MM/DD 예정' 배지용 DCQ 예정일 동기화 잡 추가
def sync_map_schedule():
    """
    DCQ 에서 라인-제품 예정일 데이터를 매일 1회 가져와 api_mapschedule 테이블에 저장
    - 소스 날짜 값에 시간이 섞여 있어도 날짜만 남긴다(날짜로 해석되지 않는 행은 버린다).
      format='mixed' 는 행마다 형식을 따로 해석한다 — 없으면 첫 행 형식으로 고정돼 시간 없는 행이 버려진다.
    - 로그인 실패/계정 조회 실패/조회 예외/빈 결과(날짜 정리 후 0건 포함) 모두 실패로 기록하고
      `mailer.enqueue_dcq_sync_failed()` 로 알림 메일을 큐에 적재한다 — 이때 기존 테이블은 지우지 않는다.
    """
    engine = None
    try:
        engine = get_django_engine()
    except Exception as e:
        logger.error(_("[scheduler] Django DB 엔진 생성 실패: {e}").format(e=e), exc_info=True)
        return

    with external_sync_lock():
        dcq_id = ensure_dcq_session()
        if not dcq_id:
            _send_sync_failure_alert('enqueue_dcq_sync_failed', MAP_SCHEDULE_ALERT_TARGET)
            logger.error(_("[scheduler] DCQ 세션 확보 실패로 인해 MAP 예정일 동기화를 중단합니다"))
            return

        try:
            query = """
                SELECT DISTINCT line, date, process, product
                FROM sd.tg
                WHERE line IS NOT NULL AND line != ''
            """
            df = get_data_from_dcq(query, dcq_id)

            if df is not None and len(df) > 0:
                df = df.rename(columns={'date': 'scheduled_date'})
                df['scheduled_date'] = pd.to_datetime(df['scheduled_date'], errors='coerce', format='mixed').dt.date
                df = df.dropna(subset=['scheduled_date'])
                df = df[df['product'].notna() & (df['product'] != '')]
                df['process'] = df['process'].fillna('')
                df = df[['line', 'process', 'product', 'scheduled_date']].drop_duplicates()

            if df is None or len(df) == 0:
                _send_sync_failure_alert('enqueue_dcq_sync_failed', MAP_SCHEDULE_ALERT_TARGET)
                logger.warning(_("[scheduler] MAP 예정일 데이터가 없습니다"))
                return

            # claude 수정 (2026-11-30): 같은 데이터면 쓰기 skip — 매 회차 재적재로 id(AUTO_INCREMENT) 최대치 초과 방지
            count = _write_table_if_changed(engine, 'api_mapschedule', df, MAP_SCHEDULE_COLUMNS)
            if count is None:
                logger.info(_("[scheduler] MAP 예정일 변경 없음 - skip"))
            else:
                logger.info(_("[scheduler] MAP 예정일 {count}건 동기화 완료").format(count=count))
        except Exception as e:
            _send_sync_failure_alert('enqueue_dcq_sync_failed', MAP_SCHEDULE_ALERT_TARGET)
            logger.error(_("[scheduler] MAP 예정일 동기화 실패: {e}").format(e=e), exc_info=True)
        finally:
            if engine:
                engine.dispose()


# claude 수정 (2026-11-22): 마지막 임시저장(updated_at) 후 60일이 지난 임시저장(draft) 문서 자동 삭제 잡 추가(사용자 결정 — 60일 고정·알림 없음·개발에서도 실행)
DRAFT_RETENTION_DAYS = 60
DELETE_STALE_DRAFTS_JOB_ID = 'delete_stale_drafts'
DELETE_STALE_DRAFTS_HOUR = 3


def delete_stale_drafts():
    """마지막 임시저장 후 `DRAFT_RETENTION_DAYS`(60일)가 지난 임시저장 문서를 삭제한다.

    - 대상: `status='draft'` 이고 `updated_at` 이 지금으로부터 60일보다 이전인 문서.
      `updated_at`(auto_now)은 임시저장·자동저장(PATCH) 때 갱신되고, '그룹 지정'처럼
      `save(update_fields=[...])` 로 다른 필드만 저장할 때는 갱신되지 않는다.
    - 반려·중단·진행 중·승인 문서는 대상이 아니다.
    - 메일은 보내지 않는다(사용자 결정). 삭제는 복구 불가라 문서마다 서버 로그를 남긴다
      (철회 삭제 `_delete_withdrawn_document` 와 같은 방식).

    Returns:
        int: 삭제한 문서 수.
    """
    from datetime import timedelta
    from .models import RequestDocument

    cutoff = timezone.now() - timedelta(days=DRAFT_RETENTION_DAYS)
    stale = RequestDocument.objects.filter(status='draft', updated_at__lt=cutoff)
    deleted = 0
    for document in stale:
        logger.warning(
            "[DELETE_STALE_DRAFT] doc=%s title=%r requester=%s last_saved=%s retention_days=%s",
            document.pk, document.title,
            getattr(document.requester, 'loginid', '-') if document.requester_id else '-',
            document.updated_at.isoformat(), DRAFT_RETENTION_DAYS,
        )
        document.delete()
        deleted += 1
    if deleted:
        logger.info(_("[scheduler] 오래된 임시저장 {count}건 자동 삭제").format(count=deleted))
    return deleted


def _add_delete_stale_drafts_job(scheduler):
    """`delete_stale_drafts` 를 매일 03:00(KST) 잡으로 등록한다 — 전체·메일 전용 스케줄러 공용."""
    from apscheduler.triggers.cron import CronTrigger
    scheduler.add_job(
        delete_stale_drafts,
        trigger=CronTrigger(hour=DELETE_STALE_DRAFTS_HOUR, minute=0),
        id=DELETE_STALE_DRAFTS_JOB_ID,
        name='오래된 임시저장 자동 삭제',
        replace_existing=True,
        max_instances=1,
    )


# claude 수정 (2026-11-28): 30일 지난 운영 로그 파일 삭제 잡 추가 — 운영(start())에서만 등록, LOG_DIR 이 없으면 아무것도 하지 않는다(docs/LOGGING.md)
DELETE_OLD_LOG_FILES_JOB_ID = 'delete_old_log_files'
DELETE_OLD_LOG_FILES_HOUR = 3
DELETE_OLD_LOG_FILES_MINUTE = 10


def _add_delete_old_log_files_job(scheduler):
    """`logging_utils.delete_old_log_files` 를 매일 03:10(KST) 잡으로 등록한다."""
    from apscheduler.triggers.cron import CronTrigger
    from .logging_utils import delete_old_log_files
    scheduler.add_job(
        delete_old_log_files,
        trigger=CronTrigger(hour=DELETE_OLD_LOG_FILES_HOUR, minute=DELETE_OLD_LOG_FILES_MINUTE),
        id=DELETE_OLD_LOG_FILES_JOB_ID,
        name='30일 지난 운영 로그 파일 삭제',
        replace_existing=True,
        max_instances=1,
    )


# start_mail_only()(SKIP_SCHEDULER=true, 예: 개발)에서는 add_job 하지 않는 무거운 외부 동기화
# 잡 ID. DjangoJobStore 는 DB(django_apscheduler_djangojob 테이블)에 저장된 잡을 연결 시 그대로
# 복원하므로, 이 잡들이 (예: db-sync 로 운영 잡 상태가 dev DB 에 유입되는 등) DB 에 남아있으면
# add_job 을 호출하지 않아도 그대로 실행될 수 있다. start_mail_only() 는 스케줄러를 시작하기 전에
# 이 ID 들을 `DjangoJob` ORM 으로 직접 지워 이를 막는다(이유는 start_mail_only() 자체 docstring 참고).
HEAVY_SYNC_JOB_IDS = [
    'sync_form_options', 'sync_rtdb_options', 'sync_holidays', 'sync_design_rule',
    'check_map_completion_mail', 'sync_map_schedule',
]


def start():
    from apscheduler.schedulers.background import BackgroundScheduler
    from apscheduler.triggers.interval import IntervalTrigger
    from django_apscheduler.jobstores import DjangoJobStore
    from django.db.utils import ProgrammingError
    import threading

    scheduler = BackgroundScheduler(timezone='Asia/Seoul')
    scheduler.add_jobstore(DjangoJobStore(), 'default')

    try:
        # claude 수정 (2026-11-16): 1시간 → SYNC_FORM_OPTIONS_INTERVAL_MINUTES(10분) — System R 판정 대기 단축
        scheduler.add_job(
            sync_form_options,
            trigger=IntervalTrigger(minutes=SYNC_FORM_OPTIONS_INTERVAL_MINUTES),
            id='sync_form_options',
            name='DCQ 폼 옵션 동기화',
            replace_existing=True,
            max_instances=1,
        )

        scheduler.add_job(
            sync_rtdb_options,
            trigger=IntervalTrigger(minutes=10),
            id='sync_rtdb_options',
            name='RTDB 폼 옵션 동기화(공정-품목/품목-공정ID)',
            replace_existing=True,
            max_instances=1,
        )

        from apscheduler.triggers.cron import CronTrigger
        scheduler.add_job(
            sync_holidays,
            trigger=CronTrigger(hour=2, minute=0),
            id='sync_holidays',
            name='공휴일 동기화',
            replace_existing=True,
            max_instances=1,
        )

        scheduler.add_job(
            sync_design_rule,
            trigger=CronTrigger(hour=2, minute=0),
            id='sync_design_rule',
            name='공정-디자인룰 동기화',
            replace_existing=True,
            max_instances=1,
        )

        # claude 수정 (2026-10-29): MAP 예정일 동기화 잡 등록(매일 02:00, 다른 DCQ 일일 잡과 같은 시각)
        scheduler.add_job(
            sync_map_schedule,
            trigger=CronTrigger(hour=2, minute=0),
            id='sync_map_schedule',
            name='MAP 예정일 동기화',
            replace_existing=True,
            max_instances=1,
        )

        from .mailer import process_mail_queue
        scheduler.add_job(
            process_mail_queue,
            trigger=IntervalTrigger(minutes=1),
            id='process_mail_queue',
            name='결재 알림 메일 큐 발송',
            replace_existing=True,
            max_instances=1,
        )

        from .pop3_mail import check_map_completion_mail
        scheduler.add_job(
            check_map_completion_mail,
            trigger=IntervalTrigger(minutes=10),
            id='check_map_completion_mail',
            name='POP3 완료 알림 메일 → MAP 목적 NEW 매칭',
            replace_existing=True,
            max_instances=1,
        )

        # claude 수정 (2026-11-22): 오래된 임시저장 자동 삭제 잡(매일 03:00) 등록
        _add_delete_stale_drafts_job(scheduler)
        # claude 수정 (2026-11-28): 30일 지난 운영 로그 파일 삭제 잡(매일 03:10) 등록
        _add_delete_old_log_files_job(scheduler)

        # 구(舊) 단독 잡(process_product 전용)이 통합 잡으로 대체되어 남아있으면 제거한다.
        try:
            scheduler.remove_job('sync_process_product')
        except Exception:
            pass

        scheduler.start()
        # claude 수정 (2026-11-28): 기동 로그에 매일 03:10 운영 로그 파일 정리 추가(2026-11-22: 03:00 임시저장 삭제, 2026-11-16: DCQ 주기 1 시간 → 10 분)
        logger.info(_("[scheduler] APScheduler 시작 - 10 분 주기 DCQ 동기화 / 10 분 주기 RTDB 폼 옵션 / 10 분 주기 POP3 완료 메일 매칭 / 매일 02:00 공휴일·공정-디자인룰·MAP 예정일 동기화 / 매일 03:00 오래된 임시저장 자동 삭제 / 매일 03:10 30일 지난 로그 파일 삭제 등록"))

        # claude 수정 (2026-10-29): 기동 시 순차 실행 DCQ 잡에 sync_map_schedule 추가
        def _run_dcq_jobs_sequentially():
            # sync_form_options/sync_holidays/sync_design_rule/sync_map_schedule 는 모두 DCQ 를 사용한다.
            # external_sync_lock() 이 DCQ-DCQ, DCQ-RTDB 세션 겹침을 막아주지만, 여러 daemon
            # 스레드가 기동 시 동시에 시작되는 것 자체를 없애기 위해 하나의 스레드에서 순차 실행한다.
            sync_form_options()
            sync_holidays()
            sync_design_rule()
            sync_map_schedule()

        threading.Thread(target=_run_dcq_jobs_sequentially, daemon=True).start()
        threading.Thread(target=sync_rtdb_options, daemon=True).start()
    except ProgrammingError as e:
        logger.warning(_("[scheduler] 테이블이 아직 생성되지 않았습니다. 마이그레이션 후 재시작됩니다: {e}").format(e=e), exc_info=True)


def start_mail_only():
    """무거운 DCQ 동기화를 건너뛰는 환경(SKIP_SCHEDULER=true, 예: 개발)에서도
    외부 DB 가 필요 없는 결재 알림 메일 큐 발송 잡만 단독으로 실행한다.

    DjangoJobStore 는 DB 에 저장된 잡을 연결 시 그대로 복원한다 - add_job 을 호출하지 않은
    HEAVY_SYNC_JOB_IDS 잡도 DB 에 남아있으면(예: db-sync 로 운영 잡 상태가 dev DB 로 유입된
    경우) 그대로 실행될 수 있다. 이를 막기 위해 스케줄러를 만들기 전에 해당 잡 행을
    `DjangoJob` ORM 으로 직접 지운다.

    ⚠️ `scheduler.remove_job()`(APScheduler API)이 아니라 ORM 삭제를 쓰는 이유: `remove_job()`
    은 스케줄러 `state`가 STOPPED(= `scheduler.start()` 호출 전)이면 이 잡스토어의 잡을 실제로
    지우지 않고 이 스케줄러 인스턴스의 `_pending_jobs`(이번 호출에서 `add_job`한 잡)만 뒤진다
    (`apscheduler/schedulers/base.py`의 `remove_job()`). DB 에서 상속된 잡은 `_pending_jobs`에
    없으므로 `JobLookupError`만 나고 조용히 무시되어 **아무 것도 지워지지 않는다** - 실제로
    이 방식으로 먼저 구현했다가 재현 테스트로 잡히지 않는 것을 확인하고 ORM 삭제로 바꿨다.
    """
    from apscheduler.schedulers.background import BackgroundScheduler
    from apscheduler.triggers.interval import IntervalTrigger
    from django_apscheduler.jobstores import DjangoJobStore
    from django_apscheduler.models import DjangoJob
    from django.db.utils import ProgrammingError

    scheduler = BackgroundScheduler(timezone='Asia/Seoul')

    try:
        stale_jobs = DjangoJob.objects.filter(id__in=HEAVY_SYNC_JOB_IDS)
        stale_ids = list(stale_jobs.values_list('id', flat=True))
        if stale_ids:
            stale_jobs.delete()
            logger.warning(
                _("[scheduler] SKIP_SCHEDULER=true 인데 잡스토어에 남아있던 무거운 동기화 잡을 "
                  "제거했습니다: {job_ids} (db-sync 등으로 외부 잡 상태가 유입되었을 수 있습니다)")
                .format(job_ids=', '.join(stale_ids))
            )

        scheduler.add_jobstore(DjangoJobStore(), 'default')

        from .mailer import process_mail_queue
        scheduler.add_job(
            process_mail_queue,
            trigger=IntervalTrigger(minutes=1),
            id='process_mail_queue',
            name='결재 알림 메일 큐 발송',
            replace_existing=True,
            max_instances=1,
        )
        # claude 수정 (2026-11-22): 오래된 임시저장 자동 삭제는 외부 DB 가 필요 없어 개발에서도 실행한다(사용자 결정)
        _add_delete_stale_drafts_job(scheduler)
        scheduler.start()
        logger.info(_("[scheduler] 메일 전용 스케줄러 시작 - 1 분 주기 결재 알림 발송 / 매일 03:00 오래된 임시저장 자동 삭제"))
    except ProgrammingError as e:
        logger.warning(_("[scheduler] 테이블이 아직 생성되지 않았습니다. 마이그레이션 후 재시작됩니다: {e}").format(e=e), exc_info=True)
