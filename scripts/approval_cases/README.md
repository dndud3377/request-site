# 결재 경우의 수 케이스 러너 (개발환경 전용)

`docs/APPROVAL_CASES_VALIDATION.md` 에 열거한 **172개 케이스를 개발환경에서 실제로 실행**한다.

- **개발용 사이트의 Django REST API 를 직접 호출**해 케이스마다 의뢰서를 **실제로 상신**하고
  결재를 끝까지 진행한다. 화면 조작이나 모의 객체 없이
  `POST /api/documents/` → `submit/` → `peer-approve/` → `assign-step/`·`claim-step/` →
  `approve-step/`·`reject-step/` → `request-pause/`·`withdraw/` 를 그대로 탄다.
  그래서 권한 검사·경로 분기·동시성 가드가 우회 없이 검증된다.
- 상신·결재에 쓰는 계정은 **`@company.com` 개발용 계정**이다(아래 §계정).

## 준비

1. 개발환경이 떠 있어야 한다(`docker-compose.dev.yml`, 화면 `http://localhost:10011`).
2. **`AUTH_MODE=dev`** 여야 한다 — 러너는 `POST /api/auth/dev-login/` 으로 역할별 계정에 로그인한다
   (비밀번호 없이 loginid 만으로 발급되는 개발 전용 로그인).
3. 개발 DB 에 **`@company.com` 개발용 계정**이 있어야 한다. 없으면 아래로 만든다.

   ```bash
   # scripts/deploy/deploy.sh dev 가 배포마다 실행한다(2026-12-04 무중단 배포 — 종전 request_backend_dev 컨테이너 없음).
   docker compose -p request-dev -f docker-compose.dev.yml run --rm --no-deps backend-blue python manage.py create_users
   ```

   `create_users` 가 만드는 시드 계정(전부 `@company.com`):

   | 역할 | loginid | 메일 |
   |---|---|---|
   | `PL` | `pl_user` ~ `pl_user6` (6명) | `pl.user@company.com` |
   | `TE_R` | `agent_r1~r3` | `agent.r1@company.com` … |
   | `TE_P` | `agent_p1~p3` | `agent.p1@company.com` … |
   | `TE_Q` | `agent_q1~q3` | `agent.q1@company.com` … |
   | `TE_J` | `agent_j1~j3` | `agent.j1@company.com` … |
   | `TE_O` | `agent_o1~o3` | `agent.o1@company.com` … |
   | `TE_E` | `agent_e1~e3` | `agent.e1@company.com` … |
   | `MASTER` | `master` | `master@company.com` |

   러너는 `GET /api/users/?role=<역할>` 결과에서 **메일이 `@company.com` 인 계정만** 골라 쓴다
   (실사용자 계정 이름으로 의뢰서·결재 이력이 남지 않게 하기 위해서다).
   도메인이 다르면 `--mail-domain '@other.com'`, 필터를 끄려면 `--allow-any-account`.
   의뢰자 정보(`requester_email`·`requester_department`)도 그 계정의 실제 값이 그대로 들어간다.

4. 역할별 권장 인원은 아래와 같다. 부족한 역할이 쓰이는 케이스는 자동으로 `SKIP` 되고
   사유("TE_E 2명 필요(현재 1명)")가 출력된다.

   | 역할 | 권장 인원 | 쓰임 |
   |---|---|---|
   | `PL` | 3명 이상 | 작성자 / 지정 PL / SA·추가 후결자 |
   | `TE_R` | 2명 | R 담당자 + 검토자(RV), 고정 후결자 |
   | `TE_P` | 3명 | P 담당자 + 검토자(PV) 2명 |
   | `TE_Q` | 1명 | Q 담당자(P 가 끝난 뒤 진행) — 최종 승인까지 가는 모든 케이스 |
   | `TE_J` | 2명 | J 담당자 + 선점 경쟁(C-02) |
   | `TE_O` | 2명 | O 담당자 + 팀 공동 합의(A-04) |
   | `TE_E` | 3명 | E 담당자 + 검토자(EV) 2명 — **E 는 검토자 필수라 최소 2명** |
   | `MASTER` | 1명 | 관리자 권한 케이스 · **2구역 System R 수동 합의(2026-11-13 — R 단계를 지나는 모든 케이스)** |

