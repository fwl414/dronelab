# 《无人机全栈交互学习系统 (DFSILS)》详细设计开发文档

## 文档信息

| 项目 | 内容 |
| --- | --- |
| 项目名称 | 无人机全栈交互学习系统（Drone Full-Stack Interactive Learning System, DFSILS） |
| 文档版本 | v1.4 |
| 文档状态 | 草案（用于指导架构搭建与 Sprint 编码） |
| 核心定位 | 结合 3D 交互、游戏化闯关、软硬件知识图谱、AI 模拟面试的职业赋能平台 |
| 适用范围 | 单人开发 / 小团队外包交付 |

### 变更记录

| 版本 | 变更内容 |
| --- | --- |
| v1.0 | 初版：总体架构、爬虫方案概述、数据结构、AI 面试概述、API 草案、Sprint 1–7 |
| v1.1 | 补全 **第二章 爬虫与数据管道详细设计**（原为概述）；补全 **第四章 AI 模拟面试引擎详细设计**（原为概述）；补充接口示例、状态机、评分模型、降级策略；新增第五章接口错误码与附录术语表 |
| v1.2 | 新增 **附录 C 需求溯源**：把 41 轮原始对话逐条映射到本文档章节，并核对全部 41 组均已纳入（82 条消息，转录文件 2,668 行） |
| v1.3 | 补入导出记录中**思考过程**（55,169 字符）的增量依据：1.1 增加前端初始化命令与 TypeScript 强制理由；新增 **1.4 参考项目对标与溯源**（R27–R30 的 8 个对标项目优点映射 + R37 四层界面架构来源）；附录 B 记录 TwinSight X500 无公开 demo 的待确认项 |
| v1.4 | 新增 **设计总览（导读）**：把“学什么 / 在哪学 / 怎么学 / 数据从哪来 / 怎么评判 / 怎么建”压缩成前置一页，供开发前快速建立全貌 |

> 说明：v1.1 的两处补全对应 v1.0 遗留的两项待办——“爬虫数据管道设计”与“AI 面试引擎详细设计”。其余章节保持 v1.0 结论不变，仅在必要处补充可执行的落地细节。

---

## 设计总览（导读）

本页是全文档的压缩视图。开发前只看这一页即可建立全貌；需要落地细节时按每节末尾的“详见”跳转。

### 0.1 一句话定位

**不是无人机模拟器，而是无人机工程师的职业培训系统**：从零件认知 → 接线 → 通信链路 → 调参 → 面试，全部在浏览器里用 3D + 交互完成，**不需要真实飞机，也不需要安装 SITL/Gazebo 等仿真环境**。

差异化在内容层：原始 41 轮对话沉淀的真实硬件经验（CUAV 7Pin 定义、FT232RL 3.3V 跳线、Mate 30 OTG、Tailscale + `mavlink-router` → UDP 14550）是公开教程里最缺的部分，构成本系统的内容壁垒。

### 0.2 学什么：四条内容主线

| 主线 | 典型知识点 | 交互形态 |
| --- | --- | --- |
| 硬件认知 | 飞控、电调、电机、桨、GPS/RTK、7Pin TELEM2 | 3D 点击 + 爆炸视图 |
| 接线与链路 | TX/RX 交叉、电平匹配、4G/5G 转发、图传 | 连线题 + 沙盘 |
| 协议与软件 | MAVLink 报文、`mavlink-router`、QGC、参数 | 数据流沙盘 + Mock 终端 |
| 岗位能力 | 飞控算法、嵌入式、链路工程师 | 题库 + AI 模拟面试 |

每个 `KnowledgeNode` 必须挂四件套：`contentMarkdown`（通俗讲解）、`videoUrl`（带时间戳直达）、`quizIds`（3 道题）、`interviewQuestionId`（1 道面试题）。详见 3.2。

### 0.3 在哪学：四层界面

```text
第 0 层  星图首页    —— 全部课程 / 岗位路线的一张技能星图
第 1 层  关卡导航    —— 单条路线内的关卡树（含解锁状态）
第 2 层  单点沉浸    —— 3D 实验室 / 沙盘 / 终端（教学 ↔ 考核双模式切换）
第 3 层  细节浮层    —— 点击部件弹出的信息抽屉（图文 / 视频 / 题目 / 面试题）
```

关键约束：**3D 场景永远不被 UI 压垮**。浮层用抽屉而非整屏弹窗；任意层级都能回到上一级且状态不丢（全局状态由 Zustand 承载）。

五个一级页面：星图首页、关卡导航、3D 实验室、知识库、求职中心。详见 1.2、1.4。

### 0.4 怎么学：学习闭环 + 游戏化

```text
学（讲义 / 视频） → 练（3D 拆解、连线、沙盘推演、Mock 终端）
      → 测（题库、Boss 关） → 复盘（黑匣子回放、错题本）
      ↑__________________________________________|
```

- **游戏化**：XP 经验值、徽章、科技树解锁、Boss 战（综合测验）。
- **复盘是核心差异点**：每次操作写入 `ActionLog`（`WIRE_CONNECT`、参数修改、终端命令），可按时间轴回放 3D 场景 + 终端输出，定位“你在第几步接错了”。
- **疑难解析**：Bug Catcher 模式，给一台“坏掉的无人机”，排查线序错 / 参数错 / 代码错。详见第三章、Sprint 7。

### 0.5 数据从哪来：七段管道

```text
Crawl → Parse → Normalize → Structurize(LLM) → Validate → Review(人工) → Publish
```

- **抓取**：Scrapy 抓静态官方文档（PX4 / ArduPilot / ROS2），Playwright 仅用于必须执行 JS 的论坛；单站并发 ≤ 2、遵守 robots、夜间执行。
- **结构化**：LLM 输出固定 JSON Schema（temp 0.2），一次产出知识点 + 3 题 + 1 面试题。
- **可溯源**：每条必带 `sourceUrl` + `fetchedAt` + `contentHash = sha1(normalized_text)`，用 `node_key` 幂等去重。
- **人工审核状态机**：`PENDING → APPROVED → PUBLISHED`，旁路 `REJECTED` / `MERGED`（合并进已有节点）。
- **双写**：MongoDB 存节点，Milvus `kb_chunks`（1024 维 / HNSW / COSINE）存切片供 RAG。详见第二章。

### 0.6 怎么评判：AI 模拟面试引擎

```text
SESSION_INIT → ASKING → AWAITING_ANSWER → EVALUATING
   → FOLLOW_UP（回到 ASKING） / WRAP_UP → FINISHED
```

- **出题**：按难度 1/2/3/4 配比抽题，排错题至少 1 道，最近 3 次会话去重。
- **检索**：RAG top-8 召回 → rerank 取 top-3 作为评分依据。
- **评分**：`score = 100 × (0.5×knowledge + 0.25×logic + 0.15×expression + 0.10×depth)`。
- **两条安全阀**：跑题 `isOffTopic` 直接封顶 40；检索不到依据标 `low_evidence`，降级为关键词命中率 ×100（封顶 70），不硬编分数。
- **产出**：报告含 `weakNodes` + 推荐路径，弱项回流到星图节点标“待巩固”。详见第四章。

### 0.7 怎么建：7 个 Sprint（每步都有验收）

| Sprint | 交付 | 验收 |
| --- | --- | --- |
| 1 | Vite + React + TS + Tailwind + Router + Zustand；R3F 加载 GLB | 模型 360° 旋转，首屏 < 3s |
| 2 | Raycaster 点击高亮 + 右侧抽屉联动 | 4 个桨各自弹出对应面板 |
| 3 | 五页路由 + 面包屑 | 任意层级可返回，状态不丢 |
| 4 | Mock JSON 驱动全部内容 | 改 JSON 即可加知识点，不改代码 |
| 5 | FastAPI + PG/Mongo 建表 + 爬虫管道 + 审核后台 | 50 条 PX4 文档端到端跑通 |
| 6 | LLM 适配层 + RAG + 面试状态机 + XP/题库 | 完成 5 题面试并产出带溯源报告 |
| 7 | ActionLog 写入 + 回放 + 错题回流 | 可回放一次闯关并定位错误步骤 |

