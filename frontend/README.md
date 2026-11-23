# 穿对用户端

用户端采用 uni-app CLI + Vue 3 + TypeScript + Pinia，最终目标为微信小程序与手机 App，H5 仅作开发预览。已建立首页、场景问卷/规则搭配参考、手动衣橱及图片上传、私密搭配管理、游客和邮箱账号页面。参考了 `dev/AIWardrobe` 的类别筛选、标签录入及按单品组合的交互思路；本工程没有复制其 React 页面，也不依赖该参考项目的服务。

## 启动

需要 Node.js 22+，当前环境验证使用 Node 24。依赖版本由 `package-lock.json` 锁定；DCloud 包必须整组升级，不能分别安装 `latest`（其中部分 latest 标签属于 Vue 2）。

在两个终端分别启动：

```bash
# backend/，只在首次运行或升级时迁移/灌种子；已有数据先备份
npm run db:migrate
npm run db:seed
npm run dev
```

```bash
# frontend/
npm ci
npm run dev:h5
```

默认 H5 地址 `http://localhost:5173`，Vite 将 `/api` 代理到 `http://localhost:3000`。后端 `FRONTEND_ORIGIN` 必须匹配实际访问 origin。5173 被占用时不会自动更换，避免 Cookie/Origin 联调悄悄失配。

复制 `.env.example` 为 `.env.local` 后可按需要设置：

| 变量 | 默认/用途 |
| --- | --- |
| `VITE_API_BASE` | 留空使用同源 `/api`；小程序或独立前后端部署填写 HTTPS API 根地址，不含 `/api` 路径 |
| `VITE_BACKEND_TARGET` | Vite 本地代理目标，默认 `http://localhost:3000`，不作为生产代理配置 |
| `VITE_CLIENT_ORIGIN` | 小程序写操作携带的 Origin，须匹配后端可信来源 |

前端变量会公开打包，绝不能填写和风 Key、数据库路径或后端 Secret。生产 H5 留空基址时需要 Web 服务器反向代理 `/api`。Cookie、HTTPS、域名策略必须与后端一起配置。

## 检查与构建

```bash
npm run typecheck
npm test
npm run build:h5
npm run build:mp-weixin
```

- H5 产物：`dist/build/h5/`。
- 微信小程序：`src/manifest.json` 的 `mp-weixin.appid` 已配置为本项目提供的 AppID。电脑模拟器联调运行 `npm run dev:mp-weixin:local`，自动编译到 `../wx_object/miniprogram/`；在微信开发者工具直接导入 `../wx_object/` 项目根目录。只编译一次可运行 `npm run build:mp-weixin:local`。本地联调通过独立的 `.env.wechat-local` 连接 `http://localhost:3000`，还需启动后端；`wx_object` 的本机私有配置关闭开发阶段域名校验。原有云开发示例已备份到 `.archive/wx_object-quickstart-20261120-140633/`。
- 微信小程序发布产物：`npm run build:mp-weixin` 生成 `dist/build/mp-weixin/`，不加载上述本地联调配置。发布前必须配置 `.env.production.local` 的真实 HTTPS API 地址及匹配的可信 Origin，再重新构建；编译成功不代表可上线。具体操作见根目录《微信小程序预览与发布.md》。
- `http.test.ts` 模拟请求；`integration.test.ts` 会导入相邻 `backend` 代码，在系统临时目录创建独立 SQLite 数据库并启动随机端口服务，测试结束自动清理。运行集成测试前需在 `backend/` 安装依赖。测试不调用真实天气或 AI，也不写入原有用户数据库。
- 依赖审计包含 DCloud/Vite 及平台编译链的传递依赖告警；不要直接运行 `npm audit fix --force`。当前版本用于本地开发验收，上线前需与兼容升级、构建回归一起处理。

## 源码组织

