/**
 * 演示模式：静态托管（如 Qoder Sites）没有 FastAPI 后端时，
 * 在 apiFetch 这一层直接返回本地构造的数据，让公开链接可点、可演示。
 *
 * 开关：显式设置 VITE_DEMO=1 时启用；
 * 或者生产构建下没有配置 VITE_API_BASE 时自动启用（本地 dev 仍走后端）。
 */
import { mockKnowledge } from '../data/mockKnowledge';

export const DEMO_MODE =
  import.meta.env.VITE_DEMO === '1' ||
  (import.meta.env.PROD && !import.meta.env.VITE_API_BASE);

/**
 * 运行时降级标记：全栈构建（配置了 VITE_API_BASE）在后端不可达时，
 * apiFetch 调用本模块的 demoResponse(force=true) 兜底，并把这里置位。
 *
 * 命名用 runtimeFallback 而不是 demo，是为了和编译期 DEMO_MODE 区分：
 * DEMO_MODE 决定“整个站点就是演示版”，runtimeFallback 表示“后端掉线、临时降级”。
 */
export const runtimeFallback = { degraded: false };

export const RUNTIME_FALLBACK_EVENT = 'dfsils:runtime-fallback';

/** 第一次降级时置位并广播事件，UI 据此切换顶栏状态与提示条 */
export const markRuntimeFallback = (): void => {
  if (runtimeFallback.degraded) return;
  runtimeFallback.degraded = true;
  try {
    window.dispatchEvent(new CustomEvent(RUNTIME_FALLBACK_EVENT));
  } catch {
    // 非浏览器环境（单元测试 / SSR）没有 window，忽略即可
  }
};

/** 后端是否已降级为本地演示数据 */
export const isRuntimeFallback = (): boolean => runtimeFallback.degraded;

const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const DEMO_USER = {
  id: 'u_demo',
  username: 'demo_learner',
  email: null as string | null,
  role: 'student',
  xp: 2480,
  level: 6,
  created_at: new Date('2026-09-01T08:00:00Z').toISOString(),
};

const DEMO_WIRING_TASK = {
  id: 'task_demo_uart',
  title: '飞控 ↔ 接收机（UART）',
  scenario: '把 ELRS 接收机的 5V、GND、TX、RX 接到飞控对应的串口焊盘上，注意 TX 与 RX 要交叉。',
  hint: '飞控的 S1（TX）接接收机的 RX，R1（RX）接接收机的 TX，5V 与 GND 同名相连。',
  left_label: 'F722 飞控',
  right_label: 'ELRS 接收机',
  left_ports: [
    { id: 'fc_5v', label: '5V', x: 26, y: 22 },
    { id: 'fc_gnd', label: 'GND', x: 26, y: 42 },
    { id: 'fc_s1', label: 'S1 · TX', x: 26, y: 62 },
    { id: 'fc_r1', label: 'R1 · RX', x: 26, y: 82 },
  ],
  right_ports: [
    { id: 'rx_5v', label: '5V', x: 74, y: 22 },
    { id: 'rx_gnd', label: 'GND', x: 74, y: 42 },
    { id: 'rx_tx', label: 'TX', x: 74, y: 62 },
    { id: 'rx_rx', label: 'RX', x: 74, y: 82 },
  ],
  floating_ports: [],
  connected_pairs: [] as string[][],
  completed: false,
  total_pairs: 4,
};

interface PidGainsInput {
  kp?: number;
  ki?: number;
  kd?: number;
}

interface PidPlant {
  target: number;
  duration: number;
  actuator_limit: number;
  thresholds: {
    pass_line: number;
    max_overshoot: number;
    target_rise: number;
    target_settle: number;
    max_steady_error: number;
  };
  model?: 'second-order' | 'rate';
  damping?: number;
  /** 二阶对象的等效惯量与常值偏置：姿态角环用 0.08 kg·m²、无偏置，定高用 1 kg、2 N 偏置 */
  inertia?: number;
  bias?: number;
  rate_gain?: number;
  time_constant?: number;
  disturbance?: { time: number; magnitude: number }[];
}