详见第六章。

### 0.8 两个真实风险

1. **Sprint 4 之前都是“空壳”**：3D 与 UI 能跑，但内容量不足会让演示显得空。建议 Sprint 2 结束后先手写 20 个节点（直接用 7Pin / FT232 那套素材），不要等爬虫。
2. **爬虫是最大不确定性**：官方文档结构稳定，论坛页面改版频繁。管道已支持“任一阶段可从上一阶段产物重跑”，但 Sprint 5 验收建议先只跑 PX4 单源，跑通再加源。

### 0.9 尚未锁定的事项

见附录 B，共 4 条：视频能否 iframe 内嵌、是否上语音答题、多来源冲突合并策略、TwinSight X500 无公开 demo 的取舍。

---

## 第一章 系统总体架构与技术选型

系统采用**前后端分离 + 数据管道**的现代化架构，确保 3D 渲染的流畅性与 AI 计算的独立性。

### 1.1 技术栈清单

**前端（Web）**

- 核心框架：React 18 + TypeScript + Vite
- 3D 渲染：Three.js + React Three Fiber (R3F) + @react-three/drei
- 后处理特效：@react-three/postprocessing
- 状态管理：Zustand
- 样式与动画：Tailwind CSS + Framer Motion
- 3D 补间动画：GSAP 或 React Spring
- 终端模拟：Xterm.js
- 路由：React Router

**前端工程初始化（Sprint 1 的首条命令）**

```bash
npm create vite@latest dfsils-web -- --template react-ts
cd dfsils-web
npm i react-router-dom zustand three @react-three/fiber @react-three/drei @react-three/postprocessing
npm i -D tailwindcss postcss autoprefixer
```

> **TypeScript 为强制项**：本系统要在同一份全局状态里同时承载 3D 选中对象、关卡进度、终端会话、面试会话与复盘快照，五类状态相互引用。缺乏类型约束时，Sprint 3 之后的重构会因字段漂移而失控；这是 R38 明确要求 `react-ts` 模板的原因。

**后端（API 服务）**

- 框架：Python 3.11 + FastAPI（推荐 Python，便于对接爬虫与 AI）
- 异步任务：Celery + Redis（爬虫任务、LLM 结构化任务、向量化任务）
- 数据库：
  - `PostgreSQL`：用户、进度、成绩、会话、操作日志等关系型数据
  - `MongoDB`：知识节点、题库、面试题等半结构化数据
  - `Vector DB（Milvus）`：知识片段向量，用于 AI RAG
- 对象存储：OSS/S3，存放原始 HTML 快照、图片、3D 模型

**大模型 API**

- 结构化抽取与 AI 面试：OpenAI GPT-4o / 智谱 GLM-4 / 通义千问 Qwen-Max（通过统一适配层切换）
- 向量化：bge-m3 或 text-embedding-3-small

### 1.2 分层架构

```text
┌─────────────────────────────────────────────────────────┐
│ 表现层（React + R3F）                                    │
│  星图首页 / 关卡导航 / 3D 实验室 / 知识库 / 求职中心       │
└───────────────▲─────────────────────────────────────────┘
                │ REST / SSE
┌───────────────┴─────────────────────────────────────────┐
│ 业务层（FastAPI）                                        │
│  知识服务 / 游戏校验 / 面试引擎 / 复盘日志 / 内容管理      │
└───────▲───────────────────────▲─────────────────────────┘
        │                       │
┌───────┴────────┐   ┌──────────┴─────────────────────────┐
│ 数据层          │   │ 数据管道（离线）                    │
│ PostgreSQL      │   │ Crawl → Parse → LLM → Review       │
│ MongoDB         │   │        → Publish                   │
│ Milvus          │   └────────────────────────────────────┘
│ OSS             │
└─────────────────┘
```

### 1.3 工程目录结构（后端）

```text
backend/
 ├── app/
 │    ├── main.py                 # FastAPI 入口
 │    ├── api/                    # 路由层（knowledge / game / interview / admin）
 │    ├── core/                   # 配置、日志、鉴权、LLM 适配层
 │    ├── models/                 # SQLAlchemy / Mongo 模型
 │    ├── schemas/                # Pydantic 出入参
 │    ├── services/               # 业务逻辑（rag / scoring / quest）
 │    └── workers/                # Celery 任务
 ├── pipeline/                   # 爬虫与清洗管道
 │    ├── spiders/                # Scrapy Spider
 │    ├── parsers/                # HTML → Markdown
 │    ├── structurers/            # LLM 结构化
 │    └── dags/                   # 调度编排
 └── tests/
```

### 1.4 参考项目对标与溯源

本节为 v1.3 新增，来源为导出记录中被正文省略的**思考过程**（R27–R30、R37）。作用有两个：一是固定“为什么这样设计”的外部依据，二是让 Sprint 编码时可以直接回去看原型。

**（一）开源底座候选（R27）**

| 项目 | 类型 | 可借鉴点 | 在本系统中的处置 |
| --- | --- | --- | --- |
| MAVLab | 手机端数字孪生 | MAVLink 通信逻辑的零基础讲法 | **采纳**：`mavlab_drone_v1.glb` 作主模型，配线逻辑作教学素材 |
| TwinSpace | 开源 3D 地理空间 / 数字孪生 | 实时无人机轨迹的可视化方式 | **采纳**：航线沙盘与黑匣子回放的参考实现 |
| XTDrone | 中文仿真教学平台 | 中文教学话术与章节编排 | 参考：仅借鉴内容组织，不引入其仿真依赖 |
| DroneCommander | Blockly + Three.js 编程模拟器 | 代码块 → 3D 反馈的映射方式 | 参考：用于后续“积木编程”扩展 |
| Mavlink3DMap | MAVLink 3D 可视化 | 报文在地面站/飞控之间的空间表达 | 参考：数据流沙盘的粒子流形态 |

**（二）优秀案例与优点映射（R28–R30）**

| 案例 | 关键优点 | 落入本系统的模块 | 链接 |
| --- | --- | --- | --- |
| DroneVerse | 写代码 → 3D 实时反馈 → 数据复盘，形成闭环 | 模拟终端 + 复盘（Sprint 6/7） | Product Hunt 项目页 |
| RflySim3D | 结构认知、虚拟组装、飞控接线，硬件教学标杆 | 3D 解剖室（重点对标） | rflysim.cn |
| TwinSight X500 | 剖视图、爆炸视图、层级选择 | 3D 解剖室的相机与拆解交互 | 仅有学术报告，无公开 demo |
| Psyche Interactive | 3D 场景内点击组件弹出信息，交互式叙事 | 知识点浮层（R37 第四层） | psyche.ssl.berkeley.edu |
| TiTopo | 拖拽组件连线、一键播放数据流 | 逻辑沙盘（Flow Sandbox） | coc2cob.github.io/titopo/ |
| Packet City | 把抽象网络流量实体化为城市车流 | 数据流可视化的表现手法 | Devpost 项目页 |
| threejs-3d-demo-handbook | 单文件脚手架、分步拆解 3D 演示 | Sprint 1 的起步代码组织方式 | GitHub + 在线 Demo |
| PC Anatomy / 创智拆解坊 / Deconstruct | 硬件可拆解、零件即课程节点 | 3D 锚点与知识卡片的一对一结构 | 公开项目页 |

> 结论（R30 原话思路）：本系统不是从零发明，而是把上述案例的**单项优点**各自抽出来，缝合进“解剖—沙盘—终端—闯关”四段式里。这是成本最低、效果最稳的路径。

**（三）四层界面架构的来源（R37）**

`星图首页 → 关卡导航 → 单点沉浸 → 细节浮层` 这一分层不是拍脑袋定的，对应四个参考：

