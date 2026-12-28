# HISTORY — 이력 조회

결재가 끝난 의뢰서와 반려 이력을 조회하는 화면.

- 화면: `frontend/src/pages/HistoryPage.tsx`
- 경로: `/history` (`App.tsx` — `ProtectedRoute`)
- 상세 모달: `frontend/src/components/PagedDetailView.tsx` (결재 현황과 공용, 읽기 전용)

---

## 1. 필터 탭

| 탭 | 키 | 대상 | 조건 |
|---|---|---|---|
| 전체 | `''` | 결재 완료 문서 | `status='approved'` 전부 |
| MY | `my` | 결재 완료 문서 | 내가 의뢰자이거나, 결재 단계 담당자였던 문서 |
| 라인1~라인5, nv | `line_<값>` | 결재 완료 문서 | `additional_notes.detail.line` 이 그 값 |
| 반려 | `rejected` | 반려 이력 | 반려 스냅샷 전부 |
| 철회 (**MASTER 전용**, 2026-11-22) | `withdrawn` | 철회 이력 | 철회·삭제로 지워진 의뢰서 스냅샷 전부(§철회 탭) |

- 라인 탭 목록은 **라인 마스터**(`GET /api/lines/`)에서 받는다 — 의뢰서 작성 화면과 같은 출처라
  마스터에 라인이 추가되면 탭도 함께 늘어난다. 조회 전이거나 응답이 비었을 때만
  `RequestPage/constants.ts` 의 `OPTION_LINE` 을 폴백으로 쓴다.
- 탭 라벨은 `history.filter_line_*` 키가 **있으면 번역문**, 없으면 **마스터의 라인 이름 그대로**다
  (`lineLabel`). 키 존재 여부를 확인하지 않으면 i18next 가 없는 키를 그대로 반환해
  `history.filter_line_…` 원문이 탭에 노출되므로, `i18n.exists()` 확인을 빼면 안 된다.
  새 라인의 번역이 필요하면 `LINE_I18N_SUFFIX` 와 ko/en 키를 함께 추가한다.
- 라인 분류는 **제목 파싱이 아니라 원본값**(`detail.line`)을 본다. 제목 포맷이 바뀌어도 깨지지 않는다.
- **반려 문서는 반려 탭에만** 나온다. 전체·MY·라인 탭은 결재 완료 문서만 다루므로 서로 겹치지 않는다.
- 각 탭에는 결재 현황과 동일하게 건수 배지가 붙는다(0건이면 숫자 생략). 탭 줄은 결재 현황과
  같은 자리 — 검색창과 한 줄(`.toolbar` 안, `.search-box` 다음)에 놓인다.
- 탭 전환은 클라이언트 필터라 API 를 다시 호출하지 않는다. 검색어는 탭을 바꿔도 유지된다.

### MY 탭이 결재 현황과 다른 점
결재 현황의 MY 는 "내가 지금 처리해야 할 **pending** 단계가 있는 문서"다. 이력 조회는 결재가 끝난
문서를 다루므로 pending 단계가 없다. 그래서 여기서는 합의·반려 여부를 가리지 않고 **관여 이력**
(의뢰자 본인 또는 `approval_steps.assignee_loginid` 일치)으로 판정한다. 역할과 무관하게 동작하므로
PL 이 아닌 사용자도 자기가 참여했던 의뢰서를 볼 수 있다.

---

## 2. 목록 표

컬럼: `번호 / 제목 / 제품명 / 의뢰자 / 상태 / 상신일 / 결재 완료일`

- '번호'는 문서 ID 가 아니라 화면상의 행 번호다.
- ✅ **(2026-09) 상신일 시간 표시** — '상신일' 칸은 날짜만이 아니라 `utils/date.formatDateTime`으로
  `YYYY. M. D. HH:mm` 한 줄에 시:분까지 함께 보여준다(일반 탭 `doc.submitted_at`, 반려 탭 `snap.submitted_at`
  모두 동일). '결재 완료일'·'반려일' 칸은 기존과 동일하게 날짜만 표시한다(`formatDate`, 변경 없음).
