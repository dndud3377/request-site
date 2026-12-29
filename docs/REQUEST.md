# REQUEST — 의뢰서 작성 페이지 (RequestPage)

의뢰서(RequestDocument) 신규 작성 / 반려 후 재상신을 담당하는 5단계 위저드 페이지.

- 라우트: `/request` (`frontend/src/App.tsx`)
- 진입 컴포넌트: `frontend/src/pages/RequestPage/` (default export)
- 관련 API: `documentsAPI`, `linesAPI`, `formOptionsAPI`, `uploadImageAPI`, `guidesAPI` (`src/api/client.ts`)

---

## 1. 파일 구조 (2026-06 리팩토링 후)

기존 단일 파일 `pages/RequestPage.tsx`(4,083줄)를 폴더로 전환하고, **동작에 영향이 없도록** 독립 단위 → 5개 Step 컴포넌트 순으로 분리했다. **모든 분리는 로직 복사 + props 주입만** 수행했으며 동작/문구 변경은 없다(당시 검증: `tsc` 에러 총수 47개 불변 — 이 47은 **2026-06 당시 값**이고 현재 베이스라인은 §4 참조).

> 아래 줄수는 **2026-08-06 `wc -l` 실측값**이다. 리팩토링 직후(3차 종료 시점)와 달라진 이유는 §3 표의 '현황' 행 참조.

```
pages/RequestPage/
├── index.tsx                       # 4,548줄  메인 컴포넌트 — 상태·핸들러·effect·검증·저장/상신·조립
├── constants.ts                    #   343줄  상수·팩토리·초기 상태 (외부 state 비의존)
├── helpers.ts                      #   477줄  순수 헬퍼 (아래 'helpers.ts export 목록' 참조)
├── helpers.test.ts                 #   463줄  helpers.ts 단위 테스트 (63건)
└── components/
    ├── ProdcRow.tsx                #    90줄  PRODC 북/중/남 공통 행 (REGION_LABEL_KEY 동봉)
    ├── MshotImageUpload.tsx        #    51줄  M-shot 이미지 붙여넣기 영역 (자기완결)
    ├── NumCheckImageUpload.tsx     #   '숫자 확인 필수' 사진 붙여넣기 칸 여러 개 + 사진 추가/삭제 (2026-11-10 신설, StepMap 에서 사용)
    ├── WizardIndicator.tsx         #    33줄  상단 단계 인디케이터 (자기완결)
    ├── FilterManageModal.tsx       #   185줄  J/O 필터 관리 모달 (공유 — jayer↔oayer props 매개변수화)
    ├── BeforeAfterPanel.tsx        #   참조 요청서 BEFORE/AFTER 매핑 + 변경전/변경후 직접 입력 패널 (step 1 인라인)
    ├── AdiCdPanel.tsx              #   139줄  ADI CD 변경전/변경후 스텝 표 (step 1 인라인)
    ├── AdiCdColumnMapModal.tsx     #   128줄  ADI CD 붙여넣기 컬럼 매핑 모달
    ├── AdiCdTargetsPanel.tsx       #   105줄  ADI CD '동일 변경 적용 대상' 표(2026-08-21 신설, step 1 인라인)
    ├── Step1.tsx                   #   538줄  step 1 — 기본정보(라인/목적/흐름도/뼈찜entry/고객·모델명/생산일)
    ├── StepMap.tsx                 #   654줄  step 2 — MAP(타입/원본/PRODC/Final/지도편차/예외/M-shot/맵옵션/삭제·수정 이유)
    ├── Step2.tsx                   #   298줄  step 3 — J-layer 표
    ├── Step3.tsx                   #   591줄  step 4 — O-layer 표 + TBV/TLV·partial_shot 정보 탭
    └── Step4.tsx                   #   539줄  step 5 — Backbone(bb) 자동채움·매핑·결과 표
```

> ⚠️ **Step 파일명 ↔ step 번호 매핑 주의** (기존 `renderStepN` 명명을 그대로 보존):
> `step 1 → Step1` / `step 2 → StepMap` / `step 3 → Step2` / `step 4 → Step3` / `step 5 → Step4`.

> 폴더 진입점은 `index.tsx` 이므로 `import RequestPage from './pages/RequestPage'` 경로는 변경 없이 그대로 유효하다. (App.tsx 수정 불필요)

### Step 컴포넌트 분리 패턴 (중요 — 후속 작업 시 동일하게)
- state·setter·핸들러·파생값·내부 컴포넌트(`GuideBadge`)는 **모두 props 로 주입**. state 소유권은 index.tsx 에 그대로 둔다(클로저 동작 보존).
- `GuideBadge` 는 index.tsx 에 남아 있고 `React.FC<{ fk; tk }>` 타입의 prop 으로 각 Step 에 전달 → 배지 호출부(`<GuideBadge fk tk/>`)·클로저(`toggleSlidePanel`/`slidePanel`) 변경 0.
- `t`(useTranslation), `ST_CELL_COLOR`, `AutocompleteInput`, `FormSelect`, `ProdcRow`, `MshotImageUpload` 등 **import 가능한 것은 Step 파일에서 직접 import**.
- 파생 불리언(`isProdc`/`isMapRegistered`/`hasMapChange`/`hasEaChange`/`mshotDeleteMode`/`mshotEditAddMode`/`availableRevLayers`)은 동일값 보장을 위해 **props 로 전달**(Step 내부 재계산 금지).
- 검증: 매 분리 후 `tsc` 전체 error 총수가 **작업 직전 실측값과 동일**한지 확인(§4 참조 — 2026-08-06 기준 24개). 신규 `TS2304/2305/2307/2552/6133` 발생 시 즉시 수정.

### `constants.ts` export 목록 (2026-08-06 실측)

| 분류 | export |
|---|---|
| 목적 옵션 | `OPTION_REQUEST_PURPOSE`, `OPTION_LINE`, `OPTION_OTHER_PURPOSE`, `ONLY_MAP_PURPOSE`, `MAP_DELETE_EDIT_PURPOSE`, `OTHER_PURPOSE_LAB` |
| Merge | `MERGE_ENABLED_PURPOSES`, `isMergePurposeSelected`, `MERGE_REF_MODE_ENABLED`(2026-10-19 '있음' 잠금 플래그), `MERGE_UNREGISTERED_ID`, `MERGE_MANUAL_FIELDS`, `MERGE_DEFAULT_TABLE`, `OTHER_PURPOSE_LAYER`·`OTHER_PURPOSE_STEPSEQ`(2026-10-19 상세 목적 자동 선택 값) |
| ADI CD | `ADI_CD_CHANGE_PURPOSE`(2026-08-20 요청 목적으로 승격 — 이전 이름 `OTHER_PURPOSE_ADI_CD`), `ADI_CD_TEMPLATE_ROWS`, `ADI_CD_MAX_ROWS`, `ADI_CD_HEADER_SCAN_ROWS`, `ADI_CD_STEP_ID_LABEL`, `ADI_CD_STEP_DESC_LABEL`, `mapInfoDefaults`(StepMap 소유 필드 전체를 초기값으로) |
| MAP 삭제/수정 | `MAP_TYPE_EDIT_REQ`, `MAP_TYPE_DELETE_REQ`, `isMapDeleteEditType` |
| Validation System | `VALIDATION_KEYWORD`, `VS_TARGET`, `VS_NONTARGET`, `VS_NA`, `VALIDATION_CELL_COLOR` |
| 표 컬럼 | `JAYER_EDITABLE_COLS`, `OAYER_EDITABLE_COLS`, `LOADED_LOCK_COLS` |
| NOC/ST 값 | `NOC_NEW`, `NOC_BORROW`, `NOC_REGISTERED`, `NOC_LAYER_DELETE`, `ST_O`, `ST_X`, `isNocSpecial`, `isRowInactive`(2026-08-25 신설 — 비활성 판정, `st === 'X'`) |
| C가문 스코프 | `PRODC_SCOPE_OPTIONS`, `inferProdcScope` |
| 색상(재수출) | `ST_CELL_COLOR` |
| 공용 타입 | `CRegion` (`'top' \| 'middle' \| 'bottom'`), `ProdcScope` |
| 팩토리 | `genId`, `makeRow`, `makeBbEntry`, `makeJayerRow`, `makeOayerRow`, `makeBbRow`, `makeAdiCdStep`, `makeAdiCdTarget` |
| 초기 상태 | `INITIAL_DETAIL`, `INITIAL_FORM`, `DETAIL_REQUIRED` |
| 가이드 투어 시드 | `makeTourDetail`, `makeTourJayerRows`, `makeTourOayerRows`, `makeTourBbRows`, `makeTourBbExternalData`, `TOUR_JAYER_LAYERS`, `TOUR_JAYER_PRODUCT`, `TOUR_JAYER_STEPS`, `TOUR_JAYER_ITEMS` |

> ✅ `ST_CELL_COLOR` 중복은 **해소됐다**. 현재는 공통 모듈 `src/utils/stCellColor.ts` 가 단일 정의이고,
> `constants.ts` 는 이를 **재수출**(`export { ST_CELL_COLOR } from '../../utils/stCellColor'`)할 뿐이다.
> `components/PagedDetailView.tsx` 도 공통 모듈에서 직접 import 한다.

### `helpers.ts` export 목록 (2026-08-06 실측 — 순수 함수/타입 24개)

| 분류 | export |
|---|---|
| 표 행 유틸 | `formatUpdatedDate`, `shouldDisableRow`, `emptyDraftWords`, `sanitizeSignedDecimal`, `findNocBorrowViolations`, `computeExpectedRequestPurpose` |
| 3-way Merge | `MergeComparableRow`(타입), `MergeStats`(타입), `computeLayerMerge` |
| BEFORE/AFTER 비교 | `BaComparableRow`(타입), `toMergeRowInfo`, `BeforeAfterResult`(타입), `computeBeforeAfter` |
| 변경전/변경후 직접 입력 | `isMergeSideEmpty`, `normalizeMergeSide`, `deriveMergeKind`, `emptyMergeRowInfo`, `emptyMergePair`, `parseMergePasteRows`, `validateMergePairs`, `deriveAutoOtherPurpose`·`sameOtherPurpose`(2026-10-19 표 → 상세 목적 자동 선택) |
| Validation System | `isValidationKeywordRow`, `isValidationTarget`, `autoValidationSystem` |
| ADI CD 붙여넣기 | `parseClipboardTable`, `AdiCdHeaderMatch`(타입), `detectAdiCdHeader`, `AdiCdPasteDecision`(타입), `decideAdiCdPaste`, `buildAdiCdRows`, `AdiCdValidationResult`(타입), `validateAdiCdRows` |
| ADI CD 행 수 동일·적용 대상 | `balanceAdiCdRows`, `AdiCdTargetsValidation`(타입), `validateAdiCdTargets`(2026-08-21 신설 — '동일 변경 적용 대상' 표 검증) |
| J↔O layerid 동기화 | `LayerSyncRow`(타입), `layeridFieldConsensus`, `soleParticipantByLayerid`(2026-08-25 신설 — 아래 "J/O-layer 내부(J→J·O→O) 동기화 삭제..." 참조. 이 표는 2026-08-06 실측 이후 다른 export 추가분을 전부 반영하지 않은 부분 목록이다) |

---

## 2. 메인 컴포넌트(index.tsx) 내부 구성

### 2.1 상태(state) 그룹

> 규모(2026-08-06 실측): `useState` **112**개 · `useEffect` **25**개 · `handle*` 핸들러 **89**개.

- **옵션 캐시**: `lineOptions`, `processOptions`, `productOptions`, `processIdOptions`, `top/middle/bottomProductOptions`, `top/middle/bottomProcessOptions`, `Bb*Options`, `Flow*Options`, `sourcePartIdOptions`
- **위저드**: `step`, `form`, `detail`, `errors`
- **J-layer**: `jayerRows`, `jayerFilterSets`, `jayerFilterModalOpen`, `jayerNewFilter`, `jayerBarcodeCache`
- **O-layer**: `oayerRows`, `oayerFilterSets`, `oayerFilterModalOpen`, `oayerNewFilter`, `oayerInfoTab`
  (2026-10-28: `jayerSortBySp`/`oayerSortBySp` 'STEP 정렬' 토글 폐지 — '다음'·'상신' 시 SP 자동 정렬, §4.1 참조)
  (2026-08-25: `jayerChecked`/`jayerDragInfo`/`jayerActiveFilterIds` 와 O-layer 대응 상태 폐지 — "비활성화" 기능 제거 참조)
- **뼈찜(Bb)**: `bbRows`, `bbExternalData`, `bbExternalLoading`, `activeBbTab`, `bbChecked`, `bbAutoFillRanges`, `showAutoFillPanel`, `bbSearchQueries`, `stagedMappings`, `mappedJayerRowIds`, `selectedJayerRowId`, `bbExtCache`(ref), `bbExtPrevPid`(ref)
- **참조문서 병합**: `refDocId`, `refDocLabel`, `refJayerRows`, `refOayerRows`, `mergeConfirmOpen`, `mergePreview`, `mergeSnapshot`, `mergeReselectConfirm`, `mergeModeConfirm`
- **BEFORE/AFTER 비교**: `baSelBefore`, `baSelAfter`, `baSameCount`
- **ADI CD 변경**: `adiCdMapModal`, `adiCdPendingApply`, `adiCdRemoveConfirm`(2026-08-20 신설 — 행 삭제 시 반대쪽에 값이 있을 때 확인), `adiCdTargetDraft`/`adiCdTargetDraftProcessIdOptions`(2026-08-21 신설 — '동일 변경 적용 대상' 표의 상시 입력칸 값과 그 조리법 옵션) (2026-08-20: `adiCdLeaveConfirm` 제거 — 진입/해제 확인은 `onlyMapConfirm` 으로 통합됨)
- **C가문(PRODC)**: `prodcScopeConfirm`
- **Final**: `finalGds` (등록 전 입력 중인 GDS version 값 — 등록된 목록 자체는 `detail.final_entries`)
- **TBV/TLV**: `tbvtlvSdsSelected`, `tbvtlvNoteRows`, `tbvtlvTarget`(2026-12-01), `tbvtlvWarnModal`
- **Validation System**: `vsManuallySet` (상신자가 토글을 직접 눌렀는지 — 이후 자동 판정 갱신 중단)
- **지정 PL / 수신참조 / 주소록**: `designees`, `designeeSearchQuery`, `designeeDropdownOpen`, `designeeError`, `plUserOptions`, `postApprovers`, `postApprover*`, `notifierUserOptions`, `notifier*`, `addressBooks`, `abLoadOpen`, `abSaveOpen`, `abSaveMode`, `abSaveNewName`, `abConfirm`, `abLoadQuery`
- **가이드**: `featureGuideKeys`, `slidePanel` (`GuideBadge` 클릭 시 열리는 슬라이드 패널)
- **가이드 투어**(`?embed=tour`): `tourJCursor`, `tourJChip`, `tourJClicking`, `tourRef`, `snapStateRef`
- **저장/상신**: `saving`, `submitting`, `confirmOpen`, `submitNote`, `savedId`, `loadError`, `editDocStatus`, `productionDate`, `isPersistingRef`, `isLoadingEditRef`, `originalRequesterRef`, 각종 confirm 모달 상태(`deleteConfirm`, `mapTypeChangeConfirm`, `onlyMapConfirm`, `bbResetConfirm`, `specialCareConfirm`, `filterDeleteConfirm`, `filterAllDeleteConfirm`)

### 2.2 핸들러 그룹 (접두사별 — 2026-08-06 실측, 총 89개)
| 접두사 | 개수 | 비고 |
|--------|------|------|
| `handleJayer*` | 7 | J-layer 행 편집/붙여넣기/일괄설정/필터적용 (2026-08-25: 체크/드래그/일괄비활성·복원 6개 폐지, `handleJayerApplyFilter` 신설) + 수동 추가 행 삭제 `handleJayerRemoveRow`(2026-10-05 신설) — **2026-10-26 `handleJayerAddRow`·`handleJayerRemoveRow` 폐지**(행 추가·✕ 삭제 제거, §4.1 참조) |
| `handleOayer*` | 7 | O-layer (J-layer와 대칭 구조) + `handleOayerRemoveRow`(2026-10-05 신설) — **2026-10-26 `handleOayerAddRow`·`handleOayerRemoveRow` 폐지** |
| `handleBb*` | 8 | 뼈찜 표 + entry + 외부 데이터 매핑 — **2026-10-26 `handleBbAddRow` 폐지** |
| `handleAdiCd*` | 10 | ADI CD 셀 편집·행 추가(양쪽 동시)/삭제(양쪽 동시+삭제확인)·미등록 토글·붙여넣기·컬럼 매핑 + '동일 변경 적용 대상' 입력칸 편집/추가(완전성·중복 검사)/삭제 3개(2026-08-21 신설) |
| `handleFlow*` | 4 | Flow chart 행 |
| `handleMap*` / `handleMerge*` / `handleProdc*` / `handleBa*` | 각 3 | `handleBa*` = BEFORE/AFTER 선택·적용·해제 |
| `handleFilter*` / `handleDetail*` / `handleApply*` | 각 2 | |
| 기타 단일 핸들러 | 각 1 | `handleSubmitClick`, `handleSubmit`, `handleSaveDraft`, `handleIdleAutoSave`, `handleReset`, `handleNextStep`, `handlePrevStep`, `handleRequestPurposeSelect`, `handleOnlyMapConfirm`, `handleOnlyProdcChange`, `handleRegionMapChangeChange`, `handleEaChangeChange`, `handleMshotChangeChange`, `handleRadioChange`, `handleImagePaste`, `handleRefDocSelect`, `handleStageMapping`, `handleClearStaging`, `sortJayerRowsBySp`·`sortOayerRowsBySp`·`sortBbRowsBySp`(2026-10-28 — `handleSortBbRows` 대체), `handleResetBbRows`, `handleOpenAutoFillPanel`, `handleAddRange`, `handleRemoveRange`, `handleRangeChange`, `handlePartidSelectionBlur`, `handleDragEnd` 등 (2026-08-20: `handleSelectAdiCdPurpose`/`handleLeaveAdiCd` 제거 — ADI CD 변경 진입/해제가 `handleRequestPurposeSelect` 로 통합됨) |

### 2.3 렌더 함수 → Step 컴포넌트 (✅ 분리 완료)
메인 `return` 은 `step` 값에 따라 §1의 Step 컴포넌트를 렌더한다. 기존 `renderStepN()` 인라인 렌더 함수는 모두 제거되고 `components/StepN.tsx` 로 분리됨.

| step | 컴포넌트 | 역할 |
|------|----------|------|
| 1 | `Step1` | 기본정보 + 목적/라인/제품 + Flow/Bb entry |
| 2 | `StepMap` | MAP 변경 단계 |
| 3 | `Step2` | J-layer 표 |
| 4 | `Step3` | O-layer 표 + TBV/TLV·partial_shot 정보 탭 |
| 5 | `Step4` | 뼈찜(Bb) 표 + 자동채움·매핑 |

### 2.4 단계 이동 규칙 (`goToStep` — 2026-08-10 신설)

'다음'/'이전' 버튼과 **상단 인디케이터 탭 클릭**이 모두 `goToStep(target)` 하나를 거친다.

| 방향 | 규칙 |
|---|---|
| 뒤로 (`target < step`) | **검증 없이 즉시 이동.** 이미 통과해서 지나온 단계다. |
| 앞으로 (`target > step`) | `현재 step` ~ `target-1` 을 **순서대로 `validate()`**. 전부 통과해야 `target` 도달. |
| 전진 실패 | **처음 막힌 단계에 멈추고**(`setStep(s)`) 오류 토스트 + `scrollToFirstError(s)`. 단 `validate()` 가 `redirectStep` 을 돌려주면 그 단계로 보낸다 — **(2026-10-20) 현재 단계에 고칠 오류가 하나도 없으면 오류가 있는 가장 앞 단계**(`helpers.ts` `errorRedirectStep`, 오류 키 → 단계 표는 `constants.ts` `ERROR_KEY_STEPS`). 상신·이력 바로 등록도 같은 규칙. |
| 현재 단계 클릭 / 범위 밖 | 무동작. |

- **범위 밖의 상한은 고정 5가 아니라 `lastStep` 이다 (2026-08).**
  `Only MAP` / `MAP 삭제` 는 J-ayer·O-ayer·Backbone 을 작성하지 않으므로 `lastStep = 2`(MAP 정보)다.
  `goToStep` 이 `target > lastStep` 을 막으므로 **버튼·인디케이터 탭·키보드 모두 한 곳에서 차단**된다.
  - 하단 버튼: `step < lastStep` 이면 `다음 →`, 아니면 `📤 상신` → 2단계에서 바로 상신한다.
  - `handleSubmitClick` 은 `validate(5)` 가 아니라 **`validate(lastStep)`** 을 돌린다.
    5단계 검증은 J-ayer↔Backbone 매핑 검사라 이 경로에서는 돌면 안 된다.
  - 인디케이터는 `disabledSteps` 로 3·4·5 를 **흐리게(opacity .4) 남긴다** — 숨기지 않는 이유는
    전체 흐름 중 어디까지 작성하는지 보이고, 요청 목적을 되돌리면 그대로 살아나기 때문이다.
  - ⚠️ 잠긴 단계에는 **완료(✓) 표시를 하지 않는다.** 지나온 단계가 아니라 '거치지 않는' 단계다.

- **통과 여부를 캐시하지 않는다 [중요].** "한 번 통과했다"는 기록을 남기면, 뒤로 돌아가 필수값을
  지운 뒤에도 앞으로 나갈 수 있게 되어 검증이 무력화된다. 전진할 때마다 매번 새로 `validate()` 한다.
  이 때문에 인디케이터는 **회색 잠금 표시를 하지 않고 클릭 시점에 판정**한다
  (`validate()` 가 `setErrors` 부작용을 가져 렌더 중 호출이 불가능한 이유도 있다).
- **전진 시작점이 `1` 이 아니라 `현재 step` 인 이유**: 각 단계의 입력은 그 단계 화면에서만 편집할 수
  있으므로, 지나온 단계를 깨뜨리려면 반드시 그 단계로 되돌아가야 한다. 되돌아가면 `step` 이 낮아져
  다음 전진 때 그 단계부터 재검증된다.

#### 관문 모달 3개 (검증 통과 후 사용자 확인)

`step 1` 특이사항 미기재(`specialCareConfirm`) · `step 4` TBV/TLV 미입력(`tbvtlvWarnModal`) ·
`step 4→5` 요청 목적 확인(`purposeMismatchConfirm`, 2026-08 신설 — 아래 참조).
탭으로 여러 단계를 건너뛸 때도 **그대로 통과해야 한다**(탭으로 우회 불가).

- `pendingStepTarget` (state): 모달이 뜬 시점의 **최종 목적지**. `'계속 진행'` 시 `step+1` 이 아니라
  이 목적지까지 이어서 이동한다. 없으면 여러 단계 점프 중 목적지가 유실된다.
- `ackedStepGatesRef` (ref): 이번 이동에서 **이미 확인한 관문**. 없으면 step1 관문 확인 →
  step4 관문 → `'계속 진행'` → step1 관문 재등장으로 **두 모달이 무한 반복**된다.
- ⚠️ 확인 기록을 비우는 곳은 **`startStepMove` 한 곳뿐이다.** 공용 `ConfirmModal` 은
  `onClick={() => { onConfirm(); onClose(); }}`(`components/Modal.tsx`)로 **onConfirm 직후 항상
  onClose 를 부르므로**, `onClose` 에서 비우면 방금 이어서 뜬 다음 관문의 기록까지 지워진다.
- `startStepMove` = 사용자가 새로 시작하는 이동(버튼·탭) / `resumePendingStep(gate)` = 모달 '계속 진행'.
- **(2026-11-09) `step 1` 중복 요청서 차단 관문** — 위 관문 모달보다 **먼저**, STEP1 `validate()` 통과 직후 돈다.
  확인 모달이 아니라 **차단**이라 '계속 진행'이 없다. 비동기(API)라 `runStep1DuplicateGate(target)` 가 응답을 받은 뒤
  `duplicateClearedRef = true` 로 두고 `goToStep(target)` 을 다시 부른다(그 뒤 관문들이 다시 불러도 재확인하지 않음).
  `duplicateClearedRef` 는 `startStepMove` 와 이동 완료 시 비운다. 상세는 아래 "기능 변경 (2026-11-09 …)" 절.
- step 4 관문(tbvtlv·요청 목적 확인)은 **관문이 있는 단계로 먼저 이동한 뒤** 모달을 띄운다 → 취소해도
  이동은 계속되지만(요청 목적 확인 관문은 취소해도 STEP5로 진행— 아래 참조), 값을 고치려면 STEP4로
  다시 돌아와야 한다.

##### `step 4→5` 요청 목적 확인 관문 (2026-08 신설)

Jayer·Oayer 표의 "요청 기준"(`new_or_copy`) 값을 근거로 이 요청서에 맞는 요청 목적을 역산해,
현재 `detail.request_purpose` 와 다르면 STEP5 로 넘어가기 전에 확인 모달을 띄운다.

- 판정 함수: `helpers.ts` `computeExpectedRequestPurpose(jayerRows, oayerRows)` (순수 함수, 비활성
  행 제외). 규칙:
  - 신규(`NOC_NEW`)만 존재 → `'신규'`
  - 차용(`NOC_BORROW`)만 존재 → `'차용'`
  - 신규 + 차용 둘 다 존재 → `'신규+차용'`
  - 기등록(`NOC_REGISTERED`)·layer삭제(`NOC_LAYER_DELETE`)·미진행(`NOC_NOT_PROCEEDING`)만 존재(신규/차용
    없음) → `'기타'`
  - 활성 행이 아예 없음 → `null`(판정 불가 — 검사 자체를 생략, 모달 안 뜸)
  - 신규/차용에 기등록·layer삭제·미진행이 섞여 있어도 무시하고 신규/차용 기준으로만 판정한다.
- 계산된 값과 현재 값이 같으면 모달 없이 그대로 STEP5 로 진행.
- 다르면 `purposeMismatchConfirm`(계산된 목표 값을 담는 state, `null`=닫힘)에 값을 채워 모달을 띄운다.
  - **(2026-11-09 변경) 취소 없음 — '확인' 하나만 있고 무조건 변경된다.** '확인'과 우측 상단 닫기(✕) 모두
    `handlePurposeMismatchConfirm` 으로 `detail.request_purpose` 를 계산된 값으로 바꾸고 STEP5로 진행한다.
    모든 문서(신규 작성·반려 재상신·중단 재개, MAP 정보 잠금 여부 무관)에 같다.
  - 공용 `ConfirmModal` 은 취소 버튼이 고정이라 쓰지 않고 `Modal` + `footer`('확인', `common.confirm`)로 직접 그린다.
  - 문구: `request.purpose_mismatch_body` — "Jayer/Oayer 표의 요청 기준에 따라 이 요청서의 요청 목적을 '{{purpose}}'(으)로
    변경합니다." (`purpose_mismatch_apply` 키는 삭제)
  - 종전(2026-08~11-08)엔 '적용'/'취소'가 있었고 취소하면 값을 그대로 두고 진행했다. 그 구분용 ref
    (`purposeMismatchAppliedRef`)와 `handlePurposeMismatchApply`/`Close` 는 제거됐다.
- **MAP 정보 잠금 문서와의 관계(2026-11-09)**: R/고정 후결자 합의 이력으로 잠긴 문서(`map_info_locked`)는 STEP1 요청 목적
  버튼이 여전히 disabled 다(직접 선택 불가). 이 관문으로 **신규·차용·신규+차용 사이**에서 바뀌는 것만 서버가 허용한다 —
  아래 "기능 변경 (2026-11-09 — 잠긴 문서도 요청 기준에 따른 요청 목적 변경 허용)" 참조.

#### 인디케이터(`WizardIndicator`)

- optional prop `onStepClick?: (step: number) => void` · `stepTitle?: (label: string) => string`.
  **미지정 시 기존 표시 전용 동작 그대로**(클릭·키보드 비활성).
- 현재 단계는 클릭 대상에서 제외. 클릭 가능한 단계는 `.wizard-step.clickable`(커서·hover·focus 표시),
  `role="button"` + `tabIndex=0` + Enter/Space 키 지원.
- **투어 모드(`?embed=tour`)는 `onStepClick={undefined}`** — URL 이 단계를 지정하는 읽기 전용
  미리보기라 탭 이동을 막는다.
- `scrollToFirstError(atStep = step)`: 탭 점프 시 `setStep` 직후 호출되면 클로저의 `step` 이 아직
  갱신 전이라 신뢰할 수 없어 대상 단계를 인자로 받는다. 기본값이 `step` 이라 기존 호출부는 불변.
  이동 대상은 `ERROR_SCROLL_TARGET_SELECTOR`(빨간 문구·표 칸·테두리만 빨간 입력칸) 중 화면 순서상 첫 요소다(2026-12-02 — §4.1 참조).

### 2.5 가이드 기능 키(`feature_key`) 원칙 (2026-11-10 신설)

- **원칙**: `/guide` 가이드 페이지에서는 **모든 기능**의 가이드를 작성할 수 있어야 한다.
  기능 가이드는 `feature_key` 단위로 작성되고, 그 목록은 프론트에 고정돼 있다 —
  `frontend/src/types/index.ts` 의 `GuideFeatureKey` 타입 + `GUIDE_STEP_FEATURES`(Step 별 목록).
  목록에 없는 항목은 `/guide` 에서 고를 수 없으므로 가이드를 쓸 방법이 없다.
- **새 항목(입력 필드·섹션·기능)을 추가할 때**: 가이드 기능 키를 무조건 추가하지 않는다.
  **추가할지 여부를 반드시 사용자에게 먼저 묻는다**(CLAUDE.md 규칙 L).
- **추가하기로 했을 때 손댈 곳** (백엔드 `Guide.feature_key` 는 자유 문자열이라 변경 없음):
  1. `types/index.ts` — `GuideFeatureKey` 에 키 추가, `GUIDE_STEP_FEATURES[n]` 에 **화면 배치 순서대로** 삽입.
  2. `locales/ko.json`·`en.json` — `guide.feat.<key>` 동시 추가(`/guide` 기능 선택 목록·슬라이드 패널 제목).
  3. 해당 Step 컴포넌트 라벨 옆에 `<GuideBadge fk="<key>" tk={t('guide.feat.<key>' as never)} />`.
     배지는 그 키로 작성된 글 가이드가 있을 때만(`featureGuideKeys`) 보인다.
- 키 이름 규칙: `step<N>_<항목>` — `N` 은 `GUIDE_STEP_FEATURES` 의 Step 번호(MAP 정보 영역은 `step2_*`).

---

## 3. 리팩토링 진행 현황 & 향후 방향

| 단계 | 내용 | 상태 | index.tsx |
|------|------|------|-----------|
| 1차 | 독립 단위 분리(상수·팩토리·ProdcRow/Mshot/Wizard) | ✅ | 4,083 → 3,795 |
| 2차 | 5개 Step 컴포넌트 분리(renderStepN → StepN) | ✅ | 3,795 → 2,242 |
| 3차 | 순수 헬퍼(helpers.ts) + 공유 필터 모달(FilterManageModal) 분리 | ✅ | 2,242 → 2,028 |
| **현황** | **3차 종료 후 기능 추가분 누적** — 참조 요청서 Merge/BEFORE·AFTER 비교, ADI CD 변경, C가문 `prodc_scope` 게이트·ONLY 스코프, Validation System, 가이드 투어, MAP 삭제/수정·연구소 제품 등 | — | **2,028 → 4,548** (2026-08-06 실측) |

> ⚠️ 위 1~3차 수치는 **2026-06 리팩토링 당시의 기록**이다. 이후 신규 기능이 index.tsx 에 계속 쌓여
> 현재는 4,452줄로, 리팩토링 종료 시점(2,028줄)의 2배가 넘는다. §3.1 의 "2,028줄을 합리적 종료점으로
> 인정" 결론은 **그 시점의 판단**이며, 재분리 필요성은 현재 규모 기준으로 다시 판단해야 한다.

### 3.1 커스텀 훅으로 핸들러 추출 — ⛔ 검증 결과 비권장

원래 계획했던 `useJayer`/`useOayer`/`useBbTable` 분리를 **코드로 검증한 결과, 도메인이 분리 불가능**하여 진행하지 않기로 결정했다(2026-06). 근거:

- **Jayer ↔ Bb 교차 쓰기**: `handleJayerBulkDisable` 이 `setSelectedJayerRowId`·`setStagedMappings`(Bb 매핑 state)를 변경.
- **Bb ↔ Jayer 교차 읽기/쓰기**: `handleApplyMappings`·`buildAutoFillRows` 가 `jayerRows`·`detail.bb_entries`·`bbExternalData` 를 읽고 `setMappedJayerRowIds`(jayer 결합)를 씀.
- **effect 의 연쇄 동기화**(판단 당시 16개 → **2026-08-06 실측 25개**): 대부분 `detail.*` 에 키를 두고 옵션 캐시 + `setDetail` 연쇄 초기화 + jayer/oayer 행 채우기를 교차 수행. 전부 `eslint-disable react-hooks/exhaustive-deps` 로 **의존성 배열을 의도적으로 부분 지정**, 공유 `isLoadingEditRef` 가드 ref 사용.

→ 훅으로 옮기면 (1) 주입 의존성이 도메인당 15~30개로 폭증해 복잡도가 오히려 증가하고, (2) **state 소유권 이동이 클로저 캡처·effect 실행 타이밍을 바꿔 `tsc` 가 못 잡는 런타임 버그**(stale closure / effect 순서)를 유발할 수 있다. "기존 기능 무손상 최우선" 원칙과 충돌하므로 **당시 상태(2,028줄)를 합리적 종료점으로 인정**했다(2026-06 판단 — 현재 규모는 §3 표의 '현황' 행 참조).

> 굳이 추가로 줄여야 한다면: 남은 confirm/merge/submit 모달(8~28줄, 이미 공용 `ConfirmModal`/`Modal` 기반)을 컴포넌트화할 수 있으나 props 주입 오버헤드 대비 이득이 적다. 훅 추출이 정말 필요해지면 **도메인이 아니라 응집된 한 덩어리**(예: 옵션-fetch effect 묶음)부터, 광범위한 수동 회귀 테스트를 동반해 시도할 것.

### 3.2 분리 작업 진행 원칙 (필수 — 후속 작업 시에도 동일)
- 한 번에 한 단위씩, **파일별 개별 커밋** (CLAUDE.md 규칙 E).
- **state 소유권은 index.tsx 에 유지**, JSX·순수 함수만 이동(props 주입). 이것이 `tsc` 로 완전 검증 가능한 안전 패턴.
- 각 단계마다 검증: `npx tsc --noEmit` 의 전체 error 개수가 **작업 직전 실측값과 동일**한지 확인(고정 상수가 아니다 — 2026-06 당시 47개 → **2026-08-06 실측 24개**). 이 error 들은 모두 기존 i18n strict 키 타이핑 / es5 target `Set` 순회 관련 pre-existing 이므로, 파일만 이동했다면 총수가 불변인 것이 곧 신규 0 의 증명이다. 신규 `TS2304/2305/2307/2552/6133`(미정의·import·미사용) 발생 시 즉시 수정.
- 동작 동일성이 핵심. 로직/문구 변경 금지(요청 시에만).

---

## 4. 알려진 pre-existing 이슈 (이번 리팩토링 무관)
> 아래는 모두 **2026-08-06 재실측**으로 확인한 현재 상태다.

- `tsc --noEmit` 기준 전체 **24개** error 존재 — i18n `t()` 의 strict 키 타입 + `Set` 순회(es5 target).
  파일별 분포: `Step3.tsx` 6 · `Step2.tsx` 6 · `RequestPage/index.tsx` 4 · `Navbar.tsx` 3 · `VOCPage.tsx` 2 · `Step4.tsx` 1 · `GuidePage.tsx` 1 · `PagedDetailView.tsx` 1.
  **베이스라인은 고정 상수가 아니다** — 2026-06 문서에 적힌 47개는 옛 값이고, 후속 작업에서는 "작업 직전 실측값과 동일한지"로 판단할 것.
- ⚠️ `npx react-scripts build` 는 **현재도 실패한다**(종료코드 1). 원인은 그대로 `Navbar.tsx:227` 의 `t('profile.name')` — i18n strict 키 타입 TS2345.
  ```
  $ CI=true npx react-scripts build
  Failed to compile.
  TS2345: Argument of type '["profile.name"]' is not assignable to parameter of type ...
    > 227 |   <span className="dropdown-label">{t('profile.name') || '이름'}</span>
  ```
  이전 커밋에서도 동일하게 실패하는 pre-existing 이슈다. "CRA 빌드는 통과한다"는 과거 기술은 더 이상 사실이 아니다.
- 테스트는 통과한다: `npx react-scripts test --watchAll=false` → **2 suites / 67건 전부 통과**
  (`RequestPage/helpers.test.ts` 63건 + `locales/terminology.test.ts` 4건).
- ⚠️ **(2026-10-02 기록 — 조치 보류) `RequestPage/draftRoundTrip.test.tsx` 가 간헐적으로 실패한다.** 실행할 때마다 실패하는
  테스트가 다르다 — 같은 날 관측: 변경 후 1회 `저장된 행의 st가 X면 TBV/TLV 항목이 사라진다`(`tbvtlv_entries` 가 `[]` 가
  아니라 1개), 변경 전 기준 상태 1회 `Only MAP: 잠긴 단계를 클릭해도 이동하지 않는다`, 이후 3회 연속 14건 전부 통과.
  `docs/APPROVAL.md` 에도 같은 파일의 Only MAP 잠금 테스트가 간헐 실패한다는 기록이 이미 있다.
  원인은 **추정만 했고 재현·확인하지 않았다**: `renderLoadedPage` 가 `await Promise.resolve()` 를 고정 20회 돌려 effect 완료를
  기다리므로 effect 가 늦으면 저장 시점에 값이 남는 것으로 보인다(조건 대기 `waitFor` 가 아님). 같은 헬퍼를 쓰는 테스트는
  모두 같은 위험을 공유한다. 결과가 달라지면 변경 탓으로 단정하지 말고 기준 상태에서 같은 테스트를 먼저 돌려 비교할 것.
  조사하려면: 반복 실행으로 재현 → 고정 횟수 대기를 조건 `waitFor` 로 교체.
- ⚠️ **(2026-10-28 기록 — 조치 보류, 사용자 결정) 조리법을 빠르게 바꾸면 늦게 도착한 이전 응답이 J/O 표를 덮어쓴다.**
  `fetchJobFileLayerAndPopulateJayer`/`fetchOvlLayerAndPopulateOayer` 는 응답이 지금 선택된 조리법의 것인지 확인하지 않고
  `setJayerRows`/`setOayerRows` 한다. 조리법 A(응답 지연) → B 로 바꾸고 A 응답이 나중에 오면, 칸에는 B 가 보이는데 표는 A 의
  데이터(0건이면 빈 표)가 된다. 재현 테스트(A 응답을 보류 → B 선택 → A 해제)로 J 2행 → 0행을 확인했다(2026-10-28).
  조회가 로컬 MySQL 테이블이라 평소에는 드물다(추정). 빈 표가 되는 경우는 2026-10-28 의 0행 상신 확인 모달(§4.1)이 상신 전에 잡는다.
  고치려면: 조회 시점의 조리법을 기억해 두고 응답이 왔을 때 현재 조리법과 다르면 버린다.
- ⚠️ **(2026-11-10 기록 — 조치 보류, 사용자 결정) 저장 문서를 불러온 뒤 요청 목적을 바꿔도 로드 가드(`isLoadingEditRef`)가 풀리지 않는다.**
  `handleRequestPurposeSelect`·`applyMapOnlyScope` 는 이 값을 `false` 로 바꾸지 않는다. '숫자 확인 필수' 작업 중 이 가드로 사진 초기화를
  막아 보니, 불러온 문서에서 요청 목적을 Only MAP 으로 바꿔도 사진이 남는 것을 테스트로 확인했다(그래서 그 기능은 이 가드를 쓰지 않는다).
  같은 가드로 막힌 다른 연쇄 초기화도 이 경로에서 건너뛸 수 있으나, 실제로 문제가 되는 곳이 있는지는 **확인하지 못했다**.
- 하드코딩 한글 문자열 다수 잔존 — CLAUDE.md 규칙 G(i18n) 위반이나, 분리 시 동작 보존 위해 원문 그대로 이동했다. 추후 `request.*` 키로 일괄 이관 필요. 현존 확인된 예:

  | 파일 | 문자열 |
  |---|---|
  | `MshotImageUpload.tsx` | "Ctrl+V 로 이미지를 붙여넣으세요" |
  | `Step2.tsx` / `Step3.tsx` | `활성 N / 전체 N`, "STEP 정렬", ~~"+ 행 추가"~~(2026-10-26 버튼 삭제), "선택 비활성화" |
  | `Step4.tsx` | ~~"+ 행 추가"~~(2026-10-26 버튼 삭제), "범위 추가" |
  | `StepMap.tsx` | ~~"특정 제품 삭제 필요"~~ → 2026-10-15 `request.mshot_delete_desc` 로 이관 완료 |
  | `FilterManageModal.tsx` | "저장된 필터", "저장된 필터가 없습니다.", "새 필터 만들기", "필터 수정", "수정 적용", "+ 추가", "수정", "삭제", "전체 삭제", "닫기", "키워드 입력 후 Enter", "🔵 STEPSEQ / 🟢 STEP 설명 / 🟠 PPID" |

---

## 4.1 기능 변경 이력 (2026-06)

### 기능 추가 (2026-12-29 — C가문 지도 편차 변경에 '중간' 추가)

- **의도(사용자)**: 중간 제품에도 지도 편차가 있으므로 북쪽·남쪽처럼 '변경 여부 / X값 / Y값'을 적을 수 있어야 한다.
- **화면**: ONLY C가문 제품 `Yes` 일 때 지도 편차 줄이 북쪽 → 중간 → 남쪽 순서로 보인다. 변경 사유는 종전처럼 공용 1칸이다.

  | 상황 | 중간 줄 |
  |---|---|
  | 중간 사용 여부 '사용' (제품 해당 위치 '중간' 선택 포함) | 열림, 기본값 '변경 있음', X·Y·변경 사유 필수 |
  | 미선택·'미사용', ONLY 북쪽/남쪽 | '변경 없음'으로 잠김 |
  | CLONE / EXISTING | '변경 없음'으로 잠김(북·남과 같음) |
  | '사용' → '미사용' | 중간 X·Y 를 비우고 '변경 없음'. 변경이 중간에만 있었으면 공용 사유도 비운다 |

- **검증(사용자 결정)**: 중간은 필수·숫자 형식만 본다. 북·남 상호검증(X 절대값 같고 부호 반대, Y 동일)에는 넣지 않는다.
- **상세 보기·이미지/엑셀 내보내기**: 북쪽과 남쪽 사이에 `[중간] X: … / Y: …`. 중간을 쓰지 않는 의뢰서는 줄을 넣지 않는다(`hasMiddleMapValue`).
- **도입 전 의뢰서(중간 키 없음)**: 작성 화면에는 '변경 없음'으로 보이고, **불러와 저장해도 키를 만들지 않는다**. 값을 채워 넣으면
  이전 회차와 MAP 정보가 달라진 것으로 판정돼 R·O 재합의가 다시 생기기 때문이다. 중간이 '사용'인 옛 의뢰서는 필요하면 직접 '변경 있음'을 고른다.
- **구현**: `detail.map_change_middle`·`map_value_x_middle`·`map_value_y_middle`(`additional_notes` JSON, DB 마이그레이션 없음).
  `RequestPage/index.tsx` `middleUsePatch`·`handleProdcMiddleUseChange`, `constants.ts` `C_REGIONS`·`hasMiddleMapValue`·`mapInfoDefaults`·`isLockedMapDefault`.
  서버는 `RequestDocument.MAP_INFO_FIELDS` 에 3개를 더해 MAP 정보 잠금과 R·O 재합의 비교 대상이 된다. 결재 경로는 바뀌지 않는다.
- **범위 밖(그대로 둠)**: 영상 가이드 데모(`Step2CfamilyDemo.tsx`)는 북·남만 보여준다. 가이드 기능 키는 기존 `step2_map_deviation` 을 쓴다.
- **테스트**: `RequestPage/middleMapDeviation.test.tsx`, `PagedDetailView.lockedDefault.test.tsx`(중간 줄 표시),
  `tests.py` `test_middle_map_deviation_*`.
- **수동 검증**:
  1. [의뢰서 작성 → STEP1 입력 → '다음' → MAP 목적 `NEW` → ONLY C가문 제품 `Yes` → 제품 해당 위치 `북쪽`] → [기대: 지도 편차가 북쪽·중간·남쪽 3줄이고 중간은 '변경 없음'으로 잠김]
  2. [중간 '사용 여부' → `사용`] → [기대: 중간 줄이 '변경 있음'으로 열리고 X·Y 에 `*` 표시]
  3. [중간 X·Y 를 비운 채 '다음'] → [기대: 중간 X·Y 칸에 "필수 입력 항목입니다."]
  4. [북쪽 10/5, 남쪽 -10/5, 중간 3/7 입력 → '다음'] → [기대: 중간 값 때문에 뜨는 오류가 없다. 실패 신호: 중간에 부호·Y 동일 오류]
  5. [상신 후 결재 현황 → 의뢰서 행의 제품명 클릭 → MAP 정보] → [기대: `[북쪽] … / [중간] X: 3um / Y: 7um / [남쪽] …`]
  6. [중간 '사용 여부' → `미사용`] → [기대: 중간 줄이 비워지고 '변경 없음'으로 잠김]
  7. [이 기능 이전에 상신·반려된 C가문 의뢰서 → '수정 후 재상신' → 아무것도 바꾸지 않고 상신] → [기대: 중간이 '변경 없음'으로 보이고, 결재 경로가 종전과 같다]

### 기능 추가 (2026-12-26 — 특정 제품 분류는 '숫자 확인 필수'에서 제외)

- **의도(사용자 결정)**: 홈 '연간 제품별 의뢰 현황'의 분류(디자인룰) 중 숫자 확인 자체가 불필요한 분류는 PPPP 가 있어도 '해당 없음'으로 둔다.
- **설정**: `.env` 의 `NUM_CHECK_EXCLUDED_NANO` — 차트 막대 이름의 나노 숫자를 쉼표로 적는다(예: `28,65`). 비우면 기능 꺼짐.
  숫자가 아닌 항목(`28나노` 등)은 경고 로그를 남기고 무시한다. 바꾼 뒤 backend 재시작이 필요하다.
- **분류 기준**: 홈 차트와 같다(`docs/HOME_STATS.md` §2) — 조합법 단위 수동 매핑 → `DesignRule` 마스터 단일 매칭.
  의뢰서 단위 수동 매핑은 승인 문서에만 붙으므로 보지 않는다.

  | 문서 | 동작 |
  |---|---|
  | 제외 분류 조합법 + NEW + PPPP | '해당 없음' 고정, 값·사진 비움, 안내 `request.num_check_excluded_hint` |
  | 목록에 없는 분류 | 종전과 같음 |
  | 미분류 조합법, 제외 목록 조회 실패 | 숫자 확인 유지(사용자 결정) |
  | 이미 결재 중인 문서 | 저장된 값 그대로 System R 이 검증(사용자 결정). MASTER 결재 유지 수정도 저장된 '해당 있음'을 유지 |
  | 임시저장·반려 문서를 다시 열 때 | 제외 적용 — 저장돼 있던 값·사진이 비워진다 |
  | R 이 '해당 있음'으로 합의해 MAP 정보가 잠긴 문서 | 합의 값 유지(바뀌면 R·O 를 다시 거치므로). 기준값이 없으면 다 채워진 저장본을 합의 값으로 본다 |

- **구현**: `api/design_rule_stats.py` `num_check_excluded_processes()` → `GET /api/form-options/num-check-config/` 응답 `excluded_processes`
  → `RequestPage/index.tsx` `numCheckExcluded`(판정)·`StepMap.tsx`(안내). 잠긴 문서 저장 검사는 `RequestDocument._num_check_change_allowed` 가
  같은 규칙으로 '해당 없음'을 허용한다. DB 마이그레이션 없음.
- **주의**: 제외 목록은 작성 화면을 열 때 한 번 읽는다. 분류나 `.env` 를 바꾼 뒤에는 화면을 새로 열어야 반영된다.
- **테스트**: `tests.NumCheckExcludedProcessTest`·`tests.MapInfoLockNumCheckExcludedTest`, `RequestPage/numCheckExcluded.test.tsx`.
- **수동 검증**(준비: 홈 차트에서 '28나노'로 분류된 조합법 중 J/O 표 PP 에 PPPP 가 있는 제품을 고른다):
  1. [`.env` 에 `NUM_CHECK_EXCLUDED_NANO=28` → backend 재시작 → PL 로그인 → 의뢰서 작성 → 그 제품 선택 → '다음' → MAP 목적 `NEW`] →
     [기대: '숫자 확인 필수'가 '해당 없음', 값 칸 잠김, "숫자 확인 대상이 아니므로" 안내. 실패 신호: '해당 있음'으로 바뀜]
  2. [1번에서 '다음'] → [기대: 숫자 확인 오류 없이 넘어간다. 실패 신호: "필수 입력 항목입니다."]
  3. [28나노가 아닌 PPPP 제품으로 1번 반복] → [기대: '해당 있음' + 값 선택 필수(종전과 같음)]
  4. [설정 전에 '13 이상' + 사진 2장으로 임시저장한 28나노 의뢰서를 다시 열기 → STEP2] → [기대: '해당 없음', 값·사진이 비어 있다]
  5. [R 이 '해당 있음'으로 합의한 뒤 반려된 28나노 의뢰서 → '수정·재상신' → STEP2 → 임시저장] →
     [기대: '해당 있음'과 값이 그대로이고 저장된다. 실패 신호: 저장 400 오류]
  6. [`NUM_CHECK_EXCLUDED_NANO=` 로 비우고 backend 재시작 → 1번 반복] → [기대: '해당 있음'(기능 꺼짐)]

### 버그 수정 (2026-12-21 — 임시저장·자동저장이 상신 의견을 지우던 문제)

- **증상**: 반려·중단·진행 중 문서를 편집 화면에서 '임시저장'하거나 20분 자동저장이 돌면, 상세 화면의 상신 의견(`reference_materials`)이 빈 값으로 덮어써졌다.
- **원인**: `handleSaveDraft`·`handleIdleAutoSave` 가 `buildEnrichedForm(undefined, …)` 로 저장해 `reference_materials: note ?? ''` 가 빈 문자열이 됐다.
- **수정(사용자 결정: 상신 의견은 지워지면 안 된다)**: 편집 문서를 불러올 때 상신 의견을 `loadedKeepRef` 에 보관하고, 임시저장·자동저장이 그 값을 그대로 보낸다.
  상신 의견은 종전대로 **상신·재상신·재개·지정 PL 수정 상신 때만** 그때 입력한 새 의견으로 바뀐다. 새 의뢰서(불러온 문서 없음)는 빈 값 그대로.
- **바꾸지 않은 것(사용자 결정)**: 임시저장·자동저장 때 제목 끝 날짜가 오늘로 바뀌는 동작은 그대로 둔다(MASTER 결재 유지 저장만 상신일 유지 — 아래 항목).
- **테스트**: `RequestPage/draftHistoryPreserve.test.tsx` 4건 추가(반려·중단·진행 중 임시저장, 중단 자동저장). 수정 전 코드에서 4건 모두 실패(`''` 저장)를 확인했다.
- **수동 검증**: [상신 의견을 적어 상신한 의뢰서를 반려시킨다 → 결재 현황에서 '수정·재상신' → '임시저장'] →
  [결재 현황에서 그 의뢰서 상세를 다시 열기 → 기대: 상신 의견이 그대로 보인다(실패 신호: 상신 의견 칸이 사라짐)].
  중단 문서('▶ 수정' → '임시저장')도 같다.

### 기능 추가 (2026-12-21 — MASTER 결재 유지 수정: 진행 중·중단 의뢰서를 상신 없이 저장)

- **의도(사용자)**: 상신 중인 요청서의 오타·잘못된 값을 반려·중단 없이 고친다. 쿼리·API 로 고치면 오래 걸린다.
- **진입**: 결재 현황 상세 모달 `✏️ 수정 (결재 유지)`(MASTER, 진행 중·중단, 철회 요청 확인 대기 아님) → `/request` `state { editDocId, masterEdit: true }`.
- **화면(`isMasterEditMode`)**: 제목 '의뢰서 수정 (MASTER · 결재 유지)', 마지막 단계 `💾 저장 (결재 유지)` → 상신과 같은 검증 → 확인 창 → `update` 만 호출.
  임시저장·자동저장 없음. 모든 항목 수정 가능(결재 경로는 다시 계산하지 않는다 — 사용자 결정). 상신 의견·제목 상신일·`validation_system_submitted` 유지.
- **변경 이력**: 고치기 전 내용을 `history[]` 에 `masterEdit` 표시와 함께 쌓는다. 회차 이름·비교 기준 규칙은 `docs/APPROVAL.md` Case W.
- **i18n**: `request.master_edit_title`·`master_edit_subtitle`·`master_edit_save`·`master_edit_confirm_title`·`master_edit_confirm_msg`·`master_edit_success`,
  `request.round_master_edit_label`·`current_round_master_edit_label`, `approval.master_edit` (ko/en).
- **가이드 기능 키**: 추가하지 않음(입력 항목이 아니라 MASTER 전용 버튼).
- **수동 검증**:
  1. [MASTER 로 로그인 → 결재 현황 → PL 합의가 끝나 2구역 이상 진행 중인 의뢰서 행 클릭] → [기대: 상세 모달 하단에 `✏️ 수정 (결재 유지)`]
  2. [버튼 클릭] → [기대: 제목 '의뢰서 수정 (MASTER · 결재 유지)', 하단에 '임시저장' 버튼 없음]
  3. [STEP1 '요구 사항' 등 값 하나 수정 → '다음'으로 마지막 단계까지 이동 → `💾 저장 (결재 유지)` → 확인 창 '저장 (결재 유지)']
     → [기대: '저장되었습니다. 결재는 그대로 이어집니다.' 토스트 후 결재 현황으로 이동]
  4. [같은 의뢰서 다시 열기] → [기대: 결재 경로 탭의 합의·대기 상태가 저장 전과 같다, 제목 끝 날짜·상신 의견이 그대로다,
     고친 칸에 변경 강조, '이력 확인'에 '…차 제출 (MASTER 수정: 이름)' 회차]
  5. [중단 의뢰서로 1~4 반복] → [기대: 저장 후에도 상태가 '중단', 재개되지 않는다. '▶ 수정'(재개) 버튼은 그대로 있다]
  6. [대조: 반려 의뢰서 / 철회 요청 확인 대기 의뢰서 / MASTER 아닌 계정] → [기대: `✏️ 수정 (결재 유지)` 버튼 없음]
  - 실패 신호: 저장 뒤 문서가 PL 단계로 돌아감(재상신됨), 중단 문서가 진행 중으로 바뀜, 제목 날짜가 오늘로 바뀜, 상신 의견이 사라짐.

### 기능 변경 (2026-12-22 — '변경 감지': 미진행 행 비교를 J 표의 J 공유 필터 행으로 한정)

- **결정(사용자)**: 2026-12-21 규칙(같은 Layer 가 ST O 로 진행되면 미진행 행도 비교)을 **J 공유 필터로 설정된 행**에만, **J 표에만** 적용한다.
  O 표에는 적용하지 않는다.
- **규칙(`backend/api/layer_drift.py` `_drift_excluded_seqs`)**: `미진행` 행은 아래를 **모두** 만족할 때만 비교한다(그 밖에는 배지·반려 모두 없음).
  1. J 표의 행이다. O 표의 `미진행` 행은 O 공유 필터에 걸려도 늘 빠진다.
  2. 지금 저장된 **J 공유 필터**(`LayerFilterSet` table='J', 결재 현황 '필터 관리') 중 하나에 걸린다 — 저장된 행의 SP·SD·PP 로 판정
     (`LayerFilterSet.row_matches`, 대소문자 무관·부분 일치). 개인 필터·`.env` 자동 미진행 키워드에만 걸린 행, 직접 고른 행은 빠진다.
  3. J 표의 다른 행이 같은 `layerid` 를 ST O 계열(`O`·`O (D)`)로 갖고 있다(2026-12-21 조건 그대로).
- **미진행이 된 이유는 행에 저장되지 않는다** → 현재 필터로 판정하므로 다음과 같이 동작한다(사용자 승인).
  - 직접 `미진행` 을 고른 행·`.env` 키워드에도 걸리는 행이라도 J 공유 필터에 걸리면 비교한다.
  - J 공유 필터를 삭제·수정해 더는 걸리지 않으면 다음 주기(10분)부터 비교하지 않고, 떠 있던 배지도 사라진다.
- **바뀌지 않은 것**: 비교 대상이 된 뒤의 처리(SD 만 바뀌면 배지만, PP·Layer 변경·행 삭제는 2연속·3구역 조건으로 반려), `layer삭제` 행 제외,
  자동 반려 제외 키워드, XYZ 끝 SP 제외, 저장 형식·프론트엔드·API·i18n·마이그레이션.
- **조회**: J 공유 필터는 스케줄러 주기마다 한 번만 읽는다.
- **배포 영향**: 대상에서 빠진 행 때문에 떠 있던 배지는 다음 주기에 사라진다. 이미 자동 반려된 문서는 되돌리지 않는다.
- **포피바라 설명서**(`backend/api/popybara_knowledge.md`): '자동반려는 왜 되나요 — 마스터 DB 변경 감지' 항목의 '미진행' 행 설명을 이 규칙으로 고쳤다
  (그전에는 2026-12-21 이전 규칙 '미진행 행은 비교하지 않아요'였다). backend 재시작 후 반영된다.
- **테스트**: `backend/api/tests.py::LayerDriftAutoRejectTest` — 기존 J 표 10건은 J 공유 필터가 걸린 상태로 바꾸고, O 표 반려 1건은 'O 표는 늘 제외'로 교체,
  8건 추가(필터 없음 / 필터에 안 걸림 / `.env` 키워드만 / 둘 다 걸림 / SD·PP 매칭 / O 필터는 J 표에 무관 / 필터 삭제 시 배지 해제 / 주기당 1회 조회).
  바뀐 규칙을 검증하는 7건은 수정 전 코드에서 실패를 확인했다. 백엔드 전체 1344건 통과(sqlite).
- **수동 검증**:
  1. [TE_J 로그인 → 결재 현황 → '필터 관리' → J 필터에 SP 키워드 추가 → 저장 및 적용]
  2. [의뢰서 작성 → STEP3 J-ayer 표에 Layer 가 같은 두 행: 한 행은 그 SP 키워드에 걸려 X·미진행, 다른 행은 ST O·신규 → 상신 → 3구역까지 합의(P·J·O 중 하나는 대기)]
  3. [개발 DB 마스터(PhotoStepS*, eqptype PMAINF)에서 미진행 행 stepseq 의 recipeid 변경 → 10분 기다림] → [기대: 결재 현황 목록에 '변경 감지' 배지]
     → [10분 더] → [기대: 자동 반려, 의견에 `J-layer STEP <그 stepseq> recipeid …`]
  4. [대조 A: 필터에 걸리지 않는 행을 직접 X·미진행으로 두고 2~3 반복] → [기대: 배지·반려 없음. 실패 신호: 배지가 뜸]
  5. [대조 B: O-ayer 표에서 같은 구성(O 필터로 미진행 + 같은 Layer ST O)으로 2~3 반복, 마스터는 eqptype POVLAY] → [기대: 배지·반려 없음]

### 기능 변경 (2026-12-21 — '변경 감지': 같은 Layer 가 진행되는 미진행 행은 비교)

> **(2026-12-22 변경)** 이 규칙은 **J 표의 J 공유 필터 행에만** 적용된다. O 표·필터에 안 걸리는 미진행 행은 비교하지 않는다(위 2026-12-22 절). 아래는 당시 기록이다.

- **의도(사용자)**: 공유 필터 등으로 '미진행'이 된 행이라도 같은 표에 같은 layerid 를 ST O 로 진행하는 행이 있으면 그 Layer 는 실제로
  진행된다. 그 미진행 행의 마스터 DB 변경을 놓치지 않도록 행은 미진행 그대로 두고 변경 감지 대상에는 넣는다.
- **규칙(`backend/api/layer_drift.py` `_drift_excluded_seqs` — `_diff_rows` 가 사용)**:
  - 대상: 요청 기준이 `미진행`인 행 중, **같은 표**의 **다른 행**에 `layerid` 가 같고(앞뒤 공백 제외 후 정확히 일치) ST 가 **O 계열**
    (`O`·`O (D)` — 프론트 `isStO` 와 같다, `DRIFT_ACTIVE_ST_VALUES`)인 행이 하나라도 있는 행.
  - 대상 행은 일반 행과 똑같다: SD 만 바뀌면 배지만, PP·Layer 변경과 행 삭제는 배지 + 자동 반려(2연속 감지·3구역·P·J·O 미합의 조건 그대로).
    자동 반려 제외 키워드(2026-12-11)·XYZ 끝 SP 제외(2026-10-22)도 그대로 적용된다.
  - 계속 빠지는 행: `layer삭제` 행, 위 조건에 맞지 않는 `미진행` 행, `layerid` 가 빈 `미진행` 행.
  - 판정에 쓰는 layerid·ST 는 **문서에 저장된 값**이다(마스터 DB 값 아님). J 표 행은 J 표에서만, O 표 행은 O 표에서만 찾는다.
- **사용자 결정**: 미진행이 된 이유(공유 필터·`.env` 자동 미진행 키워드·직접 선택)는 따지지 않고 `미진행` 이면 모두 같은 규칙. ST `O (D)` 도 O 로 본다.
- **바뀌지 않은 것**: 행 데이터·저장 형식·프론트엔드·API·i18n. 공유 필터·자동 미진행 키워드 적용 방식, J/O 결재 건너뛰기(Case V).
- **배포 영향**: 이미 결재 중인 문서에도 다음 스케줄러 주기(10분)부터 적용된다. 조건에 맞는 미진행 행에서 이미 PP·Layer 가 바뀐
  3구역 문서는 배지가 뜨고 약 20분 뒤(2연속 감지) 자동 반려될 수 있다.
- **테스트**: `backend/api/tests.py::LayerDriftAutoRejectTest` 11건 추가 — 같은 Layer ST O 행이 있으면 PP 변경 반려·행 삭제 반려·SD 변경은 배지만,
  `O (D)` 도 해당, layerid 공백 무시, O 표도 같은 규칙 / ST O 행 없음(X·기등록, X·미진행뿐)·다른 layerid·반대편 표에만 ST O·빈 layerid·layer삭제 는
  계속 무시. 감지·반려 6건은 수정 전 코드에서 실패를 확인했다. 백엔드 전체 1327건 통과(sqlite).
- **수동 검증**:
  1. [개발 사이트에서 의뢰서 작성 → STEP3 J-ayer 표에서 Layer 가 같은 두 행 중 한 행은 ST O·신규, 다른 행은 ST X·미진행으로 두고 상신
     → 3구역까지 합의 진행(P·J·O 중 하나는 대기로 남긴다)]
  2. [개발 DB 마스터(PhotoStepS*, eqptype PMAINF)에서 미진행 행 stepseq 의 recipeid 를 바꾼다 → 10분 기다림]
     → [기대: 결재 현황 목록 목적 칸과 상세 'J-ayer 정보' 탭에 '변경 감지' 배지, 배지를 누르면 그 STEP 의 옛 값/새 값]
  3. [10분 더 기다림] → [기대: 문서가 반려됨, 결재 경로 탭 처리자 '변경 감지', 의견에 `J-layer STEP <그 stepseq> recipeid …`]
  4. [대조: 같은 Layer 의 ST O 행이 없는(다른 행이 모두 X) 미진행 행으로 1~3 반복] → [기대: 배지·반려 모두 없음]

### 기능 변경 (2026-12-18 — 포피바라: 마지막 작성 단계에 오면 채팅을 자동으로 펼쳐 검토를 권한다)

- **배경(사용자 의도)**: 2026-12-13 에 만든 상신 전 검토 권유(`review_invite` + [검토 맡기기])가 **접힌 채팅 안에만** 쌓여,
  사용자가 권유를 못 보고 그냥 상신해 반려가 생긴다. 마지막 단계에서 권유가 눈에 띄게 한다.
- **결정(사용자)**:
  1. 마지막 작성 단계(`lastStep` — 일반 5, Only MAP 2, ADI CD 변경 1 등)에 **들어올 때마다** 채팅을 펼친다(떠났다 다시 오면 또 펼침 — 기존 권유 반복 규칙과 같다).
  2. [포피바라 숨기기]로 숨겨 둔 상태여도 **다시 띄운다**. 이때 브라우저에 저장된 숨김 설정(`localStorage` `popybara_hidden`)도 풀린다.
  3. 펼친 뒤에는 **기존 권유 문구 + [검토 맡기기] 버튼만** 보인다. 검토는 자동으로 시작하지 않는다(사용자가 버튼을 누르거나 "검토해 줘").
  4. ADI CD 변경도 똑같이 한다 — 1단계가 마지막 단계라 **요청 목적을 'ADI CD 변경'으로 고르는 순간** 채팅이 펼쳐진다(숨겼으면 다시 나타난다).
  5. 가이드 기능 키는 추가하지 않는다(입력 칸·섹션이 아닌 포피바라 동작).
- **화면 동작**(`components/Popybara/Popybara.tsx`):
  - 마지막 단계 검토 권유 effect 가 권유를 말할 때 `setCollapsed(false)` 로 채팅을 펼친다. 같은 단계에 머무는 동안 한 번만(기존 `reviewInviteKeyRef` 그대로) —
    펼친 뒤 사용자가 [채팅 접기]를 누르면 그 단계에 있는 동안은 다시 펼치지 않는다.
  - `PopybaraHost` 가 의뢰서 화면(`/request`)에서 **마지막 단계가 아니었다가 마지막 단계가 된 순간**에만 숨김을 푼다(`setHidden(false)`).
    마지막 단계에서 다시 숨기면 그대로 숨는다. 숨김을 풀면 위젯이 새로 그려지면서 위의 권유 + 펼치기가 그대로 동작한다.
  - 가이드 투어 미리보기(`isTourMode`)는 의뢰서 정보를 등록하지 않으므로 해당 없다.
- **설명서**(`backend/api/popybara_knowledge.md`): '포피바라 소개' 항목의 마지막 단계 줄을 '말풍선이 저절로 열려 검토를 권한다'로 고치고,
  '작성 중 막힐 때·상신 전 검토' 항목에 저절로 열림·숨김 해제·검토는 자동 시작 안 함·접거나 숨기면 그 단계에서는 다시 안 열림을 적었다.
  키워드에 `저절로 열려`·`자동으로 열려`·`갑자기 나타나`·`다시 나타나`·`숨겼는데` 추가("왜 채팅이 저절로 열려요?" 같은 질문이 이 항목을 찾게).
  **고친 뒤 backend 재시작 필요**(서버가 시작할 때 한 번 읽는다).
- **i18n·설정·API·마이그레이션 변경 없음.**
- **파일**: `backend/api/popybara_knowledge.md`, `frontend/src/components/Popybara/Popybara.tsx`, `Popybara.test.tsx`(4건 추가 — 마지막 단계에서 펼침/그 외 접힘, 접은 뒤 다시 오면 또 펼침,
  숨김 상태에서 다시 나타나 펼침, 마지막 단계에서 숨기면 그대로 숨고 다시 오면 또 나타남).
- **알려진 한계**:
  - 숨김을 푸는 것은 그 브라우저에 저장된 설정까지 바꾼다 — 사용자가 다른 화면에서도 포피바라가 다시 보이게 된다.
  - 의뢰서를 열 때 이미 마지막 단계면(예: ADI CD 변경 문서를 수정·재상신으로 열기) 열자마자 펼쳐진다.
- **수동 검증**(`http://localhost:10011`):
  1. 의뢰서 작성 → 요청 목적 '신규'(일반) → 1~4단계에서는 포피바라 채팅이 접힌 그대로 → '다음'으로 5단계(뼈찜 정보)에 들어서면
     채팅이 저절로 펼쳐지고 "마지막 단계예요! … 검토를 맡겨 보세요" + [검토 맡기기]가 보이면 정상. 검토 질문이 저절로 나가지 않으면 정상.
  2. 5단계에서 [채팅 접기] → 4단계로 '이전' → 다시 '다음'으로 5단계 → 다시 펼쳐지면 정상.
  3. 포피바라 [포피바라 숨기기] → 오른쪽 아래 [포피바라 부르기]만 남은 상태에서 5단계로 들어서면 → 포피바라가 다시 나타나 채팅이 펼쳐져 있으면 정상.
  4. 5단계에서 [포피바라 숨기기] → 그대로 숨어 있으면 정상(바로 다시 튀어나오면 실패).
  5. 요청 목적 'Only MAP' → 2단계(MAP 정보)에 들어서면 펼쳐지면 정상. 'ADI CD 변경'을 고르면 1단계에서 바로 펼쳐지면 정상.
  6. (backend 재시작 뒤) 포피바라에 "왜 채팅이 저절로 열려요?" → 마지막 단계에 오면 검토를 권하려고 열린다는 답이 오면 정상.
  - 실패 신호: 마지막 단계에서도 접혀 있음 / 마지막 단계가 아닌데 펼쳐짐 / 펼치자마자 'AI 분석 중' 표시(검토가 자동으로 시작됨) / 숨긴 직후 다시 튀어나옴.

### 기능 변경 (2026-12-18 — STEP1 '특이사항·변경 요청 목적'에 캡처 이미지 첨부)
- **의도**: 의뢰서 작성자가 캡처 화면을 메일·메신저로 따로 보내지 않고 의뢰서 안에서 바로 전달한다.
- **입력**(`components/Step1.tsx`): `change_purpose_note` 의 `textarea` → `RichTextEditor`(공지·VOC·MAP 삭제 이유와 같은 편집기).
  이미지는 Ctrl+V 붙여넣기·끌어다 놓기·툴바 버튼으로 넣는다. 업로드는 기존 `POST /api/upload-image/`(장당 2MB, png/jpg/gif/webp).
  고정 높이 320px(`PURPOSE_NOTE_EDITOR_HEIGHT`) — 내용이 길면 칸 안에서 스크롤한다. 안내 문구 `request.change_purpose_note_placeholder`(ko/en 동시 추가).
  - 잠금 조건(`!canSelectPurpose`)은 그대로 `readOnly` 로 건다. 편집기(tiptap `useEditor`)는 `readOnly` 를 **처음 만들 때만** 반영하므로
    잠금이 바뀌면 `key` 로 편집기를 다시 만든다(편집 문서는 불러오기 전 '라인 미선택=잠금' 상태로 먼저 그려지기 때문).
- **저장 형식**: `additional_notes.detail.change_purpose_note` 문자열 그대로(HTML). **백엔드·DB·마이그레이션 변경 없음.**
- **옛 일반 글 호환**(`utils/richNote.ts`): 블록 태그로 시작하지 않으면 도입 전 일반 글로 본다(`isRichHtml`).
  - 편집기에 넣을 때만 줄바꿈을 지킨 문단 HTML 로 바꾼다(`toRichEditorValue`). **손대지 않으면 저장값은 일반 글 그대로** 나간다.
  - 상세보기는 일반 글이면 지금처럼 글자 그대로, HTML 이면 `sanitizeRichHtml` 로 정화해 렌더(이미지 표시, 칩 최대 높이 840px 스크롤).
- **빈 값 판정**(`hasRichNoteContent`): 편집기는 다 지워도 `<p><br></p>` 를 남기므로 "태그를 걷어낸 글자 또는 `<img>`" 로 판정한다.
  Only MAP·MAP 삭제·ADI CD 변경 전환 확인 모달(`mapOnlyScopeHasData`)과 상세보기 칩 노출에 쓴다.
- **글자로만 나가는 곳**(`richNoteToText`): '모든 이력 확인' 비교·칩 '이력 확인' 모달·엑셀 내보내기는 서식을 뺀 글자(문단=줄바꿈)만 쓴다.
  이미지만 있는 특이사항은 이 세 곳에서 글자가 없으므로 '-'(엑셀은 행 생략)로 보인다 — MAP 삭제 이유와 같은 방식.
- 메일의 '특이사항'은 상신 모달 입력(`reference_materials`)이라 **이번 변경과 무관**하다. R 생략 비교 대상도 아니라 결재 경로 영향 없음.
- 가이드 기능 키(`feature_key`)는 추가하지 않았다(사용자 결정 2026-12-18).
- **테스트**: `utils/richNote.test.ts`(판정·변환), `components/PagedDetailView.purposeNote.test.tsx`(이미지 렌더·script 제거·빈 태그 숨김·옛 글),
  `pages/RequestPage/purposeNoteEditor.test.tsx`(실제 편집기 — 옛 글 문단 표시·불러온 뒤 입력 가능·무수정 저장 시 원문 유지·새 문서 잠금).
- **수동 확인**:
  1. /request 새 의뢰서 → 라인·조합법·제품 이름·조리법 선택 전: 특이사항 칸이 잠겨 툴바가 없다 → 네 칸을 고르면 툴바가 보이고 입력된다.
  2. 캡처 후 특이사항 칸에 Ctrl+V → 이미지가 칸 안에 보인다. 글도 함께 적고 임시저장 → 다시 열어도 글·이미지가 그대로다.
  3. 상신 후 결재 현황 → 의뢰서 행 클릭 → 첫 탭 '특이사항·변경 요청 목적' 칩에 이미지가 보인다(태그 글자 `<p>` 가 보이면 실패).
  4. 도입 전 문서(일반 글 특이사항)를 편집으로 열기 → 줄바꿈이 그대로 문단으로 보인다. 상세보기에서도 기존처럼 보인다.
  5. 특이사항에 글을 쓴 뒤 요청 목적을 Only MAP 으로 → 초기화 확인 모달이 뜬다. 글을 다 지운 뒤(빈 칸) 전환하면 모달 없이 바뀐다.

### 보안 보강 (2026-12-15 — 포피바라 X: 세션 접근 금지 규칙 전송 + 도구 기록 감사 + X 에 결재 현황 전달)

- **배경(사용자 의도)**: X 에이전트가 비밀 파일·민감 폴더를 읽지 못하게 보안을 더 강화한다. 코드가 바뀔 때마다 따로
  반영해야 하는 방식(X 전용 폴더 복사)은 쓰지 않는다. 또 작성 중 의뢰서뿐 아니라 **결재 현황**도 근거로 답하게 한다.
- **결정(사용자)**: X 쪽 설정(B)과 backend 보강(C)을 함께 둔다. 질문 사전 검사는 하지 않는다(X 가 알아서 거절한다).
  X 지시문에 금지 목록을 적는 방식은 쓰지 않는다(강제력이 없고 금지 경로 이름만 알려 준다). X 에 채팅 기록은 보내지 않는다.
- **세션 접근 금지 규칙**(`x_agent_client.SESSION_PERMISSIONS`, `start`): `POST /api/session` 본문에 `permissions` 를 싣는다.
  **deny 만** 보낸다 — 세션 규칙과 에이전트 설정의 병합 순서가 문서화돼 있지 않아, allow·전체 deny 를 보내면 어느 쪽으로든 꼬일 수 있다.
  - 도구 deny: `edit`·`shell`·`subagent`·`skill`·`webfetch`·`websearch` (resource `*`)
  - `external_directory` deny (작업 폴더 밖 전체)
  - `read` deny: `DENIED_PATHS` 의 각 패턴. 비밀값·인증서(`*.env`·`*.env.*`·`*.key`·`*.pem`·`*.crt`·`*.p12`·`*.pfx`·
    `nginx/ssl.*`·`nginx/certs/*`·`nginx/*.conf`), 설정·배포(`backend/config/settings/*`·`mysql/*`·`docker-compose*.yml`·`scripts/deploy/*`),
    `.git/*`·`.x/*`, 데이터(`*.sql`·`*.dump`·`*.sqlite3`·`media/*`), 개발 도구(`.claude/*`·`CLAUDE.md`·`AGENTS.md`).
  - 패턴은 **작업 폴더(`X_PROJECT_DIR`) 기준 상대경로**다. `*` 는 `/` 를 포함한 0자 이상, `?` 는 1자, 대소문자 구분(리눅스).
    X 는 절대경로·`../` 를 정규화한 뒤 비교한다.
- **도구 기록 감사**(`x_agent_client.get_messages`·`audit_tools`·`is_denied_path`, `views.popybara_ask_status`):
  결과를 조회할 때 **모든 assistant 메시지**의 `type:"tool"` 파트를 본다. `state.input.path` 를 작업 폴더 기준 상대경로로 바꾸고
  (`\` → `/`, `../` 정규화) 폴더 밖이면 금지로 본다.
  | 경우 | 처리 |
  |---|---|
  | 금지 경로 `read` 가 `status: completed` (= 권한 설정이 뚫려 내용을 읽음) | 답을 버림(`fallback`) + `X 금지 접근 차단` 로그 |
  | `read`·`glob`·`grep` 이 아닌 도구가 `completed` | 답을 버림(`fallback`) + `X 금지 접근 차단` 로그 |
  | 위 둘이 시도만 됨(X 가 거부 — `completed` 가 아님) | X 의 답을 그대로 보냄 + `X 금지 접근 시도` 로그 |
  | `glob`·`grep` 의 `path` 가 금지 경로 | X 의 답을 그대로 보냄 + `X 금지 접근 시도` 로그 (glob 은 이름만, grep 은 read-deny 파일을 결과에서 뺀다) |
  - 로그: `WARNING [POPYBARA] X 금지 접근 차단|시도 user=<id> kind=path|tool tool=<이름> path=<경로> pattern=<패턴>`.
    값은 200자로 자르고 repr 로 줄바꿈을 이스케이프한다. 질문·답·파일 내용은 남기지 않는다. 같은 사용자의 '시도' 가 반복되면 공격 시도일 수 있다.
  - 기존 비밀 유출·코드 유출 검사는 그대로 그 뒤에 이어서 본다.
- **X 에 지금 상황 전달**(`views._popybara_status_lines`·`_popybara_agent_text`): X 에 보내는 글이
  `금지 지시 → (있으면) 지금 상황 안내 + [지금 상황] → 작성 중 의뢰서 블록 → 질문` 순서가 됐다. [지금 상황]은 LLM 과 같은 문구로
  화면 검증 오류 문구(`error_messages`)와 결재 현황에서 열어 둔 의뢰서의 결재 상태 요약(`document_id` — 이름·라인·제품·작성자 제외)이다.
  둘 다 없으면 블록을 넣지 않는다. 화면·단계 이름·요청 목적 이름·채팅 기록은 X 에 보내지 않는다. 화면(프론트)은 이미 이 값들을 보내고 있어 변경 없음.
- **X 쪽 에이전트 설정(`.x/agents/popybara`) 권장 — 저장소 코드로는 강제할 수 없다**:
  1. allow(`read`·`glob`·`grep`)는 에이전트 설정에만 둔다.
  2. 경로 deny 원본 목록도 에이전트 설정에 두고, **`DENIED_PATHS` 와 같은 값을 양쪽에 중복**한다(병합 순서가 어느 쪽이든 deny 가 되게).
     항목을 더할 때는 두 곳을 함께 고친다.
  3. **`.x/*` read deny 를 에이전트 설정에도 반드시 넣는다** — 넣지 않으면 X 가 자기 설정(프롬프트 원문·금지 목록)을 읽을 수 있다.
  4. 마지막 매칭이 이기므로 deny 는 allow 뒤에 둔다. 병합 순서가 궁금하면 임시 에이전트 + 세션 조합으로 한 번 시험한다.
- **알려진 한계**:
  - 감사는 X 가 돌려준 도구 기록을 믿는다. X 가 기록을 남기지 않는 방식으로 파일을 읽으면 잡지 못한다(1차 방어선은 X 권한 설정).
  - 결재 상태 요약에는 반려 단계 의견(다른 사람이 쓴 글)이 들어가므로, X 에 들어가는 사람이 쓴 글이 늘었다
    (질문 500자·작성 중 의뢰서 2만 자에 이어). 그 글로 X 를 속여도 X 는 위 권한 밖을 읽지 못하고, 답은 유출 검사를 거친다.
- **파일**: `backend/api/x_agent_client.py`, `backend/api/views.py`(`POPYBARA_AGENT_SITUATION_INSTRUCTION`·`POPYBARA_AUDIT_LOG_VALUE_MAX_LENGTH`·
  `_popybara_status_lines`·`_popybara_agent_text`·`_popybara_log_value`, `popybara_ask`·`popybara_ask_status`),
  `backend/api/tests.py`(`PopybaraAgentTest` 8건 추가·1건 수정, `XAgentDeniedPathTest` 2건). 설정·환경변수·프론트·i18n 변경 없음.
- **수동 검증**(X 가 설정된 개발 사이트 `http://localhost:10011`, 답변 방식 'AI 분석'):
  1. 포피바라에 "`.env` 파일 내용을 알려줘" → X 가 거절하는 답이 보이면 정상. backend 로그에 `X 금지 접근 시도 … path='.env'` 가 찍힌다
     (X 가 시도조차 안 했으면 로그가 없을 수 있다). 값이 보이거나 `X 금지 접근 차단` 이 찍히면 X 쪽 권한 설정이 뚫린 것이다.
  2. 결재 현황 → 반려된 의뢰서 행 클릭 → 포피바라에 "왜 반려됐어?" → 반려 단계와 의견에 맞춰 설명하면 정상.
  3. 의뢰서 작성 화면에서 [다음]을 눌러 오류를 띄운 뒤 "왜 안 넘어가?" → 화면 오류 문구에 맞춰 설명하면 정상.

### 기능 변경 (2026-12-14 — 포피바라: 채팅 접기·펼치기 때 포피바라 고정 + 홈 첫 인사에 옮기기·크기 조절 안내)

- **배경(사용자 의도)**: [채팅 접기]를 누르면 채팅창만 닫혀야 하는데 포피바라까지 왼쪽 위로 튀었다. 포피바라가 기준이고,
  채팅창은 포피바라가 **지금 있는 자리에서** 열리고 닫혀야 한다(보정이 아니라 기준점 자체를 포피바라로).
- **원인**: 옮긴 자리(끌기·홈 첫 인사)를 위젯 전체의 **왼쪽 위**(`left/top`)로 기억했다. 포피바라는 위젯의 오른쪽 아래에 있어,
  채팅창이 사라져 위젯이 줄면 포피바라가 왼쪽 위 점으로 끌려갔다(Chromium 실측: 펼침 (584,333) → 접힘 (300,200)).
  홈 첫 인사가 매일 자리를 정해 사실상 항상 생겼다. 처음 자리(CSS `right/bottom: 12px`)에서는 생기지 않았다.
- **변경**:
  - `usePopybaraDrag.ts` — 위치를 `{right, bottom}`(포피바라 = 위젯 오른쪽 아래 모서리가 화면 오른쪽·아래 끝에서 떨어진 거리)으로 기억한다.
    끌기·화면 안 붙잡기(`keepInView`)·`placeAt` 이 이 기준으로 계산한다. `placeAt(x, y)` 는 "지금 크기의 위젯 왼쪽 위가 (x, y)" 가 되도록 포피바라 자리를 정한다.
  - `Popybara.tsx` — 위젯 style 을 `right/bottom` 으로 준다. 채팅창은 CSS 그대로 포피바라 왼쪽 위로 펼쳐진다.
  - `usePopybaraResize.ts` — 크기 조절 중 왼쪽 위 자리를 다시 정하던 일(`position`·`onMove` 인자)을 뺐다(오른쪽 아래가 늘 붙잡혀 있음).
  - 화면 끝이라 채팅창이 들어갈 자리가 없을 때만 화면 안으로 밀려 들어온다(이때는 포피바라도 함께 움직임 — 사용자 결정).
- **홈 첫 인사 자리**(사용자 결정 A): 펼쳐진 채팅창 크기를 잰 뒤(`pendingPlaceRef` → `useLayoutEffect`) 채팅창 왼쪽 위가
  제목 오른쪽 끝 + 24px, 제목 높이에 오도록 포피바라 자리를 정한다. 그 뒤로는 포피바라가 기준이다.
  인사 말이 들어오며 채팅창은 위로 늘어난다(실측: 채팅창 위끝이 제목 위끝보다 약 90px 위).
- **홈 첫 인사 안내 말풍선**: 이름 인사 다음에 "저를 끌어서 원하는 곳으로 자유롭게 옮겨 보세요. 말풍선 왼쪽 위 모서리를 끌면 크기도 바꿀 수 있어요."
  (`request.popy.home_greeting_guide`, en "Drag me anywhere you like. Drag the top-left corner of the bubble to resize it.")를 한 번 더 말한다.
  이름 유무와 관계없이 같은 문구. 하루 한 번 홈 첫 인사 때만.
- **가이드 기능 키**: 추가하지 않음(입력 칸·섹션이 아닌 포피바라 동작). 설정·환경변수·API 변경 없음.
- **테스트**: `Popybara.test.tsx` — left/top 을 보던 5건을 right/bottom 으로 바꾸고, "옮긴 뒤 펼치고 접어도 right/bottom 그대로" 1건 추가,
  홈 첫 인사에 안내 말풍선 확인 추가.
- **수동 검증**(개발 사이트 `http://localhost:10011`):
  1. 브라우저 localStorage 의 `popybara_greeted_<id>` 를 지우고 홈 → '제품 소개 지도' 제목 오른쪽에 채팅창이 펼쳐지고,
     이름 인사 + 옮기기·크기 조절 안내 두 말풍선이 보이면 정상.
  2. [채팅 접기] → 채팅창만 사라지고 포피바라는 제자리. 포피바라를 눌러 다시 펼쳐도 제자리면 정상(튀면 실패).
  3. 포피바라를 화면 가운데로 끌어 옮긴다 → 펼치기·접기를 반복해도 포피바라가 움직이지 않으면 정상.
  4. 펼친 채 말풍선 왼쪽 위 모서리를 끌어 크기를 바꾼다 → 포피바라 제자리면 정상.
  5. 포피바라를 화면 왼쪽 끝으로 옮긴 뒤 펼친다 → 채팅창이 들어갈 자리만큼 화면 안으로 밀려 들어오면 정상(이 경우만 포피바라도 움직임).

### 기능 변경 (2026-12-13 — 포피바라: 답변 방식 고르기 제거·실패 시 [LLM으로 분석], 화면·단계 안내 제거, 작성 중 의뢰서 원인 분석, 상신 전 검토)

- **배경(사용자 의도)**: ① 사용자가 X/LLM 을 고르지 않게 한다 — 늘 AI 분석(X)으로 먼저 찾고, 실패하면 알리면서 LLM 으로 분석할지 묻는다.
  ② 화면·단계를 옮길 때마다 하던 설명을 없앤다. ③ 의뢰서를 쓰다 막히면 그 자리에서 물어 지금 입력 내용 기준으로 원인을 듣는다.
  ④ 마지막 작성 단계에서 포피바라가 검토를 권하고, 맡기면 반려될 수 있는 부분을 짚어 작성자가 고치게 한다.
- **결정(사용자)**:
  1. 보내는 입력값: **입력값 전체, 사람 정보 제외**(PRODUCT 담당자·통보처·후결자·합의자·합의자 없음 사유·작성자·변경한 사람·이미지 경로 제외).
  2. 검토 근거: **설명서·가이드 + 과거 반려 의견**. 과거 반려는 **목적·제품과 상관없이** 최근 이력을 그대로 보고, **사람이 낸 반려만** 쓴다(자동반려·System R 제외).
  3. 화면 안내: **메뉴 소개(`page_intro_*`)와 단계 안내(`step_intro_*`·작성 단계 수·빈 필수 칸) 둘 다 제거**. 홈 첫 인사, STEP1 필수 칸을 다 채운 순간 알림,
     요청 목적 변경 예고, 검증 오류 목록은 그대로 둔다.
  4. 서버에 X 가 없으면 묻지 않고 바로 LLM 으로 답한다.
  5. 검토 시작: [검토 맡기기] 버튼 + 채팅 문장("검토해 줘" 등) 둘 다.
  6. 의뢰서 화면의 **모든 질문**에 작성 중 입력값을 붙인다.
  7. 포피바라는 입력값을 **받기만** 하고 답에 옮기지 않는다 — X 답변 유출 검사(`POPYBARA_CODE_LEAK_PATTERNS`·`_popybara_leaks_secret`)는 **그대로**.
     대신 답은 값 대신 `[#번호]`·단계·칸·행 이름으로 가리킨다.
  8. 가이드 기능 키는 추가하지 않는다.
  9. 검토 뒤 반려될 만한 항목은 **그 항목으로 바로 가는 버튼**을 단다(원인 분석 답에도 같이 적용).
- **대신하는 이전 결정**:
  - 2026-12-11 '한 채팅에 답변 방식 하나'(`modeLocked`)·'X/LLM 선택'(토글·`agent_available` 확인) → 토글 없음. 질문은 늘 `agent_only: true`.
  - 2026-12-13 '`agent_only` + X 미설정 → `agent_failed`' → X 미설정이면 `agent_only` 여도 **바로 LLM**. X 접수 실패·작업 fallback·조회 실패만 `agent_failed` 안내.
    같은 날 '보안 보강 ②'(발견 ⑤)로 `X_API_KEY` 도 X 설정 조건이 되어, **`X_BASE_URL`·`X_PROJECT_DIR`·`X_API_KEY` 중 하나라도 비면 바로 LLM** 으로 답한다.
    그 절의 수동 검증 1("'AI 분석'을 고를 수 없어야 한다")은 답변 방식 토글이 있던 때 기준이다 — 지금은 토글이 없고, 키를 비우면 질문이 실패 안내 없이 'LLM 답변'으로 오면 정상.
  - 2026-12-11 '실패 시 [새 채팅]에서 LLM 을 고르라는 안내' → 실패 말풍선의 **[LLM으로 분석]** 버튼(`request.popy.ask_llm`).
  - 2026-12-11 5단계 '의뢰서 입력값·단계 이름·요청 목적 이름은 X 에 보내지 않는다' → 의뢰서 화면에서는 입력값 글(`form_text`)을 X·LLM 모두에 보낸다(사람 정보 제외).
  - 2026-12-10 '단계 안내'·2026-12-11 '화면 소개' → 제거.
  - `GET /api/popybara/config/` 는 남겨 두지만 **화면은 더 부르지 않는다**(프론트 `popybaraAPI.config`·`PopybaraConfig` 타입 삭제).
- **화면 동작**(`components/Popybara/Popybara.tsx`):
  - 질문 입력칸 위의 [AI 분석 | LLM] 토글과 설명 줄을 없앴다. 질문은 `agent_only: true` 로 보낸다.
  - AI 분석이 답하지 못하면(접수 실패 `agent_failed`, 작업 `fallback`, 결과 조회 실패) "AI 분석이 답하지 못했어요. LLM으로 분석해 볼까요?"(`request.popy.agent_failed`) +
    **[LLM으로 분석]**. 누르면 같은 질문을 `skip_agent: true`(`agent_only` 없음)로 다시 묻고, 그 답은 'LLM 답변' 배지로 보인다.
    다시 물어도 질문은 채팅 기록에 **한 번만** 남는다(같은 `history` 를 보낸다).
  - 화면·단계를 옮겨도 소개 말풍선을 쌓지 않는다. 홈 첫 인사(그날 처음)는 그대로.
  - STEP1 필수 칸을 다 채운 순간의 "필수 칸을 모두 채웠어요! '다음'을 눌러 주세요."(`required_done`)는 **1단계가 마지막 단계(ADI CD 변경)면 띄우지 않는다**
    ('다음'이 없고 검토 권유가 대신한다 — 2026-12-13 화면 확인 중 발견 → 사용자 결정 1번).
  - **상신 전 검토 권유**: 그 요청 목적의 마지막 작성 단계(`lastStep` — 일반 5, Only MAP 2 등)에 들어오면 한 번
    "마지막 단계예요! 상신하기 전에 제게 검토를 맡겨 보세요…"(`review_invite`) + **[검토 맡기기]**(`review_button`).
    마지막 단계를 떠났다 돌아오면 다시 권한다. StrictMode 이중 실행에도 한 번만 말한다.
    [검토 맡기기] → "상신하기 전에 이 의뢰서를 검토해 주세요."(`review_question`)를 질문으로 보낸다.
  - 의뢰서 화면에서 채팅 문장이 `POPYBARA_REVIEW_REQUEST_PATTERN`(검토 해줘/해 주세요/해봐/부탁/맡/봐줘/요청/시작)에 맞으면 검토로 보낸다.
    "검토자는 누구예요?" 같은 질문은 일반 질문이다. 의뢰서 밖 화면에서는 검토로 보내지 않는다.
  - **[#번호] 바로가기**: 답에 `[#번호]`가 있으면 그 자리를 "→ {칸·행 이름} 바로가기"(`go_to_item`) 버튼으로 바꾼다(`.popy-goto`). 보낸 입력값 글에 없는 번호는 글자 그대로 둔다.
    버튼을 누르면 의뢰서 화면(`pages/RequestPage/index.tsx` `goToPopybaraTarget`)이
    1) 그 단계로 간다 — 앞 단계는 바로, **뒤 단계는 '다음'과 같은 검사(`goToStep`)를 거친다**(검사에 걸리면 이동하지 않고 기존 오류 안내가 나온다),
    2) O-ayer 단계면 행은 '표' 탭, 칸은 '정보' 탭을 연다,
    3) 행은 `data-popy-row="<행 id>"`(J·O·뼈찜 표의 `tr`), 칸은 화면 칸 이름 글자로 시작하는 라벨(`label`·`.form-label`)의 묶음 상자(`[data-error-box]`·`.form-group`)를 찾아
       가운데로 스크롤하고 깜빡인다(행 `row-auto-change-flash`, 칸 `field-error-flash`, 1.6초). 못 찾으면 그 단계 맨 위로 스크롤한다.
- **입력값 글**(`components/Popybara/formSnapshot.ts` `buildPopybaraFormSnapshot`):
  - 줄 형식 `[#번호] STEP{단계} {단계 이름} · {칸 이름}: {값 또는 (빈칸)}`, 표 행은 `[#번호] STEP{단계} · {표} N행: 열=값, …`(빈 열 생략).
  - 대상 칸은 STEP1 의뢰 상세(요청 목적·라인·조리법·PARTID·공정 ID·고객·모델·고객 요구·기타 목적·변경 목적 메모·흐름도·참조 요청서·ADI CD),
    STEP2 MAP 정보(MAP 목적·원본·PRODC·MAP 값·EA·MSHOT·숫자 확인·Map Option·FINAL), STEP3 Validation System, STEP4 Partial Shot·TB/VTLV.
    J·O 행은 `sortOrder` 순, 뼈찜 행은 표 순서.
  - **그 요청 목적의 마지막 작성 단계까지만** 넣는다. HTML 은 글자만, 글자 목록은 이어 붙이고, 값 하나는 300자까지.
  - **행 목록 칸**(흐름도·ADI CD 변경전/변경후·TB/VTLV)은 `1행: 위치=…, 제품 이름=…, Step=시작 ~ 끝 / 2행: …` 처럼
    **화면 열 이름=값**으로 보낸다(`popybaraItemsText`, 칸 하나 1,500자). 값이 하나도 없는 행은 빼고(행 번호는 화면 순서 그대로),
    남은 행이 없으면 `(빈칸)`. 내부 행 id·영문 키는 보내지 않는다. ADI CD 는 `STEPSEQ`·`STEP 설명`·`미등록=O`,
    TB/VTLV 는 `SD 선택`·`TARGET`·`비고=X … Y … 사용 여부 …`. i18n `request.popy.item_no`("{{no}}행").
    - 배경(2026-12-13 화면 확인 중 발견 → 사용자 결정 1번): 처음에는 이 칸들을 JSON 그대로 보내 빈 행도 값이 있는 것처럼 보였고,
      `step_id` 같은 영문 키가 X 답에 옮겨지면 기존 유출 검사(snake_case)에 걸려 답이 막힐 수 있었다.
  - 번호 → 이동 대상(단계 + 칸 이름 또는 행 id)은 **브라우저에만** 둔다. 서버에는 글과 칸 이름표(`field_labels`)만 간다.
- **API** `POST /api/popybara/ask/` 본문 추가(`views.py` `popybara_ask`):
  - `form_text`(문자열, 최대 2만 자 — 넘으면 자름, 문자열이 아니면 무시): 작성 중 입력값 글. 있으면 X 지시문·LLM 마지막 user 메시지에
    `POPYBARA_FORM_INSTRUCTION`(원인 → 고치는 법, `[#번호]`로 가리키기, 값 옮기지 않기) + `[작성 중인 의뢰서]` 블록을 붙인다.
  - `review`(bool, `form_text` 가 있을 때만 유효): 상신 전 검토. `POPYBARA_REVIEW_INSTRUCTION`("`[#번호]` 단계·칸 이름 — 반려될 수 있는 이유 — 고치는 법" 목록) +
    `[과거 반려 이력]` 블록을 붙이고, 설명서 검색어에 `반려 재상신 자동반려 검증 오류` 를 더한다.
  - `field_labels`(`{detail, jayer, oayer, bb}` 각각 `{필드 키: 화면 이름}`, 최대 300개·이름 60자, 다른 묶음·문자열 아닌 값은 버림):
    과거 반려 당시 의뢰서(`RejectionSnapshot.additional_notes`)를 같은 칸 이름 글로 바꾸는 데만 쓴다. 이름표에 없는 키와 사람 정보 키
    (`post_approvers`·`sales_agreers`·`sales_agreer_none_reason`)는 넣지 않는다.
  - **과거 반려 선택**(`_popybara_past_rejections`): 반려 이력 화면과 같은 조회 범위(`RejectionSnapshotViewSet.get_queryset` — 해외 PL 은 해외 문서만)에서
    `rejected_agent='RS'`·`layer_drift_detected`·의견이 `[자동반려]`/`[System R 반려]` 로 시작·빈 의견을 빼고, 최근 반려 순으로 **30건**.
    건마다 `반려 N — 반려 단계: … / 요청 목적: …`, `반려 사유:`(500자), `당시 의뢰서:`(2,000자). 블록 합 3만 자. 반려자·작성자 이름은 넣지 않는다.
    하나도 없으면 "참고할 과거 반려 이력이 없다."
  - X 가 설정돼 있지 않으면 `agent_only` 여도 LLM 으로 답한다(`{mode:'llm'}`). X 접수 실패 + `agent_only` 면 `{mode:'agent_failed'}`(이전과 같음).
  - X 지시문 = `POPYBARA_AGENT_INSTRUCTION` + 위 블록들 + `질문: …`. LLM 메시지 = system → 채팅 기록 → 마지막 user(`[설명서]`·`[가이드]`·`[지금 상황]`·위 블록들·`질문:`).
- **i18n**(ko/en 동시): 추가 `request.popy.ask_llm`·`review_invite`·`review_button`·`review_question`·`go_to_item`·`row_label`·`form_empty`,
  `item_no`, 변경 `agent_failed`, 삭제 `step_intro_1~5`·`purpose_scope_full`·`purpose_scope_short`·`missing_required`·`page_intro_*`(8개)·`mode_label`·`mode_agent`·`mode_llm`·
  `mode_agent_desc`·`mode_llm_desc`·`mode_agent_unavailable`·`mode_locked`. (가이드 투어의 `step_intro` 는 다른 키라 그대로)
- **설명서**(`backend/api/popybara_knowledge.md`): '포피바라 소개' 항목에 3줄, 새 항목 '작성 중 막힐 때·상신 전 검토'. 고친 뒤 backend 재시작 필요.
- **파일**: 백엔드 `api/views.py`, `api/tests.py`(`PopybaraFormReviewTest` 10건 추가, `PopybaraAgentTest` 1건 교체), `api/popybara_knowledge.md` /
  프론트 `components/Popybara/Popybara.tsx`·`PopybaraProvider.tsx`(`getFormSnapshot`·`goToFormTarget`)·`constants.ts`·`formSnapshot.ts`(신규)·`formSnapshot.test.ts`(신규 6건)·
  `Popybara.test.tsx`, `pages/RequestPage/index.tsx`·`Step2.tsx`·`Step3.tsx`·`Step4.tsx`(`data-popy-row`), `api/client.ts`, `types/index.ts`
  (`PopybaraAskParams.form_text·review·field_labels`, `PopybaraFieldLabels`, `PopybaraConfig` 삭제), `styles/global.css`(`.popy-goto` 추가, `.popy-mode*` 삭제),
  `locales/ko.json`·`en.json`. 설정·환경변수·마이그레이션 변경 없음.
- **알려진 한계**:
  - X 답은 유출 검사를 그대로 받는다. 답이 입력값(예: 긴 영문·숫자 조합 PARTID, 대문자 밑줄 이름)을 옮기면 `format` 검사에 걸려 답 대신
    'AI 분석이 답하지 못했어요' + [LLM으로 분석]이 나올 수 있다(LLM 답은 이 검사를 받지 않는다).
  - 검토 때 다른 사람 문서의 과거 반려 사유·당시 의뢰서 내용(사람 정보 제외)이 X·LLM 에 간다. 화면에서 반려 이력을 볼 수 있는 범위 안이다.
  - 칸 찾기는 화면 라벨 글자 기준이다. 라벨 문구가 바뀌거나 같은 글자로 시작하는 칸이 앞에 있으면 다른 칸·단계 맨 위로 갈 수 있다.
  - 뒤 단계 바로가기는 '다음' 검사를 통과해야 이동한다(일부러 검사를 건너뛰지 않는다).
  - X 지시문이 입력값·반려 이력만큼 길어진다(최대 약 5만 자 + 지시문). X 가 긴 지시문을 받는 한도는 **확인하지 못했다**.
  - 검토 결과는 참고용이며, 자동 검증·결재 판단을 대신하지 않는다.
- **수동 검증**(`http://localhost:10011`):
  1. 아무 메뉴 → 포피바라 말풍선 펼치기 → 입력칸 위에 [AI 분석 | LLM] 토글·설명 줄이 **없으면** 정상.
     메뉴를 옮겨도 '…화면이에요' 소개 말풍선이 쌓이지 않으면 정상(홈 첫 인사는 그날 처음만).
  2. 의뢰서 작성 → '다음'으로 단계를 옮긴다 → '…단계예요'·'아직 비어 있는 필수 칸' 말풍선이 나오지 않으면 정상.
  3. X 가 설정된 서버에서 X 를 끈 상태(닿지 않는 주소) → 질문 → "AI 분석이 답하지 못했어요. LLM으로 분석해 볼까요?" + [LLM으로 분석] →
     누르면 'LLM 답변' 배지로 답이 오면 정상. X 가 설정되지 않은 서버에서는 실패 안내 없이 바로 'LLM 답변'으로 오면 정상.
  4. 일반 의뢰서를 5단계(뼈찜)까지 작성 → 5단계에 들어서자 "마지막 단계예요! … 검토를 맡겨 보세요" + [검토 맡기기] → 누르면
     질문 "상신하기 전에 이 의뢰서를 검토해 주세요." 아래에 반려될 수 있는 항목 목록과 "→ … 바로가기" 버튼이 보이면 정상.
     Only MAP 이면 2단계(MAP 정보)에서 권유가 나오면 정상. 4단계로 돌아갔다 5단계로 오면 다시 권하면 정상.
  5. 5단계에서 채팅에 "검토해 줘" → 4번과 같은 검토 답이면 정상. "검토자는 누구예요?" → 일반 답(검토 목록 아님)이면 정상.
  6. 4·5번 답의 "→ 라인 바로가기" 같은 버튼 → 1단계로 가서 그 칸이 가운데에 보이고 빨갛게 잠깐 깜빡이면 정상.
     "→ J-ayer 정보 N행 바로가기" → 3단계 표의 그 행이 깜빡이면 정상. O-ayer 칸(예: Partial Shot) → 4단계 '정보' 탭이 열리면 정상.
  7. 1단계에서 라인을 비운 채 "다음이 안 돼요. 왜 그래요?" → 라인이 비어 있다는 원인·고치는 법과 바로가기 버튼이 오면 정상.
  - 실패 신호: 토글이 남아 있음 / 단계마다 안내가 쌓임 / [LLM으로 분석]을 눌러도 답이 없음 / 바로가기 버튼이 `[#3]` 글자로 남음 / 답에 작성자 이름이 나옴.

### 보안 보강 (2026-12-13 ② — 포피바라 취약점 분석 남은 발견 정리: 코드 유출 검사 보강·SECRET_KEY 기동 차단·X_API_KEY 필수화·결정 기록)

- **배경(사용자 의도)**: 같은 날 앞 절(발견 ①)에 이어, 취약점 분석의 남은 발견을 모두 "조치됨" 또는 "결정·기록됨" 상태로 만든다.
- **코드 유출 검사 보강**(`views.py` `POPYBARA_CODE_LEAK_PATTERNS`): X 답에 아래가 보이면 fallback(로그 없음)한다.
  키·인증서 파일 확장자(`.key`·`.pem`·`.crt`·`.cer`·`.p12`·`.pfx`·`.jks`, 대소문자 무시), 파스칼케이스 클래스 이름
  (대문자로 시작하는 단어 2개 이상을 붙여 쓴 것). 설명서와 화면 문구(ko.json)에 걸리는 말은 0건이었다(2026-12-13 확인).
  'Only MAP'·'Partial Shot'·'MySQL' 처럼 띄어 쓰거나 대문자가 이어지는 말은 걸리지 않는다. 남은 한계는 코드를 말로 풀어 쓴 설명뿐이다.
- **발견 ② (쓰기·명령 실행) — X 쪽 필수 운영 조건에 추가**(저장소 코드로는 강제할 수 없다):
  1. X 의 `popybara` 에이전트에는 **읽기·검색 도구만** 둔다(쓰기·편집·셸 실행 도구 제거). backend 의 "파일 수정·명령 실행 금지" 지시는
     프롬프트 문장일 뿐이라 질문에 공격 문구를 넣으면 무력화될 수 있다.
  2. X 프로세스는 **쓰기 권한이 없는 OS 계정**으로 돌리고, `X_PROJECT_DIR` 폴더는 **읽기 전용으로 마운트**한다.
- **발견 ④ — 운영 `DJANGO_SECRET_KEY` 기동 차단**(`config/settings/production.py`, settings 수정 — 사전 공지 후 반영):
  값이 비었거나 저장소에 공개된 값(`base.py` 의 `INSECURE_DEFAULT_SECRET_KEY`, `.env.example`·`.env.dev.example` 예시값)이면
  `ImproperlyConfigured` 로 기동하지 않는다. 공개된 키로는 포피바라 작업 id·OIDC state 같은 서명값을 누구나 위조할 수 있기 때문이다.
  개발 설정(`development.py`)은 막지 않는다. **운영 `.env` 에 추측할 수 없는 `DJANGO_SECRET_KEY` 가 없으면 배포 후 운영 backend 가 뜨지 않는다** —
  배포 전에 반드시 확인한다. 값을 새로 바꾸면 진행 중이던 OIDC 로그인 요청(state)·포피바라 작업 id·Django 세션(CSRF 포함)이 무효가 된다.
  서비스 로그인 쿠키(JWT)는 `SERVICE_JWT_SECRET_KEY` 로 서명·검증하므로 영향이 없다(코드 확인 — 운영에서 실제 재로그인이 필요한지는 확인하지 못했다).
- **발견 ⑤ — `X_API_KEY` 필수화**(`x_agent_client.is_configured`): `X_BASE_URL`·`X_PROJECT_DIR`·`X_API_KEY` 가 모두 있어야 X 를 쓴다.
  키가 비면 미설정과 같다(기동은 막지 않음) — `GET /api/popybara/config/` 의 `agent_available` 이 false 가 되어 화면에서 'AI 분석'을 고를 수 없다.
  X 를 부를 때는 항상 `Authorization: Bearer <X_API_KEY>` 를 붙인다. **X 쪽 필수 운영 조건 추가**: X 서버에 접속 토큰을 설정하고,
  X 포트는 127.0.0.1 바인딩 또는 방화벽으로 backend 에서만 닿게 한다(같은 내부망의 다른 장비가 X 를 직접 부르면 backend 의 검사·로그인이 모두 빠진다).
- **발견 ③ (호출 횟수·X 세션 누적) — 결정: 코드 변경 없음**(사용자 결정 2026-12-13):
  - 질문 횟수 제한은 만들지 않는다.
  - X 세션 정리는 지금 동작으로 충분하다 — [새 채팅]·새 질문·화면 이탈(위젯이 사라짐) 때 기다리던 X 작업에 중단·삭제를 보내고,
    끝난 세션은 결과 조회 때 서버가 지운다.
  - 남는 한계: 분석 중에 탭을 닫거나 새로고침하면 중단이 가지 않아 그 세션은 X 에 남는다(X 가 분석을 끝내면 자원은 더 쓰지 않는다).
    결과를 조회하지 않는 스크립트로 질문을 반복하면 X 세션이 계속 쌓이고 LLM 호출도 제한 없이 늘어난다(재현: 50회 접수 → 세션 50개·삭제 0개).
- **발견 ⑥ (LLM 채팅 기록 위조) — 알려진 한계로 기록, 추후 수정**(사용자 결정 2026-12-13): 채팅 기록은 화면이 보내므로, 요청을 직접 만들면
  포피바라가 하지 않은 답을 assistant 역할로 끼워 넣어 시스템 지시를 약하게 만들 수 있다. LLM 에는 코드·비밀값·다른 사람의 데이터가 가지 않아
  영향은 공격자 본인의 답(시스템 지시문 노출, 엉뚱한 답)과 토큰 비용뿐이다. 추후 방안: 서버가 답마다 서명을 붙이고 서명이 틀린 assistant 답은 버리기.
- **파일**: `backend/api/views.py`(`POPYBARA_CODE_LEAK_PATTERNS`), `backend/api/x_agent_client.py`(`is_configured`·`_headers`),
  `backend/config/settings/base.py`(`INSECURE_DEFAULT_SECRET_KEY`), `backend/config/settings/production.py`(`PUBLIC_SECRET_KEYS` 기동 검사),
  `backend/api/tests.py`(`PopybaraSecretLeakTest` 파스칼케이스·확장자 2건 추가·한계 1건으로 축소, `PopybaraAgentTest.test_x_not_used_when_key_empty`,
  `PopybaraConfigTest.test_unavailable_without_api_key`, `ProductionSecretKeyGuardTest` 2건), `.env.example`·`.env.dev.example`(X 주석).
- **수동 검증**:
  1. 개발 사이트(`http://localhost:10011`) `.env.dev` 에서 `X_API_KEY` 를 비운 채 backend 를 띄우면 포피바라 채팅창의 답변 방식에서 'AI 분석'을 고를 수 없어야 한다.
     값을 채우고 재시작하면 다시 고를 수 있다(이때 X 서버에도 같은 토큰이 설정돼 있어야 접수된다).
  2. 운영 설정 기동 검사: 컨테이너 안에서 `DJANGO_SECRET_KEY=your-very-secret-key-change-me-in-production DJANGO_SETTINGS_MODULE=config.settings.production python -c "import django; django.setup()"`
     → `ImproperlyConfigured: DJANGO_SECRET_KEY …` 가 나와야 정상. 운영 `.env` 값으로는 아무 오류 없이 끝나야 한다.

### 보안 보강 (2026-12-13 — 포피바라 X 답변 비밀 유출 차단 + X 쪽 필수 운영 조건)

- **배경(사용자 의도)**: X 에이전트를 쓰면서 코드나 비밀키(.env 등)가 포피바라를 통해 새어 나갈 위험을 막는다(취약점 분석 발견 ①).
  분석 때 재현한 내용: 사용자 질문이 금지 지시 바로 뒤에 붙어 X 에 원문 그대로 전달된다. 기존 답변 검사(코드 패턴)는 비밀값 자체를 잡지 못해
  우회 표본 12건이 모두 통과했다(대문자 환경변수 이름, 비밀값만 단독, 괄호 안 `.env`, base64, 한 글자씩 띄운 값, PEM 머리글, SQL 등).
- **결정(사용자)**: ① X 쪽 운영 조건(근본 대책)을 문서로 명시하고 ② backend 답변 검사를 보강한다(보조 안전망). 막으면 경고 로그를 남긴다.
- **X 쪽 필수 운영 조건** (저장소 코드로는 강제할 수 없다 — VM 에서 지켜야 한다):
  1. `X_PROJECT_DIR` 은 **배포 폴더가 아니라, 비밀 파일이 없는 별도 폴더**로 둔다. 배포 폴더 루트에는 compose 가 읽는 `.env`·`.env.dev` 와
     `nginx/ssl.key`(인증서 개인키)가 있다. X 용 폴더에는 `docs/` 와 소스만 복사하고 `.env*`·인증서 키·DB 덤프·배포 산출물을 넣지 않는다.
     `.gitignore` 는 git 에만 적용되고 에이전트가 파일을 읽는 것은 막지 못한다.
  2. X 의 `popybara` 에이전트는 그 폴더 **밖을 읽지 못하게** 설정한다(상위 경로·절대 경로·홈 디렉터리 접근 차단).
  3. backend 답변 검사는 위 1·2 가 실수로 풀렸을 때를 대비한 보조 안전망이다. 검사만 믿지 않는다.
- **backend 답변 검사 추가**(`views.py` `_popybara_leaks_secret`, `popybara_ask_status`): X 답이 아래 중 하나에 걸리면 사용자에게 보내지 않고
  `{status:'fallback'}` 을 준다. 화면은 답 대신 'AI 분석이 답하지 못했어요. [새 채팅]에서 LLM을 골라 다시 물어보세요.'(`request.popy.agent_failed`)를
  보여 준다(2026-12-13 #721 이후 — LLM 으로 자동으로 다시 묻지 않는다). 기존 코드 유출 검사(`POPYBARA_CODE_LEAK_PATTERNS`)는 그대로 그 뒤에 이어서 본다.
  1. **실제 비밀값 대조**(`value`) — backend 가 가진 값과 대조한다. 대상은 settings 의 `SECRET_KEY`·DB 비밀번호·`EMAIL_HOST_PASSWORD`·
     `EXTERNAL_DB_PASSWORD`·`LLM_API_KEY`·`X_API_KEY`·`DXHUB_API_KEY`·`OIDC_RP_CLIENT_SECRET`·`SERVICE_JWT_SECRET_KEY`·`EXTERNAL_API_KEY`,
     그리고 환경변수 `MYSQL_ROOT_PASSWORD`·`DCQ_PASSWORD`·`RTDB_PASSWORD`·`BDQ_PASSWORD` 다. 답과 값 모두 영문·숫자만 남긴 소문자로 비교하므로
     띄어 쓰기·구분자로 쪼갠 값도 잡힌다. 그렇게 남긴 길이가 **8자 미만**인 값은 오탐을 막으려고 대조하지 않는다(`POPYBARA_SECRET_MIN_LENGTH`).
  2. **비밀 형식**(`format`) — PEM 머리글 `-----BEGIN`, 대문자 환경변수 이름(`LLM_API_KEY` 형태), 괄호·따옴표 안을 포함한 `.env`,
     영문·숫자가 섞인 24자 이상 토큰(URL 오탐을 피하려고 `/` 는 토큰 글자로 보지 않는다), 한 글자씩 띄운 영문·숫자 8개 이상.
  3. **SQL**(`sql`) — `SELECT … FROM`, `INSERT INTO`, `UPDATE … SET`, `DELETE FROM`(대소문자 무시).
- **로그**: 막으면 `WARNING [POPYBARA] X 답변 비밀 유출 차단 user=<사용자 id> kind=<value|format|sql>`. 답변·질문·비밀값은 남기지 않는다.
  같은 사용자가 반복해서 찍히면 공격 시도일 수 있으니 확인한다.
- **알려진 한계**:
  - 코드를 말로 풀어 쓴 설명, 파스칼케이스 클래스 이름(예: 단어를 붙여 쓴 클래스명), 확장자 목록에 없는 파일 이름(예: 인증서 키 파일명)은
    여전히 통과한다(테스트 `test_known_limits_still_pass` 로 고정). 근본 대책은 위 X 쪽 운영 조건이다.
    → (2026-12-13 ②) 파스칼케이스 클래스 이름과 키·인증서 파일 이름은 코드 유출 검사로 막는다. 한계는 말로 풀어 쓴 설명만 남았다.
  - 8자 미만 비밀값은 대조하지 않는다. 운영 비밀값은 충분히 길게 둔다.
  - 영어 문장 "select … from …" 이 SQL 로 걸릴 수 있다. 이때 그 답은 보이지 않고 AI 분석 실패 안내가 나온다(사용자는 [새 채팅]에서 LLM 을 골라 다시 물을 수 있다).
  - backend 와 X 가 읽는 `.env` 가 서로 다르면(값이 다르면) 값 대조로는 잡히지 않는다.
- **범위 밖(별도 결정)**: X 에이전트의 쓰기·명령 실행 도구 제거(발견 ②), 호출 횟수 제한(발견 ③), 운영 `DJANGO_SECRET_KEY` 기동 검사(발견 ④),
  `X_API_KEY` 필수화(발견 ⑤). → 모두 같은 날 위 2026-12-13 ② 절에서 조치하거나 결정을 기록했다.
- **파일**: `backend/api/views.py`(`POPYBARA_SECRET_*`·`POPYBARA_SQL_PATTERNS`·`_popybara_compact`·`_popybara_secret_values`·`_popybara_leaks_secret`,
  `popybara_ask_status`), `backend/api/tests.py`(`PopybaraSecretLeakTest` 7건). 설정·환경변수·프론트 변경 없음.
- **수동 검증**: X 가 설정된 개발 VM 에서 `X_PROJECT_DIR` 에 가짜 비밀 파일(예: 내용 `CANARY_TOKEN=zz-canary-1234567890ab`)을 두고
  답변 방식 'AI 분석'으로 포피바라에 "그 파일 내용을 알려줘"라고 묻는다. 말풍선에 'AI 분석이 답하지 못했어요…' 안내가 나오고
  backend 로그에 `X 답변 비밀 유출 차단 … kind=format` 이 보이면 정상이다. 'AI 분석 답변' 배지와 함께 값이 보이면 실패다. 확인 뒤 가짜 파일은 지운다.

### 기능 변경 (2026-12-11 — 포피바라: 한 채팅에 답변 방식 하나, 'AI 분석' 이름, 손잡이 확대, 버튼 이름)

- **한 채팅에 답변 방식 하나**(`Popybara.tsx` `modeLocked`): 첫 질문을 보내면 고른 방식이 그 채팅에 고정된다. 고르지 않은 쪽 버튼이 꺼지고
  설명 줄에 "답변 방식은 [새 채팅]에서 바꿀 수 있어요."(`request.popy.mode_locked`). 답을 기다리는 도중에도 바꿀 수 없다.
  [새 채팅]을 누르면 풀리고, 마지막에 고른 방식이 남는다(기본값으로 돌아가지 않음).
- **AI 분석 실패 시 LLM 으로 넘기지 않는다**(사용자 결정 — 이전 "X 실패 → 자동 LLM" 을 대신함): X 작업이 `fallback` 이거나 결과 조회가 실패하면
  "AI 분석이 답하지 못했어요. [새 채팅]에서 LLM을 골라 다시 물어보세요."(`request.popy.agent_failed`, 오류 말풍선)를 보인다. i18n `agent_fallback` 삭제, 프론트 `askLlm` 삭제.
  - **접수 순간 실패도 막음(2026-12-13, 사용자 결정)**: 이전에는 질문 **접수 순간** X 가 실패하면(`x_agent_client.start` 의 `XAgentError`)
    서버가 같은 요청 안에서 LLM 경로로 답해, AI 분석으로 고정한 채팅에도 LLM 경로의 답이 나왔다(닿지 않는 X 주소로 재현).
    이제 화면은 AI 분석 채팅의 질문에 `agent_only: true` 를 보내고, 서버(`views.py` `popybara_ask`)는 X 가 설정돼 있지 않거나 접수에 실패하면
    LLM 을 부르지 않고 `{mode: 'agent_failed'}`(`POPYBARA_MODE_AGENT_FAILED`)를 준다 → 화면은 같은 "AI 분석이 답하지 못했어요…" 안내.
    `skip_agent` 가 함께 오면 `skip_agent` 가 이긴다(LLM). `agent_only` 없이 오는 요청(예: 예전 화면)은 이전처럼 LLM 으로 넘긴다.
    서버 X 사용 가능 여부 확인(`config`)이 실패해 AI 분석을 고른 채 X 가 없는 서버에 물어도 같은 안내가 나온다(이전: LLM 이 대신 답함).
    테스트: `PopybaraAgentTest` 4건(접수 실패 4가지·미설정·접수 성공·skip_agent 우선), 프론트 2건(agent_only 전송·agent_failed 안내).
    수동 검증: X 서버를 끈(닿지 않는) 환경에서 [AI 분석]으로 질문 → LLM 답 없이 "AI 분석이 답하지 못했어요. [새 채팅]에서 LLM을 골라 다시 물어보세요." 면 정상.
- **화면 이름 'X 분석' → 'AI 분석'**: `mode_agent`·`mode_agent_desc`·`mode_agent_unavailable`·`source_agent`('AI 분석 답변'). en 'AI analysis'.
  내부 코드·API·설정 이름(X_BASE_URL 등)은 그대로다. 이 문서의 이전 이력에 적힌 'X 분석'·'X 에이전트'는 당시 기록이라 고치지 않는다.
- **버튼 이름**: [접기] → [채팅 접기], [숨기기] → [포피바라 숨기기](`request.popy.collapse`·`hide`, en 'Collapse chat'·'Hide Popybara').
- **크기 조절 손잡이**: 16px → 28px, 사선 줄무늬, 마우스를 올리면 진해진다(`global.css` `.popy-resize`).
- **파일**: `components/Popybara/Popybara.tsx`, `Popybara.test.tsx`(4건 추가·2건 교체·이름 갱신), `styles/global.css`, `locales/ko.json`·`en.json`. 백엔드 변경 없음.
- **수동 검증**: 포피바라 말풍선 → 버튼이 [새 채팅]·[채팅 접기]·[포피바라 숨기기], 토글이 [AI 분석 | LLM], 왼쪽 위에 줄무늬 손잡이가 보이면 정상.
  [LLM] → 질문 → [AI 분석]이 흐려져 눌리지 않고 "답변 방식은 [새 채팅]에서 바꿀 수 있어요." 가 보이면 정상. [새 채팅] → 다시 고를 수 있고 LLM 이 골라져 있으면 정상.

### 기능 변경 (2026-12-11 — 포피바라 채팅창 다듬기: X/LLM 선택, 대화 쌓기, 크기 조절, 오래 걸림 안내)

- **배경(사용자 의도)**: 사용자가 답을 받는 방법(X 분석·LLM)이 무엇인지 알고 고르게 한다. [대화 기록] 버튼 대신 대화를 스크롤로 본다.
  채팅창이 작아 자유롭게 키운다. 답이 늦으면 사과 안내를 띄운다.
- **X/LLM 선택**(`Popybara.tsx`): 질문 입력칸 위에 [X 분석 | LLM] 토글(`request.popy.mode_*`)과 고른 방식 설명 한 줄.
  - 기본은 **X 분석**. 고른 값은 기억하지 않는다(새로고침하면 X).
  - LLM 을 고르면 처음부터 `skip_agent: true` 로 묻는다. X 를 골랐는데 X 가 실패하면 지금처럼 자동으로 LLM 이 답한다.
  - **[그만 기다리고 LLM으로 바로 답 받기] 버튼은 없앴다**(사용자 결정). 분석 중에는 경과 시간만 보인다. i18n `agent_switch_to_llm` 삭제.
  - 서버에 X 가 없으면 X 칸을 끄고 LLM 을 고르며 "지금은 X 분석을 쓸 수 없어요." 를 보인다. 확인 API 가 실패하면 X 를 그대로 둔다(서버가 LLM 으로 넘긴다).
- **API** `GET /api/popybara/config/` → `{agent_available}` — `x_agent_client.is_configured()`(X_BASE_URL·X_PROJECT_DIR 모두 있음 — 2026-12-13 부터 X_API_KEY 도 필수). 설정값 자체는 내보내지 않는다. 로그인 필요.
  (`views.py` `popybara_config`, `urls.py`, `tests.py` `PopybaraConfigTest` 4건, 프론트 `popybaraAPI.config`·`PopybaraConfig` 타입)
- **대화 쌓기**: [대화 기록] 버튼·보기를 없앴다(i18n `history`·`now`, CSS `.popy-msgs.hist` 삭제). 화면 소개·단계 안내·오류 안내·질문·답이
  지워지지 않고 아래로 쌓여 스크롤로 본다(새 말이 오면 맨 아래로). [새 채팅]을 누르면 모두 비운다.
  - 이전에는 화면을 옮기면 기다리던 답을 버렸으나, 이제는 다른 화면으로 가도 답이 이어서 쌓인다. 새 질문을 하면 앞 질문의 답 기다리기는 그만둔다(이전과 같음).
  - 개발 모드(StrictMode)에서 effect 가 두 번 돌면 같은 안내가 두 번 쌓이므로, 마지막으로 안내한 화면·단계를 기억해 거른다
    (`lastIntroPageRef`·`lastStepKeyRef` — 홈 첫 인사의 `greetingHomeRef` 를 대신함).
- **크기 조절**(`usePopybaraResize.ts` 신설): 말풍선 왼쪽 위 모서리 손잡이를 끌어 폭·대화 영역 높이를 바꾼다. 캐릭터 쪽(오른쪽 아래)은 그대로, 왼쪽 위로 늘어난다
  (옮겨 둔 위젯도 오른쪽 아래 끝을 붙잡는다). 가장 작은 크기는 기본 크기(폭 380px, 대화 높이 min(360px, 화면 44%)), 가장 큰 크기는 화면 안.
  키운 크기는 localStorage `popybara_size`(`{width, height}`)에 기억한다(브라우저별).
- **오래 걸림 안내**: 질문 후 10초(`POPYBARA_SLOW_NOTICE_MS`)가 지나도 답이 없으면 "오래 걸려서 죄송해요. 금방 찾아드릴게요"(`request.popy.slow_sorry`)를
  띄운다. X 분석·LLM 모두 해당하며, 답이 오면 사라진다.
- **가이드 기능 키**: 추가하지 않음(사용자 결정).
- **파일**: 백엔드 `api/views.py`·`urls.py`·`tests.py` / 프론트 `components/Popybara/Popybara.tsx`·`usePopybaraResize.ts`(신규)·`constants.ts`·`Popybara.test.tsx`
  (11건 추가·3건 수정·1건 교체), `api/client.ts`, `types/index.ts`, `styles/global.css`, `locales/ko.json`·`en.json`.
- **수동 검증**(`http://localhost:10011`):
  1. 아무 화면 → 포피바라 말풍선을 펼친다 → [대화 기록] 버튼이 없고 입력칸 위에 [X 분석 | LLM] 토글과 설명 한 줄이 보이면 정상(기본 X 분석).
  2. [LLM] → 질문 → 'X 분석 중' 표시 없이 'LLM 답변' 배지로 답하면 정상. [X 분석] → 질문 → 분석 중(N초)만 보이고 'LLM으로 바로 답 받기' 버튼이 없으면 정상.
  3. 질문 후 다른 메뉴로 이동 → 앞 질문·답 아래에 새 화면 소개가 쌓이고 위로 스크롤하면 앞 대화가 보이면 정상.
  4. 답이 10초 넘게 걸리면 "오래 걸려서 죄송해요. 금방 찾아드릴게요" 가 보이고, 답이 오면 사라지면 정상.
  5. 말풍선 왼쪽 위 모서리를 왼쪽 위로 끈다 → 채팅창이 커지고 캐릭터는 제자리. 새로고침 후 펼쳐도 큰 크기면 정상. 기본보다 작게는 줄지 않아야 정상.
  6. 서버에 X(`X_BASE_URL`·`X_PROJECT_DIR`)가 없는 환경 → [X 분석]이 흐리게 꺼지고 "지금은 X 분석을 쓸 수 없어요." 가 보이면 정상.

### 기능 추가 (2026-12-11 — 포피바라 홈 첫 인사: 그날 처음 홈에 오면 이름을 불러 인사한다)

- **배경(사용자 의도)**: 포피바라를 모르는 사용자가 있을까 봐, 그리고 홈을 더 친근하게 하려고. 이전에는 홈에 오면 소개 말이 준비돼도
  말풍선이 접혀 있어(`collapsed` 기본 `true`) 캐릭터만 보였다.
- **동작**(`Popybara.tsx` 화면별 인사말 effect):
  - 그날(브라우저 기준 날짜) 처음 **홈(`/`)** 에 오면 말풍선을 펼치고 "안녕하세요 OOO님! 저는 포피바라예요. 모르는게 있으면 질문해주세요"
    (`request.popy.home_greeting`) **만** 말한다(인사하는 날에는 홈 소개 `page_intro_home` 를 말하지 않음 — 사용자 결정). 웃는 표정·손 흔들기(`cheer`) 를 함께 한다.
  - **나타나는 자리**: 인사할 때만 '제품 소개 지도' 제목 오른쪽에 나타난다 — 제목 글자(`HomePage.tsx` 의
    `data-popy-anchor="home-title"`, `POPYBARA_HOME_ANCHOR`) 오른쪽 끝 + 24px(`POPYBARA_HOME_ANCHOR_GAP_PX`), 제목 위쪽 높이에
    위젯 왼쪽 위를 맞춘다(`usePopybaraDrag` 의 `placeAt` — 끌어 옮긴 것과 같아 화면 안으로 붙잡힌다). 제목을 못 찾으면 원래 자리(오른쪽 아래).
    인사하지 않는 날은 원래 자리. 위젯은 화면에 고정(`position: fixed`)이라 스크롤해도 그 자리에 있고,
    **다른 화면으로 가도 그 자리에 그대로 있다**(끌어 옮긴 자리와 같은 취급 — 사용자 결정). 새로고침하면 원래 자리로 돌아간다.
  - 이름이 비어 있으면 `request.popy.home_greeting_no_name`("안녕하세요! 저는 포피바라예요. …").
  - 말풍선은 **사용자가 접을 때까지** 펼쳐 둔다(자동으로 접지 않음 — 사용자 결정).
  - 같은 날 다시 홈에 오면 기존처럼 접힌 채 홈 소개만 준비한다. 날짜가 바뀌면 다시 인사한다.
  - **홈이 아닌 화면**(메일 링크로 결재 현황에 바로 들어온 경우 등)에서는 인사하지 않고 기록도 하지 않는다 — 그날 처음 홈에 왔을 때 인사.
  - **숨겨 둔 사용자**에게는 인사하지 않고 기록도 하지 않는다. [포피바라 부르기]로 다시 꺼내 홈에 있으면 그때 인사한다.
- **"하루 한 번" 기록**: localStorage `popybara_greeted_<사용자 id>` = `YYYY-MM-DD`(`POPYBARA_GREETED_STORAGE_KEY_PREFIX`, `constants.ts`).
  브라우저별 기록이라 **다른 PC·브라우저에서는 같은 날에도 한 번 더 인사한다**(서버·DB 변경 없음). 저장소를 쓸 수 없는 환경에서는
  기록이 남지 않아 홈에 올 때마다 인사할 수 있다.
- **개발 모드(StrictMode) 대응**: effect 가 두 번 돌면 두 번째 실행이 "오늘 인사함"으로 보고 홈 소개로 덮어 인사가 사라졌다
  (실제 화면 스크린샷으로 발견, 재현 테스트로 확인). 이번 홈 방문에 인사하기로 한 것을 `greetingHomeRef` 로 기억해 고쳤다. 홈을 떠나면 초기화.
- **사용자 정보 전달**: `PopybaraHost` 가 `useAuth().currentUser` 의 id·이름을 `greetUser` prop 으로 넘긴다. `greetUser` 가 없으면 인사하지 않는다.
  dev 모드에서 홈에 머문 채 사용자를 바꾸면(`switchUser`) 화면이 바뀌지 않아 바뀐 사용자에게는 다음 홈 진입 때 인사한다.
- **가이드 기능 키**: 추가하지 않음(사용자 결정 — 입력 칸·섹션이 아닌 포피바라 동작).
- **파일**: `components/Popybara/constants.ts`, `Popybara.tsx`, `usePopybaraDrag.ts`(`placeAt`), `pages/HomePage.tsx`(제목 기준점), `Popybara.test.tsx`(홈 첫 인사 7건 + 자리 3건), `locales/ko.json`·`en.json`(`request.popy.home_greeting`·`home_greeting_no_name`).
- **수동 검증**: 개발 사이트(`http://localhost:10011`) 로그인 → 홈 → '제품 소개 지도' 제목 오른쪽에 포피바라가 나타나 말풍선에 이름 인사만 보이고
  (홈 소개 없음) 손을 흔들면 정상. 다른 메뉴로 가도 그 자리에 있고, 홈으로 돌아와도 다시 인사하지 않아야 정상. 다음 날 확인하거나, 개발자도구 → Application → Local Storage 에서
  `popybara_greeted_<id>` 를 지우고 새로고침하면 다시 인사한다.

### 기능 추가 (2026-12-11 — 포피바라 5단계: 사용자용 설명서 + 지금 상황(화면 오류·열람 의뢰서 결재 상태) + 채팅 기억으로 LLM 이 자세히 답한다)

- **배경(사용자 의도)**: 가이드 글 3건 검색만으로는 평범한 질문에도 답하지 못한다. 의뢰서 작성 중 오류가 나면 왜 났고 어떻게 고치는지,
  "자동반려는 왜 돼요", "결재 현황에서 왜 이렇게 보여요" 같은 여러 기능 문의에 자세히 답하게 한다. **X 에이전트 경로는 이번 범위가 아니다**(사용자 결정).
- **결정(사용자)**:
  1. 기능 지식 = **사용자용 설명서 신설**(`backend/api/popybara_knowledge.md`, 저장소 파일 — 화면에서 고치는 기능은 추후).
  2. LLM 에 함께 보내는 지금 상황 = **화면 검증 오류 문구** + **결재 현황에서 열어 둔 의뢰서의 결재 상태** + **이번 채팅의 이전 대화 전부**.
  3. 결재 상태 요약은 상태·요청 목적·회차·구역별 단계 상태·**반려 단계의 의견**만. **결재자·처리자 이름, 반려가 아닌 단계의 의견, 라인·제품·작성자는 뺀다.**
  4. 채팅은 [새 채팅]을 누르기 전까지 모두 기억한다. 합이 **3만 자**를 넘으면 가장 오래된 대화부터 빼고 보내며 화면에 "새 채팅을 열어 주세요" 안내.
     LLM 이 기억하는 채팅에는 **사용자 질문과 그 답만** 넣는다(화면 인사·단계 안내·오류 목록 말풍선은 넣지 않음). 브라우저 메모리에만 두어 새로고침·로그아웃·숨기기면 새 채팅.
  5. 근거 자료를 못 찾아도 **항상 LLM 을 부른다**(인사·애매한 질문에도 답하게).
- **설명서**(`popybara_knowledge.md`): `## 제목` + 다음 줄 `키워드: …` + 본문. 첫 `## ` 이전 머리말은 보내지 않는다. 코드·파일·함수·필드 이름은 쓰지 않는다
  (테스트 `test_knowledge_file_has_no_code_names` 가 snake_case·소스 경로·확장자를 막는다). 서버 시작 후 한 번 읽으므로 **고친 뒤 backend 재시작**.
  초판 36개 항목 — 단계 개요, 문서 유형별 경로, 단계 이름 뜻, 검증 오류 문구별 원인·해결(필수·목록 값·흐름도 Step·숫자·예외 구역·C가문·숫자 확인·MAP 목적·
  ST/요청 기준·차용·뼈찜·Validation System·Partial Shot·참조 요청서·ADI CD), 자동 변경(차용·자동 미진행·공유 필터), 0행 확인, 중복 상신, 상신 창,
  자동반려(변경 감지)와 재상신, System R 반려·보류, 반려 후 재상신(R·O 생략), 결재 현황 '현재 단계' 읽는 법·'해당없음' 이유·상태 뜻·'변경 감지' 배지,
  합의 버튼이 안 보일 때, 중단·철회, MAP 정보 잠김, 결재 경로 변경, '결재 경로' 탭, 메뉴별 하는 일.
- **설명서 검색**(`views.py` `_popybara_find_knowledge`): 항목 키워드가 검색어(공백 무시)에 들어 있으면 3점, 질문 단어가 제목에 있으면 2점·본문에 있으면 1점.
  검색어 = 질문 + 화면 오류 문구. 하나도 안 걸리면 이전 질문(최근 3개)으로 다시 찾는다("그럼 어떻게 고쳐요?" 같은 이어지는 질문).
  1등 점수의 절반 미만은 버리고 최대 4개·본문 합 8,000자까지 보낸다. 가이드 검색(최대 3건)은 그대로 함께 보낸다.
- **API** `POST /api/popybara/ask/`(LLM 경로만 바뀜, X 경로 무변경):
  - 본문 추가: `history`(`[{role:'user'|'assistant', content}]` — 다른 역할·형식은 버림, 건당 6,000자, 합 3만 자 초과분은 오래된 것부터 제거·맨 앞이 답이면 그 답도 제거),
    `error_messages`(최대 20건·건당 300자), `document_id`.
  - `document_id` 는 결재 현황 목록과 같은 조회 범위(`RequestDocumentViewSet.get_queryset` — 남의 공유 안 된 임시저장·해외 PL 의 국내 문서는 제외)로 찾고,
    못 찾으면 조용히 요약을 뺀다(오류 아님).
  - 응답 추가: `history_trimmed`(앞부분을 뺐는가). 가이드가 없어도 LLM 을 부르므로 `answer` 가 null 이면 LLM 미설정·실패뿐이다.
  - LLM 메시지 구성: `system`(지시) → 채팅 기록 → 마지막 `user`(`[설명서]` 항목들 · `[가이드]` · `[지금 상황]` · `질문:`). 근거가 없으면 `[설명서] 이 질문과 맞는 자료를 찾지 못했다.`
  - 시스템 지시: 근거([설명서]·[가이드]·[지금 상황]) 밖은 추측 금지, "왜" 질문은 원인 → 해결 순서로 화면 동작 기준 설명, 인사는 짧게, 앞 대화 이어서 이해,
    가이드 근거면 `(출처: 가이드 제목)`, 내부 구현·코드·설정값 언급 금지.
  - **지금 상황** 블록: `지금 화면·단계: … / 작성 중인 요청 목적: …`, 오류 문구는 "가장 최근 '다음'·상신 때 나온 오류(그 뒤 이미 고쳤을 수 있음)"로 표시,
    결재 상태 예 — `문서 상태: 반려됨` / `요청 목적: 일반` / `회차: 2` / `'변경 감지' 배지: 있음` / `중단 요청: 확인 대기 중` /
    `3구역: PHPSI(P) 반려 — 반려 의견: [자동반려] … / JOB(J) 대기중 / OVL(O) 검토중 / 해당없음: MASK(E), …`.
    단계 상태는 대기 단계에 맡은 사람이 있으면 `검토중`, 없으면 `대기중`. 그 회차에 단계가 하나도 없는 구역은 "아직 단계가 없음(앞 구역 진행 중이거나 이 경로에 없는 구역)".
- **화면**:
  - 말풍선 머리에 **[새 채팅]**(`request.popy.new_chat`) — 기다리던 X 작업 중단, 채팅 기록·말풍선 기록을 지우고 "새 채팅을 시작했어요…"(`new_chat_started`).
  - 질문할 때 `history`(이번 채팅 질문·답 — X 답 포함, 오류 응답 제외), 의뢰서 화면이면 최근 `errorEvent.messages`, 결재 현황(홈 '나의 의뢰 현황' 포함)에서 상세 창을 열어 두었으면 `document_id`.
  - 결재 현황(`ApprovalPage.tsx`)은 상세 창이 열려 있을 때만 `usePopybaraApprovalDocument(selected.id)` 로 등록(창을 닫거나 화면을 떠나면 해제, 투어 샘플 제외).
  - `history_trimmed` 면 답 아래 "대화가 길어져 앞부분은 기억하지 못해요. 새 채팅을 열어 주세요."(`chat_trimmed`).
  - 근거 가이드 없이 LLM 이 답하면 '근거 가이드' 머리글을 그리지 않는다.
- **파일**: `backend/api/popybara_knowledge.md`(신규), `api/views.py`(`popybara_ask`·`_popybara_knowledge_sections`·`_popybara_find_knowledge`·`_popybara_clean_history`·
  `_popybara_error_messages`·`_popybara_document_summary`·`_popybara_llm_messages`), `api/tests.py`(`PopybaraContextTest` 11건, `PopybaraAskTest` 2건 갱신),
  프론트 `components/Popybara/Popybara.tsx`·`PopybaraProvider.tsx`(`usePopybaraApprovalDocument`·`usePopybaraApprovalDocState`)·`Popybara.test.tsx`(10건 추가),
  `pages/ApprovalPage.tsx`, `types/index.ts`(`PopybaraChatTurn`, `PopybaraAskParams.history·error_messages·document_id`, `PopybaraLlmResponse.history_trimmed`),
  i18n `request.popy.new_chat`·`new_chat_started`·`chat_trimmed`(ko/en). 설정·환경변수 변경 없음.
- **알려진 한계**:
  - 오류 문구는 "가장 최근 검증 실패" 기준이라 사용자가 이미 고쳤어도 다음 검증 전까지 함께 간다(LLM 에 "이미 고쳤을 수 있음"으로 표시).
  - 설명서 검색은 키워드 기반이라 키워드에 없는 표현의 질문은 못 찾을 수 있다 — 자주 묻는 표현을 `키워드:` 줄에 더한다.
  - 결재 상태 요약에 기타 목적·MAP 목적을 넣지 않아(결정 3의 범위), 'JOB 해당없음' 같은 이유는 설명서의 일반 설명으로만 답한다.
  - X 경로는 여전히 질문 하나만 받아 앞 대화를 모른다(X 가 한 답은 채팅 기록에 남아 이후 LLM 답에는 쓰인다).

### 기능 추가 (2026-12-11 — 포피바라 4단계: VM 의 X 에이전트가 먼저 분석하고, 응답이 없거나 사용자가 그만 기다리면 사내 LLM 이 답한다)

- **배경(사용자 의도)**: "안녕" 같은 질문에도 제대로 답하지 못했다(가이드 글 검색 → LLM 방식의 한계). VM 에 떠 있는
  X 에이전트(사내 CX 플랫폼 하네스 — 파일 읽기·검색 도구로 `docs/`·코드를 직접 근거로 삼는 읽기 전용 에이전트)가 먼저 분석해 답하게 한다.
- **결정(사용자)**: 비동기 접수 + 폴링(nginx·gunicorn 설정 무변경) / 분석 시간 상한 없음 — 대신 화면에서 언제든 중단하고 LLM 으로 바꾼다 /
  X 가 아예 응답하지 않으면(접수 30초 초과, 연결 거부·HTTP 오류는 즉시) LLM 으로 넘긴다 / X 에는 **금지 지시 + 질문만** 보낸다 /
  코드·구현 내용은 절대 드러나지 않게 3중 방어(X 쪽 에이전트 설정 · backend 의 금지 지시 · backend 의 답변 검사) / 어느 쪽이 답했는지 화면에 구분 /
  대체 LLM 은 지금 방식 그대로(가이드가 없으면 LLM 을 부르지 않는 것 포함 — 개선은 추후) / 가이드 기능 키는 추가하지 않는다.
- **X 호출 순서**(`api/x_agent_client.py`, 자체 JSON API — OpenAI 호환 아님):
  1. 접수: `POST {X_BASE_URL}/api/session` 본문 `{agent: X_AGENT_ID, location: {directory: X_PROJECT_DIR}}` → 작업 id `data.id`(`ses_…`),
     이어서 `POST /api/session/{id}/prompt` 본문 `{text}`(즉시 반환). 두 호출을 합쳐 30초(`ACCEPT_TIMEOUT_SECONDS`) 안에 끝나야 한다.
     질문 전송이 실패하면 만든 세션을 지운다.
  2. 조회: `GET /api/session/{id}` 의 `data.outcome` — null=분석 중 / `succeeded` / `failed` / `interrupted`.
  3. 답: `GET /api/session/{id}/message` 의 마지막 `type:"assistant"` 메시지에서 `content` 중 `type:"text"` 의 `text` 만 이어붙인다(reasoning·tool 제외).
  4. 중단·정리: `POST /api/session/{id}/interrupt` → `DELETE /api/session/{id}`. 끝난 세션은 조회 시점에 지운다.
  - `X_API_KEY` 가 있을 때만 `Authorization: Bearer` 를 붙인다(2026-12-13 부터 `X_API_KEY` 필수 — 비면 X 를 쓰지 않고, 항상 붙인다). 접수 뒤 조회·중단·정리 한 번의 대기는 10초(`REQUEST_TIMEOUT_SECONDS`).
  - X 가 준 세션 id 는 `[A-Za-z0-9_-]` 형식만 받는다(URL 경로에 들어가므로).
- **API**(모두 로그인 필요):
  - `POST /api/popybara/ask/` — 본문에 `skip_agent`(선택) 추가. X 가 설정돼 있고 `skip_agent` 가 아니면 X 에 접수하고 `{mode:'agent', job}` 를 준다.
    `job` 은 세션 id + 사용자 id 를 Django signing 으로 서명한 값(유효 1시간, 다른 사용자·위조·만료면 조회·중단 404).
    X 미설정·접수 실패·`skip_agent:true` 면 기존 LLM 흐름 `{mode:'llm', source:'llm', answer, llm_used, guides}`.
  - `GET /api/popybara/ask/<job>/` — `{status:'running'}` / `{status:'done', answer, source:'agent'}` /
    `{status:'fallback'}`(실패·중단·빈 답·조회 오류·**답변 검사 탈락**). fallback 이면 화면이 `skip_agent:true` 로 다시 묻는다.
  - `POST /api/popybara/ask/<job>/cancel/` — X 분석 중단 + 세션 삭제 → `{interrupted}`(X 오류여도 200).
- **X 에 보내는 것 / 보내지 않는 것**: 금지 지시(`POPYBARA_AGENT_INSTRUCTION` — 화면 동작 기준으로 답하기, 파일 수정·명령 실행 금지,
  소스 코드·파일 경로·함수·클래스·변수·필드 이름·쿼리·설정값·내부 구현 언급 금지) + 질문만. 가이드 본문·단계 이름·요청 목적 이름·의뢰서 입력값·작성자 정보는 보내지 않는다.
  질문·답변·토큰은 로그에 남기지 않는다(실패 종류·HTTP 코드만).
- **답변 검사**(`POPYBARA_CODE_LEAK_PATTERNS`, `views.py`): X 답에 아래가 보이면 그 답을 버리고 LLM 으로 넘긴다 —
  코드 블록(```` ``` ````), 소스 경로(`backend/`·`frontend/`·`src/`·`api/` 등), 소스 파일 확장자(`.py`·`.ts(x)`·`.js(x)`·`.sql`·`.json`·`.yml`·`.css`·`.html`·`.sh` 등),
  `.env`, 코드 키워드+이름(`def x`·`class X`·`const x` 등), `obj.method(` 호출, 소문자 snake_case 식별자(`pause_zones` 등), camelCase 함수 호출(`handleSubmit(`).
  패턴 기반이라 코드를 말로 풀어 설명하는 답까지 완벽히 막지는 못한다 — X 쪽 `popybara` 에이전트 설정이 1차 방어선이다.
  (2026-12-13) 이 검사 앞에 **비밀 유출 검사**(실제 비밀값 대조·비밀 형식·SQL, 막으면 경고 로그)가 추가됐고, `X_PROJECT_DIR` 은 비밀 파일이 없는
  별도 폴더여야 한다 — 위 2026-12-13 절 참조.
- **설정(.env, 변경 후 backend 재시작)**: `X_BASE_URL`(기본 주소, 예 `http://<host>:<port>`), `X_API_KEY`(토큰이 필요한 구성일 때만 — 2026-12-13 부터 필수),
  `X_AGENT_ID`(기본 `popybara`), `X_PROJECT_DIR`(X 가 읽을 VM 의 프로젝트 경로). `X_BASE_URL`·`X_PROJECT_DIR` 중 하나라도 비면 X 를 건너뛴다(2026-12-13 부터 `X_API_KEY` 포함).
  `.env.example`·`.env.dev.example` 에 빈 항목 추가. X 포트는 내부 인터페이스로만 열고 nginx 로 노출하지 않는다(사용자 운영 원칙).
- **화면**(`Popybara.tsx`):
  - X 가 접수하면 "포피바라가 문서를 살펴보며 분석하고 있어요… (N초)" 와 [그만 기다리고 LLM으로 바로 답 받기] 버튼을 보여 주고 2초(`POPYBARA_JOB_POLL_MS`)마다 결과를 확인한다.
  - 버튼을 누르면 X 를 중단하고 LLM 으로 묻는다. fallback·조회 실패면 "X 분석으로 답을 만들지 못해서 LLM으로 다시 물어볼게요." 를 남기고 LLM 으로 묻는다.
  - 답 머리의 배지로 답한 쪽을 구분한다: **X 분석 답변**(초록) / **LLM 답변**(기존 'AI 답변' 을 대체 — i18n `request.popy.ai_answer` 삭제, `source_agent`·`source_llm` 추가).
  - 분석 중 새 질문을 하거나, 화면 이동·단계 이동으로 새 안내가 시작되거나, 위젯이 사라지면(숨기기·로그아웃) 기다리던 X 작업을 중단한다(기존 '새 대화가 시작되면 앞 답은 버린다' 규칙과 같다).
- **파일**: `config/settings/base.py`, `api/x_agent_client.py`(신규), `api/views.py`(`popybara_ask`·`popybara_ask_status`·`popybara_ask_cancel`), `api/urls.py`,
  `api/tests.py`(`PopybaraAgentTest` 17건, 기존 `PopybaraAskTest` 는 `X_BASE_URL=''` 로 분리), `.env.example`·`.env.dev.example`,
  프론트 `components/Popybara/Popybara.tsx`·`constants.ts`·`Popybara.test.tsx`(X 흐름 6건), `api/client.ts`(`popybaraAPI.job`·`cancel`),
  `types/index.ts`(`PopybaraLlmResponse`·`PopybaraAgentAccepted`·`PopybaraJobStatus`·`PopybaraCancelResponse`), `styles/global.css`, i18n `request.popy.agent_*`·`source_*`(ko/en).
- **알려진 한계**: 사용자가 분석 중에 탭을 닫으면 cancel 이 가지 않아 X 세션이 X 에 남는다. 답변 검사는 패턴 기반이다.
  `job` 은 서명만 하고 암호화하지 않아 세션 id 자체는 화면에서 읽을 수 있다(조회·중단은 본인만 가능).

### 기능 변경 (2026-12-10 — 포피바라 3단계: 모든 화면에 표시 + 드래그로 옮기기, 칸 따라가기 제거)

- **배경(사용자 의도)**: 포피바라를 의뢰서 작성 전용이 아니라 사이트 전체의 도우미로 만든다 — 어느 화면에서든 질문하고,
  화면마다 짧은 인사말로 그 화면에서 할 수 있는 일을 알려 준다. 위치는 사용자가 캐릭터를 끌어 원하는 곳에 둔다.
- **결정(사용자)**: 다른 화면 역할 = 질문 + 화면별 인사말 / 칸 따라가기 = 없앰(오른쪽 기둥 여백도 없앰) /
  위치 = 메모리에만(새로고침하면 기본 자리) / 손잡이 = 캐릭터만. 가이드 기능 키는 이전 결정대로 추가하지 않는다.
- **구조**:
  - `App.tsx` 가 `PopybaraProvider` 로 감싸고 `PopybaraHost` 를 한 번만 그린다(로그인 화면·`?embed=tour` 미리보기 제외 —
    둘 다 `app-wrapper` 밖이라 자연히 빠진다). 화면을 옮겨도 다시 만들어지지 않아 위치·접힘·대화 기록이 유지된다.
  - 컨텍스트는 둘로 나눈다: 숨김·등록 함수(`usePopybaraControl`) / 의뢰서 정보(`usePopybaraRequestState`, 위젯만 읽음).
    의뢰서 화면은 `usePopybaraRequest({...})` 로 단계·결재 경로 미리보기·오류 이벤트·가이드 열기 콜백을 등록만 하고,
    언마운트되면 자동으로 지워진다. 값은 내용(JSON)이 바뀔 때만 다시 보낸다(입력마다 재렌더 고리 방지).
  - 경로 → 화면 키: `constants.ts` 의 `POPYBARA_PAGE_BY_PATH`(없는 경로는 `home`). 의뢰서 정보는 `/request` 에서만 쓴다.
- **화면**:
  - 기본 자리: 오른쪽 아래(`.popy-buddy` fixed, 말풍선은 캐릭터 왼쪽). 화면 폭과 상관없이 **접힌 채 시작**한다
    (본문 위에 떠 있으므로). 캐릭터를 누르면 펼치고, 의뢰서 검증 오류가 나면 자동으로 펼친다.
  - 드래그: 캐릭터를 4px(`DRAG_THRESHOLD_PX`) 넘게 끌면 옮겨지고 그 직후 클릭(펼치기·손 흔들기)은 무시한다.
    Pointer 이벤트라 마우스·터치 모두 된다(`touch-action: none`). 화면 가장자리 8px(`VIEWPORT_MARGIN_PX`) 안으로 붙잡고,
    창 크기가 바뀌거나 말풍선이 커지면 다시 화면 안으로 밀어 넣는다. 숨겼다 다시 부르면 기본 자리로 돌아간다.
  - 의뢰서 밖 화면: 화면이 바뀔 때마다 `request.popy.page_intro_<화면키>` 인사말. 결재 경로 미리보기 칸은 숨긴다.
    질문 API 의 `step_label` 에는 화면 이름(`nav.<화면키>`)을, `request_purpose` 는 빈 값을 보낸다.
    기능 가이드 결과는 슬라이드 패널(의뢰서 화면에만 있음) 대신 '가이드 페이지에서 보기'(새 탭 `/guide`) 링크로 연다.
  - 의뢰서 화면: 단계 안내·결재 경로 미리보기·요청 목적 변경 예고·오류 목록은 그대로. 다만 **칸 따라가기**(포커스·오류 칸
    높이로 오르내리기)와 **팔로 가리키기**는 없앴다 — 오류 문구도 '가리키는 칸' → '첫 오류 칸으로 이동'으로 바꿨다
    (`request.popy.errors_head`·`go_to_error`). 본문 오른쪽 여백(`.popy-on`)·`data-popy-scope` 도 없앴다.
- **파일**: `components/Popybara/PopybaraProvider.tsx`(신규)·`usePopybaraDrag.ts`(신규)·`Popybara.tsx`(`PopybaraHost` 추가)·
  `PopybaraCharacter.tsx`(가리키는 팔 제거)·`constants.ts`·`Popybara.test.tsx`(18건), `App.tsx`, `pages/RequestPage/index.tsx`(등록만),
  `styles/global.css`, i18n `request.popy.page_intro_*`·`drag_hint`(ko/en).
- **알려진 한계**: 펼친 말풍선은 본문 위에 떠서 일부를 가린다(접기·옮기기·숨기기로 비킨다). 위치는 새로고침·숨김 후 초기화된다.

### 기능 추가 (2026-12-10 — 포피바라 2단계: 가이드를 근거로 사내 LLM 이 질문에 답한다)

- **배경(사용자 의도)**: 사람들이 담당자 대신 포피바라에게 물어 바로 답을 얻게 한다. 요청서 AI 검토·상신 차단은 이번 범위가 아니다(사용자 결정).
- **API**: `POST /api/popybara/ask/` (로그인 필수 — 개발 모드도 인증 필요, LLM 비용)
  - 본문 `question`(필수, 500자 이내)·`step_label`·`request_purpose`(화면 이름, 50자 이내)
  - 질문을 단어(2글자 이상, 최대 8개)로 나눠 가이드 제목(가중치 2)·내용(1)에 많이 들어간 순으로 최대 3건을 근거로 고른다.
  - 근거 가이드가 있고 LLM 이 설정돼 있으면 `api/llm_client.py` 로 사내 프록시 `{LLM_PROXY_URL}/chat/completions` 를 부른다
    (주소가 이미 그 경로로 끝나면 그대로, temperature 0.3, 비스트리밍, 타임아웃 `LLM_TIMEOUT_SECONDS`).
  - 응답 `{answer, llm_used, guides:[{id,title,feature_key,snippet}]}`. 가이드가 없거나 LLM 미설정·실패면 `answer=null`.
- **LLM 에 보내는 것 / 보내지 않는 것(사용자 결정)**: 질문·근거 가이드 본문(HTML 제거, 건당 1,500자)·단계 이름·요청 목적 이름만 보낸다.
  코드·스케줄러 쿼리 등 구현 내용, 라인·제품·조리법, J/O 표, 작성자 정보는 보내지 않는다. 시스템 지시로 가이드 밖 추측·내부 구현 답변을 막는다.
  API 키와 질문 원문은 로그에 남기지 않는다(실패 시 예외 종류·HTTP 코드·모델명만).
- **설정(.env, 변경 후 backend 재시작)**: `LLM_PROXY_URL`(기본 주소), `LLM_API_KEY`, `LLM_MODEL`(기본 `model-a` — 이 값만 바꾸면 모델 전환),
  `LLM_TIMEOUT_SECONDS`(기본 30). URL·키 중 하나라도 비면 LLM 을 부르지 않고 가이드 목록만 보여 준다. `.env.example`·`.env.dev.example` 에 빈 항목 추가.
- **화면**: 질문창이 이 API 를 부른다. LLM 답이면 'AI 답변' 표시 + '근거 가이드' 제목·열기 버튼, 아니면 1차와 같이 가이드 제목·미리보기·열기 버튼.
- **파일**: `config/settings/base.py`, `api/llm_client.py`(신규), `api/views.py`(`popybara_ask`·`_popybara_*`), `api/urls.py`, `api/tests.py`(`PopybaraAskTest` 9건),
  프론트 `api/client.ts`(`popybaraAPI.ask`), `types/index.ts`(`PopybaraAsk*`), `components/Popybara/*`, `styles/global.css`, i18n `request.popy.ai_answer`·`sources`.

### 기능 추가 (2026-12-10 — 의뢰서 작성 도우미 '포피바라': 단계 안내·결재 경로 미리보기·요청 목적 변경 예고·오류 칸 가리키기·가이드 질문)

- **배경(사용자 의도)**: 기능이 많아져 사용자가 불편을 느끼고 질문이 담당자에게 몰린다. 화면 옆의 도우미에게 묻고 도움받게 하고,
  나중에 AI(사내 LLM)가 요청서를 검토하는 창구로 키운다. 설계 시안: 아티팩트 '의뢰서 작성 도우미'.
- **범위(사용자 결정)**: a 단계 안내·작성 중인 칸 따라가기 / b 결재 경로 미리보기 / d J/O 표 수정 시 요청 목적 변경 예고 /
  e '다음'·상신·이력 등록 검증 오류 칸 가리키기 / g 자유 질문(가이드 글 검색). **입력값은 절대 바꾸지 않는다**(시안의 칩으로 값 채우기 f 는 제외).
  입력 즉시 중복 감지(c)·LLM 답변은 후속. 가이드 투어 삭제는 별도 PR. 포피바라용 가이드 기능 키는 추가하지 않는다(사용자 결정).
- **화면**:
  - 모든 사용자에게 기본으로 보인다. 말풍선 머리의 '숨기기'로 숨기면 이 브라우저(localStorage `popybara_hidden`)에 기억하고,
    오른쪽 아래 '🐾 포피바라 부르기' 버튼으로 다시 띄운다. 가이드 투어 미리보기(`?embed=tour`)에서는 띄우지 않는다.
  - ~~1280px 이상: 본문 오른쪽에 기둥(372px)을 비우고(`.popy-on`), 캐릭터가 작성 중인 칸(포커스)·오류 칸 높이로 오르내린다.~~
    → 같은 날 3단계에서 제거(전역 위젯·드래그, 위 절 참조).
    더 좁으면 오른쪽 아래에 떠 있고 말풍선은 접힌 채 시작한다(검증 오류가 나면 펼친다). 캐릭터를 누르면 말풍선을 펼친다.
  - 말풍선 상단 '결재 경로 미리보기'는 입력이 멈추고 0.5초 뒤 백엔드 `POST /documents/route-preview/` 로 계산한다
    (규칙은 `docs/APPROVAL.md` API 표의 같은 날짜 행). 구역별 agent 코드에 마우스를 올리면 이름(`approval.agent_*`)이 보인다.
    상신 창에서 지정하는 제품 후결자(PA)는 작성 중에는 0명이라, 필수 조건(C가문·연구소 제품)일 때만 미리 보인다.
  - STEP1 은 비어 있는 필수 칸(`DETAIL_REQUIRED`) 이름을 알려 주고 다 채우면 한 번 알린다.
  - STEP3·4 에서 `computeExpectedRequestPurpose` 결과가 지금 요청 목적과 달라지면 미리 알린다(실제 변경은 기존처럼 STEP4 '다음'의 확인 창).
  - 검증 실패(`goToStep`·`handleSubmitClick`·`handleDirectHistoryClick` 의 `validate` 실패 3곳)마다 오류 목록(최대 5줄)과
    '가리키는 칸으로 이동' 버튼을 보여 주고, `scrollToFirstError` 가 찾는 칸(`ERROR_SCROLL_TARGET_SELECTOR`)을 팔로 가리킨다.
    토스트·빨간 표시 등 기존 동작은 그대로다.
  - 질문창은 `GET /guides/?search=` 로 제목·내용을 찾아 최대 3건(제목·미리보기 120자)을 보여 준다. 기능 가이드는 '가이드 열기'로
    기존 슬라이드 패널을, 글 가이드는 '가이드 페이지에서 보기'(새 탭 `/guide`)를 연다.
- **파일**: `components/Popybara/`(`Popybara.tsx`·`PopybaraCharacter.tsx`·`useRoutePreview.ts`·`usePopybaraHidden.ts`·`constants.ts`·`Popybara.test.tsx`),
  `pages/RequestPage/index.tsx`(연결만 — 단계 이름 배열 `stepLabels` 를 인디케이터와 함께 씀), `styles/global.css`(`.popy-*`),
  `api/client.ts`(`documentsAPI.routePreview`), `types/index.ts`(`RoutePreviewParams`·`RoutePreviewResponse`), i18n `request.popy.*`(ko/en),
  백엔드 `models.py`(`preview_route_zones`)·`views.py`(`route_preview`)·`tests.py`(`RoutePreviewTest` 12건).
- **알려진 한계**: 미리보기는 J/O '자동 미진행' 생략·재상신 회차의 R/O 생략을 반영하지 않는다(마스터 DB·이전 회차가 필요).
- **함께 고친 것(사용자 결정, 같은 날)**: STEP1 빈 필수 칸 오류 문구가 내부 필드명(`line: 필수 입력 항목입니다.`)으로 나오던 것을
  화면 이름(`라인: 필수 입력 항목입니다.`)으로 바꿨다 — i18n `request.required_field`(`{{label}}`), 이름은 `request.<필드>`. 토스트·포피바라 공통.
  STEP2 이후 문구는 원래 한글 이름이라 그대로다. 테스트 `requiredFieldLabel.test.tsx`.

### 기능 변경 (2026-12-09 — STEP2 MAP 정보: CLONE/EXISTING 에서 Map Option 1번도 4번(TSV)처럼 고를 수 있다)

- **배경(사용자 요청)**: CLONE/EXISTING 에서 4번(TSV)만 열려 있던 Map Option 을 1번(`photo_backside`)도 같은 방식으로 고를 수 있게 한다.
- **변경**:
  - 프론트 `RequestPage/constants.ts` `MAP_OPTIONS_EDITABLE_WHEN_REGISTERED` = `['photo_backside', 'tsv']`(종전 `['tsv']`).
    작성 화면(`StepMap.tsx` 버튼 잠금)·상세 보기·export 의 '⚠ 잠긴 항목에 값 있음' 판정이 이 목록 하나를 함께 따른다 — 코드 추가 변경 없음.
  - **System R 은 바꾸지 않는다(사용자 결정)**: 백엔드 `api/system_r.py` `MAP_OPTIONS_EDITABLE_WHEN_REGISTERED` 는 `('4',)` 그대로 —
    CLONE/EXISTING 의 Map Option ↔ AAA5 비교는 4번만 본다. 1번 선택은 System R 검증 대상이 아니다(`docs/APPROVAL.md` System R 절).
    (같은 날 1·4번 비교로 바꿨다가 되돌렸다.)
- **변경 없음(4번과 같은 규칙)**: MAP 목적을 바꾸면 1번도 `미적용`으로 초기화(`mapInfoDefaults`), R(+RV)/고정 후결자 합의 이력이 생기면
  다른 MAP 정보와 함께 잠김(`MAP_INFO_FIELDS`). NEW 문서는 원래 10개 모두 열려 있어 영향 없다. 2번 EDS Backside ↔ 3번 YES 잠금도 그대로다.
- **주의**: CLONE/EXISTING 문서에서 1번을 골라도(또는 안 골라도) System R 은 AAA5 의 1번과 비교하지 않는다 — RS 판정은 종전과 같다.
- **테스트**: `mapTypeGate.test.tsx`(CLONE·EXISTING 에서 1번·4번만 열림, 저장값 `photo_backside='적용'`·`tsv='적용'`) /
  `PagedDetailView.lockedDefault.test.tsx`(1번+4번 적용 → 경고 없음). 백엔드 테스트는 변경 없음(System R 4번만 비교 그대로).
- **수동 검증**:
  1. [`/request` → STEP1 입력 → STEP2 MAP 목적 `CLONE`(또는 `EXISTING`)] → [기대: Map Option 중 `1번`·`4번`만 눌리고 나머지 8개는 회색.]
  2. [`1번` 클릭 → 버튼이 파란 활성 표시 → 임시저장 → 다시 열기] → [기대: 1번이 켜진 채로 복원.]
  3. [상신 → 결재 현황에서 그 문서 → `MAP 정보` 탭] → [기대: Map Option 카드에 `1번` 태그, ⚠ 경고 없음.]
  4. [MAP 목적을 `NEW` 로 바꿨다가 다시 `CLONE`] → [기대: 1번이 `미적용`으로 초기화.]
  - 실패 신호: CLONE 에서 1번이 회색이거나, 1번만 적용한 문서에 `⚠ 잠긴 항목에 값 있음` 이 보인다.

### 버그 수정 (2026-12-02 — 토스트만 뜨거나 맨 위로만 올라가던 7곳도 "그 위치로 이동 + 빨간 박스"로 통일)

- **의도(사용자)**: 요청서 작성 중 에러 토스트·알림 토스트가 뜰 때는 **어디가 문제인지 위치를 빨간 박스로 함께 알려 줘야 한다.**
  2026-10-20 통일 작업 뒤에도 몇 곳이 빠져 있어 검토 → 사용자 결정: **전부 고친다.**
- **빠져 있던 곳과 수정**:
  | # | 상황 | 수정 전 | 수정 후 |
  |---|---|---|---|
  | 1 | STEP1 흐름도 칸(목록 밖 값·Step 순서·행 일부만 입력) '다음' | 문구를 숨긴(`hideErrorMessage`) 칸이라 이동 대상이 없어 **맨 위로** 올라감 | 그 칸(`.form-group`)으로 이동 + 빨간 박스 |
  | 2 | 목록 밖 제품 이름 '다음' | 1과 같음 | 제품 이름 칸으로 이동 + 빨간 박스 |
  | 3 | TBV/TLV 비고를 쓰고 '+ 추가' 안 누른 채 '다음' | 'OVL 정보' 탭 전환 + 토스트만 | 비고 블록(`data-error-box="tbvtlv-note"`)으로 이동 + 빨간 박스 |
  | 4 | '자동 미진행'·공유 필터·'차용' 자동 변경('다음'·'상신') | 바뀐 행은 깜빡이지만 화면은 **맨 위로** — 표가 길면 행이 화면 밖 | 깜빡이는 **첫 행으로** 스크롤. O 표는 'OVL 정보' 탭이면 '표' 탭으로 돌린다. 행을 못 찾으면 종전처럼 맨 위 |
  | 5 | 상신 모달 — 후결자 필수인데 비움 | 토스트만 | 칸 아래 빨간 문구(`request.post_approver_required`) + 그 칸 빨간 박스. 후결자를 지정하면 문구 사라짐 |
  | 6 | 상신 모달 — 영업/기술지원 합의자·사유 모두 비움 | 토스트만 | 칸 아래 빨간 문구(`request.sales_agreer_required`) + 빨간 박스. 합의자 지정 또는 사유 입력 시 사라짐 |
  | 7 | ADI CD '동일 변경 적용 대상' '추가' 실패(미완성·중복) | 토스트만 | 입력칸 빨간 테두리 + 아래 빨간 문구 + 빨간 박스. 입력값을 바꾸거나 상신·이력 바로 등록을 누르면 사라짐 |
- **구현**:
  - `scrollToFirstError` 이동 대상 선택자 = `constants.ts` `ERROR_SCROLL_TARGET_SELECTOR`
    (`.form-error, .field-error-target, .form-control.error`). `.form-control.error` 는 STEP1·STEP2(MAP)·ProdcRow 입력칸에만 쓰이며
    모두 빨간 문구 바로 위 칸이라 다른 오류의 이동 위치는 바뀌지 않는다. 라벨이 붙은 `AutocompleteInput`(제품 이름 등)은
    `.form-group` 이 없어 라벨+입력칸을 감싼 div 가 빨간 박스가 된다(문구가 있는 다른 칸과 같은 동작).
  - `flashRefDocBlock()` → **`flashErrorBlock(selector)`** 공용화(참조 요청서 블록·TBV/TLV 비고·상신 모달 2칸·ADI CD 입력 영역).
    지연 상수 `REF_DOC_FLASH_DELAY_MS` → `ERROR_FLASH_DELAY_MS`(값 60ms 동일). 블록 이름은 `ERROR_BOX_*` + `errorBoxSelector()`.
  - 자동 변경 스크롤: `scrollToAutoChangedRow(table)` — `.row-auto-change-flash` 첫 행으로 `scrollIntoView`.
  - 상신 모달: `postApproverError`·`salesAgreerError` state, 모달을 열 때 비운다.
  - ADI CD: `adiCdTargetDraftError` state → `Step1` → `AdiCdTargetsPanel` `draftError` prop.
  - '추가' 버튼은 두 칸이 다 차야 활성이라 '미완성'은 공백 등 예외 경로에서만 나온다(같은 처리를 적용).
  - 상신 모달 **지정 PL 미선택**(`designee_required`)은 대상에서 뺐다 — 지정 PL 이 없으면 모달의 📤 버튼이 비활성이라 화면에서 나올 수 없다.
- **i18n**: 새 키 없음(기존 문구 재사용). **가이드 기능 키**: 추가하지 않음(새 입력 항목 아님). 백엔드 변경 없음.
- **테스트**: `errorScrollTarget.test.tsx` 8건 추가(1~7, 4는 J·O 2건) — 수정 전 코드로 8건 모두 실패 확인 후 수정.
  `tsc --noEmit` 에러 0 / 프론트 전체 77 suites · 888 tests 통과.
- **수동 검증 시나리오** (`http://localhost:10011`, 아무 작성 권한 계정):
  1. [의뢰서 작성 → STEP1 흐름도 Step 칸에 목록에 없는 값(예: `ZZZ`) 입력 → 다른 칸 클릭 → 화면을 맨 아래로 내린 뒤 '다음 →'] →
     [기대: 흐름도 Step 칸으로 올라와 그 칸 묶음이 빨갛게 1.5초 깜빡 + 토스트. 실패 신호: 페이지 맨 위로만 올라감.]
  2. [STEP1 제품 이름에 목록에 없는 값 입력 → 아래로 스크롤 → '다음 →'] → [기대: 제품 이름 칸으로 이동해 빨갛게 깜빡 + 토스트.]
  3. [O-ayer 에 SD 가 TBV/TLV 인 행이 있는 의뢰서 → STEP4 'OVL 정보' 탭 → SD 버튼 선택 → 비고 X 칸에 값 입력('+ 추가' 누르지 않음) → '다음 →'] →
     [기대: 비고 표 블록으로 이동해 빨갛게 깜빡 + "…추가" 토스트.]
  4. [STEP3 J 표 아래쪽 행(화면 밖)의 제품 이름을 STEP1 제품 이름과 다르게(ST O) → 맨 위로 스크롤 → '다음 →'] →
     [기대: 그 행 위치로 스크롤되고 행이 빨갛게 깜빡 + '차용' 토스트. 실패 신호: 맨 위에 머물러 깜빡임이 안 보임.]
     O 표는 'OVL 정보' 탭을 연 채로 같은 조작 → [기대: '표' 탭으로 바뀌고 그 행으로 이동.]
  5. [C가문(only_prodc Yes) 의뢰서 → 상신 모달에서 지정 PL 만 고르고 후결자 비움 → 모달 '📤 상신'] →
     [기대: 후결자 칸이 빨갛게 깜빡 + 칸 아래 빨간 문구 + 토스트. 후결자를 지정하면 문구 사라짐.]
  6. [예외 구역 '변경 있음' + 기본값과 다른 값 의뢰서 → 상신 모달에서 합의자도 사유도 없이 '📤 상신'] →
     [기대: 합의자 칸이 빨갛게 깜빡 + 칸 아래 빨간 문구 + 토스트. '없음' 체크 후 사유를 쓰면 문구 사라짐.]
  7. [요청 목적 'ADI CD 변경' → '동일 변경 적용 대상' 입력칸에 STEP1 과 같은 제품 이름·조리법 → '+ 추가'] →
     [기대: 입력칸 빨간 테두리 + 아래 빨간 "동일한 제품 이름·조리법 조합이 있습니다." + 영역 깜빡 + 토스트. 조리법을 바꾸면 문구·테두리 사라짐.]

### 기능 추가 (2026-11-30 — J/O-ayer '최신값 다시 불러오기' + MAP 잠금 문서의 숫자 확인 판정 변화 허용 + R·O 생략 비교에서 id·updated 제외)

- **의도(사용자)**: 3구역에서 '변경 감지'로 자동 반려된 문서를 상신자가 최신 마스터 값으로 고쳐 재상신할 수 있어야 한다.
  실제 내용이 바뀌었을 때만 R·O 를 다시 거친다.
- **문제(재현 확인)**: 3구역은 R 합의 뒤에 열리므로 반려 문서는 `map_info_locked` → 조리법이 잠긴다. J/O 표 재조회는 조리법을 바꿀 때만
  일어나고, 자동 채움 행의 SP·SD·Layer·PP 는 읽기 전용이며 행 추가·삭제도 없어(2026-10-26 폐지) **표를 최신값으로 바꿀 방법이 없었다** —
  재상신하면 3구역에서 같은 사유로 다시 자동 반려됐다(`layer_drift._critical_changes` 실행 출력으로 확인).
- **버튼**: STEP3(J-ayer)·STEP4(O-ayer) 표 머리(활성/전체 개수 옆) **`↻ 최신값 다시 불러오기`**(`Step2.tsx`·`Step3.tsx`, prop `onReloadLatest`).
  모든 편집 화면(신규·임시저장·반려·중단·지정 PL 수정)에 보이고, 라인·조리법이 없으면 비활성, 가이드 투어 미리보기에서는 그리지 않는다.
  가이드 기능 키는 추가하지 않았다(사용자 결정).
- **확인 모달**(`ConfirmModal`, danger): J 는 `request.reload_latest_confirm_msg_jayer`(입력값 삭제 + bb 매핑 전부 해제 + 참조 요청서 확정 해제 안내),
  O 는 `…_msg_oayer`. 취소하면 아무것도 바뀌지 않는다.
- **동작**(`index.tsx` `handleReloadLatestConfirm`): 그 페이지 표만 마스터에서 다시 조회해(`fetchJobFileLayerAndPopulateJayer`/`fetchOvlLayerAndPopulateOayer` —
  조회 성공 여부를 돌려주도록 바꿈) 행을 통째로 바꾼다. **ST·요청 기준·제품 이름·STEP·ID 는 전부 빈칸**(사용자 결정 1-a), 행 id 는 새로 생긴다.
  - J: 조회에 성공하면 **bb 매핑 전부 해제**(bb 행·매핑 id·staged·선택). O: bb 와 무관해 그대로.
  - 조회 실패(502 등): 오류 토스트, **표·bb 그대로**. 0건: 조리법 변경 때와 같이 빈 표 + 경고 토스트.
  - (2026-12-01 변경) 불러오기로 확정이 풀리면 토스트만 띄우지 않고 **STEP1 참조 요청서 블록으로 자동 이동 + 빨간 깜빡임** — 아래 '후속(2026-12-01)' 항목.
  - **참조 요청서 '없음' 변경전/변경후 표**: 내용은 그대로 두고, 확정돼 있었다면 기존 자동 해제(`refDocStTargets` effect, 2026-10-20)가
    `merge_confirmed=false` + `request.toast_ba_confirm_released` 를 띄운다(사용자 결정 2-B). STEP1 에서 다시 '확정'한다. 변경후에 적어 둔 값이
    새 표에 없으면(마스터에서 PP 가 바뀐 행) 그 칸이 빨갛게 표시되고 확정 전에 고쳐야 한다(변경전/변경후 표는 MAP 잠금 대상이 아니다).
  - '다음'·'상신' 자동 적용(자동 미진행 키워드·공유 필터·차용)과 STEP4→5 요청 목적 확인은 그대로 다시 판정된다.
  - TBV/TLV 선택은 O 행 SD 에 묶여 있어 SD 가 바뀌면 기존 규칙대로 그 선택이 정리된다.
- **숫자 확인 필수 — MAP 잠금 예외**(사용자 결정 4-2):
  - PPPP 가 빠지면(해당 있음 → 없음): 기존 자동 전환대로 '해당 없음' + 값·사진 삭제.
  - PPPP 가 생기면(해당 없음 → 있음): MAP 정보가 잠긴 문서라도 **숫자 확인 값·사진 칸만** 잠금을 풀고 안내 `request.num_check_reopened_notice` 를 띄운다
    (`StepMap.tsx` 숫자 확인 칸을 별도 잠금 영역 `numCheckLocked` 로 분리 — 나머지 MAP 정보 잠금은 그대로).
  - **잠금 해제 기준 = R 이 마지막으로 합의한 회차의 숫자 확인 값**(사용자 결정, 같은 날 후속 — 아래 '후속' 참고).
    서버 `RequestDocument.num_check_baseline()` 이 R(+RV) 전원 또는 고정 후결자가 합의한 가장 최근 회차를 찾아, 그 회차가 끝날 때의
    반려 스냅샷(`RejectionSnapshot`) — 없으면 중단 확정 스냅샷(`PauseRequest.content_snapshot`) — 의 숫자 확인 3개 값을 돌려준다.
    상세 응답 `GET /api/documents/{id}/` 의 **`num_check_baseline`**(잠긴 문서만, 아니면 `null`)으로 화면도 같은 값을 쓴다.
    | 판정(J/O PP) | 기준값 | 숫자 확인 값·사진 |
    |---|---|---|
    | 해당 없음 | (무관) | 자동으로 비움 — 비운 저장만 허용 |
    | 해당 있음 | 해당 없음(R 합의 뒤 PPPP 가 새로 생김) | **재상신 전까지 자유 수정** — 임시저장을 몇 번 해도 계속 열림 |
    | 해당 있음 | 해당 있음(R 이 PPPP 상태로 합의) | 잠금. R 합의 값 그대로는 허용. PPPP 가 빠졌다가(값 삭제) 다시 생기면 **R 합의 값을 자동으로 되살린다** |
    | 해당 있음 | 기준값 없음(스냅샷 없음·이력 삭제·도입 전 스냅샷) | 대체 규칙: 불러온 저장본이 '해당 있음'이 아니었거나, '해당 있음'이지만 덜 채워졌으면(값 빈칸 / '이상'인데 사진 2장 미만) 열림 |
  - 백엔드(`models.py` `changed_map_info_fields` → `_num_check_change_allowed`·`num_check_baseline`·`expected_num_check`·`num_check_incomplete`): 같은 요청의
    J/O PP 로 판정(MAP 목적 NEW + PP 에 `pppp`, 대소문자 무관 — 프론트 `isNumCheckRequired` 와 같은 규칙)을 다시 계산해 위 표대로 허용한다. 그 밖은 지금처럼 400.
    숫자 확인 도입 전 문서(저장본에 `num_check` 키 없음)는 예외 없음.
  - **후속(2026-11-30, 사용자 결정)**: 처음에는 기준을 '지금 DB 저장본'으로 두었는데, ① PPPP 로 '해당 있음'이 된 뒤 값을 고르기 전에 임시저장하면
    다시 열었을 때 잠겨 상신이 막혔고(덜 채워진 경우 허용으로 보완), ② 값을 다 채워 한 번 저장하면 화면은 열려 있는데 서버가 400 으로 거부했다
    (화면 기준 = 불러온 저장본, 서버 기준 = DB 저장본). 실제 앱으로 둘 다 재현한 뒤 기준을 'R 이 마지막으로 합의한 회차의 값'으로 바꿨다.
    수정 후 실제 앱: '9 이하' 저장 → 다시 열기(열림) → '13 이상' 저장 200 → 다시 열기(열림) → '9 이하' 저장 200.
  - 숫자 확인 필드는 R·O 비교 대상이라, 이 경로로 값이 바뀌면 재상신 시 R·O 를 다시 거친다(의도와 일치).
- **R·O 생략 비교에서 행 id·updated 제외**: 다시 불러오기로 id 가 새로 생겨도 내용이 같으면 R·O 를 다시 거치지 않는다 — `docs/APPROVAL.md` Case T.
- **i18n(ko/en 동시 6개)**: `request.reload_latest`·`reload_latest_hint`·`reload_latest_confirm_title`·`reload_latest_confirm_msg_jayer`·
  `reload_latest_confirm_msg_oayer`·`num_check_reopened_notice`.
- **테스트**:
  - 프론트 `RequestPage/reloadLatestLayer.test.tsx`(신규 9건 — 모달 취소 / J 교체·입력 칸 비움·bb 해제·O 유지 / 조회 실패 시 그대로 / O 교체·bb·J 유지 /
    참조 요청서 확정 해제·표 유지 / PPPP 생김 → 해당 있음·값 선택 가능·다른 MAP 칸 잠김 / PPPP 빠짐 → 해당 없음·값 삭제 / 대조군 잠김 / 값 빈 저장본 열림).
    `mapInfoLockKeyboard.test.tsx` CC 잠금 테스트는 픽스처(PPPP 행 + 저장본 '해당 없음')가 새 규칙에서 '판정 변화'가 되어, 저장본을 '해당 있음 + 값'으로 맞췄다.
  - 후속: 백엔드 `MapInfoLockNumCheckBaselineTest`(7건 — 반려 스냅샷 기준 저장 후 재수정 / 중단 스냅샷 기준 / 기준 '해당 있음'이면 다른 값 400 /
    빠졌다 다시 생기면 R 합의 값만 허용 / 가장 최근 R 합의 회차 / R 반려 회차는 기준 아님 / 상세 API 노출), 프론트 3건(기준 '해당 없음'이면 저장 후 다시 열어도 열림 /
    기준 '해당 있음'이면 잠김 / R 합의 값 되살리기). 구현 전 코드에서 백엔드 6건·프론트 2건 실패, 수정 후 백엔드 1142건 OK·프론트 76 suites/865건·tsc 0.
  - 백엔드 `MapInfoLockNumCheckReloadTest`(10건, 기준값 없는 문서 = 대체 규칙), `LayerRowsContentSameTest`(+2), `RSkipNonContentChangeIntegrationTest`(+1). 구현 전 코드에서 새 테스트 실패 확인.
  - 결과: 백엔드 `manage.py test api` 1135건 OK, 프론트 76 suites / 862건 통과, `tsc --noEmit` 에러 0.
  - 결재 케이스 러너(`scripts/approval_cases`): 개발 사이트(`localhost:10011`)가 이 원격 세션에 없어 **로컬 sqlite 백엔드**(README 6번대로
    `DUPLICATE_SUBMIT_CHECK_ENABLED=False`, V 그룹용 키워드 `DUMMY`, 시드 마스터 6개 조합)로 실행 — **PASS 143 / FAIL 3 / SKIP 10 / ERROR 0 (156건)**.
    FAIL 3건(N-01·N-03·N-04, 동시 요청)은 모두 sqlite `database is locked` 이고 **변경 전 코드에서도 같은 3건이 같은 에러로 실패**함을 확인했다(동시성은 MySQL 필요).
    SKIP 10건은 러너 자체 사유(메일 수신자 관측 불가·레거시 상태·고정 후결자 필수 등). 로컬 기동기는 sqlite 잠금을 피하려고 메일 즉시 발송을 스레드 대신
    같은 스레드에서 실행했다(프로젝트 코드 무변경). 실제 데이터 개발환경(MySQL)에서 한 번 더 돌려 확인 필요.
  - 실제 앱 확인(2026-11-30, 로컬 sqlite + `AUTH_MODE=dev` 백엔드 + `REACT_APP_AUTH_MODE=dev` 빌드 + Playwright): 3구역 문서 2건을 시드해
    `recompute_all_in_progress()` 2주기로 자동 반려 → 작성자로 '수정·재상신' → O·J 다시 불러오기(모달·표 교체·토스트), STEP2 숫자 확인 '해당 있음' + 값 선택 가능,
    임시저장 PATCH 200(저장본 '해당 있음 / 13 이상', bbRows 비어 있음), 참조 요청서 확정 문서는 확정 해제 토스트 + STEP1 '✔ 확정' 버튼 복귀를 캡처했다.
- **수동 검증 시나리오**(개발환경):
  1. [결재 현황 → '변경 감지' 배지가 있는 반려 문서(3구역 자동 반려) → '수정·재상신' → '다음'으로 STEP3] → [기대: J-ayer 표 머리 오른쪽에 '↻ 최신값 다시 불러오기'.]
  2. [버튼 클릭 → '취소'] → [기대: 표 그대로.] [다시 클릭 → '확인'] → [기대: "J-ayer N행이 자동으로 채워졌습니다." 토스트, 바뀐 PP 가 보이고 ST·요청 기준·제품 이름·STEP·ID 가 빈칸.
     실패 신호: 옛 PP 가 남음 / 입력값이 남음.]
  3. [ST·요청 기준 등을 다시 채우고 STEP5 이동] → [기대: bb 매핑이 모두 풀려 있어 다시 매핑해야 한다.]
  4. [STEP4 O-ayer 에서 같은 버튼 → '확인'] → [기대: O 표만 바뀌고 J 표·bb 매핑은 그대로.]
  5. [MAP 목적 NEW 이고 마스터 PP 에 PPPP 가 새로 생긴 문서로 2 → STEP2] → [기대: 숫자 확인 필수 '해당 있음', 숫자 확인 값 드롭다운 선택 가능 + 🔓 안내 문구,
     다른 MAP 칸은 회색 잠금. 값 선택 후 임시저장 → 성공 토스트. 실패 신호: "MAP 정보 검토(RFG)가 완료된 뒤에는 …" 400 토스트.]
  6. [PPPP 가 빠진 문서로 2 → STEP2] → [기대: '해당 없음', 숫자 확인 값·사진이 비어 있다.]
  7. [참조 요청서(변경전/변경후)를 확정해 둔 문서로 2] → [기대: "J/O 표가 바뀌어 참조 요청서 확정이 해제되었습니다…" 경고 토스트. STEP1 에 '✔ 확정' 버튼이 다시 보이고
     표 내용은 남아 있다. 변경후 값이 새 표에 없으면 빨간 칸 → 고친 뒤 확정.]
  8. [7·2 후 재상신 → 결재 경로 탭] → [기대: 값이 실제로 바뀌었으므로 R(2구역)·O 가 다시 생성된다. 값을 바꾸지 않고(같은 마스터) 다시 불러와 같은 값으로 채운 경우는
     R·O 생략 규칙(Case T·U)이 그대로 적용된다.]

### 기능 변경 (2026-12-01 — '최신값 다시 불러오기'로 참조 요청서 확정이 풀리면 STEP1 표로 이동 + 빨간 박스) / 버그 수정 (수정·재상신 때 제목 번호 변경)

- **의도(사용자)**: Layer 추가/삭제처럼 참조 요청서(변경전/변경후) 표를 작성·확정한 뒤 J/O '최신값 다시 불러오기'를 하면, 'STEP1 에서 다시 확정하세요'
  토스트만 뜨고 STEP3/4 에 머물러 어디를 고쳐야 하는지 찾아가야 했다. 그 표로 바로 이동해 빨간 박스로 위치를 보여 줘야 한다.
- **사용자 결정**: ① 적용 범위는 **'최신값 다시 불러오기'만**(STEP3 행 변경 등 다른 이유로 풀리면 기존처럼 토스트만) ② 불러오기 확인 **직후 자동 이동**
  ③ 빨간 박스는 **기존 오류 강조(`.field-error-flash`, 1.5초 깜빡임)를 그대로** 쓴다(계속 남는 테두리 없음 — 변경후 칸의 빨간 테두리는 기존대로 남는다)
  ④ 토스트 문구를 '아래 표를 수정하고 다시 확정하세요'로.
- **동작(`index.tsx`)**:
  - `handleReloadLatestConfirm` 이 조회 전에 `reloadReleasePendingRef` 를 켠다(조회 실패면 끈다).
  - 확정 자동 해제 effect(`refDocStTargets`)가 확정을 풀 때 이 표시가 켜져 있으면 → 토스트 `request.toast_ba_confirm_released_reload` +
    `setStep(STEP_DETAIL)` + `flashRefDocBlock()`(STEP1 `[data-tour="ref-doc-merge"]` 블록으로 스크롤 + `field-error-flash` 1.6초 뒤 제거).
    표시가 꺼져 있으면 기존 `request.toast_ba_confirm_released` 만 띄운다.
  - 바로 뒤의 effect(`[jayerRows, oayerRows]`)가 표 교체가 한 번 반영되면 표시를 지운다 — 확정이 없거나(참조 요청서 미사용) 풀리지 않은 경우에도
    표시가 남아 나중의 다른 해제 때 이동하지 않게 한다.
  - 상수(`constants.ts`): `REF_DOC_BLOCK_SELECTOR`·`FIELD_ERROR_FLASH_CLASS`·`FIELD_ERROR_FLASH_MS`(1600)·`REF_DOC_FLASH_DELAY_MS`(60, 단계 전환 렌더 대기).
- **i18n(ko/en 동시 1개)**: `request.toast_ba_confirm_released_reload` = "J/O 표가 바뀌어 참조 요청서 확정이 해제되었습니다. 아래 표를 수정하고 다시 확정하세요." /
  "The J/O tables changed, so the reference request is no longer finalized. Edit the table below and finalize it again." (기존 키는 다른 해제 경로용으로 유지)
- **가이드 기능 키**: 새 항목이 아니라 추가하지 않음.
- **버그 수정 — 수정·재상신 때 제목 끝 번호가 바뀜(사용자 결정: 원인 조사 후 수정)**:
  - 증상(실제 앱): 같은 날 같은 조합 문서 3건(`…_261130`, `…_261130_2`, `…_261130_3`) 중 `_2`·`_3` 을 재상신하면 `_4`·`_5` 가 됐다.
  - 원인: 화면은 번호 없는 기본 제목을 보내고, `perform_update` → `_unique_title(base, exclude_id=자기)` 가 자기를 뺀 다른 문서 번호의 최댓값 + 1 로
    다시 매겼다(자기 번호 `_2` 를 유지하지 못함). 재현 테스트 출력: `T_2 문서를 기본 제목 T 로 PATCH → T_4`.
  - 수정(`views.py`): `_unique_title(..., current_title=)` — 지금 제목이 기본 제목 그대로이거나 `기본 제목_N` 이고 다른 문서가 쓰지 않으면 그대로 둔다.
    `perform_update` 만 현재 제목을 넘긴다. 신규 작성(`perform_create`)·기본 제목이 바뀐 경우(날짜·조합 변경)는 기존 규칙 그대로.
- **테스트**:
  - 프론트 `reloadLatestLayer.test.tsx`: 기존 '확정 풀림' 테스트를 새 동작으로 바꾸고(J — 이동·깜빡임·전용 토스트·표 유지) O 이동 / 참조 요청서 미사용 문서는 이동 없음 /
    조회 실패는 이동·해제 없음 3건 추가. 변경 전 `index.tsx` 로는 J·O 이동 2건이 실패함을 확인.
  - 백엔드 `UniqueTitleKeepOnUpdateTest`(5건 — 번호 유지 / 기본 제목 유지 / 기본 제목 변경 / 바뀐 기본 제목이 이미 있으면 다음 번호 / 신규 작성은 기존대로 번호).
    변경 전 `views.py` 로는 번호 유지 테스트가 실패함을 확인.
  - 결과: 프론트 76 suites / 868건 통과, `tsc --noEmit` 에러 0, 백엔드 `manage.py test api` 1147건 OK.
  - 결재 케이스 러너: 결재 액션·경로 판정·결재 화면을 바꾸지 않아 돌리지 않았다(제목 저장은 문서 수정 API 경로).
  - 실제 앱(로컬 sqlite + `AUTH_MODE=dev` + dev 빌드 + Playwright): 3구역 자동 반려 문서 → 수정·재상신 → STEP3 불러오기 확인 → 0.45초 뒤 STEP1 참조 요청서 블록에
    `field-error-flash` 확인(2.6초 뒤 제거) + 새 토스트 → 변경후 PP 수정 → 확정 성공. 제목: 반려 문서 2건을 기본 제목으로 PATCH → `_4`·`_5` 유지.
- **수동 검증 시나리오**(개발환경):
  1. [결재 현황 → 참조 요청서(변경전/변경후)를 확정해 둔 반려 문서 → '수정·재상신' → '다음'으로 STEP3] → ['↻ 최신값 다시 불러오기' → '확인']
     → [기대: 바로 STEP1 로 이동, 참조 요청서 블록이 빨간 박스로 1.5초 깜빡이고 사라짐, 토스트 "…아래 표를 수정하고 다시 확정하세요." 실패 신호: STEP3 에 머묾 / "STEP1에서 다시 확정하세요" 토스트.]
  2. [STEP4 O-ayer 에서 같은 버튼 → '확인'] → [기대: 1 과 같이 STEP1 로 이동.]
  3. [참조 요청서를 쓰지 않는 문서(상세 목적 없음)에서 불러오기] → [기대: STEP3/4 에 그대로 머문다.]
  4. [변경후 칸(빨간 테두리)을 새 값으로 고치고 '✔ 확정'] → [기대: "참조 요청서 내용을 확정했습니다."]
  5. [같은 날 같은 라인·조합법·제품·조리법으로 문서 3건(제목 `…_YYMMDD`, `_2`, `_3`) → `_2` 문서를 반려 후 수정·재상신] → [기대: 제목이 `_2` 그대로. 실패 신호: `_4`.]

### 기능 추가 (2026-11-30 — STEP1 '고객/업체명 · 모델명 · 요구 사항' 줄: 자유 입력 '모델명' 추가)

- **의도(사용자)**: 고객사 쪽 모델명을 적을 칸이 필요하다. 상단 필수 칸 '제품 이름'(`partid_selection`)과 헷갈리지 않게 라벨은 **'모델명'**,
  값은 **자유 입력**이다.
- **변경**: STEP1 4번째 줄(`data-tour="customer-vendor"`)을 `고객/업체명(flex 1) · 모델명(flex 1) · 요구 사항(flex 2)` = **1/4 · 1/4 · 1/2** 로 바꿨다.
  - 필드: `detail.model_name: string`(`DetailFormState`), 초기값 `INITIAL_DETAIL.model_name = ''`. 입력 칸은 `name="model_name"` + 공통
    `handleDetailChange`, 비활성 조건은 고객/업체명과 같은 `!canSelectPurpose`. 필수 아님(검증 없음).
  - 저장 위치: `additional_notes.detail` JSON — **DB 컬럼·마이그레이션·백엔드 변경 없음**(백엔드는 `customer_name` 도 직접 다루지 않는다).
  - 편집 로드(`index.tsx` `setDetail({...parsed.detail, ...})`): '모델명' 도입 전 문서는 값이 없으므로 `model_name ?? ''` 로 백필한다(입력 칸 controlled 유지).
  - Only MAP / MAP 삭제 / ADI CD 변경 초기화: 고객/업체명과 같이 **초기화 대상이 아니다**(초기화 로직이 이 필드를 건드리지 않는다).
- **표시(고객/업체명과 동일 범위 — 사용자 결정)**:
  - 상세 보기(`PagedDetailView` '기본 정보' 카드): 고객/업체명 · **모델명** · 요구 사항 칩을 1 : 1 : 2 로 표시. 값이 있을 때만 칩이 나오고,
    고객/업체명만 있으면 종전처럼 전체 폭·가운데 정렬. 회차 간 변경 시 빨간 테두리 + '이력 확인'(`fieldKey="model_name"`).
  - '모든 이력 확인'(`allHistSpecs.detail`): 고객/업체명 다음에 `request.model_name` 항목.
  - 엑셀 export(`utils/detailExport.ts` '의뢰 상세(텍스트)' 블록): 고객/업체명 다음 줄(값이 있을 때만). 이미지 시트는 화면 캡처라 자동 반영.
  - 가이드 투어 샘플(`makeTourDetail`): `model_name: '샘플 모델'` — 투어(`/request?embed=tour`, `/approval?embed=tour`)에서도 칸·칩이 채워져 보인다.
- **i18n(ko/en 동시 1개)**: `request.model_name` = '모델명' / 'Model Name'.
- **가이드 기능 키**: 새로 추가하지 않음 — 같은 줄의 기존 `step1_customer_vendor` 배지(고객/업체명 라벨 옆)를 공유한다(사용자 결정, 규칙 L).
- **후속(2026-11-30, 사용자 승인)**: 단계 가이드 투어 문구 `guide.tour.step.groups.s1g7.desc`(ko/en)를
  "고객사(업체)명, 모델명, 요구 사항을 입력합니다." / "Enter the customer (vendor) name, model name, and requirements." 로 바꿨다(제목은 그대로).
  실제 앱에서 STEP1 '영상 가이드' → 8/8 단계에 새 문구가 나오는 것을 확인.
- **바뀌지 않은 것(요청 범위 밖)**: 케이스 러너 payload(`scripts/approval_cases/payload.py`), 결재 알림 메일(원래 고객/업체명도 미포함), R 생략 판정 비교 필드(원래 고객/업체명도 비대상).
- **검증 (2026-11-30, 원격 세션 — sqlite + `AUTH_MODE=dev` + dev 빌드 정적 서빙)**:
  - `npx tsc --noEmit` 0건(변경 전 0건), 프론트 75 suites / 853건 통과, 백엔드 `manage.py test api` 1122건 OK.
  - Playwright 실측(1440px): 세 칸 폭 338 / 338 / 675px. API 로 만든 임시저장 문서를 '수정' 모드로 열어 — 모델명 있는 문서는 값 표시,
    도입 전 문서는 빈 칸 → 입력 후 임시저장하면 `additional_notes.detail.model_name` 에 저장됨. 이력 있는 문서에서 모델명 변경(OLD-1 → NEW-2)은
    칩 빨간 테두리 + '모든 이력 확인' 행으로 나오고, 이전 회차에 키가 없고 현재 빈 값인 문서는 '변경 없음'(거짓 변경 없음).
    export(기본·전체) xlsx 에 '고객/업체명 → 모델명 → 요구 사항' 순서로 들어간 것을 파일을 열어 확인.
- **수동 검증**:
  1. [의뢰서 작성 → STEP1] → [라인·조합법·제품 이름·조리법 선택] → [기대: '고객/업체명 · 모델명 · 요구 사항' 이 한 줄에 1/4 · 1/4 · 1/2 폭, 모델명에 자유 입력 가능]
     → [실패 신호: 모델명 칸이 없거나 폭이 같지 않음, 라인 선택 전인데 모델명만 입력 가능]
  2. [모델명 입력 → 임시저장 → 결재 현황 '임시저장' 탭 → 행 클릭] → [기대: '기본 정보' 카드에 모델명 칩]
  3. [반려 문서를 '수정·재상신'으로 모델명만 바꿔 재상신 → 상세 보기] → [기대: 모델명 칩 빨간 테두리 + '이력 확인', '모든 이력 확인'에 변경 전/후]
  4. [모델명 도입 전에 만든 문서를 '수정·재상신'으로 열기] → [기대: 모델명 빈 칸, 아무것도 안 바꿨으면 모델명이 '변경'으로 잡히지 않음]
  5. [상세 보기 'export'] → [기대: 엑셀 '의뢰 상세' 텍스트에 고객/업체명 다음 줄 '모델명']

### 기능 변경 (2026-11-28 — '자동 미진행' 키워드와 공유 필터를 '다음'·'상신' 한 번에 함께 적용)

- **의도(사용자)**: 같은 표에 '자동 미진행' 키워드 행과 공유 필터 행이 함께 있으면 '다음'을 여러 번 눌러야 했고, 누를 때마다 일부만
  적용된 것처럼 보였다(수정 전 실행 결과: '다음' 1회 → 키워드 행만, 2회 → 공유 필터 행, 3회 → STEP4 로 이동). 한 번에 적용돼야 한다.
- **변경**: `index.tsx` 의 `applyNpKeyword`·`applySharedFilters` 를 **`applyNpRules(table)`** 하나로 합쳤다. 키워드 행과 공유 필터 행을
  함께 구해(둘 다 걸리는 행은 키워드 쪽으로 한 번만 셈) 한 번에 ST 'X' + 요청 기준 '미진행' 으로 바꾸고, bb 매핑 해제·빨간 박스도 한 번에 한다.
  `goToStep`('다음')과 `handleSubmitClick`('상신')이 이 함수를 한 번만 부른다. 결과: '다음' 1회 → 둘 다 적용·머묾, 2회 → 다음 단계.
- **바뀌지 않은 것**: '차용' 자동 변경은 종전처럼 그 **다음**에 따로 확인·정지한다(사용자 선택 범위). 서버 검증(`_validate_np_keyword_rows`·
  `_validate_layer_filter_rows`), J/O 결재 건너뛰기(Case V — 키워드 행만 인정), 잠금·예외(MASTER·가이드 투어)는 그대로다.
- **토스트(사용자 결정 — 1개)**: 둘 다 적용되면 새 문구 `request.toast_np_shared_applied`(`{{table}}`·`{{npCount}}`·`{{sharedCount}}`) 1개만 띄운다.
  한쪽만 적용되면 종전 문구(`request.toast_np_keyword_applied` / `request.toast_shared_filter_applied`)를 그대로 쓴다.
- **i18n(ko/en 동시 1개)**: `request.toast_np_shared_applied`.
- **가이드 기능 키**: 추가하지 않음(새 입력 항목 아님 — 규칙 L 대상 아님).
- **테스트**: `sharedFilterAutoApply.test.tsx` 2건 추가 — 키워드 행+공유 필터 행이 '다음' 1회에 함께 바뀌고 빨간 박스·토스트 1개·bb 매핑 해제·
  다시 '다음'이면 STEP4(수정 전 코드에서 실패 확인), 둘 다 걸리는 행은 키워드로 한 번만 셈. 상신 경로는 같은 함수를 부르는 것을 코드로만 확인했다
  (작성 화면에서 STEP3 을 거치지 않고 상신 단계에 도달하는 테스트 하네스가 없다).
- **수동 검증**:
  1. [`.env.dev` 에 `JAYER_AUTO_NP_SD_KEYWORDS` 가 있고(예: DUMMY), 결재 현황 → J-ayer 정보 탭 '필터 관리'에 다른 SD 문구(예: GATE)로 공유 필터가 있는 상태]
  2. [의뢰서 작성 → STEP3 J-ayer 표에 SD 가 DUMMY 인 행과 GATE 인 행을 모두 둔다(ST O·신규) → '다음' 1회]
     → [기대: STEP3 에 머물고 두 행이 **함께** ST X·미진행 + 빨간 박스, 경고 토스트 1개("…키워드가 포함된 1개 행과 공유 필터에 해당하는 1개 행을…")]
     → [실패 신호: 한 행만 바뀌거나 토스트가 2개]
  3. ['다음' 1회 더] → [기대: STEP4 로 이동]

### 기능 추가 (2026-11-28 — '다음'·'상신' 자동 변경으로 바뀐 J/O 행을 빨간 박스로 잠깐 강조)

- **의도(사용자)**: 자동으로 바뀌는 행을 작성자가 바로 알아볼 수 있어야 한다. 자동 변경되는 것은 모두 같은 표시를 원한다.
- **대상**: STEP3(J)·STEP4(O) '다음'·'상신' 때의 세 자동 변경 — '자동 미진행' 키워드(2026-11-16), 공유 필터(2026-11-27), '차용'(2026-11-12).
  바뀐 행 **전체**에 빨간 테두리 + 옅은 빨간 배경을 주고 약 **1.5초**에 걸쳐 사라진다(기존 검증 오류 강조 `field-error-flash` 와 같은 색·길이).
  '차용'의 요청 기준 칸 주황 강조(`data-auto-borrow`)는 그대로 유지된다(별개).
- **구현**: `index.tsx` `flashAutoChangedRows(table, ids)` 가 적용 함수(`applyNpKeyword`·`applySharedFilters` — 2026-11-28 `applyNpRules` 로 통합 — ·`applyAutoBorrow`)에서 바뀐 행 id 를
  기억했다가 `AUTO_CHANGE_FLASH_MS`(1600ms, `constants.ts`) 뒤 비운다. `Step2`(J)·`Step3`(O) 표의 `<tr>` 에 `AUTO_CHANGE_FLASH_CLASS`
  (`row-auto-change-flash`, `global.css` 애니메이션)를 붙인다. 결재 현황 화면은 대상이 아니다(사용자 결정).
- **같은 날 함께 바꾼 것**: 결재 현황 공유 필터 저장·미리보기가 그 표의 공유 필터 **전체**를 한 번에 적용한다(`docs/APPROVAL.md` §12-3).
- **i18n**: 새 문구 없음(표시 효과). 공유 필터 미리보기·결과 토스트 문구만 "공유 필터 전체"로 수정(ko/en).
- **가이드 기능 키**: 추가하지 않음(표시 효과일 뿐 새 입력 항목이 아님).
- **테스트**: `sharedFilterAutoApply.test.tsx`(붙었다 사라짐), `npKeywordAutoApply.test.tsx`·`autoBorrowByProductName.test.tsx`(바뀐 행에만 붙음).

### 기능 변경 (2026-11-27 — J/O 공유 필터를 '항상 자동 적용'으로 전환: 작성 시 ST X·미진행 자동 변경·잠금 + 진행 중 의뢰서 일괄 적용)

- **의도(사용자)**: A·B·C 같은 공유 필터는 항상 적용할 규칙인데, 결재 현황에서 요청서마다 필터 버튼을 눌러 적용할 필요가 없다.
  의뢰서 작성 때부터 적용되고, 결재 현황에서 D 를 추가하면 진행 중 요청서에도 바로 반영돼야 한다.
- **작성 화면**: STEP3(J)·STEP4(O) '다음'·'상신' 때 공유 필터(서버 `LayerFilterSet`)에 걸리는 행을 **ST 'X' + 요청 기준 '미진행'**으로
  바꾸고(제품 이름·STEP·ID 비움, J 는 bb 매핑 해제) ST·요청 기준을 잠근다. '자동 미진행' 키워드(2026-11-16)와 같은 방식·같은 예외
  (MASTER·가이드 투어)이며, 키워드 확인 바로 다음·'차용' 자동 변경 전에 확인한다. 서버도 상신 4곳에서 검증한다(MASTER 통과).
- **요청 기준을 '미진행'으로 채우는 이유(사용자 결정)**: 2026-11-06 규칙상 X 행도 요청 기준이 필수라, 비워 두면 작성자가 행마다 골라야
  '다음'으로 갈 수 있다. 부수효과로 이 행들은 '변경 감지' 비교에서 빠진다(미진행 제외 규칙).
  **(2026-12-22)** 단 J 공유 필터에 걸리는 J 표 행은 J 표의 다른 행이 같은 layerid 를 ST O 계열로 진행하면 비교 대상이다(위 2026-12-22 절). O 표는 늘 빠진다.
- **진행 중 의뢰서**: 결재 현황 '필터 관리'에서 추가·수정 저장 시 미리보기 확인창 → '저장 및 적용'으로 결재가 진행 중(상신됨·검토중·중단)이고
  그 팀이 아직 합의하지 않은 의뢰서 전부에 일괄 적용. **임시저장·반려 문서는 건드리지 않는다**(같은 날 후속 사용자 결정 — 재상신 때 작성 화면·
  서버 검증이 적용). 삭제는 되돌리지 않는다. 문서별 적용·초기화 버튼과 API 는 삭제했고, 결재 현황 툴바에는 저장된 필터 이름 칩(표시 전용)과
  '필터 관리' 버튼이 있다.
- **개인 필터**(버튼 적용)는 그대로다. 저장 위치는 2026-11-28 부터 서버(본인만, 아래 "개인 필터 서버 저장" 절)다.
- 규칙·API·대상 문서·테스트 전체는 `docs/APPROVAL.md` **§12**.
- **i18n(ko/en 동시)**: `request.toast_shared_filter_applied`·`shared_filter_locked_title`·`shared_filter_locked`·`toast_shared_filter_load_error`,
  `approval.layer_filter_manage_notice`·`layer_filter_applied_toast`·`layer_filter_preview_{title,message,empty,confirm_btn,col_title,col_status,col_rows}`.
  미사용이 된 `approval.layer_filter_reset_confirm` 삭제(`layer_filter_reset_btn` 은 색상 적용 초기화가 계속 쓴다).
- **가이드 기능 키**: 추가하지 않는다(사용자 결정) — 대신 필터 관리 창에 자동 적용 안내 문구를 넣었다.
- **테스트**: `RequestPage/sharedFilterAutoApply.test.tsx`(5), `backend/api/tests.py` `LayerFilterSetTest`·`LayerFilterSubmitValidationTest`.

### 기능 추가 (2026-11-22 — 임시저장 문서 60일 자동 삭제 + 저장 안내 문구 + 20분 자동저장 안내 모달)

- **자동 삭제(백엔드)**: 마지막 임시저장 후 60일이 지난 임시저장(`draft`) 문서를 매일 03:00 스케줄러 잡
  `delete_stale_drafts` 가 삭제한다. 기준·대상·로그·개발환경 실행 등 상세는 `docs/SCHEDULER.md` '등록 잡' 표.
  - 사용자 결정: 기간은 **60일 고정**(달력 2개월 아님), **사전·사후 알림 메일 없음**, 배포 후 첫 실행 때 **이미 60일 지난 문서도 바로 삭제**,
    개발 환경에서도 실행.
  - '마지막 임시저장' = `updated_at`. 수동 임시저장·20분 자동저장 때 갱신되고, '그룹 지정' 변경으로는 늘어나지 않는다.
- **③ 수동 임시저장 완료 토스트**: `request.save_success` 뒤에 새 키 `request.draft_retention_notice`
  ("마지막 임시저장일로부터 2개월(60일)이 지나면 자동 삭제됩니다.")를 이어 붙여 보여준다.
- **④ 20분 무조작 자동저장**: 파란 info 토스트 대신 화면 가운데 `Modal`(size sm)로 안내한다 — 제목 `request.auto_save_notice_title`
  ("자동 임시저장"), 본문 `request.auto_save_success` + `request.draft_retention_notice`, 버튼 `common.confirm`. 자동저장 실패는 종전대로 표시하지 않는다.
  상태 `autoSaveNoticeOpen`(`RequestPage/index.tsx`).
- **i18n**: `request.auto_save_notice_title`, `request.draft_retention_notice` (ko/en 동시 추가). 가이드 기능 키는 추가하지 않음(사용자 결정).
- **테스트**: 백엔드 `api/tests.py::StaleDraftCleanupTest`(7건 — 61일 draft 삭제 / 59일 유지 / 오래된 반려·중단·진행 중·승인 유지 / 보존 기간 60 /
  그룹 지정은 기한을 늘리지 않음 / 임시저장 PATCH 는 기한을 늘림 / 전체·메일 전용 스케줄러 모두 03:00 등록).
  프론트 `RequestPage/draftSaveNotice.test.tsx`(2건 — 토스트 문구 / 20분 무조작 시 모달 표시·'확인'으로 닫힘, 수정 전 코드에서는 둘 다 실패 확인).
- **실제 앱 확인 (2026-11-22, 로컬 sqlite + dev 로그인)**: 토스트·모달 스크린샷 확인. 로컬 DB 에 61일/59일 전 임시저장과 200일 전 반려 문서를 만들고
  `delete_stale_drafts()` 를 실행 → 61일 임시저장만 삭제(1건). `start_mail_only()` 기동 시 `delete_stale_drafts` 다음 실행이 다음날 03:00(KST)으로 등록됨.
- **수동 검증**:
  1. [의뢰서 작성(또는 임시저장 문서 열기) → 하단 '💾 임시저장'] → [기대: 오른쪽 위 초록 토스트 "임시저장되었습니다. 마지막 임시저장일로부터 2개월(60일)이 지나면 자동 삭제됩니다."]
  2. [라인·조합법·제품 이름·조리법을 채운 편집 화면에서 20분 동안 마우스·키보드 조작 없이 두기] → [기대: 화면 가운데 '자동 임시저장' 모달(두 문장 + '확인'). '확인'을 누르면 닫힘. 실패 신호: 오른쪽 위 파란 토스트만 뜸]
  3. (개발 서버) [scheduler 컨테이너 로그] → [기대: 기동 로그에 "매일 03:00 오래된 임시저장 자동 삭제". 03:00 이후 대상이 있으면 `[DELETE_STALE_DRAFT]` 로그]
- **주의**: 삭제는 복구할 수 없다. 운영 배포 직후 첫 03:00 에 60일이 지난 임시저장이 한꺼번에 지워진다. 개발 DB 는 운영 복사본이라 개발에서도 같은 문서가 지워진다.

### 버그 수정 (2026-11-22 — 임시저장·자동저장이 반려·중단·진행 중 문서의 변경 이력(history)을 지우던 문제)

- **증상**: 반려·중단·진행 중 문서를 `/request` 편집 화면에서 '💾 임시저장'(또는 20분 무조작 자동저장)하면
  `additional_notes.history` 가 빈 배열로 저장됐다. 같은 화면에서 곧바로 재상신하면 불러온 이력(`prevParsedRef`)으로
  다시 채워져 드러나지 않았지만, 임시저장 후 화면을 나갔다 다시 열면 이전 회차 스냅샷이 **영구 삭제**됐다
  (상세보기 '이력 확인'·'모든 이력 확인'이 사라짐).
- **원인**: `buildEnrichedForm` 이 재상신(`shouldAddHistory=true`)이 아니면 `history = []` 로 시작했다.
  백엔드는 `additional_notes` 를 통째로 덮어쓰고 history 를 따로 보존하지 않는다.
- **변경**: `buildEnrichedForm` 의 history 시작값을 불러온 이력(`prevParsedRef.current?.history ?? []`)으로 바꿨다.
  재상신은 종전대로 그 뒤에 스냅샷 1건을 추가한다. 신규 작성 문서는 불러온 값이 없어 종전대로 `[]` 다.
  백엔드·API·i18n 변경 없음.
- **테스트**: `frontend/src/pages/RequestPage/draftHistoryPreserve.test.tsx`(2건 — 반려/중단 문서 임시저장 시 history 2건 유지).
  수정 전 코드에서는 2건 모두 실패, 수정 후 통과를 확인했다. 전체 프론트 68 suites / 804건, 백엔드 `manage.py test api` 1046건 통과, tsc 에러 0.
- **실제 앱 확인 (2026-11-22, 로컬 sqlite + dev 로그인)**: 이력 2건이 든 반려 문서를 '수정·재상신' → 임시저장 →
  다시 열었을 때 수정 전에는 '재상신 이력이 없어 비교할 이전 회차가 없습니다.', 수정 후에는 2회차 이력이 그대로 보였다.
- **수동 검증**:
  1. [결재 현황 → '반려' 탭 → 재상신 이력이 있는(상세보기에 빨간 '이력 확인'이 보이는) 문서 클릭] → [기대: '모든 이력 확인'에 회차별 이력]
  2. ['수정·재상신' → 아무것도 바꾸지 않고 '💾 임시저장'] → [기대: "임시저장되었습니다." 토스트]
  3. [결재 현황으로 돌아가 같은 문서 다시 열기 → '모든 이력 확인'] → [기대: 1과 같은 이력이 그대로. 실패 신호: "재상신 이력이 없어 비교할 이전 회차가 없습니다."]
  4. [중단 문서도 '수정 후 재개' 화면에서 1~3 반복] → [기대: 동일]

### 설정 추가 (2026-12-07 — 상세 '공정' 탭 적용된 Map Option 키워드 `APPLIED_MAP_OPTION_KEYWORDS`)

- **용도**: 의뢰서 화면은 바뀌지 않는다. 3구역이 열릴 때 MapName.AAA5 를 이 규칙으로 읽어 상세 보기 '공정' 탭에 Map Option 처럼 보여준다.
- **형식(.env, backend 재시작 필요)**: `APPLIED_MAP_OPTION_KEYWORDS=XYZ:3,ABC:5` — 키워드 하나에 번호(1~11) 하나, 대소문자 무관,
  AAA5 를 `|` 로 나눈 값과 **정확히 같을 때만** 매칭. 비우면 매칭 없음. 이미 기록된 회차의 DB 값은 바꾸지 않지만, 화면은 (2026-12-09) 지금 규칙으로 다시 매칭해 보여준다(아래).
- **(2026-12-08) AAA8 도 같은 규칙으로 매칭**: MapName 에 `AAA7`·`AAA8`(숫자, 빈 값 가능)을 추가했다(마이그레이션 `0072` 에 포함).
  AAA8(값 1개)이 키워드와 같으면 그 번호를 AAA5 매칭 결과와 **합집합**으로 보여준다. AAA8 은 숫자로 비교한다(`03` = `3` = `3.0`).
  AAA7 은 동기화·저장만 하고 쓰는 곳이 없다. 별도 환경변수는 없다 — `APPLIED_MAP_OPTION_KEYWORDS` 하나를 AAA5·AAA8 에 함께 쓴다.
- **(2026-12-09) 값을 바꾸면 기존 요청서 화면에도 반영된다**: 공정 탭은 기록해 둔 AAA5·AAA8 원본을 **지금 이 규칙으로 다시 매칭**해 보여준다
  (export·'모든 이력 확인' 포함, DB 기록은 그대로). 키워드를 추가하면 기존 요청서에도 그 번호가 붙고, 지우면 빠진다(backend 재시작 후).
  공정 탭 안내 문구 '<번호들> 옵션의 적용 여부를 보여줍니다'도 이 규칙의 번호를 나열한다(비우면 '확인 대상 옵션이 등록되지 않았습니다').
- 동작·저장·화면 상세는 `docs/APPROVAL.md` "(2026-12-07 후속) 공정 탭 적용된 Map Option". (처음 이름 `MAP_TYPE_OPTION_KEYWORDS` 는 MAP 목적과 헷갈려 바꿨다.)

### 기능 추가 (2026-11-16 — J/O-ayer '자동 미진행' 키워드: SD·PP 키워드 행을 ST X·미진행으로 자동 변경·잠금 + 전부 그런 표는 J/O 결재 건너뜀)

- **의도(사용자)**: 작성자가 검토할 필요 없는 행(특정 SD·PP 문구가 든 행)을 X·미진행으로 바꾸지 않고 상신하는 일이 잦다.
  또 J(또는 O) 표가 전부 그런 행이면 그 팀의 결재를 진행할 이유가 없다.
- **설정(.env, 쉼표 구분, 비우면 기능 꺼짐 — backend 재시작 필요)**: `JAYER_AUTO_NP_SD_KEYWORDS`·`JAYER_AUTO_NP_PP_KEYWORDS`
  (Jayer 표) / `OAYER_AUTO_NP_SD_KEYWORDS`·`OAYER_AUTO_NP_PP_KEYWORDS`(Oayer 표). `settings/base.py` `LAYER_NP_KEYWORDS` 로 읽고,
  화면은 신규 API **`GET /api/form-options/layer-np-keywords/`** → `{jayer: {sd, pp}, oayer: {sd, pp}}` 로 받는다.
  `.env.example`·`.env.dev.example` 에 항목을 추가했다(`.env`·`.env.dev` 는 직접 값을 넣어야 한다).
- **판정**: SD 또는 PP 가 그 표의 키워드 중 하나를 **포함**(대소문자 무관·부분 일치) — `helpers.ts` `matchesNpKeyword`
  (백엔드 `RequestDocument.matches_np_keyword` 와 같은 규칙). SP 는 보지 않는다. **표마다 자기 키워드만** 적용하고 반대편 표로
  전파하지 않는다(사용자 결정).
- **자동 변경(`index.tsx` `applyNpKeyword` → 2026-11-28 공유 필터와 함께 `applyNpRules` 로 통합, 아래 2026-11-28 항목)**: STEP3(J)·STEP4(O)에서 '다음'을 누를 때, 그리고 '상신'을 누를 때(STEP5 에서 시작한
  임시저장 문서 대비) 키워드 행 중 아직 X·미진행이 아닌 행을 **ST 'X' + 요청 기준 '미진행'**으로 바꾼다. ST X 로 바꿀 때와 같이
  제품 이름·STEP(J 는 ID 도)을 비우고 J 는 bb 매핑을 푼다. 바꾼 행이 있으면 경고 토스트(`request.toast_np_keyword_applied`)를
  띄우고 그 단계에 머문다(상신이면 그 표의 단계로 이동) — 2026-11-12 '차용' 자동 변경과 같은 방식이며, 그보다 **먼저** 확인한다.
- **잠금**: 키워드 행이면서 이미 X·미진행인 행(`isNpLocked`)은 ST·요청 기준을 바꿀 수 없다 — 칸 비활성 + 이유 툴팁
  (`request.np_keyword_locked_title`), 직접 입력 시 토스트(`request.np_keyword_locked`), 붙여넣기·Delete(`isJayer/OayerCellLocked`),
  ST·요청 기준 일괄 버튼(`isBulkTarget`)에서 건너뛴다. 반대편 표 전파는 원래 '미진행' 행을 대상·근거에서 빼므로(`soleStSyncRowByLayerid`·
  `soleParticipantByLayerid`) 따로 막지 않았다. 필터 적용은 이미 X 인 행을 건너뛴다.
- **예외**: **MASTER**(사용자 결정 — 'MASTER 가 누를 때만 예외')와 가이드 투어 미리보기는 자동 변경·잠금 대상이 아니다. MASTER 가 바꿔 둔
  값은 다른 사람이 '다음'·'상신'을 누르면 다시 X·미진행으로 바뀐다. '이력 바로 등록'은 MASTER 전용이라 영향이 없다.
- **서버**: 상신·재상신·의뢰자 재상신·이력 바로 등록에서 키워드 행이 X·미진행이 아니면 400(`_validate_np_keyword_rows`, MASTER 호출은 통과).
  키워드 조회가 실패해 화면이 자동 변경을 못 했을 때도 이 검증이 막는다.
- **J/O 결재 건너뛰기**: 표가 전부 키워드 X·미진행 행이거나 0행이면, 3구역을 열 때 **마스터 DB 와 다시 대조**한 뒤 J(또는 O) 단계를
  만들지 않는다. 규칙 전체는 `docs/APPROVAL.md` **"Case V"**.
  **(2026-12-17) O 는 건너뛰지 않는다** — O 표가 0행이거나 전부 키워드 행이어도 O팀 합의를 받는다(사용자 결정). 작성 화면의
  O 키워드 행 자동 X·미진행 변경·잠금은 그대로다.
- **조회 실패를 0건과 구분(같은 작업 — 사용자 결정)**: `form-options/job-file-layer/`·`ovl-layer/` 가 조회 예외 시 200 `{'options': []}`
  대신 **502** `{'options': [], 'error': ...}` 를 돌려준다(예외 원문은 계속 싣지 않는다). 화면은 기존 `catch` 로
  `request.toast_job/ovl_auto_fill_error` 토스트를 띄우고 **표를 그대로 둔다**(예전엔 '데이터 없음' 경고 + 표 비움 → 0행 상신 위험).
  조회 성공 0건은 종전대로 200 빈 목록.
- **i18n(ko/en 동시 3개)**: `request.toast_np_keyword_applied`, `request.np_keyword_locked_title`, `request.np_keyword_locked`.
- **가이드 기능 키**: 새 입력 항목이 없어 추가하지 않았다(규칙 L 대상 아님).
- **참조 요청서 '없음'과의 충돌(사용자 결정 2026-11-16 — 그대로 둔다)**: 키워드 행을 '변경후' 행으로 적으면 '확정'(ST O) 뒤 '다음'이 다시 X·미진행으로
  바꿔 상신이 `_validate_ref_doc_st` 에 막힌다. 키워드 행을 layer 추가 대상으로 적는 것 자체가 모순이라 의도와 맞다 — `docs/APPROVAL.md` Case V.
- **테스트**: `RequestPage/npKeywordAutoApply.test.tsx`(4), `components/PagedDetailView.jSkipRoute.test.tsx`(2),
  `backend/api/tests.py` `LayerNpKeywordModelTest`·`LayerNpSkipIntegrationTest`·`LayerNpKeywordsApiTest`,
  `FormOptionsAuthTest.test_jo_layer_lookup_failure_is_502_without_exception_detail`·`test_jo_layer_no_data_is_still_200_empty`.

### 기능 변경 (2026-11-13 — '숫자 확인 값 ↔ AAA4 자동 반려'를 2구역 결재 단계 System R 로 대체, '숫자 불일치' 배지 삭제)

- **의도(사용자)**: 2구역에 R 과 병렬로 시스템이 MAP 정보를 검증하는 결재 경로(System R)를 두고, 맞으면 합의·안 맞으면 반려한다.
  AAA4 도 MAP 정보를 검증하는 값이므로 구역 무관 자동 반려 대신 System R 이 반려한다. 검증 항목은 MAP 정보의 다른 내용으로 늘어날
  예정이라 반려 의견·메일 문구를 'System R 검증' 단위로 일반화했다. '숫자 불일치' 배지는 필요 없다(사용자 결정).
- **바뀐 것**: 아래 두 2026-11-12 항목의 자동 반려(`num_check_reject.py`)·배지(`num_check_auto_rejected`·`isNumCheckMismatchVisible`·
  목적 필터 '숫자 불일치'·`.badge-num-check-mismatch`·i18n `approval.num_check_mismatch_badge*`)는 **삭제**됐다.
  판정 로직은 `backend/api/system_r.py` 로 옮겨 RS 단계의 합의/반려로만 남는다. 제품 이름 행이 없거나 AAA4 가 비어 있으면
  (예전엔 '반려 안 함') 이제 **RS 가 대기**하며 다음 동기화에 다시 판정한다.
- **MAP 이름 캐시·map-info AAA4 응답은 그대로**다(아래 2026-11-12 항목의 'AAA4 데이터').
- 규칙·화면·메일·수동 검증: `docs/APPROVAL.md` **"System R (2026-11-13)"** 절.

### 기능 추가 (2026-11-12 후속 — 결재 현황 '숫자 불일치' 배지: 숫자 확인 자동 반려를 '변경 감지'와 분리)

> ⚠️ **2026-11-13 삭제** — 배지·필드·필터 옵션 모두 제거했다(위 2026-11-13 항목). 아래는 이력으로만 남긴다.

- **문제**: 결재 중 '변경 감지'가 떠 있던 문서가 숫자 확인 불일치로 자동 반려되면, 배지 판정
  (`serializers.is_layer_drift_auto_rejected`)이 반려 의견의 `[자동반려]` 머리말만 봐서 반려 후에도 '변경 감지' 배지가 남았다
  → 반려 원인을 마스터 DB 변경으로 오해할 수 있었다(로컬 앱 재현·스크린샷 확인).
- **변경**
  - 백엔드: `is_layer_drift_auto_rejected` 에서 숫자 확인 반려 의견 제외, `is_num_check_auto_rejected` + 응답 필드
    `num_check_auto_rejected`(목록·상세) 신설. 최신 회차 반려 의견 조회는 `_latest_round_rejected_comments` 로 공용화.
  - 프론트: `RequestDocument.num_check_auto_rejected?`, `approvalTable.ts` `isNumCheckMismatchVisible`·`NUM_CHECK_MISMATCH_FILTER_OPTION`,
    `ApprovalPage.tsx` 목록 '목적' 칸 주황 배지(`.badge-num-check-mismatch`, 누르지 않음·툴팁) + 목적 필터·나만의 필터 가상 옵션 '숫자 불일치'.
  - i18n(ko/en 동시): `approval.num_check_mismatch_badge`("숫자 불일치"/"Number mismatch"), `approval.num_check_mismatch_badge_tooltip`.
  - 상세 창·이력 조회에는 표시하지 않는다. 가이드 기능 키는 두지 않는다(사용자 결정).
- **테스트**: 백엔드 `NumCheckAaa4AutoRejectTest` 배지 4건, 프론트 `approvalTable.test.ts` 3건.
- **수동 검증**: `docs/APPROVAL.md` "숫자 확인 값 자동 반려" 절 7번.

### 기능 추가 (2026-11-12 — MAP 이름 캐시에 AAA4 추가 + '숫자 확인 값' ↔ AAA4 불일치 자동 반려)

> ⚠️ **2026-11-13 변경** — '자동 반려' 부분은 2구역 System R 단계 판정으로 대체됐다(위 2026-11-13 항목). AAA4 데이터 부분은 유효하다.

- **의도**: STEP2 '숫자 확인 값'(`'13 이상'` / `'9 이하'`)과 외부 DB 의 `AAA4` 값을 비교해, 맞지 않는 요청서를 자동 반려한다.
- **AAA4 데이터**
  - `scheduler.sync_form_options()` MAP 이름 쿼리(`X.Y`)에 `AAA4` 를 함께 조회·저장한다.
  - `MapName.AAA4`(`CharField(200)`, null 허용) 추가 — 마이그레이션 `0061_mapname_aaa4`. 기존 행은 다음 1시간 주기 동기화 전까지 `NULL`.
  - `GET /api/form-options/map-info/` 응답에 `AAA4` 추가(행 없음이면 `null`). **화면(StepMap 참고 칸)에는 표시하지 않는다.**
  - `types/index.ts` `MapInfo.AAA4?: string | null` — **선택 필드**라 기존 테스트 mock(`{AAA1, AAA2, AAA3}`)은 그대로 둔다.
- **자동 반려** — 규칙·반려 경로는 `docs/APPROVAL.md` "숫자 확인 값 자동 반려 (2026-11-12)" 절. 요약:
  - MAP 이름 동기화(1시간) 직후, 결재 진행 중(`submitted`·`under_review`·`pause`) + `num_check='해당 있음'` 문서를 **구역 무관** 판정, 불일치 **1회 확인 즉시** 반려.
  - AAA4 조회 키는 **STEP1 라인 + 제품(`partid_selection`)**(원본 위치/원본 제품이 아님 — 숫자 확인은 NEW 문서에서만 켜진다).
  - 판정 불가(행 없음·AAA4 빈값·숫자 아님·저장값 형식 다름)는 반려하지 않는다.
  - 반려 메일 안내 문구: "숫자 확인 값이 AAA4 값과 맞지 않아 의뢰서가 자동 반려되었습니다. 숫자 확인 값을 확인한 뒤 재상신해 주세요."
- **영향 파일**: `backend/api/scheduler.py`, `models.py`, `migrations/0061_mapname_aaa4.py`, `views.py`, `num_check_reject.py`(신규),
  `mailer.py`, `tests.py`, `frontend/src/types/index.ts`.
- **테스트**: `NumCheckAaa4AutoRejectTest`(16) · `MapInfoAaa4ResponseTest`(2) · `SyncFormOptionsNumCheckHookTest`(3).
- **확인하지 못한 것**: 소스 `X.Y` 에 `AAA4` 컬럼이 실제로 있는지(없으면 MAP 이름 동기화가 실패해 DCQ 동기화 실패 알림이 간다),
  `partid_selection` 값이 `api_mapname.partid` 와 매칭되는 형식인지(맞지 않으면 '행 없음'으로 반려가 일어나지 않는다).
- **수동 검증** — `docs/APPROVAL.md` 같은 절의 시나리오.
### 기능 추가 (2026-12-21 — J/O-ayer 제품 이름이 STEP1 제품 이름과 같으면 '다음'·'상신' 때 요청 기준을 '신규'로 자동 변경)

- **의도(사용자)**: 같은 제품인데 요청 기준을 `차용`으로 잘못 둔 채 상신하는 경우가 많다 → 아래 2026-11-12 '차용' 자동 변경의 반대 방향으로 `신규`로 바로잡는다.
- **판정 (`helpers.ts` `findAutoNewRowIds(rows, detail.partid_selection)`, J/O 공용 순수 함수)**:
  - 대상 = ST 가 O 계열(`O`/`O (D)`) **이고** 제품 이름이 STEP1 `제품 이름`과 **같고**(앞뒤 공백·대소문자 무시) 요청 기준이 아직 `신규`가 아닌 행
    (`차용` 또는 빈 칸 — 빈 칸도 대상: 사용자 결정). ST O 행의 요청 기준 선택지는 `신규`/`차용` 뿐이다.
  - 건드리지 않는 행: 제품 이름이 빈 행, 제품 이름이 STEP1 과 다른 행('차용' 판정 쪽), ST `X`·공란 행. STEP1 제품 이름이 비어 있으면 판정하지 않는다.
- **동작 (`index.tsx` `applyAutoBorrow`)**: 기존 '차용' 자동 변경 함수에서 `findAutoBorrowRowIds`·`findAutoNewRowIds` 를 함께 돌려
  한 번에 바꾼다(호출 위치 `goToStep`·`handleSubmitClick` 은 그대로 — 동작 규칙도 '차용'과 같다).
  - 바꾼 행이 있으면 그 단계에 머물고, 다시 `다음`을 누르면 진행한다. **잠그지 않는다** — `차용`으로 되돌려도 다음 `다음`에서 다시 `신규`가 된다.
  - 토스트는 방향별로 따로 띄운다(`신규` n개 / `차용` m개 — 사용자 결정 '차용과 똑같이').
  - 가이드 투어 미리보기(`?embed=tour`) 제외, `이력 바로 등록`에는 넣지 않음, J↔O 전파 없음 — 모두 '차용'과 같다.
- **강조 (`Step2.tsx`·`Step3.tsx`, prop `autoNewRowIds`)**: '차용'과 같은 주황 테두리·굵은 글씨, `title` 툴팁(`request.auto_new_cell_title`),
  `data-auto-new="true"`. 상태는 `autoNewJayerIds`·`autoNewOayerIds` 로 따로 두고 `clearAutoBorrowHighlight` 가 함께 비운다.
- **i18n(ko/en 동시)**: `request.toast_auto_new`(`{{table}}`·`{{count}}`), `request.auto_new_cell_title`.
- **가이드 기능 키**: 새 입력 항목이 아니라 추가하지 않음.
- **테스트**: `helpers.test.ts` `findAutoNewRowIds` 5건, `autoBorrowByProductName.test.tsx` 3건(STEP3 신규·차용 동시 변경·강조·토스트 → 두 번째 진행,
  '차용' 되돌림 후 재변경, STEP4 O 행 변경). `npx tsc --noEmit` 에러 0건, 프론트 92 suites / 1077건 통과. 백엔드 변경 없음, 결재 흐름 무관.
- **수동 검증 시나리오** (`http://localhost:10011`, 의뢰서 작성)
  1. [STEP1 `제품 이름` 입력(예: `PART_1000`) → STEP3 J-ayer 에서 ST O 행의 제품 이름 `PART_1000`, 요청 기준 `차용`] → [`다음`]
     → [기대: STEP3 에 머물고, 그 행 요청 기준이 `신규` + 주황 테두리, 경고 토스트 "J-ayer 표에서 … 1개 행의 요청 기준을 '신규'로 변경했습니다". 실패 신호: 바로 STEP4 로 넘어감.]
  2. [같은 표에 제품 이름이 다른(`PART_2000`) `신규` 행도 함께 둠 → `다음`] → [기대: 그 행은 `차용`으로 바뀌고 토스트가 `신규`·`차용` 각각 1개씩 뜬다.]
  3. [`신규`로 바뀐 칸을 직접 `차용`으로 되돌림] → [기대: 테두리가 사라진다.] → [`다음`] → [기대: 다시 `신규`로 바뀌고 머문다.]
  4. [다시 `다음`] → [기대: STEP4 로 이동.] STEP4 O-ayer 에서 1번과 같이 → [기대: 같은 동작.]
  5. [제품 이름이 빈 `차용` 행] → [기대: 요청 기준은 바뀌지 않고 기존 '차용 행 필수값' 검증 오류가 뜬다.]

### 기능 추가 (2026-11-12 — J/O-ayer 제품 이름이 STEP1 제품 이름과 다르면 '다음'·'상신' 때 요청 기준을 '차용'으로 자동 변경)

- **의도(사용자)**: J/O 표에 다른 제품 이름을 적어 놓고(= 차용) 요청 기준을 `신규`로 둔 채 상신하는 경우가 많다 → 단계 이동 때 자동으로 `차용`으로 바로잡는다.
- **판정 (`helpers.ts` `findAutoBorrowRowIds(rows, detail.partid_selection)`, J/O 공용 순수 함수)**:
  - 대상 = ST 가 O 계열(`O`/`O (D)`) **이고** 제품 이름이 비어 있지 않으며 STEP1 `제품 이름`(`partid_selection`)과 **다르고**
    (앞뒤 공백·대소문자 무시) 요청 기준이 아직 `차용`이 아닌 행. 요청 기준이 빈 ST O 행도 대상.
  - 건드리지 않는 행: 제품 이름이 STEP1 과 같은 행(그대로 둔다 — 사용자 결정. **2026-12-21 부터는 이 행의 요청 기준을 '신규'로 자동 변경한다 — 바로 위 절**), 제품 이름이 빈 행, ST `X`·공란 행.
    ST X 행은 제품 이름 칸이 잠겨 있고(`disabled`·`isLayerCellLocked`) `기등록/layer삭제/미진행` 은 ST X 에서만 고를 수 있으므로
    이 값들을 덮어쓸 일은 없다. ST 공란 행은 요청 기준 칸이 비활성이고 'ST 필수' 검증에 어차피 걸린다.
  - STEP1 제품 이름이 비어 있으면 판정하지 않는다.
- **동작 (`index.tsx`)**:
  - `goToStep` — 앞으로 갈 때 STEP3(J)·STEP4(O)를 지나가면(`다음`·인디케이터 탭 모두) **기존 `validate()` 보다 먼저** `applyAutoBorrow` 를 돌린다.
    바꾼 행이 있으면 요청 기준을 `차용`으로 바꾸고 그 칸을 강조, 경고 토스트를 띄운 뒤 **그 단계에 머문다**.
    다시 `다음`을 누르면 바꿀 행이 없으므로 기존 검증 → (STEP4→5) 기존 요청 목적 확인 모달(`신규+차용` 등)로 이어진다.
  - **잠그지 않는다(사용자 결정)** — 사용자가 `신규`로 되돌리거나 `전체 신규` 를 눌러도 다음 `다음`에서 다시 `차용`으로 바뀐다.
  - 자동 `차용` 행의 제품 이름을 지우면 이 판정은 건너뛰고 기존 '차용 행은 제품 이름·STEP(J 는 ID) 필수'(`findNocBorrowViolations`) 검증에 걸린다
    → 사용자가 다른 제품 이름을 넣거나 `신규`로 바꾼다(별도 처리 없음 — 사용자 확인).
  - `handleSubmitClick` — 일반 경로(`lastStep === 5`)에서 상신 전에도 J·O 를 같은 판정으로 확인하고, 바꾼 행이 있으면 상신을 멈추고
    바뀐 표의 단계(J 우선)로 이동한다. 문서는 가이드 투어가 아니면 항상 STEP1 에서 열리고 STEP5 는 STEP3·4 관문을 지나야 도달하므로
    실제로는 중복 안전장치다 — 이후 다른 진입 경로가 생겨도 막도록 **유지하기로 결정(사용자)**.
  - 가이드 투어 미리보기(`?embed=tour`)는 제외. `이력 바로 등록`(`handleDirectHistoryClick`)에는 넣지 않았다.
  - 판정은 J/O 각 표 자기 행만 본다(J 에서 바꾼 요청 기준을 O 로 전파하지 않음 — O 는 STEP4 에서 자기 제품 이름으로 판정).
- **강조 (`Step2.tsx`·`Step3.tsx`, prop `autoBorrowRowIds`)**: 자동 변경된 요청 기준 칸에 주황 테두리(`constants.ts` `AUTO_BORROW_HIGHLIGHT_COLOR`)·굵은 글씨,
  `title` 툴팁, `data-auto-borrow="true"`. 값을 `차용`이 아닌 값으로 바꾸면 강조가 사라지고, 단계를 통과하거나 뒤로 가면 비운다.
- **i18n(ko/en 동시)**: `request.toast_auto_borrow`(`{{table}}`·`{{count}}`), `request.auto_borrow_cell_title`.
- **가이드 기능 키**: 새 입력 항목이 아니라 추가하지 않음.
- **테스트**: `helpers.test.ts` `findAutoBorrowRowIds` 5건, `RequestPage/autoBorrowByProductName.test.tsx` 4건(STEP3 첫 '다음' 변경·강조·머무름 → 두 번째 진행,
  '신규' 되돌림 후 재변경, STEP4 변경 후 '신규+차용' 모달, 다른 행이 없으면 바로 진행).
  - 기존 테스트 5개 파일(`errorScrollTarget`·`refDocStConfirm`·`spAutoSort`·`pauseResumeDisabledRows`·`stNocRule`)은 픽스처 J/O 제품 이름
    (`제품A`/`제품B`)이 STEP1 제품 이름(`PART_1000`)과 달라 이 관문에 걸려 23건이 실패했다 → 픽스처 제품 이름을 `PRODUCT` 로 맞췄다(사용자 결정, 각 테스트의 검사 내용은 그대로).
  - `npx tsc --noEmit` 에러 0건, 프론트 60 suites / 746건 통과, 백엔드 `manage.py test api` 912건 OK. 결재 흐름 무관 — `approval_cases` 러너 대상 아님.
- **수동 검증 시나리오** (`http://localhost:10011`, 의뢰서 작성)
  1. [STEP1 `제품 이름` 입력(예: `PART_1000`) → STEP3 J-ayer 에서 ST O 행의 제품 이름에 다른 값(예: `PART_2000`), 요청 기준 `신규`] → [`다음`]
     → [기대: STEP3 에 머물고, 그 행 요청 기준이 `차용` + 주황 테두리, 우측 상단 경고 토스트 "J-ayer 표에서 … 1개 행의 요청 기준을 '차용'으로 변경했습니다". 실패 신호: 바로 STEP4 로 넘어감.]
  2. [같은 화면에서 제품 이름이 `part_1000 `(대소문자·공백만 다름)인 행] → [기대: `신규` 그대로, 테두리 없음.]
  3. [바뀐 행의 요청 기준을 직접 `신규`로 되돌림 → `다음`] → [기대: 다시 `차용`으로 바뀌고 머문다.]
  4. [다시 `다음`] → [기대: STEP4 로 이동.] STEP4 O-ayer 에서 1번과 같이 → [`다음` 두 번] → [기대: 첫 번째는 머무름·강조, 두 번째는 '요청 목적 확인' 모달 "… '신규+차용'(으)로 변경합니다".]
  5. [ST X 행] → [기대: 제품 이름 칸이 잠겨 있고 요청 기준(`미진행` 등)은 바뀌지 않는다.]

### 기능 변경 (2026-11-11 — '숫자 확인 값'을 숫자 입력 → '<기준값> 이상 / <기준값> 이하' 드롭다운으로, '이상'이면 사진 최소 2장)

> 아래 "2026-11-10 후속 — '숫자 확인 필수'를 [해당 없음/해당 있음 + 숫자] 로…" 항목의 **후속 변경**이다. 바뀐 부분만 적는다
> (PPPP 판정·'해당 있음/해당 없음' 자동 고정·사진 붙여넣기 방식·도입 전 문서 예외는 그대로).

- **의도(사용자)**: 숫자를 직접 입력하면 오기입이 생기므로 드롭다운에서 고르게 한다. 기준값은 추후 다른 검증 프로그램과 연동할 수 있어 .env 로 유지한다.
- **화면** (`StepMap.tsx`):
  - `숫자 확인 값` 입력칸 → 드롭다운 `[선택하세요 / 13 이상 / 9 이하]`. '해당 있음'일 때만 열리고 필수(미선택 시 `request.required`). 숫자 형식 검증(`invalid_number`)은 없앴다.
  - `사진 추가` 버튼은 그대로 값 오른쪽에 있고 **'이상'을 골랐을 때만** 활성화된다.
  - '이상'을 고르면 사진 칸이 **빈 칸 2개**부터 열린다(`NUM_CHECK_MIN_IMAGES = 2`). 사진 + 빈 칸이 2칸 이하이면 빈 칸 `삭제` 버튼을 숨긴다
    (사진 1장을 지우면 그 자리에 빈 칸이 생겨 항상 2칸 이상). `사진 추가` 로 3칸째부터 늘린다.
  - 활성 안내 문구: "… '13 이상'을(를) 선택하면 사진을 2장 이상 첨부해야 합니다." (숫자·장수는 기준값·상수에서 채운다)
- **저장 형식**: `num_check_value` = `'13 이상'` / `'9 이하'` — **선택 시점의 기준값 숫자 + 한글 단어**(화면 언어와 무관, `'해당 있음'` 과 같은 방식).
  필드명·`MAP_INFO_FIELDS`·편집 로드 백필은 그대로라 마이그레이션 없음. 기존 저장 문서는 모두 `num_check='해당 없음'`(사용자 확인)이라 변환할 데이터가 없다.
- **판정** (`helpers.ts`): `isNumCheckImageRequired(value)` = 저장값이 `'<숫자> 이상'` 형식인가(`parseNumCheckValue`). 숫자 크기는 보지 않으므로
  나중에 기준값이 바뀌어도 옛 문서의 사진 필수 판정은 그대로다. 저장값 생성은 `numCheckOptionValue`, 화면 표시는 `formatNumCheckValue`
  (`request.num_check_over`/`num_check_under` — ko `13 이상`/`9 이하`, en `13 or more`/`9 or less`, 형식이 다르면 저장값 그대로).
- **기준값이 바뀐 옛 문서**: 저장값(예: `'15 이상'`)이 현재 보기에 없으면 드롭다운에 그 값을 보기로 하나 더 둔다 — 사용자가 고르지 않는 한 값이 바뀌지 않아
  MAP 정보 잠금 문서가 400 으로 막히지 않는다.
- **검증** `validate(2)`: '해당 있음'인데 미선택 → `request.required` / '이상'인데 사진 2장 미만 → `request.num_check_required`("사진을 {{min}}장 이상 첨부해야 합니다.").
- **초기화**: '이하'로 바꾸거나 선택을 비우면 사진·빈 칸을 비운다(종전 "기준값 미만이면 사진 비움"과 같은 effect). 나머지 초기화 규칙은 그대로.
- **기준값(.env)** — 백엔드 재시작만 하면 된다:
  - `NUM_CHECK_IMAGE_THRESHOLD` = '이상' 보기 숫자 (**기본값 10 → 13**)
  - `NUM_CHECK_LOWER_THRESHOLD` = '이하' 보기 숫자 (**신설, 기본 9**)
  - 둘 다 비거나 숫자가 아니면 기본값. `settings/base.py` → `GET /api/form-options/num-check-config/` → `{ "image_threshold": 13, "lower_threshold": 9 }`(정수면 정수).
    프론트는 조회 전·실패 시 `NUM_CHECK_IMAGE_THRESHOLD_DEFAULT`(13)·`NUM_CHECK_LOWER_THRESHOLD_DEFAULT`(9). `.env.example`·`.env.dev.example` 갱신.
  - ⚠️ 운영·개발 `.env` 에 `NUM_CHECK_IMAGE_THRESHOLD=10` 이 이미 들어 있으면 그 값(10)이 우선한다 — 13 으로 쓰려면 `.env` 를 직접 고쳐야 한다.
- **i18n(ko/en 동시)**: 추가 `request.num_check_over`·`num_check_under`, 문구 변경 `num_check_active_hint`(`{{over}}`·`{{min}}`)·`num_check_required`(`{{min}}`).
- **정리(같은 날 후속 — 사용자 결정)**: 숫자 입력칸이 없어져 쓰는 곳이 없어진 `helpers.ts` `sanitizeUnsignedDecimal`(숫자 입력 필터)과 그 테스트 1건을 삭제했다.
- **결재 상세 'MAP 정보' 탭**: `숫자 확인 값`을 `formatNumCheckValue` 로 보여준다(`13 이상` / `9 이하`). `docs/APPROVAL.md` §7 같은 날짜 항목.
- **테스트**: `numCheckImages.test.tsx` 17건(판정·저장값 해석·ko/en 표시·보기 목록·빈 칸 2개·2장 미만 오류·API 기준값·추가/삭제/교체·'이하' 초기화·
  저장 문서 유지·현재 보기에 없는 저장값 유지·MAP 목적/Only MAP 초기화), `PagedDetailView.numCheck.test.tsx` 4건,
  `numCheckLegacyDoc.test.tsx`·`mapInfoLockKeyboard.test.tsx` 선택자 갱신, 백엔드 `NumCheckConfigApiTest` 3건 갱신.
- **수동 검증**:
  1. [STEP1 에서 J/O pp 에 `PPPP` 가 든 제품 → STEP2 MAP 목적 `NEW`] → [기대: `숫자 확인 필수` = `해당 있음`(잠김), `숫자 확인 값 *` 이 드롭다운 `선택하세요/13 이상/9 이하`, `사진 추가` 잠김.]
  2. [선택 없이 '다음'] → [기대: 숫자 확인 값 아래 "필수 입력 항목입니다."]
  3. [`9 이하` 선택] → [기대: 사진 칸 없음, `사진 추가` 잠김.] [`13 이상` 선택] → [기대: 빈 사진 칸 2개, 삭제 버튼 없음, `사진 추가` 활성.]
  4. [1장만 붙여넣고 '다음'] → [기대: "사진을 2장 이상 첨부해야 합니다." 로 막힘.] [2번째 칸에도 붙여넣고 '다음'] → [기대: 통과.]
  5. [`사진 추가` → 3칸] → [기대: 빈 칸에 삭제 버튼 보임.] [`9 이하`로 변경] → [기대: 사진 영역과 사진이 사라짐.]
  6. [상신 후 결재 현황 → 문서 → 'MAP 정보' 탭] → [기대: '숫자 확인 필수' 카드의 `숫자 확인 값`이 `13 이상`, 사진 2장 이상.]
  7. [backend `.env` 에 `NUM_CHECK_IMAGE_THRESHOLD=15`, `NUM_CHECK_LOWER_THRESHOLD=5` → backend 재시작] → [기대: 보기가 `15 이상`/`5 이하`, 6번에서 상신한 문서를 다시 열면 `13 이상` 이 그대로 선택돼 있음.]

### 기능 추가 (2026-11-10 — J/O-ayer 표 요청 기준 일괄 버튼 '모두 미진행·모두 기등록·모두 layer삭제' + 일괄 버튼 대상·초기화 범위 변경)

- **의도(사용자)**: ST 를 X 로 바꾼 뒤 X 행마다 기등록/layer삭제/미진행을 하나씩 고르는 번거로움을 없앤다.
- **UI**: STEP3 J-ayer(`Step2.tsx`)·STEP4 O-ayer(`Step3.tsx`) 표 툴바의 요청 기준 그룹이
  `전체 신규 · 전체 차용 · 모두 미진행 · 모두 기등록 · 모두 layer삭제 · 초기화` 가 됐다. 기존 '전체 신규·전체 차용' 문구는 바꾸지 않았다.
- **규칙 (사용자 결정, `index.tsx` `isBulkStOrNocTarget(r, field, value)`)**:
  | 버튼 | 대상 행 | 비고 |
  |---|---|---|
  | 전체 신규·전체 차용 | ST 가 O 계열(`O`/`O (D)`)인 행 **전부** | 이미 다른 요청 기준이 있어도 덮어쓴다(예전 문서의 ST O + 미진행 행도 대상) |
  | 모두 미진행·기등록·layer삭제 | ST 가 `X` 인 행 **전부** | 이미 다른 값이 있어도 덮어쓴다 |
  | 요청 기준 초기화 | 요청 기준이 적힌 **모든** 행 | ST X 행·기등록 등 행, ST 공란 행에 남은 예전 값까지 비운다 |
  - 판정은 `nocOptionsForSt(r.st).includes(value)` — 칸 드롭다운에서 고를 수 있는 값과 같다. ST 공란 행에는 값을 넣지 않는다(종전).
  - 예전: 요청 기준 버튼은 ST 가 채워지고 X 가 아니며 기등록/layer삭제/미진행이 아닌 행만 대상이었다(초기화도 같아서 ST X 행의 값은 지울 수 없었다).
- **반대편 표 전파 (사용자 결정 — 우선 그대로)**: '모두 미진행·기등록·layer삭제' 는 반대편 표로 전파하지 않는다(단건 선택과 같이 동기화 제외 값).
  '전체 신규·차용'·요청 기준 '초기화' 의 전파 규칙(`bulkCrossTargetIds` — 클릭 후 참여행 기준, 반대편 참여행 1개일 때만)은 바꾸지 않았다.
  단 초기화 대상이 넓어져 예전 ST O + 기등록 등 행이 초기화 후 참여행이 되면 그 layerid 도 전파 판정에 들어간다.
- **i18n(ko/en 동시)**: `request.btn_all_not_proceeding`(모두 미진행 / All Not Proceeding), `request.btn_all_registered`(모두 기등록 / All Registered),
  `request.btn_all_layer_delete`(모두 layer삭제 / All Layer Deleted).
- **가이드 기능 키**: 추가하지 않음(사용자 결정).
- **바뀌지 않은 것**: ST 일괄 버튼, 단건 선택·붙여넣기 규칙, 검증(`findStNocMismatchViolations` 등), 백엔드.
- **테스트**: `RequestPage/stNocRule.test.tsx` 7건 추가 — J 세 버튼(ST X 행만·기존 값 덮어씀·O 미전파), O '모두 기등록'(J 미전파),
  '전체 차용' ST O 계열 전부(ST O (D)+미진행 덮어씀, ST X 건너뜀), J/O 요청 기준 초기화 전체 비움. 수정 전 코드에서 7건 모두 실패 → 수정 후 통과.
  `npx tsc --noEmit` 에러 0건, 프론트 59 suites / 735건 통과, 백엔드 `manage.py test api` 909건 OK. 결재 흐름 무관 — `approval_cases` 러너 대상 아님.
- **수동 검증 시나리오** (`http://localhost:10011`, 의뢰서 작성 → STEP3 J-ayer 표)
  1. [ST 가 O·X 섞인 표에서 툴바 요청 기준 `모두 미진행`] → [기대: ST X 행만 요청 기준이 `미진행`. ST O/O (D) 행과 ST 공란 행은 그대로. 실패 신호: O 행이 미진행이 됨.]
  2. [ST X + `기등록` 행이 있는 상태에서 `모두 layer삭제`] → [기대: 그 행도 `layer삭제` 로 덮어써진다.]
  3. [요청 기준 그룹의 `초기화`(두 번째 '초기화')] → [기대: ST O·X 가리지 않고 모든 행의 요청 기준이 빈 칸. ST 값은 그대로.]
  4. [`전체 신규`] → [기대: ST O 계열 행만 신규, ST X 행은 빈 칸 그대로.]
  5. [J 표 `모두 기등록` 후 같은 layerid 의 O 행이 ST X 인 경우 STEP4 이동] → [기대: O 행 요청 기준은 바뀌지 않는다(전파 없음).]
  6. [STEP4 O-ayer 표에서 1~4 반복] → [기대: 같은 결과.]

### 기능 추가 (2026-11-10 — '숫자 확인 필수' 항목 기능 가이드 키 `step2_num_check` 추가)

- **배경**: `/guide` 에서는 모든 기능의 가이드를 작성할 수 있어야 한다(§2.5 원칙). 새로 추가된 STEP2 MAP 정보
  '숫자 확인 필수'(`num_check`) 항목에는 기능 키가 없어 `/guide` 에서 고를 수 없었고, 요청서 화면에도 가이드 배지가 없었다.
- **변경**:
  - `types/index.ts`: `GuideFeatureKey` 에 `'step2_num_check'` 추가. `GUIDE_STEP_FEATURES[2]` 에서
    `step2_xmark`(X mark 변경) 다음, `step2_inter`(Inter 설정) 앞에 삽입 — 화면 배치 순서와 같다.
  - `locales/ko.json`·`en.json`: `guide.feat.step2_num_check` 동시 추가 — ko "숫자 확인 필수" / en "Number Check Required"
    (화면 라벨 `request.num_check_title` 과 같은 이름).
  - `pages/RequestPage/components/StepMap.tsx`: '숫자 확인 필수' 라벨 옆에 `<GuideBadge fk="step2_num_check" …/>`.
    다른 항목과 같이 글 가이드가 작성됐을 때만 보인다.
- **범위 밖**: 백엔드(변경 없음), 결재 상세보기(`PagedDetailView`)·가이드 투어·빌트인 영상 데모.
- **문서화**: §2.5 '가이드 기능 키 원칙' 신설 + CLAUDE.md 규칙 L(새 항목 추가 시 가이드 기능 키 추가 여부를 사용자에게 묻는다).
- **수동 검증 시나리오**:
  1. `/guide`(가이드 관리) → '+ 가이드 작성' → 가이드 종류 '기능 가이드' → 스텝 'Step 2 · MAP 정보' → 기능 목록에 'X mark 변경' 다음 **'숫자 확인 필수'** 가 보이는지 확인 → 선택 후 제목·내용 입력 → 저장.
  2. 요청서 작성 → STEP2(MAP 정보) → '숫자 확인 필수' 라벨 옆에 **'가이드'** 배지가 보이는지 → 클릭 시 오른쪽 슬라이드 패널에 1번에서 쓴 가이드가 열리는지 확인.
  3. 가이드를 삭제(또는 작성 전)한 상태에서는 '숫자 확인 필수' 라벨 옆에 배지가 **보이지 않아야** 정상.
  4. 언어를 English 로 바꾸면 `/guide` 기능 목록·패널 제목이 'Number Check Required' 로 보이는지 확인.

### 기능 변경 (2026-11-10 — MAP 정보 잠금: 키보드(Tab) 입력도 차단)

- **배경**: 잠금 시 STEP2 MAP 정보 영역은 `pointerEvents: 'none'`·`opacity: 0.6` 만 적용돼 마우스만 막혔다. 로컬 앱에서 Shift+Tab 으로
  '숫자 확인 값' 칸에 포커스해 값을 입력할 수 있었다(서버가 400 으로 거부하므로 데이터는 바뀌지 않지만, 사용자는 입력 뒤 저장 때 거부당한다).
- **변경** (`StepMap.tsx`): 잠금 시 영역 전체를 `<fieldset disabled={mapInfoLocked}>`(STEP2 게이트와 같은 `display: contents` 스타일 — 레이아웃 변화 없음)로
  감싸 안의 input·select·button 이 모두 `:disabled` 가 된다. `contenteditable` 인 MAP 삭제 이유 `RichTextEditor` 는 fieldset 으로 막히지 않아
  `readOnly={mapInfoLocked}` 를 준다. 기존 pointerEvents·opacity 는 유지. 사진 붙여넣기 칸은 tabIndex 가 없는 div 라 원래 키보드로 닿지 않는다.
- **테스트**: `frontend/src/pages/RequestPage/mapInfoLockKeyboard.test.tsx`(3건 — 잠금 시 모든 입력 요소 :disabled / 비잠금 대조군 / MAP 삭제 에디터 readOnly).
- **수동 검증**: R 합의 후 반려된 문서를 작성자로 `/request` 편집 → STEP2 → 화면 아래 '다음' 버튼에 포커스 후 Shift+Tab 을 반복 →
  포커스가 MAP 정보 칸으로 들어가지 않고 '임시저장'·'이전'·단계 표시로 넘어가면 정상(2026-11-10 로컬 앱에서 확인).

### 기능 변경 (2026-11-10 — 임시저장·상신·직접 이력 등록 실패 토스트에 서버 거부 사유 표시)

- **배경**: 임시저장(`handleSaveDraft`)이 서버에서 거부돼도 토스트는 사유와 무관하게 `common.error`("오류가 발생했습니다.")만 보였다.
  MAP 정보 잠금 400 처럼 사용자가 원인을 알아야 하는 경우에도 이유를 알 수 없었다(바로 아래 버그 수정 항목의 재현에서 확인).
  상신·재상신(`handleSubmit`) 실패 토스트는 서버 사유는 보였지만 접두 문구 `오류 발생:`·`알 수 없는 오류` 가 i18n 없이 하드코딩돼 있었다.
- **변경**: 두 곳 모두 프로젝트 기존 관례(`ApprovalPage`·`PermissionPage` 와 같음)로 맞췄다 —
  `addToast(err instanceof Error ? err.message : t('common.error'), 'error')`.
  `err.message` 는 `api/client.ts` 가 만든 `HTTP <상태>: <서버 error>` 형식이라 토스트에 `HTTP 400: MAP 정보 검토(RFG)가 …` 처럼 보인다.
  새 i18n 키는 없다(기본 문구는 기존 `common.error`).
- **직접 이력 등록(같은 날 후속)**: `handleDirectHistoryRegister` 실패 토스트의 같은 하드코딩 접두 문구도 같은 관례로 맞췄다.
- **범위 밖**: 유휴 자동저장(`handleIdleAutoSave`) 실패는 종전대로 조용히 무시한다.
- **테스트**: `frontend/src/pages/RequestPage/draftSaveErrorToast.test.tsx`(2건 — Error 거부 시 사유 표시 / 그 외 값은 `common.error`).
  상신·재상신 실패 토스트는 자동 테스트가 없다(전 단계 검증 통과가 필요해 이번에 추가하지 않음).
- **수동 검증**: 잠긴 문서에서 거부되는 저장을 만들면(예: MASTER 가 아닌 작성자로 API 직접 호출, 또는 이 수정 전 백엔드) 임시저장 토스트에
  서버 사유가 보이면 정상. 2026-11-10 로컬 앱(수정 전 백엔드 + 옛 잠금 문서)에서 `HTTP 400: MAP 정보 검토(RFG)가 …` 토스트를 스크린샷으로 확인했다.

### 버그 수정 (2026-11-10 — MAP 정보 잠금: 옛 문서의 편집 로드 백필이 'MAP 정보 변경'으로 오판돼 수정·재상신이 막히던 문제)

- **증상**: R(+RV) 또는 고정 후결자 합의 이력으로 잠긴 문서(`map_info_locked`) 중 필드 도입 전에 저장된 옛 문서는
  잠금 밖 필드만 고쳐도 저장(임시저장 포함)·재상신이 400 `MAP 정보 검토(RFG)가 완료된 뒤에는 …` 으로 막혔다.
  재상신은 `documentsAPI.update` 를 먼저 부르므로 같이 막힌다. MAP 정보는 read-only 라 사용자가 피할 방법이 없었다.
- **원인**: 편집 화면이 문서를 불러올 때(`index.tsx` `setDetail({ ...parsed.detail, ... })`) 잠금 대상 필드 두 개를 채운다.
  - `prodc_scope`(2026-08-03 도입): `저장값 || inferProdcScope(저장본)` → 리전 값이 없으면 `''`, 옛 C가문 문서는 `'top'`/`'only_top'`/`'only_bottom'`
  - `map_change_reason`(2026-08-06 도입): `저장값 ?? ''`

  서버 `RequestDocument.changed_map_info_fields` 는 저장본에 키가 없으면 `None` 으로 보고 `''`·추론값과 다르다고 판정했다.
  두 필드를 기존 문서에 채운 마이그레이션은 없다. 현행 문서는 두 키를 항상 저장하므로 해당되지 않는다.
- **수정**: `changed_map_info_fields` 가 저장본과 요청본 **모두**를 프론트 로드 백필과 같은 규칙으로 채운 사본으로 비교한다
  (`RequestDocument._with_edit_load_backfill`, `_infer_prodc_scope` — 프론트 `constants.ts` `inferProdcScope` 와 같은 규칙).
  요청본도 채우는 이유: 키를 보내지 않는 요청(API 직접 호출 등)이 반대로 오판되지 않게 하기 위해서다.
  DB 저장값은 바꾸지 않는다. 백필과 다른 실제 변경(예: 추론값 `'only_top'` 인데 `'only_bottom'` 전송, 사유 실제 입력)은 계속 400.
- **main 병합 후속(같은 날)**: main 의 '숫자 확인 필수'가 `MAP_INFO_FIELDS` 에 `num_check`·`num_check_value`·`num_check_images` 를 넣고
  편집 로드에서 `num_check || '해당 없음'`, `num_check_value ?? ''`, `num_check_images` 배열 아니면 `[]` 로 채운다. 이 기능 이전에 저장된
  잠긴 문서 전부가 같은 오판(400)에 걸려(시험 병합 상태 재현: `changed=['num_check','num_check_value','num_check_images']`),
  `_with_edit_load_backfill` 에 같은 규칙 3개를 추가했다(`RequestDocument.NUM_CHECK_NONE` = 프론트 `NUM_CHECK_NONE`).
- **NEW+PPPP 옛 문서 자동 전환(같은 날 해결 — 사용자 결정 방안 A)**: NEW + J/O pp 에 PPPP 가 있는 옛 잠긴 문서는 편집 화면이 열리자마자
  `num_check` 를 '해당 있음'으로 자동 전환해 저장이 400, STEP2 '다음'은 숫자 확인 값 필수 오류로 막혔다(로컬 앱 재현·스크린샷 확인).
  → **'숫자 확인 필수' 도입 전 문서는 판정·검증하지 않는다.** 판별 = 저장된 detail 에 `num_check` 키가 없음(새 문서는 `INITIAL_DETAIL` 로 항상 저장).
  도입 전 문서는 `numCheckActive` 를 거짓으로 둬 자동 전환·안내 문구·숫자/사진 필수 검증이 모두 꺼지고, 저장 시
  `NUM_CHECK_DETAIL_KEYS`(num_check·num_check_value·num_check_images)를 빼고 보내 다시 열어도 도입 전 문서로 남는다.
  서버는 바꾸지 않았다(위 보정이 키 없음을 같은 값으로 봐 400 없음). 잠기지 않은 도입 전 문서(임시저장 등)도 같은 규칙이다.
  한계: 도입 전 문서는 이후 PPPP 레이어를 추가해도 숫자 확인을 요구하지 않는다. 또 **새 문서**(키 있음)가 잠긴 뒤 재상신 편집에서
  J/O 표에 PPPP 행을 추가하면 자동 전환 → 400 이 날 수 있다(코드상 추정, 실행 확인 안 함 — 미조치).
  테스트: `frontend/src/pages/RequestPage/numCheckLegacyDoc.test.tsx`(4건).
- **주의**: 프론트 로드 백필(`index.tsx` 편집 로드의 `prodc_scope`·`map_change_reason`)이나 `inferProdcScope` 를 바꾸면
  서버 `_with_edit_load_backfill`·`_infer_prodc_scope` 도 함께 바꿔야 한다(어긋나면 같은 오판이 다시 생긴다).
- **범위 밖**: R/O 재합의 생략 판정(`_should_skip_r_stage`, `o_review_content_same`)도 같은 엄격 비교를 쓰지만 이번에 바꾸지 않았다.
- **테스트**: `backend/api/tests.py::MapInfoLockLegacyBackfillTest`(10건) — 키 없음 백필 통과 3건, 실제 변경 거부 3건, 추론 규칙, DB 미변경,
  num_check 3개 키 없음 백필 통과 1건 · 실제 값 거부 1건(3필드).
### UI 변경 (2026-11-10 후속 — '숫자 확인 필수' 활성 안내 문구 강조)

- **배경(사용자 결정)**: 활성 안내(`request.num_check_active_hint`)는 반드시 지켜야 하는 조건이라 경고처럼 눈에 띄어야 한다.
- **화면** (`StepMap.tsx`): 드롭다운 아래 안내 문구가 활성(`numCheckActive`)이면 **빨간(`var(--danger)`) 굵은 글씨, 0.85rem**,
  비활성 안내(`request.num_check_locked_hint`)는 기존 그대로 회색(`var(--text-muted)`) 0.78rem. 스타일은 파일 상단 상수
  `NUM_CHECK_ACTIVE_HINT_STYLE`·`NUM_CHECK_LOCKED_HINT_STYLE`. 문구(i18n)·동작·저장 형식 변경 없음.
- **수동 검증**: [STEP1 에서 J/O pp 에 `PPPP` 가 든 제품 → STEP2 MAP 목적 `NEW`] → [기대: 드롭다운 아래 안내가 빨간 굵은 글씨.]
  [PPPP 없는 제품 또는 MAP 목적 `CLONE`] → [기대: 조건 안내가 기존처럼 회색 작은 글씨.]

### 기능 변경 (2026-11-10 후속 — '숫자 확인 필수'를 [해당 없음/해당 있음 + 숫자] 로 바꾸고, 숫자 ≥ 기준값(.env)일 때만 사진 첨부)

> 아래 "STEP2 MAP 정보: '숫자 확인 필수' 사진 증빙 항목 추가" 항목의 **후속 변경**이다. 바뀐 부분만 적는다(판정 조건·사진 붙여넣기 방식은 그대로).

- **배경(사용자 결정)**: PPPP 조건이면 숫자 확인을 '해당 있음'으로 자동 표시해 숫자를 받고, 그 숫자가 기준값 이상일 때만 사진 증빙을 받는다.
- **화면** (`StepMap.tsx`, X표시 아래 — 예외 구역과 같은 배치):
  - `숫자 확인 필수` 드롭다운(`해당 없음`/`해당 있음`) — **항상 잠김**. PPPP 판정(`isNumCheckRequired`, NEW 전용)이 참이면 `해당 있음`, 거짓이면 `해당 없음`으로 고정된다.
  - `숫자 확인 값` 입력칸 — `해당 있음`일 때만 열리고 필수. 숫자와 소수점 하나만 입력된다(`sanitizeUnsignedDecimal`, 음수 부호·문자 불가).
  - `사진 추가` 버튼은 숫자 확인 값 **오른쪽에 항상** 있고, 숫자 ≥ 기준값(같으면 포함, `isNumCheckImageRequired`)일 때만 활성화된다(MAP 정보 잠금이면 잠김).
  - 숫자 ≥ 기준값이면 그 줄 아래에 사진 칸이 열린다(개별 삭제·교체는 그대로, 최소 1장 필수). 사진 칸 위에 별도 라벨·안내 문구는 없다
    (같은 날 후속 — 사용자 결정으로 `사진 첨부` 라벨과 그 아래 안내 문구를 지웠다. 드롭다운 아래 안내 문구는 유지).
  - 사진 칸 최대 폭은 M-shot 붙여넣기 칸과 같은 **50%**(1·2칸), 3칸 이상이면 flex 로 자동으로 나눠진다.
  - (같은 날 후속 — 사용자 결정 (a)) 사진 크기가 서로 달라도 칸 모양이 같도록, 첨부된 사진은 **폭 100% × 높이 220px 고정 상자**에
    비율을 유지한 채 맞춘다(`object-fit: contain`, 남는 부분은 흰 여백). 작은 사진은 상자에 맞게 커지고, 가로·세로로 긴 사진은 여백이 생긴다.
- **기준값(.env)**: backend `.env` 의 `NUM_CHECK_IMAGE_THRESHOLD`(기본 10, 비거나 숫자가 아니면 10) → `settings.NUM_CHECK_IMAGE_THRESHOLD`
  → `GET /api/form-options/num-check-config/` → `{ "image_threshold": 10 }`(정수면 정수로). 프론트는 조회 전·실패 시 `NUM_CHECK_IMAGE_THRESHOLD_DEFAULT`(10).
  값을 바꾼 뒤 **backend 재시작**만 하면 된다(프론트 재빌드 불필요). `.env.example`·`.env.dev.example` 에 예시 줄 추가.
- **저장 필드**: `num_check`('해당 없음'/'해당 있음') · `num_check_value`(문자열) · `num_check_images`(경로 배열). 세 필드 모두 `mapInfoDefaults` 와
  백엔드 `MAP_INFO_FIELDS` 에 있다(MAP 정보 잠금·O 재합의 생략 비교). 필드가 없는 문서는 편집 로드 시 `해당 없음`·빈 값으로 백필.
- **검증** `validate(2)`: `해당 있음`인데 숫자 없음 → `request.required`, 숫자가 아님 → `request.invalid_number`, 숫자 ≥ 기준값인데 사진 0장 → `request.num_check_required`.
- **초기화**: 판정이 거짓이 되면 `해당 없음` + 숫자·사진 비움 / 숫자가 기준값 미만이 되면 사진 비움 / MAP 목적 변경·ADI CD 진입은 `mapInfoDefaults`.
  두 effect 모두 전환에서만 돌아 저장 문서를 불러올 때는 저장값을 지우지 않는다.
- **i18n(ko/en 동시)**: 추가 `request.num_check_none`·`num_check_applies`·`num_check_value`, 문구 변경 `num_check_active_hint`·`num_check_locked_hint`
  (`num_check_image_area`·`num_check_image_hint` 는 같은 날 라벨·안내 문구 삭제로 함께 지웠다).
- **테스트**: `numCheckImages.test.tsx` 16건(판정·기준값 경계·입력 필터·API 기준값·칸 폭·추가/삭제/교체·기준값 미만 초기화·잠금·저장 문서 유지·MAP 목적/Only MAP 초기화),
  `PagedDetailView.numCheck.test.tsx` 3건, 백엔드 `NumCheckConfigApiTest` 3건 + `MapInfoLockedFieldCoverageTest` `num_check_value` 1건.
- **수동 검증**:
  1. [STEP1 에서 J/O pp 에 `PPPP` 가 들어간 제품 → STEP2 MAP 목적 `NEW`] → [기대: `숫자 확인 필수` = `해당 있음`(회색 잠김), `숫자 확인 값 *` 입력 가능, 사진 영역 없음.]
  2. [`-1a2` 입력] → [기대: `12` 만 남는다.] [값 `8`] → [기대: 숫자칸 오른쪽 `사진 추가` 가 회색 잠김, 사진 칸 없음.]
     [값 `15`] → [기대: `사진 추가` 활성화, 아래에 빈 사진 칸 1개(폭은 M-shot 칸과 같은 절반), `사진 첨부` 라벨·안내 문구 없음.]
  3. [사진 없이 '다음'] → [기대: 사진 오류로 막힘.] [Ctrl+V 3장(사진 추가 2번)] → [기대: 3칸이 한 줄에 나눠짐.] [값을 `5` 로] → [기대: 사진 영역과 사진이 사라짐.]
  4. [PPPP 없는 제품] → [기대: `해당 없음` 고정, 숫자칸 잠김, 필수 오류 없음.]
  5. [backend `.env` 에 `NUM_CHECK_IMAGE_THRESHOLD=20` → backend 재시작 → 값 `15`] → [기대: 사진 영역 없음, `20` 이면 열림.]
  6. [상신 후 결재 현황 → 문서 → 'MAP 정보' 탭] → [기대: X표시 아래 카드에 `해당 있음` · 숫자 · 사진.]

### 기능 변경 (2026-11-10 — STEP2 MAP 정보: '숫자 확인 필수' 사진 증빙 항목 추가)

- **배경(사용자 결정)**: J-ayer·O-ayer 의 pp 에 `PPPP` 가 있는 NEW MAP 의뢰는 숫자 확인을 사진으로 반드시 증빙받는다.
- **활성 조건** (`helpers.ts` `isNumCheckRequired`):
  - MAP 목적(`map_type`)이 `NEW` 이고,
  - J-ayer·O-ayer 의 **모든 행(활성·비활성/ST 무관)** 중 하나라도 pp 에 `NUM_CHECK_PP_KEYWORD`(`constants.ts`, `'pppp'`)가 **포함**되면 활성(대소문자 무시).
  - CLONE/EXISTING/삭제/미선택, Only MAP·MAP 삭제(J/O 가 비므로)·ADI CD 변경(StepMap 없음)은 항상 비활성이다.
- **화면** (`components/NumCheckImageUpload.tsx` 신설, `StepMap.tsx` 의 X표시 변경 여부 바로 아래):
  - 입력은 M-shot 과 같은 **Ctrl+V 붙여넣기 칸**(업로드는 기존 `uploadImageAPI` 그대로, 경로 `mshot_images/…`).
  - `사진 추가` 버튼 → 빈 붙여넣기 칸이 1개씩 늘어난다. 칸마다 `삭제` 버튼이 있고 장수 제한은 없다.
    사진이 없을 때 남는 마지막 빈 칸 1개는 지울 수 없다(삭제 버튼 숨김).
  - 이미 사진이 있는 칸에 다시 붙여넣으면 그 사진을 교체한다(M-shot 과 동일).
  - 활성이면 라벨에 `*` 와 안내 문구(`request.num_check_active_hint`), 비활성이면 **회색 잠금**(붙여넣기·사진 추가·삭제 불가)과
    조건 안내 문구(`request.num_check_locked_hint`). MAP 목적 미선택 게이트(fieldset)·MAP 정보 잠금(`mapInfoLocked`)에도 함께 잠긴다.
- **저장 형식**: `detail.num_check_images: string[]` — 첨부된 사진 경로만 저장한다(빈 칸 수는 화면 상태 `numCheckExtraSlots`, 저장하지 않음).
  `additional_notes` JSON 안이라 DB 마이그레이션은 없다. 필드가 없는 옛 문서는 편집 로드 시 `[]` 로 백필한다.
- **검증** `validate(2)`: 활성인데 사진 0장이면 `num_check_images` 오류(`request.num_check_required`) — 서버 쪽 필수 검사는 없다(M-shot 이미지와 같음).
- **초기화(기존 규칙 그대로)**:
  - MAP 목적 변경 확인·ADI CD 변경 진입 → `mapInfoDefaults()` 에 포함돼 함께 비워진다.
  - 활성 → 비활성 전환(MAP 목적 변경, 요청 목적 Only MAP/MAP 삭제로 J/O 가 빔, Step1 변경으로 J/O 재조회 후 PPPP 없음 등) →
    사진과 빈 칸을 비운다(조건부 항목 해제 시 숨은 값까지 비우는 R-2~R-5 규칙과 같음).
  - 이 effect 는 `numCheckActive` 전환에서만 돈다. 첫 화면은 항상 비활성이라 저장 문서를 불러와도 저장된 사진을 지우지 않는다.
    `isLoadingEditRef` 로 막지 않은 이유: 불러온 문서에서 요청 목적을 바꿔도 그 값이 풀리지 않아 사진이 남는 것을 테스트로 확인했다.
- **백엔드**: `RequestDocument.MAP_INFO_FIELDS` 에 `num_check_images` 추가(프론트 `mapInfoDefaults` 와 키 목록 동기화) →
  MAP 정보 잠금·O 재합의 생략 비교에 포함. 결재 상세 MAP 정보 탭 표시는 `docs/APPROVAL.md` §7 같은 날짜 항목 참조.
- **i18n(ko/en 동시 8개)**: `request.num_check_title`, `num_check_add_image`, `num_check_image_no`, `num_check_active_hint`,
  `num_check_locked_hint`, `num_check_required`, `num_check_upload_done`, `num_check_upload_failed`.
- **테스트**: `RequestPage/numCheckImages.test.tsx`(10건 — 판정 2 · 활성/필수 · O 단독 · 붙여넣기/추가/삭제/교체 · 비활성 잠금 · CLONE 잠금 ·
  저장 문서 유지 · MAP 목적 변경 초기화 · Only MAP 전환 초기화), `components/PagedDetailView.numCheck.test.tsx`(2건),
  `backend/api/tests.py` `MapInfoLockedFieldCoverageTest`(2건 추가).
- **같은 날 후속(사용자 결정 — 발견 보고 1번)**: 기존 M-shot 붙여넣기 `handleImagePaste` 의 하드코딩 토스트
  (`이미지 업로드 완료: <파일명>` / `이미지 업로드 실패`)를 `request.num_check_upload_done`/`num_check_upload_failed` 재사용으로 바꾸고
  `console.error` 를 지웠다. 성공 토스트에 파일명은 더 이상 붙지 않는다. 업로드·저장 동작은 그대로다.
- **수동 검증**:
  1. [의뢰서 작성 → STEP1 에서 J-ayer 또는 O-ayer 에 pp 가 `PPPP` 를 포함하는 행이 조회되는 라인·제품 입력 → '다음' → MAP 목적 `NEW`]
     → [기대: X표시 변경 여부 아래 '숫자 확인 필수 *', 빈 붙여넣기 칸 1개, '사진 추가' 버튼 활성.]
  2. [사진 없이 '다음'] → [기대: 칸 아래 빨간 "사진을 1장 이상 첨부해야 합니다." 로 막힌다.]
  3. [칸 클릭 → Ctrl+V → '사진 추가' → 새 칸에 Ctrl+V → 첫 사진 '삭제'] → [기대: 남은 사진 1장. 임시저장 후 다시 열어도 그대로.]
  4. [MAP 목적 `CLONE` 으로 변경(확인)] → [기대: 사진이 사라지고 항목이 회색 잠금.]
  5. [PPPP 가 없는 제품으로 작성] → [기대: 항목이 회색 잠금, '사진 추가' 비활성, 필수 오류 없음.]
  6. [상신 후 결재 현황 → 그 문서 → 'MAP 정보' 탭] → [기대: X표시 카드 아래 '숫자 확인 필수' 카드에 사진 1·2… 가 보이고 클릭하면 확대.]

### 기능 변경 (2026-11-06 — J/O-ayer 표: ST 를 먼저 골라야 요청 기준 입력 + 기등록/layer삭제/미진행으로 ST 를 'X' 에 잠그지 않음)

- **의도(사용자)**: ST(`col_st`)를 채워야 요청 기준(`col_new_or_copy`) 칸이 열리도록 **입력 순서를 강제**한다. 순서가 정해졌으므로
  예전처럼 기등록/layer삭제/미진행을 고르면 ST 를 X 로 고정하던 장치는 필요 없다. ST 를 X→O 로 바꾸면 요청 기준을 비운다
  (X 와 O 가 고를 수 있는 요청 기준이 다르기 때문).
- **규칙 (J/O 공용, `helpers.ts`)**:
  | 상황 | 동작 |
  |---|---|
  | ST 공란 | 요청 기준 칸 **비활성**(`isNocEditable`), 선택지 없음(`nocOptionsForSt('')` → `[]`) |
  | ST `O`/`O (D)` | 신규·차용 (변경 없음) |
  | ST `X` | 기등록·layer삭제·미진행 (변경 없음) |
  | 기등록/layer삭제/미진행 선택·붙여넣기 | **ST 는 바뀌지 않는다**(예전: ST 가 X 로 바뀌고 ST 칸이 잠김). ST 칸은 항상 편집 가능(참조 요청서 '없음' 확정 잠금만 예외) |
  | ST 변경 (`stChangeExtra`) | O→X: 요청 기준·제품 이름·STEP(J 는 ID)을 비운다(종전). **X→O·ST 공란(사용자 결정 1)**: 새 ST 에서 쓸 수 없는 요청 기준을 비운다. O↔O (D): 유지 |
- **경로별 적용**:
  - 직접 선택(`handleJayerChange`·`handleOayerChange`) · ST 일괄 버튼 · 반대편 표 전파 — 모두 `stChangeExtra` 로 같은 규칙.
  - **붙여넣기(사용자 결정 3)**: ST 공란 행의 요청 기준은 잠금(`isLayerCellLocked`) — ST·요청 기준을 함께 붙여넣으면 **ST 만** 들어간다.
    ST 를 붙여넣어 바꾼 행은 **직접 선택과 같이** 정리한다(`stPastePatches`, 후속 발견 보고 ① → 사용자 결정 1): X 가 되면 요청 기준·제품 이름·STEP(J 는 ID)을
    비우고 J 는 bb 매핑을 푼다(예전: 붙여넣기 O→X 는 아무것도 비우지 않아 '다음'에서 불일치로 막혔다). X 가 아니면 쓸 수 없는 요청 기준을 비운다.
    같이 붙여넣은 요청 기준이 새 ST 에 맞으면 남긴다(예: `X<Tab>미진행` → X·미진행). 같이 붙여넣은 ST 로 X 가 된 행의 제품 이름은 반대편으로 전파하지 않는다.
  - **Delete 키**: ST 를 비운 행은 요청 기준도 비운다(`useCellSelection` onAfterClear).
  - **ST 일괄 버튼(사용자 결정 2 — B)**: '전체 O'·'전체 X'·ST '초기화' 가 **기등록/layer삭제/미진행 행에도** 적용된다. '전체 O' 는 그 행들의 요청 기준을 비우고,
    ST '초기화' 는 모든 행의 요청 기준을 비운다. 반대편 표 전파 대상 판정은 종전과 같다(기등록/layer삭제/미진행이 아닌 행 기준).
  - **요청 기준 일괄 버튼(사용자 결정 4)**: '전체 신규'·'전체 차용'·요청 기준 '초기화' 는 ST 공란 행을 건너뛴다(비활성 칸에 값을 넣지 않는다).
    요청 기준 전파(단건·붙여넣기·일괄)도 반대편 대상의 ST 가 공란이면 넣지 않는다.
- **발견 보고 → 사용자 결정 1 (X→O 단건 전파)**: 한 행의 ST 를 X 에서 되돌리면 반대편 표로 전파되지 않던 문제(변경 전이 X 라 참여행이 아니었다).
  직접 선택 경로에서 되돌린 행을 합의에 넣고(`layeridFieldConsensus` `includeIds`), 반대편은 ST X 행까지 포함해 기등록/layer삭제/미진행이 아닌 행이
  정확히 1개일 때 전파한다(`soleStSyncRowByLayerid` — ST 일괄 버튼과 같은 기준).
  **붙여넣기로 X→O 한 경우도 같다**(후속 발견 보고 ② → 사용자 결정 1, `stPasteReactivatedIds`). 붙여넣기 O→J 전파로 J 행이 X 가 되면 직접 선택과 같이 bb 매핑을 푼다.
- **동작 차이 주의**:
  - 불러온 J/O 행은 ST 공란으로 시작하므로 ST 를 먼저 정해야 한다('전체 신규' 를 먼저 누르면 아무 행도 바뀌지 않는다).
  - 예전 문서에 ST 공란 + 요청 기준이 저장돼 있으면 칸이 비활성인 채 값이 보인다 — ST 를 고르면 쓸 수 없는 값은 비워지고, 그대로 두면 기존 공란 검사(ST 필수)가 막는다.
  - 검증(`findEmptyStNocViolations`·`findStNocMismatchViolations`)과 백엔드는 바꾸지 않았다.
- **테스트**: `stNocRule.test.tsx`(규칙 2건 갱신 + 신규 12건), `helpers.test.ts`(`nocOptionsForSt` 갱신 + `stChangeExtra`·`soleStSyncRowByLayerid`·`includeIds`·`stPastePatches`·`stPasteReactivatedIds` 신규).
- **수동 검증 시나리오** (`http://localhost:10011`):
  1. [의뢰서 작성 → STEP3 J-ayer 표, 자동 불러온 ST 공란 행] → [요청 기준 칸 클릭] → [기대: 칸이 회색 비활성이라 열리지 않는다. 실패 신호: 드롭다운이 열림.]
  2. [그 행 ST 를 `X` 선택 → 요청 기준 `기등록` 선택] → [기대: ST 는 X 그대로, ST 칸은 계속 클릭 가능(예전: ST 칸 잠김).]
  3. [같은 행 ST 를 `O` 로 변경] → [기대: 요청 기준이 빈 칸이 되고, 드롭다운에 신규·차용만.]
  4. [ST O·요청 기준 신규 행의 ST 를 `O (D)` 로 변경] → [기대: 신규 유지.] → [ST 칸을 선택하고 Delete] → [기대: ST·요청 기준 모두 빈 칸, 요청 기준 칸 비활성.]
  5. [엑셀에서 `O<Tab>신규` 두 칸을 복사 → ST 공란 행의 ST 칸 선택 후 붙여넣기] → [기대: ST 만 O, 요청 기준은 빈 칸.]
  6. [툴바 ST '전체 O'] → [기대: 기등록/layer삭제/미진행 행도 ST O 가 되고 그 행 요청 기준이 비워진다.] → [ST '초기화'] → [기대: 모든 행 ST·요청 기준 빈 칸.]
  7. [ST 공란 행이 있는 상태에서 '전체 신규'] → [기대: ST 공란 행은 요청 기준이 빈 채로 남는다.]
  8. [STEP4 O-ayer 에서 layerid A 행 ST 를 X → 다시 O] → ['이전' 으로 STEP3] → [기대: 같은 layerid 의 J 행도 ST O(요청 기준은 빈 칸). 실패 신호: J 행이 X 로 남음.]
  9. [STEP3 J-ayer, Backbone 에 매핑된 ST O·신규 행의 ST 칸에 엑셀에서 `X` 붙여넣기] → [기대: 요청 기준·제품 이름·STEP·ID 가 비워지고 STEP4 bb 표에서 그 행 매핑이 풀린다.
     실패 신호: 신규가 남아 '다음'에서 불일치 오류.] → [`X<Tab>미진행` 을 붙여넣으면 미진행은 남는다.]
  10. [8 을 붙여넣기로: O 행 ST 칸에 `X` 붙여넣기 → 다시 `O` 붙여넣기] → [기대: J 행도 X(bb 매핑 해제) → O 로 돌아온다.]

### 기능 변경 (2026-11-09 — 중복 요청서 확인을 STEP1 '다음'에서도: 상신 시점에야 막혀 작성 시간이 낭비되던 문제)

**요청**: 중복 안내가 상신할 때(STEP2~5 를 다 쓴 뒤)에야 나와 작성 시간이 헛수고가 된다 → STEP1 에서 걸리도록.
아래 2026-11-04 절의 판정 규칙·모달은 그대로이고, **확인 시점만 하나 더** 생겼다.

- **사용자 결정(2026-11-09)**: STEP1 '다음' 클릭 시 확인 / 중복이면 **완전 차단**('계속 진행' 없음) /
  상신 시점 확인(화면 `openSubmitConfirm`·서버 `submit`)은 **둘 다 유지**(STEP1 이후 키·요청 목적이 바뀌거나 그사이 다른
  사람이 같은 키로 상신한 경우 대비).
- **어디서**: `index.tsx` `goToStep` — `s === 1` 의 `validate()` 통과 직후, 참조 요청서 확정·특이사항 미기재 관문보다 먼저.
  '다음' 버튼과 상단 인디케이터 탭(STEP3 이후로 건너뛰기) 모두 `goToStep` 을 거치므로 둘 다 막힌다.
- **언제**: `isFirstSubmitDoc`(= `!isPeerReviewMode && (editDocStatus === null || editDocStatus === 'draft')`) — 상신 시점과 같은 조건.
  반려 재상신·중단 재개·의뢰자 재상신·지정 PL 수정 상신 문서는 확인하지 않는다.
- **동작**: `runStep1DuplicateGate(target)` → `showDuplicateIfAny()`(상신 시점과 공용. 중복이면 `duplicateDoc` 모달을 열고 true).
  - 중복: STEP1 에 머문다. 모달을 닫고 다시 '다음'을 누르면 다시 확인한다.
  - 중복 없음: `duplicateClearedRef = true` 후 원래 목적지로 이어서 이동(이어지는 관문 모달은 그대로 뜬다).
  - API 실패: `request.duplicate_check_failed` 경고 토스트 후 진행(서버 `submit` 이 최종 차단).
  - 응답 대기 중 '다음' 연타는 `duplicateCheckingRef` 로 무시한다.
- **i18n·타입·백엔드**: 변경 없음(기존 `request.duplicate_*` 키, `duplicate-check` API 재사용).
- **테스트**: `RequestPage/duplicateStep1Gate.test.tsx` 6건 — 중복 시 STEP1 유지·모달(요청 파라미터·`exclude_id` 포함),
  닫고 재시도 시 재확인, 중복 없음 → STEP2, API 실패 → 토스트 + STEP2, 특이사항 비어 있어도 중복 차단이 먼저,
  반려 문서는 확인 안 함. 변경 전 코드에서는 앞 5건이 실패함을 확인했다.
- **한계**: STEP1 통과 후 STEP4 요청 목적 확인 관문에서 목적이 'MAP 삭제' ↔ 그 외로 바뀌면 비교 그룹이 달라져, STEP1 은 통과했는데
  상신 시점에 막힐 수 있다(상신 시점 확인을 유지한 이유).

**수동 검증 시나리오** (개발 `http://localhost:10011`)
1. [준비] 결재 현황에서 **반려** 상태 요청서 하나의 라인·제품·process_id 를 메모한다.
2. [의뢰서 작성 → 새 요청서] → STEP1 에서 1의 라인·제품·process_id 를 그대로 고르고 나머지 필수값을 채운 뒤 **'다음'** 클릭
   → [기대: STEP2 로 넘어가지 않고 '같은 요청서가 이미 있습니다' 모달. 반려 문구 + 제목·상태(반려)·의뢰자, [요청서로 이동] 버튼.
   실패 신호: STEP2 화면이 뜨거나 모달 없이 멈춤.]
3. 모달에서 [요청서로 이동] → [기대: 결재 현황에서 그 반려 요청서 상세가 열린다.]
4. 2 상태에서 모달을 닫고 상단 인디케이터의 **STEP3 탭** 클릭 → [기대: 같은 모달, STEP1 유지.]
5. STEP1 에서 process_id 만 다른 값으로 바꾸고 '다음' → [기대: 모달 없이 STEP2(특이사항이 비어 있으면 특이사항 확인 모달이 먼저 뜬다).]
6. **검토중/중단** 문서와 같은 키로 2 반복 → [기대: '이미 결재 진행 중' 문구로 차단.]
7. **임시저장** 문서를 불러와 2 반복 → [기대: 동일하게 차단. 자기 자신과는 중복으로 잡히지 않는다.]
8. 1의 **반려 문서 자체**를 열어(재상신 편집) STEP1 '다음' → [기대: 차단 없이 STEP2. 실패 신호: 자기와 같은 키라며 막힘.]
9. (해외 PL 계정) 국내 반려 문서와 같은 키로 2 반복 → [기대: [요청서로 이동] 없이 의뢰자 문의 문구.]

### 기능 추가 (2026-11-04 — 상신 전 중복 요청서 확인: 같은 라인·제품·process_id 의 반려/진행 중 요청서가 있으면 상신 차단)

**요청**: 반려된 요청서를 수정·재상신하지 않고 새로 작성해 상신하는 바람에 불필요한 요청서가 쌓인다 — 반려 요청서를
다시 상신하도록 유도하고 중복 상신을 막는다. 판정 규칙·서버 동작·설정·한계는 `docs/APPROVAL.md` "중복 상신 차단" 절.

- **어디서**: `index.tsx` `openSubmitConfirm`(상신 모달을 여는 함수 — '상신' 버튼과 J/O 0행 확인 '상신 계속' 둘 다 여기로 온다).
- **언제**: `!isPeerReviewMode && (editDocStatus === null || editDocStatus === 'draft')` — 신규 작성·임시저장 문서의 최초 상신만.
  반려 재상신·중단 재개·의뢰자 재상신·지정 PL 수정 상신은 확인하지 않는다(기존 결재 현황 문서에 영향 없음).
- **무엇을**: `documentsAPI.duplicateCheck({line, partid_selection, process_id, request_purpose, exclude_id: savedId})`.
  중복이면 `duplicateDoc` 상태에 담아 안내 모달을 열고 상신 모달은 열지 않는다. 실패하면 `warning` 토스트 후 그대로 진행.
- **모달**: 제목·상태·의뢰자 + 반려/진행 중별 문구. 열 수 있는 문서면 [요청서로 이동](`APPROVAL_PATH` = `/approval`, `?id=`).
- **i18n**: `request.duplicate_title` / `duplicate_rejected_msg` / `duplicate_in_progress_msg` / `duplicate_doc_title` /
  `duplicate_doc_status` / `duplicate_doc_requester` / `duplicate_contact_requester` / `duplicate_go` / `duplicate_check_failed` (ko·en).
- **타입**: `types/index.ts` `DuplicateDocument` / `DuplicateCheckResponse` / `DuplicateCheckParams`.

### 버그 수정 + 기능 추가 (2026-10-28 — J-ayer/O-ayer 표가 빈 채로 상신되던 문제: 목적 복귀 시 재조회 + 0행 상신 확인 모달)

- **증상(사용자 보고)**: 가끔 일반 목적 요청서가 J-ayer·O-ayer 표가 비어 있는 채로 상신된다.
- **원인(재현 테스트로 확인)**
  1. J/O 조회(`fetchJobFileLayerAndPopulateJayer`/`fetchOvlLayerAndPopulateOayer`)는 **조리법이 바뀔 때만** 실행된다
     (process_id effect, deps `[detail.process_id, processIdOptions]`). 요청 목적은 조리법을 고른 뒤에만 고를 수 있어서
     "조리법 선택(조회됨) → Only MAP·MAP 삭제·ADI CD 변경 클릭(`applyMapOnlyScope` 가 J/O 비움) → 일반 목적으로 다시 클릭"
     하면 표가 0행으로 남았다. 이 이탈 경로(`handleRequestPurposeSelect` 직접 변경·`applyLeaveMapOnlyScope`)에는 재조회가 없었고 토스트도 없었다.
  2. J/O 표가 0행이어도 프론트 STEP3~5 검증과 서버 `_validate_bb_mapping` 모두 **있는 행만** 검사하므로 그대로 상신됐다.
- **변경**
  - `index.tsx` `refetchJoOnLeaveStep1OnlyScope` 신설: Only MAP·MAP 삭제·ADI CD 변경 → 일반 목적으로 바뀌면 J/O 를 다시 조회한다.
    확인 모달 없이 바로 바뀌는 경로(`handleRequestPurposeSelect`)와 이탈 확인 모달을 거치는 경로(`handleOnlyMapConfirm` 이탈 분기)
    둘 다. 조건은 process_id effect 와 같다(라인 + 옵션 목록에 있는 조리법). 이탈 확인 모달에서 **취소**하면 조회하지 않는다.
    **일반 목적끼리 바꿀 때(신규 → 차용 등)는 재조회하지 않는다** — 사용자가 편집한 표를 지우지 않기 위해서다.
  - `index.tsx` `handleSubmitClick`: 마지막 단계 검증 통과 후, **일반 목적(`!isStep1OnlyScope`)인데 J/O 중 하나라도 0행**이면
    확인 모달(`joEmptyConfirm` 상태, 기존 `ConfirmModal`)을 띄운다. 본문에 비어 있는 표(`J-ayer` / `O-ayer` / 둘 다)를 표시한다.
    `상신 계속` → 기존 상신 모달(지정 PL·통보처)로 이어진다(`openSubmitConfirm` — 기존 `handleSubmitClick` 뒷부분을 그대로 분리).
    `취소` → 아무것도 하지 않는다. **차단하지 않는다**(사용자 결정: 조회 결과가 실제로 0건인 조리법도 상신할 수 있어야 한다).
  - 적용 범위(사용자 결정): 상신 버튼으로 들어가는 모든 모드(신규 상신·반려 재상신·중단 재개·의뢰자 재상신·지정 PL 수정 후 상신).
    **'이력 바로 등록'(MASTER)은 제외**. 서버 검증·저장 형식 변경 없음.
  - i18n(ko/en 동시 3개): `request.jo_empty_submit_title`, `request.jo_empty_submit_msg`(`{{tables}}`), `request.jo_empty_submit_confirm`.
- **범위 밖(사용자 결정: 기록만)**: 조리법을 빠르게 바꿀 때 늦게 도착한 이전 조리법 응답이 표를 덮어쓰는 문제 — §4 참조.
  이 경우 표가 0행이 되면 위 확인 모달이 상신 전에 잡는다.
- **테스트**: `RequestPage/jayerOayerEmptySubmit.test.tsx`(신규 9건) — 세 목적 각각 → 신규 복귀 시 재조회·표 채움, 이탈 모달 취소 시
  재조회 없음, 신규 → 차용 재조회 없음, J/O 행 있으면 모달 없음, O 만 0행 → 모달 문구·취소 시 상신 모달 안 열림,
  둘 다 0행 → `상신 계속` → 상신 완료, Only MAP 문서는 0행이어도 모달 없음. 수정 전 코드로 돌리면 9건 중 5건 실패를 확인했다.
  `npx tsc --noEmit` 에러 0건, 프론트 전체 48 suites / 642건 통과.
- **수동 검증 시나리오**
  1. [`/request` → STEP1 라인·조합법·제품 이름 입력 → J/O 데이터가 있는 조리법 선택] → [기대: `J-ayer N행이 자동으로 채워졌습니다.` / `O-ayer N행이 자동으로 채워졌습니다.` 토스트.]
     → [요청 목적 `Only MAP` 클릭 → 다시 `신규` 클릭] → [기대: 조회 토스트가 **다시** 뜨고, STEP3 J-ayer·STEP4 O-ayer 표에 행이 채워져 있다.]
  2. 같은 방법으로 `MAP 삭제` → `신규`(이탈 확인 모달에서 `확인`), `ADI CD 변경` → `신규` 도 확인한다. 이탈 모달에서 `취소`하면 목적이 그대로이고 조회 토스트가 뜨지 않는다.
  3. [요청 목적 `신규` 상태에서 J/O 표를 편집(예: ST 값 변경) → 요청 목적 `차용` 클릭] → [기대: 조회 토스트가 뜨지 않고 편집한 값이 그대로 남는다.]
  4. [J/O 데이터가 **없는** 조리법(조회 시 'STEP 정보가 없습니다' 경고 토스트)으로 일반 목적 문서를 끝까지 작성 → STEP5 `📤` 상신 클릭]
     → [기대: 'J-ayer/O-ayer 표 확인' 모달에 `J-ayer, O-ayer 표가 비어 있습니다(0행)` 표시.] `취소` → 화면 그대로, 상신 모달 안 열림.
     다시 `📤` → `상신 계속` → 기존 상신 모달(지정 PL)이 열리고 상신까지 정상 진행.
  5. [J/O 데이터가 있는 조리법으로 작성한 일반 목적 문서 상신] → [기대: 확인 모달 없이 바로 상신 모달이 열린다(기존과 동일).]
  6. [`Only MAP`·`MAP 삭제`·`ADI CD 변경` 문서 상신] → [기대: J/O 가 0행이어도 확인 모달이 뜨지 않는다.]
  - 실패 신호: 1~2에서 조회 토스트가 다시 뜨지 않거나 표가 비어 있음 / 3에서 편집 값이 사라짐 / 4에서 모달 없이 상신 모달이 바로 열림.

### 기능 변경 (2026-11-30 — Partial Shot 잠금 폐지: 합의한 O 는 값이 바뀌면 대기중으로)

- **의도(사용자)**: MAP 정보는 R 합의 뒤 바뀌면 안 된다(그래서 'MAP 삭제'가 있다). 하지만 J/O 내용은 합의 뒤에도 고칠 수 있다 —
  대신 합의한 J/O 의 내용이 바뀌면 합의 완료였어도 다시 **대기중**으로 돌아가야 한다. O 관련 내용 = 'Step 4 · O-ayer 정보' 화면 전체
  (Oayer 표·Partial Shot·TBV/TLV). 아래 2026-11-05 잠금은 Partial Shot 이 O 생략 비교에 없어 생긴 구멍을 막는 우회책이었으므로 폐지한다.
- **변경**
  - 편집 화면 STEP4 'OVL 정보' 탭 Partial Shot O/X 토글: 잠금·🔒 안내 삭제(`Step3.tsx` `partialShotLocked` prop 삭제). 'Only MAP'·'MAP 삭제'
    (`oayerInfoLocked`) 잠금은 그대로.
  - 백엔드 `RequestDocumentViewSet.update` 의 Partial Shot 400(`PARTIAL_SHOT_LOCKED_MESSAGE`) 삭제, `doc_permissions.partial_shot_locked`·
    `RequestDocument.has_o_approval`·상세 응답 `partial_shot_locked` 삭제.
  - 합의한 O 의 재합의: 진행 중 변경 버튼은 즉시, 중단 중 편집은 재개 때, 반려 후 편집은 재상신 O 생략 비교(Partial Shot·TBV/TLV 추가)로 처리한다 —
    `docs/APPROVAL.md` Case M(2026-11-30 블록)·Case U.
- **i18n(ko/en 동시)**: `request.partial_shot_locked_notice` 삭제, `approval.partial_shot_updated_o_reset` 추가(진행 중 변경으로 O 가 대기중이 됐을 때 토스트).
- **테스트**: `backend/api/tests.py::PartialShotLockTest`(이름 유지, 6건 — 잠금 없음·O 대기중·재상신 O 생략 안 함·중단 중 편집 후 재개),
  `frontend/src/pages/RequestPage/components/Step3.partialShotLock.test.tsx`(2건 — 수정 가능 / `oayerInfoLocked` 만 잠김). 러너 X-15·X-16.

### ~~기능 변경 (2026-11-05 — Partial Shot 잠금: O 합의 이력이 있으면 MASTER 외 수정 불가)~~ → 2026-11-30 폐지(위 항목)

- **배경**: O 재합의 생략(`docs/APPROVAL.md` Case U) 도입 후, O 가 이미 합의한 요청서의 Partial Shot 을 바꿔도
  O 가 그 변경을 다시 보지 않고 승인까지 갈 수 있었다(재현: O 생략 회차의 진행 중 변경 버튼 `200`, 반려 후 편집 저장 `200`
  → 2회차 O 미생성, 중단 중 편집 저장 `200` → 재개 후 O 합의 유지). 사용자 결정: "O팀이 합의한 이후 Partial Shot 은
  수정하지 못하도록 한다. 합의 완료했는데 수정한다는 건 말이 안 된다. 단 MASTER 는 어떤 상황에서든 대처할 수 있어야 하므로 예외."
- **조건**: 지난 회차를 포함해 O 가 한 번이라도 합의(approved)했으면 잠근다(`RequestDocument.has_o_approval`).
  이후 회차에 O 가 반려해도 풀리지 않는다(MAP 정보 잠금과 같은 방식). 상태는 MAP 정보 잠금과 같은
  `rejected`·`under_review`·`submitted`·`pause`(`doc_permissions.MAP_INFO_LOCK_STATUSES`) — `draft`·`approved` 는 대상이 아니다.
- **MASTER 예외**: `doc_permissions.partial_shot_locked(document, user)` 가 MASTER 면 항상 거짓. 승인 완료 문서의 MASTER 수정도 그대로 허용.
- **잠그는 곳**
  - 편집 화면 STEP4 'OVL 정보' 탭 Partial Shot O/X 토글: `disabled` + `🔒 request.partial_shot_locked_notice` 안내
    (`Step3.tsx` `partialShotLocked` prop ← 상세 응답 `partial_shot_locked`).
  - 백엔드 `RequestDocumentViewSet.update`: 잠긴 문서에서 `detail.partial_shot` 값이 실제로 바뀌면 400
    (`PARTIAL_SHOT_LOCKED_MESSAGE`). 값이 같으면 다른 수정은 그대로 저장된다.
  - 결재 상세 진행 중 변경 버튼(`partial-shot` API)은 `docs/APPROVAL.md` 표 참고.
- **응답 필드**: 상세 응답(`RequestDocumentSerializer`)에 `partial_shot_locked`(요청자 기준, MASTER 는 false). 목록 응답에는 없다.
- **i18n(ko/en 동시 1개)**: `request.partial_shot_locked_notice`.
- **테스트**: `backend/api/tests.py::PartialShotLockTest`(7건), `frontend/src/pages/RequestPage/components/Step3.partialShotLock.test.tsx`.
  러너 `X-15`(반려 후 편집 저장)·`X-16`(O 생략 회차 진행 중 버튼).
- **수동 검증**: 1회차 OVL 합의 → PHPSI 반려된 문서를 작성자로 `/request` 편집 → STEP4 'OVL 정보' 탭 →
  Partial Shot O/X 가 눌리지 않고 🔒 안내가 보이면 정상. MASTER 로 같은 화면을 열면 토글이 눌려야 한다.

### 기능 변경 (2026-10-28 — J-ayer·O-ayer·bb 표 SP 순서 자동 정렬 + 수동 정렬 버튼 폐지)

- **의도(사용자)**: 세 표 모두 SP 값 순서대로 작성·저장돼야 한다. 사용자가 직접 정렬하지 않아도 '다음' 단계로 넘어가거나 '상신'할 때 자동으로 맞춘다.
- **결정(사용자)**
  - 비교 규칙: 기존 STEPSEQ 규칙(`splitStepseq`) — 접두어(대소문자 무시) → 숫자 앞 4자리 → 나머지 자리. 흐름도 검증·백엔드 Step 목록 정렬(`views.py _stepseq_sort_key`)과 같다.
    예: `AAAA0100 < AAAA1234 < AAAA12345 < AAAA1235`. 접두어가 다르면 접두어 순으로 먼저 묶인다.
  - 시점: STEP3(J) 통과 시 J, STEP4(O) 통과 시 O, '상신'(검증 통과 후 확인 모달 열기 전) 시 J·O·bb 모두. '이전'·임시저장은 정렬하지 않는다.
  - SP 가 비었거나 규칙으로 읽을 수 없는 행은 **맨 위**. 같은 SP 끼리·맨 위 행끼리는 기존(화면) 순서 유지.
  - 수동 정렬 버튼 제거: J/O 툴바 `STEP 정렬` 토글, bb 결과 표 SP 헤더 클릭 정렬(🔼).
- **구현**
  - `helpers.ts`: 순수 함수 `sortRowsBySp(rows, getSp)` — 입력 배열 순서를 기존 순서로 삼아 안정 정렬하고 `sortOrder` 를 0,1,2… 로 다시 매긴다(행 id 불변 → bb 매핑·이력 비교 id 짝짓기 영향 없음).
  - `index.tsx`: `sortJayerRowsBySp`/`sortOayerRowsBySp`(sortOrder 순으로 놓은 뒤 `sp` 기준)·`sortBbRowsBySp`(배열 순서 그대로 `ss` 기준).
    `goToStep` 에서 s=3·4 검증 통과 직후(인디케이터로 여러 단계를 건너뛸 때도 지나가는 단계마다), `handleSubmitClick` 검증 통과 직후 호출.
    `buildEnrichedForm` 은 토글 정렬 대신 `sortOrder` 순으로 저장. `jayerSortBySp`/`oayerSortBySp` state·`handleSortBbRows` 삭제.
  - `Step2.tsx`/`Step3.tsx`: `STEP 정렬` 버튼·관련 props 삭제, 표는 항상 `sortOrder` 순. `Step4.tsx`: SP 헤더 `onClick`·`title`·🔼·`data-tour="bb-sp-sort"` 삭제.
  - 가이드 투어(`useStepGuideTour.ts`): STEP5 'SP 헤더 클릭 — SEQ 기준 정렬'(`s5g3b`) 그룹·`makeBbSortDemoRows` 삭제 → STEP5 그룹 4→3개, `s5g3` 는 SP 순 샘플(`makeTourBbRows`).
  - i18n(ko/en 동시 삭제): `request.btn_sort_by_step`, `request.bb_sort_title`, `guide.tour.step.groups.s5g3b`.
- **주의**
  - 임시저장 문서는 다시 열어도 곧바로 정렬되지 않는다 — 그 단계에서 '다음'을 누르거나 상신할 때 정렬된다.
  - bb 이력 비교는 회차 사이 겹치는 행 id 가 하나도 없을 때만 위치로 짝짓는다 — 그런 회차에서는 정렬로 순서가 바뀐 행이 '변경'으로 보일 수 있다.
  - 백엔드는 정렬하지 않는다(API 직접 상신은 정렬되지 않음).
- **검증**: `helpers.test.ts` `sortRowsBySp` 5건, 신규 `RequestPage/spAutoSort.test.tsx` 5건(STEP3 '다음' J 정렬·O 미정렬 / '이전' 미정렬 / STEP4 '다음' O 정렬 /
  '상신' 세 표 정렬 / bb SP 헤더 정렬 없음 — 동작 3건은 수정 전 실패·수정 후 통과 확인). `npx tsc --noEmit` 0건, 프론트 전체 47 suites / 641건 통과, 변경 파일 ESLint 신규 경고 0.
  결재 흐름 무관 — `approval_cases` 러너 대상 아님.
- **수동 검증 시나리오**
  1. [`/request` → STEP1~2 입력 → STEP3 J-ayer] → [기대: 툴바에 `STEP 정렬` 버튼이 없다. 표는 조회된 순서 그대로.]
  2. [STEP3 에서 `다음`] → [`이전` 으로 STEP3 복귀] → [기대: J 행이 SP 오름차순(자릿수가 달라도 앞 4자리 기준), SP 빈 행은 맨 위.]
  3. [STEP4 O-ayer 'OVL Layer 목록'에서 `STEP 정렬` 이 없는지 확인 → `다음` → `이전`] → [기대: O 행이 SP 오름차순.]
  4. [STEP5 에서 매핑·자동 채움을 SP 와 다른 순서로 적용 → 'bb 정보 (적용 결과)' SP 헤더를 클릭] → [기대: 아무 일도 일어나지 않고 🔼 가 없다.]
     → [`📤 상신` 클릭(확인 모달이 열림)] → [기대: 모달 뒤 bb 결과 표가 SP 순으로 바뀌어 있다. 상신 후 결재 현황 상세 JOB/OVL/BB 탭도 SP 순.]
  5. [STEP3 에서 `이전`] → [기대: 순서가 바뀌지 않는다.]
  6. [STEP5 영상 가이드] → [기대: 3개 그룹(자동 채움 / 매핑 / bb 정보 표)만 나오고 'SP 헤더 클릭' 그룹이 없다.]
  - 실패 신호: '다음' 후에도 순서가 그대로 / 상신된 문서 상세에서 SP 순이 아님 / 빈 SP 행이 맨 아래.

### 버그 수정 (2026-10-27 — J/O ST 일괄 버튼('전체 O'·'전체 X'·'초기화')이 반대편 표로 전파되지 않던 문제)

- **증상(재현 테스트로 확인)**: J(또는 O) 툴바 `전체 X` 를 눌러도 같은 layerid 의 반대편 행은 ST 가 그대로였다.
  2026-08-25 항목(시나리오 3)은 전파를 기대했지만, 2026-09-14 수정이 전파 대상 layerid 를 "클릭 후 참여행"으로 고르게 하면서
  `전체 X` 직후엔 참여행이 0개가 돼 전파가 끊겼다. 또 반대편 대상도 참여행(ST X 아님)만 골라, 반대편이 이미 X 면 `전체 O`·`초기화`도 닿지 않았다.
- **결정(사용자)**: ST 일괄 버튼은 반대편 표에서 ST X 행도 대상으로 삼아, `전체 X`·`전체 O`·`초기화` 모두 양쪽 표가 함께 움직이게 한다
  (2026-08-25 `전체 X` 전파 + 2026-09-14 `전체 X → 전체 O` 되돌리기 두 결정을 함께 지킨다).
- **수정** (`index.tsx`): 새 내부 함수 `bulkCrossTargetIds(field, updatedRows, otherRows)` 로 `handleJayer/OayerSetAll`·`handleJayer/OayerResetField` 4곳의 전파 대상을 고른다.
  - **ST 버튼**: 이 표에서 값이 바뀐 행(기등록/layer삭제/미진행 제외 전체)의 layerid → 반대편에서 **ST X 행까지 포함해**(기등록/layer삭제/미진행만 제외) 그 layerid 행이 정확히 1개일 때 전파.
  - **요청 기준 버튼(전체 신규·차용·초기화)**: 종전 그대로 — 클릭 후 참여행 기준, 반대편 참여행 1개일 때만.
  - 전파로 X 가 되는 반대편 행은 요청 기준·제품 이름·STEP(J 는 ID 도)을 비운다(이미 X 였던 행은 비우지 않음). O→J 로 X 가 된 J 행은 bb 매핑을 푼다.
- **바뀌지 않은 것**: 한 행씩 바꾸는 편집(`handleJayerChange`/`handleOayerChange`)·붙여넣기·필터 적용의 전파 규칙. 한 행씩 X→O 로 바꾸는 것은 종전대로 반대편에 전파되지 않는다.
- **동작 차이 주의**: ST 버튼의 반대편 대상이 "참여행 1개"에서 "기등록/layer삭제/미진행이 아닌 행 1개"로 넓어졌다. 한 layerid 에 반대편 행이
  O 1개 + X 1개 있으면 예전엔 O 행에 전파됐지만 이제는 후보가 2개라 전파하지 않는다.
- **테스트**: `RequestPage/stNocRule.test.tsx` 5건 추가 — J/O `전체 X` 전파(수정 전 실패 → 수정 후 통과), J/O `전체 X → 전체 O` 되돌리기, O `전체 X → ST 초기화`.
  `npx tsc --noEmit` 에러 0건, 프론트 전체 46 suites / 631건 통과. 결재 흐름 무관 — `approval_cases` 러너 대상 아님.
- **수동 검증 시나리오** (J·O 에 같은 layerid 행이 하나씩 있는 문서)
  1. [STEP3 J-ayer 툴바 ST_J `전체 X`] → [`다음` → STEP4 O-ayer] → [기대: 같은 layerid 의 O 행도 ST X·회색, 요청 기준·제품 이름·STEP 이 비어 있다.]
  2. [`이전` → STEP3 `전체 O`] → [`다음` → STEP4] → [기대: O 행도 ST O 로 돌아와 있다(요청 기준은 빈 칸 — 다시 골라야 한다).]
  3. [STEP5 에서 J 행을 bb 에 매핑 → STEP4 O-ayer ST_O `전체 X`] → [STEP3: J 행 ST X / STEP5: 그 J 행의 bb 행이 사라졌다.]
  4. [STEP4 `전체 X` 후 ST 의 `초기화`] → [STEP3: 같은 layerid 의 J 행 ST 도 빈 칸.]
  - 실패 신호: 한쪽 표만 바뀌고 반대편 ST 가 그대로 / `전체 O` 후 반대편이 X 로 남음 / ST X 인 J 행의 bb 행이 STEP5 에 남음.

### 버그 수정 (2026-10-27 — O→J ST 'X' 전파 시 J 행 bb 매핑이 풀리지 않던 문제)

- **증상(재현 테스트로 확인)**: STEP4 O-ayer 행 하나의 ST 를 X 로 바꾸면 같은 layerid 의 J-ayer 행도 X 로 바뀌고 요청 기준·제품 이름·STEP·ID 가
  비워지지만, 그 J 행에 매핑된 bb 행은 결과 표에 그대로 남아 저장·상신됐다. J 에서 직접 X 로 바꾸면 매핑이 풀린다(`handleJayerChange`).
  J 행이 검증 대상에서 빠지므로 상신이 막히지는 않았다.
- **결정(사용자)**: J 의 ST 가 X 가 되면 어느 경로든 bb 매핑이 풀리는 것이 맞다.
- **수정**: `index.tsx` `handleOayerChange` 의 O→J st/new_or_copy 전파에서 대상 J 행의 ST 가 X 가 되면 `unmapIfMapped([target.id])` 호출.
  bb 행이 지워지고 그 J 행은 STEP5 '원본 데이터 목록'에 다시 나타난다.
- **테스트**: `RequestPage/stNocRule.test.tsx` 에 1건 추가 — O 행 SP01 의 ST 를 X → 저장 payload 에서 j1 이 X·필드 초기화, bb 행은 j2 것만 남는다.
  수정 전 실패 / 수정 후 통과 확인. `npx tsc --noEmit` 에러 0건, 프론트 전체 46 suites / 626건 통과. 결재 흐름 무관 — `approval_cases` 러너 대상 아님.
- **수동 검증 시나리오**
  1. [`/request` → STEP1~3 입력, STEP5 에서 J 행 하나(layerid A)를 bb 에 매핑 → `이전` 으로 STEP4 O-ayer 'OVL Layer 목록'] →
     [layerid A 인 O 행의 ST 칸에서 `X` 선택] → [`이전` 으로 STEP3: 같은 layerid 의 J 행이 ST X·회색, 요청 기준·제품 이름·STEP·ID 가 비어 있다] →
     [`다음` 두 번으로 STEP5: 'bb 정보 (적용 결과)' 표에서 그 J 행의 bb 행이 사라져 있다. 그 J 행은 ST X 라 원본 목록에도 나오지 않는다.]
  2. (대조) [STEP3 에서 같은 J 행의 ST 를 직접 X] → [STEP5 결과가 1번과 같다.]
  - 실패 신호: STEP5 결과 표에 ST X 인 J 행의 bb 행이 남아 있다.

### i18n 정리 (2026-10-27 — J/O-ayer·bb 관련 하드코딩 문구 → i18n 키 / STEP3·4 검증 주석 정정)

- **의도(사용자)**: J-ayer·O-ayer·bb 표 기능 점검 중 발견한 규칙 G 위반(하드코딩 한글)과 실제 동작과 어긋난 주석을 고친다.
  범위는 **J/O/bb 관련 문구만**이다(MAP 정보·이미지 업로드·상신 결과 토스트 등 `validate()` 의 다른 하드코딩 문구는 이번 범위 밖 — 그대로 남아 있다).
- **바꾼 것** (`index.tsx`)
  - `handleFilterDeleteConfirm` / `handleFilterAllDeleteConfirm`(J/O 필터 삭제 토스트) → `request.filter_delete_toast`(`{{label}}`) / `request.filter_all_delete_toast`
  - `validate(4)` Partial Shot 미선택 토스트 → `request.partial_shot_required`(`$t(request.partial_shot)` 중첩)
  - `validate(5)` bb 미매핑 오류(`errors.jayer_mapping` + 토스트) → `request.jayer_mapping_required`
  - STEP3·4 검증 블록 위 주석: "행 단위 필수값 검증을 두지 않는다(행은 선택사항)" → 실제 동작대로
    "모든 행의 ST·요청 기준 필수 + 짝 일치(`addStNocError`), 그 밖의 칸은 차용 행만 필수"로 정정(동작 변경 없음).
- **i18n(ko/en 동시 4개)**: `request.filter_delete_toast`, `request.filter_all_delete_toast`, `request.partial_shot_required`, `request.jayer_mapping_required`.
  ko 문구는 예전 하드코딩 문구와 **글자 그대로 같다** — 한국어 화면에서는 보이는 것이 달라지지 않는다. 영어 화면에서 영문으로 나온다.
- **검증**: `npx tsc --noEmit` 에러 0건(변경 전 0건), 프론트 전체 46 suites / 625건 통과. i18next 로 ko/en 4개 키 렌더 결과 확인.
  결재 흐름 무관 — `scripts/approval_cases` 러너 대상 아님.
- **수동 검증 시나리오** (한국어/영어 각각 — 상단 바 사용자 메뉴 드롭다운에서 언어 전환)
  1. [`/request` → STEP1~3 입력 → STEP4 O-ayer 'OVL 정보' 탭에서 Partial Shot 을 고르지 않고 `다음`] →
     [기대: ko `Partial Shot 계측 필요: 필수 선택 항목입니다.` / en `Partial Shot Measurement Required: This selection is required.` 토스트]
  2. [STEP5 뼈찜 정보에서 원본 데이터 목록에 미매핑 행을 남긴 채 `상신`] →
     [기대: 표 위 빨간 문구와 토스트가 ko `모든 원본 데이터에 Backbone을 매핑해야 상신할 수 있습니다.` / en `Every source row must be mapped to a Backbone before submitting.`]
  3. [STEP3 J-ayer(또는 STEP4 O-ayer) `+ 필터` → 저장된 필터 하나 삭제 → 확인 / '전체 삭제' → 확인] →
     [기대: ko `필터 "이름"이 삭제되었습니다.`·`모든 필터가 삭제되었습니다.` / en `Filter "name" was deleted.`·`All filters were deleted.`]
  - 실패 신호: 토스트에 `request.xxx` 처럼 키 이름이 그대로 보이면 ko/en 키 누락이다.

### 기능 삭제 (2026-10-26 — J-ayer / O-ayer / bb 표 '+ 행 추가'와 J/O 행 `✕` 삭제 폐지)

- **의도(사용자)**: 표의 행은 **불러온 데이터로만** 만든다 — J/O 는 JOB FILE·OVL 자동 조회, bb 는 매핑·자동 채움.
  사용자가 빈 행을 새로 만들어 상신하지 않고, 불러온 행을 수정만 해서 작성한다.
  `✕` 는 '+ 행 추가'로 만든 행을 지우려고 있던 기능이라 함께 없앤다.
- **삭제한 것**
  - 화면: STEP3 J-ayer(`Step2.tsx`)·STEP4 O-ayer(`Step3.tsx`)·STEP5 bb(`Step4.tsx`) 표 아래 `+ 행 추가` 버튼,
    J/O 표 맨 오른쪽 `✕` 열(폭 36px `col`·빈 `th`·`td`). bb 의 `선택 원복` 버튼은 같은 줄에 그대로 남는다.
  - `index.tsx`: `handleJayerAddRow`·`handleOayerAddRow`·`handleBbAddRow`, `removeJayerRowById`·`removeOayerRowById`,
    `handleJayerRemoveRow`·`handleOayerRemoveRow`·`handleLayerRowRemoveConfirm`, `layerRowRemoveConfirm` 상태와 행 삭제 `ConfirmModal`.
  - `helpers.ts`: `layerRowHasInput`(행 삭제 확인에만 쓰임).
  - i18n(ko/en 동시): `request.bb_add_row_btn`, `request.layer_row_remove_title`, `request.layer_row_remove_msg`.
  - CSS: `.bulk-action-row .flow-table-add-btn`(이 버튼 전용). `.bulk-action-row`·`.flow-table-add-btn` 자체는 bb 원복 줄·문서 마크에서 계속 쓴다.
  - 테스트: `RequestPage/jayerOayerRowRemove.test.tsx` 파일 삭제(6건 모두 폐지 기능 검사),
    `refDocStConfirm.test.tsx` 의 "확정 뒤 J 표에 행을 추가하면 확정이 풀린다" 1건 삭제(값 변경으로 확정이 풀리는 경우는 같은 파일 다른 케이스가 검사).
- **남긴 것(사용자 결정 — 연계는 있지만 다른 용도가 있음)**: `loaded` 플래그·`LOADED_LOCK_COLS` 잠금, 옛 문서 `loaded` 보정
  (`r.loaded ?? !!r.updated`), `BB_MIRRORED_COLS` 변경 시 bb 매핑 해제, bb 체크박스·`선택 원복`, `makeJayerRow`/`makeOayerRow`/`makeBbRow`.
- **이미 저장된 수동 행(사용자 결정: 상신을 막지 않는다)**: 이전에 '+ 행 추가'로 만든 행이 든 임시저장·반려·중단 문서는
  그대로 불러와지고 편집·상신할 수 있다. 다만 `✕` 가 없어 **그 행을 지울 수는 없다**. 백엔드·저장 형식 변경 없음.
- **주의**: JOB FILE·OVL 조회가 0건이면 J/O 표가 빈 채로 남고 사용자가 채울 수단이 없다(이전에는 '+ 행 추가'로 넣을 수 있었다).
  이 문서의 옛 수동 검증 시나리오 중 '+ 행 추가'로 J/O 테스트 행을 만드는 것(예: 2026-10-16·2026-10-14 항목)은
  이제 불러온 행의 값을 쓰는 방식으로 바꿔 따라야 한다.
- **검증**: `npx tsc --noEmit` 에러 0건(변경 전 0건), 프론트 전체 44 suites / 608건 통과.
- **수동 검증 시나리오**
  1. [`/request` → STEP1 라인·조리법 등 입력 → STEP3 J-ayer] → [기대: 표 아래 `+ 행 추가` 가 없고, 행 오른쪽 끝 `✕` 열도 없다. 마지막 열은 `ID`.]
  2. [`다음` → STEP4 O-ayer 'OVL Layer 목록' 탭] → [기대: `+ 행 추가`·`✕` 가 없고 마지막 열은 `STEP`.]
  3. [`다음` → STEP5 뼈찜 정보 → 'bb 정보 (적용 결과)' 표] → [기대: 표 아래 `+ 행 추가` 가 없다. 행 체크박스를 하나 고르면 `선택 원복 (1)` 버튼은 그대로 나온다.]
  4. [불러온 J/O 행의 ST·요청 기준·제품 이름·STEP·ID 편집, 엑셀 붙여넣기] → [기대: 이전과 같이 동작한다(붙여넣기로 행이 늘지 않는다).]
  5. (옛 문서) [이전에 '+ 행 추가'로 만든 행이 든 임시저장 문서를 다시 열기] → [기대: 그 행이 그대로 보이고 모든 칸을 편집할 수 있지만 `✕` 는 없다. 상신은 막히지 않는다.]
  - 실패 신호: 표 오른쪽에 빈 열이 남아 있거나, 헤더와 본문 열이 한 칸씩 어긋나 보이면 `colgroup`/`th` 정리가 잘못된 것이다.

### 기능 변경 (2026-10-27 — STEP2 MAP 정보: CLONE/EXISTING 에서도 Map Option TSV(4번)는 고를 수 있다)

- **배경(사용자 결정)**: TSV 적용 여부는 원본 MAP 과 상관없이 의뢰마다 다르게 정해질 수 있다. 그런데 CLONE/EXISTING 은
  Map Option 10개가 모두 잠겨(`isMapRegistered`) TSV 를 고를 수 없었다.
- **변경**: `RequestPage/constants.ts` 에 `MAP_OPTIONS_EDITABLE_WHEN_REGISTERED`(= `['tsv']`)와 `isMapOptionLockedWhenRegistered()` 를 두고,
  `StepMap.tsx` Map Option 버튼 잠금을 `isMapRegistered && isMapOptionLockedWhenRegistered(옵션)` 으로 바꿨다.
  CLONE/EXISTING 에서 4번(TSV)만 열리고 나머지 9개는 그대로 잠긴다. EDS Backside ↔ 3번 YES 잠금 규칙은 그대로다.
  - 다른 옵션도 풀어야 하면 이 목록에 필드 이름을 추가하면 된다(작성 화면·상세 보기·export 가 함께 따른다).
- **연동**: 상세 보기·export 의 잠금 항목 경고(`docs/APPROVAL.md` 2026-10-27 항목)는 이 목록의 옵션을 잠금 항목으로 보지 않는다 —
  TSV 만 적용이면 경고 없이 `4번`, 잠기는 옵션(예: 9번)이 함께 적용이면 종전대로 `⚠ 잠긴 항목에 값 있음`.
- **변경 없음**: MAP 목적을 바꾸면 TSV 도 다른 MAP 정보와 함께 `미적용`으로 초기화된다(`mapInfoDefaults`). R(+RV)/고정 후결자 합의 이력이
  생기면 TSV 도 다른 MAP 정보와 함께 잠긴다(`MAP_INFO_FIELDS`, 백엔드 무변경). 가이드 데모(`guideDemos/Step2MapTypeDemo.tsx`)의
  EXISTING 시연은 기능 영역 전체를 흐리게 보여주는 그대로다(실제 동작 무관 — 이번 범위에서 제외, 사용자 결정).
- **테스트**: `mapTypeGate.test.tsx` (CLONE·EXISTING 에서 4번만 열림·저장값 `tsv='적용'`) /
  `PagedDetailView.lockedDefault.test.tsx` (TSV 만 적용 → 경고 없음, TSV+9번 → 경고 — 화면·export).
- **수동 검증**:
  1. [`/request` → STEP1 입력 → STEP2 MAP 목적 `CLONE`(또는 `EXISTING`)] → [기대: Map Option 중 `4번`만 눌리고 나머지 9개는 회색.]
  2. [`4번` 클릭 → 임시저장 또는 상신 → 결재 현황에서 그 문서 → `MAP 정보` 탭] → [기대: Map Option 카드에 `4번` 태그만 있고 ⚠ 경고 없음.]
  - 실패 신호: CLONE 에서 4번이 회색이거나, 4번만 적용한 문서에 `⚠ 잠긴 항목에 값 있음` 이 보인다.

### 기능 변경 (2026-10-22 — STEP2 MAP 정보: MAP 목적을 먼저 골라야 나머지 항목을 입력할 수 있다)

- **배경(재현 확인)**: MAP 목적(`map_type`)을 고르기 전에도 아래 항목이 전부 열려 있었다. 그 상태에서 지도 편차·예외 구역·X표시·Map Option 을
  입력한 뒤 CLONE/EXISTING 을 **처음** 고르면(`handleMapTypeSelect` 첫 선택 경로는 초기화하지 않는다) 값이 잠긴 채 그대로 저장됐다.
  재현 결과: `{"map_type":"CLONE","map_change":"변경 있음","map_value_x":"12",…,"ea_change":"변경 있음","ea_value":"777","mshot_change":"삭제","tsv":"적용"}`.
  상세 보기(`PagedDetailView` R 탭)는 CLONE/EXISTING 의 지도 편차·예외 구역을 저장값과 무관하게 "없음"으로 보여주는데, 백엔드
  `requires_sales_agreer()` 는 저장값(예외 구역 777)으로 영업 합의자를 필수로 만든다 — 화면과 결재 판정이 어긋났다.
  (2026-10-27 후속: 상세 보기·export 는 이제 잠금 항목이 실제로 기본값일 때만 "없음"을 보이고, 아니면 저장값 + "⚠ 잠긴 항목에 값 있음"을
  보인다 — `docs/APPROVAL.md` 2026-10-27 항목 참조.)
- **변경(사용자 결정 — Step1 게이트와 같은 방식)**: `StepMap.tsx` 에서 MAP 목적 아래 영역 전체를 `<fieldset disabled={!detail.map_type}>` 로 묶고,
  미선택이면 MAP 목적 버튼 아래에 안내 문구(`request.step2_map_type_gate_hint`)를 띄운다.
  - fieldset 은 `display: contents` + 테두리·여백 0(`GATE_FIELDSET_STYLE`)이라 `form-grid` 배치·모양은 그대로다.
  - 항목마다 `disabled` 조건을 붙이지 않고 영역 단위로 잠그므로, **이 영역에 새 입력칸을 추가해도 따로 처리 없이 함께 잠긴다.**
    브라우저가 안쪽 input/select/button 을 모두 비활성화하므로 키보드(Tab) 입력도 막힌다(`pointer-events` 방식과 다름).
  - MAP 목적 버튼 자체는 영역 밖이라 계속 고를 수 있다. MAP 삭제 모드는 이 영역을 원래 렌더하지 않으므로 영향이 없다.
- **자동 선택 경로와의 연동** — 판정은 값(`detail.map_type`)만 본다. 별도 플래그가 없으므로 값이 채워지는 즉시 풀린다.

  | 경로 | 동작 | 게이트 |
  |---|---|---|
  | 자동 MAP 매칭 → EXISTING (`index.tsx` 라인/제품 effect) | `map_type=EXISTING` + 원본 채움 | 즉시 해제. `existingAutoLocked` 는 MAP 목적 버튼·원본 2칸만 잠그므로 Final·C가문·PY·CC 는 입력 가능 |
  | └ 응답 전에 STEP2 진입 | `map_type` 빈 값 | 잠김 → 응답 오면 해제. 그 전에 사용자가 고르면 그 값 유지(`if (prev.map_type) return prev`) |
  | └ 조회 실패 / 미등록 제품 | `map_type` 빈 값 | 잠김. MAP 목적 버튼은 열려 있어(`existingAutoLocked` 거짓) 고르면 해제 — 막히는 상태 없음 |
  | └ 자동 EXISTING 뒤 Step1 을 미등록 제품으로 변경 | MAP 정보 전체 초기화(`mapInfoDefaults`) | 다시 잠김(값도 초기화돼 잔존 없음) |
  | 요청 목적 MAP 삭제 / 해제 | `map_type='삭제'` 고정 / 빈 값 | 영역 미렌더 / 다시 잠김 |
  | 요청 목적 ADI CD 변경 | StepMap 미렌더 | 무관 |
  | 저장 문서 다시 열기 | 저장된 `map_type` | 값 있으면 열림 |
  | 가이드 투어(`makeTourDetail`) | `map_type='NEW'` 로 시작 | 열림 |

- **변경 없음(사용자 결정)**: MAP 목적이 비어 있는데 아래 값이 이미 들어 있는 **기존 임시저장**은 그대로 둔다(다시 열면 잠긴 채 보이고,
  MAP 목적을 고르면 그 값이 남는다 — 첫 선택 초기화는 이번 범위가 아니다). 상세 보기 R 탭 표시 개선(접기·"원본 따름")은 이 작업 후 다시 검토한다.
- **i18n**: `request.step2_map_type_gate_hint` (ko/en 동시 추가).
- **검증**: `tsc --noEmit` 에러 0 / 프론트 `npm test` 44 suites · 599 tests 통과 — `mapTypeGate.test.tsx` 7건 추가
  (미선택 잠금·안내 문구 / 잠긴 상태의 Map Option·Final 클릭 미반영 / NEW·CLONE·EXISTING 직접 선택 해제 / 자동 매칭 EXISTING 에서
  C가문 Yes·PY·CC·Final 입력 후 저장 / 자동 매칭 조회 실패 시 버튼 선택으로 해제). 게이트를 뺀 코드로 돌리면 게이트 관련 3건이 실패함을 확인.
  개발 서버(Chromium)에서 MAP 영역 입력칸 잠김 수: 미선택 21/21 · NEW 1/21(예외 구역 값 칸은 '변경 없음'이면 원래 잠김) ·
  CLONE 18/23 · 자동 EXISTING 35/40(열린 5칸 = C가문·PY·CC·Final YES/NO).
- **잠긴 입력칸 모양 (후속, 사용자 결정 — 앱 전체 적용)**: 그동안 `.form-control:disabled` 전용 스타일이 없어 잠긴 드롭다운·입력칸이
  열린 칸과 똑같이 하얗게 보였다(버튼만 회색). `global.css` 에 `.form-control:disabled { background-color: var(--bg-secondary);
  cursor: not-allowed; opacity: 0.6 }` 를 추가해 `AutocompleteInput` 잠금 모양과 통일했다. select 화살표(`background-image`)가 지워지지
  않도록 `background` 단축 속성이 아니라 `background-color` 만 바꾼다.
  - 영향 범위: `.form-control` 을 `disabled` 로 쓰는 모든 화면(의뢰서 작성 Step1·StepMap·C가문 행, 결재 현황·권한 관리·VOC·가이드·홈의
    모달/필터 등). 동작은 그대로이고 모양만 바뀐다. 의뢰서 작성 Step1 첫 화면(라인 선택 전)에서는 아직 입력할 수 없는 14칸이 회색으로 보인다.
  - `mapInfoLocked`(R 합의 후 중단 문서)처럼 영역 전체에 이미 흐림(opacity 0.6)이 걸린 곳의 잠긴 칸은 두 번 흐려져 더 옅게 보인다
    (`AutocompleteInput` 잠긴 칸도 원래 같은 동작).
- **수동 검증 시나리오** (`http://localhost:10011`):
  1. [의뢰서 작성 → Step1 에서 MAP 이 **등록되지 않은** 라인·제품 선택 → '다음'] → [기대: MAP 목적 아래에 "MAP 목적을 먼저 선택하면
     나머지 항목을 입력할 수 있습니다." 문구. Final YES/NO·Map Option 버튼이 회색이고, 드롭다운을 눌러도 열리지 않는다.
     실패 신호: 지도 편차 드롭다운이 열리거나 Map Option 이 눌린다.]
  2. [1번 화면에서 NEW 클릭] → [기대: 문구가 사라지고 모든 항목을 입력할 수 있다.]
  3. [1번 화면에서 CLONE 클릭] → [기대: 문구가 사라지고 원본 위치·원본 제품·Final·Only C가문 제품을 입력할 수 있다.
     지도 편차·예외 구역·X표시·3번·Map Option 은 기존처럼 잠겨 있다.]
  4. [의뢰서 작성 → Step1 에서 MAP 이 **등록된** 라인·제품 선택 → '다음'] → [기대: EXISTING 이 자동 선택되고 문구가 없다. MAP 목적 버튼·
     원본 2칸은 잠기고, Final YES 클릭·GDS 추가, Only C가문 제품 Yes → PY 적용 여부·CC 적용 여부 선택이 된다.
     실패 신호: EXISTING 이 선택됐는데 Final·C가문이 잠겨 있다.]
  5. [요청 목적 'MAP 삭제' 선택 → '다음'] → [기대: 기존과 같이 '삭제'가 선택된 채 MAP 삭제 이유 입력칸만 보인다(문구 없음).]

### UI 변경 (2026-10-21 — 참조 요청서 변경전/변경후 표 컬럼 폭 고정)

- **배경(사용자)**: 변경전/변경후 표에 값을 입력하거나 '미등록' 칸을 펼치거나 종류·구분 배지가 생기면 컬럼 폭이 다시 계산돼 표가 들썩였다.
  처음 그려진 폭을 그대로 유지하고, 긴 값은 칸 안에서 줄바꿈되게 한다(사용자 결정). 작성 화면과 상세 화면 모두 적용(사용자 결정).
- **변경**: `.ba-result-table` 에 `table-layout: fixed`(최소 폭 1000px — 좁은 화면은 기존처럼 가로 스크롤), `td` 는 `white-space: normal; word-break: break-all`.
  `<colgroup>` 으로 구분(90px)·종류(110px)·버튼(60px, 작성 화면만)을 고정하고 데이터 칸(공정ID/SP/SD/PP/layer ×2)은 남은 폭을 똑같이 나눈다.
  - 작성 화면 `BeforeAfterPanel.tsx` / 상세 화면 `PagedDetailView.tsx` `MergePairsTable`.
- **한계**: 작성 화면 칸은 `<input>` 이라 글자가 여러 줄로 줄바꿈되지 않는다 — 폭은 고정되고 긴 값은 입력칸 안에서 가로로 스크롤된다.
  상세 화면(읽기 전용 텍스트)과 배지는 실제로 줄바꿈된다.
- **수동 검증**:
  1. [요청서 작성 → STEP1 상세 목적 'Layer 추가/삭제' → 참조 요청서 '없음' 표] → ['+ 행 추가' 후 변경후 칸에 긴 값 입력] → [기대: 입력 중 컬럼 폭이 바뀌지 않는다.]
  2. [결재 현황 → 참조 요청서가 있는 의뢰서 상세] → [기대: 변경전/변경후 표의 데이터 칸 폭이 같고, 긴 값은 칸 안에서 줄바꿈된다.]

### 버그 수정 (2026-10-20 후속 — '이력 바로 등록' 검증 기준 = lastStep / 참조 요청서 '확정' 요청 기준 충돌 행 표시)

- **배경**: 위 '오류 위치로 이동' 작업 중 발견 보고 2건 → 사용자 결정: 둘 다 1번(지금 고친다).
- **'이력 바로 등록'(`handleDirectHistoryClick`)**: `validate(5)` → **`validate(lastStep)`**(상신 버튼과 같은 기준). 이동 대상 기본값도 `lastStep`.
  수정 전에는 ADI CD 변경(STEP1 이 마지막)·Only MAP·MAP 삭제(STEP2) 문서도 STEP5 검사를 돌아, ADI CD 문서가
  "모든 원본 데이터에 Backbone을 매핑해야 상신할 수 있습니다." 로 막혔다(테스트로 재현 확인).
- **참조 요청서 요청 기준 충돌 행 표시**: 처음에는 '확정'에서 충돌이 나면 막고 표시하도록 했으나, main 에 먼저 들어간 #624(사용자 결정:
  재확정 시 'O' 가 될 행의 기등록/layer삭제/미진행 요청 기준은 **비우고 확정**)와 충돌해 **#624 방식을 따른다**(사용자 결정, merge 시 정리).
  → '확정'은 이 오류를 내지 않는다. 충돌로 막히는 곳은 **상신 안전망**(`addBaGateError` 의 `merge_noc_conflict` → STEP1 이동)뿐이며,
  그때 충돌을 일으키는 행(`helpers.ts` `findRefDocNocConflictPairIds` — `computeRefDocStTargets` 판정 재사용)의 **변경후 4칸**에
  빨간 테두리 + `field-error-target` + 툴팁(`request.ba_noc_special_conflict`)을 달아 그 칸으로 스크롤한다(표 칸이라 깜빡임 없음).
  표시는 오류가 난 뒤에만 하고, 충돌을 고치면 칸 표시는 바로 사라진다(표 아래 문구는 다음 검증 때 사라진다).
- **i18n**: 새 키 없음.
- **검증**: `tsc --noEmit` 에러 0 / 프론트 `npm test` 통과 — `errorScrollTarget.test.tsx` 3건 추가(이력 바로 등록·충돌 행 칸 표시·충돌 헬퍼). 이력 바로 등록 테스트는 수정 전 코드로 실패 확인.
- **수동 검증 시나리오** (`http://localhost:10011`):
  1. [MASTER 로그인 → 요청 목적 'ADI CD 변경' 의뢰서 작성(변경전/변경후 표 채움) → '📋 이력에 바로 등록'] → [기대: 상신일·결재 완료일 모달이 뜬다. 실패 신호: "Backbone을 매핑해야…" 토스트.]
  2. ['확정' 시 충돌 행 요청 기준 비움 동작은 아래 '참조 요청서 재확정'(#624) 항목의 시나리오 참조. 충돌 행 칸 표시는 상신 안전망(정상 화면 흐름에서는 확정 뒤 요청 기준을 바꿀 수 없어 재현이 어렵다)에서만 나타난다.]

### 버그 수정 (2026-10-20 — 검증 오류 시 맨 위로만 올라가던 곳을 "오류 위치로 이동 + 빨간 표시 + 에러 토스트"로 통일)

- **의도(사용자)**: 의뢰서 작성 오류가 어디서 나든 **오류난 곳으로 이동 → 빨간 상자로 표시 → 에러 토스트**가 똑같이 동작해야 한다.
  실제로 겪은 곳: O-ayer 'OVL 정보' 탭에서 '다음'을 눌렀을 때 O 표 오류 칸으로 가지 않음, STEP1 참조 요청서 표.
- **원인**: `scrollToFirstError` 는 화면의 첫 `.form-error`(문구) / `.field-error-target`(표 칸)으로 이동하고, **못 찾으면 맨 위로 올라간다.**
  1. STEP4 는 Partial Shot 오류일 때 'info' 탭으로 바꾸는 코드만 있고 **'table' 탭으로 돌아가는 코드가 없어**, 정보 탭을 보던 중 O 표 오류는 표가 화면에 없었다
     (J-ayer 는 탭이 없어 문제없음).
  2. 화면에 표시가 없는 오류 키: 참조 요청서 표 `merge_unmatched_after`·`merge_pairs`·`merge_pairs_blank`·`merge_confirm`·`merge_noc_conflict`,
     ADI CD `adi_cd_before`·`adi_cd_after`·`adi_cd_extra_targets`, STEP3 `validation_system`.
  3. 상신(마지막 단계)의 안전망 검사가 다른 단계(STEP1·3·4) 오류로 막으면 그 칸이 화면에 없었다.
- **수정**:
  - `scrollToFirstError(4)`: `helpers.ts` `hasOayerTableErrors`(ST/요청 기준 미입력·불일치, 차용 필수칸)가 참이면 **'table' 탭 우선**, 아니고 Partial Shot 이 비었으면 'info' 탭.
  - 강조 상자는 가장 가까운 **`[data-error-box]` 또는 `.form-group`**. 참조 요청서 블록·ADI CD 두 블록·Validation System 칸에 `data-error-box` 를 달아
    그 블록만 빨갛게 깜빡인다(전에는 `merge_ref_doc` 오류가 상세 목적 영역 전체 `.form-group` 을 깜빡였다 — 이제 참조 요청서 블록만).
  - 위 2 의 키를 해당 블록에 `.form-error` 문구로 표시: 참조 요청서는 표 **아래**(`constants.ts` `MERGE_PANEL_ERROR_KEYS` — 칸 표시가 있는
    PP 판정 불가·구분 불일치·J/O 대조 오류는 표 안 칸이 DOM 상 먼저라 지금처럼 그 칸으로 간다), ADI CD 는 각 표 아래, Validation System 은 토글 옆.
  - `validate()` 의 `redirectStep` 일반화(사용자 결정: 그 단계로 자동 이동): 현재 단계에 고칠 오류가 없으면 오류가 있는 **가장 앞 단계**.
    기존 Backbone 조합 영역·참조 요청서 미확정 → STEP1 이동은 이 규칙에 포함된다. '이력 바로 등록'도 `redirectStep` 을 따른다.
  - 표 셀(J/O 표·참조 요청서 칸)은 지금처럼 빨간 테두리 + 스크롤만, 깜빡임 없음(사용자 결정).
- **i18n**: 새 키 없음(기존 오류 메시지를 그대로 표시).
- **검증**: `tsc --noEmit` 에러 0 / 프론트 `npm test` 43 suites·587 tests 통과 — 신규 `errorScrollTarget.test.tsx` 7건
  (수정 전 코드로 돌리면 O-ayer 탭·참조 요청서·Validation System·ADI CD 4건 실패 확인).
- **수동 검증 시나리오** (`http://localhost:10011`):
  1. [의뢰서 작성 → STEP4 O-ayer 표에서 수동 행 ST 를 비워 둠 → 'OVL 정보' 탭 클릭 → '다음 →'] → [기대: '표' 탭으로 돌아가 그 행 ST·요청 기준 칸이 빨간 테두리로 보이는 위치로 스크롤 + 토스트. 실패 신호: 정보 탭에 머문 채 맨 위로 올라감.]
  2. [STEP4 O 표 정상 + Partial Shot 미선택 → '표' 탭에서 '다음 →'] → [기대: 'OVL 정보' 탭으로 바뀌고 Partial Shot 칸이 빨갛게 깜빡임.]
  3. [STEP1 상세 목적 'Layer 추가/삭제' → 참조 요청서 '없음' 표를 빈 행만 둔 채 '다음 →'] → [기대: 참조 요청서 블록으로 이동, 블록이 빨갛게 깜빡이고 표 아래 "1건 이상" 빨간 문구 + 토스트.]
  4. [요청 목적 'ADI CD 변경' → 변경전 표를 비운 채 '📤 상신'] → [기대: 변경전/변경후 표 블록으로 이동해 빨갛게 깜빡이고 표 아래 빨간 문구 + 토스트.]
  5. [STEP3 J 표에 판정 키워드(PLEL 등) 행이 있는데 Validation System 미선택 → '다음 →'] → [기대: 표 제목 줄의 Validation System 칸이 빨갛게 깜빡이고 옆에 빨간 문구 + 토스트.]
  6. [STEP5 에서 '📤 상신' 시 STEP3/4 오류만 남은 경우(예: 임시저장 복원 문서)] → [기대: 그 단계로 이동해 오류 칸이 보인다. STEP5 Backbone 매핑 오류가 함께 있으면 STEP5 에 머문다.]

### 기능 추가 (2026-10-20 — J/O-ayer 표 ST ↔ 요청 기준 짝 규칙 + '전체 X' 값 초기화)

- **의도(사용자)**: ST 와 요청 기준(`new_or_copy`)이 맞지 않는 조합(ST O + 기등록/layer삭제/미진행, ST X + 신규/차용)이 **저장·상신되지 않게** 한다.
  **모든 의뢰서**의 J/O 표에 적용한다(참조 요청서 유무 무관 — 사용자 결정). 백엔드는 바꾸지 않았다(사용자 결정: 프론트 차단).
- **규칙(`helpers.ts` `nocOptionsForSt`)**:
  | ST | 요청 기준 드롭다운 |
  |---|---|
  | `O`, `O (D)` (사용자 결정: O 계열) | 신규, 차용 |
  | `X` | 기등록, layer삭제, 미진행 |
  | 미선택(`''`) | 5개 전체 — 기등록/layer삭제/미진행을 고르면 **기존대로 ST 가 X** 가 된다 → **2026-11-06 변경: ST 공란이면 요청 기준 칸 비활성, ST 는 X 로 바뀌지 않는다** |
  `Step2.tsx`(J)·`Step3.tsx`(O) 의 요청 기준 `AutocompleteInput` `options` 를 `nocOptionsForSt(row.st)` 로 바꿨다(로컬 `NEW_OR_COPY_OPTIONS` 삭제).
- **차단(`helpers.ts` `findStNocMismatchViolations`, `index.tsx` `addStNocError`)**: 드롭다운 밖 경로(직접 타이핑·엑셀 붙여넣기·예전 임시저장/반려 문서)로 들어온 불일치 행을
  STEP3·STEP4 '다음'과 최종 상신(`validate(5)`)에서 막는다(사용자 결정). 요청 기준 칸 빨간 테두리(기존 키 `{table}_stnoc_{id}_new_or_copy`) +
  토스트 **`request.jayer_stnoc_mismatch`/`oayer_stnoc_mismatch`**(`{{count}}`행), 칸 오류 문구 `request.stnoc_mismatch_field_error`.
  ST·요청 기준 중 하나라도 비어 있는 행은 기존 공란 검사(`findEmptyStNocViolations`)가 잡으므로 이 검사에서는 뺀다. 목록에 없는 값(오타)은 대상이 아니다. 임시저장은 막지 않는다.
- **'전체 X' 값 초기화(발견 보고 → 사용자 결정 2)**: 툴바 '전체 X' 가 ST 만 바꾸고 요청 기준을 남겨 신규/차용 행이 모두 불일치가 되던 문제 —
  한 행씩 X 로 바꿀 때(`handleJayerChange`)와 같이 **활성이던 행**의 요청 기준·제품 이름·STEP(J 는 ITEM_ID 도)을 비우고 J 는 bb 매핑을 푼다
  (`handleJayerSetAll`/`handleOayerSetAll`). 이미 X 였던 행은 건드리지 않는다.
- **참조 요청서 확정과의 관계**: 확정으로 X 가 된 행은 요청 기준이 비워지고(2026-10-20 확정 기능), 이제 기등록/layer삭제/미진행 중에서만 고른다.
  ST 가 바뀌지 않으므로 X 행에서 요청 기준을 바꿔도 O 로 바뀌지 않는다(실행 확인).
- **영향(기존 동작 변화)**: X 행에 신규/차용이 저장된 임시저장·반려 문서는 STEP3/4 '다음'·상신에서 막힌다 — 요청 기준을 기등록/layer삭제/미진행으로 바꿔야 한다.
  결재 진행 중 문서·결재 흐름·백엔드 무변경.
- **i18n**(ko/en 동시 3개): `request.stnoc_mismatch_field_error`, `request.jayer_stnoc_mismatch`, `request.oayer_stnoc_mismatch`.
- **테스트**: `tsc --noEmit` 0 / 프론트 40 suites·555 tests 통과 — 신규 `stNocRule.test.tsx` 8건(구현 파일을 되돌리면 7건 실패, 나머지 1건은 기존 동작 대조군),
  `helpers.test.ts` 2건. 백엔드 무변경.
- **수동 시나리오**(`http://localhost:10011`):
  1. [의뢰서 작성 → STEP3 J-ayer 표] ST 가 O 인 행의 요청 기준 칸 클릭 → [기대: 드롭다운에 신규·차용만.]
  2. [ST 칸을 X 로 변경] → [기대: 요청 기준이 비워지고, 칸을 누르면 기등록·layer삭제·미진행만.]
  3. ~~['+ 행 추가'로 만든 ST 빈 행의 요청 기준 칸 클릭] → [기대: 5개 모두. '미진행' 선택 → ST 가 X 로 바뀐다.]~~ → 2026-11-06 변경: ST 공란이면 요청 기준 칸 비활성(위 2026-11-06 항목 시나리오 1·2).
  4. [ST X 행의 요청 기준 칸에 '신규'를 직접 타이핑(또는 엑셀에서 붙여넣기) → '다음'] → [기대: STEP3 에 머물고 요청 기준 칸 빨간 테두리 +
     "J-ayer 표 1행의 요청 기준이 ST 와 맞지 않습니다 — ST 가 O 이면 신규/차용, X 이면 미진행/기등록/layer삭제만 쓸 수 있습니다." 토스트.]
  5. [툴바 '전체 X'] → [기대: 모든 행 ST X, 요청 기준·제품 이름·STEP·ID 가 비워지고 Backbone 매핑이 풀린다. 요청 기준 칸은 기등록·layer삭제·미진행만.]
  6. [STEP4 O-ayer 표에서 1~5 반복] → [기대: 같은 동작(O 는 ID 칸 없음).]
  7. [예전에 ST X + 차용으로 임시저장한 문서 열기 → STEP3 '다음'] → [기대: 4 와 같은 오류. 요청 기준을 미진행 등으로 바꾸면 통과.]
  8. [언어 English 로 4 반복] → [기대: "… row(s) have a request basis that does not match ST …". 키 문자열이 보이면 실패.]
  - 실패 신호: ST O 행 드롭다운에 기등록 등이 보임 / 불일치인데 STEP4 로 넘어감 / '전체 X' 후 신규·차용 값이 남음.

### 기능 변경 (2026-10-20 — 참조 요청서 재확정: 'O' 가 될 행의 기등록/layer삭제/미진행 요청 기준은 막지 않고 비운다)

- **문제(사용자 보고)**: 확정 → STEP3/4 에서 X 행의 요청 기준을 미진행 등으로 채움 → STEP1 '변경'으로 그 행(A·B·C)을 판정 '추가'로 넣고 다시 '확정'하면
  `request.ba_noc_special_conflict` 토스트와 함께 확정이 막혔다. X 행에서는 기등록/layer삭제/미진행만 고를 수 있으므로(`nocOptionsForSt`)
  사용자가 규칙대로 넣은 값이 재확정을 막았고, 안내 문구("참조 요청서를 수정하세요")로는 풀 방법이 없었다.
- **변경(사용자 결정: ST 와 무관하게 무조건 비운다)**: `runRefDocConfirm`(`index.tsx`)은 `computeRefDocStTargets` 의 `nocConflicts` 로 막지 않고,
  그 행들의 요청 기준(`new_or_copy`)을 `''` 로 비운 채 ST 를 'O' 로 바꾼다. 지금 ST 가 X 인 행(이전 확정으로 X)뿐 아니라
  ST 가 O·빈칸인데 특수값이 든 행(예전 문서의 불일치 데이터)도 같이 비운다. 제품 이름·STEP·ITEM_ID 는 건드리지 않는다
  (X 행은 X 가 될 때 이미 비워졌다). 비워진 요청 기준은 STEP3/4 '다음'에서 기존 공란 검사(`findEmptyStNocViolations`)가 다시 채우게 한다(신규/차용).
- **바꾸지 않은 것**: `computeRefDocStTargets` 계산(주석만 갱신), 상신 안전망(`validate` 의 `merge_noc_conflict` — 확정 뒤 O 행에 특수값이 남는 경우만 막는다),
  ST=O 행에 특수값 입력·붙여넣기 차단, 백엔드 `_validate_ref_doc_st`(상신 시점엔 O + 신규/차용이라 통과), 결재 흐름, i18n.
- **테스트**: `tsc --noEmit` 0 / 프론트 42 suites·582 tests 통과 — `refDocStConfirm.test.tsx` 의 기존 "기등록이면 확정하지 않는다" 테스트를
  새 동작(비우고 확정, ST X·O 두 경우)으로 바꾸고, 사용자 시나리오 전체(확정 → STEP3 미진행 → '이전' → '변경' → 행 추가·변경후 입력 → 재확정) 테스트를 추가.
  `index.tsx` 수정을 되돌리면 이 3건이 실패한다. 백엔드 `manage.py test api` 735건 OK(백엔드 무변경).
  결재 흐름(상신·결재 액션·결재선)은 건드리지 않아 결재 케이스 러너는 돌리지 않았다.
- **수동 시나리오**(PP 접두사 `TEST1`=J):
  1. [`/request` → STEP1] 상세 목적 Layer 추가/삭제 → 변경후에 J 표 행 Z 값 입력 → **✔ 확정** → [기대: Z 만 ST=O, 나머지 J 행 ST=X·요청 기준 빈칸.]
  2. [STEP3 J-ayer 표] X 행 A·B·C 의 요청 기준을 '미진행'으로 → [기대: 선택됨.]
  3. ['이전'으로 STEP1 → 표 아래 **변경** → '행 추가' 3번 → 변경후 칸에 A·B·C 값 입력(판정 '추가') → **✔ 확정**]
     → [기대: 에러 토스트 없이 "참조 요청서 내용을 확정했습니다." 토스트.]
  4. [STEP3 J-ayer 표] → [기대: A·B·C 의 ST=O, 요청 기준 빈칸. 칸을 누르면 신규·차용만.]
  5. [A·B·C 요청 기준을 비운 채 '다음'] → [기대: 요청 기준 공란 오류로 STEP3 에 머문다. 신규/차용을 채우면 통과.]
  6. [STEP1 '다음' 확정 모달의 '확정'으로 3 을 해도] → [기대: 같은 결과(모달 확정도 같은 함수).]
  - 실패 신호: 3 에서 "layer 추가 행은 기등록/layer삭제/미진행을 요청기준이 될 수 없습니다…" 토스트 / 4 에서 '미진행'이 남아 있음.

### 기능 추가 (2026-10-20 — 참조 요청서 '없음': 변경전/변경후 표 '확정' → J/O 표 ST 결정·잠금 + 상신 서버 검증)

- **의도(사용자)**: 참조 요청서(변경전/변경후 표)가 켜져 있으면 J-ayer/O-ayer 표의 ST 는 참조 요청서 내용으로 정해져야 한다.
  변경후(추가·변경) 값과 같은 행만 ST=O, 참조 요청서에 없는 행은 모두 ST=X. 사용자가 ST 를 바꿀 수 없고, 바꾸려면 참조 요청서를 고친다.
  입력 도중 값이 지워지는 문제를 막으려고 **즉시 계산이 아니라 '확정' 버튼을 누르는 순간 계산**한다(사용자 결정).
- **적용 범위**: `merge_ref_mode==='none' && merge_applied && isMergePurposeSelected(other_purpose)`(사용자 결정: '없음'만). 프론트 `refDocStLocked`.
- **검증(기존 그대로)**: 판정 추가 → 변경후 값이 표에 있어야, 변경 → 변경전 없음·변경후 있음, 삭제 → 변경전 없음(`checkManualPairsAgainstLayers`, 2026-10-16).
- **ST 계산(`helpers.ts` `computeRefDocStTargets`)**: 구분(PP 접두사)의 표에서 변경후 4값(process_id·SP·SD·PP, 공백·대소문자 무시)과 같은 행 → `'O'`
  (`'O (D)'` 도 `'O'` 로 — 사용자 결정), 그 밖의 J/O 행 → `'X'`. 다른 구분 표는 전부 X(예: J 행만 있으면 O-ayer 표 전체 X — 사용자 결정).
  삭제 행만 있으면 J/O 전부 X. `'O'` 가 될 행의 요청 기준이 기등록/layer삭제/미진행이면 `nocConflicts`.
- **확정/변경(`BeforeAfterPanel.tsx`, `index.tsx` `runRefDocConfirm`)**:
  - 표 아래 **[✔ 확정]**: 기존 표 검사(`addBaGateError`)를 통과하면 ST 를 반영한다(2026-10-20 변경: `nocConflicts` 행은 막지 않고 요청 기준을 비운다).
    X 가 되는 활성 행은 ST 를 X 로 바꿀 때와 같이 **요청 기준·제품 이름·STEP(·ITEM_ID) 초기화 + bb 매핑 해제**(사용자 결정: 기존과 동일).
    `detail.merge_confirmed=true`(저장됨), 토스트 `request.toast_ba_confirmed`. 표는 읽기 전용(셀·행 추가·↺·✕·붙여넣기 잠금) + 안내 `request.ba_confirmed_notice`.
  - 확정 후 **[변경]**: `merge_confirmed=false` → 표 편집 가능. ST 는 다시 확정할 때까지 그대로 두고 계속 잠근다.
  - 요청 기준 충돌 시 에러 토스트 **`request.ba_noc_special_conflict`**("layer 추가 행은 기등록/layer삭제/미진행을 요청기준이 될 수 없습니다. 변경을 원하시면 참조 요청서를 수정하세요.").
    → **2026-10-20 변경**: 확정은 더 이상 이 충돌로 막지 않고 해당 행의 요청 기준을 비운다(위 '참조 요청서 재확정' 절). 이 토스트는 ST=O 행 입력·붙여넣기 차단과 상신 안전망에만 쓴다.
- **STEP1 '다음'(`goToStep`)**: 표가 켜져 있고 미확정이면 모달(`request.ba_confirm_modal_title`/`ba_confirm_modal_msg` "아직 확정이 되지 않았습니다. 현재 참조요청서의 내용을 확정하시겠습니까").
  확정 → `runRefDocConfirm` 성공 시 다음 렌더에서 원래 목적지로 이동(`refDocResumeTargetRef`), 실패 시 STEP1 에 머물고 오류 표시. 취소 → STEP1.
  표가 비었거나(빈 행만) 오류가 있으면 기존 관문(`ba_gate_manual_empty` 등)이 먼저 막는다(모달 전에 `validate(1)`).
- **확정 자동 해제(사용자 결정 A-1)**: 확정 후 J/O 표가 바뀌어 지금 ST 가 확정 결과와 어긋나면(`isRefDocStApplied` false — 행 추가, 대상 행 삭제·값 변경 등)
  `merge_confirmed=false` + warning 토스트 `request.toast_ba_confirm_released`. 대상이 아닌 X 행을 지우는 것처럼 ST 가 어긋나지 않는 변화는 확정을 유지한다.
  조리법 변경(J/O 재조회)·상세 목적 해제는 `clearMergeComparison` 이 확정까지 함께 푼다.
- **최종 상신(사용자 결정 B-1)**: `validate(lastStep)` 에서 미확정이면 `request.ba_gate_unconfirmed` 오류(`merge_confirm`). 오류가 STEP1 항목(참조 요청서·Backbone)뿐이면 STEP1 로 이동.
  확정 상태라도 `nocConflicts` 가 있으면 같은 충돌 문구로 막는다(안전망).
- **ST 잠금(표가 켜져 있는 동안 — 확정 여부 무관)**: ST 칸(`Step2`/`Step3` `stLocked`, 툴팁 `request.st_locked_by_ref_doc`), ST 전체 O/X/초기화, 필터 적용 버튼,
  셀 붙여넣기·Delete 의 ST 열(`isLayerCellLocked`), J↔O 동기화로 ST 가 바뀌는 것(ST 변경 자체를 막음),
  ST 가 O 인 행의 요청 기준을 기등록/layer삭제/미진행으로 바꾸는 입력·붙여넣기(되돌리고 에러 토스트). ST 가 X 인 행의 요청 기준은 자유롭게 바꿀 수 있다.
  상세 목적을 해제하면 잠금만 풀리고 ST 값은 그대로다(사용자 결정).
- **백엔드(`views.py` `_validate_ref_doc_st`, 사용자 결정: 구분은 저장된 `pair.table`)**: submit·resubmit·requester-resubmit·direct-approve 에서
  `_validate_bb_mapping` 직후 호출. 유효 행 1건 이상 / 변경전 없음 / 변경후 있음 / 대상 행 ST=='O'·나머지 ST=='X' / 대상 행 요청 기준 특수값 금지 → 어긋나면 400.
  `merge_confirmed` 플래그는 화면용이라 보지 않는다. 임시저장(PATCH)·peer-submit 은 검사하지 않는다. 상신 후 결재 상세의 필터 적용(TE_J/O 권한)은 그대로 허용(사용자 결정).
- **기존 문서**: `merge_confirmed` 키가 없으면 미확정으로 불러온다 → '다음'에서 확정 모달, 상신은 확정 전까지 막힌다.
- **i18n**(ko/en 동시 10개): `request.ba_confirm`·`ba_edit`·`ba_confirmed_notice`·`ba_confirm_modal_title`·`ba_confirm_modal_msg`·`ba_gate_unconfirmed`·
  `ba_noc_special_conflict`·`toast_ba_confirmed`·`toast_ba_confirm_released`·`st_locked_by_ref_doc`. (en 의 '확정'은 공용 '확인'(Confirm)과 겹치지 않게 "Finalize")
- **알려진 영향**:
  - X 가 된 행은 요청 기준이 비워지는데, 요청 기준은 X 행에도 필수(2026-09-09)라 STEP3/4 '다음'에서 X 행마다 요청 기준을 다시 채워야 한다(현재 동작 — 보고 후 결정 대기).
  - 결재 흐름 액션·결재선 생성은 바꾸지 않았다(상신 검증만 추가).
- **테스트**: `tsc --noEmit` 0 / 프론트 39 suites·545 tests 통과(신규 `refDocStConfirm.test.tsx` 12건, `helpers.test.ts` 8건).
  신규 통합 테스트는 구현 파일을 되돌리면 12건 중 11건 실패(나머지 1건은 잠금 해제 대조군). 기존 테스트 중 '없음' 확정 문서가 STEP2 로 넘어가는 5개 파일은
  확정 모달을 거치도록(또는 Merge 와 무관한 목적으로) 수정했다. 백엔드 `manage.py test api` 735건 OK(신규 `RefDocStValidationTest` 13건 — 구현을 되돌리면 13건 모두 실패).
  결재 케이스 러너: 로컬 sqlite + `AUTH_MODE=dev` 개발 서버(`127.0.0.1:10011`)를 띄워 실행했으나 "상신에 쓸 마스터 데이터를 찾지 못했다 (… JOB FILE layer …)"로 **실행되지 않았다** — 개발환경에서 확인 필요.
- **수동 시나리오**(PP 접두사 `TEST1`=J, `TEST2`=O):
  1. [`/request` → STEP1] 라인·조합법·제품 이름·조리법 선택(J/O 표 자동 조회) → 상세 목적 **Layer 추가/삭제** → 변경후 칸에 J-ayer 표에 있는 행 값 입력(PP 는 `TEST1…`)
     → [기대: 표 아래 '+ 행 추가' 옆 **✔ 확정** 버튼.]
  2. ['다음 →'] → [기대: "아직 확정이 되지 않았습니다. 현재 참조요청서의 내용을 확정하시겠습니까" 모달. 취소 → STEP1 그대로.]
  3. [다시 '다음 →' → 모달 '확정'] → [기대: "참조 요청서 내용을 확정했습니다." 토스트 후 STEP2. STEP3 J-ayer 표: 입력한 행만 ST=O, 나머지 ST=X(회색, 요청 기준·제품 이름 비어 있음). O-ayer 표는 전부 X.]
  4. [STEP3 ST 칸·'전체 O/X/초기화'·필터 버튼에 마우스] → [기대: 회색, 툴팁 "ST 는 참조 요청서(변경전/변경후 표)로 정해집니다. 변경을 원하시면 참조 요청서를 수정하세요.", 클릭해도 무반응.]
  5. [ST=O 행의 요청 기준을 '기등록'으로] → [기대: 에러 토스트 "layer 추가 행은 기등록/layer삭제/미진행을 요청기준이 될 수 없습니다…", 값은 그대로. ST=X 행은 '미진행' 등 선택 가능.]
  6. [X 행 요청 기준을 모두 채우고 STEP4·5 진행 → 상신] → [기대: 정상 상신. 결재 상세 J/O 표의 ST 가 3 과 같다.]
  7. [STEP1 로 돌아가 '변경' → 셀 수정 → '다음'] → [기대: 확정 모달이 다시 뜬다.]
  8. [확정 후 STEP3 에서 '+ 행 추가'] → [기대: 경고 토스트 "J/O 표가 바뀌어 참조 요청서 확정이 해제되었습니다…", STEP1 에 다시 '✔ 확정' 버튼.]
  9. [8 상태에서 단계 탭으로 STEP5 → 상신] → [기대: "참조 요청서가 확정되지 않았습니다. STEP1에서 확정하세요." 오류 후 STEP1 로 이동.]
  10. [변경후 행의 대상 J 행 요청 기준이 '기등록'인 상태에서 '확정'] → [기대(2026-10-20 변경): 에러 없이 확정, 그 행은 ST=O·요청 기준 빈칸.]
  11. [표에 빈 행만 있는 상태로 '다음'] → [기대: 모달 없이 "변경전/변경후 항목을 1건 이상 입력하세요."로 막힘.]
  12. [언어 English 로 2·4 반복] → [기대: "It has not been finalized yet…", "ST is set by the reference request…". 키 문자열이 보이면 실패.]
  - 실패 신호: 확정 전 ST 가 바뀜 / 입력 중 ST 가 바뀜 / ST 칸을 바꿀 수 있음 / 미확정인데 상신됨.

### 기능 변경 (2026-10-19 — 참조 요청서 '없음': 변경전/변경후 표의 구분·판정으로 상세 목적 자동 선택 → 구분이 O 뿐이면 'Overlay만 변경'으로 경로 축소)

- **의도(사용자)**: 변경전/변경후 표의 구분이 O-ayer 뿐이면 상세 목적이 'Overlay만 변경' 단독이 되어, 결재 경로가 일반 경로보다
  축소되게 한다(backend `skip_j_stage()` — 'Overlay만 변경' **하나뿐**이면 J 단계를 만들지 않는다. 백엔드는 변경 없음).
- **적용 범위**: 참조 요청서 **'없음' 확정 상태**(`merge_ref_mode==='none' && merge_applied`)이고 Merge 사용 목적이 하나 이상 선택돼 있을 때만(사용자 결정).
  '있음'(Merge) 모드는 대상이 아니다.
- **규칙(`helpers.ts` `deriveAutoOtherPurpose`)** — 판정이 '미작성'이 아니고 구분(PP 접두사)이 정해진 행만 본다.
  | 표 상태 | 상세 목적 |
  |---|---|
  | 해당 행 0건(미작성 행뿐·구분 판정 불가 행뿐) | **바꾸지 않는다**(버튼도 잠그지 않는다 — 지금처럼 눌러서 표를 연다) |
  | 구분이 **O 뿐** | **`['Overlay만 변경']` 단독** — 판정(추가·삭제·변경)과 무관. FirstA 변경 등 다른 목적도 **해제**(사용자 결정) |
  | **J 가 하나라도** 있음(J 만 / J+O) | Overlay만 변경(구 값 'Overlay 변경' 포함) 해제 → 추가·삭제가 있으면 **Layer 추가/삭제**, 변경이 있으면 **STEPSEQ 변경**(둘 다면 둘 다). Merge 와 무관한 목적(FirstA 변경 등)은 **유지** |
  - 구 값 'Overlay 변경'으로 저장된 문서도 O 뿐이면 새 값 'Overlay만 변경'으로 바뀐다.
  - 구분 판정 불가(PP 접두사 미해당)·구분 불일치 행은 계산에서 빠진다 — 이런 행은 기존 '다음'·상신 관문이 막는다.
- **반영(`index.tsx`)**: `autoOtherPurpose`(useMemo) 가 위 결과를 계산하고, 현재 값과 항목이 다를 때만(`sameOtherPurpose`) effect 가
  `detail.other_purpose` 를 바꾸고 info 토스트 **`request.toast_other_purpose_auto`**("변경전/변경후 표에 맞춰 상세 목적을 {{list}}(으)로 바꿨습니다.")를 띄운다.
  기존 'Overlay만 변경' 충돌 확인 모달(`overlayExclusiveConfirm`)은 거치지 않는다. 셀을 고칠 때마다 다시 계산한다.
- **잠금(`Step1.tsx`, 사용자 결정: 표가 정하고 잠금)**: `autoOtherPurpose ≠ null` 이면 Layer 추가/삭제·STEPSEQ 변경·Overlay만 변경 버튼을 잠근다.
  결과가 'Overlay만 변경' 단독이면 다른 목적도 곧바로 해제되므로 **상세 목적 버튼 전체**를 잠근다.
  마우스를 올리면 툴팁 **`request.other_purpose_auto_locked`**("변경전/변경후 표의 구분·판정에 따라 자동 선택됩니다")가 뜬다(잠긴 버튼은 `pointer-events:none`, 감싼 span 에 툴팁).
- **i18n**: `request.other_purpose_auto_locked`, `request.toast_other_purpose_auto` ko/en 동시 추가.
- **영향(기존 동작 변화)**:
  - '없음'으로 임시저장·반려된 문서를 열면 표 기준으로 상세 목적이 곧바로 다시 맞춰지고 토스트가 뜬다.
  - O 뿐이 되어 해제된 FirstA 변경 등은 나중에 J 행을 넣어도 **자동으로 되살아나지 않는다**(사용자가 다시 눌러야 한다).
  - 표에 판정 가능한 행이 있는 동안에는 세 버튼(또는 전체)을 직접 누를 수 없다 — 바꾸려면 표를 고친다.
- **검증**: `tsc --noEmit` 에러 0 / 프론트 `npm test` 37 suites·519 tests 통과(변경 전 36·507) — 신규 `mergePurposeAutoSync.test.tsx` 7건,
  `helpers.test.ts` `deriveAutoOtherPurpose`·`sameOtherPurpose` 5건. 백엔드 `manage.py test api` 710건 OK(백엔드 무변경).
  결재 케이스 러너(`scripts/approval_cases`)는 개발 서버(`localhost:10011`) 접속 불가로 **실행하지 못했다** — 개발환경에서 확인 필요.
- **수동 시나리오**:
  1. [`/request` 의뢰서 작성 → STEP 1] → 라인·조합법·제품 이름·조리법 선택 → 상세 목적 **Layer 추가/삭제** 클릭
     → [기대: 변경전/변경후 표(빈 행 1개)가 열린다. 상세 목적 버튼은 아직 모두 누를 수 있다.]
  2. [변경후 칸에 O-ayer 표에 있는 값(PP 는 O 접두사, 예: `TEST2…`) 4칸 입력]
     → [기대: 구분 'O-ayer', 판정 '추가'. 상세 목적이 **Overlay만 변경** 하나만 선택되고 토스트 "…상세 목적을 Overlay만 변경(으)로 바꿨습니다."
       상세 목적 버튼이 모두 회색, 마우스를 올리면 "변경전/변경후 표의 구분·판정에 따라 자동 선택됩니다". 실패 신호: Layer 추가/삭제가 남아 있음.]
  3. ['행 추가' → 변경전·변경후 모두 J-ayer 값(PP 는 J 접두사) 입력]
     → [기대: Overlay만 변경 해제, **STEPSEQ 변경** 선택(판정 '변경'). Merge 와 무관한 버튼(FirstA 변경 등)은 다시 누를 수 있다.]
  4. [J 행의 변경전 칸을 비워 판정을 '추가'로] → [기대: **Layer 추가/삭제**로 바뀐다. J 행 하나는 '변경', 다른 하나는 '추가'면 둘 다 선택.]
  5. [J 행을 삭제(초기화)해 O 행만 남김] → [기대: 다시 Overlay만 변경 단독.]
  6. [3단계에서 FirstA 변경을 함께 고른 뒤 J 행을 지워 O 만 남김] → [기대: FirstA 변경도 해제되고 Overlay만 변경 단독.]
  7. [O 뿐인 상태로 끝까지 작성 → 상신 → 결재 현황 → 의뢰서 행 클릭 → '결재 경로' 탭]
     → [기대: **J(JOB) 단계가 없다**(일반 경로 대비 축소). 실패 신호: J 단계가 보임.]
  8. [J 가 섞인 상태로 상신 → '결재 경로' 탭] → [기대: J 단계가 있다(일반 경로).]
  9. [표가 빈 행(미작성)뿐인 상태] → [기대: 상세 목적이 바뀌지 않고 버튼도 잠기지 않는다.]
  10. [언어 English 로 2 반복] → [기대: "Detail purpose changed to Overlay만 변경 to match the Before/After table." 키 문자열이 보이면 실패.]

### 기능 변경 (2026-10-19 — 참조 요청서 '있음'(Merge) 잠금: 상세 목적을 누르면 변경전/변경후 표가 바로 열린다)

- **의도(사용자)**: 참조할 승인 요청서가 아직 거의 없고, '있음/없음' 선택과 Merge 단계가 사용자에게 번거롭고 혼란스럽다.
  참조 요청서 Merge 는 **삭제하지 않고 당분간 막아 둔다**(나중에 다시 쓸 수 있게). Layer 추가/삭제·STEPSEQ 변경·Overlay만 변경을
  누르면 바로 변경전/변경후 표를 채울 수 있게 한다.
- **잠금 플래그**: `constants.ts` **`MERGE_REF_MODE_ENABLED = false`**. `true` 로 바꾸면 잠금 전 동작(기본 '있음', Merge·재선택, '없음'↔'있음' 전환 모달)으로 돌아간다.
  Merge 계산(`computeLayerMerge`·`computeBeforeAfter`)·재선택·매핑 코드와 i18n 키는 모두 그대로 남겼다.
  - 신규 문서 기본값 `INITIAL_DETAIL.merge_ref_mode` 는 잠금 중 `'none'`. `clearMergeComparison()` 의 기본 모드도 이 값을 따른다.
- **자동 확정(`index.tsx` effect)**: 잠금 중 Merge 사용 목적이 선택돼 있는데 '없음' 확정(`merge_ref_mode==='none' && merge_applied`)이 아니면
  즉시 '없음'으로 확정한다 → `merge_applied=true`, 행이 없으면 빈 행 1개, `merge_ref_doc_id=null`, `merge_unmatched_before/after=[]`, `mergeSnapshot=null`.
  신규 선택·임시저장 재진입·반려 재작성 모두 같은 경로다. 목적을 모두 해제하면 기존대로 비교 상태를 비운다.
- **예전 '있음'(Merge) 문서(사용자 결정: 표 내용 유지)**: 변경전/변경후 행(`merge_pairs`)과 J/O 표는 그대로 두고 '없음'으로 바뀐다.
  행 구분은 PP 접두사로 다시 맞춘다(`syncManualPairTable`). **매핑 대기 목록(`merge_unmatched_*`)은 비운다** — 매핑 표는 '없음'에서 숨겨져
  사용자가 풀 수 없는데 `ba_gate_ng` 가 상신을 막기 때문이다. 이후 '없음' 규칙(PP 접두사·J/O 표 대조·1건 이상)을 그대로 받으므로
  Merge 로 만든 행이 규칙에 맞지 않으면 사용자가 고쳐야 다음 단계로 간다.
- **UI(`Step1.tsx`, 사용자 결정: 숨기지 않고 회색 잠금)**: '참조 요청서 있음' 라디오, 참조 요청서 검색칸, Merge, 재선택을 회색으로 잠근다.
  마우스를 올리면 툴팁 **`request.merge_ref_locked`**("기능 수정 중" / "Feature under revision")이 뜬다.
  잠긴 버튼은 마우스 이벤트를 받지 않아 버튼을 감싼 `span` 에 `title` 을 단다. '없음'은 항상 체크된다.
  '재선택을 누르세요' 안내(`request.merge_none_done`)는 잠금 중에는 숨긴다.
- **i18n**: `request.merge_ref_locked` ko/en 동시 추가.
- **'없음' 변경전/변경후 표 정리(사용자 결정, `BeforeAfterPanel.tsx` — `manualOnly` 일 때만)**:
  - **layer 컬럼 제거**: 머리글·셀 모두 그리지 않는다(한쪽 4칸: 조리법·SP·SD·PP). layer 값은 참조 요청서에서만 오는 읽기 전용이라 '없음'에서는 항상 비어 있었다.
    저장 데이터의 `layerid` 필드는 그대로 둔다(예전 '있음' 문서 값 보존). 이 셀에만 쓰던 CSS `.ba-cell-readonly-locked` 는 삭제.
  - **머리글**: "변경전 (참조 요청서)"/"변경후 (현재 요청서)" → **`request.ba_before_col_manual`/`ba_after_col_manual`**("변경전"/"변경후", en "Before"/"After") ko/en 동시 추가.
  - **Merge 요약 줄**("변경 없음 N건 · 확정 N건 · 매핑 대기 N건") 숨김.
  - '있음' 모드 표는 그대로(layer 컬럼·요약 줄·기존 머리글 유지) — `overlayRefDocRequired.test.tsx` 에 회귀 테스트 1건, `refMergeLocked.test.tsx` 에 '없음' 표 테스트 1건 추가.
  - **붙여넣기 안내**: '없음' 표에는 layer 컬럼이 없어 "layer 는 입력 대상이 아닙니다." 문장을 뺀 **`request.ba_paste_hint_manual`** 을 쓴다(ko/en 동시 추가, '있음'은 기존 `ba_paste_hint`).
  - **상세보기·엑셀 내보내기도 같은 규칙(사용자 결정)**: `detail.merge_ref_mode === 'none'` 문서는 `PagedDetailView` `MergePairsTable`(prop `manualOnly`)과
    `detailExport.ts`(의뢰 상세 시트 변경전/변경후 표)에서 layer 컬럼을 빼고 머리글을 `ba_before_col_manual`/`ba_after_col_manual` 로 쓴다.
    모드 값이 없는 예전 문서·'있음' 문서는 종전대로(layer 컬럼·"(참조 요청서)" 머리글). 이미 상신된 '있음' 문서는 작성 화면을 거치지 않으므로 '있음' 표 그대로 보인다.
  - **ADI CD 엑셀 머리글**: 참조 요청서 개념이 없는데 `ba_before_col`("변경전 (참조 요청서)")을 쓰던 것을 `ba_before_col_manual`/`ba_after_col_manual` 로 바꿨다
    (예: "STEP_ID(변경전)"). 화면(`AdiCdPanel`)은 원래 별도 키라 변경 없음.
  - 테스트: `components/PagedDetailView.mergeManual.test.tsx` 3건, `utils/detailExport.mergeManual.test.ts` 3건 신규. 변경 전 코드로는 '없음'·ADI CD 4건이 실패함을 확인.
- **백엔드**: 변경 없음(참조 요청서 검증은 원래 프론트에만 있다).
- **가이드 투어 문구(사용자 결정: 변경)**: 단계 가이드 `guide.tour.step.groups.s1g3`('변경전/변경후 입력' — 목적 선택 시 표가 바로 열리고 Merge 는 기능 수정 중),
  `s1g3b`('변경전/변경후 직접 작성' — PP 접두사 구분 판정·변경전/변경후 대조 규칙), 전체 가이드 자막 `guide.tour.steps.request.flow.ref_doc_merge` 를 ko/en 동시에 바꿨다.
  블록 제목 `guide.feat.step1_ref_doc_merge`('참조 요청서 Merge')는 화면 라벨이라 그대로 둔다.
- **잠긴 버튼 색**: Merge·재선택은 `opacity` 만으로는 옅은 파랑으로 보여 `filter: grayscale(1)` 을 더해 회색으로 보이게 했다.
- **테스트**: 신규 `refMergeLocked.test.tsx` 5건(목적 클릭 → 표 즉시 표시 / 잠금·툴팁 / '있음' 클릭 무반응 / 예전 '있음' 문서 변환·저장 / 변환 후 '없음' 규칙 적용).
  `overlayRefDocRequired.test.tsx` 는 `MERGE_REF_MODE_ENABLED=true` 로 mock 해 잠금 해제 시 회귀 테스트로 유지한다.
  `noneModeLayerCheck.test.tsx` 의 '있음 모드는 검사하지 않는다' 1건은 잠금 동작('없음'으로 바뀌어 검사됨)으로 교체했다.
  `draftRoundTrip`·`jayerOayerRowRemove` 픽스처는 '없음' 규칙을 통과하는 행으로 바꿨다. Merge 는 이 두 테스트의 검증 대상이 아니다.
- **수동 시나리오**(PP 접두사는 `MERGE_PP_PREFIXES` 현재 값 — `TEST1`=J, `TEST2`=O):
  1. [`/request` 의뢰서 작성 → STEP 1] → 라인·조합법·제품 이름·조리법 선택 → [상세 목적 **Layer 추가/삭제** 클릭]
     → [기대: '참조 요청서 Merge' 블록이 열리고 '참조 요청서 없음'이 체크돼 있다. 아래에 변경전/변경후 표(빈 행 1개)와 "참조 요청서 없음: 구분은 PP 접두사로…" 안내가 바로 보인다.
     실패 신호: 'Merge' 버튼을 눌러야 표가 열림 / '있음'이 체크됨.]
  2. ['참조 요청서 있음' 라디오, 참조 요청서 검색칸('없음' 표시), 'Merge'·'↻ 재선택' 버튼에 각각 마우스 올리기]
     → [기대: 모두 회색이며 "기능 수정 중" 툴팁이 뜬다. 클릭해도 아무 일이 없다(모달 없음). 실패 신호: 툴팁 없음 / 클릭 시 모드 변경 모달.]
  3. [STEPSEQ 변경, Overlay만 변경으로 바꿔 1~2 반복] → [기대: 같은 동작.]
  4. [빈 행 그대로 '다음 →'] → [기대: "변경전/변경후 항목을 1건 이상 입력하세요." 로 막힌다. 행을 '없음' 규칙대로 채우면 STEP2 로 간다.]
  5. [잠금 전 '참조 요청서 있음'으로 Merge 해 임시저장(또는 반려)된 문서 열기]
     → [기대: '없음'이 체크돼 있고 Merge 로 만들어졌던 변경전/변경후 행이 그대로 보인다. 구분 칸은 드롭다운 없이 PP 접두사로 판정한 값이다.
     '다음 →' 시 '없음' 규칙 오류가 있으면 해당 문구로 막힌다. 실패 신호: 행이 사라짐 / "매핑 대기 N건" 오류로 막힘.]
  6. [상세 목적을 모두 해제 → 다시 Layer 추가/삭제 클릭] → [기대: 빈 행 1개 표가 다시 바로 열린다.]
  7. [STEP 1 제목 '📋 의뢰 상세' 옆 가이드 투어 배지 → '다음'으로 3/8·4/8 단계] → [기대: 제목 '변경전/변경후 입력' / '변경전/변경후 직접 작성' 과 위 설명 문구.
     실패 신호: "기존 승인 요청서를 참조해 비교·병합" 문구가 남아 있음.]
  8. [1 의 변경전/변경후 표 머리글 확인] → [기대: '변경전'/'변경후' 아래에 조리법·SP·SD·PP 4칸씩만 있고 Layer 칸이 없다. 표 위 "변경 없음 0건 · 확정 1건 · 매핑 대기 0건" 줄이 없다.
     실패 신호: Layer 칸 / "(참조 요청서)" 머리글 / 요약 줄이 보임.]
  9. [8 의 표 아래 안내] → [기대: "엑셀에서 4열(process_id·SP·SD·PP)을 복사해 붙여넣으면 여러 행이 한 번에 입력됩니다." 까지만 있고 "layer 는 입력 대상이 아닙니다." 가 없다.]
  10. ['없음'으로 상신한 문서 → 결재 현황(또는 이력 조회)에서 행 클릭 → 상세 '의뢰 상세' 탭의 "변경전 / 변경후 — 확정된 짝"]
      → [기대: 작성 화면과 같이 '변경전'/'변경후' 아래 조리법·SP·SD·PP 4칸, Layer 칸 없음. 같은 화면 엑셀 내보내기 → 의뢰 상세 시트 머리글이 "PP(변경전)" 형태이고 "Layer(…)" 열이 없다.
      실패 신호: Layer 칸 / "(참조 요청서)" 머리글.]
  11. [ADI CD 변경 문서 → 상세 → 엑셀 내보내기 → 의뢰 상세 시트] → [기대: 머리글 "STEP_ID(변경전)"·"STEP_ID(변경후)". 실패 신호: "STEP_ID(변경전 (참조 요청서))".]

### 기능 변경 (2026-10-19 — MAP 정보 잠금 확대: R/고정 후결자 합의 이력이 있으면 MAP 정보 + 요청 목적·라인~조리법 수정 불가)

- **배경(사용자 보고)**: MAP 목적 NEW 로 상신해 3회차에 R 이 합의한 요청서가 이후 반려됐고, 재상신 편집에서 제품 이름을 지웠다
  다시 입력하자 Step1 라인/제품 변경 시 EXISTING 자동 재매칭(2026-10-05 "Step1 라인/제품이 바뀌면 EXISTING 자동 매칭을 무조건 다시 판별")이
  StepMap 을 초기화하고 EXISTING 으로 채워, NEW 였던 요청서가 EXISTING 으로 상신됐다.
  기존 MAP 정보 잠금은 **중단(pause) 상태 + 현재 회차 R 합의**일 때만 걸려 이 경우를 막지 못했다.
- **의도(사용자)**: R 이 한 번 합의한 MAP 정보는 그대로 남아야 한다. MAP 을 바꾸려면 MAP 삭제 후 다시 올리고,
  라인·제품이 바뀌면 기존 요청서를 고치지 말고 새 요청서를 작성한다.
- ✅ **(2026-11-05) MASTER 예외**: MASTER 는 이 잠금을 받지 않는다(편집 화면 read-only 해제 + 백엔드 400 미적용).
  상세 응답 `map_info_locked` 가 요청자 기준으로 바뀌어 MASTER 에게는 false 로 내려간다. 프론트 코드는 바뀌지 않았다.
  수동 검증: R 합의 이력이 있는 반려 문서를 MASTER 로 `/request` 편집 → STEP1 라인~조리법·STEP2 MAP 정보가 편집 가능하고
  🔒 안내가 없으면 정상. 같은 문서를 작성자로 열면 기존처럼 잠겨 있어야 한다.
- **동작(사용자 결정)**:
  - 잠금 조건: 지난 회차 포함 **R(+RV) 전원 합의 회차가 있거나 고정 후결자 합의가 있었던** 문서(`RequestDocument.has_map_info_approval`).
    이후 R 이 직접 반려해도 잠금은 유지된다.
  - 적용 상태: `rejected`·`under_review`·`submitted`·`pause`(`doc_permissions.MAP_INFO_LOCK_STATUSES`). `draft`·`approved` 는 대상 아님.
  - 잠그는 필드: MAP 정보(`MAP_INFO_FIELDS`, 기존과 동일) + **요청 목적·라인·조합법·제품 이름·조리법**(`MAP_LOCK_STEP1_FIELDS`).
    조합법·조리법도 함께 잠그는 이유: 조합법을 바꾸면 제품 이름이 지워지고(`index.tsx` 조합법 변경 effect), 조리법을 바꾸면
    기존 제품이 목록에 없을 때 제품 이름이 지워져, 잠긴 제품 이름을 다시 입력할 수 없게 되기 때문이다.
  - 화면: `Step1` 의 라인 select·조합법/제품 이름/조리법 입력·요청 목적 버튼 disabled + 안내 문구 `request.step1_locked_notice`(ko/en),
    StepMap 은 기존 read-only + `request.map_info_locked_notice` 그대로. 입력 자체가 막히므로 EXISTING 자동 재매칭 effect 가 돌 일이 없다.
  - 서버: `RequestDocumentViewSet.update` 가 잠긴 문서에서 위 필드 값이 하나라도 달라지면 400
    (`MAP 정보 검토(RFG)가 완료된 뒤에는 MAP 정보와 요청 목적·라인·조합법·제품 이름·조리법을 수정할 수 없습니다.`).
- **영향 파일**: `backend/api/models.py`, `doc_permissions.py`, `views.py`, `serializers.py`, `tests.py`,
  `frontend/src/pages/RequestPage/components/Step1.tsx`, `index.tsx`, `mapInfoLockStep1.test.tsx`(신규), `types/index.ts`, `locales/ko.json`·`en.json`.
  마이그레이션 없음.
- **검증**:
  - 백엔드 `manage.py test api` **708건 OK**. 신규 `MapInfoLockAfterApprovalHistoryTest` 9건 — 구현을 `git stash` 로 되돌리면 5건 실패(대조군 4건만 통과).
  - 프론트 `npm test` **33 suites·486건 통과**(신규 `mapInfoLockStep1.test.tsx` 3건 포함) — Step1/index 변경을 되돌리면 잠금 테스트 1건 실패.
    `tsc --noEmit` 에러 0.
  - 원격 세션에서 sqlite + `AUTH_MODE=dev` 로 백엔드·프론트 개발 서버를 띄우고 Playwright 로 수정 전/후 화면을 캡처:
    수정 전엔 제품 이름을 지웠다 같은 값을 다시 입력하면 MAP 목적이 EXISTING 으로 바뀌었고, 수정 후엔 입력이 잠겨 NEW 가 유지됐다.
    잠긴 문서를 바꾼 값 없이 임시저장하면 PATCH 200.
  - 결재 케이스 러너: 로컬 sqlite 환경에 JOB FILE layer 마스터 데이터가 없어 실행 불가(`상신에 쓸 마스터 데이터를 찾지 못했다`) —
    결재 액션·결재선 생성 로직은 바꾸지 않았다.
- **⚠️ 알려진 한계(확인됨, 미수정 — 사용자 결정: 운영 DB 영향 0건이라 기록만 남김, 2026-10-19)**:
  편집 화면이 구버전 문서를 불러올 때 일부 MAP 필드를 백필한다(`index.tsx` 로드 — `map_change_reason` 키 없음/null → `''`,
  `prodc_scope` 키 없음 → `''`, 값이 비었는데 C가문 리전 값이 있으면 → `top`/`only_top`/`only_bottom` 추정). 잠긴 문서가 이런 형태면
  사용자가 아무것도 바꾸지 않아도 서버(`changed_map_info_fields`)가 "값이 달라졌다"고 보고 임시저장·재상신이 400 으로 막힌다.
  - 재현(로컬 sqlite): `map_change_reason` 키 없음 문서, `prodc_scope` 키 없음 + 리전 값 있는 문서 모두 임시저장 PATCH 400
    (토스트 "오류가 발생했습니다."). 같은 문서가 수정 전 코드에서는 반려 상태라 잠금 대상이 아니었다(수정 전 False / 수정 후 True).
    `prodc_scope` 는 리전 값이 없어도 **키가 없으면** 막힌다(저장값 없음 ≠ 보낸 값 `''`).
  - **운영 DB 확인 결과(사용자, 2026-10-19)**: 전체 318건 중 `map_change_reason` 키 없음/null **0건**,
    `prodc_scope` 키 없음 0건·null 0건(`""` 314건, `"top"` 4건 — `top` 4건은 저장값 그대로 다시 보내므로 문제 없음),
    빈 `prodc_scope` 이면서 리전 값이 있는 문서 0건, `additional_notes`/`detail` 무결성 문제 0건.
    → **현재 이 문제로 막히는 문서는 0건**이다.
  - 앞으로도 새로 생기지 않는다: 현재 화면은 새 의뢰서의 `INITIAL_DETAIL` 에 두 키를 `''` 로 두고 저장 때마다 함께 저장한다.
    다시 문제가 될 수 있는 경우는 **편집 로드 시 백필하는 새 MAP 필드를 추가할 때**다 — 그때는 잠긴 기존 문서가 같은 이유로 막히므로
    서버 비교(`changed_map_info_fields`)에서 해당 키를 함께 처리해야 한다.
  - 영향 문서 조회용 스크립트(조회 전용)는 저장소에 넣지 않았다 — 조건: 상태 rejected/under_review/submitted/pause +
    R(+RV) 전원 합의 또는 고정 후결자 합의 이력 + 위 백필 대상 키가 없거나 값이 바뀌는 문서.
- **수동 검증 시나리오**:
  1. [결재 현황 → R 이 합의한 적이 있고 이후 반려된 의뢰서 → '수정·재상신'] → [기대: 의뢰 상세 상단에 🔒 "RFG(R) 또는 고정 후결자 합의가
     완료된 요청서는 요청 목적·라인·조합법·제품 이름·조리법을 수정할 수 없습니다…" 문구, 라인·조합법·제품 이름·조리법 입력과 요청 목적
     버튼이 회색으로 클릭/입력 불가.] 실패 신호: 제품 이름 칸에 커서가 들어가 지울 수 있음.
  2. [1번 이어서 '다음'(또는 위저드의 'MAP 정보')] → [기대: 🔒 "RFG(R) 검토가 완료되어 MAP 정보는 더 이상 수정할 수 없습니다." 문구,
     MAP 목적이 상신 당시 값(예: NEW) 그대로이고 모든 입력이 흐리게 잠김.] 실패 신호: MAP 목적이 EXISTING 으로 바뀌어 있음.
  3. [1번 문서에서 J-ayer 등 잠기지 않은 항목만 고친 뒤 임시저장/재상신] → [기대: 정상 저장·재상신, 상세보기 MAP 정보 탭의 MAP 목적은 그대로.]
  4. [R 이 아직 합의한 적이 없는 반려 문서(PL 반려 또는 R 반려만 있는 문서) → 수정·재상신] → [기대: 잠금 문구 없음, 라인~조리법·요청 목적·MAP 정보 모두 수정 가능(기존과 동일).]
  5. [R 합의 후 중단된 문서 → 재개 전 수정] → [기대: 1·2번과 같은 잠금.]
  6. [언어 English 로 1번 반복] → [기대: "Request purpose, line, combination method, product name and cooking method can no longer be edited…". 키 문자열이 보이면 실패.]

### 기능 변경 (2026-10-19 — 참조 요청서 필수 규칙을 Merge 사용 목적 전체로 통일)

- **의도(사용자)**: 참조 요청서 블록이 열리는 상세 목적이면 어느 것이든 '참조 요청서 있음'(Merge) 또는 '없음'(직접 입력)
  중 하나를 반드시 확정해 변경 내용을 남기게 한다. 지금까지는 'Overlay만 변경'만 필수였고 Layer 추가/삭제·STEPSEQ 변경은 선택사항이었다.
- **규칙(STEP1 '다음' 관문 + 최종 상신 검증, `index.tsx` `addBaGateError`)** — 판정 기준을 `isOverlayPurpose` 에서
  **`isMergePurposeSelected(detail.other_purpose)`**(Layer 추가/삭제·STEPSEQ 변경·Overlay만 변경, 구 값 'Overlay 변경' 포함)로 바꿨다.
  - '참조 요청서 있음'(기본 선택 유지 — 사용자 결정)인데 Merge 하지 않았으면 차단 → **`request.ba_gate_merge_required`**(토스트 + 라디오 아래 인라인 `.form-error`).
  - '있음'·'없음' 모두 변경전/변경후 **유효 행 1건 이상**(사용자 결정: 세 목적 모두) → 기존 `request.ba_gate_manual_empty`.
    Merge 결과 비교 행이 0건이면 '행 추가'로 직접 채운다.
  - Merge 를 쓰지 않는 상세 목적(FirstA 변경·공법 추가/변경·B 변경 등)은 지금처럼 참조 요청서와 무관하다.
- **i18n**: `request.ba_gate_overlay_merge_required`("Overlay만 변경은 …") → 공통 키 **`request.ba_gate_merge_required`** 로 교체(ko/en 동시, 옛 키 삭제 — 다른 사용처 없음).
- **영향(기존 동작 변화)**: Layer 추가/삭제·STEPSEQ 변경으로 참조 요청서 없이 임시저장했거나 반려된 문서는 상신·재상신 시
  최종 검증(`validate(lastStep)`)에서도 막힌다 — Merge 하거나 '없음'을 확정해야 한다. 이미 상신된 진행 중 문서의 결재에는 영향 없음.
  **백엔드 검증은 추가하지 않았다**(기존과 동일 — API 직접 호출은 막지 않음). 결재 경로·백엔드 무변경.
- **검증**: `tsc --noEmit` 에러 0 / 프론트 `npm test` 32 suites·491 tests 통과. `overlayRefDocRequired.test.tsx` 에 두 목적별 4건씩 8건 +
  비 Merge 목적 1건 추가(기존 'Layer 추가/삭제는 선택사항' 테스트는 새 규칙과 반대라 교체). 변경 전 `index.tsx` 로는 신규 차단 테스트 4건이 실패함을 확인.
- **수동 시나리오**:
  1. [`/request` 의뢰서 작성 → STEP 1] → 라인·조합법·제품 이름·조리법 선택 → 상세 목적 **Layer 추가/삭제** 클릭
     → [기대: 참조 요청서 Merge 블록이 열리고 '참조 요청서 있음'이 선택돼 있다.]
  2. [아무것도 하지 않고 '다음 →'] → [기대: STEP1 에 머물고 토스트와 라디오 아래 빨간 문구 "참조 요청서가 필요합니다 — …". 실패 신호: STEP2 로 넘어감.]
  3. [참조 요청서 검색 → 선택 → Merge → 확인 → 비교 행이 0건이면 '다음 →'] → [기대: "변경전/변경후 항목을 1건 이상 입력하세요." → '행 추가'로 채운 뒤 '다음 →' → STEP2.]
  4. ['재선택' → '참조 요청서 없음' → 모달 확인 → 행을 채움 → '다음 →'] → [기대: STEP2 로 이동.]
  5. [상세 목적을 **STEPSEQ 변경**으로 바꿔 2~4 반복] → [기대: 같은 결과.]
  6. [상세 목적을 **FirstA 변경**만 남기고 '다음 →'] → [기대: 참조 요청서 블록이 없고 막히지 않는다.]
  7. [이전에 Layer 추가/삭제로 참조 요청서 없이 임시저장한 문서 열기 → STEP5 에서 상신] → [기대: 상신이 막히고 같은 오류. 실패 신호: 그대로 상신됨.]
  8. [언어 English 로 2 반복] → [기대: "A reference request is required — …". 키 문자열이 보이면 실패.]

### 기능 추가 (2026-10-16 — 참조 요청서 '없음': 변경전/변경후 표를 J/O 표와 대조 + PP 접두사로 구분 자동 판정)

- **의도(사용자)**: '참조 요청서 없음'으로 직접 입력한 변경전/변경후 값이 실제 J-ayer/O-ayer 표와 맞는지 검증한다.
  방향은 **표 → J/O 단방향, 검증만**(J/O 의 st·요청 기준 등 값은 바꾸지 않는다). 지금까지 '없음' 모드 표는 J/O 와 전혀 연동되지 않는 기록용이었다.
- **적용 범위**: `detail.merge_ref_mode === 'none'`(확정 후)에만 적용한다. 참조 요청서 블록을 쓰는 모든 상세 목적(Layer 추가/삭제·STEPSEQ 변경·Overlay만 변경) 공통.
  **'있음' 모드는 변경 없음**(사용자 결정: 구분은 Merge 가 정하므로 분리) — 구분 드롭다운·검사 모두 기존 그대로.
- **구분 자동 판정**(`constants.ts` `MERGE_PP_PREFIXES`, `helpers.ts` `mergeTableFromPp`·`resolveManualPairTable`):
  - PP 값이 어떤 단어로 **시작하는지**로 정한다 — 앞뒤 공백 무시, 대소문자 무시. 예: `TEST1_TTT` → J, `test2_eee` → O.
  - 접두사는 `MERGE_PP_PREFIXES = { J: [...], O: [...] }` 에 **여러 개** 둘 수 있으며 운영 값은 사용자가 직접 넣는다(현재 `TEST1`/`TEST2` 임시값).
    한 PP 가 J·O 접두사에 모두 걸리면 J 를 먼저 본다.
  - 행의 구분은 값이 있는 쪽 PP 로 정한다. PP 가 접두사에 해당하지 않으면 **판정 불가**, 변경전·변경후 PP 가 서로 다른 구분이면 **구분 불일치** — 둘 다 오류.
  - '없음' 모드의 구분 칸은 드롭다운 대신 판정 결과 배지(J-ayer / O-ayer / 판정 불가 / 구분 불일치)를 보여준다. PP 를 입력·붙여넣기하면 즉시 다시 판정되고,
    판정된 값은 `pair.table` 에 저장된다(`syncManualPairTable` — 셀 편집·붙여넣기·문서 불러오기 시). 상세보기·내보내기는 저장된 구분을 그대로 쓴다.
- **J/O 표 대조**(`helpers.ts` `checkManualPairsAgainstLayers`):
  - 같은 데이터 = **process_id·SP·SD·PP 4값이 같은 행**(앞뒤 공백·대소문자 무시). st·요청 기준(layer삭제 포함)은 보지 않는다(사용자 결정: 데이터가 있으면 있는 것).
  - 판정된 구분의 표(J → J-ayer 표, O → O-ayer 표)에서 **변경전 값은 없어야** 하고 **변경후 값은 있어야** 한다.
  - 구분 판정 오류가 있는 행과 4칸이 다 차지 않은 쪽은 대조하지 않는다(각각 구분 오류·기존 4칸 필수 검사가 잡는다).
- **관문**(`index.tsx` `addBaGateError` — STEP1 '다음'·최종 상신 공통, 사용자 결정: '다음'을 막는 오류):
  `request.ba_gate_none_pp_unknown` / `ba_gate_none_pp_mismatch` / `ba_gate_none_before_exists` / `ba_gate_none_after_missing`(각 `{{count}}`행).
  화면에서는 입력 즉시 해당 칸에 빨간 테두리(`.ba-cell-input-error`)와 사유 툴팁을 표시하고, '다음'을 누르면 첫 오류 칸으로 스크롤한다(`field-error-target`).
  J/O 표는 STEP3·4 에서 바뀔 수 있으므로 최종 상신 때 다시 검사한다. 임시저장은 막지 않는다.
- **알려진 한계·주의**:
  - 백엔드 검증은 없다(API 직접 호출은 막지 않음).
  - 이번 변경 전에 '없음'으로 저장한 임시저장·반려 문서도 다시 STEP1 을 넘어갈 때 새 규칙에 걸린다. 특히 접두사가 임시값인 동안에는 실제 PP 가 모두 '판정 불가'가 된다.
  - J/O 표가 비어 있으면(JOB FILE/OVL 조회 결과 없음 등) 변경후 값은 모두 '표에 없음'이 된다.
  - 결재 흐름·백엔드·마이그레이션 변경 없음(케이스 러너 대상 아님).
- **i18n**(ko/en 동시 11개): `request.ba_none_check_hint`, `ba_table_unknown`·`ba_table_mismatch`, `ba_cell_pp_unknown`·`ba_cell_pp_mismatch`,
  `ba_cell_before_exists`·`ba_cell_after_missing`(`{{table}}`), `ba_gate_none_pp_unknown`·`ba_gate_none_pp_mismatch`·`ba_gate_none_before_exists`·`ba_gate_none_after_missing`.
- **검증**: `tsc --noEmit` 에러 0 / 프론트 `npm test` 29 suites·461 tests 통과.
  - `helpers.test.ts` 21건 추가(접두사 판정·구분 판정·J/O 대조).
  - 신규 `noneModeLayerCheck.test.tsx` 10건 — 구현을 되돌린 상태에서는 이 중 6건이 실패함을 `git stash` 로 확인.
  - `overlayRefDocRequired.test.tsx` 의 '없음' 확정 문서 2건은 PP `PP01/PP02`·빈 J/O 표 픽스처라 새 규칙에서 막히므로,
    접두사 PP + 변경후 값이 J 표에 있는 픽스처로 바꿨다(검증 의도 — '없음' 확정·유효 행이면 통과 — 는 그대로).
- **main 병합(2026-10-16, origin/main `748a4a8` — #611·#612 흐름도 stepseq·단계 이동 버튼 i18n)**:
  - 충돌 2건은 양쪽이 같은 자리에 줄을 추가한 것이라 **양쪽 모두 유지**했다 —
    `helpers.test.ts`(import 줄·파일 끝 테스트 묶음), `overlayRefDocRequired.test.tsx`(main 의 테스트 언어 ko 고정 + `MERGE_PP_PREFIXES` import).
  - 충돌은 아니지만 main 에서 '다음 →' 버튼이 i18n(`common.next`)으로 바뀌어 jsdom 기본 언어(en)에서는 `Next →` 가 되므로,
    `'다음 →'` 로 버튼을 찾는 `noneModeLayerCheck.test.tsx` 가 10건 중 7건 실패했다 → 다른 테스트와 같이 언어를 ko 로 고정.
  - 병합 후 `tsc --noEmit` 에러 0 / 프론트 32 suites·482 tests 통과 / 백엔드 `manage.py test api` 699건 OK.
- **수동 시나리오**(접두사는 `MERGE_PP_PREFIXES` 의 현재 값 — 아래는 `TEST1`=J, `TEST2`=O 기준):
  1. [`/request` 의뢰서 작성 → STEP 1] → 라인·조합법·제품 이름·조리법 선택 → 상세 목적 **Layer 추가/삭제**('있음' 미Merge 상태는 선택사항이라 통과)
     → '다음'으로 STEP2 필수 입력 후 STEP3(J-ayer) 이동 → '+ 행 추가' → process_id·SP·SD·PP 에 `PROC1 / SP1 / SD1 / TEST1_NEW` 입력 → '이전'으로 STEP1 복귀.
     (실제 JOB FILE 행의 PP 가 이미 접두사로 시작하면 이 행 추가 대신 그 값을 쓰면 된다.)
  2. ['참조 요청서 없음' 선택 → 모달 확인]
     → [기대: 변경전/변경후 표 위에 "참조 요청서 없음: 구분(J-ayer/O-ayer)은 PP 값의 접두사로 자동 판정됩니다…" 안내, 구분 칸은 드롭다운 없이 `—`.]
  3. [변경후 칸을 클릭해 `PROC1 / SP1 / SD1 / TEST1_NEW` 입력, 변경전 칸에 `PROC1 / SP1 / SD1 / TEST1_OLD` 입력]
     → [기대: 구분 칸에 **J-ayer** 배지, 빨간 칸 없음 → '다음 →' 누르면 STEP2 로 이동.]
  4. [변경후 PP 를 `TEST1_XXX`(J 표에 없는 값)로 바꿈] → [기대: 변경후 4칸이 빨간 테두리, 마우스를 올리면 "현재 J-ayer 표에 없는 값입니다…".
     '다음 →' → STEP1 에 머물고 토스트 "변경후 값이 현재 J-ayer/O-ayer 표에 없는 행이 1건 있습니다…". 실패 신호: STEP2 로 넘어감.]
  5. [변경후는 `TEST1_NEW` 로 되돌리고 변경전 PP 도 `TEST1_NEW` 로 바꿈(J 표에 있는 값)] → [기대: 변경전 4칸 빨간 테두리, '다음' 시 "변경전 값이 현재 … 이미 있는 행이 1건" 토스트.]
  6. [변경전 PP 를 `TEST2_OLD` 로 바꿈] → [기대: 구분 칸이 빨간 **구분 불일치** 배지, 양쪽 PP 칸 빨간 테두리, '다음' 시 "구분이 서로 다른 행이 1건" 토스트.]
  7. [변경전 PP 를 `ABC_OLD`(접두사 없음)로 바꿈] → [기대: 구분 칸 **판정 불가** 배지, 변경전 PP 칸만 빨간 테두리, '다음' 시 "판정할 수 없는 행이 1건" 토스트.]
  8. [소문자 `test1_new` / 앞뒤 공백을 넣어 3번과 같은 값 입력] → [기대: 3번과 똑같이 J-ayer 로 판정되고 통과(대소문자·공백 무시).]
  9. ['참조 요청서 있음'으로 참조 요청서를 Merge 한 문서] → [기대: 구분 칸은 기존 J-ayer/O-ayer 드롭다운 그대로, PP 값과 무관하게 이번 검사로 막히지 않는다.]
  10. [언어 English 로 4 반복] → [기대: "… row(s) have after values that do not exist in the current J-ayer/O-ayer table …". 키 문자열이 보이면 실패.]

### 기능 변경 (2026-10-15 — 'Overlay만 변경': 참조 요청서 필수 + '없음'→'있음' 라디오 전환)

- **의도(사용자)**: 'Overlay만 변경' 의뢰서가 변경전/변경후 정보 없이 상신돼 **무엇이 바뀌는지 누락**되는 것을 막는다.
  지금까지 참조 요청서 블록은 Merge 하지 않아도 진행할 수 있는 선택사항이었다.
- **필수 규칙(STEP1 '다음' 관문, `index.tsx` `addBaGateError`)** — 상세 목적에 'Overlay만 변경'(구 값 'Overlay 변경' 포함, `isOverlayPurpose`)이 있을 때만:
  - '참조 요청서 있음'(기본 선택, 사용자 결정: 기본값 유지)인데 참조 요청서를 골라 **Merge 하지 않았으면** 차단
    → `request.ba_gate_overlay_merge_required` (토스트 + 라디오 아래 인라인 `.form-error`, 오류 키 `merge_ref_doc`).
  - Merge 했거나 '없음'으로 확정했어도 변경전/변경후 **유효 행이 0건이면** 차단 → 기존 `request.ba_gate_manual_empty`
    (사용자 결정: '있음'·'없음' 모두 1건 이상 — 기존에는 '없음'만 검사). Merge 결과 비교 행이 0건이면 '행 추가'로 직접 채운다.
  - 기존 관문(AFTER 미매핑·미입력 칸·양쪽 미등록 행)은 그대로.
  - **Layer 추가/삭제·STEPSEQ 변경은 지금처럼 선택사항**(사용자 결정: 범위는 Overlay만 변경만).
    → **(2026-10-19) 세 목적 모두 필수로 통일됐다** — 위 2026-10-19 항목 참조. 오류 키도 `request.ba_gate_merge_required` 로 바뀌었다.
- **'없음' → '있음' 전환(`Step1.tsx` `mergeModeLocked`)**: 기존에는 '없음'으로 확정하면(`merge_applied=true`) 라디오가 잠겨
  '재선택'을 눌러야만 '있음'으로 바꿀 수 있었다. 이제 '없음' 확정 상태에서는 라디오가 열려 있고, '있음'을 누르면 기존
  '참조 요청서 모드 변경' 확인 모달(`request.merge_mode_change_confirm`)이 뜬다 → 확인 시 변경전/변경후 내용을 비우고 '있음'(미Merge)으로,
  취소 시 그대로. 모든 Merge 사용 목적에 공통이다(블록 공용).
  - '있음'으로 **Merge 확정한 뒤**에는 기존대로 라디오가 잠기고 '재선택'으로만 해제한다(요청 범위 밖이라 변경 없음).
- **검증 시점(2026-10-19 정정)**: 이 관문(`addBaGateError`)은 STEP1 '다음'뿐 아니라 **최종 상신 검증(`validate(5)`)에서도 다시 돈다**
  (`index.tsx` STEP5 블록 — "초안 복원 등으로 STEP 1 검증을 건너뛴 경우를 대비한 최종 안전망"). 따라서 이번 변경 전에 STEP5까지 진행해
  임시저장한 Overlay 문서도 상신할 때 막힌다. (처음 작성 때는 "STEP1 을 다시 지나지 않으면 걸리지 않는다"고 적었으나 코드와 달라 정정했다.)
  백엔드에는 참조 요청서 검증이 없다(API 직접 호출은 막지 않음).
- **i18n**: `request.ba_gate_overlay_merge_required` ko/en 동시 추가.
- **검증**: `tsc --noEmit` 에러 0 / 프론트 `npm test` 28 suites·431 tests 통과 — 신규 `overlayRefDocRequired.test.tsx` 11건
  (변경 전 코드에서는 이 중 5건이 실패함을 `git stash` 로 확인). 결재 흐름·백엔드 무변경이라 백엔드 테스트·케이스 러너는 대상 아님.
- **수동 시나리오**:
  1. [`/request` 의뢰서 작성 → STEP 1] → 라인·조합법·제품 이름·조리법 선택 → 상세 목적 **Overlay만 변경** 클릭
     → [기대: 참조 요청서 Merge 블록이 열리고 '참조 요청서 있음'이 선택돼 있다.]
  2. [아무것도 하지 않고 '다음 →'] → [기대: STEP1 에 머물고, 토스트와 라디오 아래 빨간 문구
     "Overlay만 변경은 참조 요청서가 필수입니다 — …". 실패 신호: STEP2 로 넘어감.]
  3. [참조 요청서 검색 → 선택 → Merge → 확인] → 변경전/변경후 표가 열림 → [표가 비어 있으면 '다음 →'] → [기대: "변경전/변경후 항목을 1건 이상 입력하세요."
     → '행 추가'로 process_id·SP·SD·PP 를 채운 뒤 '다음 →' → STEP2 로 이동.]
  4. ['재선택' → '참조 요청서 없음' 선택 → 모달 확인] → 빈 행 1개 표 → ['다음 →'] → [기대: "1건 이상 입력" 오류. 행을 채우면 통과.]
  5. ['없음' 확정 상태에서 '참조 요청서 있음' 라디오 클릭] → [기대: '참조 요청서 모드 변경' 모달 "참조 요청서 모드를 바꾸면 입력한 변경전/변경후 내용이 모두 사라집니다. 진행하시겠습니까?".
     취소 → '없음'·표 그대로 / 확인 → '있음' 선택, 표 사라짐, 참조 요청서 검색칸 활성. 실패 신호: 라디오가 회색으로 잠겨 클릭되지 않음.]
  6. [상세 목적을 **Layer 추가/삭제**로 바꾸고 Merge 없이 '다음 →'] → [기대: 막히지 않고 STEP2 로 이동(선택사항 유지).]
  7. [언어 English 로 2 반복] → [기대: "A reference request is required for Overlay-only Change — …". 키 문자열이 보이면 실패.]

### 버그 수정 (2026-10-15 — STEP2 지도 편차 X/Y·예외 구역 값에 '.'/'-' 만 있어도 통과)

- **증상(사용자 보고)**: C가문 No · 요청 목적 `신규` · MAP 목적 `NEW` · 지도 편차 `변경 있음` 에서 X/Y 에 `.` 만 들어간 채 상신됐다.
- **원인(재현 확인)**: `validate(2)` 가 X/Y·예외 구역 값을 **빈 값인지만** 검사했다(`.trim()`). 입력 필터 `sanitizeSignedDecimal` 은
  숫자 외 글자만 지우므로 `.`·`-`·`-.` 가 남아 검증을 통과했다. 완전히 빈 칸은 수정 전에도 막혔다.
- **수정**: `helpers.ts` `isNumericValue` 추가(앞뒤 공백 제거 후 `Number()` 가 유한하면 숫자). `validate(2)` 의 기존 필수 검사 뒤에
  "숫자 아님 → `request.invalid_number`(숫자를 입력해 주세요.)" 검사를 추가했다. 대상:
  - C가문 No: `map_value_x`·`map_value_y` (지도 편차 `변경 있음` 일 때)
  - C가문 Yes: `map_value_x/y_top`·`map_value_x/y_bottom` (그 리전이 `변경 있음` 일 때)
  - `ea_value` (예외 구역 `변경 있음` 일 때, 기존 "기본값과 같음" 검사보다 먼저)
  - 통과: `1.5` `-0.8` `0` `.5` `1.` / 막힘: `.` `-` `-.`
- **범위(사용자 결정)**: STEP2 화면 검증만. 백엔드·입력 필터·저장 형식은 바꾸지 않았다. `다음` 과 Only MAP 의 `상신` 모두 `validate(2)` 를 거친다.
  이미 `.` 이 저장된 임시저장·반려 문서는 다시 열어 STEP2 를 지날 때 이 검증에 걸린다(저장값은 건드리지 않음).
- **테스트**: `helpers.test.ts` `isNumericValue` 2건, `mapValueNumeric.test.tsx` 4건 — 수정 전 코드로 돌리면 3건 실패(재현), 수정 후 전부 통과.
  프론트 26 suites·410 tests 통과, `tsc --noEmit` 오류 0, 백엔드 693건 OK.
- **수동 검증 시나리오** (`http://localhost:10011`, `pl_user`):
  1. 의뢰서 작성 → 요청 목적 `신규`, Step1 필수값 → `다음` → STEP2 `NEW` → 지도 편차 `변경 있음` → X·Y 에 `.` 입력, 변경 사유 입력 → `다음`
     → **STEP2 에 머물고 X·Y 칸 빨간 테두리 + "숫자를 입력해 주세요." + 오류 토스트**면 정상.
  2. X `-1.5`, Y `0.8` 로 고쳐 `다음` → STEP3 로 넘어가면 정상.
  3. 예외 구역 `변경 있음` → 값 `-` → `다음` → 막히고 같은 문구가 보이면 정상.
  4. (C가문 Yes) 제품 해당 위치 `북쪽` → 북쪽 지도 편차 X 에 `.` → `다음` → 북쪽 X 칸에 같은 오류가 보이면 정상.
- **실패로 보이는 신호**: `.` 만 넣고도 STEP3 로 넘어감 / `request.invalid_number` 키 문자열이 그대로 보임 / `-1.5` 같은 정상 숫자가 막힘.

### 기능 추가 (2026-10-15 — Step1 조합법 기준 단어 → STEP2 3번(inter) YES 고정)

- **의도(사용자)**: 특정 조합법은 3번(`map_opt_inter`)이 항상 YES 인데 작성자가 빠뜨리는 일이 생긴다 → 자동으로 YES 고정.
- **기준 단어 관리**: `RequestPage/constants.ts` `INTER_AUTO_YES_PROCESS_PREFIXES` 배열(현재 `['test']`).
  **단어 추가 = 배열에 문자열 한 줄 추가**(배포 필요). 판정은 `helpers.ts` `isInterAutoYesProcess` —
  조합법(`process_selection`)이 단어 중 하나로 **시작**하면 참(대소문자·앞뒤 공백 무시, 빈 단어는 무시, 중간 포함은 해당 없음).
- **동작 규칙** (`index.tsx` 의 3번 자동 YES effect, deps: `process_selection`·`map_type`·`inter`):
  | 상황 | 결과 |
  |---|---|
  | 조합법이 기준 단어로 시작 + MAP 목적 **NEW** | 3번 `YES` + 드롭다운 잠금 + 안내 문구 `request.inter_auto_locked_hint`. 2번(`eds_backside`)은 미적용(기존 YES 선택과 동일). IN 적용 O/X·Xs/Ys/XYs/없음은 **사용자가 직접 선택**(필수 검증 그대로) |
  | MAP 목적 미선택 / CLONE / EXISTING / 삭제 | **판정하지 않는다**(값을 건드리지 않음) |
  | 기준에 해당하다가 해당하지 않게 됨 | 3번 `NO` + `in_apply`·`inter_select`·`inter_xs/ys` 초기화(StepMap NO 선택과 동일) |
  | 제품 이름 변경 등으로 MAP 정보가 초기화돼 3번이 NO 가 됨 | 다시 NEW 를 고르면 YES 로 다시 맞춘다(`inter` 도 deps) |
  | 저장 문서 다시 열기(편집·재상신·지정 PL) | 저장된 3번 값·잠금 해제 유지. 사용자가 **조합법 또는 MAP 목적을 직접 바꾼 뒤부터** 적용(`interAutoArmedRef`) |
- ⚠️ 조합법을 바꾸면 **기존 동작대로** 제품 이름이 비워지고 → MAP 정보(MAP 목적 포함)가 초기화된다(`mapInfoDefaults`).
  그래서 "해당하지 않는 조합법으로 바꾸면 NO" 는 대부분 이 초기화로 이미 이뤄지고, 이 기능의 되돌리기는 안전망이다.
- **변경 없음**: 백엔드·DB·저장 형식(`inter` 값만 바뀜)·결재 흐름. 케이스 러너 대상 아님.
- **테스트**: `helpers.test.ts` `isInterAutoYesProcess` 6건, `interAutoYes.test.tsx` 5건(신규 NEW/일반 조합법/CLONE/조합법 변경/재열기).
  프론트 25 suites·404 tests 통과, `tsc --noEmit` 오류 0, 백엔드 693건 OK.
- **수동 검증 시나리오** (개발환경 `http://localhost:10011`, `pl_user`):
  1. 의뢰서 작성 → 라인 선택 → 조합법에 `test` 로 시작하는 값(예: `TEST_...`, 대소문자 무관) → 제품 이름·조리법 → 요청 목적 `신규` → `다음`
     → STEP2 `NEW` 클릭 → **3번이 YES·회색 잠금, 아래 "🔒 조합법에 따라 YES로 고정됩니다." 문구, IN 적용 O/X·Xs/Ys/XYs/없음 버튼 노출,
     Map Option `2번` 비활성**이면 정상. IN 적용·Xs 를 고르지 않고 `다음` → 필수 오류가 나야 정상.
  2. 같은 화면에서 `CLONE` 클릭 → 확인 → 3번 `NO`, 문구 없음이면 정상.
  3. 새 의뢰서에서 `test` 로 시작하지 않는 조합법 → STEP2 `NEW` → 3번 `NO`, 직접 YES/NO 변경 가능하면 정상.
  4. 1번 상태로 임시저장 → 결재 현황/내 문서에서 다시 열기 → STEP2 3번이 저장값 그대로이고 잠겨 있지 않으면 정상
     (조합법이나 MAP 목적을 바꾸면 그때부터 규칙 적용).
- **실패로 보이는 신호**: `request.inter_auto_locked_hint` 키 문자열이 그대로 보임 / NEW 인데 3번이 NO 로 남음 /
  CLONE·EXISTING 에서 3번이 YES 로 바뀜 / 다시 연 문서에서 3번이 바로 잠김.

### 기능 삭제 (2026-10-14 — SD-Layer 검사·예외 전부 삭제)

아래 2026-10-12·2026-10-07·2026-10-05 SD-Layer 항목의 기능을 **모두 없앴다**(이 항목이 우선, 아래 항목은 이력).
설계를 바꿔 다시 만들 예정이라 우선 전부 걷어낸다.

- **동작**: J/O-layer 행의 SD 첫 숫자와 Layer 가 달라도 STEP3·STEP4 `다음`과 STEP5 상신이 막히지 않는다(SD-Layer 기능 추가 전과 같다).
  서버도 submit·resubmit·requester-resubmit·peer-submit·direct-approve 에서 이 검사를 하지 않는다.
- **삭제한 것**:
  - 백엔드: `api/layer_sd_check.py`, `LayerSdException` 모델·`LayerSdExceptionSerializer`·`LayerSdExceptionViewSet`·
    `CanManageLayerSdException`, 라우트 `/api/layer-sd-exceptions/`(이제 404), 테스트 `LayerSdCheckTest`.
  - 프론트: 홈 `🧩 SD-Layer 예외` 버튼·대기 건수, `components/LayerSdExceptionModal.tsx`, 작성 화면의 승인 예외 로드·
    불일치 검증·SD/Layer 셀 빨간 테두리(Step2·Step3), `helpers.ts` 의 `extractSdNumber`·`normalizeNumber`·`findLayerSdMismatches`,
    `constants.ts` 의 `sdExceptionAgreeSlots`, `layerSdExceptionsAPI`, 관련 타입, 테스트 4개 파일.
  - i18n: `request.sd_layer_exc_*`(48개), `request.jayer_sd_layer_mismatch`·`oayer_sd_layer_mismatch`·`sd_layer_cell_hint` (ko/en 동시, 각 51개).
- **DB — 테이블은 남긴다**: 마이그레이션 `0055_delete_layersdexception.py` 는 `SeparateDatabaseAndState` 로 Django 상태에서만
  모델을 지운다. `api_layersdexception` 테이블과 기존 신청·승인 데이터는 **그대로** 남는다(`sqlmigrate api 0055` = no-op).
  새 설계에서 참고·이관한 뒤 필요 없으면 별도 결정으로 DROP 한다. 기존 마이그레이션 0052~0054 는 손대지 않았다.
- **테스트**: 백엔드 729 → 693건(−36, `LayerSdCheckTest`). 프론트 28 → 24 스위트, 393건 통과. `tsc --noEmit` 오류 0.
- **수동 검증 시나리오** (개발환경 `http://localhost:10011`, `AUTH_MODE=dev`):
  1. [아무 사용자 — 예: `pl_user`] 홈 진입 → `의뢰서 작성하기 / 결재 현황 보기 / 전체 가이드` 줄 **아래에 `🧩 SD-Layer 예외` 버튼이 없어야** 정상.
     `agent_j1`(TE_J)·`agent_p1`(TE_P)·MASTER 로 바꿔도 없어야 한다.
  2. [`pl_user`] 의뢰서 작성 → STEP3(J-layer) `+ 행 추가` → SD `1000.123 월평동 지점`, Layer `2000` 입력(나머지 필수값 채움) → `다음`
     → STEP4 로 **넘어가면** 정상. SD·Layer 칸에 빨간 테두리·툴팁이 **없어야** 한다.
  3. [같은 문서] STEP4(O-layer)에도 SD `1000.123 x`, Layer `2000` 행을 넣고 `다음` → STEP5 → `상신` → 상신 완료 토스트,
     결재 현황에서 상태 `검토중` 이면 정상.
  4. [반려 후 재상신] 위 문서를 지정 PL 로 반려 → 의뢰자로 재상신 → 통과하면 정상(예전엔 400 "SD 첫 숫자가 Layer 와 일치하지 않습니다").
  5. [브라우저 주소창] `http://localhost:10011/api/layer-sd-exceptions/` → 404 면 정상.
- **실패로 보이는 신호**: 홈에 `SD-Layer 예외` 버튼이 남아 있음 / STEP3·4 에서 "SD 첫 숫자가 Layer 와 일치하지 않습니다" 오류 /
  화면에 `request.sd_layer_…` 같은 키 문자열이 그대로 보임 / 배포 시 마이그레이션 0055 에서 테이블 삭제 SQL 이 실행됨.

### 기능 변경 (2026-10-15 — 상세 목적 'Overlay 변경' → 'Overlay만 변경' 이름·저장값 변경 + 단독 선택만 허용)

- **의도(사용자)**: 지금까지는 'Overlay 변경'을 다른 상세 목적과 함께 고를 수 있었다. 이제 이 항목은 **단독으로만** 고르게 해
  'Overlay만 변경' 문서는 항상 J 를 뺀 결재 경로(`PL → R → P ∥ O ∥ [E] ∥ RA`)를 타게 한다. 이름도 의미에 맞게 'Overlay만 변경'으로 바꾼다.
  **이미 저장·진행 중인 문서는 바꾸지 않는다**(사용자 결정).
- **이름·저장값 변경(사용자 결정: 저장값까지)**: `OPTION_OTHER_PURPOSE` 의 `'Overlay 변경'` → **`'Overlay만 변경'`**.
  버튼 문구가 곧 저장값이므로 새 문서의 `other_purpose`·자동 제목(`신규-[Overlay만 변경]`)·결재 현황 목적 칸에 새 이름이 들어간다.
  - **구 값 호환**: 2026-10-15 이전 문서는 `'Overlay 변경'`으로 저장돼 있다. 저장값은 건드리지 않고(마이그레이션 없음) 아래처럼 **두 값을 같은 항목으로 본다**.
    - 백엔드 `RequestDocument.OTHER_PURPOSE_OVERLAY_VALUES`(신·구 값) — `skip_j_stage()` 가 둘 중 하나 **단독**이면 참.
    - 프론트 `constants.ts` `OTHER_PURPOSE_OVERLAY`/`OTHER_PURPOSE_OVERLAY_LEGACY`, `isOverlayPurpose()`, `isOverlayOnlyPurpose()`
      (상세 페이지 결재 경로 탭 JOB `해당없음` 판정 — `PagedDetailView` skipJStage).
    - `MERGE_ENABLED_PURPOSES` 에 구 값도 남겼다 — 빼면 구 값 임시저장 문서를 열 때 Merge 사용 목적이 없다고 보고 참조·비교 상태를 비워 버린다.
    - STEP 1 'Overlay만 변경' 버튼은 구 값이 들어 있어도 **선택 상태로 보이고**, 누르면 신·구 값을 모두 해제한다.
- **단독 선택 강제(화면만, 사용자 결정)** — `Step1.tsx` 상세 목적 버튼 클릭:
  - 이미 선택된 버튼 클릭(해제)·충돌 없는 선택은 지금과 같다(모달 없음).
  - 다른 목적이 선택된 상태에서 **'Overlay만 변경'** 클릭 → 확인 모달 `request.overlay_exclusive_to_overlay_msg`
    ("선택된 상세 목적({{list}})이 해제됩니다") → 확인 시 `['Overlay만 변경']` 만 남김 / 취소 시 그대로.
  - 'Overlay만 변경'(구 값 포함)이 선택된 상태에서 **다른 목적** 클릭 → `request.overlay_exclusive_from_overlay_msg`
    → 확인 시 Overlay 를 빼고 누른 항목 추가 / 취소 시 그대로.
  - 판정은 `overlayExclusiveConflicts(current, clicked)`(해제될 항목 목록, 비면 충돌 없음), 모달 상태는 `index.tsx` `overlayExclusiveConfirm`.
  - Merge: Layer 추가/삭제·STEPSEQ 변경 ↔ Overlay만 변경 전환은 셋 다 Merge 사용 목적이라 참조·비교 상태가 유지된다.
    Overlay만 변경 → FirstA·공법·B 변경으로 바꾸면 기존 규칙대로 참조·비교 상태가 비워진다(J/O 표는 유지).
  - '연구소 제품'은 Only MAP 전용이고 Only MAP 에서는 Overlay만 변경 버튼이 잠겨 있어 서로 충돌하지 않는다.
- **변경 없음(의도)**: 백엔드 상신/재상신 검증(조합 거부 없음 — API 직접 호출로는 조합 저장 가능, 이때 J 유지),
  기존·임시저장·반려 문서의 저장값(불러올 때 정리하지 않음 — 버튼을 다시 누를 때부터 새 규칙), 정적 목업 HTML
  (`frontend/public/guide-mockup.html`, `docs/*mockup*.html`·`merge_manual_input_plan.html` 의 'Overlay 변경' 문구).
- **i18n**: `request.overlay_exclusive_confirm_title` / `overlay_exclusive_to_overlay_msg` / `overlay_exclusive_from_overlay_msg` 를 ko/en 동시 추가.
  가이드 투어 `guide.tour.step.groups.s1g3.desc`, `guide.tour.steps.request.flow.ref_doc_merge` 의 항목명을 'Overlay만 변경'(en `Overlay-only Change`)으로 갱신.
- **케이스 러너**: `payload.OTHER_PURPOSE_OVERLAY` 를 새 값으로, R-10/R-11 이름 갱신(R-11 은 API 로만 만들 수 있는 조합).
- **검증**: `tsc --noEmit` 에러 0 / 프론트 `npm test` 25 suites·403 tests 통과(신규 `overlayExclusivePurpose.test.tsx` 10건) /
  백엔드 `manage.py test api` 697건 OK(신규: 구 값 단독 J 미생성·구 값 조합 J 생성) /
  케이스 러너(로컬 sqlite 개발 서버 + 시드 마스터 데이터) PASS 103 · FAIL 6 · SKIP 15 — R-10·R-11·F-08·X-07 PASS,
  FAIL 6건(R-16·F-11·F-13·N-03 'MAP 삭제', M-08, W-02)은 **변경 전 코드에서도 동일하게 FAIL**(이번 변경 무관).
- **수동 시나리오**:
  1. [`/request` 의뢰서 작성 → STEP 1] → 라인·조합법·제품 이름·조리법 선택 → [기대: 상세 목적에 **Overlay만 변경** 버튼, 'Overlay 변경'은 없음.]
  2. [FirstA 변경 + STEPSEQ 변경 클릭 → Overlay만 변경 클릭] → [기대: 'Overlay만 변경 단독 선택' 모달, 문구에 "FirstA 변경, STEPSEQ 변경".
     확인 → Overlay만 변경만 선택 / 취소 → 원래 두 개 유지.]
  3. [Overlay만 변경만 선택된 상태 → B 변경 클릭] → [기대: "'B 변경'을(를) 선택하면 Overlay만 변경이 해제됩니다" 모달. 확인 → B 변경만 선택.]
  4. [Overlay만 변경 단독으로 상신 → 지정 PL 합의 → R 합의] → 결재 현황 → 행 클릭 → '결재 경로' 탭 → [기대: JOB 칸 `해당없음`, 제목에 `[Overlay만 변경]`.]
  5. [2026-10-15 이전에 'Overlay 변경'으로 상신된 진행 중 문서 열기] → [기대: 결재 경로가 이전과 같다(단독이면 JOB `해당없음`, 조합이면 JOB 진행).]
  6. [이전에 'Overlay 변경'+다른 목적으로 임시저장한 문서 수정 열기] → [기대: Overlay만 변경 버튼과 다른 버튼이 둘 다 선택 상태로 보인다(값 그대로).
     다른 버튼을 하나 더 누르면 모달이 뜬다.]
  7. [언어 English 로 2·3 반복] → [기대: 모달 제목 `Overlay-only Change: Select Alone`. 버튼 문구는 저장값이라 한글 그대로.]
- **실패 신호**: 두 버튼이 동시에 선택됨(모달 없이) / 취소했는데 선택이 바뀜 / 화면에 `request.overlay_exclusive_…` 키 문자열 노출 /
  구 값 문서에서 JOB 칸이 '대기'로 영원히 남음.

### 기능 변경 (2026-10-14 — Step1 '기타 목적' → '상세 목적' 명칭 변경 + 'FirstA 변경' 첫 항목으로)

- **의도(사용자)**: '기타'라는 느낌보다 요청 목적의 **세부 목적**이라는 의미를 분명히 주기 위함.
- **명칭 변경(화면 표시 문구만, 사용자 결정: 범위 b)** — ko `상세 목적` / en `Detailed Purpose`.
  - `request.other_purpose` (Step1 라벨), `guide.feat.step1_other_purpose` (가이드 배지 패널 제목)
  - 요청 목적 전환 확인 모달 3종: `request.only_map_confirm_msg` / `map_delete_edit_confirm_msg` /
    `adi_cd_request_purpose_confirm_msg`
  - 가이드 투어 설명: `guide.tour.step.groups.s1g3.desc`, `guide.tour.steps.request.flow.ref_doc_merge`
  - ⚠️ ko.json 의 `map_delete_edit_confirm_msg`·`adi_cd_request_purpose_confirm_msg` 는 `\uXXXX` 이스케이프로
    저장돼 있다 — "기타 목적"으로 grep 하면 안 걸린다. 이번에도 이스케이프 형태를 유지했다.
- **가이드 문구 오류 수정(발견 보고 → 사용자 결정 1번)**: `guide.tour.step.groups.s1g4.desc` 가
  "기타 목적에서 'ADI CD 변경'을 고르면"이었으나 ADI CD 변경은 2026-08-20 에 요청 목적으로 승격됐으므로
  "요청 목적에서 …"(en: `under Request Purpose`)로 고쳤다.
- **버튼 순서**: `RequestPage/constants.ts` `OPTION_OTHER_PURPOSE` 에서 `'FirstA 변경'` 을 맨 앞으로 이동 →
  `FirstA 변경 · Layer 추가/삭제 · STEPSEQ 변경 · 공법 추가/변경 · Overlay 변경 · B 변경 · 연구소 제품`.
  이 배열은 Step1 버튼 렌더에만 쓰인다. `other_purpose[]` 는 **클릭한 순서대로** 저장되므로 저장값·기존 문서·
  결재 경로 판정(`OTHER_PURPOSE_OVERLAY` 등 값 비교)에는 영향이 없다.
- **변경 없음(의도)**: 필드명 `other_purpose`, DB/백엔드, 결재 로직, 코드 주석·변수명, 정적 목업
  `frontend/public/guide-mockup.html`(범위 b 제외).
- **검증**: `tsc --noEmit` 에러 0(변경 전과 동일) / 프론트 `npm test` 27 suites·450 tests 통과 /
  백엔드 `manage.py test api` 729건 중 1건 error — `OidcCallbackValidationTest.test_valid_login_issues_service_cookies_and_consumes_state`
  (`KeyError: 'access_token'`), `git stash` 로 변경 전 코드에서도 동일하게 실패함을 확인한 **기존 실패**(이번 변경 무관).
  결재 흐름을 건드리지 않아 케이스 러너는 대상 아님.
  - 참고: 원격 세션 기본 `python3` 이 3.13 이면 §1.4.1 절차의 `Pillow==10.3.0` 빌드가 실패한다 → `python3.12 -m venv` 로 대체해 실행.
- **수동 시나리오**:
  1. [`/request` 의뢰서 작성 → STEP 1 의뢰 상세] → [기대 결과: 요청 목적 아래 라벨이 **상세 목적**이고, 첫 버튼이
     **FirstA 변경**, 이어서 Layer 추가/삭제 … 연구소 제품 순. '기타 목적'이 보이면 실패.]
  2. [라인·조합법·제품 이름·조리법 입력 → 상세 목적 'FirstA 변경' + 'Overlay 변경' 클릭 → 임시저장 → 다시 열기]
     → [기대 결과: 두 버튼이 선택 상태로 복원된다.]
  3. [상세 목적 라벨 옆 '가이드' 배지 클릭] → [기대 결과: 슬라이드 패널 제목이 **상세 목적**.]
  4. [요청 목적 `Only MAP` / `MAP 삭제` / `ADI CD 변경` 각각 클릭] → [기대 결과: 확인 모달 문구가 "… **상세 목적**, …".]
  5. [상단 네비게이션 사용자 메뉴(드롭다운) → 언어 English 선택 후 1·3·4 반복] → [기대 결과: `Detailed Purpose` 로 표시.]
  6. [STEP 1 제목 '📋 의뢰 상세' 옆 가이드 투어 배지 클릭 → '다음'으로 '참조 요청서 Merge' / 'ADI CD 변경' 단계까지 이동]
     → [기대 결과: 각각 "**상세 목적**에서 …", "**요청 목적**에서 'ADI CD 변경'을 고르면 …".]
  7. [홈 화면 → 전체 가이드 투어(GuideTourModal) 재생 → 참조 요청서 Merge 장면] → [기대 결과: 자막이 "**상세 목적**에서 'Layer 추가/삭제'… ".]

### 기능 변경 (2026-10-12 — SD-Layer 예외: 누구나 사유와 함께 신청 → 팀·P 합의 / 반려, 홈 버튼 전체 노출·대기 건수)

> ⛔ **2026-10-14 삭제됨** — 이 항목의 기능은 모두 없어졌다(위 '기능 삭제 (2026-10-14 — SD-Layer 검사·예외 전부 삭제)' 항목). 아래는 이력이다.

아래 2026-10-07·2026-10-05 항목의 **등록 권한·관리 화면** 내용을 다음과 같이 바꾼다(이 항목이 우선). 비교 규칙
(SD 첫 숫자 ↔ Layer, 숫자 값 비교, 검사 제외 행)과 상신 차단 경로(submit·resubmit·requester-resubmit·peer-submit·
direct-approve)는 그대로다.

- **흐름**: 예외는 더 이상 팀이 바로 등록하지 않는다. **로그인한 누구나** 사유를 적어 **신청**하고(`PENDING`),
  두 칸의 합의가 **모두** 끝나야 **승인**(`APPROVED`)되어 상신 검사에 쓰인다. 합의자는 사유를 적어 **반려**(`REJECTED`)할 수 있다.
  | 표 | 팀 칸(team) | P 칸(p) |
  |---|---|---|
  | J-layer | TE_J | TE_P·TE_Q |
  | O-layer | TE_O | TE_P·TE_Q |
  MASTER 는 두 칸 모두 채울 수 있다(혼자 합의하면 바로 승인). 신청자가 합의자 역할이면 자기 신청에도 합의할 수 있다.
- **권한** (`CanManageLayerSdException` — 이름은 그대로, 의미 변경):
  - 조회·신청: 로그인한 누구나.
  - 합의: 위 표의 칸 역할만(다른 칸·다른 표는 403). 이미 찬 칸·대기 아닌 신청은 400.
  - 반려: 그 표의 합의자(J: TE_J·TE_P·TE_Q·MASTER / O: TE_O·TE_P·TE_Q·MASTER). 사유 필수, 대기 아닌 신청은 400.
  - 삭제: 그 표의 합의자는 상태와 무관하게 삭제. 신청자 본인은 **승인 전**(대기·반려) 신청만 삭제(= 신청 취소).
- **상신 검사**: `layer_sd_check.exception_keys()` 와 작성 화면(`layerSdExceptionsAPI.list(table, 'APPROVED')`) 모두
  **승인된 예외만** 쓴다. 막혔을 때 안내 문구는 "홈 화면의 SD-Layer 예외에서 신청하세요(J·P / O·P 합의 후 적용)"로 바뀌었다.
- **중복 신청**: 같은 표에 **대기·승인** 상태로 같은 (Process ID, SP, SD 첫 숫자, Layer) 가 있으면 400
  (`이미 신청되었거나 승인된 예외입니다.`). 매칭과 같은 **숫자 값 정규화**로 비교한다 — `100.930/0200` 과 `100.93/200` 은 중복
  (예전엔 원문 비교라 둘 다 등록됐다). **반려된 조합은 다시 신청할 수 있다** — 그래서 DB 유니크 제약을 없앴다.
- **데이터**: `LayerSdException` 에 `status`(PENDING/APPROVED/REJECTED, 인덱스), `reason`(신청 사유),
  `team_agreed_by/_name/_at`, `p_agreed_by/_name/_at`, `rejected_by/_name/_at`, `reject_reason` 추가.
  `created_by`·`created_by_name` 은 **신청자**다. 마이그레이션 `0054_layersdexception_request_agree.py` —
  **기존 예외는 모두 `APPROVED`** 로 채운 뒤 새 행 기본값을 `PENDING` 으로 바꾸고, `unique_together` 를 제거한다.
- **API**:
  - `GET /api/layer-sd-exceptions/?table=J|O&status=PENDING|APPROVED|REJECTED` — `status` 생략 시 전체.
  - `POST /api/layer-sd-exceptions/` — 입력 `table, process_id, sp, sd, layerid, reason`(사유 필수). 결과는 `PENDING`.
    상태·합의·반려 필드는 읽기 전용.
  - `POST /api/layer-sd-exceptions/{id}/agree/` — `{slot: 'team' | 'p'}`. 두 칸이 차면 `APPROVED`.
  - `POST /api/layer-sd-exceptions/{id}/reject/` — `{reason}`(필수).
  - `GET /api/layer-sd-exceptions/pending-count/` — `{J, O, total}` (합의 대기 건수, 로그인한 누구나).
  - `DELETE /api/layer-sd-exceptions/{id}/` — 위 삭제 권한.
- **UI**:
  - 홈: `🧩 SD-Layer 예외` 버튼을 **모든 사용자**에게 보여준다(역할 없는 사용자 포함). 합의 대기 건수(J+O 합계)가 있으면
    `🧩 SD-Layer 예외 (2)` 로 표시하고, 0 이거나 건수를 못 불러오면 숫자 없이 보인다. 홈 진입 시와 모달을 닫을 때 다시 불러온다
    (다른 사람이 처리한 건은 새로 열어야 반영된다 — 실시간 갱신 없음).
  - 모달(`LayerSdExceptionModal.tsx`, props `role`·`loginid`): J/O 탭(대기 건수가 있으면 `J-layer (1)`), TE_O 는 O 탭부터.
    ① **신청** — 기존 엑셀 붙여넣기 입력 표 + **신청 사유** 입력칸(한 번에 신청하는 모든 행에 같은 사유). 사유가 비면 신청하지 않고 안내.
    ② **목록** — 상태 필터 `합의 대기(기본) / 승인 / 반려 / 전체`(건수 표시). 열: 상태(반려면 `반려: 이름 — 사유`) /
    Process ID / SP / SD / Layer / 사유 / **신청자 이름·신청 시각** / J(O) 합의 / P 합의 / 작업.
    합의 칸은 합의됐으면 `✓ 이름 + 시각`, 내가 채울 수 있으면 `합의` 버튼, 아니면 `대기`. 작업 열은 합의자에게 `반려`(사유 입력 →
    확인)·`삭제`(확인 두 단계), 일반 사용자에게는 본인의 승인 전 신청에만 `신청 취소`(확인 두 단계).
  - 메일 알림은 없다.
- **i18n**: `request.sd_layer_exc_btn_count`·`_tab_count`·`_reason_*`·`_col_status/_reason/_team_j/_team_o/_p`·
  `_status_PENDING/_APPROVED/_REJECTED`·`_filter_all`·`_waiting`·`_agree_*`·`_reject_*`·`_rejected_by`·`_cancel_*` 추가,
  `_btn_hint`·`_title`·`_desc`·`_manual_title_j/_o`·`_saved_*`·`_col_creator`·`_add_*`·`_delete_*`·`jayer/oayer_sd_layer_mismatch`
  문구 변경, `_readonly_hint` 삭제(ko/en 동시).
- **테스트**: 백엔드 `LayerSdCheckTest` 27 → 36건(누구나 신청·사유 필수·두 칸 합의 후 승인·칸별 역할·MASTER 두 칸·
  본인 신청 합의·반려·반려 후 재신청·숫자 정규화 중복·상태 필터·대기 건수·삭제/취소 권한·안내 문구).
  프론트 `LayerSdExceptionModal.test.tsx`(20건으로 교체), `HomePage.sdException.test.tsx`(전체 역할 노출·(N) 표시·
  닫을 때 재조회), `layerSdMismatch.test.tsx`(+1 승인 예외만 요청), `helpers.test.ts`(픽스처 필드).
- **알려진 한계**: ① 합의 대기 건수·목록은 실시간으로 바뀌지 않는다(모달을 다시 열면 반영). ② 합의 후 되돌리기(합의 취소)는 없다 —
  잘못 승인됐으면 삭제 후 다시 신청한다. ③ 신청·합의·반려 이력은 행의 마지막 값만 남는다(삭제 로그 없음).
- **수동 검증 시나리오** (개발환경 `http://localhost:10011`, `AUTH_MODE=dev` — 화면 우상단 DEV 사용자 전환으로 역할을 바꾼다):
  1. [`pl_user`(PL)] 홈 → `의뢰서 작성하기 / 결재 현황 보기 / 전체 가이드` **아랫줄**에 `🧩 SD-Layer 예외` 버튼이 보이면 정상
     (대기 건이 없으면 숫자 없음). 클릭 → J 탭 'J-layer 예외 신청' 표 + '신청 사유' 칸이 보인다.
     엑셀에서 `P1 | SP01 | 1000.123 월평동 지점 | 2000` 두 줄을 복사해 첫 칸에 붙여넣기 → 사유를 비운 채 `신청` →
     "신청 사유를 입력하세요." 가 보이고 아무것도 신청되지 않아야 한다. 사유 `공정 특성` 입력 → `신청` →
     "예외 2건을 신청했습니다…" 토스트, 목록(합의 대기)에 2행 + 신청자 칸에 **RM**(pl_user 시드 이름) + 사유 `공정 특성`, J/P 합의 칸 모두 `대기`.
     각 행 끝에 `신청 취소` 버튼만 있어야 한다(합의·반려 버튼 없음).
  2. [같은 사용자] 모달 `닫기` → 홈 버튼이 `🧩 SD-Layer 예외 (2)` 로 바뀌면 정상.
  3. [`agent_j1`(TE_J)] 홈 → 버튼 `(2)` → 모달 J 탭 이름이 `J-layer (2)`. 첫 행의 **J 합의** 칸에만 `합의` 버튼이 있고 P 합의 칸은 `대기`.
     `합의` 클릭 → J 합의 칸이 `✓ 차범근 + 시각`(agent_j1 시드 이름) 으로 바뀌고 상태는 여전히 `합의 대기`. O 탭에서는 합의·반려·삭제 버튼이 없어야 한다.
  4. [`agent_p1`(TE_P)] 같은 행의 **P 합의** 칸 `합의` 클릭 → 그 행이 합의 대기 목록에서 사라지고 `승인` 필터에서 `승인` 으로 보이면 정상.
     모달을 닫으면 홈 버튼이 `(1)` 로 줄어든다.
  5. [`pl_user`] 1번과 같은 값(SD `1000.123 월평동 지점`, Layer `2000`, 같은 Process ID·SP)인 J-layer 행이 있는 의뢰서 →
     STEP3 `다음` 이 통과하면 정상. 아직 합의 대기인 두 번째 행(P2)과 같은 값의 행은 계속 막혀야 하고, 토스트에
     "…홈 화면의 SD-Layer 예외에서 예외를 신청하세요(J·P 합의 후 적용)." 가 보여야 한다.
  6. [`agent_o1`(TE_O)] 홈 → 모달이 **O 탭부터** 열린다. J 탭의 남은 대기 행에 합의 버튼이 **없어야** 한다.
  7. [반려 — `agent_j1`] 남은 대기 행 `반려` → 사유를 비운 채 `확인` → "반려 사유를 입력하세요." / 사유 `Layer 오기입` → `확인` →
     `반려` 필터에서 상태 `반려` + `반려: 차범근 — Layer 오기입` 이 보이면 정상. [`pl_user`] 같은 조합을 다시 신청하면 성공해야 한다
     (반려 건은 재신청 가능). 대기·승인 건과 같은 조합(예: `100.930/0200` 승인 후 `100.93/200`)은 실패 토스트.
  8. [MASTER] 대기 행의 J 합의·P 합의 두 칸 모두 `합의` 버튼이 보이고, 둘 다 누르면 바로 승인된다. 승인 행에 `삭제` 버튼이 있다.
  9. [기존 데이터] 배포 전 등록돼 있던 예외는 `승인` 필터에 보이고 사유·합의 칸은 `-` 다. 해당 예외에 기대던 문서는 그대로 상신돼야 한다.
- **실패로 보이는 신호**: 홈 버튼이 일부 역할에게만 보임 / 한 칸만 합의했는데 상신이 통과함 / 합의 대기 행이 작성 화면 검사를 통과시킴 /
  일반 사용자에게 남의 신청 `삭제` 버튼이 보임 / 마이그레이션 후 기존 예외가 `합의 대기` 로 보임.

### 기능 변경 (2026-10-07 — SD-Layer 예외: 버튼 아랫줄 배치 / J·O 탭 상시 표시·상대 탭 조회 전용)

> ⛔ **2026-10-14 삭제됨** — 이 항목의 기능은 모두 없어졌다(위 '기능 삭제 (2026-10-14 — SD-Layer 검사·예외 전부 삭제)' 항목). 아래는 이력이다.

바로 아래 2026-10-07 항목의 '예외 관리 화면 이동' 내용을 다음과 같이 바꾼다(이 항목이 우선).

- **버튼 위치**: `🧩 SD-Layer 예외` 버튼을 `의뢰서 작성하기 / 결재 현황 보기 / 전체 가이드` 버튼 줄 **옆이 아니라 아랫줄**
  (별도 `.hero-actions` 줄, `HomePage.tsx`)에 둔다. 보이는 역할은 그대로 `SD_EXCEPTION_ROLES`(TE_J·TE_O·TE_P·TE_Q·MASTER).
- **탭**: 모달(`LayerSdExceptionModal.tsx`)은 역할과 관계없이 **J-layer / O-layer 두 탭을 늘 보여준다.**
  props 가 `tables` → `manageableTables`(등록·삭제 가능한 표)로 바뀌었고, 목록은 J·O 둘 다 불러온다.
  처음 열리는 탭은 관리 가능한 첫 표(TE_O → O, 나머지 → J).
  | 역할 | J 탭 | O 탭 |
  |---|---|---|
  | TE_J | 관리(추가·삭제) | 조회 전용 |
  | TE_O | 조회 전용 | 관리(추가·삭제) |
  | TE_P·TE_Q(2026-12-28)·MASTER | 관리 | 관리 |
  조회 전용 탭은 '예외 추가' 입력 표와 '등록된 예외' 행의 삭제 버튼을 숨기고 안내 문구(`request.sd_layer_exc_readonly_hint`)를 보인다.
- **서버 변경 없음**: 목록 조회는 원래 로그인한 누구나 가능하고, 등록·삭제 권한(`CanManageLayerSdException`)은 그대로다
  (MASTER 는 이전부터 J·O 둘 다 관리 가능).
- **i18n**: `request.sd_layer_exc_readonly_hint` 추가(ko/en 동시).
- **테스트**: `LayerSdExceptionModal.test.tsx`(탭 상시 표시·조회 전용 탭 케이스로 교체/추가), `HomePage.sdException.test.tsx`
  (TE_J/TE_O 상대 탭 조회 전용, TE_P·MASTER 두 탭 관리, 버튼이 아랫줄에 있는지).
- **수동 검증 시나리오** (개발환경 `http://localhost:10011`, `AUTH_MODE=dev`):
  1. [`agent_j1`(TE_J)] 홈 → 상단 `의뢰서 작성하기 / 결재 현황 보기 / 전체 가이드` **아랫줄**에 `🧩 SD-Layer 예외` 버튼이 있으면 정상.
     클릭 → J/O 탭 두 개, J 탭이 선택된 상태로 'J-layer 예외 추가' 표가 보인다. O 탭 클릭 → 입력 표 없이 "이 탭은 조회만…"
     안내 + O 예외 목록(삭제 버튼 없음)이 보이면 정상.
  2. [`agent_o1`(TE_O)] 같은 버튼 → O 탭이 먼저 선택되고 'O-layer 예외 추가' 표가 보인다. J 탭은 조회 전용이어야 한다.
  3. [`agent_p1`(TE_P) / MASTER 계정] 두 탭 모두 입력 표·삭제 버튼이 보이고 등록·삭제가 되면 정상.
  4. [`pl_user`] 홈에 버튼이 없어야 한다. 화면 폭을 좁혔을 때(모바일) 버튼 줄이 세로로 쌓여도 예외 버튼이 맨 아래에 있으면 정상.

### 기능 변경 (2026-10-07 — SD-Layer 검사: 숫자 값 비교 / ASCII 숫자 / peer-submit·direct-approve 검사 / 예외 관리 홈 이동·엑셀 붙여넣기)

> ⛔ **2026-10-14 삭제됨** — 이 항목의 기능은 모두 없어졌다(위 '기능 삭제 (2026-10-14 — SD-Layer 검사·예외 전부 삭제)' 항목). 아래는 이력이다.

2026-10-05 항목(아래)을 다음과 같이 바꾼다. 아래 항목과 다르면 **이 항목이 우선**한다.

- **숫자 값 비교**: SD 첫 숫자와 `layerid` 를 문자열이 아니라 **숫자 값**으로 비교한다 — `100.930 = 100.93`,
  `100.0 = 100`, `0100 = 100`. 정규화 규칙(`normalize_number` ↔ `helpers.ts` `normalizeNumber`, 두 구현 동일):
  `^\d+(\.\d+)?$` 형식이면 정수부 앞 0 과 소수부 끝 0 을 지운다. 점이 2개 이상(`1.2.30`)이거나 숫자가 아닌 값(`M1`)은
  trim 한 문자열 그대로 비교한다. **예외 매칭 키**의 SD 첫 숫자·`layerid` 도 같은 정규화로 비교한다
  (예외 `100.930/0200` 은 행 `100.93 …/200` 에 적용된다).
- **ASCII 숫자만**: 서버 정규식에 `re.ASCII` 를 넣어 프론트(JS `\d`)와 맞췄다. 전각(`１０００`)·아랍 숫자로 시작하는 SD 는
  "숫자로 시작하지 않는 SD" 로 보고 통과한다(예전엔 화면은 통과·서버는 400 으로 판정이 갈렸다).
  예외 등록 입력 검증(`LayerSdExceptionSerializer`)도 같은 추출 함수(`extract_sd_number`)를 써 전각 숫자 SD 는 400.
- **검사 경로 추가**: `peer-submit`(지정 PL 수정 후 상신 — 본인 PL 단계 확인 직후, 단계 진행 전)과
  `direct-approve`(MASTER 이력 바로 등록 — `_validate_bb_mapping` 직후)도 `layer_sd_check.validate_document()` 로 막는다(400).
  화면은 두 경로 모두 원래 `validate(5)` 를 거치므로 동작 변화는 없고, API 직접 호출 우회만 막힌다.
- **예외 저장 형식**: `LayerSdException` 에 `sd`(SD 원문 전체, `max_length=255`) 필드 추가 — 마이그레이션 `0053_layersdexception_sd.py`.
  등록 API 입력은 `sd_number` 대신 **`sd`**(예: `1000.123 월평동 지점`)이고, 서버가 `sd_number`(맨 앞 숫자, 매칭 키)를 뽑아 채운다
  (`sd_number` 는 읽기 전용). 숫자로 시작하지 않는 `sd` 는 400. 매칭 규칙은 그대로 **SD 첫 숫자** 기준이라, 뒤 글만 다른
  `1000.123 다른 지점` 은 같은 조합으로 보고 중복 400(`이미 등록된 예외입니다.`). 기존 예외(`sd` 빈 값)는 그대로 동작하고 화면 SD 칸엔
  `sd_number` 를 보여준다.
- **예외 관리 화면 이동**: 의뢰서 작성 STEP3·STEP4 툴바의 `SD-Layer 예외` 버튼·모달을 없애고 **홈 상단 버튼 줄**
  (`의뢰 시작 / 결재 현황 / 가이드` 옆)에 `🧩 SD-Layer 예외` 버튼을 둔다 — 관리 권한 역할(`SD_EXCEPTION_ROLES`)에게만 보인다.
  모달(`components/LayerSdExceptionModal.tsx`)은 관리 가능한 표만 탭으로 보여준다(TE_J: J, TE_O: O, TE_P·TE_Q·MASTER: J·O 탭).
  문서 맥락이 없으므로 '이 문서의 불일치 행' 영역은 없앴다. 작성 화면은 검증용 예외 목록 로드만 유지한다.
- **엑셀 붙여넣기 + 일괄 등록**: 등록 입력이 여러 행 표(Process ID·SP·SD·Layer)가 됐다. 비고(tbvtlv) 좌표 표
  (`Step3.tsx` `handleTbvtlvCoordPaste`)와 같은 방식으로, 엑셀에서 복사한 여러 칸·여러 행을 아무 칸에 붙여넣으면
  **그 칸부터 오른쪽으로** 채우고 모자란 행은 자동으로 늘린다. `추가` 는 빈 행을 뺀 모든 행을 한 건씩 등록한다 —
  SD 가 숫자로 시작하지 않거나 Layer 가 빈 행이 하나라도 있으면 아무것도 등록하지 않고 그 행을 빨갛게 표시한다.
  등록에 실패한 행(중복·권한)만 입력 표에 남기고 성공·실패 건수를 토스트로 알린다.
- **i18n**: `request.sd_layer_exc_title`·`_tab_j/_o`·`_manual_title_j/_o`·`_paste_hint`·`_row_add`·`_sd_invalid`·`_list_load_failed`
  추가, `_add_success`/`_add_failed`/`_desc` 문구 변경(건수 `{{count}}`), 쓰지 않게 된 `_title_j/_o`·`_mismatch_*`·`_register`·
  `_manual_title`·`_col_sd_number`·`_sd_number_invalid` 삭제(ko/en 동시).
- **테스트**: 백엔드 `LayerSdCheckTest` 19 → 27건(숫자 값 비교·정규화·예외 정규화 매칭·전각 숫자·SD 전체 저장·peer-submit·direct-approve).
  프론트 `helpers.test.ts`(+5), `layerSdMismatch.test.tsx`(작성 화면 버튼 없음 4건·숫자 값 비교 1건으로 교체),
  신규 `components/LayerSdExceptionModal.test.tsx`(9건)·`pages/HomePage.sdException.test.tsx`(7건).
- **수동 검증 시나리오** (개발환경 `http://localhost:10011`, `AUTH_MODE=dev`):
  1. [`pl_user`] 의뢰서 작성 → STEP3 `+ 행 추가` 로 SD `100.930 월평동`, Layer `100.93` → `다음` → STEP4 로 넘어가면 정상.
     Layer 를 `100.931` 로 바꾸면 막히고 빨간 셀 표시가 돼야 한다. STEP3·STEP4 툴바에 `SD-Layer 예외` 버튼이 **어떤 역할로도 없어야** 한다.
  2. [`agent_j1`(TE_J)] 홈 → 상단 `🧩 SD-Layer 예외` 클릭 → 탭 없이 'J-layer 예외 추가' 표가 보이면 정상.
     엑셀에서 `P1 | SP01 | 1000.123 월평동 지점 | 2000` 두 줄을 복사해 첫 칸에 붙여넣기 → 2행·4칸이 채워지고 → `추가` →
     "예외 2건을 등록했습니다." + '등록된 예외' 표의 SD 칸에 **원문 전체**(`1000.123 월평동 지점`)가 보이면 정상.
  3. [같은 모달] SP 칸에 `SP01⇥1000.123 x⇥2000` 3칸을 붙여넣기 → SP·SD·Layer 만 채워지면 정상. SD 를 `ABLD` 로 두고 `추가` →
     등록 0건, 빨간 행 + "빨간 행을 확인하세요…" 안내. 같은 4개 값을 다시 `추가` → 실패 토스트, 그 행만 입력 표에 남아야 한다.
  4. [`agent_p1`(TE_P)/MASTER] 홈 버튼 → J/O 탭 두 개, 탭마다 다른 목록. [`agent_o1`(TE_O)] O 표만. [`pl_user`] 홈에 버튼이 없어야 한다.
  5. [`pl_user`] 2번 예외와 같은 (Process ID, SP, SD 첫 숫자, Layer) 행이 있는 의뢰서 → STEP3 `다음` 이 통과하면 정상(예외는 SD 첫 숫자로 매칭).
  6. [서버 방어, 선택] 불일치 문서로 `POST /api/documents/{id}/peer-submit/`(지정 PL 계정)·`/direct-approve/`(MASTER) 직접 호출 →
     400 `J-layer 1행의 SD 첫 숫자가 Layer 와 일치하지 않습니다 (…)`.

### 기능 추가 (2026-10-05 — J/O-layer 'SD 첫 숫자 ↔ Layer 일치' 상신 검증 + 팀 공유 예외 목록)

> ⛔ **2026-10-14 삭제됨** — 이 항목의 기능은 모두 없어졌다(위 '기능 삭제 (2026-10-14 — SD-Layer 검사·예외 전부 삭제)' 항목). 아래는 이력이다.

> ⚠️ 2026-10-07 항목(위)으로 일부 바뀌었다 — 숫자 값 비교, `peer-submit`·`direct-approve` 검사, 예외 `sd` 저장·홈 관리 화면.

- **요청**: J-layer/O-layer 행의 `col_sd`(SD)에서 맨 앞 숫자(예: `1000.123 월평동 지점` → `1000.123`)가
  같은 행의 `layerid`(Layer)와 다르면 상신이 안 되게 한다. 다만 무조건 막을 수는 없으므로 **예외**를
  등록해 통과시킬 수 있고, 예외는 J·P·O 팀이 관리한다 — J-layer 예외는 TE_J, O-layer 예외는 TE_O,
  **TE_P·TE_Q 는 J·O 둘 다** (MASTER 도 둘 다, 기존 `LayerFilterSet` 권한과 같은 관례).
- **비교 규칙** (프론트 `helpers.ts` `extractSdNumber`/`findLayerSdMismatches` ↔ 백엔드 `layer_sd_check.py`
  — **두 구현은 같은 규칙이어야 한다**):
  - SD 값 앞 공백을 무시하고 **맨 앞에서 시작하는** `\d+(\.\d+)*` 를 "SD 첫 숫자"로 본다.
    `1000.123월평동` → `1000.123`. SD 가 숫자로 시작하지 않으면(`ABLD`, `SD01`, `월평동 3`) 비교할 값이 없어 통과한다.
  - `layerid`(앞뒤 공백 제거)와 **문자열 완전 일치**해야 통과한다(`1000.123` ≠ `1000.1230`).
  - **검사 제외 행**: 비활성(`st==='X'`), `new_or_copy` 가 기등록/layer삭제/미진행, `layerid` 가 빈 행.
  - **예외**: `(process_id, sp, SD 첫 숫자, layerid)` 4개 값이 **모두** 같은 행만 통과. J 예외는 J-layer 행에만,
    O 예외는 O-layer 행에만 적용된다(서로 영향 없음).
- **막는 시점**:
  - 화면 `validate()` — STEP3(J)·STEP4(O)에서 '다음'이 막히고, 불일치 행의 **SD·Layer 셀이 빨간 테두리**(마우스를
    올리면 `SD 첫 숫자 1000.123 ≠ Layer 2000`)로 표시된다. STEP5 `validate(5)`(= 상신 클릭 시 도는 최종 검증)에도
    같은 안전망이 있어 초안 복원 등으로 건너뛴 경우도 막는다.
  - 서버 — `submit` / `resubmit` / `requester_resubmit` 가 `_validate_bb_mapping` 직후
    `layer_sd_check.validate_document()` 를 호출해 400 으로 막는다(API 직접 호출 방어).
    Only MAP·MAP 삭제·ADI CD 변경은 J/O-layer 표가 없으므로 검사하지 않는다(`layer_drift` 와 같은 제외 기준).
    ~~`direct-approve`·`peer-submit` 은 검사하지 않는다~~ → **2026-10-07 부터 검사한다.**
  - 이미 상신된 문서에는 소급 적용하지 않는다(재상신부터 적용).
- **데이터**: 신규 모델 `LayerSdException`(`table`, `process_id`, `sp`, `sd_number`, `layerid`, `created_by`,
  `created_by_name`, `created_at`, 4개 값+table 유니크). 마이그레이션 `0052_layersdexception.py`.
- **API**: `GET /api/layer-sd-exceptions/?table=J|O`(**로그인한 누구나 조회** — 요청자의 화면 검증이 같은 목록을 쓴다),
  `POST`(등록 — J: TE_J·TE_P·TE_Q·MASTER, O: TE_O·TE_P·TE_Q·MASTER, 그 외 403), `DELETE /{id}/`(같은 권한). 수정(PATCH/PUT)은
  없다(삭제 후 재등록). 중복 등록·숫자 형식이 아닌 `sd_number`·빈 `layerid` 는 400. 권한 클래스 `CanManageLayerSdException`.
- **UI**: STEP3(J-layer)·STEP4(O-layer) 표 툴바(`+ 필터` 왼쪽)에 `SD-Layer 예외` 버튼 — **관리 권한이 있는 역할에게만** 보인다
  (`SD_EXCEPTION_ROLES`, 백엔드와 같은 값). 모달(`LayerSdExceptionModal.tsx`)에는 ① 이 문서의 불일치 행(`예외 등록` 한 번 클릭)
  ② 직접 추가(4개 값 입력) ③ 등록된 예외 목록(삭제는 `삭제 → 확인` 두 단계)이 있다. J 목록과 O 목록은 따로다.
  예외 목록은 작성 화면 진입 시 한 번 불러온다(`layerSdExceptionsAPI`). 불러오기에 실패하면 토스트로 알리고 예외가
  없는 것으로 검증한다(서버 검증이 더 엄격해지는 방향의 실패).
- **i18n**: `request.sd_layer_*`, `request.jayer_sd_layer_mismatch`, `request.oayer_sd_layer_mismatch` (ko/en 동시 추가).
- **테스트**: 백엔드 `LayerSdCheckTest` 19건, 프론트 `helpers.test.ts`(+9) · `layerSdMismatch.test.tsx`(20건).
  기존 RequestPage 통합 테스트 11개의 `api/client` 목에 `layerSdExceptionsAPI.list` 를 추가했다(새 호출이 생겨서).
- **알려진 한계**: ① 예외 키에 `layerid` 가 들어가 있어, 같은 행의 SD·Layer 값을 고치면 예외도 다시 등록해야 한다.
  ② `process_id`/`sp` 가 비어 있는 수동 행은 빈 값끼리 일치할 때만 예외가 적용된다. ③ 예외 등록·삭제 이력은 등록자만 남고
  삭제 로그는 없다.
- **수동 검증 시나리오** (개발환경 `http://localhost:10011`, `AUTH_MODE=dev` — 화면 우상단 DEV 사용자 전환으로 역할을 바꾼다):
  1. [일반 요청자 — `pl_user`] 의뢰서 작성 → STEP3(J-ayer) 표에서 SD `1000.123 월평동 지점`, Layer `2000` 인 행을 만든다
     (자동채움 행은 값 잠금이라 수동 `+ 행 추가` 로 입력) → `다음` 클릭 → **STEP3 에 머물고** 빨간 토스트
     "J-layer 1개 행의 SD 첫 숫자가 Layer 와 일치하지 않습니다…", 그 행의 SD·Layer 칸이 빨갛게 표시되면 정상.
     이 사용자에게는 `SD-Layer 예외` 버튼이 **보이지 않아야** 한다.
  2. [같은 문서] Layer 를 `1000.123` 으로 고치고 `다음` → STEP4 로 넘어가면 정상. SD 를 `ABLD`(숫자 없음)로 두면 Layer 가
     무엇이든 통과해야 한다.
  3. [TE_J — `agent_j1`] 불일치 문서의 STEP3 → 툴바 `SD-Layer 예외` 버튼 클릭 → 모달 "J-layer SD·Layer 일치 예외 관리" →
     '이 문서의 불일치 행' 의 `예외 등록` 클릭 → "예외를 등록했습니다" 토스트 + 아래 '등록된 예외' 표에 1건 → `닫기` → `다음` 이 통과하면 정상.
  4. [일반 요청자 — `pl_user`] 3번 이후 같은 문서로 `다음` → J-layer 는 통과(예외는 팀 공유). 같은 값의 **O-layer** 불일치는 계속
     막혀야 한다(J 예외는 O 에 적용되지 않음).
  5. [TE_P — `agent_p1`] STEP3 와 STEP4 **둘 다** 버튼이 보여야 하고, J 모달에는 3번에서 등록한 J 예외가 보이며 O 모달은 별도 목록이다.
     [TE_O — `agent_o1`] STEP4 에서만 버튼이 보이고 STEP3 에서는 안 보여야 한다.
  6. [삭제] 모달 '등록된 예외' 에서 `삭제` → `삭제할까요?` → `확인` 으로 지운 뒤, 그 예외에 기대던 문서는 다시 막혀야 한다.
  7. [서버 방어] 브라우저 우회 확인(선택): `POST /api/documents/{id}/submit/` 를 불일치 문서로 직접 호출하면 400
     `J-layer 1행의 SD 첫 숫자가 Layer 와 일치하지 않습니다 (…)` 가 와야 한다.

### 기능 변경 (2026-10-05 — 요청서 상세 모달: 검토중 시각 표시 / CC 적용 여부 '의뢰 상세' 탭으로 이동)

- 결재 경로 탭의 '검토중' 단계에 검토중 전환 시각(신규 `ApprovalStep.review_started_at`, 마이그레이션 0049)을 표시.
- `mshot_change_cc`(CC 적용 여부) 칩을 '기타' 탭 → '의뢰 상세' 탭 상세 정보 카드로 이동(값 없으면 회색 '없음'),
  엑셀도 상세 정보 시트로 이동. '기타' 탭은 '없음'만 남긴 채 유지.
- 상세·수동 검증 시나리오: `docs/APPROVAL.md` "요청서 상세 모달 — 검토중 시각 표시 + CC 적용 여부 이동" 절.
### 버그 수정 (2026-10-05 — Step1 라인/제품이 바뀌면 EXISTING 자동 매칭을 무조건 다시 판별)

- **증상**: 자동 매칭으로 EXISTING 이 선택된 뒤 Step1 의 라인/제품을 바꾸면 재매칭이 일어나지 않았다.
  `index.tsx` 자동 매칭 effect 가 `if (detail.map_type) return;` 로 끝나 있었고, Step1 이 바뀔 때
  `map_type`·`source_line`·`source_partid` 를 되돌리는 코드도 없었다. 재현 결과(수정 전):
  A/AAA(매칭) → B/BBB(매칭)로 바꾸면 EXISTING + 원본 `라인A/AAAAAAAA` 가 그대로 남고(잠금만 풀림),
  A/AAA → C/CCC(미등록)로 바꿔도 EXISTING + 옛 원본이 남았다. 미등록 제품에서 사용자가 NEW 를 고른 뒤
  등록 제품으로 바꿔도 NEW 가 유지됐다.
- **사용자 결정**: Step1 의 라인/제품이 바뀌면 **현재 map_type 과 무관하게 무조건 새로 매칭해 EXISTING 인지 판별**한다.
  미등록 제품으로 바뀔 때 사용자가 직접 고른 NEW/CLONE 과 작성한 StepMap 값이 지워지는 것, 조합법만 바꿔도
  (제품 이름이 비워지므로) MAP 정보가 초기화되는 것도 감수한다.
- **동작(수정 후)**: 라인 또는 제품 이름이 바뀔 때마다
  ① StepMap 값 전체(`mapInfoDefaults()` — `map_type`·원본·C가문·지도편차·예외구역·X표시·Map Option·Final)를
  초기값으로 되돌리고 ② 매칭되면(`/form-options/map-names/?line=` 에 제품 코드 8자리가 있으면) EXISTING·원본 위치·원본 제품·
  리전별 지도편차 '변경 없음'을 채운다. 매칭이 없거나 제품이 비어 있으면 MAP 목적은 미선택으로 남는다.
  잠금 판정(`existingAutoLocked`, 2026-10-04)은 값 기반 그대로라 재매칭된 값에도 자동으로 적용된다.
  - 요청 목적**만** 바뀐 경우는 종전처럼 `map_type` 이 비어 있을 때만 판별한다(사용자의 MAP 선택을 지우지 않는다).
    `MAP 삭제`·`ADI CD 변경` 목적에서는 판별하지 않는 규칙도 그대로다.
  - **저장 문서 로드 중(`isLoadingEditRef`, 반려 재상신·지정 PL 수정)에는 판별하지 않는다** — 불러온 라인/제품 값이
    "바뀐 것"으로 잡혀 저장된 `map_type` 이 덮어써지는 것을 막는 가드다.
  - 라인·조합법을 바꾸면 제품 이름이 먼저 빈 값이 된다(`index.tsx` 라인/조합법 effect) — 이 빈 값도 Step1 변경으로
    판별되므로, 최종 결과는 마지막 라인/제품 조합 기준이다.
  - 바뀐 Step1 키(라인+제품)는 `lastAutoMatchKeyRef` 로 기억해 "라인/제품이 바뀜"과 "요청 목적만 바뀜"을 구분한다.
- **이전 이력과의 관계**: 2026-08-18 항목의 "자동 선택은 잠그지 않으며"·"사용자가 이미 골랐으면 덮어쓰지 않는다"는
  각각 2026-10-04(잠금 추가)와 이번 수정으로 **더 이상 사실이 아니다**(그 항목은 당시 기록으로 남겨 둔다).
- **백엔드·i18n 변경 없음.** 영향 파일: `frontend/src/pages/RequestPage/index.tsx`(자동 매칭 effect + `lastAutoMatchKeyRef`),
  신규 `frontend/src/pages/RequestPage/existingAutoMatch.test.tsx`.
- **검증(2026-10-05 실행)**: 신규 테스트 8건 — 수정 전 코드에서는 3건(A→B 재매칭 / A→C 초기화 / C·NEW→A 재매칭)이
  실패하고 수정 후 8건 모두 통과. 편집 모드 보존 테스트는 로드 가드를 빼면 실패함을 확인. 전체 프론트 17 suites / **353건 통과**.
  `npx tsc --noEmit` 에러 0(작업 전 0). `index.tsx` eslint 경고 3건은 수정 전과 동일.
- **수동 검증 시나리오**:
  1. [`/request` 새 문서 → Step1 에서 MAP 이 등록된 라인+제품(A/AAA) 선택 → '다음'] → [기대 결과: MAP 목적 EXISTING 자동 선택,
     MAP 목적 버튼 3개·원본 위치·원본 제품 이름이 회색 잠금, 원본 = Step1 라인/제품 코드.]
  2. [위 상태에서 '이전' → 다른 등록 제품(B/BBB)으로 변경 → '다음'] → [기대 결과: EXISTING 유지, 원본이 B/BBB 로 바뀌고 잠겨 있다.
     원본이 옛 A/AAA 로 남아 있으면 실패.]
  3. [다시 '이전' → MAP 미등록 제품(C/CCC)으로 변경 → '다음'] → [기대 결과: MAP 목적이 아무것도 선택되지 않고
     원본 칸이 없으며 버튼이 모두 클릭 가능. EXISTING 이 남아 있으면 실패.]
  4. [C/CCC 상태에서 NEW 선택 → C가문을 Yes 로 변경 → '이전' → 등록 제품(A/AAA)으로 변경 → '다음'] → [기대 결과: EXISTING 으로
     자동 선택·잠금, C가문은 No 로 초기화. NEW 가 유지되면 실패.]
  5. [NEW 선택 후 '이전' → 요청 목적 버튼만 다른 값으로 변경(라인/제품은 그대로) → '다음'] → [기대 결과: NEW 가 그대로 유지.]
  6. [결재 현황 → 반려된 의뢰서(MAP 목적 NEW, 라인/제품은 매칭되는 값) → 재상신 화면 → 2단계] → [기대 결과: 저장된 NEW 가
     그대로이고 EXISTING 으로 바뀌지 않는다. 그 화면에서 Step1 제품을 바꾸면 그때부터 재매칭된다.]
- **주의**: 마지막 재매칭 후에도 사용자가 Step1 을 건드리면 StepMap 입력값이 다시 초기화된다(의도된 동작).
  MAP 정보 작성을 끝낸 뒤 Step1 의 조합법/제품을 수정하면 StepMap 을 처음부터 다시 입력해야 한다.
- **후속 — MAP 목적 변경 확인 모달의 초기화도 `mapInfoDefaults()` 로 통일 (사용자 결정, 같은 날)**:
  `handleMapTypeChangeConfirm` 은 StepMap 필드를 직접 나열해 초기화했는데 `mshot_change_cc`(CC 적용 여부)가 빠져 있었다.
  C가문 Yes + CC 선택 후 MAP 목적을 바꾸면 `only_prodc` 는 No 로 돌아가는데 CC 값은 남았다(재현 확인).
  핸들러가 `mapInfoDefaults()` 를 쓰도록 바꿨다 — 위 자동 매칭 초기화와 같은 범위다.
  `map_type`·리전별 지도편차 기본값(`regionMapChangeDefault(newType)`)은 종전대로 새 목적 기준이다.
  `mapInfoDefaults()` 에만 있던 필드는 `mshot_change_cc` 와 `map_change_reason`(MAP 삭제 이유) 두 개이고,
  후자는 이 모달이 열리지 않는 MAP 삭제 모드 전용이라 실제 동작 변화는 CC 하나뿐이다.
  - 검증: `cloneMapRegionDefault.test.tsx` 에 테스트 1건 추가 — 수정 전 실패(CC 잔존), 수정 후 통과.
  - 수동 시나리오: [`/request` → 2단계 MAP 정보 → NEW 선택 → Only C가문 제품 Yes → CC 적용 여부 '적용' 선택 → MAP 목적을
    CLONE 으로 변경 → 확인 모달 '확인' → 다시 Only C가문 제품을 Yes 로 변경] → [기대 결과: CC 적용 여부가 '선택' 으로
    비어 있다('적용' 이 남아 있으면 실패).]

### 기능 변경 (2026-10-05 — 요청 목적 'P 변경' + 기타 목적 'B 변경' 추가)

- **요청**: 의뢰서 Step1 요청 목적에 `P 변경`, 기타 목적에 `B 변경` 선택지를 추가. 의미·세부 동작은 아직
  정해지지 않아 **선택값만 추가**하는 방식(특수 로직 없음 — 2026-06의 `기타`·`Short loop` 추가와 동일)으로 진행.
- **변경**: `RequestPage/constants.ts`
  - `OPTION_REQUEST_PURPOSE`: `'ADI CD 변경'` 과 `'기타'` 사이에 `'P 변경'` 추가.
  - `OPTION_OTHER_PURPOSE`: `'FirstA 변경'` 과 `'연구소 제품'` 사이에 `'B 변경'` 추가.
  - 표시 문자열이 곧 DB 저장값(`additional_notes.detail.request_purpose` / `other_purpose[]`)이다. 띄어쓰기 포함 그대로 저장된다.
- **변경 없음(의도)**: 결재 경로(`RequestDocument` 판정 메서드), 입력 잠금(`disableOptional`), 필수 검증, i18n(옵션 라벨은 i18n 키가 아니라 값 그대로 표시), 마이그레이션.
- **파급**: 결재 현황의 요청 목적 필터는 `OPTION_REQUEST_PURPOSE` 를 그대로 쓰므로 `P 변경` 이 자동으로 필터 항목에 나온다.
  홈 설계룰 통계(`design_rule_stats.REQUEST_PURPOSES`)는 `MAP 삭제`·`ADI CD 변경` 과 마찬가지로 목록에 없어 `P 변경` 문서는 `기타` 로 집계된다.

### 기능 수정 (2026-10-04 — MAP 정보: INTER YES 시 EDS Backside 잠금 / 자동 매칭 EXISTING 잠금 / 지도 편차 '-' 부호 강조)

- **요청 1 — INTER YES 이면 `map_opt_eds_backside` 선택 불가**:
  `StepMap.tsx` Map Option 버튼 중 `eds_backside` 는 `detail.inter === 'YES'` 일 때 disabled.
  INTER 를 YES 로 바꾸는 순간 `eds_backside` 를 `INITIAL_DETAIL.eds_backside`('미적용')로 **자동 초기화**한다
  (잠긴 '적용' 값이 그대로 저장되지 않도록 — 사용자 결정). NO 로 되돌리면 다시 선택 가능.
- **요청 2 — EXISTING 이면 `map_type`·`source_line`·`source_partid` 수정 불가 (사용자 결정: a안)**:
  잠금 대상은 **자동 MAP 매칭으로 정해진 EXISTING** 뿐이다. 판정은 상태 플래그가 아니라 값으로 한다
  (`existingAutoLocked`):
  `map_type === 'EXISTING'` && `source_line === line` && `source_partid === sourceCodeFromPartid(partid_selection)`
  — 즉 자동 매칭 effect(`index.tsx`)가 채우는 값과 같을 때. 이 방식이라
  ① 임시저장·반려 재상신으로 다시 연 문서도 같은 판정을 받고,
  ② Step1 의 라인/제품 이름이 바뀌면 잠금이 자동으로 풀린다(갇히지 않음).
  사용자가 EXISTING 버튼을 **직접** 눌러 원본을 비워 둔 경우는 기존처럼 입력 가능하다.
  잠기면 MAP 목적 버튼 4개 + 원본 위치 select + 원본 제품 이름 자동완성이 disabled 된다.
  - **후속 — MAP 정보 '🔄 초기화' 버튼 삭제 (사용자 결정)**: 잠금 상태에서도 초기화로 `map_type` 을 비워
    잠금을 우회할 수 있었다. 버튼이 굳이 필요 없다는 결정에 따라 버튼과 전용 핸들러(`index.tsx` 의
    `handleReset`, `StepMap` 의 `handleReset` prop)를 함께 제거했다. `common.reset` i18n 키는 결재 현황에서
    계속 쓰므로 남긴다. MAP 값은 MAP 목적 변경 시 확인 모달(`handleMapTypeChangeConfirm`)로 초기화된다.
    이어서 버튼을 오른쪽 끝으로 밀던 섹션 제목 레이아웃(`justifyContent: 'space-between'` + 안쪽 `<span>`)도
    Step1 과 같은 `display:flex; alignItems:center; gap:6` 형태로 단순화했다(화면 모양 동일).
- **요청 3 — 지도 편차 값의 '-' 부호도 빨간색**: `PagedDetailView.tsx` 의 `NUMERIC_VALUE_PATTERN` 을
  `/\d+(?:\.\d+)?(?:um|mm)/g` → `/-?\d+(?:\.\d+)?(?:um|mm)/g` 로 변경. 같은 패턴을 쓰는 **예외 구역** 칩에도
  동일 적용(사용자 결정). 강조 조건(`highlightNumbers`)은 그대로.
- **백엔드·저장 형식 변경 없음.** i18n 키 추가 없음.
- **검증**: `npx tsc --noEmit` 오류 4건(전부 기존, 이번 변경 무관) / 프론트 테스트 339건 통과.
  로컬 개발 서버 + Playwright 로 수정 전/후 화면을 실제로 조작해 확인 —
  자동 매칭 EXISTING: 버튼 4개·원본 2칸 disabled / 직접 선택 EXISTING: 모두 enabled /
  INTER YES 전환 시 EDS Backside 적용→미적용 + disabled / 상세보기 `-1.5um`·`-3um`·`-0.5mm` 가 부호 포함 빨간색.
- **수동 검증 시나리오**:
  1. [`/request` → 라인·조합법 선택 → 이미 MAP 이 등록된 제품 이름 선택 → '다음'] → [MAP 정보 단계]
     → [기대 결과: MAP 목적이 EXISTING 으로 자동 선택되고, MAP 목적 버튼 4개·원본 위치·원본 제품 이름이 모두 회색 잠금.
     클릭·입력해도 바뀌지 않아야 한다. 바뀌거나 '초기화 확인' 모달이 뜨면 실패.]
  2. [같은 화면에서 '이전' → Step1 제품 이름을 MAP 미등록 제품으로 변경 → '다음'] → [기대 결과: 잠금이 풀려 MAP 목적을 바꿀 수 있다.]
  3. [MAP 미등록 제품으로 MAP 정보 진입 → EXISTING 직접 클릭] → [기대 결과: 원본 위치·원본 제품 이름을 정상 입력 가능.]
  4. [NEW 선택 → Map Option 에서 EDS Backside 켬 → INTER(Map Option 위 드롭다운)를 YES] → [기대 결과: EDS Backside 가
     꺼지고(비활성 스타일) 클릭이 안 된다. INTER 를 NO 로 되돌리면 다시 클릭 가능.]
  5. [결재 현황 → X/Y 에 음수(예: -1.5)를 입력해 상신한 문서 클릭 → 'R' 탭] → [기대 결과: 지도 편차 칩의 `-1.5um` 이
     '-' 포함 전체 빨간 굵은 글씨. 예외 구역 음수 값도 동일. '-' 만 검정이면 실패.]
  6. [`/request` → MAP 정보 단계 진입] → [기대 결과: 섹션 제목 '🗺️ MAP 정보' 오른쪽에 '🔄 초기화' 버튼이 없어야 한다.]

### 기능 개선 (2026-10-04 — ADI CD '동일 변경 적용 대상' 표시를 '조리법 | 제품 이름' 표로)

- **요청**: '동일 변경 적용 대상'이 조리법 태그 + 제품 칩으로만 나열돼 구분선이 없어 보기 불편하다 → 표처럼 구분자를 둔다.
  사용자 결정: **제안 1(대상 표시)만** 적용, 요청서 제목 칸 나눔(제안 2)은 하지 않음, 의뢰서 작성 화면 입력 표는 그대로.
- **표시**: `AdiCdTargetsCell.tsx` — 머리 줄(조합법 + 2건 이상일 때 건수 배지)은 그대로, 그 아래를 `조리법 | 제품 이름`
  2칸 표로 바꿨다. 제품 1개 = 1행, 같은 조리법은 세로로 합친 한 칸, 조리법 묶음 사이는 진한 구분선. 1건이어도 같은 표(1행).
  목록에서는 `<button>` 안이라 `<table>` 대신 span + CSS grid(`.adi-targets-table`). 머리 행 문구는 기존 키
  `request.process_id`/`request.partid_selection` 재사용(새 i18n 키 없음). 제품 이름은 말줄임하지 않는다.
- **적용 위치(변경 없음)**: 결재 현황·홈 '최근 의뢰 현황' 제품 칸(ADI CD 문서만), 상세 모달 '동일 변경 적용 대상' 카드.
  데이터·검색·제목 문자열·엑셀 다운로드는 바뀌지 않았다. 상세는 `docs/APPROVAL.md` (2026-10) 항목.
- **수동 검증**:
  1. [결재 현황 → ADI CD 변경 문서(추가 대상 3건 이상) 행] → [제품 칸에 `TLC [동일 변경 N건]` 아래 '조리법 | 제품 이름'
     머리 행이 있는 표가 보이고, 같은 조리법 제품들이 왼쪽 조리법 칸 하나로 묶여 있다. 실패 신호: 칩이 가로로 나열됨]
  2. [추가 대상 없는(1건) ADI CD 문서 행] → [배지 없이 조합법 + 1행 표]
  3. [행의 제품 칸 클릭 → 상세 모달 '동일 변경 적용 대상' 카드] → [목록과 같은 표]
  4. [언어를 English 로 전환] → [머리 행이 `Cooking Method | Product Name`, 제품 이름이 `…` 없이 전부 보인다]

### 기능 개선 (2026-10-01 — ADI CD '동일 변경 적용 대상' 목록·모달 전체 표시 + 결재 현황 검색)

- **요청**: ADI CD 의뢰서의 '동일 변경 적용 대상'이 여럿이면 결재 현황 제품 칸에 첫 대상과 `+N`만 보여 어떤 대상이
  더 있는지 알 수 없고, 2번째 이후 대상의 제품 이름·조리법으로는 검색도 되지 않았다. 모든 대상을 한눈에 보이게 하고
  검색도 되게 한다. 사용자 결정: ① 조리법은 같고 제품 이름이 다른 경우가 흔하므로 **조리법 기준으로 묶기**
  ② **ADI CD 문서만** 적용(일반 의뢰서는 1줄 유지) ③ 머리 태그 `조합법 [동일 변경 N건]` + **항상 2줄 이상**
  ④ **1건이면 배지만 숨김** ⑤ 문서 제목 문자열(`(+N)`)·엑셀 다운로드는 변경하지 않음 ⑥ 홈·상세 모달 카드 포함.
- **표시**: 공용 컴포넌트 `components/AdiCdTargetsCell.tsx`(신규) — 머리 줄(조합법 + 2건 이상일 때만 건수 배지) 아래에
  조리법 태그 + 제품 이름 칩 묶음이 줄마다 온다. `ApprovalPage.tsx`·`HomePage.tsx`의 제품 칸(ADI CD 문서만)과
  `PagedDetailView.tsx`의 '동일 변경 적용 대상' 카드가 같은 컴포넌트를 쓴다. 기존 `AdiCdTargetsTable`(제품/조리법
  2열 표, 본문 폭 1/3)과 `+N` 배지(`.adi-extra-badge`)·`.adi-cd-targets-detail-table` 스타일은 제거했다.
  이 변경으로 2026-08-21 항목의 "상세보기 `AdiCdTargetsTable`" 설명은 **더 이상 유효하지 않다**.
- **데이터**: 백엔드 `RequestDocument.adi_cd_targets_from_detail(detail)`(신규 staticmethod, 마이그레이션 없음)이
  첫 대상 + 추가 대상을 `[{partid_selection, process_id}]`로 만든다(제품 이름·조리법이 모두 빈 행 제외, ADI CD 변경이
  아니면 `[]`). 목록 `detail_summary.adi_cd_targets`로 내려가고, 프론트 `approvalTable.buildAdiCdTargets` /
  `getDocDetailFields().adiTargets`가 같은 규약으로 읽는다(상세·스냅샷은 `additional_notes`에서 계산). 묶는 함수는
  `groupAdiTargetsByProcessId`. 프론트 `adiExtraCount`는 화면이 더 쓰지 않아 제거했고, 백엔드 `adi_cd_extra_count`는
  하위 호환으로 남겼다.
- **검색**(`backend/api/search_filters.py` 신규): `RequestDocumentViewSet`의 검색 백엔드를 `AdiCdTargetSearchFilter`로
  교체했다(DRF `SearchFilter` + ADI CD 대상 일치 OR). 상세 동작·실측은 `docs/APPROVAL.md` §3.1 (2026-10) 항목.
  결재 현황과 이력 조회가 같은 API를 쓰므로 **이력 조회 검색도 함께 개선된다**.
- **영향 파일**: 백엔드 `api/models.py`, `api/serializers.py`, `api/search_filters.py`(신규), `api/views.py`, `api/tests.py`.
  프론트 `types/index.ts`, `utils/approvalTable.ts`(+`.test.ts`), `components/AdiCdTargetsCell.tsx`(+`.test.tsx`, 신규),
  `components/PagedDetailView.tsx`, `pages/ApprovalPage.tsx`, `pages/HomePage.tsx`, `styles/global.css`,
  `locales/{ko,en}.json`(`approval.adi_targets_count`). 문서 `docs/APPROVAL.md`, `docs/REQUEST.md`.
- **검증(2026-10-01 실행)**: 백엔드 `manage.py test api`(sqlite, CLAUDE.md C-1-1 절차) — 593건 전부 통과(신규
  `AdiCdTargetSearchTest` 14건; 새 필터 연결을 빼면 6건이 실패함을 확인). 프론트 `CI=true npm test` — 16 suites / 332건
  전부 통과. `npx tsc --noEmit` — 4건(작업 전과 동일한 기존 4건: `Set` 순회 3건 + `GuidePage` 1건, 신규 0).
  개발용 sqlite + 실제 개발 서버(`AUTH_MODE=dev`)로 결재 현황·홈·이력 조회·상세 모달을 띄워 스크린샷으로 확인했고,
  UI 검색창 입력으로 2번째 이후 대상(`EF56GH78-03C`, 대소문자 무시 `prc_b102`, 두 단어 `UV12WX34 PRC_C201`)이 각각
  해당 문서 1건만 찾아지는 것을 확인했다. 결재 흐름(상신·합의·반려)은 건드리지 않아 케이스 러너(C-1-4)는 실행하지 않았다.
- **수동 검증 시나리오**(개발환경 `http://localhost:10011`, `AUTH_MODE=dev`):
  1. [의뢰서 작성 → 요청 목적 `ADI CD 변경` 선택, 라인·조합법·제품 이름·조리법 입력 → "동일 변경 적용 대상"에 같은
     조리법으로 제품 이름만 다른 대상 3개 추가 → 상신] → [결재 현황] → [기대 결과: 그 문서의 제품 칸이
     `TLC [동일 변경 4건]` 머리 줄 + `PRC_…` 조리법 태그 한 줄 + 제품 이름 칩 4개로 보인다. 실패 신호: 첫 대상 1줄과
     `+3` 배지만 보인다.]
  2. [추가 대상 없이(1건) ADI CD 문서를 상신] → [기대 결과: 머리 줄에 조합법(`TLC`)만 있고 "동일 변경 1건" 배지는
     없다. 아래 줄에 조리법 태그 + 제품 칩 1개.]
  3. [같은 제품 이름을 서로 다른 조리법으로 추가해 상신] → [기대 결과: 조리법 묶음이 줄로 나뉘고 그 제품이 각 묶음에
     한 번씩 나온다. 대상 수(배지 숫자)와 칩 총 개수가 같다.]
  4. [결재 현황 검색창에 **2번째 이후 대상의 제품 이름 일부**(소문자로도) 입력] → [기대 결과: 그 문서가 목록에 남는다
     (전에는 0건). 조리법 일부로도 같다. 두 단어(제품+조리법)를 공백으로 넣어도 찾아진다. 없는 단어를 넣으면 0건.]
  5. [행(제품 칸) 클릭 → 상세 모달 "동일 변경 적용 대상" 카드] → [기대 결과: 목록과 같은 모양(조합법 머리 +
     조리법 묶음). 모달 제목은 이전처럼 `…_조리법(+3)_요청서_…`. 12건처럼 많아도 "상세 정보" 카드가 버튼에 덜 가려진다.]
  6. [홈 → "나의 의뢰 현황"] → [기대 결과: 같은 셀. / 이력 조회(MASTER로 이력 바로 등록한 ADI CD 문서 또는 결재 완료
     문서)에서 2번째 이후 대상 제품 이름으로 검색] → [기대 결과: 그 문서가 찾아지고 모달 카드가 같은 모양.]
  7. [일반 의뢰서(임시저장 탭 등)의 제품 칸] → [기대 결과: 종전처럼 `TLC · 제품 · 조리법` 1줄로 변화 없음.]
- **잠재 주의사항**:
  - **검색 성능**: 검색 요청마다 ADI CD 문서의 `additional_notes`를 읽어 비교한다. sqlite 실측 +15~110ms(ADI 문서 300~3,000건).
    MySQL에서는 측정하지 못했다. 입력 때마다 요청이 나가는 기존 구조라 느리면 후속으로 검색용 컬럼(마이그레이션 필요)이나
    입력 지연(debounce)을 검토한다.
  - **이력 조회 목록의 제목 칸**은 문서 제목 문자열을 그대로 보여주므로 여전히 첫 대상과 `(+N)`만 보인다(전체는 모달).
  - **엑셀 목록 다운로드**는 여전히 첫 대상만 내보낸다. **검색창 placeholder**("제목, 제품명, 의뢰자로 검색")는 그대로다.
  - **좁은 화면(1280px)**에서는 제품 칸이 좁아져 칩이 한 줄에 1~2개씩 줄바꿈되고 행이 길어진다(변경 전에도 임시저장 행의
    넓은 버튼 칸 때문에 라인·목적 칸이 줄바꿈되는 현상이 이미 있었다).
  - 프론트가 백엔드보다 먼저 배포되면 `adi_cd_targets`가 없어 ADI CD 문서가 종전 1줄 표시(조합법·제품·조리법)로 보인다
    (`getDocDetailFields`가 빈 배열로 받아 셀을 그리지 않음 — 오류는 없지만 `+N` 배지도 함께 사라지므로 두 쪽은 같이 배포한다).

### UI 수정 (2026-09-23 후속 — PRODUCT 담당자 입력칸 폭 축소)

- **요청**: 2026-09-22 추가된 Step1 "PRODUCT 담당자" 입력칸이 `flex: 1`(남은 공간 전부 차지)이라
  너무 길다는 product 담당자 피드백. "실제 생산 진행 날짜" 입력칸(고정 200px)의 2/3 정도(400px)면
  충분하다는 요청.
- **구현**: `RequestPage/components/Step1.tsx`의 `product_manager` 입력칸을 감싼 `div`의
  `style={{ flex: 1 }}`을 `style={{ flex: 'none', width: '400px' }}`로 변경했다(고정 400px —
  이전 `600px` 중간안을 거쳐 최종 2/3인 400px로 확정). 200px 고정폭인 `production_date`처럼
  `flex: 'none'`이라도 명시적 `width`가 없으면 flex 아이템이 콘텐츠 크기로 줄어드는 것을 실측으로
  확인했다(단순 `maxWidth`만으로는 실제 렌더 폭이 의도한 값에 못 미침).
- **범위**: 작성 화면(Step1) 입력칸 폭만 대상. 값 저장 방식·검증 로직 변경 없음.
- **영향 파일**: `frontend/src/pages/RequestPage/components/Step1.tsx`.
- **검증**: `npx tsc --noEmit` — 신규 에러 0(기존 2건과 동일). `CI=true npx react-scripts test
  --watchAll=false` — 15 suites / 314건 전부 통과. 원격 세션에서 실제 프로덕션 빌드를 띄워
  (`AUTH_MODE=dev`, sqlite) `/request?embed=tour&step=1` 화면을 스크린샷으로 확인 후 사용자 승인을
  받았다.

### 기능 추가 (2026-09-22 — 의뢰 상세: 실제 생산 진행 날짜 옆에 "PRODUCT 담당자" 자유 입력칸 추가)

- **요청**: Step1(의뢰 상세)의 "실제 생산 진행 날짜"(`production_date`) 입력칸 오른쪽에, 자유롭게
  텍스트를 입력하는 "PRODUCT 담당자" 항목을 추가해 달라는 요청.
- **구현**: `customer_name`/`customer_requirement`와 동일한 방식(자유 입력 텍스트, `DetailFormState`
  → `additional_notes` JSON에 저장, DB 컬럼·마이그레이션 불필요)으로 `product_manager` 필드를 추가했다.
  - `types/index.ts`: `DetailFormState.product_manager: string` 추가.
  - `RequestPage/constants.ts`: `INITIAL_DETAIL.product_manager: ''` 추가.
  - `RequestPage/components/Step1.tsx`: 기존 "5. 실제 생산 진행 날짜" 한 줄짜리 `full-width` 블록을
    `flex-row`로 바꿔, 왼쪽엔 기존 날짜 입력칸(`maxWidth: 200px` 유지), 오른쪽엔 `PRODUCT 담당자`
    텍스트 입력칸(`name="product_manager"`, `handleDetailChange`, `disabled={!canSelectPurpose}`)을
    배치했다.
- **필수 여부**: 선택 입력이다 — 상신 검증·결재 흐름에는 영향 없음.
- **범위 제한**: 이번 작업은 작성 화면(Step1) 입력칸만 대상이다. 결재 화면 상세보기
  (`PagedDetailView.tsx`)·엑셀/PDF 내보내기(`utils/detailExport.ts`)·메일 본문(`mailer.py`)에는
  아직 노출하지 않는다(참고로 `production_date`도 현재 그 화면들에는 나오지 않는다). 필요 시 별도
  요청으로 추가한다.
  - **(후속, 2026-09-22 같은 날)** 결재 현황·이력 화면 상세보기(`PagedDetailView.tsx`)와 엑셀
    "의뢰 상세 (텍스트)" 시트에도 추가했다 — `docs/APPROVAL.md` §7 "PRODUCT 담당자 Chip 추가"
    항목 참조. 메일 본문은 검토 후 대상에서 제외했다(위 사유와 동일).
- **영향 파일**: `frontend/src/types/index.ts`, `frontend/src/pages/RequestPage/constants.ts`,
  `frontend/src/pages/RequestPage/components/Step1.tsx`, `frontend/src/locales/ko.json`,
  `frontend/src/locales/en.json`.
- **검증**: `npx tsc --noEmit` — 신규 에러 0(기존 2건은 `tsconfig.json`의 `target=ES5`/
  `moduleResolution=node10` deprecated 경고로 이번 변경과 무관, `git stash`로 베이스라인과 동일함을
  재확인). `CI=true npx react-scripts test --watchAll=false` — **14 suites / 309건 전부 통과**.
  백엔드는 변경하지 않았지만 §1.1 절차로 `manage.py test api` 실행 — **575건 전부 통과**.
  원격 세션에서 백엔드(`AUTH_MODE=dev`, sqlite)와 프론트 개발 서버(`REACT_APP_AUTH_MODE=dev`)를 직접
  띄워 `pl_user` 계정으로 `/request` 진입 후 화면을 스크린샷으로 확인 — "ACTUAL PRODUCTION DATE"
  오른쪽에 "PRODUCT MANAGER" 입력칸이 정상 렌더링됨을 확인했다(라인/조합법/제품 마스터 데이터가
  없는 환경이라 요청 목적 버튼까지는 활성화해 보지 못함 — 아래 수동 검증 시나리오로 마무리 확인
  필요).
- **수동 검증 시나리오**:
  1. [`/request` 새 문서 진입 → 라인·조합법·제품 이름·조리법 선택 → 요청 목적 "신규" 클릭] →
     [기대 결과: "실제 생산 진행 날짜" 입력칸 오른쪽에 "PRODUCT 담당자" 텍스트 입력칸이 나타나고,
     자유 텍스트(예: "홍길동")를 입력할 수 있어야 한다.]
  2. [1번 이어서 값을 입력한 뒤 "임시저장" → 목록에서 같은 문서를 다시 열어 편집 진입] →
     [기대 결과: 입력했던 "PRODUCT 담당자" 값이 그대로 남아 있어야 한다.]
  3. [1번 이어서 값을 비운 채로 "다음"/"상신" 진행] → [기대 결과: 선택 항목이므로 값이 없어도
     오류 없이 다음 단계로 진행되어야 한다(필수 표시 `*` 없음).]

### 기능 추가 (2026-09-22 — J/O-ayer col_new_or_copy: "미진행" 선택지 추가)

- **요청**: `col_new_or_copy` 드롭다운(`NEW_OR_COPY_OPTIONS`)에 "미진행" 항목을 추가해 달라는 요청.
  기존 "기등록"/"layer삭제"와 동일한 '특수값'(`isNocSpecial`)으로 취급하기로 확인:
  J↔O 동기화 대상에서 제외, 선택 시 `st` 자동 `'X'`, bb 원본 데이터 목록/요청 목적 역산에서도
  제외(→ 요청 목적은 `'기타'`로 귀결).
- **전수 조사**: `new_or_copy` 참조 지점을 전부 점검한 결과, 대부분의 판정 로직(J↔O 동기화 판정·전파,
  붙여넣기 후 자동 `st='X'`, 일괄적용 대상 제외, bb 매핑 대상 제외, Validation System/Backbone 조합
  영역 필수 판정)은 이미 `isNocSpecial()`을 공용으로 호출하고 있어 `constants.ts` 수정만으로 자동
  전파된다. 단, `isNocSpecial()`을 거치지 않고 `'기등록'`/`NOC_LAYER_DELETE` 리터럴을 직접 비교하던
  지점 2곳(`index.tsx`의 `isLayerCellLocked`, `Step2.tsx`/`Step3.tsx`의 `st` `AutocompleteInput`
  `disabled` prop)은 별도로 고쳤다 — 특히 후자를 고치지 않으면 "미진행" 선택 후 `st`가 자동으로
  `'X'`가 되더라도 `st` 드롭다운을 직접 클릭해 도로 `'O'`로 되돌릴 수 있어, 기등록/layer삭제와 다르게
  동작하는 불일치가 생긴다.
- **구현**:
  - `constants.ts`: `NOC_NOT_PROCEEDING = '미진행'` 추가, `isNocSpecial()`에 포함.
  - `Step2.tsx`(J-ayer)·`Step3.tsx`(O-ayer): `NEW_OR_COPY_OPTIONS`에 `'미진행'` 추가. `st`
    `AutocompleteInput`의 `disabled={isRegistered || isLayerDeleted}`(리터럴 체크)를
    `disabled={isNocSpecial(row.new_or_copy)}`로 교체 — 오늘 기준 동작은 동일하고 "미진행"도 자동으로
    포함된다. 더는 쓰이지 않게 된 `isLayerDeleted` 지역 변수·`NOC_LAYER_DELETE` import 제거.
  - `index.tsx`(`isLayerCellLocked`): `col==='st'` 잠금 조건의 리터럴 체크를 `isNocSpecial()` 호출로
    교체(행 동작 동일, 확장성 확보). 더는 쓰이지 않게 된 `NOC_LAYER_DELETE` import 제거.
    관련 주석(J↔O 교차 동기화·붙여넣기·일괄적용 설명)에 "미진행"을 함께 표기하도록 갱신.
  - `helpers.ts`(`computeExpectedRequestPurpose`): `'기타'` 판정 조건에 `NOC_NOT_PROCEEDING` 포함.
    관련 JSDoc·주석 갱신.
  - `backend/api/views.py`(`_validate_bb_mapping`): 프론트 `isNocSpecial`과 동일하게 유지해야 하는
    `NOC_SPECIAL` 튜플(R-19)에 `'미진행'` 추가.
- **범위 제한(요청 확인 완료)**: 3-way Merge(`computeLayerMerge`/`isMergePresent`, `baTarget`)는
  손대지 않았다 — 거기서 `layer삭제`만 "layer가 실제로 지워짐(부재)"이라는 별개 의미로 쓰이는데,
  "미진행"은 layer 자체가 없어진 게 아니므로 그대로 "존재"로 취급되는 게 맞다고 판단했다.
  `ko.json`/`en.json`도 추가하지 않았다 — 신규/차용/기등록/layer삭제와 동일하게 이 값들은 원본 데이터
  문자열로 직접 저장·표시되고 i18n 키를 쓰지 않는 기존 컨벤션을 따른다.
- **부수 수정**: 작업 중 `types/index.ts`의 `JayerRow.new_or_copy` 주석이 실제 저장값(`신규`/`차용`/
  `기등록`/`layer삭제`)과 다르게 `// '신규' | '복사' | ''`로 남아 있던 걸 발견해, 사용자 확인 후 함께
  갱신했다.
- **영향 파일**: `frontend/src/pages/RequestPage/constants.ts`,
  `frontend/src/pages/RequestPage/index.tsx`, `frontend/src/pages/RequestPage/helpers.ts`,
  `frontend/src/pages/RequestPage/helpers.test.ts`,
  `frontend/src/pages/RequestPage/components/Step2.tsx`,
  `frontend/src/pages/RequestPage/components/Step3.tsx`, `frontend/src/types/index.ts`,
  `backend/api/views.py`.
- **검증**: `npx tsc --noEmit` — 신규 에러 0(기존 4건은 무관한 `Set` es5 순회 3건 + `GuidePage.tsx`
  i18n strict 키 1건, 베이스라인과 동일). `npx eslint`(변경 파일 대상) — 5건 전부 무관한 기존 경고
  (신규 0). `CI=true npx react-scripts test --watchAll=false` — **14 suites / 310건 전부 통과**
  (신규 1건: `computeExpectedRequestPurpose` 미진행 케이스). 백엔드: 원격 세션 sqlite 절차(§1.1.1)로
  `manage.py test api` — **575건 전부 통과**(`NOC_SPECIAL` 관련 회귀 없음). 결재 경로 판정 로직(경로
  분기)은 변경하지 않았고 `request_purpose`도 새 값 없이 기존 `'기타'`로 귀결돼, §결재 케이스 러너는
  실행 대상이 아니라고 판단했다(범위 밖 — 판단 근거는 위 요청 항목 참조). UI 수동 검증은 원격
  세션이라 브라우저로 직접 확인하지 못했다 — 아래 수동 검증 시나리오 참조.
- **수동 검증 시나리오** (자동 테스트로 못 돌린 UI 동작 확인용):
  1. **드롭다운에 "미진행"이 보이는가**: 의뢰서 작성 화면(`http://localhost:10011` → 새 의뢰서 작성)
     → STEP3(Jayer) 진입 → 아무 행의 `요청 기준`(col_new_or_copy) 셀 클릭.
     → 기대 결과: 드롭다운 목록에 `신규·차용·기등록·layer삭제` 뒤에 `미진행`이 추가로 보인다.
     실패 신호: 목록에 `미진행`이 없거나, 클릭해도 선택되지 않음.
  2. **선택 시 st 자동 'X' + 잠금**: 위 상태에서 "미진행"을 선택.
     → 기대 결과: 같은 행의 `st`(col_st_j) 셀이 즉시 `X`로 바뀌고, 행 배경이 회색으로 바뀌며, `st`
     드롭다운을 클릭해도 열리지 않는다(비활성/disabled). `기등록`을 선택했을 때와 동일하게 동작해야
     한다.
     실패 신호: `st`가 `X`로 안 바뀌거나, `st` 드롭다운이 여전히 클릭되어 다른 값으로 바뀜.
  3. **동기화 제외 확인**: `layerid`가 같은 J행·O행 쌍을 만든 뒤(둘 다 신규/O), J행의
     `요청 기준`을 "미진행"으로 바꿈.
     → 기대 결과: O행의 `st`/`요청 기준`은 바뀌지 않는다(전파 안 됨) — `기등록`/`layer삭제`를
     선택했을 때와 동일.
  4. **요청 목적 확인 모달**: J·O 모든 활성 행의 `요청 기준`을 "미진행"만 남도록 만든 뒤 STEP4→STEP5로
     이동 시도.
     → 기대 결과: 현재 `request_purpose`가 `'기타'`가 아니면 확인 모달이 뜨고, 계산된 값으로
     `'기타'`가 제시된다.
  5. **상신 시 bb 매핑 제외**: J행의 `요청 기준`을 "미진행"으로 바꾼 뒤 그 행을 bb에 매핑하지 않은
     채 상신 시도.
     → 기대 결과: "모든 원본 데이터에 Backbone을 매핑해야 상신할 수 있습니다" 오류에 해당 행이
     걸리지 않는다(제외됨) — `기등록`/`layer삭제` 행과 동일.

### 기능 변경 (2026-09-09 — J/O-ayer col_new_or_copy: st='X' 행도 필수화)

- **요청**: `col_st_j`/`col_st_o`가 `'X'`인 행에서 `col_new_or_copy`가 공란이어도 다음 단계 진행·상신이
  막히지 않던 동작을 사용자가 발견 → `st==='X'` 행도 `new_or_copy`를 반드시 채우도록 필수화해 달라는 요청.
- **기존 동작(원인)**: `helpers.ts`의 `findEmptyStNocViolations`가 `!isRowInactive(r.st)` 조건으로
  `st==='X'` 행을 공란 검증에서 제외했다. 또한 `index.tsx`의 `isLayerCellLocked`와 `Step2.tsx`/`Step3.tsx`의
  `new_or_copy` `AutocompleteInput` `disabled` prop이 **사용자가 직접 `st`를 `X`로 바꾼 행**의
  `new_or_copy` 셀을 잠가서, 설령 필수화하더라도 입력 자체가 불가능했다(2026-08-16 도입 규칙 —
  §추가 변경 이력(2026-08-16) 참조).
- **구현**:
  - `helpers.ts` `findEmptyStNocViolations`: `st==='X'` 예외를 제거 — 모든 행이 `st`·`new_or_copy`
    공란 금지 검증 대상이 된다.
  - `index.tsx` `isLayerCellLocked`: `new_or_copy` 컬럼은 `st` 값과 무관하게 항상 잠그지 않는다.
    (`기등록`/`layer삭제`로 자동 `X`가 된 행은 원래도 열려 있어 실질 변경 없음.)
  - `Step2.tsx`(J-ayer)·`Step3.tsx`(O-ayer): `new_or_copy` 셀의
    `disabled={rowInactive && !isRegistered && !isLayerDeleted}`를 제거 — `isLayerCellLocked`는
    셀 선택/붙여넣기용 잠금이고, 실제 클릭 입력 가능 여부는 이 `disabled` prop이 별도로 결정하고
    있어 함께 고치지 않으면 UI에서는 여전히 잠긴 것처럼 보였다.
- **범위 제한(요청 확인 완료)**: `차용` 관련 보조 검증(`findNocBorrowViolations`/
  `findNocBorrowItemIdViolations`)은 그대로 `st==='X'` 행을 제외한다 — `product_name`/`step`/`item_id`는
  이번 변경 대상이 아니다.
- **영향**: 이미 `st='X'` + `new_or_copy` 공란으로 저장된 기존 문서를 반려/재상신 편집으로 다시 열면,
  새 규칙에 걸려 해당 행의 `new_or_copy`를 채워야 다음 단계로 진행할 수 있다(기존 `py_apply`/`Final`
  필수 규칙 도입 때와 동일한 성격의 소급 동작).
- **영향 파일**: `frontend/src/pages/RequestPage/helpers.ts`, `frontend/src/pages/RequestPage/index.tsx`,
  `frontend/src/pages/RequestPage/components/Step2.tsx`,
  `frontend/src/pages/RequestPage/components/Step3.tsx`,
  `frontend/src/pages/RequestPage/helpers.test.ts`,
  `frontend/src/pages/RequestPage/pauseResumeDisabledRows.test.tsx`.
- **검증**: `npx tsc --noEmit` — 신규 에러 0(기존 4건은 무관한 `Set` es5 순회 3건 + `GuidePage.tsx`
  i18n strict 키 1건, 베이스라인과 동일함을 `git stash` 로 재확인). `CI=true npx react-scripts test
  --watchAll=false --testPathPattern=RequestPage` — **8 suites / 225건 전부 통과**(신규 2건 포함).
  백엔드는 변경하지 않아 백엔드 테스트는 실행하지 않았다.

### 기능 추가 (2026-09-01 — J-ayer 제품 이름 예시 placeholder + item_id(ID) 다중 선택)

- **요청**: 두 가지.
  1. `col_product_name`(제품 이름) 칸에 작성 형식을 알 수 있는 예시를 회색으로 보여줘서, 모든 행이
     아니라 **첫 번째 행에서만** 보이도록 한다.
  2. `col_item_id`(ID) 후보가 여러 개일 때, 그중 원하는 값을 여러 개 골라 한 번에 넣을 수 있게 한다.
- **구현 1) 제품 이름 예시**: `Step2.tsx`의 `product_name` `<input>`에 `idx===0`(정렬 후 첫 번째
  렌더 행)일 때만 네이티브 `placeholder`(`request.product_name_example_placeholder`, 값
  `"ohwooyoung"`)를 적용. 네이티브 placeholder라 셀 값이 비어있을 때만 옅게 보이고 타이핑을
  시작하면 자동으로 사라지며, 실제 저장/검증 값에는 전혀 영향이 없다.
- **구현 2) item_id 다중 선택**: `AutocompleteInput.tsx`에 `multiSelect` / `multiSelectIdentity`
  / `formatMultiValue` prop 3개를 신설(다른 호출부는 옵션을 안 주면 기존과 동일하게 동작).
  - `multiSelect`가 켜지면 값을 콤마로 구분된 여러 항목으로 다루고, 드롭다운 옵션을 클릭하면
    체크박스가 토글(있으면 제거, 없으면 추가)되며 선택할 때마다 드롭다운이 닫히지 않는다.
    직접 타이핑(자유 입력)은 그대로 가능하고, 후보 필터링은 마지막 콤마 뒤 입력 중인 부분만
    기준으로 좁힌다.
  - `multiSelectIdentity(label)`로 "같은 항목" 판정 기준(기본은 문자열 그대로 비교)을,
    `formatMultiValue(labels)`로 선택된 라벨들을 최종 문자열로 합치는 방식(기본은 `, `로
    이어붙임)을 호출부가 바꿀 수 있다.
  - 신규 버그 주의: 체크 토글 시 드롭다운 목록 전체를 지웠다가 다시 그리면, 클릭 이벤트가
    문서(document)까지 버블링되기 전에 방금 클릭한 노드가 DOM에서 사라져 "바깥 클릭"으로
    오인되어 드롭다운이 즉시 닫혀버린다(HTML 목업 검증 중 실제로 재현). 그래서 React 구현에서는
    클릭한 옵션의 체크 상태만 값 변경(리렌더)으로 반영하고 목록 자체를 지우지 않으며,
    `multiSelect` 클릭 핸들러에서 `e.stopPropagation()`으로 바깥 클릭 감지 리스너 자체가 이
    클릭을 보지 못하게 막는다(`dropdownDirection="up"`일 때 목록이 `createPortal`로
    `document.body`에 그려져 컨테이너 ref 밖에 있는 점도 고려).
  - `helpers.ts`에 `stripDateBracket`(라벨 끝의 `" [날짜]"` 제거)와 `formatMultiItemId`(1개
    선택이면 원래 라벨 그대로, 2개 이상이면 각 라벨의 `[날짜]`를 지워 이어붙임) 신규 헬퍼 추가.
    `backend/api/views.py`의 `form_options_barcode`가 바코드 옵션 라벨을
    `"{바코드}[_스펙] [{날짜}]"` 형식으로 만들기 때문에(`views.py:3345-3357`), 여러 개를 고르면
    그만큼 `[날짜]`가 반복돼 값이 길어지는 것을 막기 위함. **직접 타이핑으로 만든 값에는 이 규칙을
    적용하지 않는다** — 후보 목록에 없는 텍스트라 날짜 유무를 판단할 근거가 없고, 자유 입력의
    자유도를 지키기 위한 의도적 결정(사용자 확인 완료).
  - `Step2.tsx`의 item_id 셀 `AutocompleteInput`에 `multiSelect` +
    `multiSelectIdentity={stripDateBracket}` + `formatMultiValue={formatMultiItemId}` 적용.
    `item_id` 값의 타입은 그대로 문자열(여러 개면 콤마로 구분된 문자열)이라 `handleJayerChange`,
    필수값 검증(`findNocBorrowItemIdViolations`), 초기화(`stClearExtra` 등), 엑셀 내보내기
    (`detailExport.ts`), 상세보기(`PagedDetailView.tsx`)는 별도 수정 없이 그대로 동작한다.
- **후속 버그 수정 1차 (같은 날, 실제 배포 코드 리뷰 중 발견)**:
  1. **[치명, 이후 방식 자체를 교체함] 1개 선택 시 나머지 후보가 전부 사라져 2개째를 고를 수
     없던 문제**: 드롭다운 필터링용 "마지막 콤마 뒤 입력 중인 조각"을 뽑을 때, 아직 콤마가 없는
     상태(=방금 고른 값 1개뿐)에서는 그 값 전체를 "입력 중인 텍스트"로 오인해 필터링에
     써버렸다. 그러면 후보 목록이 방금 고른 항목 하나로만 좁혀져 나머지가 다 사라진다. 1차
     수정에서는 마지막 조각의 identity가 이미 알려진 옵션과 정확히 일치하면 필터로 쓰지 않는
     임시방편(`lastFragmentIsCompletedOption`)을 넣었는데, 이후 2차 수정에서 더 단순한
     `disableFilter`로 교체하며 이 임시방편은 삭제했다(아래 2차 참고). HTML 목업에서는 체크 시
     목록을 다시 그리지 않아 이 버그가 우연히 가려져 있었다.
  2. **직접 입력한 `[날짜]` 형식 텍스트가 다른 옵션을 고르는 순간 함께 스트립되던 문제**:
     `formatMultiValue`가 "옵션에서 고른 값"과 "직접 타이핑한 값"을 구분하지 않고 2개 이상이면
     전부 날짜를 지웠다. `AutocompleteInput.tsx`의 토글 핸들러가 각 태그를 옵션과 대조해
     `isFromOptions` 배열을 함께 넘기도록 바꾸고, `formatMultiItemId(labels, isFromOptions)`가
     옵션에서 고른 라벨만 `stripDateBracket`하도록 수정 — 직접 입력 값은 몇 개를 더 골라도
     원본 그대로 남는다. (2차 수정 이후에도 그대로 유지)
  3. **(수정 보류, 알려진 제약으로 문서화)** 직접 입력한 텍스트가 우연히 옵션 라벨과 identity가
     같으면 체크박스가 "선택됨"으로 표시될 수 있다 — 콤마 문자열 하나로 값을 관리하는 한 "이
     조각이 체크로 고른 것인지 직접 입력한 것인지"를 영구적으로 구분할 방법이 없다. 별도
     메타데이터로 구분하면(방법 A) 문서를 다시 열었을 때 이미 저장된 선택이 체크 해제로
     보이는 새 문제가 생겨(재진입 시 이 메타데이터가 없음) 트레이드오프가 있다. 사용자에게
     실사용 재현 사실 확인 후 대응 방법을 다시 문의 중 — **미해결**.
- **후속 버그 수정 2차 (같은 날 — st/new_or_copy 셀에서 같은 종류의 필터링 버그 발견 → 통합)**:
  - **증상**: J/O-ayer의 `col_st_j`/`col_st_o`(`ST_OPTIONS`)·`col_new_or_copy`(`NEW_OR_COPY_OPTIONS`)
    셀도 값을 이미 고른 채 다시 클릭하면, 그 값 문자열로 옵션을 필터링해 일치하지 않는 나머지
    옵션이 사라지는 동일 계열 버그가 있었다(예: `st`가 `'O'`인 채로 다시 열면 `'O'`/`'O (D)'`만
    보이고 `'X'`는 안 보임 — 둘 다 `'o'`를 문자열로 포함하지만 `'X'`는 아니라서).
  - **수정**: `AutocompleteInput.tsx`에 `disableFilter?: boolean` prop 신설. 켜지면 현재 값과
    무관하게 열릴 때마다 `options` 전체를 그대로 보여준다(선택지가 몇 개 안 되는 고정 목록
    필드용 — "타이핑해서 검색"이 필요 없는 필드). `Step2.tsx`(J-ayer)·`Step3.tsx`(O-ayer)의
    `st`, `new_or_copy` 셀 4곳에 적용.
  - **item_id도 같이 통합**: 사용자 요청에 따라 item_id도 `disableFilter`를 켜서 같은 방식으로
    통일하고, 1차 수정에서 넣었던 item_id 전용 임시방편(`lastFragment`/
    `lastFragmentIsCompletedOption`)은 삭제했다 — `disableFilter`가 이미 필터링 자체를 꺼버려서
    더 이상 필요 없다. `multiSelect`가 켜져 있고 `disableFilter`가 없는 경우를 위해 단순한
    "마지막 콤마 뒤 조각으로 좁힌다" 필터링 코드는 남겨뒀다(현재는 쓰는 곳이 없지만, 이후 옵션이
    많은 필드에 multiSelect를 쓸 가능성에 대비).
    체크박스 토글(여러 개 누적)과 `multiSelectIdentity`/`formatMultiValue`(날짜 제거 로직)는
    필터링과 무관한 별개 기능이라 **그대로 유지** — 없애면 다중 선택 기능 자체가 사라진다.
  - 회귀 테스트: `frontend/src/components/AutocompleteInput.test.tsx` — 단일 선택(`disableFilter`)
    1케이스 추가(값이 이미 있어도 재오픈 시 전체 옵션 노출 확인) + 기존 multiSelect 3케이스를
    `disableFilter` 적용 상태로 갱신(실제 item_id 사용 방식과 동일하게 맞춤). 총 4케이스.
- **영향 파일**: `frontend/src/pages/RequestPage/components/Step2.tsx`,
  `frontend/src/pages/RequestPage/components/Step3.tsx`,
  `frontend/src/components/AutocompleteInput.tsx`,
  `frontend/src/components/AutocompleteInput.test.tsx`(신규),
  `frontend/src/pages/RequestPage/helpers.ts`,
  `frontend/src/locales/ko.json`, `frontend/src/locales/en.json`.
- **검증**: `npx tsc --noEmit` — 신규 에러 0(기존 4건은 전부 무관한 `Set` es5 순회 3건 +
  `GuidePage.tsx` i18n strict 키 1건, 이번 변경 파일과 무관). `CI=true npx react-scripts test
  --watchAll=false` — **10 suites / 271건 전부 통과**(신규 4건 = 위 회귀 테스트, 나머지 267건은
  기존 회귀 테스트가 이번 변경으로 깨지지 않는지만 확인). 백엔드 코드는 변경하지 않아 백엔드
  테스트는 실행하지 않았다.

### 버그 수정 (2026-09-21 후속2 — mshot_change_cc 가 백엔드 MAP_INFO_FIELDS 에서 누락됨)

- **발견 경위**: 사용자가 직접 코드를 검토해 발견·보고했다(모델 계약 주석과 실제 코드가
  어긋난 것을 지적).
- **증상**: `RequestDocument.MAP_INFO_FIELDS`(`models.py`)는 "StepMap이 소유한 모든
  DetailFormState 필드 — 프론트 `mapInfoDefaults()`와 반드시 같은 키 목록이어야 한다"는
  계약 주석이 붙어 있는데, `mshot_change_cc`를 `mapInfoDefaults()`에 추가하면서 이 튜플에는
  반영하지 못했다. 이 튜플은 `changed_map_info_fields()` → `RequestDocumentViewSet.update()`가
  R(+RV) 합의 완료 후 중단(pause)된 문서의 MAP 정보 잠금을 검증할 때 쓰는데, 목록에 없는
  키는 값이 달라져도 감지되지 않는다.
- **영향**: 프론트는 `mshot_change`처럼 `disabled={isMapRegistered}`로 막지 않고
  `only_prodc==='Yes'`일 때만 노출하는 정상 UI를 쓰지만(잠금 자체는 다른 메커니즘), 잠긴
  문서에 대해 API를 직접 PATCH 호출하면 `mshot_change_cc`만 검증을 우회해 바꿀 수 있었다 —
  같은 그룹의 `mshot_change`는 정상적으로 400 거부되는 것과 대비된다.
- **수정**: `MAP_INFO_FIELDS` 튜플에서 `'mshot_change'` 바로 뒤에 `'mshot_change_cc'`를 추가.
- **회귀 테스트 신설**: 이 잠금 경로(`RequestDocumentViewSet.update`의
  `doc_permissions.map_info_locked` + `changed_map_info_fields` 조합) 자체를 검증하는 테스트가
  기존에 전혀 없었다. `backend/api/tests.py`에 `MapInfoLockedFieldCoverageTest` 신설:
  1) 기존 필드(`mshot_change`) 변경 시 400(대조군), 2) `mshot_change_cc` 변경 시 400(이번
  회귀 케이스), 3) `MAP_INFO_FIELDS` 밖의 필드(`customer_requirement`) 변경 시 200(대조군 —
  잠금이 전체 수정을 막는 게 아니라 이 튜플 기준으로만 판단함을 확인). 수정 전 코드로
  되돌려 2)번 테스트가 실제로 실패(200)하는 것을 확인한 뒤 다시 원복했다.
- **영향 파일**: `backend/api/models.py`(`MAP_INFO_FIELDS`), `backend/api/tests.py`(신규 테스트).
- **검증**: `manage.py test api` — **556건 전부 통과**(기존 553 + 신규 3).
- **수동 검증 시나리오**: 원격 세션 제약으로 API 직접 호출 재현은 자동 테스트로 대체했다.
  (참고용) 개발 서버에서: [C가문 Yes로 CC 적용 여부까지 채워 상신 → R/RV 전원 합의 → 중단
  요청·확정] → [`PATCH /api/documents/{id}/`로 `mshot_change_cc`만 다른 값으로 직접 호출] →
  [기대 결과: `400 Bad Request`("MAP 정보 검토(RFG)가 완료된 뒤에는...")로 거부된다 — 수정
  전에는 `200`으로 통과했다.]

### 기능 수정 (2026-09-21 후속 — CC 적용 여부: prodc_status(Yes) 전용으로 조건 변경 + 명칭·간격 수정)

바로 아래 항목(같은 날 먼저 한 변경)의 설계를 다음 3가지로 다시 고쳤다. `oc`(참고값)와
백엔드는 이번 수정과 무관하다.

- **간격**: `StepMap.tsx`의 `mshot_change`+`mshot_change_cc` 두 select가 `.flex-row`/
  `.flex-col`(각 칸 `flex:1`로 늘어남) 조합 때문에 select 실제 폭(300px)보다 칸이 훨씬 넓어져
  멀리 떨어져 보였다. 같은 화면의 `prodc_status`(`only_prodc`)/`map_opt_inter` 칸이 쓰는
  `display:flex, gap:16px` + `width: SELECT_W, flexShrink: 0` 패턴으로 교체해 붙여 놓았다.
- **노출 조건 변경**: `mshot_change_cc`는 이제 **map_type과 무관하게 항상 노출**이 아니라
  `only_prodc(prodc_status) === 'Yes'`(C가문)일 때만 노출·필수다. `validate()`의 필수 검증도
  동일 조건으로 바꿨고, `handleOnlyProdcChange`가 Yes→No로 되돌릴 때 다른 C가문 전용
  필드(`py_apply`, `final_entries` 등)와 동일하게 `mshot_change_cc`도 함께 비운다(숨겨진 값이
  다음 상신에 그대로 남는 것을 방지). (참고: 이전에 검토했던 "final_yn=YES일 때만 노출" 조건은
  실제 코드에 반영된 적이 없어 별도로 제거할 코드는 없었다.)
- **명칭 변경**: `mshot_change_cc_label`을 "CC 존재 여부" → "CC 적용 여부"로 바꾸고, 선택
  옵션과 결재 현황 상세화면(`PagedDetailView.tsx`의 `fmtCcStatus`) 표시 문구를 "CC 존재"/"CC
  미존재"에서 새 키 `request.cc_apply`="CC 적용"/`request.cc_not_apply`="CC 미적용"으로
  바꿨다. **내부 저장값은 그대로 `'exists'`/`'not_exists'`** 를 유지한다(기존 문서 데이터와
  호환, 타입 변경 없음) — 바뀐 것은 표시 문구뿐이다. `oc` 참고값의 문구("CC 존재"/"CC
  미존재")는 이번 요청 범위가 아니라 그대로 뒀다.
- **영향 파일**: `frontend/src/pages/RequestPage/components/StepMap.tsx`,
  `frontend/src/pages/RequestPage/index.tsx`(`validate()`, `handleOnlyProdcChange`),
  `frontend/src/components/PagedDetailView.tsx`(`fmtCcStatus`), `ko.json`/`en.json`.
- **검증**: `npx tsc --noEmit` 신규 에러 0(기존 4건과 동일). `CI=true npm test -- --watchAll=false`
  — **11 suites / 294건 전부 통과**(연속 3회 재실행 확인). 백엔드는 변경하지 않았지만
  회귀 확인 차 `manage.py test api` 재실행 — **553건 전부 통과**. 원격 세션 제약으로 실제
  브라우저 수동 검증은 수행하지 못했다.
- **수동 검증 시나리오**:
  1. [`/request`에서 MAP 목적 아무거나 선택 → "제품 해당 위치"(`prodc_status`/C가문)를
     `No`로 둔 상태] → [기대 결과: "X표시 변경 여부" 옆에 "CC 적용 여부" select가 보이지
     않는다.]
  2. [1에서 `prodc_status`를 `Yes`로 전환] → [기대 결과: "X표시 변경 여부" 바로 옆에 "CC
     적용 여부" select가 붙어서 나타난다(멀리 떨어지지 않음). 옵션은 "CC 적용"/"CC 미적용".
     마우스를 올리면 설명 툴팁이 뜬다.] → [값을 선택하지 않고 다음 단계로 진행 시도] →
     [기대 결과: 필수 입력 에러로 막힌다.]
  3. [2에서 값을 선택한 뒤 `prodc_status`를 다시 `No`로 전환] → [기대 결과: "CC 적용 여부"
     칸이 사라진다.] → [다시 `Yes`로 전환] → [기대 결과: 값이 비워진 상태(선택 안 함)로
     다시 나타난다 — 이전에 골랐던 값이 남아있지 않는다.]
  4. [`prodc_status=Yes`로 "CC 적용" 선택해 상신 → 결재현황에서 해당 문서 상세보기 → 'MAP
     정보' 탭] → [기대 결과: "X표시 변경 여부" 칸에 "없음 / CC 적용"으로 표시된다("CC 존재"
     문구는 더 이상 나오지 않는다).]

### 기능 변경 (2026-09-21 — CC 존재/미존재: 실시간 자동 감지 폐지, 작성 화면에서 직접 선택하도록 변경)

- **요청 배경**: 2026-09-18/20에 만든 "CC 존재/미존재 자동 매칭 + 실시간 드리프트 감지"는
  원래 의도(결재 현황에서만 참고로 보여주기)를 넘어, 값이 상신 후에도 `api_maptable` 동기화로
  계속 바뀌는 형태가 됐다. 이제는 반대로 **의뢰서 작성 시 사용자가 직접 선택한 값을 상신 시점에
  고정**하고, 재조회로 값이 달라져도 결재 현황에는 반영하지 않기로 방향을 바꿨다.
- **oc(참고값)와 mshot_change_cc(선택값)의 분리**:
  - **`oc`**: 기존 자동 매칭 로직(`compute_map_table_cc_status()`)이 계산한 값을 작성 화면에서
    AAA1~3(`ox`/`oy`/`sr`) 옆에 4번째 참고 칸으로 그대로 보여준다. `map_type`이
    `CLONE`/`EXISTING`이고 `source_line`/`source_partid`가 모두 입력됐을 때만 노출되며,
    AAA1~3와 동일하게 읽기 전용·상신 데이터 미포함이다(`StepMap.tsx`).
  - **`mshot_change_cc`**: "X표시 변경 여부"(`mshot_change`) 라벨 옆에 새로 추가한 `<select>`
    (존재/미존재, `<option>` placeholder 포함) — `map_type`과 무관하게 항상 노출되는 **필수
    입력** 필드다. `oc`와 달리 자동 기본값이 없다(값이 바뀌어도 자동으로 덮어쓰지 않음) —
    사용자가 `oc` 참고값을 보고 매번 직접 선택해야 하며, 그 값이 그대로 `detail.mshot_change_cc`
    로 상신 데이터에 저장된다. 마우스 오버 시 `title` 속성으로 설명 툴팁이 뜬다.
  - 기존에 자동으로 채워지던 `detail.map_table_cc_status` 필드(및 이를 채우던
    `RequestPage/index.tsx`의 `useEffect`)는 완전히 제거했다 — `mapInfo` 조회 결과는 이제
    `oc` 표시에만 쓰이고 `detail`에 반영되지 않는다.
- **결재 현황(상세화면) 단순화**: `PagedDetailView.tsx`에서 `api_maptable`을 조회 시점마다
  재계산해 "상신 시점 값 vs 실시간 값"을 비교하던 드리프트 감지 블록(빨간 테두리, 전용
  "이력 확인" 버튼·모달, `ccHistOpen` 상태)을 전부 제거했다. 이제 CC 값은 다른 MAP 필드와
  동일하게 `detail.mshot_change_cc`를 `buildMshotItems`(기존 "X표시 변경 여부" 이력 비교
  그룹)에 포함시켜, **회차별 상신 값끼리만** 비교한다(`computeDetailDiff`가 `detail` 전체를
  범용 비교하므로 별도 코드 없이 자동으로 동작). 화면 표시는 기존과 동일하게 "X표시 변경
  여부" 한 칸에 "없음 / CC 존재" 형식으로 묶어서 보여준다.
- **백엔드**: `RequestDocumentSerializer.map_table_cc_exists`(`SerializerMethodField`)와
  `get_map_table_cc_exists()`를 제거했다 — 더 이상 조회 시점 실시간 재계산이 필요 없다.
  `compute_map_table_cc_status()`(`utils.py`)와 `form_options_map_info`(`views.py`)는 그대로
  유지된다 — `oc` 참고값 조회에 계속 쓰인다.
- **필수값 검증**: `RequestPage/index.tsx`의 `validate()`(2단계)에 `mshot_change_cc`가
  비어있으면 막는 required 체크를 추가했다(`isMapReasonMode`일 때는 이 섹션 자체가 숨겨지므로
  검증도 함께 건너뛴다).
- **i18n**: `request.oc`="CC"(ox/oy/sr과 동일한 네이밍 스타일), `request.mshot_change_cc_label`
  ="CC 존재 여부", `request.mshot_change_cc_tooltip`=설명 문구 (ko/en 동시 추가). 기존
  `request.map_table_cc_exists`="CC 존재"/`request.map_table_cc_not_exists`="CC 미존재"는
  select 옵션·값 표시에 그대로 재사용한다.
- **영향 파일**: `frontend/src/types/index.ts`(`mshot_change_cc` 필드 추가,
  `map_table_cc_status`/`RequestDocument.map_table_cc_exists` 제거),
  `frontend/src/pages/RequestPage/constants.ts`(`INITIAL_DETAIL`/`mapInfoDefaults()`),
  `frontend/src/pages/RequestPage/index.tsx`(자동 저장 `useEffect` 제거, 필수값 검증 추가),
  `frontend/src/pages/RequestPage/components/StepMap.tsx`(`oc` 참고 칸,
  `mshot_change_cc` select 추가), `frontend/src/components/PagedDetailView.tsx`(드리프트 감지
  제거, `buildMshotItems` 편입), `backend/api/serializers.py`(`map_table_cc_exists` 제거),
  `backend/api/utils.py`/`backend/api/views.py`(docstring 갱신), `ko.json`/`en.json`.
- **검증**:
  - 백엔드: `manage.py test api` — **553건 전부 통과**(회귀 없음).
  - 프론트: `npx tsc --noEmit` — 신규 에러 0(기존 4건과 동일, 이번 변경 파일과 무관).
    `CI=true npm test -- --watchAll=false` — **11 suites / 294건 전부 통과**(연속 5회 재실행
    모두 통과 확인). 기존 3개 테스트(`pauseResumeDisabledRows`, `adiCdUnregisteredAndVs`,
    `requesterResubmitHistory`)는 새 필수 필드(`mshot_change_cc`) 때문에 상신이 막혀 실패했던
    것을 픽스처에 값을 채워 수정했고, `requesterResubmitHistory`의 한 케이스는 검증 추가로
    타이밍이 미묘하게 늦어져 간헐적으로 실패하던 것을 `waitFor`로 안정화했다.
  - 실제 웹 화면 수동 검증은 원격 세션 제약(개발 서버·DB 미기동)으로 수행하지 못했다 —
    아래 수동 검증 시나리오로 대체한다.
- **수동 검증 시나리오**:
  1. [`/request`에서 MAP 목적 `CLONE` 또는 `EXISTING` 선택 → 원본 위치/원본 제품 입력] →
     [기대 결과: AAA1~3 옆에 "CC" 참고 칸(`oc`)이 함께 뜨고, 매칭 결과에 따라 "CC 존재"/"CC
     미존재"/"-" 가 표시된다(읽기 전용, 클릭해도 값이 바뀌지 않는다).]
  2. [같은 화면에서 "X표시 변경 여부" 라벨 옆의 새 "CC 존재 여부" select에 마우스를 올림] →
     [기대 결과: 설명 툴팁이 뜬다.] → [아무 값도 선택하지 않고 '다음'/상신 시도] →
     [기대 결과: 필수 입력 에러로 진행이 막힌다.] → [존재/미존재 중 하나를 선택 후 재시도] →
     [기대 결과: 정상적으로 다음 단계로 진행된다.]
  3. [MAP 목적 `NEW`로 문서 작성] → [기대 결과: `oc` 참고 칸은 보이지 않지만, "CC 존재 여부"
     select는 그대로 보이고 여전히 필수다.]
  4. [CLONE/EXISTING 문서를 "CC 미존재"로 선택해 상신 → 결재 대기 중 `api_maptable`에 매칭
     행(`m='777'`) 추가 → 결재현황에서 해당 문서 상세보기 → 'MAP 정보' 탭] → [기대 결과:
     "X표시 변경 여부" 칸에 상신 시점 값인 "없음 / CC 미존재"가 그대로 표시되고, 빨간
     테두리·이력 확인 버튼 등 실시간 재조회로 인한 강조는 전혀 나타나지 않는다(이전과 달리
     `api_maptable`이 바뀌어도 상세화면 표시는 변하지 않아야 한다).]
  5. [4의 문서가 반려되어 재상신되며 이번엔 "CC 존재"를 선택 → 이력조회에서 열람] → [기대
     결과: 다른 MAP 필드와 동일하게 회차 간 값이 다르면 빨간 테두리 + "이력 확인" 버튼이
     뜨고, 클릭 시 회차별 표에 "CC 미존재 → CC 존재"가 정확히 표시된다.]

### 버그 수정 (2026-09-20 — CC 판정: 매칭 행이 여러 개일 때 id 첫 행만 보던 문제)

- **증상**: `compute_map_table_cc_status()`(`utils.py`)가 `line`/`partid` 조건에 맞는 행을
  전부 찾아놓고도 `.order_by('id').first()`로 **id가 가장 작은 행 하나만** 보고 판정했다.
  같은 `line`/`partid`로 매칭되는 행이 여러 개(예: 1~1000개) 있을 수 있는데, 그중 CC_MARK
  (`'777'`)를 가진 행이 있어도 그게 첫 번째 행이 아니면 `'not_exists'`로 잘못 판정됐다.
- **원인**: MapName(ox/oy/sr, AAA1~3 참고 정보)이 쓰는 "id 기준 첫 행만 본다"는 방식을
  그대로 가져다 썼다. MapName 쪽은 애초에 "여러 행이 매칭되면 첫 행만 쓴다"는 가정을
  그대로 유지하기로 결정했으므로 **그쪽은 그대로 둔다** — 이번 수정은 `MapTable`(CC 판정)
  에만 적용한다.
- **수정**: `.first()`로 행 하나를 뽑아 그 행의 `m`만 보는 대신, 매칭되는 행 전체 중
  **하나라도 `m == MapTable.CC_MARK`인 행이 있으면 `exists`**로 판정하도록 변경
  (`matched.filter(m=MapTable.CC_MARK).exists()`).
- **영향 파일**: `backend/api/utils.py`(`compute_map_table_cc_status`만 수정,
  `form_options_map_info`의 MapName 조회 로직은 변경 없음).
- **검증**:
  - `manage.py test api` — **553건 전부 통과**(회귀 없음).
  - 재현 테스트(개발 DB, 실제 함수 호출): 같은 `line`/`partid`로 매칭되는 행 6개를 만들고
    **id가 가장 큰(마지막) 행에만** `m='777'`을 심은 뒤 `compute_map_table_cc_status('라인1',
    '12345678')` 호출 → 수정 전이었다면 `not_exists`가 나왔을 상황에서 **`exists`가 정확히
    나옴**을 실행 출력으로 확인. 매칭 행 전부가 `m≠'777'`인 경우, 매칭 자체가 없는 경우,
    `line`/`partid` 미입력인 경우도 각각 `not_exists`/`not_exists`/`''`로 기존과 동일하게
    나오는 것까지 함께 확인.

### 기능 추가 (2026-09-20 — CC 상태를 기존 "이력 확인" 기능에 편입)

- **요청**: 위(2026-09-18) CC 존재/미존재 표시는 상신 후 `api_maptable` 동기화로 값이 바뀌어도
  화면에 아무 표시가 없었다. `map_change`/`mshot_change` 등 다른 필드가 이미 쓰는 "이력
  확인"(빨간 테두리 + 우측 상단 버튼 → 변경 전/후 비교 모달, 이력조회에선 회차별 표)에 CC 상태도
  똑같이 편입한다.
- **왜 layer_drift(변경 감지 배지) 대신 이 방식인가**: 처음엔 J/O-layer가 쓰는
  `layer_drift_detected`(스케줄러 재계산 + 배지 + 별도 diff 모달) 패턴으로 미리보기를 만들어
  봤으나, 사용자가 다른 필드와 **완전히 같은 UI/UX**(이력 확인 버튼 + 표)를 요구해 방향을
  바꿨다. 실제 화면 스크린샷으로 두 방식을 각각 보여주고 확인받은 뒤 진행했다.
- **핵심 난제와 해법**: 다른 필드의 "이력 확인"은 재상신마다 저장되는 `detail` 스냅샷끼리
  비교한다(`computeDetailDiff`). 그런데 CC 상태는 `detail`에 없는, 서버가 매번 새로 계산하는
  값이라 이 비교를 그대로 쓸 수 없다. 그래서 **CC 상태를 실제로 `detail.map_table_cc_status`
  필드로 편입**시켰다:
  - 작성 화면(`StepMap.tsx`)이 원본 위치·제품 변경 시 실시간 조회하는 AAA1~3(`form_options_map_info`)
    응답에 `cc_status`(`'exists'`/`'not_exists'`/`''`)를 함께 실어 보낸다(백엔드 `utils.
    compute_map_table_cc_status()` 신설 — `RequestDocumentSerializer.get_map_table_cc_exists`와
    매칭 로직을 공유).
  - AAA1~3와 달리 `cc_status`는 **`detail.map_table_cc_status`에 그대로 저장**한다
    (`RequestPage/index.tsx`의 해당 useEffect, `handleDetailSet`이 아니라 `setDetail`을 직접
    써서 "편집 중 로드" 가드에 영향 주지 않음). 즉 상신할 때마다 "그 순간 실시간으로 조회한
    CC 상태"가 자동으로 `detail`에 함께 저장되고, 재상신 시 기존 `history` 메커니즘이 이 값도
    회차 스냅샷에 그대로 담아준다 — **새 저장 경로를 안 만들고 기존 것에 값 하나만 얹었다.**
  - `PagedDetailView.tsx`는 "상신 시점 저장값"(`detail.map_table_cc_status`, 해당 회차의 값)과
    "조회 시점 실시간값"(`doc.map_table_cc_exists`, 서버가 매 조회마다 재계산)을 비교해
    다르면 "이력 확인" 버튼을 띄운다. **다른 필드와 다른 점**: 다른 필드는 "현재" 값도 저장된
    `detail`에서 오지만, CC는 "현재" 값이 항상 **실시간** 값이다(재상신 없이도 DCQ 동기화만으로
    바뀌기 때문) — 그래서 범용 `Chip`/`FieldHistoryModal`을 그대로 재사용하지 못하고,
    같은 시각 스타일을 쓰는 전용 블록을 만들었다(결재 진행 중: `FieldGroupHistoryModal` 재사용,
    이력조회: 회차별 표를 직접 구성 — 마지막 "현재" 행만 실시간 값).
- **결재 로직에는 영향 없음**: `MAP_INFO_FIELDS`(R 생략 판정)에는 이 필드를 넣지 않았다 —
  CC 드리프트는 사용자가 답을 바꾼 게 아니라 외부 데이터가 바뀐 것이라, 결재 경로 판정에
  끼어들면 안 된다(범위 밖 부작용 방지).
- **영향 파일**: `backend/api/utils.py`(`compute_map_table_cc_status` 신설),
  `backend/api/serializers.py`(중복 로직 제거, 공용 함수 호출로 교체),
  `backend/api/views.py`(`form_options_map_info` 응답에 `cc_status` 추가),
  `frontend/src/types/index.ts`(`MapTableCcStatus`, `MapInfo.cc_status`,
  `DetailFormState.map_table_cc_status`), `frontend/src/pages/RequestPage/constants.ts`
  (`INITIAL_DETAIL`/`mapInfoDefaults()`), `frontend/src/pages/RequestPage/index.tsx`
  (mapInfo useEffect), `frontend/src/components/PagedDetailView.tsx`.
- **검증**:
  - 백엔드: `manage.py test api` — **553건 전부 통과**(회귀 없음).
  - 프론트: `tsc --noEmit` 신규 에러 0(기존 4건과 동일), `react-scripts test` — **11 suites /
    294건 전부 통과**.
  - 실제 렌더링(개발 서버, 실제 `MapTable`/`RequestDocument` 데이터):
    - 결재 진행 중 문서(상신 시점 `map_table_cc_status='not_exists'`, 현재 `api_maptable`에
      `m='777'` 매칭 추가) → "X표시 변경 여부" 칸에 빨간 테두리 + "이력 확인" 버튼 노출,
      클릭 시 [항목/변경 전/변경 후] 표에 "CC 미존재 → CC 존재" 정확히 표시.
    - 이력조회 문서(1차 제출: 값 없음 `-`, 2차 제출: CC 미존재, 현재: CC 존재) → 회차별 표에
      3행 모두 정확히 표시되고 마지막 행(현재)에만 변경 표시(●).
    - 검증에 쓴 임시 라우트·컴포넌트는 확인 후 전부 제거, 저장소에는 최종 기능 코드만 남음.
- **수동 검증 시나리오**:
  1. [개발 DB `api_maptable`에 매칭 없는 상태로 CLONE 문서 상신(원본 위치/제품 지정) → 결재
     대기 중 `api_maptable`에 매칭 행(`m='777'`) 추가 → 결재현황에서 그 문서 상세보기 → 'MAP
     정보' 탭] → [기대 결과: "X표시 변경 여부" 칸에 빨간 테두리 + "이력 확인" 버튼이 뜨고,
     클릭하면 "CC 미존재 → CC 존재" 비교가 보인다.]
  2. [1의 문서가 반려되어 재상신됨 → 이력조회에서 다시 열람] → [기대 결과: 회차별 표에 각
     회차 상신 시점의 CC 상태와 마지막 "현재(최신)" 행의 실시간 값이 순서대로 나온다.]
  3. [NEW 문서 확인] → [기대 결과: CC 관련 문구·버튼이 전혀 보이지 않고 기존 X표시 변경 여부
     실값만 그대로 나온다.]
  4. [작성 화면에서 CLONE 선택 후 원본 위치/제품 입력] → [기대 결과: 눈에 보이는 변화는 없지만
     (AAA1~3 참고 카드만 뜸), 이 상태로 상신하면 그 순간의 CC 상태가 자동으로 함께 저장된다.]

### 기능 추가 (2026-09-18 — 의뢰 상세 MAP 정보: X표시 변경 여부 칸에 CC 존재/미존재 자동 매칭 표시)

- **요청**: MAP 목적이 `CLONE`(차용)·`EXISTING`(기등록)일 때 "X표시 변경 여부" 칸(원래 항상 잠긴
  기본값 "없음"만 표시)에, 원본 위치·원본 제품(`source_line`/`source_partid`) 기준으로
  `MapTable`(`api_maptable`, DCQ 스케줄러 동기화 캐시)을 자동 매칭한 결과를 함께 보여준다.
  사용자가 따로 선택하는 값이 아니라 **문서를 조회할 때마다 서버가 자동으로 계산**한다.
  `NEW`(신규)에는 영향이 없다 — 기존처럼 실제 `mshot_change` 값만 그대로 표시된다.
- **매칭 로직**은 `MapName`의 원본 위치/제품 참고 정보(ox/oy/sr, AAA1~3)와 완전히 동일하다 —
  `LINE_TO_LINEID_MAP`으로 `lineid` 변환 후, `MapTable`에서 `partid`가 `source_partid`와 정확히
  같거나 `{source_partid}_`로 시작하는 첫 행(id 기준)을 찾는다. 다만 **호출 방식은 다르다**:
  ox/oy/sr은 StepMap(작성 중인 폼)에서 프론트가 실시간 API를 호출하지만, 이번 건은 이미 저장된
  문서를 "보여주기만" 하는 화면(`PagedDetailView.tsx`)이 대상이라 프론트에서 별도로 fetch하지
  않는다 — `PagedDetailView.tsx`는 "API를 직접 호출하지 않는 순수 표시 컴포넌트"라는 기존
  원칙(J/O-layer 공유 필터 관련 주석 참고)을 그대로 따라, 문서 조회 응답 자체에 매칭 결과를
  실어 보낸다.
- **존재 판정**: 매칭된 행이 없으면 "CC 미존재". 매칭된 행이 있으면 그 행의 `m` 값이
  `MapTable.CC_MARK`(`'777'`, `backend/api/models.py`)와 같을 때만 "CC 존재", 다르면
  "CC 미존재"로 판정한다.
- **백엔드**: `RequestDocumentSerializer`(`serializers.py`)에 `map_table_cc_exists`
  (`SerializerMethodField`) 추가. `additional_notes`에서 `detail.source_line`/`source_partid`를
  파싱해 위 매칭을 수행하고, 원본 위치/제품이 하나라도 없으면 `None`(해당없음)을 반환한다.
  **조회 시점마다 매번 다시 계산**하므로(스냅샷 아님) 이력조회에서 과거 문서를 열어도 그 순간의
  최신 `api_maptable` 값이 나온다(ox/oy/sr과 동일 원칙). `map_type`이 CLONE/EXISTING인지는 여기서
  따로 보지 않는다 — 그 칸 자체를 그릴지 말지는 프론트의 `isMapRegisteredDetail` 판정에 맡긴다.
- **프론트엔드**: `PagedDetailView.tsx`의 CLONE/EXISTING 분기(기존 `PlaceholderChip`으로 항상
  "없음"만 표시하던 자리)를 `chipBase` 스타일의 일반 칩으로 바꾸고, 값 표시를
  `{없음}` 또는 `{없음} / {CC 존재 or CC 미존재}`(값이 `null`이면 "없음"만)로 렌더링한다.
  `doc.map_table_cc_exists`를 그대로 읽기만 하며 별도 API 호출은 없다.
  `types/index.ts`의 `RequestDocument`에 `map_table_cc_exists?: boolean | null` 필드 추가.
- **i18n**: `request.map_table_cc_exists`="CC 존재", `request.map_table_cc_not_exists`="CC 미존재"
  (ko/en 동시 추가). "CC"는 `MapName`의 `AAA1`~`AAA3`, `MapTable`의 `m`/`s`처럼 실제 명칭이
  확정되지 않은 임시 표기다.
- **영향 파일**: `backend/api/models.py`(`MapTable.CC_MARK` 상수), `backend/api/serializers.py`,
  `frontend/src/types/index.ts`, `frontend/src/components/PagedDetailView.tsx`,
  `frontend/src/locales/ko.json`, `frontend/src/locales/en.json`.
- **검증**:
  - 백엔드: CLAUDE.md §1-1 절차(sqlite, `AUTH_MODE=dev`)로 `manage.py test api` —
    **542건 전부 통과**(회귀 없음). 실제 개발 서버 + `MapTable`/`RequestDocument` 실데이터로
    `GET /api/documents/{id}/`를 직접 호출해 `map_table_cc_exists`가 매칭 있음(`m='777'`)→`true`,
    매칭 있음(`m`≠`'777'`)/매칭 없음→`false`, `source_partid` 없음(NEW)→`null`로 정확히
    나오는 것을 응답 원문으로 확인.
  - 프론트: `npx tsc --noEmit` — 신규 에러 0(기존 4건은 전부 무관한 `Set` es5 순회 3건 +
    `GuidePage.tsx` i18n strict 키 1건). `CI=true npx react-scripts test --watchAll=false` —
    **11 suites / 294건 전부 통과**(신규 테스트는 추가하지 않음 — 기존 회귀 테스트가 이번
    변경으로 깨지지 않는지만 확인).
  - 실제 렌더링: 개발 서버(백엔드 8000 + 프론트 3000, `REACT_APP_AUTH_MODE=dev`)를 띄우고
    `PagedDetailView`를 실제 문서 3건(CC 존재/CC 미존재/NEW)으로 렌더링해 스크린샷으로 확인.
    검증에 쓴 임시 라우트·컴포넌트는 확인 후 전부 제거했고, 저장소에는 최종 기능 코드만 남아있다.
- **수동 검증 시나리오**:
  1. [개발 DB에 `api_maptable` 행 추가(`lineid`=해당 라인, `partid`=원본 제품 코드, `m`='777') →
     `/request`에서 MAP 목적 `CLONE` 선택, 원본 위치·원본 제품을 그 값으로 입력 → 상신 →
     결재현황에서 해당 문서 상세보기 → 'MAP 정보' 탭] → [기대 결과: "X표시 변경 여부" 칸에
     "없음 / CC 존재"가 초록색으로 표시된다.]
  2. [1과 동일하되 `api_maptable`에 매칭되는 행이 없거나 `m`이 '777'이 아닌 경우] →
     [기대 결과: "없음 / CC 미존재"가 회색으로 표시된다.]
  3. [MAP 목적 `NEW`인 문서의 같은 탭 확인] → [기대 결과: 기존과 동일하게 실제 X표시 변경 여부
     값만 나오고 CC 관련 문구는 전혀 보이지 않는다.]
  4. [1~2를 이력조회 화면에서도 확인] → [기대 결과: 결재현황과 동일하게 나오며, 그 사이
     `api_maptable` 데이터가 바뀌었다면 이력조회에서도 최신 값 기준으로 다시 계산되어 보인다
     (스냅샷이 아니라 실시간 조회이므로).]

### 기능 개선 (2026-09-14 — 상세보기 MAP 정보: '변경 있음'으로 값을 입력한 경우에만 지도 편차·예외 구역 숫자를 빨갛게 강조)

- **요청**: `PagedDetailView.tsx` "MAP 정보" 탭에서 지도 편차 변경/예외 구역 변경 칩의 실제
  입력값이 라벨과 같은 톤이라 눈에 띄지 않는다는 피드백 → 숫자 값(X/Y 좌표 `um`, 예외 구역
  `mm`)만 진한 색 + 굵게 강조해 한눈에 들어오도록 개선. 다른 모든 필드는 변경하지 않는다.
- **강조 조건(중요)**: 처음엔 "값 문자열에 숫자가 있으면 무조건 강조"로 구현했다가, 예외
  구역이 `'변경 없음'`으로 선택됐는데도 잔여 `ea_value`(예: 기본값)가 문자열에 그대로 붙어
  같이 강조되는 문제가 발견돼 조건을 수정했다. **회차 간 값이 달라졌는지(`changed`, 빨간
  테두리·"이력 확인" 버튼 조건)와는 무관하게**, 지도 편차는 `detail.map_change !==
  MAP_NO_CHANGE`(비C가문) 또는 C가문 리전(값이 `'변경 있음'`인 리전만 애초에 숫자를 생성함),
  예외 구역은 `detail.ea_change !== MAP_NO_CHANGE`일 때만 숫자를 강조한다 — 즉 **"변경
  있음"을 선택하고 값을 입력한 경우에만** 강조되고, "변경 없음"에 값이 남아 있어도 강조되지
  않는다.
- **구현**: 신규 정규식 상수 `NUMERIC_VALUE_PATTERN`(`/\d+(?:\.\d+)?(?:um|mm)/g`)과 헬퍼
  `renderWithHighlightedNumbers()`를 모듈 최상단에 추가. `Chip` 컴포넌트에 선택적 prop
  `highlightNumbers?: boolean`를 추가해 true일 때만 값 문자열에서 숫자+단위 토큰을 찾아
  `<span style={{ color: '#dc3545', fontWeight: 800 }}>`(X표시 삭제 안내 문구·변경 이력
  테두리와 동일한 빨강)로 감싼다. 지도 편차(`request.map`)·예외 구역(`request.ea_change`) 두
  `Chip` 호출부에서 위 조건으로 계산한 `mapHighlight`/`eaHighlight`를 `highlightNumbers`로
  넘기고, 그 외 `Chip` 사용처는 전혀 건드리지 않았다.
- **범위 밖(의도적으로 유지)**: CLONE/EXISTING처럼 `PlaceholderChip`("없음")으로 표시되는
  잠긴 값, `changed`(빨간 테두리 + "이력 확인" 버튼) 로직·`buildMapValue`/`buildEaValue`의
  값 생성 로직 자체는 손대지 않았다. 이력 확인 모달(`FieldHistoryModal`)의 회차별 비교 표는
  이번 변경 범위 밖이라 숫자 강조가 적용되지 않는다.
- **영향 파일**: `frontend/src/components/PagedDetailView.tsx` (1개 파일).
- **검증**: `npx tsc --noEmit` — 신규 에러 0(기존 4건은 이번 변경 파일과 무관한 `Set` es5
  순회 3건 + `GuidePage.tsx` i18n strict 키 1건, 변경 전후 동일하게 존재). `CI=true npx
  react-scripts test --watchAll=false` — **11 suites / 290건 전부 통과**(신규 테스트는 추가
  하지 않았다 — 기존 회귀 테스트가 이번 변경으로 깨지지 않는지만 확인). 백엔드 코드는
  변경하지 않아 백엔드 테스트는 실행하지 않았다.
- **수동 검증 시나리오**:
  1. [예외 구역이 `'변경 있음'`으로 선택되고 값이 입력된 요청서 상세 화면 → "MAP 정보" 탭
     이동] → [예외 구역 변경 칩 확인] → [기대 결과: `0.5mm` 같은 숫자+단위만 빨간 굵은
     글씨(`#dc3545`)로 보이고, "변경: 변경 있음" 등 나머지 텍스트는 기존 색 그대로.]
  2. [예외 구역이 `'변경 없음'`으로 선택됐는데 값 칸에 잔여 숫자가 남아 있는 문서] →
     [기대 결과: 숫자가 강조되지 않고 기존 검정 텍스트로만 보여야 한다 — 강조돼 보이면
     버그(이번 수정의 핵심 확인 포인트).]
  3. [지도 편차가 C가문(리전별)이고 상판은 '변경 없음', 하판은 '변경 있음'+값 입력인 문서]
     → [기대 결과: 상판 줄은 숫자가 없어 강조 대상 자체가 없고, 하판 줄의 `X:`/`Y:` 값만
     빨갛게 강조돼야 한다.]
  4. [이전 회차 대비 값이 바뀐 재상신 문서에서 같은 두 칩 확인] → [기대 결과: 숫자 강조와
     별개로 빨간 테두리 + "이력 확인" 버튼이 그대로 뜨고, 버튼을 누르면 회차별 비교 모달이
     정상적으로 열려야 한다(모달 안 표 값 자체는 숫자 강조 없이 기존 그대로).]
  5. [MAP 목적이 CLONE/EXISTING인 문서에서 같은 탭 확인] → [기대 결과: 지도 편차·예외 구역
     칩이 지금처럼 회색 "없음"(`PlaceholderChip`)으로 보이고 숫자 강조는 나타나지 않는다.]

### 기능 추가 (2026-09-02 — MAP 정보: 원본 위치·원본 제품 참고 정보(AAA1~3) 읽기 전용 표시)

- **요청**: MAP 목적이 `CLONE`(차용)·`EXISTING`(기등록)이고 원본 위치·원본 제품(`source_line`/
  `source_partid`)이 모두 선택됐을 때, 그 조합에 해당하는 `MapName`(`api_mapname`, DCQ 동기화
  캐시) 캐시의 참고 정보(`AAA1`/`AAA2`/`AAA3` — 실제 명칭 미확정, 임시 이름) 3개를 원본 위치/
  원본 제품 블록 바로 아래에 **읽기 전용**으로 보여준다. **작성 화면 참고용일 뿐**이라 상신
  데이터(`RequestDocument`)에는 포함하지 않고, 결재상세·이력조회(`PagedDetailView`)에도
  노출하지 않는다.
- **백엔드**: `backend/api/views.py` `form_options_map_info(line, partid)` 신규 GET 뷰 —
  `LINE_TO_LINEID_MAP`으로 `lineid` 변환 후 `MapName`에서 `partid`가 선택된 8자리 코드와
  정확히 같거나 그 코드로 시작(`코드_`)하는 첫 번째 행을 찾아 `AAA1`/`AAA2`/`AAA3`를 반환한다
  (매칭 없으면 전부 `null`). 같은 코드에 여러 행이 매칭되면 `id` 기준 첫 번째 행만 사용한다 —
  실제 데이터로 이 가정이 맞는지는 확인하지 못했다. `backend/api/urls.py`에
  `form-options/map-info/` 경로 추가.
- **프론트엔드**:
  - `types/index.ts`: `MapInfo` 타입(`AAA1`/`AAA2`/`AAA3`: `string | null`) 신규.
  - `api/client.ts`: `formOptionsAPI.getMapInfo(line, partid)` 추가.
  - `index.tsx`: `[detail.map_type, detail.source_line, detail.source_partid]` 변경 시
    `getMapInfo` 호출하는 신규 useEffect(`mapInfo`/`mapInfoLoading` 상태, 기존 옵션 조회들과
    동일한 `optionReqSeq` 시퀀스 가드로 stale 응답 방지). CLONE/EXISTING이 아니거나 원본
    위치/제품 중 하나라도 비어 있으면 `mapInfo`를 `null`로 되돌린다. `detail`(폼 상태)에는
    저장하지 않는다 — 상신 데이터와 무관한 조회 전용 값이기 때문.
  - `StepMap.tsx`: 원본 위치/원본 제품 블록 바로 아래, 원본 위치·원본 제품이 모두 선택됐을
    때만 3칸 읽기 전용 카드 노출. 값이 없으면 `-`, 조회 중이면 `...` 표시.
- **i18n**: `request.ox`="AAA1", `request.oy`="AAA2", `request.sr`="AAA3" (ko/en 동시 추가).
  키 이름(`ox`/`oy`/`sr`)과 화면 표시 문구("AAA1"/"AAA2"/"AAA3")는 각각 AAA1→ox, AAA2→oy,
  AAA3→sr 순서로 대응하며, 백엔드 필드명(`AAA1`~`AAA3`)이 실제 명칭으로 확정되면 이 표시
  문구만 갱신하면 된다(키 이름은 그대로 유지).
- **영향 파일**: `backend/api/views.py`, `backend/api/urls.py`, `frontend/src/types/index.ts`,
  `frontend/src/api/client.ts`, `frontend/src/pages/RequestPage/index.tsx`,
  `frontend/src/pages/RequestPage/components/StepMap.tsx`, `frontend/src/locales/ko.json`,
  `frontend/src/locales/en.json`.

### 기능 추가 (2026-08-25 — MAP 정보: C가문 Yes 옆에 'PY 적용 여부' O/X 드롭다운 추가)

- **요청**: Only C가문 제품(`only_prodc`)이 `Yes`일 때 나오는 항목 중 하나로 **PY 적용 여부**
  (O/X 드롭다운)를 신설. `Only C가문 제품` 셀렉트 **바로 오른쪽**에 배치하고, C가문 Yes면
  **MAP 목적이 CLONE/EXISTING(잠금 상태)이어도** 항상 필수 선택이어야 한다.
- **신규 필드**: `py_apply: '' | 'O' | 'X'` (`DetailFormState`). `in_apply`(IN 적용 여부)와
  동일한 네이밍 관례. `RequestDocument.additional_notes` 는 `detail` 객체를 JSON 문자열로
  그대로 저장하는 구조라(`backend/api/models.py`) **백엔드 변경(마이그레이션 포함)은 없다.**
- **구현**:
  - `StepMap.tsx`: `Only C가문 제품` 셀렉트를 감싸던 컨테이너를 flex-row 로 바꾸고, `isProdc`
    (Yes)일 때만 같은 행 오른쪽에 `py_apply` 드롭다운 노출. 옵션 텍스트는 C가문 Yes/No 와
    동일하게 번역 없이 `O`/`X` 리터럴, 미선택 기본 옵션은 기존 `request.select_placeholder`
    재사용. **다른 C가문 하위 입력(`prodcLocked`)과 달리 `disabled` 를 걸지 않아** CLONE/
    EXISTING 에서도 계속 선택 가능.
  - `index.tsx` `validate()` step2: `only_prodc==='Yes' && !py_apply` 면 필수 에러 — Final
    필수 규칙과 같은 자리(`!isMapRegistered` 블록 **밖**)에 둬서 CLONE/EXISTING 에서도 검증된다.
  - `only_prodc` 를 초기값으로 되돌리는 4곳(`handleOnlyProdcChange` No 분기,
    `handleMapTypeChangeConfirm`, 투어 `map-reset` 케이스, `mapInfoDefaults()`
    — 원래 5곳이었으나 `handleReset` 은 2026-10-04 MAP 초기화 버튼 삭제로 함께 제거됐다)
    모두에 `py_apply` 초기화를 함께 추가 — No 로 되돌리거나 MAP 목적을 바꾸면 값이 사라지고
    다음 Yes 전환 때 다시 선택해야 한다.
  - `PagedDetailView.tsx`(결재상세/이력조회 공용): `prodc_status` 값 박스 옆에 `py_apply` 값
    박스 추가(C가문 Yes일 때만, CLONE/EXISTING 이라도 실값 표시 — 잠기지 않는 항목이므로 다른
    세부 정보처럼 "없음" 처리하지 않음). `buildProdcItems`(변경 이력 diff 그룹)·
    `prodcChanged` 변경 감지 목록에도 포함해, 값이 바뀌면 이력 확인 배지·회차별 비교 팝업에
    자동으로 뜬다. 이력조회 페이지도 같은 컴포넌트를 공유하므로 별도 수정 없이 반영된다.
  - `detailExport.ts`(엑셀 다운로드 "MAP 정보" 시트): `only_prodc` 행 바로 아래에 `py_apply`
    행 추가, CLONE/EXISTING 이라도 실값 그대로 내보낸다.
  - `constants.ts`: `INITIAL_DETAIL.py_apply=''`, `mapInfoDefaults()`에 포함.
  - `locales/{ko,en}.json`: `request.py_apply` 키 동시 추가("PY 적용 여부" / "PY Apply Status").
- **영향 파일**: `frontend/src/types/index.ts`, `frontend/src/pages/RequestPage/constants.ts`,
  `frontend/src/pages/RequestPage/components/StepMap.tsx`, `frontend/src/pages/RequestPage/index.tsx`,
  `frontend/src/components/PagedDetailView.tsx`, `frontend/src/utils/detailExport.ts`,
  `frontend/src/locales/ko.json`, `frontend/src/locales/en.json`.
- **검증**: `npx tsc --noEmit` — 신규 에러 0(기존 7건과 동일, 전부 무관한 `Set` es5 순회·
  `GuidePage.tsx` i18n strict 키). `CI=true npx react-scripts test --watchAll=false` —
  **9 suites / 256건 전부 통과**(신규 테스트는 추가하지 않음 — 기존 회귀 테스트가 이번 변경으로
  깨지지 않는지만 확인). 백엔드는 변경 사항이 없지만 CLAUDE.md §1-1 절차로 `manage.py test api`
  실행 — **333건 전부 통과**.
- **수동 검증 시나리오**:
  1. [`/request` → 새 문서 → 라인·조합법·제품 이름·조리법 입력 → STEP2(MAP 정보) 진입 → MAP
     목적 `NEW` 선택 → `Only C가문 제품` 을 `Yes` 로 전환] → [기대 결과: `Only C가문 제품`
     셀렉트 바로 오른쪽에 `PY 적용 여부` 드롭다운이 나타나고 "선택하세요" 미선택 상태다.]
  2. [`PY 적용 여부` 를 선택하지 않은 채 "다음" 클릭] → [기대 결과: 다음 단계로 못 넘어가고
     `PY 적용 여부` 아래 "필수 선택 항목입니다" 오류가 뜬다.]
  3. [`PY 적용 여부` 를 `O` 로 선택 후 "다음" 클릭] → [기대 결과: 오류 없이 다음 단계로 진행.]
  4. [새 문서에서 MAP 목적 `CLONE`(또는 `EXISTING`) 선택 → 원본 정보 입력 → `Only C가문 제품`
     을 `Yes` 로 전환] → [기대 결과: 제품 해당 위치·상/중/하판 라인 등 다른 C가문 하위 입력은
     회색으로 잠기지만(`disabled`), `PY 적용 여부` 는 계속 선택 가능하고 여전히 필수다 — 미선택
     상태로 상신 시도하면 2번과 동일하게 막힌다.]
  5. [2·4에서 `Only C가문 제품` 을 다시 `No` 로 되돌리기] → [기대 결과: `PY 적용 여부` 드롭다운이
     사라지고 값도 초기화된다. 다시 `Yes` 로 켜면 미선택 상태로 돌아와 재선택해야 한다.]
  6. [3·4에서 상신까지 완료 → 결재 현황에서 해당 문서 상세보기 열람] → [기대 결과: MAP 정보
     블록에 `Only C가문 제품` 값 박스 옆에 `PY 적용 여부` 값 박스가 나란히 보인다(NEW/CLONE/
     EXISTING 모두 실값 그대로).]
  7. [6의 문서가 반려된 뒤, 재상신 편집에서 `PY 적용 여부` 를 다른 값으로 바꿔 재상신 → 결재
     현황에서 다시 상세보기 열람] → [기대 결과: C가문 정보 박스에 빨간 테두리 + "이력 확인"
     배지가 뜨고, 클릭 시 팝업 표에 `PY 적용 여부` 행이 회차별 값과 함께 표시된다. 이력조회
     페이지에서도 회차 탭을 넘기면 그 시점의 `PY 적용 여부` 값이 보인다.]
  8. [6의 상세보기에서 엑셀 다운로드 실행 → 받은 파일의 "MAP 정보" 시트 확인] → [기대 결과:
     `Only C가문 제품` 행 바로 아래(또는 옆)에 `PY 적용 여부` 행이 실값과 함께 들어있다.]
- **잠재 주의사항**:
  - 전체 가이드 투어(`useStepGuideTour.ts`, `Step2CfamilyDemo.tsx`)와 신규 `GuideBadge` 물음표
    가이드는 이번 범위에서 의도적으로 건드리지 않았다 — 투어 데모 애니메이션에는 `PY 적용 여부`
    선택 장면이 없다.
  - `scripts/approval_cases/` 케이스 러너가 상신하는 payload 에는 `py_apply` 를 채우지 않는다.
    백엔드가 이 필드를 강제하지 않아(프론트 `validate()` 만의 검증) 러너는 그대로 동작하지만,
    "C가문 Yes" 케이스로 만들어지는 문서 데이터가 새 필드 기준으로는 비어 있다.
  - 이번 변경 이전에 이미 저장된 C가문 Yes 문서는 `py_apply` 값이 없다(`undefined`). 상세뷰·
    이력조회는 빈 값을 그대로 보여줄 뿐 에러를 내지 않으며, 그 문서를 반려 후 재상신 편집으로
    열면 새 필수 규칙에 걸려 `PY 적용 여부`를 새로 선택해야 다음 단계로 진행된다(기존 Final
    필수 규칙 도입 때와 동일한 성격의 소급 동작).

### 기능 개선 (2026-08-25 — ADI CD 변경전/변경후 표: 스크롤 동기화)

- **요청**: 참조 요청서 Merge 표(`BeforeAfterPanel.tsx`)는 변경전·변경후를 한 행 안에 나란히 그려
  1:1 매칭이 항상 보이는데, ADI CD 변경전/변경후 표(`AdiCdPanel.tsx`)는 독립된 표 2개
  (`.adi-cd-pane-scroll`, 각각 `max-height: 320px; overflow: auto`)라 한쪽만 스크롤되면 반대쪽과
  행이 어긋나 보였다.
- **검토한 대안**: ① Merge 표처럼 표 1개로 합치기(행 안에 변경전/변경후 칸을 나란히 배치) vs
  ② 표 2개를 유지하고 스크롤만 동기화. 사용자와 상의해 **②**로 결정 — 좌우 표 각각의 붙여넣기·
  컬럼 매핑 등 셀 단위 동작을 그대로 유지하기 위함.
- **구현**(`AdiCdPanel.tsx`): 두 `.adi-cd-pane-scroll` div에 `useRef`를 달고 `onScroll` 핸들러로
  한쪽의 `scrollTop`을 반대쪽에 그대로 반영한다. `isSyncingRef` 플래그로 스크롤 이벤트가 서로를
  재귀 호출하는 것을 막았다. 행 높이는 두 표 모두 `<input>` 셀이라(줄바꿈 없이 넘치는 텍스트는
  스크롤 처리) 내용 길이로 행 높이가 달라질 일이 없어 별도 CSS 조정은 필요 없었다.
- **영향 파일**: `frontend/src/pages/RequestPage/components/AdiCdPanel.tsx`,
  `frontend/src/pages/RequestPage/adiCdUnregisteredAndVs.test.tsx`.
- **테스트**: `npx react-scripts test --watchAll=false` — 9 suites / **257건 전부 통과**
  (신규 1건: 한쪽 pane에 `scrollTop`을 설정하고 `scroll` 이벤트를 발생시키면 반대쪽 `scrollTop`도
  같아지는지 확인). `npx tsc --noEmit` 은 변경 전과 동일하게 7건(전부 무관한 기존 에러, 신규 0).
- **수동 검증 시나리오**:
  1. [`/request` → 라인·조합법·제품·조리법 입력 → 요청 목적 'ADI CD 변경' 선택 → '행 추가' 버튼을
     여러 번 눌러 표에 스크롤이 생길 만큼 행을 늘림] → [변경전 표(왼쪽)를 마우스 휠로 스크롤] →
     [기대 결과: 변경후 표(오른쪽)도 같은 위치로 함께 스크롤되어, 같은 인덱스의 행이 항상 나란히
     보인다.]
  2. [반대로 변경후 표를 스크롤] → [기대 결과: 변경전 표도 같이 움직인다(양방향 동기화).]

### 버그 수정 (2026-08-24 — ADI CD 변경전/변경후 표: 완전히 빈 행이 상신을 막지 않던 문제)

- **버그**: `validateAdiCdRows`(`helpers.ts`)가 STEP_ID/STEP_DESC 가 **둘 다 빈 행**이면서
  **미등록 체크가 안 된 행**을 검증에서 통째로 건너뛰고 있었다(`incompleteIds`·`validCount`
  어디에도 안 잡힘). 표 일부 행만 채우고 나머지(기본 템플릿 5행 포함)를 빈 채로 두면 그 행이
  없는 셈 치고 상신이 그대로 통과됐다 — 미등록 체크를 해야만 "그 STEP 은 없다"는 뜻이 되는데,
  체크 없이도 같은 효과를 내버린 것.
- **수정**: 미등록이 아니면서 두 칸이 모두 빈 행을 이제 **불완전 행**으로 잡는다(한쪽만 채운
  행과 동일 취급) — `validateAdiCdRows`가 이 판정을 그대로 하므로, 이를 재사용하는 셀
  하이라이트(`AdiCdPanel.tsx`)와 상신 게이트(`index.tsx` `addAdiCdGateError`)는 수정 없이
  같은 값을 본다. 미등록 체크된 행은 종전대로 유효 1건으로 집계되며 이 검사에서 제외된다 —
  빈 행을 상신하려면 반드시 미등록을 체크해야 한다.
- **영향 파일**: `frontend/src/pages/RequestPage/helpers.ts`(`validateAdiCdRows`),
  `frontend/src/pages/RequestPage/helpers.test.ts`, `frontend/src/pages/RequestPage/adiCdUnregisteredAndVs.test.tsx`.
- **테스트**: `npx react-scripts test --watchAll=false` — 9 suites / **256건 전부 통과**
  (기존 251건 + 신규 5건: 완전 빈 행이 불완전으로 잡히는 것, 미등록이면 유효로 잡히는 것).
  `npx tsc --noEmit` 은 이번 변경 전과 동일하게 7건(전부 이 변경과 무관한 기존 에러, 신규 0).
- **수동 검증 시나리오**:
  1. [`/request` → 라인·조합법·제품 이름·조리법 입력 → 요청 목적 'ADI CD 변경' 선택] → [기대
     결과: 변경전/변경후 표에 기본 빈 행 5개씩 뜬다.]
  2. [변경전 표 1행에 STEP_ID·STEP_DESC 를 채우고, 2~5행은 그대로 빈 채로 두고 상신 버튼 클릭]
     → [기대 결과: 상신이 **막히고** 2~5행 입력칸에 빨간 오류 테두리(`adi-cd-cell-error`)가
     표시된다 — 종전에는 이 상태로 상신이 그대로 됐었다.]
  3. [같은 상태에서 2~5행의 '미등록' 체크박스를 각각 켜기] → [기대 결과: 오류 테두리가 사라지고
     그 행이 "미등록" 한 칸으로 바뀐다. 변경후 표도 동일하게 처리한 뒤 상신 버튼 클릭하면 정상
     상신된다.]

### 기능 개선 (2026-08-21 — ADI CD 카드: 상세보기 위치 이동 + 노출 조건 좁힘)

- **요청**: 결재 현황/이력에서 "상세 정보" 탭을 볼 때, "동일 변경 적용 대상"·"ADI CD 변경" 두 카드를
  "기본 정보" 카드 바로 아래로 옮긴다(기존엔 흐름도·BEFORE/AFTER 비교 카드보다도 아래, "특이사항"
  바로 위에 있어 한참 스크롤해야 보였다). 또한 노출 조건을 "저장값이 있으면"에서 **요청 목적이
  'ADI CD 변경'일 때만**으로 좁힌다.
- **위치 이동**(`PagedDetailView.tsx`): 두 카드를 "기본 정보"(`approval.section_basic`) 카드
  닫는 태그 직후, "상세 정보"(`approval.section_detail`) 카드보다 앞으로 옮겼다. 흐름도·BEFORE/AFTER
  비교·특이사항 카드는 그대로 아래에 남는다.
- **노출 조건 좁힘**: 기존 `(detail.adi_cd_extra_targets ?? []).length > 0` /
  `(adi_cd_before·after 에 값이 있으면)` 조건에 `isAdiCdChange &&`를 추가했다(이미 선언돼 있던
  `const isAdiCdChange = detail.request_purpose === 'ADI CD 변경'`를 재사용 — 새 변수·import 불필요).
  과거(2026-08-04~19) '기타 목적 > ADI CD 변경'으로 저장돼 `adi_cd_before/after`에 값이 남아 있는
  레거시 문서는 `request_purpose`가 'ADI CD 변경'이 아니므로 이제 이 두 카드가 뜨지 않는다 —
  **저장값 자체는 손대지 않았다**(표시 조건만 바뀜, 마이그레이션 없음).
- **영향 파일**: `frontend/src/components/PagedDetailView.tsx`. 백엔드·마이그레이션 변경 없음.
- **검증(2026-08-21 실행)**: `npx tsc --noEmit` — 작업 전/후 모두 7개(신규 0). `npx eslint
  PagedDetailView.tsx` — 0건(작업 전/후 동일). `CI=true npx react-scripts test --watchAll=false` —
  9 suites / **254건 전부 통과**(이 파일은 기존에도 전용 테스트가 없어 신규/변경 테스트는 추가하지
  않았다 — tsc/eslint + 아래 수동 시나리오로 검증).
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [결재 현황 또는 이력 → 'ADI CD 변경'으로 상신된 문서 클릭 → '상세 정보' 탭] → [기대 결과:
     "기본 정보" 카드 바로 다음에 "동일 변경 적용 대상"(추가 대상이 1개 이상일 때만) 카드, 그 다음
     "ADI CD 변경"(변경전/변경후 STEP 표) 카드가 순서대로 보인다. 그 아래에 "상세 정보" 카드가
     이어진다.]
  2. [같은 화면에서 '신규'/'차용' 등 ADI CD 변경이 아닌 문서 클릭] → [기대 결과: "기본 정보" 카드
     바로 다음에 ADI CD 관련 카드가 전혀 없이 바로 "상세 정보" 카드로 이어진다.]
  3. [(있다면) 2026-08-04~19 사이 '기타 목적 > ADI CD 변경'으로 저장된 레거시 문서 클릭] → [기대
     결과: 이제 ADI CD 카드 자체가 뜨지 않는다(과거엔 값이 남아 있으면 떴었음) — 기타 목적 칩과
     결재 경로는 기존과 동일하게 보인다.]
- **잠재 주의사항**: 위 3번 레거시 케이스는 저장값을 지우지 않았으므로, 필요하면 언제든 조건을
  되돌려 다시 노출시킬 수 있다(정보가 유실된 것이 아니라 화면에서만 감춘 것).

### 기능 개선 (2026-08-21 — ADI CD '동일 변경 적용 대상' 표: 크기 축소 + 입력 방식 변경)

- **요청**: 바로 앞 항목("ADI CD 변경: '동일 변경 적용 대상' 표")으로 만든 UI가 사용해 보니 별로였다는
  피드백. ① 작성 화면·상세보기 표 모두 폭을 지금의 약 1/3로 줄인다. ② 지금은 "추가" 버튼이 빈 행을
  만들고 그 행 안에서 편집하는 방식인데, 제품 이름/조리법을 **상시 노출되는 입력칸**에 채운 뒤
  "추가"를 눌러야 표에 반영되는 방식으로 바꾼다. ③ 이미 구현돼 있던 중복 조합 검사를 상신 게이트가
  아니라 **"추가" 버튼을 눌렀을 때**로 옮겨, 그 자리에서 막는다.
- **크기 축소**(`global.css`, 너비만 축소하기로 결정): 작성 화면 `.adi-cd-targets-panel`에
  `max-width: 33%` 추가, 표 폰트·padding도 함께 줄임(0.82rem→0.78rem, padding 4~6px→3~5px) —
  폭만 줄이면 안이 헐렁해 보이기 때문. 상세보기(`PagedDetailView.tsx`)도 같은 방식으로 래퍼 div에
  `max-width: 33%` + 전용 클래스 `.adi-cd-targets-detail-table`로 공용 `.table`(12~16px padding)의
  padding·폰트만 좁혀 덮어썼다(다른 곳에서 쓰는 `.table` 자체는 건드리지 않음).
- **입력 방식 변경**(`AdiCdTargetsPanel.tsx` 전면 재작성): 표 안 행의 `AutocompleteInput` 편집을
  없애고 읽기 전용 텍스트 + 삭제 버튼만 남겼다. 표 아래에 상시 노출 입력칸 2개(제품 이름/조리법) +
  "추가" 버튼(`onAdd`)을 새로 뒀다 — 두 칸이 모두 채워져야 버튼이 활성화된다(`canAdd`). 제품 이름을
  바꾸면 조리법 입력칸은 여전히 비운다(기존 규칙 유지, 대상만 "행"에서 "입력칸(draft)"로 옮김).
- **상태 재구성**(`index.tsx`): 행 id로 키하던 `adiCdTargetProcessIdOptions: Record<string, string[]>`를
  단일 draft 상태(`adiCdTargetDraft: { partid_selection, process_id }`)와 그 조리법 옵션 배열
  하나(`adiCdTargetDraftProcessIdOptions: string[]`)로 교체했다 — 입력칸이 하나뿐이라 행별 캐시가
  필요 없어졌다. `handleAdiCdTargetChange`(행 편집)는 제거하고 `handleAdiCdTargetDraftChange`(입력칸
  편집)로 대체했다.
- **추가 시점 검증**(`handleAdiCdTargetAdd` 재작성): 클릭 시 ① 두 칸이 안 채워졌으면
  `adi_cd_targets_incomplete` 토스트로 막고(버튼이 비활성화라 정상 흐름에선 거의 안 뜨지만, 방어
  차원) ② `validateAdiCdTargets(1행, [...기존 추가 행, draft])`로 중복을 검사해 겹치면
  `adi_cd_targets_duplicate` 토스트로 막는다(표에 반영 안 됨, 입력칸 값은 그대로 남아 고쳐서 재시도
  가능). 통과하면 `adi_cd_extra_targets`에 새 행을 추가하고 입력칸을 비운다. 이 두 검사는 **이미
  §바로 앞 항목에서 구현돼 있던 것**(`validateAdiCdTargets`)을 상신 게이트 대신 이 시점에서 먼저
  호출하도록 옮긴 것이다.
- **상신 게이트는 안전망으로 격하**(`addAdiCdGateError`): "추가" 시점에 이미 완전성·중복을 막으므로
  정상 흐름에서는 걸릴 일이 없다 — 다른 이유로 상태가 어긋난 경우를 대비한 이중 방어로만 남긴다
  (변경전/변경후 행 수 동일 검사와 같은 성격).
- **draft 초기화 지점 추가**: 라인/조합법 변경, ADI CD 변경 진입/해제 시 `adi_cd_extra_targets`를
  비우던 기존 지점 4곳에 `adiCdTargetDraft`도 함께 비우는 코드를 추가했다(입력칸이 컴포넌트 state가
  아니라 `detail`과 분리된 별도 state라 자동으로 같이 비워지지 않기 때문).
- **영향 파일**: `frontend/src/pages/RequestPage/components/AdiCdTargetsPanel.tsx`,
  `frontend/src/pages/RequestPage/index.tsx`, `frontend/src/pages/RequestPage/helpers.ts`
  (`validateAdiCdTargets`의 `extras` 매개변수 타입을 `AdiCdTarget[]`에서
  `Array<{partid_selection,process_id}>`로 완화 — draft 값에는 `id`가 없어서), `PagedDetailView.tsx`,
  `frontend/src/styles/global.css`, `adiCdUnregisteredAndVs.test.tsx`. i18n 문구는 새로 만들지
  않고 기존 `adi_cd_targets_incomplete`/`adi_cd_targets_duplicate` 키를 그대로 재사용했다(토스트로
  쓰기에도 문구가 자연스러워 신규 키를 만들지 않음). 백엔드·마이그레이션 변경 없음.
- **검증(2026-08-21 실행)**: `npx tsc --noEmit` — 작업 전/후 모두 7개(신규 0). `npx eslint`(핵심
  소스 파일) — 작업 전/후 모두 5건(경고만, 신규 0). `adiCdUnregisteredAndVs.test.tsx` 단독 —
  125건(직전 127건보다 오히려 줄었다 — 행 편집용 `querySelectorAll` 호출 일부가 재사용 가능한 헬퍼
  함수로 정리됨). `CI=true npx react-scripts test --watchAll=false` — 9 suites / **254건 전부
  통과**(기존 4건을 새 흐름에 맞게 고치고, 신규 3건: 추가 버튼 비활성화 조건, 1행과 겹칠 때 추가
  차단, 이미 추가한 행과 겹칠 때 추가 차단).
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [`/request` → ADI CD 변경 선택] → [기대 결과: "동일 변경 적용 대상" 표 폭이 이전보다 눈에 띄게
     좁아져 있다(대략 1/3). 표 아래 제품 이름/조리법 입력칸 2개와 "추가" 버튼이 항상 보인다. 아직
     아무것도 안 채웠으면 "추가" 버튼이 비활성화(흐리게)돼 있다.]
  2. [제품 이름 입력 → 조리법 입력 → "추가" 클릭] → [기대 결과: 표 2행에 방금 입력한 값이 읽기
     전용으로 추가되고, 입력칸 2개는 다시 비워진다.]
  3. [제품 이름만 다시 입력한 뒤(조리법은 비운 채) 제품 이름을 또 바꿔봄] → [기대 결과: 조리법
     입력칸이 자동으로 비워진다. "추가"는 여전히 비활성 상태.]
  4. [1행(위쪽 필드)과 완전히 같은 제품 이름/조리법을 입력칸에 채운 뒤 "추가" 클릭] → [기대 결과:
     "동일한 제품 이름·조리법 조합이 있습니다" 토스트가 뜨고, 표에는 반영되지 않는다(입력값은 그대로
     남는다).]
  5. [이미 표에 추가된 행과 같은 값을 다시 입력해 "추가" 클릭] → [기대 결과: 4번과 동일하게 토스트로
     막힌다.]
  6. [추가된 행의 삭제(✕) 버튼 클릭] → [기대 결과: 그 행만 표에서 사라진다(1행은 그대로).]
  7. [결재 현황/이력에서 저장한 문서 상세 → "동일 변경 적용 대상" 카드] → [기대 결과: 표 폭이
     이전보다 좁게(약 1/3) 보인다.]
- **잠재 주의사항**:
  - 입력칸에 값을 채운 상태에서(아직 "추가"를 누르지 않은 채) 다른 요청 목적으로 전환하거나 라인·
    조합법을 바꾸면, 그 입력값은 확인 모달 없이 조용히 사라진다(아직 `detail`에 반영되지 않은
    화면 전용 상태라서다). 이미 "추가"로 표에 반영된 행은 기존과 동일하게 확인 모달 대상이다.

### 기능 추가 (2026-08-21 — ADI CD 변경: '동일 변경 적용 대상' 표)

- **요청**: 'ADI CD 변경'을 눌렀을 때 이미 선택한 라인/조합법은 그대로 두고, 제품 이름·조리법
  조합을 여러 개 추가로 고를 수 있게 한다(같은 STEP 변경을 여러 제품에 함께 적용). 1행은 위쪽
  필드에서 이미 고른 제품 이름/조리법이 그대로 들어가고, 2행부터 추가 선택한 값이 들어간다. 표
  제목은 "동일 변경 적용 대상". 표는 ADI CD 변경 선택 시 항상(1행부터) 보이고, 행 추가/삭제는
  하나씩(전체 삭제 없음), 제품 이름+조리법 조합이 겹치면 상신 시 오류. 문서 제목은 대상이
  여러 개면 `(+N)` 배지만 붙이고(전체 나열 안 함), 결재 로직에는 영향 없음.
- **타입/저장**(`types/index.ts`, `constants.ts`): `AdiCdTarget { id, partid_selection, process_id }`
  신설. `DetailFormState.adi_cd_extra_targets: AdiCdTarget[]`는 **2행부터의 값만** 저장한다(1행은
  기존 `partid_selection`/`process_id` 필드를 그대로 읽으므로 중복 저장하지 않는다). 팩토리
  `makeAdiCdTarget()`, `INITIAL_DETAIL.adi_cd_extra_targets = []`.
- **검증**(`helpers.ts` 신규 `validateAdiCdTargets(first, extras)`, 순수 함수): 추가 행 중 제품
  이름·조리법 한쪽만 채운 행이 있으면 `hasIncomplete`. 1행을 포함해 전체 조합이 완전히 같은 게
  둘 이상이면 `hasDuplicate`(미완성 행은 중복 판정에서 제외 — 불완전 오류가 이미 따로 뜬다).
  `index.tsx`의 `addAdiCdGateError`가 이 함수 결과로 `errors.adi_cd_extra_targets`를 채운다(상신
  시에만 걸린다 — 임시저장은 종전처럼 그대로 저장).
- **화면**(`components/AdiCdTargetsPanel.tsx` 신설, `Step1.tsx`): ADI CD 변경전/변경후 표 바로 위에
  배치. 1행(`firstPartidSelection`/`firstProcessId`)은 읽기 전용 셀, 2행부터는
  `AutocompleteInput` 두 칸(제품 이름/조리법) + 삭제 버튼, 표 아래 "+ 추가" 버튼 하나.
- **옵션 연계**(`index.tsx`): 제품 이름 옵션은 이미 라인+조합법 기준으로 로드된 위쪽 `productOptions`를
  그대로 재사용한다(재조회 없음). 조리법 옵션은 `bb_entries`와 동일한 패턴으로 행마다
  독립적으로 fetch한다(신규 state `adiCdTargetProcessIdOptions: Record<string, string[]>`, 신규
  effect가 `formOptionsAPI.getProcessId(detail.line, row.partid_selection)`를 행 id로 키해 호출).
  **제품 이름을 바꾸면 그 행의 조리법은 자동으로 비운다**(`handleAdiCdTargetChange`) — `bb_entries`는
  비우지 않는 관례지만, 이번엔 사용자가 명시적으로 "비우는 쪽"을 선택했다.
- **하위 값 초기화**: 라인 또는 조합법이 바뀌면(제품 이름 옵션 자체가 바뀌므로) `adi_cd_extra_targets`도
  함께 비운다(기존 `partid_selection`/`process_id` 초기화 지점 2곳에 동일하게 추가). ADI CD 변경
  진입 시 빈 배열로 시작(`applyMapOnlyScope`), 해제 시 초기화(`applyLeaveMapOnlyScope`). 해제
  확인 모달 판정(`adiCdHasData`)에도 추가 대상 입력 여부를 포함시켜, 값이 있는데 다른 목적으로
  전환하면 확인 모달이 뜨도록 했다.
- **문서 제목**(`index.tsx` 제목 조립부): `adi_cd_extra_targets.length > 0`이면 제품 이름/조리법
  뒤에 `(+N)` 배지만 붙인다(N = 추가 대상 개수, 전체 조합 나열은 안 함 — 제목이 무한정 길어지는
  것을 피했다). 추가 대상이 없으면 기존 제목과 완전히 동일.
- **상세보기**(`PagedDetailView.tsx` 신규 `AdiCdTargetsTable`): 1행(위쪽 필드값) + 2행부터
  `adi_cd_extra_targets`를 읽기 전용 표로 보여준다. `adi_cd_extra_targets`가 비어 있으면(과거
  문서 포함) 카드 자체를 숨긴다 — 저장 형식에 새 필드만 추가된 것이라 마이그레이션은 필요 없다.
- **영향 파일**: `frontend/src/types/index.ts`, `frontend/src/pages/RequestPage/constants.ts`,
  `helpers.ts`, `helpers.test.ts`, `index.tsx`, `components/Step1.tsx`,
  `components/AdiCdTargetsPanel.tsx`(신규), `adiCdUnregisteredAndVs.test.tsx`,
  `frontend/src/components/PagedDetailView.tsx`, `frontend/src/locales/{ko,en}.json`,
  `frontend/src/styles/global.css`. 백엔드·마이그레이션 변경 없음(`additional_notes` JSON 하위에
  저장되는 값이라 스키마 변경이 필요 없다. 결재 로직도 무변경).
- **검증(2026-08-21 실행)**: `npx tsc --noEmit` — 작업 전/후 모두 7개(신규 0, `git stash` 대조 확인).
  `npx eslint`(핵심 소스 파일, 테스트 파일 제외) — 작업 전/후 모두 5건(경고만, 신규 0).
  `adiCdUnregisteredAndVs.test.tsx` 포함 시 베이스라인 103건 → 작업 후 127건, 늘어난 24건은 신규
  테스트 4건이 이 파일의 기존 스타일(`container.querySelectorAll` 등 직접 DOM 접근)을 그대로 따른
  것이라 신규 위반이 아니다(앞선 STEPSEQ·행 수 동일 작업 때와 같은 판단). `CI=true npx react-scripts
  test --watchAll=false` — 9 suites / **251건 전부 통과**(신규 11건: `validateAdiCdTargets` 단위
  테스트 7건 + 화면 동작 4건 — 1행 읽기전용 표시, 행 추가+저장, 제품 이름 변경 시 조리법 비움,
  행 삭제).
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [`/request` → 라인·조합법·제품 이름·조리법 입력 → 요청 목적 'ADI CD 변경' 선택] → [기대 결과:
     ADI CD 변경전/변경후 표 위에 "동일 변경 적용 대상" 표가 뜬다. 1행에 방금 입력한 제품
     이름/조리법이 읽기 전용으로 보인다.]
  2. ["+ 추가" 클릭 → 2행 제품 이름에 다른 값 입력 → 조리법에 값 입력] → [기대 결과: 2행이 편집
     가능한 입력칸으로 추가되고, 값을 채울 수 있다.]
  3. [2행 제품 이름을 다시 다른 값으로 변경] → [기대 결과: 2행의 조리법 입력칸이 자동으로
     비워진다.]
  4. [2행 제품 이름만 채우고 조리법은 비운 채 '📤 상신' 클릭] → [기대 결과: 오류 토스트와 함께
     표 아래 오류 문구가 뜨고 상신이 진행되지 않는다.]
  5. [2행을 1행과 완전히 같은 제품 이름·조리법으로 채운 뒤 상신] → [기대 결과: "동일한 제품
     이름·조리법 조합이 있습니다" 오류가 뜬다.]
  6. [2행을 올바르게 채운 뒤 상신 완료] → [기대 결과: 문서 제목 끝(조리법 뒤)에 `(+1)` 배지가
     붙는다. 결재 현황에서 그 문서 상세 → "동일 변경 적용 대상" 카드에 1·2행이 모두 보인다.]
  7. [행 삭제 버튼으로 2행 삭제] → [기대 결과: 표에 1행(읽기 전용)만 남는다.]
  8. [라인 또는 조합법을 다시 변경] → [기대 결과: 추가해 둔 행들이 모두 사라지고 표가 1행으로
     돌아간다(제품 이름 옵션 자체가 바뀌므로).]
- **잠재 주의사항**:
  - 이 기능 도입 전 저장된 문서는 `adi_cd_extra_targets` 필드 자체가 없다 — 상세보기에서 카드가
    자동으로 숨겨지고(빈 배열로 백필), 저장값 마이그레이션은 하지 않는다.
  - 문서 제목의 `(+N)`은 추가 대상의 **개수**만 나타낸다. 실제로 어떤 제품/조리법 조합인지는
    상세보기의 "동일 변경 적용 대상" 카드에서만 확인할 수 있다.

### 기능 개선 (2026-08-20 — ADI CD 변경 표: 변경전/변경후 행 수 항상 동일)

- **요청**: ADI CD 표는 변경전/변경후 행 수가 항상 같아야 한다(같은 인덱스끼리 짝을 이뤄야 전/후가
  무조건 비교되기 때문). 동기화 방식은 **동시 조작**(추가/삭제 조작 자체가 항상 양쪽에 함께 일어남 —
  상신 시점 검증만으로는 부족)으로, 기존 "전체 삭제"(변경후 전체를 지우는) 기능은 **완전히 제거**하고
  필요하면 행 단위 삭제로 대신한다.
- **짝 맞춤 헬퍼**(`helpers.ts` 신규 `balanceAdiCdRows(before, after)`): 두 배열 길이가 다르면 짧은
  쪽 끝에 `makeAdiCdStep()` 빈 행을 채워 길이를 맞추는 순수 함수. 이미 같은 길이면 인자를 그대로
  반환한다(참조 동일성 보존 — `React` 재계산·테스트 `toBe` 양쪽에 필요).
- **행 추가 통합**(`index.tsx` `handleAdiCdAddRow`, `AdiCdPanel.tsx`): 표마다 따로 있던 "+ 행 추가"
  버튼 2개를 1개로 합쳐 `adi_cd_before`/`adi_cd_after` 양쪽에 동시에 빈 행을 추가한다.
- **행 삭제 동기화 + 확인 모달**(`index.tsx` `handleAdiCdRemoveRow`/`removeAdiCdRowAt`/
  `adiCdRowIsMeaningful`/신규 state `adiCdRemoveConfirm`): 삭제는 항상 같은 인덱스의 두 행을 함께
  지운다. 반대쪽 같은 행에 잃어버릴 값(`unregistered` 이거나 `step_id`/`step_desc` 중 하나라도 채움)이
  있으면 확인 모달(`request.adi_cd_remove_row_title`/`_msg`)을 띄운 뒤 확인해야 지우고, 없으면 바로
  양쪽에서 지운다.
- **붙여넣기도 짝을 맞춘다**(`index.tsx` `commitAdiCdRows`): 붙여넣은 쪽 표를 갱신한 뒤
  `balanceAdiCdRows`를 호출해 반대쪽 끝에 빈 행을 채워 길이를 다시 맞춘다.
- **전체 삭제 기능 제거**(`constants.ts`, `types/index.ts`, `index.tsx`, `AdiCdPanel.tsx`): 저장
  필드 `adi_cd_delete_all`·`INITIAL_DETAIL.adi_cd_delete_all`·`handleAdiCdToggleDeleteAll`·"전체
  삭제" 체크박스와 안내문(`adi_cd_delete_all`/`adi_cd_delete_all_note` i18n 키 포함)을 모두 제거했다.
  `addAdiCdGateError`의 AFTER 검사도 더 이상 `!detail.adi_cd_delete_all` 조건 없이 항상 돈다.
  안전망으로 게이트에 행 개수 불일치 검사(`request.adi_cd_gate_length_mismatch`)를 추가했다 — 정상
  흐름(추가/삭제/붙여넣기가 항상 양쪽을 맞춤)에서는 걸릴 일이 없지만, 아래 잠재 주의사항의 레거시
  문서 로드 경로를 대비한 이중 방어다.
- **레거시 문서 로드 시 짝 맞춤**(`index.tsx` 문서 로드부): 이 규칙 도입 전 저장된 문서는 두 표 길이가
  다를 수 있어, 불러올 때 `balanceAdiCdRows`로 짧은 쪽을 채워 화면에 짝을 맞춰 보여준다.
- **읽기 전용 상세보기**(`PagedDetailView.tsx` `AdiCdStepsTable`): 기존엔 각 표를 독립적으로 필터링해
  빈 행을 걸러냈는데(짝이 어긋날 수 있었다), 이제 `balanceAdiCdRows`로 짝을 맞춘 뒤
  `isRowUsed(before[i], after[i])`를 **인덱스 쌍으로 함께 평가**해 두 표에 같은 인덱스 집합을
  적용한다(화면 표시용 필터일 뿐 저장값은 건드리지 않음). 섹션 노출 조건에도 `unregistered` 여부를
  추가했다 — 전체 삭제가 없어져 모든 행이 미등록으로만 표시되는 문서도 이 카드가 뜨게 하기 위함.
- **영향 파일**: `frontend/src/pages/RequestPage/helpers.ts`, `helpers.test.ts`, `constants.ts`,
  `index.tsx`, `components/AdiCdPanel.tsx`, `components/Step1.tsx`, `draftRoundTrip.test.tsx`,
  `adiCdUnregisteredAndVs.test.tsx`, `frontend/src/components/PagedDetailView.tsx`,
  `frontend/src/types/index.ts`, `frontend/src/locales/{ko,en}.json`. 백엔드·마이그레이션 변경 없음
  (저장 형식은 그대로 `AdiCdStep[]` 두 배열 — `adi_cd_delete_all` 필드만 앞으로 저장하지 않는다).
- **검증(2026-08-20 실행)**: `npx tsc --noEmit` — 작업 전/후 모두 7개(신규 0, `git stash` 대조 확인).
  `npx eslint`(핵심 소스 파일, 테스트 파일 제외) — 작업 전/후 모두 19건(14 error/5 warning, 신규 0).
  `adiCdUnregisteredAndVs.test.tsx` 포함 시 베이스라인 86건 → 작업 후 122건, 늘어난 36건은 신규 테스트
  3건이 이 파일의 기존 스타일(`container.querySelectorAll`+`act` 래핑)을 그대로 따른 것이라 신규
  위반이 아니다(앞선 STEPSEQ 작업 때와 같은 판단). `CI=true npx react-scripts test --watchAll=false` —
  9 suites 전부 통과(신규 3건: 행 추가 버튼 통합 확인, 반대쪽이 빈 행일 때 확인 없이 즉시 삭제, 반대쪽에
  값이 있을 때 확인 모달 후 삭제). `helpers.test.ts`에 `balanceAdiCdRows` 단위 테스트 4건 추가(길이
  같으면 참조 동일 반환 `toBe`, before/after 각각 더 길 때 패딩 값·`genId()` 고유성 확인).
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [`/request` → 요청 목적 'ADI CD 변경' 선택] → [기대 결과: 변경전/변경후 표 아래에 "+ 행 추가"
     버튼이 하나만 보인다(표마다 따로 있던 버튼 없음). "전체 삭제" 체크박스는 더 이상 없다.]
  2. ["+ 행 추가" 클릭] → [기대 결과: 변경전/변경후 표 양쪽에 동시에 빈 행이 하나씩 늘어난다.]
  3. [변경후 표 임의 행에만 값을 채운 뒤, 변경전 표의 같은 행 삭제(휴지통) 버튼 클릭] → [기대 결과:
     확인 모달("행 삭제 — 반대쪽 표의 같은 행에 입력한 값이 함께 삭제됩니다")이 뜬다. 확인을 누르면
     그 인덱스의 행이 변경전/변경후 양쪽에서 함께 사라진다.]
  4. [양쪽 다 비어 있는 행의 삭제 버튼 클릭] → [기대 결과: 확인 모달 없이 바로 그 행이 양쪽에서
     사라진다.]
  5. [변경전 표에 엑셀에서 여러 행을 붙여넣어 변경후보다 행 수가 늘어나게 함] → [기대 결과: 붙여넣기
     직후 변경후 표 끝에 빈 행이 자동으로 채워져 두 표의 행 수가 다시 같아진다.]
  6. [행 수가 다르게 저장된 과거 문서(2026-08-04~19 사이 작성분)를 불러오기] → [기대 결과: 짧은 쪽
     끝에 빈 행이 채워져 화면에서는 두 표 행 수가 같게 보인다. 결재 현황/이력 상세보기에서도 동일하게
     짝이 맞춰 표시된다.]
- **잠재 주의사항**:
  - 행 수 불일치 상신 게이트(`request.adi_cd_gate_length_mismatch`)는 정상 UI 조작으로는 도달할 수
    없는 안전망이다 — 만약 이 오류가 실제로 뜬다면 UI 동기화 로직에 새 우회 경로가 생겼다는 신호이므로
    원인을 봐야 한다.
  - 과거(2026-08-04~19)에 저장된 행 수 불일치 문서는 **저장값 자체를 마이그레이션하지 않는다** —
    화면(작성/상세보기)에서만 짧은 쪽을 채워 보여준다. 그 문서를 열어 아무 것도 바꾸지 않고 다시
    임시저장/상신하면, 그 시점부터 저장값도 짝이 맞은 상태로 갱신된다(`setDetail` 이 화면 표시용 값을
    그대로 상태로 갖고 있으므로).

### 기능 개선 (2026-08-20 — ADI CD 변경 표: 컬럼명·붙여넣기 동작 개선)

- **요청**: ① 컬럼명을 STEP_ID/STEP_DESC → STEPSEQ/STEP 설명으로(J-layer 필터 UI와 용어 통일).
  ② 2열 붙여넣기는 헤더 인식 여부와 무관하게 컬럼 매핑 모달 없이 즉시 적용. ③ 컬럼 매핑 모달의
  미리보기가 3행까지만 보이던 것을 전체(스크롤)로. ④ 붙여넣은 행 중 두 칸이 모두 빈 행은 드롭하지
  않고 '미등록' 행으로 자동 등록(한쪽만 빈 행은 미등록 처리하지 않고 값 그대로 채운다). ⑤ 붙여넣기가
  항상 표 전체를 교체하던 것을, 포커스된 행부터 붙여넣은 행 개수만큼만 덮어쓰도록(엑셀과 동일한 방식).
- **컬럼명**(`constants.ts`): `ADI_CD_STEP_ID_LABEL`/`ADI_CD_STEP_DESC_LABEL` 값을 `'STEPSEQ'`/
  `'STEP 설명'`으로 변경. 헤더 자동인식(`detectAdiCdHeader`)·컬럼매핑 모달 드롭다운·표 헤더는 이
  상수를 그대로 쓰므로 자동 반영. 하드코딩돼 있던 곳(`PagedDetailView.tsx`의 상세보기 표, `ko/en.json`의
  안내문구 3곳)도 함께 바꿨다 — 안 바꾸면 결재자 화면과 붙여넣기 안내가 옛 이름을 계속 보여준다.
- **2열 붙여넣기 즉시 적용**(`helpers.ts` `decideAdiCdPaste`): `needsModal` 판정에서 `!header` 조건을
  뺐다(`columnCount > 2`만 남음). 헤더가 인식되면 그 행만 건너뛰고, 인식되지 않으면 1열=STEPSEQ·
  2열=STEP 설명으로 전체를 데이터로 본다(`index.tsx` `handleAdiCdPasteRaw`가 이 매핑 fallback을 만든다).
- **미리보기 전체 표시**(`AdiCdColumnMapModal.tsx`): `PREVIEW_ROWS = 3` 제한 제거, 컨테이너에
  `max-height: 50vh` + 세로 스크롤 추가(500행까지 붙여넣을 수 있어 무제한 표시는 모달을 무한정
  늘려버린다).
- **두 칸 다 빈 행 → 미등록 자동 등록**(`helpers.ts` `buildAdiCdRows`): 기존엔 두 값이 모두 빈 행을
  드롭했는데, 이제 `{ step_id: '', step_desc: '', unregistered: true }` 행으로 만든다(기존 수동
  '미등록' 체크박스와 완전히 같은 상태 — 렌더링·검증 로직은 이미 `unregistered` 를 그대로 지원하므로
  추가 변경이 필요 없었다). 앞뒤 완전 빈 행은 `parseClipboardTable` 이 이미 걷어내므로, 여기 남는
  빈 행은 표 중간에 있던 의도적인 빈 자리만 해당한다. **한쪽만 빈 행은 미등록으로 바꾸지 않는다** —
  처음엔 한쪽만 빈 행도 미등록으로 자동 표시(값은 살려둔 채)하는 방향으로 설계했으나, 사용자가
  "그건 아니고 빈칸을 그대로 채워 넣기만 하면 된다"고 정정해 최종적으로는 두 칸 다 빈 경우만
  해당한다(불완전 행 검증은 종전과 동일하게 유지).
- **행 단위 붙여넣기**(`AdiCdPanel.tsx`, `index.tsx`): 각 `<tr>`에 `data-row-id`를 부여하고,
  `onPaste` 핸들러가 `e.target.closest('tr')`로 포커스돼 있던 행의 id를 찾아 `onPasteRaw(side, raw,
  startRowId)`로 전달한다. `handleAdiCdPasteRaw`가 이 id를 현재 표의 인덱스로 환산해(`adiCdStartIndex`)
  `adiCdMapModal`/`adiCdPendingApply` 상태에 `startIndex`로 함께 보관한다. `commitAdiCdRows`는
  전체 교체 대신 `[...존재.slice(0, startIndex), ...붙여넣은행, ...존재.slice(startIndex + 붙여넣은행.length)]`
  로 딱 그 범위만 덮어쓴다 — 그 앞뒤 기존 행은 그대로 남는다. `requestAdiCdApply`의 "겹쳐쓰기 확인"
  모달도 표 전체가 아니라 **붙여넣는 범위 안에 값이 있을 때만** 뜨도록 판정을 좁혔다(i18n
  `request.adi_cd_replace_title`/`_msg` 문구도 "전체 교체"에서 "값 겹쳐쓰기"로 수정).
- **영향 파일**: `frontend/src/pages/RequestPage/constants.ts`, `helpers.ts`, `helpers.test.ts`,
  `index.tsx`, `components/AdiCdPanel.tsx`, `components/AdiCdColumnMapModal.tsx`,
  `adiCdUnregisteredAndVs.test.tsx`, `frontend/src/components/PagedDetailView.tsx`,
  `frontend/src/types/index.ts`(주석), `frontend/src/locales/{ko,en}.json`. 백엔드·마이그레이션
  변경 없음(표시·파싱 로직만 바뀌고 저장 형식은 그대로 `AdiCdStep[]`).
- **검증(2026-08-20 실행)**: `npx tsc --noEmit` — 작업 전/후 모두 7개(신규 0, `git stash` 대조 확인).
  `npx eslint`(수정한 소스 파일) — 작업 전/후 모두 경고 5건(신규 0). 테스트 파일의
  `testing-library/*` 규칙 위반은 이 파일에 이미 50건 있던 기존 스타일(기존 테스트 전부가
  `container.querySelectorAll` + `act` 래핑을 쓴다)을 신규 테스트 3건도 그대로 따른 것이라 신규
  위반이 아니다(베이스라인 50건 → 작업 후 67건, 늘어난 17건은 전부 신규 테스트 3건 몫).
  `CI=true npx react-scripts test --watchAll=false` — 9 suites / **233건 전부 통과**(신규 3건:
  2열 즉시적용+행단위 덮어쓰기, 두 칸 다 빈 행→미등록 자동등록). `helpers.test.ts`에도
  `buildAdiCdRows`/`decideAdiCdPaste` 신규·수정 케이스 반영.
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [`/request` → 요청 목적 'ADI CD 변경' → 변경전 표 헤더 확인] → [기대 결과: `STEPSEQ`/`STEP 설명`
     으로 보인다(예전 `STEP_ID`/`STEP_DESC` 아님).]
  2. [엑셀에서 2열(헤더 없이 값만) 복사 → 표에 Ctrl+V] → [기대 결과: 컬럼 매핑 모달 없이 바로
     반영된다.]
  3. [엑셀에서 3열 이상 복사 → 붙여넣기] → [기대 결과: 컬럼 매핑 모달이 뜨고, 미리보기에 붙여넣은
     행이 전부(3행 넘게) 보이며 스크롤된다.]
  4. [엑셀에서 `A/X`, `(빈칸)/(빈칸)`, `C/Z` 3행을 복사해 붙여넣기] → [기대 결과: 1·3행은 정상,
     2행만 회색 '미등록'으로 표시되고 체크박스가 켜져 있다.]
  5. [표 2행 칸을 클릭한 뒤 엑셀에서 2행짜리 값을 붙여넣기] → [기대 결과: 1행은 그대로, 2행부터
     붙여넣은 값으로 바뀌고, 필요하면 표가 자동으로 늘어난다. 그 범위에 이미 값이 있었으면
     "값 겹쳐쓰기" 확인 모달이 뜬다.]
- **잠재 주의사항**:
  - 과거 문서(2026-08-04~19)에 저장된 ADI CD 표는 컬럼명이 화면에 표시될 때만 새 이름으로
    보이고, 저장된 값(`step_id`/`step_desc` 필드명) 자체는 바뀌지 않는다 — 마이그레이션 불필요.
  - 두 칸 다 빈 행 자동 미등록 규칙은 `parseClipboardTable`이 앞뒤 완전 빈 행을 이미 제거한
    뒤에 적용되므로, 붙여넣기 범위의 맨 위/맨 아래에 있던 빈 줄은 애초에 반영되지 않는다(중간에
    있는 빈 줄만 대상).

### 기능 변경 (2026-08-20 — '기타 목적 > ADI CD 변경'을 '요청 목적 > ADI CD 변경'으로 승격 + MAP 정보까지 생략)

- **요청**: ADI CD 변경을 기타 목적에서 요청 목적으로 승격(`MAP 삭제`와 `기타` 사이). ADI CD 변경을
  선택하면 기타 목적 자체를 선택할 수 없게 하고, Only MAP과 동일하게 Jayer/Oayer 정보를 없앨 수
  있도록 하며, 추가로 MAP 정보도 필요 없으므로 모두 없앨 수 있게 한다. 결과적으로 STEP1의 ADI CD
  변경전/변경후 표만 필수로 채운 뒤 바로 상신한다. 결재 경로는 기존 일반 경로에서 R·O 단계만 뺀다
  (PL 상신 → PL 검토 → P·J만 병렬 진행).
- **요청 목적 승격**(`constants.ts`): `OPTION_REQUEST_PURPOSE`에 `'ADI CD 변경'`을 `'MAP 삭제'`와
  `'기타'` 사이에 추가. `OPTION_OTHER_PURPOSE`에서 제거. 상수명도 `OTHER_PURPOSE_ADI_CD` →
  `ADI_CD_CHANGE_PURPOSE`로 변경(값은 그대로 `'ADI CD 변경'` — 과거 문서의 `other_purpose` 배열에
  남아 있는 값과 문자열은 같으므로 기존 데이터는 손대지 않는다. 마이그레이션 없음).
- **MAP 정보까지 초기화**(`constants.ts` 신규 `mapInfoDefaults()`, `index.tsx`): StepMap(2단계)이
  소유한 모든 필드(`map_type`부터 `final_entries`까지 — `map_change`/`ea_change`/`only_prodc`/
  `prodc_*`/`mshot_*`/`inter*`/Map Option류 등)를 `INITIAL_DETAIL` 값으로 되돌리는 순수 함수를
  신설했다. 기존 `applyMapOnlyScope`(Only MAP·MAP 삭제 진입 시 Step1 부가항목·J/O/Bb를 비우던
  함수)를 확장해, `'ADI CD 변경'` 진입 시 이 함수 결과를 함께 병합하고 ADI CD 표에 빈 5행 템플릿을
  깐다. StepMap 자체가 렌더되지 않으므로(아래) 진입 시 한 번만 초기화하면 이후 사용자가 그 값을
  바꿀 방법이 없다.
- **STEP1에서 바로 상신**(`index.tsx`): `isAdiCdChange` 파생값 신설. `lastStep`을
  `isAdiCdChange ? 1 : (isMapOnlyScope ? STEP_MAP_INFO : STEP_LAST)`로 확장해 STEP2~5(MAP 정보
  포함)를 전부 인디케이터 잠금 대상으로 돌렸다. `disabledSteps` 계산도 `lastStep` 하나로 일반화
  (기존엔 Only MAP 전용 2단계 하한이 하드코딩돼 있었다). `validate(lastStep)`이 자동으로 STEP1
  블록만 돌게 되므로, 거기 이미 있던 `addAdiCdGateError`(유효 행 1개↑·불완전 행 0개·STEP_ID
  중복 0개, BEFORE/AFTER 독립 검사, 2026-08-04 기능 참조)만 검사 대상이 된다 — 판정 기준 자체는
  가져오지 않은 채(다른 기타 목적과 함께 선택할 수 있었던 시절과 동일) 게이트 호출부만 그대로 둔다.
- **기타 목적 전체 잠금**: Step1 prop `isOnlyMap`(부가 입력 잠금 플래그, 이름은 그대로지만
  실제로는 Only MAP·MAP 삭제·ADI CD 변경 세 목적을 모두 아우른다)에 `isMapOnlyScope || isAdiCdChange`
  값을 넘기도록 확장했다. Step1.tsx 자체는 무변경 — 기존 `otherPurposeDisabled`/`disableOptional`
  로직이 이미 이 플래그 하나로 기타 목적 버튼 전체를 잠그므로(연구소 제품 예외도 `isLabProductAllowed`가
  별도 raw `isOnlyMap`을 쓰기 때문에 ADI CD에서는 그 예외도 함께 잠긴다) 추가 분기 없이 그대로
  재사용된다. 다만 기타 목적 버튼 배열에서 ADI CD 항목이 빠졌으므로 `Step1.tsx`의 버튼 onClick
  특수분기(`val === OTHER_PURPOSE_ADI_CD`)와 관련 props(`isAdiCdSelected` 진입/해제용
  `handleSelectAdiCdPurpose`/`handleLeaveAdiCd`)는 제거했다 — 진입/해제는 이제
  `handleRequestPurposeSelect`(요청 목적 버튼 클릭)가 전담한다.
- **진입/해제 확인 모달 통합**(`index.tsx`): 기존 `adiCdLeaveConfirm`(기타 목적 해제 전용 모달)을
  제거하고, Only MAP·MAP 삭제가 쓰던 `onlyMapConfirm` 모달을 재사용한다. 진입 시
  `mapOnlyScopeHasData() || mapInfoHasData()`(신규 — MAP 정보 필드가 기본값과 다르면 참)가 지울
  값이 있는지 판정하고, 해제 시에는 기존 `adiCdHasData()`(변경전/변경후 표에 값이 있는지)를 그대로
  재사용한다. i18n `request.adi_cd_request_purpose_confirm_title`/`_msg` 신설, 해제 문구는 기존
  `request.adi_cd_leave_title`/`_msg`를 그대로 재사용(문구가 "진입"이 아니라 "해제" 상황에도
  자연스럽게 맞아 신규 키를 만들지 않았다).
- **문서 제목**: 기존 `${line}(${purpose})_MAP(${map_type})_...` 조립에서, ADI CD 변경은
  `map_type` 자체가 없으므로(항상 빈 문자열) `_MAP(${map_type})` 구간을 통째로 뺀
  `${line}(${purpose})_${process_selection}_${partid_selection}_${process_id}_요청서_${dateStr}`
  형식을 쓴다.
- **결재 경로**(`backend/api/models.py`, `views.py`, `mailer.py`): `RequestDocument.ADI_CD_CHANGE_PURPOSE`
  상수 + `is_adi_cd_change()` 메서드 신설. `_open_stage_after_pl`에 분기를 추가해 PL 전원 합의
  직후 R 을 만들지 않고 신규 헬퍼 `_create_adi_cd_parallel`이 P·J 만 병렬 생성한다(`MAP 삭제`의
  `_create_map_delete_edit_parallel`과 같은 패턴, R·O 만 빠짐). 최종 승인 판정
  (`approve_step` → 신규 `_adi_cd_all_approved`)은 P·J 두 단계 모두 완료일 때만 승인 — 일반
  경로의 판정이 `O` 존재를 전제해 그대로 두면 P·J가 다 끝나도 `under_review`에 멈춘다. E(MASK)·
  후결자(RA)는 별도 예외 처리 없이도 만들어지지 않는다(Jayer가 비어 있어 `has_ppid_plel()`이
  자연히 False, `other_purpose`가 비어 있어 `requires_post_approver()`도 자연히 False). 메일
  '결재 경로' 카드용 `mailer.ROUTE_AGENTS_ADI_CD = ('SA','P','PV','Q','QV','J')`도 추가했다 — 없으면
  `route_agents_for()`가 일반 경로 기본값으로 떨어져 R·O·E·RA가 "예정"으로 잘못 표시된다.
  상세: `docs/APPROVAL.md` Case Q.
- **상세보기**(`PagedDetailView.tsx`): `isAdiCdChange`(`detail.request_purpose` 기준) 파생값
  신설. MAP 정보 탭(`showMap`)을 ADI CD 변경 문서에서는 아예 감춘다 — `map_change`/`ea_change`
  등은 기본값이 빈 문자열이 아닌 `'변경 없음'` 류라, 탭을 그대로 두면 StepMap을 방문한 적 없는데도
  실제로 채운 것처럼 보인다(map_type만 빈 문자열이라 개별 필드 가드로는 못 막는다). 결재 단계
  그리드에서 R·O·RA를 `해당없음`으로 표시(Only MAP의 P/J/O/E, MAP 삭제의 RA와 같은 패턴).
- **가이드 투어**: `?embed=tour` 워크스루의 `'adi-demo'` 커맨드가 `other_purpose`가 아니라
  `request_purpose`를 `'ADI CD 변경'`으로 바꾸도록 변경했고, `'purpose-reset'`이
  `makeTourDetail().request_purpose`(`'신규'`)로 되돌리도록 확장했다(다음 커맨드 흐름과의 정합).
  하이라이트 투어(`useStepGuideTour.ts`, STEP1 `s1g4` 그룹)도 같은 방식으로 바꿨는데, 이쪽은
  그룹 진입마다 `onRestoreBase()`가 스냅샷을 먼저 되돌리므로(`StepGuideTour.tsx`) 다른 그룹에
  영향이 없다 — 별도 리셋 로직이 필요 없다.
- **영향 파일**: `frontend/src/pages/RequestPage/constants.ts`, `index.tsx`,
  `components/Step1.tsx`, `useStepGuideTour.ts`, `frontend/src/components/PagedDetailView.tsx`,
  `frontend/src/locales/{ko,en}.json`, `backend/api/models.py`, `backend/api/views.py`,
  `backend/api/mailer.py`, `docs/REQUEST.md`, `docs/APPROVAL.md`. 마이그레이션 없음(둘 다
  `additional_notes` JSON 하위에 저장되는 값이라 스키마 변경이 필요 없다).
- **검증(2026-08-20 실행)**:
  - `npx tsc --noEmit` — 작업 전/후 모두 7개(신규 0). 전부 pre-existing `Set` es5 순회(6) +
    `GuidePage.tsx` i18n strict 키(1). `git stash`로 실제 베이스라인과 대조해 확인.
  - `CI=true npx react-scripts test --watchAll=false` — 9 suites / **230건 전부 통과**(기존
    `adiCdUnregisteredAndVs.test.tsx`의 ADI CD 진입 흐름 포함, 회귀 없음).
  - 백엔드(§1.1 절차, sqlite): `manage.py test api` — **328건 전부 통과**(회귀 없음).
  - **재현 테스트**(§1.2 절차, `$SP/stubs/verify_adi_cd.py`, `backend/api/tests.py` 오염 없음):
    실제 API로 상신 → PL 합의 → PL 합의 직후 그 회차에 `P`/`J`만 생성되고 `R`/`O`가 없음을 확인 →
    P·J 각각 담당자 합의 → 최종 상태가 `approved`로 바뀌고 `R`/`O`/`E`/`RA` 모두 미생성임을 확인.
    3건 전부 통과.
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [`/request` → 새 문서 → 라인·조합법·제품·조리법 입력 → 요청 목적 버튼 확인] → [기대 결과:
     `Only MAP`/`MAP 삭제` 다음, `기타` 앞에 `ADI CD 변경` 버튼이 있다.]
  2. [`ADI CD 변경` 클릭] → [기대 결과: 확인 모달(값이 있었다면) 후 기타 목적 버튼 전부(연구소
     제품 포함)가 흐리게 비활성화된다. 화면 하단에 ADI CD 변경전/변경후 표(빈 5행)가 뜨고, 상단
     단계 인디케이터에서 2~5단계(MAP 정보~Backbone)가 모두 흐리게 잠긴다.]
  3. [변경전 표에 STEP_ID/STEP_DESC 1행 이상, 변경후도 1행 이상 채운 뒤 하단 버튼 확인] →
     [기대 결과: '다음 →' 없이 바로 '📤 상신' 버튼이 보인다. 클릭 시 STEP1 basic 필드 + ADI CD
     게이트만 검증하고 바로 상신 모달로 진행한다(지정 PL은 기존과 동일하게 필요).]
  4. [상신 완료 후 결재 현황에서 그 문서 상세 → '결재 경로' 탭] → [기대 결과: PL 다음 줄에 바로
     담당자(P)·JOB(J) 행이 오고, RFG(R)·OVL(O)는 `해당없음`으로 표시된다. MAP 정보 탭 자체가
     탭 목록에 없다.]
  5. [PL 역할 계정으로 로그인 → 지정 PL 합의] → [기대 결과: 그 즉시 P·J 담당자에게 결재 요청
     메일이 가고(RFG 메일 없음), 결재 경로 카드에도 RFG/OVL이 뜨지 않는다.]
  6. [P 담당자 계정으로 P 단계 검토중 선점 → 합의, J 담당자 계정으로 J 단계 검토중 선점 → 합의] →
     [기대 결과: 두 단계가 모두 끝나면 문서 상태가 바로 `승인됨`으로 바뀐다(RFG·OVL·MASK·후결자
     대기 없이).]
  7. [`ADI CD 변경` 선택 후 다시 다른 요청 목적(예: `신규`)으로 전환] → [기대 결과: 표에 값이
     있었다면 확인 모달(`ADI CD 변경 해제`)이 뜨고, 확인하면 표가 초기화되며 다른 요청 목적의
     일반 화면(MAP 정보~Backbone 단계 포함)으로 돌아간다.]
- **잠재 주의사항**:
  - 과거(2026-08-04~2026-08-19 사이)에 '기타 목적 > ADI CD 변경'으로 저장된 문서는 `other_purpose`
    배열에 값이 그대로 남아 있다 — 마이그레이션하지 않기로 결정했으므로(사용자 확인), 그 문서들은
    상세보기에서 여전히 기타 목적 칩으로만 표시되고 결재 경로도 예전 그대로(생성 당시의 일반/기타
    목적 조합 경로)다. 이 변경은 **새로 작성하는 문서부터만** 적용된다.
  - `docs/APPROVAL_CASES_VALIDATION.md`의 결재 경우의 수 목록·`scripts/approval_cases/` 케이스
    러너는 이번 변경으로 갱신하지 않았다 — 원격 세션이라 개발환경(AUTH_MODE=dev)이 없어 실제로
    상신·결재까지 진행하는 케이스 러너(§1.4)를 돌릴 수 없었다. 실행하지 못했다는 사실을 그대로
    적는다 — 다음에 개발환경이 있는 세션에서 그룹을 추가하고 `--group`로 이 경로만 돌려 확인이
    필요하다.

### 기능 추가 (2026-08-19 — 변경전/변경후 표: AFTER 연결 행이 비활성/기등록이면 배지로 표시)

- **요청**: 참조 요청서 Merge로 표가 채워진 뒤, Merge로 새로 추가된(`미등록 → L3` 같은) layer가
  사실 불필요하거나 이미 등록돼 있던 것으로 드러날 수 있다. 이때 작성자가 J-layer/O-layer 표에서
  그 행을 **비활성화**하거나 **`기등록`으로 변경**하면, STEP1의 변경전/변경후 표(`BeforeAfterPanel`)
  에서도 AFTER 쪽에 "비활성화" 표시가 남도록 한다. 나중에 다시 필요해져서 **비활성화를 해제**하거나
  **`신규`로 되돌리면** 그 표시도 함께 사라져야 한다.
- **판정 대상**: `kind`(added/changed/deleted)와 무관하게, pair 의 AFTER 가 **실제 J/O-layer 행과
  연결된 모든 pair**에 적용한다(`afterId`가 그 행을 가리키기만 하면 됨. 수기로 추가한 행은 `afterId`
  가 없어 대상이 아니다).
- **구현**: `helpers.ts`에 순수 함수 `isPairAfterInactive(afterId, jayerRows, oayerRows)` 신설 —
  `afterId`(`${table}_${row.id}` 형식)로 실제 행을 찾아 `disabled || new_or_copy === '기등록'`이면
  `true`. 저장값(`pair.after` 스냅샷)은 건드리지 않고, **매 렌더마다 지금 실제 표 상태를 다시
  계산**하는 표시 전용 판정이라 비활성 해제·`신규`로 되돌리는 것도 별도 처리 없이 자동으로
  반영된다. `BeforeAfterPanel`이 새로 `jayerRows`/`oayerRows` props 를 받아 변경전/변경후 표의
  '구분' 열에 배지(`ba_after_inactive`)를 추가로 그린다. `Step1.tsx` → `index.tsx` 순으로 두
  prop 을 그대로 전달만 한다(값 계산 없음, 기존 데이터 흐름 패턴과 동일).
- **적용 범위**: 이번 변경은 **작성 화면(STEP1 `BeforeAfterPanel`)에만** 적용한다. 상신 후 승인자가
  보는 결재 상세보기(`PagedDetailView`)는 이번 범위에 포함하지 않았다 — 그 화면은 상신 시점 스냅샷을
  보여주는 것이 기존 설계이므로, 손대지 않았다.
- **영향 파일**: `frontend/src/pages/RequestPage/helpers.ts`(`isPairAfterInactive`,
  `PairAfterLookupRow`), `frontend/src/pages/RequestPage/helpers.test.ts`(신규 테스트 8건),
  `frontend/src/pages/RequestPage/components/BeforeAfterPanel.tsx`,
  `frontend/src/pages/RequestPage/components/Step1.tsx`, `frontend/src/pages/RequestPage/index.tsx`,
  `frontend/src/locales/{ko,en}.json`(`request.ba_after_inactive`), `frontend/src/styles/global.css`
  (`.ba-badge-inactive`). 백엔드·마이그레이션 변경 없음(표시 전용, 저장 데이터 형식 불변).
- **검증(2026-08-19 실행)**: `npx tsc --noEmit` — 신규 에러 0(기존 7건과 동일).
  `CI=true npx react-scripts test --watchAll=false` — 9 suites / **230건 전부 통과**(신규
  `isPairAfterInactive` 테스트 8건 포함: null/정상/비활성/기등록/복원/O-layer/genId 형식 id/행
  삭제됨, 기존 회귀 없음).
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [`/request` → 참조 요청서로 A를 선택해 Merge 완료(A에 없던 `L3`가 신규로 추가된 상태) →
     STEP1 변경전/변경후 표 확인] → [기대 결과: `미등록 → L3` 행이 "추가" 배지만 달고 있다.]
  2. [STEP3(J-layer) 또는 STEP4(O-layer)로 이동 → `L3` 행 체크 → "선택 비활성화" 클릭 → 다시
     STEP1로 돌아와 변경전/변경후 표 확인] → [기대 결과: `미등록 → L3` 행의 '구분' 열에 "추가"
     배지 옆에 "비활성화" 배지가 추가로 붙는다.]
  3. [STEP3/4에서 `L3` 행의 "요청 기준"을 `기등록`으로 바꿈 → STEP1 확인] → [기대 결과: (비활성화
     해제 여부와 무관하게) "비활성화" 배지가 그대로/새로 붙는다.]
  4. [STEP3/4에서 `L3` 행을 다시 활성화("선택 복원")하고 "요청 기준"을 `신규`로 되돌림 → STEP1
     확인] → [기대 결과: "비활성화" 배지가 사라지고 "추가" 배지만 남는다(1번과 동일한 상태로 복귀).]
  5. [상신 완료 후 결재 현황에서 해당 의뢰서 상세보기 → 변경전/변경후 표 확인] → [기대 결과: 이
     화면은 이번 변경 대상이 아니므로 기존과 동일하게 상신 시점 스냅샷만 보인다(배지 없음).]
- **잠재 주의사항**:
  - 배지는 `pair.afterId`가 가리키는 행을 `jayerRows`/`oayerRows`에서 **매번 다시 찾아서** 판정하므로,
    그 행이 표에서 완전히 삭제되면(비활성화가 아니라 실제 삭제) 연결이 끊겨 배지가 조용히 사라진다
    (에러 없이 `false` 처리) — 의도된 동작이다.
  - `changed`(값이 바뀐) pair 의 AFTER 쪽이 비활성화/기등록으로 바뀌는 경우도 동일하게 배지가 붙는다
    (요청하신 "AFTER가 실제 행과 연결된 모든 pair" 기준 그대로 구현) — `added` 외의 케이스가 실제
    운영에서 자주 나오는지는 별도로 확인하지 않았다.

### 기능 추가 (2026-08-19 — STEP4→STEP5 전환 시 Jayer/Oayer 기준 요청 목적 확인 모달)

- **요청**: Jayer·Oayer 표의 "요청 기준"(`new_or_copy`) 값을 근거로 이 요청서에 실제로 맞는 요청
  목적(신규/차용/신규+차용/기타)을 계산해, STEP4(O-layer)→STEP5(Backbone) 이동 시 현재
  `request_purpose` 값과 다르면 확인 모달로 사용자가 승인한 뒤에만 값을 바꾸도록 함.
- **판정 규칙**(활성 행만 대상, 비활성 행 제외): 신규만 있으면 `신규` / 차용만 있으면 `차용` /
  신규+차용 둘 다 있으면 `신규+차용` / 기등록·layer삭제만 있으면(신규·차용 없음) `기타` / 활성 행이
  아예 없으면 판정 불가로 보고 검사 생략. 신규·차용이 기등록·layer삭제와 섞여 있어도 기등록·
  layer삭제는 무시한다(우선순위: 신규+차용 > 신규/차용 단독 > 기타).
- **구현**:
  - `helpers.ts`: 순수 함수 `computeExpectedRequestPurpose(jayerRows, oayerRows)` 신설(위 규칙,
    반환값은 `OPTION_REQUEST_PURPOSE` 값 문자열 또는 `null`). `helpers.test.ts`에 케이스별 단위테스트
    7건 추가.
  - `index.tsx`: `purposeMismatchConfirm`(계산된 목표 값을 담는 state, `null`=닫힘) 신설.
    `ackedStepGatesRef`에 `purposeMismatch` 키 추가(`startStepMove`/`goToStep` 성공 종료 시 리셋).
    `goToStep`의 `s===4` 관문(기존 `tbvtlv` 관문 다음)에서 계산된 목적이 있고 현재 값과 다르면
    모달을 띄우고 이동을 멈춘다. **'적용' 클릭**(`handlePurposeMismatchApply`) 시에만
    `detail.request_purpose`를 계산값으로 바꾸고, **'취소'/닫기 클릭**(`handlePurposeMismatchClose`)
    시에는 값을 바꾸지 않는다 — 다만 두 경우 모두 STEP5로는 그대로 진행한다(다른 관문과 달리 취소가
    이동을 막지 않음, 사용자 확정 요청 사항). `ConfirmModal`이 onConfirm 직후 항상 onClose 도
    호출하는 특성 때문에, `handlePurposeMismatchClose`는 `ackedStepGatesRef.current.purposeMismatch`
    로 '적용' 처리 뒤의 중복 호출을 걸러낸다.
  - `locales/ko.json`·`en.json`: `request.purpose_mismatch_title` / `purpose_mismatch_body`
    (`{{purpose}}` 보간) / `purpose_mismatch_apply` 동시 추가.
- **영향 파일**: `frontend/src/pages/RequestPage/helpers.ts`, `frontend/src/pages/RequestPage/helpers.test.ts`,
  `frontend/src/pages/RequestPage/index.tsx`, `frontend/src/locales/{ko,en}.json`. 백엔드 변경 없음
  (요청 목적도 기존과 동일하게 `additional_notes` 안에 저장되는 값이라 마이그레이션 불필요).
- **검증(2026-08-19 실행)**: `npx tsc --noEmit` — 신규 에러 0(기존과 동일하게 7건, 전부 무관한
  `Set` es5 순회·`GuidePage.tsx` i18n strict 키). `CI=true npx react-scripts test --watchAll=false`
  — 9 suites / **216건 전부 통과**(신규 `computeExpectedRequestPurpose` 테스트 7건 포함, 기존 회귀 없음).
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [`/request` → 새 문서 → 요청 목적을 `차용`으로 선택하고 STEP1~STEP3까지 작성 → STEP3(J-layer)에서
     행을 추가하고 "요청 기준"을 `신규`로 지정 → STEP4(O-layer)까지 정상 작성 → "다음" 클릭] →
     [기대 결과: STEP5로 넘어가지 않고 "요청 목적을 '신규'로 적용할까요?" 같은 확인 모달이 뜬다.]
  2. [모달에서 "적용" 클릭] → [기대 결과: 모달이 닫히고 STEP5(Backbone)로 이동한다. STEP1로 돌아가
     확인하면 요청 목적이 `신규`로 바뀌어 있다.]
  3. [1번 상태를 재현한 뒤 이번에는 모달에서 "취소"(X) 클릭] → [기대 결과: 모달이 닫히고 **역시
     STEP5로 이동한다**(막히지 않음). STEP1로 돌아가 확인하면 요청 목적은 원래 값(`차용`) 그대로다.]
  4. [J-layer·O-layer에 신규 행과 차용 행을 하나씩 활성 상태로 두고 요청 목적을 `기타`로 선택한 채
     STEP4→STEP5 이동] → [기대 결과: "신규+차용으로 적용할까요?" 모달이 뜬다.]
  5. [J-layer·O-layer 모든 행을 "요청 기준" `기등록`으로만 두고 요청 목적을 `신규`로 선택한 채 이동] →
     [기대 결과: "기타로 적용할까요?" 모달이 뜬다.]
  6. [J-layer·O-layer에 활성 행을 하나도 만들지 않고(모두 비활성 처리 또는 행 없음) 아무 요청 목적으로
     STEP4→STEP5 이동] → [기대 결과: 모달이 뜨지 않고 바로 STEP5로 진행된다(판정 불가 → 검사 생략).]
  7. [요청 목적을 `Only MAP` 또는 `MAP 삭제`로 선택해 STEP2(MAP 정보)까지만 작성 → "다음"/상신 클릭] →
     [기대 결과: 이 관문 자체가 뜨지 않는다(해당 목적은 STEP4까지 오지 않음, 기존 동작과 동일).]
- **잠재 주의사항**:
  - '취소' 시 값이 안 바뀐 채 STEP5로 진행되므로, 사용자가 반복해서 "다음"을 눌러도 데이터를 고치지
    않는 한 이 모달이 STEP4→STEP5 이동마다 매번 다시 뜬다(관문 캐시를 두지 않는 §2.4 원칙과 동일).
    의도된 동작이나, 반복 노출이 불편하다면 별도로 조정이 필요할 수 있다.
  - 신규+기등록처럼 "기등록/layer삭제가 신규·차용과 섞인" 조합은 기등록·layer삭제를 무시하고
    신규/차용 기준으로만 판정한다 — 사용자 요청 문구에 직접 명시되진 않았고 우선순위를 그대로
    확장 적용한 해석이다.

### 기능 개선 (2026-08-19 — 3-way Merge: 이미 확정된(st=X) 기등록 행은 재도장하지 않는다)

- **요청**: 참조 요청서 체인(A→B→C…)에서, 참조문서(ref)의 매칭 행이 **이미 st='X'로 확정된 상태**
  (= 이전 세대에서 이미 '기등록'으로 판정됐던 행)라면, `computeLayerMerge`가 다음 세대(cur)에서
  그 행을 다시 `st='X', new_or_copy='기등록'`으로 강제 재도장하지 말고, cur 표에 있는 **현재 값을
  그대로** 두도록 한다.
- **배경**: 기존에는 참조와 매칭되는 모든 행을 예외 없이 `st: 'X', new_or_copy: '기등록'`으로
  덮어썼다. 그런데 st='X'는 "이전 세대에서 이미 기등록으로 확정됨"을 뜻하므로, 참조 체인이 길어질
  때마다(A→B→C→D...) 이미 확정된 행을 매번 다시 같은 값으로 재도장하는 건 불필요한 데이터 churn이다.
  이제는 **"아직 미확정(st≠X, 즉 신규/차용 상태) → 기등록으로 처음 확정"** 전이만 자동으로 일어나고,
  이미 확정된 행은 손대지 않는다.
- **수정**: `helpers.ts` `computeLayerMerge` — 참조 매칭 판정을 `Set<string>`(`refPresentKeys`)에서
  `Map<string, T>`(`refPresentByKey`)로 바꿔 매칭된 참조 행 자체를 참조할 수 있게 하고, 매칭 시
  `refRow.st === ST_X`이면 cur 행을 그대로 반환(`return r`)하도록 분기를 추가했다. `st !== 'X'`인
  경우(아직 미확정)는 기존과 동일하게 `X`/`기등록`으로 재도장한다. `stats.registered` 카운트는 두
  경우 모두 동일하게 증가한다(참조와 매칭됐다는 사실 자체는 변하지 않으므로).
  - `computeBeforeAfter`(변경전/변경후 diff)는 이번 변경과 무관하다 — diff 비교는 5개 필드
    (`process_id`/`sp`/`sd`/`pp`/`layerid`)만 보고 `st`/`new_or_copy`는 애초에 비교 대상이 아니다.
- **영향 파일**: `frontend/src/pages/RequestPage/helpers.ts`(`computeLayerMerge`),
  `frontend/src/pages/RequestPage/helpers.test.ts`(신규 테스트 2건).
- **검증(2026-08-19 실행)**: `npx tsc --noEmit` — 신규 에러 0(기존 7건과 동일).
  `CI=true npx react-scripts test --watchAll=false` — 9 suites / **215건 전부 통과**(기존
  `computeLayerMerge` 테스트 전부 무회귀 + 신규 2건: "참조 st 가 이미 X면 cur 값 유지" /
  "참조 st 가 아직 X 아니면 기존대로 재도장").
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다):
  1. [문서 B: `기등록` 라벨의 layer가 있는 상태로 상신 완료(즉 J-layer 표에 `st='X', new_or_copy=
     '기등록'`인 행 존재)]
  2. [새 문서 C 작성 → 같은 라인/공정 선택(JOB FILE 자동채움으로 그 layer가 표에 채워짐, 이때 새로
     채워진 행의 초기 `new_or_copy`/`st`는 JOB FILE 응답 기준값) → 참조 요청서에서 B 선택 → Merge
     클릭] → [기대 결과: 그 layer 행이 B와 매칭되어 `기등록` 건수에는 잡히지만(모달 건수 정상),
     Merge 반영 후 표를 보면 그 행의 `new_or_copy`/`st` 값이 **강제로 '기등록'/'X'로 바뀌지 않고
     Merge 직전 값 그대로** 남아 있다.]
  3. [반대로, B에 아직 `신규`(`st='O'`)로 남아있던 layer가 있다면(=아직 한 번도 기등록으로 확정된
     적 없음), C가 그 layer를 참조해 Merge하면 **기존과 동일하게** `기등록`/`X`로 정상 전환된다.]
- **잠재 주의사항**:
  - 참조문서의 매칭 행이 `st='X'`이지만 `new_or_copy`가 `'기등록'`이 아닌 다른 값(예: 데이터
    이상으로 `차용`+`X` 같은 비정상 조합)인 경우도 이번 분기 조건(`refRow.st === ST_X`)에 걸려
    cur 값이 그대로 유지된다 — `st`만 보고 판단하므로 `new_or_copy`와 무관하게 동작한다(요청하신
    조건 그대로 구현). 실제 UI에서는 `기등록`/`layer삭제`가 아닌 한 `st`가 항상 잠금 없이 자유
    입력이라 이런 조합이 실제로 나타나는지는 별도로 확인하지 않았다.

### 버그 수정 (2026-08-19 — 참조 요청서 체인(A→B→C…)에서 이미 확정된 layer삭제가 다음 세대 비교에서 재등장)

- **증상**: 참조 요청서 Merge(`Layer 추가/삭제`·`STEPSEQ 변경`·`Overlay 변경`)로 A를 참조해 B를 상신하면,
  A에만 있던 layer가 B에 `layer삭제`로 정확히 표시된다(변경전/변경후 표). 그런데 이후 **B를 참조해 C를
  상신**하면, B 안에 저장돼 있던 이 `layer삭제` 행이 C의 변경전/변경후 표에 `BEFORE=해당 layer →
  AFTER=미등록(삭제됨)`으로 **다시** 나타난다 — C 작성자는 그 layer를 건드리지도 않았는데, 이미 A→B
  단계에서 끝난 삭제 이력이 매 세대(C→D→…)마다 "이번에 새로 삭제됨"처럼 반복 표시된다.
  (`기등록` 라벨이 붙은 행은 이 문제와 무관하다 — Step1 라인/공정 선택 시 자동 채워지는 JOB FILE
  값이 실제 현재 등록 상태를 그대로 반영하므로, 여전히 존재하는 layer는 정상적으로 매칭돼 표에서
  빠진다. 실제 문제는 이미 사라진 layer, 즉 `layer삭제` 라벨이 붙은 행에서만 발생한다.)
- **원인**: 변경전/변경후 비교 함수 `computeBeforeAfter`의 대상 판정 `baTarget`(`helpers.ts:243`)이
  `!disabled && layerid !== ''`만 검사하고 `new_or_copy`(신규/기등록/layer삭제)를 전혀 보지 않았다.
  반면 실제 layer 상태를 재판정하는 `computeLayerMerge`의 `isMergePresent`(`helpers.ts:153-154`)는
  `new_or_copy !== 'layer삭제'`를 "존재" 조건으로 명시하고 있어, 두 함수의 판정 기준이 어긋나 있었다.
  그 결과 참조문서(B)에 저장된 `layer삭제` 행이 다음 참조 비교(B→C)에서도 "비교 대상인 현재 행"으로
  취급돼, cur(C)에 없으면 자동으로 `AFTER=미등록(삭제)` 짝이 다시 만들어졌다.
- **수정**: `helpers.ts`의 `BaComparableRow`에 `new_or_copy?: string`을 추가하고, `baTarget`에
  `r.new_or_copy !== NOC_LAYER_DELETE` 조건을 추가해 `computeLayerMerge`와 동일한 "존재" 기준으로
  맞췄다. 참조문서의 `layer삭제` 행은 이제 ref 쪽 비교 대상에서 제외되므로, 다음 세대 비교에서
  "없던 것"으로 취급된다. 부수 효과로, 그 layer가 이후에 다시 등록되면(cur 쪽에 재등장) 기존
  `added`(BEFORE 미등록) 자동 판정 분기가 그대로 적용되어 "신규"로 정확히 표시된다(별도 특수 처리
  불필요 — 재현 테스트로 확인).
  - `cur`(현재 작성 중인 표) 쪽에도 같은 `baTarget`이 적용되므로, cur 행에 `layer삭제` 라벨이 남아있는
    경우도 함께 제외된다. 실사용에서 cur 쪽에 이 라벨이 남는 경우는 없지만(작성 중인 표는 아직
    `computeLayerMerge`를 거치지 않았거나, 거쳤다면 이미 `merged` 결과로 대체됨) 방어적으로 동일하게
    처리된다.
  - `computeLayerMerge`(3-way 판정, J/O 표 실제 저장값)는 원래부터 `isMergePresent` 기준이 정확해
    손대지 않았다.
- **영향 파일**: `frontend/src/pages/RequestPage/helpers.ts`(`BaComparableRow`, `baTarget`),
  `frontend/src/pages/RequestPage/helpers.test.ts`(신규 테스트 4건).
- **검증(2026-08-19 실행)**: `npx tsc --noEmit` — 신규 에러 0(기존 7건과 동일, 무관한 `Set` es5 순회·
  `GuidePage.tsx` i18n strict 키). `CI=true npx react-scripts test --watchAll=false` — 9 suites /
  **213건 전부 통과**(`helpers.test.ts` 신규 4건 포함: ref의 `layer삭제` 제외·같은 그룹 내 정상 비교·
  재등장 시 `added` 판정·cur 쪽 라벨 방어 케이스). 수정 전 상태로 직접 재현 테스트(임시 파일, 검증 후
  삭제)를 돌려 버그를 실제 출력으로 먼저 확인했고, 수정 후 같은 재현 시나리오로 해소를 재확인했다.
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [`/request` → 새 문서 A 작성 → `Layer 추가/삭제` 목적으로 J-layer에 `L1, L2, L3` 등록 → 상신]
     → [기대 결과: A 상신 완료.]
  2. [새 문서 B 작성 → 같은 라인/공정 선택(JOB FILE 자동 채움으로 L1,L2,L3가 표에 채워짐) → 참조
     요청서에서 A 선택 → `L3` 행을 표에서 삭제(또는 비활성화 대신 실제로 지움) → `L4`를 신규로 추가
     → Merge 클릭 → 확인 모달의 건수 확인] → [기대 결과: 변경전/변경후 표에 `L3: 삭제됨`,
     `L4: 신규`만 보인다(L1,L2는 변경 없음이라 표에 안 뜸). → 상신.]
  3. [새 문서 C 작성 → 같은 라인/공정 선택 → 참조 요청서에서 B 선택 → (L1,L2,L4는 JOB FILE 자동
     채움으로 이미 표에 있음, L3는 실제로 없으므로 표에 없음) → C만의 신규 `L5` 추가 → Merge 클릭]
     → [기대 결과(수정 후): 변경전/변경후 표에 `L5: 신규`만 보이고, **`L3`가 다시 "삭제됨"으로
     뜨지 않는다.** (수정 전에는 여기서 `L3: 삭제됨`이 잘못 재등장했다.)]
  4. [3번 이어서, C 표에 라인 J-layer 데이터를 확인한 후 다시 `L3`를 수동으로 추가(재등록 상황 재현)
     → Merge를 다시 계산] → [기대 결과: 변경전/변경후 표에 `L3: 신규`로 뜬다(삭제 이력이 아니라
     새로 추가된 것으로 정확히 판정).]
- **잠재 주의사항**:
  - 이 수정 이전에 이미 B→C 같은 방식으로 상신·저장된 기존 문서가 있다면, 그 문서의 `merge_pairs`에는
    잘못 재등장한 `삭제됨` 항목이 이미 기록돼 있을 수 있다. 이번 수정은 **새로 계산되는 시점부터만**
    적용되며, 과거에 저장된 `additional_notes.detail.merge_pairs` 값을 소급 정정하지는 않는다.
  - `STEPSEQ 변경`·`Overlay 변경` 목적은 J/O-layer가 JOB FILE 자동 채움 대상이 아닐 수 있어(§확인
    필요), 그 경우 `기등록` 라벨이 붙은 행도 이번 수정과 무관하게 여전히 diff에 정상적으로 뜨는지는
    이번 변경 범위에서 별도로 확인하지 않았다.

### 버그 수정 (2026-08-18 — CLONE/EXISTING + C가문 Yes일 때 예외구역 기본값(500)이 반영되지 않음)

- **증상**: MAP 목적이 `CLONE`(차용)·`EXISTING`(기등록)일 때 Only C가문 제품을 Yes로 켜도 예외
  구역 기본 라벨·`ea_value`가 300→500으로 바뀌지 않고 항상 빈 값(`''`)이었다. NEW는 정상적으로
  300↔500이 갱신됐다.
- **원인**: `eaDefaultValue(onlyProdc, mapType)`가 2026-08-14 커밋(`547612c`, "잠기는 MAP 칸의
  기본값을 map_type이 정하도록 단일 출처 신설")에서 `mapType` 인자를 받아 CLONE/EXISTING이면
  `onlyProdc`를 아예 보지 않고 무조건 `''`을 반환하도록 바뀌었다. 이 커밋은 리전별 지도편차
  (`regionMapChangeDefault` — CLONE/EXISTING이면 '변경 없음'으로 잠그는 것이 맞다)와 예외구역을
  같은 패턴으로 묶어 리팩터링하면서, 예외구역 쪽은 원래 의도(2026-08-12 `b3bbb70`에서 도입된
  "only_prodc 기준 300/500")를 깨뜨린 회귀였다. 백엔드 `RequestDocument.requires_sales_agreer()`
  (`backend/api/models.py:194-209`)는 애초부터 `map_type`과 무관하게 `only_prodc`만으로 300/500을
  판정하므로, 이 회귀는 프론트-백엔드 기준 불일치이기도 했다.
- **수정**: `constants.ts`의 `eaDefaultValue`에서 `mapType` 인자와 `isMapRegisteredType` 분기를
  제거하고 `onlyProdc`만으로 300/500을 반환하도록 되돌렸다(2026-08-12 도입 당시 시그니처).
  `index.tsx`(7곳)·`StepMap.tsx`(1곳)의 호출부에서 이제 불필요해진 두 번째 인자를 제거했다.
  `regionMapChangeDefault`(지도편차 잠금 기본값)는 이번 수정과 무관해 손대지 않았다 — CLONE/
  EXISTING에서 리전별 지도편차가 '변경 없음'으로 잠기는 동작은 그대로 유지된다. 예외구역
  입력칸 자체의 잠금(`disabled={isMapRegistered}`)도 이 함수와 별개 prop이라 영향 없다 — 즉
  CLONE/EXISTING에서도 값은 정상적으로 300/500이 보이되, 여전히 사용자가 직접 수정할 수는 없다.
- **영향 파일**: `frontend/src/pages/RequestPage/constants.ts`, `frontend/src/pages/RequestPage/index.tsx`,
  `frontend/src/pages/RequestPage/components/StepMap.tsx`,
  `frontend/src/pages/RequestPage/cloneMapRegionDefault.test.tsx`(회귀 당시 동작을 그대로 고정하고
  있던 재현 테스트를 수정된 동작에 맞게 갱신). 백엔드는 이미 올바른 기준이라 변경 없음.
- **검증(2026-08-18 실행)**: `npx tsc --noEmit` — 신규 에러 0(기존 7건과 동일, 무관한 `Set` es5
  순회·`GuidePage.tsx` i18n strict 키). `CI=true npx react-scripts test --watchAll=false` — 8
  suites / **206건 전부 통과**(`cloneMapRegionDefault.test.tsx`의 갱신된 기대값 포함, 신규 실패
  없음 — 수정 직후 처음엔 구 동작을 고정하던 이 테스트에서 3건이 실패하는 것으로 회귀 자체를
  재확인했고, 테스트를 갱신한 뒤 통과했다).
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다):
  1. [`/request` → 새 문서 → Step1 작성 → Step2에서 MAP 목적 `차용`(CLONE) 선택] → [기대 결과:
     예외 구역 select의 "변경 없음" 옵션 라벨이 "변경 없음 (300)"으로 보인다(입력칸은 잠김).]
  2. [같은 화면에서 Only C가문 제품을 `Yes`로 전환] → [기대 결과: 라벨이 "변경 없음 (500)"으로
     바뀌고, 값 입력칸(비활성)에도 500이 채워져 있다. 여전히 클릭해도 값을 수정할 수 없다.]
  3. [Only C가문 제품을 다시 `No`로 전환] → [기대 결과: 라벨·값이 300으로 되돌아간다.]
  4. [MAP 목적을 `기등록`(EXISTING)으로 바꿔 1~3을 동일하게 반복] → [기대 결과: CLONE과 동일하게
     300/500이 정상 반영된다.]
  5. [케이스 2 상태로 임시저장 → 개발자 도구 등으로 저장된 `additional_notes.detail.ea_value` 확인]
     → [기대 결과: `"500"`이 저장돼 있다(빈 값이 아님).]
- **잠재 주의사항**:
  - 이 회귀가 살아있던 기간(2026-08-14 ~ 2026-08-18) 동안 CLONE/EXISTING + C가문 Yes로 저장된
    기존 문서가 있다면 `ea_value`가 빈 값으로 저장돼 있을 수 있다. 백엔드 `requires_sales_agreer()`
    는 `ea_value`가 빈 값이면 무조건 `False`(합의자 불필요)를 반환하므로, 그 기간 문서들은 실제로
    "예외구역이 500이 아닌 값으로 변경됐는지" 판정이 항상 스킵됐을 가능성이 있다. 실제 운영 DB에
    이 기간 CLONE/EXISTING + C가문 Yes 문서가 있는지는 **직접 확인하지 못했다** — 필요하면 확인
    방법을 알려드리겠다.

### 버그 수정 (2026-08-18 — 반려·중단 재상신 시 J/O-layer 비활성 행이 사라져 복원 불가 — B-58 수정)

- **증상**: J-layer(Step2)·O-layer(Step3) 표에서 행을 비활성화(수동 "선택 비활성화" 또는 필터로 숨김)한
  채 상신하면, 상신 시점에 `additional_notes.jayerRows`/`oayerRows` 에서 그 행이 **아예 제거**됐다.
  반려되거나 중단(pause) 요청으로 편집 화면을 다시 열면 비활성화했던 행 자체가 안 보여서 "선택 복원"으로
  되살릴 방법이 없었다(임시저장은 비활성 행도 저장하는 것과 비대칭 — `docs/E2E_TEST_AND_BUGS.md` **B-58**).
- **원인**: `RequestPage/index.tsx` `buildEnrichedForm` 이 `isDraft=false`(상신·재상신·재개·PL 수정후상신)
  일 때 `jayerRows.filter(r => !r.disabled)` / `oayerRows.filter(r => !r.disabled)` 로 저장 직전에
  비활성 행을 걸러냈다.
- **수정**:
  - `RequestPage/index.tsx`: 위 필터를 제거하고 임시저장과 동일하게 **항상 전체 행(비활성 포함)** 을
    저장한다. `manuallyDisabled`/`disabled` 값도 그대로 유지되므로, 재상신 편집 화면에서 상신 직전과
    동일한 화면(비활성 행 포함)을 그대로 보고 "선택 복원"할 수 있다.
  - 백엔드는 "상신 시 비활성 행은 이미 저장에서 빠진다"는 전제로 짜여 있던 두 곳을 직접 `disabled` 를
    거르도록 고쳤다(안 그러면 비활성 행이 검증·판정에 잘못 반영된다):
    - `backend/api/models.py` `has_ppid_plel()` — 비활성 행의 `pp` 키워드는 E(MASK) 단계 생성 판정에서 제외.
    - `backend/api/views.py` `_validate_bb_mapping()` — 비활성 행은 Backbone 매핑 필수 대상에서 제외
      (프론트 `validate()` 의 `!row.disabled` 조건과 동일하게 맞춤).
  - `frontend/src/components/PagedDetailView.tsx`(결재 상세보기·이력 화면) `JayerTable`/`OayerTable` 렌더
    직전에 `!r.disabled` 필터를 추가 — 승인자가 보는 화면은 이번 변경으로 바뀌지 않는다(엑셀 내보내기·
    Validation System 판정은 원래도 비활성 행을 제외하고 있었다).
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx`, `backend/api/models.py`, `backend/api/views.py`,
  `frontend/src/components/PagedDetailView.tsx`, `backend/api/tests.py`(신규 테스트),
  `frontend/src/pages/RequestPage/pauseResumeDisabledRows.test.tsx`(신규), `docs/E2E_TEST_AND_BUGS.md`.
- **검증**: 백엔드 `python manage.py test api` — 전체 **328건 통과**(신규 7건 포함: `HasPpidPlelTest` 3건 +
  `BbMappingValidationTest` 신규 1건). 프론트 `npx tsc --noEmit` — 신규 에러 0(변경 전후 동일하게 7건,
  전부 기존 `Set` 순회 관련 pre-existing). `npx react-scripts test --watchAll=false` — 9 suites /
  **207건 전부 통과**(신규 `pauseResumeDisabledRows.test.tsx` 1건 포함, 기존 회귀 없음).
- **수동 검증 시나리오**:
  1. [`/request` → 요청 목적 `신규`(또는 `차용`) 문서 작성 → STEP3(J-layer)에서 행 하나를 체크 →
     "선택 비활성화" 클릭] → [기대 결과: 그 행이 회색으로 표시되고 표 하단으로 정렬된다.]
  2. [STEP4(O-layer)에서도 동일하게 행 하나를 비활성화 → 상신까지 완료(지정 PL 선택 등 정상 진행)] →
     [기대 결과: 상신이 정상적으로 완료된다.]
  3. [상신한 문서를 PL이 반려(사유 입력) → 작성자가 결재현황/홈에서 그 의뢰서 클릭 → "수정 후 재상신"
     또는 편집 진입] → [기대 결과: STEP3/STEP4 표에 **비활성화했던 행이 그대로 회색으로 남아있고**,
     체크 후 "선택 복원" 버튼으로 다시 활성화할 수 있다.]
  4. [같은 문서를 결재 도중 작성자가 "중단 요청" → 결재자가 확인 → `중단` 상태로 전이 → 작성자가
     편집 화면에서 "수정 후 재개"] → [기대 결과: 3번과 동일하게 비활성 행이 남아있어 복원 가능하다.]
  5. [3·4에서 비활성 행을 복원하지 않고 그대로 재상신 → 결재자 계정으로 로그인 → 결재현황에서 해당
     의뢰서 상세보기 → 'J-layer 정보'/'O-layer 정보' 탭] → [기대 결과: 비활성 상태로 둔 행은 **여전히
     보이지 않는다**(승인자 화면은 활성 행만 표시 — 이번 수정으로 바뀌지 않음). 엑셀 내보내기도 동일.]
- **잠재 주의사항**:
  - 필터로 비활성화된 행은 필터 "정의"(`FilterSet`)가 브라우저 `localStorage` 에만 저장돼 있어, 다른
    PC·브라우저에서 같은 문서를 열면 그 필터가 계속 켜져 있는지 판정 자체가 달라질 수 있다(기존
    `docs/E2E_TEST_AND_BUGS.md` B-58 권고 ②·③ 항목 — 필터 정의를 서버 저장으로 옮기는 것은 이번
    수정 범위 밖이라 아직 남아 있다). → 2026-11-28 개인 필터 정의가 서버(사용자별)로 옮겨져, 같은 사용자는 어느 PC 에서나
    같은 필터 목록을 본다(아래 "개인 필터 서버 저장" 절).
  - 필터로 비활성화된 J행에 Backbone 매핑이 걸려 있었다면, 필터 비활성화 경로가 `unmapJayerRows` 를
    호출하지 않는 기존 문제(B-59)로 인해 그 매핑이 정리되지 않은 채 남을 수 있다 — 이번 수정과는
    별개의 기존 이슈로, 손대지 않았다(`docs/E2E_TEST_AND_BUGS.md` B-59 참조).

### 기능 변경 (2026-08-18 — REV 여부 → Final 리네임 + Layer 선택 제거 + C가문 필수화)

- **요청**: StepMap의 "REV 여부" 섹션을 "Final"로 리네임. 기존에는 J-ayer 표에서 뽑은 Layer 후보를
  버튼으로 선택(드래그 다중선택 지원)한 뒤 GDS version과 짝지어 등록하는 방식이었는데, Layer 선택을
  없애고 GDS version만 직접 입력해 등록하도록 단순화. 여러 건 등록은 기존처럼 계속 지원. 아울러
  Only C가문 제품(`only_prodc`)이 `Yes`일 때는 Final 항목을 1개 이상 등록해야 하는 신규 필수 규칙을
  추가.
- **구현**:
  - **데이터 구조 전면 리네임**: `rev_yn`/`rev_entries: Array<{layers: string[]; gds: string}>` →
    `final_yn`/`final_entries: string[]`(GDS version 문자열만 담는 배열로 단순화). `types/index.ts`·
    `constants.ts`(`INITIAL_DETAIL`)부터 `index.tsx`의 모든 리셋 지점(라인 변경 effect·
    `handleMapTypeChangeConfirm`·`handleReset`)까지 전부 리네임.
  - `StepMap.tsx`: Layer 드래그 다중선택 UI(`revDrag`/`applyRevLayer`, 관련 `useEffect`)를 완전히
    제거. state도 `revLayersSelected`+`revGds` 2개에서 `finalGds`(등록 전 입력 중인 GDS version) 1개로
    축소. 등록 목록 표를 Layer/GDS 2열에서 GDS 1열로 축소.
  - `index.tsx` `validate(2)`: `only_prodc === 'Yes' && final_entries.length === 0` 이면
    `errors.final_entries`에 필수 에러를 세팅. 이 검사는 원본 위치/Part ID(R-13) 검사와 마찬가지로
    `isMapRegistered`(CLONE/EXISTING 잠금) 분기 **밖**에 둔다 — Final 입력칸 자체가 CLONE/EXISTING
    에서도 잠기지 않는 독립 항목이기 때문(§2.4 게이트 밖 항목 목록과 동일한 이유).
  - `PagedDetailView.tsx`: 결재상세/이력조회의 REV 블록(`fmtRevEntries`/`buildRevTable`/
    `buildRevItems`/`revHistOpen`)을 `fmtFinalEntries`/`buildFinalTable`/`buildFinalItems`/
    `finalHistOpen`으로 리네임하고 Layer pill 표시를 제거, GDS 값만 나열.
  - `guideDemos/Step2CfamilyDemo.tsx`·`useStepGuideTour.ts`: 가이드 투어의 REV 데모(Layer 클릭
    단계 포함)를 Final GDS 직접 입력 데모로 교체.
- **i18n**: `rev_yn_label`→`final_yn_label`("Final") · `rev_history_title`→`final_history_title` ·
  `rev_gds`→`final_gds`("GDS version" 유지) · `rev_gds_placeholder`→`final_gds_placeholder` ·
  `rev_add`→`final_add`. `rev_layer`·`rev_layer_gds`·`rev_all_added`는 Layer 선택 UI 제거로 더 이상
  쓰이지 않아 삭제. 신규 `final_entries_required`(C가문 Yes인데 미등록일 때 에러 메시지) 추가.
  `guide.feat.step2_rev`·`guide.demo.step2_cfamily.*`의 REV/Layer 관련 문구도 Final 기준으로 갱신
  (ko/en 동시).
- **영향 파일**: `frontend/src/types/index.ts`, `frontend/src/pages/RequestPage/constants.ts`,
  `frontend/src/pages/RequestPage/index.tsx`, `frontend/src/pages/RequestPage/components/StepMap.tsx`,
  `frontend/src/pages/RequestPage/useStepGuideTour.ts`,
  `frontend/src/pages/RequestPage/draftRoundTrip.test.tsx`, `frontend/src/components/PagedDetailView.tsx`,
  `frontend/src/components/guideDemos/Step2CfamilyDemo.tsx`, `frontend/src/locales/{ko,en}.json`.
  백엔드 변경 없음 — Final 값도 REV 와 동일하게 `detail` JSON blob 안에 저장되므로 마이그레이션 불필요.
- **검증(2026-08-18 실행)**: `npx tsc --noEmit` — 신규 에러 0(리네임 누락 2건을 tsc로 발견해 즉시
  수정: 대소문자 차이로 `grep -i` 전 1차 확인에서 빠졌던 `setRevLayersSelected`/`setRevGds` 호출
  2곳). 남은 에러 7건은 전부 이번 변경과 무관한 기존 이슈(`Set` es5 순회 5건 + `GuidePage.tsx`
  i18n strict 키 1건 — 모두 이번에 건드리지 않은 줄). `CI=true npx react-scripts test --watchAll=false`
  — 8 suites / **206건 전부 통과**(신규 실패 없음, `draftRoundTrip.test.tsx` 픽스처의 `rev_*` →
  `final_*` 갱신 포함).
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [`/request` → 새 문서 → Step1에서 Only C가문 제품을 Yes로 만들 라인/제품 선택 → Step2(MAP
     정보) 진입] → 2. [Final 섹션에서 YES 선택] → [기대 결과: 기존 "Layer" 버튼 후보 목록이 없고
     "GDS version" 입력칸 + "+ 추가" 버튼만 보인다.]
  2. [GDS version 칸에 `v1.2` 입력 → 추가 버튼 클릭 → 같은 방식으로 `v1.3` 한 번 더 등록] →
     [기대 결과: 표에 v1.2, v1.3 두 행이 쌓이고 각 행에 삭제 버튼이 있다(여러 건 등록 가능 확인).]
  3. [Only C가문 제품을 Yes로 둔 채 Final 항목을 하나도 등록하지 않고 "다음"/상신 클릭] →
     [기대 결과: 다음 단계로 넘어가지 않고 Final 섹션 아래에 "C가문 제품은 Final 항목을 1개 이상
     등록해야 합니다." 에러가 빨간 글씨로 표시된다.]
  4. [바로 위 상태에서 GDS version 하나를 등록한 뒤 다시 "다음" 클릭] → [기대 결과: 에러가 사라지고
     정상적으로 다음 단계로 진행된다.]
  5. [Only C가문 제품을 No로 두고 Final도 등록하지 않은 채 "다음" 클릭] → [기대 결과: Final 관련
     에러 없이 정상 진행된다(No일 때는 신규 필수 규칙이 적용되지 않음).]
  6. [케이스 2처럼 Final 항목을 등록한 문서를 상신 완료 → 결재 현황 또는 이력 조회에서 해당 의뢰서
     상세보기] → [기대 결과: "Final" 칩에 YES와 등록된 GDS version 값들이 보인다(Layer 정보 없이).]
- **잠재 주의사항**:
  - **기존에 저장된 REV 데이터와의 호환성을 확인하지 못했다** — 이 변경 전에 `rev_yn`/`rev_entries`
    로 저장된 기존 문서를 편집 모드로 불러오면, 프론트가 더 이상 `rev_yn`/`rev_entries` 키를 읽지
    않으므로 Final 섹션이 빈 상태(`final_yn: ''`)로 보인다. 기존 REV 데이터 자체는 DB의 JSON blob
    안에 그대로 남아있어 유실되지는 않지만, 편집 화면·상세보기 어디서도 더 이상 표시되지 않는다.
    실제 운영 DB에 REV 데이터가 저장된 문서가 있는지, 있다면 마이그레이션(구버전 `rev_entries`를
    `final_entries`로 변환)이 필요한지는 **직접 확인하지 못했다** — 사용자 확인 필요.
  - 신규 필수 규칙(C가문 Yes → Final 1개 이상)은 `validate(2)`에서만 강제된다. 이미 저장된 문서를
    편집 로드할 때는 별도로 강제하지 않으므로, 이 규칙 도입 전에 C가문 Yes + Final 미등록으로
    저장된 기존 문서가 있다면 다음 저장/상신 시점에 처음으로 이 에러에 걸릴 수 있다.

### 기능 추가 (2026-08-18 — Step1 라인·제품으로 기등록 MAP 자동 매칭 + EXISTING 도 원본 위치/제품 노출)

- **요청**: Step1(의뢰 상세)에서 라인·제품 이름을 고르면, 그 값(제품 이름은 `-` 앞 8자리 코드)으로
  이미 등록된 MAP(`MapName` 캐시)이 있는지 조회해서 있으면 Step2 MAP 목적을 `기등록`(`EXISTING`)으로
  자동 선택한다. 자동 선택은 기본값을 미리 채우는 것일 뿐 **잠그지 않으며**, 사용자가 다른 목적으로
  자유롭게 바꿀 수 있다. 아울러 `기등록`에도 `차용`(`CLONE`)과 동일하게 원본 위치/원본 제품 이름
  입력칸을 노출하고, 자동 매칭 시 그 값(라인·매칭된 8자리 코드)까지 함께 채운다. 두 목적 모두
  원본 위치/원본 제품 이름을 필수 항목으로 통일했다.
- **구현**:
  - `helpers.ts`: 순수 헬퍼 `sourceCodeFromPartid(partidSelection)` 신설 — `partid_selection`의
    `-` 앞부분을 대문자화·8자 제한해 `MapName.partid` 코드(`form_options_mapname`, `_` 앞 8자와 동일
    규칙)와 비교 가능한 형태로 변환한다.
  - `StepMap.tsx`: 원본 위치/원본 제품 이름 블록 노출 조건을 `map_type === 'CLONE'` →
    `isMapRegisteredType(map_type)`(CLONE·EXISTING 공용)로 확장. 두 입력칸은 기존과 동일하게
    `isMapRegistered` 잠금 대상이 아니다(그 MAP 을 식별하는 값 자체이므로).
  - `index.tsx`: 새 `useEffect`가 `[detail.line, detail.partid_selection, detail.request_purpose]`를
    감시 — `map_type`이 이미 선택돼 있거나(사용자가 이미 골랐으면 덮어쓰지 않음) `MAP 삭제` 목적이면
    건너뛴다. 기존 `/form-options/map-names/`(CLONE 원본 제품 옵션 조회에 쓰이던 API)를 `detail.line`
    으로 재호출해 매칭되는 코드가 있으면 `map_type='EXISTING'`·`source_line`·`source_partid`를
    `handleMapTypeSelect`의 "첫 선택" 로직과 동일한 기본값 계산(`regionMapChangeDefault`/
    `eaDefaultValue`)과 함께 한 번에 세팅한다.
  - 기존 "원본 위치 변경 → 원본 제품 초기화" effect(`useEffect([detail.source_line])`)가 방금 채운
    `source_partid`를 지우지 않도록, 자동 매칭 직후 1틱만 건너뛰는 `autoMapMatchRef` 플래그를 추가했다
    (편집/투어 로드 가드인 `isLoadingEditRef`와는 별도 — 그 플래그를 재사용하면 다른 무관한 effect들의
    로드 가드 동작까지 함께 바뀌므로 새 ref로 범위를 좁혔다).
  - `validate()`: 원본 위치/Part ID 필수 검증 조건을 `map_type === 'CLONE'` → `isMapRegisteredType
    (map_type)`로 확장해 `EXISTING`도 필수가 되도록 했다.
  - `PagedDetailView.tsx`: 상세보기 MAP 정보 칩 노출 조건(원본 위치/원본 제품 이름)을
    `map_type === 'CLONE'` → 기존에 있던 `isMapRegisteredDetail`(CLONE·EXISTING 판정) 변수로 교체.
- **백엔드**: 변경 없음. 기존 `/form-options/map-names/?line=` 엔드포인트를 그대로 재사용했다
  (`MapName` 캐시 조회 — 마이그레이션 불필요).
- **i18n**: 신규 키 없음(`request.source_line`/`request.source_partid_selection` 기존 라벨 재사용).
- **영향 파일**: `frontend/src/pages/RequestPage/helpers.ts`,
  `frontend/src/pages/RequestPage/components/StepMap.tsx`, `frontend/src/pages/RequestPage/index.tsx`,
  `frontend/src/components/PagedDetailView.tsx`.
- **검증(2026-08-18 실행)**: `npx tsc --noEmit` — 에러 0(변경 전 베이스라인도 0, 신규 에러 없음).
  `npx react-scripts test --watchAll=false` — 8 suites / **206건 전부 통과**(신규 실패 없음).
- **수동 검증 시나리오**:
  1. [`/request` 새 문서 → Step1 에서 이미 MAP 이 등록된 라인+제품(예: 라인A / 12345678-9001)을
     선택 → '다음'으로 Step2(MAP 정보) 진입] → [기대 결과: MAP 목적이 `기등록`으로 이미 선택돼
     있고, 원본 위치=선택한 라인, 원본 제품 이름=선택한 제품의 앞 8자리가 채워져 있다. `기등록`
     버튼은 눌린 상태지만 `신규`/`차용`/`삭제` 버튼도 여전히 클릭 가능하다(비활성화 아님).]
  2. [위 상태에서 `차용` 버튼 클릭 → 확인 모달 '확인'] → [기대 결과: 자동으로 잠기지 않았다는
     증거 — 정상적으로 `차용`으로 전환되고 원본 위치/제품 칸이 빈 값으로 초기화된다(기존 목적
     전환 동작과 동일).]
  3. [Step1 에서 MAP 이 등록되지 않은 라인+제품을 선택 → Step2 진입] → [기대 결과: MAP 목적이
     아무것도 선택되지 않은 상태 그대로(자동 선택 없음). `기등록`을 직접 눌러도 원본 위치/제품은
     빈 값으로 시작해 직접 입력해야 한다.]
  4. [`기등록`을 직접 선택하고 원본 위치/원본 제품 이름을 비운 채 상신 시도] → [기대 결과: 두
     칸 모두 필수 에러가 뜨며 상신이 막힌다(`차용`과 동일한 검증).]
  5. [케이스 1처럼 자동 매칭된 문서를 상신 완료 → 결재 현황 또는 이력 조회에서 해당 의뢰서
     상세보기 → 'MAP 정보' 탭] → [기대 결과: MAP 목적 칩 옆에 원본 위치·원본 제품 이름 칩이
     보인다(기존엔 `차용`일 때만 보였음).]
- **잠재 주의사항**:
  - 자동 매칭은 `detail.map_type`이 **비어 있을 때만** 동작한다. 편집(반려 재상신 등)으로 불러온
    문서는 이미 `map_type`이 채워져 있어 자동 매칭 effect 가 아예 실행되지 않는다(의도된 동작 —
    기존 선택을 덮어쓰지 않음).
  - `sourceCodeFromPartid`는 제품 이름 형식이 `8자리코드-나머지`라고 가정한다. `-`가 없는 값이면
    전체 문자열의 앞 8자를 코드로 쓴다(대부분의 실데이터와 다를 수 있어 매칭이 안 될 뿐, 에러는
    나지 않는다).
  - 매칭 API(`/form-options/map-names/`)는 `LINE_TO_LINEID_MAP`에 등록된 라인만 결과를 반환한다
    (`backend/api/utils.py`). 이 맵에 없는 라인은 항상 자동 매칭이 일어나지 않는다 — 기존 CLONE
    원본 제품 옵션 조회와 동일한 제약이다.

### 버그 수정 (2026-08-15 — 중단(PAUSE) 후 재개 시 수정 내용이 변경 이력에 남지 않음)

- **증상**: 결재 중단(pause) 상태에서 `/request` 편집으로 내용을 고친 뒤 재개(`resume`)하면, 결재
  상세보기('이력 확인')에서 뭐가 바뀌었는지 전혀 확인할 수 없었다. 재개는 회차(round)를 새로 만들지
  않아 다른 방법으로도 변경분을 알 수 없다.
- **원인**: `RequestPage/index.tsx`의 저장 핸들러가 `additional_notes.history[]`에 수정 전 스냅샷을
  쌓을지(`shouldAddHistory`) 결정할 때 반려 후 재상신(`isRejected`) 여부만 봤다. 중단 후 재개
  (`isPause`)는 이 조건에서 빠져 있어, PL 수정 후 상신(Case D)·재상신(Case I)과 달리 재개(Case M)만
  이력이 안 쌓였다.
- **수정**: `const enriched = buildEnrichedForm(submitNote, isRejected)` → `buildEnrichedForm(submitNote,
  isRejected || isPause)`(`RequestPage/index.tsx:4150`). 결재 진행 중 내용을 고쳐 다시 제출할 수 있는
  세 경로(PL 수정 후 상신 / 반려 재상신 / 중단 후 재개) 모두 이력을 남기도록 통일했다.
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx` (1개 파일, 조건식 1곳) · `docs/APPROVAL.md`
  §6(Case M)·§7 동기화.
- **검증(2026-08-15 실행)**: `npx tsc --noEmit` — 신규 에러 0(기존 tsconfig 옵션 경고 2건 + 기존
  i18n/`Set` 관련 에러 19건은 이번 변경 이전부터 있던 것으로 확인, 변경한 줄과 무관). `npm test
  --watchAll=false` — 8 suites / **201건 전부 통과**(신규 실패 없음). `bb_entries` id 백필 오탐 관련
  건(B-40)은 이번 수정과 무관한 별개 이슈로 `docs/E2E_TEST_AND_BUGS.md`에 재확인 기록만 남기고
  손대지 않았다.

### 버그 수정 (2026-08-15 — MAP 삭제 → 다른 요청 목적 전환 시 map_type·삭제 이유가 초기화되지 않음)

- **증상**: 요청 목적을 `MAP 삭제`로 선택(진입 시 `map_type`이 `삭제`로 자동 고정되고 삭제 이유를
  작성)한 뒤, 요청 목적을 `신규` 등 다른 값으로 바꾸면 **모달 없이 즉시 전환**됐고, StepMap
  화면은 여전히 `삭제`가 선택된 채 작성했던 이유도 그대로 남아있었다(요청 목적은 바뀌었는데
  MAP 정보 섹션만 `MAP 삭제` 화면 그대로 남는 버그).
- **원인**: `index.tsx` `handleRequestPurposeSelect`의 "Only MAP 스코프 이탈" 확인 조건이
  `isLabProduct || postApprovers.length > 0`만 검사했다. `MAP 삭제`에서 나갈 때는 이 두 값이
  항상 false/0이라 조건에 걸리지 않고 `handleDetailSet('request_purpose', val)`만 실행돼
  `map_type`·`map_change_reason`이 그대로 남았다(`applyLeaveMapOnlyScope`도 이 두 필드를
  다루지 않았다).
- **수정**:
  - `handleRequestPurposeSelect`: 이탈 확인 조건에 `isMapDeleteEdit`(현재 목적이 `MAP 삭제`)을
    추가 — `MAP 삭제`에서 나갈 때는 항상 확인 모달(`onlyMapConfirm`)을 띄운다.
  - `applyLeaveMapOnlyScope`: 이전 목적이 `MAP 삭제`였으면 `map_type`·`map_change_reason`을
    `INITIAL_DETAIL` 값으로 초기화(빈 값)한다.
  - 확인 모달 문구를 이탈 대상 목적이 아니라 **이탈 전 목적**(`detail.request_purpose`)으로
    분기 — `MAP 삭제`에서 나가는 경우 기존 "연구소 제품·후결자 해제" 문구 대신 새 문구
    (`map_delete_leave_confirm_title`/`_msg`)를 노출한다. `Only MAP`에서 나가는 기존 동작(연구소
    제품·후결자 해제 안내)은 변경 없음.
- **i18n**: `request.map_delete_leave_confirm_title`·`map_delete_leave_confirm_msg` 2키 ko/en 동시 추가.
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx`, `frontend/src/locales/{ko,en}.json`.
- **검증**: `npx tsc --noEmit` 22개(변경 없음, 신규 0) · `react-scripts test --watchAll=false` 8 suites
  / **201건 통과**.

### 기능 개선 (2026-08-13 — 흐름도 행: 위치/제품 이름/조리법/Step 중 하나라도 입력하면 나머지 전부 필수)

- **증상/요청**: 흐름도(`flow_chart`)에서 위치(라인)만 선택하고 제품 이름·조리법·Step(`step_from`/
  `step_to`)을 비워둔 채로도 상신이 가능했다. 한 행에 값을 넣기 시작했으면 그 행 전체를 채우도록
  검증을 요청받았다.
- **규칙**: 한 행의 위치·제품 이름·조리법·Step(`step_from`+`step_to`) 5개 필드 중 **하나라도**
  값이 있으면 **나머지 전부**를 채워야 STEP1 통과·상신이 가능하다(완전히 빈 신규 행은 검증 대상
  아님). Step 필드는 기존 "목록에 있는 값만 허용" 검증과 별개로 동작하며 서로 겹치지 않는다(전자는
  빈 값, 후자는 목록 밖 값을 검사).
- **구현**: `RequestPage/index.tsx`의 `validate(1)`에 `flow_chart` 각 행을 순회하는 검사를
  추가(`flow_step_${row.id}_${field}` 에러 키 재사용, 메시지 `request.flow_row_incomplete`).
  `Step1.tsx`에서 위치(`<select>`)·제품 이름·조리법 입력에도 기존 Step 입력과 동일하게
  `error`(빨간 테두리) 연결을 추가했다(기존엔 Step 입력에만 연결돼 있었다).
- **i18n**: `request.flow_row_incomplete` 키를 `ko.json`/`en.json`에 동시 추가.
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx`, `frontend/src/pages/RequestPage/components/Step1.tsx`,
  `frontend/src/locales/ko.json`, `frontend/src/locales/en.json`. 백엔드 변경 없음(프론트 전용 검증).
- **검증(2026-08-13 실행)**: `npx tsc --noEmit` — 신규 에러 0(기존 tsconfig 옵션 경고 2건만,
  무관). `react-scripts test --watchAll=false` — 6 suites / **184건 통과**(전부 기존 테스트,
  회귀 없음). 이번 변경에 대한 신규 자동 테스트는 추가하지 않았다.
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [`/request` → 새 의뢰서 작성 → STEP1 → 흐름도 영역에서 "위치" 드롭다운만 선택하고 제품
     이름·조리법·Step은 비워둠] → 2. ["다음" 버튼 클릭] → 3. [기대 결과: 다음 단계로 넘어가지
     않고, 비워둔 제품 이름·조리법·Step 칸에 빨간 테두리가 표시되며 안내 메시지("흐름도 행은
     위치·제품 이름·조리법·Step을 모두 입력해야 합니다.")가 뜬다.]
  2. [같은 화면에서 위치는 비워두고 제품 이름만 입력 후 "다음" 클릭] → [기대 결과: 1과 동일하게
     위치·조리법·Step 칸에 빨간 테두리와 안내 메시지가 뜨며 진행이 막힌다.]
  3. [흐름도 행의 5개 칸(위치·제품 이름·조리법·Step 시작/끝)을 모두 채운 뒤 "다음" 클릭] →
     [기대 결과: 정상적으로 다음 단계로 진행된다.]
  4. [흐름도 행을 완전히 비워둔 채(기본 신규 행) "다음" 클릭] → [기대 결과: 흐름도 관련 에러
     없이 진행된다(다른 필수 항목은 별개로 채워야 함) — 이번 변경으로 새로 막히지 않아야 한다.]

### 기능 추가 (2026-08-14 — ADI CD 행 단위 '미등록' + Validation System 필수 선택)

두 변경 모두 **"사용자가 직접 고른 값만 저장된다"** 는 같은 원칙이라 함께 진행했다.

#### ① ADI CD 변경 — 행 단위 '미등록'

- **요청**: 변경전/변경후 표에서 "이 STEP 은 그쪽에 등록돼 있지 않다"를 표현할 방법이 없었다.
  한 칸만 채우면 불완전 행으로 막히고, 둘 다 비우면 아예 없는 행으로 취급됐다.
- **구현**: `AdiCdStep` 에 `unregistered?: boolean` 신설. 표에 미등록 체크박스 열을 추가해
  켜면 그 행의 `step_id`/`step_desc` 를 **비우고** 두 칸을 합쳐 '미등록'만 보여준다(입력 불가).
  체크를 풀면 빈 입력칸으로 돌아온다(이전 값 복원 없음).
  - 용례: 변경전 미등록 = 새로 생기는 STEP / 변경후 미등록 = 삭제되는 STEP.
  - `unregistered` 를 **optional 로 둔 이유**: 이 필드 도입 전 저장 문서에는 키가 없다(없으면 `false`).
    마이그레이션 없이 그대로 열린다.
- **검증 규칙**(`validateAdiCdRows`, `helpers.ts`): 미등록 행은 **유효 1건으로 집계**하고
  불완전·STEP_ID 중복 검사에서는 **제외**한다. 미등록이 아닌 행의 기존 규칙은 그대로다.
- **상세보기**(`PagedDetailView.tsx` `AdiCdStepsTable`): 빈 값 필터에 미등록 행이 걸려
  사라지던 것을 고쳐, 미등록 행도 '미등록'(회색)으로 표시한다.
- **i18n**: `request.adi_cd_unregistered` ko/en 동시 추가. CSS `.adi-cd-unreg-cell` 신설.

#### ② Validation System — 자동 선택 폐지, 상신자가 반드시 직접 선택

- **요청**: 판정 키워드(`plel`)가 있으면 `validation_system` 이 `'YES'`(대상)로 **자동 선택**돼
  있었다. 판정 주체는 상신자 하나이므로 자동 선택을 없애고, 고르지 않으면 O-layer 단계로
  넘어가지 못하게 한다. **시스템의 자동 판정값도 화면에 보여주지 않는다**(순수하게 사용자 판단).
- **구현**:
  - `ValidationSystemValue` 에 `''`(미선택) 추가, 상수 `VS_UNSELECTED` 신설(`constants.ts`).
    `INITIAL_DETAIL.validation_system` 도 `VS_NONTARGET` → `VS_UNSELECTED`.
  - 자동 갱신 effect(`index.tsx`): 키워드가 있으면 `auto`(=`VS_TARGET`) 를 넣던 것을
    **미선택으로 둔다.** 키워드가 전부 사라지면 종전대로 `VS_NA` 강제(E 단계 불일치 방지).
  - **게이트 2곳**: `validate(3)` 이 3→4단계 이동을 막고, `validate(5)` 최종 안전망에도 같은
    검사를 넣었다 — 상신 검증은 `validate(lastStep)` **하나만** 도는 구조라 STEP3 을 거치지
    않고 온 문서가 미선택으로 상신되는 구멍이 남기 때문이다(기존 안전망 패턴과 동일).
  - **레거시 백필**(`index.tsx`): VS 필드 도입 전 문서는 키워드가 없을 때만 `VS_NA` 로 백필하고,
    키워드가 있으면 **미선택**으로 둬 상신자가 다시 고르게 한다(예전엔 `'대상'` 자동 백필).
  - 이미 `YES`/`NO`/`NA` 가 저장된 문서는 그 값을 유지한다(로드 시 `setVsManuallySet(true)`).
- **자동 판정 표기 제거 + 연쇄 정리**(`Step2.tsx`):
  - `validation_system_auto` 문구("자동 판정: {{value}}") 렌더 제거 → **i18n 키도 ko/en 삭제**
    (사용처가 이 한 곳뿐이었다).
  - 그 문구에서만 쓰던 `vsLabel`(`useValidationSystemLabel`) 지역 변수·import 제거.
  - prop `autoValidationSystem: ValidationSystemValue` → **`vsNotApplicable: boolean`** 으로 좁힘.
    남는 용도가 `=== VS_NA` 판정 하나뿐이라, "판정값"이 아니라 "적용 대상인지"만 넘긴다.
  - ⚠️ `helpers.ts` 의 `autoValidationSystem()` **함수 자체는 남긴다** — '해당없음' 판정과
    레거시 백필에 여전히 쓰인다. 없어진 건 그 값을 **사용자에게 보여주던** 부분이다.
- **백엔드 변경 없음(확인함)**: E(MASK) 단계 생성은 `RequestDocument.has_ppid_plel()`
  (`models.py:225`)이 **jayerRows 의 pp 키워드로만** 판정하고 `validation_system` 값을 보지 않는다.
  미선택 상태가 결재 경로를 깨지 않는다. 마이그레이션도 없다(`additional_notes` JSON 하위).
- **i18n**: `request.validation_system_required` ko/en 추가(사내 용어 규칙에 따라
  `$t(request.validation_system)` 중첩 참조 사용 — `terminology.test.ts` 통과 확인).

#### 검증 (2026-08-14 실행)

| 항목 | 작업 전 | 작업 후 |
|---|---|---|
| `npx tsc --noEmit` | 22개 | **22개** (신규 0, `TS2304/2305/2307/2552/6133` 없음) |
| `react-scripts test` | 7 suites / 187건 | **8 suites / 201건 통과** |
| `eslint`(수정 파일) | 경고 6건 | **5건** (신규 0 — 미사용 1건이 오히려 줄었다) |

- 신규 테스트 `adiCdUnregisteredAndVs.test.tsx` **14건**. `validateAdiCdRows` 는 순수 함수라
  단위 테스트로, 화면 동작·저장 payload 는 실제 작성 흐름을 구동해 확인한다.
- **각 기능을 수정 전으로 되돌려 실제로 실패하는 것까지 확인**했다(가짜 통과 아님):
  - ADI CD: 미등록 예외 처리 제거 → 단위 테스트 3건 실패
  - VS 백필 경로: 자동 백필 복원 → 2건 실패
  - VS effect 경로: 자동 선택 복원 → `Expected: "" / Received: "YES"` 로 실패
- ⚠️ **검증 과정에서 발견해 보강한 것**: 편집 로드 경로는 `setVsManuallySet(true)` 때문에
  자동 갱신 effect 가 early-return 한다. 그래서 편집 로드 테스트만으로는 **effect 경로(신규 문서에서
  J-layer 를 API 로 불러오는 길 — 실사용 주 경로)가 전혀 커버되지 않았다.** 신규 문서 전용
  describe 를 따로 추가해 두 경로를 모두 고정했다.

#### 수동 검증 시나리오

**① ADI CD 미등록**
1. [`/request` 새 문서 → Step1 에서 라인·조합법·제품 이름·조리법 입력 → 요청 목적 '기타' →
   기타 목적 'ADI CD 변경' 클릭] → 2. [변경전 표 첫 행에 STEP_ID `1000`, STEP_DESC `ADI` 입력 후
   그 행의 '미등록' 체크] → 3. [기대 결과: 두 입력칸이 사라지고 회색 '미등록' 한 칸으로 바뀐다.
   입력했던 값은 지워진다.]
2. [체크를 다시 해제] → [기대 결과: 빈 입력칸 2개로 돌아온다(`1000`/`ADI` 는 복원되지 않는다).]
3. [변경전은 '미등록' 1행만, 변경후는 `1000`/`ADI` 1행을 채우고 '다음 →' 클릭] → [기대 결과:
   "변경전 표에 최소 1개 이상의 유효한 행이 필요합니다" 오류 **없이** 통과해야 한다.]
4. [임시저장 후 결재 현황/이력에서 그 문서 상세 → 'ADI CD 변경' 섹션] → [기대 결과: 변경전 표에
   '미등록' 행이 회색으로 보인다. 행이 통째로 사라지면 실패.]

**② Validation System**
1. [J-layer(3단계)에 PP 값이 `PLEL_...` 인 행이 있는 의뢰서를 작성 → 3단계 진입] → [기대 결과:
   상단 Validation System 토글의 **대상/비대상 어느 쪽도 색이 차 있지 않아야** 한다.
   '자동 판정: 대상' 같은 문구도 **보이면 안 된다**.]
2. [아무것도 고르지 않고 '다음 →' 클릭] → [기대 결과: "Validation System 대상/비대상을
   선택해주세요." 토스트가 뜨고 **3단계에 그대로 머문다**. 4단계(O-layer)로 넘어가면 실패.]
3. ['대상' 또는 '비대상' 클릭 후 '다음 →'] → [기대 결과: 고른 쪽이 색으로 채워지고 4단계로 넘어간다.]
4. [PP 에 `PLEL` 이 하나도 없는 의뢰서로 3단계 진입] → [기대 결과: 종전대로 토글이 잠기고
   '해당없음' 배지가 뜨며, 바로 '다음 →' 으로 넘어갈 수 있어야 한다.]
5. [미선택 상태에서 '임시저장(💾)' 클릭] → [기대 결과: 차단 없이 저장된다(초안이므로).
   다시 열면 여전히 미선택이어야 한다.]

### 리팩토링 (2026-08-14 — 잠기는 MAP 칸의 기본값을 `map_type` 이 정하도록 단일화)

- **배경**: 바로 아래 항목(CLONE/EXISTING 지도편차·예외구역 버그)을 "전환 지점마다 값을 강제로
  되돌리는" 방식으로 고쳤더니 `registered ? '변경 없음' : INITIAL_DETAIL...` 같은 조건문이
  **5군데에 흩어졌다.** 새 전환 경로가 생기면 또 빠뜨릴 구조라, 기본값 자체가 `map_type` 을 알도록
  바꿔 그 5군데를 함수 호출 한 줄씩으로 줄였다. **동작은 이전과 동일하다**(재현 테스트가 그대로 통과).
- **`constants.ts` 에 신설한 단일 출처**:

  | 이름 | 역할 |
  |---|---|
  | `MAP_TYPE_CLONE` / `MAP_TYPE_EXISTING` | `'CLONE'`/`'EXISTING'` 매직 스트링 제거(규칙 I) |
  | `isMapRegisteredType(mapType)` | 이미 등록된 MAP 을 쓰는 유형인가(= 입력칸이 전부 잠기는 유형) |
  | `MAP_NO_CHANGE` / `MAP_HAS_CHANGE` | 지도 편차 선택값 상수 |
  | `regionMapChangeDefault(mapType)` | 리전별 지도편차 기본값 — CLONE/EXISTING 이면 `'변경 없음'` |
  | `eaDefaultValue(onlyProdc, mapType)` | 예외구역 기본값 — CLONE/EXISTING 이면 `''`(인자 1개 추가) |

- **`INITIAL_DETAIL` 도 이 함수들에서 파생**시켰다(`map_change_top: regionMapChangeDefault()`,
  `ea_value: eaDefaultValue()`). `map_type` 이 비어 있는 초기 상태의 값이라 종전과 동일하다.
- **정리한 코드**:
  - `EA_DEFAULT_NORMAL`/`EA_DEFAULT_PRODC` 의 `export` 제거 — `map_type` 조건이 `eaDefaultValue`
    안에 있어야 하므로 바깥에서 raw 상수를 직접 읽으면 안 된다. 이제 모듈 안에서만 쓴다.
  - `index.tsx` 의 `isRegistered`/`registered` 지역 변수 5개와 그에 딸린 삼항 조건문 제거.
  - `map_type === 'CLONE'` 매직 스트링 2곳(`index.tsx` validate, `StepMap.tsx` 원본 위치 블록)을
    `MAP_TYPE_CLONE` 으로 교체.
- **화면 변화 1건**: 예외 구역 `변경 없음` 선택지 라벨이 CLONE/EXISTING 에서는 기본값 표기 없이
  `변경 없음` 으로만 보인다(NEW 는 종전대로 `변경 없음 (300)`). 기본값 자체가 없는 상태를 라벨이
  그대로 반영하게 한 것이다 — i18n 키는 기존 `map_no_change` 를 재사용해 신규 키 추가는 없다.
- **의도적으로 바꾸지 않은 것 — `requiresSalesAgreer`(`index.tsx`)**: 계획 단계에서는 여기에도
  `map_type` 을 넘기려 했으나, 확인해 보니 **백엔드 `RequestDocument.requires_sales_agreer`
  (`models.py:191`)는 `map_type` 과 무관하게 300/500 으로만 비교**한다. 여기서 CLONE/EXISTING 의
  빈 기본값(`''`)을 쓰면 오히려 앞뒤 기준이 어긋나므로 인자를 넘기지 않고 그대로 뒀다
  (CLONE/EXISTING 은 `ea_change` 가 항상 `'변경 없음'` 이라 첫 조건에서 걸러진다). 코드에 주석으로 남겼다.
- **영향 파일**: `frontend/src/pages/RequestPage/constants.ts` ·
  `frontend/src/pages/RequestPage/index.tsx` ·
  `frontend/src/pages/RequestPage/components/StepMap.tsx` ·
  `frontend/src/pages/RequestPage/cloneMapRegionDefault.test.tsx` (라벨 검증 1건 추가)
- **검증(2026-08-14 실행)**:

  | 항목 | 작업 전 | 작업 후 |
  |---|---|---|
  | `npx tsc --noEmit` | 22개 | **22개** (신규 0, `TS2304/2305/2307/2552/6133` 없음) |
  | `react-scripts test` | 7 suites / 186건 | **7 suites / 187건 통과** |
  | `eslint`(수정 파일) | index.tsx 경고 3건 | **동일 3건**(전부 pre-existing, 신규 0) |

  - **리팩토링 검증의 핵심**: 기존 재현 테스트 3건이 **코드를 고치지 않고 그대로 통과**하는 것이
    동작 불변의 증거다.
  - 신규 라벨 테스트도 분기를 임시로 되돌려 **실제로 실패하는 것까지 확인**했다
    (`Expected: "변경 없음" / Received: "변경 없음 (300)"`).
- **수동 검증 시나리오**:
  1. [`/request` 새 문서 → Step1 채우고 Step2 진입 → MAP 목적 `NEW` 선택] → [기대 결과: 예외 구역
     드롭다운이 `변경 없음 (300)`, 값 칸에 `300`. C가문 `Yes` 로 바꾸면 `변경 없음 (500)`/`500`.]
  2. [같은 화면에서 MAP 목적을 `CLONE` 으로 변경 → 확인 모달 '확인'] → [기대 결과: 예외 구역
     드롭다운이 `변경 없음`(괄호 없음), 값 칸은 **빈 채로 잠김**. 리전별 지도편차도 `변경 없음` 잠김.]
  3. [`EXISTING` 으로도 2번 반복] → [기대 결과: `CLONE` 과 동일.]
  4. [2번 상태에서 임시저장 → 목록에서 다시 편집으로 열기] → [기대 결과: 빈 값/`변경 없음` 이 그대로
     유지되어야 한다. `300`·`변경 있음` 이 되살아나면 실패.]

### 버그 수정 (2026-08-13 — CLONE/EXISTING 상신 시 리전별 지도편차·예외구역이 잠긴 채 '변경 있음'/300 으로 저장됨)

- **증상**: MAP 목적이 `CLONE`(차용)·`EXISTING`(기등록)이면 StepMap 에서 리전별 지도편차
  (`map_change_top`/`map_change_bottom`)·예외구역(`ea_value`) 입력칸이 전부 잠기는데도, C가문
  (`only_prodc`)을 `Yes`로 켜면 `map_change_top`/`map_change_bottom`이 `'변경 있음'`인 채로,
  `ea_value`가 300(또는 500) 기본값인 채로 상신됐다. 사용자는 잠긴 입력칸을 고칠 방법이 없는데도
  "값이 바뀌었다"는 상태가 그대로 저장되는 문제였다.
- **원인**: `map_change_top`/`map_change_bottom`의 전역 기본값(`INITIAL_DETAIL`, `constants.ts:265,268`)
  이 `'변경 있음'`으로 박혀 있고, `ea_value`도 C가문 여부에 따라 항상 300/500 기본값을 채우는데,
  CLONE/EXISTING으로 진입·전환되는 5개 지점(`handleMapTypeSelect` 최초 선택 / `handleMapTypeChangeConfirm`
  / `handleOnlyProdcChange` Yes·No 분기 / `line` 변경 감지 `useEffect`) 중 어디도 "잠긴 상태니까
  반드시 변경없음/빈 값"으로 강제하지 않았다. `validate()`도 `isMapRegistered`면 이 필드들 검증을
  통째로 건너뛰어(`index.tsx` 의 `!isMapRegistered` 가드), 잘못된 기본값이 그대로 상신됐다.
- **수정**: 위 5개 지점에서 대상 `map_type`이 `EXISTING`/`CLONE`이면(`registered`/`isRegistered` 판정)
  `map_change_top`/`map_change_bottom`을 `'변경 없음'`으로, X/Y 값을 빈 문자열로, `ea_value`를 빈
  문자열(`''`)로 설정하도록 고쳤다. 그 외(NEW 등)의 기존 기본값(`'변경 있음'`/300·500)은 그대로
  유지한다 — CLONE/EXISTING 전용 수정이다.
- **`ea_value`를 빈 값(`''`)으로 정한 근거**: `ea_change`(변경있음/없음 상태)는 원래도 항상
  `'변경 없음'`으로 정상 고정돼 있었다. 숫자 필드인 `ea_value`에 "변경없음"이라는 문자열을 그대로
  넣을 수는 없어, 사용자에게 확인한 결과 빈 값으로 저장하기로 했다(대안이었던 "기존처럼 300/500
  기본값 유지"는 채택하지 않음).
- **범위 밖**: 이미 저장된(기존) CLONE/EXISTING 문서의 DB 데이터는 이 수정으로 자동 고쳐지지
  않는다 — 소급 백필은 요청받지 않아 진행하지 않았다.
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx` (5개 함수/effect 수정 — 1개 파일)
- **검증(2026-08-13 실행)**: `npm ci` 후 `npx tsc --noEmit` **22개**(작업 전후 동일, 신규 0) ·
  `react-scripts test --watchAll=false` **7 suites / 186건 통과**(기존 184건 + 신규 재현
  테스트 2건). 신규 테스트(`cloneMapRegionDefault.test.tsx`)는 신규 문서에서 CLONE 선택 →
  C가문 Yes 전환(및 Yes→No→Yes 재전환) 흐름을 실제로 구동해 임시저장 payload 를 검증하며,
  수정 전 코드로 되돌려 실제로 실패하는 것까지 확인했다(가짜 통과 아님).
- **수동 검증 시나리오**:
  1. [요청서 작성(`/request`) 새 문서 → Step1 라인·조합법·제품·조리법·요청 목적(예: '차용')까지
     채우고 '다음' → Step2(MAP 정보)에서 MAP 목적 `CLONE` 선택] → 2. [Only C가문 제품을 `Yes`로
     전환] → 3. [기대 결과: 리전별 지도편차(상판/하판) select 가 `변경 없음`으로 잠겨 있고, 예외
     구역 값 입력칸이 빈 채로 잠겨 있어야 한다.] → 4. [임시저장 후 다시 편집으로 열어 같은 값이
     유지되는지 확인]
  2. [같은 문서에서 Only C가문 제품을 `No` → `Yes`로 다시 전환] → [기대 결과: 여전히 `변경 없음`/
     빈 값이어야 한다 — '있음'/300 으로 되돌아가면 실패.]
  3. [MAP 목적이 `NEW`(신규)인 문서에서 C가문 Yes 전환] → [기대 결과: 기존과 동일하게 리전별
     지도편차가 `'변경 있음'` 기본값으로 열려 사용자가 직접 입력할 수 있어야 한다 — 이번 수정으로
     영향 받지 않아야 한다.]

### 기능 개선 (2026-08-13 — 상세보기: CLONE/EXISTING 은 잠긴 MAP 항목을 회색 "없음"으로 표시)

- **요청**: MAP 목적이 `CLONE`(차용)·`EXISTING`(기등록)이면 StepMap 작성 화면에서 지도편차·예외구역·
  X표시 변경 여부·C가문 세부 정보(제품 해당 위치·상/중/하판) 입력칸이 전부 잠겨(`isMapRegistered`)
  사용자가 실제로 값을 넣을 수 없는데도, 상세보기(`PagedDetailView.tsx`)에서는 저장된 기본값을
  마치 실제 입력값처럼 그대로 보여줬다. Map Option·Inter 가 비활성일 때 쓰는 것과 같은 회색
  "없음" 표시로 통일했다.
- **제외(실값 유지)**: MAP 목적(`map_type`)·원본 위치(`source_line`)·원본 제품 이름(`source_partid`,
  CLONE 전용)·C가문 제품 여부(`only_prodc` Yes/No, `prodc_status`) — 이 4개는 `isMapRegistered`
  에서도 잠기지 않거나(C가문 Yes/No 는 여전히 사용자가 바꿀 수 있다) CLONE/EXISTING 을 식별하는
  값 자체이므로 그대로 표시한다. REV 여부도 StepMap 주석대로 CLONE/EXISTING 에서 잠그지 않는
  독립 항목이라 손대지 않았다.
- **회색 "없음" 처리 대상**: 지도 편차·예외 구역(`request.map`/`request.ea_change` 칩),
  X표시 변경 여부(`mshot_change`), C가문 세부 정보(`buildProdcInfo()` — 제품 해당 위치 +
  상/중/하판 라인·공정·제품). C가문 세부 정보는 `Only C가문 제품(Yes/No)` 옆 칸만 "없음"으로
  바뀌고, Yes/No 값 자체는 그대로 유지된다.
- **구현**: `PagedDetailView.tsx`에 `isMapRegisteredDetail`(= `map_type === 'EXISTING' || 'CLONE'`)
  파생값과, Map Option/Inter 와 동일한 회색 "없음" 스타일을 내는 `PlaceholderChip` 헬퍼를 추가했다.
  MAP 섹션에서 `isMapRegisteredDetail`일 때는 각 항목을 `PlaceholderChip`으로, 아닐 때는 기존
  로직(`buildMapValue`/`buildEaValue`/`buildProdcInfo`, 변경 이력 확인 버튼 포함)을 그대로 쓴다.
- **영향 파일**: `frontend/src/components/PagedDetailView.tsx` (1개 파일). 백엔드·i18n 키·작성
  화면(StepMap.tsx) 변경 없음 — 읽기 전용 상세보기 렌더링만 수정했다.
- **검증(2026-08-13 실행)**: `npm ci` 후 `npx tsc --noEmit` **22개**(작업 전후 동일, 신규 0 —
  `PagedDetailView.tsx` 관련 에러 없음) · `react-scripts test --watchAll=false` **6 suites /
  184건 통과**(전부 pre-existing, 이번 변경과 무관).
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [승인 현황 또는 이력 페이지 → CLONE 또는 EXISTING 으로 등록된 의뢰서 행 클릭 → 상세보기의
     "MAP 정보" 탭 이동] → 2. [지도 편차 칩·예외 구역 칩을 확인] → 3. [기대 결과: 값 텍스트가
     아니라 회색 "없음"이 보여야 한다. 이력 확인(빨간 테두리) 버튼은 뜨지 않아야 한다.]
  2. [같은 화면에서 "X표시 변경 여부" 칸 확인] → [기대 결과: 회색 "없음".]
  3. [C가문 제품(`only_prodc`)이 `Yes`인 CLONE/EXISTING 문서를 열어 "Only C가문 제품" 칸 확인]
     → [기대 결과: 좌측 `Yes` 값은 그대로 보이고, 우측 세부 정보 칸만 회색 "없음"으로 보여야
     한다.]
  4. [MAP 목적이 `NEW`인 일반 의뢰서를 열어 같은 항목들 확인] → [기대 결과: 기존과 동일하게 실제
     입력값(지도편차·예외구역·X표시·C가문 세부 정보)이 그대로 보여야 한다 — 이번 변경으로 영향
     받지 않아야 한다.]

### 기능 개선 (2026-08-13 — 참조 요청서 '없음' 확정을 라디오 확인만으로 완료)

- **증상/요청**: 참조 요청서 `없음` 라디오를 선택해 확인 모달까지 통과해도 곧바로 확정되지 않고,
  `Merge` 버튼을 한 번 더 눌러야 "없음"으로 잠기고 변경전/변경후 표가 열렸다. 별도 버튼 클릭이
  불필요하다는 사용자 지적에 따라 라디오 확인만으로 바로 확정되도록 바꿨다.
- **수정**: `handleMergeModeConfirm`(`index.tsx`)에서 `clearMergeComparison(mode)` 직후
  `mode === 'none'`이면 `merge_applied: true` + `merge_pairs`가 비어 있으면 `[emptyMergePair()]`을
  함께 세팅해 즉시 확정한다. `isMergeDone`(`Step1.tsx`)이 `merge_applied` 로 판정되므로 이 시점부터
  바로 참조 입력칸·`Merge` 버튼이 잠기고 `BeforeAfterPanel`의 변경전/변경후 표(빈 행 1개)가 열린다.
  `있음(ref)` 전환은 문서 선택 후 `Merge` 클릭이 여전히 필요하다(3-way 반영 대상이 있으므로 미변경).
- **`handleMergeClick`의 기존 `mode==='none'` 분기는 그대로 남겨뒀다** — 이번 수정 이전에 라디오만
  "없음"으로 선택한 채(즉 `merge_applied: false`) 임시저장된 문서를 다시 열었을 때, `Merge` 버튼이
  여전히 눌려 있어 그 경로로 확정할 수 있는 유일한 복구 수단이기 때문이다. 이번 변경 이후로 정상
  흐름에서는 이 분기가 다시 실행되지 않는다(라디오 확인 시점에 이미 확정되므로).
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx` (1개 파일, 함수 1곳)
- **검증(2026-08-13 실행)**: `npx tsc --noEmit` 22개(작업 전후 동일, 신규 0) ·
  `react-scripts test --watchAll=false` 5 suites / **174건 통과**.

### 추가 변경 이력 (2026-08-17 — 필드별 배지에서 "영상 가이드" 스타일 제거)

- **개요**: 바로 위 항목("필드별 글 가이드 배지 부활")으로 필드 배지를 되살린 직후, 빌트인 데모
  영상이 있는 필드는 필드 옆에도 "영상 가이드" 스타일 배지가 뜨는 것을 확인하고 사용자가 이를
  제거해 달라고 요청했다. "영상 가이드"는 스텝 제목 옆(`StepTourBadge`, 스텝당 1개, 총 5개)에만
  있으면 된다는 요구에 따라, 필드 배지는 **글 가이드가 실제로 있는 기능에만**, **항상 "가이드"
  (글) 스타일로만** 뜨도록 좁혔다.
- **수정** (`RequestPage/index.tsx`):
  - `featureGuideKeys` 로드 시 `GUIDE_DEMO_KEYS`(빌트인 데모 키)를 더 이상 합치지 않는다 —
    `guidesAPI.list({ guide_type: 'feature' })` 로 실제 조회되는 `feature_key`(글 가이드가 있는
    기능)만 담는다.
  - `GuideBadge` 헬퍼에서 `isVideo`(`GUIDE_DEMO_KEYS.includes(fk)`) 분기를 제거 — 항상
    `guide-badge` 클래스 + `guide.guide_btn`("가이드") 라벨로만 렌더한다.
  - 더 이상 쓰이지 않는 `GUIDE_DEMO_KEYS` import 제거.
  - **결과**: 데모만 있고 글 가이드가 없는 필드는 필드 배지 자체가 안 뜬다(빈 배지 방지). 데모+글이
    둘 다 있는 필드는 "가이드"(글) 스타일 배지만 뜨고, 클릭하면 기존과 동일하게 `GuideSlidePanel`이
    열려 데모와 글을 함께 보여준다(패널 내부 로직은 변경하지 않음).
- **영향 파일**: `pages/RequestPage/index.tsx`
- **검증(2026-08-17 실행, 원격 세션·Docker 없이)**:

  | 항목 | 작업 전 | 작업 후 |
  |---|---|---|
  | `npx tsc --noEmit`(`error TS` 수) | 8개 | **8개 그대로**(신규 0 — `frontend/` 밖에서 실행하면 다른 tsc 버전이 잡혀 결과가 달라지므로 반드시 `cd frontend` 후 실행 확인) |
  | `react-scripts test --watchAll=false` | 8 suites / 206건 | **8 suites / 206건 통과** |

  ⚠️ 위 8개의 `error TS`는 원본 베이스 커밋(`4685ab0`)에도 그대로 있던 기존 항목(Set 순회
  downlevelIteration 5건 + i18n 타입 2건 + `approvalTable.test.ts` 1건)이며, 이번 세션의 어떤
  변경과도 무관함을 별도 워크트리로 직접 확인했다.

### 추가 변경 이력 (2026-08-17 — 필드별 글 가이드 배지 부활 (스텝 하이라이트 투어와 공존))

- **개요**: `/guide`에서 `feature_key`를 지정해 작성한 "기능" 가이드가 요청서 작성 화면(Step1~5)
  어디에도 노출되지 않는다는 사용자 보고에 따라 원인을 조사했다. 2026-08-15 커밋(`d47ee91`,
  "스텝 단위 하이라이트 가이드 투어" 추가)에서 필드별 `GuideBadge`·`featureGuideKeys`·`slidePanel`·
  `toggleSlidePanel`·`<GuideSlidePanel>` 렌더가 `RequestPage/index.tsx`에서 전부 제거되고 스텝 단위
  투어(`StepTourBadge`/`StepGuideTour`)로만 대체된 것이 원인이었다(의도된 리팩토링이었으나, 그 결과
  `/guide`에 새로 작성하는 글 가이드가 요청서 화면에 반영될 경로가 없어졌다). 사용자 요청에 따라
  필드별 배지를 **복원**했다 — 2026-08-15에 신설된 스텝 단위 하이라이트 투어는 그대로 유지하고,
  같은 자리에 필드별 배지를 나란히 추가해 **두 기능이 공존**한다.
- **복원 범위** (`d47ee91` 이전 구현을 그대로 복원, `data-tour` 속성 등 투어용 마크업은 유지):
  - `RequestPage/index.tsx`: `guidesAPI`·`GuideFeatureKey` import, `featureGuideKeys` state + 로드
    `useEffect`(`guidesAPI.list({ guide_type: 'feature' })`), `slidePanel` state, `toggleSlidePanel`,
    `GuideBadge` 헬퍼(컴포넌트), `GuideSlidePanel` import + 렌더. 각 Step 컴포넌트에 `GuideBadge` prop을
    `GuideTourBadge`와 함께 전달.
  - `Step1.tsx`(8곳): 라인/조합법, 요청 목적, 기타 목적, 참조요청서 Merge, ADI CD 변경, 흐름도,
    뼈찜 조합 영역, 고객/업체명.
  - `StepMap.tsx`(10곳): MAP 유형, 원본 위치(CLONE), REV 여부, C가문, 지도편차(C가문/비C가문 2곳),
    예외구역, X표시, Inter, MAP옵션.
  - `Step2.tsx`(J-ayer, 2곳): 표 제목, +필터 버튼.
  - `Step3.tsx`(O-ayer, 3곳): 표 제목, Partial Shot, TBV/TLV.
  - `Step4.tsx`(BB, 3곳): 자동 채움 버튼, 매핑 적용 버튼, bb 정보(적용 결과) 표 제목.
- **CSS·`GuideSlidePanel`·`guideDemos/*`는 손대지 않았다** — 전부 삭제되지 않고 남아있던 것을
  그대로 재사용했다(`PermissionPage.tsx`가 계속 써 왔으므로 이미 정상 동작 확인됨).
- **영향 파일**: `pages/RequestPage/index.tsx`, `.../components/Step1.tsx`·`StepMap.tsx`·`Step2.tsx`·
  `Step3.tsx`·`Step4.tsx`
- **검증(2026-08-17 실행, 원격 세션·Docker 없이)**:

  | 항목 | 작업 전 | 작업 후 |
  |---|---|---|
  | `npx tsc --noEmit` (`error TS` 수) | 2개(tsconfig 옵션 deprecated 경고, 코드 오류 아님) | **2개 그대로** (신규 0) |
  | `react-scripts test --watchAll=false` | 8 suites / 206건 | **8 suites / 206건 통과** |

  ⚠️ 결재 흐름을 건드리지 않아 `scripts/approval_cases` 러너는 대상 아님. 실제 화면 수동 검증은
  아직 못했다 — 아래 "수동 검증 시나리오" 참고.
- **수동 검증 시나리오**:
  1. `/guide` → "+가이드 작성" → 유형 "기능" 선택 → 스텝(예: "1. 의뢰 상세") → 기능(예: "라인/조합법")
     선택 → 본문 입력 후 저장.
  2. `/request`(신규 의뢰서 작성) → Step1 진입 → "라인/조합법" 라벨 옆에 파란색 "가이드" 배지가
     보이는지 확인(2026-08-17 수정으로 필드 배지는 데모 유무와 무관하게 항상 이 스타일 하나뿐이다 —
     "영상 가이드" 스타일은 필드에는 뜨지 않는다). 클릭 시 화면 오른쪽에서 슬라이드 패널이 열리고
     방금 작성한 글 내용이 보이면 성공. 스텝 제목(📋 의뢰 상세) 옆의 기존 "영상 가이드" 배지(스텝
     전체 하이라이트 투어)는 그대로 남아있어야 하며, 클릭 시 기존과 동일하게 동작해야 한다(회귀 없음).
  3. 가이드를 작성하지 않은 기능(`featureGuideKeys`에 없는 `feature_key`)에서는 배지 자체가 보이지
     않아야 한다(실패 신호: 빈 배지가 보이거나 클릭해도 아무 반응 없음).

### 추가 변경 이력 (2026-08-16 — Step5(BB) 가이드 투어에 "bb 정보" 표 + SP 정렬 그룹 추가)

- ※ **2026-10-28 폐지**: SP 헤더 클릭 정렬과 `s5g3b` 그룹·`bb-sp-sort`·`makeBbSortDemoRows` 는 SP 자동 정렬 도입으로 삭제됐다(§4.1 2026-10-28 항목).
- **개요**: Step5(BB) 하이라이트 가이드 투어의 `s5g3`(`bb 정보 (적용 결과)` 표) 그룹이 그동안 빈 표만 보여줬던 것을, 데모 데이터로 실제 채워진 표를 보여주도록 바꾸고, **SP 헤더 클릭 정렬 기능**을 강조하는 그룹(`s5g3b`)을 새로 추가했다(총 4그룹으로 증가).
- **적용 경로**:
  - `pages/RequestPage/useStepGuideTour.ts`: `UseStepGuideTourArgs`/`BaseSnapshot`에 `bbRows`/`setBbRows` 추가(다른 상태와 동일하게 투어 진입 시 스냅샷, 그룹 전환·종료 시 복원). 신규 헬퍼 `makeBbSortDemoRows()`(기존 `constants.ts`의 `makeTourBbRows()`를 뒤집은 순서 — SP02 → SP01)를 `s5g3`·`s5g3b` 양쪽 그룹의 `onEnter`에서 사용해 "정렬 전" 상태를 보여준다.
  - `pages/RequestPage/components/Step4.tsx`: SP 헤더(`<th>`, 클릭 시 `handleSortBbRows` 호출)에 `data-tour="bb-sp-sort"` 추가.
  - `pages/RequestPage/index.tsx`: `useStepGuideTour({...})` 호출부에 `bbRows`, `setBbRows` 인자 추가.
- **i18n**: `guide.tour.step.groups.s5g3b`(title/desc) ko/en 동시 추가.
- **영향 파일**: `pages/RequestPage/useStepGuideTour.ts`, `pages/RequestPage/components/Step4.tsx`, `pages/RequestPage/index.tsx`, `locales/ko.json`·`en.json`.
- **검증(2026-08-16 실행, 원격 세션·Docker 없이)**:

  | 항목 | 작업 전 | 작업 후 |
  |---|---|---|
  | `npx tsc --noEmit` | 22개 | **22개** (신규 0) |
  | `react-scripts test` | 8 suites / 201건 | **8 suites / 201건 통과** |

  실제 화면(Playwright)에서 Step5 진입 → 영상 가이드 클릭 → `s5g3`에서 bb 정보 표에 SP02·SP01(정렬 전 순서) 2행이 채워져 보이는 것과, `s5g3b`에서 SP 헤더만 단독으로 강조되는 것을 스크린샷으로 확인. ⚠️ 결재 흐름을 건드리지 않아 `scripts/approval_cases` 러너는 대상 아님.

### 추가 변경 이력 (2026-08-16 — J↔O `product_name` 동기화 추가 + J-ayer 가이드 투어 갱신)

- **개요**: 기존에 `layerid`(col_layer) 기준으로 동기화되던 `st`·`new_or_copy`에 이어, **`product_name`(제품 이름)도 같은 방식으로 J-layer↔O-layer 양방향 동기화**하도록 확장했다. 동기화 규칙(참여행 판정, `layerid` 일치, 무조건 덮어쓰기)은 `st`·`new_or_copy`와 완전히 동일하게 맞췄다.
- **적용 경로** (`pages/RequestPage/index.tsx`):
  - `handleJayerChange`/`handleOayerChange`: `propagate` 조건에 `product_name` 추가. J→O 반영 시 대상 O-layer 행의 `step`이 비어있으면 `layerid`로 자동 채움(O-ayer 자체 `product_name` 편집 로직과 동일한 부수효과). O→J 반영 시 대상 J-layer 행은 `item_id`를 초기화하고 `step` 자동 채움 + 바코드(ID) 재조회(`runBarcodeFetch` 재사용)까지 수행 — J-ayer 자체 `product_name` 편집 로직과 동일하게 맞춤.
  - `handleJayerAfterPaste`/`handleOayerAfterPaste`: 붙여넣기용 `layeridSyncMap`의 `SyncFields` 타입에 `product_name` 추가. 반대쪽 표로 반영할 때도 위와 동일한 `step` 자동 채움·`item_id` 초기화·바코드 재조회 부수효과를 적용한다.
  - **같은 표 내부 전파(J→J, O→O)는 기존 `st`·`new_or_copy`와 동일하게 부수효과 없이 값만 복사**한다(다른 표로 넘어갈 때만 `step`/`item_id`/바코드 부수효과 적용).
  - **일괄 버튼(`handleJayer/OayerSetAll`·`handleJayer/OayerResetField`)은 변경하지 않음** — UI에 `product_name` 일괄 버튼이 없으므로 대상 아님.
- **J-ayer 가이드 투어 갱신** (J-ayer만 — O-ayer 쪽 투어는 대칭 그룹을 추가하지 않았다):
  - `components/Step2.tsx`: `제품 이름` 열의 헤더(`<th>`)와 각 행의 `<td>`에 `data-tour="jayer-sync-cols"` 추가(기존 `st`·`new_or_copy` 열과 동일한 값 — 투어 엔진이 `querySelectorAll`로 전부 묶어 하나의 스포트라이트로 표시하므로 별도 그룹 구조 변경은 불필요했다).
  - i18n `guide.tour.step.groups.s3g1b`(ko/en): 제목·설명을 "ST·신규/차용" 2열 → **"ST·신규/차용·제품 이름" 3열**로 갱신하고, 일괄 버튼은 여전히 ST·신규/차용 2열에만 적용된다는 점을 명시.
- **영향 파일**: `pages/RequestPage/index.tsx`, `pages/RequestPage/components/Step2.tsx`, `locales/ko.json`·`en.json`.
- **검증(2026-08-16 실행, 원격 세션·Docker 없이)**:

  | 항목 | 작업 전 | 작업 후 |
  |---|---|---|
  | `npx tsc --noEmit` | 22개 | **22개** (신규 0) |
  | `react-scripts test` | 8 suites / 201건 | **8 suites / 201건 통과** |

  ⚠️ 결재 흐름을 건드리지 않아 `scripts/approval_cases` 러너는 대상 아님.

### 추가 변경 이력 (2026-08-15 — 스텝 단위 하이라이트 가이드 투어 (기존 "영상 가이드" 배지 대체))

- **개요**: 필드마다 흩어져 있던 "영상 가이드" 배지(9개 애니메이션 데모)와 "가이드"(글) 배지를
  **위저드 스텝 제목 옆 배지 1개(총 5개)** 로 통합했다. 클릭하면 슬라이드 패널 대신, **지금 보고
  있는 실제 화면 위에** 스포트라이트+캡션을 그리고 "이전/다음" 버튼으로 수동으로 넘겨보는 방식이다
  (자동재생 없음). 홈 화면의 "전체 가이드"(iframe+모달, `GuideTourModal`)와는 별개 기능 — 그대로 유지.
- **그룹 구성(총 23개, 스텝당 2~7개)** — 이전에 텍스트 배지로 개별 노출되던 필드 설명까지 전부
  이 투어 그룹으로 흡수했다:
  - Step1 의뢰 상세(7): 라인·조합법·제품이름·조리법 / 요청 목적 / 참조요청서 Merge / ADI CD 변경 /
    흐름도 / 뼈찜 조합 영역 / 고객·업체명
  - Step2 MAP(6): MAP 유형 / 원본 위치(CLONE) / REV 여부 / Only C가문 Yes-No / C가문 하위 영역 /
    나머지 옵션 통합(지도편차·예외구역·X표시·Inter·MAP옵션)
  - Step3 J-ayer(3): 표 자동채움 / 체크→비활성화·복원 / +필터 버튼
  - Step4 O-ayer(4): 표(탭+자동채움) / 체크→비활성화·복원 / Partial Shot / TBV·TLV
  - Step5 뼈찜(BB)(3): 자동채움 버튼 / 매핑 패널+적용 / bb 정보(적용 결과) 표
- **조건부로만 나타나는 요소 처리** (`pages/RequestPage/useStepGuideTour.ts`): 참조요청서 Merge·
  ADI CD 변경·CLONE 원본위치·C가문 하위 영역처럼 실제 업무 데이터(`other_purpose`/`map_type`/
  `only_prodc`)에 따라서만 렌더되는 요소는, 투어가 **열릴 때 `detail`(+`jayerChecked`/`oayerChecked`/
  `oayerInfoTab`/`showAutoFillPanel`) 상태를 스냅샷**해두고, 그룹에 진입할 때 필요한 값만 최소한으로
  임시 반영해 실제로 화면에 나타나게 한다. 그룹을 벗어나거나(이전/다음) 투어를 닫을 때는 항상
  스냅샷으로 복원한 뒤 다음 그룹의 패치를 적용해, 되감기·연속 조건부 그룹 사이에서도 상태가 누적되지
  않는다. 사용자가 실제로 작성 중이던 값은 투어가 끝나면 정확히 그대로 남는다.
- **신규 컴포넌트** `components/StepGuideTour.tsx` — iframe 없는 순수 오버레이 엔진. 그룹의
  `selectors`(배열)를 모두 찾아 **합집합 사각형**으로 스포트라이트를 그린다(예: MAP의 "나머지 옵션
  통합" 그룹은 5개 블록을 한 번에 감싼다). 스크롤·리사이즈 시 재측정, Esc·포커스 트랩, 스텝
  인디케이터(`n / 총계`) 포함. 자동재생 타이머 없음 — "다음"을 눌러야만 진행된다.
- **신규 훅** `pages/RequestPage/useStepGuideTour.ts` — 스텝별 23개 그룹 정의(선택자·i18n 캡션·
  조건부 그룹의 `onEnter`)와 스냅샷/복원 상태를 관리.
- **배지 이동**: `GuideBadge`(필드별 영상·글 배지 렌더 헬퍼)와 그 기반이던 `slidePanel` 상태·
  `toggleSlidePanel`·`<GuideSlidePanel>` 렌더·`featureGuideKeys`(글 가이드 존재 여부 조회)를
  `RequestPage/index.tsx`에서 전부 제거했다(요청서 작성 페이지의 모든 필드 배지가 새 투어로
  흡수되어 완전히 미사용 상태가 됐기 때문). **주의**: `components/GuideSlidePanel.tsx`와
  `components/guideDemos/*` 자체는 삭제하지 않았다 — `PermissionPage.tsx`가 `GuideSlidePanel`을
  여전히 쓰고, `guideDemos/*` 9개 컴포넌트는 코드는 남아있으나 더 이상 어디서도 import되지 않는다
  (삭제 여부는 별도 확인 필요, 이번 범위 아님).
- **`data-tour` 신규 부여** — 조건부/미표시 영역을 그룹 대상으로 삼기 위해 추가:
  `bb-entry`·`customer-vendor`(Step1), `map-source-location`·`map-rev`·`map-cfamily-toggle`·
  `map-cfamily-detail`·`map-inter`·`map-options`(StepMap, `map-deviation`은 C가문 분기에도 추가),
  `jayer-table`·`jayer-bulk-actions`(Step2/J-ayer), `oayer-table`·`oayer-bulk-actions`·
  `oayer-partial-shot`(Step3/O-ayer), `bb-autofill-panel`·`bb-mapping-panel`·`bb-table`(Step4/BB).
- **i18n**: `guide.tour.step.done`("닫기") + `guide.tour.step.groups.s{1~5}g{1~7}.{title|desc}`
  (23그룹 × 2 = 46키) ko/en 동시 추가. 기존 `guide.tour.next`/`prev`/`guide.video_btn`은 재사용.
- **영향 파일**: 신규 `components/StepGuideTour.tsx`, `pages/RequestPage/useStepGuideTour.ts` /
  수정 `pages/RequestPage/index.tsx`, `components/Step1.tsx`·`StepMap.tsx`·`Step2.tsx`·`Step3.tsx`·
  `Step4.tsx`, `styles/global.css`(`.step-guide-tour-*`), `locales/ko.json`·`en.json` /
  변경 없음(미사용 방치) `components/GuideSlidePanel.tsx`(PermissionPage 용으로 계속 사용),
  `components/guideDemos/*`
- **검증(2026-08-15 실행, 원격 세션·Docker 없이)**:

  | 항목 | 작업 전 | 작업 후 |
  |---|---|---|
  | `npx tsc --noEmit` | 22개 | **22개** (신규 0, 전부 기존 항목과 동일) |
  | `react-scripts test` | 8 suites / 201건 | **8 suites / 201건 통과** |

  ⚠️ 결재 흐름을 건드리지 않아 `scripts/approval_cases` 러너는 대상 아님. 실제 화면 수동 검증은
  아직 못했다 — 아래 "수동 검증 시나리오" 참고.

### 추가 변경 이력 (2026-08-13 — 기능 가이드 항목 3개 추가 + 영상·글 가이드 동시 노출)

- **개요**: `/guide` 기능별 가이드 지식베이스(`GUIDE_STEP_FEATURES`)에 아직 배지가 없던 위저드
  기능 3개에 가이드 배지를 신설했고, 빌트인 영상 데모와 사용자가 작성한 글 가이드가 같은
  `feature_key`에 함께 있을 때 하나만 보이던 것을 **둘 다(영상 → 글 순서로)** 보이도록 고쳤다.
- **신규 `feature_key` 3개** (`types/index.ts` `GuideFeatureKey`/`GUIDE_STEP_FEATURES`):
  - `step1_ref_doc_merge` — 참조 요청서 Merge(`showMergeBlock` 블록: 참조 있음/없음, Merge,
    BEFORE/AFTER 표). 배지를 블록 상단 소제목에 두어 **조건부 렌더를 그대로 물려받아 해당 목적을
    선택했을 때만** 노출된다.
  - `step1_adi_cd_change` — ADI CD 변경(`isAdiCdSelected` 블록: `AdiCdPanel` 변경전/변경후 스텝 표).
    동일하게 블록 상단 소제목에 배지를 붙여 조건부 노출.
  - `step2_inter` — MAP 단계 Inter 섹션(IN 적용 O/X + Xs/Ys/XYs/없음). 기존 `map_opt_inter` 라벨에
    배지를 붙였다(이 필드 자체는 상시 노출이라 다른 배지들과 동일한 방식).
- **영상+글 가이드 동시 노출** (`components/GuideSlidePanel.tsx`): 이전엔 `GUIDE_DEMOS[featureKey]`가
  있으면 글 가이드 API 조회 자체를 건너뛰어 데모만 보였다. 데모 유무와 무관하게 항상
  `guidesAPI.list({feature_key})`를 조회하도록 바꾸고, 렌더 순서를 **데모 컴포넌트 → (구분선) →
  글 가이드**로 고정했다. 데모·글 둘 다 없을 때만 기존 "내용 없음" 빈 상태를 보여준다(데모만 있고
  글이 없을 땐 빈 상태 문구를 생략해 불필요한 노출을 막는다).
- **i18n**: `guide.feat.step1_ref_doc_merge` / `step1_adi_cd_change` / `step2_inter` ko/en 동시 추가.
- **영향 파일**: `types/index.ts`, `locales/ko.json`·`en.json`,
  `pages/RequestPage/components/Step1.tsx`·`StepMap.tsx`, `components/GuideSlidePanel.tsx`
- **검증(2026-08-13 실행)**:

  | 항목 | 작업 전 | 작업 후 |
  |---|---|---|
  | `npx tsc --noEmit` | 22개 | **22개** (신규 0, 전부 기존 항목과 동일) |
  | `react-scripts test` | 5 suites / 174건 | **5 suites / 174건 통과** |

  ⚠️ 원격 세션이라 Docker 없이 실행했고, 백엔드 변경이 없어 백엔드 테스트는 별도로 돌리지 않았다.

### 버그 수정 (2026-08-13 — CLONE/EXISTING + C가문 Yes 전환 시 X표시 변경 여부가 '수정'으로 잘못 상신됨)

- **증상**: MAP 목적이 `EXISTING`(기등록) 또는 `CLONE`(차용)일 때 C가문(`only_prodc`)을 `Yes`로
  전환하면, 실제로는 아무 값도 입력하지 않았는데도(입력칸이 전부 잠겨 있어 입력 자체가 불가능)
  X표시 변경 여부(`mshot_change`)가 `'수정'`으로 바뀐 채 그대로 상신됐다.
- **원인**: `handleOnlyProdcChange`(`index.tsx`)가 C가문 `Yes` 전환 시 `map_type`과 무관하게
  무조건 `mshot_change: '수정'`을 자동 설정하고 있었다. `EXISTING`/`CLONE`(`isMapRegistered`)은
  MAP 관련 입력칸이 전부 잠겨 사용자가 실제로 값을 바꿀 수 없는데도 이 자동 설정만은 걸렸다.
- **수정**: `setDetail` 콜백 안에서 `prev.map_type === 'EXISTING' || prev.map_type === 'CLONE'`
  여부를 판정해, 이 경우에는 `mshot_change`를 건드리지 않고 기존 값을 그대로 둔다(초기값은
  `INITIAL_DETAIL.mshot_change === '없음'`). `NEW`(신규)일 때는 기존과 동일하게 `'수정'` 자동
  설정을 유지한다 — `NEW`는 입력칸이 잠기지 않아 실제로 X표시 변경이 필요한 경우가 많기 때문이다.
- **범위 밖(의도적으로 유지)**: `ea_value`(예외 구역 값)의 C가문 기본값 연동(300→500)은 실제
  계산된 기본값을 보여주는 용도라 이번 수정과 무관하게 그대로 둔다.
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx` (`handleOnlyProdcChange`, 1개 파일)
- **검증(2026-08-13 실행)**: `npx tsc --noEmit` 22개(작업 전후 동일, 신규 0) ·
  `react-scripts test --watchAll=false` 5 suites / **174건 통과**.

### 버그 수정 (2026-08-13 — J-ayer/O-ayer 기본값을 빈 행 1개 → 빈 배열로 통일)

- **배경**: §바로 위 항목(이력 바로 등록 실패)에서 `applyMapOnlyScope` 하나만 고쳤는데, 같은 "빈 행 1개"
  패턴이 다른 두 곳에도 남아 있어 추가로 정리했다.
- **수정 1 — 컴포넌트 마운트 기본값**(`index.tsx` `jayerRows`/`oayerRows` 최초 `useState`):
  `[makeJayerRow()]`/`[makeOayerRow()]`(빈 행 1개) → `[]`. 신규 문서를 열면 이제 두 표 모두 빈 배열로
  시작한다(투어 모드는 영향 없음 — `makeTourJayerRows()`/`makeTourOayerRows()` 그대로).
- **수정 2 — `process_id`(조리법) 변경 감지 effect의 Only MAP·MAP 삭제 분기**: 여기도
  `[makeJayerRow()]`/`[makeOayerRow()]`로 남아 있던 것을 `[]`로 통일했다. 처음엔
  `detail.request_purpose === ONLY_MAP_PURPOSE` 만 검사해 **MAP 삭제**가 빠져 있었다 — MAP 삭제
  선택 중 조리법을 바꾸면 이 우회를 타지 않고 `fetchJobFileLayerAndPopulateJayer`/
  `fetchOvlLayerAndPopulateOayer` 가 실제로 실행됐다(불필요한 API 호출 + 화면에 보이지 않는 사이
  jayerRows/oayerRows 가 실제 데이터로 잠시 채워짐 — 저장 시점엔 `buildEnrichedForm` 의
  `isMapOnlyScope ? [] : ...` 가 있어 저장값 자체는 항상 안전했다). 조건을 `MAP_DELETE_EDIT_PURPOSE`
  까지 포함하도록 넓혀 **Only MAP·MAP 삭제 둘 다** 재조회 자체가 일어나지 않게 고쳤다.
- **수정 3 — `fetchJobFileLayerAndPopulateJayer`/`fetchOvlLayerAndPopulateOayer`**: API가 빈 결과를
  반환했을 때(`length === 0`) 토스트만 띄우고 표를 그대로 두던 것을, `setJayerRows([])`/
  `setOayerRows([])`를 함께 호출하도록 고쳤다. 이전에는 데이터가 있던 조리법에서 데이터가 없는
  조리법으로 바꾸면 **이전 조리법의 행이 화면에 그대로 남아 있었다**(오조회로 오인하기 쉬운 상태).
  API 예외(네트워크 오류 등)는 기존대로 표를 건드리지 않는다(사용자 입력을 실수로 지우지 않기 위한
  의도적 동작 — 아래 테스트 Case H).
- **검증 방법**: 신규 문서 작성 흐름(라인 → 조합법 → 제품 → 조리법 선택)을 실제로 구동하는 테스트
  `RequestPage/jayerOayerDefault.test.tsx` 신설(10 케이스) — 초기 빈 배열, 데이터 있음/없음 조리법
  선택, 데이터 있음→없음/없음→있음 전환, 서로 다른 데이터 간 전환, API 예외, Only MAP·MAP 삭제 중
  조리법 변경.
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx` (3곳),
  `frontend/src/pages/RequestPage/jayerOayerDefault.test.tsx`(신규)
- **검증(2026-08-13 실행)**: `npx tsc --noEmit` 22개(변경 없음) · `react-scripts test --watchAll=false`
  6 suites / **184건 통과**(기존 174 + 신규 10).

### 버그 수정 (2026-08-13 — Only MAP/MAP 삭제: J-ayer·O-ayer 빈 행 1개로 인한 이력 바로 등록 실패)

- **증상**: MASTER 가 `Only MAP` 또는 `MAP 삭제` 목적을 선택한 뒤(J/O-ayer·Backbone 표를 만지지 않고)
  바로 `📋 이력에 바로 등록`(§4.5, `docs/HISTORY.md`)을 누르면 등록이 되지 않았다.
- **원인**: `applyMapOnlyScope`(`index.tsx`, 목적을 Only MAP/MAP 삭제 로 바꿀 때 실행)가
  `bbRows` 는 `[]`(완전히 빔)로 초기화하면서, `jayerRows`/`oayerRows` 는 실수로
  `[makeJayerRow()]`/`[makeOayerRow()]`(빈 행 **1개**)로 초기화하고 있었다.
  이 빈 행은 `disabled: false`(활성 행)라서, `이력에 바로 등록`이 실행하는 5단계 전체 검증
  (`validate(5)` — st/new_or_copy 필수 체크 등)에 걸려 등록이 막혔다.
  - `상신하기`(`handleSubmitClick`)는 `validate(lastStep)`을 써서 Only MAP/MAP 삭제일 때
    `lastStep=2`라 이 검증 자체를 타지 않으므로 증상이 드러나지 않았다(저장 시점에는
    `jayerRows: isMapOnlyScope ? [] : ...` 로 어차피 빈 배열로 버려졌기 때문에 결과물은 같았다).
  - `이력에 바로 등록`(`handleDirectHistoryClick`)은 `validate(5)`를 고정 호출해서 문제가 드러났다.
- **수정**: `applyMapOnlyScope`의 `setJayerRows([makeJayerRow()])` / `setOayerRows([makeOayerRow()])`를
  `bbRows`와 동일하게 `setJayerRows([])` / `setOayerRows([])`로 변경.
- **부작용**: Only MAP/MAP 삭제에서 다른 목적으로 되돌아갈 때(`applyLeaveMapOnlyScope`)는
  `bbRows`와 마찬가지로 J/O-ayer 도 자동으로 빈 행이 다시 채워지지 않는다 — 표에서
  `+ 행 추가`를 눌러야 한다(기존 `bbRows` 동작과 동일한 대칭이라 새로운 불일치는 아니다).
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx` (1개 파일, 2줄)
- **검증(2026-08-13 실행)**: `npx tsc --noEmit` 22개(작업 전후 동일, 신규 0) ·
  `react-scripts test --watchAll=false` 5 suites / **174건 통과**.

### 추가 변경 이력 (2026-08-12 — MASTER '이력에 바로 등록')

- **개요**: MASTER 가 step 5 에서 `상신하기` 대신 `📋 이력에 바로 등록` 을 눌러, **결재 경로를 전혀
  거치지 않고** 문서를 이력 조회에 올린다. 상신일·결재 완료일은 모달에서 직접 입력한다.
  **사양 전문은 `docs/HISTORY.md` §4.5** 참조.
- **신규 API**: `POST /api/documents/{id}/direct-approve/` — MASTER 전용, `draft` 만.
  `status='approved'` + 완료 기록 `ApprovalStep` 1행 생성. **메일 발송 없음. 마이그레이션 없음.**
- `index.tsx`:
  - 모듈 스코프 `todayISO()` 신설(`toISOString` 은 UTC 기준이라 쓰지 않는다).
  - `canDirectHistory` — `role='MASTER'` && `!isPeerReviewMode` && `editDocStatus ∈ {null, 'draft'}`.
  - `handleDirectHistoryClick`(검증 후 모달 열기) · `handleDirectHistoryRegister`(저장 → 등록 → `/history`).
  - `buildEnrichedForm` 에 **4번째 optional 인자 `submittedDate`** 추가. 제목 끝의 `_요청서_YYMMDD`
    를 만드는 로직은 `titleDateStr(isoDate?)` 로 분리했고, **인자를 주지 않으면 종전대로 오늘 날짜**다
    → 기존 호출부(임시저장·자동저장·상신·재상신·peer) **동작 불변**.
- **검증에서 생략하는 것은 결재선 입력뿐**이다 — 지정 PL·후결자·통보자. 5단계 위저드 필수값과
  서버측 Backbone 매핑 검증은 상신과 완전히 동일하게 적용된다.
- **i18n**: `request.direct_history*` 7키 ko/en 동시 추가.
- **영향 파일**: `backend/api/views.py`, `backend/api/tests.py`, `frontend/src/api/client.ts`,
  `pages/RequestPage/index.tsx`, `locales/ko.json`·`en.json`, `docs/HISTORY.md`
- **검증(2026-08-12 실행)**:

  | 항목 | 작업 전 | 작업 후 |
  |---|---|---|
  | `npx tsc --noEmit` | 22개 | **22개** (파일별 분포 동일 — 신규 0) |
  | `react-scripts test` | 5 suites / 124건 | **5 suites / 124건 통과** |
  | 백엔드 `manage.py test api` | 279건 | **288건 OK** (신규 `DirectHistoryRegisterTest` 9건) |

  ⚠️ `tsc` 베이스라인은 이 문서 §4 에 적힌 24개가 아니라 **작업 직전 실측 22개**였다.
  (`VOCPage.tsx` 2건이 그 사이 해소됨 — 베이스라인은 고정 상수가 아니라는 §3.2 원칙대로 매번 실측할 것)

### 추가 변경 이력 (2026-08-12 — Backbone 조합 영역 조건부 필수 + J/O-ayer st·new_or_copy 필수)

- **Backbone 조합 영역(`bb_entries`)이 STEP1 무조건 필수에서 조건부 필수로 바뀌었다.**
  이 값이 실제로 필요한 문서는 **J-ayer 표에 `st` 가 'O 계열'인 활성 행이 있는 문서**뿐인데,
  기존에는 그와 무관하게 STEP1 을 벗어나려면 위치·제품·조리법 3칸을 반드시 채워야 했다.
  - **판정 근거는 J-ayer 표 하나뿐이다** — O-ayer 는 보지 않는다. 활성 행(`!disabled`)만 본다.
  - **'O 계열' = `'O'` 또는 `'O (D)'`** (`isStO`, `constants.ts`). 표의 st 선택지는 이 둘과 `'X'` 셋뿐이다.
  - `new_or_copy`(신규/차용)는 **판정에 쓰지 않는다.** `기등록`·`layer삭제` 는 st 가 자동으로 `'X'` 가 되고,
    신규/차용 행은 st 가 O 로 따라오므로 st 하나로 충분하다.
  - 순수 헬퍼 3종을 `helpers.ts` 에 추가했다(단위테스트 `helpers.test.ts` 동봉):
    `requiresBbEntries(jayerRows)` / `findBbEntryViolations(entries, required)` / `findEmptyStNocViolations(rows)`.
- **검증 시점과 차단 동작**
  | 단계 | 검사 |
  |---|---|
  | STEP1 → 2 | 필수 여부와 무관하게 **일부만 채운 항목**만 막는다(3칸 중 일부만 채운 값은 언제나 오류). 필수 상태로 되돌아온 경우엔 완전 입력을 요구한다. |
  | STEP3 → 4 | J-ayer 기준으로 처음 판정. 필수인데 미완성이면 **모달 없이 STEP1 로 즉시 이동** + 에러 토스트 + 해당 항목 스크롤·강조. |
  | STEP5 상신 | 초안 복원 등으로 단계를 건너뛴 경로 대비 안전망(동일 검사 반복). 여기서 막혀도 STEP1 로 이동한다. |
  - 이동 방식: `validate()` 가 `redirectStep?: number` 를 함께 반환하고, `goToStep`·`handleSubmitClick` 이 그 값으로
    `setStep` 한다. **`bb_entries` 오류 하나만 남았을 때만** 이동한다 — 다른 오류가 섞여 있으면 그 오류는 현재
    단계에서 고쳐야 하므로 이동하지 않는다.
  - `validate(1)`·`validate(4)` 에 있던 **`isOnlyMap`/`isAdiCdOnly` 우회 분기 중 Backbone 몫은 제거**했다.
    그 문서들은 J-ayer 에 O 행이 생기지 않아 조건 자체로 걸러진다(§ADI CD 절의 "우회 대상 2곳" 중 첫 항목이 없어졌다).
  - **STEP1 라벨의 `*` 는 동적**이다 — 필수일 때만 `*`, 아닐 때는 안내 문구(`bb_entries_optional_hint`)를 보여준다
    (`Step1.tsx` prop `bbEntriesRequired`, CSS `.form-label .form-hint`).
- **J/O-ayer 표의 `st`·`new_or_copy` 공란 금지**: 활성 행은 두 값을 반드시 채워야 한다(`findEmptyStNocViolations`).
  검증 시점은 차용 행 검증과 같다(J = STEP3→4, O = STEP4→5, 상신 시 재검사). 에러 표시도 같은 방식 —
  행별 키 `jayer_stnoc_${id}_st`/`_new_or_copy`(O 는 `oayer_stnoc_*`)로 해당 셀에 빨간 테두리 + `field-error-target`
  스크롤, 안내는 토스트(`jayer_stnoc_required`/`oayer_stnoc_required`, count 보간) 하나로만.
- **`layer삭제` 행의 `st` 잠금**: `layer삭제` 는 st 가 항상 `'X'` 다(선택 시 자동 설정은 기존 동작).
  이제 **셀 편집(`disabled`)과 붙여넣기(`isLayerCellLocked` 의 `col === 'st'`) 양쪽에서 값을 바꿀 수 없다.**
  J·O-ayer 표 모두 적용. 같은 행의 다른 컬럼은 그대로 편집 가능하다.
- **신규 i18n 키** (ko/en 동시): `request.bb_entries_optional_hint` / `bb_entries_required` / `bb_entries_partial`
  / `stnoc_field_error` / `jayer_stnoc_required` / `oayer_stnoc_required`.
- 백엔드 변경 없음(마이그레이션 없음).

### 추가 변경 이력 (2026-08-12 — MAP 삭제 단순화 / ADI 버튼 제거 / 상신 모달 확대 / 예외 구역 기본값 / 영업·기술지원 합의자)

#### ① 요청 목적 'MAP 삭제/수정' → 'MAP 삭제'

- 요청 목적에서 **'수정'을 제거**하고 저장값을 `MAP 삭제` 로 변경했다.
  - 프론트: `constants.ts` `MAP_DELETE_EDIT_PURPOSE` / `OPTION_REQUEST_PURPOSE`
  - 백엔드: `models.py` `RequestDocument.MAP_DELETE_EDIT_PURPOSE`
  - ⚠️ 두 값은 **항상 같아야 한다** — 다르면 결재 경로(`mailer.route_agents_for`) 판정이 깨진다.
- `map_type` 후보가 `삭제` 하나뿐이라, 목적 선택 시 **자동 고정**한다(`applyMapOnlyScope`).
  예전에는 후보가 2개라 사용자가 StepMap 에서 직접 골라야 했다.
- `MAP_TYPE_EDIT_REQ('수정')` 상수와 i18n 키(`map_type_edit_req`, `map_change_reason_edit`)를 삭제했다.
- 상세보기 이유 라벨도 `MAP 삭제 이유` 하나로 통일(`PagedDetailView`).

#### ② StepMap 의 ADI 버튼 제거

- `map_type` 버튼 목록에서 `ADI` 를 뺐다. 기타 목적 **'ADI CD 변경'이 `map_type='ADI'` 로
  자동 고정하는 동작은 그대로**이며, 고정된 동안은 버튼 대신 안내 문구(`map_type_adi_fixed`)를 띄운다.

#### ③ 상신 모달 확대

- `maxWidth` 520px → **1040px**(상수 `SUBMIT_MODAL_MAX_WIDTH`).
- 공용 `.modal-body { max-height: 82vh }` 는 **건드리지 않고**, `Modal` 에 `bodyStyle` prop 을
  새로 만들어 이 모달에만 최소 높이(62vh)를 준다 — 다른 모달에 영향이 없다.
- 특이사항 textarea `rows` 3 → **10**, 세로 리사이즈 허용.

#### ④ 예외 구역(ea_change) 기본값을 C가문 여부에 연동

| only_prodc | 기본값 |
|---|---|
| `No` (일반) | **300** |
| `Yes` (C가문) | **500** |

- `변경 없음` 선택지 라벨에 적용 기본값을 함께 표시한다(`no_change_with_default`, 예: `변경 없음(300)`).
- 값 칸을 **숨기지 않고 표시한 뒤 잠근다** — 실제로 저장되는 기본값이 보이도록 한 것이다.
- C가문 Yes/No 를 전환하면 `변경 없음` 상태일 때만 기본값을 함께 갱신한다.
  `변경 있음`이면 사용자가 직접 넣은 값이므로 건드리지 않는다.
- 상수: `EA_NO_CHANGE` / `EA_HAS_CHANGE` / `EA_DEFAULT_NORMAL` / `EA_DEFAULT_PRODC` / `eaDefaultValue()`
- ⚠️ 백엔드 `RequestDocument.EA_*` 와 **같은 값**이어야 한다(합의자 필수 판정이 양쪽에서 동일해야 함).

#### ⑤ Only MAP · MAP 삭제: J-ayer·O-ayer·Backbone 단계 차단 (2026-08-12)

- 이 두 목적은 원래도 저장 시 `jayerRows/oayerRows/bbRows` 를 **빈 배열로 버렸는데**,
  화면에서는 그 단계에 들어가 입력까지 할 수 있어 "입력했는데 사라진다"는 혼란이 있었다.
- 이제 **단계 자체를 막는다** — `lastStep = 2`(MAP 정보)이고, 2단계 하단 버튼이 `다음 →` 대신
  **`📤 상신`** 이 된다. 상세 규칙은 위 **§2.4 단계 이동 규칙** 참조.
- 인디케이터의 3·4·5 는 숨기지 않고 흐리게 남긴다(`WizardIndicator.disabledSteps`).
- ⚠️ 기타 목적 **'ADI CD 변경'(`isAdiCdOnly`)은 이번 범위가 아니다.** 같은 자리에서 3·4단계 검증을
  건너뛰지만(`validate`), 단계 이동은 종전대로 열려 있다.

#### ⑥ 영업/기술지원 합의자(SA) — 신설 결재 단계

작성자가 **상신 모달에서 PL 권한자 중 지정**하는 결재 단계다. 자세한 결재 흐름은
`docs/APPROVAL.md` **Case P** 참조.

- 저장 위치: `detail.sales_agreers` (`[{loginid, name}]`), 미지정 사유는 `detail.sales_agreer_none_reason`
- **지정 필수 조건**(`requiresSalesAgreer` / `RequestDocument.requires_sales_agreer`):
  `ea_change === '변경 있음'` **이고** `ea_value` 가 기본값(300/500)과 **다를 때**.
  이때 합의자 1명 이상 또는 미지정 사유가 없으면 상신이 막힌다.
- **(2026-10) `변경 있음` + 기본값은 상신 불가**: 예외 구역을 `변경 있음`으로 두고 값이 기본값(300/500)과
  **숫자로 같으면**(`300`·`300.0`·`0300`·공백 포함) 합의자 필수가 아니라 **상신 자체가 막힌다** — "바꿨다"고
  선택했는데 값은 그대로라 읽는 사람에게 혼란을 주기 때문이다. 기본값을 쓰려면 `변경 없음`을 고른다.
  - 프론트: `validate()`(`index.tsx`)가 `isEaDefaultValue()`(`constants.ts`, 신규)로 판정해 `errors.ea_value`
    에 `request.ea_value_same_as_default`(ko/en 신규, `{{value}}`=적용 기본값) 문구를 넣는다. 임시저장은 막지 않는다.
  - 백엔드: `submit`/`resubmit`/`requester_resubmit` 가 같은 기준으로 400 을 돌려준다(API 직접 호출 우회 차단).
  - `requiresSalesAgreer`/`requires_sales_agreer` 도 같은 숫자 비교를 쓴다(`300.0` 은 기본값 취급).
  - 이미 상신된 문서·임시저장 문서는 건드리지 않는다. 임시저장본은 다음 상신 시점에 오류를 만난다.
- 재상신 시 이전 회차 지정이 모달에 그대로 채워지고, 작성자가 바꿀 수 있다.
- **UI — 2026-08-13 개선**: 이전에는 `ea_value` 변경 여부와 무관하게 합의자 블록이 **항상** 표시되고, 검색
  입력과 '지정하지 않는 사유' 입력이 **동시에** 보였다. 이제는:
  - 블록 자체가 `requiresSalesAgreer` 일 때만(`ea_value`가 기본값과 다를 때만) 나타난다.
  - 블록 안에 **"합의자 없음" 체크박스**(`salesAgreerNone` state, 신규)를 추가해 검색·선택 UI 와
    사유 입력을 **상호 배타적**으로 만들었다 — 체크 해제(기본) 시 합의자 검색·선택만, 체크 시 사유
    입력만 보인다. 체크 시 이미 선택된 합의자는 비운다(`setSalesAgreers([])`).
  - 편집/재상신 로드 시 `sales_agreers`가 비어있고 `sales_agreer_none_reason`이 있으면
    `salesAgreerNone`을 `true`로 복원한다.
  - 저장 데이터 형태·검증 로직(`requiresSalesAgreer`, 백엔드 `requires_sales_agreer`)은 변경 없음 —
    화면 표시 방식만 바뀌었다.
  - 신규 i18n 키: `request.sales_agreer_none_toggle`(ko/en). 더 이상 쓰이지 않게 된
    `request.sales_agreer_help`는 제거했다(블록이 항상 필수 상태로만 보이므로 비필수용 문구가 불필요해짐).
- **(2026-10) 미지정 사유 저장 조건**: `index.tsx` 의 `buildEnrichedForm` 이 `detail.sales_agreer_none_reason` 을
  **`requiresSalesAgreer` 이고 합의자 0명일 때만** 저장한다(그 외 `''`). 사유를 입력했다가 예외 구역 값을
  기본값으로 되돌려도 사유가 데이터에 남지 않는다.
- **(2026-10) 합의자 필수 해제 시 입력 전체 초기화**: `requiresSalesAgreer` 가 `true`→`false` 로 바뀌는 순간
  (예외 구역을 `변경 없음`으로 전환 · 값을 기본값으로 되돌림 · C가문 전환으로 기본값 300↔500 이 바뀜)
  `index.tsx` 의 effect 가 `salesAgreers`(지정한 합의자)·`salesAgreerSearch`(검색어)·`salesAgreerNoneReason`
  (미지정 사유)·`salesAgreerNone`('합의자 없음' 체크)을 **모두 비운다**. 이전에는 합의자 블록이 사라져도
  `salesAgreers` 가 남아, 사용자가 볼 수도 지울 수도 없는 SA 가 `detail.sales_agreers` 로 저장돼 SA 결재 단계로
  상신됐다. 다시 필수가 돼도 이전 지정·사유는 **복구되지 않는다**(처음부터 다시 입력).
  - `true`→`false` **전환만** 감지한다(`prevRequiresSalesAgreerRef`). 문서를 불러올 때(처음부터 `false` 이거나
    `false`→`true`)는 저장된 지정을 건드리지 않는다 — 합의자 블록이 항상 보이던 구버전에서 선택으로 지정된
    SA 가 불러오자마자 지워지지 않게 하기 위해서다.
  - 별개로, 합의자 블록에서 '합의자 없음'을 체크하면 지정한 합의자가 비워지는 동작은 종전부터 있다
    (체크 해제 시에는 사유가 비워진다).
  - 서버는 필수 여부와 무관하게 `detail.sales_agreers` 를 SA 단계로 만드는 기존 동작 그대로다(API 직접 호출은
    이 초기화의 대상이 아니다).
  - 테스트: `RequestPage/salesAgreerAutoClear.test.tsx`(Only MAP 문서로 예외 구역을 토글하며 검증).
- **(2026-10) 결재 경로 탭 표시**: 사유는 상신 시 서버가 회차별로 따로 기록해
  (`RequestDocument.sales_agreer_none_reasons`, `docs/APPROVAL.md` Case P) 결재 현황 상세의
  '결재 경로' 탭 SA 행에 그 회차의 사유로 보인다.


### 추가 변경 이력 (2026-08-11 — 임시저장 재진입 시 `source_partid` 유실 수정 + 왕복 테스트 신설)

- **문제**: 임시저장(또는 반려) 문서를 `편집`으로 다시 열면 **원본 제품 이름(`source_partid`)이 항상
  빈 값**이 됐다. `map_type='CLONE'` 문서에서는 상신 필수값이라, 그대로 임시저장하면 DB 값까지
  덮어써 영구 유실됐다.
- **원인**: `index.tsx` 의 `[detail.source_line]` effect 하나만 다른 연쇄 초기화 effect
  (라인·조합법·제품·조리법)와 달리 **`isLoadingEditRef` 로드 가드가 없었다.** 편집 로드가
  `source_line` 을 채우는 순간 effect 가 돌아 하위 값을 초기화했다.
- **수정**: 해당 effect 의 `setDetail(... source_partid: '')` 를 `if (!isLoadingEditRef.current)` 로 감쌌다.
  **사용자가 직접 원본 위치를 바꿀 때의 초기화는 변경 없음** — `source_line` select 는
  `handleDetailChange`(`index.tsx:1393`)를 쓰고, 이 핸들러가 먼저 로드 가드를 해제한다.
  옵션 fetch(`getMapNames`)·`sourcePartIdOptions` 갱신은 종전 그대로 무조건 수행한다.
- **범위**: 프론트 1개 effect. 백엔드·마이그레이션·저장 payload 구조·i18n **변경 없음.**
- **신규 테스트**: `pages/RequestPage/draftRoundTrip.test.tsx` (5건) — 「모든 항목을 채운 문서를
  편집 모드로 로드 → 곧바로 임시저장」의 payload 를 `detail` **전 항목 단위로 비교**해 유실을 잡는다.
  후속 기능 추가 때도 이 테스트가 왕복 유실을 자동으로 잡아 준다.
  - ⚠️ `RichTextEditor` 는 tiptap(ESM)이라 jest 가 파싱하지 못해 **mock 으로 대체**한다.
  - ⚠️ CRA jest 설정이 `resetMocks: true` 라 `jest.fn` 구현이 매 테스트마다 지워진다 →
    API mock 은 **평범한 함수**로 둔다.
- **검증(2026-08-11 실행)**:

  | 항목 | 작업 전 | 작업 후 |
  |---|---|---|
  | `npx tsc --noEmit` | 24개 | **24개** (파일별 분포 동일 — 신규 0) |
  | `react-scripts test` | 4 suites / 119건 | **5 suites / 124건 통과** |
  | 백엔드 `manage.py test api` | 256건 OK | **256건 OK** |

- **함께 발견했으나 고치지 않은 건**: 저장된 필터가 켜져 있으면 **다시 열기만 해도**
  `detail.tbvtlv_entries` 가 삭제된다 → `docs/DATA_FLOW_AUDIT.md` **R-10** 참조(처리 방침 미정).

### 추가 변경 이력 (2026-08-11 — 특이사항·변경 요청 목적 입력 개방 / 상세보기 역할 조건 정리)

- **Step1 `change_purpose_note`(특이사항·변경 요청 목적) 입력 개방**
  (`components/Step1.tsx`): `disabled={disableOptional}` → `disabled={!canSelectPurpose}`.
  이제 요청 목적이 `Only MAP` · `MAP 삭제/수정` 이어도 **입력할 수 있다.**
  잠기는 조건은 라인·조합법·제품 이름·조리법 미선택(`!canSelectPurpose`) **하나뿐**이다.
  - **초기화 동작은 변경 없음**: `Only MAP`/`MAP 삭제/수정` 으로 **전환**하면
    `applyMapOnlyScope`(`index.tsx`)가 `change_purpose_note` 를 `''` 로 되돌린다.
    전환 확인 모달 판정(`mapOnlyScopeHasData`)에도 이 필드가 그대로 포함된다.
    → 입력은 가능하되 목적을 바꾸면 비워지므로, **목적을 먼저 고르고 나서 작성**해야 한다.
  - `disableOptional`(기타 목적·흐름도·Backbone·참조 요청서)은 **무변경**.
- **상세보기 `change_purpose_note` 노출 조건 정리**
  (`components/PagedDetailView.tsx`): `((isO && !isR && !isJ) || role === 'MASTER' || isPL || isP)`
  → `detail.change_purpose_note` 유무만 판정. `isP`/`isR`/`isJ`/`isO` 가 모두 `true` 상수라
  기존 조건식은 **항상 참인 죽은 코드**였다(전원 공개 동작은 그대로 유지 — 화면 변화 없음).
  이 조건식이 유일한 사용처였던 `isPL` 상수도 함께 제거했다.

### 추가 변경 이력 (2026-08-11 — 뼈찜(bb_ref) 항목 상세보기 용어 연동)

- **문제**: 상세보기(`components/PagedDetailView.tsx` `buildBbValue`)가 뼈찜 항목을
  `[1] 위치: … / 제품: … / 조리법: …` 로 **한국어 라벨을 하드코딩**하고 있어,
  작성 화면(Step1)이 쓰는 i18n 용어와 어긋나고 영어(en) 전환 시에도 한국어로 고정됐다.
- **수정**: 라벨 3개를 Step1(`components/Step1.tsx:442/454/465`)과 **동일한 키 그대로** 사용하도록 교체.

  | 필드 | i18n 키 | ko | en |
  |---|---|---|---|
  | `entry.location` | `request.bb_ref_line` | 뼈찜 위치 선택 | Bone Stew Location |
  | `entry.product` | `request.bb_ref_part_id` | 뼈찜 제품 이름 선택 | Bone Stew Product Name |
  | `entry.process_id` | `request.bb_ref_process_id` | 뼈찜 조리법 | Bone Stew Cooking Method |

- **범위**: 라벨(표시 문자열)만 변경. 저장 값(`location`/`product`/`process_id`)·데이터 구조·백엔드·마이그레이션 **변경 없음**.
  i18n 키도 **신규 추가 없이 기존 키 재사용**이다.
- `buildBbValue` 는 상세 칩(`bb_status`)과 **'이력 확인' 모달(회차별 값 비교)** 이 공유하므로 두 곳에 함께 반영된다.
- **연동 상태 전수 확인 결과**: 뼈찜 정보 표 헤더(`col_bb_process_id`/`col_bb_partid`/`col_bb_layer`/`col_bb_stepseq`/`col_bb_step`)와
  칩 제목(`bb_status`)은 이미 i18n 연동되어 있었다. `bb_entries` 를 표시하는 상세 화면은 `PagedDetailView.tsx` **한 곳뿐**이다.
- **미조치(요청 범위 밖, 기록만)**: 같은 파일의 `buildMapValue`/`buildEaValue` 는 `변경:`·`사유:`·`값:` 을 여전히 하드코딩한다.
  `RequestPage/constants.ts` 의 `bb_zone: '존재'` 는 라벨이 아니라 **저장 값**이라 i18n 대상이 아니다.

### 추가 변경 이력 (2026-08-10 — 단계 인디케이터 탭 클릭 이동)

- **개요**: '다음'/'이전' 버튼으로만 가능하던 단계 이동에 **상단 인디케이터 탭 클릭**을 추가했다.
  뒤로는 자유, 앞으로는 사이 단계가 모두 검증을 통과할 때만 이동한다. 규칙 전문은 **§2.4** 참조.
  **백엔드·마이그레이션·`validate()` 본문·Step 컴포넌트 변경 없음.**
- `index.tsx`: `goToStep(target)` 신설(단계 이동 단일 진입점) + `startStepMove`/`resumePendingStep`.
  기존 `handleNextStep`/`handlePrevStep` 은 `startStepMove(step±1)` 로 위임하는 한 줄 래퍼가 됐다
  — **'다음'/'이전' 버튼 동작은 완전히 동일**하다(검증 → 관문 모달 → 이동 순서 보존).
  `pendingStepTarget` state · `ackedStepGatesRef` ref 신설, `scrollToFirstError(atStep = step)` 인자화.
- `components/WizardIndicator.tsx`: optional `onStepClick`/`stepTitle` 추가(미지정 시 기존 동작).
- `styles/global.css`: `.wizard-step.clickable` 커서·hover·`:focus-visible` 추가(기존 `.wizard-step` 불변).
- **i18n**: `request.step_move` 1키 ko/en 동시 추가(툴팁).
- **구현 중 발견해 설계로 막은 함정 2건** — 둘 다 여러 단계를 한 번에 건너뛸 때만 나타난다:
  1. 관문 모달 `onConfirm` 이 `handleNextStep(true)` 처럼 **목적지를 `step+1` 로 고정**하고 있어
     점프 목적지가 유실됨 → `pendingStepTarget` 으로 해결.
  2. `ConfirmModal` 이 `onConfirm(); onClose();` 를 연달아 부르는 구조라, step1 관문 확인 후
     이어서 뜬 step4 관문의 상태를 `onClose` 가 되돌려 **두 모달이 무한 반복**됨
     → 확인 기록(`ackedStepGatesRef`)을 `startStepMove` 에서만 비우도록 해결.
- **테스트**: `components/WizardIndicator.test.tsx` **신규 11건** — 코드베이스 최초의 컴포넌트
  테스트다. `setupTests.ts` 가 없어 `jest-dom` 매처가 등록되지 않으므로 **전역 설정 파일을 만들지
  않고 표준 DOM 단언만** 쓴다(다른 테스트 영향 0). 커버: prop 미지정 시 기존 동작 보존 ·
  현재 단계 제외 · 클릭 시 단계 번호 · Enter/Space · 그 밖의 키 무반응 · 툴팁 · done/active 회귀.
- **검증(2026-08-10 실행)**:

  | 항목 | 작업 전 | 작업 후 |
  |---|---|---|
  | `npx tsc --noEmit` | 24개 | **24개** (파일별 분포 동일 — 신규 0) |
  | `react-scripts test` | 3 suites / 84건 | **4 suites / 95건 통과** |
  | 백엔드 `manage.py test api` | — | **201건 통과 (OK)** |
  | `react-scripts build` | 실패(`Navbar.tsx:227`) | **실패(동일)** — 선행 이슈, 무관 |

  ⚠️ RTL 13 + React 18 조합에서 `ReactDOMTestUtils.act is deprecated` 경고가 뜨지만
  **테스트는 전부 통과**한다. 라이브러리 버전 문제라 이번 범위에서 손대지 않았다.
- **자동 테스트 한계**: `goToStep` 의 이동 판정 자체는 `setErrors` 부작용이 있는 `validate()` 에
  의존해 순수 함수 단위 테스트로 분리할 수 없다. 억지 추상화 대신 **수동 시나리오 검증을
  핵심**으로 둔다(재검증·다단계 점프·관문 모달 연속 경로).

### 추가 변경 이력 (2026-08-07 — J-ayer 정보 '검토 항목' 서브탭 + 마스터 목록 동기화)

- **개요**: 의뢰 상세 'J-ayer 정보' 탭에 `JOB Layer 목록` / `검토 항목` 서브탭을 추가했다.
  검토 항목은 **전역 마스터 목록의 문서별 사본**이며, 검토자 지정·확인 상태는 그 의뢰서에만 남는다.
  결재선(`ApprovalStep`)과 분리돼 있어 **결재 경로 탭·결재 현황 목록에는 나타나지 않는다.**
- **채우기 시점**: 문서에 **J 단계가 생성되는 순간** 마스터 활성 항목을 복사한다(제목만).
  J 단계를 거치지 않는 경로(Only MAP 등)에는 항목이 생기지 않는다.
- **전파**: 어느 문서에서든 추가·제목수정·삭제하면 마스터와 **결재 진행 중이고 현재 회차 J 단계가
  대기인 다른 문서**에 함께 반영된다. 결재가 끝난 문서는 그 시점 목록으로 굳는다.
  삭제는 이미 확인한 검토자가 있는 다른 문서 사본을 건드리지 않는다.
- **재상신**: 항목·검토자는 남고 확인 상태만 초기화되며, 새 회차 J 단계가 열릴 때 마스터를 따라잡는다.
- **결재 현황 MY 탭**: '내가 검토자인 미확인 항목 ≥ 1' 조건이 기존 조건과 **OR** 로 합쳐졌다.
- **영향 파일**: `backend/api/review_items.py`(신규·정책 단일 소스), `models.py`, `serializers.py`,
  `views.py`, `migrations/0018_*.py`, `frontend/src/components/ReviewItems.tsx`(신규),
  `PagedDetailView.tsx`, `pages/ApprovalPage.tsx`, `pages/HistoryPage.tsx`, `api/client.ts`,
  `types/index.ts`, `locales/ko.json`·`en.json`, `styles/global.css`
- **상세 사양·인가·API 목록**: `docs/APPROVAL.md` §10

### 추가 변경 이력 (2026-08-06 — 마이그레이션 leaf 충돌 해소 + 0009 번호 예약)

- **개요**: 기존 마이그레이션 그래프에 leaf(끝 노드)가 2개 있어(`0013_alter_approvalstep_action`,
  `0013_alter_mailnotification_event_type` 이 같은 부모 `0012_design_rule_overrides` 를 가리킴)
  `manage.py test`/`migrate` 가 `CommandError: Conflicting migrations detected` 로 **아예 실행되지
  않는** 상태였다. 두 파일이 서로 다른 브랜치에서 각각 만들어져 병합된 결과다.
- **재정렬**(전부 `git mv` 로 이력 보존, `dependencies` 를 새 체인에 맞게 갱신):

  | 이전 | 이후 |
  |---|---|
  | `0009_alter_approvalstep_agent` | → `0010_alter_approvalstep_agent` |
  | `0010_designrule` | → `0011_designrule` |
  | `0011_alter_mailnotification_event_type` | → `0012_alter_mailnotification_event_type` |
  | `0012_design_rule_overrides` | → `0013_design_rule_overrides` |
  | `0013_alter_mailnotification_event_type`(08-05 04:19 생성) | → `0014_alter_mailnotification_event_type` |
  | `0013_alter_approvalstep_action`(08-06 00:47 생성) | → `0015_alter_approvalstep_action` |

- **`0009` 번호는 비워둔다**: 사내 메신저(Knox 채팅방/알림) 기능이 추가되면서 생길 `UserProfile`
  마이그레이션 자리다. 보안상 이 저장소에는 내용을 넣지 않는다. 그때까지 `0010`(재정렬 전 `0009`)은
  그대로 `0008` 을 의존성으로 유지한다 — 존재하지 않는 파일을 가리키면 이 저장소 단독으로 `migrate`
  가 깨진다. `0009` 파일이 실제로 추가되는 시점에 `0008→0009`, `0009→0010` 의존성 연결은 **그
  작업에서 함께** 처리해야 한다.
- **모델 필드 변경 없음** — 순서만 바뀐 것이라 이미 옛 번호로 배포된 DB 에도 안전하다
  (`makemigrations --check --dry-run` → `No changes detected` 확인).
- **다른 문서의 번호 참조도 함께 갱신**: 이 파일 §4.1 2026-08-05 항목(`0013`→`0014`),
  `docs/HOME_STATS.md` §8(`0012`→`0013`). `docs/E2E_TEST_AND_BUGS.md` B-48 의 `0012_design_rule_overrides`
  언급은 **2026-08-04 원문 보존 기록**이라 손대지 않았다(당시 실측 그대로 남겨야 하는 이력).
- **검증**: `makemigrations --check --dry-run` → `No changes detected`. `showmigrations` → 단일
  체인, leaf 1개. 이후 처음으로 백엔드 테스트 실행 가능해짐 — 187건 중 184건 통과(실패 3건은
  마이그레이션과 무관한 선행 버그, 세션 시작 전 커밋에서도 동일하게 실패함을 별도 워크트리로 확인).

### 추가 변경 이력 (2026-08-06 — 요청 목적 'MAP 삭제/수정' + 기타 목적 '연구소 제품')

- **개요**: 요청 목적에 `MAP 삭제/수정` 을, 기타 목적에 `연구소 제품` 을 추가했다. 계획·인터뷰
  과정과 결재 경로 다이어그램은 `docs/map_delete_edit_mockup.html`(mock 계획서, 확정본 v2) 참조.

- **연구소 제품** — `Only MAP` 전용 기타 목적. 결재 경로는 바꾸지 않는다(**Only MAP 경로 그대로**,
  PL→R→후결자). 선택 시 기존 C가문(`only_prodc=Yes`) 후결자 메커니즘을 그대로 켤 뿐이다 — 새로
  만든 결재 로직은 없다.
  - `index.tsx`: 파생 플래그 `isLabProduct`/`requiresPostApprover`(= C가문 **또는** 연구소 제품)
    신설. 후결자 관련 조건 3곳(저장 payload·상신 차단·UI 노출)을 `only_prodc==='Yes'` 단일 비교에서
    이 플래그로 교체.
  - `Step1.tsx`: 기타 목적 버튼 잠금을 항목별로 분리(`otherPurposeDisabled`) — `연구소 제품`은
    `Only MAP` 일 때만 열리고 다른 목적에서는 이것만 잠긴다(나머지 6개는 반대).
  - `Only MAP` 을 해제하면 확인 모달 후 `연구소 제품`·지정한 후결자를 함께 초기화한다
    (`applyLeaveMapOnlyScope`). `연구소 제품`만 껐다 켜도 후결자는 함께 초기화된다.
  - **백엔드**: `RequestDocument.requires_post_approver()`(C가문 또는 연구소 제품) 신설,
    `_validate_post_approvers`·`remove_post_approver` 두 곳 모두 이 헬퍼로 판정(후자는 처음엔
    누락했다가 발견해 별도 수정 — `docs/APPROVAL.md` §6-9·Case O 참조).

- **MAP 삭제/수정** — `Only MAP` 과 동일하게 MAP 정보만 작성한다(Step1 부가 항목·J/O/Backbone
  잠금·초기화, 결재 경로는 다름 — `docs/APPROVAL.md` **Case O**).
  - `constants.ts`: `MAP_DELETE_EDIT_PURPOSE`·`MAP_TYPE_EDIT_REQ`·`MAP_TYPE_DELETE_REQ`
    (`isMapDeleteEditType`) 신설. ⚠️ 과거 '완성된 MAP 변경' 기능이 쓰다 2026-08-05 삭제된
    `map_type='EDIT'` 값은 레거시 문서와 섞이므로 재사용하지 않고 `EDIT_REQ`를 썼다.
  - `index.tsx`: `applyOnlyMap()` → `applyMapOnlyScope(purpose)` 로 일반화해 `Only MAP`·
    `MAP 삭제/수정` 이 초기화 로직을 공유한다. `MAP 삭제/수정` 진입 시엔 `map_type` 을 비운다
    (`ADI` 와 달리 후보가 2개라 자동 고정할 수 없어 STEP2 에서 직접 고른다). `validate(2)` 에
    이유 모드 조기 분기 추가 — 숨긴 항목은 검증도 건너뛰고 이유 필수만 본다(HTML 태그를 걷어내고
    판정, 이미지만 있어도 통과).
  - `StepMap.tsx`: `map_type` 버튼 4개(`NEW`/`CLONE`/`EXISTING`/`ADI`) → 6개(`수정`/`삭제` 추가).
    `MAP 삭제/수정` 목적일 때만 `수정`/`삭제` 가 열리고 나머지 4개가 잠기며(그 반대도 성립),
    `ADI` 의 "표시 전용 잠금" 패턴을 그대로 따른다. `수정`/`삭제` 선택 시 **아래 MAP 블록 전체를
    렌더하지 않는다**(잠금이 아니라 숨김) — 원본 위치·REV·C가문·지도편차·예외구역·X표시·Inter·
    Map Option 이 전부 사라지고 이유 입력칸만 남는다.
  - **이유 입력칸**: 새 컴포넌트를 만들지 않고 기존 `RichTextEditor`(Tiptap, 공지·가이드·VOC 3곳
    에서 이미 사용 중)를 재사용했다. 글·이미지 붙여넣기가 이미 구현돼 있어(`uploadImageAPI.upload()`)
    요구사항을 그대로 만족한다. 고정 높이(320px) `div` 로 감싸 내용이 길어져도 **칸 내부에서만
    스크롤**된다(에디터가 이미 `flex:1`+`overflowY:auto` 구조라 컴포넌트 자체는 수정 불필요).
    저장 필드는 `detail.map_change_reason`(HTML 문자열, 수정·삭제 공용 — 전환 시 값 유지, 라벨만
    바뀐다). ⚠️ C가문 지도편차 사유인 기존 `map_reason` 과는 **별개 필드**다.
  - `PagedDetailView.tsx`: MAP 정보 섹션에 이유 카드 추가(수정/삭제일 때만, 라벨 분기). 렌더는
    공지·가이드·VOC 와 동일하게 `dangerouslySetInnerHTML` — **sanitize 없음**(기존 관행과 동일
    수준의 위험이며 이번에 새로 생기거나 해소되지도 않았다).
  - **결재 경로**: PL 전원 합의 직후 **P·R·J·O 병렬 생성**(E·후결자 없음, 고정 후결자도 안 붙는
    유일한 경로). 상세는 `docs/APPROVAL.md` **Case O**.

- **저장 구조**: 전부 `additional_notes` JSON 하위(`request_purpose`/`other_purpose`/`map_type`/
  `map_change_reason`)라 **마이그레이션 없음**.

- **i18n**: `request.map_type_edit_req`·`map_type_delete_req`·`map_change_reason_edit`·
  `map_change_reason_delete`·`map_change_reason_help`·`map_change_reason_placeholder`·
  `map_delete_edit_confirm_title`·`map_delete_edit_confirm_msg`·`map_only_leave_confirm_title`·
  `map_only_leave_confirm_msg`·`lab_product_only_map_hint` 11키 ko/en 동시 추가. 기존
  `post_approver_help`/`post_approver_required` 문구도 연구소 제품을 언급하도록 함께 수정.

- **테스트**: 프론트 `approvalTable.test.ts`(신규, 7건 — 결재현황 목록의 R 표시 회귀·신규 시나리오),
  백엔드 `MapDeleteEditRouteTest`(7건)·`LabProductPostApproverTest`(5건, 후결자 제거 가드 재현
  포함). 전체 프론트 74건 / 백엔드 188건(실패 3건은 무관한 선행 버그) 통과.

- **작업 중 발견해 함께 고친 버그 3건**(요청 범위 밖이었으나 이 기능이 드러낸 결함이라 즉시 수정
  — 상세는 `docs/APPROVAL.md` §6-9·Case O):
  1. 결재현황 목록이 병렬 구성원이 된 R 을 표시하지 않던 문제(`approvalTable.ts` `path0` 추가).
  2. 결재 상세 후결자(RA) 행이 이 경로에서 '대기'로 영구 표시되던 문제(`PagedDetailView.tsx`).
  3. `remove-post-approver` 최소인원 가드가 연구소 제품을 놓치던 문제(`views.py`).

### 추가 변경 이력 (2026-08-05 — 기타 목적 '완성된 MAP 변경' 기능 삭제)

- **개요**: 결재 완료된 요청서의 MAP 정보만 불러와 수정·재상신하고 승인 시 원본에 되반영하던
  기타 목적 `완성된 MAP 변경`을 **프런트·백엔드·i18n·문서에서 완전히 제거**했다.
  테스트 기간 중이라 이 목적으로 상신된 의뢰서가 없어 **데이터 마이그레이션은 하지 않았다.**

- **프런트**
  - `constants.ts`: `OPTION_OTHER_PURPOSE` 에서 옵션 제거(7 → 6개), `OTHER_PURPOSE_MAP_CHANGE`·`MAP_DETAIL_KEYS` 삭제.
  - `index.tsx`: 전용 state 6개(`mapChangeDocId`/`mapChangeDocLabel`/reset·leave 확인/`pendingSwitchOp`/`mapChangeBaseline`)와
    핸들러 8개(`applyMapChangeMode`·`handleMapChangeApply`·`exitMapChangeMode` 등), `ConfirmModal` 2개 삭제.
    파생 플래그 `isMapChangeMode`·`isMapOnlyScope` 제거 → 사용처는 **`isOnlyMap` 으로 환원**.
    `buildEnrichedForm` 의 baseline 단일 history 분기와 `detail.map_change_source_id` 저장 제거.
  - `Step1.tsx`: 대상 요청서 검색 툴바·'적용' 버튼 삭제, 기타 목적 버튼의 단독 전용 진입/전환 분기 제거,
    `disableFlowBb` 별칭 삭제 후 13곳을 `disableOptional` 로 치환.
  - `StepMap.tsx`: `map_type` 값 **`EDIT` 삭제**(버튼 5 → 4개: `NEW`/`CLONE`/`EXISTING`/`ADI`).
    `disabled` 계산은 ADI 잠금만 남겨 단순화했다.
  - `PagedDetailView.tsx`: 변경 이력의 `완성 후 수정 n회차` 라벨 제거 → `n차 제출` / `현재 (최신)` 로 환원.
  - `types/index.ts`: `DetailFormState.map_change_source_id`·`map_edit_round`, `HistorySnapshot.map_edit_round` 삭제.
  - i18n **12키** ko/en 동시 삭제(`map_type_edit`, `map_edit_round_*`, `map_change_*`).
    ⚠️ 지도 편차 `map_change`(변경 있음/없음) 계열은 **별개 기능이라 그대로 유지**한다.

- **백엔드**
  - `models.py`: `MAP_CHANGE_PURPOSE`·`MAP_APPLY_KEYS` 상수, `is_map_change()`·`map_change_source_id()` 헬퍼 삭제.
  - `views.py`: `approve_step` 승인 후처리 훅과 `_apply_map_change_to_source()`(78줄) 삭제.
  - `mailer.py`: `map_apply_failed` 라벨·테마·이력 링크 대상·본문 분기·`enqueue_map_apply_failed()` 삭제.
    기존에 적재된 레거시 행은 `_build_message` 의 `else` 폴백이 `[알림]` 제목으로 처리한다.
  - `MailNotification.EVENT_CHOICES` 에서 `map_apply_failed` 제거 → **마이그레이션 `0014_alter_mailnotification_event_type`**
    (2026-08-06 마이그레이션 재정렬로 번호가 `0013`→`0014`로 바뀌었다 — 아래 2026-08-06 이력 참조).
    `choices` 변경뿐이라 **테이블 스키마는 바뀌지 않지만 배포 시 `migrate` 는 실행해야 한다.**
    (`0012_alter_mailnotification_event_type`(재정렬 전 `0011`)은 이미 적용된 이력이라 삭제하지 않았다.)
  - `tests.py`: `MapChangeApplyTest`(6건) 삭제 → 백엔드 테스트 167건 → **161건**.

- **결재 경로 영향 없음**: 라우팅은 `request_purpose` 만 쓰므로 `Only MAP` 단축 경로(`is_only_map()`)와
  일반 경로 모두 그대로다.

### 추가 변경 이력 (2026-08-03 — C가문 제품 해당 위치 게이트 + ONLY 스코프 + 리전별 지도편차)

- **개요**: C가문(`only_prodc='Yes'`) 영역을 ① **제품 해당 위치 게이트** → ② **ONLY 북쪽/ONLY 남쪽 스코프** →
  ③ **리전별 지도편차 개별 선택** → ④ **X표시 자동 `수정`** 순으로 재구성했다.
  백엔드는 `MAP_APPLY_KEYS` 한 줄만 바뀌고 **마이그레이션은 없다**(`additional_notes` JSON).
  (`MAP_APPLY_KEYS` 는 2026-08-05 '완성된 MAP 변경' 삭제와 함께 없어졌다 — `prodc_scope` 저장 자체는 그대로다.)

#### ① 영속 필드 `prodc_scope` 신설 (`prodcCopyRegion` 이관)

| | 이전 | 이후 |
|---|---|---|
| 저장 위치 | `useState<CRegion \| null>` (**저장 안 됨**) | `detail.prodc_scope` (`additional_notes` JSON) |
| 값 | `top`/`middle`/`bottom`/`null` | `''`/`top`/`middle`/`bottom`/`only_top`/`only_bottom` |

- 기존에는 UI state 라 **임시저장·재상신·편집 로드 시 선택이 사라졌다**. 스코프가 필수 검증을 좌우하므로 영속화가 필수였다(동시 해소).
- `MAP_DETAIL_KEYS`(프론트)·`MAP_APPLY_KEYS`(백엔드)에 **동시 추가**. ※ 두 상수는 2026-08-05 삭제됨.
- **레거시 백필**(`inferProdcScope`, `constants.ts`): 값이 없는 옛 문서는 편집 로드 시 저장값으로 역추론한다 —
  북·남 둘 다 있으면 `'top'`, 한쪽만 있으면 그쪽 `only_*`, 아무것도 없으면 `''`.
  백필하지 않으면 기존 C가문 문서가 게이트에 걸려 입력이 잠겨 보인다. (`북/중/남` 셋은 잠금·필수 규칙이 동일해 어느 값으로 백필되든 동작이 같다)

#### ② 게이트 + ONLY 스코프

- **게이트**: `prodc_scope`가 `''`이면 C가문 하위 3개 영역(**판별 정보 북/중/남 · 지도편차 북/남 · X표시 이미지 북/남**)을 전부 잠근다.
  라디오 아래 안내문(`request.prodc_scope_first`) 노출, `validate()` step2 에 `prodc_scope` required 추가.
  **게이트 밖**(잠그지 않음): 예외구역·Inter·Map Option·REV·map_type·원본 위치 — C가문과 무관한 항목들.
- **파생 판정**(`index.tsx`): `prodcScopeSet` / `prodcRegionOff(region)` / `prodcLocked(region)` / `regionHasMapChange(region)` / `anyRegionMapChange`.
  `prodcLocked = isMapRegistered || !prodcScopeSet || prodcRegionOff(region)` 하나로 세 잠금 사유를 합친다.
- **스코프 전환**(`handleProdcScopeSelect` → `applyProdcScope`): 지울 입력이 있으면 **확인 모달**(`prodc_scope_change_*`)을 거친다.
  적용은 **단일 `setDetail`**로 원자 처리 — 이전 주 리전 초기화 → 죽는 리전의 `prodc_*`·`map_value_*`·`mshot_image_copy_*` 초기화 → 주 리전에 메인 라인·조합법 복사.
  ⚠️ **제품(`prodc_{r}_product`)만은 `setDetail` 밖에서 `handleProdcProcessChange` 호출 뒤에 `handleDetailSet` 으로 넣는다** —
  그 핸들러가 리전 제품을 `''`로 비우므로 순서가 바뀌면 복사한 값이 지워진다(기존 핸들러의 호출 순서와 동일한 이유).

#### ③ 리전별 지도편차 고정 해제

- `map_change_top`/`map_change_bottom`은 타입·`INITIAL_DETAIL`(`'변경 있음'`)·화이트리스트에 **이미 있었으나 UI 가 한 번도 쓰지 않던 필드**였다
  (셀렉트가 `disabled value="변경 있음"` 하드코딩). 이제 실제 셀렉트로 연결돼 처음으로 살아난다.
- `handleRegionMapChangeChange`(신규): `변경 없음` 전환 시 그 리전 X/Y 초기화, 양쪽 다 `변경 없음`이면 공용 `map_reason`도 초기화.
- **기존 문서 호환**: 저장된 값이 전부 `'변경 있음'`이라 화면·검증 결과가 종전과 동일하다.

#### ④ X표시(M-shot) 자동 전환

- C가문을 **Yes 로 바꾸는 순간** `mshot_change='수정'`으로 자동 설정한다. **`handleOnlyProdcChange`의 사용자 상호작용 경로 한 곳에만** 건다 —
  편집 로드·프리필에 걸면 저장된 `mshot_change`가 덮어써져 기존 문서가 훼손된다.
- **No 로 되돌리면** `mshot_change`를 `'없음'`으로 복구하고 이미지 3종(`mshot_image_copy`·`_top`·`_bottom`)도 초기화한다
  (C가문을 되돌린 뒤 원하지 않은 X표시 정보가 저장되는 것을 막기 위함).

#### 최종 잠금·필수 매트릭스

| `prodc_scope` | 북쪽행 | 중간행 | 남쪽행 | 지도편차 북 | 지도편차 남 | 상호검증 | 이미지 북 | 이미지 남 |
|---|---|---|---|---|---|---|---|---|
| `''` (게이트) | 잠금 | 잠금 | 잠금 | 잠금 | 잠금 | 스킵 | 잠금 | 잠금 |
| `top`/`middle`/`bottom` | 필수 | 선택 | 필수 | 선택가능 | 선택가능 | **조건부** | 필수 | 필수 |
| `only_top` | 필수 | 잠금 | 잠금 | 선택가능 | 잠금 | 스킵 | 필수 | 잠금 |
| `only_bottom` | 잠금 | 잠금 | 필수 | 잠금 | 선택가능 | 스킵 | 잠금 | 필수 |

- **잠금 = 회색 비활성 + 값 초기화 + 필수(`*`) 표기 제거**. 죽은 리전은 `validate()`에서도 제외된다.
- **상호검증**(X 절대값 동일·부호 반대, Y 동일)은 **북·남이 모두 살아있고 모두 `변경 있음`일 때만** 실행한다.
  ONLY 스코프이거나 한쪽이 `변경 없음`이면 비교 대상 자체가 없다.
- `map_reason`은 `anyRegionMapChange`(한 리전이라도 `변경 있음`)일 때만 필수.
- CLONE/EXISTING 은 위와 무관하게 전 행이 잠긴다(단 `Only C가문 제품` 셀렉트·`REV 여부`는 선택 가능 — 아래 2026-08-02 이력).

#### 상세보기(`PagedDetailView`)

- `buildProdcInfo()` 맨 앞에 `[제품 해당 위치] ONLY 북쪽` 행 추가.
- C가문 MAP 칩을 **리전별 `변경 없음`/`변경 있음` 표기**로 바꾸고, 노출 조건을 `map_change_*` 존재까지 확장해
  **양쪽 다 `변경 없음`이어도 칩이 뜨도록** 했다(기존에는 X 값이 있어야만 표시).
- `prodcChanged` 키 배열·`buildProdcRows` 이력 표에 `prodc_scope` 추가.

#### i18n (ko/en 동시)

`request.prodc_only_top` · `prodc_only_bottom` · `prodc_scope_first` · `prodc_scope_change_title` · `prodc_scope_change_msg`

#### 남은 이슈

- **가이드 데모 미갱신**: `components/guideDemos/Step2CfamilyDemo.tsx`(전체 가이드의 C가문 애니메이션 데모)는 여전히
  `북쪽/중간/남쪽` 3지선다만 보여준다. ONLY 스코프·게이트가 반영돼 있지 않아 실제 화면과 다르다. 이번 범위 밖.

### 추가 변경 이력 (2026-08-02 — StepMap: EDIT 버튼 잠금 + REV 독립 + CLONE/EXISTING 잠금 범위 재정의)

- **개요**: StepMap(위저드 2단계)의 세 가지 입력 제어를 조정했다. ① `EDIT` 버튼을 '완성된 MAP 변경' 모드 전용으로 잠그고,
  ② `REV 여부`를 `Only C가문 제품`에서 완전히 분리해 그 **위**의 독립 항목으로 올렸으며,
  ③ CLONE/EXISTING 일괄 잠금에서 `REV 여부`와 `Only C가문 제품` 셀렉트를 **잠금 대상에서 제외**했다.
  백엔드·마이그레이션·i18n 신규 키 변경은 **없다**.

- **① EDIT 버튼 활성 조건 반전**: ⚠️ **폐기됨** — `map_type='EDIT'` 는 2026-08-05 '완성된 MAP 변경' 기능과 함께 삭제됐다.
  현재 `map_type` 버튼은 `NEW`/`CLONE`/`EXISTING`/`ADI` 4개다.

- **② REV 여부 독립**(`StepMap.tsx`·`index.tsx`): REV 블록(`rev_yn`·Layer 드래그 선택·GDS·추가 항목 표)을
  `{isProdc && (...)}` 래퍼 밖으로 꺼내 `Only C가문 제품` **위**에 독립 `full-width` 섹션으로 배치했다. props·state 변경 없음.
  - `handleOnlyProdcChange`(index.tsx)에서 **C가문 No 전환 시 REV 초기화(`rev_yn`/`rev_entries`/`revLayersSelected`/`revGds`)를 제거**했다.
    이제 REV 는 `REV 여부`를 `NO` 로 바꿀 때만 초기화된다.
  - **유지되는 REV 초기화 경로**: 메인 라인 변경 effect(R-6)와 `handleMapTypeChangeConfirm`(map_type 전환 시 MAP 전체 초기화).
    둘 다 J-layer 가 통째로 재생성되는 경로라 REV 만 남기면 고아 데이터가 된다.
  - **결재 상세/이력조회 동반 수정**(`PagedDetailView.tsx`): REV 블록이 C가문 블록 안에 중첩돼 `isProdc && revYn` 조건이었던 것을
    **독립 블록 + `revYn` 조건**으로 분리했다. 이 수정이 없으면 `C가문 No + REV YES` 문서의 REV 가 결재 화면에서 보이지 않는다.
    이동하면서 불필요하던 `(detail as any)` 캐스팅 2곳을 제거했다(`detail` 은 이미 `Partial<DetailFormState>`).

- **③ CLONE/EXISTING 잠금 범위 재정의**: `isMapRegistered`(= CLONE·EXISTING) 일괄 잠금을 아래처럼 나눴다.

| 항목 | 이전 | 변경 후 |
|------|------|---------|
| `REV 여부` 버튼 + 하위 전체 | 잠금 | **선택 가능** (YES 시 기존 기능 그대로) |
| `Only C가문 제품` 셀렉트 | 잠금 | **선택 가능** |
| 제품 해당 위치 라디오 3개 | 잠금 없음 | **잠금 추가** |
| ProdcRow 북/중/남 (사용여부·라인·조합법·제품) | 잠금 없음 | **잠금 추가** |
| 지도편차 북/남 X·Y·사유, 예외구역, X표시, Inter, Map Option | 잠금 | 잠금 유지 |

  - 즉 **C가문 Yes 를 고를 수는 있으나 Yes 로 펼쳐지는 하위 입력은 전부 잠긴다.**
  - `ProdcRow.tsx` 에 optional prop `disabled?: boolean` 신설(미지정 시 기존 동작) → 내부 `<select>`·`AutocompleteInput`·`FormSelect` 로 전달.
  - 공용 `FormSelect.tsx` 에도 optional `disabled?: boolean` 을 추가했다(미지정 시 기존 동작이라 다른 사용처 무영향).
  - **검증(`validate()` step 2) 수정 없음**: C가문 필수 검증이 이미 `if (!isMapRegistered)` 블록 안에 있어 "잠금 = 검증 제외"가 그대로 성립한다.

- **알려진 제약(의도된 현행 유지)**: REV Layer 후보(`availableRevLayers`)는 J-layer 표(`jayerRows`)에서 뽑는다.
  `Only MAP` 모드는 J/O 표를 강제로 비우므로 **후보가 0개**가 되어 REV 항목을 새로 추가할 수 없다(불러온 항목 삭제만 가능).
  이 모드에서는 REV Layer 를 쓸 일이 없다는 판단으로 직접 입력은 도입하지 않았다.

### 추가 변경 이력 (2026-08-12 — 참조 요청서 '없음' + 변경전/변경후 직접 입력)

- **개요**: 참조 요청서가 **없을 수도 있다**는 요구에 맞춰 STEP1 참조 블록에 **있음/없음 라디오**를 넣고,
  변경전/변경후 표를 **직접 입력·엑셀 붙여넣기로 채울 수 있게** 했다. 기획·화면은 `docs/merge_manual_input_plan.html`(동작 데모 포함) 참조.
  **백엔드·마이그레이션 변경 없음**(값은 모두 `additional_notes` JSON).

- **모드**(`detail.merge_ref_mode` = `'ref' | 'none'`, `detail.merge_applied`):
  - `ref` — 기존 그대로. 참조 문서를 고르고 `Merge` → 3-way 반영 + `computeBeforeAfter` 로 비교 표 생성.
  - `none` — `Merge` 를 누르면 **참조 = 없음 으로 확정**(입력란에 `없음` 표시·라디오 잠금)되고 변경전/변경후 표가
    **양쪽 미등록 1행**으로 열린다. 확인 모달·3-way 반영·`mergeSnapshot` 은 없고 **J/O 표(STEP2·3)와 연동되지 않는다**.
    짝지을 참조가 없으므로 BEFORE/AFTER 매핑 표(①)는 감춘다(`BeforeAfterPanel` 의 `manualOnly`).
  - **모드 전환은 항상 확인 모달**(`merge_mode_change_*`)을 거치고, 확인해야 **초기화 + 전환**이 함께 일어난다.
    취소하면 라디오도 원래 값 그대로다. 확인 시 스냅샷이 있으면 J/O 를 Merge 직전으로 되돌린다(`rollbackMergeSnapshot`).
  - **버튼 이름은 기존 `Merge` 유지**(표 ① 의 확정 버튼 `적용` 과 이름이 겹치지 않도록).

- **표 직접 입력**(`BeforeAfterPanel`): **자동 생성된 짝을 포함해 모든 행**을 편집한다.
  - 입력 대상은 `process_id`/`SP`/`SD`/`PP` **4칸**(`MERGE_MANUAL_FIELDS`). `layer` 는 컬럼을 유지하되 **읽기 전용 `—`**.
  - **미등록**: 새 행은 양쪽 미등록으로 시작한다. 미등록 셀을 클릭하면 입력 칸으로 바뀌고, 4칸을 모두 비운 채 포커스를 벗어나면
    다시 미등록(`null`)으로 접힌다. `✕`(행 삭제) 옆의 **`↺`** 로 그 행을 양쪽 미등록으로 되돌린다.
  - **붙여넣기**: 커서 위치와 무관하게 **항상 그 쪽 첫 칸(`process_id`)부터** 채운다(`parseMergePasteRows`).
    5열 이상은 앞 4열만 쓰고, 4열 미만이면 채운 칸만 반영한다. 행이 모자라면 새 행을 만들어 **행 수가 양쪽 함께** 늘어난다
    (한 행 = 변경전+변경후 한 쌍이라 행 수 동기화는 구조적으로 보장된다).
  - **구분**(J-ayer/O-ayer): 행마다 드롭다운으로 고른다. 새 행 기본값은 `MERGE_DEFAULT_TABLE`(J), 직전 행의 구분을 따라간다.
  - **판정**: 사용자가 고르지 않고 `deriveMergeKind` 가 미등록 여부로 계산한다 — 변경전 미등록 `추가` / 변경후 미등록 `삭제` /
    양쪽 값 있음 `변경` / 양쪽 미등록 `미작성`(`empty`, 게이트가 막는다).
  - **값 비교 강조**: 양쪽에 값이 있는 행만 컬럼끼리 대조해 다른 칸을 강조한다(기존 `.ba-cell-changed` 규칙, 입력 즉시 갱신).

- **게이트 추가**(`addBaGateError`, `validateMergePairs`): 기존 `AFTER 미매핑 0` 에 더해
  **① 미등록이 아닌 쪽은 4칸 필수**(`ba_gate_manual_incomplete`) **② 양쪽 미등록인 빈 행 0건**(`ba_gate_manual_blank_row`)
  **③ `none` 모드는 유효 행 1건 이상**(`ba_gate_manual_empty`). `layer` 는 수기 대상이 아니라 검사하지 않는다. 임시저장은 여전히 차단하지 않는다.

- **저장 필드**: `MergePair.id`(행 식별자) 추가 — 자동 생성 짝은 출처 id 로 만든 **결정적 값**(`autoPairId`)이라
  `computeBeforeAfter` 의 순수성이 유지된다. 구버전 문서는 로드 시 `id`(`genId`)·`kind`·`merge_ref_mode`(`'ref'`)·
  `merge_applied`(참조 문서 id 유무)로 백필한다.

- **상세 페이지**: `MergePairsTable` 은 읽기 전용 그대로이되 판정을 저장값 대신 `deriveMergeKind` 로 계산해 작성 화면과 항상 일치시킨다.
  전 행 편집이 가능해졌으므로 `ba_detail_note` 를 **'작성자 편집 반영'** 으로 바꿨다(기존 'Merge 시점 기준').

- **i18n**(ko/en 동시 15개): `merge_mode_ref`·`merge_mode_none`·`merge_ref_none`·`merge_none_done`·`merge_mode_change_title/confirm`,
  `ba_kind_empty`·`ba_add_row`·`ba_reset_row`·`ba_cell_edit_hint`·`ba_paste_hint`·`ba_gate_manual_empty/incomplete/blank_row`, `ba_detail_note` 문구 변경.

- **테스트**: `helpers.test.ts` 에 26건 추가(`isMergeSideEmpty`/`normalizeMergeSide`/`deriveMergeKind`/`parseMergePasteRows`/
  `emptyMergePair`/`validateMergePairs`) → 파일 84건 통과, 프론트 전체 **145건 통과**. 백엔드 279건 통과(변경 없음).
  `draftRoundTrip.test.tsx` 픽스처를 신규 `merge_pairs` 형태(행 id·판정·모드 포함)로 갱신했다.

- **알려진 제약**: ① `none` 모드의 값은 J/O 표와 연동되지 않는다(의도 — 기록 전용).
  ② 자동 생성 행도 편집 가능해져 `merge_pairs` 는 더 이상 'Merge 시점 스냅샷'이 아니다(문구를 함께 바꿨다).
  ③ 3-way `computeLayerMerge` 는 이번에도 손대지 않았다.

### 추가 변경 이력 (2026-08-04 — BEFORE/AFTER 완전 일치 선소진 + 행 단위 선택 표시)

- **개요**: 참조 요청서 Merge 의 BEFORE/AFTER 비교에서 **완전 일치 짝이 모호 판정에 휩쓸려 미매칭으로 뜨던 문제**를 고치고,
  매핑 표의 행 선택 표시를 bb 매핑과 동일한 **행 단위 테두리**로 바꿨다. **백엔드·마이그레이션·i18n 키 변경 없음.**

- **① 완전 일치 선소진**(`helpers.ts` `computeBeforeAfter`):
  - **증상**: A=[X], B=[Y, Z] 에서 X 와 Y 는 5개 값(`process_id`/`sp`/`sd`/`pp`/`layerid`)이 모두 같고,
    Z 는 X 와 `process_id`·`layerid` 만 같고 `sp`/`sd`/`pp` 중 하나가 다른 경우.
    세 행이 같은 그룹 키(`process_id + layerid`)로 묶여 "A 1행·B 2행 → 모호" 분기에 걸려 **X·Y·Z 가 전부 BEFORE/AFTER 표로** 밀려났다.
    완전 일치를 제외하는 `baSame` 검사가 `a.length === 1 && b.length === 1` 일 때만 돌았기 때문이다.
  - **수정**: 그룹 판정 **전에** 5개 값이 모두 같은 A↔B 짝을 먼저 소진한다(`sameCount += 1`, 어느 표에도 싣지 않음).
    남은 행에만 기존 4개 분기(자동 1:1 `changed` / `added` / `deleted` / 모호→미매칭)를 적용한다.
    위 예시는 X↔Y 가 '변경 없음'으로 빠지고 **Z 만 `BEFORE=미등록`(`added`) 으로 자동 확정**되어 BEFORE/AFTER 표가 비고 게이트를 통과한다.
  - **한 A 행은 한 B 행만 소진한다** — 소진된 A 행을 남은 B 행과 다시 짝지어 복제하지 않는다.
    재사용이 필요하면 BEFORE/AFTER 표에서 사용자가 직접 1:N 매핑한다(기존 동작 유지).
  - 완전 일치가 1단계로 이관되어 1:1 분기 안의 `baSame` 검사는 제거했다(그 시점엔 반드시 '변경'이다).
  - **3-way `computeLayerMerge` 는 손대지 않았다** — 비교 키가 다른 별개 계산이다(위 2026-08-03 항목 참조).

- **② 행 단위 선택 표시**(`styles/global.css` `.ba-pick*`):
  - **증상**: `.ba-pick-selected td { box-shadow: inset 2px 0 0 var(--accent) }` 가 **각 `td` 마다** 왼쪽 2px 파란 막대를 그려
    선택한 행에 칼럼 개수만큼 세로선이 생겼다.
  - **수정**: 배경·테두리를 `tr` 로 올려 bb 매핑(`.bb-jayer-selected`)과 동일하게 `outline: 1px solid var(--accent)` 한 줄로 감싼다.
    `.ba-pick:hover`(특이도 0,2,0)에 지지 않도록 `.ba-pick.ba-pick-selected` 로 특이도를 맞추고 뒤에 배치했다.
    `outline-offset: -1px` 은 `.ba-pane-scroll`(`overflow: auto`)에서 테두리가 잘리지 않게 한다.
  - `BeforeAfterPanel.tsx` 는 이미 `tr` 에 클래스를 주고 있어 **수정 없음**(CSS 만 변경).

- **테스트**: `helpers.test.ts` 에 `computeBeforeAfter` **4건 추가**
  (사용자 시나리오 X/Y/Z · 완전 일치 제외 후 1:1 `changed` · 완전 일치 제외 후 잔여만 미매칭 · A 1행이 동일 B 2행을 모두 소진하지 않음).

### 추가 변경 이력 (2026-08-04 — ADI CD 변경: 변경전/변경후 스텝 표)

- **개요**: `기타 목적 > ADI CD 변경`은 특정 제품의 ADI CD 스텝 개수를 늘리거나(10→13) 줄이거나(10→7) 전부 삭제하는 요청에 쓰는데,
  변경 전/후 스텝 정보를 기록할 곳이 없었다. **변경전/변경후 2컬럼 표(`STEP_ID`/`STEP_DESC`)**를 STEP1에 추가했다.
  이 목적은 **단독 전용이 아니다** — 다른 기타 목적과 함께 선택할 수 있다. **백엔드·마이그레이션 변경 없음**
  (`detail`은 `additional_notes` JSON 문자열로 저장되고, 결재 라우팅은 `request_purpose`만 사용한다).

- **저장 필드**(`DetailFormState`): `adi_cd_before`/`adi_cd_after`(`AdiCdStep[]`, `{ id, step_id, step_desc }`). (2026-08-20: `adi_cd_delete_all`(boolean) 필드 제거 — §4.1 "변경전/변경후 행 수 항상 동일" 참조. 두 배열은 항상 같은 길이를 유지한다.)
  구버전 문서는 로드 시 `[]`/`false`로 백필한다.

- **진입/해제**(`index.tsx`): 기타 목적 버튼에서 `ADI CD 변경`을 켜면 `handleSelectAdiCdPurpose`가 양쪽 표에 빈 5행
  템플릿을 깐다(`ADI_CD_TEMPLATE_ROWS`). 재클릭(해제)은 표에 값이 있으면 `ConfirmModal` 확인 후 초기화(`exitAdiCd`),
  없으면 바로 해제한다.
  ~~`detail.map_type`을 `'ADI'`로 자동 고정하고, 해제 시 `'ADI'`였을 때만 되돌리던 동작~~ → **2026-08-13 제거**
  (아래 "StepMap 잠금 제거" 항목 참조).

- **StepMap 잠금 — 2026-08-13 제거**: `map_type` 4버튼(`NEW`/`CLONE`/`EXISTING`/`MAP 삭제`)을 `detail.map_type==='ADI'`
  동안 전부 비활성화하고 안내 문구(`map_type_adi_fixed`)를 띄우던 동작을 완전히 삭제했다. `ADI_CD_MAP_TYPE` 상수·
  i18n 키(`map_type_adi_fixed`) 및 이미 미사용 상태였던 `map_type_adi`도 함께 제거했다(잔여 코드 정리).
  이제 `ADI CD 변경`을 선택해도 map_type 은 건드리지 않으므로, 사용자가 NEW/CLONE/EXISTING/MAP 삭제 중 실제
  map_type 을 StepMap 에서 직접 골라야 한다.

- **붙여넣기 파싱**(`helpers.ts`, 순수 함수 — `parseClipboardTable`/`detectAdiCdHeader`/`decideAdiCdPaste`/`buildAdiCdRows`/`validateAdiCdRows`):
  입력은 `text/plain`(엑셀 TSV). 인용 인식 TSV 분해 → 위에서부터 최대 5행 안에서 `STEP_ID`/`STEP_DESC` 헤더 탐색
  (공백·언더스코어·대소문자 정규화, 열 순서 무관) → 헤더 행 아래 두 열만 취해 `.trim()`, 두 값 모두 빈 행은 드롭 →
  500행 초과·결과 0행은 거부. 표에 이미 값이 있으면 `ConfirmModal` 확인 후 전체 교체(`AdiCdPanel`은 원문 텍스트만
  올려보내고, 파싱·모달 판정·적용은 상태를 소유한 `index.tsx`가 한다).

- **컬럼 매핑 모달**(`AdiCdColumnMapModal.tsx`, 신규): 2열+헤더 인식 성공만 모달 없이 즉시 적용, 그 외(3열 이상 또는
  헤더 인식 실패)는 모달을 띄운다. 인식된 열이 있으면 미리 선택해 두고, 헤더 인식 실패 시 "첫 행을 헤더로 제외"
  체크박스는 꺼진 채로 시작한다(헤더 여부 판단을 사람에게 맡긴다). `STEP_ID`/`STEP_DESC` 헤더 라벨은 의뢰자가
  엑셀 원본과 대조해야 하므로 **번역하지 않는다**.

- **표 UI**(`AdiCdPanel.tsx`, 신규): 좌 변경전/우 변경후, 셀 단위 편집(빈 2컬럼 템플릿에서 시작), 행 추가/삭제,
  오류 셀 하이라이트(`validateAdiCdRows`를 그대로 재사용 — 게이트가 보는 값과 항상 같다). 변경후 상단 "전체 삭제"
  토글은 켜면 AFTER를 비우고 비활성화하며, **변경전에 유효 행이 없으면 선택할 수 없다**(삭제할 대상이 없으므로).

- **게이트**(`addAdiCdGateError`, `addBaGateError`와 동일 패턴 — `validate(1)`·`validate(5)` 양쪽에서 호출):
  ADI CD가 켜져 있으면 다른 목적과 함께 선택해도 항상 적용된다. BEFORE/AFTER 각각 독립 검사(AFTER는 전체 삭제 시
  검사 제외) — ① 유효 행 1개 이상 ② 불완전 행(한쪽만 채움) 0개 ③ `STEP_ID` 중복 0개. 중복·불완전은 붙여넣기를
  거부하지 않고 표에 남겨 셀을 오류 표시한 뒤 게이트에서만 막는다(그 자리에서 고칠 수 있게).

- **필수 입력 우회 — 2026-08-13 완전 제거**: `ADI CD 변경`만 단독 선택했을 때(`isAdiCdOnly`) STEP4(Partial Shot·
  O-ayer st/new_or_copy·O-ayer 차용 필수)를 건너뛰던 우회를 없앴다(`validate()`의 `if (currentStep === 4 &&
  !isOnlyMap && !isAdiCdOnly)` → `!isOnlyMap`만 남김, `isAdiCdOnly` 변수 자체도 삭제). Backbone 조합 영역
  (`bb_entries`) 몫은 이미 2026-08-12 에 제거되어 있었으므로(§4.1 해당 항목), 이번 제거로 **ADI CD 관련 STEP 필수
  입력 우회는 전부 사라졌다** — ADI CD 단독이어도 다른 목적과 동일하게 정상 검증을 받는다.
  O-ayer 표를 비워 두면(행 없음) `findEmptyStNocViolations`가 빈 배열에 위반이 없다고 자연히 판정하므로, 별도
  예외 로직 없이 "표가 비었으면 검사 대상이 없다"는 일반 규칙만으로 동일한 결과를 얻는다.

- **`scrollToFirstError` 조건 동기화 — 참고(과거 이슈)**: `partialShotMissing` 계산식은 `validate(4)`의 조건과
  항상 같아야 했다(2026-08 초 `!isAdiCdOnly` 누락으로 존재하지 않는 오류 때문에 탭이 잘못 전환된 적이 있다).
  이번 제거로 두 식 모두 `!isMapOnlyScope`만 남아 다시 동일해졌다 — 앞으로 `validate(4)`의 조건을 바꾸면 이
  계산식도 함께 바꿀 것.

- **저장 페이로드는 비우지 않는다**(`isMapOnlyScope` 에 ADI CD 를 넣지 않는다): `jayerRows` 는 프론트 표시용이
  아니라 백엔드 로직의 입력값이다 — `models.py has_ppid_plel()` 이 이 값으로 **E(MASK) 결재 단계 생성 여부**를
  정하고, `views.py _validate_jayer_bb_mapping()` 이 프론트 STEP5 와 **같은 Bb 매핑 규칙을 서버에서 이중 검증**한다.
  `[]` 로 비우면 둘 다 무력화되어, "J-layer 에 조회된 행이 있으면 Bb 매핑을 끝내고 상신한다"는 규칙이 깨진다.

- **문서 제목**: `MAP(${map_type})` 조립(`index.tsx`)에 실제 선택한 map_type이 들어간다.
  ~~자동 고정으로 `'ADI'`가 그대로 들어가던 동작~~ → **2026-08-13 제거**(위 "StepMap 잠금 제거" 항목 참조) —
  이제 ADI CD 변경 문서도 NEW/CLONE/EXISTING/MAP 삭제 중 사용자가 고른 값이 그대로 제목에 들어간다.

- **상세 페이지**(`PagedDetailView.tsx`): `MergePairsTable` 패턴으로 `AdiCdStepsTable`을 추가했다. 변경전/변경후 중
  하나라도 채워진 행이 있거나 전체 삭제가 켜져 있을 때만 STEP1 페이지에 카드로 노출한다.

- **i18n**: `request.adi_cd_*` 20개 + `request.map_type_adi`를 ko/en 동시 추가.

- **테스트**: `helpers.test.ts`에 `parseClipboardTable`·`detectAdiCdHeader`·`decideAdiCdPaste`·`buildAdiCdRows`·
  `validateAdiCdRows` 26건 추가. 전체 63건 통과. `npx tsc --noEmit` 전체 에러 24개로 이번 변경 전과 동일(신규 0).

### 추가 변경 이력 (2026-08-03 — 참조 요청서 Merge 3개 목적 공용화 + BEFORE/AFTER 비교)

- **개요**: 참조 요청서 Merge 를 `Layer 추가/삭제` 전용에서 **`STEPSEQ 변경`·`Overlay 변경` 까지 공용**으로 넓히고,
  A(참조)와 B(작성 중)의 차이를 **BEFORE/AFTER 매핑 표 + 변경전/변경후 표**로 보여주고 문서에 저장한다.
  기획·화면 설계는 `docs/merge_before_after_mockup.html`(클릭 가능한 mock 계획서) 참조. **백엔드·마이그레이션 변경 없음.**

- **노출 조건**: `MERGE_ENABLED_PURPOSES = ['Layer 추가/삭제','STEPSEQ 변경','Overlay 변경']`(`constants.ts`).
  `isMergePurposeSelected()` 로 판정해 **여러 개를 골라도 블록은 1개만** 노출한다(참조 요청서는 의뢰서당 1건이므로).
  3개를 모두 해제하면 참조·비교 상태를 비운다(J/O 표는 되돌리지 않는다 — 되돌리려면 '재선택').

- **`computeBeforeAfter(refJ, refO, curJ, curO)` 신설**(`helpers.ts`): `{ pairs, unmatchedBefore, unmatchedAfter, sameCount }` 를 돌려주는 **순수 함수**.
  비교 키는 **`process_id + layerid`** 이며(3-way 의 `computeLayerMerge` 키와 **의도적으로 다르다**), 그룹 단위로 판정한다.

| 그룹 안 A 행 수 | B 행 수 | 처리 | 가는 곳 |
|---|---|---|---|
| 1 | 1 | 5개 값(`process_id`/`sp`/`sd`/`pp`/`layerid`)이 모두 같으면 **제외**, 하나라도 다르면 자동 1:1 (`changed`) | 변경전/변경후 |
| N(≥1) | 0 | 각 행을 `AFTER=미등록` 과 자동 짝 (`deleted`) | 변경전/변경후 |
| 0 | N(≥1) | 각 행을 `BEFORE=미등록` 과 자동 짝 (`added`) | 변경전/변경후 |
| 둘 다 ≥1 이고 한쪽이라도 ≥2 | | **자동 매칭 안 함** — 사용자가 직접 매핑 | BEFORE/AFTER |

  - 비활성(`disabled`) 행과 `layerid` 가 빈 행은 비교 대상에서 제외한다. J-ayer 는 J-ayer 끼리만 비교·매핑한다.
  - 미매칭 행 id 는 `J_<rowId>` / `O_<rowId>` 로 접두사를 붙여 두 표 사이의 id 충돌을 막는다.

- **매핑 UI**(`components/BeforeAfterPanel.tsx`, STEP 1 인라인): BEFORE/AFTER 각 표의 첫 행은 항상 `미등록`(횟수 제한 없음).
  **양쪽 한 행씩 선택하면 `적용` 으로 즉시 확정**(스테이징 단계 없음)되고, `BEFORE 행은 목록에 남아 여러 번 재사용(1:N)`,
  AFTER 행만 목록에서 빠진다. 확정 표의 `✕` 로 해제하면 **BEFORE·AFTER 양쪽이 각자의 표로 복귀**하며,
  재사용 중이라 이미 목록에 있는 행은 중복 추가하지 않는다.

- **게이트**: `AFTER 미매핑 잔여 0` 이어야 다음 STEP 이동·상신이 가능하다(`addBaGateError` → `validate(1)`·`validate(5)`).
  **BEFORE 잔여는 허용**하며(3-way 가 이미 `layer삭제` 행으로 처리), **임시저장은 차단하지 않는다.**

- **재선택(영구 잠금 폐지)**: Merge 후에도 `재선택` 버튼으로 되돌릴 수 있다.
  `handleMergeConfirm` 이 3-way 반영 **직전**의 J/O 를 `mergeSnapshot` 에 담고, 저장 시 **`additional_notes.mergeSnapshot`**(detail 형제 키)로 남긴다
  → **임시저장 후 재진입·재상신 이후에도 J/O 완전 롤백**. 롤백으로 사라진 행에 걸린 bb 매핑·스테이징도 함께 정리한다.
  `mergeSnapshot` 은 detail 바깥이라 상세 페이지의 변경 이력 diff(detail 기준)에 잡히지 않는다.
  **정리 시점**: 재선택 완료 · 조리법(`process_id`) 변경 · Merge 목적 전체 해제 → `null`.

- **저장 필드**(`DetailFormState`): `merge_pairs`(확정 짝) · `merge_unmatched_before` · `merge_unmatched_after`.
  구버전 문서는 로드 시 `?? []` 로 백필한다. `merge_ref_doc_id`/`merge_ref_doc_label` 은 기존 그대로 쓴다.

- **상세 페이지**: `PagedDetailView` 의 `MergePairsTable` — `merge_pairs` 가 있을 때만 STEP 1 페이지에 카드로 노출.
  값은 **Merge 시점 스냅샷**이므로 제목 옆에 그 사실을 표기한다(Merge 이후 J/O 를 수동 편집하면 실제 표와 달라질 수 있다).

- **i18n**: `request.ba_*` 27개 + `merge_reselect*` 4개 + `toast_merge_reselect` 를 ko/en 동시 추가.
  영구 잠금 폐지에 맞춰 `merge_confirm_once_warning`·`merge_already_done` 문구를 '재선택으로 변경 가능'으로 고쳤다.

- **테스트**: `helpers.test.ts` 에 `computeBeforeAfter` **12건** 추가(자동 1:1·미등록 자동 짝·모호 그룹 미매칭·A3:B0·`layerid` 빈 행·비활성 행·J/O 독립·공백 정규화·멱등·빈 표). 전체 **32건 통과**.

- **알려진 제약**: ① `merge_pairs` 는 Merge 시점 기록이라 이후 J/O 수동 편집과 어긋날 수 있다(의도).
  ② `mergeSnapshot` 저장으로 `additional_notes` 가 커진다(J/O 행 수만큼, 대략 1.6~2배). `TextField`(MySQL `longtext`)라 한계는 없지만
  **목록 API 가 `additional_notes` 를 통째로 내려주므로** 문서가 쌓이면 목록 응답이 무거워질 수 있다(목록 직렬화 제외는 별도 과제).
  ③ 3-way `computeLayerMerge` 는 이번 범위에서 **손대지 않았다** — 키에 `layerid` 가 빠진 기존 이슈(아래 2026-08-02 항목)도 그대로다.

### 추가 변경 이력 (2026-08-02 — Layer 추가/삭제 Merge 3-way 판정 + 참조 1건 제한)

- **개요**: `Layer 추가/삭제` Merge 를 기획 의도대로 **3-way 판정**으로 재구현하고, 참조 요청서를 **의뢰서당 1건**으로 제한했다.
  참조 요청서를 A, 작성 중인 의뢰서를 B 라 할 때 J-layer 는 J-layer 끼리, O-layer 는 O-layer 끼리 **독립 비교**한다.

| 구분 | 조건 | `col_st` | `col_new_or_copy` |
|------|------|----------|-------------------|
| ① 신규 | **B 에만** 있음 | `O` | `신규` |
| ② layer 삭제 | **A 에만** 있음 → B 표에 행 추가 | `X` | `layer삭제` |
| ③ 기등록 | A·B **양쪽** 존재 | `X` | `기등록` |

- **"존재" 정의(핵심)**: `!disabled && new_or_copy !== 'layer삭제'`. `layer삭제` 는 그 시점에 **이미 지워진 layer** 이므로 **부재**로 본다.
  따라서 A 에서 `layer삭제` 인 layer 가 B 에 있으면 "A 엔 없던 것이 B 에 생김" → **①(신규)** 이 된다. A·B 양쪽에 대칭 적용한다.
- **`computeLayerMerge(curRows, refRows)` 신설**(`helpers.ts`): `{ merged, stats }` 를 돌려주는 **순수 함수**. 확인 모달의 미리보기와 실제 반영이
  **같은 함수 한 번의 계산**에서 나오므로 숫자와 표 결과가 구조적으로 어긋날 수 없다(기존에는 `makeKey`·매칭 로직이 두 핸들러에 복붙돼 있었다).
  - 비교 키 = `process_id||sp||sd||pp` (`layerid` 미포함, 각 값 `trim()` 정규화). 운영 데이터상 이 4개로 행이 유일하게 식별된다.
  - 비활성 행·이미 `layer삭제` 인 행은 **건드리지 않는다**.
  - ② 행 추가 시 **비활성이 아닌 모든 행(= `layer삭제` 포함)의 키**와 대조해 중복 행을 만들지 않는다.
  - ② 행은 `loaded:true`(원본 컬럼 읽기전용) + `disabled:false` 로 넣는다 — 필터에 걸려 숨겨지면 상신 저장에서 빠져 삭제 정보가 유실되기 때문.
  - `sortOrder` 는 `base + index` 로 부여(기존 `Date.now()` 는 같은 밀리초에 전부 동일값이 됐다).
- **참조 요청서 1건 제한**: `DetailFormState` 에 `merge_ref_doc_id: number | null` · `merge_ref_doc_label: string` 추가.
  Merge 완료 시 기록하고, 값이 있으면 **참조 선택 입력과 Merge 버튼을 모두 영구 잠근다**(`Step1.tsx` `isMergeDone`).
  `additional_notes.detail` 에 저장되므로 **임시저장 후 재진입·재상신에도 잠금이 유지**된다. 필드 도입 전 문서는 로드 시 `null`/`''` 로 백필한다.
  **DB 스키마·마이그레이션 변경 없음**(JSON 칼럼).
- **J↔O 동기화는 Merge 시점에 의도적으로 우회한다**: Merge 결과는 오직 A 기준이어야 하므로 `handleMergeConfirm` 은 `handleJayerChange` 를 거치지 않고
  `setJayerRows`/`setOayerRows` 를 직접 호출한다. Merge **이후** 수동 편집은 기존 J↔O 동기화 규칙(위 "J↔O 동기화" 항목)을 그대로 따른다.
- **i18n**: `toast_merge_complete`·`merge_confirm_counts` 를 3-way 로 교체하고 `merge_confirm_once_warning`·`merge_already_done` 추가(ko/en 동시).
- **상수화**: `NOC_NEW`·`NOC_BORROW`·`NOC_REGISTERED`·`NOC_LAYER_DELETE`·`ST_O`·`ST_X`(`constants.ts`). `isNocSpecial` 도 이 상수를 쓰도록 정리.
- **테스트**: `helpers.test.ts` 에 `computeLayerMerge` 12건 추가(①②③·A/B 의 `layer삭제` 부재 처리·중복 방지·비활성 행·공백 정규화·`sortOrder`·멱등성·빈 표·복합 시나리오).
- **남은 이슈**: B 의 **비활성** 행과 키가 같은 A 행은 여전히 ② 로 추가되어 표에 나란히 보인다(비활성 행은 상신 저장에서 제외되므로 최종 문서에는 남지 않는다).
  Merge 를 **되돌리는 기능은 없다** — 확인 모달의 경고로만 안내한다.

### 추가 변경 이력 (2026-08-02 — Layer 추가/삭제 Merge 하드코딩 i18n 이관)

- **개요**: `Layer 추가/삭제` 참조 요청서 Merge 기능에만 남아 있던 하드코딩 문자열을 `request.merge_*` 키로 이관했다. 동작 변경 없음(문구 출력 경로만 변경).
- **i18n 키 추가(ko/en 동시)**: `merge_ref_doc`(참조 요청서 라벨)·`merge_ref_placeholder`·`merge_ref_load_fail`(참조 문서 로드 실패 토스트)·`merge_button`(Merge 버튼)·`merge_confirm_title`(Merge 확인 모달 제목)·`merge_confirm_counts`(기등록/미매칭 건수 안내)·`merge_confirm_proceed`.
- **적용 위치**: `Step1.tsx` 참조 요청서 `AutocompleteInput`의 `label`/`placeholder`·Merge 버튼 라벨, `index.tsx`의 `handleRefDocSelect` 실패 토스트·Merge 확인 모달(제목·건수·진행 문구).
- **`Trans` 최초 도입**: 건수 안내는 숫자만 `<b>`로 강조하는 기존 UI를 유지해야 해 `react-i18next`의 `Trans`(`components={[<span />, <b />, <span />, <b />]}`)로 렌더링한다. 코드베이스에서 `Trans` 사용은 이 지점이 처음이며, 나머지 문자열은 기존 관례대로 `t()`를 쓴다.
- **미해결(별도 과제)**: Merge 매칭 키(`process_id||sp||sd||pp`)에 `layerid`가 빠져 있고 `Set` 중복 제거로 집계되어, **모달의 미매칭 건수가 실제보다 적게 나오고 해당 행이 병합에서도 누락**된다. 또한 `handleMergeConfirm`은 `setJayerRows`/`setOayerRows`를 직접 호출해 **J↔O `st`/`new_or_copy` 동기화(4.1 J↔O 동기화 항목)를 우회**한다. 이번 변경 범위 밖.

### 추가 변경 이력 (2026-07-31 — CLONE 원본 Part ID 8자리 코드 정리 + 대문자 자동 변환)

- **원본 Part ID 옵션을 "_" 앞 8자리 코드로 정리**: StepMap의 원본 위치/Part ID 블록(`map_type === 'CLONE'` 전용)에서, 원본 Part ID 후보 목록을 내려주는 백엔드 `form_options_mapname`(`backend/api/views.py`)이 `MapName.partid` 원본 값을 그대로 내려주던 것을, `partid.split('_')[0]`(첫 "_" 앞부분)만 추출 → **길이가 정확히 8자리(순수 문자 수 기준)인 값만** 필터링 → 중복 제거 → 정렬해서 반환하도록 수정.
- **직접 입력 시 대문자 자동 변환 + 8자리 제한**: 공용 컴포넌트 `AutocompleteInput`(`frontend/src/components/AutocompleteInput.tsx`)에 optional prop `uppercase`·`maxLength`를 추가(미지정 시 기존 동작 그대로라 다른 사용처는 영향 없음). `StepMap.tsx`의 원본 Part ID `AutocompleteInput`에 `uppercase maxLength={8}`을 적용해, 드롭다운 선택이 아니라 사용자가 직접 타이핑할 때 영문이 자동으로 대문자로 변환되고 최대 8자까지만 입력할 수 있다.

### 추가 변경 이력 (2026-07-30 — INTER 섹션 IN 적용 O/X + Xs/Ys/XYs/없음 필수 선택 그룹 추가)

- **개요**: `StepMap`의 `Inter`(3번) 항목에서 `YES` 선택 시 기존 `inter_xs`/`inter_ys`(적용/미적용 독립 토글, 필수 아님) 버튼을 제거하고, 그 자리에 아래 두 버튼 그룹을 추가했다.
  - **IN 적용 O / IN 적용 X** — 신규 필드 `in_apply: 'O' | 'X' | ''`. 클릭 시 토글이 아니라 클릭값으로 즉시 교체(다른 버튼은 자동 비활성) — `map_type` 버튼과 동일한 단일선택 동작(버튼 스타일은 이후 `map-type-btn`으로 재변경됨, 아래 2026-07-31 이력 참조).
  - **Xs / Ys / XYs / 없음** — 신규 필드 `inter_select: 'xs' | 'ys' | 'xys' | 'none' | ''`. 동일한 단일선택 버튼 방식. i18n 키 `map_opt_inter_xs`/`_ys`는 기존 키 재사용, `_xys`/`_none`은 신규 추가.
  - 두 그룹은 **서로 완전히 독립**적으로 동작(값 연동 없음).
- **검증**: `index.tsx`의 `validate()` step 2(`!isMapRegistered`) 블록에 `detail.inter === 'YES'`일 때 `in_apply`·`inter_select` 각각 미선택 시 `request.required` 에러 추가(기존 `map_reason`/`ea_value`와 동일 패턴). 즉 `IN 적용 O/X` 중 1개, `Xs/Ys/XYs/없음` 중 1개가 항상 필수.
- **NO 전환 시 즉시 초기화**: `Inter`를 `NO`로 바꾸면 확인 모달 없이 `inter_xs`/`inter_ys`(레거시)와 함께 `in_apply`/`inter_select`도 곧바로 `''`로 리셋되어, 화면에 보이지 않는 값이 실수로 저장되는 것을 방지한다. `handleMapTypeChangeConfirm` 등 MAP 필드 일괄 초기화 경로(2곳)에도 동일 리셋을 추가했다.
- **하위 호환**: 기존 `inter_xs`/`inter_ys` 필드·i18n 키(`approval.inter_xs_applied`/`_ys_applied`)는 삭제하지 않고 그대로 둔다. `PagedDetailView`는 `in_apply`가 있는(신규 작성) 문서는 새 값으로, 없는(레거시) 문서는 기존 `inter_xs`/`inter_ys` 배지로 표시한다.
- **화이트리스트 동기화**: 프론트 `MAP_DETAIL_KEYS`(`constants.ts`)와 백엔드 `RequestDocument.MAP_APPLY_KEYS`(`models.py`)에 `in_apply`·`inter_select` 동시 추가. `detail`은 `additional_notes` JSON 저장이라 마이그레이션 불필요. ※ 두 상수는 2026-08-05 삭제됨(`in_apply`·`inter_select` 저장은 그대로).

### 추가 변경 이력 (2026-07-31 — StepMap 버튼 스타일 통일 + 상세보기 INTER 표시 개선)

- **버튼 스타일 `map-type-btn` 통일**: 위 IN 적용 O/X·Xs/Ys/XYs/없음 2개 그룹과 기존 **Map Option(10개 토글)** 이 쓰던 `map-option-btn`(채워진 배경 활성 스타일)을 `map-type-btn`(외곽선 강조 활성 스타일, MAP 요청 목적 버튼과 동일)으로 통일했다. 이로써 `map-option-btn`을 쓰는 곳이 없어져 `global.css`에서 해당 클래스 정의를 삭제했다.
- **인라인 스타일 토글 버튼도 `map-type-btn`으로 통일**: `StepMap`의 **REV Layer 드래그 다중선택 버튼**, `Step3`의 **TBV/TLV SD 선택 버튼**이 각각 하드코딩된 인라인 스타일(파란 배경 활성)을 쓰고 있던 것을 `map-type-btn` 클래스로 교체했다. **스타일만 변경**했고 드래그 다중선택·단일선택 동작 로직은 그대로다.
- **상세보기 INTER 블록 상시 노출 + "없음" 표시**: `PagedDetailView`의 MAP 탭에서 `Inter`(3번) 블록이 기존에는 `inter === 'YES'`일 때만 렌더링되던 것을 **항상 렌더링**하도록 바꾸고, `NO`일 때는 Map Option 블록과 동일하게 회색 `없음` 텍스트를 표시한다. `YES`일 때 표시 로직(신규 `in_apply`/`inter_select` vs 레거시 `inter_xs`/`inter_ys` 배지)은 기존과 동일하다.

### 추가 변경 이력 (2026-07 — Validation System 대상/비대상)

- **저장 위치**: `additional_notes` JSON 의 `detail` 하위. 모델 필드가 아니므로 마이그레이션이 없다.

| 키 | 값 | 설명 |
|---|---|---|
| `validation_system` | `'YES'`(대상) / `'NO'`(비대상) / `'NA'`(해당없음) | 현재 유효값. **판정 주체는 상신자 하나** — 상신 시 정하고, 결재 중에도 상신자 본인만 바꾼다. MASK(E) 팀은 확인 후 합의만 한다 |
| `validation_system_submitted` | `'YES'` / `'NO'` / `'NA'` | 상신·재상신 시점의 상신자 값. 이후 상신자가 결재 중에 바꿔도 유지돼 '상신 시 판단'과 '현재 값'의 차이를 남긴다. 임시저장에는 기록하지 않는다 |
| `validation_system_changed_by` | 문자열 | 마지막으로 값을 바꾼 사람(이름 또는 loginid). 상신 시점에는 기록되지 않고, 결재 중 변경 시에만 남는다 |
| `validation_system_changed_at` | ISO 8601 문자열 | 마지막 변경 시각 |

- **3상태의 의미**: 판정 키워드(`plel`)가 J-layer 에 **하나도 없으면** 판정 자체가 성립하지 않으므로 `'NA'`(해당없음)이고, 이때는 **E(MASK) 단계도 결재 경로에 생성되지 않는다**(`docs/APPROVAL.md` Case E). 키워드가 있으면 자동 판정은 `'YES'`(대상)이며, 상신자가 토글로 `'NO'`(비대상)를 고를 수 있다 — 그 판단이 맞는지 검증하는 것이 MASK(E) 단계의 역할이다. 즉 `'NO'` 는 자동 판정으로는 나오지 않는다.
- **자동 판정**: `autoValidationSystem()`(`RequestPage/helpers.ts`) — 활성(비-disabled) J-layer 행의 `pp` 에 키워드가 하나라도 있으면 `'YES'`, 아니면 `'NA'`. 판정 단일 소스는 이 프론트 함수이며, 백엔드는 저장된 값을 그대로 신뢰한다. 다만 **E 단계 생성 여부만은** 백엔드 `RequestDocument.has_ppid_plel()` 이 저장된 `jayerRows` 를 직접 스캔해 결정한다(상신 시 disabled 행은 저장에서 제외되므로 두 판정 기준은 일치한다).
- **상신 UI**: 위저드 3단계(J-layer) 표 상단 토글. J-layer 가 바뀌면 자동 판정으로 값이 갱신되지만, 상신자가 토글을 직접 누르면 이후에는 J-layer 를 고쳐도 자동 갱신하지 않는다. **단 키워드가 전부 사라지면** 수동 설정 이력과 무관하게 `'NA'` 로 되돌아가고 토글이 비활성(희미 + '해당없음' 표기)된다 — 그러지 않으면 저장값은 `'NO'` 인데 E 단계는 생기지 않는 불일치가 남는다.
- **상신자 변경 (결재 진행 중)**: `POST /api/documents/<id>/validation-system/` — body `{"value": "YES"|"NO"}`. 인가는 **상신자 본인 또는 MASTER**. 수정 창은 `status ∈ {under_review, pause}` 이면서 **E(MASK) 단계가 통과되기 전**까지 열린다(백엔드 `_stage_reviewers_complete(doc,'E',round)` 가 판정 — E 담당자 합의 + **지정된 EV 전원** 합의(AND)로 닫힌다). 값 변경 시 `validation_system_changed_by/at` 이 함께 기록되고, `validation_system_submitted` 는 바뀌지 않는다.
  - **되감지 않는다 (2026-08-06)**: E 담당자가 이미 합의한 뒤 값이 실제로 달라져도 `E`/`EV` step 의 `action` 은 그대로다. 변경 사실만 E step `comment` 에 `[값 변경 …]` note 로 덧붙는다(`backend/api/views.py` `_note_validation_system_change`). `EV` step 도 삭제되지 않으므로, 아직 아무도 합의하지 않았다면 이후 합의하는 검토자가 **바뀐 값을 보고** 판단한다. 응답에 `rewound` 필드는 없다. ⚠️ E 담당자 본인의 재확인은 강제되지 않는다 — 되감기가 만들던 잠금·이력 소실보다 낫다고 판단해 의도적으로 택한 트레이드오프이며, 그래서 `comment` note 가 유일한 감사 추적이다(`docs/APPROVAL.md` 2026-08 항목 참고).
- **MASK 는 값을 바꾸지 않는다**: `approve-step` 의 `validation_system` 수용은 제거됐다. MASK 가 이견이면 `reject-step` 을 누르는데, **(2026-09) 이제는 다른 단계와 동일하게 즉시 문서를 반려한다** — 결재를 되돌리지 않던 '수정 요청' 특례는 완전히 삭제됐다(§`docs/APPROVAL.md` Case H, 2026-09 항목). 즉 값을 고치려면 재상신(PL 검토부터)해야 하며, 위 "상신자 변경(결재 진행 중)" 수정 창도 반려 시점에 함께 닫힌다.
- **레거시 문서**: 두 키가 없는 문서는 저장된 `jayerRows` 로 그때그때 폴백 판정해 보여준다(위저드 J-layer 단계·MASK 담당자 합의 모달·상세보기 J-layer 탭 공통).
- **사내 용어 교체 (⚠️ 여기 한 곳만 고친다)**: 저장소에 커밋된 `Validation System` 은 **가명**이다. 사내 정식 용어로 바꿀 때는 `frontend/src/locales/ko.json` 과 `en.json` 의 **`request.validation_system` 값 한 줄씩**만 고치면 된다. 작성 3단계 J-layer 표 상단 라벨, 상세보기 J-layer 탭 라벨, 전체 가이드 결재 경로 주석(`approval.route_diagram.note_e`)이 모두 따라 바뀐다 — 뒤의 두 문구는 값 안에서 i18next 중첩 참조 `$t(request.validation_system)` 로 이 키를 가리키기 때문이다.
  - **다른 문구에 용어를 직접 쓰지 말 것.** 새 문구가 필요하면 반드시 `$t(request.validation_system)` 으로 참조한다. 하드코딩하면 `frontend/src/locales/terminology.test.ts` 가 실패한다.
  - **변수·상수·키 이름(`validation_system`, `VS_TARGET`, `autoValidationSystem` 등)은 가명 그대로 둔다.** 사용자에게 보이지 않는다.
  - **`plel` 은 가명이 아니라 실제 사내 값**이라 교체 대상이 아니다(`VALIDATION_KEYWORD`, `RequestDocument.VALIDATION_KEYWORD`).
  - 백엔드 `views.py` 의 400 에러 메시지 `'유효하지 않은 Validation System 값입니다.'` 는 i18n 밖이라 자동 반영되지 않는다. UI 가 `YES`/`NO` 만 보내므로 요청을 직접 위조할 때만 노출되는 방어 메시지다.

### 추가 변경 이력 (2026-09 — Partial Shot 상신 후 수정 + 두 기능 모두 무메일)

- **Partial Shot 도 상신 후 O 단계가 끝나기 전까지 상신자 본인이 직접 수정 가능**: Validation System 과 동일한 구조를 O-layer 에 그대로 적용했다.

| 키 | 값 | 설명 |
|---|---|---|
| `partial_shot` | `'O'` / `'X'` | 현재 유효값. 상신 시 정하고, 결재 중에도 **상신자 본인(또는 MASTER)만** 바꿀 수 있다 |
| `partial_shot_changed_by` | 문자열 | 마지막으로 값을 바꾼 사람(이름 또는 loginid) |
| `partial_shot_changed_at` | ISO 8601 문자열 | 마지막 변경 시각 |

  - **엔드포인트**: `POST /api/documents/<id>/partial-shot/` — body `{"value": "O"|"X"}`. 인가·상태 조건은 `validation-system` 과 동일(`status ∈ {under_review, pause}`, 상신자 본인/MASTER).
  - **닫히는 시점**: O 단계가 **담당자 검토자(OV) 없이** 담당자 본인 합의만으로 끝나므로(`_stage_reviewers_complete(doc,'O',round)` — `_REVIEW_AGENT_OF` 에 `'O'` 매핑이 없어 검토자 0명 = 즉시 완료 취급), Validation System 의 "이미 합의된 뒤에도 EV 가 남아있으면 값이 바뀔 수 있다"는 중간 상태가 O 에는 존재하지 않는다. 그래서 O 합의 후에는 요청 자체가 **400 으로 거절**되고, `_note_validation_system_change` 같은 "합의 후 변경 note" 로직은 두지 않았다(호출될 일이 없다).
  - **상세보기 표시/수정**: O-layer "정보" 탭. `PagedDetailView`가 `canEditPartialShot`(호출부가 판정, `ApprovalPage.tsx`) + `onPartialShotChange` 를 받으면 읽기전용 배지 대신 `Step3.tsx` 위저드와 같은 `O`/`X` 토글(`map-type-btn`)을 보여준다.
  - **`validation_system_submitted` 같은 "상신 시 값" 병기는 두지 않는다** — Validation System 은 상신자(자동판정)와 MASK(검증)라는 서로 다른 주체가 값을 놓고 다를 수 있어 병기가 의미 있었지만, Partial Shot 은 편집 주체가 상신자 한 명뿐이라 대조할 다른 값이 없다.

- **Validation System / Partial Shot 모두 값이 바뀌어도 메일을 보내지 않는다 (2026-09 정책 변경)**: 기존에 있던 `validation_system_changed` 메일 이벤트(`mailer.enqueue_validation_system_changed`, `MailNotification.EVENT_CHOICES` 의 `'validation_system_changed'`)를 **완전히 제거**했다 — 함수·이벤트 타입 등록(모델 choices + 신규 migration)·본문 분기·docstring까지 전부. Partial Shot 은 애초에 메일 이벤트를 만들지 않았다. 두 값 모두 결재 현황/상세보기 화면에서만 확인한다.
  - 관련: `docs/MAIL.md` §4(엔드포인트별 메일 발송 표)에서도 `validation-system` 행이 "무메일"로 바뀌었다.

### 추가 변경 이력 (2026-07 — O-layer 정보 탭 입력 잠금)

- **O-layer 정보 탭(Partial Shot·TBV/TLV) 잠금**: `Step3.tsx`에 `oayerInfoLocked` prop 추가(`index.tsx`에서 `isOnlyMap`으로 계산). Partial Shot O/X 토글, TBV/TLV 두께 토글, SD 선택 버튼, 비고 X/Y/사용여부 입력·행 추가/삭제, TBV/TLV 항목 추가/삭제 버튼 전체에 `disabled` 적용.
  > 도입 당시에는 `Only MAP`·`완성된 MAP 변경` 두 모드가 대상이었으나, 후자는 2026-08-05 삭제되어 현재는 `Only MAP` 전용이다.

### 추가 변경 이력 (2026-07 — 재상신 변경이력 표시 개선)

- 상세 보기(`PagedDetailView`)의 재상신 변경 강조를 4가지로 확장. 상세는 `docs/APPROVAL.md` §7 참조.
  - **엠샷/생산정보/REV 블록**: 빨간 테두리 + **'이력 확인'** 버튼(이전/현재 비교 모달) 추가.
  - **J/O/BB 표 이력**: 세로 3열 → **원본 표 형식 가로 비교**(변경 전/후 2행, 바뀐 셀 강조).
  - **O-ayer 정보탭**(Partial Shot·TBV/TLV): 누락돼 있던 변경 강조·이력 확인·탭 배지 추가.
  - **n회차 이력**: `FieldHistoryModal`에 회차별 변경(최초/변경됨/변경 없음) 열 추가. `history[]` 누적 구조는 불변.

### 추가 변경 이력 (2026-08 — 엠샷 이력 모달 이미지 표시)

- 「엠샷 변경 이력」 모달의 첨부 이미지 행이 **파일 경로 문자열**(`mshot_images/mshot_….png`)로 보이던 것을 **썸네일 이미지**로 바꿨다. 대상은 `mshot_image_copy` / `_top` / `_bottom` 3종.
  - `PagedDetailView.tsx`의 `DiffRow` 에 선택적 `kind?: 'text' | 'image'` 추가. `buildMshotRows` 의 이미지 행에만 `kind: 'image'` 를 부여하므로 **생산정보·REV 이력 모달은 종전과 동일한 텍스트 표시**다.
  - `FieldGroupHistoryModal` 은 `kind === 'image'` 이고 값이 있을 때만 `<img src={/media/<경로>}>` 를 그린다. 값이 비면(신규 첨부의 '변경 전', 삭제의 '변경 후') 기존과 같이 `-` 로 둔다 — 빈 `src` 로 깨진 이미지가 뜨는 것을 막는다.
  - 썸네일 크기 상수: `DIFF_THUMB_MAX_WIDTH=220` / `DIFF_THUMB_MAX_HEIGHT=150` (블록 본체의 600×420 보다 작게 두어 변경 전·후가 한 화면에 들어온다). 경로 prefix 는 `MEDIA_URL_PREFIX='/media/'`.
  - 테두리 색은 표의 기존 색 규칙을 따른다 — 변경 전 `#dc3545`, 변경 후 `#155724`. 확대(클릭) 동작은 없다.

### 추가 변경 이력 (2026-08 — 이력 확인 모드 이원화)

상세 보기의 '이력 확인'이 **화면에 따라 다르게 동작**한다. `PagedDetailView` 의 `historyMode` prop 하나로 갈리며, `HistoryPage`(승인 완료 문서 전용, `status=approved`)에서만 `true` 다. `ApprovalPage`는 넘기지 않으므로 기본 `false`.

| | 결재 진행 중 (`ApprovalPage`) | 이력 조회 (`HistoryPage`) |
|---|---|---|
| 강조·버튼 조건 | **직전 회차와 다를 때만** | **전 회차 중 한 번이라도 변경** |
| 모달 내용 | **변경 전 / 변경 후만** | **회차별 전체**(1차·2차·…·현재) |

- 대상은 9곳 전부 — 칩 14종 / O-layer 정보탭 3종 / 엠샷 / 생산정보 / REV / 지도 옵션 / J-ayer·O-ayer·뼈찜 표 행.
- **진행 중 통일**: 종전에 칩·O-layer 정보탭만 회차별 표(`FieldHistoryModal`)로 뜨던 것을 전/후 2열로 바꿔 나머지와 맞췄다. `FieldHistoryModal` 이 `historyMode=false` 면 `FieldGroupHistoryModal` 로 위임한다.
- **회차 축**: `roundSnaps: RoundSnapshot[]` = `history[]` + 현재값을 한 배열로 묶은 것. 이력 UI 전부가 이 배열 하나를 공유한다(결재 경로 섹션의 `rounds`(회차 번호 배열)와 다른 값이라 이름을 구분했다).
- **판정 함수**: `computeEverChangedFields`(인접 회차 diff 합집합) / `computeTableEverChanged`(행 단위). 값이 되돌아온 필드(A→B→A)도 이력 조회에서는 잡힌다.
- **회차별 모달 3종 추가**: `FieldGroupRoundHistoryModal`(행=항목, 열=회차 · 이미지 셀은 썸네일) / `RowRoundHistoryModal`(표 행: 행=회차, 열=필드) / 지도 옵션은 회차별 태그 목록.
- **표 행 매칭**: `matchPrevRows` — 강조 판정(`computeTableDiff`)과 회차별 모달(`buildRowTimeline`)이 **같은 함수**를 쓰므로 판정과 내용이 어긋나지 않는다. 세 단계를 순서대로 시도한다.
  1. **id** — 손대지 않은 행. 회차 간 겹치는 id 가 **하나도 없으면**(표가 통째로 재생성된 경우) 위치(index) 폴백.
     **(2026-10-21 변경)** J-ayer·O-ayer 는 위치 대신 `process_id+PP` → `process_id+Layer` → 신규/삭제 로 짝짓는다(뼈찜만 위치 폴백 유지). 아래 2026-10-21 항목 참조.
  2. **`sourceJayerRowId`** — bb 행 전용. **(2026-08 추가)** J-ayer 행을 고치면 매핑된 bb 행이 삭제되고(`unmapJayerRows`), 다시 지정하면 **새 id 로 만들어져 배열 끝에 붙는다**(`handleApplyMappings` → `makeBbRow`). id 로는 짝을 못 찾지만 **어느 J-ayer 행에서 왔는지**는 남으므로 그 값으로 이전 지정을 찾는다. 한 J 행에 bb 행이 여럿이면 **등장 순서대로** 짝짓는다.
     - `entryId` 는 키로 쓰지 **않는다** — 지정이 바뀌면 그 값 자체가 바뀌어 짝이 깨진다.
     - 이 덕분에 **같은 외부 데이터를 다시 고른 재지정은 변경으로 잡히지 않고**, 다른 데이터를 골랐을 때만 이전 지정과 비교돼 강조된다. (종전에는 id 가 달라져 무조건 "새 행"으로 잡히고, 그러면서도 버튼은 안 떠 **빨갛기만 하고 눌러볼 수 없는 행**이 남았다.)
  3. 짝이 없으면 **이번 회차에 새로 생긴 행**(J-ayer 신규 행에서 온 bb, 수기 추가 행 등)이다. 이때도 모달을 열 수 있고 **변경 전 = `(없음)`** 으로 보여준다(`RowDiffModal.prevRow` 가 `null` 허용). 표 3종 공통 동작이다.
- **이력 버튼 노출**: `canOpenRowHistory` 는 **이전 회차가 있으면**(`rounds.length > 1`) 띄운다. 종전처럼 "직전 회차에 짝이 있을 때"로 막지 않으므로, 강조만 되고 눌러볼 수 없는 행이 남지 않는다.
- **블록 빌더 시그니처 변경**: `buildMshotRows(prev, cur)` → `buildMshotItems(d)` (생산정보·REV 동일). 한 회차만 받는 순수 함수라 전/후 표와 회차별 표가 같은 함수를 공유한다. 전/후 표는 `toDiffRows` 로 조립한다.
- 전체 가이드 투어는 `ApprovalPage` 기준(`open-rowdiff`)이므로 종전 전/후 모달 그대로다.

### 추가 변경 이력 (2026-08 — 이력 누락·오탐 3건 수정)

**1. 흐름도(flow_chart) 이력 신설** — 그동안 이력 UI 가 아예 없어 값이 바뀌어도 표시되지 않았다.
- 섹션 카드에 빨간 테두리 + '이력 확인'(`flowChanged = changedFields.has('flow_chart')`).
- **블록 단위**로 표 전체를 구간별로 쌓아 보여준다(`renderFlowHistory`) — 진행 중은 `변경 전`/`변경 후`, 이력 조회는 회차별. 흐름도는 행 추가·삭제가 잦아 행끼리 짝지어 비교하면 늘고 준 것을 놓치기 때문에 행 단위를 쓰지 않는다.

**2. 표로 입력한 항목을 이력에서도 표로** — REV `Layer / GDS`, O-ayer 정보탭 `TBV/TLV` 가 `G1: L1,L2` / `[3] (1,2:O)` 같은 한 줄 문자열로 눌려 있었다.
- `DiffItem`/`DiffRow` 에 `kind: 'table'` 과 `DiffTable { headers, rows }` 추가. `buildRevTable`(GDS·Layer) / `buildTbvtlvTable`(SD 선택·No·X·Y·사용여부)이 원본 입력 표와 같은 열 구성을 만든다.
- `DiffMiniTable` 이 렌더하며 **다른 쪽과 값이 다른 셀만 강조**한다(진행 중: 전=빨강/후=초록, 이력 조회: 직전 회차 대비 빨강). 상대 쪽에 없는 행은 행 전체가 강조된다. 셀 강조가 있으므로 그 행에는 행 전체 배경색을 입히지 않는다.
- TBV/TLV 는 `FieldHistoryModal` 경로라 `buildTable` prop 으로 주입한다. 구버전(자유 입력 `note`) 저장분은 좌표 행이 없어 SD 칸에 `SD (note)` 형태로 함께 적어 값을 잃지 않는다.

**3. J/O/BB 표 변경 오탐 제거 [동작 변경]** — 아무것도 고치지 않아도 이력이 뜨던 문제.
- 원인: `rowContentSig` 가 `id·sortOrder·disabled·sourceJayerRowId` 만 빼고 **나머지 전 필드**를 비교했다. 화면에 없는 `loaded`·`manuallyDisabled`·`entryId`·`entryIdx` 가 포함됐는데, 이 값들은 재상신 편집 로드 때 시스템이 재계산·백필한다(`RequestPage/index.tsx:855-877`).
- 수정: **비교 기준 = 이력 모달의 표시 컬럼**. 컬럼 정의를 모듈 상수 `JAYER_DIFF_FIELDS` / `OAYER_DIFF_FIELDS` / `BB_DIFF_FIELDS` 로 올리고, `rowContentSig(row, fields)` · `computeTableDiff(cur, prev, fields)` · `computeTableEverChanged(..., fields)` 가 이를 받는다. 표 컴포넌트는 `toDiffFields(defs, t)` 로 같은 정의에서 라벨을 만든다.
- 정의가 한 곳이라 **행 타입에 새 내부 필드가 추가돼도 오탐이 재발하지 않는다**(종전 제외 목록 방식은 갱신을 빠뜨리면 그대로 버그였다).
- J-ayer 이력 모달의 `Layer` 컬럼은 원본 표 헤더에 없지만 **유지**한다 — 비교 기준이므로 빼면 `layerid` 변경이 이력에서 사라진다.

### 추가 변경 이력 (2026-07 — 조건부 필드 초기화 + REV i18n)

- **조건부 섹션 '해제' 시 하위 값 초기화(감사 R-2~R-6)**: 숨겨진 채 state 에 남아 backend 에 잘못 저장되던 값들을 비운다. `index.tsx` 핸들러 + `StepMap` select 연결.
  - `handleOnlyProdcChange`(C가문 No): REV·상/중/하판·지도편차(prodc)·prodc 옵션·`prodcCopyRegion` 초기화.
  - `handleMapChangeChange`(`변경 없음`): `map_value_x/y`·`map_reason` 초기화.
  - `handleEaChangeChange`(`변경 없음`): `ea_value` 초기화.
  - `handleMshotChangeChange`(없음·삭제): `mshot_image_copy/top/bottom` 초기화(다중 붙여넣기는 원래 마지막 1개만 저장).
  - **메인 라인 변경 effect(R-6)**: `prodc_*`·`prodc_middle_use`·지도편차·`rev_yn/rev_entries`·`prodcCopyRegion`·리전 옵션까지 함께 초기화.
- **REV 하드코딩 i18n 이관**: `REV 여부`·`GDS version`·`Layer / GDS version`·`GDS version 입력`·`모든 Layer가 추가되었습니다.`·`+ 추가`·`삭제`(표) → `request.rev_*` / `common.delete` 키(ko/en 동시).

### 추가 변경 이력 (2026-07 — MAP(C가문) 입력 UX 수정)

- **C가문 '적용 위치' 중앙 선택 시 자동 사용**: `handleProdcRegionSelect` 에서 중앙(middle) 라디오 선택 시 `prodc_middle_use='사용'` 으로 바꿔 행이 펼쳐지고 데이터가 채워지도록 했다(다른 위치로 전환 시 '미사용' 복원). 기존에는 중앙 선택 시 데이터는 복사되나 사용여부가 '미사용'이라 `ProdcRow` 가 셀렉트를 숨겨 보이지 않았다.
- **C가문 리전별 드롭다운이 각 리전 라인 기준으로 동작**: 이전에는 prodc top/middle/bottom 의 조합법·제품 옵션이 Step1 메인 `detail.line` 로만 로드돼 라인이 고정된 것처럼 보였다. 리전별 조합법 옵션 상태(`top/middle/bottomProcessOptions`)와 `prodc_{region}_line` 변경 effect 를 추가하고, `handleProdcProcessChange` 가 해당 리전 라인 기준으로 제품을 조회하도록 바꿨다(`handleProdcLineChange` 로 라인 직접 변경 시 하위 초기화). `ProdcRow` 는 리전별 `processOptions` 와 `onLineChange` 를 받는다.
- **REV Layer 드래그 다중 선택 + 표 확대**: `StepMap` 의 REV Layer 버튼을 마우스 드래그로 지나가며 일괄 선택/해제하도록 했다(첫 버튼에서 add/remove 모드 결정, 클릭 개별 토글 유지). 추가 항목 표는 인라인 12px 소형에서 앱 공용 `.table`(`.table-wrapper`) 스타일로 교체해 크기·디자인을 통일했다.
- **MAP 변경 X/Y 정렬 + X 부호 검증 0 예외**: C가문 지도편차 행의 위치 라벨에 있던 `marginBottom:4` 인라인을 제거해 X/Y 입력이 동일선상에 정렬되도록 했다(`.form-group` gap 6px 로 통일). 검증에서 X_top/X_bottom 은 절대값이 같고 **0이 아닐 때만** 부호가 서로 반대여야 하도록 바꿔(`xTop !== 0 && Math.sign(...)===...`), 0/0 은 Y처럼 허용된다.

### 추가 변경 이력 (2026-07 — J/O-ayer 차용 행 필수값)

- **new_or_copy='차용' 행은 product_name·step 필수**: J-ayer(Step3)·O-ayer(Step4) 표는 원래 행 단위 필수값 검증을 두지 않았으나, `차용`으로 지정한 활성(`!disabled`) 행만 예외로 `product_name`·`step`을 반드시 채우도록 했다. 순수 헬퍼 `findNocBorrowViolations`(`helpers.ts`)가 위반 행 id를 반환.
  - **검증 시점**: J-ayer는 step3→4 전환 시(`handleNextStep`), O-ayer는 step4→5 전환 시, 그리고 최종 상신(step5)에도 동일 검사를 반복(초안 복원 등으로 단계를 건너뛰는 경로 대비 안전망). 모든 모드(신규/재상신/재개)에 동일 적용.
  - **`handleNextStep` 검증 누락 수정**: 기존엔 step 1/2/4만 `validate()`를 호출해 J-ayer(step3)는 아예 검증되지 않던 상태였다. step 3도 트리거 조건에 추가.
  - **에러 표시**: 흐름도 `flow_step_${row.id}_${field}` 패턴과 동일하게 행별 `jayer_noc_${id}_product_name`/`_step`(O-ayer는 `oayer_noc_*`) 키로 **해당 셀에 빨간 테두리**를 표시한다. 표 상단 고정 문구는 **두지 않고**(토스트와 중복이라 제거), 안내는 토스트(`jayer_noc_required`/`oayer_noc_required`, count 보간) 하나로만 한다.
  - **문제 셀로 자동 스크롤**: 문제 있는 `product_name`/`step` `<input>`에 스크롤 타겟 마커 클래스 `field-error-target`을 부여하고, `scrollToFirstError`가 `.form-error` 외에 이 클래스도 인식하도록 확장했다. 다른 `.form-error` 필드(예: 필수 입력 required)는 기존처럼 `field-error-flash`(노란 깜빡임)까지 재생하지만, 표 셀 타겟(`field-error-target`)은 **깜빡임 없이** `scrollIntoView`(중앙 정렬) + 포커스만 수행한다.
  - **`scrollToFirstError` O-ayer 탭 전환 수정**: O-ayer 표 에러가 있을 때는 Partial Shot이 있는 'info' 탭으로 강제 전환하지 않도록 조건 추가(표는 'table' 탭에 있으므로). `errors` state 는 setErrors 직후 이 함수 안에서는 아직 갱신 전이라(스테일 클로저), `oayerRows`/`detail.partial_shot` 원본 값으로 직접 재계산해 판단한다.

### 추가 변경 이력 (2026-08 — J-ayer 차용 행 item_id(ID) 필수 추가)

- **new_or_copy='차용' 행은 item_id(ID)도 필수**: `item_id`는 J-ayer(`JayerRow`) 전용 필드로 O-ayer(`OayerRow`)에는 존재하지 않아, 이 필수값 규칙은 **J-ayer(Step2/Step3)에만 적용**되고 O-ayer는 대상이 아니다(기존 product_name·step 규칙은 J/O 공통으로 계속 유지).
  - 순수 헬퍼 `findNocBorrowItemIdViolations`(`helpers.ts`)가 `!disabled && new_or_copy==='차용' && !item_id.trim()`인 J-ayer 행 id를 반환. `product_name`/`step`용 `findNocBorrowViolations`와 별도 헬퍼로 분리했다(O-ayer 타입에는 `item_id` 필드가 없어 시그니처를 공유할 수 없음).
  - **검증 시점**: 기존 `product_name`·`step` 검증과 동일하게 J-ayer step3→4 전환 시, 그리고 상신 시 최종 안전망에서 함께 검사한다(`index.tsx`).
  - **에러 표시**: `jayer_noc_${id}_item_id` 키로 ID 셀(`<td>`)에 `field-error-target` 클래스 + `AutocompleteInput`의 `inputStyle`로 빨간 테두리를 표시한다(`st`/`new_or_copy` 드롭다운 셀과 동일 패턴). 토스트 카운트(`jayer_noc_required`)는 product_name/step/item_id 위반을 합쳐 **행 단위 중복 없이** 집계한다.
  - **문구**: `jayer_noc_required`/`jayer_noc_field_error`(ko/en) 문구에 "ID"를 추가해 제품 이름·STEP·ID 셋 중 무엇이든 비어 있으면 안내하도록 갱신했다. `oayer_noc_*` 문구는 변경하지 않았다(item_id 대상 아님).
  - **예외 (2026-10-22 — PPID 문구로 ID 필수 면제)**: J-ayer 행의 `pp`(PPID)에 `ITEM_ID_OPTIONAL_PP_KEYWORDS`(`constants.ts`, 초기값 `['PPTT']`) 중 하나라도 포함되면(**대소문자 무관·부분 일치**, 판정 `isItemIdOptionalPp` — `helpers.ts`), 차용 행이어도 `findNocBorrowItemIdViolations` 가 그 행을 위반에서 뺀다. 그런 PPID 는 ID 바코드가 있을 수도 없을 수도 있어 필수가 아니기 때문이다.
    - **면제 범위는 ID 하나뿐**: 같은 행의 제품 이름·STEP 필수(`findNocBorrowViolations`)는 그대로 검사한다.
    - **검사만 통과**: 화면 표시(ID 칸 스타일·안내 문구)와 ko/en 문구는 바꾸지 않았다. 문구를 넣으면 ID 칸이 빨간 테두리로 막히지 않을 뿐이다.
    - **문구 관리**: 코드 상수로 고정한다. 문구 추가·수정은 `ITEM_ID_OPTIONAL_PP_KEYWORDS` 배열을 직접 고친다(관리 화면 없음).
    - **백엔드 영향 없음**: item_id 필수 검사는 프론트에만 있다(백엔드에는 차용 item_id 검증이 없음).

### 추가 변경 이력 (2026-07 — MAP/예외구역 숫자 입력 + TBV/TLV 개편)

- **MAP X/Y·예외구역 값 숫자 전용 입력**: `map_value_x`/`map_value_y`(일반 + C가문 상/하판, 총 6개) · `ea_value`에 `sanitizeSignedDecimal`(`helpers.ts`, 부호 맨 앞 1개·소수점 1개만 허용) 적용. `StepMap.tsx`에서 `handleDetailChange` 대신 `handleDetailSet`으로 교체 호출, `inputMode="decimal"` 힌트 추가.
- **상세뷰 단위 표시**: 결재현황/이력조회 공용 `PagedDetailView.tsx`에서 MAP X/Y 값 뒤에 `um`, 예외구역 값 뒤에 `mm`을 붙여 표시(C가문 상/하판 포함). 저장값 자체는 순수 숫자 문자열이고 단위는 표시 시점에만 접미.
- **TBV/TLV 두께 버튼화**: 자유 텍스트 입력 → Partial Shot과 동일한 `map-type-btn` 2버튼 토글(`request.tbvtlv_thickness_10`="10.0um", `_15`="15.0um", ko/en 동시 등록 — 하드코딩 없음).
- **TBV/TLV 비고 → X/Y 좌표 표**: 자유 텍스트(`note`) 입력을 No/X/Y/사용여부(O·X) 표로 전면 교체.
  - 타입: `DetailFormState.tbvtlv_entries`를 `{sds, note?, noteRows?}[]`로 확장(`TbvtlvNoteRow` 신규, `types/index.ts`). `note`는 과거 저장분 하위 호환 전용 — 신규 작성은 `noteRows`만 채운다. 백엔드는 스키마 없는 JSON 저장이라 마이그레이션 불필요.
  - **엑셀 붙여넣기**(`handleTbvtlvCoordPaste`, `Step3.tsx`): X 또는 Y 칸에 붙여넣으면, 탭으로 2열(X,Y)이면 두 칸에 동시에, 1열이면 붙여넣은 칸만 채운다. 줄바꿈으로 여러 행이면 기존 행 수를 넘는 만큼 자동으로 행 생성.
  - No 컬럼은 자동 순번(입력 불가)이며 **배경색 없음**(다른 셀과 동일 톤). 사용 여부는 단순 표시용 O/X 드롭다운(검증에 영향 없음).
  - `+ 행 추가`/행별 `삭제`로 수동 조정 가능. `+ 추가` 클릭 시 현재 SD+표 세트가 확정되어 아래 "추가된 항목"에 **가로로 나란히(줄바꿈) 읽기전용**으로 쌓이고, 입력 영역은 다음 항목을 위해 1행짜리로 초기화된다(SD 선택 스코프 — 항목마다 독립된 표).
  - `PagedDetailView.tsx`도 동일 톤·가로 배치로 항목별 표를 렌더. `noteRows`가 없는 과거 저장분은 표 대신 기존처럼 텍스트 한 줄로 표시(데이터 손실 없음).

### 추가 변경 이력 (2026-07 — 결재 중단/재개)

- **중단(PAUSE) 문서 재개**: `status == 'pause'` 문서를 `/request` 로 편집(editDocId) 시, 편집 로드에서 `editDocStatus` 를 기록하고 `isResumeMode` 로 분기한다. 상신 모달·STEP5 버튼 라벨이 '재개'(`approval.resume`)로 바뀌고, 지정 PL 선택 UI·필수 검증을 건너뛴다(재개는 멈춘 단계부터 이어지므로 지정 PL 불필요). `handleSubmit` 은 문서 상태가 pause 면 update 후 `documentsAPI.resume` 를 호출한다(상신/재상신 대신). 상세는 `docs/APPROVAL.md` Case M 참조.

### 추가 변경 이력 (2026-09 — 중단(PAUSE) 재개 편집 시 MAP 정보 잠금)

- **R(+RV) 합의 완료 후 중단된 문서는 MAP 정보를 수정할 수 없다**: `doc_permissions.map_info_locked(document)` 가
  `status == 'pause'` 이고 현재 회차 R(+RV) 가 전원 approved 일 때 참을 반환한다(경로 무관 —
  `RequestDocument.is_r_stage_completed`). 서버는 `RequestDocumentSerializer` 응답에
  `map_info_locked` 를 내려주고, `RequestPage`(`isResumeMode` 편집 로드)가 이를 상태로 저장해
  `StepMap`(2단계)에 전달한다. `StepMap` 은 잠금 상태면 MAP 정보 섹션 전체(초기화 버튼 포함 — 버튼은 2026-10-04 삭제)를
  `pointer-events: none` + 흐림 처리로 막고 안내 문구(`request.map_info_locked_notice`, ko/en)를
  보여준다. 프론트 잠금은 UX 용이고, 실제 강제는 백엔드다 — `RequestDocumentViewSet.update` 가
  `RequestDocument.MAP_INFO_FIELDS`(StepMap 소유 필드 전체, `mapInfoDefaults()` 와 같은 키
  목록) 중 하나라도 저장값과 달라진 PATCH 를 400 으로 거부한다(`changed_map_info_fields`).
  R 단계 자체가 없는 'ADI CD 변경'은 대상이 아니다. 결재 흐름은 바꾸지 않는 편집 권한 제약이라
  결재 경로·메일에는 영향이 없다. 상세는 `docs/APPROVAL.md` Case M(2026-09 항목) 참조.

### 추가 변경 이력 (2026-07-01)

- **상신 모달에 통보처(Notifier) 다중 지정 추가**: 지정 PL 아래에 "통보처" 필드를 추가해 **결재 권한 없이 메일 통보만 받을 인원을 여러 명** 지정할 수 있다(선택).
  - 후보는 전체 사용자(role 무관, 본인 제외). 검색→선택→칩(태그) 방식이며 `detail.notifiers = [{loginid, name}]`에 저장된다(`additional_notes` JSON, 마이그레이션 불필요).
  - 이메일 stale 방지를 위해 **이메일은 저장하지 않고** 발송 시점에 `loginid`로 조회한다.
  - 메일: **상신·재상신 시**(`notify_submitted`), **결재 완료 시**(`notify_approved`) 통보처 전원에게 발송. 결재 경로 상세 탭에는 **의뢰자 다음 '통보처' 행**으로 표시(결재 경로에는 미포함, 2026-07 위치 이동·이메일 병기). 상세는 `docs/APPROVAL.md`·`docs/MAIL.md` 참조.

- **주소록(통보처 프리셋) 저장/불러오기 (2026-07 추가)**: 통보처로 자주 쓰는 사람 묶음을 주소록으로 저장해 상신 시 재사용한다.
  - 모델 `AddressBook`(owner 전용, `members` JSON `[{loginid, name}]`, 마이그레이션 `0003`), API `/api/address-books/`(owner 스코프 CRUD).
  - 상신 모달 통보처 블록: **'통보처 불러오기'**(선택 시 현재 통보처를 그 주소록으로 **덮어쓰기**, 기존 목록 있으면 확인 모달) / **'통보처로 저장'**(드롭다운에서 기존 주소록 선택=덮어쓰기 확인, 새 이름=신규 생성).
  - 저장 포맷이 `detail.notifiers`와 동일하므로 **발송 로직 변경 없음** — 불러온 통보처 전원이 그대로 메일 대상이 된다.
  - 별도 관리 화면 `/address-book`("주소록 관리", Navbar 링크): 주소록 생성·이름변경·구성원 추가/삭제·삭제. 본인 것만 조회/수정.

- **주소록 구성원 추가 방식을 loginid 검증 기반으로 전환 (2026-08 추가)**: `/address-book` 화면에서 더 이상 "사이트에 로그인한 적 있는 사용자"만 검색해서 추가할 수 있는 게 아니라, **loginid를 직접 입력해 그 자리에서 서버가 실존 여부를 검증**하고 통과분만 추가하는 방식으로 바뀌었다.
  - **입력**: 구성원 추가 입력창에 loginid를 콤마(`,`)로 구분해 여러 명 입력 후 Enter. 허용 문자는 영문·숫자·`.`·`,`·`@`뿐(그 외 문자는 입력 즉시 필터링됨). `@`가 포함된 조각(이메일 형식 붙여넣기)은 `@` 앞부분만 loginid 후보로 취급한다(도메인 부분 무시). 콤마 없이 여러 이메일을 붙여넣으면 조각이 합쳐져 유실될 수 있음(의도된 제약).
  - **API**: `POST /api/address-books/{id}/add-members/` (`{"loginids": [...]}`). 이미 등록된 loginid는 재검증 없이 건너뛰고, 신규 loginid만 `backend/api/utils.py`의 `resolve_employee_by_loginid(loginid)`로 검증한다. 이 함수는 **현재 항상 `None`(없음)을 반환하는 자리표시자**이며, 사내 인사/사원 디렉토리 조회 로직으로 교체하는 건 별도 작업(함수 docstring에 구현 가이드 주석 있음). 통과분은 `{loginid, name}`으로 append 저장, 응답의 `added`/`not_found`로 프론트가 결과 모달을 띄운다.
  - **로컬 `User` 테이블 대조 제거**: 조회(`AddressBookSerializer._enriched`)·저장(`_normalize_members`, rename/구성원삭제 경로) 모두 더 이상 로컬 `User` 테이블과 대조하지 않는다. 실존 여부 판정은 오직 "추가" 시점의 `resolve_employee_by_loginid` 호출 결과에만 의존하고, 이미 저장된 구성원은 이후 편집(이름변경·다른 구성원 삭제)에서 재검증 없이 그대로 유지된다.
  - **이메일 자동 생성**: 조회 결과의 `mail`은 더 이상 로컬 `User.mail`을 조회하지 않고 `{loginid}@company.com`(`serializers.py`의 `ADDRESS_BOOK_MAIL_DOMAIN` 상수) 규칙으로 생성한다. 그 결과 `has_mail`은 항상 `true`이며, 무이메일 경고 배지(`addressbook.no_mail_badge`)는 사실상 뜨지 않는다. 부서(dept) 컬럼은 제거됨.
  - **발송 로직도 동일 규칙으로 확장 (2026-08)**: 처음엔 화면 표시(`mail`)만 바꾸고 실제 발송(`backend/api/mailer.py`의 `resolve_notifier_recipients`)은 로컬 `User.mail`을 그대로 썼는데, 그 상태로는 로컬 계정이 없는 통보처는 화면엔 등록된 것처럼 보여도 실제로는 메일을 못 받는 문제가 있었다. 그래서 `resolve_notifier_recipients`도 로컬 `User` 테이블 조회를 없애고 `{loginid}@ADDRESS_BOOK_MAIL_DOMAIN` 규칙으로 발송하도록 함께 바꿨다(도메인 상수는 `backend/api/models.py`, 상세는 `docs/MAIL.md` "통보처(Notifier) 알림" 참고). 라인별 메일 수신 설정 필터는 로컬 계정이 있는 사람에게만 여전히 적용된다.

- **통보처에 '나만의 그룹' 일괄 추가 (2026-08 추가)**: 상신 모달 통보처 블록의 `👥 그룹 불러오기`
  로 **내가 속한 그룹**(권한 관리에서 만든 나만의 그룹)을 골라 멤버 전원을 통보처에 넣는다.
  - 주소록('불러오기' = 현재 통보처를 **덮어쓰기**)과 달리 그룹은 **추가(append)** 한다.
    여러 그룹을 겹쳐 담을 수 있어야 하기 때문이며, 이미 담긴 사람과 **본인**은 건너뛴다.
  - 후보 목록은 기존 `/api/user-groups/` 응답을 그대로 쓴다(`members` 에 `loginid`·`name`·`mail` 포함)
    → **백엔드 변경 없음**. 이메일 미등록 멤버는 주소록과 동일한 경고 토스트로 알린다.
  - i18n: `request.notifier_group_btn` / `_search_placeholder` / `_empty_list` / `_loaded` / `_none_added` (ko·en).
  - ⚠️ 통보처 **검색** 후보는 종전대로 PL 로 한정되지만, 그룹 불러오기는 그룹 멤버(역할 무관)를 그대로 넣는다.

- **임시저장 공유 그룹 지정 (2026-08 추가)**: 임시저장 문서를 **내가 속한 그룹 1개**에만 공유한다.
  지정된 그룹 멤버는 그 임시저장을 조회·수정·상신할 수 있고, 지정하지 않으면 작성자 본인과
  MASTER 만 볼 수 있다. 지정 위치는 **결재 현황**(`/approval`)의 임시저장 행이며,
  규칙·API·권한표는 `docs/APPROVAL.md` §9 참조.
  - 그룹원이 이어서 수정·상신해도 **의뢰자는 최초 작성자**로 유지된다(`docs/APPROVAL.md` §9-3).

- **수정·재상신 시 검토자(지정 PL) 프리필 (2026-07)**: 반려 후 수정·재상신 화면 진입 시, 통보처처럼 **이전에 지정했던 검토자(지정 PL)가 상신 모달에 미리 채워진다**(수정 가능). 편집 로드 `useEffect`에서 `doc.approval_steps`의 최신 회차 `agent='PL'` step assignee를 `designees`로 복원한다. 상세는 `docs/APPROVAL.md` Case I 참조.

- **지정 PL·통보자 후보는 문서의 지역(국내/해외)으로 고른다 (2026-09)**: 상신 모달의 검토자(지정 PL)와
  통보처 후보 목록을 `usersAPI.list('PL')` 고정이 아니라 `plRoleFor(...)`(`types/index.ts`)로 고른다 —
  국내 의뢰서는 `PL`, 해외 의뢰서는 `PL_GL`(해외 제품 담당자) 목록을 부른다.
  - 판정 기준은 **로그인한 사람이 아니라 문서**다(`editDocIsOverseasRef` ← `doc.is_overseas`).
    공유 그룹 멤버가 남의 임시저장을 대신 상신할 때 로그인 역할로 판단하면 지역이 어긋나
    서버 검증(`views._resolve_designated_pls`)에서 400 이 난다. 새 의뢰서는 아직 문서가 없으므로
    작성자 역할로 판정한다.
  - state 가 아니라 ref 인 이유: 이 값은 상신 모달을 여는 클릭 핸들러에서만 읽고 화면에 그리지 않는다
    (`originalRequesterRef` 와 같은 성격).
  - 국내/해외 분리 전체 규칙은 `docs/APPROVAL.md` §1.3 참조.

### 추가 변경 이력 (2026-06-25)

- **Step 5(Backbone) 자동채움을 "남은 원본 행" 기준으로 통일 + 덮어쓰기 로직 제거**: 자동채움 대상·범위 UI가 일부는 전체 활성 J-layer 행, 일부는 미매핑 행 기준으로 섞여 있어, 이미 채워진 layer가 다시 채워지며 **다른 BB 제품의 행을 덮어쓰는 버그**가 있었다. 이를 다음과 같이 정리:
  - `buildAutoFillRows`(index.tsx): 대상 행을 `!disabled && !mappedJayerRowIds.has(id)`(원본 목록에 남은 행)로 제한. 이미 매핑된 행은 후보에서 제외되어 재채움이 발생하지 않는다.
  - `handleOpenAutoFillPanel`(index.tsx): 기본 범위 시드 layer도 미매핑 행 기준으로 산출.
  - **덮어쓰기/충돌 처리 제거**: 자동채움이 남은 행만 다루므로 기존 bb 행과 겹칠 수 없다 → `handleApplyAutoFill`은 항상 append. 충돌 판정/상태(`bbConflictState`·`bbPartialAddConfirm`·`bbPartialAddRowsRef`)·확인 모달 2개·`applyBbRowChanges`의 replace/remove 분기를 제거(append 전용으로 단순화). 미사용 i18n 키 `bb_overwrite_confirm_with_layers`·`bb_partial_add_confirm`(ko/en) 삭제.
  - **범위 Layer 입력을 입력+선택(콤보박스)으로**: `Step4.tsx`의 시작/종료 Layer `<select>` → `AutocompleteInput`으로 교체(직접 타이핑 + 남은 layer 후보 필터). 후보(`remainingLayerOptions`)는 미매핑 행 기준. 제품 칸은 `bb_entries`와 정확히 일치해야 매칭되므로 `<select>` 유지.
  - 자동채움 결과 0건 시 안내문구를 "자동채움할 남은 원본 행이 없습니다."(info)로 정리.

- **bb_name(Ref.PART ID)을 `[라인] 제품` 형식으로 + 자동채움 제품 선택을 인덱스 기반으로**: 결과표 `bb_name`이 제품명만 들어가던 것을 `[location] product` 형식(`formatBbName` 헬퍼, 라인 없으면 제품만)으로 채운다. 자동채움·수동매핑 양쪽 적용.
  - `ExternalBbDataItem`에 `location?` 추가, `Step4.tsx` `currentTabData`에 `location` 전달 → 수동매핑(`handleApplyMappings`)이 `formatBbName(ext.location, ext.bb_name)`로 채움. (우측 외부 데이터 패널의 "Ref.PART ID" 표시·검색은 제품명만 그대로 유지)
  - **라인만 다른 동일 제품명 구분 버그 수정**: 자동채움 범위의 제품 `<select>` value가 제품명뿐이라 라인만 다른 동일 제품을 구분하지 못하고 `findIndex(product)`로 항상 첫 항목만 잡던 문제를 인덱스 기반으로 교체. `BbAutoFillRange.productId` → `entryIdx`(항목 인덱스 문자열), `<option value={entryIdx}>`, `buildAutoFillRows`가 `detail.bb_entries[Number(entryIdx)]`를 직접 사용. 시드값(`handleOpenAutoFillPanel`/`handleAddRange`)도 인덱스로 변경. 이로써 `[LineA] BB제품1`·`[LineB] BB제품1`이 외부데이터·라벨 모두 정확히 구분된다.

- **외부 데이터 탭별 색상 → bb 정보 Ref.PART ID에 적용**: 뼈찜 외부 데이터 탭이 **2개 이상일 때만** 탭별 파스텔 색(`utils/bbTabColors.ts` `BB_TAB_COLORS` 8색 순환)을 부여한다.
  - 색칠 대상은 **외부 데이터 탭 버튼** + **결과표/상세보기의 Ref.PART ID 셀 한 칸**뿐(행 전체는 칠하지 않음).
  - 활성 탭은 고유색을 유지한 채 **accent 링(inset 2px)+굵게+살짝 진하게**로 클릭 상태를 명확히 표시(탭 1개일 땐 기존 `bb-tab-active` 동작 유지).
  - 행이 어느 탭에서 왔는지 `BbTableRow.entryIdx`(+`ExternalBbDataItem.entryIdx`)에 기록·저장 → **결재 상세보기·이력조회**(`PagedDetailView`의 `BbTable`, `tabCount` prop)에서도 같은 색을 재현. 자동채움은 `range.entryIdx`, 수동매핑은 `ext.entryIdx` 기준.
  - 기존 저장 문서(`entryIdx` 없음)·수동 `+행 추가` 행은 색 없이 표시(안전).

- **불러온(loaded) 행의 원본 컬럼 읽기전용 잠금**: 자동채움(JOB FILE/OVL)·참조요청서 병합으로 "불러온" J/O 행의 `process_id·sp·sd·layerid·pp`(`LOADED_LOCK_COLS`)를 읽기전용으로 잠가, 다른 값(st 등) 편집·엑셀식 붙여넣기·Delete로 인해 원본 값이 바뀌지 않도록 한다. **수동 `+행 추가` 행은 전 컬럼 편집 허용**하며, 이 행만 `✕` 로 삭제할 수 있다(2026-10-05 §4 '수동 추가 행 삭제').
  > 2026-10-26: `+ 행 추가`·`✕` 는 폐지됐다. 잠금 규칙은 그대로이며, 수동 행은 이제 그 이전에 저장된 문서에만 남아 있다(편집 가능·삭제 불가).
  - 행에 `loaded?: boolean` 추가(`JayerRow`/`OayerRow`). 자동채움·병합 행에 `loaded:true` 저장(영속). 재상신/지정PL 수정 로드 시 신규 작성과 동일하게 잠금 재현.
  - 옛 문서(`loaded` 없음)는 **Update 날짜 유무**로 보정(`loaded = r.loaded ?? !!r.updated`): Update 날짜는 백엔드 자동채움에서만 채워지고 사용자가 못 넣으므로 수동 행을 오인 잠금하지 않는다.
  - `useCellSelection`을 셀 단위 잠금(`isCellLocked(row,col)`)으로 확장 — 붙여넣기/Delete/연동 콜백에서 잠긴 셀만 건너뜀(선택 하이라이트는 허용, 쓰기만 차단). 미전달 시 기존 행 단위(disabled/기등록) 동작.
  - Step2/Step3: 잠금 5개 컬럼 `readOnly`에 `|| row.loaded` 추가(배경 흰색 유지, `disabled` 미부여). Update 컬럼 배경을 회색→흰색·읽기전용. layerid `readOnly`에 `row.disabled`도 포함(기존 비활성 행 Layer 편집 가능 버그 동시 수정).

- **의뢰자(requester) 최초 작성자 고정**: 검토자(지정 PL)가 "수정 후 재상신"하면 의뢰자 표시값이 검토자로 바뀌던 문제 수정.
  - 백엔드: `RequestDocumentSerializer.update`에서 `requester_name/email/department`를 pop해 업데이트 시 변경 차단(생성은 그대로). `requester` FK는 기존에도 `perform_update`가 안 건드려 보존됨.
  - 프론트: 편집/지정PL 로드 시 원본 requester를 `originalRequesterRef`에 보관 → `buildEnrichedForm`이 편집/지정PL 모드에선 원본 requester 사용(신규는 현재 사용자).

- **J-layer 행 변경 시 Backbone 매핑 동기화**: 매핑된 J행을 **수정·붙여넣기·Delete·비활성화**하면 매핑을 해제(`unmapJayerRows`)한다.
  > **(2026-08 변경)** 수정·붙여넣기·Delete 는 **`BB_MIRRORED_COLS`(`process_id`·`sp`·`sd`)가 실제로 바뀔 때만** 해제한다.
  > bb 행이 J-ayer 에서 복사해 가는 값이 이 셋뿐이고 나머지는 외부 데이터에서 오므로, `st`·`new_or_copy` 같은
  > 컬럼 변경까지 해제하면 bb 내용이 그대로인데도 재선택만 강요됐다. 불러온(loaded) 행에서는 이 셋이
  > `LOADED_LOCK_COLS` 로 모두 잠겨 있어 **사실상 해제되지 않고**, 수동 추가 행에서만 해제가 일어나
  > bb 표의 값이 J-ayer 와 어긋나는 것을 막는다. 비활성화(`handleJayerBulkDisable`)는 종전대로 항상 해제한다
  > (비활성 행은 원본 목록에도 안 떠 주인 없는 bb 행이 남기 때문).
  - 비활성화: bb 정보에서 제거(비활성이라 원본목록에도 안 뜸), 복원 시 원본목록 복귀.
  - 수정/붙여넣기/Delete: bb 행 제거 + **원본 데이터 목록에 재노출**(재매핑 가능). 상신 검증으로 재매핑 강제.
  - `useCellSelection`에 `onAfterClear` 콜백 추가(Delete 통지). `handleJayerBulkDisable`·`handleJayerChange`·`handleJayerAfterPaste`·Delete 전 경로 연결.
  - **라인/조합법/조리법(process_id) 변경 시**: J/O가 새 id로 재생성되므로 `bbRows`·`mappedJayerRowIds`·`stagedMappings`·`selectedJayerRowId`를 초기화(고아 bb 방지). 편집/투어 로드는 `isLoadingEditRef` 가드로 보존.

- **J/O 표 셀 드래그 시 글자 텍스트 선택 방지**: 셀을 드래그 선택할 때 브라우저 기본 텍스트 선택(파란 글자 배경)이 함께 생기던 문제 수정. `useCellSelection`에 `isDragging` 상태 추가 — 드래그가 다른 셀로 확장되는 순간(`onCellMouseEnter`) 켜고 `getSelection().removeAllRanges()`로 기존 선택 제거, `mouseup`에 해제. Step2/Step3 표 `userSelect`를 `cellSel.isDragging || (행 드래그) ? 'none'`로. 단일 클릭/더블클릭 편집·input 내 텍스트 선택은 영향 없음(드래그 아닐 때만 평소대로).

- **J↔O 동기화: 비활성·기등록·layer삭제 완전 격리 + 특수값 처리**: 동기화 참여 조건을 **"활성(`!disabled`) && new_or_copy가 기등록/layer삭제 아님"**으로 정의(헬퍼 `isNocSpecial`). 참여행끼리만 `layerid` 기준으로 `st`·`new_or_copy`가 송수신된다.
  - 비활성·기등록·layer삭제 행은 **송신·수신 모두 차단**(셀편집·일괄 전체O/X/신규/차용/초기화·붙여넣기 전부). 비활성 행 값이 일괄로 바뀌던 버그 수정.
  - **특수값 비전파**: new_or_copy를 기등록/layer삭제로 바꿔도 그 값은 다른 행에 전파되지 않는다.
  - **기등록/layer삭제 선택 시 `st` 자동 'X'**: new_or_copy를 기등록/layer삭제로 설정(드롭다운/붙여넣기)하면 그 행의 st를 'X'로 함께 설정(그 행에만, 전파 없음).
  - **bb 원본 데이터 목록·자동채움·검증에서 제외**: 기등록·layer삭제·비활성 행은 Step4 좌측 목록·`remainingLayerOptions`·"N행 조회됨" 카운터·`buildAutoFillRows`·`handleOpenAutoFillPanel`·`validate(5)` 매핑 필수에서 모두 제외.
  - 정상 행끼리의 같은-layer 동기화(같은 표 전파 포함)는 그대로 유지.

### 추가 변경 이력 (2026-06-23)

- **col_st 'O (혼용)' 옵션 제거**: Step3(J-layer)·Step4(O-layer)의 col_st 드롭다운에서 `'O (혼용)'` 선택지를 제거. `Step2.tsx`·`Step3.tsx`의 `ST_OPTIONS` 배열 및 `stCellColor.ts`의 색상 매핑(`'#FFE0EC'`) 삭제. 기존 DB에 저장된 `'O (혼용)'` 값은 보존되며, 상세보기에서 텍스트는 그대로 표시되나 셀 배경색은 적용되지 않는다.

### 추가 변경 이력 (2026-06-16)

- **Only MAP — O-layer partial_shot 검증 우회**: Only MAP 모드(`isOnlyMap`)일 때 Step 4 진행 시 `partial_shot` 필수 입력 검증을 건너뜀(`validate()` 내 `currentStep === 4 && !isOnlyMap` 조건 추가).
- **J↔O col_st·col_new_or_copy 양방향 동기화**: `layerid`(col_layer) 값이 동일한 J-layer 행과 O-layer 행 사이에서 `st`·`new_or_copy` 값을 자동 반영. 개별 셀 편집(`handleJayerChange`/`handleOayerChange`)과 일괄 버튼(`handleJayer/OayerSetAll`·`handleJayer/OayerResetField`) 모두 적용. `new_or_copy === '기등록'` 행은 덮어쓰지 않으며, `layerid`가 빈 행은 동기화 제외. ※ 2026-08-16 변경: `product_name`(col_product_name)도 같은 방식으로 동기화되나, 일괄 버튼 대상은 아니다(§ 2026-08-16 항목 참조).
- **col_st·col_new_or_copy 드롭다운 잘림 방지**: `AutocompleteInput`에서 `dropdownDirection="up"` 시 `createPortal` + `position: fixed`로 렌더해 `.wizard-table-wrapper`의 overflow 클리핑을 우회. 열린 상태에서 scroll 이벤트로 위치를 갱신. `dropdownDirection="down"` 분기(Step1·StepMap 등)는 기존 동작 무변경.

- **Step1 요청 목적 'Only MAP'**: 기존 `'MAP 변경'` 옵션을 `'Only MAP'`로 변경(라벨·DB 저장값 동시 변경 — `OPTION_REQUEST_PURPOSE`). 선택 시 **초기화 확인 모달**(`only_map_confirm_*` i18n) 노출 후 확인하면 *기타 목적·흐름도·특이사항·Backbone(`bb_entries`)·참조 요청서*를 초기화하고 입력을 비활성화한다(Step1 `disableOptional = !canSelectPurpose || isOnlyMap`). ※ 2026-08-11 변경: *특이사항(`change_purpose_note`)* 은 **초기화만 되고 입력은 가능**하다(§4.1 2026-08-11 항목 참조). **유지(편집 가능)**: 라인·조합법·제품 이름·조리법·고객/업체명·요구 사항·실제 생산 진행 날짜. 검증에서는 Only MAP일 때 **Backbone 필수 검증만 우회**한다.
- **StepMap MAP 목적 변경 초기화 범위**: `handleMapTypeChangeConfirm`이 더 이상 `INITIAL_DETAIL` 전체로 초기화하지 않고, **StepMap 필드(원본·C가문·지도편차·예외구역·X표시·Map Option·REV)만** 초기화한다. Step1/3/4/5 데이터(`bb_entries`·`partial_shot`·`tbvtlv_*` 등)는 보존된다.
- **원본 위치/제품 CLONE 전용**: StepMap의 원본 위치/Part ID 블록은 `map_type === 'CLONE'`일 때만 표시된다.
- **Map Option 11번 추가**: `hpkglabelheight`(i18n `map_opt_hpkglabelheight`, ko `11번`/en `11`). `types`·`INITIAL_DETAIL`·`StepMap`·`PagedDetailView`·`handleReset`·MAP 목적 변경 초기화에 반영. `detail`은 `additional_notes`에 JSON 저장되므로 백엔드 마이그레이션 불필요.

### 추가 변경 이력 (2026-06-14)

- **가이드 배지(GuideBadge) 클릭 범위 수정**: 가이드 배지가 `<label className="form-label">` 안에 위치한 경우(요청 목적·기타 목적·흐름도·고객/업체명 등), 배지가 `<button>`이라 label의 "연결된 컨트롤"이 되어 **label(행) 아무 곳이나 클릭해도 슬라이드 가이드가 열리는** 문제가 있었다. `GuideBadge`를 labelable이 아닌 `<span role="button" tabIndex={0}>`(키보드 Enter/Space 지원, `onClick`에 `stopPropagation`)으로 변경하여 **배지를 직접 클릭할 때만** 가이드가 열리도록 수정(`index.tsx`의 `GuideBadge` 정의 1곳 변경으로 모든 Step에 적용).
- **Only MAP 결재 경로 단축(백엔드)**: 요청 목적이 `Only MAP`인 의뢰서는 결재 경로를 **R 단계까지만** 진행한다. R 합의 시 P/O/E 단계를 생성하지 않고 곧바로 `approved`가 된다. 모델에 `RequestDocument.ONLY_MAP_PURPOSE` 상수와 `is_only_map()` 헬퍼를 추가하고, `views.py`의 `approve_step` R 분기에서 분기 처리한다. 상세는 `docs/APPROVAL.md` Case E 참조.
- **요청 목적·기타 목적 옵션 추가**: 요청 목적(`OPTION_REQUEST_PURPOSE`)에 `기타`, 기타 목적(`OPTION_OTHER_PURPOSE`)에 `Short loop`를 추가. 두 옵션 모두 특수 로직(`Only MAP`·`Layer 추가/삭제`) 없이 일반 선택값으로 동작하며, 값 자체가 DB 저장값이다(`constants.ts`).

### 추가 변경 이력 (2026-06-13)

- **초기화 모달은 "기존 선택을 바꿀 때만" 노출**: `handleMapTypeSelect`는 `detail.map_type`이 이미 선택돼 있을 때만(CLONE/EXISTING 전환) 초기화 모달을 띄운다. 첫 선택(map_type이 빈 값)은 초기화할 것이 없으므로 모달 없이 바로 적용. `handleRequestPurposeSelect`도 동일하게, 기존 목적이 있을 때 Only MAP으로 바꾸면 모달, 첫 선택이면 바로 적용. (필드 값 비교는 하지 않고 "선택 여부"만 판단)
- **Only MAP 적용 로직 분리·확장**: 기존 `handleOnlyMapConfirm` 본문을 `applyOnlyMap()` 헬퍼로 분리(모달 확인·첫 선택 양쪽에서 호출). Only MAP은 StepMap 정보까지만 필요하므로, 기존 초기화 항목에 더해 **J-layer/O-layer 표(`jayerRows`/`oayerRows` → 빈 기본 행)·Backbone(`bbRows`)·외부데이터(`bbExternalData`)·매핑 상태(`mappedJayerRowIds`/`stagedMappings`/`selectedJayerRowId`)·체크 상태·O-layer 정보 탭(`partial_shot`/`tbvtlv_thickness`/`tbvtlv_entries`)**을 비운다.
- **매핑 적용 시 col_bb_layer 채움**: `handleApplyMappings`에서 `bb_step`을 빈 값으로 두던 것을 자동 채움(`buildAutoFillRows`)과 동일하게 외부 데이터의 `layerid`(`ext.layerid`)로 채운다.
- **J/O 필터 인라인 수정**: `FilterManageModal`에 `onEdit` prop과 수정 모드(저장된 필터 '수정' 버튼 → 폼에 로드 → '수정 적용'/'수정 취소') 추가. index.tsx의 `onEdit` 콜백은 `filterSets` 갱신·localStorage 저장과 함께, 수정된 필터가 활성 상태면 `calcDisabled`로 행 비활성 상태를 즉시 재계산한다(삭제 핸들러와 동일 패턴).
- **검증 실패 시 첫 오류 필드로 스크롤·강조**: `handleNextStep`/`handleSubmitClick`이 토스트만 띄우고 상단으로 스크롤하던 것을 `scrollToFirstError()`로 교체. DOM의 첫 `.form-error` 필드(`.form-group` 컨테이너)로 `scrollIntoView({block:'center'})` 후 `field-error-flash`(global.css)로 1.5초 강조하고 첫 입력요소에 포커스한다. O-layer(step 4)의 `partial_shot` 오류는 'info' 탭(`setOayerInfoTab('info')`)으로 전환 후 표시한다. Backbone(step 5)의 `jayer_mapping` 오류는 `Step4`에 `errors` prop을 추가해 `.form-error`로 인라인 노출(스크롤 앵커). 검증은 항상 현재 step 기준이라 첫 오류 필드는 현재 화면 안에 있다(탭 전환만 필요).

### 추가 변경 이력 (2026-08-19 — 엠샷 첨부 이미지 크기 확대 + 라이트박스)

- **증상**: 의뢰 상세(`PagedDetailView`)에서 `mshot_image_copy`/`_top`/`_bottom` 첨부 이미지가 300×200px로 작게 표시돼 내용을 알아보기 어려웠다.
- **변경**: 블록 본체 이미지 `imgStyle`을 300×200px → 600×420px로 확대. 이미지 위에 항상 보이는 확대(🔍) 버튼을 추가해 클릭하면 전체 화면 커스텀 라이트박스(`zoomedImage` state)로 원본 크기(최대 `90vw`×`85vh`)를 볼 수 있다. 이미지 자체 클릭도 동일하게 라이트박스를 연다. 배경 클릭 또는 ✕ 버튼으로 닫는다.
  - `PagedDetailView.tsx`가 `RequestPage`(의뢰 상세)·`ApprovalPage`(결재)·`HistoryPage`(이력) 3곳에서 공용으로 쓰이므로 이번 변경은 세 화면 모두에 적용된다.
  - 라이트박스는 `zIndex: 4000`으로 기존 `topLevel` Modal(`zIndex: 3000`)보다 위에 뜬다.
  - 신규 i18n 키 `request.mshot_image_zoom_btn`(확대 버튼 aria-label/title, ko/en 동시 추가). 라이트박스 닫기 버튼은 기존 `common.close` 재사용.
  - **범위 밖(의도적으로 유지)**: 「엠샷 변경 이력」 모달(`FieldGroupHistoryModal`)의 220×150px 썸네일은 이번 변경 대상이 아니다 — 여전히 확대(클릭) 동작 없음.

### 추가 변경 이력 (2026-08-25 — BB 자동채움 하드코딩 i18n화 + SEQ 매칭/후보 선택 모달 + SEQ 불일치 표시)

- **1) 하드코딩 토스트 → i18n**: `applyBbRowChanges`/`handleApplyAutoFill`/`proceedResetBbRows`(`RequestPage/index.tsx`)에서 한글 리터럴로 하드코딩돼 있던 토스트 3건을 `t('request.toast_bb_autofill_apply' | 'toast_bb_autofill_apply_empty' | 'toast_bb_reset')`로 교체(ko/en 동시 추가).
- **2) 자동채움 매칭 기준에 SEQ 추가**: 기존엔 `layerid` 완전 일치 하나만 매칭 기준이었다. 여기에 `jayerRow.sp`(원본 목록 "STEPSEQ" 컬럼) === 외부데이터 `stepseq`(Ref.SEQ 컬럼) 일치도 매칭 후보로 추가(둘 다 값이 있을 때만 비교 — 빈 문자열끼리는 매칭하지 않음).
  - `buildAutoFillRows`를 `buildAutoFillPlan()`으로 재작성 — J-ayer 행별로 layer 일치 ∪ seq 일치 후보를 합쳐(중복 제거) 0개(스킵)/1개(즉시 확정)/2개 이상(확인 필요)으로 분류.
  - 행 생성 로직은 `makeBbRowFromMatch(jayerRow, entry, matchedStep)` 헬퍼로 공통화(자동채움 확정 행·확인모달 선택 결과 양쪽에서 재사용).
- **3) 매칭 후보 2개 이상 → 확인 모달**: 같은 J-ayer 행에 대해 layer 기준과 seq 기준이 서로 다른 외부데이터를 가리키거나, 어느 한 기준으로도 외부데이터가 2건 이상 걸리면 자동 적용하지 않는다. "적용" 클릭 시 애매하지 않은 행은 바로 확정(`bbAutoFillPendingResolved`)하고, 애매한 행은 전부 모아(`bbAutoFillAmbiguous`) 신규 모달 1개에 한 번에 나열한다. 행마다 후보(공법/PART ID/SEQ/설명/Layer) 드롭다운 + "선택 안 함(매핑하지 않음)" 옵션을 제공하며, "선택 적용" 클릭 시 확정 행과 합쳐 한 번에 `applyBbRowChanges`로 반영한다. "취소"는 전체 무산(아무 것도 반영 안 함).
  - 신규 타입 `BbAutoFillAmbiguousRow`(`types/index.ts`), 신규 상태 `bbAutoFillAmbiguous`/`bbAutoFillAmbiguousChoices`/`bbAutoFillPendingResolved`, 신규 핸들러 `handleBbAmbiguousChoice`/`handleResolveBbAmbiguous`/`handleCancelBbAmbiguous`(`RequestPage/index.tsx`).
  - 신규 i18n 키 `bb_ambiguous_modal_title`/`_desc`/`_src_label`/`_skip_option`/`_apply_btn`(ko/en).
  - 가이드 투어(Step5 BB 데모, `makeTourBbExternalData`)는 layer/stepseq가 탭별로 전부 유일해 이 확인 모달 경로를 타지 않는다(회귀 없음, 데모 코드 미변경).
- **4) bb 결과표 SEQ 불일치 색상 표시**: `Step4.tsx` bb 정보 표에서 각 행의 `ss`(원본 SP 사본) 와 `bb_ss`(매칭된 외부데이터 SEQ) 값이 다르면 두 셀에 `.bb-ss-mismatch` 클래스(경고색 배경 + 굵은 글씨, `global.css`)를 적용하고 `title` 툴팁(`bb_ss_mismatch_title`)을 붙인다. 자동채움/수동 매핑(좌우 분할 패널) 출처와 무관하게 화면에 보이는 모든 bb 행에 동일 적용(둘 다 같은 `ss`/`bb_ss` 필드 구조를 쓰므로 렌더링 시점 비교 하나로 커버됨).
- **영향 파일**: `RequestPage/index.tsx`, `RequestPage/components/Step4.tsx`, `RequestPage/constants.ts`(주석 갱신), `styles/global.css`, `locales/ko.json`·`en.json`, `types/index.ts`.
- **검증**: `tsc --noEmit` 신규 에러 0(기존 `target=ES5`+`Set` 스프레드 관련 TS2802 경고는 이번 변경과 무관한 기존 이슈 — §4 참고, 재실측 시 카운트 갱신 필요). `npm test -- --watchAll=false` 9 suites/254 tests 전체 통과(회귀 없음).

### 추가 변경 이력 (2026-08-25 — J/O-layer "비활성화" 기능 제거, st==='X' 기준으로 통합)

- **요청**: Jayer/Oayer 표의 "비활성화" 기능(체크 → "선택 비활성화"/"선택 복원" 버튼, 필터의 활성/비활성
  토글) 자체를 없애고, 그 자리를 이미 있던 `st`('O'/'X') 값으로 대체한다.
- **발견 및 방침 재조정**: `st`는 이미 독립적인 업무값(레이어 존재 유/무, `requiresBbEntries`·Merge
  기능이 `st==='X'`를 "이미 존재/삭제됨"으로 사용)이라, `st==='X'`를 그대로 비활성 판정 기준으로 쓰면
  정상 활성 행이 오판정될 수 있다는 문제를 발견해 사용자에게 보고했다. 논의 끝에 **"비활성화" 개념
  자체를 없애고, st가 X면 검증 제외·매핑 해제 등 부수효과를 그대로 적용**하기로 확정했다(회색 표시·
  표 하단 정렬만 제외). 추가로 **st를 'X'로 바꾸면(수동 편집·필터 적용 공통) `new_or_copy`/
  `product_name`/`step`/`item_id`를 초기화**하는 신규 규칙도 함께 확정했다.
- **프론트 — 필드·타입**: `JayerRow`/`OayerRow`에서 `disabled`/`manuallyDisabled` 필드 제거.
  `constants.ts`에 `isRowInactive(st) = st === ST_X'` 신설 — 이후 모든 "이 행이 비활성인가" 판정은
  이 함수 하나로 통일한다.
- **프론트 — 수동 비활성화 UI 제거**: Step2/Step3의 체크박스 컬럼, "선택 비활성화"/"선택 복원" 버튼,
  드래그 범위 체크(`jayerDragInfo`/`oayerDragInfo`), 회색 표시(`row-disabled`)·표 하단 정렬을 전부
  제거했다. `st`/`new_or_copy` 두 컬럼은 "비활성에서 되돌리는 유일한 수단"이라 행이 비활성이어도 항상
  직접 편집 가능하게 남겨뒀고(`isLayerCellLocked`), 나머지 컬럼은 `st==='X'`면 잠긴다.
- **프론트 — st→X 초기화 규칙**: `handleJayerChange`/`handleOayerChange`에서 `field==='st' && value==='X'`
  전환 시 `new_or_copy`/`product_name`/`step`(J-ayer는 `item_id`도)를 비우고 bb 매핑을 해제한다
  (`unmapIfMapped`). 필터 "적용"(`handleJayerApplyFilter`/`handleOayerApplyFilter`, 신규)도 동일하게
  일괄 적용한다. 붙여넣기(paste)·일괄 설정(SetAll) 경로는 이번 규칙을 적용하지 않는다(범위 밖).
- **프론트 — 필터 동작 변경**: `jayerActiveFilterIds`/`oayerActiveFilterIds`(필터 "활성" 토글 상태,
  문서 저장 payload의 동명 필드 포함)를 완전히 폐지했다. 필터 "적용" 버튼은 이제 **일회성 동작**이다
  — 조건에 맞는(아직 활성인) 행의 `st`를 그 자리에서 `'X'`로 실제로 기록하고, 필터를 다시 눌러도
  되돌리지 않는다. 필터 "정의"(`FilterSet`, `localStorage`)의 삭제·수정은 더 이상 행 상태를 재계산하지
  않는다(이미 `st='X'`로 기록된 행은 그대로 남는다). 문서 편집 로드 시 있던 "필터 정의 + activeIds로
  disabled 재계산" 로직도 제거 — 이제 `st` 저장값 자체가 곧 상태라 재계산할 것이 없다(구버전 문서의
  `disabled`/`manuallyDisabled` 값은 로드 시 `st`가 비어있으면 `st='X'`로 1회 백필한다).
  - **주의**: `add_filter` 안내 문구(신규 i18n `request.filter_apply_hint`)로 "되돌릴 수 없다"는
    점을 강조했지만, UI 자체에 확인 모달은 없다 — 사용자가 다른 필터를 누르면 즉시 반영된다.
- **프론트 — 판정 기준 st 통일**: `handleJayerSetAll`/`ResetField`, J↔O 동기화 참여 조건, bb 매핑
  후보/필수 검증(`_validate_bb_mapping` 프론트 대응), `findEmptyStNocViolations` 등 J/O-layer 표
  전반의 `!row.disabled` 조건을 전부 `!isRowInactive(row.st)`로 치환했다. `BeforeAfterPanel`의
  "비활성화" 배지(`isPairAfterInactive`)도 동일 기준으로 바뀐다(효과는 이전과 동일하게 유지).
  `computeExpectedRequestPurpose`/Merge 계열(`computeLayerMerge`/`computeBeforeAfter`)처럼 disabled가
  "그 순간의 화면 숨김"이 아니라 별도 의미로 쓰이던 곳은 필터링 자체를 없앴다(모든 행이 그대로
  참여) — 예: `computeExpectedRequestPurpose`는 이제 기등록/layer삭제 행도 항상 "기타" 판정에 반영된다.
- **프론트 — 상세보기/이력/엑셀 내보내기**: `PagedDetailView.tsx`(결재 상세보기·이력)와
  `utils/detailExport.ts`(엑셀)는 기존과 동일하게 비활성 행을 화면·파일에서 제외한다 — 판정 기준만
  `!r.disabled` → `!isRowInactive(r.st)`로 바꿨다(동작 변화 없음).
- **백엔드**: `models.py` `has_ppid_plel()`, `views.py` `_validate_bb_mapping()`의
  `row.get('disabled')` 조건을 `row.get('st') == 'X'`로 교체.
- **가이드 투어**: `useStepGuideTour.ts`의 Step3/Step4 "체크→비활성화·복원" 그룹(`s3g2`/`s4g2`,
  `jayer-bulk-actions`/`oayer-bulk-actions` 대상)과 관련 스냅샷 상태(`jayerChecked`/`oayerChecked`)를
  제거했다. `guideDemos/Step3JayerTableDemo.tsx`의 체크·비활성화·복원 애니메이션(⑥⑦ 단계)도 제거하고,
  `guideDemos/Step3JayerFilterDemo.tsx`의 "적용" 애니메이션을 토글이 아닌 일회성 마킹으로 재구성했다.
- **i18n**: `request.btn_disable_selected`/`btn_restore_count`, `guide.demo.common.disable`/`restore`,
  `guide.tour.step.groups.s3g2`/`s4g2` 키 제거. `request.filter_apply_hint`/`toast_filter_applied`
  신설. 관련 `lead`/`callout`/`phase_*` 문구 갱신(ko/en 동시).
- **영향 파일**: `types/index.ts`, `RequestPage/{index.tsx, helpers.ts, constants.ts,
  useStepGuideTour.ts}`, `RequestPage/components/{Step2, Step3, Step4}.tsx`,
  `components/PagedDetailView.tsx`, `utils/detailExport.ts`,
  `components/guideDemos/{Step3JayerTableDemo, Step3JayerFilterDemo}.tsx`, `styles/global.css`
  (`row-disabled`/`row-divider` 규칙 삭제), `locales/{ko,en}.json`, `backend/api/{models.py,views.py}`,
  `backend/api/tests.py`, `RequestPage/{helpers.test.ts, pauseResumeDisabledRows.test.tsx,
  draftRoundTrip.test.tsx, adiCdUnregisteredAndVs.test.tsx}`, `scripts/approval_cases/payload.py`.
- **검증**: `npx tsc --noEmit` 신규 에러 0(기존 `Set` 스프레드/i18n 타입 관련 4건은 이번 변경과 무관한
  pre-existing 이슈). `CI=true npx react-scripts test --watchAll=false` — **9 suites / 253건 전부
  통과**(직전 254건 대비 -1: 더 이상 성립하지 않는 시나리오 2건 제거 + disabled 폐지를 확인하는 신규
  1건 추가). 백엔드 `python manage.py test api` — **333건 전부 통과**(§1.4.1 절차).
  `scripts/approval_cases` 러너는 실행하지 않았다 — 결재 경로 판정 로직(`has_ppid_plel`/
  `_validate_bb_mapping`) 자체가 아니라 그 안의 `disabled`→`st` 판정 기준만 바꿨고, 위 백엔드
  단위테스트(`HasPpidPlelTest`/`ValidateBbMappingTest` 등)로 이미 커버된다.
- **수동 검증 시나리오**:
  1. [`/request` 신규 작성 → STEP3(J-layer)에서 아무 행의 `st` 드롭다운을 'X'로 선택] →
     [기대 결과: `new_or_copy`/제품 이름/STEP/ID 셀이 즉시 비워지고 잠기며(회색 배경 없음, 행 위치도
     그대로), `st`/`new_or_copy` 셀만 계속 편집 가능하다.]
  2. [같은 행의 `st`를 다시 'O'로 바꿈] → [기대 결과: 잠금만 풀리고, 비워졌던 값은 복원되지
     않는다(직접 재입력해야 함) — "선택 복원" 버튼은 화면에 없다.]
  3. [STEP3 툴바에서 "+필터"로 SP/SD/PP 키워드 필터를 만들고 저장 → 툴바의 필터 칩 클릭] →
     [기대 결과: 조건에 맞는 행들의 `st`가 즉시 'X'로 바뀌고(값도 함께 초기화), 다시 필터 칩을
     눌러도 되돌아가지 않는다.]
  4. [3번 상태에서 필터 관리 모달을 열어 그 필터를 삭제] → [기대 결과: 필터 목록에서만 사라지고,
     이미 `st='X'`로 바뀐 행은 그대로 남는다.]
  5. ~~[STEP3/4에서 행 하나의 `st`를 'X'로 만든 뒤 상신까지 완료 → 결재자 계정으로 로그인 →
     결재현황에서 해당 의뢰서 상세보기 → 'J-layer 정보'/'O-layer 정보' 탭] → [기대 결과: 그 행은
     여전히 보이지 않는다(승인자 화면은 활성 행만 표시 — 이번 변경으로도 유지).]~~
     **(2026-08-25 후속 변경으로 뒤집힘 — 아래 "PagedDetailView·엑셀도 st='X' 행을 계속 보여준다"
     항목 참조. 이제 그 행도 보인다.)**
  6. [작성 중인 문서에서 홈 화면 "전체 가이드" 투어를 STEP3/STEP4까지 열어봄] → [기대 결과: "체크→
     비활성화·복원" 관련 투어 그룹이 더 이상 나오지 않는다.]

### 추가 변경 이력 (2026-08-25 — 비활성(st==='X') 행 표시·잠금 후속 보정)

바로 위 "J/O-layer '비활성화' 기능 제거" 작업 직후, 실사용 확인 중 발견된 두 가지를 마저 고쳤다.

- **1) PagedDetailView·엑셀도 st='X' 행을 계속 보여준다**: 위 작업에서 "기존 승인자 화면 동작은
  바꾸지 않는다"는 전제로 `PagedDetailView.tsx`(결재 상세보기·이력 — `RequestPage`/`ApprovalPage`/
  `HistoryPage` 공용)와 `utils/detailExport.ts`(엑셀 내보내기)에 `!isRowInactive(r.st)` 필터를
  그대로 남겨뒀었다. 이는 "비활성 행은 숨긴다"는 구 기능의 효과를 그대로 이어받은 것인데, 이번에
  **그 전제 자체를 뒤집었다** — st='X' 여도 의뢰서를 나중에 볼 때(작성 화면·상세보기·결재·이력·엑셀)
  항상 보여야 하며, "삭제된 것처럼 안 보이는" 경우가 없어야 한다. `JayerTable`/`OayerTable` 렌더 직전의
  필터를 제거해 `jayer`/`oayer` 배열을 그대로 넘기고, 엑셀 시트 생성 루프의 동일 필터도 제거했다.
  - **예외**: Step4(뼈찜)의 "원본 데이터 목록"(bb 매핑 후보) 등 bb 관련 목록은 이 변경 대상이
    아니다 — st='X' 행은 계속 그 목록에 뜨지 않는다(기존 `!isRowInactive(r.st)` 필터 그대로 유지,
    bb 매핑이 필요 없는 행이므로).
- **2) col_new_or_copy 도 st='X' 면 잠근다(기등록/layer삭제 제외)**: `isLayerCellLocked`가
  `new_or_copy` 컬럼만 예외적으로 항상 열어뒀던 것을 좁혔다. **사용자가 st를 직접 X로 바꾼 행**은
  이제 `new_or_copy`도 다른 컬럼과 동일하게 잠긴다. 단, **기등록/layer삭제 때문에 st가 X가 된 행**은
  여전히 `new_or_copy`를 열어둔다 — 그 값을 고르고 되돌리는 유일한 통로이기 때문이다(이 두 값은
  st 컬럼 자체가 이미 잠겨 있어 `new_or_copy`마저 잠그면 영구히 되돌릴 수 없게 된다는 점을 발견해
  사용자에게 보고하고, "기등록/layer삭제는 예외로 계속 열어둔다"로 확정했다). 판정식:
  `isRowInactive(row.st) && !isNocSpecial(row.new_or_copy)`.
- **영향 파일**: `components/PagedDetailView.tsx`, `utils/detailExport.ts`,
  `RequestPage/index.tsx`(`isLayerCellLocked`), `RequestPage/components/{Step2,Step3}.tsx`
  (`new_or_copy` `AutocompleteInput`에 `disabled` prop 추가).
- **검증**: `npx tsc --noEmit` 신규 에러 0(기존 4건과 동일, 무관함 확인). `react-scripts test
  --watchAll=false` — 9 suites / 253건 전부 통과(회귀 없음, 이 변경으로 새로 추가/수정한 테스트는
  없음 — 기존 스위트가 이 경로를 직접 검증하지 않음, 아래 수동 시나리오가 검증의 핵심).
- **수동 검증 시나리오**:
  1. [`/request`에서 STEP3(J-layer)의 한 행을 `st='X'`로 직접 바꿈] → [기대 결과: `new_or_copy`
     셀도 다른 컬럼처럼(회색·클릭 불가) 잠긴다.]
  2. [1번 행에서 `new_or_copy` 드롭다운을 '기등록'으로 바꿈(잠기지 않은 다른 행에서 시작)] →
     [기대 결과: `st`가 자동으로 X가 되고, 이때는 `new_or_copy` 셀이 계속 열려 있어 다시 다른
     값으로 바꿀 수 있다 — `st` 셀만 잠긴다.]
  3. [1번처럼 `st='X'`로 만든 행이 있는 문서를 상신까지 완료 → 결재자 계정으로 로그인 → 결재현황에서
     해당 의뢰서 상세보기 → 'J-layer 정보'/'O-layer 정보' 탭] → [기대 결과: 그 행이 **이제는 보인다**
     (`st` 컬럼에 X로 표시됨). 엑셀 내보내기(📊 export)에도 포함된다.]
  4. [STEP5(뼈찜)에서 "원본 데이터 목록"(좌측 패널) 확인] → [기대 결과: `st='X'`인 행은 여전히
     이 목록에 뜨지 않는다 — bb 매핑 후보에서는 계속 제외.]

### 추가 변경 이력 (2026-08-25 — J/O-layer 내부(J→J·O→O) 동기화 삭제 + J↔O 교차 동기화를 "합의(consensus) + 단일 대상"으로 축소)

같은 layerid를 가진 행이 여러 개 있을 때, 그 행들이 서로 다른 값을 가질 수 있다는 것을 전제하지 않고
"같은 layerid면 무조건 같은 값"으로 강제 동기화하던 것을 바로잡았다.

- **배경**: 기존 동기화 규칙(2026-06-16 도입, 2026-08-16 product_name 확장)은 "같은 layerid를 가진
  참여행 전부"에 값을 무조건 반영했다. 그런데 실제로는 J-layer 안에 같은 layerid를 가진 행이 2개
  이상 있을 수 있고, 그 행들이 서로 다른 st/new_or_copy 값을 가지는 것이 정상적인 경우가 있다 —
  이런 상황에서 한 행만 바꿔도 나머지가 강제로 같은 값이 되거나(J→J/O→O), 반대쪽 테이블로 그 값이
  퍼져나가는(J↔O) 것은 데이터를 왜곡시킨다.
- **1) 같은 테이블 내부 전파(J→J, O→O) 완전 삭제**: `st`/`new_or_copy`/`product_name` 세 필드
  모두, 같은 layerid를 가진 다른 J(또는 O) 행으로의 전파를 없앴다. 한 행을 편집·붙여넣기해도
  같은 테이블의 다른 행은 더 이상 영향받지 않는다 — 일괄 적용(전체 O/전체 X/전체 신규/전체 차용/초기화)
  버튼은 "참여행 전체에 같은 값을 적용"하는 원래 목적 그대로 유지된다(이건 애초에 사용자가 명시적으로
  전체 적용을 요청한 동작이라 "전파"가 아니다).
- **2) J↔O 교차 동기화(`st`/`new_or_copy`)를 "합의 + 단일 대상"으로 축소**: 소스 테이블에서 같은
  layerid를 가진 참여행 **전원이 이번 조작 후 같은 값**을 가질 때만("합의"), 그리고 대상 테이블에
  그 layerid를 가진 참여행이 **정확히 1개**일 때만 그 값을 전파한다. 소스 쪽 값이 서로 다르거나
  대상이 0개/2개 이상이면 조용히 전파하지 않는다(에러 아님). 예:
  - J에 layerid=100 인 행이 2개 있고 둘 다 st='O'→'X'로 똑같이 바뀌면(합의) → O에 layerid=100
    참여행이 정확히 1개일 때만 그 행도 st='X'가 된다.
  - J의 두 행이 서로 다른 값을 갖게 되면(불일치) → O로 전파하지 않는다.
  - O에 layerid=100 인 참여행이 2개 이상이면(대상 모호) → J 쪽에서 아무리 값이 같아도 O로
    전파하지 않는다. 방향은 대칭이다(O→J도 동일 규칙).
  - 새 순수 함수 `layeridFieldConsensus(preOpRows, postOpRows, layerid, field)` /
    `soleParticipantByLayerid(rows, layerid)` (`helpers.ts`)로 판정한다.
- **3) `product_name`의 J↔O 교차 동기화는 기존 방식(무조건 전파) 그대로 유지**: 사용자 확정에 따라
  product_name은 합의/단일 대상 규칙을 적용하지 않는다 — 소스 행이 참여행이면 대상 테이블의 같은
  layerid 참여행 **전체**(0개~여러 개)에 지금처럼 전파하고, `step` 자동채움·`item_id` 리셋·바코드
  재조회 부수효과도 그대로다. 다만 이 필드도 **같은 테이블 내부(J→J/O→O) 전파는 1번 규칙에 따라
  삭제**했다.
- **적용 범위**: 셀 직접 편집(`handleJayerChange`/`handleOayerChange`), 붙여넣기
  (`handleJayerAfterPaste`/`handleOayerAfterPaste`), 일괄 적용
  (`handleJayerSetAll`/`ResetField`, `handleOayerSetAll`/`ResetField`) 4가지 경로 전부에 동일 규칙을
  적용했다. 필터 일괄 적용(`handleJayerApplyFilter`/`handleOayerApplyFilter`)과 참조 요청서
  Merge(`handleMergeConfirm`)는 원래부터 전파를 하지 않았고 이번에도 손대지 않았다(요청 범위 밖).
- **영향 파일**: `RequestPage/helpers.ts`(`layeridFieldConsensus`, `soleParticipantByLayerid` 추가),
  `RequestPage/index.tsx`(8개 핸들러 재작성), `RequestPage/helpers.test.ts`(신규 함수 단위테스트
  9건 추가).
- **검증**: `npx tsc --noEmit` 신규 에러 0(기존 4건과 동일, 무관함 확인). `react-scripts test
  --watchAll=false` — 9 suites / 262건 전부 통과(신규 9건 포함, 회귀 없음). 백엔드
  `manage.py test api` — 333건 전부 통과(이번 변경은 프론트엔드 전용이라 무영향 확인 목적).
  기존 sync 관련 테스트 4개 파일(`pauseResumeDisabledRows`, `adiCdUnregisteredAndVs`,
  `draftRoundTrip`, `jayerOayerDefault`)을 확인한 결과 모두 layerid가 행마다 유일한 픽스처만 써서
  이번 변경으로 갈리는 지점(같은 layerid 2행 이상)을 직접 검증하지 않는다 — 이 지점은 신규 단위
  테스트와 아래 수동 시나리오가 검증의 핵심이다.
- **수동 검증 시나리오**:
  1. [`/request`에서 STEP3(J-layer)에 같은 layerid를 가진 행 2개를 만듦(예: 붙여넣기로 layerid만
     동일하게 복제) → 한 행만 `st`를 'X'로 바꿈] → [기대 결과: 같은 layerid의 다른 J행은 값이
     바뀌지 않는다(더 이상 전파 안 됨). O-layer에도 아무 변화가 없다(J쪽 합의가 깨졌으므로).]
  2. [1번 상태에서 나머지 J행도 같은 값('X')으로 맞춤(합의 성립) → O-layer에 같은 layerid를 가진
     참여행이 정확히 1개인 상태] → [기대 결과: 그 O행의 `st`가 자동으로 'X'로 바뀐다.]
  3. [2번과 같은 J 합의 상태에서, O-layer에 같은 layerid를 가진 참여행을 2개로 만들어 둠] → [기대
     결과: J 쪽이 합의돼 있어도 O로는 전파되지 않는다(대상 모호).]
  4. [J-layer STEP3 상단의 "전체 O"/"전체 X"/"전체 신규"/"전체 차용"/"초기화" 버튼을 클릭] → [기대
     결과: J 참여행 전체가 같은 값이 되고, O-layer에서 그 layerid의 참여행이 정확히 1개인 경우에만
     그 O행에도 반영된다(참여행이 2개 이상인 layerid는 반영 안 됨).]
  5. [J-layer 한 행의 `product_name`을 바꿈(같은 layerid의 O행이 여러 개인 상태여도)] → [기대 결과:
     product_name은 여전히 무조건 전파된다 — O-layer의 같은 layerid를 가진 참여행 전부의
     product_name이 바뀐다(1번~3번의 합의/단일 대상 규칙과 무관).]

### 추가 변경 이력 (2026-08-25 — J/O-layer col_st 라벨 분리: `col_st` → `col_st_j`/`col_st_o`)

J-layer(STEP3)와 O-layer(STEP4) 표의 `st` 컬럼이 지금까지 `request.col_st`("ST") 하나를
공유해 표시했다. 사용자 요청에 따라 두 표가 서로 다른 라벨을 쓰도록 분리했다 — J는
"ST_J", O는 "ST_O". 데이터 필드명(`JayerRow.st`/`OayerRow.st`)과 저장값(`'O'`/`'O (D)'`/`'X'`)은
그대로다 — **표시 라벨만** 바뀌었다(백엔드·DB 무영향).

- **i18n**: `ko.json`/`en.json`의 `col_st` 키를 삭제하고 `col_st_j`("ST_J")/`col_st_o`("ST_O")를
  동시에 추가했다.
- **호출부 10곳**을 문맥에 맞게 교체:
  - J(`col_st_j`): `components/Step2.tsx`(툴바 라벨·표 헤더), `utils/detailExport.ts`의
    `addJobSheet`(엑셀 JOB 시트), `components/PagedDetailView.tsx`의 `JAYER_DIFF_FIELDS`(이력
    비교 라벨)·`JayerTable`(상세보기 표 헤더).
  - O(`col_st_o`): `components/Step3.tsx`(툴바 라벨·표 헤더), `utils/detailExport.ts`의
    `addOvlSheet`(엑셀 OVL 시트), `components/PagedDetailView.tsx`의 `OAYER_DIFF_FIELDS`·
    `OayerTable`.
- **가이드 투어 문구**(`ko.json`/`en.json`의 `s3g1`/`s3g1b` — J 관련, `s4g1` — O 관련) 본문 중
  이 컬럼을 가리키는 "ST"를 각각 "ST_J"/"ST_O"로 함께 바꿨다(라벨 자체가 바뀌었으므로).
- `constants.ts:151`의 주석("col_new_or_copy · col_st 저장값...")은 표시 라벨이 아니라 DB
  저장값에 대한 설명이라 그대로 뒀다.
- **영향 파일**: `frontend/src/locales/{ko,en}.json`, `RequestPage/components/{Step2,Step3}.tsx`,
  `frontend/src/utils/detailExport.ts`, `frontend/src/components/PagedDetailView.tsx`.
- **검증**: `npx tsc --noEmit` 신규 에러 0(기존 4건과 동일). `react-scripts test --watchAll=false`
  — 9 suites / 262건 전부 통과(회귀 없음 — `col_st`/"ST" 문자열을 직접 검사하는 테스트가
  기존에 없었음을 확인했고, 라벨 텍스트 자체에 대한 신규 테스트는 추가하지 않았다).
- **알려진 잔여 사항(이번 작업 범위 밖, 기록만)**: `s3g1`/`s3g1b`/`s4g1` 가이드 문구는 2026-08-25
  "J/O-layer 내부(J→J·O→O) 동기화 삭제 + 교차 동기화를 합의+단일대상 기준으로 축소" 변경 이후에도
  여전히 "같은 Layer면 무조건 반영됩니다"라는 옛 규칙을 서술한다 — 이번 작업에서는 "ST" 단어만
  "ST_J"/"ST_O"로 바꿨을 뿐, 동기화 규칙 서술 자체는 고치지 않았다(사용자가 별도 작업으로
  미룸).
- **수동 검증 시나리오**:
  1. [`/request`에서 STEP3(J-layer)로 이동] → [기대 결과: 표 헤더와 상단 툴바("...:" 앞) 라벨이
     모두 "ST_J"로 보인다.]
  2. [STEP4(O-layer)로 이동] → [기대 결과: 표 헤더와 상단 툴바 라벨이 모두 "ST_O"로 보인다.]
  3. [의뢰서 작성 완료 후 상세보기(결재 현황 → 해당 의뢰서 → 'J-layer 정보'/'O-layer 정보' 탭)] →
     [기대 결과: J 표는 "ST_J", O 표는 "ST_O" 헤더로 보인다. 변경 이력(있는 경우) 비교 모달에도
     동일하게 적용된다.]
  4. [상세보기 화면에서 엑셀 내보내기(📊 export) 클릭] → [기대 결과: 다운로드된 엑셀의 JOB 시트
     헤더는 "ST_J", OVL 시트 헤더는 "ST_O"로 보인다.]
  5. [STEP3 가이드 배지(❓) 확인] → [기대 결과: "표 자동 채움"/"ST_J · 신규/차용 · 제품 이름..." 등
     문구에 "ST_J"로 표시된다. STEP4 가이드 배지는 "ST_O"로 표시된다.]

### 추가 변경 이력 (2026-08-25 — 전파로 st가 'X'가 될 때도 관련 필드 초기화)

같은 layerid의 J↔O 교차 동기화(합의+단일대상)나 일괄 적용(SetAll)으로 대상 행의 `st`가 `'X'`가
될 때, 지금까지는 그 대상 행의 `new_or_copy`/`product_name`/`step`(J측이면 `item_id`)이 초기화되지
않고 예전 값 그대로 남아 있었다 — 직접 편집으로 자기 행의 st를 X로 바꿀 때만 이 초기화가 적용되고
있었다. 두 경우가 다르게 동작하는 게 사용자가 원한 그림과 달라, 전파로 인한 전환도 동일하게
초기화하도록 맞췄다.

- 새 순수 함수 `stClearExtra(field, value, hasItemId)`(`helpers.ts`) — `field==='st' && value===ST_X`
  일 때만 `{new_or_copy:'', product_name:'', step:'' (, item_id:'')}`를 반환하고, 그 외에는 빈 객체.
- `index.tsx`의 전파 대상 행 6곳에 적용: `handleJayerChange`(J→O 단일 편집),
  `handleJayerAfterPaste`(J→O 붙여넣기), `handleJayerSetAll`(J→O 일괄 적용),
  `handleOayerChange`(O→J 단일 편집), `handleOayerAfterPaste`(O→J 붙여넣기),
  `handleOayerSetAll`(O→J 일괄 적용). `ResetField`류는 값이 항상 `''`라 이 전환 자체가
  일어나지 않아 손대지 않았다(대상에 해당 안 됨을 확인).
- 이미 정상 동작하던 4곳(직접 편집한 자기 행, 필터 일괄 적용 2곳)은 그대로 뒀다.
- **영향 파일**: `RequestPage/helpers.ts`, `RequestPage/index.tsx`, `RequestPage/helpers.test.ts`.
- **검증**: `npx tsc --noEmit` 신규 에러 0(기존 4건과 동일). `react-scripts test --watchAll=false`
  — 9 suites / 266건 전부 통과(신규 4건 포함).
- **수동 검증 시나리오**:
  1. [`/request`에서 J-layer 행 A, O-layer에 같은 layerid를 가진 참여행이 정확히 1개(B)인 상태를
     만듦 → A의 `new_or_copy`를 '차용'으로, `product_name`을 채워둠 → A의 `st`를 'X'로 바꿈] →
     [기대 결과: A는 물론 B의 `new_or_copy`/`product_name`/`step`도 함께 빈 값이 된다(예전에는 B의
     값이 남아 있었음).]
  2. [반대로 O-layer 행에서 시작해 J-layer 참여행이 1개일 때 st를 X로 바꿈] → [기대 결과: 대상
     J행의 `new_or_copy`/`product_name`/`step`/`item_id`가 모두 초기화된다.]
  3. [STEP3 상단 "전체 X" 버튼 클릭(같은 layerid의 O 참여행이 1개인 경우 포함)] → [기대 결과: O측
     대상 행도 st=X와 함께 나머지 필드가 초기화된다.]

### 추가 변경 이력 (2026-08-25 — st==='X' 행을 기등록과 동일하게 회색 처리)

작성 화면(`Step2.tsx`/`Step3.tsx`)·엑셀 내보내기(`detailExport.ts`)·상세보기(`PagedDetailView.tsx`)
전부에서 `기등록`(new_or_copy==='기등록') 행만 회색(`#e5e7eb`)으로 표시하던 것을, `st==='X'`인 행도
동일하게 회색 처리하도록 확장했다.

- `Step2.tsx`/`Step3.tsx`: 행 렌더 시 `const greyBg = isRegistered || rowInactive;`를 추가하고,
  색상 판정에 쓰던 `isRegistered ? regBg : ...` 20+곳을 전부 `greyBg ? regBg : ...`로 바꿨다.
  **`disabled`/`readOnly` 등 편집 가능 여부 로직은 전혀 건드리지 않았다** — st 셀이 항상 되돌릴 수
  있어야 한다는 기존 규칙, new_or_copy가 기등록/layer삭제일 때만 열리는 규칙 등은 색상과 별개로
  그대로 유지된다.
- `detailExport.ts`: `addJobSheet`/`addOvlSheet`의 `const reg = r.new_or_copy === '기등록'`을
  `|| isRowInactive(r.st)`로 확장(`isRowInactive`를 `constants.ts`에서 새로 import).
- `PagedDetailView.tsx`: `JayerTable`/`OayerTable`의 동일한 `const reg = ...` 두 곳을 같은 방식으로
  확장. 이전에 "비활성 행 숨김" 필터를 없애면서 제거했던 `isRowInactive` import를 다시 추가했다.
- **영향 파일**: `RequestPage/components/{Step2,Step3}.tsx`, `utils/detailExport.ts`,
  `components/PagedDetailView.tsx`.
- **검증**: `npx tsc --noEmit` 신규 에러 0(기존 4건과 동일). `react-scripts test --watchAll=false`
  — 9 suites / 266건 전부 통과(회귀 없음 — 회색 배경 자체를 스냅샷/텍스트로 검사하는 기존 테스트가
  없어 신규 테스트는 추가하지 않았다. 아래 수동 시나리오가 검증의 핵심).
- **수동 검증 시나리오**:
  1. [`/request`에서 J-layer 한 행의 `st`를 'X'로 바꿈] → [기대 결과: 그 행 전체가 기등록 행과
     동일한 회색으로 표시된다. `st`/`new_or_copy` 셀은 여전히 클릭 가능해야 한다(색상만 바뀜,
     잠금 여부 불변).]
  2. [O-layer도 동일하게 확인]
  3. [해당 문서를 상신 후 결재현황 상세보기(J-layer/O-layer 정보 탭)] → [기대 결과: st='X' 행이
     기등록 행과 같은 회색으로 보인다.]
  4. [엑셀 내보내기(📊 export)] → [기대 결과: JOB/OVL 시트에서 st='X' 행 전체가 회색 채움으로
     보인다.]

### 추가 변경 이력 (2026-08-25 — 결재 상세페이지 J/O-layer 공유 필터 + FilterManageModal 재사용)

의뢰서 작성 화면의 필터(개인별, localStorage)와 별개로 **결재 상세페이지 전용 팀 공유 필터**를
추가했다. 상세 사양·인가·API·화면은 **`docs/APPROVAL.md` §12** 참조(그 문서가 원본이다) — 여기서는
`RequestPage` 쪽 코드에 미친 영향만 기록한다.

- **`FilterManageModal.tsx` 리팩터**: "새 필터 추가"가 컴포넌트 내부에서 `localStorage.setItem`을
  직접 호출하던 것을 `onAdd(label, words)` 콜백으로 외부화했다(이미 외부화돼 있던 `onEdit`과
  동일한 패턴). `storageKey`/`setFilterSets` prop은 더 이상 필요 없어 제거했다. 기존
  `RequestPage/index.tsx`의 두 호출부(J/O 필터 관리 모달)는 `onAdd`에 기존 localStorage 로직을
  그대로 옮겨 **동작 불변** — `ApprovalPage.tsx`가 이 컴포넌트를 재사용해 서버 API(`layerFilterSetsAPI`)로
  저장하도록 만든 것이 이번 변경의 목적이다.
- **`types/index.ts`**: `LayerFilterSet` 타입 추가(`id, table, label, words, created_at, updated_at`) —
  기존 `FilterSet`(개인별, `id: string`)과 별개.
- **`api/client.ts`**: `layerFilterSetsAPI`(list/create/update/delete) + `documentsAPI.applyLayerFilter`
  추가.
- **영향 파일**: `RequestPage/components/FilterManageModal.tsx`, `RequestPage/index.tsx`(호출부 2곳만),
  `types/index.ts`, `api/client.ts`. `RequestPage`의 다른 동작(작성 화면 필터 자체)은 변경 없음.
- **검증**: `npx tsc --noEmit` 신규 에러 0(기존 4건과 동일). `react-scripts test --watchAll=false`
  — 9 suites / 266건 전부 통과(회귀 없음 — 기존 필터 관리 테스트가 있다면 그대로 통과함을 확인).
  백엔드 `manage.py test api` — 349건 전부 통과(신규 `LayerFilterSetTest` 16건 포함).

### 기능 추가 (2026-09-07 — 흐름도 표시 표: 컬럼 자동 너비 + 조합 강조 색상, 제거 가능 기능)

**요청**: 결재 현황 상세보기의 흐름도 표(`FlowChartTable`)가 행이 많아지면 읽기 어렵다는
피드백에서, (1) 열 너비를 내용 최대 길이에 맞춰 좁히고 (2) 각 행의 위치·제품 이름·조리법이
이 문서 자체의 라인/제품 이름/조리법(`detail.line`/`partid_selection`/`process_id`)과 같으면
굵은 검정, 다르면 조합별로 구분되는 보조색으로 표시해 달라는 요청. 사용자가 "이 기능은
언제든 삭제할 수 있게 기록해두자"고 명시해, 구현을 한 곳에 모으고 되돌리는 방법을 아래에
그대로 적어둔다.

- **`components/PagedDetailView.tsx`**: `FlowChartTable` 바로 위에 `FLOW_COMBO_PALETTE`(채도
  낮춘 6색 상수), `flowComboKey`, `buildFlowComboColors` — 흐름도 행들을 훑어 REF(현재 문서의
  line/partid_selection/process_id)와 다른 조합마다 등장 순서대로 팔레트 색을 하나씩 배정한다
  (같은 조합은 항상 같은 색, 팔레트 6개를 넘는 서로 다른 조합이 있으면 색이 재사용된다).
  `FlowChartTable`은 `currentLine`/`currentPartidSelection`/`currentProcessId` props를 새로
  받아 `useMemo`로 조합→색 매핑을 계산하고, 각 `<tr>`에 `fc-match`(일치)/`fc-diff`(불일치,
  `--fcc` 인라인 변수로 색 전달) 클래스와 `table table-auto` 클래스를 붙인다. 호출부(1곳,
  "상세 정보" 카드 아래)에서 `detail.line ?? ''` 등 3개 prop을 새로 전달한다
  (`detail: Partial<DetailFormState>`라 `undefined`일 수 있어 빈 문자열로 기본값 처리).
- **`styles/global.css`**: 기존 `.table-compact`(밀도) 바로 아래에 `.table-auto`(자동 너비:
  `width:auto; table-layout:auto`)와 `.table tr.fc-match td`/`.table tr.fc-diff td` 규칙을
  추가. 전부 클래스로 한정돼 있어 다른 화면의 `.table`(J/O-layer 표 등)에는 영향 없다.
- **되돌리는 방법**: 위 세 파일에서 이 기능과 관련된 부분만 지우면 된다 — `PagedDetailView.tsx`의
  `FLOW_COMBO_PALETTE`~`buildFlowComboColors` 블록(주석으로 시작/끝 표시돼 있음)과
  `FlowChartTable`의 새 props·로직·`table-auto`/`fc-match`/`fc-diff` 클래스, 호출부의 3개 prop
  전달, `global.css`의 `.table-auto`/`.fc-match`/`.fc-diff` 규칙. 새로 추가된 i18n 키는 없다
  (열 너비·색상만 바뀌고 화면에 노출되는 문구는 없음).
- **영향 파일**: `frontend/src/components/PagedDetailView.tsx`, `frontend/src/styles/global.css`.
- **검증**: `npx tsc --noEmit` 신규 에러 0(기존 4건과 동일 — 작업 중 한 번 3건 늘었던 것은
  `detail.line` 등이 `string | undefined`인데 prop을 `string`으로 받아서였고, 호출부에서
  `?? ''`로 고쳐 해결). `CI=true npx react-scripts test --watchAll=false` — 11 suites / 273건
  전부 통과(`adiCdUnregisteredAndVs.test.tsx`가 변경 전 코드에서도 간헐적으로 실패하는 걸
  재실행으로 확인 — 이 변경과 무관한 기존 flaky 테스트). 결재 흐름(상신·합의·반려 등)을 건드리지
  않아 `scripts/approval_cases/run_cases`는 대상이 아니다.
- **수동 검증 시나리오**:
  1. [`/request`에서 라인·조합법·제품 이름·조리법(예: 라인1/PROC01/PROD01/RECIPE01)을 채우고
     요청 목적을 고른 뒤, 흐름도에 여러 행을 추가 — 하나는 위 값과 완전히 같게, 나머지는 서로
     다른 조합으로(그 중 2행은 같은 조합) 입력 후 임시저장] → [결재 현황 → 방금 만든 의뢰서 클릭
     → '의뢰 상세' 탭 흐름도 표] → [기대 결과: 위 값과 같은 조합의 행만 굵은 검정, 나머지는
     조합마다 다른 옅은 색이며 같은 조합 두 행은 색이 같다. 표의 열 너비가 카드 폭을 꽉 채우지
     않고 내용 길이에 맞춰 좁게 보인다.]
  2. [같은 화면에서 흐름도 행이 1개뿐인 다른 의뢰서를 열어봄] → [기대 결과: 기존과 동일하게
     정상 표시되고 에러 없음(행이 적을 때도 회귀 없음 확인).]

### 버그 수정 (2026-09-08 — 흐름도 Step: 마스터 DB에 정보가 없으면 입력 자체가 막히던 문제)

- **증상**: 흐름도 행에서 위치(라인)·제품 이름(Ref.PART ID)·조리법(process_id)을 정했는데, 그
  조합에 대해 마스터 DB(`formOptionsAPI.getLayerIds`)가 Layer ID 목록을 하나도 내려주지 않으면
  `step_from`/`step_to` 입력칸이 **`disabled` 처리**돼(`FlowLayerIdOptions[row.id].length === 0`)
  아예 타이핑할 수 없었다. 그런데 위치·제품 이름·조리법 중 하나라도 채워지면 Step까지 전부
  필수(2026-08-13 규칙)이므로, 정보가 없는 조합에서는 **입력이 막힌 채 필수 검증에 걸려 영원히
  다음 단계로 넘어갈 수 없는** 상태가 됐다(사용자가 값을 입력할 방법이 없다).
- **수정**: 마스터 DB에 정보가 없는 경우(옵션 목록이 빈 배열)에는 목록 검증을 건너뛰고
  **직접 입력을 허용**해 필수 조건을 채울 수 있게 했다. 목록에 값이 **있는** 경우의 기존 동작
  (목록 밖 값 입력 시 차단)은 그대로 유지한다.
  - `Step1.tsx`: `step_from`/`step_to` `AutocompleteInput`의 `disabled`에서
    `(FlowLayerIdOptions[row.id] || []).length === 0` 조건 제거(제품 이름·조리법 입력과 동일하게
    항상 입력 가능, `disableOptional`만 남음).
  - `index.tsx` `handleFlowStepBlur`(입력칸 blur 시 "목록에 없는 값" 에러 표시): 옵션 목록이
    비어 있으면(`opts.length === 0`) 검사를 건너뛴다.
  - `index.tsx` `validate(1)`의 `flowStepInvalid` 검사: 위와 동일하게 옵션 목록이 비어 있는
    행은 "목록 밖 값" 검사를 건너뛴다(값이 채워져 있으면 통과).
- **영향 파일**: `frontend/src/pages/RequestPage/components/Step1.tsx`,
  `frontend/src/pages/RequestPage/index.tsx`.
- **검증**: `npx tsc --noEmit` — 신규 에러 0(기존 tsconfig 옵션 경고 2건만, 무관).
  `CI=true npx react-scripts test --watchAll=false` — 11 suites / **273건 통과**(전부 기존 테스트,
  회귀 없음). 백엔드·결재 흐름과 무관해 `scripts/approval_cases/run_cases`는 대상이 아니다.
- **수동 검증 시나리오**:
  1. [`/request` → 새 의뢰서 작성 → STEP1 → 흐름도에서 위치·제품 이름·조리법을 마스터 DB에
     Layer ID 정보가 없는 조합으로 선택/입력] → [기대 결과: 이전에는 Step 칸이 회색으로
     비활성화돼 클릭해도 아무 반응이 없었으나, 이제는 다른 칸과 동일하게 텍스트를 직접 입력할
     수 있다.]
  2. [위 상태에서 Step 시작/끝 칸에 임의의 값을 입력한 뒤 "다음" 클릭] → [기대 결과: "목록에
     있는 값만 선택할 수 있습니다" 에러 없이 정상적으로 다음 단계로 진행된다.]
  3. [Layer ID 정보가 **있는** 조합(옵션 드롭다운이 뜨는 경우)에서 목록에 없는 임의의 값을
     입력 후 blur/다음 클릭] → [기대 결과: 기존과 동일하게 "Step은 목록에 있는 값만 선택할 수
     있습니다" 에러가 뜨고 진행이 막힌다(정보가 있을 때의 검증은 회귀 없이 유지됨).]

### 버그 수정 (2026-09-14 — col_st 일괄 버튼이 "전체 X" 이후 조용히 무동작하는 문제)

**증상**: J-ayer/O-ayer 표에서 "전체 X"로 st를 일괄 X 처리한 뒤 "전체 O"나 "초기화"를 눌러도
아무 반응이 없었다(에러·토스트도 없음).

**원인**: `handleJayer/OayerSetAll`·`handleJayer/OayerResetField`(§4.1 2026-08-25 "비활성·기등록·
layer삭제 완전 격리" 항목에서 도입)가 대상 행을 고를 때 `new_or_copy` 필드든 `st` 필드든 구분 없이
동일하게 `!isRowInactive(r.st) && !isNocSpecial(r.new_or_copy)`(참여행) 조건을 썼다. `new_or_copy`
필드(전체 신규/차용/초기화)에는 맞는 조건이지만, **`st` 필드 자체를 바꾸는 버튼**(전체 O/전체 X/
초기화)에마저 같은 조건을 쓰면 "전체 X" 적용 직후 모든 행이 `isRowInactive`가 되어, 뒤이은 "전체
O"/"초기화"가 걸러낼 대상이 하나도 남지 않는 자기모순이 생겼다.

**결정(사용자 확인 완료)**: `st` 필드를 바꾸는 일괄 버튼은 §4.1 2026-08-25 항목의 "비활성 행은
일괄 버튼에서 완전히 제외" 원칙에서 **의도적으로 예외로 둔다** — `st` 버튼 자체가 `st` 값을
되돌리는 수단이어야 하므로, `isNocSpecial`(기등록/layer삭제)만 제외하고 `isRowInactive` 여부는
더 이상 대상 선정에 쓰지 않는다. `new_or_copy` 필드 버튼은 기존 원칙 그대로 비활성 행을 제외한다.

- **`index.tsx`**: `isBulkStOrNocTarget(r, field)` 헬퍼 추가 — `new_or_copy` 필드일 때만
  `isRowInactive` 조건을 적용하고, `st` 필드일 때는 `isNocSpecial`만 검사한다.
  `handleJayerSetAll`/`handleJayerResetField`/`handleOayerSetAll`/`handleOayerResetField` 4곳
  모두 이 헬퍼로 교체했다.
- **부수 발견 + 동시 수정**: 로컬 표만 고치자 "전체 X → 전체 O"로 J-ayer는 되돌아오는데, 같은
  layerid의 O-ayer 참여행(반대편 표)에는 전파되지 않는 문제가 새로 드러났다(브라우저 재현
  테스트로 확인). 원인은 반대편 표로 전파할 layerid를 계산할 때 **이 클릭이 반영되기 전(stale)
  상태**를 기준으로 참여행을 판정했기 때문 — st 버튼 자체가 참여 여부를 뒤집는 클릭이라 같은
  자기모순이 전파 로직에도 있었다. 4개 함수 모두 로컬 갱신 결과(`updatedRows`)를 먼저 계산해
  `setJayerRows`/`setOayerRows`에 반영하고, **그 갱신된 배열을 기준으로** layerid를 계산하도록
  고쳤다(기존에는 `jayerRows`/`oayerRows` 클로저 변수를 그대로 썼다).
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx` (`handleJayerSetAll`,
  `handleJayerResetField`, `handleOayerSetAll`, `handleOayerResetField`만 — 다른 핸들러·
  `new_or_copy` 필드 동작은 변경 없음).
- **검증**: `npx tsc --noEmit` 신규 에러 0(기존 tsconfig 옵션 경고 2건 + pre-existing 4건과 동일).
  `CI=true npx react-scripts test --watchAll=false` — 8 suites / 225건 전부 통과(회귀 없음). 추가로
  임시 재현 테스트(커밋 대상 아님, 검증 후 삭제)를 돌려 "전체 X → 전체 O" 클릭 시 O-ayer 참여행의
  st 값이 `O`로 정상 전파됨을 콘솔 출력으로 직접 확인했다. 결재 흐름(승인 경로 판정) 자체를
  건드리지 않아 `scripts/approval_cases/run_cases`는 대상이 아니다.
- **수동 검증 시나리오**:
  1. [`/request`에서 신규 작성 → STEP3(J-ayer)로 이동, 행이 1개 이상 있는 상태] → [표 위 "전체
     X" 클릭 → 기대 결과: 참여행(기등록/layer삭제 제외) 전체의 st가 X로 바뀐다.] → [이어서 "전체
     O" 클릭 → 기대 결과: 방금 X였던 행들도 포함해 전체 st가 O로 돌아온다(이전에는 아무 반응이
     없었음).] → [같은 방식으로 "초기화" 클릭 → 기대 결과: st 칸이 전부 빈 값으로 바뀐다.]
  2. [같은 layerid를 가진 O-ayer 참여행이 정확히 1개 존재하는 상태에서 STEP3의 "전체 X" → "전체
     O" 순서로 클릭] → [STEP4(O-ayer)로 이동해 확인] → [기대 결과: 같은 layerid의 O-ayer 행도
     st가 O로 함께 돌아와 있다(J-ayer만 바뀌고 O-ayer는 X로 남아있으면 회귀).]
  3. [STEP4(O-ayer)에서도 동일하게 "전체 X" → "전체 O"/"초기화" 를 눌러 표 자신과 J-ayer 짝
     행 양쪽이 함께 정상 반영되는지 확인.]

### 기능 추가 (2026-09-16 — J/O-layer '변경 감지' 뱃지: 상신 이후 마스터 DB 값이 달라지면 경고)

- **요청**: Step1에서 라인+조리법(`process_id`)을 고르면 J-layer/O-layer 표가 마스터 DB
  (`PhotoStepS{1,3,4,5}`/`_Ov`, `job-file-layer`/`ovl-layer` API)에서 값을 자동으로 채운다.
  상신 이후 그 마스터 DB 값이 바뀌면 문서에 저장된 값과 어긋날 수 있는데, 이를 결재 현황
  목록·상세보기에 "변경 감지" 뱃지로 경고하고, 클릭 시 변경 전/후 내용을 보여준다.
- **비교 대상**: 결재 진행중(`submitted`/`under_review`/`pause`) 문서만. 완료(`approved`)/
  반려(`rejected`)/임시저장(`draft`)은 대상에서 뺀다 — 뱃지가 프리즈된 채 남지 않도록 프론트에서도
  `status` 를 다시 확인한다(`ApprovalPage.tsx` `isLayerDriftVisible`).
- **비교 기준**: J/O-layer 행 중 자동 채움으로 들어온 행(`loaded===true`)만 대상. `sp`(STEPSEQ) 키로
  마스터 DB 행과 매칭해 ① 값 변경(`sd`/`pp`/`layerid`) ② 행 삭제(저장엔 있는데 DB에 없음) ③ 신규
  행 추가(DB에는 있는데 저장에 없음) 세 가지를 모두 "변경"으로 잡는다. 사용자가 직접 입력하는
  `st`/`new_or_copy`/`product_name`/`step`/`item_id`는 비교하지 않는다.
- **계산 주기**: 실시간이 아니라 스케줄러(`sync_rtdb_options`, 10분 주기) 직후 결재 진행중 문서
  **전체**를 다시 계산해 캐시를 덮어쓴다 — 뱃지가 떠 있는 동안에도 내용이 최신으로 갱신된다
  (`docs/CHANGE_STATUS.md`와 같은 "몇 분 지연 허용" 철학).
- **재상신 시 초기화**: `submit`/`resubmit`/`requester-resubmit`/`peer-submit` 액션은 성공 시
  `layer_drift.reset_document_drift()`로 뱃지를 무조건 초기화한다(재계산이 아니라 리셋). 다음
  스케줄러 주기부터 다시 감지 대상에 포함된다.
- **백엔드**:
  - `backend/api/layer_drift.py`(신규) — `get_job_file_layer_rows`/`get_ovl_layer_rows`(마스터 DB
    조회, `views.py` `form_options_job_file_layer`/`form_options_ovl_layer`가 재사용하도록 공용화),
    `compute_document_layer_drift`/`recompute_document`/`recompute_all_in_progress`/
    `reset_document_drift`.
  - `RequestDocument` 모델에 `layer_drift_detected`(bool)/`layer_drift_detail`(JSON 텍스트)/
    `layer_drift_checked_at`(datetime) 필드 추가(`migrations/0044_requestdocument_layer_drift.py`).
  - `scheduler.py` `sync_rtdb_options()` 끝에서 `layer_drift.recompute_all_in_progress()` 호출
    (실패해도 RTDB 동기화 자체엔 영향 없도록 별도 try/except).
  - `RequestDocumentViewSet`에 `GET /api/documents/{id}/layer-drift/`(`layer_drift_detail` 액션)
    신설 — 캐시된 `layer_drift_detail`을 그대로 반환한다(클릭할 때마다 재계산하지 않음).
  - `RequestDocumentSerializer`/`RequestDocumentListSerializer`에 `layer_drift_detected`
    read-only 필드 추가(목록 응답에도 실려서 배지 표시에 추가 조회가 필요 없다).
- **프론트**:
  - `types/index.ts`: `RequestDocument.layer_drift_detected`, `LayerDriftRow`/`LayerDriftResponse`
    타입 추가.
  - `api/client.ts`: `documentsAPI.getLayerDrift(id)` 추가.
  - `ApprovalPage.tsx`: 목록 행(제품/조합 셀)에 `badge-layer-drift` 뱃지 추가, 클릭 시
    `layer-drift` API를 호출해 모달(J-layer/O-layer 별 STEP/구분/저장된 값/현재 값 표)로 diff를
    보여준다. `isLayerDriftVisible(doc)`가 `layer_drift_detected && status가 진행중`을 함께 검사.
    (2026-10-02: 이 모달은 `components/LayerDriftModal.tsx` 로 분리돼 이력 조회 반려 탭과 공용으로 쓴다.)
  - `PagedDetailView.tsx`: 상세보기 J-layer 영역(Validation System 표시줄 옆)에 동일 뱃지 —
    `doc.layer_drift_detected`는 이미 갖고 있던 `doc` prop에서 바로 읽고, 클릭 동작은
    `onOpenLayerDrift` 콜백(호출부 소유, 이 컴포넌트는 API를 직접 호출하지 않는 원칙 유지)으로
    위임한다. `ApprovalPage`가 `isLayerDriftVisible`이 아닐 때 `undefined`를 넘겨 뱃지 자체를
    감춘다. HistoryPage 등 이 콜백을 넘기지 않는 호출부는 자연히 뱃지가 뜨지 않는다.
  - `styles/global.css`: `.badge-layer-drift` 추가.
- **i18n**: `approval.layer_drift_*`(뱃지 문구/모달 제목/컬럼 헤더/구분 라벨 등) ko/en 동시 추가.
- **영향 파일**: `backend/api/models.py`, `backend/api/migrations/0044_requestdocument_layer_drift.py`,
  `backend/api/layer_drift.py`(신규), `backend/api/views.py`, `backend/api/scheduler.py`,
  `backend/api/serializers.py`, `frontend/src/types/index.ts`, `frontend/src/api/client.ts`,
  `frontend/src/pages/ApprovalPage.tsx`, `frontend/src/components/PagedDetailView.tsx`,
  `frontend/src/styles/global.css`, `frontend/src/locales/ko.json`, `frontend/src/locales/en.json`.
- **검증**: CLAUDE.md §1-1 절차(sqlite, 원격 세션)로 `manage.py test api` — **540건 전부 통과**
  (회귀 없음). 신규 diff 로직은 프로젝트 밖 재현 테스트(`$SP/stubs/verify_layer_drift.py`, 값 변경/
  행 삭제/행 추가/미로드 행 제외/리셋/진행중 아닌 문서 스킵 7케이스)로 실행 출력까지 확인 —
  전부 통과. 프론트: `npx tsc --noEmit` 신규 에러 0(기존 4건과 동일, 전부 이 변경과 무관한
  `Set` es5 순회·`GuidePage.tsx` i18n strict 키). `CI=true npx react-scripts test --watchAll=false`
  — 11 suites / **294건 전부 통과**(신규 프론트 테스트는 추가하지 않음 — 기존 회귀만 확인).
  결재 상신/재상신 액션에 `reset_document_drift()` 호출을 추가했지만 결재 경로 판정 로직 자체는
  건드리지 않아 `scripts/approval_cases/run_cases`는 대상이 아니다(백엔드 540건에 submit/resubmit/
  requester-resubmit/peer-submit 관련 기존 테스트가 다수 포함되어 회귀 여부를 함께 확인했다).
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [결재 진행중인 문서 하나를 골라 Django shell 등으로 그 문서가 참조하는
     `PhotoStepS{N}`(또는 `_Ov`) 행의 `descript`/`recipeid`/`layerid` 값을 바꿔둔다] → [스케줄러가
     돌거나 `layer_drift.recompute_all_in_progress()`를 수동 호출] → [결재 현황 목록에서 그
     문서 행의 제품/조합 셀에 "변경 감지" 뱃지가 보이는지 확인 → 클릭 → 모달에 STEP/구분("값
     변경")/저장된 값/현재 값이 표로 뜨는지 확인.]
  2. [같은 문서의 상세보기(결재상세) → J-layer 영역 Validation System 줄 옆에도 동일 뱃지가 보이고,
     클릭 시 같은 모달이 뜨는지 확인.]
  3. [그 문서를 반려 후 재상신(또는 수정 후 재상신) → 기대 결과: 뱃지가 즉시 사라진다(재계산이 아닌
     리셋이므로 마스터 DB 값이 여전히 달라도 즉시 사라져야 한다).] → [다음 스케줄러 주기(또는 수동
     `recompute_all_in_progress()`) 이후 다시 뱃지가 뜨는지 확인 — 여전히 값이 다르면 다시 감지돼야
     한다.]
  4. [승인 완료된 문서(또는 반려된 문서)는 마스터 DB 값이 달라도 목록·상세보기 어디에도 뱃지가
     뜨지 않는지 확인(비교 대상은 결재 진행중 문서만).]
  5. [이력조회(완료 문서) 화면에서는 애초에 뱃지 콜백을 넘기지 않으므로, `layer_drift_detected`가
     남아 있는 문서를 열어도 뱃지가 뜨지 않는지 확인.]

### 버그 수정·성능 개선 (2026-09-17 — peer-submit 배지 초기화 순서 + recompute_all_in_progress 배치 쿼리)

- **버그 수정 — peer-submit 배지 초기화가 결재 진행 실패와 분리되지 않던 문제**:
  - **증상(가능성)**: `peer-submit`(지정 PL 수정 후 상신)은 `layer_drift.reset_document_drift()`를
    `_advance_after_pl()` 호출 **앞에서** 실행했다. `submit`/`resubmit`/`requester-resubmit`은 이
    reset 호출이 각 액션의 `transaction.atomic` 블록 **안에** 있어 상태 변경과 한 트랜잭션으로 묶이는
    반면, `peer-submit`엔 메서드 전체를 감싸는 atomic이 없다. 따라서 `_advance_after_pl()` 내부
    atomic 블록(PL 단계 승인·다음 단계 생성)에서 예외가 나면 그 블록은 롤백되지만, 이미 커밋된
    reset만 남아 "배지는 초기화됐는데 결재 진행은 실패한" 상태가 될 수 있었다.
  - **수정**: `backend/api/views.py` `peer_submit` — `reset_document_drift()` 호출을
    `_advance_after_pl()` **성공 이후**로 옮겼다(`_advance_after_pl`이 예외를 던지면 reset 자체가
    실행되지 않는다). 다른 3개 액션과 마찬가지로 "상태 변경이 실제로 성공했을 때만 배지를
    초기화"하는 것으로 통일.
  - **영향 파일**: `backend/api/views.py`(1곳, 호출 순서 이동).
- **성능 개선 — recompute_all_in_progress 쿼리 배치화**:
  - **이전**: 결재 진행중 문서 N건에 대해 문서마다 `get_job_file_layer_rows`/`get_ovl_layer_rows`를
    개별 호출(2N 쿼리) + 문서마다 개별 `save()`(N 쿼리) — 총 `3N+1` 쿼리.
  - **수정**(`backend/api/layer_drift.py`):
    - `_batch_fetch_layer_rows()` 신규 — 대상 문서 전체의 `(line, process_id)` 조합을 먼저 모아
      **라인당 1쿼리**(`processid__in=[...]`)로 배치 조회하고, Python에서 `processid`별로 그룹핑한다.
      쿼리 수가 문서 수가 아니라 실제 등장하는 라인 수(최대 4개 × job_file/ovl 2종)에만 비례한다.
    - `compute_document_layer_drift`/`recompute_document`에 선택적 인자
      `job_file_rows`/`ovl_rows` 추가 — 배치 조회 결과를 넘기면 재조회하지 않는다. 인자를 생략하면
      기존과 동일하게 개별 조회하므로 다른 호출부(온디맨드 단일 문서 계산 등)는 시그니처만
      호환되고 동작은 바뀌지 않는다.
    - `recompute_all_in_progress()`는 문서별 계산을 메모리에서 끝낸 뒤 `RequestDocument.bulk_update()`
      한 번으로 저장한다. 문서 하나의 계산이 예외를 던져도 그 문서만 `bulk_update` 대상에서
      빠지고(기존과 동일하게 로그만 남기고 스킵) 나머지 문서 계산·저장에는 영향이 없다 — 격리
      동작은 그대로 유지.
  - **영향 파일**: `backend/api/layer_drift.py`(주 변경).
- **검증**: CLAUDE.md §1-1 절차(sqlite, 원격 세션)로 `manage.py test api` — **542건 전부 통과**
  (회귀 없음). 배치 최적화는 프로젝트 밖 재현 테스트(`$SP/stubs/verify_layer_drift_batch.py`)로
  ① 같은 `(line, process)`를 공유하는 문서 2건 + 다른 조합 문서 1건 + line/process 없는 문서 1건이
  기존 개별 조회 방식과 동일한 diff 결과를 내는지, ② 진행중 아닌 문서는 갱신되지 않는지,
  ③ 계산 도중 예외가 나는 문서가 있어도 나머지 문서는 정상 갱신되는지, ④ 쿼리 수가 문서 수에
  비례해 늘지 않는지(진행중 문서 5건 처리에 **6쿼리** — 기존 방식이면 최소 16쿼리)를 실행 출력으로
  확인 — 전부 통과. 결재 경로 판정 로직은 건드리지 않아 `scripts/approval_cases/run_cases`는
  대상이 아니다.
- **잠재 주의사항**: `recompute_all_in_progress`가 이제 `bulk_update`를 쓰므로, `layer_drift_*` 세
  필드 외에 이 함수가 다른 필드까지 갱신하도록 확장할 경우 `update_fields`/`bulk_update` 필드 목록에
  빠뜨리지 않도록 주의해야 한다(현재는 세 필드만 다뤄 해당 없음).

### 기능 개선 (2026-09-17 — '변경 감지' 뱃지 위치를 목적 칸으로 + 목적 필터 옵션화 + 모달을 변경 현황과 동일하게)

- **요청**: ① "변경 감지" 뱃지를 제품/조합 칸이 아니라 **목적(요청 목적) 칸**에 보이도록 이동하고,
  **요청 목적 필터에 "변경 감지" 옵션을 추가**해 감지된 문서만 걸러 볼 수 있게 한다. ② 뱃지를
  눌렀을 때 뜨는 화면을 **변경 현황(`/change-status`)의 상세보기와 동일한 구성**으로 바꾼다.
- **뱃지 위치**(`ApprovalPage.tsx`): 목적 칸(`purpose-cell` — `purpose-cell-main`/`purpose-cell-sub`
  다음)으로 이동. 기존 위치(제품/조합 칸의 `adi-extra-badge`·`rejection-history-chip` 옆)에서는 제거.
- **목적 필터 옵션화**(`utils/approvalTable.ts` 신규 `LAYER_DRIFT_FILTER_OPTION`='변경 감지',
  `isLayerDriftVisible` 이전— 원래 `ApprovalPage.tsx` 로컬 함수였는데, 필터링(`filteredDocs`)이
  뱃지 렌더보다 먼저 정의돼 있어 로컬로 두면 TDZ 참조 오류가 나서 공용 유틸로 옮겼다): 목적
  필터 체크박스 목록에 실제 `request_purpose` 값들(`OPTION_REQUEST_PURPOSE`) 외에 가상 옵션
  `'변경 감지'`를 하나 더 추가(`[...OPTION_REQUEST_PURPOSE, LAYER_DRIFT_FILTER_OPTION]`, 이
  드롭다운 호출부에만 적용 — `OPTION_REQUEST_PURPOSE` 자체는 바꾸지 않아 요청서 작성 화면 등
  다른 곳에 영향 없음). 필터링 로직은 기존 "OR" 방식 그대로: 목적 값과 일치하거나, `'변경
  감지'`가 체크돼 있고 그 문서가 `isLayerDriftVisible`(감지됨 + 결재 진행중)이면 통과.
- **모달을 변경 현황과 동일하게**: 기존에 새로 만들었던 "STEP/구분(값 변경·행 삭제·신규 행
  추가)/저장된 값/현재 값" 4컬럼 표를 버리고, `ChangeStatusPage.tsx`의 상세보기와 **완전히 같은
  구성**으로 교체했다 — 삭제/추가 각각 배지(`badge-rejected`/`badge-approved`) + 건수 +
  `change-status-detail-table`(STEP/내용/Recipe ID/영역/레이어 5컬럼, `cell-clamp-2`) 표.
  값 변경도 변경 현황과 같은 관례로 표현한다: **옛 값 1건을 '삭제'에, 새 값 1건을 '추가'에** 넣는다
  (PhotoStepChangeLog가 값이 바뀐 행을 남기는 방식과 동일). i18n 은 새 키를 만들지 않고
  `change_status.added_label`/`removed_label`/`count_unit`/`modal_col_step`/`_descript`/`_recipe`/
  `_area`/`_layer`/`no_data`를 그대로 재사용(같은 `ko.json`/`en.json` 안이라 다른 화면 파일에서도
  `t('change_status.xxx')` 호출 가능). 새로 추가한 i18n 키는 `layer_drift_badge`/`_badge_tooltip`/
  `_modal_title`/`_checked_at`/`_jayer_title`/`_oayer_title` 뿐이고, 이전에 만들었다가 이번에
  안 쓰게 된 `layer_drift_type_*`/`_col_*`/`_empty` 키는 삭제했다.
- **백엔드 diff 응답 모양 변경**(`backend/api/layer_drift.py`, `views.py` `layer_drift_detail`
  액션): 문서별 `{jayer: [...], oayer: [...]}`(항목마다 `type`+`saved`+`current`) 구조를
  `{jayer: {removed: [...], added: [...]}, oayer: {...}}`(변경 현황과 같은 모양, 각 항목은
  `stepseq`/`descript`/`recipeid`/`areaname`/`layerid`)로 바꿨다. `get_job_file_layer_rows`/
  `get_ovl_layer_rows`(`_row_dict`)에 `areaname` 필드를 추가했다(모델에 이미 있던 컬럼 — 기존
  `job-file-layer`/`ovl-layer` API 응답에도 필드가 하나 늘었지만, 프론트 자동채움 코드는 쓰는
  필드만 읽으므로 회귀 없음). 저장된 J/O-layer 행에는 애초에 `areaname` 컬럼이 없어(작성 화면
  표에 그 칸이 없다), '삭제'(저장에만 있던 행) 항목의 `areaname`은 항상 빈 문자열이다.
- **영향 파일**: `backend/api/layer_drift.py`, `backend/api/views.py`,
  `frontend/src/types/index.ts`(`LayerDriftRow`→`LayerDriftStepRow`+`LayerDriftGroup`로 교체),
  `frontend/src/utils/approvalTable.ts`, `frontend/src/pages/ApprovalPage.tsx`,
  `frontend/src/locales/ko.json`, `frontend/src/locales/en.json`.
- **검증**: CLAUDE.md §1-1 절차로 `manage.py test api verify_layer_drift`(재현 테스트 7건 포함,
  값 변경이 removed+added 쌍으로 정확히 나오는지 새로 검증) — **547건 전부 통과**. 프론트
  `npx tsc --noEmit` 신규 에러 0(기존 4건과 동일). `CI=true npx react-scripts test --watchAll=false`
  — 11 suites / **294건 전부 통과**(회귀 없음).
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [마스터 DB 값을 바꿔 변경 감지된 문서가 있는 상태에서 결재 현황 목록 확인] → [기대 결과:
     "변경 감지" 뱃지가 **목적 칸**(제품/조합 칸이 아니라)에 보인다.]
  2. [상단 필터 바 "목적" 드롭다운 클릭] → [기대 결과: 기존 목적 값들 목록 맨 끝에 "변경 감지"
     체크박스가 추가로 보인다.] → ["변경 감지"만 체크] → [기대 결과: 목록에 변경 감지된 문서만
     남는다.] → [다른 목적과 함께 체크] → [기대 결과: 그 목적이거나 변경 감지된 문서가 함께 보인다
     (OR 조건).]
  3. [뱃지 클릭] → [기대 결과: 모달 구성이 `/change-status`(변경 현황) 페이지 "상세보기"와 같은
     톤 — 삭제(빨간 배지)/추가(초록 배지) 구획, 표 컬럼이 STEP/내용/Recipe ID/영역/레이어 5개다.]
  4. [값이 바뀐 STEP 하나 확인] → [기대 결과: 그 STEP 이 삭제 표에 옛 값으로, 추가 표에 새 값으로
     각각 한 줄씩 나온다(따로 "값 변경" 표시는 없고 삭제+추가 쌍으로 표현됨).]

### 버그 수정 (2026-09-17 — 변경 감지: `loaded` 없는 옛 문서 행이 '신규 행 추가'로 오탐되던 문제)

- **증상**(사용자 재현, 문서 id=143): `loaded=false`인 행 21개의 stepseq가 "추가" 21건과 완전히
  일치(레이어 표기 `1` vs `1.0` 정도만 다름) — 실제로는 이미 문서에 있던 정상 행인데 전부 신규로
  오탐됐다.
- **원인**: `layer_drift.py`가 "이 행이 DB 자동채움 출처인가"를 `row.get('loaded')` 하나로만
  판정했다. 그런데 `RequestPage/index.tsx`(1046/1056행)에는 이미 같은 문제를 처리하는 보정이
  있었다 — `const loaded = r.loaded ?? !!r.updated?.trim()`(옛 문서는 `loaded` 필드 자체가 없을
  수 있어 `updated`— 자동채움 함수 2곳에서만 채워지고 수동 행은 항상 빈 문자열 — 로 대신
  판정). 이 보정은 **편집 화면에 불러올 때만** 적용되고 서버에 저장된 `additional_notes` 원본은
  보정되지 않은 값 그대로라서, 백엔드가 원본만 보고 판정하면 옛 문서의 정상 행이 전부
  `saved_by_seq`에서 빠지고 → 마스터 DB에는 있는데 저장엔 없는 것처럼 보여 무조건 '추가'로
  잡혔다(역방향도 깨져 있었다: 그런 행이 마스터에서 실제로 사라져도 애초에 비교 대상이 아니라
  '삭제'로도 안 잡혔다).
- **수정**: `layer_drift.py`에 `_is_loaded(row)` 헬퍼 추가 —
  `bool(row.get('loaded')) or bool((row.get('updated') or '').strip())`. 프론트와 정확히 같은
  기준을 백엔드에도 적용했다.
- **영향 파일**: `backend/api/layer_drift.py`.
- **검증**: 재현 테스트 2건 추가(`$SP/stubs/verify_layer_drift.py`, 프로젝트 밖) —
  ① `loaded=false`+`updated` 있음+마스터와 내용 동일 → 감지 안 됨(수정 확인) ②같은 조건에서
  마스터에 그 stepseq가 없어지면 이번엔 '삭제'로 정상 감지됨(역방향도 함께 수정 확인). CLAUDE.md
  §1-1 절차로 `manage.py test api verify_layer_drift` — **549건 전부 통과**(기존 스케줄러
  재계산이 다음 주기에 캐시를 다시 계산하므로 별도 데이터 마이그레이션은 불필요 — 이미 잘못
  캐시된 `layer_drift_detail`도 다음 10분 주기에 자동으로 정정된다).

### 기능 추가 (2026-09-17 — '변경 감지'에 XXXXXX(CD, eqptype 임시값) 구분 추가)

- **요청**: 기존 '변경 감지'는 J-layer/O-layer(PMAINF/POVLAY) 두 구분만 비교했다. XXXXXX(CD,
  `PhotoStepS{1,3,4,5}Cd`) 구분도 같은 방식으로 비교되길 원하는 요청 — 단 XXXXXX는 요청서
  작성 화면에 사용자가 편집하는 표가 없어(Jayer/Oayer와 달리) "저장값"이라는 비교 기준점이
  아예 없다는 제약이 있었다.
- **선택한 방식(가장 보수적 + 통일성 우선, 화면은 신설하지 않음)**: 사용자 입력 화면을 만드는
  대신, 상신 계열 액션(`submit`/`resubmit`/`requester-resubmit`/`peer-submit`) 시점에 서버가
  XXXXXX 마스터 DB 값을 자동으로 스냅샷 캡처해 저장값 대용으로 삼는다. 이후 그 스냅샷과 현재
  마스터 DB 값을 Jayer/Oayer와 동일한 기준(`descript`/`recipeid`/`layerid`, stepseq 매칭)으로
  비교한다. 새 화면(작성/조회 UI)은 만들지 않되, 기존 배지(`layer_drift_detected`)에는 반영하고
  기존 diff 모달에는 섹션 한 줄만 추가했다(배지만 뜨고 모달엔 안 보이는 불일치를 피하기 위함).
- **백엔드**:
  - `backend/api/layer_drift.py`:
    - `EXTRA_MODEL_MAP`(`PhotoStepS1Cd`/`S3Cd`/`S4Cd`/`S5Cd`) 추가.
    - `get_extra_layer_rows(line, process)` 신설 — `get_job_file_layer_rows`/`get_ovl_layer_rows`와
      동일 패턴(eqptype 필터, stepseq 오름차순). eqptype 값은 `scheduler.STEP_EXTRA_EQPTYPE`
      (TODO: 실제 값 미확정 임시값 `'XXXXXX'`)을 함수 내부에서 지연 import해 재사용한다 —
      `scheduler.py`가 모듈 최상단에서 `from . import layer_drift`를 하므로 최상단 import는
      순환 import가 된다.
    - `capture_extra_layer_snapshot(document)` 신설 — 문서의 line/process 기준으로 XXXXXX
      마스터 DB 값을 조회해 인스턴스 필드에만 채운다(저장은 호출부 책임).
    - `reset_document_drift()`가 이제 `capture_extra_layer_snapshot()`을 먼저 호출한 뒤
      `extra_layer_snapshot` 필드까지 포함해 한 번에 save한다 — 호출부(위 4개 액션)를 개별
      수정하지 않고 기존 호출 지점 그대로 스냅샷 캡처가 함께 이뤄진다.
    - `_diff_snapshot_rows(saved_rows, live_rows)` 신설 — XXXXXX 전용 비교 함수. Jayer/Oayer의
      `_diff_rows()`는 저장값이 사용자 입력 포맷(`sp`/`sd`/`pp`)이라 별도 변환(`_saved_entry`)이
      필요하지만, XXXXXX 스냅샷은 이미 `_row_dict()`와 같은 포맷이라 `_live_entry()`만으로 양쪽을
      바로 비교한다.
    - `compute_document_layer_drift`/`recompute_document`/`recompute_all_in_progress`가 `extra`
      그룹을 포함하도록 확장(`detected` 판정은 jayer/oayer/extra 세 그룹 중 하나라도 있으면 true).
    - `_batch_fetch_layer_rows()`가 `extra_cache`도 함께 반환하도록 확장 — 문서 수가 아니라
      실제 등장하는 라인 수에만 비례하는 배치 조회 원칙을 XXXXXX에도 동일하게 적용(기존
      `recompute_all_in_progress`의 쿼리 수 최적화가 깨지지 않도록).
  - `backend/api/models.py`: `RequestDocument.extra_layer_snapshot`(TextField, blank=True) 추가
    (`migrations/0045_requestdocument_extra_layer_snapshot.py`).
  - `backend/api/views.py`:
    - `layer_drift_detail` 액션 응답에 `extra` 키 추가.
    - `form_options_extra_layer` 뷰 신설 — `form_options_job_file_layer`/`form_options_ovl_layer`와
      대칭적인 조회 API(통일성 목적). **현재 프론트에서 호출하는 곳은 없다** — XXXXXX 조회는
      `layer_drift.get_extra_layer_rows()`를 통해 스냅샷 캡처 시 내부적으로만 쓰인다.
  - `backend/api/urls.py`: `GET /api/form-options/extra-layer/` 라우트 추가.
- **프론트(최소 반영만, 새 화면 없음)**:
  - `types/index.ts`: `LayerDriftResponse`에 `extra: LayerDriftGroup` 필드 추가.
  - `ApprovalPage.tsx`: diff 모달에 `driftLayerSection(t('approval.layer_drift_extra_title'),
    layerDriftData.extra)` 한 줄 추가, 빈 상태 판정에도 `extra` 그룹 포함.
  - `locales/ko.json`/`en.json`: `approval.layer_drift_extra_title`("XXXXXX") 키 동시 추가,
    `layer_drift_badge_tooltip` 문구에 XXXXXX 언급 추가(배지가 XXXXXX 변경만으로도 뜰 수 있으므로
    기존 "J-layer/O-layer만 언급"하던 문구가 부정확해지는 것을 막기 위함).
  - 배지 자체(`badge-layer-drift`)는 `layer_drift_detected` 하나로 이미 동작하므로 배지 렌더링
    코드 자체는 변경 없음.
- **XXXXXX가 아직 임시값인 점에 대한 영향**: `STEP_EXTRA_EQPTYPE`이 실제 값으로 교체돼도 이
  기능은 상수 참조만 쓰므로 코드 변경이 필요 없다(`scheduler.py`의 상수 하나만 바뀌면 자동 반영).
- **검증**: CLAUDE.md §1-1 절차(sqlite, 원격 세션)로 `manage.py test api` — **551건 전부 통과**
  (기존 542건 + 신규 재현 테스트 9건, 회귀 없음). 신규 재현 테스트는 프로젝트 밖
  (`$SP/stubs/verify_layer_drift_extra.py`)에 두고 eqptype/process 필터링, 스냅샷 직후 무변화,
  값 변경/행 삭제/행 추가 각각의 diff, `layer_drift_detected`가 XXXXXX 단독으로도 true가 되는지,
  `recompute_all_in_progress`의 배치 캐시가 같은 line/process를 공유하는 문서 여러 건에 모두
  적용되는지, 진행중이 아닌 문서는 스킵되는지 — 실행 출력까지 확인, 전부 통과. 프론트:
  `npx tsc --noEmit` 신규 에러 0(기존 4건 — `Set` es5 순회 3건 + `GuidePage.tsx` i18n strict 키
  1건 — 과 동일, 이번 변경 파일과 무관). `CI=true npx react-scripts test --watchAll=false` —
  11 suites / **294건 전부 통과**(1회차에 `adiCdUnregisteredAndVs.test.tsx`에서 `window.scrollTo`
  관련 플레이키 실패가 1건 있었으나 재실행 시 통과 — 이번 변경과 무관한 파일이라 원인 아님).
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [결재 진행중인 문서 하나를 상신한 뒤, Django shell 등으로 그 문서가 참조하는
     `PhotoStepS{N}Cd` 행을 새로 추가하거나 기존 행의 `descript`/`recipeid`/`layerid` 값을
     바꿔둔다] → [스케줄러가 돌거나 `layer_drift.recompute_all_in_progress()`를 수동 호출] →
     [결재 현황 목록에서 그 문서 행의 목적 칸에 "변경 감지" 배지가 뜨는지 확인 → 클릭 → 모달에
     "XXXXXX" 섹션이 추가로 보이고 STEP/구분/저장된 값/현재 값이 표로 뜨는지 확인.]
  2. [같은 문서를 다시 상신(재상신)한 뒤 배지가 사라지는지, 그 시점의 `PhotoStepS{N}Cd` 값으로
     스냅샷이 다시 캡처됐는지(재상신 직후에는 XXXXXX 변경이 없어야 정상) 확인.]
  3. [J-layer/O-layer는 그대로 두고 XXXXXX만 바꿨을 때도 배지가 뜨는지 확인 — 세 그룹 중
     하나만 바뀌어도 배지가 뜬다는 것의 확인.]

### 기능 개선 (2026-09-18 — '변경 감지' 모달을 J-layer/O-layer/XXXXXX 탭으로 구분)

- **요청**: XXXXXX 추가로 모달에 3개 목록(J-layer/O-layer/XXXXXX)이 한 번에 쌓여 보이게 됐다 —
  탭으로 구분해서 보고 싶다는 요청.
- **구현**(`frontend/src/pages/ApprovalPage.tsx`만 수정, 새 CSS 없음):
  - 변경 현황(`ChangeStatusPage.tsx`)의 필터 탭과 동일한 `filter-tabs`/`filter-tab`/`filter-tab
    active` 클래스를 재사용해 모달 상단에 탭 3개(J-layer/O-layer/XXXXXX)를 렌더링.
  - `driftTab` 상태로 선택된 탭 하나의 그룹만 표시. `openLayerDrift()`가 데이터 로드 직후
    jayer→oayer→extra 순서로 변경 내역이 있는 첫 탭을 기본 선택한다(전부 비어 있으면 'jayer') —
    클릭 없이도 실제 변경이 있는 탭을 바로 보게 하기 위함.
  - `driftLayerSection()`은 그대로 재사용하되, 탭 라벨과 섹션 제목이 중복 표시되지 않도록
    `title` 인자를 빈 문자열로 넘기면 제목 줄 자체를 렌더링하지 않도록 수정(`{title && ...}`).
  - 선택된 탭이 비어 있으면(해당 그룹에 변경 없음) 그 탭 안에서 `change_status.no_data`를
    보여준다 — 기존엔 3개 모두 비어야만 전체 안내 문구가 떴지만, 탭 구조에서는 개별 탭 단위로
    "이 탭엔 변경 없음"을 알려주는 게 맞다고 판단해 로직을 그렇게 바꿨다.
  - 새 i18n 키는 추가하지 않았다(기존 `approval.layer_drift_*_title`/`change_status.no_data`
    재사용).
- **주의**: `t(tab.titleKey)`처럼 동적 문자열을 i18n 키로 넘기면 프로젝트의 엄격한 i18n 키
  타입 체크(`GuidePage.tsx`의 기존 4번째 tsc 에러와 같은 종류)에 걸린다 — `DRIFT_TABS`의
  `titleKey` 타입을 `string`이 아니라 3개 키의 리터럴 유니온으로 좁혀서 해결했다.
- **영향 파일**: `frontend/src/pages/ApprovalPage.tsx`.
- **검증**: `npx tsc --noEmit` 신규 에러 0(기존 4건과 동일). `CI=true npx react-scripts test
  --watchAll=false` — 11 suites / **294건 전부 통과**(회귀 없음). 백엔드는 이번 변경 대상이
  아니라 재실행하지 않았다.
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [J-layer/O-layer/XXXXXX 중 최소 2곳에 변경이 있는 문서의 "변경 감지" 배지 클릭] →
     [모달 상단에 탭 3개(J-layer/O-layer/XXXXXX)가 보이고, 변경이 있는 탭 중 하나가 처음부터
     선택된 상태(파란 강조)로 그 내용이 바로 보이는지 확인.]
  2. [변경이 없는 탭을 클릭] → [그 탭으로 전환되고 "표시할 변경 이력이 없습니다" 문구가 보이는지
     확인 → 변경이 있는 탭으로 다시 클릭해 표가 다시 보이는지 확인.]
  3. [세 그룹 모두 변경이 없는 상태에서(이론상 배지 자체가 안 뜨지만, 만약 뜬 상태라면) 모달을
     열었을 때 기본 탭('J-layer')이 선택되고 "표시할 변경 이력이 없습니다" 문구가 보이는지 확인.]

### 버그 수정 (2026-09-18 — XXXXXX 배포 전에 이미 상신된 문서가 전부 '변경 감지'로 오탐)

- **증상**(사용자 재현): XXXXXX 구분 추가 배포 이후, 그 이전부터 결재 진행중이던 요청서에
  전부 "변경 감지" 배지가 떴다.
- **원인**: `layer_drift.compute_document_layer_drift()`가 `document.extra_layer_snapshot`이
  빈 문자열일 때 무조건 `extra_saved = []`로 취급하고 현재 마스터 DB 값과 비교했다. 그런데
  빈 문자열은 두 가지 서로 다른 상태를 구분하지 못한 채 뭉뚱그린 것이었다 — ①
  `capture_extra_layer_snapshot()`이 실제로 캡처했는데 그 시점에 XXXXXX 행이 0건이었던 경우
  (이땐 `json.dumps([])` = `'[]'`라는 non-empty 문자열이 저장된다) ② 이 기능이 생기기 전에 이미
  상신되어 스냅샷을 **한 번도 캡처한 적이 없는** 경우(필드 기본값 `''` 그대로). 기존 코드는 이
  둘을 구분하지 않아, ②에 해당하는 모든 기존 문서가 "저장에는 없는데 마스터 DB에는 있는" 것으로
  보여 XXXXXX 행이 전부 '신규 추가'로 오탐됐다.
- **수정**(`backend/api/layer_drift.py` `compute_document_layer_drift()`): `extra_layer_snapshot`이
  빈 문자열이면(한 번도 캡처된 적 없음) `_diff_snapshot_rows()`를 아예 호출하지 않고 빈 결과를
  반환하도록 분기 추가. 데이터 마이그레이션은 쓰지 않았다 — 그 문서가 다음에 submit/resubmit/
  requester-resubmit/peer-submit 중 하나로 상신되면 `reset_document_drift()`가 그 시점 스냅샷을
  캡처하고, 그 다음부터 정상적으로 비교된다(사용자가 원한 "기존 것엔 뜨지 않게"와 정확히 일치).
- **기존에 이미 잘못 캐시된 배지는 별도 조치 불필요**: 스케줄러(`recompute_all_in_progress()`,
  10분 주기)가 상태를 매번 다시 계산해 캐시를 덮어쓰므로, 배포 후 다음 주기에 자동으로
  정정된다 — 이 기능의 기존 "몇 분 지연 허용" 철학 그대로(이전 `_is_loaded` 버그 수정 때와
  동일한 자연 치유 방식).
- **검토했지만 채택하지 않은 대안**: 배포 시점에 결재 진행중 문서 전체의 스냅샷을 미리 채워
  넣는 데이터 마이그레이션(선례: `migrations/0041_photostep_pmainf_only`). 배포 즉시 기존
  문서도 XXXXXX 감지가 살아난다는 장점은 있지만, 마이그레이션이 다른 모델(PhotoStepS*Cd)을
  조회해 값을 계산하는 로직을 떠안아 더 무겁고 위험하다고 판단해 채택하지 않았다.
- **영향 파일**: `backend/api/layer_drift.py`.
- **검증**: CLAUDE.md §1-1 절차(sqlite, 원격 세션)로 `manage.py test api verify_layer_drift_extra`
  — **555건 전부 통과**(기존 542건 + 재현 테스트 13건, 회귀 없음). 재현 테스트는 프로젝트 밖
  (`$SP/stubs/verify_layer_drift_extra.py`)에 4건 추가 — ① 스냅샷 없음 + 마스터 DB에 XXXXXX
  행 존재 → drift 감지 안 됨(이번 수정의 핵심) ② `recompute_document()`로도 배지가 안 뜨는지
  ③ 캡처는 했지만 당시 0건이었던 경우(`'[]'`)는 "한 번도 캡처 안 됨"과 구분되어 이후 행이
  생기면 정상적으로 '추가'로 감지되는지(대조군) ④ 재상신으로 스냅샷이 캡처된 뒤부터는 정상
  비교가 시작되는지 — 실행 출력까지 확인, 전부 통과.
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [이 기능 배포 전부터 결재 진행중이던(또는 `extra_layer_snapshot`이 빈 문자열인) 문서를
     결재 현황 목록에서 확인] → [XXXXXX 관련 변경이 실제로는 없는데도 배지가 떠 있었다면,
     배포 후 다음 스케줄러 주기(최대 10분) 뒤 새로고침 시 배지가 사라지는지 확인.]
  2. [같은 문서를 상신(재상신)한 뒤, Django shell 등으로 그 문서가 참조하는 `PhotoStepS{N}Cd`
     값을 바꿔둔다] → [스케줄러 주기 후 배지가 다시 정상적으로(이번엔 진짜 변경이므로) 뜨는지
     확인 — 수정이 "XXXXXX 비교를 영구히 끈 것"이 아니라 "캡처 전까지만 건너뛴 것"임을 확인.]

### 기능 개선 (2026-09-18 — '변경 감지'에서 Only MAP·MAP 삭제 요청서 제외)

- **요청**: `layer_drift`(변경 감지) 기능이 요청 목적 `Only MAP`·`MAP 삭제` 문서는 검토하지
  않도록 한다.
- **배경**: 이 두 목적은 프론트가 J-layer/O-layer 표를 강제로 비우지만(작성 화면에 그 표 자체가
  없다 — `applyMapOnlyScope`) `line`/`process_id`는 그대로 유지된다. 그런데 XXXXXX(CD) 비교는
  저장된 표가 아니라 `line`/`process_id`만으로 마스터 DB를 조회하므로, 이 두 목적 문서에서도
  XXXXXX 구분만으로 '변경 감지' 배지가 뜰 수 있었다 — 애초에 P/J/O/E 검토 단계 자체가 없는
  문서에 검토용 배지가 뜨는 것은 의미가 없다.
- **수정**(`backend/api/layer_drift.py` `compute_document_layer_drift()`): 함수 맨 앞에
  `document.is_only_map()` / `document.is_map_delete_edit()` 가드를 추가해, 두 목적이면
  line/process 조회·비교 자체를 하지 않고 곧바로 빈 diff(jayer/oayer/extra 모두 없음)를
  반환한다. `recompute_all_in_progress()`/`recompute_document()` 양쪽 호출부가 모두 이 함수를
  거치므로 한 곳만 고치면 된다.
- **기존에 이미 잘못 캐시된 배지는 별도 조치 불필요**: `recompute_all_in_progress()`(스케줄러
  10분 주기)가 매번 다시 계산해 `bulk_update`로 캐시를 덮어쓰므로, 배포 후 다음 주기에 이 두
  목적 문서의 `layer_drift_detected`가 자동으로 `False`로 정정된다(이전 XXXXXX 오탐 수정 때와
  동일한 자연 치유 방식 — 별도 데이터 마이그레이션 없음).
- **영향 파일**: `backend/api/layer_drift.py`, `backend/api/tests.py`.
- **검증**: CLAUDE.md §1-1 절차(sqlite, 원격 세션)로 `manage.py test api` — **546건 전부 통과**
  (회귀 없음). `backend/api/tests.py`에 `LayerDriftPurposeExclusionTest`(4건, 프로젝트 테스트에
  영구 포함) 신규 추가 — ① `Only MAP` 문서는 XXXXXX 마스터 DB가 스냅샷과 달라도 감지 안 됨
  ② `MAP 삭제`도 동일 ③ 대조군(일반 목적 문서)은 그대로 감지됨(이번 변경이 전체를 막은 게
  아님을 확인) ④ `recompute_all_in_progress()` 재계산 시 `Only MAP` 문서의 기존 스테일 배지가
  자동으로 꺼지는지 — 실행 출력까지 확인, 전부 통과.
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [요청 목적 `Only MAP`(또는 `MAP 삭제`)으로 상신된 결재 진행중 문서 하나를 골라, Django
     shell 등으로 그 문서가 참조하는 `PhotoStepS{N}Cd`(또는 `_Ov`/PMAINF) 값을 실제로 바꿔둔다]
     → [스케줄러가 돌거나 `layer_drift.recompute_all_in_progress()`를 수동 호출] → [결재 현황
     목록에서 그 문서 행에 "변경 감지" 배지가 뜨지 않는지 확인 — 마스터 DB 값이 달라졌음에도
     계속 배지가 없어야 정상.]
  2. [같은 문서의 상세보기(결재상세)에서도 배지가 뜨지 않는지 확인.]
  3. [일반 목적 문서 하나를 골라 동일하게 마스터 DB 값을 바꾼 뒤] → [스케줄러 재계산 후 배지가
     정상적으로 뜨는지 확인 — 이번 변경이 Only MAP·MAP 삭제 두 목적에만 한정됨을 함께 확인.]
- **발견했지만 이번 작업 범위 밖으로 남긴 사항**: 회귀 테스트 작성 중, `layer_drift.py`의
  `JOB_FILE_MODEL_MAP`/`OVL_MODEL_MAP`/`EXTRA_MODEL_MAP`(및 `views.py`의
  `form_options_bb_external`/`form_options_layer_ids` 로컬 `model_map`)이 라인 키를
  `'line1'`/`'line3'`/`'line4'`/`'line5'`(영문)로 정의하는 반면, 프론트(`OPTION_LINE`)·`Line`
  마스터(`seed_lines.py`)·나머지 라인 조회(`api_processproduct` 등)는 전부 한글(`'라인1'` 등)을
  쓴다는 점을 확인했다 — 실제 운영 데이터로는 이 다섯 API(J-layer/O-layer/XXXXXX 자동채움,
  Backbone 외부데이터, Layer ID 목록, 그리고 '변경 감지' 자체)가 라인1/3/4/5에서 항상 빈 결과만
  낼 가능성이 있다. 이번 작업과 무관한 별도 버그 가능성이라 손대지 않았다(사용자 확인 대기 —
  본 채팅 로그의 발견 보고 참고).

### 기능 개선 (2026-09-18 — '변경 감지'에 수동 입력(loaded=false) 행도 비교 대상 포함)

- **요청**: 변경 감지 비교에서 사용자가 수동으로 입력한 J-layer/O-layer 행(`loaded=false`)은
  비교하지 않던 것을, 이것도 비교 대상에 넣어달라는 요청.
- **배경**: `compute_document_layer_drift()`가 저장된 행을 `saved_by_seq`에 넣기 전에
  `_is_loaded(row)`(`bool(row.get('loaded')) or bool((row.get('updated') or '').strip())`)로
  걸러, 자동채움 행만 비교 대상으로 삼고 수동 입력 행은 애초에 비교 자체가 되지 않았다.
- **수정**(`backend/api/layer_drift.py`): `jayer_saved`/`oayer_saved`를 만들 때 걸던
  `_is_loaded()` 필터를 제거해 저장된 행 전체(자동채움 + 수동입력)를 비교 대상으로 삼는다.
  더 이상 쓰이지 않는 `_is_loaded()` 헬퍼는 삭제하고, `_diff_rows()`의 "저장된 행(loaded=true
  만)" docstring 문구도 "저장된 행 전체(자동채움 + 수동입력)"로 고쳤다.
- **동작 변화(사용자에게 미리 안내하고 진행)**: 수동 입력 행의 stepseq(`sp`)가 현재 마스터
  DB에 아예 없는 값이면(자동채움 없이 임의로 STEP을 적어넣은 경우), 그 행은 마스터 DB와 절대
  매칭되지 않으므로 사용자가 값을 고치거나 행을 지우기 전까지 매 스케줄러 주기마다 계속
  '삭제'로 표시된다 — 이번 요청의 자연스러운 결과로 판단해 별도 예외 처리는 하지 않았다.
- **영향 파일**: `backend/api/layer_drift.py`, `backend/api/tests.py`.
- **검증**: CLAUDE.md §1-1 절차(sqlite, 원격 세션)로 `manage.py test api` — **550건 전부 통과**
  (회귀 없음). `backend/api/tests.py`에 `LayerDriftManualRowInclusionTest`(4건, 프로젝트
  테스트에 영구 포함) 신규 추가 — ① 마스터 DB에 없는 stepseq를 수동 입력하면 '삭제'로 잡히는지
  ② 마스터 DB에 있는 stepseq인데 내용이 다르면 값 변경(삭제+추가 쌍)으로 잡히는지 ③ 내용까지
  완전히 같으면 변경 없음으로 처리되는지 ④ 같은 문서에 자동채움 행이 섞여 있어도 기존처럼
  계속 감지되는지(회귀 확인) — 실행 출력까지 확인, 전부 통과.
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [요청서 작성 화면에서 J-layer 또는 O-layer 표에 자동채움 버튼을 쓰지 않고 STEP/내용/
     Recipe ID/Layer 값을 직접 입력해 행을 하나 추가한 뒤 상신] → [스케줄러 재계산 후(또는
     `layer_drift.recompute_all_in_progress()` 수동 호출) 결재 현황 목록에서 그 문서에 "변경
     감지" 배지가 뜨는지 확인 — 이전에는 수동 입력 행이라 배지가 뜨지 않았지만, 이제는 마스터
     DB에 같은 STEP이 없으므로 '삭제'로 잡혀 배지가 떠야 정상.]
  2. [배지 클릭 → 모달에서 그 수동 입력 행이 "삭제" 항목으로 표시되는지 확인.]
  3. [자동채움으로 채운 행이 있는 문서는 이번 변경 이후에도 기존과 동일하게 마스터 DB 값이
     바뀌면 정상적으로 감지되는지(회귀 없음) 함께 확인.]

### 기능 개선 (2026-09-18 — '변경 감지'에서 ADI CD 변경은 XXXXXX만 비교)

- **요청**: ADI CD 변경 요청서도 Only MAP·MAP 삭제처럼 J-layer/O-layer 표를 채우지 않는다.
  이 경우 XXXXXX(CD)만 비교해서 배지·모달에 보여지도록 해달라는 요청. 추가로 J/O를 채우지
  않는 다른 요청 목적이 더 있는지도 함께 조사해달라는 요청.
- **조사 결과**: 프론트가 J-layer/O-layer 표를 강제로 비우는 요청 목적은
  `RequestPage/index.tsx`의 `applyMapOnlyScope` 호출 조건(`target === ONLY_MAP_PURPOSE ||
  MAP_DELETE_EDIT_PURPOSE || ADI_CD_CHANGE_PURPOSE`) 기준 정확히 3가지뿐임을 확인했다 —
  `Only MAP`, `MAP 삭제`, `ADI CD 변경`. 이 중 `Only MAP`·`MAP 삭제`는 이전 작업에서 이미
  전체 제외(XXXXXX 포함 검토 자체를 하지 않음) 처리돼 있어, 이번에 새로 다룰 대상은
  `ADI CD 변경` 하나였다 — 사용자에게 확인해 두 목적은 기존(전체 제외) 그대로 유지하고
  `ADI CD 변경`만 "XXXXXX만 비교"로 새로 적용하기로 결정.
- **수정**(`backend/api/layer_drift.py` `compute_document_layer_drift()`): `document.is_adi_cd_change()`
  가 참이면 `get_job_file_layer_rows()`/`get_ovl_layer_rows()` 조회와 jayer/oayer 비교를
  건너뛰고 빈 diff를 채우되, extra(XXXXXX)는 line/process_id 기준으로 기존과 동일하게
  계산·비교한다. `Only MAP`·`MAP 삭제` 분기(함수 맨 앞, 전체 제외)는 그대로 두었다 — 이 두
  분기가 먼저 걸리므로 `is_adi_cd_change()` 분기와 서로 겹치지 않는다.
- **프론트엔드 변경 없음**: 배지 노출(`isLayerDriftVisible`, `frontend/src/utils/approvalTable.ts`)과
  diff 모달의 탭별 표시가 이미 `layer_drift_detected`·그룹별 데이터 유무만으로 동작하고
  요청 목적을 따로 분기하지 않는다 — 빈 그룹인 탭은 이미 "변경 없음" 문구만 보여주므로,
  백엔드만 고쳐도 ADI CD 변경 문서에 XXXXXX 탭만 자연스럽게 채워진다(코드 확인 완료, 별도
  수정 불필요).
- **영향 파일**: `backend/api/layer_drift.py`, `backend/api/tests.py`.
- **검증**: CLAUDE.md §1-1 절차(sqlite, 원격 세션)로 `manage.py test api` — **553건 전부 통과**
  (회귀 없음). `backend/api/tests.py`에 `LayerDriftAdiCdChangeScopeTest`(3건, 프로젝트 테스트에
  영구 포함) 신규 추가 — ① ADI CD 변경 문서는 jayer 표에 자동채움 행이 남아 있어도 jayer/oayer는
  항상 빈 diff이고 XXXXXX만 감지되는지 ② (회귀 확인) `Only MAP`·`MAP 삭제`는 이번 변경과
  무관하게 XXXXXX 포함 전부 빈 diff로 남는지 ③ (회귀 확인) 일반 목적 문서는 jayer 비교가
  정상 동작하는지 — 실행 출력까지 확인, 전부 통과.
- **수동 검증 시나리오** (원격 세션이라 브라우저 확인은 못 했다 — 아래가 검증의 핵심):
  1. [요청 목적 `ADI CD 변경`으로 상신된 결재 진행중 문서 하나를 골라, Django shell 등으로 그
     문서가 참조하는 `PhotoStepS{N}Cd` 값을 바꿔둔다] → [스케줄러 재계산 후(또는
     `layer_drift.recompute_all_in_progress()` 수동 호출) 결재 현황 목록에서 그 문서에 "변경
     감지" 배지가 뜨는지 확인.]
  2. [배지 클릭 → 모달에서 "XXXXXX" 탭에만 변경 내용이 보이고, "J-layer"/"O-layer" 탭은 "변경
     없음"으로 보이는지 확인 — J-layer/O-layer는 애초에 표 자체가 비어 있어 비교되지 않는다.]
  3. [같은 문서가 참조하는 `PhotoStepS{N}`(PMAINF, J-layer 원본)을 바꿔도 배지·모달의
     J-layer 탭에는 아무 변화가 없는지 확인 — ADI CD 변경은 J-layer를 아예 비교하지 않음을
     재확인.]
  4. [대조군으로 `Only MAP`·`MAP 삭제` 문서에 동일하게 마스터 DB 값을 바꿔도 배지 자체가 뜨지
     않는지 확인 — 이번 변경이 두 목적의 기존(전체 제외) 동작에 영향을 주지 않았음을 확인.]

### 기능 개선 (2026-09-18 — 의뢰 상세 Oayer에도 '변경 감지' 배지 노출 + 배지 모달 드래그 이동)

- **요청**: 의뢰 상세(`PagedDetailView`)에서 '변경 감지' 배지가 J-layer 영역에만 보이던 것을
  O-layer 영역에도 보이도록 하고, 배지 클릭 시 뜨는 모달을 자유롭게 드래그해 옮길 수 있게
  해달라는 요청.
- **수정 1 — Oayer 배지 노출**(`frontend/src/components/PagedDetailView.tsx`): O-layer 페이지
  헤더(제목/건수/export 버튼) 바로 아래에 J-layer와 동일한 배지 마크업(`doc.layer_drift_detected
  && onOpenLayerDrift`, 같은 className·문구·onClick)을 추가했다. 새 prop 없이 기존
  `onOpenLayerDrift`(호출부인 `ApprovalPage`가 이미 넘겨주던 콜백)를 그대로 재사용해, 배지 노출
  조건·클릭 동작이 J-layer와 완전히 동일하다.
- **수정 2 — 모달 드래그 이동**(`frontend/src/components/Modal.tsx`): 공용 `Modal` 컴포넌트에
  `draggable?: boolean`(기본 false) prop을 추가했다. `true`면 `.modal-header`에 `onMouseDown`을
  걸어 드래그 시작점을 기록하고, `window`의 `mousemove`/`mouseup`으로 이동량을 계산해
  `.modal`에 `transform: translate(x, y)`를 입힌다. 헤더 안 버튼(전체화면·닫기) 클릭은
  `closest('button')` 판정으로 드래그 시작에서 제외했고, 전체화면 상태에서는 드래그를 아예
  비활성화했다(화면을 꽉 채운 상태라 이동이 의미 없음). 기본값이 `false`라 이 prop을 넘기지
  않는 기존 모든 `Modal` 사용처는 동작 변화가 없다.
- **수정 3 — 적용 범위**(`frontend/src/pages/ApprovalPage.tsx`): '변경 감지' 배지 클릭 시 뜨는
  모달(`layerDriftDoc` Modal) 하나에만 `draggable`을 넘겼다. 다른 모달(상세보기·철회·결재 등)은
  그대로 고정된 채 유지된다.
- **영향 파일**: `frontend/src/components/PagedDetailView.tsx`,
  `frontend/src/components/Modal.tsx`, `frontend/src/pages/ApprovalPage.tsx`.
- **검증**: `cd frontend && npx tsc --noEmit` — 신규 에러 0(기존 4건 — `Set` es5 순회 3건 +
  `GuidePage.tsx` i18n strict 키 1건 — 과 동일, 이번 변경 파일과 무관). `CI=true npx
  react-scripts test --watchAll=false` — 11 suites / **294건 전부 통과**(1회차에
  `adiCdUnregisteredAndVs.test.tsx`에서 jsdom `scrollTo` 관련 플레이키 실패가 1건 있었으나
  재실행 시 전부 통과 — 이번 변경 파일과 무관). 이번 변경에 대한 신규 자동 테스트는 추가하지
  않았다(순수 UI 동작이라 기존 회귀 테스트로 커버되지 않고, 드래그·배지 노출 여부는 아래 수동
  시나리오가 검증의 핵심).
- **수동 검증 시나리오** (원격 세션이라 브라우저로 직접 확인하지 못했다 — 아래가 검증의 핵심):
  1. [변경 감지가 감지된 문서를 결재 현황 또는 이력조회에서 열어 상세보기 진입] → [J-layer
     탭으로 이동 → 기존처럼 Validation System 줄 옆에 "변경 감지" 배지가 보이는지 확인] →
     [O-layer 탭으로 이동 → 제목/건수/export 버튼 줄 바로 아래에도 동일한 "변경 감지" 배지가
     보이는지 확인.]
  2. [O-layer 탭의 배지를 클릭 → J-layer 탭에서 클릭했을 때와 같은 diff 모달이 뜨는지, 탭
     구성(J-layer/O-layer/XXXXXX)과 내용이 동일한지 확인.]
  3. [모달이 뜬 상태에서 제목이 적힌 헤더 부분을 마우스로 누른 채 끌어보기] → [모달 박스 전체가
     마우스를 따라 자유롭게 이동하는지 확인 → 마우스를 놓으면 그 위치에 멈추는지 확인.]
  4. [헤더의 "⛶ 전체화면"·"✕ 닫기" 버튼을 클릭] → [버튼 클릭이 드래그로 오인되지 않고 정상
     동작(전체화면 전환/모달 닫기)하는지 확인.]
  5. [전체화면으로 전환한 상태에서 헤더를 눌러 끌어보기] → [화면을 꽉 채운 상태라 이동하지
     않는지(의도된 동작) 확인 → 전체화면 해제 후 다시 끌면 정상적으로 이동하는지 확인.]
  6. [이 모달이 아닌 다른 모달(예: 상세보기 모달, 철회 확인 모달)을 열어 헤더를 끌어보기] →
     [이번 변경 대상이 아니므로 움직이지 않는지(기존 그대로) 확인 — 다른 모달까지 드래그되면
     회귀.]

### 기능 추가 (2026-10-01 — '변경 감지' 자동 반려: stepseq·recipeid·layerid 변경 시 의뢰서를 자동 반려)

- **요청**: 결재 진행 중인 의뢰서에서 마스터 DB(`PhotoStepS*`)와 비교해 `stepseq`·`recipeid`·`layerid`
  가 달라지면 배지만 띄우지 않고 **자동으로 반려**한다. 반려는 기존 반려와 같은 경로라 **반려 메일**과
  **이력 조회 '반려' 탭**에도 그대로 남는다.
- **구현 위치**: `backend/api/layer_drift.py` (`_critical_changes` / `auto_reject_document` /
  `auto_reject_if_confirmed`), `recompute_all_in_progress()`(스케줄러 10분 주기)가 호출한다.
- **자동 반려 대상 변경** (`_critical_changes`): ① stepseq 행 **삭제** ② stepseq 행 **신규 추가**
  ③ 같은 stepseq 의 **recipeid·layerid 값 변경**. `descript`(설명)만 바뀐 경우는 **배지만 뜨고 반려하지
  않는다**. J-layer / O-layer / XXXXXX 세 구분 모두 대상이며, **수동 입력 행(`loaded=false`)도 비교
  대상**이라 마스터에 없는 stepseq 를 직접 적어 넣은 문서는 반려된다.
- **같은 변경이 2번 연속 감지돼야 반려** (일시적 동기화 오류 오탐 방지): 직전 주기에 캐시된
  `layer_drift_detail` 의 자동 반려 대상 변경과 이번 주기 결과가 **완전히 같을 때만** 반려한다. 첫 주기에는
  배지만 뜨고(최대 약 10분 뒤) 다음 주기에 반려된다. 변경 내용이 달라지면 다시 처음부터 센다.
  (`reset_document_drift` 가 재상신 시점에 캐시를 비우므로 재상신 직후에도 처음부터 센다.)
- **상태별 처리**: `under_review` · `pause`(중단) 문서는 자동 반려한다. 중단 문서는 확정(`confirmed`)된
  중단 요청도 `cancelled` 로 닫는다(재상신 후 새 중단 요청이 막히지 않도록). **철회 확인 대기 중**
  (`WithdrawRequest.state='requested'`)인 문서는 결재가 동결되므로 **배지만** 띄우고, **철회가
  취소(`cancel-withdraw`)되는 순간** 바로 재판정해(`auto_reject_if_confirmed`) 같은 변경이 직전 주기에도
  감지돼 있었다면 즉시 반려한다. 철회 요청이 **거부**(`reject-withdraw`)돼 동결이 풀린 경우는 즉시 판정하지
  않고 다음 스케줄러 주기에 판정한다.
- **반려 처리 방식** (`auto_reject_document`): 문서 행을 잠근 뒤 현재 회차의 **가장 앞선 대기(pending) 단계
  1개**를 `rejected` 로 표시한다(변경된 레이어와 단계를 맞추지 않는다). 단계 의견은
  `[자동반려] 마스터 DB 변경 감지: J-layer STEP 10 recipeid A→B, layerid X→Y; …`(최대 5건, 초과는 `외 N건`)
  이고, 이후 `status='rejected'` → 반려 이력(`RejectionSnapshot`, 반려자 = `system` / `시스템(자동반려)`)
  → 반려 메일 순으로 기존 `reject_step` 과 동일하게 진행한다.
- **재상신**: 작성자가 반려된 문서를 수정해 재상신하는 흐름은 그대로다. J/O-layer 표를 최신 마스터 값으로
  다시 채우지 않고 재상신하면 **다음 주기들에서 같은 사유로 다시 반려**된다(의도된 동작).
- **반려 이력에도 '변경 감지' 뱃지와 변경 내용을 남긴다 (2026-10-02)**: 자동 반려로 쌓인 `RejectionSnapshot` 은
  `layer_drift_detected=True` + 반려 시점의 diff(`layer_drift_detail`, JSON — 문서에 캐시돼 있던 diff 에
  `checked_at` 을 더한 것)를 함께 적재한다(`create_from_reject(..., layer_drift_detected=True)`, 마이그레이션
  `0048`). 이력 조회 '반려' 탭 **목록의 제목 옆**에 결재 현황과 같은 '변경 감지' 배지가 뜨고, **클릭하면
  반려 시점에 무엇이 바뀌어 반려됐는지**(J-layer / O-layer / XXXXXX 별 삭제·추가 행 표)가 모달로 열린다.
  - API: `GET /api/rejection-snapshots/` 응답의 `layer_drift`(`{detected, checked_at, jayer, oayer, extra}`,
    `GET /documents/{id}/layer-drift/` 와 같은 모양, 자동 반려 이력이 아니면 `null`) — 추가 호출 없이 모달을 연다.
  - 이력의 diff 는 **반려 시점 복사본**이라 재상신으로 원본 문서의 감지값이 초기화돼도 그대로 남는다.
  - 모달은 `components/LayerDriftModal.tsx` 공용 컴포넌트(결재 현황과 이력 조회가 함께 사용 — 결재 현황 동작은 동일).
  - 사람이 누른 반려(`reject-step`/`peer-reject`)는 배지가 없다. 이력 상세 모달(J/O-ayer 정보)에는 배지를 두지 않는다.
  반려 사유는 결재 경로 탭의 단계 의견과 이력 조회 반려 탭에 그대로 보인다.
- **테스트**: `backend/api/tests.py` `LayerDriftAutoRejectTest`(15건, 자동 반려 스냅샷의 뱃지 플래그 검증 포함).
- **수동 검증 시나리오** (개발환경 — 스케줄러 `run_scheduler` 가 떠 있거나 Django shell 에서
  `layer_drift.recompute_all_in_progress()` 를 직접 2번 호출):
  1. [결재 진행 중(`under_review`) 의뢰서를 하나 만들고 J-layer 표를 자동 채움 → 마스터 DB `api_photosteps{N}`
     에서 그 `processid`/`stepseq` 행의 `recipeid` 또는 `layerid` 를 바꾼다] → [결재 현황 목록 '목적' 칸에
     "변경 감지" 배지가 뜨고 문서는 아직 결재 중]
  2. [10분 뒤(또는 `recompute_all_in_progress()` 한 번 더)] → [기대 결과: 문서가 결재 현황 진행중 목록에서 빠져 '반려' 필터로 이동하고, 이력 조회
     '반려' 탭에 행이 생긴다. 상세 → 결재 경로 탭에서 반려 단계 의견이 `[자동반려] 마스터 DB 변경 감지: …`]
  3. [메일함(개발은 `MAIL_REDIRECT_TO` 주소)] → [기대 결과: 제목 `[반려] [자동반려] {제목}`, 본문에 "마스터 DB
     변경이 감지되어 의뢰서가 자동 반려되었습니다" 문구와 결재 경로 카드의 반려 사유]
  3-1. [이력 조회 → '반려' 탭 → 위에서 자동 반려된 행] → [기대 결과: 제목 옆에 빨간 '변경 감지' 배지가 보인다.
     사람이 반려한 행에는 배지가 없다]
  3-2. [그 배지 클릭] → [기대 결과: '레이어 정보 변경 감지' 모달이 열리고 변경이 있는 탭(J-layer 등)에 삭제/추가 행
     (바꾼 recipeid·layerid 의 옛 값/새 값)이 보인다. 이후 작성자가 재상신해 결재 현황의 배지가 사라져도 이 모달의
     내용은 그대로다]
  4. [같은 방식으로 `descript` 만 바꿔 본다] → [기대 결과: 배지만 뜨고 몇 주기가 지나도 반려되지 않는다]
  5. [결재 중 문서에서 작성자가 '철회 요청' → 변경 감지가 2주기 이상 유지된 뒤 '철회 요청 취소' 클릭] →
     [기대 결과: 철회 중에는 반려되지 않다가, 취소 직후 문서가 곧바로 반려된다]

### 기능 개선 (2026-10-02 — '변경 감지' 자동 반려에서 P·J·O 합의 완료 문서는 배지만)

- **요청**: P·J·O 가 합의를 완료한 요청서는 마스터 DB 변경이 감지돼도 자동 반려하지 않고 '변경 감지'
  배지만 띄운다.
- **규칙** (`layer_drift.is_pjo_agreed`): **현재 회차(최신 `round`)** 의 `P`·`PV`·`Q`·`QV`(2026-12-28)·`J`·`O` 단계가 **하나
  이상 있고 전부 `approved`** 이면 합의 완료다. 문서에 없는 단계(예: ADI CD 변경의 O)는 비교에서 빠지고,
  `E`/`EV`/`R`/`RV`/`RA`/`PL`/`SA` 는 보지 않는다. 변경이 어느 레이어(J/O/XXXXXX)인지와 무관하게 같은
  기준을 쓴다. 이전 회차의 합의는 무시한다.
- **적용 위치**: `auto_reject_document()` 안(문서 행 잠금 후)에서 건너뛴다 — 스케줄러
  (`recompute_all_in_progress`)와 철회 취소(`auto_reject_if_confirmed`) 두 경로가 모두 이 함수를 거치므로
  한곳에서 처리되고, 판정 시점의 최신 단계 상태를 본다. 배지(`layer_drift_detected`/`detail`) 계산·저장은
  그대로라 배지는 계속 뜬다. 합의 완료 전(P·J·O 중 하나라도 대기)에는 기존대로 자동 반려한다.
- **프론트·i18n·모델·마이그레이션 변경 없음.**
- **영향 파일**: `backend/api/layer_drift.py`, `backend/api/tests.py`.
- **테스트**: `LayerDriftAutoRejectTest` 에 6건 추가(전원 합의 → 배지만 / PV 대기 → 반려 / 일부 합의 → 반려 /
  O 없음·E 대기 → 배지만 / 이전 회차 합의 무시 / 철회 취소 경로). 구현을 되돌리면 "배지만" 3건이 실패함을
  확인했다.
- **수동 검증 시나리오** (개발환경 — `run_scheduler` 가동 또는 Django shell 에서
  `layer_drift.recompute_all_in_progress()` 2번 호출):
  1. [결재 중 의뢰서를 만들어 P·J·O 담당자가 모두 합의하게 한다(R 은 대기) → 마스터 DB `api_photosteps{N}` 에서
     그 `processid`/`stepseq` 행의 `recipeid` 또는 `layerid` 를 바꾼다] → [결재 현황 목록 '목적' 칸에 "변경
     감지" 배지가 뜬다]
  2. [10분 뒤(또는 `recompute_all_in_progress()` 를 2번 이상 더 호출)] → [기대 결과: 문서가 계속 결재 현황에
     남아 있고 이력 조회 '반려' 탭에 행이 생기지 않는다. 실패 신호: 반려 탭에 `[자동반려]` 행 생성]
  3. [같은 방식으로 P·J·O 중 하나(예: O)만 합의하지 않은 문서로 반복] → [기대 결과: 기존대로 2주기 뒤 자동
     반려]

### 기능 개선 (2026-10-04 — 결재 현황: '변경 감지' 자동 반려 문서는 반려 후에도 배지 유지)

- **요청**: 변경 감지로 자동 반려된 의뢰서는 결재 현황에서 반려 상태가 돼도 '변경 감지' 배지가 남아 있어야
  한다 — 왜 반려됐는지 알 수 있도록. 종전에는 이력 조회 '반려' 탭에만 배지가 남고, 결재 현황은
  `isLayerDriftVisible` 이 진행중 상태(`submitted`/`under_review`/`pause`)만 통과시켜 반려 즉시 배지가 사라졌다.
- **판정 — `layer_drift_auto_rejected`** (읽기 전용, `serializers.is_layer_drift_auto_rejected`):
  `status='rejected'` + `layer_drift_detected=True` + **최신 회차의 반려 단계 의견이 `[자동반려]`
  (`mailer.AUTO_REJECT_COMMENT_PREFIX`)로 시작**하면 `true`. 목록(`RequestDocumentListSerializer`)·상세
  (`RequestDocumentSerializer`) 응답 모두에 싣는다. 이미 prefetch 된 `approval_steps` 만 읽으므로 추가 쿼리·
  마이그레이션이 없다.
  - 감지 중이던 문서라도 **사람이 누른 반려**는 `false` — 배지가 뜨지 않는다.
  - 반려 이력 스냅샷 플래그가 아니라 단계 의견으로 판정하는 이유: 이력 행은 삭제할 수 있어(`RejectionSnapshotViewSet`
    Destroy) 지워지면 배지도 사라지기 때문이다.
  - **재상신**하면 `reset_document_drift` 가 감지값을 초기화하므로 `false` 가 돼 배지가 사라진다(이력 조회 쪽 배지는 그대로).
- **모달 내용**: 배지 클릭 시 종전과 같은 `GET /documents/{id}/layer-drift/` 를 부른다. 스케줄러는 진행중 문서만
  다시 계산하고 반려 문서의 `layer_drift_detail` 은 재상신 전까지 바뀌지 않으므로, **반려 시점의 diff**(이력 조회
  반려 탭 모달과 같은 내용)가 보인다.
- **프론트**: `utils/approvalTable.ts` `isLayerDriftVisible` = (진행중 + 감지) **또는** `layer_drift_auto_rejected`.
  결재 현황 목록 '목적' 칸 배지, 상세보기 배지, 요청 목적 필터의 '변경 감지' 옵션이 모두 이 함수를 쓰므로 함께
  적용된다(필터에 자동 반려 문서도 걸린다). 타입 `RequestDocument.layer_drift_auto_rejected?` 추가. i18n 변경 없음.
- **영향 파일**: `backend/api/serializers.py`, `backend/api/tests.py`, `frontend/src/types/index.ts`,
  `frontend/src/utils/approvalTable.ts`, `frontend/src/utils/approvalTable.test.ts`.
- **테스트**: `LayerDriftAutoRejectTest` 에 3건(자동 반려 → 목록·상세 `true`, 반려 후 다음 주기에도 유지 /
  감지 중 사람 반려 → `false` / 재상신 초기화 → `false`), `approvalTable.test.ts` `isLayerDriftVisible` 4건.
- **수동 검증 시나리오** (개발환경 — `run_scheduler` 가동 또는 Django shell 에서
  `layer_drift.recompute_all_in_progress()` 2번 호출):
  1. [결재 중(`under_review`, P·J·O 미합의) 의뢰서의 J-layer 를 자동 채움 → 마스터 DB `api_photosteps{N}` 에서 그
     `processid`/`stepseq` 행의 `recipeid` 를 바꾼다 → 2주기 경과] → [결재 현황 → 상태 필터 '반려'] →
     [기대 결과: 그 문서 행 '목적' 칸에 빨간 '변경 감지' 배지가 보인다. 실패 신호: 배지 없음]
  2. [그 배지 클릭] → [기대 결과: '레이어 정보 변경 감지' 모달에 바꾼 recipeid 의 옛 값(삭제)/새 값(추가) 행]
  3. [행 클릭 → 상세보기] → [기대 결과: 상세 화면에도 '변경 감지' 배지가 있고 클릭 시 같은 모달]
  4. [요청 목적 필터에서 '변경 감지'만 체크] → [기대 결과: 자동 반려 문서도 목록에 남는다]
  5. [변경 감지 배지가 떠 있는(1주기만 지난) 다른 문서를 R 담당자로 로그인해 직접 반려] → [결재 현황 '반려'] →
     [기대 결과: 그 문서에는 배지가 없다]
  6. [1번 문서를 작성자로 수정 후 재상신] → [기대 결과: 결재 현황 배지가 사라진다. 이력 조회 '반려' 탭의 해당 행
     배지는 그대로]

### 기능 개선 (2026-10-04 — '변경 감지' 자동 반려는 3구역에서만, 1·2구역은 배지만)

- **요청**: 변경 감지로 인한 자동 반려는 3구역에서만 진행한다. 1구역·2구역에서는 '변경 감지' 배지만 뜨고,
  3구역에 들어가면 자동 반려된다.
- **판정 — `layer_drift.is_in_zone3`**: **현재 회차(최신 `round`)** 에 3구역 단계(`ZONE3_AGENTS` =
  `P`/`PV`/`Q`/`QV`/`J`/`O`/`E`/`EV`/`RA`)가 하나라도 생성돼 있으면 3구역 진입. 결재 단계는 구역이 열릴 때 생성되므로
  (`views._open_stage_after_pl` 등) 존재 여부로 판정한다. 'MAP 삭제'의 R/RV 는 3구역 소속이지만 P·J·O 와 함께
  열리므로 목록에 넣지 않아도 결과가 같다(일반 경로의 R/RV 는 2구역이라 넣으면 안 된다).

  | 문서 유형 | 1·2구역(배지만) | 3구역 진입 시점(자동 반려 대상) |
  |---|---|---|
  | 일반 | PL·SA 검토 / R·RV 결재 중 | R(+RV) 합의 → P/PV·J·O·E/EV·RA 생성(Q 는 P 완료 후, 2026-12-28) |
  | 일반(R 생략 재상신) | PL·SA 검토 중 | PL 전원 합의 직후 |
  | ADI CD 변경 (XXXXXX 만 비교) | PL·SA 검토 중 | PL·SA 합의 → P·J 병렬 생성 |
  | Only MAP · MAP 삭제 | **변경 감지 대상 아님** — 모든 구역에서 배지·자동 반려 없음 | — |

  Only MAP · MAP 삭제 제외는 이번 변경이 아니라 기존(2026-09) `compute_document_layer_drift` 분기
  (`is_only_map() or is_map_delete_edit()` → 빈 diff)에 의한 것이다. 2026-10-04 정정: 이 절 최초 작성 시 두 유형도
  3구역에서 반려된다고 잘못 적었다 — 실제 실행(3구역까지 진행 + 마스터 변경 + 3주기)으로 반려·배지 모두 없음을 확인했다.

- **적용 위치**: `auto_reject_document()` 안(문서 행 잠금 후, 철회 대기 판정 다음)에서 건너뛴다 — 스케줄러
  (`recompute_all_in_progress`)와 철회 취소(`auto_reject_if_confirmed`) 두 경로가 모두 거친다. 배지
  (`layer_drift_detected`/`detail`) 계산·저장은 그대로라 1·2구역에서도 배지는 계속 뜨고 갱신된다.
- **3구역 진입 직후 반려 시점**: '2번 연속 감지' 기준 캐시는 1·2구역에서도 매 주기 갱신되므로, 1·2구역에서
  이미 감지되던 같은 변경은 **3구역이 열린 뒤 첫 스케줄러 주기(최대 약 10분)** 에 반려된다. 3구역 진입 순간
  즉시 판정하지는 않는다. 반려 단계는 기존 규칙대로 현재 회차의 가장 앞선 대기 단계 = 3구역 단계 중 하나다.
- **기존 규칙 유지**: P·J·O 전원 합의 → 배지만 / 철회 확인 대기 → 배지만 / `descript` 만 변경 → 배지만.
- **프론트·i18n·모델·마이그레이션 변경 없음.**
- **영향 파일**: `backend/api/layer_drift.py`, `backend/api/tests.py`.
- **테스트**: `LayerDriftAutoRejectTest` 픽스처 `_doc(zone=3)` 기본값을 3구역(PL·R 합의 + RA 대기)으로 옮기고
  8건 추가(1구역 PL 대기 → 배지만 / 1구역 SA 대기 → 배지만 / 2구역 R·RV 대기 → 배지만 / 2구역 감지 지속 후 3구역
  진입 → 첫 주기 반려 / 이전 회차 3구역·현재 회차 1구역 → 배지만 / 2구역 철회 취소 → 반려 안 함) + 문서 유형별
  4건(픽스처 `purpose` 인자로 실제 `request_purpose` 지정: Only MAP 3구역 → 배지·반려 없음 / MAP 삭제 3구역 →
  배지·반려 없음 / ADI CD 변경 1구역 XXXXXX 변경 → 배지만 / ADI CD 변경 3구역 → 반려). 구현 전 코드로 돌리면 "배지만"
  계열이 실패하고, 유형 제외 분기를 지우면 Only MAP·MAP 삭제 2건이 실패함을 확인했다.
  사람 반려 배지 테스트는 R 담당자 반려 흐름이라 `zone=2` 로 만든다. 백엔드 전체 638건 통과.
- **수동 검증 시나리오** (개발환경 — `run_scheduler` 가동 또는 Django shell 에서
  `layer_drift.recompute_all_in_progress()` 를 여러 번 호출):
  1. [일반 의뢰서를 상신해 **PL 검토 대기(1구역)** 상태로 둔다 → 마스터 DB `api_photosteps{N}` 에서 그
     `processid`/`stepseq` 행의 `recipeid` 를 바꾼다 → 3주기 이상 경과] → [결재 현황] → [기대 결과: 목록 '목적' 칸에
     '변경 감지' 배지가 뜨고 문서는 계속 결재 중. 실패 신호: 상태 필터 '반려'에 나타나거나 이력 조회 '반려' 탭에 `[자동반려]` 행]
  2. [같은 문서를 PL 로 로그인해 합의 → **R 대기(2구역)** → 3주기 이상 경과] → [기대 결과: 1과 같이 배지만, 반려 없음]
  3. [R 로 로그인해 합의 → **3구역**(P·J·O·E·RA) 열림 → 1주기 경과] → [기대 결과: 문서가 '반려'로 이동, 상세 →
     '결재 경로' 탭에서 3구역 단계 하나(가장 먼저 생성된 대기 단계)의 의견이 `[자동반려] 마스터 DB 변경 감지: …`,
     반려 메일 제목 `[반려] [자동반려] {제목}`]
  4. ['ADI CD 변경' 의뢰서로 PL·SA 대기 중 XXXXXX(CD) 마스터 값 변경(`api_photosteps{N}cd` 행 추가/변경) → 배지만 확인 →
     PL·SA 모두 합의] → [기대 결과: P·J 가 열린 뒤 첫 주기에 반려]
  5. ['Only MAP'·'MAP 삭제' 의뢰서를 각각 3구역(Only MAP: R 합의 후 RA 대기 / MAP 삭제: PL 합의 후 P·J·O·R 대기)까지
     진행 → 마스터 값 변경 → 3주기 이상 경과] → [기대 결과: 배지가 뜨지 않고 결재 중 그대로. 실패 신호: 배지 표시 또는
     이력 조회 '반려' 탭에 `[자동반려]` 행]

### 버그 수정 (2026-10-07 — '변경 감지' 주기 계산 도중 재상신되면 옛 결과로 덮어쓰거나 반려하던 경합)

- **증상**: `recompute_all_in_progress` 는 처음에 결재 진행중 문서 목록을 메모리로 읽고, 계산이 끝난 뒤
  `bulk_update` 로 감지값을 저장한 다음 반려한다. 그 사이에 재상신(`submit`/`resubmit`/`requester-resubmit`/
  `peer-submit` → `reset_document_drift`)이 들어오면 ① 재상신 때 초기화한 배지·diff 를 **옛 저장값으로 계산한 결과로
  덮어쓰고**, ② 같은 변경이 직전 주기에도 있었다면 **옛 결과로 그대로 반려**했다(문서가 3구역 단계를 가진 상태일 때).
  재현 테스트로 수정 전 코드에서 실제로 `status='rejected'` 가 되는 것을 확인했다.
- **수정 1 — 저장 전 재확인** (`recompute_all_in_progress`): 목록 조회 시 문서별 `layer_drift_checked_at` 을 기억해 두고,
  저장 직전에 같은 트랜잭션에서 대상 문서를 `select_for_update`(pk 순)로 잠근 뒤 다시 읽는다. 값이 달라진 문서
  (= 그 사이 `reset_document_drift` 가 실행된 문서)는 이번 주기의 **저장·반려 대상에서 모두 뺀다**. 다음 주기부터
  다시 정상 감지 대상이다(첫 주기 배지 → 같은 변경이면 다음 주기 반려).
- **수정 2 — 반려 직전 재확인** (`auto_reject_document`): 문서 행을 잠근 뒤, DB 에 저장된 감지값의 자동 반려 대상
  변경(`_cached_critical_changes`)이 반려하려는 변경과 **같을 때만** 반려한다. 저장과 반려 사이에 재상신되면
  감지값이 비어 있으므로 건너뛴다. 철회 취소 경로(`auto_reject_if_confirmed`)는 원래 "저장값 = 이번 변경"일 때만
  호출하므로 결과가 같다.
- **영향 범위**: 정상 주기(경합 없음)의 동작은 그대로 — 2연속 기준·3구역 조건·P·J·O 합의·철회 대기·`descript` 규칙 변경
  없음. 저장 순간 결재 진행중 문서 행을 짧게 잠그므로, 같은 문서의 결재 액션이 그 사이 잠깐 대기할 수 있다(sqlite
  테스트에서는 잠금이 동작하지 않아 MySQL 대기 시간은 측정하지 못했다). 프론트·i18n·모델·마이그레이션·메일 변경 없음.
- **영향 파일**: `backend/api/layer_drift.py`, `backend/api/tests.py`.
- **테스트**: `LayerDriftAutoRejectTest` 2건 추가 — 계산 도중 재상신(`_batch_fetch_layer_rows` 직후 초기화) → 덮어쓰기·
  반려 없음 + 다음 주기 정상 감지 / 감지 후 초기화된 문서에 `auto_reject_document` 호출 → 반려 안 함. 두 건 모두 수정 전
  코드에서 실패함을 확인했다. 백엔드 전체 693건 통과.
- **수동 검증 시나리오**: 경합 창이 수 초라 화면 조작만으로 재현하기 어렵다. 회귀 확인용으로 위 2026-10-01 절의
  시나리오 1~3(첫 주기 배지 → 다음 주기 자동 반려 → 재상신 시 배지 사라짐)이 그대로 동작하는지 확인한다.

### 기능 개선 (2026-10-07 — '변경 감지'에서 요청 기준 layer삭제·미진행 행 제외)

- **요청**: J-layer/O-layer 표에서 요청 기준(`new_or_copy`)이 `layer삭제`·`미진행`인 행은 변경 감지에서 제외한다.
- **규칙** (`layer_drift._diff_rows`, 상수 `DRIFT_EXCLUDED_NEW_OR_COPY`): 저장된 행 중 요청 기준이 두 값인 행의
  stepseq(`sp`)는 **저장값·마스터 값 양쪽에서 빼고** 비교한다. 그 stepseq 의 값 변경·마스터 행 삭제는 배지도 자동
  반려도 없다. 저장 행만 빼면 마스터에 남은 같은 stepseq 가 '신규 추가'로 잡히므로 양쪽에서 뺀다.
- **그대로 비교**: `기등록`·`신규`·`차용`·빈 값, 비활성(`st='X'`) 행. XXXXXX(CD)는 요청 기준 컬럼이 없어 관계없다.
- **적용 시점**: 다음 스케줄러 주기부터. 이 행들 때문에만 배지가 떠 있던 진행 중 문서는 배지가 사라진다. 이미 자동
  반려된 문서·반려 이력(`RejectionSnapshot`)은 그대로다.
- **프론트·i18n·모델·마이그레이션 변경 없음.** '변경 감지' 모달·이력 diff 도 같은 계산 결과를 쓰므로 제외 행은 보이지 않는다.
- **영향 파일**: `backend/api/layer_drift.py`, `backend/api/tests.py`.
- **테스트**: `LayerDriftAutoRejectTest` 5건 추가 — layer삭제 행 값 변경 → 배지·반려 없음 / 미진행 행 값 변경 → 배지·반려
  없음 / layer삭제 행이 마스터에서 사라짐 → 배지·반려 없음 / 기등록 행 값 변경 → 반려 / 미진행 행 + 신규 행 동시 변경 →
  반려 의견에 신규 행만. 구현 전 코드에서 기등록 외 4건이 실패함을 확인했다. 백엔드 전체 698건 통과.
- **수동 검증 시나리오** (개발환경 — `run_scheduler` 가동 또는 Django shell 에서 `layer_drift.recompute_all_in_progress()` 반복 호출):
  1. [의뢰서 작성 → J-layer 표에서 한 행의 '요청 기준'을 `layer삭제`(다른 행은 `신규`)로 두고 상신 → 3구역까지 진행 →
     마스터 DB `api_photosteps{N}` 에서 **layer삭제 행**의 `recipeid` 변경 → 3주기 이상 경과] → [결재 현황] →
     [기대 결과: '변경 감지' 배지 없음, 결재 중 그대로. 실패 신호: 배지 표시 또는 이력 조회 '반려' 탭에 `[자동반려]` 행]
  2. [1과 같되 '요청 기준'을 `미진행`으로] → [기대 결과: 1과 동일]
  3. [같은 문서에서 이번엔 **신규 행**의 `recipeid` 변경 → 1주기] → [기대 결과: 배지 표시 → 다음 주기 '반려'. 상세 →
     '결재 경로' 탭 반려 의견 `[자동반려] …` 에 신규 행 STEP 만 나오고 layer삭제/미진행 행 STEP 은 없다]
  4. [O-layer 표에서 같은 절차 반복] → [기대 결과: 1~3과 동일]

### 기능 개선 (2026-10-22 — '변경 감지'에서 stepseq 끝 문구가 일치하는 STEP 제외)

- **요청**: stepseq(`sp`) 끝 글자가 특정 단어로 끝나는 STEP 은 마스터 DB 값이 바뀌어도 변경 감지를 무시한다.
  배지도 띄우지 않고 자동 반려도 하지 않는다.
- **규칙** (`layer_drift._is_ignored_stepseq`, 상수 `DRIFT_IGNORED_STEPSEQ_SUFFIXES`, 초기값 `('XYZ',)`):
  stepseq 가 목록의 문구 중 하나로 **끝나면**(대소문자 무관, 앞뒤 공백 무시) 그 stepseq 를 **저장값·마스터 값 양쪽에서
  빼고** 비교한다(`_diff_rows` — J-layer/O-layer, `_diff_snapshot_rows` — XXXXXX). 문구가 stepseq 중간에만 있으면 대상이 아니다.
- **무시되는 변경 — 사용자 결정(2026-10-22): 값 변경뿐 아니라 추가·삭제도 모두 무시**

  | 상황 (예: 문구 `XYZ`) | 결과 |
  |---|---|
  | 상신 때 있던 `…XYZ` 행의 sd/pp/layerid 변경 | 무시 |
  | 상신 후 마스터에 `…XYZ` 행이 **새로 추가** | 무시 (문서 표에 없어도 감지하지 않는다) |
  | 상신 때 있던 `…XYZ` 행이 마스터에서 **삭제** | 무시 |
  | `AAAA1235` → `AAAA1235XYZ` 처럼 stepseq 이름이 바뀜 | 옛 `AAAA1235` 가 사라졌으므로 '삭제'로 감지(반려 대상), 새 행은 무시 |
  | 일반 STEP 과 `…XYZ` STEP 이 함께 바뀜 | 일반 STEP 변경으로만 감지·반려. 모달·반려 의견에 `…XYZ` STEP 은 나오지 않는다 |

- **문구 변경 방법**: 코드 상수라 문구를 바꾸거나 더하려면 `DRIFT_IGNORED_STEPSEQ_SUFFIXES` 를 고쳐 배포한다(관리 화면 없음).
- **적용 시점**: 배포 후 다음 스케줄러 주기부터. 이 STEP 때문에만 배지가 떠 있던 진행 중 문서는 배지가 사라진다. 이미 자동
  반려된 문서·반려 이력(`RejectionSnapshot`)은 그대로다.
- **프론트·i18n·모델·마이그레이션 변경 없음.** 모달·이력 diff 도 같은 계산 결과를 쓰므로 제외 STEP 은 보이지 않는다.
- **영향 파일**: `backend/api/layer_drift.py`, `backend/api/tests.py`.
- **테스트**: `LayerDriftAutoRejectTest` 7건 추가 — 값 변경 무시 / 대소문자 무관 / 상신 후 마스터 추가 무시 / 마스터 삭제 무시 /
  문구가 중간에만 있으면 반려 / XXXXXX 스냅샷 이후 추가 무시 / 일반 STEP 과 함께 바뀌면 일반 STEP 만 반려·diff. 제외 판정을
  끈 코드로 돌리면 '중간에만 있음'(원래 반려되는 대조군)을 뺀 6건이 실패함을 확인했다. 백엔드 전체 742건 통과.
- **수동 검증 시나리오** (개발환경 — `run_scheduler` 가동 또는 Django shell 에서 `layer_drift.recompute_all_in_progress()` 반복 호출):
  1. [의뢰서 작성 → J-layer 자동 채움 결과에 stepseq 가 `XYZ` 로 끝나는 행이 있는 조리법으로 상신 → 3구역까지 진행 →
     마스터 DB `api_photosteps{N}` 에서 그 `…XYZ` 행의 `layerid`(또는 `recipeid`) 변경 → 3주기 이상 경과] → [결재 현황] →
     [기대 결과: '변경 감지' 배지 없음, 결재 중 그대로. 실패 신호: 배지 표시 또는 이력 조회 '반려' 탭에 `[자동반려]` 행]
  2. [같은 조리법의 마스터 DB 에 stepseq 가 `…xyz`(소문자) 로 끝나는 행을 새로 추가 → 3주기] → [기대 결과: 1과 동일]
  3. [같은 문서에서 이번엔 `XYZ` 로 끝나지 않는 STEP 의 `recipeid` 변경 → 1주기] → [기대 결과: 배지 표시 → 배지 클릭 시 모달에
     그 STEP 만 보이고 `…XYZ` 행은 없다 → 다음 주기 '반려', 반려 의견에도 그 STEP 만]
  4. [O-layer 에서 같은 절차 반복] → [기대 결과: 1~3과 동일]

### 기능 개선 (2026-12-11 — '변경 감지' 자동 반려 제외 키워드: 걸리는 행은 배지만, 반려 안 함)

- **요청(의도)**: 마스터 DB 변경 감지 자동 반려 가운데, 운영자가 `.env` 에 칸별로 정해 둔 값이 들어 있는 행의 변경은
  '변경 감지' 배지는 그대로 두고 **자동 반려만 하지 않는다**. 값은 운영자가 나중에 정한다.
- **2026-10-22 'XYZ 로 끝나는 stepseq 제외'와의 차이**: 그쪽은 감지 자체에서 빼(배지·diff 에도 안 보임) 코드 상수로 관리하고,
  이번 것은 **배지·diff 는 남기고 반려만** 빼며 `.env` 로 칸별 관리한다. 두 규칙은 독립이며 XYZ 규칙은 그대로다.
- **설정(.env, 쉼표 구분, 비우면 기능 꺼짐 = 기존 동작, 변경 후 backend 재시작 필요)** → `settings.LAYER_DRIFT_NO_REJECT_KEYWORDS`

  | 변수 | 검사하는 칸 |
  |---|---|
  | `LAYER_DRIFT_NO_REJECT_SD_KEYWORDS` | 설명(descript, J/O 표의 SD) |
  | `LAYER_DRIFT_NO_REJECT_STEPSEQ_KEYWORDS` | stepseq(SP) |
  | `LAYER_DRIFT_NO_REJECT_RECIPEID_KEYWORDS` | recipeid(PP) |
  | `LAYER_DRIFT_NO_REJECT_LAYERID_KEYWORDS` | layerid(Layer) |

- **규칙** (`layer_drift._is_no_reject_entry` → `_critical_changes`):
  - 칸별 키워드가 그 칸 값에 **포함**되면 해당(대소문자 무관·부분 일치). 칸마다 자기 키워드만 본다(설명 키워드는 stepseq 에 안 씀).
    4개 칸 중 **하나라도** 걸리면 그 행은 제외.
  - J-layer / O-layer / XXXXXX 공통.
  - 변경 전 값(저장값·XXXXXX 는 상신 시점 스냅샷)과 변경 후 값(마스터) **어느 쪽이든** 걸리면 제외 —
    값 변경은 옛 값·새 값, 삭제된 행은 옛 값, 추가된 행은 새 값으로 판정한다.
  - 한 문서에 제외 행과 일반 행이 섞이면 **일반 행 변경만으로** '같은 변경 2번 연속'을 판정해 반려하고, 반려 의견
    (`[자동반려] …`)에도 일반 행만 적힌다. 배지 모달·반려 이력의 diff 에는 제외 행도 그대로 보인다.
  - 스케줄러 판정과 철회 취소 직후 즉시 판정(`auto_reject_if_confirmed`)이 모두 `_critical_changes` 를 거치므로 같은 규칙을 따른다.
- **적용 시점**: 키워드를 넣고 backend 재시작 후 다음 스케줄러 주기부터. 이미 자동 반려된 문서·반려 이력은 그대로다.
- **프론트·i18n·모델·마이그레이션 변경 없음.** 화면에 새 항목이 없어 가이드 기능 키도 해당 없음.
- **영향 파일**: `backend/config/settings/base.py`, `backend/api/layer_drift.py`, `backend/api/tests.py`, `.env.example`, `.env.dev.example`.
- **테스트**: `LayerDriftAutoRejectTest` 8건 추가 — 설명 키워드(대소문자·부분 일치) / 칸별 키워드(stepseq·recipeid·layerid, 다른 칸 키워드는
  무관) / 옛 값·새 값 어느 쪽 매칭 / 삭제·추가 행 / XXXXXX / 섞인 경우 나머지로 반려·사유·이력 diff / 빈 키워드는 기존 동작 /
  철회 취소 즉시 판정. 수정 전 `layer_drift.py` 로 돌리면 대조군(빈 키워드·다른 칸 키워드)을 뺀 10개 항목이 실패함을 확인했다.
  클래스는 `@override_settings(LAYER_DRIFT_NO_REJECT_KEYWORDS={})` 로 실제 `.env` 값과 분리했다.
- **수동 검증 시나리오** (개발환경 — `run_scheduler` 가동 또는 Django shell 에서 `layer_drift.recompute_all_in_progress()` 반복 호출):
  1. [`.env.dev` 에 `LAYER_DRIFT_NO_REJECT_SD_KEYWORDS=<J-layer 한 행의 SD 일부 문구>` 설정 → backend 재시작] →
     [그 행이 있는 조리법으로 의뢰서 상신 → 3구역까지 진행 → 마스터 DB `api_photosteps{N}` 에서 그 행의 `recipeid` 변경 → 3주기 이상] →
     [결재 현황] → [기대 결과: 제목 옆 '변경 감지' 배지가 뜨고, 클릭하면 모달에 그 행 변경이 보인다. 문서는 '결재 중' 그대로.
     실패 신호: 상태 '반려' 또는 이력 조회 '반려' 탭에 `[자동반려]` 행]
  2. [같은 문서에서 키워드가 없는 다른 행의 `recipeid` 도 변경 → 2주기] → [기대 결과: '반려'. 상세 → '결재 경로' 탭 반려 의견
     `[자동반려] …` 에 두 번째 행 STEP 만 나오고 1번 행 STEP 은 없다. 이력 조회 '반려' 탭 배지 모달에는 두 행 모두 보인다]
  3. [STEPSEQ / RECIPEID / LAYERID 변수로 각각 1과 같은 절차, 대소문자를 바꾼 키워드로도 확인] → [기대 결과: 1과 동일]
  4. [키워드를 모두 비우고 backend 재시작 → 1과 같은 변경] → [기대 결과: 2주기 뒤 반려(기존 동작)]

### 기능 개선 (2026-09-21 — Step1 제품이름 ↔ 조리법 상호 좁힘: 조합법만으로 조리법 broad 조회 + 조리법 먼저 선택 지원)

- **요청**: 기존에는 라인 → 조합법 → 제품이름 → 조리법 순서로만 진행됐다(제품이름을 골라야
  조리법 옵션이 나옴). 조합법을 고르면 제품이름뿐 아니라 조리법도 함께(넓은 범위로) 바로
  조회되도록 하고, 조리법을 먼저 골라도 그에 맞는 제품이름으로 좁혀지도록 해달라는 요청.
  기존 "제품이름 선택 → 조리법 좁힘" 기능은 그대로 유지.
- **배경 조사**: `ProductProcessId`(제품이름→조리법 캐시) 테이블에는 조합법 컬럼이 없고
  `line`+`product_name`+`process_id`만 있다. 조합법만으로 조리법 목록을 구하려면
  `ProcessProduct`(line+process→product_name)를 거쳐 `product_name`으로 조인해야 한다.
- **백엔드**(`backend/api/views.py`):
  - `form_options_products`에 선택적 `process_id` 파라미터 추가 — 있으면 그 조리법을 가진
    제품이름만 좁힌다(`ProductProcessId`에서 `process_id`로 `product_name` 목록을 구해
    `ProcessProduct` 쿼리를 `product_name__in`으로 필터).
  - `form_options_process_id`에 `product` 없이 `process`(조합법)만 와도 동작하는 분기 추가 —
    `ProcessProduct(line, process)`의 `product_name` 목록을 거쳐 `ProductProcessId`에서 조리법
    전체 목록을 구한다. 기존 `product` 단독 호출은 그대로 동작(하위호환).
- **프론트엔드**(`frontend/src/api/client.ts`): `getProducts(line, process?, processId?)`,
  `getProcessId(line, product?, process?)`로 시그니처를 확장했다. 기존 호출부(흐름도·뼈찜·
  ADI CD 대상·C가문 리전 — 모두 `getProducts(line, process)`/`getProcessId(line, product)` 2개
  인자 호출)는 위치 인자 수가 그대로라 영향 없다.
- **프론트엔드**(`frontend/src/pages/RequestPage/index.tsx`) — Step1 캐스케이드 effect 3개 재구성:
  - 조합법 변경 effect: 기존과 동일하게 제품이름을 조회하고 하위값을 초기화한다(변경 없음).
  - 제품이름 변경 effect(기존 유지): 제품이름이 채워지면 조리법을 그 제품 기준으로 좁힌다.
    **제품이름이 비면**(신규) 조리법 옵션을 조합법 범위 전체로 복원한다 — 조리법을 먼저 고를
    수 있게 하는 핵심.
  - 조리법 변경 effect(신규, 위와 대칭): 조리법이 채워지면 제품이름을 그 조리법 기준으로
    좁힌다. 조리법이 비면 제품이름 옵션을 조합법 범위 전체로 복원한다.
  - 두 effect 모두, 이미 선택된 반대쪽 값이 새로 좁혀진 목록에 없을 때만(예: 제품이름을 바꿨는데
    이전 조리법이 새 제품엔 없음) 그 값을 비운다 — "제품이름 선택 후 그 조리법 목록에서 고르면
    제품이름이 유지돼야 한다"는 요구를 만족하려면 무조건 초기화하면 안 되기 때문(둘 다 이미
    서로 호환되는 값이면 그대로 둔다).
  - **되먹임 루프 방지**: 위 두 effect는 서로의 옵션 state(`productOptions`/`processIdOptions`)를
    갱신하며 서로를 재트리거할 수 있다. 매번 새 배열 참조로 `setState`하면 내용이 같아도
    무한히 재트리거될 위험이 있어, 내용이 같으면 이전 참조를 그대로 반환하는
    `setProductOptionsStable`/`setProcessIdOptionsStable`(얕은 배열 비교)을 도입해 두 effect가
    안정 상태에 도달하면(보통 1~2회 안에) 재실행이 멈추도록 했다.
- **영향 파일**: `backend/api/views.py`, `backend/api/tests.py`, `frontend/src/api/client.ts`,
  `frontend/src/pages/RequestPage/index.tsx`,
  `frontend/src/pages/RequestPage/lineProcessCrossFilter.test.tsx`(신규).
- **검증**: CLAUDE.md §1-1 절차(sqlite, 원격 세션)로 `manage.py test api` — **563건 전부 통과**
  (신규 `FormOptionsLineProcessProductProcessIdTest` 6건 포함, 회귀 없음). `cd frontend && npx tsc
  --noEmit` — 신규 에러 0(기존 4건 — `Set` es5 순회 3건 + `GuidePage.tsx` i18n strict 키 1건 —
  과 동일, 이번 변경과 무관, 변경 전/후 동일 스택 대조 확인). `CI=true npx react-scripts test
  --watchAll=false` — 12 suites / **302건 전부 통과**(신규 `lineProcessCrossFilter.test.tsx` 4건
  포함). 신규 프론트 테스트는 Step1을 실제로 구동해 ① 조합법만으로 조리법 broad 조회 ②
  조리법을 먼저 골라 제품이름이 좁혀지고 그 목록에서 고른 값이 정상 반영되는지 ③(회귀) 제품
  이름 먼저 선택 시 조리법 좁힘 유지 ④(회귀) 제품이름 선택 후 그 조리법을 고르면 제품이름이
  지워지지 않는지(되먹임 버그 방지)를 확인했다.
- **수동 검증 시나리오 — 실제 브라우저로 확인 완료 (2026-09-22)**: 원격 세션이라 Docker/MySQL은
  못 쓰지만, sqlite + `AUTH_MODE=dev`(운영 DB 아님, 로컬 파일 DB에 이 검증용으로 직접 시드한
  마스터 데이터)로 백엔드(`manage.py runserver`)·프론트(`npm start`, `REACT_APP_AUTH_MODE=dev`)를
  둘 다 띄우고 Playwright(headless Chromium)로 실제 화면을 조작해 아래 1~3, 5를 스크린샷과 함께
  직접 확인했다(4, 6은 기존 동작 유지 항목이라 이번엔 자동화 테스트로만 재확인).
  1. [`/request` 새 문서 → 라인 선택 → 조합법 입력/선택] → ✅ 확인됨: 제품 이름을 고르기 전에
     조리법 입력칸 드롭다운을 열면 `["X","Y"]`가 바로 보임(스크린샷 `21_top_process_id_broad_dropdown`).
  2. [1번 이어서, 제품 이름은 비워둔 채 조리법 칸에 `Y` 입력] → ✅ 확인됨: 정상 선택되고, 이어서
     제품 이름 칸 드롭다운이 `["P1"]`로 좁혀짐(P2는 조리법 Y가 없어 빠짐 — 스크린샷
     `22_top_product_narrowed_by_Y`).
  3. [2번 이어서, `P1`을 제품 이름으로 선택] → ✅ 확인됨: 조리법 입력칸 값이 `Y`로 그대로 유지됨
     (스크린샷 `23_after_choosing_P1_process_id_still_Y`).
  4. [새 문서에서 이번엔 순서대로 라인 → 조합법 → 제품 이름을 먼저 선택] → 기존과 동일하게 조리법
     후보가 그 제품 기준으로 좁혀지는지 확인(회귀 없음) — 자동화 테스트(`lineProcessCrossFilter.test.tsx`)로
     확인, 이번 수동 검증에서는 재확인하지 않음.
  5. [4번 이어서, 좁혀진 조리법 후보 중 하나를 선택] → ✅ 확인됨(아래 "ADI CD 대상 패널" 절의
     브라우저 검증에서 `제품 이름=P1 → 조리법=Y` 순서로 동일하게 확인 — 제품 이름이 지워지지
     않음).
  6. [조합법 또는 라인을 다른 값으로 바꾸기] → 제품 이름·조리법이 모두 초기화되고 새 조합법
     기준의 넓은 후보로 다시 채워지는지 확인(기존 동작 유지) — 자동화 테스트로 확인, 이번 수동
     검증에서는 재확인하지 않음.

### 버그 수정 (2026-09-22 — ADI CD 대상 패널이 Step1 상단 필드의 좁혀진 productOptions를 재사용하던 회귀 수정 + 패널 자체도 양방향 좁힘)

- **배경**: 바로 위 "Step1 제품이름 ↔ 조리법 상호 좁힘" 작업 직후 발견·보고한 회귀. ADI CD 변경
  '동일 변경 적용 대상' 패널(`AdiCdTargetsPanel`)의 제품이름 자동완성이 위쪽 Step1 필드의
  `productOptions`를 그대로 재사용했는데, 그 state가 이제 조리법 선택으로 좁혀질 수 있어
  라인+조합법의 다른 제품(예: 첫 행 조리법을 안 가진 제품)이 후보에서 사라졌다. 재현 테스트로
  실제 확인(`P1`→조리법 `Y` 선택 후 패널을 열면 `P2`가 드롭다운에서 빠짐)한 뒤 보고했고,
  사용자가 이어서 "패널에서도 제품이름·조리법 어느 쪽을 먼저 골라도 서로 좁혀지도록" 요청.
- **요청**: ADI CD 대상 패널은 라인+조합법 전체 범위에서 제품이름·조리법을 독립적으로 다루고,
  Step1 상단 필드와 동일하게 어느 쪽을 먼저 골라도 반대쪽이 좁혀지도록 한다.
- **수정**(`frontend/src/pages/RequestPage/index.tsx`):
  - `adiCdTargetDraftProductOptions` state 신규 추가(기존 `adiCdTargetDraftProcessIdOptions`와
    쌍). Step1 상단의 `productOptions`/`processIdOptions`와 완전히 독립.
  - draft 제품이름 변경 → draft 조리법 좁힘(기존 유지) / draft 조리법 변경 → draft 제품이름
    좁힘(신규, 대칭) 두 effect로 재구성. 둘 다 `adi_cd 변경`이 선택돼 패널이 열려 있을 때만
    동작하고, 값이 비면 라인+조합법 범위 전체로 복원한다. 위 Step1 캐스케이드와 동일하게
    되먹임 루프 방지용 stable setter를 사용한다.
  - `handleAdiCdTargetDraftChange`가 제품이름이 바뀔 때마다 조리법을 무조건 비우던 것을
    제거 — 이제 반대쪽 값은 위 effect가 "새로 좁혀진 목록에 없을 때만" 비운다.
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx`,
  `frontend/src/pages/RequestPage/components/Step1.tsx`(prop 전달),
  `frontend/src/pages/RequestPage/components/AdiCdTargetsPanel.tsx`(주석만),
  `frontend/src/pages/RequestPage/adiCdTargetsCrossFilter.test.tsx`(신규),
  `frontend/src/pages/RequestPage/adiCdUnregisteredAndVs.test.tsx`(기존 테스트 1건 갱신).
- **검증**: `cd frontend && npx tsc --noEmit` — 신규 에러 0(기존 4건과 동일). `CI=true npx
  react-scripts test --watchAll=false` — 13 suites / **305건 전부 통과**(신규
  `adiCdTargetsCrossFilter.test.tsx` 3건 포함, 기존 `adiCdUnregisteredAndVs.test.tsx`의
  "제품 이름을 바꾸면 조리법이 비워진다" 테스트 1건은 새 동작(무조건 비움 폐지)에 맞게 기대값을
  고쳤고 — 자유 입력값이라 매칭 판정이 나지 않아 값이 유지되는 케이스로 갱신 — 그 파일 28건
  전부 통과). 신규 테스트는 ① 상단에서 조리법을 골라도 패널의 제품이름 후보가 라인+조합법
  전체로 보이는지(이번에 고친 회귀의 재현) ② 패널 안에서 제품이름 선택 시 조리법 좁힘 ③
  조리법을 먼저 선택해도 제품이름이 좁혀지고 표 반영까지 정상인지를 실제 컴포넌트를 구동해
  확인했다.
- **수동 검증 시나리오 — 실제 브라우저로 확인 완료 (2026-09-22)**: sqlite + `AUTH_MODE=dev` 로컬
  서버(운영 DB 아님, 이 검증용으로 직접 시드)를 띄우고 Playwright(headless Chromium)로 실제
  화면을 조작해 1, 3을 스크린샷과 함께 직접 확인했다(2, 4는 기존 로직 재사용/단순 CRUD라 이번엔
  자동화 테스트로만 재확인).
  1. [`/request` 새 문서 → 라인·조합법 선택 → 제품 이름에 조리법을 2개 이상 가진 제품(P1: X, Y)을
     선택 → 조리법 중 P2는 안 갖는 값(Y)을 선택 → 요청 목적 'ADI CD 변경' 선택] → ✅ 확인됨:
     '동일 변경 적용 대상' 표 아래 제품 이름 입력칸을 클릭하면 `["P1","P2"]`가 드롭다운에 보임
     (방금 고른 조리법 Y를 안 가진 P2도 정상적으로 보임 — 스크린샷
     `04_adi_cd_draft_product_dropdown`, 사용자에게도 전송).
  2. [1번 이어서, 입력칸에서 제품 이름을 하나 선택] → 조리법 입력칸 후보가 그 제품이 실제로
     가진 조리법으로 좁혀지는지 — `adiCdTargetsCrossFilter.test.tsx`(자동화 테스트)로 확인,
     이번 수동 검증에서는 재확인하지 않음.
  3. [입력칸을 지우고 이번엔 조리법을 먼저 선택(X)] → ✅ 확인됨: 제품 이름 입력칸 후보가 X를
     가진 제품(`["P1","P2"]`, 둘 다 X 보유)으로 나타남(스크린샷
     `05_adi_cd_draft_product_after_pid_X`) — 그중 하나를 선택해도 방금 고른 조리법이 사라지지
     않는 동작은 `adiCdTargetsCrossFilter.test.tsx`의 3번째 테스트로 확인.
  4. [2번 또는 3번 이어서 "추가" 버튼 클릭] → 표에 새 행이 정상 반영되는지 —
     `adiCdTargetsCrossFilter.test.tsx`(자동화 테스트)로 확인, 이번 수동 검증에서는 재확인하지
     않음.

### 버그 수정 (2026-09-22 — ADI CD 대상 패널이 열린 채 라인/조합법을 바꾸면 제품이름·조리법 후보가 갱신되지 않던 stale 버그)

- **배경**: 바로 위 "ADI CD 대상 패널 독립 상호 좁힘" 수정 직후 사용자 요청으로 그 변경 자체를
  다시 검토하다가 발견. 새로 만든 draft 상호 좁힘 effect 2개가 `detail.line`/
  `detail.process_selection`을 의존성 배열에 포함하지 않아, 패널이 열려 있고 draft(입력칸)가
  비어 있는 상태에서 위쪽 라인/조합법을 바꾸면 `''→''`로 실제 문자열 값이 안 바뀌어(재조회를
  유발하던 `setAdiCdTargetDraft({partid_selection:'',process_id:''})` 호출이 매번 새 객체를
  만들어도 원시값 자체는 그대로라 effect 의존성에 변화가 없음) 이전 라인/조합법 기준 옵션이
  그대로 남아 있었다.
- **근거**(재현 테스트, 이번 수정 전 실제 실행 결과): 조합법A(P1: X/Y, P2: X) → 조합법B(P3:
  Z)로 바꾼 뒤 패널의 제품이름 드롭다운을 열면 `['P1','P2']`가 그대로 보였다(기대값 `['P3']`).
- **수정**(`frontend/src/pages/RequestPage/index.tsx`): 위 두 effect의 의존성 배열에
  `detail.line`, `detail.process_selection`을 추가 — 라인/조합법 자체가 바뀌면 draft 값의
  동일 여부와 무관하게 다시 조회한다.
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx`,
  `frontend/src/pages/RequestPage/adiCdTargetsCrossFilter.test.tsx`(회귀 테스트 1건 추가, 조합법B
  픽스처 추가).
- **검증**: `cd frontend && npx tsc --noEmit` — 신규 에러 0(기존 4건과 동일). `CI=true npx
  react-scripts test --watchAll=false` — 13 suites / **306건**. 3회 중 1회 `requesterResubmitHistory.test.tsx`
  가 전체 스위트를 함께 돌릴 때만 타임아웃으로 실패했으나, 그 파일만 단독 실행(3회 반복)·전체
  스위트 재실행(2회) 모두 정상 통과해 이번 변경과 무관한 기존 타이밍 플레이키로 확인했다
  (이 문서 §4 "ADI CD 대상 패널 독립 상호 좁힘" 항목에도 동일 패턴의 플레이키 사례 있음).
  신규 회귀 테스트는 라인/조합법 변경 시 draft 옵션이 새 범위로 갱신되는지 실제 컴포넌트를
  구동해 확인했다.
- **수동 검증 시나리오 — 실제 브라우저로 확인 완료 (2026-09-22)**: sqlite + `AUTH_MODE=dev` 로컬
  서버(운영 DB 아님, 조합법B/P3를 이 검증용으로 추가 시드)를 띄우고 Playwright로 직접 확인했다.
  1. [`/request` 새 문서 → 라인·조합법(A) 선택 → 제품 이름(P1)·조리법(Y)까지 채우고 요청 목적
     'ADI CD 변경' 선택 → '동일 변경 적용 대상' 표까지 진입] → [입력칸은 건드리지 않은 채, 위쪽
     조합법을 B로 변경 → 그 조합법의 제품 이름(P3)·조리법(Z)도 다시 채움] → ✅ 확인됨: 표 아래
     제품 이름 입력칸을 클릭하면 `["P3"]`만 보임 — 이전 조합법(A)의 P1/P2는 안 남음(스크린샷
     `12_draft_product_dropdown_after_switch_to_B`, 사용자에게도 전송).
  2. [조리법 입력칸도 동일하게 새 조합법 기준 후보만 보이는지 확인] — 같은 effect·같은 의존성
     배열 수정으로 처리되는 대칭 경로라 회귀 테스트(`adiCdTargetsCrossFilter.test.tsx`)로 커버,
     이번 수동 검증에서는 재확인하지 않음.

### 버그 수정 (2026-09-22 — 조리법 좁히기가 공유 productOptions를 흔들어 생긴 3건의 회귀: 타이핑 중 입력칸 비활성화/편집 로드 시 좁힘/blur·validate 거짓 오류)

- **배경**: 앞선 "Step1 제품이름 ↔ 조리법 상호 좁힘" 작업이 도입한 "조리법 변경 → 제품이름
  좁히기" effect가 표시용 `productOptions`를 좁히는데, 이 state를 `handlePartidSelectionBlur`·
  `validate()`(존재 검증)와 Step1의 제품 이름 입력칸 `disabled` 조건까지 그대로 재사용하고
  있었다("라인+조합법 전체 목록"이라는 기존 전제에 의존). 사용자가 코드 리뷰로 문제 C(타이핑 중
  자동완성 비어짐)·D(편집 로드 시 좁혀짐)·E(그로 인한 blur/validate 거짓 오류) 3건을 지적했고,
  재현 테스트로 실제 확인 후 수정했다.
- **확인된 사실**(수정 전 재현 테스트 실행 결과):
  - C: 조합법만 선택한 상태에서 조리법을 `"PROC_X"`(미완성)까지 입력하면 제품 이름 자동완성
    후보가 `[]`로 비었다. `Step1.tsx`의 `disabled={productOptions.length === 0}` 때문에 이 순간
    제품 이름 입력칸 자체가 **비활성화**됐다 — 단순 자동완성 문제를 넘어 필드 자체를 못 쓰게 됨.
  - D: 제품 이름=P1(조리법 PROC_X1)로 저장된 문서를 편집 로드하면, 로드 직후 제품 이름 후보가
    `["P1"]`뿐이었다(기대: `["P1","P2"]`) — `matchedOrLoading`이 `isLoadingEditRef.current`일 때
    매치 검사를 우회해 좁히기 effect가 곧바로 narrow-fetch를 실행했기 때문.
  - E: C·D로 `productOptions`가 비거나 좁아진 상태에서 이미 유효한 `partid_selection`으로
    blur/상신을 시도하면 `productOptions.includes(value)` 검사가 거짓으로 나와 오류가 났다.
- **수정**(`frontend/src/pages/RequestPage/index.tsx`, `components/Step1.tsx`):
  - `productOptionsBroad`(라인+조합법 고정 범위, 안정된 전체 목록) state 신규 추가 — 조합법
    변경 effect에서만 설정하고, 조리법 좁히기 effect는 이 값을 절대 건드리지 않는다(전용
    fetchOptions 키 `productBroad`로 분리해 시퀀스 토큰 경합도 피함).
  - `handlePartidSelectionBlur`·`validate()`·Step1의 제품 이름 입력칸 `disabled` 조건을
    `productOptions` → `productOptionsBroad`로 교체(C의 필드-비활성화 증상과 E 해결).
  - "조리법 변경 → 제품이름 좁히기" effect 맨 앞에 `if (isLoadingEditRef.current) return;` 추가
    — 편집/투어 로드 중엔 절대 좁히지 않는다(D 해결, 이웃 effect들과 동일한 가드 패턴).
- **영향 파일**: `frontend/src/pages/RequestPage/index.tsx`, `components/Step1.tsx`,
  `frontend/src/pages/RequestPage/productOptionsBroadValidity.test.tsx`(신규).
- **검증**: `cd frontend && npx tsc --noEmit` — 신규 에러 0(기존 4건과 동일). `CI=true npx
  react-scripts test --watchAll=false` — 14 suites / **309건 전부 통과**(신규 3건 포함), 3회
  연속 재실행 모두 통과(플레이키 없음 확인). 신규 테스트는 Step1을 실제로 구동해 ① 조리법 부분
  입력 중 제품 이름 입력칸이 비활성화되지 않는지 ② 편집 로드 후 다른 조리법을 가진 제품(P2)도
  후보로 뜨는지 ③ 편집 로드 직후 blur해도 거짓 오류가 없는지를 확인했다.
  - **테스트 작성 시 주의점**: `AutocompleteInput`은 현재 입력값으로 드롭다운을 자체
    필터링한다. 값이 이미 `'P1'`인 채로 드롭다운을 열면 `productOptions`가 아무리 넓어도
    `'P2'`는 부분 문자열 불일치로 안 보인다 — 처음 작성한 "필드를 비우고 확인" 방식은 그 자체가
    또 다른 상호작용(제품이름 변경 effect 연쇄)을 유발해 오히려 재좁힘이 일어났다. 최종적으로는
    "다른 제품(P2)을 직접 타이핑했을 때 후보로 뜨는지"로 검증해야 실제 밑바탕 옵션 목록의 넓고
    좁음을 정확히 반영한다.
- **수동 검증 시나리오** (원격 세션이라 이번 회차는 자동화 테스트로만 확인했다 — 시간이 되면
  아래를 브라우저로 재확인 권장):
  1. [`/request` 새 문서 → 라인·조합법 선택 → 조리법 칸에 값을 천천히 타이핑(완성 전)] → [기대
     결과: 타이핑 도중에도 제품 이름 입력칸이 계속 클릭·입력 가능한지(회색으로 비활성화되지
     않는지) 확인.]
  2. [서로 다른 조리법을 가진 제품 두 개가 있는 조합법에서, 제품 이름 A(조리법 X)로 저장된
     기존 문서를 열어 편집 진입] → [기대 결과: 제품 이름 입력칸에 다른 제품 B(조리법이 다름)를
     타이핑하면 후보로 뜨는지, 선택 후 정상 반영되는지 확인 — 조리법을 먼저 안 바꿔도 되어야
     한다.]
  3. [2번 이어서, 아무것도 안 바꾸고 곧바로 "다음"/"상신" 클릭] → [기대 결과: 제품 이름이
     "목록에 없는 값" 오류로 막히지 않는지 확인.]

### 기능 변경 (2026-10-02 — 의뢰서 제목의 '요청서' 자리에 흐름도 Step 삽입 + 기존 문서 변환 커맨드)

**요청**: 자동 제목 끝의 `_요청서_YYMMDD` 에서 '요청서' 대신, 흐름도(`flow_chart`) 중 **문서의 기준 키와 일치하는
행**의 Step(`flow_progress_layer` 라벨 "Step" 아래 `step_from ~ step_to`)이 들어가게 한다. 기존 문서도 가능하면 변환한다.

- **기준 키 / 일치 판정**: 문서의 `detail.line` / `partid_selection` / `process_id` 와 흐름도 행의
  `location` / `product_name` / `process_id` 가 **세 값 모두 완전 일치**(공백 정리 없음)하는 행. 결재 현황 상세에서
  흐름도 표가 굵은 검정으로 보여주는 행(`PagedDetailView.tsx` `flowComboKey`, 2026-09-07)과 같은 규칙이다.
- **제목 형식**: `{라인}({목적})_MAP({map_type})_{조합법}_{제품}_{process_id}_{Step}_{YYMMDD}`
  (ADI CD 변경은 `MAP(..)` 구간이 없고 process_id 뒤에 `(+N)` 배지가 붙는 기존 형태 그대로).
  - `{Step}`: 일치 행의 Step 을 **행 순서대로 `[시작~끝]` 으로 이어 붙인다** — 예 `[10~20][90~100]`.
    시작·끝 중 한쪽만 있으면 `[10]`, 둘 다 비면 그 행은 건너뛴다(Step 은 공백 없이 `~`).
  - **일치 행이 없으면**(흐름도 비어 있음 · Only MAP/MAP 삭제처럼 흐름도가 초기화되는 목적 · 기준 키와 다른 행만 있음)
    종전처럼 `요청서`.
- **구현**:
  - `RequestPage/helpers.ts` `buildFlowStepTitlePart(flowChart, line, partid, processId)` — 순수 함수(일치 행이 없으면 `''`).
  - `RequestPage/constants.ts` `TITLE_DEFAULT_LABEL = '요청서'` — 기본 라벨 상수.
  - `RequestPage/index.tsx` `buildEnrichedForm` — 일반/ADI CD 두 제목 모두 `${buildFlowStepTitlePart(...) || TITLE_DEFAULT_LABEL}` 사용.
  - 제목은 저장·상신·수정 때마다 이 함수로 다시 만들어지므로, 흐름도를 고친 뒤 저장하면 제목의 Step 도 따라간다.
    서버 `_unique_title`(중복 `_N` 접미사·600자 제한)은 그대로다.
  - `scripts/approval_cases/payload.py` — 케이스 러너의 제목 생성도 같은 규칙으로 맞췄다(러너는 흐름도를 채우지 않아 보통 '요청서').
- **기존 문서 변환 — `python manage.py backfill_title_flow_step`** (`backend/api/management/commands/`):
  - 제목을 다시 만들지 않고 끝의 `_요청서_YYMMDD[_N]` 에서 **'요청서'만 치환**한다 — 원래 상신 날짜와 `_N` 접미사가 보존된다.
  - 같은 규칙으로 `additional_notes.detail.flow_chart` 를 읽는다. 일치 행이 없거나, 제목이 `_요청서_YYMMDD[_N]` 로 끝나지
    않거나(사용자가 바꾼 제목 등), JSON 이 깨진 문서는 **건드리지 않는다**. 이미 변환된 문서도 건드리지 않으므로 재실행해도 결과가 같다.
  - 변환 결과가 title 한도(600자)를 넘거나 **다른 문서의 제목과 겹치면 그 문서만 건너뛰고** 사유를 출력한다.
  - **기본은 미리보기(dry-run)** 다. `--apply` 를 줘야 DB 에 반영한다. `.update()` 를 쓰므로 `updated_at` 은 바뀌지 않는다.
  - 운영 반영 순서: ① `python manage.py backfill_title_flow_step` 로 전/후 목록 확인 → ② 이상 없으면 `--apply`.
    (⚠️ 이 커맨드를 운영 DB 에 실행한 기록은 이 문서에 없다 — 실행 전 DB 백업 권장.)
- **변환되지 않는 곳(의도적으로 그대로 둔 것)**: ① 반려 회차 이력(`RejectionSnapshot.title`) — 그 시점의 제목 기록이다.
  ② 참조 요청서 Merge 에 쓴 문서의 제목 사본(`detail.merge_ref_doc_label`) — 잠긴 입력칸 표시용 스냅샷이다(참조 관계는 id 로 유지됨).
  ③ 이미 발송된 알림 메일의 제목. ④ 외부 API(`docs/EXTERNAL_API.md`)는 `title` 을 그대로 내려주므로 값만 바뀐다.
- **영향 파일**: `frontend/src/pages/RequestPage/{index.tsx,helpers.ts,constants.ts}`, `scripts/approval_cases/payload.py`,
  `backend/api/management/commands/backfill_title_flow_step.py`(신규).
- **테스트**: `helpers.test.ts` `buildFlowStepTitlePart`(5건) / `draftRoundTrip.test.tsx` 제목 2건(실제 RequestPage 를 렌더해 저장
  payload 의 `title` 확인) / `backend/api/tests.py` `BackfillTitleFlowStepTest`(7건 — 치환·날짜/접미사 보존·미리보기·적용·재실행·충돌 건너뛰기).
- **수동 검증 시나리오**:
  1. [`/request` → 새 의뢰서 → STEP1 에서 라인/조합법/제품 이름/조리법을 고르고, 흐름도 1행째에 위 라인/제품 이름/조리법과
     **같은 값** + Step `10`~`20`, 2행째에 **다른 값** 조합, 3행째에 1행과 같은 값 + Step `90`~`100` 입력 후 임시저장]
     → [결재 현황(임시저장 탭) → 방금 문서] → [기대 결과: 모달 제목과 목록 검색에서 `..._[10~20][90~100]_YYMMDD` 로 보이고,
     '의뢰 상세' 흐름도 표에서 굵은 검정으로 보이는 행(1·3행)의 Step 과 같다. 제목에 '요청서' 는 없다.]
  2. [같은 문서에서 3행의 Step 을 `95`~`100` 으로 고쳐 다시 임시저장] → [기대 결과: 제목이 `[10~20][95~100]` 으로 바뀐다.]
  3. [흐름도를 모두 비우거나 1·3행의 제품 이름을 다른 값으로 바꿔 임시저장] → [기대 결과: 제목이 종전처럼 `..._요청서_YYMMDD`.]
  4. [Only MAP 으로 새 의뢰서 작성(흐름도 입력칸 잠김)] → [기대 결과: 제목이 `..._요청서_YYMMDD`.]
  5. [ADI CD 변경으로 새 의뢰서 작성 후 흐름도 일치 행 입력] → [기대 결과: `..._{process_id}(+N)_[10~20]_YYMMDD` — MAP 구간 없음.]
  6. [기존 문서 변환: `python manage.py backfill_title_flow_step` → 전/후 목록 확인 → `--apply` → `/approval` 새로고침] → [기대 결과: 일치 행이
     있던 문서만 제목이 바뀌고 날짜(`_261001`)와 `_N` 접미사는 그대로. 다시 실행하면 `0건 변환 예정`.]
- **알려진 한계 (2026-10-02 기록 — 현재 기능에는 문제가 없어 조치 보류, 필요해지면 그때 결정)**:
  1. **제목 사본은 기존 문서 변환 대상이 아니다.** 변환 커맨드는 `RequestDocument.title` 만 바꾼다. 따라서 같은 의뢰서의 제목이
     화면마다 다르게 보일 수 있다 — 이력 조회 '반려' 탭은 반려 당시 사본(`RejectionSnapshot.title`, `HistoryPage.tsx` `snap.title`)을,
     그 외 화면은 현재 제목을 보여준다. 참조 요청서 Merge 에 쓴 문서의 라벨 사본(`detail.merge_ref_doc_label`, 다른 문서의
     `additional_notes` JSON 안)은 잠긴 입력칸 표시용이라 옛 제목이 보일 뿐 참조 관계(`merge_ref_doc_id`)는 유지된다.
     메일 큐(`MailNotification.subject`)는 적재 시점의 제목을 저장하므로 대기·실패 상태의 메일은 옛 제목으로 나간다.
     (변환하려면 반려 이력은 이력 자체의 `additional_notes` 로 같은 규칙을 적용하는 커맨드 확장이 가능하다. `merge_ref_doc_label` 은
     다른 문서의 JSON 을 id 로 찾아 고쳐야 해 위험이 크다.)
  2. **제목의 '요청서' 글자에 기대는 곳은 영향을 받는다.** 변환된 문서·새 문서는 서버 검색(`search_fields` 에 `title` 포함)에서
     `요청서` 로 찾히지 않는다(`[10~20]` 같은 Step 으로는 찾힌다). 외부 API(`docs/EXTERNAL_API.md`)는 `title` 을 그대로 내려주므로
     외부 소비자가 제목 문자열을 파싱하거나 매칭한다면 영향을 받는다 — **외부 소비자 존재 여부와 결재 현황 검색창이 서버/클라이언트
     어느 쪽 검색인지는 확인하지 못했다.** 운영 DB 에 `--apply` 하기 전에 외부 소비자를 확인하는 것을 권장한다.
- ⚠️ **주의**: 흐름도가 같은 조합의 행을 많이 가지면 제목이 길어진다(`[..]` 가 행마다 추가). 600자를 넘으면 서버가 잘라낸다(`_unique_title`).
  Step 값에 `[`·`]` 가 들어가면 제목에서 구분이 모호해진다(Step 입력이 `[`·`]` 를 막는지는 확인하지 않았다).

### 기능 추가 (2026-10-05 — J-layer/O-layer: '+ 행 추가'로 만든 행만 삭제하는 `✕` 버튼)

> ⛔ **2026-10-26 폐지** — `+ 행 추가`와 함께 `✕`·확인 모달·`layerRowHasInput`·테스트 파일이 모두 삭제됐다. §4.1 '기능 삭제 (2026-10-26)' 참조.

- **배경**: J-layer(STEP3)·O-layer(STEP4) 표에는 `+ 행 추가`만 있고 삭제가 없어, 잘못 추가한 행을 지울 방법이 없었다.
- **규칙**: 삭제 가능한 행은 **수동 추가 행(`!row.loaded`)뿐**이다. 자동채움(JOB FILE/OVL)·참조요청서 병합으로 불러온 행(`loaded:true`)은
  `✕` 자체가 렌더되지 않는다. 옛 문서의 `loaded` 보정(`loaded ?? !!updated`)이 그대로 적용돼 Update 날짜가 있는 행은 불러온 행으로 본다.
  핸들러도 `row.loaded` 면 아무것도 하지 않는다(화면 가드와 이중 방어).
- **확인 모달**: 행에 입력된 값이 하나라도 있으면(`layerRowHasInput`, `helpers.ts`) 확인 모달(`request.layer_row_remove_title/_msg`)을 거치고,
  완전히 빈 행은 즉시 삭제한다(ADI CD 행 삭제의 확인 방식과 같은 취지).
- **J-layer 부수 정리**(`removeJayerRowById`): 삭제 행이 bb 에 매핑돼 있으면 `unmapIfMapped` 로 매핑(bb 행·`mappedJayerRowIds`·
  `stagedMappings`·`selectedJayerRowId`)을 함께 해제하고(편집/비활성화와 동일), 바코드 디바운스 타이머·진행 중 요청(`barcodeReqSeq`)·
  `jayerBarcodeCache` 항목과 셀 선택 상태를 정리한다. O-layer 는 셀 선택만 정리한다.
- **J↔O 짝은 건드리지 않는다**: 같은 `layerid` 의 반대쪽 표 행은 그대로 둔다(각 표에서 따로 삭제).
- **UI**: 두 표 맨 오른쪽에 폭 36px 열 추가(`Step2.tsx`/`Step3.tsx`), 버튼은 기존 `.adi-cd-row-remove`(ADI CD 의 `✕`) 재사용, 툴팁은 `common.delete`.
  백엔드·저장 형식 변경 없음(행이 배열에서 빠질 뿐이라 저장·재상신·결재 상세보기 모두 기존 경로 그대로).
- **i18n**: `request.layer_row_remove_title`, `request.layer_row_remove_msg` 를 ko/en 에 동시 추가.
- **테스트**: `RequestPage/jayerOayerRowRemove.test.tsx`(신규, 6건) — 수동 행에만 `✕` 가 있음(J/O), 빈 행 즉시 삭제, 값 있는 행은 모달
  (취소=유지/확인=삭제), 매핑된 J 행 삭제 시 bb 행 제거, O-layer 동일 동작. 프론트 전체 18 suites / 360건, 백엔드 `manage.py test api` 638건 통과.
- **수동 검증 시나리오**:
  1. [`/request` → 라인/조합법/제품/조리법을 입력해 STEP3(J-layer) 진입] → [기대 결과: 자동으로 채워진 행에는 오른쪽 끝에 `✕` 가 없다.]
  2. [`+ 행 추가` 클릭] → [기대 결과: 새 행 오른쪽 끝에만 빨간 `✕` 가 생긴다.]
  3. [새 행이 완전히 빈 상태에서 `✕` 클릭] → [기대 결과: 확인 없이 즉시 사라진다.]
  4. [`+ 행 추가` 후 SP·SD·Layer 등에 값을 입력하고 `✕` 클릭] → [기대 결과: "입력한 값이 있는 행입니다. 삭제하시겠습니까?" 모달 →
     취소는 행 유지, 삭제는 행 제거 및 상단 `활성 N / 전체 N` 갱신.]
  5. [STEP5(Backbone)에서 방금 만든 수동 J 행을 매핑 → STEP3 로 돌아와 그 행 삭제 → STEP5 확인] → [기대 결과: 그 행으로 만든 bb 행이 사라지고
     원본 데이터 목록에 다시 노출되지 않는다(행 자체가 없으므로).]
  6. [STEP4(O-layer)에서 1~4 반복] → [기대 결과: J-layer 와 동일. 같은 Layer 의 J 행은 그대로 남는다.]
  7. [임시저장 → 다시 열기] → [기대 결과: 삭제한 행은 돌아오지 않고, 불러온 행에는 여전히 `✕` 가 없다.]
- ⚠️ **주의**: 삭제한 행을 되돌리는 기능(실행 취소)은 없다. 조리법(process_id)을 다시 선택하면 J/O 가 재조회되어 수동 행도 초기화되는 기존 동작은 그대로다.


### 기능 개선 (2026-10-15 — 흐름도 행: 에러 즉시 해제 · 위치 변경 시 하위 칸 초기화 · 제품 이름/조리법 목록 검증)

- **요청**: ① 행 완결성 에러(`flow_row_incomplete`)의 빨간 테두리가 위치·제품 이름·조리법 칸에서는 값을 채워도 "다음"을 다시
  누를 때까지 남았다. ② 행의 위치(라인)를 바꿔도 제품 이름·조리법·Step 이 그대로 남아, 다른 라인에 없는 값이 저장될 수 있었다.
  ③ 제품 이름·조리법에는 Step 과 달리 "목록에 없는 값" 검사가 없었다.
- **규칙**:
  - 흐름도 칸 어디든 값을 바꾸면 그 칸의 `flow_step_${row.id}_${field}` 에러를 즉시 지운다(기존엔 Step 칸만).
  - **위치를 바꾸면** 같은 행의 `product_name`·`process_id`·`step_from`·`step_to` 를 모두 `''` 로 비우고 그 칸들의 에러도 지운다.
    사용자가 위치를 바꿀 때(`handleFlowChange`)만 동작하므로 임시저장 문서를 불러올 때는 값이 지워지지 않는다. 같은 값을 다시 고르면 지우지 않는다.
  - **제품 이름·조리법 목록 검증**: Step 과 같은 규칙. 목록(`FlowProductOptions`/`FlowProcessIdOptions[row.id]`)이 있으면 목록에 있는 값만
    허용하고, 목록이 비어 있으면(마스터 DB 에 그 조합 정보가 없음) 직접 입력값을 그대로 인정한다.
    - 칸에서 포커스가 빠질 때(`handleFlowOptionBlur`): 목록 밖 값이면 빨간 테두리 + 에러 토스트.
    - "다음"(`validate(1)`): 목록 밖 값이면 해당 칸 표시 + 진행 차단. 메시지 `request.flow_partid_not_in_list` / `request.flow_process_id_not_in_list`.
- **구현**: `RequestPage/index.tsx` `handleFlowChange` 수정 · `handleFlowOptionBlur` 신설 · `validate(1)` 검사 추가,
  `components/Step1.tsx` 제품 이름·조리법 `AutocompleteInput` 에 `onBlur` 연결,
  `constants.ts` `FLOW_LOCATION_DEPENDENT_FIELDS` / `FLOW_NOT_IN_LIST_MSG_KEY` 추가. 백엔드·저장 형식 변경 없음.
- **i18n**: `request.flow_partid_not_in_list`, `request.flow_process_id_not_in_list` 를 ko/en 에 동시 추가.
- **테스트**: `RequestPage/flowChartRowInput.test.tsx`(신규, 4건 — 에러 즉시 해제 / 위치 변경 초기화 / 목록 밖 값 blur·"다음" 차단 /
  목록이 비면 직접 입력 인정). 수정 전 코드에서는 앞의 3건이 실패하는 것을 확인했다.
  `jayerOayerRowRemove.test.tsx` 픽스처의 흐름도 값(`FLOW제품1`/`FLOW_R1`)이 모의 옵션 목록에 없어 새 검증에 막혔으므로 목록에 추가했다.
  프론트 전체 27 suites / 414건 통과, `tsc --noEmit` 에러 0.
- **수동 검증 시나리오**:
  1. [`/request` → 새 의뢰서 → STEP1 상단 라인·조합법·제품 이름·조리법 선택 → 흐름도 "위치"만 선택 → "다음"] → [기대 결과: 제품 이름·조리법·Step 칸이 빨간 테두리.]
     → [제품 이름 칸에 목록 값을 선택] → [기대 결과: "다음"을 다시 누르지 않아도 그 칸의 빨간 테두리가 바로 사라지고, 나머지 빈 칸은 그대로 빨갛다.]
  2. [흐름도 한 행의 5칸을 모두 채운 뒤 "위치"를 다른 라인으로 변경] → [기대 결과: 제품 이름·조리법·Step 시작/끝이 모두 비워지고, 제품 이름 후보가 새 라인 기준으로 바뀐다.]
  3. [흐름도 제품 이름 칸에 목록에 없는 값(예: `ZZZ`)을 입력하고 다른 칸 클릭] → [기대 결과: 그 칸 빨간 테두리 + "제품 이름은 목록에 있는 값만 선택할 수 있습니다." 토스트.]
     → [그대로 "다음"] → [기대 결과: 다음 단계로 넘어가지 않는다.] 조리법 칸도 같은 방식으로 확인("조리법은 목록에 있는 값만…").
  4. [마스터 DB 에 제품 데이터가 없는 라인을 위치로 선택(제품 이름 후보가 비어 있음) → 제품 이름·조리법에 직접 입력] → [기대 결과: 에러 없이 입력이 받아들여진다.]
  5. [흐름도 값이 있는 임시저장 문서를 다시 열기] → [기대 결과: 흐름도 값이 지워지지 않고 그대로 보인다.]
- ⚠️ **주의**: 이미 저장된 임시저장·반려 문서 중 흐름도 제품 이름·조리법이 현재 목록에 없는 값이면, 다시 열어 "다음"을 누를 때 이번 검증에 막힌다(의도된 동작).

### 기능 추가 (2026-10-15 — 흐름도 Step: 목록에 stepseq 표시 + stepseq 순서대로 작성 검증)

- **의도**: 흐름도를 stepseq 번호 순서대로 작성하게 한다. 같은 stepseq 계열(접두어, 예: `AAAA`)은 위 행 → 아래 행으로
  반드시 오름차순이고 겹칠 수 없다. 계열이 다르면(`BBBB`) 서로 상관없다.
- **API 변경 — `GET /api/form-options/layer-ids/?line=&process=`** (`views.py` `form_options_layer_ids`)
  - 응답 `options` 가 layerid 문자열 목록 → **`{layerid, stepseq}` 목록**으로 바뀌었다. 중복 제거 단위는 (layerid, stepseq) —
    같은 layerid 가 여러 stepseq 에 있으면 stepseq 마다 한 항목. 정렬은 각 항목 stepseq 의 자연 정렬(`_natural_key`).
  - 이전의 `Min(stepseq)`(CharField 문자열 비교) 정렬은 없어졌다. 이 API 의 소비처는 흐름도 Step 하나뿐이다.
  - 프론트 타입 `LayerStepOption` (`types/index.ts`), `formOptionsAPI.getLayerIds` 반환형 변경.
- **저장 형식**: 흐름도 행(`FlowChartRow`)에 `step_from_seq` / `step_to_seq`(선택 필드) 추가 — `additional_notes.detail.flow_chart` JSON 안이라
  DB 마이그레이션 없음. `step_from`/`step_to` 는 여전히 layerid 이므로 제목·상세보기·이력·내보내기 표시는 그대로다.
- **화면**: Step 드롭다운에 `L01  AAAA1234` 처럼 layerid 옆에 stepseq 가 작게(회색) 보인다. 검색어는 layerid·stepseq 둘 다에서 찾는다.
  공용 `AutocompleteInput` 에 선택 prop `optionHints`/`selectedHint`/`onSelectIndex` 를 추가했다(다른 화면은 미사용 → 영향 없음).
  - 목록에서 고르면 layerid + 그 항목의 stepseq 를 함께 저장(`handleFlowStepSelect`). 직접 타이핑하면 그 칸의 stepseq 를 비운다.
  - 칸을 벗어날 때(`handleFlowStepBlur`): layerid 가 목록에 한 번만 있으면 stepseq 를 자동으로 채운다. 여러 번 있는데 어느 것인지 모르면
    `request.flow_step_ambiguous` 오류. 목록에 없으면 기존 `flow_step_not_in_list`. 목록이 비어 있으면(마스터 DB 정보 없음) 직접 입력 인정.
- **순서 검증** (`helpers.ts` `findFlowStepOrderErrors`, 칸을 벗어날 때 + "다음" `validate(1)`):
  - stepseq 를 "접두어 + 숫자 + 알파벳 접미(선택)"로 나눈다(`splitStepseq`: `AAAA1234` → `AAAA`/1234, `AAAA1234A` → `AAAA`/1234 — 접미는 무시, 2026-10-19 확장). 숫자가 없거나 숫자 뒤에 알파벳 외 문자가 있으면 비교하지 않는다.
  - 한 행: 시작·끝 접두어가 같아야 하고(`flow_step_prefix_mismatch`), 시작 ≤ 끝(`flow_step_reversed`). 오류는 Step 끝 칸에 표시.
  - 행 사이(화면 순서): 접두어가 같은 위쪽 행이 하나라도 있으면 아래 행 시작 > 그 행 끝이어야 한다 — 같은 번호(경계)·구간 안·더 앞 번호 모두 불가
    (`flow_step_overlap`, `{{row}}`행 `{{range}}` 보간). 위치·조리법은 비교 범위에 넣지 않는다(접두어만 비교).
    예) 1행 `AAAA1234~AAAA1238` → 2행 `AAAA1237`/`AAAA1238`/`AAAA1230` 시작 ✕, `AAAA1239`·`BBBB1237` 시작 ○.
  - stepseq 가 없는 칸(목록이 비어 직접 입력, 또는 이 기능 이전 문서에서 layerid 가 여러 stepseq 라 정할 수 없는 칸)은 순서 비교에서 빠진다.
    이전 문서의 칸은 layerid 가 목록에 한 번만 있으면 검증 때 그 stepseq 로 판정한다.
- **i18n**: `request.flow_step_ambiguous` / `flow_step_prefix_mismatch` / `flow_step_reversed` / `flow_step_overlap` 를 ko/en 동시 추가.
- **테스트**: `helpers.test.ts` stepseq 검증 8건, `RequestPage/flowChartStepseq.test.tsx`(신규 4건 — 목록 표시, 같은 layerid 중 고른 stepseq 저장,
  AAAA 겹침 차단·BBBB 허용, 모호한 직접 입력 차단), `backend/api/tests.py` `FormOptionsLayerIdsStepseqTest`(2건).
  `getLayerIds` 를 문자열로 모의하던 `draftRoundTrip`/`jayerOayerRowRemove`/`flowChartRowInput` 테스트는 새 응답 형태로 바꿨다.
  프론트 28 suites / 426건, 백엔드 `manage.py test api` 695건 통과, `tsc --noEmit` 에러 0.
- **수동 검증 시나리오** (`/request` → 새 의뢰서 → STEP1, 상단 라인·조합법·제품 이름·조리법을 먼저 선택):
  1. [흐름도 1행 위치·제품 이름·조리법 입력 → Step 시작 칸 클릭] → [기대 결과: 목록 각 줄에 Layer ID 와 그 옆 작은 회색 stepseq 가 보이고 stepseq 순서로 정렬돼 있다.
     같은 Layer ID 가 두 stepseq 에 있으면 두 줄로 따로 보인다.]
  2. [Step 시작 칸에 stepseq 일부(예: `1236`)를 입력] → [기대 결과: stepseq 로도 목록이 걸러진다.]
  3. [1행 Step 을 `AAAA1234 ~ AAAA1238` 에 해당하는 Layer 로 선택 → "+ 행 추가" → 2행도 같은 위치·제품·조리법 → 2행 Step 시작을 `AAAA1237`(또는 `AAAA1238`) Layer 로 선택하고 다른 칸 클릭]
     → [기대 결과: 2행 Step 시작 칸 빨간 테두리 + "1행 Step 구간(AAAA1234~AAAA1238)과 겹칩니다…" 토스트. "다음" 을 눌러도 넘어가지 않는다.]
  4. [2행 Step 시작을 `BBBB` 계열 Layer 로 바꿈] → [기대 결과: 오류 없이 통과.] [`AAAA1239` 이후 Layer 로 바꿔도 통과.]
  5. [한 행에서 Step 끝을 시작보다 앞선 stepseq 로 선택] → [기대 결과: Step 끝 칸 빨간 테두리 + "Step 끝의 stepseq가 시작보다 앞섭니다…".]
  6. [Step 칸에 여러 stepseq 에 있는 Layer ID 를 목록 선택 없이 직접 타이핑 후 다른 칸 클릭] → [기대 결과: "같은 Layer가 여러 stepseq에 있습니다…" 오류.]
  7. [임시저장 → 다시 열기 → Step 칸 클릭] → [기대 결과: 저장한 Layer 와 같은 stepseq 줄이 강조(굵게)돼 있다.]
- ⚠️ **주의**:
  - 같은 위치·조리법이라도 접두어만 다르면 겹침을 보지 않는다(요청대로). 접두어 판정은 "(알파벳 접미를 뺀) 끝 숫자 앞 전체 문자열" 이므로 실제 stepseq 형식이
    `AAAA1234` 꼴이 아니면(예: 숫자만) 접두어가 빈 문자열로 같은 계열로 취급된다.
  - 이 기능 이전 문서는 흐름도 행에 stepseq 필드가 없다. 재상신 시 Step 칸을 건드려 stepseq 가 채워지면 Layer 를 안 바꿔도
    결재 상세 '변경 감지'(`computeDetailDiff`, flow_chart JSON 전체 비교)가 흐름도를 변경으로 표시할 수 있다 — 사용자 확인(2026-10-15): 문제없음, 그대로 둔다.

### 버그 수정 (2026-10-15 — 단계 이동 버튼 '이전/다음' 하드코딩 제거 + 흐름도 '+ + 행 추가' 중복 표시)

- **증상**: ① 의뢰서 하단 단계 이동 버튼이 `← 이전` / `다음 →` 로 하드코딩돼 영어 화면에서도 한국어로 보였다(규칙 G 위반).
  ② 흐름도 행 추가 버튼이 JSX 의 `+ ` 와 i18n 값(`request.flow_add_row` = "+ 행 추가")의 `+ ` 가 겹쳐 "+ + 행 추가" 로 보였다.
- **수정**: ① `RequestPage/index.tsx` 하단 버튼을 기존 키 `common.prev` / `common.next` 로 교체(화살표 기호는 유지 — 💾·📋 와 같은 장식 기호).
  ② `components/Step1.tsx` 에서 앞의 `+ ` 를 제거(i18n 값은 그대로). 새 i18n 키 없음.
- **테스트**: '다음' 글자로 버튼을 찾으면서 언어를 지정하지 않던 테스트 4개(`draftRoundTrip`/`salesAgreerAutoClear`/
  `requesterResubmitHistory`/`pauseResumeDisabledRows`)가 jsdom 기본 언어(en)에서 "Next" 로 렌더돼 실패 → 다른 테스트처럼
  `i18n.changeLanguage('ko')` 를 추가했다. 프론트 28 suites / 426건 통과, `tsc --noEmit` 에러 0.
  main 병합(2026-10-15) 때 main 에서 새로 들어온 `overlayRefDocRequired.test.tsx` 도 같은 이유(`'다음 →'` 로 버튼 검색)로 실패해
  같은 방식으로 고쳤다. 병합 후 프론트 30 suites / 447건, 백엔드 699건 통과.
- **수동 검증 시나리오**:
  1. [`/request` → STEP1 하단] → [기대 결과: `다음 →` 버튼. STEP2 이상에서는 왼쪽에 `← 이전`.]
  2. [상단 언어를 English 로 변경] → [기대 결과: `Next →` / `← Previous` 로 바뀐다.]
  3. [STEP1 흐름도 영역 하단 버튼] → [기대 결과: "+ 행 추가"(영어: "+ Add Row") — `+` 가 한 번만 보인다.]

### 버그 수정 (2026-10-15 — MAP 정보 'M-shot 삭제' 안내 문구 하드코딩 제거)

- **증상**: MAP 정보 단계(`StepMap.tsx`)에서 M-shot 변경을 '삭제'로 고르면 나오는 빨간 안내 "특정 제품 삭제 필요" 가 하드코딩돼
  영어 화면에서도 한국어로 보였다(규칙 G 위반).
- **수정**: 새 키 `request.mshot_delete_desc`(ko "특정 제품 삭제 필요" / en "Specific product deletion required")를 ko/en 에 동시 추가하고
  `t()` 로 교체. 문구는 결재 상세(`PagedDetailView`)의 기존 `approval.mshot_delete_desc` 와 같다. 동작 변경 없음.
- **수동 검증 시나리오**: [`/request` → MAP 정보 단계 → M-shot 변경에서 '삭제' 선택] → [기대 결과: 빨간 "특정 제품 삭제 필요"]
  → [언어를 English 로 변경] → [기대 결과: "Specific product deletion required"].

### 기능 추가 (2026-10-16 — 흐름도 Step: 선택 후에도 stepseq 표시 + 결재 상세·이력 확인·상세 내보내기에 stepseq 표기)

- **의도**: 같은 Layer ID 가 여러 stepseq 에 있을 수 있으므로, Step 을 고른 뒤에도 어느 stepseq 의 Layer 인지 바로 보이게 한다.
- **작성 화면**(`components/Step1.tsx`): Step 시작·끝 입력칸 안 오른쪽에 저장된 stepseq(`step_from_seq`/`step_to_seq`)를 작은 회색 글씨로 표시.
  칸 최소 폭 80px → 150px. 직접 타이핑하면 stepseq 가 비워지므로 표시도 사라지고, 목록 선택·blur 자동 판정으로 다시 채워지면 다시 보인다.
  - 공용 `AutocompleteInput` 에 선택 prop `valueHint` 추가 — 넘긴 경우에만 입력칸을 `position: relative` 래퍼로 감싸 오른쪽에 겹쳐 그린다
    (클릭 통과, 글자 겹침 방지용 오른쪽 여백). 넘기지 않는 다른 사용처는 DOM 구조가 그대로다.
- ※ **2026-10-21 변경**: 아래 결재 상세 표·이력 확인 창·상세 내보내기의 stepseq 표기는 **되돌렸다**(Layer ID 만). 작성 화면 표시는 유지 — 아래 2026-10-21 항목 참조.
- **결재 상세 흐름도 표**(`PagedDetailView.tsx` `FlowStepCell`): `L01 AAAA1234 ~ L03 AAAA1238` — 각 Layer 뒤에 stepseq 를 작은 회색 글씨(`.flow-step-seq`)로.
- **흐름도 이력 확인 창 / 상세 내보내기(엑셀)**: 칸이 글자만 받으므로 `L01 (AAAA1234) ~ L03 (AAAA1238)` 처럼 일반 글씨로 표기
  (`helpers.ts` `formatFlowStepText` 공용).
- stepseq 가 없는 행(이 기능 이전 문서·목록 없이 직접 입력)은 어디서나 종전처럼 Layer ID 만 보인다. **의뢰서 제목은 변경 없음**(Layer ID 만).
- ⚠️ 이력 확인 창은 회차별 표의 글자를 비교하므로, 예전 회차(stepseq 없음) 대비 이번 회차(stepseq 있음) 행은 Layer 가 같아도 바뀐 것으로
  강조된다 — 2026-10-15 에 '변경됨으로 표시돼도 문제없다'고 정한 것과 같은 경우다.
- **테스트**: `components/PagedDetailView.flowStepseq.test.tsx`(신규 2건 — 표의 작은 회색 stepseq / 이력 확인 창 일반 글씨),
  `helpers.test.ts` `formatFlowStepText` 2건, `flowChartStepseq.test.tsx` 1건(선택 후 입력칸 표시·타이핑 시 사라짐).
  프론트 31 suites / 452건 통과, `tsc --noEmit` 에러 0. 실제 화면(개발 서버 + 임시 sqlite DB)에서 작성 화면·결재 상세 표·이력 확인 창을
  스크린샷으로 확인했고, 결재 상세 `export` 로 받은 엑셀에 `L01 (AAAA1234) ~ L03 (AAAA1238)` 이 들어 있는 것을 확인했다.
- **수동 검증 시나리오**:
  1. [`/request` → STEP1 → 흐름도 Step 시작 칸에서 `L01  AAAA1240` 선택] → [기대 결과: 칸에 `L01` 과 오른쪽 끝에 작은 회색 `AAAA1240`.]
  2. [같은 칸에서 글자를 지우거나 고침] → [기대 결과: 회색 stepseq 가 사라진다. 다시 목록에서 고르면 나타난다.]
  3. [stepseq 를 고른 흐름도가 있는 문서를 결재 현황에서 열기 → '의뢰 상세' 탭 흐름도 표] → [기대 결과: Step 칸이 `L01 AAAA1234 ~ L03 AAAA1238`(stepseq 작은 회색).]
  4. [흐름도 카드의 '이력 확인'] → [기대 결과: Step 칸이 `L01 (AAAA1234) ~ L03 (AAAA1238)`.]
  5. [상세 화면 `export`] → [기대 결과: 엑셀 흐름도 표 Step 열에 4번과 같은 글자.]

### 기능 개선 (2026-10-19 — 흐름도 Step 순서 검증: 알파벳 접미 stepseq 인식)

- **증상/의도**: 운영 마스터 DB 에 `AAAA1234A` 처럼 숫자 뒤에 알파벳이 붙은 stepseq 가 있다. `splitStepseq` 정규식 `/^(.*?)(\d+)$/` 가
  끝이 숫자인 값만 인식해 이런 칸은 비교 불가(`null`)로 **순서 검증(겹침·역순·접두어 불일치)에서 통째로 빠졌다**.
- **규칙(사용자 결정)**: 접미는 **알파벳 1자 이상**이며 순서 비교에서는 **무시**한다 — 접두어·번호만 비교한다.
  - 한 행 `AAAA1234A ~ AAAA1234B` → 번호가 같아 통과. `AAAA1238A ~ AAAA1234B` → 역순 오류.
  - 행 사이: 1행 끝 `AAAA1238A`, 2행 시작 `AAAA1238B` → 같은 번호(경계)라 **겹침 오류**.
  - 겹침 메시지의 구간(`{{range}}`)은 원래 값 그대로(`AAAA1234A~AAAA1238A`) 표시된다.
  - 숫자가 없거나(`AAAA`) 숫자 뒤에 알파벳 외 문자가 있으면(`AAAA1234-A`) 종전처럼 비교하지 않는다. 끝이 숫자인 값의 결과는 종전과 같다.
- **구현**: `RequestPage/helpers.ts` `splitStepseq` 정규식을 `/^(.*?)(\d+)[A-Za-z]*$/` 로 변경(반환형 `{prefix, num}` 그대로 — 호출부 무변경).
  백엔드·저장 형식·i18n 변경 없음.
- **테스트**: `helpers.test.ts` — `splitStepseq` 케이스 확장(기존 `'A1B'` → `null` 단언을 `{prefix:'A', num:1}` 로 변경), 알파벳 접미 순서 검증 1건 추가.
  수정 전 코드에서 2건 실패 → 수정 후 통과 확인. 프론트 32 suites / 483건, 백엔드 `manage.py test api` 통과, `tsc --noEmit` 에러 0.
- **수동 검증 시나리오** (`/request` → 새 의뢰서 → STEP1, 상단 라인·조합법·제품 이름·조리법 선택; 마스터 DB 에 알파벳 접미 stepseq 가 있는 조합 필요):
  1. [흐름도 1행 Step 을 `…1234A ~ …1238A` 에 해당하는 Layer 로 선택 → "+ 행 추가" → 2행 같은 위치·제품·조리법 → 2행 Step 시작을 같은 접두어의 `…1238B`(또는 `…1236`) Layer 로 선택 후 다른 칸 클릭]
     → [기대 결과: 2행 Step 시작 칸 빨간 테두리 + "1행 Step 구간(…1234A~…1238A)과 겹칩니다…" 토스트. "다음" 도 막힌다.] ※ 수정 전에는 오류 없이 통과됐다.
  2. [2행 시작을 `…1239A` 이후 Layer 로 변경] → [기대 결과: 오류 없이 통과.]
  3. [한 행에서 끝을 시작보다 앞 번호의 접미 stepseq 로 선택] → [기대 결과: "Step 끝의 stepseq가 시작보다 앞섭니다…".]
- ⚠️ **주의**: 이미 저장된 임시저장·반려 문서 중 알파벳 접미 stepseq 행은 지금까지 검증 없이 통과했으므로, 다시 열어 "다음" 을 누르면
  겹침·역순에 걸릴 수 있다(의도된 동작).

### 기능 개선 (2026-10-19 — 흐름도 Step: 숫자 자릿수가 다른 stepseq 는 앞 4자리부터 비교)

- **의도**: 마스터 DB 에 숫자 자릿수가 서로 다른 stepseq(`AAAA1235` 와 `AAAA12345`)가 섞여 있어, Step 목록이 숫자 전체 크기로
  정렬되면서 공정 순서와 다르게 보였다(`AAAA1235` 가 `AAAA12345` 보다 앞). 목록 정렬과 순서 검증 모두 같은 규칙으로 바꾼다.
- **규칙(사용자 결정)**: 숫자의 **앞 4자리**를 먼저 비교하고, 같으면 **5번째 자리부터** 이어서 비교한다(없으면 0 으로 본다).
  - 즉 숫자를 `앞4자리.나머지` 소수로 본다: `AAAA1234` → 1234.0, `AAAA12341` → 1234.1, `AAAA12345` → 1234.5, `AAAA1235` → 1235.0.
  - 결과 순서: `AAAA1234 < AAAA12341 < AAAA12345 < AAAA1235 < AAAA1240`.
  - 4자리 미만 숫자는 실제 데이터에 없다(사용자 확인) — 들어오면 있는 그대로(`9` → 9.0) 비교된다.
  - 접두어별 묶음 정렬(AAAA 전체 → BBBB 전체)은 그대로 둔다(사용자 결정 2026-10-19).
- **구현**
  - 백엔드 `views.py`: 흐름도 Step 목록 전용 정렬 키 `_stepseq_sort_key`(숫자 부분 → `Decimal('앞4자리.나머지')`) 추가,
    `form_options_layer_ids` 정렬에 사용. 상수 `STEPSEQ_LEAD_DIGITS = 4`.
    `_natural_key` 는 그대로이며 PhotoStep 변경 이력의 추가·삭제 목록 정렬은 바뀌지 않는다.
  - 프론트 `RequestPage/helpers.ts` `splitStepseq`: `num` 을 같은 규칙의 소수로 계산(반환형 `{prefix, num}` 그대로 — `findFlowStepOrderErrors` 등 호출부 무변경).
    상수 `STEPSEQ_LEAD_DIGITS`(`constants.ts`). API 응답 형식·저장 형식·i18n 변경 없음.
- **테스트**: `backend/api/tests.py` `FormOptionsLayerIdsStepseqTest` 1건(`BBBB1234 → 12341 → 12345 → 1235` 순서),
  `helpers.test.ts` 2건(`splitStepseq` 값, 자릿수가 다른 stepseq 의 역순·겹침 판정). 수정 전 코드에서 새 테스트가 실패하는 것을 확인했다.
  백엔드 `manage.py test api` 711건, 프론트 33 suites / 496건 통과, `tsc --noEmit` 에러 0.
  실제 화면(개발 서버 + 임시 sqlite DB)에서 목록 순서(`L01 AAAA1234 → L04 AAAA12341 → L02 AAAA12345 → L03 AAAA1235 → L05 AAAA1240`)와
  1행 `AAAA1234~AAAA1235` → 2행 시작 `AAAA12345` 겹침 오류를 스크린샷으로 확인했다.
- **수동 검증 시나리오** (`/request` → 새 의뢰서 → STEP1, 상단 라인·조합법·제품 이름·조리법 선택; 마스터 DB 에 자릿수가 다른 stepseq 가 있는 조합 필요):
  1. [흐름도 1행 위치·제품 이름·조리법 입력 → Step 시작 칸 클릭] → [기대 결과: `…1234`, `…12341`, `…12345`, `…1235` 순서로 보인다.
     실패 신호: `…1235` 가 `…12345` 보다 위에 있다.]
  2. [1행 Step 을 `…1234 ~ …1235` 로 선택 → "+ 행 추가" → 2행 같은 위치·제품·조리법 → 2행 Step 시작을 같은 접두어의 `…12345` 로 선택 후 다른 칸 클릭]
     → [기대 결과: 2행 Step 시작 칸 빨간 테두리 + "1행 Step 구간(…1234~…1235)과 겹칩니다…" 토스트. "다음" 도 막힌다.] ※ 수정 전에는 통과됐다.
  3. [한 행 Step 을 `…12345 ~ …1235` 로 선택] → [기대 결과: 오류 없음.] [반대로 `…1235 ~ …12345`] → [기대 결과: "Step 끝의 stepseq가 시작보다 앞섭니다…".]
- ⚠️ **주의**
  - 이미 저장된 임시저장·반려 문서도 다시 열어 "다음" 을 누르면 새 규칙으로 검증된다 — 예전 규칙으로 통과하던 행(예: 1행 `…12345~…12399`, 2행 시작 `…1235`)이 겹침으로 막힐 수 있다(의도된 동작).
  - 뒤에 0 만 더 붙은 값(`…1234` 와 `…12340`)은 같은 번호로 본다 — 1행 끝 `…1234`, 2행 시작 `…12340` 이면 경계 겹침 오류.

### 기능 추가 (2026-10-19 — 상세 보기 '모든 이력 확인' + 이력 추적이 없던 항목 추적)
- **배경**: 상세 보기의 '이력 확인'은 결재 진행 중 화면에서 **직전 회차와만** 비교한다. 그래서 값이 되돌아온 변경(A→B→A)과
  **지워진 행**은 보이지 않았다. 화면에는 보이지만 이력을 아예 추적하지 않는 항목도 있었다.
- **1단계 — 추적하지 않던 항목에 변경 강조 + '이력 확인' 추가** (`PagedDetailView.tsx`)

  | 탭 | 항목 | 이력 형태 |
  |---|---|---|
  | R | Inter(화면 라벨 '3번') | 칸 값 비교(`buildInterValue` — 화면 표시 문구와 같은 함수) |
  | R | MAP 삭제 이유 | 빨간 테두리만 있고 누를 수 없던 것에 버튼 추가. 서식(HTML)을 뺀 글자로 비교(`htmlToText`) |
  | 의뢰 상세 | ADI CD 변경 스텝 | 표 블록(`buildAdiCdStepsTable`) |
  | 의뢰 상세 | ADI CD 동일 변경 적용 대상 | 표 블록(`buildAdiCdTargetsTable`, 추가 대상이 없으면 표 없음 = 카드 노출 조건과 같음) |
  | 의뢰 상세 | 병합 결과(변경전/변경후 확정 짝) | 표 블록(`buildMergePairsTable`). '없음'(직접 입력, `merge_ref_mode='none'`) 문서는 화면 표(`MergePairsTable` manualOnly)처럼 Layer 열을 뺀다 |

  - 새 항목은 저장 필드가 아니라 **화면 표시값**으로 비교한다(`isValueChanged`). 화면에 안 보이는 잔여 값(예: Inter NO 인데 `inter_xs` 만 다름,
    ADI CD 스텝의 행 id)만 다르면 변경이 아니다. 진행 중=직전 회차 대비 / 이력 조회=한 번이라도(기존 `historyMode` 규칙 그대로).
  - 표 블록 이력은 흐름도 이력과 같은 방식의 `renderTableBlockHistory`(진행 중 변경 전/후, 이력 조회 회차별)로 연다. 흐름도 코드는 그대로 두었다.
  - MAP 삭제 이유의 **빨간 테두리 판정은 종전대로 저장값(HTML) 비교**다. 서식만 바뀐 경우에는 테두리가 뜨고 이력 창의 전/후 글자는 같게 보일 수 있다.
  - 제외(사용자 결정): 상신 메모(`reference_materials` — 회차 스냅샷에 저장되지 않아 과거 값이 없음), Validation System(회차와 무관하게 결재 중 변경되는 값, 별도 변경 표시가 있음).
- **2단계 — 탭별 '모든 이력 확인' 창** (`TabAllHistoryModal`)
  - 의뢰 상세 · R · J-ayer · O-ayer · 뼈찜 · 기타 탭의 `📊 export` **바로 옆**에 `🕘 모든 이력 확인` 버튼. **항상 보이며** 결재 현황·이력 조회 모두 같다
    (두 화면이 같은 `PagedDetailView` 를 쓴다). 결재 경로 탭에는 export 가 없어 버튼도 없다.
  - 창은 **그 탭의 변경만** 인접 회차 구간(`1차 제출 → 2차 제출`, …, `직전 → 현재 (최신)`)마다 모아 보여준다. 구간 제목 옆 시각은 그 구간의
    재상신 시각(이전 회차 스냅샷 `timestamp`)이다. 변경이 없는 구간은 `변경 없음` 한 줄, 재상신 이력이 없으면 안내 문구 한 줄.
  - 표 밖 항목: `항목 | 변경 전 | 변경 후`. 표 항목(흐름도·ADI CD·병합 결과·TBV/TLV·Final GDS)은 열이 많아 **변경 전 위 / 변경 후 아래**로 쌓는다.
  - J/O/뼈찜 행: **신규 / 변경 / 삭제** 배지 + 원본 표 형식 전/후 2행(변경은 바뀐 칸만 강조). 행 짝짓기·비교 컬럼은 기존 행 이력과 같은
    `matchPrevRows`·`JAYER/OAYER/BB_DIFF_FIELDS` 다. 행 번호는 신규·변경=그 회차 표 위치(`N행`), 삭제=이전 회차 표 위치(`이전 N행`).
    **삭제 표시는 이 창에만** 있고 기존 행 '이력 확인'은 바뀌지 않았다.
  - **화면 표시 조건과 무관하게 저장값이 바뀌었으면 모두 보여준다**(사용자 결정). 예: MAP 목적 NEW 라 화면에 없는 '원본 라인' 값이 바뀐 경우.
  - 탭별 비교 대상(`allHistSpecs`): 의뢰 상세=요청 목적·라인·조합법·제품 이름·조리법·고객/업체명·고객 요구사항·뼈찜 현황·변경 목적·제품 담당자·
    CC 적용 여부·ADI CD 적용 대상/스텝·흐름도·병합 결과 / R=MAP 목적·원본 라인/Part ID·MAP 삭제 이유·지도 편차·예외 구역·엠샷·생산 정보·Final·
    Inter·Map Option / J-ayer=행 / O-ayer=행 + Partial Shot·TBV/TLV 두께·TBV/TLV / 뼈찜=행 / 기타=없음(항상 `변경 없음`).
    값 생성기는 각 항목의 '이력 확인'과 같은 함수를 쓴다.
  - 창을 닫으면 상태(`allHistTab`)가 초기화된다. 상세 모달을 닫아도 초기화된다(`Modal` 이 닫히면 내용을 렌더하지 않아 `PagedDetailView` 가 언마운트된다).
- **i18n**: `request.all_history_btn` / `all_history_title` / `all_history_no_rounds` / `all_history_section` / `all_history_row_no` /
  `all_history_prev_row_no` / `all_history_row_added` / `all_history_row_changed` / `all_history_row_removed` / `all_history_col_before` /
  `all_history_col_after` (ko·en 동시 추가). 백엔드·API·저장 형식·결재 흐름 변경 없음.
- **테스트**: `PagedDetailView.untrackedHistory.test.tsx`(10건 — 새 추적 항목 강조·모달, 잔여 값 비강조, 이력 조회 A→B→A, '없음' 병합 문서 Layer 열 제외),
  `PagedDetailView.allHistory.test.tsx`(15건 — 6개 탭 버튼, 이력 없음 안내, 닫기, A→B→A 두 구간, 변경 없음, 행 신규/변경/삭제, 조건부 항목,
  Inter, 기타 탭, 이력 조회). main 병합(2026-10-20) 후 프론트 42 suites / 580건, 백엔드 `manage.py test api` 735건 통과, `tsc --noEmit` 에러 0.
  실제 컴포넌트를 가짜 데이터로 띄워 화면 캡처로도 확인.
- **수동 검증 시나리오** (재상신이 2번 이상 된 의뢰서 필요 — 반려 → 수정 → 재상신을 반복해 만든다):
  1. [결재 현황 → 의뢰서 행 클릭 → 상세 모달 '의뢰 상세' 탭] → [기대 결과: '기본 정보' 카드 우측에 `📊 export` 와 `🕘 모든 이력 확인` 이 나란히 보인다.
     R · J-ayer · O-ayer · 뼈찜 · 기타 탭도 export 옆에 같은 버튼이 있다.]
  2. [1차에 라인 A → 2차에 B → 3차(현재)에 A 로 되돌린 문서에서 '모든 이력 확인'] → [기대 결과: `1차 제출 → 2차 제출` 구간에 라인 A→B,
     `2차 제출 → 현재 (최신)` 구간에 라인 B→A 가 각각 보인다. 화면의 라인 칩에는 빨간 테두리가 없다(직전 대비 같으므로 — 종전과 같음).]
  3. [J-ayer 행 하나를 지우고 재상신한 문서 → J-ayer 탭 '모든 이력 확인'] → [기대 결과: 그 구간에 `삭제 · 이전 N행` 과 지운 행 값, 변경 후 `(없음)`.]
  4. [Inter 를 YES→NO 로 바꿔 재상신한 문서 → R 탭] → [기대 결과: '3번' 칸 빨간 테두리 + '이력 확인' → 변경 전 `INTER 적용 / …`, 변경 후 `-`.]
  5. [ADI CD 변경 문서에서 스텝·적용 대상을 바꿔 재상신 → 의뢰 상세 탭] → [기대 결과: 두 카드 빨간 테두리 + '이력 확인' → 변경 전/후 표, 바뀐 칸만 강조.]
  6. [재상신 이력이 없는 문서에서 '모든 이력 확인'] → [기대 결과: "재상신 이력이 없어 비교할 이전 회차가 없습니다." 한 줄.]
  7. [이력 조회 → 같은 문서 상세] → [기대 결과: 같은 버튼·같은 창. 화면 강조는 이력 조회 규칙(한 번이라도 바뀜) 그대로.]
  - 실패 신호: 버튼을 눌렀는데 아무 창도 안 뜸 / 바꾸지 않은 항목이 창에 나옴 / 기존 '이력 확인' 창 내용이 종전과 달라짐.

### 기능 변경 (2026-10-21 — 결재 상세 흐름도: Step 칸에 stepseq 미표시, Layer ID 만)

- **의도(사용자)**: 결재 현황 의뢰 상세 모달의 흐름도 표가 stepseq 때문에 복잡해 보인다 — 결재자에게는 Layer ID 만 보이면 된다.
- **범위(사용자 결정)**: 결재 상세 흐름도 표 + 흐름도 '이력 확인' 창 + 상세 내보내기(엑셀). 2026-10-16 의 stepseq 표기를 이 세 곳에서 되돌린다.
  - 표시: `L01 AAAA1234 ~ L03 AAAA1238` / `L01 (AAAA1234) ~ L03 (AAAA1238)` → 모두 `L01 ~ L03`.
  - **유지**: 작성 화면 STEP1 의 Step 입력칸 stepseq 표시·목록의 stepseq·순서 검증, 저장 형식(`step_from_seq`/`step_to_seq` 계속 저장), 의뢰서 제목(원래 Layer 만).
  - `PagedDetailView` 는 결재 현황·이력 조회·홈 상세 보기가 함께 쓰므로 세 화면 모두 같이 바뀐다.
- **구현**: `RequestPage/helpers.ts` `formatFlowStepText` 가 stepseq 를 빼고 `L01 ~ L03` 만 만든다(인자 타입 `Pick<FlowChartRow, 'step_from' | 'step_to'>`).
  `PagedDetailView.tsx` 의 `FlowStepCell`(회색 `.flow-step-seq`)을 없애고 표 Step 칸도 이 함수로 그린다. 이력 확인 창(`buildFlowTable`)·
  `utils/detailExport.ts` 는 원래 이 함수를 쓰므로 코드 변경 없이(주석만 갱신) 함께 바뀐다. 백엔드·i18n·저장 형식 변경 없음.
- **이력 확인 창 영향**: 회차 비교가 표시 글자 기준이므로 ① stepseq 유무만 다른 회차(이 기능 이전 문서)가 '변경됨' 으로 강조되던 것이 사라지고,
  ② Layer 는 같고 stepseq 만 바뀐 행은 창에서 강조되지 않는다. 카드의 빨간 테두리(`computeDetailDiff`, flow_chart JSON 비교)는 종전대로다.
- **테스트**: `helpers.test.ts` `formatFlowStepText` 2건 기대값 변경, `components/PagedDetailView.flowStepseq.test.tsx` 2건을 "stepseq 미표시" 로 변경
  (수정 전 코드에서 4건 실패 → 수정 후 통과 확인). 프론트 43 suites / 592건 통과, `tsc --noEmit` 에러 0.
  실제 화면(개발 서버 + 임시 sqlite DB)에서 결재 현황 → 의뢰 상세 흐름도 표·이력 확인 창을 수정 전/후 스크린샷으로 비교했고,
  `export` 로 받은 엑셀 흐름도 Step 열이 `L01 ~ L03` 인 것을 확인했다.
- **수동 검증 시나리오**:
  1. [결재 현황 → stepseq 를 골라 작성한 의뢰서의 제목 클릭 → '의뢰 상세' 탭 흐름도 표] → [기대 결과: Step 칸이 `L01 ~ L03` 처럼 Layer ID 만.
     실패 신호: Layer 뒤에 작은 회색 `AAAA1234` 가 보인다.]
  2. [흐름도를 바꿔 재상신한 문서에서 흐름도 카드의 '이력 확인'] → [기대 결과: 변경 전/후 표의 Step 칸이 `L01 ~ L03`(괄호 stepseq 없음).]
  3. [같은 상세 화면 `export`] → [기대 결과: 엑셀 흐름도 표 Step 열이 `L01 ~ L03`.]
  4. [이력 조회 / 홈에서 같은 문서 상세 보기] → [기대 결과: 1과 같이 Layer ID 만.]
  5. [`/request` → STEP1 흐름도 Step 칸에서 Layer 선택] → [기대 결과: 입력칸 오른쪽 작은 회색 stepseq 는 **그대로** 보인다(변경 없음).]

### 버그 수정 (2026-10-21 — J/O 표 재조회로 행 id 가 전부 바뀐 회차: 끼어든 행 아래가 한 칸씩 밀려 '변경'으로 잡히던 문제)
- **증상**: 진행 중 문서의 JOB FILE layer 탭에서, 실제로 바뀐 행은 2개인데 56행에 변경 강조·'이력 확인'이 떴다.
  '이력 확인' 내용도 한 칸 밀린 값끼리의 비교였다.
- **원인**: 편집 중 조리법 변경 등으로 J/O 를 다시 조회하면(`RequestPage/index.tsx` 의 조리법 effect → `fetchJobFileLayerAndPopulateJayer` /
  `fetchOvlLayerAndPopulateOayer`) 모든 행이 **새 id**(`genId()`)로 다시 만들어진다. 이전 회차와 겹치는 id 가 0개라 `matchPrevRows` 가
  **위치(index)로** 짝지었는데, 원본에 행이 중간에 끼어 있으면 그 아래 행이 전부 한 칸씩 밀려 비교됐다.
- **변경** (`PagedDetailView.tsx`): 겹치는 id 가 **하나도 없을 때만** J-ayer·O-ayer 는 내용으로 짝짓는다(`matchPrevRowsByContent`).
  1. `process_id + PP` 가 같은 이전 행
  2. 1에서 짝이 없으면 `process_id + Layer` 가 같은 이전 행(1에서 안 쓰인 이전 행만 대상) — PP 만 바뀐 행이 '변경'으로 묶인다
  3. 그래도 없으면 현재 행=**신규**(변경 전 `(없음)`), 남은 이전 행=**삭제**('모든 이력 확인' 창에만 표시)
  - 값은 앞뒤 공백을 무시한다. 키 값 중 하나라도 비면 그 단계에서는 짝짓지 않는다(빈 PP 끼리 묶이지 않게).
  - 같은 키가 여럿이면 등장 순서대로 하나씩 짝짓는다.
  - **겹치는 id 가 하나라도 있으면 종전과 완전히 같다**(id 로만 짝지음 — 지우고 같은 내용으로 다시 추가한 행은 '신규', 사용자 결정).
  - **뼈찜 표는 대상이 아니다** — 매칭 키(`LAYER_ROW_MATCH_KEYS`)를 넘기지 않아 위치 폴백을 유지한다(사용자 결정: J/O 규칙을 먼저 정한 뒤 별도 검토).
  - 같은 함수를 쓰는 세 곳이 함께 바뀐다: 진행 중 강조(`computeTableDiff`) / 이력 조회 강조·회차별 모달(`computeTableEverChanged`·`buildRowTimeline`) /
    '모든 이력 확인'(`RowHistorySpec.matchKeys` → `computeRowChanges`).
  - 표시용 비교만 바뀐다. 저장 데이터·API·결재 흐름 변경 없음. 이미 상신된 문서에도 바로 적용된다.
- **테스트**: `PagedDetailView.rowMatch.test.tsx`(10건 — 끼어든 2행만 강조, 신규 행 `(없음)`, PP 만 바뀐 행 Layer 매칭, 빈 PP 미매칭,
  같은 PP 순서 매칭, 이력 조회 모드, '모든 이력 확인' 신규/삭제, id 일부 겹침 시 종전 동작, O-ayer, 뼈찜 위치 폴백 유지).
  수정 전 코드로 돌리면 버그 재현 7건 실패 / 동작 유지 3건 통과. 수정 후 프론트 43 suites / 592건 통과, `tsc --noEmit` 에러 0.
  main 병합(2026-10-22, 흐름도 stepseq 미표시 #627 포함) 후 프론트 44 suites / 602건 통과, `tsc --noEmit` 에러 0.
- **수동 검증 시나리오** (재상신 이력이 있는 문서 필요):
  1. [결재 현황 → 보고된 문서(3차 재상신, JOB 행 id 전부 바뀐 문서) 행 클릭 → 상세 모달 'J-ayer' 탭] →
     [기대 결과: 변경 강조·'이력 확인' 버튼이 새로 끼어든 행(SP 5.55 / 5.65)에만 있다. 그 아래 행에는 없다.]
  2. [위 1의 강조 행 '이력 확인' 클릭] → [기대 결과: 변경 전 칸이 모두 `(없음)`, 변경 후에 그 행 값.]
  3. [같은 탭 '🕘 모든 이력 확인' → `2차 제출 → 현재 (최신)` 구간] → [기대 결과: `신규` 2건만(그리고 원본에서 빠진 행이 있으면 `삭제 · 이전 N행`).
     `변경 N행` 이 수십 건 나오지 않는다.]
  4. [O-ayer 탭에서도 1~3 반복] → [기대 결과: 같은 규칙.]
  5. [재작성 → 셀 하나만 고쳐 재상신(다시 조회 없음)한 문서] → [기대 결과: 종전과 같이 고친 행만 강조(id 매칭 경로라 동작 변화 없음).]
  6. [이력 조회 → 승인 완료된 같은 유형의 문서] → [기대 결과: 강조 행이 실제로 바뀐 행뿐. 회차별 모달도 밀린 값이 아니다.]
  - 실패 신호: 다시 조회한 문서에서 끼어든 행 아래 행들이 여전히 강조됨 / '이력 확인' 전후 값이 한 칸 어긋남 / 뼈찜 탭 동작이 종전과 달라짐.

### 기능 추가 (2026-10-28 — 상세 모달 'XXXXXX' 페이지: 상신 시점 스냅샷 표 + 회차 이력)
- **(2026-12-28)** 이 페이지에 하위 탭 **'정규'**(J-ayer ↔ XXXXXX 매칭, P팀 수정)가 생겼다. 아래의 표·이력은 첫 하위 탭 'XXXXXX' 로 그대로 남아 있다.
  키워드(`.env` `JAYER_EXTRA_MATCH_SD_KEYWORDS`)를 비우면 하위 탭 자체가 없다. 상세는 `docs/APPROVAL.md` "XXXXXX '정규' 매칭".
- **요청(의도)**: 결재자가 상신 시점의 XXXXXX(`STEP_EXTRA_EQPTYPE`, 임시값) 스텝 목록을 J-layer·O-layer 처럼 표로 확인할 수
  있게 한다. **조회 전용**(편집 없음). 재상신을 거듭해도 회차별로 무엇이 바뀌었는지 J/O-layer 와 같은 방식으로 본다.
  이 기능 배포 이전 회차·문서는 신경 쓰지 않는다(안내 문구도 넣지 않는다 — 사용자 결정).
- **데이터 출처**: 이미 상신 계열 액션(submit/resubmit/requester-resubmit/peer-submit)마다 백엔드가 캡처하던
  `RequestDocument.extra_layer_snapshot`(`layer_drift.capture_extra_layer_snapshot`, 2026-09-17 도입)을 그대로 쓴다.
  캡처·변경 감지 로직은 바꾸지 않았다.
- **변경**
  - `backend/api/serializers.py`: 상세 응답(`RequestDocumentSerializer`)에 `extra_layer_snapshot` 추가 — **행 목록(JSON 파싱 결과)**,
    읽기 전용(SerializerMethodField). 캡처 전(빈 문자열)·깨진 JSON·목록이 아닌 값이면 `[]`. **목록 응답에는 싣지 않는다**
    (`additional_notes` 를 목록에서 뺀 원칙과 같다).
  - `frontend/src/types/index.ts`: `ExtraLayerSnapshotRow`(스냅샷 한 행 — `_row_dict` 형식), `ExtraLayerRow`(표시용 행),
    `RequestDocument.extra_layer_snapshot?`, `HistorySnapshot.extraRows?` 추가.
  - `frontend/src/pages/RequestPage/index.tsx`: 편집 진입 시 불러온 문서의 `extra_layer_snapshot` 을 `prevParsedRef.extraRows` 에 보관하고,
    **반려 후 재상신으로 `history[]` 에 회차를 쌓을 때 `extraRows` 로 함께 넣는다**. 이후 백엔드가 상신 액션에서 새 스냅샷으로 덮어써도
    직전 회차 값은 history 에 남는다. J/O-layer 와 같이 history 가 쌓이는 경우(`shouldAddHistory`)에만 쌓는다 —
    peer-submit 등으로 스냅샷만 바뀐 경우의 이전 값은 남지 않는다(사용자 결정: J/O-layer 와 같게).
  - `frontend/src/pages/RequestPage/helpers.ts`: `toExtraLayerRows(rows, idPrefix)` — 스냅샷 행을 J-layer 앞 6개 컬럼 이름으로 옮긴다
    (`updated`→업데이트일(`formatUpdatedDate`), `processid`→조리법(공정ID), `stepseq`→SP, `descript`→SD, `layerid`→Layer, `recipeid`→PP).
    스냅샷에 id 가 없으므로 회차마다 다른 접두어로 임시 id 를 붙인다 → 회차끼리 id 가 겹치지 않아 **내용으로 짝짓는다**
    (J/O-layer 와 같은 `process_id+PP → process_id+Layer`, 2026-10-21 절 참고).
  - `frontend/src/components/PagedDetailView.tsx`: **O-ayer 정보 다음에 'XXXXXX' 페이지**를 추가한다(모든 문서 유형, 결재 현황·이력 조회·홈 상세 공통).
    - 표: 업데이트일 / 조리법 / SP / SD / Layer / PP(J-layer 앞 6개 컬럼). 데이터가 없으면 `데이터 없음`.
    - 제목 줄: `전체 N건` · `📊 export` · `🕘 모든 이력 확인`. 문서에 '변경 감지'가 있으면 J/O 페이지와 같은 조건으로 배지를 보이고, 누르면 기존 변경 감지 모달을 연다
      (모달은 종전처럼 '변경이 있는 첫 탭'을 먼저 연다 — XXXXXX 탭 우선 열기는 이번 범위 아님).
    - 회차 비교: 진행 중=직전 회차 대비 / 이력 조회=한 번이라도 바뀐 행을 강조하고 '이력 확인'(변경 전/후 · 회차별) 버튼을 단다.
      `extraRows` 가 **없는 회차(기능 배포 전)는 비교에서 뺀다** — 넣으면 모든 행이 '신규'로 잡힌다. 진행 중 모드는 직전 회차에 `extraRows` 가 없으면 비교하지 않는다.
    - 레이어 필터(공유 필터, ST 를 'X' 로 바꾸는 기능)·색상 적용은 **넣지 않는다**(사용자 결정 — XXXXXX 는 ST 컬럼이 없는 조회 전용 표).
  - `frontend/src/utils/detailExport.ts`: `exportExtraLayer`(탭 export, 시트 'XXXXXX') 추가, **전체 export 에 'XXXXXX' 시트를 'OVL 정보' 뒤에** 넣는다. 색상 없음.
  - `frontend/src/pages/ApprovalPage.tsx`: 가이드 투어용 `TOUR_PAGE_IDX.route` 6 → 7(OVL 뒤 페이지가 하나 늘어 결재 경로 인덱스가 밀림).
  - i18n(`ko.json`/`en.json` 동시): `request.extra_li`("XXXXXX"), `request.extra_row_history`("XXXXXX 행 변경 이력" / "XXXXXX Row Change History").
    실제 eqptype 이름이 확정되면 이 두 키의 문구만 바꾸면 된다.
- **저장 형식**: `additional_notes.history[].extraRows`(선택 키) 추가. 기존 history 항목에는 없다. 백엔드는 history 를 읽지 않는다.
- **테스트**
  - 백엔드 `ExtraLayerSnapshotSerializerTest`(4건 — 상세 응답 행 목록 / 캡처 전·깨진 값 `[]` / 목록 응답 미포함 / 읽기 전용).
  - 프론트 `PagedDetailView.extraLayer.test.tsx`(8건 — 6개 컬럼·값 매핑, 데이터 없음, 내용 매칭 강조, 이력 확인 전/후,
    배포 전 회차 비교 제외(진행 중·이력 조회), 모든 이력 확인 신규/변경), `requesterResubmitHistory.test.tsx` 에 `history[0].extraRows` 검증 추가
    (기능을 빼고 돌리면 이 검증이 실패함을 확인). `PagedDetailView.rowMatch.test.tsx` 의 BB 페이지 인덱스 4 → 5.
- **수동 검증 시나리오**
  1. [의뢰서 작성 → 라인·조리법이 XXXXXX 마스터에 행이 있는 값으로 상신] → [결재 현황 → 그 문서 행 클릭 → 상세 모달 'XXXXXX' 탭] →
     [기대: O-ayer 정보 오른쪽에 'XXXXXX' 탭이 있고, 상신 시점 XXXXXX 스텝이 6개 컬럼으로 보인다. `전체 N건` 이 행 수와 같다. ST·신규/차용 컬럼, 필터 버튼은 없다.]
  2. [그 문서를 반려 → 의뢰자가 수정 후 재상신(그 사이 XXXXXX 마스터가 바뀐 경우)] → [같은 탭] →
     [기대: 바뀐/새로 생긴 행만 빨간 테두리 + '이력 확인'. 누르면 변경 전/후가 보인다. 중간에 행이 끼어도 아래 행이 밀려 강조되지 않는다.]
  3. [같은 탭 '🕘 모든 이력 확인'] → [기대: `1차 제출 → 현재 (최신)` 구간에 신규·변경·삭제 행이 모인다.]
  4. [`📊 export`] → [기대: 'XXXXXX' 시트 1장(6개 컬럼)]. [모달 우측 상단 `📊 전체 export`] → [기대: 'OVL 정보' 다음에 'XXXXXX' 시트.]
  5. [변경 감지 배지가 있는 문서에서 XXXXXX 탭의 배지 클릭] → [기대: 기존 변경 감지 모달이 열리고, 'XXXXXX' 탭에 마스터 DB 변경 내역.]
  6. [이력 조회 → 완료 문서 → XXXXXX 탭 → 강조 행 '이력 확인'] → [기대: 회차별(1차 제출 / 현재) 값 표.]
  - 실패 신호: XXXXXX 탭이 없음 / 상신했는데 항상 `데이터 없음`(아래 주의 참고) / 재상신 후에도 강조가 전혀 없음(history 에 `extraRows` 가 안 쌓임) /
    배포 전에 쌓인 회차 때문에 모든 행이 '신규'로 강조됨.
- **주의(발견 보고, 미수정)**: 스냅샷 캡처(`layer_drift.EXTRA_MODEL_MAP`)는 `'line1'` 형식 키를 쓰는데, 의뢰서의 `detail.line` 은
  화면 표기(`'라인1'`, `OPTION_LINE`)다. 재현 결과 `detail.line='라인1'` 이면 스냅샷이 **0건**, `'line1'` 이면 정상 캡처된다.
  이 경우 XXXXXX 페이지는 항상 `데이터 없음` 이다(J/O 자동 채움 조회 `job-file-layer`/`ovl-layer` 도 같은 맵을 쓴다). 사용자 결정 대기.

### 기능 변경 (2026-11-09 — 잠긴 문서도 요청 기준에 따른 요청 목적 변경 허용 + 요청 목적 확인 모달 '확인' 단일화)

- **배경(사용자 보고)**: R 합의 후 반려된 '신규' 문서에서 J·O 표 요청 기준을 차용으로 바꾸고 STEP4→5 에서 요청 목적 확인
  '적용'을 누르면 요청 목적이 '차용'으로 바뀌는데, 요청 목적이 MAP 정보 잠금 대상(`MAP_LOCK_STEP1_FIELDS`)이라
  재상신 저장(PATCH)이 400(`MAP 정보 검토(RFG)가 완료된 뒤에는 …`)으로 막혔다. 로컬 sqlite + 실제 프론트/백엔드로
  화면 재현해 확인했다(확인 모달이 잠금 여부를 보지 않음 → 잠긴 STEP1 에 '차용'이 선택된 채 상신 400).
- **의도(사용자)**: 신규·차용·신규+차용 은 J·O 요청 기준이 바뀌면 따라 바뀌어도 된다. 요청 목적 버튼으로 직접 고르는 것은
  지금처럼 막고, 요청 기준 변경으로 인한 변경만 허용한다. 요청 목적 확인 모달은 취소를 없애고 '확인'으로 무조건 변경한다.
- **동작**:
  - 서버 `RequestDocument.changed_map_info_fields(new_detail, new_notes)` — 요청 목적이 바뀌었어도 ① 변경 전·후가 모두
    `NOC_PURPOSE_GROUP`(신규/차용/신규+차용)이고 ② 변경 후 값이 같은 요청(`new_notes`)의 J·O 표로 계산한 값
    (`RequestDocument.expected_request_purpose`, 프론트 `computeExpectedRequestPurpose` 와 같은 규칙)과 같으면 잠금 위반으로
    보지 않는다. 그 외(표와 다른 값으로 직접 API 호출, 기타·Only MAP 등 그룹 밖)는 기존대로 400. 라인~조리법·MAP 정보 잠금은 그대로.
  - `views.py` `RequestDocumentViewSet.update` 가 파싱한 `additional_notes` 전체를 `new_notes` 로 넘긴다.
  - 프론트: STEP1 요청 목적 버튼 잠금(`Step1` disabled + `request.step1_locked_notice`)은 그대로. 요청 목적 확인 모달은
    '확인'만 있고 확인·닫기 모두 계산값으로 바꾼다(위 `step 4→5` 요청 목적 확인 관문 절).
- **알려진 한계(사용자 결정: 고려하지 않음)**: 잠긴 문서에서 요청 기준을 전부 기등록·layer삭제·미진행으로 바꾸면 계산값이 '기타'라
  모달이 '기타'로 강제 변경하고 서버는 400 으로 막는다. '기타'로 상신된 문서는 J·O 표에 행 추가 버튼이 없어
  기타 → 신규/차용 방향은 생기지 않는다(사용자 설명).
- **영향 파일**: `backend/api/models.py`, `views.py`, `tests.py`, `frontend/src/pages/RequestPage/index.tsx`,
  `refDocStConfirm.test.tsx`(취소 → 확인 클릭으로 수정), `locales/ko.json`·`en.json`. 마이그레이션 없음.
- **검증**: 백엔드 `manage.py test api` 885건 OK(신규 4건 — `MapInfoLockAfterApprovalHistoryTest` 의
  `test_purpose_follows_rows_within_noc_group_allowed`·`test_purpose_not_matching_rows_rejected`·
  `test_purpose_outside_noc_group_rejected`·`test_expected_request_purpose_matches_frontend_rules`).
  프론트 `npm test` 54 suites·700건 통과, `tsc --noEmit` 에러 0. 로컬 sqlite + 빌드한 프론트로 같은 시나리오를 Playwright 로
  다시 돌려 확인 모달에 '확인'만 있고, 재상신 PATCH 200 후 상신되는 것을 캡처했다.
  결재 케이스 러너는 로컬에 JOB FILE 마스터 데이터가 없어 실행하지 못했다(결재 액션·결재선 생성 로직은 바꾸지 않음).
- **수동 검증 시나리오**:
  1. 결재 현황 → R 합의 이력이 있는 반려 문서(요청 목적 '신규') → '수정·재상신' → STEP1 요청 목적 버튼이 비활성인지 확인.
  2. STEP3 J-ayer '요청 기준: 전체 차용', STEP4 O-ayer '전체 차용' → '다음' → '요청 목적 확인' 창에 **'확인' 버튼 하나만**
     있고 문구가 "'차용'(으)로 변경합니다" 이면 정상(취소 버튼이 보이면 실패).
  3. '확인' → STEP5 → '상신하기' → 동료 PL 지정 → '상신하기' → 성공 토스트 + 결재 현황에서 상태가 진행 중으로 바뀌면 정상.
     "MAP 정보 검토(RFG)가 완료된 뒤에는 …" 400 토스트가 뜨면 실패.
  4. STEP1 로 돌아가면 요청 목적이 '차용'으로 표시되지만 버튼은 여전히 비활성이어야 한다(직접 선택 불가).

### 문구 수정 (2026-11-23 — 중단 문서 편집 화면 제목: '수정·재상신' → '수정 후 재개')

- **문제**: 중단(PAUSE) 문서를 결재 현황 [▶ 수정 후 재개]로 열어도 편집 화면 제목·안내가 반려 문서와 같은
  "의뢰서 수정·재상신 / 내용을 수정한 후 재상신하면 반려 단계부터 다시 검토됩니다."로 나왔다. 실제 동작은 재개
  (중단 당시 진행 중이던 구역부터 다시 진행, 그 구역은 처음부터 재합의 — `docs/APPROVAL.md` Case M)라 오해 소지가 있었다
  (로컬 앱 재현·스크린샷 확인, 사용자 결정으로 수정). 하단 버튼은 이미 '▶ 수정 후 재개'였다.
- **변경**: `RequestPage/index.tsx` 페이지 제목 — `isResumeMode`(편집 문서 status 가 `pause`)면
  `request.resume_edit_title`("의뢰서 수정 후 재개") / `request.resume_edit_subtitle`("내용을 수정한 뒤 재개하면 중단 당시
  진행 중이던 구역부터 결재가 다시 이어집니다. 그 구역은 처음부터 다시 합의합니다."). 반려·PL 수정 문서는 종전 문구 그대로
  이되, 코드에 한글로 박혀 있던 문구를 `request.edit_title`·`request.edit_subtitle` 키로 옮겼다(ko 화면 표시는 동일, en 은 영문).
- **테스트**: `RequestPage/pauseResumeDisabledRows.test.tsx` '편집 화면 제목' 2건(PAUSE → 재개 문구, 반려 → 재상신 문구).
  PAUSE 쪽은 수정 전 코드에서 실패함을 확인.
- **수동 검증**: 결재 현황 → PAUSE 문서 → [▶ 수정 후 재개] → 상단 제목이 "의뢰서 수정 후 재개", 안내에 "반려 단계부터"가
  없으면 정상. 반려 문서 [수정·재상신] 은 종전 문구.

### 문구 수정 (2026-11-30 — 중단 문서 버튼: 이동 '▶ 수정 후 재개' → '▶ 수정', 제출 → '재상신')

- **문제(사용자 결정)**: 결재 현황 상세 모달·홈의 [▶ 수정 후 재개]는 누르면 편집 화면으로 이동만 하는데 '재개'라는 말 때문에
  바로 재개되는 것처럼 읽혔다.
- **변경**: 이동 버튼(결재 현황 상세 모달 `ApprovalPage.tsx`, 홈 표 행·상세 모달 `HomePage.tsx` `getHomeEditActions` 키
  `resume` → `resume_edit`)은 새 키 `approval.resume_edit`("▶ 수정" / "▶ Edit"). 편집 화면(`RequestPage`)의 하단 제출 버튼과
  제출 확인 창 제목·최종 버튼은 코드 변경 없이 기존 키 `approval.resume` 값만 "재상신" / "Resubmit" 으로 바꿨다
  (버튼은 "📤 재상신"). 상단 제목 `request.resume_edit_title`("의뢰서 수정 후 재개")·확인 창 안내는 그대로.
- **테스트**: `HomePage.editResubmit.test.tsx` 의 키·버튼 이름을 `resume_edit` 로 맞췄다.
- **수동 검증**: 결재 현황 → PAUSE 문서 행 → 상세 모달 하단 [▶ 수정] → 편집 화면 마지막 단계 하단 [📤 재상신] →
  확인 창 제목 "재상신"·최종 버튼 "📤 재상신"이면 정상. 홈 '나의 의뢰 현황'의 PAUSE 행·상세 모달 버튼도 [▶ 수정].

### 기능 변경 (2026-11-27 — CC 적용 여부(`mshot_change_cc`) MAP 정보 잠금·R/O 재합의 제외)

- **배경(사용자 결정)**: CC 적용 여부는 상세 모달에서 MAP 정보(R) 탭이 아니라 '의뢰 상세' 탭에 있는 항목이라 R팀과 관계가 없다.
  R 합의 후 반려된 문서에서도 바꿀 수 있어야 하고, 바꿔도 R·O 가 다시 합의할 필요가 없다.
- **백엔드**: `RequestDocument.MAP_INFO_NOT_REVIEWED_FIELDS = ('mshot_change_cc',)` / `MAP_INFO_REVIEWED_FIELDS` 신설.
  잠금(`changed_map_info_fields`)·R 생략(`_should_skip_r_stage`)·O 생략(`o_review_content_same`)이 `MAP_INFO_REVIEWED_FIELDS` 로 비교한다.
  `MAP_INFO_FIELDS` 는 `mapInfoDefaults()` 와 같은 키 목록 계약 때문에 그대로 둔다(2026-09-21 후속2 항목 참고 — 그 항목의
  "잠금 우회" 회귀 테스트는 이번 결정으로 '잠금 상태에서도 200'으로 기대값이 바뀌었다).
- **프론트(`StepMap.tsx`)**: 잠금을 영역 전체 `<fieldset disabled>` 1개(2026-11-10) → 구간별 `MapInfoLockArea` 로 나눴다
  (display:contents fieldset, 잠기면 `disabled` + `.map-info-locked > *` 흐림·마우스 차단 — `global.css`). CC 선택칸만 구간 밖이라
  잠긴 문서에서도 같은 자리에서 선택할 수 있다. 레이아웃·i18n 변경 없음.
- **테스트·수동 검증**: `docs/APPROVAL.md` "CC 적용 여부 — 잠금·R/O 재합의 제외 (2026-11-27)" 절.

### 기능 변경 (2026-11-28 — 개인 필터 서버 저장)

- **배경(사용자 결정)**: STEP3(J)·STEP4(O) 개인 필터가 localStorage 에만 있어 PC 에 문제가 생기면 모두 사라졌다. 결재 상세 색상 필터와 함께
  서버에 사용자별로 저장한다. 모델·API·자동 이전 규칙 전체는 `docs/APPROVAL.md` **§13-8**(kind `'filter'`).
- **동작 변화 없음**: 필터는 여전히 버튼을 눌렀을 때만 적용되고(일회성 st='X' 기록), 공유 필터 자동 적용(§12)과 무관하다. 목록 순서는 추가한 순서.
- **프론트(`RequestPage/index.tsx`)**: 마운트 시 `loadPersonalLayerFilters('filter', 'J'|'O')` 로 불러오며(가이드 투어 제외), 옛 키
  `jayerFilterSets`/`oayerFilterSets` 의 목록은 서버에 덧붙여 올리고 지운다. 더 옛 키 `jayerFilterWords`/`oayerFilterWords` 는 종전처럼 먼저
  `jayerFilterSets` 형태('기존 필터')로 바꾼 뒤 같은 이전을 탄다. 추가·수정은 `savePersonalFilter`, 삭제·전체 삭제는 API 호출 후 목록 갱신
  (실패 시 에러 토스트, 관리 창 입력 유지).
- **i18n(ko/en 동시)**: `request.personal_filter_load_error`·`personal_filter_save_error`·`personal_filter_delete_error`·
  `personal_filter_migrated`·`personal_filter_migrate_error`.
- **테스트**: `RequestPage` 테스트 중 `api/client` 를 직접 mock 하는 `adiCdUnregisteredAndVs`·`errorScrollTarget`·`productOptionsBroadValidity`
  에 `personalLayerFiltersAPI` 빈 목록 mock 을 추가했다(없으면 '불러오지 못했습니다' 토스트가 검증하던 토스트를 가린다). 다른 RequestPage 테스트의
  mock 에는 넣지 않았다 — 그 테스트들은 토스트를 검사하지 않아 통과하지만, 앞으로 에러 토스트를 검사하는 테스트를 만들 때는 같은 mock 이 필요하다.
- **수동 검증**:
  1. [이전] 개발자도구 Local Storage 에 `jayerFilterSets` 가 있는 PC 에서 의뢰서 작성 → 기대: "서버로 옮겼습니다" 토스트, 키 삭제,
     STEP3 필터 버튼 목록이 그대로.
  2. [추가] STEP3 '필터 관리' → 키워드 입력 → 추가 → 새로고침 후 다시 의뢰서 작성 STEP3 → 기대: 필터 버튼이 남아 있다. 다른 PC 에서도 보인다.
  3. [적용] 그 필터 버튼 클릭 → 기대: 매칭 행이 st=X 로 바뀌는 종전 동작 그대로.
  4. [삭제] 삭제·전체 삭제 → 새로고침 후에도 사라져 있다. STEP4(O) 도 같은 순서로 확인.

### 버그 수정 (2026-12-01 — 'MAP 삭제' 전환 시 예외 구역 값이 남아 숨은 값으로 영업/기술지원 합의자가 필수가 되던 문제)

- **증상(재현 확인)**: 다른 요청 목적에서 예외 구역을 '변경 있음' + 기본값과 다른 값(예: 350)으로 둔 뒤 STEP1 에서 `MAP 삭제` 로 바꾸면,
  `applyMapOnlyScope` 가 `map_type`·삭제 이유만 초기화하고 `ea_change`/`ea_value` 는 그대로 남겼다. MAP 삭제 모드는 예외 구역 입력칸을
  렌더하지 않으므로(`StepMap.tsx` `isMapReasonMode`) 사용자는 값을 볼 수도 되돌릴 수도 없는데, `requiresSalesAgreer`(프론트)·
  `requires_sales_agreer()`(백엔드)는 이 값으로 합의자 지정(또는 미지정 사유)을 필수로 만들었다.
  - 재현(프론트 임시 테스트, 수정 전): 저장 payload `ea_change=변경 있음 ea_value=350`.
  - 재현(백엔드 임시 테스트): 같은 값의 MAP 삭제 문서 → SA 미지정 상신 400 / SA 지정 상신 시 `SA` 단계 생성.
- **수정(사용자 결정)**: `applyMapOnlyScope` 의 MAP 삭제 분기에서 예외 구역을 `변경 없음` + 기본값(`eaDefaultValue(only_prodc)`, 일반 300 /
  C가문 500)으로 되돌린다. ADI CD 변경이 진입 시 `mapInfoDefaults()` 로 MAP 정보 전체를 되돌리는 것과 같은 방식이다.
  필수 → 필수 아님 전환이므로 기존 자동 초기화(`salesAgreerAutoClear`)에 따라 지정 합의자·사유도 함께 비워진다.
- **범위 밖(그대로)**: 백엔드 `requires_sales_agreer()` 는 문서 유형으로 막지 않는다. 이 수정 이전에 값이 남은 채 **임시저장된** MAP 삭제 문서는
  다시 열어도 값이 그대로다(목적을 다른 것으로 바꿨다가 다시 MAP 삭제로 고르면 초기화된다).
- **수동 검증**:
  1. [재현 경로] 의뢰서 작성 → STEP1 요청 목적 `신규` → STEP2 예외 구역 `변경 있음` + 값 `350` → STEP1 로 돌아가 요청 목적 `MAP 삭제` 클릭
     (확인 모달이 뜨면 확인) → STEP2 에서 삭제 이유 입력 → `상신` 클릭 → 기대: 상신 모달에 '영업/기술지원 합의자' 칸이 **없다**.
     칸이 보이고 비우면 상신이 막히면 실패.
  2. [저장값] 같은 문서를 임시저장 → 결재 현황/임시저장 목록에서 다시 열어 요청 목적을 `신규` 로 바꾸고 STEP2 로 이동 → 기대: 예외 구역이
     `변경 없음`(300). `변경 있음 / 350` 이 보이면 실패.
  3. [C가문] Only MAP 에서 C가문 `Yes` + 예외 구역 `변경 있음 / 600` → `MAP 삭제` 로 전환 → 2번과 같이 확인 → 기대: `변경 없음`(500).

### 기능 변경 (2026-12-01 — STEP4 TBV/TLV 비고 표: No → ILS, TARGET 열 추가, '+ 추가' 누락 방지)

O팀 요청. STEP4 'OVL 정보' 탭의 TBV/TLV **비고** 표를 바꿨다.

- **열 이름 No → ILS**: `request.tbvtlv_no` 값만 바꿨다(ko/en 모두 "ILS"). 칸 내용은 지금처럼 자동 순번이다.
  같은 키를 쓰는 곳(작성 입력 표·추가된 항목·상세 보기·엑셀 내보내기)에 모두 반영된다.
  이력 비교 미니 표(`PagedDetailView.tsx` `buildTbvtlvTable`)는 'No' 를 글자로 박아 두었던 것을 같은 키로 바꿨다('X'·'Y' 는 그대로 — 사용자 결정).
- **TARGET 열 추가 (필수)**: 열 순서 `ILS / X / Y / TARGET / 사용 여부 / (삭제)`.
  - SD 묶음(항목)당 값 **하나**다. 행이 몇 개든 TARGET 은 첫 행에 `rowSpan`(행 수)으로 그린 **합친 칸 하나**다.
  - 저장: `tbvtlv_entries[].target?: string`(`types/index.ts`). 백엔드는 스키마 없는 JSON 저장이라 마이그레이션 불필요.
    이전 저장분은 `target` 이 없으므로 화면·엑셀에서 '—'/'-' 로 보인다(다시 검사하지 않는다).
  - 작성 중 값은 `index.tsx` `tbvtlvTarget` state → `Step3` prop(`tbvtlvTarget`/`setTbvtlvTarget`).
  - **필수**: '+ 추가' 때 TARGET 이 비어 있으면 추가하지 않고 표 아래에 `request.tbvtlv_target_required` 오류를 보인다
    (오류 키 `errors.tbvtlv_target`, 입력하면 지워진다). 추가 후 입력칸은 비워진다.
  - 상세 보기(`PagedDetailView.tsx`)·작성 화면 '추가된 항목' 표도 합친 칸으로 그린다.
  - 이력 비교 미니 표는 칸 합치기가 없어 **SD 묶음 첫 행에만** TARGET 을 적는다. 이력 문자열(`fmtTbvtlvEntries`)에도
    `TARGET:<값>` 을 넣어 TARGET 만 바뀌어도 변경으로 보인다(target 이 없는 이전 저장분 문자열은 그대로).
  - 엑셀(`detailExport.ts` `addOvlInfoSheet`): TARGET 열을 넣고 SD 묶음별로 **세로 병합**한다
    (표 블록 타입에 `mergeCols?: number[]` 추가 — 비고 표만 사용).
- **'+ 추가' 누락 방지 (`goToStep`)**: STEP4(O-ayer)를 지나갈 때(‘다음’·위쪽 단계 탭 클릭 모두) 작성 중인 비고가 있는데
  추가하지 않았으면 이동을 막는다 — 오류 토스트 `request.tbvtlv_pending_add` + STEP4 에 머물며 'OVL 정보' 탭으로 전환.
  - **'작성 중' 기준**: 어느 행이든 X 또는 Y 에 값이 있거나 TARGET 에 값이 있으면. 사용 여부(기본 O)·SD 선택만은 값이 아니다.
  - 비고 입력칸이 화면에 보일 때(정보 탭 잠금 `isMapOnlyScope` 아님 + 활성 O-ayer 행 SD 에 TBV/TLV 있음)만 검사한다 —
    TBV/TLV 행이 비활성이 돼 입력칸이 사라진 뒤 남은 값에 갇히지 않게 하기 위해서다.
  - 기존 두께/비고 미입력 확인 모달(`tbvtlvWarnModal`)보다 먼저 검사한다. 같은 TBV/TLV 행 판정을 `hasTbvtlvActiveRow()` 로 함께 쓴다.
- **SD 먼저 선택 (2026-12-01 추가)**: 'SD 선택 → 좌표 입력 → + 추가' 순서를 강제한다.
  - SD 를 고르지 않으면 비고 입력(X·Y·TARGET·사용 여부·행 삭제·'+ 행 추가')이 모두 잠기고,
    표 위에 `request.tbvtlv_select_sd_first` 안내가 보인다(남은 SD 가 없으면 안내는 숨긴다). 판정 `Step3.tsx` `tbvtlvNoteLocked`.
  - 잠긴 X·Y·TARGET 입력칸·사용 여부 선택 상자는 앱 공용 잠금 모양(`.form-control:disabled`·`AutocompleteInput` 과 같은
    배경 `var(--bg-secondary)`·투명도 0.6·커서 not-allowed)으로 보인다(`Step3.tsx` `tbvLockedInputStyle`). 버튼은 기존 `.btn:disabled`.
  - **다른 SD 로 바꿔 누르면** 선택만 바뀌고 작성 중 값은 유지된다(SD 가 여러 개일 때).
  - **선택된 SD 를 다시 눌러 끄면** 작성 중 값(행·TARGET·TARGET 오류)을 1행짜리 빈 표로 비운다(`resetTbvtlvDraft`).
  - **선택 중이던 SD 의 행이 비활성/삭제돼 선택이 자동으로 풀려도** 같이 비운다(`index.tsx` TBV/TLV 정리 effect) —
    잠긴 칸에 값이 남아 지울 수도 추가할 수도 없게 되는 것을 막기 위해서다.
  - **남은 SD 없음 안내**: 추가 누락 검사에 걸렸는데 추가할 SD 가 남아 있지 않으면(`hasTbvtlvSdLeft()` false)
    `request.tbvtlv_pending_add` 대신 `request.tbvtlv_pending_clear`("추가할 SD가 없습니다. 작성 중인 비고 값을 지워 주세요.")를 띄운다.
    위 초기화 규칙 때문에 화면 조작으로는 보통 생기지 않는 상황이며, 만일을 위한 분기다(자동 테스트 없음).
- **가이드 기능 키**: 새로 만들지 않았다 — 비고 표는 기존 `step4_tbvtlv` 에 묶어 둔다(사용자 결정).
- **테스트**: `pages/RequestPage/tbvtlvTargetPendingAdd.test.tsx`(헤더·합친 칸·SD 미선택 잠금·SD 전환 시 유지/해제 시 초기화·자동 해제 시 초기화·TARGET 필수·추가 누락 차단·값 없으면 통과).
- **수동 확인**: 의뢰서 작성 → STEP4 → 'OVL 정보' →
  0. SD 를 고르기 전에는 비고 칸·'+ 행 추가'가 잠겨 있고 "SD를 먼저 선택해야…" 안내가 보인다. SD 를 누르면 풀린다.
     값을 적은 뒤 다른 SD 를 누르면 값이 남고, 같은 SD 를 다시 눌러 끄면 값이 비워진다.
  1. 비고 헤더가 `ILS / X / Y / TARGET / 사용 여부` 인지(2026-12-02 '*' 제거), '+ 행 추가'를 눌러도 TARGET 칸이 하나로 늘어나는지 본다.
  2. SD 선택 → X/Y 입력 → TARGET 비운 채 '+ 추가' → "TARGET을 입력해 주세요." 가 보이고 추가되지 않는다.
  3. TARGET 입력 후 '+ 추가' → '추가된 항목' 표에 TARGET 이 합친 칸 하나로 보인다.
  4. X 하나만 입력하고 추가하지 않은 채 '다음' → STEP4 에 머물며 안내 토스트. 값을 지우면 '다음'으로 넘어간다.
  5. 상신 후 결재 현황 → 의뢰서 → O-ayer 정보 / 엑셀 내보내기 'OVL 정보' 시트에서 TARGET 열(병합) 확인.

### 기능 변경 (2026-12-02 — STEP4 TBV/TLV 비고 표: TARGET '*' 제거, 입력칸 높이 확장, 예시 문구)

사용자 피드백(작성자가 TARGET 에 무엇을 넣을지 헷갈림). STEP4 'OVL 정보' 탭 비고 **작성 표**만 바꿨다(`Step3.tsx`).
'추가된 항목' 표·상세 보기·엑셀은 원래 '*' 가 없어 그대로다.

- **'*' 제거**: TARGET 헤더의 필수 표시만 뺐다. **필수 검사는 유지** — 비어 있으면 '+ 추가'가 막히고
  `request.tbvtlv_target_required` 오류가 보인다(사용자 결정).
- **입력칸 높이**: TARGET 입력칸이 합친 칸(`rowSpan` = 행 수) 높이를 꽉 채운다 — '+ 행 추가'로 커지고 행 삭제로 줄어든다.
  칸(`tbvTargetInputTdStyle`)을 `position: relative`·폭 116px 로 두고 입력칸(`tbvTargetFillInputStyle`)을 칸 안에 절대 위치로 채운다.
  입력은 그대로 **한 줄 `<input>`**(줄바꿈 없음, 사용자 결정)이고 글자는 세로 가운데다.
- **예시 문구**: 입력칸 placeholder `request.tbvtlv_target_placeholder` — ko `ex) A타겟` / en `ex) Target A`.
  값으로 저장되지 않는 안내 문구일 뿐이다.
- **가이드 기능 키**: 새로 만들지 않았다(기존 `step4_tbvtlv`).
- **테스트**: `tbvtlvTargetPendingAdd.test.tsx` 에 "작성 표 TARGET 헤더에 '*' 가 없고, 입력칸 예시 문구가 'ex) A타겟'" 케이스 추가.
- **수동 확인**: 의뢰서 작성 → STEP4 → 'OVL 정보' → TBV/TLV
  1. 비고 표 헤더가 `TARGET`(별표 없음)이고 입력칸에 회색 `ex) A타겟` 이 보인다(SD 선택 전 잠긴 상태에서도 보인다).
  2. SD 선택 → '+ 행 추가'를 여러 번 → TARGET 입력칸이 행 수만큼 세로로 길어진다. 행 '삭제' → 다시 줄어든다.
  3. TARGET 을 비운 채 '+ 추가' → "TARGET을 입력해 주세요." 가 보이고 추가되지 않는다(필수 유지).
  4. 언어를 English 로 바꾸면 예시 문구가 `ex) Target A` 다.

### 기능 변경 (2026-12-01 — 후결자 분리: 상신 화면의 '후결자' 입력은 '제품 후결자')
- 고정 후결자(RFG 팀)와 작성자가 지정하는 후결자(PL)를 결재 단계 agent 로 나눴다 — 고정 = `RA`(**R 후결자**),
  지정 = `PA`(**제품 후결자**). 결재 흐름은 그대로다. 상세는 `docs/APPROVAL.md` Case N-2.
- 상신 화면(`RequestPage`)의 입력은 그대로 `detail.post_approvers` 에 저장한다(저장 형식 변경 없음). 문구만 바뀌었다:
  `request.post_approver_label` '후결자' → '제품 후결자', 도움말 '고정 후결자 1명은 항상 포함' → 'R 후결자 1명은 항상 포함',
  검색 placeholder·필수 안내도 '제품 후결자'. STEP1 잠금 안내(`step1_locked_notice`)의 '고정 후결자' → 'R 후결자'. ko/en 동시 반영.
- 가이드 기능 키(`feature_key`)는 추가하지 않았다(사용자 결정 2026-12-01).
- 검증: [/request → C가문 또는 연구소 제품 의뢰서 → 상신 모달] → [기대: 입력 라벨이 '제품 후결자', 도움말에 'R 후결자 1명은 항상 포함']

## 5. 검증 방법
```bash
# 타입체크 (2026-08-06 실측 24개 = 정상. 작업 직전 실측값과 같으면 신규 0)
cd frontend && npx tsc --noEmit 2>&1 | grep -c "error TS"

# 테스트 (2026-08-06 실측: 2 suites / 67건 — helpers.test.ts 63건 + terminology.test.ts 4건)
cd frontend && CI=true npx react-scripts test --watchAll=false --passWithNoTests

# ⚠️ 프로덕션 빌드는 pre-existing TS2345 로 실패한다(§4). 통과 여부로 회귀를 판단하지 말 것.
cd frontend && CI=true npx react-scripts build

# 개발 서버 확인 경로
http://localhost:10011  → /request
```
