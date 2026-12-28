import type { TFunction } from 'i18next';
import {
  getDocTableRows, getFinalCompletionDate, getLastRejectionInfo, isMyDocument,
  hasActiveStageStep, getStagePendingEnteredAt, getDocDetailFields, StageCell, StageCellSlot,
  buildAdiCdTargets, groupAdiTargetsByProcessId, isLayerDriftVisible, getDisplayStatus,
  hasInvolvedConfirmTarget, getCurrentZoneArrivedAt,
} from './approvalTable';
import { ApprovalStepFrontend, RequestDocument } from '../types';

// 번역 결과의 정확한 문구는 검증 대상이 아니므로 키를 그대로 돌려주는 스텁을 쓴다.
const t = ((key: string) => key) as unknown as TFunction;

let nextId = 1;
const makeStep = (overrides: Partial<ApprovalStepFrontend>): ApprovalStepFrontend => ({
  id: nextId++,
  agent: 'R',
  action: 'pending',
  acted_at: null,
  round: 1,
  ...overrides,
});

const makeDoc = (steps: ApprovalStepFrontend[]): RequestDocument => ({
  id: 1,
  title: 'doc',
  requester_name: '요청자',
  requester_email: 'req@c.com',
  requester_department: 'dept',
  product_name: 'PROD-1',
  reference_materials: '',
  additional_notes: '{}',
  status: 'under_review',
  production_date: null,
  created_at: '2026-08-06T00:00:00Z',
  updated_at: '2026-08-06T00:00:00Z',
  submitted_at: '2026-08-06T00:00:00Z',
  approval_steps: steps,
});

// MAP 삭제 문서 — request_purpose 를 additional_notes 에 심어야 isMapDeleteEditDoc 이 인식한다.
const makeMdeDoc = (steps: ApprovalStepFrontend[]): RequestDocument => ({
  ...makeDoc(steps),
  additional_notes: JSON.stringify({ detail: { request_purpose: 'MAP 삭제' } }),
});

/** 그리드 한 행을 꺼낸다(병렬 단계 문서는 항상 1행). */
const gridOf = (doc: RequestDocument): StageCell[] => {
  const rows = getDocTableRows(doc, t);
  expect(rows).toHaveLength(1);
  expect(rows[0].pathKey).toBe('grid');
  return rows[0].cells!;
};

const cellAt = (doc: RequestDocument, slot: StageCellSlot): StageCell =>
  gridOf(doc).find((c) => c.slot === slot)!;

describe('getDocTableRows — 병렬 이전 구간은 기존 단일 행 그대로', () => {
  // (2026-08) PL 검토 단계는 지정 검토자와 영업/기술지원 합의자(SA)가 병렬이라
  // 단일 행이 아니라 1열 2줄 그리드로 그린다.
  it('PL 검토중: 미합의 PL 이름을 이어 붙인 PL 칸 + 합의자 미지정이면 해당없음', () => {
    const doc = makeDoc([
      makeStep({ agent: 'PL', action: 'pending', assignee_name: '박피엘', assignee_loginid: 'pl1' }),
      makeStep({ agent: 'PL', action: 'pending', assignee_name: '김피엘', assignee_loginid: 'pl2' }),
    ]);
    const rows = getDocTableRows(doc, t);
    expect(rows).toHaveLength(1);
    expect(rows[0].pathKey).toBe('grid');
    expect(rows[0].gridColumns).toBe(1);
    expect(rows[0].cells!.map((c) => c.slot)).toEqual(['PL', 'SA']);

    const pl = rows[0].cells!.find((c) => c.slot === 'PL')!;
    expect(pl.state).toBe('review');
    expect(pl.name).toBe('박피엘 / 김피엘');

    const sa = rows[0].cells!.find((c) => c.slot === 'SA')!;
    expect(sa.state).toBe('na');
  });

  it('PL 검토중 + 합의자 지정: 합의자 칸이 검토중으로 함께 표시된다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'PL', action: 'pending', assignee_name: '박피엘', assignee_loginid: 'pl1' }),
      makeStep({ agent: 'SA', action: 'pending', assignee_name: '이영업', assignee_loginid: 'sa1' }),
    ]);
    const sa = getDocTableRows(doc, t)[0].cells!.find((c) => c.slot === 'SA')!;
    expect(sa.state).toBe('review');
    expect(sa.name).toBe('이영업');
  });

  it('PL 전원 합의 후에도 합의자가 남아 있으면 PL 검토 단계가 이어진다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'PL', action: 'approved', assignee_name: '박피엘' }),
      makeStep({ agent: 'SA', action: 'pending', assignee_name: '이영업', assignee_loginid: 'sa1' }),
    ]);
    const rows = getDocTableRows(doc, t);
    expect(rows[0].pathKey).toBe('grid');
    expect(rows[0].cells!.find((c) => c.slot === 'PL')!.state).toBe('done');
    expect(rows[0].cells!.find((c) => c.slot === 'SA')!.state).toBe('review');
  });

  it('RFG 담당자 미지정: 단일 행 + 대기중', () => {
    const doc = makeDoc([makeStep({ agent: 'R', action: 'pending' })]);
    const rows = getDocTableRows(doc, t);
    expect(rows[0].pathKey).toBe('single');
    expect(rows[0].pathStatus).toBe('unassigned');
  });

  it('RFG 합의 후 검토자(RV) 단계도 단일 행으로 남는다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved', assignee_name: '김철수' }),
      makeStep({ agent: 'RV', action: 'pending', assignee_loginid: 'rv1', assignee_name: '이검토' }),
    ]);
    const rows = getDocTableRows(doc, t);
    expect(rows[0].pathKey).toBe('single');
    // 라벨은 '검토자' 가 아니라 단계명 RFG 다(2026-08) — 아래 stageLabel describe 참고
    expect(rows[0].stageText).toBe('approval.agent_R(이검토)');
  });
});

// claude 수정 (2026-11-13): 2구역 R ∥ System R(RS) 그리드 테스트 추가
describe('getDocTableRows — 2구역: R ∥ System R 1열 2줄 그리드', () => {
  it('R·RS 가 모두 대기면 RFG 대기중 + System R 대기중, 칸 순서는 R → RS', () => {
    const doc = makeDoc([
      makeStep({ agent: 'PL', action: 'approved' }),
      makeStep({ agent: 'R', action: 'pending' }),
      makeStep({ agent: 'RS', action: 'pending' }),
    ]);
    const rows = getDocTableRows(doc, t);
    expect(rows).toHaveLength(1);
    expect(rows[0].pathKey).toBe('grid');
    expect(rows[0].gridColumns).toBe(1);
    expect(rows[0].cells!.map((c) => [c.slot, c.label, c.state])).toEqual([
      ['R', 'approval.agent_R', 'wait'],
      ['RS', 'approval.agent_RS', 'wait'],
    ]);
  });

  it('R 이 끝나고 RS 만 남으면 RFG 완료 + System R 대기중(이름 없음)', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved', assignee_name: '김철수', assignee_loginid: 'r1' }),
      makeStep({ agent: 'RS', action: 'pending' }),
    ]);
    expect(cellAt(doc, 'R').state).toBe('done');
    expect(cellAt(doc, 'RS')).toEqual({ slot: 'RS', label: 'approval.agent_RS', state: 'wait' });
  });

  it('RS 가 먼저 합의되고 R 검토자(RV)가 남으면 RFG 칸은 검토중 + 검토자 이름', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved', assignee_name: '김철수', assignee_loginid: 'r1' }),
      makeStep({ agent: 'RV', action: 'pending', assignee_name: '이검토', assignee_loginid: 'rv1' }),
      makeStep({ agent: 'RS', action: 'approved', acted_by_name: 'System R' }),
    ]);
    expect(cellAt(doc, 'R')).toMatchObject({ state: 'review', name: '이검토' });
    expect(cellAt(doc, 'RS').state).toBe('done');
  });

  it("중단 '요청중' 칩은 대상인 R 칸에만 붙는다(RS 는 확인 대상이 아니다)", () => {
    const rStep = makeStep({ agent: 'R', action: 'pending', assignee_loginid: 'r1', assignee_name: '김철수' });
    const doc: RequestDocument = {
      ...makeDoc([rStep, makeStep({ agent: 'RS', action: 'pending' })]),
      pause_request: {
        id: 1, state: 'requested', reason: '수정 필요', requester_name: '요청자',
        round: 1, target_step_ids: [rStep.id], confirmed_step_ids: [],
        created_at: '2026-08-10T00:00:00Z',
      },
    };
    expect(cellAt(doc, 'R').pauseRequested).toBe(true);
    expect(cellAt(doc, 'RS').pauseRequested).toBeUndefined();
  });

  it('System R 반려 문서는 단일 행에 이름 없이 System R 로 표시된다', () => {
    const doc: RequestDocument = {
      ...makeDoc([
        makeStep({ agent: 'R', action: 'pending' }),
        makeStep({ agent: 'RS', action: 'rejected', acted_by_name: 'System R' }),
      ]),
      status: 'rejected',
    };
    const rows = getDocTableRows(doc, t);
    expect(rows[0].pathKey).toBe('single');
    expect(rows[0].stageText).toBe('approval.agent_RS');
  });

  it('RS 가 없는 회차(System R 도입 전에 R 이 생성된 문서)는 기존 단일 행 그대로다', () => {
    const doc = makeDoc([makeStep({ agent: 'R', action: 'pending' })]);
    expect(getDocTableRows(doc, t)[0].pathKey).toBe('single');
  });

  it('RS 가 담당자 없이 대기 중이어도 문서 상태를 미지정(unassigned)으로 보지 않는다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved', assignee_loginid: 'r1' }),
      makeStep({ agent: 'RS', action: 'pending' }),
    ]);
    expect(getDisplayStatus(doc)).toBe('under_review');
  });
});

