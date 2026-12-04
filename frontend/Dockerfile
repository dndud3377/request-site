ARG IMAGE_PATH
FROM ${IMAGE_PATH}node:20-alpine AS build
WORKDIR /app

ARG NPM_REGISTRY_URL
RUN npm config set registry ${NPM_REGISTRY_URL}
RUN npm config
COPY package.json package-lock.json .
RUN npm ci

COPY . .
ARG REACT_APP_AUTH_MODE
# claude 수정 (2026-12-04): 무중단 배포 — 배포 스크립트가 넘긴 BUILD_ID 를 번들(REACT_APP_BUILD_ID)과 build/version.json 에 함께 넣는다.
# 화면은 /version.json 이 자기 번들의 값과 달라지면 다음 메뉴 이동 때 새 버전을 불러온다(src/hooks/useVersionWatcher.ts).
# 허용 문자만 남겨 JSON 이 깨지지 않게 한다. 비면 버전 감지를 하지 않는다.
ARG BUILD_ID
RUN SAFE_BUILD_ID=$(printf '%s' "${BUILD_ID}" | tr -cd 'A-Za-z0-9._-') && \
    printf 'REACT_APP_AUTH_MODE=%s\nREACT_APP_BUILD_ID=%s\n' "${REACT_APP_AUTH_MODE}" "${SAFE_BUILD_ID}" > .env && \
    npm run build && \
    printf '{"buildId":"%s"}\n' "${SAFE_BUILD_ID}" > build/version.json

ARG IMAGE_PATH
FROM ${IMAGE_PATH}nginx:alpine
COPY --from=build /app/build /usr/share/nginx/html
COPY nginx-frontend.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
