import { Canvas, useFrame } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import {
  BookOpen,
  Boxes,
  ChevronLeft,
  ChevronRight,
  Compass,
  FoldHorizontal,
  Home,
  Info,
  MousePointerClick,
  RotateCw,
  UnfoldHorizontal,
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MathUtils, Vector3 } from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { gainXp, recordDiscovery } from '../api/user';
import { loadLabView, saveLabView, type LabViewSnapshot } from '../lib/labView';
import PrinciplePanel from '../components/lab/PrinciplePanel';
import PrincipleOverlay from '../components/lab/PrincipleOverlay';
import PartDetailCard from '../components/lab/PartDetailCard';
import TourPanel from '../components/lab/TourPanel';
import TourOverlay from '../components/lab/TourOverlay';
import LabGuide, { GUIDE_STEPS } from '../components/lab/LabGuide';
import { DroneModel, PART_FOCUS_POINTS, type FrameSubPart, type PartId, type PartSelectInfo } from '../components/lab/DroneModel';
import {
  PRINCIPLES,
  defaultPrincipleViewId,
  principleAnimScene,
  principleSceneAt,
  type PrincipleSceneView,
} from '../data/labPrinciples';
import { MODEL, MODEL_SPECS } from '../data/labSpecs';
import { EXPLODE_LAYERS, EXPLODE_LEVEL_MAX, layerName } from '../data/labLayers';
import { LAB_PARTS, PART_GROUPS, PART_TOTAL, findPart } from '../data/labParts';
import { TOUR_STEPS, TOUR_STEP_MS, type TourStep } from '../data/labTour';
import { mockKnowledge } from '../data/mockKnowledge';
import { useAppStore } from '../store/useAppStore';

/**
 * 3D 实验室 · 交互拆解台
 * 按实机四旋翼结构搭建的程序化模型：
 * 上下碳板机架、碳管折叠机臂（带快拆夹块）、臂端圆形减重孔支架、CNC 镂空电机座、
 * U8 级外转子电机、折叠两叶桨（支持收拢/展开）、黑色 Cube 飞控与红色机载计算机、浅灰圆盘 GPS 长桅杆、
 * 机腹单包 LiPo 与四条红黑条纹斜撑起落架。
 * 四支螺旋桨各自对应一个教学锚点，电机、飞控、机载计算机、GPS、电池、电池仓、电台另有独立锚点。
 *
 * 界面分三层：左侧型号与规格、舞台上的模式胶囊、右侧部件清单。
 * 拆解视图、自动旋转、导览与原理六页均已可用。
 * 进入导览或原理模式后，左侧型号抬头与规格列让位给卡片，拆解按钮置灰。
 */

const PART_CONFIG: { id: PartId; label: string; hint: string }[] = [
  { id: 'prop_fr', label: '前右桨', hint: '点击前右桨叶' },
  { id: 'prop_fl', label: '前左桨', hint: '点击前左桨叶' },
  { id: 'prop_br', label: '后右桨', hint: '点击后右桨叶' },
  { id: 'prop_bl', label: '后左桨', hint: '点击后左桨叶' },
  { id: 'motor_01', label: '电机', hint: '点击电机本体' },
  { id: 'fc_01', label: '飞控', hint: '点击黑色飞控盒' },
  { id: 'computer_01', label: '机载计算机', hint: '点击红色模块' },
  { id: 'gps_01', label: 'GPS', hint: '点击顶部蘑菇天线' },
  { id: 'battery_01', label: '动力电池', hint: '点击机腹电池包' },
  { id: 'bay_01', label: '电池仓', hint: '点击电池托板与围框' },
  { id: 'radio_01', label: '数传电台', hint: '点击机腹电台模块' },
  { id: 'vtx_01', label: '图传', hint: '点击机腹图传模块与天线' },
  { id: 'rx_01', label: '遥控接收机', hint: '点击尾部双天线模块' },
  { id: 'esc_01', label: '电调', hint: '点击机腹散热齿模块' },
  { id: 'pm_01', label: '电源模块', hint: '点击飞控旁绿色小板' },
  { id: 'frame_01', label: '机架与机臂', hint: '点击碳板机身或折叠机臂' },
  { id: 'landing_01', label: '起落架', hint: '点击四条斜撑起落架' },
];

/** 爆炸视图标签用的短名：直接用图例里的标签，避免长标题互相遮挡 */
const PART_LABELS: Partial<Record<PartId, string>> = Object.fromEntries(
  PART_CONFIG.map((part) => [part.id, part.label]),
);

/** 部件对应的原理课：详情卡里作为「相应原理入口」，没有对应课的部件不显示 */
const PART_LESSONS: Partial<Record<PartId, { id: string; label: string }[]>> = {
  prop_fr: [{ id: 'lift', label: '桨叶升力课' }],
  prop_fl: [{ id: 'lift', label: '桨叶升力课' }],
  prop_br: [{ id: 'lift', label: '桨叶升力课' }],
  prop_bl: [{ id: 'lift', label: '桨叶升力课' }],
  motor_01: [{ id: 'commutation', label: '电机换相课' }],
  esc_01: [{ id: 'pwm', label: '电调 PWM 课' }],
  battery_01: [{ id: 'power', label: '电池分电课' }],
  bay_01: [{ id: 'power', label: '电池分电课' }],
  pm_01: [{ id: 'power', label: '电池分电课' }],
  fc_01: [{ id: 'attitude', label: '姿态闭环课' }],
  gps_01: [{ id: 'gnss', label: 'GPS 定位课' }],
  vtx_01: [{ id: 'link', label: '图传链路课' }],
  gimbal_01: [{ id: 'gimbal', label: '云台增稳课' }],
  frame_01: [{ id: 'frame', label: '机架刚度课' }],
};

/** 机架子项的世界坐标焦点：与模型 [0, -0.72, 0]、scale 1.35 对应 */
const FRAME_SUBPART_POINTS: Record<FrameSubPart, [number, number, number]> = {
  topPlate: [0, -0.17, 0.03],
  bottomPlate: [0, -0.44, 0.03],
  arms: [1.28, -0.42, 1.28],
  fasteners: [0, -0.25, 0],
};

/** 常用视角：等轴 / 前 / 侧 / 顶 / 后 / 斜俯，一键切到便于讲解的角度 */
const VIEWS: { label: string; position: [number, number, number] }[] = [
  { label: '等轴', position: [5.4, 3.7, 6.7] },
  { label: '前视', position: [0, 0.9, 8.6] },
  { label: '侧视', position: [8.6, 0.9, 0] },
  { label: '俯视', position: [0.01, 9.0, 0.01] },
  { label: '后视', position: [0, 0.9, -8.6] },
  // 较高的四分之三视角：机架上下碳板与四臂布局同时看得清
  { label: '斜俯', position: [4.8, 6.4, 4.8] },
];

/** 相机初始参数：必须是稳定引用，否则每次重渲染都会把视角预设覆盖回默认值 */
const CAMERA = { position: [5.4, 3.7, 6.7] as [number, number, number], fov: 40 };

/** 观察点略低于机体中心：让模型整体在画面上抬，给底部胶囊留出干净的底色带 */
const TARGET: [number, number, number] = [0, -0.28, 0];

const pillBase =
  'inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12px] transition-colors';

/** 导览镜头补间时长（秒）：比拆解略长，讲解时镜头滑动要稳 */
const TOUR_DURATION = 0.9;

/** 新手引导：没看过时首次进入自动打开，看过写本地，之后可从标题行的「引导」重开 */
const GUIDE_KEY = 'dfsils.lab-guide.v1';

const hasSeenGuide = (): boolean => {
  try {
    return window.localStorage.getItem(GUIDE_KEY) === 'done';
  } catch {
    return false;
  }
};

const markGuideSeen = (): void => {
  try {
    window.localStorage.setItem(GUIDE_KEY, 'done');
  } catch {
    // 无痕模式忽略：本次会话仍能正常关闭引导
  }
};

/** 探索进度：原理与导览的浏览记录（部件记录沿用 store 里的 discoveredPartIds） */
const PROGRESS_KEY = 'dfsils.lab-progress.v1';

interface LabProgress {
  principles: string[];
  tours: number[];
}

const loadLabProgress = (): LabProgress => {
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (!raw) return { principles: [], tours: [] };
    const parsed = JSON.parse(raw) as Partial<LabProgress>;
    return {
      principles: Array.isArray(parsed.principles)
        ? parsed.principles.filter((id): id is string => typeof id === 'string')
        : [],
      tours: Array.isArray(parsed.tours)
        ? parsed.tours.filter((index): index is number => typeof index === 'number')
        : [],
    };
  } catch {
    return { principles: [], tours: [] };
  }
};

const saveLabProgress = (progress: LabProgress): void => {
  try {
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // 存不下就只保留在内存里，不影响浏览
  }
};

/** 拆解时相机后退的补间时长（秒） */
const DOLLY_DURATION = 0.6;

const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/**
 * 导览镜头：步骤切换时把相机与观察点补间到该步的机位。
 * 只在步骤变化时补间，完成后停手，避免每帧覆盖用户的手动调整。
 */
