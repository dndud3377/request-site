import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import AutocompleteInput from '../../../components/AutocompleteInput';
import RichTextEditor from '../../../components/RichTextEditor';
import { DetailFormState, GuideFeatureKey, MapInfo, NumCheckConfig } from '../../../types';
import {
  CRegion, C_REGIONS, MAP_NO_CHANGE, PRODC_MIDDLE_USED, ProdcScope, PRODC_SCOPE_OPTIONS, MAP_TYPE_DELETE_REQ, MAP_TYPE_EXISTING, isMapRegisteredType,
  EA_NO_CHANGE, EA_HAS_CHANGE, eaDefaultValue, INITIAL_DETAIL, isMapOptionLockedWhenRegistered,
  NUM_CHECK_NONE, NUM_CHECK_APPLIES, NUM_CHECK_PP_KEYWORD, NUM_CHECK_OVER, NUM_CHECK_UNDER, NUM_CHECK_MIN_IMAGES,
} from '../constants';
import { sanitizeSignedDecimal, sourceCodeFromPartid, numCheckOptionValue, formatNumCheckValue } from '../helpers';
import ProdcRow from './ProdcRow';
import MshotImageUpload from './MshotImageUpload';
import NumCheckImageUpload, { NumCheckPasteTarget } from './NumCheckImageUpload';

const SELECT_W = '300px';

// claude 수정 (2026-10-22): MAP 목적 게이트용 fieldset — 잠금(disabled)만 하위로 전달하고 form-grid 배치·모양은 바꾸지 않는다
const GATE_FIELDSET_STYLE: React.CSSProperties = { display: 'contents', border: 0, margin: 0, padding: 0, minWidth: 0 };

// claude 수정 (2026-11-27): MAP 정보 잠금을 구간별 fieldset 으로 나눔 — CC 적용 여부(mshot_change_cc)만 잠금에서 빼기 위해(사용자 결정)
/** 잠금 구간 표시 클래스 — 바로 아래 자식들을 흐리게 하고 마우스를 막는다(global.css). */
const MAP_INFO_LOCKED_CLASS = 'map-info-locked';

/** MAP 정보 잠금 구간. display:contents 라 레이아웃은 그대로 두고, 잠기면 안의 입력을 disabled(키보드 포함)로 막는다.
 * 잠금 영역 안에 잠기지 않는 칸(CC 적용 여부)이 있어 영역 전체를 하나의 fieldset 으로 감쌀 수 없다. */
const MapInfoLockArea: React.FC<{ locked: boolean; children: React.ReactNode }> = ({ locked, children }) => (
  <fieldset disabled={locked} className={locked ? MAP_INFO_LOCKED_CLASS : undefined} style={GATE_FIELDSET_STYLE}>
    {children}
  </fieldset>
);

// claude 수정 (2026-11-10): 숫자 확인 안내 문구 스타일 — 활성 안내는 꼭 지켜야 할 조건이라 빨간 굵은 글씨로 강조, 비활성 안내는 기존 회색 유지
const NUM_CHECK_HINT_BASE_STYLE: React.CSSProperties = { display: 'block', marginTop: 4 };
const NUM_CHECK_ACTIVE_HINT_STYLE: React.CSSProperties = {
  ...NUM_CHECK_HINT_BASE_STYLE, fontSize: '0.85rem', fontWeight: 700, color: 'var(--danger)',
};
const NUM_CHECK_LOCKED_HINT_STYLE: React.CSSProperties = {
  ...NUM_CHECK_HINT_BASE_STYLE, fontSize: '0.78rem', color: 'var(--text-muted)',
};

/** 이유 입력칸 고정 높이 — 내용이 길어지면 이 안에서만 스크롤한다 */
const REASON_EDITOR_HEIGHT = 640;

/** AAA3 화면 표시 배율 — 원본값을 이 값으로 나눠서 보여준다(저장값·API 응답은 원본 그대로) */
const AAA3_DISPLAY_DIVISOR = 1000;

/** AAA1/AAA2/AAA3 참고 카드에 보여줄 값 포맷. AAA3 는 숫자면 AAA3_DISPLAY_DIVISOR 로 나눈 값(반올림 없음)을,
 * 숫자로 변환되지 않으면 원본 값을 그대로 보여준다. */
const formatMapInfoValue = (field: 'AAA1' | 'AAA2' | 'AAA3', value: string | null | undefined): string => {
  if (value == null) return '-';
  if (field === 'AAA3') {
    const num = Number(value);
    if (!Number.isNaN(num)) return String(num / AAA3_DISPLAY_DIVISOR);
  }
  return value;
};

/** CC 참고값(oc)·선택값(mshot_change_cc) 공용 표시 텍스트. 빈 값이면 '-'. */
const ccStatusText = (t: TFunction, status: string | null | undefined): string => {
  if (status === 'exists') return t('request.map_table_cc_exists');
  if (status === 'not_exists') return t('request.map_table_cc_not_exists');
  return '-';
};