const PID_DT = 0.01;

/** 固定 0.01s 步长的教学模型：定高用二阶对象，偏航角速率用一阶速率对象 */
function simulatePid(gains: PidGainsInput, scenario: PidPlant) {
  const kp = gains.kp ?? 1.2;
  const ki = gains.ki ?? 0.2;
  const kd = gains.kd ?? 0.05;
  const steps = Math.round(scenario.duration / PID_DT);
  const dt = PID_DT;
  const target = scenario.target;
  const disturbances = scenario.disturbance ?? [];
  const applied = new Set<number>();
  const integralLimit = ki > 1e-9 ? (2 * scenario.actuator_limit) / ki : 0;
  let y = 0;
  let v = 0;
  let integral = 0;
  let peak = 0;
  let saturation = 0;
  const samples: { t: number; output: number; control: number }[] = [
    { t: 0, output: 0, control: 0 },
  ];

  for (let i = 1; i <= steps; i += 1) {
    const t = Number((i * dt).toFixed(3));
    disturbances.forEach((item, index) => {
      if (!applied.has(index) && t >= item.time) {
        applied.add(index);
        v += item.magnitude;
      }
    });
    const err = target - y;
    if (ki > 1e-9) {
      integral = Math.min(Math.max(integral + err * dt, -integralLimit), integralLimit);
    }
    let control = kp * err + ki * integral - kd * v;
    if (Math.abs(control) > scenario.actuator_limit) {
      control = Math.sign(control) * scenario.actuator_limit;
      saturation += 1;
    }
    if (scenario.model === 'rate') {
      const gain = scenario.rate_gain ?? 10;
      const tau = scenario.time_constant ?? 0.15;
      v += ((control * gain - v) / tau) * dt;
    } else {
      // 与在线后端同一口径：θ'' = (u − bias − b·θ') / J
      v +=
        ((control - (scenario.bias ?? 0) - (scenario.damping ?? 1.8) * v) /
          (scenario.inertia ?? 1)) *
        dt;
    }
    y += v * dt;
    peak = Math.max(peak, y);
    samples.push({
      t,
      output: Number(y.toFixed(4)),
      control: Number(control.toFixed(4)),
    });
  }

  const finite = samples.every((sample) => Number.isFinite(sample.output));
  const finalWindow = Math.max(1, Math.floor(samples.length / 10));
  const finalValue = samples.slice(-finalWindow).reduce((sum, sample) => sum + sample.output, 0) / finalWindow;
  const steadyStateError = finite ? (Math.abs(target - finalValue) / (target || 1)) * 100 : 100;
  const overshoot = finite ? Math.max(0, ((peak - target) / (target || 1)) * 100) : 100;

  let t10: number | null = null;
  let t90: number | null = null;
  samples.some((sample) => {
    if (sample.output >= target * 0.1) {
      t10 = sample.t;
      return true;
    }
    return false;
  });
  if (t10 !== null) {
    samples.some((sample) => {
      if (sample.t >= (t10 as number) && sample.output >= target * 0.9) {
        t90 = sample.t;
        return true;
      }
      return false;
    });
  }
  const riseTime = t10 !== null && t90 !== null ? Number((t90 - (t10 as number)).toFixed(3)) : null;

  let lastOutside = -1;
  samples.forEach((sample, index) => {
    if (Math.abs(sample.output - target) > target * 0.02) lastOutside = index;
  });
  const settlingTime = !finite
    ? null
    : lastOutside < 0
      ? 0
      : lastOutside < steps - 2
        ? Number(((lastOutside + 1) * dt).toFixed(3))
        : null;

  const stable = finite && steadyStateError <= 10 && overshoot < 40;
  const { pass_line, max_overshoot, target_rise, target_settle, max_steady_error } = scenario.thresholds;
  let penalty = 0;
  if (riseTime === null) penalty += 40;
  else if (riseTime > target_rise) penalty += Math.min(25, ((riseTime - target_rise) / target_rise) * 25);
  if (settlingTime === null) penalty += 30;
  else if (settlingTime > target_settle) {
    penalty += Math.min(25, ((settlingTime - target_settle) / target_settle) * 25);
  }
  if (steadyStateError > max_steady_error) {
    penalty += Math.min(40, 10 + (steadyStateError - max_steady_error) * 2);
  }
  if (overshoot > max_overshoot) penalty += Math.min(30, (overshoot - max_overshoot) * 2);
  penalty += (saturation / steps) * 100 * 0.05;
  let score = Math.max(0, Math.round(100 - penalty));
  if (!stable) score = Math.min(score, 35);

  const suggestions: string[] = [];
  if (!finite) suggestions.push('仿真发散，请大幅降低 Kp 或 Ki。');
  if (steadyStateError > max_steady_error) {
    suggestions.push(`稳态误差 ${steadyStateError.toFixed(1)}%，还没有到达目标，先增大 Kp 或加入 Ki。`);
  }
  if (riseTime === null) suggestions.push('输出没有明显上升，检查增益是否过小。');
  else if (riseTime > target_rise) suggestions.push('上升时间偏长，可以适当增大 Kp。');
  if (overshoot > max_overshoot) suggestions.push('超调偏大，试试把 Kd 调大或把 Kp 调小。');
  if (settlingTime === null) suggestions.push('仿真结束前仍未进入 ±2% 误差带，需要继续阻尼或消静差。');
  else if (settlingTime > target_settle) suggestions.push('进入误差带太慢，检查积分与阻尼的配合。');

  const passed =
    stable &&
    finite &&
    steadyStateError <= max_steady_error &&
    overshoot <= max_overshoot &&
    riseTime !== null &&
    riseTime <= target_rise &&
    settlingTime !== null &&
    settlingTime <= target_settle &&
    score >= pass_line;

  return {
    samples,
    metrics: {
      overshoot: Number(overshoot.toFixed(2)),
      rise_time: riseTime,
      settling_time: settlingTime,
      steady_state_error: Number(steadyStateError.toFixed(2)),
      saturation: Number(((saturation / steps) * 100).toFixed(1)),
      final_value: Number(finalValue.toFixed(3)),
      peak: Number(peak.toFixed(3)),
      stable,
    },
    score,
    passed,
    suggestions: passed ? ['各项指标均达到本场景目标。'] : suggestions.slice(0, 3),
  };
}

