// claude 수정 (2026-12-13): 작성 중 의뢰서 원인 분석·상신 전 검토 — 입력값을 '[#번호] 단계 · 칸 이름: 값' 글로 만들고,
// 번호마다 화면 이동 대상(단계·칸 이름 또는 표 행)을 기억한다. 답에 나온 [#번호]를 이동 버튼으로 바꿀 때 쓴다.
import type { TFunction } from 'i18next';
import { BbTableRow, DetailFormState, JayerRow, OayerRow, PopybaraFieldLabels } from '../../types';
import { ADI_CD_STEP_DESC_LABEL, ADI_CD_STEP_ID_LABEL } from '../../pages/RequestPage/constants';

/** 답의 [#번호] 가 가리키는 화면 위치 — 의뢰 상세 칸(단계 + 화면의 칸 이름) 또는 표 행(단계 + 행 id). */
export type PopybaraFormTarget =
  | { kind: 'field'; step: number; label: string; findText: string }
  | { kind: 'row'; step: number; rowId: string; label: string };

/** 질문과 함께 보내는 작성 중 의뢰서. */
export interface PopybaraFormSnapshot {
  /** '[#번호] STEP 단계 이름 · 칸 이름: 값' 줄 글(서버로 보낸다). */
  text: string;
  /** 번호 → 화면 위치(브라우저에만 둔다). */
  targets: Record<number, PopybaraFormTarget>;
  /** 과거 반려 당시 의뢰서를 같은 칸 이름으로 바꾸도록 서버에 주는 이름표. */
  fieldLabels: PopybaraFieldLabels;
}

/** 의뢰서 화면이 아닐 때 쓰는 빈 스냅샷(보낼 입력값 없음). */
export const EMPTY_POPYBARA_FORM_SNAPSHOT: PopybaraFormSnapshot = {
  text: '',
  targets: {},
  fieldLabels: { detail: {}, jayer: {}, oayer: {}, bb: {} },
};

/** 스냅샷을 만드는 데 필요한 의뢰서 화면 값. */
export interface PopybaraFormSource {
  detail: DetailFormState;
  jayerRows: JayerRow[];
  oayerRows: OayerRow[];
  bbRows: BbTableRow[];
  /** 단계 이름(1단계부터). */
  stepLabels: string[];
  /** 요청 목적에 따라 작성하는 마지막 단계 — 이 단계까지만 보낸다. */
  lastStep: number;
}

type Translate = (key: string) => string;

// claude 수정 (2026-12-13): 목록 칸(흐름도·ADI CD 표·TB/VTLV)은 JSON 대신 화면 열 이름=값으로 보낸다 — 내부 id·영문 키를 빼고 빈 행은 버린다(사용자 결정)
/** 목록 칸의 한 열 — 화면 열 이름과 그 행에서 값을 꺼내는 법. */
export interface ItemColumn {
  label: (tr: Translate) => string;
  value: (item: Record<string, unknown>, tr: Translate) => unknown;
}

interface DetailFieldSpec {
  key: keyof DetailFormState;
  step: number;
  /** 화면 칸 이름 i18n 키(화면에서 칸을 찾을 때도 이 글자를 쓴다). */
  labelKey: string;
  /** 이름 앞에 붙일 묶음 이름 i18n 키(예: 지역·Map Option). */
  prefixKey?: string;
  /** 행 목록 칸이면 행마다 보낼 열. 없으면 값 하나로 본다. */
  items?: ItemColumn[];
}

interface ColumnSpec {
  key: string;
  labelKey: string;
}

const STEP_DETAIL = 1;
const STEP_MAP = 2;
const STEP_JAYER = 3;
const STEP_OAYER = 4;
const STEP_BB = 5;
const VALUE_MAX_LENGTH = 300;
/** 행 목록 칸 하나의 글 최대 길이. */
const ITEMS_MAX_LENGTH = 1500;
const MAP_OPTION_PREFIX = 'request.map_option_title';
const TBVTLV_PREFIX = 'request.tbvtlv';
const ADI_CD_PREFIX = 'request.adi_cd_section_title';
const PRODC_REGIONS = ['top', 'middle', 'bottom'] as const;

