# Node 24.21.0 bookworm-slim; Docker Official Images mirror.
# Manifest and linux/amd64 digest verified identical to docker.io/library/node.
FROM public.ecr.aws/docker/library/node@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20
WORKDIR /app
COPY package.json package-lock.json ./
# Version 13 ships N-API binaries; verify the actual Linux binary in the build.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && node --input-type=module -e "import Database from 'better-sqlite3'; const db=new Database(':memory:'); if(db.prepare('SELECT 1 AS ok').get().ok!==1)process.exit(1); db.close()" \
 && node --input-type=module -e "import sharp from 'sharp'; await sharp({create:{width:2,height:2,channels:3,background:'white'}}).webp().toBuffer()" \
 && npm cache clean --force
COPY --chown=node:node . .
RUN mkdir -p /app/data && chown node:node /app/data
ENV NODE_ENV=production PORT=3000 BPA_ENVIRONMENT=liara-copy BPA_DATA_DIR=/app/data
USER root
EXPOSE 3000
CMD ["node","start.mjs"]