const PID_SCENARIOS = [
  {
    id: 'altitude',
    title: '定高悬停',
    subtitle: '高度环 · 阶跃响应',
    description: '给定 2 m 高度阶跃，调节高度环 PID，让机体尽快稳定且不超调。',
    difficulty: 1,
    unit: 'm',
    target: 2,
    target_label: '目标高度',
    duration: 6,
    actuator_limit: 12,
    model: 'second-order' as const,
    damping: 1.8,
    kp: { minimum: 0, maximum: 5, step: 0.05, default: 1.2 },
    ki: { minimum: 0, maximum: 2, step: 0.01, default: 0.2 },
    kd: { minimum: 0, maximum: 2, step: 0.01, default: 0.15 },
    thresholds: {
      pass_line: 60,
      max_overshoot: 10,
      target_rise: 1.5,
      target_settle: 3,
      max_steady_error: 2,
    },
    solved: false,
    best_score: 0,
    attempts: 0,
  },
  {
    id: 'yaw',
    title: '偏航角速度',
    subtitle: '角速率环 · 扰动抑制',
    description: '在 2.2 s 处注入阵风扰动，调好角速率环让姿态快速回正。',
    difficulty: 2,
    unit: '°/s',
    target: 120,
    target_label: '目标角速率',
    duration: 5,
    actuator_limit: 18,
    model: 'rate' as const,
    rate_gain: 10,
    time_constant: 0.15,
    kp: { minimum: 0, maximum: 8, step: 0.05, default: 2.4 },
    ki: { minimum: 0, maximum: 4, step: 0.01, default: 0.5 },
    kd: { minimum: 0, maximum: 3, step: 0.01, default: 0.2 },
    thresholds: {
      pass_line: 60,
      max_overshoot: 15,
      target_rise: 1,
      target_settle: 2.5,
      max_steady_error: 3,
    },
    solved: false,
    best_score: 0,
    attempts: 0,
  },
  {
    id: 'pid_attitude',
    title: '姿态角环：让机身稳稳转到 1.0 rad',
    subtitle: '二阶角度对象 · 无重力偏置',
    description:
      '被控对象近似为 J·θ″ = u − b·θ′：力矩推动机身转动，阻尼随角速度增大。目标是让角度从 0 平滑爬到 1.0 rad，超调小、收敛快，且不出现长时间振荡。',
    difficulty: 2,
    unit: 'rad',
    target: 1,
    target_label: '目标角度 1.0 rad（约 57°）',
    duration: 6,
    actuator_limit: 2,
    model: 'second-order' as const,
    inertia: 0.08,
    damping: 0.15,
    bias: 0,
    kp: { minimum: 0, maximum: 6, step: 0.05, default: 0.25 },
    ki: { minimum: 0, maximum: 6, step: 0.05, default: 0 },
    kd: { minimum: 0, maximum: 2, step: 0.01, default: 0.05 },
    thresholds: {
      pass_line: 75,
      max_overshoot: 12,
      target_rise: 0.9,
      target_settle: 2.2,
      max_steady_error: 1.5,
    },
    solved: false,
    best_score: 0,
    attempts: 0,
  },
];

