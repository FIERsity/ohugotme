FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir data && chown node:node data
COPY package.json game.js session.js live.js operations.js server.js ./
COPY public ./public
USER node
ENV HOST=0.0.0.0 PORT=4173
EXPOSE 4173
CMD ["node", "server.js"]
