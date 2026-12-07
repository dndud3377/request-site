# 무중단 배포 (blue/green) — 2026-12-04

> 목적: 운영 재빌드 때 접속 중인 사용자가 **끊김을 느끼지 않고**, **새로고침을 누르지 않아도** 새 버전이 적용되게 한다.
> 대상: 운영(`docker-compose.yml`, 10010)·개발(`docker-compose.dev.yml`, 10011). 서버 1대 + Docker Compose 그대로.

---

## 1. 한눈에 보기

```
                       ┌── backend-blue  / frontend-blue   (이전 버전 — 롤백용으로 계속 떠 있음)
사용자 ─▶ nginx ──────┤
       (10010/10011)   └── backend-green / frontend-green  (새 버전 — healthy 확인 후 nginx 가 이쪽으로 전환)
                          ▲
       nginx/upstream/<prod|dev>/active.conf 한 파일이 "지금 활성 색"을 정한다 → 바꾸고 `nginx -s reload`
```

- **배포**: `scripts/deploy/deploy.sh prod` (개발: `dev`)
- **롤백**: `scripts/deploy/rollback.sh prod` (개발: `dev`) — 빌드 없이 약 1초 만에 이전 색으로 전환
- **`docker compose up --build` 는 더 이상 배포 명령이 아니다.** 두 색이 모두 뜨거나 스케줄러 이미지(`:active`)가 없어 실패한다.

## 2. 배포 스크립트가 하는 일

`deploy.sh <prod|dev>` (공통 함수: `scripts/deploy/lib.sh`)

| 단계 | 내용 | 실패하면 |
|---|---|---|
| 1 | 활성 색의 **반대 색**으로 `backend-<색>`·`frontend-<색>` 이미지 빌드. `BUILD_ID`(커밋 해시-시각)를 프론트 빌드에 넣는다 | 중단 — 서비스 영향 없음 |
| 2 | DB healthy 확인 → **(개발만) 운영 → 개발 DB 복사(`db-sync`, §7)** → 새 이미지로 `wait_for_db` · `migrate` · `seed_lines` + 운영은 `collectstatic`, 개발은 `create_users` 1회 실행(운영은 `create_users` 를 돌리지 않는다 — 운영 원본과 같음) | 중단 — 서비스 영향 없음(단 이미 적용된 마이그레이션은 남는다 → §5) |
| 3 | 새 색 컨테이너 기동 → Docker healthcheck 가 `healthy` 가 될 때까지 대기(기본 180초, `DEPLOY_HEALTH_TIMEOUT_SEC` 로 조정) | 중단 — **nginx 는 그대로 이전 색**. 새 색 로그 50줄 출력 |
| 4 | `active.conf` 를 새 색으로 바꾸고 `nginx -t` → `nginx -s reload` | `nginx -t` 실패 시 이전 파일로 되돌리고 중단 |
| 5 | 스케줄러를 새 색 이미지(`:active` 태그)로 재시작 | — |

- 이전 색은 **다음 배포까지 켜 둔다**(사용자 결정 2026-12-04). 다음 배포는 그 이전 색 자리에 새 버전을 올린다.
- 같은 환경에서 배포·롤백이 동시에 돌지 않도록 잠금(`nginx/upstream/<env>/.deploy.lock`)을 건다.
- `nginx -s reload` 는 graceful 이다: 새 연결은 새 색으로, **처리 중이던 요청은 이전 색에서 끝까지** 처리된다.
- 마이그레이션·시드·`collectstatic` 은 컨테이너 기동 명령에서 빠졌다. 서버 재부팅으로 컨테이너가 다시 떠도 마이그레이션은 돌지 않는다.

`rollback.sh <prod|dev>`: 이전 색이 떠 있고 healthy 인지 확인 → `active.conf` 전환·reload → 스케줄러도 이전 색 이미지로. **DB 마이그레이션은 되돌리지 않는다.**

## 3. 구성 요소

