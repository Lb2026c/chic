# 「穿对」M0 后端

技术栈：Node.js 22.12+、Express、TypeScript、SQLite、Drizzle、better-auth、Zod。当前实施基线见根目录《穿搭App设计文档》的“当前实施基线”。

## 本次实现范围

邮箱密码与游客 Cookie 登录、场景查询、真实/过期/不可用天气状态、手动衣橱、私有图片、规则推荐、私密搭配。自动识别、抠图、AI 图片评分、试穿、社区和支付不在本次范围。表中存在预留字段不代表功能已经实现。

## 本地启动

在 `backend` 目录执行。首次使用将 `.env.example` 复制为 `.env`，设置自己的地址和凭证；不要覆盖已有 `.env`。

```bash
npm ci
npm run db:migrate
npm run db:seed
npm run dev
```

`db:migrate` 使用版本化迁移；对已有数据库先执行 `npm run db:backup`。迁移会保留已有用户与场景数据；检测到不完整或未知旧表结构时会停止。`db:push` 仅用于实验库，正式环境不要直接推表。不要在日常 setup 时重新生成认证表；仅在有意升级认证模型并审阅差异时运行 `auth:generate`。

```bash
npm run typecheck
npm test
npm run build
npm start
```

自动测试使用临时数据库和临时图片目录，不使用 `.env` 的业务数据库，不访问真实天气或 AI。`scripts/smoke.mjs` 是手工联调脚本，运行时会在目标服务器创建账号，不作为隔离测试。

## 认证、权限与响应

业务响应：`{ code, message, data, traceId }`。better-auth 原生 `/api/auth/*` 以及游客转发接口保留认证库原生响应，不使用业务包。前端请求必须携带 `credentials: "include"`。

- `POST /api/auth/sign-up/email`：`{name,email,password}`，密码至少 8 位。
- `POST /api/auth/sign-in/email`：`{email,password}`。
- `POST /api/auth/sign-out`：退出。
- `POST /api/v1/auth/guest`：游客登录。
- `GET /api/v1/auth/me`：当前用户，含 `isAnonymous`。

除游客认证转发外，业务 POST/PATCH/PUT/DELETE 请求必须带 `Origin`，匹配 `FRONTEND_ORIGIN` 或后端 origin；curl/原生客户端也必须显式设置该请求头。跨域浏览器同时设置凭据，不能用通配 CORS。生产推荐同源 HTTPS 反向代理。可信 Origin 是 CSRF 防护，不代替身份验证。

衣物、搭配和图片始终归属当前会话用户；跨用户资源统一返回 404。游客注册或登录正式账号时迁移其资产。所有搭配当前只能私密。

## 接口

| 方法 | 路径 | 用途 | 登录 |
| --- | --- | --- | --- |
| GET | `/api/v1/health` | 进程存活 | 否 |
| GET | `/api/v1/health/ready` | 数据库及业务表就绪 | 否 |
| GET | `/api/v1/scenes` | 上架场景列表 | 否 |
| GET | `/api/v1/scenes/:code` | 场景规则及问卷 | 否 |
| GET | `/api/v1/weather/forecast` | 天气，query `location/city/day` | 否 |
| POST | `/api/v1/wardrobe/items` | 手动添加衣物 | 是 |
| GET | `/api/v1/wardrobe/items` | 分页及类别/季节过滤 | 是 |
| GET/PATCH/DELETE | `/api/v1/wardrobe/items/:id` | 读取/修改/归档 | 是 |
| POST | `/api/v1/recommendations` | 场景规则推荐 | 是 |
| POST/GET | `/api/v1/outfits` | 保存/分页列出搭配 | 是 |
| GET/PATCH/DELETE | `/api/v1/outfits/:id` | 读取/修改/删除搭配 | 是 |
| POST | `/api/v1/assets` | 上传图片，原始二进制 body | 是 |
| GET/DELETE | `/api/v1/assets/:id` | 读取/删除本人图片 | 是 |

### 手动衣物

```json
{"category":"top","subCategory":"衬衫","colorName":"白色","seasons":["spring","autumn"],"styleTags":["通勤"],"material":"棉"}
```

类别：`top/bottom/dress/outerwear/shoes/bag/accessory`；季节：`spring/summer/autumn/winter`。`imageUrl` 可选，但只能是本人上传后返回的资产 URL。客户端不得写 `userId/id/aiTags/tryonReady/status` 等内部字段。归档被搭配引用的衣物返回 409，先修改或删除搭配。

### 推荐和保存