describe('getDocTableRows — 병렬 그리드: 6칸 고정 배치', () => {
  const fullDoc = () => ({
    ...makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'P', action: 'pending' }),
      makeStep({ agent: 'J', action: 'pending' }),
      makeStep({ agent: 'O', action: 'pending' }),
      makeStep({ agent: 'E', action: 'pending' }),
      makeStep({ agent: 'RA', action: 'pending', assignee_loginid: 'fixed', assignee_name: '정고정' }),
      makeStep({ agent: 'PA', action: 'pending', assignee_loginid: 'extra', assignee_name: '이순신' }),
    ]),
    post_approver_fixed_loginid: 'fixed',
  });

  it('칸 순서는 항상 고정후결자 → P → J → OVL → MASK → 추가후결자 (3행 2열)', () => {
    expect(gridOf(fullDoc()).map((c) => c.slot))
      .toEqual(['RA_FIXED', 'P', 'J', 'O', 'E', 'RA_EXTRA']);
  });

  // claude 수정 (2026-12-01): 후결자 분리 — 고정/추가 구분이 loginid 가 아니라 agent(RA/PA)
  it('R 후결자(RA)와 제품 후결자(PA)를 agent 로 분리한다', () => {
    const doc = fullDoc();
    expect(cellAt(doc, 'RA_FIXED').name).toBe('정고정');
    expect(cellAt(doc, 'RA_EXTRA').name).toBe('이순신');
  });

  it('경로에 없는 단계는 사라지지 않고 해당없음으로 남는다(비 plel + 추가 후결자 미지정)', () => {
    const doc = {
      ...makeDoc([
        makeStep({ agent: 'R', action: 'approved' }),
        makeStep({ agent: 'P', action: 'pending' }),
        makeStep({ agent: 'J', action: 'pending' }),
        makeStep({ agent: 'O', action: 'pending' }),
        makeStep({ agent: 'RA', action: 'pending', assignee_loginid: 'fixed', assignee_name: '정고정' }),
      ]),
      post_approver_fixed_loginid: 'fixed',
    };
    expect(cellAt(doc, 'E').state).toBe('na');
    expect(cellAt(doc, 'RA_EXTRA').state).toBe('na');
    expect(cellAt(doc, 'P').state).toBe('wait');
  });

  it('Only MAP: P·J·O·MASK 가 전부 해당없음이고 후결자만 진행한다', () => {
    const doc = {
      ...makeDoc([
        makeStep({ agent: 'R', action: 'approved' }),
        makeStep({ agent: 'RA', action: 'pending', assignee_loginid: 'fixed', assignee_name: '정고정' }),
      ]),
      post_approver_fixed_loginid: 'fixed',
    };
    expect(gridOf(doc).map((c) => c.state))
      .toEqual(['review', 'na', 'na', 'na', 'na', 'na']);
  });
});

describe('getDocTableRows — 칸 상태 판정', () => {
  const withParallel = (extra: ApprovalStepFrontend[]) =>
    makeDoc([makeStep({ agent: 'R', action: 'approved' }), ...extra]);

  it('미선점 pending = 대기중, 선점 pending = 검토중', () => {
    const waiting = withParallel([makeStep({ agent: 'P', action: 'pending' })]);
    expect(cellAt(waiting, 'P').state).toBe('wait');

    const claimed = withParallel([
      makeStep({ agent: 'P', action: 'pending', assignee_loginid: 'p1', assignee_name: '박영희' }),
    ]);
    expect(cellAt(claimed, 'P').state).toBe('review');
  });

  it('대기중 칸에는 이름을 표시하지 않는다', () => {
    const doc = withParallel([makeStep({ agent: 'P', action: 'pending', assignee_name: '박영희' })]);
    expect(cellAt(doc, 'P')).toEqual({ slot: 'P', label: 'approval.agent_P', state: 'wait', next: { slot: 'Q', label: 'approval.agent_Q', state: 'wait' } });
  });

  it('완료 칸에는 이름을 표시하지 않는다', () => {
    const doc = withParallel([
      makeStep({ agent: 'P', action: 'approved', assignee_name: '박영희' }),
      makeStep({ agent: 'O', action: 'pending' }),
    ]);
    expect(cellAt(doc, 'P')).toEqual({ slot: 'P', label: 'approval.agent_P', state: 'done', next: { slot: 'Q', label: 'approval.agent_Q', state: 'na' } });
  });

  it('JOB·OVL 은 선점돼도 이름을 노출하지 않는다(기존 비대칭 규칙 유지)', () => {
    const doc = withParallel([
      makeStep({ agent: 'J', action: 'pending', assignee_loginid: 'j1', assignee_name: '최잡' }),
      makeStep({ agent: 'O', action: 'pending', assignee_loginid: 'o1', assignee_name: '한오브' }),
    ]);
    expect(cellAt(doc, 'J')).toEqual({ slot: 'J', label: 'approval.agent_J', state: 'review' });
    expect(cellAt(doc, 'O')).toEqual({ slot: 'O', label: 'approval.agent_O', state: 'review' });
  });

  it('MASK 는 선점 시 담당자 이름을 표시한다', () => {
    const doc = withParallel([
      makeStep({ agent: 'E', action: 'pending', assignee_loginid: 'e1', assignee_name: '강동원' }),
    ]);
    expect(cellAt(doc, 'E').name).toBe('강동원');
  });
});

describe('getDocTableRows — 검토자 단계에서도 단계명이 유지된다', () => {
  it('P 담당자 합의 후 PV 가 남으면 라벨은 PHPSI 그대로, 이름만 미합의 검토자로 바뀐다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'P', action: 'approved', assignee_name: '박영희' }),
      makeStep({ agent: 'PV', action: 'pending', assignee_loginid: 'pv1', assignee_name: '최민수' }),
      makeStep({ agent: 'PV', action: 'pending', assignee_loginid: 'pv2', assignee_name: '정검토' }),
      makeStep({ agent: 'O', action: 'pending' }),
    ]);
    expect(cellAt(doc, 'P')).toEqual({
      slot: 'P', label: 'approval.agent_P', state: 'review', name: '최민수 / 정검토', next: { slot: 'Q', label: 'approval.agent_Q', state: 'wait' },
    });
  });

  it('검토자 일부만 합의하면 미합의자 이름만 남는다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'E', action: 'approved', assignee_name: '강동원' }),
      makeStep({ agent: 'EV', action: 'approved', assignee_name: '김검토' }),
      makeStep({ agent: 'EV', action: 'pending', assignee_loginid: 'ev2', assignee_name: '이검토' }),
      makeStep({ agent: 'O', action: 'pending' }),
    ]);
    expect(cellAt(doc, 'E').name).toBe('이검토');
  });

  it('담당자+검토자 전원 합의해야 완료다', () => {
    const notDone = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'P', action: 'approved', assignee_name: '박영희' }),
      makeStep({ agent: 'PV', action: 'pending', assignee_name: '최민수' }),
    ]);
    expect(cellAt(notDone, 'P').state).toBe('review');

    const done = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'P', action: 'approved', assignee_name: '박영희' }),
      makeStep({ agent: 'PV', action: 'approved', assignee_name: '최민수' }),
    ]);
    expect(cellAt(done, 'P').state).toBe('done');
  });

  it('후결자 여러 명 중 일부만 합의하면 미합의자만 남는다', () => {
    const doc = {
      ...makeDoc([
        makeStep({ agent: 'R', action: 'approved' }),
        makeStep({ agent: 'PA', action: 'approved', assignee_loginid: 'x', assignee_name: '유관순' }),
        makeStep({ agent: 'PA', action: 'pending', assignee_loginid: 'y', assignee_name: '이순신' }),
      ]),
      post_approver_fixed_loginid: 'fixed',
    };
    expect(cellAt(doc, 'RA_EXTRA')).toEqual({
      slot: 'RA_EXTRA', label: 'approval.stage_post_extra', state: 'review', name: '이순신',
    });
  });
});