- '결재 완료일'은 `approval_steps` 중 `action='approved'` 인 단계의 가장 늦은 `acted_at`.
- **반려 탭에서만** 마지막 컬럼이 '반려일'(`rejected_at`)로 바뀐다. 나머지 컬럼 구성은 동일하다.
- ✅ **(2026-10) 상신일·결재 완료일(반려일) 헤더 정렬** — 두 헤더를 클릭하면 결재 현황 컬럼 헤더 정렬
  (`docs/APPROVAL.md` §3.1)과 같은 3단 순환(오름차순 ▲ → 내림차순 ▼ → 해제 ⇅)으로 정렬된다.
  예: MY 탭에서 상신일 ▲ → 내가 상신·관여한 문서를 상신 순서대로 본다.
  - **모든 필터 탭에 적용**된다(전체/MY/라인/반려). 반려 탭에서는 마지막 헤더가 '반려일'이므로 `rejected_at` 기준.
  - 정렬 상태(`colSort`)는 **탭을 바꿔도 유지**된다(결재 현황은 탭 전환 시 초기화 — 여기는 의도적으로 다르다).
    검색어를 바꿔도 유지된다. 정렬을 바꾸면 페이지는 1페이지로 돌아간다.
  - 처리 순서: 필터 탭 → 정렬(`sortedDocs`/`sortedSnapshots`) → 10건 페이지 자르기. 즉 **페이지 안이 아니라
    탭의 전체 목록**을 정렬한다. 해제하면 서버가 내려준 순서(문서 `-created_at`, 반려 이력 `rejected_at` 최신순) 그대로.
  - 비교는 표시값이 아니라 **원본 시각**이다. '결재 완료일' 칸은 날짜만 보이지만 정렬은 `acted_at` 시:분까지 비교하므로
    같은 날 완료된 문서끼리도 순서가 정확하다.
  - 날짜가 없는 행(결재 완료일 `-` 등)은 방향과 무관하게 **항상 맨 아래**다. 같은 시각끼리는 원래 순서를 유지한다.
  - 프론트 전용 — API 변경 없음. 툴팁 문구는 `history.col_sort_hint`.
- MASTER 에게만 맨 오른쪽에 삭제 열이 보인다. 반려 탭에서는 **반려 이력 1행**을 지우며,
  원본 문서는 그대로 남는다.
- `role='NONE'` 사용자는 제목을 클릭할 수 없다(상세 모달 미노출). 반려 탭도 동일하다.

---

## 2.5 페이지네이션 (2026-09)

결재 현황(`docs/APPROVAL.md` §3.1.1)과 동일한 **클라이언트 측 페이지네이션**을 쓴다.

- 페이지당 10건(`HISTORY_LIST_PAGE_SIZE`). 백엔드 API(`GET /api/documents/`, `GET /api/rejection-snapshots/`)는
  여전히 전체 목록을 반환한다 — 필터 탭 적용까지 끝난 목록(전체/MY/라인 탭은 `visibleDocs`, 반려 탭은
  `snapshots`)을 프론트에서 10개 단위로 잘라 보여준다. 탭에 따라 페이지 대상이 바뀌지만 페이지 번호
  상태(`listPage`)는 공유한다.
- 표 하단에 이전/다음 버튼 + 숫자 페이지 버튼(`buildPageNumbers`)을 표시한다. 1·마지막 페이지는 항상
  보이고 현재 페이지 앞뒤 2개만 남기고 나머지는 `…`로 접는다. 총 1페이지뿐이면 컨트롤을 숨긴다.
- **검색어·필터 탭 전환 시 항상 1페이지로 리셋**된다. 검색은 서버 호출(`documentsAPI.list({ search })` /
  `rejectionSnapshotsAPI.list({ search })`)로 전체 결과를 다시 받아오므로, 원래 몇 페이지 뒤에 있던
  문서든 검색어를 입력하면 필터링된 결과의 1페이지에서 바로 보인다.
