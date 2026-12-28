"""결재 알림 메일 발송 모듈

설계 개요
---------
1. 각 결재 전이(상신/합의/반려/완료) 시점에 `enqueue_*` 로 `MailNotification`
   행을 큐에 적재한다. 적재는 INSERT 한 번뿐이라 기존 결재 트랜잭션 안에서
   안전하게 수행된다(외부 HTTP 없음 → 문서 락을 오래 점유하지 않음).
2. APScheduler 잡 `process_mail_queue` 가 주기적으로 `pending` 행을 꺼내
   DXHUB 메일 API 로 발송한다. 실패 시 `attempts` 를 누적하며
   `max_attempts`(기본 5) 회까지 재시도한다. DB 영속이라 서버 재시작에도
   재시도 상태가 보존된다.

수신자 규칙
-----------
- PL 검토: 지정 PL 각각 1명(다중 지정 시 개별 발송)
- R: 담당자 지정 시 그 1명(제목에 "[이름님]" 표시), 미지정(도착 시점)이면 TE_R 팀 전원
- RV(검토자): 담당자 합의로 검토자 차례가 되는 시점에 그 1명(제목에 "[이름님]" 표시)
- RA(R 후결자)·PA(제품 후결자): 병렬 진행 시작 시 각 후결자에게 개별 발송
  · R 후결자(고정 후결자, settings.POST_APPROVER_LOGINID)는 "[후결 요청]" 제목 고정
  · 제품 후결자(작성자가 지정한 PL)는 다른 단계와 동일하게 "[이름님] [결재 요청] {제목}" 형식
- P/Q: 담당자 지정 시 그 1명, 미지정 시 P팀(TE_P·TE_Q 권한 보유) 전원 — Q 는 P 단계(P→PV)가 끝나는 시점에 발송
- J: 담당자(claim) 지정 시 그 1명, 미지정(도착 시점)이면 고정 주소
- O/E: 해당 역할(TE_O/TE_E) 팀 전원
- 반려: "개인 수신자" 메일 1통(요청서 작성자 + 현재 회차에서 이미 합의했던 전원 + RA/SA
  개인 수신자, 중복 제거) + 아직 합의를 마치지 않은 결재선 단계의 담당 팀별로 각각 별도
  메일 1통씩(반려한 본인 제외). 서로 다른 팀(TE_R/P팀(TE_P+TE_Q)/TE_J/TE_O/TE_E)은 한 통에 묶지
  않는다(2026-09 개편). 이미 합의를 마친 팀은 발송 대상이 아니다.
  · PL 단계에서 반려된 경우, 아직 합의/반려하지 않은 나머지 지정 PL(pending)은 개인
    수신자 메일에 포함
- 승인 완료: 현재 회차 결재 경로에 참여했던 전원 + 작성자 + 문서 공유 그룹 멤버(2026-11, 중복 제거)
- 상신 통보/결재 완료 통보(notify_submitted/notify_approved): 통보처(+상신 받기 구독자) + 작성자
  + 문서 공유 그룹 멤버(2026-11). 같은 메일 1통에 합류하며 겹치는 주소는 1번만 받는다
- P 단계 완료 통보(notify_p_completed): TE_O·TE_J 각각 별도 메일(참고용, 결재 권한과 무관,
  2026-09부터 팀별 분리 발송)
- 철회 완료(withdraw_completed): "개인 수신자" 메일 1통(지정 PL 전원 + 통보처 전원 +
  RA/SA 개인 담당자 + 작성자) + 실제로 결재가 진행된 팀별로 각각 별도 메일 1통씩
  (2026-09 개편)
- 철회 요청/취소(withdraw_requested/withdraw_cancelled): 확인 대상 단계 중 담당자가
  배정된 개인들을 묶은 메일 1통 + 미배정 팀별로 각각 별도 메일 1통씩(2026-09 개편)
- 팀별 분리 발송으로 한 결재 액션에서 여러 통이 나올 때는 동시에 겹쳐 보내지 않는다 —
  트랜잭션 커밋 후 스레드 1개가 순서대로(순서 자체는 무관) 즉시 발송을 시도한다
  (`_dispatch_batch`/`_send_now_async_sequential`). 재시도 안전망(`process_mail_queue`)은
  원래부터 한 건씩 순차 처리라 별도 변경이 필요 없다.
- R/J/O 완료 통보(notify_rjo_completed, 2026-09 신설): 2구역 R(+RV, 있으면)과 3구역 J·O 가
  모두 합의를 마친 시점에 P팀(TE_P·TE_Q) 전원에게 참고용 통보(결재 권한과 무관, 단일 팀이라
  분리 발송 없이 즉시 발송). 현재(최신) 회차 기준으로만 판정하므로, 반려로 새 회차가
  열리면 이전 회차의 J/O 합의 이력은 새 회차 판정에 영향을 주지 않는다
  (`views.py _is_r_zone_complete`/`approve_step`).
- 라인 수신 설정(mail_lines) 필터: 위에서 산출된 수신자 중, 의뢰서의 라인(detail.line)을
  권한 관리 '이메일 설정'에서 끈 사람을 제외한다(`_filter_by_mail_lines`). '전체 받기'
  (receive_all_mail, 기본값)가 켜져 있으면 라인과 무관하게 전부 받는다. 대상 역할은
  TE_R/P/Q/J/O/E·MASTER 이고 PL·NONE 은 적용받지 않는다. 담당자로 지정된 단계의 결재 요청
  메일도 예외 없이 필터를 탄다. **의뢰서 관련 메일은 예외 없이 전부 이 필터를 탄다**
  (2026-09부터 '상신 받기' 구독자와 R/J/O 완료 통보도 포함). VOC 메일만 라인 개념이
  없어 필터 대상이 아니다.
- 상신 받기(receive_submit_mail, 2026-08 신설): TE_P·TE_Q 사용자가 권한 관리 '이메일 설정'에서
  켜면, 상신·재상신 시 통보처와 같은 메일(notify_submitted)을 추가로 받는다. '전체 받기'
  토글과는 독립적으로 관리되지만(하나를 꺼도 다른 하나는 그대로), 라인 수신 설정
  (mail_lines) 필터 자체는 2026-09부터 이 메일에도 적용된다.
- 중단(PAUSE, 2026-09 신설): 요청/재개(pause_requested/pause_resumed)는 확인 대상·재개
  대상 단계에 담당자가 있으면 그 1명, 없으면 담당 팀별로 각각 별도 메일(withdraw_requested와
  동일 규칙 재사용). 확정(pause_confirmed)은 대상 단계 전원 확인이 끝난 시점에만 작성자 +
  지금까지 진행된 팀별로 각각 별도 메일 1통씩(부분 확인 시점엔 무메일). 거부(pause_rejected)는
  요청자 + 작성자 1통. cancel-pause(요청 취소)는 resume과 목적이 겹쳐 이번 범위에서 제외했다.
- 삭제(document_deleted, 2026-09 신설): withdraw_completed와 동일한 수신자 규칙
  (resolve_withdraw_completed_recipients 재사용) — 개인 수신자 1통 + 진행된 팀별로 각각
  별도 메일. 반드시 document.delete() 앞에서 호출해야 한다.
- 후결자 제거(post_approver_removed, 2026-09 신설): 제거된 후결자 본인에게만 개인화 메일 1통.
- 결재선 제외(route_member_removed, 2026-10 신설): 결재 경로 변경으로 PL/SA 에서 빠진 사람 본인에게만
  개인화 메일 1통. 새로 추가된 PL/SA/RA 에게는 기존 단계 도착(stage_arrival) 메일을 그대로 쓴다.
- Validation System 변경 / Partial Shot 변경: 상신자가 상신 후 값을 직접 고치는 기능이지만,
  둘 다 **메일을 보내지 않는다**(2026-09 정책) — 화면(결재 현황/상세보기)에서만 확인한다.
- MAIL_REDIRECT_TO 설정 시 위 결과를 무시하고 전원 그 주소로 강제(개발/검증용)
"""
import logging
import re
import threading
from html import unescape

import requests
from urllib3.exceptions import InsecureRequestWarning

from django.conf import settings
from django.db import connection, transaction
from django.db.models import Max, Q
from django.utils import timezone
from django.utils.html import escape

from .models import VOC, ApprovalStep, MailNotification, UserProfile, VocMention, ADDRESS_BOOK_MAIL_DOMAIN

logger = logging.getLogger(__name__)

# 사내 self-signed 인증서 대응으로 verify=False 사용 → 경고 억제
requests.packages.urllib3.disable_warnings(InsecureRequestWarning)

# DXHUB 외부 API 호출 타임아웃(초)
DXHUB_TIMEOUT = 10

# claude 수정 (2026-12-28): 단계 1개 → 역할 여러 개로 변경 — P·Q 단계는 TE_P·TE_Q 가 함께 담당한다(사용자 결정)
# 결재 단계(agent) → 담당 권한 역할(UserProfile.role) 목록
AGENT_ROLES_MAP = {
    'PL': ('PL',),
    'R': ('TE_R',),
    'P': UserProfile.P_TEAM_ROLES,
    'Q': UserProfile.P_TEAM_ROLES,
    'J': ('TE_J',),
    'O': ('TE_O',),
    'E': ('TE_E',),
}

# claude 수정 (2026-12-28): Q 검토자(QV) 추가
# 검토자 단계 → 담당자 단계. 검토자(RV/PV/QV/EV)는 담당자와 같은 팀 소속이라
# 팀 이메일을 구할 때 담당자 단계로 환산한다(RV→R, PV→P, QV→Q, EV→E).
REVIEWER_TO_MAIN_AGENT = {'RV': 'R', 'PV': 'P', 'QV': 'Q', 'EV': 'E'}

# 검토자 단계 — 지정됐을 때만 생성되는 선택 단계라, 실제 step 이 없으면 결재선에 없는 것으로 본다.
REVIEWER_AGENTS = ('RV', 'PV', 'QV', 'EV')


# claude 수정 (2026-12-28): P·Q 단계는 담당 팀(P팀)이 같아 팀 메일을 한 통으로 묶는다(같은 메일이 두 통 가지 않게)
def mail_team_key(agent):
    """팀별 분리 발송에서 이 단계가 속하는 팀의 대표 agent('R'/'P'/'J'/'O'/'E'). Q·QV 는 P팀('P')이다."""
    main_agent = REVIEWER_TO_MAIN_AGENT.get(agent, agent)
    return 'P' if main_agent == 'Q' else main_agent


# 반려 시 "잔여 결재선" 산출에 사용하는 결재선(라우팅) 단계 목록.
# PL 은 별도 규칙(미합의 지정 PL 포함)을 따르므로 여기서 제외한다.
# claude 수정 (2026-12-28): Q(+QV) 추가 — P 가 있는 모든 경로에서 P 다음. Q 도입 전에 P 가 끝난 회차는 route_agents_for 가 뺀다
# Only MAP 의뢰서는 P/Q/O/E/J 없이 R 까지만 진행하고 후결자(R 후결자 RA·제품 후결자 PA)로 종단한다.
# claude 수정 (2026-11-13): 2구역 System R(RS) 추가 — 일반·Only MAP 결재선에 R 과 병렬로 들어간다(팀이 없어 수신자는 없다)
# claude 수정 (2026-12-01): 후결자 분리 — 제품 후결자(PA)를 R 후결자(RA)와 별도 단계로 결재선에 넣는다
ROUTE_AGENTS_ONLY_MAP = ('SA', 'R', 'RV', 'RS', 'RA', 'PA')
# 'MAP 삭제' 의뢰서는 PL 합의 후 2구역(P→Q·J·O)을 병렬로 진행하고, 모두 합의하면
# 3구역(R)이 열려 마지막으로 진행한다(R은 병렬 구성원이 아니라 2구역 다음 단독 관문).
# E(MASK)·EV 와 후결자(RA)는 생성하지 않으므로 경로에서도 빠진다(고정 후결자도 없는 유일한 경로).
ROUTE_AGENTS_MAP_DELETE_EDIT = ('SA', 'P', 'PV', 'Q', 'QV', 'J', 'O', 'R', 'RV')
# 'ADI CD 변경' 의뢰서는 PL 합의 후 R·O 없이 P→Q·J 만 병렬로 진행한다.
# E(MASK)·EV 와 후결자(RA)도 생성되지 않으므로 경로에서 빠진다.
ROUTE_AGENTS_ADI_CD = ('SA', 'P', 'PV', 'Q', 'QV', 'J')
ROUTE_AGENTS_DEFAULT = ('SA', 'R', 'RV', 'RS', 'P', 'PV', 'Q', 'QV', 'J', 'O', 'E', 'EV', 'RA', 'PA')
# 기타 목적이 'Overlay 변경' 하나뿐인 의뢰서는 일반 경로에서 J 가 빠진다
# (2구역 R·RV 도 빠지지만, R 이 이미 생성된 진행 중 회차가 있어 회차 기준으로 route_agents_for 가 뺀다).
ROUTE_AGENTS_NO_J = tuple(a for a in ROUTE_AGENTS_DEFAULT if a != 'J')
# 2구역(R 담당자·검토자·System R) 단계 — R 없이 진행하는 회차에서 결재선에서 뺀다.
R_ZONE_AGENTS = ('R', 'RV', 'RS')
# Q 단계 — Q 도입 전에 P 가 끝난 회차(is_q_skipped)에서 결재선에서 뺀다.
Q_STAGE_AGENTS = ('Q', 'QV')


# claude 수정 (2026-12-28): Q 도입 전에 P 가 끝난 회차(is_q_skipped)는 Q·QV 를 결재선에서 뺀다
def route_agents_for(document):
    """의뢰서의 요청 목적에 맞는 결재선(라우팅) 단계 목록을 돌려준다.

    경로 카드 표시와 반려 수신자 산출이 같은 규칙을 쓰도록 여기에 모은다.

    일반 경로에서 현재 회차가 2구역(R) 없이 진행되면 R·RV 를 뺀다 — 그 회차에 결재선이 없는
    TE_R 팀이 반려 메일을 받지 않게 하기 위해서다.
    - 'Overlay만 변경' 단독 + MAP 목적 EXISTING(`skip_r_stage`, 2026-12-07 부터 EXISTING 만 — NEW·CLONE 은 R 을 거친다):
      현재 회차에 R step 이 없으면 뺀다(PL 단계 포함).
      R 이 이미 생성된 진행 중 회차는 그대로 R 을 거치므로 유지한다.
    - 반려 후 재상신 R 생략(`is_r_skipped`): R 없이 3구역이 열린 회차면 뺀다.

    O 재합의가 생략된 회차(`is_o_skipped`, Case U)는 O 가 있는 모든 경로에서 O 를 뺀다.
    J 표가 전부 '자동 미진행' 키워드 행(또는 0행)이라 J 를 건너뛴 회차(`is_j_skipped`)도 같다.
    (2026-12-17 부터 O 는 표 내용으로 건너뛰지 않는다. 그 전에 O 없이 열린 회차는 `is_o_skipped` 로 계속 빠진다.)
    """
    if document.is_only_map():
        return ROUTE_AGENTS_ONLY_MAP
    max_round = _current_round(document)
    q_skipped = max_round is not None and document.is_q_skipped(max_round)

    def without_skipped_q(route):
        return tuple(a for a in route if a not in Q_STAGE_AGENTS) if q_skipped else route

    if document.is_adi_cd_change():
        return without_skipped_q(ROUTE_AGENTS_ADI_CD)
    # claude 수정 (2026-11-04): O 재합의 생략(Case U) 회차는 O 를 결재선에서 뺀다 — TE_O 반려 메일 제외·경로 카드 해당없음
    o_skipped = max_round is not None and document.is_o_skipped(max_round)
    if document.is_map_delete_edit():
        route = without_skipped_q(ROUTE_AGENTS_MAP_DELETE_EDIT)
        return tuple(a for a in route if a != 'O') if o_skipped else route
    route = without_skipped_q(ROUTE_AGENTS_NO_J if document.skip_j_stage() else ROUTE_AGENTS_DEFAULT)
    # claude 수정 (2026-11-16): J 표가 전부 '자동 미진행' 키워드 행(또는 0행)이라 J 를 건너뛴 회차는 J 를 결재선에서 뺀다
    if max_round is not None and document.is_j_skipped(max_round):
        route = tuple(a for a in route if a != 'J')
    if o_skipped:
        route = tuple(a for a in route if a != 'O')
    has_r = max_round is not None and ApprovalStep.objects.filter(
        document=document, round=max_round, agent__in=R_ZONE_AGENTS,
    ).exists()
    if (document.skip_r_stage() and not has_r) or (max_round is not None and document.is_r_skipped(max_round)):
        route = tuple(a for a in route if a not in R_ZONE_AGENTS)
    return route