// claude 수정 (2026-12-28): Q 는 칸을 따로 두지 않고 P 칸에 `PHPSI → QQQ` 한 줄로 이어 보여준다
describe('getDocTableRows — P 칸에 이어지는 Q', () => {
  const qOf = (steps: ApprovalStepFrontend[]) => cellAt(makeDoc([makeStep({ agent: 'R', action: 'approved' }), ...steps]), 'P').next!;
  const pDone = () => makeStep({ agent: 'P', action: 'approved', assignee_name: '박영희' });

  it('칸은 6칸 그대로이고 Q 는 P 칸에만 붙는다', () => {
    const cells = gridOf(makeDoc([makeStep({ agent: 'R', action: 'approved' }), makeStep({ agent: 'P' })]));
    expect(cells).toHaveLength(6);
    expect(cells.filter((c) => c.next).map((c) => c.slot)).toEqual(['P']);
  });

  it('P 가 끝나기 전(검토자 PV 가 남은 때 포함)에는 대기중이다', () => {
    expect(qOf([makeStep({ agent: 'P', assignee_loginid: 'p1' })]).state).toBe('wait');
    expect(qOf([pDone(), makeStep({ agent: 'PV', assignee_loginid: 'pv1' })]).state).toBe('wait');
  });

  it('Q 가 열리면 P 는 완료, Q 는 대기중 → 검토중(이름) → 검토자 이름 → 완료로 바뀐다', () => {
    expect(qOf([pDone(), makeStep({ agent: 'Q' })]).state).toBe('wait');
    expect(qOf([pDone(), makeStep({ agent: 'Q', assignee_loginid: 'q1', assignee_name: '카리나' })]))
      .toEqual({ slot: 'Q', label: 'approval.agent_Q', state: 'review', name: '카리나' });
    const qDone = makeStep({ agent: 'Q', action: 'approved', assignee_name: '카리나' });
    expect(qOf([pDone(), qDone, makeStep({ agent: 'QV', assignee_loginid: 'q2', assignee_name: '윈터' })]))
      .toEqual({ slot: 'Q', label: 'approval.agent_Q', state: 'review', name: '윈터' });
    expect(qOf([pDone(), qDone]).state).toBe('done');
  });

  it('Q 도입 전에 P 가 끝난 회차와 Only MAP 은 해당없음이고, 그리드 완료 판정을 막지 않는다', () => {
    expect(qOf([pDone(), makeStep({ agent: 'O' })]).state).toBe('na');
    expect(qOf([makeStep({ agent: 'RA', assignee_loginid: 'f' })]).state).toBe('na');
  });

  it('중단이 확정되면 Q 도 PAUSE 로 덮고, 요청중 칩은 대상인 Q 에만 붙는다', () => {
    const q = makeStep({ agent: 'Q', assignee_loginid: 'q1', assignee_name: '카리나' });
    const base = makeDoc([makeStep({ agent: 'R', action: 'approved' }), pDone(), q]);
    expect(cellAt({ ...base, status: 'pause' }, 'P').next).toEqual({ slot: 'Q', label: 'approval.agent_Q', state: 'pause' });
    const requested = cellAt({
      ...base,
      pause_request: {
        id: 1, state: 'requested', reason: '', requester_name: '요청자', round: 1,
        target_step_ids: [q.id], confirmed_step_ids: [], created_at: '2026-12-28T00:00:00Z',
      },
    }, 'P');
    expect(requested.pauseRequested).toBeUndefined();
    expect(requested.next!.pauseRequested).toBe(true);
  });

  it('Q 는 담당자가 없어도 미지정이 아니고, 기한이 없어 최종 완료예정에 들어가지 않는다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'P', action: 'approved', due_date: '2026-08-10' }), makeStep({ agent: 'Q' }),
    ]);
    expect(getDisplayStatus(doc)).toBe('under_review');
    expect(getFinalCompletionDate(doc)).toBe(getFinalCompletionDate(makeDoc([
      makeStep({ agent: 'P', action: 'approved', due_date: '2026-08-10' }),
    ])));
  });

  it('Q·QV 가 진행 중이면 QQQ 탭에만 잡힌다', () => {
    const q = makeDoc([pDone(), makeStep({ agent: 'Q' })]);
    const qv = makeDoc([pDone(), makeStep({ agent: 'Q', action: 'approved' }), makeStep({ agent: 'QV' })]);
    [q, qv].forEach((doc) => {
      expect(hasActiveStageStep(doc, 'Q')).toBe(true);
      expect(hasActiveStageStep(doc, 'P')).toBe(false);
    });
  });
});

describe('getDocTableRows — MAP 삭제: 2구역(P·J·O) 그리드 → 3구역(R) 단독 행', () => {
  const mde = (steps: ApprovalStepFrontend[]) => makeMdeDoc([
    makeStep({ agent: 'P', action: 'approved' }),
    makeStep({ agent: 'J', action: 'approved' }),
    makeStep({ agent: 'O', action: 'approved' }),
    ...steps,
  ]);

  it('2구역 진행 중에는 그리드로 보여주고, RFG(R) 자리는 후결자가 아니라 항상 해당없음이다', () => {
    const doc = makeMdeDoc([
      makeStep({ agent: 'P', action: 'pending', assignee_loginid: 'p1', assignee_name: '박담당' }),
      makeStep({ agent: 'J', action: 'pending' }),
      makeStep({ agent: 'O', action: 'pending' }),
    ]);
    expect(cellAt(doc, 'RA_FIXED').state).toBe('na');
    expect(cellAt(doc, 'RA_EXTRA').state).toBe('na');
    expect(cellAt(doc, 'E').state).toBe('na');
    expect(cellAt(doc, 'P').state).toBe('review');
  });

  it('2구역이 모두 합의되어 R 이 생성되면 그리드가 아니라 R 단독 행으로 전환된다(끝난 2구역은 더 이상 안 보임)', () => {
    const doc = mde([makeStep({ agent: 'R', action: 'pending', assignee_loginid: 'r1', assignee_name: '김철수' })]);
    const rows = getDocTableRows(doc, t);
    expect(rows).toHaveLength(1);
    expect(rows[0].pathKey).toBe('single');
    expect(rows[0].stageText).toBe('approval.agent_R(김철수)');
    expect(rows[0].pathStatus).toBe('under_review');
  });

  it('R 담당자 미지정이면 대기중(unassigned)으로 표시된다', () => {
    const doc = mde([makeStep({ agent: 'R', action: 'pending' })]);
    const rows = getDocTableRows(doc, t);
    expect(rows[0].pathKey).toBe('single');
    expect(rows[0].pathStatus).toBe('unassigned');
  });

  it('R 합의 후 검토자(RV) 가 남으면 RV 단계로 표시된다', () => {
    const doc = mde([
      makeStep({ agent: 'R', action: 'approved', assignee_name: '김철수' }),
      makeStep({ agent: 'RV', action: 'pending', assignee_loginid: 'rv1', assignee_name: '이검토' }),
    ]);
    const rows = getDocTableRows(doc, t);
    expect(rows[0].pathKey).toBe('single');
    expect(rows[0].stageText).toBe('approval.agent_R(이검토)');
    expect(rows[0].pathStatus).toBe('under_review');
  });

  it('R(+RV) 까지 모두 합의되면 완료로 표시된다', () => {
    const doc = { ...mde([makeStep({ agent: 'R', action: 'approved' })]), status: 'approved' as const };
    const rows = getDocTableRows(doc, t);
    expect(rows[0].pathKey).toBe('single');
    expect(rows[0].isDone).toBe(true);
    expect(rows[0].stageText).toBe('common.status_approved');
  });

  it('3구역(R) 중단(pause)은 R 단독 행으로 PAUSE 표시된다(끝난 2구역 그리드는 안 보임)', () => {
    const doc = {
      ...mde([makeStep({ agent: 'R', action: 'pending', assignee_loginid: 'r1', assignee_name: '김철수' })]),
      status: 'pause' as const,
    };
    const rows = getDocTableRows(doc, t);
    expect(rows).toHaveLength(1);
    expect(rows[0].pathKey).toBe('single');
    expect(rows[0].pathStatus).toBe('pause');
  });

  it('일반 문서의 1열 1행은 계속 고정 후결자를 가리킨다(회귀 방지)', () => {
    // 고정 후결자도 라벨이 RFG 라 라벨만으로는 MDE 의 R 담당자와 구분되지 않는다.
    // 이 칸이 실제로 어느 step 을 집는지(담당자 이름)로 확인한다.
    const doc = {
      ...makeDoc([
        makeStep({ agent: 'R', action: 'approved', assignee_name: '김철수' }),
        makeStep({ agent: 'P', action: 'pending' }),
        makeStep({ agent: 'RA', action: 'pending', assignee_loginid: 'fixed', assignee_name: '정고정' }),
      ]),
      post_approver_fixed_loginid: 'fixed',
    };
    const cell = cellAt(doc, 'RA_FIXED');
    expect(cell.name).toBe('정고정');
    expect(cell.name).not.toBe('김철수');
  });
});

