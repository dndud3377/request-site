# 제품 소개 지도 의뢰 시스템

제품의 소개 지도 제작을 위한 의뢰서를 작성하고 상신하는 웹 플랫폼입니다.

---

## 기술 스택

| 영역 | 기술 |
|------|------|
| Backend | Django 4.2 + Django REST Framework |
| Frontend | React 18 + TypeScript + react-i18next |
| Database | MySQL 8.0 |
| Auth | ADFS OIDC SSO (운영) / 드롭다운 유저 전환 (개발) |
| Server | Nginx |
| Container | Docker + Docker Compose |
| Background | APScheduler (django-apscheduler) |
| External DB | Cloudera Impala (ODBC) |

---

## 환경 구성

운영과 개발을 완전히 분리하여 운영합니다.

| 항목 | 운영 | 개발 |
|------|------|------|
| 배포 명령 (무중단) | `scripts/deploy/deploy.sh prod` | `scripts/deploy/deploy.sh dev` |
| 롤백 명령 | `scripts/deploy/rollback.sh prod` | `scripts/deploy/rollback.sh dev` |
| 포트 | 10010 | 10011 |
| DB | `requestdb` | `requestdb_dev` |
| 인증 | ADFS OIDC SSO | 없음 — Navbar 드롭다운으로 유저 전환 |
| Django 설정 | `config.settings.production` | `config.settings.development` |
| HTTPS | 강제 | 없음 (HTTP) |
| 접근 제한 | SSO 로그인 | 허용 IP만 (`.env.dev` 의 `DEV_ALLOWED_IPS`, 그 외 403) |
| Scheduler | 활성 | 비활성 (`SKIP_SCHEDULER=true`) |

---

## 운영 환경

### 1. 환경 변수 설정

```bash
cp .env.example .env
# .env 파일을 열어 값 입력
```

### 2. 실행 (무중단 blue/green 배포)

```bash
scripts/deploy/deploy.sh prod
```

`docker compose up --build` 는 더 이상 쓰지 않는다. 처음 한 번은 종전 구조에서 옮기는 절차가 필요하다 → [docs/DEPLOY.md](docs/DEPLOY.md) §4

접속: `https://<서버주소>:10010`

---

## 개발 환경

### 1. 환경 변수 설정

```bash
cp .env.dev.example .env.dev
# .env.dev 파일을 열어 값 입력
```

주요 설정:

```env
MYSQL_HOST=<운영과 동일한 MySQL 서버>
MYSQL_DB=requestdb          # 운영 DB (복사 원본)
DEV_MYSQL_DB=requestdb_dev  # 개발 DB (복사 대상)
SKIP_DB_SYNC=false          # true로 설정하면 기존 dev DB 유지
```

### 2. 실행 (무중단 blue/green 배포)

```bash
scripts/deploy/deploy.sh dev
```

소스는 이미지에 들어간다(종전 `./backend` 마운트 없음) — 코드 변경은 매번 위 명령으로 반영한다. 상세: [docs/DEPLOY.md](docs/DEPLOY.md)

접속: `http://localhost:10011`

인증 불필요 — Navbar 상단 DEV 드롭다운에서 역할별 테스트 유저 전환

### 개발 서버 접근 제한 (허용 IP)

개발 DB 는 운영 복사본이므로 **`.env.dev` 의 `DEV_ALLOWED_IPS` 에 있는 PC 만** 개발 서버에 들어올 수 있다.

```
DEV_ALLOWED_IPS=10.1.2.3,10.1.2.4      # 단일 IPv4, 쉼표 구분
```