const byKey = (labelKey: string, key: string): ItemColumn => ({ label: (tr) => tr(labelKey), value: (item) => item[key] });
const FLOW_CHART_ITEMS: ItemColumn[] = [
  byKey('request.flow_line', 'location'),
  byKey('request.flow_partid', 'product_name'),
  byKey('request.flow_process_id', 'process_id'),
  {
    label: (tr) => tr('request.flow_progress_layer'),
    value: (item) => [item.step_from, item.step_to].filter((v) => typeof v === 'string' && v.trim()).join(' ~ '),
  },
];
const ADI_CD_ITEMS: ItemColumn[] = [
  { label: () => ADI_CD_STEP_ID_LABEL, value: (item) => item.step_id },
  { label: () => ADI_CD_STEP_DESC_LABEL, value: (item) => item.step_desc },
  { label: (tr) => tr('request.adi_cd_unregistered'), value: (item) => (item.unregistered === true ? 'O' : '') },
];
const TBVTLV_NOTE_COLUMNS: Array<[string, string]> = [
  ['request.tbvtlv_x', 'x'], ['request.tbvtlv_y', 'y'], ['request.tbvtlv_used', 'used'],
];
const TBVTLV_ITEMS: ItemColumn[] = [
  byKey('request.tbvtlv_sd_select', 'sds'),
  byKey('request.tbvtlv_target', 'target'),
  {
    label: (tr) => tr('request.tbvtlv_note'),
    value: (item, tr) => {
      const rows = Array.isArray(item.noteRows) ? (item.noteRows as Array<Record<string, unknown>>) : [];
      const fromRows = rows
        .map((r) => TBVTLV_NOTE_COLUMNS
          .map(([labelKey, key]) => [tr(labelKey), popybaraValueText(r[key])])
          .filter(([, v]) => v)
          .map(([l, v]) => `${l} ${v}`)
          .join(' '))
        .filter(Boolean)
        .join(' / ');
      return fromRows || item.note;
    },
  },
];