| 항목 | 운영 | 개발 |
|---|---|---|
| 서비스 | `backend-blue/green`, `frontend-blue/green`, `scheduler`, `nginx`, `db` | 같음 + `db-sync` |
| 이미지 태그 | `request-site-backend:{blue,green,active}`, `request-site-frontend:{blue,green}` | `request-site-backend-dev:…`, `request-site-frontend-dev:…` |
| nginx conf | `nginx/` 디렉터리를 `/etc/nginx/site` 로 마운트, `nginx -c /etc/nginx/site/nginx.conf` | `…/nginx.dev.conf` (IP 허용 목록 `dev-allowlist.sh` 그대로) |
| 활성 색 파일 | `nginx/upstream/prod/active.conf` (자동 생성, git 제외) | `nginx/upstream/dev/active.conf` |
| backend 헬스체크 | 운영 원본 그대로: `curl -f http://localhost:8000/api/health/` (10초 간격, 5회, 시작 유예 120초). DB 연결을 확인해 장애면 503 → unhealthy. 운영 설정은 HTTPS 리다이렉트를 쓰므로 `/api/health/` 만 리다이렉트 예외(`SECURE_REDIRECT_EXEMPT`, 2026-12-07 B-79 — 그 전에는 301 을 받아 DB 와 무관하게 healthy 였다) | 같음(통일, 2026-12-04 사용자 결정). 개발 설정은 리다이렉트가 없다 |
| frontend 헬스체크 | `wget http://127.0.0.1/version.json` | 같음 |

- **backend 호스트 포트 8000 공개는 제거했다**(사용자 결정 2026-12-04). 접속은 nginx(10010)로만 받는다.
- **운영 SSL 인증서**: 운영 원본 그대로 `./nginx/ssl.crt`·`./nginx/ssl.key` 를 `/etc/nginx/ssl.crt`·`ssl.key` 로 마운트한다(git 제외).
- **SSO 콜백**: `nginx.conf` 의 `/oidc-callback`(ADFS form_post → backend `/api/auth/oidc/callback/`)은 `backend` upstream 을 쓰므로 색 전환을 그대로 따라간다.
- 이 구성의 기준은 **운영 서버 실제 파일**(`claude/dreamy-wright-5u12ix` 브랜치로 저장소에 반영, 2026-12-03)이다.
- **개발은 소스 마운트(`./backend:/app`)를 없앴다**(사용자 결정 2026-12-04). 서버에서 코드를 고쳐도 `deploy.sh dev` 를 돌려야 반영된다.
  업로드 파일은 종전 위치(`./backend/media`)를 두 색이 함께 쓴다.
- nginx conf(`nginx/*.conf`)를 고치면 다음 배포·롤백의 reload 때 반영된다. 바로 반영하려면:
  `docker compose -p request exec nginx nginx -c /etc/nginx/site/nginx.conf -s reload` (개발: `-p request-dev -f docker-compose.dev.yml … nginx.dev.conf`)

## 4. 최초 전환 절차 (서버마다 1회)

종전 구조(컨테이너 `request_backend` 등)에서 blue/green 으로 옮길 때 **딱 한 번** nginx 컨테이너를 새로 만들어야 한다.
리허설에서 이 순간 **약 5초**(실측 4.85초) 끊겼다 → **사용자가 적은 시간대에** 한다.

운영:
```bash
git pull
scripts/deploy/deploy.sh prod      # 활성=없음 → blue 로 배포, 마지막에 nginx 재생성(약 5초 끊김)
# 화면·결재 동작 확인 후, 더 이상 트래픽을 받지 않는 종전 컨테이너를 정리한다
docker rm -f request_backend request_frontend
```

개발:
```bash
scripts/deploy/deploy.sh dev
docker rm -f request_backend_dev request_frontend_dev
```

- 종전 `request_scheduler(_dev)`·`request_nginx(_dev)` 는 같은 이름으로 새로 만들어지므로 따로 지우지 않는다.
- 종전 이미지 `request-site-backend:latest` 등은 남아 있어도 무해하다(지울지는 운영자 판단).
- 이후 배포부터는 끊김이 없다.

## 5. 마이그레이션·API 호환 원칙 (필수, 2026-12-04 합의)

배포 2단계에서 **새 마이그레이션이 적용된 뒤에도 이전 색이 잠시(그리고 롤백 시 다시) 같은 DB 로 서비스**한다.
또 사용자가 이미 열어 둔 화면은 다음 메뉴 이동 전까지 **이전 프론트 코드로 새 API 를 호출**한다. 그래서:

