import {
  Activity,
  ArrowRight,
  BatteryCharging,
  BookOpen,
  Box,
  Cable,
  Cpu,
  Gauge,
  History,
  Plane,
  PlayCircle,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DEMO_MODE } from '../api/demo';
import { fetchUser } from '../api/user';
import { AIRCRAFT_PARTS } from '../data/aircraftParts';
import { ROUTES, isCourseNode, isTroubleshootingNode } from '../data/routes';
import { XP_PER_LEVEL, getLevelProgress, useAppStore } from '../store/useAppStore';

const SIGNAL_STACK = [
  { icon: BatteryCharging, label: '电池 / XT60', detail: 'VBAT 动力输入', tone: 'text-amber-300' },
  { icon: Cpu, label: 'F722 飞控', detail: '姿态与端口分配', tone: 'text-sky-300' },
  { icon: Zap, label: '四合一电调', detail: '三相功率输出', tone: 'text-fuchsia-300' },
  { icon: Plane, label: '无刷电机', detail: '转速与推力', tone: 'text-emerald-300' },
];

const EXPERIENCES = [
  {
    title: '接线判卷',
    eyebrow: '诊断式练习',
    desc: '不是拖拽摆放：按供电、串口、相序和视频方向判卷，错线能定位到具体焊盘并进入学习闭环。',
    image: '/images/home/wiring-card.jpg',
    to: '/sandbox',
    icon: Cable,
    meta: '9 类规则 · 43 根线整机例',
  },
  {
    title: 'PID 调参',
    eyebrow: '参数有反馈',
    desc: '调 Kp/Ki/Kd，实时看阶跃响应、超调、收敛和稳态误差；零响应不会被误判为达标。',
    image: '/images/home/pid-card.jpg',
    to: '/pidlab',
    icon: Gauge,
    meta: '响应曲线 · 达标判定 · 仿真步长 0.01s',
  },
  {
    title: '3D 整机实验',
    eyebrow: '整机视角',
    desc: '旋转、拆解机体并点击部件查看知识讲解，把图纸上的配件和真实接口建立联系。',
    image: '/images/home/lab-card.jpg',
    to: '/lab',
    icon: Box,
    meta: '17 个部件 · 3D 交互',
  },
];

const SYSTEM_GROUPS = [
  {
    title: '学',
    desc: '路线、知识库与教程构成学习主线。',
    icon: BookOpen,
    to: '/knowledge',
    items: ['三条岗位路线', '知识图谱', '教程中心', '学习计划'],
  },
  {
    title: '练',
    desc: '从接线到参数调校，用任务和判卷形成反馈。',
    icon: SlidersHorizontal,
    to: '/sandbox',
    items: ['接线模拟器', 'PID 调参', 'Boss 战', '航线沙盘'],
  },
  {
    title: '看',
    desc: '把机体、数据链路和飞行状态可视化。',
    icon: Activity,
    to: '/dataflow',
    items: ['3D 实验室', '数据流', '实时建图', 'SITL 遥测'],
  },
  {
    title: '复盘',
    desc: '用错题、黑匣子和事故案例回看学习过程。',
    icon: History,
    to: '/review',
    items: ['复盘中心', '事故复盘', '学习成果', '社区广场'],
  },
];

