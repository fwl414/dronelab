# DFSILS 使用与部署说明

无人机全栈交互学习系统，浏览器内的无人机工程师职业培训平台。
无需真机或 Gazebo，即可完成从零件认知到模拟面试的完整训练链路。

- 前端：React 18 + Vite 5 + TypeScript + Tailwind + Zustand + Three.js
- 后端：FastAPI + SQLAlchemy 2 + SQLite / PostgreSQL + WebSocket
- 测试：pytest（后端）+ Vitest / Testing Library（前端）+ Playwright（可选 E2E）

---

## 1. 功能地图

登录后左侧导航对应下列路由，可直接用地址访问。

| 路由 | 页面 | 作用 |
| --- | --- | --- |
| `/` | 星图看板 | XP、等级、已发现部件、推荐学习路线 |
| `/plan` | 学习计划 | AeroMind 10 周路线：每周目标 / 实践 / 验收可勾选，进度按用户存库，首次完成 +2 XP |
| `/lab` | 3D 实验室 | 在 3D 整机上点选部件，右侧抽屉讲原理、挂视频与随堂练习 |
| `/parts` | 部件库 | 按分类浏览部件，命中后同步到星图进度 |
| `/sandbox` | 接线沙盘 | 连线判定与故障提示，练习供电、信号、地线接法 |
| `/terminal` | 通信终端 | 发送 MAVLink / AT 指令并解析回包 |
| `/sitl` | SITL 遥测 | WebSocket 实时遥测；无数据时自动切录制回放 |
| `/webusb` | WebUSB 连接台 | 六步连接流程 + 安全预检 + 模拟心跳读取 |
| `/boss` | Boss 战 | 综合判卷，检验阶段性掌握程度 |
| `/bugcatcher` | 疑难解析 | 故障场景 → 选根因 → 查看正确处置与解析 |
| `/pidlab` | PID 调参台 | 调整 Kp/Ki/Kd 观察阶跃响应与指标 |
| `/mission` | 航线沙盘 | 加航点、校验航线与指标 |
| `/route/:routeId` | 关卡详情 | 按分类列出真实关卡，进入对应练习 |
| `/review` | 复盘中心 | 时间轴回放，定位答错步骤 |
| `/knowledge` | 知识库 | 混合检索（词法 + 向量）、引用定位、现象↔原因↔处置双向链接，可切换「排查链」总览 |
| `/pipeline` | 知识加工管道 | 审核队列：通过 / 驳回 / 合并到已有节点 |
| `/interview` | 求职中心 | AI 模拟面试，逐题评分、追问与最终报告 |
| `/interview/history` | 面试统计 | 趋势、维度均分、薄弱知识点 |
| `/community` | 社区广场 | 公开题目、点赞与举报 |
| `/rooms/:roomId` | 联机房间 | WebSocket 实时对战房间 |
| 右下角悬浮球 | AI 导师 | 先检索知识库，再决定是否交给大模型；SSE 流式作答 |

> 设计细节见 `docs/DFSILS/DFSILS-详细设计开发文档.md`。

---

## 2. 环境要求

| 组件 | 版本 | 说明 |
| --- | --- | --- |
| Python | 3.12+ | 后端与测试 |
| Node.js | 20+ | 前端构建与测试 |
| 浏览器 | Chrome / Edge 最新版 | WebUSB、Web Serial 需要原生支持 |
| 可选 | Docker 24+ | 容器化部署 |

默认端口：后端 `8000`，前端 `5173`。

---

## 3. 快速开始

