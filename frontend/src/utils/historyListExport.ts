import ExcelJS from 'exceljs';
import type { TFunction } from 'i18next';
import { RequestDocument } from '../types';
import { STATUS_I18N_KEY } from '../components/StatusBadge';
import { getDocDetailFields } from './approvalTable';
import { formatDateTime } from './date';
import { downloadWorkbook, getNowString } from './detailExport';

// claude 수정 (2026-12-26): 이력 조회 목록 엑셀 다운로드 신설 — 화면에 보이는 탭마다 시트 1장(docs/HISTORY.md §2.6)

/** 시트 한 행 — 공통 컬럼은 doc 에서, 탭마다 다른 컬럼은 extra(extraColumns 와 같은 순서)에서 채운다. */
export interface HistoryExportRow {
  doc: RequestDocument;
  extra: (string | number)[];
}

export interface HistoryExportColumn {
  header: string;
  width: number;
}

/** 이력 조회 탭 하나 = 시트 하나. 어떤 탭을 담을지는 화면(HistoryPage)의 탭 목록이 정한다. */
export interface HistoryExportSheet {
  name: string;
  extraColumns: HistoryExportColumn[];
  rows: HistoryExportRow[];
}

const HEADER_FILL = 'FFE5E7EB';
const EMPTY_VALUE = '-';
/** 엑셀 시트 이름 제약 — 최대 31자, 아래 문자 사용 불가, 대소문자 무시 중복 불가 */
const SHEET_NAME_MAX = 31;
const SHEET_NAME_INVALID = /[*?:\\/[\]]/g;
const SHEET_NAME_REPLACEMENT = '_';

/**
 * 탭 이름을 엑셀이 받는 시트 이름으로 바꾼다. 라인 이름은 마스터 데이터라 무엇이든 올 수 있고,
 * 제약에 걸리면 파일 전체가 만들어지지 않으므로 금지 문자·길이·중복을 여기서 정리한다.
 */
export const toSheetName = (name: string, used: Set<string>): string => {
  const base = name.replace(SHEET_NAME_INVALID, SHEET_NAME_REPLACEMENT).slice(0, SHEET_NAME_MAX) || SHEET_NAME_REPLACEMENT;
  let candidate = base;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) {
    const suffix = `(${n})`;
    candidate = `${base.slice(0, SHEET_NAME_MAX - suffix.length)}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
};

const commonColumns = (t: TFunction): HistoryExportColumn[] => [
  { header: t('history.col_id'), width: 8 },
  { header: t('approval.col_line'), width: 10 },
  { header: t('approval.col_purpose'), width: 18 },
  { header: t('approval.col_map_purpose'), width: 14 },
  { header: t('history.col_title'), width: 50 },
  { header: t('history.col_product'), width: 20 },
  { header: t('history.col_requester'), width: 14 },
  { header: t('history.export_col_department'), width: 18 },
  { header: t('history.col_status'), width: 12 },
  { header: t('history.col_submitted'), width: 20 },
];

const commonValues = (doc: RequestDocument, index: number, t: TFunction): (string | number)[] => {
  const detail = getDocDetailFields(doc);
  const statusKey = STATUS_I18N_KEY[doc.status];
  return [
    index + 1,
    detail.line || EMPTY_VALUE,
    [detail.purpose || EMPTY_VALUE, ...detail.otherPurpose].join('\n'),
    detail.isAdiCd ? t('approval.step_na') : (detail.mapType || EMPTY_VALUE),
    doc.title,
    doc.product_name || EMPTY_VALUE,
    doc.requester_name || EMPTY_VALUE,
    doc.requester_department || EMPTY_VALUE,
    statusKey ? t(statusKey as never) : doc.status,
    formatDateTime(doc.submitted_at),
  ];
};

/** 넘겨받은 탭 순서대로 시트를 만들어 내려받는다. 0건인 탭도 제목 줄만 있는 시트로 남긴다. */
export const exportHistoryList = async (sheets: HistoryExportSheet[], t: TFunction): Promise<void> => {
  const wb = new ExcelJS.Workbook();
  const usedNames = new Set<string>();
  sheets.forEach((sheet) => {
    const ws = wb.addWorksheet(toSheetName(sheet.name, usedNames));
    const columns = [...commonColumns(t), ...sheet.extraColumns];
    const header = ws.addRow(columns.map((c) => c.header));
    header.eachCell((cell) => {
      cell.font = { bold: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_FILL } };
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; });
    sheet.rows.forEach(({ doc, extra }, index) => {
      const row = ws.addRow([...commonValues(doc, index, t), ...extra]);
      row.eachCell((cell) => { cell.alignment = { vertical: 'top', wrapText: true }; });
    });
  });
  await downloadWorkbook(wb, `${t('history.export_file_prefix')}_${getNowString()}.xlsx`);
};
