FROM node:24.21.0-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
# Version 13 ships N-API binaries; verify the actual Linux binary in the build.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && node --input-type=module -e "import Database from 'better-sqlite3'; const db=new Database(':memory:'); if(db.prepare('SELECT 1 AS ok').get().ok!==1)process.exit(1); db.close()" \
 && npm cache clean --force
COPY --chown=node:node . .
RUN mkdir -p /app/data && chown node:node /app/data
ENV NODE_ENV=production PORT=3000 BPA_ENVIRONMENT=liara-copy BPA_DATA_DIR=/app/data
USER root
EXPOSE 3000
CMD ["node","start.mjs"]
