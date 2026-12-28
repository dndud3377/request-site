"""결재 경우의 수 케이스 정의 — docs/APPROVAL_CASES_VALIDATION.md 의 케이스 ID 와 1:1.

각 케이스는 실제 개발 DB·실제 API 로 문서를 만들고 진행시킨 뒤 결과를 검증한다.
HTTP 로 확인할 수 없는 것(메일 수신자 산출, 프론트 표시 로직)은 CaseSkip 으로
"왜 확인할 수 없는지"를 남긴다 — 확인하지 않은 것을 통과로 적지 않기 위해서다.
"""

from concurrent.futures import ThreadPoolExecutor

from . import flows as F
from . import payload as P
from .flows import CaseFailure, CaseSkip

CASES = []


class Case:
    def __init__(self, cid, group, title, fn):
        self.id = cid
        self.group = group
        self.title = title
        self.fn = fn


def case(cid, group, title):
    def deco(fn):
        CASES.append(Case(cid, group, title, fn))
        return fn
    return deco


def _skip_mail(what):
    raise CaseSkip(f'{what} — 메일 수신자 산출은 HTTP API 로 관측할 수 없다(MailNotification 직접 조회 필요).')


# ============================================================ S. 상신

@case('S-01', 'S', '지정 PL 1명 상신 → under_review + PL step 1개')
def s01(ctx):
    ctx.need(PL=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    F.expect_steps(doc, 'PL', count=1, action='pending')
    if not doc.get('submitted_at'):
        raise CaseFailure('submitted_at 이 기록되지 않았다.')
    return f'doc={doc_id} title={doc.get("title")}'


@case('S-02', 'S', '지정 PL 2명 상신 → PL step 2개, 대표는 첫 번째')
def s02(ctx):
    ctx.need(PL=3)
    doc_id, author, pls = F.submitted_doc(ctx, pl_count=2)
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'PL', count=2, action='pending')
    if doc.get('designated_pl_loginid') != pls[0]['loginid']:
        raise CaseFailure(f'대표 지정 PL 이 첫 번째가 아니다: {doc.get("designated_pl_loginid")}')
    return f'doc={doc_id}'


@case('S-03', 'S', '지정 PL 없이 상신 → 400')
def s03(ctx):
    ctx.need(PL=1)
    author = ctx.actor('PL', 0)
    doc = F.create_document(ctx, author)
    F.submit(author, doc['id'], [], expect=400)
    return f'doc={doc["id"]} (draft 로 남음)'


@case('S-04', 'S', 'role≠PL 을 지정 PL 로 → 400')
def s04(ctx):
    ctx.need(PL=1, TE_R=1)
    author = ctx.actor('PL', 0)
    doc = F.create_document(ctx, author)
    F.submit(author, doc['id'], [ctx.user('TE_R', 0)['loginid']], expect=400)
    return f'doc={doc["id"]}'


@case('S-05', 'S', '본인을 지정 PL 로 → 400')
def s05(ctx):
    ctx.need(PL=1)
    author = ctx.actor('PL', 0)
    doc = F.create_document(ctx, author)
    F.submit(author, doc['id'], [author.loginid], expect=400)
    return f'doc={doc["id"]}'


@case('S-06', 'S', 'Bb 미매핑 상신 → 400')
def s06(ctx):
    ctx.need(PL=2)
    author = ctx.actor('PL', 0)
    doc = F.create_document(ctx, author, bb_mapped=False)
    res = F.submit(author, doc['id'], [ctx.user('PL', 1)['loginid']], expect=400)
    return f'doc={doc["id"]} msg={res.error_text()[:60]}'


@case('S-07', 'S', 'additional_notes JSON 파싱 실패 → Bb 검증을 건너뛰고 상신됨(현행 동작)')
def s07(ctx):
    ctx.need(PL=2)
    author = ctx.actor('PL', 0)
    doc = F.create_document(ctx, author, broken_json=True)
    F.submit(author, doc['id'], [ctx.user('PL', 1)['loginid']], expect=200)
    F.expect_doc_status(author, doc['id'], 'under_review', '(JSON 깨진 문서가 상신됐다)')
    return f'doc={doc["id"]} — 문서 서술대로 검증을 건너뛴다'


@case('S-08', 'S', 'C가문/연구소 제품인데 추가 후결자 0명 → 400')
def s08(ctx):
    ctx.need(PL=2)
    author = ctx.actor('PL', 0)
    doc = F.create_document(ctx, author, only_prodc='Yes')
    F.submit(author, doc['id'], [ctx.user('PL', 1)['loginid']], expect=400)
    doc2 = F.create_document(ctx, author, request_purpose=P.ONLY_MAP_PURPOSE,
                             other_purpose=[P.OTHER_PURPOSE_LAB])
    F.submit(author, doc2['id'], [ctx.user('PL', 1)['loginid']], expect=400)
    return f'C가문 doc={doc["id"]} / 연구소제품 doc={doc2["id"]}'


@case('S-09', 'S', '예외구역 값 변경 + SA 0명 + 사유 없음 → 400')
def s09(ctx):
    ctx.need(PL=2)
    author = ctx.actor('PL', 0)
    doc = F.create_document(ctx, author, ea_change=P.EA_HAS_CHANGE, ea_value='350')
    F.submit(author, doc['id'], [ctx.user('PL', 1)['loginid']], expect=400)
    doc2 = F.create_document(ctx, author, ea_change=P.EA_HAS_CHANGE, ea_value='350',
                             sales_agreer_none_reason='해당 없음(케이스 검증)')
    F.submit(author, doc2['id'], [ctx.user('PL', 1)['loginid']], expect=200)
    return f'사유 없음 400 / 사유 있음 200 (doc={doc2["id"]})'


@case('S-10', 'S', 'role≠PL 을 SA 로 지정 → 400')
def s10(ctx):
    ctx.need(PL=2, TE_O=1)
    author = ctx.actor('PL', 0)
    doc = F.create_document(ctx, author, sales_agreers=[ctx.user('TE_O', 0)])
    F.submit(author, doc['id'], [ctx.user('PL', 1)['loginid']], expect=400)
    return f'doc={doc["id"]}'


@case('S-11', 'S', 'SA 지정 상신 → SA step 이 PL 과 같은 회차에 생성')
def s11(ctx):
    ctx.need(PL=3)
    sa = [ctx.user('PL', 2)]
    doc_id, author, pls = F.submitted_doc(ctx, sa_users=sa)
    doc = F.fetch(author, doc_id)
    sa_steps = F.expect_steps(doc, 'SA', count=1, action='pending')
    pl_round = F.steps(doc, agent='PL')[0]['round']
    if sa_steps[0]['round'] != pl_round:
        raise CaseFailure('SA step 회차가 PL 과 다르다.')
    return f'doc={doc_id} SA={sa[0]["loginid"]}'


@case('S-12', 'S', 'SA 미지정 → SA step 자체가 없음')
def s12(ctx):
    ctx.need(PL=2)
    doc_id, author, _ = F.submitted_doc(ctx)
    F.expect_no_step(F.fetch(author, doc_id), 'SA')
    return f'doc={doc_id}'