1. **电子教材的多级视觉层次模型** —— 解决“内容量大但不能一次全铺开”的问题，对应第 0/1 层。
2. **虚拟实验室的步骤导航与教学模式** —— 解决“操作类内容必须按步引导”，对应第 2 层的教学/考核双模式切换。
3. **游戏化学习的六角形知识地图与职业匹配** —— 解决“进度可见 + 岗位路线”，对应第 1 层的星图与分支。
4. **RflySim3D 用户手册的信息组织** —— 解决“同一部件在不同深度下展示不同信息”，对应第 3 层浮层。

**（四）明确不照搬的部分**

- 不引入 Unreal Engine / 真实物理仿真（RflySim3D 路线），本系统定位为**免仿真**的交互教学，物理表现靠动画与状态机模拟。
- 不做多人联机与社区 UGC 的一期实现，仅保留接口位（附录 B）。
- 不复刻 Blockly 积木编程，终端模拟先用 Xterm.js + Mock 数据。

---

## 第二章 外部数据采集与清洗方案（爬虫模块·详细设计）

本章为 v1.1 补全内容。目标是把“网上爬权威资料”从想法落成一条**可重复运行、可审核、可追溯**的数据管道。

### 2.1 设计目标与边界

**目标**

1. 自动获取 PX4 / ArduPilot / ROS2 等官方文档与社区问答，形成知识点候选池。
2. 用大模型把非结构化文本转成结构化知识点（含题目与面试题）。
3. 每条数据保留 `sourceUrl` + `fetchedAt` + `contentHash`，做到**可溯源**。
4. 人工审核后方可发布，杜绝错误题目进入学习路径。

**边界（明确不做）**

- 不抓取需登录、付费、验证码保护的页面。
- 不抓取明确禁止爬取的站点（以 `robots.txt` 与站点条款为准）。
- 不做全文转载式展示：知识点以**改写后的通俗解释**入库，原文仅作溯源链接与审核参考。
- 不追求“全量”，按知识图谱缺口驱动抓取（缺什么抓什么）。

### 2.2 数据源清单

| 优先级 | 数据源 | 类型 | 抓取方式 | 频率 | 备注 |
| --- | --- | --- | --- | --- | --- |
| P0 | PX4 User Guide / Dev Guide | 官方文档 | Scrapy（静态） | 每周增量 | 主要知识点来源 |
| P0 | ArduPilot Dev docs | 官方文档 | Scrapy | 每周增量 | 与 PX4 互相补充 |
| P0 | ROS2 官方 Tutorials | 官方文档 | Scrapy | 每月 | 通信/节点相关 |
| P1 | PX4 Discuss / ArduPilot Discuss | 论坛问答 | Playwright（动态） | 每周 | 提取“问题 + 采纳答案” |
| P1 | StackOverflow（tag: mavlink, ros2, px4） | 问答 | API（StackExchange API） | 每周 | 用官方 API，避免抓页面 |
| P2 | 牛客网无人机/机器人面经 | 面试题 | 人工录入为主 | 按需 | 反爬严格，不自动抓 |
| P2 | GitHub 开源飞控题库 | 题库 | GitHub API | 一次性 + 季度 | 注意 License |

> 合规约定：所有抓取任务必须携带可识别 UA、遵守 `Crawl-delay`、单站点并发 ≤ 2，夜间执行。

### 2.3 管道总体流程

```text
[Crawl] 抓取原始页面
   ↓
[Parse] HTML → 正文 Markdown（去导航/广告/页脚）
   ↓
[Normalize] 清洗空白、统一术语、按标题切块
   ↓
[Structurize] LLM 抽取知识点 JSON（含题目/面试题）
   ↓
[Validate] Schema 校验 + 去重 + 质量规则
   ↓
[Review] 人工审核（通过/驳回/修改）
   ↓
[Publish] 写入 MongoDB + 向量化写入 Milvus
```

每个阶段的产物都落盘或入库，任何一个阶段失败都可从上一阶段产物重跑，**不重复抓取**。

### 2.4 采集器设计（Crawl）

**技术选型**

- 静态站点：`Scrapy`（内置限速、重试、去重、管道机制）。
- 动态渲染：`Playwright`（仅对必须执行 JS 的论坛页面，作为 Scrapy 的补充 Spider）。

**关键实现要点**

```python
# pipeline/spiders/base.py（示意）
class BaseDocSpider(scrapy.Spider):
    custom_settings = {
        "ROBOTSTXT_OBEY": True,
        "CONCURRENT_REQUESTS_PER_DOMAIN": 2,
        "DOWNLOAD_DELAY": 1.0,
        "AUTOTHROTTLE_ENABLED": True,
        "RETRY_TIMES": 3,
        "USER_AGENT": "DFSILS-Bot/1.0 (+contact: your@email)",
    }
```

**去重指纹**

- 页面级：`content_hash = sha1(normalized_text)`，写入 `raw_pages` 表，命中即跳过。
- 知识点级：`node_key = sha1(title + category)`，避免同一知识点被多次抽取。

**原始快照**

- 原始 HTML 存 OSS：`raw/{source}/{yyyy}/{mm}/{hash}.html`，保留 180 天，便于审核比对与回溯。

### 2.5 解析与切块（Parse / Normalize）

**解析规则**

1. 只保留 `<article>` / `<main>` 内的正文；移除 `nav / footer / aside / script / style`。
2. 统一转为 Markdown（`markdownify`），保留标题层级、代码块、表格。
3. 术语归一：`PX4`、`MAVLink`、`uXRCE-DDS` 等固定写法，避免同义词导致检索失败。

**切块策略**

| 参数 | 取值 | 说明 |
| --- | --- | --- |
| 切块单位 | H2 / H3 标题 | 保持语义完整 |
| 目标长度 | 800–1500 tokens | 适配 embedding 与 LLM 上下文 |
| 重叠 | 100 tokens | 防止跨块语义断裂 |
| 元数据 | `sourceUrl`、`anchor`、`sectionTitle` | 用于溯源与跳转 |

### 2.6 LLM 结构化（Structurize）

**输出 Schema（严格约束）**

```json
{
  "title": "无刷电机",
  "category": "HARDWARE",
  "difficulty": 2,
  "summary": "将电能转化为机械能的装置，由电调驱动换相。",
  "contentMarkdown": "……通俗解释，300–600 字……",
  "keywords": ["KV值", "换相", "电调", "PWM"],
  "quizzes": [
    {
      "stem": "以下哪个参数代表电机的转速常数？",
      "options": ["KV值", "PWM占空比", "电流", "电感"],
      "answerIndex": 0,
      "explanation": "KV 值表示每伏电压对应的空载转速。"
    }
  ],
  "interviewQuestion": {
    "question": "简述无刷电机换相的基本原理。",
    "rubricKeywords": ["霍尔传感器", "六步换相", "电调", "转子位置"],
    "referenceAnswer": "……"
  },
  "sourceUrl": "https://docs.px4.io/...",
  "sourceAnchor": "#brushless-motor"
}
```

**Prompt 模板（system）**

```text
你是一名无人机领域的技术编辑，负责把官方文档改写为面向零基础学习者的知识点。
要求：
1. 只输出 JSON，不要输出任何解释性文字或代码块围栏。
2. 所有内容必须能由给定原文支撑，禁止编造型号、参数、结论。
3. summary 用一句话说清“它是什么、干什么用”。
4. contentMarkdown 使用比喻解释，避免堆砌术语；首次出现的术语要解释。
5. 生成 3 道单选题：1 道概念题、1 道作用题、1 道易错题，每题 4 个选项且仅 1 个正确。
6. 生成 1 道面试简答题，并给出 4–6 个评分关键词。
7. 若原文信息不足以支撑某字段，该字段填 null，不要猜测。
```

**调用约束**

| 项 | 取值 |
| --- | --- |
| temperature | 0.2 |
| 最大输出 | 2000 tokens |
| 输入原文 | ≤ 3000 tokens（超长先分段，再合并） |
| 重试 | Schema 校验失败重试 2 次，仍失败落入 `failed_structuring` 队列 |
| 并发 | 按 LLM 配额控制在 5–10 QPS |
| 缓存 | `sha1(chunk + promptVersion)` 命中直接复用，避免重复计费 |

