import React from 'react';
import { useTranslation } from 'react-i18next';
import AutocompleteInput from '../../../components/AutocompleteInput';
import { OayerRow, FilterSet, DetailFormState, GuideFeatureKey, TbvtlvNoteRow } from '../../../types';
import { ST_CELL_COLOR, VALIDATION_CELL_COLOR, genId, isRowInactive, NOC_NEW, NOC_BORROW, NOC_NOT_PROCEEDING, NOC_REGISTERED, NOC_LAYER_DELETE, AUTO_BORROW_HIGHLIGHT_COLOR, AUTO_CHANGE_FLASH_CLASS, ERROR_BOX_TBVTLV_NOTE } from '../constants';
import { isValidationKeywordRow, nocOptionsForSt, isNocEditable } from '../helpers';
import { CellSelectionApi } from '../../../hooks/useCellSelection';

const ST_OPTIONS = ['O', 'O (D)', 'X'];
const EMPTY_ID_SET: ReadonlySet<string> = new Set();

// TBV/TLV 좌표 표 셀 스타일 (작성 화면·상세 화면 공용 톤)
const tbvThHeadStyle: React.CSSProperties = {
  background: 'var(--bg-secondary)', border: '1px solid var(--border)',
  padding: '6px 10px', fontSize: '0.7rem', color: 'var(--text-secondary)',
  fontWeight: 700, textAlign: 'center',
};
const tbvTdStyle: React.CSSProperties = {
  border: '1px solid var(--border-light)', padding: '5px 8px', textAlign: 'center',
};
// claude 수정 (2026-12-01): TARGET 칸은 행 수와 무관하게 하나로 합친 칸(rowSpan) — 세로 가운데 정렬
const tbvTargetTdStyle: React.CSSProperties = { ...tbvTdStyle, verticalAlign: 'middle' };
// claude 수정 (2026-12-02): 사용자 피드백 — 작성 중 TARGET 입력칸이 합친 칸(행 수만큼) 높이를 채우도록 칸 기준(relative)으로 꽉 채운다
const TBV_TARGET_CELL_WIDTH = 116;
const TBV_TARGET_CELL_PAD_Y = 5;
const TBV_TARGET_CELL_PAD_X = 8;
const tbvTargetInputTdStyle: React.CSSProperties = { ...tbvTargetTdStyle, position: 'relative', width: TBV_TARGET_CELL_WIDTH, minWidth: TBV_TARGET_CELL_WIDTH };
const tbvTargetFillInputStyle: React.CSSProperties = {
  position: 'absolute', top: TBV_TARGET_CELL_PAD_Y, left: TBV_TARGET_CELL_PAD_X,
  width: `calc(100% - ${TBV_TARGET_CELL_PAD_X * 2}px)`, height: `calc(100% - ${TBV_TARGET_CELL_PAD_Y * 2}px)`,
  boxSizing: 'border-box',
};
const TBVTLV_TARGET_ERROR_KEY = 'tbvtlv_target';
// claude 수정 (2026-12-01): 잠긴 비고 칸을 앱 공용 잠금 모양(.form-control:disabled·AutocompleteInput 과 같은 배경·흐림·커서)으로 보인다
const tbvLockedInputStyle: React.CSSProperties = { backgroundColor: 'var(--bg-secondary)', opacity: 0.6, cursor: 'not-allowed' };

