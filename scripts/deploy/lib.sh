#!/usr/bin/env bash
# claude 수정 (2026-12-04): 무중단(blue/green) 배포 공통 함수 — deploy.sh / rollback.sh 가 source 한다. 상세: docs/DEPLOY.md
#
# 활성 색은 nginx/upstream/<prod|dev>/active.conf 한 곳에만 기록된다(nginx 가 실제로 읽는 파일 = 진실의 원천).
set -euo pipefail

readonly HEALTH_TIMEOUT_SEC="${DEPLOY_HEALTH_TIMEOUT_SEC:-180}"
readonly HEALTH_POLL_SEC=2
readonly NGINX_START_WAIT_SEC=3
readonly DEFAULT_COLOR=blue
# 그동안 써 온 docker compose --project-name 값. 볼륨 이름(<프로젝트>_mysql_data 등)이 여기에 달려 있다.
readonly PROD_PROJECT_NAME=request
readonly DEV_PROJECT_NAME=request-dev
ROOT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
readonly ROOT_DIR

log() { echo "[deploy $(date '+%H:%M:%S')] $*"; }
die() { echo "[deploy] 중단: $*" >&2; exit 1; }

# 환경별 값을 정한다. $1 = prod | dev
# claude 수정 (2026-12-04): compose 프로젝트 이름 기본값(운영 request / 개발 request-dev, COMPOSE_PROJECT_NAME 우선), 운영 INIT_CMD 에서 create_users 제외(운영 원본과 같게).
# shellcheck disable=SC2034  # 여기서 정한 값은 deploy.sh / rollback.sh 가 쓴다
init_env() {
    ENV_NAME="${1:-}"
    case "$ENV_NAME" in
        prod)
            COMPOSE_FILE_NAME=docker-compose.yml
            NGINX_CONF=/etc/nginx/site/nginx.conf
            BACKEND_IMAGE=request-site-backend
            DEFAULT_PROJECT_NAME=$PROD_PROJECT_NAME
            # 운영 서버 원본 backend 기동 명령에서 옮겨 온 단계. 운영은 create_users(개발용 @company.com 계정)를 돌리지 않는다.
            INIT_CMD='python manage.py wait_for_db && python manage.py migrate --noinput && python manage.py seed_lines && python manage.py collectstatic --noinput'
            ;;
        dev)
            COMPOSE_FILE_NAME=docker-compose.dev.yml
            NGINX_CONF=/etc/nginx/site/nginx.dev.conf
            BACKEND_IMAGE=request-site-backend-dev
            DEFAULT_PROJECT_NAME=$DEV_PROJECT_NAME
            INIT_CMD='python manage.py wait_for_db && python manage.py migrate --noinput && python manage.py create_users && python manage.py seed_lines'
            ;;
        *)
            die "사용법: $0 <prod|dev>"
            ;;
    esac
    UPSTREAM_DIR="$ROOT_DIR/nginx/upstream/$ENV_NAME"
    ACTIVE_FILE="$UPSTREAM_DIR/active.conf"
    PROJECT_NAME="${COMPOSE_PROJECT_NAME:-$DEFAULT_PROJECT_NAME}"
    mkdir -p "$UPSTREAM_DIR"
    log "compose 프로젝트=$PROJECT_NAME"
}

compose() {
    docker compose --project-name "$PROJECT_NAME" --project-directory "$ROOT_DIR" -f "$ROOT_DIR/$COMPOSE_FILE_NAME" "$@"
}

# 같은 환경에서 배포·롤백이 동시에 돌지 않게 막는다.
acquire_lock() {
    exec 9>"$UPSTREAM_DIR/.deploy.lock"
    flock -n 9 || die "다른 배포/롤백이 진행 중입니다($ENV_NAME)."
}

# 현재 nginx 가 가리키는 색(blue|green). 아직 한 번도 배포하지 않았으면 빈 문자열.
active_color() {
    if [ -f "$ACTIVE_FILE" ]; then
        sed -n 's/.*server backend-\(blue\|green\):.*/\1/p' "$ACTIVE_FILE" | head -n 1
    fi
}

