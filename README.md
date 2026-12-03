# DFSILS 无人机全栈交互学习系统

浏览器内的无人机工程师职业培训平台：3D 零件认知 → 接线沙盘 → 通信链路 → PID 调参 → 模拟面试，无需真机或 Gazebo。

- 前端 `dfsils-web`：React 18 + Vite 5 + TypeScript + Tailwind + Zustand
- 后端 `backend`：FastAPI + SQLAlchemy 2 + SQLite（可切 PostgreSQL）+ WebSocket 联机对局
- 设计文档：[docs/DFSILS/DFSILS-详细设计开发文档.md](docs/DFSILS/DFSILS-详细设计开发文档.md)

## 界面预览

| 首页 · 星图航线 | 3D 实验室 · 部件详情 |
| --- | --- |
| ![首页 · 星图航线](docs/screenshots/01-home-star-map.jpg) | ![3D 实验室 · 部件详情](docs/screenshots/02-lab-3d-parts.jpg) |
| **数据流可视化** | **接线检查通过** |
| ![数据流可视化](docs/screenshots/03-dataflow.jpg) | ![接线检查通过](docs/screenshots/04-wiring-check-pass.jpg) |
| **接线短路告警** | **学习与练习 · 电源正负极** |
| ![接线短路告警](docs/screenshots/05-wiring-short-warning.jpg) | ![学习与练习](docs/screenshots/06-learn-and-practice.jpg) |
| **知识库检索** | **AI 导师（原文摘录 + 引用来源）** |
| ![知识库检索](docs/screenshots/07-knowledge-base.jpg) | ![AI 导师](docs/screenshots/08-ai-tutor.jpg) |
| **原理课 · 图传链路预算** | **原理课 · 云台三轴增稳** |
| ![原理课 · 图传链路预算](docs/screenshots/09-lab-link-budget.jpg) | ![原理课 · 云台三轴增稳](docs/screenshots/10-lab-gimbal-stabilize.jpg) |
| **原理课 · 机架结构与刚度** | |
| ![原理课 · 机架结构与刚度](docs/screenshots/11-lab-frame-stiffness.jpg) | |

## 目录结构

```text
aliyun/
├── dfsils-web/                 # 前端工程
│   ├── src/
│   │   ├── api/                # 后端接口封装（API_BASE 单点配置）
│   │   ├── components/         # 布局、3D 场景、通用 UI（含悬浮 AI 导师）
│   │   ├── pages/              # 星图、实验室、沙盘、终端、面试、联机房间等
│   │   ├── store/              # Zustand 全局状态
│   │   ├── data/               # 本地 Mock 数据（后端不可用时兜底）
│   │   └── test/               # Vitest 测试与 setup
│   └── package.json
├── backend/                    # 后端工程
│   ├── app/
│   │   ├── api/                # 22 个路由模块（含 ws_rooms 联机 WebSocket）
│   │   ├── core/               # 配置、数据库、鉴权、限流
│   │   ├── models/             # SQLAlchemy 模型
│   │   ├── schemas/            # Pydantic 出入参
│   │   └── services/           # 知识检索、面试评分、房间状态机、爬虫管道等
│   ├── tests/                  # pytest 用例
│   ├── requirements.txt        # 运行依赖
│   └── requirements-dev.txt    # 测试依赖
├── docs/DFSILS/                # 设计文档与测试报告
├── docs/screenshots/           # 界面预览截图
└── scripts/dev.ps1             # 一键启动脚本
```

## 环境要求

| 依赖 | 版本 | 说明 |
| --- | --- | --- |
| Python | 3.11+（本机已验证 3.14） | 后端运行与测试 |
| Node.js | 18+（本机已验证 20） | 前端构建与测试 |
| npm | 10+ | 随 Node 安装 |

数据库默认使用 SQLite 单文件 `backend/dfsils.db`，无需额外安装；如需 PostgreSQL，改 `DATABASE_URL` 并启动 `backend/docker-compose.yml` 中的 pg 服务。

## 一键启动

在仓库根目录执行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1
```

脚本会自动：缺少虚拟环境时创建并安装依赖 → 缺少 `backend/.env` 时从 `.env.example` 复制 → 分别打开后端与前端窗口 → 等待 `/health` 就绪后打印访问地址。

- 前端：<http://localhost:5173>（Vite 默认监听 `localhost` 的 IPv6，请用域名而非 `127.0.0.1`）
- 后端：<http://127.0.0.1:8000>（接口文档 <http://127.0.0.1:8000/docs>）

## 手动启动

```powershell
# 后端
cd f:\aliyun\backend
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt -r requirements-dev.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000