function TourCamera({
  step,
  controlsRef,
}: {
  step: TourStep | null;
  controlsRef: React.RefObject<OrbitControlsImpl>;
}) {
  const tween = useRef({
    active: false,
    elapsed: 0,
    fromPosition: new Vector3(),
    fromTarget: new Vector3(),
  });
  const lastStepId = useRef<string | null>(null);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!step) {
      lastStepId.current = null;
      return;
    }
    if (!controls || lastStepId.current === step.id) return;
    lastStepId.current = step.id;
    tween.current = {
      active: true,
      elapsed: 0,
      fromPosition: controls.object.position.clone(),
      fromTarget: controls.target.clone(),
    };
  }, [step, controlsRef]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    const state = tween.current;
    if (!controls || !step || !state.active) return;

    state.elapsed = Math.min(TOUR_DURATION, state.elapsed + delta);
    const progress = easeInOutCubic(state.elapsed / TOUR_DURATION);

    controls.object.position.lerpVectors(
      state.fromPosition,
      new Vector3(...step.camera),
      progress,
    );
    controls.target.lerpVectors(state.fromTarget, new Vector3(...step.target), progress);
    controls.update();

    if (state.elapsed >= TOUR_DURATION) state.active = false;
  });

  return null;
}

/**
 * 拆解镜头：展开时相机后退一档，给四支桨外扩后的整机留出画幅；合拢时退回。
 * 只在开关切换时补间，避免每帧和用户的手动缩放抢。
 */
function ExplodeDolly({
  active,
  controlsRef,
}: {
  active: boolean;
  controlsRef: React.RefObject<OrbitControlsImpl>;
}) {
  const state = useRef({ active: false, elapsed: 0, from: 0, to: 0 });
  const lastActive = useRef(active);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || lastActive.current === active) return;
    lastActive.current = active;
    const current = controls.object.position.distanceTo(controls.target);
    state.current = {
      active: true,
      elapsed: 0,
      from: current,
      to: active ? current * 1.24 : current / 1.24,
    };
  }, [active, controlsRef]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    const tween = state.current;
    if (!controls || !tween.active) return;

    tween.elapsed = Math.min(DOLLY_DURATION, tween.elapsed + delta);
    const progress = easeInOutCubic(tween.elapsed / DOLLY_DURATION);
    const distance = tween.from + (tween.to - tween.from) * progress;
    const offset = controls.object.position
      .clone()
      .sub(controls.target)
      .setLength(distance);
    controls.object.position.copy(controls.target).add(offset);
    controls.update();

    if (tween.elapsed >= DOLLY_DURATION) tween.active = false;
  });

  return null;
}

/** 部件特写：推近到该部件，距离与补间时长都短于导览，点一下就有反馈 */
const FOCUS_DISTANCE = 4.4;
const FOCUS_DURATION = 0.72;

/** 入场镜头时长（秒）：首屏从略远处缓入，给页面一个自然的推近起势 */
const INTRO_DURATION = 1.2;

/**
 * 入场镜头：挂载时把相机后撤一档再缓推回默认机位。
 * 用户一旦拖动、缩放或进入其它模式就立刻停手，不与后续补间抢镜头。
 */
function IntroDolly({
  active,
  controlsRef,
}: {
  active: boolean;
  controlsRef: React.RefObject<OrbitControlsImpl>;
}) {
  const done = useRef(false);
  const state = useRef({ elapsed: 0, from: new Vector3() });

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || done.current) return;
    state.current.from
      .copy(controls.object.position)
      .sub(controls.target)
      .multiplyScalar(1.14)
      .add(controls.target);
    controls.object.position.copy(state.current.from);
    controls.update();

    const stop = () => {
      done.current = true;
    };
    controls.addEventListener('start', stop);
    return () => controls.removeEventListener('start', stop);
  }, [controlsRef]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    if (!controls || done.current) return;
    if (active) {
      done.current = true;
      return;
    }
    state.current.elapsed = Math.min(INTRO_DURATION, state.current.elapsed + delta);
    const progress = easeInOutCubic(state.current.elapsed / INTRO_DURATION);
    controls.object.position.lerpVectors(
      state.current.from,
      new Vector3(...CAMERA.position),
      progress,
    );
    controls.update();
    if (state.current.elapsed >= INTRO_DURATION) done.current = true;
  });

  return null;
}

/**
 * 部件特写镜头：选中部件时把相机沿当前视线推近到该部件，
 * 关闭详情卡后回到进入特写前的机位；重复选同一部件不会反复推。
 * 原理课期间（hold）不做任何补间，避免把课程镜头拉走。
 */
function FocusCamera({
  anchor,
  controlsRef,
  hold = false,
  skipInitial = false,
}: {
  anchor: [number, number, number] | null;
  controlsRef: React.RefObject<OrbitControlsImpl>;
  hold?: boolean;
  /** 从会话快照恢复时，首次不推近，保留恢复的机位 */
  skipInitial?: boolean;
}) {
  const tween = useRef({
    active: false,
    elapsed: 0,
    fromPosition: new Vector3(),
    fromTarget: new Vector3(),
    toPosition: new Vector3(),
    toTarget: new Vector3(),
  });
  /** 进入特写前的机位，关闭时用它复位 */
  const restore = useRef<{ position: Vector3; target: Vector3 } | null>(null);
  const lastKey = useRef<string | null | undefined>(undefined);
  const skippedInitial = useRef(false);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    // 原理课打开时按住特写：课程的机位由页面记录与恢复，不被自动回位打断
    if (hold) return;
    const key = anchor ? anchor.join(',') : null;
    // 快照恢复的首帧只登记当前选中项，不推镜，避免覆盖恢复的机位
    if (skipInitial && !skippedInitial.current) {
      skippedInitial.current = true;
      lastKey.current = key;
      return;
    }
    if (key === lastKey.current) return;
    lastKey.current = key;

    const state = tween.current;
    state.active = true;
    state.elapsed = 0;
    state.fromPosition.copy(controls.object.position);
    state.fromTarget.copy(controls.target);

    if (anchor) {
      if (!restore.current) {
        restore.current = {
          position: controls.object.position.clone(),
          target: controls.target.clone(),
        };
      }
      const part = new Vector3(...anchor);
      const direction = controls.object.position.clone().sub(controls.target).normalize();
      state.toTarget.copy(part);
      state.toPosition.copy(part).add(direction.multiplyScalar(FOCUS_DISTANCE));
      return;
    }

    // 关闭详情卡：回到进入特写前的机位；没有记录就停在原地
    if (!restore.current) {
      state.active = false;
      return;
    }
    state.toPosition.copy(restore.current.position);
    state.toTarget.copy(restore.current.target);
    restore.current = null;
  }, [anchor, controlsRef, hold]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    const state = tween.current;
    if (!controls || !state.active) return;

    state.elapsed = Math.min(FOCUS_DURATION, state.elapsed + delta);
    const progress = easeInOutCubic(state.elapsed / FOCUS_DURATION);

    controls.object.position.lerpVectors(state.fromPosition, state.toPosition, progress);
    controls.target.lerpVectors(state.fromTarget, state.toTarget, progress);
    controls.update();

    if (state.elapsed >= FOCUS_DURATION) state.active = false;
  });

  return null;
}

/** 课程镜头补间时长（秒）：比部件特写略短，切子视图不拖沓 */
const PRINCIPLE_DURATION = 0.8;

/**
 * 课程镜头：进入课程或切换子视图时，把相机推到该视图配置的机位。
 * 退出课程后的回位交给 ViewRestore，这里只处理有配置的情况。
 */
function PrincipleCamera({
  scene,
  sceneKey,
  controlsRef,
}: {
  scene: PrincipleSceneView | null;
  sceneKey: string;
  controlsRef: React.RefObject<OrbitControlsImpl>;
}) {
  const tween = useRef({
    active: false,
    elapsed: 0,
    fromPosition: new Vector3(),
    fromTarget: new Vector3(),
    toPosition: new Vector3(),
    toTarget: new Vector3(),
  });
  /** 配置对象来自常量表，用 ref 读最新值，避免因引用变化重启补间 */
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  useEffect(() => {
    const controls = controlsRef.current;
    const next = sceneRef.current;
    if (!controls || !next) return;
    const state = tween.current;
    state.active = true;
    state.elapsed = 0;
    state.fromPosition.copy(controls.object.position);
    state.fromTarget.copy(controls.target);
    state.toPosition.set(...next.camera);
    state.toTarget.set(...next.target);
  }, [sceneKey, controlsRef]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    const state = tween.current;
    if (!controls || !state.active) return;
    state.elapsed = Math.min(PRINCIPLE_DURATION, state.elapsed + delta);
    const progress = easeInOutCubic(state.elapsed / PRINCIPLE_DURATION);
    controls.object.position.lerpVectors(state.fromPosition, state.toPosition, progress);
    controls.target.lerpVectors(state.fromTarget, state.toTarget, progress);
    controls.update();
    if (state.elapsed >= PRINCIPLE_DURATION) state.active = false;
  });

  return null;
}

/**
 * 原理课退出后的回位：把镜头补间回进入课程前记录的机位。
 * 只负责相机，拆解状态与选中的部件由页面自己保持。
 */