# 메일 본문 '결재 경로' 카드에 실릴 수 있는 전체 agent 유니버스. 웹 '결재 경로' 탭과 같은
# 목록을 쓴다(검토자 RV/PV/QV/EV 는 담당 단계 바로 뒤). 실제 표시 순서는 문서별
# `_route_display_order()`가 이 유니버스를 `pause_zones()` 구역 순서로 재배열해 정한다 —
# 예전엔 이 상수 순서를 그대로 썼는데, R 이 항상 P/J/O 보다 먼저라고 고정 가정해
# 'MAP 삭제'(R 이 2구역이 아니라 P·J·O 다음 3구역)에서 R 이 실제보다 앞서 표시됐다(2026-09).
ROUTE_DISPLAY_ORDER = ('PL', 'SA', 'R', 'RV', 'RS', 'RA', 'PA', 'P', 'PV', 'Q', 'QV', 'J', 'O', 'E', 'EV')


def _route_display_order(document):
    """이 문서의 구역(zone) 순서를 따르는 '결재 경로' 카드 행 순서.

    `document.pause_zones()`는 문서 타입별 실제 구역 구성·순서를 담고 있다(이 경로에
    전혀 없는 agent 는 아예 나열되지 않는다). 여기서는 그 순서를 먼저 따르고, 어떤 경로에도
    없는 나머지 agent(예: ADI CD 변경의 R·O·RA)는 뒤에 이어 붙인다 — `_route_rows()`가
    이들도 '해당없음' 행으로 보여줘야 하므로 유니버스(`ROUTE_DISPLAY_ORDER`) 전체가 필요하다.
    """
    ordered = []
    seen = set()
    for zone in document.pause_zones():
        for agent in zone:
            if agent not in seen:
                ordered.append(agent)
                seen.add(agent)
    for agent in ROUTE_DISPLAY_ORDER:
        if agent not in seen:
            ordered.append(agent)
            seen.add(agent)
    return ordered

# 결재 경로 카드의 상태 표기 — (라벨, 글자색, 배경색). 상태 색은 의미를 담고 있어
# 이벤트 테마(EVENT_THEME)와 무관하게 고정한다(웹 결재 경로 탭과 동일 팔레트).
ROUTE_STATUS_STYLE = {
    # (2026-08) 라벨을 웹 결재현황 '현재 단계' 그리드와 맞췄다: 합의→완료, 대기→대기중.
    'approved': ('완료', '#059669', 'rgba(5,150,105,0.1)'),
    'rejected': ('반려', '#dc2626', 'rgba(220,38,38,0.1)'),
    'reviewing': ('검토중', '#d97706', 'rgba(217,119,6,0.1)'),
    'waiting': ('대기중', '#8794a6', 'rgba(107,138,176,0.12)'),
    # (2026-08) 이 의뢰서의 결재 경로에 없는 단계. 예전엔 행 자체를 만들지 않아 "왜 없는지"가
    # 드러나지 않았다. 웹 그리드처럼 행을 남기고 해당없음으로 표시한다.
    'na': ('해당없음', '#adb5bd', 'rgba(107,138,176,0.1)'),
    # (2026-08 이전 OR 시절 문서에만 남는 이력) EV 1명 합의로 단계가 끝나면 남은 검토자는
    # skip 으로 닫혔다. 지금은 EV도 전원 합의(AND)라 새로 생기지 않는다.
    # 색은 '대기' 와 같은 회색 계열 — 판단하지 않았다는 뜻이라 주의를 끌 필요가 없다.
    'skipped': ('건너뜀', '#8794a6', 'rgba(107,138,176,0.12)'),
}

# 담당자가 배정되지 않은 단계의 담당자 칸 문구
ROUTE_UNASSIGNED_LABEL = '담당자 미지정'

# 경로 카드에 싣는 코멘트 최대 길이(초과분은 잘라내고 말줄임표를 붙인다)
ROUTE_COMMENT_MAX_LEN = 300

# 단계 도착 시 팀 전원에게 보내는 단계 (담당자 지정 개념이 없는 병렬 단계 + 미배정 R)
TEAM_BROADCAST_AGENTS = ('O', 'E')

# (2026-08) 담당자 미지정 시 쓰던 고정 수신 주소(UNASSIGNED_FALLBACK = {'J': ...})를 삭제했다.
# J 가 R 합의 시점의 독립 병렬 단계가 되면서 TE_J 팀원 누구나 선점·합의하는 구조가 됐는데,
# 도착 메일만 대표 주소 1곳으로 가면 팀원 개개인이 자기 차례를 알 수 없다. 이제 J 도
# P/R 과 동일하게 "미배정이면 팀 전원, 배정 후엔 그 담당자 1명" 규칙을 쓴다.
# (하드코딩된 고정 주소 문제 `docs/E2E_TEST_AND_BUGS.md` B-44 도 함께 해소된다.)

# 메일 본문 표기용 단계 라벨 (마스킹된 비즈니스 용어 대신 코드 사용)
AGENT_LABEL = {
    'PL': 'PL 검토',
    'R': 'R',
    'RV': '검토자',
    'P': 'P',
    'PV': '검토자',
    'Q': 'Q',
    'QV': '검토자',
    'J': 'J',
    'O': 'O',
    'E': 'E',
    'EV': '검토자',
    # claude 수정 (2026-12-01): 후결자 분리 — R 후결자(RA, 고정)·제품 후결자(PA, 작성자 지정) 라벨
    'RA': 'R 후결자',
    'PA': '제품 후결자',
    'SA': '영업/기술지원 합의자',
    'RS': 'System R',
}

# 결재선 제외 메일(route_member_removed)에서 "무엇에서 제외됐는지" 로 쓰는 지정 항목 이름
ROUTE_MEMBER_LABEL = {
    'PL': '검토자(PL)',
    'SA': '영업/기술지원 합의자',
}


# agent 가 없는 이벤트(반려/완료/통보)에서 KPI "결재 단계" 타일에 표시할 상태 문구
EVENT_STATUS_LABEL = {
    'rejected': '반려',
    'approved': '승인 완료',
    'notify_submitted': '상신 통보',
    'notify_approved': '결재 완료 통보',
    'notify_p_completed': 'P 단계 완료 통보',
    'withdraw_requested': '철회 요청',
    'withdraw_completed': '철회 완료',
    'withdraw_rejected': '철회 거부',
    'withdraw_cancelled': '철회 요청 취소',
    'pause_requested': '중단 요청',
    'pause_confirmed': '중단 확정',
    'pause_rejected': '중단 거부',
    'pause_resumed': '결재 재개',
    'document_deleted': '삭제',
    'post_approver_removed': '후결자 제외',
    'route_member_removed': '결재선 제외',
    'notify_rjo_completed': 'R/J/O 완료 통보',
    # claude 수정 (2026-11-13): System R 보류 확인 요청
    'system_r_hold': 'System R 보류',
}

# 이벤트 타입별 히어로+KPI 카드 이메일 색상 테마
EVENT_THEME = {
    'stage_arrival': {
        'hero': ('#2563eb', '#3b82f6'),
        'outer_bg': '#eef4ff', 'outer_border': '#dbe4f7',
        'label_color': '#3b5486',
        'tile_bg': '#f7faff', 'tile_border': '#e2e8f0',
        'note_label_color': '#2563eb',
        'footer_border': '#e2e8f0',
    },
    'rejected': {
        'hero': ('#dc2626', '#ef4444'),
        'outer_bg': '#fdf2f2', 'outer_border': '#f8d3d3',
        'label_color': '#9f5252',
        'tile_bg': '#fef7f7', 'tile_border': '#f1dede',
        'note_label_color': '#dc2626',
        'footer_border': '#f1dede',
    },
    'approved': {
        'hero': ('#16a34a', '#22c55e'),
        'outer_bg': '#f0faf4', 'outer_border': '#cdecd9',
        'label_color': '#3f7a56',
        'tile_bg': '#f6fdf9', 'tile_border': '#dcefe3',
        'note_label_color': '#16a34a',
        'footer_border': '#dcefe3',
    },
    'notify_submitted': {
        'hero': ('#7c3aed', '#8b5cf6'),
        'outer_bg': '#f6f2fe', 'outer_border': '#e1d3fb',
        'label_color': '#6b5490',
        'tile_bg': '#faf8ff', 'tile_border': '#ece3fb',
        'note_label_color': '#7c3aed',
        'footer_border': '#ece3fb',
    },
}
EVENT_THEME['notify_approved'] = EVENT_THEME['notify_submitted']
# P 단계 완료 통보(TE_O/TE_J)도 다른 통보 이벤트와 같은 보라 테마를 쓴다.
EVENT_THEME['notify_p_completed'] = EVENT_THEME['notify_submitted']
# R/J/O 완료 통보(TE_P·TE_Q)도 결재 권한과 무관한 참고 통보라 같은 보라 테마를 쓴다.
EVENT_THEME['notify_rjo_completed'] = EVENT_THEME['notify_submitted']
# 철회 요청/완료: 결재가 멈추거나 문서가 사라지는 알림이라 반려와 같은 주의(레드) 테마
EVENT_THEME['withdraw_requested'] = EVENT_THEME['rejected']
EVENT_THEME['withdraw_completed'] = EVENT_THEME['rejected']
# 철회 거부/취소: 결재가 그대로 이어진다는 정보성 통보라 통보 계열(퍼플) 테마
EVENT_THEME['withdraw_rejected'] = EVENT_THEME['notify_submitted']
EVENT_THEME['withdraw_cancelled'] = EVENT_THEME['notify_submitted']
# 중단 요청/확정: 결재가 멈춘다는 경고라 반려와 같은 레드 테마
EVENT_THEME['pause_requested'] = EVENT_THEME['rejected']
# claude 수정 (2026-11-13): System R 보류 확인 요청 — 결재가 멈춰 있다는 주의 알림이라 레드 테마
EVENT_THEME['system_r_hold'] = EVENT_THEME['rejected']
EVENT_THEME['pause_confirmed'] = EVENT_THEME['rejected']
# 중단 거부: 결재가 그대로 이어진다는 정보성 통보라 통보 계열(퍼플) 테마
EVENT_THEME['pause_rejected'] = EVENT_THEME['notify_submitted']
# 재개: 결재가 정상적으로 다시 시작된다는 점에서 단계 도착과 같은 블루 테마
EVENT_THEME['pause_resumed'] = EVENT_THEME['stage_arrival']
# 의뢰서 삭제: 문서가 사라지는 알림이라 철회 완료와 같은 레드 테마
EVENT_THEME['document_deleted'] = EVENT_THEME['rejected']
# 후결자 제외: 정보성 통보라 통보 계열(퍼플) 테마
EVENT_THEME['post_approver_removed'] = EVENT_THEME['notify_submitted']
# 결재선 제외(PL/SA): 후결자 제외와 같은 정보성 통보라 같은 테마
EVENT_THEME['route_member_removed'] = EVENT_THEME['notify_submitted']
# VOC 등록: 새 요청이 도착했다는 알림이라 결재 도착과 같은 블루 테마
EVENT_THEME['voc_created'] = EVENT_THEME['stage_arrival']
# VOC 답글: 논의가 진행됐다는 정보성 알림이라 통보 계열(퍼플) 테마
EVENT_THEME['voc_comment'] = EVENT_THEME['notify_submitted']


# --------------------------------------------------------------------------- #
# 수신자 해석
# --------------------------------------------------------------------------- #
def _document_line(document):
    """의뢰서의 라인(detail.line). 값이 없으면 빈 문자열."""
    detail = document.get_detail().get('detail', {}) or {}
    if not isinstance(detail, dict):
        return ''
    return str(detail.get('line') or '').strip()


def _filter_by_mail_lines(recipients, document):
    """수신자 중 이 의뢰서의 라인을 메일 수신 대상에서 뺀 사람을 제외한다.

    - '전체 받기'(receive_all_mail)가 켜진 사람은 라인과 무관하게 그대로 통과한다(기본 상태).
    - 대상 역할은 `UserProfile.MAIL_LINE_FILTER_ROLES`(TE_R/P/Q/J/O/E·MASTER)뿐이다.
      PL·NONE 은 이 설정을 쓰지 않으므로 라인과 무관하게 그대로 통과한다.
    - 의뢰서에 라인 값이 없으면(임시저장 등) 필터가 성립하지 않으므로 그대로 통과시킨다.
    - 한 주소를 여러 사용자가 공유할 수 있으므로, **그 주소로 받아야 할 사람이
      한 명이라도 있으면 제외하지 않는다**(수신 누락 방지).
    """
    line = _document_line(document)
    if not line or not recipients:
        return list(recipients)

    filter_roles = UserProfile.MAIL_LINE_FILTER_ROLES
    # 이 라인을 끈 사람 = 필터 대상 역할 + 전체 받기 해제 + mail_lines 에 이 라인이 없는 사용자
    blocked = set(
        UserProfile.objects.filter(role__in=filter_roles, receive_all_mail=False)
        .exclude(mail='')
        .exclude(mail_lines__name=line)
        .values_list('mail', flat=True)
    )
    if not blocked:
        return list(recipients)
    # 같은 주소를 쓰면서 이 라인을 받아야 하는 사람
    # (전체 받기 사용자 · 필터 비대상 역할 · 이 라인을 켠 사람)
    receiving = set(
        UserProfile.objects.exclude(mail='')
        .filter(Q(receive_all_mail=True) | Q(mail_lines__name=line) | ~Q(role__in=filter_roles))
        .values_list('mail', flat=True)
    )
    blocked -= receiving
    return [addr for addr in recipients if (addr or '').strip() not in blocked]


def _apply_redirect(recipients, document=None):
    """수신자 목록을 정리한다 — 라인 수신 설정 필터 → MAIL_REDIRECT_TO 강제 순.

    document 를 넘기면 그 의뢰서의 라인을 끈 사람을 먼저 제외한다(결재·통보·철회 메일 전부).
    VOC 메일은 라인 개념이 없으므로 document 를 넘기지 않아 필터를 타지 않는다.
    """
    if document is not None and recipients:
        filtered = _filter_by_mail_lines(recipients, document)
        if not filtered:
            # 라인 설정으로 수신자가 전부 빠졌다 — MAIL_REDIRECT_TO 가 있어도 보내지 않는다.
            return []
        recipients = filtered
    redirect_to = getattr(settings, 'MAIL_REDIRECT_TO', '') or ''
    redirect_to = redirect_to.strip()
    if redirect_to:
        return [redirect_to]
    # 빈 주소 제거 + 중복 제거(순서 보존)
    cleaned = []
    for addr in recipients:
        addr = (addr or '').strip()
        if addr and addr not in cleaned:
            cleaned.append(addr)
    return cleaned


def _redirect_team_groups(team_groups, document):
    """{팀키: 이메일 리스트} 그룹 전체에 `_apply_redirect` 를 적용하고 빈 그룹은 제거한다.

    반려/철회완료/철회요청·취소처럼 팀별로 분리 발송하는 이벤트들이 공통으로 쓴다
    (라인 수신 설정 필터·MAIL_REDIRECT_TO 강제는 그룹마다 동일하게 적용된다).
    """
    result = {}
    for team_key, mails in team_groups.items():
        redirected = _apply_redirect(mails, document)
        if redirected:
            result[team_key] = redirected
    return result


def _team_emails(agent):
    """해당 단계 역할 권한을 가진 사용자 전원의 이메일 목록."""
    roles = AGENT_ROLES_MAP.get(agent)
    if not roles:
        return []
    return list(
        UserProfile.objects.filter(role__in=roles)
        .exclude(mail='')
        .values_list('mail', flat=True)
    )


def _stage_team_emails(agent):
    """단계 담당 팀 전원의 이메일. 검토자(RV/PV/QV/EV)는 담당자와 같은 팀이므로 환산해서 조회한다."""
    return _team_emails(REVIEWER_TO_MAIN_AGENT.get(agent, agent))


