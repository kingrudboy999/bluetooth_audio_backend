# syntax=docker/dockerfile:1

FROM node:20-alpine

ENV NODE_ENV=production
WORKDIR /app

# Install dependencies first so Docker caches this layer between code changes.
COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src

# Run as the unprivileged user that the base image provides.
USER node

ENV PORT=3000
EXPOSE 3000

CMD ["node", "src/server.js"]
