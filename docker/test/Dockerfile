FROM node:24-slim

RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .
RUN npm ci --workspace common --workspace server --include-workspace-root=false

ENV DB_PATH=/data/baby.db
EXPOSE 3000
CMD ["sh", "-c", "cd /app/server && npx ts-node --transpile-only --project tsconfig.json ../docker/test/seed.ts && npx ts-node --transpile-only src/index.ts"]