/** 静态模式的会话内状态：页面跳转保留，刷新后重新开始，不冒充云端持久化 */
let demoXp = DEMO_USER.xp;

interface DemoActionLog {
  id: string;
  session_id: string;
  action_type: string;
  payload: Record<string, unknown>;
  timestamp: string;
  user_id: string | null;
}

const publicLog = ({ user_id: _userId, ...log }: DemoActionLog) => log;

const demoActionLogs: DemoActionLog[] = [];
let demoLogSeq = 0;

const demoUser = () => ({
  ...DEMO_USER,
  xp: demoXp,
  level: Math.floor(demoXp / 100) + 1,
});

const demoPidRecords = new Map(
  PID_SCENARIOS.map((scenario) => [
    scenario.id,
    { attempts: 0, bestScore: 0, solved: false },
  ]),
);

const recordWiringLog = (
  taskId: string,
  startPort: string,
  endPort: string,
  correct: boolean,
  userId: string | null,
): void => {
  demoLogSeq += 1;
  demoActionLogs.push({
    id: `log_demo_${demoLogSeq}`,
    session_id: 'wiring',
    action_type: 'WIRE_CONNECT',
    payload: { taskId, startPort, endPort, correct },
    timestamp: new Date().toISOString(),
    user_id: userId,
  });
};

const DEMO_POSTS = [
  {
    id: 'post_demo_1',
    author_id: 'u_demo',
    author_name: 'demo_learner',
    title: '650 巡检机：6S 动力 + 长航时电池方案',
    summary: '把 6S 1300mAh 换成 6S 5200mAh，续航从 12 分钟拉到 21 分钟，代价是机动性下降。',
    content: '整机起飞重量 1.94 kg，悬停电流约 18 A。换电池后重心后移，需要把飞控往前挪 8 mm。',
    category: 'HARDWARE',
    tags: ['续航', '动力', '650'],
    like_count: 27,
    liked: false,
    created_at: new Date('2026-11-10T10:20:00Z').toISOString(),
  },
  {
    id: 'post_demo_2',
    author_id: 'u_demo',
    author_name: 'demo_learner',
    title: '定高环从振荡到稳定：一次完整的调参记录',
    summary: 'Kp 从 2.4 降到 1.2、Kd 加到 0.15，超调从 38% 压到 6%。',
    content: '先只调 Kp 看响应速度，再补 Kd 压超调，最后用很小的 Ki 消稳态误差。',
    category: 'CODE',
    tags: ['PID', '定高'],
    like_count: 41,
    liked: false,
    created_at: new Date('2026-11-12T14:05:00Z').toISOString(),
  },
  {
    id: 'post_demo_3',
    author_id: 'u_demo',
    author_name: 'demo_learner',
    title: '新手第一台 5 寸穿越机装机清单',
    summary: '从飞控、电调到电机与图传，一套能直接照着买的清单。',
    content: '预算 1800 元左右，重点是先保证供电和信号链路正确，再谈手感。',
    category: 'GENERAL',
    tags: ['装机', '5寸', '新手'],
    like_count: 63,
    liked: false,
    created_at: new Date('2026-11-15T09:30:00Z').toISOString(),
  },
];