**质量规则（自动拦截）**

1. 单选题必须 4 选项、`answerIndex` 在 0–3。
2. 题目与原文的相似度低于阈值（疑似编造）→ 标记 `needs_review`。
3. `contentMarkdown` 长度 < 150 字或 > 1200 字 → 标记异常。
4. 同一 `node_key` 已存在且来源不同 → 进入“合并候选”，人工决定保留哪版。

### 2.7 人工审核（Review）

**审核后台最小功能**

- 列表页：按来源、分类、状态（`PENDING / APPROVED / REJECTED / MERGED`）筛选。
- 详情页：左侧原文（含高亮段落），右侧结构化结果，支持逐字段编辑。
- 一键操作：通过 / 驳回（填原因）/ 合并到已有节点。
- 批量通过：仅对“自动校验全绿 + 相似度达标”的条目开放。

**审核状态机**

```text
PENDING ──approve──▶ APPROVED ──publish──▶ PUBLISHED
   │                     │
   ├──reject──▶ REJECTED │
   └──merge───▶ MERGED ◀─┘
```

### 2.8 入库与向量化（Publish）

**MongoDB 集合**

| 集合 | 用途 | 关键字段 |
| --- | --- | --- |
| `knowledge_nodes` | 知识点 | `_id, title, category, difficulty, contentMarkdown, modelAnchor, videoUrl, quizIds, sourceUrl, contentHash` |
| `quizzes` | 选择题 | `_id, nodeId, stem, options, answerIndex, explanation` |
| `interview_questions` | 面试题 | `_id, nodeId, jobRole, question, rubricKeywords, referenceAnswer, difficulty` |
| `raw_pages` | 抓取快照索引 | `url, contentHash, fetchedAt, ossPath, status` |
| `review_tasks` | 审核队列 | `nodeKey, status, reviewer, reason, updatedAt` |

**Milvus 向量库**

- Collection：`kb_chunks`
- 字段：`id, vector(1024), text, sourceUrl, anchor, nodeId, category, updatedAt`
- 索引：`HNSW`，metric `COSINE`
- 更新策略：知识点发布/修改时同步 upsert；删除时按 `nodeId` 批量删。

**发布幂等**

- 以 `node_key` 为唯一键，`publish` 操作执行 upsert，重复执行不产生脏数据。

### 2.9 调度与运维

**编排**

- 使用 `Prefect` 或 `Airflow` 定义 DAG：`crawl → parse → structurize → validate → enqueue_review`。
- 每日 02:00 跑增量；每周日跑全量校验（死链检查、重复检测）。

**监控指标**

| 指标 | 目标 |
| --- | --- |
| 抓取成功率 | ≥ 95% |
| 结构化 Schema 通过率 | ≥ 90% |
| 人工审核通过率 | ≥ 70% |
| 重复知识点占比 | ≤ 5% |
| 单条知识点平均成本 | ≤ ¥0.05 |

**告警**

- 连续 3 次任务失败、单站点 403/429 激增、LLM 调用错误率 > 10% → 企业微信/邮件告警。

### 2.10 反爬与稳定性

1. UA 池 + 随机 `DOWNLOAD_DELAY`（1–2s），遵守 `robots.txt`。
2. 论坛类优先走官方 API，其次 Playwright 渲染，最后才考虑页面抓取。
3. 所有请求带超时与重试；403/429 自动进入冷却队列，冷却 24h 后重试。
4. 原始页面缓存到 OSS，重跑解析不重复请求源站。

### 2.11 与知识图谱的对接

抓取产出的 `KnowledgeNode` 必须能挂到 3D 模型或沙盘节点上，因此：

- `category` 与 `modelAnchor` 由**人工在审核时指定**（LLM 只负责内容，不负责坐标）。
- 未匹配到 3D 部件的节点（如纯协议概念），`modelAnchor` 留空，仅在知识库与沙盘中呈现。
- 每个节点发布后，自动写入其关联的 `quizIds` 与 `interviewQuestion`，供前端“讲义 / 视频 / 题目 / 面试真题”四个标签页直接读取。

---

## 第三章 数据库与数据结构设计（ER 模型）

为支撑 3D 模型与知识点的精准联动，底层数据结构需严格定义。

### 3.1 核心实体关系

```text
Course（课程路线）
  └─ 1:N Level（关卡）
        └─ N:M KnowledgeNode（知识点）
              ├─ 1:N Quiz（选择题）
              ├─ 1:N InterviewQuestion（面试题）
              └─ 1:N KnowledgeChunk（向量片段）

User（用户）
  ├─ 1:N Progress（进度）
  ├─ 1:N ActionLog（复盘记录）
  └─ 1:N InterviewSession（模拟面试会话）
```

### 3.2 核心数据字典

**KnowledgeNode（知识点 / 部件字典）**

```json
{
  "id": "motor_01",
  "title": "无刷电机",
  "category": "HARDWARE",
  "difficulty": 2,
  "modelAnchor": { "x": 1.2, "y": 0.5, "z": 1.0 },
  "contentMarkdown": "将电能转化为机械能……",
  "videoUrl": "https://bilibili.com/xxx?t=84",
  "quizIds": ["q_101", "q_102"],
  "interviewQuestionId": "iq_201",
  "sourceUrl": "https://docs.px4.io/...",
  "contentHash": "9f2c...",
  "updatedAt": "2026-10-24T10:00:00Z"
}
```

**ActionLog（黑匣子复盘记录）**

```json
{
  "id": "log_998",
  "userId": "u_001",
  "sessionId": "s_20261024",
  "timestamp": "2026-10-24T10:05:00Z",
  "actionType": "WIRE_CONNECT",
  "payload": { "start": "telem2_tx", "end": "ftdi_rx", "result": "SUCCESS" }
}
```

**InterviewSession（面试会话）**

```json
{
  "id": "is_001",
  "userId": "u_001",
  "jobRole": "FLIGHT_CONTROL_ENGINEER",
  "status": "IN_PROGRESS",
  "questionIds": ["iq_201", "iq_202", "iq_203", "iq_204", "iq_205"],
  "turnIndex": 2,
  "turns": [
    {
      "questionId": "iq_201",
      "question": "简述无刷电机换相原理。",
      "answer": "依靠霍尔传感器检测转子位置……",
      "score": 82,
      "dimensions": { "knowledge": 0.9, "logic": 0.8, "expression": 0.75, "depth": 0.8 },
      "followUp": "PWM 频率对换相有何影响？"
    }
  ],
  "totalScore": 0,
  "createdAt": "2026-10-24T10:00:00Z"
}
```

### 3.3 索引与约束

| 表/集合 | 索引 | 说明 |
| --- | --- | --- |
| `knowledge_nodes` | `node_key` unique | 发布幂等 |
| `knowledge_nodes` | `category + difficulty` | 关卡筛选 |
| `quizzes` | `nodeId` | 按知识点取题 |
| `interview_questions` | `jobRole + difficulty` | 面试抽题 |
| `action_logs` | `sessionId + timestamp` | 时间轴回放 |
| `interview_sessions` | `userId + createdAt` | 历史记录 |

---

## 第四章 AI 模拟面试引擎详细设计

本章为 v1.1 补全内容。目标是让“AI 面试官”做到：**出题有依据、追问有逻辑、评分可解释、结论不幻觉**。

### 4.1 设计目标与非目标

**目标**

1. 按岗位与学习进度抽题，覆盖不同能力维度。
2. 多轮对话，能针对回答缺失点追问（最多 2 层）。
3. 给出分维度评分 + 可解释反馈（引用标准答案要点）。
4. 报告可落库，支持历史对比与错题回流。

**非目标**

- 不做语音实时对话（首版只做文本输入；语音可作为后续独立模块）。
- 不做真人面试官替代品的宣传承诺，评分仅供学习参考。
- 不评测“软技能/性格”，只评测技术知识、逻辑、表达、深度。

