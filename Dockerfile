# Imagem única: a API (NestJS) também entrega o site (React).
# Site e API ficam no mesmo endereço, então funciona sem domínio próprio
# (ex.: Railway com o endereço *.up.railway.app). Build: docker build -t agenda-clinica .

# 1) Site
FROM node:22-alpine AS web
WORKDIR /web
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# 2) API
FROM node:22-alpine AS api
RUN apk add --no-cache openssl
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci
COPY backend/ ./
RUN npx prisma generate && npm run build

# 3) Execução (imagem enxuta, usuário sem privilégios)
FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production
ENV STATIC_DIR=/app/public
COPY backend/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY backend/prisma ./prisma
RUN npx prisma generate
COPY --from=api /app/dist ./dist
COPY --from=web /web/dist ./public
USER node
EXPOSE 3000
# Aplica as migrações pendentes e sobe a API (a porta vem da variável PORT).
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main"]
