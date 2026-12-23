import React, { useState, useRef, useMemo, forwardRef, useImperativeHandle } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import html2canvas from 'html2canvas';
import { APPLIED_MAP_OPTION_STATUS_NO_ENTRY, RequestDocument, UserRole, DetailFormState, ValidationSystemValue, PartialShotValue, FlowChartRow, JayerRow, OayerRow, ExtraLayerRow, BbTableRow, AcsSelections, HistorySnapshot, MergePair, MergeRowInfo, MergeRefMode, AdiCdStep, LayerFilterSet, ColorFilterSet, RoundSubmitter } from '../types';
import Modal, { useModalFullscreen } from './Modal';
import { ST_CELL_COLOR } from '../utils/stCellColor';
import { bbTabColor } from '../utils/bbTabColors';
import { sanitizeRichHtml } from '../utils/sanitizeRichHtml';
import { hasRichNoteContent, isRichHtml, richNoteToText } from '../utils/richNote';
import { APPLIED_MAP_OPTION_LABEL_KEYS, formatAppliedMapOptionScope, formatAppliedMapOptionSnapshot, resolveAppliedMapOptionView, sortedAppliedMapOptionSnapshots } from '../utils/appliedMapOption';
import { buildAdiCdTargets } from '../utils/approvalTable';
import { diffBaseSnapshot, historyRoundLabels } from '../utils/historyRounds';
import { AcsLayerGroup, acsDuplicateLayers, extraLayerBlocks, isAcsCheckDone, isAcsCheckNeeded, isAcsSelectionComplete } from '../utils/acsCheck';
import AdiCdTargetsCell from './AdiCdTargetsCell';
import {
  VALIDATION_CELL_COLOR, VS_TARGET, VS_NONTARGET, VS_NA, isMapDeleteEditType, isOverlayOnlyPurpose, ADI_CD_STEP_ID_LABEL, ADI_CD_STEP_DESC_LABEL, isRowInactive,
  isLockedMapDefault, isLockedEaDefault, isLockedMshotDefault, isLockedProdcDetailDefault, isMapOptionLockedWhenRegistered,
  NUM_CHECK_APPLIES, MAP_TYPE_EXISTING,
} from '../pages/RequestPage/constants';
import { isValidationKeywordRow, isValidationTarget, deriveMergeKind, balanceAdiCdRows, matchLayerColor, formatFlowStepText, toExtraLayerRows, formatNumCheckValue } from '../pages/RequestPage/helpers';
import { ValidationSystemBadge, ValidationSystemToggle, useValidationSystemLabel } from './ValidationSystem';
import ReviewItems, { ReviewItemsProps } from './ReviewItems';
import {
  exportJayer as exportJayerXlsx,
  exportOayer as exportOayerXlsx,
  exportExtraLayer as exportExtraLayerXlsx,
  exportBb as exportBbXlsx,
  exportDetailInfoImage as exportDetailInfoImageXlsx,
  exportMapInfoImage as exportMapInfoImageXlsx,
  exportEtcInfoImage as exportEtcInfoImageXlsx,
  exportProcessInfoImage as exportProcessInfoImageXlsx,
  ScreenshotCapture,
  ExportAllScreenshots,
  eaNoneReasonOf,
} from '../utils/detailExport';

/** J-ayer 검토 항목 패널에 그대로 넘겨주는 props (호출부가 상태·핸들러를 소유한다) */
export type ReviewItemsPanelProps = ReviewItemsProps;

// ===== Table Components =====

// ── 흐름도 "조합 강조 색상" 기능 (제거 가능) ──────────────────────────────
// 목적: 흐름도 각 행의 위치/제품 이름/조리법이 이 문서 자체의 라인/제품 이름/조리법
// (Step1에서 고른 line/partid_selection/process_id)과 같으면 굵은 검정, 다르면
// 조합별로 고유한 보조색으로 구분한다. 강조가 아니라 "구분"이 목적이라 채도를
// 낮춘 톤만 쓴다. 같은 조합은 항상 같은 색, 다른 조합은 항상 다른 색(팔레트를
// 순환 배정 — 서로 다른 조합이 6개를 넘으면 색이 재사용된다).
// 되돌리려면: 아래 FLOW_COMBO_PALETTE 상수, buildFlowComboColors 함수,
// FlowChartTable의 currentLine/currentPartidSelection/currentProcessId props와
// comboColors 사용 부분, 호출부(FlowChartTable 사용 지점)의 세 prop 전달,
// global.css의 "흐름도 조합 강조 색상" 규칙을 지우면 된다.
const FLOW_COMBO_PALETTE = ['#6b85ae', '#a9825f', '#7c9a6b', '#9b738f', '#5f9d94', '#8478a8'] as const;

const flowComboKey = (location: string, productName: string, processId: string): string =>
  `${location}|${productName}|${processId}`;

/** 흐름도 행들을 훑어 REF와 다른 조합마다 팔레트 색을 하나씩(등장 순서대로) 배정한다. */
function buildFlowComboColors(rows: FlowChartRow[], refKey: string): Map<string, string> {
  const colors = new Map<string, string>();
  let next = 0;
  rows.forEach((r) => {
    const key = flowComboKey(r.location, r.product_name, r.process_id);
    if (key === refKey || colors.has(key)) return;
    colors.set(key, FLOW_COMBO_PALETTE[next % FLOW_COMBO_PALETTE.length]);
    next += 1;
  });
  return colors;
}
// ── 흐름도 "조합 강조 색상" 기능 끝 ──────────────────────────────────────

/** 지도 편차·예외 구역 칩 — 값 문자열 안의 숫자(um/mm) 토큰만 진하게 강조할 때 쓰는 패턴과 스타일. */
const NUMERIC_VALUE_PATTERN = /-?\d+(?:\.\d+)?(?:um|mm)/g;
const numberHighlightStyle: React.CSSProperties = { color: '#dc3545', fontWeight: 800 };

function renderWithHighlightedNumbers(value: string): React.ReactNode {
  const parts = value.split(NUMERIC_VALUE_PATTERN);
  const matches = value.match(NUMERIC_VALUE_PATTERN) ?? [];
  return parts.reduce<React.ReactNode[]>((acc, part, i) => {
    acc.push(part);
    if (matches[i]) acc.push(<span key={i} style={numberHighlightStyle}>{matches[i]}</span>);
    return acc;
  }, []);
}

