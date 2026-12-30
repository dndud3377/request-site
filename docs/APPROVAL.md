# APPROVAL — 결재 현황 페이지 (ApprovalPage)

> 작성일: 2026-06-11
> 목적: 결재(전자결재) 기능의 **실제 구현 동작**을 case별로 상세히 기록한다.
> 의도와 구현이 일치하는지 검증할 때 이 문서를 기준으로 확인한다.
> (⚠️ 표시는 "의도 확인이 필요"하거나 "현재 미구현/취약"한 부분이다.)

> **경우의 수 전수 검증**: 이 문서의 case 들을 실제로 돌려 보려면
> `docs/APPROVAL_CASES_VALIDATION.md`(경우의 수 전수 열거 + 검증 지시)와
> `scripts/approval_cases/`(개발환경 HTTP 러너, 실제 DB 값으로 상신)를 쓴다.
> 실행: `python3 -m scripts.approval_cases.run_cases --base-url http://localhost:10011`

- 프론트 라우트: `/approval`
- 진입 컴포넌트: `frontend/src/pages/ApprovalPage.tsx`
- 결재 판정 헬퍼: `frontend/src/components/ApprovalFlow.tsx`
- 상세 보기: `frontend/src/components/PagedDetailView.tsx`
- 백엔드: `backend/api/views.py` (`RequestDocumentViewSet`의 @action들), `backend/api/models.py`

---

## 1. 데이터 모델

### 1.1 RequestDocument (의뢰서)
`backend/api/models.py:54~113`

| 필드 | 의미 |
|------|------|
| `status` | `draft`(임시저장) / `submitted`(미사용) / `under_review`(검토중) / `pause`(중단) / `approved`(승인) / `rejected`(반려). 기본값 `draft` |
| `additional_notes` | **상세 폼 전체를 JSON 문자열로 저장**(TextField). J-layer/O-layer/Bb/detail 모두 여기에 들어감 |
| `designated_pl` / `designated_pl_name` | 상신 시 지정한 검토 PL |
| `submitted_at` | **최신 회차 상신 시각**(2026-09부터 재상신 시마다 갱신, 아래 Case I 참조) |
| `requester_*` | 의뢰자 이름/이메일/부서 |
| `is_overseas` | **국내/해외 지역**(2026-09). 의뢰자의 역할로 판정해 **최초 상신 시 확정**한다 — 아래 §1.3 |

> ⚠️ `submitted` status는 STATUS_CHOICES에 있으나 실제로 생성되지 않는 **데드 값**(상신 시 바로 `under_review`로 감).

### 1.2 ApprovalStep (결재선 = 결재이력)
`backend/api/models.py:131~175`. RequestDocument에 FK(`related_name='approval_steps'`, CASCADE).

| 필드 | 의미 |
|------|------|
| `agent` | `PL`(검토) / `SA`(영업·기술지원 합의자, 2026-08) / `R` / `RV`(검토자) / `RS`(System R, 2026-11-13) / `P` / `PV`(검토자, 2026-07) / `Q`(QQQ — P 단계 완료 후, 2026-12-28) / `QV`(Q 검토자) / `J` / `O` / `E` / `EV`(검토자, 2026-07) / `RA`(R 후결자 — 고정 후결자) / `PA`(제품 후결자 — 작성자가 지정한 후결자, 2026-12-01 분리, 아래 **Case N-2**) |
| `action` | `pending`(대기) / `approved`(합의) / `rejected`(반려) / `skip`(건너뜀, EV 전용) |
| `assignee` / `assignee_name` | 담당자 |
| `round` | **상신 회차**(재상신 시 +1). 화면은 항상 max(round)만 표시 |
| `is_parallel` | 병렬 단계 여부(O/E/RA/PA/SA에 사용) |
| `due_date` | 완료 예정일(영업일 계산) |
| `acted_at` / `comment` | 처리 시각 / 의견 |
| `review_started_at` | 대기중→검토중 전환 시각(2026-10-05). 검토중 클릭·R 지정·결재 경로 변경으로 새로 추가된 PL 때 기록, 검토중 취소·합의한 J/O 의 내용 변경 되돌림(2026-11-30) 때 비움(재개는 더 이상 건드리지 않는다). 상세는 문서 끝 "요청서 상세 모달 — 검토중 시각 표시 + CC 적용 여부 이동" 절 |

> 별도 "이력 테이블"은 없다. ApprovalStep 자체가 결재선이자 이력이며, `round`로 회차를
> 구분하고 `acted_at`/`comment`로 처리 내역을 남긴다.

---

## 1.3 국내/해외 분리 (2026-09)

> ⚠️ **용어**: 여기서 말하는 **'지역'(국내/해외)** 은 결재 경로의 **'구역'(1구역/2구역/3구역,
> `CLAUDE.md` 용어 정리)** 과 전혀 다른 축이다. 지역은 *문서를 누가 보는가*, 구역은 *결재가
> 어떤 순서로 흐르는가* 를 가른다. 지역이 달라도 결재 경로(구역 구성)는 완전히 동일하다.

해외 사용자를 위한 역할 **`PL_GL`(해외 제품 담당자)** 이 있다. 권한은 `PL`(제품 담당자)과
**완전히 동일**하고 **보이는 의뢰서 범위만** 다르다.

### 어떻게 나뉘는가
- **문서의 지역** = `RequestDocument.is_overseas`. **의뢰자의 역할**로만 판정한다
  (`RequestDocument.overseas_by_role` — 역할이 `PL_GL` 이면 해외 의뢰서).
- **확정 시점**: 작성(`perform_create`) 때 작성자 역할로 잠정 기록하고,
  **최초 상신(`submit`)에서 의뢰자 역할로 확정**한다. 확정 후에는 재상신이나 역할 변경으로도
  바뀌지 않는다 — 문서의 지역이 도중에 넘어가면 이미 배정된 결재 담당자가 문서를 못 보게 된다.
- 상신하는 사람이 아니라 **의뢰자** 기준인 이유: 공유 그룹 멤버가 남의 임시저장을 대신
  상신할 수 있기 때문이다.

### 누가 무엇을 보는가 — **격리는 단방향이다**

| 역할 | 국내 의뢰서 | 해외 의뢰서 |
|------|------|------|
| `PL`(국내 제품 담당자) | ✅ | ✅ |
| `TE_R`/`TE_P`/`TE_Q`/`TE_J`/`TE_O`/`TE_E` | ✅ | ✅ |
| `MASTER` | ✅ | ✅ |
| **`PL_GL`(해외 제품 담당자)** | ❌ | ✅ |

> **국내 → 해외는 보이고, 해외 → 국내는 보이지 않는다.** R·P·J·O·E 팀은 지역과 무관하게
> 국내·해외를 동일하게 확인하고 동일한 권한으로 결재한다(요구사항).

- 예외 한 가지: `PL_GL` 도 **본인이 의뢰자인 문서는 지역과 무관하게 보인다**
  (`Q(is_overseas=True) | Q(requester=user)`). 이 예외가 없으면 국내에서 일하다 해외 역할로
  바뀐 사람이 **자기가 올린 기존 임시저장·의뢰서를 못 보게** 된다.
- 구현 위치는 **목록 API 한 곳**(`RequestDocumentViewSet.get_queryset`)이다 —
  결재 현황·홈·이력 세 화면이 모두 이 API 를 쓴다. 이력 조회 '반려' 탭은 별도 테이블이라
  `RejectionSnapshotViewSet.get_queryset` 이 같은 기준으로 한 번 더 건다
  (원본 문서가 삭제되면 FK 가 null 이 되므로 스냅샷에 `is_overseas` 를 복사해 둔다).

### 결재선 후보는 지역을 섞지 않는다
지정 PL·영업/기술지원 합의자(SA)·지정자 변경 후보는 **문서와 같은 지역의 제품 담당자**만
가능하다(`document.pl_role()` → 국내 `PL` / 해외 `PL_GL`). 서버가 검증하며 어긋나면 400 이다.
- 국내 의뢰서에 해외 담당자를 지정하는 것도 막는다 — 허용하면 그 담당자가 **자기가 결재해야
  하는 문서를 조회조차 못 하는** 상태가 된다.
- 프론트의 후보 목록도 로그인한 사람이 아니라 **문서의 지역**(`doc.is_overseas`)으로 고른다
  (`types.plRoleFor`). 새 의뢰서는 문서가 없으므로 작성자 역할로 판정한다.
- **후결자(RA)는 예외** — `add_post_approver` 는 원래부터 역할 검증을 하지 않는다
  (고정 후결자는 `TE_R` 일 수 있어 단일 역할 강제가 무의미, 2026-07 정책). 화면의 후보
  목록만 지역에 맞춰 보여주고 서버 검증은 종전 그대로다.
- **고정 후결자**(`settings.POST_APPROVER_LOGINID`)는 해외 의뢰서에도 그대로 붙는다.
  국내 소속이어도 단방향 격리라 해외 의뢰서를 볼 수 있어 결재가 막히지 않는다.

### PL 계열 권한은 결재선 밖에도 있다 — 가이드 작성 제한 (2026-09 수정)
`PL_GL`은 "PL 과 권한이 동일하다"는 원칙에 따라, **결재선과 무관하게 PL 에게 걸린 다른 제한도
그대로 적용받아야 한다**. 예: `backend/api/views.py GuideWritePermission` — 가이드는 PL(국내·해외)
이 참고하는 대상이지 작성 주체가 아니라서 작성/수정(POST·PUT·PATCH)이 막힌다.

> ⚠️ 도입 당시 이 게이트가 `role != 'PL'` 로만 검사돼 있어 `PL_GL != 'PL'`이 참이 되는 바람에
> **해외 담당자가 API 를 직접 호출하면 가이드를 작성·수정할 수 있었다**(프론트 `GuidePage.tsx`
> 의 `canWrite=!isPlRole(...)` 가드만 우회하면 됨). `role not in UserProfile.PL_ROLES` 로 고쳤다
> (회귀 테스트: `GuideWritePermissionOverseasTest`). **PL 하나만 검사하는 다른 게이트가 남아있지
> 않은지** 새 PL 계열 제한을 추가할 때마다 확인할 것 — `grep -n "role.*==.*'PL'\|role.*!=.*'PL'"
> backend/api/*.py` 로 훑어본다(agent 문자열 'PL'과 혼동하지 않도록 `role` 앞뒤 문맥 확인).

### 이번 분리의 **범위 밖**
- 외부 API(`/api/external/v1/documents/`, API Key 인증): 해외 의뢰서도 종전대로 전부 반환한다.
- VOC, 변경 현황(`photostep-changes`), 디자인룰 매핑(`design-rule-documents`, MASTER 전용).

---

## 2. 결재 흐름 전체 (case별)

> **(2026-12-28) QQQ(Q) 단계**: P 가 있는 모든 경로에서 `P(→PV)` 가 끝나면 이어서 **`Q(→QV)`** 가 열린다.
> 아래 그림과 설명의 `P[…,+검토자PV]` 는 `P(→PV) → Q(→QV)` 로, "P·J·O 합의 완료"·"P·J 합의 완료"는
> `P→Q` 까지 끝난 것으로 읽는다. 상세는 맨 아래 **"QQQ(Q) 단계 (2026-12-28)"** 절.

```
draft ──(상신)──▶ PL 검토 ──(합의)──▶ R ──(합의)──▶ ┌─ P[검토중,+검토자PV] ─────────────────┐
                     │                              ├─ J[검토중] ───────────────────────────┤
                     │                              ├─ O, E[검토중,+검토자EV] ─────────────┤─▶ 모두 합의 시 approved
                     │                              └─ RA(R 후결자) + PA(제품 후결자) ──────┘
                     └─(반려)─▶ rejected ──(재상신, round+1)──▶ PL 검토 …

어느 단계든 반려 → rejected

[Only MAP 의뢰서] draft ─▶ PL 검토 ─(합의)─▶ R ─(합의)─▶ approved   (P/O/E 단계 없음, 후결자(RA)만 종단)

[MAP 삭제 의뢰서] draft ─▶ PL 검토 ─(합의)─▶ ┌─ P[검토중,+검토자PV] ─┐
                                                  ├─ J[검토중]           ├─▶(2구역 전원 합의)─▶ R[+검토자RV] ─▶ approved
                                                  └─ O[검토중]           ┘
                                                  (E·후결자(RA) 없음 — R 은 2구역 다음 3구역 단독 관문, 2026-09)
```

핵심: **PL → R → (P[→검토자 PV]) ∥ (J) ∥ (O, E[→검토자 EV]) ∥ (RA ∥ PA)**. R 합의 후 네 경로가 **병렬** 진행된다.
후결자는 2026-12-01 부터 **R 후결자(RA, 고정)** 와 **제품 후결자(PA, 작성자 지정)** 두 agent 로 나뉜다(Case N-2).

> **(2026-11-13) 2구역 = R(→RV) ∥ System R(RS)**: 일반·Only MAP 경로는 PL 전원 합의 시 R 과 함께 시스템 검증 단계
> **System R** 이 생기고, **R(+RV)과 RS 가 모두 합의해야** 3구역(Only MAP 은 RA)이 열린다. RS 는 MAP 이름 동기화(10분, 2026-11-16 이전 1시간)마다
> MAP 정보를 검증해 합의/반려한다(MASTER 수동 처리 가능). 위 그림의 `R` 은 일반·Only MAP 에서 `[R ∥ System R]` 로 읽는다.
> 상세는 아래 **"System R (2026-11-13)"** 절.

> **(2026-08) J 단계 분리**: 예전에는 `P → J` 순차였다(P 담당자+검토자 전원 합의 시점에 J 를 생성).
> 이제 J 는 R 합의 시점에 P·O·E·RA 와 **함께 생성되는 독립 병렬 단계**이며, 기한도
> P(4영업일)가 아니라 **O/E 와 동일한 6영업일**이다. 이 변경으로 **P 가 마지막 합의자가 될 수
> 있게 되어**, 최종 승인 판정 트리거에 `P`/`PV` 를 추가하고 판정 조건에도 P 완료를 명시했다
> (예전에는 "J 가 존재한다 = P 가 끝났다" 였기에 P 를 생략했다). 적용 범위는 **일반 경로만**이며
> Only MAP(J 없음)·MAP 삭제(원래부터 J 병렬)은 그대로다.
P/E는 (2026-07부터) O/J와 동일하게 **검토중(claim) 방식**이며, 선점한 담당자가 다중 검토자(PV/EV)를 추가 지정할 수 있다 —
완료 판정은 **E/EV·P/PV 모두 담당자 + 지정된 검토자 전원 합의(AND)** 로 동일하다(2026-08 이전엔 EV만
1명 합의로 끝나는 OR 이었고 남은 EV 는 `skip` 으로 닫혔으나, 지정한 검토자 전원의 확인이 필요하다는
요구사항에 맞춰 P/PV 와 같은 규칙으로 통일했다 — `skip` 값 자체는 그 이전 문서의 이력으로만 남는다).
검토자가 0명이면 양쪽 모두 담당자 합의만으로 완료된다(하위호환).
P는 검토자가 없으면 담당자 합의만으로 완료되지만,
**E는 2026-08부터 검토자 지정이 필수**다(비어 있으면 400 — 기존 문서를 위한 하위호환 예외는 Case G 참고).
최종적으로 J·O·(E, 있으면 검토자까지) 가 **모두** 합의돼야 문서가 `approved`가 된다.

> **예외 — 요청 목적 'Only MAP'**: `RequestDocument.is_only_map()`이 참이면 결재 경로를
> **R 단계까지만** 진행한다. R 합의 시 P/O/E 단계를 생성하지 않고 곧바로 `approved`가 된다.
> 판정값 `request_purpose`는 `additional_notes` JSON의 `detail` 하위에 저장된다
> (상수 `RequestDocument.ONLY_MAP_PURPOSE = 'Only MAP'`).

> **예외 — 요청 목적 'MAP 삭제' (2026-08, 2구역/3구역 분리는 2026-09)**:
> `RequestDocument.is_map_delete_edit()`이 참이면 PL 전원 합의 직후 **2구역(P·J·O)을 병렬
> 생성**하고, 셋 다 합의하면 **3구역(R)** 을 연다(`ROUTE_AGENTS_MAP_DELETE_EDIT` =
> `P·PV·J·O·R·RV`). E(MASK)와 후결자(RA)는 만들지 않는다 — **모든 문서가 받던 고정 후결자
> 조차 이 경로에는 붙지 않는 유일한 예외**다. 상세는 아래 **Case O** 참조.

> **예외 — 기타 목적 'Overlay만 변경' 단독 (2026-08, 2026-10-15 이름·저장값 변경, 2026-10-19 R 제외, 2026-12-07 R 제외는 EXISTING 만)**: `RequestDocument.skip_j_stage()`가 참이면
> **일반 경로에서 J 단계를 아예 만들지 않는다**. (2026-10-19) 여기에 **MAP 목적(`detail.map_type`)이 `EXISTING` 이면**
> (`skip_r_stage()`, 2026-12-07) **2구역(R/RV ∥ RS)도 만들지 않아** 경로는 `PL(+SA) → P(+PV) ∥ O ∥ [E(+EV)] ∥ RA ∥ [PA]` 다.
> MAP 목적이 `NEW`·`CLONE`(·빈 값)이면 새 MAP 을 만들어야 하므로 **일반 경로와 같이 R/RV ∥ RS 를 거치고 J 만 빠진다** —
> `PL(+SA) → R/RV ∥ RS → P(+PV) ∥ O ∥ [E(+EV)] ∥ RA ∥ [PA]` (아래 "2구역(R) 제외" 항목). J 판정은
> `detail.other_purpose` 가 **이 항목 한 개뿐**일 때만 참이다 — 다른 기타 목적을
> 함께 골랐으면(예: `Overlay 변경 + STEPSEQ 변경`) 그 목적의 검토가 남아 있으므로 J 를 유지한다
> (상수 `RequestDocument.OTHER_PURPOSE_OVERLAY`, 프론트 `RequestPage/constants.ts` 의
> `OTHER_PURPOSE_OVERLAY` 와 같은 값). 구버전 문서의 문자열 저장도 배열로 정규화해 처리한다.
> - **(2026-10-15) 이름·저장값 변경**: `'Overlay 변경'` → **`'Overlay만 변경'`**. 그 이전 문서는 구 값
>   `'Overlay 변경'`으로 저장돼 있으므로 **두 값 모두 같은 항목으로 인정**한다
>   (`OTHER_PURPOSE_OVERLAY_VALUES` = 신·구 값, 프론트 `isOverlayPurpose`/`isOverlayOnlyPurpose`).
>   기존 문서의 저장값은 바꾸지 않았다(마이그레이션 없음) — 진행 중 문서의 결재 판정은 그대로다.
> - **(2026-10-15) 단독 선택 강제(화면)**: STEP 1 에서 'Overlay만 변경'은 다른 상세 목적과 함께 고를 수 없다
>   (충돌 클릭 → 확인 모달 → 반대쪽 해제, `docs/REQUEST.md` 참조). 따라서 새로 작성하는 문서는 이 항목을
>   고르면 항상 J 가 빠진다. **백엔드 검증은 추가하지 않았다**(사용자 결정) — 조합 판정(J 유지)은
>   그 이전에 저장된 조합 문서와 API 직접 호출을 위해 그대로 둔다.
> - **적용 범위는 일반 경로만**이다. `MAP 삭제`은 P·R·J·O 가 한 묶음의 병렬이라 제외하고
>   (`skip_j_stage()`가 `is_map_delete_edit()`이면 곧바로 거짓), `Only MAP`은 원래 J 가 없다.
> - **최종 승인 판정**: `j_approved` 는 원래 `len(j_steps) > 0` 을 요구해, J 를 만들지 않으면
>   나머지 단계가 모두 합의돼도 판정이 영원히 거짓이 되어 문서가 `under_review` 에 영구 정지한다.
>   그래서 `skip_j_stage()` 인 문서는 `j_approved = True` 로 둔다(Case G).
> - **검토 항목**: J 단계 전용 기능이므로 이 문서는 `fill_from_master()` 로 채우지 않는다
>   (J step 이 없으면 `review_items.is_stage_open()` 이 항상 거짓이라 화면도 닫힌다).
> - **메일**: `mailer.ROUTE_AGENTS_NO_J` — 반려 시 잔여 결재선 수신자와 '결재 경로' 카드에서
>   J 가 함께 빠진다. (2026-10-19) P 완료 통보(`notify_p_completed`)도 같은 기준으로 TE_J 를 빼고 TE_O 에게만 보낸다
>   (`docs/MAIL.md` §3 표). **결재 상세 '결재 경로' 탭**은 J 행을 `해당없음`으로 표시한다
>   (E·RA 와 같은 na 분기 — 없으면 '대기'로 영구 표시된다). 결재현황 목록 그리드의 J 칸은
>   step 이 없으면 자동으로 `해당없음` 이 되어 별도 처리가 없다.
> - 테스트: `test_j_step_not_created_when_other_purpose_is_overlay_only`,
>   `test_j_step_created_when_overlay_selected_with_others`,
>   `test_overlay_only_document_approved_without_j`
> - ⚠️ 판정은 **단계 생성 시점**에 이뤄진다 — 이미 J step 이 생성된 기존 문서는 영향이 없고,
>   재상신(round+1)하면 새 회차부터 규칙이 적용된다.
> - **(2026-10-19) 2구역(R) 제외** — 관련 없는 RFG 팀이 결재하지 않도록 R(+RV)도 뺐다(사용자 요청).
>   - **(2026-12-07) MAP 목적 EXISTING 일 때만 제외** — NEW·CLONE 은 새 MAP 을 만들어야 하므로 R 합의가 필요하다(사용자 결정).
>     `skip_r_stage()` = `skip_j_stage()` **이고** `detail.map_type == 'EXISTING'`(`RequestDocument.MAP_TYPE_EXISTING`).
>     빈 값·알 수 없는 값도 R 을 거친다(안전한 쪽, 사용자 결정 — 화면은 MAP 목적이 필수라 API 직접 호출·이전 문서만 해당).
>     R 을 거치는 경우는 일반 경로와 완전히 같다(R 담당자 지정·RV·System R(RS) 병렬·R 합의 후 3구역). J 는 MAP 목적과 무관하게 빠진다.
>     판정은 PL 전원 합의 시점이므로, 반려 후 MAP 목적을 바꿔 재상신하면 새 회차부터 바뀐 값으로 판정한다
>     (R 합의 이후에는 MAP 정보 잠금으로 MAP 목적을 바꿀 수 없다).
>   - **생성**: `_open_stage_after_pl` 이 `document.skip_r_stage()`(위 조건)이면
>     R 을 만들지 않고 PL(+SA) 전원 합의 직후 `_advance_to_parallel` 로 3구역을 연다 — 반려 후 재상신 R 생략
>     (Case T)과 같은 분기다. 3구역 기한 기준일은 PL 전원 합의 시각(P 4영업일, O·E·RA 6영업일).
>   - **진행 중 문서**: 판정은 J 와 같이 **단계 생성 시점**이다. 배포 시점에 PL 단계였던 문서는 PL 합의가
>     끝날 때 R 없이 진행되고, **R step 이 이미 생성된 문서는 그대로 R 을 거친다**(사용자 결정).
>   - **구역 정의(`pause_zones`)는 바꾸지 않았다** — R 이 진행 중인 기존 문서의 중단·재개·철회 판정이 깨지지
>     않게 하기 위해서다(Case T 와 동일). 2구역이 비어 있을 뿐이다.
>   - **메일**: `mailer.route_agents_for` 가 `skip_r_stage()` 이고 현재 회차에 R step 이 없으면 R·RV 를 뺀다(PL 단계 포함) —
>     반려 메일에 TE_R 이 빠지고 결재 경로 카드에도 R 이 나오지 않는다. R 이 이미 생성된 회차는 R 을 유지한다.
>   - **화면**: 결재 상세 '결재 경로' 탭의 R·System R 행은 '2구역' 머리글 아래 `해당없음`(PL 단계부터, 그 회차에 R step 이
>     없을 때). (2026-12-07) 이 '해당없음' 판정은 `PagedDetailView.tsx` 의 `skipRStage`(= `skipJStage` + MAP 목적 EXISTING)를
>     쓴다 — NEW·CLONE 문서는 PL 단계에서 R·System R 이 '대기중'이다. J 행은 계속 `skipJStage` 로 `해당없음`.
>     결재현황 목록 그리드는 Case T 와 같이 R 없는 회차를 그대로 처리한다(변경 없음).
>   - **R/J/O 완료 통보(`notify_rjo_completed`)를 보낸다(2026-12-07 변경, 사용자 결정 — 2026-10-19 엔 보내지 않았다)**.
>     NEW·CLONE 은 R(+RV·RS) 합의 후 O 가 끝나는 시점에(J 는 없으므로 완료로 본다) 일반 경로와 같이 보낸다.
>     EXISTING 은 R·J 가 모두 없어 O 가 끝나는 시점에 보낸다 — `approve_step` 의 통보 조건이 `_is_r_zone_complete` **또는**
>     (`skip_r_stage()` 이고 그 회차에 R·RV·RS step 이 없음)을 본다(`docs/MAIL.md` §3.5).
>   - MAP 정보 잠금(`has_map_info_approval`)은 고정 후결자 합의 이력으로 그대로 동작한다.
>   - 테스트: `test_r_step_not_created_when_overlay_only`, `test_r_step_not_created_for_legacy_overlay_value`,
>     `test_r_step_created_when_overlay_selected_with_others`, `test_in_progress_overlay_doc_with_r_step_keeps_r`,
>     `test_route_and_reject_mail_exclude_r_when_overlay_only`, `test_notify_rjo_completed_sent_when_overlay_only_existing`,
>     `test_notify_rjo_completed_sent_when_overlay_only_new_or_clone`, `test_skip_r_stage_only_for_existing_map_type`,
>     `test_overlay_only_new_or_clone_goes_through_r_and_rs`, `test_overlay_only_new_or_clone_approved_after_r_without_j`,
>     `SystemRStageTest.test_rs_created_for_overlay_only_new_or_clone`,
>     프론트 `PagedDetailView.overlayOnlyRoute.test.tsx`, 러너 `R-10`(EXISTING)·`R-11`·`R-22`(NEW)·`R-23`(CLONE)·`F-08`·`F-16`·`X-07`.

### Case A — 상신 (`submit`)
- 조건: `status == 'draft'`, **지정 PL 필수**(role='PL'인 사용자, **본인 지정 불가**), `_validate_bb_mapping` 통과.
- ✅ **인가(`_can_edit` = `doc_permissions.can_edit`)**: 작성자 본인 / 문서 공유 그룹 멤버 / MASTER 만
  상신할 수 있다(그 외 403). draft 를 **볼 수 있는 사람**과 **상신할 수 있는 사람**을 분리하기 위해
  조회 스코프와 별개로 검사한다. `resubmit` 도 같은 규칙이다(반려 문서는 의뢰자·지정 PL·공유 그룹 멤버·MASTER).
- ✅ **(2026-11-04) 중복 상신 차단**: 인가 직후 `_validate_not_duplicate` — 같은 라인·제품·process_id 의
  반려/검토중/중단 문서가 있으면 400. 규칙은 아래 "중복 상신 차단" 절. `resubmit` 등 이미 상신된 문서의 결재 동작에는 없다.
- **검증 순서**(하나라도 걸리면 400, 이 시점까지 DB 변경 없음): 지정 PL 파싱·검증 →
  `_validate_bb_mapping` → `_validate_ref_doc_st` → `_validate_post_approvers` → `_resolve_sales_agreers` →
  `_validate_sales_agreers`. 통과 후 한 트랜잭션에서 상태 전이 + step 생성이 이뤄진다.
  **(2026-10-20 추가)** `_validate_ref_doc_st`: 참조 요청서 '없음' 변경전/변경후 표가 켜진 문서(`merge_ref_mode=='none'`·
  `merge_applied`·Merge 사용 목적 선택)는 변경후 값과 4값이 같은 J/O 행만 st 'O', 나머지는 'X' 여야 하고 'O' 행의 요청 기준이
  기등록/layer삭제/미진행이면 안 된다(변경전 없음·변경후 있음·유효 행 1건 이상도 함께 검사). submit·resubmit·requester-resubmit·
  direct-approve 4곳(`_validate_bb_mapping` 과 같은 곳)에서 호출하며 peer-submit 에는 없다. 상세는 `docs/REQUEST.md` §4.1 2026-10-20 항목.
  **(2026-10-14 삭제)** `_validate_bb_mapping` 직후에 있던 J/O-layer 'SD 첫 숫자 ↔ Layer 일치' 검사
  (`layer_sd_check.validate_document`)를 submit·resubmit·requester-resubmit·direct-approve·peer-submit
  모두에서 없앴다 — SD 와 Layer 가 달라도 상신된다(`docs/REQUEST.md` §4.1 2026-10-14 SD-Layer 삭제 항목).
- ✅ **다중 지정 PL(2026-07)**: payload `designated_pl_loginids: [...]`(배열, 단일 `designated_pl_loginid` 도 호환). 지정 PL **전원**에 대해 `agent='PL', round=1` pending step을 각각 생성한다(`_resolve_designated_pls`로 파싱·검증). `document.designated_pl` FK 에는 **대표(첫 번째)** 만 기록(표시/하위호환용).
- 동작: `status → under_review`, `submitted_at` 기록, 기존 step 전체 삭제 후 PL step N개 생성. 통보처(있으면) 상신 메일 발송.
- ✅ **영업/기술지원 합의자(SA, 2026-08)**: `detail.sales_agreers` 에 지정된 PL 권한자마다 `agent='SA', is_parallel=True` step 을 **PL 과 같은 회차에 함께** 생성한다(`_create_sales_agreer_steps`). 지정이 없으면 step 자체를 만들지 않는다(화면·메일 모두 '해당없음'). 자세한 규칙은 **Case P** 참조.
- ⚠️ `_validate_bb_mapping`: "활성 + `process_id` 있는 J-layer 행은 모두 Bb 매핑 필수". **단 `additional_notes` JSON 파싱 실패 시 검증을 건너뛴다(통과 처리)** — 의도 확인 필요.
  (2026-08-18) 상신 시 비활성 행도 `additional_notes.jayerRows`에 저장되도록 바뀌면서(`docs/REQUEST.md`
  §4.1 2026-08-18 항목, `docs/E2E_TEST_AND_BUGS.md` B-58), 이 함수 자체가 `not r.get('disabled')` 조건으로
  비활성 행을 직접 제외하도록 수정했다 — 예전엔 프론트가 상신 전에 비활성 행을 걸러내 저장했기 때문에
  이 검증이 신경 쓸 필요가 없었다.

### Case B — PL 검토 합의 (`peer_approve`)
- 권한: **MASTER 또는 해당 PL 단계의 assignee 본인만**(`_get_caller_pl_step`가 호출자 담당 pending PL step을 찾음).
- ✅ **다중 PL 전원 합의(2026-07)**: 본인 PL step만 `approved` 처리 후, 현재 회차 **PL step 전원이 approved** 일 때만 다음 단계를 연다(`_advance_after_pl`, 문서 행 `select_for_update` 락으로 R 중복/누락 방지). 아직 미합의 PL이 있으면 `under_review` 유지(R 미생성).
- ✅ **(2026-08) 진행 판정에 SA 가 추가됐다** — `_pl_stage_complete` = `_all_pl_approved` **AND** `_all_sales_agreers_approved`. 즉 PL 전원 + 합의자 전원이 끝나야 `agent='R'`(또는 'MAP 삭제'의 P·R·J·O 병렬)이 생성된다.

### Case C — PL 검토 반려 (`peer_reject`)
- 권한: MASTER 또는 assignee 본인.
- 동작: 본인 PL step `rejected` → `status → rejected`(**다중 PL 중 1명이라도 반려하면 즉시 반려**).

### Case D — PL 수정 후 상신 (`peer_submit`)
- 권한: MASTER 또는 (현재 회차 pending PL step) assignee 본인. 문서 내용은 사전에 `/request` 화면에서 수정·update됨(`can_edit` under_review 분기가 pending PL 담당자 전원 허용).
- 동작: 본인 PL step `approved`(comment 앞 `[수정 후 상신]` 태그) → Case B와 동일하게 **전원 합의 시에만** R 생성.
- **(2026-10-14 삭제)** 단계 진행 전에 돌던 SD-Layer 일치 검사(2026-10-07 추가)는 없어졌다.

### Case E — R 합의 (`approve_step` agent='R', `views.py:250`)
- ✅ **(2026-11-13) System R(RS)이 있는 회차는 R(+RV) 합의만으로 아래 단계를 만들지 않는다** — RS 도 합의돼야
  (`_advance_if_r_zone_complete`) 병렬 단계가 생성된다. RS 가 나중에 합의하면 그 시점(스케줄러 판정 또는 MASTER 수동 합의)에 생성된다.
- 동작: R `approved` → **P(due: R당일 포함 4영업일), J(due: 6영업일, 병렬), O(due: 6영업일, 병렬)** 동시 생성.
  추가로 **E**(due: 6영업일, 병렬)는 `plel` 인 의뢰서에만 생성한다.
- ✅ **(2026-08) 기타 목적 'Overlay만 변경'(구 값 'Overlay 변경') 단독이면 J 를 생성하지 않는다**(`document.skip_j_stage()`).
  J 도착 메일과 검토 항목 채우기(`fill_from_master`)도 함께 건너뛴다 — 위 예외 항목 참조.
  **(2026-10-19)** MAP 목적이 EXISTING 인 이 문서는 R 자체가 없어(`skip_r_stage()`) 이 Case 를 거치지 않고, 같은 병렬 생성이
  PL(+SA) 전원 합의 시점(`_open_stage_after_pl`)에 일어난다. **(2026-12-07) NEW·CLONE 은 R 을 거치므로 이 Case 를 탄다**(J 만 빠짐).
  R step 이 이미 생성된 진행 중 문서도 이 Case 를 탄다.
- ✅ **(2026-08) J 도 이 시점에 생성**된다(예전엔 P 완료 후 생성). J 도착 메일(`stage_arrival(J)`)도
  여기서 발송되며, 수신자도 **미배정 시 TE_J 팀 전원**으로 바뀌었다(예전엔 고정 주소 1곳).
  J 가 팀원 누구나 선점하는 병렬 단계가 됐는데 대표 주소로만 보내면 자기 차례를 알 수 없다.
- **E(MASK) 생성 조건**: `document.has_ppid_plel()` — 저장된 J-layer 행의 `pp` 에 판정 키워드
  `plel`(대소문자 무관)이 **하나라도 있으면** E 단계를 생성한다(2026-08-18부터 `disabled` 행은 이 함수가
  직접 건너뛴다 — 비활성 행도 이제 저장되기 때문. `docs/E2E_TEST_AND_BUGS.md` B-58 참조). 하나도 없으면 Validation System
  판정이 `NA`(해당없음)라 MASK 가 검증할 대상 자체가 없으므로 E 단계를 만들지 않고, 메일 결재
  경로 카드와 상세보기 결재 경로에서도 E/EV 행을 표시하지 않는다. 대상/비대상 값 자체는
  E 단계가 생성된 문서에서 MASK 담당자가 확정한다(`docs/REQUEST.md` 참조).
  Only MAP 의뢰서는 P/O/E/J 없이 R→RA 로 끝난다.
- **Only MAP 예외**: `document.is_only_map()`이 참이면 P/O/E를 **생성하지 않고** `status → approved`로
  바로 전이한다(R 합의 = 최종 승인). 승인 메일(`enqueue_approved`)이 발송된다.

### Case F — P 합의 (`approve_step` agent='P'/'PV', `views.py:504`)
- ✅ **P 검토중 + 다중 검토자(2026-07)**: P도 J·O·E와 동일하게 **지정하기가 아닌 검토중(claim) 방식**으로 전환됐다
  (`_CLAIM_AGENTS`에 `P` 포함). R 합의로 생성된 P pending step은 담당 팀원(TE_P) 누구나 `claim_step`으로 선점한다.
- ✅ **검토자 지정 = 담당자 합의와 한 번에 처리(2026-07, R 담당자지정과 동일한 UX)**: 별도 지정 API 없이,
  담당자(선점자와 같은 팀 누구나)가 `approve-step/`(agent='P') 요청에 `reviewer_loginids`(배열)를 함께 보내면
  그 요청 **한 번**으로 검토자(PV) pending step 생성 + 담당자 단계 합의가 같이 처리된다(`_create_reviewers`, 순서:
  검증 전부 통과해야 생성 → 담당자 단계 approved 저장). 화면에서는 "검토자 검색 칸에서 골라 '합의' 버튼"
  으로 나타난다(R의 담당자 지정 화면에서 검토자를 함께 고르는 것과 동일한 패턴).
- 동작: P(담당자) `approved` → 지정된 검토자(PV)가 있으면 **검토자 전원 합의까지** 기다렸다가,
  담당자+검토자 **전원 합의 완료 시점**에 P 단계가 완료된다. **(2026-12-28)** 이때 같은 트랜잭션에서 Q 단계를 만든다. 완료 시 TE_O·TE_J 에 완료 통보
  (`notify_p_completed`)만 보낸다(`_notify_after_p_review`).
- ✅ **(2026-08) J 생성 책임 이동**: 예전에는 이 시점에 J(due: P 합의일 포함 4영업일)를 생성했으나,
  J 가 병렬 단계로 분리되면서 생성은 `_advance_to_parallel`(R 합의 시점)로 옮겼다. 그래서 이 함수는
  `_advance_after_p_review` → **`_notify_after_p_review`** 로 개명했고 통보만 남았다.
- ✅ **(2026-08) P 완료가 최종 승인 조건**: P(+PV) 완료는 이제 `approve_step` 최종 판정의
  독립 조건(`p_ok`)이며, P/PV 합의 자체가 판정을 트리거한다(P 가 마지막일 수 있으므로).
  **(2026-12-28)** P 뒤에 Q 가 열리므로 P 가 마지막이 되는 것은 Q 없이 진행하는 회차(`is_q_skipped`)뿐이고, Q/QV 합의도 판정을 트리거한다.
- PV(검토자)는 **담당자(P) 합의 후에만** 처리 가능(순차 진행, R단계 RV와 동일한 가드).
- 어느 쪽(담당자 또는 검토자 중 누구든)이 반려해도 즉시 `status → rejected`.

### Case G — P / J / O / E 최종 합의 (`approve_step` agent in P/PV/J/O/E/EV/RA, `views.py:509`)
- 동작: **P(담당자+PV 전원)**·**Q(담당자+QV 전원, 2026-12-28)**·J·O·(E 있으면 **E 담당자 + EV 전원**)·(RA 있으면 RA 전원)가 **모두**
  `approved`일 때만 `status → approved`. 그 전엔 `under_review` 유지.
- ✅ **(2026-08) J 를 뺀 문서(`skip_j_stage()`)는 `j_approved` 를 참으로 둔다** — J step 이 없으면
  기본 판정(`len(j_steps) > 0`)이 영원히 거짓이라 문서가 `under_review` 에 영구 정지한다.
- ✅ **(2026-08) 판정 트리거·조건에 P/PV 포함**: J 분리로 P 가 마지막 합의자가 될 수 있게 됐다.
  트리거에서 빠지면 P 가 마지막일 때 아무도 판정을 돌리지 않아 문서가 `under_review` 에 영구 정지하고,
  조건에서 빠지면 P 미완료인데도 J·O·E·RA 만으로 승인돼 버린다 — 둘 다 필요하다.
  (테스트: `test_general_route_approved_when_p_is_last`, `test_general_route_not_approved_while_p_pending`)
- ✅ **검토중(claim) 방식(2026-07)**: J·O·E는 지정하기 없이 **담당 팀원 누구나 '검토중'을 눌러 스스로 선점**한다.
  먼저 누른 1명이 assignee로 고정(취소·재클릭 불가)되고, **그 담당자만** 합의/반려할 수 있다(`_can_act_on_step`).
- ✅ **E 검토중 + 다중 검토자(2026-07)**: E도 P와 동일하게 검토중 선점 후, `approve-step/`(agent='E')에
  `reviewer_loginids`를 함께 보내 담당자 합의와 동시에 검토자(EV, 다중 가능)를 지정한다(별도 지정 API 없음, Case F 참고).
  최종 승인 판정 시 E는 **담당자 합의 + EV 전원 합의**(`_stage_reviewers_complete`, AND — 2026-08부터 P/PV와 동일한
  규칙. 그 이전엔 EV 중 1명만 합의하면 끝나는 OR 이었고 나머지는 `approve_step`이 `skip`으로 자동으로 닫았으나,
  지정한 검토자 전원의 확인이 필요하다는 요구사항에 맞춰 제거했다. 이미 그 시절에 닫힌 `skip` 이력은 그대로 둔다)를 요구한다.
  EV도 **담당자(E) 합의 후에만** 처리 가능(순차 가드).
- ✅ **(2026-08) E 는 2차 검토자 지정이 필수**: MASK 검증은 2인 확인 절차라서 담당자 혼자 합의로
  단계를 넘길 수 없다(P 는 지금대로 검토자 선택 사항, Case K-3 참고). `reviewer_loginids`가 비어
  있으면 `approve-step`이 **400**을 반환한다 — 검증은 담당자 단계를 `approved`로 저장하기 **이전**에
  수행한다(`@transaction.atomic`은 예외에만 롤백되므로, 쓰기 이후 400을 반환하면 그 쓰기가 커밋된
  채 응답만 실패하는 부분 커밋이 생긴다). **예외**: ⓐ 이미 검토자 없이 E 합의를 마친 기존 문서는
  `_stage_reviewers_complete()`의 하위호환 분기(검토자가 하나도 없으면 담당자 합의만으로 완료)로
  그대로 최종 승인까지 갈 수 있다 — E 가 이미 `approved`라 검토자를 지정할 경로가 없으므로 소급
  강제하면 영구 정지된다. ⓑ 되감기가 있던 배포에서 E 가 `pending` 으로 되감긴 뒤 EV step 이 살아남은
  레거시 문서는 `reviewer_loginids` 없이도 통과한다(살아있는 EV step 존재를 지정으로 간주).
  되감기를 없앤 뒤로는 같은 회차에서 E 가 다시 합의되는 경로가 없어 이 예외는 그 레거시 문서에만 걸린다.
- ⚠️ **(정정) J 합의/반려는 assignee 필터를 쓰지 않는다** — `approve_step`/`reject_step` 은
  `RA`/`PV`/`EV` 만 호출자 assignee 로 좁혀 조회하고, **`J`·`O`·`E`·`P` 는 회차당 단일 단계라
  필터 없이 조회한 뒤 `_can_act_on_step` 으로 인가**한다(그래서 선점자와 같은 팀이면 다른 사람도
  합의할 수 있다 — Case N 후속 "검토중 팀 공동 합의"). 예전 서술("본인 담당 step만 처리,
  `assignee__loginid` 필터")은 팀 공동 합의 도입 이전의 동작이다.
  최종 판정은 `all(s.action == 'approved' for s in j_steps)`로, 검토중 방식에서는 J step이 1개이므로 그 1명의 합의로 완료된다.
  (과거 다중 배정된 J 문서는 하위호환으로 전원 합의 로직이 그대로 적용된다.)
- ✅ **(2026-11-12 변경) 실제 처리자는 `acted_by` 에 따로 기록하고, 담당자(`assignee`)는 바꾸지 않는다**
  (`_record_actor`, 합의·반려 5지점 공통: `approve_step`/`reject_step`/`_advance_after_pl`[peer-approve·sales-agree·peer-submit]/
  `peer_reject`/`sales_reject`). 같은 팀원 B 가 A 의 선점 단계를 처리하거나 MASTER 가 다른 담당자 단계를 대신 처리하면,
  담당자는 A(또는 원래 지정자) 그대로 두고 처리자(`acted_by`/`acted_by_name`, 마이그레이션 `0060`)에 실제 처리자를 남긴다.
  화면(결재 경로 탭)·메일 결재 경로 카드는 **처리자가 있으면 처리자 이름·메일**을, 없으면 담당자를 보여 준다.
  이력 '반려' 탭 반려자는 원래부터 요청자 기준(`rejection_snapshots._rejected_by`)이라 그대로 맞다.
  - 이유: 담당자는 판정 로직(고정 후결자 MAP 잠금 `has_map_info_approval`, 후결자 관리 고정/추가 구분, 결재 경로 변경의
    합의 완료자 잠금·`designated_pl` 재계산, 재상신 검토자 프리필, 메일 수신자 등)이 쓰므로 덮어쓰면 MASTER 대신 처리 한 번에
    원래 담당자의 권한·메일·경로가 함께 바뀐다(2026-11-12 검토).
  - 메일: 기합의자·결재완료·철회 확인 대상·철회 완료(RA·SA) 수신자에 **담당자와 처리자를 둘 다** 넣는다(사용자 결정).
    반려 메일의 '반려한 본인 제외'는 처리자 기준이다(대신 반려한 MASTER 는 빠지고, 선점만 한 A 는 팀 메일로 받는다).
  - 이력 조회 MY 탭은 담당자 **또는 처리자**인 문서를 보여 준다. 결재 현황 목록 '현재 단계'·목록 엑셀 다운로드의 **반려 표시**(`반려됨 영업/기술지원 합의자(이름)`)도 처리자 이름을 쓴다(`approvalTable.ts` `buildStageText`). 진행 중 단계 이름은 처리자가 없어 그대로다.
  - 외부 조회 API 응답(`approval_steps`)에도 `acted_by_*` 필드가 추가된다(`docs/EXTERNAL_API.md`).
  - 합의한 J/O 를 내용 변경으로 대기중으로 되돌리면(재개·진행 중 Partial Shot 변경, 2026-11-30) 처리자도 비운다. 재개 자체는 더 이상 단계를 되돌리지 않는다.
  - **기존 데이터**: 아래 2026-09 방식으로 담당자가 이미 처리자로 덮어쓰인 J·O·E·P 단계는 처리자가 비어 있어 담당자(=당시
    처리자)를 그대로 보여 준다 — 화면·판정 모두 변화 없음. 원래 선점자는 그때 덮어써져 복구할 수 없다.
  - 2026-11-11 의 코멘트 앞 `[MASTER 이름 대신 처리]` 표시는 처리자 이름이 직접 보이게 되어 제거했다(머지 전 브랜치에만 있던 동작).
- (2026-09 ~ 2026-11-12, 폐지) **검토중(A) ↔ 실제 합의자(B)가 다르면 B가 최종 담당자로 갱신된다**
  (`_reassign_claim_actor`, `approve_step`/`reject_step` 저장 직전 호출). J·O·E·P 는 선점자(A)가
  아니라 같은 팀 누구나(또는 MASTER) 합의/반려할 수 있는데, 예전엔 실제로 버튼을 누른 사람(B)이
  아니라 **선점만 하고 처리는 안 한 A가 계속 `assignee`/`assignee_name`으로 남아**, 결재 경로
  탭·결재현황 목록·메일이 모두 A가 처리한 것으로 표시됐다. 이제 합의/반려 저장 직전에
  `step.assignee`를 실제 요청자(request.user)로 덮어써, 화면·메일·이력 모두 자동으로 B를
  최종 행위자로 표시한다. MASTER가 대신 처리해도 동일하게 MASTER가 최종 담당자가 된다.
  선점자 본인이 그대로 처리하면(가장 흔한 경로) 값이 같아 아무 변화가 없다.
  ⚠️ **적용 범위**: 실제로 `action`이 바뀌는 처리에만 적용된다(2026-09 MASK 반려 특례 제거 이후로는
  E/EV 도 다른 단계와 동일하게 반려 시 `action`/`assignee` 가 갱신된다 — 아래 Case H 참조). 이 변경
  **이전**에 이미 처리된 기존 문서의 `assignee`는 소급 반영되지 않는다(그 시점엔 A가 실제로 처리했을
  수도 있어 구분할 방법이 없다).
  테스트: `PEStageReviewerFlowTest.test_approve_by_different_team_member_becomes_final_approver`,
  `test_reject_by_different_team_member_becomes_final_rejecter`,
  `test_master_override_approve_becomes_final_approver`,
  `test_claimer_self_approve_assignee_unchanged`(회귀 방지).
- ✅ 동시성: 두 결재자가 거의 동시에 마지막 합의를 눌러도 문서 행 락(`select_for_update`)으로
  직렬화되어 approved 전이가 누락되지 않는다(2026-06 수정).

> **승인 완료 후처리(2026-08-05 기준)**: `new_status == 'approved'`가 되는 공통 지점에서는
> 승인 메일(`enqueue_approved`)과 통보처 메일(`enqueue_notify_approved`)만 적재한다.
> 2026-07 에 있던 '완성된 MAP 변경' 원본 반영 훅(`_apply_map_change_to_source`)은
> **기능과 함께 2026-08-05 삭제**됐다(상세는 `docs/REQUEST.md` 삭제 이력 참조).

### Case H — 단계 반려 (`reject_step`, `views.py:312`)
- 동작: 어느 단계든 해당 step `rejected`, `status → rejected`(즉시). **E/EV(MASK) 도 예외 없이 동일하게
  동작한다**(2026-09, §7 참조 — 반려 시 결재를 되돌리지 않던 '수정 요청' 특례는 완전히 제거됐다).
  테스트: `test_e_reject_rejects_document_like_other_agents`, `test_non_mask_reject_still_rejects_document`.
- ✅ **(2026-08) 반려 후 잔여 pending 단계 처리 차단**: 반려는 문서 `status`만 바꾸고 **잔여
  `pending` step 은 이력으로 그대로 남긴다**(설계상 의도). 예전엔 결재 액션들이 문서 상태를
  확인하지 않아 그 잔여 단계를 계속 처리할 수 있었다. 이제 `_blocked_progress_response`
  가드로 **`status == 'under_review'` 인 문서만** 결재를 진행할 수 있다(§6-8 참조).
- **메일(2026-07 개편)**: 작성자·기합의자 전원에 더해 **아직 합의를 마치지 않은 결재선 단계의 담당 팀 전원**에게 반려 메일이 간다(반려자 본인 제외). '이후 단계'를 정적 순서표가 아니라 문서의 실제 상태(`결재선 − 이미 approved 된 단계`)로 판정해, 병렬 단계(P·O·E·RA)가 서로 다른 속도로 진행돼도 누락되지 않는다. 상세는 `docs/MAIL.md` §3.1.

### Case I — 재상신 (`resubmit`)
- 조건: `status == 'rejected'`, 지정 PL 필수(본인 불가), bb 매핑 통과.
- 동작: `status → under_review`, **max(round)+1**로 새 PL pending 생성. 이전 round step은 이력으로 보존.
- ✅ **(2026-09) `submitted_at` 을 새 회차 시각으로 갱신**: 재상신 시 `document.submitted_at = timezone.now()`
  로 덮어쓴다. 예전엔 최초 상신 시각이 그대로 유지돼(1회차 고정), 여러 번 반려·재상신된 문서도
  상신일이 항상 1회차 날짜로 보였다. 영향: 결재현황 목록 기본 정렬(`d.submitted_at ?? d.created_at`)과
  이력조회 완료 문서 목록의 "상신일" 칼럼이 최신 회차 기준으로 바뀐다. 문서 상세보기 "회차별 이력"의
  1회차 행은 `submitted_at` 대신 **1회차 PL step 의 `created_at`** 을 쓰도록 분리해 영향받지 않는다
  (`PagedDetailView.tsx` `getRoundSubmittedAt`). 홈 화면 연간 통계(`docs/HOME_STATS.md` §1)의 귀속
  연도도 함께 바뀐다 — 의도된 동작(2026-09 결정).
- ✅ **다중 지정 PL(2026-07)**: Case A와 동일하게 `designated_pl_loginids` 배열을 받아 새 회차에 PL step **전원**을 생성한다(전원 합의).
- ✅ **검토자 프리필(2026-07)**: 수정·재상신 화면 진입 시 이전 회차에 지정했던 PL 담당자를 상신 모달의 검토자(designees)에 **미리 채운다**(통보처처럼). `doc.approval_steps` 중 최신 회차 `agent='PL'` step의 assignee로 복원하며, **수정(추가/삭제) 가능**하다. 구현: `RequestPage` 편집 로드 `useEffect`.

### Case J — 철회 (`withdraw` / `confirm-withdraw` / `reject-withdraw` / `cancel-withdraw`, 2026-08 전면 개편)

⚠️ **철회는 더 이상 임시저장(draft)으로 되돌리는 동작이 아니다.** 철회가 확정되면 의뢰서를
**완전히 삭제**한다(복구 불가). 진행 중인 결재는 이 문서에 **한 번이라도 관여한 팀의 확인**을 받아야 철회된다
(2026-11-22 — 대기중 팀 제외, 관여한 팀이 없으면 즉시 삭제). 삭제된 의뢰서는 **철회 이력**
(`WithdrawSnapshot`, 이력 조회 '철회' 탭, MASTER 전용)에 남는다(2026-11-22).
모델 `WithdrawRequest`(`models.py`), 마이그레이션 `0020`.

> ✅ **(2026-11-30 사용자 결정) '관여' 판정 = 사람이 판정·관여한 흔적이 있는 단계만** (`views.py` `_step_was_involved`, 화면 `utils/approvalTable.ts` `wasStepInvolved` 동일)
>
> - 관여: **담당자(assignee)** 가 있다(검토중 선점·지정·상신 시 지정) / **처리자(acted_by)** 가 있다(MASTER·팀원이 담당자 없이 대신 합의·반려) / **`was_involved`** 가 켜져 있다(합의한 J·O 가 내용 변경으로 대기중이 되며 담당자가 비워짐 — Case M, 마이그레이션 `0069`).
> - 관여 아님: 아무도 잡지 않은 대기중 단계, **변경 감지 자동 반려**(`layer_drift.auto_reject_document` — 담당자 없는 대기 단계를 반려로 찍는다)·System R 판정처럼 사람이 처리하지 않은 단계. 예전엔 "대기중이 아니면 관여"로 봐서, 자동 반려된 미선점 팀(P 등)이 반려 문서 철회의 확인 대상이 되고 팀 전원이 철회 요청 메일을 받았다(재현 확인).
> - 적용 위치: 진행 중 문서 철회(`_involved_pending_steps`, 1구역, `_extra_zone_target_steps`), 반려 문서 철회(1구역, `_extra_zone_target_steps`), 중단 확인 대상(`_pause_target_steps`).
> - 재개가 더 이상 담당자를 비우지 않으므로(Case M 2026-11-30), **중단→재개 뒤 철회해도 중단 전 검토중이던 팀이 빠지지 않는다**(예전엔 재개 초기화로 J·O 가 '관여 안 한 대기 팀'이 돼 철회 확인·메일에서 빠졌다 — 재현 확인).
> - 예외(사용자 확인): 2026-11-12 이전에 MASTER 가 지정 없이 대신 합의한 R 등은 담당자·처리자가 모두 비어 자동 처리와 구분되지 않아 관여로 보지 않는다.
> - 테스트: `backend/api/tests.py::WithdrawInvolvementJudgmentTest`(4건), `OSkipPauseResumeTest.test_reset_o_is_still_a_withdraw_target`, `frontend/src/utils/approvalTable.test.ts`.

- ✅ 권한(요청 자격): MASTER / 의뢰자 PL 본인 / 지정 PL 본인 / **문서에 지정된 공유 그룹
  (`shared_group`)의 멤버**(`can_withdraw`). 그 외 호출은 403.
  **(2026-08)** 판정 기준을 "의뢰자와 아무 그룹이나 공유" → "문서의 공유 그룹 멤버"로 변경했다(§9 참조).
- ✅ **MASTER 는 제약 없는 즉시 삭제(2026-08 확장)**: 아래 상태별 분기는 **MASTER 가 아닌
  호출자**에게만 적용된다. `withdraw` 호출자가 MASTER 면 문서 상태·사유·활성 철회 요청 존재
  여부와 무관하게 **항상** `_delete_withdrawn_document`를 즉시 호출해 삭제한다(요청 생성이나
  확인 절차를 거치지 않는다). 이 경로는 **완료 메일(`withdraw_completed`)을 보내지 않는다** —
  확인 절차 자체가 없어 "확인한 단계 팀에게 완료를 통보한다"는 전제가 성립하지 않기 때문이다.
  서버 로그 `[WITHDRAW_DOCUMENT] user=…(role=MASTER) doc=… status=… reason=…` 는 다른 경로와
  동일하게 남는다. 프론트(`ApprovalPage.tsx`)도 MASTER 로그인 시 상태와 무관하게 철회 버튼을
  노출하고, 철회 모달은 사유 입력 없이 즉시삭제 문구로 뜬다(`needsWithdrawConfirm` 이 MASTER 면
  항상 `false`). 테스트: `backend/api/tests.py::WithdrawFlowTest`
  (`test_master_can_withdraw_rejected_immediately` 등 5건).

**문서 상태별 분기 (`withdraw`, MASTER 가 아닌 호출자 기준)**

| 상태 | 동작 | 사유 |
|---|---|---|
| `draft` | 확인 없이 **즉시 삭제** (결재선이 없다). 프론트는 사유 입력란 없이 단순 확인 모달만 띄운다(2026-08) | 선택 |
| `rejected` | **철회 요청 생성** → 이 문서에 **관여했던 팀 전원** 확인 시 삭제(2026-11, 아래 "반려 문서 철회" 참고). 2026-08 의 '철회 불가'는 폐지 | **필수** |
| `approved` | **MASTER 만** 즉시 삭제, 그 외 403 (결재 완료본 = 이력, `can_delete` 와 같은 기준) | 선택 |
| `under_review` / `submitted` | **철회 요청 생성** → 이 문서에 **한 번이라도 관여한 팀** 전원 확인 시 삭제(이미 합의한 PL·R 등 포함, 대기중 팀 제외). 관여한 팀이 0팀이면 **즉시 삭제**(2026-11-22) | **필수** |
| `pause` | 400 — 재개한 뒤 철회한다 | - |

응답의 `deleted`(bool)로 "이미 삭제됨"과 "요청만 접수됨"을 구분한다.

**반려 문서 철회 (2026-11-09 추가)**

반려 문서가 정리되지 않고 계속 쌓이는 문제(사용자 리포트)로, 2026-08 에 막았던 반려 문서 철회를
다시 허용한다. 단 **즉시 삭제가 아니라 관여했던 팀 전원의 확인**을 받는다 — 반려 문서에는
진행 중(pending) 단계가 없으므로 '현재 단계'가 아니라 이 문서에 실제로 관여한 팀이 확인 대상이다
(2026-09 "반려했던 담당자가 모르는 사이 문서가 사라지면 안 된다" 원칙 유지).

- **요청 자격**: 기존 `can_withdraw` 그대로(MASTER / 의뢰자 / 지정 PL / 공유 그룹 멤버). MASTER 는
  종전대로 확인 없이 즉시 삭제한다. 사유는 **필수**(빈 사유 400).
- **확인 대상(`_rejected_withdraw_target_steps`, `views.py`)**
  - **1구역(PL·SA)**: **최신 회차**의 PL·SA 단계 전부. 담당자가 지정돼 있으면 관여로 보므로, 다중 PL
    중 아직 결정하지 않은 PL 도 포함한다(2026-11 결정). 담당자 없는 대기 단계만 뺀다.
  - **2·3구역(R·P·J·O·E·RA)**: `_extra_zone_target_steps` 와 같은 규칙 — 팀마다 **관여했던 단계 중 가장
    최근 회차** 1건을 대표로 삼고, 어느 회차에서도 관여하지 않은(늘 대기중이었던) 팀만 뺀다(2026-11-22 변경 —
    예전엔 최근 회차 단계가 대기중이면 이전 회차에 관여했어도 뺐다). 반려 문서에는 '현재 구역'이 없으므로
    1구역보다 깊은 구역 전부가 대상이다(`current_zone_idx=0` 으로 호출).
  - 대상이 0건이면(비정상 데이터) 400 `철회를 확인할 결재 단계가 없습니다.` — 요청을 만들지 않는다.
  - 예) 1회차 PL 합의 → R 반려 → 대상 = PL·R. 1회차 R 합의·J 반려(O 미선점) → 2회차 PL 반려(PL 2명) →
    대상 = 2회차 PL 2명·R·J(O 제외).
- **확인·거부·취소**: 서버 로직 변경 없음. 최신 회차의 대기 단계(검토중 등 담당자 있는 pending)는
  `_can_confirm_pause`(담당자 본인), 그 외(합의·반려된 단계, 이전 회차 단계)는 `_can_confirm_extra_zone`
  ("지금 그 팀" 누구나, PL·SA 는 그 단계 담당자 본인, RA 는 현재 후결자 전원)으로 판정한다.
  전원 확인 → 삭제 + `withdraw_completed` 메일. 한 단계라도 거부 → 요청 무효, 문서는 **반려 상태 유지**
  (응답 문구 `의뢰서는 반려 상태로 유지됩니다.`). 요청자 취소 → 반려 상태 유지.
- **동결**: 반려 문서는 결재가 진행되지 않으므로, 대신 확인 대기 중에는 **수정 저장(`update`, PUT/PATCH)과
  재상신(`resubmit`)이 400**(`_WITHDRAW_PENDING_EDIT_ERROR`)이다 — 확인 도중 회차가 바뀌면 대상 단계가
  무의미해진다. 이 `update` 차단은 상태와 무관하게 활성 철회 요청이 있으면 적용된다(진행 중 문서도 동일).
  프론트는 철회 요청중이면 [수정/재상신] 버튼을 숨긴다.
- **프론트(`ApprovalPage.tsx`)**: 목록·상세의 철회 버튼을 반려 문서에도 노출, `needsWithdrawConfirm` 에
  `rejected` 포함(사유 필수·'철회 요청' 버튼). 반려 문서 전용 문구 — i18n
  `approval.withdraw_reason_placeholder_rejected` / `withdraw_reason_hint_rejected` /
  `withdraw_requested_rejected_toast` / `withdraw_rejected_keep_rejected_toast` / `withdraw_confirm_status_rejected`.
  목록 칩·상세 배너(구역별 확인 현황)는 기존 컴포넌트를 그대로 쓴다.
- 테스트: `backend/api/tests.py::WithdrawFlowTest` `test_rejected_withdraw_*` 9건. 러너 W-02·W-16.
- ⚠️ **알려진 한계(2026-11-09 기록, 미수정)**: 삭제 API(`POST /api/documents/{id}/delete/`, `can_delete`)는
  반려·진행 중 문서를 의뢰자·지정 PL 이 **확인 절차 없이** 지울 수 있다(`doc_permissions.can_delete`:
  approved 외 상태는 MASTER/의뢰자/지정 PL). 화면에는 결재 현황에 삭제 버튼이 없지만 API 직접 호출로
  "관여 팀 전원 확인" 원칙을 우회할 수 있다. 사용자 결정으로 이번에는 기록만 남긴다.

**한 번이라도 관여한 팀만 확인 (2026-11-22, 사용자 결정)**

진행 중 문서 철회의 확인 대상을 "이 문서에 **한 번이라도 관여한 팀 전부**"로 정했다. 두 단계로 바뀌었다.

1. 아직 아무도 잡지 않은 **대기중 팀은 제외**(사용자 리포트 — 3구역 J·O 가 대기중인데도 확인 대상이었다).
2. 이어서 회차·구역별 실행 결과를 검토하던 중, **이번 회차에 이미 합의한 팀**(같은 구역의 O 합의, 앞 구역의 PL·R)은
   빠지는데 **예전 회차에 합의한 팀**은 들어가는 비대칭을 발견했다. 이에 따라 이미 합의한 팀도 포함하도록 바꿨다
   (반려 문서 철회와 같은 기준, 사용자 선택).

- **판정 (`_in_progress_withdraw_target_steps`, `views.py`)** — 아래를 합친다(System R 은 항상 제외).
  - **지금 진행 중인 단계** — `_involved_pending_steps`:
    - 담당자가 있는 단계(검토중 P·J·O·E, 지정된 R, PL·SA, 검토자 RV·PV·EV) → 대상
    - 후결자(RA) → **항상 대상**(자동 지정이지만 확인 대상 — 사용자 결정)
    - 담당자 없는 대기중 단계 → 제외. 단 같은 팀이 이전 회차에 검토중·합의·반려한 적이 있으면 대상(지금 그 팀 누구나 확인)
  - **1구역(PL·SA)**: **최신 회차**에 지정된 PL·SA 단계 전부(이미 합의한 PL 포함, 담당자 본인이 확인). 재상신 때 바뀌어
    최신 회차에 없는 예전 PL 은 묻지 않는다(사용자 결정).
  - **2·3구역(R·P·J·O·E·RA)**: 지금 구역보다 앞이든 같든 깊든, **어느 회차든 한 번이라도 관여한 팀**
    (`_extra_zone_target_steps(document, 0)` — 팀마다 관여했던 가장 최근 단계 1건, '지금 그 팀' 누구나 확인).
    이미 진행 중 단계로 들어간 팀(검토자 RV·PV·EV 는 소속 팀 R·P·E 로 환산)은 중복으로 넣지 않는다.
  - 실행 확인(2026-11-22, 시나리오 17건): 1회차 3구역(P 검토중·J/O 대기·RA) → PL·R·P·RA / 같은 상태에 O 합의 → +O /
    2구역 R 지정 전 → **PL 만**(즉시 삭제 아님) / 2회차 3구역에서 O 가 이번 회차 합의 → O 포함.
- **0팀이면 즉시 삭제**: 확인할 팀이 하나도 없으면 요청을 만들지 않고 바로 `_delete_withdrawn_document(..., PATH_NO_TARGET)` —
  `withdraw_completed` 메일 + 철회 이력. 사유는 그대로 필수. ⚠️ 일반 경로에서는 2구역부터 합의한 PL 이 항상 관여 팀이라
  **사실상 발생하지 않는다**(사용자 확인 후 규칙은 유지). 응답 `deleted: true`, 메시지 `확인할 관여 팀이 없어 의뢰서가 바로 철회(삭제)되었습니다.`
- **중단 요청은 철회와 기준이 다르다**(사용자 결정) — 중단은 지금 진행 중 단계 중 담당자가 있는(검토중·지정) 단계만 묻는다(Case M, 2026-11-23).
- **확인 순서는 자유다** — 서버는 `target_step_ids ⊆ confirmed_step_ids` 만 보고, 화면도 각자 자기 단계의
  [철회 확인]만 띄운다(로컬 실행으로 RA → O → J → P 역순 확인이 정상 동작함을 확인). 이미 합의한 단계(PL·R 등)는
  pending 이 아니므로 `_can_confirm_extra_zone` 으로 판정한다 — PL·SA 는 담당자 본인, R·P·J·O·E 는 지금 그 팀 누구나, RA 는 현재 후결자.
- **화면**: 철회 창은 진행 중 문서인데 대상이 0팀이면 `approval.withdraw_reason_hint_no_target`(바로 삭제됨) 안내와
  [철회하고 삭제] 버튼을 보인다. 판정은 서버와 같은 규칙의 `utils/approvalTable.ts` `hasInvolvedConfirmTarget`
  (화면 안내용 — 실제 처리는 서버가 판단). 배너·목록 칩은 서버 `target_step_ids` 를 그대로 쓴다.
- 테스트: `backend/api/tests.py::InvolvedTeamWithdrawPauseTest`, `WithdrawFlowTest`(이전 회차 관여·이미 합의한 팀 포함 검증),
  프론트 `approvalTable.test.ts` `hasInvolvedConfirmTarget`. 러너 W-09·W-17·W-18·W-19, M-12.
  기존 테스트 중 '미배정 단계도 확인 대상' 또는 '이미 합의한 PL·R 은 대상 아님'을 전제로 한 테스트와 러너
  M-03·M-04·W-07~W-11·W-15·R-21 은 새 규칙에 맞게 고쳤다.

**철회 이력 (`WithdrawSnapshot`, 2026-11-22 — 2026-08 '이력 미보존' 결정 변경)**

- 모델 `WithdrawSnapshot`(`models.py`), 마이그레이션 `0065_withdraw_snapshot`(+`WithdrawRequest.confirmed_by`),
  적재 `withdraw_snapshots.create_before_delete` — 반려 이력(`RejectionSnapshot`)과 같이 삭제 **직전** 제목·제품·의뢰자·
  상세 JSON·결재 단계 JSON 을 복사한다(원본 문서는 지워지므로 FK 없이 `source_document_id` 만 둔다).
- **상신 이후 문서의 모든 삭제 경로**에서 남긴다(`delete_path`): `no_target`(관여 팀 0팀 즉시) /
  `confirmed`(관여 팀 전원 확인 — 반려 문서 철회 포함) / `master`(MASTER 즉시, 메일은 종전대로 생략) /
  `delete_api`(`POST /documents/{id}/delete/`). 철회 거부·요청 취소는 문서가 남으므로 이력을 만들지 않는다.
- **임시저장(draft) 문서는 어느 경로로 지워져도 남기지 않는다**(2026-11-23 사용자 결정 — 상신 전이라 결재 이력이 없다):
  작성자 철회·MASTER 철회·삭제 기능·60일 자동 삭제(`scheduler.delete_stale_drafts`) 모두 해당. `create_before_delete` 가
  draft 면 아무것도 적재하지 않는다. 처음 넣었던 `draft`(임시저장 즉시 삭제) 경로 값은 제거했다(마이그레이션
  `0066_withdraw_snapshot_drop_draft_path` — 선택지만 바뀌고 DB 구조 변경 없음). 혹시 그 사이 쌓인 `draft` 기록이 있으면
  화면은 라벨 대신 값을 그대로 보여준다(`HistoryPage.tsx` `withdrawPathLabel`). 테스트 `test_draft_deletions_leave_no_snapshot`.
- 철회 경위: 사유, 요청자·요청일시(팀 확인 경로는 `WithdrawRequest` 값, 즉시 경로는 철회한 사람), **확인 기록**
  (`confirm_withdraw` 가 `WithdrawRequest.confirmed_by` 에 `{step_id, agent, round, loginid, name, at}` 를 쌓는다),
  삭제 처리자(즉시 경로는 철회한 사람, 확인 경로는 마지막 확인자)·삭제일시, 삭제 당시 상태.
- 조회: `GET /api/withdraw-snapshots/`(`search`·`ordering` 지원) — **MASTER 전용**(그 외 403, `IsMasterUser`).
  생성·수정·삭제 라우트는 없다. 화면은 `docs/HISTORY.md` '철회' 탭.
- 서버 로그 `[WITHDRAW_DOCUMENT]`·`[DELETE_DOCUMENT]` 는 종전대로 남긴다.

**요청 → 확인 → 삭제**

- **철회 요청**: 요청 시점의 현재(pending) 결재 단계 중 **관여한 팀의 단계**(위 2026-11-22) id 를 `target_step_ids` 로 기록한다.
  한 문서에 활성 요청(`state='requested'`)은 1건뿐이다. 상태 뱃지는 그대로 유지되고,
  목록 현재단계 칸에 '철회 요청중' 칩과 함께 **철회 확인이 필요한 팀 전체**를 작은 칩으로
  나열한다(아래 "이전 회차 도달 구역" 포함, `wr-need-chip`).
- ✅ **이전 회차 도달 구역도 함께 확인 대상(2026-09)**: 반려 후 재상신으로 회차가 바뀐 문서를
  철회할 때, **과거 회차에서 현재 구역보다 더 깊이 도달했던 구역**의 팀들도 `target_step_ids`에
  함께 들어간다(`_extra_zone_target_steps`). 예) 1회차가 2구역(R)에서 반려되고 2회차 1구역(PL)
  에서 철회하면 R도 확인 대상. 1회차 3구역·2회차 2구역까지 반려된 뒤 3회차 1구역에서 철회하면
  2·3구역 모두 대상. 반려했던 담당자가 재상신 후 철회로 조용히 사라지는 문서를 인지하지
  못하는 문제(2026-09 사용자 리포트)를 막기 위함이다.
  - **구역(zone) 판정**: `RequestDocument.pause_zones()`(중단 기능과 동일 표, CLAUDE.md
    "용어 정리" §)의 0-based 인덱스로 "구역"을 정의한다. 현재 구역(현재 회차 pending 단계가
    속한 구역)보다 인덱스가 큰 구역만 대상이다.
  - **팀 단위, 회차 무관**: 구역 안의 병렬 팀(3구역의 P/J/O/E/RA)마다 단계 1건만 대표로 삼는다 —
    같은 구역이 여러 회차에 걸쳐 반복 등장해도 회차별로 각각 확인받지 않고, '지금 그 팀' 누구나 한 번
    확인하면 된다.
  - ✅ **(2026-11-22 변경) 어느 회차든 한 번이라도 관여했으면 대상**: 대표 단계는 그 팀이 **관여했던
    단계 중 가장 최근 회차**다. 검토중(담당자 지정)·합의완료·반려는 "관여", `action='pending'`이고
    담당자가 없는 단계(대기중)는 관여가 아니다. **어느 회차에서도 관여하지 않은 팀만** 뺀다.
    - 🐛 **수정 전**: 팀의 '가장 최근 회차' 단계만 봐서, 1회차 R 반려 → 2회차 R 대기중일 때 반려된 문서를
      3회차에 철회하면 R 이 빠졌다 — 직접 반려했던 팀이 모르는 사이 문서가 삭제될 수 있었다(진행 중 문서의
      '관여한 팀만 확인' 원칙과도 어긋났다, 사용자 결정으로 수정). 반려 문서 철회(`_rejected_withdraw_target_steps`)도
      같은 함수를 쓰므로 함께 바뀐다.
    - 테스트 `WithdrawFlowTest.test_extra_zone_includes_team_involved_in_any_earlier_round`·
      `test_rejected_withdraw_includes_team_involved_in_any_earlier_round`(수정 전 코드에서 실패 확인),
      프론트 `hasInvolvedConfirmTarget`, 러너 W-19.
  - **인가(`_can_confirm_extra_zone`)**: 그 회차의 담당자 개인이 아니라 **'지금 그 팀'**이면
    된다 — MASTER 항상 / 팀 역할(`_ROLE_TO_AGENT`)이 있는 agent(R·P·J·O·E)는 같은 팀 누구나.
    RA(후결자)는 역할로 묶이는 팀이 없어(개인 지정형) 대신 **이 문서의 현재 후결자 전원**
    (`mailer.post_approver_users` — 고정 후결자 + C가문 추가 후결자) 누구나 확인할 수
    있다(2026-09) — 그 회차에 배정됐던 특정 개인으로 제한하지 않는다.
  - ✅ **(2026-10) 현재 구역/이전 회차 구역 구분 없이 한 목록으로 진행**: 상세보기 배너는 확인 대상
    팀 전체를 구역별(`N구역`)로만 묶어 한 번에 보여준다(예전의 "이전 회차에서 도달했던 구역도 함께
    확인이 필요합니다" 별도 섹션 제거, `ApprovalPage.tsx` `getWithdrawNeedItems`). 서버는 처음부터
    두 구역을 한 `target_step_ids` 로 잡고 확인 순서를 강제하지 않으므로 서버 변경은 없다.
    `zone_index` 가 없는 단계는 구역 이름 없이 묶는다(`NO_ZONE_INDEX`).
  - 🐛→✅ **(2026-10) 이전 회차 구역 단계의 '철회 확인' 버튼이 뜨지 않던 버그**: 버튼 후보를
    `action === 'pending'` 단계로만 찾아, 이전 회차에서 반려된(`rejected`) R 등은 배너에 `대기`로
    보이는데도 확인 버튼이 없었다(MASTER 도 동일, 철회가 확정되지 않음). 이제 `getWithdrawNeedItems` 의
    `mine`(현재 구역=`canConfirmPauseStep`, 이전 회차 구역=`canConfirmExtraZoneStep`)으로 찾는다.
    확인·거부 버튼은 내가 확인할 수 있는 미확인 단계가 하나라도 있으면 노출되고, 한 번 누를 때
    그 단계 하나만 확인한다(일괄 확인 아님 — 단계가 여러 개면 순서대로 누른다). `ApprovalStepSerializer.zone_index` 로 프론트가 구역을 구분한다.
    (2026-09) 이 값은 문서 직렬화기(`ZoneMapMixin`)가 문서당 1회 계산해 넘긴 `{agent: 구역 인덱스}`
    에서 읽는다. 문서 직렬화기 없이 단독으로 쓰는 경로(`rejection_snapshots.create_from_reject`,
    `ExternalRequestDocumentSerializer`)는 종전대로 `document.pause_zones()` 로 직접 계산한다.
- **철회 확인 (`confirm_withdraw`)**: 현재 회차 pending 단계는 **중단 확인과 같은 규칙**
  (`_can_confirm_pause`)이다 — 담당자(assignee)가 있는 단계는 그 담당자 본인, 미배정 단계는
  같은 팀(역할↔agent 일치) 누구나 1명, MASTER 는 항상. 이전 회차 도달 구역 단계는 위
  `_can_confirm_extra_zone` 규칙을 쓴다. **target 단계 전원**(현재 구역 + 이전 회차 도달
  구역)이 확인해야 확정된다(`confirmed_step_ids` 누적, `set(target) ⊆ set(confirmed)`).
  확정되는 순간 완료 메일을 적재한 뒤 `document.delete()` 를 호출한다.
- ✅ **(2026-11-11) MASTER 대신 확인 — 팀 선택 + `step_id`** (철회·중단 공통, `_pick_confirm_step`)
  - 🐛 **수정 전 버그**: 확인 API 가 `agent` 만 받아 그 agent 의 '확인 가능한 첫 단계'를 골랐고, 이미 확인한
    단계를 건너뛰지 않았다. 같은 agent 단계가 여럿(다중 PL·RV·PV·EV·RA)이면 MASTER 가 두 번째 단계부터
    같은 첫 단계만 반복 확인해(`confirmed_step_ids` 고정) 철회·중단이 확정되지 않았다. 화면에는 매번
    "확인했습니다" 토스트가 떠 정상처럼 보였고, 버튼이 그 단계에 묶여 뒤 단계(J·O·E·RA 등)로도 못 넘어갔다.
    담당자 본인 확인 경로는 영향 없었다(본인 단계만 확인 가능). 이전 회차 도달 구역은 팀당 대표 1건이라 무관.
  - **서버**: `confirm-withdraw/`·`confirm-pause/` 가 선택 파라미터 **`step_id`** 를 받는다. 주면 그 단계를 확인한다 —
    확인 대상(`target_step_ids`)이 아니거나 형식이 틀리면 400, 이미 확인한 단계면 400, 확인 권한(기존 규칙
    `_can_confirm_pause`/`_can_confirm_extra_zone`)이 없으면 403. `step_id` 없이 `agent` 만 오면 종전 방식이되
    **이미 확인한 단계는 후보에서 뺀다**(러너·투어·일반 사용자 경로 호환 + 위 버그 수정).
  - **프론트(MASTER 전용)**: 상세의 [철회 확인]/[⏸ 중단 확인]을 누르면 **'대신 확인할 팀 선택' 창**이 열린다.
    아직 확인되지 않은 대상 단계를 라디오 목록(한 팀만 선택)으로 보여 주며, 각 항목에 팀 이름(검토자는
    `PHPSI 검토자`·`MASK 검토자`·`RFG 검토자`처럼 소속 팀을 붙임)·담당자(미배정이면 '담당자 미배정 (팀 전체)')·
    구역·회차를 표시한다. [선택한 팀 대신 확인] → `step_id` 로 호출, 토스트 `{팀} ({담당자}) 대신 확인했습니다`.
    MASTER 가 아닌 사용자와 투어 모드는 종전대로 버튼 → 바로 확인(창 없음). 거부(`reject-*`)는 변경 없음.
    구현: `ApprovalPage.tsx` `openMasterConfirm`/`submitMasterConfirm`/`getMasterConfirmCandidates`, i18n `approval.master_confirm_*`.
  - 테스트: `WithdrawFlowTest`·`PauseFlowTest` 의 `test_master_*`/`test_step_id_*`/`test_pause_step_id_*` 8건.
- **철회 거부 (`reject_withdraw`)**: 확인할 수 있는 사람이면(현재 구역이든 이전 회차 도달
  구역이든) 거부도 할 수 있다. 단계 **하나만 거부해도** 요청 전체가 `rejected` 로 무효화되고
  결재가 그대로 이어진다.
- **요청 취소 (`cancel_withdraw`)**: **요청자 본인**(문서 작성자가 아니다 —
  `can_cancel_withdraw`)/MASTER 가 확인 완료 전에만 거둬들인다(`cancelled`).
  ⚠️ 확정 이후에는 문서가 이미 삭제돼 되돌릴 수 없다 — **되돌릴 수 있는 구간은 확인 대기 중뿐**이다.
- **동결**: 확인 대기(`requested`) 동안 `approve_step`/`reject_step`/`assign_step`/`claim_step` 이
  400 으로 차단된다(`_blocked_progress_response`). 확인 도중 단계가 넘어가면 대상 단계가 끝나
  확인이 영영 완료되지 않기 때문이다. 거부·취소되면 즉시 풀린다.
  - ✅ **(2026-11-22) 후결자·MASK 검토자 추가/제거도 동결**: `add/remove-post-approver`·`add/remove-ev-reviewer` 도
    `_blocked_progress_response` 를 거친다(철회·중단 확인 대기 중 400). 🐛 수정 전에는 철회 대기 중 확인 대상인 추가
    후결자를 제거할 수 있어, 그 단계가 사라진 뒤 남은 팀이 모두 확인해도 `target ⊆ confirmed` 가 성립하지 않아 문서가
    삭제되지 않고 동결된 채 남았다(화면엔 모든 칩이 '확인함', 확인 버튼은 아무에게도 없음 — 로컬 재현·스크린샷 확인).
    화면도 동결 중엔 후결자·검토자 관리 영역(칩 ×, '+ 추가')을 숨긴다(`canManagePa`/`canManageEv` 에 `!progressFrozen`).
    사용자 결정(발견 ② — 선택 1).
- ✅ **(2026-11-22) 철회 요청과 중단 요청은 동시에 걸리지 않는다** (사용자 결정, 발견 ① — 선택 1)
  - 철회 확인 대기 중 → 중단 요청 400 `철회 요청 확인 대기 중인 의뢰서는 중단을 요청할 수 없습니다…`
    (MASTER 포함, `doc_permissions.can_request_pause` 도 false 라 [⏸ 중단 요청] 버튼이 숨는다).
  - 중단 요청 확인 대기 중 → 철회 400 `중단 요청 확인 대기 중인 의뢰서는 철회할 수 없습니다…` (MASTER 는 종전대로 즉시 삭제).
    화면도 이때 [철회] 버튼을 숨긴다(목록·상세, MASTER 제외). 중단 확정(PAUSE) 문서는 종전대로 철회 400.
  - 🐛 수정 전: 철회 요청 → 중단 요청 → 중단 전원 확인으로 문서가 PAUSE 가 된 뒤에도 철회 요청이 살아 있어, 철회 확인을
    끝내면 **PAUSE 문서가 삭제**됐다("PAUSE 문서는 재개 후 철회" 규칙 우회, 로컬 재현·스크린샷 확인).
  - 테스트 `InvolvedTeamWithdrawPauseTest.test_pause_request_blocked_while_withdraw_pending` 외 4건, 러너 W-20·W-21·W-22.
- ℹ️ **철회 거부 뒤 마스터 DB 변경 자동 반려는 다음 스케줄러 주기에 판정한다**(2026-11-22 사용자 결정 — 유지).
  철회 요청 *취소*(`cancel_withdraw`)는 끝나자마자 `layer_drift.auto_reject_if_confirmed` 로 즉시 재판정하지만
  *거부*(`reject_withdraw`)는 하지 않는다. 그래서 거부 직후 다음 주기까지는 변경이 확정된 문서도 '검토중'으로 남아
  합의·반려가 가능하다(로컬 재현 확인). 다음 주기에 자동 반려되므로 놓치지는 않는다.
- ~~철회 이력은 남지 않는다(2026-08 결정)~~ → **2026-11-22 변경: 위 '철회 이력' 참고.** 문서 삭제 시 `ApprovalStep`·`WithdrawRequest` 가
  CASCADE 로 함께 사라지는 것은 같고, 서버 로그
  `[WITHDRAW_DOCUMENT] user=… doc=… reason=…` 도 종전대로 남는다.
- **메일**: 요청/완료/거부/취소 4종이 발송된다. 수신자 규칙은 `docs/MAIL.md` §3.2.
- 테스트: `backend/api/tests.py::WithdrawFlowTest`

### Case K — 담당자 지정 (`assign_step`, `views.py:331` 부근) — **R 전용**
- 동작: 현재 회차의 해당 agent pending step에 assignee 지정.
- ✅ 권한: 프론트 `canUserAssign`과 동일(`_can_assign_step`) —
  MASTER / 같은 팀(역할↔agent 일치) + 미지정일 때만. **PL·J·O·E·P 단계는 지정 불가**(J/O/E/P는 검토중 방식, ⚠️ 2026-07 P 포함으로 변경).
  또한 `agent`는 `R·P·J·O·E`만 허용(`agent='PL'`로 지정 PL을 덮어쓰는 우회 차단. `P`는 화이트리스트엔 남아 있으나 `_can_assign_step`이 항상 403 반환).

### Case K-2 — 검토중 선점 (`claim_step`, 2026-07, **P 2026-07 추가**) — **J·O·E·P 전용**
- 동작: 현재 회차의 해당 J/O/E/P pending step에 **요청자 본인을 assignee로 고정**.
- ✅ 권한(`_can_claim_step`): MASTER / 같은 팀(역할↔agent 일치) + pending + 미배정일 때만. `agent`는 `J·O·E·P`만 허용.
- ✅ 동시성: 문서 행 락(`select_for_update`)으로 중복 선점을 막고, 이미 배정된 경우 `409`를 반환한다.
  ⚠️ **(정정) 여기 있던 "'추가' 버튼으로 여러 명을 쌓아 `assignStepMultiJ` 호출" 서술은 삭제한다** —
  J 다중 배정 UI 와 `assignStepMultiJ` API 는 **지금 코드에 없다**(프론트 전체 검색 0건).
  검토중(claim) 방식 전환 전의 잔재이며, 현재 J 는 팀원 1명이 선점하고 같은 팀 누구나 합의한다.

### Case K-2-1 — 검토중 취소 (`unclaim_step`, 2026-08 추가) — **J·O·E·P 전용, 선점자 본인 + MASTER**
- 동작: 현재 회차의 해당 J/O/E/P pending step에서 **assignee/assignee_name 을 비워** 대기중(미배정)으로 되돌린다.
  claim_step 과 대칭인 `POST /api/documents/<id>/unclaim-step/`(`agent` 필수).
- ✅ 권한(`_can_unclaim_step`): MASTER / **선점자 본인**만. 같은 팀이라도 선점자가 아니면 취소할 수 없다
  (claim 의 "같은 팀 누구나 선점 가능"보다 좁다 — 남의 선점을 임의로 풀 수 없게 하기 위함).
- 취소 대상이 없으면(미선점) `400`, 권한 없으면 `403`. `claim_step`과 동일하게
  `_blocked_progress_response`(문서 상태·활성 철회 요청)로 동결된다.
- ⚠️ **J 검토 항목 검토자는 보존된다** — J 선점 중 지정한 `DocumentReviewItemReviewer` 는
  취소해도 지우지 않는다(재선점 시 그대로 이어서 편집). assignee 필드만 되돌린다.
- 취소 후엔 뱃지(대기중/검토중)와 결재 경로 그리드가 assignee 유무로 자동 파생되므로
  별도 상태 갱신 없이 즉시 대기중으로 표시된다(`approvalTable.ts`).
- 프론트: `canUserUnclaim`(`ApprovalFlow.tsx`), 버튼은 결재 화면의 '검토중' 버튼 옆에
  선점자 본인에게만 노출된다.
- 테스트: `backend/api/tests.py::PEStageReviewerFlowTest` (`test_unclaim_*`).

### Case K-3 — P/E 검토자 지정 (`approve_step`의 `reviewer_loginids`, 2026-07) — **P·E 전용, 다중 검토자**
- ⚠️ **별도 지정 API 없음**: R 담당자 지정(`assign_step`이 담당자+검토자를 한 번에 받는 것)과 동일한 UX를
  맞추기 위해, P/E는 **검토자 지정 전용 엔드포인트를 두지 않고** `approve-step/`(agent='P' 또는 'E') 요청에
  선택적 필드 `reviewer_loginids`(배열)를 함께 실어 보낸다. 이 요청 **한 번**으로
  검토자(PV/EV) pending step 생성과 담당자 단계 합의가 같이 처리된다 — 순서는
  `_validate_reviewers`(DB 쓰기 없는 검증) → `step.action='approved'` 저장 →
  `_create_reviewers`(실제 생성 + 검토자 메일 발송)이다(2026-07 수정, 검증 실패 시
  여전히 아무 것도 생성/변경되지 않음). ✅ **(2026-07 해결) 검토자 메일의 담당자 상태 오표시** —
  예전엔 검토자 생성(+메일 발송)이 담당자 승인 저장보다 먼저 실행돼, 검토자에게 가는 메일의
  결재 경로 카드에서 이미 합의한 담당자가 '검토중'으로 잘못 표시됐다(`docs/MAIL.md` §"결재 경로 카드" 참고).
- 동작: 검토중(K-2)으로 P/E를 선점한 뒤, **합의 가능한 사람 누구나**(선점자 포함 같은 팀 전원 —
  `_can_act_on_step`과 동일 조건, R의 "지정한 사람만"보다 넓음) 합의 시 검토자를 함께 지정할 수 있다.
  같은 팀(TE_P/TE_E) 인원이어야 하고, 담당자 본인은 검토자로 지정할 수 없다.
- 화면: 검토중 상태에서 '합의' 버튼 옆에 R 담당자 지정과 같은 검토자 검색 칸이 노출된다(Case K-5).
  목록에서 이름을 클릭하면 **바로 선택 칩으로 추가**되고(별도 '추가'/'확인' 버튼 없음), 이어서 입력하거나 칸을 다시 눌러
  계속 추가할 수 있다. 이 상태에서 **'합의' 버튼을 누르면** 선택된 검토자 지정 + 담당자 합의가 함께 처리되며,
  '반려'를 누르면 선택 내용은 버려지고 그냥 반려된다.
  ✅ **(2026-09) EV(MASK 검토자)에 한해 지정 취소/추가 기능이 생겼다** — Case K-4 참고. PV/RV는 여전히 범위 밖.
- 완료 조건: **E/EV·P/PV 모두 담당자 + 지정된 검토자 전원 합의(AND)** 다(Case F/G 참고, `_stage_reviewers_complete`).
  (2026-08 이전엔 E/EV만 1명 합의로 끝나는 OR 이었고 남은 EV 는 `skip` 으로 닫혔다 — §7 "EV 를 OR → AND 로 재전환" 항목 참고)
  검토자가 하나도 없으면 담당자 합의만으로 즉시 완료 — **P는 지금도
  이 경로가 정상**(선택 사항)이고, **E는 2026-08부터 검토자 지정이 필수**라 새 합의로는 이 경로에
  도달할 수 없다(위 Case G 참고). 이 하위호환 분기 자체는 남겨 뒀다 — 배포 이전에 검토자 없이
  E 합의를 마친 기존 문서를 영구 정지시키지 않기 위해서다.
- ⚠️ **운영 요건(E)**: `TE_E` 역할 사용자가 **2명 이상**이어야 한 명이 담당자로 선점한 뒤 다른 한
  명을 2차 검토자로 지정할 수 있다(담당자 본인은 검토자로 지정 불가). 1명뿐이면 E 단계가 막힌다.

### Case K-4 — MASK 검토자(EV) 추가/제거 (`add-ev-reviewer` / `remove-ev-reviewer`, 2026-09) — **EV 전용**

검토자를 잘못 지정했을 때(오탈자·인원 착오 등) 바로잡기 위한 기능. **결재 경로 탭이 아니라 문서
상세보기 하단 버튼 영역**(후결자 관리와 같은 자리·같은 형태)에 노출된다 — 처음엔 결재 경로 탭 안에
버튼을 넣는 안이었으나, 이미 있는 두 선례와 위치·형태를 맞추는 쪽으로 방향을 바꿨다:
**후결자 관리**(`add-post-approver`/`remove-post-approver`, 칩 + × 제거 + '+ 추가' 드롭다운, 하단 버튼
영역)와 **JOB팀 검토 항목**(`review-item-reviewer-add`/`review-item-reviewer-remove`, 이미 합의(확인)한
검토자는 해제 불가 가드).

- **위치·형태**: 상세보기 모달 하단(탭과 무관하게 항상 노출)에 "MASK 검토자" 칩 목록 + 대기중인 칩마다
  `×` 제거 + 검토자 검색 칸(2026-12-28 버튼+드롭다운에서 변경, Case K-5 — 고르면 바로 추가). 이미 합의(approved)한 검토자는 🔒 잠금 칩으로만
  표시되고 제거 버튼 자체가 없다.
- **권한(`_can_manage_ev_reviewers`)**: **TE_E 팀원 전원** 또는 **MASTER** — 담당자 한 명이 아니라 같은
  팀 누구나 처리할 수 있다(후결자 관리의 "작성자 본인만"과 다른 기준 — EV는 원래 담당자가 아닌 사람도
  검토자로 지정되므로, 잘못을 발견한 그 팀원이 직접 고칠 수 있어야 한다).
- **추가(`add-ev-reviewer/`, body: `loginid`)**: `status == 'under_review'` + 현재 회차 **E 담당자가
  이미 합의(approved)** 한 뒤에만 가능(아직 합의 전이면 EV 개념 자체가 없다). 검증 규칙은 K-3의
  `_validate_reviewers`와 동일 — 대상은 **TE_E 역할**이어야 하고, **E 담당자 본인**·**이미 지정된
  다른 EV**는 후보에서 제외. 성공 시 즉시 신규 EV에게 `stage_arrival` 메일 발송(기존 EV에게는
  알림 없음).
- **제거(`remove-ev-reviewer/`, body: `loginid`)**: 대상 EV가 현재 회차에서 **`pending`**(아직 합의
  전)일 때만 가능 — **이미 합의(approved)한 EV는 이력 보존을 위해 제거 대상에서 제외**한다(JOB팀
  검토 항목의 "확인한 검토자는 해제 불가"와 동일 가드).
- ✅ **최소 1명 유지(후결자와 다른 조건)**: 후결자(RA) 제거는 `Only MAP`·`requires_post_approver()`
  대상(C가문·연구소 제품) 문서에**만** 조건부로 마지막 1명을 막지만, MASK는 **2026-08부터 검토자
  지정이 모든 문서에서 항상 필수**이므로 EV는 문서 유형과 무관하게 **항상** 남은 EV가 0명이 되는
  제거를 막는다. 메시지도 후결자와 같은 어투로 통일: `"MASK 검토자는 최소 1명을 유지해야 합니다.
  변경을 원하시면 1명 추가 후 삭제하시기 바랍니다."`
- 테스트: `backend/api/tests.py::EvReviewerManagementTest`(`PEStageReviewerFlowTest`의 fixture 재사용).

### Case K-5 — 담당자·검토자 검색 선택 칸 (`MemberSearchSelect`, 2026-12-28)

팀 인원이 많으면 드롭다운만으로 찾기 어려워, 상신 창처럼 **입력칸 검색 + 목록** 방식으로 바꿨다(사용자 요청).
지정 규칙·서버 API 는 그대로다(화면만 변경). 공용 컴포넌트: `frontend/src/components/MemberSearchSelect.tsx`.

| 적용한 곳 | 선택 | 이전 방식 |
|---|---|---|
| '지정하기' RFG 담당자(R) | 1명 | 버튼 드롭다운 |
| '지정하기' RFG 검토자(RV) | 1명 또는 '검토자 없음' | 버튼 드롭다운 |
| '합의' 옆 PHPSI·MASK 검토자(PV/EV) | 여러 명(칩) | 버튼 드롭다운 |
| MASTER 대신 합의 창의 검토자 | 여러 명(칩) | 전원 체크박스 |
| JOB 검토 항목 검토자(§10) | 여러 명(칩) | 버튼 드롭다운 |
| MASK 합의 후 검토자 추가(Case K-4) | 고르면 바로 추가 | '+ 검토자 추가' 버튼 → 검색 목록(후보 조회가 실패하면 '로딩 중'에서 멈추던 문제도 해소) |

- 칸을 누르면 전체 목록이 열리고, 입력하면 **이름·ID·이메일·부서**로 좁혀진다. 담당자 본인과 이미 고른(지정된) 사람은 목록에서 빠진다.
- 검색만 하고 벗어나면 입력한 글자는 지워지고 기존 선택은 그대로다.
- 불러오는 중 / 실패(다시 시도 버튼) / 후보 없음 / 검색 결과 없음을 목록 안에 표시한다. JOB 검토 항목 후보는 상세를 열 때
  한 번 불러오므로 다시 시도 버튼이 없다(상세를 다시 연다).
- 목록은 화면 기준(`position: fixed`)으로 띄워 모달에 잘리지 않고, 아래 공간이 좁으면 위로 열린다.
- 크기: 높이·글자 크기는 옆 버튼과 같은 42px / 0.875rem, 너비는 펼친 목록과 같은 260px. '지정하기'의 확인·취소 버튼도 42px 로 맞췄다.
  JOB 검토 항목만 카드 안의 작은 줄이라 `small`(33px, '＋ 항목 추가' 버튼 높이)을 쓴다.
- 테스트: `frontend/src/components/MemberSearchSelect.test.tsx`.

### Case L — 결재 경로 변경 (`change_route`, 2026-10)

예전 '지정자 변경'(`change-designee`, 대표 PL 1명만 교체)을 **결재 경로 변경**으로 바꿨다. 상신 모달에서 사람을
지정하는 4개 항목을 진행 중에 수정한다.

| 항목 | 요청 키 | 단계 | 변경 가능 시점 |
|---|---|---|---|
| ① 검토자(PL, 다중) | `designated_pl_loginids` | `PL` step | PL 검토 단계(PL·SA 전원 합의 전) |
| ② 영업/기술지원 합의자(SA, 다중) | `sales_agreer_loginids` | `SA` step(병렬) + `detail.sales_agreers` | 〃 |
| ③ 추가 후결자(RA, 다중) | `post_approver_loginids` | R 합의 전엔 `detail.post_approvers`만, 후에는 `RA` step | `under_review` 동안(문서 유형에 RA 가 없는 MAP 삭제·ADI CD 변경은 불가) |
| ④ 통보처 | `notifiers` (`[{loginid,name}]`) | `detail.notifiers` (단계 없음) | `under_review` 동안 |

- **API**: `POST /documents/{id}/change-route/`. 요청에 **실린 항목만** 처리하고, PL·SA·후결자는 변경 후 **최종 loginid 목록**
  (합의 완료자 포함)을 보낸다. 새 회차는 열지 않고 **같은 회차 안에서 대기(pending) 중인 사람만** 추가·제거한다.
- **권한**: 작성자 본인(`doc_permissions.is_requester` — `requester_email` 폴백 포함) 또는 MASTER. 문서가 `under_review` 가
  아니거나 철회·중단 요청 확인 대기 중이면 `_blocked_progress_response` 로 400.
- **합의자 미지정 사유 (2026-10)**: 합의자가 필수인 문서(`requires_sales_agreer`, 상세 응답에 같은 이름의 읽기 전용 필드)에서
  SA 를 **모두 빼려면** 요청에 `sales_agreer_none_reason`(미지정 사유)을 함께 보내야 한다. 키가 없으면 저장된
  `detail.sales_agreer_none_reason` 을 쓰고, 둘 다 비어 있으면 400. SA 가 바뀌면 상신 때와 같은 규칙으로
  `detail.sales_agreer_none_reason`(필수 문서이고 SA 0명이면 사유, 아니면 `''`)과 `sales_agreer_none_reasons[회차]`
  (`_record_sales_agreer_none_reason`, 실제 남은 이번 회차 SA step 기준)를 갱신한다. SA 를 다시 추가하면 사유는
  지워지고, 다시 모두 빼려면 사유를 새로 받는다. SA 가 바뀌지 않는 요청에 실린 사유는 무시한다.
  화면: `RouteChangeModal` 이 필수 문서에서 SA 를 모두 제거하면 입력칸을 보여주고 사유가 비면 저장 버튼을 막는다.
- **합의 완료자는 수정 불가**: 이미 합의(pending 이 아닌 상태)한 PL·SA·RA 가 최종 목록에서 빠지면 400
  (`이미 합의를 마친 …은(는) 제외할 수 없습니다`). 화면은 🔒 칩(✕ 없음)으로 잠근다.
- **PL 가드**: PL 은 최소 1명. PL·SA 변경은 PL 단계가 끝나면(`_pl_stage_complete`) 400. 변경 후 대기 중인 PL·SA 가
  한 명도 없어 다음 단계를 열 트리거가 사라지는 변경도 400. 후보는 문서 지역의 제품 담당자(`document.pl_role()`),
  본인(작성자) 지정 불가, 중복 지정은 한 번만 반영.
- **후결자 가드**: 고정 후결자 지정 불가(400). Only MAP 은 후결자 총원 ≥ 1, `requires_post_approver()`(C가문·연구소 제품)는
  추가 후결자 ≥ 1. RA step 을 새로 만들 땐 `add-post-approver` 와 같은 기한 규칙(같은 회차 RA 기한, 없으면 R 합의일 +6영업일).
- **원자성**: 검증을 모두 끝낸 뒤에만 DB 를 바꾼다(한 항목이라도 실패하면 아무것도 바뀌지 않음). 변경이 하나도 없으면 400.
- **대표 PL**: `document.designated_pl` 은 변경 후 현재 회차 첫 PL step 으로 다시 계산. 새로 추가된 PL step 은
  `review_started_at` 을 기록한다(예전 지정자 변경과 동일).
- **메일**: 새 PL·SA·(R 합의 후)RA → `stage_arrival`(제목 `[이름님] [결재 요청] …`). 제외된 PL·SA → `route_member_removed`
  ("결재선 제외", 본인에게만, 모델 choices 변경 → 마이그레이션 `0050`). 제외된 RA → 기존 `post_approver_removed`.
  R 합의 전 후결자·통보처 변경은 메일 없음(통보처는 이후 결재 완료 시점에만 받는다).
- **화면**: 결재 상세 하단 '결재 경로 변경' 버튼(작성자 `requester_loginid` 기준 또는 MASTER, `under_review`, 확인 대기 요청 없음)
  → `RouteChangeModal`. 칩 + 검색 UI, 추가 예정(초록)·제거 예정(빨강 취소선, ↩ 로 취소), 저장 전 변경·메일 미리보기,
  PL 단계 종료 시 ①②는 잠금 안내. 변경된 항목만 전송하고 서버 거부 사유를 그대로 보여준다.
- 테스트: `backend/api/tests.py::ChangeRouteTest`, `frontend/src/components/RouteChangeModal.test.tsx`,
  케이스 러너 `L-12`.
- 이 개편으로 해소된 항목: `E2E_TEST_AND_BUGS.md` B-08(FK 없는 작성자 403)·R-11(이름 기반 작성자 판정)의 '지정자 변경' 부분,
  반려·중단 문서에서도 변경되던 문제, 다중 PL 중복·대상 선택 불가 문제.

### Case M — 결재 중단(PAUSE) 요청·확인·거부·재개 (2026-07, 거부·동결 강화 2026-08)

진행 중(under_review) 결재를 작성자가 **중단 요청** → 현재 단계 팀이 **확인 또는 거부** → (확인 전원 완료 시) 문서 `pause` 전이 → 작성자가 **수정 후 재개** 하는 흐름. 모델 `PauseRequest`(`models.py`), 마이그레이션 `0006`(모델 생성)·`0025`(2026-08, `state` choices 에 `rejected` 추가).

> ✅ **(2026-11-30 사용자 결정) 중단 = 현재 상태를 그대로 둔 채 잠시 멈춤.** 아래 이전 규칙 중 이 블록과 다른 것은 이 블록이 우선한다.
>
> | 항목 | 2026-11-30 규칙 | 이전 규칙 |
> |---|---|---|
> | 중단 확인 대상 | **이번 회차·이번 구역에서 관여한 단계** — 진행 중인 검토중·지정 단계 + **같은 구역에서 이미 합의한 단계**(예: 3구역 O 합의, J 검토중 → J·O 모두 확인). System R 제외, 이전 회차 관여는 보지 않음(철회와 다름) — `views.py` `_pause_target_steps` | 진행 중 단계 중 담당자 있는 단계만(2026-11-23) |
> | 중단 확인·거부 | 대상 목록(`target_step_ids`)이 기준 — 이미 합의한 단계도 확인·거부할 수 있다(`confirm_pause`·`reject_pause` 의 `action='pending'` 조건 삭제). 화면 [중단 확인] 버튼·MASTER 대신 확인 후보도 같다 | 대기 단계만 |
> | 재개 | **초기화하지 않는다** — 검토중·지정 담당자, 검토자(RV/PV/EV) 행, 합의 상태 모두 그대로 이어진다 | 구역 전체를 대기중으로 초기화(2026-09) |
> | 재개 예외 | **합의한 J·O 의 자기 화면 내용이 중단 중에 바뀌었으면 그 팀만 대기중**(담당자·처리자 비움, `was_involved=True`). J = 'Step 3 · J-ayer 정보'의 Jayer 표(Validation System 은 E팀 값이라 제외) / O = 'Step 4 · O-ayer 정보' 전체(Oayer 표·Partial Shot·TBV/TLV). 비교 기준은 중단 확정 시점 스냅샷(`PauseRequest.content_snapshot`), 스냅샷이 없는 옛 중단 건은 바뀐 것으로 본다 — `_reset_jo_if_content_changed`, `RequestDocument.j_page_content_same`/`o_page_content_same`. 검토중(합의 전) J·O 는 바뀐 내용을 보고 판단하므로 그대로 | 재개 시 O 만 Case U 비교로 유지 |
> | R | MAP 정보는 R 합의 뒤 잠겨(`map_info_locked`) 바뀌지 않으므로 해당 없음. 바꾸려면 MAP 삭제 후 새 요청서 | — |
> | System R | 이번 회차 **합의한 RS** 의 판정 입력(MAP 정보 Step 2 전체·요청 목적·라인~조리법)이 스냅샷과 다르면 RS 를 **대기로 되돌려** 스케줄러가 다시 판정한다(`_reset_system_r_if_map_changed`, 발견 보고 1 — 사용자 결정 2026-11-30). R 합의 뒤엔 MAP 정보가 잠겨 실제로는 R 합의 전 중단에서만 일어난다 | 구역 초기화로 늘 재판정 |
> | O 생략 회차 | 이번 회차가 O 생략 회차(Case U, P 는 있는데 O 없음)이고 O-ayer 화면 내용이 스냅샷과 다르면 **O 단계를 대기중으로 새로 만든다**(`_create_o_if_skipped_and_changed`, 기한 6영업일, 재개 알림에 포함). (2026-12-17) 바뀐 O 표가 0행·전부 미진행이어도 만든다(Case V 에서 O 제외) | 생성하지 않음(O 가 바뀐 내용을 못 봤다) |
> | 'MAP 삭제' | J/O 표를 쓰지 않으므로(작성 화면에서 J-ayer·O-ayer 단계 진입 불가, 저장 시 빈 표) 재합의 판정·O 생성이 일어나지 않는다 | — |
> | 재개 메일 | 구역 전체(합의 팀 포함, 중단 요청 메일과 같은 범위). 문구 "결재가 재개되었습니다. 중단 전 상태 그대로 이어서 진행해 주세요. (합의 후 내용이 바뀐 J/O 단계는 대기중으로 돌아가 다시 합의가 필요합니다.)" | "재개되었습니다. 확인 후 재합의 부탁드립니다." |
>
> 테스트: `backend/api/tests.py::OSkipPauseResumeTest`(재개 상태 유지·J/O 재합의 8건), `WithdrawInvolvementJudgmentTest`(재개 후 철회·재중단),
> `ResumeSystemRAndOSkipRoundTest`(System R 재판정·O 생략 회차 O 생성), `frontend/src/utils/approvalTable.test.ts`(중단 대상 같은 구역 합의 단계).
> 러너 M-14·M-15·M-16·X-17.

- **중단 요청 (`request_pause`)**: 작성자 본인(또는 MASTER) + `status == 'under_review'` + **활성 중단요청 없음** + **철회 요청 확인 대기 아님**(2026-11-22, Case J '철회·중단 요청은 동시에 걸리지 않는다')일 때. **사유(reason) 필수**. 요청 시점의 현재(pending) 결재 단계 중 **관여한 팀의 단계** id 를 `target_step_ids` 로 기록한다(2026-11-22, 아래 "관여한 팀만 확인"). 상태 뱃지는 **확인 완료 전까지 그대로 유지**(검토중), 목록 현재단계 칸에 '중단 요청중' 칩만 표시.
  - ✅ **메일 수신 범위는 구역 전체(2026-09)**: `target_step_ids`(확인 대상, pending)는 그대로지만, **메일 수신자는 그 단계가 속한 구역(CLAUDE.md "용어 정리" 표의 1/2/3구역) 전체**로 넓힌다(`RequestDocument.pause_zones`/`pause_zone_for_agent`, `mailer._pause_zone_step_ids`). 같은 구역에서 이미 합의를 마친 사람도 중단 사실을 알아야 하기 때문이다(합의를 마쳤다고 확인 의무가 생기지는 않는다 — 확인 대상은 그대로 pending만). 단계별로 담당자가 지정돼 있으면 그 사람에게만(개인 메일), 미배정이면 담당 팀 전체에게(팀 메일) 가는 기존 규칙(`resolve_withdraw_target_recipients`)은 그대로다.
- ✅ **(2026-11-23) 검토중·지정된 단계만 확인 + 0팀이면 즉시 중단** — 중단 확인 대상은 **현재 진행 중 단계 중 담당자가 있는
  (검토중·지정) 단계만**이다(`request_pause`: `[s for s in pending if s.assignee_id]`, System R 제외). **이전 회차 관여 여부는 보지
  않는다** — 1회차에 JOB 이 반려했어도 2회차에 JOB 이 대기중이면 묻지 않는다(사용자 결정, 철회와 다름 — 철회는 한 번이라도 관여한
  팀 전부). 후결자(RA)는 늘 담당자가 지정돼 있어 대상이다. 중단은 문서가 남고 재개 시 그 구역을 처음부터 다시 합의받으므로 지금
  실제로 검토하는 사람만 확인하면 된다. (2026-11-22 판은 철회와 같은 `_involved_pending_steps` 로 이전 회차 관여 대기 팀까지 넣었다.)
  대기중 팀도 중단 요청 메일은 받는다(구역 전체 발송 — `_pause_zone_step_ids`, 확인 의무만 없음). 확인할 단계가
  0개면(예: 2구역 R 담당자 지정 전, 2회차에 R 만 대기) 요청 즉시 `PauseRequest(state='confirmed')` 를 만들고 문서를 `pause` 로
  바꾼다 — 확정 처리(`confirmed_at`·`content_snapshot`·`pause_confirmed` 메일)는 `confirm_pause` 의 전원 확인과 같고,
  `pause_requested` 메일은 보내지 않는다. 응답에 `paused: true`. 화면(중단 요청 창)은 대상이 없을 때
  `approval.pause_reason_hint_no_target` 안내를 띄우고(`utils/approvalTable.ts` `hasInvolvedConfirmTarget`), 응답이
  `paused` 면 `approval.pause_immediate_toast` 를 띄운다. 테스트 `InvolvedTeamWithdrawPauseTest`(`test_pause_ignores_prior_round_involvement` 등),
  `PauseAndOtherActionMailTest.test_request_pause_splits_unassigned_zone_teams_by_team`, 러너 M-12·M-13.
  - **확인 대기 중·PAUSE 중 대기 팀의 검토중 잡기는 막혀 있다**(2026-11-23 실행 재확인): `claim_step`·`unclaim_step`·`assign_step`
    모두 `_blocked_progress_response` 로 400(MASTER 포함), 화면은 `progressFrozen` 으로 [검토중]·[지정하기]·[검토중 취소]를 숨긴다.
- **중단 확인 (`confirm_pause`)**: 현재 단계 담당자(assignee) 본인, 미배정 단계면 같은 팀(역할↔agent 일치), + MASTER (`_can_confirm_pause`). 병렬(P/J ∥ O/E)이면 **target 단계 전원**이 확인해야 최종 `pause` 전이(`confirmed_step_ids` 누적, `set(target) ⊆ set(confirmed)` 시 확정). 그 전엔 under_review 유지. **(2026-11-11)** `step_id`(선택)로 확인할 단계를 지정할 수 있고, `agent` 만 오면 이미 확인한 단계는 건너뛴다. MASTER 는 화면에서 '대신 확인할 팀 선택' 창으로 고른다 — 같은 agent 다중 단계(PV·EV·RA 등)에서 확정되지 않던 버그 수정 포함, 상세는 Case J '(2026-11-11) MASTER 대신 확인'.
- ✅ **중단 거부 (`reject_pause`, 2026-08 추가)**: 인가는 확인과 동일(`_can_confirm_pause` 통과하는 대상 단계가 있으면 거부 가능 — 확인할 수 있는 사람이면 거부도 할 수 있다, `reject_withdraw`와 동일 패턴). **대상 단계 중 하나만 거부해도 요청 전체가 무효화**된다(전원 확인이 더 이상 성립할 수 없으므로) — `state → 'rejected'`, 결재는 그대로 이어진다. 이미 확인을 마친 다른 대상 단계가 있어도 그 확인은 함께 무효화되며(재요청 시 처음부터 다시 확인받아야 함), 문서·단계 자체는 바뀌지 않는다. 메일 발송 없음(중단 기능은 원래 메일 범위 밖).
- **재개 (`resume`)**: 작성자 본인(또는 MASTER) + `status == 'pause'`. `pause → under_review` 로 되돌리고 **중단 시점 진행 중이던 구역부터** 이어간다(회차는 새로 만들지 않음). 문서 내용은 사전에 `/request` 편집(update)에서 저장되며, 재개 시 지정 PL 재선택 불필요(`RequestPage` 가 pause 문서 편집 시 상신 대신 `resume` 호출). 편집 화면 제목·안내도 '의뢰서 수정 후 재개'로 나온다(2026-11-23, `docs/REQUEST.md` '중단 문서 편집 화면 제목').
  - ✅ **(2026-09) 구역 전체를 처음부터 재합의하도록 초기화**: 예전엔 "멈춘 시점의 pending 단계만 유지, 이미 합의된 병렬 경로는 그대로"였으나, 문서 내용을 고쳐 재개하는 경우가 많아 이미 끝난 합의를 그대로 두면 바뀐 내용을 못 보고 지나칠 수 있었다. 이제 중단 시점 진행 중이던 구역(1/2/3구역, `RequestDocument.pause_zone_for_agent`) **전체**를 다시 대기중으로 되돌린다(그 구역에서 이미 완료됐던 단계 포함) — agent 성격에 따라 셋으로 나뉜다:
    - **검토중/지정 방식 담당자**(`R`/`P`/`J`/`O`/`E`): 담당자를 완전히 비우고(`assignee`/`assignee_name` 초기화) 대기중으로 — 재개 후 같은 팀 누구나(이전 담당자 포함) 다시 검토중 선점/지정해야 한다. `comment`는 지우지 않는다.
    - **그 담당자가 지정하는 검토자**(`RV`/`PV`/`EV`): **행 자체를 삭제**한다 — 담당자가 다시 정해질 때 이전 지정과 무관하게 새 검토자를 고를 수 있어야 하기 때문이다(예: P 담당자가 재개 전엔 최검토를 지정했더라도, 재개 후 새 담당자는 오검토를 지정할 수 있어야 한다). ⚠️ 그 검토자가 남긴 합의 의견은 함께 사라진다 — 담당자 단계 자체의 `comment`는 유지되므로 완전한 이력 소실은 아니지만, 과거 '되감기' 사고와 같은 종류의 트레이드오프임을 인지하고 의도적으로 선택했다(2026-09 결정).
    - **작성자가 상신 시 직접 지정하는 단계**(`PL`/`SA`/`RA`): 미배정 상태 자체가 없는 개인 지정 방식이라 담당자는 유지한 채 대기중으로만 되돌린다.
    - 다른 구역(이미 끝난 이전 구역, 아직 시작 안 한 다음 구역)은 손대지 않는다.
    - 메일 문구도 "확인해 주세요" → **"재개되었습니다. 확인 후 재합의 부탁드립니다."**로 바꿔 재합의가 필요함을 명시했다(`mailer.py`).
    - 구현: `views.py` `resume()`, 마이그레이션 불필요(기존 필드만 사용).
    - ✅ **(2026-11-04) 예외 — 이미 합의한 O 는 내용이 그대로면 유지(Case U)**: 중단 확정 시점(`confirm_pause`)에 문서
      `additional_notes` 원문을 `PauseRequest.content_snapshot` 에 저장해 두고(마이그레이션 `0058`), 재개 시 O step 이
      `approved` 이고 스냅샷과 지금 내용의 **Jayer·Oayer·MAP 정보**(`RequestDocument.o_review_content_same`)가 같으면
      O 만 초기화 대상에서 뺀다 — 담당자·합의 시각·코멘트가 그대로 남고, 재개 알림(`enqueue_pause_resumed` 의
      `exclude_step_ids`)도 받지 않는다. 같은 구역의 다른 단계는 기존대로 초기화된다. 스냅샷이 없는 중단 건(기능 배포 전
      확정분)은 비교할 수 없어 기존처럼 초기화한다. 상세는 §2 Case U.
  - ✅ **재개 알림도 같은 구역 전체(2026-09)**: 중단 중엔 결재 액션이 막혀 있어(아래 "동결") 구역 구성이 바뀌지 않으므로, 재개 시점의 pending 단계에 `_pause_zone_step_ids`(위 "중단 요청"과 동일 로직)를 적용하면 **중단 요청 메일을 받았던 사람 전원이 재개 알림도 받는다**(별도 이력 추적 없이 구역 재계산만으로 성립). 위 초기화로 재개 시점엔 이미 구역 전체가 pending이라, 이 시점엔 사실상 위 초기화 대상과 같은 집합이 된다.
  - ✅ **MAP 정보 잠금(2026-09)**: R(+RV) 단계가 **이미 합의(approved)를 마친 뒤에 중단**됐다면(경로 무관 — 일반/Only MAP 은 2구역 완료, 'MAP 삭제'는 R이 3구역 소속이라 다른 병렬 단계보다 먼저 끝났을 수도 있음, `RequestDocument.is_r_stage_completed`), 재개 전 편집에서 **MAP 정보(StepMap 소유 필드, `RequestDocument.MAP_INFO_FIELDS`) 를 바꿀 수 없다**(`doc_permissions.map_info_locked`). R 이 이미 검토를 마친 MAP 정보를 되돌아가 바꾸는 걸 막기 위해서다. R 단계 자체가 없는 'ADI CD 변경'은 대상이 아니다(MAP 정보 필드 자체가 없음). 프론트(`StepMap`, `map_info_locked` 응답 필드)는 read-only 처리 + 안내 문구로 막고, 백엔드(`RequestDocumentViewSet.update`)는 값이 실제로 달라지면 400 으로 재차 거부한다(직접 API 호출 우회 방지).
    - **(2026-10-19 확대 — 중단 전용 → 수정 가능 상태 전체, 지난 회차 합의 이력 기준)**: 3회차에 R 합의 → 이후 반려 → 재상신 편집 중 제품 이름을 지웠다 다시 입력하자 MAP 목적이 NEW 에서 EXISTING 으로 바뀌어 상신된 사례(사용자 보고)가 있었다. 사용자 결정에 따라 아래처럼 바꿨다.
      - **조건**: 지난 회차를 포함해 **R(+RV) 전원 합의 회차가 하나라도 있거나, 고정 후결자(`settings.POST_APPROVER_LOGINID`) RA 가 합의한 적이 있으면** 잠근다(`RequestDocument.has_map_info_approval` — `approval_steps.all()` prefetch 캐시만 사용). 이후 회차에서 R 이 직접 반려해도 잠금은 풀리지 않는다(MAP 을 바꿔야 하면 MAP 삭제 후 새 요청서).
      - **상태**: `pause` 뿐 아니라 `rejected`·`under_review`·`submitted` 에도 적용(`doc_permissions.MAP_INFO_LOCK_STATUSES`). `draft`·`approved`(MASTER 수정)는 대상이 아니다.
      - ✅ **(2026-11-05) MASTER 예외**: MASTER 는 잠기지 않는다 — 편집 화면 read-only 도 풀리고(상세 응답 `map_info_locked` 를 요청자 기준으로 계산, MASTER 는 항상 false) `update` 의 400 도 적용되지 않는다(`doc_permissions.map_info_locked(document, user)`). 사용자 결정: "MASTER 는 대부분의 제약에서 예외가 되어야 한다. 어떤 상황에서든 대처를 해줄 수 있어야 하기 때문이다." 테스트: `MapInfoLockAfterApprovalHistoryTest.test_master_is_exempt_from_lock`.
      - ✅ **(2026-11-27) CC 적용 여부(`mshot_change_cc`)는 잠그지 않는다**: R 검토 대상이 아니다(상세 모달에서도 MAP 정보(R) 탭이 아니라 '의뢰 상세' 탭에 표시). 잠금 비교는 `RequestDocument.MAP_INFO_REVIEWED_FIELDS`(= `MAP_INFO_FIELDS` − `MAP_INFO_NOT_REVIEWED_FIELDS`)로 한다. 편집 화면도 그 칸만 열려 있다. 아래 "CC 적용 여부 — 잠금·R/O 재합의 제외 (2026-11-27)" 절 참조.
      - **범위**: MAP 정보에 더해 의뢰 상세의 **요청 목적·라인·조합법·제품 이름·조리법**도 잠근다(`RequestDocument.MAP_LOCK_STEP1_FIELDS`). 라인/제품이 바뀌면 StepMap 이 초기화되고 EXISTING 이 자동 재매칭되며, 조합법·조리법을 바꾸면 제품 이름이 지워지기 때문이다. 프론트는 `Step1` 의 해당 입력·버튼을 disabled + 안내 문구(`request.step1_locked_notice`), 백엔드 `update` 는 값이 달라지면 400.
      - ✅ **(2026-11-09) 요청 기준에 따른 요청 목적 변경 예외**: 요청 목적은 STEP1 에서 직접 고를 수 없지만, J·O 표 요청 기준이 바뀌어 STEP4→5 '요청 목적 확인'(취소 없이 '확인'만)으로 **신규·차용·신규+차용 사이**에서 바뀌는 것은 허용한다. 서버는 변경 전·후가 모두 이 셋 중 하나이고 변경 후 값이 같은 요청의 J·O 표로 계산한 값(`RequestDocument.expected_request_purpose`)과 같을 때만 통과시킨다(`changed_map_info_fields(new_detail, new_notes)`). 그 외는 기존대로 400. 상세는 `docs/REQUEST.md` "기능 변경 (2026-11-09 — 잠긴 문서도 요청 기준에 따른 요청 목적 변경 허용 …)".
      - ✅ **(2026-11-10) 옛 문서 편집 로드 백필 오판 수정**: 필드 도입 전 문서(`prodc_scope` 2026-08-03, `map_change_reason` 2026-08-06 이전 저장)는 편집 화면이 로드 시 값을 채워(`prodc_scope` = 저장값 || 리전 역추론, `map_change_reason` = 저장값 ?? '') 보내는데, 서버가 키 없음(None)과 비교해 잠금 위반으로 판정해 수정·재상신이 전부 400 으로 막혔다. 이제 `changed_map_info_fields` 가 저장본·요청본을 같은 백필 규칙으로 채운 뒤 비교한다(`RequestDocument._with_edit_load_backfill`). 실제 변경은 계속 400. main 병합 후 '숫자 확인 필수'(`num_check`·`num_check_value`·`num_check_images`, 로드 시 `'해당 없음'`·`''`·`[]`)도 같은 규칙으로 보정한다. NEW+PPPP 옛 문서가 화면에서 '해당 있음'으로 자동 전환돼 400 이 나던 문제는, '숫자 확인 필수' 도입 전 문서(저장본에 `num_check` 키 없음)를 판정·검증하지 않고 저장 시 키도 보내지 않도록 해 해결했다(`docs/REQUEST.md` 같은 항목). 같은 날 잠금 영역의 키보드(Tab) 입력도 `<fieldset disabled>` 로 막았다. 상세는 `docs/REQUEST.md` "버그 수정 (2026-11-10 — MAP 정보 잠금: 옛 문서의 편집 로드 백필 …)".
      - **R 이 나중 회차에 다시 열리는 경우(검토 결과)**: 일반 경로는 고정 후결자 반려, 또는 P/J/O/E·비고정 RA 반려 후 Jayer·조합법·조리법이 바뀐 재상신이면 R 이 다시 생성돼 R 이 반려할 수 있다(`_should_skip_r_stage`). Only MAP·MAP 삭제의 재상신은 항상 R 이 다시 생성된다. PL 단계 중 작성자 재상신(`requester_resubmit`)은 (2026-11-20부터) `resubmit` 과 같은 R 생략 판정을 따른다 — 반려 이력이 없거나 내용이 바뀌었으면 R 이 다시 생성된다(Case R·Case T). 이때도 MAP 정보는 잠겨 있으므로 R 반려 사유가 MAP 변경이면 MAP 삭제 후 새 요청서로 처리한다.
      - 판정 함수 `is_r_stage_completed`(현재 회차 기준)는 더 이상 잠금 판정에 쓰이지 않는다(남겨 둠).
      - 상세·검증·알려진 한계는 `docs/REQUEST.md` "기능 변경 (2026-10-19 — MAP 정보 잠금 확대)" 참조.
  - ✅ **(2026-11-30) 버튼 문구 — 이동 버튼 '▶ 수정' / 실제 재개 버튼 '재상신'** (사용자 결정): 결재현황 상세 모달·홈 표 행·홈 상세
    모달의 [▶ 수정 후 재개]는 누르면 편집 화면(`/request`)으로 **이동만** 해서 문구가 흐름과 맞지 않았다. 이 세 곳은 새 키
    `approval.resume_edit`("▶ 수정" / "▶ Edit")로 바꿨다. 편집 화면 하단 제출 버튼과 제출 확인 창(제목·최종 버튼)은 누르면 실제로
    `resume` 을 호출하며, 기존 키 `approval.resume` 값을 "재상신" / "Resubmit" 으로 바꿨다(버튼은 "📤 재상신").
    동작·API·회차는 바뀌지 않는다(재개는 여전히 회차를 새로 만들지 않는다). 편집 화면 제목 `request.resume_edit_title`
    ("의뢰서 수정 후 재개")·확인 창 안내 문구는 그대로다.
  - ✅ **마감 기한 연장(2026-07)**: 재개 시 **멈춘 기간(중단 확정 `confirmed_at` ~ 재개일, 달력일)만큼** 현재 회차 pending 단계의 `due_date` 를 뒤로 민다. 중단 동안 남은 기한이 깎이지 않는다.
  - ✅ **변경 이력 기록(2026-08)**: 재개 전 `/request` 편집에서 내용을 고쳤다면 **수정 전 스냅샷이 `additional_notes.history[]`에 남는다**(`RequestPage/index.tsx` `buildEnrichedForm`의 `shouldAddHistory`가 `isRejected || isPause`). 종전엔 재상신(`isRejected`)일 때만 이력을 쌓아, 중단 후 재개하며 수정한 내용은 상세보기 '이력 확인'에서 전혀 비교할 수 없었다(회차도 안 올라가므로 다른 방법으로도 알 수 없음).
  - ✅ **목록 표시**: PAUSE 동안 결재현황/홈 목록의 '최종 완료예정' 칸은 날짜 대신 **`중단`**(회색)으로 표시한다(기한이 지난 것처럼 빨갛게 보이지 않도록). `ApprovalPage`·`HomePage` 공통. **(2026-08)** '현재 단계 완료예정' 컬럼 자체가 사라졌고(§3.5), 병렬 단계 중단은 그리드 6칸을 전부 `PAUSE` 뱃지로 덮는다(§3.3.2).
- **요청 취소 (`cancel_pause`)**: 확인 완료 전(`requested`) 요청을 작성자/MASTER 가 철회(`cancelled`).
- **자동 취소**: 요청중(requested) 상태에서 결재가 정상 진행(합의 `approve_step`/반려 `reject_step`)되어 단계가 넘어가면 기존 요청을 `cancelled` 처리(`_cancel_active_pause_requests`).
- ✅ **동결(2026-08 확장)**: `status == 'pause'`(확정 후)뿐 아니라 **활성 중단 요청이 확인 대기 중(`state == 'requested'`)인 동안에도** `approve_step`/`reject_step`/`assign_step`/`claim_step`/`unclaim_step` 이 400 으로 차단된다(`_blocked_progress_response`, 철회 요청 동결과 동일한 이유·패턴). 예전엔 **전원 확인이 끝나 `status` 가 `pause` 로 바뀐 뒤에만** 차단돼, 확인을 기다리는 동안 대상 단계가 검토중·합의까지 진행되며 중단 요청이 무력화되는 문제가 있었다(2026-08 수정 전 버그). 프론트도 동일 시점에 `actableStep`/`claimableStep`/`assignableStep`/`unclaimableStep` 계산에서 대상을 찾지 않아(`progressFrozen`, `ApprovalPage.tsx`) 합의·검토중·지정하기·검토중취소 버튼 자체가 노출되지 않는다(철회 요청 확인 대기 중에도 동일하게 적용 — 예전엔 서버는 막았지만 버튼이 그대로 보여 클릭 후에야 400 에러를 알 수 있었다). 작성자의 요청 취소, 확인 대상자의 확인·거부만 가능.
- **인가/수정**: `doc_permissions.can_edit` 에 pause=작성자 본인 허용, `can_request_pause`/`can_resume` 헬퍼 추가. 시리얼라이저가 `can_request_pause`/`can_resume`/`pause_request`(state·reason·target/confirmed step ids) 를 내려줘 프론트가 버튼·배너·확인현황을 렌더한다.
- ⚠️ `PauseRequest.resolved_at`(거부·취소 시각) 필드는 추가하지 않았다 — 대응하는 `WithdrawRequest.resolved_at` 도 현재 API 응답·화면 어디에도 노출되지 않는 write-only 필드라(직렬화 시 활성 상태만 내려주므로 거부·취소된 요청은 응답에서 아예 빠진다) 대칭을 맞출 실익이 없다고 판단했다(2026-08). 필요해지면 그때 `resolved_at` 추가 + 직렬화 + 화면 표시를 함께 설계한다.
- 테스트: `backend/api/tests.py::PauseFlowTest`(추가: 거부 동작, `requested` 상태 동결)

### Case N — R단계 개편: 담당자 → 검토자 → 후결자(병렬) (2026-07)

RFG(R) 단계를 **담당자(1명) → 검토자(0~1명) → 후결자(병렬)** 로 재구성했다.
신규 agent: `RV`(검토자), `RA`(후결자). 마이그레이션 `0008`.

- **담당자(R)**: PL 전원 합의 후 생성되는 기존 R 단계(RFG 팀 1명). **지정하기**로 지정.
- **검토자(RV)**: 지정하기에서 담당자와 **함께** 지정(선택 — '검토자 없음' 가능, RFG 팀). 지정 시 `RV` 단계 생성(`assign_step` 확장, `reviewer_loginid`). 담당자 합의 **후에만** 처리 가능(`approve_step` 순차 가드).
- **전환(병렬)**: 담당자(검토자 있으면 검토자까지) 합의 시 `_advance_to_parallel` → **P(4영업일)·O(6영업일)·E(6영업일, 병렬, `plel` 시에만) + 후결자(RA, 6영업일 병렬)** 생성.
  - **Only MAP**: P/O/E 없이 **후결자(RA)만** 생성 → 후결자 전원 합의 시 최종 승인. (후결자가 0명이면 R/RV 합의가 **400** 으로 막힌다 — 2026-10-27 B-04 수정. 예전엔 즉시 승인)
  - **고정 후결자 필수(2026-10-27)**: 고정 후결자는 모든 의뢰서(MAP 삭제·ADI CD 변경 제외)에 반드시 들어가므로
    `POST_APPROVER_LOGINID` 가 비어 있으면 backend 가 기동하지 않는다(`config/settings/development.py`·`production.py`).
- **후결자(RA)**: **고정 1명**(`settings.POST_APPROVER_LOGINID`, `.env`, RFG 팀) + **추가 후결자**(상신 모달에서 PL 중 지정, `detail.post_approvers`). 추가 후결자가 필수인 대상은
  `RequestDocument.requires_post_approver()`(C가문 `only_prodc=YES` **또는** 기타 목적 `연구소 제품`, 2026-08 확장) 로 판정하며 최소 1명 필수(`_validate_post_approvers`). 고정은 PL 후보 목록에 안 뜸(TE_R 이라 자동 제외).
  - **연구소 제품(2026-08)**: 요청 목적이 `Only MAP` 일 때만 선택 가능한 기타 목적이다(그 외 목적에서는 버튼 잠금).
    선택 시 결재 경로 자체는 바뀌지 않는다 — **Only MAP 경로(PL→R→RA) 그대로**이고, `requires_post_approver()` 가
    참이 되어 상신 모달에 후결자 입력이 열리고 필수가 될 뿐이다(기존 C가문 메커니즘 재사용, 신규 로직 없음).
- **최종 승인**: `J + O + E + 후결자(RA) 전원` 합의(Only MAP 은 RA 만). `approve_step` 최종 판정에 RA 포함.
- ✅ **후결자 추가/제거(2026-07 개편)**: 기존 1:1 스왑(`change_post_approver`) 대신 **추가**(`add-post-approver/`)와
  **제거**(`remove-post-approver/`) 두 액션으로 분리했다. 작성자 또는 **MASTER**(프론트 노출도 동일하게 확대)가
  R 합의 이후(병렬 단계 진입 후) 언제든 사용 가능. 작성자 판정은 `_can_manage_post_approver`가
  `doc_permissions.is_requester`(FK + `requester_email` 폴백, `can_withdraw`/`can_edit`와 동일 규칙)를
  재사용한다 — 예전엔 FK만 확인해 `requester` FK가 비어 있는 문서(탈퇴 등으로 FK가 `SET_NULL` 된 경우 포함)의
  실제 작성자가 403을 받는 버그가 있었다(2026-07 수정). **역할 검증 없음**(고정 후결자=TE_R, 추가 후결자=보통 PL로
  원래도 역할이 섞여 있어 단일 역할 강제가 무의미 — 2026-07 정책). **고정 후결자는 추가/제거 대상에서 항상 제외**되고
  화면엔 잠금 칩으로만 표시(제거 버튼 없음). **이미 합의(approved)한 RA는 제거 불가**. 최소 인원 가드는 두 가지를
  독립적으로 적용한다 — **Only MAP** 문서는 후결자(고정 포함 총원)가 유일한 종단 경로라 **총원 0명**을 막고,
  **`requires_post_approver()` 대상(C가문·연구소 제품)** 문서는 상신 시 "추가 후결자 1명 이상" 필수였던 것과
  일관되게 **고정을 제외한 추가 후결자 0명**을 막는다(둘 다 아니면 일반 문서는 0명까지 제거 가능). 추가 시 새 후결자에게
  즉시 `[후결 요청]` 메일 발송(`_create_reviewers`가 아니라 `add_post_approver`에서 직접 `enqueue_stage_arrival`).
  `detail.post_approvers` 도 추가/제거마다 동기화(재상신 프리필 대비).
- **표시**: 결재현황/홈 현재단계 — 담당자(단계명 **RFG** 그대로 표기)→검토자 순차, 병렬은 경로1(P/J)·경로2(O/E)·**경로3(후결자(이름))** 로 최대 3행. 상세 '결재 경로' 탭은 **R 다음에 검토자(지정 시)·후결자** 행을 표시.
- ⚠️ **`.env` 설정 필요**: `POST_APPROVER_LOGINID=<RFG팀 loginid>`. `settings/base.py` 에서 읽음(규칙 D 사전 고지·동의). ⚠️ RV/RA 알림 메일은 범위 밖.

#### Case N 후속 수정 (2026-07)
- **결재현황 라벨**: 담당자(R) 단계는 `담당자`가 아니라 **원래 단계명 `RFG`(agent_R)** 로 표기(`approvalTable.ts stageLabel`). RV=검토자, RA=후결자는 유지.
- **후결자 표시**: 경로3(RA)를 `후결자 (0/1)` 카운트 → **`후결자(미합의자 이름)`** 로 변경(다른 단계와 동일한 `라벨(이름)` 형식).
- **검토자(RV) 지정 UI**: plain `<select>` → **담당자 지정과 동일한 커스텀 드롭다운**(`assign-dropdown`). 맨 위 '검토자 없음' 포함, 담당자로 고른 사람 제외. **(2026-12-28) 담당자·검토자 모두 검색 선택 칸으로 변경 — Case K-5.**
- **상신 검색 통일**: 동료 PL 지정·**후결자·통보처** 세 검색을 **PL(제품담당자)만 + 포커스/클릭 시 목록 표시**(포털 드롭다운)로 통일. 통보처 후보를 전체 사용자 → **PL만**으로 제한(`usersAPI.list('PL')`).
- **검토자 지정 라벨 제거**: 지정하기 시 검토자 드롭다운 위 '검토자' 라벨 span 삭제(드롭다운 자체가 '검토자 없음' placeholder 로 구분).
- **검토중(J/O/E) 팀 공동 합의**: 검토중으로 **선점(assignee 존재)** 되면 **같은 팀(역할↔agent) 누구나 합의/반려** 가능(`_can_act_on_step`/`canUserAgree`). 선점 전에는 먼저 검토중 필요. 검토중 버튼은 선점 즉시 숨김(`canUserClaim`=assignee 있으면 false). `approve_step`/`reject_step`에서 J를 assignee 필터 밖으로(회차당 단일), **RA(후결자)만** assignee 필터 유지. ⚠️ 표시되는 담당자명은 **선점자**(검토를 시작한 사람)이며, 다른 팀원이 합의해도 이름은 선점자로 남는다(감사기록은 `acted_at`/comment).
- **결재경로 검토자 통합**: 상세 '결재 경로' 탭에서 검토자(RV) **별도 행 제거** → **R단계 행에 회차별 `합의자(R) + 검토자(RV, 지정 시)`** 함께 표시(`StepDisplayInfo.roleLabel`, i18n `approval.role_agreer`).

### Case N-2 — 후결자 분리: R 후결자(RA) / 제품 후결자(PA) (2026-12-01)

**배경(사용자 의도)**: 고정 후결자는 RFG 팀 사람이지만, 작성자가 지정하는 추가 후결자는 RFG 팀이 아닌 PL 이다.
소속이 다른 두 사람을 같은 `RA` 로 묶으면 안 된다 — agent 코드로 분리했다. **결재 흐름(3구역 병렬·최종 승인 조건)은 그대로다.**

| 구분 | agent | 누가 | 화면·메일 라벨 |
|---|---|---|---|
| R 후결자 | `RA` | 고정 후결자 1명(`settings.POST_APPROVER_LOGINID`, RFG 팀) | `R 후결자` / `R Post-approver` |
| 제품 후결자 | `PA` | 작성자가 상신 시·진행 중 지정한 PL(`detail.post_approvers`) | `제품 후결자` / `Product Post-approver` |

- **구역**: 둘 다 3구역 병렬(`pause_zones()` — 일반 `(P, PV, Q, QV, J, O, E, EV, RA, PA)`, Only MAP `(RA, PA)`). MAP 삭제·ADI CD 변경에는 둘 다 없다.
- **생성**(`_advance_to_parallel`): 2구역 완료 시 `mailer.post_approver_users` 순서대로 만들고 agent 는 `mailer.post_approver_agent(user)` —
  고정 loginid 면 `RA`, 그 외 `PA`. 기한은 둘 다 R 합의일 +6영업일.
- **최종 승인**: 기존 'RA 전원' 조건이 'RA + PA 전원'으로 바뀌었다(Only MAP 종단도 RA + PA 전원).
- **추가/제거**(`add-post-approver`/`remove-post-approver`)·**결재 경로 변경**(`post_approver_loginids`)은 **PA 만** 다룬다.
  RA(고정)는 추가·제거·지정 대상이 아니다(기존과 동일). Only MAP 총원 가드는 RA+PA 로 센다.
  C가문·연구소 제품의 "최소 1명" 가드는 PA 로 센다.
- **고정 후결자 판정**: loginid 비교(`step.assignee.loginid == POST_APPROVER_LOGINID`)를 쓰던 곳을 전부 `agent == 'RA'` 로 바꿨다 —
  MAP 정보 잠금(`has_map_info_approval`)·숫자 확인 기준(`num_check_baseline`)·R 재생성(`_should_skip_r_stage`: RA 반려 → R 다시, PA 반려 → 내용 비교)·
  메일 제목(`[후결 요청]` 은 RA 만, PA 는 다른 단계와 같은 `[이름님] [결재 요청]`). 메일 제목 문구는 바꾸지 않았다(사용자 결정).
- **철회 '이전 회차 도달 구역' 확인 권한**(`_can_confirm_extra_zone`, 사용자 결정): RA 는 **고정 후결자 본인만**
  (`mailer.fixed_post_approver_users`), PA 는 **이 문서의 현재 제품 후결자 누구나**(`mailer.product_post_approver_users`).
  예전엔 RA 단계를 고정+추가 후결자 누구나 확인할 수 있었다. 진행 중 단계 확인(`_can_confirm_pause`)은 기존대로 담당자 본인.
- **메일 수신자**: 반려 잔여 결재선의 개인 수신자는 RA·PA 를 각자 합의 여부로 따로 판정한다(`_remaining_stage_individual_emails`).
  철회 완료 개인 수신자·팀 메일 제외 목록에 PA 추가. 메일 '결재 경로' 카드는 `R 후결자`·`제품 후결자` 두 행이며, 제품 후결자를 지정하지 않은 문서는 PA 행이 '해당없음'.
- **화면**: 결재현황 그리드 칸(`RA_FIXED`=R 후결자, `RA_EXTRA`=제품 후결자)과 반려 단계 라벨이 loginid 비교 대신 agent 로 판정한다.
  상세 '결재 경로' 탭은 3구역에 `R 후결자`·`제품 후결자` 두 행(제품 후결자 미지정 = 해당없음). 하단 후결자 관리 칩은 RA=🔒 잠금(태그 `R 후결자`), PA=× 제거 가능.
  상신 화면 입력 라벨·결재 경로 변경 모달 섹션 이름은 `제품 후결자`.
- **기존 데이터**: 마이그레이션 `0070`(choices) + `0071`(데이터). `0071` 은 실행 시점의 `POST_APPROVER_LOGINID` 기준으로
  ApprovalStep(agent='RA', 담당자≠고정) → `PA`, RejectionSnapshot.rejected_agent(반려자≠고정) → `PA`,
  Rejection/WithdrawSnapshot 의 결재 단계 JSON(assignee_loginid≠고정) → `PA`, 철회 확인 기록(`confirmed_by`/`confirmations`)의 agent 를 맞춘다.
  담당자가 비어 있는(탈퇴 등) RA 단계는 누구였는지 알 수 없어 `RA` 로 둔다. 고정 후결자는 바뀐 적이 없다(사용자 확인 2026-12-01).
  `POST_APPROVER_LOGINID` 가 비어 있으면 아무것도 바꾸지 않는다. 되돌리면 PA 를 모두 RA 로 돌린다.
- **테스트**: `api/tests.py` `PostApproverSplitTest`(생성·최종 승인·본인 처리·구역·철회 확인 권한·MAP 잠금), `PostApproverSplitMigrationTest`(정방향·역방향·고정 미설정).

### Case O — 요청 목적 'MAP 삭제': 2구역(P·J·O) → 3구역(R) 경로 (2026-08 도입, 2026-09 R 분리)

MAP 정보만 수정/삭제하는 의뢰서 전용 경로. 판정: `RequestDocument.is_map_delete_edit()`
(`request_purpose == RequestDocument.MAP_DELETE_EDIT_PURPOSE`, 값 `'MAP 삭제'` — 2026-08 에 '수정'이 빠지면서 저장값이 예전 `'MAP 삭제/수정'` 에서 바뀌었다. 프론트 `RequestPage/constants.ts` 의 `MAP_DELETE_EDIT_PURPOSE` 와 같은 값이어야 한다).
작성 화면은 `docs/REQUEST.md`, 화면·경로 설계 원본은 `docs/map_delete_edit_mockup.html` 참조.

> **(2026-09) R을 2구역에서 3구역으로 분리**: 도입 당시(2026-08)에는 R이 P·J·O와 함께
> 2구역에 묶여 넷이 동시에 병렬로 열렸다. 이제는 **2구역(P·J·O)이 먼저 병렬로 열리고, 셋 다
> 합의를 마쳐야 3구역으로 R이 열린다** — R은 더 이상 병렬 구성원이 아니라 2구역 다음의
> 단독 관문이다. 아래 서술은 이 변경 이후의 동작을 기준으로 한다.

- **상신까지는 동일**: `submit`(지정 PL) → `peer_approve`(PL 전원 합의)까지 다른 경로와 완전히 같다.
- **PL 전원 합의 직후 2구역(P·J·O) 병렬 생성**(`_advance_after_pl` → `_open_stage_after_pl` →
  `_create_map_delete_edit_parallel`): **P·J·O 를 한 번에 병렬**(`is_parallel=True`, 공통 기한
  6영업일)로 만든다. **R은 이 시점엔 아직 생성하지 않는다.** E(MASK)와 후결자(RA)도 만들지
  않는다 — 이 경로가 유일하게 **고정 후결자조차 붙지 않는** 문서 유형이다.
  결재선 상수 `mailer.ROUTE_AGENTS_MAP_DELETE_EDIT = ('SA','P','PV','Q','QV','J','O','R','RV')`
  (`mailer.route_agents_for(document)` 로 세 경로가 공통 판정).
- **2구역 완료 시 3구역(R) 생성**(`approve_step` → `_map_delete_edit_zone2_complete` →
  `_create_map_delete_edit_r_stage`): P(+PV)→Q(+QV)·J·O **모두** 합의를 마치는 순간(순서 무관)
  R pending step 을 만든다(기한 6영업일, 도착 메일 발송). 이미 R 이 있으면 중복 생성하지
  않는다(동시 합의 경쟁 방지).
- **검토자(PV/RV)는 그대로**: P/R 각각 담당자 합의 시 지정된 검토자까지 전원 합의해야 그 단계가
  끝난다(`_stage_reviewers_complete`(P) / `_is_r_zone_complete`(R), 기존 로직 재사용). J/O 는
  기존과 동일하게 검토중(claim) 방식.
- **최종 승인 판정**(`approve_step` 최우선 분기): agent 가 `R`/`RV` 면 `_is_r_zone_complete`
  (R 담당자 + RV 전원 합의)로 바로 `approved` 여부를 판정한다. P/PV/J/O 합의는 2구역 완료
  여부만 확인해 R 단계 생성으로 이어질 뿐, 그 자체로 최종 승인을 트리거하지 않는다 —
  **R 이 항상 마지막 단계**이므로 일반 경로처럼 여러 agent 를 판정 트리거에 나열할 필요가 없다
  (2026-08 도입 당시엔 P·R·J·O 가 모두 병렬이라 넷 중 누구든 마지막일 수 있어 전용 판정
  분기가 필요했으나, 2026-09 R 분리로 이 분기가 단순해졌다).
- **연구소 제품과는 무관**: `연구소 제품`은 `Only MAP` 전용 기타 목적이라(Case N) 이 경로와는
  동시에 선택될 수 없다 — `MAP 삭제` 문서는 기타 목적 전체가 잠긴다(`docs/REQUEST.md`).

#### 화면 표시 버그 2건 + 수정 (2026-08)

R 이 병렬 구성원으로 남아 있는 상황은 이 경로가 생기기 전엔 존재한 적이 없어서, 기존 화면
코드 두 곳이 그 경우를 다뤄본 적이 없었다. 배포 전에 발견해 함께 고쳤다.

- **결재현황 목록에 R 이 안 보이던 문제**(`frontend/src/utils/approvalTable.ts`):
  `getDocTableRows`/`getFinalCompletionDate` 는 병렬 시작 판정을 `P/O/E/RA` 존재로만 했다.
  기존 경로는 이 시점에 R 이 항상 이미 `approved` 라 문제가 없었지만, 이 경로는 R 이 마지막까지
  남을 수 있어 **P/O 가 끝나면 목록이 "다 끝난 것"처럼 보였다**(문서 상태는 여전히 `under_review`).
  `path0`(R+RV) 행을 P/O/RA 와 같은 패턴으로 추가했다 — **R+RV 가 이미 끝났으면 행을 만들지 않아**
  기존 경로 화면은 그대로다(`approvalTable.test.ts` 로 회귀 고정). 완료예정일 계산도 R 의 기한을
  후보에 포함했다.
- **결재 상세 후결자(RA) 행이 '대기'로 영구 표시되던 문제**(`components/PagedDetailView.tsx`):
  이 컴포넌트는 모든 문서에 RA 가 최소 1명(고정) 있다고 전제해 "RA 가 아예 없는 문서"를
  다뤄본 적이 없었다. `isMapDeleteEdit` 판정을 추가해, `E`가 `!hasPlel` 일 때 쓰는 것과 같은
  `해당없음`(na) 분기를 RA 에도 걸었다.

#### (2026-09) R 분리 후 결재현황 그리드 재설계 — 2구역 그리드 → 3구역 단독 행

R이 2구역에서 3구역으로 분리된 직후엔 `buildParallelGrid`의 RFG 칸에 `main: of('R')`을
그대로 넣어 처리했는데, 2구역(P·J·O) 진행 중(R step 자체가 아직 없는 구간)엔 `buildCell`이
"이 경로에 없는 단계"(해당없음)로 오판했다(1차 수정: 그 구간만 `state:'wait'`로 직접
덮어쓰는 임시 분기). 이후 **더 근본적인 문제**가 드러났다 — 2구역이 끝나 R이 생성된
뒤에도 그리드가 계속 P·J·O 6칸을 함께 보여줘, 이미 끝난 2구역이 3구역 진입 후에도 화면에
남아 있었다(결재현황에는 현재 진행 중인 구역만 보여야 한다는 원칙 위반 — 일반 경로는
R(2구역) 완료 후 R을 더 이상 보여주지 않고 3구역 그리드로 완전히 전환하는데, MAP 삭제만
반대로 "끝난 2구역 + R"을 계속 함께 보여준 것).

**재설계**: `buildParallelGrid`에서 R 관련 특수 분기를 전부 제거해 이 그리드는 **2구역
(P·J·O)에만** 쓰도록 단순화했다(RFG 자리는 다른 문서와 동일하게 후결자 없음 → 항상
해당없음). 대신 `getDocTableRows`에 `mdeZone3Open`(R step 존재 여부) 분기를 추가해,
R이 생성되는 순간 그리드 대신 **R 단독 단일 행**(`pathKey: 'single'`)으로 전환한다 —
일반 경로가 R 완료 후 3구역 그리드로 전환하는 것과 대칭되는 구조다. 중단(pause) 상태도
같은 기준으로 분기해, 3구역 중단은 R 단독 행에 PAUSE 표시만 하고 끝난 2구역 그리드는
보여주지 않는다.

`getFinalCompletionDate`의 '최종 완료예정'은 2구역 진행 중에는 R의 미래 기한을 알 수
없어 2구역까지만 반영한다(알려진 한계, 2구역 완료 후 R이 생성되면 그 즉시 반영된다).

회귀 테스트: `approvalTable.test.ts`의 `getDocTableRows — MAP 삭제: 2구역(P·J·O) 그리드 →
3구역(R) 단독 행` describe 블록 전체.

#### (2026-09) 결재 상세 '결재 경로' 탭·메일 카드 — 고정 순서를 구역(zone) 순서로 교체

위 그리드 수정과 별개로, 두 화면이 **여전히 "R이 항상 P·J·O보다 먼저"라고 고정 가정하는
정적 순서**를 쓰고 있었다(그리드 재설계와 달리 이 둘은 순서 문제이지 존재 판정 문제가
아니라 원인이 다르다).

- **`getStepDisplays('R', round)`(PagedDetailView.tsx) 오판정**: "R step 이 없는데 3구역
  (P/J/O/E/RA) step 은 있다 = R 스킵(해당없음)"으로 보는 로직(원래 일반 경로의 재상신 시
  2구역 생략 기능 전용)이 'MAP 삭제'에도 그대로 걸렸다 — 이 경로는 2구역(P·J·O)이 먼저
  생기고 R이 나중에 생기므로, 2구역 진행 중엔 이 조건에 걸려 "대기중"이어야 할 R 행이
  "해당없음"으로 표시됐다. `isMapDeleteEdit`이면 이 zone3Exists 판정을 타지 않고 항상
  대기중으로 고정하도록 분기를 추가했다.
- **결재 상세 '결재 경로' 탭 고정 순서**(`PagedDetailView.tsx`): `AGENTS` 배열이
  `PL→SA→R→RA→P→J→O→E` 고정 순서였다 — 'MAP 삭제' 문서도 R이 P·J·O보다 위에 그대로
  나와, 실제로는 3구역인 R이 화면에서 2구역보다 먼저 보였다. `RequestDocument.pause_zones()`
  와 같은 기준으로 문서 타입별 구역 구성(`ZONE_AGENT_KEYS`)을 만들어 순서를 결정하고,
  구역 사이에 `approval.zone_label`("N구역", 철회 배너에서 쓰던 것과 같은 키) 헤더를
  추가했다. 어떤 문서 타입의 구역에도 속하지 않는 agent(예: ADI CD 변경의 R·O·RA)는
  구역 헤더 없이 맨 끝 "해당없음"(`approval.zone_na_label`, 신규 키) 그룹으로 모은다.
  일반 문서는 결과적으로 예전과 같은 순서(PL·SA → R → P·J·O·E·RA)라 화면이 바뀌지 않는다
  (RA 위치만 예전엔 R 바로 다음이었는데 이제 3구역 안 P·J·O·E 뒤로 옮겨졌다 — RA도 3구역
  병렬 구성원이므로 실제 구역 순서에 맞춘 것).
- **메일 '결재 경로' 카드 고정 순서**(`mailer.py`): `ROUTE_DISPLAY_ORDER` 고정 상수가
  카드 행 순서를 그대로 결정했다 — 앞서 도입한 `ROUTE_AGENTS_MAP_DELETE_EDIT`의 순서
  재배열은 `_route_rows`가 이를 `set()`으로 바꿔버려 실제로는 아무 효과가 없었다(멤버십
  판정에만 쓰이고 순서엔 영향을 못 줬다). `_route_display_order(document)`를 추가해
  `document.pause_zones()` 순서를 먼저 따르고, 어떤 구역에도 없는 나머지 agent(ADI CD
  변경의 R·O·RA 등)는 `ROUTE_DISPLAY_ORDER` 유니버스에서 뒤에 이어 붙이도록 바꿨다
  (해당없음 행을 계속 보여주려면 이 유니버스가 필요하다). `_route_rows`의 반복 대상만
  `ROUTE_DISPLAY_ORDER` → `_route_display_order(document)`로 교체했다. 웹 탭과 마찬가지로
  일반 문서는 RA 위치만 3구역 끝으로 옮겨진다.

두 화면 모두 기존 na/waiting 판정 로직(멤버십 체크)은 그대로 두고 **반복 순서만** 바꿨다 —
`_route_rows`의 테스트들은 결과를 dict/membership 으로 비교해 순서에 의존하지 않으므로
영향이 없었다(전체 스위트 재확인 완료).

#### 결재 경로 탭 — RA 단계 생성 전 미리 지정된 후결자 이름 표시 (2026-09)

RA(후결자) step 은 R 합의 후에야 생성된다(Case E/N). 그 전까지 결재 상세 '결재 경로' 탭의
후결자 행은 공용 fallback(`getStepDisplays`)을 타 이름 없이 `대기중`만 보여줬는데, 실제로는
① **고정 후결자**(`.env POST_APPROVER_LOGINID`, 모든 문서 공통 1명)와 ② **상신 시 지정한
추가 후결자**(`additional_notes.detail.post_approvers`, only_prodc=YES 등)가 이미 정해져
있는 경우가 있다. 둘 다 사람이 이미 정해져 있는데 화면엔 드러나지 않아 혼란을 줬다.

- **백엔드**: `RequestDocumentSerializer`(`DocPermFieldsMixin`)에 `post_approver_fixed_name`
  필드 추가. 기존 `post_approver_fixed_loginid` 와 같은 방식으로 `.env` 고정 후결자의
  표시 이름을 조회해 내려준다(RA step 생성 시(`views.py`)와 동일하게 `username` 이 비어
  있으면 `loginid` 로 대체). 목록 응답(`RequestDocumentListSerializer`)에는 추가하지 않았다
  (이 필드는 상세 화면 '결재 경로' 탭 전용).
- **프론트**: `PagedDetailView.tsx`의 `getStepDisplays('RA', round)`가, **현재 회차
  (`round === maxRound`)이고 문서가 `under_review`이며 그 회차에 RA step 이 아직 없을 때만**
  `post_approver_fixed_name` + `additional_notes.detail.post_approvers`(이름 포함)를 모아
  `대기중` 뱃지 + 이름으로 미리 보여준다. 지나간(반려·재상신으로 끝난) 회차나 RA 자체가 없는
  문서(MAP 삭제·ADI CD 변경 등 기존 na 분기)는 그대로 손대지 않았다.
- ⚠️ 위 §3.3 "후결자(RA)는 `대기중`을 거치지 않는다"는 **결재현황 목록 그리드**
  (`approvalTable.ts`, RA step 이 실제로 생성된 이후만 다룸) 얘기이고, 이번 변경은
  **결재 상세 '결재 경로' 탭**에서 step 생성 **이전** 미리보기에만 적용되므로 서로 다른
  화면·시점이라 모순이 아니다.

#### 후결자 최소인원 가드 누락 수정 (2026-08)

`remove-post-approver`(Case N)의 최소인원 가드가 `detail.get('only_prodc')=='Yes'` 를 직접
비교하고 있어, 상신 시엔 `requires_post_approver()`(C가문 **또는** 연구소 제품)로 후결자 1명
이상을 강제해 놓고도 **결재 진행 중엔 연구소 제품 문서의 마지막 추가 후결자를 제거할 수 있었다**
(고정 후결자만 남는 상태로 상신 검증이 무력화됨 — Only MAP 의 "총원 0명 금지" 가드는 고정
후결자가 있으면 걸리지 않아 이 경우를 막지 못한다). `requires_post_approver()` 재사용으로 수정.
재현·수정 확인은 `LabProductPostApproverTest.test_lab_product_last_additional_post_approver_cannot_be_removed`
(수정 전 코드로 되돌려 실제 200이 나옴을 먼저 확인한 뒤 수정).

### Case P — 영업/기술지원 합의자(SA): PL 검토와 병렬인 합의 단계 (2026-08)

**작성자가 상신 모달에서 PL 권한자 중 지정**하는 결재 단계다. PL 검토와 **병렬**이므로 순서가 없고,
양쪽이 모두 끝난 시점에 다음 단계가 열린다.

#### 지정·생성
- 저장 위치: `detail.sales_agreers` = `[{loginid, name}]`. 미지정 사유는 `detail.sales_agreer_none_reason`.
- 대상 자격: **role='PL' 만 허용**(`_resolve_sales_agreers`). 아닌 사람이 들어오면 상신이 400 으로 거절된다.
- 생성 시점: `submit` / `resubmit` 에서 **PL step 과 같은 회차**에 `agent='SA', is_parallel=True,
  assignee=지정자` 로 1인 1step 생성. 지정이 없으면 step 을 만들지 않는다.
- 재상신하면 새 회차에 다시 만들어지고, 이전 회차 step 은 이력으로 남는다.

#### 지정 필수 조건 (`RequestDocument.requires_sales_agreer`)
예외 구역을 `변경 있음` 으로 두고 **값이 기본값과 다를 때**만 필수다.

| only_prodc | 기본값 | 필수가 되는 예 |
|---|---|---|
| `No` (일반) | 300 | `ea_value = 350` |
| `Yes` (C가문) | 500 | `ea_value = 300` |

- 필수인데 합의자가 0명이면 `sales_agreer_none_reason`(미지정 사유)이 있어야 상신된다.
- 프론트 `requiresSalesAgreer` 와 **같은 기준**이어야 한다(양쪽 모두 상신을 막는다).
- **(2026-10) `변경 있음` + 기본값은 상신 불가**: 값이 기본값과 **숫자로 같으면**(`300`·`300.0`·`0300`·공백 포함
  모두 동일) "바꿨다"고 선택해 놓고 값은 그대로라 혼란을 주므로 합의 대상이 아니라 **상신 자체가 막힌다**.
  `submit` / `resubmit` / `requester_resubmit` 가 `_validate_ea_value_not_default`(→
  `RequestDocument.is_ea_change_with_default_value`)로 400 을 돌려준다. 기본값을 쓰려면 `변경 없음` 을 고른다.
  숫자로 해석할 수 없는 값은 문자열로 비교한다(`_ea_value_state`). 이미 상신된 문서는 건드리지 않는다.

#### 미지정 사유의 회차별 기록 (`RequestDocument.sales_agreer_none_reasons`, 2026-10)
`detail.sales_agreer_none_reason` 은 `additional_notes` 안의 **최신 회차 값 하나**뿐이라, 재상신하면
지난 회차 사유가 사라진다. 결재 경로 탭이 회차별로 사유를 보여주려고 별도 JSON 필드(`{"회차": "사유"}`,
마이그레이션 `0049`)에 서버가 따로 기록한다.

- 기록 시점: `submit`(1회차) / `resubmit`·`requester_resubmit`(새 회차)가 SA step 을 만든 직후,
  같은 트랜잭션에서 `_record_sales_agreer_none_reason` 호출.
  결재 경로 변경(`change_route`)에서 SA 가 바뀔 때도 같은 회차 키를 다시 맞춘다(Case L 참조).
- 기록 조건: `requires_sales_agreer()` **이고** 지정 합의자 0명 **이고** 사유가 비어 있지 않을 때만.
  그 외(기본값으로 되돌렸는데 사유만 남은 경우·합의자를 지정한 경우·사유 없음)는 **그 회차 키를 지운다**.
  다른 회차 키는 건드리지 않는다. 판정을 서버가 하므로 프론트 상태와 무관하다.
- 예: 1회차 `XXX` → 2회차 기본값(사유 없음) → 3회차 `XXXX` ⇒ `{"1": "XXX", "3": "XXXX"}`.
- `resume`(중단 재개)·`peer_submit`(지정 PL 수정 후 상신)은 **새 회차를 만들지 않으므로** 기록하지 않는다.
  (⚠️ 프론트는 이 두 경우에도 `additional_notes.history` 스냅샷을 추가해 `history[i]` ≠ `i+1` 회차다 —
  그래서 history 로 회차를 매핑하지 않고 서버 기록을 쓴다.)
- 응답: `RequestDocumentSerializer`(상세)에만 `sales_agreer_none_reasons` 가 내려가고 **read-only**.
  목록 응답에는 없다. PUT/PATCH 로 덮어쓸 수 없다.
- 이 기능 이전에 상신된 문서는 회차별 값이 저장돼 있지 않아 백필하지 않았다 — 다음 재상신부터 기록된다.

#### 상세 모달 '예외 구역' 칩에도 사유 표시 + 사유 변경 이력 (2026-10)
결재 상세(`PagedDetailView`)의 **예외 구역** 칩이 `변경: 변경 있음 / 값: 350mm` 뒤에
` / 합의자 미지정 사유: XXX` 를 함께 보여준다(`request.sales_agreer_none_reason_suffix`, ko/en).
- 출처는 서버 기록(`sales_agreer_none_reasons`)이 아니라 **`detail.sales_agreer_none_reason`** 이다 — 이력 스냅샷
  (`additional_notes.history[].detail`)에는 `detail` 만 들어 있어 회차별 비교는 이쪽으로만 가능하다.
  결재 경로 탭 SA 행의 회차별 표시는 종전대로 서버 기록을 쓴다.
- 사유는 `ea_change` 가 **`변경 있음`일 때만** 보인다(`eaNoneReasonOf`, `utils/detailExport.ts` 에서 export 해 화면·엑셀이 공유).
- **변경 이력**: 재상신으로 사유가 바뀌면 칩에 빨간 테두리 + '이력 확인'이 뜨고, 모달에 변경 전/후(진행 중)
  또는 회차별 값(이력 조회, `historyMode`)이 보인다. 칩 표시값과 이력 값이 같은 `buildEaValue` 라 사유도 그대로 비교된다.
- 사유 비교는 `?? ''` + `trim()` 으로 **정규화**한다. `computeDetailDiff`(JSON 비교)는 사유 기능 이전 스냅샷의
  `undefined` 와 현재 `''` 를 변경으로 잡기 때문에, 그대로 쓰면 아무것도 안 바꿨는데 거짓 변경 표시가 뜬다.
- **엑셀 export**: MAP 정보 시트(`addMapInfoSheet`)의 예외 구역 행도 같은 문구를 쓴다(`detailExport.ts` 의 `buildEaValue`).
- 한계: 스냅샷은 재상신·중단 후 재개 수정 때만 쌓인다. 결재 경로 변경(`change-route`)으로 사유만 바꾸면
  칩 값은 바뀌지만 스냅샷이 없어 '이력 확인' 비교는 뜨지 않는다.
- 테스트: `PagedDetailView.eaNoneReason.test.tsx`(칩·이력), `detailExport.eaNoneReason.test.ts`(엑셀).

#### 진행 판정
- `_pl_stage_complete(document, round)` = `_all_pl_approved` **AND** `_all_sales_agreers_approved`
- SA step 이 하나도 없으면 `_all_sales_agreers_approved` 는 **True**(기다릴 대상이 없다 = 해당없음).
- PL·SA 어느 쪽이 마지막이든 그 시점에 `_open_stage_after_pl` 이 다음 단계를 연다
  (일반 경로는 R, 'MAP 삭제' 는 P·R·J·O 병렬).

#### API
| 엔드포인트 | 동작 |
|---|---|
| `POST /documents/{id}/sales-agree/` | 본인 SA step `approved` → 단계 완료 시 다음 단계 생성. **(2026-11-11)** `step_id`(선택)로 처리할 SA 단계 지정(MASTER 대신 합의, sales-reject 도 동일) |
| `POST /documents/{id}/sales-reject/` | 본인 SA step `rejected` → **문서 즉시 반려**(PL 반려와 동일) |

- 권한: MASTER 또는 해당 step 의 assignee 본인(`_get_caller_sales_agreer_step`).

#### 화면 표시
- 결재현황 '현재 단계': PL 검토 단계를 **1열 2줄 그리드**로 그린다(`buildPlStageGrid`).
  1줄 = PL 지정 검토자 / 2줄 = 영업·기술지원 합의자. 합의자를 지정하지 않았으면 **해당없음**.
  - 한쪽이 끝나고 다른 쪽이 남아 있어도 이 단계가 계속 표시된다
    (`plStagePending` = PL·SA 중 하나라도 pending).
- 상세 '결재 경로' 탭: PL 바로 다음 줄에 표시. 그 회차에 SA step 이 없으면 '해당없음'.
  - (2026-10) 그 회차에 `sales_agreer_none_reasons[회차]` 가 있으면 '해당없음' 옆에 `"사유: …"` 를 함께
    보여준다(`PagedDetailView.getStepDisplays` SA 분기, i18n `approval.sales_agreer_none_reason_label`).
    SA step 이 실제로 있는 회차는 사유를 보여주지 않고 단계 정보만 보여준다.
  - 이 표시는 **결재 현황 상세**만 대상이다. 이력 조회 '반려' 탭은 스냅샷으로 문서를 다시 만드는 화면이라
    이 필드가 없어 사유가 나오지 않는다. 현재 단계 그리드·메일 결재 경로 카드에도 사유를 싣지 않는다.
- 메일 결재 경로 카드: `ROUTE_DISPLAY_ORDER` 에서 PL 다음. step 이 없으면 '예정'이 아니라 '해당없음'.

### Case Q — 요청 목적 'ADI CD 변경': PL → P·J 병렬 경로 (2026-08)

기타 목적이었다가 단독 요청 목적으로 승격됐다(`docs/REQUEST.md`). MAP 정보·J-layer·O-layer·
Backbone 을 아예 작성하지 않고 STEP1 의 ADI CD 변경전/변경후 표만 채워 바로 상신하는 문서
전용 경로다. 판정: `RequestDocument.is_adi_cd_change()`
(`request_purpose == RequestDocument.ADI_CD_CHANGE_PURPOSE`, 값 `'ADI CD 변경'` — 프론트
`RequestPage/constants.ts` 의 `ADI_CD_CHANGE_PURPOSE` 와 같은 값이어야 한다).

- **상신까지는 동일**: `submit`(지정 PL) → `peer_approve`(PL 전원 합의)까지 다른 경로와 완전히 같다.
- **PL 전원 합의 직후 R 없이 P·J 만 병렬 생성**(`_open_stage_after_pl` → `_create_adi_cd_parallel`):
  R(MAP 담당자)·O 는 검토할 MAP/O-layer 정보 자체가 없으므로 만들지 않는다. **E(MASK)와
  후결자(RA)도 만들지 않는다** — Jayer 가 비어 있어 판정 키워드(plel)가 없고(`has_ppid_plel()`
  자연히 False), other_purpose 가 비어 있어 후결자 조건(`requires_post_approver()`)도 자연히
  성립하지 않는다. 별도 예외 처리 없이 기존 판정 함수가 그대로 맞는 값을 낸다.
- **검토자(PV)는 그대로**: P 담당자 합의 시 지정된 검토자까지 전원 합의해야 그 단계가 끝난다
  (`_stage_reviewers_complete`, 기존 로직 재사용). J 는 기존과 동일하게 검토중(claim) 방식이며
  검토자 개념이 없다(일반 경로와 동일).
- **최종 승인 판정**(`approve_step`, `_adi_cd_all_approved`): P·Q·J **모두** 완료(P·Q 는
  담당자+검토자, J 는 담당자)일 때만 `approved`. 일반 경로의 최종 판정은 `O` 합의 존재를
  전제하므로(`o_approved`), **이 경로 전용으로 판정 분기를 따로 추가**했다 — 없으면 P·J 가
  다 끝나도 O 를 기다리며 `under_review` 에 멈춘다.
- **결재 경로 카드**: `mailer.ROUTE_AGENTS_ADI_CD = ('SA', 'P', 'PV', 'Q', 'QV', 'J')` (Case O 의
  `ROUTE_AGENTS_MAP_DELETE_EDIT` 와 같은 패턴 — `mailer.route_agents_for(document)` 판정에
  분기 추가). 없으면 일반 경로 기본값으로 떨어져 R·O·E·RA 가 "예정"으로 잘못 표시된다.
- **기타 목적과는 무관**: 요청 목적이 'ADI CD 변경'이면 기타 목적 선택 자체가 잠긴다
  (`docs/REQUEST.md`) — '연구소 제품'·'Overlay 변경' 등과 동시에 선택될 수 없다.
- **검증**: `backend/api/tests.py` 를 오염시키지 않는 임시 재현 테스트로 실제 API 흐름(제출 →
  PL 합의 → P·J 병렬 생성 확인 → P·J 각각 합의 → 최종 `approved` 및 R/O/E/RA 미생성 확인)을
  구동해 통과를 확인했다(§1.1~1.2 절차, 2026-08-20 실행).

### Case R — 의뢰자 재상신: 중단요청 없이 PL 검토 단계에서 즉시 수정·재상신 (`requester_resubmit`, 2026-09)

PL 검토(+SA 합의) 단계에서 의뢰자가 내용을 고치려면 종전에는 **중단 요청(Case M) → 현재 단계
팀 전원 확인 → `pause` → 재개**의 4단계 왕복이 필요했다. 이 경로는 그 왕복 없이, 의뢰자 본인이
`/request` 편집에서 내용을 고치고 **바로 재상신**할 수 있게 한다 — 대신 **진행 중이던 PL·SA
합의는 전부 무효화**되고 새 회차(round+1)로 지정 PL·SA 전원이 처음부터 다시 합의한다.

- **적용 구간**: `status == 'under_review'` **이고 PL 검토(+SA 합의) 단계를 벗어나지 않았을 때만**
  — 즉 현재 회차에 `agent in ('PL', 'SA')`가 아닌 step(R, 또는 'MAP 삭제'/'ADI CD 변경' 경로의
  P/J/O 등)이 하나도 생성되지 않은 상태(`doc_permissions._pl_stage_open`). 일반/'MAP 삭제'/
  'ADI CD 변경' 등 **경로에 상관없이 동일하게** 적용된다 — PL 다음에 열리는 첫 단계의 agent 가
  경로마다 달라(R / P·R·J·O / P·J) "R 이 없다"로만 판정하면 뒤의 두 경로에서 이미 P/J/O 가
  생성된 뒤에도 계속 허용되는 구멍이 생기므로, "PL·SA 를 제외한 step 이 없다"로 경로 무관하게
  판정한다.
- **SA 유무는 조건이 아니다**: 합의자(SA)가 지정돼 있어도 위 구간 안이면 동일하게 허용한다
  (`_all_sales_agreers_approved` 진행 여부와 무관 — 어차피 새 회차에서 SA 도 다시 만든다).
- **권한**: 의뢰자 본인 또는 MASTER만(`doc_permissions.can_requester_resubmit`) — 지정 PL·공유
  그룹 멤버는 대상이 아니다(그쪽은 기존 `peer_submit`, Case D를 그대로 쓴다).
- **동작**: `resubmit`(Case I)과 거의 동일하다 — 문서 내용은 사전에 `/request` 편집에서
  update됨. 지정 PL 파싱·검증(`_resolve_designated_pls`) → `_validate_bb_mapping` → `_validate_ref_doc_st`(2026-10-20) →
  `_validate_post_approvers` → `_resolve_sales_agreers`/`_validate_sales_agreers` 통과 후,
  `_max_round + 1`로 새 회차에 지정 PL 전원 + SA 전원의 pending step을 생성한다. **이전 회차
  step은 이력으로 남고, 새 회차가 조회 대상이 되면서 자동으로 무효화**된다(round 승격 자체가
  "초기화" 효과). `review_items_sync.reset_confirmations`로 검토 항목 확인 상태도 초기화한다.
  새로 지정된 PL·SA에게 상신 메일(`enqueue_stage_arrival`)이 발송된다.
- ✅ **(2026-11-20) 2구역(R) 생략 판정도 `resubmit` 과 동일**: `_should_skip_r_stage` 로 판정해
  `r_skip_round = 새 회차 또는 None` 을 기록한다 — 반려(P/J/O/E·비고정 RA) 후 재상신으로 R 이 생략된 회차에서
  작성자가 내용(MAP 정보·Jayer·line~process_id)을 바꾸지 않고 다시 재상신하면 새 회차에서도 R 을 생략한다.
  예전엔 갱신하지 않아 R 이 항상 다시 생성됐다(Case T 참조).
- ✅ **(2026-09) `submitted_at` 갱신**: `resubmit`(Case I)과 동일하게 `document.submitted_at =
  timezone.now()`로 새 회차 시각을 덮어쓴다. 영향 범위는 Case I 항목 참조.
- **차단**: R 등 다음 단계가 이미 생성된 뒤에는 403(`can_requester_resubmit` 이 False) — 그
  이후엔 기존처럼 `request_pause`(Case M)를 이용해야 한다. `_blocked_progress_response`도
  동일하게 적용되어, 활성 중단·철회 요청이 확인 대기 중이면 이 액션도 400으로 막힌다.
  ✅ **(2026-12-07) 플래그도 같이 막는다** — 예전엔 `can_requester_resubmit` 이 중단·철회 요청을 보지 않아,
  확인 대기 중에도 홈·결재 현황에 "수정 후 재상신" 버튼이 떠서 편집 화면까지 간 뒤 재상신에서 400 으로
  실패했다. 지금은 철회 요청(`WithdrawRequest.state='requested'`) 또는 중단 요청(`PauseRequest.state='requested'`)이
  확인 대기 중이면 **MASTER 를 포함해** False 다(`_blocked_progress_response` 와 같은 기준). 요청이 취소·거부되면
  다시 True. 프론트는 이 플래그만 보므로 화면 코드 변경은 없다(`RequesterResubmitTest.test_flag_*`).
- **`can_edit` 확장**: 위 구간에서는 의뢰자 본인도 `doc_permissions.can_edit`이 참이 되어
  `/request` 편집(PATCH) 자체가 열린다(기존엔 pending PL 담당자·대표 지정 PL만 가능했다).
- **화면**: `ApprovalPage`에 `can_requester_resubmit` 플래그로 "수정 후 재상신" 버튼 노출
  (목록 행·상세 패널 양쪽, `handleEditResubmit`과 동일한 방식으로 `/request`에 `editDocId`로
  진입). `RequestPage`는 편집 대상 문서 상태가 `under_review`이면(`peer_submit`/`resume`이
  아닌 이 경로) `requesterResubmit` API를 호출한다.
- 테스트: `backend/api/tests.py::RequesterResubmitTest`

### Case T — 반려 후 재상신 시 2구역(R) 생략 (`resubmit`, 2026-09)

3구역(P/J/O/E) 또는 3구역 **비고정** 후결자(RA)가 반려한 뒤, MAP 정보·Jayer 정보·의뢰 상세
(line~process_id)에 아무 변경 없이 재상신하면 — R이 이미 그 내용을 승인한 뒤이므로 — 새 회차에
**2구역(R)을 다시 만들지 않고** PL 전원 합의 직후 곧바로 3구역(P/J/O/E/RA)을 생성한다.
**일반 경로에만** 적용된다(Only MAP·MAP 삭제·ADI CD 변경은 R이 없거나 구조가 달라 대상이 아니다).

- **항상 R을 다시 거치는 경우(생략 대상 아님)**:
  - R 본인이 반려한 경우 — R이 이 내용을 승인한 적이 없다.
  - 3구역 **고정** 후결자(`settings.POST_APPROVER_LOGINID`)가 반려한 경우 — 최종 관문의 반려는
    변경 여부와 무관하게 전체를 다시 확인시킨다.
  - PL/SA가 반려한 경우 — 애초에 R을 만들기 전이라 생략 대상이 아니다(항상 정상 생성).
- **판정(`RequestDocumentViewSet._should_skip_r_stage`, `resubmit` 호출 시점)**: 가장 최근
  `RejectionSnapshot`(반려 시점 스냅샷)과 지금 재상신하려는(수정 반영 완료된) 문서 내용을
  비교한다 — `jayerRows` 전체와, `RequestDocument.MAP_INFO_FIELDS`(MAP 정보) +
  `DETAIL_LINE_TO_PROCESS_ID_FIELDS`(의뢰 상세의 `line`/`process_selection`/`partid_selection`/
  `process_id` 4개 필드만, 2026-09) 필드가 하나라도 다르면 R을 정상 생성한다. **(2026-11-27) MAP 정보 중
  CC 적용 여부(`mshot_change_cc`)는 비교하지 않는다**(`MAP_INFO_REVIEWED_FIELDS` 사용 — R 검토 대상 아님). 의뢰 상세 폼의
  그 외 필드(`customer_name`/`customer_requirement`/`other_purpose`/`source_line`/
  `source_partid`/`change_purpose_note`/`flow_chart` 등)와 O-layer(`oayerRows`)·Backbone
  (`bb_zone`/`bb_entries`)은 R의 관심사가 아니므로 비교 대상이 아니다 — 바뀌어도 위 4개 필드와
  MAP정보·jayerRows가 그대로면 R은 생략된다.
- 🐛→✅ **(2026-11-20) `jayerRows` 는 "내용"만 비교한다**: 예전엔 행 객체를 통째로 비교해, 표 내용이 그대로여도
  **`sortOrder` 만 바뀐 재상신에 R 이 다시 생성**됐다. 2026-10-28 부터 상신 시 SP 자동 정렬(`sortRowsBySp`)이
  sortOrder 를 0,1,2… 로 다시 매기므로, 그 전에 저장된 문서(sortOrder = 행 생성 시각 `Date.now()`)는 그 뒤 첫 저장에서
  반드시 이 오판이 났다(실제 사례: J 반려 후 변경 사유 오타만 고쳐 재상신 → 4회차 R 재생성).
  이제 `RequestDocument.layer_rows_content_same` 으로 비교한다 — `LAYER_ROW_NON_CONTENT_KEYS`(`sortOrder`·`loaded`)를
  빼고, **행 순서는 무시**한다(사용자 결정 — 순서는 SP 자동 정렬이 정하므로 내용 변경이 아니다). `loaded` 는 편집 화면이
  옛 행을 불러올 때 채워 넣는 잠금 표시라 같은 종류의 오판을 내므로 함께 뺐다. 행 추가·삭제·값 변경은 그대로 "변경"이다.
  Case U(O 생략)도 같은 함수로 비교한다.
- 🐛→✅ **(2026-11-30) 행 `id`·`updated` 도 비교에서 뺀다** (사용자 결정 — "실제 내용이 바뀌었을 때만 R·O 를 다시 거친다"):
  J/O '최신값 다시 불러오기'(`docs/REQUEST.md` 2026-11-30 절)는 행을 통째로 새로 만들어 **id 가 모두 바뀌고**, `updated` 는 마스터 행의
  수정일이라 값이 그대로여도 바뀔 수 있다. 둘 다 R·O 가 검토하는 내용이 아니므로 `LAYER_ROW_NON_CONTENT_KEYS` 를
  `sortOrder`·`loaded`·`id`·`updated` 로 넓혔다. 실제 값(sp·sd·pp·layerid·st·요청 기준 등)이 바뀌면 그대로 "변경"이다.
  테스트: `LayerRowsContentSameTest.test_id_only_is_same`·`test_updated_only_is_same`,
  `RSkipNonContentChangeIntegrationTest.test_resubmit_skips_r_when_rows_reloaded_with_new_ids_same_content`.
  `ShouldSkipOStageTest.test_walks_back_but_compares_with_round_o_approved` 는 "내용이 다른 표"를 id 만 다른 행으로 표현하던 픽스처를
  sp 가 다른 행으로 바꿨다(테스트 의도는 그대로).
- 🐛→✅ **(2026-11-20) 작성자 재상신(`requester_resubmit`, Case R)도 같은 규칙으로 판정**: 예전엔 `requester_resubmit` 이
  `r_skip_round` 를 갱신하지 않아, "반려 → 재상신(R 생략 표시) → 그 회차 PL 단계에서 작성자 재상신" 이면 이전 회차 값이
  남은 채 새 회차와 어긋나 **R 이 항상 다시 생성**됐다(실제 사례: 3회차 R 재생성). 이제 `requester_resubmit` 도
  `_should_skip_r_stage` 로 판정해 `r_skip_round = 새 회차 또는 None` 을 기록한다(사용자 결정 2026-11-20).
  비교 기준은 똑같이 **가장 최근 반려 스냅샷**(= R 이 이미 합의한 내용)이라, 반려 이력이 없는 1회차 중 재상신·R 반려 뒤
  재상신은 지금처럼 R 을 다시 거친다.
- **동작**: 조건이 성립하면 새 회차 번호를 `document.r_skip_round`에 1회용으로 기록해 두고,
  PL 전원 합의 시점(`_open_stage_after_pl`)에 그 회차와 일치하면 R을 만들지 않고 바로
  `_advance_to_parallel`을 호출한다(플래그는 즉시 소진). 3구역 단계들의 기한(due_date)
  기준일은 **PL 전원 합의 시각**(마지막으로 합의된 PL/SA step의 `acted_at`)이다.
- **표시**: R step이 없는데 3구역(P/J/O/E/RA) step은 있는 회차는 `RequestDocument.is_r_skipped()`로
  판정해, 메일 결재 경로 카드와 결재 상세보기 '결재 경로' 탭에서 R을 '대기'가 아니라
  '해당없음'으로 표시한다.
- ⚠️ **알려진 제약**: 비교는 재상신(`resubmit` 호출) 시점의 저장값 기준이다. 재상신 이후 PL이
  다시 내용을 고쳐 합의하는 경우(Case D `peer_submit`)는 이 판정에 반영되지 않는다.
- ⚠️ **알려진 부수효과**: R이 생략된 회차는 `_is_r_zone_complete`가 항상 거짓이 되어, "R+J+O
  완료 시 P팀 참고 통보"(`notify_rjo_completed`) 메일이 그 회차엔 발송되지 않는다(R 자체가
  없으므로 자연스러운 결과).
- 🐛→✅ **(2026-10-19) R 생략 회차의 반려 메일이 TE_R 에도 가던 문제**: 반려 수신자 산출
  (`mailer._remaining_stage_team_groups`)이 결재선에서 "아직 합의하지 않은 단계"를 고르는데, R step 이 없는
  회차에서도 R 이 결재선에 남아 있어 TE_R 팀 전원이 반려 메일을 받았다. 이제 `mailer.route_agents_for` 가
  `is_r_skipped(현재 회차)` 이면 R·RV 를 뺀다('Overlay만 변경' 단독 + EXISTING 문서의 R 제외와 같은 함수).
  R 생략이 확정되기 전(그 회차 PL 단계)은 3구역이 아직 없어 그대로 R 을 결재선에 둔다 — PL 단계 반려는
  팀 브로드캐스트 대상이 아니라 영향이 없다. 테스트: `RSkipStageIntegrationTest.test_reject_in_r_skipped_round_excludes_te_r_from_mail`.
- ⚠️ **알려진 제약(기록만, 2026-10-19 사용자 결정)**: R 이 없는 회차에서 그 회차의 RA 가 0명이면(고정 후결자
  `POST_APPROVER_LOGINID` 미설정 + 추가 후결자 없음) 진행 중 후결자 추가가 "R 합의 이후에만…" 400 으로 막히고,
  결재 경로 변경도 RA step 을 만들지 않는다(`_post_approver_due_date` 가 R 합의일만 기준으로 쓴다).
  운영은 고정 후결자가 항상 있어 실제로 발생하지 않는다. 'Overlay만 변경' 단독 문서도 같다.
- 테스트: `backend/api/tests.py::ShouldSkipRStageTest`, `RSkipStageIntegrationTest`,
  (2026-11-20) `LayerRowsContentSameTest`, `RSkipNonContentChangeIntegrationTest`

### Case U — O 재합의 생략 (반려 후 재상신 · 중단 후 재개, 2026-11-04)

O(OVL)가 이미 합의를 마친 요청서는 **Oayer(`oayerRows`)·MAP 정보(`MAP_INFO_REVIEWED_FIELDS` —
CC 적용 여부 제외, 2026-11-27)·Partial Shot·TBV/TLV(2026-11-30)**가 그대로면 O 를 다시 거치지 않는다(O팀 반복 합의 부담 감소). **Case T(R 생략)와 별개 규칙**이다 — 비교 구간·
예외·적용 경로가 다르다.

| 항목 | Case T (R 생략) | Case U (O 생략) |
|---|---|---|
| 적용 경로 | 일반만 | **O 가 있는 모든 경로** — 일반 · 'Overlay만 변경' 단독 · 'MAP 삭제' |
| 비교 구간 | Jayer + MAP 정보 + 의뢰 상세 line~process_id | **Oayer + Jayer + MAP 정보 + Partial Shot·TBV/TLV** (2026-11-30: Jayer 제외·Partial Shot·TBV/TLV 추가 → 2026-12-17: Jayer 재포함. line~process_id·Backbone 등은 보지 않음) |
| 항상 다시 거치는 반려 | R 본인 · 고정 후결자 · PL/SA | **O 본인만** (고정 후결자 반려도 생략 가능) |
| 판정 시점 | 재상신(`resubmit`·`requester_resubmit`) 시점 | **O 가 생성될 시점**(일반: 3구역, MAP 삭제: 2구역) — PL 이 고친 내용도 반영 |
| 중단 → 재개 | 해당 없음 | 적용(아래) |

- **반려 후 재상신 판정(`RequestDocumentViewSet._should_skip_o_stage(document, round_no)`)**: 이전 회차를 최근부터
  거슬러 올라가며 **O step 이 있었던 마지막 회차**를 찾는다. O step 이 없는 회차(그 구역까지 못 간 회차 — R·PL 반려 등,
  또는 이미 O 가 생략된 회차)는 건너뛴다(사용자 결정 2026-11-04 — "O 가 마지막으로 합의한 회차까지 거슬러 비교").
  - 그 회차의 O 가 `approved` 가 아니면(O 본인 반려, 다른 단계가 먼저 반려해 O 는 대기 중) → 생략하지 않는다.
  - `approved` 였으면 그 회차의 `RejectionSnapshot` 과 지금 내용을 비교해 비교 구간이 모두 같을 때만 생략한다.
  - ✅ **(2026-12-17) Jayer 재포함(사용자 결정)**: 반려 후 재상신에서 **Jayer 가 바뀌어도 O 를 다시 거친다**(`O_REVIEW_ROW_KEYS = ('oayerRows', 'jayerRows')`).
    O팀도 Jayer 변경을 확인해야 하기 때문이다. **중단→재개(Case M)의 O 재합의 기준은 그대로**(O-ayer 화면만 — Jayer 만 바뀌면 J 만 대기중,
    러너 M-15) — 이번 결정은 반려 후 재상신에만 적용한다. 테스트 `ShouldSkipOStageTest.test_jayer_only_change_recreates_o`, 러너 X-18.
  - ~~(2026-11-30) Jayer 제외(사용자 결정)~~ → 2026-12-17 되돌림: O 관련 내용은 'Step 4 · O-ayer 정보' 화면(Oayer 표·Partial Shot·TBV/TLV)만 본다 —
    재개 시 J/O 재합의 기준(Case M)과 같다. Jayer 만 바뀌면 O 를 다시 거치지 않는다(J 는 새 회차에 원래 다시 생성된다).
    (당시 테스트 `test_jayer_only_change_still_skips` 는 2026-12-17 `test_jayer_only_change_recreates_o` 로 바뀌었다.)
  - ✅ **(2026-11-30) O 생략 회차에도 O-ayer 내용이 바뀌면 O 단계 생성(발견 보고 2, 사용자 결정)**: 생략 회차는 O 단계가 없어
    중단 중 편집·진행 중 Partial Shot 변경 버튼으로 O-ayer 화면 내용이 바뀌어도 O 가 볼 기회가 없었다(재현 확인). 이제 그 회차에
    O 단계를 대기중(담당자 없음, 6영업일)으로 만든다 — 진행 중 버튼은 즉시 + O팀 도착 메일(응답 `o_reset: true`), 중단은 재개 때
    스냅샷 비교(재개 알림에 포함). 'MAP 삭제'는 만들지 않는다(2026-12-17 부터 O 표가 0행·전부 키워드 행이어도 만든다 — Case V 에서 O 제외). O 단계가 생기면 최종 승인도
    O 합의를 기다린다(`is_o_skipped` 가 거짓). 테스트 `ResumeSystemRAndOSkipRoundTest`, 러너 X-17.
    스냅샷이 없으면 생략하지 않는다. 'Only MAP'·'ADI CD 변경'은 O 가 원래 없어 항상 거짓이다.
  - 🐛→✅ **(2026-11-20)** Jayer·Oayer 는 `RequestDocument.layer_rows_content_same` 으로 **내용만** 비교한다
    (`sortOrder`·`loaded`·행 순서 무시, 2026-11-30 부터 `id`·`updated` 도 무시) — 상신 시 SP 자동 정렬의 sortOrder 재부여만으로 O 가 다시 생성되던 문제. Case T 참조.
    테스트: `ShouldSkipOStageTest.test_sort_order_loaded_and_row_order_only_still_skips`·`test_oayer_content_change_does_not_skip`.
- **동작**: 생략 회차는 O step 과 O팀 도착 메일을 만들지 않는다(`_advance_to_parallel`, `_create_map_delete_edit_parallel`).
  P 와 O 는 항상 같은 시점에 함께 만들어지므로 "P step 은 있는데 O step 이 없다"로 생략 회차를 판정한다
  (`RequestDocument.is_o_skipped(round)`) — 별도 플래그·마이그레이션 없음.
- **완료 판정**: 최종 승인(`approve_step` 의 `o_approved`)과 'MAP 삭제' 2구역 완료(`_map_delete_edit_zone2_complete`)에서
  생략 회차의 O 를 완료로 본다. O step 이 없는데 생략 회차도 아니면 기존처럼 미완료다.
- **R+J+O 완료 P팀 참고 통보(`notify_rjo_completed`)**: 생략 회차도 O 를 완료로 보고 **발송한다**(사용자 결정 2026-11-04).
  단 R 도 생략된 회차는 Case T 규칙대로 R 이 없어 발송되지 않는다.
- **표시·메일**: 결재 상세 '결재 경로' 탭(`PagedDetailView.getStepDisplays`)·메일 결재 경로 카드(`mailer._route_rows`)에서
  O 를 '해당없음'으로 표시한다. 목록 그리드(`approvalTable.buildParallelGrid`)는 step 이 없으면 원래 '해당없음'이라 변경이 없다.
  `mailer.route_agents_for` 가 생략 회차의 O 를 결재선에서 빼므로 그 회차 반려 메일은 TE_O 에 가지 않는다.
- **중단 → 재개**: (2026-11-30) 재개가 상태를 그대로 이어 가므로 이 규칙은 더 이상 쓰지 않는다 — 합의한 O 는 O-ayer 화면
  내용(Oayer 표·Partial Shot·TBV/TLV)이 바뀌었을 때만 대기중으로 돌아간다(Case M 2026-11-30 블록). 반려 후 재상신의 O 생략은 그대로다.
- ~~(2026-11-05) Partial Shot 잠금~~ → ✅ **(2026-11-30) 잠금 폐지**(사용자 결정 — J/O 내용은 합의 뒤에도 고칠 수 있다).
  잠금은 Partial Shot 이 O 생략 비교에 없어 생긴 구멍을 막는 우회책이었다(`docs/REQUEST.md` 2026-11-05 배경). 대신
  ① O 생략 비교(`o_review_content_same`)에 **Partial Shot·TBV/TLV**(`O_PAGE_DETAIL_FIELDS`)를 넣었고(빈 값 ''·[]·None 은 같은 값),
  ② 진행 중 변경 버튼(`partial-shot`)으로 이번 회차 **합의한 O** 의 값을 바꾸면 O 를 **대기중**(담당자 없음, `was_involved`)으로 되돌리고
  O팀에 도착 메일을 보낸다(MASTER 가 바꿔도 같다, 응답 `o_reset: true`). 중단 중 변경은 재개 때 내용 비교로 처리한다.
  `doc_permissions.partial_shot_locked`·`RequestDocument.has_o_approval`·상세 응답 `partial_shot_locked` 는 삭제했다.
  테스트 `PartialShotLockTest`(6건, 이름 유지), `PEStageReviewerFlowTest.test_partial_shot_change_after_o_approves_resets_o`, 러너 X-15·X-16.
- 🔎 **기록만 한 관련 사항(2026-11-04, 사용자 확인 대기)**: 생략 회차에도 P 완료 참고 통보(`notify_p_completed`)는 TE_O 에
  그대로 발송된다. O-layer 공유 필터 사용은 "O 단계 완료 전"을 O step 존재로 판정해 생략 회차에는 계속 열려 있고,
  J·O 필터로 바뀐 표 내용이 다음 회차 O 생략 판정에서 변경으로 잡힌다. (2026-11-27: 공유 필터가 자동 일괄 적용으로 바뀌어
  생략 회차 문서도 의도적으로 적용 대상이다 — §12-3.)
- 테스트: `backend/api/tests.py::ShouldSkipOStageTest`, `OSkipStageIntegrationTest`, `OSkipPauseResumeTest`,
  `frontend/src/components/PagedDetailView.oSkipRoute.test.tsx`. 러너: `X-10`~`X-14`, `M-10`·`M-11`.

### Case V — J/O 표 내용으로 J·O 단계 건너뛰기 ('자동 미진행' 키워드 · 0행, 2026-11-16 / 2026-12-17 O 제외)

> ⚠️ **(2026-12-17) O 는 이 규칙에서 빠졌다(사용자 결정)** — O팀은 O 표가 비어 있거나(0행, 마스터도 0건) 전부 '자동 미진행'
> 키워드 행이어도 확인할 것이 있다. 이제 O 단계는 이 이유로 건너뛰지 않고, 일반 경로·'Overlay만 변경' 단독 모두 3구역이 열릴 때
> 항상 만든다(`_advance_to_parallel` 의 `skip_o` 는 Case U `_should_skip_o_stage` 만 본다). O 생략 회차(Case U)에 O-ayer 화면 내용이
> 바뀌어 O 를 새로 만들 때(`_create_o_if_skipped_and_changed`)도 바뀐 표가 0행·전부 키워드 행이라는 이유로 거르지 않는다.
> **J 는 종전 그대로**(0행·전부 키워드 행이면 건너뛴다). 작성 화면의 O 키워드 행 자동 X·미진행 변경·잠금과 상신 서버 검증도 그대로다.
> 이미 O 없이 3구역이 열린 진행 중 회차에는 소급하지 않는다(그 회차는 `is_o_skipped` 로 계속 '해당없음'). 아래 본문의 O 관련 설명은
> 2026-11-16 당시 동작이다. 테스트: `LayerNpSkipIntegrationTest.test_both_tables_all_keyword_skip_j_only_and_keep_o`·
> `test_zero_o_rows_with_empty_master_keeps_o`·`test_overlay_only_route_keeps_o_even_if_keyword_or_empty`·
> `test_o_skipped_round_change_to_empty_or_keyword_rows_creates_o`. 러너: V-02·V-03·V-08 기대값 변경.

- **의도(사용자)**: 작성자가 검토할 필요 없는 행(특정 SD·PP 문구가 든 행)을 X·미진행으로 바꾸지 않고 상신하는 일이 잦다.
  또 J(또는 O) 표의 ST 가 모두 X 라면 그 팀의 결재를 진행할 이유가 없다.
- **키워드**: `.env` `JAYER_AUTO_NP_SD_KEYWORDS`·`JAYER_AUTO_NP_PP_KEYWORDS`·`OAYER_AUTO_NP_SD_KEYWORDS`·`OAYER_AUTO_NP_PP_KEYWORDS`
  (쉼표 구분, 대소문자 무관·부분 일치, 비우면 기능 꺼짐 → `settings.LAYER_NP_KEYWORDS`). **표마다 자기 키워드만** 본다(사용자 결정).
  작성 화면의 자동 변경·잠금은 `docs/REQUEST.md` 2026-11-16 항목.
- **적용 경로**: 일반(J). ~~일반(O) · 'Overlay만 변경' 단독(O — 원래 J 가 없다)~~ → 2026-12-17 O 제외. 'MAP 삭제'·'Only MAP'·'ADI CD 변경'은 대상 아님(사용자 결정).
- **판정(`RequestDocumentViewSet._should_skip_layer_stage(document, table)`, `_advance_to_parallel` 에서 J·O 를 만들기 직전)**:
  저장된 표만 믿지 않고 **그 시점 마스터 DB 를 다시 조회해 대조**한다(`layer_drift.get_job_file_layer_rows`/`get_ovl_layer_rows`,
  순수 판정은 `RequestDocument.layer_rows_allow_skip`). 화면 버그·조회 실패로 행이 사라진 채 상신돼도 J/O 가 빠지지 않게 하기 위해서다.
  | 저장된 표 | 건너뛰는 조건 |
  |---|---|
  | 0행 | 마스터 DB 도 **조회에 성공했고 0건** |
  | 1행 이상 | 저장 행·마스터 행의 **stepseq 목록이 정확히 같고**, **마스터 값(SD·PP) 기준으로 모든 행이 키워드에 걸리며**, 저장 행이 모두 ST 'X' + '미진행' |
  - 마스터 조회가 예외를 던지거나 라인이 모델 맵에 없으면 **건너뛰지 않는다**(단계를 만든다).
  - 변경 감지 비교(`layer_drift._diff_rows`)는 미진행 행을 비교에서 빼므로 여기서는 쓰지 않는다.
  - MASTER 가 키워드 행을 X·미진행이 아닌 값으로 바꿔 둔 문서는 조건이 깨져 J/O 를 그대로 거친다.
  - 판정은 **단계 생성 시점**마다 다시 한다 — 반려 후 재상신·중단 후 재개로 3구역이 다시 열릴 때도 같다.
- **동작**: 건너뛴 단계는 step·도착 메일을 만들지 않는다. J 를 건너뛰면 검토 항목 채우기(`fill_from_master`)도 하지 않는다.
  ~~O 는 Case U 와 같은 자리(`skip_o`)에서 함께 판정한다(`_should_skip_o_stage(...) or _should_skip_layer_stage(..., 'O')`).~~
  (2026-12-17) `skip_o = _should_skip_o_stage(...)` — O 는 Case U 로만 빠진다.
- **건너뛴 회차 판정**: P 와 J·O 는 항상 함께 만들어지므로 **"P step 은 있는데 J(O) step 이 없다"**로 판정한다 —
  J 는 `RequestDocument.is_j_skipped(round)`(신설, 'Overlay만 변경'·Only MAP·MAP 삭제·ADI CD 변경은 False), O 는 기존 `is_o_skipped(round)`.
  별도 플래그·마이그레이션 없음. 2026-08 이전(J 가 P 뒤 순차 생성) 문서는 없다(사용자 확인 2026-11-16).
- **완료 판정**: 최종 승인의 `j_approved` 는 `skip_j_stage() or is_j_skipped(round)` 이면 참. O 는 Case U 와 같이 `is_o_skipped`.
  J·O 를 둘 다 건너뛰어도 P(+PV)·RA 가 남아 있어 문서가 멈추지 않는다(E 는 활성 plel 행이 없어 원래 생기지 않는다).
- **표시·메일**: 결재 경로 탭(`PagedDetailView` — O 와 같은 "P 있는데 J 없음 → 해당없음" 분기)·메일 경로 카드에서 '해당없음'.
  목록 그리드는 step 이 없으면 원래 '해당없음'. `mailer.route_agents_for` 가 그 회차의 J 를 결재선에서 빼 TE_J 는 반려 메일·
  P 완료 통보(`notify_p_completed`)를 받지 않는다.
- **상신 서버 검증(`_validate_np_keyword_rows`)**: submit·resubmit·requester_resubmit·direct_approve 에서 키워드 행이 ST 'X' + '미진행'
  이 아니면 400. **호출자가 MASTER 면 검사하지 않는다**(사용자 결정 — 'MASTER 가 누를 때만 예외').
- 🔎 **기록만 한 사항(사용자 결정 2026-11-16 — 기록만)**: J·O 를 둘 다 건너뛴 회차는 J·O 합의가 없어 R+J+O 완료 P팀 참고 통보
  (`notify_rjo_completed`)가 발송되지 않는다(그 통보는 J 또는 O 합의 시점에만 판정한다). J 만 건너뛰면 O 합의 시점에 발송된다.
- ✅ **참조 요청서 '없음'과의 관계(사용자 결정 2026-11-16 — 그대로 둔다)**: 키워드 행을 변경전/변경후 표의 '변경후' 행으로 적으면
  '확정'이 그 행을 ST 'O' 로 만들고, STEP3/4 '다음'이 다시 ST 'X'·'미진행'으로 바꿔 상신 때 `_validate_ref_doc_st`
  ("J-ayer/O-ayer 표의 ST 가 참조 요청서 내용과 다릅니다")에 막힌다. 키워드 행을 layer 추가 대상으로 적는 것 자체가 모순이므로
  막히는 것이 의도와 맞다 — 예외 처리를 두지 않는다.
- 테스트: `backend/api/tests.py::LayerNpKeywordModelTest`(8)·`LayerNpSkipIntegrationTest`(14, 2026-12-17 O 관련 2건 기대값 변경·2건 추가)·`LayerNpKeywordsApiTest`(1),
  `frontend/src/components/PagedDetailView.jSkipRoute.test.tsx`(2). 러너: **`V-01`~`V-09`**(`docs/APPROVAL_CASES_VALIDATION.md` §3.12).

### Case W — MASTER 결재 유지 수정: 진행 중·중단 의뢰서를 결재 그대로 두고 내용만 저장 (2026-12-21)

- **의도(사용자)**: 상신 중인 요청서의 오타·잘못된 값을 고치려면 반려·중단을 거쳐야 했고(결재를 처음부터 다시 받는다),
  쿼리·API 로 직접 고치면 오래 걸린다. MASTER 는 진행 중에도 반려·중단 없이 내용만 고쳐 저장할 수 있어야 한다.
- **사용자 결정**: ① 이미 합의한 단계는 **그대로 유지**(결재 단계·경로를 다시 계산하지 않는다) ② 대상 상태는 **진행 중(`under_review`)·중단(`pause`)**
  (승인 완료 문서는 범위 밖) ③ 고치기 전 내용은 **변경 이력에 기록**(결재 코멘트·메일 알림은 없다) ④ 결재 경로를 정하는 항목(요청 목적·상세 목적·
  예외 구역 값 등)도 **전부 수정 허용** — 바꿔도 결재 경로는 다시 계산하지 않는다.
- **서버**: 변경 없음. `doc_permissions.can_edit` 는 MASTER 를 모든 상태에서 허용하고, `update` 의 MAP 정보 잠금도 MASTER 는 제외한다(2026-11-05).
  PATCH 는 내용만 바꾸고 결재 단계·상태를 건드리지 않는다. 철회 요청 확인 대기 중에는 종전대로 400(`_WITHDRAW_PENDING_EDIT_ERROR`).
- **결재 현황 상세 모달**: `✏️ 수정 (결재 유지)`(`approval.master_edit`) — MASTER · 투어 아님 · 철회 요청 확인 대기 아님 ·
  `status ∈ MASTER_EDIT_STATUSES`(`frontend/src/types/index.ts`, `['under_review','pause']`)일 때만 보인다(목록 행에는 없다).
  누르면 `/request` 를 `state { editDocId, masterEdit: true }` 로 연다. 중단 문서의 `▶ 수정`(재개)은 그대로 있다.
- **편집 화면(`RequestPage` — `isMasterEditMode`)**: MASTER + `state.masterEdit` + 불러온 문서 상태가 `MASTER_EDIT_STATUSES` 일 때만 켜진다.
  - 제목·안내: `request.master_edit_title`/`master_edit_subtitle`. 중단 문서도 이 모드에서는 재개 모드가 아니다(`isResumeMode` 꺼짐).
  - 마지막 단계 버튼이 `💾 저장 (결재 유지)`(`request.master_edit_save`). 검증은 상신과 같다(필수값·자동 미진행·자동 차용·SP 정렬·J/O 0행 확인).
    통과하면 상신 모달 대신 확인 창(`request.master_edit_confirm_*`) → `documentsAPI.update` **한 번만** 부른다
    (`submit`·`resubmit`·`requesterResubmit`·`resume`·`peerSubmit` 미호출). 성공하면 결재 현황으로 돌아간다.
  - 임시저장 버튼과 20분 자동저장은 이 모드에서 꺼진다(검증·이력 없이 진행 중 문서를 덮어쓰지 않게).
  - 그대로 남기는 값: 상신 의견(`reference_materials`), 제목 끝 상신일(`_YYMMDD`, `helpers.titleDateFromTitle`), 상신 당시
    Validation System 값(`detail.validation_system_submitted`).
- **변경 이력(`additional_notes.history[]`)**: 고치기 전 내용을 스냅샷으로 쌓고 `masterEdit: { name, loginid }` 를 붙인다(`HistorySnapshot.masterEdit`).
  - 회차 이름(`utils/historyRounds.ts` `historyRoundLabels`): MASTER 수정 뒤 내용은 회차 번호를 늘리지 않는다 —
    예: `1차 제출 → 2차 제출 → 2차 제출 (MASTER 수정: 이름) → 현재`. 현재 내용이 MASTER 가 고친 내용이면 `현재 (최신 · MASTER 수정: 이름)`.
  - 진행 중 화면의 '바뀐 값' 강조 기준(`diffBaseSnapshot`): MASTER 수정 스냅샷을 건너뛰고 **직전 회차** — 결재자가 보던 직전 회차 대비 강조가
    그대로 남고 MASTER 가 고친 값이 더해진다. 직전 회차가 없으면(1차 제출 중 수정) 처음 제출한 내용과 비교한다.
  - 공정 탭 '적용된 Map Option' 회차(서버 `applied_map_option_snapshots`)는 서버 회차 기준이라 영향이 없다.
- **주의**: 결재 경로를 정하는 값을 바꿔도 결재선은 그대로다(사용자 결정 ④). MASTER 가 편집하는 동안 다른 사람이 Validation System·Partial Shot 을
  전용 API 로 바꾸면 MASTER 저장이 화면에 불러온 값으로 덮어쓴다(편집 화면 공통 — 동시 편집 잠금 없음).
- **MASTER 수정 뒤 반려 → 재상신 (2026-12-21 확인 · 사용자 결정: 지금대로 둔다)**:
  - R 생략(Case T, `_should_skip_r_stage`)·O 생략(Case U, `_should_skip_o_stage`)은 **반려 스냅샷 ↔ 재상신 내용**을 비교한다.
    MASTER 수정은 반려 전에 저장돼 반려 스냅샷에 이미 들어 있으므로, 내용 그대로 재상신하면 MASTER 가 바꾼 MAP 정보·J-ayer·O-ayer 를
    **R·O 가 다시 보지 않고 생략된다** — MASTER 수정을 합의된 내용으로 본다는 결정(①)과 같은 방향이다.
    (대조: 의뢰자가 반려 **뒤** 같은 값을 바꾸면 종전대로 R·O 가 다시 생긴다 — `OSkipStageIntegrationTest.test_oayer_change_recreates_o` 등.)
  - 실행 확인(상신 → PL → R → O 합의 → MASTER PATCH → P 반려 → 내용 그대로 재상신 → PL 합의): 수정 없음·MAP 정보(`map_value_x`)·
    O-ayer(`st`)·J-ayer(`pp`) 수정 네 경우 모두 2회차 단계가 PL·P·J(R·RS·O 없음)로 같았다.
  - 변경 이력: 재상신 때 MASTER 수정본이 표시 없는 스냅샷으로 쌓여 `1차 제출 → 1차 제출 (MASTER 수정: 이름) → 현재` 가 되고,
    2회차 진행 중 화면의 강조 기준은 MASTER 수정본이다 — 2회차에는 의뢰자가 반려 뒤 고친 값만 강조되고 MASTER 가 바꾼 값은 '이력 확인'에서 본다.
  - R 합의 뒤 MAP 정보 잠금은 저장본(MASTER 수정본) 기준이라 의뢰자는 MASTER 값 그대로 재상신할 수 있고 이전 값으로 되돌리지는 못한다(코드 확인, 실행 확인 안 함).
  - 중단 → 재개 경로(O 생략이 중단 확정 스냅샷 기준)는 확인하지 않았다.
- 테스트: `frontend/src/pages/RequestPage/masterEditSave.test.tsx`(4), `frontend/src/pages/ApprovalPage.masterEdit.test.tsx`(5),
  `frontend/src/utils/historyRounds.test.ts`(6), `RequestPage/helpers.test.ts::titleDateFromTitle`(2).

### 영업일 계산 (`utils.py:158` `calculate_business_due_date`)
- start_date(당일 포함) 기준 n번째 영업일. 주말 + `Holiday(isholiday='Y')` 제외.

---

## 3. 화면 기능 (ApprovalPage.tsx)

### 3.1 목록
- `documentsAPI.list({ exclude_status: 'approved' })` 로 **완료(`approved`)를 서버에서 뺀 목록**을 받아 표시한다
  (승인 완료건은 이력 페이지로). 2026-12-18 이전에는 전체를 받아 프론트에서 `approved` 를 걸렀다 — §3.1.4.
- ✅ **(2026-08) 컬럼 분리** — 예전에는 `_`로 이어붙인 제목 문자열 하나(`라인(목적)_MAP(맵목적)_조합법_제품_조리법_요청서_날짜`)와
  제품명을 그대로 보여줬다. 지금은 그 문자열을 만드는 원본 값들을 각자 컬럼으로 나눈다:
  **라인 / 목적 / MAP 목적 / 제품(조합법-제품-조리법) / 요청일** / 의뢰자 / **현재 단계** / 최종 완료예정 / 양산일.
  제목·제품명 컬럼은 없앴다(`doc.title`/`doc.product_name` 필드 자체는 그대로 저장되고, 검색창(`search_placeholder`)은
  여전히 이 두 필드(+의뢰자·부서)를 대상으로 서버 검색한다 — 화면 표시만 바뀐 것. ADI CD 변경 문서는
  2026-10부터 **동일 변경 적용 대상 전체**(제품 이름·조리법)도 검색 대상이다 — 아래 (2026-10) 항목).
  값의 출처는 `detail`(라인/목적/기타 목적/MAP 목적/조합법/제품/조리법)이며, 읽기는
  `approvalTable.getDocDetailFields`가 담당한다(값이 없거나 JSON 파싱 실패 시 빈 값으로 방어).
  ⚠️ **(2026-09 변경)** 목록 응답은 `additional_notes`(상세 폼 전체 JSON)를 **더 이상 싣지 않고**
  이 값들만 추린 `detail_summary`를 싣는다 — §3.1.2 참조. ADI CD 변경 문서는 `map_type` 자체가 없어 MAP 목적 칸에 `해당없음`을 보여준다.
  ✅ **(2026-09 추가)** MAP 목적이 `NEW`인 문서는 `doc.mail_completion_matched`가 True면 이 칸에 전용 완료 뱃지(보라색)가
  추가로 붙는다 — POP3로 받는 완료 알림 메일 제목과 product_name을 스케줄러가 10분마다 매칭한 결과다. 결재 상태와는
  무관한 참고 표시이며, 상세는 `docs/MAP_COMPLETION_MAIL.md` 참고.
  ✅ **(2026-10-29 추가)** 완료 전 단계로 `MM/DD 예정` 뱃지(보라 **테두리만**)가 먼저 붙고, 완료가 매칭되면 같은 자리에서
  완료 뱃지(보라 채움)로 바뀐다(둘은 동시에 보이지 않는다 — 서버도 완료 문서의 예정일은 `null`. 완료는 한 번 뜨면 반려·재상신 후에도 유지). 뱃지는 MAP 목적 값 **아래 줄**에 놓인다(`MapPurposeBadge`).
  예정일은 DCQ 일일 동기화(`sync_map_schedule`) 캐시에서 문서의 (라인, 제품) 기준 가장 가까운 미래 날짜다 —
  상세는 `docs/MAP_COMPLETION_MAIL.md` §10 참고.
  목적 칸은 기타 목적이 있으면 대분류(예: `기타`)와 세부 항목(예: `Overlay 변경`)을 **두 줄**로 나눠 보여준다. 상세보기를
  열던 클릭 동작은 제목 버튼에서 **제품(조합법-제품-조리법)** 칸으로 옮겼다(`data-tour="approval-doc-title"` 앵커는
  그대로 유지 — 전체 가이드 투어가 참조하는 셀렉터만 옮겨 달았다).
  **요청일**은 제목 문자열의 날짜를 파싱하지 않고 `doc.submitted_at`(없으면 `created_at`)을 그대로 쓴다
  (`approvalTable.getDocSubmittedDate`, 기존 기본 정렬 키와 같은 원칙).
  ✅ **(2026-09) 요청일(상신일) 시간 표시** — 결재현황 목록에서는 날짜(`utils/date.formatDate`) 아래에
  시:분(`utils/date.formatTime`, `HH:mm`)을 작은 글씨(회색, `--text-muted`)로 두 줄에 나눠 보여준다.
  홈 화면 '최근 의뢰 현황' 미리보기는 같은 칸을 `utils/date.formatDateTime`으로 한 줄(`YYYY. M. D. HH:mm`)에
  표시한다. 정렬·필터 키(`getDocSubmittedDate`)와 값 자체(`submitted_at`)는 변경되지 않았고, 화면 표시 형식만 바뀌었다.
- ✅ **(2026-12-14) '도착일' 칸 추가** — 상신일 칸 바로 오른쪽. 문서가 **지금 있는 구역(2구역 또는 3구역)에
  도착한 시각 하나**를 상신일과 같은 형식(날짜 + 그 아래 작은 회색 `HH:mm`)으로 보여준다. 결재 현황 목록과
  홈 '최근 의뢰 현황'(같은 `ApprovalPage` 표)에 함께 보이고, 목록 엑셀 다운로드에도 같은 칸이 있다(§3.1 엑셀 컬럼).
  처음에는 2구역·3구역을 두 줄로 나눠 보였으나, 현재 구역 날짜 하나면 된다는 사용자 결정으로 바꿨다.
  - 값: **최신 회차**에서 `zone_index` ≥ 1(2구역 이상)인 단계 중 **가장 뒤 구역**(= 현재 구역)에 속한 단계의
    `created_at` 최솟값(`approvalTable.getCurrentZoneArrivedAt`). 구역 단계는 그 구역이 열릴 때 만들어지므로
    가장 먼저 만들어진 단계의 시각이 곧 도착 시각이다. 나중에 붙은 검토자(RV·PV·EV) 등은 최솟값이 아니라 영향이 없다.
  - 구역 구성은 서버 `pause_zones()` 가 정한 `zone_index` 를 그대로 따른다 — MAP 삭제는 2구역=P/J/O·3구역=R,
    ADI CD 변경은 2구역(P·J)까지만, '일반 + Overlay만 변경 단독 + EXISTING' 은 2구역 없이 곧바로 3구역.
  - 1구역 진행 중·임시저장 문서는 `-`. 재상신하면 새 회차 기준이라 1구역에 있는 동안은 `-` 다(이전 회차 시각은 안 보인다).
    반려·중단·완료 문서는 최신 회차에서 마지막으로 도달한 구역의 도착 시각을 보여준다(중단·재개는 단계를 다시 만들지 않는다).
  - ✅ **(2026-12-17) 헤더 클릭 정렬** — 상신일 등 다른 헤더와 같은 3단 토글(오름차순→내림차순→해제, §3.2.1 `colSort` 의
    `zoneArrived` 키). 현재 구역에 오래 머문 문서를 먼저 찾기 위한 것이다. 값은 화면 표시와 같은 `getCurrentZoneArrivedAt`.
    `-`(빈 값) 행은 다른 헤더와 동일하게 오름차순이면 맨 위, 내림차순이면 맨 아래(사용자 결정 — 양산일처럼 항상 아래로 보내지 않는다).
    필터는 없다. 엑셀 다운로드 순서(상신일 오래된 순)는 바뀌지 않는다.
    백엔드 변경 없음(목록 응답에 이미 `approval_steps[].created_at`·`zone_index` 가 있다).
  - i18n: `approval.col_zone_arrived`(도착일 / Arrived).
  - ⚠️ 전체 가이드 투어 샘플(`approvalTourSeed.ts`)에는 `zone_index` 가 없어 투어 화면에서는 이 칸이 모두 `-` 로 보인다.
- ✅ **(2026-10) ADI CD 변경 '동일 변경 적용 대상' 전체 표시 + 검색** — 예전에는 제품(조합법-제품-조리법) 칸에
  **첫 대상과 `+N` 배지**만 보였다(나머지는 상세 모달에서만 확인). 지금은 ADI CD 변경 문서에 한해 이 칸이
  **조합법 머리 줄 + '조리법 | 제품 이름' 표**로 모든 대상을 보여준다(공용 컴포넌트
  `components/AdiCdTargetsCell.tsx`, 결재 현황·홈 '최근 의뢰 현황'·상세 모달 카드가 함께 쓴다).
  (2026-10-04 갱신: 처음엔 조리법 태그 + 제품 이름 칩 형태였는데, 구분선이 없어 보기 어렵다는 요청으로 표로 바꿨다.)
  ```
  TLC [동일 변경 4건]            ← 조합법(문서당 1개) + 건수 배지(2건 이상일 때만)
  ┌──────────┬──────────────┐
  │ 조리법    │ 제품 이름      │  ← 머리 행(i18n: request.process_id / request.partid_selection)
  ├──────────┼──────────────┤
  │ PRC_A001 │ AB12CD34-01A │  ← 제품 1개 = 1행(입력 순서), 같은 조리법은 세로로 합친 한 칸
  │          │ AB12CD34-02B │
  ├──────────┼──────────────┤  ← 조리법 묶음 사이는 진한 구분선
  │ PRC_B002 │ EF56GH78-01A │
  └──────────┴──────────────┘
  ```
  - 목록에서는 이 칸이 `<button>` 안에 들어가므로 `<table>` 대신 **span + CSS grid**(`.adi-targets-table`)로
    그린다. 조리법 칸은 1열에 두고 `grid-row: span {제품 수}` 로 세로로 합치며, 제품 칸은 2열에 한 행씩 쌓인다.
    제품 이름은 잘라내지 않는다(말줄임 없음 — 식별자라 전체가 보여야 한다).
  - **조리법 기준으로 묶는다**(`approvalTable.groupAdiTargetsByProcessId`) — 조리법이 같고 제품 이름이 다른
    경우가 흔해서다. 제품 이름이 같고 조리법만 다른 드문 경우는 그 제품이 조리법별 묶음에 한 번씩 나온다
    (대상은 하나도 빠지지 않는다). 묶음은 조리법이 처음 나온 순서, 제품은 입력 순서(첫 대상 → 추가 대상).
  - **대상이 1건이어도 같은 표 형태**(머리 줄에 조합법만, 배지는 숨김, 표는 1행). ADI CD 변경이 아닌 문서는 종전
    `조합법 · 제품 · 조리법` 1줄 그대로다. 셀 전체가 클릭 영역(상세 모달 열기)이다.
  - 칸 최대 폭 380px(`.adi-targets`)을 둬서 대상이 많아도 라인·목적·상신일 칸이 밀리지 않게 했다.
  - 데이터 출처: 목록 응답 `detail_summary.adi_cd_targets`(§3.1.2). 상세·스냅샷 경로는 `additional_notes`에서
    같은 규약(`approvalTable.buildAdiCdTargets`)으로 만든다. 문서 제목 문자열(`(+N)`)과 엑셀 목록 다운로드는
    바꾸지 않았다(엑셀은 여전히 첫 대상만).
  - **검색**: `/api/documents/?search=`는 `search_filters.AdiCdTargetSearchFilter`가 처리한다. 기존 필드
    (제목·제품명·의뢰자·부서) 조건에 **ADI CD 변경 문서의 모든 대상(첫 대상+추가 대상)의 제품 이름·조리법
    부분 일치(대소문자 무시)**를 OR로 더한다. 검색어를 공백으로 나누면 각 단어가 문서 어딘가에서 일치해야 하는
    기존 AND 규칙을 그대로 따른다(단어마다 다른 대상에서 일치해도 통과). 결재 현황과 **이력 조회**가 같은
    API를 쓰므로 두 화면 모두 해당한다(반려 스냅샷 목록은 별도 API라 대상이 아니다). `get_queryset`의
    노출 범위(임시저장·해외 문서)를 거친 뒤에 적용되므로 보이는 문서의 범위는 달라지지 않는다.
    스키마 변경은 없다 — 제목에 `ADI CD 변경`이 든 문서의 `additional_notes` JSON을 요청마다 읽어 비교한다.
    ASCII 검색어는 원문 바이트 비교로 먼저 걸러 JSON 파싱을 줄인다(한글 검색어는 `\uXXXX` 저장 가능성 때문에
    건너뛰지 않고 모두 파싱).
  - **실측**(2026-10, 개발용 sqlite, ADI CD 문서당 notes 평균 6.7KB + 일반 문서 notes ~57KB, 검색 1회 추가 시간):
    ADI CD 300건 +15~24ms / 1,000건 +40~68ms / 3,000건 +97~110ms(최적화 전 +30 / +90 / +200ms). MySQL에서는
    측정하지 못했다. ADI CD 문서가 수천 건을 넘어 느려지면 검색용 컬럼을 두는 방안(마이그레이션 필요)을 검토한다.
- ✅ **(2026-08) 필터 바** — 표 위에 라인/목적/MAP 목적(체크박스 다중 선택) + 요청일(기간 + 최근7일·30일·전체
  프리셋) 필터를 추가했다. 모두 **클라이언트 측**(이미 받아온 `docs`에서 추가로 걸러냄, API 파라미터 없음)이고
  필터 탭(`filter`)을 전환해도 유지된다(2026-11-09 변경 — 이전에는 정렬과 함께 자동 초기화, §3.2.1). 활성 필터는 강조색 버튼 + 값 요약 + 개수로 표시하고
  '초기화' 버튼과 "전체 N건 중 M건 표시" 카운트를 함께 보여준다.
  ✅ **(2026-11-09) 나만의 필터** — 필터 바 맨 앞 '⭐ 나만의 필터 ▾' 드롭다운. 라인·목적·MAP 목적 **3종**의
  선택값 조합을 이름 붙여 **서버에 사용자별로** 저장해 두고 클릭 한 번으로 적용한다.
  - **적용 = 3종 교체**: 항목을 누르면 라인·목적·MAP 목적이 저장값으로 통째로 바뀐다(빈 항목은 '전체'). 상신일·분류·탭·
    검색어는 건드리지 않는다. 지금 3종이 저장값과 **정확히 같을 때만** 그 항목에 ✓, 버튼은 강조색 + '⭐ {이름}'.
    손으로 필터를 바꾸면 표시가 꺼진다. ✓ 항목을 다시 누르면 3종을 해제한다(상신일·분류는 유지).
  - 드롭다운 목록은 이름 아래에 값 요약(예: `라인 라인1, 라인2 · 목적 신규 · MAP 목적 전체`)을 보인다. 나중에 선택지에서
    빠진 저장값은 적용·판정 때 무시하고 요약에 "(없는 값)"을 붙인다(`sanitizePresetValues`).
  - 하단 '+ 현재 필터 저장'(이름 입력 창, 3종이 비었거나 10개가 차면 비활성 + 이유 표시)·'⚙ 관리'(이름 변경은 칸을
    벗어날 때 저장, 현재 필터로 덮어쓰기, ▲▼ 순서 변경, 삭제 확인 창).
  - 제한: 이름 30자·사용자 안에서 중복 불가, 1인당 최대 10개(프론트 `FILTER_PRESET_*` 상수와 백엔드
    `PersonalFilterPreset.NAME_MAX_LENGTH`/`MAX_PER_USER` 를 함께 맞춘다).
  - 목록 불러오기 상태: loading / error(다시 시도 버튼) / empty 를 드롭다운 안에서 보여준다. 둘러보기(`embed=tour`)
    화면에서는 드롭다운을 숨기고 API 를 부르지 않는다.
  - 탭을 바꿔도 적용 상태가 유지된다(필터 바 유지, 위 2026-11-09 변경). 새로고침하면 필터 바는 비지만 저장 목록은 서버에 남는다.
  - 코드: `components/FilterPresetModals.tsx`(판정 헬퍼 + 저장·관리 창), `ApprovalPage.tsx`(드롭다운·적용).
  - API (본인 것만, `IsAuthenticatedInProd`, 다른 사용자 필터는 404):
    | 메서드 | 경로 | 설명 |
    |---|---|---|
    | GET | `/api/filter-presets/` | 내 목록(order, id 순) |
    | POST | `/api/filter-presets/` | 생성 `{name, lines, purposes, map_purposes}` — 이름 공백·중복, 3종 모두 빔, 10개 초과 → 400. order 는 맨 뒤 |
    | PATCH | `/api/filter-presets/{id}/` | 이름 변경 / 값 덮어쓰기(보낸 항목만). 결과가 3종 모두 빔이면 400 |
    | DELETE | `/api/filter-presets/{id}/` | 삭제 |
    | POST | `/api/filter-presets/reorder/` | `{ids: [...]}` — 내 필터 id 전체를 한 번씩 담아야 함(빠짐·중복·남의 id → 400) |
  - 모델 `PersonalFilterPreset`(마이그레이션 `0059_personalfilterpreset`): user FK(CASCADE), name, lines/purposes/
    map_purposes(JSON 배열), order, created_at, `UniqueConstraint(user, name)`. **운영 반영 시 `migrate` 필요.**
  ✅ **(2026-08) 컬럼 헤더 정렬** — 라인/목적/MAP 목적/요청일 헤더를 클릭하면 3단(오름차순→내림차순→해제)
  정렬된다(양산일 헤더의 기존 ▲▼⇅ 방식과 동일, §3.2.1).
  ✅ **(2026-08) '현재 단계 완료예정' 컬럼 삭제** — 단계별 기한을 없애고 최종 완료예정 하나만 둔다(§3.5).
- **문서 1건 = 표 1행**. ✅ **(2026-08)** 병렬 단계에서 경로별로 행을 쪼개던 rowSpan 표시가 없어지고,
  '현재 단계' 칸 안의 3행 2열 그리드가 6개 경로를 한 번에 보여준다(§3.3.2).
- 상태: `loading → error → empty → table` 4분기(2026-06 error 분기 추가). 실패 시 재시도 버튼.
  ✅ **(2026-08)** 필터 바로 걸러 결과가 0건이 돼도(예: 없는 라인 조합) 빈 상태 안내(`approval.no_data`)와
  필터 바(초기화 버튼 포함)는 계속 보인다 — 검색·탭과 달리 컬럼 필터는 빈 결과에서도 조작 가능해야 하므로
  빈 상태 분기 기준을 `docs.length`가 아니라 필터·정렬까지 끝난 `sortedDocs.length`로 바꿨다.
- ✅ **(2026-08) 재상신 이력 칩** — 재상신된 문서(회차 2 이상, 지금 반려 상태는 제외)는 제품(조합법-제품-조리법)
  칸 아래에 `↩ N회차 {단계} 단계 반려` 칩을 붙인다(`getLastRejectionInfo`, `approvalTable.ts`). 여러 번 반려됐어도
  **가장 최근 회차 1건만** 보여주고 이전 회차들을 나열하지 않는다 — 재상신은 항상 직전 회차의 반려로만
  일어나므로 `currentRound - 1` 회차의 `rejected` step만 보면 된다. 백엔드·마이그레이션 변경 없음(이미
  응답에 실리는 `approval_steps`만 사용). ✅ **(2026-08 후속)** 홈 '나의 의뢰 현황'(`HomePage.tsx`)도
  같은 컬럼 분리를 적용해 제품(조합법-제품-조리법) 칸 아래에 동일하게 칩을 붙인다(§11 참조). 단 필터
  바·컬럼 헤더 정렬은 홈에는 추가하지 않았다 — 검색·탭·페이지네이션 없이 최대 5건만 보여주는
  미리보기 위젯이라 필요하지 않다고 판단했다. `HistoryPage.tsx`(이력 조회)는 여전히 이번 범위 밖으로
  `doc.title`/`doc.product_name`을 그대로 보여주는 예전 방식이다.
  i18n: `approval.rejection_history_chip`.

### 3.1.1 페이지네이션 (2026-08)
- ✅ **클라이언트 측 페이지네이션**(`APPROVAL_LIST_PAGE_SIZE = 10`). 백엔드 `RequestDocumentViewSet`은
  여전히 `pagination_class = None`(목록 전체 반환)이라 API 변경은 없다 — 필터·정렬까지 끝난
  `sortedDocs`를 프론트에서 10개 단위로 잘라 보여준다(`pagedDocs`).
- 표 하단에 이전/다음 버튼 + 숫자 페이지 버튼(`buildPageNumbers`)을 표시한다. 페이지가 많으면
  1·마지막 페이지는 항상 보이고 현재 페이지 앞뒤 2개만 남기고 나머지는 `…`로 접는다
  (`APPROVAL_PAGE_WINDOW = 2`). 총 1페이지뿐이면 컨트롤 자체를 숨긴다.
- **검색·필터 탭 전환 시 항상 1페이지로 리셋**된다(`filter`/`search` 변경 감지 `useEffect`). 검색
  결과가 원래 몇 페이지 뒤에 있던 문서든, 검색어를 입력하는 즉시 필터링된 결과의 1페이지에서
  바로 보인다 — 페이지 번호로 찾아다닐 필요가 없다.
- 결재 처리 후 목록이 줄어(승인 완료 등으로 제외) 지금 보던 페이지가 더 이상 존재하지 않게 되면
  자동으로 마지막 페이지로 보정한다(`listPage > totalListPages` 감지 `useEffect`).
- ✅ **(2026-11-27) 상세 모달 안 동작 뒤에도 검색 결과 유지** — 모달이 열린 채 남는 동작(검토중·검토중 취소,
  반려, 지정하기, 후결자·EV 검토자 추가/삭제, 결재 경로 변경, 중단·철회 요청/확인(미확정)/반려/취소,
  J/O Layer 필터 적용·초기화, 검증 시스템·Partial shot 변경, JOB 검토 항목 액션)은 모두 `refreshAndSelect` 로
  목록을 다시 받는다. 예전에는 이 재조회가 `documentsAPI.list({})` 로 **검색어 없이** 받아, 검색창에는
  검색어가 남아 있는데 목록·탭 건수는 전체로 돌아갔다. 지금은:
  - 재조회 시점의 **최신 검색어**(`searchRef`)·탭 필터(`applyClientFilterRef`)로 받는다 — 처리 API 가 도는
    사이 검색어·탭이 바뀌어도 누른 시점의 옛 값으로 덮지 않는다.
  - `fetchDocs` 와 같은 시퀀스 토큰(`fetchSeqRef`)을 써서 더 최신 목록 요청이 나간 뒤 도착한 응답은 버리고,
    그 때문에 버려진 `fetchDocs` 의 로딩 표시가 남지 않도록 `refreshAndSelect` 가 끝날 때 로딩을 끈다.
  - 다른 화면으로 이동했다가 돌아오면(예: 수정·재상신 → `/request` → 결재 현황) 검색어는 **초기화가 맞다** —
    검색어는 페이지 안 상태로만 둔다.
  - 모달이 닫히는 동작(합의, 중단·철회 최종 확정, 철회 즉시 삭제)은 원래부터 `fetchDocs` 라 검색이 유지됐다.
  - 테스트: `frontend/src/pages/ApprovalPage.searchKeep.test.tsx`.
- i18n: `approval.pagination_nav`(네비게이션 영역 aria-label), `approval.pagination_go_to_page`
  (페이지 버튼 aria-label, `{{page}}` 보간). 이전/다음 버튼 라벨은 공용 `common.prev`/`common.next` 재사용.

### 3.1.2 목록 응답 최적화 (2026-09)

목록 로딩이 느린 원인 중 **서버 응답 생성** 쪽 세 가지를 없앴다. 화면 동작·결재 로직은 그대로다.

1. **`shared_group` N+1 제거** — 목록 직렬화의 `shared_group_name`(`source='shared_group.name'`)이
   공유 그룹이 지정된 문서마다 `UserGroup` 을 1건씩 다시 조회했다. `RequestDocumentViewSet.queryset`
   의 `select_related` 에 `shared_group` 을 추가했다.
2. **`zone_index` 의 JSON 재파싱 제거** — `get_zone_index` 가 step 마다 `document.pause_zones()` 를
   부르고, 그 안의 요청 목적 판정 3종(MAP 삭제/ADI CD 변경/Only MAP)이 그때마다 `additional_notes`
   JSON 을 다시 파싱해 **step 수 × 3회** 재파싱이 일어났다. 구역 구성은 문서 속성이므로
   `ZoneMapMixin` 이 문서당 1회 `{agent: 구역 인덱스}` 를 만들어 하위 step 직렬화기에 넘긴다.
   모델(`RequestDocument.get_detail`)에는 캐시하지 않는다 — 결재 액션이 같은 요청 안에서
   `additional_notes` 를 수정하는 경로가 있어 stale 이 될 수 있다.
3. **목록 응답에서 `additional_notes` 제외 → `detail_summary` 신설** — 목록 응답 크기의 대부분이
   J/O-layer 표까지 담긴 `additional_notes` blob 이었다. 목록이 실제로 쓰는 값만 담은
   `detail_summary` 로 대체한다. **상세 조회(`RequestDocumentSerializer`)와 외부 API
   (`ExternalRequestDocumentSerializer`)는 종전대로 전체 JSON 을 그대로 내려보낸다.**

`detail_summary` 필드(백엔드 `RequestDocumentListSerializer.get_detail_summary` ↔ 프론트
`approvalTable.getDocDetailFields` 가 1:1 대응):

| 필드 | 원본(`additional_notes.detail`) | 비고 |
|---|---|---|
| `line` | `line` | 라인 컬럼·필터·정렬, 이력 조회 라인 필터 |
| `request_purpose` | `request_purpose` | 목적 컬럼, MAP 삭제/ADI CD 변경 경로 판정 |
| `other_purpose` | `other_purpose` | **배열일 때만** 싣는다(구버전 문자열 값은 빈 목록 — 종전 프론트 판정과 동일) |
| `map_type` | `map_type` | MAP 목적 컬럼·필터 |
| `process_selection` / `partid_selection` / `process_id` | 같은 이름 | 제품(조합법-제품-조리법) 컬럼 |
| `adi_cd_extra_count` | `adi_cd_extra_targets` 의 길이 | 제목 `(+N)` 과 같은 값(하위 호환 — 2026-10부터 화면은 쓰지 않는다) |
| `adi_cd_targets` | ADI CD 변경: 첫 대상(`partid_selection`/`process_id`) + `adi_cd_extra_targets` 를 `[{partid_selection, process_id}]` 로. 그 외 문서는 `[]` | 제품 칸 '동일 변경 적용 대상' 표시(2026-10). 서버 규약 `RequestDocument.adi_cd_targets_from_detail` ↔ 프론트 `approvalTable.buildAdiCdTargets` |

`additional_notes` 를 쓰는 **다른 경로는 그대로다** — 상세 모달(`PagedDetailView`), 엑셀 내보내기,
반려 스냅샷(`RejectionSnapshot.additional_notes`), 투어 시드. 그래서 `getDocDetailFields` 는
`detail_summary` 가 있으면 그것을, 없으면 종전대로 `additional_notes` 를 판다(양쪽 경로 모두 유지).
프론트 타입은 `additional_notes?` / `detail_summary?` 둘 다 옵셔널이다(`types/index.ts`).

실측(개발용 sqlite, 문서 300건 × step 10개, `/api/documents/` 목록 1회):

| | 쿼리 수 | 응답 크기 | 직렬화 소요 |
|---|---|---|---|
| 수정 전 | 307 | 11.19 MB | 1.531 s |
| 수정 후 | **7** | **1.00 MB** | **0.419 s** |

⚠️ **서버사이드 페이지네이션은 이번에도 도입하지 않았다**(§3.1.1 그대로 `pagination_class = None`).
탭 카운트(`getTabCount`)·MY/단계별 필터·컬럼 정렬이 모두 전체 목록을 전제로 클라이언트에서
계산되므로, 서버 페이지네이션은 그 전부를 서버로 옮기는 별도 개편이 필요하다.

### 3.1.3 목록 다운로드 (2026-09)
필터 바의 **'⬇ 목록 다운로드'** 버튼 → 다운로드 창(`components/ApprovalListExportModal.tsx`)
→ xlsx 생성(`utils/approvalListExport.ts`, exceljs). 백엔드 변경 없음 — 기존 `GET /api/documents/` 를 쓴다.
투어 모드(`?embed=tour`)에서는 버튼을 숨긴다.

- **대상**: 창을 열 때마다 목록을 **검색어 없이 새로 받아** 완료(approved)를 빼고(목록과 같은 기준 —
  2026-12-18부터 서버에서 `exclude_status=approved` 로 빼고 받는다, §3.1.4),
  **임시저장(draft)도 뺀** 전체. 화면의 검색·상단 탭·목적/MAP 목적/요청일/범주 컬럼 필터는 **적용하지 않는다**.
- **필터(창 안)**: 라인(`OPTION_LINE`) · 팀(R·P·J·O·E) 체크박스, 기본 **전체 선택**. 둘을 조합한다(AND).
  - **(2026-12-28)** 팀에 QQQ(Q=Q+QV)를 추가했다(PHPSI 다음).
  - 팀 판정은 상단 단계별 탭(`agent_*`)과 같은 `hasActiveStageStep` — 그 팀(검토자 포함, R=R+RV,
    P=P+PV, E=E+EV)의 단계가 **현재 회차에서 pending** 인 문서. 여러 팀을 고르면 OR.
  - ⚠️ **전체 선택이면 그 조건은 걸지 않는다**(`filterDocsForExport`). 라인 값이 비었거나, R·P·J·O·E
    어느 단계에도 있지 않은 문서(1구역 PL/SA 진행 중·반려·중단 등)도 기본 다운로드에 포함하기 위해서다.
    팀을 일부만 고르면 이런 문서는 빠진다.
  - 라인·팀 중 하나라도 0개면 다운로드 버튼이 비활성화된다. 대상 0건도 비활성 + 안내 문구.
- **컬럼**: 라인 · 목적(기타 목적 세부는 줄바꿈) · MAP 목적(ADI CD 변경은 '해당없음') · 제품 조합 ·
  상신일 · **도착일**(2026-12-14, 현재 구역 도착 시각 — 상신일과 같은 `YYYY. M. D. HH:mm`) · 의뢰자(이름/부서) ·
  **상태 · 대기중 · 검토중 · 완료** · **범주**(내 개인 마킹 범주 이름, 없으면 '표시 없음').
  - 화면의 '현재 단계' 1칸을 엑셀에서는 **상태 + 대기중/검토중/완료 3칸**으로 나눈다(`splitStageColumns`).
    분류는 화면과 같은 `getDocTableRows` 결과를 쓴다 — 그리드 칸 `wait`→대기중, `review`→검토중,
    `done`→완료('해당없음' 칸은 생략), 단일 행은 `unassigned`→대기중, `under_review`→검토중.
    칸마다 단계 하나가 한 줄(`단계명(이름)`), 중단 요청중이면 `⏸ 중단 요청중`을 덧붙인다.
  - **완료** 칸 = 화면 그리드의 '완료' 칸 + **이번 회차에서 합의가 끝난 R(RFG)**. PL·SA·RV 는 넣지 않는다.
  - **상태** 칸 = 진행중 / 반려됨 / PAUSE(`common.status_*`), 철회 요청중이면 한 줄 덧붙인다.
    - 반려: 반려된 단계를 **검토중** 칸에 둔다.
    - 중단: 화면은 전 칸을 PAUSE 로 덮지만, 엑셀은 진행 중 문서로 보고 원래 단계 상태로 3칸을 나눈다
      (중단 확정 시 담당자가 비워지므로 대부분 대기중으로 나온다).
  - **범주**: 범주 칸의 **글자만 그 범주 색**으로 쓴다(배경은 칠하지 않는다). 흰색 등 아주 연한 색을 고른
    범주는 흰 바탕에서 잘 보이지 않을 수 있다 — 설정한 색을 그대로 보여주기 위해 보정하지 않는다.
- **시트**: `전체` + **선택한 라인마다 1장**(선택한 라인에 문서가 없어도 머리글만 있는 시트를 만든다).
  정렬은 상신일 오래된 순. 파일명 `결재현황_YYYYMMDD_HHMMSS.xlsx`.

### 3.1.4 결재 현황 로딩 속도 개선 (2026-12-18)

결재 현황 메뉴를 누를 때·탭을 바꿀 때·검색할 때마다 '로딩'이 걸리던 원인 네 가지를 없앴다.
화면에 보이는 목록·탭 건수·결재 로직은 그대로다.

| # | 원인 | 변경 |
|---|---|---|
| 1 | 목록 API 가 **완료(approved) 문서까지 전부** 직렬화해 보내고, 프론트가 받은 뒤 버렸다. 완료 문서는 계속 쌓이고 문서마다 상세 JSON 을 읽는다. | 목록 API 에 `?exclude_status=<상태>` 추가(`RequestDocumentViewSet.filter_queryset`). 결재 현황(`fetchDocs`·`refreshAndSelect`)·홈 '나의 의뢰 현황'·목록 다운로드가 `EXCLUDE_APPROVED_LIST_PARAMS`(`api/client.ts`)로 완료를 빼고 받는다. |
| 2 | 목록 직렬화가 문서마다 `additional_notes` JSON 을 **4~5번** 다시 파싱했다(구역 판정 3 + `detail_summary` 1 + `map_scheduled_date` 1). | `RequestDocumentListSerializer.to_representation` 이 문서 1건을 직렬화하는 동안만 첫 파싱 결과를 재사용한다. 이력 조회(같은 목록 API)도 함께 빨라진다. |
| 3 | 탭(전체·MY·단계별·반려 등)은 클라이언트에서 거르는 것인데, `fetchDocs` 가 `filter` 에 묶여 있어 **탭을 누를 때마다 서버에서 다시 받았다**(홈 필터도 같음). | `fetchDocs` 는 검색어가 바뀔 때만 다시 받고, 탭·홈 필터가 바뀌면 받은 목록(`allDocs`)을 `applyClientFilter` 로 다시 거르기만 한다(`useLayoutEffect`). |
| 4 | 검색창에서 **글자마다** 전체 목록을 다시 요청했다. | 입력이 `SEARCH_DEBOUNCE_MS`(300ms) 동안 멈춘 검색어(`debouncedSearch`)로만 요청한다. 화면 진입 시 첫 조회는 기다리지 않는다. |

**`GET /api/documents/?exclude_status=<상태>`**
- **목록(`list`) 액션에만** 적용한다. 상세 조회·결재 액션의 `get_object()` 도 `filter_queryset` 을 거치므로,
  그렇지 않으면 파라미터가 붙은 상세 요청에서 완료 문서가 404 가 된다.
- 값은 `STATUS_CHOICES` 중 **하나**. 모르는 값이면 400(`{"exclude_status": [...]}`). 파라미터가 없으면 종전과 같다
  (이력 조회는 계속 `?status=approved` 를 쓴다). `search`·`status` 와 함께 쓸 수 있다.

**바뀐 화면 동작**
- 탭을 바꾸면 '로딩' 없이 즉시 목록이 바뀐다. 대신 **탭 클릭이 더 이상 최신 데이터로 새로고침하지 않는다** —
  다른 사람이 처리한 결과는 화면 재진입·검색·결재 처리 후 재조회 때 반영된다(이 화면에는 자동 폴링이 없다).
- 검색 결과는 입력을 멈추고 약 0.3초 뒤에 바뀐다.

**배포 호환(blue/green)** — 마이그레이션 없음. 프론트는 서버가 보낸 목록에서 `approved` 를 거르는 코드를
그대로 남겨 두었다. 새 프론트가 옛 백엔드(파라미터를 모름 → 무시)와 붙어도 화면 결과는 같다(느릴 뿐).

**실측**(개발용 sqlite, 완료 1,000건 + 진행 중 80건, `additional_notes` 평균 55KB, `/api/documents/` 1회):

| | 응답 문서 수 | 응답 크기 | 소요 | 문서당 JSON 파싱 |
|---|---|---|---|---|
| 수정 전(결재 현황) | 1,080 | 4,056 KB | 1,960 ms | 4.1회 |
| 수정 후(결재 현황, `exclude_status=approved`) | 80 | 300 KB | **84 ms** | 1.0회 |
| 수정 후(파라미터 없음 — 이력 조회와 같은 경로) | 1,080 | 4,056 KB | 1,005 ms | 1.0회 |

MySQL·운영 데이터로는 측정하지 못했다. 실제 개선 폭은 운영 DB 의 완료 문서 비율에 따라 달라진다.

테스트: 백엔드 `api.tests.DocumentListSpeedupTest`, 프론트 `pages/ApprovalPage.listSpeedup.test.tsx`
(기존 `ApprovalPage.searchKeep.test.tsx` 는 파라미터·디바운스에 맞춰 기대값만 갱신).

### 3.2 필터 탭 (`applyClientFilter`, 클라이언트 측)
- (2026-12-18) 탭을 바꿔도 서버에 다시 요청하지 않는다 — 이미 받은 `allDocs` 를 다시 거른다(§3.1.4).
- 전체 / 내 차례(my) / **PM(agent_PL)** / agent별(R·P·Q·J·O·E, Q=`agent_Q` 'QQQ' 는 2026-12-28) / **중단/철회(pause_withdraw)** / 임시저장(draft) / 반려(rejected).
- ✅ **(2026-10) PM 탭(`agent_PL`)**: 1구역(PL 검토 + 영업/기술지원 합의자 SA)이 진행 중인 문서만 보여준다.
  `STAGE_AGENT_GROUPS.PL = ['PL','SA']` 라 PL·SA 중 하나라도 현재 회차 pending 이면 잡히고, 둘 다 합의하고
  R 단계로 넘어가면 빠진다. 다른 단계 탭과 같은 `hasActiveStageStep` 경로라 탭 카운트·정렬
  (`getStagePendingEnteredAt`, 그 단계로 먼저 넘어온 문서가 위)도 동일하게 적용된다. 탭 위치는 MY 다음·RFG 앞.
  i18n 키 `approval.filter_agent_PL`("PM"). 테스트: `approvalTable.test.ts` `hasActiveStageStep — PL(1구역)`.
- ✅ **(2026-10) 중단/철회 탭(`pause_withdraw`)**: 예전의 '중단'(`pause`)·'철회'(`withdraw`) 탭 2개를 하나로 합쳤다.
  `status === 'pause'` **또는** 확인 대기 중인 철회 요청이 있는 문서(`withdraw_request != null`, 서버는
  `state='requested'` 요청만 내려준다)의 합집합이며, 둘이 겹치는 문서는 한 번만 센다(탭 건수 `getTabCount`도 같은 기준).
  목록 응답에 이미 `withdraw_request` 가 있어 서버 변경은 없다. i18n 키 `approval.filter_pause_withdraw`
  (`approval.filter_withdraw` 는 제거, `approval.filter_pause` 는 목록의 '중단' 표시용으로 유지).
  ⚠️ `?filter=pause` / `?filter=withdraw` 쿼리는 더 이상 탭에 대응하지 않는다(코드 내 사용처 없음).
- ✅ **(2026-08) '내 차례'·agent별 필터 판정 기준**: 공용 헬퍼 `hasActivePendingStep` 로 통일해
  **진행 중(`under_review`) 문서의 현재 회차 pending 단계만** 대상으로 본다. 예전엔 상태·회차를
  보지 않아 ① 반려 문서의 잔여 pending 단계 ② 재상신으로 회차가 올라간 뒤 남은 **이전 회차**
  pending 단계 때문에 이미 끝난 문서가 계속 '내 차례'·단계 탭에 잡혔다(탭 카운트도 동일 적용).
- 🐛→✅ **(2026-09 수정) agent별 필터(agent_R/P/E)가 검토자 단계를 놓치던 버그** — `agent_R`/`agent_P`/`agent_E`
  탭은 `s.agent === 'R'`처럼 정확히 그 이름의 pending step만 찾았는데, R/P/E는 담당자 합의 후
  검토자(RV/PV/EV)만 남는 순차 구간이 있다(§2 Case N/F/G). 담당자 step이 `approved`로 바뀌고
  검토자 step만 `pending`이면 `agent === 'R'` 매칭이 실패해 화면엔 분명 "RFG(R단계)"로 보이는
  문서가 `agent_R` 탭·탭 카운트에서 빠졌다(`agent_E`는 2026-08부터 검토자 지정이 필수라 사실상
  상시 발생). J/O는 대응하는 검토자 agent가 없어 원래부터 문제없음. `utils/approvalTable.ts`에
  `STAGE_AGENT_GROUPS`(`R:[R,RV]`/`P:[P,PV]`/`Q:[Q,QV]`(2026-12-28)/`J:[J]`/`O:[O]`/`E:[E,EV]`)와 이를 쓰는
  `hasActiveStageStep`/`getStagePendingEnteredAt`를 추가해, 필터·탭 카운트·단계별 필터 활성 시
  정렬(§3.2.1)이 모두 담당자·검토자를 같은 단계로 인식하도록 통일했다(`ApprovalPage.tsx`의
  `applyClientFilter`/`getTabCount`/`sortedDocs`). 테스트: `approvalTable.test.ts`
  `hasActiveStageStep`/`getStagePendingEnteredAt` describe 블록.
- ✅ **(2026-11-16) RFG 탭(`agent_R`)이 System R(RS)도 R 단계로 본다** — RS 는 R 단계 검증의 일부라(사용자 결정)
  `STAGE_AGENT_GROUPS.R` 에 `RS` 를 더했다(`['R','RV','RS']`). R(+RV) 합의 후 RS 만 pending 인(2구역에 머문) 문서가 RFG 탭·건수·
  정렬과 목록 다운로드 창의 팀 R 필터에서 빠지던 문제를 없앤다. 서버 변경 없음. 테스트: `approvalTable.test.ts`
  `hasActiveStageStep — RFG(agent_R) 탭은 System R(RS)도 R 단계로 본다`. System R 절 참조.
- ✅ **(2026-08) '내 차례'에 검토 항목 조건 OR 추가**: `hasMyPendingReviewItem` — 진행 중 + 현재 회차
  J 단계가 pending + **내가 검토자인 미확인 검토 항목이 1건 이상**이면 담당자가 아니어도 MY 에 뜬다.
  판정값은 목록 응답의 `my_pending_review_items`(개수)다. §10 참조.
- ✅ **(2026-08) MY 판정을 `utils/approvalTable.isMyDocument` 로 공용화** — 홈 '나의 의뢰 현황'이
  같은 판정을 쓴다(§11). 이때 **PL 분기를 pending 단계 기준으로 바꿨다**:
  | | 예전 | 지금 |
  |---|---|---|
  | PL | 작성자(이름) OR `designated_pl_loginid` OR PL step 존재 | 작성자(이름) OR **내가 담당인 현재 회차 pending 단계** |
  - **추가 후결자(RA)로 지정된 PL 이 잡힌다** — 예전엔 PL step 만 봐서 후결자로만 참여한 문서가 빠졌다.
  - **이미 합의를 마친 문서는 빠진다** — `designated_pl_loginid` 는 문서 필드라 합의 여부를 보지 않아
    끝난 문서가 계속 남아 있었다.
  - 그 대신 **반려·임시저장 문서에서 '내가 지정 PL' 이라는 이유만으로 뜨던 건은 빠진다**
    (`hasActivePendingStep` 이 `under_review` 만 본다). 반려는 별도 탭이 있고, 위 "MY 판정은 진행 중
    문서만" 원칙과도 일치한다. **내가 작성한 문서는 상태와 무관하게 계속 뜬다.**
- ✅ **(2026-08) `?filter=my` 쿼리 파라미터**로 진입하면 MY 탭이 열린 상태로 시작한다
  (홈 '나의 의뢰 현황'의 '전체 보기'가 이 경로로 온다). 새로고침·링크 공유에도 탭이 유지된다.

### 3.2.1 목록 정렬 (2026-07, `sortedDocs`)
우선순위: **컬럼 헤더 정렬(켜짐) > 양산일 정렬(켜짐) > 단계별 필터(진입 순서) > 기본(상신 오래된 순)**.
- **기본**: `submitted_at` 오름차순(오래된 상신 먼저). `submitted_at` 없는 draft는 `created_at` 대체.
- **단계별 필터(agent_R/P/J/O/E) 활성 시**: 기본을 대체 — 현재 회차의 해당 단계(담당자 또는 검토자, `getStagePendingEnteredAt` §3.2 참조) `pending` `ApprovalStep.created_at` 오름차순(그 단계로 먼저 넘어온 문서가 위).
- **양산일(`col_production_date`) 헤더 클릭 3단 토글**: 오름차순→내림차순→원래 상태. 미입력(`production_date` 없음) 행은 방향 무관 **항상 맨 아래**. 켜져 있으면 **필터 탭과 무관하게** 양산일 기준이 우선(단계별 필터의 진입 순서보다 앞섬).
- ✅ **(2026-08) 컬럼 헤더 정렬(`colSort`)** — 라인/목적/MAP 목적/요청일 헤더 클릭 3단 토글(오름차순→내림차순→해제).
  ✅ **(2026-12-17)** 도착일 헤더도 추가(`zoneArrived`, 값은 `getCurrentZoneArrivedAt`, 빈 값은 오름차순 맨 위·내림차순 맨 아래, §3.1).
  값은 `approvalTable.getDocDetailFields`/`getMapPurposeKey`/`getDocSubmittedDate`로 뽑아 한글 로캘(`localeCompare(..., 'ko')`)로
  비교한다. **양산일 정렬과는 배타적**이다 — 어느 한쪽을 클릭하면 다른 쪽은 꺼진다(`toggleColSort`/`toggleProdDateSort`가
  서로 상대 상태를 초기화). 켜져 있으면 양산일 정렬보다 우선.
- ✅ **(2026-08) 필터 바(라인/목적/MAP 목적/요청일)** — 정렬보다 앞서 `docs`에 적용된다(`filteredDocs`,
  §3.1). 정렬은 이 필터링된 결과 위에서 동작한다.
- 필터 탭(`filter`)을 바꾸면 양산일 정렬·컬럼 정렬만 자동으로 초기화된다(`useEffect([filter])`).
  ✅ **(2026-11-09)** 컬럼 필터(라인/목적/MAP 목적/요청일)는 **탭을 바꿔도 유지**된다 — 탭마다 다시 거는 번거로움을
  없애기 위해 초기화 대상에서 뺐다(분류 필터·검색어는 원래부터 유지). 페이지 안에서만 유지하며, 새로고침하거나
  다른 메뉴로 갔다 오면 초기화된다(저장소에 보관하지 않음). 해제는 필터 바의 '초기화' 버튼으로 한다.
- 모두 클라이언트 측 정렬·필터(`docs` → `filteredDocs` → `sortedDocs`), 백엔드/정렬 파라미터 변경 없음 — 필요한 필드
  (`submitted_at`/`created_at`/`production_date`/`detail_summary`/`approval_steps[].created_at`)는 이미 목록 응답에 포함
  (2026-09부터 `additional_notes` 자리를 `detail_summary`가 대신한다, §3.1.2).

### 3.3 현재 단계 표시 (`getDocTableRows`)

✅ **(2026-08) 병렬 합의 단계는 3행 2열 그리드로 개편**됐다. 그 이전 구간(PL·RFG·RV)과
반려 문서는 **기존 단일 행 표시 그대로**다. 문서 1건은 이제 **항상 표 1행**이며, 경로별 행 분리와
rowSpan 병합은 사라졌다(`getDocTableRows` 는 언제나 길이 1 배열을 반환한다).

#### 3.3.1 단일 행 (병렬 이전 · 반려 · 병렬 이전 중단) — 변경 없음
분기 우선순위 그대로다.
- **중단(pause)**: 병렬 이전이면 `PAUSE` 뱃지 + 멈춘 단계명(예: `PAUSE RFG`). 병렬 이후는 3.3.2 참조.
- **반려(rejected)**: 반려된 단계의 `라벨(이름)`(여러 단계면 ` / `, 없으면 `-`) + `rejected` 뱃지.
  반려 후에도 잔여 `pending` step 이 남기 때문에, 이 분기가 없으면 아래 분기가 그 잔여 단계를
  진행 중으로 오판한다(§6-8).
- **PL 검토 pending**: `검토(담당자명)`. 다중 PL 이면 아직 미합의한 담당자명을 ` / `로 연결.
- **R → RV 순차**: R 단계 pending 이면 `RFG(이름)`, R 합의 후 RV 가 남아도 **`RFG(검토자이름)`**.
  ✅ **(2026-08)** 검토자 단계에서 라벨이 `검토자(...)` 로 바뀌던 것을 없앴다 — 담당자든 검토자든
  같은 R 단계이므로 단계명을 유지한다(그리드의 PHPSI/MASK 규칙과 동일). 반려 표시에도 함께 적용된다.

#### 3.3.2 3행 2열 그리드 (병렬 합의 단계) — 2026-08 신설
`P/O/E/RA` 중 하나라도 현재 회차에 있으면 그리드로 그린다. 칸 배치는 **고정**이며
`StageCell[]`(길이 6, `GRID_SLOT_ORDER` 순서)로 내려온다. 렌더는 `components/StageGrid.tsx`.

```
후결자[뱃지]        PHPSI[뱃지]      ← 1열 1행은 고정 후결자(POST_APPROVER_LOGINID)
JOB[뱃지]           OVL[뱃지]
MASK[뱃지]          추가후결자[뱃지]  ← PL 이 상신 모달에서 지정한 후결자
```

- ✅ **(2026-12-28) QQQ(Q)는 칸을 따로 두지 않는다**(사용자 결정) — 6칸은 그대로이고 PHPSI 칸 한 줄에
  `PHPSI[뱃지] → QQQ[뱃지]` 로 이어서 보인다(`StageCell.next`). P 가 끝나기 전 Q 는 `대기중`, Q 없이 진행하는 회차는 `해당없음`이다.
- ✅ **(2026-09)** 칸 순서를 `GRID_SLOT_ORDER = ['RA_FIXED', 'P', 'J', 'O', 'E', 'RA_EXTRA']`로
  변경했다(1행: RFG 후결/PHPSI, 2행: JOB/OVL, 3행: MASK/추가후결자). 예전 순서는 `['P', 'RA_FIXED', 'J', 'E', 'O', 'RA_EXTRA']`(1행: PHPSI/RFG 후결, 2행: JOB/MASK, 3행: OVL/추가후결자)였다.
- ✅ **(2026-09) 단계명이 뱃지 왼쪽**에 온다("PHPSI 대기중"). 예전에는 뱃지가 왼쪽이었다("대기중 PHPSI").
  뱃지 폭은 CSS 로 고정하지만 단계명 길이가 제각각이라 뱃지 열까지 완전히 세로 정렬되지는 않는다.
- **뱃지 4종** — `해당없음`(경로 밖) / `대기중`(미선점) / `검토중`(진행 중) / `완료`.
  색은 기존 상태뱃지 클래스를 재사용하고 `해당없음`만 `.badge-na` 를 새로 뒀다.
- **경로에 없는 단계도 칸이 사라지지 않고 `해당없음`으로 남는다** — 이 개편의 핵심이다.
  판정은 "현재 회차에 그 단계 step 이 있는가"다(그리드는 병렬 진입 후에만 그려지므로
  이 시점엔 해당 문서의 단계가 모두 생성돼 있다).
  - plel 없는 문서 → MASK 가 `해당없음`
  - 추가 후결자 미지정 → 추가후결자가 `해당없음`
  - Only MAP → PHPSI·QQQ·JOB·OVL·MASK 가 모두 `해당없음`(후결자만 진행)
  - MAP 삭제 → MASK·추가후결자가 `해당없음`
- **고정/추가 후결자 분리**는 목록 응답의 `post_approver_fixed_loginid` 로 한다
  (RA step 의 `assignee_loginid` 와 비교). 설정이 비어 있으면 전부 추가 후결자로 본다.
- ✅ **(2026-08) 고정 후결자 칸의 라벨은 `후결자` 가 아니라 `RFG`** 다 — 고정 후결자는 `.env`
  `POST_APPROVER_LOGINID` 로 지정하는 **RFG 팀 1명**이기 때문이다(Case N). 일반 경로 그리드에는
  RFG 담당자 칸이 따로 없어 이름이 겹치지 않는다. 추가 후결자 칸은 `추가후결자` 그대로다.
  ✅ **(2026-09) 라벨을 `RFG`에서 `RFG 후결`로 변경**했다 — 실제 RFG(R) 단계와 라벨이 완전히
  같아 **1열 1행의 `RFG` 가 문서 유형에 따라 다른 사람(일반·Only MAP 경로는 고정 후결자, MAP 삭제
  경로는 R 담당자)을 가리키는 혼동**이 있었다(두 경로가 동시에 나타날 수 없어 화면 자체는 문제
  없었지만 라벨만으로는 구분되지 않았다). 이제 일반·Only MAP 경로는 `RFG 후결`, MAP 삭제 경로는
  (아래 예외대로) 실제 R 단계라 `RFG` 그대로라 라벨로도 구분된다. 메일 결재 경로 카드의 고정
  후결자 라벨(`mailer.POST_APPROVER_FIXED_LABEL`)도 `R` → `RFG 후결`로 함께 변경했다
  (`docs/MAIL.md` §"후결자 행 라벨 분리" 참조).
- **MAP 삭제 예외**: 이 경로는 후결자를 아예 만들지 않고 대신 R 이 P·J·O 와 동시에 도는
  병렬 구성원이라, 비는 **1열 1행(고정 후결자 자리)에 `RFG` 를 넣는다**.
  ⚠️ 이 칸만 검토자(RV)를 지정해도 **담당자 이름을 그대로 유지**한다(아래 이름 규칙의 유일한 예외).

**이름 표시 규칙**
| 상태 | 이름 |
|------|------|
| `해당없음` / `대기중` / `완료` | **표시하지 않음** |
| `검토중` (담당자 단계) | `단계명(담당자명)`. 단 **JOB·OVL 은 표시하지 않는다**(검토중 방식이라 진행 중 이름을 감추는 기존 비대칭 규칙 유지) |
| `검토중` (담당자 합의 후 검토자 대기) | **단계명은 그대로 두고 이름만 미합의 검토자로** 교체 — `PHPSI(최민수 / 정검토)`. '검토자' 라는 라벨로 바뀌지 않는다 |
| 여러 명 중 일부만 합의 | **미합의자만** 표시 |

> ⚠️ **완료 단계의 결재자 이름은 목록에서 보이지 않는다.** 예전에는 완료 시 참여자 전원의
> `라벨(이름)`을 나열했지만, 지금은 `완료` 뱃지만 남는다(§3.3 이름 규칙). 누가 결재했는지는
> 상세 모달 '결재 경로' 탭에서 확인한다. JOB·OVL 은 진행 중 숨김 + 완료 시 숨김이 겹쳐
> **목록에서 이름이 한 번도 표시되지 않는다.**

> ⚠️ **후결자(RA)는 `대기중` 을 거치지 않는다.** J·O·E·P 는 검토중(claim) 방식이라 선점 전에
> 담당자가 없지만, 후결자는 단계 생성 시점에 이미 assignee 가 확정돼 있어 병렬 진입 직후부터
> `검토중` 이다(현행 동작과 동일). `대기중` 은 '담당자 미배정'이라는 뜻으로만 쓴다.

**중단(PAUSE) 표시**
- **확정(`status == 'pause'`)**: 6칸을 **전부 `PAUSE` 뱃지로 덮고 이름을 지운다**(해당없음 칸 포함).
- **요청중(확정 전)**: 뱃지는 원래 상태 그대로 두고, `pause_request.target_step_ids` 에 걸린
  **해당 단계 칸에만** `⏸ 중단 요청중` 칩을 붙인다(예전에는 행 맨 앞에 문서당 1개였다).

> **폐기**: 경로2 상태점(`StageDots`, `.dot-ind`)은 6칸 뱃지가 같은 일을 하므로 삭제했다.

### 3.4 상태 배지
- **단일 행**(병렬 이전·반려·중단): pending step 에 `assignee_loginid`가 없으면 `unassigned`(라벨: 대기중),
  있으면 `under_review`(검토중). `StatusBadge` 가 렌더한다.
- **그리드 행**: 대표 뱃지가 없고 **6칸이 각자 뱃지를 갖는다**(§3.3.2). `StageGrid` 가 렌더한다.
- PV/EV(검토자)는 지정 즉시 assignee 가 확정되므로 pending 이면 항상 검토중이다.
  단 **EV 가 `skip`이면 '건너뜀' 회색 배지**로 표시된다(`PagedDetailView.stepToInfo` 의 `skipped`) —
  EV가 P/PV와 동일한 전원 합의(AND)로 바뀐 뒤로는 새로 생기지 않고, 그 이전(OR 시절) 문서에만 남은 이력이다.

### 3.5 완료 예정일

✅ **(2026-08) '현재 단계 완료예정' 컬럼 삭제.** 결재현황·홈 목록에서 **단계별 기한을 더 이상
표시하지 않고**, **'최종 완료예정' 한 칸만** 남긴다. 상세 모달 '결재 경로' 탭의 `완료예정: MM/DD`
표기도 함께 제거했다(검토자 표시 구조는 그대로).
- 컬럼 단위 삭제라 **PL·RFG 단계 행에서도 날짜가 사라진다**(행별로 남길 수 없음).
- 함께 정리된 것: `getDueDateDisplay()`, `DocTableRow.dueDate`, `.due-date-*` CSS,
  i18n `col_current_stage_completion`·`due_date_undecided`·`col_due_date`.
- **`ApprovalStep.due_date` 자체는 남는다** — 아래 최종 완료예정 계산에 계속 쓰이고 백엔드도 무변경이다.

**최종 완료예정**(`getFinalCompletionDate`): 병렬 진입 후 max(path0End, path1End, path2End, path3End).
그 전에는 `-`, 반려 문서도 `-`, 중단 문서는 `중단`(회색).
- path0End = max(R.due, RV.due) — MAP 삭제 에서 R 이 병렬 구성원인 경우를 위한 후보.
- path1End = **P.due**.
- path2End = **max(J.due, O.due, E.due)**.
- path3End = max(RA.due).

### 3.6 상세 모달 + 액션 (행 클릭 → 모달)
상세 모달은 `size="xl"` (max-width 1400px)을 사용한다 (2026-06 확대).
페이지(탭) 순서(MASTER 기준): 의뢰 상세 · MAP 정보 · J-ayer 정보 · O-ayer 정보 · **XXXXXX**(2026-10-28, 상신 시점 XXXXXX 스냅샷 —
조회 전용, 회차 이력·export 지원, 상세는 `docs/REQUEST.md` "상세 모달 'XXXXXX' 페이지" 절) · 뼈찜 정보 · 기타 · 결재 경로.
XXXXXX 탭에는 하위 탭 **'정규'**(2026-12-28, P팀이 J-ayer ↔ XXXXXX 를 매칭)가 있다 — 문서 끝 "XXXXXX '정규' 매칭" 절.
모달 footer는 **본인이 처리 가능한 pending step**을 찾아 버튼을 조건부 렌더한다.

| 액션 | 버튼 노출 조건(프론트) | 호출 API |
|------|----------------------|----------|
| 합의 / 반려 (R·RV·P·PV·Q·QV·J·O·E·EV·RA) | `canUserAgree`가 참 | `approveStep` / `rejectStep` |
| **MASTER 대신 합의 / 반려 (2026-11-11)** | MASTER(투어 제외)가 [합의]/[반려] 클릭 → **'대신 합의할 팀 선택' / '대신 반려할 팀 선택' 창**. 후보 = 현재 회차 대기 단계 전부(PL·SA 포함, RV/PV/EV 는 담당자 합의 후 — `getMasterActCandidates`). 한 팀 선택(팀 이름·담당자·구역·회차) + 같은 창의 코멘트(합의 이유/반려 사유, 선택). P·E 를 고르면 창 안에서 검토자 지정(E 는 기존 검토자 없으면 필수 — 하단 검토자 UI 는 MASTER 에게 숨김). 고른 단계의 API(PL→peer, SA→sales, 그 외→step)를 `step_id` 와 함께 호출, 토스트 `{팀} ({담당자}) 대신 합의/반려했습니다`. **예전엔 첫 대기 단계 하나에 고정**돼 다른 팀을 대신하려면 앞 단계부터 처리해야 했고, 서버도 다중 PL·SA·PV·EV·RA 에서 첫 단계를 골랐다. 서버의 `step_id` 는 기존 조회 조건(현재 회차·대기·agent, 일반 사용자는 본인 담당)에 id 조건만 더하므로 권한 규칙은 그대로다. i18n `approval.master_act_*`, 테스트 `MasterActOnBehalfStepIdTest` 8건. **처리자 표시(2026-11-12)**: 대신 처리한 단계는 결재 경로 탭·메일에 **처리한 MASTER 이름**이 담당자 자리에 나온다(`acted_by`, 위 Case K '실제 처리자' 참고). 2026-11-11 의 코멘트 앞 `[MASTER … 대신 처리]` 표시는 제거 | `openMasterAct` → `handleConfirmAction`(`masterPick`) |
| PL 합의 / 반려 / **수정 후 상신** | PL 검토 단계 + 본인 | `peerApprove` / `peerReject` / `/request`로 이동(peerSubmit) |
| 담당자 지정 (R) | `canUserAssign`가 참 | `assignStep` |
| 검토중 (J·O·E·P, 2026-07 P 포함) | `canUserClaim`가 참 | `claimStep` |
| 검토중 취소 (J·O·E·P, 2026-08) | `canUserUnclaim`가 참(선점자 본인/MASTER) | `unclaimStep` |
| 검토자 선택 후 합의 (P·E, 2026-07, 다중) | `canUserPickReviewers`가 참(=`canUserAgree`와 동일 조건) — 별도 액션 없이 `approveStep`에 `reviewer_loginids` 동봉 | `approveStep`(agent P/E) |
| 결재 경로 변경 (2026-10) | 작성자(`requester_loginid`)/MASTER + under_review + 확인 대기 요청 없음 | `changeRoute` (`RouteChangeModal`) |
| 후결자 추가/제거 (2026-07) | 작성자/MASTER + under_review + 병렬 진입 후 | `addPostApprover` / `removePostApprover` |
| 철회 | `can_withdraw` + 철회 요청중이 아닐 때(목록·상세 공통, 2026-11-09 목록도 적용) (draft / under_review / rejected(2026-11) / MASTER 는 전부) | 사유 입력 모달 → `withdraw`(진행 중·반려면 철회 요청, 그 외 즉시 삭제. 진행 중인데 관여 팀 0팀이면 즉시 삭제 — 창에 안내, 2026-11-22) |
| 철회 확인 / 거부 | 확인 대상 단계(현재 구역 + 이전 회차 도달 구역)를 확인할 수 있는 담당자/팀+MASTER (요청중, 2026-10 이전 회차 구역 포함). **(2026-11-11) MASTER 는 [철회 확인] 시 '대신 확인할 팀 선택' 창**(Case J) | `confirmWithdraw`(MASTER 는 `stepId` 동봉) / `rejectWithdraw` |
| 철회 요청 취소 | 철회 요청자 본인/MASTER (요청중). **(2026-11-09) 목록 행에도 노출** — 요청중이면 목록의 [철회] 대신 [철회 요청 취소]가 보인다(MASTER 포함, 상세 모달과 동일 기준). 예전엔 목록에 [철회]가 남아 눌러도 400(이미 진행 중인 철회 요청)이었다 | `cancelWithdraw` (목록: `handleCancelWithdrawFromList`, 상세: `handleCancelWithdraw`) |
| 수정 후 재상신 | rejected/draft + 철회 요청중이 아닐 때(2026-11) | `/request`로 이동(editDocId) |
| 중단 요청 | 작성자·under_review (`can_request_pause`) | 사유 입력 모달 → `requestPause` |
| 중단 확인 | 현재 pending 단계 담당자/팀+MASTER (요청중). **(2026-11-11) MASTER 는 '대신 확인할 팀 선택' 창**(Case J 참고) | `confirmPause`(MASTER 는 `stepId` 동봉) |
| 중단 요청 취소 | 작성자 (요청중) | `cancelPause` |
| 재개 | 작성자·pause (`can_resume`) | `/request`로 이동(editDocId) → `resume` |

처리 중 `processing`으로 버튼 비활성화(더블클릭 방지), 결과는 토스트로 안내, 실패 시 `common.process_error`.

### 3.6.1 사유 입력 창 '내 문구' (2026-12-21)

자주 쓰는 사유 문장을 **사용자별로** 저장해 두고 드롭다운에서 골라 넣는 기능. 팀·전체 공유는 없다(사용자 결정).

- **붙는 곳 4개** — 모두 `ApprovalPage.tsx`(홈 '나의 의뢰 현황'도 같은 창을 쓴다):
  합의 의견 창(`agree`) · 반려 의견 창(`reject`) — PL·SA·R·RV·P·PV·J·O·E·EV·RA·PA·MASTER 대신 처리 모두 같은 창,
  중단 요청 창(`pause`), 철회 창(`withdraw`, 임시저장 문서 철회처럼 사유 칸이 없으면 없음).
  **위치마다 목록이 따로**다(합의 창에는 합의 문구만, 반려 창에는 반려 문구만).
- **화면**: 사유 칸 바로 위에 `📝 내 문구 (개수) ▾` 드롭다운과 `＋ 지금 문구 저장` 버튼.
  - 저장 = 지금 칸의 글(앞뒤 공백 제거)을 그대로 저장. 이름은 받지 않고 문구 자체가 목록에 보인다. 칸이 비었거나,
    같은 문구가 이미 있거나, 20개가 찼거나, 500자를 넘으면 버튼이 꺼지고 옆에 이유가 보인다(빈 칸은 툴팁).
  - 선택 = 칸이 비어 있으면 그대로 넣고, 글이 있으면 **줄을 바꿔 뒤에 이어 붙인다**(덮어쓰지 않음, `appendPhrase`).
  - 삭제 = 드롭다운 각 문구 옆 🗑 → 그 줄이 '이 문구를 삭제할까요? [삭제][취소]'로 바뀌어 한 번 확인. 수정 기능은 없다(지우고 다시 저장).
  - 미리보기·변수 자동 채움 없음(사용자 결정). 목록은 저장한 순서(id 순).
  - 불러오기 상태: loading / error(다시 시도) / empty 를 드롭다운 안에서 보인다. 둘러보기(`embed=tour`)에서는 숨기고 API 를 부르지 않는다.
  - 모달 본문이 스크롤 영역이라 드롭다운은 화면 기준(`position: fixed`, z-index 3100 — 최상위 모달 3000 위)으로 띄우고,
    바깥 클릭·Esc·스크롤·창 크기 변경 시 닫는다.
- **결재 데이터는 바뀌지 않는다**: 문구는 칸에 글자를 넣는 도구일 뿐이고, 합의·반려·중단·철회 API 와 저장 값
  (`ApprovalStep.comment`, `PauseRequest`/`WithdrawRequest` 사유)은 종전 그대로다.
- **데이터/API**: 모델 `CommentPhrase`(user, context ∈ agree/reject/pause/withdraw, text, created_at, 마이그레이션 `0074_commentphrase`).
  `GET /api/comment-phrases/?context=…`(본인 것만, 모르는 context 400) · `POST`(`{context, text}`, 소유자는 서버가 정함) ·
  `DELETE /api/comment-phrases/{id}/`(남의 것 404). 수정(PATCH/PUT) 없음.
  제한: 위치별 1인당 20개(`MAX_PER_CONTEXT`), 문구 500자(`TEXT_MAX_LENGTH`), 같은 위치 안 중복 불가 — 프론트
  `COMMENT_PHRASE_MAX`/`COMMENT_PHRASE_TEXT_MAX` 와 함께 맞춘다.
- **코드**: `components/CommentPhrasePicker.tsx`(+ `.test.tsx`), `api/client.ts` `commentPhrasesAPI`, i18n `approval.phrase_*`,
  백엔드 `CommentPhraseViewSet`·`CommentPhraseSerializer`, 테스트 `CommentPhraseApiTest` 9건.

### 3.7 결재 가능 판정 (`ApprovalFlow.tsx`)
- `canUserAgree`: MASTER 항상 / PL은 자기 PL단계 assignee일 때 / 나머지(R·RV·P·PV·J·O·E·EV·RA)는 assignee 본인(R은 지정, J·O·E·P는 검토중 선점, RV·PV·EV·RA는 지정으로 배정됨).
  단, RV/PV/EV는 각각 담당자(R/P/E) 합의 후에만 실제 처리 가능(프론트는 `ApprovalPage.tsx` 호출부에서 `mainStepApproved` 게이트로 actable 대상에서 제외).
- `canUserAssign`: **R 전용**(2026-07, P 제외) — 같은 팀 + pending + 담당자 미지정일 때. PL·J·O·E·P는 지정 불가.
- `canUserClaim`: **J·O·E·P 전용**(2026-07 P 추가) — 같은 팀 + pending + 미배정일 때 '검토중'으로 선점 가능.
- `canUserPickReviewers`(2026-07 신설, `REVIEW_AGENT_OF`에 agent가 있을 때만): **P·E 전용** — 조건이 `canUserAgree`와
  동일하다(별도 지정 권한이 아니라 "이 단계에 합의할 수 있는 사람이면 그 합의 요청에 검토자를 함께 실을 수 있다"는
  UI 노출 조건일 뿐). `ApprovalPage.tsx`는 `actableStep`이 P/E일 때만 검토자 검색 칸을 렌더한다.

---

## 4. API 엔드포인트 (모두 `POST /documents/{id}/...`)

| 액션 | URL | 핵심 payload |
|------|-----|------|
| 상신 | `submit/` | **`designated_pl_loginids`(배열, 2026-07)** — 단일 `designated_pl_loginid` 도 호환(`_resolve_designated_pls`) |
| 재상신 | `resubmit/` | 상신과 동일(배열 우선 + 단일 호환) |
| 상신 전 중복 확인 (2026-11-04) | **`GET /documents/duplicate-check/`**(목록 경로, `{id}` 없음) | 쿼리 `line`·`partid_selection`·`process_id`·`request_purpose`·`exclude_id` → `{duplicate: null \| {id, title, status, requester_name, can_open}}`. 아래 "중복 상신 차단" 절 |
| 결재 경로 미리보기 (2026-12-10) | **`POST /documents/route-preview/`**(목록 경로, 저장 안 함) | 본문 `detail`(의뢰 상세 — `request_purpose`·`other_purpose`·`map_type`·`ea_change`·`ea_value`·`only_prodc` 만 쓰임)·`jayerRows`(`st`·`pp`)·`post_approver_count` → `{zones: [[agent,…],…]}`. 규칙은 `RequestDocument.preview_route_zones()` — `pause_zones()` 구역 순서 + SA(`requires_sales_agreer`)·R/RS 생략(`skip_r_stage`)·J 생략(`skip_j_stage`)·E(`has_ppid_plel`)·RA(`POST_APPROVER_LOGINID` 설정)·PA(지정 수 또는 `requires_post_approver`). 검토자 변형(RV·PV·EV)과 마스터 DB 대조가 필요한 J/O '자동 미진행' 생략·재상신 회차 생략(R 생략·O 재합의 생략)은 **반영하지 않는다**. 의뢰서 화면 도우미 포피바라가 쓴다(`docs/REQUEST.md` 2026-12-10 절) |
| 철회 | `withdraw/` | `reason`(진행 중 문서는 필수) |
| 철회 확인 | `confirm-withdraw/` | `agent`, `step_id`(선택, 2026-11-11 — 주면 그 단계를 확인) |
| 철회 거부 | `reject-withdraw/` | - |
| 철회 요청 취소 | `cancel-withdraw/` | - |
| 철회 이력 조회 (2026-11-22, MASTER 전용) | `GET /api/withdraw-snapshots/` | `search`, `ordering`(`deleted_at`·`submitted_at`) |
| 합의 | `approve-step/` | `agent`, `comment`, `approver_name`, (P/E만) `reviewer_loginids`(배열, 담당자 합의와 검토자 지정을 한 번에 처리 — P는 선택, **E는 필수(2026-08, 비어 있으면 400)**) · **(2026-11-11)** `step_id`(선택 — 주면 그 단계를 처리, MASTER 대신 합의·반려용) |
| 반려 | `reject-step/` | `agent`, `comment` · **(2026-11-11)** `step_id`(선택 — 주면 그 단계를 처리, MASTER 대신 합의·반려용) |
| System R 수동 합의/반려 (2026-11-13) | `approve-step/` · `reject-step/` | `agent='RS'`, `comment` — **MASTER 만**(담당자가 없어 그 외 403). 아래 "System R" 절 |
| 담당자 지정 (R) | `assign-step/` | `agent`, `assignee_loginid`, `assignee_name` |
| 검토중 선점 (J·O·E·P) | `claim-step/` | `agent` |
| 검토중 취소 (J·O·E·P, 2026-08) | `unclaim-step/` | `agent` |
| 중단 요청 | `request-pause/` | `reason`(필수) |
| 중단 확인 | `confirm-pause/` | `agent`, `step_id`(선택, 2026-11-11 — 주면 그 단계를 확인) |
| 중단 거부 (2026-08) | `reject-pause/` | - |
| 재개 | `resume/` | - (pause → under_review) |
| 중단 요청 취소 | `cancel-pause/` | - |
| PL 합의/반려/수정후상신 | `peer-approve/` `peer-reject/` `peer-submit/` | `comment` (peer-approve·peer-reject 는 · **(2026-11-11)** `step_id`(선택 — 주면 그 단계를 처리, MASTER 대신 합의·반려용)) |
| 결재 경로 변경 (2026-10) | `change-route/` | `designated_pl_loginids`·`sales_agreer_loginids`·`sales_agreer_none_reason`·`post_approver_loginids`·`notifiers` (실린 항목만, 의뢰자/MASTER) |
| 후결자 추가 (2026-07) | `add-post-approver/` | `loginid` |
| 후결자 제거 (2026-07) | `remove-post-approver/` | `loginid` |
| MASK 검토자(EV) 추가 (2026-09) | `add-ev-reviewer/` | `loginid` — TE_E 팀원/MASTER, E 담당자 합의 후 |
| MASK 검토자(EV) 제거 (2026-09) | `remove-ev-reviewer/` | `loginid` — TE_E 팀원/MASTER, pending인 EV만, 최소 1명 유지 |
| XXXXXX '정규' 매칭 저장 (2026-12-28) | `extra-match/` | `picks`(`{J-ayer 행 key: XXXXXX 행 key 또는 ''}` — 바꾼 행만, `''`=대상 없음) — P 최종 합의 전 TE_P·TE_Q 누구나, 그 뒤 MASTER 만 |
| Validation System 변경 (2026-08) | `validation-system/` | `value`(`'YES'`/`'NO'`) — 상신자 본인 또는 MASTER, `under_review`/`pause` 에서만, E 단계 완료 전까지. 메일 없음(2026-09) |
| Partial Shot 변경 (2026-09, 2026-11-30 잠금 폐지) | `partial-shot/` | `value`(`'O'`/`'X'`) — 상신자 본인·공유 그룹 멤버 또는 MASTER, `under_review`/`pause` 에서만. O 합의 이력 잠금(2026-11-05)은 폐지. `under_review` 에서 이번 회차 **합의한 O** 가 있으면 O 를 대기중으로 되돌리고 O팀 도착 메일(`stage_arrival`), 응답 `{message, o_reset: true}`. 그 외 메일 없음 |
| 이력 바로 등록 (MASTER 전용) | `direct-approve/` | `submitted_at`, `approved_at` — 결재선을 만들지 않고 `draft → approved` |
| 검토 항목 추가 (2026-08) | `review-item-add/` | `title` |
| 검토 항목 제목 수정 (2026-08) | `review-item-rename/` | `item_id`, `title` |
| 검토 항목 삭제 (2026-08) | `review-item-delete/` | `item_id` |
| 항목 검토자 지정 (2026-08) | `review-item-reviewer-add/` | `item_id`, `loginid` |
| 항목 검토자 해제 (2026-08) | `review-item-reviewer-remove/` | `item_id`, `loginid` |
| 항목 확인/확인취소 (2026-08) | `review-item-confirm/` | `item_id`, `confirmed` |
| 삭제 | DELETE `documents/{id}/` | approved는 MASTER만 |

---

## 4.1 결재 알림 메일 (DXHUB) — 2026-06 추가

각 전이 시점에 해당 단계 권한자·작성자·결재 참여자·통보처에게 알림 메일을 보낸다.
(**나만의 그룹은 반려 메일 외에는 메일 발송 대상 기준이 아니다** — 그룹은 통보처 일괄 추가와 의뢰서 공유에 쓰이며,
(2026-10-27) 공유 그룹 멤버는 의뢰자 대신 재상신할 수 있어 **반려 메일**만 함께 받는다. §9·`docs/MAIL.md` §3.1 참조.)
적재(enqueue)는 결재 트랜잭션 안에서 수행되고, 커밋 직후 즉시 1회 발송(거의 실시간)하며,
실패분은 백그라운드 큐(`MailNotification` + APScheduler `process_mail_queue`, 1분 주기)가
최대 5회 재시도한다(하이브리드).

| 전이(액션) | 메일 이벤트 | 수신자 |
|-----------|-----------|--------|
| `submit`/`resubmit` | stage_arrival(PL) | 지정 PL **전원**(각 PL step별 발송, 제목에 `[이름님]`, 2026-07 추가) |
| `peer_approve`/`peer_submit` | stage_arrival(R) | R 담당자 지정 시 그 1명, **미지정 시 TE_R 팀 전원**(고정 주소 폴백은 2026-08 폐지 — `docs/MAIL.md` §3) |
| `approve_step`(R) | stage_arrival(P·**J**·O·E) | 미배정 시 **P·J·O·E 모두 팀 전원**. **(2026-08)** J 도착 메일이 P 완료 시점에서 이 시점으로 앞당겨졌고, 수신자도 고정 주소 1곳 → TE_J 팀 전원으로 바뀌었다 |
| `approve_step`(P/E 합의 시 `reviewer_loginids` 동봉, 2026-07) | stage_arrival(PV/EV) | 지정된 검토자 **각 1명**(담당자 합의와 같은 요청에서 즉시 개인화 메일 발송) |
| `approve_step`(J·O·E[+검토자 전원]·RA[전원] 모두 합의) | approved | **현재(최종) 회차 결재 경로에 참여했던 전원 + 작성자 + 문서 공유 그룹 멤버**(중복 제거, 작성자·공유 그룹은 2026-11-10 추가). 2026-07부터 '작성자 그룹 멤버' 방식에서 변경 — `mailer.resolve_approved_recipients` |
| `reject_step` (R·RV·P·PV·O·E·EV·J·RA 반려) | rejected | 작성자 + 현재 회차 기합의자 전원 + **아직 합의를 마치지 않은 결재선 단계의 담당 팀 전원**(반려자 본인 제외, 2026-07 개편 — `docs/MAIL.md` §3.1) |
| `peer_reject`(PL 반려) | rejected | 작성자 + 현재 회차 기합의자 전원 + 같은 회차 미합의(pending) 나머지 지정 PL(2026-07 추가) |
| `submit`/`resubmit` | notify_submitted | **통보처 전원**(`detail.notifiers`) + '상신 받기' TE_P + **작성자 + 문서 공유 그룹 멤버**(2026-11-10, 겹치면 1번만 — `docs/MAIL.md`) |
| `approve_step`(최종 승인) | notify_approved | **통보처 전원**(`detail.notifiers`) + **작성자 + 문서 공유 그룹 멤버**(2026-11-10, 겹치면 1번만) |

> **통보처(Notifier)**: 결재 권한 없이 **상신·결재완료** 시점에만 메일을 받는 인원. 최초 상신 모달에서 다중 지정하며 `detail.notifiers=[{loginid,name}]`에 저장(이메일은 발송 시점 조회). 결재 경로에는 포함되지 않으며, 상세 '결재 경로' 탭에서 **의뢰자 바로 다음**에 '통보처' 행으로 표시된다(2026-07 위치 이동). 표시 시 이름 옆에 이메일도 보이며, 통보처 이메일은 `RequestDocumentSerializer.notifier_mails`(loginid→mail)로 내려온다.

> **결재 경로 이메일 표시(2026-07)**: '결재 경로' 탭의 의뢰자·결재자·통보처는 **이름 옆에 이메일**을 함께 표시한다. 의뢰자=`requester_email`, 결재자=`ApprovalStepSerializer.assignee_mail`, 통보처=`notifier_mails`. (모델 변경·마이그레이션 없음)

> 상세 규칙·환경변수·검증 방법은 `docs/MAIL.md` 참조.

## 5. 안정성 / 동시성 (2026-06 현황)

- ✅ 상태전이 액션(submit/resubmit/withdraw/approve_step/reject_step/peer_*)은
  `transaction.atomic`으로 묶여 부분 저장(문서만 전이되고 step 누락)이 방지된다.
- ✅ approve_step/reject_step은 문서 행 `select_for_update` 락으로 동시 합의 lost-update를 방지한다.
- ✅ 프론트는 `processing`/`submitting`으로 더블클릭을 막는다.

---

## 6. ⚠️ 의도 확인이 필요한 / 알려진 취약점

검증·확인 대상(현재 구현이 의도와 맞는지 사용자 확인 필요):

1. ✅ **(2026-06 해결) 일반 단계(R·P·J·O·E) 합의/반려 + 담당자지정 + 철회 백엔드 인가 추가**
   — `approve_step`/`reject_step`(`_can_act_on_step`), `assign_step`(`_can_assign_step`),
   `withdraw`(`_can_withdraw`)에 서버측 인가를 추가해 API 직접 호출 우회를 차단했다.
   규칙은 프론트 `canUserAgree`/`canUserAssign`과 1:1 일치(철회는 Case J 규칙).

   ✅ **(2026-06 추가) 문서 수정(`update`/PATCH) 인가 + `requester` FK 설정** (`doc_permissions.can_edit`)
   — 그동안 `PATCH /documents/{id}/` 가 로그인만 하면 누구나 어떤 상태의 문서든 덮어쓸 수 있었다.
   상태별 인가를 추가: draft=작성자 / rejected=철회범위(의뢰자·지정PL·의뢰자 그룹멤버) /
   under_review=PL 검토 pending 시 지정 PL / approved=MASTER. 실패 시 403.
   또한 `perform_create` 에서 `requester=request.user` 를 설정한다 — 그 전엔 `requester` FK 가
   항상 null 이라 철회·`change_designee`·승인 알림 메일의 "의뢰자/그룹" 판정이 동작하지 않았다.
   (레거시 null 문서는 의뢰자 이메일로 보조 판별.)

   ✅ **(2026-06) 프론트 수정/철회 버튼**: 시리얼라이저가 요청자 기준 `can_edit`/`can_withdraw`
   플래그를 내려주고, `ApprovalPage` 가 그 플래그로 버튼을 노출한다(그룹 멤버 포함 정확 노출,
   권한 없는 사용자 헛클릭 403 제거).
2. ✅ **(2026-07 해결) J·O·E 검토중(claim) 방식 전환** — 지정하기 없이 담당 팀원이 '검토중'으로 선점(취소 불가) 후 그 담당자만 합의/반려. 먼저 누른 1명으로 담당이 확정된다.
3. **`_validate_bb_mapping`이 JSON 파싱 실패 시 통과 처리** — 손상된 데이터가 검증을 우회.
4. **`additional_notes`가 JSONField가 아닌 TextField** — 깨진 JSON 저장 시 `get_detail()`이
   조용히 `{}` 반환(silent 유실 가능).
5. ✅ **(2026-08 해결) 최종 완료예정 path1 추정치가 달력일 +4**(영업일 아님) — J 병렬 분리로 J 의
   실제 `due_date` 가 R 합의 시점부터 존재하게 되어 추정 로직 자체를 삭제했다(§3.5).
6. **하드코딩 한국어 다수**(규칙 G 위반): '지정자가 변경되었습니다.'(`:435`),
   '의뢰서가 삭제되었습니다.'(`:488`) 등 — i18n 이관 필요.
7. ✅ **(2026-07 해결) P·E 검토중(claim) 전환 + 다중 검토자(PV/EV)** — P·E도 지정하기 대신 검토중 방식으로 바꾸고,
   담당자 합의(`approve-step/`)에 `reviewer_loginids`를 함께 실어 보내면 그 요청 한 번으로 검토자를 여러 명
   지정할 수 있게 했다(R 담당자 지정이 담당자+검토자를 한 번에 받는 것과 동일한 UX — 별도 지정 API 없음).
   완료 판정은 `_stage_reviewers_complete` 가 하며 **E/EV·P/PV 모두 AND(전원 합의)** 다
   (한때 E/EV 만 OR(1명)이던 시기가 있었다 — §7 "EV OR 합의" 항목과 그 뒤 "EV AND 로 재전환" 항목 참고).
   검토자 없으면 기존과 동일하게 담당자 합의만으로 완료.
   ⚠️ **검토자 지정 변경/취소 기능은 범위 밖** — 한 번 지정된 검토자는 API로 제거할 수 없다(후속 작업으로 보류).
   ⚠️ **R과의 차이**: R의 검토자(RV)는 "지정한 그 사람"만 지정할 수 있지만(assign_step 자체가 R 담당자
   지정 화면에서만 노출), P/E는 검토중 방식이라 **선점 후엔 같은 팀 누구나** 합의 가능하므로 검토자 지정도
   담당자 본인이 아닌 같은 팀 다른 사람이 대신 할 수 있다(`_can_act_on_step` 조건과 동일).
8. ✅ **(2026-08 해결) 반려된 문서의 잔여 pending 단계가 '진행 중'으로 취급되던 문제**
   — 반려는 문서 `status`만 `rejected`로 바꾸고 잔여 `pending` step 은 이력으로 남기는데,
   프론트·백엔드 여러 곳이 **문서 상태를 확인하지 않고 "pending step 이 있으면 진행 중"** 으로만
   판단하고 있었다. 재상신 시 남는 **이전 회차** pending step 도 같은 문제를 일으켰다.
   - **백엔드(`_blocked_progress_response`)**: `approve_step`·`reject_step`·`assign_step`·`claim_step`
     이 `pause` 만 막고 `rejected` 는 통과시켰고, `peer_approve`·`peer_reject`·`peer_submit` 은
     상태 가드가 아예 없었다. 이제 **`under_review` 인 문서만** 결재를 진행할 수 있다.
     이로써 아래 두 **상태 되살아남(부활)** 이 차단된다.
     - 병렬 단계에서 O/E 가 반려한 뒤 잔여 P·PV 단계를 합의하면 `approve_step` 의
       `new_status = 'under_review'` 가 문서를 `rejected → under_review` 로 되돌리고
       `_advance_after_p_review` 가 J 단계까지 새로 만들었다 → 결국 반려가 무효화됐다.
     - 다중 PL 중 1명이 반려한 뒤 다른 PL 이 합의하면 `_advance_after_pl` 의 무조건
       `status = 'under_review'` 저장으로 문서가 되살아나는데, `_all_pl_approved` 는 반려자
       때문에 False 라 **R 도 생성되지 않아** 진행도 재상신(`status != 'rejected'`)도 불가능한
       문서가 됐다. → 해당 무조건 저장을 제거(이중 방어).
   - **프론트 표시(`approvalTable.ts`)**: `getDocTableRows` 에 `rejected` 최우선 분기 추가(§3.3).
     R 단계 반려 시 함께 지정돼 있던 검토자(RV) 단계가 pending 으로 남아 **'검토자(이름)' + '검토중'**
     으로 표시되며 다음 단계로 넘어간 것처럼 보이던 것이 이 버그의 최초 증상이다. 결재현황과
     홈 '최근 의뢰 현황'이 이 헬퍼를 공유하므로 두 화면 모두 고쳐진다.
   - **프론트 액션 버튼(`ApprovalPage.tsx`)**: 상세 모달 `pendingSteps` 에 `under_review` + 현재 회차
     조건 추가 — 예전엔 반려된 문서를 열어도 잔여 pending 단계에 대해 **합의/반려/검토중/지정하기
     버튼이 그대로 노출**됐고(위 백엔드 부활 버그를 실제로 클릭할 수 있는 경로였다),
     `canUserAgree`/`canUserClaim`/`canUserAssign` 은 step 만 보고 문서 상태·회차를 보지 않는다.
   - **프론트 목록 필터**: `hasActivePendingStep` 헬퍼로 통일(§3.2).
9. ✅ **(2026-08 해결) 'MAP 삭제' 경로 도입으로 새로 드러난 화면·백엔드 결함 3건** — 상세는 Case O 참조.
   - 결재현황 목록(`approvalTable.ts`)이 병렬 구성원이 된 R 을 어디에도 표시하지 않던 문제 → `path0` 행 추가.
   - 결재 상세 RA 행이 이 경로에서 '대기'로 영구 표시되던 문제 → `isMapDeleteEdit` na 분기 추가.
   - `remove-post-approver` 최소인원 가드가 `only_prodc` 만 봐서 연구소 제품 문서는 마지막 후결자
     제거가 막히지 않던 문제 → `requires_post_approver()` 재사용으로 수정.
   앞의 두 화면 버그는 "R 이 병렬 진입 시점에 아직 안 끝나 있는" 상황을 처음 만들어낸 이 경로가
   드러낸 것이지 이 경로만의 문제가 아니다 — 기존 두 경로는 그 시점에 R 이 항상 이미 끝나 있어
   증상이 나타난 적이 없었을 뿐이다.
10. ✅ **(2026-08 추가) 검토중(claim) 선점 취소 기능** — 위 항목 2·7 에서 "선점(취소 불가)"이라고
    적었던 부분이 지금은 취소 가능하다. `unclaim-step/`(선점자 본인/MASTER 전용)으로 assignee 를
    비워 대기중으로 되돌린다. 상세는 Case K-2-1 참조.

---

## 7. 상세 보기(PagedDetailView) 변경 이력

- **(2026-12-21) MASTER 결재 유지 수정 이력**: 변경 이력 회차 이름과 진행 중 화면의 비교 기준이 MASTER 수정 스냅샷(`history[].masterEdit`)을 회차와 구분한다 — 상세는 Case W.
- **(2026-09-23 후속) "PRODUCT 담당자" Chip 위치를 "기본 정보" → "상세 정보"로 이동**: product
  담당자 피드백 — 바로 아래 "PRODUCT 담당자 Chip 추가" 항목에서 "고객/업체명 / 요구 사항" Chip
  줄(기본 정보 카드, `approval.section_basic`)에 넣었던 것을, 흐름도(`request.flow_chart`)가 아니라
  **상세 정보 카드**(`approval.section_detail`, 뼈찜 존/변경 목적 메모가 있는 카드)로 옮겨 달라는
  요청. `customer_name`/`customer_requirement` 조건에서 `product_manager`를 빼고, 상세 정보 카드의
  `change_purpose_note` 행 다음에 `rowStyle` + `chipWide` 조합의 독립된 행으로 추가했다(다른
  `fieldKey`/`changed` 배선은 그대로 유지 — 이력 확인 배지 동작 불변). 같은 컴포넌트를 쓰는
  `HistoryPage.tsx`에도 자동 반영된다.
  - **검토했지만 손대지 않은 곳**: `utils/detailExport.ts`의 텍스트 export 필드 순서(현재도
    `customer_requirement` 다음 줄) — 화면 그룹 이동과 export 문구 순서 재정렬은 이번 요청 범위
    밖이라 그대로 뒀다(불일치 아님, 값 자체는 정확히 나간다).
  - **영향 파일**: `frontend/src/components/PagedDetailView.tsx`.
  - **검증**: `npx tsc --noEmit` — 신규 에러 0(기존 2건과 동일). `CI=true npx react-scripts test
    --watchAll=false` — 15 suites / 314건 전부 통과. 원격 세션에서 실제 프로덕션 빌드를 띄워
    (`AUTH_MODE=dev`, sqlite) `/approval?embed=tour` 상세 모달을 스크린샷으로 확인 후 사용자 승인을
    받았다.
- **(2026-09-22) "의뢰 상세" 탭에 "PRODUCT 담당자" Chip 추가**: `docs/REQUEST.md`(2026-09-22
  항목)에서 작성 화면(Step1)에만 추가했던 `product_manager`(자유 텍스트) 필드를, 결재
  현황·이력 화면이 공유하는 이 컴포넌트에도 노출해 달라는 후속 요청. "고객/업체명 / 요구 사항"
  Chip 줄에 세 번째 Chip으로 추가했다(`customer_requirement`와 동일한 조건부 렌더링·
  `changedFields`/`fieldKey` 배선 — 이력 확인 배지도 자동으로 지원됨, 별도 등록 불필요). 같은
  컴포넌트를 쓰는 `HistoryPage.tsx`에도 자동 반영된다.
  - **엑셀 export**: `utils/detailExport.ts`의 `addDetailInfoSheet`(의뢰 상세 "(텍스트)" 시트)에도
    `customer_requirement` 다음 줄로 `product_manager` 블록을 추가했다. "의뢰 상세" 이미지 시트는
    화면을 그대로 캡처하는 방식이라 이 컴포넌트 변경만으로 자동 반영된다.
  - **가이드 투어**: `RequestPage/constants.ts`의 `makeTourDetail()`에 `product_manager: '샘플
    담당자'` 샘플 값을 추가해, 투어에서도 새 Chip이 보이도록 했다(`approvalTourSeed.ts`는 이
    함수를 그대로 스프레드해서 쓰므로 별도 수정 불필요).
  - **검토했지만 추가하지 않은 곳**: `backend/api/mailer.py`(결재 알림 메일)는 `customer_name`/
    `customer_requirement`도 원래 포함하지 않아 기존 패턴과 일관되게 그대로 뒀다.
    `scripts/approval_cases/payload.py`(E2E 케이스 러너)는 화면 표시와 무관한 테스트 데이터
    생성 코드라 대상에서 제외했다.
  - **영향 파일**: `frontend/src/components/PagedDetailView.tsx`,
    `frontend/src/utils/detailExport.ts`, `frontend/src/pages/RequestPage/constants.ts`.
  - **검증**: `npx tsc --noEmit` — 신규 에러 0(기존 4건과 동일, `git stash`로 베이스라인 재확인).
    `CI=true npx react-scripts test --watchAll=false` — 14 suites / 309건 전부 통과(3회 연속
    재실행, 1회차에 `requesterResubmitHistory.test.tsx` 1건이 `window.scrollTo` 관련 jsdom
    타이밍 이슈로 실패했으나 단독 실행·재실행 모두 통과해 플레이키로 판단). 백엔드는 변경하지
    않았지만 §1.1 절차로 `manage.py test api` 실행 — 575건 전부 통과. 원격 세션에서 개발
    서버(`AUTH_MODE=dev`)를 띄워 결재 현황 상세에서 "PRODUCT Manager" Chip이 정상 노출됨을
    스크린샷으로 확인했다.
- **(2026-08) `history[]` 적재 조건에 재개(resume) 추가**: `additional_notes.history[]`는 세 수정 재상신 경로(Case D `peer_submit`/Case I `resubmit`/Case M `resume`) 중 **재상신(`resubmit`)일 때만** 쌓였다. 중단(pause) 후 `/request` 편집에서 내용을 고치고 재개하면 회차도 안 올라가고 이력도 안 남아, 결재자가 뭐가 바뀌었는지 확인할 방법이 없었다(Case M 참조). `RequestPage/index.tsx`의 `shouldAddHistory` 조건을 `isRejected || isPause`로 넓혀 재개 시에도 수정 전 스냅샷을 적재한다.
- **(2026-08) 레거시 문서 `bb_entries` 이력 오탐 (미수정)**: `RequestPage/index.tsx`가 편집 로드 시 `bb_entries`에 없는 `id`를 백필(`e.id ?? genId()`)하는데, 이 백필된 값이 `history[]`(백필 전 원본)과 비교돼 **내용을 안 건드려도 뼈찜 항목이 "변경됨"으로 오탐**된다(`computeDetailDiff`, `PagedDetailView.tsx`). `id` 필드 도입 이전에 저장된 레거시 문서가 편집·재상신될 때만 발생(신규 문서는 생성 시점부터 `makeBbEntry()`가 항상 id를 부여). 원인 재현 확인만 했고 아직 수정하지 않았다.
- **(2026-08) 'MAP 삭제' 이유 카드 + RA 행 '해당없음' 처리**: '결재 경로' 탭 위쪽에
  MAP 정보 섹션(`section_map`)의 STEP1 페이지에 수정/삭제 이유 카드를 추가했다(본문은
  `RichTextEditor` 가 만든 HTML — 공지·가이드·VOC 와 동일하게 `dangerouslySetInnerHTML` 로
  렌더, 변경 시 빨간 테두리). (2026-11-20) 렌더 전에 `sanitizeRichHtml` 로 에디터 스키마 밖 태그·속성을
  제거한다(저장형 XSS B-26 — `docs/E2E_TEST_AND_BUGS.md` §5-2). '결재 경로' 탭의 후결자(RA) 행은 이 경로에서 항상 없으므로
  `isMapDeleteEdit` 판정으로 '해당없음'(na) 표시한다(§6-9, Case O 참조).
- **(2026-08) 합성 값 항목의 '이력 확인' 비교 불가 버그 수정**: `FieldHistoryModal` 은 과거 회차 값을 `snap.detail[fieldKey]` **단일 필드**로만 만들고 현재 행만 칩의 **합성 문자열**을 그대로 썼다. 그래서 지도 편차처럼 여러 필드를 합쳐 보여주는 항목은 `초기: 변경있음` / `현재: 변경있음 / X: 555um / Y: 444um` 처럼 **형식이 달라 값 비교가 불가능**했다.
  - `FieldHistoryModal` · `Chip` 에 `buildValue?: (d: Partial<DetailFormState>) => string` 을 추가했다. 넘기면 **회차 스냅샷과 현재 값을 모두 같은 함수**로 만들어 형식이 일치한다(`fieldKey` 는 단일 필드 항목 전용으로 선택 인자화).
  - 칩 표시값과 이력 값을 한 함수로 공유하도록 생성기를 분리했다 — `buildPurposeValue`(의뢰 목적 + `other_purpose`) / `buildMapValue`(지도 편차: C가문 상·하판 리전별 + 일반, X·Y·사유 포함) / `buildEaValue`(EA 변경 + 값 + 합의자 미지정 사유 — Case P 참조) / `buildBbValue`(뼈찜 항목 목록).
  - `buildMapValue` 는 C가문 여부를 **현재 문서가 아니라 각 스냅샷 자신의 `only_prodc`** 로 판별한다(회차 중간에 C가문 Yes/No 가 바뀐 문서도 그 회차 형식대로 보인다).
  - 저장값 판정 문자열은 상수화했다(`MAP_NO_CHANGE = '변경 없음'`, `PRODC_YES = 'Yes'`). 표시 문구 자체는 위 2026-07 항목의 관례대로 하드코딩 유지.
- **(2026-08) Validation System 판정 주체를 상신자로 단일화**: 대상/비대상을 정하는 주체는 **상신자 하나**다. MASK(E) 합의 모달의 확정 토글을 제거하고(`approve-step` 의 `validation_system` 수용도 삭제), 결재현황 상세보기 J-layer 탭에 **상신자 본인에게만** 활성화되는 토글을 뒀다(`POST /documents/<id>/validation-system/`). 수정 창은 상신 직후부터 **지정된 EV 전원이 합의하기 전**까지(AND 재전환 이후 기준 — 아래 항목 참고). E 담당자 합의 후 값이 바뀌어도 **되감지 않고**, 값 변경 사실을 E step `comment` 에 note 로 남긴다.
- **(2026-08) EV OR 합의 + 남은 검토자 skip 마감**: `_stage_reviewers_complete` 는 **EV 만 `any()`(OR)** 로 판정한다 —
  MASK 검증은 담당자 판단을 한 사람이 더 확인하면 충분하다는 것이 원래 의도였고, 구현이 AND 로 되어 있던 것을
  바로잡았다. **P/PV 는 AND 그대로**다(범위 밖). EV 1명이 합의하면 같은 회차의 남은 `pending` EV step 은
  `action='skip'`(건너뜀) + `acted_at` 으로 닫는다 — `pending` 으로 두면 결재 경로에 '검토중' 으로 영구 표시되고,
  그 검토자가 뒤늦게 누르면 이미 승인된 문서를 다시 건드린다. step 을 **삭제하지 않는 이유**는 누가 검토자로
  지정됐었는지와 왜 판단하지 않았는지가 감사 추적에 필요해서다. **skip 알림 메일은 보내지 않는다.**
  ⚠️ `if not reviewer_steps: return True` 하위호환 가드는 **필수**다 — `all()` 은 빈 목록에 True 를 주지만
  `any()` 는 False 라, 이 가드가 없으면 검토자 없이 E 합의를 마친 레거시 문서가 **영구 잠긴다**(검토자를 지정할 경로가 없다).
- **(2026-08) EV 를 OR → AND 로 재전환**: 바로 위 항목의 OR(1명 합의)이 실제 요구사항과 달랐다 —
  지정한 검토자 **전원**이 합의해야 완료라는 결정에 따라 `_stage_reviewers_complete` 의 EV 전용
  `any()` 분기를 없애고 P/PV 와 동일한 `all()` 로 통일했다. 함께 걷어낸 것: EV 1명 합의 시 남은
  `pending` EV step 을 자동으로 `skip` 처리하던 로직(`approve_step` 583~597행 부근) — AND 에서는
  각자 직접 합의해야 하므로 자동 마감이 있으면 안 된다. **`skip` 값 자체는 선택지에서 지우지 않았다**
  — 이 재전환 이전(OR 시절) 문서에 이미 남아있는 `skip` 이력을 보존해야 하고, 프론트(`PagedDetailView`)의
  '건너뜀' 배지 표시도 그 이력을 계속 읽어야 하기 때문이다. 다만 이 배포 이후로는 새로 `skip` 이
  생성되지 않는다. 영향받은 곳: 위 Validation System 수정 창 게이트("EV 1명 합의 후 닫힘" →
  "EV 전원 합의 후 닫힘"), 상세 결재 경로 표시, 프론트 `approvalTable.ts` 의 경로2 상태점(2026-08 그리드 개편으로 폐기, §3.3.2).
  배포 안전성: 진행 중이던 문서도 별도 마이그레이션 없이 판정 함수만 바뀌므로 자연스럽게
  "남은 검토자도 합의해야 완료"로 동작한다(이미 완료·승인된 문서는 되돌리지 않는다).
- **(2026-08) 되감기 제거 — 값 변경은 감사 note 만 남긴다**: 구 동작(E/EV `action` 을 `pending` 으로 리셋 + 그 회차
  EV step 전체 삭제)을 **완전히 제거**했다. 함수도 개명했다(`backend/api/views.py` `_rewind_e_stage` →
  `_note_validation_system_change`). 이제 E step `comment` 에 `[값 변경 YYYY-MM-DD HH:MM] 상신자가 …` note 를
  덧붙이는 것이 전부이며, 응답의 `rewound` 필드도 제거했다(프론트 토스트는 단일 문구).
  되감기를 없앤 이유는 그것이 만들던 **잠금·이력 소실**이다 — EV step 삭제가 그 검토자의 수정 요청 `comment` 를
  통째로 지웠고(F1), pause 확인 대상 EV step 을 지워 중단 요청이 영원히 확정되지 않는 고착을 만들었다(F2).
  ⚠️ **의도적 트레이드오프**: E 담당자 본인은 값이 바뀌어도 재확인을 강제당하지 않는다. EV 중 누군가가
  (바뀐 값 기준으로) 합의하면 그걸로 단계가 끝난다. 위 잠금·이력 소실과 재작업 비용이 이 리스크보다 크다고
  판단해 **사용자가 명시적으로 수용한 리스크**다. 그래서 `comment` note 가 유일한 감사 추적이며 반드시 남긴다.
  **OR 전환과 되감기 제거는 반드시 함께 배포한다** — 되감기만 없애고 AND 를 남기면, 값이 바뀐 뒤 EV 전원이
  합의해야 하는데 아무도 재검토 신호를 못 받는 최악의 조합이 된다.
- **(2026-08) MASK(E/EV) 반려 → '수정 요청'**: E/EV 단계의 `reject-step` 은 `document.status` 와 `round` 를 건드리지 않고 사유를 step `comment` 에 덧붙인 뒤 상신자에게 `revision_requested` 메일만 보낸다. E 가 결재선 마지막 병렬 블록에 있어 반려 시 PL 부터 전 단계를 재결재해야 하는 비용이 과했기 때문이다. **E/EV 가 아닌 단계의 반려는 기존 동작 그대로다.**
- **(2026-08) 대상/비대상 UI 가 흰 배경에 사라지던 버그 수정**: 정의된 적 없는 `var(--primary)` 를 배경으로 쓰고 있어(미정의 커스텀 속성 → `background` 가 초기값 `transparent` 로 계산) **선택된 항목이 흰 배경에 흰 글씨**로 찍혔다. 사용처 3곳을 모두 제거하고 문서 상태 badge(`.badge-*`)와 같은 관용구의 `.vs-badge` / `.vs-toggle` 로 재작성했다(대상=warning, 비대상=info, 해당없음=회색). 공용 컴포넌트는 `frontend/src/components/ValidationSystem.tsx`.
- **(2026-09) Partial Shot 도 상신 후 O 단계 완료 전까지 상신자 본인이 직접 수정 가능**: Validation System 과 같은 구조로 O-layer 에 확장했다(`POST /documents/<id>/partial-shot/`, `PagedDetailView` O-layer "정보" 탭 토글). O 는 별도 검토자(OV)가 없어 게이트는 "O 담당자 본인 합의 여부" 하나뿐이라 EV AND 게이트 같은 복잡함이 없고, 되감기·합의-후-변경 note 로직도 필요 없다(그 중간 상태 자체가 없다). 상세는 `docs/REQUEST.md` 2026-09 항목 참조.
- **(2026-09) Validation System / Partial Shot 변경 메일 완전 제거**: `validation_system_changed` 메일 이벤트(함수·이벤트 타입 등록·본문 분기)를 전부 삭제했다(정책 변경 — 두 값 다 결재 화면에서만 확인). `docs/MAIL.md` §4 갱신.
- **(2026-09) MASK(E/EV) '수정 요청' 특례 완전 삭제 — 바로 위 2026-08 항목을 뒤집음**: `reject-step` 의
  `agent in ('E','EV')` 분기를 제거해, E/EV 도 R/P/J/O 와 완전히 동일하게 **즉시 반려**(`document.status →
  rejected`, `RejectionSnapshot` 생성, `rejected` 메일 발송, PL 부터 재상신 필요) 처리된다. 함께 제거한 것:
  `mailer.enqueue_revision_requested`/`resolve_revision_request_recipients`, `revision_requested` 메일
  이벤트(`EVENT_STATUS_LABEL`/`EVENT_THEME`/제목·본문 분기/`MailNotification.EVENT_CHOICES`, 마이그레이션
  `0038_alter_mailnotification_event_type`), 프론트 `approval.request_revision`/`request_revision_success`
  i18n 키와 버튼·토스트 분기(`ApprovalPage.tsx`). ⚠️ **부수 효과**: EV가 반려로 이견만 표시하고 상신자가
  조용히 값을 고치던 흐름(위 2026-08 "판정 주체를 상신자로 단일화" 항목의 수정 창)은 이제 EV 반려 시점에
  **문서가 즉시 rejected 되어 수정 창 자체가 닫힌다** — 값을 고치려면 PL 검토부터 재상신해야 한다.
  E 담당자 본인이 재확인을 강제당하지 않는다는 트레이드오프(바로 위 되감기 제거 항목)는 "EV가 합의만 하고
  반려하지 않는" 경로에는 여전히 그대로 적용된다. 테스트: `test_e_reject_rejects_document_like_other_agents`
  (구 `test_e_reject_becomes_revision_request` 대체). 이 변경으로 전제가 사라져 삭제한 테스트:
  `test_mask_revision_request_does_not_create_snapshot`, `test_e_approval_appends_comment_to_existing_history`,
  `test_validation_system_change_preserves_ev_comment`(가드하던 회귀는 `test_validation_system_change_does_not_rewind_e`,
  `test_validation_system_change_keeps_ev_steps` 가 reject 경로 없이 이미 커버).

- **(2026-07) INTER 표시 = 글자 코멘트**: INTER 섹션은 `inter === 'YES'` **일 때만** 노출하며, YES/NO 값 태그·버튼식 태그 없이 **글자**로 표시한다 — `INTER 적용`, Xs 적용 시 `Xs 적용`, Ys 적용 시 `Ys 적용`(` / ` 연결). Xs/Ys 는 선택 안 할 수 있으므로 적용된 것만 붙는다. (i18n: `approval.inter_applied`/`inter_xs_applied`/`inter_ys_applied`)
- **(2026-07) REV 여부 표 = 카드형(B)**: 상세보기 REV 표를 accent 좌측 rail 카드 + **Layer pill** 형태로 교체해 눈에 띄게 했다. 하드코딩 문자열(`REV 여부`·`GDS version`·`Layer / GDS version` 등)은 `request.rev_*` i18n 키로 이관.
- **(2026-07) Inter·Map Option 을 각각 별도 섹션 박스로**: `map_opt_inter`(YES 시 Xs/Ys 포함)와 `map_option_title`(옵션 태그) 블록을 map/mshot 등 다른 항목과 동일한 `chipBase` 박스(rowStyle) 로 감싸 **두 개의 독립 섹션**으로 표시한다. 기존에는 맨 div 로 렌더돼 다른 섹션과 디자인이 달랐다. (INTER 표기는 위 항목으로 다시 변경됨)
- **(2026-07) 고객/업체명 단독 표시 시 전체 폭·가운데 정렬**: '요구 사항'이 비어 있으면 '고객/업체명' Chip 을 전체 폭(`chipFull`) + 텍스트 가운데 정렬로 표시한다(둘 다 있으면 기존 좌측 2열 레이아웃 유지).
- **(2026-07) 결재 현황 테이블 계산 헬퍼 공용화**: `getDocTableRows`·`getFinalCompletionDate` 등을 `frontend/src/utils/approvalTable.ts` 로 이동해 **홈 화면 '최근 의뢰 현황'과 결재 현황이 동일한 표**를 쓰도록 했다. 홈에서 '검토중'으로 뜨고 결재 현황에서 '대기중'으로 뜨던 불일치를 해소한다. `ApprovalPage`·`HomePage` 가 이 헬퍼를 공유한다. **(2026-08)** 병렬 단계 2행 분기가 3행 2열 그리드로 바뀌고 `getDueDateDisplay` 는 컬럼과 함께 삭제됐다(§3.3.2·§3.5) — 두 화면 모두 같이 적용된다.
- **(2026-07) 모든 팀 상세 탭 전체 개방**: 역할 게이팅 플래그(`isP/isR/isJ/isO/isE`)를 **모두 `true`로 고정**하여, 모든 역할(PL·TE_R·TE_P·TE_J·TE_O·TE_E·MASTER)이 상세 보기의 **7개 탭 전부**(의뢰 상세 / R / J-ayer / O-ayer / 뼈찜 / 기타 / 결재 경로 — 2026-09 탭 개편, 아래 항목 참조)와 탭 내부 섹션을 **동일하게** 볼 수 있다. 이로써 아래 2026-06-13 항목의 "MAP은 순수 TE_J/TE_E 미표시" 제한도 해제된다(상세 내용은 결재 권한과 무관한 표시 영역).
- **(2026-06-13, 위 2026-07 개방으로 상위 완화됨) 원본 라인/Part ID는 MAP 정보 섹션에만 표시**: 기존에는 `source_line`/`source_partid`가 '상세 정보' 섹션(`section_detail`)과 'MAP 정보' 섹션(`section_map`, `map_type === 'CLONE'`) 두 곳에 중복 노출됐다. '상세 정보' 쪽 블록을 제거하여 **MAP 정보 섹션(CLONE)에서만** 보이도록 한다.
- 각 step에서 작성한 내용은 상세 보기에서 별도 페이지/섹션으로 분리 렌더된다: J-layer→`job_li`, O-layer→`ovl_li`(table/info 탭, info 탭에 `partial_shot`·TBV·TLV), Backbone→`bb`, MAP 변경 내용→'MAP 정보' 탭(탭 이름·'모든 이력 확인' 창 제목·export 시트명은 작성 화면과 같은 `section_map`, 탭 안 카드 제목만 `section_map_r`='R' — 2026-10-26, 아래 2026-09 항목 참조)·`section_etc`('기타' 탭).
- **(2026-06-22)** J-ayer `📊 export` 버튼에 `data-tour="export-jayer"`, 결재 경로 탭 카드에 `data-tour="approval-route-tab"`을 부여했다(전체 가이드 투어 강조용, 실제 동작 변경 없음).
- **(2026-08-24) export 범위 확장 — 상세 정보/MAP 정보 export 추가, O-ayer export 정보 시트 추가, 전체 export 버튼**: 엑셀 시트 생성 로직을 `frontend/src/utils/detailExport.ts` 로 모아 `PagedDetailView`(개별 버튼)와 상세 모달 제목(전체 export)이 공유한다.
  - **상세 정보 / MAP 정보 export**: `section_detail`(기본 정보 카드)·`section_map` 탭 제목 줄에 JOB/OVL/BB와 같은 자리에 `📊 export` 버튼을 추가했다. 각각 화면에 보이는 값을 "항목/값" 2열 시트 하나로 내려받는다(표 형태 항목—흐름도·Merge 결과·ADI CD 표·TBV/TLV—는 같은 시트 안에 작은 표로 이어 붙인다). CLONE/EXISTING 등 화면에서 회색 "없음"으로 잠기는 항목은 시트에도 동일하게 `request.value_none` 문자열로 들어간다. X표시 첨부 이미지 등 이미지 자체는 셀에 넣지 않고 상태 텍스트만 담는다.
  - **O-ayer export 정보 시트 추가**: 기존 `exportOayer`(OVL 표) 버튼은 그대로지만, 이제 `ovl_tab_info` 시트(Partial Shot·TBV/TLV 두께·SD별 좌표 표)를 함께 만든다(워크북 2시트). J-ayer 는 정보 탭이 없어 변경 없음.
  - **전체 export**: 상세 모달 제목 옆(`Modal` 의 신규 `titleExtra` prop, `ApprovalPage`·`HistoryPage` 양쪽)에 `📊 전체 export` 버튼을 추가했다. 결재 경로를 제외한 나머지 sector를 시트로 나눠 한 파일에 담는다 — 순서: 상세 정보 → MAP 정보(R) → JOB → OVL → OVL 정보 → BB.
  - 새 버튼 라벨(`request.export_btn`="export", `request.export_all_btn`="전체 export")과 정보 시트 헤더(`request.export_col_item`/`export_col_value`="항목"/"값")는 `ko.json`/`en.json`에 추가했다. 기존 JOB/OVL/BB 버튼의 `📊 export` 하드코딩 텍스트는 이번 범위에서 건드리지 않았다(기존부터 i18n 미적용).
- **(2026-08-24 후속) 표 블록 라벨-값 줄맞춤 + MAP 정보 첨부 이미지 실제 임베드**: 위 export 확인 중 나온 지적 2건을 반영했다.
  - **표 블록(흐름도·Merge 결과·ADI CD 표) 라벨이 값과 같은 행에 붙도록 수정**: `addInfoSheet`(`utils/detailExport.ts`)이 라벨만 있는 행을 따로 만들고 헤더 행을 그 다음 줄에 만들어, 다른 "항목/값" 행과 달리 흐름도 등의 값이 라벨보다 한 줄 아래로 밀려 보였다. 헤더 행 자체의 A열에 라벨을 함께 써서 라벨과 첫 값이 같은 행(바로 옆 칸)에 오도록 고쳤다.
  - **MAP 정보 export — X표시 변경 첨부 이미지를 실제로 시트에 임베드**: 그동안 이미지는 상태 텍스트만 담고 제외했는데, `/media/{path}`로 실제 파일을 fetch 해 `wb.addImage`/`ws.addImage`로 시트에 그대로 박아 넣는다(원본 비율 유지, 폭은 시트 안에 들어가게 480px로 제한). C가문(`only_prodc=Yes`)은 상판/하판 이미지를 각각 라벨과 함께 넣는다. 이미지를 못 가져오면(네트워크 오류 등) `request.export_image_load_failed` 문구로 대체하고 나머지 시트는 그대로 만든다 — `exportMapInfo`/`exportAll` 양쪽 다 적용.
- **(2026-08-25 후속) 첨부 이미지 2열 배치 + 상세 정보/MAP 정보 열 너비 확대**: 실제 값을 최대한 채운 문서로 전체 export 결과를 확인하던 중 나온 지적 2건을 반영했다.
  - **X표시 변경 이미지(북쪽/남쪽) 2열 배치**: 기존엔 북쪽·남쪽 이미지가 같은 칼럼(B열)에 라벨 한 줄 → 이미지 순으로 세로로 쌓여, 라벨과 이미지도 서로 다른 칼럼(라벨 A열/이미지 B열)에 있었다. `appendImageRow`(`utils/detailExport.ts`)로 바꿔 **북쪽·남쪽 제목을 같은 행에 나란히**(칼럼 B/H, 480px 이미지끼리 안 겹치게 6칸 간격) 놓고, **각 이미지는 자기 제목과 같은 칼럼의 바로 다음 행**부터 삽입한다 — 제목 바로 아래에 이미지가 붙는다. C가문이 아닌 일반 첨부(이미지 1장)도 같은 함수를 쓰며 자리는 그대로다.
  - **상세 정보/MAP 정보 시트 열 너비 확대**: `addInfoSheet`가 항목(A열) 26·값(B~H열) 20으로 고정돼 있던 것을, 이 두 시트에서만 `WIDE_INFO_COL_WIDTHS`(항목 34·값 30)를 넘겨 처음부터 더 넓게 잡는다. O-ayer 정보 시트는 기존 너비 그대로다.
- **(2026-08-25 후속2) 상세 정보/MAP 정보 export를 화면 레이아웃 그대로(칩 한 줄 = 시트 한 행)로 재작성**: "항목/값이 한 필드당 한 행"이던 것을, 화면에서 **같은 줄에 나란히 있는 칩은 엑셀에서도 같은 행에 라벨·값 칸을 나란히** 두도록 바꿨다(예: 기본 정보의 요청 목적/라인/조합법/제품 이름/조리법 5개 칩이 한 행에 10칸으로). 새 빌더 `addChipSheet`(+ `DetailSheetBlock`: `section`(카드 제목)/`row`(칩 여러 개)/`table`(흐름도·Merge·ADI CD 표는 기존과 동일))가 기존 `addInfoSheet`/`WIDE_INFO_COL_WIDTHS`를 상세 정보·MAP 정보에서 대체했다(`WIDE_CHIP_COL_WIDTHS`: 라벨 22·값 32, 7쌍분 칸 확보). O-ayer 정보 시트는 필드가 그룹 지어 나오지 않아 기존 `addInfoSheet` 그대로 둔다.
- **(2026-08-25 후속3) MAP 정보 — 첨부 이미지를 화면과 같은 순서(X표시 변경 여부 바로 다음)로 삽입**: 이미지가 시트 맨 끝(Map Option 다음)에 몰려 있어 화면 순서와 달랐다. `DetailSheetBlock`에 `images` 종류를 추가하고 `addChipSheet`를 `for...of` + `await` 순차 처리로 바꿔, 화면에서 X표시 변경 박스 안에 있던 이미지가 시트에서도 **"X표시 변경 여부" 행 바로 다음, "Only C가문 제품"/Final/Inter 행보다 앞**에 오도록 했다.
- **(2026-08-25 후속4) 상세 정보/MAP 정보 export를 텍스트 재구성 대신 "화면(전체화면 모드) 캡처 이미지"로 완전히 교체**: 위 재구성 방식도 화면과 100% 같지는 않다는 지적에 따라, 데이터를 다시 조합하지 않고 실제 렌더된 화면을 그대로 이미지로 캡처해 시트에 박아 넣는 방식으로 바꿨다. `addChipSheet`/`DetailSheetBlock`과 관련 `buildXxx` 헬퍼(`buildMapValue`/`buildBbValue`/`buildProdcInfo` 등), 첨부 이미지 fetch 로직(`fetchImageForExcel`/`appendImageRow`)은 전부 제거했다(더 이상 필요 없음 — 캡처 자체가 이미지를 포함한다).
  - **의존성**: `html2canvas`(1.4.1)를 프론트엔드에 추가했다(DOM→캔버스 캡처용).
  - **Modal.tsx**: 내부 `isFullscreen` state를 `ModalFullscreenContext`(+ `useModalFullscreen` 훅)로도 노출해, 자식이 캡처 직전 전체화면으로 강제 전환했다가 캡처 후 원래 상태로 되돌릴 수 있게 했다. 기존 사용처는 변경 없음(호환).
  - **PagedDetailView.tsx**: 상세 정보 탭 전체(`detailTabRef`)와 MAP 정보 카드(`mapTabRef`)에 ref를 달고, `captureNode`(html2canvas로 PNG 캡처) / `captureNodeFullscreen`(전체화면 강제→캡처→복원)을 추가했다. 각 탭의 `📊 export` 버튼은 이제 캡처 후 `exportDetailInfoImage`/`exportMapInfoImage`(둘 다 신규)를 호출한다. 컴포넌트를 `forwardRef`로 바꿔 `captureAllScreenshots`(`useImperativeHandle`)를 노출 — 전체 export가 상세 정보(0번)·MAP 정보(1번, 있으면) 탭을 차례로 전환·캡처하고 호출 전 탭/전체화면 상태로 복원한다.
  - **detailExport.ts**: `ScreenshotCapture`(`{buffer,width,height}`) 타입과 `addScreenshotSheet`(캡처 이미지 1장을 시트에 삽입, 실패 시 `request.export_capture_failed` 문구로 대체, 최대 폭 1600px)를 추가했다. `exportAll`은 `ExportAllScreenshots`(미리 캡처된 두 이미지)를 인자로 받도록 시그니처가 바뀌었다.
  - **ApprovalPage.tsx/HistoryPage.tsx**: `PagedDetailView`에 ref를 달고, "전체 export" 클릭 시 `captureAllScreenshots()`를 먼저 호출(await)한 뒤 `exportAll`을 실행하도록 바꿨다.
  - **i18n**: `request.export_image_load_failed`(첨부 이미지 fetch 실패 문구, 이제 미사용)를 `request.export_capture_failed`(화면 캡처 실패 문구)로 교체했다.
  - **검증 한계**: 이 원격 환경(jsdom)은 실제 레이아웃·캔버스 렌더링을 하지 않아 픽셀 단위 검증은 불가능하다. `html2canvas`를 모킹해 (1) 탭 전환·복원, (2) 캡처 순간 실제로 전체화면 클래스가 걸리는지, (3) 캡처 실패 시 안내 문구로 대체되는지는 자동 테스트로 확인했지만, **실제 캡처 결과물(이미지 화질·레이아웃)은 사용자가 브라우저에서 직접 확인해야 한다**.
- **(2026-08-25 후속5) 상세 정보/MAP 정보 export — 캡처 이미지 옆에 "텍스트 (항목/값)" 시트를 별도로 추가**: 화면 캡처만으로는 값이 텍스트로 검색·복사되지 않아, 맨 처음 버전(0a28dc9)에 있던 항목/값 텍스트 요약 로직을 그대로 복원해 이미지 시트와 나란히 담도록 했다. 두 형태(이미지/텍스트) 배치 방식은 사용자 확인 결과 **시트 분리**로 결정(같은 시트에 이미지+표를 쌓는 방식은 이미지 높이가 문서마다 달라 텍스트 시작 행이 흔들리고, 이미지용 넓은 열 폭과 텍스트 표용 좁은 항목/값 열 폭이 한 시트 안에서 충돌해 제외).
  - **detailExport.ts**: 삭제됐던 `addDetailInfoSheet`/`addMapInfoSheet`와 `buildPurposeValue`/`buildMapValue`/`buildEaValue`/`buildBbValue`/`prodcScopeLabel`/`buildProdcInfo`/`htmlToPlainText`, `MAP_NO_CHANGE`/`PRODC_YES` 상수, 관련 import(`MergeRowInfo`, `isMapDeleteEditType`, `ADI_CD_STEP_ID_LABEL`, `ADI_CD_STEP_DESC_LABEL`, `deriveMergeKind`, `balanceAdiCdRows`)를 복원했다. 단, 첨부 이미지를 다시 fetch해 표에 박아 넣는 로직(과거 `fetchImageForExcel`/`appendImageRow`)은 되살리지 않았다 — 캡처 이미지 시트가 이미 첨부 이미지까지 포함하므로 텍스트 시트는 순수 항목/값 텍스트만 담아 중복을 없앴다. `addDetailInfoSheet`/`addMapInfoSheet`는 시트 이름을 인자로 받도록 바꿔(`textSheetName` 헬퍼로 `"${기존 시트명}${t('request.export_text_suffix')}"` 생성) 같은 워크북 안에서 이미지 시트와 이름이 겹치지 않게 했다.
  - **시트 구성**: `exportDetailInfoImage`(단일 버튼) → `["의뢰 상세", "의뢰 상세 (텍스트)"]`. `exportMapInfoImage` → `["MAP 정보", "MAP 정보 (텍스트)"]`. `exportAll` → `["의뢰 상세", "의뢰 상세 (텍스트)", "MAP 정보", "MAP 정보 (텍스트)", "JOB", "OVL", "OVL 정보", "BB"]`(ADI CD 변경 문서는 MAP 정보 2장 생략, 기존과 동일). 실제 `addWorksheet` 호출을 스파이로 가로채 시트 이름 순서를 직접 확인했다(임시 테스트, 확인 후 삭제).
  - **i18n**: `request.export_text_suffix`(ko: `" (텍스트)"` / en: `" (Text)"`)를 신규 추가(ko/en 동시).
  - **검증**: 임시 Jest 스크립트로 "모든 값을 채운" 샘플 문서에 대해 텍스트 시트 로직을 실제 실행 → 실제 출력(항목/값 전부)을 사용자에게 텍스트로 제시해 확인받았다.
- **(2026-07) P/E단계 검토자(PV/EV) 결재 경로 표시**: R단계와 동일한 패턴으로, P/E 행에 **담당자(합의자) + 지정된 검토자(PV/EV, 있을 때만)**를 함께 표시한다(`getStepDisplays`, `roleLabel`). 검토자가 없으면 기존과 동일하게 담당자 행만 보인다.
- **(2026-07) 결재현황 목록 O 이름 비표시 + 완료 시 전원 이름 표시**: `approvalTable.ts`. O를 J와 동일하게 검토중 진행 중엔 담당자 이름을 가리도록 통일(이전엔 O만 이름이 보여 P/E·O/J 규칙이 뒤섞여 있었음). 대신 경로1/경로2/경로3이 **완료된 시점**엔 진행 중 가려뒀던 이름(J·O 포함)까지 모두 드러내 실제 결재자 전원을 `라벨(이름) / 라벨(이름) ...` 형식으로 보여준다(`namedApprovers`) — 이전엔 완료 시 그냥 "결재완료"만 표시해 배지와 텍스트가 중복이었다.
- **(2026-06-23)** 재상신 변경 이력 강조용으로 J-ayer 변경 행의 '이력 확인' 버튼에 `data-tour="jayer-hist-btn"`을 부여했다(투어에서 변경 전/후 비교 모달 시연용, 실제 동작 변경 없음).
- **(2026-07) 재상신 변경이력 표시 개선(4종)**: 반려 후 재상신 시 직전 스냅샷(`history[history.length-1]`) 대비 변경분을 표시하는 로직을 확장했다. 비교 기준·저장 구조(`additional_notes.history[]` 누적)는 그대로다.
  - **블록 이력 확인 추가**: 기존에 **빨간 테두리만** 있던 **엠샷 / 생산정보(C가문) / REV** 블록에 우상단 **'이력 확인'** 버튼을 붙였다. 클릭 시 `FieldGroupHistoryModal`(항목 / 변경 전 / 변경 후 세로 표)로 이전·현재 값을 비교한다. 값 포맷은 `buildMshotRows`/`buildProdcRows`/`buildRevRows`(모듈 순수 함수)로 생성한다.
  - **표 이력 가로형 전환**: J-ayer / O-ayer / 뼈찜(BB) 행 '이력 확인' 모달(`RowDiffModal`)을 **세로 3열 → 원본 표 형식 가로형**으로 바꿨다. 헤더=원본 컬럼(필드), 본문 2행(**변경 전 / 변경 후**), 바뀐 셀만 색·배경 강조. 열이 많으면 가로 스크롤(`overflow-x:auto`). `DiffField.format?`로 셀 포맷 주입 가능.
  - **O-ayer 정보탭 이력 적용**: 그동안 강조가 **누락**돼 있던 `ovl_li`의 **info 탭**(`partial_shot`·`tbvtlv_thickness`·`tbvtlv_entries`)에 변경 시 **빨간 테두리 + 이력 확인**(`FieldHistoryModal`, 항목별)을 추가했다. 탭 버튼 배지는 **변경 시 빨강 점**, 미변경·데이터 있음은 기존 초록 점.
  - **n회차 이력 가독성**: `FieldHistoryModal`에 **회차별 변경 열**(`최초`/`변경됨`/`변경 없음`)을 추가해, 예컨대 1회차 무변경·2회차 변경이 한눈에 보인다. 스칼라 외 값(예: `tbvtlv_entries`)은 `format` 콜백으로 문자열화한다.
  - **하드코딩 문자열**: 이 화면의 변경이력 라벨(변경 전/후·이력 확인·회차 등)은 기존 파일 관례대로 하드코딩 유지(별도 i18n 이관은 후속 과제).
- **(2026-08) 이력 확인 모드 이원화**: 같은 상세 화면이라도 **결재 진행 중**과 **이력 조회**의 이력 UI 동작이 갈린다. `PagedDetailView` 의 `historyMode` prop 으로 분기하며, 이 페이지(`ApprovalPage`)는 넘기지 않으므로 **항상 진행 중 동작**이다.
  - **진행 중(이 페이지)**: 9곳 전부 **직전 회차와 다를 때만** 빨간 테두리·'이력 확인'이 뜨고, 모달은 **변경 전/후만** 보여준다. 종전에 칩·O-ayer 정보탭만 회차별 표로 뜨던 것을 전/후로 통일했다.
  - **이력 조회(`HistoryPage`)**: **한 번이라도 바뀌었으면** 표시되고, 모달이 **회차별 전체**로 나온다. 값이 되돌아온 항목(A→B→A)도 진행 중에는 표시되지 않지만 이력 조회에서는 잡힌다.
  - 투어(`open-rowdiff`)는 이 페이지 기준이므로 J-ayer 변경 전/후 모달 시연이 그대로 유지된다.
  - 상세 구현(회차 축 `roundSnaps`, `computeEverChangedFields`/`computeTableEverChanged`, 회차별 모달 3종, 표 행 매칭 규칙)은 `docs/REQUEST.md` 의 2026-08 항목 참조.
  - **(2026-08) BB 재지정 행 이력**: bb 행 매칭에 `sourceJayerRowId` 폴백을 더해, 재지정으로 id 가 바뀐 행도 **이전 지정과 비교**된다. 같은 데이터를 다시 고르면 변경으로 잡히지 않고, 짝이 없는 신규 행은 **`(없음)` → 현재값**으로 열린다. `matchPrevRows` 참조.

- **(2026-09) 상세 모달 탭 개편 — 'MAP 정보' → 'R' + 신규 '기타' 탭**: 이 탭엔 agent_R(RFG)에게 필요한 정보만 두고 나머지는 다른 탭으로 분기하기 위한 첫 단계다. 지금은 `mshot_change_cc`(CC 적용 여부) **하나만** '기타'로 옮겼고, R 탭에는 그 외 기존 MAP 정보 블록이 그대로 남는다.
  - **탭 구성/순서**: 의뢰 상세 · **R** · J-ayer · O-ayer · 뼈찜 · **기타** · 결재 경로. '기타'는 뼈찜 정보 **다음**(결재 경로 앞)이다. R·기타 탭은 **모든 문서에 똑같이 보인다**(탭 번호가 문서마다 달라지지 않는다). 'ADI CD 변경'은 MAP 정보를 작성하지 않아 MAP 필드가 기본값('변경 없음' 류)으로 남아 있으므로 그 값을 보여주지 않고, R 탭과 기타 탭(MAP 섹션) 모두 안내 문구 `request.tab_adi_cd_not_applicable`("ADI CD 변경 요청은 MAP 정보를 작성하지 않습니다.")만 보여준다(이전에는 두 탭을 감췄다).
  - **i18n**: 상세 모달 전용 키 `request.section_map_r`("R")·`request.section_etc`("기타"/"Etc")를 신설했다. **작성 화면(단계 표시줄·가이드 투어·`StepMap` 제목)은 기존 `request.section_map`("MAP 정보")을 그대로 쓴다** — 바뀐 것은 조회 화면뿐이다.
  - **R 탭 Mshot 블록**: 상태 칸이 `변경 있음 / CC 적용`에서 `변경 있음`으로 바뀌었다. 변경 강조(`mshotChanged`)와 '엠샷 변경 이력'(`buildMshotItems`)에서도 CC 항목을 뺐다.
  - **기타 탭 = 섹션(카드) 단위 구성**: 섹션마다 카드를 따로 그리고 카드 제목이 섹션 이름이다(이모티콘 없음). `📊 export` 버튼은 **첫 카드에만** 둔다(캡처·시트는 탭 전체 기준). 현재 섹션은 **MAP**(`request.etc_section_map`) 하나이고 그 안에 `CC 적용 여부` 칩이 들어 있다. 값이 있으면 칩 + (재상신으로 바뀌었으면) 빨간 테두리·'이력 확인'(`Chip`의 `fieldKey`/`buildValue`), 비어 있으면(C가문이 아닌 문서 등) 섹션·탭은 유지한 채 회색 '없음'. **섹션 추가 방법**: `PagedDetailView.tsx` 의 `etcSections` 배열에 `{ key, title, content }` 를 추가하고, 엑셀 텍스트 시트(`detailExport.ts` 의 `addEtcInfoSheet`)에 같은 섹션의 `{ kind: 'section' }` 행 + 항목 행을 추가한다.
  - **export**: R 탭은 시트명만 'R'로 바뀐다(내용 동일). 기타 탭에 `📊 export` 버튼을 달아 캡처 시트 + `기타 (텍스트)` 시트를 만든다(섹션 제목 행 `MAP` → 그 아래 `CC 적용 여부` 행. 섹션 제목 행은 `addInfoSheet` 의 신규 `section` 블록 종류, 굵게 + 연한 파란 배경). **전체 export** 는 모든 문서에 R 시트 2장(캡처·텍스트)과 BB 다음의 기타 시트 2장을 항상 포함한다. 'ADI CD 변경' 문서의 R/기타 텍스트 시트에는 위 안내 문구만 들어간다(`addMapInfoSheet`/`addEtcInfoSheet`). `captureAllScreenshots()`/`ExportAllScreenshots` 에 `etc` 가 추가됐다.
  - **탭 인덱스 의존 코드**: 결재 경로 탭이 5→6번이 되어 `ApprovalPage.tsx` 의 `TOUR_PAGE_IDX.route`(전체 가이드 투어 `page-route`)를 6으로 고쳤다. R·기타 탭이 ADI CD 변경을 포함한 모든 문서에 나타나므로 탭 번호는 문서와 무관하게 0~6으로 고정이다(예전엔 ADI CD 문서만 5개 탭이라 `jayer`/`route` 번호가 어긋날 수 있었다). `PagedDetailView` 의 전체 export 캡처는 탭 목록에서 `key: 'etc'`(`ETC_PAGE_KEY`)로 기타 탭 위치를 찾는다(인덱스 하드코딩·렌더 중 변수 재할당 없음).
  - **(2026-10-05 변경)** CC 적용 여부는 '의뢰 상세' 탭으로 옮겨져 기타 탭은 현재 비어 있다(탭은 유지). 문서 끝 "요청서 상세 모달 — 검토중 시각 표시 + CC 적용 여부 이동" 절 참고.
  - **백엔드 무변경**: 저장 필드·`MAP_INFO_FIELDS`·API 는 그대로다(표시 위치만 변경).
  - **(2026-10-26 변경) 탭 이름 'R' → 'MAP 정보' 복귀, 탭 안 'R' 카드는 유지**: 탭 이름이 'R'이면 탭 전체가 agent_R 전용으로 보여
    agent_R 팀의 부담이 커진다(사용자 판단). 그래서 탭 이름은 'MAP 정보'로 두고, 탭 안의 '🗺️ R' 카드는 "MAP 정보 중
    agent_R 이 다루는 항목을 모은 부분"이라는 뜻으로 그대로 둔다.
    - `request.section_map`("MAP 정보"/"Map Information", 작성 화면과 같은 키)으로 바꾼 곳: 상세 모달 **탭 이름**(`PagedDetailView` `pages`),
      이 탭의 **'모든 이력 확인' 창 제목**(`allHistSpecs.r.title` → "MAP 정보 — 모든 변경 이력"), **export 시트·파일 이름**
      (`detailExport.ts` `exportMapInfoImage`·`exportAll` → 시트 `MAP 정보` / `MAP 정보 (텍스트)`, 파일 `<제목>_MAP 정보_<시각>.xlsx`).
    - `request.section_map_r`("R")을 그대로 쓰는 곳: 탭 안 카드 제목 '🗺️ R'(일반·ADI CD 안내 둘 다), ADI CD 변경 문서의 MAP 텍스트 시트 안내 행 라벨(`addMapInfoSheet`).
    - 탭 순서·인덱스(0~6)·`key`·저장 필드·i18n 키는 그대로다(새 키 없음).
  - **(2026-10-27 변경) CLONE/EXISTING 잠금 항목 — "무조건 없음" → "기본값일 때만 없음"**: 작성 화면에서 CLONE/EXISTING 은
    지도 편차·예외 구역·X표시·C가문 세부(제품 위치·상/중/하판)·3번·Map Option 이 잠긴다. 이전에는 상세 보기가 지도 편차·예외 구역·C가문 세부를,
    export 가 여기에 X표시까지 저장값과 무관하게 "없음"으로 내보내, 오류로 DB 에 기본값이 아닌 값이 들어가도 화면에서 알 수 없었다
    (예외 구역은 백엔드 `requires_sales_agreer()` 판정에도 쓰인다). 사용자 결정에 따라 "없음"은 **잠금 때문에 실제로 기본값일 때만** 보인다.
    - 기본값 판정(`RequestPage/constants.ts` — 상세 보기·export 공용 단일 출처):

      | 항목 | 기본값("없음") 조건 | 함수 |
      |---|---|---|
      | 지도 편차 | C가문 No: `map_change` 빈 값/변경 없음 + X·Y·사유 빈 값 · C가문 Yes: 북/남 모두 빈 값/변경 없음 + 리전 X·Y·사유 빈 값 | `isLockedMapDefault` |
      | 예외 구역 | `ea_change` 빈 값/변경 없음 + `ea_value` 빈 값 또는 기본값(300/500, 숫자 비교 — `isEaDefaultValue`) | `isLockedEaDefault` |
      | X표시 | `mshot_change` 빈 값/없음 + 이미지 3개 빈 값 | `isLockedMshotDefault` |
      | C가문 세부 | 제품 위치·상/중/하판 값 전부 빈 값(중판 사용 여부는 빈 값/미사용) | `isLockedProdcDetailDefault` |
      | 3번 | `inter` 가 YES 가 아님 | 호출부(`buildInterValue` 가 빈 값) |
      | Map Option | 잠기는 옵션 중 '적용'인 것이 없음 — TSV(4번)는 CLONE/EXISTING 에서도 고를 수 있어 판정에서 제외(같은 날 후속, `docs/REQUEST.md` 2026-10-27) | 호출부(`activeOptions` + `isMapOptionLockedWhenRegistered`) |

    - 기본값이 아니면 NEW 문서와 같은 칩·형식으로 저장값을 보여주고, 라벨 옆에 주황색 **"⚠ 잠긴 항목에 값 있음"**
      (`approval.locked_value_warning`, 툴팁 `approval.locked_value_warning_tooltip`, ko/en)을 붙인다(`PagedDetailView` `lockedValueMark`, `Chip` 의 `lockedWarning`).
      export 텍스트 시트는 값 앞에 `⚠ 잠긴 항목에 값 있음 — ` 를 붙인다(`addMapInfoSheet` 의 `withLockedMark`).
    - 직전 회차 대비 변경 강조(빨간 테두리·'이력 확인')는 종전 규칙 그대로다 — 저장값 칩은 NEW 와 같이 강조되고,
      회색 "없음" 칩(`PlaceholderChip`)에는 강조가 없다(이번 범위 아님, 사용자 결정). '모든 이력 확인' 창도 종전대로 저장값을 보여준다.
    - 정상 작성 문서(잠긴 칸 전부 기본값)는 화면·export 모두 변경 전과 같다. NEW·MAP 삭제·ADI CD 변경 문서도 영향 없다.
    - **X표시 표시 통일(같은 날 후속)**: 기본값일 때 X표시만 저장값 '없음'을 검은 굵은 글씨로 보여 다른 잠금 항목과 모양이 달랐다.
      이제 CLONE/EXISTING 이고 기본값이면 다른 잠금 항목과 같은 회색 "없음"(`fontSize 0.85rem` + `--text-muted` span)으로 보인다.
      `mshot_change` 가 빈 값이어도 CLONE/EXISTING 이면 카드를 그려 회색 "없음"을 보인다(이전에는 카드 자체가 사라졌다).
      NEW 문서의 X표시는 잠금 항목이 아니므로 종전대로 저장값 글씨다. 잠금 항목 6개(지도 편차·예외 구역·X표시·C가문 세부·3번·Map Option)의
      기본값 표시는 이제 모두 같은 회색 "없음" span 이다.
    - 테스트: `components/PagedDetailView.lockedDefault.test.tsx` (상세 보기 9건 + export 3건 — TSV 예외 포함).
- **(2026-11-10 추가) MAP 정보 탭 — '숫자 확인 필수' 카드**: 작성 화면 STEP2 의 '숫자 확인 필수'(`docs/REQUEST.md` 같은 날짜 항목 2개 참조)를
  **X표시 카드 바로 아래**에 카드로 보여준다 — `숫자 확인 필수`(해당 있음/해당 없음) · `숫자 확인 값`(없으면 `-`) · 첨부 사진.
  - 표시 조건(같은 날 후속 변경): `num_check === '해당 있음'` 이거나 사진이 1장 이상이고, MAP 삭제 문서가 아닐 때.
    숫자가 기준값 미만이라 사진이 없어도 '해당 있음'이면 카드에 해당 여부·숫자가 보인다. 해당 없음·필드가 없는 옛 문서는 카드가 없다.
  - 사진마다 `사진 N` 제목 + 이미지(클릭/🔍 → 기존 확대 보기 `zoomedImage`, 확대는 원본 비율).
    (같은 날 후속 — 사용자 결정 (a)) 사진 크기가 달라도 줄이 가지런하도록 모든 사진을 같은 크기 칸에 비율을 유지한 채 맞춘다
    (`object-fit: contain`, 남는 부분은 흰 여백).
    (같은 날 후속 — 사용자 결정) **한 줄에 2장**: 2열 그리드(`NUM_CHECK_IMG_COLUMNS = 2`, 열 폭은 카드 폭의 반), 칸 높이 고정
    (`NUM_CHECK_IMG_H = 320px`). 홀수 장이면 마지막 줄은 왼쪽 1칸만 찬다. 의뢰서 작성 화면은 그대로(3장 이상이면 한 줄에 자동 분할).
  - 역할 판정(`isR/isO/isP` …)이 모두 `true` 라 **모든 결재 경로·역할**에서 같은 카드가 보인다.
  - **이번 범위 밖(그대로)**: 회차별 변경 강조(빨간 테두리)·'이력 확인' 창, MAP 정보 export(엑셀)·메일 본문에는 이 사진이 들어가지 않는다.
  - 결재 판정 영향: 백엔드 `RequestDocument.MAP_INFO_FIELDS` 에 `num_check`·`num_check_value`·`num_check_images` 를 추가했다 → R/고정 후결자 합의 뒤 MAP 정보 잠금(PATCH 400)과
    O 재합의 생략(Case U) 비교 구간에 포함된다. 숫자·사진이 바뀌면 O 재합의가 생략되지 않는다. 결재선 생성 규칙은 바뀌지 않았다.
  - 테스트: `components/PagedDetailView.numCheck.test.tsx`(3건), `backend/api/tests.py` `MapInfoLockedFieldCoverageTest`(잠금·O 비교 3건 추가).
  - **(2026-11-11 변경)** `숫자 확인 값` 저장값이 숫자 → `'13 이상'`/`'9 이하'`(기준값 숫자 + 단어)로 바뀌어, 카드는 `formatNumCheckValue` 로
    i18n 문구를 보여준다(ko `13 이상`/`9 이하`, en `13 or more`/`9 or less`, 형식이 다르면 저장값 그대로). 사진은 '이상'일 때 최소 2장.
    결재 판정·`MAP_INFO_FIELDS`·결재선 생성은 바뀌지 않았다. 테스트 `PagedDetailView.numCheck.test.tsx` 4건. 상세는 `docs/REQUEST.md` 2026-11-11 항목.
- **(2026-11-13) 전체 export — 결재 경로 캡처 시트·`agent E` 시트 추가, 숫자 확인 필수 텍스트 행, 파일명 i18n**: 결재 이력 증빙·보관을 위해
  상세 모달 `📊 전체 export` 한 파일에 결재 경로까지 담고, 엑셀에서 빠져 있거나 번역되지 않던 항목을 바로잡았다(사용자 결정).
  - **시트 구성(전체 export, 모든 문서 유형 공통 13장)**:
    `의뢰 상세` → `의뢰 상세 (텍스트)` → `MAP 정보` → `MAP 정보 (텍스트)` → `JOB` → **`agent E`** → `OVL` → `OVL 정보` → `XXXXXX` → `BB`
    → `기타` → `기타 (텍스트)` → **`결재 경로`**. 상세 모달 탭 순서와 같다(`agent E` 만 탭이 없는 시트로 JOB 바로 뒤).
  - **결재 경로 — 캡처 이미지 1장만**(텍스트 시트 없음, 사용자 결정): `captureAllScreenshots()` 가 기타 탭 다음에 결재 경로 탭(`key: 'route'`,
    `ROUTE_PAGE_KEY`, `routeTabRef`)을 전체화면으로 캡처한다. 탭 화면 그대로라 **전 회차**(상신자·통보처·팀별 결재 이력)가 들어간다.
    `ExportAllScreenshots` 에 `route` 가 추가됐고, 캡처에 실패하면 다른 캡처 시트처럼 `request.export_capture_failed` 문구가 들어간다.
    결재 경로 탭에는 개별 export 버튼을 달지 않았다(범위 밖).
  - **`agent E` 시트(전체 export 전용)**: 항목/값 1행 — `Validation System` = 대상/비대상/해당없음. 판정은 상세 보기 JOB 탭과 같다
    (활성 J-layer 에 판정 키워드가 없으면 해당없음, 있으면 저장값, 저장값이 없으면 대상). 상신 값과 현재 값이 다르면 같은 칸에 줄을 바꿔
    `상신 시 A → 현재 B`, 변경자가 있으면 `<이름>, <YYYY-MM-DD HH:mm> 변경` 을 함께 담는다(화면 JOB 탭과 같은 문구). JOB 탭 개별 export 에는 넣지 않는다.
  - **MAP 정보 (텍스트) — 숫자 확인 필수**: 상세 보기 카드와 같은 조건(`num_check === '해당 있음'` 이거나 사진 1장 이상, MAP 삭제 문서 제외)에서
    X표시 행 바로 다음에 `숫자 확인 필수`(해당 있음/해당 없음)·`숫자 확인 값`(`formatNumCheckValue`, 없으면 `-`) 2행을 넣는다. 사진은 텍스트 시트에
    넣지 않는다(캡처 시트에 화면 그대로 들어간다). 개별 MAP 정보 export 에도 똑같이 적용된다(같은 `addMapInfoSheet`).
  - **파일명**: `<제목>_전체_<시각>.xlsx` 의 `전체` 하드코딩을 `request.export_all_file_suffix`(ko `전체` / en `All`)로 바꿨다.
  - **i18n 신규 키(ko/en 동시)**: `request.export_all_file_suffix`, `request.export_sheet_agent_e`(ko/en 모두 `agent E`).
  - **영향 파일**: `utils/detailExport.ts`, `components/PagedDetailView.tsx`, `pages/ApprovalPage.tsx`·`pages/HistoryPage.tsx`(캡처 기본값에 `route: null`),
    `locales/ko.json`·`en.json`. 결재 흐름·백엔드는 바뀌지 않았다.
  - **테스트**: `utils/detailExport.exportAll.test.ts`(시트 순서·결재 경로 캡처 실패 문구·파일명 ko/en·숫자 확인 3건·agent E 3건 = 10건),
    `components/PagedDetailView.exportAllCapture.test.tsx`(결재 경로 탭 캡처 후 원래 탭 복귀 1건). 변경 전 코드에서는 이 중 8건이 실패함을 확인했다.
  - **수동 확인**: 결재 현황 → 의뢰서 행 클릭 → 모달 우측 상단 `📊 전체 export` → 마지막 시트 `결재 경로` 에 결재 경로 탭 화면(전 회차)이,
    `JOB` 다음 `agent E` 시트에 Validation System 값이 보이면 정상. 숫자 확인 '해당 있음' 문서는 `MAP 정보 (텍스트)` 에 두 행이 보여야 한다.
- **(2026-11-13 후속) 전체 export 버튼 — 오류·진행 중 처리(규칙 J) + 일부 캡처 실패 경고**: 결재 현황·이력 두 화면에 똑같이 인라인으로 있던
  버튼을 공용 `components/ExportAllButton.tsx` 로 바꿨다(props: `doc`, `pagedDetailViewRef`, 결재 현황만 `colorFilters`).
  - **진행 중**: 클릭하면 끝날 때까지 버튼을 비활성화하고 라벨을 `📊 생성 중…`(`request.export_all_generating`)으로 바꾼다. 같은 틱 안의 연타는 `useRef` 로도 막아 한 번만 실행한다.
  - **오류**: 캡처·엑셀 생성 중 예외가 나면 오류 토스트 `request.export_all_error` 를 띄우고 버튼을 다시 켠다(파일은 받아지지 않는다).
  - **일부 캡처 실패**: 캡처 4장(의뢰 상세·MAP 정보·기타·결재 경로) 중 하나라도 `null` 이면 파일은 그대로 받고 경고 토스트
    `request.export_capture_partial_failed` 를 띄운다(실패한 시트에는 종전대로 `request.export_capture_failed` 문구). 상세 보기 핸들이 없으면 전부 실패로 본다.
  - **범위 밖(그대로)**: 탭 안 개별 export 버튼 7개(JOB/OVL/XXXXXX/BB/의뢰 상세/MAP 정보/기타)는 아직 오류·진행 중 처리가 없다.
    `captureAllScreenshots` 에 예외 시 탭·전체화면 복구(try/finally)는 넣지 않았다(`captureNode` 가 오류를 자체 처리해 예외가 나기 어렵다).
  - **i18n 신규 키(ko/en 동시)**: `request.export_all_generating`, `request.export_all_error`, `request.export_capture_partial_failed`.
  - **테스트**: `components/ExportAllButton.test.tsx` 5건(정상·일부 캡처 실패 경고·핸들 없음·exportAll 실패 오류 토스트·생성 중 비활성/1회 실행).
- **(2026-12-07) 상세 모달 '공정' 탭 신설 (P팀용, 기능은 추후 결정)**: P팀이 공정에 필요한 정보만 따로 보기 위한 탭이다(사용자 결정).
  이번에는 **탭의 틀만** 만들었고, 탭 안에 들어갈 항목은 사용자가 따로 정한다(그 전까지는 기타 탭처럼 회색 '없음' 카드 하나).
  - **위치·노출**: 탭 순서 = 의뢰 상세 · MAP 정보 · J-ayer · O-ayer · XXXXXX · 뼈찜 · **공정** · 기타 · 결재 경로. '기타' **바로 앞**이다.
    역할과 관계없이 **모든 사용자에게 보인다**(P팀 전용 노출 아님 — 사용자 결정 B안). 기타 탭과 같은 조건(`showMap`)이라 문서 유형과 무관하게
    항상 있다(탭 번호 고정). 결재 현황·이력 두 화면이 같은 `PagedDetailView` 를 쓰므로 양쪽에 함께 생긴다. 가이드 기능 키는 추가하지 않았다(사용자 결정).
  - **버튼**: 카드 제목 `공정`(`request.section_process`) 옆에 `📊 export` + `🕘 모든 이력 확인`. '모든 이력 확인'은 `AllHistoryTabKey` 에
    `'process'` 를 추가했고 비교 항목은 아직 없다(기타 탭과 같은 형태). 항목을 넣을 때는 `allHistSpecs.process.items` 에 추가한다.
  - **export**: 공정 탭 단독 export = `detailExport.ts` 의 `exportProcessInfoImage` — 캡처 시트 `공정` + 텍스트 시트 `공정 (텍스트)`(`addProcessInfoSheet`,
    지금은 `공정 / 없음` 한 줄). **전체 export** 는 `BB` 와 `기타` 사이에 `공정`·`공정 (텍스트)` 2장을 넣어 **15장**이 됐다
    (`의뢰 상세`·`(텍스트)` → `MAP 정보`·`(텍스트)` → `JOB` → `agent E` → `OVL` → `OVL 정보` → `XXXXXX` → `BB` → **`공정`·`공정 (텍스트)`** → `기타`·`(텍스트)` → `결재 경로`).
    `captureAllScreenshots()`·`ExportAllScreenshots` 에 `process` 가 추가됐다. 공정 탭 위치는 `key: 'process'`(`PROCESS_PAGE_KEY`)로 찾는다.
    전체 export 버튼의 '일부 캡처 실패' 경고 대상도 5장(의뢰 상세·MAP 정보·공정·기타·결재 경로)이 됐다.
  - **탭 인덱스 의존 코드**: 결재 경로 탭이 7→8번이 되어 `ApprovalPage.tsx` 의 `TOUR_PAGE_IDX.route` 를 8로 고쳤다(전체 가이드 투어의 결재 경로 단계).
  - **i18n 신규 키(ko/en 동시)**: `request.section_process` = "공정" / "Process".
  - **테스트**: `components/PagedDetailView.processTab.test.tsx` 6건(TE_P·MASTER·PL·TE_J 모두 기타 앞 공정 탭 + 결재 경로 8번 / 버튼·'없음' 표시 /
    전체 export 캡처에 공정 탭 포함 후 원래 탭 복귀). `utils/detailExport.exportAll.test.ts`(시트 순서 + 공정 시트 내용 1건 추가),
    `components/ExportAllButton.test.tsx`(`process` 필드) 갱신.
- **(2026-12-07 후속) 공정 탭 적용된 Map Option**: 공정 탭의 '없음' 자리에 **적용된 Map Option** 항목을 넣었다
  (처음 이름은 'Map Type' 이었으나 MAP 목적 필드 `map_type` 과 헷갈려 화면·환경변수·DB 필드·모듈·i18n 키 이름을 모두 바꿨다 — 사용자 결정). CLONE/EXISTING 은 의뢰서에서 Map Option 을
  고를 수 없어(TSV 제외) 실제 MAP 에 어떤 옵션이 적용됐는지 알 수 없었다 — MapName.AAA5 를 사용자가 정한 키워드 규칙으로 읽어 Map Option 처럼 보여준다.
  - **설정(.env, backend 재시작 필요)**: `APPLIED_MAP_OPTION_KEYWORDS` = `키워드:번호,키워드:번호`(예 `XYZ:3,ABC:5`). 키워드 하나에 번호 하나,
    번호는 1~11. `settings/base.py` 는 원문만 읽고 해석은 `api/applied_map_option.py` `parse_keyword_rules` 가 한다 — 형식 오류·범위 밖·중복 키워드(뒤 항목)는
    경고 로그 후 무시. 비우면 매칭 없음. `.env.example`·`.env.dev.example` 에 항목을 추가했다(`.env`·`.env.dev` 는 직접 값을 넣어야 한다).
  - **매칭(`match_options`)**: AAA5 를 `|` 로 나눈 각 값이 키워드와 **정확히 같을 때만**(앞뒤 공백 무시·대소문자 무관) 그 번호. 부분 일치는 쓰지 않는다
    (키워드 `1` 이 `12` 에 걸리지 않게 — 사용자 결정). System R 의 AAA5 검증(`check_map_options_aaa5`)과는 별개이며 그쪽은 바꾸지 않았다.
  - **기록 시점(`capture_snapshot`)**: 3구역이 열리는 `_advance_to_parallel` 에서 **회차마다 한 번** 기록하고 이후 바꾸지 않는다(재상신 회차는 새로 기록). 단 화면에 보이는 번호는 (2026-12-09) 지금 규칙으로 다시 매칭한 값이다(아래).
    일반·Only MAP(2구역 R·RV·RS 합의 완료 시), 'Overlay만 변경' 단독(PL 합의 직후), R 생략 재상신 회차가 모두 이 지점을 지난다.
    MapName 행은 System R 과 같은 `find_map_name_entry(라인, 제품)`. **MAP 삭제·ADI CD 변경은 기록하지 않는다**(화면 '해당 없음').
  - **행이 없을 때**: 일반·Only MAP 은 System R 이 행이 생길 때까지 RS 를 대기로 둬 3구역이 열리지 않는다(2026-12-07 재현 확인).
    RS 가 없는 'Overlay만 변경' 단독·MASTER 의 RS 수동 합의·System R 도입 전 문서에서만 행 없이 3구역이 열릴 수 있고, 그때는
    `status: no_entry`(화면 'MAP 정보 없음')로 기록하고 끝낸다 — 나중에 행이 생겨도 다시 채우지 않는다(사용자 결정 a).
  - **저장**: `RequestDocument.applied_map_option_snapshots` (JSONField, `null=True` — blue/green 배포 중 이전 코드의 INSERT 호환, 마이그레이션 `0072`)
    = `{"<회차>": {status: matched|no_entry, aaa5, options: [번호], partid, captured_at}}`. 문서 응답에 읽기 전용으로 내려간다.
  - **화면(`PagedDetailView` 공정 탭, `utils/appliedMapOption.ts`)**: 현재 회차(결재 단계의 가장 큰 회차) 기록을 보여준다 — MAP 정보 탭 Map Option 과
    같이 **적용된(매칭된) 번호만** 파란 태그로 보이고 적용되지 않은 번호는 그리지 않는다. 매칭이 0개면 "없음". 아래에 기록 시각·AAA5 원본. 현재 회차 기록이 없으면 "3구역이 열리면 표시됩니다",
    MAP 삭제·ADI CD 변경은 "해당 없음", 행 없음 기록은 "MAP 정보 없음". 지난 회차 값은 현재 회차 자리에 보여주지 않는다.
  - **export**: `공정 (텍스트)` 시트가 `적용된 Map Option | <켜진 옵션 라벨 나열 / 없음 / 대기 / 해당 없음 / MAP 정보 없음>` 한 행이 됐다(개별·전체 export 공통).
  - **모든 이력 확인**: 공정 탭은 detail 이력이 아니라 **기록이 있는 회차끼리**(회차 번호 순, `processRoundSnaps`) 적용된 Map Option 값을 비교한다.
    `TabHistorySpec.items` 가 회차 스냅샷도 받도록(`(d, r)`) 넓혔다 — 다른 탭은 `d` 만 쓰므로 동작이 같다.
  - **i18n 신규 키(ko/en 동시)**: `request.applied_map_option_title`(ko '적용된 Map Option' / en 'Applied Map Option')·`applied_map_option_pending`·`applied_map_option_not_applicable`·`applied_map_option_no_entry`·`applied_map_option_captured`.
  - **가이드 기능 키**: 추가하지 않았다(사용자 결정).
  - **(2026-12-08) AAA8 매칭 추가**: 특정 옵션 정보가 외부 MAP 이름 테이블의 **AAA8** 컬럼(숫자 1개)으로 따로 들어온다(사용자 설명).
    - **컬럼**: `MapName` 에 `AAA7`·`AAA8`(`CharField(200)`, null 허용) 추가 — 미배포 마이그레이션 `0072` 에 함께 넣었다(사용자 결정, 0073 을 만들지 않음).
      스케줄러 MAP 이름 동기화(`MAP_NAME_COLUMNS`·외부 DB SELECT)에 두 컬럼을 더했고, AAA5·AAA6 처럼 WHERE 조건에는 넣지 않는다(빈 값도 NULL 로 저장).
      **AAA7 은 저장만** 하고 쓰는 곳이 없다.
    - **매칭(`match_aaa8`)**: 같은 `APPLIED_MAP_OPTION_KEYWORDS` 규칙을 쓴다(별도 환경변수 없음 — 사용자 결정 b). AAA8 과 키워드가 둘 다 정수 형태면
      **숫자로 비교**한다(`03` = `3` = `3.0` — 외부 숫자 컬럼에 NULL 이 섞이면 `3.0` 으로 올 수 있다). 정수 형태가 아니면 AAA5 처럼 대소문자 무관 정확 일치.
      AAA5 매칭(`match_options`)은 바꾸지 않았다(앞자리 0 무시 없음).
    - **기록**: `options` = AAA5 매칭 ∪ AAA8 매칭(오름차순·중복 없음). 기록에 `aaa8` 원본을 더했다(행 없음 기록은 `''`). 이미 기록된 회차는 다시 계산하지 않는다
      — 배포 후 새로 3구역이 열리는 회차부터 반영된다(사용자 확인).
    - **화면**: 공정 탭 기록 시각 줄이 `<시각> 기록 · AAA5: <원본> · AAA8: <원본>` 이 됐다(i18n `request.applied_map_option_captured` ko/en 문구 변경). AAA8 이 없던 이전 기록은 `-`.
      export·'모든 이력 확인'은 옵션 라벨만 쓰므로 바뀌지 않는다. System R 의 AAA5 검증(`check_map_options_aaa5`)도 바꾸지 않았다.
    - **테스트**: `AppliedMapOptionSnapshotTest` 5건 추가(숫자·문자 매칭, AAA5 합집합, AAA8 단독·중복, NULL·규칙 밖 값, 행 없음 aaa8 빈 값),
      `DcqSyncSkipUnchangedTest`·`SyncFormOptionsSystemRHookTest` 의 MapName 컬럼에 AAA7·AAA8 반영, 프론트 `PagedDetailView.processTab.test.tsx` 1건 추가(AAA8 원본 표시)·기존 1건에 `AAA8: -` 검증.
  - **(2026-12-09) 화면은 '지금 등록된 규칙'으로 다시 매칭 + 기록 시각 줄 삭제 + 확인 대상 안내 문구**(사용자 결정)
    - **의도(사용자)**: 기록 시각·AAA5·AAA8 원본 줄은 사용자에게 헷갈리기만 한다. 대신 어떤 번호를 확인하는지 알려 줘야 화면에 없는 번호가
      '미적용'인지 '확인 대상 아님'인지 헷갈리지 않는다. 나중에 키워드(예 `ECC:9`)를 추가하면 **이미 기록된 요청서에도 9번이 보여야 한다**.
    - **다시 매칭(위 '기록 시점'의 '이후 바꾸지 않는다'를 화면 기준으로 바꿈)**: 문서 상세 응답(`RequestDocumentSerializer`)의 `applied_map_option_snapshots`
      는 **DB 기록의 AAA5·AAA8 원본을 지금 `APPLIED_MAP_OPTION_KEYWORDS` 로 다시 매칭한 `options`** 를 내려준다(`applied_map_option.rematch_snapshots`).
      DB 기록 자체는 바꾸지 않는다(3구역 진입 시 1회 기록 그대로). 키워드를 지우면 그 번호도 기존 요청서에서 빠진다.
      `no_entry`(MAP 정보 없음) 기록은 원본이 없어 그대로, `aaa8` 키가 없는 2026-12-08 이전 기록은 AAA5 만으로 매칭한다.
      **다시 매칭하는 값은 3구역 진입 때 저장한 AAA5·AAA8 원본**이며 지금 MapName 테이블을 다시 읽지 않는다.
      화면 태그·export·'모든 이력 확인'은 모두 이 응답을 쓰므로 함께 맞춰진다. System R 의 AAA5 검증(`check_map_options_aaa5`)은 이 규칙을 쓰지 않아 무관하다.
    - **등록 번호 필드**: 같은 응답에 읽기 전용 `applied_map_option_registered`(지금 규칙의 번호, 중복 없이 오름차순, 예 `[4, 6, 9]` — `registered_options`) 추가.
      규칙은 직렬화기 단위로 한 번만 해석한다. 목록 응답에는 싣지 않는다(원래 스냅샷도 상세 응답에만 있다).
    - **화면**: 기록 시각·AAA5·AAA8 원본 줄을 없앴다(데이터는 계속 기록된다). '적용된 Map Option' 제목 아래에 **모든 상태**(기록 있음·대기·MAP 정보 없음·해당 없음)에서
      안내 문구를 보인다 — `<등록 번호 라벨들> 옵션의 적용 여부를 보여줍니다`(예 '4번, 6번, 9번 옵션의 적용 여부를 보여줍니다'), 등록된 번호가 없으면
      '확인 대상 옵션이 등록되지 않았습니다'(`utils/appliedMapOption.formatAppliedMapOptionScope`). 환경변수 이름은 화면에 적지 않는다(사용자 결정).
    - **i18n(ko/en 동시)**: 추가 `request.applied_map_option_scope`·`applied_map_option_scope_empty`, 삭제 `request.applied_map_option_captured`(쓰는 곳 없음).
    - **가이드 기능 키**: 추가하지 않았다(사용자 결정).
    - **테스트**: 백엔드 `AppliedMapOptionSnapshotTest` 4건 추가(키워드 추가 시 기존 기록 다시 매칭·no_entry 유지·aaa8 없는 이전 기록·DB 불변 / 키워드 삭제 /
      규칙 없음 / AAA8 다시 매칭·빈 기록), 프론트 `PagedDetailView.processTab.test.tsx` — AAA5·AAA8 줄 검증을 '보이지 않는다'로 교체, 안내 문구 상태별 4건·미등록 2건 추가.
  - **테스트**: 백엔드 `AppliedMapOptionSnapshotTest` 10건(규칙 해석·정확 일치·RS 판정/R 합의 각각으로 3구역 진입 시 기록·규칙 없음·'Overlay만 변경' 행 없음·
    회차당 1회/새 회차·MAP 삭제/ADI 제외·NULL 컬럼·API 읽기 전용), 프론트 `PagedDetailView.processTab.test.tsx`(적용된 Map Option 7건 추가 — 적용된 번호만 표시·0개면 없음 포함·기존 '없음' 검증 교체),
    `detailExport.exportAll.test.ts`(공정 텍스트 시트 4건 추가·기존 '없음' 검증 교체).

---

## 8. 전체 가이드(투어) 모드

`/approval?embed=tour` 진입 시 실데이터 API 대신 샘플 시드(`frontend/src/pages/approvalTourSeed.ts`)로 결재 현황을 시연한다(평상시 동작 무영향).

- **시드**: 문서 3건 — A(R 합의 후 병렬 진행, 목록 2행 분기, **재상신 이력 1건 포함** → 상세에서 변경 필드·행 강조) / B(PL 검토 중, 단일 행) / C(R 담당자 지정 대기, 단일 행). `MY`(내 결재) 필터는 사용자 역할과 무관하게 `TOUR_APPROVAL_MY_IDS`(A·C)로 고정한다. 지정하기 시연용 샘플 팀원은 `TOUR_ASSIGN_MEMBERS`.
  - 문서 A 병렬 상태: 경로1은 **P 검토중 / J 대기**(P→J 순차라 J 단계는 아직 미생성), 경로2는 **O 검토중**(담당자 지정). P·J 동시 검토중으로 보이지 않게 한다.
- **결재 경로 다이어그램**: `frontend/src/components/ApprovalRouteDiagram.tsx`. **전체 가이드의 첫 단계(독립 컴포넌트)로 분리**되어, 결재현황 페이지(iframe)에는 더 이상 렌더하지 않는다. 최종 경로 `제품담당자→검토→RFG→[경로1 PHPSI]∥[경로2 JOB]∥[경로3 OVL(+EUV)]∥[후결자]→완료`(2026-08 J 분리 반영)와 조건(EUV(E) 단계는 plel 존재 시에만 진행되며 Validation System 대상/비대상 판정을 확인·Only MAP은 R까지·반려 시 처음 PL 검토부터 새 회차로 재상신)을 안내한다(2026-08 반려 상태 철회 제거로 문구 수정). 박스는 약어(code) 없이 **이름(label)만** 표시하며, 완료 박스만 현재처럼 `✓ + 완료`를 유지한다.
- **지정하기 시연(실제 기능과 동일)**: 운영 지정 UI를 **검색 선택 칸(입력칸→후보 목록→항목 클릭, Case K-5)+확인/취소**로 통일했고, 투어도 동일 UI를 쓴다. `open-assign`이 커서로 각 요소를 **실제 클릭**(지정하기→검색 칸 클릭으로 목록 펼침→첫 후보 선택→확인). '확인' onClick은 `handleAssign`을 호출하며, 투어 모드에서는 `handleAssign`/`handleLoadTeamMembers`가 API 대신 **로컬 상태로 담당자를 배정**(샘플 `TOUR_ASSIGN_MEMBERS`)하고 토스트(`approval.assign_success`)를 띄운다. 배정 후 `assignee_loginid`가 채워져 지정 UI가 사라진다(실제 동작과 동일). 캡션은 **상단(topCaption)**으로 띄워 하단 footer 지정 UI를 가리지 않는다.
- **명령 수신**(부모 모달 → iframe `postMessage`): `tour-reset` · `my-filter`/`all-filter` · `open-detail`(대표 문서 A
  제품(조합법-제품-조리법) 칸 클릭→상세, 2026-08 전엔 제목 클릭) · `open-assign`(문서 C 상세→지정하기→검색 칸→후보→확인까지 실제 배정) · `open-rowdiff`(문서 A J-ayer '이력 확인'→변경 전/후 모달) · `page-jayer`/`page-route`(상세 탭 이동, MASTER 기준 인덱스 2/5) · `pause`/`resume`.
- **`data-tour` 앵커**(투어 전용): `approval-stage`(현재 단계 컬럼·문서 A 행) · `approval-doc-title`(제품(조합법-제품-조리법)
  칸 — 2026-08 컬럼 분리 전엔 제목 칸에 달았다, 이름은 하위 호환으로 유지) · `assign-btn`(지정하기 버튼) ·
  `assign-select`(담당자 검색 칸) · `assign-option`(첫 후보 항목) · `assign-confirm`(확인 버튼) · `jayer-hist-btn`(이력 확인 버튼).
- **시연 순서**: 소개 → MY 필터 → 현재 단계·메일 발송 안내(목록 컬럼) → 지정하기(문서 C, 실제 검색 칸→후보→확인 배정까지) →
  제품(조합법-제품-조리법) 칸 클릭(커서)으로 상세(문서 A) 열기 → 결재 경로 탭(팀별·회차별 이력) → J-ayer export 안내 →
  재상신 변경 행 강조 → 이력 확인 모달. (큰 결재 경로 다이어그램은 별도 첫 단계로 분리.) export 설명은 J-ayer만 한다.
- 상세 모달은 투어에서 `PagedDetailView`에 `role="MASTER"`를 넘겨 모든 페이지가 보이도록 한다.
- **권한관리 단계**는 iframe이 아니라 컴포넌트형 데모(`PermissionUserGroupDemo`)로 전체 가이드에 포함된다 — 자세한 내용은 `docs/전체가이드.md`의 "컴포넌트형 단계 공통 / 권한관리" 참고.

---

## 9. 의뢰서 공유 그룹 (임시저장 + 상신 이후)

임시저장(`status='draft'`) 문서는 **작성자 본인 + 문서에 지정된 공유 그룹의 멤버 + MASTER** 에게만
보인다. 그 외 상태(상신/반려/완료)는 종전대로 전원에게 노출된다.

(2026-10-27) 공유는 **상신 이후에도 이어진다** — 공유 그룹 멤버는 진행 중·반려·중단 문서에서도 의뢰자와
같은 기능을 쓰고(§9-2), 회차마다 실제로 상신한 사람이 결재 경로에 남는다(§9-5).

### 9-1. 공유 대상은 '그룹 1개' (2026-08 정책 변경)

예전에는 "작성자와 **아무 그룹이나** 공유하면 볼 수 있다"였다. 그래서 그룹을 3개 가진
사용자의 임시저장은 **세 그룹 전원**에게 노출됐다. 이제 작성자가 문서마다 그룹 하나를
지정해야 하고, 지정하지 않으면 아무에게도 공유되지 않는다.

- 필드: `RequestDocument.shared_group` (FK → `UserGroup`, null 허용, `SET_NULL`, 마이그레이션 `0017`)
- 지정 UI: **결재 현황 → 의뢰서 행(또는 상세 모달) → `👥 그룹 지정`** → 내가 속한 그룹 중 1개 선택 / '공유 안 함'
  - (2026-10-27) 임시저장뿐 아니라 **진행 중·반려·중단** 문서에도 버튼이 보인다. **결재 완료(approved)만 제외**.
- 지정 API: `POST /api/documents/{id}/set-shared-group/` body `{"group_id": <id>|null}`
  - 인가: **의뢰자 본인 또는 MASTER 만**. 공유 그룹 멤버는 문서를 수정·상신할 수는 있어도 공유 범위는 못 바꾼다.
  - (2026-10-27) 결재 완료(approved) 문서는 400(`_SHARED_GROUP_LOCKED_STATUSES`). 그 외 상태는 모두 지정·변경·해제 가능.
  - 상신(submit)·재상신은 `shared_group` 을 건드리지 않으므로 임시저장 때 지정한 그룹이 그대로 이어진다.
  - 지정 가능한 그룹은 **호출자가 멤버인 그룹**뿐(남의 그룹에 문서를 밀어 넣을 수 없다).
  - serializer 에서 `shared_group` 은 **read-only** — 전체 저장(PUT/PATCH)에 값이 빠져 공유가 초기화되는 것을 막는다.
- 조회 구현: `RequestDocumentViewSet.get_queryset`(`backend/api/views.py`)
  ```python
  qs.filter(~Q(status='draft') | Q(requester=user) | Q(shared_group_id__in=my_group_ids))
  ```
  - `my_group_ids` = 호출자가 멤버인 `UserGroup` id 집합(`user.member_groups`).
  - MASTER 및 비인증(개발 모드)은 전체 조회.

### 9-2. 공유 그룹 멤버가 할 수 있는 것

(2026-10-27) 상신 이후에도 **의뢰자 기능 전부**를 함께 쓴다. 판정은 `doc_permissions.acts_as_requester`
(의뢰자 본인 **또는** 문서 공유 그룹의 멤버) 하나로 모았다. 삭제·공유 그룹 변경만 예외다.

| 동작 | 공유 그룹 멤버 | 근거 |
|---|---|---|
| 조회 | ✅ | `get_queryset` |
| 수정 · 임시저장 | ✅ | `can_edit`(draft 분기) |
| 상신 · 재상신(반려 후) | ✅ | `submit`/`resubmit` 의 `can_edit` 인가 |
| 수정 후 즉시 재상신(PL 검토 단계, 중단요청 없이) | ✅ (2026-10-27) | `can_requester_resubmit`, `can_edit`(under_review 분기) |
| 중단 요청 · 중단 요청 취소 | ✅ (2026-10-27) | `can_request_pause`, `cancel_pause` |
| 중단 문서 수정 · 재개 | ✅ (2026-10-27) | `can_edit`(pause 분기), `can_resume` |
| 결재 경로 변경 | ✅ (2026-10-27) | `change_route` |
| 후결자 추가·제거 | ✅ (2026-10-27) | `_can_manage_post_approver` |
| Validation System · Partial Shot 수정 | ✅ (2026-10-27) | `update_validation_system`, `update_partial_shot` |
| 철회(요청·즉시삭제) | ✅ | `can_withdraw` — 확정 시 문서가 삭제된다(Case J) |
| 반려 메일 수신 | ✅ (2026-10-27) | `mailer.resolve_reject_recipients` — `docs/MAIL.md` §3.1 |
| **삭제** | ❌ | `can_delete` — 의뢰자 / 지정 PL / MASTER 만 (2026-10-27 재확인: 유지) |
| **공유 그룹 변경** | ❌ | `set_shared_group` — 의뢰자 / MASTER 만 |

- 프론트 노출: 서버가 문서마다 `can_act_as_requester`(의뢰자 본인 또는 공유 그룹 멤버, **MASTER 미포함**)를
  내려준다. 결재 현황(`ApprovalPage.tsx` `actsAsRequester`)이 Validation System·Partial Shot 수정, 결재 경로 변경,
  중단 요청 취소, 후결자 관리 버튼을 이 값으로 연다(MASTER 허용 여부는 버튼마다 종전 그대로). 중단 요청·재개·
  즉시 재상신 버튼은 종전대로 `can_request_pause`/`can_resume`/`can_requester_resubmit` 을 본다.
- 공유 그룹이 지정되지 않은 문서는 그룹 멤버라도 아무 권한이 없다(`acts_as_requester` 가 False).

### 9-3. 의뢰자는 최초 작성자로 고정

그룹원 B가 A의 임시저장을 수정·상신해도 **의뢰자는 A** 다.
- 백엔드: `RequestDocumentSerializer.update` 가 `requester_name/_email/_department` 를 무시하고,
  `requester` FK 는 `perform_create` 에서만 설정되므로 수정 시 바뀌지 않는다.
- 프론트: `RequestPage` 가 편집 모드 진입 시 원본 의뢰자를 `originalRequesterRef` 에 보관해 그대로 다시 보낸다.

- 테스트: `backend/api/tests.py::DraftVisibilityTest`, `::SharedGroupDraftTest`
- ⚠️ 마이그레이션 시 기존 draft 는 전부 `shared_group=null` → **작성자 본인·MASTER 에게만** 보이게 된다
  (데이터 손실은 없고 노출 범위만 좁아진다). 계속 공유하려면 작성자가 다시 지정해야 한다.

### 9-3a. 그룹 생성자 계정이 삭제되면 (2026-10-27 추가, B-31)

예전에는 `UserGroup.creator` 가 `CASCADE` 라 생성자 계정이 삭제되면 그룹이 통째로 사라졌고,
그 그룹에 공유한 임시저장은 공유가 조용히 끊겼다(`shared_group` → null). 이제 사용자 삭제
(`DELETE /api/users/{id}/`, `UserViewSet.destroy`)가 삭제 **직전에** 그 사용자가 만든 그룹을 넘긴다.

- 새 생성자: 남은 멤버 중 **무작위 1명**. 그룹 이름·멤버·임시저장 공유는 그대로 유지된다.
- 남은 멤버가 없으면(생성자 혼자) 그룹은 함께 삭제된다.
- 새 생성자에게 같은 이름의 그룹이 있으면 ` (2)`, ` (3)`… 접미사가 붙는다.
- 이관과 삭제는 한 트랜잭션 — 삭제가 실패하면 이관도 되돌아간다.
- 마이그레이션 없음(`on_delete` 는 그대로 `CASCADE`). **사용자 삭제 경로를 새로 만들면 같은 이관을 반드시 거쳐야 한다.**
- 주소록(`AddressBook.owner`)은 본인 전용이라 이관하지 않고 함께 삭제된다.
- 화면: 권한 관리의 사용자 삭제 확인 창이 "계정 삭제 · 그룹은 남은 멤버에게 이관 · 주소록 삭제"를 안내하고,
  삭제 후 그룹 탭을 다시 불러온다.
- 테스트: `backend/api/tests.py::GroupCreatorTransferOnUserDeleteTest`

### 9-3b. 처리할 결재가 남은 사용자의 삭제·역할 변경 차단 (2026-12-28 추가, B-30)

검토자 계정을 지우거나 '권한 없음'으로 바꾸면 의뢰서가 처리할 수 없는 사람을 계속 기다렸다. 이제 권한 관리의
**사용자 삭제**(`DELETE /api/users/{id}/`)와 **역할 변경**(`POST /api/users/{id}/assign-role/`)은 처리할 결재가 남아 있으면
**400** 으로 막고, 의뢰서 제목과 단계를 최대 3건(나머지는 '외 N건') 안내한다. **MASTER 도 똑같이 막힌다**.

- 대상: `under_review`·`pause` 의뢰서의 **현재 회차 대기 단계** 담당자. 반려·완료 문서와 지난 회차의 대기 단계는 보지 않는다.

| 남은 단계 | 처리 | 먼저 할 일 |
|---|---|---|
| PL·SA·PA | 막음 | 본인 합의, 또는 '결재 경로 변경'으로 교체 |
| R | 막음 | 본인 합의, 또는 MASTER 재지정(`assign-step`) |
| EV | 막음 | 본인 합의, 또는 MASK 검토자 교체 |
| RV·PV·QV·RA | 막음 | 본인 합의, 또는 MASTER 대리 합의 |
| P·Q·J·O·E(검토중 선점) | 막지 않음 | 같은 팀이 이어서 처리할 수 있다 |

- **아직 단계가 열리지 않은 제품 후결자**(`detail.post_approvers`)도 막는다 — 계정이 없으면 `mailer.product_post_approver_users` 가
  조용히 빼서 필수 후결 단계(PA)가 아예 생기지 않았다. MAP 삭제·ADI CD 변경은 후결자가 없어 제외한다.
- 허용하는 역할 변경: MASTER 로 변경(결재가 멈추지 않음), 같은 역할, **'권한 없음' 사용자에게 역할 부여**(이미 멈춘 결재를 푸는 방법).
- 고정 R 후결자는 대기 단계가 하나라도 있으면 삭제·역할 변경이 막힌다. 후결 단계가 열리기 전인 의뢰서까지는 확인하지 않는다.
- 이 변경 이전에 담당자 없이 남은 단계는 풀리지 않는다 — PL 검토 단계는 작성자의 '수정 후 재상신', 그 밖에는 MASTER 대리 합의로 푼다.
  '결재 경로 변경'으로 새 PL 을 추가하는 것만으로는 담당자 없는 단계가 남아 진행되지 않는다.
- 구현: `backend/api/views.py` `pending_approval_documents`·`pending_approval_block_response`. **사용자 삭제·역할 변경 경로를 새로 만들면
  같은 검사를 반드시 거쳐야 한다. 담당자·검토자 단계(agent)를 새로 만들면 `PENDING_APPROVAL_STAGE_LABEL` 에도 추가한다**
  (Q 단계와 동시에 개발돼 QV 가 한 번 빠졌다). 마이그레이션 없음. 화면은 서버 문구를 토스트로 보여 준다.
- MASTER 가 '+ 사용자 추가'로 다른 역할의 사람을 옮길 때도 같은 검사를 거치며, 실패한 사람마다 `이름: 이유` 알림을 띄운다
  (`PermissionPage.tsx` `handleSubmit`, `permission.add_fail_reason`). 일부만 실패하면 성공·실패 인원 알림도 함께 나오고, 실패한 사람만 선택된 채 창이 남는다.
- 테스트: `backend/api/tests.py::PendingApprovalUserGuardTest`, `frontend/src/pages/PermissionPage.addUserReason.test.tsx`

### 9-3c. 마지막 MASTER 의 삭제·역할 변경 차단 (2026-12-28 추가)

MASTER 역할은 MASTER 만 줄 수 있어, 하나뿐인 MASTER 가 자기 역할을 바꾸거나 계정을 지우면 화면에서 되돌릴 수 없었다(DB 직접 수정 필요).
이제 MASTER 가 한 명뿐이면 그 사람의 **삭제**와 **역할 변경**을 **400** 으로 막고, 먼저 다른 사용자를 MASTER 로 지정하라고 안내한다.
두 명 이상이면 그대로 허용한다.

- 처리할 결재가 남은 MASTER 는 §9-3b 안내가 먼저 나온다.
- 구현: `backend/api/views.py` `last_master_block_response`. 트랜잭션 안에서 MASTER 행을 `select_for_update` 로 잠그고 세므로,
  두 MASTER 가 동시에 서로를 내려도 한쪽만 성공한다(sqlite 는 행 잠금이 없어 자동 테스트로는 확인되지 않는다 —
  MariaDB 10.11 에서 동시 요청 80회로 확인: 잠금이 없으면 70회 0명, 있으면 모두 1명).
- 계정이 회사에서 사라지는 경우까지 막지는 못하므로 MASTER 는 두 명 이상 두는 것을 권장한다.
- 테스트: `backend/api/tests.py::LastMasterGuardTest`

### 9-5. 회차별 실제 상신자 (2026-10-27 추가)

의뢰자(`requester`)는 최초 작성자로 고정되지만(§9-3), 공유 그룹 멤버가 상신·재상신할 수 있으므로
**"그 회차를 누가 올렸는가"** 를 따로 남긴다.

- 모델: `RoundSubmission`(`backend/api/models.py`, 마이그레이션 `0056_roundsubmission`) —
  `document`·`round`·`submitter`(FK, SET_NULL)·`submitter_name`·`submitter_email`·`submitted_at`, (document, round) 유일.
- 기록: `submit`(1회차) / `resubmit` / `requester-resubmit` 이 실제 호출자를 기록한다
  (`RequestDocumentViewSet._record_round_submission`, 같은 회차를 다시 기록하면 덮어쓴다).
  `resume`(재개)·`direct-approve`(이력 바로 등록)는 새 회차를 만들지 않거나 상신이 아니므로 기록하지 않는다.
- 응답: 상세 `GET /api/documents/{id}/` 의 `round_submitters`
  `[{round, submitter_loginid, submitter_name, submitter_email, submitted_at}]` (목록 응답에는 없다).
- 화면: 의뢰 상세 모달 **'결재 경로' 탭 → '상신자' 행**이 회차마다 실제 상신자 이름·이메일·상신 시각을 보여준다
  (`PagedDetailView.tsx` `getRoundSubmitter`). 예) 1회차 A 상신 → 반려 → B(공유 그룹 멤버) 수정·재상신
  → **1회차 A / 2회차 B**. **결재 현황 목록의 의뢰자는 계속 A** 다.
- 기록이 없는 회차(이 기능 이전 문서·비인증 상신)는 종전대로 **의뢰자**로 표시하고, 날짜도 종전 규칙
  (1회차 PL 단계 생성 시각, 이후 회차 R 단계 생성 시각)을 쓴다. 기록이 있으면 날짜는 **기록된 상신 시각**이다
  — R 이 아직 열리지 않았거나 생략된 회차도 날짜가 비지 않는다.
- 테스트: `backend/api/tests.py::SharedGroupAfterSubmitTest`, `frontend/src/components/PagedDetailView.roundSubmitter.test.tsx`

### 9-6. '공유' 탭 (2026-10-27 추가)

내가 멤버인 나만의 그룹에 공유된 문서를 모아 본다. **의뢰자 무관**(내가 공유한 문서도 포함).

- 판정: 서버가 문서마다 내려주는 `is_shared_with_me`(문서 `shared_group` 이 호출자가 멤버인 그룹인가).
- 결재 현황: MY 탭 바로 옆 `공유` 탭(`SHARED_FILTER`, i18n `approval.filter_shared`). 결재 현황 목록이 원래
  결재 완료 문서를 빼므로 임시저장·진행 중·반려·중단 문서가 대상이다.
- 홈 '나의 의뢰 현황': 전체/상신함/결재함 옆 `공유` 필터(i18n `home.filter_shared`). MY 판정(`isMyDocument`)과
  별개로 미완료 문서 중 `is_shared_with_me` 인 것을 모은다(`sharedDocs`) — 상신 오래된 순, 최대 5건.

### 9-4. 하이라이트 가이드 투어 (2026-08-17 추가)

결재 현황(`ApprovalPage.tsx`) 페이지 제목("결재 현황") 옆에 새 "영상 가이드" 배지를 추가했다.
클릭하면 RequestPage/PermissionPage에서 쓰는 범용 스포트라이트 엔진(`components/StepGuideTour.tsx`)을
재사용해 2개 그룹을 순서대로 강조한다:

1. **`👥 그룹 지정` 버튼** — (2026-10-27부터 결재 완료 전 모든 상태에서 보이지만) 시연은 임시저장 문서로 하므로, 실제 목록(`allDocs`/`docs`)은 건드리지
   않고 상세 모달(`selected`)만 `makeShareGuideDemoDoc()`(가짜 임시저장 문서, id=-1)로 열어서 보여준다.
2. **그룹 지정 모달** — 위 가짜 문서로 `handleShareClick`을 그대로 호출해 실제 공유 모달을 연다. 목록에
   뜨는 그룹은 **호출자가 실제로 속한 그룹**(진짜 `userGroupsAPI.list()` 결과)이라 데모지만 내용은 진짜다.

투어를 열 때 `selected`·`modalOpen`·`pageIdx`·`shareModalOpen`·`shareDoc`·`shareGroupId`·`myGroups`를
스냅샷해 두고, 그룹 전환·종료 시 항상 복원한다(`filter`/`allDocs`/`docs`는 아예 건드리지 않음 — 이 값을
바꾸면 `fetchDocs`가 재실행돼 실제 목록을 덮어써 버리기 때문에 상세 모달 경로만 이용했다.
2026-12-18부터 `filter` 변경은 서버 재조회 없이 `allDocs` 를 다시 거르기만 한다, §3.1.4).

⚠️ **부수 발견 및 수정**: `.modal-overlay`(z-index 2000, `topLevel` 3000)가 `.step-guide-tour-overlay`
(기존 z-index 1000)보다 높아, 모달이 열린 상태에서 투어를 켜면 스포트라이트·캡션이 모달 뒤에 가려져
보이지도 클릭되지도 않는 문제가 있었다. `step-guide-tour-overlay`의 z-index를 3500으로 올려 항상 모달
위에 뜨도록 고쳤다(`styles/global.css`) — RequestPage·PermissionPage의 기존 투어는 열려 있는 모달과
동시에 쓰인 적이 없어 지금까지 드러나지 않았던 문제다.

- i18n: `guide.tour.approvalShare.groups.g1/g2` ko/en 동시 추가.
- 영향 파일: `pages/ApprovalPage.tsx`, `styles/global.css`, `locales/ko.json`·`en.json`.
- 검증(2026-08-17, 원격 세션·Docker 없이): `tsc --noEmit` 22개(신규 0) / `react-scripts test` 8 suites
  201건 통과(단, `draftRoundTrip.test.tsx`의 Only MAP 단계잠금 테스트 1건은 이번 변경과 무관하게 간헐적으로
  실패하는 기존 플레이키 테스트로 확인 — 격리 실행 시 3회 중 2회 통과, 실패해도 항상 같은 단정문
  `expect(buttonWith(c, '📤')).toBeDefined()`에서만 걸림). 실제 브라우저(Playwright)로 배지 클릭 →
  그룹 지정 버튼 강조 → 공유 모달 강조 → 닫기 후 원래 화면(실제 목록·필터)으로 정확히 복원되는 것 확인.

---

## 10. J 단계 검토 항목 (2026-08)

의뢰 상세 모달 **'J-ayer 정보' 탭 안의 서브탭**(`JOB Layer 목록` / `검토 항목`)이다.
결재선(`ApprovalStep`)과는 완전히 분리돼 있어 **결재 경로 탭·결재 현황 목록·상태 배지에는
전혀 나타나지 않는다.** 항목이 모두 완료돼도 J 단계가 자동 합의되지 않고, 반대로 항목이
남아 있어도 합의할 수 있다.

### 10-1. 데이터 모델

| 모델 | 역할 |
|------|------|
| `ReviewItemMaster` | 전역 마스터 목록. 삭제는 행 삭제가 아니라 `is_active=False` (사본의 출처 보존) |
| `DocumentReviewItem` | 문서별 사본. `title` 을 따로 보관해 **박제된 문서가 자기 시점 제목을 유지**한다 |
| `DocumentReviewItemReviewer` | 항목별 검토자와 확인 상태(`confirmed`, `confirmed_at`) |

마이그레이션: `0018_reviewitemmaster_documentreviewitem_and_more.py`

### 10-2. 동기화 정책 (단일 소스: `backend/api/review_items.py`)

1. **채우기 시점** — 문서에 **J 단계가 생성되는 순간** 마스터의 활성 항목을 복사한다(제목만,
   검토자는 빈 상태). 연결 지점은 J 단계를 만드는 두 곳뿐이다 —
   `_advance_to_parallel`(일반 경로: R 합의 시점, J 가 병렬 단계로 생성될 때) /
   `_create_map_delete_edit_parallel`('MAP 삭제': PL 합의 직후).
   → **J 단계를 거치지 않는 경로(Only MAP 등)에는 항목이 생기지 않는다.**
2. **전파** — 어느 문서에서든 항목을 추가·제목수정·삭제하면 마스터에 반영하고, 같은 변경을
   **전파 대상 문서**에도 적용한다. 전파 대상 = `status ∈ (under_review, pause)` **AND**
   현재 회차에 pending 인 J 단계가 있는 문서.
3. **삭제 전파 예외** — 다른 문서에서 이미 확인(`confirmed`)한 검토자가 있는 사본은 남긴다(기록 보존).
   삭제를 지시한 원본 문서의 사본은 확인 기록과 무관하게 지운다.
4. **박제** — 결재가 끝난 문서는 전파 대상에서 빠져 그 시점 목록으로 굳는다.
5. **재상신** — 항목·검토자 지정은 그대로 두고 **확인 상태만 초기화**(`reset_confirmations`)한 뒤,
   새 회차 J 단계가 열릴 때 마스터를 다시 따라잡는다. 즉 반려돼 있는 동안 다른 문서에서 추가된
   항목이 이때 들어온다.

> ⚠️ '현재 회차' 판정에 `MAX(round)` 중첩 서브쿼리를 쓰면 안 된다. 중첩 서브쿼리 안의 `OuterRef` 는
> 가장 가까운 바깥 쿼리(`ApprovalStep`)에 묶여 `U0.document_id = V0.id` 라는 잘못된 상관식이 만들어지고
> 대상이 **항상 0건**이 된다. `sync_target_documents` 는 "더 큰 round 의 단계가 없다"로 판정한다.

### 10-3. 인가

| 동작 | 조건 |
|------|------|
| 서브탭 노출 | 역할이 `TE_J` 또는 `MASTER` |
| 항목 추가·제목수정·삭제 / 검토자 지정·해제 | 위 + 문서가 진행 중 + **현재 회차 J 단계가 '검토중'으로 선점(assignee 존재)** + 합의 전 |
| 확인 / 확인취소 | 위 단계 조건 + **그 항목의 검토자 본인** |
| 확인한 검토자 지정 해제 | ❌ 불가(400) — 검토 기록 보존 |

선점 전에는 읽기 전용, J 합의 후에는 잠긴다. 반려 문서도 읽기 전용이다.

### 10-4. 화면

- 결재 현황 상세: 편집 가능(위 인가 조건에 따름). 서브탭 점 — 미완료 있으면 🔴, 전부 완료면 🟢, 0건이면 없음.
- 이력 조회 상세: **읽기 전용**. 목록 응답에는 항목이 없어 `openDetail` 이 상세를 한 번 더 받아 연다.
- 컴포넌트: `frontend/src/components/ReviewItems.tsx` (상태·핸들러는 호출부가 소유)
- 검토자 지정은 검색 선택 칸(2026-12-28, Case K-5). 이미 지정된 사람은 목록에서 빠진다(예전엔 '지정됨'으로 흐리게 표시).

### 10-5. 테스트

`backend/api/tests.py::ReviewItemSyncTest` (11건) — A(결재중)·B(완료)·C(원본)·D(결재중) 전파,
반려 문서의 재상신 따라잡기, 확인 기록이 있는 사본의 삭제 보존, 상태별 인가, MY 탭 개수 필드.

---

*결재 로직/화면이 바뀌면 이 문서를 반드시 함께 갱신한다.*

---

## 11. 홈 '나의 의뢰 현황' (2026-08, 2026-09, 2026-12-07 갱신)

홈 화면의 **'최근 의뢰 현황'을 '나의 의뢰 현황'으로 개편**했다. 화면: `frontend/src/pages/HomePage.tsx`.

> ✅ **(2026-12-07) 홈 = 결재 현황과 같은 코드** — "결재 현황까지 가지 않고 홈에서 처리하고 싶다, 두 화면에
> 보이는 것·할 수 있는 것이 달라선 안 된다(양방향)"는 사용자 결정으로, 홈은 자체 표·상세 모달을 버리고
> **`ApprovalPage` 를 홈 모드(`<ApprovalPage variant="home" />`)로 그대로 렌더**한다. 표 행·버튼·표시 요소·
> 상세 창·결재 액션·확인 창이 결재 현황과 **같은 코드**라, 결재 현황을 고치면 홈에도 자동 반영된다.
> - 홈에서도 되는 것(결재 현황과 동일 조건): 수정·재상신 / 수정 후 재상신 / ▶ 수정, **그룹 지정(👥), 철회,
>   철회 요청 취소**, 중단 요청·확인·거부·취소, 철회 확인·거부, 결재 경로 변경, 후결자·MASK 검토자 관리,
>   **합의/반려/수정 후 상신(PL), 담당자 지정, 검토중/검토중 취소**, Validation System·Partial Shot 수정,
>   J/O-layer 필터·색상 적용, 전체 export, 중단·철회 배너. 표에는 철회 요청중 칩(확인 필요 팀), 개인 분류 색 점
>   (MarkDot), Layer 변경 감지 뱃지가 결재 현황과 같이 뜬다. 요청일은 결재 현황처럼 날짜·시간 두 줄. 상세 창 `xl`.
> - 처리 후 목록 새로고침도 결재 현황과 같은 `fetchDocs`/`refreshAndSelect` 를 쓴다(홈 필터 기준으로 다시 거른다).
> - 반대 방향: 홈 표에만 있던 중단 문서 **[▶ 수정]** 을 결재 현황 표 행에도 넣었다(`can_resume`, `handleResumeNav`).
> - **홈 모드에서만 다른 것(결재 기능이 아닌 목록 보기 방식)**: 결재 현황의 검색창·상태 탭·필터 바(나만의 필터 포함)·
>   열 정렬·페이지 넘김·'그룹 지정' 가이드 영상 배지·전체 가이드 투어를 숨기고, 대신 아래 전체/상신함/결재함/공유
>   탭과 최대 5건·'전체 보기 →' 를 보여준다. 결재 현황 주소 값(`?filter=`·`?id=` 메일 딥링크·`?embed=tour`)은 홈
>   모드에서 읽지 않고, 나만의 필터 목록도 불러오지 않는다. 상신함/결재함 탭은 홈 전용으로 유지한다(사용자 결정).
> - 코드: `ApprovalPage.tsx` 의 `variant`(`ApprovalPageVariant`)·`isHome`·`filterHomeRequests`·`MY_REQUESTS_LIMIT`.
>   `HomePage.getHomeEditActions` 와 홈 자체 상세 모달은 삭제됐다.
> - 테스트: `HomePage.approvalParity.test.tsx`(같은 문서의 표 행·상세 창 버튼이 두 화면에서 완전히 같은지, 홈의
>   그룹 지정·철회·철회 요청 취소·합의/반려, 결재 현황 행 [▶ 수정]), `HomePage.editResubmit.test.tsx`(화면 테스트로 전환).
>
> 아래 2026-08~11 항목 중 '홈은 읽기 전용·결재 액션 없음'·'`HistoryPage` 재사용 모달'·'`getHomeEditActions`'·
> '결재현황 표 행에는 [▶ 수정] 이 없다' 서술은 이 변경으로 **더 이상 맞지 않는다**(이력으로만 남긴다).

- **위치**: 연간 제품별(디자인룰) 의뢰 현황 차트 **위**로 올렸다(예전엔 차트 아래).
- **대상 판정**: 결재현황 **MY 탭과 같은 판정**을 쓴다 — `utils/approvalTable.isMyDocument`
  (§3.2 참조. MASTER=전체 / PL=작성자 또는 내 pending 단계 / TE_*=내 pending 단계 또는 미확인 검토 항목).
  두 화면이 같은 헬퍼를 쓰므로 홈과 결재현황 MY 탭의 **'전체' 목록**은 어긋나지 않는다(아래 필터 참조).
- **표시 규칙**: 완료(`approved`)건 제외 → **상신 오래된 순**(`submittedSortKey`, 결재현황 기본 정렬과 동일)
  → 아래 **전체/상신함/결재함 필터**로 걸러낸 결과에서 **최대 5건**(`MY_REQUESTS_LIMIT`). 필터를 바꾸면
  그 필터 기준으로 다시 상위 5건을 계산한다(캡을 필터보다 먼저 적용하지 않는다 — 상위 5건 중
  상신함이 4건뿐이어도 결재함 탭엔 그 필터의 상위 5건이 별도로 뜬다).
- ✅ **(2026-09) 전체/상신함/결재함 필터** — '전체 보기 →' 버튼 왼쪽에 3개 탭(`filter-tabs`, 결재현황과
  같은 스타일) 추가. 홈 전용 클라이언트 필터이며 결재현황 MY 탭에는 영향 없다.
  - **상신함**: 내가 작성자(요청자)인 문서만 — `approvalTable.isSubmittedByMe`(`requester_loginid ===
    내 loginid`, 역할 무관 서버 값 기준).
  - **결재함**: 내가 **의뢰자가 아니면서** 담당인 pending 단계가 있거나 미확인 검토 항목이 있는 문서 —
    `approvalTable.isApprovalTargetForMe`(`isSubmittedByMe`인 문서는 제외 — 예: PL 본인이 자기 의뢰서에
    후결자로도 지정된 경우는 상신함으로만 잡히고 결재함엔 안 뜬다).
  - **전체**: 위 두 판정의 합집합(=`isMyDocument`의 '전체' 목록)을 그대로 보여준다.
  - ⚠️ **MASTER 예외**: `isMyDocument`가 MASTER=항상 true 라 '전체' 탭은 **시스템의 모든 진행중
    문서**를 그대로 유지한다(기존 동작 변경 없음). '상신함'/'결재함' 탭만 MASTER 본인 기준
    (`isSubmittedByMe`/`isApprovalTargetForMe`)으로 좁히므로, MASTER가 직접 상신했거나 개인 담당
    pending 단계가 없으면 두 탭이 비어 보일 수 있다 — 의도된 동작.
  - ✅ **(2026-09) 필터 탭 옆 건수 표시** — 결재현황 필터 탭(`getTabCount`)과 같은 표기 방식으로
    각 탭 라벨 뒤에 `(N)`을 붙인다(0건이면 숫자를 안 붙인다). 건수는 **5건 캡을 적용하기 전**
    `myDocs`(상태 필터 + 정렬만 끝난 전체 목록) 기준이라, 예를 들어 상신함이 7건이어도 표에는
    최대 5건만 나오지만 탭에는 `상신함(7)`로 뜬다.
- **표**: '현재 단계' 칸은 결재현황과 동일한 그리드(§3.3, 같은 `getDocTableRows`/`StageGrid`)를 쓴다.
  ✅ **(2026-08 후속)** 나머지 컬럼도 결재현황과 동일하게 라인/목적/MAP 목적/제품(조합법-제품-조리법)/
  요청일로 분리했다(§3.1과 같은 `approvalTable.getDocDetailFields`/`getDocSubmittedDate` 재사용,
  새 CSS·i18n 키 없이 결재현황에서 만든 것을 그대로 씀).
  ✅ **(2026-09) 제품(조합법-제품-조리법) 칸 클릭 시 결재현황으로 이동하지 않고 홈 화면 안에서 바로
  그 의뢰 상세 모달이 뜬다** — `HistoryPage.tsx`가 쓰는 것과 같은 **읽기 전용** 재사용 패턴(문서 재조회
  → `Modal` + `PagedDetailView`를 홈 화면에 직접 렌더링, `role`만 넘기고 `historyMode`는 안 씀 — 진행
  중 문서라 이력 조회 표시 방식이 아니다). `PagedDetailView`는 API를 직접 호출하지 않는 순수 표시
  컴포넌트라 이 최소 props만으로도 동작한다. **결재 액션(합의/반려/담당자 지정)과 Validation
  System/Partial Shot 수정, J/O-layer 필터, J-ayer 검토 항목 서브탭은 포함하지 않는다** — 그 기능들은
  전부 `PagedDetailViewProps`의 optional prop(호출부가 상태·핸들러를 직접 소유)이라 결재현황 수준의
  액션 처리 상태를 홈에 새로 만들지 않았다. 결재 액션이 필요하면 여전히 결재현황(`/approval`)에서
  진행한다. 모달 크기는 액션 버튼이 없는 이 용도에 맞춰 `size="lg"`(ApprovalPage 는 액션 버튼 때문에
  `xl`).
  ✅ **(2026-11-28) 홈에서 바로 수정·재상신/수정 후 재상신/수정 후 재개** — 제품 담당자가 반려·중단된 내 의뢰서를
  보고도 결재현황까지 찾아가야 해서 번거롭다는 요청으로, 위 '결재 액션 없음' 원칙은 유지하되 **수정 계열 이동 버튼만**
  홈 표 행(맨 끝 버튼 칸, 헤더 비움 — 결재현황 표와 동일)과 상세 모달 footer(`[닫기]` 왼쪽) **양쪽**에 추가했다.
  노출 조건은 결재현황과 같다(`HomePage.getHomeEditActions`):
  - `[수정·재상신]`(`approval.edit_resubmit`): `can_edit` && 철회 요청 없음(`!withdraw_request`) && `status ∈ {rejected, draft}`
  - `[수정 후 재상신]`(`approval.requester_resubmit`): `can_requester_resubmit`(PL 검토(+SA) 단계 작성자 재상신, Case R)
  - `[▶ 수정]`(`approval.resume_edit`, 2026-11-30 이전 '▶ 수정 후 재개'): `can_resume`(중단 문서, Case J)
  세 버튼 모두 상세 모달을 닫고 `/request` 로 `{ editDocId }` state 를 들고 이동한다(결재현황 `handleEditResubmit`/
  `handleResumeNav` 와 같은 이동). 재상신·재개 API 호출과 검증은 기존처럼 `RequestPage` 가 문서 상태로 결정하므로
  백엔드·목록 API 변경은 없다(목록 응답 `RequestDocumentListSerializer` 가 이미 `can_edit`/`can_requester_resubmit`/
  `can_resume`/`withdraw_request` 를 내려준다). i18n 은 결재현황 키를 그대로 써서 새 키가 없다.
  ⚠️ 차이: 결재현황 **표 행**에는 `[▶ 수정]` 이 없고 상세 모달에만 있다. 홈은 사용자 결정으로 표 행·모달 둘 다 둔다.
  테스트: `frontend/src/pages/HomePage.editResubmit.test.tsx`.
  **필터 바·컬럼 헤더 정렬은 홈에는 없다** — 검색·탭·페이지네이션 없이 최대 5건만 보여주는 미리보기
  위젯이라 필요하지 않다고 판단했다.
- **'전체 보기 →'**: `/approval?filter=my` 로 이동해 **MY 탭이 열린 상태**로 결재현황을 연다(홈에서
  선택한 상신함/결재함 하위 필터는 넘기지 않는다 — 결재현황 MY 탭엔 그런 하위 구분이 없다).
- **빈 상태**: 0건이면 섹션을 숨기지 않고 `home.my_requests_empty` 안내를 보여준다. (2026-12-07) 불러오는 중
  (`common.loading`)·실패(`common.load_error` + 다시 시도) 표시도 결재 현황과 같이 생겼다(예전 홈은 실패 시 조용히 빈 목록).
- **역할 없는 사용자(`NONE`)**: 섹션 전체를 노출하지 않는다(연간 차트와 동일).
- i18n: `home.my_requests_title` / `home.my_requests_empty` / `home.filter_all` / `home.filter_submitted` /
  `home.filter_approval` (`home.recent_title` 은 제거).

---

## 12. J/O-layer 공유 필터 — 항상 자동 적용 (2026-11-27 프로세스 전환)

> **이력**: 2026-08-25 도입 당시에는 결재 상세페이지에서 TE_J/TE_O 가 **요청서마다 필터 버튼을 눌러** 적용했고,
> 2026-09 에 이번 회차 상신 시점 값으로 되돌리는 "초기화"(baseline)가 붙었다. 2026-11-27 사용자 결정으로
> "항상 적용할 규칙인데 요청서마다 누를 필요가 없다"는 의도에 맞춰 **자동 적용**으로 바꾸고, 문서별 적용·초기화
> (`apply-layer-filter`·`reset-layer-filter`·baseline)는 **삭제**했다. DB 에 남은 `jayerFilterBaseline`/`oayerFilterBaseline`
> 값은 지우지 않으며 아무 곳에서도 읽지 않는다.

**한 줄 요약**: TE_J/TE_O/MASTER 가 결재 현황 '필터 관리'에서 만든 공유 필터(A·B·C…)는 저장하는 즉시
① 앞으로 작성하는 모든 의뢰서와 ② 결재가 진행 중이고 그 팀이 아직 합의하지 않은 의뢰서 전부에 적용된다
(임시저장·반려 문서는 일괄 적용하지 않고 재상신 때 작성 화면·서버 검증이 적용한다 — 2026-11-27 사용자 결정).
매칭된 행은 **ST 'X' + 요청 기준 '미진행'**(제품 이름·STEP, J 는 ID 도 비움)이 되고 ST·요청 기준이 잠긴다 —
`.env` '자동 미진행' 키워드(`docs/REQUEST.md` 2026-11-16)와 결과가 같다(사용자 결정).

### 12-1. 데이터 모델

`LayerFilterSet`(`backend/api/models.py`) — `table`('J'/'O'), `label`, `words`(JSONField `{sp, sd, pp}` 각 문자열 배열).
마이그레이션 `0030_layerfilterset.py`(이번 전환에 마이그레이션 없음). 의뢰서별 데이터가 아니라 독립 테이블이다.
매칭·적용·대상 판정은 모델 클래스 메서드에 모았다.

| 메서드 | 역할 |
|---|---|
| `row_matches(words, row)` | 행의 SP·SD·PP 중 하나라도 같은 칸 키워드를 포함(대소문자 무시·부분 일치) — 프론트 `helpers.ts` `matchesSharedFilters` 와 같은 규칙 |
| `clear_matched_rows(table, rows, words_list)` | 매칭 행을 제자리에서 ST X + 미진행 으로 바꾸고 바뀐 행 수를 돌려준다. 이미 X+미진행 행은 건너뛰고, **X 지만 요청 기준이 다른 행(기등록·layer삭제·빈칸)도 미진행으로 바꾼다**('자동 미진행'과 같다) |
| `violating_rows(table, rows)` | 저장된 공유 필터에 걸리는데 X+미진행이 아닌 행(상신 서버 검증용) |
| `target_documents(table)` | 진행 중 일괄 적용 대상 문서(12-3) |

### 12-2. 인가

| 동작 | 조건 |
|------|------|
| 목록·단건 조회 | **로그인 사용자 전원**(2026-11-27 — 작성 화면이 자동 적용하려면 필요). 목록은 `?table=J|O` 필수(없거나 다른 값이면 403) |
| J 필터 추가·수정·삭제·미리보기 | `TE_J` 또는 `MASTER` (`CanManageLayerFilter`) |
| O 필터 추가·수정·삭제·미리보기 | `TE_O` 또는 `MASTER` |
| 기존 필터의 **대상 표(`table`) 변경** (J↔O) | `MASTER` 만 (2026-11-23). TE_J/TE_O 는 400 — 같은 값을 다시 보내는 수정은 허용 |

### 12-3. 진행 중 의뢰서 일괄 적용 (필터 추가·수정 저장 시)

- `POST /api/layer-filter-sets/`·`PATCH|PUT /api/layer-filter-sets/{id}/` 를 저장하면 **같은 트랜잭션**에서 그 표의 **공유 필터 전체**
  (방금 저장한 것 포함)를 `target_documents` 전부에 한 번에 적용하고, 응답에 `applied: {document_count, row_count}` 를 싣는다.
  적용 중 오류가 나면 필터 저장도 함께 롤백된다. (2026-11-28 수정 — 예전에는 저장한 필터 하나만 적용해, 먼저 만든 필터가 아직
  적용되지 않은 문서(배포 전부터 진행 중·MASTER 상신 등)에는 필터가 '하나씩' 들어갔다. 배포 뒤 첫 저장 때 그동안 빠진 필터도 함께 적용된다.)
- **대상 문서**(사용자 결정 2026-11-27):

  | 상태 | 대상 여부 |
  |---|---|
  | 임시저장(`draft`)·반려됨(`rejected`) | **대상 아님**(2026-11-27 사용자 결정 — 작성자 손에 있는 문서는 건드리지 않는다). 재상신할 때 작성 화면 '다음'·'상신' 자동 적용(§12-4)과 상신 서버 검증이 적용한다 |
  | 상신됨(`submitted`)·검토중(`under_review`)·중단(`pause`) | **이번 회차에 그 팀(J/O)이 아직 합의를 끝내지 않았을 때만**. '합의를 끝냈다' = 현재 회차의 그 팀 단계가 있고 **전부** `approved`. J/O 단계가 아직 없는 1·2구역, 생략·제외로 단계가 없는 회차(O 재합의 생략 Case U, J 제외 등), 중단·철회 확인 대기도 대상이다 |
  | 승인 완료(`approved`) | 대상 아님 |

  → 2026-11-23 검토 '발견 3'(단계가 없을 때 적용 허용)은 이 결정으로 **의도된 동작**이 됐다.
- 손상된 `additional_notes`(JSON 파싱 실패) 문서는 건너뛰고 다른 문서 적용은 계속한다.
- **반대편 표로 전파하지 않는다**(J 필터는 J 표만, O 필터는 O 표만). bb 매핑(`bbRows`)은 서버에서 건드리지 않는다
  (X 행은 bb 검증에서 원래 제외된다).
- **삭제·키워드 제거는 되돌리지 않는다**(사용자 결정): 필터를 지우거나 키워드를 빼도 이미 X+미진행이 된 행은 그대로이고,
  작성 화면 잠금만 풀린다.
- 적용 사실은 따로 기록하지 않는다(기존 결정 유지 — 결재 단계 코멘트·감사 로그 없음).
- **미리보기**: `POST /api/layer-filter-sets/preview/` `{table, words, id?}` → `{document_count, row_count, documents: [{id, title, status, row_count, rows}]}`.
  `rows`(2026-11-30 추가)는 그 문서에서 바뀌는 행마다 **바뀌기 전** 값 `{no, sp, sd, pp, st, new_or_copy}` — `no` 는 그 표의 1부터 행 번호
  (`views.py` `_collect_changes(details=True)`, 칸 목록 `PREVIEW_ROW_FIELDS`). 저장·일괄 적용 경로는 상세를 만들지 않는다.
  저장·변경 없이, 지금 저장하면 바뀔 문서·행 수를 **그 표의 공유 필터 전체 + 입력 키워드**로 계산한다(저장 시 적용과 같은 기준).
  수정 미리보기는 `id`(수정 중인 필터)를 보내 그 필터의 옛 키워드 대신 새 키워드를 쓴다(숫자가 아니면 400).
- 부수효과(기록): 미진행 행은 '변경 감지' 자동 반려 비교(`layer_drift`)에서 빠진다(`DRIFT_EXCLUDED_NEW_OR_COPY`).
  **(2026-12-22)** 단 J 공유 필터에 걸리는 J 표 행은 J 표의 다른 행이 같은 `layerid` 를 ST O 계열로 진행하면 비교 대상이다(O 표는 늘 빠진다).
  필터를 삭제·수정해 더는 걸리지 않으면 다음 주기부터 다시 빠진다
  ('마스터 DB 변경 감지 자동 반려' 절).
  J/O 결재 건너뛰기(Case V)는 `.env` 키워드 기준이라 공유 필터 행만으로는 건너뛰지 않는다.

### 12-4. 의뢰서 작성 화면 자동 적용·잠금

- 화면이 마운트 시 `GET /layer-filter-sets/?table=J`·`?table=O` 로 공유 필터를 읽는다(`RequestPage/index.tsx` `sharedFilterSets`).
  조회 실패 시 경고 토스트(`request.toast_shared_filter_load_error`)만 띄우고 자동 적용하지 않는다 — 서버 상신 검증이 막는다.
- **자동 적용 시점**: STEP3(J)·STEP4(O)에서 '다음'을 누를 때, 그리고 '상신'을 누를 때(STEP5 에서 시작한 임시저장 대비).
  '자동 미진행' 키워드와 **공유 필터를 한 번에 함께** 적용한 뒤(`index.tsx` `applyNpRules`, 2026-11-28 — 예전에는 키워드에서 한 번,
  공유 필터에서 또 한 번 멈춰 '다음'을 여러 번 눌러야 했다) '차용' 자동 변경을 따로 확인한다. 바꾼 행이 있으면 경고 토스트를 **1개** 띄우고
  (둘 다면 `request.toast_np_shared_applied`, 공유 필터만이면 `request.toast_shared_filter_applied`, 둘 다 걸리는 행은 키워드로 센다)
  그 단계에 머문다(상신이면 그 표의 단계로 이동). J 는 bb 매핑을 푼다.
  그 표의 공유 필터 **전체**를 한 번에 적용한다(필터가 여럿이어도 '다음' 한 번).
- **바뀐 행 빨간 박스(2026-11-28)**: 세 자동 변경('자동 미진행'·공유 필터·'차용') 모두 바뀐 행 전체를 빨간 박스로 약 1.5초 강조했다가 지운다
  (`index.tsx` `flashAutoChangedRows` → `Step2`/`Step3` `autoChangeFlashRowIds` → `tr.row-auto-change-flash`, `global.css`,
  `constants.ts` `AUTO_CHANGE_FLASH_CLASS`·`AUTO_CHANGE_FLASH_MS`). 결재 현황 화면에는 붙이지 않는다(사용자 결정).
- **잠금**: 공유 필터에 걸리면서 이미 X+미진행인 행은 ST·요청 기준을 바꿀 수 없다 — 칸 비활성 + 툴팁(`request.shared_filter_locked_title`),
  직접 입력 시 토스트(`request.shared_filter_locked`), 붙여넣기·Delete(`isJayer/OayerCellLocked`), ST·요청 기준 일괄 버튼(`isBulkTarget`)에서 건너뛴다.
- **예외**: MASTER 와 가이드 투어 미리보기는 자동 적용·잠금 대상이 아니다('자동 미진행'과 같다).
- **서버 검증**: 상신·재상신·의뢰자 재상신·이력 바로 등록에서 공유 필터에 걸리는 행이 X+미진행이 아니면 400
  (`_validate_layer_filter_rows`, MASTER 통과, `_validate_np_keyword_rows` 바로 뒤).
- 작성 화면의 **개인 필터**(버튼으로 적용)는 그대로다(사용자 결정). 저장 위치는 2026-11-28 부터 서버(본인만, §13-8)다.
- 참조 요청서 '없음'(변경전/변경후)과의 관계는 '자동 미진행'과 같다 — 공유 필터 행을 layer 추가 대상으로 적으면 '확정'(ST O) 뒤
  '다음'이 다시 X·미진행으로 바꿔 상신이 `_validate_ref_doc_st` 에 막힌다.

### 12-5. 결재 현황 화면

- `PagedDetailView.tsx` 의 'J-ayer 정보'/'O-ayer 정보' 탭 툴바: `공유 필터:` 뒤에 **저장된 필터 이름 칩**(`SharedFilterChips`, 누를 수 없는
  표시 전용, 마우스를 올리면 STEPSEQ/STEP 설명/PPID 키워드 툴팁, 없으면 `request.filter_saved_empty`) + **'필터 관리' 버튼**
  (필터별 적용 버튼·초기화 버튼은 삭제, 칩 표시는 2026-11-27 사용자 요청 — "설정해 놓은 필터가 보이지 않는다"). 목록은 `ApprovalPage` 가
  이미 불러 둔 `jayer/oayerLayerFilterSets` 를 그대로 넘긴다(추가 API 호출 없음).
  노출 조건은 종전과 같은 `canUseLayerFilter`(역할 TE_J/TE_O/MASTER + 문서 `under_review`/`pause` + 이번 회차 그 팀 미합의) —
  색상 적용 툴바(§13)도 같은 조건을 쓴다. 이력 조회(`HistoryPage.tsx`)에는 툴바가 없다.
- 필터 관리 창(`FilterManageModal`, 작성 화면 개인 필터와 같은 컴포넌트) 위에 **자동 적용 안내**(`approval.layer_filter_manage_notice`)를
  보여 준다 — 작성 시 적용·잠금, 아직 합의하지 않은 진행 중 의뢰서 즉시 적용, 삭제해도 되돌리지 않음.
- **저장 흐름**: '+ 추가'/'수정 적용' → 미리보기 API → 확인창(`approval.layer_filter_preview_*`: "N건 M행이 바뀝니다" + 문서 목록,
  0건이면 "앞으로 작성되는 의뢰서부터 적용"). **문서 행을 누르면(▶/▼, Enter·Space 도 가능) 그 아래에 바뀌는 행 표가 펼쳐진다**(2026-11-30 —
  사용자 의도: 숫자만으로는 키워드가 엉뚱한 행까지 잡는지 알 수 없어 저장 전에 직접 확인). 열: 행 번호(`approval.layer_filter_preview_col_no`)·
  SP·SD·PP·ST_J/ST_O·요청 기준(작성 화면 표 열 이름 `request.col_*` 재사용) — ST·요청 기준은 바뀌기 전 값이라는 안내
  (`approval.layer_filter_preview_expand_hint`)를 표 위에 둔다. 창을 열 때마다 모두 접힌 상태로 시작한다. 그 표의 공유 필터 **전체** 기준이라
  방금 입력한 필터가 아닌 기존 필터에 걸린 행도 함께 나온다 → '저장 및 적용'을 눌러야 저장·일괄 적용 → 결과 토스트
  (`approval.layer_filter_applied_toast`) + 열려 있는 문서 새로고침. 취소하면 저장하지 않고 입력도 그대로 둔다.
  미리보기·저장이 실패하면 서버 사유를 안내 모달(`layerFilterErrorNotice`)로 보여 준다.
  `FilterManageModal` 의 `onAdd`/`onEdit` 은 `Promise<boolean>` 을 돌려줄 수 있고, `false`(취소·실패)면 입력을 비우지 않고 성공 토스트도 띄우지 않는다.
- **삭제·전체 삭제(2026-11-27 오류 처리 추가 — 사용자 결정, 2026-11-23 검토 '발견 4')**: 확인 모달 → API. 다른 팀원이 먼저 지운 필터(404)는
  오류 대신 안내 토스트(`approval.layer_filter_already_deleted`), 그 밖의 실패는 서버 사유를 안내 모달(`layerFilterErrorNotice`)로 보여 준다.
  전체 삭제는 `Promise.allSettled` 로 하나가 실패해도 나머지를 계속 지운다. 성공·실패와 관계없이 끝나면 **서버 목록을 다시 불러와** 화면을 맞춘다
  (예전에는 실패하면 안내 없이 확인창만 닫히고, 전체 삭제는 서버에선 지워졌는데 화면 목록이 그대로 남았다). 공유 필터 목록은 여전히 화면을 열 때
  한 번 불러오므로, 다른 팀원의 추가·삭제는 새로고침·삭제 뒤 다시 불러올 때 반영된다.
- ✅ **키워드 문자열 검사(2026-11-27 수정 — 사용자 결정)**: `validate_words` 가 `words.sp/sd/pp` 의 **각 키워드가 문자열인지** 검사해,
  아니면 추가·수정·미리보기 모두 400(`words.{칸} 의 키워드는 문자열이어야 합니다.`). 이전(2026-11-23)에는 '기록만' 했으나, 자동 적용 전환 뒤
  API 직접 조작으로 숫자 키워드 필터가 저장되면 일반 작성자의 작성 화면이 STEP3 에서 멈추거나(`e.toLowerCase is not a function`)
  하얗게 깨지고 서버 상신도 500 이 되는 것을 데모에서 확인해 저장 단계에서 막기로 했다. 화면 경로는 원래 항상 문자열이라 동작 변화 없음.
  이미 DB 에 저장된 잘못된 필터를 견디는 처리는 넣지 않았다(사용자 결정 — 선택지 1).

### 12-6. 테스트

- `backend/api/tests.py::LayerFilterSetTest` — 조회 권한(PL 포함 전원 조회, 관리·미리보기는 팀/MASTER), 대상 표 변경(TE_J/TE_O 400·MASTER 200·같은 값 허용),
  저장 시 그 표의 공유 필터 전체 한 번에 적용, 미리보기 = 기존 전체 + 입력(수정 id 는 옛 키워드 제외)·미리보기 수 = 적용 수,
  일괄 적용 대상(상태별 — 임시저장·반려 제외·현재 회차·J 단계 여럿 중 일부 미합의), 미리보기에 임시저장·반려 문서 안 나옴, 문자열이 아닌 키워드 생성·수정·미리보기 400, O 필터는 O 표만·`item_id` 키 안 생김, X+기등록 → X+미진행, 이미 X+미진행은 미집계,
  수정 시 새 키워드 적용, 삭제는 되돌리지 않음, 손상 문서 건너뜀, 미리보기(저장·변경 없음), 문서별 적용·초기화 API 404,
  미리보기 `rows` = 바뀌는 행만·행 번호·바뀌기 전 값(이미 X+미진행·안 걸린 행 제외, X+기등록 포함 — 2026-11-30 `test_preview_returns_changed_rows_before_values`).
- `backend/api/tests.py::LayerFilterSubmitValidationTest` — 실제 submit API: 미적용 행 400, X+기등록 400, X+미진행 통과, MASTER 예외.
- `frontend/src/pages/RequestPage/sharedFilterAutoApply.test.tsx`(8) — STEP3 '다음' 자동 적용·잠금·머묾·저장값·bb 매핑 해제, 바뀐 행 빨간 박스 붙었다 사라짐,
  키워드 행+공유 필터 행 '다음' 1회 동시 적용·토스트 1개, 둘 다 걸리는 행은 키워드로 한 번만 셈(2026-11-28),
  STEP4 는 O 필터만, '전체 O' 일괄 버튼이 잠긴 행 건너뜀, MASTER 예외, 조회 실패 시 경고만.

## 13. 결재 상세페이지 J/O-layer 색상 적용 (2026-09)

§12 의 공유 필터(LayerFilterSet)는 매칭된 행을 ST X·미진행으로 바꾸는 **데이터 변경**형 기능이다(2026-11-27 부터 자동 적용).
"색상 적용"은 겉보기엔 같은 자리(같은 탭, 같은 툴바)에 있지만 완전히 다른 성격의 기능이다 —
문서 데이터는 전혀 건드리지 않고, 매칭된 셀의 **배경색만** 화면에 표시한다. 색상 필터 **목록**은 2026-11-28 부터
서버에 사용자별로(본인만 보이게) 저장한다(§13-8 — 종전 localStorage 는 PC 문제 시 사라졌다). 문서 데이터·결재 흐름에는 영향이 없다.

### 13-1. 데이터 모델과 저장 위치

- `ColorFilterSet`(`frontend/src/types/index.ts`) — `{ id, label, words: { sp, sd, pp } }`. §12 의
  `LayerFilterSet.words`(문자열 배열)와 달리, 여기서는 `words.sp/sd/pp` 각각이
  `{ word, color }[]` — **키워드마다 색을 따로 지정**할 수 있다(한 필터 = 한 색이 아니다).
- 저장 위치는 **서버 DB**(`PersonalLayerFilter`, kind `'color'`, §13-8)다 — STEP3/4 개인 필터(kind `'filter'`)와 같은 표.
  사용자별로 독립이며, 같은 문서를 다른 팀원이 열어도 서로의 색상 필터 목록·적용 상태는 보이지 않는다.
  같은 사용자는 어느 PC·브라우저에서 로그인해도 같은 목록을 본다. (2026-11-27 까지는 localStorage 키
  `jayerColorFilterSets`/`oayerColorFilterSets` — 지금은 자동 이전용으로만 읽는다.)
- 화면 id 는 서버 id 를 문자열로 바꾼 값(`String(id)`)이다 — 켜짐 상태 `Set<string>`·표·엑셀 코드는 그대로다.
- **"켜짐"(활성) 상태**는 저장하지 않는다 — `ApprovalPage.tsx` 의
  `activeJayerColorFilterIds`/`activeOayerColorFilterIds`(`Set<string>`)는 순수 화면 상태로,
  상세 모달에서 다른 문서를 선택하면(`selected?.id` 변경) 자동으로 비워진다.

### 13-2. 매칭 규칙과 우선순위

`matchLayerColor(sets, activeIds, field, value)`(`frontend/src/pages/RequestPage/helpers.ts`) —
켜져 있는 필터를 목록 순서대로, 그 안의 키워드를 등록 순서대로 훑어 **처음 매칭되는 키워드의
색**을 돌려준다(대소문자 무시, 부분 일치 — §12 의 필터 매칭 규칙과 동일). 즉 같은 셀에 서로 다른
색이 동시에 매칭될 수 있는 경우, "필터 목록에서 더 위에 있는 필터"가, 그 안에서는 "더 먼저 추가한
키워드"가 이긴다.

셀 배경색 우선순위(화면·엑셀 export 공통, 항상 이 순서):
1. 기등록/비활성 행(`new_or_copy==='기등록'` 또는 `isRowInactive(st)`) → 회색(`#e5e7eb`), 색상
   필터는 아예 확인하지 않는다.
2. PPID 칸만: `isValidationKeywordRow(pp)`(plel 판정 키워드) → 기존 `VALIDATION_CELL_COLOR`(노란색)가
   항상 이긴다 — 색상 필터가 pp 를 매칭해도 무시된다.
3. 그 외 sp/sd/pp 각 칸: `matchLayerColor` 매칭 색상(없으면 무색).

행 전체가 아니라 **매칭된 셀만** 색이 바뀐다(sp/sd/pp 세 칸 중 매칭된 칸만).

### 13-3. 화면

- `PagedDetailView.tsx` 의 `ColorFilterToolbar` — 'J-ayer 정보'/'O-ayer 정보' 탭 표 위, 기존
  공유 필터 툴바 바로 아래에 한 줄 더 보여준다. 노출 조건은 공유 필터와 **완전히 동일**하게
  `canUseJayerColorFilter`/`canUseOayerColorFilter`(=`canUseLayerFilter(selected, 'J'|'O')` 그대로
  재사용, `ApprovalPage.tsx`)를 쓴다. 저장된 색상 필터 각각이 토글 칩 하나이고(여러 개 동시
  ON 가능), 칩 안의 점들은 그 필터에 섞여 있는 서로 다른 색을 미리보기로 보여준다 — 중복을 뺀 뒤
  sp→sd→pp 키워드 순으로 **최대 4개**까지만 그린다(`ColorFilterToolbar` 의 `.slice(0, 4)`, 5색 이상이면 나머지는
  점으로 보이지 않지만 셀 색칠에는 모두 적용된다). "🎨 색상 관리"
  버튼과, 그 옆에 전용 "초기화" 버튼(§13-4)이 있다.
- `ColorFilterManageModal.tsx`(`frontend/src/pages/RequestPage/components/`) — 공용 `Modal` 컴포넌트를
  그대로 쓴다(§12 의 `FilterManageModal`과 같은 레이아웃 패턴: 저장된 목록 + 새로 만들기 폼,
  `newFilter`/`setNewFilter` 드래프트 상태는 호출부가 소유). STEPSEQ/STEP 설명/PPID 구분은 실제
  적용 색상과 헷갈리지 않도록 **색칠 없이 이름 텍스트만**(§12 필터 관리 모달의 파란/초록/주황
  구분과 다른 점 — 사용자 피드백으로 뺐다). 키워드는 먼저 텍스트만 입력해 추가하고, 추가된
  키워드 줄의 **색상 버튼을 눌러야** 색을 고를 수 있다(기본값은 임시색 `#FFFF00`). 색상 선택기는
  공지 작성 등에 쓰는 `RichTextEditor.tsx` 의 `ColorPalette`(테마 색상 6×10 틴트 + 표준 색상)를
  그대로 export 해 재사용한다 — 새 팔레트를 만들지 않았다.

### 13-4. "초기화" 버튼 (색상 표시 전용)

§12 의 "초기화"(baseline 으로 데이터 복원)와는 **별개의 버튼**이다 — "색상 관리" 옆에 전용 버튼을
하나 더 둔다. 데이터를 전혀 건드리지 않으므로 서버 호출이 없고, 확인 모달(`ConfirmModal`,
`colorFilterResetConfirm` 상태) 확인 시 `activeJayerColorFilterIds`/`activeOayerColorFilterIds` 를
빈 `Set` 으로 비우기만 한다. 저장된 색상 필터·키워드·색 지정 자체는 지워지지 않는다(다시 칩을
누르면 그대로 켤 수 있다) — "전체 삭제"(색상 관리 모달 안)와는 다른 동작이다.

### 13-5. 엑셀 내보내기에도 반영

`frontend/src/utils/detailExport.ts` 의 `addJobSheet`/`addOvlSheet` 가 §13-2 와 **완전히 같은
우선순위**로 sp/sd/pp 열에 `applyFill`(exceljs) 한다 — 화면에 보이는 색과 다운로드되는 파일의
색이 항상 일치한다. `exportJayer`/`exportOayer`/`exportAll`(전체 export) 세 함수 모두
`colorFilterSets`/`activeColorFilterIds`(전체 export 는 J/O 양쪽 다) 를 선택 인자로 받고,
호출부(`PagedDetailView.tsx`/`ApprovalPage.tsx`)가 지금 화면에 켜져 있는 값을 그대로 넘긴다.
색상 적용을 하나도 켜지 않은 상태로 내보내면(`activeColorFilterIds` 비어있음) `matchLayerColor`
가 항상 `undefined` 를 돌려주므로 이 기능 도입 이전과 동일하게 동작한다(회귀 없음).

- **회색 행 빈 칸 수정(2026-11-28, 2026-11-23 검토 '발견 6' — 사용자 결정)**: 예전에는 `row.eachCell` 로 칠해, 값이 없는 칸
  (2026-09-30 Layer 열 추가 이전 행의 Layer·ID 등)을 건너뛰었다 — 화면은 기등록·비활성 행 전체가 회색인데 엑셀은 그 칸만 흰색이었다.
  `addJobSheet`/`addOvlSheet` 모두 **열 수만큼 직접 돌며**(`row.getCell(1..ws.columns.length)`) 칠한다. exceljs 의 `includeEmpty` 옵션은
  행 맨 끝 빈 칸(J 의 ID)을 여전히 건너뛰어 쓰지 않았다(실행 확인). 활성 행의 색 규칙은 그대로다. 테스트 `utils/detailExport.greyRows.test.ts`.
- **켜 둔 색상 유지(2026-11-28 기록, 사용자 결정 — 그대로 둔다, 2026-11-23 검토 '발견 5')**: J/O 합의 뒤 같은 의뢰서를 바로 다시 열면 색상 툴바는
  숨겨지지만(§13-3 노출 조건) 켜 둔 색은 표·엑셀에 남는다. 개인별 표시라 사용자 의도에 맞다. 단 켜짐 상태는 저장하지 않으므로(§13-1)
  다른 의뢰서를 열거나 새로고침하면 꺼진다 — 요청서별로 계속 유지하려면 별도 기능이 필요하다(사용자 확인 대기).

### 13-6. 이력 조회(HistoryPage)

§12 와 마찬가지로 `HistoryPage.tsx`는 이 props 를 넘기지 않아 툴바 자체가 뜨지 않는다(완료된
문서를 편집하는 것이 아니라 색상 표시일 뿐이지만, 이력 조회 화면의 기존 원칙을 그대로 따른다).

### 13-7. 테스트

`frontend/src/pages/RequestPage/helpers.test.ts::matchLayerColor` — 매칭 성공/대소문자 무시,
꺼진 필터 제외, 매칭 없음 시 `undefined`, 값이 비어 있을 때 `undefined`, 필터 목록 순서 우선,
같은 필터 안 키워드 등록 순서 우선을 검증한다. 서버 저장(§13-8) 테스트는
`backend/api/tests.py::PersonalLayerFilterApiTest`(11)·`frontend/src/utils/personalLayerFilters.test.ts`(5).

### 13-8. 서버 저장·자동 이전 (2026-11-28 — 사용자 결정)

- **배경**: 색상 필터·STEP3/4 개인 필터가 브라우저 localStorage 에만 있어, PC 에 문제가 생기면(브라우저 초기화·PC 교체)
  등록해 둔 필터가 모두 사라졌다. 서버에 사용자별로 저장해 어느 PC 에서든 그대로 보이게 한다.
- **범위**: J/O 색상 필터(이 절) + 의뢰서 작성 STEP3/4 J/O 개인 필터(`docs/REQUEST.md` "개인 필터 서버 저장" 절). 칩 **켜짐 상태는
  저장하지 않는다**(현행 유지 — 문서를 바꾸거나 새로고침하면 꺼진다).
- **모델** `PersonalLayerFilter`(마이그레이션 `0068_personallayerfilter`, **운영 반영 시 `migrate` 필요**): user FK(CASCADE),
  kind(`filter`|`color`), table(`J`|`O`), label(TextField), words(JSON `{sp, sd, pp}`), created_at. 정렬은 **id 순(추가한 순서)** —
  색상 필터는 목록 순서가 색 우선순위(§13-2)라 바꾸지 않는다. **이름 길이·개수 제한 없음**(사용자 결정).
- **형식 검사**(저장·수정·이전 공통 400): words 키는 sp/sd/pp 만, 각 칸은 배열. kind `filter` 는 문자열 배열, kind `color` 는
  `{word: 문자열, color: 문자열}` 배열(키워드가 문자열이 아니면 화면 매칭이 깨진다 — §12-5 와 같은 이유). 빠진 칸은 빈 배열로 채운다.
  이름은 앞뒤 공백 제거 후 비면 400. kind·table 은 만든 뒤 바꿀 수 없다.
- **API** (본인 것만, `IsAuthenticatedInProd`, 남의 필터는 404, 쓰기는 비로그인 거부):
  | 메서드 | 경로 | 설명 |
  |---|---|---|
  | GET | `/api/personal-layer-filters/?kind=&table=` | 내 목록(id 순). 값이 틀리면 400 |
  | POST | `/api/personal-layer-filters/` | 생성 `{kind, table, label, words}` |
  | PATCH | `/api/personal-layer-filters/{id}/` | 이름·키워드 수정 |
  | DELETE | `/api/personal-layer-filters/{id}/` | 삭제 |
  | POST | `/api/personal-layer-filters/clear/` | `{kind, table}` 내 그 목록 전체 삭제('전체 삭제') → `{deleted}` |
  | POST | `/api/personal-layer-filters/import/` | `{kind, table, items:[{label, words}]}` 순서대로 **기존 목록 뒤에 덧붙임**, 하나라도 틀리면 전부 취소 → 그 표의 내 전체 목록 |
- **자동 이전**(`frontend/src/utils/personalLayerFilters.ts` `loadPersonalLayerFilters`, 사용자 결정 A): 화면을 열 때 서버 목록을 받고,
  옛 localStorage 키(`jayerColorFilterSets`/`oayerColorFilterSets`/`jayerFilterSets`/`oayerFilterSets`)에 목록이 남아 있으면
  **서버에 이미 목록이 있어도 항상 뒤에 덧붙여** 올린 뒤 그 키를 지운다(여러 PC 에서 쓰던 필터를 잃지 않기 위함 — 같은 필터가 두 PC 에
  있었다면 서버에 두 번 들어가며, 관리 창에서 지우면 된다). 성공하면 안내 토스트(`request.personal_filter_migrated`).
  이전이 실패하면 localStorage 를 **지우지 않고** 경고 토스트(`request.personal_filter_migrate_error`) — 다음에 화면을 열 때 다시 시도한다.
  localStorage 값이 깨져 있으면(JSON 아님) 옮길 것이 없는 것으로 본다.
- **화면**: 결재 현황은 툴바를 볼 수 있는 역할(J: TE_J·MASTER, O: TE_O·MASTER)만 불러온다. 가이드 투어(`embed=tour`)는 API 를 부르지 않는다.
  목록 조회 실패 → `request.personal_filter_load_error`(빈 목록으로 표시), 추가·수정 실패 → `request.personal_filter_save_error`
  (관리 창 입력 유지 — `ColorFilterManageModal`/`FilterManageModal` 의 `onAdd`/`onEdit` 이 `false` 를 받으면 입력을 비우지 않는다),
  삭제·전체 삭제 실패 → `request.personal_filter_delete_error`(목록 유지).
- **수동 검증**:
  1. [이전] TE_J 로 로그인한 PC 에서 개발자도구 → Application → Local Storage 에 `jayerColorFilterSets` 가 있는 상태로 결재 현황 진입
     → 기대: "이 PC에 저장돼 있던 필터 N개를 서버로 옮겼습니다" 토스트, `jayerColorFilterSets` 키가 사라짐, 상세 J-ayer 탭 색상 칩이 그대로 보임.
  2. [다른 PC] 다른 브라우저(또는 시크릿 창)에서 같은 계정으로 로그인 → 결재 현황 → 진행 중 의뢰서 J-ayer 탭 → 기대: 같은 색상 칩 목록.
  3. [추가·수정·삭제] 🎨 색상 관리에서 추가 → 새로고침 → 그대로 남아 있으면 정상. 수정·삭제·전체 삭제도 새로고침 후 반영돼 있어야 한다.
  4. [격리] 다른 TE_J 계정으로 로그인 → 기대: 1~3 의 필터가 보이지 않는다.
  5. [실패] 백엔드를 내린 채 결재 현황 진입 → 기대: '불러오지 못했습니다' 토스트, 화면은 깨지지 않는다.

## 결재 상세 Jayer 표·엑셀 JOB 시트에 Layer 컬럼 추가 (2026-09-30)

- **요청**: 결재 현황 상세보기의 Jayer 표에 Oayer 처럼 Layer(`request.col_layer`) 컬럼이 보이게 한다.
  종전엔 `JayerTable` 만 `layerid` 를 렌더하지 않았다(의뢰서 작성 화면 `Step2.tsx` 와 `OayerTable` 에는 있었다).
- **변경**
  - `components/PagedDetailView.tsx` `JayerTable`: 헤더·셀에 Layer 를 **SD 다음, PP 앞**에 추가
    (`OayerTable` 과 같은 위치·같은 스타일 — 기등록/비활성 행은 회색 배경).
  - `utils/detailExport.ts` `addJobSheet`(JOB 시트 — 개별 J-ayer export·전체 export 공통): 같은 위치에
    Layer 열 추가. PP/ST/요청기준 열 번호가 1씩 밀려 `applyFill` 의 열 번호(5→6, 6→7, 7→8)도 함께 조정했다.
  - `PagedDetailView.tsx` `JAYER_DIFF_FIELDS`: Layer 라벨을 하드코딩 `'Layer'` 에서 i18n 키
    `request.col_layer` 로 바꾸고 순서를 SD 다음·PP 앞으로 맞췄다(이력 모달 컬럼 순서 = 표 순서).
    변경 판정 대상 필드(`key`) 목록은 그대로라 이력 변경 감지 결과는 달라지지 않는다.
- **i18n**: 기존 키 `request.col_layer` 재사용 — ko/en 추가 없음.
- **백엔드/타입 변경 없음**: `JayerRow.layerid` 는 이미 저장·전달되고 있었다.
- **수동 검증**
  1. 결재 현황 → 임의 의뢰서 행 클릭 → 상세 모달의 Jayer 페이지 → 기대: 헤더가 `… SD | Layer | PP | ST_J …`
     순서이고 각 행 Layer 칸에 값이 보인다(Oayer 페이지와 같은 위치).
  2. 같은 화면의 J-ayer 엑셀 내보내기(또는 전체 export) → JOB 시트 → 기대: SD 다음 열이 Layer 이고 PP·ST 색상이 어긋나지 않는다.
  3. 회차가 2개 이상인 문서의 Jayer 변경 행 '이력 확인' → 기대: 모달 컬럼 라벨이 언어 설정에 따라 바뀌고 Layer 가 SD 다음에 나온다.

---

## 마스터 DB 변경 감지 자동 반려 (2026-10-01)

결재 진행 중인 의뢰서의 J-layer / O-layer / XXXXXX 값에서 `stepseq` 삭제·추가 또는 `recipeid`·`layerid`
변경이 **같은 내용으로 2번 연속**(스케줄러 10분 주기) 감지되면 시스템이 문서를 **자동 반려**한다.
`descript` 만 바뀐 경우는 '변경 감지' 배지만 뜬다. J/O-layer 표에서 요청 기준(`new_or_copy`)이 `layer삭제`·`미진행`인
행의 stepseq 는 비교 자체에서 빠진다(배지·반려 모두 없음, 2026-10-07). 상세 규칙·수동 검증은 `docs/REQUEST.md`
"2026-10-01 — '변경 감지' 자동 반려" 절 참고.

**J 공유 필터의 미진행 행은 같은 Layer 가 진행되면 비교 (2026-12-21, 2026-12-22 J 공유 필터로 한정)**: `미진행` 행은 비교에서 빠지지만,
**J 표**의 행이 지금 저장된 **J 공유 필터**(§12 `LayerFilterSet` table='J')에 걸리고, J 표의 **다른 행**이 같은 `layerid`(앞뒤 공백 제외, 빈 값은
해당 없음)를 **ST O 계열**(`O`·`O (D)`)로 갖고 있으면 일반 행처럼 비교한다(배지·자동 반려 모두 — 자동 반려 제외 키워드·XYZ 끝 SP 제외는 그대로).
필터에 걸리지 않는 `미진행` 행(직접 선택·`.env` 자동 미진행 키워드만)과 **O 표의 `미진행` 행은 늘 빠진다**. 미진행이 된 이유는 저장되지 않아
현재 필터와 행의 SP·SD·PP 로 판정한다. 행 데이터(ST X·미진행)는 바꾸지 않는다. `layer삭제` 행은 예외 없이 계속 빠진다.
구현 `layer_drift._drift_excluded_seqs`. 상세는 `docs/REQUEST.md` "2026-12-22 — '변경 감지': 미진행 행 비교를 J 표의 J 공유 필터 행으로 한정" 절.

**자동 반려 제외 키워드 (2026-12-11)**: `.env` 의 `LAYER_DRIFT_NO_REJECT_{SD,STEPSEQ,RECIPEID,LAYERID}_KEYWORDS`(칸별, 쉼표 구분,
대소문자 무관·부분 일치, 비우면 꺼짐)가 행의 변경 전·후 값 어느 쪽에든 들어 있으면 그 행의 변경은 **배지만** 뜨고 자동 반려
판정(`layer_drift._critical_changes`)에서 빠진다. 다른 행의 변경으로는 그대로 반려되며 반려 의견에는 그 행들만 적힌다.
상세는 `docs/REQUEST.md` "2026-12-11 — '변경 감지' 자동 반려 제외 키워드" 절.

| 문서 상태 | 동작 |
|---|---|
| 현재 회차가 **1구역(PL·SA)·2구역(R/RV)** 진행 중 (2026-10-04) | **배지만** 표시, 자동 반려하지 않음(상태 무관). 3구역에 들어가면 다음 스케줄러 주기에 판정 |
| `under_review` (3구역 진입) | 자동 반려 |
| `pause`(중단, 3구역 진입) | 자동 반려 + 확정된 중단 요청(`confirmed`)도 `cancelled` 로 닫음 |
| 철회 확인 대기 중(`WithdrawRequest.state='requested'`) | **배지만** 표시(결재 동결). `cancel-withdraw` 가 호출되면 그 자리에서 바로 재판정해 같은 변경이 직전 주기에도 감지돼 있었다면 즉시 반려. `reject-withdraw`(철회 거부)로 풀린 경우는 다음 스케줄러 주기에 판정 |
| 현재 회차의 P(`PV` 포함)·Q(`QV` 포함, 2026-12-28)·J·O 단계가 전부 합의(`approved`) (2026-10-02) | **배지만** 표시, 자동 반려하지 않음(상태 무관). 문서에 없는 단계는 제외하고 E/EV·R/RV·RA 는 보지 않음 |
| `submitted` / `approved` / `rejected` / `draft` | 대상 아님 |

- **3구역 진입 판정** (2026-10-04, `layer_drift.is_in_zone3`): 현재 회차에 3구역 단계(`P`/`PV`/`Q`/`QV`/`J`/`O`/`E`/`EV`/`RA`/`PA` — `PA` 는 2026-12-01 후결자 분리로 추가)가
  하나라도 생성돼 있으면 진입. 문서 유형별 진입 시점 — 일반: R(+RV) 합의 후 / R 생략 재상신: PL 합의 직후 /
  ADI CD 변경: PL·SA 합의 직후(P·J, XXXXXX 만 비교).
- **Only MAP · MAP 삭제는 변경 감지 대상이 아니다** (2026-09, `compute_document_layer_drift` 가 빈 diff 반환) —
  구역과 무관하게 배지도 자동 반려도 없다.
  1·2구역에서 감지되던 같은 변경은 3구역이 열린 뒤 **첫 주기**에 바로 반려된다(2연속 기준이 이미 충족됨).
  상세는 `docs/REQUEST.md` "2026-10-04 — '변경 감지' 자동 반려는 3구역에서만" 절.
- 반려 단계: 현재 회차의 **가장 앞선 pending 단계 1개**가 `rejected` 가 된다(변경 레이어와 맞추지 않음).
  단계 의견은 `[자동반려] 마스터 DB 변경 감지: …`.
- **반려 단계 처리자 = '변경 감지'** (2026-11-20, 사용자 결정): 반려 단계에 `acted_by=None`,
  `acted_by_name='변경 감지'`(`layer_drift.AUTO_REJECT_ACTOR_NAME`)를 남긴다(System R 의 `'System R'` 과 같은 방식).
  - **의도**: 예전에는 처리자가 비어 있어 결재 경로 탭에 그 단계 **담당자 이름·메일**이 떠서 담당자가 직접 반려한 것처럼 보였다.
  - **바뀌는 곳**: 결재 경로 탭 이름 자리(메일 주소는 표시 안 함) · 결재 현황 목록의 단계 칸 `단계(변경 감지)` ·
    반려 메일 본문 '결재 경로' 표.
  - **그대로인 것**: 담당자(`assignee`), 반려 메일 **수신자**(처리자가 없으면 담당자 메일 — `mailer._actor_mail`),
    이력 조회 '반려' 탭의 반려자(`시스템(자동반려)` / `system`).
  - **기존 데이터는 보정하지 않는다** — 2026-11-20 이전에 자동 반려된 단계는 계속 담당자 이름이 보인다(사용자 결정).
  - 테스트: `LayerDriftAutoRejectTest.test_auto_reject_records_actor_name_not_assignee`.
- 이후는 `reject-step` 과 같다 — `status='rejected'`, 이력 조회 '반려' 탭 스냅샷(반려자 `system`),
  반려 메일(`docs/MAIL.md`). 재상신은 기존 `resubmit` 그대로이며, 값을 최신으로 다시 채우지 않으면 같은
  사유로 다시 반려된다.
  - **(2026-11-30) 최신값으로 다시 채우는 방법**: 편집 화면 STEP3(J-ayer)·STEP4(O-ayer) 표 위 **'최신값 다시 불러오기'** 버튼.
    3구역 반려 문서는 R 합의 이력으로 조리법이 잠겨 있어 예전에는 표를 다시 불러올 방법이 없었다(재상신 → 3구역 → 같은 사유 재반려 반복).
    동작·연관 기능(bb 매핑 해제, 참조 요청서 확정 해제, 숫자 확인 잠금 예외)은 `docs/REQUEST.md` 2026-11-30 절.
- 반려 이력(`RejectionSnapshot`)에는 `layer_drift_detected=True` 와 반려 시점 diff 가 남아, 이력 조회 반려 탭 목록의 제목 옆에
  '변경 감지' 배지가 뜨고 클릭하면 변경 내용 모달이 열린다(`docs/HISTORY.md` §4).
- 결재 현황에서도 자동 반려된 문서는 **반려 후에도 '변경 감지' 배지가 유지**된다(2026-10-04, 응답 필드
  `layer_drift_auto_rejected`). 사람이 누른 반려는 배지가 없고, 재상신하면 사라진다. `docs/REQUEST.md`
  "2026-10-04 — 결재 현황: '변경 감지' 자동 반려 문서는 반려 후에도 배지 유지" 절 참고.
- 스케줄러 계산 도중 재상신된 문서는 그 주기의 감지값 저장·반려에서 빠지고, 반려 직전에도 저장된 감지값이
  반려할 변경과 같은지 다시 확인한다(2026-10-07, 재상신 초기화를 옛 결과로 덮어쓰거나 옛 결과로 반려하던 경합 수정).
  `docs/REQUEST.md` "2026-10-07 — '변경 감지' 주기 계산 도중 재상신" 절 참고.
- 구현: `backend/api/layer_drift.py` `auto_reject_document` / `auto_reject_if_confirmed`,
  `views.py` `cancel_withdraw`. 테스트: `LayerDriftAutoRejectTest`.

## System R (2026-11-13) — 2구역 MAP 정보 시스템 검증 단계

> **대체 이력**: 2026-11-12 에 도입한 '숫자 확인 값 자동 반려'(`num_check_reject.py`, 1시간마다 **구역 무관** 결재 중 문서를
> 즉시 반려)와 결재 현황 **'숫자 불일치' 배지**는 2026-11-13 에 **삭제**하고, 같은 검증을 2구역의 결재 단계 **System R(RS)** 로
> 옮겼다(사용자 결정). 이제 AAA4 검증 결과는 RS 단계의 합의/반려로만 남고, 3구역에 들어간 문서는 AAA4 로 반려되지 않는다.

**의도(사용자)**: 2구역에 R 과 병렬로 시스템이 검증하는 결재 경로를 하나 두고, MAP 정보가 맞으면 합의·맞지 않으면 반려한다.
검증 항목은 지금 '숫자 확인 값 ↔ AAA4' 하나이고, **MAP 정보의 다른 내용도 계속 추가할 예정**이라 반려 의견·메일 문구는
특정 항목이 아니라 'System R 검증' 단위로 쓴다.

### 경로

```
일반      : PL(+SA) ─▶ [ R(→RV) ∥ System R ] ─▶ P/PV→Q/QV ∥ J ∥ O ∥ E/EV ∥ RA
Only MAP  : PL(+SA) ─▶ [ R(→RV) ∥ System R ] ─▶ RA
```

| 항목 | 규칙 |
|---|---|
| agent | `RS` (`ApprovalStep.AGENT_CHOICES` `('RS', 'System R')`, 마이그레이션 `0062_alter_approvalstep_agent` — choices 만 변경) |
| 생성 | PL(+SA) 전원 합의로 R 을 만들 때 **함께** 만든다(`views._open_stage_after_pl`). `is_parallel=True`, **담당자 없음, 도착 메일 없음** |
| 만들지 않는 경우 | MAP 삭제 · ADI CD 변경(R 이 2구역에 없거나 없음) · 'Overlay만 변경' 단독 + MAP 목적 EXISTING(R 없음 — NEW·CLONE 은 RS 를 만든다, 2026-12-07) · **반려 후 재상신 R 생략 회차(Case T) — R 과 함께 생략**(사용자 결정) |
| 구역 | `RequestDocument.PAUSE_ZONE_2_AGENTS = ('R', 'RV', 'RS')` — 일반·Only MAP 의 2구역 |
| 2구역 완료 | **R(+RV 지정 시) 와 RS 가 모두 합의**해야 3구역(Only MAP 은 후결자)을 연다 — `views._is_r_zone_complete` / `_advance_if_r_zone_complete`. 누가 마지막이든 마지막 합의 시점이 3구역 기한 기준일이다 |
| 판정 시점 | `scheduler.sync_form_options()`(MAP 이름 동기화, **10분** — 2026-11-16 1시간에서 변경, PL 합의 뒤 판정 대기 단축)가 끝난 직후 `system_r.judge_pending()`. **현재 회차 RS 가 pending 인 문서만** 판정하고, 합의·반려로 결론이 난 RS 는 다시 판정하지 않는다. **보류(2026-11-13)는 결론이 아니라** RS 가 pending 으로 남아 매 주기 다시 판정한다 |
| 판정 동결 | `under_review` 가 아니거나(`pause` 포함) 철회·중단 요청 확인 대기 중이면 건너뛴다(결재 액션 `_blocked_progress_response` 와 같은 규칙). 재개·취소 뒤 다음 주기에 판정 |
| 사람의 처리 | **MASTER 만** 결재 화면에서 RS 를 수동 합의·반려할 수 있다(일반 `approve-step`/`reject-step`, agent=`RS`). 담당자가 없어 그 외 사용자는 403. 지정·검토중(assign/claim) 대상이 아니다 |
| 중단·철회 확인 대상 | RS 는 **제외**(사람이 확인할 수 없음). 그래서 R 이 끝나고 RS 만 남은 문서는 확인할 단계가 없어 **중단 요청·진행 중 철회가 400**(`진행 중인 결재 단계가 없습니다`) — 아래 "알려진 한계" |
| 재개 | (2026-11-30) 재개는 구역을 초기화하지 않는다. 대신 합의한 RS 의 판정 입력(MAP 정보·요청 목적·라인~조리법)이 중단 확정 시점 스냅샷과 다르면 RS 를 `pending` 으로 되돌려 다음 주기에 다시 판정한다(`_reset_system_r_if_map_changed`, Case M). 이전(2026-09~11-29): 2구역 초기화로 RS 도 늘 `pending` 으로 돌아갔다. 테스트 `ResumeSystemRAndOSkipRoundTest`, 러너 M-16 |

### 판정 순서 (`backend/api/system_r.py`)

1. **공통 전제 — 제품 이름 매칭**: STEP1 **라인**(`detail.line` → `LINE_TO_LINEID_MAP`) + **제품**(`detail.partid_selection`)으로
   `api_mapname` 행을 찾는다(`partid` 가 제품과 같거나 `{제품}_` 로 시작하는 행 중 `id` 가 가장 작은 행 — map-info API 와 같은 매칭).
   **행이 없으면 판정하지 않고 다음 주기를 기다린다.**
2. **검증 항목별 판정**: 각 항목(`CHECKS`)이 합의 / 반려 / **보류(2026-11-13)** / 대기(`None`, 판정에 필요한 값이 아직 없음) 중 하나를 낸다.
3. **종합(2026-11-13 변경)**: **반려 > 보류 > 대기 > 합의**.
   - 반려 항목이 하나라도 있으면 **RS 반려**(다른 항목이 보류·대기여도 결론이 반려로 정해진다). 의견에는 반려 항목만 싣는다.
   - 반려 없이 보류 항목이 있으면 **RS 보류** — 아래 "보류".
   - 반려·보류 없이 대기 항목이 있으면 다음 주기를 기다린다.
   - 모두 합의면 **RS 합의**.
   - (2026-11-13 이전에는 대기 항목이 하나라도 있으면 반려 항목이 있어도 기다렸다. 실제 항목 중 반려·대기를 내는 것은
     AAA4 하나뿐이라 운영 동작은 같고, 테스트 `test_reject_wins_over_waiting_check` 가 새 순서를 고정한다.)

| 검증 항목 | 합의 | 반려 | 보류(R 확인 요청) | 대기(다음 주기) |
|---|---|---|---|---|
| `check_num_check_aaa4` — '숫자 확인 값' ↔ AAA4 | `num_check` 가 `해당 있음`이 아님(해당 없음·도입 전 문서·제외 분류 `NUM_CHECK_EXCLUDED_NANO` 문서) / `'<N> 이상'` 이고 AAA4 ≥ N / `'<N> 이하'` 이고 AAA4 ≤ N | 위 비교 불만족. N 은 문서 저장값(현재 `.env` 기준값 아님) | — | AAA4 비어 있음·NULL·숫자 아님 / 값 미선택·저장값 형식이 `'<N> 이상\|이하'` 가 아님 |
| `check_map_options_aaa5` — Map Option ↔ AAA5 (2026-11-13) | 문서에서 적용된 Map Option 번호 집합 = AAA5 번호 집합(**완전 일치**) | — | 위가 다름(문서가 더 많아도·더 적어도). **AAA5 가 비어 있으면 옵션 없음**(빈 집합) — 문서에 옵션이 있으면 보류 | 없음(항상 판정) |
| `check_clone_aaa6` — MAP 목적 CLONE ↔ AAA6 (2026-11-13) | MAP 목적(`map_type`)이 `CLONE` 이 아님 / `CLONE` 이고 AAA6 에 값이 있음 | — | `CLONE` 인데 AAA6 이 비어 있음(NULL·공백·`nan`) | 없음(항상 판정) |

- **AAA5 ↔ Map Option 비교 규칙** (`system_r.MAP_OPTION_FIELDS`):
  - AAA5 형식 `1|2|3|4` — `|` 로 나누고 공백·빈 칸은 버린다. 앞자리 0 은 무시(`04` = `4`). 순서는 상관없다.
  - 문서 번호: 1 `photo_backside` · 2 `eds_backside` · **3 `inter`=`YES`** · 4 `tsv` · 5 `rf` · 6 `fullchip` · 7 `split` · 8 `st` ·
    9 `ecc` · 10 `labelsideshot` · 11 `hpkglabelheight`(3번 외에는 값이 `적용`일 때). 필드가 없는 구 문서는 미적용으로 본다.
  - **CLONE·EXISTING 은 4번만 비교한다(사용자 결정 2026-11-13)** — 화면에서 4번(TSV) 외 옵션과 3번 드롭다운이 잠겨
    (`MAP_OPTIONS_EDITABLE_WHEN_REGISTERED`) 사용자가 맞출 방법이 없기 때문이다. 백엔드 `MAP_OPTIONS_EDITABLE_WHEN_REGISTERED = ('4',)`.
  - **2026-12-09 — 1번은 화면에서만 연다(사용자 결정)**: 프론트 목록은 `['photo_backside', 'tsv']` 로 1번도 CLONE/EXISTING 에서 고를 수 있지만,
    System R 비교에는 넣지 않는다(4번만 비교 유지). 그래서 두 목록은 **일부러 다르다** — CLONE/EXISTING 문서의 1번 선택은 AAA5 와 검증되지 않는다.
- 항목 추가: `CHECKS` 에 `check(detail, entry) -> None | (True, '') | (False, '반려 사유') | (CHECK_HOLD, '보류 사유')` 함수를 더한다(`entry` = 매칭된 `MapName` 행).
- 단계 의견: 합의 `[System R 합의]` / 반려 `[System R 반려] 숫자 확인 값 '13 이상' ↔ AAA4 10.5`(불일치 항목이 여럿이면 ` / ` 로 잇는다).
  처리자 표시 이름(`acted_by_name`)은 `System R`. MASTER 수동 처리는 MASTER 이름·입력 의견이 남는다.
- 반려 경로: 문서 `rejected` → 반려 이력 스냅샷(`rejected_agent='RS'`, 반려자 `system` / `System R`) → 반려 메일.
- **보류 경로(2026-11-13)**: RS 는 `pending` 그대로(문서 상태·3구역 변화 없음), 단계 의견만
  `[System R 보류] <불일치 항목 / …>` 로 바꾼다(예: `[System R 보류] Map Option 요청서 1|2|3|4|5 ↔ AAA5 1|2|3|4`,
  CLONE·EXISTING 은 끝에 `(CLONE: 4번만 비교)`). 이 의견은 **메일**(확인 요청 메일 특이사항·모든 메일의 결재 경로 카드
  `System R` 행)에만 보이고, **웹 상세 '결재 경로' 탭에는 보이지 않는다** — 아래 "알려진 한계".
  - **R 확인 요청 메일은 RS 단계당 1번만**(사용자 결정) — 같은 RS 에 `system_r_hold` 메일이 이미 적재돼 있으면 사유가 바뀌어도
    의견만 갱신한다. 재상신으로 새 회차 RS 가 생기면 다시 1번 보낸다. 수신자·문구는 `docs/MAIL.md` "System R 보류 확인 요청 메일".
  - 다음 주기에 다시 판정해 일치하면 합의(보류 의견은 `[System R 합의]` 로 바뀜), 반려 항목이 생기면 반려.
  - 보류가 풀렸는데 다른 항목이 대기면 지난 보류 의견을 지우고 대기한다(메일은 다시 보내지 않는다).
- 합의 경로: RS 합의 저장 → R(+RV)도 끝나 있으면 같은 트랜잭션에서 3구역 단계 생성·도착 메일(`views._advance_if_r_zone_complete` 재사용).
- 경합 방지: 판정 직전 문서를 잠그고(`select_for_update`) 상태·동결·대기 RS 를 다시 확인한다. 문서마다 별도 트랜잭션이라 한 문서 실패가 나머지를 막지 않는다.
- RS 반려 뒤 재상신은 Case T(R 생략) 대상이 아니다 — `rejected_agent='RS'` 는 생략 조건(P/J/O/E/추가 RA 반려)에 없어 2회차에 R·RS 를 다시 거친다.

### 메일

- 반려 메일(시스템 판정·MASTER 수동 반려 모두, 현재 회차 RS 가 `rejected` 이면): 제목 `[반려] [System R] {제목}`,
  안내 문구 "System R 검증에서 MAP 정보가 맞지 않아 의뢰서가 반려되었습니다. 반려 의견을 확인한 뒤 MAP 정보를 수정해 재상신해 주세요."
  (`mailer._is_system_r_rejected`, 상수 `SYSTEM_R_REJECT_COMMENT_PREFIX`·`SYSTEM_R_APPROVE_COMMENT`·`SYSTEM_R_SUBJECT_TAG`).
  수신자는 일반 반려 규칙과 같다(RS 는 팀·담당자가 없어 RS 몫의 수신자는 없다).
- 결재 경로 카드: 2구역에 `System R` 행(대기중/완료/반려 + 의견). RS 가 없는 회차는 `해당없음`
  (R 생략 회차 · System R 도입 전에 R 이 생성된 회차 · MAP 삭제 · ADI CD 변경).
- 머리말이 `[자동반려]` 로 시작하지 않으므로 '변경 감지' 배지·변경 감지 자동 반려 메일 분기와 섞이지 않는다
  (`serializers.is_layer_drift_auto_rejected` 는 2026-11-12 이전처럼 `[자동반려]` 머리말만 본다).

### 화면

- 결재 현황 '현재 단계': 2구역(RS 가 있는 회차)은 PL 단계처럼 **1열 2줄 그리드** — 1줄 `RFG`(R, 담당자 합의 후 RV 이름) /
  2줄 `System R`(이름 없음, 끝날 때까지 `대기중`). RS 가 없는 회차는 예전 단일 행 그대로(`utils/approvalTable.ts` `buildRStageGrid`).
  RS 는 담당자 미지정(`unassigned`) 판정에서 뺀다. 반려 문서는 단일 행에 `System R`(이름 없음).
- 목록 다운로드: R 완료 칸을 두 번 적지 않는다(`approvalListExport.ts`).
- ✅ **(2026-11-16) RFG 탭(`agent_R`)에 RS 포함** — RS 는 R 단계 검증의 일부라(사용자 결정) `STAGE_AGENT_GROUPS.R = ['R','RV','RS']`.
  **R 합의 후 RS 만 pending 인 문서도 RFG 탭에 뜬다**(이전엔 빠졌다). 같은 판정(`hasActiveStageStep`)을 쓰는 RFG 탭 건수·정렬
  (`getStagePendingEnteredAt`, 그 단계 pending 중 가장 이른 진입 시각)과 목록 다운로드 창 팀 R 필터에도 함께 적용된다. 탭 이름은 `RFG` 그대로. §3.2 참조.
- 상세 '결재 경로' 탭: 2구역 머리글 아래 `RFG` · `System R` 행. MAP 삭제·ADI CD 변경은 '해당없음' 묶음에 `System R`.
- MASTER: 상세 하단 [합의]/[반려] → 처리할 팀 선택 창에 `System R` 이 후보로 나온다(기존 MASTER 대신 처리 흐름 그대로).
  담당자 칸은 '담당자 미배정 (팀 전체)' 대신 **'시스템 판정'**(`approval.master_confirm_system_r`, en "System check")으로 표시한다(사용자 결정 2026-11-13).
- i18n: `approval.agent_RS`("System R" / "System R"). 가이드 기능 키는 두지 않는다(사용자 결정).

### 알려진 한계 / 확인하지 못한 것

- **제품 이름 행이 끝내 매칭되지 않거나 AAA4 가 채워지지 않으면 RS 가 계속 대기**하고 3구역이 열리지 않는다 — MASTER 수동 처리로 푼다.
- **보류(AAA5·AAA6 불일치)는 MAP 데이터가 바뀌거나 MASTER 가 수동 처리하기 전까지 계속된다** — 문서를 고치려면 반려 뒤 재상신해야 한다.
  RS 를 처리할 수 있는 사람은 지금도 MASTER 뿐이다(R 담당자는 메일을 받아도 RS 를 직접 합의할 수 없다).
- **웹 '결재 경로' 탭에 보류 사유가 나오지 않는다(2026-11-15 확인, 사용자 결정으로 기록만)** — 화면은 대기(pending) 단계의
  의견을 표시하지 않는다(`PagedDetailView.tsx` `stepToInfo` 는 approved·rejected·skip 만 comment 를 싣는다). DB(`ApprovalStep.comment`)
  에는 저장돼 있어 메일에는 나오지만, 웹에서는 System R 이 `대기중` 으로만 보여 멈춘 이유를 알 수 없다.
- **R(+RV)이 모두 합의하고 RS 만 보류로 남으면 의뢰자는 철회·중단을 요청할 수 없다(400, MASTER 즉시 삭제만 가능)** —
  위 "RS 만 남은 동안 중단 요청·진행 중 철회 불가"와 같은 원인이다. 보류는 MAP 데이터가 바뀔 때까지 이어지므로 이 상태가
  오래갈 수 있다(2026-11-15 재현 확인).
  라인이 `LINE_TO_LINEID_MAP` 에 없는 경우도 같다.
- R 이 끝나고 RS 만 남은 동안에는 중단 요청·진행 중 철회를 받을 수 없다(확인할 사람 단계가 없음, 400). 반려 후 철회는 가능.
  **현행 유지(사용자 결정 2026-11-13)** — 테스트 `test_pause_request_rejected_when_only_rs_is_pending` 이 이 동작을 고정한다.
- '숫자 확인 해당 있음'인데 **문서 쪽 값**이 비었거나 형식이 `'<N> 이상|이하'` 가 아니면 동기화로 채워지지 않아 RS 가 계속 대기한다
  (화면은 필수 드롭다운이라 정상 입력으로는 생기기 어렵다). **대기 + MASTER 수동 처리로 유지(사용자 결정 2026-11-13)**.
- **개발환경 스케줄러는 `sync_form_options` 를 돌리지 않는다**(`HEAVY_SYNC_JOB_IDS`) — 개발환경에서 RS 는 저절로 판정되지 않으므로
  아래처럼 직접 실행하거나 MASTER 로 처리한다.
- 배포 시점에 이미 R 이 생성된 진행 중 문서에는 RS 가 없어 R(+RV)만으로 진행되고 AAA4 검증을 받지 않는다(판정은 단계 생성 시점).
  3구역에 있던 문서도 더 이상 AAA4 로 반려되지 않는다.
- 소스 `X.Y` 에 `AAA4` 컬럼이 실제로 있는지, `partid_selection` 형식이 `api_mapname.partid` 와 맞는지는 2026-11-12 항목과 같이 **확인하지 못했다**.

### 테스트

- 백엔드: `SystemRStageTest`(32 — 생성/미생성 경로, R·RS 순서별 3구역 개방, RV 포함, Only MAP, 비교 규칙, 대기→판정, 결론 후 재판정 없음,
  다중 항목 반려 의견, 반려 경로·메일·이력, RS 반려 후 재상신, 동결, 실패 격리, MASTER 수동·비MASTER 403, 중단·철회 대상 제외, 경로 카드,
  '변경 감지' 배지 비간섭 + 2026-11-13 AAA5·AAA6 보류: 완전 일치·더 많음/적음·빈 AAA5·CLONE/EXISTING 4번만·AAA6·사유 결합·
  반려>보류·반려>대기·보류 중 AAA4 대기·메일 1회/회차별·R 미배정 시 TE_R → 총 45), `SyncFormOptionsSystemRHookTest`(4 — AAA5·AAA6 빈 값 행 저장 포함). 기존 흐름 테스트는 `_approve_pending_system_r` 로 R 합의 전에 RS 를 합의시킨다.
- 프론트: `approvalTable.test.ts` 2구역 그리드 7건 + RFG 탭 RS 포함 4건(2026-11-16), `approvalListExport.test.ts` 1건, `PagedDetailView.systemRRoute.test.tsx` 5건.
- 러너: `R-16`(RS 없음 추가), `R-17`~`R-21` 신설. 러너는 `flows.pass_system_r` 로 R 합의 전에 MASTER 가 RS 를 수동 합의한다.

### 수동 검증 (`http://localhost:10011`)

1. **생성** — 요청서 작성(요청 목적 `신규`, STEP2 '숫자 확인 값' `13 이상` + 사진 2장) → 상신 → 지정 PL 로그인 → 결재 현황 → 문서 → [합의].
   → 결재 현황 '현재 단계' 칸이 두 줄: `RFG 대기중` / `System R 대기중`. 상세 '결재 경로' 탭 2구역에 `RFG`·`System R` 행.
   (실패 신호: `RFG` 단일 행만 보임 / 3구역이 바로 열림)
2. **R 먼저 합의** — TE_R 로그인 → 지정하기 → [합의] → 상태 `진행중` 유지, '현재 단계' `RFG 완료` / `System R 대기중`, P·J·O 없음.
3. **시스템 판정(합의)** — DB 에서 그 라인(lineid)·제품의 `api_mapname` 행 `AAA4` 를 `14` 로(없으면 `partid='{제품}_01'` 로 1행 추가) →
   backend 컨테이너에서 `python manage.py shell -c "from api import system_r; print(system_r.judge_pending())"` → 출력 `{문서id: 'approved'}`.
   → 결재 현황에서 3구역 그리드(P·J·O·RA)로 바뀌고 '결재 경로' 탭 `System R` 행이 `합의 System R "[System R 합의]"`.
4. **시스템 판정(반려)** — 1번처럼 새 문서를 2구역까지 올리고 AAA4 를 `10` 으로 → 같은 명령 → `{문서id: 'rejected'}`.
   → 상태 `반려`, '현재 단계' `System R`(반려), 결재 경로 탭 의견 `[System R 반려] 숫자 확인 값 '13 이상' ↔ AAA4 10`,
   이력 조회 '반려' 탭 반려자 `System R`, 메일 큐 제목 `[반려] [System R] …`. 결재 현황 목록에 '숫자 불일치' 배지는 **없어야** 한다.
5. **대기** — AAA4 를 비우거나 행을 지우고 같은 명령 → `{}` 이고 문서·RS 그대로(실패 신호: 반려/합의됨). 값을 채우고 다시 실행하면 판정된다.
6. **MASTER 수동** — 2구역 문서를 MASTER 로 열기 → 하단 [합의] → 팀 선택 창에 `System R` → 선택 후 합의 → RS `합의(마스터 이름)`.
   TE_R 계정 화면에는 System R 합의 버튼이 없어야 한다.
7. **해당없음** — MAP 삭제·ADI CD 변경 문서의 결재 경로 탭에서 `System R` 이 '해당없음' 묶음에 있다.
8. **RFG 탭 RS 포함(2026-11-16)** — 2번 상태(R 합의, RS 대기) 문서에서 결재 현황 → `RFG` 탭 → 그 문서가 목록에 있고 탭 건수에 포함된다.
   3번처럼 RS 합의 후 다시 `RFG` 탭 → 문서가 빠지고 `PHPSI`(P) 등 3구역 탭으로 옮겨간다. '⬇ 목록 다운로드' 창에서 팀을 R 만 체크해도 2번 상태 문서가 포함된다.
   (실패 신호: R 합의 직후 문서가 RFG 탭에서 사라짐)

## 요청서 상세 모달 — 검토중 시각 표시 + CC 적용 여부 이동 (2026-10-05)

### 1. 결재 경로 탭: '검토중' 단계에도 시간 표시
- 단계는 생성 시 담당자가 없으면 '대기중'이고, **검토중 클릭(`claim-step/`, J/O/E/P)** 또는
  **담당자 지정(`assign-step/`, R)** 으로 담당자가 들어가며 '검토중'이 된다. 이 전환 시각을 저장하는
  필드가 없었으므로 `ApprovalStep.review_started_at`(DateTimeField, null 허용)을 추가했다
  (마이그레이션 `0049_approvalstep_review_started_at`, 직렬화 필드·`ApprovalStepFrontend` 타입 포함).
- 기록/초기화 시점(`backend/api/views.py`):

| 동작 | review_started_at |
|---|---|
| `claim_step`(검토중 클릭) / `assign_step`(R 지정) | 현재 시각 기록 |
| `change_route`(결재 경로 변경으로 새로 추가된 PL) | 현재 시각으로 기록 |
| `unclaim_step`(검토중 취소) | 비움 |
| 합의한 J/O 의 내용 변경 되돌림(재개·진행 중 Partial Shot 변경, 2026-11-30) | 비움(다시 검토중을 눌러야 함) |
| `resume`(재개) | 건드리지 않는다(2026-11-30 — 중단 전 값 그대로). 이전: R/P/J/O/E 비움, PL/SA/RA 재개 시각 기록 |

- 화면(`PagedDetailView.tsx` `stepToInfo`): 검토중 행에 `review_started_at` 을 표시한다. 값이 없으면
  - 동작으로 검토중이 되는 단계(R/P/J/O/E, 상수 `REVIEW_START_BY_ACTION_AGENTS`)는 **시간을 비운다** —
    기능 도입 전에 검토중이 된 기존 데이터는 기록이 없기 때문(생성 시각으로 대신 채우면 틀린 시간이 보임).
  - 상신 때부터 담당자가 정해져 바로 검토중인 단계(PL/SA/RA/RV/PV/EV)는 단계 생성 시각(`created_at`)을 쓴다.

### 2. CC 적용 여부(`mshot_change_cc`) → '의뢰 상세' 탭
- '기타' 탭 MAP 섹션에 있던 칩을 '의뢰 상세' 탭의 **상세 정보 카드**(PRODUCT 담당자 아래)로 옮겼다.
  노출 조건은 그대로(ADI CD 변경 제외), 값이 없어도 숨기지 않고 회색 '없음' 칩. 재상신 변경 강조·이력 확인 유지.
- '기타' 탭은 유지하되 섹션이 없으면 '기타 / 없음' 카드 하나만 보인다(export 버튼 유지). ADI CD 변경 문서도
  동일하게 '없음'(예전의 안내 문구 대신).
- 엑셀: 상세 정보 시트에 `CC 적용 여부` 행 추가(ADI CD 변경 제외), 기타 텍스트 시트는 `기타 | 없음` 한 행.
- `request.etc_section_map` i18n 키는 현재 미사용(삭제하지 않고 남김).

### 3. 수동 검증
1. 결재 현황 → 진행 중 의뢰서 클릭 → '결재 경로' 탭 → J/O/E/P 중 대기중 단계가 있는 문서에서 해당 팀 계정으로
   '검토중' 클릭 → 다시 결재 경로 탭: 그 행에 검토중 배지 + 이름 + 이메일 + **클릭 시각**이 보이면 정상.
2. 같은 단계에서 검토중 취소 → 행이 '대기중'으로 돌아가고 시간이 사라지면 정상.
3. 의뢰 상세 탭 → 상세 정보 카드에 'CC 적용 여부' 칩(값 없으면 회색 '없음'), 기타 탭에는 '없음'만 보이면 정상.

## 상세 모달 — 탭별 '모든 이력 확인' + 이력 추적 항목 추가 (2026-10-19)
- 상세 모달 각 탭(의뢰 상세 · R · J-ayer · O-ayer · 뼈찜 · 기타)의 `📊 export` 옆에 `🕘 모든 이력 확인` 버튼을 추가했다. 누르면 **그 탭의 변경을
  인접 회차 구간마다** 모아 보여주는 창이 열린다. 이 페이지(진행 중 화면)의 '이력 확인'은 여전히 직전 회차와만 비교하므로, 값이 되돌아온 변경(A→B→A)이나
  지워진 J/O/뼈찜 행은 이 창에서 확인한다. 이력 조회(`HistoryPage`)에도 같은 버튼이 있다.
- 이력 추적이 없던 Inter(R 탭 '3번')·MAP 삭제 이유(버튼 누락)·ADI CD 스텝·ADI CD 동일 변경 적용 대상·병합 결과에 변경 강조 + '이력 확인'을 붙였다.
  화면 표시값끼리 비교하므로 화면에 안 보이는 잔여 값만 다르면 강조되지 않는다.
- 결재 흐름(상신·합의·반려·중단·철회·결재선) 로직은 바뀌지 않았다 — 화면 표시만 추가. 상세(동작 규칙·i18n 키·테스트·수동 검증)는
  `docs/REQUEST.md` 의 "기능 추가 (2026-10-19 — 상세 보기 '모든 이력 확인' …)" 절 참조.

## 중복 상신 차단 (2026-11-04)

**배경**: 반려된 요청서를 수정·재상신하지 않고 새 요청서를 작성해 상신하는 일이 잦아, 반려 문서는 남고 새 문서만
늘어났다. 같은 요청서의 **최초 상신**을 막고, 반려 문서면 그 문서를 수정 후 재상신하도록 안내한다.

### 판정 규칙 (`RequestDocument.find_duplicate`, `backend/api/models.py`)
- **기준 키**: `detail.line` · `detail.partid_selection` · `detail.process_id` 세 값이 **모두 완전 일치**(공백 정리 없음 —
  제목·흐름도 굵은 행 `flowComboKey` 와 같은 키). 하나라도 비어 있으면 판정하지 않는다.
- **막는 상태**: `rejected`(반려) · `under_review`(검토중) · `pause`(중단). `draft`·`approved` 는 막지 않는다.
- **범위**: 작성자·지역(국내/해외)과 무관하게 **전체 문서**(2026-11-04 사용자 결정).
- **요청 목적**: 'MAP 삭제' 문서는 'MAP 삭제' 문서끼리만, 그 외 목적(일반·Only MAP·ADI CD 변경)은 'MAP 삭제' 가 아닌
  문서끼리만 비교한다 — MAP 정보가 잠긴 반려 문서도 'MAP 삭제 후 새 요청서' 처리(§2 Case M 'MAP 정보 잠금')를 할 수 있게.
- 여러 건이면 **반려 문서를 먼저**, 같은 상태끼리는 최신(id 큰) 문서 1건을 돌려준다.
- 키가 `additional_notes` JSON 안에 있어 상태 + `product_name`(저장 시 항상 `detail.partid_selection` 값)으로 먼저 좁힌 뒤 비교한다.

### 적용 지점
| 지점 | 동작 |
|---|---|
| 프론트 `RequestPage` `goToStep` STEP1 관문 (2026-11-09) | **신규·임시저장 문서**에서 STEP1 '다음'(또는 인디케이터 탭으로 앞 단계 이동)을 누르면 STEP1 검증 통과 직후 `duplicate-check` 호출. 중복이면 STEP1 에 머물고 안내 모달(완전 차단, '계속 진행' 없음). 상세는 `docs/REQUEST.md` "기능 변경 (2026-11-09 …)" 절 |
| 프론트 `RequestPage` `openSubmitConfirm` | **신규·임시저장 문서**에서 '상신'을 누르면 상신 모달을 열기 전에 `duplicate-check` 호출. 중복이면 상신 모달 대신 안내 모달. STEP1 관문 이후 키·요청 목적이 바뀌었거나 그사이 다른 사람이 상신한 경우 대비로 유지(2026-11-09 사용자 결정) |
| 백엔드 `submit` `_validate_not_duplicate` | 같은 규칙으로 400(API 직접 호출 우회 방지 안전망). 인가 직후, 다른 검증보다 먼저 |
| `resubmit` · `requester-resubmit` · `resume` · `peer-submit` 등 | **검사하지 않는다** — 이미 결재 현황에 있는 문서(기존 중복 문서 포함)의 결재에 영향을 주지 않기 위해(2026-11-04 사용자 결정) |

### 안내 모달
- 반려 문서와 중복: `request.duplicate_rejected_msg`(새로 작성하지 말고 반려된 요청서를 수정 후 재상신).
- 검토중·중단 문서와 중복: `request.duplicate_in_progress_msg`.
- 문서 제목 · 상태(`common.status_*`) · 의뢰자를 보여 준다.
- `can_open`(호출자의 조회 스코프 `get_queryset` 에 그 문서가 있는가)이 참이면 **[요청서로 이동]** → `/approval?id={id}`(상세 모달 자동 오픈).
  거짓(해외 PL 이 국내 문서와 겹친 경우)이면 버튼 없이 의뢰자에게 문의하라는 문구(`request.duplicate_contact_requester`).
- 확인 API 호출이 실패하면 경고 토스트(`request.duplicate_check_failed`) 후 상신 모달을 그대로 연다 — 서버 `submit` 이 다시 막는다.
- 작성 중이던 새 문서는 임시저장(draft) 상태로 남는다(삭제하지 않는다).

### 설정 — `DUPLICATE_SUBMIT_CHECK_ENABLED` (`config/settings/base.py`)
- 기본 켜짐. 환경변수 값이 정확히 `False` 일 때만 끈다(끄면 `duplicate-check` 는 항상 `{duplicate: null}`, `submit` 도 검사 안 함).
- **개발환경에서 결재 케이스 러너를 돌릴 때만 끈다** — 러너는 같은 마스터 데이터 조합으로 여러 문서를 상신하고 지우지 않는다.
  절차는 `scripts/approval_cases/README.md` 준비 6번. 운영 `.env` 에는 넣지 않는다.

### 알려진 한계
- **이미 쌓인 중복 문서는 정리하지 않는다**(이번 범위 밖). 기존 반려 문서와 같은 키의 새 문서는 이제부터 상신이 막힌다.
- MAP 정보가 잠긴 반려 문서: 'MAP 삭제' 요청서는 상신되지만, **그 뒤의 새 일반 요청서는 원래 반려 문서에 계속 막힌다**.
  (2026-11) 이제 반려 문서도 철회할 수 있으므로(Case J "반려 문서 철회"), 원래 반려 문서를 철회 요청 → 관여 팀
  확인으로 삭제하거나 MASTER 가 삭제한다.
- 다른 사람의 반려 문서와 겹치면 본인은 그 문서를 재상신할 권한이 없다(의뢰자·공유 그룹 멤버·MASTER 만). 모달의 의뢰자 이름으로 연락한다.
- 반려 문서를 편집하면서 라인·제품·process_id 를 다른 진행 중 문서와 같게 바꿔 재상신하는 것은 막지 않는다(재상신은 검사하지 않음).

### 테스트
`backend/api/tests.py` `DuplicateSubmitBlockTest` 11건 — 반려/검토중/중단 차단, draft·approved 허용, 키 하나라도 다르면 허용,
MAP 삭제 그룹 분리, 빈 키 미판정, 기존 반려 문서 재상신 비차단, 확인 API 응답(반려 우선·필드·자기 제외·해외 PL `can_open=false`), 설정 off.

## CC 적용 여부 — 잠금·R/O 재합의 제외 (2026-11-27)

**배경(사용자 결정)**: R 합의 후 3구역에서 반려된 문서의 CC 적용 여부(`mshot_change_cc`)를 바꾸려 했는데, 이 필드가
`MAP_INFO_FIELDS` 에 들어 있어 ① MAP 정보 잠금으로 요청자는 수정할 수 없었고(PATCH 400) ② MASTER 가 바꾸면 R·System R
에 이어 이미 합의한 O 까지 다시 합의해야 했다(재현 테스트로 확인). CC 적용 여부는 상세 모달에서도 MAP 정보(R) 탭이 아니라
'의뢰 상세' 탭에 있는 항목이라 R팀과 관계가 없다 — R 이 다시 볼 필요도, R 합의로 고정할 필요도 없다. O 재합의에서도 제외한다.

### 동작
| 판정 | 비교 필드 | CC 적용 여부만 바꿨을 때 |
|---|---|---|
| MAP 정보 잠금 (`changed_map_info_fields`, `update` 400) | `MAP_INFO_REVIEWED_FIELDS` + `MAP_LOCK_STEP1_FIELDS` | 잠기지 않음 — 저장 200 |
| R 생략 (Case T, `_should_skip_r_stage`) | `MAP_INFO_REVIEWED_FIELDS` + line~process_id + Jayer | R·System R 생략 |
| O 생략 (Case U, `o_review_content_same`) | `MAP_INFO_REVIEWED_FIELDS` + Jayer + Oayer | O 생략 |

- `RequestDocument.MAP_INFO_NOT_REVIEWED_FIELDS = ('mshot_change_cc',)`, `MAP_INFO_REVIEWED_FIELDS` = 그 외 MAP 정보 필드.
  `MAP_INFO_FIELDS` 자체에서는 빼지 않는다 — 프론트 `mapInfoDefaults()`(StepMap 소유 필드 초기화)와 같은 키 목록이어야 한다.
- 다른 MAP 정보 필드가 함께 바뀌면 종전대로 잠금·재합의 대상이다.
- 편집 화면(`StepMap.tsx`): 잠금을 영역 전체 fieldset 1개에서 구간별 `MapInfoLockArea`(display:contents fieldset +
  `.map-info-locked` 흐림)로 나눴다. CC 선택칸만 구간 밖에 있어 잠긴 문서에서도 **같은 자리**("X표시 변경 여부" 옆)에서 바꿀 수 있다.
- 결재 흐름 액션 API·메일은 바뀌지 않았다. 상세 모달 '의뢰 상세' 탭의 CC 칩 변경 강조·이력 확인은 종전대로 동작한다.

### 테스트
- `MapInfoLockedFieldCoverageTest.test_mshot_change_cc_is_allowed_when_locked`(종전 `..._is_rejected_when_locked` 400 → 200),
  `test_mshot_change_cc_stays_in_map_info_fields`, `test_mshot_change_cc_change_keeps_o_review_same`.
- `RSkipStageIntegrationTest.test_cc_only_change_skips_r_and_o_on_resubmit` — R·O 합의 → J 반려 → 요청자가 CC 만 바꿔 저장(200)
  → 재상신 → 2회차에 R·RS·O 없음, J·P 생성.
- 프론트 `mapInfoLockKeyboard.test.tsx` '잠긴 C가문 문서에서 CC 적용 여부만 선택할 수 있고 나머지 칸은 잠긴다'.
- 위 테스트는 모두 수정 전 코드에서 실패함을 확인했다.

### 수동 검증
1. 결재 현황 → R 합의를 마치고 3구역(J/P/E/비고정 RA 등)에서 반려된 **C가문** 문서 → [수정·재상신] → MAP 정보 단계:
   🔒 안내와 함께 다른 칸은 흐리게 잠기고, **CC 적용 여부 선택칸만 선명하게 선택 가능**하면 정상.
2. CC 적용 여부만 바꿔 재상신 → PL 합의 → 결재 경로 탭에서 2회차 **R 이 '해당없음'**, 1회차에 O 가 합의했다면 **O 도 생략**,
   J/P 등 3구역이 바로 열리면 정상. R·O 가 대기중으로 다시 생기면 실패.
3. 대조군: X표시 변경 여부 등 다른 MAP 정보는 같은 화면에서 바꿀 수 없어야 한다(잠금 유지).
4. 상세 모달 '의뢰 상세' 탭 → CC 적용 여부 칩이 빨간 테두리(변경 강조) + 이력 확인으로 이전 값이 보이면 정상.

---

## XXXXXX '정규' 매칭 (2026-12-28)

**의도(사용자)**: 다른 시스템이 XXXXXX 중 **실제로 필요한 행**만 받아 확인할 수 있게, J-ayer 행과 XXXXXX 행을 1:1 로 짝짓는다.
자동으로 정해지지 않는 것은 P팀이 고른다. J-ayer 정보 탭과 J-ayer 데이터는 바꾸지 않는다(읽기만 한다).

### 규칙
| 항목 | 내용 |
|---|---|
| 켜기 | `.env` `JAYER_EXTRA_MATCH_SD_KEYWORDS`(쉼표 구분, 대소문자 무관·부분 일치). 비우면 하위 탭·합의 차단·외부 전달이 모두 없다. 변경 후 backend 재시작 |
| 대상 J-ayer 행 | SD 에 키워드가 들어 있고 ST 가 'X' 가 아닌 행. ST 'X' 행은 개수에도 넣지 않는다 |
| Layer 비교 | 앞뒤 공백만 빼고 완전히 같아야 한다(`10` 과 `010` 은 다르다). 빈 Layer 끼리는 짝짓지 않는다 |
| 자동 매칭 | 같은 Layer 에 J-ayer·XXXXXX 가 서로 1개씩일 때. P팀이 다른 값('대상 없음')으로 바꿀 수 있다 |
| P팀 선택 | 한쪽이라도 여러 개면 P팀이 고른다. **1:1 만** — XXXXXX 1개는 J-ayer 1개에만 쓴다(서버도 400 으로 막는다) |
| 상태 | `자동` / `P 확정` / `P 확인 필요` / `대상 없음`(같은 Layer 의 XXXXXX 가 없거나 P팀이 '대상 없음'을 고름) |

### 화면 (2026-12-29)
의도(사용자): XXXXXX 가 많고 골라야 할 행이 듬성듬성 있어도 바로 찾아 고르고, SD 까지 보면서 고를 수 있게 한다.
- **선택 필요한 행 먼저**: `P 확인 필요` 행만 위 표('선택 필요 N건')에 모으고 나머지는 아래 표('그 외 N건')에 둔다. 저장된 상태로 나누므로
  고르는 중에는 행이 움직이지 않고 [저장]하면 아래로 내려간다. 선택 필요가 0건이면 제목 없이 표 하나만 나온다. 조회 전용도 같다.
- **정렬**: 두 표와 엑셀 '정규' 시트는 J-ayer SP 오름차순(`extraMatch.ts` `sortMatchRows` — 작성 화면 `sortRowsBySp` 와 같은 규칙). 엑셀은 한 표로 둔다.
  서버 응답·외부 API `items`·합의 차단 안내의 Layer 목록은 종전대로 Layer 순이다.
- **드롭다운**: 수정할 수 있을 때는 XXXXXX-SP·SD 를 한 칸(`XXXXXX-SP · SD`)으로 합쳐 그 폭 전체를 쓰고, 고른 뒤에도 `SP · SD` 가 함께 보인다.
  조회 전용은 SP·SD 두 칸 그대로다.

### 합의 차단
- **P 단계를 끝내는 합의만** 막는다 — 검토자(PV)를 지정하지 않은 담당자(P)의 합의, 또는 마지막으로 남은 검토자의 합의(`views._finishes_p_stage`).
  검토자를 지정한 담당자와 중간 검토자의 합의는 막지 않고, 합의 창에 남은 Layer 를 안내한다. MASTER 의 대신 합의도 같다. **반려는 막지 않는다.**
- `P 확인 필요`가 남아 있으면 `approve-step/` 이 어떤 쓰기보다 먼저 400 을 준다. 화면은 같은 판정으로 먼저 안내하고 '정규' 탭을 연다.
- 저장하지 않은 선택이 있으면 화면이 합의를 막는다(P·PV 모두).

### 수정 권한 (`extra_match.can_edit`)
- P 단계가 열린 뒤 ~ P 최종 합의 전: **TE_P·TE_Q 누구나**(담당자가 합의한 뒤 검토자도). 고쳐도 담당자 합의는 유지된다.
- P 최종 합의 뒤: **MASTER 만**(Q 단계가 남아 있어도 확정·잠금은 P 가 끝날 때다 — 2026-12-28 사용자 결정). 반려·중단(`pause`) 문서와 철회·중단 요청 확인 대기 중인 문서는 고칠 수 없다.
- 이력 조회 화면은 조회 전용이다. API 는 MASTER 의 완료 문서 수정을 허용하지만 화면은 없다.

### 확정·재상신
- P 단계가 끝나는 순간의 결과를 확정해 외부 API `extra_layer_match` 로 내보낸다(`docs/EXTERNAL_API.md` §2). 확정 뒤에는 키워드를 바꿔도 결과가 그대로다.
- '정규' 탭의 행 전부를 확정 전 것까지 보내는 전용 외부 API 가 따로 있다(2026-12-30, API 별 키 + 등록된 loginid, 결재 완료·임시저장 제외) — `docs/EXTERNAL_API.md` §6.
- 새 회차를 상신하면(`layer_drift.reset_document_drift`) 확정은 지우고 P팀이 고른 값은 남긴다. **그 Layer 의 행 구성(SP·SD·Layer·PP)이
  달라진 Layer 만** 다시 확인한다('내용 변경' 표시, Update 날짜는 보지 않는다).
- 확정 뒤 J-ayer 행이 'X' 가 되면 그 짝만 빠지고 P 합의는 유지된다(남은 행을 새로 자동 매칭하지 않는다).
- **기능 배포 전(또는 키워드를 켜기 전)에 P 최종 합의가 끝난 문서**는 확정 기록이 없어 외부 API 에 `confirmed: false` 로 나간다.
  진행 중 문서는 MASTER 가 '정규' 탭에서 저장하면(남은 확인이 없을 때) 그때 확정된다.

### P 합의 뒤 변경 표시 (2026-12-30)
의도(사용자): P 합의가 끝난 뒤 정규 매칭이 바뀌면 J·O 등이 상세 모달에서 바로 알아볼 수 있게 한다. **화면 표시만** 한다 —
메일·엑셀·외부 API·J/O 합의 상태는 바꾸지 않는다(알림 방법은 사용자가 따로 정한다).

| 위치 | 표시 |
|---|---|
| 상세 모달 탭 위(어느 탭에서나, 모든 사용자) | 파란 띠 'P 합의 후 정규 매칭 변경 N건 · 최근 변경: 이름 · 일시' + `변경 내용 보기`('정규' 탭으로 이동) |
| `XXXXXX` 탭 이름 | 파란 점 |
| '정규' 표 | 바뀐 행을 **SP 순 제자리에서** J/O/뼈찜 표와 같은 방식(빨간 테두리·연한 빨간 배경·맨 앞 `이력 확인`)으로 표시. 값은 현재 값만 보인다. 맨 앞 칸은 바뀐 행이 있을 때만 생긴다 |
| `이력 확인` | J/O/뼈찜과 같은 창(`RowDiffModal`) — `변경 전` = P 합의 당시, `변경 후` = 현재 |

- **비교 기준은 P 합의 당시 값**이다. 여러 번 바뀌어도 당시와 현재만 비교하고, 원래 값으로 되돌리면 표시가 모두 사라진다.
- 바뀐 것으로 보는 경우: 고른 XXXXXX 가 다름('대상 없음' 포함) / 짝의 J-ayer Layer·SP·SD 가 다름 / J-ayer 내용이 바뀌거나 새로 생겨 `P 확인 필요`가 됨 /
  당시 짝이 있던 J-ayer 행이 대상에서 빠짐(ST 'X' 등). 빠진 행은 서버 `rows` 에 없지만 화면이 제자리에 상태 `제외됨` 으로 남긴다.
  매칭과 무관한 J-ayer 수정(ITEM ID 등)과 '대상 없음'이던 행이 빠진 것은 표시하지 않는다.
- 최근 변경자·일시를 남기는 경로: MASTER 의 '정규' 탭 저장, 의뢰서 수정 저장(MASTER `수정 (결재 유지)`·작성자의 중단 중 수정),
  J-layer 공유 필터 저장(J 합의 전 문서의 행을 'X' 로 바꾼다).
- 새 회차를 상신하면 확정과 함께 지워진다. 이력 조회 화면에도 똑같이 나온다.
- 이 기능 배포 전에 '정규' 탭에서 고친 것은 당시 값이 없어 표시할 수 없다. 배포 전 J-ayer 수정으로 바뀐 것은 표시되지만 변경자·일시가 없다.

### 코드
| 위치 | 역할 |
|---|---|
| `backend/api/extra_match.py` | 매칭 판정·저장·확정·응답 형식 전부. P 합의 뒤 변경은 `record_change`(기록)·`_changes_after_confirm`(비교, 상세 응답 `extra_layer_match.changes`) |
| `RequestDocument.extra_layer_match`(마이그레이션 `0075_requestdocument_extra_layer_match`, JSON, null 허용) | P팀 선택값(`choices`) + 확정 결과(`confirmed`, 그 안에 P 합의 당시 값 `baseline`·마지막 변경 `last_change`) |
| `views.update_extra_match` / `views.approve_step` | 저장 API / 차단·확정 |
| `components/ExtraMatchPanel.tsx`, `utils/extraMatch.ts` | '정규' 표 / 화면·엑셀 공용 규칙 |
| `components/RowDiffModal.tsx` | 변경 행 표시·`이력 확인` 창 — J/O/XXXXXX/뼈찜/'정규' 표 공용 |
| `utils/detailExport.ts` `addExtraMatchSheet` | XXXXXX export·전체 export 의 'XXXXXX' 시트 바로 뒤 '정규' 시트(기능이 켜져 있을 때만) |

가이드 기능 키는 추가하지 않았다(사용자 결정). 테스트: `api.tests.ExtraMatchTest`, `PagedDetailView.extraMatch.test.tsx`, `ApprovalPage.extraMatch.test.tsx`.

### 수동 검증
준비: `.env.dev` 에 `JAYER_EXTRA_MATCH_SD_KEYWORDS` 값을 넣고 backend 재시작 → SD 에 그 단어가 든 J-ayer 행이 있고, 한 Layer 에 XXXXXX 가 2개 이상인 의뢰서를 3구역까지 진행.
1. (TE_P, 검토중 선점 후) 결재 현황 → 의뢰서 → XXXXXX → '정규': 1:1 Layer 는 `자동`, 여러 개인 Layer 는 주황 줄 `P 확인 필요`면 정상.
   주황 줄만 위 '선택 필요' 표에 모여 있고, 두 표 모두 J-ayer SP 순이고, 드롭다운에서 고른 뒤 `SP · SD` 가 잘리지 않고 보이면 정상.
   고르는 순간 행이 움직이면 실패, [저장] 뒤 아래 표로 내려가면 정상.
2. 검토자 없이 [합의]: 합의 창이 열리지 않고 남은 Layer 번호가 든 빨간 안내가 뜨면 정상. 합의가 되면 실패.
3. 검토자를 지정하고 [합의]: 합의 창에 남은 Layer 안내가 보이고 합의되면 정상.
4. (지정된 검토자) '정규'에서 값을 고르고 저장 전 [합의] → '저장하지 않은 매칭' 안내 → [저장] → [합의] 성공이면 정상.
5. (P 최종 합의 뒤 TE_P) 드롭다운이 없고 '고칠 수 없습니다'가 보이면 정상. MASTER 는 드롭다운이 보인다.
6. 반려 → 한 Layer 의 J-ayer PP 만 바꿔 재상신 → 3구역 도달: 그 Layer 만 `P 확인 필요`·`내용 변경`이고 나머지는 `P 확정`이면 정상.
7. (P 최종 합의 뒤 MASTER) '정규'에서 한 행을 다른 XXXXXX 로 바꾸고 [저장]: 파란 띠와 `XXXXXX` 탭 점이 생기고, 그 행이 제자리에서 빨갛게 표시되면 정상.
   행이 위로 올라가거나 이전 값이 표에 보이면 실패. `이력 확인`은 `변경 전`(P 합의 당시)·`변경 후` 두 줄.
8. (TE_J) 같은 의뢰서를 열면 '의뢰 상세' 탭에서도 파란 띠가 보이고, `변경 내용 보기`가 '정규' 탭을 열면 정상.
9. (MASTER) 원래 값으로 되돌려 저장: 띠·점·빨간 표시가 모두 사라지면 정상.
10. (MASTER) `수정 (결재 유지)`에서 짝이 있는 J-ayer 의 ST 를 X 로 저장: 그 행이 `제외됨`으로 빨갛게 남고 J·O 합의 상태가 그대로면 정상.

---

## QQQ(Q) 단계 (2026-12-28)

의도: `TE_P` 와 `TE_Q` 는 사실상 같은 팀이지만 **P 검증과 Q 검증의 목적이 달라** 결재 단계를 나눈다.

### 규칙
| 항목 | 규칙 |
|---|---|
| 순서 | `P → PV(선택) → Q → QV(선택)`. Q step 은 P 단계(담당자 + 지정된 검토자 전원)가 끝나는 합의와 **같은 트랜잭션**에서 만든다(`_create_q_stage`) |
| 다른 단계와의 관계 | 같은 구역의 J·O·E·후결자와는 병렬. MAP 삭제는 `P→Q`·J·O 가 모두 끝나야 R 이 열리고, ADI CD 변경은 `P→Q`·J 가 끝나면 승인된다. Only MAP 은 P·Q 가 없다 |
| 담당 | **`TE_P`·`TE_Q` 가 P·PV·Q·QV 를 모두** 처리한다. 두 역할의 다른 권한도 전부 같다(`UserProfile.P_TEAM_ROLES`). 같은 사람이 P 와 Q 를 둘 다 합의할 수 있다 |
| 방식 | P 와 동일 — [검토중] 선점, 합의할 때 검토자(QV) 다중 지정(선택), 검토자 전원 합의(AND). 검토자 후보는 TE_P·TE_Q |
| 기한 | **없다**(`due_date=None`). 최종 완료예정일 계산에도 넣지 않는다 |
| 반려 | P 반려와 같다 — 즉시 `rejected`, 재상신 때 R 생략(Case T)·O 생략(Case U)도 P 반려와 같은 조건. 새 회차는 P 부터 다시 |
| 중단·철회 | P 와 Q 는 서로 다른 단계로 각각 확인 대상이 된다 |
| 변경 감지 자동 반려 | P·Q·J·O 가 모두 합의돼야 멈춘다(`layer_drift.PJO_AGENTS`) |
| P 완료 기준 유지 | XXXXXX '정규' 매칭 확정·잠금, JOB·OVL 에 가는 P 완료 통보, 외부 API `p_approved` 는 모두 **P 가 끝날 때** 그대로 |
| 화면 이름 | `QQQ`(ko/en 같음). 메일의 단계 이름은 `Q` |

### Q 없이 진행하는 회차 (배포 시점에 P 가 이미 끝난 의뢰서)
- 배포 전에 P 단계가 끝난 회차에는 Q 를 만들지 않는다. 아직 끝나지 않은 회차는 Q 를 거친다(사용자 결정).
- 판정: **P(+PV)가 전원 합의인데 Q step 이 없으면** Q 없이 진행하는 회차다. 백엔드 `RequestDocument.is_q_skipped(round)`,
  프론트 `isQSkippedRound`. 별도 플래그·데이터 변환은 없다(마이그레이션 `0076` 은 선택지 변경뿐).
- 반려 후 재상신하면 새 회차부터 Q 를 거친다.

### 화면
- **목록 '현재 단계'**: 6칸 그대로, PHPSI 칸 한 줄에 `PHPSI[뱃지] → QQQ[뱃지]`.
- **필터 탭 'QQQ'**·**엑셀 '목록 다운로드'의 팀**: PHPSI 다음에 추가. Q(또는 QV)가 진행 중인 의뢰서.
- **상세 '결재 경로' 탭**: PHPSI 다음 행. 열리기 전 `대기중`, Q 없이 진행하는 회차·Only MAP 은 `해당없음`.
- **권한 관리**: `TE_Q` 탭(`TE_P` 옆, 상단 이름표는 `AGENT Q팀`). '상신 받기' 토글도 TE_P 와 같이 보인다.
- 가이드 기능 키(`feature_key`)는 추가하지 않았다(사용자 결정).

### 테스트
백엔드 `api.tests.QStageTest`, 프론트 `utils/approvalTable.test.ts`·`utils/approvalListExport.test.ts`·`components/ApprovalFlow.test.tsx`·
`components/StageGrid.test.tsx`·`components/PagedDetailView.qStageRoute.test.tsx`·`pages/ApprovalPage.qStage.test.tsx`, 러너 그룹 Q(Q-01~Q-08).

### 수동 검증 (`http://localhost:10011`)
준비: `create_users` 로 `agent_q1~q3`(TE_Q)을 만들고, 일반 의뢰서를 상신해 PL·RFG·System R 합의까지 진행한다.
1. [`agent_p1`] 결재 현황 → 그 의뢰서의 '현재 단계': PHPSI 칸이 한 줄로 `PHPSI 대기중 → QQQ 대기중` 이면 정상. QQQ 가 별도 칸으로 나오면 실패.
2. [`agent_p1`] 제목 클릭 → [검토중] → 검토자 없이 [합의]: PHPSI `완료`, QQQ `대기중`. 의뢰서는 아직 검토중이어야 한다.
3. [`agent_q1`] 상단 'QQQ' 탭에 그 의뢰서가 보인다 → 상세 → [검토중] → 검토자로 `agent_p2` 를 고르고 [합의] → 목록 이름이 검토자로 바뀌면 정상.
4. [`agent_p2`] [합의] → QQQ `완료`. JOB·OVL·MASK·후결자까지 끝나면 `결재완료`. QQQ 가 남았는데 `결재완료`가 되면 실패.
5. [`agent_q1`] 새 의뢰서의 **PHPSI** 를 [검토중] → [합의] 할 수 있으면 정상(역할 교차).
6. [`agent_q1`] QQQ 를 [검토중] → [반려] → `반려됨`. 작성자가 MAP·J-ayer 를 바꾸지 않고 재상신하면 RFG 없이 PHPSI 부터 다시 시작한다.
7. [`agent_j1`] QQQ 가 열린 의뢰서에서 QQQ 의 [검토중]·[합의] 버튼이 보이지 않아야 한다.
8. [`master`] 권한 관리 → `TE_Q` 탭 → 사용자 추가·메일 설정('상신 받기' 포함)이 `TE_P` 탭과 같으면 정상.
9. 배포 전에 PHPSI 가 끝난 의뢰서: QQQ 가 `해당없음`이고 나머지가 끝나면 바로 `결재완료`. 계속 검토중에 멈추면 실패.
