/**
 * claude 수정 (2026-12-28): 신설 — 상세 XXXXXX '정규' 탭(J-ayer ↔ XXXXXX 매칭)의 화면·엑셀 공용 규칙.
 * 매칭 판정은 서버(backend/api/extra_match.py)가 하고 여기서는 응답을 읽기만 한다.
 */
import { sortRowsBySp } from '../pages/RequestPage/helpers';
import { ApprovalStepFrontend, ExtraLayerMatch, ExtraMatchExtraRow, ExtraMatchRow, RequestDocument } from '../types';

/** '대상 없음' 을 고른 값 — backend extra_match.NO_MATCH 와 같다 */
export const EXTRA_MATCH_NONE = '';

/** 아직 저장하지 않은 선택 {J-ayer 행 key: XXXXXX 행 key | EXTRA_MATCH_NONE} */
export type ExtraMatchDraft = Record<string, string>;

/** 상태(ExtraMatchStatus)별 표시 문구 키 */
export const EXTRA_MATCH_STATUS_KEYS = {
  auto: 'request.extra_match_status_auto',
  done: 'request.extra_match_status_done',
  need: 'request.extra_match_status_need',
  none: 'request.extra_match_status_none',
} as const;

const P_AGENT = 'P';
const PV_AGENT = 'PV';

/** 지금 화면에 보일 선택값. 아직 고르지 않은 행은 null. */
export const effectivePick = (row: ExtraMatchRow, draft: ExtraMatchDraft): string | null =>
  draft[row.key] ?? (row.status === 'need' ? null : row.pick);

export const extrasByKey = (match: ExtraLayerMatch): Map<string, ExtraMatchExtraRow> =>
  new Map(match.extras.map((x) => [x.key, x]));

// claude 수정 (2026-12-29): '정규' 표·엑셀을 J-ayer SP 순으로 보여주기 위해 추가 — 서버 응답(Layer 순)과 외부 API 순서는 그대로 둔다
/** 매칭 행을 J-ayer SP 순으로 정렬한 새 배열. 비교 규칙은 의뢰서 작성 J-ayer 표(sortRowsBySp)와 같다. */
export const sortMatchRows = <T extends ExtraMatchRow>(rows: readonly T[]): T[] =>
  sortRowsBySp(rows.map((row, idx) => ({ ...row, sortOrder: idx })), (row) => row.sp);

/** P팀 확인이 남은 Layer (중복 없이 Layer 순서) */
export const unresolvedExtraLayers = (doc: RequestDocument): string[] =>
  Array.from(new Set((doc.extra_layer_match?.rows ?? []).filter((r) => r.status === 'need').map((r) => r.layer)));

/** P팀 단계(담당자·검토자)인가 */
export const isPTeamStep = (step: ApprovalStepFrontend | undefined): boolean =>
  step?.agent === P_AGENT || step?.agent === PV_AGENT;

/** 이 합의로 P 단계가 끝나는가 — backend views._finishes_p_stage 와 같은 규칙 */
export const finishesPStage = (doc: RequestDocument, step: ApprovalStepFrontend, newReviewerIds: string[]): boolean => {
  if (!isPTeamStep(step)) return false;
  if (step.agent === P_AGENT && newReviewerIds.length > 0) return false;
  return !(doc.approval_steps ?? []).some((s) =>
    s.agent === PV_AGENT && (s.round ?? 1) === (step.round ?? 1) && s.id !== step.id && s.action !== 'approved'
  );
};
