FROM node:22-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production

# Tools that node:*-alpine shipped via busybox; health probes may rely on them
RUN apt-get update \
    && apt-get install -y --no-install-recommends wget curl netcat-openbsd ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./

# The versions in package-lock.json, without dev dependencies
RUN npm ci --omit=dev

COPY server.js red5-client.js ./

COPY src ./src

# Data directory for the config file, writable by the unprivileged user the service runs as
RUN mkdir -p /data && chown node:node /data

USER node

EXPOSE 3001

CMD ["node", "server.js"]