// 사람 정보 칸(PRODUCT 담당자·통보처·후결자·합의자·변경한 사람)과 이미지 경로는 넣지 않는다(사용자 결정 — 작성자 등 사람 정보 제외).
const DETAIL_FIELDS: DetailFieldSpec[] = [
  { key: 'request_purpose', step: STEP_DETAIL, labelKey: 'request.request_purpose' },
  { key: 'line', step: STEP_DETAIL, labelKey: 'request.line' },
  { key: 'process_selection', step: STEP_DETAIL, labelKey: 'request.process_selection' },
  { key: 'partid_selection', step: STEP_DETAIL, labelKey: 'request.partid_selection' },
  { key: 'process_id', step: STEP_DETAIL, labelKey: 'request.process_id' },
  { key: 'customer_name', step: STEP_DETAIL, labelKey: 'request.customer_name' },
  { key: 'model_name', step: STEP_DETAIL, labelKey: 'request.model_name' },
  { key: 'customer_requirement', step: STEP_DETAIL, labelKey: 'request.customer_requirement' },
  { key: 'other_purpose', step: STEP_DETAIL, labelKey: 'request.other_purpose' },
  { key: 'change_purpose_note', step: STEP_DETAIL, labelKey: 'request.change_purpose_note' },
  { key: 'flow_chart', step: STEP_DETAIL, labelKey: 'request.flow_chart', items: FLOW_CHART_ITEMS },
  { key: 'merge_ref_doc_label', step: STEP_DETAIL, labelKey: 'request.merge_ref_doc' },
  { key: 'adi_cd_before', step: STEP_DETAIL, labelKey: 'request.adi_cd_before', prefixKey: ADI_CD_PREFIX, items: ADI_CD_ITEMS },
  { key: 'adi_cd_after', step: STEP_DETAIL, labelKey: 'request.adi_cd_after', prefixKey: ADI_CD_PREFIX, items: ADI_CD_ITEMS },
  { key: 'map_type', step: STEP_MAP, labelKey: 'request.map_type' },
  { key: 'source_line', step: STEP_MAP, labelKey: 'request.source_line' },
  { key: 'source_partid', step: STEP_MAP, labelKey: 'request.source_partid_selection' },
  { key: 'map_change_reason', step: STEP_MAP, labelKey: 'request.map_change_reason_delete' },
  { key: 'only_prodc', step: STEP_MAP, labelKey: 'request.prodc_status' },
  { key: 'py_apply', step: STEP_MAP, labelKey: 'request.py_apply' },
  { key: 'prodc_scope', step: STEP_MAP, labelKey: 'request.prodc_scope_label' },
  ...PRODC_REGIONS.flatMap((region): DetailFieldSpec[] => [
    ...(region === 'middle'
      ? [{ key: 'prodc_middle_use' as const, step: STEP_MAP, labelKey: 'request.prodc_use', prefixKey: 'request.prodc_middle' }]
      : []),
    { key: `prodc_${region}_line`, step: STEP_MAP, labelKey: 'request.prodc_line', prefixKey: `request.prodc_${region}` },
    { key: `prodc_${region}_process`, step: STEP_MAP, labelKey: 'request.prodc_process_selection', prefixKey: `request.prodc_${region}` },
    { key: `prodc_${region}_product`, step: STEP_MAP, labelKey: 'request.prodc_partid', prefixKey: `request.prodc_${region}` },
  ]),
  { key: 'map_change', step: STEP_MAP, labelKey: 'request.map' },
  { key: 'map_value_x', step: STEP_MAP, labelKey: 'request.map_value_x' },
  { key: 'map_value_y', step: STEP_MAP, labelKey: 'request.map_value_y' },
  { key: 'map_change_top', step: STEP_MAP, labelKey: 'request.map', prefixKey: 'request.prodc_top' },
  { key: 'map_value_x_top', step: STEP_MAP, labelKey: 'request.map_value_x', prefixKey: 'request.prodc_top' },
  { key: 'map_value_y_top', step: STEP_MAP, labelKey: 'request.map_value_y', prefixKey: 'request.prodc_top' },
  // claude 수정 (2026-12-29): 중간 지도 편차 추가
  { key: 'map_change_middle', step: STEP_MAP, labelKey: 'request.map', prefixKey: 'request.prodc_middle' },
  { key: 'map_value_x_middle', step: STEP_MAP, labelKey: 'request.map_value_x', prefixKey: 'request.prodc_middle' },
  { key: 'map_value_y_middle', step: STEP_MAP, labelKey: 'request.map_value_y', prefixKey: 'request.prodc_middle' },
  { key: 'map_change_bottom', step: STEP_MAP, labelKey: 'request.map', prefixKey: 'request.prodc_bottom' },
  { key: 'map_value_x_bottom', step: STEP_MAP, labelKey: 'request.map_value_x', prefixKey: 'request.prodc_bottom' },
  { key: 'map_value_y_bottom', step: STEP_MAP, labelKey: 'request.map_value_y', prefixKey: 'request.prodc_bottom' },
  { key: 'map_reason', step: STEP_MAP, labelKey: 'request.map_reason' },
  { key: 'ea_change', step: STEP_MAP, labelKey: 'request.ea_change' },
  { key: 'ea_value', step: STEP_MAP, labelKey: 'request.ea_value' },
  { key: 'mshot_change', step: STEP_MAP, labelKey: 'request.mshot_change_status' },
  { key: 'mshot_change_cc', step: STEP_MAP, labelKey: 'request.mshot_change_cc_label' },
  { key: 'num_check', step: STEP_MAP, labelKey: 'request.num_check_title' },
  { key: 'num_check_value', step: STEP_MAP, labelKey: 'request.num_check_value' },
  { key: 'photo_backside', step: STEP_MAP, labelKey: 'request.map_opt_photo_backside', prefixKey: MAP_OPTION_PREFIX },
  { key: 'eds_backside', step: STEP_MAP, labelKey: 'request.map_opt_eds_backside', prefixKey: MAP_OPTION_PREFIX },
  { key: 'inter', step: STEP_MAP, labelKey: 'request.map_opt_inter', prefixKey: MAP_OPTION_PREFIX },
  { key: 'inter_xs', step: STEP_MAP, labelKey: 'request.map_opt_inter_xs', prefixKey: MAP_OPTION_PREFIX },
  { key: 'inter_ys', step: STEP_MAP, labelKey: 'request.map_opt_inter_ys', prefixKey: MAP_OPTION_PREFIX },
  { key: 'tsv', step: STEP_MAP, labelKey: 'request.map_opt_tsv', prefixKey: MAP_OPTION_PREFIX },
  { key: 'rf', step: STEP_MAP, labelKey: 'request.map_opt_rf', prefixKey: MAP_OPTION_PREFIX },
  { key: 'fullchip', step: STEP_MAP, labelKey: 'request.map_opt_fullchip', prefixKey: MAP_OPTION_PREFIX },
  { key: 'split', step: STEP_MAP, labelKey: 'request.map_opt_split', prefixKey: MAP_OPTION_PREFIX },
  { key: 'st', step: STEP_MAP, labelKey: 'request.map_opt_st', prefixKey: MAP_OPTION_PREFIX },
  { key: 'ecc', step: STEP_MAP, labelKey: 'request.map_opt_ecc', prefixKey: MAP_OPTION_PREFIX },
  { key: 'labelsideshot', step: STEP_MAP, labelKey: 'request.map_opt_labelsideshot', prefixKey: MAP_OPTION_PREFIX },
  { key: 'hpkglabelheight', step: STEP_MAP, labelKey: 'request.map_opt_hpkglabelheight', prefixKey: MAP_OPTION_PREFIX },
  { key: 'final_yn', step: STEP_MAP, labelKey: 'request.final_yn_label' },
  { key: 'final_entries', step: STEP_MAP, labelKey: 'request.final_gds' },
  { key: 'validation_system', step: STEP_JAYER, labelKey: 'request.validation_system' },
  { key: 'partial_shot', step: STEP_OAYER, labelKey: 'request.partial_shot' },
  { key: 'tbvtlv_thickness', step: STEP_OAYER, labelKey: 'request.tbvtlv_thickness', prefixKey: TBVTLV_PREFIX },
  { key: 'tbvtlv_entries', step: STEP_OAYER, labelKey: 'request.tbvtlv_entries_label', prefixKey: TBVTLV_PREFIX, items: TBVTLV_ITEMS },
];

