FROM node:22-alpine

WORKDIR /app

COPY package.json server.mjs ./
COPY portal ./portal
COPY chatroom ./chatroom

ENV PORT=3000 \
    HOST=0.0.0.0 \
    BACKEND_URL=http://host.docker.internal:8890

EXPOSE 3000

USER node

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" >/dev/null 2>&1 || exit 1

CMD ["node", "server.mjs"]