describe('getDocTableRows — 반려 / 중단', () => {
  it('반려 문서는 그리드가 아니라 기존 단일 행이다', () => {
    const doc: RequestDocument = {
      ...makeDoc([
        makeStep({ agent: 'R', action: 'approved' }),
        makeStep({ agent: 'E', action: 'rejected', assignee_name: '강동원' }),
        makeStep({ agent: 'P', action: 'pending' }),
      ]),
      status: 'rejected',
    };
    const rows = getDocTableRows(doc, t);
    expect(rows[0].pathKey).toBe('single');
    expect(rows[0].pathStatus).toBe('rejected');
    expect(rows[0].stageText).toBe('approval.agent_E(강동원)');
  });

  // claude 수정 (2026-11-12): 대신 반려한 처리자(acted_by)가 있으면 담당자 대신 처리자 이름을 보여 준다
  it('대신 반려한 처리자가 있으면 담당자 대신 처리자 이름을 보여 준다', () => {
    const doc: RequestDocument = {
      ...makeDoc([
        makeStep({ agent: 'R', action: 'approved' }),
        makeStep({ agent: 'E', action: 'rejected', assignee_name: '강동원', acted_by_name: '관리자' }),
      ]),
      status: 'rejected',
    };
    expect(getDocTableRows(doc, t)[0].stageText).toBe('approval.agent_E(관리자)');
  });

  it('병렬 단계에서 중단(pause)되면 6칸을 전부 PAUSE 로 덮고 이름을 지운다', () => {
    const doc: RequestDocument = {
      ...makeDoc([
        makeStep({ agent: 'R', action: 'approved' }),
        makeStep({ agent: 'P', action: 'pending', assignee_loginid: 'p1', assignee_name: '박영희' }),
        makeStep({ agent: 'J', action: 'pending' }),
        makeStep({ agent: 'O', action: 'pending' }),
      ]),
      status: 'pause',
    };
    const cells = gridOf(doc);
    expect(cells.map((c) => c.state)).toEqual(Array(6).fill('pause'));
    expect(cells.every((c) => c.name === undefined)).toBe(true);
  });

  it('병렬 진입 이전에 중단되면 기존 단일 행 그대로다', () => {
    const doc: RequestDocument = {
      ...makeDoc([makeStep({ agent: 'R', action: 'pending' })]),
      status: 'pause',
    };
    const rows = getDocTableRows(doc, t);
    expect(rows[0].pathKey).toBe('single');
    expect(rows[0].pathStatus).toBe('pause');
  });

  it("중단 '요청중' 칩은 대상 단계 칸에만 붙는다", () => {
    const pStep = makeStep({ agent: 'P', action: 'pending', assignee_loginid: 'p1', assignee_name: '박영희' });
    const oStep = makeStep({ agent: 'O', action: 'pending' });
    const doc: RequestDocument = {
      ...makeDoc([makeStep({ agent: 'R', action: 'approved' }), pStep, oStep]),
      pause_request: {
        id: 1, state: 'requested', reason: '수정 필요', requester_name: '요청자',
        round: 1, target_step_ids: [pStep.id], confirmed_step_ids: [],
        created_at: '2026-08-10T00:00:00Z',
      },
    };
    expect(cellAt(doc, 'P').pauseRequested).toBe(true);
    expect(cellAt(doc, 'O').pauseRequested).toBeUndefined();
  });
});

describe('getFinalCompletionDate — 단계별 기한 표시는 없어졌지만 최종 완료예정은 유지된다', () => {
  it('J 의 기한이 가장 늦으면 그 날짜가 최종 완료예정일이 된다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved', due_date: '2026-08-10' }),
      makeStep({ agent: 'P', action: 'pending', due_date: '2026-08-13' }),
      makeStep({ agent: 'J', action: 'pending', due_date: '2026-08-17' }),
      makeStep({ agent: 'O', action: 'pending', due_date: '2026-08-17' }),
    ]);
    expect(getFinalCompletionDate(doc)).toBe('2026. 8. 17.');
  });

  it('P 만 남고 J·O 가 끝나도 P 의 기한이 최종 완료예정일로 남는다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved', due_date: '2026-08-10' }),
      makeStep({ agent: 'P', action: 'pending', due_date: '2026-08-20' }),
      makeStep({ agent: 'J', action: 'approved', due_date: '2026-08-17' }),
      makeStep({ agent: 'O', action: 'approved', due_date: '2026-08-17' }),
    ]);
    expect(getFinalCompletionDate(doc)).toBe('2026. 8. 20.');
  });

  it('MAP 삭제: R 이 가장 늦은 기한이면 그 날짜가 최종 완료예정일이 된다', () => {
    const doc = makeMdeDoc([
      makeStep({ agent: 'R', action: 'pending', due_date: '2026-09-01' }),
      makeStep({ agent: 'P', action: 'approved', due_date: '2026-08-12' }),
      makeStep({ agent: 'J', action: 'approved', due_date: '2026-08-12' }),
      makeStep({ agent: 'O', action: 'approved', due_date: '2026-08-14' }),
    ]);
    expect(getFinalCompletionDate(doc)).toBe('2026. 9. 1.');
  });

  it('MAP 삭제: 2구역(P·J·O) 진행 중(R 미생성)에는 R 없이 2구역 기한만 반영한다', () => {
    const doc = makeMdeDoc([
      makeStep({ agent: 'P', action: 'approved', due_date: '2026-08-12' }),
      makeStep({ agent: 'J', action: 'pending', due_date: '2026-08-17' }),
      makeStep({ agent: 'O', action: 'pending', due_date: '2026-08-14' }),
    ]);
    expect(getFinalCompletionDate(doc)).toBe('2026. 8. 17.');
  });

  it('반려 문서는 잔여 pending 의 기한이 남아 있어도 -', () => {
    const doc: RequestDocument = {
      ...makeDoc([
        makeStep({ agent: 'R', action: 'approved', due_date: '2026-08-10' }),
        makeStep({ agent: 'P', action: 'pending', due_date: '2026-08-20' }),
      ]),
      status: 'rejected',
    };
    expect(getFinalCompletionDate(doc)).toBe('-');
  });

  it('병렬 진입 전에는 -', () => {
    const doc = makeDoc([makeStep({ agent: 'R', action: 'pending', due_date: '2026-08-12' })]);
    expect(getFinalCompletionDate(doc)).toBe('-');
  });
});