### 3.1 一键启动（Windows）

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1
```

脚本会依次完成：创建 `backend\.venv`、安装前后端依赖、由 `.env.example` 生成 `backend\.env`、
分别在两个新窗口启动后端与前端，最后轮询 `/health` 确认后端就绪。

常用参数：

```powershell
.\scripts\dev.ps1 -NoInstall     # 跳过依赖安装
.\scripts\dev.ps1 -BackendOnly   # 只起后端
.\scripts\dev.ps1 -WebOnly       # 只起前端
```

打开 <http://localhost:5173>，接口文档在 <http://127.0.0.1:8000/docs>。

### 3.2 手动启动

后端：

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt -r requirements-dev.txt
Copy-Item .env.example .env
.\.venv\Scripts\python.exe -m app.seed          # 写入知识点、题库、排查链
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

前端：

```powershell
cd dfsils-web
npm install
npm run dev
```

> 后端默认 `AUTO_CREATE_TABLES=true`，本地启动会自动建表。
> 生产环境请置为 `false`，改用 `alembic upgrade head`。

---

## 4. 目录结构

```text
.
├── backend/                    # FastAPI 服务
│   ├── app/
│   │   ├── api/                # 路由：知识库、面试、联机、导师、管道等
│   │   ├── core/               # 配置、数据库、日志、鉴权、LLM 适配
│   │   ├── models/             # SQLAlchemy 模型
│   │   ├── schemas/            # Pydantic 出入参
│   │   ├── services/           # 业务逻辑（检索、评分、排查链、SITL 等）
│   │   ├── seed.py             # 种子数据（幂等）
│   │   └── main.py             # 应用入口与路由装配
│   ├── alembic/                # 数据库迁移
│   ├── eval/                   # 检索评测集
│   ├── pipeline/               # 知识加工管道（爬取 → 解析 → 结构化 → 审核）
│   ├── scripts/                # 评测 CLI 等
│   └── tests/                  # pytest 用例
├── dfsils-web/                 # React 前端
│   ├── src/api/                # 接口封装（含 SSE 流式解析）
│   ├── src/pages/              # 各功能页面
│   ├── src/components/         # 3D 场景、抽屉、题库等通用组件
│   ├── src/store/              # Zustand 全局状态
│   └── public/models/          # 3D 模型资源
├── docs/DFSILS/                # 设计文档与说明
├── scripts/dev.ps1             # 本地一键启动
└── .github/workflows/ci.yml    # CI：后端 pytest + 前端 tsc/vitest
```

---

## 5. 配置项

配置集中在 `backend/.env`，模板见 `backend/.env.example`。

| 配置 | 默认值 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite:///./dfsils.db` | 可切 PostgreSQL：`postgresql+psycopg://...` |
| `AUTO_CREATE_TABLES` | `true` | 仅本地开发；生产建议 `false` + alembic |
| `CORS_ORIGINS` | `http://127.0.0.1:5173,http://localhost:5173` | 前端来源白名单 |
| `AUTH_SECRET` | 开发占位值 | **生产必须替换** |
| `SITL_ENABLED` / `SITL_BIND_PORT` | `true` / `14560` | UDP 收 MAVLink → WebSocket 推遥测，只读 |
| `DFSILS_LLM_API_KEY` | 空 | 为空时面试走规则评分、导师返回知识库摘录 |
| `DFSILS_LLM_BASE_URL` / `MODEL` | OpenAI 兼容 / `gpt-4o-mini` | 任意兼容 `/chat/completions` 的服务 |
| `DFSILS_EMBEDDING_API_KEY` | 空 | 为空时检索走本地 TF-IDF 特征哈希向量 |

**降级策略**：不配 Key 系统照常可用，只会退到规则评分、本地向量与知识库原文摘录，
不会伪造模型结论。外部服务超时或报错也会自动降级，不阻断主流程。

前端接口地址由 `VITE_API_BASE` 决定，默认 `http://127.0.0.1:8000`，可在 `dfsils-web/.env` 覆盖。

---

## 6. 演示动线（约 10 分钟）

1. `/` 看板：确认 XP、等级与已发现部件。
2. `/lab`：点选飞控，抽屉里看讲解、原理图与随堂练习。
3. `/knowledge`：搜「串口」，点开「现象：串口能打开但收不到数据」，
   在抽屉的「故障排查链」里依次跳到原因、处置，观察双向链接与「间接」标记。
4. `/interview`：开始一场模拟面试，答两题后结束，查看评分与薄弱点。
5. 右下角悬浮球问一句「串口为什么要交叉」，观察回答逐段流出并带引用来源。

---

## 7. 测试