function ViewRestore({
  request,
  controlsRef,
}: {
  request: { position: [number, number, number]; target: [number, number, number]; id: number } | null;
  controlsRef: React.RefObject<OrbitControlsImpl>;
}) {
  const state = useRef({
    active: false,
    elapsed: 0,
    fromPosition: new Vector3(),
    fromTarget: new Vector3(),
  });
  const lastId = useRef(0);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls || !request || request.id === lastId.current) return;
    lastId.current = request.id;
    state.current = {
      active: true,
      elapsed: 0,
      fromPosition: controls.object.position.clone(),
      fromTarget: controls.target.clone(),
    };
  }, [request, controlsRef]);

  useFrame((_, delta) => {
    const controls = controlsRef.current;
    const tween = state.current;
    if (!controls || !request || !tween.active) return;

    tween.elapsed = Math.min(DOLLY_DURATION, tween.elapsed + delta);
    const progress = easeInOutCubic(tween.elapsed / DOLLY_DURATION);
    controls.object.position.lerpVectors(
      tween.fromPosition,
      new Vector3(...request.position),
      progress,
    );
    controls.target.lerpVectors(tween.fromTarget, new Vector3(...request.target), progress);
    controls.update();

    if (tween.elapsed >= DOLLY_DURATION) tween.active = false;
  });

  return null;
}

/**
 * 会话恢复：从其它页面回到 /lab 时，把相机直接放回离开前的机位。
 * 只执行一次，之后交给 OrbitControls 与各段补间。
 */
function SnapshotCamera({
  view,
  controlsRef,
}: {
  view: { position: [number, number, number]; target: [number, number, number] } | null;
  controlsRef: React.RefObject<OrbitControlsImpl>;
}) {
  const done = useRef(false);

  useEffect(() => {
    const controls = controlsRef.current;
    if (done.current || !controls || !view) return;
    controls.object.position.set(...view.position);
    controls.target.set(...view.target);
    controls.update();
    done.current = true;
  }, [view, controlsRef]);

  return null;
}

