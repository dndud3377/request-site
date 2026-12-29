import ExcelJS from 'exceljs';
import type { TFunction } from 'i18next';
import { RequestDocument, DetailFormState, JayerRow, OayerRow, ExtraLayerRow, BbTableRow, MergeRowInfo, ColorFilterSet, ValidationSystemValue, ExtraLayerMatch } from '../types';
import { ST_CELL_COLOR } from './stCellColor';
import { bbTabColor } from './bbTabColors';
import { formatAppliedMapOptionView, resolveAppliedMapOptionView } from './appliedMapOption';
import { richNoteToText } from './richNote';
import { EXTRA_MATCH_STATUS_KEYS, extrasByKey, sortMatchRows } from './extraMatch';
import {
  VALIDATION_CELL_COLOR, EA_HAS_CHANGE, isMapDeleteEditType, ADI_CD_STEP_ID_LABEL, ADI_CD_STEP_DESC_LABEL, isRowInactive,
  isLockedMapDefault, hasMiddleMapValue, isLockedEaDefault, isLockedMshotDefault, isLockedProdcDetailDefault, isMapOptionLockedWhenRegistered,
  NUM_CHECK_APPLIES, VS_TARGET, VS_NONTARGET, VS_NA,
} from '../pages/RequestPage/constants';
import {
  isValidationKeywordRow, isValidationTarget, deriveMergeKind, balanceAdiCdRows, matchLayerColor, formatFlowStepText, toExtraLayerRows,
  formatNumCheckValue,
} from '../pages/RequestPage/helpers';

const NO_ACTIVE_COLOR_FILTERS = new Set<string>();

/**
 * 의뢰 상세보기(PagedDetailView)의 엑셀 export 로직 모음.
 * 시트 하나씩 만드는 add*Sheet 함수는 export* 단일 버튼과 exportAll(전체 export) 양쪽에서 함께 쓴다.
 *
 * 상세 정보/MAP 정보는 시트 2장을 함께 담는다 — 화면(전체화면 모드)을 그대로 캡처한 이미지 시트
 * (캡처 자체는 DOM 접근이 필요해 PagedDetailView 쪽에서 하고, 이 파일은 캡처된 이미지를 받아
 * 시트에 넣는 부분만 담당한다) + 항목/값으로 정리한 텍스트 시트.
 */

// 지도 편차/C가문 판정에 쓰는 저장값 — PagedDetailView 와 동일한 원본 문자열.
const MAP_NO_CHANGE = '변경 없음';
const PRODC_YES = 'Yes';

interface ParsedDoc {
  detail: Partial<DetailFormState>;
  jayer: JayerRow[];
  oayer: OayerRow[];
  bb: BbTableRow[];
}

function parseDoc(doc: RequestDocument): ParsedDoc {
  try {
    const parsed = JSON.parse(doc.additional_notes ?? '{}');
    return {
      detail: parsed?.detail ?? {},
      jayer: parsed?.jayerRows ?? [],
      oayer: parsed?.oayerRows ?? [],
      bb: parsed?.bbRows ?? [],
    };
  } catch {
    return { detail: {}, jayer: [], oayer: [], bb: [] };
  }
}

