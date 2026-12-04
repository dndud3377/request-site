#!/usr/bin/env bash
# claude 수정 (2026-12-04): 무중단(blue/green) 배포 + dev 배포 때 운영 데이터 복사(db-sync) 복원(사용자 요청) — 사용: scripts/deploy/deploy.sh <prod|dev>   상세: docs/DEPLOY.md
#
#  1. 현재 활성 색의 반대 색(대상)으로 backend·frontend 이미지를 빌드한다.
#  2. (dev 만) 운영 DB 를 개발 DB 로 복사한다(db-sync, .env.dev 의 SKIP_DB_SYNC=true 면 건너뜀).
#     종전 `up --build` 처럼 개발 배포 때마다 운영 데이터를 가져온다. 복사 중에는 활성 색이 그 DB 로 서비스하므로 개발 화면이 잠시 불안정할 수 있다(종전과 같음, docs/DEPLOY.md §7).
#     대상 이미지로 마이그레이션·시드(·collectstatic)를 실행한다. 이때 활성 색은 계속 서비스 중이다
#     → 마이그레이션은 이전 코드와 호환돼야 한다(추가 먼저, 삭제·이름 변경은 다음 배포 — docs/DEPLOY.md §5).
#  3. 대상 색 컨테이너를 띄우고 healthy 를 기다린다. 실패하면 여기서 멈추고 nginx 는 그대로 활성 색을 가리킨다.
#  4. nginx upstream 을 대상 색으로 바꾸고 graceful reload 한다(처리 중인 요청은 끊지 않는다).
#  5. 스케줄러를 대상 색 이미지로 재시작한다.
#  이전 색은 롤백용으로 다음 배포까지 그대로 둔다(scripts/deploy/rollback.sh).
set -euo pipefail
# shellcheck source=scripts/deploy/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

init_env "${1:-}"
acquire_lock

ACTIVE=$(active_color)
TARGET=$(other_color "$ACTIVE")
GIT_REV=$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo nogit)
BUILD_ID="$GIT_REV-$(date '+%Y%m%d%H%M%S')"
export BUILD_ID

log "환경=$ENV_NAME  현재 활성=${ACTIVE:-없음}  배포 대상=$TARGET  BUILD_ID=$BUILD_ID"

log "1/5 이미지 빌드 (backend-$TARGET, frontend-$TARGET)"
compose build "backend-$TARGET" "frontend-$TARGET"

log "2/5 DB 확인 후 마이그레이션·시드 실행 ($TARGET 이미지)"
compose up -d db
wait_healthy db || die "DB 가 healthy 가 아닙니다."
if [ "$ENV_NAME" = dev ]; then
    log "    운영 → 개발 DB 복사(db-sync)"
    compose run --rm --no-deps -T db-sync \
        || die "운영 → 개발 DB 복사(db-sync)가 실패해 전환하지 않았습니다. 개발 DB 가 일부만 복사됐을 수 있습니다."
fi
compose run --rm --no-deps -T "backend-$TARGET" sh -c "$INIT_CMD"

log "3/5 $TARGET 기동 및 헬스체크 대기 (최대 ${HEALTH_TIMEOUT_SEC}초)"
compose up -d --no-deps --force-recreate "backend-$TARGET" "frontend-$TARGET"
if ! wait_healthy "backend-$TARGET" || ! wait_healthy "frontend-$TARGET"; then
    compose logs --tail 50 "backend-$TARGET" "frontend-$TARGET" >&2 || true
    die "$TARGET 이 healthy 가 아니라 전환하지 않았습니다. 서비스는 계속 ${ACTIVE:-(없음)} 이 처리합니다."
fi

log "4/5 nginx 전환 → $TARGET"
switch_nginx "$TARGET"

log "5/5 scheduler 교체"
swap_scheduler "$TARGET"

log "배포 완료: 활성=$TARGET (BUILD_ID=$BUILD_ID)"
if [ -n "$ACTIVE" ]; then
    log "이전 색 $ACTIVE 은 롤백용으로 계속 떠 있습니다. 문제가 있으면: scripts/deploy/rollback.sh $ENV_NAME"
fi
