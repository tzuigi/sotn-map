# syntax=docker/dockerfile:1

# ------------------------------------------------------------------
# Build stage
# ------------------------------------------------------------------
FROM node:22-alpine AS builder

WORKDIR /app

# Install dependencies first for better layer caching.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# Build the app (data lives in public/data and is copied into dist/data).
COPY . .
RUN npm run build

# ------------------------------------------------------------------
# Production stage
# ------------------------------------------------------------------
FROM nginx:1.27-alpine AS production

# Custom SPA/caching/gzip config.
COPY nginx.conf /etc/nginx/conf.d/default.conf

# Static build output.
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
    CMD wget -qO- http://127.0.0.1/healthz >/dev/null || exit 1

CMD ["nginx", "-g", "daemon off;"]
