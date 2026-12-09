// claude 수정 (2026-12-07): 상세 '공정' 탭 적용된 Map Option — 회차별 기록(applied_map_option_snapshots)을 화면·export·'모든 이력 확인'이
// 같은 기준으로 읽도록 한 곳에 모은다. 기록 자체는 백엔드 api/applied_map_option.py 가 3구역 진입 시 한 번 쓴다.
import { TFunction } from 'i18next';
import {
  APPLIED_MAP_OPTION_STATUS_NO_ENTRY, AppliedMapOptionSnapshot, RequestDocument,
} from '../types';
import { ADI_CD_CHANGE_PURPOSE, MAP_DELETE_EDIT_PURPOSE } from '../pages/RequestPage/constants';

/** Map Option 번호(1~11) → 라벨 i18n 키. 의뢰서 Map Option·System R(MAP_OPTION_FIELDS)과 같은 번호다(3번은 Inter). */
export const APPLIED_MAP_OPTION_LABEL_KEYS: ReadonlyArray<readonly [number, string]> = [
  [1, 'request.map_opt_photo_backside'],
  [2, 'request.map_opt_eds_backside'],
  [3, 'request.map_opt_inter'],
  [4, 'request.map_opt_tsv'],
  [5, 'request.map_opt_rf'],
  [6, 'request.map_opt_fullchip'],
  [7, 'request.map_opt_split'],
  [8, 'request.map_opt_st'],
  [9, 'request.map_opt_ecc'],
  [10, 'request.map_opt_labelsideshot'],
  [11, 'request.map_opt_hpkglabelheight'],
];

/** 여러 옵션 라벨을 이을 때의 구분자 */
const OPTION_JOINER = ', ';

/** 공정 탭 적용된 Map Option 표시 상태 */
export type AppliedMapOptionView =
  | { kind: 'not_applicable' }
  | { kind: 'pending' }
  | { kind: 'snapshot'; snapshot: AppliedMapOptionSnapshot };

/** 적용된 Map Option 을 기록하지 않는 문서 유형인가 — 백엔드 map_type.is_applicable 의 반대(MAP 삭제·ADI CD 변경). */
export function isAppliedMapOptionNotApplicable(requestPurpose: string | undefined): boolean {
  return requestPurpose === MAP_DELETE_EDIT_PURPOSE || requestPurpose === ADI_CD_CHANGE_PURPOSE;
}

/** 문서의 현재 회차 — 결재 단계의 가장 큰 회차(단계가 없으면 1). */
export function currentApprovalRound(doc: RequestDocument): number {
  return (doc.approval_steps ?? []).reduce((m, s) => Math.max(m, s.round ?? 1), 0) || 1;
}

/** 회차 번호 오름차순으로 기록을 돌려준다. */
export function sortedAppliedMapOptionSnapshots(doc: RequestDocument): Array<{ round: number; snapshot: AppliedMapOptionSnapshot }> {
  return Object.entries(doc.applied_map_option_snapshots ?? {})
    .map(([round, snapshot]) => ({ round: Number(round), snapshot }))
    .filter((r) => Number.isFinite(r.round))
    .sort((a, b) => a.round - b.round);
}

/** 화면에 보여줄 현재 회차의 적용된 Map Option 상태. 현재 회차 기록이 없으면 아직 3구역 전(pending)이다. */
export function resolveAppliedMapOptionView(doc: RequestDocument, requestPurpose: string | undefined): AppliedMapOptionView {
  if (isAppliedMapOptionNotApplicable(requestPurpose)) return { kind: 'not_applicable' };
  const snapshot = doc.applied_map_option_snapshots?.[String(currentApprovalRound(doc))];
  return snapshot ? { kind: 'snapshot', snapshot } : { kind: 'pending' };
}

/** 기록 하나의 텍스트 값 — 켜진 옵션 라벨 나열, 없으면 '없음', 행이 없었으면 'MAP 정보 없음'. */
export function formatAppliedMapOptionSnapshot(snapshot: AppliedMapOptionSnapshot, t: TFunction): string {
  if (snapshot.status === APPLIED_MAP_OPTION_STATUS_NO_ENTRY) return t('request.applied_map_option_no_entry');
  const on = new Set(snapshot.options);
  const labels = APPLIED_MAP_OPTION_LABEL_KEYS.filter(([n]) => on.has(n)).map(([, key]) => t(key as never));
  return labels.length > 0 ? labels.join(OPTION_JOINER) : t('request.value_none');
}

// claude 수정 (2026-12-09): 공정 탭 안내 문구 — 지금 등록된 번호(applied_map_option_registered)를 라벨로 나열한다
/** 공정 탭 안내 문구 — '<등록 번호 라벨들> 옵션의 적용 여부를 보여줍니다', 등록된 번호가 없으면 '등록되지 않았습니다'. */
export function formatAppliedMapOptionScope(registered: number[] | undefined, t: TFunction): string {
  const on = new Set(registered ?? []);
  const labels = APPLIED_MAP_OPTION_LABEL_KEYS.filter(([n]) => on.has(n)).map(([, key]) => t(key as never));
  return labels.length > 0
    ? t('request.applied_map_option_scope', { options: labels.join(OPTION_JOINER) })
    : t('request.applied_map_option_scope_empty');
}

/** 표시 상태의 텍스트 값(export 용). */
export function formatAppliedMapOptionView(view: AppliedMapOptionView, t: TFunction): string {
  if (view.kind === 'not_applicable') return t('request.applied_map_option_not_applicable');
  if (view.kind === 'pending') return t('request.applied_map_option_pending');
  return formatAppliedMapOptionSnapshot(view.snapshot, t);
}