// 星图首页：三条岗位路线的总览入口
// XP / 等级 / 已发现部件来自后端；路线关卡一律取已发布知识点，不再写死数量
export default function Dashboard() {
  const playerLevel = useAppStore((s) => s.playerLevel);
  const xp = useAppStore((s) => s.xp);
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);
  const discoveredPartIds = useAppStore((s) => s.discoveredPartIds);
  const nodes = useAppStore((s) => s.knowledgeNodes);
  const progressNodes = useAppStore((s) => s.progressNodes);
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const navigate = useNavigate();

  // 进入星图时向服务端校准一次，避免只用到启动时的快照
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    fetchUser(userId)
      .then((user) => {
        if (alive && user) setUser(user);
      })
      .catch((error: unknown) => console.warn('XP 刷新失败，沿用本地快照', error));
    return () => {
      alive = false;
    };
  }, [userId, setUser]);

  const progress = Math.round(getLevelProgress(xp) * 100);
  const xpToNext = XP_PER_LEVEL - (xp % XP_PER_LEVEL);
  const xpSource = DEMO_MODE
    ? '静态演示进度（未同步云端）'
    : userId
      ? '已与账号进度同步'
      : '本地进度（未连接后端）';
  // 部件总数取自配件库，避免写死数字后被真实发现数超过
  const partIdSet = new Set(AIRCRAFT_PARTS.map((part) => part.id));
  const discoveredCount = discoveredPartIds.filter((id) => partIdSet.has(id)).length;

  // 继续学习：优先取第一个已解锁但未通关的练习关卡，没有进度时回到路线首关
  const nextNode = useMemo(() => {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const pending = progressNodes.find(
      (progress) => progress.unlocked && !progress.completed && byId.has(progress.nodeId),
    );
    return pending ? byId.get(pending.nodeId) : undefined;
  }, [nodes, progressNodes]);

  const startNode = useMemo(() => {
    if (nextNode) return nextNode;
    return nodes
      .filter((node) => isCourseNode(node))
      .sort((a, b) => (a.difficulty ?? 0) - (b.difficulty ?? 0))[0];
  }, [nextNode, nodes]);

  const startRoute = startNode
    ? ROUTES.find((route) => route.category === startNode.category)
    : undefined;

  const continueLearning = () => {
    if (!startNode || !startRoute) return;
    setActivePartId(startNode.id);
    navigate(`/route/${startRoute.id}`);
  };

  return (
    <div className="grid-bg h-full overflow-y-auto px-5 py-5 md:px-8 md:py-8">
      {/* 首屏主视觉：先给一个明确动作，再展开细节 */}
      <section className="relative overflow-hidden rounded-[28px] border border-accent/20 bg-slate-950/75 p-5 shadow-[0_30px_80px_rgba(2,8,20,0.45)] md:p-9">
        <div className="pointer-events-none absolute -right-24 -top-28 h-80 w-80 rounded-full bg-accent/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-1/3 h-72 w-72 rounded-full bg-cyan-400/10 blur-3xl" />
        <div className="relative grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-center">
          <div>
            <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.24em] text-accent/90">
              <Sparkles size={13} />
              DroneLab · 整机训练场
            </div>
            <h2 className="mt-4 max-w-3xl text-3xl font-semibold leading-[1.2] tracking-tight text-slate-100 md:text-[40px]">
              从一根线开始，
              <span className="whitespace-nowrap text-accent">把无人机装明白</span>
            </h2>
            <p className="mt-3 max-w-xl text-sm leading-7 text-slate-400">
              不碰真机，也能练接线、看信号流、调 PID。先动手接一次，再沿着学习航线补齐整机知识。
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <Link
                to="/sandbox"
                className="group inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-slate-950 shadow-[0_8px_30px_rgba(56,189,248,0.25)] transition-transform hover:-translate-y-0.5"
              >
                <Cable size={16} />
                开始接线训练
                <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
              </Link>
              {startNode && startRoute ? (
                <button
                  type="button"
                  onClick={continueLearning}
                  className="inline-flex items-center gap-2 rounded-xl border border-accent/30 bg-accent/10 px-4 py-2.5 text-sm text-accent transition-colors hover:bg-accent/15"
                >
                  <PlayCircle size={15} />
                  <span>{nextNode ? '继续上次学习' : '开始第一课'}</span>
                  <span className="max-w-[10rem] truncate text-[11px] text-accent/70">
                    {startNode.title}
                  </span>
                </button>
              ) : (
                <Link
                  to="/lab"
                  className="inline-flex items-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm text-slate-300 transition-colors hover:border-accent/40 hover:text-accent"
                >
                  进入 3D 实验室
                  <ArrowRight size={15} />
                </Link>
              )}
            </div>
            <div className="mt-5 flex flex-wrap gap-2 text-[10px] text-slate-400">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.03] px-2.5 py-1">
                <ShieldCheck size={11} className="text-emerald-300" /> 9 类电气规则
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.03] px-2.5 py-1">
                <Cable size={11} className="text-accent" /> 43 根线整机示例
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white/[0.03] px-2.5 py-1">
                <Sparkles size={11} className="text-fuchsia-300" /> 3D 数据流
              </span>
            </div>
          </div>

          <div className="relative">
            <div className="absolute -inset-3 rounded-[24px] bg-accent/5 blur-2xl" />
            <div className="relative rounded-2xl border border-white/10 bg-slate-950/70 p-4 backdrop-blur">
              <div className="flex items-center justify-between border-b border-line/70 pb-3">
                <p className="text-[11px] font-medium text-slate-300">整机信号链</p>
                <span className="font-mono text-[9px] text-emerald-300">学习示意</span>
              </div>
              <div className="mt-3 space-y-2">
                {SIGNAL_STACK.map(({ icon: Icon, label, detail, tone }, index) => (
                  <div
                    key={label}
                    className="relative flex items-center gap-3 rounded-xl border border-line/80 bg-white/[0.02] px-3 py-2.5"
                  >
                    <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.04] ${tone}`}>
                      <Icon size={15} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs text-slate-200">{label}</span>
                      <span className="block truncate text-[10px] text-slate-500">{detail}</span>
                    </span>
                    <span className="font-mono text-[9px] text-slate-600">0{index + 1}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 flex items-center gap-1.5 text-[10px] text-slate-500">
                <Gauge size={11} className="text-accent/70" />
                从供电到动力，按真实端口和相序练习
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 核心体验：用真实界面预览说明系统能做什么 */}
      <section className="mt-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-[0.22em] text-accent/80">Core Experience</p>
            <h3 className="mt-1.5 text-xl font-semibold text-slate-100">三种核心体验</h3>
            <p className="mt-1 text-xs text-slate-500">
              不是看演示视频，而是在浏览器里真正连一次、调一次、拆一次。
            </p>
          </div>
          <span className="hidden text-[10px] text-slate-500 sm:inline">真实界面预览 · 本地计算</span>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {EXPERIENCES.map(({ title, eyebrow, desc, image, to, icon: Icon, meta }) => (
            <Link
              key={title}
              to={to}
              className="group overflow-hidden rounded-2xl border border-line bg-panel/70 transition-colors hover:border-accent/40 hover:bg-panel"
            >
              <div className="relative h-44 overflow-hidden bg-slate-950">
                <img
                  src={image}
                  alt=""
                  loading="eager"
                  decoding="async"
                  className="h-full w-full object-cover object-top opacity-90 transition-transform duration-500 group-hover:scale-[1.03] group-hover:opacity-100"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-panel via-panel/20 to-transparent" />
                <span className="absolute left-3 top-3 rounded-full border border-white/10 bg-slate-950/70 px-2 py-1 font-mono text-[9px] text-sky-300 backdrop-blur">
                  {meta}
                </span>
              </div>
              <div className="p-4">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/10 text-accent">
                    <Icon size={15} />
                  </span>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">{eyebrow}</p>
                    <h4 className="text-sm font-medium text-slate-100 group-hover:text-accent">
                      {title}
                    </h4>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-6 text-slate-400">{desc}</p>
                <span className="mt-3 inline-flex items-center gap-1 text-[11px] text-accent/80 group-hover:text-accent">
                  进入体验 <ArrowRight size={12} />
                </span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* 系统全景：说明不是单一模拟器，而是完整训练链 */}
      <section className="mt-9">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] uppercase tracking-[0.22em] text-accent/80">System Map</p>
            <h3 className="mt-1.5 text-xl font-semibold text-slate-100">
              不只接线，是一台无人机的完整学习链
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              25 个功能模块围绕「学 · 练 · 看 · 复盘」组织，入口收在侧栏的更多工具里。
            </p>
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {SYSTEM_GROUPS.map(({ title, desc, icon: Icon, to, items }) => (
            <Link
              key={title}
              to={to}
              className="group rounded-2xl border border-line bg-panel/60 p-4 transition-colors hover:border-accent/40 hover:bg-panel"
            >
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.04] text-accent">
                  <Icon size={15} />
                </span>
                <h4 className="text-sm font-medium text-slate-100 group-hover:text-accent">{title}</h4>
                <ArrowRight size={13} className="ml-auto text-slate-600 group-hover:text-accent" />
              </div>
              <p className="mt-3 text-[11px] leading-5 text-slate-500">{desc}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {items.map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-line bg-white/[0.02] px-2 py-0.5 text-[10px] text-slate-400"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </Link>
          ))}
        </div>
      </section>

      <div className="mb-4 mt-9 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-[0.22em] text-accent/80">Your Training Map</p>
          <h2 className="mt-1.5 text-2xl font-semibold text-slate-100">
            Lv.{playerLevel} · 选择你的航线
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            三条路线并行推进，每完成一个关卡点亮一颗星。
          </p>
        </div>
      </div>

      {/* 真实进度：XP / 等级 / 本级进度 / 已发现部件 */}
      <section className="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-line bg-panel/70 px-4 py-3.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-500">累计 XP</p>
          <p className="mt-1 font-mono text-xl text-slate-100">{xp}</p>
          <p className="mt-1 text-[10px] text-slate-500">{xpSource}</p>
        </div>

        <div className="rounded-xl border border-line bg-panel/70 px-4 py-3.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-500">当前等级</p>
          <p className="mt-1 font-mono text-xl text-slate-100">Lv.{playerLevel}</p>
          <p className="mt-1 text-[10px] text-slate-500">每 {XP_PER_LEVEL} XP 升一级</p>
        </div>

        <div className="rounded-xl border border-line bg-panel/70 px-4 py-3.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-500">本级进度</p>
          <p className="mt-1 font-mono text-xl text-slate-100">{progress}%</p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400 transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-1 text-[10px] text-slate-500">还差 {xpToNext} XP 升级</p>
        </div>

        <div className="rounded-xl border border-line bg-panel/70 px-4 py-3.5">
          <p className="text-[10px] uppercase tracking-wider text-slate-500">已发现部件</p>
          <p className="mt-1 font-mono text-xl text-slate-100">
            {discoveredCount}
            <span className="text-sm text-slate-500"> / {AIRCRAFT_PARTS.length}</span>
          </p>
          <p className="mt-1 text-[10px] text-slate-500">来自实验室的部件探索</p>
        </div>
      </section>

      <div className="mb-3 flex items-end justify-between">
        <h3 className="text-sm font-medium text-slate-200">三条学习航线</h3>
        <span className="text-[10px] text-slate-500">从基础装配到飞控软件</span>
      </div>

      {/* 路线卡片：关卡名与数量都来自后端知识点 */}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {ROUTES.map(({ id, title, desc, icon: Icon, category }) => {
          // 排查链节点不算学习关卡，只在下方单独计数
          const levels = nodes.filter(
            (node) => node.category === category && isCourseNode(node),
          );
          const troubleshootingCount = nodes.filter(
            (node) => node.category === category && isTroubleshootingNode(node.id),
          ).length;
          return (
            <Link
              key={id}
              to={`/route/${id}`}
              className="group rounded-xl border border-line bg-panel/70 p-5 transition-colors hover:border-accent/40 hover:bg-panel"
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
                  <Icon size={17} />
                </div>
                <div>
                  <h3 className="text-sm font-medium text-slate-100 group-hover:text-accent">
                    {title}
                  </h3>
                  <p className="text-[11px] text-slate-500">{desc}</p>
                </div>
              </div>

              <ol className="mt-5 space-y-2">
                {levels.length === 0 ? (
                  <li className="rounded-lg border border-dashed border-line px-3 py-2 text-xs text-slate-500">
                    该路线暂无已发布知识点
                  </li>
                ) : (
                  levels.slice(0, 4).map((node, index) => (
                    <li
                      key={node.id}
                      className="flex items-center gap-3 rounded-lg border border-accent/25 bg-accent/5 px-3 py-2 text-xs text-slate-200"
                    >
                      <span className="font-mono text-[10px] text-slate-500">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <span className="flex-1 truncate">{node.title}</span>
                    </li>
                  ))
                )}
              </ol>

              <div className="mt-4 flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  {levels.length} 个关卡
                  {troubleshootingCount > 0 && ` · ${troubleshootingCount} 个排查节点`}
                </span>
                <span className="flex items-center gap-1 text-accent/80 group-hover:text-accent">
                  查看关卡
                  <ArrowRight size={12} />
                </span>
              </div>
            </Link>
          );
        })}
      </div>

      <p className="mt-5 text-[11px] text-slate-500">
        关卡按难度顺序解锁：该知识点的随堂练习全部答对即通关并开放下一关；答错过的知识点会标为待巩固。
      </p>
    </div>
  );
}