other_color() {
    case "${1:-}" in
        blue) echo green ;;
        green) echo blue ;;
        *) echo "$DEFAULT_COLOR" ;;
    esac
}

# 서비스 컨테이너가 Docker healthcheck 로 healthy 가 될 때까지 기다린다. 멈췄거나 시간이 지나면 실패.
wait_healthy() {
    local service="$1" timeout="${2:-$HEALTH_TIMEOUT_SEC}" cid state health waited=0
    cid=$(compose ps -q "$service")
    [ -n "$cid" ] || { echo "[deploy] $service 컨테이너가 없습니다." >&2; return 1; }
    while :; do
        state=$(docker inspect -f '{{.State.Status}}' "$cid")
        health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid")
        if [ "$state" != running ]; then
            echo "[deploy] $service 가 실행 중이 아닙니다(state=$state)." >&2
            return 1
        fi
        [ "$health" = healthy ] && return 0
        if [ "$waited" -ge "$timeout" ]; then
            echo "[deploy] $service 가 ${timeout}초 안에 healthy 가 되지 않았습니다(health=$health)." >&2
            return 1
        fi
        sleep "$HEALTH_POLL_SEC"
        waited=$((waited + HEALTH_POLL_SEC))
    done
}

# nginx 가 새 구조(nginx/ 디렉터리 마운트)로 떠 있는지.
nginx_ready() {
    [ -n "$(compose ps -q --status running nginx)" ] \
        && compose exec -T nginx test -f "$NGINX_CONF" >/dev/null 2>&1
}

write_upstream() {
    local color="$1" tmp="$UPSTREAM_DIR/.active.conf.tmp"
    cat >"$tmp" <<EOF
# 자동 생성(scripts/deploy) — 직접 수정하지 않는다. 활성 색: $color
upstream backend {
    server backend-$color:8000;
}

upstream frontend {
    server frontend-$color:80;
}
EOF
    mv -f "$tmp" "$ACTIVE_FILE"
}

# nginx 를 $1 색으로 전환한다. 이미 떠 있으면 graceful reload(처리 중인 요청은 이전 색에서 끝까지 처리된다).
switch_nginx() {
    local color="$1" backup="$UPSTREAM_DIR/.active.conf.prev"
    [ -f "$ACTIVE_FILE" ] && cp -f "$ACTIVE_FILE" "$backup"
    write_upstream "$color"

    if nginx_ready; then
        if ! compose exec -T nginx nginx -t -q -c "$NGINX_CONF"; then
            [ -f "$backup" ] && mv -f "$backup" "$ACTIVE_FILE"
            die "nginx 설정 검사 실패 — 전환하지 않았습니다(이전 upstream 으로 되돌림)."
        fi
        compose exec -T nginx nginx -c "$NGINX_CONF" -s reload
        log "nginx reload 완료 → $color"
    else
        # 최초 전환(종전 구조의 nginx) 또는 nginx 가 꺼져 있을 때만 이 경로로 온다. 컨테이너 재생성 동안 수 초 끊길 수 있다.
        log "nginx 를 새 구조로 (재)생성합니다 — 이 1회는 수 초 끊길 수 있습니다."
        compose build nginx
        compose up -d --no-deps --force-recreate nginx
        sleep "$NGINX_START_WAIT_SEC"
        [ -n "$(compose ps -q --status running nginx)" ] \
            || die "nginx 가 뜨지 않았습니다. 'docker compose -f $COMPOSE_FILE_NAME logs nginx' 를 확인하세요."
        log "nginx 기동 완료 → $color"
    fi
}

# 스케줄러를 $1 색 이미지로 바꿔 띄운다(단일 인스턴스 — 이전 것이 멈춘 뒤 새 것이 뜬다).
swap_scheduler() {
    local color="$1"
    docker tag "$BACKEND_IMAGE:$color" "$BACKEND_IMAGE:active"
    compose up -d --no-deps --force-recreate scheduler
    log "scheduler 재시작 완료 ($BACKEND_IMAGE:$color)"
}