- 문서·반려 이력 삭제 등으로 목록이 줄어 지금 보던 페이지가 더 이상 존재하지 않게 되면 자동으로
  마지막 페이지로 보정한다.
- '번호' 열은 페이지 내 순번이 아니라 전체 목록 기준 순번이다(`(listPage - 1) * 10 + index + 1`).
- i18n: `history.pagination_nav`(네비게이션 영역 aria-label), `history.pagination_go_to_page`
  (페이지 버튼 aria-label, `{{page}}` 보간). 이전/다음 버튼 라벨은 공용 `common.prev`/`common.next` 재사용.

---

## 2.6 엑셀 다운로드 (2026-12-26)

'이력 조회' **제목 바로 옆 아이콘**(툴팁 '엑셀 다운로드')을 누르면, 지금 어느 탭을 보고 있든 **그 사용자에게 보이는 탭 전부**를
탭마다 시트 1장씩 한 파일(`이력조회_YYYYMMDD_HHMMSS.xlsx`)로 받는다. 구현: `utils/historyListExport.ts` + `HistoryPage.tsx`(`buildExportSheet`).

- **시트 = 화면의 탭**: 탭과 시트가 같은 목록(`visibleTabs`)을 쓴다. 시트 순서도 탭 순서와 같다.
  - MASTER: 전체 · MY · 라인별 · 반려 · **철회**
  - 그 외: 전체 · MY · 라인별 · 반려 — **철회 시트 자체가 없다**(사용자 결정). 철회 API 도 부르지 않으며 서버도 403 이다.
  - 탭을 역할별로 숨기거나 추가할 때는 `visibleTabs` 만 고치면 시트도 함께 바뀐다. 시트 목록을 따로 만들지 않는다.
- **행**: 10건 페이지와 무관하게 탭의 전체 건수. 화면의 **검색어와 헤더 정렬이 모든 시트에 적용**된다. 0건인 탭은 제목 줄만 있는 시트로 남는다.
- **컬럼**: 공통 `번호 / 라인 / 목적 / MAP 목적 / 제목 / 제품명 / 의뢰자 / 부서 / 상태 / 상신일` + 아래

| 시트 | 추가 컬럼 |
|---|---|
| 전체 · MY · 라인별 | 결재 완료일 |
| 반려 | 반려일 / 반려 단계 / 반려자 / 반려 사유 / 회차 |
| 철회 (MASTER) | 삭제일 / 삭제 경로 / 철회 사유 |

- '반려 단계'의 검토자(RV/PV/QV/EV)는 팀 이름을 붙여 `PHPSI 검토자` 처럼 적는다(라벨이 모두 '검토자'라 구분되지 않기 때문).
- 날짜는 화면과 같은 형식의 **글자**다(결재 현황 목록 다운로드와 동일).
- 조회 중·조회 실패·파일 생성 중이거나 받을 이력이 1건도 없으면 아이콘이 비활성화된다. 생성 실패 시 오류 토스트.
- 라인 이름에 엑셀 시트 이름으로 못 쓰는 문자(`* ? : \ / [ ]`)가 있으면 `_` 로 바꾸고, 31자 초과는 자르며, 겹치면 `(2)` 를 붙인다(`toSheetName`).
- 프론트 전용 — API 변경 없음. 가이드 기능 키는 추가하지 않았다. 테스트: `HistoryPage.export.test.tsx`.

---

## 3. 상세 모달

- **결재 완료 문서**: 행 클릭 시 `GET /api/documents/{id}/` 로 상세를 한 번 더 받아 연다
  (목록 응답에는 검토 항목이 없기 때문). 실패하면 목록 행 데이터로 그대로 연다.
- **반려 이력**: 추가 API 호출 없이, 이미 받아둔 스냅샷을 문서 모양으로 변환해서 연다.
  상세·표는 `additional_notes` 스냅샷, 결재 경로 탭은 스냅샷의 `approval_steps` 를 쓰므로
  **재상신으로 원본이 바뀌어도 반려 당시 화면이 그대로 유지된다.**
