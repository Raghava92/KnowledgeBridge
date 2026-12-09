# KnowledgeBridge web app: the React build served by Caddy, which also terminates https and forwards /api, /mcp and the
# health check to the backend. Build from the project root:
#   docker build -f deploy/docker/web.Dockerfile -t knowledgebridge-web .

FROM node:26-bookworm-slim AS build
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend ./
ENV VITE_KB_BACKEND=spring
RUN npx vite build

FROM caddy:2-alpine
COPY --from=build /src/frontend/dist /srv
COPY deploy/windows/Caddyfile /etc/caddy/Caddyfile
ENV KB_FRONTEND_DIR=/srv \
    KB_BACKEND=backend:8080 \
    KB_SITE_ADDRESS=localhost
EXPOSE 80 443