### 4.2 会话状态机

```text
IDLE
  └─start─▶ SESSION_INIT（选岗位、抽题、建会话）
                └─▶ ASKING（抛出第 N 题）
                       └─▶ AWAITING_ANSWER（等待用户输入）
                              └─▶ EVALUATING（检索 + 评分）
                                     ├─ 需要追问 ─▶ FOLLOW_UP ─▶ AWAITING_ANSWER
                                     ├─ 还有下一题 ─▶ ASKING
                                     └─ 题目答完 ─▶ WRAP_UP（生成报告）─▶ FINISHED
```

**状态约束**

- `FOLLOW_UP` 总次数 ≤ 2 × 题目数，且单题追问 ≤ 2 次。
- `AWAITING_ANSWER` 超时 10 分钟 → 自动跳过该题，标记 `SKIPPED`。
- 任意状态可被 `ABORT` 中断，已答题目仍计入报告。

### 4.3 题库模型

**InterviewQuestion**

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | String | 主键 |
| `nodeId` | String | 关联知识点 |
| `jobRole` | Enum | `FLIGHT_CONTROL` / `HARDWARE_ASSEMBLY` / `COMMUNICATION` / `ROS_ALGO` / `AFTER_SALES` |
| `dimension` | Enum | `KNOWLEDGE` / `TROUBLESHOOTING` / `DESIGN` |
| `difficulty` | Int(1–5) | 难度 |
| `question` | Text | 题干 |
| `rubricKeywords` | Array | 评分关键词（必须覆盖的点） |
| `referenceAnswer` | Text | 参考答案 |
| `followUpSeeds` | Array | 预置追问（缺失关键词时选用） |

### 4.4 出题策略

**抽题约束**

1. 题量：5 题（可配置为 3 / 5 / 8）。
2. 难度分布：1 题易（1–2）、2 题中（3）、1 题难（4）、1 题综合（5，故障排查类）。
3. 维度覆盖：至少 1 道 `TROUBLESHOOTING`。
4. 进度约束：优先抽取用户已学章节内的题；未学题目占比 ≤ 20%。
5. 重复控制：最近 3 次会话出现过的题不再抽（基于 `InterviewSession.questionIds`）。

**伪代码**

```python
def pick_questions(user, job_role, count=5):
    pool = load_questions(job_role)
    pool = exclude_recent(pool, user.recent_sessions, n=3)
    pool = prefer_learned(pool, user.progress)
    selected = []
    for difficulty, k in [(1, 1), (2, 2), (3, 1), (4, 1)][:count]:
        selected += sample(pool, difficulty, k)
    ensure_dimension(selected, "TROUBLESHOOTING", pool)
    return selected[:count]
```

### 4.5 RAG 检索流程

**目的**：让评分与追问都基于权威文档，而不是模型自由发挥。

```text
用户回答
  ├─ 构造检索 query：题目 + rubricKeywords + 回答摘要
  ├─ 向量检索 top-8（kb_chunks）
  ├─ Rerank（bge-reranker）取 top-3
  └─ 将 3 段原文片段注入评分 Prompt（附 sourceUrl）
```

**规则**

- 检索命中分数 < 阈值（如 0.45）→ 标记 `low_evidence`，评分时降低置信度并提示“本题依据不足”。
- 注入片段总长度 ≤ 1500 tokens，超出按分数截断。
- 所有引用片段必须在报告中带 `sourceUrl`，便于溯源。

### 4.6 Prompt 设计

**面试官人设（system）**

```text
你是某无人机公司的资深技术面试官，正在面试【{jobRole}】岗位候选人。
要求：
1. 语气专业、简洁，一次只问一个问题。
2. 不透露参考答案，不直接给出结论。
3. 若候选人回答缺少关键点，可追问一次，追问要具体、可回答。
4. 不使用夸张评价，不承诺录用结果。
5. 全程使用中文。
```

**评分 Prompt（user）模板**

```text
【题目】{question}
【评分关键词】{rubricKeywords}
【参考答案】{referenceAnswer}
【权威文档片段】
{retrieved_chunks}

【候选人回答】
{answer}

请按以下 JSON 输出，不要输出多余文字：
{
  "keywordHits": ["霍尔传感器", "六步换相"],
  "keywordMisses": ["转子位置检测"],
  "knowledge": 0.0-1.0,
  "logic": 0.0-1.0,
  "expression": 0.0-1.0,
  "depth": 0.0-1.0,
  "isOffTopic": true/false,
  "followUp": "若需追问则给出一句追问，否则为 null",
  "feedback": "两句以内的具体反馈，指出缺失点"
}
```

**约束**

- `temperature = 0.3`，`response_format = json_object`。
- 输出字段缺失或数值越界 → 走规则评分兜底（见 4.11）。
- Prompt 带版本号（`scoringPromptVersion`），写入会话，便于 A/B 对比。

### 4.7 评分模型

**维度权重（可配置）**

| 维度 | 权重 | 说明 |
| --- | --- | --- |
| 知识准确（knowledge） | 0.50 | 是否覆盖 rubricKeywords，且无事实错误 |
| 逻辑结构（logic） | 0.25 | 是否有清晰的因果/步骤 |
| 表达清晰（expression） | 0.15 | 是否简洁、术语使用正确 |
| 深度（depth） | 0.10 | 是否触及原理层（超出关键词） |

**单题得分**

```text
score = 100 × Σ(weight_i × dimension_i)
若 isOffTopic = true，score = min(score, 40)
若 low_evidence = true，score 记录但报告标注“置信度低”
```

**总分**

```text
totalScore = 各题 score 的加权平均（难题权重 ×1.2，易题 ×0.8）
等级：≥85 优秀 / 70–84 良好 / 60–69 合格 / <60 待提升
```

**可解释性要求**

报告必须包含：命中关键词、缺失关键词、每题反馈、引用文档链接。禁止只给一个分数。

### 4.8 追问策略

| 触发条件 | 动作 |
| --- | --- |
| `keywordMisses` 中存在高权重项（如“霍尔传感器”） | 从 `followUpSeeds` 选对应追问 |
| `isOffTopic = true` | 先澄清题意，再请重答（计 1 次追问） |
| 回答过短（< 30 字）且得分 < 60 | 追问“能否展开说明步骤” |
| 已追问 2 次 | 不再追问，直接进入下一题 |

### 4.9 报告结构

```json
{
  "sessionId": "is_001",
  "jobRole": "FLIGHT_CONTROL",
  "totalScore": 76,
  "grade": "良好",
  "dimensions": {
    "knowledge": 0.78,
    "logic": 0.72,
    "expression": 0.80,
    "depth": 0.65
  },
  "perQuestion": [
    {
      "question": "简述无刷电机换相原理。",
      "score": 82,
      "hits": ["霍尔传感器", "六步换相"],
      "misses": ["反电动势"],
      "feedback": "换相流程描述正确，但未提及反电动势检测。",
      "sources": ["https://docs.px4.io/..."]
    }
  ],
  "weakNodes": ["motor_01", "esc_02"],
  "recommendations": [
    "复习「无刷电机」知识点的换相章节",
    "完成 3 道相关随堂题"
  ]
}
```

**回流机制**

- `weakNodes` 自动写入用户错题本，并在星图对应节点上加“待巩固”标记。
- `recommendations` 直接生成跳转链接（知识点 / 题目 / 视频时间戳）。

### 4.10 接口设计（面试相关）

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| POST | `/api/ai/interview/start` | 创建会话并返回第一题 |
| POST | `/api/ai/interview/answer` | 提交回答，返回评分/追问/下一题 |
| POST | `/api/ai/interview/finish` | 提前结束并生成报告 |
| GET | `/api/ai/interview/{sessionId}` | 查询会话与报告 |
| GET | `/api/ai/interview/history` | 历史面试列表 |

**示例：start**