describe('getLastRejectionInfo — 재상신 문서는 가장 최근 반려 회차 1건만', () => {
  it('재상신된 적 없으면(1회차) null', () => {
    const doc = makeDoc([makeStep({ agent: 'PL', action: 'pending', round: 1 })]);
    expect(getLastRejectionInfo(doc, t)).toBeNull();
  });

  it('1회차 JOB 반려 후 2회차 진행 중이면 1회차 정보를 돌려준다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'J', action: 'rejected', round: 1, acted_at: '2026-08-10T16:42:00Z' }),
      makeStep({ agent: 'PL', action: 'pending', round: 2 }),
    ]);
    expect(getLastRejectionInfo(doc, t)).toEqual({
      round: 1, stageLabel: 'approval.agent_J', rejectedAt: '2026-08-10T16:42:00Z',
    });
  });

  it('두 번 반려됐어도(1회차 OVL, 2회차 JOB) 가장 최근인 2회차만 돌려준다 — 1회차 건 나열 안 함', () => {
    const doc = makeDoc([
      makeStep({ agent: 'O', action: 'rejected', round: 1 }),
      makeStep({ agent: 'J', action: 'rejected', round: 2 }),
      makeStep({ agent: 'PL', action: 'pending', round: 3 }),
    ]);
    const info = getLastRejectionInfo(doc, t);
    expect(info?.round).toBe(2);
    expect(info?.stageLabel).toBe('approval.agent_J');
  });

  it('지금 반려 상태(status=rejected)면 null — 현재 단계 칸에 이미 표시되므로 중복 안 함', () => {
    const doc: RequestDocument = {
      ...makeDoc([
        makeStep({ agent: 'J', action: 'rejected', round: 1 }),
        makeStep({ agent: 'O', action: 'rejected', round: 2 }),
      ]),
      status: 'rejected',
    };
    expect(getLastRejectionInfo(doc, t)).toBeNull();
  });

  it('같은 회차에서 여럿이 반려됐으면(다중 PL) 라벨을 합쳐서 보여준다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'PL', action: 'rejected', round: 1, assignee_loginid: 'pl1' }),
      makeStep({ agent: 'PL', action: 'approved', round: 1, assignee_loginid: 'pl2' }),
      makeStep({ agent: 'PL', action: 'pending', round: 2 }),
    ]);
    expect(getLastRejectionInfo(doc, t)?.stageLabel).toBe('approval.agent_PL');
  });
});

describe('stageLabel — 검토자·고정 후결자도 단계명으로 표기(2026-08)', () => {
  it('R단계 검토자(RV)는 "검토자" 가 아니라 RFG 로 표기된다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved', assignee_name: '김철수' }),
      makeStep({ agent: 'RV', action: 'pending', assignee_loginid: 'rv1', assignee_name: '이검토' }),
    ]);
    expect(getDocTableRows(doc, t)[0].stageText).toBe('approval.agent_R(이검토)');
  });

  it('RV 단계에서 반려된 문서도 RFG(이름) 로 표기된다', () => {
    const doc: RequestDocument = {
      ...makeDoc([
        makeStep({ agent: 'R', action: 'approved', assignee_name: '김철수' }),
        makeStep({ agent: 'RV', action: 'rejected', assignee_name: '이검토' }),
      ]),
      status: 'rejected',
    };
    expect(getDocTableRows(doc, t)[0].stageText).toBe('approval.agent_R(이검토)');
  });

  it('그리드의 R 후결자·제품 후결자 칸 라벨', () => {
    const doc = {
      ...makeDoc([
        makeStep({ agent: 'R', action: 'approved' }),
        makeStep({ agent: 'P', action: 'pending' }),
        makeStep({ agent: 'RA', action: 'pending', assignee_loginid: 'fixed', assignee_name: '정고정' }),
        makeStep({ agent: 'PA', action: 'pending', assignee_loginid: 'extra', assignee_name: '이순신' }),
      ]),
      post_approver_fixed_loginid: 'fixed',
    };
    expect(cellAt(doc, 'RA_FIXED').label).toBe('approval.stage_post_fixed');
    expect(cellAt(doc, 'RA_EXTRA').label).toBe('approval.stage_post_extra');
  });

  // claude 수정 (2026-12-01): 후결자 분리 — 반려 단계 라벨을 agent(RA/PA)로 판정
  it('R 후결자가 반려한 문서는 R 후결자(이름), 제품 후결자는 제품 후결자(이름)', () => {
    const base = (agent: 'RA' | 'PA') => ({
      ...makeDoc([
        makeStep({ agent: 'R', action: 'approved' }),
        makeStep({ agent, action: 'rejected', assignee_loginid: 'someone', assignee_name: '반려자' }),
      ]),
      status: 'rejected' as const,
      post_approver_fixed_loginid: 'fixed',
    });
    expect(getDocTableRows(base('RA'), t)[0].stageText).toBe('approval.stage_post_fixed(반려자)');
    expect(getDocTableRows(base('PA'), t)[0].stageText).toBe('approval.stage_post_extra(반려자)');
  });
});

describe('hasActiveStageStep — 단계별 필터(agent_R/P/J/O/E)는 검토자 단계도 같은 단계로 본다', () => {
  it('R: 담당자(R) pending 이면 잡힌다', () => {
    const doc = makeDoc([makeStep({ agent: 'R', action: 'pending' })]);
    expect(hasActiveStageStep(doc, 'R')).toBe(true);
  });

  it('R: 담당자 합의 후 검토자(RV) 만 pending 이어도 R 단계로 잡힌다(회귀 방지 — 원래 버그)', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'RV', action: 'pending', assignee_loginid: 'rv1' }),
    ]);
    expect(hasActiveStageStep(doc, 'R')).toBe(true);
  });

  it('R: 담당자+검토자 모두 합의를 마치면 더 이상 잡히지 않는다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'RV', action: 'approved' }),
      makeStep({ agent: 'P', action: 'pending' }),
    ]);
    expect(hasActiveStageStep(doc, 'R')).toBe(false);
  });

  it('P: 담당자 합의 후 검토자(PV) 만 pending 이어도 P 단계로 잡힌다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'P', action: 'approved' }),
      makeStep({ agent: 'PV', action: 'pending', assignee_loginid: 'pv1' }),
    ]);
    expect(hasActiveStageStep(doc, 'P')).toBe(true);
  });

  it('E: 담당자 합의 후 검토자(EV) 만 pending 이어도 E 단계로 잡힌다(2026-08부터 검토자 필수라 상시 발생)', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'E', action: 'approved' }),
      makeStep({ agent: 'EV', action: 'pending', assignee_loginid: 'ev1' }),
    ]);
    expect(hasActiveStageStep(doc, 'E')).toBe(true);
  });

  it('J/O: 검토자 단계 자체가 없어 담당자 pending 만 판정 대상이다', () => {
    const jDoc = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'J', action: 'pending', assignee_loginid: 'j1' }),
    ]);
    expect(hasActiveStageStep(jDoc, 'J')).toBe(true);

    const jDone = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'J', action: 'approved' }),
      makeStep({ agent: 'O', action: 'pending' }),
    ]);
    expect(hasActiveStageStep(jDone, 'J')).toBe(false);
  });

  it('반려 문서의 잔여 pending 단계로는 잡히지 않는다(status 가드 유지)', () => {
    const doc: RequestDocument = {
      ...makeDoc([
        makeStep({ agent: 'R', action: 'approved' }),
        makeStep({ agent: 'RV', action: 'pending' }),
      ]),
      status: 'rejected',
    };
    expect(hasActiveStageStep(doc, 'R')).toBe(false);
  });
});

// claude 수정 (2026-11-16): System R(RS)도 RFG(agent_R) 탭에 잡히는지 고정
describe('hasActiveStageStep — RFG(agent_R) 탭은 System R(RS)도 R 단계로 본다', () => {
  it('R 합의 후 RS 만 pending 이어도 R 단계로 잡힌다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'RS', action: 'pending' }),
    ]);
    expect(hasActiveStageStep(doc, 'R')).toBe(true);
  });

  it('R·RS 모두 합의하고 3구역으로 넘어가면 잡히지 않는다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'RS', action: 'approved' }),
      makeStep({ agent: 'P', action: 'pending' }),
    ]);
    expect(hasActiveStageStep(doc, 'R')).toBe(false);
  });

  it('이전 회차에 남은 RS pending 으로는 잡히지 않는다(현재 회차만 본다)', () => {
    const doc = makeDoc([
      makeStep({ agent: 'RS', action: 'pending', round: 1 }),
      makeStep({ agent: 'PL', action: 'pending', round: 2 }),
    ]);
    expect(hasActiveStageStep(doc, 'R')).toBe(false);
  });

  it('정렬 키: R 합의 후 RS 만 pending 이면 RS 진입 시각을 쓴다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved', created_at: '2026-11-01T00:00:00Z' }),
      makeStep({ agent: 'RS', action: 'pending', created_at: '2026-11-02T00:00:00Z' }),
    ]);
    expect(getStagePendingEnteredAt(doc, 'R')).toBe('2026-11-02T00:00:00Z');
  });
});