# claude 수정 (2026-12-01): 후결자 분리 — R 후결자(RA, 고정)와 제품 후결자(PA, 작성자 지정) 사용자 조회를 나눈다
def fixed_post_approver_users():
    """R 후결자(RA) User 목록 = 고정 후결자 1명(settings.POST_APPROVER_LOGINID, RFG 팀). 없으면 빈 목록."""
    fixed_lid = (getattr(settings, 'POST_APPROVER_LOGINID', '') or '').strip()
    if not fixed_lid:
        return []
    u = UserProfile.objects.filter(loginid=fixed_lid).first()
    return [u] if u else []


def product_post_approver_users(document):
    """제품 후결자(PA) User 목록 = 작성자가 지정한 후결자(detail.post_approvers, PL).

    loginid 중복과 고정 후결자(R 후결자와 같은 사람)는 뺀다.
    """
    fixed_lid = (getattr(settings, 'POST_APPROVER_LOGINID', '') or '').strip()
    users = []
    seen = {fixed_lid} if fixed_lid else set()
    detail = document.get_detail().get('detail', {}) or {}
    for pa in (detail.get('post_approvers') or []):
        lid = str((pa or {}).get('loginid', '') or '').strip()
        if lid and lid not in seen:
            u = UserProfile.objects.filter(loginid=lid).first()
            if u:
                users.append(u)
                seen.add(lid)
    return users


def post_approver_users(document):
    """후결자 전체 User 목록 = R 후결자(고정 1명) + 제품 후결자(detail.post_approvers). loginid 중복 제거.

    후결자는 역할(role)로 판별되지 않으므로 팀 조회(_team_emails) 대신 이 함수를 쓴다.
    결재 단계 생성(views)과 반려 수신자 산출(mailer)이 같은 규칙을 쓰도록 여기에 둔다.
    각 사용자의 단계 agent 는 `post_approver_agent` 로 정한다.
    """
    return fixed_post_approver_users() + product_post_approver_users(document)


def post_approver_agent(user):
    """후결자 사용자의 단계 agent — 고정 후결자면 'RA'(R 후결자), 그 외는 'PA'(제품 후결자)."""
    fixed_lid = (getattr(settings, 'POST_APPROVER_LOGINID', '') or '').strip()
    return 'RA' if fixed_lid and getattr(user, 'loginid', '') == fixed_lid else 'PA'


def resolve_stage_recipients(document, agent, step=None):
    """단계 도착 시 수신자 이메일 목록을 반환한다."""
    if agent in TEAM_BROADCAST_AGENTS:
        # O/E: 담당 팀 전원
        recipients = _team_emails(agent)
    elif agent == 'PL':
        # PL: 지정 PL 1명
        recipients = []
        if step is not None and step.assignee and step.assignee.mail:
            recipients = [step.assignee.mail]
        elif document.designated_pl and document.designated_pl.mail:
            recipients = [document.designated_pl.mail]
    # claude 수정 (2026-12-28): Q 단계도 P 와 같은 규칙 — 미배정이면 TE_P·TE_Q 모두에게(사용자 결정)
    elif agent in ('P', 'Q'):
        # P/Q: 담당자 지정 시 그 1명, 미지정 시 P팀(TE_P·TE_Q) 권한 보유 전원
        if step is not None and step.assignee and step.assignee.mail:
            recipients = [step.assignee.mail]
        else:
            recipients = _team_emails(agent)
    elif agent in ('R', 'J'):
        # R/J: 담당자 지정 시 그 1명, 미지정(도착 시점) 시 해당 팀(TE_R/TE_J) 권한 보유 전원.
        # J 는 2026-08 병렬 분리 전까지 고정 주소 폴백을 썼다(위 주석 참고).
        if step is not None and step.assignee and step.assignee.mail:
            recipients = [step.assignee.mail]
        else:
            recipients = _team_emails(agent)
    elif agent in ('RV', 'RA', 'PA', 'PV', 'QV', 'EV', 'SA'):
        # RV/PV/QV/EV(검토자)/RA·PA(후결자)/SA(합의자): 항상 지정된 그 1명(호출 시점에 이미 assignee 확정)
        recipients = []
        if step is not None and step.assignee and step.assignee.mail:
            recipients = [step.assignee.mail]
    else:
        # 위에서 PL·R·J·P·Q·O·E·RV·PV·QV·EV·RA·PA·SA 를 모두 다루므로 여기 오는 agent 는 없다.
        # 새 단계가 생겼는데 규칙을 안 넣은 경우 — 엉뚱한 곳으로 보내는 대신 발송하지 않는다.
        recipients = []
    return _apply_redirect(recipients, document)


def _current_round(document):
    """문서의 현재(최종) 결재 회차. 단계가 없으면 None."""
    return ApprovalStep.objects.filter(document=document).aggregate(Max('round'))['round__max']


# 마스터 DB 변경 감지 자동 반려(layer_drift.auto_reject_document)가 반려 단계 의견 맨 앞에 붙이는
# 머리말. 반려 메일 제목·본문 분기와 수신자 판정이 이 머리말로 '자동 반려 문서'를 알아본다.
AUTO_REJECT_COMMENT_PREFIX = '[자동반려]'

# claude 수정 (2026-11-13): 숫자 확인 자동 반려 머리말을 System R 머리말로 교체 — 검증 항목이 늘어나도 쓸 수 있는 일반 문구
# System R(RS) 단계 의견 머리말(system_r.py). 반려는 '[System R 반려] <불일치 항목>', 합의는 '[System R 합의]'.
# '[자동반려]' 로 시작하지 않으므로 변경 감지 자동 반려 판정(_is_auto_rejected·'변경 감지' 배지)과 섞이지 않는다.
SYSTEM_R_REJECT_COMMENT_PREFIX = '[System R 반려]'
SYSTEM_R_APPROVE_COMMENT = '[System R 합의]'
# System R 반려 메일 제목 태그 — '[반려] [System R] <제목>'
SYSTEM_R_SUBJECT_TAG = '[System R]'
# claude 수정 (2026-11-13): System R 보류(AAA5·AAA6 불일치) — RS 대기 중 단계 의견 머리말·확인 요청 메일 이벤트
SYSTEM_R_HOLD_COMMENT_PREFIX = '[System R 보류]'
SYSTEM_R_HOLD_EVENT = 'system_r_hold'


def _is_auto_rejected(document):
    """현재(최종) 회차의 반려 단계가 자동 반려(단계 의견이 AUTO_REJECT_COMMENT_PREFIX 로 시작)인지."""
    max_round = _current_round(document)
    if max_round is None:
        return False
    return ApprovalStep.objects.filter(
        document=document, round=max_round, action='rejected',
        comment__startswith=AUTO_REJECT_COMMENT_PREFIX,
    ).exists()


# claude 수정 (2026-11-13): 숫자 확인 자동 반려 판별 → System R 반려 판별로 교체 — 반려 메일 안내 문구 분기용
def _is_system_r_rejected(document):
    """현재(최종) 회차에서 System R(RS) 단계가 반려됐는지(시스템 판정·MASTER 수동 반려 모두)."""
    max_round = _current_round(document)
    if max_round is None:
        return False
    return ApprovalStep.objects.filter(
        document=document, round=max_round, agent='RS', action='rejected',
    ).exists()


def _current_round_step_emails(document, action=None):
    """현재(최종) 회차의 결재 단계 중 담당자 배정된 것의 이메일(중복 제거). action 지정 시 그 결과로만 한정."""
    max_round = _current_round(document)
    if max_round is None:
        return []
    qs = ApprovalStep.objects.filter(document=document, round=max_round)
    if action is not None:
        qs = qs.filter(action=action)
    emails = list(
        qs.exclude(assignee__isnull=True)
        .exclude(assignee__mail='')
        .values_list('assignee__mail', flat=True)
        .distinct()
    )
    # claude 수정 (2026-11-12): 대신 처리한 처리자(MASTER·같은 팀원)도 담당자와 함께 받는다(담당자+처리자 둘 다)
    for mail in (qs.exclude(acted_by__isnull=True).exclude(acted_by__mail='')
                 .values_list('acted_by__mail', flat=True).distinct()):
        if mail not in emails:
            emails.append(mail)
    return emails


def _actor_mail(step):
    """단계를 실제로 처리한 사람의 메일 — 처리자(acted_by)가 있으면 처리자, 없으면 담당자(예전 데이터·자동 반려)."""
    person = step.acted_by or step.assignee
    return person.mail if person and person.mail else ''


def _remaining_stage_team_groups(document, max_round):
    """반려 시점에 아직 합의를 마치지 않은 결재선 단계들의 담당 팀 이메일을, 팀별로 묶어 돌려준다.

    '이후 단계'를 정적인 순서표로 정의하지 않고 문서의 실제 상태로 판정한다.
    결재선(라우팅) 전체에서 이미 approved 된 단계를 빼면, 남는 것이
    (pending / 반려된 본인 / 아직 생성되지 않은) 미완료 단계다. 이렇게 하면
    병렬 단계(P·O·E·RA)가 서로 다른 속도로 진행돼도 누락 없이 잡히고,
    이미 일을 마친 팀에는 불필요한 팀 전체 메일이 나가지 않는다.

    RA·PA(후결자)·SA(합의자)는 팀이 아니라 지정된 개인이라 여기 포함하지 않는다
    (`_remaining_stage_individual_emails` 가 따로 다룬다). 반환값은
    {팀 대표 agent('R'/'P'/'J'/'O'/'E'): [이메일, ...]} — 검토자(RV/PV/QV/EV)는 담당자 팀으로,
    Q 는 같은 팀인 P 로
    환산돼 같은 그룹에 합쳐진다. 서로 다른 팀을 한 메일에 묶지 않기 위해, 호출부가 이
    그룹별로 각각 별도 메일을 보낸다.
    """
    route = route_agents_for(document)
    steps = ApprovalStep.objects.filter(document=document, round=max_round)
    approved_agents = set(steps.filter(action='approved').values_list('agent', flat=True))
    existing_agents = set(steps.values_list('agent', flat=True))

    groups = {}
    for agent in route:
        if agent in ('RA', 'PA', 'SA'):
            continue
        if agent in approved_agents:
            # 이미 끝난 단계는 팀 전체 발송 대상이 아니다(합의자 본인은 기합의자 규칙으로 포함).
            continue
        if agent in REVIEWER_AGENTS and agent not in existing_agents:
            # 검토자를 지정하지 않았으면 그 단계는 애초에 결재선에 없다.
            continue
        if agent == 'E' and not document.has_ppid_plel():
            # E 는 plel 인 의뢰서에만 생성된다.
            continue
        team_key = mail_team_key(agent)
        group = groups.setdefault(team_key, [])
        for mail in _stage_team_emails(agent):
            if mail not in group:
                group.append(mail)
    return {k: v for k, v in groups.items() if v}


def _remaining_stage_individual_emails(document, max_round):
    """반려 시점에 아직 합의를 마치지 않은 결재선 단계 중 RA·PA(후결자)·SA(합의자) 개인 수신자.

    이들은 팀이 아니라 지정된 개인이라 `_remaining_stage_team_groups` 의 팀별 분리 대상이
    아니고, "개인 수신자" 메일(작성자·기합의자 등)에 함께 포함된다.
    """
    route = route_agents_for(document)
    steps = ApprovalStep.objects.filter(document=document, round=max_round)
    approved_agents = set(steps.filter(action='approved').values_list('agent', flat=True))

    # claude 수정 (2026-12-01): 후결자 분리 — R 후결자·제품 후결자를 각자 합의 여부로 따로 판정한다
    emails = []
    if 'RA' in route and 'RA' not in approved_agents:
        emails.extend(u.mail for u in fixed_post_approver_users() if u.mail)
    if 'PA' in route and 'PA' not in approved_agents:
        emails.extend(u.mail for u in product_post_approver_users(document) if u.mail)
    if 'SA' in route and 'SA' not in approved_agents:
        # 합의자는 팀이 아니라 지정된 개인이라, 실제 생성된 단계의 담당자만 대상이다
        # (지정하지 않았으면 단계가 없어 아무에게도 보내지 않는다).
        emails.extend(
            m for m in steps.filter(agent='SA')
            .exclude(assignee__isnull=True).exclude(assignee__mail='')
            .values_list('assignee__mail', flat=True) if m
        )
    return emails


def resolve_reject_recipients(document):
    """반려 시 수신자를 (개인 수신자, {팀키: 팀 수신자}) 로 나눠 반환한다.

    개인 수신자 = 요청서 작성자 + 문서 공유 그룹(shared_group) 멤버 + 현재 회차에서 이미 합의했던
    전원(중복 제거) + 아래 추가분.
    - 공유 그룹 멤버: 의뢰자 대신 수정·재상신할 수 있으므로 반려 사실을 함께 받는다(2026-10).
    - PL 단계 반려: 아직 합의/반려하지 않은 나머지 지정 PL(pending). PL 은 결재선
      팀 브로드캐스트 대상이 아니라 지정된 당사자들만 챙긴다.
    - 그 외 단계 반려: 아직 합의를 마치지 않은 결재선의 RA(후결자)·SA(합의자) 개인 수신자
      (`_remaining_stage_individual_emails`).

    팀 수신자 = 그 외 단계 반려 시, 아직 합의를 마치지 않은 결재선 단계의 담당 팀들
    (`_remaining_stage_team_groups`) — 서로 다른 팀(TE_R/P팀(TE_P+TE_Q)/TE_J/TE_O/TE_E)을 한 메일에
    묶지 않기 위해 팀별로 그룹을 나눠 돌려주고, 호출부(`enqueue_rejected`)가 그룹마다
    별도 메일을 보낸다. 반려한 본인은 두 쪽 모두에서 제외한다(작성자·기합의자로 이미
    포함된 주소는 그대로 유지).
    """
    max_round = _current_round(document)
    individual_emails = []
    if document.requester_email:
        individual_emails.append(document.requester_email)
    # claude 수정 (2026-10-27): 반려 문서를 대신 수정·재상신할 수 있는 공유 그룹 멤버에게도 반려를 알린다
    if document.shared_group_id:
        for mail in document.shared_group.members.exclude(mail='').values_list('mail', flat=True):
            if mail not in individual_emails:
                individual_emails.append(mail)
    for mail in _current_round_step_emails(document, action='approved'):
        if mail not in individual_emails:
            individual_emails.append(mail)

    team_groups = {}
    if max_round is not None:
        rejected_steps = list(
            ApprovalStep.objects.filter(document=document, round=max_round, action='rejected')
            .select_related('assignee', 'acted_by')
        )
        rejected_agents = {s.agent for s in rejected_steps}

        # 자동 반려는 반려 단계 담당자가 직접 반려한 게 아니므로 '반려자 본인 제외' 규칙을 적용하지
        # 않고, 그 담당자에게도 반려 사실을 알린다(개인 수신자에 포함).
        is_auto = _is_auto_rejected(document)
        if is_auto:
            for s in rejected_steps:
                if s.assignee and s.assignee.mail and s.assignee.mail not in individual_emails:
                    individual_emails.append(s.assignee.mail)

        if 'PL' in rejected_agents:
            pending_pl_qs = ApprovalStep.objects.filter(
                document=document, round=max_round, agent='PL', action='pending',
            ).exclude(assignee__isnull=True).exclude(assignee__mail='')
            for mail in pending_pl_qs.values_list('assignee__mail', flat=True).distinct():
                if mail not in individual_emails:
                    individual_emails.append(mail)
        elif rejected_agents:
            # claude 수정 (2026-11-12): '반려한 본인 제외'는 실제 반려 처리자 기준(대신 반려한 MASTER·팀원)
            rejecter_mails = set() if is_auto else {
                _actor_mail(s) for s in rejected_steps if _actor_mail(s)
            }
            for mail in _remaining_stage_individual_emails(document, max_round):
                if mail and mail not in rejecter_mails and mail not in individual_emails:
                    individual_emails.append(mail)
            for team_key, mails in _remaining_stage_team_groups(document, max_round).items():
                # 반려자 본인과, 이미 개인 수신자 메일에 포함된 사람(기합의자 등)은
                # 팀 메일에서 제외한다 — 같은 사람이 두 통을 받지 않도록 한다.
                filtered = [m for m in mails if m not in rejecter_mails and m not in individual_emails]
                if filtered:
                    team_groups[team_key] = filtered

    return _apply_redirect(individual_emails, document), _redirect_team_groups(team_groups, document)