5. 메일은 서버 설정을 그대로 따른다. 개발환경에 **`MAIL_REDIRECT_TO`** 가 설정돼 있으면
   모든 메일이 그 주소로만 가므로 안전하다. 개발 DB 는 운영 복사본(실사용자 주소)이라
   dev backend 는 `MAIL_REDIRECT_TO`·`POST_APPROVER_LOGINID` 가 비어 있으면 **기동하지 않는다**(2026-10-27).

6. **중복 상신 차단을 끄고 돌린다(2026-11-04).** 러너는 같은 마스터 데이터 조합(1~2개)으로 여러 의뢰서를
   상신하고 지우지 않는다. 중복 상신 차단(`docs/APPROVAL.md` "중복 상신 차단")이 켜져 있으면 두 번째 케이스부터
   `submit` 이 400(`같은 라인·제품·process_id 의 요청서가 이미 있습니다 …`)으로 막힌다. 러너를 돌리는 동안만
   `.env.dev` 에 아래 한 줄을 넣고 backend 를 재기동한다. **다 돌린 뒤에는 줄을 지우고 다시 재기동해 켠다.**

   ```bash
   DUPLICATE_SUBMIT_CHECK_ENABLED=False
   ```

   켜진 채로 돌리면 대부분의 케이스가 상신 단계에서 실패한다 — SKIP 이 아니라 FAIL 로 나오므로 결과를 통과로 적지 않는다.

## 실행

```bash
# 저장소 루트에서
python3 -m scripts.approval_cases.run_cases --list                 # 케이스 목록만
python3 -m scripts.approval_cases.run_cases                        # 전체 실행
python3 -m scripts.approval_cases.run_cases --group F --group PE   # 그룹만
python3 -m scripts.approval_cases.run_cases --case F-05            # 한 건만
python3 -m scripts.approval_cases.run_cases --report /tmp/result.md
```

옵션: `--base-url`(기본 `http://localhost:10011`), `--mail-domain`(기본 `@company.com`),
`--allow-any-account`, `--stop-on-fail`, `--scan-limit`,
`--bootstrap <loginid>`(마스터 데이터 조회에 인증이 필요한 환경), `--timeout`.

종료 코드: `0` = FAIL·ERROR 없음 / `1` = 실패 있음 / `2` = 환경 준비 실패.

## 2구역 System R(RS) 통과 방식 (2026-11-13)

일반·Only MAP 문서는 PL 합의 시 R 과 함께 **System R(RS)** 이 생기고, R(+RV)과 RS 가 모두 합의해야 병렬 단계가 열린다.
RS 의 실제 판정은 MAP 이름 동기화(10분 주기 — 2026-11-16 이전 1시간, 개발환경 스케줄러에서는 돌지 않는다) 뒤에 일어나 러너가 기다릴 수 없으므로,
`flows.pass_system_r` 이 **R 합의 전에 MASTER 계정으로 RS 를 수동 합의**한다(사용자 결정 — MASTER 수동 처리). 시스템 판정은
백엔드 `api.tests.SystemRStageTest` 가 검증한다. MASTER 계정이 없으면 R 단계를 지나는 케이스는 SKIP 된다.

## J/O-ayer '자동 미진행' 키워드 (Case V, 2026-11-16)

- 러너는 시작할 때 `GET /api/form-options/layer-np-keywords/` 로 서버(`.env.dev`)의 키워드를 읽는다.
- **상신 payload 의 키워드 행은 화면과 같이 ST 'X' + 요청 기준 '미진행'**으로 만든다(제품 이름·STEP·ID 비움, bb 매핑 제외) —
  그대로 ST 'O' 로 보내면 서버 상신 검증이 400 으로 막는다.
- **기존 케이스용 조합은 O-layer 행이 있고 J/O 표가 전부 키워드 행이 아닌 조합만** 고른다. O 행이 0건이거나 표 전체가 키워드
  행인 조합은 Case V 로 J/O 단계가 생략돼 기존 케이스 전제(J·O 존재)가 깨지기 때문이다.