- 검토 항목(J-ayer 서브탭)은 결재 완료 문서에서만, TE_J·MASTER 에게만, 항목이 있을 때만 노출되며
  **완전 읽기 전용**이다(편집·확인 모두 닫힘). 반려 스냅샷에는 검토 항목이 없어 노출되지 않는다.

---

## 4. 반려 이력 (RejectionSnapshot)

### 왜 별도 테이블인가
반려는 문서의 `status` 만 `rejected` 로 바꾸고, 재상신하면 같은 레코드가 `under_review` 로
되돌아간다. 그래서 문서만으로는 "언제 무슨 내용으로 반려됐는지"가 남지 않는다.
반려가 확정되는 순간 문서를 통째로 복사해 별도 테이블에 적재한다.

### 적재 규칙
- 적재 위치: `backend/api/rejection_snapshots.py` 의 `create_from_reject()`
- 호출 지점: `POST /api/documents/{id}/reject-step/`(E/EV 포함 — 2026-09 부터 예외 없음), `POST /api/documents/{id}/peer-reject/` (지정 PL 반려)
  + (2026-10) 마스터 DB 변경 감지 **자동 반려**(`layer_drift.auto_reject_document`, 스케줄러/`cancel-withdraw` 에서 호출)
  — `create_from_reject(..., actor=('system', '시스템(자동반려)'))` 로 적재해 `rejected_by_loginid='system'`,
  `reject_comment` 가 `[자동반려] 마스터 DB 변경 감지: …` 인 행이 반려 탭에 쌓인다.
  이 행은 `layer_drift_detected=True` + 반려 시점 diff(`layer_drift_detail`)로 적재돼, 반려 탭 목록의 **제목 옆에 '변경 감지' 배지**가 뜨고
  클릭하면 무엇이 바뀌어 반려됐는지 모달(`LayerDriftModal`)로 보여준다. API 응답에는 `layer_drift` 로 내려간다.
- 회차마다 1행씩 누적된다(3번 반려 = 3행). 첫 반려로 문서가 `rejected` 가 되면 이후 결재 액션은
  `_blocked_progress_response` 가 막으므로 같은 회차가 두 번 쌓이지 않는다.
- 원본 문서가 삭제돼도 이력은 남는다(`document` 는 `SET_NULL`, `source_document_id` 로 추적).
- **소급 적재는 하지 않는다.** 이 기능 배포 이전에 반려된 문서는 반려 탭에 나오지 않는다.

### 저장 필드 (`api_rejectionsnapshot`)
| 필드 | 설명 |
|---|---|
| `document` / `source_document_id` | 원본 문서 FK(삭제 시 NULL) / 원본 문서 id |
| `title`, `product_name`, `requester_name`, `requester_department`, `requester_loginid`, `submitted_at` | 목록 표시용 복사본 |
| `additional_notes` | 반려 시점 상세 폼·J/O/BB 표 전체 JSON |
| `approval_steps` | 반려 시점 결재 단계 전체 JSON (응답에서는 배열로 풀어서 내려간다) |
| `round` | 반려된 회차 |
| `rejected_at`, `rejected_agent`, `rejected_by_name`, `rejected_by_loginid`, `reject_comment` | 반려 메타 |
| `layer_drift_detected` | 마스터 DB 변경 감지 자동 반려로 쌓인 행이면 `true`(기본 `false`, 마이그레이션 0048). 사람이 누른 반려는 `false` |
| `layer_drift_detail` | 반려 시점의 변경 감지 diff JSON(`jayer`/`oayer`/`extra` + `checked_at`). `layer_drift_detected` 일 때만 채워진다. 응답에서는 `layer_drift` 객체로 풀려 나간다(아니면 `null`) |

`rejected_by_*` 는 **버튼을 누른 사람**이다(MASTER 는 본인이 담당자가 아닌 단계도 반려할 수 있어
단계 담당자와 다를 수 있다).

---