# claude 수정 (2026-11-10): 상신 통보·결재 완료 통보·승인 완료 메일을 작성자·공유 그룹 멤버도 받도록 수신자 산출 함수 신설
def _requester_and_shared_group_emails(document):
    """작성자 + 문서 공유 그룹(shared_group) 멤버의 이메일(중복 제거, 순서 보존).

    반려 메일(`resolve_reject_recipients`)과 같은 기준이다 — 공유 그룹 멤버는 작성자 대신
    수정·재상신할 수 있으므로 작성자와 함께 상신·완료 사실을 받는다(2026-11).
    """
    emails = []
    if document.requester_email:
        emails.append(document.requester_email)
    if document.shared_group_id:
        for mail in document.shared_group.members.exclude(mail='').values_list('mail', flat=True):
            if mail not in emails:
                emails.append(mail)
    return emails


def _merge_unique(recipients, extra):
    """recipients 뒤에 extra 중 아직 없는 주소만 덧붙인다(순서 보존)."""
    merged = list(recipients)
    for mail in extra:
        if mail not in merged:
            merged.append(mail)
    return merged


# claude 수정 (2026-11-10): 승인 완료 메일에 작성자·공유 그룹 멤버 추가(결재 참여자와 겹치면 1번만)
def resolve_approved_recipients(document):
    """승인 완료 시 수신자: 현재 회차 결재 경로에 참여했던 전원 + 작성자 + 공유 그룹 멤버(중복 제거)."""
    emails = _merge_unique(
        _current_round_step_emails(document), _requester_and_shared_group_emails(document),
    )
    return _apply_redirect(emails, document)


def resolve_notifier_recipients(document):
    """통보처 수신자: detail.notifiers 의 loginid 로 이메일 주소를 만든다.

    통보자는 결재 권한이 없고, 상신·결재완료 시점에만 메일 통보를 받는다.
    주소록 관리(AddressBook)에 등록된 loginid는 사이트 로그인 이력(로컬 User
    테이블 존재)과 무관해야 하므로(2026-08), 여기서도 로컬 User 테이블을
    조회하지 않고 {loginid}@ADDRESS_BOOK_MAIL_DOMAIN 규칙으로 생성한다 —
    주소록 관리 화면·상신 모달에 표시되는 이메일과 동일한 값이다.
    라인별 메일 수신 설정 필터(_filter_by_mail_lines, 아래 _apply_redirect 에서 적용)는
    이 주소가 실제 UserProfile.mail 과 일치하는 경우에만(=로컬 계정이 있는 사람만)
    걸러진다 — 로컬 계정이 없는 통보처는 라인 설정 대상이 아니므로 그대로 통과한다.
    """
    detail = document.get_detail().get('detail', {})
    notifiers = detail.get('notifiers', []) if isinstance(detail, dict) else []
    loginids = {
        n.get('loginid') for n in notifiers
        if isinstance(n, dict) and n.get('loginid')
    }
    if not loginids:
        return _apply_redirect([], document)
    emails = [f'{lid}@{ADDRESS_BOOK_MAIL_DOMAIN}' for lid in sorted(loginids)]
    return _apply_redirect(emails, document)


def resolve_submit_subscriber_recipients(document):
    """'상신 받기'를 켠 TE_P·TE_Q 사용자 전원의 이메일(2026-08 신설).

    상신·재상신 시 통보처(notify_submitted)와 같은 메일을 추가로 받고 싶은 TE_P·TE_Q 사용자가
    권한 관리 '이메일 설정'의 '상신 받기' 토글로 켠다. '전체 받기'/'상신 받기' 두 설정은
    서로 독립적으로 관리되지만(하나를 꺼도 다른 하나는 그대로), 라인 수신 설정(mail_lines)
    필터 자체는 모든 의뢰서 메일에 예외 없이 적용되어야 하므로(2026-09 결정) 다른 결재
    알림과 동일하게 document 를 넘겨 `_apply_redirect`가 라인 필터를 걸도록 한다.
    """
    emails = list(
        UserProfile.objects.filter(role__in=UserProfile.P_TEAM_ROLES, receive_submit_mail=True)
        .exclude(mail='')
        .values_list('mail', flat=True)
    )
    return _apply_redirect(emails, document)


def resolve_withdraw_target_recipients(document, step_ids):
    """철회 요청/취소 확인 대상 단계의 수신자를 (개인 수신자, {팀키: 팀 수신자}) 로 나눠 반환한다.

    단계마다 "담당자가 배정돼 있으면 그 1명(개인 수신자), 미배정이면 그 단계 담당 팀 전원
    (팀 수신자)"이다 — 확인 인가(`views._can_confirm_pause`, 중단 확인과 동일 규칙)와 같은
    기준이라, 실제로 '철회 확인'을 누를 수 있는 사람에게만 메일이 간다. 확인 대상 단계가
    여럿이고 서로 다른 팀에 걸쳐 있으면(예: 병렬 J·O 단계 동시 확인 대상) 한 메일에 묶지
    않고 팀별로 그룹을 나눠 돌려준다.

    ⚠️ 통보처는 여기에 포함하지 않는다(2026-08 결정) — 통보처는 확인 주체가 아니므로
    철회 '완료' 시점에만 통보받는다.
    """
    individual_emails = []
    team_groups = {}
    steps = (
        ApprovalStep.objects.filter(document=document, id__in=list(step_ids or []))
        .select_related('assignee', 'acted_by')
    )
    for step in steps:
        # claude 수정 (2026-11-12): 그 단계를 대신 처리했던 처리자도 함께 받는다(담당자+처리자 둘 다)
        if step.acted_by and step.acted_by.mail and step.acted_by.mail not in individual_emails:
            individual_emails.append(step.acted_by.mail)
        if step.assignee and step.assignee.mail:
            if step.assignee.mail not in individual_emails:
                individual_emails.append(step.assignee.mail)
        else:
            team_key = mail_team_key(step.agent)
            group = team_groups.setdefault(team_key, [])
            for mail in _stage_team_emails(step.agent):
                if mail not in group:
                    group.append(mail)

    return _apply_redirect(individual_emails, document), _redirect_team_groups(team_groups, document)


def _pause_zone_step_ids(document, step_ids):
    """중단 요청/재개 메일 수신 범위 = step_ids(보통 pending 확인 대상)가 속한 **구역 전체**의
    현재 회차 step id(합의 완료 포함).

    확인 대상(누가 중단을 승인/거부하는가, `PauseRequest.target_step_ids`)은 그대로 pending만
    쓰고, 메일 수신자만 같은 구역의 이미 합의한 사람까지 넓힌다(`RequestDocument.pause_zones`,
    `docs/APPROVAL.md` Case M — 합의를 마쳤어도 중단 사실은 알아야 한다). 그 뒤
    `resolve_withdraw_target_recipients`에 넘기면 "지정자 있으면 그 사람만, 없으면 팀 전체"
    규칙이 넓어진 대상에도 그대로 적용된다.
    """
    steps = list(ApprovalStep.objects.filter(id__in=list(step_ids or [])))
    if not steps:
        return list(step_ids or [])
    round_ = steps[0].round
    zone_agents = set()
    for step in steps:
        zone = document.pause_zone_for_agent(step.agent)
        zone_agents.update(zone if zone else (step.agent,))
    return list(
        ApprovalStep.objects.filter(document=document, round=round_, agent__in=zone_agents)
        .values_list('id', flat=True)
    )


def _designated_pl_emails(document):
    """상신 시 지정된 PL 전원의 이메일 = 최종 회차 PL 단계 담당자들.

    PL 단계가 아직 없는(임시저장 등) 문서는 대표 지정 PL(designated_pl)로 보조 판정한다.
    """
    max_round = _current_round(document)
    if max_round is not None:
        emails = list(
            ApprovalStep.objects.filter(document=document, agent='PL', round=max_round)
            .exclude(assignee__isnull=True).exclude(assignee__mail='')
            .values_list('assignee__mail', flat=True).distinct()
        )
        if emails:
            return emails
    if document.designated_pl and document.designated_pl.mail:
        return [document.designated_pl.mail]
    return []


def _reached_stage_team_groups(document):
    """**실제로 결재가 진행된** 단계의 담당 팀 이메일을, 팀별로 묶어 돌려준다.

    "진행됐다"의 기준은 단계(ApprovalStep)가 생성됐는지다 — R 단계까지만 열린 문서라면
    TE_R 만 대상이 되고, 아직 열리지 않은 P·Q·J·O·E 팀에는 철회 완료 메일이 가지 않는다.
    회차는 구분하지 않는다(반려 후 재상신된 문서에서 이전 회차에 결재했던 팀도 대상).

    검토자(RV/PV/QV/EV)는 담당자와 같은 팀이므로 `_stage_team_emails` 가 환산해 같은 그룹에
    합친다. PL·RA·PA(후결자)·SA(합의자)는 팀 브로드캐스트 대상이 아니라 여기 포함하지 않는다
    (`_reached_stage_individual_emails`/`_designated_pl_emails` 가 따로 다룬다). 서로 다른
    팀을 한 메일에 묶지 않기 위해, 호출부가 이 그룹별로 각각 별도 메일을 보낸다.
    """
    groups = {}
    steps = ApprovalStep.objects.filter(document=document).select_related('assignee')
    for step in steps:
        # claude 수정 (2026-12-01): 후결자 분리 — 제품 후결자(PA)도 개인 지정이라 팀 메일 대상이 아니다
        if step.agent in ('PL', 'RA', 'PA', 'SA'):
            continue
        team_key = mail_team_key(step.agent)
        group = groups.setdefault(team_key, [])
        for mail in _stage_team_emails(step.agent):
            if mail not in group:
                group.append(mail)
    return {k: v for k, v in groups.items() if v}


def _reached_stage_individual_emails(document):
    """**실제로 결재가 진행된** 단계 중 RA·PA(후결자)·SA(합의자) 개인 담당자 이메일.

    이들은 역할(팀)이 아니라 지정된 개인이므로 그 담당자 본인만 "개인 수신자" 묶음에 넣는다.
    """
    # claude 수정 (2026-12-01): 후결자 분리 — 제품 후결자(PA)도 R 후결자(RA)와 같이 개인 수신자로 넣는다
    emails = []
    steps = ApprovalStep.objects.filter(document=document).select_related('assignee', 'acted_by')
    for step in steps:
        if step.agent in ('RA', 'PA', 'SA') and step.assignee and step.assignee.mail:
            emails.append(step.assignee.mail)
        # claude 수정 (2026-11-12): RA·SA 를 대신 처리한 처리자도 함께 받는다(담당자+처리자 둘 다)
        if step.agent in ('RA', 'PA', 'SA') and step.acted_by and step.acted_by.mail and step.acted_by.mail not in emails:
            emails.append(step.acted_by.mail)
    return emails


def resolve_withdraw_completed_recipients(document):
    """철회 완료(문서 삭제) 통보 수신자를 (개인 수신자, {팀키: 팀 수신자}) 로 나눠 반환한다.

    개인 수신자 = ① 상신 시 지정된 PL 전원  ② 통보처 전원  ③ RA/SA 개인 담당자
    ④ 의뢰서 작성자 본인. 팀 수신자 = 실제로 결재가 진행된 단계의 담당 팀들
    (`_reached_stage_team_groups`) — 서로 다른 팀을 한 메일에 묶지 않기 위해 팀별로 그룹을
    나눠 돌려주고, 호출부(`enqueue_withdraw_completed`)가 그룹마다 별도 메일을 보낸다.
    중복·빈 주소는 `_apply_redirect` 가 정리한다.

    ⚠️ 팀 수신자는 "TE_R·TE_P·TE_Q·TE_J·TE_O·TE_E 전원"이 아니다(2026-08 결정) —
    R 단계까지만 진행된 의뢰서는 TE_R 팀에게만 통보된다(`_reached_stage_team_groups`).
    """
    individual_emails = []
    individual_emails.extend(_designated_pl_emails(document))
    individual_emails.extend(resolve_notifier_recipients(document))
    individual_emails.extend(_reached_stage_individual_emails(document))
    if document.requester_email:
        individual_emails.append(document.requester_email)

    team_groups = _reached_stage_team_groups(document)
    return _apply_redirect(individual_emails, document), _redirect_team_groups(team_groups, document)


def resolve_withdraw_rejected_recipients(document, withdraw_request):
    """철회 거부 수신자: 철회를 요청한 사람(+ 의뢰서 작성자).

    요청자와 작성자가 다를 수 있어(지정 PL·공유 그룹 멤버가 철회를 요청한 경우) 둘 다 넣는다.
    """
    emails = []
    if withdraw_request.requester_id and withdraw_request.requester.mail:
        emails.append(withdraw_request.requester.mail)
    if document.requester_email:
        emails.append(document.requester_email)
    return _apply_redirect(emails, document)


def resolve_pause_rejected_recipients(document, pause_request):
    """중단 거부 수신자: 중단을 요청한 사람(+ 의뢰서 작성자). withdraw_rejected 와 동일 패턴."""
    emails = []
    if pause_request.requester_id and pause_request.requester.mail:
        emails.append(pause_request.requester.mail)
    if document.requester_email:
        emails.append(document.requester_email)
    return _apply_redirect(emails, document)


def resolve_pause_confirmed_recipients(document):
    """중단 확정(전원 확인 완료) 수신자를 (개인 수신자, {팀키: 팀 수신자}) 로 나눠 반환한다.

    개인 수신자 = 작성자 + 지금까지 결재가 진행된 단계 중 RA(후결자)·SA(합의자) 개인 담당자.
    팀 수신자 = 실제로 결재가 진행된 단계의 담당 팀들(`_reached_stage_team_groups`) — 철회
    완료(withdraw_completed)와 같은 "실제로 진행된 단계" 판정 기준을 그대로 재사용한다.
    """
    individual_emails = []
    if document.requester_email:
        individual_emails.append(document.requester_email)
    individual_emails.extend(_reached_stage_individual_emails(document))

    team_groups = _reached_stage_team_groups(document)
    return _apply_redirect(individual_emails, document), _redirect_team_groups(team_groups, document)


# --------------------------------------------------------------------------- #
# 메일 본문 생성
# --------------------------------------------------------------------------- #
def _detail_link(document, use_history=False):
    """메일 본문에 포함할 의뢰 상세 딥링크.

    ?id= 쿼리로 결재현황/이력조회 페이지가 해당 문서 상세 모달을 자동으로 연다.
    완료(approved) 문서는 결재현황 목록에서 빠지므로 이력조회로 보낸다.
    """
    base = (getattr(settings, 'FRONTEND_URL', '') or '').rstrip('/')
    path = 'history' if use_history else 'approval'
    return f"{base}/{path}?id={document.id}"


def _voc_link(voc_id):
    """메일 본문에 포함할 VOC 상세 페이지 주소."""
    base = (getattr(settings, 'FRONTEND_URL', '') or '').rstrip('/')
    return f"{base}/voc?id={voc_id}"


# 완료 이후 결재현황 목록에서 빠지는 이벤트 — 이력조회로 딥링크
_HISTORY_LINK_EVENTS = ('approved', 'notify_approved')

# 딥링크 버튼을 싣지 않는 이벤트 — 발송 시점에 의뢰서가 이미 삭제돼 링크가 죽는다.
_NO_LINK_EVENTS = ('withdraw_completed', 'document_deleted')


def _kpi_grid(tiles, tile_bg, tile_border):
    """(label, value) 튜플 4개를 히어로+KPI 카드 이메일의 2x2 타일 그리드 HTML로 렌더링한다.

    label/value 는 사용자 입력을 포함할 수 있으므로(의뢰자 이름 등) 여기서 escape 한다.
    """
    cells = []
    for i, (label, value) in enumerate(tiles):
        pad = 'padding:0 6px 12px 0;' if i % 2 == 0 else 'padding:0 0 12px 6px;'
        cells.append(
            f'<td width="50%" style="{pad}">'
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
            f'style="background:{tile_bg};border:1px solid {tile_border};border-radius:10px;">'
            '<tr><td style="padding:13px 15px;">'
            f'<div style="font-size:10.5px;font-weight:700;letter-spacing:.04em;color:#64748b;'
            f'text-transform:uppercase;">{escape(label)}</div>'
            f'<div style="margin-top:5px;font-size:15px;font-weight:700;color:#0f172a;">'
            f'{escape(str(value))}</div>'
            '</td></tr></table></td>'
        )
    rows = ''.join(f'<tr>{cells[i]}{cells[i + 1]}</tr>' for i in range(0, len(cells), 2))
    return f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0">{rows}</table>'