1. **추가는 한 번에, 삭제·이름 변경은 두 번에 나눈다 (expand → contract).**
   - 컬럼 추가: `null=True` 또는 `default` 를 둬서 이전 코드가 그 컬럼을 몰라도 INSERT 가 되게 한다.
   - 컬럼 삭제: ① 코드에서 사용을 먼저 없애 배포 → ② 다음 배포에서 컬럼 삭제 마이그레이션.
   - 이름 변경: ① 새 컬럼 추가 + 양쪽 기록 → ② 읽기 전환 → ③ 옛 컬럼 삭제.
   - `NOT NULL` 추가·타입 축소처럼 이전 코드의 쓰기를 깨는 변경도 같은 방식으로 나눈다.
2. **API 응답·요청 형식도 같은 원칙.** 필드 추가는 자유, 필드 삭제·의미 변경은 이전 화면이 깨지지 않게 한 배포 텀을 둔다.
3. 롤백은 코드만 되돌린다. 마이그레이션이 위 원칙을 지켰다면 롤백한 이전 코드도 새 스키마에서 그대로 돈다.

## 6. 화면(프론트) 자동 반영

- 빌드 때 `BUILD_ID` 가 번들(`REACT_APP_BUILD_ID`)과 `build/version.json` 에 함께 들어간다(`frontend/Dockerfile`).
- `src/hooks/useVersionWatcher.ts`(`App.tsx` 의 `AppContent` 에서 호출):
  - 탭이 보이는 동안 **60초마다**, 그리고 탭이 다시 보일 때 `/version.json` 을 확인한다.
  - 값이 자기 번들과 다르면 표시만 해 두고, **다음 메뉴 이동(pathname 변경) 직후** 페이지를 다시 불러온다(사용자 결정: 배너 없음).
  - 메뉴 이동은 원래 화면 상태를 비우는 동작이라 작성 중 입력이 추가로 사라지지 않는다.
    이동 때 넘긴 `location.state`(예: 결재 현황 '수정' → `editDocId`)는 브라우저 history 에 남아 다시 불러온 뒤에도 유지된다(Chromium 실측).
  - 같은 화면에서 쿼리(`?tab=`)만 바뀌면 다시 불러오지 않는다. 확인 실패는 조용히 넘기고 다음 주기에 재시도한다.
  - `BUILD_ID` 가 비면(로컬 `npm start`, 스크립트를 거치지 않은 빌드) 아무것도 하지 않는다.
- `frontend/nginx-frontend.conf`: `index.html` 은 `no-cache`, `version.json` 은 `no-store`. 해시가 붙은 js/css 는 1년 캐시 유지.
- 백엔드 변경은 전환 직후 다음 API 호출부터 바로 적용된다(새로고침 불필요).

## 7. 개발 DB 동기화 (운영 → 개발)

`deploy.sh dev` 는 **배포마다** 마이그레이션 직전에 `db-sync` 를 실행해 그 시점의 운영 데이터를 개발 DB 로 복사한다
(종전 `docker compose … up --build` 와 같은 동작 — 사용자 요청으로 2026-12-04 복원).

- `.env.dev` 의 `SKIP_DB_SYNC=true` 이면 DB 생성만 하고 복사는 건너뛴다(개발 중 만든 데이터를 유지하고 싶을 때).
- 복사 대상에서 `django_apscheduler_djangojob`·`django_apscheduler_djangojobexecution` 은 제외한다(종전과 같음).
- **복사하는 동안 개발 사이트는 무중단이 아니다.** 덤프는 테이블마다 지우고 다시 넣는데, 그동안 활성 색이 같은 DB 로 서비스하므로
  개발 화면에서 오류·빈 목록이 잠깐 보일 수 있다. 개발에만 있는 마이그레이션이 있으면 복사 직후 마이그레이션 전까지도 오류가 날 수 있다.
  종전에도 같았다(그때는 backend 자체가 내려가 있었다). 소요 시간은 운영 DB 크기에 달려 있다.
- 복사가 실패하면(운영 DB 접속 불가 등) 배포를 중단하고 **전환하지 않는다.** 실패 지점에 따라 개발 DB 가 일부만 복사됐을 수 있다.
- 배포 없이 복사만 하려면:

```bash
docker compose -p request-dev -f docker-compose.dev.yml run --rm db-sync
```

## 8. 주의사항

