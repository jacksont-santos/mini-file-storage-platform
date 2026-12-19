FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS build
COPY package*.json ./
COPY prisma ./prisma
RUN npm ci && npx prisma generate
COPY tsconfig*.json ./
COPY src ./src
COPY client ./client
RUN npm run build

# Separate tooling image: application startup never changes the schema.
FROM build AS migrate
USER node
CMD ["npm", "run", "prisma:migrate"]

FROM build AS test
COPY test ./test
COPY jest*.cjs ./
COPY scripts/production-smoke.cjs ./scripts/production-smoke.cjs
USER node
CMD ["npm", "run", "test:integration"]

FROM base AS production-dependencies
COPY package*.json ./
# Prisma's optional peers include the CLI and TypeScript. Keep both out of runtime.
RUN npm ci --omit=dev --omit=optional --omit=peer --ignore-scripts
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
RUN test ! -d node_modules/typescript && test ! -d node_modules/prisma && node -e "require('@prisma/client')"

FROM base AS runtime
# Shared API/worker image; the V4 worker needs FFmpeg and ffprobe.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=production-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/client ./client
COPY --from=build --chown=node:node /app/package.json ./package.json
USER node
EXPOSE 3000
CMD ["node", "dist/main.js"]
