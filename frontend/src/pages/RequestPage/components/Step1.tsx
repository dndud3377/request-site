import React from 'react';
import { useTranslation } from 'react-i18next';
import FormSelect from '../../../components/FormSelect';
import AutocompleteInput from '../../../components/AutocompleteInput';
import { DetailFormState, FlowChartRow, LayerStepOption, RequestDocument, GuideFeatureKey, MergeRefMode, MergeTable } from '../../../types';
import { OPTION_REQUEST_PURPOSE, OPTION_OTHER_PURPOSE, OTHER_PURPOSE_LAB, isMergePurposeSelected, MERGE_REF_MODE_ENABLED, MERGE_ENABLED_PURPOSES, isOverlayPurpose, overlayExclusiveConflicts, MERGE_PANEL_ERROR_KEYS } from '../constants';
import { ManualPairsLayerCheck, PairAfterLookupRow } from '../helpers';
import BeforeAfterPanel, { BaField, BaSide } from './BeforeAfterPanel';
import AdiCdPanel, { AdiCdField, AdiCdSide } from './AdiCdPanel';
import AdiCdTargetsPanel from './AdiCdTargetsPanel';
import RichTextEditor from '../../../components/RichTextEditor';
import { toRichEditorValue } from '../../../utils/richNote';

// claude 수정 (2026-12-18): 특이사항·변경 요청 목적 편집기 고정 높이(px) — 캡처 이미지가 들어가도 페이지가 늘어나지 않게 한다.
const PURPOSE_NOTE_EDITOR_HEIGHT = 320;

interface Step1Props {
  detail: DetailFormState;
  errors: Partial<Record<string, string>>;
  isOnlyMap: boolean;
  /** Backbone 조합 영역이 필수인가 — J-layer 에 st='O 계열' 활성 행이 있을 때만 참 */
  bbEntriesRequired: boolean;
  /** '연구소 제품'을 고를 수 있는가 — 요청 목적이 Only MAP 일 때만 참 */
  isLabProductAllowed: boolean;
  /** R/고정 후결자 합의 이력이 있어 요청 목적·라인·조합법·제품 이름·조리법을 바꿀 수 없는가 (map_info_locked) */
  mapInfoLocked: boolean;
  lineOptions: string[];
  processOptions: string[];
  productOptions: string[];
  /** 라인+조합법(고정) 범위의 제품 이름 전체 목록 — 존재 검증·입력칸 활성화 여부 판단용. */
  productOptionsBroad: string[];
  processIdOptions: string[];
  FlowProductOptions: Record<string, string[]>;
  FlowProcessIdOptions: Record<string, string[]>;
  FlowLayerIdOptions: Record<string, LayerStepOption[]>;
  BbProductOptions: Record<string, string[]>;
  BbProductidOptions: Record<string, string[]>;
  refDocLabel: string;
  setRefDocLabel: React.Dispatch<React.SetStateAction<string>>;
  refDocId: number | null;
  setRefDocId: React.Dispatch<React.SetStateAction<number | null>>;
  approvedDocs: RequestDocument[];
  productionDate: string;
  setProductionDate: React.Dispatch<React.SetStateAction<string>>;
  handleDetailChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => void;
  handleDetailSet: (name: string, value: string | string[]) => void;
  handlePartidSelectionBlur: () => void;
  handleRequestPurposeSelect: (val: string) => void;
  /** 'Overlay만 변경' 단독 규칙과 충돌하는 상세 목적 클릭 — 확인 모달을 띄운다(conflicts = 해제될 기존 항목) */
  requestOverlayExclusive: (clicked: string, conflicts: string[]) => void;
  // claude 수정 (2026-10-19): 참조 요청서 '없음' 표가 정한 상세 목적(null 이면 자동 선택 없음) — 버튼 잠금 판정용
  autoOtherPurpose: string[] | null;
  handleRefDocSelect: (label: string) => void;
  handleMergeClick: () => void;
  handleMergeReselect: () => void;
  hasMergeSnapshot: boolean;
  /** 변경전/변경후 표에서 AFTER 가 실제 행과 연결됐을 때 지금 비활성/기등록인지 보여주는 데 쓴다 */
  jayerRows: PairAfterLookupRow[];
  oayerRows: PairAfterLookupRow[];
  baSameCount: number;
  // claude 수정 (2026-10-16): 참조 요청서 '없음' 모드 — PP 접두사 구분·J/O 표 대조 결과(그대로 전달만 한다)
  baManualCheck: ManualPairsLayerCheck | null;
  /** claude 수정 (2026-10-20): 요청 기준 충돌을 일으키는 변경후 행 id(그대로 전달만 한다) */
  baNocConflictPairIds: Set<string>;
  baSelBefore: string | null;
  baSelAfter: string | null;
  handleBaSelect: (side: BaSide, id: string) => void;
  handleBaApply: () => void;
  handleBaUnpair: (index: number) => void;
  handleMergeModeSelect: (mode: MergeRefMode) => void;
  handleBaCellChange: (pairId: string, side: BaSide, field: BaField, value: string) => void;
  handleBaCellBlur: (pairId: string, side: BaSide) => void;
  handleBaPasteRaw: (pairId: string, side: BaSide, raw: string) => void;
  handleBaTableChange: (pairId: string, table: MergeTable) => void;
  handleBaAddRow: () => void;
  handleBaResetRow: (pairId: string) => void;
  /** claude 수정 (2026-10-20): '없음' 변경전/변경후 표 확정 — 확정 시점에 J/O 표의 st 를 정한다 */
  handleBaConfirm: () => void;
  handleBaEdit: () => void;
  handleFlowChange: (id: string, field: keyof Omit<FlowChartRow, 'id'>, value: string) => void;
  handleFlowStepBlur: (rowId: string, field: 'step_from' | 'step_to') => void;
  handleFlowStepSelect: (rowId: string, field: 'step_from' | 'step_to', index: number) => void;
  handleFlowOptionBlur: (rowId: string, field: 'product_name' | 'process_id') => void;
  handleFlowDeleteRow: (id: string) => void;
  handleFlowAddRow: () => void;
  handleBbEntryChange: (idx: number, field: 'location' | 'product' | 'process_id', value: string) => void;
  handleBbEntryDelete: (idx: number) => void;
  handleBbEntryAdd: () => void;
  isAdiCdSelected: boolean;
  handleAdiCdCellChange: (side: AdiCdSide, id: string, field: AdiCdField, value: string) => void;
  handleAdiCdAddRow: () => void;
  handleAdiCdRemoveRow: (side: AdiCdSide, id: string) => void;
  handleAdiCdPasteRaw: (side: AdiCdSide, raw: string, startRowId: string | null) => void;
  handleAdiCdToggleUnregistered: (side: 'before' | 'after', id: string, next: boolean) => void;
  /** '동일 변경 적용 대상' 표 — 표 안 행은 읽기 전용이고, 이 draft(입력 중인 값)만 편집한다. */
  adiCdTargetDraft: { partid_selection: string; process_id: string };
  /** claude 수정 (2026-12-02): '추가' 실패(미완성·중복) 문구 — 빈 문자열이면 표시 없음 */
  adiCdTargetDraftError: string;
  /** '동일 변경 적용 대상' draft의 제품 이름 옵션 — 라인+조합법(고정) 범위, 조리법을 먼저 고르면 좁혀짐. */
  adiCdTargetDraftProductOptions: string[];
  adiCdTargetDraftProcessIdOptions: string[];
  handleAdiCdTargetDraftChange: (field: 'partid_selection' | 'process_id', value: string) => void;
  handleAdiCdTargetAdd: () => void;
  handleAdiCdTargetDelete: (id: string) => void;
  /** 이 스텝 전체를 훑는 하이라이트 가이드 투어 배지 (섹션 제목 옆) */
  GuideTourBadge: React.ReactNode;
  GuideBadge: React.FC<{ fk: GuideFeatureKey; tk: string }>;
}