const DEMO_ARENAS = [
  {
    id: 'arena_demo_1',
    match_id: 'arena_demo_1',
    title: '6S 还是 4S？',
    description: '同样的 5 寸机架，电池从 4S 换到 6S 到底值不值。',
    category: 'HARDWARE',
    option_a_title: '6S 方案',
    option_a_detail: '电压高、电流小、效率高，但对电调和电机耐压要求更高。',
    option_b_title: '4S 方案',
    option_b_detail: '配件便宜、通用性强，爆发力弱一些。',
    vote_a: 128,
    vote_b: 74,
    voted_side: null as 'A' | 'B' | null,
    status: 'OPEN',
    created_at: new Date('2026-11-08T12:00:00Z').toISOString(),
  },
  {
    id: 'arena_demo_2',
    match_id: 'arena_demo_2',
    title: '先调 Kp 还是先调 Kd？',
    description: '调参顺序之争。',
    category: 'CODE',
    option_a_title: '先 Kp',
    option_a_detail: '先把响应速度调起来，再加阻尼压超调。',
    option_b_title: '先 Kd',
    option_b_detail: '先保证不发散，再逐步加大 Kp。',
    vote_a: 96,
    vote_b: 88,
    voted_side: null as 'A' | 'B' | null,
    status: 'OPEN',
    created_at: new Date('2026-11-09T12:00:00Z').toISOString(),
  },
];

const DEMO_CRASHES = [
  {
    id: 'crash_demo_1',
    author_id: 'u_demo',
    author_name: 'demo_learner',
    title: '电调反接，上电瞬间冒烟',
    aircraft: '5 寸穿越机',
    cause_tag: 'WIRING',
    damage_level: 3,
    loss_amount: 420,
    description: 'XT60 正负极接反，上电后电调电容爆浆，飞控 5V 也被拉坏。',
    lesson: '上电前用万用表测通断，先接限流电源。',
    log_name: null,
    log_ref: null,
    created_at: new Date('2026-10-28T09:00:00Z').toISOString(),
  },
  {
    id: 'crash_demo_2',
    author_id: 'u_demo',
    author_name: 'demo_learner',
    title: 'GPS 未锁星就起飞，返航撞树',
    aircraft: '650 巡检机',
    cause_tag: 'FLIGHT',
    damage_level: 2,
    loss_amount: 260,
    description: '起飞时只有 5 颗星，切返航后位置漂移，撞到树上掉落。',
    lesson: '等 HDOP 小于 1.5、卫星数大于 10 再起飞。',
    log_name: null,
    log_ref: null,
    created_at: new Date('2026-11-02T16:20:00Z').toISOString(),
  },
  {
    id: 'crash_demo_3',
    author_id: 'u_demo',
    author_name: 'demo_learner',
    title: 'PID 超调导致空中自激振荡',
    aircraft: '教学四旋翼 F450',
    cause_tag: 'TUNING',
    damage_level: 1,
    loss_amount: 80,
    description: 'Kp 加得太猛，机体高频抖动，最后翻扣落地，断了两根桨。',
    lesson: '每次只改一个参数，改完先悬停观察 10 秒。',
    log_name: null,
    log_ref: null,
    created_at: new Date('2026-11-05T11:10:00Z').toISOString(),
  },
];

