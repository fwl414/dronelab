import {
  BatteryCharging,
  Cable,
  CheckCircle2,
  ChevronDown,
  CircuitBoard,
  Download,
  Image as ImageIcon,
  Maximize2,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
  TriangleAlert,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type PointerEvent,
} from 'react';
import {
  PART_MAP,
  WIRING_CANVAS,
  WIRING_PARTS,
  WIRING_PRESETS,
  buildWiringExample,
  type PadNet,
  type PlacedPart,
  type Wire,
  type WireEnd,
} from '../../data/wiringParts';
import { checkWiring, findProblemWires, type WiringCheckReport } from '../../lib/wiringCheck';
import { buildFcPortTable } from '../../lib/fcPorts';
import { computePowerBudget } from '../../lib/powerBudget';
import PartVisual from './PartVisual';
import WiringLearningPanel from './WiringLearningPanel';

/**
 * 接线模拟器（对齐 hs-fpv.com/wiring-simulator 的界面与交互）：
 * 左侧浮动配件库、顶部悬浮工具条、点阵画布、金色焊盘、点两个焊盘连线，
 * 检查结果以右上角浮层按「危险 / 错接 / 缺线」分组展示。
 */

const MIN_ZOOM = 0.4;
const MAX_ZOOM = 1.6;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);

const downloadFile = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
};

/** 参考站点暗色主题下的导线配色 */
const NET_COLORS: Record<PadNet, string> = {
  GND: '#a7b2c1',
  VBAT: '#fa827a',
  '5V': '#fa827a',
  '3V3': '#fa827a',
  SIG1: '#82afe0',
  SIG2: '#82afe0',
  SIG3: '#82afe0',
  SIG4: '#82afe0',
  M1A: '#7d8999',
  M1B: '#7d8999',
  M1C: '#7d8999',
  M2A: '#7d8999',
  M2B: '#7d8999',
  M2C: '#7d8999',
  M3A: '#7d8999',
  M3B: '#7d8999',
  M3C: '#7d8999',
  M4A: '#7d8999',
  M4B: '#7d8999',
  M4C: '#7d8999',
  MOTOR_A: '#7d8999',
  MOTOR_B: '#7d8999',
  MOTOR_C: '#7d8999',
  UART_TX: '#72b5fb',
  UART_RX: '#64cb9f',
  VIDEO: '#eac061',
  LED: '#65c9b9',
  BUZZ_P: '#fa827a',
  BUZZ_N: '#a7b2c1',
  RF: '#a5b4d6',
  CURRENT: '#c595e5',
};

const netColor = (net: PadNet): string => NET_COLORS[net] ?? '#a5b4d6';

interface Palette {
  canvas: string;
  panel: string;
  border: string;
  text: string;
  muted: string;
  grid: string;
  hover: string;
  shadow: string;
  board: string;
  partBg: string;
  frame: string;
}

const DARK_PALETTE: Palette = {
  canvas: '#242932',
  panel: '#171b22',
  border: '#363e4b',
  text: '#d8dfe8',
  muted: '#8c99ab',
  grid: '123 139 161',
  hover: 'rgba(255,255,255,0.06)',
  shadow: '0 10px 28px rgba(0,0,0,0.45)',
  board: 'drop-shadow(0 2px 3px rgba(0,0,0,0.4))',
  partBg: 'rgba(255,255,255,0.045)',
  frame: 'rgba(255,255,255,0.14)',
};

const LIGHT_PALETTE: Palette = {
  canvas: '#eef1f6',
  panel: '#ffffff',
  border: '#d7dde6',
  text: '#25303f',
  muted: '#66717f',
  grid: '96 112 132',
  hover: 'rgba(15,23,42,0.05)',
  shadow: '0 10px 28px rgba(15,23,42,0.18)',
  board: 'drop-shadow(0 2px 3px rgba(0,0,0,0.18))',
  partBg: 'rgba(15,23,42,0.03)',
  frame: 'rgba(15,23,42,0.16)',
};

/** 参考站点初始画布：一块飞控 + 一台接收机 */
const INITIAL_PARTS: PlacedPart[] = [
  { instanceId: 'fc', partId: 'fc', x: 500, y: 170 },
  { instanceId: 'rx', partId: 'rx', x: 860, y: 200 },
];

const SIDEBAR_WIDTH = 196;
const CANVAS_TOP = 8;

interface Point {
  x: number;
  y: number;
}

const wireCurve = (from: Point, to: Point, seed: number): [number, number, number, number] => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const jitter = ((seed % 5) - 2) * 1.2;
  if (Math.abs(dx) >= Math.abs(dy) * 0.9) {
    const sag = Math.min(26, 10 + Math.abs(dx) * 0.07) + jitter;
    return [from.x + dx * 0.32, from.y + sag, to.x - dx * 0.32, to.y + sag];
  }
  const side = (dx >= 0 ? 1 : -1) * (Math.min(28, 12 + Math.abs(dy) * 0.07) + jitter);
  return [from.x + side, from.y + dy * 0.34, to.x + side, to.y - dy * 0.34];
};

const wirePath = (from: Point, to: Point, seed: number): string => {
  const [c1x, c1y, c2x, c2y] = wireCurve(from, to, seed);
  return `M ${from.x} ${from.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${to.x} ${to.y}`;
};

const bezierMid = (from: Point, to: Point, seed: number): Point => {
  const [c1x, c1y, c2x, c2y] = wireCurve(from, to, seed);
  return {
    x: (from.x + 3 * c1x + 3 * c2x + to.x) / 8,
    y: (from.y + 3 * c1y + 3 * c2y + to.y) / 8,
  };
};

interface Snapshot {
  parts: PlacedPart[];
  wires: Wire[];
  presetId: string | null;
}