interface StepMapProps {
  detail: DetailFormState;
  errors: Partial<Record<string, string>>;
  /** 요청 목적이 'MAP 삭제' 인가 — '삭제' 버튼만 열고 나머지 3개를 잠근다 */
  isMapDeleteEdit: boolean;
  /** map_type 이 '수정'/'삭제' 인가 — 이유 입력칸만 남기고 하위 MAP 블록을 전부 숨긴다 */
  isMapReasonMode: boolean;
  lineOptions: string[];
  sourcePartIdOptions: string[];
  /** 원본 위치+원본 제품 참고 정보(AAA1~3) — CLONE/EXISTING 작성 화면 참고용, 조회 실패/미매칭 시 null */
  mapInfo: MapInfo | null;
  mapInfoLoading: boolean;
  topProductOptions: string[];
  middleProductOptions: string[];
  bottomProductOptions: string[];
  topProcessOptions: string[];
  middleProcessOptions: string[];
  bottomProcessOptions: string[];
  handleProdcLineChange: (region: CRegion, value: string) => void;
  /** 제품 해당 위치 미선택(게이트) 여부 — false 면 C가문 하위 입력을 전부 잠근다 */
  prodcScopeSet: boolean;
  /** 리전 최종 잠금 판정(게이트 + ONLY 스코프 + CLONE/EXISTING) */
  prodcLocked: (region: CRegion) => boolean;
  /** ONLY 스코프에서 쓰지 않는 리전인가(필수 표기 제거용) */
  prodcRegionOff: (region: CRegion) => boolean;
  /** 리전 지도편차가 '변경 있음'으로 살아있는가 */
  regionHasMapChange: (region: CRegion) => boolean;
  anyRegionMapChange: boolean;
  handleProdcScopeSelect: (scope: ProdcScope) => void;
  handleRegionMapChangeChange: (region: CRegion, value: string) => void;
  /** 중간 사용 여부 선택 — 중간 지도 편차 값도 함께 바꾼다 */
  handleProdcMiddleUseChange: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  finalGds: string;
  setFinalGds: React.Dispatch<React.SetStateAction<string>>;
  isProdc: boolean;
  isMapRegistered: boolean;
  hasMapChange: boolean;
  hasEaChange: boolean;
  mshotDeleteMode: boolean;
  mshotEditAddMode: boolean;
  setDetail: React.Dispatch<React.SetStateAction<DetailFormState>>;
  handleMapTypeSelect: (val: string) => void;
  handleDetailChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => void;
  handleDetailSet: (name: string, value: string) => void;
  handleProdcProcessChange: (region: CRegion, value: string) => void;
  handleOnlyProdcChange: (value: string) => void;
  handleMapChangeChange: (value: string) => void;
  handleEaChangeChange: (value: string) => void;
  handleMshotChangeChange: (value: string) => void;
  handleImagePaste: (e: React.ClipboardEvent<HTMLDivElement>, fieldName: 'mshot_image_copy' | 'mshot_image_copy_top' | 'mshot_image_copy_bottom') => void;
  /** 이 스텝 전체를 훑는 하이라이트 가이드 투어 배지 (섹션 제목 옆) */
  GuideTourBadge: React.ReactNode;
  GuideBadge: React.FC<{ fk: GuideFeatureKey; tk: string }>;
  /** R(+RV) 합의 완료 후 중단(pause)된 문서 — true면 MAP 정보 전체를 read-only로 막는다(2026-09) */
  mapInfoLocked: boolean;
  /** 조합법이 기준 단어로 시작해 3번(inter)이 YES 로 고정됐는가 — true 면 3번 드롭다운을 잠근다(2026-10) */
  interAutoLocked: boolean;
  // claude 수정 (2026-11-10): '숫자 확인 필수'(해당 여부 드롭다운 + 숫자 + 사진) props
  /** PPPP 판정(NEW + J/O pp 에 판정 단어) — 참이면 '해당 있음', 거짓이면 '해당 없음'으로 고정(드롭다운은 항상 잠김) */
  numCheckActive: boolean;
  // claude 수정 (2026-12-26): 제외 분류 안내 문구용
  /** PPPP 가 있지만 조합법이 숫자 확인 제외 분류라 '해당 없음'으로 고정됐는가 — 안내 문구를 바꾼다 */
  numCheckExcluded?: boolean;
  // claude 수정 (2026-11-11): 숫자 입력 → '이상/이하' 드롭다운 — 기준값 1개(numCheckThreshold) 대신 2개(numCheckConfig)를 받는다
  /** 숫자 확인 값이 '이상' 보기인가 — 참이면 사진 첨부 영역을 보여준다 */
  numCheckImageRequired: boolean;
  /** 드롭다운 기준값(.env NUM_CHECK_IMAGE_THRESHOLD 기본 13 / NUM_CHECK_LOWER_THRESHOLD 기본 9) */
  numCheckConfig: NumCheckConfig;
  /** '숫자 확인 필수' 사진 뒤에 보여줄 빈 붙여넣기 칸 수 */
  numCheckEmptySlots: number;
  /** claude 수정 (2026-11-30): MAP 정보가 잠겼어도 J/O PP 판정 변화로 숫자 확인 값·사진을 다시 입력할 수 있는가 */
  numCheckUnlocked?: boolean;
  handleNumCheckPaste: (e: React.ClipboardEvent<HTMLDivElement>, target: NumCheckPasteTarget) => void;
  handleNumCheckAddSlot: () => void;
  handleNumCheckRemoveImage: (index: number) => void;
  handleNumCheckRemoveEmptySlot: () => void;
}