const LAYER_COLUMNS: ColumnSpec[] = [
  { key: 'process_id', labelKey: 'request.process_id' },
  { key: 'sp', labelKey: 'request.col_sp' },
  { key: 'sd', labelKey: 'request.col_sd' },
  { key: 'pp', labelKey: 'request.col_pp' },
  { key: 'layerid', labelKey: 'request.col_layer' },
];
const JAYER_COLUMNS: ColumnSpec[] = [
  ...LAYER_COLUMNS,
  { key: 'st', labelKey: 'request.col_st_j' },
  { key: 'new_or_copy', labelKey: 'request.col_new_or_copy' },
  { key: 'product_name', labelKey: 'request.col_product_name' },
  { key: 'step', labelKey: 'request.col_step' },
  { key: 'item_id', labelKey: 'request.col_item_id' },
];
const OAYER_COLUMNS: ColumnSpec[] = [
  ...LAYER_COLUMNS,
  { key: 'st', labelKey: 'request.col_st_o' },
  { key: 'new_or_copy', labelKey: 'request.col_new_or_copy' },
  { key: 'product_name', labelKey: 'request.col_product_name' },
  { key: 'step', labelKey: 'request.col_step' },
];
const BB_COLUMNS: ColumnSpec[] = [
  { key: 'process_id', labelKey: 'request.process_id' },
  { key: 'ss', labelKey: 'request.bb_src_col_stepseq' },
  { key: 'sd', labelKey: 'request.bb_src_col_stepdesc' },
  { key: 'bb_process_id', labelKey: 'request.col_bb_process_id' },
  { key: 'bb_name', labelKey: 'request.col_bb_partid' },
  { key: 'bb_layer', labelKey: 'request.col_bb_layer' },
  { key: 'bb_ss', labelKey: 'request.col_bb_stepseq' },
  { key: 'bb_step', labelKey: 'request.col_bb_step' },
  { key: 'remark', labelKey: 'request.col_remark' },
];

const HTML_TAG_PATTERN = /<[^>]+>/g;
const SPACES_PATTERN = /\s+/g;

/** 입력값 하나를 한 줄 글로 바꾼다. 빈 값은 ''. HTML 은 글자만 남기고, 목록·구조는 이어 붙이거나 JSON 글로 바꾼다. */
export function popybaraValueText(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text: string;
  if (typeof value === 'string') text = value.replace(HTML_TAG_PATTERN, ' ');
  else if (typeof value === 'number' || typeof value === 'boolean') text = String(value);
  else if (Array.isArray(value) && value.every((v) => typeof v === 'string' || typeof v === 'number')) text = value.join(', ');
  else text = JSON.stringify(value);
  text = text.replace(SPACES_PATTERN, ' ').trim();
  if (text === '[]' || text === '{}') return '';
  return text.slice(0, VALUE_MAX_LENGTH);
}

/**
 * 행 목록 칸을 "1행: 열=값, … / 2행: …" 글로 바꾼다. 값이 하나도 없는 행은 빼고(번호는 화면 행 순서 그대로), 남은 행이 없으면 ''.
 */
export function popybaraItemsText(value: unknown, columns: ItemColumn[], tr: Translate, itemLabel: (no: number) => string): string {
  if (!Array.isArray(value)) return popybaraValueText(value);
  return value
    .map((raw, idx) => {
      const item = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const parts = columns
        .map((c) => [c.label(tr), popybaraValueText(c.value(item, tr))])
        .filter(([, v]) => v)
        .map(([l, v]) => `${l}=${v}`);
      return parts.length ? `${itemLabel(idx + 1)}: ${parts.join(', ')}` : '';
    })
    .filter(Boolean)
    .join(' / ')
    .slice(0, ITEMS_MAX_LENGTH);
}

