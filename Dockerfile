FROM node:24-alpine
WORKDIR /app
COPY server.mjs integrations.mjs private-sync.mjs im-intake.mjs weixin.mjs wechat-reminders.mjs background-intake.mjs archive-search.mjs harness-gateway.mjs harness-token-files.mjs ./
COPY ai ./ai
COPY vendor/QRCode ./vendor/QRCode
COPY dist ./dist
RUN install -d -o node -g node -m 0700 /var/lib/niuma \
    && install -o node -g node -m 0600 /dev/null /var/lib/niuma/.keep
USER node
CMD ["node", "server.mjs"]