```json
// 请求
{ "jobRole": "FLIGHT_CONTROL", "count": 5 }
// 响应
{
  "sessionId": "is_001",
  "question": { "id": "iq_201", "text": "简述无刷电机换相原理。", "difficulty": 3 },
  "progress": { "index": 1, "total": 5 }
}
```

**示例：answer**

```json
// 请求
{ "sessionId": "is_001", "answer": "依靠霍尔传感器检测转子位置，电调按六步换相……" }
// 响应
{
  "evaluation": { "score": 82, "hits": ["霍尔传感器"], "misses": ["反电动势"], "feedback": "……" },
  "followUp": "PWM 频率变化会影响换相吗？",
  "nextQuestion": null,
  "progress": { "index": 1, "total": 5 }
}
```

### 4.11 降级与容错

| 故障 | 降级策略 |
| --- | --- |
| LLM 超时 / 5xx | 重试 1 次；仍失败则用规则评分（关键词命中率 × 100，封顶 70） |
| 输出非 JSON | 用正则提取字段；失败则走规则评分 |
| RAG 无命中 | 仅用 rubricKeywords 评分，报告标注“依据不足” |
| 题库无匹配岗位 | 回退到通用题池，并提示“该岗位题目建设中” |
| 用户长时间未答 | 10 分钟后标记 `SKIPPED`，进入下一题 |

### 4.12 成本与性能

| 项 | 目标 |
| --- | --- |
| 单次面试 LLM 调用 | ≤ 12 次（5 题 × (评分 + 追问) + 报告） |
| 单次面试 token 预算 | ≤ 25k |
| 首题响应 | < 1.5s |
| 评分响应 | < 4s（可先流式返回“评估中”） |
| 报告生成 | < 8s |
| 缓存 | 相同 `questionId + answerHash` 30 天内复用评分 |

### 4.13 评测与调优

1. 建立 **20 道金标题**：由人工按同一评分标准打分（0–100）。
2. 每周抽样 50 次会话，比较模型分与人工分，目标 `MAE ≤ 8`。
3. 追踪 `keywordMisses` 分布，反哺题库 `rubricKeywords` 的完善。
4. Prompt 版本 A/B：`scoringPromptVersion` 写入会话，按版本统计平均分与人工一致率。

---

## 第五章 核心接口设计（API 规范）

前后端通信采用 RESTful API，数据格式 JSON；面试对话可用 SSE 流式返回。

### 5.1 知识服务

**GET `/api/knowledge/{id}`**

```json
{
  "id": "motor_01",
  "title": "无刷电机",
  "category": "HARDWARE",
  "content": "……",
  "videoUrl": "https://bilibili.com/xxx",
  "quizList": [{ "id": "q_101", "stem": "……", "options": ["A", "B", "C", "D"] }],
  "interview": { "id": "iq_201", "question": "简述无刷电机换相原理。" },
  "sources": ["https://docs.px4.io/..."]
}
```

**GET `/api/knowledge/search?q=uXRCE-DDS`** → 返回节点摘要列表（含高亮片段）。

### 5.2 游戏校验

**POST `/api/game/validate-wiring`**

```json
// 请求
{ "startPort": "telem2_tx", "endPort": "ftdi_rx" }
// 响应
{ "isCorrect": true, "feedback": "接线正确！数据流已打通。", "xp": 10 }
```

### 5.3 复盘

**POST `/api/logs/action`** → 写入行为日志。

**GET `/api/logs/timeline?sessionId=s_20261024`** → 返回时间轴数组（`actionType, payload, timestamp`）。

### 5.4 统一错误码

| HTTP | code | 含义 |
| --- | --- | --- |
| 400 | `INVALID_PARAM` | 参数缺失或非法 |
| 401 | `UNAUTHORIZED` | 未登录 / token 失效 |
| 404 | `NOT_FOUND` | 资源不存在 |
| 409 | `SESSION_CONFLICT` | 会话已结束或状态不允许该操作 |
| 429 | `RATE_LIMITED` | 调用过于频繁（面试接口按用户限流） |
| 500 | `LLM_UNAVAILABLE` | 模型服务不可用（已降级时返回 200 + `degraded: true`） |

---

## 第六章 研发阶段规划（Roadmap）

严格按照“瀑布定架构 + 敏捷分迭代”的方式推进。

### Sprint 1（基础骨架）
- Vite + React + TS + Tailwind + Router + Zustand 工程初始化。
- R3F 加载 MAVLab `mavlab_drone_v1.glb`，实现旋转/缩放。
- 验收：模型可在浏览器 360° 旋转，首屏 < 3s。

### Sprint 2（3D 核心交互）
- Raycaster 射线检测，点击部件高亮。
- 右侧信息抽屉联动 Zustand 状态。
- 验收：点击 4 个螺旋桨各自弹出对应面板。

### Sprint 3（UI 与多级路由）
- 侧边栏 + 星图首页 / 关卡导航 / 实验室 / 知识库 / 求职中心五页路由。
- 面包屑与返回路径。
- 验收：任意层级可回到上一级，状态不丢失。

### Sprint 4（数据联动）
- 本地 Mock JSON（按第三章 Schema）驱动点击 → 图文 / 视频外链 / 题目。
- 验收：改 JSON 即可新增知识点，无需改代码。

### Sprint 5（后端与爬虫）
- FastAPI 骨架 + PostgreSQL + MongoDB 建表。
- 爬虫管道：Crawl → Parse → Structurize → Validate（第二章 2.3–2.6）。
- 审核后台最小版（第二章 2.7）。
- 验收：跑通 50 条 PX4 文档 → 结构化 → 审核 → 发布 → 前端可读。

### Sprint 6（AI 与考核）
- 接入 LLM 适配层与 RAG（第四章 4.5）。
- 面试会话状态机 + 评分 + 追问 + 报告（第四章 4.2–4.9）。
- XP 经验值、题库作答、关卡解锁。
- 验收：完成一次 5 题面试，产出含溯源链接的报告。

### Sprint 7（复盘系统）
- 黑匣子 ActionLog 写入与时间轴回放。
- 错题本与 `weakNodes` 回流、星图节点“待巩固”标记。
- 验收：可回放一次完整闯关操作，并定位错误步骤。

---

## 附录 A 术语表

| 术语 | 说明 |
| --- | --- |
| R3F | React Three Fiber，用 React 组件方式写 Three.js |
| RAG | 检索增强生成，先检索权威片段再让模型作答/评分 |
| rubricKeywords | 评分关键词，用于判定回答覆盖度 |
| 低置信度（low_evidence） | RAG 未检索到足够依据时的标注 |
| node_key | 知识点唯一键，用于发布幂等与去重 |
| ActionLog | 黑匣子记录，支撑复盘与时间轴回放 |

## 附录 B 待决事项

1. 视频外链是否允许 iframe 内嵌（涉及站点版权与防盗链），需在 Sprint 4 前确认，默认采用“新窗口跳转 + 时间戳”。
2. 面试是否引入语音输入（浏览器 Web Speech API），建议 Sprint 8 之后评估。
3. 知识库多来源冲突的合并策略（保留最新 / 保留官方 / 人工裁决），当前默认人工裁决。
4. **四层界面架构**的参考来源已在 1.4 记录；其中 TwinSight X500 只有学术报告、**无公开 demo**，需在 Sprint 2 前确认是按论文图示复刻交互，还是只借“剖视/爆炸视图”概念。默认取后者。

## 附录 B-1 社区与联机一期设计（已实施）

> 本附录补充原“一期不做联机与 UGC、仅留接口位”的决策变更：按确认口径，社区发布采用“先审后发”，联机形态为“实时房间对战”，身份沿用现有用户体系 + 轻量令牌，不新增外部账号体系。

### B-1.1 范围与边界

