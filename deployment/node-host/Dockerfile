FROM node:24.21.0-bookworm AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:24.21.0-bookworm-slim
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY --chown=node:node . .
RUN mkdir -p /app/data && chown node:node /app/data
ENV NODE_ENV=production PORT=3000 BPA_ENVIRONMENT=liara-copy BPA_DATA_DIR=/app/data
USER node
EXPOSE 3000
CMD ["node","server.mjs"]