export default function Lab() {
  const navigate = useNavigate();
  /** 会话快照：从 PID 实验台等页面返回时恢复拆解、选件、机位与课程参数 */
  const [snapshot] = useState(() => loadLabView());
  const activePartId = useAppStore((s) => s.activePartId);
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const addXp = useAppStore((s) => s.addXp);
  const userId = useAppStore((s) => s.userId);
  const setUser = useAppStore((s) => s.setUser);
  const discoveredPartIds = useAppStore((s) => s.discoveredPartIds);
  const markDiscovered = useAppStore((s) => s.markDiscovered);
  const [hovered, setHovered] = useState<string | null>(null);
  /** 3D 点选的具体位置：单台电机、机架子件据此对位；清单点选时为 null */
  const [focusPoint, setFocusPoint] = useState<[number, number, number] | null>(null);
  /** 机架点中的子项：详情卡高亮，点子项时也用它改镜头焦点 */
  const [framePart, setFramePart] = useState<FrameSubPart | null>(null);
  /** 拆解层位：0 完整装配，12 全部展开；逐层步进与键盘操作都改这一个值 */
  const [explodeLevel, setExplodeLevel] = useState(() => snapshot?.explodeLevel ?? 0);
  /** 有任一层的打开动作即视为拆解态：控制镜头后退、标签、热点与清单让位 */
  const exploded = explodeLevel > 0;
  const [autoRotate, setAutoRotate] = useState(() => snapshot?.autoRotate ?? false);
  const [propsFolded, setPropsFolded] = useState(() => snapshot?.folded ?? false);
  /** 原理页：null 表示未进入原理模式；进入后拆解与导览互斥禁用 */
  const [principleId, setPrincipleId] = useState<string | null>(null);
  /** 每门课上次调到的参数：返回 /lab 后再次进课沿用，不回到默认值 */
  const [courseValues, setCourseValues] = useState<Record<string, number>>(
    () => snapshot?.courseValues ?? {},
  );
  /** 原理滑条值：提升到页面，3D 场景内的教学标注才能随滑条实时变化 */
  const [principleValue, setPrincipleValue] = useState(
    () =>
      snapshot?.courseValues?.lift ??
      PRINCIPLES.find((item) => item.id === 'lift')?.slider?.initial ??
      0,
  );
  /** 课内子视图：由面板上报，3D 相机按它取对应的机位 */
  const [principleView, setPrincipleView] = useState<string | null>(null);
  /** 3D 教学标注的文字开关：关掉后只留箭头与线条 */
  const [overlayText, setOverlayText] = useState(true);
  /** 3D 演示动画：光点流动、脉冲环与波形游标的总开关 */
  const [overlayAnim, setOverlayAnim] = useState(true);
  /** 镜头是否停在动画机位：开动画时推过去，切子视图或关动画时回子视图机位 */
  const [animFocus, setAnimFocus] = useState(false);
  /** 面板最近一次上报的子视图：只有真的换了视图才把镜头拉回视图机位 */
  const reportedView = useRef<string | null>(null);
  /** 关于弹层：版本、性质与数据口径说明 */
  const [aboutOpen, setAboutOpen] = useState(false);
  /** 新手引导：默认没看过就打开第一步 */
  const [guideStep, setGuideStep] = useState<number | null>(() => (hasSeenGuide() ? null : 0));
  /** 原理与导览的浏览记录，用来算探索进度 */
  const [progress, setProgress] = useState<LabProgress>(loadLabProgress);
  /** 导览：null 表示未开始；有值时相机按 TOUR_STEPS 逐站推进 */
  const [tourIndex, setTourIndex] = useState<number | null>(null);
  /** 导览自动播放：暂停后保持当前站，继续时从当前站往下走 */
  const [tourPlaying, setTourPlaying] = useState(false);
  /** 原理或导览会占用左侧版面，此时收起舞台上的标注与清单 */
  const focusMode = principleId !== null || tourIndex !== null;
  /** 当前课程与对应的 3D 机位：切子视图时按新视图重新取一次配置 */
  const principleCourse = principleId
    ? PRINCIPLES.find((item) => item.id === principleId) ?? null
    : null;
  /** 当前机位：看动画时用该课的动画机位，其余时候按子视图取机位 */
  const principleScene = useMemo(() => {
    if (!principleCourse) return null;
    return animFocus
      ? principleAnimScene(principleCourse, principleView)
      : principleSceneAt(principleCourse, principleView);
  }, [animFocus, principleCourse, principleView]);
  /** 选中部件且不在原理/导览、也没展开时，镜头推近做特写；3D 点选优先用点击位置 */
  const focusAnchor =
    activePartId && !focusMode && !exploded
      ? focusPoint ?? PART_FOCUS_POINTS[activePartId as PartId] ?? null
      : null;
  /** 当前预设视角；用户自己拖动后置空，避免高亮与实际姿态不一致 */
  const [activeView, setActiveView] = useState<string | null>(() => snapshot?.view ?? '等轴');
  /** 探索进度浮层：默认收起，避免盖住机体，需要时展开看逐项明细 */
  const [progressOpen, setProgressOpen] = useState(false);
  const controlsRef = useRef<OrbitControlsImpl>(null);
  /** 清单项引用：3D 选中时把对应项滚进视野，分类标题与发现状态保持原样 */
  const partItemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  /** 拖动阈值：按下后移动超过 4px 视为镜头手势，松手时的点击不再选中部件 */
  const dragTrace = useRef({ x: 0, y: 0, movedAt: -Infinity });
  /** 进入原理课前记录的机位：退出时补间回去，拆解状态与选中的部件都不丢 */
  const savedView = useRef<{
    position: [number, number, number];
    target: [number, number, number];
    view: string | null;
  } | null>(null);
  /** 进入导览前记录的机位与层位：退出导览时原样还回去 */
  const savedTour = useRef<{
    position: [number, number, number];
    target: [number, number, number];
    view: string | null;
    level: number;
  } | null>(null);
  /** 回位请求：每次退出原理课自增 id，驱动一次新的补间 */
  const [restoreRequest, setRestoreRequest] = useState<{
    position: [number, number, number];
    target: [number, number, number];
    id: number;
  } | null>(null);
  const restoreId = useRef(0);

  /** 最新状态镜像：离开页面（例如去 PID 实验台）时按这一份写会话快照 */
  const latest = useRef({ explodeLevel, folded: propsFolded, autoRotate, activeView, activePartId, courseValues });
  useEffect(() => {
    latest.current = { explodeLevel, folded: propsFolded, autoRotate, activeView, activePartId, courseValues };
  });

  /** 把当前拆解、选件、机位和课程参数打包成快照 */
  const captureView = useCallback((): LabViewSnapshot => {
    const controls = controlsRef.current;
    const current = latest.current;
    // 无 WebGL / 相机未就绪时退回当前预设机位，至少保住拆解、选件与课程参数
    const preset = VIEWS.find((view) => view.label === current.activeView)?.position ?? CAMERA.position;
    return {
      version: 1,
      explodeLevel: current.explodeLevel,
      partId: current.activePartId,
      position: controls
        ? (controls.object.position.toArray() as [number, number, number])
        : [...preset],
      target: controls
        ? (controls.target.toArray() as [number, number, number])
        : [...TARGET],
      view: current.activeView,
      folded: current.folded,
      autoRotate: current.autoRotate,
      courseValues: current.courseValues,
    };
  }, []);

  // 卸载前写快照：去 PID 实验台、点导航离开都走这条
  useEffect(
    () => () => {
      saveLabView(captureView());
    },
    [captureView],
  );

  // 快照里的选中部件写回 store，保证详情卡、清单和 3D 同步
  useEffect(() => {
    if (!snapshot) return;
    setActivePartId(snapshot.partId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 关闭引导：记下已看过，之后不再自动弹出 */
  const closeGuide = () => {
    markGuideSeen();
    setGuideStep(null);
  };

  /** 进入导览：记下当前机位与层位，退出时原样回去；镜头与拆解层位交给分步站点 */
  const startTour = () => {
    const controls = controlsRef.current;
    if (controls) {
      savedTour.current = {
        position: controls.object.position.toArray() as [number, number, number],
        target: controls.target.toArray() as [number, number, number],
        view: activeView,
        level: explodeLevel,
      };
    }
    setPrincipleId(null);
    setAutoRotate(false);
    setActiveView(null);
    setTourIndex(0);
    setTourPlaying(true);
  };

  /** 退出导览：恢复进入前的机位与拆解层位，不改变当前选中的部件 */
  const endTour = useCallback(() => {
    setTourIndex(null);
    setTourPlaying(false);
    const saved = savedTour.current;
    if (!saved) return;
    savedTour.current = null;
    setExplodeLevel(saved.level);
    restoreId.current += 1;
    setRestoreRequest({ position: saved.position, target: saved.target, id: restoreId.current });
    setActiveView(saved.view);
  }, []);

  // 每一站切换模型层位；退出导览时层位由 endTour 还原
  useEffect(() => {
    if (tourIndex === null) return;
    const step = TOUR_STEPS[tourIndex];
    if (step) setExplodeLevel(step.explodeLevel);
  }, [tourIndex]);

  // 自动播放：到站停留固定时长后前进，最后一站自动停下等重播
  useEffect(() => {
    if (tourIndex === null || !tourPlaying) return;
    if (tourIndex >= TOUR_STEPS.length - 1) {
      setTourPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setTourIndex((current) =>
        current === null ? null : Math.min(TOUR_STEPS.length - 1, current + 1),
      );
    }, TOUR_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [tourIndex, tourPlaying]);

  // 导览键盘：左右切站、空格暂停/继续、Esc 退出
  useEffect(() => {
    if (tourIndex === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        setTourIndex((current) =>
          current === null ? null : Math.min(TOUR_STEPS.length - 1, current + 1),
        );
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setTourIndex((current) => (current === null ? null : Math.max(0, current - 1)));
      } else if (event.key === ' ') {
        event.preventDefault();
        setTourPlaying((value) => !value);
      } else if (event.key === 'Escape') {
        endTour();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tourIndex, endTour]);

  /** 打开 / 切换原理页：滑条回到该页的初始值，避免上一页的读数带到新页 */
  const openPrinciple = (id: string | null) => {
    const controls = controlsRef.current;
    // 进入课程：记下当前机位并停掉自动旋转，退出时原样回去
    if (id && principleId === null) {
      // 从导览里直接开课：课程结束后回到进导览前的机位，而不是导览站点机位
      const tourView = savedTour.current;
      if (tourView) {
        savedView.current = {
          position: tourView.position,
          target: tourView.target,
          view: tourView.view,
        };
      } else if (controls) {
        savedView.current = {
          position: controls.object.position.toArray() as [number, number, number],
          target: controls.target.toArray() as [number, number, number],
          view: activeView,
        };
      }
      setAutoRotate(false);
      // 课程机位由脚本接管，预设视角的高亮先清掉，退出时再按记录恢复
      setActiveView(null);
    }
    // 退出课程：镜头补间回进入前的位置；拆解状态与选中部件保持不动
    if (!id && principleId !== null && savedView.current) {
      const saved = savedView.current;
      savedView.current = null;
      restoreId.current += 1;
      setRestoreRequest({ position: saved.position, target: saved.target, id: restoreId.current });
      setActiveView(saved.view);
    }
    setPrincipleId(id);
    // 同一会话里回到某门课，沿用上次调到的参数；首次进入才回到该课默认值
    setPrincipleValue(
      id
        ? (courseValues[id] ?? PRINCIPLES.find((item) => item.id === id)?.slider?.initial ?? 0)
        : 0,
    );
    // 3D 机位跟着课程走：进入课程先落到默认子视图，之后由面板切换
    const course = id ? PRINCIPLES.find((item) => item.id === id) ?? null : null;
    setPrincipleView(course ? defaultPrincipleViewId(course) : null);
    // 进课先看子视图机位；动画机位等用户打开演示动画时再推
    setAnimFocus(false);
    reportedView.current = null;
    if (id) {
      setProgress((current) => {
        if (current.principles.includes(id)) return current;
        const next = { ...current, principles: [...current.principles, id] };
        saveLabProgress(next);
        return next;
      });
    }
  };

  /** 课程参数统一写入口：滑条、图表、3D 标注与放大弹卡读同一个值，并按课记下来 */
  const handlePrincipleValue = (value: number) => {
    setPrincipleValue(value);
    if (!principleId) return;
    setCourseValues((current) => ({ ...current, [principleId]: value }));
  };

  /** 子视图切换：真的换视图时把镜头拉回视图机位，动画继续播但不抢镜头 */
  const handlePrincipleView = (viewId: string) => {
    if (reportedView.current !== null && reportedView.current !== viewId) setAnimFocus(false);
    reportedView.current = viewId;
    setPrincipleView(viewId);
  };

  /** 3D 演示动画开关：开动画时推到该课的动画机位，关掉回子视图机位 */
  const handleToggleAnimate = (value: boolean) => {
    setOverlayAnim(value);
    setAnimFocus(value);
  };

  /** 去 PID 实验台：先写视图快照，返回 /lab 时按同一份恢复拆解、选件和机位 */
  const openPidLab = () => {
    saveLabView(captureView());
    navigate('/pidlab?scenario=pid_attitude&from=lab');
  };

  const hoveredPart = hovered ? PART_CONFIG.find((part) => part.id === hovered) : null;
  const hoveredTitle = hoveredPart
    ? mockKnowledge.find((node) => node.id === hoveredPart.id)?.title ?? hoveredPart.label
    : null;
  /** 当前选中的部件：有值时左下角出详情卡，规格列让位 */
  const activePart = findPart(activePartId);

  /** 详情卡的原理入口：按部件映射到已开放课程 */
  const relatedLessons = activePart
    ? (PART_LESSONS[activePart.id as PartId] ?? []).flatMap((lesson) =>
        PRINCIPLES.some((item) => item.id === lesson.id && item.available)
          ? [{ ...lesson, onClick: () => openPrinciple(lesson.id) }]
          : [],
      )
    : [];

  /** 视角预设：把相机放到固定方位，观察点回到模型中心 */
  const setView = (label: string, position: [number, number, number]) => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.object.position.set(...position);
    controls.target.set(...TARGET);
    controls.update();
    setActiveView(label);
    // 脚本化机位接管镜头后暂停自动旋转，避免刚切完视角又被转走
    setAutoRotate(false);
  };

  /** 手动旋转 / 缩放后不再高亮任何预设 */
  const clearActiveView = useCallback(() => setActiveView(null), []);

  // 视角快捷键：数字键切预设视角，0 回默认视角；原理 / 导览 / 引导与输入框内不抢键
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (focusMode || guideStep !== null) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
      ) {
        return;
      }
      if (event.key === '0') {
        event.preventDefault();
        setView(VIEWS[0].label, VIEWS[0].position);
        return;
      }
      const preset = VIEWS[Number(event.key) - 1];
      if (!preset) return;
      event.preventDefault();
      setView(preset.label, preset.position);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // setView 只读 ref 与稳定 setter，不需要随渲染重建
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusMode, guideStep]);

  // 缩放：沿相机到焦点的视线推拉，并限制在 OrbitControls 的最近/最远距离内
  const zoomBy = (factor: number) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const offset = controls.object.position.clone().sub(controls.target);
    const distance = MathUtils.clamp(
      offset.length() * factor,
      controls.minDistance,
      controls.maxDistance,
    );
    controls.object.position.copy(controls.target).add(offset.setLength(distance));
    controls.update();
  };

  /** 层位写入：统一夹在 0–12，拆解按钮、步进器与键盘都走这里 */
  const setLevel = useCallback((next: number) => {
    setExplodeLevel(Math.max(0, Math.min(EXPLODE_LEVEL_MAX, Math.round(next))));
  }, []);

  /** 层位滑轨的键盘操作：左右键逐层，Home / End 到两端 */
  const handleLevelKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      setLevel(explodeLevel + 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      setLevel(explodeLevel - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setLevel(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setLevel(EXPLODE_LEVEL_MAX);
    }
  };

  /** 点击滑轨：按横向位置换算到最近一层，鼠标也能直接跳层 */
  const handleLevelPointer = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0) return;
    const ratio = (event.clientX - rect.left) / rect.width;
    setLevel(Math.ceil(ratio * EXPLODE_LEVEL_MAX));
  };

  // 首次发现才奖励 5 XP：本地先记账保证即时反馈，再把 XP 与 PART_DISCOVER 同步到后端
  const handleSelect = (id: string, info?: PartSelectInfo) => {
    // 刚从拖动镜头松手：这次点击当作手势收尾，不选中部件
    if (performance.now() - dragTrace.current.movedAt < 120) return;
    // 选部件时停掉自动旋转，否则镜头推进与自转互相抢
    setAutoRotate(false);
    // 引导第一步就是「点一台电机」，选中后自动进到第二步
    setGuideStep((current) => (current === 0 ? 1 : current));
    // 详情卡与原理页、导览互斥：点部件先退出这两个占用版面的模式
    openPrinciple(null);
    endTour();
    if (!discoveredPartIds.includes(id)) {
      markDiscovered(id);
      addXp(5);
      if (userId) {
        gainXp(userId, 5)
          .then(setUser)
          .catch((error: unknown) => console.warn('XP 同步失败，已保留本地记录', error));
        recordDiscovery(userId, id).catch((error: unknown) =>
          console.warn('发现记录写入失败', error),
        );
      }
    }
    // 3D 点选带点击位置，清单点选回到部件默认锚点
    setFocusPoint(info?.focus ?? null);
    setFramePart(info?.framePart ?? null);
    setActivePartId(id);
  };

  /** 机架子项：保持同一张详情卡，只换焦点与高亮项 */
  const handleFramePart = (sub: FrameSubPart) => {
    setAutoRotate(false);
    setActivePartId('frame_01');
    setFramePart(sub);
    setFocusPoint(FRAME_SUBPART_POINTS[sub]);
  };

  /** 关闭详情卡：清空选择，镜头回位，淡化材质恢复 */
  const closePartDetail = () => {
    setActivePartId(null);
    setFocusPoint(null);
    setFramePart(null);
  };

  // 3D 点选后把清单里的对应项滚进视野；清单内点选已经在视野里，block:nearest 不会乱滚
  useEffect(() => {
    if (!activePartId) return;
    partItemRefs.current[activePartId]?.scrollIntoView?.({
      block: 'nearest',
      behavior: 'smooth',
    });
  }, [activePartId]);

  // 导览每走到一站记一次，探索进度据此累加
  useEffect(() => {
    if (tourIndex === null) return;
    setProgress((current) => {
      if (current.tours.includes(tourIndex)) return current;
      const next = { ...current, tours: [...current.tours, tourIndex] };
      saveLabProgress(next);
      return next;
    });
  }, [tourIndex]);

  /** 下一步主行动：按当前状态只推荐一件事，替代四个入口并列的迷茫 */
  const nextAction =
    discoveredPartIds.length === 0
      ? {
          label: '先点一台电机',
          hint: '点机臂末端的电机，看它的参数卡',
          run: () => handleSelect('motor_01'),
        }
      : progress.principles.length === 0
        ? {
            label: '看升力原理',
            hint: '场景里会标出升力、迎角与剖面',
            run: () => openPrinciple('lift'),
          }
        : progress.tours.length === 0
          ? {
              label: '跟着导览走一遍',
              hint: '六站看完机架、动力与链路',
              run: startTour,
            }
          : null;

  return (
    <div className="lab-light flex h-full flex-col bg-[#f4f7fb] lg:flex-row">
      {/* 3D 视口：宽屏占 70%，窄屏放在上方。深色舞台，模型是画面里唯一的亮部 */}
      <div
        className={[
          'relative w-full',
          // 原理页与导览需要更多纵向空间：窄屏下让舞台占满高度，暂时收起右侧清单
          // 拆解与整机浏览也给一个最小高度，避免窄屏舞台太矮、模型被浮层盖住
          focusMode ? 'h-full' : 'h-[55%] min-h-[320px]',
          'lg:h-full lg:w-[72%]',
        ].join(' ')}
        // 浅色摄影棚：白底上叠一层极淡的冷色晕，模型像悬在纸面上
        style={{
          backgroundImage:
            'radial-gradient(ellipse at 50% 42%, #ffffff 0%, #f4f7fc 46%, #e6ecf5 100%)',
        }}
        onPointerDown={(event) => {
          dragTrace.current = { x: event.clientX, y: event.clientY, movedAt: dragTrace.current.movedAt };
        }}
        onPointerMove={(event) => {
          // 只在按住拖动时计入：悬停移动不影响点击
          if (event.buttons !== 1) return;
          const trace = dragTrace.current;
          if (Math.hypot(event.clientX - trace.x, event.clientY - trace.y) > 4) {
            trace.movedAt = performance.now();
          }
        }}
      >
        <Canvas shadows camera={CAMERA} style={{ cursor: hovered ? 'pointer' : 'default' }}>
          {/* 浅色摄影棚布光：白色天光托底，主光塑体积，两盏侧光勾金属轮廓 */}
          <hemisphereLight args={['#ffffff', '#c9d6e6', 1.2]} />
          <ambientLight intensity={0.6} />
          <directionalLight
            position={[6, 9, 5]}
            intensity={2.3}
            color="#ffffff"
            castShadow
            shadow-mapSize={[2048, 2048]}
          />
          <directionalLight position={[6, 2, 8]} intensity={0.8} color="#e8f1ff" />
          <directionalLight position={[-6, 4, -5]} intensity={0.9} color="#bcd4f5" />
          <directionalLight position={[0, 6, -8]} intensity={1.1} color="#f1f7ff" />
          {/* 雾：远处往底色里退，机体与背景之间拉开一点纵深 */}
          <fog attach="fog" args={['#eef3f9', 18, 36]} />

          {/* 离线布光板：给金属与碳板提供高光条，不依赖需要联网的 HDR 预设 */}
          <Environment resolution={256} frames={1}>
            <Lightformer intensity={3} position={[0, 7, -10]} scale={[16, 10, 1]} color="#ffffff" />
            <Lightformer intensity={2.2} position={[0, 4, 9]} scale={[16, 8, 1]} color="#f4f8ff" />
            <Lightformer
              intensity={2.6}
              position={[-8, 2, 0]}
              rotation-y={Math.PI / 2}
              scale={[18, 2.4, 1]}
              color="#eaf2ff"
            />
            <Lightformer
              intensity={2.2}
              position={[8, 2, 0]}
              rotation-y={-Math.PI / 2}
              scale={[18, 1.8, 1]}
              color="#f6f9ff"
            />
            <Lightformer form="ring" intensity={2} position={[0, 2, 6]} scale={3.5} color="#ffffff" />
          </Environment>

          <DroneModel
            activePartId={principleScene?.part ?? activePartId}
            hovered={hovered}
            onHover={setHovered}
            onSelect={handleSelect}
            activeFocus={focusPoint}
            highlightSelection
            explodeLevel={explodeLevel}
            folded={propsFolded}
            labels={PART_LABELS}
            // 原理课里收起拆解标签，让课程标注成为画面里唯一的文字
            showLabels={exploded && principleId === null}
            overlay={
              <>
                <PrincipleOverlay
                  principleId={principleId}
                  value={principleValue}
                  showText={overlayText}
                  animate={overlayAnim}
                />
                <TourOverlay step={tourIndex === null ? null : (TOUR_STEPS[tourIndex] ?? null)} />
              </>
            }
          />

          {/* 接触阴影：浅色底上压低不透明度，机体落地又不脏 */}
          <ContactShadows position={[0, -1.02, 0]} opacity={0.3} scale={13} blur={2.6} far={4} color="#1f2a3a" />

          <OrbitControls
            ref={controlsRef}
            target={TARGET}
            enablePan={false}
            minDistance={2.4}
            maxDistance={14}
            autoRotate={autoRotate}
            autoRotateSpeed={0.9}
            // 导览期间镜头由脚本控制，避免拖动与补间互相抢
            enabled={tourIndex === null}
            onStart={clearActiveView}
          />

          <TourCamera
            step={tourIndex === null ? null : TOUR_STEPS[tourIndex] ?? null}
            controlsRef={controlsRef}
          />

          <FocusCamera
            anchor={focusAnchor}
            controlsRef={controlsRef}
            hold={principleId !== null}
            skipInitial={snapshot !== null}
          />

          <PrincipleCamera
            scene={principleScene}
            sceneKey={`${principleId ?? ''}:${principleView ?? ''}:${animFocus ? 'anim' : 'view'}`}
            controlsRef={controlsRef}
          />

          <ViewRestore request={restoreRequest} controlsRef={controlsRef} />

          <SnapshotCamera
            view={snapshot ? { position: snapshot.position, target: snapshot.target } : null}
            controlsRef={controlsRef}
          />

          <ExplodeDolly active={exploded} controlsRef={controlsRef} />

          {/* 有会话快照时不放入场镜头，避免覆盖恢复的机位 */}
          {!snapshot && (
            <IntroDolly
              active={focusMode || exploded || activePartId !== null}
              controlsRef={controlsRef}
            />
          )}
        </Canvas>

        {/* 底部渐隐：让胶囊压在机身上时仍有干净的底色 */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-white/90 via-white/40 to-transparent" />

        {/* 型号抬头：标签、名称、版本与来源声明。原理页占据左上角时让位给面板 */}
        {!focusMode && guideStep === null && (
          <div className="pointer-events-none absolute left-6 top-6 hidden sm:block">
            <p className="flex items-center gap-1.5 text-[10px] tracking-[0.22em] text-slate-500">
              <Compass size={11} />
              INTERACTIVE TEARDOWN
            </p>
            <h2 className="mt-1.5 text-[26px] font-semibold leading-none tracking-tight text-slate-900 md:text-[30px]">
              {MODEL.name}
            </h2>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
              <span className="font-mono text-slate-600">{MODEL.version}</span>
              <span className="rounded border border-slate-300/80 bg-white/70 px-1.5 py-0.5">
                个人学习整理
              </span>
              <span className="rounded border border-slate-300/80 bg-white/70 px-1.5 py-0.5">
                非官方
              </span>
              <span className="border-b border-dashed border-slate-400 text-slate-600">数据来源</span>
              <button
                type="button"
                onClick={() => setAboutOpen(true)}
                className="pointer-events-auto rounded-full border border-slate-300/80 bg-white/70 px-2 py-0.5 text-slate-600 transition-colors hover:border-slate-500 hover:text-slate-900"
              >
                关于
              </button>
              <button
                type="button"
                onClick={() => setGuideStep(0)}
                className="pointer-events-auto rounded-full border border-slate-300/80 bg-white/70 px-2 py-0.5 text-slate-600 transition-colors hover:border-slate-500 hover:text-slate-900"
              >
                引导
              </button>
            </div>
          </div>
        )}

        {/* 视角预设：讲结构时一键切到前 / 侧 / 顶视（原理模式下面板占用左侧，一并收起） */}
        {!focusMode && guideStep === null && (
          <div className="absolute left-6 top-[130px] flex overflow-hidden rounded-full border border-slate-300/80 bg-white/80 text-[11px] shadow-sm backdrop-blur">
            {VIEWS.map((view, index) => (
              <button
                key={view.label}
                type="button"
                onClick={() => setView(view.label, view.position)}
                title={`切到${view.label}视角（${index + 1}）`}
                aria-pressed={activeView === view.label}
                className={[
                  'px-3 py-1.5 transition-colors hover:bg-slate-900/5',
                  activeView === view.label ? 'bg-slate-900/8 font-medium text-slate-900' : 'text-slate-600',
                  index > 0 ? 'border-l border-slate-300/70' : '',
                ].join(' ')}
              >
                {view.label}
              </button>
            ))}
          </div>
        )}

        {/* 折叠桨 / 默认视角 / 缩放：低频操作收在右上，避免和主模式胶囊抢注意力 */}
        <div className="absolute right-5 top-5 flex flex-col overflow-hidden rounded-full border border-slate-300/80 bg-white/80 text-slate-600 shadow-sm backdrop-blur">
          <button
            type="button"
            onClick={() => setView(VIEWS[0].label, VIEWS[0].position)}
            aria-label="回到默认视角"
            title="回到默认视角（0）"
            className="p-2.5 transition-colors hover:bg-slate-900/5"
          >
            <Home size={16} />
          </button>
          <button
            type="button"
            onClick={() => setPropsFolded((value) => !value)}
            aria-label="折叠桨叶"
            aria-pressed={propsFolded}
            title={propsFolded ? '展开桨叶' : '折叠桨叶'}
            className={[
              'border-t border-slate-300/70 p-2.5 transition-colors hover:bg-slate-900/5',
              propsFolded ? 'bg-slate-900/8 text-slate-900' : '',
            ].join(' ')}
          >
            {propsFolded ? <UnfoldHorizontal size={16} /> : <FoldHorizontal size={16} />}
          </button>
          <button
            type="button"
            onClick={() => zoomBy(0.8)}
            aria-label="放大模型"
            title="放大"
            className="border-t border-slate-300/70 p-2.5 transition-colors hover:bg-slate-900/5"
          >
            <ZoomIn size={16} />
          </button>
          <button
            type="button"
            onClick={() => zoomBy(1.25)}
            aria-label="缩小模型"
            title="缩小"
            className="border-t border-slate-300/70 p-2.5 transition-colors hover:bg-slate-900/5"
          >
            <ZoomOut size={16} />
          </button>
        </div>

        {/* 探索进度 + 原理清单：常驻浮层，三段进度条与逐条状态；拆解时让位给部件标签 */}
        <div
          className={[
            'absolute right-5 top-[172px] z-10 hidden w-[196px] rounded-xl border border-slate-300/70 bg-white/85 p-3 shadow-sm backdrop-blur-md transition-opacity lg:block',
            exploded ? 'pointer-events-none opacity-0' : 'opacity-100',
          ].join(' ')}
        >
          <button
            type="button"
            onClick={() => setProgressOpen((value) => !value)}
            aria-expanded={progressOpen}
            className="flex w-full items-center justify-between text-[11px] tracking-[0.14em] text-slate-500 transition-colors hover:text-slate-900"
          >
            探索进度
            <span className="flex items-center gap-1 font-mono text-[10px] tracking-normal text-slate-400">
              {discoveredPartIds.length + progress.principles.length + progress.tours.length}/
              {PART_TOTAL + PRINCIPLES.length + TOUR_STEPS.length}
              <ChevronRight
                size={11}
                className={[
                  'transition-transform',
                  progressOpen ? 'rotate-90' : '',
                ].join(' ')}
              />
            </span>
          </button>
          {progressOpen && (
          <ul className="mt-2 space-y-2">
            {[
              { label: '部件', done: discoveredPartIds.length, total: PART_TOTAL },
              { label: '原理', done: progress.principles.length, total: PRINCIPLES.length },
              { label: '导览', done: progress.tours.length, total: TOUR_STEPS.length },
            ].map((row) => (
              <li key={row.label}>
                <div className="flex items-baseline justify-between text-[11px] text-slate-500">
                  <span>{row.label}</span>
                  <span className="font-mono text-[10px] text-slate-600">
                    {row.done}/{row.total}
                  </span>
                </div>
                <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-200/80">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${(row.done / row.total) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
          )}

          <p className="mt-3 flex items-baseline justify-between border-t border-slate-200 pt-2 text-[11px] tracking-[0.14em] text-slate-500">
            原理目录
            <span className="font-mono text-[10px] tracking-normal text-slate-400">
              {PRINCIPLES.filter((item) => item.available).length} / {PRINCIPLES.length} 可用
            </span>
          </p>
          <ul className="mt-1 space-y-0.5">
            {PRINCIPLES.map((item, index) => {
              const isCurrent = item.id === principleId;
              const visited = progress.principles.includes(item.id);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    disabled={!item.available}
                    onClick={() => {
                      openPrinciple(item.id);
                      endTour();
                    }}
                    aria-current={isCurrent}
                    title={item.title}
                    className={[
                      'flex w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] transition-colors',
                      isCurrent
                        ? 'bg-slate-900/6 text-slate-900'
                        : 'text-slate-600 hover:bg-slate-900/5 disabled:cursor-not-allowed disabled:text-slate-400',
                    ].join(' ')}
                  >
                    <span className="font-mono text-[10px] text-slate-400">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <span className="flex-1 truncate text-left">
                      {item.title.split(' · ')[1] ?? item.title}
                    </span>
                    <span
                      className={[
                        'shrink-0 text-[10px]',
                        visited ? 'text-emerald-600' : 'text-slate-400',
                      ].join(' ')}
                    >
                      {visited ? '已看' : item.available ? '已上线' : '待上线'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* 层位步进器 + 模式胶囊：拆解、自动旋转、导览、原理四档；导览与原理互斥 */}
        <div className="absolute bottom-6 right-5 z-20 flex flex-col items-end gap-2">
          {!focusMode && guideStep === null && (
            <div className="lab-light hidden w-[236px] rounded-xl border border-slate-300/80 bg-white/90 px-3 py-2 shadow-sm backdrop-blur-md sm:block">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-baseline gap-1.5 text-slate-500">
                  层位
                  <span className="font-mono text-[11px] text-slate-800">
                    {String(explodeLevel).padStart(2, '0')} / {EXPLODE_LEVEL_MAX}
                  </span>
                </span>
                <span className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setLevel(0)}
                    aria-label="合拢模型"
                    className="rounded-full border border-slate-300/80 px-2 py-0.5 text-[10px] text-slate-600 transition-colors hover:border-slate-500 hover:text-slate-900"
                  >
                    合拢
                  </button>
                  <button
                    type="button"
                    onClick={() => setLevel(EXPLODE_LEVEL_MAX)}
                    aria-label="全部拆开"
                    className="rounded-full border border-slate-300/80 px-2 py-0.5 text-[10px] text-slate-600 transition-colors hover:border-slate-500 hover:text-slate-900"
                  >
                    全开
                  </button>
                </span>
              </div>

              <div className="mt-1.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setLevel(explodeLevel - 1)}
                  disabled={explodeLevel === 0}
                  aria-label="降低拆解层位"
                  className="rounded-md border border-slate-300/80 p-0.5 text-slate-600 transition-colors hover:bg-slate-900/5 disabled:opacity-35"
                >
                  <ChevronLeft size={13} />
                </button>
                <div
                  role="slider"
                  tabIndex={0}
                  aria-label="拆解层位"
                  aria-valuemin={0}
                  aria-valuemax={EXPLODE_LEVEL_MAX}
                  aria-valuenow={explodeLevel}
                  aria-valuetext={
                    explodeLevel === 0
                      ? '完整装配'
                      : `第 ${explodeLevel} 层：${layerName(explodeLevel)}`
                  }
                  onKeyDown={handleLevelKey}
                  onClick={handleLevelPointer}
                  className="flex h-7 flex-1 cursor-pointer items-end gap-[3px] rounded-md p-0.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                >
                  {EXPLODE_LAYERS.map((layer) => (
                    <span
                      key={layer.level}
                      title={`第 ${layer.level} 层 · ${layer.name}`}
                      className={[
                        'flex-1 rounded-sm transition-colors',
                        layer.level <= explodeLevel ? 'bg-blue-600' : 'bg-slate-200',
                      ].join(' ')}
                      style={{ height: `${8 + layer.level * 0.8}px` }}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setLevel(explodeLevel + 1)}
                  disabled={explodeLevel === EXPLODE_LEVEL_MAX}
                  aria-label="提高拆解层位"
                  className="rounded-md border border-slate-300/80 p-0.5 text-slate-600 transition-colors hover:bg-slate-900/5 disabled:opacity-35"
                >
                  <ChevronRight size={13} />
                </button>
              </div>
              <p className="mt-1 truncate text-[10px] text-slate-500">
                {explodeLevel === 0
                  ? '完整装配 · 方向键逐层拆开'
                  : `第 ${explodeLevel} 层 · ${layerName(explodeLevel)}`}
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
          {principleId && principleScene && (
            <span className="rounded-full border border-slate-300/80 bg-white/70 px-2.5 py-1 text-[10px] text-slate-500">
              3D 视角 · {principleScene.hint}
            </span>
          )}
          {focusMode && (
            <span className="rounded-full border border-dashed border-slate-300/80 bg-white/60 px-2.5 py-1 text-[10px] text-slate-400">
              {principleId
                ? '原理模式中 · 拆解 / 导览不可用'
                : '导览模式中 · 拆解 / 原理不可用'}
            </span>
          )}
          <button
            type="button"
            onClick={() => setLevel(exploded ? 0 : EXPLODE_LEVEL_MAX)}
            disabled={focusMode}
            aria-label="拆解视图"
            aria-pressed={exploded}
            title={
              focusMode
                ? '原理或导览中不可拆解'
                : exploded
                  ? '合拢模型'
                  : `沿装配方向拆到第 ${EXPLODE_LEVEL_MAX} 层`
            }
            className={[
              pillBase,
              focusMode
                ? 'cursor-not-allowed border-dashed border-slate-300/80 bg-white/50 text-slate-400'
                : exploded
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300/80 bg-white/80 text-slate-700 hover:border-slate-400',
            ].join(' ')}
          >
            <Boxes size={13} />
            拆解视图
          </button>
          {/* 窄屏：层位收成一枚胶囊，避免和部件卡、模式栏挤在短舞台上 */}
          {exploded && (
            <span className="flex items-center gap-1 rounded-full border border-slate-300/80 bg-white/80 px-2 py-1 text-[11px] text-slate-700 sm:hidden">
              <button
                type="button"
                onClick={() => setLevel(explodeLevel - 1)}
                aria-label="窄屏降低拆解层位"
                className="p-0.5 text-slate-600 disabled:opacity-35"
                disabled={explodeLevel === 0}
              >
                <ChevronLeft size={13} />
              </button>
              <span className="font-mono tracking-normal">
                层位 {String(explodeLevel).padStart(2, '0')}
              </span>
              <button
                type="button"
                onClick={() => setLevel(explodeLevel + 1)}
                aria-label="窄屏提高拆解层位"
                className="p-0.5 text-slate-600 disabled:opacity-35"
                disabled={explodeLevel === EXPLODE_LEVEL_MAX}
              >
                <ChevronRight size={13} />
              </button>
            </span>
          )}
          <button
            type="button"
            onClick={() => setAutoRotate((value) => !value)}
            disabled={tourIndex !== null}
            aria-label="自动旋转"
            aria-pressed={autoRotate}
            title={
              tourIndex === null
                ? autoRotate
                  ? '停止自动旋转'
                  : '开启自动旋转'
                : '导览中镜头由脚本控制'
            }
            className={[
              pillBase,
              tourIndex !== null
                ? 'cursor-not-allowed border-dashed border-slate-300/80 bg-white/50 text-slate-400'
                : autoRotate
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300/80 bg-white/80 text-slate-700 hover:border-slate-400',
            ].join(' ')}
          >
            <RotateCw size={13} />
            自动旋转
          </button>
          <button
            type="button"
            onClick={() => (tourIndex === null ? startTour() : endTour())}
            disabled={principleId !== null}
            aria-label="导览"
            aria-pressed={tourIndex !== null}
            title={
              principleId !== null
                ? '原理模式中不可导览'
                : tourIndex === null
                  ? `按步骤看整机：共 ${TOUR_STEPS.length} 站`
                  : '结束导览'
            }
            className={[
              pillBase,
              principleId !== null
                ? 'cursor-not-allowed border-dashed border-slate-300/80 bg-white/50 text-slate-400'
                : tourIndex !== null
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300/80 bg-white/80 text-slate-700 hover:border-slate-400',
            ].join(' ')}
          >
            <Compass size={13} />
            导览
          </button>
          <button
            type="button"
            onClick={() => {
              openPrinciple(
                principleId ? null : (PRINCIPLES.find((item) => item.available)?.id ?? null),
              );
              endTour();
            }}
            disabled={tourIndex !== null}
            aria-label="原理"
            aria-pressed={principleId !== null}
            title={
              tourIndex !== null
                ? '导览中不可打开原理页'
                : principleId
                  ? '退出原理模式'
                  : '打开原理页'
            }
            className={[
              pillBase,
              tourIndex !== null
                ? 'cursor-not-allowed border-dashed border-slate-300/80 bg-white/50 text-slate-400'
                : principleId
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-300/80 bg-white/80 text-slate-700 hover:border-slate-400',
            ].join(' ')}
          >
            <BookOpen size={13} />
            原理
          </button>
          </div>
        </div>

        {/* 悬停部件名：给鼠标指到的部件一个即时标签 */}
        {hoveredPart && hoveredTitle && (
          <div className="pointer-events-none absolute bottom-20 left-1/2 -translate-x-1/2 rounded-full border border-slate-300/80 bg-white/90 px-3.5 py-1.5 text-center shadow-sm backdrop-blur">
            <p className="text-[12px] text-slate-800">{hoveredTitle}</p>
            <p className="font-mono text-[10px] text-slate-500">{hoveredPart.id}</p>
          </div>
        )}

        {/* 顶部主行动：有未完成的下一步时只推这一件事，全部走完后退回操作提示 */}
        {!focusMode &&
          guideStep === null &&
          (nextAction && !exploded ? (
            <button
              type="button"
              onClick={nextAction.run}
              title={nextAction.hint}
              className="absolute left-1/2 top-6 flex -translate-x-1/2 items-center gap-2.5 rounded-full bg-blue-600 px-4 py-2 text-[12px] font-medium text-white shadow-[0_14px_34px_-18px_rgba(37,99,235,0.75)] transition-colors hover:bg-blue-500"
            >
              <span className="text-[10px] tracking-[0.18em] text-blue-100">下一步</span>
              {nextAction.label}
              <ChevronRight size={13} />
            </button>
          ) : (
            <div className="pointer-events-none absolute left-1/2 top-6 flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-300/80 bg-white/75 px-3.5 py-1.5 text-[11px] text-slate-500 backdrop-blur">
              <MousePointerClick size={12} className="text-slate-600" />
              {exploded
                ? `已拆到第 ${explodeLevel} 层 · ${layerName(explodeLevel)} · 点击查看知识点`
                : autoRotate
                  ? '自动旋转中 · 拖动可暂停观察 · 点击部件查看知识点'
                  : '拖动旋转 · 滚轮缩放 · 点击部件查看知识点'}
            </div>
          ))}

        {principleId && (
          <PrinciplePanel
            key={principleId}
            principle={PRINCIPLES.find((item) => item.id === principleId)!}
            initialValue={principleValue}
            onSelect={openPrinciple}
            onValueChange={handlePrincipleValue}
            onViewChange={handlePrincipleView}
            animate3d={overlayAnim}
            onToggleAnimate3d={handleToggleAnimate}
            onToggleText={setOverlayText}
            onOpenPidLab={openPidLab}
            onClose={() => openPrinciple(null)}
          />
        )}

        {activePart && !focusMode && (
          <PartDetailCard
            part={activePart}
            onClose={closePartDetail}
            lessons={relatedLessons}
            framePart={framePart}
            onFramePart={handleFramePart}
          />
        )}

        {/* 关于：版本、性质与数据口径，避免参数被当成实机出厂值 */}
        {aboutOpen && (
          <div
            className="absolute inset-0 z-30 flex items-center justify-center bg-slate-950/25 p-4"
            onClick={() => setAboutOpen(false)}
          >
            <section
              role="dialog"
              aria-label="关于 3D 实验室"
              onClick={(event) => event.stopPropagation()}
              className="lab-light w-full max-w-sm rounded-2xl border border-slate-300/70 bg-white/95 p-4 shadow-[0_18px_45px_-20px_rgba(15,23,42,0.45)] backdrop-blur-md"
            >
              <header className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] tracking-[0.2em] text-slate-500">ABOUT</p>
                  <h3 className="mt-0.5 text-base font-semibold text-slate-900">
                    3D 实验室 · {MODEL.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setAboutOpen(false)}
                  aria-label="关闭关于"
                  className="rounded-full p-1 text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-slate-800"
                >
                  <X size={15} />
                </button>
              </header>

              <dl className="mt-3 divide-y divide-slate-200/80 rounded-xl border border-slate-200 bg-slate-50/70 px-2.5 text-[11px]">
                {[
                  ['版本', MODEL.version],
                  ['机型', `${MODEL.name} · ${MODEL.code}`],
                  ['适用机型', MODEL.applicability],
                  ['机架重', `≈ ${MODEL.frameMassKg} kg`],
                  ['整机参考质量', `≈ ${MODEL.referenceMassKg} kg（含 6S 电池）`],
                  ['性质', MODEL.nature],
                  ['模型', '程序化建模，非实机扫描'],
                  ['参数口径', MODEL.sourceNote],
                  ['来源', MODEL.source],
                  ['技术栈', 'React · Three.js · R3F'],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-baseline justify-between gap-3 py-1.5">
                    <dt className="shrink-0 text-slate-500">{label}</dt>
                    <dd className="text-right text-slate-800">{value}</dd>
                  </div>
                ))}
              </dl>

              <p className="mt-2.5 border-t border-slate-200 pt-2 text-[10px] leading-4 text-slate-400">
                仅用于学习交流，不构成任何飞行、装配或采购依据。
              </p>
            </section>
          </div>
        )}

        {tourIndex !== null && TOUR_STEPS[tourIndex] && (
          <TourPanel
            step={TOUR_STEPS[tourIndex]}
            index={tourIndex}
            total={TOUR_STEPS.length}
            playing={tourPlaying}
            onPrev={() => setTourIndex((current) => Math.max(0, (current ?? 0) - 1))}
            onNext={() =>
              setTourIndex((current) => Math.min(TOUR_STEPS.length - 1, (current ?? 0) + 1))
            }
            onTogglePlay={() => setTourPlaying((value) => !value)}
            onReplay={() => {
              setTourIndex(0);
              setTourPlaying(true);
            }}
            onClose={endTour}
            onOpenPrinciple={(id) => {
              openPrinciple(id);
              endTour();
            }}
          />
        )}

        {/* 导览站号常显：即使卡片滚出视口，也知道当前在第几站、看的是什么 */}
        {tourIndex !== null && TOUR_STEPS[tourIndex] && (
          <div className="pointer-events-none absolute left-1/2 top-6 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-300/80 bg-white/90 px-3.5 py-1.5 text-[11px] text-slate-600 shadow-sm backdrop-blur">
            <span className="font-mono text-[10px] tracking-[0.12em] text-blue-600">
              {String(tourIndex + 1).padStart(2, '0')} / {String(TOUR_STEPS.length).padStart(2, '0')}
            </span>
            <span className="font-medium text-slate-800">{TOUR_STEPS[tourIndex].title}</span>
            <span className="text-slate-400">
              {TOUR_STEPS[tourIndex].explodeLevel === 0
                ? '整机'
                : `第 ${TOUR_STEPS[tourIndex].explodeLevel} 层`}
            </span>
          </div>
        )}

        {/* 新手引导：盖在舞台上，环内可点，环外压暗 */}
        {guideStep !== null && !focusMode && (
          <LabGuide
            step={guideStep}
            onNext={() =>
              setGuideStep((current) =>
                Math.min(GUIDE_STEPS.length - 1, (current ?? 0) + 1),
              )
            }
            onPrev={() => setGuideStep((current) => Math.max(0, (current ?? 0) - 1))}
            onClose={closeGuide}
          />
        )}
      </div>

      {/* 右侧部件清单：按系统分组、编号与中英文名，选中整行高亮；窄屏隐藏，宽屏占 30% */}
      <div
        className={[
          'w-full flex-col border-t border-slate-300/70 bg-white px-5 py-6',
          focusMode ? 'hidden lg:flex' : 'flex',
          'lg:h-full lg:w-[28%] lg:border-l lg:border-t-0',
        ].join(' ')}
      >
        <div className="flex items-baseline justify-between">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-slate-500">
            <Info size={14} />
            部件清单
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            {PART_TOTAL} / {PART_TOTAL}
          </span>
        </div>

        {/* 规格从舞台左下移到清单顶部：数值、单位、含义与来源都来自同一份机型参数 */}
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {MODEL_SPECS.map((spec) => {
            const isMass = spec.key === 'frameMass' || spec.key === 'referenceMass';
            return (
              <span
                key={spec.key}
                title={`${spec.meaning} · 单位：${spec.unit || '无'} · 来源：${MODEL.source} · 适用：${MODEL.applicability}`}
                className={[
                  'rounded-full border px-2 py-0.5 text-[10px]',
                  isMass
                    ? 'border-slate-400/70 bg-slate-50 font-medium text-slate-700'
                    : 'border-slate-300/80 text-slate-500',
                ].join(' ')}
              >
                <span className="font-mono">
                  {spec.value}
                  {spec.unit ? ` ${spec.unit}` : ''}
                </span>
                {' · '}
                {spec.label}
              </span>
            );
          })}
        </div>
        <p className="mt-1.5 text-[10px] leading-4 text-slate-400">
          来源：{MODEL.source}
          <span className="mx-1.5 text-slate-300">|</span>
          适用：{MODEL.applicability}
        </p>

        {discoveredPartIds.length === 0 && (
          <p className="mt-2.5 rounded-lg border border-dashed border-cyan-500/40 bg-cyan-50/80 px-2.5 py-2 text-[11px] leading-[18px] text-cyan-900">
            从一台电机开始：点下面的「无刷电机」，或者直接点模型机臂末端的圆柱。
          </p>
        )}

        <ul className="mt-4 flex-1 space-y-4 overflow-y-auto pr-1">
          {PART_GROUPS.map((group) => {
            const items = LAB_PARTS.filter((part) => part.group === group);
            return (
              <li key={group}>
                <p className="flex items-baseline justify-between px-1 text-[10px] tracking-[0.16em] text-slate-400">
                  {group}
                  <span className="font-mono tracking-normal text-slate-400">
                    {String(items.length).padStart(2, '0')}
                  </span>
                </p>
                <ul className="mt-1.5 space-y-1">
                  {items.map((part) => {
                    const isActive = activePartId === part.id;
                    return (
                      <li key={part.id}>
                        <button
                          type="button"
                          ref={(node) => {
                            partItemRefs.current[part.id] = node;
                          }}
                          onClick={() => handleSelect(part.id)}
                          aria-pressed={isActive}
                          className={[
                            'flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors',
                            isActive
                              ? 'border-blue-400/70 bg-blue-50'
                              : 'border-transparent hover:border-slate-300/80 hover:bg-slate-50',
                          ].join(' ')}
                        >
                          <span
                            className={[
                              'w-5 shrink-0 font-mono text-[11px]',
                              isActive ? 'text-blue-600' : 'text-slate-400',
                            ].join(' ')}
                          >
                            {String(part.index).padStart(2, '0')}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span
                              className={[
                                'flex items-center gap-1.5 truncate text-[13px]',
                                isActive ? 'font-medium text-blue-900' : 'text-slate-700',
                              ].join(' ')}
                            >
                              {part.name}
                              {discoveredPartIds.includes(part.id) && (
                                <span
                                  role="img"
                                  aria-label="已发现"
                                  title="已发现"
                                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500"
                                />
                              )}
                            </span>
                            <span
                              className={[
                                'block truncate text-[11px]',
                                isActive ? 'text-blue-500/80' : 'text-slate-400',
                              ].join(' ')}
                            >
                              {part.nameEn}
                            </span>
                          </span>
                          <span
                            className={[
                              'shrink-0 font-mono text-[11px]',
                              isActive ? 'text-blue-500' : 'text-slate-400',
                            ].join(' ')}
                          >
                            {part.count}
                          </span>
                          {part.id === 'motor_01' && discoveredPartIds.length === 0 && (
                            <span className="shrink-0 rounded-full bg-cyan-500/10 px-1.5 py-px text-[10px] text-cyan-700">
                              建议先看
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>

        {/* 长说明收进折叠区：默认只留清单，需要考据时再展开 */}
        <details className="mt-4 shrink-0 border-t border-slate-200 pt-3">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11px] tracking-[0.14em] text-slate-500 transition-colors hover:text-slate-800">
            模型与建模说明
            <ChevronRight size={11} />
          </summary>
          <p className="mt-2 text-[11px] leading-5 text-slate-500">
            模型：按实机四旋翼搭建 —— 碳板机架、带快拆夹块的碳管折叠机臂、臂端圆形减重孔支架、
            CNC 镂空电机座、U8 级外转子电机与可折叠两叶桨（支持收拢/展开）、黑色 Cube 飞控与红色机载计算机
            （双 USB + 网口）、浅灰圆盘 GPS 长桅杆、机腹电池仓与可抽出的单包 LiPo（黄色 XT90 出线）、
            机腹数传电台、四条红黑条纹斜撑起落架，四支桨各带旋向与航灯，便于对照真机。
            机腹四合一电调与电源模块、尾部遥控接收机、右侧图传模块与天线也各自独立可点。
          </p>
          <p className="mt-1.5 text-[10px] leading-4 text-slate-600">
            参数为教学示例口径，非出厂数据。
          </p>
        </details>
      </div>
    </div>
  );
}