# 前端（另开窗口）
cd f:\aliyun\dfsils-web
npm install
npm run dev
```

首次运行前把 `backend/.env.example` 复制为 `backend/.env`。LLM 相关配置留空即可，管道结构化与面试评分会自动降级为规则实现。

## 测试

```powershell
# 后端（pytest，使用内存/临时 SQLite，不污染开发库）
cd f:\aliyun\backend
.\.venv\Scripts\python.exe -m pytest -q

# 前端类型检查 + 单测
cd f:\aliyun\dfsils-web
npx tsc -b
npm run test
```

## 配置项

后端配置集中在 `backend/app/core/config.py`，均可由环境变量或 `backend/.env` 覆盖：

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `APP_ENV` | `dev` | 运行环境标识 |
| `DATABASE_URL` | `sqlite:///./dfsils.db` | 数据库连接串 |
| `CORS_ORIGINS` | `http://127.0.0.1:5173,http://localhost:5173` | 允许的前端来源，逗号分隔 |
| `AUTH_SECRET` | 开发默认值 | 登录令牌签名密钥，**生产必须替换** |
| `AUTH_TOKEN_TTL_HOURS` | `72` | 令牌有效期 |
| `ADMIN_USERNAMES` | 空 | 逗号分隔的管理员用户名 |
| `DFSILS_LLM_API_KEY` | 空 | OpenAI 兼容接口密钥；留空走规则降级 |
| `DFSILS_LLM_BASE_URL` | OpenAI 官方地址 | 兼容接口地址（如 DeepSeek） |
| `DFSILS_LLM_MODEL` | `gpt-4o-mini` | 模型名 |
| `SITL_ENABLED` | `true` | 是否启动 SITL 桥接（UDP → WebSocket 遥测） |
| `SITL_BIND_HOST` | `127.0.0.1` | 桥接监听地址，容器内需改为 `0.0.0.0` |
| `SITL_BIND_PORT` | `14560` | MAVLink UDP 监听端口 |
| `SITL_STREAM_HZ` | `5` | 遥测快照推送频率 |
| `SITL_IDLE_TIMEOUT_SECONDS` | `3` | 无实时数据多少秒后切回录制回放 |
| `SITL_REPLAY_FILE` | 空 | 回放素材路径，留空使用内置样例 |
| `SITL_RECORD_FILE` | 空 | 实时数据录制输出路径，留空则不落盘 |

前端仅一个构建期变量：`VITE_API_BASE`，默认 `http://127.0.0.1:8000`。

## SITL 遥测

页面 `/sitl` 展示飞控实时状态（姿态球、罗盘、高度/速度、电池、GPS、链路统计、飞控消息）。数据链路是：

```text
ArduPilot SITL --UDP MAVLink--> backend/app/services/sitl.py --> WebSocket /api/sitl/ws --> 前端 /sitl
```

桥接只读遥测，不向飞控下发任何指令。把 SITL 的 MAVLink 输出指向后端监听端口即可：

```powershell
sim_vehicle.py -v ArduCopter --out=udp:127.0.0.1:14560
```

- **实时**：最近 3 秒内收到 UDP 报文即判定为 `live`，报文经自研 MAVLink 解析器（v1/v2、CRC_EXTRA 校验、seq 丢包统计）聚合后按 `SITL_STREAM_HZ` 推送。
- **回放**：无实时数据时自动循环播放 `backend/app/data/sitl_sample_flight.jsonl`（55 秒 ArduCopter 起降航段，5Hz），页面顶部会提示“录制回放”。
- **录制**：设置 `SITL_RECORD_FILE=/path/flight.jsonl` 后，实时数据按同构格式落盘，可直接作为下次的回放素材。
- **排障**：`GET /api/sitl/status` 返回监听地址、帧率、丢包、CRC 错误与回放信息。

## 数据库迁移

表结构由 Alembic 管理（`backend/alembic/versions/`）。本地开发默认 `AUTO_CREATE_TABLES=true` 自动建表；生产或容器部署关闭该开关，改用迁移：

```powershell
cd f:\aliyun\backend
.\.venv\Scripts\python.exe -m alembic upgrade head      # 应用迁移
.\.venv\Scripts\python.exe -m alembic revision --autogenerate -m "描述"   # 生成新迁移
```

已有旧库但无 `alembic_version` 表时，先 `alembic stamp head` 对齐基线，再正常 upgrade。


## 常见问题

- **页面提示“后端服务未连接”**：确认 8000 端口已启动；前端会退回本地缓存数据并给出重试按钮。
- **`127.0.0.1:5173` 打不开**：改用 `http://localhost:5173`，Vite 默认绑定的是 `localhost`（IPv6）。
- **需要 PostgreSQL**：`cd backend; docker compose up -d postgres`，并把 `DATABASE_URL` 改成 `.env.example` 中的 Postgres 示例。