| 路径 | 放什么 |
| --- | --- |
| `src/main.ts` / `App.vue` | Vue、Pinia、应用生命周期与会话恢复 |
| `src/pages.json` / `manifest.json` | 页面/底部导航、平台与 AppID 配置 |
| `src/pages/home` | 天气状态及场景入口 |
| `src/pages/scenes` | 场景分类和选择 |
| `src/pages/recommendations` | 场景问卷、温度、推荐理由与保存 |
| `src/pages/wardrobe` | 衣物列表、筛选、分页、录入、修改与归档 |
| `src/pages/outfits` | 本人搭配的查看、新建、编辑及删除 |
| `src/pages/account` | 游客、登录、注册、账号升级与退出 |
| `src/services` | HTTP 适配和各业务 API；禁止页面直接拼请求 |
| `src/stores` | Pinia 会话与跨页状态，不保存密码 |
| `src/types` | 后端请求/响应类型 |
| `src/components` | 跨页面组件，包括私有图片显示 |
| `src/styles` | 全局样式、色彩与排版 |
| `src/static` | 可随包公开的图标等资源，不放用户图片 |
| `tests` | 请求解析、错误、认证、上传等隔离测试 |

## 联调要点

- H5 用浏览器 `fetch` 和 `credentials: include`，Cookie 由浏览器维护；非 H5 请求集中在 `services/http.ts` 的 uni API 分支，保存/发送服务端会话 Cookie。
- 业务 API 解析 `{code,message,data,traceId}`；游客转发与 Better Auth 原生认证响应单独解析。前端不假设 JWT。
- H5 的 `Origin` 由浏览器自动产生，不能手动伪造。小程序适配携带配置的 Origin；这是当前后端的约定，仍需真机验证平台是否允许及会话持久化。
- 上传发送原始 JPEG/PNG/WebP 二进制，不使用 `uni.uploadFile` 的 multipart 格式。私有图片通过带凭证请求读取；H5 转 Blob URL，小程序使用带 Cookie 的 `downloadFile` 临时路径。
- 天气失败显示不可用并允许手填温度；不会生成虚构天气或 AI 分数。
- 模板单品没有衣橱 ID；存在缺件的搭配参考不能保存为完整搭配，可先补录衣物，或在搭配页手动选择自己的单品。
- 衣橱分类、关键词和季节为服务器全库筛选；关键词查询名称、颜色、面料、品牌及风格标签。编辑衣物可以替换照片。
- 首页显示当前账号的衣物/搭配数量与列表；非敏感场合草稿保存24小时，登录后可继续，不保存密码或旧推荐ID。
- dev 当前只保留衣橱及试穿研究参考；未使用后台模板和天气图标已备份后移出，详情见 `dev/README.md`。
- 小程序需在后台配置 HTTPS 合法域名；真机不能使用 localhost。当前构建通过不等于微信端登录、上传、图片访问或 App 打包已完成验收。

管理后台、分享 SEO、试穿、AI 打分、社区、支付仍属后续范围，不在这里创建假结果入口。总目录规划见根目录 `PROJECT_STRUCTURE.md`。

## 首页画册版

首页的标题分行入场参考 [Vue Bits](https://github.com/DavidHDev/vue-bits) 的 SplitText，非对称布局和卡片反馈参考 [Inspira UI](https://github.com/unovue/inspira-ui)。项目通过 uni-app 和 CSS 实现动效，支持系统减少动态效果设置。排版参考 Damir Sokolovsky（[@heydamir](https://x.com/heydamir)）的 [unslop](https://creativecommons.org/licenses/by/4.0/)（CC BY 4.0）。

封面照片保存在 `src/static/editorial/cover.jpg`。照片来源为 [Pexels #5709665](https://www.pexels.com/photo/5709665/)，适用 [Pexels License](https://www.pexels.com/license/)。

## 本轮移动界面修整

2026-11-19 按项目本地 unslop 的已审查文字规则完成排版、真实衣物照片、缺图提示、场合筛选和账号表单修整，未引入技能运行依赖。推荐页现可显示本人单品照片和接口已有说明，问卷仍不参与排序。技能署名/来源及实际验证见 `UNSLOP_REPORT.md` 和 `tests/VERIFICATION.md`；完整模块状态见根目录《功能进度与下一步建议.md》。