export function getNowString(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function applyFill(cell: ExcelJS.Cell, hex: string | undefined): void {
  if (!hex) return;
  cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${hex.replace('#', '')}` } };
}

export async function downloadWorkbook(wb: ExcelJS.Workbook, filename: string): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** RichTextEditor 가 만든 HTML(map_change_reason 등)을 엑셀 셀에 넣을 수 있는 일반 텍스트로 바꾼다. */
function htmlToPlainText(html: string | undefined | null): string {
  if (!html) return '';
  const div = document.createElement('div');
  div.innerHTML = html;
  return (div.textContent || div.innerText || '').replace(/\n{3,}/g, '\n\n').trim();
}

// ===== 표 데이터 시트(JOB/OVL/BB) =====

/**
 * J/O-layer 표의 sp/sd/pp 열 배경색 — 화면(PagedDetailView 의 JayerTable/OayerTable)과 완전히
 * 같은 우선순위를 그대로 쓴다: plel(판정 키워드)이 있으면 VALIDATION_CELL_COLOR 가 항상 이기고,
 * 그 외에는 켜져 있는 색상 필터(colorFilterSets/activeColorFilterIds) 매칭 결과를 쓴다. 화면에
 * "색상 적용"을 켜 두지 않고 내보내면(activeColorFilterIds 비어있음) matchLayerColor 가 항상
 * undefined 를 돌려주므로 기존 동작과 똑같다.
 */
function addJobSheet(
  wb: ExcelJS.Workbook, t: TFunction, jayer: JayerRow[],
  colorFilterSets: ColorFilterSet[] = [], activeColorFilterIds: Set<string> = NO_ACTIVE_COLOR_FILTERS,
): void {
  const ws = wb.addWorksheet('JOB');
  ws.columns = [
    { header: t('request.col_updated_date'), key: 'updated', width: 16 },
    { header: t('request.process_id'), key: 'process_id', width: 14 },
    { header: t('request.col_sp'), key: 'sp', width: 10 },
    { header: t('request.col_sd'), key: 'sd', width: 10 },
    { header: t('request.col_layer'), key: 'layerid', width: 10 },
    { header: t('request.col_pp'), key: 'pp', width: 14 },
    { header: t('request.col_st_j'), key: 'st', width: 8 },
    { header: t('request.col_new_or_copy'), key: 'new_or_copy', width: 10 },
    { header: t('request.col_product_name'), key: 'product_name', width: 16 },
    { header: t('request.col_step'), key: 'step', width: 10 },
    { header: t('request.col_item_id'), key: 'item_id', width: 12 },
  ];
  jayer.forEach((r) => {
    const row = ws.addRow({
      updated: r.updated ?? '', process_id: r.process_id, sp: r.sp, sd: r.sd,
      layerid: r.layerid, pp: r.pp, st: r.st, new_or_copy: r.new_or_copy,
      product_name: r.product_name, step: r.step, item_id: r.item_id,
    });
    const reg = r.new_or_copy === '기등록' || isRowInactive(r.st);
    // claude 수정 (2026-11-28): row.eachCell 은 값이 없는 칸(예전 행의 Layer·ID 등)을 건너뛰어 회색 행 중간·끝 칸이 흰색으로 남았다 —
    // 열 수만큼 직접 돌며 칠해 화면(행 전체 회색)과 같게 한다(사용자 결정, includeEmpty 는 끝 빈 칸을 여전히 건너뛰어 쓰지 않음).
    for (let col = 1; col <= ws.columns.length; col += 1) {
      const cell = row.getCell(col);
      if (reg) { applyFill(cell, '#e5e7eb'); continue; }
      if (col === 3) applyFill(cell, matchLayerColor(colorFilterSets, activeColorFilterIds, 'sp', r.sp));
      else if (col === 4) applyFill(cell, matchLayerColor(colorFilterSets, activeColorFilterIds, 'sd', r.sd));
      else if (col === 6) applyFill(cell, isValidationKeywordRow(r.pp) ? VALIDATION_CELL_COLOR : matchLayerColor(colorFilterSets, activeColorFilterIds, 'pp', r.pp));
      else if (col === 7) applyFill(cell, ST_CELL_COLOR[r.st]);
      else if (col === 8) applyFill(cell, r.new_or_copy === '차용' ? '#eff6ff' : undefined);
    }
  });
}

function addOvlSheet(
  wb: ExcelJS.Workbook, t: TFunction, oayer: OayerRow[],
  colorFilterSets: ColorFilterSet[] = [], activeColorFilterIds: Set<string> = NO_ACTIVE_COLOR_FILTERS,
): void {
  const ws = wb.addWorksheet('OVL');
  ws.columns = [
    { header: t('request.col_updated_date'), key: 'updated', width: 16 },
    { header: t('request.process_id'), key: 'process_id', width: 14 },
    { header: t('request.col_sp'), key: 'sp', width: 10 },
    { header: t('request.col_sd'), key: 'sd', width: 10 },
    { header: t('request.col_layer'), key: 'layerid', width: 10 },
    { header: t('request.col_pp'), key: 'pp', width: 14 },
    { header: t('request.col_st_o'), key: 'st', width: 8 },
    { header: t('request.col_new_or_copy'), key: 'new_or_copy', width: 10 },
    { header: t('request.col_product_name'), key: 'product_name', width: 16 },
    { header: t('request.col_step'), key: 'step', width: 10 },
  ];
  oayer.forEach((r) => {
    const row = ws.addRow({
      updated: r.updated ?? '', process_id: r.process_id, sp: r.sp, sd: r.sd,
      layerid: r.layerid, pp: r.pp, st: r.st, new_or_copy: r.new_or_copy,
      product_name: r.product_name, step: r.step,
    });
    const reg = r.new_or_copy === '기등록' || isRowInactive(r.st);
    // claude 수정 (2026-11-28): row.eachCell 은 값이 없는 칸(예전 행의 Layer·ID 등)을 건너뛰어 회색 행 중간·끝 칸이 흰색으로 남았다 —
    // 열 수만큼 직접 돌며 칠해 화면(행 전체 회색)과 같게 한다(사용자 결정, includeEmpty 는 끝 빈 칸을 여전히 건너뛰어 쓰지 않음).
    for (let col = 1; col <= ws.columns.length; col += 1) {
      const cell = row.getCell(col);
      if (reg) { applyFill(cell, '#e5e7eb'); continue; }
      if (col === 3) applyFill(cell, matchLayerColor(colorFilterSets, activeColorFilterIds, 'sp', r.sp));
      else if (col === 4) applyFill(cell, matchLayerColor(colorFilterSets, activeColorFilterIds, 'sd', r.sd));
      else if (col === 6) applyFill(cell, isValidationKeywordRow(r.pp) ? VALIDATION_CELL_COLOR : matchLayerColor(colorFilterSets, activeColorFilterIds, 'pp', r.pp));
      else if (col === 7) applyFill(cell, ST_CELL_COLOR[r.st]);
      else if (col === 8) applyFill(cell, r.new_or_copy === '차용' ? '#eff6ff' : undefined);
    }
  });
}

// claude 수정 (2026-10-28): 상세 모달 XXXXXX 페이지 export — 상신 시점 스냅샷을 J-layer 앞 6개 컬럼으로 담는다(색상 없음)
const EXTRA_EXPORT_ID_PREFIX = 'export';

function addExtraSheet(wb: ExcelJS.Workbook, t: TFunction, rows: ExtraLayerRow[]): void {
  const ws = wb.addWorksheet(t('request.extra_li'));
  ws.columns = [
    { header: t('request.col_updated_date'), key: 'updated', width: 16 },
    { header: t('request.process_id'), key: 'process_id', width: 14 },
    { header: t('request.col_sp'), key: 'sp', width: 10 },
    { header: t('request.col_sd'), key: 'sd', width: 10 },
    { header: t('request.col_layer'), key: 'layerid', width: 10 },
    { header: t('request.col_pp'), key: 'pp', width: 14 },
  ];
  rows.forEach((r) => {
    ws.addRow({ updated: r.updated, process_id: r.process_id, sp: r.sp, sd: r.sd, layerid: r.layerid, pp: r.pp });
  });
}

// claude 수정 (2026-12-29): XXXXXX '정규' 매칭 시트 — 기능이 꺼진(키워드 미설정) 문서에는 만들지 않는다. 행은 화면처럼 J-ayer SP 순
function addExtraMatchSheet(wb: ExcelJS.Workbook, t: TFunction, match: ExtraLayerMatch | undefined): void {
  if (!match?.enabled) return;
  const ws = wb.addWorksheet(t('request.extra_match_tab'));
  ws.columns = [
    { header: t('request.col_layer'), key: 'layer', width: 10 },
    { header: t('request.extra_match_col_jayer_sp'), key: 'jayerSp', width: 14 },
    { header: t('request.extra_match_col_jayer_sd'), key: 'jayerSd', width: 24 },
    { header: t('request.extra_match_col_extra_sp'), key: 'extraSp', width: 14 },
    { header: t('request.extra_match_col_extra_sd'), key: 'extraSd', width: 24 },
    { header: t('request.extra_match_col_status'), key: 'status', width: 14 },
  ];
  const extras = extrasByKey(match);
  sortMatchRows(match.rows).forEach((r) => {
    const picked = extras.get(r.pick);
    const status = t(EXTRA_MATCH_STATUS_KEYS[r.status]);
    ws.addRow({
      layer: r.layer, jayerSp: r.sp, jayerSd: r.sd,
      extraSp: picked?.sp ?? (r.status === 'none' ? status : '-'), extraSd: picked?.sd ?? '-', status,
    });
  });
}

function addBbSheet(wb: ExcelJS.Workbook, t: TFunction, detail: Partial<DetailFormState>, bb: BbTableRow[]): void {
  const bbEntryIds: string[] = Array.isArray(detail?.bb_entries)
    ? (detail.bb_entries as { id?: string }[]).map((e) => e.id ?? '')
    : [];
  const multiTab = bbEntryIds.length >= 2;
  const colorIndexOf = (r: BbTableRow): number =>
    r.entryId != null ? bbEntryIds.indexOf(r.entryId) : (r.entryIdx ?? -1);
  const ws = wb.addWorksheet('BB');
  ws.columns = [
    { header: t('request.process_id'), key: 'process_id', width: 14 },
    { header: t('request.col_sp'), key: 'ss', width: 10 },
    { header: t('request.col_sd'), key: 'sd', width: 10 },
    { header: t('request.col_bb_process_id'), key: 'bb_process_id', width: 14 },
    { header: t('request.col_bb_partid'), key: 'bb_name', width: 16 },
    { header: t('request.col_bb_layer'), key: 'bb_layer', width: 10 },
    { header: t('request.col_bb_stepseq'), key: 'bb_ss', width: 10 },
    { header: t('request.col_bb_step'), key: 'bb_step', width: 10 },
    { header: t('request.col_remark'), key: 'remark', width: 16 },
  ];
  bb.forEach((r) => {
    const row = ws.addRow({
      process_id: r.process_id, ss: r.ss, sd: r.sd, bb_process_id: r.bb_process_id,
      bb_name: r.bb_name, bb_layer: r.bb_layer, bb_ss: r.bb_ss, bb_step: r.bb_step, remark: r.remark,
    });
    if (multiTab && colorIndexOf(r) >= 0) {
      applyFill(row.getCell(5), bbTabColor(colorIndexOf(r)));
    }
  });
}

// ===== 정보(key-value) 시트 공용 빌더 — 상세 정보 / MAP 정보 / O-ayer 정보 =====

type InfoBlock =
  | { kind: 'section'; label: string }
  | { kind: 'kv'; label: string; value: string }
  // claude 수정 (2026-12-01): mergeCols — 표 전체 행을 세로로 하나로 합칠 열 위치(0부터, headers 기준). 비고 TARGET 용
  | { kind: 'table'; label: string; headers: string[]; rows: string[][]; mergeCols?: number[] };

function addInfoSheet(wb: ExcelJS.Workbook, t: TFunction, sheetName: string, blocks: InfoBlock[]): ExcelJS.Worksheet {
  const ws = wb.addWorksheet(sheetName);
  ws.getColumn(1).width = 26;
  for (let c = 2; c <= 8; c += 1) ws.getColumn(c).width = 20;

  const itemLabel = t('request.export_col_item');
  const valueLabel = t('request.export_col_value');
  const head = ws.addRow([itemLabel, valueLabel]);
  head.eachCell((cell) => { cell.font = { bold: true }; applyFill(cell, '#e5e7eb'); });

  blocks.forEach((b) => {
    if (b.kind === 'section') {
      // 섹션 제목 행 — 화면의 섹션 카드 제목에 대응한다(기타 시트 전용).
      const sectionRow = ws.addRow([b.label, '']);
      sectionRow.eachCell({ includeEmpty: true }, (cell) => { cell.font = { bold: true }; applyFill(cell, '#dbe4f3'); });
      return;
    }
    if (b.kind === 'kv') {
      const row = ws.addRow([b.label, b.value]);
      row.getCell(1).font = { bold: true };
      row.getCell(1).alignment = { vertical: 'top', wrapText: true };
      row.getCell(2).alignment = { vertical: 'top', wrapText: true };
      return;
    }
    // 라벨을 표 헤더와 같은 행(칼럼 A)에 두어, 다른 항목처럼 라벨 바로 옆(같은 행)에
    // 내용이 바로 보이도록 한다 — 라벨만 있는 행을 따로 두면 값이 한 줄 아래로 밀려 보인다.
    const headRow = ws.addRow([b.label, ...b.headers]);
    headRow.getCell(1).font = { bold: true };
    headRow.getCell(1).alignment = { vertical: 'top', wrapText: true };
    headRow.eachCell((cell, col) => { if (col > 1) { cell.font = { bold: true }; applyFill(cell, '#f3f4f6'); } });
    const firstDataRow = headRow.number + 1;
    b.rows.forEach((r) => ws.addRow(['', ...r]));
    if (b.rows.length > 1) {
      (b.mergeCols ?? []).forEach((c) => {
        const col = c + 2; // A열은 라벨 칸
        ws.mergeCells(firstDataRow, col, firstDataRow + b.rows.length - 1, col);
        ws.getCell(firstDataRow, col).alignment = { vertical: 'middle', horizontal: 'center' };
      });
    }
  });
  return ws;
}

/** 의뢰 목적 — other_purpose 는 배열(신규)이며, 구버전 문서는 문자열일 수 있어 양쪽 모두 처리한다. */
function buildPurposeValue(d: Partial<DetailFormState>): string {
  const opRaw = d.other_purpose as unknown as string[] | string | undefined;
  const otherPurposeText = Array.isArray(opRaw) ? opRaw.map((o) => `[${o}]`).join('') : (opRaw || '');
  if (!d.request_purpose) return '-';
  return otherPurposeText ? `${d.request_purpose}(${otherPurposeText})` : d.request_purpose;
}

/** 지도 편차 — C가문(상/하판 리전별)인지 여부를 스냅샷 자체의 only_prodc 로 판별한다. */
function buildMapValue(d: Partial<DetailFormState>, t: TFunction): string {
  if (d.only_prodc === PRODC_YES) {
    // claude 수정 (2026-12-29): 중간 추가 — 중간을 쓰지 않거나 도입 전 의뢰서면 중간 줄을 넣지 않는다
    const regionLine = (region: 'top' | 'middle' | 'bottom'): string => {
      const label = t(`request.prodc_${region}`);
      if (d[`map_change_${region}`] === MAP_NO_CHANGE) return `[${label}] ${t('request.map_no_change')}`;
      const x = d[`map_value_x_${region}`];
      const y = d[`map_value_y_${region}`];
      return `[${label}] X: ${x ? `${x}um` : '-'} / Y: ${y ? `${y}um` : '-'}`;
    };
    const reasonPart = d.map_reason ? t('request.reason_suffix', { reason: d.map_reason }) : '';
    const middleLine = hasMiddleMapValue(d) ? `${regionLine('middle')}\n` : '';
    return `${regionLine('top')}\n${middleLine}${regionLine('bottom')}${reasonPart}`;
  }
  if (!d.map_change) return '';
  return t('request.change_prefix', { value: d.map_change })
    + (d.map_value_x ? ` / X: ${d.map_value_x}um` : '')
    + (d.map_value_y ? ` / Y: ${d.map_value_y}um` : '')
    + (d.map_reason ? t('request.reason_suffix', { reason: d.map_reason }) : '');
}

/**
 * 예외 구역 칩에 함께 보여줄 합의자 미지정 사유 — '변경 있음'일 때만 의미가 있고, 없으면 ''.
 * 상세 화면 칩·이력 확인·엑셀이 같은 기준을 쓰도록 여기서 공유한다.
 * 구버전 스냅샷에는 필드가 없으므로 ?? '' 와 trim 으로 정규화해 비교 시 거짓 변경이 생기지 않게 한다.
 */
export function eaNoneReasonOf(d: Partial<DetailFormState> | null | undefined): string {
  if (d?.ea_change !== EA_HAS_CHANGE) return '';
  return String(d.sales_agreer_none_reason ?? '').trim();
}

function buildEaValue(d: Partial<DetailFormState>, t: TFunction): string {
  if (!d.ea_change) return '';
  const noneReason = eaNoneReasonOf(d);
  return t('request.change_prefix', { value: d.ea_change })
    + (d.ea_value ? t('request.value_suffix_mm', { value: d.ea_value }) : '')
    + (noneReason ? t('request.sales_agreer_none_reason_suffix', { reason: noneReason }) : '');
}

function buildBbValue(d: Partial<DetailFormState>, t: TFunction): string {
  const entries = d.bb_entries;
  if (!Array.isArray(entries) || entries.length === 0) return '-';
  return entries
    .map((e, i) => (
      `[${i + 1}] ${t('request.bb_ref_line')}: ${e.location || '-'}`
      + ` / ${t('request.bb_ref_part_id')}: ${e.product || '-'}`
      + ` / ${t('request.bb_ref_process_id')}: ${e.process_id || '-'}`
    ))
    .join('\n');
}

function prodcScopeLabel(d: Partial<DetailFormState>, t: TFunction): string {
  switch (d.prodc_scope) {
    case 'top': return t('request.prodc_top');
    case 'middle': return t('request.prodc_middle');
    case 'bottom': return t('request.prodc_bottom');
    case 'only_top': return t('request.prodc_only_top');
    case 'only_bottom': return t('request.prodc_only_bottom');
    default: return '';
  }
}

function buildProdcInfo(d: Partial<DetailFormState>, t: TFunction): string {
  const lines: string[] = [];
  const scope = prodcScopeLabel(d, t);
  if (scope) lines.push(`[${t('request.prodc_apply_region')}] ${scope}`);
  if (d.prodc_top_line || d.prodc_top_process || d.prodc_top_product) {
    lines.push(`[${t('request.plate_top')}] ${d.prodc_top_line || '-'} / ${d.prodc_top_process || '-'} / ${d.prodc_top_product || '-'}`);
  }
  const middleUse = d.prodc_middle_use;
  if (middleUse) {
    if (middleUse === '미사용') {
      lines.push(`[${t('request.plate_middle')}] 미사용`);
    } else {
      lines.push(`[${t('request.plate_middle')}] ${d.prodc_middle_line || '-'} / ${d.prodc_middle_process || '-'} / ${d.prodc_middle_product || '-'}`);
    }
  }
  if (d.prodc_bottom_line || d.prodc_bottom_process || d.prodc_bottom_product) {
    lines.push(`[${t('request.plate_bottom')}] ${d.prodc_bottom_line || '-'} / ${d.prodc_bottom_process || '-'} / ${d.prodc_bottom_product || '-'}`);
  }
  return lines.join('\n');
}

// ===== 상세 정보 텍스트 시트 =====

function addDetailInfoSheet(wb: ExcelJS.Workbook, t: TFunction, sheetName: string, doc: RequestDocument, detail: Partial<DetailFormState>): void {
  const blocks: InfoBlock[] = [];
  const isAdiCdChange = detail.request_purpose === 'ADI CD 변경';

  blocks.push({ kind: 'kv', label: t('request.request_purpose'), value: buildPurposeValue(detail) });
  blocks.push({ kind: 'kv', label: t('request.line'), value: detail.line || '-' });
  blocks.push({ kind: 'kv', label: t('request.process_selection'), value: detail.process_selection || '-' });
  blocks.push({ kind: 'kv', label: t('request.partid_selection'), value: detail.partid_selection || '-' });
  blocks.push({ kind: 'kv', label: t('request.process_id'), value: detail.process_id || '-' });
  if (detail.customer_name) blocks.push({ kind: 'kv', label: t('request.customer_name'), value: detail.customer_name });
  // claude 수정 (2026-11-30): 내보내기 '의뢰 상세(텍스트)' 시트에 '모델명' 추가
  if (detail.model_name) blocks.push({ kind: 'kv', label: t('request.model_name'), value: detail.model_name });
  if (detail.customer_requirement) blocks.push({ kind: 'kv', label: t('request.customer_requirement'), value: detail.customer_requirement });
  if (detail.product_manager) blocks.push({ kind: 'kv', label: t('request.product_manager'), value: detail.product_manager });
  if (!isAdiCdChange) blocks.push({ kind: 'kv', label: t('request.mshot_change_cc_label'), value: fmtCcText(detail, t) });

  if (isAdiCdChange && (detail.adi_cd_extra_targets?.length ?? 0) > 0) {
    const rows = [
      [detail.partid_selection || '-', detail.process_id || '-'],
      ...(detail.adi_cd_extra_targets ?? []).map((r) => [r.partid_selection || '-', r.process_id || '-']),
    ];
    blocks.push({ kind: 'table', label: t('request.adi_cd_targets_title'), headers: [t('request.partid_selection'), t('request.process_id')], rows });
  }

  if (isAdiCdChange) {
    const before = detail.adi_cd_before ?? [];
    const after = detail.adi_cd_after ?? [];
    const hasSteps = before.some((r) => r.unregistered || r.step_id.trim() || r.step_desc.trim())
      || after.some((r) => r.unregistered || r.step_id.trim() || r.step_desc.trim());
    if (hasSteps) {
      const balanced = balanceAdiCdRows(before, after);
      const isRowUsed = (b: typeof balanced.before[number], a: typeof balanced.after[number]) =>
        b.unregistered || a.unregistered || !!b.step_id.trim() || !!b.step_desc.trim() || !!a.step_id.trim() || !!a.step_desc.trim();
      const rows = balanced.before
        .map((b, i) => [b, balanced.after[i]] as const)
        .filter(([b, a]) => isRowUsed(b, a))
        .map(([b, a]) => [
          b.unregistered ? t('request.adi_cd_unregistered') : b.step_id,
          b.unregistered ? '' : b.step_desc,
          a.unregistered ? t('request.adi_cd_unregistered') : a.step_id,
          a.unregistered ? '' : a.step_desc,
        ]);
      blocks.push({
        kind: 'table',
        label: t('request.adi_cd_section_title'),
        // claude 수정 (2026-10-19): ADI CD 에는 참조 요청서 개념이 없어 '변경전'/'변경후' 키를 쓴다(이전: '변경전 (참조 요청서)')
        headers: [`${ADI_CD_STEP_ID_LABEL}(${t('request.ba_before_col_manual')})`, `${ADI_CD_STEP_DESC_LABEL}(${t('request.ba_before_col_manual')})`, `${ADI_CD_STEP_ID_LABEL}(${t('request.ba_after_col_manual')})`, `${ADI_CD_STEP_DESC_LABEL}(${t('request.ba_after_col_manual')})`],
        rows,
      });
    }
  }

  if (detail.bb_zone) {
    blocks.push({ kind: 'kv', label: t('request.bb_status'), value: buildBbValue(detail, t) });
  }

  // claude 수정 (2026-12-18): 특이사항이 RichTextEditor HTML(이미지 첨부)이 되어 엑셀에는 서식을 뺀 글자만 넣는다(옛 일반 글은 그대로).
  const purposeNoteText = richNoteToText(detail.change_purpose_note);
  if (purposeNoteText) {
    blocks.push({ kind: 'kv', label: t('request.change_purpose_note'), value: purposeNoteText });
  }

  // claude 수정 (2026-10-21): 흐름도 Step 은 결재 상세 표와 같이 Layer ID 만 표기 — 'L01 ~ L03'(stepseq 제외).
  if ((detail.flow_chart?.length ?? 0) > 0) {
    const rows = (detail.flow_chart ?? []).map((r) => [
      r.location, r.product_name, r.process_id,
      formatFlowStepText(r),
    ]);
    blocks.push({ kind: 'table', label: t('request.flow_chart'), headers: [t('request.flow_line'), t('request.flow_partid'), t('request.flow_process_id'), 'Step'], rows });
  }

  // claude 수정 (2026-10-19): '없음' 문서는 작성 화면·상세보기와 같이 layer 컬럼을 빼고 머리글을 '변경전'/'변경후'로 쓴다
  if ((detail.merge_pairs?.length ?? 0) > 0) {
    const manualOnly = detail.merge_ref_mode === 'none';
    const fields: (keyof MergeRowInfo)[] = manualOnly
      ? ['process_id', 'sp', 'sd', 'pp']
      : ['process_id', 'sp', 'sd', 'pp', 'layerid'];
    const beforeCol = t(manualOnly ? 'request.ba_before_col_manual' : 'request.ba_before_col');
    const afterCol = t(manualOnly ? 'request.ba_after_col_manual' : 'request.ba_after_col');
    const fieldLabel = (f: keyof MergeRowInfo) => t(f === 'process_id' ? 'request.process_id' : f === 'layerid' ? 'request.col_layer' : `request.col_${f}`);
    const cells = (info: MergeRowInfo | null) => info ? fields.map((f) => info[f] || '-') : fields.map(() => t('request.ba_unregistered'));
    const rows = (detail.merge_pairs ?? []).map((pair) => [
      t(pair.table === 'J' ? 'request.jayer' : 'request.oayer'),
      ...cells(pair.before),
      ...cells(pair.after),
      t(`request.ba_kind_${deriveMergeKind(pair.before, pair.after)}`),
    ]);
    blocks.push({
      kind: 'table',
      label: t('request.ba_result_title'),
      headers: [
        t('request.ba_table_division'),
        ...fields.map((f) => `${fieldLabel(f)}(${beforeCol})`),
        ...fields.map((f) => `${fieldLabel(f)}(${afterCol})`),
        t('request.ba_kind'),
      ],
      rows,
    });
  }

  if (doc.reference_materials) {
    blocks.push({ kind: 'kv', label: t('request.submit_note_label'), value: doc.reference_materials });
  }

  addInfoSheet(wb, t, sheetName, blocks);
}

/** CC 적용 여부(mshot_change_cc) 표시 텍스트 — 미선택이면 "없음". */
function fmtCcText(detail: Partial<DetailFormState>, t: TFunction): string {
  if (detail.mshot_change_cc === 'exists') return t('request.cc_apply');
  if (detail.mshot_change_cc === 'not_exists') return t('request.cc_not_apply');
  return t('request.value_none');
}

// ===== MAP 정보 텍스트 시트 =====

function addMapInfoSheet(wb: ExcelJS.Workbook, t: TFunction, sheetName: string, detail: Partial<DetailFormState>): void {
  // ADI CD 변경은 MAP 정보를 작성하지 않는다 — 기본값 대신 화면과 같은 안내 문구만 담는다.
  if (detail.request_purpose === 'ADI CD 변경') {
    addInfoSheet(wb, t, sheetName, [{ kind: 'kv', label: t('request.section_map_r'), value: t('request.tab_adi_cd_not_applicable') }]);
    return;
  }
  const blocks: InfoBlock[] = [];
  const isMapRegisteredDetail = detail.map_type === 'EXISTING' || detail.map_type === 'CLONE';
  const isDeleteType = isMapDeleteEditType(detail.map_type);
  const isProdc = detail.only_prodc === PRODC_YES;

  blocks.push({ kind: 'kv', label: t('request.map_type'), value: detail.map_type || '-' });
  if (isMapRegisteredDetail && detail.source_line) blocks.push({ kind: 'kv', label: t('request.source_line'), value: detail.source_line });
  if (isMapRegisteredDetail && detail.source_partid) blocks.push({ kind: 'kv', label: t('request.source_partid_selection'), value: detail.source_partid });

  if (isDeleteType) {
    blocks.push({ kind: 'kv', label: t('request.map_change_reason_delete'), value: htmlToPlainText(detail.map_change_reason) || '-' });
  }

  // claude 수정 (2026-10-27): CLONE/EXISTING 잠금 항목을 무조건 "없음"으로 내보내던 것을 상세 보기와 같게 —
  // 실제로 기본값이면 "없음", 아니면(오류로 저장된 값) 저장값 앞에 잠금 항목 경고 문구를 붙여 내보낸다.
  const noneText = t('request.value_none');
  const withLockedMark = (value: string): string =>
    (isMapRegisteredDetail ? `${t('approval.locked_value_warning')} — ${value}` : value);

  if (!isDeleteType) {
    if (isMapRegisteredDetail && isLockedMapDefault(detail)) {
      blocks.push({ kind: 'kv', label: t('request.map'), value: noneText });
    } else {
      const isProdcMap = isProdc && !!(detail.map_change_top || detail.map_change_bottom || detail.map_value_x_top || detail.map_value_x_bottom);
      const isPlainMap = !isProdc && !!detail.map_change;
      if (isProdcMap || isPlainMap) blocks.push({ kind: 'kv', label: t('request.map'), value: withLockedMark(buildMapValue(detail, t)) });
    }
    if (isMapRegisteredDetail && isLockedEaDefault(detail)) {
      blocks.push({ kind: 'kv', label: t('request.ea_change'), value: noneText });
    } else if (detail.ea_change) {
      blocks.push({ kind: 'kv', label: t('request.ea_change'), value: withLockedMark(buildEaValue(detail, t)) });
    }
  }

  if (isMapRegisteredDetail && isLockedMshotDefault(detail)) {
    blocks.push({ kind: 'kv', label: t('request.mshot_change_status'), value: noneText });
  } else if (!isDeleteType && detail.mshot_change) {
    blocks.push({ kind: 'kv', label: t('request.mshot_change_status'), value: withLockedMark(detail.mshot_change) });
  }

  // claude 수정 (2026-11-13): '숫자 확인 필수'를 상세 보기 MAP 정보 탭과 같은 조건·위치(X표시 바로 다음)로 내보낸다(사진은 캡처 시트에만)
  const hasNumCheckImages = Array.isArray(detail.num_check_images) && detail.num_check_images.length > 0;
  if (!isDeleteType && (detail.num_check === NUM_CHECK_APPLIES || hasNumCheckImages)) {
    blocks.push({
      kind: 'kv',
      label: t('request.num_check_title'),
      value: detail.num_check === NUM_CHECK_APPLIES ? t('request.num_check_applies') : t('request.num_check_none'),
    });
    blocks.push({ kind: 'kv', label: t('request.num_check_value'), value: formatNumCheckValue(t, detail.num_check_value) || '-' });
  }

  if (!isDeleteType && detail.only_prodc) {
    blocks.push({ kind: 'kv', label: t('request.prodc_status'), value: detail.only_prodc });
    if (isProdc) {
      // PY 적용 여부는 CLONE/EXISTING(isMapRegisteredDetail)에서도 잠기지 않는 항목이라
      // 항상 실값을 그대로 내보낸다(다른 C가문 세부 정보처럼 "없음"으로 대체하지 않음).
      blocks.push({ kind: 'kv', label: t('request.py_apply'), value: detail.py_apply || '-' });
      if (isMapRegisteredDetail && isLockedProdcDetailDefault(detail)) {
        blocks.push({ kind: 'kv', label: t('approval.prodc_detail'), value: noneText });
      } else {
        const info = buildProdcInfo(detail, t);
        if (info) blocks.push({ kind: 'kv', label: t('approval.prodc_detail'), value: withLockedMark(info) });
      }
    }
  }

  if (detail.final_yn) {
    const gds = detail.final_yn === 'YES' && Array.isArray(detail.final_entries) && detail.final_entries.length > 0
      ? ` — ${t('request.final_gds')}: ${detail.final_entries.join(', ')}`
      : '';
    blocks.push({ kind: 'kv', label: t('request.final_yn_label'), value: `${detail.final_yn}${gds}` });
  }

  if (!isDeleteType) {
    let interVal: string;
    if (detail.inter === 'YES') {
      interVal = detail.in_apply
        ? [
            t('approval.inter_applied'),
            detail.in_apply === 'O' ? t('request.in_apply_o') : t('request.in_apply_x'),
            detail.inter_select ? t(`request.map_opt_inter_${detail.inter_select}` as never) : null,
          ].filter(Boolean).join(' / ')
        : [
            t('approval.inter_applied'),
            detail.inter_xs === '적용' ? t('approval.inter_xs_applied') : null,
            detail.inter_ys === '적용' ? t('approval.inter_ys_applied') : null,
          ].filter(Boolean).join(' / ');
      interVal = withLockedMark(interVal);
    } else {
      interVal = t('request.value_none');
    }
    blocks.push({ kind: 'kv', label: t('request.map_opt_inter'), value: interVal });

    const mapOptionDefs: { label: string; fieldKey: keyof DetailFormState }[] = [
      { label: t('request.map_opt_photo_backside'), fieldKey: 'photo_backside' },
      { label: t('request.map_opt_eds_backside'), fieldKey: 'eds_backside' },
      { label: t('request.map_opt_tsv'), fieldKey: 'tsv' },
      { label: t('request.map_opt_rf'), fieldKey: 'rf' },
      { label: t('request.map_opt_fullchip'), fieldKey: 'fullchip' },
      { label: t('request.map_opt_split'), fieldKey: 'split' },
      { label: t('request.map_opt_st'), fieldKey: 'st' },
      { label: t('request.map_opt_ecc'), fieldKey: 'ecc' },
      { label: t('request.map_opt_labelsideshot'), fieldKey: 'labelsideshot' },
      { label: t('request.map_opt_hpkglabelheight'), fieldKey: 'hpkglabelheight' },
    ];
    const active = mapOptionDefs.filter((o) => detail[o.fieldKey] === '적용');
    // claude 수정 (2026-10-27): 잠금 항목 경고는 CLONE/EXISTING 에서 잠기는 옵션이 적용됐을 때만 — TSV 등 예외 옵션만 적용이면 경고 없음
    const activeText = active.map((o) => o.label).join(', ');
    const hasLockedOption = active.some((o) => isMapOptionLockedWhenRegistered(o.fieldKey));
    blocks.push({ kind: 'kv', label: t('request.map_option_title'), value: active.length > 0 ? (hasLockedOption ? withLockedMark(activeText) : activeText) : t('request.value_none') });
  }

  addInfoSheet(wb, t, sheetName, blocks);
}

// ===== 기타 텍스트 시트 — (2026-10) CC 적용 여부를 상세 정보 시트로 옮겨 지금은 항목이 없다 =====

function addEtcInfoSheet(wb: ExcelJS.Workbook, t: TFunction, sheetName: string): void {
  addInfoSheet(wb, t, sheetName, [
    { kind: 'kv', label: t('request.section_etc'), value: t('request.value_none') },
  ]);
}

// claude 수정 (2026-12-07): '공정' 텍스트 시트 — 공정 탭 적용된 Map Option(현재 회차 기록: 켜진 옵션 / 대기 / 해당 없음 / MAP 정보 없음) 한 행
function addProcessInfoSheet(wb: ExcelJS.Workbook, t: TFunction, sheetName: string, doc: RequestDocument, detail: Partial<DetailFormState>): void {
  addInfoSheet(wb, t, sheetName, [
    { kind: 'kv', label: t('request.applied_map_option_title'), value: formatAppliedMapOptionView(resolveAppliedMapOptionView(doc, detail.request_purpose), t) },
  ]);
}

// claude 수정 (2026-11-13): 전체 export 'agent E' 시트 — 상세 보기 JOB 탭의 Validation System 표시(판정·변경 이력)를 그대로 담는다
function validationSystemLabel(v: ValidationSystemValue, t: TFunction): string {
  if (v === VS_TARGET) return t('request.validation_system_target');
  if (v === VS_NONTARGET) return t('request.validation_system_nontarget');
  return t('request.validation_system_na');
}

function addAgentESheet(wb: ExcelJS.Workbook, t: TFunction, detail: Partial<DetailFormState>, jayer: JayerRow[]): void {
  const hasPlel = isValidationTarget(jayer);
  const current: ValidationSystemValue = !hasPlel
    ? VS_NA
    : ((detail.validation_system === VS_TARGET || detail.validation_system === VS_NONTARGET) ? detail.validation_system : VS_TARGET);
  const lines = [validationSystemLabel(current, t)];
  const submitted = detail.validation_system_submitted;
  if (hasPlel && submitted && submitted !== current) {
    lines.push(t('request.validation_system_changed', { from: validationSystemLabel(submitted, t), to: validationSystemLabel(current, t) }));
  }
  if (detail.validation_system_changed_by) {
    const at = (detail.validation_system_changed_at ?? '').slice(0, 16).replace('T', ' ');
    lines.push(t('request.validation_system_changed_by', { name: detail.validation_system_changed_by, at }));
  }
  addInfoSheet(wb, t, t('request.export_sheet_agent_e'), [
    { kind: 'kv', label: t('request.validation_system'), value: lines.join('\n') },
  ]);
}

/** 비고 표에서 TARGET 열 위치(ILS·X·Y 다음) */
const TBVTLV_TARGET_COL = 3;

function addOvlInfoSheet(wb: ExcelJS.Workbook, t: TFunction, detail: Partial<DetailFormState>): void {
  const blocks: InfoBlock[] = [];
  blocks.push({ kind: 'kv', label: t('request.partial_shot'), value: detail.partial_shot || '-' });
  if ((detail.tbvtlv_thickness ?? '') !== '') {
    blocks.push({ kind: 'kv', label: t('request.tbvtlv_thickness'), value: detail.tbvtlv_thickness as string });
  }
  const entries = detail.tbvtlv_entries ?? [];
  if (entries.length > 0) {
    entries.forEach((entry) => {
      const label = `${t('request.tbvtlv')} — ${t('request.tbvtlv_sd_select')}: ${entry.sds.join(', ')}`;
      if (entry.noteRows && entry.noteRows.length > 0) {
        // claude 수정 (2026-12-01): TARGET 열(Y 옆) 추가 — SD 묶음당 값 하나라 행 전체를 세로 병합한다
        const rows = entry.noteRows.map((r, i) => [String(i + 1), r.x || '-', r.y || '-', i === 0 ? (entry.target || '-') : '', r.used]);
        blocks.push({ kind: 'table', label, headers: [t('request.tbvtlv_no'), t('request.tbvtlv_x'), t('request.tbvtlv_y'), t('request.tbvtlv_target'), t('request.tbvtlv_used')], rows, mergeCols: [TBVTLV_TARGET_COL] });
      } else {
        blocks.push({ kind: 'kv', label, value: entry.note || '-' });
      }
    });
  } else {
    blocks.push({ kind: 'kv', label: t('request.tbvtlv'), value: '-' });
  }
  addInfoSheet(wb, t, t('request.ovl_tab_info'), blocks);
}

// ===== 화면 캡처 이미지 시트 — 상세 정보 / MAP 정보 =====
// 캡처(html2canvas) 자체는 DOM 이 필요해 PagedDetailView 에서 하고, 여기서는 캡처된
// PNG 바이트를 받아 시트 하나에 그대로 박아 넣기만 한다.

export interface ScreenshotCapture {
  /** PNG 바이트(캔버스 toBlob 결과) */
  buffer: ArrayBuffer;
  /** 캡처 시점의 원본 픽셀 크기 — 엑셀에 넣을 때 비율 유지 스케일 계산에 쓴다. */
  width: number;
  height: number;
}

// 시트 안에서 보기 편하도록 캡처 이미지의 최대 폭을 제한한다(원본 비율 유지, 확대는 하지 않음).
const SCREENSHOT_MAX_WIDTH_PX = 1600;

function addScreenshotSheet(wb: ExcelJS.Workbook, sheetName: string, screenshot: ScreenshotCapture | null, failedMessage: string): void {
  const ws = wb.addWorksheet(sheetName);
  if (!screenshot) {
    ws.addRow([failedMessage]);
    return;
  }
  const scale = screenshot.width > SCREENSHOT_MAX_WIDTH_PX ? SCREENSHOT_MAX_WIDTH_PX / screenshot.width : 1;
  const width = Math.round(screenshot.width * scale);
  const height = Math.round(screenshot.height * scale);
  const imageId = wb.addImage({ buffer: screenshot.buffer as never, extension: 'png' });
  ws.addImage(imageId, { tl: { col: 0, row: 0 }, ext: { width, height } });
}

/** 캡처 이미지 시트와 구분되는 텍스트 시트 이름("상세 정보 (텍스트)" 형태). */
function textSheetName(baseName: string, t: TFunction): string {
  return `${baseName}${t('request.export_text_suffix')}`;
}

// ===== 단일 버튼 export =====

export async function exportJayer(
  doc: RequestDocument, t: TFunction,
  colorFilterSets: ColorFilterSet[] = [], activeColorFilterIds: Set<string> = NO_ACTIVE_COLOR_FILTERS,
): Promise<void> {
  const { jayer } = parseDoc(doc);
  const wb = new ExcelJS.Workbook();
  addJobSheet(wb, t, jayer, colorFilterSets, activeColorFilterIds);
  await downloadWorkbook(wb, `${doc.title}_JOB_${getNowString()}.xlsx`);
}

export async function exportOayer(
  doc: RequestDocument, t: TFunction,
  colorFilterSets: ColorFilterSet[] = [], activeColorFilterIds: Set<string> = NO_ACTIVE_COLOR_FILTERS,
): Promise<void> {
  const { detail, oayer } = parseDoc(doc);
  const wb = new ExcelJS.Workbook();
  addOvlSheet(wb, t, oayer, colorFilterSets, activeColorFilterIds);
  addOvlInfoSheet(wb, t, detail);
  await downloadWorkbook(wb, `${doc.title}_OVL_${getNowString()}.xlsx`);
}

export async function exportExtraLayer(doc: RequestDocument, t: TFunction): Promise<void> {
  const wb = new ExcelJS.Workbook();
  addExtraSheet(wb, t, toExtraLayerRows(doc.extra_layer_snapshot, EXTRA_EXPORT_ID_PREFIX));
  addExtraMatchSheet(wb, t, doc.extra_layer_match);
  await downloadWorkbook(wb, `${doc.title}_${t('request.extra_li')}_${getNowString()}.xlsx`);
}

export async function exportBb(doc: RequestDocument, t: TFunction): Promise<void> {
  const { detail, bb } = parseDoc(doc);
  const wb = new ExcelJS.Workbook();
  addBbSheet(wb, t, detail, bb);
  await downloadWorkbook(wb, `${doc.title}_BB_${getNowString()}.xlsx`);
}

export async function exportDetailInfoImage(doc: RequestDocument, t: TFunction, screenshot: ScreenshotCapture | null): Promise<void> {
  const { detail } = parseDoc(doc);
  const wb = new ExcelJS.Workbook();
  const sheetName = t('request.section_detail');
  addScreenshotSheet(wb, sheetName, screenshot, t('request.export_capture_failed'));
  addDetailInfoSheet(wb, t, textSheetName(sheetName, t), doc, detail);
  await downloadWorkbook(wb, `${doc.title}_${sheetName}_${getNowString()}.xlsx`);
}

export async function exportMapInfoImage(doc: RequestDocument, t: TFunction, screenshot: ScreenshotCapture | null): Promise<void> {
  const { detail } = parseDoc(doc);
  const wb = new ExcelJS.Workbook();
  // claude 수정 (2026-10-26): 시트·파일 이름을 상세 모달 탭 이름과 같은 'MAP 정보'로('R' → 'MAP 정보')
  const sheetName = t('request.section_map');
  addScreenshotSheet(wb, sheetName, screenshot, t('request.export_capture_failed'));
  addMapInfoSheet(wb, t, textSheetName(sheetName, t), detail);
  await downloadWorkbook(wb, `${doc.title}_${sheetName}_${getNowString()}.xlsx`);
}

export async function exportEtcInfoImage(doc: RequestDocument, t: TFunction, screenshot: ScreenshotCapture | null): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const sheetName = t('request.section_etc');
  addScreenshotSheet(wb, sheetName, screenshot, t('request.export_capture_failed'));
  addEtcInfoSheet(wb, t, textSheetName(sheetName, t));
  await downloadWorkbook(wb, `${doc.title}_${sheetName}_${getNowString()}.xlsx`);
}

// claude 수정 (2026-12-07): '공정' 탭 단독 export — 캡처 이미지 시트 + 텍스트 시트(기타 탭과 같은 구성)
export async function exportProcessInfoImage(doc: RequestDocument, t: TFunction, screenshot: ScreenshotCapture | null): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const sheetName = t('request.section_process');
  addScreenshotSheet(wb, sheetName, screenshot, t('request.export_capture_failed'));
  addProcessInfoSheet(wb, t, textSheetName(sheetName, t), doc, parseDoc(doc).detail);
  await downloadWorkbook(wb, `${doc.title}_${sheetName}_${getNowString()}.xlsx`);
}

export interface ExportAllScreenshots {
  detail: ScreenshotCapture | null;
  map: ScreenshotCapture | null;
  // claude 수정 (2026-12-07): 전체 export 에 '공정' 탭 캡처 시트를 기타 시트 앞에 담는다
  process: ScreenshotCapture | null;
  etc: ScreenshotCapture | null;
  // claude 수정 (2026-11-13): 결재 이력 증빙용으로 결재 경로 탭 캡처를 전체 export 마지막 시트에 담는다
  route: ScreenshotCapture | null;
}

/**
 * 상세 모달의 모든 sector(상세 정보/MAP 정보/JOB/agent E/OVL/OVL 정보/XXXXXX/BB/공정/기타/결재 경로)를 시트별로 나눠 한 파일에 담는다.
 * 상세 정보/MAP 정보/공정/기타는 호출부(PagedDetailView)가 미리 캡처해 넘긴 화면 이미지 시트 + 텍스트 시트
 * 두 장씩을, 결재 경로는 캡처 이미지 시트 한 장만 담는다.
 */
export interface ExportAllColorFilters {
  jayerColorFilterSets?: ColorFilterSet[];
  activeJayerColorFilterIds?: Set<string>;
  oayerColorFilterSets?: ColorFilterSet[];
  activeOayerColorFilterIds?: Set<string>;
}

export async function exportAll(
  doc: RequestDocument, t: TFunction, screenshots: ExportAllScreenshots,
  colorFilters: ExportAllColorFilters = {},
): Promise<void> {
  const { detail, jayer, oayer, bb } = parseDoc(doc);
  const wb = new ExcelJS.Workbook();
  const detailSheetName = t('request.section_detail');
  addScreenshotSheet(wb, detailSheetName, screenshots.detail, t('request.export_capture_failed'));
  addDetailInfoSheet(wb, t, textSheetName(detailSheetName, t), doc, detail);
  // claude 수정 (2026-10-26): 전체 export 의 MAP 시트 이름도 탭 이름과 같은 'MAP 정보'로('R' → 'MAP 정보')
  const mapSheetName = t('request.section_map');
  addScreenshotSheet(wb, mapSheetName, screenshots.map, t('request.export_capture_failed'));
  addMapInfoSheet(wb, t, textSheetName(mapSheetName, t), detail);
  addJobSheet(wb, t, jayer, colorFilters.jayerColorFilterSets, colorFilters.activeJayerColorFilterIds);
  // claude 수정 (2026-11-13): JOB 바로 뒤에 Validation System 을 담은 'agent E' 시트를 넣는다
  addAgentESheet(wb, t, detail, jayer);
  addOvlSheet(wb, t, oayer, colorFilters.oayerColorFilterSets, colorFilters.activeOayerColorFilterIds);
  addOvlInfoSheet(wb, t, detail);
  // claude 수정 (2026-10-28): 전체 export 에 XXXXXX 시트를 OVL 뒤에 추가(상세 모달 탭 순서와 같다)
  addExtraSheet(wb, t, toExtraLayerRows(doc.extra_layer_snapshot, EXTRA_EXPORT_ID_PREFIX));
  addExtraMatchSheet(wb, t, doc.extra_layer_match);
  addBbSheet(wb, t, detail, bb);
  // claude 수정 (2026-12-07): 기타 시트 앞에 '공정' 캡처·텍스트 시트 추가(상세 모달 탭 순서와 같다)
  const processSheetName = t('request.section_process');
  addScreenshotSheet(wb, processSheetName, screenshots.process, t('request.export_capture_failed'));
  addProcessInfoSheet(wb, t, textSheetName(processSheetName, t), doc, detail);
  const etcSheetName = t('request.section_etc');
  addScreenshotSheet(wb, etcSheetName, screenshots.etc, t('request.export_capture_failed'));
  addEtcInfoSheet(wb, t, textSheetName(etcSheetName, t));
  // claude 수정 (2026-11-13): 결재 경로 캡처 시트(탭 순서와 같게 맨 끝) 추가, 파일명 '전체' 하드코딩을 i18n 키로 교체
  addScreenshotSheet(wb, t('approval.tab_route'), screenshots.route, t('request.export_capture_failed'));
  await downloadWorkbook(wb, `${doc.title}_${t('request.export_all_file_suffix')}_${getNowString()}.xlsx`);
}
