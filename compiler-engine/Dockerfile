FROM node:22-alpine

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev || npm install

COPY tsconfig.json ./
COPY src ./src
RUN npm install -D typescript @types/node @types/express @types/cors @types/dockerode @types/tar-stream \
    && npm run build \
    && npm prune --omit=dev

EXPOSE 4000
CMD ["node", "dist/index.js"]