- **Compose 프로젝트 이름 (2026-12-04 고정)**: 스크립트는 그동안 써 온 이름을 기본으로 쓴다 — 운영 `request`, 개발 `request-dev`
  (`scripts/deploy/lib.sh` 의 `PROD_PROJECT_NAME`·`DEV_PROJECT_NAME`). 볼륨 이름(`request_mysql_data`, `request-dev_mysql_dev_data`)이 여기에 달려 있다.
  다른 이름을 써야 하면 `COMPOSE_PROJECT_NAME=<이름> scripts/deploy/deploy.sh …` 로 주면 그 값이 우선한다. 실행 첫 줄에 `compose 프로젝트=…` 가 찍힌다.
  - 스크립트 밖에서 직접 `docker compose` 를 칠 때는 종전처럼 `-p request` / `-p request-dev` 를 붙인다.
    `.env.dev` 에 `COMPOSE_PROJECT_NAME` 을 넣어도 소용없다 — compose 는 프로젝트 이름·`${…}` 치환을 실행 폴더의 `.env` 에서만 읽는다(`.env.dev` 는 개발 컨테이너 안 환경변수용).
  - 리허설(한 폴더에서 종전 방식 `--project-name request`/`request-dev` 로 띄운 뒤 환경변수 없이 새 스크립트 실행): 두 환경 모두 기존 DB 볼륨·데이터를 그대로 이어받고 새 볼륨은 생기지 않았다.
- **헬스체크는 "기동·응답·DB 연결"만 본다**(DB 연결은 2026-12-07 B-79 수정 이후부터 실제로 반영된다). 설정 오류(예: `ALLOWED_HOSTS` 에 실제 접속 호스트 누락)는 healthy 로 통과할 수 있다 → 배포 직후 화면 확인, 이상하면 즉시 `rollback.sh`.
- **keep-alive 경합**: reload 순간 쉬고 있던 keep-alive 연결을 nginx 가 닫는다. Chromium 은 이 경우 자동 재전송해 실패 0건이었지만,
  재시도하지 않는 단순 HTTP 클라이언트(스크립트 등)는 1~4건 `RemoteDisconnected` 를 볼 수 있다(리허설 실측).
- **스케줄러**는 배포마다 약 10초 재시작한다(종전과 같음 — 사용자 요청과 무관한 백그라운드 작업).
- **메모리**: 이전 색 backend·frontend 가 상시 떠 있으므로 그만큼 더 쓴다.
- reload 직후 1초 안팎은 이전 nginx 워커의 기존 연결이 이전 색으로 응답할 수 있다(실패 아님).

## 9. 리허설 결과 (2026-12-04, 원격 세션)

사내 이미지·레지스트리에 닿지 않아 **backend/frontend 는 대역 이미지**로, compose 파일·nginx conf·배포 스크립트·`nginx-frontend.conf` 는 **실제 파일 그대로** 썼다.
대역 backend 는 `ALLOWED_HOSTS`·`SECURE_SSL_REDIRECT`·health 루프백 제한·graceful 종료를 흉내 냈다. 부하: Python 클라이언트 8개(절반 keep-alive) + 6초짜리 느린 요청 2초마다 + (일부) Chromium fetch GET/POST 6개.

| 시나리오 | 결과 |
|---|---|
| 최초 전환(종전 구조 → blue) | nginx 재생성 순간 약 5초 실패(4.85초) — 1회성, 예상대로 |
| 운영 배포 blue→green | 11,640건 중 실패 4(keep-alive 경합), 최대 공백 0.02초, 느린 요청 17건 모두 성공 |
| 운영 롤백 green→blue | Python 실패 4(keep-alive 경합) / **Chromium 네트워크 실패 0**, nginx 전환 약 1초 |
| 운영 배포 green→blue | Python 12,831건 중 실패 1 / **Chromium 10,755건(GET·POST) 실패 0** |
| 새 색 기동 실패 | 배포 중단(exit 1), **전환 안 함, 실패 0건** |
| 개발 배포 blue→green | 17,557건 중 **실패 0**, IP 허용 목록(403)·업로드 폴더 공유 유지 |
| 개발 배포 + 운영 데이터 복사 | 가짜 운영 DB 의 표식 값이 배포마다 개발 DB 로 복사됨. `SKIP_DB_SYNC=true` 면 건너뜀. 운영 DB 접속 불가 시 배포 중단·전환 안 함(exit 1). ※ 대역 backend 는 DB 를 읽지 않아 복사 중 실제 화면 영향은 확인하지 못함 |
| reload 후 `history.state` | Chromium 에서 `{usr:{editDocId:7}}` 유지 확인 |