| 项目 | 一期结论 |
| --- | --- |
| 联机形态 | 实时房间对战：房主选题、服务端权威计时与判分 |
| 房间容量 | 单房间最多 8 人 |
| 题目来源 | 已发布社区题为主，可按需混入内置题库（`MIXED`） |
| 身份方案 | 设备密钥认领 + HMAC 无状态令牌，不引入第三方登录 |
| 内容治理 | 先审后发；举报达阈值自动下架待复核 |
| 房内聊天 | 不做（仅对局消息） |
| 部署约束 | 房间状态在进程内，一期仅支持单 worker |

### B-1.2 身份与鉴权

- **认领**：`POST /api/auth/claim` 首次认领用户名并下发 `device_key`（高熵随机串，服务端只存 SHA-256），同一账号只能认领一次。
- **换令牌**：`POST /api/auth/token` 用 `user_id + device_key` 换取新令牌；`GET /api/auth/me` 查询当前身份与凭证状态。
- **令牌**：`base64url(payload).base64url(HMAC-SHA256)`，载荷含 `sub / role / iat / exp`；默认有效期由 `AUTH_TOKEN_TTL_HOURS` 控制（默认 72 小时），签名密钥由 `AUTH_SECRET` 提供，生产必须覆盖。
- **管理员**：`ADMIN_USERNAMES`（逗号分隔）命中的用户名，在认领/换令牌/请求校验时自动写回 `role=ADMIN`，无需手工改库。
- **请求头**：REST 使用 `Authorization: Bearer <token>`；WebSocket 使用查询参数 `?token=<token>`（浏览器 WS 无法自定义请求头）。

### B-1.3 数据模型（新增表）

| 表 | 作用 | 关键字段 |
| --- | --- | --- |
| `community_entries` | 社区题目主体 | `status`（PENDING/PUBLISHED/REJECTED/REMOVED）、`answer_index`、`options`(JSON)、`play_count/correct_count/like_count` |
| `community_attempts` | 作答流水 | `entry_id + user_id`、`selected_index`、`correct`、`xp_awarded` |
| `community_reports` | 举报记录 | 唯一约束 `(entry_id, reporter_id)`、`status`（OPEN/DISMISSED/RESOLVED） |
| `community_likes` | 点赞 | 复合主键 `(entry_id, user_id)` 天然去重 |
| `room_matches` | 房间对局主体 | `host_id`、`status`（WAITING/PLAYING/FINISHED）、`questions/answers`(JSON)、`current_index`、`seconds_per_question` |
| `room_participants` | 对局参与者成绩 | 复合主键 `(match_id, user_id)`、`score/correct_count/total_ms` |

### B-1.4 社区规则

- **状态机**：`PENDING → PUBLISHED / REJECTED / REMOVED`；已发布内容再次编辑会回到 `PENDING` 重新审核；已下架内容不可编辑、不可再审核。
- **可见性**：公开列表与详情只返回 `PUBLISHED`；公开视图不包含 `answer_index` 与解析，避免前端直接拿答案。
- **审核**：管理员按 `PENDING` 队列审核，`approve` 写入 `published_at`，`reject` 记录驳回原因。
- **作答与 XP**：首次答对该题且不是作者本人时 +10 XP；重复答对不再加分（`already_credited`）；作者自答不计 XP、不计排行榜。
- **举报**：仅可举报已发布且非自己的条目；同一用户对同一条目只能举报一次；同一题目 `OPEN` 举报达到 3 条即自动置为 `REMOVED`，等待管理员复核。
- **排行**：按社区题答对数量降序，同分按用户名升序；榜单不统计作者自答。

### B-1.5 社区接口

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| POST | `/api/community/entries` | 登录 | 发布题目，落库为 `PENDING` |
| GET | `/api/community/entries` | 公开 | 已发布列表，支持 `category / difficulty / limit / offset` |
| GET | `/api/community/entries/mine` | 登录 | 我的发布，可按 `status` 过滤 |
| GET | `/api/community/entries/{id}` | 公开 | 条目详情（待审内容仅作者与管理员可见） |
| PUT | `/api/community/entries/{id}` | 作者/管理员 | 编辑后回到 `PENDING` |
| DELETE | `/api/community/entries/{id}` | 作者/管理员 | 作者主动下架（`REMOVED`） |
| POST | `/api/community/entries/{id}/play` | 登录 | 作答，返回正误、解析与本次 XP |
| POST | `/api/community/entries/{id}/like` | 登录 | 点赞/取消点赞 |
| POST | `/api/community/entries/{id}/reports` | 登录 | 举报条目 |
| GET | `/api/community/review/queue` | 管理员 | 待审队列 |
| POST | `/api/community/review/{id}` | 管理员 | 审核：`approve / reject` |
| GET | `/api/community/reports` | 管理员 | 待处理举报列表 |
| POST | `/api/community/reports/{id}/action` | 管理员 | 处理举报：`dismiss / remove` |
| GET | `/api/community/leaderboard` | 公开 | 社区答题排行榜 |

### B-1.6 房间接口与实时协议

REST：

| 方法 | 路径 | 权限 | 说明 |
| --- | --- | --- | --- |
| POST | `/api/rooms` | 登录 | 建房，参数 `entry_ids`（≤10）、`include_builtin`、`question_count`（1–10，默认 5）、`seconds_per_question`（3–120，默认 20） |
| GET | `/api/rooms/{id}` | 公开 | 房间快照（含参与者与实时排名） |
| POST | `/api/rooms/{id}/join` | 登录 | 加入房间；满员 409、已开局 409 |
| POST | `/api/rooms/{id}/start` | 房主 | 开局，`current_index` 置 0 |

WebSocket：`/api/rooms/{id}/ws?token=<token>`

| 方向 | `type` | 载荷要点 |
| --- | --- | --- |
| 客户端 → 服务端 | `answer` | `selected_index` |
| 客户端 → 服务端 | `ping` | 服务端回 `pong` |
| 服务端 → 客户端 | `state` | 房间快照：状态、当前题号、`remaining_ms`、参与者分数与 `connected`、排名 |
| 服务端 → 客户端 | `question` | 当前题目（不含答案）：题面、选项、来源、剩余毫秒 |
| 服务端 → 客户端 | `answer_result` | 仅回本人：正误、`answer_index`、`gain`、累计分 |
| 服务端 → 客户端 | `finished` | 结算后的房间快照与最终排名 |
| 服务端 → 客户端 | `error` | 业务错误说明（如未开局、重复作答、超时） |

- **计时与推进**：服务端用单调时钟记录本题开始与截止时间；到点或所有在线成员均已作答即推进下一题，最后一题结束触发结算。
- **重连恢复**：断线重连后服务端立即推送当前 `state`，若在对局中再补推当前 `question`，分数与题号不丢失。
- **房主移交**：房主连续离线超过 30 秒，自动移交给最早加入的在线成员（无在线成员则在其余成员中选），并同步写回数据库。
- **计分**：答对得 `100 + 剩余整秒 × 2`；答错得 0 分；累计 `total_ms` 用于同分排序（用时短者靠前）。
- **结算 XP**：至少作答过一题的参与者 +5 XP；第一名且最高分大于 0 再 +15 XP；结算只落库一次（幂等）。

### B-1.7 频控与错误码

| 动作 | 维度 | 阈值 | 超限 |
| --- | --- | --- | --- |
| 发布社区题 | 用户 | 5 次 / 天 | 429 |
| 社区作答 | 用户 | 60 次 / 分钟 | 429 |
| 举报 | 用户 | 10 次 / 天 | 429 |
| 建房 | 用户 | 10 次 / 小时 | 429 |

频控为进程内固定窗口计数，单 worker 下有效；扩到多 worker 时需替换为 Redis 等共享存储。

WebSocket 拒绝时先接受连接再下发 `{"type":"error"}` 并关闭，关闭码：

| 关闭码 | 含义 |
| --- | --- |
| 4401 | 缺少令牌 / 令牌无效或过期 / 用户不存在 |
| 4403 | 对局已开始无法加入 / 房间已满 |
| 4404 | 房间不存在或已失效 |
| 4409 | 对局已结束 |

### B-1.8 已知限制