def _route_rows(document):
    """메일 '결재 경로' 카드에 실을 (단계명, 담당자, 상태키, 코멘트) 목록.

    현재(최종) 회차만 담는다 — 재상신 문서라도 이전 회차 이력은 싣지 않는다.
    라우팅(ROUTE_AGENTS_*)에 있으나 아직 step 이 생성되지 않은 단계는 '대기' 행으로
    채워, 앞으로 남은 결재가 몇 단계인지 보이게 한다. Only MAP 이거나 plel 이 아닌
    의뢰서에서 아예 거치지 않는 단계는 행 자체를 만들지 않는다.
    """
    max_round = _current_round(document)
    if max_round is None:
        return []

    route = set(route_agents_for(document))
    route.add('PL')  # PL 은 수신자 규칙에서만 예외이고 경로 표시에는 항상 포함된다
    if not document.has_ppid_plel():
        route -= {'E', 'EV'}
    if document.is_r_skipped(max_round):
        route -= set(R_ZONE_AGENTS)

    steps = list(
        ApprovalStep.objects.filter(document=document, round=max_round)
        .select_related('assignee')
        .order_by('id')
    )
    steps_by_agent = {}
    for s in steps:
        steps_by_agent.setdefault(s.agent, []).append(s)

    rows = []
    for agent in _route_display_order(document):
        label = AGENT_LABEL.get(agent, agent)
        # 검토자(RV/PV/QV/EV)는 지정됐을 때만 생기는 선택 단계라, 경로 밖이어도 '해당없음' 행을
        # 만들지 않는다(지정하지 않은 것과 거치지 않는 것을 구분할 수 없다).
        if agent not in route:
            if agent not in REVIEWER_AGENTS:
                rows.append((label, '', 'na', ''))
            continue
        agent_steps = steps_by_agent.get(agent)
        # claude 수정 (2026-11-13): R 은 있는데 RS 가 없는 회차(System R 도입 전에 R 이 생성된 문서)는 '해당없음'
        if agent == 'RS' and not agent_steps and 'R' in steps_by_agent:
            rows.append((label, '', 'na', ''))
            continue
        if not agent_steps:
            # SA(합의자)는 PL 과 동시에 만들어지므로, 단계가 없다 = 아무도 지정하지 않았다
            # → '예정'이 아니라 '해당없음'이다(웹 결재현황 그리드와 같은 표기).
            if agent == 'SA':
                rows.append((label, '', 'na', ''))
                continue
            # claude 수정 (2026-12-01): 제품 후결자(PA)는 지정했을 때만 생기므로, 지정한 사람이 없으면 '해당없음'
            if agent == 'PA' and not product_post_approver_users(document):
                rows.append((label, '', 'na', ''))
                continue
            # 아직 도달하지 않은 단계(검토자는 지정됐을 때만 생기므로 예정 표시 대상이 아니다)
            if agent not in REVIEWER_AGENTS:
                rows.append((label, '', 'waiting', ''))
            continue
        for s in agent_steps:
            if s.action == 'approved':
                status = 'approved'
            elif s.action == 'rejected':
                status = 'rejected'
            elif s.action == 'skip':
                status = 'skipped'
            elif s.assignee_id:
                status = 'reviewing'
            else:
                status = 'waiting'
            # claude 수정 (2026-11-12): 처리한 단계는 실제 처리자 이름(대신 처리한 MASTER·팀원)을 보여 준다
            # claude 수정 (2026-12-01): 후결자 분리 — RA/PA 가 agent 로 나뉘어 행 라벨은 AGENT_LABEL 그대로 쓴다
            rows.append((label, s.acted_by_name or s.assignee_name or '', status, s.comment or ''))
    return rows


def _render_route_card(document, theme):
    """현재 회차 결재 경로 카드 HTML. 경로가 없으면 빈 문자열(카드 자체를 넣지 않음).

    단계명/담당자/코멘트는 사용자 입력을 포함할 수 있으므로 전부 escape 하고,
    코멘트 줄바꿈은 white-space:pre-wrap 으로 살린다. Outlook 호환을 위해
    flex/grid 없이 table 로만 조판한다.
    """
    rows = _route_rows(document)
    if not rows:
        return ''

    tr_html = []
    last = len(rows) - 1
    for i, (label, assignee, status, comment) in enumerate(rows):
        border = '' if i == last else 'border-bottom:1px solid #eef1f6;'
        status_label, status_color, status_bg = ROUTE_STATUS_STYLE[status]

        if assignee:
            name_html = f'<span style="color:#0f172a;font-weight:500;">{escape(assignee)}</span>'
        else:
            name_html = (
                f'<span style="color:#94a3b8;">{escape(ROUTE_UNASSIGNED_LABEL)}</span>'
            )

        comment = (comment or '').strip()
        if comment:
            if len(comment) > ROUTE_COMMENT_MAX_LEN:
                comment = comment[:ROUTE_COMMENT_MAX_LEN] + '…'
            name_html += (
                '<div style="margin-top:5px;font-size:12.5px;line-height:1.6;color:#475569;'
                'font-style:italic;border-left:2px solid #dfe4ec;padding-left:9px;'
                f'white-space:pre-wrap;">{escape(comment)}</div>'
            )

        tr_html.append(
            f'<tr>'
            f'<td width="78" style="padding:7px 12px 7px 0;{border}vertical-align:top;'
            f'font-size:12px;font-weight:700;color:#334155;white-space:nowrap;">{escape(label)}</td>'
            f'<td style="padding:7px 0;{border}vertical-align:top;font-size:13px;">{name_html}</td>'
            f'<td align="right" style="padding:7px 0 7px 10px;{border}vertical-align:top;white-space:nowrap;">'
            f'<span style="display:inline-block;font-size:11px;font-weight:700;border-radius:10px;'
            f'padding:2px 9px;color:{status_color};background:{status_bg};white-space:nowrap;">'
            f'{status_label}</span></td>'
            f'</tr>'
        )

    round_label = f' · {_current_round(document)}회차'
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;">'
        f'<tr><td style="background:#ffffff;border:1px solid {theme["outer_border"]};'
        'border-radius:10px;padding:14px 16px;">'
        '<div style="font-size:10.5px;font-weight:700;letter-spacing:.04em;'
        f'color:{theme["note_label_color"]};text-transform:uppercase;">결재 경로{round_label}</div>'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:9px;">'
        f'{"".join(tr_html)}'
        '</table></td></tr></table>'
    )


def _render_hero_kpi_email(event_type, headline, document, kpi_tiles, note_value, link, link_text):
    """히어로 헤더 + KPI 카드형 트랜잭셔널 이메일 본문(HTML)을 렌더링한다.

    document.title / note_value 는 사용자 입력이므로 escape 하고, 특이사항의 줄바꿈은
    white-space:pre-wrap 으로 그대로 살린다(별도 개행 변환 불필요). 색상은 event_type 별
    EVENT_THEME 를 사용하고, 매핑에 없는 타입은 stage_arrival(블루) 테마로 대체한다.
    """
    theme = EVENT_THEME.get(event_type, EVENT_THEME['stage_arrival'])
    hero_from, hero_to = theme['hero']
    title_html = escape(document.title)
    kpi_html = _kpi_grid(kpi_tiles, theme['tile_bg'], theme['tile_border'])
    route_html = _render_route_card(document, theme)
    note_html = escape(note_value) if note_value else '-'
    headline_html = escape(headline)
    # link 가 없으면 버튼 블록을 통째로 비운다 — 철회 완료 메일은 문서가 이미 삭제돼
    # 딥링크가 죽은 링크가 되므로 버튼을 싣지 않는다.
    button_html = f'''  <tr>
    <td style="padding:22px 32px 6px;">
      <table role="presentation" cellpadding="0" cellspacing="0">
        <tr><td bgcolor="{hero_from}" style="border-radius:8px;">
          <a href="{link}" style="display:inline-block;padding:12px 22px;font-size:13.5px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;">{link_text} →</a>
        </td></tr>
      </table>
    </td>
  </tr>
''' if link else ''

    return f'''<!--[if mso]>
<table role="presentation" align="center" width="600" cellpadding="0" cellspacing="0"><tr><td>
<![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
       style="width:100%;max-width:600px;margin:0 auto;background:{theme['outer_bg']};border-radius:14px;overflow:hidden;border:1px solid {theme['outer_border']};">
  <tr>
    <td bgcolor="{hero_from}" style="background:linear-gradient(135deg,{hero_from} 0%,{hero_to} 100%);padding:30px 32px 26px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="font-size:12px;font-weight:700;letter-spacing:.06em;color:rgba(255,255,255,.75);text-transform:uppercase;">제품 소개 지도 의뢰 시스템</td></tr>
        <tr><td style="padding-top:12px;font-size:19px;line-height:1.45;font-weight:700;color:#ffffff;">{headline_html}</td></tr>
      </table>
    </td>
  </tr>
  <tr>
    <td style="padding:28px 32px 4px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid {theme['outer_border']};border-radius:12px;margin-bottom:20px;">
        <tr><td style="padding:18px 18px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:16px;">
            <tr><td>
              <div style="font-size:10.5px;font-weight:700;letter-spacing:.04em;color:{theme['label_color']};text-transform:uppercase;">의뢰서 제목</div>
              <div style="margin-top:6px;font-size:17px;font-weight:700;color:#0f172a;line-height:1.5;">{title_html}</div>
            </td></tr>
          </table>
          {kpi_html}
        </td></tr>
      </table>
      {route_html}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;">
        <tr><td style="background:#ffffff;border:1px solid {theme['outer_border']};border-radius:10px;padding:14px 16px;">
          <div style="font-size:10.5px;font-weight:700;letter-spacing:.04em;color:{theme['note_label_color']};text-transform:uppercase;">특이사항</div>
          <div style="margin-top:5px;font-size:14px;font-weight:500;color:#0f172a;line-height:1.6;white-space:pre-wrap;">{note_html}</div>
        </td></tr>
      </table>
    </td>
  </tr>
{button_html}  <tr>
    <td style="padding:24px 32px 30px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:1px solid {theme['footer_border']};font-size:0;line-height:0;">&nbsp;</td></tr></table>
      <p style="margin:16px 0 0;font-size:11.5px;line-height:1.7;color:#94a3b8;">본 메일은 제품 소개 지도 의뢰 시스템에서 자동 발송되었습니다. 이 메일에는 회신하지 마세요.</p>
    </td>
  </tr>
</table>
<!--[if mso]>
</td></tr></table>
<![endif]-->'''


# claude 수정 (2026-12-01): 후결자 분리 — '[후결 요청]' 제목은 agent='RA'(R 후결자)로 판정해 is_fixed_post_approver 인자를 없앰
def _build_message(event_type, document, agent=None, recipient_name=None, note_override=None):
    """이벤트 유형별 제목/본문(HTML)을 생성한다.

    recipient_name 이 주어지면(개인 지정 메일) 제목 맨 앞에 "[{이름}님] "을 붙인다.
    note_override: '특이사항' 칸을 의뢰서 참고자료 대신 이 값으로 채운다(철회 사유 등).
    agent='RA'(R 후결자 = 고정 후결자)일 때만 "[후결 요청]" 고정 제목을 쓰고, 제품 후결자(PA)는
    다른 단계와 동일한 제목 규칙을 따른다(본문 헤드라인은 둘 다 '후결 요청').
    본문은 히어로 헤더 + KPI 카드형 템플릿(_render_hero_kpi_email)을 공통으로 사용하며,
    히어로/버튼/카드 테두리 색상은 event_type 별 EVENT_THEME 를 따른다.
    """
    use_history = event_type in _HISTORY_LINK_EVENTS
    link = '' if event_type in _NO_LINK_EVENTS else _detail_link(document, use_history)
    link_text = '이력조회에서 확인하기' if use_history else '결재 현황에서 확인하기'
    name_prefix = f'[{recipient_name}님] ' if recipient_name else ''

    if event_type == 'stage_arrival':
        label = AGENT_LABEL.get(agent, agent)
        if agent == 'RA':
            subject = f'[후결 요청] {document.title}'
        else:
            subject = f'{name_prefix}[결재 요청] {document.title}'
        headline = '후결 요청이 도착했습니다.' if agent in ('RA', 'PA') else f'{label} 단계 결재가 도착했습니다.'
        stage_value = label
    # claude 수정 (2026-11-13): 숫자 확인 자동 반려 문구 → System R 반려 문구(검증 항목과 무관한 일반 문구)로 교체
    elif event_type == 'rejected':
        if _is_system_r_rejected(document):
            subject = f'[반려] {SYSTEM_R_SUBJECT_TAG} {document.title}'
            headline = (
                'System R 검증에서 MAP 정보가 맞지 않아 의뢰서가 반려되었습니다. '
                '반려 의견을 확인한 뒤 MAP 정보를 수정해 재상신해 주세요.'
            )
        elif _is_auto_rejected(document):
            subject = f'[반려] {AUTO_REJECT_COMMENT_PREFIX} {document.title}'
            headline = (
                '마스터 DB 변경이 감지되어 의뢰서가 자동 반려되었습니다. '
                '최신 값으로 수정한 뒤 재상신해 주세요.'
            )
        else:
            subject = f'[반려] {document.title}'
            headline = '요청하신 의뢰서가 반려되었습니다.'
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'approved':
        subject = f'[승인 완료] {document.title}'
        headline = '의뢰서 결재가 모두 완료되었습니다.'
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'notify_submitted':
        subject = f'[상신 통보] {document.title}'
        headline = '아래 의뢰서가 상신되어 통보드립니다. (통보처 수신)'
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'notify_approved':
        subject = f'[결재 완료 통보] {document.title}'
        headline = '아래 의뢰서의 결재가 완료되어 통보드립니다. (통보처 수신)'
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'notify_p_completed':
        subject = f'[P 완료 통보] {document.title}'
        headline = 'P 단계 결재가 완료되어 통보드립니다. (TE_O·TE_J 수신)'
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'notify_rjo_completed':
        subject = f'[R/J/O 완료 통보] {document.title}'
        headline = 'R/J/O 단계 결재가 모두 완료되어 통보드립니다. (TE_P·TE_Q 수신)'
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'withdraw_requested':
        subject = f'[철회 요청] {document.title}'
        headline = (
            '의뢰서 철회 요청이 도착했습니다. 결재 현황에서 내용을 확인한 뒤 '
            "'철회 확인' 또는 '철회 거부'를 선택해 주세요."
        )
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'withdraw_completed':
        subject = f'[철회 완료] {document.title}'
        headline = '아래 의뢰서가 철회되어 삭제되었습니다. 더 이상 조회할 수 없습니다.'
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'withdraw_rejected':
        subject = f'[철회 거부] {document.title}'
        headline = '요청하신 의뢰서 철회가 거부되었습니다. 결재는 그대로 진행됩니다.'
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'withdraw_cancelled':
        subject = f'[철회 요청 취소] {document.title}'
        headline = '의뢰서 철회 요청이 취소되었습니다. 결재를 그대로 진행해 주세요.'
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'pause_requested':
        subject = f'[중단 요청] {document.title}'
        headline = (
            '의뢰서 결재 중단 요청이 접수되었습니다. 결재 현황에서 내용을 확인한 뒤 '
            "'중단 확인' 또는 '중단 거부'를 선택해 주세요."
        )
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'pause_confirmed':
        subject = f'[중단 확정] {document.title}'
        headline = '의뢰서 결재가 중단으로 확정되었습니다. 재개 전까지 결재가 진행되지 않습니다.'
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'pause_rejected':
        subject = f'[중단 거부] {document.title}'
        headline = '요청하신 결재 중단이 거부되었습니다. 결재는 그대로 진행됩니다.'
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'pause_resumed':
        subject = f'[결재 재개] {document.title}'
        # claude 수정 (2026-11-30): 재개는 중단 전 상태 그대로 이어진다 — '재합의' 문구 제거(내용이 바뀐 J/O 만 대기중)
        headline = (
            '결재가 재개되었습니다. 중단 전 상태 그대로 이어서 진행해 주세요. '
            '(합의 후 내용이 바뀐 J/O 단계는 대기중으로 돌아가 다시 합의가 필요합니다.)'
        )
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'document_deleted':
        subject = f'[의뢰서 삭제] {document.title}'
        headline = '아래 의뢰서가 삭제되었습니다. 더 이상 조회할 수 없습니다.'
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'post_approver_removed':
        subject = f'{name_prefix}[후결자 제외] {document.title}'
        headline = '후결자 지정에서 제외되었습니다. 더 이상 이 의뢰서의 결재 대상이 아닙니다.'
        stage_value = EVENT_STATUS_LABEL[event_type]
    # claude 수정 (2026-11-13): System R 보류 확인 요청 메일(R 담당자·검토자)
    elif event_type == SYSTEM_R_HOLD_EVENT:
        subject = f'[System R 확인 필요] {document.title}'
        headline = (
            'System R 검증에서 의뢰서의 MAP 정보가 MAP 데이터와 맞지 않아 System R 합의가 보류되었습니다. '
            '특이사항의 불일치 항목을 확인해 주세요. 값이 일치하면 System R 이 자동으로 합의합니다.'
        )
        stage_value = EVENT_STATUS_LABEL[event_type]
    elif event_type == 'route_member_removed':
        label = ROUTE_MEMBER_LABEL.get(agent, agent)
        subject = f'{name_prefix}[결재선 제외] {document.title}'
        headline = f'결재 경로가 변경되어 {label} 지정에서 제외되었습니다. 더 이상 이 의뢰서의 결재 대상이 아닙니다.'
        stage_value = EVENT_STATUS_LABEL[event_type]
    else:
        subject = f'[알림] {document.title}'
        headline = '새로운 알림이 있습니다.'
        stage_value = '-'

    submitted_at_str = document.submitted_at.strftime('%Y-%m-%d') if document.submitted_at else '-'
    production_date_str = document.production_date.strftime('%Y-%m-%d') if document.production_date else '-'
    kpi_tiles = [
        ('결재 단계', stage_value),
        ('의뢰자', document.requester_name),
        ('상신일', submitted_at_str),
        ('생산 진행일', production_date_str),
    ]
    note_value = (note_override or document.reference_materials or '').strip()

    contents = _render_hero_kpi_email(event_type, headline, document, kpi_tiles, note_value, link, link_text)

    return subject, contents