后端：

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -q
```

前端：

```powershell
cd dfsils-web
npx tsc -b
npm run test -- --run
```

可选 E2E：

```powershell
cd dfsils-web
npx playwright install
npm run test:e2e
```

检索质量门禁（可接 CI）：

```powershell
cd backend
.\.venv\Scripts\python.exe scripts\eval_retrieval.py --min-recall5 0.9 --min-mrr 0.9
```

---

## 8. 打包与部署

### 8.1 生产构建

```powershell
cd dfsils-web
npm ci
npm run build          # 产物在 dfsils-web/dist
```

构建期注入后端地址：

```powershell
$env:VITE_API_BASE = "https://api.example.com"; npm run build
```

### 8.2 数据库迁移

```powershell
cd backend
.\.venv\Scripts\python.exe -m alembic upgrade head
```

需要 PostgreSQL 时可先起依赖服务：

```powershell
cd backend
docker compose up -d   # postgres:16，端口 5432
```

### 8.3 容器

| 镜像 | 说明 |
| --- | --- |
| `backend/Dockerfile` | Python 3.12，启动前自动 `alembic upgrade head`，SQLite 落 `/data` 卷 |
| `dfsils-web/Dockerfile` | Node 构建 → Nginx 托管，SPA 路由回落到 `index.html` |

```powershell
docker build -t dfsils-api .\backend
docker build -t dfsils-web .\dfsils-web

docker run -d -p 8000:8000 -v dfsils-data:/data --name dfsils-api dfsils-api
docker run -d -p 8080:80 --name dfsils-web dfsils-web
```

---

## 9. 常见问题

**端口被占用**
`8000` 或 `5173` 已被监听时，一键脚本会跳过对应服务。确认占用进程：
`Get-NetTCPConnection -State Listen -LocalPort 8000`。

**Windows 下 `--reload` 偶发崩溃**
日志出现 `WinError 1450 系统资源不足` 时，是文件监听耗尽句柄。
去掉 `--reload` 直接启动即可，不影响功能。

**前端能打开但列表为空**
多半是后端未启动。页面会回退本地 Mock 并标注「本地 Mock（接口未连接）」；
检查 <http://127.0.0.1:8000/health>。

**AI 导师回答是知识库摘录**
说明没配 `DFSILS_LLM_API_KEY`，属于预期降级；配置后 `/mentor` 顶部会显示「大模型已接入」。

**检索命中率低**
确认已执行 `python -m app.seed` 写入已发布知识点；
知识库只索引 `PUBLISHED` 节点，`PENDING` 内容在 `/pipeline` 审核通过后才可见。

**改了模型但接口字段缺失**
后端进程需要重启，或确认 `alembic upgrade head` 已执行。

---

## 10. 接口速查

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/health` | 健康检查 |
| GET | `/api/knowledge` | 已发布知识点列表 |
| GET | `/api/knowledge/search?q=` | 混合检索，返回命中片段与引用定位 |
| GET | `/api/knowledge/graph` | 知识点图谱与 3D 锚点覆盖 |
| GET | `/api/knowledge/{id}` | 知识点详情（含题目） |
| GET | `/api/knowledge/{id}/links` | 现象 ↔ 原因 ↔ 处置 双向链接（含「相关原理」） |
| GET | `/api/knowledge/link-chains` | 排查链总览：现象 → 原因 → 处置 |
| GET | `/api/knowledge/citations/{chunk_id}` | 引用回溯 |
| GET | `/api/study-plan?user_id=` | 学习计划快照（传 userId 返回完成状态） |
| POST | `/api/study-plan/tasks` | 勾选 / 取消任务，首次完成 +2 XP |
| GET | `/api/ai/mentor` | 导师模式与示例问题 |
| POST | `/api/ai/mentor/ask` | 一次性作答 |
| POST | `/api/ai/mentor/ask/stream` | SSE 流式作答（`meta` / `delta` / `done`） |
| POST | `/api/interview/sessions` | 开始模拟面试 |
| POST | `/api/interview/sessions/{id}/answer/stream` | SSE 流式判卷 |
| GET | `/api/interview/sessions/{id}/report` | 面试报告 |

完整接口与在线调试见 <http://127.0.0.1:8000/docs>。
