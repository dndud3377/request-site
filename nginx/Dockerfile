ARG IMAGE_PATH
FROM ${IMAGE_PATH}nginx:1.25-alpine
# claude 수정 (2026-12-04): 무중단 배포 — conf 를 이미지에 굽지 않는다. docker-compose 가 nginx/ 디렉터리를 /etc/nginx/site 로 마운트하고
# `nginx -c /etc/nginx/site/<conf>` 로 띄운다. conf 를 고쳐도 컨테이너 재생성 없이 reload 로 반영된다(docs/DEPLOY.md).