interface Step3Props {
  oayerRows: OayerRow[];
  oayerFilterSets: FilterSet[];
  setOayerFilterModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  oayerInfoTab: 'table' | 'info';
  setOayerInfoTab: React.Dispatch<React.SetStateAction<'table' | 'info'>>;
  oayerInfoLocked: boolean;
  detail: DetailFormState;
  setDetail: React.Dispatch<React.SetStateAction<DetailFormState>>;
  errors: Partial<Record<string, string>>;
  setErrors: React.Dispatch<React.SetStateAction<Partial<Record<string, string>>>>;
  tbvtlvSdsSelected: string[];
  setTbvtlvSdsSelected: React.Dispatch<React.SetStateAction<string[]>>;
  tbvtlvNoteRows: TbvtlvNoteRow[];
  setTbvtlvNoteRows: React.Dispatch<React.SetStateAction<TbvtlvNoteRow[]>>;
  /** claude 수정 (2026-12-01): O팀 요청 — 작성 중인 비고 표의 TARGET(SD 묶음당 값 하나, 필수) */
  tbvtlvTarget: string;
  setTbvtlvTarget: React.Dispatch<React.SetStateAction<string>>;
  handleOayerSetAll: (field: 'st' | 'new_or_copy', value: string) => void;
  handleOayerResetField: (field: 'st' | 'new_or_copy') => void;
  handleOayerApplyFilter: (filterId: string) => void;
  handleOayerChange: (id: string, field: keyof Omit<OayerRow, 'id'>, value: string) => void;
  cellSel: CellSelectionApi;
  /** claude 수정 (2026-11-12): '다음'·'상신' 때 요청 기준이 '차용'으로 자동 변경된 행 id — 그 요청 기준 칸을 강조한다 */
  autoBorrowRowIds?: ReadonlySet<string>;
  /** claude 수정 (2026-12-21): '다음'·'상신' 때 요청 기준이 '신규'로 자동 변경된 행 id — '차용'과 같이 그 요청 기준 칸을 강조한다 */
  autoNewRowIds?: ReadonlySet<string>;
  /** claude 수정 (2026-11-28): 방금 자동 변경('자동 미진행'·공유 필터·'차용')으로 바뀐 행 id — 그 행을 빨간 박스로 잠깐 강조한다 */
  autoChangeFlashRowIds?: ReadonlySet<string>;
  /** claude 수정 (2026-11-16): '자동 미진행' 키워드로 ST X·미진행이 돼 잠긴 행 id — ST·요청 기준 칸을 비활성으로 두고 이유를 툴팁으로 보여 준다 */
  npLockedRowIds?: ReadonlySet<string>;
  /** claude 수정 (2026-11-27): 공유 필터로 ST X·미진행이 돼 잠긴 행 id — ST·요청 기준 칸을 비활성으로 두고 이유를 툴팁으로 보여 준다 */
  sharedFilterLockedRowIds?: ReadonlySet<string>;
  /** 이 스텝 전체를 훑는 하이라이트 가이드 투어 배지 (섹션 제목 옆) */
  GuideTourBadge: React.ReactNode;
  GuideBadge: React.FC<{ fk: GuideFeatureKey; tk: string }>;
  /** claude 수정 (2026-10-20): 참조 요청서 '없음' 변경전/변경후 표가 켜져 있어 st 를 표가 정하는가 — st 칸·st 일괄 버튼·필터 적용을 잠근다 */
  stLocked: boolean;
  /** claude 수정 (2026-11-30): '최신값 다시 불러오기' 버튼 클릭(확인 모달을 연다) — 넘기지 않으면 버튼을 그리지 않는다(가이드 투어) */
  onReloadLatest?: () => void;
  /** 라인·조리법이 없어 다시 불러올 수 없는가 */
  reloadLatestDisabled?: boolean;
}

