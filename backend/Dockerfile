# 「穿对」后端生产镜像
# 构建镜像：docker build -t chic-backend .
# 运行前请设置：BETTER_AUTH_SECRET（≥32 字符随机值）、BETTER_AUTH_URL、FRONTEND_ORIGIN（均须 HTTPS）
FROM node:20-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY tsconfig.json drizzle.config.ts ./
COPY src ./src
COPY drizzle ./drizzle
RUN npm run build

FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    DATABASE_URL=/app/data/app.db \
    UPLOAD_DIR=/app/data/uploads
# 生产依赖（better-sqlite3 / sharp 使用官方预编译二进制）
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev
# 编译产物 + 迁移所需 SQL（migrate.js 以工作目录相对路径读取）
COPY --from=build /app/dist ./dist
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/src/db/migrations ./src/db/migrations
RUN mkdir -p /app/data
VOLUME /app/data
EXPOSE 3000
# 启动前先执行数据库迁移
CMD ["sh", "-c", "node dist/db/migrate.js && node dist/index.js"]