1. 房间状态与频控计数均在进程内，一期只支持单 worker，重启后未结算房间不可恢复。
2. 无房内聊天、观战与匹配大厅；加入依赖房号或邀请链接。
3. 房间题目在开局前固化，开局后不支持换题。
4. 社区内容仅支持单选客观题，暂不支持多选、图片题。

### B-1.9 验证

后端全量测试通过（`python -m pytest -q`，216 项），覆盖：令牌签发/过期/篡改、管理员权限、发布审核状态机、首次答对幂等 XP、举报自动下架、建房/加入/实时作答/超时/重连/房主移交/结算，以及四类频控超限。

## 附录 C 需求溯源（41 轮原始对话 → 文档章节）

> 核验基准：`deepseek_share_41.md`，共 **82 条消息 / 41 轮**，2,668 行，正文 89,271 字符。
> 阅读方式：按 `=== ROUND N - USER ===` 逐轮对齐，每轮均确认用户诉求与助手结论，再映射到本文档对应章节。

| 轮次 | 用户诉求 | 结论落点 |
| --- | --- | --- |
| 1 | 现有无人机用电台/WiFi 通信，如何选链路 | 背景；数传/WiFi/4G/LoRa 对比（教学内容第 1 章素材） |
| 2 | 4/5G 硬件成本 | 硬件成本区间与隐性成本（教学内容素材） |
| 3 | 低成本 DIY | 极简数传 / 伴侣电脑两条路线（教学内容素材） |
| 4 | 百元级：DTU vs 闲置安卓机 | Air780E 与 SIM7600 的电平陷阱、FT311D（教学内容素材） |
| 5 | 华为 Mate 30 能否用 | 支持 OTG/AOA，可省掉 FT311D（教学内容素材） |
| 6 | 自研地面站如何接入 4G/5G | Tailscale 虚拟组网 + `mavlink-router` → UDP 14550；OUTB 网关（1.2 数据层） |
| 7 | 手机插卡 + 电脑控制 | 手机作纯转发节点、电脑跑地面站（1.2） |
| 8 | 能控制多远 | 距离取决于基站覆盖；法规 500m/120m 限制（教学内容素材） |
| 9 | 规划实际实现方案 | 三层架构、转发 App 选型、延迟/切换/带宽预案（1.2） |
| 10 | 普通线/HDMI 线能否用 | 必须 Type-C OTG 数据线（教学内容素材） |
| 11 | FT232RL 模块怎么接 | TX/RX 交叉、3.3V 电平、GND 共地（教学内容素材） |
| 12 | 识别 CUAV 飞控与 RTK | 硬件认知（3D 解剖室的首批知识点） |
| 13 | TELEM2 引脚定义（6Pin） | 接口认知（3.2 知识点素材） |
| 14 | CUAV 实为 7Pin | 修正引脚认知（3.2） |
| 15 | 7Pin 微距确认 | Pin1 最左为 5V，接线时悬空（3.2、4.4 评分点） |
| 16 | 初版学习系统如何优化 | 定位从“工程师备忘录”改为“0 基础互动教科书”（全文定位） |
| 17 | 不接仿真，做 0 基础系统性学习 | 免仿真、Mock 终端替代真实环境（1.1、2.6） |
| 18 | 软件+硬件+数据流可视化 | 四大模块雏形：解剖室/沙盘/终端/关卡（1.2、3.1） |
| 19 | iPhone LiDAR 扫描可行性 | Polycam/Scaniverse 路线（素材方案） |
| 20 | 应选哪种扫描模式 | `LiDAR Advanced` 模式（素材方案） |
| 21 | 6 张多角度照片的使用 | 可作 Photos 建模或知识点实物图（3.3 素材清单） |
| 22 | 找不到 Photos 模式 | 扫描历史界面辨析（操作说明） |
| 23 | 模式菜单消失 | 已进入拍摄界面，模式菜单被隐藏（操作说明） |
| 24 | 扫描结果不可用 | 红色模块融化、机臂残肢、地板污染 → 放弃自扫（决策：改用开源模型） |
| 25 | 有无可直接下载的开源模型 | 选定 MAVLab `mavlab_drone_v1.glb`（0.499MB、96 节点、`Prop_FL` 独立）（Sprint 1、Sprint 2） |
| 26 | 定开源模型后规划详细开发 | 四大模块拆解 + 四周路线图（第六章 Sprint 1–4） |
| 27 | 找现成开源项目 | 底座选型：TwinSpace + MAVLab，参考 DroneCommander（1.1、1.4） |
| 28 | 找优秀同类学习网站 | DroneVerse / RflySim3D / Psyche / TwinSight X500 / Packet City / TiTopo / threejs-3d-demo-handbook（1.4 交互设计依据） |
| 29 | 给出网址 | 上述案例的可访问链接（1.4） |
| 30 | 总结优点并标注来源 | 优点→模块一对一映射与溯源链接（1.4） |
| 31 | 要效果最好的技术栈 | 技术栈定稿：React + R3F + drei + postprocessing + GSAP/React Spring + Tailwind + Zustand（1.1） |
| 32 | 除模型外还要是完整学习系统 | 系统级模块架构图、Zustand store、HUD 布局、六阶段推进（1.2、3.3） |
| 33 | 先设计整体与细节 | User Journey、深色科技风规范、四大模块细节、状态字典、素材清单（1.2、1.3） |
| 34 | 要游戏化闯关 + 完整学练测复盘 | XP/成就/Boss 战、Know-Do-Review-Test 闭环、ActionLog 黑匣子；MVP 用点击连线（第三章、Sprint 7） |
| 35 | 还有很多功能要规划 | 六大进阶模块：AI 导师、飞行黑匣子、PID 调参、航线沙盘、WebUSB、社区 UGC（第四章 4.13、附录 B） |
| 36 | 知识库+考试题+岗位面试题+视频直达 | 知识图谱数字卡片（3D 锚点/讲义/视频/题库/面试）（3.2、4.3） |
| 37 | 要多级界面并参考优秀案例 | 四层界面架构（星图→关卡→沉浸→浮层）+ 教学/考核双模式（1.2、1.4） |
| 38 | 按软件工程方法开始第一步 | 工程初始化方案（被第 39 轮纠正，仅保留技术栈与目录结论）（1.1、1.3） |
| 39 | 要走软件工程理论：可行性/详细设计/瀑布模型 | 瀑布四阶段（可行性、SRS、HLD、LLD）、JSON 数据字典、状态机、UML 类图（全文结构） |
| 40 | 爬权威数据 + 补 AI 面试设计 + 要超级详细文档 | 第二章、第四章的 v1.1 补全；第五章接口；第六章 Sprint 1–6 |
| 41 | 输出 md 文档 | 本文档 v1.0 主体 + Sprint 7（复盘系统） |

**核验结论**

1. 第 1–15 轮属于**真实硬件与链路实践**，全部转化为教学内容素材（第一章理论课与第二章接线课），而非丢弃。
2. 第 16–25 轮完成**产品定位**与**素材方案**的两次转向：放弃自扫模型 → 采用开源 GLB。
3. 第 26–37 轮是**产品设计主体**（模块、技术栈、游戏化、知识图谱、四层界面），对应第一、三、四章与第六章。
4. 第 38–41 轮是**工程化与交付**：第 38 轮被第 39 轮明确纠正为“先文档后编码”，因此本文档顺序为“设计在前、Sprint 编码在后”。
5. 41 轮中无遗漏轮次；第 38 轮的编码指令已按第 39 轮的用户纠正**降级为参考**，不作为执行依据。

## 附录 D 补充确认项

1. 第 1–15 轮的硬件实践内容是否单独成册（《链路与接线实操手册》），还是并入本系统的第一、二章？当前默认并入。
2. 第 25 轮选定的 MAVLab GLB 需在 Sprint 1 前完成 License 复核与本地缓存。

---

*文档结束 — 对应 v1.4，41 轮正文与 41 段思考过程均已核对，可进入 Sprint 1 编码。*