function FlowChartTable({
  rows,
  currentLine,
  currentPartidSelection,
  currentProcessId,
}: {
  rows: FlowChartRow[];
  currentLine: string;
  currentPartidSelection: string;
  currentProcessId: string;
}) {
  const { t } = useTranslation();
  const refKey = flowComboKey(currentLine, currentPartidSelection, currentProcessId);
  const comboColors = useMemo(() => buildFlowComboColors(rows, refKey), [rows, refKey]);
  if (!rows || rows.length === 0) return <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{t('common.no_data')}</div>;
  return (
    <table className="table table-auto" style={{ fontSize: '0.8rem', marginBottom: 8 }}>
      <thead><tr><th>{t('request.flow_line')}</th><th>{t('request.flow_partid')}</th><th>{t('request.flow_process_id')}</th><th>Step</th></tr></thead>
      <tbody>
        {rows.map((r) => {
          const key = flowComboKey(r.location, r.product_name, r.process_id);
          const isMatch = key === refKey;
          const style = isMatch ? undefined : ({ '--fcc': comboColors.get(key) } as React.CSSProperties);
          return (
            <tr key={r.id} className={isMatch ? 'fc-match' : 'fc-diff'} style={style}>
              <td>{r.location}</td>
              <td>{r.product_name}</td>
              <td>{r.process_id}</td>
              {/* claude 수정 (2026-10-21): Step 칸에 stepseq 를 표시하지 않고 Layer ID 만 보인다(상세 표가 복잡해 보여서). */}
              <td>{formatFlowStepText(r)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * 참조 요청서 Merge 의 변경전/변경후 표 (읽기 전용).
 * 작성 화면(BeforeAfterPanel)의 확정 표와 같은 형식 — 미등록은 한쪽 칸을 합쳐 한 줄로 보여준다.
 * claude 수정 (2026-10-19): '없음' 문서(manualOnly)는 작성 화면과 같이 layer 컬럼을 빼고 머리글을 '변경전'/'변경후'로 쓴다.
 */
function MergePairsTable({ pairs, manualOnly }: { pairs: MergePair[]; manualOnly: boolean }) {
  const { t } = useTranslation();
  const fields: (keyof MergeRowInfo)[] = manualOnly
    ? ['process_id', 'sp', 'sd', 'pp']
    : ['process_id', 'sp', 'sd', 'pp', 'layerid'];

  const cells = (info: MergeRowInfo | null, other: MergeRowInfo | null) => {
    if (!info) {
      return <td colSpan={fields.length} className="ba-cell-unreg">{t('request.ba_unregistered')}</td>;
    }
    return (
      <>
        {fields.map((f) => (
          <td key={f} className={other && other[f] !== info[f] ? 'ba-cell-changed' : undefined}>
            {info[f] || '—'}
          </td>
        ))}
      </>
    );
  };

  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="ba-table ba-result-table">
        {/* claude 수정 (2026-10-21): 작성 화면과 같이 컬럼 폭 고정 — 구분·종류는 고정 폭, 데이터 칸은 남은 폭을 똑같이 나눈다 */}
        <colgroup>
          <col className="ba-col-division" />
          {Array.from({ length: fields.length * 2 }, (_, i) => <col key={i} />)}
          <col className="ba-col-kind" />
        </colgroup>
        <thead>
          <tr>
            <th rowSpan={2}>{t('request.ba_table_division')}</th>
            <th colSpan={fields.length} className="ba-group-before">{t(manualOnly ? 'request.ba_before_col_manual' : 'request.ba_before_col')}</th>
            <th colSpan={fields.length} className="ba-group-after">{t(manualOnly ? 'request.ba_after_col_manual' : 'request.ba_after_col')}</th>
            <th rowSpan={2}>{t('request.ba_kind')}</th>
          </tr>
          <tr>
            {(['before', 'after'] as const).map((side) => fields.map((f) => (
              <th key={`${side}_${f}`} className={side === 'before' ? 'ba-group-before' : 'ba-group-after'}>
                {t(f === 'process_id' ? 'request.process_id'
                  : f === 'layerid' ? 'request.col_layer'
                  : `request.col_${f}`)}
              </th>
            )))}
          </tr>
        </thead>
        <tbody>
          {pairs.map((pair, i) => (
            <tr key={pair.id ?? `${pair.beforeId ?? 'none'}_${pair.afterId ?? 'none'}_${i}`}>
              <td>
                <span className={`ba-badge ba-badge-${pair.table === 'J' ? 'j' : 'o'}`}>
                  {t(pair.table === 'J' ? 'request.jayer' : 'request.oayer')}
                </span>
              </td>
              {cells(pair.before, pair.after)}
              {cells(pair.after, pair.before)}
              <td>
                <span className={`ba-badge ba-badge-${deriveMergeKind(pair.before, pair.after)}`}>
                  {t(`request.ba_kind_${deriveMergeKind(pair.before, pair.after)}`)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * ADI CD 변경 — 변경전/변경후 스텝 표 (읽기 전용). 작성 화면(AdiCdPanel)과 같은 좌/우 구성.
 * 두 표는 같은 인덱스끼리 짝을 이루므로(§행 수 동일 규칙) 어느 한쪽만 걸러내면 짝이 어긋난다 —
 * 양쪽 다 비어 있는(미등록도 아닌, 완전히 안 쓴) 행만 함께 제거한다. 이 규칙 도입 전 문서는
 * 개수가 다를 수 있어 짧은 쪽을 화면 표시용으로만 채워 맞춘다(balanceAdiCdRows, 저장값은 안 건드림).
 */
function AdiCdStepsTable({ before, after }: { before: AdiCdStep[]; after: AdiCdStep[] }) {
  const { t } = useTranslation();
  const balanced = balanceAdiCdRows(before, after);
  const isRowUsed = (b: AdiCdStep, a: AdiCdStep) =>
    b.unregistered || a.unregistered
    || !!b.step_id.trim() || !!b.step_desc.trim() || !!a.step_id.trim() || !!a.step_desc.trim();
  const usedIndices = balanced.before
    .map((_, i) => i)
    .filter((i) => isRowUsed(balanced.before[i], balanced.after[i]));
  const beforeRows = usedIndices.map((i) => balanced.before[i]);
  const afterRows = usedIndices.map((i) => balanced.after[i]);

  const renderTable = (rows: AdiCdStep[]) => (
    <table className="table" style={{ fontSize: '0.8rem' }}>
      <thead><tr><th>{ADI_CD_STEP_ID_LABEL}</th><th>{ADI_CD_STEP_DESC_LABEL}</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            {r.unregistered ? (
              <td colSpan={2} style={{ color: 'var(--text-muted)' }}>{t('request.adi_cd_unregistered')}</td>
            ) : (
              <><td>{r.step_id}</td><td>{r.step_desc}</td></>
            )}
          </tr>
        ))}
        {rows.length === 0 && (
          <tr><td colSpan={2} style={{ color: 'var(--text-muted)' }}>{t('common.no_data')}</td></tr>
        )}
      </tbody>
    </table>
  );

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
      <div>
        <div style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: 4 }}>{t('request.adi_cd_before')}</div>
        {renderTable(beforeRows)}
      </div>
      <div>
        <div style={{ fontWeight: 700, fontSize: '0.82rem', marginBottom: 4 }}>{t('request.adi_cd_after')}</div>
        {renderTable(afterRows)}
      </div>
    </div>
  );
}

const changedRowStyle: React.CSSProperties = {
  outline: '2px solid #dc3545',
  outlineOffset: '-2px',
  background: 'rgba(220,53,69,0.04)',
};

const histBtnStyle: React.CSSProperties = {
  fontSize: '0.68rem', padding: '2px 7px', borderRadius: 4,
  background: 'none', border: '1px solid #dc3545',
  color: '#dc3545', cursor: 'pointer', fontWeight: 700,
  whiteSpace: 'nowrap',
};

// activeColorFilterIds 를 안 넘기는 호출부(HistoryPage 등)를 위한 고정 빈 Set — 매 렌더마다
// 새 Set 을 만들지 않기 위해 모듈 스코프에 하나만 둔다.
const EMPTY_COLOR_FILTER_IDS = new Set<string>();

// ===== Row Diff Modal (가로형: 원본 표 형식 유지) =====

interface DiffField { key: string; label: string; format?: (v: any) => string; }

/**
 * 표 3종의 이력 컬럼 정의(모듈 상수).
 * **이 목록이 곧 변경 판정 기준이다** — 이력 모달에 보이는 값이 같으면 변경이 아니다.
 * 내부 필드(loaded·entryId 등)를 비교에서 자동으로 제외하므로,
 * 나중에 행 타입에 필드가 추가돼도 이력 오탐이 생기지 않는다.
 */
interface DiffFieldDef { key: string; label?: string; labelKey?: string; }

const JAYER_DIFF_FIELDS: DiffFieldDef[] = [
  { key: 'updated',      labelKey: 'request.col_updated_date' },
  { key: 'process_id',   labelKey: 'request.process_id' },
  { key: 'sp',           labelKey: 'request.col_sp' },
  { key: 'sd',           labelKey: 'request.col_sd' },
  { key: 'layerid',      labelKey: 'request.col_layer' },
  { key: 'pp',           labelKey: 'request.col_pp' },
  { key: 'st',           labelKey: 'request.col_st_j' },
  { key: 'new_or_copy',  labelKey: 'request.col_new_or_copy' },
  { key: 'product_name', labelKey: 'request.col_product_name' },
  { key: 'step',         labelKey: 'request.col_step' },
  { key: 'item_id',      labelKey: 'request.col_item_id' },
];

const OAYER_DIFF_FIELDS: DiffFieldDef[] = [
  { key: 'updated',      labelKey: 'request.col_updated_date' },
  { key: 'process_id',   labelKey: 'request.process_id' },
  { key: 'sp',           labelKey: 'request.col_sp' },
  { key: 'sd',           labelKey: 'request.col_sd' },
  { key: 'layerid',      labelKey: 'request.col_layer' },
  { key: 'pp',           labelKey: 'request.col_pp' },
  { key: 'st',           labelKey: 'request.col_st_o' },
  { key: 'new_or_copy',  labelKey: 'request.col_new_or_copy' },
  { key: 'product_name', labelKey: 'request.col_product_name' },
  { key: 'step',         labelKey: 'request.col_step' },
];

// claude 수정 (2026-10-28): XXXXXX 스냅샷 행 임시 id 접두어 — 현재 회차 / 지난 회차(뒤에 회차 번호가 붙는다)
const EXTRA_CURRENT_ID_PREFIX = 'extra-cur';
const EXTRA_ROUND_ID_PREFIX = 'extra-r';

// claude 수정 (2026-10-28): XXXXXX 표 비교 컬럼 — J-layer 앞 6개 컬럼과 같다(사용자 입력 컬럼은 없다)
const EXTRA_DIFF_FIELDS: DiffFieldDef[] = JAYER_DIFF_FIELDS.slice(0, 6);

const BB_DIFF_FIELDS: DiffFieldDef[] = [
  { key: 'process_id',    labelKey: 'request.process_id' },
  { key: 'ss',            labelKey: 'request.col_sp' },
  { key: 'sd',            labelKey: 'request.col_sd' },
  { key: 'bb_process_id', labelKey: 'request.col_bb_process_id' },
  { key: 'bb_name',       labelKey: 'request.col_bb_partid' },
  { key: 'bb_layer',      labelKey: 'request.col_bb_layer' },
  { key: 'bb_ss',         labelKey: 'request.col_bb_stepseq' },
  { key: 'bb_step',       labelKey: 'request.col_bb_step' },
  { key: 'remark',        labelKey: 'request.col_remark' },
];

/** 컬럼 정의 → 라벨이 채워진 DiffField. 정의가 한 곳이라 판정 기준과 표시가 어긋나지 않는다. */
function toDiffFields(defs: DiffFieldDef[], t: TFunction): DiffField[] {
  return defs.map((d) => ({ key: d.key, label: d.label ?? t(d.labelKey as never) }));
}

// 회차 축 — 1차~직전 회차 스냅샷 + 현재값을 한 배열로 묶어 모든 이력 UI 가 공유한다.
const currentRoundLabel = (t: TFunction) => t('request.current_round_label');
const roundLabel = (t: TFunction, i: number) => t('request.round_submit_label', { n: i + 1 });

/** 이력 표에서 그 회차에 대응하는 행이 없을 때 쓰는 표시값(화면용) */
const noRowMark = (t: TFunction) => `(${t('request.value_none')})`;
/** 위 표시값과 별개로, "행 없음" 상태를 비교하는 내부 판정용 고정 시그니처(번역과 무관해야 한다) */
const NO_ROW_SIG = '__NO_ROW__';

interface RoundSnapshot {
  label: string;
  timestamp: string | null;
  detail: any;
  jayerRows: JayerRow[];
  oayerRows: OayerRow[];
  bbRows: BbTableRow[];
  // claude 수정 (2026-10-28): XXXXXX 상신 스냅샷 행 + 그 회차에 스냅샷이 기록됐는지(기능 배포 전 회차는 false — 비교에서 뺀다)
  extraRows: ExtraLayerRow[];
  extraTracked: boolean;
  // claude 수정 (2026-12-07): 공정 탭 적용된 Map Option 회차 기록의 표시값 — '공정' 탭 '모든 이력 확인'용 회차 축에만 채운다
  appliedMapOption?: string;
}

const fmtRoundTime = (ts: string | null): string => (ts ? new Date(ts).toLocaleString('ko-KR') : '-');

// 표 행 변경 전/후를 원본 표와 동일한 가로 형식(헤더=필드, 변경 전/후 2행)으로 비교
function RowDiffModal({
  title, fields, curRow, prevRow, onClose,
}: {
  title: string;
  fields: DiffField[];
  curRow: Record<string, any>;
  /** 이전 회차에 짝이 없는 행(이번에 새로 생긴 행)이면 null — 변경 전 칸을 '(없음)' 으로 채운다. */
  prevRow: Record<string, any> | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const cell = (f: DiffField, row: Record<string, any> | null) => {
    if (!row) return noRowMark(t);
    return (f.format ? f.format(row[f.key]) : String(row[f.key] ?? '')) || '';
  };
  const thS: React.CSSProperties = {
    padding: '5px 10px', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)',
    borderBottom: '1px solid var(--border)', background: 'var(--bg-secondary)',
    whiteSpace: 'nowrap', textAlign: 'center',
  };
  const rowHeadS: React.CSSProperties = {
    padding: '5px 12px', fontSize: '0.78rem', fontWeight: 800, whiteSpace: 'nowrap',
    background: 'var(--bg-secondary)', textAlign: 'left',
  };
  const tdS: React.CSSProperties = { padding: '5px 10px', fontSize: '0.82rem', textAlign: 'center', whiteSpace: 'nowrap' };
  const changed = fields.map((f) => cell(f, prevRow) !== cell(f, curRow));
  return (
    <Modal isOpen onClose={onClose} title={title}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', minWidth: 420 }}>
          <thead>
            <tr>
              <th style={thS}></th>
              {fields.map((f, i) => (
                <th key={f.key} style={{ ...thS, color: changed[i] ? '#dc3545' : 'var(--text-muted)' }}>{f.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style={{ ...rowHeadS, color: '#dc3545' }}>{t('request.before_label')}</td>
              {fields.map((f, i) => (
                <td key={f.key} style={{ ...tdS, color: changed[i] ? '#dc3545' : 'var(--text-primary)', background: changed[i] ? 'rgba(220,53,69,0.06)' : undefined }}>{cell(f, prevRow) || '-'}</td>
              ))}
            </tr>
            <tr>
              <td style={{ ...rowHeadS, color: '#155724' }}>{t('request.after_label')}</td>
              {fields.map((f, i) => (
                <td key={f.key} style={{ ...tdS, color: changed[i] ? '#155724' : 'var(--text-primary)', fontWeight: changed[i] ? 700 : 400, background: changed[i] ? 'rgba(21,87,36,0.06)' : undefined }}>{cell(f, curRow) || '-'}</td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

// 표 행의 회차별 이력 모달 — 헤더=원본 표의 필드, 본문 1행 = 1회차.
// 결재 진행 중에는 쓰지 않는다(그 화면은 RowDiffModal 의 변경 전/후 2행 고정).
function RowRoundHistoryModal({
  title, fields, rounds, onClose,
}: {
  title: string;
  fields: DiffField[];
  rounds: { label: string; timestamp: string | null; row: Record<string, any> | null }[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const cell = (f: DiffField, row: Record<string, any> | null): string => {
    if (!row) return noRowMark(t);
    return (f.format ? f.format(row[f.key]) : String(row[f.key] ?? '')) || '';
  };
  const thS: React.CSSProperties = {
    padding: '5px 10px', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)',
    borderBottom: '1px solid var(--border)', background: 'var(--bg-secondary)',
    whiteSpace: 'nowrap', textAlign: 'center',
  };
  const rowHeadS: React.CSSProperties = {
    padding: '5px 12px', fontSize: '0.78rem', fontWeight: 800, whiteSpace: 'nowrap',
    background: 'var(--bg-secondary)', textAlign: 'left',
  };
  const tdS: React.CSSProperties = { padding: '5px 10px', fontSize: '0.82rem', textAlign: 'center', whiteSpace: 'nowrap' };
  return (
    <Modal isOpen onClose={onClose} title={title}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', minWidth: 420 }}>
          <thead>
            <tr>
              <th style={thS}>{t('request.submit_round_col')}</th>
              <th style={thS}>{t('request.time_col')}</th>
              {fields.map((f) => <th key={f.key} style={thS}>{f.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rounds.map((r, ri) => {
              const isCurrent = ri === rounds.length - 1;
              const prev = ri > 0 ? rounds[ri - 1].row : null;
              return (
                <tr key={r.label} style={{ background: isCurrent ? 'rgba(37,99,235,0.07)' : undefined }}>
                  <td style={rowHeadS}>{r.label}</td>
                  <td style={{ ...tdS, color: 'var(--text-muted)', fontSize: '0.75rem' }}>{fmtRoundTime(r.timestamp)}</td>
                  {fields.map((f) => {
                    const v = cell(f, r.row);
                    const isChanged = ri > 0 && v !== cell(f, prev);
                    return (
                      <td
                        key={f.key}
                        style={{
                          ...tdS,
                          color: isChanged ? '#dc3545' : 'var(--text-primary)',
                          fontWeight: isChanged || isCurrent ? 700 : 400,
                          background: isChanged ? 'rgba(220,53,69,0.06)' : undefined,
                        }}
                      >
                        {v || '-'}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

// 지도 편차/C가문 판정에 쓰는 저장값(백엔드 저장 문자열과 동일)
const MAP_NO_CHANGE = '변경 없음';
const PRODC_YES = 'Yes';

// 업로드 이미지 경로 prefix (백엔드는 'mshot_images/xxx.png' 상대경로만 저장한다)
const MEDIA_URL_PREFIX = '/media/';
// 이력 모달 안 썸네일 크기 — 변경 전·후를 한 화면에서 대조하기 위해 본체(300x200)보다 작게 둔다
const DIFF_THUMB_MAX_WIDTH = 220;
const DIFF_THUMB_MAX_HEIGHT = 150;
// claude 수정 (2026-12-18): 서식 있는 값 칩(특이사항 등)의 최대 높이(px) — MAP 삭제 이유 보기 칸과 같은 값
const RICH_CHIP_MAX_HEIGHT = 840;

// ===== Field-group(블록) 이력 =====
/**
 * 블록 한 회차분의 표시 항목. 회차별 표와 변경 전/후 표가 **같은 빌더**를 쓰므로
 * 항목 순서·개수는 어느 회차에서나 동일해야 한다(열 정렬이 그 전제 위에 선다).
 */
/** 표로 입력한 항목(Final GDS·TBV/TLV)은 이력에서도 표 그대로 보여준다. */
interface DiffTable { headers: string[]; rows: string[][]; }

interface DiffItem { label: string; value: string; kind?: 'text' | 'image' | 'table'; table?: DiffTable | null; }
type GroupBuilder = (d: any, t: TFunction) => DiffItem[];

/** kind='image' 는 썸네일, kind='table' 은 미니 표로 그린다. 미지정이면 텍스트다. */
interface DiffRow {
  label: string;
  before: string; after: string;
  kind?: 'text' | 'image' | 'table';
  beforeTable?: DiffTable | null; afterTable?: DiffTable | null;
}

/** 이미지·표 항목은 어느 회차에도 값이 없으면 행 자체를 감춘다(빈 줄만 늘어나는 것을 막는다). */
const keepItemRow = (kind: DiffItem['kind'], values: string[]): boolean =>
  (kind !== 'image' && kind !== 'table') || values.some((v) => !!v);

/** 블록 빌더로 '변경 전/후' 2열 행을 만든다 — 결재 진행 중 화면용. */
function toDiffRows(prev: any, cur: any, build: GroupBuilder, t: TFunction): DiffRow[] {
  const prevItems = build(prev, t);
  const curItems = build(cur, t);
  return prevItems
    .map((item, i) => ({
      label: item.label,
      before: item.value,
      after: curItems[i]?.value ?? '',
      kind: item.kind,
      beforeTable: item.table,
      afterTable: curItems[i]?.table,
    }))
    .filter((r) => keepItemRow(r.kind, [r.before, r.after]));
}

// 이력용 미니 표 — 원본 입력 표와 같은 열 구성으로, **다른 쪽과 값이 다른 셀만** 강조한다.
const DIFF_TONE = {
  before:  { text: '#dc3545', bg: 'rgba(220,53,69,0.12)' },
  after:   { text: '#155724', bg: 'rgba(21,87,36,0.12)' },
  neutral: { text: '#dc3545', bg: 'rgba(220,53,69,0.12)' },
} as const;

function DiffMiniTable({ table, other, tone }: {
  table: DiffTable;
  /** 비교 대상(변경 전↔후, 또는 직전 회차). 없으면 강조하지 않는다. */
  other?: DiffTable | null;
  tone: keyof typeof DIFF_TONE;
}) {
  const { text, bg } = DIFF_TONE[tone];
  const thS: React.CSSProperties = {
    border: '1px solid var(--border-light)', padding: '3px 8px',
    fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)',
    background: 'var(--bg-secondary)', whiteSpace: 'nowrap',
  };
  const tdS: React.CSSProperties = {
    border: '1px solid var(--border-light)', padding: '3px 8px',
    fontSize: '0.78rem', textAlign: 'center', whiteSpace: 'nowrap',
  };
  return (
    <table style={{ borderCollapse: 'collapse', width: 'fit-content' }}>
      <thead>
        <tr>{table.headers.map((h, i) => <th key={i} style={thS}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {table.rows.map((row, ri) => {
          const otherRow = other?.rows[ri];
          // 상대 쪽에 아예 없는 행(추가/삭제된 행)은 행 전체가 변경이다.
          const rowMissing = !!other && !otherRow;
          return (
            <tr key={ri}>
              {row.map((cell, ci) => {
                const isChanged = !!other && (rowMissing || cell !== (otherRow?.[ci] ?? ''));
                return (
                  <td key={ci} style={{ ...tdS, ...(isChanged ? { color: text, background: bg, fontWeight: 700 } : {}) }}>
                    {cell || '—'}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function FieldGroupHistoryModal({ title, rows, onClose }: {
  title: string;
  rows: DiffRow[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const thS: React.CSSProperties = {
    textAlign: 'left', padding: '5px 10px', fontSize: '0.78rem',
    fontWeight: 700, color: 'var(--text-muted)',
    borderBottom: '1px solid var(--border)', background: 'var(--bg-secondary)',
  };
  const tdS: React.CSSProperties = { padding: '5px 10px', fontSize: '0.82rem', verticalAlign: 'top' };
  const thumbStyle = (borderColor: string): React.CSSProperties => ({
    maxWidth: DIFF_THUMB_MAX_WIDTH, maxHeight: DIFF_THUMB_MAX_HEIGHT,
    borderRadius: 4, border: `1px solid ${borderColor}`, display: 'block',
  });
  /** 셀 내용 생성 — 이미지는 썸네일, 표 항목은 미니 표(바뀐 셀 강조), 그 외는 텍스트다. */
  const renderCell = (row: DiffRow, side: 'before' | 'after'): React.ReactNode => {
    const value = side === 'before' ? row.before : row.after;
    if (row.kind === 'image' && value) {
      const borderColor = side === 'before' ? '#dc3545' : '#155724';
      return <img src={`${MEDIA_URL_PREFIX}${value}`} alt={`${row.label} ${side === 'before' ? t('request.before_label') : t('request.after_label')}`} style={thumbStyle(borderColor)} />;
    }
    if (row.kind === 'table') {
      const table = side === 'before' ? row.beforeTable : row.afterTable;
      const other = side === 'before' ? row.afterTable : row.beforeTable;
      if (table && table.rows.length > 0) {
        return <DiffMiniTable table={table} other={other} tone={side} />;
      }
      return '-';
    }
    return value || '-';
  };
  return (
    <Modal isOpen onClose={onClose} title={title}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', minWidth: 420 }}>
          <thead>
            <tr>
              <th style={thS}>{t('request.item_col')}</th>
              <th style={{ ...thS, color: '#dc3545' }}>{t('request.before_label')}</th>
              <th style={{ ...thS, color: '#155724' }}>{t('request.after_label')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const { label, before, after } = row;
              const isChanged = before !== after;
              // 표 항목은 셀 단위로 강조하므로 행 전체 색은 입히지 않는다(강조가 겹쳐 읽기 어려워진다).
              const isTable = row.kind === 'table';
              return (
                <tr key={label} style={{ background: isChanged && !isTable ? 'rgba(220,53,69,0.05)' : undefined }}>
                  <td style={{ ...tdS, fontWeight: 600, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{label}</td>
                  <td style={{ ...tdS, color: isChanged && !isTable ? '#dc3545' : 'var(--text-primary)' }}>{renderCell(row, 'before')}</td>
                  <td style={{ ...tdS, color: isChanged && !isTable ? '#155724' : 'var(--text-primary)', fontWeight: isChanged && !isTable ? 700 : 400 }}>{renderCell(row, 'after')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

// 블록의 회차별 이력 모달 — 행=항목, 열=회차. 이력 조회 화면에서만 쓴다.
function FieldGroupRoundHistoryModal({ title, rounds, build, onClose }: {
  title: string;
  rounds: RoundSnapshot[];
  build: GroupBuilder;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const columns = rounds.map((r) => ({ round: r, items: build(r.detail, t) }));
  const template = columns.length > 0 ? columns[0].items : [];
  const thS: React.CSSProperties = {
    textAlign: 'left', padding: '5px 10px', fontSize: '0.78rem',
    fontWeight: 700, color: 'var(--text-muted)',
    borderBottom: '1px solid var(--border)', background: 'var(--bg-secondary)',
    whiteSpace: 'nowrap',
  };
  const tdS: React.CSSProperties = { padding: '5px 10px', fontSize: '0.82rem', verticalAlign: 'top' };
  const thumbStyle: React.CSSProperties = {
    maxWidth: DIFF_THUMB_MAX_WIDTH, maxHeight: DIFF_THUMB_MAX_HEIGHT,
    borderRadius: 4, border: '1px solid var(--border)', display: 'block',
  };
  return (
    <Modal isOpen onClose={onClose} title={title}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', minWidth: 420 }}>
          <thead>
            <tr>
              <th style={thS}>{t('request.item_col')}</th>
              {columns.map(({ round }, ci) => (
                <th key={round.label} style={{ ...thS, color: ci === columns.length - 1 ? 'var(--accent)' : 'var(--text-muted)' }}>
                  <div>{round.label}</div>
                  <div style={{ fontWeight: 400, fontSize: '0.7rem' }}>{fmtRoundTime(round.timestamp)}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {template.map((item, ri) => {
              const values = columns.map((c) => c.items[ri]?.value ?? '');
              if (!keepItemRow(item.kind, values)) return null;
              const isTable = item.kind === 'table';
              return (
                <tr key={item.label}>
                  <td style={{ ...tdS, fontWeight: 600, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{item.label}</td>
                  {values.map((v, ci) => {
                    // 표 항목은 직전 회차와 견줘 셀 단위로 강조하므로 칸 전체 색은 입히지 않는다.
                    const isChanged = !isTable && ci > 0 && v !== values[ci - 1];
                    const isCurrent = ci === values.length - 1;
                    const table = columns[ci].items[ri]?.table;
                    const prevTable = ci > 0 ? columns[ci - 1].items[ri]?.table : null;
                    return (
                      <td
                        key={columns[ci].round.label}
                        style={{
                          ...tdS,
                          color: isChanged ? '#dc3545' : 'var(--text-primary)',
                          fontWeight: isChanged || (isCurrent && !isTable) ? 700 : 400,
                          background: isChanged ? 'rgba(220,53,69,0.06)' : undefined,
                        }}
                      >
                        {isTable
                          ? (table && table.rows.length > 0
                              ? <DiffMiniTable table={table} other={ci > 0 ? prevTable : null} tone="neutral" />
                              : '-')
                          : item.kind === 'image' && v
                            ? <img src={`${MEDIA_URL_PREFIX}${v}`} alt={`${item.label} ${columns[ci].round.label}`} style={thumbStyle} />
                            : (v || '-')}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

// ===== 블록/정보탭 변경 전·후 값 포맷 헬퍼 (any: snapshot detail 은 파일 전역 규약대로 any 처리) =====
const fmtDiffVal = (v: any): string => {
  if (v == null) return '';
  if (Array.isArray(v)) return v.join(', ');
  return String(v);
};

/** mshot_change_cc('exists'/'not_exists'/'') 표시 텍스트. 상신 시점에 선택된 값을 그대로 보여줄 뿐,
 * 실시간 재조회는 하지 않는다(2026-09 CC 자동 드리프트 감지 기능 폐지). */
const fmtCcStatus = (v: any, t: TFunction): string => {
  if (v === 'exists') return t('request.cc_apply');
  if (v === 'not_exists') return t('request.cc_not_apply');
  return '';
};

const fmtPlate = (d: any, prefix: string): string => {
  const line = d?.[`${prefix}_line`] || '-';
  const process = d?.[`${prefix}_process`] || '-';
  const product = d?.[`${prefix}_product`] || '-';
  return `${line} / ${process} / ${product}`;
};

const fmtFinalEntries = (entries: any): string => {
  if (!Array.isArray(entries) || entries.length === 0) return '';
  return entries.join(' | ');
};

// claude 수정 (2026-12-01): 비고 TARGET 도 이력 문자열에 포함한다(TARGET 만 바뀌어도 변경으로 보이게)
const fmtTbvtlvEntries = (v: any): string => {
  if (!Array.isArray(v) || v.length === 0) return '';
  return v.map((e: any) => {
    const sds = (e?.sds ?? []).join(', ');
    const target = e?.target ? ` TARGET:${e.target}` : '';
    const body = e?.noteRows?.length
      ? e.noteRows.map((r: any) => `(${r.x || '-'},${r.y || '-'}:${r.used || '-'})`).join(' ')
      : (e?.note || '');
    return `[${sds}]${target} ${body}`.trim();
  }).join(' / ');
};

// ===== 표로 입력한 항목의 이력용 표 데이터 (원본 입력 표와 같은 열 구성) =====

/** Final — 등록된 GDS version 값을 한 열로 쓴다. */
const buildFinalTable = (entries: any): DiffTable | null => {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  return {
    headers: ['GDS'],
    rows: entries.map((gds: any) => [String(gds ?? '')]),
  };
};

/**
 * TBV/TLV — 원본 표(No / X / Y / 사용여부)에 어느 SD 묶음인지를 앞 열로 붙인다.
 * 구버전(자유 입력 note) 저장분은 좌표 행이 없으므로 SD 칸에 note 를 함께 적어 값을 잃지 않는다.
 */
const buildTbvtlvTable = (entries: any, t: TFunction): DiffTable | null => {
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const rows: string[][] = [];
  for (const e of entries) {
    const sds = (e?.sds ?? []).join(', ');
    if (e?.noteRows?.length) {
      e.noteRows.forEach((r: any, i: number) => {
        // claude 수정 (2026-12-01): TARGET 열 추가 — 미니 표는 칸 합치기가 없어 SD 묶음 첫 행에만 적는다. No 헤더는 i18n 키(ILS)
        rows.push([sds, String(i + 1), String(r?.x ?? ''), String(r?.y ?? ''), i === 0 ? String(e?.target ?? '') : '', String(r?.used ?? '')]);
      });
    } else {
      rows.push([e?.note ? `${sds} (${e.note})` : sds, '-', '-', '-', '-', '-']);
    }
  }
  return rows.length > 0 ? { headers: [t('request.tbvtlv_sd_select'), t('request.tbvtlv_no'), 'X', 'Y', t('request.tbvtlv_target'), t('request.tbvtlv_used')], rows } : null;
};

/** 탭 목록에서 '기타' 탭을 찾는 식별자(전체 export 캡처용). */
const ETC_PAGE_KEY = 'etc';
// claude 수정 (2026-12-07): P팀용 '공정' 탭 신설 — 전체 export 가 공정 탭도 캡처하도록 탭 위치를 key 로 찾는다
/** 탭 목록에서 '공정' 탭을 찾는 식별자(전체 export 캡처용). */
const PROCESS_PAGE_KEY = 'process';
// claude 수정 (2026-12-22): XXXXXX 탭 — 결재 화면의 ACS check 안내가 이 탭을 열 때 찾는다
const EXTRA_PAGE_KEY = 'extra';
// claude 수정 (2026-11-13): 전체 export 가 결재 경로 탭도 캡처하도록 탭 위치를 key 로 찾는다
/** 탭 목록에서 '결재 경로' 탭을 찾는 식별자(전체 export 캡처용). */
const ROUTE_PAGE_KEY = 'route';

// 대기중 → 검토중 전환이 사용자 동작(검토중 클릭·담당자 지정)으로 일어나는 단계 — 결재 경로 탭의 검토중 시각 판정용.
const REVIEW_START_BY_ACTION_AGENTS: string[] = ['R', 'P', 'J', 'O', 'E'];

/**
 * 블록 빌더 3종 — 한 회차(detail) 하나만 받아 항목 목록을 만든다.
 * 변경 전/후 표(진행 중)와 회차별 표(이력 조회)가 같은 함수를 공유해야 값 비교가 성립한다.
 */
// claude 수정 (2026-11-10): '숫자 확인 필수' 사진 칸 — 한 줄에 2장(카드 폭 반씩), 칸 높이 고정. 사진 크기가 달라도 같은 칸에
//   비율을 유지한 채 맞춘다(object-fit: contain)
const NUM_CHECK_IMG_COLUMNS = 2;
const NUM_CHECK_IMG_H = '320px';

const MSHOT_IMAGE_ITEMS: [string, string][] = [
  ['mshot_image_copy', 'request.mshot_attached_image'],
  ['mshot_image_copy_top', 'request.mshot_attached_image_top'],
  ['mshot_image_copy_bottom', 'request.mshot_attached_image_bottom'],
];

const buildMshotItems: GroupBuilder = (d, t) => [
  { label: t('request.mshot_change_label'), value: fmtDiffVal(d?.mshot_change) },
  ...MSHOT_IMAGE_ITEMS.map(([k, labelKey]) => ({
    label: t(labelKey as never),
    value: fmtDiffVal(d?.[k]),
    kind: 'image' as const,
  })),
];

const buildProdcItems: GroupBuilder = (d, t) => [
  { label: t('request.prodc_info_label'), value: fmtDiffVal(d?.only_prodc) },
  { label: t('request.py_apply'), value: fmtDiffVal(d?.py_apply) },
  { label: t('request.prodc_scope_label'), value: fmtDiffVal(d?.prodc_scope) },
  { label: t('request.plate_top'), value: fmtPlate(d, 'prodc_top') },
  { label: t('request.plate_middle'), value: d?.prodc_middle_use === '미사용' ? '미사용' : fmtPlate(d, 'prodc_middle') },
  { label: t('request.plate_bottom'), value: fmtPlate(d, 'prodc_bottom') },
];

const buildFinalItems: GroupBuilder = (d, t) => [
  { label: t('request.final_yn_label'), value: fmtDiffVal(d?.final_yn) },
  { label: t('request.final_gds'), value: fmtFinalEntries(d?.final_entries), kind: 'table', table: buildFinalTable(d?.final_entries) },
];

// claude 수정 (2026-10-20): 이력 추적이 없던 표 블록(ADI CD 스텝·적용 대상, 병합 결과)과 MAP 삭제 이유의
// 이력용 값 생성기(인자 any → 구체 타입, '없음' 병합 문서는 화면처럼 Layer 열 제외). 화면 표와 같은 열 구성으로 만들어,
// 화면에 보이는 값이 같으면 변경으로 잡지 않는다.
const MERGE_HISTORY_FIELDS: (keyof MergeRowInfo)[] = ['process_id', 'sp', 'sd', 'pp', 'layerid'];
/** '없음'(참조 요청서 없이 직접 입력) 문서 — MergePairsTable 의 manualOnly 와 같이 layer 열이 없다. */
const MERGE_HISTORY_FIELDS_MANUAL: (keyof MergeRowInfo)[] = ['process_id', 'sp', 'sd', 'pp'];
const MERGE_REF_MODE_NONE: MergeRefMode = 'none';

const mergeFieldLabel = (f: keyof MergeRowInfo, t: TFunction): string => t((
  f === 'process_id' ? 'request.process_id' : f === 'layerid' ? 'request.col_layer' : `request.col_${f}`
) as never);

/** 병합 결과(변경전/변경후 확정 짝) — MergePairsTable 과 같은 열(구분 · 변경전 · 변경후 · 판정, '없음' 문서는 layer 제외). */
const buildMergePairsTable = (pairs: MergePair[] | undefined, manualOnly: boolean, t: TFunction): DiffTable | null => {
  if (!Array.isArray(pairs) || pairs.length === 0) return null;
  const fields = manualOnly ? MERGE_HISTORY_FIELDS_MANUAL : MERGE_HISTORY_FIELDS;
  const side = (info: MergeRowInfo | null): string[] => (info
    ? fields.map((f) => String(info[f] ?? ''))
    : [t('request.ba_unregistered'), ...Array(fields.length - 1).fill('')]);
  return {
    headers: [
      t('request.ba_table_division'),
      ...fields.map((f) => t('request.all_history_col_before', { col: mergeFieldLabel(f, t) })),
      ...fields.map((f) => t('request.all_history_col_after', { col: mergeFieldLabel(f, t) })),
      t('request.ba_kind'),
    ],
    rows: pairs.map((pair) => [
      t(pair.table === 'J' ? 'request.jayer' : 'request.oayer'),
      ...side(pair.before),
      ...side(pair.after),
      t(`request.ba_kind_${deriveMergeKind(pair.before, pair.after)}` as never),
    ]),
  };
};

/**
 * ADI CD 변경 스텝(변경전/변경후) — 같은 인덱스끼리 짝이라 한 행에 전/후를 나란히 둔다.
 * 표시 대상 행은 AdiCdStepsTable 과 같은 기준(양쪽 다 비어 있는 행만 제외)이다.
 */
const buildAdiCdStepsTable = (d: Partial<DetailFormState> | undefined, t: TFunction): DiffTable | null => {
  const balanced = balanceAdiCdRows(d?.adi_cd_before ?? [], d?.adi_cd_after ?? []);
  const isUsed = (s: AdiCdStep): boolean => !!s.unregistered || !!s.step_id.trim() || !!s.step_desc.trim();
  const cells = (s: AdiCdStep): string[] => (s.unregistered ? [t('request.adi_cd_unregistered'), ''] : [s.step_id, s.step_desc]);
  const rows = balanced.before
    .map((b, i) => ({ b, a: balanced.after[i] }))
    .filter(({ b, a }) => isUsed(b) || isUsed(a))
    .map(({ b, a }) => [...cells(b), ...cells(a)]);
  if (rows.length === 0) return null;
  return {
    headers: [
      t('request.all_history_col_before', { col: ADI_CD_STEP_ID_LABEL }),
      t('request.all_history_col_before', { col: ADI_CD_STEP_DESC_LABEL }),
      t('request.all_history_col_after', { col: ADI_CD_STEP_ID_LABEL }),
      t('request.all_history_col_after', { col: ADI_CD_STEP_DESC_LABEL }),
    ],
    rows,
  };
};

/**
 * ADI CD 동일 변경 적용 대상 — AdiCdTargetsCell 과 같은 (조리법, 제품 이름) 목록.
 * 카드는 추가 대상이 있을 때만 보이므로 추가 대상이 없으면 표도 없다(첫 대상=문서 자신의 값은 기본 정보에서 따로 추적).
 */
const buildAdiCdTargetsTable = (d: Partial<DetailFormState> | undefined, t: TFunction): DiffTable | null => {
  if (!d || !Array.isArray(d.adi_cd_extra_targets) || d.adi_cd_extra_targets.length === 0) return null;
  const targets = buildAdiCdTargets(d);
  if (targets.length === 0) return null;
  return {
    headers: [t('request.process_id'), t('request.partid_selection')],
    rows: targets.map((target) => [target.process_id, target.partid_selection]),
  };
};

/** MAP 삭제 이유는 서식 있는 글(HTML)이라 이력에서는 서식을 뺀 글자로 비교·표시한다. */
const htmlToText = (html: string | undefined): string => {
  if (!html) return '';
  const normalized = String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n');
  return (new DOMParser().parseFromString(normalized, 'text/html').body.textContent ?? '').trim();
};

/** 표 데이터 비교용 서명 — 표가 없으면(null) 빈 문자열이다. */
const tableSig = (table: DiffTable | null): string => (table ? JSON.stringify(table) : '');

/** '모든 이력 확인'의 Map Option 값 — R 탭 Map Option 블록(mapOptionDefs)과 같은 목록. 켜진 옵션 이름을 나열한다. */
const MAP_OPTION_HISTORY_KEYS: [keyof DetailFormState, string][] = [
  ['photo_backside', 'request.map_opt_photo_backside'], ['eds_backside', 'request.map_opt_eds_backside'],
  ['tsv', 'request.map_opt_tsv'], ['rf', 'request.map_opt_rf'], ['fullchip', 'request.map_opt_fullchip'],
  ['split', 'request.map_opt_split'], ['st', 'request.map_opt_st'], ['ecc', 'request.map_opt_ecc'],
  ['labelsideshot', 'request.map_opt_labelsideshot'], ['hpkglabelheight', 'request.map_opt_hpkglabelheight'],
];
const MAP_OPTION_ACTIVE = '적용';

// ===== Table Components =====

/**
 * 표 3종이 공유하는 이력 props.
 * `rounds` 는 이력 조회에서만 넘어오며, 넘어오면 행 이력이 회차별 표로 열린다.
 */
interface TableHistoryProps<T extends { id: string }> {
  changedRowIds?: Set<string>;
  prevRowMap?: Map<string, T>;
  historyMode?: boolean;
  rounds?: RoundSnapshot[];
}

/**
 * 행 이력 버튼을 띄울 수 있는 상태인지 — 이전 회차가 있으면 띄운다.
 * 짝이 없는 행(이번에 새로 생긴 행)도 "변경 전 = (없음)" 으로 보여주므로,
 * 강조만 되고 눌러볼 수 없는 행이 남지 않는다.
 */
function canOpenRowHistory<T extends { id: string }>(
  _rowId: string, { rounds }: TableHistoryProps<T>,
): boolean {
  return (rounds?.length ?? 0) > 1;
}

function JayerTable({
  rows,
  changedRowIds = new Set<string>(),
  prevRowMap,
  historyMode = false,
  rounds = [],
  colorFilterSets,
  activeColorFilterIds,
}: {
  rows: JayerRow[];
  colorFilterSets?: ColorFilterSet[];
  activeColorFilterIds?: Set<string>;
} & TableHistoryProps<JayerRow>) {
  const { t } = useTranslation();
  const [diffId, setDiffId] = useState<string | null>(null);
  if (!rows || rows.length === 0) return <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{t('common.no_data')}</div>;
  const diffCur = diffId ? rows.find((r) => r.id === diffId) : null;
  const diffPrev = diffId ? prevRowMap?.get(diffId) : null;
  // claude 수정 (2026-10-21): 회차별 모달도 강조와 같은 내용 매칭 키로 짝짓는다.
  const diffRounds = diffId && historyMode ? buildRowTimeline(rows, rounds, (r) => r.jayerRows, diffId, LAYER_ROW_MATCH_KEYS) : null;
  const fields = toDiffFields(JAYER_DIFF_FIELDS, t);
  // 이전 회차가 있으면 버튼 열을 연다(짝 없는 신규 행도 '(없음)' 으로 열어 보여주므로).
  const hasPrev = rounds.length > 1;
  return (
    <>
      {diffRounds
        ? <RowRoundHistoryModal title={t('request.jayer_row_history')} fields={fields} rounds={diffRounds} onClose={() => setDiffId(null)} />
        : diffCur && (
          <RowDiffModal title={t('request.jayer_row_history')} fields={fields} curRow={diffCur as any} prevRow={(diffPrev ?? null) as any} onClose={() => setDiffId(null)} />
        )}
      <div style={{ overflowX: 'auto' }}>
        <table className="table table-compact" style={{ marginBottom: 8 }}>
          <thead>
            <tr>
              {hasPrev && <th style={{ width: 64 }}></th>}
              <th>{t('request.col_updated_date')}</th><th>{t('request.process_id')}</th><th>{t('request.col_sp')}</th><th>{t('request.col_sd')}</th><th>{t('request.col_layer')}</th><th>{t('request.col_pp')}</th><th>{t('request.col_st_j')}</th><th>{t('request.col_new_or_copy')}</th><th>{t('request.col_product_name')}</th><th>{t('request.col_step')}</th><th>{t('request.col_item_id')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isChanged = changedRowIds.has(r.id);
              return (
                <tr key={r.id} style={isChanged ? changedRowStyle : undefined}>
                  {hasPrev && (
                    <td style={{ textAlign: 'center' }}>
                      {isChanged && canOpenRowHistory(r.id, { prevRowMap, historyMode, rounds }) && (
                        <button data-tour="jayer-hist-btn" style={histBtnStyle} onClick={() => setDiffId(r.id)}>{t('request.history_check_btn')}</button>
                      )}
                    </td>
                  )}
                  {(() => {
                    const reg = r.new_or_copy === '기등록' || isRowInactive(r.st);
                    const rb = reg ? '#e5e7eb' : undefined;
                    const activeColors = activeColorFilterIds ?? EMPTY_COLOR_FILTER_IDS;
                    const spColor = colorFilterSets ? matchLayerColor(colorFilterSets, activeColors, 'sp', r.sp) : undefined;
                    const sdColor = colorFilterSets ? matchLayerColor(colorFilterSets, activeColors, 'sd', r.sd) : undefined;
                    const ppColor = isValidationKeywordRow(r.pp) ? VALIDATION_CELL_COLOR : (colorFilterSets ? matchLayerColor(colorFilterSets, activeColors, 'pp', r.pp) : undefined);
                    return (<><td style={{ backgroundColor: rb }}>{r.updated || '-'}</td><td style={{ backgroundColor: rb }}>{r.process_id}</td><td style={{ backgroundColor: reg ? rb : spColor }}>{r.sp}</td><td style={{ backgroundColor: reg ? rb : sdColor }}>{r.sd}</td><td style={{ backgroundColor: rb }}>{r.layerid}</td><td style={{ backgroundColor: reg ? rb : ppColor }}>{r.pp}</td><td style={{ backgroundColor: reg ? rb : ST_CELL_COLOR[r.st] }}>{r.st}</td><td style={{ backgroundColor: reg ? rb : r.new_or_copy === '차용' ? '#eff6ff' : undefined }}>{r.new_or_copy}</td><td style={{ backgroundColor: rb }}>{r.product_name}</td><td style={{ backgroundColor: rb }}>{r.step}</td><td style={{ backgroundColor: rb }}>{r.item_id}</td></>);
                  })()}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function OayerTable({
  rows,
  changedRowIds = new Set<string>(),
  prevRowMap,
  historyMode = false,
  rounds = [],
  colorFilterSets,
  activeColorFilterIds,
}: {
  rows: OayerRow[];
  colorFilterSets?: ColorFilterSet[];
  activeColorFilterIds?: Set<string>;
} & TableHistoryProps<OayerRow>) {
  const { t } = useTranslation();
  const [diffId, setDiffId] = useState<string | null>(null);
  if (!rows || rows.length === 0) return <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{t('common.no_data')}</div>;
  const diffCur = diffId ? rows.find((r) => r.id === diffId) : null;
  const diffPrev = diffId ? prevRowMap?.get(diffId) : null;
  // claude 수정 (2026-10-21): 회차별 모달도 강조와 같은 내용 매칭 키로 짝짓는다.
  const diffRounds = diffId && historyMode ? buildRowTimeline(rows, rounds, (r) => r.oayerRows, diffId, LAYER_ROW_MATCH_KEYS) : null;
  const fields = toDiffFields(OAYER_DIFF_FIELDS, t);
  // 이전 회차가 있으면 버튼 열을 연다(짝 없는 신규 행도 '(없음)' 으로 열어 보여주므로).
  const hasPrev = rounds.length > 1;
  return (
    <>
      {diffRounds
        ? <RowRoundHistoryModal title={t('request.oayer_row_history')} fields={fields} rounds={diffRounds} onClose={() => setDiffId(null)} />
        : diffCur && (
          <RowDiffModal title={t('request.oayer_row_history')} fields={fields} curRow={diffCur as any} prevRow={(diffPrev ?? null) as any} onClose={() => setDiffId(null)} />
        )}
      <div style={{ overflowX: 'auto' }}>
        <table className="table table-compact" style={{ marginBottom: 8 }}>
          <thead>
            <tr>
              {hasPrev && <th style={{ width: 64 }}></th>}
              <th>{t('request.col_updated_date')}</th><th>{t('request.process_id')}</th><th>{t('request.col_sp')}</th><th>{t('request.col_sd')}</th><th>{t('request.col_layer')}</th><th>{t('request.col_pp')}</th><th>{t('request.col_st_o')}</th><th>{t('request.col_new_or_copy')}</th><th>{t('request.col_product_name')}</th><th>{t('request.col_step')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isChanged = changedRowIds.has(r.id);
              return (
                <tr key={r.id} style={isChanged ? changedRowStyle : undefined}>
                  {hasPrev && (
                    <td style={{ textAlign: 'center' }}>
                      {isChanged && canOpenRowHistory(r.id, { prevRowMap, historyMode, rounds }) && (
                        <button style={histBtnStyle} onClick={() => setDiffId(r.id)}>{t('request.history_check_btn')}</button>
                      )}
                    </td>
                  )}
                  {(() => {
                    const reg = r.new_or_copy === '기등록' || isRowInactive(r.st);
                    const rb = reg ? '#e5e7eb' : undefined;
                    const activeColors = activeColorFilterIds ?? EMPTY_COLOR_FILTER_IDS;
                    const spColor = colorFilterSets ? matchLayerColor(colorFilterSets, activeColors, 'sp', r.sp) : undefined;
                    const sdColor = colorFilterSets ? matchLayerColor(colorFilterSets, activeColors, 'sd', r.sd) : undefined;
                    const ppColor = isValidationKeywordRow(r.pp) ? VALIDATION_CELL_COLOR : (colorFilterSets ? matchLayerColor(colorFilterSets, activeColors, 'pp', r.pp) : undefined);
                    return (<><td style={{ backgroundColor: rb }}>{r.updated || '-'}</td><td style={{ backgroundColor: rb }}>{r.process_id}</td><td style={{ backgroundColor: reg ? rb : spColor }}>{r.sp}</td><td style={{ backgroundColor: reg ? rb : sdColor }}>{r.sd}</td><td style={{ backgroundColor: rb }}>{r.layerid}</td><td style={{ backgroundColor: reg ? rb : ppColor }}>{r.pp}</td><td style={{ backgroundColor: reg ? rb : ST_CELL_COLOR[r.st] }}>{r.st}</td><td style={{ backgroundColor: reg ? rb : r.new_or_copy === '차용' ? '#eff6ff' : undefined }}>{r.new_or_copy}</td><td style={{ backgroundColor: rb }}>{r.product_name}</td><td style={{ backgroundColor: rb }}>{r.step}</td></>);
                  })()}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** XXXXXX 표의 기본 칸 수 — Layer·Update 날짜·조리법·SP·SD·PP */
const EXTRA_BASE_COL_COUNT = 6;

// claude 수정 (2026-12-23): XXXXXX 표 틀 — Layer 가 맨 앞 칸이고, 같은 Layer 행은 Layer 칸을 합쳐 옅은 파란 상자로 묶는다
/**
 * XXXXXX 조회 표와 ACS check 선택 표가 함께 쓰는 틀. blocks 는 `extraLayerBlocks` 가 정한 표시 순서(행 순번 묶음)이고,
 * heads/renderCells 는 Layer 칸과 날짜 칸 사이에 끼울 칸(이력 확인·ACS check)이다.
 */
function ExtraLayerGrid({
  rows, blocks, colCount, heads, renderCells, rowProps,
}: {
  rows: ExtraLayerRow[];
  blocks: number[][];
  colCount: number;
  heads: React.ReactNode;
  renderCells: (index: number, block: number[]) => React.ReactNode;
  rowProps: (index: number, block: number[]) => { className?: string; style?: React.CSSProperties; onClick?: () => void };
}) {
  const { t } = useTranslation();
  const isBox = (block: number[] | undefined): boolean => !!block && block.length > 1;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="table table-compact extra-layer-table" style={{ marginBottom: 8 }}>
        <thead>
          <tr>
            <th style={{ width: 80 }}>{t('request.col_layer')}</th>
            {heads}
            <th>{t('request.col_updated_date')}</th><th>{t('request.process_id')}</th><th>{t('request.col_sp')}</th><th>{t('request.col_sd')}</th><th>{t('request.col_pp')}</th>
          </tr>
        </thead>
        <tbody>
          {blocks.map((block, b) => {
            const box = isBox(block);
            return (
              <React.Fragment key={rows[block[0]].id}>
                {(box || isBox(blocks[b - 1])) && <tr className="extra-gap" aria-hidden="true"><td colSpan={colCount} /></tr>}
                {block.map((index, pos) => {
                  const r = rows[index];
                  const { className, style, onClick } = rowProps(index, block);
                  const boxClass = box
                    ? `extra-box${pos === 0 ? ' extra-box-first' : ''}${pos === block.length - 1 ? ' extra-box-last' : ''}`
                    : isBox(blocks[b + 1]) ? 'extra-before-box' : '';
                  return (
                    <tr key={r.id} className={[boxClass, className].filter(Boolean).join(' ') || undefined} style={style} onClick={onClick}>
                      {pos === 0 && (
                        // 합친 칸은 첫 행에 속하므로, 눌러도 첫 행이 선택되지 않게 막는다
                        <td className="extra-layer-cell" rowSpan={block.length} onClick={box ? (e) => e.stopPropagation() : undefined}>{r.layerid}</td>
                      )}
                      {renderCells(index, block)}
                      <td>{r.updated || '-'}</td><td>{r.process_id}</td><td>{r.sp}</td><td>{r.sd}</td><td>{r.pp}</td>
                    </tr>
                  );
                })}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// claude 수정 (2026-10-28): 상세 모달 XXXXXX 표 — 상신 시점 스냅샷(조회 전용). J/O-layer 표와 같은 변경 강조·'이력 확인'
// 을 쓰되, 사용자 입력 컬럼(ST·신규/차용 등)·필터·색상 적용은 없다.
// claude 수정 (2026-12-23): acsGroups 를 주면 Layer 옆에 ACS check 칸 — 고른 행은 'ACS' 배지로 묶음 맨 위에, 고르지 않은 중복 행은 아래에 흐리게, 아직 안 골랐으면 묶음마다 '선택 필요' 하나
function ExtraLayerTable({
  rows,
  changedRowIds = new Set<string>(),
  prevRowMap,
  historyMode = false,
  rounds = [],
  acsGroups,
  acsSelections = {},
}: { rows: ExtraLayerRow[]; acsGroups?: AcsLayerGroup[]; acsSelections?: AcsSelections } & TableHistoryProps<ExtraLayerRow>) {
  const { t } = useTranslation();
  const [diffId, setDiffId] = useState<string | null>(null);
  if (!rows || rows.length === 0) return <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{t('common.no_data')}</div>;
  const diffCur = diffId ? rows.find((r) => r.id === diffId) : null;
  const diffPrev = diffId ? prevRowMap?.get(diffId) : null;
  const diffRounds = diffId && historyMode ? buildRowTimeline(rows, rounds, (r) => r.extraRows, diffId, LAYER_ROW_MATCH_KEYS) : null;
  const fields = toDiffFields(EXTRA_DIFF_FIELDS, t);
  const hasPrev = rounds.length > 1;
  const acsGroupByRow = new Map((acsGroups ?? []).flatMap((g) => g.indexes.map((i): [number, AcsLayerGroup] => [i, g])));
  return (
    <>
      {diffRounds
        ? <RowRoundHistoryModal title={t('request.extra_row_history')} fields={fields} rounds={diffRounds} onClose={() => setDiffId(null)} />
        : diffCur && (
          <RowDiffModal title={t('request.extra_row_history')} fields={fields} curRow={diffCur} prevRow={diffPrev ?? null} onClose={() => setDiffId(null)} />
        )}
      <ExtraLayerGrid
        rows={rows}
        blocks={extraLayerBlocks(rows, acsSelections)}
        colCount={EXTRA_BASE_COL_COUNT + (hasPrev ? 1 : 0) + (acsGroups ? 1 : 0)}
        heads={(
          <>
            {hasPrev && <th style={{ width: 64 }}></th>}
            {acsGroups && <th style={{ width: 90 }}>{t('request.acs_check')}</th>}
          </>
        )}
        rowProps={(i, block) => {
          const acsPicked = acsSelections[acsGroupByRow.get(i)?.layerid ?? ''];
          const isChanged = changedRowIds.has(rows[i].id);
          const boxed = block.length > 1;
          return {
            className: [acsPicked !== undefined && acsPicked !== i && 'acs-row-off', isChanged && boxed && 'extra-changed'].filter(Boolean).join(' '),
            style: isChanged && !boxed ? changedRowStyle : undefined,
          };
        }}
        renderCells={(i, block) => {
          const r = rows[i];
          const acsGroup = acsGroupByRow.get(i);
          const acsPicked = acsGroup ? acsSelections[acsGroup.layerid] : undefined;
          return (
            <>
              {hasPrev && (
                <td className="extra-hist-cell" style={{ textAlign: 'center' }}>
                  {changedRowIds.has(r.id) && canOpenRowHistory(r.id, { prevRowMap, historyMode, rounds }) && (
                    <button style={histBtnStyle} onClick={() => setDiffId(r.id)}>{t('request.history_check_btn')}</button>
                  )}
                </td>
              )}
              {acsGroups && acsGroup && acsPicked === undefined
                ? i === block[0] && (
                  <td rowSpan={block.length}><span className="badge badge-rejected acs-badge">{t('request.acs_need')}</span></td>
                )
                : acsGroups && (
                  <td>{acsPicked === i && <span className="badge badge-approved acs-badge">{t('request.acs_badge')}</span>}</td>
                )}
            </>
          );
        }}
      />
    </>
  );
}

// claude 수정 (2026-12-22): ACS check 선택 모드 — 중복 Layer 묶음마다 한 행을 고른다. 고르던 값(draft)은 호출부가 들고 있어 탭을 옮겨도 남는다.
/**
 * 'ACS check' 를 눌렀을 때 XXXXXX 표 자리에 뜨는 선택 표. 조회 표와 같은 상자 모양이고, 기본은 중복 묶음만 보이며
 * '중복만 보기'를 끄면 전체 표에서 앞뒤 행과 함께 고른다. 묶음을 전부 골라야 저장할 수 있다.
 * 고르는 동안에는 행이 튀지 않게 순서를 바꾸지 않는다 — 고른 행은 저장한 뒤 조회 표에서 맨 위로 올라간다.
 */
function AcsCheckTable({ rows, groups, acsCheck }: { rows: ExtraLayerRow[]; groups: AcsLayerGroup[]; acsCheck: AcsCheckControl }) {
  const { t } = useTranslation();
  const [onlyDuplicates, setOnlyDuplicates] = useState(true);
  const draft = acsCheck.draft ?? {};
  const groupByRow = new Map(groups.flatMap((g) => g.indexes.map((i): [number, AcsLayerGroup] => [i, g])));
  const pickedCount = groups.filter((g) => draft[g.layerid] !== undefined).length;

  const blocks = extraLayerBlocks(rows);
  const pick = (index: number): void => {
    const group = groupByRow.get(index);
    if (group && !acsCheck.saving) acsCheck.onPick(group.layerid, index);
  };

  return (
    <>
      <div className="acs-guide">
        <span>{t('request.acs_guide')} <strong>{pickedCount}/{groups.length}</strong></span>
        <div className="acs-guide-actions">
          <label>
            <input type="checkbox" checked={onlyDuplicates} onChange={(e) => setOnlyDuplicates(e.target.checked)} />
            {t('request.acs_only_duplicates')}
          </label>
          <button type="button" className="btn btn-secondary btn-sm" disabled={acsCheck.saving} onClick={acsCheck.onCancel}>{t('common.cancel')}</button>
          <button type="button" className="btn btn-primary btn-sm" disabled={acsCheck.saving || !isAcsSelectionComplete(groups, draft)} onClick={acsCheck.onSave}>{t('common.save')}</button>
        </div>
      </div>
      <ExtraLayerGrid
        rows={rows}
        blocks={onlyDuplicates ? blocks.filter((b) => b.length > 1) : blocks}
        colCount={EXTRA_BASE_COL_COUNT + 1}
        heads={<th style={{ width: 90 }}>{t('request.acs_check')}</th>}
        rowProps={(i) => {
          const group = groupByRow.get(i);
          if (!group) return {};
          const picked = draft[group.layerid];
          return { className: `acs-row-pick${picked !== undefined && picked !== i ? ' acs-row-off' : ''}`, onClick: () => pick(i) };
        }}
        renderCells={(i) => {
          const group = groupByRow.get(i);
          const picked = !!group && draft[group.layerid] === i;
          return (
            <td style={{ whiteSpace: 'nowrap' }}>
              {group && (
                <input
                  type="radio"
                  name={`acs-${group.layerid}`}
                  checked={picked}
                  disabled={acsCheck.saving}
                  onChange={() => pick(i)}
                  onClick={(e) => e.stopPropagation()}
                  aria-label={t('request.acs_pick_aria', { layer: group.layerid, sp: rows[i].sp })}
                  style={{ verticalAlign: 'middle', cursor: 'pointer' }}
                />
              )}
              {picked && <span className="badge badge-approved acs-badge" style={{ marginLeft: 6 }}>{t('request.acs_badge')}</span>}
            </td>
          );
        }}
      />
    </>
  );
}

// claude 수정 (2026-11-27): 공유 필터가 자동 적용으로 바뀌어 버튼이 없어지면서 무엇이 적용 중인지 안 보이던 것을 표시
/**
 * 공유 필터 툴바의 저장된 필터 이름 칩 — 누를 수 없는 표시 전용. 마우스를 올리면 칸별 키워드를 툴팁으로 보여 준다.
 * 필터가 없으면 '저장된 필터가 없습니다.' 문구.
 */
function SharedFilterChips({ sets }: { sets: LayerFilterSet[] }) {
  const { t } = useTranslation();
  if (sets.length === 0) {
    return <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t('request.filter_saved_empty')}</span>;
  }
  const fieldLabels: [keyof LayerFilterSet['words'], string][] = [
    ['sp', t('request.filter_sp_label')], ['sd', t('request.filter_sd_label')], ['pp', t('request.filter_pp_label')],
  ];
  return (
    <>
      {sets.map((fs) => (
        <span
          key={fs.id}
          title={fieldLabels.filter(([k]) => fs.words[k].length > 0).map(([k, label]) => `${label}: ${fs.words[k].join(', ')}`).join('\n')}
          style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 10, fontSize: '0.7rem', background: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--text-primary)', cursor: 'default' }}
        >
          {fs.label || t('request.filter_unnamed')}
        </span>
      ))}
    </>
  );
}

/**
 * J/O-layer "색상 적용" 툴바 — 위 공유 필터 툴바와 같은 자리에, 같은 스타일로 한 줄 더 보여준다.
 * 칩(색상 필터)은 여러 개 동시에 켤 수 있는 토글이고, 켜진 칩의 점들이 그 필터 안에 서로
 * 다른 색의 키워드가 몇 가지인지 미리보기로 보여준다. 데이터를 바꾸지 않는 순수 표시
 * 기능이라 API 실패를 다룰 필요가 없어, 공유 필터 툴바보다 훨씬 단순하다.
 */
function ColorFilterToolbar({
  sets, activeIds, onToggle, onOpenManage, onReset,
}: {
  sets: ColorFilterSet[];
  activeIds: Set<string>;
  onToggle?: (id: string) => void;
  onOpenManage?: () => void;
  onReset?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="wizard-table-toolbar" style={{ marginBottom: 8 }}>
      <span className="wizard-table-toolbar-label">{t('request.color_filter_apply_label')}:</span>
      {sets.length === 0
        ? <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>{t('request.color_filter_saved_empty')}</span>
        : sets.map((fs) => {
          const on = activeIds.has(fs.id);
          const colors = Array.from(new Set([...fs.words.sp, ...fs.words.sd, ...fs.words.pp].map((e) => e.color))).slice(0, 4);
          return (
            <button
              key={fs.id}
              type="button"
              className="th-header-btn"
              style={on ? { background: 'var(--accent)', color: '#fff', borderColor: 'var(--accent)' } : undefined}
              onClick={() => onToggle?.(fs.id)}
            >
              {colors.map((c, i) => (
                <span key={i} style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: c, marginRight: 2, border: '1px solid rgba(0,0,0,0.2)', opacity: on ? 1 : 0.5 }} />
              ))}
              {fs.label}
            </button>
          );
        })}
      <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenManage}>
        {t('request.color_filter_manage_btn')}
      </button>
      <button type="button" className="btn btn-secondary btn-sm" onClick={onReset}>
        {t('approval.layer_filter_reset_btn')}
      </button>
    </div>
  );
}

function BbTable({
  rows,
  changedRowIds = new Set<string>(),
  prevRowMap,
  historyMode = false,
  rounds = [],
  tabCount = 0,
  entryIds = [],
}: {
  rows: BbTableRow[];
  tabCount?: number;
  entryIds?: string[];
} & TableHistoryProps<BbTableRow>) {
  // 탭이 2개 이상일 때만 Ref.PART ID 셀에 출처 탭 색을 적용한다.
  const multiTab = tabCount >= 2;
  // 색 인덱스: 안정 id(entryId)의 현재 위치 우선, 레거시 행(entryId 없음)은 entryIdx로 폴백.
  const colorIndexOf = (r: BbTableRow): number =>
    r.entryId != null ? entryIds.indexOf(r.entryId) : (r.entryIdx ?? -1);
  const { t } = useTranslation();
  const [diffId, setDiffId] = useState<string | null>(null);
  if (!rows || rows.length === 0) return <div style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>{t('common.no_data')}</div>;
  const diffCur = diffId ? rows.find((r) => r.id === diffId) : null;
  const diffPrev = diffId ? prevRowMap?.get(diffId) : null;
  const diffRounds = diffId && historyMode ? buildRowTimeline(rows, rounds, (r) => r.bbRows, diffId) : null;
  const fields = toDiffFields(BB_DIFF_FIELDS, t);
  // 이전 회차가 있으면 버튼 열을 연다(짝 없는 신규 행도 '(없음)' 으로 열어 보여주므로).
  const hasPrev = rounds.length > 1;
  return (
    <>
      {diffRounds
        ? <RowRoundHistoryModal title={t('request.bb_row_history_title')} fields={fields} rounds={diffRounds} onClose={() => setDiffId(null)} />
        : diffCur && (
          <RowDiffModal title={t('request.bb_row_history_title')} fields={fields} curRow={diffCur as any} prevRow={(diffPrev ?? null) as any} onClose={() => setDiffId(null)} />
        )}
      <div style={{ overflowX: 'auto' }}>
        <table className="table table-compact" style={{ marginBottom: 8 }}>
          <thead>
            <tr>
              {hasPrev && <th style={{ width: 64 }}></th>}
              <th>{t('request.process_id')}</th><th>{t('request.col_sp')}</th><th>{t('request.col_sd')}</th><th>{t('request.col_bb_process_id')}</th><th>{t('request.col_bb_partid')}</th><th>{t('request.col_bb_layer')}</th><th>{t('request.col_bb_stepseq')}</th><th>{t('request.col_bb_step')}</th><th>{t('request.col_remark')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isChanged = changedRowIds.has(r.id);
              return (
                <tr key={r.id} style={isChanged ? changedRowStyle : undefined}>
                  {hasPrev && (
                    <td style={{ textAlign: 'center' }}>
                      {isChanged && canOpenRowHistory(r.id, { prevRowMap, historyMode, rounds }) && (
                        <button style={histBtnStyle} onClick={() => setDiffId(r.id)}>{t('request.history_check_btn')}</button>
                      )}
                    </td>
                  )}
                  <td>{r.process_id}</td><td>{r.ss}</td><td>{r.sd}</td><td>{r.bb_process_id}</td><td style={multiTab && colorIndexOf(r) >= 0 ? { backgroundColor: bbTabColor(colorIndexOf(r)) } : undefined}>{r.bb_name}</td><td>{r.bb_layer}</td><td>{r.bb_ss}</td><td>{r.bb_step}</td><td>{r.remark}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ===== Diff Helpers =====

function computeDetailDiff(cur: any, prev: any): Set<string> {
  const changed = new Set<string>();
  const keys = new Set([...Object.keys(cur ?? {}), ...Object.keys(prev ?? {})]);
  for (const k of Array.from(keys)) {
    if (JSON.stringify(cur?.[k]) !== JSON.stringify(prev?.[k])) changed.add(k);
  }
  return changed;
}

/**
 * 행 비교용 서명 — **이력 모달에 표시되는 컬럼만** 본다.
 * id·sortOrder 같은 내부 필드는 물론, loaded·entryId 처럼
 * 화면에 없는 값도 비교에서 빠진다(이 값들은 재상신 편집 로드 때 시스템이 재계산하므로,
 * 함께 비교하면 사용자가 아무것도 고치지 않아도 '변경됨'으로 잡혔다).
 */
function rowContentSig(row: any, fields: DiffFieldDef[]): string {
  return JSON.stringify(fields.map((f) => String(row?.[f.key] ?? '')));
}

/** claude 수정 (2026-10-21): 행의 내용 매칭 키 하나 — 이 필드들의 값이 모두 같으면 같은 행으로 본다. */
type RowMatchKey = readonly string[];

/** J-ayer·O-ayer 표 내용 매칭 순서 — process_id+PP 로 먼저, 짝이 없으면 process_id+Layer 로 짝짓는다. */
const LAYER_ROW_MATCH_KEYS: readonly RowMatchKey[] = [['process_id', 'pp'], ['process_id', 'layerid']];

/**
 * 현재 행 ↔ 이전 회차 행 짝짓기. 세 단계를 순서대로 시도한다.
 *
 *  1. **id** — 손대지 않은 행. 겹치는 id 가 하나도 없으면(표가 통째로 재생성된 경우)
 *     `contentKeys` 가 있으면 내용으로(`matchPrevRowsByContent`), 없으면 위치(index)로 폴백한다.
 *  2. **sourceJayerRowId** — bb 행 전용. J-ayer 행을 고치면 그 행에 매핑된 bb 행이
 *     삭제되고(`unmapJayerRows`), 다시 지정하면 **새 id 로 만들어져 배열 끝에 붙는다**
 *     (`handleApplyMappings` → `makeBbRow`). id 로는 짝을 못 찾지만 어느 J-ayer 행에서
 *     왔는지는 남아 있으므로, 그 값으로 "이 J 행에 지정됐던 이전 bb 행"을 찾는다.
 *     한 J 행에 bb 행이 여럿이면 등장 순서대로 짝짓는다.
 *     (`entryId` 는 키로 쓰지 않는다 — 지정이 바뀌면 그 값 자체가 바뀌므로 짝이 깨진다.)
 *  3. 그래도 없으면 **이번 회차에 새로 생긴 행**이다(J-ayer 신규 행에서 온 bb, 수기 추가 행 등).
 */
// claude 수정 (2026-10-21): J/O 표를 다시 조회해 id 가 전부 바뀌었을 때 위치로 짝지으면 중간에 끼어든 행 아래가
// 한 칸씩 밀려 전부 '변경'으로 잡혔다 → contentKeys 를 받으면 위치 대신 내용으로 짝짓는다(뼈찜은 넘기지 않아 위치 유지).
function matchPrevRows<T extends { id: string }>(cur: T[], prev: T[], contentKeys?: readonly RowMatchKey[]): Map<string, T> {
  const matched = new Map<string, T>();
  if (!prev || prev.length === 0) return matched;

  const prevById = new Map(prev.map((r) => [r.id, r]));
  const anyIdMatch = (cur ?? []).some((r) => prevById.has(r.id));

  if (!anyIdMatch && contentKeys) return matchPrevRowsByContent(cur ?? [], prev, contentKeys);
  if (!anyIdMatch) {
    for (let i = 0; i < (cur ?? []).length; i++) {
      if (prev[i]) matched.set(cur[i].id, prev[i]);
    }
    return matched;
  }

  const usedPrevIds = new Set<string>();
  for (const row of cur ?? []) {
    const p = prevById.get(row.id);
    if (p) { matched.set(row.id, p); usedPrevIds.add(p.id); }
  }

  // 남은 이전 행을 출처 J-ayer 행별로 모아 순서대로 소비한다.
  const sourceKey = (r: T): string => String((r as { sourceJayerRowId?: string }).sourceJayerRowId ?? '');
  const leftoverBySource = new Map<string, T[]>();
  for (const p of prev) {
    const key = sourceKey(p);
    if (!key || usedPrevIds.has(p.id)) continue;
    const bucket = leftoverBySource.get(key);
    if (bucket) bucket.push(p);
    else leftoverBySource.set(key, [p]);
  }
  for (const row of cur ?? []) {
    if (matched.has(row.id)) continue;
    const bucket = leftoverBySource.get(sourceKey(row));
    const p = bucket?.shift();
    if (p) matched.set(row.id, p);
  }

  return matched;
}

/**
 * claude 수정 (2026-10-21): 겹치는 id 가 하나도 없을 때(표 재조회) 위치 대신 쓰는 내용 짝짓기.
 * `contentKeys` 를 앞에서부터 차례로 시도하고, 각 단계는 앞 단계에서 짝이 안 된 행끼리만 본다.
 * 값은 앞뒤 공백을 무시하고, 키 값 중 하나라도 비면 그 단계에서는 짝짓지 않는다(빈 PP 끼리 묶이지 않게).
 * 같은 키가 여럿이면 등장 순서대로 하나씩 짝짓는다. 끝까지 짝이 없으면 신규(현재 행) / 삭제(이전 행)다.
 */
function matchPrevRowsByContent<T extends { id: string }>(cur: T[], prev: T[], contentKeys: readonly RowMatchKey[]): Map<string, T> {
  const matched = new Map<string, T>();
  const usedPrev = new Set<T>();
  const keyOf = (r: object, fields: RowMatchKey): string | null => {
    const values = fields.map((f) => String((r as Record<string, unknown>)[f] ?? '').trim());
    return values.some((v) => !v) ? null : JSON.stringify(values);
  };
  for (const fields of contentKeys) {
    const leftoverByKey = new Map<string, T[]>();
    for (const p of prev) {
      const key = usedPrev.has(p) ? null : keyOf(p, fields);
      if (key === null) continue;
      const bucket = leftoverByKey.get(key);
      if (bucket) bucket.push(p);
      else leftoverByKey.set(key, [p]);
    }
    for (const row of cur) {
      if (matched.has(row.id)) continue;
      const key = keyOf(row, fields);
      const p = key === null ? undefined : leftoverByKey.get(key)?.shift();
      if (p) { matched.set(row.id, p); usedPrev.add(p); }
    }
  }
  return matched;
}

function computeTableDiff<T extends { id: string }>(
  cur: T[],
  prev: T[],
  fields: DiffFieldDef[],
  contentKeys?: readonly RowMatchKey[]
): { changedIds: Set<string>; prevRowMap: Map<string, T> } {
  const changedIds = new Set<string>();
  const prevRowMap = matchPrevRows(cur, prev, contentKeys);

  if (!prev || prev.length === 0) {
    return { changedIds, prevRowMap };
  }

  for (const row of cur ?? []) {
    const p = prevRowMap.get(row.id);
    // 짝이 없으면 이번 회차에 새로 생긴 행이다.
    if (!p || rowContentSig(row, fields) !== rowContentSig(p, fields)) changedIds.add(row.id);
  }

  return { changedIds, prevRowMap };
}

/**
 * 이력 조회용 — 전 회차를 훑어 **한 번이라도** 바뀐 필드를 모은다.
 * 인접 회차(1↔2, 2↔3, …, 직전↔현재)의 diff 합집합이므로, 값이 되돌아온 필드도 포함된다.
 */
function computeEverChangedFields(rounds: RoundSnapshot[]): Set<string> {
  const changed = new Set<string>();
  for (let i = 1; i < rounds.length; i++) {
    computeDetailDiff(rounds[i].detail, rounds[i - 1].detail).forEach((k) => changed.add(k));
  }
  return changed;
}

/**
 * 현재 행 기준 회차별 값 타임라인 — 그 회차에 대응 행이 없으면 null 이다.
 * 짝짓기는 `matchPrevRows` 와 같은 규칙(id → sourceJayerRowId → 없음, id 가 하나도 안 겹치면 내용/위치)이라
 * 강조 판정과 모달 내용이 어긋나지 않는다.
 */
// claude 수정 (2026-10-21): J/O 표 내용 매칭 키(contentKeys)를 matchPrevRows 로 넘긴다.
function buildRowTimeline<T extends { id: string }>(
  cur: T[], rounds: RoundSnapshot[], pick: (r: RoundSnapshot) => T[], rowId: string, contentKeys?: readonly RowMatchKey[],
): { label: string; timestamp: string | null; row: T | null }[] {
  return rounds.map((r) => ({
    label: r.label,
    timestamp: r.timestamp,
    row: matchPrevRows(cur, pick(r), contentKeys).get(rowId) ?? null,
  }));
}

/** 이력 조회용 — 전 회차 중 한 번이라도 내용이 바뀐(또는 생겼다 사라진) 행 id 를 모은다. */
// claude 수정 (2026-10-21): J/O 표 내용 매칭 키(contentKeys)를 buildRowTimeline 으로 넘긴다.
function computeTableEverChanged<T extends { id: string }>(
  cur: T[], rounds: RoundSnapshot[], pick: (r: RoundSnapshot) => T[], fields: DiffFieldDef[], contentKeys?: readonly RowMatchKey[],
): Set<string> {
  const changedIds = new Set<string>();
  if (rounds.length < 2) return changedIds;
  for (const row of cur ?? []) {
    const timeline = buildRowTimeline(cur, rounds, pick, row.id, contentKeys);
    for (let i = 1; i < timeline.length; i++) {
      const a = timeline[i - 1].row;
      const b = timeline[i].row;
      const sig = (r: T | null) => (r ? rowContentSig(r, fields) : NO_ROW_SIG);
      if (sig(a) !== sig(b)) { changedIds.add(row.id); break; }
    }
  }
  return changedIds;
}

// ===== 모든 이력 확인 (탭 단위 · 전 회차 변경 모음) =====
// claude 수정 (2026-10-20): (any → 구체 타입) 직전 회차만 보던 '이력 확인'과 별개로, 탭 하나의 변경을 인접 회차 구간
// (1차→2차, 2차→3차 …, 직전→현재)마다 모아 보여주는 창. 값이 되돌아온 변경(A→B→A)과 지워진 행도 보인다.

/** 탭 export 옆 '모든 이력 확인' 버튼을 다는 탭 식별자 */
// claude 수정 (2026-12-07): '공정' 탭('process')에도 '모든 이력 확인'을 단다
type AllHistoryTabKey = 'detail' | 'r' | 'jayer' | 'oayer' | 'extra' | 'bb' | 'process' | 'etc';

type RowChangeKind = 'added' | 'changed' | 'removed';

/** 탭의 표(J/O/뼈찜) 하나 — 행 짝짓기·비교 기준은 기존 행 이력과 같다(matchPrevRows · *_DIFF_FIELDS). */
interface RowHistorySpec {
  pick: (r: RoundSnapshot) => Array<{ id: string }>;
  defs: DiffFieldDef[];
  /** claude 수정 (2026-10-21): 겹치는 id 가 없을 때의 내용 매칭 키 — J/O 만 넘긴다(뼈찜은 위치 폴백 유지). */
  matchKeys?: readonly RowMatchKey[];
}

interface TabHistorySpec {
  title: string;
  /** 탭의 표 밖 항목. 회차마다 항목 수·순서가 같아야 한다(블록 빌더와 같은 전제). */
  // claude 수정 (2026-12-07): 회차 스냅샷도 넘긴다 — 공정 탭 적용된 Map Option 처럼 detail 밖(서버 회차 기록)에 있는 값을 비교하기 위해
  items?: (d: Partial<DetailFormState>, r: RoundSnapshot) => DiffItem[];
  rows?: RowHistorySpec;
}

interface ItemChange { label: string; kind?: DiffItem['kind']; before: DiffItem; after: DiffItem; }
interface RowChange { kind: RowChangeKind; rowLabel: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null; }

const ROW_CHANGE_TONE: Record<RowChangeKind, { text: string; bg: string; labelKey: string }> = {
  added:   { text: '#155724', bg: 'rgba(21,87,36,0.12)', labelKey: 'request.all_history_row_added' },
  changed: { text: '#8a5a00', bg: 'rgba(255,193,7,0.18)', labelKey: 'request.all_history_row_changed' },
  removed: { text: '#dc3545', bg: 'rgba(220,53,69,0.12)', labelKey: 'request.all_history_row_removed' },
};

const itemSig = (item: DiffItem | undefined): string => (item?.kind === 'table' ? tableSig(item.table ?? null) : (item?.value ?? ''));

/** 한 구간의 표 밖 항목 변경 — 같은 위치의 항목끼리 표시값으로 비교한다. */
function computeItemChanges(prevItems: DiffItem[], curItems: DiffItem[]): ItemChange[] {
  const changes: ItemChange[] = [];
  curItems.forEach((after, i) => {
    const before = prevItems[i];
    if (before && itemSig(before) !== itemSig(after)) changes.push({ label: after.label, kind: after.kind, before, after });
  });
  return changes;
}

/**
 * 한 구간의 행 변경 — 신규(짝 없음) · 변경(표시 컬럼 값이 다름) · 삭제(이전 회차 행이 현재 회차의 어느 행과도 짝이 안 됨).
 * 행 번호는 신규·변경은 그 회차 표의 위치, 삭제는 이전 회차 표의 위치다.
 */
// claude 수정 (2026-10-21): J/O 표 내용 매칭 키(contentKeys)를 matchPrevRows 로 넘긴다.
function computeRowChanges(
  prev: Array<{ id: string }>, cur: Array<{ id: string }>, defs: DiffFieldDef[], t: TFunction, contentKeys?: readonly RowMatchKey[],
): RowChange[] {
  const matched = matchPrevRows(cur, prev, contentKeys);
  const usedPrev = new Set(Array.from(matched.values()));
  const changes: RowChange[] = [];
  cur.forEach((row, i) => {
    const p = matched.get(row.id);
    const rowLabel = t('request.all_history_row_no', { n: i + 1 });
    if (!p) changes.push({ kind: 'added', rowLabel, before: null, after: row });
    else if (rowContentSig(row, defs) !== rowContentSig(p, defs)) changes.push({ kind: 'changed', rowLabel, before: p, after: row });
  });
  prev.forEach((p, i) => {
    if (!usedPrev.has(p)) changes.push({ kind: 'removed', rowLabel: t('request.all_history_prev_row_no', { n: i + 1 }), before: p, after: null });
  });
  return changes;
}

function TabAllHistoryModal({ spec, rounds, onClose }: {
  spec: TabHistorySpec;
  rounds: RoundSnapshot[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const fields = spec.rows ? toDiffFields(spec.rows.defs, t) : [];
  const thS: React.CSSProperties = {
    padding: '5px 10px', fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)',
    borderBottom: '1px solid var(--border)', background: 'var(--bg-secondary)', whiteSpace: 'nowrap', textAlign: 'left',
  };
  const tdS: React.CSSProperties = { padding: '5px 10px', fontSize: '0.82rem', verticalAlign: 'top', borderBottom: '1px solid var(--border-light)' };
  const thumbStyle = (borderColor: string): React.CSSProperties => ({
    maxWidth: DIFF_THUMB_MAX_WIDTH, maxHeight: DIFF_THUMB_MAX_HEIGHT, borderRadius: 4, border: `1px solid ${borderColor}`, display: 'block',
  });
  const muted: React.CSSProperties = { fontSize: '0.85rem', color: 'var(--text-muted)' };

  const renderItemCell = (c: ItemChange, side: 'before' | 'after'): React.ReactNode => {
    const item = side === 'before' ? c.before : c.after;
    const other = side === 'before' ? c.after : c.before;
    if (c.kind === 'table') {
      return item.table && item.table.rows.length > 0
        ? <DiffMiniTable table={item.table} other={other.table ?? null} tone={side} />
        : '-';
    }
    if (c.kind === 'image' && item.value) {
      return <img src={`${MEDIA_URL_PREFIX}${item.value}`} alt={`${c.label} ${t(side === 'before' ? 'request.before_label' : 'request.after_label')}`} style={thumbStyle(side === 'before' ? '#dc3545' : '#155724')} />;
    }
    return <span style={{ whiteSpace: 'pre-wrap' }}>{item.value || '-'}</span>;
  };

  const cell = (f: DiffField, row: Record<string, unknown> | null): string => (row ? String(row[f.key] ?? '') : noRowMark(t));

  const renderRowChange = (c: RowChange, key: string): React.ReactNode => {
    const tone = ROW_CHANGE_TONE[c.kind];
    const changed = fields.map((f) => c.kind !== 'changed' || cell(f, c.before) !== cell(f, c.after));
    return (
      <div key={key} style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
          <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '1px 8px', borderRadius: 999, color: tone.text, background: tone.bg }}>{t(tone.labelKey as never)}</span>
          <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>{c.rowLabel}</span>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={thS}></th>
                {fields.map((f) => <th key={f.key} style={{ ...thS, textAlign: 'center' }}>{f.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {(['before', 'after'] as const).map((side) => {
                const row = side === 'before' ? c.before : c.after;
                const color = side === 'before' ? '#dc3545' : '#155724';
                const bg = side === 'before' ? 'rgba(220,53,69,0.06)' : 'rgba(21,87,36,0.06)';
                return (
                  <tr key={side}>
                    <td style={{ ...tdS, fontWeight: 800, whiteSpace: 'nowrap', color }}>{t(side === 'before' ? 'request.before_label' : 'request.after_label')}</td>
                    {row
                      ? fields.map((f, fi) => (
                          <td key={f.key} style={{ ...tdS, textAlign: 'center', whiteSpace: 'nowrap', ...(changed[fi] ? { color, background: bg, fontWeight: 700 } : {}) }}>
                            {cell(f, row) || '-'}
                          </td>
                        ))
                      : <td colSpan={fields.length} style={{ ...tdS, textAlign: 'center', color, background: bg, fontWeight: 700 }}>{noRowMark(t)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const sections = rounds.slice(1).map((cur, idx) => {
    const prev = rounds[idx];
    const itemChanges = spec.items ? computeItemChanges(spec.items(prev.detail, prev), spec.items(cur.detail, cur)) : [];
    const rowChanges = spec.rows ? computeRowChanges(spec.rows.pick(prev), spec.rows.pick(cur), spec.rows.defs, t, spec.rows.matchKeys) : [];
    return { prev, cur, itemChanges, rowChanges };
  });

  return (
    <Modal isOpen onClose={onClose} title={t('request.all_history_title', { tab: spec.title })} size="xl">
      {sections.length === 0 && <div style={muted}>{t('request.all_history_no_rounds')}</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        {sections.map(({ prev, cur, itemChanges, rowChanges }) => (
          <div key={`${prev.label}_${cur.label}`}>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--accent)', marginBottom: 8, borderBottom: '1px solid var(--border)', paddingBottom: 6 }}>
              {t('request.all_history_section', { from: prev.label, to: cur.label })}
              <span style={{ fontWeight: 400, marginLeft: 8, color: 'var(--text-muted)', fontSize: '0.78rem' }}>{fmtRoundTime(prev.timestamp)}</span>
            </div>
            {itemChanges.length === 0 && rowChanges.length === 0 && <div style={muted}>{t('request.no_change_label')}</div>}
            {itemChanges.length > 0 && (
              <div style={{ overflowX: 'auto', marginBottom: rowChanges.length > 0 ? 12 : 0 }}>
                <table style={{ borderCollapse: 'collapse', minWidth: 420 }}>
                  <thead>
                    <tr>
                      <th style={thS}>{t('request.item_col')}</th>
                      <th style={{ ...thS, color: '#dc3545' }}>{t('request.before_label')}</th>
                      <th style={{ ...thS, color: '#155724' }}>{t('request.after_label')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itemChanges.map((c) => (
                      <tr key={c.label}>
                        <td style={{ ...tdS, fontWeight: 600, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{c.label}</td>
                        {c.kind === 'table' ? (
                          // 표 항목은 열이 많아 좌우로 놓으면 잘리므로 변경 전 위·변경 후 아래로 쌓는다(흐름도 이력과 같은 배치).
                          <td colSpan={2} style={tdS}>
                            {(['before', 'after'] as const).map((side) => (
                              <div key={side} style={{ marginBottom: side === 'before' ? 8 : 0 }}>
                                <div style={{ fontSize: '0.75rem', fontWeight: 700, marginBottom: 4, color: side === 'before' ? '#dc3545' : '#155724' }}>
                                  {t(side === 'before' ? 'request.before_label' : 'request.after_label')}
                                </div>
                                {renderItemCell(c, side)}
                              </div>
                            ))}
                          </td>
                        ) : (
                          <>
                            <td style={{ ...tdS, color: '#dc3545', background: 'rgba(220,53,69,0.05)' }}>{renderItemCell(c, 'before')}</td>
                            <td style={{ ...tdS, color: '#155724', background: 'rgba(21,87,36,0.05)', fontWeight: 700 }}>{renderItemCell(c, 'after')}</td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {rowChanges.map((c, i) => renderRowChange(c, `${c.kind}_${i}`))}
          </div>
        ))}
      </div>
    </Modal>
  );
}

// ===== PagedDetailView =====

export interface PagedDetailViewProps {
  doc: RequestDocument;
  role: UserRole;
  pageIdx: number;
  setPageIdx: (idx: number) => void;
  /** 상신자 본인이 Validation System 값을 바꿀 수 있는 상태인지(호출부가 판정) */
  canEditValidationSystem?: boolean;
  onValidationSystemChange?: (value: ValidationSystemValue) => void;
  /** 상신자 본인이 Partial Shot 값을 바꿀 수 있는 상태인지(호출부가 판정) — O 단계 완료 전까지 */
  canEditPartialShot?: boolean;
  onPartialShotChange?: (value: PartialShotValue) => void;
  /** J-ayer 검토 항목 — 넘기지 않으면 서브탭 자체가 뜨지 않는다(이력 조회 등 읽기 전용 화면) */
  reviewItems?: ReviewItemsPanelProps;
  /**
   * 이력 조회(결재 완료 문서) 화면인지. 이력 UI 의 동작이 통째로 갈린다.
   *  - false(결재 진행 중): **직전 회차와 다를 때만** 강조·버튼, 모달은 변경 전/후만.
   *  - true(이력 조회): **한 번이라도 바뀌었으면** 강조·버튼, 모달은 회차별 전체.
   */
  historyMode?: boolean;
  // claude 수정 (2026-11-27): 공유 필터가 자동 적용으로 바뀌어 필터별 적용·초기화 버튼을 없애고 '필터 관리'만 남긴다
  /**
   * 결재 상세페이지 J/O-layer 공유 필터 관리 버튼. 넘기지 않으면(HistoryPage 등) 툴바 자체가 뜨지 않는다.
   * 공유 필터는 저장하는 순간 진행 중 문서에 자동 적용되므로 이 화면에는 '필터 관리'만 있다.
   * 노출 조건(canUse*)·관리 핸들러는 호출부(ApprovalPage)가 소유한다(순수 표시 컴포넌트 원칙).
   */
  canUseJayerFilter?: boolean;
  canUseOayerFilter?: boolean;
  /** claude 수정 (2026-11-27): 지금 적용 중인 공유 필터 목록 — 툴바에 이름 칩(표시 전용, 키워드는 툴팁)으로 보여 준다 */
  jayerLayerFilterSets?: LayerFilterSet[];
  oayerLayerFilterSets?: LayerFilterSet[];
  onOpenJayerFilterManage?: () => void;
  onOpenOayerFilterManage?: () => void;

  /**
   * 결재 상세페이지 J/O-layer "색상 적용" — 위 공유 필터(데이터를 실제로 바꿈)와 달리 매칭된
   * 셀의 배경색만 바꾸는 개인별(localStorage) 기능. 노출 조건은 공유 필터와 동일하게
   * canUseJayerFilter/canUseOayerFilter 를 그대로 쓴다. 목록·켜짐 상태·관리 핸들러 모두
   * 호출부(ApprovalPage)가 소유한다(이 컴포넌트는 순수 표시 컴포넌트).
   */
  canUseJayerColorFilter?: boolean;
  canUseOayerColorFilter?: boolean;
  jayerColorFilterSets?: ColorFilterSet[];
  oayerColorFilterSets?: ColorFilterSet[];
  activeJayerColorFilterIds?: Set<string>;
  activeOayerColorFilterIds?: Set<string>;
  onToggleJayerColorFilter?: (filterId: string) => void;
  onToggleOayerColorFilter?: (filterId: string) => void;
  onOpenJayerColorFilterManage?: () => void;
  onOpenOayerColorFilterManage?: () => void;
  onResetJayerColorFilter?: () => void;
  onResetOayerColorFilter?: () => void;
  /** '변경 감지' 뱃지 클릭 시 diff 모달을 여는 호출부(ApprovalPage) 핸들러. 넘기지 않으면 뱃지 자체가 뜨지 않는다. */
  onOpenLayerDrift?: () => void;
  /** claude 수정 (2026-12-22): XXXXXX 탭 ACS check 선택 — 지금 고를 수 있는 사람에게만 넘긴다. 없으면 저장된 결과만 보인다. */
  acsCheck?: AcsCheckControl;
}

/** ACS check 선택 상태와 동작 — 상태는 호출부(ApprovalPage)가 소유한다(합의 버튼도 이 상태를 보고 잠긴다). */
export interface AcsCheckControl {
  /** 고르는 중인 값. null 이면 선택 모드가 아니다. */
  draft: AcsSelections | null;
  saving: boolean;
  onStart: () => void;
  onPick: (layerid: string, index: number) => void;
  onCancel: () => void;
  onSave: () => void;
}

/** 전체 export(제목 옆 버튼)가 상세 정보/MAP 정보 탭을 화면 그대로 캡처할 때 쓰는 핸들. */
export interface PagedDetailViewHandle {
  /**
   * 상세 정보 탭과(있다면) MAP 정보 탭을 각각 전체화면으로 전환해 캡처한다.
   * 호출 전의 탭·전체화면 상태로 복원한 뒤 캡처된 이미지를 반환한다.
   */
  captureAllScreenshots: () => Promise<ExportAllScreenshots>;
  /** claude 수정 (2026-12-22): XXXXXX 탭으로 이동한다(ACS check 안내를 눌렀을 때). */
  openExtraTab: () => void;
}

const PagedDetailView = forwardRef<PagedDetailViewHandle, PagedDetailViewProps>(function PagedDetailView({
  doc, role, pageIdx, setPageIdx, canEditValidationSystem = false, onValidationSystemChange,
  canEditPartialShot = false, onPartialShotChange,
  reviewItems, historyMode = false,
  canUseJayerFilter = false, canUseOayerFilter = false,
  jayerLayerFilterSets, oayerLayerFilterSets,
  onOpenJayerFilterManage, onOpenOayerFilterManage,
  canUseJayerColorFilter = false, canUseOayerColorFilter = false,
  jayerColorFilterSets, oayerColorFilterSets,
  activeJayerColorFilterIds, activeOayerColorFilterIds,
  onToggleJayerColorFilter, onToggleOayerColorFilter,
  onOpenJayerColorFilterManage, onOpenOayerColorFilterManage,
  onResetJayerColorFilter, onResetOayerColorFilter,
  onOpenLayerDrift,
  acsCheck,
}, ref) {
  const { t } = useTranslation();
  const { isFullscreen, setIsFullscreen } = useModalFullscreen();
  const detailTabRef = useRef<HTMLDivElement>(null);
  const mapTabRef = useRef<HTMLDivElement>(null);
  const etcTabRef = useRef<HTMLDivElement>(null);
  // claude 수정 (2026-12-07): '공정' 탭 export·전체 export 캡처 대상
  const processTabRef = useRef<HTMLDivElement>(null);
  const routeTabRef = useRef<HTMLDivElement>(null);

  /** DOM 노드 하나를 화면 그대로 PNG 로 캡처한다(html2canvas). 실패하면 null. */
  const captureNode = async (el: HTMLElement | null): Promise<ScreenshotCapture | null> => {
    if (!el) return null;
    try {
      const canvas = await html2canvas(el, {
        backgroundColor: getComputedStyle(document.body).backgroundColor || '#ffffff',
        scale: Math.min(window.devicePixelRatio || 1, 2),
        useCORS: true,
      });
      const blob: Blob | null = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
      if (!blob) return null;
      const buffer = await blob.arrayBuffer();
      return { buffer, width: canvas.width, height: canvas.height };
    } catch {
      return null;
    }
  };

  /** 전체화면이 아니면 캡처 직전에만 강제로 전환했다가, 캡처 후 원래 상태로 되돌린다. */
  const captureNodeFullscreen = async (el: HTMLElement | null): Promise<ScreenshotCapture | null> => {
    const wasFullscreen = isFullscreen;
    if (!wasFullscreen) flushSync(() => setIsFullscreen(true));
    const result = await captureNode(el);
    if (!wasFullscreen) flushSync(() => setIsFullscreen(false));
    return result;
  };
  // J-ayer 정보 안의 서브탭. 검토 항목은 J 권한자에게만 열리므로 기본은 기존 표다.
  const [jayerSubtab, setJayerSubtab] = useState<'table' | 'items'>('table');
  let detail: Partial<DetailFormState> = {};
  let jayer: JayerRow[] = [];
  let oayer: OayerRow[] = [];
  let bb: BbTableRow[] = [];
  let history: HistorySnapshot[] = [];

  try {
    const parsed = JSON.parse(doc.additional_notes ?? '{}');
    detail = parsed?.detail ?? {};
    jayer = parsed?.jayerRows ?? [];
    oayer = parsed?.oayerRows ?? [];
    bb = parsed?.bbRows ?? [];
    history = parsed?.history ?? [];
  } catch { /* noop */ }

  // 엑셀 export — 시트 생성 로직은 상세 정보/MAP 정보 export, 전체 export(부모 컴포넌트)와
  // 공유하므로 utils/detailExport 에 모아 두고 여기서는 그대로 호출만 한다.
  const exportJayer = () => exportJayerXlsx(doc, t, jayerColorFilterSets, activeJayerColorFilterIds);
  const exportOayer = () => exportOayerXlsx(doc, t, oayerColorFilterSets, activeOayerColorFilterIds);
  const exportExtra = () => exportExtraLayerXlsx(doc, t);
  const exportBb = () => exportBbXlsx(doc, t);
  const exportDetail = async () => {
    const screenshot = await captureNodeFullscreen(detailTabRef.current);
    await exportDetailInfoImageXlsx(doc, t, screenshot);
  };
  const exportMap = async () => {
    const screenshot = await captureNodeFullscreen(mapTabRef.current);
    await exportMapInfoImageXlsx(doc, t, screenshot);
  };
  const exportEtc = async () => {
    const screenshot = await captureNodeFullscreen(etcTabRef.current);
    await exportEtcInfoImageXlsx(doc, t, screenshot);
  };
  // claude 수정 (2026-12-07): '공정' 탭 단독 export — 기타 탭과 같은 캡처 시트 + 텍스트 시트
  const exportProcess = async () => {
    const screenshot = await captureNodeFullscreen(processTabRef.current);
    await exportProcessInfoImageXlsx(doc, t, screenshot);
  };

  // 판정 키워드(plel) 유무 — E(MASK) 단계가 결재 경로에 포함되는지의 기준(백엔드 has_ppid_plel 과 동일).
  const hasPlel = isValidationTarget(jayer);
  // Validation System 표시값. detail 키가 없는 레거시 문서는 저장된 J-layer 로 폴백 판정한다.
  // 키워드가 아예 없으면 판정이 성립하지 않으므로 저장값과 무관하게 '해당없음'이다.
  const vsCurrent: ValidationSystemValue = !hasPlel
    ? VS_NA
    : ((detail.validation_system === VS_TARGET || detail.validation_system === VS_NONTARGET)
      ? detail.validation_system
      : VS_TARGET);
  const vsSubmitted = detail.validation_system_submitted;
  const vsLabel = useValidationSystemLabel();
  // 판정 키워드가 없는 문서(해당없음)는 고를 값 자체가 없으므로 토글을 열지 않는다.
  const vsEditable = canEditValidationSystem && !!onValidationSystemChange && hasPlel;
  const vsChangedBy = detail.validation_system_changed_by;
  const vsChangedAt = (detail.validation_system_changed_at ?? '').slice(0, 16).replace('T', ' ');

  const psEditable = canEditPartialShot && !!onPartialShotChange;
  const psChangedBy = detail.partial_shot_changed_by;
  const psChangedAt = (detail.partial_shot_changed_at ?? '').slice(0, 16).replace('T', ' ');

  // claude 수정 (2026-12-21): 비교 기준은 직전 회차 — MASTER 수정 스냅샷(같은 회차)은 건너뛴다(diffBaseSnapshot)
  const prevSnap = diffBaseSnapshot(history);
  // claude 수정 (2026-12-21): 회차 이름 — MASTER 수정 뒤 내용은 회차 번호를 늘리지 않고 'N차 제출 (MASTER 수정: 이름)'
  const historyLabels = historyRoundLabels(history, t);

  // 회차 축 — 1차~직전 회차 + 현재. 이력 조회의 모든 이력 UI 가 이 배열 하나를 공유한다.
  // (결재 경로 섹션의 `rounds`(회차 번호 배열)와 다른 값이라 이름을 구분한다.)
  // claude 수정 (2026-10-28): 회차마다 XXXXXX 스냅샷(extraRows)도 싣는다. id 접두어를 회차마다 달리해 내용으로 짝짓게 한다.
  const extra = toExtraLayerRows(doc.extra_layer_snapshot, EXTRA_CURRENT_ID_PREFIX);
  // claude 수정 (2026-12-22): ACS check — 끝난 결과는 모두에게, '선택 필요' 안내는 P팀·MASTER 에게만 보인다
  const acsGroups = acsDuplicateLayers(doc.extra_layer_snapshot);
  const acsSaved = acsGroups.length > 0 && isAcsCheckDone(doc);
  const acsNeeded = (role === 'TE_P' || role === 'MASTER') && isAcsCheckNeeded(doc);
  const acsEditing = !!acsCheck?.draft;
  const roundSnaps: RoundSnapshot[] = [
    ...history.map((snap, i) => ({
      label: historyLabels.labels[i],
      timestamp: snap.timestamp,
      detail: snap.detail ?? {},
      jayerRows: snap.jayerRows ?? [],
      oayerRows: snap.oayerRows ?? [],
      bbRows: snap.bbRows ?? [],
      extraRows: toExtraLayerRows(snap.extraRows, `${EXTRA_ROUND_ID_PREFIX}${i}`),
      extraTracked: Array.isArray(snap.extraRows),
    })),
    { label: historyLabels.current, timestamp: null, detail, jayerRows: jayer, oayerRows: oayer, bbRows: bb, extraRows: extra, extraTracked: true },
  ];
  // XXXXXX 는 스냅샷이 기록된 회차끼리만 비교한다 — 기능 배포 전 회차(extraRows 없음)를 넣으면 전부 '신규'로 잡힌다.
  const extraRoundSnaps = roundSnaps.filter((r) => r.extraTracked);
  // claude 수정 (2026-12-07): 공정 탭 적용된 Map Option 은 서버가 3구역 진입 때 회차별로 기록한 값(applied_map_option_snapshots)이라
  // detail 이력(history)과 회차 축이 다르다 — 기록이 있는 회차만 회차 번호 순으로 따로 묶는다.
  const processRoundSnaps: RoundSnapshot[] = sortedAppliedMapOptionSnapshots(doc).map(({ round, snapshot }) => ({
    label: roundLabel(t, round - 1),
    timestamp: snapshot.captured_at,
    detail: {},
    jayerRows: [],
    oayerRows: [],
    bbRows: [],
    extraRows: [],
    extraTracked: false,
    appliedMapOption: formatAppliedMapOptionSnapshot(snapshot, t),
  }));
  /** 이력 UI 를 띄울 회차가 있는지 — 재상신이 한 번도 없으면 비교 대상 자체가 없다. */
  const hasRounds = history.length > 0;

  // claude 수정 (2026-10-20): (any → Partial<DetailFormState>) 새로 추적하는 항목(Inter·ADI CD·병합 결과 등)은 저장 필드가 아니라 **화면 표시값**으로
  // 비교한다 — 화면에 안 보이는 잔여 값 때문에 아무것도 안 고쳤는데 변경으로 잡히는 것을 막는다.
  /** 표시값 기준 회차 간 변경 여부 — 진행 중=직전 회차 대비 / 이력 조회=한 번이라도. */
  const isValueChanged = (sig: (d: Partial<DetailFormState>) => string): boolean => (historyMode
    ? roundSnaps.some((r, i) => i > 0 && sig(r.detail) !== sig(roundSnaps[i - 1].detail))
    : (!!prevSnap && sig(detail) !== sig(prevSnap.detail)));

  // 강조·버튼 판정 기준이 모드에 따라 갈린다(진행 중=직전 회차 대비 / 이력 조회=전 회차 중 한 번이라도).
  const changedFields = historyMode
    ? computeEverChangedFields(roundSnaps)
    : (prevSnap ? computeDetailDiff(detail, prevSnap.detail) : new Set<string>());

  const { changedIds: prevChangedJayerIds, prevRowMap: prevJayerMap } = prevSnap
    ? computeTableDiff(jayer, prevSnap.jayerRows ?? [], JAYER_DIFF_FIELDS, LAYER_ROW_MATCH_KEYS)
    : { changedIds: new Set<string>(), prevRowMap: new Map<string, JayerRow>() };
  const { changedIds: prevChangedOayerIds, prevRowMap: prevOayerMap } = prevSnap
    ? computeTableDiff(oayer, prevSnap.oayerRows ?? [], OAYER_DIFF_FIELDS, LAYER_ROW_MATCH_KEYS)
    : { changedIds: new Set<string>(), prevRowMap: new Map<string, OayerRow>() };
  const { changedIds: prevChangedBbIds, prevRowMap: prevBbMap } = prevSnap
    ? computeTableDiff(bb, prevSnap.bbRows ?? [], BB_DIFF_FIELDS)
    : { changedIds: new Set<string>(), prevRowMap: new Map<string, BbTableRow>() };

  const changedJayerIds = historyMode
    ? computeTableEverChanged(jayer, roundSnaps, (r) => r.jayerRows, JAYER_DIFF_FIELDS, LAYER_ROW_MATCH_KEYS)
    : prevChangedJayerIds;
  const changedOayerIds = historyMode
    ? computeTableEverChanged(oayer, roundSnaps, (r) => r.oayerRows, OAYER_DIFF_FIELDS, LAYER_ROW_MATCH_KEYS)
    : prevChangedOayerIds;
  const prevRound = roundSnaps.length > 1 ? roundSnaps[roundSnaps.length - 2] : null;
  const prevExtraSnap = prevRound && prevRound.extraTracked ? prevRound : null;
  const { changedIds: prevChangedExtraIds, prevRowMap: prevExtraMap } = prevExtraSnap
    ? computeTableDiff(extra, prevExtraSnap.extraRows, EXTRA_DIFF_FIELDS, LAYER_ROW_MATCH_KEYS)
    : { changedIds: new Set<string>(), prevRowMap: new Map<string, ExtraLayerRow>() };
  const changedExtraIds = historyMode
    ? computeTableEverChanged(extra, extraRoundSnaps, (r) => r.extraRows, EXTRA_DIFF_FIELDS, LAYER_ROW_MATCH_KEYS)
    : prevChangedExtraIds;
  const changedBbIds = historyMode
    ? computeTableEverChanged(bb, roundSnaps, (r) => r.bbRows, BB_DIFF_FIELDS)
    : prevChangedBbIds;

  // 모든 팀이 상세 보기의 전체 탭·섹션을 동일하게 볼 수 있도록 역할 게이팅을 개방한다.
  const isP = true;
  const isR = true;
  const isJ = true;
  const isO = true;
  const isE = true;

  const showJayer = isJ || isE || isO || isP;
  const showOayer = isO || isP;
  const showBb = isJ || isE || isO || isP;
  const showFlowChart = isJ || isE || isO || isP;

  const cardStyle: React.CSSProperties = {
    background: 'var(--bg-card)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-lg)',
    padding: '16px 20px',
    marginBottom: 16,
  };

  const sectionTitle: React.CSSProperties = {
    fontSize: '0.85rem', fontWeight: 700, color: 'var(--accent)',
    marginBottom: 12, textTransform: 'uppercase', letterSpacing: '0.05em',
    borderBottom: '1px solid var(--border)', paddingBottom: 8,
  };

  const fieldLabel: React.CSSProperties = {
    fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 3, fontWeight: 500,
  };

  const fieldValue: React.CSSProperties = {
    color: 'var(--text-primary)', fontSize: '0.9rem', fontWeight: 600,
    whiteSpace: 'pre-wrap', lineHeight: 1.5,
  };
  // claude 수정 (2026-12-18): 서식 있는 값(HTML) 칩 본문 — 문단 태그가 줄을 나누므로 pre-wrap 을 끄고, 캡처가 길면 칩 안에서 스크롤한다.
  const richChipValue: React.CSSProperties = {
    whiteSpace: 'normal', fontWeight: 400, fontSize: '0.86rem', lineHeight: 1.6,
    maxHeight: RICH_CHIP_MAX_HEIGHT, overflowY: 'auto',
  };

  const chipBase: React.CSSProperties = {
    flex: '1 1 0',
    minWidth: 100,
    background: 'var(--bg-secondary)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    padding: '10px 12px',
    textAlign: 'center' as const,
  };

  const chipWide: React.CSSProperties = {
    ...chipBase,
    flex: '2 1 0',
    minWidth: 180,
    textAlign: 'left' as const,
  };

  const chipFull: React.CSSProperties = {
    ...chipBase,
    flex: '1 1 100%',
    minWidth: 200,
    textAlign: 'left' as const,
  };

  const rowStyle: React.CSSProperties = {
    display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8,
  };

  // TBV/TLV 좌표 표 셀 스타일 (작성 화면 Step3와 동일한 톤)
  const tbvDetailThStyle: React.CSSProperties = {
    background: 'var(--bg-secondary)', border: '1px solid var(--border)',
    padding: '6px 10px', fontSize: '0.7rem', color: 'var(--text-secondary)',
    fontWeight: 700, textAlign: 'center',
  };
  const tbvDetailTdStyle: React.CSSProperties = {
    border: '1px solid var(--border-light)', padding: '5px 8px', textAlign: 'center',
  };

  // ===== FieldHistoryModal =====
  // 이력 조회에서는 1차~직전 회차 스냅샷 + 현재값을 회차 순서대로 모두 보여주고,
  // 결재 진행 중에는 다른 이력 UI 와 통일해 **직전 회차 대비 변경 전/후만** 보여준다.
  const FieldHistoryModal = ({
    label, fieldKey, currentValue, onClose, format, buildValue, buildTable,
  }: {
    label: string;
    /** 단일 필드 항목의 키. 합성 값 항목은 fieldKey 대신 buildValue 를 넘긴다. */
    fieldKey?: string;
    currentValue: string;
    onClose: () => void;
    format?: (v: any) => string;
    /**
     * 여러 필드를 합쳐 한 줄로 보여주는 항목(지도 편차·EA 등)의 값 생성기.
     * 회차 스냅샷과 현재 값을 같은 함수로 만들어야 값 비교가 성립한다.
     */
    buildValue?: (d: Partial<DetailFormState>) => string;
    /** 표로 입력한 항목(TBV/TLV 등)의 표 생성기 — 넘기면 값 대신 미니 표로 그린다. */
    buildTable?: (d: any) => DiffTable | null;
  }) => {
    const fmt = (v: any) => (format ? format(v) : String(v ?? '-')) || '-';
    const valueOf = (d: any) => (buildValue ? (buildValue(d ?? {}) || '-') : fmt(fieldKey ? d?.[fieldKey] : undefined));
    const curValue = (buildValue ? buildValue(detail) : currentValue) || '-';
    const tableOf = (d: any) => (buildTable ? buildTable(d ?? {}) : null);

    if (!historyMode) {
      return (
        <FieldGroupHistoryModal
          title={t('request.field_change_history', { label })}
          rows={[{
            label,
            before: prevSnap ? valueOf(prevSnap.detail) : '-',
            after: curValue,
            ...(buildTable ? {
              kind: 'table' as const,
              beforeTable: prevSnap ? tableOf(prevSnap.detail) : null,
              afterTable: tableOf(detail),
            } : {}),
          }]}
          onClose={onClose}
        />
      );
    }

    const rows = [
      ...history.map((snap, i) => ({
        label: historyLabels.labels[i],
        timestamp: snap.timestamp,
        value: valueOf(snap.detail),
        table: tableOf(snap.detail),
      })),
      {
        label: historyLabels.current,
        timestamp: null as string | null,
        value: curValue,
        table: tableOf(detail),
      },
    ];
    const thStyle: React.CSSProperties = {
      textAlign: 'left', padding: '6px 10px',
      borderBottom: '1px solid var(--border)', fontSize: '0.8rem',
      color: 'var(--text-muted)', fontWeight: 600,
    };
    const tdStyle: React.CSSProperties = { padding: '6px 10px', fontSize: '0.85rem' };
    return (
      <Modal isOpen onClose={onClose} title={t('request.field_change_history', { label })}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={thStyle}>{t('request.submit_round_col')}</th>
              <th style={thStyle}>{t('request.time_col')}</th>
              <th style={thStyle}>{t('request.value_col')}</th>
              <th style={{ ...thStyle, textAlign: 'center' }}>{t('request.changed_col')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const isChangedRow = i > 0 && row.value !== rows[i - 1].value;
              const isCurrent = i === rows.length - 1;
              return (
                <tr
                  key={i}
                  style={{
                    background: isCurrent
                      ? 'rgba(37,99,235,0.07)'
                      : isChangedRow ? 'rgba(220,53,69,0.06)' : undefined,
                  }}
                >
                  <td style={tdStyle}>{row.label}</td>
                  <td style={{ ...tdStyle, color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                    {row.timestamp ? new Date(row.timestamp).toLocaleString('ko-KR') : '-'}
                  </td>
                  <td style={{ ...tdStyle, fontWeight: isCurrent && !buildTable ? 700 : 400 }}>
                    {buildTable
                      ? (row.table && row.table.rows.length > 0
                          ? <DiffMiniTable table={row.table} other={i > 0 ? rows[i - 1].table : null} tone="neutral" />
                          : '-')
                      : row.value}
                  </td>
                  <td style={{ ...tdStyle, textAlign: 'center' }}>
                    {i === 0
                      ? <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>{t('request.initial_label')}</span>
                      : isChangedRow
                        ? <span style={{ color: '#dc3545', fontWeight: 700, fontSize: '0.78rem' }}>{t('request.changed_label')}</span>
                        : <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>{t('request.no_change_label')}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Modal>
    );
  };

  // claude 수정 (2026-10-27): CLONE/EXISTING 잠금 항목에 기본값이 아닌 값이 저장돼 있을 때 라벨 옆에 붙이는 경고 표시
  const lockedValueMark = (
    <span
      title={t('approval.locked_value_warning_tooltip')}
      style={{ marginLeft: 6, color: 'var(--warning)', fontWeight: 700, fontSize: '0.68rem', cursor: 'help' }}
    >
      {t('approval.locked_value_warning')}
    </span>
  );

  // ===== Chip =====
  // claude 수정 (2026-10-27): lockedWarning — 잠금 항목 경고 표시(lockedValueMark)를 라벨 옆에 붙인다
  const Chip = ({
    label, value, style, changed, fieldKey, buildValue, highlightNumbers, lockedWarning, richHtml,
  }: {
    label: string;
    value: string | undefined | null;
    style?: React.CSSProperties;
    changed?: boolean;
    fieldKey?: string;
    /** 합성 값 칩(지도 편차·EA·뼈찜 등)의 회차별 값 생성기 — 칩 표시와 동일한 함수를 넘긴다. */
    buildValue?: (d: Partial<DetailFormState>) => string;
    /** 값 문자열 안의 숫자(um/mm) 토큰만 진하게 강조한다 — 지도 편차·예외 구역 칩 전용. */
    highlightNumbers?: boolean;
    /** CLONE/EXISTING 잠금 항목인데 기본값이 아닌 값이 저장돼 있다 — 라벨 옆에 경고 표시 */
    lockedWarning?: boolean;
    /** 값이 RichTextEditor HTML 이다 — 정화한 HTML 로 렌더한다(이미지·서식 표시). */
    richHtml?: boolean;
  }) => {
    const [histOpen, setHistOpen] = useState(false);
    if (!value) return null;
    const canShowHistory = !!fieldKey || !!buildValue;
    const merged = { ...chipBase, ...style };
    const changedBorder: React.CSSProperties = changed
      ? { border: '2px solid #dc3545', position: 'relative' }
      : {};
    return (
      <div style={{ ...merged, ...changedBorder }}>
        {changed && canShowHistory && (
          <>
            <button
              onClick={(e) => { e.stopPropagation(); setHistOpen(true); }}
              style={{
                position: 'absolute', top: 4, right: 6,
                background: 'none', border: 'none', cursor: 'pointer',
                color: '#dc3545', fontSize: '0.68rem', fontWeight: 700,
                padding: 0, lineHeight: 1,
              }}
            >
              {t('request.history_check_btn')}
            </button>
            {histOpen && (
              <FieldHistoryModal
                label={label}
                fieldKey={fieldKey}
                currentValue={value}
                buildValue={buildValue}
                onClose={() => setHistOpen(false)}
              />
            )}
          </>
        )}
        <div style={{ ...fieldLabel, textAlign: merged.textAlign as any }}>{label}{lockedWarning && lockedValueMark}</div>
        {/* claude 수정 (2026-12-18): 특이사항 등 RichTextEditor HTML 값은 저장형 XSS 방어(sanitizeRichHtml) 후 렌더 */}
        {richHtml ? (
          <div
            className="rich-table-render"
            style={{ ...fieldValue, ...richChipValue, textAlign: merged.textAlign as any }}
            dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(value) }}
          />
        ) : (
          <div style={{ ...fieldValue, textAlign: merged.textAlign as any }}>
            {highlightNumbers ? renderWithHighlightedNumbers(value) : value}
          </div>
        )}
      </div>
    );
  };

  /** CLONE/EXISTING 등 잠긴 항목용 — Map Option/Inter 와 동일한 회색 "없음" 플레이스홀더 칩. */
  const PlaceholderChip = ({ label, style }: { label: string; style?: React.CSSProperties }) => (
    <div style={{ ...chipBase, ...style }}>
      <div style={fieldLabel}>{label}</div>
      <div style={fieldValue}>
        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('request.value_none')}</span>
      </div>
    </div>
  );

  // ===== 합성 값(여러 필드를 한 줄로 합쳐 보여주는 항목) 표시값 생성기 =====
  // 칩 표시와 '이력 확인' 모달이 반드시 같은 함수를 써야 회차별 값 비교가 성립한다.
  // (단일 필드만 넘기면 과거 회차는 대표 필드 값만, 현재 행만 합성 값으로 나와 비교가 깨진다.)

  /** 의뢰 목적 — other_purpose 는 배열(신규)이며, 구버전 문서는 문자열일 수 있어 양쪽 모두 처리한다. */
  const buildPurposeValue = (d: Partial<DetailFormState>): string => {
    const opRaw = d.other_purpose as unknown as string[] | string | undefined;
    const otherPurposeText = Array.isArray(opRaw)
      ? opRaw.map((o) => `[${o}]`).join('')
      : (opRaw || '');
    if (!d.request_purpose) return '-';
    return otherPurposeText ? `${d.request_purpose}(${otherPurposeText})` : d.request_purpose;
  };

  /** 지도 편차 — C가문(상/하판 리전별)인지 여부를 스냅샷 자체의 only_prodc 로 판별한다. */
  const buildMapValue = (d: Partial<DetailFormState>): string => {
    if (d.only_prodc === PRODC_YES) {
      const regionLine = (region: 'top' | 'bottom'): string => {
        const label = t(region === 'top' ? 'request.prodc_top' : 'request.prodc_bottom');
        if (d[`map_change_${region}`] === MAP_NO_CHANGE) return `[${label}] ${t('request.map_no_change')}`;
        const x = d[`map_value_x_${region}`];
        const y = d[`map_value_y_${region}`];
        return `[${label}] X: ${x ? `${x}um` : '-'} / Y: ${y ? `${y}um` : '-'}`;
      };
      const reasonPart = d.map_reason ? t('request.reason_suffix', { reason: d.map_reason }) : '';
      return `${regionLine('top')}\n${regionLine('bottom')}${reasonPart}`;
    }
    if (!d.map_change) return '';
    return t('request.change_prefix', { value: d.map_change })
      + (d.map_value_x ? ` / X: ${d.map_value_x}um` : '')
      + (d.map_value_y ? ` / Y: ${d.map_value_y}um` : '')
      + (d.map_reason ? t('request.reason_suffix', { reason: d.map_reason }) : '');
  };

  /** Exclusive Area — 변경 여부 + 값(mm) + (합의자 미지정 사유) */
  const buildEaValue = (d: Partial<DetailFormState>): string => {
    if (!d.ea_change) return '';
    const noneReason = eaNoneReasonOf(d);
    return t('request.change_prefix', { value: d.ea_change })
      + (d.ea_value ? t('request.value_suffix_mm', { value: d.ea_value }) : '')
      + (noneReason ? t('request.sales_agreer_none_reason_suffix', { reason: noneReason }) : '');
  };

  /** 뼈찜(Backbone) — 등록된 항목 목록. 라벨은 의뢰서 작성(Step1)과 동일한 i18n 키를 그대로 쓴다. */
  const buildBbValue = (d: Partial<DetailFormState>): string => {
    const entries = d.bb_entries;
    if (!Array.isArray(entries) || entries.length === 0) return '-';
    return entries
      .map((e, i) => (
        `[${i + 1}] ${t('request.bb_ref_line')}: ${e.location || '-'}`
        + ` / ${t('request.bb_ref_part_id')}: ${e.product || '-'}`
        + ` / ${t('request.bb_ref_process_id')}: ${e.process_id || '-'}`
      ))
      .join('\n');
  };

  const purposeValue = buildPurposeValue(detail);
  const basicRow: {
    label: string;
    value: string;
    fieldKey?: string;
    buildValue?: (d: Partial<DetailFormState>) => string;
    changed: boolean;
  }[] = [
    { label: t('request.request_purpose'), value: purposeValue, buildValue: buildPurposeValue, changed: changedFields.has('request_purpose') || changedFields.has('other_purpose') },
    { label: t('request.line'), value: detail.line || '-', fieldKey: 'line', changed: changedFields.has('line') },
    { label: t('request.process_selection'), value: detail.process_selection || '-', fieldKey: 'process_selection', changed: changedFields.has('process_selection') },
    { label: t('request.partid_selection'), value: detail.partid_selection || '-', fieldKey: 'partid_selection', changed: changedFields.has('partid_selection') },
    { label: t('request.process_id'), value: detail.process_id || '-', fieldKey: 'process_id', changed: changedFields.has('process_id') },
  ];

  /** 제품 해당 위치(prodc_scope) 표시 라벨. 값이 없는 옛 문서는 표시하지 않는다. */
  const prodcScopeLabel = (): string => {
    switch (detail.prodc_scope) {
      case 'top': return t('request.prodc_top');
      case 'middle': return t('request.prodc_middle');
      case 'bottom': return t('request.prodc_bottom');
      case 'only_top': return t('request.prodc_only_top');
      case 'only_bottom': return t('request.prodc_only_bottom');
      default: return '';
    }
  };

  const buildProdcInfo = (): string => {
    const lines: string[] = [];
    const scope = prodcScopeLabel();
    if (scope) lines.push(`[${t('request.prodc_apply_region')}] ${scope}`);
    if (detail.prodc_top_line || detail.prodc_top_process || detail.prodc_top_product) {
      lines.push(`[${t('request.plate_top')}] ${detail.prodc_top_line || '-'} / ${detail.prodc_top_process || '-'} / ${detail.prodc_top_product || '-'}`);
    }
    const middleUse = detail.prodc_middle_use;
    if (middleUse) {
      if (middleUse === '미사용') {
        lines.push(`[${t('request.plate_middle')}] 미사용`);
      } else {
        lines.push(`[${t('request.plate_middle')}] ${detail.prodc_middle_line || '-'} / ${detail.prodc_middle_process || '-'} / ${detail.prodc_middle_product || '-'}`);
      }
    }
    if (detail.prodc_bottom_line || detail.prodc_bottom_process || detail.prodc_bottom_product) {
      lines.push(`[${t('request.plate_bottom')}] ${detail.prodc_bottom_line || '-'} / ${detail.prodc_bottom_process || '-'} / ${detail.prodc_bottom_product || '-'}`);
    }
    return lines.join('\n');
  };

  const isProdc = detail.only_prodc === PRODC_YES;
  // claude 수정 (2026-10-27): 잠금 항목을 무조건 "없음"으로 가리던 것을 '기본값일 때만 없음'으로 — 아니면 저장값 + 경고 표시
  /** CLONE/EXISTING — StepMap 에서 지도편차·예외구역·X표시·C가문 세부·3번·Map Option 입력칸이 잠긴다.
   *  상세보기는 그 항목이 실제로 기본값이면 회색 "없음"으로, 기본값이 아니면(오류로 저장된 값)
   *  저장값을 그대로 보여주고 라벨 옆에 경고(lockedValueMark)를 붙인다.
   *  (MAP 목적·원본 위치·원본 제품·C가문 Yes/No·PY·Final 은 잠기지 않으므로 항상 실값) */
  const isMapRegisteredDetail = detail.map_type === 'EXISTING' || detail.map_type === 'CLONE';
  const mapLockedNone = isMapRegisteredDetail && isLockedMapDefault(detail);
  const eaLockedNone = isMapRegisteredDetail && isLockedEaDefault(detail);
  const prodcDetailLockedNone = isMapRegisteredDetail && isLockedProdcDetailDefault(detail);
  const mshotLockedNone = isMapRegisteredDetail && isLockedMshotDefault(detail);
  const mshotLockedWarn = isMapRegisteredDetail && !mshotLockedNone;
  // 요청 목적 'ADI CD 변경' — StepMap 을 아예 작성하지 않으므로 MAP 정보 탭 자체를 감춘다
  // (map_change 등은 기본값이 빈 문자열이 아니라 실제로 채운 것처럼 보일 수 있다).
  const isAdiCdChange = detail.request_purpose === 'ADI CD 변경';
  const mshotChange = detail.mshot_change || '없음';
  const mshotHasDetail = mshotChange === '추가' || mshotChange === '수정';
  const mshotIsDelete = mshotChange === '삭제';

  const PLBasicSection = null;
  const [mapHistOpen, setMapHistOpen] = useState(false);
  const [mshotHistOpen, setMshotHistOpen] = useState(false);
  const [zoomedImage, setZoomedImage] = useState<string | null>(null);
  const [prodcHistOpen, setProdcHistOpen] = useState(false);
  const [finalHistOpen, setFinalHistOpen] = useState(false);
  const [flowHistOpen, setFlowHistOpen] = useState(false);

  // ===== 흐름도 이력 (블록 단위 — 표 전체를 회차/전후로 대조한다) =====
  const flowChanged = changedFields.has('flow_chart');
  // claude 수정 (2026-10-21): 이력 확인 창 Step 칸도 표와 같이 Layer ID 만 표기(formatFlowStepText — stepseq 제외).
  /** 흐름도 한 회차분을 원본 표와 같은 열 구성의 표 데이터로 만든다. */
  const buildFlowTable = (d: any): DiffTable | null => {
    const rows: FlowChartRow[] = d?.flow_chart ?? [];
    if (!Array.isArray(rows) || rows.length === 0) return null;
    return {
      headers: [t('request.flow_line'), t('request.flow_partid'), t('request.flow_process_id'), 'Step'],
      rows: rows.map((r) => [
        r.location ?? '',
        r.product_name ?? '',
        r.process_id ?? '',
        formatFlowStepText(r),
      ]),
    };
  };

  /**
   * 흐름도 이력 모달 — 행 단위가 아니라 표 전체를 구간별로 쌓아 보여준다.
   * 흐름도는 행 추가·삭제가 잦아, 행끼리 짝지어 비교하면 늘고 준 것을 놓친다.
   */
  const renderFlowHistory = (): React.ReactNode => {
    if (!hasRounds) return null;
    const sections = historyMode
      ? roundSnaps.map((r) => ({ label: r.label, timestamp: r.timestamp, table: buildFlowTable(r.detail), tone: 'neutral' as const }))
      : [
          { label: t('request.before_label'), timestamp: prevSnap?.timestamp ?? null, table: buildFlowTable(prevSnap?.detail), tone: 'before' as const },
          { label: t('request.after_label'), timestamp: null, table: buildFlowTable(detail), tone: 'after' as const },
        ];
    return (
      <Modal isOpen onClose={() => setFlowHistOpen(false)} title={t('request.field_change_history', { label: t('request.flow_chart') })}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {sections.map((s, si) => {
            // 진행 중에는 서로를(전↔후), 이력 조회에서는 직전 회차를 비교 대상으로 삼는다.
            const other = historyMode
              ? (si > 0 ? sections[si - 1].table : null)
              : sections[si === 0 ? 1 : 0].table;
            const headColor = s.tone === 'before' ? '#dc3545' : s.tone === 'after' ? '#155724' : 'var(--text-muted)';
            return (
              <div key={s.label}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: headColor, marginBottom: 6 }}>
                  {s.label}
                  {historyMode && <span style={{ fontWeight: 400, marginLeft: 8, color: 'var(--text-muted)' }}>{fmtRoundTime(s.timestamp)}</span>}
                </div>
                {s.table
                  ? <DiffMiniTable table={s.table} other={other} tone={s.tone} />
                  : <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('request.value_none')}</span>}
              </div>
            );
          })}
        </div>
      </Modal>
    );
  };

  /**
   * 블록(엠샷/생산정보/Final) 이력 모달 — 모드에 따라 회차별 표와 변경 전/후 표가 갈린다.
   * 두 표 모두 같은 빌더를 쓰므로 항목 라벨·순서는 어느 쪽에서나 동일하다.
   */
  const renderGroupHistory = (title: string, build: GroupBuilder, onClose: () => void): React.ReactNode => {
    if (!hasRounds) return null;
    return historyMode
      ? <FieldGroupRoundHistoryModal title={title} rounds={roundSnaps} build={build} onClose={onClose} />
      : <FieldGroupHistoryModal title={title} rows={toDiffRows(prevSnap?.detail, detail, build, t)} onClose={onClose} />;
  };

  // claude 수정 (2026-10-20): 이력 추적이 없던 항목(Inter·MAP 삭제 이유·ADI CD 스텝/적용 대상·병합 결과)에 이력 추가(any → 구체 타입).
  const [interHistOpen, setInterHistOpen] = useState(false);
  const [mapReasonHistOpen, setMapReasonHistOpen] = useState(false);
  const [adiTargetsHistOpen, setAdiTargetsHistOpen] = useState(false);
  const [adiStepsHistOpen, setAdiStepsHistOpen] = useState(false);
  const [mergeHistOpen, setMergeHistOpen] = useState(false);

  /** Inter(3번) — 화면 표시 문구 그대로. YES 가 아니면 빈 값(화면은 회색 '없음'). */
  const buildInterValue = (d: Partial<DetailFormState>): string => {
    if (d.inter !== 'YES') return '';
    const parts = d.in_apply
      ? [
          t('approval.inter_applied'),
          d.in_apply === 'O' ? t('request.in_apply_o') : t('request.in_apply_x'),
          d.inter_select ? t(`request.map_opt_inter_${d.inter_select}` as never) : null,
        ]
      : [
          t('approval.inter_applied'),
          d.inter_xs === '적용' ? t('approval.inter_xs_applied') : null,
          d.inter_ys === '적용' ? t('approval.inter_ys_applied') : null,
        ];
    return parts.filter(Boolean).join(' / ');
  };
  const buildMapReasonText = (d: Partial<DetailFormState> | undefined): string => htmlToText(d?.map_change_reason);
  // claude 수정 (2026-12-18): 특이사항이 HTML(이미지 첨부)이 되어 이력에서는 서식을 뺀 글자로 비교·표시한다(옛 일반 글은 그대로).
  const buildPurposeNoteText = (d: Partial<DetailFormState> | undefined): string => richNoteToText(d?.change_purpose_note);
  const buildAdiTargets = (d: Partial<DetailFormState> | undefined): DiffTable | null => buildAdiCdTargetsTable(d, t);
  const buildAdiSteps = (d: Partial<DetailFormState> | undefined): DiffTable | null => buildAdiCdStepsTable(d, t);
  const buildMergePairs = (d: Partial<DetailFormState> | undefined): DiffTable | null => buildMergePairsTable(d?.merge_pairs, d?.merge_ref_mode === MERGE_REF_MODE_NONE, t);

  const interChanged = isValueChanged(buildInterValue);
  const adiTargetsChanged = isValueChanged((d) => tableSig(buildAdiTargets(d)));
  const adiStepsChanged = isValueChanged((d) => tableSig(buildAdiSteps(d)));
  const mergeChanged = isValueChanged((d) => tableSig(buildMergePairs(d)));

  /**
   * 표 블록(ADI CD 스텝·적용 대상, 병합 결과) 이력 모달 — 흐름도 이력(renderFlowHistory)과 같은 방식으로
   * 표 전체를 구간별로 쌓는다. 진행 중은 변경 전/후, 이력 조회는 회차별.
   */
  const renderTableBlockHistory = (label: string, build: (d: Partial<DetailFormState> | undefined) => DiffTable | null, onClose: () => void): React.ReactNode => {
    if (!hasRounds) return null;
    const sections = historyMode
      ? roundSnaps.map((r) => ({ label: r.label, timestamp: r.timestamp, table: build(r.detail), tone: 'neutral' as const }))
      : [
          { label: t('request.before_label'), timestamp: prevSnap?.timestamp ?? null, table: build(prevSnap?.detail), tone: 'before' as const },
          { label: t('request.after_label'), timestamp: null, table: build(detail), tone: 'after' as const },
        ];
    return (
      <Modal isOpen onClose={onClose} title={t('request.field_change_history', { label })}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {sections.map((s, si) => {
            const other = historyMode
              ? (si > 0 ? sections[si - 1].table : null)
              : sections[si === 0 ? 1 : 0].table;
            const headColor = s.tone === 'before' ? '#dc3545' : s.tone === 'after' ? '#155724' : 'var(--text-muted)';
            return (
              <div key={s.label} style={{ overflowX: 'auto' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: headColor, marginBottom: 6 }}>
                  {s.label}
                  {historyMode && <span style={{ fontWeight: 400, marginLeft: 8, color: 'var(--text-muted)' }}>{fmtRoundTime(s.timestamp)}</span>}
                </div>
                {s.table
                  ? <DiffMiniTable table={s.table} other={other} tone={s.tone} />
                  : <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('request.value_none')}</span>}
              </div>
            );
          })}
        </div>
      </Modal>
    );
  };

  /** 카드 우상단 '이력 확인' 버튼(흐름도 카드와 같은 모양). */
  const cardHistBtnStyle: React.CSSProperties = {
    position: 'absolute', top: 10, right: 12, background: 'none', border: 'none', cursor: 'pointer',
    color: '#dc3545', fontSize: '0.68rem', fontWeight: 700, padding: 0, zIndex: 1,
  };

  // claude 수정 (2026-10-20): (any → 구체 타입) 탭별 '모든 이력 확인' — 탭마다 비교할 항목·표를 정의한다. 값 생성기는 각 탭의
  // '이력 확인'과 같은 함수를 쓴다. 화면 표시 조건(MAP 목적 등)과 무관하게 저장값이 바뀌었으면 모두 보여준다.
  const [allHistTab, setAllHistTab] = useState<AllHistoryTabKey | null>(null);

  const textItem = (labelKey: string, value: string): DiffItem => ({ label: t(labelKey as never), value });
  const tableItem = (labelKey: string, table: DiffTable | null): DiffItem => ({ label: t(labelKey as never), value: tableSig(table), kind: 'table', table });
  const buildMapOptionValue = (d: Partial<DetailFormState> | undefined): string => MAP_OPTION_HISTORY_KEYS
    .filter(([k]) => d?.[k] === MAP_OPTION_ACTIVE)
    .map(([, labelKey]) => t(labelKey as never))
    .join(', ');

  const allHistSpecs: Record<AllHistoryTabKey, TabHistorySpec> = {
    detail: {
      title: t('request.section_detail'),
      items: (d) => [
        textItem('request.request_purpose', buildPurposeValue(d ?? {})),
        textItem('request.line', fmtDiffVal(d?.line)),
        textItem('request.process_selection', fmtDiffVal(d?.process_selection)),
        textItem('request.partid_selection', fmtDiffVal(d?.partid_selection)),
        textItem('request.process_id', fmtDiffVal(d?.process_id)),
        textItem('request.customer_name', fmtDiffVal(d?.customer_name)),
        // claude 수정 (2026-11-30): '모든 이력 확인' 비교에 '모델명' 추가
        textItem('request.model_name', fmtDiffVal(d?.model_name)),
        textItem('request.customer_requirement', fmtDiffVal(d?.customer_requirement)),
        textItem('request.bb_status', buildBbValue(d ?? {})),
        textItem('request.change_purpose_note', buildPurposeNoteText(d)),
        textItem('request.product_manager', fmtDiffVal(d?.product_manager)),
        textItem('request.mshot_change_cc_label', fmtCcStatus(d?.mshot_change_cc, t)),
        tableItem('request.adi_cd_targets_title', buildAdiTargets(d)),
        tableItem('request.adi_cd_section_title', buildAdiSteps(d)),
        tableItem('request.flow_chart', buildFlowTable(d)),
        tableItem('request.ba_result_title', buildMergePairs(d)),
      ],
    },
    r: {
      // claude 수정 (2026-10-26): '모든 이력 확인' 창 제목을 탭 이름과 같은 'MAP 정보'로(agent_R 전용 탭으로 보이지 않게)
      title: t('request.section_map'),
      items: (d) => [
        textItem('request.map_type', fmtDiffVal(d?.map_type)),
        textItem('request.source_line', fmtDiffVal(d?.source_line)),
        textItem('request.source_partid_selection', fmtDiffVal(d?.source_partid)),
        textItem('request.map_change_reason_delete', buildMapReasonText(d)),
        textItem('request.map', buildMapValue(d ?? {})),
        textItem('request.ea_change', buildEaValue(d ?? {})),
        ...buildMshotItems(d, t),
        ...buildProdcItems(d, t),
        ...buildFinalItems(d, t),
        textItem('request.map_opt_inter', buildInterValue(d ?? {})),
        textItem('request.map_option_title', buildMapOptionValue(d)),
      ],
    },
    // claude 수정 (2026-10-21): J/O 는 표 재조회(id 전부 바뀜) 시 내용으로 짝짓는다 — 뼈찜은 위치 폴백 유지.
    jayer: { title: t('request.job_li'), rows: { pick: (r) => r.jayerRows, defs: JAYER_DIFF_FIELDS, matchKeys: LAYER_ROW_MATCH_KEYS } },
    oayer: {
      title: t('request.ovl_li'),
      rows: { pick: (r) => r.oayerRows, defs: OAYER_DIFF_FIELDS, matchKeys: LAYER_ROW_MATCH_KEYS },
      items: (d) => [
        textItem('request.partial_shot', fmtDiffVal(d?.partial_shot)),
        textItem('request.tbvtlv_thickness', fmtDiffVal(d?.tbvtlv_thickness)),
        tableItem('request.tbvtlv', buildTbvtlvTable(d?.tbvtlv_entries, t)),
      ],
    },
    extra: { title: t('request.extra_li'), rows: { pick: (r) => r.extraRows, defs: EXTRA_DIFF_FIELDS, matchKeys: LAYER_ROW_MATCH_KEYS } },
    bb: { title: t('request.bb_li'), rows: { pick: (r) => r.bbRows, defs: BB_DIFF_FIELDS } },
    // claude 수정 (2026-12-07): '공정' 탭 — 적용된 Map Option 회차 기록(processRoundSnaps)을 회차끼리 비교한다
    process: { title: t('request.section_process'), items: (_d, r) => [textItem('request.applied_map_option_title', r.appliedMapOption ?? '')] },
    etc: { title: t('request.section_etc') },
  };

  /** 탭 export 버튼 바로 옆에 두는 '모든 이력 확인' 버튼 — 회차 수와 무관하게 항상 보인다. */
  const allHistBtn = (key: AllHistoryTabKey): React.ReactNode => (
    <button type="button" onClick={() => setAllHistTab(key)} className="btn btn-secondary btn-sm" style={{ fontSize: '0.75rem', padding: '2px 10px' }}>
      🕘 {t('request.all_history_btn')}
    </button>
  );

// claude 수정 (2026-12-22): dot — 탭 이름 옆 상태 점(ACS check 필요 빨강 / 완료 초록)
type Page = { label: string; content: React.ReactNode; key?: string; dot?: 'open' | 'done' };
  const pages: Page[] = [
    {
      label: t('request.section_detail'),
      content: (
        <div ref={detailTabRef}>
          {PLBasicSection}

          <div style={cardStyle}>
            <div style={{ ...sectionTitle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{t('approval.section_basic')}</span>
              {/* claude 수정 (2026-10-19): export 옆에 '모든 이력 확인' 버튼 추가(탭 6곳 공통). */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button onClick={exportDetail} className="btn btn-secondary btn-sm" style={{ fontSize: '0.75rem', padding: '2px 10px' }}>📊 {t('request.export_btn')}</button>
                {allHistBtn('detail')}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {basicRow.map((item) => (
                <Chip key={item.label} label={item.label} value={item.value} changed={item.changed} fieldKey={item.fieldKey} buildValue={item.buildValue} />
              ))}
            </div>
            {/* claude 수정 (2026-11-30): '모델명' 칩 추가 — 고객/업체명 1 : 모델명 1 : 요구 사항 2 (입력 화면과 같은 비율) */}
            {(detail.customer_name || detail.model_name || detail.customer_requirement) && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                {detail.customer_name && (
                  <Chip
                    label={t('request.customer_name')}
                    value={detail.customer_name}
                    // 고객/업체명 하나만 있으면 전체 폭 + 텍스트 가운데로 표시
                    style={detail.model_name || detail.customer_requirement ? undefined : { ...chipFull, textAlign: 'center' }}
                    changed={changedFields.has('customer_name')}
                    fieldKey="customer_name"
                  />
                )}
                {detail.model_name && (
                  <Chip label={t('request.model_name')} value={detail.model_name} changed={changedFields.has('model_name')} fieldKey="model_name" />
                )}
                {detail.customer_requirement && (
                  <Chip label={t('request.customer_requirement')} value={detail.customer_requirement} style={chipWide} changed={changedFields.has('customer_requirement')} fieldKey="customer_requirement" />
                )}
              </div>
            )}
          </div>

          {/* ADI CD 변경 전용 카드 — '기본 정보' 바로 아래(2026-08-21). 요청 목적이 'ADI CD 변경'일 때만
              보인다 — 과거 '기타 목적 > ADI CD 변경'으로 저장된 레거시 문서는 adi_cd_before/after 값이
              남아 있어도 더 이상 여기 나타나지 않는다(저장값 자체는 그대로, 표시 조건만 좁힌 것). */}
          {/* claude 수정 (2026-10-19): ADI CD 적용 대상·스텝 카드에 변경 강조 + '이력 확인' 추가. */}
          {isAdiCdChange && (detail.adi_cd_extra_targets ?? []).length > 0 && (
            <div style={{ ...cardStyle, position: 'relative', ...(adiTargetsChanged ? { border: '2px solid #dc3545' } : {}) }}>
              {adiTargetsChanged && hasRounds && (
                <button onClick={() => setAdiTargetsHistOpen(true)} style={cardHistBtnStyle}>{t('request.history_check_btn')}</button>
              )}
              {adiTargetsHistOpen && renderTableBlockHistory(t('request.adi_cd_targets_title'), buildAdiTargets, () => setAdiTargetsHistOpen(false))}
              <div style={sectionTitle}>{t('request.adi_cd_targets_title')}</div>
              <AdiCdTargetsCell
                combo={detail.process_selection ?? ''}
                targets={buildAdiCdTargets(detail)}
              />
            </div>
          )}

          {isAdiCdChange && ((detail.adi_cd_before ?? []).some((r) => r.unregistered || r.step_id.trim() || r.step_desc.trim())
            || (detail.adi_cd_after ?? []).some((r) => r.unregistered || r.step_id.trim() || r.step_desc.trim())) && (
            <div style={{ ...cardStyle, position: 'relative', ...(adiStepsChanged ? { border: '2px solid #dc3545' } : {}) }}>
              {adiStepsChanged && hasRounds && (
                <button onClick={() => setAdiStepsHistOpen(true)} style={cardHistBtnStyle}>{t('request.history_check_btn')}</button>
              )}
              {adiStepsHistOpen && renderTableBlockHistory(t('request.adi_cd_section_title'), buildAdiSteps, () => setAdiStepsHistOpen(false))}
              <div style={sectionTitle}>{t('request.adi_cd_section_title')}</div>
              <AdiCdStepsTable
                before={detail.adi_cd_before ?? []}
                after={detail.adi_cd_after ?? []}
              />
            </div>
          )}

          <div style={cardStyle}>
            <div style={sectionTitle}>{t('approval.section_detail')}</div>

            {/* 원본 라인/Part ID는 MAP 정보 섹션(CLONE)에서만 표시한다. */}

            {(isJ || isE || isO || isP) && detail.bb_zone && (() => {
              const bbValue = buildBbValue(detail);
              const bbChanged = changedFields.has('bb_zone') || changedFields.has('bb_entries');
              return (
                <div style={rowStyle}>
                  <Chip label={t('request.bb_status')} value={bbValue} style={chipWide} changed={bbChanged} buildValue={buildBbValue} />
                </div>
              );
            })()}

            {/* claude 수정 (2026-12-18): 특이사항이 RichTextEditor HTML 이 되어 빈 태그만 있으면 숨기고, 이미지·서식은 HTML 로 렌더.
                이력 확인은 서식을 뺀 글자(buildPurposeNoteText)로 비교한다. 옛 일반 글은 기존처럼 글자 그대로. */}
            {hasRichNoteContent(detail.change_purpose_note) && (
              <div style={rowStyle}>
                <Chip label={t('request.change_purpose_note')} value={detail.change_purpose_note} style={chipFull} changed={changedFields.has('change_purpose_note')} buildValue={buildPurposeNoteText} richHtml={isRichHtml(detail.change_purpose_note)} />
              </div>
            )}

            {detail.product_manager && (
              <div style={rowStyle}>
                <Chip label={t('request.product_manager')} value={detail.product_manager} style={chipWide} changed={changedFields.has('product_manager')} fieldKey="product_manager" />
              </div>
            )}

            {/* CC 적용 여부 — (2026-10) '기타' 탭에서 옮겨왔다. 값이 비어 있어도 회색 "없음"으로 표시한다. */}
            {(isR || isO || isP) && !isAdiCdChange && (
              <div style={rowStyle}>
                {fmtCcStatus(detail.mshot_change_cc, t) ? (
                  <Chip
                    label={t('request.mshot_change_cc_label')}
                    value={fmtCcStatus(detail.mshot_change_cc, t)}
                    style={chipWide}
                    changed={changedFields.has('mshot_change_cc')}
                    fieldKey="mshot_change_cc"
                    buildValue={(d) => fmtCcStatus(d?.mshot_change_cc, t)}
                  />
                ) : (
                  <PlaceholderChip label={t('request.mshot_change_cc_label')} style={chipWide} />
                )}
              </div>
            )}

          </div>

          {showFlowChart && (detail.flow_chart?.length ?? 0) > 0 && (
            <div style={{ ...cardStyle, position: 'relative', ...(flowChanged ? { border: '2px solid #dc3545' } : {}) }}>
              {flowChanged && hasRounds && (
                <button
                  onClick={() => setFlowHistOpen(true)}
                  style={{ position: 'absolute', top: 10, right: 12, background: 'none', border: 'none', cursor: 'pointer', color: '#dc3545', fontSize: '0.68rem', fontWeight: 700, padding: 0, zIndex: 1 }}
                >
                  {t('request.history_check_btn')}
                </button>
              )}
              {flowHistOpen && renderFlowHistory()}
              <div style={sectionTitle}>{t('request.flow_chart')}</div>
              <FlowChartTable
                rows={detail.flow_chart ?? []}
                currentLine={detail.line ?? ''}
                currentPartidSelection={detail.partid_selection ?? ''}
                currentProcessId={detail.process_id ?? ''}
              />
            </div>
          )}

          {/* claude 수정 (2026-10-19): 병합 결과 카드에 변경 강조 + '이력 확인' 추가. */}
          {(detail.merge_pairs?.length ?? 0) > 0 && (
            <div style={{ ...cardStyle, position: 'relative', ...(mergeChanged ? { border: '2px solid #dc3545' } : {}) }}>
              {mergeChanged && hasRounds && (
                <button onClick={() => setMergeHistOpen(true)} style={cardHistBtnStyle}>{t('request.history_check_btn')}</button>
              )}
              {mergeHistOpen && renderTableBlockHistory(t('request.ba_result_title'), buildMergePairs, () => setMergeHistOpen(false))}
              <div style={sectionTitle}>
                {t('request.ba_result_title')}
                <span style={{ marginLeft: 8, fontSize: '0.76rem', fontWeight: 400, color: 'var(--text-muted)' }}>
                  ({t('request.ba_detail_note')})
                </span>
              </div>
              <MergePairsTable pairs={detail.merge_pairs ?? []} manualOnly={detail.merge_ref_mode === 'none'} />
            </div>
          )}


          {doc.reference_materials && (
            <div style={cardStyle}>
              <div style={sectionTitle}>{t('request.submit_note_label')}</div>
              <div style={{ whiteSpace: 'pre-wrap', color: 'var(--text-primary)', fontSize: '0.9rem', lineHeight: 1.6 }}>
                {doc.reference_materials}
              </div>
            </div>
          )}
        </div>
      ),
    },
  ];

  // R·기타 탭은 모든 문서에 똑같이 보인다(탭 번호가 문서마다 달라지지 않게). ADI CD 변경은 StepMap 을
  // 작성하지 않아 map_change/ea_change 등이 기본값('변경 없음' 류)으로 남아 있으므로, 그 값을 보여주지
  // 않고 두 탭 모두 안내 문구(request.tab_adi_cd_not_applicable)만 보여준다.
  const showMap = isR || isO || isP;
  const adiCdNotice = (
    <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{t('request.tab_adi_cd_not_applicable')}</div>
  );

  // 전체 export(부모 컴포넌트의 제목 옆 버튼)가 쓰는 캡처 핸들 — 상세 정보 탭(0번)과
  // R 탭(1번)을 차례로 전체화면 전환→캡처하고, 호출 전 탭·전체화면
  // 상태로 되돌린다.
  useImperativeHandle(ref, () => ({
    captureAllScreenshots: async (): Promise<ExportAllScreenshots> => {
      const originalPageIdx = pageIdx;
      const wasFullscreen = isFullscreen;
      if (!wasFullscreen) flushSync(() => setIsFullscreen(true));

      flushSync(() => setPageIdx(0));
      const detailShot = await captureNode(detailTabRef.current);

      let mapShot: ScreenshotCapture | null = null;
      if (showMap) {
        flushSync(() => setPageIdx(1));
        mapShot = await captureNode(mapTabRef.current);
      }

      // claude 수정 (2026-12-07): '공정' 탭도 캡처한다(기타 탭 바로 앞 — 탭 순서대로)
      let processShot: ScreenshotCapture | null = null;
      const processIdx = pages.findIndex((page) => page.key === PROCESS_PAGE_KEY);
      if (processIdx >= 0) {
        flushSync(() => setPageIdx(processIdx));
        processShot = await captureNode(processTabRef.current);
      }

      let etcShot: ScreenshotCapture | null = null;
      // 기타 탭 위치는 탭 목록에서 key 로 찾는다(탭 순서가 바뀌어도 인덱스를 하드코딩하지 않는다).
      const etcIdx = pages.findIndex((page) => page.key === ETC_PAGE_KEY);
      if (etcIdx >= 0) {
        flushSync(() => setPageIdx(etcIdx));
        etcShot = await captureNode(etcTabRef.current);
      }

      // claude 수정 (2026-11-13): 결재 이력 증빙용으로 결재 경로 탭(전 회차)도 캡처한다
      let routeShot: ScreenshotCapture | null = null;
      const routeIdx = pages.findIndex((page) => page.key === ROUTE_PAGE_KEY);
      if (routeIdx >= 0) {
        flushSync(() => setPageIdx(routeIdx));
        routeShot = await captureNode(routeTabRef.current);
      }

      flushSync(() => setPageIdx(originalPageIdx));
      if (!wasFullscreen) flushSync(() => setIsFullscreen(false));

      return { detail: detailShot, map: mapShot, process: processShot, etc: etcShot, route: routeShot };
    },
    openExtraTab: () => setPageIdx(pages.findIndex((page) => page.key === EXTRA_PAGE_KEY)),
  }));

  if (showMap) {
    pages.push({
      // claude 수정 (2026-10-26): 탭 이름 'R' → 'MAP 정보'(agent_R 부담 완화). 탭 안 카드 제목은 R 담당 항목 묶음이라 'R' 유지
      label: t('request.section_map'),
      content: isAdiCdChange ? (
        <div style={cardStyle} ref={mapTabRef}>
          <div style={{ ...sectionTitle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>🗺️ {t('request.section_map_r')}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button onClick={exportMap} className="btn btn-secondary btn-sm" style={{ fontSize: '0.75rem', padding: '2px 10px' }}>📊 {t('request.export_btn')}</button>
              {allHistBtn('r')}
            </div>
          </div>
          {adiCdNotice}
        </div>
      ) : (
        <div style={cardStyle} ref={mapTabRef}>
          <div style={{ ...sectionTitle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>🗺️ {t('request.section_map_r')}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button onClick={exportMap} className="btn btn-secondary btn-sm" style={{ fontSize: '0.75rem', padding: '2px 10px' }}>📊 {t('request.export_btn')}</button>
              {allHistBtn('r')}
            </div>
          </div>

          {detail.map_type && (
            <div style={rowStyle}>
              <Chip label={t('request.map_type')} value={detail.map_type} changed={changedFields.has('map_type')} fieldKey="map_type" />
              {isMapRegisteredDetail && detail.source_line && (
                <Chip label={t('request.source_line')} value={detail.source_line} changed={changedFields.has('source_line')} fieldKey="source_line" />
              )}
              {isMapRegisteredDetail && detail.source_partid && (
                <Chip label={t('request.source_partid_selection')} value={detail.source_partid} changed={changedFields.has('source_partid')} fieldKey="source_partid" />
              )}
            </div>
          )}

          {/* MAP 삭제 이유 — 작성 화면과 동일하게 이 모드에서는 이것만 있으면 된다.
              (2026-08) '수정'이 없어지면서 라벨도 작성 화면과 같은 'MAP 삭제 이유' 하나가 됐다.
              본문은 RichTextEditor 가 만든 HTML 이라 공지·가이드·VOC 와 같은 방식으로 렌더한다. */}
          {isMapDeleteEditType(detail.map_type) && (
            <div style={{ marginTop: 10 }}>
              {/* claude 수정 (2026-10-19): 빨간 테두리만 뜨고 눌러볼 수 없던 MAP 삭제 이유에 '이력 확인' 추가(서식을 뺀 글자로 비교). */}
              <div style={{ fontWeight: 600, fontSize: '0.85rem', marginBottom: 6, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{t('request.map_change_reason_delete')}</span>
                {changedFields.has('map_change_reason') && hasRounds && (
                  <button onClick={() => setMapReasonHistOpen(true)} style={{ ...cardHistBtnStyle, position: 'static' }}>{t('request.history_check_btn')}</button>
                )}
              </div>
              {mapReasonHistOpen && (
                <FieldHistoryModal
                  label={t('request.map_change_reason_delete')}
                  currentValue={buildMapReasonText(detail)}
                  buildValue={buildMapReasonText}
                  onClose={() => setMapReasonHistOpen(false)}
                />
              )}
              {/* claude 수정 (2026-10-23): 에디터로 넣은 표가 보이도록 공통 표 스타일 클래스 추가 */}
              {/* claude 수정 (2026-11-20): 저장형 XSS(B-26) 방어 — 에디터 스키마로 정화한 HTML 만 렌더 */}
              {detail.map_change_reason ? (
                <div
                  className="rich-table-render"
                  style={{
                    border: changedFields.has('map_change_reason') ? '2px solid var(--danger)' : '1px solid var(--border)',
                    borderRadius: 6, padding: '10px 12px', maxHeight: 840, overflowY: 'auto',
                    background: 'var(--bg-secondary)', fontSize: '0.86rem', lineHeight: 1.6,
                  }}
                  dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(detail.map_change_reason) }}
                />
              ) : (
                <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>-</span>
              )}
            </div>
          )}

          {/* MAP 삭제 모드는 이 아래 항목들을 작성 화면에서부터 숨긴다 — 저장된 값은
              INITIAL_DETAIL 기본값('변경 없음'/'No'/'없음' 등)일 뿐이라 상세에서도 함께 숨긴다. */}
          {/* claude 수정 (2026-10-27): CLONE/EXISTING 도 같은 칩 줄을 쓴다 — 기본값이면 회색 "없음",
              아니면 NEW 와 같은 칩 + 잠금 항목 경고(오류로 저장된 값이 가려지지 않게) */}
          {!isMapDeleteEditType(detail.map_type) && (isR || isO || isJ || isP) && (isMapRegisteredDetail || detail.map_change || (detail as any).map_change_top || detail.ea_change) && (
            <div style={rowStyle}>
              {(isR || isO || isP) && mapLockedNone && <PlaceholderChip label={t('request.map')} style={chipWide} />}
              {(isR || isO || isP) && !mapLockedNone && (() => {
                // 리전별로 '변경 없음/있음'을 함께 표기한다(둘 다 '변경 없음'이어도 칩을 띄운다).
                const isProdcMap = isProdc && !!(detail.map_change_top || detail.map_change_bottom
                  || detail.map_value_x_top || detail.map_value_x_bottom);
                const isPlainMap = !isProdc && !!detail.map_change;
                if (!isProdcMap && !isPlainMap) return null;
                const mapChanged = (isProdcMap
                  ? ['map_change_top','map_value_x_top','map_value_y_top','map_change_bottom','map_value_x_bottom','map_value_y_bottom','map_reason']
                  : ['map_change','map_value_x','map_value_y','map_reason']
                ).some(k => changedFields.has(k));
                // 숫자 강조는 회차 간 변경 여부(mapChanged)가 아니라, 리전별 값이거나
                // '변경 있음'을 직접 선택한 경우에만 켠다 — '변경 없음'인데 잔여 값이
                // 남아 있는 경우까지 강조되는 것을 막기 위함이다.
                const mapHighlight = isProdcMap || detail.map_change !== MAP_NO_CHANGE;
                return <Chip label={t('request.map')} value={buildMapValue(detail)} style={chipWide} changed={mapChanged} buildValue={buildMapValue} highlightNumbers={mapHighlight} lockedWarning={isMapRegisteredDetail} />;
              })()}
              {(isR || isO || isP) && eaLockedNone && <PlaceholderChip label={t('request.ea_change')} style={chipWide} />}
              {(isR || isO || isP) && !eaLockedNone && detail.ea_change && (() => {
                // 합의자 미지정 사유는 칩에 함께 보이므로 사유만 바뀌어도 변경으로 본다.
                // changedFields(JSON 비교)는 구버전 스냅샷의 undefined ↔ '' 를 변경으로 잡으므로 정규화해 따로 비교한다.
                const eaNoneReasonChanged = historyMode
                  ? roundSnaps.some((r, i) => i > 0 && eaNoneReasonOf(r.detail) !== eaNoneReasonOf(roundSnaps[i - 1].detail))
                  : (!!prevSnap && eaNoneReasonOf(detail) !== eaNoneReasonOf(prevSnap.detail));
                const eaChanged = changedFields.has('ea_change') || changedFields.has('ea_value') || eaNoneReasonChanged;
                // '변경 있음'을 선택한 경우에만 강조 — '변경 없음'에 잔여 ea_value가 남아 있어도
                // 강조하지 않는다(위 지도 편차와 동일한 이유).
                const eaHighlight = detail.ea_change !== MAP_NO_CHANGE;
                return (
                  <Chip label={t('request.ea_change')} value={buildEaValue(detail)} style={chipWide} changed={eaChanged} buildValue={buildEaValue} highlightNumbers={eaHighlight} lockedWarning={isMapRegisteredDetail} />
                );
              })()}
            </div>
          )}

          {/* X표시 변경 여부 — 상신 시점에 선택된 값을 그대로 보여준다. CC 적용 여부(mshot_change_cc)는
              '의뢰 상세' 탭의 상세 정보 카드에서 보여준다.
              (2026-09) 이전에는 CLONE/EXISTING 한정으로 api_maptable 을 실시간 재조회해 드리프트를
              감지·강조했으나, 이제는 그 기능을 폐지하고 다른 필드(map_change 등)와 동일하게
              회차별 상신 값만 비교한다(changedFields/buildMshotItems 공용 로직). */}
          {/* claude 수정 (2026-10-27): CLONE/EXISTING 은 값이 비어 있어도(기본값) 다른 잠금 항목처럼 카드를 그려 회색 "없음"을 보인다 */}
          {!isMapDeleteEditType(detail.map_type) && (isR || isO || isP) && (detail.mshot_change || isMapRegisteredDetail) && (() => {
            const mshotChanged = changedFields.has('mshot_change') || changedFields.has('mshot_image_copy') || changedFields.has('mshot_image_copy_top') || changedFields.has('mshot_image_copy_bottom');
            const imgStyle: React.CSSProperties = { maxWidth: '600px', maxHeight: '420px', borderRadius: '4px', border: '1px solid #ddd', marginTop: '8px', cursor: 'zoom-in' };
            const renderMshotImg = (src: string, alt: string) => (
              <div style={{ position: 'relative', display: 'inline-block' }}>
                <img src={src} alt={alt} style={imgStyle} onClick={() => setZoomedImage(src)} />
                <button
                  type="button"
                  onClick={() => setZoomedImage(src)}
                  aria-label={t('request.mshot_image_zoom_btn')}
                  title={t('request.mshot_image_zoom_btn')}
                  style={{
                    position: 'absolute', right: 6, bottom: 14, width: 28, height: 28,
                    borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,0.55)', color: '#fff',
                    cursor: 'pointer', fontSize: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  🔍
                </button>
              </div>
            );
            return (
              <div style={rowStyle}>
                <div style={{ ...chipBase, display: 'flex', gap: 0, textAlign: 'left', flex: '1 1 auto', minWidth: 200, position: 'relative', ...(mshotChanged ? { border: '2px solid #dc3545' } : {}) }}>
                  {mshotChanged && (
                    <button
                      onClick={() => setMshotHistOpen(true)}
                      style={{ position: 'absolute', top: 6, right: 8, background: 'none', border: 'none', cursor: 'pointer', color: '#dc3545', fontSize: '0.68rem', fontWeight: 700, padding: 0, zIndex: 1 }}
                    >
                      {t('request.history_check_btn')}
                    </button>
                  )}
                  {mshotHistOpen && (
                    renderGroupHistory(t('request.mshot_history_title'), buildMshotItems, () => setMshotHistOpen(false))
                  )}
                  <div style={{ flex: '0 0 auto', paddingRight: 12, borderRight: '1px solid var(--border)', marginRight: 12 }}>
                    {/* claude 수정 (2026-10-27): CLONE/EXISTING — X표시가 기본값('없음'·이미지 없음)이면 다른 잠금 항목과 같은
                        회색 "없음", 아니면 저장값 + 잠금 항목 경고 */}
                    <div style={fieldLabel}>{t('request.mshot_change_status')}{mshotLockedWarn && lockedValueMark}</div>
                    <div style={fieldValue}>
                      {mshotLockedNone
                        ? <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('request.value_none')}</span>
                        : detail.mshot_change}
                    </div>
                  </div>
                  {mshotIsDelete && (
                    <div style={{ flex: 1 }}>
                      <div style={{ ...fieldLabel, color: '#dc3545' }}>{t('approval.mshot_delete_notice')}</div>
                      <div style={{ ...fieldValue, color: '#dc3545' }}>{t('approval.mshot_delete_desc')}</div>
                    </div>
                  )}
                  {mshotHasDetail && !isProdc && detail.mshot_image_copy && (
                    <div style={{ flex: 1 }}>
                      <div style={fieldLabel}>{t('request.mshot_change_image_attach_area')}</div>
                      {renderMshotImg(`/media/${detail.mshot_image_copy}`, 'attached')}
                    </div>
                  )}
                  {mshotHasDetail && isProdc && (detail.mshot_image_copy_top || detail.mshot_image_copy_bottom) && (
                    <div style={{ flex: 1, display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                      {detail.mshot_image_copy_top && (
                        <div>
                          <div style={fieldLabel}>{t('request.mshot_change_image_attach_area')} — {t('request.prodc_top')}</div>
                          {renderMshotImg(`/media/${detail.mshot_image_copy_top}`, 'top')}
                        </div>
                      )}
                      {detail.mshot_image_copy_bottom && (
                        <div>
                          <div style={fieldLabel}>{t('request.mshot_change_image_attach_area')} — {t('request.prodc_bottom')}</div>
                          {renderMshotImg(`/media/${detail.mshot_image_copy_bottom}`, 'bottom')}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* claude 수정 (2026-11-10): '숫자 확인 필수' — '해당 있음'(또는 사진이 있는 문서)이면 X표시 카드 아래에 모든 결재 경로에서
              [해당 여부 · 숫자 확인 값 · 첨부 사진]을 보여준다 */}
          {!isMapDeleteEditType(detail.map_type)
            && (detail.num_check === NUM_CHECK_APPLIES || (Array.isArray(detail.num_check_images) && detail.num_check_images.length > 0)) && (
            <div style={rowStyle}>
              <div style={{ ...chipBase, textAlign: 'left', flex: '1 1 auto', minWidth: 200 }}>
                <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap', marginBottom: '4px' }}>
                  <div>
                    <div style={fieldLabel}>{t('request.num_check_title')}</div>
                    <div style={fieldValue}>
                      {detail.num_check === NUM_CHECK_APPLIES ? t('request.num_check_applies') : t('request.num_check_none')}
                    </div>
                  </div>
                  <div>
                    <div style={fieldLabel}>{t('request.num_check_value')}</div>
                    {/* claude 수정 (2026-11-11): 저장값 '13 이상'/'9 이하'를 i18n 문구로 표시(숫자 포함, 형식이 다르면 저장값 그대로) */}
                    <div style={fieldValue}>{formatNumCheckValue(t, detail.num_check_value) || '-'}</div>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${NUM_CHECK_IMG_COLUMNS}, minmax(0, 1fr))`, gap: '16px' }}>
                  {((detail.num_check_images ?? []) as string[]).map((path, idx) => {
                    const src = `/media/${path}`;
                    return (
                      <div key={`${path}-${idx}`}>
                        <div style={fieldLabel}>{t('request.num_check_image_no', { no: idx + 1 })}</div>
                        <div style={{ position: 'relative' }}>
                          <img
                            src={src}
                            alt={`num-check-${idx + 1}`}
                            style={{ display: 'block', width: '100%', height: NUM_CHECK_IMG_H, objectFit: 'contain', background: '#fff', borderRadius: '4px', border: '1px solid #ddd', marginTop: '8px', cursor: 'zoom-in' }}
                            onClick={() => setZoomedImage(src)}
                          />
                          <button
                            type="button"
                            onClick={() => setZoomedImage(src)}
                            aria-label={t('request.mshot_image_zoom_btn')}
                            title={t('request.mshot_image_zoom_btn')}
                            style={{
                              position: 'absolute', right: 6, bottom: 14, width: 28, height: 28,
                              borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,0.55)', color: '#fff',
                              cursor: 'pointer', fontSize: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                            }}
                          >
                            🔍
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {!isMapDeleteEditType(detail.map_type) && (isR || isO || isP) && detail.only_prodc && (() => {
            const prodcChanged = ['only_prodc','py_apply','prodc_scope','prodc_top_line','prodc_top_process','prodc_top_product','prodc_middle_use','prodc_middle_line','prodc_middle_process','prodc_middle_product','prodc_bottom_line','prodc_bottom_process','prodc_bottom_product'].some((k) => changedFields.has(k));
            return (
              <div style={rowStyle}>
                <div style={{ ...chipBase, display: 'flex', gap: 0, textAlign: 'left', flex: '1 1 auto', minWidth: 200, position: 'relative', ...(prodcChanged ? { border: '2px solid #dc3545' } : {}) }}>
                  {prodcChanged && (
                    <button
                      onClick={() => setProdcHistOpen(true)}
                      style={{ position: 'absolute', top: 6, right: 8, background: 'none', border: 'none', cursor: 'pointer', color: '#dc3545', fontSize: '0.68rem', fontWeight: 700, padding: 0, zIndex: 1 }}
                    >
                      {t('request.history_check_btn')}
                    </button>
                  )}
                  {prodcHistOpen && (
                    renderGroupHistory(t('request.prodc_history_title'), buildProdcItems, () => setProdcHistOpen(false))
                  )}
                  <div style={{ flex: '0 0 auto', paddingRight: 12, borderRight: '1px solid var(--border)', marginRight: 12 }}>
                    <div style={fieldLabel}>{t('request.prodc_status')}</div>
                    <div style={fieldValue}>{detail.only_prodc}</div>
                  </div>
                  {/* PY 적용 여부 — CLONE/EXISTING 에서도 잠기지 않는 항목이라 항상 실값을 그대로 보여준다. */}
                  {isProdc && (
                    <div style={{ flex: '0 0 auto', paddingRight: 12, borderRight: '1px solid var(--border)', marginRight: 12 }}>
                      <div style={fieldLabel}>{t('request.py_apply')}</div>
                      <div style={fieldValue}>{detail.py_apply}</div>
                    </div>
                  )}
                  {/* claude 수정 (2026-10-27): CLONE/EXISTING — C가문 Yes/No 자체는 실값을 유지하고, 잠긴 세부 정보(제품
                      해당 위치·상/중/하판)는 실제로 비어 있을 때만 회색 "없음", 값이 있으면 실값 + 잠금 항목 경고. */}
                  {isProdc && prodcDetailLockedNone && (
                    <div style={{ flex: 1 }}>
                      <div style={fieldLabel}>{t('approval.prodc_detail')}</div>
                      <div style={fieldValue}>
                        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('request.value_none')}</span>
                      </div>
                    </div>
                  )}
                  {isProdc && !prodcDetailLockedNone && buildProdcInfo() && (
                    <div style={{ flex: 1 }}>
                      <div style={fieldLabel}>{t('approval.prodc_detail')}{isMapRegisteredDetail && lockedValueMark}</div>
                      <div style={{ ...fieldValue, whiteSpace: 'pre-line' }}>{buildProdcInfo()}</div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Final — C가문(only_prodc)과 독립된 항목이므로 C가문 Yes/No 와 무관하게 표시한다. */}
          {(isR || isO || isP) && (() => {
            const finalChanged = changedFields.has('final_yn') || changedFields.has('final_entries');
            const finalYn = detail.final_yn;
            const finalEntries = detail.final_entries;
            if (!finalYn) return null;
            return (
              <div style={rowStyle}>
                <div style={{ ...chipBase, textAlign: 'left', flex: '1 1 auto', minWidth: 200, position: 'relative', ...(finalChanged ? { border: '2px solid #dc3545' } : {}) }}>
                  {finalChanged && (
                    <button
                      onClick={() => setFinalHistOpen(true)}
                      style={{ position: 'absolute', top: 6, right: 8, background: 'none', border: 'none', cursor: 'pointer', color: '#dc3545', fontSize: '0.68rem', fontWeight: 700, padding: 0, zIndex: 1 }}
                    >
                      {t('request.history_check_btn')}
                    </button>
                  )}
                  {finalHistOpen && (
                    renderGroupHistory(t('request.final_history_title'), buildFinalItems, () => setFinalHistOpen(false))
                  )}
                  <div style={{ display: 'flex', alignItems: 'flex-start' }}>
                    <div style={{ flex: '0 0 auto', paddingRight: 12, borderRight: '1px solid var(--border)', marginRight: 12 }}>
                      <div style={fieldLabel}>{t('request.final_yn_label')}</div>
                      <div style={fieldValue}>{finalYn}</div>
                    </div>
                    {finalYn === 'YES' && Array.isArray(finalEntries) && finalEntries.length > 0 && (
                      <div style={{ flex: 1 }}>
                        <div style={{ ...fieldLabel, marginBottom: 6 }}>{t('request.final_gds')}</div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {finalEntries.map((gds, idx) => (
                            <span key={idx} style={{ background: 'var(--accent-light)', color: 'var(--accent)', border: '1px solid var(--accent)', borderRadius: 999, padding: '2px 10px', fontSize: '0.78rem', fontWeight: 700 }}>{gds}</span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {!isMapDeleteEditType(detail.map_type) && (isR || isO || isP) && (() => {
            const mapOptionDefs = [
              { label: t('request.map_opt_photo_backside'), fieldKey: 'photo_backside', activeValue: '적용' },
              { label: t('request.map_opt_eds_backside'),   fieldKey: 'eds_backside',   activeValue: '적용' },
              { label: t('request.map_opt_tsv'),            fieldKey: 'tsv',            activeValue: '적용' },
              { label: t('request.map_opt_rf'),             fieldKey: 'rf',             activeValue: '적용' },
              { label: t('request.map_opt_fullchip'),       fieldKey: 'fullchip',       activeValue: '적용' },
              { label: t('request.map_opt_split'),          fieldKey: 'split',          activeValue: '적용' },
              { label: t('request.map_opt_st'),             fieldKey: 'st',             activeValue: '적용' },
              { label: t('request.map_opt_ecc'),            fieldKey: 'ecc',            activeValue: '적용' },
              { label: t('request.map_opt_labelsideshot'),  fieldKey: 'labelsideshot',  activeValue: '적용' },
              { label: t('request.map_opt_hpkglabelheight'), fieldKey: 'hpkglabelheight', activeValue: '적용' },
            ];
            const activeOptions = mapOptionDefs.filter(o => (detail as any)[o.fieldKey] === o.activeValue);
            const prevActiveOptions = mapOptionDefs.filter(o => (prevSnap?.detail as any)?.[o.fieldKey] === o.activeValue);
            const mapOptionChanged = mapOptionDefs.some(o => changedFields.has(o.fieldKey));

            const tagStyle = (active: boolean): React.CSSProperties => ({
              padding: '4px 14px',
              borderRadius: 6,
              background: active ? 'var(--accent)' : 'var(--bg-secondary)',
              color: active ? 'white' : 'var(--text-muted)',
              fontSize: '0.85rem',
              fontWeight: 500,
            });

            return (
              <>
                {/* Inter — 항상 표시. YES 면 버튼이 아닌 글자(코멘트)로 표시, NO 면 Map Option 과 동일하게 "없음" 표시 */}
                {/* claude 수정 (2026-10-19): 표시 문구를 buildInterValue 로 옮기고 같은 함수로 변경 강조 + '이력 확인'(회차 비교) 추가. */}
                <div style={rowStyle}>
                  <div style={{ ...chipBase, textAlign: 'left', flex: '1 1 auto', minWidth: 200, position: 'relative', ...(interChanged ? { border: '2px solid #dc3545' } : {}) }}>
                    {interChanged && hasRounds && (
                      <button
                        onClick={() => setInterHistOpen(true)}
                        style={{ position: 'absolute', top: 6, right: 8, background: 'none', border: 'none', cursor: 'pointer', color: '#dc3545', fontSize: '0.68rem', fontWeight: 700, padding: 0 }}
                      >
                        {t('request.history_check_btn')}
                      </button>
                    )}
                    {interHistOpen && (
                      <FieldHistoryModal
                        label={t('request.map_opt_inter')}
                        currentValue={buildInterValue(detail)}
                        buildValue={buildInterValue}
                        onClose={() => setInterHistOpen(false)}
                      />
                    )}
                    {/* claude 수정 (2026-10-27): CLONE/EXISTING 인데 3번이 기본값(NO)이 아니면 잠금 항목 경고 */}
                    <div style={fieldLabel}>{t('request.map_opt_inter')}{isMapRegisteredDetail && !!buildInterValue(detail) && lockedValueMark}</div>
                    <div style={fieldValue}>
                      {buildInterValue(detail) || (
                        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('request.value_none')}</span>
                      )}
                    </div>
                  </div>
                </div>
                {/* Map Option — 별도 섹션 박스 */}
                <div style={rowStyle}>
                  <div style={{ ...chipBase, textAlign: 'left', flex: '1 1 auto', minWidth: 200, position: 'relative', ...(mapOptionChanged ? { border: '2px solid #dc3545' } : {}) }}>
                    {mapOptionChanged && (
                      <button
                        onClick={() => setMapHistOpen(true)}
                        style={{
                          position: 'absolute', top: 6, right: 8,
                          background: 'none', border: 'none', cursor: 'pointer',
                          color: '#dc3545', fontSize: '0.68rem', fontWeight: 700, padding: 0,
                        }}
                      >
                        {t('request.history_check_btn')}
                      </button>
                    )}
                    {/* claude 수정 (2026-10-27): CLONE/EXISTING 인데 잠기는 Map Option 이 적용돼 있으면 잠금 항목 경고
                        — TSV 처럼 CLONE/EXISTING 에서도 고를 수 있는 옵션(MAP_OPTIONS_EDITABLE_WHEN_REGISTERED)은 정상 입력이라 제외 */}
                    <div style={fieldLabel}>
                      {t('request.map_option_title')}
                      {isMapRegisteredDetail
                        && activeOptions.some((o) => isMapOptionLockedWhenRegistered(o.fieldKey as keyof DetailFormState))
                        && lockedValueMark}
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                      {activeOptions.length > 0
                        ? activeOptions.map(o => <div key={o.fieldKey} style={tagStyle(true)}>{o.label}</div>)
                        : <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('request.value_none')}</span>
                      }
                    </div>
                    {mapHistOpen && hasRounds && (() => {
                      // 값이 태그 목록이라 표 대신 구간별 목록으로 보여준다.
                      // 이력 조회는 회차 전부, 결재 진행 중은 직전·현재 두 구간만 나열한다.
                      const sections = historyMode
                        ? roundSnaps.map((r) => ({
                            label: r.label,
                            timestamp: r.timestamp,
                            opts: mapOptionDefs.filter(o => (r.detail as any)?.[o.fieldKey] === o.activeValue),
                          }))
                        : [
                            { label: t('request.previous_before_resubmit'), timestamp: prevSnap?.timestamp ?? null, opts: prevActiveOptions },
                            { label: currentRoundLabel(t), timestamp: null, opts: activeOptions },
                          ];
                      return (
                        <Modal isOpen onClose={() => setMapHistOpen(false)} title={t('request.field_change_history', { label: t('request.map_option_title') })}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                            {sections.map((s) => (
                              <div key={s.label}>
                                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: 8 }}>
                                  {s.label}
                                  {historyMode && <span style={{ fontWeight: 400, marginLeft: 8 }}>{fmtRoundTime(s.timestamp)}</span>}
                                </div>
                                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                  {s.opts.length > 0
                                    ? s.opts.map(o => <div key={o.fieldKey} style={tagStyle(true)}>{o.label}</div>)
                                    : <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>{t('request.value_none')}</span>
                                  }
                                </div>
                              </div>
                            ))}
                          </div>
                        </Modal>
                      );
                    })()}
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      ),
    });
  }

  if (showJayer) {
    pages.push({
      label: t('request.job_li'),
      content: (
        <div style={cardStyle}>
          <div style={{ ...sectionTitle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{t('request.job_li')}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)', textTransform: 'none', letterSpacing: 0 }}>{t('request.total_count_items', { count: jayer.length })}</span>
              <button data-tour="export-jayer" onClick={exportJayer} className="btn btn-secondary btn-sm" style={{ fontSize: '0.75rem', padding: '2px 10px' }}>📊 export</button>
              {allHistBtn('jayer')}
            </div>
          </div>
          {reviewItems && (
            <div className="ri-subtabs">
              <button
                type="button"
                data-tour="ri-subtab-table"
                className={`ri-subtab${jayerSubtab === 'table' ? ' active' : ''}`}
                onClick={() => setJayerSubtab('table')}
              >
                {t('request.job_li')}
              </button>
              <button
                type="button"
                data-tour="ri-subtab"
                className={`ri-subtab${jayerSubtab === 'items' ? ' active' : ''}`}
                onClick={() => setJayerSubtab('items')}
              >
                {t('request.ri_subtab_items')}
                {reviewItems.items.length > 0 && (
                  <span className={`ri-dot ${reviewItems.items.some((it) => !it.is_done) ? 'ri-dot-open' : 'ri-dot-done'}`} />
                )}
              </button>
            </div>
          )}
          {reviewItems && jayerSubtab === 'items' ? (
            <ReviewItems {...reviewItems} />
          ) : (
          <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              {t('request.validation_system')}
            </span>
            {vsEditable ? (
              <ValidationSystemToggle value={vsCurrent} onChange={(v) => onValidationSystemChange?.(v)} />
            ) : (
              <ValidationSystemBadge value={vsCurrent} />
            )}
            {hasPlel && vsSubmitted && vsSubmitted !== vsCurrent && (
              <span style={{ fontSize: '0.75rem', color: 'var(--danger)' }}>
                {t('request.validation_system_changed', { from: vsLabel(vsSubmitted), to: vsLabel(vsCurrent) })}
              </span>
            )}
            {vsChangedBy && (
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {t('request.validation_system_changed_by', { name: vsChangedBy, at: vsChangedAt })}
              </span>
            )}
            {doc.layer_drift_detected && onOpenLayerDrift && (
              <button
                type="button"
                className="badge badge-layer-drift"
                style={{ cursor: 'pointer' }}
                title={t('approval.layer_drift_badge_tooltip')}
                onClick={onOpenLayerDrift}
              >
                {t('approval.layer_drift_badge')}
              </button>
            )}
          </div>
          {canUseJayerFilter && (
            <div className="wizard-table-toolbar" style={{ marginBottom: 8 }}>
              <span className="wizard-table-toolbar-label">{t('request.layer_filter_apply_label')}:</span>
              <SharedFilterChips sets={jayerLayerFilterSets ?? []} />
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenJayerFilterManage}>
                {t('request.layer_filter_manage_btn')}
              </button>
            </div>
          )}
          {canUseJayerColorFilter && (
            <ColorFilterToolbar
              sets={jayerColorFilterSets ?? []}
              activeIds={activeJayerColorFilterIds ?? EMPTY_COLOR_FILTER_IDS}
              onToggle={onToggleJayerColorFilter}
              onOpenManage={onOpenJayerColorFilterManage}
              onReset={onResetJayerColorFilter}
            />
          )}
          <JayerTable rows={jayer} changedRowIds={changedJayerIds} prevRowMap={prevJayerMap} historyMode={historyMode} rounds={roundSnaps} colorFilterSets={jayerColorFilterSets} activeColorFilterIds={activeJayerColorFilterIds} />
          </>
          )}
        </div>
      ),
    });
  }
  if (showOayer) {
    pages.push({
      label: t('request.ovl_li'),
      content: (() => {
        const OayerTabs = () => {
          const [activeTab, setActiveTab] = React.useState<'table' | 'info'>('table');
          const tbvtlvEntries = detail.tbvtlv_entries ?? [];
          const infoHasData = detail.partial_shot !== '' || tbvtlvEntries.length > 0 || (detail.tbvtlv_thickness ?? '') !== '';
          // 정보탭 변경 이력: partial_shot / tbvtlv_thickness / tbvtlv_entries 각각의 변경 여부
          const psChanged = changedFields.has('partial_shot');
          const thkChanged = changedFields.has('tbvtlv_thickness');
          const entChanged = changedFields.has('tbvtlv_entries');
          const infoChanged = psChanged || thkChanged || entChanged;
          const [infoHist, setInfoHist] = React.useState<{ label: string; fieldKey: string; value: string; format?: (v: any) => string; buildTable?: (d: any) => DiffTable | null } | null>(null);
          const infoHistBtnStyle: React.CSSProperties = { position: 'absolute', top: 6, right: 8, background: 'none', border: 'none', cursor: 'pointer', color: '#dc3545', fontSize: '0.68rem', fontWeight: 700, padding: 0, zIndex: 1 };
          const infoChangedBox: React.CSSProperties = { border: '2px solid #dc3545', borderRadius: 6, padding: '8px 10px', position: 'relative' };
          return (
            <div style={cardStyle}>
              <div style={{ ...sectionTitle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{t('request.ovl_li')}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)', textTransform: 'none', letterSpacing: 0 }}>{t('request.total_count_items', { count: oayer.length })}</span>
                  <button onClick={exportOayer} className="btn btn-secondary btn-sm" style={{ fontSize: '0.75rem', padding: '2px 10px' }}>📊 export</button>
                  {allHistBtn('oayer')}
                </div>
              </div>
              {doc.layer_drift_detected && onOpenLayerDrift && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <button
                    type="button"
                    className="badge badge-layer-drift"
                    style={{ cursor: 'pointer' }}
                    title={t('approval.layer_drift_badge_tooltip')}
                    onClick={onOpenLayerDrift}
                  >
                    {t('approval.layer_drift_badge')}
                  </button>
                </div>
              )}
              {/* 탭 버튼 */}
              <div style={{ display: 'flex', gap: 0, marginBottom: 14, borderBottom: '2px solid var(--border)' }}>
                {([
                  { key: 'table', label: t('request.ovl_tab_table') },
                  { key: 'info',  label: t('request.ovl_tab_info') },
                ] as const).map(tab => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    style={{
                      padding: '7px 18px',
                      fontSize: '0.85rem',
                      fontWeight: activeTab === tab.key ? 700 : 400,
                      color: activeTab === tab.key ? 'var(--accent)' : 'var(--text-secondary)',
                      background: 'none',
                      border: 'none',
                      borderBottom: activeTab === tab.key ? '2px solid var(--accent)' : '2px solid transparent',
                      marginBottom: -2,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    {tab.label}
                    {tab.key === 'info' && (infoChanged
                      ? <span title={t('request.changed_label')} style={{ width: 7, height: 7, borderRadius: '50%', background: '#dc3545', display: 'inline-block' }} />
                      : infoHasData
                        ? <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#4CAF50', display: 'inline-block' }} />
                        : null)}
                  </button>
                ))}
              </div>
              {activeTab === 'table' && (
                <>
                  {canUseOayerFilter && (
                    <div className="wizard-table-toolbar" style={{ marginBottom: 8 }}>
                      <span className="wizard-table-toolbar-label">{t('request.layer_filter_apply_label')}:</span>
                      <SharedFilterChips sets={oayerLayerFilterSets ?? []} />
                      <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenOayerFilterManage}>
                        {t('request.layer_filter_manage_btn')}
                      </button>
                    </div>
                  )}
                  {canUseOayerColorFilter && (
                    <ColorFilterToolbar
                      sets={oayerColorFilterSets ?? []}
                      activeIds={activeOayerColorFilterIds ?? EMPTY_COLOR_FILTER_IDS}
                      onToggle={onToggleOayerColorFilter}
                      onOpenManage={onOpenOayerColorFilterManage}
                      onReset={onResetOayerColorFilter}
                    />
                  )}
                  <OayerTable rows={oayer} changedRowIds={changedOayerIds} prevRowMap={prevOayerMap} historyMode={historyMode} rounds={roundSnaps} colorFilterSets={oayerColorFilterSets} activeColorFilterIds={activeOayerColorFilterIds} />
                </>
              )}
              {activeTab === 'info' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 20, fontSize: 13 }}>
                  {infoHist && (
                    <FieldHistoryModal
                      label={infoHist.label}
                      fieldKey={infoHist.fieldKey}
                      currentValue={infoHist.value}
                      format={infoHist.format}
                      buildTable={infoHist.buildTable}
                      onClose={() => setInfoHist(null)}
                    />
                  )}
                  {/* Partial Shot */}
                  <div style={psChanged ? infoChangedBox : undefined}>
                    {psChanged && (
                      <button style={infoHistBtnStyle} onClick={() => setInfoHist({ label: t('request.partial_shot'), fieldKey: 'partial_shot', value: detail.partial_shot || '-' })}>{t('request.history_check_btn')}</button>
                    )}
                    <div style={{ fontWeight: 600, marginBottom: 6 }}>{t('request.partial_shot')}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {psEditable ? (
                        <span style={{ display: 'flex', gap: 8 }}>
                          {(['O', 'X'] as const).map((val) => (
                            <button
                              key={val}
                              type="button"
                              className={`map-type-btn${detail.partial_shot === val ? ' active' : ''}`}
                              onClick={() => onPartialShotChange?.(val)}
                            >
                              {val}
                            </button>
                          ))}
                        </span>
                      ) : (
                        detail.partial_shot
                          ? <span style={{ padding: '4px 14px', borderRadius: 4, background: 'var(--accent)', color: '#fff', fontWeight: 700 }}>{detail.partial_shot}</span>
                          : <span style={{ color: 'var(--text-muted)' }}>—</span>
                      )}
                      {psChangedBy && (
                        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {t('request.partial_shot_changed_by', { name: psChangedBy, at: psChangedAt })}
                        </span>
                      )}
                    </div>
                  </div>
                  {/* TBV/TLV */}
                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: 16 }}>
                    <div style={{ fontWeight: 600, marginBottom: 8 }}>{t('request.tbvtlv')}</div>
                    {(detail.tbvtlv_thickness ?? '') !== '' && (
                      <div style={{ marginBottom: 10, ...(thkChanged ? infoChangedBox : {}) }}>
                        {thkChanged && (
                          <button style={infoHistBtnStyle} onClick={() => setInfoHist({ label: t('request.tbvtlv_thickness'), fieldKey: 'tbvtlv_thickness', value: detail.tbvtlv_thickness || '-' })}>{t('request.history_check_btn')}</button>
                        )}
                        <span style={{ color: 'var(--text-muted)', marginRight: 8 }}>{t('request.tbvtlv_thickness')}:</span>
                        <span style={{ fontWeight: 600 }}>{detail.tbvtlv_thickness}</span>
                      </div>
                    )}
                    <div style={entChanged ? infoChangedBox : undefined}>
                    {entChanged && (
                      <button style={infoHistBtnStyle} onClick={() => setInfoHist({ label: t('request.tbvtlv'), fieldKey: 'tbvtlv_entries', value: fmtTbvtlvEntries(detail.tbvtlv_entries), format: fmtTbvtlvEntries, buildTable: (d) => buildTbvtlvTable(d?.tbvtlv_entries, t) })}>{t('request.history_check_btn')}</button>
                    )}
                    {tbvtlvEntries.length > 0 ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
                        {tbvtlvEntries.map((entry, idx) => (
                          <div key={idx} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '10px 14px', width: 'fit-content' }}>
                            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: 6 }}>
                              {t('request.tbvtlv_sd_select')}: <b style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{entry.sds.join(', ')}</b>
                            </div>
                            {entry.noteRows && entry.noteRows.length > 0 ? (
                              <table style={{ borderCollapse: 'collapse', width: 'fit-content', fontSize: '0.8rem' }}>
                                <thead>
                                  <tr>
                                    <th style={tbvDetailThStyle}>{t('request.tbvtlv_no')}</th>
                                    <th style={tbvDetailThStyle}>{t('request.tbvtlv_x')}</th>
                                    <th style={tbvDetailThStyle}>{t('request.tbvtlv_y')}</th>
                                    {/* claude 수정 (2026-12-01): TARGET 열 — SD 묶음당 한 칸(rowSpan), 이전 저장분은 '—' */}
                                    <th style={tbvDetailThStyle}>{t('request.tbvtlv_target')}</th>
                                    <th style={tbvDetailThStyle}>{t('request.tbvtlv_used')}</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {entry.noteRows.map((row, i) => (
                                    <tr key={row.id}>
                                      <td style={{ ...tbvDetailTdStyle, color: 'var(--text-muted)', fontWeight: 600 }}>{i + 1}</td>
                                      <td style={tbvDetailTdStyle}>{row.x || '—'}</td>
                                      <td style={tbvDetailTdStyle}>{row.y || '—'}</td>
                                      {i === 0 && (
                                        <td style={{ ...tbvDetailTdStyle, verticalAlign: 'middle' }} rowSpan={entry.noteRows?.length}>{entry.target || '—'}</td>
                                      )}
                                      <td style={tbvDetailTdStyle}>{row.used}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            ) : (
                              // 과거(문자열 자유 입력) 저장분 하위 호환
                              <span style={{ fontSize: '0.82rem', whiteSpace: 'pre-wrap' }}>{entry.note || '—'}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>—</span>
                    )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        };
        return <OayerTabs />;
      })(),
    });
  }
  // claude 수정 (2026-10-28): XXXXXX 페이지 — 상신 시점 스냅샷을 J/O-layer 처럼 표로 보여준다(조회 전용, 모든 문서 유형)
  pages.push({
    key: EXTRA_PAGE_KEY,
    dot: acsNeeded ? 'open' : acsCheck && acsSaved ? 'done' : undefined,
    label: t('request.extra_li'),
    content: (
      <div style={cardStyle}>
        <div style={{ ...sectionTitle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{t('request.extra_li')}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, textTransform: 'none', letterSpacing: 0 }}>
            {!acsEditing && acsSaved && (
              <>
                <span className="badge badge-approved">✓ {t('request.acs_done')}</span>
                <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)' }}>{doc.acs_check?.by_name}</span>
              </>
            )}
            {!acsEditing && acsNeeded && <span className="badge badge-rejected">{t('request.acs_need_count', { count: acsGroups.length })}</span>}
            <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)', textTransform: 'none', letterSpacing: 0 }}>{t('request.total_count_items', { count: extra.length })}</span>
            {acsCheck && !acsEditing && (
              <button type="button" onClick={acsCheck.onStart} className={`btn ${acsSaved ? 'btn-secondary' : 'btn-primary'} btn-sm`} style={{ fontSize: '0.75rem', padding: '2px 10px' }}>
                {t(acsSaved ? 'request.acs_check_redo' : 'request.acs_check')}
              </button>
            )}
            <button onClick={exportExtra} className="btn btn-secondary btn-sm" style={{ fontSize: '0.75rem', padding: '2px 10px' }}>📊 export</button>
            {allHistBtn('extra')}
          </div>
        </div>
        {doc.layer_drift_detected && onOpenLayerDrift && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <button
              type="button"
              className="badge badge-layer-drift"
              style={{ cursor: 'pointer' }}
              title={t('approval.layer_drift_badge_tooltip')}
              onClick={onOpenLayerDrift}
            >
              {t('approval.layer_drift_badge')}
            </button>
          </div>
        )}
        {acsCheck && acsEditing ? (
          <AcsCheckTable rows={extra} groups={acsGroups} acsCheck={acsCheck} />
        ) : (
          <ExtraLayerTable
            rows={extra} changedRowIds={changedExtraIds} prevRowMap={prevExtraMap} historyMode={historyMode} rounds={extraRoundSnaps}
            acsGroups={acsSaved || acsNeeded ? acsGroups : undefined}
            acsSelections={acsSaved ? doc.acs_check?.selections : undefined}
          />
        )}
      </div>
    ),
  });
  if (showBb) {
    pages.push({
      label: t('request.bb_li'),
      content: (
        <div style={cardStyle}>
          <div style={{ ...sectionTitle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{t('request.bb_li')}</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)', textTransform: 'none', letterSpacing: 0 }}>{t('request.total_count_items', { count: bb.length })}</span>
              <button onClick={exportBb} className="btn btn-secondary btn-sm" style={{ fontSize: '0.75rem', padding: '2px 10px' }}>📊 export</button>
              {allHistBtn('bb')}
            </div>
          </div>
          <BbTable rows={bb} changedRowIds={changedBbIds} prevRowMap={prevBbMap} historyMode={historyMode} rounds={roundSnaps} tabCount={Array.isArray(detail?.bb_entries) ? detail.bb_entries.length : 0} entryIds={Array.isArray(detail?.bb_entries) ? detail.bb_entries.map((e: { id?: string }) => e.id ?? '') : []} />
        </div>
      ),
    });
  }

  // ===== 결재 현황 페이지 =====
  const allSteps = doc.approval_steps ?? [];
  const maxRound = allSteps.reduce((m, s) => Math.max(m, s.round ?? 1), 0) || 1;
  const rounds = Array.from({ length: maxRound }, (_, i) => i + 1);

  const getStep = (agent: string, round: number) =>
    allSteps.find((s) => s.agent === agent && (s.round ?? 1) === round);

  const isOnlyMap = (() => {
    try {
      const parsed = JSON.parse(doc.additional_notes ?? '{}');
      return parsed?.detail?.request_purpose === 'Only MAP';
    } catch { return false; }
  })();

  // MAP 삭제: P·R·J·O 병렬 경로라 E·RA 는 아예 만들지 않는다(고정 후결자도 없다).
  const isMapDeleteEdit = (() => {
    try {
      const parsed = JSON.parse(doc.additional_notes ?? '{}');
      return parsed?.detail?.request_purpose === 'MAP 삭제';
    } catch { return false; }
  })();

  // ADI CD 변경: PL 검토 후 R·O 없이 P·J 만 병렬로 진행한다(E·RA 도 만들지 않는다 —
  // Jayer 가 비어 있어 판정 키워드가 없고, other_purpose 가 비어 있어 후결자 조건도 성립하지 않는다).
  // (isAdiCdChange 는 위에서 detail.request_purpose 로 이미 선언했다 — 재선언하지 않는다)

  // 기타 목적이 'Overlay만 변경' 하나뿐이면 결재 경로에서 J 를 뺀다(백엔드 skip_j_stage 와 동일 기준).
  // 'MAP 삭제' 은 J 가 병렬 묶음의 구성원이라 제외 대상이 아니다.
  // claude 수정 (2026-10-15): 저장값 'Overlay만 변경' 변경 — 구 값 'Overlay 변경' 문서도 같은 판정(isOverlayOnlyPurpose)
  const skipJStage = (() => {
    if (isMapDeleteEdit) return false;
    try {
      const parsed = JSON.parse(doc.additional_notes ?? '{}');
      const raw = parsed?.detail?.other_purpose;
      const list: string[] = Array.isArray(raw) ? raw : (typeof raw === 'string' ? [raw] : []);
      return isOverlayOnlyPurpose(list);
    } catch { return false; }
  })();
  // claude 수정 (2026-12-07): 'Overlay만 변경' 단독이라도 R·RS 가 빠지는 것은 MAP 목적 EXISTING 일 때만이다
  // (백엔드 skip_r_stage 와 동일 기준 — NEW·CLONE·빈 값은 새 MAP 이 만들어질 수 있어 R 합의를 거친다)
  const skipRStage = (() => {
    if (!skipJStage) return false;
    try {
      const parsed = JSON.parse(doc.additional_notes ?? '{}');
      return parsed?.detail?.map_type === MAP_TYPE_EXISTING;
    } catch { return false; }
  })();

  // 통보처: 결재 경로와 별개로 표시(결재 권한 없음). detail.notifiers 에서 이름만 읽는다.
  const notifiers: { loginid: string; name: string }[] = (() => {
    try {
      const parsed = JSON.parse(doc.additional_notes ?? '{}');
      const arr = parsed?.detail?.notifiers;
      return Array.isArray(arr) ? arr : [];
    } catch { return []; }
  })();

  // 상신 시 지정한 제품 후결자(only_prodc=YES 등). PA 단계는 R 합의 후에야 생성되므로,
  // 그 전에도 이미 정해진 사람을 결재 경로 탭에 미리 보여주기 위해 이름만 읽는다.
  const extraPostApprovers: { loginid: string; name: string }[] = (() => {
    try {
      const parsed = JSON.parse(doc.additional_notes ?? '{}');
      const arr = parsed?.detail?.post_approvers;
      return Array.isArray(arr) ? arr : [];
    } catch { return []; }
  })();

  // claude 수정 (2026-10-27): 공유 그룹 멤버가 대신 상신한 회차를 구분하도록 회차별 실제 상신자(round_submitters) 사용
  // 회차별 실제 상신자 기록. 기록이 없거나 이름이 비어 있으면(이 기능 이전 회차·비인증 상신) 의뢰자로 표시한다.
  const getRoundSubmitter = (round: number): RoundSubmitter | null =>
    (doc.round_submitters ?? []).find((s) => s.round === round && !!s.submitter_name) ?? null;

  // 각 회차 상신 날짜: 회차별 상신 기록(round_submitters)이 있으면 그 상신 시각을 쓴다.
  // 기록이 없는 회차는 종전대로 round=1은 1회차 PL 단계의 created_at, 이후 회차는 해당 R 단계의 created_at.
  // doc.submitted_at은 재상신마다 최신 회차 값으로 갱신되므로 회차별 이력에는 쓰지 않는다.
  const getRoundSubmittedAt = (round: number): string | null => {
    const recorded = (doc.round_submitters ?? []).find((s) => s.round === round);
    if (recorded?.submitted_at) return recorded.submitted_at;
    if (round === 1) {
      const plStep = allSteps.find((s) => s.agent === 'PL' && (s.round ?? 1) === 1);
      return plStep?.created_at ?? null;
    }
    const rStep = allSteps.find((s) => s.agent === 'R' && (s.round ?? 1) === round);
    return rStep?.created_at ?? null;
  };

  // 완료 날짜: 승인된 마지막 단계의 acted_at
  const getApprovedAt = (): string | null => {
    const approved = allSteps.filter((s) => s.action === 'approved' && s.acted_at);
    if (!approved.length) return null;
    return approved.reduce((a, b) =>
      new Date(a.acted_at!) > new Date(b.acted_at!) ? a : b
    ).acted_at;
  };

  const formatDateTimeShort = (d: string | null | undefined): string => {
    if (!d) return '-';
    const dt = new Date(d);
    const date = dt.toLocaleDateString('ko-KR');
    const hh = String(dt.getHours()).padStart(2, '0');
    const mm = String(dt.getMinutes()).padStart(2, '0');
    const ss = String(dt.getSeconds()).padStart(2, '0');
    return `${date} ${hh}:${mm}:${ss}`;
  };

  type StepDisplayInfo = {
    status: 'approved' | 'rejected' | 'skipped' | 'reviewing' | 'unassigned' | 'waiting' | 'na';
    label: string;
    roleLabel?: string; // R단계 내 역할 구분(합의자/검토자)
    assignee?: string;
    email?: string;
    date?: string;
    comment?: string;
  };

  // 단일 ApprovalStep → 표시 정보
  // claude 수정 (2026-11-12): 처리한 단계(합의·반려)는 실제 처리자(대신 처리한 MASTER·팀원)의 이름·메일을 보여 준다.
  // 처리자 기록이 없는 예전 데이터·자동 반려는 담당자를 보여 준다.
  const stepToInfo = (s: NonNullable<ReturnType<typeof getStep>>): StepDisplayInfo => {
    const email = s.assignee_mail || undefined;
    const actorName = s.acted_by_name || s.assignee_name || undefined;
    const actorEmail = (s.acted_by_name ? s.acted_by_mail : s.assignee_mail) || undefined;
    if (s.action === 'approved') return {
      status: 'approved', label: t('approval.agree'),
      assignee: actorName, email: actorEmail,
      date: formatDateTimeShort(s.acted_at),
      comment: s.comment || undefined,
    };
    if (s.action === 'rejected') return {
      status: 'rejected', label: t('approval.reject'),
      assignee: actorName, email: actorEmail,
      date: formatDateTimeShort(s.acted_at),
      comment: s.comment || undefined,
    };
    // (2026-08 이전 OR 시절 문서에만 남는 이력) 그때는 EV 1명 합의로 단계가 끝나면 남은
    // 검토자가 skip 으로 닫혔다. 지금은 EV도 전원 합의(AND)라 새로 생기지 않는다.
    // comment 를 반드시 싣는다 — 그 검토자가 남긴 수정 요청 이력이 화면에서 사라지면 안 된다.
    if (s.action === 'skip') return {
      status: 'skipped', label: t('approval.step_skip'),
      assignee: s.assignee_name || undefined, email,
      date: formatDateTimeShort(s.acted_at),
      comment: s.comment || undefined,
    };
    // pending
    if (!s.assignee_name) return { status: 'unassigned', label: t('approval.step_unassigned') };
    // 검토중 시작 시각 — 검토중 클릭·지정으로 바뀌는 단계(R/P/J/O/E)는 review_started_at 만 쓴다(기능 도입 전
    // 문서는 기록이 없어 시간을 비운다). 상신 때부터 담당자가 정해진 단계(PL/SA/RA/RV/PV/EV)는 생성 시각이 곧 시작 시각이다.
    const reviewStartedAt = s.review_started_at
      ?? (REVIEW_START_BY_ACTION_AGENTS.includes(s.agent) ? null : s.created_at);
    return {
      status: 'reviewing', label: t('common.status_under_review'), assignee: s.assignee_name || undefined, email,
      date: reviewStartedAt ? formatDateTimeShort(reviewStartedAt) : undefined,
    };
  };

  // 한 단계(agent·round)의 표시 정보 목록. PL/J 등 다중 담당자는 담당자별로 여러 항목을 반환한다.
  const getStepDisplays = (agent: string, round: number): StepDisplayInfo[] => {
    if (agent === 'E' && !hasPlel) {
      return [{ status: 'na', label: t('approval.step_na') }];
    }
    if (isOnlyMap && ['P', 'J', 'O', 'E'].includes(agent)) {
      return [{ status: 'na', label: t('approval.step_na') }];
    }
    // MAP 삭제은 후결자(RA·PA)를 아예 만들지 않는다 — 없이도 fallback 을 타면
    // '대기'로 보여 영원히 끝나지 않는 단계처럼 오해를 준다(E 처럼 명시적 na 분기 필요).
    // claude 수정 (2026-12-01): 후결자 분리 — 제품 후결자(PA)도 같은 na 분기
    if (isMapDeleteEdit && (agent === 'RA' || agent === 'PA')) {
      return [{ status: 'na', label: t('approval.step_na') }];
    }
    // ADI CD 변경은 R·O·RA·PA 를 아예 만들지 않는다 — 없이도 fallback 을 타면 '대기'로 보여
    // 영원히 끝나지 않는 단계처럼 오해를 준다(위 두 분기와 같은 이유의 명시적 na 분기).
    if (isAdiCdChange && ['R', 'O', 'RA', 'PA'].includes(agent)) {
      return [{ status: 'na', label: t('approval.step_na') }];
    }
    // 'Overlay 변경' 단독 문서는 J step 이 아예 없다 — 명시하지 않으면 아래 fallback 이
    // '대기'로 표시해 영원히 끝나지 않는 단계처럼 보인다(E·RA 와 같은 na 분기).
    if (skipJStage && agent === 'J') {
      return [{ status: 'na', label: t('approval.step_na') }];
    }
    // 영업/기술지원 합의자(SA)는 상신 시 PL 단계와 함께 만들어진다 — 그 회차에 단계가 없다는 것은
    // 아무도 지정하지 않았다는 뜻이므로 '대기'가 아니라 '해당없음'이다(E·RA 와 같은 na 분기).
    if (agent === 'SA') {
      const saSteps = allSteps.filter((s) => s.agent === 'SA' && (s.round ?? 1) === round);
      if (saSteps.length === 0) {
        // 합의자를 지정하지 않고 사유를 남긴 회차는 사유를 함께 보여준다(회차별 서버 기록).
        const noneReason = doc.sales_agreer_none_reasons?.[String(round)];
        return [{
          status: 'na', label: t('approval.step_na'),
          comment: noneReason ? t('approval.sales_agreer_none_reason_label', { reason: noneReason }) : undefined,
        }];
      }
      return saSteps.map((s) => stepToInfo(s));
    }
    // R단계: 합의자(R) + 검토자(RV, 지정 시)를 한 행에 함께 표시
    if (agent === 'R') {
      const out: StepDisplayInfo[] = [];
      const rSteps = allSteps.filter((s) => s.agent === 'R' && (s.round ?? 1) === round);
      if (rSteps.length === 0) {
        // 'MAP 삭제'는 R이 2구역(P·J·O) 완료 후에만 열리는 3구역 단독 관문이다 — 2구역
        // step 이 이미 있어도 R 이 "생략된 것"이 아니라 "아직 순서가 안 된 것"이므로
        // 아래 일반 경로의 "R 스킵 후 재상신 = 해당없음" 판정을 타면 안 된다(2026-09).
        if (isMapDeleteEdit) {
          out.push({ status: 'waiting', label: t('approval.step_pending'), roleLabel: t('approval.role_agreer' as any) });
        } else {
          // 반려 후 재상신 시 2구역(R)이 생략된 회차는 R step 자체가 없다 — 3구역(P/J/O/E/RA/PA)
          // step 이 이미 있는데 R 이 없으면 '대기'가 아니라 '해당없음'이다(백엔드 is_r_skipped 와 동일).
          const zone3Exists = allSteps.some(
            (s) => (s.round ?? 1) === round && ['P', 'J', 'O', 'E', 'RA', 'PA'].includes(s.agent)
          );
          // claude 수정 (2026-12-07): 'Overlay만 변경' 단독 + EXISTING 만 R 이 빠진다(백엔드 skip_r_stage) — PL 단계부터 '해당없음'
          if (zone3Exists || skipRStage) {
            out.push({ status: 'na', label: t('approval.step_na') });
          } else {
            out.push({ status: 'waiting', label: t('approval.step_pending'), roleLabel: t('approval.role_agreer' as any) });
          }
        }
      } else {
        rSteps.forEach((s) => out.push({ ...stepToInfo(s), roleLabel: t('approval.role_agreer' as any) }));
      }
      const rvSteps = allSteps.filter((s) => s.agent === 'RV' && (s.round ?? 1) === round);
      rvSteps.forEach((s) => out.push({ ...stepToInfo(s), roleLabel: t('approval.stage_reviewer' as any) }));
      return out;
    }
    // claude 수정 (2026-12-07): System R(RS) — R 과 함께 생성되는 시스템 단계. 그 회차에 RS 가 없으면
    // R 생략 회차·'Overlay만 변경' 단독 + EXISTING·System R 도입 전에 R 이 생성된 회차이므로 '해당없음', R 도 아직 없으면 '대기'.
    if (agent === 'RS') {
      if (isMapDeleteEdit || isAdiCdChange) return [{ status: 'na', label: t('approval.step_na') }];
      const rsSteps = allSteps.filter((s) => s.agent === 'RS' && (s.round ?? 1) === round);
      if (rsSteps.length > 0) return rsSteps.map(stepToInfo);
      const roundHasLaterStage = allSteps.some(
        (s) => (s.round ?? 1) === round && ['R', 'P', 'J', 'O', 'E', 'RA', 'PA'].includes(s.agent)
      );
      if (roundHasLaterStage || skipRStage) return [{ status: 'na', label: t('approval.step_na') }];
      return [{ status: 'waiting', label: t('approval.step_pending') }];
    }
    // P/E단계: 담당자(P/E, 검토중) + 검토자(PV/EV, 다중 지정 시)를 한 행에 함께 표시
    if (agent === 'P' || agent === 'E') {
      const reviewAgent = agent === 'P' ? 'PV' : 'EV';
      const out: StepDisplayInfo[] = [];
      const mainSteps = allSteps.filter((s) => s.agent === agent && (s.round ?? 1) === round);
      if (mainSteps.length === 0) {
        out.push({ status: 'waiting', label: t('approval.step_pending'), roleLabel: t('approval.role_agreer' as any) });
      } else {
        mainSteps.forEach((s) => out.push({ ...stepToInfo(s), roleLabel: t('approval.role_agreer' as any) }));
      }
      const reviewSteps = allSteps.filter((s) => s.agent === reviewAgent && (s.round ?? 1) === round);
      reviewSteps.forEach((s) => out.push({ ...stepToInfo(s), roleLabel: t('approval.stage_reviewer' as any) }));
      return out;
    }
    // 후결자: R 합의 후에야 실제 step 이 생기지만, 그 전에도 이미 정해진 사람이 있으면
    // '대기중'만 보이지 않도록 이름을 미리 보여준다.
    // claude 수정 (2026-12-01): 후결자 분리 — R 후결자(RA)는 고정 후결자, 제품 후결자(PA)는 상신 시 지정한 사람을 각자 행에서 보여준다
    if (agent === 'RA' || agent === 'PA') {
      const paSteps = allSteps.filter((s) => s.agent === agent && (s.round ?? 1) === round);
      if (paSteps.length > 0) return paSteps.map(stepToInfo);
      const previewNames = agent === 'RA'
        ? [doc.post_approver_fixed_name ?? '']
        : extraPostApprovers.map((pa) => pa?.name ?? '');
      const names = previewNames.filter((name) => !!name);
      // 제품 후결자는 지정했을 때만 생기는 단계라, 지정한 사람이 없으면 '해당없음'이다(SA 와 같은 기준).
      if (agent === 'PA' && names.length === 0) return [{ status: 'na', label: t('approval.step_na') }];
      if (round === maxRound && doc.status === 'under_review' && names.length > 0) {
        return names.map((name) => ({ status: 'waiting' as const, label: t('approval.step_pending'), assignee: name }));
      }
      return [{ status: 'waiting', label: t('approval.step_pending') }];
    }
    const steps = allSteps.filter((s) => s.agent === agent && (s.round ?? 1) === round);
    // claude 수정 (2026-11-04): O 재합의 생략(Case U) 회차는 '대기'가 아니라 '해당없음'(백엔드 is_o_skipped 와 동일)
    // O 가 있는 경로는 P 와 O 를 항상 함께 만든다 — P step 이 있는데 O step 이 없으면 생략된 회차다.
    // (Only MAP·ADI CD 변경의 O 는 위 na 분기에서 이미 처리된다)
    if (agent === 'O' && steps.length === 0
        && allSteps.some((s) => s.agent === 'P' && (s.round ?? 1) === round)) {
      return [{ status: 'na', label: t('approval.step_na') }];
    }
    // claude 수정 (2026-11-16): J 표가 전부 '자동 미진행' 키워드 행(또는 0행)이라 J 를 건너뛴 회차도 '해당없음'(백엔드 is_j_skipped 와 동일)
    // J 가 있는 모든 경로는 P 와 J 를 함께 만든다 — P step 이 있는데 J step 이 없으면 건너뛴 회차다.
    if (agent === 'J' && steps.length === 0
        && allSteps.some((s) => s.agent === 'P' && (s.round ?? 1) === round)) {
      return [{ status: 'na', label: t('approval.step_na') }];
    }
    if (steps.length === 0) return [{ status: 'waiting', label: t('approval.step_pending') }];
    return steps.map(stepToInfo);
  };

  const statusBadgeStyle = (status: StepDisplayInfo['status']): React.CSSProperties => {
    const base: React.CSSProperties = {
      display: 'inline-block', padding: '2px 8px', borderRadius: 10,
      fontSize: '0.72rem', fontWeight: 700, whiteSpace: 'nowrap',
    };
    const colors: Record<StepDisplayInfo['status'], React.CSSProperties> = {
      approved:   { background: 'rgba(5,150,105,0.1)',   color: '#059669' },
      rejected:   { background: 'rgba(220,38,38,0.1)',   color: '#dc2626' },
      skipped:    { background: 'rgba(107,138,176,0.12)', color: '#8794a6' },
      reviewing:  { background: 'rgba(217,119,6,0.1)',   color: '#d97706' },
      unassigned: { background: 'rgba(107,138,176,0.15)', color: '#6b8ab0' },
      waiting:    { background: 'rgba(107,138,176,0.1)', color: '#adb5bd' },
      na:         { background: 'rgba(107,138,176,0.1)', color: '#adb5bd' },
    };
    return { ...base, ...colors[status] };
  };

  const teamRowStyle: React.CSSProperties = {
    display: 'flex', alignItems: 'flex-start', gap: 12,
    padding: '8px 0', borderBottom: '1px solid var(--border)',
  };

  const teamLabelStyle: React.CSSProperties = {
    minWidth: 64, fontWeight: 700, fontSize: '0.82rem',
    color: 'var(--text-primary)', paddingTop: 2,
  };

  // 이름 옆 이메일 표시 스타일 (결재 경로 탭)
  const emailStyle: React.CSSProperties = {
    color: 'var(--text-muted)', fontSize: '0.75rem',
  };

  const historyListStyle: React.CSSProperties = {
    display: 'flex', flexDirection: 'column', gap: 4, flex: 1,
  };

  const historyItemStyle = (isCurrent: boolean): React.CSSProperties => ({
    display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6,
    padding: '4px 8px', borderRadius: 6,
    background: isCurrent ? 'rgba(37,99,235,0.05)' : 'transparent',
    fontSize: '0.82rem',
  });

  // 검토자(RV)는 담당 단계 행에 합의자와 함께 표시(getStepDisplays).
  const AGENT_LABELS: Record<string, string> = {
    PL: t('approval.agent_PL' as any),
    SA: t('approval.agent_SA' as any),
    R: t('approval.agent_R'),
    // claude 수정 (2026-11-13): System R(RS) 행 라벨
    RS: t('approval.agent_RS' as any),
    RA: t('approval.agent_RA' as any),
    // claude 수정 (2026-12-01): 후결자 분리 — 제품 후결자(PA) 행 라벨
    PA: t('approval.agent_PA' as any),
    P: t('approval.agent_P'),
    J: t('approval.agent_J'),
    O: t('approval.agent_O'),
    E: t('approval.agent_E'),
  };

  // 구역(zone) 구성 — 백엔드 RequestDocument.pause_zones() 와 같은 기준(CLAUDE.md "용어 정리").
  // (2026-09) 예전엔 PL→SA→R→RA→P→J→O→E 고정 순서였다. 'MAP 삭제'는 R이 2구역(P·J·O)이
  // 아니라 그 다음 3구역 단독 관문이라, 고정 순서로는 R이 실제보다 앞서 표시됐다. 이제 문서
  // 타입별 실제 구역 순서를 그대로 따른다 — 일반 문서는 결과적으로 예전과 같은 순서다.
  // claude 수정 (2026-12-01): 3구역에 제품 후결자(PA) 추가(후결자 분리). 2구역 System R(RS)은 2026-11-13 추가, MAP 삭제·ADI CD 변경은 해당없음 묶음
  const ZONE_AGENT_KEYS: string[][] = isMapDeleteEdit
    ? [['PL', 'SA'], ['P', 'J', 'O'], ['R']]
    : isAdiCdChange
    ? [['PL', 'SA'], ['P', 'J']]
    : isOnlyMap
    ? [['PL', 'SA'], ['R', 'RS'], ['RA', 'PA']]
    : [['PL', 'SA'], ['R', 'RS'], ['P', 'J', 'O', 'E', 'RA', 'PA']];

  const zonedKeys = new Set(ZONE_AGENT_KEYS.flat());
  const naGroupKeys = ['PL', 'SA', 'R', 'RS', 'RA', 'PA', 'P', 'J', 'O', 'E'].filter((k) => !zonedKeys.has(k));

  // 구역 라벨 없이 순서만 필요한 값이라면 AGENT_GROUPS.flatMap(g => g.agents) 로 펼치면 된다.
  const AGENT_GROUPS: Array<{ zoneNumber?: number; agents: Array<{ key: string; label: string }> }> = [
    ...ZONE_AGENT_KEYS.map((keys, i) => ({
      zoneNumber: i + 1,
      agents: keys.map((key) => ({ key, label: AGENT_LABELS[key] })),
    })),
    ...(naGroupKeys.length > 0
      ? [{ agents: naGroupKeys.map((key) => ({ key, label: AGENT_LABELS[key] })) }]
      : []),
  ];

  const zoneHeaderStyle: React.CSSProperties = {
    fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)',
    textTransform: 'uppercase', letterSpacing: '.04em', padding: '10px 0 2px',
  };

  // claude 수정 (2026-12-07): P팀이 공정에 필요한 정보만 보는 '공정' 탭 — '기타' 탭 바로 앞.
  // 탭 번호가 문서마다 달라지지 않게 기타 탭과 같은 조건(showMap)으로 둔다. 항목: 적용된 Map Option(3구역 진입 시 AAA5 키워드 매칭 기록).
  // MAP 정보 탭 Map Option 처럼 적용된 번호만 태그로 보이고, 적용되지 않은 번호는 그리지 않는다(사용자 결정).
  const appliedMapOptionView = resolveAppliedMapOptionView(doc, detail.request_purpose);
  const appliedMapOptionMuted: React.CSSProperties = { color: 'var(--text-muted)', fontSize: '0.85rem' };
  /** MAP 정보 탭 Map Option 의 적용 태그(tagStyle(true))와 같은 모양 */
  const appliedMapOptionTag: React.CSSProperties = {
    padding: '4px 14px', borderRadius: 6, background: 'var(--accent)', color: 'white', fontSize: '0.85rem', fontWeight: 500,
  };
  const appliedMapOptionContent = (() => {
    if (appliedMapOptionView.kind === 'not_applicable') return <div style={appliedMapOptionMuted}>{t('request.applied_map_option_not_applicable')}</div>;
    if (appliedMapOptionView.kind === 'pending') return <div style={appliedMapOptionMuted}>{t('request.applied_map_option_pending')}</div>;
    const snap = appliedMapOptionView.snapshot;
    const on = new Set(snap.options);
    const applied = APPLIED_MAP_OPTION_LABEL_KEYS.filter(([n]) => on.has(n));
    // claude 수정 (2026-12-09): 기록 시각·AAA5·AAA8 원본 줄 삭제(사용자 결정 — 헷갈림). 안내 문구는 제목 아래에서 상태와 관계없이 보인다.
    return snap.status === APPLIED_MAP_OPTION_STATUS_NO_ENTRY
      ? <div style={appliedMapOptionMuted}>{t('request.applied_map_option_no_entry')}</div>
      : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
          {applied.length > 0
            ? applied.map(([n, key]) => (
              <div key={n} data-applied-map-option={n} style={appliedMapOptionTag}>{t(key as never)}</div>
            ))
            : <span style={appliedMapOptionMuted}>{t('request.value_none')}</span>}
        </div>
      );
  })();
  if (showMap) {
    pages.push({
      key: PROCESS_PAGE_KEY,
      label: t('request.section_process'),
      content: (
        <div ref={processTabRef}>
          <div style={cardStyle}>
            <div style={{ ...sectionTitle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{t('request.section_process')}</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button onClick={exportProcess} className="btn btn-secondary btn-sm" style={{ fontSize: '0.75rem', padding: '2px 10px' }}>📊 {t('request.export_btn')}</button>
                {allHistBtn('process')}
              </div>
            </div>
            {/* claude 수정 (2026-12-07): '없음' 자리에 적용된 Map Option 항목(적용된 번호만 태그, 없으면 '없음' — MAP 정보 탭과 같은 표시) */}
            <div data-testid="process-applied-map-option">
              <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 4 }}>{t('request.applied_map_option_title')}</div>
              {/* claude 수정 (2026-12-09): 지금 등록된 번호로 '<번호들> 옵션의 적용 여부를 보여줍니다' 안내 — 모든 상태에서 표시 */}
              <div data-testid="process-applied-map-option-scope" style={{ ...appliedMapOptionMuted, fontSize: '0.78rem', marginBottom: 8 }}>
                {formatAppliedMapOptionScope(doc.applied_map_option_registered, t)}
              </div>
              {appliedMapOptionContent}
            </div>
          </div>
        </div>
      ),
    });
  }

  // '기타' 탭 — 섹션(카드) 단위로 항목을 담는다. 섹션을 늘릴 때는 etcSections 에 항목만 추가한다.
  // (2026-10) 유일한 항목이던 CC 적용 여부를 '의뢰 상세' 탭으로 옮겨 지금은 비어 있다 — 탭은 유지하고
  // 섹션이 없으면 "없음" 카드 하나만 보여준다. export 버튼은 첫 카드에만 둔다(캡처·시트는 탭 전체 기준).
  if (showMap) {
    const etcSections: Array<{ key: string; title: string; content: React.ReactNode }> = [];
    pages.push({
      key: ETC_PAGE_KEY,
      label: t('request.section_etc'),
      content: (
        <div ref={etcTabRef}>
          {etcSections.length === 0 && (
            <div style={cardStyle}>
              <div style={{ ...sectionTitle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{t('request.section_etc')}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button onClick={exportEtc} className="btn btn-secondary btn-sm" style={{ fontSize: '0.75rem', padding: '2px 10px' }}>📊 {t('request.export_btn')}</button>
                  {allHistBtn('etc')}
                </div>
              </div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>{t('request.value_none')}</div>
            </div>
          )}
          {etcSections.map((section, idx) => (
            <div key={section.key} style={cardStyle}>
              <div style={{ ...sectionTitle, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{section.title}</span>
                {idx === 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button onClick={exportEtc} className="btn btn-secondary btn-sm" style={{ fontSize: '0.75rem', padding: '2px 10px' }}>📊 {t('request.export_btn')}</button>
                    {allHistBtn('etc')}
                  </div>
                )}
              </div>
              {section.content}
            </div>
          ))}
        </div>
      ),
    });
  }

  pages.push({
    key: ROUTE_PAGE_KEY,
    label: t('approval.tab_route'),
    content: (
      <div style={cardStyle} data-tour="approval-route-tab" ref={routeTabRef}>
        <div style={sectionTitle}>{t('approval.tab_route')}</div>

        {/* 상신자 행 */}
        <div style={teamRowStyle}>
          <div style={teamLabelStyle}>{t('approval.label_requester')}</div>
          <div style={historyListStyle}>
            {rounds.map((r) => {
              const isCurrent = r === maxRound;
              const date = formatDateTimeShort(getRoundSubmittedAt(r));
              const submitter = getRoundSubmitter(r);
              const submitterName = submitter ? submitter.submitter_name : doc.requester_name;
              const submitterEmail = submitter ? submitter.submitter_email : doc.requester_email;
              return (
                <div key={r} style={historyItemStyle(isCurrent)}>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', minWidth: 40 }}>{t('request.round_ordinal', { r })}</span>
                  <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{submitterName}</span>
                  {submitterEmail && <span style={emailStyle}>{submitterEmail}</span>}
                  {date && date !== '-' && (
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>{date}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 통보처: 의뢰자 바로 다음에 표시. 결재 개념 없이 이름·이메일만 나열, 없으면 숨김. */}
        {notifiers.length > 0 && (
          <div style={teamRowStyle}>
            <div style={teamLabelStyle}>{t('approval.label_notifier')}</div>
            <div style={historyListStyle}>
              <div style={historyItemStyle(false)}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
                  {notifiers.map((n) => (
                    <span key={n.loginid} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{n.name}</span>
                      {doc.notifier_mails?.[n.loginid] && (
                        <span style={emailStyle}>{doc.notifier_mails[n.loginid]}</span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 팀별 행 — 구역(zone) 단위로 그룹, 그룹 사이에 "N구역" 라벨을 붙인다 */}
        {AGENT_GROUPS.map((group) => (
          <React.Fragment key={group.zoneNumber ?? 'na'}>
            <div style={zoneHeaderStyle}>
              {group.zoneNumber != null
                ? t('approval.zone_label', { zone: group.zoneNumber })
                : t('approval.zone_na_label' as any)}
            </div>
            {group.agents.map(({ key, label }) => (
              <div key={key} style={teamRowStyle}>
            <div style={teamLabelStyle}>{label}</div>
            <div style={historyListStyle}>
              {/* claude 수정 (2026-12-01): 후결자 분리로 PA 도 MAP 삭제·ADI CD 변경 '해당없음'. System R(RS) 해당없음은 2026-11-13 */}
              {(key === 'E' && !hasPlel) || (isOnlyMap && ['P', 'J', 'O', 'E'].includes(key)) || (isMapDeleteEdit && ['RA', 'PA'].includes(key)) || (skipJStage && key === 'J') || (isAdiCdChange && ['R', 'O', 'RA', 'PA'].includes(key)) || ((isMapDeleteEdit || isAdiCdChange) && key === 'RS') ? (
                <div style={historyItemStyle(false)}>
                  <span style={{ ...statusBadgeStyle('na') }}>{t('approval.step_na')}</span>
                </div>
              ) : (
                rounds.map((r) => {
                  const isCurrent = r === maxRound;
                  const infos = getStepDisplays(key, r);
                  return (
                    <div key={r} style={historyItemStyle(isCurrent)}>
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', minWidth: 40 }}>{t('request.round_ordinal', { r })}</span>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
                        {infos.map((info, i) => (
                          <div key={i} style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                            {info.roleLabel && (
                              <span style={{ minWidth: 48, fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)' }}>{info.roleLabel}</span>
                            )}
                            <span style={statusBadgeStyle(info.status)}>{info.label}</span>
                            {info.assignee && (
                              <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{info.assignee}</span>
                            )}
                            {info.email && (
                              <span style={emailStyle}>{info.email}</span>
                            )}
                            {info.date && (
                              <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>{info.date}</span>
                            )}
                            {info.comment && (
                              <span style={{ color: 'var(--text-secondary)', fontStyle: 'italic', fontSize: '0.78rem', whiteSpace: 'pre-wrap' }}>
                                "{info.comment}"
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
            ))}
          </React.Fragment>
        ))}

        {/* 완료 행 */}
        <div style={{ ...teamRowStyle, borderBottom: 'none' }}>
          <div style={teamLabelStyle}>{t('approval.step_done')}</div>
          <div style={historyListStyle}>
            <div style={historyItemStyle(true)}>
              {doc.status === 'approved' ? (
                <>
                  <span style={statusBadgeStyle('approved')}>{t('approval.step_done')}</span>
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>{formatDateTimeShort(getApprovedAt())}</span>
                </>
              ) : doc.status === 'under_review' ? (
                <span style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>{t('common.status_under_review')}</span>
              ) : null}
            </div>
          </div>
        </div>

      </div>
    ),
  });

  const safeIdx = Math.min(pageIdx, pages.length - 1);
  const currentPage = pages[safeIdx];

  return (
    <div>
      {pages.length > 1 && (
        <div data-tour="detail-tabs" style={{ display: 'flex', borderBottom: '2px solid var(--border)', marginBottom: 20, gap: 0 }}>
          {pages.map((page, idx) => {
            const isActive = idx === safeIdx;
            return (
              <button
                key={idx}
                onClick={() => setPageIdx(idx)}
                style={{
                  background: 'none',
                  border: 'none',
                  borderBottom: isActive ? '2px solid var(--accent)' : '2px solid transparent',
                  marginBottom: -2,
                  padding: '8px 16px',
                  cursor: 'pointer',
                  fontWeight: isActive ? 700 : 400,
                  color: isActive ? 'var(--accent)' : 'var(--text-muted)',
                  fontSize: '0.9rem',
                  whiteSpace: 'nowrap',
                  transition: 'color 0.15s',
                }}
              >
                {page.label}
                {page.dot && <span className={`ri-dot ri-dot-${page.dot}`} style={{ marginLeft: 6, verticalAlign: 'middle' }} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
      {currentPage.content}
      {/* claude 수정 (2026-10-19): 탭별 '모든 이력 확인' 창 — 닫으면 상태가 초기화된다. */}
      {allHistTab && (
        <TabAllHistoryModal
          spec={allHistSpecs[allHistTab]}
          rounds={allHistTab === 'extra' ? extraRoundSnaps : allHistTab === 'process' ? processRoundSnaps : roundSnaps}
          onClose={() => setAllHistTab(null)}
        />
      )}
      {zoomedImage && (
        <div
          onClick={() => setZoomedImage(null)}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 4000,
            background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center',
            cursor: 'zoom-out', padding: 24,
          }}
        >
          <button
            type="button"
            onClick={() => setZoomedImage(null)}
            aria-label={t('common.close')}
            style={{
              position: 'absolute', top: 20, right: 24, width: 36, height: 36,
              borderRadius: '50%', border: 'none', background: 'rgba(255,255,255,0.15)', color: '#fff',
              cursor: 'pointer', fontSize: '18px',
            }}
          >
            ✕
          </button>
          <img
            src={zoomedImage}
            alt="zoomed"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: '90vw', maxHeight: '85vh', borderRadius: '4px', cursor: 'default' }}
          />
        </div>
      )}
    </div>
  );
});

export default PagedDetailView;