# --------------------------------------------------------------------------- #
# 큐 적재 (enqueue) — 결재 트랜잭션 안에서 호출
# --------------------------------------------------------------------------- #
# claude 수정 (2026-12-01): 후결자 분리 — is_fixed_post_approver 인자 제거(_build_message 가 agent 로 판정)
def _enqueue(document, event_type, recipients, agent=None, recipient_name=None,
             note_override=None, dispatch=True):
    """수신자가 있을 때만 MailNotification 행을 적재한다.

    dispatch=True(기본)면 커밋 직후 즉시 1회 발송까지 예약한다(기존 동작, 알림마다 자기
    스레드).  dispatch=False면 적재만 하고 즉시발송 예약은 호출부가 모아서 처리한다 — 한
    결재 액션에서 팀별로 여러 통(반려/철회완료/철회요청·취소/P단계완료통보)이 나올 때,
    알림마다 따로 스레드를 띄워 동시에 외부 API 를 호출하지 않고 하나씩 순서대로(겹치지
    않게) 보내기 위해서다(`_dispatch_batch`/`_send_now_async_sequential`).
    """
    if not recipients:
        logger.info(
            "[mailer] 수신자가 없어 메일 적재를 건너뜁니다 "
            "(event=%s, doc=%s, agent=%s)", event_type, document.pk, agent
        )
        return None
    subject, contents = _build_message(
        event_type, document, agent, recipient_name, note_override,
    )
    noti = MailNotification.objects.create(
        document=document,
        event_type=event_type,
        recipients=recipients,
        subject=subject,
        contents=contents,
    )
    if dispatch:
        # 하이브리드: 커밋 직후 즉시 1회 발송 시도(거의 실시간). 실패하면 pending 으로
        # 남아 큐 잡(1분 주기)이 최대 max_attempts 회까지 재시도한다.
        noti_id = noti.id
        transaction.on_commit(lambda: _send_now_async(noti_id))
    return noti


def _dispatch_batch(notis):
    """한 결재 액션에서 나온 여러 MailNotification 을, 트랜잭션 커밋 후 스레드 1개에서
    순서대로(겹치지 않게) 즉시 발송 예약한다. 순서 자체는 무관하다(`_send_now_async_sequential`).

    `dispatch=False`로 적재한 알림들을 모아 이 함수로 넘긴다. 빈 리스트면 아무것도 하지 않는다.
    """
    ids = [n.id for n in notis if n is not None]
    if ids:
        transaction.on_commit(lambda: _send_now_async_sequential(ids))


def enqueue_stage_arrival(document, agent, step=None, recipient_name=None):
    """단계 도착 알림 적재.

    recipient_name: 개인 지정(담당자/검토자) 메일일 때만 넘긴다 — 제목 맨 앞에 "[이름님]" 표시용.
    팀 전원 브로드캐스트(무배정 도착)에는 넘기지 않는다(수신자가 여럿이라 개인화 불가).
    agent='RA'(R 후결자)면 제목이 '[후결 요청]' 으로 바뀐다(_build_message).
    """
    # claude 수정 (2026-12-01): 후결자 분리 — 고정 후결자 판별을 agent='RA' 로 대신해 인자 전달을 없앰
    recipients = resolve_stage_recipients(document, agent, step)
    return _enqueue(
        document, 'stage_arrival', recipients,
        agent=agent, recipient_name=recipient_name,
    )


# claude 수정 (2026-11-13): System R 보류 확인 요청 수신자·적재 함수 신설
def resolve_system_r_hold_recipients(document):
    """System R 보류 알림 수신자 — 현재 회차 R 담당자 + RV 검토자.

    R 담당자가 아직 배정되지 않았으면 R 팀(TE_R) 전원. RV 는 지정됐을 때만 포함한다.
    """
    max_round = _current_round(document)
    if max_round is None:
        return []
    steps = list(
        ApprovalStep.objects.filter(document=document, round=max_round, agent__in=('R', 'RV'))
        .select_related('assignee')
    )
    r_emails = [s.assignee.mail for s in steps if s.agent == 'R' and s.assignee and s.assignee.mail]
    rv_emails = [s.assignee.mail for s in steps if s.agent == 'RV' and s.assignee and s.assignee.mail]
    recipients = (r_emails or _team_emails('R')) + rv_emails
    return _apply_redirect(recipients, document)


def enqueue_system_r_hold(document, reason):
    """System R 보류 확인 요청 적재 — 불일치 항목(reason)은 '특이사항' 칸에 싣는다."""
    recipients = resolve_system_r_hold_recipients(document)
    return _enqueue(document, SYSTEM_R_HOLD_EVENT, recipients, note_override=reason)


def enqueue_rejected(document):
    """반려 알림 적재 — 개인 수신자 1통 + 잔여 결재선 팀별로 각 1통, 순서대로(겹치지 않게) 발송."""
    individual_emails, team_groups = resolve_reject_recipients(document)
    notis = [_enqueue(document, 'rejected', individual_emails, dispatch=False)]
    for team_key, emails in team_groups.items():
        notis.append(_enqueue(document, 'rejected', emails, agent=team_key, dispatch=False))
    _dispatch_batch(notis)
    return [n for n in notis if n is not None]


def enqueue_approved(document):
    """승인 완료 알림 적재."""
    recipients = resolve_approved_recipients(document)
    return _enqueue(document, 'approved', recipients)


# claude 수정 (2026-11-10): 상신 통보에 작성자·공유 그룹 멤버 추가(통보처·구독자와 겹치면 1번만)
def enqueue_notify_submitted(document):
    """상신 시 통보처 알림 적재(결재 권한 없는 통보 수신자 대상).

    + '상신 받기'를 켠 TE_P·TE_Q 사용자(resolve_submit_subscriber_recipients, 2026-08 신설)도
    같은 메일을 받는다. + 작성자·문서 공유 그룹 멤버(2026-11)도 같은 메일 1통에 합류한다.
    통보처가 하나도 없어도 구독자·작성자만으로 발송된다.
    """
    recipients = resolve_notifier_recipients(document)
    recipients = _merge_unique(recipients, resolve_submit_subscriber_recipients(document))
    recipients = _merge_unique(
        recipients, _apply_redirect(_requester_and_shared_group_emails(document), document),
    )
    return _enqueue(document, 'notify_submitted', recipients)


# claude 수정 (2026-11-10): 결재 완료 통보에 작성자·공유 그룹 멤버 추가(통보처와 겹치면 1번만)
def enqueue_notify_approved(document):
    """결재 완료 시 통보처 알림 적재(결재 권한 없는 통보 수신자 대상).

    + 작성자·문서 공유 그룹 멤버(2026-11)도 같은 메일 1통에 합류한다(통보처와 겹치면 1번만).
    """
    recipients = _merge_unique(
        resolve_notifier_recipients(document),
        _apply_redirect(_requester_and_shared_group_emails(document), document),
    )
    return _enqueue(document, 'notify_approved', recipients)


def enqueue_notify_p_completed(document):
    """P 단계 완료 통보 적재(TE_O·TE_J 각각 별도 메일, 결재 권한과 무관한 참고 통보).

    TE_J 는 예전에 P 단계 '도착' 시점에 notify_p_arrival 로 참고 통보를 받았다. J 가 R 합의
    시점부터 독립 병렬 단계가 되면서 TE_J 는 stage_arrival(J) 결재 요청 메일을 직접 받게 돼
    도착 통보가 중복이 됐고, 대신 P 진행 상황을 알 수 있도록 이 완료 통보에 합류시켰다.
    TE_O·TE_J 는 서로 다른 팀이라 한 통에 묶지 않고 각각 별도 메일로, 순서대로(겹치지
    않게) 보낸다.

    결재 경로에 J 가 없는 문서('Overlay만 변경' 단독 — `ROUTE_AGENTS_NO_J`)는 TE_J 가 할 일이
    없으므로 TE_O 에게만 보낸다(반려 수신자 산출과 같은 `route_agents_for` 기준).
    """
    # claude 수정 (2026-10-19): J 단계가 없는 문서(Overlay만 변경 단독)에는 TE_J 에게 P 완료 통보를 보내지 않는다
    team_keys = ('O', 'J') if 'J' in route_agents_for(document) else ('O',)
    notis = []
    for team_key in team_keys:
        recipients = _apply_redirect(_team_emails(team_key), document)
        notis.append(_enqueue(document, 'notify_p_completed', recipients, agent=team_key, dispatch=False))
    _dispatch_batch(notis)
    return [n for n in notis if n is not None]


def enqueue_notify_rjo_completed(document):
    """R/J/O 완료 통보 적재(P팀 TE_P·TE_Q 전원, 결재 권한과 무관한 참고 통보, 2026-09 신설).

    2구역 R(+RV) 과 3구역 J·O 가 모두 합의를 마친 시점에 P 팀에게 보낸다. 단일 팀
    대상이라 notify_p_completed 와 달리 팀별로 나눌 필요가 없어 즉시 발송(dispatch=True,
    기본값)한다. 라인 수신 설정(mail_lines) 필터는 `_apply_redirect(recipients, document)`
    로 다른 결재 알림과 동일하게 적용된다.
    """
    recipients = _apply_redirect(_team_emails('P'), document)
    return _enqueue(document, 'notify_rjo_completed', recipients, agent='P')


def enqueue_withdraw_requested(document, withdraw_request):
    """철회 요청 접수 알림 적재 — 확인 대상 단계의 담당자/팀 대상(통보처 제외).

    배정된 개인들을 묶은 메일 1통 + 미배정 팀별로 각 1통, 순서대로(겹치지 않게) 발송한다.
    """
    individual_emails, team_groups = resolve_withdraw_target_recipients(
        document, withdraw_request.target_step_ids,
    )
    notis = [_enqueue(
        document, 'withdraw_requested', individual_emails,
        note_override=withdraw_request.reason, dispatch=False,
    )]
    for team_key, emails in team_groups.items():
        notis.append(_enqueue(
            document, 'withdraw_requested', emails, agent=team_key,
            note_override=withdraw_request.reason, dispatch=False,
        ))
    _dispatch_batch(notis)
    return [n for n in notis if n is not None]


def enqueue_withdraw_completed(document, reason=''):
    """철회 완료(문서 삭제) 통보 적재 — 개인 수신자 1통 + 진행된 팀별로 각 1통, 순서대로 발송.

    ⚠️ **반드시 `document.delete()` 앞에서 호출**해야 한다 — 본문(결재 경로 카드·수신자)이
    문서와 결재 단계를 읽어 만들어지기 때문이다. 적재된 본문은 HTML 로 굳으므로 문서가
    지워져도 내용은 그대로 남고, `MailNotification.document` FK 만 SET_NULL 로 비워진다.
    """
    individual_emails, team_groups = resolve_withdraw_completed_recipients(document)
    notis = [_enqueue(
        document, 'withdraw_completed', individual_emails, note_override=reason, dispatch=False,
    )]
    for team_key, emails in team_groups.items():
        notis.append(_enqueue(
            document, 'withdraw_completed', emails, agent=team_key,
            note_override=reason, dispatch=False,
        ))
    _dispatch_batch(notis)
    return [n for n in notis if n is not None]


def enqueue_withdraw_rejected(document, withdraw_request):
    """철회 거부 알림 적재 — 철회를 요청한 사람과 의뢰서 작성자 대상."""
    recipients = resolve_withdraw_rejected_recipients(document, withdraw_request)
    return _enqueue(
        document, 'withdraw_rejected', recipients, note_override=withdraw_request.reason,
    )


def enqueue_withdraw_cancelled(document, withdraw_request):
    """철회 요청 취소 알림 적재 — 요청 메일을 받았던 확인 대상 단계 담당자/팀 대상.

    배정된 개인들을 묶은 메일 1통 + 미배정 팀별로 각 1통, 순서대로(겹치지 않게) 발송한다.
    """
    individual_emails, team_groups = resolve_withdraw_target_recipients(
        document, withdraw_request.target_step_ids,
    )
    notis = [_enqueue(
        document, 'withdraw_cancelled', individual_emails,
        note_override=withdraw_request.reason, dispatch=False,
    )]
    for team_key, emails in team_groups.items():
        notis.append(_enqueue(
            document, 'withdraw_cancelled', emails, agent=team_key,
            note_override=withdraw_request.reason, dispatch=False,
        ))
    _dispatch_batch(notis)
    return [n for n in notis if n is not None]


def enqueue_pause_requested(document, pause_request):
    """중단 요청 접수 알림 적재 — **요청 시점 구역 전체**(합의 완료자 포함)의 담당자/팀 대상.

    확인 대상(`pause_request.target_step_ids`, pending 단계)이 속한 구역을
    `_pause_zone_step_ids`로 넓힌 뒤, withdraw_requested 와 동일한 수신자 규칙
    (`resolve_withdraw_target_recipients` — "담당자 있으면 개인 1명, 없으면 담당 팀 전원")을
    그대로 적용한다. 이미 합의를 마친 같은 구역 구성원도 중단 사실은 알아야 하므로 포함한다
    (`docs/APPROVAL.md` Case M). 배정된 개인들을 묶은 메일 1통 + 미배정 팀별로 각 1통,
    순서대로(겹치지 않게) 발송한다.
    """
    zone_step_ids = _pause_zone_step_ids(document, pause_request.target_step_ids)
    individual_emails, team_groups = resolve_withdraw_target_recipients(
        document, zone_step_ids,
    )
    notis = [_enqueue(
        document, 'pause_requested', individual_emails,
        note_override=pause_request.reason, dispatch=False,
    )]
    for team_key, emails in team_groups.items():
        notis.append(_enqueue(
            document, 'pause_requested', emails, agent=team_key,
            note_override=pause_request.reason, dispatch=False,
        ))
    _dispatch_batch(notis)
    return [n for n in notis if n is not None]


def enqueue_pause_confirmed(document):
    """중단 확정(전원 확인 완료) 알림 적재 — 개인 수신자 1통 + 진행된 팀별로 각 1통."""
    individual_emails, team_groups = resolve_pause_confirmed_recipients(document)
    notis = [_enqueue(document, 'pause_confirmed', individual_emails, dispatch=False)]
    for team_key, emails in team_groups.items():
        notis.append(_enqueue(document, 'pause_confirmed', emails, agent=team_key, dispatch=False))
    _dispatch_batch(notis)
    return [n for n in notis if n is not None]


def enqueue_pause_rejected(document, pause_request):
    """중단 거부 알림 적재 — 중단을 요청한 사람과 의뢰서 작성자 대상."""
    recipients = resolve_pause_rejected_recipients(document, pause_request)
    return _enqueue(document, 'pause_rejected', recipients)