当前是基于衣物类别、场景草案、少量可核对标签和温度的规则参考，不是 AI。有效规则项为：初次约会的场所影响有对应标签鞋款的排序；面试轮次在明确映射下影响候选；婚礼角色只对有证据的搭配加权并提醒核对。公司类型、城市、三色、Logo大小等不完整字段仅记录/提示，不宣称已参与排序。颜色仪式要求只在明确整套符合时发提示，不会仅凭“某一件黑色”误禁保存。换件请求只替换基准组合中的指定槽位、锁定其他衣物，并重新返回完整候选。规则版本和命中/待核对项随响应返回。

```json
{"sceneCode":"interview_tech","temperature":20,"answers":{}}
```

问卷 key 和选项必须来自该场景的 `questions`，未知答案拒绝；当前问卷回答仅用于响应说明，**不参与候选选择或排序**。`weightConfig` 为场景数据预留字段，当前规则服务未使用。规则主要按衣物类别、少量禁忌关键词、温度是否需要外套和固定候选顺序组合；它是基础规则参考，不是 AI 或个性化评分。未填温度时明确未应用天气，用户可使用天气返回值或手动温度。返回文字模板和已有衣橱单品，区分占位与真实 `itemIds`；不生成虚构 AI 分数。

```json
{"name":"通勤搭配","sceneId":1,"itemIds":[1,2,3],"visibility":1}
```

保存搭配仅接受本人有效衣物，禁止重复 ID。模板占位不是衣物，不能用虚构 ID 保存；需先录入自己的单品。搭配封面如填写也必须引用本人资产。

### 图片上传

直接发送 JPEG/PNG/WebP 二进制，请求头 `Content-Type: image/jpeg`（或对应类型），不使用 JSON base64 或 multipart。最大 5 MiB body、2000 万像素；服务端解码后统一重编码为 JPEG、自动旋转并清除 EXIF。图片通过鉴权接口读取，不公开挂载静态目录；前端可带 Cookie 读取或 fetch 后创建 blob URL。

```js
const result = await fetch('/api/v1/assets', {
  method: 'POST', credentials: 'include',
  headers: { 'Content-Type': file.type }, body: file
}).then(r => r.json());
```

被衣物/搭配引用的资产删除返回 409；先清除引用再删除。图片不会被上传到外部 AI 服务。

### 天气

`day=today|tomorrow`，默认 `tomorrow`，日期按 Asia/Shanghai。`precipMm` 是毫米，不是概率；`windScale` 是昼夜风力上限。

- `source=live`：最近成功获取。
- `source=stale`：上游失败，返回同目标日期的旧预报，并标注更新时间。
- `source=unavailable`：没有可信预报，温度等数值及 band 为 null，提示手选温度；不伪造当地天气。

30 分钟缓存、失败短缓存、容量与并发限制。城市名只用于显示，不替代 LocationID 查询。修改城市时必须同时使用正确的 location。

## 环境变量

| 变量 | 用途 |
| --- | --- |
| `NODE_ENV` / `PORT` | 运行环境及端口 |
| `DATABASE_URL` | SQLite 路径，默认 `./data/app.db` |
| `BETTER_AUTH_SECRET` | 生产必须独立随机密钥，至少 32 字符，拒绝已知示例值 |
| `BETTER_AUTH_URL` | 后端公开根地址 |
| `FRONTEND_ORIGIN` | 唯一可信前端 origin |
| `QWEATHER_API_KEY` | 服务端天气 Key，不发送给前端 |
| `QWEATHER_API_HOST` | 控制台账号专属 Host，裸域名或 HTTPS 根地址 |
| `QWEATHER_LOCATION` / `DEFAULT_CITY` | 默认地点 ID 和显示城市 |
| `UPLOAD_DIR` | 私有图片目录，默认 `./data/uploads` |

天气 Key 与 Host 缺任一项时返回不可用状态，不阻断其他业务。生产 `BETTER_AUTH_URL`、`FRONTEND_ORIGIN` 必须 HTTPS。代理前不自动信任 `X-Forwarded-For`；IP 限流按直连地址工作，共享反向代理下应在网关增加合适限流，谨慎配置可信代理。

## 数据与发布

业务表：`scene/clothing_item/outfit/outfit_score/upload_asset`；认证表：`user/session/account/verification`。评分表为后续预留，本次不提供 AI 评分接口。

SQLite 使用 WAL、外键及 busy timeout。`npm run db:backup` 使用 SQLite 在线备份，输出在私有 `data/backups`，包含用户及会话数据，勿上传公开服务。恢复时先停服务，将备份复制为数据库文件，清理旧 WAL/SHM 必须在停服并确认文件归属后进行；图片目录须单独一起备份。发布流程为备份、迁移、构建、启动、检查 ready。备份不能只复制运行中的 `.db` 主文件。

本阶段没有付费 AI、试穿、支付、社区审核、完整账号数据导出/注销及管理后台；公网产品上线前仍需补充适用的隐私说明、账号管理、监控、外部服务配额和负载验收。