describe('hasActiveStageStep — PL(1구역) 탭은 PL·SA 중 하나라도 pending 이면 잡는다', () => {
  it('PL 만 pending 이면 잡힌다', () => {
    const doc = makeDoc([makeStep({ agent: 'PL', action: 'pending' })]);
    expect(hasActiveStageStep(doc, 'PL')).toBe(true);
  });

  it('PL 합의 후 SA 만 pending 이어도 잡힌다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'PL', action: 'approved' }),
      makeStep({ agent: 'SA', action: 'pending' }),
    ]);
    expect(hasActiveStageStep(doc, 'PL')).toBe(true);
  });

  it('PL·SA 모두 합의를 마치고 R 단계로 넘어가면 잡히지 않는다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'PL', action: 'approved' }),
      makeStep({ agent: 'SA', action: 'approved' }),
      makeStep({ agent: 'R', action: 'pending' }),
    ]);
    expect(hasActiveStageStep(doc, 'PL')).toBe(false);
  });
});

describe('getStagePendingEnteredAt — 단계별 필터 정렬 키도 검토자 단계를 인식한다', () => {
  it('검토자(RV) 만 pending 이어도 그 시각을 진입 시각으로 쓴다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved', created_at: '2026-08-01T00:00:00Z' }),
      makeStep({ agent: 'RV', action: 'pending', created_at: '2026-08-05T00:00:00Z' }),
    ]);
    expect(getStagePendingEnteredAt(doc, 'R')).toBe('2026-08-05T00:00:00Z');
  });

  it('해당 단계에 pending 이 없으면 빈 문자열', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'RV', action: 'approved' }),
    ]);
    expect(getStagePendingEnteredAt(doc, 'R')).toBe('');
  });
});

describe('isMyDocument — 결재현황 MY 탭 / 홈 나의 의뢰 현황 공용 판정', () => {
  const me = { role: 'PL', username: 'me', name: '나' };

  const docBy = (requesterName: string, steps: ApprovalStepFrontend[] = []): RequestDocument => ({
    ...makeDoc(steps),
    requester_name: requesterName,
  });

  it('MASTER 는 전체, 역할 없음(NONE)은 없음', () => {
    const doc = docBy('남');
    expect(isMyDocument(doc, { role: 'MASTER', username: 'm', name: 'M' })).toBe(true);
    expect(isMyDocument(doc, { role: 'NONE', username: 'n', name: 'N' })).toBe(false);
    expect(isMyDocument(doc, { role: null, username: 'n', name: 'N' })).toBe(false);
  });

  it('PL: 내가 작성한 문서는 상태와 무관하게 잡힌다', () => {
    const draft: RequestDocument = { ...docBy('나'), status: 'draft' };
    expect(isMyDocument(draft, me)).toBe(true);
  });

  it('PL: 내가 담당인 PL 단계가 pending 이면 잡힌다', () => {
    const doc = docBy('남', [makeStep({ agent: 'PL', action: 'pending', assignee_loginid: 'me' })]);
    expect(isMyDocument(doc, me)).toBe(true);
  });

  it('PL: 내가 이미 합의한 문서는 빠진다', () => {
    const doc = docBy('남', [
      makeStep({ agent: 'PL', action: 'approved', assignee_loginid: 'me' }),
      makeStep({ agent: 'R', action: 'pending', assignee_loginid: 'other' }),
    ]);
    expect(isMyDocument(doc, me)).toBe(false);
  });

  it('PL: 추가 후결자(RA)로 지정된 문서도 잡힌다', () => {
    const doc = docBy('남', [
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'P', action: 'pending' }),
      makeStep({ agent: 'RA', action: 'pending', assignee_loginid: 'me', assignee_name: '나' }),
    ]);
    expect(isMyDocument(doc, me)).toBe(true);
  });

  it('TE_*: 내가 담당인 pending 단계가 있으면 잡히고, 합의를 마치면 빠진다', () => {
    const teP = { role: 'TE_P', username: 'p1', name: '박영희' };
    const pending = docBy('남', [
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'P', action: 'pending', assignee_loginid: 'p1' }),
    ]);
    const approved = docBy('남', [
      makeStep({ agent: 'R', action: 'approved' }),
      makeStep({ agent: 'P', action: 'approved', assignee_loginid: 'p1' }),
    ]);
    expect(isMyDocument(pending, teP)).toBe(true);
    expect(isMyDocument(approved, teP)).toBe(false);
  });

  it('반려 문서의 잔여 pending 단계로는 잡히지 않는다', () => {
    const doc: RequestDocument = {
      ...docBy('남', [makeStep({ agent: 'P', action: 'pending', assignee_loginid: 'p1' })]),
      status: 'rejected',
    };
    expect(isMyDocument(doc, { role: 'TE_P', username: 'p1', name: '박' })).toBe(false);
  });

  it('이전 회차의 pending 단계로는 잡히지 않는다', () => {
    const doc = docBy('남', [
      makeStep({ agent: 'PL', action: 'pending', assignee_loginid: 'me', round: 1 }),
      makeStep({ agent: 'PL', action: 'pending', assignee_loginid: 'other', round: 2 }),
    ]);
    expect(isMyDocument(doc, me)).toBe(false);
  });
});

// (2026-09) 목록 응답은 additional_notes(JSON 전체) 대신 서버가 추려 보낸 detail_summary 를 싣는다.
// 상세 조회·반려 스냅샷·투어 시드는 그대로 additional_notes 를 쓰므로 두 경로가 모두 살아 있어야 한다.
describe('getDocDetailFields — detail_summary(목록) / additional_notes(상세·스냅샷) 두 경로', () => {
  it('detail_summary 가 있으면 그 값을 쓴다', () => {
    const doc: RequestDocument = {
      ...makeDoc([]),
      additional_notes: undefined,
      detail_summary: {
        line: 'M1', request_purpose: 'ADI CD 변경', other_purpose: ['Overlay 변경'],
        map_type: '', process_selection: 'PS', partid_selection: 'PA', process_id: 'PID',
        adi_cd_extra_count: 2,
        adi_cd_targets: [
          { partid_selection: 'PA', process_id: 'PID' },
          { partid_selection: 'PB', process_id: 'PID' },
          { partid_selection: 'PC', process_id: 'PID2' },
        ],
      },
    };
    expect(getDocDetailFields(doc)).toEqual({
      line: 'M1', purpose: 'ADI CD 변경', otherPurpose: ['Overlay 변경'], mapType: '',
      isAdiCd: true, processSelection: 'PS', partidSelection: 'PA', processId: 'PID',
      adiTargets: [
        { partid_selection: 'PA', process_id: 'PID' },
        { partid_selection: 'PB', process_id: 'PID' },
        { partid_selection: 'PC', process_id: 'PID2' },
      ],
    });
  });

  it('detail_summary 가 없으면 additional_notes 를 판다(상세 조회·반려 스냅샷 경로)', () => {
    const doc: RequestDocument = {
      ...makeDoc([]),
      additional_notes: JSON.stringify({
        detail: {
          line: 'M2', request_purpose: '신규', other_purpose: [], map_type: 'NEW',
          process_selection: 'PS2', partid_selection: 'PA2', process_id: 'PID2',
          adi_cd_extra_targets: [{ partid_selection: 'x' }],
        },
        jayerRows: [{ st: 'O', pp: 'plel' }],
      }),
    };
    expect(getDocDetailFields(doc)).toEqual({
      line: 'M2', purpose: '신규', otherPurpose: [], mapType: 'NEW', isAdiCd: false,
      processSelection: 'PS2', partidSelection: 'PA2', processId: 'PID2', adiTargets: [],
    });
  });

  it('additional_notes 경로: ADI CD 변경이면 첫 대상 + 추가 대상 전체를 adiTargets 로 만든다', () => {
    const doc: RequestDocument = {
      ...makeDoc([]),
      additional_notes: JSON.stringify({
        detail: {
          line: 'M3', request_purpose: 'ADI CD 변경', other_purpose: [], map_type: '',
          process_selection: 'PS3', partid_selection: 'PA3', process_id: 'PID3',
          adi_cd_extra_targets: [
            { id: 'a', partid_selection: 'PB3', process_id: 'PID3' },
            { id: 'b', partid_selection: 'PC3', process_id: 'PID4' },
          ],
        },
      }),
    };
    expect(getDocDetailFields(doc).adiTargets).toEqual([
      { partid_selection: 'PA3', process_id: 'PID3' },
      { partid_selection: 'PB3', process_id: 'PID3' },
      { partid_selection: 'PC3', process_id: 'PID4' },
    ]);
  });

  it('detail_summary 에 adi_cd_targets 가 없어도(배포 시차) 빈 배열로 받는다', () => {
    const doc = {
      ...makeDoc([]),
      additional_notes: undefined,
      detail_summary: {
        line: 'M1', request_purpose: 'ADI CD 변경', other_purpose: [], map_type: '',
        process_selection: 'PS', partid_selection: 'PA', process_id: 'PID', adi_cd_extra_count: 0,
      },
    } as unknown as RequestDocument;
    expect(getDocDetailFields(doc).adiTargets).toEqual([]);
  });

  it('둘 다 없으면 빈 값(투어 시드·파싱 실패 문서)', () => {
    const doc: RequestDocument = { ...makeDoc([]), additional_notes: undefined };
    expect(getDocDetailFields(doc)).toEqual({
      line: '', purpose: '', otherPurpose: [], mapType: '', isAdiCd: false,
      processSelection: '', partidSelection: '', processId: '', adiTargets: [],
    });
  });

  it('MAP 삭제 판정(그리드 분기)도 detail_summary 로 동작한다', () => {
    const doc: RequestDocument = {
      ...makeDoc([
        makeStep({ agent: 'PL', action: 'approved' }),
        makeStep({ agent: 'P', action: 'pending' }),
      ]),
      additional_notes: undefined,
      detail_summary: {
        line: '', request_purpose: 'MAP 삭제', other_purpose: [], map_type: '',
        process_selection: '', partid_selection: '', process_id: '', adi_cd_extra_count: 0,
        adi_cd_targets: [],
      },
    };
    const rows = getDocTableRows(doc, t);
    // MAP 삭제 경로는 2구역(P·J·O)이 병렬이라 항상 1행 그리드로 그린다(additional_notes 로 심었을 때와 동일).
    expect(rows).toHaveLength(1);
    expect(rows[0].pathKey).toBe('grid');
    expect(rows[0].cells!.some((c) => c.slot === 'O')).toBe(true);
  });
});