# claude 수정 (2026-11-30): 재개 시 O 합의 유지(Case U) 제외 목록(exclude_step_ids) 제거 — 재개가 상태를 그대로 이어 간다
def enqueue_pause_resumed(document, step_ids):
    """결재 재개 알림 적재 — 재개 시점 pending 단계가 속한 **구역 전체** 대상.

    중단 중에는 결재 액션이 막혀 있어 구역 구성이 바뀌지 않으므로, `enqueue_pause_requested`
    와 같은 `_pause_zone_step_ids`를 적용하면 "중단 요청 메일을 받았던 사람 전원이 재개 알림도
    받는다"가 자동으로 성립한다. withdraw_requested 와 동일한 수신자 규칙
    (`resolve_withdraw_target_recipients`)을 재사용한다. 배정된 개인들을 묶은 메일 1통 +
    미배정 팀별로 각 1통, 순서대로(겹치지 않게) 발송한다.
    """
    zone_step_ids = _pause_zone_step_ids(document, step_ids)
    individual_emails, team_groups = resolve_withdraw_target_recipients(document, zone_step_ids)
    notis = [_enqueue(document, 'pause_resumed', individual_emails, dispatch=False)]
    for team_key, emails in team_groups.items():
        notis.append(_enqueue(document, 'pause_resumed', emails, agent=team_key, dispatch=False))
    _dispatch_batch(notis)
    return [n for n in notis if n is not None]


def enqueue_document_deleted(document, reason=''):
    """의뢰서 삭제 알림 적재 — 개인 수신자 1통 + 진행된 팀별로 각 1통, 순서대로 발송.

    withdraw_completed 와 동일한 수신자 규칙(`resolve_withdraw_completed_recipients`)을
    재사용한다. ⚠️ **반드시 `document.delete()` 앞에서 호출**해야 한다 — 본문(결재 경로
    카드·수신자)이 문서와 결재 단계를 읽어 만들어지기 때문이다.
    """
    individual_emails, team_groups = resolve_withdraw_completed_recipients(document)
    notis = [_enqueue(
        document, 'document_deleted', individual_emails, note_override=reason, dispatch=False,
    )]
    for team_key, emails in team_groups.items():
        notis.append(_enqueue(
            document, 'document_deleted', emails, agent=team_key,
            note_override=reason, dispatch=False,
        ))
    _dispatch_batch(notis)
    return [n for n in notis if n is not None]


def enqueue_post_approver_removed(document, removed_mail, removed_name=None):
    """후결자 제거 알림 적재 — 제거된 후결자 본인에게만 개인화된 메일 1통.

    호출부(`views.remove_post_approver`)가 step 삭제 "전"에 assignee 정보를 미리
    읽어 넘겨야 한다 — 삭제 후에는 담당자 정보를 다시 조회할 수 없다.
    """
    recipients = _apply_redirect([removed_mail] if removed_mail else [], document)
    return _enqueue(document, 'post_approver_removed', recipients, recipient_name=removed_name)


def enqueue_route_member_removed(document, agent, removed_mail, removed_name=None):
    """결재 경로 변경으로 PL/SA 에서 제외된 사람 본인에게만 개인화 메일 1통(2026-10).

    `enqueue_post_approver_removed` 와 같은 규칙 — 호출부가 step 삭제 "전"에 이메일·이름을
    읽어 넘겨야 한다. agent 는 'PL' 또는 'SA'(메일 본문의 지정 항목 이름에 쓴다).
    """
    recipients = _apply_redirect([removed_mail] if removed_mail else [], document)
    return _enqueue(document, 'route_member_removed', recipients, agent=agent, recipient_name=removed_name)


# --------------------------------------------------------------------------- #
# VOC 알림
# --------------------------------------------------------------------------- #
# VOC 카테고리/상태 코드 → 메일에 실을 한글 라벨. 모델 choices 와 같은 값을 쓰되
# 메일 문구는 화면 라벨과 어휘를 맞춘다("완료" → "답변완료").
VOC_STATUS_LABEL = {'checking': '확인중', 'completed': '답변완료'}
# claude 수정 (2026-11-20): 유형·관련 페이지 타일 폐지 → 작성자 팀(등록 시점 역할) 라벨.
# 화면 라벨(locales/ko.json common.role_label_*)과 같은 어휘를 쓴다.
VOC_TEAM_LABEL = {
    'PL': '제품 담당자',
    'PL_GL': '해외 제품 담당자',
    'TE_R': 'AGENT R팀',
    'TE_P': 'AGENT P팀',
    'TE_Q': 'AGENT Q팀',
    'TE_J': 'AGENT J팀',
    'TE_O': 'AGENT O팀',
    'TE_E': 'AGENT E팀',
    'MASTER': '관리자',
    'NONE': '미지정',
}
VOC_DATE_FORMAT = '%Y-%m-%d'
# claude 수정 (2026-11-23): @멘션으로 팀을 태그한 등록·답글 메일 제목 앞에 붙이는 짧은 팀 이름(예: [R팀][P팀] [VOC 답글] 제목).
VOC_MENTION_SUBJECT_LABEL = {
    'TE_R': 'R팀',
    'TE_P': 'P팀',
    'TE_Q': 'Q팀',
    'TE_J': 'J팀',
    'TE_O': 'O팀',
    'TE_E': 'E팀',
}

# 제출자에게만 덧붙이는 안내 — 답변 완료 처리는 작성자 본인(또는 MASTER)만 할 수 있다.
VOC_COMPLETE_GUIDE = '답변이 만족스러우셨다면 답변 완료 처리 해주세요.'


def _html_to_text(html):
    """RichTextEditor 가 만든 HTML 을 메일 카드에 실을 평문으로 바꾼다.

    블록/개행 태그는 줄바꿈으로 바꾼 뒤 나머지 태그를 걷어낸다. 반환값은
    _render_voc_email 에서 escape 되므로 여기서는 escape 하지 않는다.
    """
    if not html:
        return ''
    text = re.sub(r'<br\s*/?>', '\n', html, flags=re.IGNORECASE)
    text = re.sub(r'</(p|div|li|h[1-6])>', '\n', text, flags=re.IGNORECASE)
    text = re.sub(r'<[^>]+>', '', text)
    text = unescape(text).replace('\xa0', ' ')
    # 태그 제거 과정에서 생긴 연속 빈 줄을 하나로 줄인다.
    text = re.sub(r'\n{3,}', '\n\n', text)
    return text.strip()


# claude 수정 (2026-11-23): 팀 발송 대상에 @멘션으로 태그된 팀(VocMention.team)을 더한다. 작성자 팀은 등록 시점
# 작성자 팀(voc.submitter_role) 기준이고, 답글 작성자의 팀은 여전히 보지 않는다(태그하지 않았다면).
def _voc_team_emails(voc):
    """VOC 작성자 팀 + @멘션으로 태그된 팀(AGENT R/P/Q/J/O/E)원 중 VOC 메일을 켜둔 사람의 메일 주소(정렬, 미리다이렉트).

    작성자가 팀 발송 대상이 아닌 역할(VOC.TEAM_MAIL_ROLES 외)이고 태그된 팀도 없으면 빈 목록.
    """
    roles = set(voc.mentions.exclude(team='').values_list('team', flat=True))
    if voc.submitter_role in VOC.TEAM_MAIL_ROLES:
        roles.add(voc.submitter_role)
    if not roles:
        return []
    return sorted(set(
        UserProfile.objects.filter(role__in=roles, receive_voc_mail=True)
        .exclude(mail='')
        .exclude(mail__isnull=True)
        .values_list('mail', flat=True)
    ))


# claude 수정 (2026-11-23): @멘션으로 직접 태그된 사용자 — 지목된 사람이라 VOC 메일 토글과 상관없이 받는다.
def _voc_mentioned_user_emails(voc):
    """@멘션으로 태그된 사용자의 메일 주소(정렬, 미리다이렉트)."""
    return sorted(set(
        VocMention.objects.filter(voc=voc, user__isnull=False)
        .exclude(user__mail='')
        .exclude(user__mail__isnull=True)
        .values_list('user__mail', flat=True)
    ))


# claude 수정 (2026-11-20): MASTER 조회를 _voc_master_emails 로 분리 — 등록 수신자 산출(_resolve_voc_created_recipients)과 공유
def _voc_master_emails():
    """role='MASTER' 사용자 중 VOC 메일을 켜둔 사람의 메일 주소(미리다이렉트)."""
    return list(
        UserProfile.objects.filter(role='MASTER', receive_voc_mail=True)
        .exclude(mail='')
        .exclude(mail__isnull=True)
        .values_list('mail', flat=True)
    )


def _resolve_voc_master_recipients():
    """VOC 등록 알림의 MASTER 수신자: role='MASTER' 사용자 중 VOC 메일을 켜둔 사람의 메일 주소.

    MASTER 계정이 늘어나도 설정 변경 없이 자동 반영된다. 라인 수신 설정 필터는
    VOC 에 라인 개념이 없어 타지 않는다(_apply_redirect 에 document 를 넘기지 않음).
    개별 MASTER 가 권한 관리 '이메일 설정'의 VOC 토글을 끄면(receive_voc_mail=False)
    제외한다(mail-lines 와 별개 설정).
    """
    return _apply_redirect(_voc_master_emails())


def _voc_submitter_email(voc):
    """VOC 제출자의 메일 주소. FK 가 있으면 계정의 주소를 우선한다.

    submitter_name/submitter_email 은 프론트가 보낸 값이라 개발 모드에서는 실제
    계정 정보와 다를 수 있다. FK 는 서버가 확정하므로 그쪽이 더 정확하다.
    """
    if voc.submitter_id and voc.submitter.mail:
        return voc.submitter.mail.strip()
    return (voc.submitter_email or '').strip()


def _resolve_voc_comment_recipients(voc, commenter_email):
    """VOC 댓글 알림 수신자를 (제출자, 그 외 참여자) 로 나눠 반환한다.

    제출자에게 가는 메일에만 '답변 완료 처리' 안내를 넣어야 해서, 한 통에 모든
    수신자를 담지 않고 본문이 다른 두 통으로 나눈다.
    그 외 참여자 = (기존 댓글 작성자 전원 + 작성자·태그된 팀원 전원 + 태그된 사용자) - 제출자 - 이번 댓글 작성자 본인.
    """
    me = (commenter_email or '').strip()
    submitter_email = _voc_submitter_email(voc)

    others = set()
    for comment in voc.comments.all():
        if comment.author_email:
            others.add(comment.author_email.strip())
    # claude 수정 (2026-11-20): 작성자 팀원 전원(VOC 메일 켬)도 '그 외 참여자' 메일로 받는다
    others.update(addr.strip() for addr in _voc_team_emails(voc) if addr)
    # claude 수정 (2026-11-23): @멘션으로 태그된 사용자도 '그 외 참여자' 메일로 받는다(태그 이후 답글 계속)
    others.update(addr.strip() for addr in _voc_mentioned_user_emails(voc) if addr)
    others.discard(submitter_email)
    others.discard(me)

    submitter = [submitter_email] if submitter_email and submitter_email != me else []
    return _apply_redirect(submitter), _apply_redirect(sorted(others))


# claude 수정 (2026-11-20): 유형·관련 페이지 타일을 작성자 팀·접수일로 교체(2x2 유지)
def _voc_info_grid(voc, theme):
    """VOC 메일 본문의 2x2 정보 타일. 결재 메일의 KPI 그리드와 같은 형식을 쓴다."""
    created = timezone.localtime(voc.created_at).strftime(VOC_DATE_FORMAT) if voc.created_at else '-'
    tiles = [
        ('작성자 팀', VOC_TEAM_LABEL.get(voc.submitter_role, voc.submitter_role or '-')),
        ('접수일', created),
        ('작성자', voc.submitter_name or '-'),
        ('상태', VOC_STATUS_LABEL.get(voc.status, voc.status)),
    ]
    return _kpi_grid(tiles, theme['tile_bg'], theme['tile_border'])


def _render_voc_email(event_type, headline, voc, body_text, guide_text, link):
    """VOC 알림용 히어로 헤더 + 카드형 본문(HTML).

    결재 알림(_render_hero_kpi_email)과 같은 디자인 언어를 쓰되, 그 함수는
    의뢰서와 결재 경로 카드를 필수로 요구해 VOC 에는 재사용할 수 없어 별도로 둔다.
    voc.title / body_text 는 사용자 입력이므로 escape 한다.
    """
    theme = EVENT_THEME.get(event_type, EVENT_THEME['stage_arrival'])
    hero_from, hero_to = theme['hero']
    info_html = _voc_info_grid(voc, theme)

    guide_html = f'''      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;">
        <tr><td style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 16px;">
          <div style="font-size:13.5px;font-weight:600;color:#92400e;line-height:1.6;">{escape(guide_text)}</div>
        </td></tr>
      </table>
''' if guide_text else ''

    return f'''<!--[if mso]>
<table role="presentation" align="center" width="600" cellpadding="0" cellspacing="0"><tr><td>
<![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
       style="width:100%;max-width:600px;margin:0 auto;background:{theme['outer_bg']};border-radius:14px;overflow:hidden;border:1px solid {theme['outer_border']};">
  <tr>
    <td bgcolor="{hero_from}" style="background:linear-gradient(135deg,{hero_from} 0%,{hero_to} 100%);padding:30px 32px 26px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="font-size:12px;font-weight:700;letter-spacing:.06em;color:rgba(255,255,255,.75);text-transform:uppercase;">제품 소개 지도 의뢰 시스템 · VOC</td></tr>
        <tr><td style="padding-top:12px;font-size:19px;line-height:1.45;font-weight:700;color:#ffffff;">{escape(headline)}</td></tr>
      </table>
    </td>
  </tr>
  <tr>
    <td style="padding:28px 32px 4px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid {theme['outer_border']};border-radius:12px;">
        <tr><td style="padding:18px 18px 4px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:16px;">
            <tr><td>
              <div style="font-size:10.5px;font-weight:700;letter-spacing:.04em;color:{theme['label_color']};text-transform:uppercase;">VOC 제목</div>
              <div style="margin-top:6px;font-size:17px;font-weight:700;color:#0f172a;line-height:1.5;">{escape(voc.title)}</div>
            </td></tr>
          </table>
          {info_html}
        </td></tr>
      </table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:14px;">
        <tr><td style="background:#ffffff;border:1px solid {theme['outer_border']};border-radius:10px;padding:14px 16px;">
          <div style="font-size:10.5px;font-weight:700;letter-spacing:.04em;color:{theme['note_label_color']};text-transform:uppercase;">내용</div>
          <div style="margin-top:5px;font-size:14px;font-weight:500;color:#0f172a;line-height:1.6;white-space:pre-wrap;">{escape(body_text) or '-'}</div>
        </td></tr>
      </table>
{guide_html}    </td>
  </tr>
  <tr>
    <td style="padding:22px 32px 6px;">
      <table role="presentation" cellpadding="0" cellspacing="0">
        <tr><td bgcolor="{hero_from}" style="border-radius:8px;">
          <a href="{link}" style="display:inline-block;padding:12px 22px;font-size:13.5px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;">VOC 상세에서 확인하기 →</a>
        </td></tr>
      </table>
    </td>
  </tr>
  <tr>
    <td style="padding:24px 32px 30px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:1px solid {theme['footer_border']};font-size:0;line-height:0;">&nbsp;</td></tr></table>
      <p style="margin:16px 0 0;font-size:11.5px;line-height:1.7;color:#94a3b8;">본 메일은 제품 소개 지도 의뢰 시스템에서 자동 발송되었습니다. 이 메일에는 회신하지 마세요.</p>
    </td>
  </tr>
</table>
<!--[if mso]>
</td></tr></table>
<![endif]-->'''


def _latest_comment_text(voc):
    """가장 최근 댓글 본문(HTML → 평문). 없으면 빈 문자열.

    댓글 입력이 RichTextEditor 로 HTML 을 만들므로, voc.content 와 동일하게
    _html_to_text 로 태그를 걷어낸 뒤 메일 본문에 싣는다.
    """
    comment = voc.comments.order_by('-created_at', '-id').first()
    return _html_to_text(comment.content) if comment else ''