const pathOf = (input: string): { path: string; search: string } => {
  try {
    const url = new URL(input, 'https://demo.local');
    return { path: url.pathname, search: url.search };
  } catch {
    return { path: input, search: '' };
  }
};

const MENTOR_SUGGESTIONS = ['UART 接线为什么需要 TX 与 RX 交叉？', '无刷电机如何改变转向？', 'PID 参数有什么作用？'];

function searchDemoKnowledge(query: string, limit: number) {
  const words = query.toLowerCase().match(/[a-z0-9]+|[\u4e00-\u9fff]+/g) ?? [];
  const terms = [...new Set(words.flatMap((word) =>
    /^[\u4e00-\u9fff]{2,}$/.test(word)
      ? Array.from({ length: word.length - 1 }, (_, index) => word.slice(index, index + 2))
      : [word],
  ))];
  const hits = mockKnowledge.map((node) => {
    const text = `${node.title}\n${node.content}`.toLowerCase();
    const matched = terms.filter((term) => text.includes(term));
    const positions = matched.map((term) => node.content.toLowerCase().indexOf(term)).filter((index) => index >= 0);
    const start = positions.length ? Math.max(0, Math.min(...positions) - 80) : 0;
    return {
      node_id: node.id,
      node_key: node.nodeKey ?? null,
      title: node.title,
      category: node.category,
      difficulty: node.difficulty ?? 1,
      source_url: null,
      snippet: node.content.slice(start, start + 400),
      score: terms.length ? matched.length / terms.length : 0,
    };
  }).filter((hit) => hit.score > 0).sort((a, b) => b.score - a.score);
  return { query, total: hits.length, rag_mode: 'lexical', hits: hits.slice(0, limit) };
}