describe('buildAdiCdTargets — 첫 대상 + 추가 대상 (백엔드 adi_cd_targets_from_detail 과 같은 규약)', () => {
  it('첫 대상 뒤에 추가 대상을 입력 순서대로 붙인다', () => {
    expect(buildAdiCdTargets({
      partid_selection: 'A', process_id: 'R1',
      adi_cd_extra_targets: [{ partid_selection: 'B', process_id: 'R1' }, { partid_selection: 'C', process_id: 'R2' }],
    })).toEqual([
      { partid_selection: 'A', process_id: 'R1' },
      { partid_selection: 'B', process_id: 'R1' },
      { partid_selection: 'C', process_id: 'R2' },
    ]);
  });

  it('추가 대상이 없거나 배열이 아니면 첫 대상만', () => {
    expect(buildAdiCdTargets({ partid_selection: 'A', process_id: 'R1' }))
      .toEqual([{ partid_selection: 'A', process_id: 'R1' }]);
    expect(buildAdiCdTargets({
      partid_selection: 'A', process_id: 'R1',
      adi_cd_extra_targets: 'oops' as unknown as undefined,
    })).toEqual([{ partid_selection: 'A', process_id: 'R1' }]);
  });

  it('제품 이름·조리법이 모두 빈 행은 싣지 않고, 한쪽만 비면 남긴다', () => {
    expect(buildAdiCdTargets({
      partid_selection: '', process_id: '',
      adi_cd_extra_targets: [{ partid_selection: '', process_id: '' }, { partid_selection: 'B' }, { process_id: 'R2' }],
    })).toEqual([
      { partid_selection: 'B', process_id: '' },
      { partid_selection: '', process_id: 'R2' },
    ]);
  });
});

describe('groupAdiTargetsByProcessId — 조리법 기준 묶음', () => {
  const T = (partid: string, processId: string) => ({ partid_selection: partid, process_id: processId });

  it('조리법이 같고 제품 이름이 다른 흔한 경우: 조리법 한 묶음에 제품이 입력 순서대로 모인다', () => {
    expect(groupAdiTargetsByProcessId([T('A', 'R1'), T('B', 'R1'), T('C', 'R1')]))
      .toEqual([{ processId: 'R1', products: ['A', 'B', 'C'] }]);
  });

  it('제품 이름이 같고 조리법이 다른 드문 경우: 그 제품이 조리법별 묶음에 각각 나온다(하나도 빠지지 않음)', () => {
    const groups = groupAdiTargetsByProcessId([T('A', 'R1'), T('B', 'R1'), T('A', 'R2')]);
    expect(groups).toEqual([
      { processId: 'R1', products: ['A', 'B'] },
      { processId: 'R2', products: ['A'] },
    ]);
    expect(groups.reduce((n, g) => n + g.products.length, 0)).toBe(3);
  });

  it('묶음 순서는 조리법이 처음 나온 순서다(뒤에서 다시 나와도 앞 묶음에 합친다)', () => {
    expect(groupAdiTargetsByProcessId([T('A', 'R2'), T('B', 'R1'), T('C', 'R2')])).toEqual([
      { processId: 'R2', products: ['A', 'C'] },
      { processId: 'R1', products: ['B'] },
    ]);
  });

  it('전부 조리법이 다르면 대상마다 묶음 하나', () => {
    expect(groupAdiTargetsByProcessId([T('A', 'R1'), T('B', 'R2')])).toHaveLength(2);
  });

  it('빈 값은 "-" 로 표시하고, 빈 목록은 빈 목록', () => {
    expect(groupAdiTargetsByProcessId([T('', 'R1'), T('B', '')])).toEqual([
      { processId: 'R1', products: ['-'] },
      { processId: '-', products: ['B'] },
    ]);
    expect(groupAdiTargetsByProcessId([])).toEqual([]);
  });
});

describe('isLayerDriftVisible — 변경 감지 자동 반려 문서는 반려 후에도 배지 유지', () => {
  const docWith = (overrides: Partial<RequestDocument>): RequestDocument => ({ ...makeDoc([]), ...overrides });

  it('진행중 + 감지됨이면 보인다', () => {
    expect(isLayerDriftVisible(docWith({ status: 'under_review', layer_drift_detected: true }))).toBe(true);
  });

  it('자동 반려 문서는 반려 상태여도 보인다', () => {
    expect(isLayerDriftVisible(docWith({
      status: 'rejected', layer_drift_detected: true, layer_drift_auto_rejected: true,
    }))).toBe(true);
  });

  it('사람이 반려한 문서는 감지값이 남아 있어도 숨긴다', () => {
    expect(isLayerDriftVisible(docWith({
      status: 'rejected', layer_drift_detected: true, layer_drift_auto_rejected: false,
    }))).toBe(false);
  });

  it('완료 문서는 감지값이 남아 있어도 숨긴다', () => {
    expect(isLayerDriftVisible(docWith({ status: 'approved', layer_drift_detected: true }))).toBe(false);
  });
});

