FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY client/package.json client/package.json
RUN npm ci --omit=dev --workspace server --ignore-scripts && npm cache clean --force
COPY server/src server/src
COPY shared shared
USER node
EXPOSE 5000
CMD ["node", "server/src/index.js"]