/** 작성 중 의뢰서를 번호 붙인 글·이동 대상·칸 이름표로 만든다. 마지막 단계(lastStep)보다 뒤 단계는 넣지 않는다. */
export function buildPopybaraFormSnapshot(source: PopybaraFormSource, t: TFunction): PopybaraFormSnapshot {
  const tr: Translate = (key) => t(key as never) as string;
  const itemLabel = (no: number) => t('request.popy.item_no', { no }) as string;
  const lastStep = source.lastStep > 0 ? source.lastStep : source.stepLabels.length;
  const stepHead = (step: number) => `STEP${step} ${source.stepLabels[step - 1] ?? ''}`.trim();
  const lines: string[] = [];
  const targets: Record<number, PopybaraFormTarget> = {};
  const fieldLabels: PopybaraFieldLabels = { detail: {}, jayer: {}, oayer: {}, bb: {} };
  const empty = tr('request.popy.form_empty');
  let no = 0;

  DETAIL_FIELDS.forEach((spec) => {
    const findText = tr(spec.labelKey);
    const label = spec.prefixKey ? `${tr(spec.prefixKey)} ${findText}` : findText;
    fieldLabels.detail[spec.key] = `${stepHead(spec.step)} · ${label}`;
    if (spec.step > lastStep) return;
    no += 1;
    const raw = source.detail[spec.key];
    const valueText = spec.items ? popybaraItemsText(raw, spec.items, tr, itemLabel) : popybaraValueText(raw);
    lines.push(`[#${no}] ${stepHead(spec.step)} · ${label}: ${valueText || empty}`);
    targets[no] = { kind: 'field', step: spec.step, label, findText };
  });

  const addRows = (
    step: number,
    rows: Array<{ id: string }>,
    columns: ColumnSpec[],
    group: keyof PopybaraFieldLabels,
  ) => {
    columns.forEach((c) => { fieldLabels[group][c.key] = tr(c.labelKey); });
    if (step > lastStep) return;
    rows.forEach((row, idx) => {
      const values = row as unknown as Record<string, unknown>;
      const parts = columns
        .map((c) => [tr(c.labelKey), popybaraValueText(values[c.key])])
        .filter(([, v]) => v)
        .map(([l, v]) => `${l}=${v}`);
      const rowLabel = t('request.popy.row_label', { table: source.stepLabels[step - 1] ?? '', no: idx + 1 }) as string;
      no += 1;
      lines.push(`[#${no}] STEP${step} · ${rowLabel}: ${parts.join(', ') || empty}`);
      targets[no] = { kind: 'row', step, rowId: row.id, label: rowLabel };
    });
  };
  const bySortOrder = <R extends { sortOrder: number }>(rows: R[]) => [...rows].sort((a, b) => a.sortOrder - b.sortOrder);
  addRows(STEP_JAYER, bySortOrder(source.jayerRows), JAYER_COLUMNS, 'jayer');
  addRows(STEP_OAYER, bySortOrder(source.oayerRows), OAYER_COLUMNS, 'oayer');
  addRows(STEP_BB, source.bbRows, BB_COLUMNS, 'bb');

  return { text: lines.join('\n'), targets, fieldLabels };
}

/** 표 행에 다는 속성 — 답의 [#번호] 이동 버튼이 그 행을 찾는다(값은 행 id). */
export const POPYBARA_ROW_ATTR = 'data-popy-row';
const FIELD_LABEL_SELECTOR = 'label, .form-label';
const FIELD_BOX_SELECTOR = '[data-error-box], .form-group';

/**
 * 이동 대상의 화면 요소를 찾는다. 행은 POPYBARA_ROW_ATTR 값이 행 id 인 줄, 칸은 화면 칸 이름 글자로 시작하는 라벨이 든 묶음 상자.
 * 못 찾으면 null(호출하는 쪽이 그 단계 맨 위를 보여 준다).
 */
export function findPopybaraFormTargetElement(target: PopybaraFormTarget, root: ParentNode = document): HTMLElement | null {
  if (target.kind === 'row') {
    const rows = Array.from(root.querySelectorAll<HTMLElement>(`[${POPYBARA_ROW_ATTR}]`));
    return rows.find((el) => el.getAttribute(POPYBARA_ROW_ATTR) === target.rowId) ?? null;
  }
  const label = Array.from(root.querySelectorAll<HTMLElement>(FIELD_LABEL_SELECTOR))
    .find((el) => (el.textContent ?? '').trim().startsWith(target.findText));
  if (!label) return null;
  return (label.closest(FIELD_BOX_SELECTOR) as HTMLElement | null) ?? label.parentElement ?? label;
}