// claude 수정 (2026-11-22): 철회·중단 확인 대상 = 관여한 팀만 — 서버 _involved_pending_steps/_extra_zone_target_steps 미러
describe('hasInvolvedConfirmTarget', () => {
  it('대기중(미배정) 팀만 있고 관여한 팀이 없으면 확인 대상이 없다', () => {
    const steps = [
      makeStep({ agent: 'R', zone_index: 1 }),
      makeStep({ agent: 'RS', zone_index: 1 }),
    ];
    expect(hasInvolvedConfirmTarget(steps, true)).toBe(false);
    expect(hasInvolvedConfirmTarget(steps, false)).toBe(false);
  });

  it('검토중(담당자 있음) 단계가 있으면 대상이 있다', () => {
    const steps = [makeStep({ agent: 'P', assignee_loginid: 'p1', zone_index: 2 }), makeStep({ agent: 'J', zone_index: 2 })];
    expect(hasInvolvedConfirmTarget(steps, false)).toBe(true);
  });

  // claude 수정 (2026-11-23): 후결자는 늘 담당자가 지정돼 있어 철회·중단 모두 대상. 철회는 담당자가 없어도 RA 를 대상으로 본다
  it('후결자(RA)는 대상이다', () => {
    const steps = [makeStep({ agent: 'J', zone_index: 2 }), makeStep({ agent: 'RA', assignee_loginid: 'ra', zone_index: 2 })];
    expect(hasInvolvedConfirmTarget(steps, false)).toBe(true);
    expect(hasInvolvedConfirmTarget(steps, true)).toBe(true);
    const unassignedRa = [makeStep({ agent: 'J', zone_index: 2 }), makeStep({ agent: 'RA', zone_index: 2 })];
    expect(hasInvolvedConfirmTarget(unassignedRa, true)).toBe(true);
  });

  // claude 수정 (2026-11-23): 이전 회차 관여 대기 팀 — 철회는 대상, 중단은 대상 아님(검토중·지정만)
  it('이전 회차에 관여한 팀이 지금 대기중이면 철회는 대상, 중단은 대상이 아니다', () => {
    const steps = [
      makeStep({ agent: 'J', action: 'approved', assignee_loginid: 'j1', round: 1, zone_index: 2 }),
      makeStep({ agent: 'J', round: 2, zone_index: 2 }),
    ];
    expect(hasInvolvedConfirmTarget(steps, true)).toBe(true);
    expect(hasInvolvedConfirmTarget(steps, false)).toBe(false);
  });

  // claude 수정 (2026-11-30): 관여 판정(담당자·처리자·was_involved)과 중단 대상(같은 구역 합의 단계 포함) 회귀 테스트
  it('변경 감지 자동 반려처럼 담당자·처리자가 없는 반려 단계는 관여가 아니다', () => {
    const steps = [
      makeStep({ agent: 'P', action: 'rejected', acted_by_name: '변경 감지', zone_index: 2 }),
      makeStep({ agent: 'J', zone_index: 2 }),
    ];
    expect(hasInvolvedConfirmTarget(steps, true)).toBe(false);
  });

  it('MASTER 가 담당자 없이 대신 합의한 단계(처리자 있음)는 관여다', () => {
    const steps = [
      makeStep({ agent: 'J', action: 'approved', acted_by_loginid: 'master', zone_index: 2 }),
      makeStep({ agent: 'O', zone_index: 2 }),
    ];
    expect(hasInvolvedConfirmTarget(steps, true)).toBe(true);
    expect(hasInvolvedConfirmTarget(steps, false)).toBe(true);
  });

  it('내용 변경으로 대기중이 된 J/O(was_involved)는 철회 대상이다', () => {
    const steps = [makeStep({ agent: 'O', was_involved: true, zone_index: 2 })];
    expect(hasInvolvedConfirmTarget(steps, true)).toBe(true);
  });

  it('중단은 같은 구역에서 이미 합의한 단계도 대상, 다른 구역 합의 단계는 아니다', () => {
    const sameZone = [
      makeStep({ agent: 'O', action: 'approved', assignee_loginid: 'o1', zone_index: 2 }),
      makeStep({ agent: 'J', zone_index: 2 }),
    ];
    expect(hasInvolvedConfirmTarget(sameZone, false)).toBe(true);
    const otherZone = [
      makeStep({ agent: 'R', action: 'approved', assignee_loginid: 'r1', zone_index: 1 }),
      makeStep({ agent: 'J', zone_index: 2 }),
    ];
    expect(hasInvolvedConfirmTarget(otherZone, false)).toBe(false);
  });

  it('이전 회차에도 대기중이었던 팀은 대상이 아니다', () => {
    const steps = [
      makeStep({ agent: 'O', round: 1, zone_index: 2 }),
      makeStep({ agent: 'O', round: 2, zone_index: 2 }),
    ];
    expect(hasInvolvedConfirmTarget(steps, false)).toBe(false);
  });

  // claude 수정 (2026-11-22): 철회는 이 문서에 한 번이라도 관여한 팀 전부(이미 합의한 PL·R 포함), 중단은 진행 중 단계만
  it('철회는 이미 합의한 PL·R 도 관여 팀으로 본다(중단은 아니다)', () => {
    const steps = [
      makeStep({ agent: 'PL', action: 'approved', assignee_loginid: 'pl', zone_index: 0 }),
      makeStep({ agent: 'R', zone_index: 1 }),
      makeStep({ agent: 'RS', zone_index: 1 }),
    ];
    expect(hasInvolvedConfirmTarget(steps, true)).toBe(true);
    expect(hasInvolvedConfirmTarget(steps, false)).toBe(false);
  });

  it('철회: 이전 회차 PL 만 관여했으면(최신 회차 PL 없음) 1구역은 대상이 아니다', () => {
    const steps = [
      makeStep({ agent: 'PL', action: 'approved', assignee_loginid: 'pl', round: 1, zone_index: 0 }),
      makeStep({ agent: 'R', round: 2, zone_index: 1 }),
    ];
    expect(hasInvolvedConfirmTarget(steps, true)).toBe(false);
  });

  it('철회: 어느 회차든 관여한 2·3구역 팀이 있으면 대상이 있다', () => {
    const steps = [
      makeStep({ agent: 'R', action: 'rejected', assignee_loginid: 'r1', round: 1, zone_index: 1 }),
      makeStep({ agent: 'R', round: 2, zone_index: 1 }),
    ];
    expect(hasInvolvedConfirmTarget(steps, true)).toBe(true);
  });
});

// claude 수정 (2026-12-14): 결재 현황 '도착일' 칸(현재 구역 도착 시각) 헬퍼 테스트 추가
describe('getCurrentZoneArrivedAt', () => {
  const T0 = '2026-12-01T09:00:00Z';
  const T1 = '2026-12-02T10:00:00Z';
  const T2 = '2026-12-03T11:00:00Z';
  const T3 = '2026-12-04T12:00:00Z';

  it('1구역 진행 중이면 빈 값이다', () => {
    const doc = makeDoc([makeStep({ agent: 'PL', zone_index: 0, created_at: T0 })]);
    expect(getCurrentZoneArrivedAt(doc)).toBe('');
  });

  it('2구역: R·RS 중 가장 이른 생성 시각이고, 나중에 붙은 검토자(RV)는 도착 시각을 바꾸지 않는다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'PL', action: 'approved', zone_index: 0, created_at: T0 }),
      makeStep({ agent: 'RS', zone_index: 1, created_at: T2 }),
      makeStep({ agent: 'R', zone_index: 1, created_at: T1 }),
      makeStep({ agent: 'RV', zone_index: 1, created_at: T3 }),
    ]);
    expect(getCurrentZoneArrivedAt(doc)).toBe(T1);
  });

  it('3구역에 도착하면 2구역이 아니라 3구역 도착 시각을 보여준다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved', zone_index: 1, created_at: T1 }),
      makeStep({ agent: 'P', zone_index: 2, created_at: T2 }),
      makeStep({ agent: 'RA', zone_index: 2, created_at: T2 }),
    ]);
    expect(getCurrentZoneArrivedAt(doc)).toBe(T2);
  });

  it('MAP 삭제: 서버 zone_index 를 그대로 따른다(3구역=R)', () => {
    const doc = makeMdeDoc([
      makeStep({ agent: 'P', action: 'approved', zone_index: 1, created_at: T1 }),
      makeStep({ agent: 'J', action: 'approved', zone_index: 1, created_at: T1 }),
      makeStep({ agent: 'R', zone_index: 2, created_at: T3 }),
    ]);
    expect(getCurrentZoneArrivedAt(doc)).toBe(T3);
  });

  it('ADI CD 변경: 3구역이 없으므로 2구역(P·J) 도착 시각이다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'P', zone_index: 1, created_at: T1 }),
      makeStep({ agent: 'J', zone_index: 1, created_at: T1 }),
    ]);
    expect(getCurrentZoneArrivedAt(doc)).toBe(T1);
  });

  it("'Overlay만 변경' + EXISTING: 2구역 없이 곧바로 3구역 도착 시각이다", () => {
    const doc = makeDoc([
      makeStep({ agent: 'PL', action: 'approved', zone_index: 0, created_at: T0 }),
      makeStep({ agent: 'P', zone_index: 2, created_at: T1 }),
      makeStep({ agent: 'O', zone_index: 2, created_at: T1 }),
    ]);
    expect(getCurrentZoneArrivedAt(doc)).toBe(T1);
  });

  it('재상신: 최신 회차만 본다 — 새 회차가 1구역이면 이전 회차 도착 시각을 보여주지 않는다', () => {
    const doc = makeDoc([
      makeStep({ agent: 'R', action: 'approved', round: 1, zone_index: 1, created_at: T0 }),
      makeStep({ agent: 'P', action: 'rejected', round: 1, zone_index: 2, created_at: T1 }),
      makeStep({ agent: 'PL', round: 2, zone_index: 0, created_at: T2 }),
    ]);
    expect(getCurrentZoneArrivedAt(doc)).toBe('');
  });

  it('임시저장 문서는 단계가 남아 있어도 빈 값이다', () => {
    const doc = { ...makeDoc([makeStep({ agent: 'R', zone_index: 1, created_at: T1 })]), status: 'draft' } as RequestDocument;
    expect(getCurrentZoneArrivedAt(doc)).toBe('');
  });
});