- 그룹 **V** 케이스(V-01~V-09)는 필요한 조합(J 전부 키워드, O 전부 키워드, O 0건, 키워드 혼재)을 그 케이스가 돌 때
  이어서 찾는다(`MasterData.find_combo`). 없거나 키워드가 미설정이면 SKIP 하고 사유를 출력한다.

```bash
# .env.dev 예 — 키워드가 실제 마스터 행 SD/PP 에 있어야 V 케이스가 돈다
JAYER_AUTO_NP_SD_KEYWORDS=DUMMY
OAYER_AUTO_NP_PP_KEYWORDS=DUMMY
python3 -m scripts.approval_cases.run_cases --group V
```

## 상신에 쓰는 값은 전부 실제 DB 값이다

화면(RequestPage)이 쓰는 것과 **같은 form-options API 를 같은 순서로** 호출해 조합을 찾는다.

```
GET /api/lines/                          → 라인
GET /api/form-options/processes/         → 조합법
GET /api/form-options/products/          → 제품
GET /api/form-options/process-id/        → process_id
GET /api/form-options/job-file-layer/    → J-layer 행(pp = recipeid)
GET /api/form-options/ovl-layer/         → O-layer 행
```

- 의뢰서 제목도 화면과 같은 규칙으로 만들어진다:
  `{라인}({목적})_MAP({map_type})_{조합법}_{제품}_{process_id}_요청서_{YYMMDD}`
  — 테스트 표식을 붙이지 않으므로 목록에서 실제 의뢰서와 같은 모습으로 보인다.
- E(MASK) 단계가 필요한 케이스는 `pp`(=`recipeid`)에 `plel` 이 든 행이 있는 조합을 찾아 쓴다.
  개발 DB 에 그런 행이 없으면 해당 케이스는 `SKIP` 되고 그 사유가 출력된다.
- (2026-11-30) payload `detail` 에 화면 저장 형식과 같이 **`flow_chart: []`(흐름도 행 없음)** 를 넣는다. 예전엔 이 키가
  빠져 있어, 러너가 만든 문서를 편집 화면(반려 후 수정·재상신, 중단 후 [▶ 수정])에서 열면 `flow_chart.map` 에서
  화면이 하얗게 멈췄다. 흐름도 행이 없으므로 제목의 Step 자리는 종전처럼 `요청서` 로 나온다.

## 남는 데이터

**생성한 의뢰서를 지우지 않는다.** 실행 후 `/approval`·`/history` 화면에서 결과를 눈으로
확인할 수 있다(그리드 표시·제목·결재 경로 탭까지가 검증 대상이기 때문이다).
정리는 화면의 철회/삭제 기능으로 한다 — 러너에는 일괄 삭제 기능을 두지 않았다.

## 파일

| 파일 | 역할 |
|---|---|
| `run_cases.py` | CLI 진입점 · 결과 표/보고서 출력 |
| `cases.py` | 케이스 172건 정의(문서의 ID 와 1:1) |
| `flows.py` | 상신·합의·반려·중단·철회 조작 + 검증 헬퍼 |
| `payload.py` | 화면과 같은 모양의 의뢰서 payload 빌더 |
| `masterdata.py` | 실제 DB 마스터 데이터·역할 계정 탐색 |
| `client.py` | dev-login · HTTP 클라이언트(표준 라이브러리만 사용) |

## SKIP 되는 케이스(설계상 HTTP 로 확인 불가)

| 케이스 | 이유 | 대신 확인할 방법 |
|---|---|---|
| R-13, PE-14, F-15, X-03, X-04 | 메일 수신자 산출은 API 로 관측되지 않는다 | `backend/api/tests.py` `RecipientResolutionTest` |
| PE-11, PE-12 | 레거시 데이터 상태(검토자 없는 E approved 등)를 새 문서로 만들 수 없다 | 백엔드 테스트 |
| M-07 | 중단·재개가 같은 날이면 연장분이 0일이라 관측 불가 | 백엔드 테스트 |
| X-08 | 프론트 계산(`utils/approvalTable.ts`) | `approvalTable.test.ts` · 화면 |