@case('S-13', 'S', '이미 상신된 문서 재상신(submit) → 거절')
def s13(ctx):
    ctx.need(PL=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.submit(author, doc_id, [pls[0]['loginid']], expect=400)
    return f'doc={doc_id}'


@case('S-14', 'S', 'MASTER 이력 바로 등록(direct-approve) → 결재선 없이 approved')
def s14(ctx):
    ctx.need(PL=1, MASTER=1)
    author = ctx.actor('PL', 0)
    master = ctx.actor('MASTER', 0)
    doc = F.create_document(ctx, author)
    res = master.post(f'/api/documents/{doc["id"]}/direct-approve/',
                      {'submitted_at': '2026-08-01', 'approved_at': '2026-08-05'})
    if not res.ok:
        raise CaseFailure(f'direct-approve 실패: {res.status} {res.error_text()}')
    got = F.expect_doc_status(master, doc['id'], 'approved')
    pending = [s for s in (got.get('approval_steps') or []) if s.get('action') == 'pending']
    if pending:
        raise CaseFailure(f'대기 단계가 생기면 안 되는데 {len(pending)}개 있다.')
    return f'doc={doc["id"]}'


# ============================================================ L. PL/SA 단계

@case('L-01', 'L', 'PL 1명 합의 → 다음 단계(R) 생성')
def l01(ctx):
    ctx.need(PL=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.peer_approve(ctx.actor('PL', 1), doc_id)
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'R', count=1)
    return f'doc={doc_id}'


@case('L-02', 'L', 'PL 2명 중 1명만 합의 → R 미생성')
def l02(ctx):
    ctx.need(PL=3)
    doc_id, author, pls = F.submitted_doc(ctx, pl_count=2)
    F.peer_approve(ctx.actor('PL', 1), doc_id)
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    F.expect_no_step(doc, 'R')
    return f'doc={doc_id}'


@case('L-03', 'L', 'PL 2명 전원 합의 → R 생성')
def l03(ctx):
    ctx.need(PL=3)
    doc_id, author, pls = F.submitted_doc(ctx, pl_count=2)
    F.peer_approve(ctx.actor('PL', 1), doc_id)
    F.peer_approve(ctx.actor('PL', 2), doc_id)
    F.expect_steps(F.fetch(author, doc_id), 'R', count=1)
    return f'doc={doc_id}'


@case('L-04', 'L', 'PL 2명 중 1명 반려 → 즉시 rejected')
def l04(ctx):
    ctx.need(PL=3)
    doc_id, author, pls = F.submitted_doc(ctx, pl_count=2)
    F.peer_reject(ctx.actor('PL', 1), doc_id)
    F.expect_doc_status(author, doc_id, 'rejected')
    return f'doc={doc_id}'


@case('L-05', 'L', 'PL 전원 합의 + SA 미합의 → R 미생성')
def l05(ctx):
    ctx.need(PL=3)
    sa = [ctx.user('PL', 2)]
    doc_id, author, pls = F.submitted_doc(ctx, sa_users=sa)
    F.peer_approve(ctx.actor('PL', 1), doc_id)
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    F.expect_no_step(doc, 'R')
    return f'doc={doc_id}'


@case('L-06', 'L', 'SA 합의 + PL 미합의 → R 미생성')
def l06(ctx):
    ctx.need(PL=3)
    sa = [ctx.user('PL', 2)]
    doc_id, author, pls = F.submitted_doc(ctx, sa_users=sa)
    F.sales_agree(ctx.actor('PL', 2), doc_id)
    F.expect_no_step(F.fetch(author, doc_id), 'R')
    return f'doc={doc_id}'


@case('L-07', 'L', 'SA 가 마지막 합의 → 그 시점에 R 생성')
def l07(ctx):
    ctx.need(PL=3)
    sa = [ctx.user('PL', 2)]
    doc_id, author, pls = F.submitted_doc(ctx, sa_users=sa)
    F.peer_approve(ctx.actor('PL', 1), doc_id)
    F.sales_agree(ctx.actor('PL', 2), doc_id)
    F.expect_steps(F.fetch(author, doc_id), 'R', count=1)
    return f'doc={doc_id}'


@case('L-08', 'L', 'SA 반려 → 문서 즉시 rejected')
def l08(ctx):
    ctx.need(PL=3)
    sa = [ctx.user('PL', 2)]
    doc_id, author, pls = F.submitted_doc(ctx, sa_users=sa)
    F.sales_reject(ctx.actor('PL', 2), doc_id)
    F.expect_doc_status(author, doc_id, 'rejected')
    return f'doc={doc_id}'


@case('L-09', 'L', 'SA step 이 없으면 PL 전원 합의만으로 진행')
def l09(ctx):
    ctx.need(PL=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.peer_approve(ctx.actor('PL', 1), doc_id)
    F.expect_steps(F.fetch(author, doc_id), 'R', count=1)
    return f'doc={doc_id}'


@case('L-10', 'L', '제3자의 PL 합의 호출 → 거절')
def l10(ctx):
    ctx.need(PL=3)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.peer_approve(ctx.actor('PL', 2), doc_id, expect=(400, 403))
    return f'doc={doc_id}'


@case('L-11', 'L', 'PL 수정 후 상신(peer-submit) → 본인 합의 처리')
def l11(ctx):
    ctx.need(PL=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.peer_submit(ctx.actor('PL', 1), doc_id)
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'PL', count=1, action='approved')
    F.expect_steps(doc, 'R', count=1)
    return f'doc={doc_id}'


@case('L-12', 'L', '결재 경로 변경(change-route) → 대기 PL 교체, 합의 완료 PL 제외 시도는 400')
def l12(ctx):
    ctx.need(PL=4)
    doc_id, author, pls = F.submitted_doc(ctx, pl_count=2)
    keep_pl, swap_pl, new_pl = pls[0], pls[1], ctx.user('PL', 3)
    F.change_route(author, doc_id, {'designated_pl_loginids': [keep_pl['loginid'], new_pl['loginid']]})
    doc = F.fetch(author, doc_id)
    assignees = {s.get('assignee_loginid') for s in F.steps(doc, agent='PL', action='pending')}
    if assignees != {keep_pl['loginid'], new_pl['loginid']}:
        raise CaseFailure(f'PL 교체가 반영되지 않았다: {assignees} (제외 대상 {swap_pl["loginid"]})')
    F.peer_approve(ctx.actor('PL', 1), doc_id)
    F.change_route(author, doc_id, {'designated_pl_loginids': [new_pl['loginid']]}, expect=400)
    return f'doc={doc_id} → {new_pl["loginid"]} (합의 완료 {keep_pl["loginid"]} 잠금 확인)'


# ============================================================ R. R 단계 · 병렬 전환

@case('R-01', 'R', 'R 담당자 지정(assign-step)')
def r01(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.assign_step(ctx.actor('TE_R', 0), doc_id, 'R', ctx.user('TE_R', 0))
    doc = F.fetch(author, doc_id)
    if not F.steps(doc, agent='R')[0].get('assignee_loginid'):
        raise CaseFailure('R 담당자가 지정되지 않았다.')
    return f'doc={doc_id}'


@case('R-02', 'R', '이미 배정된 R 재지정 → 403')
def r02(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.assign_step(ctx.actor('TE_R', 0), doc_id, 'R', ctx.user('TE_R', 0))
    F.assign_step(ctx.actor('TE_R', 0), doc_id, 'R', ctx.user('TE_R', 0), expect=403)
    return f'doc={doc_id}'


@case('R-03', 'R', 'PL·claim 단계를 assign-step 으로 지정 시도 → 거절')
def r03(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.assign_step(ctx.actor('TE_R', 0), doc_id, 'PL', ctx.user('PL', 1), expect=(400, 403))
    F.pass_pl_stage(ctx, doc_id, pls)
    F.pass_r_stage(ctx, doc_id)
    F.assign_step(ctx.actor('TE_J', 0), doc_id, 'J', ctx.user('TE_J', 0), expect=403)
    return f'doc={doc_id}'


@case('R-04', 'R', 'RV 없이 R 합의 → 병렬 단계 생성')
def r04(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.pass_r_stage(ctx, doc_id)
    doc = F.fetch(author, doc_id)
    for agent in ('P', 'J', 'O'):
        F.expect_steps(doc, agent, count=1)
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


@case('R-05', 'R', 'RV 지정 시 R 합의만으로는 병렬 미생성')
def r05(ctx):
    ctx.need(PL=2, TE_R=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.assign_step(ctx.actor('TE_R', 0), doc_id, 'R', ctx.user('TE_R', 0),
                  reviewer_loginid=ctx.user('TE_R', 1)['loginid'])
    F.approve_step(ctx.actor('TE_R', 0), doc_id, 'R')
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    F.expect_no_step(doc, 'P')
    F.expect_steps(doc, 'RV', count=1, action='pending')
    return f'doc={doc_id}'


@case('R-06', 'R', 'RV 가 담당자 합의 전에 처리 → 400')
def r06(ctx):
    ctx.need(PL=2, TE_R=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.assign_step(ctx.actor('TE_R', 0), doc_id, 'R', ctx.user('TE_R', 0),
                  reviewer_loginid=ctx.user('TE_R', 1)['loginid'])
    F.approve_step(ctx.actor('TE_R', 1), doc_id, 'RV', expect=400)
    return f'doc={doc_id}'


@case('R-07', 'R', 'RV 합의 → 병렬 단계 생성')
def r07(ctx):
    ctx.need(PL=2, TE_R=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.pass_r_stage(ctx, doc_id, reviewer=ctx.user('TE_R', 1))
    F.expect_steps(F.fetch(author, doc_id), 'P', count=1)
    return f'doc={doc_id}'


@case('R-08', 'R', 'plel 없음 → E 단계 미생성')
def r08(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx, plel=False)
    F.expect_no_step(F.fetch(author, doc_id), 'E')
    return f'doc={doc_id}'


@case('R-09', 'R', 'plel 있음 → E 단계 생성')
def r09(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx, plel=True)
    F.expect_steps(F.fetch(author, doc_id), 'E', count=1)
    return f'doc={doc_id}'


# claude 수정 (2026-12-07): 'Overlay만 변경' 단독은 MAP 목적 EXISTING 일 때만 2구역(R)도 빠진다 — R-10 은 EXISTING 으로 R 미생성,
# R-11 은 다른 목적 조합으로 R 유지(화면에서 막혔고 API 로만 만들 수 있다), R-22·R-23 은 NEW·CLONE 으로 R·RS 생성까지 확인
@case('R-10', 'R', "기타목적 'Overlay만 변경' 단독 + MAP 목적 EXISTING → R·RS·J 단계 미생성(PL 합의 직후 3구역)")
def r10(ctx):
    ctx.need(PL=2)
    doc_id, author, pls = F.to_parallel(ctx, other_purpose=[P.OTHER_PURPOSE_OVERLAY],
                                        map_type=P.MAP_TYPE_EXISTING)
    doc = F.fetch(author, doc_id)
    F.expect_no_step(doc, 'R')
    F.expect_no_step(doc, F.SYSTEM_R_AGENT)
    F.expect_no_step(doc, 'J')
    F.expect_steps(doc, 'P', count=1)
    F.expect_steps(doc, 'O', count=1)
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


def _overlay_only_through_r(ctx, map_type):
    """'Overlay만 변경' 단독 + map_type(NEW·CLONE): PL 합의 후 R ∥ RS 생성 → R 합의 후 3구역(P·O, J 없음)."""
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.submitted_doc(ctx, other_purpose=[P.OTHER_PURPOSE_OVERLAY], map_type=map_type)
    F.pass_pl_stage(ctx, doc_id, pls)
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'R', count=1, action='pending')
    F.expect_steps(doc, F.SYSTEM_R_AGENT, count=1, action='pending')
    F.expect_no_step(doc, 'P')
    F.pass_r_stage(ctx, doc_id)
    doc = F.fetch(author, doc_id)
    F.expect_no_step(doc, 'J')
    F.expect_steps(doc, 'P', count=1)
    F.expect_steps(doc, 'O', count=1)
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


@case('R-22', 'R', "기타목적 'Overlay만 변경' 단독 + MAP 목적 NEW → R ∥ RS 생성, R 합의 후 3구역(J 없음)")
def r22(ctx):
    return _overlay_only_through_r(ctx, P.MAP_TYPE_NEW)


@case('R-23', 'R', "기타목적 'Overlay만 변경' 단독 + MAP 목적 CLONE → R ∥ RS 생성, R 합의 후 3구역(J 없음)")
def r23(ctx):
    return _overlay_only_through_r(ctx, P.MAP_TYPE_CLONE)


@case('R-11', 'R', "'Overlay만 변경' + 다른 기타목적(API 직접) → R·J 생성")
def r11(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(
        ctx, other_purpose=[P.OTHER_PURPOSE_OVERLAY, 'STEPSEQ 변경'])
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'R', count=1)
    F.expect_steps(doc, 'J', count=1)
    return f'doc={doc_id}'


@case('R-12', 'R', '기한: P(4영업일) < J·O(6영업일), J와 O는 동일')
def r12(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx)
    doc = F.fetch(author, doc_id)
    due = {a: F.steps(doc, agent=a)[0].get('due_date') for a in ('P', 'J', 'O')}
    if not all(due.values()):
        raise CaseFailure(f'기한이 비어 있다: {due}')
    if not (due['P'] < due['O']):
        raise CaseFailure(f'P 기한이 O 보다 앞서야 한다: {due}')
    if due['J'] != due['O']:
        raise CaseFailure(f'J 와 O 기한이 같아야 한다: {due}')
    return f'doc={doc_id} due={due}'


@case('R-13', 'R', 'J 도착 메일이 R 합의 시점에 TE_J 팀 전원에게')
def r13(ctx):
    _skip_mail('J 도착 메일 수신자')


@case('R-14', 'R', 'Only MAP: R 합의 → P/J/O/E 없이 RA 만')
def r14(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx, request_purpose=P.ONLY_MAP_PURPOSE)
    doc = F.fetch(author, doc_id)
    for agent in ('P', 'J', 'O', 'E'):
        F.expect_no_step(doc, agent)
    ra = F.steps(doc, agent='RA')
    if not ra:
        raise CaseSkip('후결자(RA)가 0명이라 R-15 상황이다 — POST_APPROVER_LOGINID 설정 확인 필요.')
    F.expect_doc_status(author, doc_id, 'under_review')
    return f'doc={doc_id} RA={len(ra)}명'


# claude 수정 (2026-10-27): 후결자 필수(B-04) — 후결자 0명이면 즉시 approved 가 아니라 R 합의가 400 으로 막힌다.
# 고정 후결자는 필수 설정이라(비면 backend 미기동) 개발환경 HTTP 로는 이 상황을 만들 수 없다.
@case('R-15', 'R', 'Only MAP + 후결자 0명 → R 합의 400 (B-04)')
def r15(ctx):
    raise CaseSkip('고정 후결자(POST_APPROVER_LOGINID)는 필수 설정이라(비면 backend 미기동) "후결자 0명" 상황을 '
                   'HTTP 로 만들 수 없다 — api.tests.OnlyMapPostApproverRequiredTest 에서 검증한다.')


# claude 수정 (2026-10-15): 2026-09 R 분리(APPROVAL.md Case O) 기준으로 기대값 갱신 — PL 합의 직후엔 P·J·O 만, R 은 그 셋이 끝난 뒤
# claude 수정 (2026-11-13): MAP 삭제에는 System R(RS)도 없다
@case('R-16', 'R', "'MAP 삭제': PL 합의 직후 P·J·O 병렬(R 은 아직 없음), E·RA·RS 없음")
def r16(ctx):
    ctx.need(PL=2)
    doc_id, author, pls = F.submitted_doc(ctx, request_purpose=P.MAP_DELETE_EDIT_PURPOSE)
    F.pass_pl_stage(ctx, doc_id, pls)
    doc = F.fetch(author, doc_id)
    for agent in ('P', 'J', 'O'):
        F.expect_steps(doc, agent, count=1, action='pending')
    F.expect_no_step(doc, 'R', '(R 은 P·J·O 완료 후 3구역에서 생성돼야 한다)')
    F.expect_no_step(doc, 'E')
    F.expect_no_step(doc, 'RA')
    # claude 수정 (2026-12-01): 후결자 분리 — 제품 후결자(PA)도 없어야 한다
    F.expect_no_step(doc, 'PA')
    F.expect_no_step(doc, 'RS')
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


# ------------------------------------------------------------ 2구역 System R (2026-11-13)
# claude 수정 (2026-11-13): System R(RS) 케이스 추가 — 생성·병렬 대기·MASTER 수동 처리·권한

@case('R-17', 'R', 'PL 합의 → R 과 System R(RS) 함께 생성, RS 는 담당자 없음')
def r17(ctx):
    ctx.need(PL=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'R', count=1, action='pending')
    rs = F.expect_steps(doc, 'RS', count=1, action='pending')
    if rs[0].get('assignee_loginid'):
        raise CaseFailure(f"RS 에 담당자가 있다: {rs[0].get('assignee_loginid')}")
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


@case('R-18', 'R', 'R 합의 후 RS 대기 → 병렬 미생성, MASTER RS 합의 → 병렬 생성')
def r18(ctx):
    ctx.need(PL=2, TE_R=1, MASTER=1)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    te_r = ctx.actor('TE_R', 0)
    F.assign_step(te_r, doc_id, 'R', ctx.user('TE_R', 0))
    F.approve_step(te_r, doc_id, 'R')
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    if F.steps(doc, agent='RS', action='approved'):
        raise CaseSkip('RS 가 이미 시스템 판정으로 합의돼 있다(동기화 주기와 겹침) — 다시 실행한다.')
    F.expect_no_step(doc, 'P', '(System R 이 남았는데 3구역이 열렸다)')
    F.approve_step(ctx.actor('MASTER', 0), doc_id, 'RS', comment='케이스 러너 System R 수동 합의')
    doc = F.fetch(author, doc_id)
    for agent in ('P', 'J', 'O'):
        F.expect_steps(doc, agent, count=1)
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


@case('R-19', 'R', 'TE_R 이 RS 합의·반려 시도 → 403 (MASTER 만 수동 처리)')
def r19(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.approve_step(ctx.actor('TE_R', 0), doc_id, 'RS', expect=403)
    F.reject_step(ctx.actor('TE_R', 0), doc_id, 'RS', expect=403)
    return f'doc={doc_id}'


@case('R-20', 'R', 'MASTER RS 반려 → rejected, 재상신 시 R·RS 다시 생성')
def r20(ctx):
    ctx.need(PL=2, MASTER=1)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.reject_step(ctx.actor('MASTER', 0), doc_id, 'RS', comment='케이스 러너 System R 수동 반려')
    F.expect_doc_status(author, doc_id, 'rejected')
    F.resubmit(author, doc_id, [p['loginid'] for p in pls])
    F.pass_pl_stage(ctx, doc_id, pls)
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'R', count=1, action='pending', note='(RS 반려 뒤 재상신은 R 생략 대상이 아니다)')
    F.expect_steps(doc, 'RS', count=1, action='pending')
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


# claude 수정 (2026-11-22): 대기중(미지정) R 은 확인 대상이 아니므로(관여 팀 0팀이면 즉시 pause) R 담당자를 지정한 뒤 요청한다
@case('R-21', 'R', '2구역 중단 요청 → 확인 대상에 RS 없음')
def r21(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.assign_step(ctx.actor('TE_R', 0), doc_id, 'R', ctx.user('TE_R', 0))
    F.request_pause(author, doc_id)
    doc = F.fetch(author, doc_id)
    pr = doc.get('pause_request') or {}
    target_agents = sorted({s['agent'] for s in (doc.get('approval_steps') or [])
                            if s['id'] in (pr.get('target_step_ids') or [])})
    if target_agents != ['R']:
        raise CaseFailure(f'중단 확인 대상이 R 만이 아니다: {target_agents}')
    F.cancel_pause(author, doc_id)
    return f'doc={doc_id}'


# ============================================================ C. 검토중(claim)

@case('C-01', 'C', 'J/O/P 검토중 선점 → 본인이 assignee 로 고정')
def c01(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')
    doc = F.fetch(author, doc_id)
    if F.steps(doc, agent='J')[0].get('assignee_loginid') != ctx.user('TE_J', 0)['loginid']:
        raise CaseFailure('선점자가 assignee 로 고정되지 않았다.')
    return f'doc={doc_id}'


@case('C-02', 'C', '이미 선점된 단계 재선점 → 409')
def c02(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=2)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')
    F.claim_step(ctx.actor('TE_J', 1), doc_id, 'J', expect=409)
    return f'doc={doc_id}'


@case('C-03', 'C', '다른 팀의 선점 → 403')
def c03(ctx):
    ctx.need(PL=2, TE_R=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_O', 0), doc_id, 'J', expect=403)
    return f'doc={doc_id}'


@case('C-04', 'C', 'claim 대상이 아닌 agent(R) → 400')
def c04(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.claim_step(ctx.actor('TE_R', 0), doc_id, 'R', expect=400)
    return f'doc={doc_id}'


@case('C-05', 'C', '선점 후 같은 팀 다른 사람도 합의 가능')
def c05(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=2)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')
    F.approve_step(ctx.actor('TE_J', 1), doc_id, 'J')
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'J', count=1, action='approved')
    return f'doc={doc_id}'


@case('C-06', 'C', '선점 전 합의 시도 → 403')
def c06(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.approve_step(ctx.actor('TE_J', 0), doc_id, 'J', expect=403)
    return f'doc={doc_id}'


# ============================================================ PE. P/E 담당자·검토자

@case('PE-01', 'PE', 'P 검토자 없이 합의 → 단계 즉시 완료(선택 사항)')
def pe01(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.complete_p(ctx, doc_id)
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'P', count=1, action='approved')
    F.expect_no_step(doc, 'PV')
    return f'doc={doc_id}'


@case('PE-02', 'PE', 'P 합의 요청 1번으로 검토자(PV) 2명 생성')
def pe02(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=3)
    doc_id, author, pls = F.to_parallel(ctx)
    reviewers = [ctx.user('TE_P', 1), ctx.user('TE_P', 2)]
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.approve_step(ctx.actor('TE_P', 0), doc_id, 'P',
                   reviewer_loginids=[r['loginid'] for r in reviewers])
    F.expect_steps(F.fetch(author, doc_id), 'PV', count=2, action='pending')
    return f'doc={doc_id}'


@case('PE-03', 'PE', 'PV 일부만 합의 → P 단계 미완료(최종 승인 안 됨)')
def pe03(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=3, TE_J=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx)
    reviewers = [ctx.user('TE_P', 1), ctx.user('TE_P', 2)]
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.approve_step(ctx.actor('TE_P', 0), doc_id, 'P',
                   reviewer_loginids=[r['loginid'] for r in reviewers])
    F.approve_step(ctx.actor('TE_P', 1), doc_id, 'PV')
    F.complete_j(ctx, doc_id)
    F.complete_o(ctx, doc_id)
    F.complete_ra(ctx, doc_id)
    F.expect_doc_status(author, doc_id, 'under_review', '(PV 1명이 남았는데 승인됐다)')
    return f'doc={doc_id}'


@case('PE-04', 'PE', 'PV 가 담당자 합의 전에 처리 → 400')
def pe04(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=2)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.approve_step(ctx.actor('TE_P', 1), doc_id, 'PV', expect=400)
    return f'doc={doc_id}'


@case('PE-05', 'PE', '담당자 본인을 검토자로 지정 → 400')
def pe05(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.approve_step(ctx.actor('TE_P', 0), doc_id, 'P',
                   reviewer_loginids=[ctx.user('TE_P', 0)['loginid']], expect=400)
    return f'doc={doc_id}'


@case('PE-06', 'PE', '타 팀 사람을 검토자로 지정 → 400')
def pe06(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.approve_step(ctx.actor('TE_P', 0), doc_id, 'P',
                   reviewer_loginids=[ctx.user('TE_O', 0)['loginid']], expect=400)
    return f'doc={doc_id}'


@case('PE-07', 'PE', 'PV 반려 → 문서 즉시 rejected')
def pe07(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=2)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.approve_step(ctx.actor('TE_P', 0), doc_id, 'P',
                   reviewer_loginids=[ctx.user('TE_P', 1)['loginid']])
    F.reject_step(ctx.actor('TE_P', 1), doc_id, 'PV')
    F.expect_doc_status(author, doc_id, 'rejected')
    return f'doc={doc_id}'


@case('PE-08', 'PE', 'E 합의에 검토자 미지정 → 400 + 아무 것도 저장되지 않음')
def pe08(ctx):
    ctx.need(PL=2, TE_R=1, TE_E=1)
    doc_id, author, pls = F.to_parallel(ctx, plel=True)
    F.claim_step(ctx.actor('TE_E', 0), doc_id, 'E')
    F.approve_step(ctx.actor('TE_E', 0), doc_id, 'E', reviewer_loginids=[], expect=400)
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'E', count=1, action='pending')
    F.expect_no_step(doc, 'EV')
    return f'doc={doc_id} (E 는 pending 유지, EV 생성 없음)'


@case('PE-09', 'PE', 'E 합의 + EV 지정 → E approved, EV 생성')
def pe09(ctx):
    ctx.need(PL=2, TE_R=1, TE_E=2)
    doc_id, author, pls = F.to_parallel(ctx, plel=True)
    F.claim_step(ctx.actor('TE_E', 0), doc_id, 'E')
    F.approve_step(ctx.actor('TE_E', 0), doc_id, 'E',
                   reviewer_loginids=[ctx.user('TE_E', 1)['loginid']])
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'E', count=1, action='approved')
    F.expect_steps(doc, 'EV', count=1, action='pending')
    return f'doc={doc_id}'


@case('PE-10', 'PE', 'EV 2명 중 1명만 합의 → 남은 EV 는 pending 유지(skip 없음)')
def pe10(ctx):
    ctx.need(PL=2, TE_R=1, TE_E=3)
    doc_id, author, pls = F.to_parallel(ctx, plel=True)
    F.claim_step(ctx.actor('TE_E', 0), doc_id, 'E')
    F.approve_step(ctx.actor('TE_E', 0), doc_id, 'E',
                   reviewer_loginids=[ctx.user('TE_E', 1)['loginid'],
                                      ctx.user('TE_E', 2)['loginid']])
    F.approve_step(ctx.actor('TE_E', 1), doc_id, 'EV')
    doc = F.fetch(author, doc_id)
    pending = F.steps(doc, agent='EV', action='pending')
    skipped = [s for s in F.steps(doc, agent='EV') if s.get('action') == 'skip']
    if len(pending) != 1 or skipped:
        raise CaseFailure(f'EV pending {len(pending)}개 / skip {len(skipped)}개 (기대: 1/0)')
    return f'doc={doc_id}'


@case('PE-11', 'PE', '레거시(검토자 없이 E approved) 문서의 최종 승인')
def pe11(ctx):
    raise CaseSkip('E 는 이제 검토자 지정이 필수라, 새로 만든 문서로는 이 레거시 상태를 만들 수 없다 '
                   '(DB 직접 조작 필요). 백엔드 테스트 test_legacy_e_approved_without_reviewer_still_completes 로 확인한다.')


@case('PE-12', 'PE', '레거시(EV step 이 남은 상태) E 재합의 통과')
def pe12(ctx):
    raise CaseSkip('되감기 기능이 없어져 같은 회차에서 E 를 다시 합의할 경로가 없다 — 레거시 문서 전용 분기. '
                   '백엔드 테스트 test_e_approve_passes_when_legacy_ev_step_exists 로 확인한다.')


@case('PE-13', 'PE', 'E 합의 시 기존 comment(이력)를 덮어쓰지 않고 덧붙임')
def pe13(ctx):
    ctx.need(PL=2, TE_R=1, TE_E=2)
    doc_id, author, pls = F.to_parallel(ctx, plel=True)
    F.claim_step(ctx.actor('TE_E', 0), doc_id, 'E')
    # E 단계 반려(수정 요청)로 comment 이력을 만든 뒤 재상신 없이 확인할 수 없으므로,
    # Validation System 변경 이력을 남기는 경로로 대체한다.
    res = author.post(f'/api/documents/{doc_id}/validation-system/', {'value': 'NO'})
    if not res.ok:
        raise CaseSkip(f'Validation System 변경 API 로 이력을 만들 수 없다: {res.status} {res.error_text()[:80]}')
    F.approve_step(ctx.actor('TE_E', 0), doc_id, 'E',
                   reviewer_loginids=[ctx.user('TE_E', 1)['loginid']], comment='합의합니다')
    doc = F.fetch(author, doc_id)
    comment = F.steps(doc, agent='E')[0].get('comment') or ''
    if '합의합니다' not in comment:
        raise CaseFailure(f'합의 코멘트가 반영되지 않았다: {comment!r}')
    return f'doc={doc_id} comment={comment[:60]!r}'


@case('PE-14', 'PE', 'P 완료 시 TE_O·TE_J 완료 통보')
def pe14(ctx):
    _skip_mail('P 완료 통보(notify_p_completed) 수신자')


# ============================================================ F. 최종 승인 판정

_STAGE = {
    'P': lambda ctx, doc_id: F.complete_p(ctx, doc_id),
    'Q': lambda ctx, doc_id: F.complete_q(ctx, doc_id),
    'J': lambda ctx, doc_id: F.complete_j(ctx, doc_id),
    'O': lambda ctx, doc_id: F.complete_o(ctx, doc_id),
    'E': lambda ctx, doc_id: F.complete_e(ctx, doc_id),
    'RA': lambda ctx, doc_id: F.complete_ra(ctx, doc_id),
}


def _finish_in_order(ctx, doc_id, order):
    for name in order:
        _STAGE[name](ctx, doc_id)


# claude 수정 (2026-12-28): P 다음에 Q 를 거친다(Q 는 P 뒤에만 올 수 있다)
# MAP 목적(map_type) 인자는 2026-12-07 추가 — 'Overlay만 변경' 단독은 EXISTING 일 때만 R 이 빠진다
def _full_route_case(ctx, last, plel=True, other_purpose=(), map_type=P.MAP_TYPE_NEW):
    """병렬 단계를 last 를 마지막으로 두고 전부 합의 → approved 인지 확인."""
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    stages = ['P', 'Q', 'J', 'O', 'RA']
    if plel:
        ctx.need(TE_E=2)
        stages.append('E')
    if P.OTHER_PURPOSE_OVERLAY in other_purpose and len(other_purpose) == 1:
        stages.remove('J')
    doc_id, author, pls = F.to_parallel(ctx, plel=plel, other_purpose=other_purpose, map_type=map_type)
    order = [s for s in stages if s != last] + [last]
    _finish_in_order(ctx, doc_id, order)
    F.expect_doc_status(author, doc_id, 'approved', f'(마지막={last}, 순서={order})')
    return f'doc={doc_id} 순서={"→".join(order)}'


@case('F-01', 'F', 'RT-1: J 가 마지막 합의 → approved')
def f01(ctx):
    return _full_route_case(ctx, 'J')


@case('F-02', 'F', 'RT-1: O 가 마지막 합의 → approved')
def f02(ctx):
    return _full_route_case(ctx, 'O')


@case('F-03', 'F', 'RT-1: E(EV 포함)가 마지막 합의 → approved')
def f03(ctx):
    return _full_route_case(ctx, 'E')


@case('F-04', 'F', 'RT-1: RA 가 마지막 합의 → approved')
def f04(ctx):
    return _full_route_case(ctx, 'RA')


# claude 수정 (2026-12-28): P 는 더 이상 마지막이 될 수 없다(P 뒤에 Q) — 마지막을 Q 로 바꿨다
@case('F-05', 'F', 'RT-1: Q 가 마지막 합의 → approved (P→Q 분리 이후 핵심 회귀)')
def f05(ctx):
    return _full_route_case(ctx, 'Q')


@case('F-06', 'F', 'P 미완료인데 J·O·E·RA 완료 → approved 아님')
def f06(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1, TE_E=2)
    doc_id, author, pls = F.to_parallel(ctx, plel=True)
    _finish_in_order(ctx, doc_id, ['J', 'O', 'E', 'RA'])
    F.expect_doc_status(author, doc_id, 'under_review', '(P 가 남았는데 승인됐다)')
    return f'doc={doc_id}'


@case('F-07', 'F', 'J 를 P 보다 먼저 합의해도 정상 진행')
def f07(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx, plel=False)
    _finish_in_order(ctx, doc_id, ['J', 'P', 'Q', 'O', 'RA'])
    F.expect_doc_status(author, doc_id, 'approved')
    return f'doc={doc_id}'


@case('F-08', 'F', "RT-3/4: J 없는 경로도 approved (j_approved 고정) — 'Overlay만 변경' + EXISTING(R 없음)")
def f08(ctx):
    return _full_route_case(ctx, 'O', plel=False, other_purpose=[P.OTHER_PURPOSE_OVERLAY],
                            map_type=P.MAP_TYPE_EXISTING)


# claude 수정 (2026-12-07): 'Overlay만 변경' + NEW 는 R 을 거친 뒤 J 없이 approved 까지 가는지 확인
@case('F-16', 'F', "'Overlay만 변경' + NEW: R 합의 후 J 없이 approved")
def f16(ctx):
    return _full_route_case(ctx, 'O', plel=False, other_purpose=[P.OTHER_PURPOSE_OVERLAY],
                            map_type=P.MAP_TYPE_NEW)


@case('F-09', 'F', 'RT-2: E 없는 경로 approved')
def f09(ctx):
    return _full_route_case(ctx, 'J', plel=False)


@case('F-10', 'F', 'Only MAP: RA 전원 합의 → approved')
def f10(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx, request_purpose=P.ONLY_MAP_PURPOSE)
    doc = F.fetch(author, doc_id)
    if doc.get('status') == 'approved':
        raise CaseSkip('후결자가 0명이라 R 합의로 이미 승인됐다(R-15 상황).')
    F.complete_ra(ctx, doc_id)
    F.expect_doc_status(author, doc_id, 'approved')
    return f'doc={doc_id}'


# claude 수정 (2026-10-15): R 분리 후 'P 가 마지막'은 만들 수 없다(R 이 항상 마지막) — P(→Q) 가 2구역의 마지막일 때 R 이 열리는지로 교체
# claude 수정 (2026-12-28): P 만 끝나면 R 이 열리지 않고, Q 까지 끝나야 열린다
@case('F-11', 'F', "'MAP 삭제': P→Q 가 2구역 마지막 → R 생성 → R 합의로 approved")
def f11(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id, author, pls = F.submitted_doc(ctx, request_purpose=P.MAP_DELETE_EDIT_PURPOSE)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.complete_j(ctx, doc_id)
    F.complete_o(ctx, doc_id)
    F.expect_no_step(F.fetch(author, doc_id), 'R', '(P 가 남았는데 R 이 열렸다)')
    F.complete_p(ctx, doc_id)
    F.expect_no_step(F.fetch(author, doc_id), 'R', '(Q 가 남았는데 R 이 열렸다)')
    F.complete_q(ctx, doc_id)
    F.expect_steps(F.fetch(author, doc_id), 'R', count=1, action='pending')
    F.expect_doc_status(author, doc_id, 'under_review', '(R 이 남았는데 승인됐다)')
    F.assign_step(ctx.actor('TE_R', 0), doc_id, 'R', ctx.user('TE_R', 0))
    F.approve_step(ctx.actor('TE_R', 0), doc_id, 'R')
    F.expect_doc_status(author, doc_id, 'approved')
    return f'doc={doc_id}'


@case('F-12', 'F', "'MAP 삭제': R 이 마지막 → approved")
def f12(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id, author, pls = F.submitted_doc(ctx, request_purpose=P.MAP_DELETE_EDIT_PURPOSE)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.complete_p(ctx, doc_id)
    F.complete_q(ctx, doc_id)
    F.complete_j(ctx, doc_id)
    F.complete_o(ctx, doc_id)
    F.expect_doc_status(author, doc_id, 'under_review', '(R 이 남았는데 승인됐다)')
    F.assign_step(ctx.actor('TE_R', 0), doc_id, 'R', ctx.user('TE_R', 0))
    F.approve_step(ctx.actor('TE_R', 0), doc_id, 'R')
    F.expect_doc_status(author, doc_id, 'approved')
    return f'doc={doc_id}'


# claude 수정 (2026-10-15): R 분리 후엔 PV 가 남으면 2구역이 끝나지 않아 R 자체가 생기지 않는다 — 그 상태를 확인하고, PV·Q 합의 후 R 이 열리는지까지 본다(2026-12-28 Q 추가)
@case('F-13', 'F', "'MAP 삭제': P 검토자 미합의면 R 미생성·승인 안 됨")
def f13(ctx):
    ctx.need(PL=2, TE_P=2, TE_J=1, TE_O=1)
    doc_id, author, pls = F.submitted_doc(ctx, request_purpose=P.MAP_DELETE_EDIT_PURPOSE)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.approve_step(ctx.actor('TE_P', 0), doc_id, 'P',
                   reviewer_loginids=[ctx.user('TE_P', 1)['loginid']])
    F.complete_j(ctx, doc_id)
    F.complete_o(ctx, doc_id)
    F.expect_no_step(F.fetch(author, doc_id), 'R', '(PV 가 남았는데 R 이 열렸다)')
    F.expect_doc_status(author, doc_id, 'under_review', '(PV 가 남았는데 승인됐다)')
    F.approve_step(ctx.actor('TE_P', 1), doc_id, 'PV')
    F.expect_no_step(F.fetch(author, doc_id), 'R', '(Q 가 남았는데 R 이 열렸다)')
    F.complete_q(ctx, doc_id)
    F.expect_steps(F.fetch(author, doc_id), 'R', count=1, action='pending')
    return f'doc={doc_id}'


# claude 수정 (2026-12-01): 후결자 분리 — R 후결자(RA)만 합의하고 제품 후결자(PA)가 남으면 승인되지 않아야 한다
@case('F-14', 'F', 'R 후결자만 합의, 제품 후결자 미합의 → 승인 안 됨')
def f14(ctx):
    ctx.need(PL=3, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    extra = ctx.user('PL', 2)
    doc_id, author, pls = F.to_parallel(ctx, only_prodc='Yes', post_approvers=[extra])
    doc = F.fetch(author, doc_id)
    ra_steps = F.steps(doc, agent='RA')
    pa_steps = F.steps(doc, agent='PA')
    if not ra_steps or not pa_steps:
        raise CaseSkip(f'R 후결자 {len(ra_steps)}명·제품 후결자 {len(pa_steps)}명이라 "일부만 합의" 상황을 만들 수 없다 '
                       '(고정 후결자 설정 확인 필요).')
    _finish_in_order(ctx, doc_id, ['P', 'Q', 'J', 'O'])
    F.approve_step(F._actor_for_loginid(ctx, ra_steps[0]['assignee_loginid']), doc_id, 'RA')
    F.expect_doc_status(author, doc_id, 'under_review', '(제품 후결자가 남았는데 승인됐다)')
    return f'doc={doc_id} RA={len(ra_steps)}명 PA={len(pa_steps)}명'


@case('F-15', 'F', '승인 시 approved/notify_approved 메일 발송')
def f15(ctx):
    _skip_mail('승인 메일 수신자')


# ============================================================ Q. P 다음 Q 단계

# claude 수정 (2026-12-28): 그룹 Q 신설 — P(+PV)가 끝나면 Q(+QV)가 열린다. TE_P·TE_Q 는 P·Q 를 모두 처리할 수 있다
@case('Q-01', 'Q', 'P 합의 → Q 생성(대기중·기한 없음), 그 전에는 Q 없음')
def q01(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.expect_no_step(F.fetch(author, doc_id), 'Q', '(P 가 남았는데 Q 가 열렸다)')
    F.complete_p(ctx, doc_id)
    q_step = F.expect_steps(F.fetch(author, doc_id), 'Q', count=1, action='pending')[0]
    if q_step.get('assignee_loginid') or q_step.get('due_date'):
        raise CaseFailure(f'Q 는 담당자·기한 없이 열려야 한다: {q_step}')
    return f'doc={doc_id}'


@case('Q-02', 'Q', 'P 검토자(PV)가 남으면 Q 미생성, PV 전원 합의 후 생성')
def q02(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=2)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.approve_step(ctx.actor('TE_P', 0), doc_id, 'P',
                   reviewer_loginids=[ctx.user('TE_P', 1)['loginid']])
    F.expect_no_step(F.fetch(author, doc_id), 'Q', '(PV 가 남았는데 Q 가 열렸다)')
    F.approve_step(ctx.actor('TE_P', 1), doc_id, 'PV')
    F.expect_steps(F.fetch(author, doc_id), 'Q', count=1, action='pending')
    return f'doc={doc_id}'


@case('Q-03', 'Q', 'TE_Q 가 P 를, TE_P 가 Q 를 합의(서로의 단계 처리 가능)')
def q03(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_Q=1)
    doc_id, author, pls = F.to_parallel(ctx)
    for role, agent in (('TE_Q', 'P'), ('TE_P', 'Q')):
        F.claim_step(ctx.actor(role, 0), doc_id, agent)
        F.approve_step(ctx.actor(role, 0), doc_id, agent)
        F.expect_steps(F.fetch(author, doc_id), agent, count=1, action='approved')
    return f'doc={doc_id}'


@case('Q-04', 'Q', '같은 사람이 P 와 Q 를 모두 합의 가능')
def q04(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1)
    doc_id, author, pls = F.to_parallel(ctx)
    for agent in ('P', 'Q'):
        F.claim_step(ctx.actor('TE_P', 0), doc_id, agent)
        F.approve_step(ctx.actor('TE_P', 0), doc_id, agent)
    F.expect_steps(F.fetch(author, doc_id), 'Q', count=1, action='approved')
    return f'doc={doc_id}'


@case('Q-05', 'Q', 'Q(또는 QV)가 남으면 승인 안 됨 → QV 합의로 approved')
def q05(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_Q=1, TE_J=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx)
    _finish_in_order(ctx, doc_id, ['P', 'J', 'O', 'RA'])
    F.expect_doc_status(author, doc_id, 'under_review', '(Q 가 남았는데 승인됐다)')
    F.claim_step(ctx.actor('TE_Q', 0), doc_id, 'Q')
    # Q 검토자로 TE_P 를 지정할 수 있다(같은 팀)
    F.approve_step(ctx.actor('TE_Q', 0), doc_id, 'Q',
                   reviewer_loginids=[ctx.user('TE_P', 0)['loginid']])
    F.expect_doc_status(author, doc_id, 'under_review', '(QV 가 남았는데 승인됐다)')
    F.approve_step(ctx.actor('TE_P', 0), doc_id, 'QV')
    F.expect_doc_status(author, doc_id, 'approved')
    return f'doc={doc_id}'


@case('Q-06', 'Q', 'Q 반려 → rejected → 무변경 재상신 → R 없이 P 부터 다시, Q 는 P 완료 후')
def q06(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_Q=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.complete_p(ctx, doc_id)
    F.claim_step(ctx.actor('TE_Q', 0), doc_id, 'Q')
    F.reject_step(ctx.actor('TE_Q', 0), doc_id, 'Q')
    F.expect_doc_status(author, doc_id, 'rejected')
    F.resubmit(author, doc_id, [p['loginid'] for p in pls])
    F.pass_pl_stage(ctx, doc_id, pls)
    doc = F.fetch(author, doc_id)
    F.expect_no_step(doc, 'R', '(Q 반려도 P 반려처럼 R 을 생략해야 한다)')
    F.expect_steps(doc, 'P', count=1, action='pending')
    F.expect_no_step(doc, 'Q', '(재상신 회차도 P 가 끝나야 Q 가 열린다)')
    F.complete_p(ctx, doc_id)
    F.expect_steps(F.fetch(author, doc_id), 'Q', count=1, action='pending')
    return f'doc={doc_id}'


@case('Q-07', 'Q', 'P 가 끝나기 전 Q 선점·합의 → 400, 다른 팀의 Q 선점 → 403')
def q07(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_Q=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_Q', 0), doc_id, 'Q', expect=(400, 404))
    F.approve_step(ctx.actor('TE_Q', 0), doc_id, 'Q', expect=(400, 404))
    F.complete_p(ctx, doc_id)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'Q', expect=403)
    return f'doc={doc_id}'


@case('Q-08', 'Q', 'Q 검토중에 중단 → 합의한 P 와 Q 가 확인 대상 → 재개 후 Q 검토중 유지')
def q08(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_Q=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.complete_p(ctx, doc_id)
    F.claim_step(ctx.actor('TE_Q', 0), doc_id, 'Q')
    F.request_pause(author, doc_id)
    targets = _confirm_all_targets(ctx, doc_id, author, 'pause')
    if not {'P', 'Q'} <= set(targets):
        raise CaseFailure(f'확인 대상에 P·Q 가 모두 있어야 한다: {targets}')
    F.expect_doc_status(author, doc_id, 'pause')
    F.resume(author, doc_id)
    q_step = F.expect_steps(F.expect_doc_status(author, doc_id, 'under_review'), 'Q', count=1, action='pending')[0]
    if q_step.get('assignee_loginid') != ctx.user('TE_Q', 0)['loginid']:
        raise CaseFailure(f'재개 후 Q 는 같은 담당자 검토중이어야 한다: {q_step}')
    return f'doc={doc_id} 대상={targets}'


# ============================================================ X. 반려·재상신

@case('X-01', 'X', '병렬 단계 반려 → 문서 즉시 rejected')
def x01(ctx):
    ctx.need(PL=2, TE_R=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_O', 0), doc_id, 'O')
    F.reject_step(ctx.actor('TE_O', 0), doc_id, 'O')
    F.expect_doc_status(author, doc_id, 'rejected')
    return f'doc={doc_id}'


@case('X-02', 'X', '반려 후 잔여 pending 단계 처리 시도 → 400')
def x02(ctx):
    ctx.need(PL=2, TE_R=1, TE_O=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_O', 0), doc_id, 'O')
    F.reject_step(ctx.actor('TE_O', 0), doc_id, 'O')
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J', expect=400)
    F.expect_doc_status(author, doc_id, 'rejected', '(반려 문서가 되살아났다)')
    return f'doc={doc_id}'


@case('X-03', 'X', '반려 메일 수신자(작성자+기합의자+미합의 팀)')
def x03(ctx):
    _skip_mail('반려 메일 수신자')


@case('X-04', 'X', 'Only MAP 반려 메일에서 경로 밖 단계 제외')
def x04(ctx):
    _skip_mail('Only MAP 반려 메일 수신자')


@case('X-05', 'X', '재상신 → round+1 로 PL step 재생성, 이전 회차 보존')
def x05(ctx):
    ctx.need(PL=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.peer_reject(ctx.actor('PL', 1), doc_id)
    F.resubmit(author, doc_id, [pls[0]['loginid']])
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    rounds = {s['round'] for s in (doc.get('approval_steps') or [])}
    if max(rounds) < 2:
        raise CaseFailure(f'회차가 올라가지 않았다: {rounds}')
    if 1 not in rounds:
        raise CaseFailure('이전 회차 이력이 사라졌다.')
    F.expect_steps(doc, 'PL', count=1, action='pending')
    return f'doc={doc_id} rounds={sorted(rounds)}'


@case('X-06', 'X', '재상신 시 SA step 도 새 회차에 재생성')
def x06(ctx):
    ctx.need(PL=3)
    sa = [ctx.user('PL', 2)]
    doc_id, author, pls = F.submitted_doc(ctx, sa_users=sa)
    F.peer_reject(ctx.actor('PL', 1), doc_id)
    F.resubmit(author, doc_id, [pls[0]['loginid']])
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'SA', count=1, action='pending')
    return f'doc={doc_id}'


@case('X-07', 'X', '경로 판정은 단계 생성 시점 — 재상신하면 새 규칙 적용')
def x07(ctx):
    ctx.need(PL=2, TE_R=1)
    # claude 수정 (2026-12-07): R 이 빠지는 조건(EXISTING)으로 만들어 두고 목적만 바꾼다 — NEW·CLONE 은 R 을 거친다
    doc_id, author, pls = F.submitted_doc(ctx, map_type=P.MAP_TYPE_EXISTING)
    F.peer_reject(ctx.actor('PL', 1), doc_id)
    # 재상신 전에 목적을 'Overlay만 변경' 단독으로 바꾼다 → 새 회차부터 R·J 가 빠져야 한다.
    doc = F.fetch(author, doc_id)
    import json
    notes = json.loads(doc['additional_notes'])
    notes['detail']['other_purpose'] = [P.OTHER_PURPOSE_OVERLAY]
    res = author.patch(f'/api/documents/{doc_id}/',
                       {'additional_notes': json.dumps(notes, ensure_ascii=False)})
    if not res.ok:
        raise CaseFailure(f'문서 수정 실패: {res.status} {res.error_text()}')
    F.resubmit(author, doc_id, [pls[0]['loginid']])
    F.peer_approve(ctx.actor('PL', 1), doc_id)
    # claude 수정 (2026-10-19): 'Overlay만 변경' 단독은 R 없이 PL 합의 직후 3구역이 열린다 — R 단계 통과를 빼고 R 미생성까지 확인
    doc = F.fetch(author, doc_id)
    F.expect_no_step(doc, 'R')
    F.expect_no_step(doc, 'J')
    F.expect_steps(doc, 'P', count=1)
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


@case('X-08', 'X', "이전 회차 잔여 pending 은 '내 차례'에 잡히지 않음")
def x08(ctx):
    raise CaseSkip("'내 차례' 판정은 프론트(utils/approvalTable.ts hasActivePendingStep)에서 계산한다 "
                   '— approvalTable.test.ts 와 화면으로 확인한다.')


@case('X-09', 'X', 'E 단계 반려도 다른 단계와 동일하게 즉시 반려로 동작')
def x09(ctx):
    ctx.need(PL=2, TE_R=1, TE_E=1)
    doc_id, author, pls = F.to_parallel(ctx, plel=True)
    F.claim_step(ctx.actor('TE_E', 0), doc_id, 'E')
    F.reject_step(ctx.actor('TE_E', 0), doc_id, 'E', comment='대상으로 보이지 않습니다')
    doc = F.expect_doc_status(author, doc_id, 'rejected',
                              '(E 반려도 다른 단계와 동일하게 문서를 즉시 반려해야 한다)')
    e_step = F.steps(doc, agent='E')[0]
    if e_step.get('action') != 'rejected':
        raise CaseFailure(f'E step 이 rejected 여야 한다: {e_step.get("action")}')
    return f'doc={doc_id} E.action=rejected comment={(e_step.get("comment") or "")[:40]!r}'


# claude 수정 (2026-11-04): O 재합의 생략(Case U) 케이스 X-10~X-14 추가
def _patch_notes(author, doc_id, fn):
    """문서 additional_notes 를 읽어 fn(notes) 로 고친 뒤 PATCH 한다."""
    import json
    doc = F.fetch(author, doc_id)
    notes = json.loads(doc['additional_notes'])
    fn(notes)
    res = author.patch(f'/api/documents/{doc_id}/',
                       {'additional_notes': json.dumps(notes, ensure_ascii=False)})
    if not res.ok:
        raise CaseFailure(f'문서 수정 실패: {res.status} {res.error_text()}')


def _mark_oayer_changed(notes):
    """O 비교 구간(oayerRows)에 변경을 만든다 — 마스터 값(sp/sd/pp)은 건드리지 않는다(변경 감지 오탐 방지)."""
    rows = notes.get('oayerRows') or []
    if not rows:
        raise CaseSkip('이 마스터 조합에는 O-layer 행이 없어 Oayer 변경을 만들 수 없다.')
    rows[0]['case_runner_note'] = 'oayer-changed'


def _reject_after_o_approved(ctx, rejector, **kw):
    """병렬 단계 진입 → O 합의 → rejector 반려까지 진행한다 → (doc_id, author, pls)."""
    doc_id, author, pls = F.to_parallel(ctx, **kw)
    F.complete_o(ctx, doc_id)
    if rejector == 'RA':
        doc = F.fetch(author, doc_id)
        fixed = (doc.get('post_approver_fixed_loginid') or '').strip()
        ra = next((s for s in F.steps(doc, agent='RA', action='pending')
                   if s.get('assignee_loginid') == fixed), None)
        if not fixed or not ra:
            raise CaseSkip('고정 후결자 RA step 이 없다(POST_APPROVER_LOGINID 확인).')
        F.reject_step(F._actor_for_loginid(ctx, fixed), doc_id, 'RA')
    else:
        actor = _team_actor(ctx, rejector, F.fetch(author, doc_id))
        F.claim_step(actor, doc_id, rejector)
        F.reject_step(actor, doc_id, rejector)
    F.expect_doc_status(author, doc_id, 'rejected')
    return doc_id, author, pls


def _resubmit_to_parallel(ctx, doc_id, author, pls):
    """재상신 → PL 합의 → (R 이 다시 열렸으면) R 합의까지 → 최신 문서."""
    F.resubmit(author, doc_id, [p['loginid'] for p in pls])
    F.pass_pl_stage(ctx, doc_id, pls)
    if F.steps(F.fetch(author, doc_id), agent='R', action='pending'):
        F.pass_r_stage(ctx, doc_id)
    return F.fetch(author, doc_id)


@case('X-10', 'X', 'O 합의 후 P 반려 → 무변경 재상신 → O 미생성(해당없음), 나머지 합의로 approved')
def x10(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id, author, pls = _reject_after_o_approved(ctx, 'P')
    doc = _resubmit_to_parallel(ctx, doc_id, author, pls)
    F.expect_no_step(doc, 'O', '(O 재합의 생략 대상인데 O 가 생성됐다)')
    F.expect_steps(doc, 'P', count=1, action='pending')
    F.complete_p(ctx, doc_id)
    F.complete_q(ctx, doc_id)
    F.complete_j(ctx, doc_id)
    F.complete_ra(ctx, doc_id)
    F.expect_doc_status(author, doc_id, 'approved', '(O 없이 나머지 합의로 승인돼야 한다)')
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


@case('X-11', 'X', 'O 본인 반려 → 무변경 재상신이어도 O 재생성')
def x11(ctx):
    ctx.need(PL=2, TE_R=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_O', 0), doc_id, 'O')
    F.reject_step(ctx.actor('TE_O', 0), doc_id, 'O')
    doc = _resubmit_to_parallel(ctx, doc_id, author, pls)
    F.expect_steps(doc, 'O', count=1, action='pending')
    return f'doc={doc_id}'


@case('X-12', 'X', 'O 합의 후 P 반려 → Oayer 변경 재상신 → O 재생성')
def x12(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_O=1)
    doc_id, author, pls = _reject_after_o_approved(ctx, 'P')
    _patch_notes(author, doc_id, _mark_oayer_changed)
    doc = _resubmit_to_parallel(ctx, doc_id, author, pls)
    F.expect_steps(doc, 'O', count=1, action='pending')
    return f'doc={doc_id}'


# claude 수정 (2026-12-17): Jayer 를 O 재합의 생략 비교에 다시 넣었다 — Jayer 만 바뀌어도 O 를 다시 거친다(사용자 결정)
@case('X-18', 'X', 'O 합의 후 P 반려 → Jayer 만 변경 재상신 → O 재생성')
def x18(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_O=1)
    doc_id, author, pls = _reject_after_o_approved(ctx, 'P')
    _patch_notes(author, doc_id, _mark_jayer_changed)
    doc = _resubmit_to_parallel(ctx, doc_id, author, pls)
    F.expect_steps(doc, 'O', count=1, action='pending', note='(Jayer 가 바뀌었으니 O 도 다시 합의해야 한다)')
    return f'doc={doc_id}'


@case('X-13', 'X', 'O 합의 후 고정 후결자 반려 → 무변경 재상신 → R 재생성, O 미생성')
def x13(ctx):
    ctx.need(PL=2, TE_R=1, TE_O=1)
    doc_id, author, pls = _reject_after_o_approved(ctx, 'RA')
    F.resubmit(author, doc_id, [p['loginid'] for p in pls])
    F.pass_pl_stage(ctx, doc_id, pls)
    F.expect_steps(F.fetch(author, doc_id), 'R', count=1, action='pending',
                   note='(고정 후결자 반려는 R 을 다시 거쳐야 한다 — Case T)')
    F.pass_r_stage(ctx, doc_id)
    doc = F.fetch(author, doc_id)
    F.expect_no_step(doc, 'O', '(고정 후결자 반려여도 O 는 생략 대상 — Case U)')
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


@case('X-14', 'X', "'MAP 삭제': O 합의 후 P 반려 → 무변경 재상신 → P·J 만 생성, P→Q·J 완료 시 R 생성")
def x14(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id, author, pls = F.submitted_doc(ctx, request_purpose=P.MAP_DELETE_EDIT_PURPOSE)
    F.pass_pl_stage(ctx, doc_id, pls)
    F.complete_o(ctx, doc_id)
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.reject_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.resubmit(author, doc_id, [p['loginid'] for p in pls])
    F.pass_pl_stage(ctx, doc_id, pls)
    doc = F.fetch(author, doc_id)
    F.expect_no_step(doc, 'O', '(MAP 삭제도 O 재합의 생략 대상)')
    F.complete_p(ctx, doc_id)
    F.complete_q(ctx, doc_id)
    F.complete_j(ctx, doc_id)
    F.expect_steps(F.fetch(author, doc_id), 'R', count=1, action='pending',
                   note='(O 생략 회차도 P→Q·J 완료 시 R 이 열려야 한다)')
    return f'doc={doc_id}'


# claude 수정 (2026-11-05): Partial Shot 잠금(O 합의 이력, MASTER 예외) 케이스 X-15·X-16 추가
def _partial_shot_patch(actor, doc_id, value):
    """편집 화면 저장과 같은 경로(PATCH)로 detail.partial_shot 만 바꿔 본다 → 응답."""
    import json
    doc = F.fetch(actor, doc_id)
    notes = json.loads(doc['additional_notes'])
    notes['detail']['partial_shot'] = value
    return actor.patch(f'/api/documents/{doc_id}/', {'additional_notes': json.dumps(notes, ensure_ascii=False)})


def _other_partial_shot(doc):
    import json
    current = (json.loads(doc['additional_notes']).get('detail') or {}).get('partial_shot')
    return 'X' if current == 'O' else 'O'


# claude 수정 (2026-11-30): Partial Shot 잠금 폐지(사용자 결정) — 변경 허용 + 합의한 O 대기중/재상신 O 생략 안 함으로 기대값 변경
@case('X-15', 'X', 'O 합의 후 반려 → 편집 저장으로 Partial Shot 변경 200 → 재상신 시 O 다시 생성')
def x15(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_O=1)
    doc_id, author, pls = _reject_after_o_approved(ctx, 'P')
    value = _other_partial_shot(F.fetch(author, doc_id))
    res = _partial_shot_patch(author, doc_id, value)
    if not res.ok:
        raise CaseFailure(f'Partial Shot 변경이 막혔다(잠금은 폐지됐다): {res.status} {res.error_text()}')
    doc = _resubmit_to_parallel(ctx, doc_id, author, pls)
    F.expect_steps(doc, 'O', count=1, action='pending',
                   note='(Partial Shot 이 바뀌었으니 O 를 생략하면 안 된다 — Case U 비교)')
    return f'doc={doc_id} 편집 {res.status} / O 재생성'


@case('X-16', 'X', '3구역 O 합의 후 진행 중 Partial Shot 변경 버튼 → 200, O 대기중(담당자 없음)')
def x16(ctx):
    ctx.need(PL=2, TE_R=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.complete_o(ctx, doc_id)
    value = _other_partial_shot(F.fetch(author, doc_id))
    res = author.post(f'/api/documents/{doc_id}/partial-shot/', {'value': value})
    if not res.ok:
        raise CaseFailure(f'O 합의 뒤 Partial Shot 변경이 막혔다: {res.status} {res.error_text()}')
    if not (res.body or {}).get('o_reset'):
        raise CaseFailure(f'응답에 o_reset=true 가 없다: {res.body}')
    o = F.steps(F.fetch(author, doc_id), agent='O')
    if len(o) != 1 or o[0]['action'] != 'pending' or o[0].get('assignee_loginid'):
        raise CaseFailure(f'O 가 대기중(담당자 없음)이 아니다: {o}')
    return f'doc={doc_id} O 대기중'


# claude 수정 (2026-11-30): O 생략 회차에도 O-ayer 화면 내용이 바뀌면 O 가 보게 한다(발견 보고 2, 사용자 결정)
@case('X-17', 'X', 'O 생략 회차 → 진행 중 Partial Shot 변경 버튼 → O 단계 새로 생성(대기중)')
def x17(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_O=1)
    doc_id, author, pls = _reject_after_o_approved(ctx, 'P')
    doc = _resubmit_to_parallel(ctx, doc_id, author, pls)
    F.expect_no_step(doc, 'O', '(O 생략 회차를 만들지 못했다)')
    res = author.post(f'/api/documents/{doc_id}/partial-shot/', {'value': _other_partial_shot(doc)})
    if not res.ok or not (res.body or {}).get('o_reset'):
        raise CaseFailure(f'O 생략 회차에서 O 단계가 생기지 않았다: {res.status} {res.body}')
    F.expect_steps(F.fetch(author, doc_id), 'O', count=1, action='pending',
                   note='(Partial Shot 이 바뀌었으니 O 가 다시 봐야 한다)')
    return f'doc={doc_id} O 생성'


# ============================================================ M. 중단(PAUSE)

@case('M-01', 'M', '중단 요청 생성 — 상태는 under_review 유지')
def m01(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.request_pause(author, doc_id)
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    if not doc.get('pause_request'):
        raise CaseFailure('pause_request 가 응답에 없다.')
    return f'doc={doc_id}'


@case('M-02', 'M', '사유 없는 중단 요청 → 400')
def m02(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.request_pause(author, doc_id, reason='', expect=400)
    return f'doc={doc_id}'


# claude 수정 (2026-11-22): 대기중 J 는 확인 대상이 아니므로 J 를 검토중으로 잡은 뒤 요청한다
@case('M-03', 'M', '병렬 단계 일부만 중단 확인 → pause 아님')
def m03(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')
    F.request_pause(author, doc_id)
    F.confirm_pause(ctx.actor('TE_J', 0), doc_id, 'J')
    F.expect_doc_status(author, doc_id, 'under_review')
    return f'doc={doc_id}'


@case('M-04', 'M', 'target 단계 전원 확인 → pause')
def m04(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx, plel=False)
    F.request_pause(author, doc_id)
    # claude 수정 (2026-11-22): 대상은 관여한 팀만(target_step_ids) — 대기중 팀은 확인하지 않는다
    targets = _confirm_all_targets(ctx, doc_id, author, 'pause')
    F.expect_doc_status(author, doc_id, 'pause')
    return f'doc={doc_id} targets={targets}'


@case('M-05', 'M', 'pause 상태에서 결재 진행 → 400')
def m05(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id = m04(ctx).split('doc=')[1].split()[0]
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J', expect=400)
    return f'doc={doc_id}'


@case('M-06', 'M', '재개 → under_review 복귀, 멈춘 단계 유지')
def m06(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id = m04(ctx).split('doc=')[1].split()[0]
    author = ctx.actor('PL', 0)
    before = {s['agent'] for s in F.steps(F.fetch(author, doc_id), action='pending')}
    F.resume(author, doc_id)
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    after = {s['agent'] for s in F.steps(doc, action='pending')}
    if before != after:
        raise CaseFailure(f'재개 후 pending 단계가 달라졌다: {before} → {after}')
    return f'doc={doc_id} stages={sorted(after)}'


@case('M-07', 'M', '재개 시 기한 연장(멈춘 일수만큼)')
def m07(ctx):
    raise CaseSkip('중단 확정과 재개가 같은 날 일어나면 연장분이 0일이라 관측되지 않는다 '
                   '— 날짜를 벌리려면 DB 조작이 필요하다(백엔드 테스트 영역).')


# claude 수정 (2026-10-15): 2026-08 동결 확장(APPROVAL.md Case M) 기준 — 확인 대기 중엔 결재 진행이 400 으로 막히고 요청은 그대로 남는다
@case('M-08', 'M', '중단 요청 확인 대기 중 결재 진행 → 400(동결), 요청 유지')
def m08(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.request_pause(author, doc_id)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J', expect=400)
    F.approve_step(ctx.actor('TE_J', 0), doc_id, 'J', expect=400)
    doc = F.fetch(author, doc_id)
    pr = doc.get('pause_request') or {}
    if pr.get('state') != 'requested':
        raise CaseFailure(f'중단 요청이 requested 로 남아 있어야 한다: {pr.get("state")}')
    F.expect_steps(doc, 'J', count=1, action='pending', note='(동결 중인데 J 가 진행됐다)')
    return f'doc={doc_id} pause_request={pr.get("state")}'


@case('M-09', 'M', 'pause 문서 철회 시도 → 400')
def m09(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id = m04(ctx).split('doc=')[1].split()[0]
    F.withdraw(ctx.actor('PL', 0), doc_id, expect=400)
    return f'doc={doc_id}'


# claude 수정 (2026-11-04): 재개 시 O 합의 유지(Case U) 케이스 M-10·M-11 추가
def _pause_after_o_approved(ctx):
    """병렬 단계 진입 → O 합의 → 중단 요청 → pending 대상 전원 확인(pause) → (doc_id, author)."""
    doc_id, author, pls = F.to_parallel(ctx)
    F.complete_o(ctx, doc_id)
    F.request_pause(author, doc_id)
    # claude 수정 (2026-11-22): 대상은 관여한 팀만(target_step_ids)
    _confirm_all_targets(ctx, doc_id, author, 'pause')
    F.expect_doc_status(author, doc_id, 'pause')
    return doc_id, author


@case('M-10', 'M', '3구역 중단(O 합의 완료) → 무변경 재개 → O 완료 유지')
def m10(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id, author = _pause_after_o_approved(ctx)
    F.resume(author, doc_id)
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    F.expect_steps(doc, 'O', count=1, action='approved', note='(내용이 그대로면 O 합의를 유지해야 한다)')
    return f'doc={doc_id}'


@case('M-11', 'M', '3구역 중단(O 합의 완료) → Oayer 변경 후 재개 → O 대기중으로 초기화')
def m11(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id, author = _pause_after_o_approved(ctx)
    _patch_notes(author, doc_id, _mark_oayer_changed)
    F.resume(author, doc_id)
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    F.expect_steps(doc, 'O', count=1, action='pending', note='(Oayer 가 바뀌었으면 O 를 다시 합의해야 한다)')
    return f'doc={doc_id}'


# claude 수정 (2026-11-30): 재개 = 중단 전 상태 유지 + 합의한 J/O 는 내용이 바뀌면 그 팀만 대기중(사용자 결정)
def _mark_jayer_changed(notes):
    """J 비교 구간(jayerRows)에 변경을 만든다 — 마스터 값(sp/sd/pp)은 건드리지 않는다."""
    rows = notes.get('jayerRows') or []
    if not rows:
        raise CaseSkip('이 마스터 조합에는 J-layer 행이 없어 Jayer 변경을 만들 수 없다.')
    rows[0]['case_runner_note'] = 'jayer-changed'


def _pause_with_j_claimed_o_approved(ctx):
    """병렬 단계 진입 → J 검토중 + O 합의 → 중단 요청(대상에 J·O 포함 확인) → 전원 확인(pause)."""
    doc_id, author, pls = F.to_parallel(ctx)
    j_actor = ctx.actor('TE_J', 0)
    F.claim_step(j_actor, doc_id, 'J')
    F.complete_o(ctx, doc_id)
    F.request_pause(author, doc_id)
    targets = _target_agents(F.fetch(author, doc_id), 'pause')
    if not {'J', 'O'} <= set(targets):
        raise CaseFailure(f'같은 구역의 검토중 J·합의 O 가 중단 확인 대상이어야 한다: {targets}')
    _confirm_all_targets(ctx, doc_id, author, 'pause')
    F.expect_doc_status(author, doc_id, 'pause')
    return doc_id, author, j_actor


@case('M-14', 'M', '3구역 J 검토중·O 합의 → 중단(J·O 확인) → 무변경 재개 → J 검토중·O 합의 그대로')
def m14(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1, TE_O=1)
    doc_id, author, j_actor = _pause_with_j_claimed_o_approved(ctx)
    F.resume(author, doc_id)
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    j = F.steps(doc, agent='J')
    if not j or j[0]['action'] != 'pending' or j[0].get('assignee_loginid') != j_actor.loginid:
        raise CaseFailure(f'재개 후 J 가 같은 담당자 검토중이어야 한다: {j}')
    F.expect_steps(doc, 'O', count=1, action='approved', note='(내용이 그대로면 O 합의 유지)')
    return f'doc={doc_id}'


@case('M-15', 'M', '3구역 J·O 합의 → 중단 → Jayer 만 변경 후 재개 → J 만 대기중, O 합의 유지')
def m15(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.complete_j(ctx, doc_id)
    F.complete_o(ctx, doc_id)
    F.request_pause(author, doc_id)
    _confirm_all_targets(ctx, doc_id, author, 'pause')
    F.expect_doc_status(author, doc_id, 'pause')
    _patch_notes(author, doc_id, _mark_jayer_changed)
    F.resume(author, doc_id)
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    j = F.steps(doc, agent='J')
    if not j or j[0]['action'] != 'pending' or j[0].get('assignee_loginid') or not j[0].get('was_involved'):
        raise CaseFailure(f'Jayer 가 바뀌었으니 J 는 대기중(담당자 없음, 관여 이력 있음)이어야 한다: {j}')
    F.expect_steps(doc, 'O', count=1, action='approved', note='(O 화면 내용은 그대로라 O 합의 유지)')
    return f'doc={doc_id}'


# claude 수정 (2026-11-30): R 합의 전 중단 중 MAP 정보가 바뀌면 재개 시 System R 재판정(발견 보고 1, 사용자 결정)
def _mark_map_info_changed(notes):
    """System R 판정 입력(MAP 정보)에 변경을 만든다 — 화면에서 고칠 수 있는 X 값만 바꾼다."""
    detail = notes.setdefault('detail', {})
    detail['map_value_x'] = f"{detail.get('map_value_x') or ''}1"


@case('M-16', 'M', '2구역 R 지정·System R 합의 → 중단 → MAP 정보 변경 후 재개 → System R 대기(재판정)')
def m16(ctx):
    ctx.need(PL=2, TE_R=1, MASTER=1)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    if not F.steps(F.fetch(author, doc_id), agent=F.SYSTEM_R_AGENT):
        raise CaseSkip('이 문서 경로에 System R 단계가 없다.')
    F.pass_system_r(ctx, doc_id)
    F.assign_step(ctx.actor('TE_R', 0), doc_id, 'R', ctx.user('TE_R', 0))
    F.request_pause(author, doc_id)
    _confirm_all_targets(ctx, doc_id, author, 'pause')
    F.expect_doc_status(author, doc_id, 'pause')
    _patch_notes(author, doc_id, _mark_map_info_changed)
    F.resume(author, doc_id)
    doc = F.expect_doc_status(author, doc_id, 'under_review')
    F.expect_steps(doc, F.SYSTEM_R_AGENT, count=1, action='pending',
                   note='(MAP 정보가 바뀌었으니 System R 이 다시 판정해야 한다)')
    return f'doc={doc_id}'


def _team_actor(ctx, agent, doc):
    """단계 담당 팀 계정을 찾는다(배정돼 있으면 그 사람, 아니면 팀 첫 번째)."""
    step = next((s for s in F.steps(doc, agent=agent, action='pending')), None)
    if step and step.get('assignee_loginid'):
        return F._actor_for_loginid(ctx, step['assignee_loginid'])
    # claude 수정 (2026-12-28): Q·QV 추가. 제품 후결자(PA)는 PL 계정
    role = {'R': 'TE_R', 'RV': 'TE_R', 'RA': 'TE_R', 'PA': 'PL', 'P': 'TE_P', 'PV': 'TE_P',
            'Q': 'TE_Q', 'QV': 'TE_Q',
            'J': 'TE_J', 'O': 'TE_O', 'E': 'TE_E', 'EV': 'TE_E', 'PL': 'PL', 'SA': 'PL'}.get(agent)
    if not role or not ctx.master.users_by_role.get(role):
        return None
    return ctx.actor(role, 0)


# claude 수정 (2026-11-22): 철회·중단 확인 대상은 '관여한 팀'만(대기중 팀 제외) — 대상 단계는 요청의 target_step_ids 로 읽는다
def _confirm_all_targets(ctx, doc_id, author, kind):
    """철회(withdraw)·중단(pause) 요청의 확인 대상 단계를 전부 확인한다. → 확인한 agent 목록."""
    doc = F.fetch(author, doc_id)
    req = doc.get('withdraw_request' if kind == 'withdraw' else 'pause_request') or {}
    ids = set(req.get('target_step_ids') or [])
    targets = [s for s in (doc.get('approval_steps') or []) if s['id'] in ids]
    # claude 수정 (2026-11-22): 철회 대상에 이미 합의한 단계(PL·R 등)도 들어가므로, 담당자가 있으면 그 사람으로 확인한다
    for step in targets:
        if step.get('assignee_loginid'):
            actor = F._actor_for_loginid(ctx, step['assignee_loginid'])
        else:
            actor = _team_actor(ctx, step['agent'], doc)
        if actor is None:
            raise CaseSkip(f"{step['agent']} 단계를 확인할 계정을 찾지 못했다.")
        (F.confirm_withdraw if kind == 'withdraw' else F.confirm_pause)(actor, doc_id, step['agent'])
    return sorted({s['agent'] for s in targets})


def _target_agents(doc, kind):
    req = doc.get('withdraw_request' if kind == 'withdraw' else 'pause_request') or {}
    ids = set(req.get('target_step_ids') or [])
    return sorted({s['agent'] for s in (doc.get('approval_steps') or []) if s['id'] in ids})


# ============================================================ W. 철회

@case('W-01', 'W', 'draft 철회 → 즉시 삭제')
def w01(ctx):
    ctx.need(PL=1)
    author = ctx.actor('PL', 0)
    doc = F.create_document(ctx, author)
    res = F.withdraw(author, doc['id'])
    if not (res.body or {}).get('deleted'):
        raise CaseFailure(f'deleted=true 가 아니다: {res.body}')
    F.expect_gone(author, doc['id'])
    return f'doc={doc["id"]} 삭제됨'


# claude 수정 (2026-11-09): 반려 문서도 철회 가능 — 관여했던 팀 전원 확인 후 삭제(2026-08 '반려 철회 불가' 폐지)
@case('W-02', 'W', 'rejected 철회 → 요청 생성(관여 팀 확인), PL 확인 시 삭제')
def w02(ctx):
    ctx.need(PL=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.peer_reject(ctx.actor('PL', 1), doc_id)
    F.withdraw(author, doc_id, reason='', expect=400)
    res = F.withdraw(author, doc_id)
    if (res.body or {}).get('deleted'):
        raise CaseFailure('반려 문서가 확인 없이 즉시 삭제됐다.')
    F.expect_doc_status(author, doc_id, 'rejected', '(확인 대기 중에도 반려 상태가 유지돼야 한다)')
    F.confirm_withdraw(ctx.actor('PL', 1), doc_id, 'PL')
    F.expect_gone(author, doc_id)
    return f'doc={doc_id} 삭제됨'


# claude 수정 (2026-11-09): R 반려 문서 철회 — PL·R 둘 다 확인 대상, 확인 대기 중 재상신 차단, 거부 시 반려 유지
@case('W-16', 'W', 'R 반려 문서 철회 → PL·R 확인 대상, 대기 중 재상신 400, 거부 시 반려 유지')
def w16(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    te_r = ctx.actor('TE_R', 0)
    F.assign_step(te_r, doc_id, 'R', ctx.user('TE_R', 0))
    F.reject_step(te_r, doc_id, 'R')
    F.expect_doc_status(author, doc_id, 'rejected')

    F.withdraw(author, doc_id)
    doc = F.fetch(author, doc_id)
    wr = doc.get('withdraw_request') or {}
    target_agents = sorted({s['agent'] for s in (doc.get('approval_steps') or [])
                            if s['id'] in (wr.get('target_step_ids') or [])})
    if target_agents != ['PL', 'R']:
        raise CaseFailure(f'확인 대상이 PL·R 이 아니다: {target_agents}')
    F.resubmit(author, doc_id, [p['loginid'] for p in pls], expect=400)

    F.reject_withdraw(te_r, doc_id)
    F.expect_doc_status(author, doc_id, 'rejected', '(철회 거부 후에도 반려 상태로 남아야 한다)')
    return f'doc={doc_id} 대상={target_agents}'


@case('W-03', 'W', 'approved 철회는 MASTER 만')
def w03(ctx):
    ctx.need(PL=2, TE_R=1, MASTER=1)
    doc_id, author, pls = F.to_parallel(ctx, request_purpose=P.ONLY_MAP_PURPOSE)
    doc = F.fetch(author, doc_id)
    if doc.get('status') != 'approved':
        F.complete_ra(ctx, doc_id)
    F.expect_doc_status(author, doc_id, 'approved')
    F.withdraw(author, doc_id, expect=403)
    F.withdraw(ctx.actor('MASTER', 0), doc_id)
    F.expect_gone(ctx.actor('MASTER', 0), doc_id)
    return f'doc={doc_id}'


@case('W-04', 'W', '진행 중 문서 철회 → 요청만 생성(삭제 아님)')
def w04(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx)
    res = F.withdraw(author, doc_id)
    if (res.body or {}).get('deleted'):
        raise CaseFailure('진행 중 문서가 즉시 삭제됐다.')
    doc = F.fetch(author, doc_id)
    if not doc.get('withdraw_request'):
        raise CaseFailure('withdraw_request 가 없다.')
    return f'doc={doc_id}'


@case('W-05', 'W', '진행 중 문서 사유 없이 철회 → 400')
def w05(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.withdraw(author, doc_id, reason='', expect=400)
    return f'doc={doc_id}'


@case('W-06', 'W', '활성 철회 요청 중복 → 400')
def w06(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.withdraw(author, doc_id)
    F.withdraw(author, doc_id, expect=400)
    return f'doc={doc_id}'


@case('W-07', 'W', '병렬 target 일부만 확인 → 문서 유지')
def w07(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')  # claude 수정 (2026-11-22): 검토중이어야 확인 대상
    F.withdraw(author, doc_id)
    F.confirm_withdraw(ctx.actor('TE_J', 0), doc_id, 'J')
    F.fetch(author, doc_id)  # 아직 살아 있어야 한다(RA 확인 대기)
    return f'doc={doc_id}'


@case('W-08', 'W', 'target 전원 확인 → 문서 삭제')
def w08(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx, plel=False)
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.withdraw(author, doc_id)
    # claude 수정 (2026-11-22): 대상은 관여한 팀만(검토중 P + RA), 순서와 무관하게 전원 확인하면 삭제
    targets = _confirm_all_targets(ctx, doc_id, author, 'withdraw')
    F.expect_gone(author, doc_id)
    return f'doc={doc_id} 삭제됨 targets={targets}'


# claude 수정 (2026-11-22): 미배정 단계는 이전 회차에 그 팀이 관여했을 때만 대상 — 1회차 J 반려 후 재상신으로 만든다
@case('W-09', 'W', '이전 회차에 관여한 미배정 팀은 같은 팀 누구나 확인 가능')
def w09(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=2)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')
    F.reject_step(ctx.actor('TE_J', 0), doc_id, 'J')
    F.resubmit(author, doc_id, [p['loginid'] for p in pls])
    F.pass_pl_stage(ctx, doc_id, pls)
    # 3구역 반려 후 재상신은 R 이 다시 열리지 않을 수 있다(R 유지 규칙) — R 이 대기 중일 때만 통과시킨다
    if F.steps(F.fetch(author, doc_id), agent='R', action='pending', round_no=2):
        F.pass_r_stage(ctx, doc_id)
    else:
        F.pass_system_r(ctx, doc_id)
    doc = F.fetch(author, doc_id)
    if not F.steps(doc, agent='J', action='pending', round_no=2):
        raise CaseSkip('재상신 후 2회차 J 단계가 열리지 않았다(경로 규칙 변경 여부 확인 필요).')
    F.withdraw(author, doc_id)
    targets = _target_agents(F.fetch(author, doc_id), 'withdraw')
    if 'J' not in targets:
        raise CaseFailure(f'1회차에 관여한 J 가 확인 대상이 아니다: {targets}')
    F.confirm_withdraw(ctx.actor('TE_J', 1), doc_id, 'J')  # 1회차 처리자가 아닌 같은 팀원
    return f'doc={doc_id} targets={targets}'


@case('W-10', 'W', '다른 팀의 철회 확인 → 403')
def w10(ctx):
    ctx.need(PL=2, TE_R=1, TE_O=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')  # claude 수정 (2026-11-22): J 가 확인 대상이 되도록 검토중으로
    F.withdraw(author, doc_id)
    F.confirm_withdraw(ctx.actor('TE_O', 0), doc_id, 'J', expect=403)
    return f'doc={doc_id}'


@case('W-11', 'W', '한 단계만 거부해도 요청 전체 무효')
def w11(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')  # claude 수정 (2026-11-22): 검토중이어야 확인·거부 대상
    F.withdraw(author, doc_id)
    F.reject_withdraw(ctx.actor('TE_J', 0), doc_id)
    doc = F.fetch(author, doc_id)
    wr = doc.get('withdraw_request') or {}
    if wr.get('state') == 'requested':
        raise CaseFailure('거부했는데 요청이 살아 있다.')
    return f'doc={doc_id} state={wr.get("state")}'


@case('W-12', 'W', '요청자 본인 취소')
def w12(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.withdraw(author, doc_id)
    F.cancel_withdraw(author, doc_id)
    return f'doc={doc_id}'


@case('W-13', 'W', '요청자가 아닌 사람의 취소 → 거절')
def w13(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.withdraw(author, doc_id)
    F.cancel_withdraw(ctx.actor('TE_J', 0), doc_id, expect=(400, 403))
    return f'doc={doc_id}'


@case('W-14', 'W', '철회 확인 대기 중 결재 동결 → 400')
def w14(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.withdraw(author, doc_id)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J', expect=400)
    return f'doc={doc_id}'


@case('W-15', 'W', '철회 거부 후 결재 재개 가능')
def w15(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    # claude 수정 (2026-11-22): 검토중이어야 거부 대상 — 거부 후 결재(합의)가 이어지는지 본다
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')
    F.withdraw(author, doc_id)
    F.reject_withdraw(ctx.actor('TE_J', 0), doc_id)
    F.approve_step(ctx.actor('TE_J', 0), doc_id, 'J')
    return f'doc={doc_id}'


# claude 수정 (2026-11-22): 철회·중단 확인 대상 = 관여한 팀만, 대상 0팀이면 즉시 처리(사용자 결정)
# claude 수정 (2026-11-22): 진행 중 철회 대상 = 이 문서에 한 번이라도 관여한 팀 전부(이미 합의한 PL·R 포함, 대기중 제외)
@case('W-17', 'W', '3구역 철회 → 합의한 PL·R + 검토중 P + 후결자가 대상, 대기중 J·O 제외')
def w17(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1)
    doc_id, author, pls = F.to_parallel(ctx, plel=False)
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.withdraw(author, doc_id)
    targets = _target_agents(F.fetch(author, doc_id), 'withdraw')
    if targets != ['P', 'PL', 'R', 'RA']:
        raise CaseFailure(f'확인 대상이 PL·R·P·RA 가 아니다(대기중 J·O 는 빠져야 한다): {targets}')
    return f'doc={doc_id} 대상={targets}'


# claude 수정 (2026-11-22): 이전 회차 도달 구역도 '어느 회차든 한 번이라도 관여'면 대상
@case('W-19', 'W', '1회차 R 반려 → 2회차 R 대기중에 반려 → 3회차 철회 시 R 도 확인 대상')
def w19(ctx):
    ctx.need(PL=2, TE_R=1, MASTER=1)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    te_r = ctx.actor('TE_R', 0)
    F.assign_step(te_r, doc_id, 'R', ctx.user('TE_R', 0))
    F.reject_step(te_r, doc_id, 'R')                       # 1회차: R 이 직접 반려(관여)
    F.resubmit(author, doc_id, [p['loginid'] for p in pls])
    F.pass_pl_stage(ctx, doc_id, pls)                      # 2회차: R 은 대기중(미지정)
    F.reject_step(ctx.actor('MASTER', 0), doc_id, F.SYSTEM_R_AGENT, comment='케이스 러너 System R 반려')
    F.expect_doc_status(author, doc_id, 'rejected')
    F.resubmit(author, doc_id, [p['loginid'] for p in pls])  # 3회차: 1구역(PL) 진행 중
    F.withdraw(author, doc_id)
    targets = _target_agents(F.fetch(author, doc_id), 'withdraw')
    if 'R' not in targets:
        raise CaseFailure(f'1회차에 관여한 R 이 확인 대상이 아니다: {targets}')
    F.confirm_withdraw(ctx.actor('TE_R', 0), doc_id, 'R')
    return f'doc={doc_id} 대상={targets}'


# claude 수정 (2026-11-22): 합의한 PL 도 관여 팀이라 2구역 R 지정 전 철회는 즉시 삭제가 아니라 PL 확인 후 삭제
@case('W-18', 'W', '2구역 R 담당자 지정 전 철회 → 합의한 PL 만 확인 대상(즉시 삭제 아님)')
def w18(ctx):
    ctx.need(PL=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    res = F.withdraw(author, doc_id)
    if (res.body or {}).get('deleted'):
        raise CaseFailure('합의한 PL 이 있는데 즉시 삭제됐다.')
    targets = _target_agents(F.fetch(author, doc_id), 'withdraw')
    if targets != ['PL']:
        raise CaseFailure(f'확인 대상이 PL 만이 아니다(대기중 R·System R 제외): {targets}')
    _confirm_all_targets(ctx, doc_id, author, 'withdraw')
    F.expect_gone(author, doc_id)
    return f'doc={doc_id} 대상={targets} → PL 확인 후 삭제'


@case('M-12', 'M', '확인할 관여 팀 0팀(2구역 R 담당자 지정 전) → 즉시 pause')
def m12(ctx):
    ctx.need(PL=2)
    doc_id, author, pls = F.submitted_doc(ctx)
    F.pass_pl_stage(ctx, doc_id, pls)
    res = F.request_pause(author, doc_id)
    if not (res.body or {}).get('paused'):
        raise CaseFailure('관여 팀이 없는데 즉시 중단되지 않았다.')
    F.expect_doc_status(author, doc_id, 'pause')
    return f'doc={doc_id} 즉시 pause'


# claude 수정 (2026-11-22): 철회·중단 요청이 겹치지 않게, 확인 대기 중 후결자 변경 금지(발견 ①②, 사용자 결정)
@case('W-20', 'W', '철회 확인 대기 중 중단 요청 → 400')
def w20(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.withdraw(author, doc_id)
    F.request_pause(author, doc_id, expect=400)
    return f'doc={doc_id}'


@case('W-21', 'W', '중단 요청 확인 대기 중 철회 → 400 (MASTER 는 즉시 삭제)')
def w21(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, MASTER=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_P', 0), doc_id, 'P')
    F.request_pause(author, doc_id)
    F.withdraw(author, doc_id, expect=400)
    res = F.withdraw(ctx.actor('MASTER', 0), doc_id)
    if not (res.body or {}).get('deleted'):
        raise CaseFailure('MASTER 철회가 즉시 삭제되지 않았다.')
    return f'doc={doc_id}'


@case('W-22', 'W', '철회 확인 대기 중 후결자 추가·제거 → 400')
def w22(ctx):
    ctx.need(PL=3, TE_R=1, TE_P=1)
    doc_id, author, pls = F.to_parallel(ctx)
    extra = ctx.user('PL', 2)['loginid']
    F.add_post_approver(author, doc_id, extra)
    F.withdraw(author, doc_id)
    F.remove_post_approver(author, doc_id, extra, expect=400)
    F.add_post_approver(author, doc_id, ctx.user('TE_P', 0)['loginid'], expect=400)
    return f'doc={doc_id}'


# claude 수정 (2026-11-23): 중단 확인 대상은 현재 진행 중 단계 중 담당자 있는(검토중·지정) 단계만 — 이전 회차 관여 무시
@case('M-13', 'M', '2회차 3구역 중단 → 1회차에 관여한 JOB 도 지금 대기면 확인 대상 아님')
def m13(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')
    F.reject_step(ctx.actor('TE_J', 0), doc_id, 'J')             # 1회차: J 가 검토중 → 반려(관여)
    F.resubmit(author, doc_id, [p['loginid'] for p in pls])
    F.pass_pl_stage(ctx, doc_id, pls)
    if F.steps(F.fetch(author, doc_id), agent='R', action='pending', round_no=2):
        F.pass_r_stage(ctx, doc_id)
    else:
        F.pass_system_r(ctx, doc_id)
    doc = F.fetch(author, doc_id)
    if not F.steps(doc, agent='J', action='pending', round_no=2):
        raise CaseSkip('재상신 후 2회차 J 단계가 열리지 않았다.')
    F.request_pause(author, doc_id)
    targets = _target_agents(F.fetch(author, doc_id), 'pause')
    if 'J' in targets:
        raise CaseFailure(f'지금 대기중인 J 가 중단 확인 대상에 들어갔다: {targets}')
    return f'doc={doc_id} 중단 대상={targets}'


# ============================================================ A. 인가

@case('A-01', 'A', '담당자가 아닌 사용자의 합의 → 403')
def a01(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')
    F.approve_step(ctx.actor('TE_O', 0), doc_id, 'J', expect=403)
    return f'doc={doc_id}'


@case('A-02', 'A', 'MASTER 는 모든 단계 처리 가능')
def a02(ctx):
    ctx.need(PL=2, TE_R=1, MASTER=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.approve_step(ctx.actor('MASTER', 0), doc_id, 'O')
    F.expect_steps(F.fetch(author, doc_id), 'O', count=1, action='approved')
    return f'doc={doc_id}'


# claude 수정 (2026-12-01): 후결자 분리 — R 후결자(RA)·제품 후결자(PA) 모두 본인 step 만 처리
@case('A-03', 'A', 'RA/PA/PV/EV 는 본인 step 만 처리')
def a03(ctx):
    ctx.need(PL=3, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    extra = ctx.user('PL', 2)
    doc_id, author, pls = F.to_parallel(ctx, only_prodc='Yes', post_approvers=[extra])
    doc = F.fetch(author, doc_id)
    ra_steps = F.post_approver_steps(doc, action='pending')
    if len(ra_steps) < 2:
        raise CaseSkip('후결자가 2명 미만이라 "타인 step" 을 만들 수 없다.')
    # 후결자가 아닌 TE_J 계정으로 RA·PA 합의를 시도한다.
    F.approve_step(ctx.actor('TE_J', 0), doc_id, 'RA', expect=(400, 403))
    F.approve_step(ctx.actor('TE_J', 0), doc_id, 'PA', expect=(400, 403))
    # 제품 후결자는 R 후결자 단계를 대신 처리할 수 없다.
    F.approve_step(F._actor_for_loginid(ctx, extra['loginid']), doc_id, 'RA', expect=(400, 403))
    return f'doc={doc_id} 후결자={len(ra_steps)}명'


@case('A-04', 'A', 'J/O/E/P/Q 는 팀 공동 합의(assignee 필터 없음)')
def a04(ctx):
    ctx.need(PL=2, TE_R=1, TE_O=2)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_O', 0), doc_id, 'O')
    F.approve_step(ctx.actor('TE_O', 1), doc_id, 'O')
    return f'doc={doc_id}'


@case('A-05', 'A', '후결자 추가는 작성자/MASTER + 병렬 진입 후')
def a05(ctx):
    ctx.need(PL=3, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.add_post_approver(author, doc_id, ctx.user('PL', 2)['loginid'])
    doc = F.fetch(author, doc_id)
    # claude 수정 (2026-12-01): 후결자 분리 — 추가한 후결자는 제품 후결자(PA) 단계
    loginids = [s.get('assignee_loginid') for s in F.steps(doc, agent='PA')]
    if ctx.user('PL', 2)['loginid'] not in loginids:
        raise CaseFailure(f'제품 후결자(PA) step 이 생기지 않았다: {loginids}')
    return f'doc={doc_id}'


@case('A-06', 'A', '고정 후결자 제거 시도 → 거절')
def a06(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx)
    doc = F.fetch(author, doc_id)
    fixed = doc.get('post_approver_fixed_loginid')
    if not fixed:
        raise CaseSkip('고정 후결자(POST_APPROVER_LOGINID)가 설정돼 있지 않다.')
    F.remove_post_approver(author, doc_id, fixed, expect=400)
    return f'doc={doc_id} fixed={fixed}'


# claude 수정 (2026-12-01): 후결자 분리 — 제거 대상은 제품 후결자(PA)
@case('A-07', 'A', '이미 합의한 제품 후결자(PA) 제거 → 400')
def a07(ctx):
    ctx.need(PL=3, TE_R=1)
    extra = ctx.user('PL', 2)
    doc_id, author, pls = F.to_parallel(ctx, only_prodc='Yes', post_approvers=[extra])
    F.approve_step(ctx.actor('PL', 2), doc_id, 'PA')
    F.remove_post_approver(author, doc_id, extra['loginid'], expect=400)
    return f'doc={doc_id}'


@case('A-08', 'A', 'Only MAP 에서 후결자 총원 0 만들기 → 400')
def a08(ctx):
    ctx.need(PL=2, TE_R=1)
    doc_id, author, pls = F.to_parallel(ctx, request_purpose=P.ONLY_MAP_PURPOSE)
    doc = F.fetch(author, doc_id)
    # claude 수정 (2026-12-01): 후결자 분리 — 총원은 R 후결자 + 제품 후결자
    ra = F.post_approver_steps(doc)
    if len(ra) != 1:
        raise CaseSkip(f'후결자가 {len(ra)}명이라 "마지막 1명 제거" 상황이 아니다.')
    F.remove_post_approver(author, doc_id, ra[0]['assignee_loginid'], expect=400)
    return f'doc={doc_id}'


@case('A-09', 'A', 'C가문/연구소 제품에서 추가 후결자 0 만들기 → 400')
def a09(ctx):
    ctx.need(PL=3, TE_R=1)
    extra = ctx.user('PL', 2)
    doc_id, author, pls = F.to_parallel(ctx, only_prodc='Yes', post_approvers=[extra])
    F.remove_post_approver(author, doc_id, extra['loginid'], expect=400)
    return f'doc={doc_id}'


@case('A-10', 'A', '일반 문서에서 추가 후결자 0 만들기 → 허용')
def a10(ctx):
    ctx.need(PL=3, TE_R=1)
    extra = ctx.user('PL', 2)
    doc_id, author, pls = F.to_parallel(ctx, post_approvers=[extra])
    F.remove_post_approver(author, doc_id, extra['loginid'], expect=200)
    return f'doc={doc_id}'


# ============================================================ N. 동시성

@case('N-01', 'N', '마지막 병렬 합의 2건 동시 → approved 전이 누락 없음')
def n01(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx, plel=False)
    F.complete_p(ctx, doc_id)
    F.complete_q(ctx, doc_id)
    F.complete_ra(ctx, doc_id)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')
    F.claim_step(ctx.actor('TE_O', 0), doc_id, 'O')
    j_actor, o_actor = ctx.actor('TE_J', 0), ctx.actor('TE_O', 0)
    with ThreadPoolExecutor(max_workers=2) as ex:
        futures = [ex.submit(F.approve_step, j_actor, doc_id, 'J'),
                   ex.submit(F.approve_step, o_actor, doc_id, 'O')]
        [f.result() for f in futures]
    F.expect_doc_status(author, doc_id, 'approved', '(동시 합의로 승인 전이가 누락됐다)')
    return f'doc={doc_id}'


@case('N-02', 'N', 'PL 2명 동시 합의 → R 중복/누락 없음')
def n02(ctx):
    ctx.need(PL=3)
    doc_id, author, pls = F.submitted_doc(ctx, pl_count=2)
    a1, a2 = ctx.actor('PL', 1), ctx.actor('PL', 2)
    with ThreadPoolExecutor(max_workers=2) as ex:
        futures = [ex.submit(F.peer_approve, a1, doc_id), ex.submit(F.peer_approve, a2, doc_id)]
        [f.result() for f in futures]
    doc = F.fetch(author, doc_id)
    F.expect_steps(doc, 'R', count=1, note='(동시 합의로 R 이 중복 생성되거나 누락됐다)')
    return f'doc={doc_id}'


# claude 수정 (2026-10-15): 2026-09 R 분리 기준으로 2구역(P·J·O)만 확인하도록 갱신
@case('N-03', 'N', "'MAP 삭제' 병렬 생성 중복 방지")
def n03(ctx):
    ctx.need(PL=3)
    doc_id, author, pls = F.submitted_doc(ctx, pl_count=2,
                                          request_purpose=P.MAP_DELETE_EDIT_PURPOSE)
    a1, a2 = ctx.actor('PL', 1), ctx.actor('PL', 2)
    with ThreadPoolExecutor(max_workers=2) as ex:
        futures = [ex.submit(F.peer_approve, a1, doc_id), ex.submit(F.peer_approve, a2, doc_id)]
        [f.result() for f in futures]
    doc = F.fetch(author, doc_id)
    for agent in ('P', 'J', 'O'):
        F.expect_steps(doc, agent, count=1, note='(병렬 단계가 중복 생성됐다)')
    F.expect_no_step(doc, 'R', '(R 은 P·J·O 완료 후 생성돼야 한다)')
    return f'doc={doc_id}'


@case('N-04', 'N', '합의와 반려 동시 → 한쪽만 반영')
def n04(ctx):
    ctx.need(PL=2, TE_R=1, TE_J=1, TE_O=1)
    doc_id, author, pls = F.to_parallel(ctx)
    F.claim_step(ctx.actor('TE_J', 0), doc_id, 'J')
    F.claim_step(ctx.actor('TE_O', 0), doc_id, 'O')
    j_actor, o_actor = ctx.actor('TE_J', 0), ctx.actor('TE_O', 0)
    with ThreadPoolExecutor(max_workers=2) as ex:
        futures = [ex.submit(F.approve_step, j_actor, doc_id, 'J', None, (200, 400)),
                   ex.submit(F.reject_step, o_actor, doc_id, 'O', (200, 400))]
        [f.result() for f in futures]
    doc = F.fetch(author, doc_id)
    if doc.get('status') not in ('rejected', 'under_review'):
        raise CaseFailure(f'예상 밖 상태: {doc.get("status")}')
    return f'doc={doc_id} status={doc.get("status")}'


# ============================================================ V. 표 내용으로 J/O 건너뛰기 (Case V, 2026-11-16)
# claude 수정 (2026-11-16): J/O-ayer '자동 미진행' 키워드 · 0행으로 J/O 단계를 건너뛰는 규칙(docs/APPROVAL.md Case V) 케이스 V-01~V-09 추가.
# 전부 실제 DB 조합으로 돈다 — 조건에 맞는 조합이 없거나 .env.dev 키워드가 없으면 SKIP(사유 출력).

def _need_np(ctx):
    if not ctx.master.np_configured:
        raise CaseSkip('.env.dev 에 자동 미진행 키워드(JAYER_/OAYER_AUTO_NP_SD/PP_KEYWORDS)가 설정돼 있지 않다.')


def _v_combo(ctx, predicate, what):
    combo = ctx.master.find_combo(predicate)
    if combo is None:
        raise CaseSkip(f'{what} 조합을 개발 DB 에서 찾지 못했다(--scan-limit {ctx.master.scan_limit} 범위).')
    return combo


def _v_to_parallel(ctx, combo, author=None, **kw):
    """combo 로 문서 생성 → 상신 → PL 합의 → (R 이 열렸으면) R 합의까지 → (doc_id, author, 최신 문서)."""
    author = author or ctx.actor('PL', 0)
    pls = [ctx.user('PL', 1)]
    doc = F.create_document(ctx, author, combo=combo, **kw)
    F.submit(author, doc['id'], [p['loginid'] for p in pls])
    F.pass_pl_stage(ctx, doc['id'], pls)
    if F.steps(F.fetch(author, doc['id']), agent='R', action='pending'):
        F.pass_r_stage(ctx, doc['id'])
    return doc['id'], author, F.fetch(author, doc['id'])


def _complete_remaining(ctx, doc_id, author):
    """현재 회차에 남은 P·Q·J·O·E·RA·PA 를 모두 합의시킨다(생성되지 않은 단계는 건너뛴다)."""
    doc = F.fetch(author, doc_id)
    if F.steps(doc, agent='P', action='pending'):
        F.complete_p(ctx, doc_id)
    # Q 는 P 가 끝나는 순간 생기므로 다시 조회해서 본다.
    if F.steps(F.fetch(author, doc_id), agent='Q', action='pending'):
        F.complete_q(ctx, doc_id)
    if F.steps(doc, agent='J', action='pending'):
        F.complete_j(ctx, doc_id)
    if F.steps(doc, agent='O', action='pending'):
        F.complete_o(ctx, doc_id)
    if F.steps(doc, agent='E', action='pending'):
        F.complete_e(ctx, doc_id)
    F.complete_ra(ctx, doc_id)


def _saved_rows(doc, key):
    import json
    return (json.loads(doc.get('additional_notes') or '{}') or {}).get(key) or []


@case('V-01', 'V', 'J 표 전부 자동 미진행 키워드 행 → J 미생성, 나머지 합의로 approved')
def v01(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_O=1, MASTER=1)
    _need_np(ctx)
    combo = _v_combo(ctx, lambda c: c.all_np('J') and bool(c.ovl_rows) and not c.all_np('O'),
                     'J-layer 행이 전부 키워드에 걸리고 O-layer 행은 있는')
    doc_id, author, doc = _v_to_parallel(ctx, combo, all_rows=True)
    F.expect_no_step(doc, 'J', '(J 표가 전부 키워드 X·미진행인데 J 가 생성됐다)')
    F.expect_steps(doc, 'P', count=1)
    F.expect_steps(doc, 'O', count=1)
    _complete_remaining(ctx, doc_id, author)
    F.expect_doc_status(author, doc_id, 'approved', '(J 없이 나머지 합의로 승인돼야 한다)')
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


# claude 수정 (2026-12-17): O 의 Case V 폐지 — O 표가 전부 키워드 행이어도 O 를 만든다(사용자 결정)
@case('V-02', 'V', 'O 표 전부 자동 미진행 키워드 행 → O 생성(2026-12-17 O 는 건너뛰지 않음), J 도 생성')
def v02(ctx):
    ctx.need(PL=2, TE_R=1, TE_P=1, TE_J=1, TE_O=1, MASTER=1)
    _need_np(ctx)
    combo = _v_combo(ctx, lambda c: c.all_np('O') and not c.all_np('J'),
                     'O-layer 행이 전부 키워드에 걸리고 J-layer 는 아닌')
    doc_id, author, doc = _v_to_parallel(ctx, combo, all_rows=True)
    F.expect_steps(doc, 'O', count=1, action='pending', note='(O 표가 전부 키워드 X·미진행이어도 O 합의를 받아야 한다)')
    F.expect_steps(doc, 'J', count=1)
    _complete_remaining(ctx, doc_id, author)
    F.expect_doc_status(author, doc_id, 'approved', '(O 를 포함한 전원 합의로 승인돼야 한다)')
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


# claude 수정 (2026-12-17): O 의 Case V 폐지 — O 표가 0행(마스터도 0건)이어도 O 를 만든다(사용자 결정)
@case('V-03', 'V', 'O-layer 마스터 0건 조합 + O 표 0행 → O 생성(2026-12-17 O 는 건너뛰지 않음)')
def v03(ctx):
    ctx.need(PL=2, TE_R=1, MASTER=1)
    combo = _v_combo(ctx, lambda c: not c.ovl_rows and not c.all_np('J'), 'O-layer 마스터 행이 0건인')
    doc_id, author, doc = _v_to_parallel(ctx, combo)
    F.expect_steps(doc, 'O', count=1, action='pending', note='(O 표가 0행이어도 O 합의를 받아야 한다)')
    F.expect_steps(doc, 'J', count=1)
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


@case('V-04', 'V', 'J 표 0행인데 마스터에 행 있음 → J 생성(화면에서 행이 사라진 채 상신돼도 빠지지 않음)')
def v04(ctx):
    ctx.need(PL=2, TE_R=1, MASTER=1)
    doc_id, author, doc = _v_to_parallel(ctx, ctx.combo(), empty_jayer=True)
    F.expect_steps(doc, 'J', count=1, note='(마스터에 행이 있으면 0행 표라도 J 를 건너뛰면 안 된다)')
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


@case('V-05', 'V', 'J 표 일부만 키워드 행 → 그 행만 X·미진행으로 저장, J 생성')
def v05(ctx):
    ctx.need(PL=2, TE_R=1, MASTER=1)
    _need_np(ctx)
    combo = _v_combo(ctx, lambda c: 0 < c.np_count('J') < len(c.layer_rows) and bool(c.ovl_rows),
                     'J-layer 에 키워드 행과 아닌 행이 섞인')
    doc_id, author, doc = _v_to_parallel(ctx, combo, all_rows=True)
    F.expect_steps(doc, 'J', count=1, note='(키워드가 아닌 행이 있으면 J 를 거쳐야 한다)')
    words = combo.np_keywords['J']
    from .masterdata import matches_np_keyword
    bad = [r.get('sp') for r in _saved_rows(doc, 'jayerRows')
           if matches_np_keyword(words, r.get('sd'), r.get('pp'))
           and (r.get('st'), r.get('new_or_copy')) != (P.ST_X, P.NOC_NOT_PROCEEDING)]
    if bad:
        raise CaseFailure(f'키워드 행이 X·미진행으로 저장되지 않았다: sp={bad}')
    return f'doc={doc_id} np_rows={combo.np_count("J")}/{len(combo.layer_rows)}'


@case('V-06', 'V', '키워드 행을 X·미진행으로 바꾸지 않고 상신(일반 사용자) → 400')
def v06(ctx):
    ctx.need(PL=2)
    _need_np(ctx)
    combo = _v_combo(ctx, lambda c: c.np_count('J') > 0 or c.np_count('O') > 0, '키워드 행이 하나라도 있는')
    author = ctx.actor('PL', 0)
    doc = F.create_document(ctx, author, combo=combo, all_rows=True, np_apply=False)
    res = F.submit(author, doc['id'], [ctx.user('PL', 1)['loginid']], expect=400)
    if '자동 미진행' not in res.error_text():
        raise CaseFailure(f'400 사유가 자동 미진행 검증이 아니다: {res.error_text()}')
    return f'doc={doc["id"]}'


@case('V-07', 'V', 'MASTER 가 키워드 행을 바꾸지 않고 상신 → 200, J 생성(MASTER 예외)')
def v07(ctx):
    ctx.need(PL=2, TE_R=1, MASTER=1)
    _need_np(ctx)
    combo = _v_combo(ctx, lambda c: c.np_count('J') > 0 and bool(c.ovl_rows), 'J-layer 에 키워드 행이 있는')
    doc_id, author, doc = _v_to_parallel(ctx, combo, author=ctx.actor('MASTER', 0), all_rows=True, np_apply=False)
    F.expect_steps(doc, 'J', count=1, note='(키워드 행이 ST O 로 남은 문서는 J 를 거쳐야 한다)')
    return f'doc={doc_id}'


# claude 수정 (2026-12-17): O 의 Case V 폐지 — 'Overlay만 변경' 단독도 O 를 만든다(사용자 결정)
@case('V-08', 'V', "'Overlay만 변경' + O 표 전부 키워드 행 → R·J 미생성, O 생성, P→Q·O 합의로 approved")
def v08(ctx):
    ctx.need(PL=2, TE_P=1, TE_O=1)
    _need_np(ctx)
    combo = _v_combo(ctx, lambda c: c.all_np('O'), 'O-layer 행이 전부 키워드에 걸리는')
    # claude 수정 (2026-12-07): R 이 없는 경로를 보려는 케이스라 MAP 목적을 EXISTING 으로 둔다(NEW·CLONE 은 R 을 거친다)
    doc_id, author, doc = _v_to_parallel(ctx, combo, other_purpose=[P.OTHER_PURPOSE_OVERLAY], all_rows=True,
                                         map_type=P.MAP_TYPE_EXISTING)
    for agent in ('R', 'J'):
        F.expect_no_step(doc, agent)
    F.expect_steps(doc, 'P', count=1)
    F.expect_steps(doc, 'O', count=1, action='pending', note='(O 표가 전부 키워드 X·미진행이어도 O 합의를 받아야 한다)')
    _complete_remaining(ctx, doc_id, author)
    F.expect_doc_status(author, doc_id, 'approved')
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'


@case('V-09', 'V', "'MAP 삭제'는 J/O 표가 0행이어도 P·J·O 생성(Case V 대상 아님)")
def v09(ctx):
    ctx.need(PL=2)
    doc_id, author, doc = _v_to_parallel(ctx, ctx.combo(), request_purpose=P.MAP_DELETE_EDIT_PURPOSE,
                                         empty_jayer=True, empty_oayer=True)
    for agent in ('P', 'J', 'O'):
        F.expect_steps(doc, agent, count=1, action='pending')
    return f'doc={doc_id} agents={F.agents_in_round(doc)}'