const Step3: React.FC<Step3Props> = ({
  oayerRows,
  oayerFilterSets,
  setOayerFilterModalOpen,
  oayerInfoTab,
  setOayerInfoTab,
  oayerInfoLocked,
  detail,
  setDetail,
  errors,
  setErrors,
  tbvtlvSdsSelected,
  setTbvtlvSdsSelected,
  tbvtlvNoteRows,
  setTbvtlvNoteRows,
  tbvtlvTarget,
  setTbvtlvTarget,
  handleOayerSetAll,
  handleOayerResetField,
  handleOayerApplyFilter,
  handleOayerChange,
  cellSel,
  autoBorrowRowIds = EMPTY_ID_SET,
  autoNewRowIds = EMPTY_ID_SET,
  autoChangeFlashRowIds = EMPTY_ID_SET,
  npLockedRowIds = EMPTY_ID_SET,
  sharedFilterLockedRowIds = EMPTY_ID_SET,
  GuideTourBadge,
  GuideBadge,
  stLocked,
  onReloadLatest,
  reloadLatestDisabled = false,
}) => {
  const { t } = useTranslation();
  // claude 수정 (2026-10-20): 잠긴 버튼·칸은 마우스 이벤트를 받지 않게 해 감싼 요소의 툴팁이 뜨게 한다.
  const stLockTitle = stLocked ? t('request.st_locked_by_ref_doc') : undefined;
  const stLockStyle = stLocked ? { pointerEvents: 'none' as const, opacity: 0.4 } : undefined;
  // claude 수정 (2026-10-28): 'STEP 정렬' 토글 폐지 — 항상 sortOrder 순(SP 정렬은 '다음'·'상신' 시 자동 적용)
  const renderedOayerRows = [...oayerRows].sort((a, b) => a.sortOrder - b.sortOrder);
  const renderedOayerIds = renderedOayerRows.map(r => r.id);
  const tbvtlvSdOptions = Array.from(
    new Set(
      oayerRows
        .filter(r => !isRowInactive(r.st) && (r.sd.toUpperCase().includes('TBV') || r.sd.toUpperCase().includes('TLV')))
        .map(r => r.sd)
    )
  );
  const hasTbvtlv = tbvtlvSdOptions.length > 0;
  const usedTbvtlvSds = new Set((detail.tbvtlv_entries ?? []).flatMap(e => e.sds));
  const availableTbvtlvSds = tbvtlvSdOptions.filter(sd => !usedTbvtlvSds.has(sd));
  const infoHasData = detail.partial_shot !== '' || (detail.tbvtlv_entries ?? []).length > 0 || detail.tbvtlv_thickness !== '';

  // TBV/TLV 비고 — X/Y 좌표 표 행 핸들러
  const handleTbvtlvRowChange = (id: string, field: 'x' | 'y' | 'used', value: string) => {
    setTbvtlvNoteRows((rows) => rows.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  };
  const handleTbvtlvRowAdd = () => {
    setTbvtlvNoteRows((rows) => [...rows, { id: genId(), x: '', y: '', used: 'O' }]);
  };
  // claude 수정 (2026-12-01): TARGET 입력·필수 검사 — 비어 있으면 '+ 추가'를 막고 표 아래에 오류를 보인다
  const handleTbvtlvTargetChange = (value: string) => {
    setTbvtlvTarget(value);
    if (errors[TBVTLV_TARGET_ERROR_KEY]) setErrors(prev => ({ ...prev, [TBVTLV_TARGET_ERROR_KEY]: '' }));
  };
  // claude 수정 (2026-12-01): 작성 중 비고(행·TARGET·TARGET 오류)를 1행짜리 빈 표로 되돌린다 — '+ 추가' 후·SD 선택 해제 시 공용
  const resetTbvtlvDraft = () => {
    setTbvtlvNoteRows([{ id: genId(), x: '', y: '', used: 'O' }]);
    setTbvtlvTarget('');
    if (errors[TBVTLV_TARGET_ERROR_KEY]) setErrors(prev => ({ ...prev, [TBVTLV_TARGET_ERROR_KEY]: '' }));
  };
  const handleTbvtlvEntryAdd = () => {
    if (tbvtlvSdsSelected.length === 0) return;
    const target = tbvtlvTarget.trim();
    if (!target) {
      setErrors(prev => ({ ...prev, [TBVTLV_TARGET_ERROR_KEY]: t('request.tbvtlv_target_required') }));
      return;
    }
    setDetail(prev => ({
      ...prev,
      tbvtlv_entries: [...(prev.tbvtlv_entries ?? []), { sds: tbvtlvSdsSelected, noteRows: tbvtlvNoteRows, target }],
    }));
    setTbvtlvSdsSelected([]);
    resetTbvtlvDraft();
  };
  // claude 수정 (2026-12-01): 다른 SD 를 누르면 선택만 바꾸고 작성 중 값은 유지, 선택된 SD 를 다시 눌러 끄면 작성 중 값을 비운다
  const handleTbvtlvSdClick = (sd: string, isSelected: boolean) => {
    if (isSelected) {
      setTbvtlvSdsSelected([]);
      resetTbvtlvDraft();
      return;
    }
    setTbvtlvSdsSelected([sd]);
  };
  // claude 수정 (2026-12-01): SD 를 먼저 골라야 비고(X·Y·TARGET·사용 여부·행 추가/삭제)를 입력할 수 있다
  const tbvtlvNoteLocked = oayerInfoLocked || tbvtlvSdsSelected.length === 0;
  const handleTbvtlvRowDelete = (id: string) => {
    setTbvtlvNoteRows((rows) => (rows.length <= 1 ? rows : rows.filter((r) => r.id !== id)));
  };
  // 엑셀 붙여넣기: 2열(X,Y) 함께 붙여넣으면 두 칸 동시 채움, 1열이면 붙여넣은 칸만 채움.
  // 기존 행 수보다 많으면 자동으로 행 생성.
  const handleTbvtlvCoordPaste = (e: React.ClipboardEvent<HTMLInputElement>, rowIdx: number, col: 'x' | 'y') => {
    const text = e.clipboardData.getData('text');
    const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
    if (lines.length === 0) return;
    e.preventDefault();
    setTbvtlvNoteRows((prev) => {
      const next = [...prev];
      lines.forEach((line, i) => {
        const cells = line.split('\t');
        const targetIdx = rowIdx + i;
        while (next.length <= targetIdx) next.push({ id: genId(), x: '', y: '', used: 'O' });
        if (cells.length >= 2) {
          next[targetIdx] = { ...next[targetIdx], x: cells[0].trim(), y: cells[1].trim() };
        } else {
          next[targetIdx] = { ...next[targetIdx], [col]: cells[0].trim() };
        }
      });
      return next;
    });
  };

  return (
    <div className="form-section">
      <div className="form-section-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          🔶 {t('request.ovl_li')}
          {GuideTourBadge}
          <GuideBadge fk="step4_oayer_table" tk={t('guide.feat.step4_oayer_table' as never)} />
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)' }}>
            {t('request.active_total_count', { active: oayerRows.filter(r => !isRowInactive(r.st)).length, total: oayerRows.length })}
          </span>
          {/* claude 수정 (2026-11-30): 마스터 DB 최신값으로 이 표를 다시 불러온다(변경 감지 자동 반려 문서 수정용) */}
          {onReloadLatest && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              data-testid="reload-latest-oayer"
              disabled={reloadLatestDisabled}
              title={t('request.reload_latest_hint')}
              onClick={onReloadLatest}
            >
              ↻ {t('request.reload_latest')}
            </button>
          )}
        </span>
      </div>

      {/* 탭 버튼 */}
      <div data-tour="oayer-tabs" style={{ display: 'flex', gap: 0, marginBottom: 16, borderBottom: '2px solid var(--border)' }}>
        {([
          { key: 'table', label: t('request.ovl_tab_table') },
          { key: 'info',  label: t('request.ovl_tab_info') },
        ] as const).map(tab => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setOayerInfoTab(tab.key)}
            style={{
              padding: '8px 20px',
              fontSize: '0.9rem',
              fontWeight: oayerInfoTab === tab.key ? 700 : 400,
              color: oayerInfoTab === tab.key ? 'var(--accent)' : 'var(--text-secondary)',
              background: 'none',
              border: 'none',
              borderBottom: oayerInfoTab === tab.key ? '2px solid var(--accent)' : '2px solid transparent',
              marginBottom: -2,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            {tab.label}
            {tab.key === 'info' && infoHasData && (
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#4CAF50', display: 'inline-block' }} />
            )}
          </button>
        ))}
      </div>

      {/* 탭 1: OVL Layer 목록 */}
      {oayerInfoTab === 'table' && (
        <>
          <div className="wizard-table-toolbar">
            <div className="wizard-table-toolbar-group" title={stLockTitle} style={stLocked ? { cursor: 'not-allowed' } : undefined}>
              <span className="wizard-table-toolbar-label">{t('request.col_st_o')}:</span>
              <button type="button" className="th-header-btn" disabled={stLocked} style={stLockStyle} onClick={() => handleOayerSetAll('st', 'O')}>{t('request.btn_all_o')}</button>
              <button type="button" className="th-header-btn" disabled={stLocked} style={stLockStyle} onClick={() => handleOayerSetAll('st', 'X')}>{t('request.btn_all_x')}</button>
              <button type="button" className="th-header-btn" disabled={stLocked} style={stLockStyle} onClick={() => handleOayerResetField('st')}>{t('request.btn_reset')}</button>
            </div>
            {/* claude 수정 (2026-11-10): 요청 기준 '모두 미진행·기등록·layer삭제' 버튼 추가(ST X 행 대상), 값은 상수로 */}
            <div className="wizard-table-toolbar-group">
              <span className="wizard-table-toolbar-label">{t('request.col_new_or_copy')}:</span>
              <button type="button" className="th-header-btn" onClick={() => handleOayerSetAll('new_or_copy', NOC_NEW)}>{t('request.btn_all_new')}</button>
              <button type="button" className="th-header-btn" onClick={() => handleOayerSetAll('new_or_copy', NOC_BORROW)}>{t('request.btn_all_copy')}</button>
              <button type="button" className="th-header-btn" onClick={() => handleOayerSetAll('new_or_copy', NOC_NOT_PROCEEDING)}>{t('request.btn_all_not_proceeding')}</button>
              <button type="button" className="th-header-btn" onClick={() => handleOayerSetAll('new_or_copy', NOC_REGISTERED)}>{t('request.btn_all_registered')}</button>
              <button type="button" className="th-header-btn" onClick={() => handleOayerSetAll('new_or_copy', NOC_LAYER_DELETE)}>{t('request.btn_all_layer_delete')}</button>
              <button type="button" className="th-header-btn" onClick={() => handleOayerResetField('new_or_copy')}>{t('request.btn_reset')}</button>
            </div>
            <div className="wizard-table-toolbar-group" style={{ marginLeft: 'auto' }}>
              {oayerFilterSets.map(fs => (
                <span key={fs.id} title={stLockTitle} style={stLocked ? { display: 'inline-flex', cursor: 'not-allowed' } : undefined}>
                  <button
                    type="button"
                    className="th-header-btn"
                    title={stLocked ? undefined : t('request.filter_apply_hint' as never) as string}
                    disabled={stLocked}
                    style={stLockStyle}
                    onClick={() => handleOayerApplyFilter(fs.id)}
                  >
                    {fs.label}
                  </button>
                </span>
              ))}
              <button type="button" className="th-header-btn" onClick={() => setOayerFilterModalOpen(true)}>{t('request.btn_add_filter')}</button>
            </div>
          </div>
          <div className="wizard-table-wrapper" data-tour="oayer-table" ref={cellSel.containerRef}>
            <table className="wizard-table" style={{ userSelect: cellSel.isDragging ? 'none' : undefined }} onPaste={(e) => cellSel.onCellPaste(e, renderedOayerIds)}>
              <colgroup>
                <col style={{ width: 44 }} />
                <col /><col /><col /><col />
                <col className="sd-column" />
                <col /><col /><col /><col /><col /><col />
              </colgroup>
              <thead>
                <tr>
                  <th style={{ width: 44, textAlign: 'center' }}>No</th>
                  <th style={{ width: 'auto' }}>{t('request.col_updated_date')}</th>
                  <th style={{ width: 'auto' }}>{t('request.process_id')}</th>
                  <th style={{ width: 'auto' }}>{t('request.col_sp')}</th>
                  <th style={{ width: 'auto' }}>{t('request.col_sd')}</th>
                  <th style={{ width: 'auto' }}>{t('request.col_layer')}</th>
                  <th style={{ width: 'auto' }}>{t('request.col_pp')}</th>
                  <th style={{ width: 'auto' }}>{t('request.col_st_o')}</th>
                  <th style={{ width: 'auto' }}>{t('request.col_new_or_copy')}</th>
                  <th style={{ width: 'auto' }}>{t('request.col_product_name')}</th>
                  <th style={{ width: 'auto' }}>{t('request.col_step')}</th>
                </tr>
              </thead>
              <tbody>
                {renderedOayerRows.map((row, idx) => {
                  const rowInactive = isRowInactive(row.st);
                  const isRegistered = row.new_or_copy === '기등록';
                  // 회색 처리는 기등록과 동일하게 st==='X' 행에도 적용한다(편집 가능 여부와는 무관 — 그건 각자 다른 조건으로 유지).
                  const greyBg = isRegistered || rowInactive;
                  const stError = errors[`oayer_stnoc_${row.id}_st`];
                  const nocError = errors[`oayer_stnoc_${row.id}_new_or_copy`];
                  // claude 수정 (2026-12-21): 자동 '차용'·'신규' 변경 강조 — 사용자가 값을 다시 바꾸면 강조도 사라진다
                  const autoBorrowed = autoBorrowRowIds.has(row.id) && row.new_or_copy === NOC_BORROW;
                  const autoNewed = autoNewRowIds.has(row.id) && row.new_or_copy === NOC_NEW;
                  const autoNocTitle = autoBorrowed ? t('request.auto_borrow_cell_title') : autoNewed ? t('request.auto_new_cell_title') : undefined;
                  // claude 수정 (2026-11-16): '자동 미진행' 키워드 잠금 — ST·요청 기준 칸 비활성 + 이유 툴팁(마우스 이벤트를 칸이 받도록 입력은 pointer-events 끔)
                  const npLocked = npLockedRowIds.has(row.id);
                  const npLockTitle = npLocked ? t('request.np_keyword_locked_title') : undefined;
                  // claude 수정 (2026-11-27): 공유 필터 잠금 — ST·요청 기준 칸 비활성 + 이유 툴팁('자동 미진행' 잠금이 먼저 보인다)
                  const sfLocked = sharedFilterLockedRowIds.has(row.id);
                  const sfLockTitle = sfLocked ? t('request.shared_filter_locked_title') : undefined;
                  const regBg = '#e5e7eb';
                  const cellProps = (col: string, bg?: string, extra?: React.CSSProperties) => ({
                    onMouseDown: (e: React.MouseEvent) => cellSel.onCellMouseDown(row.id, col, e),
                    onMouseEnter: () => cellSel.onCellMouseEnter(row.id, col, renderedOayerIds),
                    style: {
                      backgroundColor: bg,
                      ...extra,
                      ...(cellSel.isCellSelected(row.id, col) ? { boxShadow: 'inset 0 0 0 9999px rgba(37, 99, 235, 0.12)' } : {}),
                    } as React.CSSProperties,
                  });
                  return (
                    // claude 수정 (2026-12-13): 포피바라 답의 [#번호] 이동 버튼이 이 행을 찾도록 행 id 를 단다
                    <tr key={row.id} data-popy-row={row.id} className={autoChangeFlashRowIds.has(row.id) ? AUTO_CHANGE_FLASH_CLASS : undefined}>
                      <td style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>{idx + 1}</td>
                      <td style={{ backgroundColor: greyBg ? regBg : undefined }}><input value={row.updated ?? ''} readOnly style={{ background: greyBg ? regBg : undefined, color: '#666' }} /></td>
                      <td {...cellProps('process_id', greyBg ? regBg : undefined)}><input value={row.process_id} readOnly={rowInactive || isRegistered || row.loaded} disabled={rowInactive || isRegistered} onChange={(e) => handleOayerChange(row.id, 'process_id', e.target.value)} style={{ backgroundColor: greyBg ? regBg : undefined }} /></td>
                      <td {...cellProps('sp', greyBg ? regBg : undefined)}><input value={row.sp} readOnly={rowInactive || isRegistered || row.loaded} disabled={rowInactive || isRegistered} onChange={(e) => handleOayerChange(row.id, 'sp', e.target.value)} style={{ backgroundColor: greyBg ? regBg : undefined }} /></td>
                      <td {...cellProps('sd', greyBg ? regBg : undefined)}><input value={row.sd} readOnly={rowInactive || isRegistered || row.loaded} disabled={rowInactive || isRegistered} onChange={(e) => handleOayerChange(row.id, 'sd', e.target.value)} style={{ backgroundColor: greyBg ? regBg : undefined }} /></td>
                      <td {...cellProps('layerid', greyBg ? regBg : undefined)}><input value={row.layerid ?? ''} readOnly={rowInactive || isRegistered || row.loaded} disabled={rowInactive || isRegistered} onChange={(e) => handleOayerChange(row.id, 'layerid', e.target.value)} style={{ backgroundColor: greyBg ? regBg : undefined }} /></td>
                      <td {...cellProps('pp', greyBg ? regBg : undefined)}><input value={row.pp} readOnly={rowInactive || isRegistered || row.loaded} disabled={rowInactive || isRegistered} onChange={(e) => handleOayerChange(row.id, 'pp', e.target.value)} style={{ backgroundColor: greyBg ? regBg : isValidationKeywordRow(row.pp) ? VALIDATION_CELL_COLOR : undefined }} /></td>
                      <td {...cellProps('st', greyBg ? regBg : undefined)} className={stError ? 'field-error-target' : undefined} title={npLockTitle ?? sfLockTitle ?? stLockTitle}>
                        <AutocompleteInput
                          value={row.st}
                          onChange={(v) => handleOayerChange(row.id, 'st', v)}
                          options={ST_OPTIONS}
                          // claude 수정 (2026-11-06): ST 를 먼저 고르도록 순서를 강제해, 요청 기준(기등록/layer삭제/미진행)으로 ST 를 'X' 에 잠그지 않는다.
                          disabled={stLocked || npLocked || sfLocked}
                          inputStyle={{
                            backgroundColor: greyBg ? regBg : ST_CELL_COLOR[row.st],
                            ...(stLocked || npLocked || sfLocked ? { pointerEvents: 'none' as const } : {}),
                            ...(stError ? { border: '1px solid var(--danger)' } : {}),
                          }}
                          dropdownFontSize="0.7rem"
                          dropdownDirection="up"
                          disableFilter
                        />
                      </td>
                      <td {...cellProps('new_or_copy')} className={nocError ? 'field-error-target' : undefined} title={npLockTitle ?? sfLockTitle ?? autoNocTitle} data-auto-borrow={autoBorrowed ? 'true' : undefined} data-auto-new={autoNewed ? 'true' : undefined}>
                        <AutocompleteInput
                          value={row.new_or_copy}
                          onChange={(v) => handleOayerChange(row.id, 'new_or_copy', v)}
                          // claude 수정 (2026-11-06): ST 를 고른 뒤에만 입력 — ST 공란이면 비활성. ST 가 O 계열이면 신규/차용, X 면 기등록/layer삭제/미진행
                          options={nocOptionsForSt(row.st)}
                          disabled={!isNocEditable(row.st) || npLocked || sfLocked}
                          inputStyle={{
                            ...(npLocked || sfLocked ? { pointerEvents: 'none' as const } : {}),
                            backgroundColor: row.new_or_copy === '차용' ? '#93c5fd' : row.new_or_copy === 'layer삭제' ? '#fef08a' : undefined,
                            ...(autoBorrowed || autoNewed ? { outline: `2px solid ${AUTO_BORROW_HIGHLIGHT_COLOR}`, outlineOffset: '-2px', fontWeight: 700 } : {}),
                            ...(nocError ? { border: '1px solid var(--danger)' } : {}),
                          }}
                          dropdownFontSize="0.7rem"
                          dropdownDirection="up"
                          disableFilter
                        />
                      </td>
                      <td {...cellProps('product_name', greyBg ? regBg : undefined)}><input value={row.product_name} readOnly={rowInactive || isRegistered} disabled={rowInactive || isRegistered} onChange={(e) => handleOayerChange(row.id, 'product_name', e.target.value)} className={errors[`oayer_noc_${row.id}_product_name`] ? 'field-error-target' : undefined} style={{ backgroundColor: greyBg ? regBg : undefined, ...(errors[`oayer_noc_${row.id}_product_name`] ? { border: '1px solid var(--danger)' } : {}) }} /></td>
                      <td {...cellProps('step', greyBg ? regBg : undefined)}><input value={row.step} readOnly={rowInactive || isRegistered} disabled={rowInactive || isRegistered} onChange={(e) => handleOayerChange(row.id, 'step', e.target.value)} className={errors[`oayer_noc_${row.id}_step`] ? 'field-error-target' : undefined} style={{ backgroundColor: greyBg ? regBg : undefined, ...(errors[`oayer_noc_${row.id}_step`] ? { border: '1px solid var(--danger)' } : {}) }} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* 탭 2: OVL 정보 */}
      {oayerInfoTab === 'info' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          {/* Partial Shot 계측 필요 */}
          <div data-tour="oayer-partial-shot" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
              <label className="form-label" style={{ marginBottom: 0, whiteSpace: 'nowrap' }}>
                {t('request.partial_shot')} <span className="required">*</span>
                <GuideBadge fk="step4_partial_shot" tk={t('guide.feat.step4_partial_shot' as never)} />
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                {(['O', 'X'] as const).map(val => (
                  <button
                    key={val}
                    type="button"
                    className={`map-type-btn${detail.partial_shot === val ? ' active' : ''}`}
                    onClick={() => {
                      setDetail(prev => ({ ...prev, partial_shot: prev.partial_shot === val ? '' : val }));
                      if (errors['partial_shot']) setErrors(prev => ({ ...prev, partial_shot: '' }));
                    }}
                    disabled={oayerInfoLocked}
                  >
                    {val}
                  </button>
                ))}
              </div>
            </div>
            {errors['partial_shot'] && <span className="form-error">{errors['partial_shot']}</span>}
          </div>

          {/* TBV/TLV */}
          <div data-tour="oayer-info-tbvtlv" style={{ borderTop: '1px solid var(--border)', paddingTop: 20 }}>
            <label className="form-label" style={{ marginBottom: 20 }}>
              {t('request.tbvtlv')}
              <GuideBadge fk="step4_tbvtlv" tk={t('guide.feat.step4_tbvtlv' as never)} />
              {!hasTbvtlv && (
                <span style={{ marginLeft: 10, fontSize: 12, fontWeight: 400, color: 'var(--text-muted)' }}>
                  ({t('request.tbvtlv_no_data')})
                </span>
              )}
            </label>

            {!hasTbvtlv ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0 }}>{t('request.tbvtlv_no_data')}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

                {/* 두께 선택 — Partial Shot과 동일한 버튼 토글 */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <label className="form-label" style={{ marginBottom: 0, whiteSpace: 'nowrap' }}>{t('request.tbvtlv_thickness')}</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {(['tbvtlv_thickness_10', 'tbvtlv_thickness_15'] as const).map((key) => {
                      const val = t(`request.${key}` as never);
                      return (
                        <button
                          key={key}
                          type="button"
                          className={`map-type-btn${detail.tbvtlv_thickness === val ? ' active' : ''}`}
                          onClick={() => setDetail(prev => ({ ...prev, tbvtlv_thickness: prev.tbvtlv_thickness === val ? '' : val }))}
                          disabled={oayerInfoLocked}
                        >
                          {val}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* SD 선택 */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>{t('request.tbvtlv_sd_select')}</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {availableTbvtlvSds.length > 0 ? availableTbvtlvSds.map(sd => {
                      const isSelected = tbvtlvSdsSelected[0] === sd;
                      return (
                        <button
                          key={sd}
                          type="button"
                          className={`map-type-btn${isSelected ? ' active' : ''}`}
                          onClick={() => handleTbvtlvSdClick(sd, isSelected)}
                          disabled={oayerInfoLocked}
                        >
                          {sd}
                        </button>
                      );
                    }) : (
                      <span style={{ fontSize: 13, color: '#999' }}>{t('request.tbvtlv_all_sd_added')}</span>
                    )}
                  </div>
                </div>

                {/* 비고 — X/Y 좌표 표 (엑셀 붙여넣기 지원) */}
                {/* claude 수정 (2026-12-02): '+ 추가' 전 비고가 남은 채 '다음'을 누르면 이 블록을 빨간 박스로 깜빡인다(data-error-box) */}
                <div data-error-box={ERROR_BOX_TBVTLV_NOTE} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>{t('request.tbvtlv_note')}</label>
                  {!oayerInfoLocked && tbvtlvSdsSelected.length === 0 && availableTbvtlvSds.length > 0 && (
                    <span data-testid="tbvtlv-select-sd-first" style={{ fontSize: 13, color: 'var(--text-muted)' }}>{t('request.tbvtlv_select_sd_first')}</span>
                  )}
                  <table style={{ borderCollapse: 'collapse', width: 'fit-content', fontSize: '0.82rem' }}>
                    <thead>
                      <tr>
                        <th style={tbvThHeadStyle}>{t('request.tbvtlv_no')}</th>
                        <th style={tbvThHeadStyle}>{t('request.tbvtlv_x')}</th>
                        <th style={tbvThHeadStyle}>{t('request.tbvtlv_y')}</th>
                        {/* claude 수정 (2026-12-02): 사용자 피드백 — TARGET 헤더의 '*' 표시 제거(필수 검사는 유지) */}
                        <th style={tbvThHeadStyle}>{t('request.tbvtlv_target')}</th>
                        <th style={tbvThHeadStyle}>{t('request.tbvtlv_used')}</th>
                        <th style={{ ...tbvThHeadStyle, width: 50 }} />
                      </tr>
                    </thead>
                    <tbody>
                      {tbvtlvNoteRows.map((row, idx) => (
                        <tr key={row.id}>
                          <td style={{ ...tbvTdStyle, color: 'var(--text-muted)', fontWeight: 600 }}>{idx + 1}</td>
                          <td style={tbvTdStyle}>
                            <input
                              value={row.x}
                              onChange={(e) => handleTbvtlvRowChange(row.id, 'x', e.target.value)}
                              onPaste={(e) => handleTbvtlvCoordPaste(e, idx, 'x')}
                              disabled={tbvtlvNoteLocked}
                              style={{ width: 80, border: '1px solid var(--border)', borderRadius: 4, padding: '4px 6px', fontSize: '0.82rem', textAlign: 'center', ...(tbvtlvNoteLocked ? tbvLockedInputStyle : {}) }}
                            />
                          </td>
                          <td style={tbvTdStyle}>
                            <input
                              value={row.y}
                              onChange={(e) => handleTbvtlvRowChange(row.id, 'y', e.target.value)}
                              onPaste={(e) => handleTbvtlvCoordPaste(e, idx, 'y')}
                              disabled={tbvtlvNoteLocked}
                              style={{ width: 80, border: '1px solid var(--border)', borderRadius: 4, padding: '4px 6px', fontSize: '0.82rem', textAlign: 'center', ...(tbvtlvNoteLocked ? tbvLockedInputStyle : {}) }}
                            />
                          </td>
                          {idx === 0 && (
                            // claude 수정 (2026-12-02): 사용자 피드백 — 입력칸이 합친 칸 높이를 채우고, 예시 문구(placeholder)를 보인다
                            <td style={tbvTargetInputTdStyle} rowSpan={tbvtlvNoteRows.length}>
                              <input
                                data-testid="tbvtlv-target-input"
                                value={tbvtlvTarget}
                                onChange={(e) => handleTbvtlvTargetChange(e.target.value)}
                                disabled={tbvtlvNoteLocked}
                                placeholder={t('request.tbvtlv_target_placeholder')}
                                style={{ ...tbvTargetFillInputStyle, border: `1px solid ${errors[TBVTLV_TARGET_ERROR_KEY] ? 'var(--danger)' : 'var(--border)'}`, borderRadius: 4, padding: '4px 6px', fontSize: '0.82rem', textAlign: 'center', ...(tbvtlvNoteLocked ? tbvLockedInputStyle : {}) }}
                              />
                            </td>
                          )}
                          <td style={tbvTdStyle}>
                            <select
                              value={row.used}
                              onChange={(e) => handleTbvtlvRowChange(row.id, 'used', e.target.value as 'O' | 'X')}
                              disabled={tbvtlvNoteLocked}
                              style={{ border: '1px solid var(--border)', borderRadius: 4, padding: '4px', fontSize: '0.8rem', ...(tbvtlvNoteLocked ? tbvLockedInputStyle : {}) }}
                            >
                              <option value="O">O</option>
                              <option value="X">X</option>
                            </select>
                          </td>
                          <td style={tbvTdStyle}>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              style={{ fontSize: 11, padding: '2px 7px' }}
                              onClick={() => handleTbvtlvRowDelete(row.id)}
                              disabled={tbvtlvNoteLocked}
                            >
                              {t('common.delete')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={handleTbvtlvRowAdd} disabled={tbvtlvNoteLocked}>
                      + {t('request.tbvtlv_row_add')}
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ whiteSpace: 'nowrap' }}
                      disabled={oayerInfoLocked || tbvtlvSdsSelected.length === 0}
                      onClick={handleTbvtlvEntryAdd}
                    >
                      + {t('request.tbvtlv_add')}
                    </button>
                  </div>
                  {errors[TBVTLV_TARGET_ERROR_KEY] && <span className="form-error">{errors[TBVTLV_TARGET_ERROR_KEY]}</span>}
                </div>

                {/* 추가된 항목 — 가로로 나란히(줄바꿈), 각 표는 내용 크기에 맞춘 읽기전용 표 */}
                {(detail.tbvtlv_entries ?? []).length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label className="form-label" style={{ marginBottom: 0 }}>{t('request.tbvtlv_entries_label')}</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
                      {(detail.tbvtlv_entries ?? []).map((entry, idx) => (
                        <div key={idx} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', padding: '10px 14px', width: 'fit-content' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
                            <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                              {t('request.tbvtlv_sd_select')}: <b style={{ color: 'var(--text-primary)' }}>{entry.sds.join(', ')}</b>
                            </span>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              style={{ fontSize: 11, padding: '2px 7px' }}
                              onClick={() =>
                                setDetail(prev => ({
                                  ...prev,
                                  tbvtlv_entries: (prev.tbvtlv_entries ?? []).filter((_, i) => i !== idx),
                                }))
                              }
                              disabled={oayerInfoLocked}
                            >
                              {t('common.delete')}
                            </button>
                          </div>
                          {entry.noteRows && entry.noteRows.length > 0 ? (
                            <table style={{ borderCollapse: 'collapse', width: 'fit-content', fontSize: '0.8rem' }}>
                              <thead>
                                <tr>
                                  <th style={tbvThHeadStyle}>{t('request.tbvtlv_no')}</th>
                                  <th style={tbvThHeadStyle}>{t('request.tbvtlv_x')}</th>
                                  <th style={tbvThHeadStyle}>{t('request.tbvtlv_y')}</th>
                                  {/* claude 수정 (2026-12-01): TARGET 열 — SD 묶음당 한 칸(rowSpan), 이전 저장분은 '—' */}
                                  <th style={tbvThHeadStyle}>{t('request.tbvtlv_target')}</th>
                                  <th style={tbvThHeadStyle}>{t('request.tbvtlv_used')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {entry.noteRows.map((row, i) => (
                                  <tr key={row.id}>
                                    <td style={{ ...tbvTdStyle, color: 'var(--text-muted)', fontWeight: 600 }}>{i + 1}</td>
                                    <td style={tbvTdStyle}>{row.x || '—'}</td>
                                    <td style={tbvTdStyle}>{row.y || '—'}</td>
                                    {i === 0 && (
                                      <td style={tbvTargetTdStyle} rowSpan={entry.noteRows?.length}>{entry.target || '—'}</td>
                                    )}
                                    <td style={tbvTdStyle}>{row.used}</td>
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
                  </div>
                )}
              </div>
            )}
          </div>

        </div>
      )}
    </div>
  );
};

export default Step3;
