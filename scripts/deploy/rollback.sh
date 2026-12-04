#!/usr/bin/env bash
# claude 수정 (2026-12-04): 무중단 롤백 — 사용: scripts/deploy/rollback.sh <prod|dev>   상세: docs/DEPLOY.md
#
# nginx 를 이전 색(직전 배포 전 버전, 아직 떠 있음)으로 되돌리고 스케줄러도 그 이미지로 바꾼다. 빌드하지 않는다.
# DB 마이그레이션은 되돌리지 않는다 — 마이그레이션은 이전 코드와 호환되게 작성한다(docs/DEPLOY.md §5).
set -euo pipefail
# shellcheck source=scripts/deploy/lib.sh
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

readonly ROLLBACK_HEALTH_TIMEOUT_SEC=30

init_env "${1:-}"
acquire_lock

ACTIVE=$(active_color)
[ -n "$ACTIVE" ] || die "아직 blue/green 배포 기록이 없습니다(nginx/upstream/$ENV_NAME/active.conf 없음)."
TARGET=$(other_color "$ACTIVE")

log "환경=$ENV_NAME  현재 활성=$ACTIVE  → 롤백 대상=$TARGET"
docker image inspect "$BACKEND_IMAGE:$TARGET" >/dev/null 2>&1 \
    || die "$BACKEND_IMAGE:$TARGET 이미지가 없습니다."
if ! wait_healthy "backend-$TARGET" "$ROLLBACK_HEALTH_TIMEOUT_SEC" \
    || ! wait_healthy "frontend-$TARGET" "$ROLLBACK_HEALTH_TIMEOUT_SEC"; then
    die "$TARGET 이 떠 있지 않거나 healthy 가 아닙니다. 롤백하지 않았습니다."
fi

switch_nginx "$TARGET"
swap_scheduler "$TARGET"

log "롤백 완료: 활성=$TARGET. DB 마이그레이션은 되돌리지 않았습니다."
