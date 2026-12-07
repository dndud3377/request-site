// claude 수정 (2026-12-07): 상세 '공정' 탭 Map Type — 회차별 기록(map_type_snapshots)을 화면·export·'모든 이력 확인'이
// 같은 기준으로 읽도록 한 곳에 모은다. 기록 자체는 백엔드 api/map_type.py 가 3구역 진입 시 한 번 쓴다.
import { TFunction } from 'i18next';
import {
  MAP_TYPE_STATUS_NO_ENTRY, MapTypeSnapshot, RequestDocument,
} from '../types';
import { ADI_CD_CHANGE_PURPOSE, MAP_DELETE_EDIT_PURPOSE } from '../pages/RequestPage/constants';

/** Map Option 번호(1~11) → 라벨 i18n 키. 의뢰서 Map Option·System R(MAP_OPTION_FIELDS)과 같은 번호다(3번은 Inter). */
export const MAP_TYPE_OPTION_LABEL_KEYS: ReadonlyArray<readonly [number, string]> = [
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

/** 공정 탭 Map Type 표시 상태 */
export type MapTypeView =
  | { kind: 'not_applicable' }
  | { kind: 'pending' }
  | { kind: 'snapshot'; snapshot: MapTypeSnapshot };

/** Map Type 을 기록하지 않는 문서 유형인가 — 백엔드 map_type.is_applicable 의 반대(MAP 삭제·ADI CD 변경). */
export function isMapTypeNotApplicable(requestPurpose: string | undefined): boolean {
  return requestPurpose === MAP_DELETE_EDIT_PURPOSE || requestPurpose === ADI_CD_CHANGE_PURPOSE;
}

/** 문서의 현재 회차 — 결재 단계의 가장 큰 회차(단계가 없으면 1). */
export function currentApprovalRound(doc: RequestDocument): number {
  return (doc.approval_steps ?? []).reduce((m, s) => Math.max(m, s.round ?? 1), 0) || 1;
}

/** 회차 번호 오름차순으로 기록을 돌려준다. */
export function sortedMapTypeSnapshots(doc: RequestDocument): Array<{ round: number; snapshot: MapTypeSnapshot }> {
  return Object.entries(doc.map_type_snapshots ?? {})
    .map(([round, snapshot]) => ({ round: Number(round), snapshot }))
    .filter((r) => Number.isFinite(r.round))
    .sort((a, b) => a.round - b.round);
}

/** 화면에 보여줄 현재 회차의 Map Type 상태. 현재 회차 기록이 없으면 아직 3구역 전(pending)이다. */
export function resolveMapTypeView(doc: RequestDocument, requestPurpose: string | undefined): MapTypeView {
  if (isMapTypeNotApplicable(requestPurpose)) return { kind: 'not_applicable' };
  const snapshot = doc.map_type_snapshots?.[String(currentApprovalRound(doc))];
  return snapshot ? { kind: 'snapshot', snapshot } : { kind: 'pending' };
}

/** 기록 하나의 텍스트 값 — 켜진 옵션 라벨 나열, 없으면 '없음', 행이 없었으면 'MAP 정보 없음'. */
export function formatMapTypeSnapshot(snapshot: MapTypeSnapshot, t: TFunction): string {
  if (snapshot.status === MAP_TYPE_STATUS_NO_ENTRY) return t('request.map_type_no_entry');
  const on = new Set(snapshot.options);
  const labels = MAP_TYPE_OPTION_LABEL_KEYS.filter(([n]) => on.has(n)).map(([, key]) => t(key as never));
  return labels.length > 0 ? labels.join(OPTION_JOINER) : t('request.value_none');
}

/** 표시 상태의 텍스트 값(export 용). */
export function formatMapTypeView(view: MapTypeView, t: TFunction): string {
  if (view.kind === 'not_applicable') return t('request.map_type_not_applicable');
  if (view.kind === 'pending') return t('request.map_type_pending');
  return formatMapTypeSnapshot(view.snapshot, t);
}