const StepMap: React.FC<StepMapProps> = ({
  detail,
  errors,
  isMapDeleteEdit,
  isMapReasonMode,
  lineOptions,
  sourcePartIdOptions,
  mapInfo,
  mapInfoLoading,
  topProductOptions,
  middleProductOptions,
  bottomProductOptions,
  topProcessOptions,
  middleProcessOptions,
  bottomProcessOptions,
  handleProdcLineChange,
  prodcScopeSet,
  prodcLocked,
  prodcRegionOff,
  regionHasMapChange,
  anyRegionMapChange,
  handleProdcScopeSelect,
  handleRegionMapChangeChange,
  handleProdcMiddleUseChange,
  finalGds,
  setFinalGds,
  isProdc,
  isMapRegistered,
  hasMapChange,
  hasEaChange,
  mshotDeleteMode,
  mshotEditAddMode,
  setDetail,
  handleMapTypeSelect,
  handleDetailChange,
  handleDetailSet,
  handleProdcProcessChange,
  handleOnlyProdcChange,
  handleMapChangeChange,
  handleEaChangeChange,
  handleMshotChangeChange,
  handleImagePaste,
  GuideTourBadge,
  GuideBadge,
  mapInfoLocked,
  interAutoLocked,
  numCheckActive,
  numCheckExcluded = false,
  numCheckImageRequired,
  numCheckConfig,
  numCheckEmptySlots,
  numCheckUnlocked = false,
  handleNumCheckPaste,
  handleNumCheckAddSlot,
  handleNumCheckRemoveImage,
  handleNumCheckRemoveEmptySlot,
}) => {
  const { t } = useTranslation();
  // claude 수정 (2026-11-30): 숫자 확인 칸만 따로 잠근다 — J/O PP 판정 변화로 다시 입력해야 하면 MAP 정보 잠금 중에도 연다
  const numCheckLocked = mapInfoLocked && !numCheckUnlocked;
  // claude 수정 (2026-12-26): '해당 없음' 안내 — 제외 분류의 조합법이면 그 이유를 보여준다
  const numCheckInactiveHint = numCheckExcluded
    ? t('request.num_check_excluded_hint', { process: detail.process_selection })
    : t('request.num_check_locked_hint', { keyword: NUM_CHECK_PP_KEYWORD.toUpperCase() });

  // 예외 구역 '변경 없음'일 때 적용되는 기본값(일반 300 / C가문 500) — map_type 과 무관하다.
  // CLONE/EXISTING 도 입력칸만 잠길 뿐 이 기본값 자체는 그대로 표시된다.
  const eaDefault = eaDefaultValue(detail.only_prodc);

  // 자동 MAP 매칭으로 정해진 EXISTING — map_type·원본 위치·원본 제품을 잠근다.
  // 자동 매칭이 채우는 값(Step1 라인 + 제품 코드)과 같을 때만 잠가서, 사용자가 EXISTING 을
  // 직접 눌러 원본을 비워 둔 경우는 계속 입력할 수 있게 둔다. Step1 이 바뀌면 자동으로 풀린다.
  // claude 수정 (2026-11-11): '숫자 확인 값' 드롭다운 보기 — '<이상 기준> 이상' / '<이하 기준> 이하'.
  // 저장값이 현재 보기에 없으면(나중에 .env 기준값이 바뀐 옛 문서) 그 값을 보기로 하나 더 둬서, 사용자가 고르지 않는 한 값이 바뀌지 않게 한다.
  const numCheckOptions = [
    numCheckOptionValue(numCheckConfig.image_threshold, NUM_CHECK_OVER),
    numCheckOptionValue(numCheckConfig.lower_threshold, NUM_CHECK_UNDER),
  ];
  if (detail.num_check_value && !numCheckOptions.includes(detail.num_check_value)) numCheckOptions.push(detail.num_check_value);

  const existingAutoLocked = detail.map_type === MAP_TYPE_EXISTING
    && !!detail.line && detail.source_line === detail.line
    && !!detail.source_partid && detail.source_partid === sourceCodeFromPartid(detail.partid_selection);

  return (
    <div className="form-section">
      <div className="form-section-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        🗺️ {t('request.section_map')}
        {GuideTourBadge}
      </div>
      {mapInfoLocked && (
        <p className="form-hint" style={{ color: 'var(--text-muted)', margin: '0 0 12px' }}>
          🔒 {t('request.map_info_locked_notice')}
        </p>
      )}
      {/* claude 수정 (2026-11-27): 잠금(키보드 포함 disabled + 흐림)을 구간별 MapInfoLockArea 로 나눴다 — CC 적용 여부만 잠그지 않는다.
          이전(2026-11-10): 영역 전체를 하나의 fieldset disabled 로 감쌌다. */}
      <div className="form-grid">
      <MapInfoLockArea locked={mapInfoLocked}>

        {/* 요청 목적 (신규/차용/기등록) */}
        <div className="full-width" data-tour="map-purpose">
          <label className="form-label">
            {t('request.map_type')} <span className="required">*</span>
            <GuideBadge fk="step2_map_type" tk={t('guide.feat.step2_map_type' as never)} />
          </label>
          <div style={{ display: 'flex', gap: '8px', marginTop: 4, flexWrap: 'wrap' }}>
            {([
              { val: 'NEW', labelKey: 'map_type_new' },
              { val: 'CLONE', labelKey: 'map_type_borrow' },
              { val: 'EXISTING', labelKey: 'map_type_registered' },
              { val: MAP_TYPE_DELETE_REQ, labelKey: 'map_type_delete_req' },
            ] as const).map(({ val, labelKey }) => {
              // 삭제는 요청 목적 'MAP 삭제' 전용 — 그 목적일 때만 열리고, 반대로 나머지 3개는 잠긴다.
              const isReasonBtn = val === MAP_TYPE_DELETE_REQ;
              const disabled = existingAutoLocked || (isMapDeleteEdit ? !isReasonBtn : isReasonBtn);
              return (
                <button
                  key={val}
                  type="button"
                  className={`map-type-btn${detail.map_type === val ? ' active' : ''}`}
                  onClick={() => handleMapTypeSelect(val)}
                  disabled={disabled}
                >
                  {t(`request.${labelKey}`)}
                </button>
              );
            })}
          </div>
          {errors.map_type && <span className="form-error">{errors.map_type}</span>}
          {/* claude 수정 (2026-10-22): MAP 목적 미선택 시 아래 항목이 잠긴 이유를 Step1 게이트와 같은 모양으로 안내 */}
          {!detail.map_type && (
            <span style={{ display: 'block', marginTop: 6, fontSize: '12px', color: 'var(--text-muted)' }}>
              {t('request.step2_map_type_gate_hint')}
            </span>
          )}
        </div>

        {/* 삭제 이유 — MAP 삭제 전용. 이 모드에서는 아래 MAP 블록을 전부 숨기고 이 칸만 남긴다. */}
        {isMapReasonMode && (
          <div className="full-width">
            <label className="form-label">
              {t('request.map_change_reason_delete')} <span className="required">*</span>
            </label>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '0 0 6px' }}>
              {t('request.map_change_reason_help')}
            </p>
            {/* 고정 높이 래퍼 — 에디터 본문이 내부에서만 스크롤되도록 한다(페이지가 늘어나지 않음). */}
            <div style={{ height: REASON_EDITOR_HEIGHT, display: 'flex', flexDirection: 'column' }}>
              {/* claude 수정 (2026-11-10): contenteditable 은 fieldset disabled 로 막히지 않아 잠금 시 readOnly 로 막는다 */}
              <RichTextEditor
                value={detail.map_change_reason || ''}
                onChange={(html) => handleDetailSet('map_change_reason', html)}
                placeholder={t('request.map_change_reason_placeholder')}
                readOnly={mapInfoLocked}
              />
            </div>
            {errors.map_change_reason && <span className="form-error">{errors.map_change_reason}</span>}
          </div>
        )}

        </MapInfoLockArea>

        {/* ▼▼ 아래는 모두 MAP 삭제('삭제')에서 렌더하지 않는다 —
               이유 입력칸 하나만 남기는 것이 이 모드의 요구사항이다.
               validate(2) 도 같은 조건으로 이 항목들의 검증을 건너뛴다(짝을 맞춰야 함). ▼▼ */}
        {/* claude 수정 (2026-10-22): MAP 목적(map_type)을 고르기 전에는 아래 항목을 전부 잠근다 — 잠기기 전에 넣은 값이
            CLONE/EXISTING 으로 바뀐 뒤 잠긴 채 저장되던 경로를 막는다. 판정은 값(map_type)만 보므로 자동 매칭 EXISTING 도
            값이 채워지는 즉시 풀린다. fieldset 으로 묶어 이 영역에 새 항목이 추가돼도 따로 처리 없이 함께 잠긴다. */}
        {!isMapReasonMode && (<fieldset disabled={!detail.map_type} style={GATE_FIELDSET_STYLE}>
        <MapInfoLockArea locked={mapInfoLocked}>
        {/* 원본 위치/Part ID (CLONE·EXISTING 공용) — isMapRegistered 로 잠그지 않는다.
            단 자동 MAP 매칭으로 정해진 EXISTING(existingAutoLocked)은 수정할 수 없다. */}
        {isMapRegisteredType(detail.map_type) && (
          <div className="full-width" data-tour="map-source-location">
            <div className="conditional-group">
              <div className="flex-row">
                <div className="form-group flex-col">
                  <label className="form-label">
                    {t('request.source_line')}
                    <GuideBadge fk="step2_source_location" tk={t('guide.feat.step2_source_location' as never)} />
                  </label>
                  <select
                    className={`form-control${errors.source_line ? ' error' : ''}`}
                    name="source_line"
                    value={detail.source_line}
                    onChange={handleDetailChange}
                    disabled={existingAutoLocked}
                  >
                    <option value="">{t('request.select_placeholder')}</option>
                    {lineOptions.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                  {errors.source_line && <span className="form-error">{errors.source_line}</span>}
                </div>
                <AutocompleteInput
                  label={t('request.source_partid_selection')}
                  value={detail.source_partid}
                  options={sourcePartIdOptions}
                  onChange={(v) => handleDetailSet('source_partid', v)}
                  error={errors.source_partid}
                  style={{ flex: 1 }}
                  uppercase
                  maxLength={8}
                  disabled={existingAutoLocked}
                />
              </div>

              {/* AAA1/AAA2/AAA3(ox/oy/sr) + CC 참고값(oc) — 전부 읽기 전용, 상신 데이터에는 포함되지 않는다 */}
              {detail.source_line && detail.source_partid && (
                <div className="flex-row" style={{ marginTop: 10 }}>
                  {(['ox', 'oy', 'sr'] as const).map((key, i) => {
                    const field = (['AAA1', 'AAA2', 'AAA3'] as const)[i];
                    return (
                      <div key={field} className="form-group flex-col">
                        <label className="form-label">{t(`request.${key}`)}</label>
                        <div className="form-control" style={{ background: 'var(--bg-secondary)', color: 'var(--text-muted)' }}>
                          {mapInfoLoading ? '...' : formatMapInfoValue(field, mapInfo?.[field])}
                        </div>
                      </div>
                    );
                  })}
                  <div className="form-group flex-col">
                    <label className="form-label">{t('request.oc')}</label>
                    <div className="form-control" style={{ background: 'var(--bg-secondary)', color: 'var(--text-muted)' }}>
                      {mapInfoLoading ? '...' : ccStatusText(t, mapInfo?.cc_status)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* REV 여부 — C가문(only_prodc)과 무관한 독립 항목. map_type 종류와 상관없이 항상 선택 가능하다.
            (CLONE/EXISTING 에서도 잠그지 않는다 — isMapRegistered 를 걸지 않는 이유) */}
        <div className="full-width" data-tour="map-rev" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <label className="form-label" style={{ marginBottom: 0 }}>
            {t('request.final_yn_label')}
            {detail.only_prodc === 'Yes' && <span className="required">*</span>}
            <GuideBadge fk="step2_rev" tk={t('guide.feat.step2_rev' as never)} />
          </label>
          <div style={{ display: 'flex', gap: '8px' }}>
            {(['YES', 'NO'] as const).map((val) => (
              <button
                key={val}
                type="button"
                className={`map-type-btn${detail.final_yn === val ? ' active' : ''}`}
                onClick={() => {
                  if (val === 'NO') {
                    setDetail((prev) => ({ ...prev, final_yn: val, final_entries: [] }));
                    setFinalGds('');
                  } else {
                    setDetail((prev) => ({ ...prev, final_yn: val }));
                  }
                }}
              >
                {val}
              </button>
            ))}
          </div>

          {detail.final_yn === 'YES' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* 입력 행: GDS version + 등록 버튼 */}
              <div style={{ display: 'flex', gap: '20px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>{t('request.final_gds')}</label>
                  <input
                    className="form-control"
                    style={{ width: '360px' }}
                    value={finalGds}
                    onChange={(e) => setFinalGds(e.target.value)}
                    placeholder={t('request.final_gds_placeholder')}
                  />
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ whiteSpace: 'nowrap' }}
                  disabled={!finalGds.trim()}
                  onClick={() => {
                    if (!finalGds.trim()) return;
                    setDetail((prev) => ({
                      ...prev,
                      final_entries: [...(prev.final_entries ?? []), finalGds.trim()],
                    }));
                    setFinalGds('');
                  }}
                >
                  {t('request.final_add')}
                </button>
              </div>

              {/* 등록된 항목 목록 */}
              {(detail.final_entries ?? []).length > 0 && (
                <div className="table-wrapper" style={{ maxWidth: '400px', marginTop: '4px' }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={{ width: '75%' }}>{t('request.final_gds')}</th>
                        <th style={{ width: '25%', textAlign: 'center' }}></th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail.final_entries ?? []).map((gds, idx) => (
                        <tr key={idx}>
                          <td>{gds}</td>
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              onClick={() =>
                                setDetail((prev) => ({
                                  ...prev,
                                  final_entries: (prev.final_entries ?? []).filter((_, i) => i !== idx),
                                }))
                              }
                            >
                              {t('common.delete')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
          {errors.final_entries && <span className="form-error">{errors.final_entries}</span>}
        </div>

        {/* Only C가문 제품 — Yes/No 선택 자체는 CLONE/EXISTING 에서도 열어두고,
            Yes 일 때 펼쳐지는 하위 입력(적용 위치·북/중/남 라인·조합법·제품)만 잠근다.
            PY 적용 여부는 그 하위 입력과 달리 CLONE/EXISTING 에서도 잠기지 않는 예외 항목이라
            Only C가문 제품 셀렉트와 같은 행에 나란히 둔다(둘 다 항상 조작 가능). */}
        <div className="full-width" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
            <div className="form-group" data-tour="map-cfamily-toggle" style={{ width: SELECT_W, flexShrink: 0, marginBottom: 0 }}>
              <label className="form-label">{t('request.prodc_status')}<GuideBadge fk="step2_cfamily" tk={t('guide.feat.step2_cfamily' as never)} /></label>
              <select
                className="form-control"
                name="only_prodc"
                value={detail.only_prodc}
                onChange={(e) => handleOnlyProdcChange(e.target.value)}
              >
                <option value="No">No</option>
                <option value="Yes">Yes</option>
              </select>
            </div>
            {isProdc && (
              <div className="form-group" data-tour="map-py-apply" style={{ width: SELECT_W, flexShrink: 0, marginBottom: 0 }}>
                <label className="form-label">{t('request.py_apply')} <span className="required">*</span></label>
                <select
                  className="form-control"
                  name="py_apply"
                  value={detail.py_apply}
                  onChange={(e) => handleDetailSet('py_apply', e.target.value)}
                >
                  <option value="">{t('request.select_placeholder')}</option>
                  <option value="O">O</option>
                  <option value="X">X</option>
                </select>
                {errors.py_apply && <span className="form-error">{errors.py_apply}</span>}
              </div>
            )}
          </div>
          {isProdc && (
            <div data-tour="map-cfamily-detail" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* 제품 해당 위치 — 이것을 먼저 골라야 아래 판별 정보·지도편차·X표시 이미지가 열린다(게이트). */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
                <span className="form-label" style={{ marginBottom: 0 }}>
                  {t('request.prodc_apply_region')} <span className="required">*</span>
                </span>
                {PRODC_SCOPE_OPTIONS.map((opt) => (
                  <label key={opt.value} className="radio-item" style={{ cursor: isMapRegistered ? 'not-allowed' : 'pointer' }}>
                    <input
                      type="radio"
                      name="prodc_scope"
                      checked={detail.prodc_scope === opt.value}
                      onChange={() => handleProdcScopeSelect(opt.value)}
                      disabled={isMapRegistered}
                    />
                    <span className="radio-custom" />
                    {t(`request.${opt.labelKey}`)}
                  </label>
                ))}
              </div>
              {!prodcScopeSet && (
                <span className={errors.prodc_scope ? 'form-error' : ''} style={errors.prodc_scope ? undefined : { fontSize: '13px', color: '#999' }}>
                  {t('request.prodc_scope_first')}
                </span>
              )}
              <ProdcRow region="top"    detail={detail} onChange={handleDetailChange} onSetValue={handleDetailSet} onLineChange={handleProdcLineChange} lineOptions={lineOptions} processOptions={topProcessOptions}    productOptions={topProductOptions}    onProcessChange={handleProdcProcessChange} errors={errors} disabled={prodcLocked('top')} />
              <ProdcRow region="middle" detail={detail} onChange={handleProdcMiddleUseChange} onSetValue={handleDetailSet} onLineChange={handleProdcLineChange} lineOptions={lineOptions} processOptions={middleProcessOptions} productOptions={middleProductOptions}  onProcessChange={handleProdcProcessChange} errors={errors} disabled={prodcLocked('middle')} />
              <ProdcRow region="bottom" detail={detail} onChange={handleDetailChange} onSetValue={handleDetailSet} onLineChange={handleProdcLineChange} lineOptions={lineOptions} processOptions={bottomProcessOptions} productOptions={bottomProductOptions}  onProcessChange={handleProdcProcessChange} errors={errors} disabled={prodcLocked('bottom')} />
            </div>
          )}
        </div>

        {/* 지도 편차 */}
        {isProdc ? (
          <div className="full-width" data-tour="map-deviation" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <label className="form-label">{t('request.map')}<GuideBadge fk="step2_map_deviation" tk={t('guide.feat.step2_map_deviation' as never)} /></label>
            {/* claude 수정 (2026-12-29): '중간' 추가 — 중간 사용 여부가 '사용'일 때만 열린다. 도입 전 의뢰서는 키가 없어 '변경 없음'으로 보인다 */}
            {C_REGIONS.map((region) => {
              // 리전 지도편차는 '변경 없음/있음'을 개별 선택한다(고정값이 아니다).
              // X/Y 는 그 리전이 살아있고 '변경 있음'일 때만 입력·필수.
              const selectLocked = prodcLocked(region)
                || (region === 'middle' && detail.prodc_middle_use !== PRODC_MIDDLE_USED);
              const valueLocked = selectLocked || !regionHasMapChange(region);
              const required = regionHasMapChange(region);
              return (
                <div key={region} className="flex-row" style={{ alignItems: 'flex-start', gap: '12px' }}>
                  <div className="form-group" style={{ width: SELECT_W, flexShrink: 0 }}>
                    <label className="form-label">{t(`request.prodc_${region}`)}</label>
                    <select
                      className="form-control"
                      name={`map_change_${region}`}
                      value={detail[`map_change_${region}`] ?? MAP_NO_CHANGE}
                      onChange={(e) => handleRegionMapChangeChange(region, e.target.value)}
                      disabled={selectLocked}
                    >
                      <option value="변경 없음">{t('request.map_no_change')}</option>
                      <option value="변경 있음">{t('request.map_has_change')}</option>
                    </select>
                  </div>
                  <div className="form-group" style={{ flex: 1 }}>
                    <label className="form-label">{t('request.map_value_x')} {required && <span className="required">*</span>}</label>
                    <input
                      className={`form-control${errors[`map_value_x_${region}`] ? ' error' : ''}`}
                      name={`map_value_x_${region}`}
                      value={detail[`map_value_x_${region}`] ?? ''}
                      onChange={(e) => handleDetailSet(`map_value_x_${region}`, sanitizeSignedDecimal(e.target.value))}
                      inputMode="decimal"
                      disabled={valueLocked}
                    />
                    {errors[`map_value_x_${region}`] && <span className="form-error">{errors[`map_value_x_${region}`]}</span>}
                  </div>
                  <div className="form-group" style={{ flex: 1 }}>
                    <label className="form-label">{t('request.map_value_y')} {required && <span className="required">*</span>}</label>
                    <input
                      className={`form-control${errors[`map_value_y_${region}`] ? ' error' : ''}`}
                      name={`map_value_y_${region}`}
                      value={detail[`map_value_y_${region}`] ?? ''}
                      onChange={(e) => handleDetailSet(`map_value_y_${region}`, sanitizeSignedDecimal(e.target.value))}
                      inputMode="decimal"
                      disabled={valueLocked}
                    />
                    {errors[`map_value_y_${region}`] && <span className="form-error">{errors[`map_value_y_${region}`]}</span>}
                  </div>
                </div>
              );
            })}
            <div className="form-group" style={{ flex: 3 }}>
              <label className="form-label">{t('request.map_reason')} {anyRegionMapChange && <span className="required">*</span>}</label>
              <input
                className={`form-control${errors.map_reason ? ' error' : ''}`}
                name="map_reason"
                value={detail.map_reason}
                onChange={handleDetailChange}
                disabled={isMapRegistered || !prodcScopeSet || !anyRegionMapChange}
              />
              {errors.map_reason && <span className="form-error">{errors.map_reason}</span>}
            </div>
          </div>
        ) : (
          <div className="full-width flex-row" data-tour="map-deviation">
            <div className="form-group" style={{ width: SELECT_W, flexShrink: 0 }}>
              <label className="form-label">{t('request.map')}<GuideBadge fk="step2_map_deviation" tk={t('guide.feat.step2_map_deviation' as never)} /></label>
              <select className="form-control" name="map_change" value={detail.map_change} onChange={(e) => handleMapChangeChange(e.target.value)} disabled={isMapRegistered}>
                <option value="변경 없음">{t('request.map_no_change')}</option>
                <option value="변경 있음">{t('request.map_has_change')}</option>
              </select>
            </div>
            <div className="form-group" style={{ flex: 1, visibility: hasMapChange ? 'visible' : 'hidden' }}>
              <label className="form-label">{t('request.map_value_x')} <span className="required">*</span></label>
              <input className={`form-control${errors.map_value_x ? ' error' : ''}`} name="map_value_x" value={detail.map_value_x} onChange={(e) => handleDetailSet('map_value_x', sanitizeSignedDecimal(e.target.value))} inputMode="decimal" disabled={isMapRegistered} />
              {errors.map_value_x && <span className="form-error">{errors.map_value_x}</span>}
            </div>
            <div className="form-group" style={{ flex: 1, visibility: hasMapChange ? 'visible' : 'hidden' }}>
              <label className="form-label">{t('request.map_value_y')} <span className="required">*</span></label>
              <input className={`form-control${errors.map_value_y ? ' error' : ''}`} name="map_value_y" value={detail.map_value_y} onChange={(e) => handleDetailSet('map_value_y', sanitizeSignedDecimal(e.target.value))} inputMode="decimal" disabled={isMapRegistered} />
              {errors.map_value_y && <span className="form-error">{errors.map_value_y}</span>}
            </div>
            <div className="form-group" style={{ flex: 3, visibility: hasMapChange ? 'visible' : 'hidden' }}>
              <label className="form-label">{t('request.map_reason')} <span className="required">*</span></label>
              <input className={`form-control${errors.map_reason ? ' error' : ''}`} name="map_reason" value={detail.map_reason} onChange={handleDetailChange} disabled={isMapRegistered} />
              {errors.map_reason && <span className="form-error">{errors.map_reason}</span>}
            </div>
          </div>
        )}

        {/* 예외 구역 */}
        <div className="full-width flex-row" data-tour="map-exception">
          <div className="form-group" style={{ width: SELECT_W, flexShrink: 0 }}>
            <label className="form-label">{t('request.ea_change')}<GuideBadge fk="step2_exception_zone" tk={t('guide.feat.step2_exception_zone' as never)} /></label>
            {/* '변경 없음'은 C가문 여부에 따라 기본값(300/500)이 정해져 있어 라벨에 그 값을 함께 보여준다.
                CLONE/EXISTING 은 기본값 자체가 없으므로(입력칸이 잠긴다) 값 없이 '변경 없음'만 띄운다. */}
            <select className="form-control" name="ea_change" value={detail.ea_change} onChange={(e) => handleEaChangeChange(e.target.value)} disabled={isMapRegistered}>
              <option value={EA_NO_CHANGE}>
                {eaDefault
                  ? t('request.no_change_with_default', { value: eaDefault })
                  : t('request.map_no_change')}
              </option>
              <option value={EA_HAS_CHANGE}>{t('request.has_change')}</option>
            </select>
          </div>
          {/* 값 칸은 '변경 없음'일 때도 숨기지 않는다 — 적용되는 기본값을 그대로 보여주고 잠근다. */}
          <div className="form-group" style={{ flex: 1.5 }}>
            <label className="form-label">{t('request.ea_value')} {hasEaChange && <span className="required">*</span>}</label>
            <input className={`form-control${errors.ea_value ? ' error' : ''}`} name="ea_value" value={detail.ea_value} onChange={(e) => handleDetailSet('ea_value', sanitizeSignedDecimal(e.target.value))} inputMode="decimal" disabled={isMapRegistered || !hasEaChange} />
            {errors.ea_value && <span className="form-error">{errors.ea_value}</span>}
          </div>
          <div style={{ flex: 3.5 }} />
        </div>

        </MapInfoLockArea>

        {/* X표시 변경 여부 + CC 적용 여부(mshot_change_cc, C가문 전용 필수) — prodc_status(only_prodc)
            가 Yes 일 때만 노출된다. flexShrink:0 고정폭 칸으로 나란히 붙인다(prodc_status/map_opt_inter
            와 동일 패턴) — flex-col(flex:1)을 쓰면 select 폭(300px)보다 칸이 훨씬 넓어져 두 칸이
            멀리 떨어져 보인다. */}
        <div className="form-group full-width" data-tour="map-xmark">
          {/* CC 적용 여부는 R 검토 대상이 아니라 MAP 정보 잠금에서 뺀다(2026-11-27) — X표시 변경 여부와 아래 첨부칸만 잠근다. */}
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
            <MapInfoLockArea locked={mapInfoLocked}>
            <div className="form-group" style={{ width: SELECT_W, flexShrink: 0, marginBottom: 0 }}>
              <label className="form-label">{t('request.mshot_change_status')}<GuideBadge fk="step2_xmark" tk={t('guide.feat.step2_xmark' as never)} /></label>
              <select className="form-control" name="mshot_change" value={detail.mshot_change} onChange={(e) => handleMshotChangeChange(e.target.value)} disabled={isMapRegistered}>
                <option value="없음">{t('request.mshot_none')}</option>
                <option value="추가">{t('request.mshot_add')}</option>
                <option value="수정">{t('request.mshot_edit')}</option>
                <option value="삭제">{t('request.mshot_delete')}</option>
              </select>
            </div>
            </MapInfoLockArea>
            {detail.only_prodc === 'Yes' && (
              <div className="form-group" style={{ width: SELECT_W, flexShrink: 0, marginBottom: 0 }} title={t('request.mshot_change_cc_tooltip')}>
                <label className="form-label">{t('request.mshot_change_cc_label')} <span className="required">*</span></label>
                <select
                  className={`form-control${errors.mshot_change_cc ? ' error' : ''}`}
                  name="mshot_change_cc"
                  value={detail.mshot_change_cc}
                  onChange={(e) => handleDetailSet('mshot_change_cc', e.target.value)}
                >
                  <option value="">{t('request.select_placeholder')}</option>
                  <option value="exists">{t('request.cc_apply')}</option>
                  <option value="not_exists">{t('request.cc_not_apply')}</option>
                </select>
                {errors.mshot_change_cc && <span className="form-error">{errors.mshot_change_cc}</span>}
              </div>
            )}
          </div>
          <MapInfoLockArea locked={mapInfoLocked}>
          {/* claude 수정 (2026-10-15): 하드코딩된 '특정 제품 삭제 필요' 문구를 i18n(request.mshot_delete_desc)으로 교체 */}
          {mshotDeleteMode && (
            <p style={{ color: 'red', fontWeight: 600, margin: '8px 0 0 0' }}>{t('request.mshot_delete_desc')}</p>
          )}
          {mshotEditAddMode && !isProdc && (
            <div className="form-group" style={{ width: '50%', marginTop: '8px' }}>
              <label className="form-label">{t('request.mshot_change_image_attach_area')} <span className="required">*</span></label>
              <MshotImageUpload
                fieldName="mshot_image_copy"
                value={detail.mshot_image_copy}
                error={errors.mshot_image_copy}
                disabled={isMapRegistered}
                onPaste={handleImagePaste}
              />
            </div>
          )}
          {mshotEditAddMode && isProdc && (
            <div className="form-group" style={{ marginTop: '8px' }}>
              <label className="form-label">{t('request.mshot_change_image_attach_area')}</label>
              {/* ONLY 스코프로 죽은 리전의 첨부칸은 회색 잠금으로 남긴다(값도 이미 비워져 있다). */}
              <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                {(['top', 'bottom'] as const).map((region) => (
                  <div key={region} style={{ flex: 1, minWidth: '280px' }}>
                    <div className="form-label" style={{ marginBottom: '6px' }}>
                      {t(`request.prodc_${region}`)} {!prodcRegionOff(region) && <span className="required">*</span>}
                    </div>
                    <MshotImageUpload
                      fieldName={region === 'top' ? 'mshot_image_copy_top' : 'mshot_image_copy_bottom'}
                      value={region === 'top' ? detail.mshot_image_copy_top : detail.mshot_image_copy_bottom}
                      error={region === 'top' ? errors.mshot_image_copy_top : errors.mshot_image_copy_bottom}
                      disabled={prodcLocked(region)}
                      onPaste={handleImagePaste}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
          </MapInfoLockArea>
        </div>

        {/* claude 수정 (2026-11-30): 숫자 확인 칸은 별도 잠금 영역(numCheckLocked) — 나머지 MAP 정보 잠금은 그대로 */}
        <MapInfoLockArea locked={numCheckLocked}>
        {/* claude 수정 (2026-11-11): '숫자 확인 필수' — X표시 변경 여부 아래, 예외 구역과 같은 [드롭다운 + 값] 배치.
            해당 여부 드롭다운은 PPPP 판정이 정하므로 항상 잠긴다. 값(이상/이하 드롭다운)은 '해당 있음'일 때만 선택·필수이고,
            '이상'을 고르면 그 아래에 사진 첨부 영역(최소 2칸)이 열린다.
            라벨 옆 GuideBadge(step2_num_check) — /guide 에서 이 항목의 기능 가이드를 작성할 수 있도록 추가. */}
        <div className="full-width">
          <div className="flex-row">
            <div className="form-group" style={{ width: SELECT_W, flexShrink: 0 }}>
              <label className="form-label">{t('request.num_check_title')}<GuideBadge fk="step2_num_check" tk={t('guide.feat.step2_num_check' as never)} /></label>
              <select className="form-control" name="num_check" value={detail.num_check} disabled>
                <option value={NUM_CHECK_NONE}>{t('request.num_check_none')}</option>
                <option value={NUM_CHECK_APPLIES}>{t('request.num_check_applies')}</option>
              </select>
            </div>
            <div className="form-group" style={{ flex: 1.5 }}>
              <label className="form-label">
                {t('request.num_check_value')} {detail.num_check === NUM_CHECK_APPLIES && <span className="required">*</span>}
              </label>
              {/* claude 수정 (2026-11-11): 숫자 직접 입력(오기입 우려) → '<기준값> 이상' / '<기준값> 이하' 드롭다운, 저장값은 '13 이상'처럼 숫자 포함 */}
              <select
                className={`form-control${errors.num_check_value ? ' error' : ''}`}
                name="num_check_value"
                value={detail.num_check_value ?? ''}
                onChange={(e) => handleDetailSet('num_check_value', e.target.value)}
                disabled={detail.num_check !== NUM_CHECK_APPLIES}
              >
                <option value="">{t('request.select_placeholder')}</option>
                {numCheckOptions.map((v) => <option key={v} value={v}>{formatNumCheckValue(t, v)}</option>)}
              </select>
              {errors.num_check_value && <span className="form-error">{errors.num_check_value}</span>}
            </div>
            {/* claude 수정 (2026-11-11): '사진 추가' 버튼은 숫자 확인 값 오른쪽에 항상 두고, '이상'을 골랐을 때만 활성화 */}
            <div className="form-group" style={{ flexShrink: 0 }}>
              {/* 빈 라벨 — 버튼 높이를 옆 입력칸과 맞추기 위한 자리(보이는 글자 없음) */}
              <label className="form-label" aria-hidden="true">{'\u00a0'}</label>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!numCheckImageRequired || numCheckLocked}
                onClick={handleNumCheckAddSlot}
              >
                {t('request.num_check_add_image')}
              </button>
            </div>
            <div style={{ flex: 3.5 }} />
          </div>
          {/* claude 수정 (2026-11-10): 활성 안내만 빨간 굵은 글씨로 강조(비활성 안내는 회색 그대로) */}
          <span style={numCheckActive ? NUM_CHECK_ACTIVE_HINT_STYLE : NUM_CHECK_LOCKED_HINT_STYLE}>
            {numCheckActive
              ? t('request.num_check_active_hint', {
                keyword: NUM_CHECK_PP_KEYWORD.toUpperCase(),
                over: formatNumCheckValue(t, numCheckOptionValue(numCheckConfig.image_threshold, NUM_CHECK_OVER)),
                min: NUM_CHECK_MIN_IMAGES,
              })
              : numCheckInactiveHint}
          </span>
          {mapInfoLocked && numCheckUnlocked && (
            <span style={NUM_CHECK_ACTIVE_HINT_STYLE}>🔓 {t('request.num_check_reopened_notice')}</span>
          )}
          {numCheckImageRequired && (
            <NumCheckImageUpload
              images={detail.num_check_images ?? []}
              emptySlots={numCheckEmptySlots}
              locked={numCheckLocked}
              error={errors.num_check_images}
              onPaste={handleNumCheckPaste}
              onRemoveImage={handleNumCheckRemoveImage}
              onRemoveEmptySlot={handleNumCheckRemoveEmptySlot}
            />
          )}
        </div>
        </MapInfoLockArea>

        <MapInfoLockArea locked={mapInfoLocked}>
        {/* Inter (Map Option 위 별도 항목) — prodc_status 와 동일하게 제목 + YES/NO 드롭다운.
            YES 선택 시 아래로 IN 적용 O/X(in_apply) + Xs/Ys/XYs/없음(inter_select) 필수 선택 그룹 노출.
            NO 로 전환 시 확인 모달 없이 관련 값을 즉시 초기화한다(잘못된 값이 저장되지 않도록). */}
        <div className="full-width" data-tour="map-inter" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div className="form-group" style={{ width: SELECT_W, flexShrink: 0, marginBottom: 0 }}>
            <label className="form-label">{t('request.map_opt_inter')}<GuideBadge fk="step2_inter" tk={t('guide.feat.step2_inter' as never)} /></label>
            {/* claude 수정 (2026-10-15): 조합법 기준 단어로 YES 고정(interAutoLocked)이면 드롭다운을 잠그고 안내 문구를 띄운다 */}
            <select
              className="form-control"
              value={detail.inter}
              disabled={isMapRegistered || interAutoLocked}
              onChange={(e) => {
                const next = e.target.value;
                handleDetailSet('inter', next);
                // INTER YES 에서는 EDS Backside 를 쓸 수 없다 — 켜져 있던 값은 미적용으로 되돌린다.
                if (next === 'YES') handleDetailSet('eds_backside', INITIAL_DETAIL.eds_backside);
                if (next === 'NO') {
                  handleDetailSet('inter_xs', '미적용');
                  handleDetailSet('inter_ys', '미적용');
                  handleDetailSet('in_apply', '');
                  handleDetailSet('inter_select', '');
                }
              }}
            >
              <option value="NO">NO</option>
              <option value="YES">YES</option>
            </select>
            {interAutoLocked && (
              <span style={{ display: 'block', marginTop: 4, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {t('request.inter_auto_locked_hint')}
              </span>
            )}
          </div>
          {detail.inter === 'YES' && (
            <>
              <div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {(['O', 'X'] as const).map((val) => (
                    <button
                      key={val}
                      type="button"
                      className={`map-type-btn${detail.in_apply === val ? ' active' : ''}`}
                      style={{ padding: '10px 16px' }}
                      disabled={isMapRegistered}
                      onClick={() => handleDetailSet('in_apply', val)}
                    >
                      {t(val === 'O' ? 'request.in_apply_o' : 'request.in_apply_x')}
                    </button>
                  ))}
                </div>
                {errors.in_apply && <span className="form-error">{errors.in_apply}</span>}
              </div>
              <div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {(['xs', 'ys', 'xys', 'none'] as const).map((val) => {
                    const labelKey = val === 'xs' ? 'map_opt_inter_xs' : val === 'ys' ? 'map_opt_inter_ys' : val === 'xys' ? 'map_opt_inter_xys' : 'map_opt_inter_none';
                    return (
                      <button
                        key={val}
                        type="button"
                        className={`map-type-btn${detail.inter_select === val ? ' active' : ''}`}
                        style={{ padding: '10px 16px' }}
                        disabled={isMapRegistered}
                        onClick={() => handleDetailSet('inter_select', val)}
                      >
                        {t(`request.${labelKey}`)}
                      </button>
                    );
                  })}
                </div>
                {errors.inter_select && <span className="form-error">{errors.inter_select}</span>}
              </div>
            </>
          )}
        </div>

        {/* Map Option 선택 토글 버튼 */}
        {(() => {
          const mapOptions = [
            { label: t('request.map_opt_photo_backside'), name: 'photo_backside' as keyof DetailFormState, activeValue: '적용', defaultValue: '미적용' },
            { label: t('request.map_opt_eds_backside'),   name: 'eds_backside'   as keyof DetailFormState, activeValue: '적용', defaultValue: '미적용' },
            { label: t('request.map_opt_tsv'),            name: 'tsv'            as keyof DetailFormState, activeValue: '적용', defaultValue: '미적용' },
            { label: t('request.map_opt_rf'),             name: 'rf'             as keyof DetailFormState, activeValue: '적용', defaultValue: '미적용' },
            { label: t('request.map_opt_fullchip'),       name: 'fullchip'       as keyof DetailFormState, activeValue: '적용', defaultValue: '미적용' },
            { label: t('request.map_opt_split'),          name: 'split'          as keyof DetailFormState, activeValue: '적용', defaultValue: '미적용' },
            { label: t('request.map_opt_st'),             name: 'st'             as keyof DetailFormState, activeValue: '적용', defaultValue: '미적용' },
            { label: t('request.map_opt_ecc'),            name: 'ecc'            as keyof DetailFormState, activeValue: '적용', defaultValue: '미적용' },
            { label: t('request.map_opt_labelsideshot'),  name: 'labelsideshot'  as keyof DetailFormState, activeValue: '적용', defaultValue: '미적용' },
            { label: t('request.map_opt_hpkglabelheight'), name: 'hpkglabelheight' as keyof DetailFormState, activeValue: '적용', defaultValue: '미적용' },
          ];
          return (
            <div className="full-width" data-tour="map-options">
              <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: 4 }}>
                {t('request.map_option_title')}
                <GuideBadge fk="step2_map_options" tk={t('guide.feat.step2_map_options' as never)} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, max-content)', gap: '8px' }}>
                {mapOptions.map((opt) => {
                  const isActive = detail[opt.name] === opt.activeValue;
                  // claude 수정 (2026-10-27): CLONE/EXISTING 잠금에서 TSV 등 예외 옵션(MAP_OPTIONS_EDITABLE_WHEN_REGISTERED)은 제외
                  const isDisabled = (isMapRegistered && isMapOptionLockedWhenRegistered(opt.name))
                    || (opt.name === 'eds_backside' && detail.inter === 'YES');
                  return (
                    <button
                      key={opt.name as string}
                      type="button"
                      className={`map-type-btn${isActive ? ' active' : ''}`}
                      disabled={isDisabled}
                      onClick={() => handleDetailSet(opt.name as string, isActive ? opt.defaultValue : opt.activeValue)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}
        </MapInfoLockArea>
        </fieldset>)}

      </div>
    </div>
  );
};

export default StepMap;