const Step1: React.FC<Step1Props> = ({
  detail,
  errors,
  isOnlyMap,
  bbEntriesRequired,
  isLabProductAllowed,
  mapInfoLocked,
  lineOptions,
  processOptions,
  productOptions,
  productOptionsBroad,
  processIdOptions,
  FlowProductOptions,
  FlowProcessIdOptions,
  FlowLayerIdOptions,
  BbProductOptions,
  BbProductidOptions,
  refDocLabel,
  setRefDocLabel,
  refDocId,
  setRefDocId,
  approvedDocs,
  productionDate,
  setProductionDate,
  handleDetailChange,
  handleDetailSet,
  handlePartidSelectionBlur,
  handleRequestPurposeSelect,
  requestOverlayExclusive,
  autoOtherPurpose,
  handleRefDocSelect,
  handleMergeClick,
  handleMergeReselect,
  hasMergeSnapshot,
  jayerRows,
  oayerRows,
  baSameCount,
  baManualCheck,
  baNocConflictPairIds,
  baSelBefore,
  baSelAfter,
  handleBaSelect,
  handleBaApply,
  handleBaUnpair,
  handleMergeModeSelect,
  handleBaCellChange,
  handleBaCellBlur,
  handleBaPasteRaw,
  handleBaTableChange,
  handleBaAddRow,
  handleBaResetRow,
  handleBaConfirm,
  handleBaEdit,
  handleFlowChange,
  handleFlowStepBlur,
  handleFlowStepSelect,
  handleFlowOptionBlur,
  handleFlowDeleteRow,
  handleFlowAddRow,
  handleBbEntryChange,
  handleBbEntryDelete,
  handleBbEntryAdd,
  isAdiCdSelected,
  handleAdiCdCellChange,
  handleAdiCdAddRow,
  handleAdiCdRemoveRow,
  handleAdiCdPasteRaw,
  handleAdiCdToggleUnregistered,
  adiCdTargetDraft,
  adiCdTargetDraftError,
  adiCdTargetDraftProductOptions,
  adiCdTargetDraftProcessIdOptions,
  handleAdiCdTargetDraftChange,
  handleAdiCdTargetAdd,
  handleAdiCdTargetDelete,
  GuideTourBadge,
  GuideBadge,
}) => {
  const { t } = useTranslation();
  const canSelectPurpose =
    detail.line !== '' &&
    detail.process_selection !== '' &&
    detail.partid_selection !== '' &&
    detail.process_id !== '';
  // Only MAP / MAP 삭제 / ADI CD 변경 모드: 기타목적·흐름도·Backbone·참조요청서는 초기화 후 작성 불가
  // (특이사항·변경 요청 목적은 초기화되지만 작성은 가능 — change_purpose_note 는 disableOptional 대상 아님)
  // ⚠️ prop 이름은 isOnlyMap 이지만 실제로는 위 세 목적을 모두 아우르는 값이 들어온다(index.tsx 참조).
  const disableOptional = !canSelectPurpose || isOnlyMap;
  /**
   * 기타 목적 버튼의 개별 잠금.
   * '연구소 제품'만 Only MAP 전용이라 잠금 규칙이 반대다 —
   * Only MAP 에서는 이것만 열리고, 다른 목적에서는 이것만 잠긴다.
   */
  const otherPurposeDisabled = (val: string): boolean =>
    val === OTHER_PURPOSE_LAB ? !canSelectPurpose || !isLabProductAllowed : disableOptional;
  // 참조 요청서는 의뢰서당 1건만 지정할 수 있다. 확정하면 모드 선택·참조 선택·Merge 를 잠그고,
  // 바꾸려면 '재선택' 버튼을 쓴다(문서에 저장되므로 임시저장 후 재진입해도 유지된다).
  // '없음' 으로 확정한 경우는 문서 id 가 없으므로 merge_applied 로 판단한다.
  const isMergeDone = detail.merge_ref_doc_id !== null || detail.merge_applied;
  // '없음' 으로 확정 — 짝지을 참조가 없어 BEFORE/AFTER 매핑 표를 감추고 변경전/변경후만 쓴다.
  const isMergeNone = detail.merge_ref_mode === 'none';
  // claude 수정 (2026-10-15): '없음' 확정 상태에서는 라디오를 열어 둔다 — '있음'을 누르면 index.tsx 가
  // 모드 변경 확인 모달을 띄우고, 확인해야 바뀐다('재선택'을 거치지 않아도 된다). '있음' Merge 확정은 기존대로 잠근다.
  const mergeModeLocked = disableOptional || (isMergeDone && !isMergeNone);
  // Merge 사용 목적(Layer 추가/삭제·STEPSEQ 변경·Overlay 변경)을 하나라도 골랐으면 블록을 1개만 노출한다.
  const showMergeBlock = isMergePurposeSelected(detail.other_purpose);
  // claude 수정 (2026-10-19): 참조 요청서 '있음'(Merge) 잠금 — '있음' 라디오·참조 검색칸·Merge·재선택을 회색으로 잠그고
  // 마우스를 올리면 '기능 수정 중' 툴팁을 띄운다. 잠긴 버튼은 이벤트를 받지 않으므로 감싼 span 에 툴팁을 단다.
  const refMergeLocked = !MERGE_REF_MODE_ENABLED;
  const refMergeLockedTitle = refMergeLocked ? t('request.merge_ref_locked') : undefined;
  const lockedWrapStyle = refMergeLocked ? { display: 'inline-flex', cursor: 'not-allowed' } : undefined;
  const lockedBtnStyle = { opacity: 0.4, cursor: 'not-allowed', ...(refMergeLocked ? { pointerEvents: 'none' as const, filter: 'grayscale(1)' } : {}) };
  // claude 수정 (2026-10-19): 참조 요청서 '없음' 표의 구분·판정이 상세 목적을 정하는 동안(autoOtherPurpose ≠ null)
  // Merge 사용 목적 세 버튼을 잠근다. 'Overlay만 변경' 단독이 정해졌으면 다른 목적도 곧바로 해제되므로 모든 버튼을 잠근다.
  const isAutoPurposeLocked = (val: string): boolean =>
    !!autoOtherPurpose
    && ((MERGE_ENABLED_PURPOSES as readonly string[]).includes(val) || autoOtherPurpose.some(isOverlayPurpose));
  // 잠긴 버튼은 마우스 이벤트를 받지 않게 해 감싼 span 의 툴팁이 뜨게 한다.
  const autoLockedWrapStyle = { display: 'inline-flex', cursor: 'not-allowed' };
  const autoLockedBtnStyle = { pointerEvents: 'none' as const };

  return (
    <div className="form-section">
      <div className="form-section-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        📋 {t('request.section_detail')}
        {GuideTourBadge}
      </div>
      <div className="form-grid" data-tour="detail-fields">

        {/* 1. 라인 / 조합법 / 제품 이름 / 조리법 */}
        <div className="full-width" style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 2 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{t('request.line')} / {t('request.process_selection')}</span>
          <GuideBadge fk="step1_line_process" tk={t('guide.feat.step1_line_process' as never)} />
        </div>
        {/* claude 수정 (2026-10-19): R/고정 후결자 합의 이력이 있으면 라인~조리법·요청 목적을 잠근다(MAP 정보 잠금과 같은 조건) */}
        {mapInfoLocked && (
          <p className="form-hint full-width" style={{ color: 'var(--text-muted)', margin: 0 }}>
            🔒 {t('request.step1_locked_notice')}
          </p>
        )}
        <div className="full-width flex-row" data-tour="line-fields">
          <FormSelect
            label={t('request.line')}
            name="line"
            value={detail.line}
            options={lineOptions}
            onChange={handleDetailChange}
            placeholder={t('request.select_placeholder')}
            required
            error={errors.line}
            className="flex-col"
            disabled={mapInfoLocked}
          />
          <AutocompleteInput
            label={t('request.process_selection')}
            value={detail.process_selection}
            options={processOptions}
            onChange={(v) => handleDetailSet('process_selection', v)}
            required
            error={errors.process_selection}
            disabled={mapInfoLocked}
            style={{ flex: 1 }}
          />
          <AutocompleteInput
            label={t('request.partid_selection')}
            value={detail.partid_selection}
            options={productOptions}
            onChange={(v) => handleDetailSet('partid_selection', v)}
            onBlur={handlePartidSelectionBlur}
            required
            error={errors.partid_selection}
            hideErrorMessage={!!detail.partid_selection.trim()}
            disabled={mapInfoLocked || productOptionsBroad.length === 0}
            style={{ flex: 1 }}
          />
          <AutocompleteInput
            label={t('request.process_id')}
            value={detail.process_id}
            options={processIdOptions}
            onChange={(v) => handleDetailSet('process_id', v)}
            placeholder={t('request.select_placeholder')}
            required
            error={errors.process_id}
            disabled={mapInfoLocked}
            style={{ flex: 1 }}
          />
        </div>

        {/* 안내 문구 */}
        {!canSelectPurpose && (
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            {t('request.step1_purpose_gate_hint')}
          </span>
        )}

        {/* 2. 요청 목적 */}
        <div className="form-group full-width" data-tour="request-purpose">
          <label className="form-label">
            {t('request.request_purpose')} <span className="required">*</span>
            <GuideBadge fk="step1_request_purpose" tk={t('guide.feat.step1_request_purpose' as never)} />
          </label>
          <div style={{ display: 'flex', gap: '8px', marginTop: 4 }}>
            {OPTION_REQUEST_PURPOSE.map((val) => (
              <button
                key={val}
                type="button"
                className={`map-type-btn${detail.request_purpose === val ? ' active' : ''}`}
                onClick={() => { if (canSelectPurpose && !mapInfoLocked) handleRequestPurposeSelect(val); }}
                disabled={!canSelectPurpose || mapInfoLocked}
              >
                {val}
              </button>
            ))}
          </div>
          {errors.request_purpose && <span className="form-error">{errors.request_purpose}</span>}
        </div>

        {/* 기타 목적 / 흐름도 / 특이사항 */}
        <div className="form-group full-width">
          <div className="conditional-group">
            <div className="flex-col">
              <label className="form-label">{t('request.other_purpose')}<GuideBadge fk="step1_other_purpose" tk={t('guide.feat.step1_other_purpose' as never)} /></label>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: 4 }}>
                {/* claude 수정 (2026-10-15): 'Overlay만 변경'은 단독 선택만 허용 — 충돌하면 확인 모달을 거친다. 구 값 'Overlay 변경'도 같은 버튼으로 표시·해제 */}
                {/* claude 수정 (2026-10-19): 참조 요청서 '없음' 표가 상세 목적을 정하는 동안 해당 버튼을 잠그고 툴팁으로 안내한다 */}
                {OPTION_OTHER_PURPOSE.map((val) => {
                  const isOverlayBtn = isOverlayPurpose(val);
                  const selected = isOverlayBtn
                    ? detail.other_purpose.some(isOverlayPurpose)
                    : detail.other_purpose.includes(val);
                  const autoLocked = isAutoPurposeLocked(val);
                  return (
                    <span key={val} title={autoLocked ? t('request.other_purpose_auto_locked') : undefined} style={autoLocked ? autoLockedWrapStyle : undefined}>
                      <button
                        type="button"
                        className={`map-type-btn${selected ? ' active' : ''}`}
                        style={autoLocked ? autoLockedBtnStyle : undefined}
                        onClick={() => {
                          if (otherPurposeDisabled(val) || autoLocked) return;
                          if (selected) {
                            handleDetailSet(
                              'other_purpose',
                              detail.other_purpose.filter((v) => (isOverlayBtn ? !isOverlayPurpose(v) : v !== val))
                            );
                            return;
                          }
                          const conflicts = overlayExclusiveConflicts(detail.other_purpose, val);
                          if (conflicts.length > 0) {
                            requestOverlayExclusive(val, conflicts);
                            return;
                          }
                          handleDetailSet('other_purpose', [...detail.other_purpose, val]);
                        }}
                        disabled={otherPurposeDisabled(val) || autoLocked}
                      >
                        {val}
                      </button>
                    </span>
                  );
                })}
              </div>
            </div>

            {/* 참조 요청서 Merge — Layer 추가/삭제·STEPSEQ 변경·Overlay 변경 공용 (여러 개를 골라도 1개만) */}
            {/* claude 수정 (2026-10-20): 오류 시 이 블록만 빨간 상자로 강조(data-error-box) + 표 칸에 표시되지 않는 오류를 표 아래 문구로 보여 준다 */}
            {showMergeBlock && (
              <div data-tour="ref-doc-merge" data-error-box>
                <div className="form-label" style={{ marginBottom: 6 }}>
                  {t('guide.feat.step1_ref_doc_merge')}
                  <GuideBadge fk="step1_ref_doc_merge" tk={t('guide.feat.step1_ref_doc_merge' as never)} />
                </div>
                {/* 참조 요청서 있음/없음 — 바꿀 때는 index.tsx 가 확인 모달을 먼저 띄운다(내용이 모두 초기화된다) */}
                <div className="merge-mode-row">
                  {([
                    { value: 'ref' as MergeRefMode, label: t('request.merge_mode_ref') },
                    { value: 'none' as MergeRefMode, label: t('request.merge_mode_none') },
                  ]).map((opt) => {
                    const optLocked = refMergeLocked && opt.value === 'ref';
                    return (
                      <label
                        key={opt.value}
                        className="merge-mode-option"
                        title={optLocked ? refMergeLockedTitle : undefined}
                        style={optLocked ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
                      >
                        <input
                          type="radio"
                          name="merge_ref_mode"
                          value={opt.value}
                          checked={detail.merge_ref_mode === opt.value}
                          disabled={mergeModeLocked || optLocked}
                          onChange={() => handleMergeModeSelect(opt.value)}
                        />
                        {opt.label}
                      </label>
                    );
                  })}
                </div>
                {/* claude 수정 (2026-10-19): Merge 사용 목적 전체(Layer 추가/삭제·STEPSEQ 변경·Overlay만 변경)는 참조 요청서 Merge('있음') 또는 '없음' 확정이 필수 — 미확정 오류 표시 */}
                {errors.merge_ref_doc && !isMergeDone && <span className="form-error">{errors.merge_ref_doc}</span>}
                <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', maxWidth: 920 }}>
                  <div style={{ flex: 1 }} title={refMergeLockedTitle}>
                    <AutocompleteInput
                      label={t('request.merge_ref_doc')}
                      value={isMergeNone ? t('request.merge_ref_none') : (isMergeDone ? detail.merge_ref_doc_label : refDocLabel)}
                      options={approvedDocs.map((d) => d.title)}
                      onChange={(v) => {
                        setRefDocLabel(v);
                        if (refDocId !== null) setRefDocId(null);
                      }}
                      onSelect={handleRefDocSelect}
                      placeholder={t('request.merge_ref_placeholder')}
                      disabled={disableOptional || isMergeDone || isMergeNone || refMergeLocked}
                    />
                  </div>
                  <span title={refMergeLockedTitle} style={lockedWrapStyle}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={disableOptional || isMergeDone || (!isMergeNone && refDocId === null) || refMergeLocked}
                      style={disableOptional || isMergeDone || (!isMergeNone && refDocId === null) || refMergeLocked ? lockedBtnStyle : undefined}
                      onClick={handleMergeClick}
                    >
                      {t('request.merge_button')}
                    </button>
                  </span>
                  {/* 재선택: Merge 결과·매핑을 비우고 J/O 표를 Merge 직전으로 되돌린다 */}
                  {isMergeDone && (
                    <span title={refMergeLockedTitle} style={lockedWrapStyle}>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={handleMergeReselect}
                        disabled={refMergeLocked}
                        style={refMergeLocked ? lockedBtnStyle : undefined}
                        title={refMergeLocked || hasMergeSnapshot ? undefined : t('request.merge_reselect_no_snapshot')}
                      >
                        ↻ {t('request.merge_reselect')}
                      </button>
                    </span>
                  )}
                </div>
                {/* '있음' 잠금 중에는 '재선택을 누르세요' 안내가 맞지 않아 숨긴다 */}
                {isMergeDone && !refMergeLocked && (
                  <div style={{ marginTop: '4px', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    ⓘ {t(isMergeNone ? 'request.merge_none_done' : 'request.merge_already_done')}
                  </div>
                )}
                {/* 변경전/변경후 표 — 참조를 Merge 했거나 '없음' 으로 확정했을 때 */}
                {isMergeDone && (
                  <BeforeAfterPanel
                    detail={detail}
                    jayerRows={jayerRows}
                    oayerRows={oayerRows}
                    sameCount={baSameCount}
                    manualOnly={isMergeNone}
                    manualCheck={baManualCheck}
                    nocConflictPairIds={baNocConflictPairIds}
                    selBefore={baSelBefore}
                    selAfter={baSelAfter}
                    onSelect={handleBaSelect}
                    onApply={handleBaApply}
                    onUnpair={handleBaUnpair}
                    onCellChange={handleBaCellChange}
                    onCellBlur={handleBaCellBlur}
                    onPasteRaw={handleBaPasteRaw}
                    onTableChange={handleBaTableChange}
                    onAddRow={handleBaAddRow}
                    onResetRow={handleBaResetRow}
                    confirmed={!!detail.merge_confirmed}
                    onConfirm={handleBaConfirm}
                    onEdit={handleBaEdit}
                  />
                )}
                {isMergeDone && MERGE_PANEL_ERROR_KEYS.map((key) => errors[key] && (
                  <span key={key} className="form-error" style={{ display: 'block' }}>{errors[key]}</span>
                ))}
              </div>
            )}

            {/* ADI CD 변경: 동일 변경 적용 대상(제품 이름/조리법 추가 선택) */}
            {/* claude 수정 (2026-10-20): ADI CD 오류도 해당 표로 이동해 빨간 상자로 강조되도록 문구(.form-error)를 표 아래에 보여 준다 */}
            {isAdiCdSelected && (
              <div data-tour="adi-cd-targets" data-error-box>
                <AdiCdTargetsPanel
                  firstPartidSelection={detail.partid_selection}
                  firstProcessId={detail.process_id}
                  targets={detail.adi_cd_extra_targets}
                  draftPartidSelection={adiCdTargetDraft.partid_selection}
                  draftProcessId={adiCdTargetDraft.process_id}
                  draftError={adiCdTargetDraftError}
                  productOptions={adiCdTargetDraftProductOptions}
                  draftProcessIdOptions={adiCdTargetDraftProcessIdOptions}
                  onDraftChange={handleAdiCdTargetDraftChange}
                  onAdd={handleAdiCdTargetAdd}
                  onDelete={handleAdiCdTargetDelete}
                />
                {errors.adi_cd_extra_targets && <span className="form-error">{errors.adi_cd_extra_targets}</span>}
              </div>
            )}

            {/* ADI CD 변경: 변경전/변경후 스텝 표 */}
            {isAdiCdSelected && (
              <div data-tour="adi-cd" data-error-box>
                <div className="form-label" style={{ marginBottom: 6 }}>
                  {t('guide.feat.step1_adi_cd_change')}
                  <GuideBadge fk="step1_adi_cd_change" tk={t('guide.feat.step1_adi_cd_change' as never)} />
                </div>
                <AdiCdPanel
                  before={detail.adi_cd_before}
                  after={detail.adi_cd_after}
                  onCellChange={handleAdiCdCellChange}
                  onAddRow={handleAdiCdAddRow}
                  onRemoveRow={handleAdiCdRemoveRow}
                  onPasteRaw={handleAdiCdPasteRaw}
                  onToggleUnregistered={handleAdiCdToggleUnregistered}
                />
                {errors.adi_cd_before && <span className="form-error" style={{ display: 'block' }}>{errors.adi_cd_before}</span>}
                {errors.adi_cd_after && <span className="form-error" style={{ display: 'block' }}>{errors.adi_cd_after}</span>}
              </div>
            )}

            {/* 흐름도 */}
            <div className="form-group" data-tour="flow-chart">
              <label className="form-label">{t('request.flow_chart')}<GuideBadge fk="step1_flow_chart" tk={t('guide.feat.step1_flow_chart' as never)} /></label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {detail.flow_chart.map((row) => (
                  <div key={row.id} style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                    <div className="form-group flex-col" style={{ marginBottom: 0 }}>
                      <label className="form-label">{t('request.flow_line')}</label>
                      <select
                        className={`form-control${errors[`flow_step_${row.id}_location`] ? ' error' : ''}`}
                        value={row.location}
                        onChange={(e) => handleFlowChange(row.id, 'location', e.target.value)}
                        disabled={disableOptional}
                      >
                        <option value="">{t('request.select_placeholder')}</option>
                        {lineOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    </div>
                    {/* claude 수정 (2026-10-15): 제품 이름·조리법 칸에 목록 밖 값 blur 검사 연결 */}
                    <div className="form-group flex-col" style={{ marginBottom: 0 }}>
                      <label className="form-label">{t('request.flow_partid')}</label>
                      <AutocompleteInput
                        value={row.product_name}
                        onChange={(v) => handleFlowChange(row.id, 'product_name', v)}
                        onBlur={() => handleFlowOptionBlur(row.id, 'product_name')}
                        options={FlowProductOptions[row.id] || []}
                        placeholder={t('request.select_placeholder')}
                        style={{ width: '100%' }}
                        error={errors[`flow_step_${row.id}_product_name`]}
                        hideErrorMessage
                        disabled={disableOptional}
                      />
                    </div>
                    <div className="form-group flex-col" style={{ marginBottom: 0 }}>
                      <label className="form-label">{t('request.flow_process_id')}</label>
                      <AutocompleteInput
                        value={row.process_id}
                        onChange={(v) => handleFlowChange(row.id, 'process_id', v)}
                        onBlur={() => handleFlowOptionBlur(row.id, 'process_id')}
                        options={FlowProcessIdOptions[row.id] || []}
                        placeholder={t('request.select_placeholder')}
                        style={{ width: '100%' }}
                        error={errors[`flow_step_${row.id}_process_id`]}
                        hideErrorMessage
                        disabled={disableOptional}
                      />
                    </div>
                    <div className="form-group flex-col" style={{ marginBottom: 0 }}>
                      {/* claude 수정 (2026-10-16): Step 목록에 layerid 와 함께 stepseq 를 작게 표시하고 고른 항목의 stepseq 를 저장 + 선택 후에도 입력칸 안 오른쪽에 stepseq 표시(칸 폭 80→150px) */}
                      <label className="form-label">{t('request.flow_progress_layer')}</label>
                      <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                        <AutocompleteInput
                          value={row.step_from}
                          onChange={(v) => handleFlowChange(row.id, 'step_from', v)}
                          onBlur={() => handleFlowStepBlur(row.id, 'step_from')}
                          options={(FlowLayerIdOptions[row.id] || []).map((o) => o.layerid)}
                          optionHints={(FlowLayerIdOptions[row.id] || []).map((o) => o.stepseq)}
                          selectedHint={row.step_from_seq || ''}
                          onSelectIndex={(i) => handleFlowStepSelect(row.id, 'step_from', i)}
                          valueHint={row.step_from_seq || ''}
                          placeholder={t('request.select_placeholder')}
                          style={{ minWidth: '150px' }}
                          error={errors[`flow_step_${row.id}_step_from`]}
                          hideErrorMessage
                          disabled={disableOptional}
                        />
                        <span style={{ whiteSpace: 'nowrap' }}>~</span>
                        <AutocompleteInput
                          value={row.step_to}
                          onChange={(v) => handleFlowChange(row.id, 'step_to', v)}
                          onBlur={() => handleFlowStepBlur(row.id, 'step_to')}
                          options={(FlowLayerIdOptions[row.id] || []).map((o) => o.layerid)}
                          optionHints={(FlowLayerIdOptions[row.id] || []).map((o) => o.stepseq)}
                          selectedHint={row.step_to_seq || ''}
                          onSelectIndex={(i) => handleFlowStepSelect(row.id, 'step_to', i)}
                          valueHint={row.step_to_seq || ''}
                          placeholder={t('request.select_placeholder')}
                          style={{ minWidth: '150px' }}
                          error={errors[`flow_step_${row.id}_step_to`]}
                          hideErrorMessage
                          disabled={disableOptional}
                        />
                      </div>
                    </div>
                    {detail.flow_chart.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-danger"
                        style={{ padding: '6px 10px', marginBottom: '2px' }}
                        onClick={() => handleFlowDeleteRow(row.id)}
                        disabled={disableOptional}
                      >
                        {t('request.bb_delete')}
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" className="btn btn-secondary" onClick={handleFlowAddRow} disabled={disableOptional}>
                  {/* claude 수정 (2026-10-15): i18n 값에 이미 "+ " 가 있어 "+ + 행 추가" 로 중복 표시되던 앞의 "+" 제거 */}
                  {t('request.flow_add_row')}
                </button>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label">{t('request.change_purpose_note')}</label>
              {/* 특이사항·변경 요청 목적은 Only MAP / MAP 삭제 에서도 입력할 수 있다.
                  (목적 전환 시 값이 초기화되는 동작은 그대로 — applyMapOnlyScope) */}
              {/* claude 수정 (2026-12-18): 캡처 화면을 의뢰서 안에서 전달할 수 있게 textarea → RichTextEditor(이미지 붙여넣기·끌어넣기·업로드).
                  옛 일반 글은 편집기에 넣을 때만 문단 HTML 로 바꾼다(저장값은 고칠 때까지 그대로).
                  편집기는 readOnly 를 처음 만들 때만 반영하므로 잠금이 바뀌면 key 로 다시 만든다.
                  고정 높이 래퍼 — 본문이 내부에서만 스크롤되도록 한다. */}
              <div style={{ height: PURPOSE_NOTE_EDITOR_HEIGHT, display: 'flex', flexDirection: 'column' }}>
                <RichTextEditor
                  key={canSelectPurpose ? 'purpose-note-editable' : 'purpose-note-locked'}
                  value={toRichEditorValue(detail.change_purpose_note)}
                  onChange={(html) => handleDetailSet('change_purpose_note', html)}
                  placeholder={t('request.change_purpose_note_placeholder')}
                  readOnly={!canSelectPurpose}
                />
              </div>
            </div>
          </div>
        </div>

        {/* 3. 뼈찜 조합 영역 */}
        <div className="full-width" data-tour="bb-entry" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label className="form-label">
            {t('request.bb_status')}
            {/* J-layer 표에 st='O 계열' 활성 행이 있을 때만 필수 — 그 전에는 안내 문구만 보여준다. */}
            {bbEntriesRequired
              ? <span className="required">*</span>
              : <span className="form-hint">{t('request.bb_entries_optional_hint')}</span>}
            <GuideBadge fk="step1_bb_entry" tk={t('guide.feat.step1_bb_entry' as never)} />
          </label>
          {errors.bb_entries && <span className="form-error">{errors.bb_entries}</span>}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {detail.bb_entries.map((entry, idx) => (
              <div key={entry.id} style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
                <div className="form-group flex-col" style={{ marginBottom: 0 }}>
                  <label className="form-label">{t('request.bb_ref_line')}</label>
                  <select
                    className="form-control"
                    value={entry.location}
                    onChange={(e) => handleBbEntryChange(idx, 'location', e.target.value)}
                    disabled={disableOptional}
                  >
                    <option value="">{t('request.select_placeholder')}</option>
                    {lineOptions.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                </div>
                <div className="form-group flex-col" style={{ marginBottom: 0 }}>
                  <label className="form-label">{t('request.bb_ref_part_id')}</label>
                  <AutocompleteInput
                    value={entry.product}
                    onChange={(v) => handleBbEntryChange(idx, 'product', v)}
                    options={BbProductOptions[entry.id] || []}
                    placeholder={t('request.select_placeholder')}
                    style={{ width: '100%' }}
                    disabled={disableOptional}
                  />
                </div>
                <div className="form-group flex-col" style={{ marginBottom: 0 }}>
                  <label className="form-label">{t('request.bb_ref_process_id')}</label>
                  <AutocompleteInput
                    value={entry.process_id}
                    onChange={(v) => handleBbEntryChange(idx, 'process_id', v)}
                    options={BbProductidOptions[entry.id] || []}
                    placeholder={t('request.select_placeholder')}
                    style={{ width: '100%' }}
                    disabled={disableOptional}
                  />
                </div>
                {detail.bb_entries.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    style={{ padding: '6px 10px', marginBottom: '2px' }}
                    onClick={() => handleBbEntryDelete(idx)}
                    disabled={disableOptional}
                  >
                    {t('request.bb_delete')}
                  </button>
                )}
              </div>
            ))}
            <div>
              <button type="button" className="btn btn-secondary" onClick={handleBbEntryAdd} disabled={disableOptional}>
                + {t('request.bb_add')}
              </button>
            </div>
          </div>
        </div>

        {/* 4. 고객/업체명 / 모델명 / 요구 사항 */}
        {/* claude 수정 (2026-11-30): '모델명'(자유 입력) 칸 추가 — 너비 고객/업체명 1/4 · 모델명 1/4 · 요구 사항 1/2 */}
        <div className="full-width flex-row" data-tour="customer-vendor">
          <div className="form-group flex-col" style={{ flex: 1 }}>
            <label className="form-label">{t('request.customer_name')}<GuideBadge fk="step1_customer_vendor" tk={t('guide.feat.step1_customer_vendor' as never)} /></label>
            <input
              className="form-control"
              name="customer_name"
              value={detail.customer_name}
              onChange={handleDetailChange}
              disabled={!canSelectPurpose}
            />
          </div>
          <div className="form-group flex-col" style={{ flex: 1 }}>
            <label className="form-label">{t('request.model_name')}</label>
            <input
              className="form-control"
              name="model_name"
              value={detail.model_name}
              onChange={handleDetailChange}
              disabled={!canSelectPurpose}
            />
          </div>
          <div className="form-group flex-col" style={{ flex: 2 }}>
            <label className="form-label">{t('request.customer_requirement')}</label>
            <input
              className="form-control"
              name="customer_requirement"
              value={detail.customer_requirement}
              onChange={handleDetailChange}
              disabled={!canSelectPurpose}
            />
          </div>
        </div>

        {/* 5. 실제 생산 진행 날짜 / PRODUCT 담당자 */}
        <div className="full-width flex-row">
          <div className="form-group flex-col" style={{ flex: 'none' }}>
            <label className="form-label">{t('request.production_date')}</label>
            <input
              type="date"
              className="form-control"
              value={productionDate}
              onChange={(e) => setProductionDate(e.target.value)}
              disabled={!canSelectPurpose}
              style={{ maxWidth: '200px' }}
            />
          </div>
          <div className="form-group flex-col" style={{ flex: 'none', width: '400px' }}>
            <label className="form-label">{t('request.product_manager')}</label>
            <input
              className="form-control"
              name="product_manager"
              value={detail.product_manager}
              onChange={handleDetailChange}
              disabled={!canSelectPurpose}
            />
          </div>
        </div>

      </div>
    </div>
  );
};

export default Step1;
