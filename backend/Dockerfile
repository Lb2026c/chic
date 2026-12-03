# 一橱晴好 后端生产镜像
# 构建镜像：docker build -t chic-backend .
# 运行前请设置：BETTER_AUTH_SECRET（≥32 字符随机值）、BETTER_AUTH_URL、FRONTEND_ORIGIN（均须 HTTPS）
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY tsconfig.json drizzle.config.ts ./
COPY src ./src
COPY drizzle ./drizzle
RUN npm run build

FROM node:22-slim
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
COPY --from=build /app/src/db/seeds ./dist/db/seeds
# 不用 root 运行：数据目录交给内置的 node 用户（uid 1000）。
# 用命名卷时 Docker 会沿用这里的属主；如果改用宿主机目录挂载，需要先 chown 1000:1000 该目录。
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node
VOLUME /app/data
EXPOSE 3000
# 容器编排据此判断是否健康；ready 会真正查一次数据库
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/v1/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# 启动前迁移数据库并补齐场景数据
CMD ["sh", "-c", "node dist/db/migrate.js && node dist/db/seed.js && node dist/index.js"]
