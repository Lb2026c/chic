# 穿对微信小程序

在微信开发者工具中导入本目录：

```text
D:\Projects\Study\learn\chic\wx_object
```

根目录的 `project.config.json` 指向 `miniprogram/`；该子目录由 `frontend` 的 uni-app 编译生成。修改业务代码请改 `../frontend/src/`，不要改编译文件。

## 本地联调

在两个 PowerShell 窗口分别运行，使用期间保持窗口打开。

后端：

```powershell
cd "D:\Projects\Study\learn\chic\backend"
npm run dev
```

自动编译：

```powershell
cd "D:\Projects\Study\learn\chic\frontend"
npm run dev:mp-weixin:local
```

只生成一次本地预览产物可运行 `npm run build:mp-weixin:local`，同样写入本目录的 `miniprogram/`。

开发者工具打开本目录后，使用普通编译并点击“编译”。本机私有设置保持 `urlCheck: false`，仅供访问电脑的 HTTP 后端；手机不能通过 `localhost` 访问电脑。

## 原示例备份

此前的微信云开发 QuickStart 示例已完整备份到：

```text
../.archive/wx_object-quickstart-20261120-140633/
```

本项目当前使用 `backend/` 下的 Node.js 服务，不使用该示例云函数。

## 正式发布

本目录当前是本地接口联调版。正式发布仍需配置真实 HTTPS 后端和合法域名，完成登录、上传、图片读取的真机验收。`frontend` 中 `npm run build:mp-weixin` 仍生成独立的 `dist/build/mp-weixin/` 正式模式产物，避免在本地预览目录里混淆环境。

详细操作见项目根目录《微信小程序预览与发布.md》。
