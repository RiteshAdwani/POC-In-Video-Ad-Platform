# Build context is the REPO ROOT (not frontend/) - same reason as the backend Dockerfile: this
# is an npm workspaces monorepo, so npm needs every workspace's manifest to resolve installs.

# ---------- Stage 1: builder ----------
# Compiles the React app down to static HTML/CSS/JS. Nothing from this stage ships in the final
# image except the built dist/ folder, copied out explicitly below.
FROM node:26-alpine AS builder
WORKDIR /repo

COPY package.json package-lock.json ./
COPY backend/package.json ./backend/package.json
COPY frontend/package.json ./frontend/package.json
RUN npm ci --workspace=frontend --ignore-scripts

COPY frontend ./frontend

# No backend origin is baked in: the bundle calls /api on its own origin, and nginx forwards it.
RUN npm run build --workspace=frontend

# ---------- Stage 2: runtime ----------
# A production build is just static files, so nginx serves them - no Node or npm in this image.
# nginx also forwards /api to the backend at BACKEND_URL, a runtime env var (see nginx.conf.template).
# The unprivileged variant runs as a non-root user, same posture as backend/Dockerfile.
FROM nginxinc/nginx-unprivileged:1.31-alpine-slim AS runtime

USER root
RUN apk upgrade --no-cache
USER nginx

# Makes the image's entrypoint export NGINX_LOCAL_RESOLVERS (this container's DNS servers).
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
COPY frontend/nginx.conf.template /etc/nginx/templates/default.conf.template
# Stops the container at startup when BACKEND_URL is missing (the image runs every script here).
COPY frontend/docker/05-require-backend-url.sh /docker-entrypoint.d/
COPY --from=builder /repo/frontend/dist /usr/share/nginx/html

EXPOSE 3000