## 4.5 이력 바로 등록 (MASTER — 결재 경로 없이 등록)

MASTER 는 의뢰서 작성 화면에서 결재를 전혀 거치지 않고 문서를 곧바로 이 화면에 올릴 수 있다.

- 진입: 의뢰서 작성 **step 5**, `상신하기` 왼쪽의 `📋 이력에 바로 등록` 버튼.
  노출 조건은 `role='MASTER'` **이면서** 결재선이 아직 없는 문서(신규 작성 또는 임시저장 재진입)다.
  반려 재상신·지정 PL 수정·재개(pause) 모드에서는 보이지 않는다.
- 모달에서 **상신일 / 결재 완료일**을 직접 입력한다(기본값 = 오늘).
- 검증은 상신과 동일하다 — 5단계 위저드 필수값 전체 + 서버측 Backbone 매핑 검증.
  **지정 PL·후결자·통보자만 요구하지 않는다**(결재선을 만들지 않으므로).

### 저장 결과

| 대상 | 값 |
|---|---|
| `RequestDocument.status` | `approved` |
| `RequestDocument.submitted_at` | 입력한 **상신일** (그 날 12:00 로컬) |
| `ApprovalStep` | **1행만** — `agent='PL'`, `action='approved'`, `acted_at`=입력한 **결재 완료일**, `assignee`=등록한 MASTER, `round=1` |
| 메일 | **발송 없음** (상신·단계 도착·완료 모두) |

- 이 `ApprovalStep` 1행은 결재를 시작시키는 대기 단계가 **아니다.** 결재 완료일을 저장할 수 있는 곳이
  `ApprovalStep.acted_at` 뿐이라 쓰는 자리이며, 처음부터 `action='approved'` 이므로 담당자 대기열·
  단계 전개(R→P→J→O→E)·단계 도착 메일이 어디에서도 발생하지 않는다.
- `status='approved'` 라서 결재 현황 목록에는 나타나지 않는다(`ApprovalPage.tsx` 가 `approved` 를 제외).
- **이력 목록·상세에서 일반 결재 완료 문서와 구분 표시하지 않는다.** 화면 코드도 바뀌지 않았다 —
  기존 계산식(`approval_steps` 중 `approved` 의 최신 `acted_at`)이 그대로 완료일을 찾아낸다.
- **날짜를 12:00 로 저장하는 이유**: 화면은 `utils/date.ts` 의 `toLocaleDateString` 으로 **브라우저
  로컬 시간대** 기준 변환을 한다. 00:00 로 저장하면 시간대가 다른 브라우저에서 하루 밀려 보인다.
- 제목 끝의 `_요청서_YYMMDD` 도 **입력한 상신일**을 따른다(오늘 날짜가 아니다).
- 마이그레이션은 없다. 기존 필드만 사용한다.

---

