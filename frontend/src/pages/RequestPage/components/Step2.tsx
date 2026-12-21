import React from 'react';
import { useTranslation } from 'react-i18next';
import AutocompleteInput from '../../../components/AutocompleteInput';
import { JayerRow, FilterSet, GuideFeatureKey, ValidationSystemValue } from '../../../types';
import { ST_CELL_COLOR, VALIDATION_CELL_COLOR, VS_NA, isRowInactive, NOC_NEW, NOC_BORROW, NOC_NOT_PROCEEDING, NOC_REGISTERED, NOC_LAYER_DELETE, AUTO_BORROW_HIGHLIGHT_COLOR, AUTO_CHANGE_FLASH_CLASS } from '../constants';
import { isValidationKeywordRow, stripDateBracket, formatMultiItemId, nocOptionsForSt, isNocEditable } from '../helpers';
import { ValidationSystemBadge, ValidationSystemToggle } from '../../../components/ValidationSystem';
import { CellSelectionApi } from '../../../hooks/useCellSelection';
import { numberBoundaryMatch } from '../../../utils/specMatch';

interface Step2Props {
  jayerRows: JayerRow[];
  jayerFilterSets: FilterSet[];
  setJayerFilterModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  mappedJayerRowIds: Set<string>;
  jayerBarcodeCache: Record<string, { label: string; spec: string }[]>;
  errors: Partial<Record<string, string>>;
  handleJayerSetAll: (field: 'st' | 'new_or_copy', value: string) => void;
  handleJayerResetField: (field: 'st' | 'new_or_copy') => void;
  handleJayerApplyFilter: (filterId: string) => void;
  handleJayerChange: (id: string, field: keyof Omit<JayerRow, 'id'>, value: string) => void;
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
  validationSystem: ValidationSystemValue;
  /** 판정 키워드가 하나도 없어 대상/비대상을 고를 수 없는 문서인가('해당없음') */
  vsNotApplicable: boolean;
  onValidationSystemChange: (value: ValidationSystemValue) => void;
  /** claude 수정 (2026-10-20): 참조 요청서 '없음' 변경전/변경후 표가 켜져 있어 st 를 표가 정하는가 — st 칸·st 일괄 버튼·필터 적용을 잠근다 */
  stLocked: boolean;
  /** claude 수정 (2026-11-30): '최신값 다시 불러오기' 버튼 클릭(확인 모달을 연다) — 넘기지 않으면 버튼을 그리지 않는다(가이드 투어) */
  onReloadLatest?: () => void;
  /** 라인·조리법이 없어 다시 불러올 수 없는가 */
  reloadLatestDisabled?: boolean;
}

const ST_OPTIONS = ['O', 'O (D)', 'X'];
const EMPTY_ID_SET: ReadonlySet<string> = new Set();

