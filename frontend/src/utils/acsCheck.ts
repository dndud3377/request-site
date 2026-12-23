// claude 수정 (2026-12-22): ACS check — 상세 모달 XXXXXX 탭에서 Layer 가 중복된 행 중 하나를 P팀이 고르는 기능의 판정 모음
import { AcsSelections, AgentType, ApprovalStepFrontend, ExtraLayerSnapshotRow, RequestDocument } from '../types';
import { getCurrentRound } from './approvalTable';

/** Layer 가 겹치는 행 묶음 — indexes 는 스냅샷(extra_layer_snapshot) 행 순번이다. */
export interface AcsLayerGroup {
  layerid: string;
  indexes: number[];
}

/**
 * XXXXXX 스냅샷에서 Layer 가 2행 이상 겹치는 묶음(처음 나온 순서). 앞뒤 공백은 무시하고 빈 값끼리는 중복으로 보지 않는다.
 * 서버 `layer_drift.acs_duplicate_layers` 와 같은 규칙이다 — 한쪽만 바꾸면 합의 버튼과 서버 검증이 어긋난다.
 */
export const acsDuplicateLayers = (rows: readonly Pick<ExtraLayerSnapshotRow, 'layerid'>[] | undefined): AcsLayerGroup[] => {
  const groups = new Map<string, number[]>();
  (rows ?? []).forEach((r, i) => {
    const layerid = String(r.layerid ?? '').trim();
    if (layerid) groups.set(layerid, [...(groups.get(layerid) ?? []), i]);
  });
  return Array.from(groups, ([layerid, indexes]) => ({ layerid, indexes })).filter((g) => g.indexes.length > 1);
};

// claude 수정 (2026-12-23): XXXXXX 표·export 가 같은 Layer 끼리 붙여 보이도록 하는 표시 순서
/**
 * XXXXXX 행을 보여 줄 순서 — 중복 Layer 는 처음 나온 자리에 한 묶음으로 모으고, 고른 행을 묶음 맨 위로 올린다.
 * 나머지 행은 한 행짜리 묶음으로 원래 순서를 지킨다. 값은 스냅샷 행 순번이다(선택값이 순번을 가리키므로 순번 자체는 바꾸지 않는다).
 */
export const extraLayerBlocks = (
  rows: readonly Pick<ExtraLayerSnapshotRow, 'layerid'>[] | undefined,
  selections: AcsSelections = {},
): number[][] => {
  const groupByRow = new Map(acsDuplicateLayers(rows).flatMap((g) => g.indexes.map((i): [number, AcsLayerGroup] => [i, g])));
  return (rows ?? []).flatMap((_, i) => {
    const group = groupByRow.get(i);
    if (!group) return [[i]];
    if (group.indexes[0] !== i) return [];
    const picked = selections[group.layerid];
    return [group.indexes.includes(picked) ? [picked, ...group.indexes.filter((x) => x !== picked)] : group.indexes];
  });
};

/** 묶음마다 그 안의 행이 하나씩 골라져 있는지 (묶음이 없으면 true). */
export const isAcsSelectionComplete = (groups: readonly AcsLayerGroup[], selections: AcsSelections): boolean =>
  groups.every((g) => g.indexes.includes(selections[g.layerid]));

/** 저장된 ACS check 가 끝났는지 — 중복 Layer 가 없으면 할 일이 없으므로 true. */
export const isAcsCheckDone = (doc: RequestDocument): boolean =>
  isAcsSelectionComplete(acsDuplicateLayers(doc.extra_layer_snapshot), doc.acs_check?.selections ?? {});

const currentRoundSteps = (doc: RequestDocument, agent: AgentType): ApprovalStepFrontend[] => {
  const round = getCurrentRound(doc);
  return (doc.approval_steps ?? []).filter((s) => s.agent === agent && (s.round ?? 1) === round);
};

/** 아직 해야 할 ACS check 가 있는 문서인지 — P 단계(담당자 또는 검토자)가 진행 중이고 선택이 안 끝났을 때. */
export const isAcsCheckNeeded = (doc: RequestDocument): boolean =>
  (doc.status === 'under_review' || doc.status === 'pause')
  && [...currentRoundSteps(doc, 'P'), ...currentRoundSteps(doc, 'PV')].some((s) => s.action === 'pending')
  && !isAcsCheckDone(doc);

/**
 * 지금 이 사용자가 ACS check 를 고를 수 있는지 — 서버 `_acs_check_edit_error` 와 같은 규칙.
 * 담당자 합의 전에는 P 를 합의할 수 있는 사람, 합의 후에는 아직 합의하지 않은 검토자(PV) 본인. 검토자가 한 명이라도 합의하면 굳는다.
 */
export const canEditAcsCheck = (doc: RequestDocument, canAgree: (step: ApprovalStepFrontend) => boolean): boolean => {
  if (doc.status !== 'under_review' || doc.withdraw_request != null || doc.pause_request?.state === 'requested') return false;
  if (acsDuplicateLayers(doc.extra_layer_snapshot).length === 0) return false;
  const pStep = currentRoundSteps(doc, 'P')[0];
  if (!pStep) return false;
  if (pStep.action === 'pending') return canAgree(pStep);
  const reviewers = currentRoundSteps(doc, 'PV');
  if (reviewers.some((s) => s.action === 'approved') && isAcsCheckDone(doc)) return false;
  return reviewers.some((s) => s.action === 'pending' && canAgree(s));
};

/** 이 단계의 합의를 ACS check 가 막고 있는지 — 담당자(P)는 검토자를 지정하면 넘길 수 있고, 검토자(PV)는 반드시 마쳐야 한다. */
export const isAcsCheckBlocking = (doc: RequestDocument, step: ApprovalStepFrontend | undefined, hasReviewer: boolean): boolean =>
  (step?.agent === 'PV' || (step?.agent === 'P' && !hasReviewer)) && !isAcsCheckDone(doc);
