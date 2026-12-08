FROM node:20-alpine

WORKDIR /app

COPY package.json server.js ./
COPY src ./src

ENV PORT=3000
ENV DATA_DIR=/app/data

RUN mkdir -p /app/data && chown -R node:node /app
USER node
VOLUME ["/app/data"]
EXPOSE 3000

CMD ["node", "server.js"]