// 静态模式未实现的能力必须明确失败，不能伪造成功或落到真实网络。
export function demoResponse(input: string, init?: RequestInit, force = false): Response | null {
  if (!DEMO_MODE && !force) return null;
  const method = (init?.method ?? 'GET').toUpperCase();
  const { path, search } = pathOf(input);
  const params = new URLSearchParams(search);

  // 用户
  if (method === 'GET' && /^\/api\/users\/[^/]+$/.test(path)) return json(demoUser());
  if (method === 'POST' && path === '/api/users') return json(demoUser(), 201);
  if (method === 'POST' && /^\/api\/users\/[^/]+\/xp$/.test(path)) {
    const body = JSON.parse(String(init?.body ?? '{}')) as { amount?: number };
    const amount = Number(body.amount ?? 0);
    if (Number.isFinite(amount) && amount > 0) demoXp += Math.round(amount);
    return json(demoUser());
  }

  // 行为日志：静态模式存在会话内，复盘页可回放，刷新后清空
  if (path === '/api/action-logs') {
    if (method === 'GET') {
      const userId = params.get('user_id');
      const sessionId = params.get('session_id');
      const actionType = params.get('action_type');
      return json(
        demoActionLogs
          .filter(
            (log) =>
              (!userId || log.user_id === userId) &&
              (!sessionId || log.session_id === sessionId) &&
              (!actionType || log.action_type === actionType),
          )
          .map(publicLog),
      );
    }
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      user_id?: string;
      session_id?: string;
      action_type?: string;
      payload?: Record<string, unknown>;
    };
    demoLogSeq += 1;
    const entry: DemoActionLog = {
      id: `log_demo_${demoLogSeq}`,
      session_id: body.session_id ?? 'lab_explore',
      action_type: body.action_type ?? 'UNKNOWN',
      payload: body.payload ?? {},
      timestamp: new Date().toISOString(),
      user_id: body.user_id ?? null,
    };
    demoActionLogs.push(entry);
    return json(publicLog(entry), 201);
  }

  if (method === 'GET' && [
    '/api/progress', '/api/review/mistakes', '/api/interview/sessions',
    '/api/interview/history', '/api/community/entries',
  ].includes(path)) return json([]);

  if (method === 'GET' && path === '/api/interview/stats') {
    return json({
      total_sessions: 0, finished_sessions: 0, aborted_sessions: 0,
      in_progress_sessions: 0, scored_sessions: 0, low_evidence_total: 0,
      average_score: null, best_score: null, latest: null, dimension_averages: null,
      trend: [], weak_nodes: [], grade_counts: {}, scoring_mode_counts: {},
    });
  }

  if (method === 'GET' && path === '/api/ai/mentor') {
    return json({ suggestions: MENTOR_SUGGESTIONS, llm_enabled: false });
  }
  if (method === 'POST' && path === '/api/ai/mentor/ask') {
    const body = JSON.parse(String(init?.body ?? '{}')) as { question?: string };
    const question = body.question?.trim() ?? '';
    if (!question) return json({ detail: '请输入问题。' }, 422);
    const { hits } = searchDemoKnowledge(question, 3);
    return json({
      question,
      answer: hits.length
        ? `静态演示：以下为本地知识库原文摘录，未调用大模型。\n\n${hits.map((hit) => `【${hit.title}】\n${hit.snippet}`).join('\n\n')}`
        : '本地知识库没有找到相关内容，请尝试更具体的关键词；静态演示不调用大模型。',
      mode: 'retrieval', citations: hits, low_evidence: hits.length === 0,
      suggestions: MENTOR_SUGGESTIONS, llm_enabled: false,
    });
  }

  // 接线闯关
  if (method === 'GET' && path === '/api/game/wiring/tasks') return json([DEMO_WIRING_TASK]);
  if (method === 'POST' && path === '/api/game/validate-wiring') {
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      task_id?: string;
      start_port?: string;
      end_port?: string;
      user_id?: string | null;
    };
    if (body.task_id !== DEMO_WIRING_TASK.id) return json({ detail: '演示任务不存在。' }, 404);
    const pair = [body.start_port ?? '', body.end_port ?? ''].sort();
    const correct = [
      ['fc_5v', 'rx_5v'], ['fc_gnd', 'rx_gnd'], ['fc_s1', 'rx_rx'], ['fc_r1', 'rx_tx'],
    ].some((expected) => expected[0] === pair[0] && expected[1] === pair[1]);
    if (correct && !DEMO_WIRING_TASK.connected_pairs.some((item) => item[0] === pair[0] && item[1] === pair[1])) {
      DEMO_WIRING_TASK.connected_pairs.push(pair);
    }
    DEMO_WIRING_TASK.completed = DEMO_WIRING_TASK.connected_pairs.length === DEMO_WIRING_TASK.total_pairs;
    recordWiringLog(
      DEMO_WIRING_TASK.id,
      body.start_port ?? '',
      body.end_port ?? '',
      correct,
      body.user_id ?? null,
    );
    return json({
      task_id: DEMO_WIRING_TASK.id,
      correct,
      feedback: correct ? '本地判定：接线正确，不计入云端经验。' : '接线不正确：供电同名相连，TX 与 RX 交叉。',
      xp_awarded: 0,
      task_completed: DEMO_WIRING_TASK.completed,
      connected_pairs: DEMO_WIRING_TASK.connected_pairs,
      total_pairs: DEMO_WIRING_TASK.total_pairs,
    });
  }

  // PID 实验台
  if (method === 'GET' && path === '/api/game/pidlab') {
    const scenarios = PID_SCENARIOS.map((scenario) => {
      const record = demoPidRecords.get(scenario.id)!;
      return {
        ...scenario,
        solved: record.solved,
        best_score: record.bestScore,
        attempts: record.attempts,
      };
    });
    return json({
      scenarios,
      solved_count: scenarios.filter((scenario) => scenario.solved).length,
      total: scenarios.length,
      xp_per_scenario: 0,
    });
  }
  if (method === 'POST' && path === '/api/game/pidlab/simulate') {
    const body = (() => {
      try {
        return JSON.parse(String(init?.body ?? '{}')) as {
          scenario_id?: string;
          kp?: number;
          ki?: number;
          kd?: number;
          disturbance_time?: number | null;
          disturbance_magnitude?: number | null;
        };
      } catch {
        return {};
      }
    })();
    const scenario = PID_SCENARIOS.find((item) => item.id === body.scenario_id) ?? PID_SCENARIOS[0];
    const gains = {
      kp: body.kp ?? scenario.kp.default,
      ki: body.ki ?? scenario.ki.default,
      kd: body.kd ?? scenario.kd.default,
    };
    const result = simulatePid(gains, {
      ...scenario,
      disturbance:
        body.disturbance_time != null && body.disturbance_magnitude != null
          ? [{ time: body.disturbance_time, magnitude: body.disturbance_magnitude }]
          : [],
    });
    const record = demoPidRecords.get(scenario.id)!;
    const firstPass = result.passed && !record.solved;
    record.attempts += 1;
    record.bestScore = Math.max(record.bestScore, result.score);
    record.solved = record.solved || result.passed;
    return json({
      scenario_id: scenario.id,
      unit: scenario.unit,
      target: scenario.target,
      target_label: scenario.target_label,
      gains,
      metrics: result.metrics,
      samples: result.samples,
      score: result.score,
      passed: result.passed,
      first_pass: firstPass,
      xp_awarded: 0,
      best_score: record.bestScore,
      attempts: record.attempts,
      suggestions: result.suggestions,
      feedback: '演示模式：曲线由本地教学模型按 0.01s 步长计算，参数改动会立即反映；记录仅保留在本次浏览会话中。',
    });
  }

  // 方案广场 / 方案对决 / 事故复盘
  if (method === 'GET' && path === '/api/showcase/posts') return json(DEMO_POSTS);
  if (method === 'GET' && path === '/api/showcase/arenas') return json(DEMO_ARENAS);
  if (method === 'GET' && path === '/api/showcase/crashes') return json(DEMO_CRASHES);

  if (method === 'GET' && path === '/api/knowledge/search') {
    const requestedLimit = Number(params.get('limit') ?? 8);
    const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(50, Math.floor(requestedLimit))) : 8;
    return json(searchDemoKnowledge(params.get('q')?.trim() ?? '', limit));
  }
  if (method === 'GET' && path === '/api/knowledge/link-chains') {
    return json({ total: 0, chains: [] });
  }
  if (method === 'GET' && /^\/api\/knowledge\/[^/]+\/links$/.test(path)) {
    return json({ node_id: decodeURIComponent(path.split('/')[3]), roles: [], symptoms: [], causes: [], actions: [], related: [] });
  }
  if (method === 'GET' && /^\/api\/knowledge\/[^/]+\/quizzes$/.test(path)) {
    return json([]);
  }

  // 知识点：复用内置图谱，保证首页路线图不是空的
  if (method === 'GET' && path === '/api/knowledge') {
    return json(
      mockKnowledge.map((node) => ({
        id: node.id,
        node_key: node.nodeKey ?? null,
        title: node.title,
        category: node.category,
        difficulty: node.difficulty,
        content_markdown: node.content,
        video_url: node.videoUrl ?? null,
      })),
    );
  }
  if (method === 'GET' && /^\/api\/knowledge\/[^/]+$/.test(path)) {
    const id = decodeURIComponent(path.split('/').pop() ?? '');
    const node = mockKnowledge.find((item) => item.id === id);
    if (!node) return json({ detail: '本地知识库中没有这个知识点。' }, 404);
    return json({
      id: node.id,
      node_key: node.nodeKey ?? null,
      title: node.title,
      category: node.category,
      difficulty: node.difficulty,
      content_markdown: node.content,
      video_url: node.videoUrl ?? null,
    });
  }

  return json({ detail: '静态演示不支持此操作；需连接后端服务，当前操作未执行。' }, 501);
}