- 판정은 nginx 가 **실제 접속 주소(`$remote_addr`)** 로 한다. `X-Forwarded-For` 등 헤더는 보지 않는다.
- 목록에 없는 주소는 화면(`/`)·API(`/api/`)·첨부(`/media/`)·관리자(`/admin/`) **모든 경로에서 403** — backend 까지 가지 않는다.
- 외부에 열린 포트는 nginx `10011` 하나뿐이다. backend `8001` 공개는 제거했다(nginx 우회 경로).
- **fail-closed**: 값이 비었거나 형식이 틀리면(대역 `/`, `0.0.0.0`, 중복, 빈 항목) nginx 가 기동하지 않는다.
  이유는 `docker logs request_nginx_dev` 에 `[dev-allowlist] 기동 거부: …` 로 남는다.
- 서버 자신(`localhost:10011`)에서의 접속은 Docker 게이트웨이 주소로 보이므로 차단된다(의도된 동작).
- 구현: `nginx/dev-allowlist.sh`(목록 생성 후 nginx 실행) → `/etc/nginx/dev_allowed_ips.conf` → `nginx/nginx.dev.conf` 에서 include.

사람 추가·삭제:

```bash
# 1) .env.dev 의 DEV_ALLOWED_IPS 수정
# 2) nginx 만 재생성 (restart 로는 .env.dev 를 다시 읽지 않는다)
docker compose -p request-dev -f docker-compose.dev.yml up -d nginx
# 3) 반영 확인 — 허용 IP 목록이 출력된다
docker logs --tail 20 request_nginx_dev
# 거부된 접속 확인
docker logs request_nginx_dev 2>&1 | grep '" 403 '
```

목록에서 지운 PC 는 재생성 즉시 차단된다(브라우저에 로그인 토큰이 남아 있어도 nginx 에서 막힌다).
IP 는 사람이 아니라 PC 단위이므로, 인원이 빠지거나 PC 를 교체하면 바로 목록을 고친다.
앱 쪽 본인 확인(dev SSO)은 추후 과제다.

### DB 동기화 (운영 → 개발)

`scripts/deploy/deploy.sh dev` 를 실행할 때마다 그 시점의 운영 DB 를 개발 DB 로 복사한다(종전 `up --build` 와 같음).

```
scripts/deploy/deploy.sh dev
  ↓
[db-sync] requestdb → requestdb_dev 복사   (.env.dev 의 SKIP_DB_SYNC=true 면 건너뜀)
  ↓ 완료 후
migrate + create_users + seed_lines → 새 색 기동 → 전환
```

복사하는 동안 개발 화면이 잠깐 불안정할 수 있다(종전과 같음). 배포 없이 복사만 하려면:

```bash
docker compose -p request-dev -f docker-compose.dev.yml run --rm db-sync
```

상세: [docs/DEPLOY.md](docs/DEPLOY.md) §7

---

## 개발 → 운영 배포 흐름

```
1. 개발 환경에서 기능 구현 및 테스트
   scripts/deploy/deploy.sh dev

2. 기능 완성 후 main에 merge

3. 운영 서버에서 무중단 재배포 (문제 시 scripts/deploy/rollback.sh prod)
   scripts/deploy/deploy.sh prod
```

상세(동작 원리·최초 전환·마이그레이션 호환 원칙): [docs/DEPLOY.md](docs/DEPLOY.md)

개발 전용 코드(`auth_views_dev.py`, `settings/development.py`, `db-sync` 서비스)는
환경변수로 격리되어 있어 main에 merge해도 운영에 영향이 없습니다.

---

## 파일 구조

```
request-site/
├── docker-compose.yml          # 운영 환경
├── docker-compose.dev.yml      # 개발 환경 (db-sync 포함)
├── .env.example                # 운영 환경변수 템플릿
├── .env.dev.example            # 개발 환경변수 템플릿
│
├── backend/
│   ├── config/
│   │   ├── settings/
│   │   │   ├── base.py         # 공통 설정
│   │   │   ├── production.py   # 운영 전용 (HTTPS 강제)
│   │   │   └── development.py  # 개발 전용 (DEBUG=True)
│   │   └── urls.py
│   └── api/
│       ├── models.py
│       ├── views.py
│       ├── serializers.py
│       ├── auth_views.py       # OIDC 인증 (운영)
│       ├── auth_views_dev.py   # 드롭다운 로그인 (개발)
│       ├── scheduler.py        # 백그라운드 작업
│       └── management/commands/
│           ├── create_users.py
│           ├── seed_lines.py
│           └── wait_for_db.py
│
├── frontend/
│   └── src/
│       ├── pages/              # 페이지 컴포넌트
│       ├── components/         # 공통 UI 컴포넌트
│       ├── contexts/           # AuthContext
│       ├── api/                # client.ts (HTTP), mock.ts
│       └── locales/            # ko.json, en.json
│
└── nginx/
    ├── nginx.conf              # 운영 Nginx 설정
    └── nginx.dev.conf          # 개발 Nginx 설정
```