## 5. API

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/api/documents/?status=approved&search=…` | 결재 완료 문서 목록 (전체/MY/라인 탭) |
| GET | `/api/documents/{id}/` | 상세(검토 항목 포함) |
| POST | `/api/documents/{id}/delete/` | 문서 삭제 (MASTER) |
| POST | `/api/documents/{id}/direct-approve/` | 이력 바로 등록 (**MASTER 만**, `draft` 만) — §4.5 |
| GET | `/api/rejection-snapshots/?search=…` | 반려 이력 목록 — `rejected_at` 최신순, 페이지네이션 없음 |
| GET | `/api/rejection-snapshots/{id}/` | 반려 이력 1건 |
| DELETE | `/api/rejection-snapshots/{id}/` | 반려 이력 삭제 (**MASTER 만**, 그 외 403) |

- 반려 이력의 검색 대상은 문서와 동일하게 `title / product_name / requester_name / requester_department`.
- 생성·수정 라우트는 없다(405). 적재는 반려 API 에서만 일어난다.
- 조회 권한은 이력 조회에 들어올 수 있는 사람 전원(`IsAuthenticatedOrMasterDelete`).

---

## 6. 메일 딥링크

`/history?id=<문서id>` 로 들어오면 그 문서를 조회해 상세 모달을 열고, 배경 목록도 그 제목으로
자동 검색된다. 이때 필터 탭은 검색과 충돌하지 않도록 '전체'로 리셋된다.
존재하지 않거나 접근할 수 없는 문서면 조용히 무시한다.

---

## 7. i18n 키

`history.*` — `filter_all`, `filter_my`, `filter_line_1`~`filter_line_5`, `filter_line_nv`,
`filter_rejected`, `search_placeholder`, `no_data`, `no_data_rejected`, `col_id`, `col_title`,
`col_product`, `col_type`, `col_requester`, `col_status`, `col_submitted`, `col_approved`,
`col_rejected`, `delete`, `delete_title`, `delete_confirm`, `delete_success`,
`delete_snapshot_title`, `delete_snapshot_confirm`, `delete_snapshot_success`,
`pagination_nav`, `pagination_go_to_page`(§2.5), `col_sort_hint`(§2 헤더 정렬),
`export_btn`, `export_generating`, `export_error`, `export_file_prefix`, `export_col_department`,
`export_col_rejected_agent`, `export_col_rejected_by`, `export_col_reject_comment`, `export_col_round`(§2.6)

이력 바로 등록(§4.5)의 문구는 작성 화면 소속이라 `request.*` 에 있다 —
`direct_history`, `direct_history_register`, `direct_history_submitted_at`,
`direct_history_approved_at`, `direct_history_date_required`, `direct_history_date_order`,
`direct_history_success`

`ko.json` / `en.json` 에 같은 키가 있어야 한다.

---

## 철회 탭 (2026-11-22, MASTER 전용)

철회·삭제로 지워진 의뢰서를 다시 볼 수 있는 탭. 그 전에는 서버 로그에만 남아 화면에서 확인할 수 없었다(사용자 결정으로 이력을 남기기로 변경).

- **보이는 사람**: MASTER 만. 다른 역할에는 탭 자체가 없고 API(`GET /api/withdraw-snapshots/`)도 403 이다.
  MASTER 가 아니면 화면이 이 API 를 부르지 않는다(`HistoryPage.tsx` `fetchDocs`).
- **데이터**: `WithdrawSnapshot` — 삭제 **직전** 문서 내용·결재 단계와 철회 경위. 적재 규칙은 `docs/APPROVAL.md` Case J
  "철회 이력". 상신 이후 문서의 모든 삭제 경로(관여 팀 0팀 즉시 / 관여 팀 확인 후 / MASTER 즉시 / 삭제 기능)가 남는다.
  임시저장 문서는 어떤 경로로 지워져도(60일 자동 삭제 포함) 남기지 않는다(2026-11-23 사용자 결정).
- **목록 컬럼**: 번호 · 제목 · 제품명 · 의뢰자 · 상태(**삭제 당시 상태**) · 상신일 · **삭제일**(정렬 가능) · **삭제 경로** · **철회 사유**.
  검색창은 제목·제품명·의뢰자·부서·사유를 서버 검색한다. 다른 탭과 같이 10건 페이지네이션.
- **상세**: 제목 클릭 → 반려 이력과 같은 읽기 전용 상세(`PagedDetailView`, 결재 경로 탭 포함)를 **삭제 직전 스냅샷**으로
  연다. 위에 '철회 정보' 상자 — 삭제 경로, 사유, 철회 요청자·일시, 삭제 처리자·일시, 삭제 당시 상태, 확인한 팀
  (`팀 이름 + 확인자 + 확인 시각`, 확인 절차가 없던 경로는 '확인 절차 없음').
- 이력은 화면에서 지우지 않는다(삭제 버튼 없음, API 도 조회 전용).
- 문구 키: `history.filter_withdrawn` / `no_data_withdrawn` / `col_deleted` / `col_delete_path` / `col_withdraw_reason` /
  `withdraw_path_*` / `withdraw_info_*`. 가이드 기능 키는 추가하지 않았다(2026-11-22 사용자 결정).
