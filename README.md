<div align="center">

<img src="services/web/src/assets/mark.svg" alt="Hackathon Platform" width="56" height="56" />

# Hackathon Platform

**开源黑客松全流程管理平台 · Open-Source Hackathon Management Platform**

报名审核 · 现场签到 · 组队展位 · 硬件借还 · 作品展厅 · 线上分组评审

[![CI](https://github.com/D-Robotics/hackathon-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/D-Robotics/hackathon-platform/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/D-Robotics/hackathon-platform?color=2563eb)](https://github.com/D-Robotics/hackathon-platform/releases)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-24+-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)

</div>

---

## 界面预览

> 以下均为使用脱敏示例数据渲染的真实平台界面。

<p align="center">
  <img src="docs/assets/preview-overview.png" alt="管理总览" width="100%" />
  <br />
  <sub><b>管理总览</b> — 报名漏斗、签到与提交进度、评审状态与硬件在借情况一屏掌握</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/assets/preview-gallery.png" alt="公开作品展厅" width="100%" />
      <br />
      <sub><b>公开作品展厅</b> — 分类筛选、检索、展位标签与 README 预览</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/assets/preview-materials.png" alt="硬件实验室管理" width="100%" />
      <br />
      <sub><b>硬件实验室</b> — 器材型号配额、库存台账、借用审批与扫码借还</sub>
    </td>
  </tr>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/assets/preview-judging.png" alt="线上分组评审与可配置结果公示" width="82%" />
      <br />
      <sub><b>线上分组评审与结果公示</b> — A–F 评委分组、去最高最低分均分、后台可配置公开名次/总分开关</sub>
    </td>
  </tr>
</table>

---

## 核心特性

- **报名与审核**：分步表单自动保存、多审稿人独立推荐意见、批量录取与防注入 CSV 导出。
- **签到与权限**：个人动态核验码签到，细粒度现场角色（签到 / 硬件借还 / 硬件管理），权限实时查库。
- **组队与展位**：团队招募、入队审批、队伍锁定、展位编号分配与站内私信。
- **硬件借还**：面向硬件/创客黑客松的器材库存、配额审批与扫码批量借还追踪。
- **作品与评审**：公开作品展厅；单轮线上分组评审（去最高最低分均分），后台可独立开关公开名次/总分并由服务端强制裁剪。
- **可插拔认证**：内置 Fail-Closed 的 `Auth Adapter` 契约，可按需接入 OIDC / OAuth2 或自有账号体系。

---

## 快速开始

### Docker Compose（推荐）

```bash
cp .env.example .env
docker compose --env-file .env -f deploy/docker-compose.yml up --build -d
```

启动后访问 `http://localhost:8080`（默认空库并自动初始化 MongoDB 副本集）。接入登录与初始化活动见 [认证接入指南](docs/AUTH_INTEGRATION.md) 和 [部署手册](docs/DEPLOYMENT.md)。

### 本地开发

环境要求：Node.js 24+、npm 10+、本地 MongoDB 副本集（`rs0`）。

```bash
# 后端（默认 4190）
cd services/junction/backend && npm install && node --env-file=../../../.env index.js

# 前端（默认 5173）
cd services/web && npm ci && npm run dev
```

---

## 目录与文档

```text
services/web/               React 19 + Vite 8 前端工作台
services/junction/backend/  Express + Mongoose 9 核心后端与测试
services/junction/shared/   前后端共享 Schema 与校验工具
design/                     公共设计 Token 与样式
deploy/                     Docker Compose、Dockerfile 与 Nginx 配置
```

| 文档 | 说明 |
| --- | --- |
| [认证接入指南](docs/AUTH_INTEGRATION.md) | 通过 `Auth Adapter` 接入 OIDC / JWT / 自有账号体系 |
| [系统架构](docs/ARCHITECTURE.md) | 模块职责与数据流说明 |
| [部署手册](docs/DEPLOYMENT.md) | 生产环境部署、副本集与反向代理配置 |
| [安全说明](SECURITY.md) | 内置安全防线、私有漏洞报告与赛前核查清单 |
| [贡献指南](CONTRIBUTING.md) | 开发测试命令与 PR 规范 |

---

## 协议与致谢

基于 [Hack Junction / JunctionApp](https://github.com/hackjunction/JunctionApp) 修改构建，沿用 **[GNU AGPL-3.0](LICENSE)** 协议开源，详见 [NOTICE](NOTICE)。