---

## 페이지 구성

| 경로 | 페이지 | 접근 가능 역할 |
|------|--------|--------------|
| `/` | 홈 | 전체 |
| `/request` | 의뢰서 작성 | PL, TE_*, MASTER |
| `/approval` | 결재 현황 | 전체 |
| `/history` | 이력 조회 | 전체 |
| `/voc` | VOC | 전체 |
| `/guide` | 가이드 | 전체 |
| `/permissions` | 권한 관리 | PL, TE_*, MASTER |

---

## 역할 구조

| 역할 | 설명 |
|------|------|
| `NONE` | 권한 없음 — SSO 로그인 후 기본값, 관리자가 역할 지정 필요 |
| `PL` | 제품 담당자 — 의뢰서 작성 및 전체 열람 |
| `TE_R` | AGENT R팀 — R단계 결재 |
| `TE_J` | AGENT J팀 — J단계 결재 |
| `TE_O` | AGENT O팀 — O단계 결재 |
| `TE_E` | AGENT E팀 — E단계 결재 |
| `MASTER` | 관리자 — 모든 권한 |

결재 순서: `R → J / O (병렬) → E`

---

## 주요 API 엔드포인트

| 메서드 | 경로 | 설명 |
|--------|------|------|
| POST | `/api/auth/oidc/login/` | OIDC 로그인 초기화 |
| POST | `/api/auth/oidc/callback/` | OIDC 콜백 처리 |
| POST | `/api/auth/oidc/logout/` | 로그아웃 |
| POST | `/api/auth/dev-login/` | 개발용 로그인 (AUTH_MODE=dev 시만 동작) |
| GET | `/api/auth/me/` | 현재 사용자 정보 |
| GET/POST | `/api/documents/` | 의뢰서 목록 / 작성 |
| GET/PATCH | `/api/documents/{id}/` | 의뢰서 상세 / 수정 |
| GET/POST | `/api/voc/` | VOC 목록 / 작성 |
| GET | `/api/notices/` | 공지사항 |
| GET | `/api/lines/` | 라인 목록 |
| GET | `/api/users/` | 사용자 목록 |
| GET | `/api/health/` | 헬스체크 |

---

## 다국어 지원

`ko.json` / `en.json`에서 번역 관리. Navbar 드롭다운에서 KO / EN 전환 가능.

---

## Admin

```bash
# 지금 서비스 중인 색(blue|green) 확인 — '활성 색: …' 줄
cat nginx/upstream/prod/active.conf   # 개발: nginx/upstream/dev/active.conf

# 운영 (활성 색이 green 이면 backend-green)
docker compose -p request exec backend-blue python manage.py createsuperuser

# 개발
docker compose -p request-dev -f docker-compose.dev.yml exec backend-blue python manage.py createsuperuser
```

Admin 접속: `http(s)://<주소>/admin/`

---

## 이메일 설정

상신 시 담당자에게 이메일 자동 발송. `.env`에서 설정:

```env
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USE_TLS=True
EMAIL_HOST_USER=your-email@gmail.com
EMAIL_HOST_PASSWORD=your-app-password
DEFAULT_FROM_EMAIL=noreply@your-domain.com
APPROVAL_EMAIL_LIST=approver1@company.com,approver2@company.com
```