# claude 수정 (2026-11-23): 이번 등록·답글에서 @멘션으로 태그한 팀을 제목 앞에 붙인다(예: [R팀] [VOC 답글] 제목)
def _voc_mention_subject_prefix(mention_teams):
    """태그한 팀의 제목 접두어. 팀 순서는 VocMention.TEAM_ROLES 를 따른다. 태그한 팀이 없으면 빈 문자열."""
    labels = [
        f'[{VOC_MENTION_SUBJECT_LABEL[role]}]'
        for role in VocMention.TEAM_ROLES
        if role in (mention_teams or ())
    ]
    return f"{''.join(labels)} " if labels else ''


def _build_voc_message(event_type, voc, commenter_name=None, for_submitter=False, mention_teams=None):
    """VOC 이벤트 유형별 제목/본문(HTML)을 생성한다.

    for_submitter=True 면 제출자용 메일이라 '답변 완료 처리' 안내를 함께 싣는다.
    mention_teams 는 이번 등록·답글에서 태그한 팀 코드 — 제목 앞에 [R팀] 처럼 붙인다(수신자 전원 동일).
    """
    link = _voc_link(voc.id)
    guide_text = VOC_COMPLETE_GUIDE if for_submitter else ''

    if event_type == 'voc_created':
        subject = f'[VOC 등록] {voc.title}'
        headline = '새로운 VOC가 등록되었습니다.'
        body_text = _html_to_text(voc.content)
    else:
        writer = commenter_name or '누군가'
        subject = f'[VOC 답글] {voc.title}'
        headline = f'{writer}님이 답글을 남겼습니다.'
        body_text = _latest_comment_text(voc)

    subject = f'{_voc_mention_subject_prefix(mention_teams)}{subject}'
    contents = _render_voc_email(event_type, headline, voc, body_text, guide_text, link)
    return subject, contents


def _enqueue_voc(voc, event_type, recipients, commenter_name=None, for_submitter=False, mention_teams=None):
    """VOC 알림용 MailNotification 적재 (document=None)."""
    if not recipients:
        logger.info(
            "[mailer] 수신자가 없어 VOC 메일 적재를 건너뜁니다 (event=%s, voc=%s)",
            event_type, voc.pk,
        )
        return None
    subject, contents = _build_voc_message(
        event_type, voc, commenter_name, for_submitter=for_submitter, mention_teams=mention_teams,
    )
    from .models import MailNotification
    noti = MailNotification.objects.create(
        document=None,
        event_type=event_type,
        recipients=recipients,
        subject=subject,
        contents=contents,
    )
    noti_id = noti.id
    transaction.on_commit(lambda: _send_now_async(noti_id))
    return noti


# claude 수정 (2026-11-23): 등록 알림 수신자에 @멘션으로 태그된 팀원(토글 켬)·사용자 추가(작성자 본인 제외)
def _resolve_voc_created_recipients(voc):
    """VOC 등록 알림 수신자 = MASTER(VOC 메일 켬) + 작성자·태그된 팀원(VOC 메일 켬) + 태그된 사용자 − 작성자 본인."""
    submitter_email = _voc_submitter_email(voc)
    emails = [
        addr.strip()
        for addr in _voc_master_emails() + _voc_team_emails(voc) + _voc_mentioned_user_emails(voc)
        if addr
    ]
    return _apply_redirect(sorted({addr for addr in emails if addr and addr != submitter_email}))


def enqueue_voc_created(voc, mention_teams=None):
    """VOC 신규 등록 알림 적재 — MASTER 전원 + 작성자·태그된 팀원 전원 + 태그된 사용자(작성자 본인 제외).

    mention_teams: 등록 본문에서 태그한 팀 코드 — 제목 앞에 [R팀] 처럼 붙인다.
    """
    recipients = _resolve_voc_created_recipients(voc)
    return _enqueue_voc(voc, 'voc_created', recipients, mention_teams=mention_teams)


def enqueue_voc_comment(voc, commenter_email, commenter_name=None, mention_teams=None):
    """VOC 답글 등록 알림 적재.

    제출자와 그 외 참여자에게 본문이 다른 두 통을 보낸다 — 제출자 메일에만
    '답변 완료 처리' 안내가 들어간다. (제출자용, 그 외용) 튜플을 반환한다.
    mention_teams: 이번 답글에서 태그한 팀 코드 — 두 통 모두 제목 앞에 [R팀] 처럼 붙인다.
    """
    submitter_recipients, other_recipients = _resolve_voc_comment_recipients(voc, commenter_email)
    to_submitter = _enqueue_voc(
        voc, 'voc_comment', submitter_recipients,
        commenter_name=commenter_name, for_submitter=True, mention_teams=mention_teams,
    )
    to_others = _enqueue_voc(
        voc, 'voc_comment', other_recipients, commenter_name=commenter_name, mention_teams=mention_teams,
    )
    return to_submitter, to_others


# --------------------------------------------------------------------------- #
# 스케줄러 시스템 알림 (RTDB/DCQ 동기화 실패, 2026-08 추가)
# --------------------------------------------------------------------------- #
def _resolve_sync_alert_recipients():
    """동기화 실패 알림(RTDB/DCQ 공통) 수신자: `.env` 의 `RTDB_SYNC_ALERT_MAIL`(콤마 구분)을 파싱한다.

    RTDB/DCQ 알림은 종류(제목·본문)만 다르고 같은 수신자를 쓴다 - 별도 env var 를 두지 않는다.
    """
    raw = getattr(settings, 'RTDB_SYNC_ALERT_MAIL', '') or ''
    emails = [addr.strip() for addr in raw.split(',') if addr.strip()]
    return _apply_redirect(emails)


def _render_sync_failure_email(source_label, headline, col1_label, failures):
    """동기화 실패 알림 메일 본문(HTML) 공통 렌더러. RTDB/DCQ 알림이 공유한다.

    failures: [{'context':.., 'target':..}, ...] - col1_label 이 'context' 컬럼의 표시명.
    document/voc 가 없는 시스템 알림이라 기존 템플릿을 재사용하지 않고 별도로 렌더링한다.
    context·데이터 종류는 이 파일 다른 곳과 동일하게 escape 한다.
    """
    theme = EVENT_THEME['rejected']
    hero_from, hero_to = theme['hero']
    rows_html = ''.join(
        '<tr>'
        f'<td style="padding:8px 12px;border-bottom:1px solid #eef1f6;font-size:13px;color:#0f172a;">{escape(f["context"])}</td>'
        f'<td style="padding:8px 12px;border-bottom:1px solid #eef1f6;font-size:13px;color:#0f172a;">{escape(f["target"])}</td>'
        '</tr>'
        for f in failures
    )
    return f'''<!--[if mso]>
<table role="presentation" align="center" width="600" cellpadding="0" cellspacing="0"><tr><td>
<![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"
       style="width:100%;max-width:600px;margin:0 auto;background:{theme['outer_bg']};border-radius:14px;overflow:hidden;border:1px solid {theme['outer_border']};">
  <tr>
    <td bgcolor="{hero_from}" style="background:linear-gradient(135deg,{hero_from} 0%,{hero_to} 100%);padding:30px 32px 26px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="font-size:12px;font-weight:700;letter-spacing:.06em;color:rgba(255,255,255,.75);text-transform:uppercase;">제품 소개 지도 의뢰 시스템 · 스케줄러</td></tr>
        <tr><td style="padding-top:12px;font-size:19px;line-height:1.45;font-weight:700;color:#ffffff;">{escape(headline)}</td></tr>
      </table>
    </td>
  </tr>
  <tr>
    <td style="padding:28px 32px 30px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border:1px solid {theme['outer_border']};border-radius:12px;">
        <tr><td style="padding:16px 18px;">
          <div style="font-size:10.5px;font-weight:700;letter-spacing:.04em;color:{theme['label_color']};text-transform:uppercase;margin-bottom:10px;">실패 내역 ({len(failures)}건)</div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding:6px 12px;font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;">{escape(col1_label)}</td>
              <td style="padding:6px 12px;font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;">데이터</td>
            </tr>
            {rows_html}
          </table>
        </td></tr>
      </table>
      <p style="margin:16px 0 0;font-size:12.5px;line-height:1.7;color:#64748b;">{escape(source_label)} 조회가 실패했거나 빈 결과를 반환해 위 데이터는 이번 주기에 동기화되지 않았습니다. 문제가 계속되면 {escape(source_label)} 접속 상태를 확인해 주세요.</p>
    </td>
  </tr>
  <tr>
    <td style="padding:24px 32px 30px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="border-top:1px solid {theme['footer_border']};font-size:0;line-height:0;">&nbsp;</td></tr></table>
      <p style="margin:16px 0 0;font-size:11.5px;line-height:1.7;color:#94a3b8;">본 메일은 제품 소개 지도 의뢰 시스템 스케줄러에서 자동 발송되었습니다. 이 메일에는 회신하지 마세요.</p>
    </td>
  </tr>
</table>
<!--[if mso]>
</td></tr></table>
<![endif]-->'''


def _enqueue_sync_failure(event_type, subject_prefix, contents, failures):
    """동기화 실패 알림 적재 공통 로직 (document=None). RTDB/DCQ 가 공유한다.

    `RTDB_SYNC_ALERT_MAIL` 이 설정되지 않았으면 적재하지 않는다.
    """
    recipients = _resolve_sync_alert_recipients()
    if not recipients:
        logger.info(
            "[mailer] RTDB_SYNC_ALERT_MAIL 미설정 또는 수신자 없음 - "
            "%s 알림 적재를 건너뜁니다 (failures=%s건)", subject_prefix, len(failures)
        )
        return None
    subject = f'[{subject_prefix}] {len(failures)}건'
    from .models import MailNotification
    noti = MailNotification.objects.create(
        document=None,
        event_type=event_type,
        recipients=recipients,
        subject=subject,
        contents=contents,
    )
    noti_id = noti.id
    transaction.on_commit(lambda: _send_now_async(noti_id))
    return noti


def enqueue_rtdb_sync_failed(failures):
    """RTDB 동기화 실패 알림 적재. failures: [{'context': 라인, 'target': 데이터종류}, ...].

    RTDB 장애가 이어지는 동안은 `sync_rtdb_options()` 가 10분 주기마다 호출하므로
    실패가 계속되면 매 주기 발송된다.
    """
    contents = _render_sync_failure_email(
        'RTDB', 'RTDB 폼 옵션 동기화가 실패했습니다.', '라인', failures,
    )
    return _enqueue_sync_failure('rtdb_sync_failed', 'RTDB 동기화 실패', contents, failures)


def enqueue_dcq_sync_failed(failures):
    """DCQ 동기화 실패 알림 적재. failures: [{'context': 구분(라인 등, 없으면 '-'), 'target': 데이터종류}, ...].

    sync_form_options()/sync_holidays()/sync_design_rule() 가 공통으로 호출한다(각자 자기
    주기마다). RTDB 와 마찬가지로 실패가 계속되면 그 잡이 도는 주기마다 매번 발송된다.
    """
    contents = _render_sync_failure_email(
        'DCQ', 'DCQ 동기화가 실패했습니다.', '구분', failures,
    )
    return _enqueue_sync_failure('dcq_sync_failed', 'DCQ 동기화 실패', contents, failures)


# --------------------------------------------------------------------------- #
# 발송 (APScheduler 잡 / 관리 명령에서 호출)
# --------------------------------------------------------------------------- #
def _send_via_dxhub(recipients, subject, contents):
    """DXHUB 메일 API 로 발송한다. 실패 시 예외를 발생시킨다."""
    url = getattr(settings, 'DXHUB_MAIL_URL', '') or ''
    api_key = getattr(settings, 'DXHUB_API_KEY', '') or ''
    if not url or not api_key:
        raise RuntimeError('DXHUB_MAIL_URL/DXHUB_API_KEY 가 설정되지 않았습니다.')

    resp = requests.post(
        f"{url.rstrip('/')}/api/public/gateway/mail/send",
        headers={'X-API-Key': api_key},
        json={
            'to': recipients,
            'subject': subject,
            'contents': contents,
        },
        verify=False,
        timeout=DXHUB_TIMEOUT,
    )
    resp.raise_for_status()
    return resp.json()


def _process_one(noti_id):
    """단일 알림을 행 락으로 점유한 뒤 발송/재시도 처리한다."""
    with transaction.atomic():
        noti = (
            MailNotification.objects.select_for_update(skip_locked=True)
            .filter(id=noti_id, status='pending')
            .first()
        )
        if noti is None or noti.attempts >= noti.max_attempts:
            return
        try:
            _send_via_dxhub(noti.recipients, noti.subject, noti.contents)
        except Exception as e:  # noqa: BLE001 — 모든 발송 실패를 재시도 대상으로 처리
            noti.attempts += 1
            noti.last_error = str(e)[:2000]
            if noti.attempts >= noti.max_attempts:
                noti.status = 'failed'
                logger.error(
                    "[mailer] 메일 발송 최종 실패 (id=%s, attempts=%s): %s",
                    noti.id, noti.attempts, e
                )
            else:
                logger.warning(
                    "[mailer] 메일 발송 실패, 재시도 예정 (id=%s, attempts=%s): %s",
                    noti.id, noti.attempts, e
                )
            noti.save()
            return
        noti.status = 'sent'
        noti.sent_at = timezone.now()
        noti.last_error = ''
        noti.save()
        logger.info("[mailer] 메일 발송 완료 (id=%s, to=%s)", noti.id, noti.recipients)


def process_mail_queue():
    """pending 상태의 알림을 모두 발송 시도한다 (재시도 5회까지)."""
    pending_ids = list(
        MailNotification.objects.filter(status='pending')
        .values_list('id', flat=True)
    )
    for noti_id in pending_ids:
        try:
            _process_one(noti_id)
        except Exception as e:  # noqa: BLE001 — 한 건 실패가 전체 처리를 막지 않도록
            logger.error("[mailer] 큐 처리 중 예외 (id=%s): %s", noti_id, e)


def _run_immediate(noti_id):
    """별도 스레드에서 단일 알림을 즉시 발송 처리하고 DB 커넥션을 정리한다."""
    try:
        _process_one(noti_id)
    except Exception as e:  # noqa: BLE001 — 즉시 발송 실패는 큐 잡이 재시도한다
        logger.error("[mailer] 즉시 발송 처리 실패 (id=%s): %s", noti_id, e)
    finally:
        # 스레드 전용 DB 커넥션 누수 방지
        connection.close()


def _send_now_async(noti_id):
    """커밋 직후 호출되어 즉시 1회 발송을 데몬 스레드에 위임한다.

    on_commit 콜백에서 실행되므로 **절대 예외를 전파하지 않는다**
    (이미 커밋된 결재 응답을 깨뜨리지 않기 위함).
    """
    try:
        threading.Thread(target=_run_immediate, args=(noti_id,), daemon=True).start()
    except Exception as e:  # noqa: BLE001 — 스레드 생성 실패해도 큐 잡이 재시도한다
        logger.error("[mailer] 즉시 발송 스레드 생성 실패 (id=%s): %s", noti_id, e)


def _dispatch_sequentially(noti_ids):
    """여러 알림을 하나의 스레드 안에서 순서대로(겹치지 않게) 발송 시도한다.

    한 결재 액션에서 팀별로 나뉜 여러 통이 만들어질 때, 알림마다 별도 스레드를 띄워
    동시에 외부 API 를 호출하지 않도록 이 함수 하나가 순차적으로 처리한다. 순서는
    무관하며(넘겨받은 id 리스트 순서 그대로), 한 통의 발송 시도(성공이든 실패든)가
    끝난 뒤에만 다음 통을 시도한다.
    """
    try:
        for noti_id in noti_ids:
            try:
                _process_one(noti_id)
            except Exception as e:  # noqa: BLE001 — 한 건 실패가 나머지 순차 발송을 막지 않도록
                logger.error("[mailer] 순차 즉시 발송 처리 실패 (id=%s): %s", noti_id, e)
    finally:
        # 스레드 전용 DB 커넥션 누수 방지
        connection.close()


def _send_now_async_sequential(noti_ids):
    """커밋 직후 호출되어 여러 알림을 하나의 데몬 스레드에서 순서대로(겹치지 않게)
    발송하도록 위임한다.

    on_commit 콜백에서 실행되므로 **절대 예외를 전파하지 않는다**
    (이미 커밋된 결재 응답을 깨뜨리지 않기 위함).
    """
    try:
        threading.Thread(target=_dispatch_sequentially, args=(list(noti_ids),), daemon=True).start()
    except Exception as e:  # noqa: BLE001 — 스레드 생성 실패해도 큐 잡이 재시도한다
        logger.error("[mailer] 순차 즉시 발송 스레드 생성 실패: %s", e)