export default function WiringSimulator() {
  const [parts, setParts] = useState<PlacedPart[]>(INITIAL_PARTS);
  const [wires, setWires] = useState<Wire[]>([]);
  const [pending, setPending] = useState<WireEnd | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [hoverWire, setHoverWire] = useState<string | null>(null);
  const [showProblemOnly, setShowProblemOnly] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [report, setReport] = useState<WiringCheckReport | null>(null);
  const [checkOpen, setCheckOpen] = useState(false);
  const [fileOpen, setFileOpen] = useState(false);
  const [sidebarOverride, setSidebarOpen] = useState<boolean | null>(null);
  const [narrow, setNarrow] = useState(false);
  const [learningId, setLearningId] = useState<string | null>(null);
  const [checkVersion, setCheckVersion] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<'builtin' | 'mine' | 'public'>('builtin');
  const [expandedPart, setExpandedPart] = useState<string | null>(null);
  const [tools, setTools] = useState<'ports' | 'power' | null>(null);
  const [light, setLight] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [presetId, setPresetId] = useState<string | null>(null);
  const [historySize, setHistorySize] = useState(0);
  const [reportSignature, setReportSignature] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const [alarm, setAlarm] = useState<{
    id: number;
    level: 'danger' | 'wrong';
    title: string;
    detail: string;
  } | null>(null);
  const [wireDrag, setWireDrag] = useState<{
    wireId: string;
    end: 'from' | 'to';
    point: Point;
  } | null>(null);

  const historyRef = useRef<Snapshot[]>([]);
  const dragRef = useRef<{
    instanceId: string;
    offsetX: number;
    offsetY: number;
    pushed: boolean;
  } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const zoomRef = useRef(1);
  const partsRef = useRef<PlacedPart[]>(INITIAL_PARTS);
  const manualZoomRef = useRef(false);
  const autoFitKeyRef = useRef<string | null>(null);
  const panRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const alarmTimerRef = useRef<number | null>(null);
  const failedSignatureRef = useRef('');
  const suppressClickRef = useRef(false);
  const wireDragRef = useRef<{
    wire: Wire;
    end: 'from' | 'to';
    startX: number;
    startY: number;
    moved: boolean;
    target: WireEnd | null;
  } | null>(null);

  const palette = light ? LIGHT_PALETTE : DARK_PALETTE;
  const sidebarOpen = sidebarOverride ?? !narrow;
  const padLeft = sidebarOpen && !narrow ? SIDEBAR_WIDTH : 8;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const updateWidth = (width: number) => {
      if (width > 0) setNarrow(width < 640);
    };
    const measure = () => updateWidth(container.getBoundingClientRect().width);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) updateWidth(entry.contentRect.width);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const styleVars = {
    '--ws-canvas': palette.canvas,
    '--ws-panel': palette.panel,
    '--ws-border': palette.border,
    '--ws-text': palette.text,
    '--ws-muted': palette.muted,
    '--ws-grid': palette.grid,
    '--ws-hover': palette.hover,
    '--ws-shadow': palette.shadow,
    '--ws-part-bg': palette.partBg,
    '--ws-frame': palette.frame,
  } as CSSProperties;

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const connectedKeys = useMemo(() => {
    const keys = new Set<string>();
    wires.forEach((wire) => {
      keys.add(`${wire.from.instanceId}:${wire.from.padId}`);
      keys.add(`${wire.to.instanceId}:${wire.to.padId}`);
    });
    return keys;
  }, [wires]);

  const problemWires = useMemo(() => findProblemWires(parts, wires), [parts, wires]);
  const portRows = useMemo(() => buildFcPortTable(parts, wires), [parts, wires]);
  const budget = useMemo(() => computePowerBudget(parts, wires), [parts, wires]);
  // 实时判卷结果用于接错线告警，不需要用户点「检查接线」
  const liveReport = useMemo(() => checkWiring(parts, wires), [parts, wires]);

  const signature = useMemo(() => JSON.stringify({ parts, wires }), [parts, wires]);
  const stale = report !== null && reportSignature !== null && reportSignature !== signature;

  /** 语音播报：浏览器不支持或用户静音时静默跳过 */
  const speak = (text: string) => {
    if (!soundOn) return;
    const synth = typeof window === 'undefined' ? undefined : window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === 'undefined') return;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'zh-CN';
    utterance.rate = 1.05;
    utterance.pitch = 1;
    synth.speak(utterance);
  };

  useEffect(() => {
    const failed = liveReport.checks.filter((check) => !check.pass);
    // 缺线与尚未接入电源是搭建过程中的常态，不当作接错线告警
    const relevant = failed.filter((check) => !['required', 'power'].includes(check.id));
    const nextSignature = relevant.map((check) => check.id).sort().join(',');
    if (nextSignature === failedSignatureRef.current) return;
    failedSignatureRef.current = nextSignature;

    const shortCircuit = relevant.find((check) => check.id === 'short');
    const conflict = relevant.find((check) => check.id === 'source');
    const danger = shortCircuit ?? conflict;
    if (danger) {
      if (alarmTimerRef.current) window.clearTimeout(alarmTimerRef.current);
      setAlarm({
        id: Date.now(),
        level: 'danger',
        title: shortCircuit ? '电源短路' : '电源冲突',
        detail: '请立即断电，检查接线。',
      });
      alarmTimerRef.current = window.setTimeout(() => setAlarm(null), 2600);
      speak(
        shortCircuit
          ? '检测到电源短路，请立即断电，检查接线'
          : '检测到电源输出冲突，请立即断电，检查接线',
      );
      return;
    }

    // 问题已经修好或画布清空时立即撤掉残留告警，避免“已通过”画面仍显示短路
    if (relevant.length === 0 || wires.length === 0) {
      if (alarmTimerRef.current) window.clearTimeout(alarmTimerRef.current);
      setAlarm(null);
      return;
    }

    // 非致命的错接只提示，不做爆炸效果
    if (relevant.length > 0 && wires.length > 0) {
      if (alarmTimerRef.current) window.clearTimeout(alarmTimerRef.current);
      setAlarm({
        id: Date.now(),
        level: 'wrong',
        title: '接线有误',
        detail: `${relevant.length} 项连接不正确，点击右上角「检查接线」查看原因。`,
      });
      alarmTimerRef.current = window.setTimeout(() => setAlarm(null), 2400);
    }
  }, [liveReport, wires.length, soundOn]);

  useEffect(
    () => () => {
      if (alarmTimerRef.current) window.clearTimeout(alarmTimerRef.current);
    },
    [],
  );

  const pushHistory = () => {
    historyRef.current = [...historyRef.current.slice(-19), { parts, wires, presetId }];
    setHistorySize(historyRef.current.length);
  };

  const toCanvas = (event: { clientX: number; clientY: number }): Point => {
    const container = canvasRef.current;
    if (!container) return { x: 0, y: 0 };
    const rect = container.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left + container.scrollLeft - padLeft) / zoom,
      y: (event.clientY - rect.top + container.scrollTop - CANVAS_TOP) / zoom,
    };
  };

  const padPoint = (end: WireEnd) => {
    const placed = parts.find((part) => part.instanceId === end.instanceId);
    if (!placed) return null;
    const spec = PART_MAP[placed.partId];
    const pad = spec?.pads.find((item) => item.id === end.padId);
    if (!spec || !pad) return null;
    return {
      x: placed.x + ((placed.mirror ? 100 - pad.x : pad.x) / 100) * spec.width,
      y: placed.y + (pad.y / 100) * spec.height,
      pad,
      spec,
    };
  };

  const pendingPoint = pending ? padPoint(pending) : null;

  const contentBounds = (items: PlacedPart[]) => {
    if (items.length === 0) return null;
    return items.reduce(
      (bounds, part) => {
        const spec = PART_MAP[part.partId];
        if (!spec) return bounds;
        return {
          minX: Math.min(bounds.minX, part.x),
          minY: Math.min(bounds.minY, part.y),
          maxX: Math.max(bounds.maxX, part.x + spec.width),
          maxY: Math.max(bounds.maxY, part.y + spec.height),
        };
      },
      { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
    );
  };

  const fitZoomFor = (items: PlacedPart[]): number => {
    const container = canvasRef.current;
    const bounds = contentBounds(items);
    if (!container || container.clientWidth === 0 || !bounds) return 1;
    const width = bounds.maxX - bounds.minX;
    const height = bounds.maxY - bounds.minY;
    const availableW = container.clientWidth - padLeft - 40;
    const availableH = container.clientHeight - CANVAS_TOP - 40;
    const next = Math.min(1.2, availableW / (width + 30), availableH / (height + 30));
    return clamp(Number(next.toFixed(2)), MIN_ZOOM, MAX_ZOOM);
  };

  /** 按内容边界缩放并把整组配件居中；容器尚不可测量时返回 false */
  const fitView = (items: PlacedPart[]): boolean => {
    const container = canvasRef.current;
    const bounds = contentBounds(items);
    if (!container || container.clientWidth === 0 || !bounds) return false;
    const next = fitZoomFor(items);
    zoomRef.current = next;
    setZoom(next);

    const scaledW = (bounds.maxX - bounds.minX) * next;
    const scaledH = (bounds.maxY - bounds.minY) * next;
    const availableW = container.clientWidth - padLeft;
    const availableH = container.clientHeight - CANVAS_TOP;
    const targetX = padLeft + Math.max(20, (availableW - scaledW) / 2);
    const targetY = CANVAS_TOP + Math.max(20, (availableH - scaledH) / 2);
    container.scrollLeft = Math.max(0, bounds.minX * next + padLeft - targetX);
    container.scrollTop = Math.max(0, bounds.minY * next + CANVAS_TOP - targetY);
    return true;
  };

  useEffect(() => {
    partsRef.current = parts;
  }, [parts]);

  // 首次加载与窄屏/侧栏布局切换时自动取景；一旦用户手动缩放就不再覆盖
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (manualZoomRef.current) return;
      const key = `${narrow}:${padLeft}`;
      if (autoFitKeyRef.current === key) return;
      if (fitView(partsRef.current)) autoFitKeyRef.current = key;
    });
    return () => window.cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [narrow, padLeft]);

  /** 在画布指定坐标放一个配件；坐标为空时按网格自动排布 */
  const addPartAt = (partId: string, at?: Point) => {
    const spec = PART_MAP[partId];
    if (!spec) return;
    const existing = new Set(parts.map((part) => part.instanceId));
    let index = 1;
    while (existing.has(`${partId}_${index}`)) index += 1;
    const column = parts.length % 3;
    const row = Math.floor(parts.length / 3) % 4;
    const x = at ? at.x - spec.width / 2 : padLeft + 40 + column * 240;
    const y = at ? at.y - spec.height / 2 : 90 + row * 190;
    pushHistory();
    setParts((prev) => [
      ...prev,
      {
        instanceId: `${partId}_${index}`,
        partId,
        x: clamp(x, 0, WIRING_CANVAS.width - spec.width),
        y: clamp(y, 0, WIRING_CANVAS.height - spec.height),
      },
    ]);
    setNotice(`已加入画布：${spec.name}`);
  };

  const addPart = (partId: string) => addPartAt(partId);

  const removePart = (instanceId: string) => {
    pushHistory();
    setParts((prev) => prev.filter((part) => part.instanceId !== instanceId));
    setWires((prev) =>
      prev.filter(
        (wire) => wire.from.instanceId !== instanceId && wire.to.instanceId !== instanceId,
      ),
    );
    setPending(null);
  };

  const handlePadClick = (instanceId: string, padId: string) => {
    const current = { instanceId, padId };
    if (!pending) {
      setPending(current);
      setCursor(null);
      return;
    }
    if (pending.instanceId === instanceId && pending.padId === padId) {
      setPending(null);
      return;
    }
    const duplicate = wires.some(
      (wire) =>
        (wire.from.instanceId === pending.instanceId &&
          wire.from.padId === pending.padId &&
          wire.to.instanceId === instanceId &&
          wire.to.padId === padId) ||
        (wire.to.instanceId === pending.instanceId &&
          wire.to.padId === pending.padId &&
          wire.from.instanceId === instanceId &&
          wire.from.padId === padId),
    );
    if (duplicate) {
      setPending(null);
      setNotice('这两个焊盘已经连接过了');
      return;
    }
    pushHistory();
    setWires((prev) => [
      ...prev,
      { id: `w_${Date.now()}_${prev.length}`, from: pending, to: current },
    ]);
    setPending(null);
  };

  const removeWire = (wireId: string) => {
    pushHistory();
    setWires((prev) => prev.filter((wire) => wire.id !== wireId));
    setPending(null);
    setHoverWire(null);
  };

  const rewireWire = (wire: Wire) => {
    pushHistory();
    setWires((prev) => prev.filter((item) => item.id !== wire.id));
    setPending(wire.from);
    setCursor(null);
    setHoverWire(null);
    setNotice('已拆下这端导线，点击新的焊盘完成改接');
  };

  /** 找到离指针最近的焊盘，用于拖拽改接时的吸附 */
  const nearestPad = (point: Point, ignore?: WireEnd): WireEnd | null => {
    const limit = 26 / zoom;
    let bestEnd: WireEnd | null = null;
    let bestDistance = Infinity;
    parts.forEach((placed) => {
      const spec = PART_MAP[placed.partId];
      if (!spec) return;
      spec.pads.forEach((pad) => {
        if (ignore && ignore.instanceId === placed.instanceId && ignore.padId === pad.id) return;
        const x = placed.x + ((placed.mirror ? 100 - pad.x : pad.x) / 100) * spec.width;
        const y = placed.y + (pad.y / 100) * spec.height;
        const distance = Math.hypot(point.x - x, point.y - y);
        if (distance <= limit && distance < bestDistance) {
          bestDistance = distance;
          bestEnd = { instanceId: placed.instanceId, padId: pad.id };
        }
      });
    });
    return bestEnd;
  };

  // 滚轮缩放：以指针位置为锚点，缩放后修正滚动量，手感与参考站一致
  useEffect(() => {
    const container = canvasRef.current;
    if (!container) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = container.getBoundingClientRect();
      const offsetX = event.clientX - rect.left;
      const offsetY = event.clientY - rect.top;
      const previous = zoomRef.current;
      const next = clamp(
        Number((previous * Math.exp(-event.deltaY * 0.0015)).toFixed(3)),
        MIN_ZOOM,
        MAX_ZOOM,
      );
      if (next === previous) return;
      manualZoomRef.current = true;
      const canvasX = (offsetX + container.scrollLeft - padLeft) / previous;
      const canvasY = (offsetY + container.scrollTop - CANVAS_TOP) / previous;
      zoomRef.current = next;
      setZoom(next);
      window.requestAnimationFrame(() => {
        container.scrollLeft = padLeft + canvasX * next - offsetX;
        container.scrollTop = CANVAS_TOP + canvasY * next - offsetY;
      });
    };
    container.addEventListener('wheel', onWheel, { passive: false });
    return () => container.removeEventListener('wheel', onWheel);
  }, [padLeft]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  // 空白处拖拽平移画布
  useEffect(() => {
    const move = (event: MouseEvent) => {
      const pan = panRef.current;
      const container = canvasRef.current;
      if (!pan || !container) return;
      container.scrollLeft = pan.left - (event.clientX - pan.x);
      container.scrollTop = pan.top - (event.clientY - pan.y);
    };
    const up = () => {
      panRef.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  // 拖拽导线端点改接
  useEffect(() => {
    const move = (event: MouseEvent) => {
      const drag = wireDragRef.current;
      if (!drag) return;
      if (
        !drag.moved &&
        Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4
      ) {
        drag.moved = true;
      }
      const point = toCanvas(event);
      drag.target = nearestPad(point, drag.end === 'from' ? drag.wire.to : drag.wire.from);
      setWireDrag({ wireId: drag.wire.id, end: drag.end, point });
    };
    const up = () => {
      const drag = wireDragRef.current;
      if (!drag) return;
      wireDragRef.current = null;
      setWireDrag(null);
      // 没有移动就交给 click 处理（删除导线）
      if (!drag.moved) return;
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
      const target = drag.target;
      if (!target) return;
      const current = drag.end === 'from' ? drag.wire.from : drag.wire.to;
      if (target.instanceId === current.instanceId && target.padId === current.padId) return;
      pushHistory();
      setWires((prev) =>
        prev.map((item) => {
          if (item.id !== drag.wire.id) return item;
          return drag.end === 'from' ? { ...item, from: target } : { ...item, to: target };
        }),
      );
      setNotice('已改接导线');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [parts, zoom, padLeft]);

  const startWireDrag = (
    event: PointerEvent<SVGElement>,
    wire: Wire,
    end: 'from' | 'to',
  ) => {
    event.stopPropagation();
    wireDragRef.current = {
      wire,
      end,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      target: null,
    };
    setWireDrag({ wireId: wire.id, end, point: toCanvas(event) });
  };

  const loadPreset = (id: string) => {
    const preset = WIRING_PRESETS.find((item) => item.id === id);
    const example = buildWiringExample(id);
    pushHistory();
    setParts(example.parts);
    setWires(example.wires);
    setPending(null);
    setPresetId(id);
    setReport(null);
    setLearningId(null);
    setCheckOpen(false);
    setFileOpen(false);
    setNotice(
      `已加载 ${preset?.name ?? '机型'}：${example.parts.length} 个配件、${example.wires.length} 根线`,
    );
    manualZoomRef.current = false;
    setZoom(clamp(fitZoomFor(example.parts), 0.7, 1));
    if (canvasRef.current) {
      canvasRef.current.scrollLeft = 0;
      canvasRef.current.scrollTop = 0;
    }
  };

  const clearCanvas = () => {
    pushHistory();
    setParts([]);
    setWires([]);
    setPending(null);
    setPresetId(null);
    setReport(null);
    setLearningId(null);
    setCheckOpen(false);
    setNotice('画布已清空，可撤销恢复');
  };

  const undo = () => {
    const snapshot = historyRef.current.pop();
    setHistorySize(historyRef.current.length);
    if (!snapshot) {
      setNotice('没有可撤销的操作');
      return;
    }
    setParts(snapshot.parts);
    setWires(snapshot.wires);
    setPresetId(snapshot.presetId ?? null);
    setPending(null);
    setReport(null);
    setLearningId(null);
    setCheckOpen(false);
    setNotice('已撤销上一步');
  };

  const runCheck = () => {
    const nextReport = checkWiring(parts, wires);
    setReport(nextReport);
    setCheckVersion((version) => version + 1);
    setLearningId((id) => nextReport.checks.some((item) => item.id === id && !item.pass) ? id : null);
    setReportSignature(signature);
    setCheckOpen(true);
    setFileOpen(false);
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify({ version: 1, parts, wires }, null, 2)], {
      type: 'application/json',
    });
    downloadFile(blob, 'wiring-diagram.json');
    setFileOpen(false);
    setNotice('已导出 JSON');
  };

  const exportPng = () => {
    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = WIRING_CANVAS.width * scale;
    canvas.height = WIRING_CANVAS.height * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(scale, scale);
    ctx.fillStyle = palette.canvas;
    ctx.fillRect(0, 0, WIRING_CANVAS.width, WIRING_CANVAS.height);

    wires.forEach((wire, index) => {
      const from = padPoint(wire.from);
      const to = padPoint(wire.to);
      if (!from || !to) return;
      const [c1x, c1y, c2x, c2y] = wireCurve(from, to, index);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.bezierCurveTo(c1x, c1y, c2x, c2y, to.x, to.y);
      ctx.strokeStyle = problemWires.has(wire.id) ? '#ff8e8e' : netColor(from.pad.net);
      ctx.lineWidth = 2.4;
      ctx.stroke();
    });

    parts.forEach((placed) => {
      const spec = PART_MAP[placed.partId];
      if (!spec) return;
      ctx.fillStyle = palette.panel;
      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1;
      ctx.fillRect(placed.x, placed.y, spec.width, spec.height);
      ctx.strokeRect(placed.x, placed.y, spec.width, spec.height);
      ctx.fillStyle = palette.text;
      ctx.font = '12px sans-serif';
      ctx.fillText(spec.name, placed.x + 8, placed.y + 16);
      spec.pads.forEach((pad) => {
        const point = padPoint({ instanceId: placed.instanceId, padId: pad.id });
        if (!point) return;
        const { x, y } = point;
        ctx.fillStyle = '#d9b565';
        ctx.fillRect(x - 5, y - 3, 10, 6);
        ctx.fillStyle = palette.muted;
        ctx.font = '8px sans-serif';
        ctx.fillText(pad.label, x + 7, y + 3);
      });
    });

    canvas.toBlob((blob) => {
      if (blob) downloadFile(blob, 'wiring-diagram.png');
    });
    setFileOpen(false);
    setNotice('已导出 PNG');
  };

  const handleImport = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as { parts?: PlacedPart[]; wires?: Wire[] };
      if (!Array.isArray(parsed.parts) || !Array.isArray(parsed.wires)) {
        throw new Error('文件缺少配件或导线列表。');
      }
      const validParts = parsed.parts.filter(
        (part) =>
          Boolean(PART_MAP[part.partId]) &&
          Number.isFinite(part.x) &&
          Number.isFinite(part.y),
      );
      const ids = new Set(validParts.map((part) => part.instanceId));
      const validWires = parsed.wires.filter(
        (wire) => ids.has(wire.from?.instanceId) && ids.has(wire.to?.instanceId),
      );
      pushHistory();
      setParts(validParts);
      setWires(validWires);
      setPending(null);
      setReport(null);
      setLearningId(null);
      setCheckOpen(false);
      setNotice(`已导入 ${validParts.length} 个配件、${validWires.length} 根线`);
    } catch (error) {
      setNotice(`导入失败：${error instanceof Error ? error.message : '文件格式不正确'}`);
    }
  };

  // 供电指示来自真实电源可达性，而不是“焊盘碰过线”
  const poweredPartIds = useMemo(
    () => new Set(budget.loads.map((load) => load.instanceId)),
    [budget],
  );
  const isPowered = (placed: PlacedPart): boolean =>
    poweredPartIds.has(placed.instanceId) ||
    (placed.partId === 'battery' && budget.batteryConnected);

  const groups = useMemo(() => {
    if (!report) return [];
    const failed = report.checks.filter((check) => !check.pass);
    return [
      {
        id: 'danger',
        title: '危险',
        tone: 'text-[#ff8e8e]',
        items: failed.filter((check) => ['short', 'source'].includes(check.id)),
      },
      {
        id: 'wrong',
        title: '错接',
        tone: 'text-[#ff8e8e]',
        items: failed.filter((check) =>
          ['signal', 'fanout', 'motor', 'led', 'video', 'power'].includes(check.id),
        ),
      },
      {
        id: 'missing',
        title: '准备 / 缺线',
        tone: 'text-[#f8cf83]',
        items: failed.filter((check) => ['required', 'empty'].includes(check.id)),
      },
    ].filter((group) => group.items.length > 0);
  }, [report]);

  const issueCount = report ? report.checks.filter((check) => !check.pass).length : 0;
  const learningItem = report?.checks.find((item) => item.id === learningId && !item.pass);

  const padAnchor = (pad: { x: number; y: number }): 'left' | 'right' | 'above' | 'below' => {
    if (pad.y <= 9) return 'above';
    if (pad.x <= 14) return 'left';
    if (pad.x >= 86) return 'right';
    return 'below';
  };

  return (
    <div
      ref={containerRef}
      className="relative isolate flex h-[calc(100vh-176px)] min-h-[460px] max-h-[820px] min-w-0 flex-col overflow-hidden rounded-xl border border-[var(--ws-border)] bg-[var(--ws-canvas)] text-[var(--ws-text)]"
      style={{
        ...styleVars,
        backgroundImage:
          'radial-gradient(rgb(var(--ws-grid) / 0.38) 0.9px, transparent 1px)',
        backgroundSize: '16px 16px',
      }}
      onClick={() => {
        setPending(null);
        setFileOpen(false);
      }}
    >
      {/* 顶部工具条 */}
      <div role="group" aria-label="接线工具栏" className="relative z-50 flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--ws-border)] bg-[var(--ws-panel)] p-3 [&>button]:shrink-0 [&>button]:whitespace-nowrap">
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setSidebarOpen(!sidebarOpen);
          }}
          aria-expanded={sidebarOpen}
          aria-label={sidebarOpen ? '隐藏配件库' : '显示配件库'}
          className="flex items-center gap-1 rounded-md border border-[var(--ws-border)] bg-[var(--ws-panel)] px-2 py-1.5 text-[11px] text-[var(--ws-text)] shadow-[var(--ws-shadow)] transition-colors hover:bg-[var(--ws-hover)]"
        >
          <Plus size={12} />
          配件
          <ChevronDown size={11} className={sidebarOpen ? 'rotate-180' : ''} />
        </button>

        <div className="flex items-center overflow-hidden rounded-md border border-[var(--ws-border)] bg-[var(--ws-panel)] shadow-[var(--ws-shadow)]">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              undo();
            }}
            aria-label="撤销上一步"
            disabled={historySize === 0}
            className="px-2 py-1.5 text-[var(--ws-muted)] transition-colors hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)] disabled:opacity-40"
          >
            <Undo2 size={12} />
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              clearCanvas();
            }}
            aria-label="清空画布"
            className="border-l border-[var(--ws-border)] px-2 py-1.5 text-[var(--ws-muted)] transition-colors hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)]"
          >
            <Trash2 size={12} />
          </button>
        </div>

        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            loadPreset('inspection');
          }}
          className="rounded-md px-2 py-1.5 text-[11px] text-[var(--ws-text)] transition-colors hover:bg-[var(--ws-hover)]"
        >
          完整接线示例
        </button>

        <button
          type="button"
          role="switch"
          aria-label="只看错线"
          aria-checked={showProblemOnly}
          onClick={(event) => {
            event.stopPropagation();
            setShowProblemOnly((enabled) => !enabled);
          }}
          className="flex items-center gap-1.5 rounded-md border border-[var(--ws-border)] bg-[var(--ws-panel)] px-2 py-1.5 text-[11px] text-[var(--ws-text)] shadow-[var(--ws-shadow)] transition-colors hover:bg-[var(--ws-hover)]"
        >
          <span
            aria-hidden="true"
            className={`flex h-3.5 w-6 items-center rounded-full px-0.5 transition-colors ${showProblemOnly ? 'bg-emerald-600' : 'bg-[var(--ws-muted)]'}`}
          >
            <span
              className={`h-2.5 w-2.5 rounded-full bg-white transition-transform ${showProblemOnly ? 'translate-x-2.5' : ''}`}
            />
          </span>
          只看错线
        </button>

        <div className="shrink-0">
          <button
            type="button"
            aria-expanded={fileOpen}
            onClick={(event) => {
              event.stopPropagation();
              setFileOpen((open) => !open);
            }}
            className="flex items-center gap-1 rounded-md px-2 py-1.5 text-[11px] text-[var(--ws-text)] transition-colors hover:bg-[var(--ws-hover)]"
          >
            文件
            <ChevronDown size={11} />
          </button>
          {fileOpen && (
            <div
              role="menu"
              onClick={(event) => event.stopPropagation()}
              className="absolute right-3 top-full z-50 mt-1 max-h-[min(300px,50vh)] w-44 max-w-[calc(100%-24px)] overflow-y-auto rounded-md border border-[var(--ws-border)] bg-[var(--ws-panel)] py-1 text-[11px] shadow-[var(--ws-shadow)]"
            >
              {WIRING_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  role="menuitem"
                  aria-label={`加载 ${preset.name} 示例`}
                  onClick={() => loadPreset(preset.id)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[var(--ws-text)] hover:bg-[var(--ws-hover)]"
                >
                  {preset.name}
                </button>
              ))}
              <div className="my-1 border-t border-[var(--ws-border)]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => fileInputRef.current?.click()}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[var(--ws-text)] hover:bg-[var(--ws-hover)]"
              >
                <Upload size={12} /> 导入 JSON
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={exportJson}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[var(--ws-text)] hover:bg-[var(--ws-hover)]"
              >
                <Download size={12} /> 导出 JSON
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={exportPng}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[var(--ws-text)] hover:bg-[var(--ws-hover)]"
              >
                <ImageIcon size={12} /> 导出 PNG
              </button>
              <div className="my-1 border-t border-[var(--ws-border)]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setTools('ports');
                  setFileOpen(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[var(--ws-text)] hover:bg-[var(--ws-hover)]"
              >
                <CircuitBoard size={12} /> 端口资源
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setTools('power');
                  setFileOpen(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[var(--ws-text)] hover:bg-[var(--ws-hover)]"
              >
                <BatteryCharging size={12} /> 电源负载
              </button>
            </div>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleImport}
          aria-label="导入接线 JSON"
          className="hidden"
        />

        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            runCheck();
          }}
          aria-expanded={checkOpen}
          aria-label="检查接线"
          className="ml-auto flex items-center gap-1.5 rounded-md border border-emerald-600/70 bg-emerald-600/15 px-3 py-1.5 text-[11px] text-emerald-300 transition-colors hover:bg-emerald-600/25"
        >
          <Cable size={12} />
          检查接线
          <span className="font-mono text-[10px] text-emerald-200/80">| {wires.length} 根线</span>
        </button>
      </div>

      <div className="relative min-h-0 flex-1">
      {/* 检查结果浮层 */}
      {report && checkOpen && (
        <div
          role="dialog"
          aria-label="接线检查结果"
          onClick={(event) => event.stopPropagation()}
          className="absolute right-3 top-2 z-40 max-h-[calc(100%-64px)] w-[340px] max-w-[calc(100%-24px)] overflow-y-auto break-words rounded-lg border border-[var(--ws-border)] bg-[var(--ws-panel)] p-3 shadow-[var(--ws-shadow)]"
        >
          <div className="flex items-start justify-between gap-2">
            <p
              className={[
                'flex items-center gap-1.5 text-xs',
                stale ? 'text-[#f8cf83]' : report.passed ? 'text-emerald-400' : 'text-[#ff8e8e]',
              ].join(' ')}
            >
              {stale ? <TriangleAlert size={13} /> : report.passed ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
              {stale ? '上次检查结果（已过期）' : report.passed ? '已通过所列检查' : `发现 ${issueCount} 项问题`}
            </p>
            <button
              type="button"
              onClick={() => setCheckOpen(false)}
              aria-label="关闭检查结果"
              className="rounded p-0.5 text-[var(--ws-muted)] transition-colors hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)]"
            >
              <X size={12} />
            </button>
          </div>

          {stale && (
            <p className="mt-1 text-[10px] text-[#f8cf83]">接线已更改，请重新检查</p>
          )}

          {learningItem ? (
            <>
              <button type="button" onClick={() => setLearningId(null)} className="mt-2 text-xs underline">
                查看全部问题
              </button>
              <WiringLearningPanel
                key={`${learningItem.id}:${checkVersion}:${signature}`}
                item={learningItem}
                stale={stale}
              />
            </>
          ) : report.passed ? (
            <p className="mt-2 text-[10px] leading-4 text-[var(--ws-muted)]">
              {stale ? '上次检查已通过，当前接线尚未验证。' : '已通过本模拟器所列规则检查，不代表实机上电安全认证。'}
            </p>
          ) : (
            <div className="mt-2 space-y-2.5">
              {groups.map((group) => (
                <div key={group.id}>
                  <p className={`text-[10px] ${group.tone}`}>
                    {group.title}（{group.items.length}）
                  </p>
                  <ul className="mt-1 space-y-1">
                    {group.items.map((item) => (
                      <li
                        key={item.id}
                        className="rounded border border-[var(--ws-border)]/70 bg-[var(--ws-hover)] px-2 py-1 text-[10px] leading-4 text-[var(--ws-text)]"
                      >
                        <span className="text-[var(--ws-muted)]">{item.label}：</span>
                        {item.detail}
                        <button
                          type="button"
                          aria-label={`学习与练习：${item.label}`}
                          onClick={() => setLearningId(item.id)}
                          className="mt-1 block rounded border border-[var(--ws-border)] px-2 py-1 text-xs text-sky-400 hover:bg-[var(--ws-hover)]"
                        >
                          学习与练习
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
          <div className="sticky -bottom-3 mt-3 flex flex-wrap gap-2 border-t border-[var(--ws-border)] bg-[var(--ws-panel)] py-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setCheckOpen(false);
                setLearningId(null);
              }}
              className="rounded border border-[var(--ws-border)] px-2 py-1.5 hover:bg-[var(--ws-hover)]"
            >
              返回画布修改
            </button>
            <button type="button" onClick={runCheck} className="rounded border border-emerald-600 px-2 py-1.5 text-emerald-400 hover:bg-[var(--ws-hover)]">
              重新检查
            </button>
          </div>
        </div>
      )}

      {/* 左侧配件库 */}
      {sidebarOpen && (
        <aside
          onClick={(event) => event.stopPropagation()}
          aria-label="配件库"
          style={{ bottom: narrow ? 56 : 12 }}
          className="absolute left-3 top-2 z-30 flex w-[186px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-lg border border-[var(--ws-border)] bg-[var(--ws-panel)] shadow-[var(--ws-shadow)]"
        >
          <div className="flex shrink-0 border-b border-[var(--ws-border)] px-1 pt-1 text-[10px]">
            {(
              [
                { id: 'builtin', label: '内置配件' },
                { id: 'mine', label: '我的配件' },
                { id: 'public', label: '公开配件' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                aria-pressed={tab === item.id}
                className={[
                  'flex-1 border-b-2 px-1 pb-1 pt-0.5 transition-colors',
                  tab === item.id
                    ? 'border-[var(--ws-text)] text-[var(--ws-text)]'
                    : 'border-transparent text-[var(--ws-muted)] hover:text-[var(--ws-text)]',
                ].join(' ')}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-1">
            {tab === 'builtin' &&
              WIRING_PARTS.map((part) => (
                <div key={part.id}>
                  <div
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/wiring-part', part.id);
                      event.dataTransfer.effectAllowed = 'copy';
                    }}
                    title="拖到画布或点击右侧 + 添加"
                    className="flex cursor-grab items-center gap-1.5 rounded px-1 py-1 hover:bg-[var(--ws-hover)] active:cursor-grabbing"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedPart((current) => (current === part.id ? null : part.id))
                      }
                      aria-label={`展开 ${part.name}`}
                      className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-[3px] border border-[var(--ws-border)]/60 bg-black/30 p-0.5"
                    >
                      <PartVisual partId={part.id} variant="thumb" />
                    </button>
                    <button
                      type="button"
                      onClick={() => addPart(part.id)}
                      aria-label={`添加 ${part.name}`}
                      className="min-w-0 flex-1 truncate text-left text-[11px] text-[var(--ws-text)]"
                    >
                      {part.name}
                    </button>
                    <Plus size={11} className="shrink-0 text-[var(--ws-muted)]" />
                  </div>
                  {expandedPart === part.id && (
                    <p className="px-2 pb-1.5 text-[9px] leading-4 text-[var(--ws-muted)]">
                      {part.description}
                      <br />
                      {part.pads.length} 个焊盘
                    </p>
                  )}
                </div>
              ))}
            {tab === 'mine' && (
              <p className="px-2 py-3 text-[10px] leading-4 text-[var(--ws-muted)]">
                还没有自己的配件。登录后可创建和管理自己的配件。
              </p>
            )}
            {tab === 'public' && (
              <p className="px-2 py-3 text-[10px] leading-4 text-[var(--ws-muted)]">
                暂无公开配件。
              </p>
            )}
          </div>
        </aside>
      )}

      {/* 画布 */}
      <div
        ref={canvasRef}
        className="absolute inset-0 h-full w-full overflow-auto"
        style={{ paddingLeft: padLeft, paddingTop: CANVAS_TOP }}
      >
        <div
          style={{
            width: WIRING_CANVAS.width * zoom,
            height: WIRING_CANVAS.height * zoom + 24,
          }}
        >
          <div
            className="relative origin-top-left"
            style={{
              width: WIRING_CANVAS.width,
              height: WIRING_CANVAS.height,
              transform: `scale(${zoom})`,
            }}
            onPointerDown={(event) => {
              // 空白处按下：进入平移，拖动时滚动容器同步滚动
              if (event.target !== event.currentTarget || event.button !== 0) return;
              const container = canvasRef.current;
              if (!container) return;
              panRef.current = {
                x: event.clientX,
                y: event.clientY,
                left: container.scrollLeft,
                top: container.scrollTop,
              };
            }}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes('text/wiring-part')) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
            }}
            onDrop={(event) => {
              const partId = event.dataTransfer.getData('text/wiring-part');
              if (!partId) return;
              event.preventDefault();
              addPartAt(partId, toCanvas(event));
            }}
            onPointerMove={(event) => {
              const drag = dragRef.current;
              if (!drag) {
                if (pending) setCursor(toCanvas(event));
                return;
              }
              const point = toCanvas(event);
              if (!drag.pushed) {
                pushHistory();
                drag.pushed = true;
              }
              const placed = parts.find((part) => part.instanceId === drag.instanceId);
              const spec = placed ? PART_MAP[placed.partId] : null;
              if (!spec) return;
              setParts((prev) =>
                prev.map((part) =>
                  part.instanceId === drag.instanceId
                    ? {
                        ...part,
                        x: clamp(point.x - drag.offsetX, 0, WIRING_CANVAS.width - spec.width),
                        y: clamp(point.y - drag.offsetY, 0, WIRING_CANVAS.height - spec.height),
                      }
                    : part,
                ),
              );
            }}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onPointerLeave={() => {
              dragRef.current = null;
              setCursor(null);
            }}
          >
            <svg
              className="pointer-events-none absolute inset-0"
              width={WIRING_CANVAS.width}
              height={WIRING_CANVAS.height}
              viewBox={`0 0 ${WIRING_CANVAS.width} ${WIRING_CANVAS.height}`}
            >
              {wires.map((wire, index) => {
                const from = padPoint(wire.from);
                const to = padPoint(wire.to);
                if (!from || !to) return null;
                const path = wirePath(from, to, index);
                const bad = problemWires.has(wire.id);
                const color = bad ? '#ff8e8e' : netColor(from.pad.net);
                const mid = bezierMid(from, to, index);
                const active = hoverWire === wire.id;
                return (
                  <g
                    key={wire.id}
                    className="group/wire"
                    opacity={showProblemOnly && !bad ? 0.12 : 1}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (suppressClickRef.current) {
                        suppressClickRef.current = false;
                        return;
                      }
                      removeWire(wire.id);
                    }}
                    onPointerEnter={() => setHoverWire(wire.id)}
                    onPointerLeave={() =>
                      setHoverWire((current) => (current === wire.id ? null : current))
                    }
                  >
                    <path
                      d={path}
                      fill="none"
                      stroke="rgba(0,0,0,0.35)"
                      strokeWidth={3.2}
                      strokeLinecap="round"
                      className="pointer-events-none"
                    />
                    <path
                      d={path}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={14}
                      className="pointer-events-auto cursor-pointer"
                    />
                    <path
                      data-testid="sim-wire"
                      data-problem={bad ? 'true' : undefined}
                      d={path}
                      fill="none"
                      stroke={color}
                      strokeWidth={2}
                      strokeLinecap="round"
                      strokeDasharray={bad ? '5 4' : undefined}
                      className="pointer-events-none"
                    />
                    {/* 两端手柄：悬停时出现，拖动任意一端即可改接 */}
                    {(['from', 'to'] as const).map((end) => {
                      const anchor = end === 'from' ? from : to;
                      const other = end === 'from' ? to : from;
                      const dx = other.x - anchor.x;
                      const dy = other.y - anchor.y;
                      const length = Math.hypot(dx, dy) || 1;
                      const offset = Math.min(0.3, 15 / length);
                      const hx = anchor.x + dx * offset;
                      const hy = anchor.y + dy * offset;
                      const dragging = wireDrag?.wireId === wire.id && wireDrag.end === end;
                      return (
                        <g
                          key={end}
                          className={dragging ? undefined : 'opacity-0 transition-opacity group-hover/wire:opacity-100'}
                          style={{ opacity: dragging ? 1 : undefined }}
                        >
                          <circle
                            cx={hx}
                            cy={hy}
                            r={12}
                            fill="transparent"
                            className="pointer-events-auto cursor-grab active:cursor-grabbing"
                            onPointerDown={(event) => startWireDrag(event, wire, end)}
                            onClick={(event) => event.stopPropagation()}
                          />
                          <circle
                            cx={hx}
                            cy={hy}
                            r={4.5}
                            fill={color}
                            stroke="var(--ws-panel)"
                            strokeWidth={1.6}
                            className="pointer-events-none"
                          />
                        </g>
                      );
                    })}
                    {active && (
                      <foreignObject
                        x={mid.x - 30}
                        y={mid.y - 12}
                        width={60}
                        height={24}
                        className="pointer-events-auto"
                      >
                        <div className="flex h-6 w-[60px] items-center justify-center gap-1 rounded-md border border-[var(--ws-border)] bg-[var(--ws-panel)] shadow-[var(--ws-shadow)]">
                          <button
                            type="button"
                            aria-label="改接导线"
                            onClick={(event) => {
                              event.stopPropagation();
                              rewireWire(wire);
                            }}
                            className="rounded p-0.5 text-[var(--ws-muted)] transition-colors hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)]"
                          >
                            <RefreshCw size={10} />
                          </button>
                          <span className="h-3 w-px bg-[var(--ws-border)]" />
                          <button
                            type="button"
                            aria-label="删除导线"
                            onClick={(event) => {
                              event.stopPropagation();
                              removeWire(wire.id);
                            }}
                            className="rounded p-0.5 text-[var(--ws-muted)] transition-colors hover:bg-[var(--ws-hover)] hover:text-rose-300"
                          >
                            <Trash2 size={10} />
                          </button>
                        </div>
                      </foreignObject>
                    )}
                  </g>
                );
              })}

              {pendingPoint && cursor && (
                <path
                  d={`M ${pendingPoint.x} ${pendingPoint.y} L ${cursor.x} ${cursor.y}`}
                  fill="none"
                  stroke="#72b5fb"
                  strokeWidth={1.6}
                  strokeDasharray="5 5"
                  opacity={0.9}
                />
              )}

              {wireDrag &&
                (() => {
                  const wire = wires.find((item) => item.id === wireDrag.wireId);
                  if (!wire) return null;
                  const anchor = padPoint(wireDrag.end === 'from' ? wire.to : wire.from);
                  if (!anchor) return null;
                  return (
                    <path
                      d={`M ${anchor.x} ${anchor.y} L ${wireDrag.point.x} ${wireDrag.point.y}`}
                      fill="none"
                      stroke="#72b5fb"
                      strokeWidth={2}
                      strokeDasharray="6 4"
                      strokeLinecap="round"
                      opacity={0.95}
                    />
                  );
                })()}
            </svg>

            {parts.length === 0 && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <Cable size={26} className="text-[var(--ws-muted)]" />
                <p className="mt-2 text-xs text-[var(--ws-muted)]">画布是空的</p>
                <p className="mt-1 text-[10px] text-[var(--ws-muted)]">
                  从左侧点击配件加入画布，再依次点两个焊盘连线
                </p>
              </div>
            )}

            {parts.map((placed) => {
              const spec = PART_MAP[placed.partId];
              if (!spec) return null;
              const powered = isPowered(placed);
              return (
                <div
                  key={placed.instanceId}
                  data-testid={`part-${placed.instanceId}`}
                  className="group/part absolute select-none rounded-[10px] border border-[var(--ws-frame)] bg-[var(--ws-part-bg)] transition-colors hover:border-[var(--ws-muted)]/60"
                  style={{
                    left: placed.x,
                    top: placed.y,
                    width: spec.width,
                    height: spec.height,
                  }}
                >
                  {/* 板卡图像居中留边，焊盘落在模块边缘 */}
                  <div
                    className="absolute inset-[18%] cursor-grab rounded-[3px] active:cursor-grabbing"
                    style={{ filter: palette.board }}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      const point = toCanvas(event);
                      dragRef.current = {
                        instanceId: placed.instanceId,
                        offsetX: point.x - placed.x,
                        offsetY: point.y - placed.y,
                        pushed: false,
                      };
                    }}
                  >
                    <PartVisual partId={placed.partId} />
                  </div>

                  {powered && (
                    <span
                      aria-label="已供电"
                      className="pointer-events-none absolute left-1.5 top-1.5 h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]"
                    />
                  )}

                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      removePart(placed.instanceId);
                    }}
                    aria-label={`删除 ${spec.name}`}
                    className="absolute -right-2 -top-2 z-30 rounded-full bg-[var(--ws-panel)] p-0.5 text-[var(--ws-muted)] opacity-50 shadow-sm transition-opacity hover:bg-[var(--ws-hover)] hover:text-rose-300 group-hover/part:opacity-100"
                  >
                    <X size={9} />
                  </button>

                  {spec.pads.map((pad) => {
                    const key = `${placed.instanceId}:${pad.id}`;
                    const connected = connectedKeys.has(key);
                    const active =
                      pending?.instanceId === placed.instanceId && pending.padId === pad.id;
                    const padX = placed.mirror ? 100 - pad.x : pad.x;
                    const anchor = padAnchor({ x: padX, y: pad.y });
                    const vertical = anchor === 'left' || anchor === 'right';
                    return (
                      <button
                        key={pad.id}
                        type="button"
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={(event) => {
                          event.stopPropagation();
                          handlePadClick(placed.instanceId, pad.id);
                        }}
                        aria-label={`${spec.name} ${pad.label}`}
                        data-testid={`pad-${placed.instanceId}-${pad.id}`}
                        title={`${spec.name} ${pad.label} · ${pad.net}`}
                        style={{ left: `${padX}%`, top: `${pad.y}%` }}
                        className="absolute z-20 -translate-x-1/2 -translate-y-1/2 p-1"
                      >
                        <span
                          className={[
                            'block rounded-[1px] bg-gradient-to-b from-[#f8e3a8] via-[#d8b463] to-[#96702f] shadow-[0_1px_1.5px_rgba(0,0,0,0.6)] ring-1',
                            connected
                              ? 'ring-[#7ee2a8]/80'
                              : active
                                ? 'ring-cyan-300'
                                : 'ring-[#6b5327]/90',
                          ].join(' ')}
                          style={{ width: vertical ? 7 : 13, height: vertical ? 13 : 7 }}
                        />
                        {active && (
                          <span className="pointer-events-none absolute inset-0 animate-ping rounded-full border border-cyan-300/70" />
                        )}
                        <span
                          className={[
                            'pointer-events-none absolute whitespace-nowrap text-[7px] leading-none',
                            connected ? 'text-[#7ee2a8]' : active ? 'text-cyan-200' : 'text-[var(--ws-muted)]',
                            anchor === 'above'
                              ? 'bottom-full left-1/2 mb-0.5 -translate-x-1/2'
                              : anchor === 'left'
                                ? 'right-full top-1/2 mr-1 -translate-y-1/2'
                                : anchor === 'right'
                                  ? 'left-full top-1/2 ml-1 -translate-y-1/2'
                                  : 'left-1/2 top-full mt-0.5 -translate-x-1/2',
                          ].join(' ')}
                        >
                          {pad.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 缩放与主题 */}
      <div
        onClick={(event) => event.stopPropagation()}
        className="absolute bottom-3 right-3 z-40 flex items-center gap-0.5 rounded-md border border-[var(--ws-border)] bg-[var(--ws-panel)] px-1 py-1 shadow-[var(--ws-shadow)]"
      >
        <button
          type="button"
          onClick={() => {
            manualZoomRef.current = true;
            setZoom((value) => clamp(Number((value - 0.1).toFixed(2)), MIN_ZOOM, MAX_ZOOM));
          }}
          aria-label="缩小画布"
          className="rounded p-1 text-[var(--ws-muted)] transition-colors hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)]"
        >
          <ZoomOut size={12} />
        </button>
        <span
          data-testid="sim-zoom"
          className="w-9 text-center font-mono text-[10px] text-[var(--ws-muted)]"
        >
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => {
            manualZoomRef.current = true;
            setZoom((value) => clamp(Number((value + 0.1).toFixed(2)), MIN_ZOOM, MAX_ZOOM));
          }}
          aria-label="放大画布"
          className="rounded p-1 text-[var(--ws-muted)] transition-colors hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)]"
        >
          <ZoomIn size={12} />
        </button>
        <button
          type="button"
          onClick={() => {
            manualZoomRef.current = true;
            if (!fitView(parts)) setZoom(fitZoomFor(parts));
          }}
          aria-label="适应画布"
          className="rounded p-1 text-[var(--ws-muted)] transition-colors hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)]"
        >
          <Maximize2 size={12} />
        </button>
        <button
          type="button"
          onClick={() => {
            setSoundOn((value) => {
              if (value && typeof window !== 'undefined') window.speechSynthesis?.cancel();
              return !value;
            });
          }}
          aria-label={soundOn ? '关闭语音提示' : '开启语音提示'}
          aria-pressed={soundOn}
          className="rounded p-1 text-[var(--ws-muted)] transition-colors hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)]"
        >
          {soundOn ? <Volume2 size={12} /> : <VolumeX size={12} />}
        </button>
        <button
          type="button"
          onClick={() => setLight((value) => !value)}
          aria-label="暗色模式"
          aria-pressed={!light}
          className="rounded p-1 text-[var(--ws-muted)] transition-colors hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)]"
        >
          {light ? <Sun size={12} /> : <Moon size={12} />}
        </button>
      </div>

      {/* 操作提示 */}
      {notice && (
        <p className="pointer-events-none absolute bottom-14 left-1/2 z-40 w-max max-w-[calc(100%-24px)] -translate-x-1/2 rounded-md border border-[var(--ws-border)] bg-[var(--ws-panel)] px-3 py-1.5 text-[10px] text-[var(--ws-text)] shadow-[var(--ws-shadow)]">
          {notice}
        </p>
      )}

      {/* 接错线告警：短路/电源冲突触发爆炸闪光，普通错接只弹提示 */}
      {alarm && (
        <div
          key={alarm.id}
          role="alert"
          aria-label={alarm.title}
          className="pointer-events-none absolute inset-0 z-[45] overflow-hidden"
        >
          {alarm.level === 'danger' && (
            <>
              <div
                className="ws-blast absolute left-1/2 top-1/2 h-[160%] w-[160%] -translate-x-1/2 -translate-y-1/2"
                style={{
                  background:
                    'radial-gradient(circle, rgba(255,186,92,0.62) 0%, rgba(255,120,48,0.42) 26%, rgba(255,72,32,0.18) 48%, rgba(255,60,20,0) 72%)',
                }}
              />
              <div className="ws-blast absolute left-1/2 top-1/2 h-[70%] w-[70%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(255,245,214,0.85)_0%,rgba(255,168,64,0.45)_38%,rgba(255,96,32,0)_70%)]" />
            </>
          )}
          <div className="absolute inset-x-0 bottom-16 flex justify-center px-4">
            <div
              className={[
                'ws-alert flex items-start gap-2 rounded-lg border px-4 py-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.5)] backdrop-blur-sm',
                alarm.level === 'danger'
                  ? 'border-[#ff8e5a]/70 bg-[#3a1a12]/90 text-[#ffd0b0]'
                  : 'border-[#f8cf83]/60 bg-[#2a220f]/90 text-[#f8cf83]',
              ].join(' ')}
            >
              {alarm.level === 'danger' ? <XCircle size={16} /> : <TriangleAlert size={16} />}
              <div>
                <p className="text-sm font-semibold tracking-wide">{alarm.title}</p>
                <p className="mt-0.5 text-[11px] opacity-85">{alarm.detail}</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {pendingPoint && (
        <div className="pointer-events-none absolute left-1/2 top-2 z-30 w-max max-w-[calc(100%-24px)] -translate-x-1/2 rounded-full border border-[#72b5fb]/40 bg-[var(--ws-panel)] px-3 py-1 text-[10px] text-[#72b5fb] shadow-[var(--ws-shadow)]">
          已选 {pendingPoint.spec.name} {pendingPoint.pad.label}，点按另一个焊盘完成连线
        </div>
      )}

      {/* 端口 / 负载浮层 */}
      {tools && (
        <div
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={(event) => {
            event.stopPropagation();
            setTools(null);
          }}
        >
          <div
            role="dialog"
            aria-label={tools === 'ports' ? '飞控端口资源' : '电池负载计算'}
            onClick={(event) => event.stopPropagation()}
            className="max-h-full w-[560px] overflow-y-auto rounded-xl border border-[var(--ws-border)] bg-[var(--ws-panel)] p-4 shadow-[var(--ws-shadow)]"
          >
            <div className="flex items-center justify-between">
              <p className="text-xs text-[var(--ws-text)]">
                {tools === 'ports' ? '飞控端口资源' : '电池负载计算'}
              </p>
              <button
                type="button"
                onClick={() => setTools(null)}
                aria-label="关闭浮层"
                className="rounded p-0.5 text-[var(--ws-muted)] hover:bg-[var(--ws-hover)] hover:text-[var(--ws-text)]"
              >
                <X size={12} />
              </button>
            </div>

            {tools === 'ports' ? (
              <table className="mt-2 w-full text-left text-[10px]">
                <thead>
                  <tr className="text-[var(--ws-muted)]">
                    <th className="pb-1 font-normal">端口</th>
                    <th className="pb-1 font-normal">类型</th>
                    <th className="pb-1 font-normal">连接</th>
                    <th className="pb-1 text-right font-normal">状态</th>
                  </tr>
                </thead>
                <tbody>
                  {portRows.map((row) => (
                    <tr key={row.port.id} className="border-t border-[var(--ws-border)]/60 align-top">
                      <td className="py-1.5 pr-2">
                        <span className="font-mono text-[var(--ws-text)]">{row.port.label}</span>
                        <span className="mt-0.5 block text-[9px] text-[var(--ws-muted)]">
                          {row.port.note}
                        </span>
                      </td>
                      <td className="py-1.5 pr-2 text-[var(--ws-muted)]">{row.port.type}</td>
                      <td
                        className={[
                          'py-1.5 pr-2',
                          row.status === 'conflict' ? 'text-[#ff8e8e]' : 'text-[var(--ws-text)]',
                        ].join(' ')}
                      >
                        {row.detail}
                      </td>
                      <td className="py-1.5 text-right">
                        <span
                          className={[
                            'inline-block rounded border px-1 py-0.5 text-[9px]',
                            row.status === 'conflict'
                              ? 'border-rose-400/30 bg-rose-400/10 text-rose-300'
                              : row.status === 'used'
                                ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                                : 'border-[var(--ws-border)]/70 bg-[var(--ws-hover)] text-[var(--ws-muted)]',
                          ].join(' ')}
                        >
                          {row.status === 'conflict' ? '冲突' : row.status === 'used' ? '占用' : '空闲'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="mt-2">
                <div className="grid gap-1.5 sm:grid-cols-3">
                  <div className="rounded-lg border border-[var(--ws-border)]/70 px-2.5 py-1.5">
                    <span className="block text-[9px] text-[var(--ws-muted)]">电池端电流</span>
                    <b className="font-mono text-[13px] font-medium text-[var(--ws-text)]">
                      {budget.batteryA.toFixed(2)} A
                    </b>
                    <span className="block text-[9px] text-[var(--ws-muted)]">
                      峰值 {budget.batteryPeakA.toFixed(2)} A
                    </span>
                  </div>
                  <div className="rounded-lg border border-[var(--ws-border)]/70 px-2.5 py-1.5">
                    <span className="block text-[9px] text-[var(--ws-muted)]">5V 负载</span>
                    <b className="font-mono text-[13px] font-medium text-[var(--ws-text)]">
                      {budget.fiveVoltA.toFixed(2)} A
                    </b>
                    <span className="block text-[9px] text-[var(--ws-muted)]">
                      峰值 {budget.fiveVoltPeakA.toFixed(2)} A
                    </span>
                  </div>
                  <div className="rounded-lg border border-[var(--ws-border)]/70 px-2.5 py-1.5">
                    <span className="block text-[9px] text-[var(--ws-muted)]">航电续航</span>
                    <b className="font-mono text-[13px] font-medium text-[var(--ws-text)]">
                      {budget.flightMinutes > 0 ? `${budget.flightMinutes} min` : '—'}
                    </b>
                    <span className="block text-[9px] text-[var(--ws-muted)]">按 80% 可用容量</span>
                  </div>
                </div>

                <div className="mt-2">
                  <div className="flex items-center justify-between text-[9px] text-[var(--ws-muted)]">
                    <span>飞控 BEC 5V 余量（3A）</span>
                    <span className={budget.becUsage > 1 ? 'text-[#ff8e8e]' : ''}>
                      {Math.round(budget.becUsage * 100)}%
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--ws-hover)]">
                    <div
                      className={[
                        'h-full rounded-full transition-all duration-300',
                        budget.becUsage > 1
                          ? 'bg-rose-400'
                          : budget.becUsage > 0.75
                            ? 'bg-amber-400'
                            : 'bg-emerald-400',
                      ].join(' ')}
                      style={{ width: `${Math.min(100, budget.becUsage * 100)}%` }}
                    />
                  </div>
                </div>

                {budget.loads.length > 0 && (
                  <table className="mt-2 w-full text-left text-[10px]">
                    <thead>
                      <tr className="text-[var(--ws-muted)]">
                        <th className="pb-1 font-normal">设备</th>
                        <th className="pb-1 font-normal">电源轨</th>
                        <th className="pb-1 text-right font-normal">典型 A</th>
                        <th className="pb-1 text-right font-normal">峰值 A</th>
                      </tr>
                    </thead>
                    <tbody>
                      {budget.loads.map((load, index) => (
                        <tr
                          key={`${load.partId}-${index}`}
                          className="border-t border-[var(--ws-border)]/60 text-[var(--ws-text)]"
                        >
                          <td className="py-1">{load.name}</td>
                          <td className="py-1 text-[var(--ws-muted)]">{load.rail}</td>
                          <td className="py-1 text-right font-mono">{load.typicalA.toFixed(2)}</td>
                          <td className="py-1 text-right font-mono">{load.peakA.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {budget.warnings.length > 0 ? (
                  <ul className="mt-2 space-y-1">
                    {budget.warnings.map((warning) => (
                      <li
                        key={warning}
                        className="rounded border border-amber-400/25 bg-amber-400/5 px-2 py-1 text-[10px] leading-4 text-amber-200"
                      >
                        {warning}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 flex items-center gap-1 text-[10px] text-emerald-300">
                    <CheckCircle2 size={11} />
                    电源余量与电池放电能力均在安全范围
                  </p>
                )}
                <p className="mt-2 text-[9px] leading-4 text-[var(--ws-muted)]">
                  6S · 22.2V · 1300mAh · 100C；仅统计航电负载，不含动力电机推力电流。
                </p>
              </div>
            )}
          </div>
        </div>
      )}
      </div>
    </div>
  );
}