const Step2: React.FC<Step2Props> = ({
  jayerRows,
  jayerFilterSets,
  setJayerFilterModalOpen,
  mappedJayerRowIds,
  jayerBarcodeCache,
  errors,
  handleJayerSetAll,
  handleJayerResetField,
  handleJayerApplyFilter,
  handleJayerChange,
  cellSel,
  autoBorrowRowIds = EMPTY_ID_SET,
  autoNewRowIds = EMPTY_ID_SET,
  autoChangeFlashRowIds = EMPTY_ID_SET,
  npLockedRowIds = EMPTY_ID_SET,
  sharedFilterLockedRowIds = EMPTY_ID_SET,
  GuideTourBadge,
  GuideBadge,
  validationSystem,
  vsNotApplicable,
  onValidationSystemChange,
  stLocked,
  onReloadLatest,
  reloadLatestDisabled = false,
}) => {
  const { t } = useTranslation();
  // claude 수정 (2026-10-20): 잠긴 버튼·칸은 마우스 이벤트를 받지 않게 해 감싼 요소의 툴팁이 뜨게 한다.
  const stLockTitle = stLocked ? t('request.st_locked_by_ref_doc') : undefined;
  const stLockStyle = stLocked ? { pointerEvents: 'none' as const, opacity: 0.4 } : undefined;
  // claude 수정 (2026-10-28): 'STEP 정렬' 토글 폐지 — 항상 sortOrder 순(SP 정렬은 '다음'·'상신' 시 자동 적용)
  const renderedJayerRows = [...jayerRows].sort((a, b) => a.sortOrder - b.sortOrder);
  const renderedJayerIds = renderedJayerRows.map(r => r.id);
  return (
    <div className="form-section">
      <div className="form-section-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          🔷 {t('request.job_li')}
          {GuideTourBadge}
          <GuideBadge fk="step3_jayer_table" tk={t('guide.feat.step3_jayer_table' as never)} />
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {/* claude 수정 (2026-10-20): Validation System 미선택 오류도 이 칸으로 이동해 빨간 상자로 강조되도록 문구를 보여 준다 */}
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }} data-tour="validation-system" data-error-box>
            <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              {t('request.validation_system')}
            </span>
            <ValidationSystemToggle
              value={validationSystem}
              notApplicable={vsNotApplicable}
              onChange={onValidationSystemChange}
            />
            {vsNotApplicable && <ValidationSystemBadge value={VS_NA} />}
            {errors.validation_system && <span className="form-error">{errors.validation_system}</span>}
          </span>
          <span style={{ fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-muted)' }}>
            {t('request.active_total_count', { active: jayerRows.filter(r => !isRowInactive(r.st)).length, total: jayerRows.length })}
          </span>
          {/* claude 수정 (2026-11-30): 마스터 DB 최신값으로 이 표를 다시 불러온다(변경 감지 자동 반려 문서 수정용) */}
          {onReloadLatest && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              data-testid="reload-latest-jayer"
              disabled={reloadLatestDisabled}
              title={t('request.reload_latest_hint')}
              onClick={onReloadLatest}
            >
              ↻ {t('request.reload_latest')}
            </button>
          )}
        </span>
      </div>
      {/* 일괄 설정 툴바 */}
      <div className="wizard-table-toolbar">
        <div className="wizard-table-toolbar-group" title={stLockTitle} style={stLocked ? { cursor: 'not-allowed' } : undefined}>
          <span className="wizard-table-toolbar-label">{t('request.col_st_j')}:</span>
          <button type="button" className="th-header-btn" disabled={stLocked} style={stLockStyle} onClick={() => handleJayerSetAll('st', 'O')}>{t('request.btn_all_o')}</button>
          <button type="button" className="th-header-btn" disabled={stLocked} style={stLockStyle} onClick={() => handleJayerSetAll('st', 'X')}>{t('request.btn_all_x')}</button>
          <button type="button" className="th-header-btn" disabled={stLocked} style={stLockStyle} onClick={() => handleJayerResetField('st')}>{t('request.btn_reset')}</button>
        </div>
        {/* claude 수정 (2026-11-10): 요청 기준 '모두 미진행·기등록·layer삭제' 버튼 추가(ST X 행 대상), 값은 상수로 */}
        <div className="wizard-table-toolbar-group">
          <span className="wizard-table-toolbar-label">{t('request.col_new_or_copy')}:</span>
          <button type="button" className="th-header-btn" onClick={() => handleJayerSetAll('new_or_copy', NOC_NEW)}>{t('request.btn_all_new')}</button>
          <button type="button" className="th-header-btn" onClick={() => handleJayerSetAll('new_or_copy', NOC_BORROW)}>{t('request.btn_all_copy')}</button>
          <button type="button" className="th-header-btn" onClick={() => handleJayerSetAll('new_or_copy', NOC_NOT_PROCEEDING)}>{t('request.btn_all_not_proceeding')}</button>
          <button type="button" className="th-header-btn" onClick={() => handleJayerSetAll('new_or_copy', NOC_REGISTERED)}>{t('request.btn_all_registered')}</button>
          <button type="button" className="th-header-btn" onClick={() => handleJayerSetAll('new_or_copy', NOC_LAYER_DELETE)}>{t('request.btn_all_layer_delete')}</button>
          <button type="button" className="th-header-btn" onClick={() => handleJayerResetField('new_or_copy')}>{t('request.btn_reset')}</button>
        </div>
        <div className="wizard-table-toolbar-group" style={{ marginLeft: 'auto' }}>
          {jayerFilterSets.map(fs => (
            <span key={fs.id} title={stLockTitle} style={stLocked ? { display: 'inline-flex', cursor: 'not-allowed' } : undefined}>
              <button
                type="button"
                className="th-header-btn"
                title={stLocked ? undefined : t('request.filter_apply_hint' as never) as string}
                disabled={stLocked}
                style={stLockStyle}
                onClick={() => handleJayerApplyFilter(fs.id)}
              >
                {fs.label}
              </button>
            </span>
          ))}
          <button type="button" className="th-header-btn" data-tour="jayer-filter" onClick={() => setJayerFilterModalOpen(true)}>{t('request.btn_add_filter')}</button>
          <GuideBadge fk="step3_jayer_filter" tk={t('guide.feat.step3_jayer_filter' as never)} />
        </div>
      </div>
      <div className="wizard-table-wrapper" data-tour="jayer-table" ref={cellSel.containerRef}>
        <table className="wizard-table" style={{ userSelect: cellSel.isDragging ? 'none' : undefined }} onPaste={(e) => cellSel.onCellPaste(e, renderedJayerIds)}>
          <colgroup>
            <col style={{ width: 44 }} />
            <col />
            <col />
            <col />
            <col />
            <col className="sd-column" />
            <col />
            <col />
            <col />
            <col />
            <col />
            <col />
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
              <th style={{ width: 'auto' }} data-tour="jayer-sync-cols">{t('request.col_st_j')}</th>
              <th style={{ width: 'auto' }} data-tour="jayer-sync-cols">{t('request.col_new_or_copy')}</th>
              <th style={{ width: 'auto' }} data-tour="jayer-sync-cols">{t('request.col_product_name')}</th>
              <th style={{ width: 'auto' }}>{t('request.col_step')}</th>
              <th style={{ width: 'auto' }}>{t('request.col_item_id')}</th>
            </tr>
          </thead>
          <tbody>
            {renderedJayerRows.map((row, idx) => {
              const rowInactive = isRowInactive(row.st);
              const isRegistered = row.new_or_copy === '기등록';
              // 회색 처리는 기등록과 동일하게 st==='X' 행에도 적용한다(편집 가능 여부와는 무관 — 그건 각자 다른 조건으로 유지).
              const greyBg = isRegistered || rowInactive;
              const stError = errors[`jayer_stnoc_${row.id}_st`];
              const nocError = errors[`jayer_stnoc_${row.id}_new_or_copy`];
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
              const itemIdError = errors[`jayer_noc_${row.id}_item_id`];
              const regBg = '#e5e7eb';
              // 편집 셀 공통 props: 셀 선택(드래그/Ctrl) + 선택 하이라이트
              const cellProps = (col: string, bg?: string, extra?: React.CSSProperties) => ({
                onMouseDown: (e: React.MouseEvent) => cellSel.onCellMouseDown(row.id, col, e),
                onMouseEnter: () => cellSel.onCellMouseEnter(row.id, col, renderedJayerIds),
                style: {
                  backgroundColor: bg,
                  ...extra,
                  ...(cellSel.isCellSelected(row.id, col) ? { boxShadow: 'inset 0 0 0 9999px rgba(37, 99, 235, 0.12)' } : {}),
                } as React.CSSProperties,
              });
              return (
                // claude 수정 (2026-12-13): 포피바라 답의 [#번호] 이동 버튼이 이 행을 찾도록 행 id 를 단다
                <tr
                  key={row.id}
                  data-popy-row={row.id}
                  className={[mappedJayerRowIds.has(row.id) ? 'row-mapped' : '', autoChangeFlashRowIds.has(row.id) ? AUTO_CHANGE_FLASH_CLASS : ''].filter(Boolean).join(' ')}
                >
                  <td style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>{idx + 1}</td>
                  <td style={{ backgroundColor: greyBg ? regBg : undefined }}><input value={row.updated ?? ''} readOnly style={{ background: greyBg ? regBg : undefined, color: '#666' }} /></td>
                  <td {...cellProps('process_id', greyBg ? regBg : undefined)}><input value={row.process_id} readOnly={rowInactive || isRegistered || row.loaded} disabled={rowInactive || isRegistered} onChange={(e) => handleJayerChange(row.id, 'process_id', e.target.value)} style={{ backgroundColor: greyBg ? regBg : undefined }} /></td>
                  <td {...cellProps('sp', greyBg ? regBg : undefined)}><input value={row.sp} readOnly={rowInactive || isRegistered || row.loaded} disabled={rowInactive || isRegistered} onChange={(e) => handleJayerChange(row.id, 'sp', e.target.value)} style={{ backgroundColor: greyBg ? regBg : undefined }} /></td>
                  <td {...cellProps('sd', greyBg ? regBg : undefined)}><input value={row.sd} readOnly={rowInactive || isRegistered || row.loaded} disabled={rowInactive || isRegistered} onChange={(e) => handleJayerChange(row.id, 'sd', e.target.value)} style={{ backgroundColor: greyBg ? regBg : undefined }} /></td>
                  <td {...cellProps('layerid', greyBg ? regBg : undefined)}><input value={row.layerid ?? ''} readOnly={rowInactive || isRegistered || row.loaded} disabled={rowInactive || isRegistered} onChange={(e) => handleJayerChange(row.id, 'layerid', e.target.value)} style={{ backgroundColor: greyBg ? regBg : undefined }} /></td>
                  <td {...cellProps('pp', greyBg ? regBg : undefined)}><input value={row.pp} readOnly={rowInactive || isRegistered || row.loaded} disabled={rowInactive || isRegistered} onChange={(e) => handleJayerChange(row.id, 'pp', e.target.value)} style={{ backgroundColor: greyBg ? regBg : isValidationKeywordRow(row.pp) ? VALIDATION_CELL_COLOR : undefined }} /></td>
                  <td {...cellProps('st', greyBg ? regBg : undefined)} data-tour="jayer-sync-cols" className={stError ? 'field-error-target' : undefined} title={npLockTitle ?? sfLockTitle ?? stLockTitle}>
                    <AutocompleteInput
                      value={row.st}
                      onChange={(v) => handleJayerChange(row.id, 'st', v)}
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
                  <td {...cellProps('new_or_copy')} data-tour="jayer-sync-cols" className={nocError ? 'field-error-target' : undefined} title={npLockTitle ?? sfLockTitle ?? autoNocTitle} data-auto-borrow={autoBorrowed ? 'true' : undefined} data-auto-new={autoNewed ? 'true' : undefined}>
                    <AutocompleteInput
                      value={row.new_or_copy}
                      onChange={(v) => handleJayerChange(row.id, 'new_or_copy', v)}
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
                  <td data-jtour={`product_name-${idx}`} data-tour="jayer-sync-cols" {...cellProps('product_name', greyBg ? regBg : undefined)}><input value={row.product_name} readOnly={rowInactive || isRegistered} disabled={rowInactive || isRegistered} onChange={(e) => handleJayerChange(row.id, 'product_name', e.target.value)} placeholder={idx === 0 ? (t('request.product_name_example_placeholder' as never) as string) : undefined} className={errors[`jayer_noc_${row.id}_product_name`] ? 'field-error-target' : undefined} style={{ backgroundColor: greyBg ? regBg : undefined, ...(errors[`jayer_noc_${row.id}_product_name`] ? { border: '1px solid var(--danger)' } : {}) }} /></td>
                  <td data-jtour={`step-${idx}`} {...cellProps('step', greyBg ? regBg : undefined)}><input value={row.step} readOnly={rowInactive || isRegistered} disabled={rowInactive || isRegistered} onChange={(e) => handleJayerChange(row.id, 'step', e.target.value)} className={errors[`jayer_noc_${row.id}_step`] ? 'field-error-target' : undefined} style={{ backgroundColor: greyBg ? regBg : undefined, ...(errors[`jayer_noc_${row.id}_step`] ? { border: '1px solid var(--danger)' } : {}) }} /></td>
                  <td data-jtour={`item_id-${idx}`} className={itemIdError ? 'field-error-target' : undefined} {...cellProps('item_id', greyBg ? regBg : undefined, { minWidth: 160 })}>
                    <AutocompleteInput
                      value={row.item_id}
                      onChange={(v) => handleJayerChange(row.id, 'item_id', v)}
                      options={(jayerBarcodeCache[row.id] ?? [])
                        .filter((o) => !row.step || numberBoundaryMatch(o.spec, row.step))
                        .map((o) => o.label)}
                      disabled={rowInactive || isRegistered}
                      style={{ backgroundColor: greyBg ? regBg : undefined }}
                      inputStyle={itemIdError ? { border: '1px solid var(--danger)' } : undefined}
                      dropdownDirection="up"
                      dropdownFontSize="0.7rem"
                      disableFilter
                      multiSelect
                      multiSelectIdentity={stripDateBracket}
                      formatMultiValue={formatMultiItemId}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default Step2;
