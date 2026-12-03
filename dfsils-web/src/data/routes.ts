import { Boxes, Radio, Wrench, type LucideIcon } from 'lucide-react';
import type { NodeCategory } from '../types';

// 岗位路线：与设计文档的星图三条路线对应，关卡由该分类下的知识点充当
export interface LearningRoute {
  /** 路由段，用于 /route/:routeId */
  id: string;
  title: string;
  desc: string;
  /** 该路线关联的知识点分类 */
  category: NodeCategory;
  icon: LucideIcon;
}

export const ROUTES: LearningRoute[] = [
  {
    id: 'hardware',
    title: '硬件装配路线',
    desc: '从机架、电机到飞控接线',
    category: 'HARDWARE',
    icon: Wrench,
  },
  {
    id: 'link',
    title: '通信链路路线',
    desc: '数传、4G/5G 与地面站',
    category: 'PROTOCOL',
    icon: Radio,
  },
  {
    id: 'software',
    title: '飞控软件路线',
    desc: 'MAVLink、参数与调参',
    category: 'CODE',
    icon: Boxes,
  },
];

export const findRouteById = (id: string | undefined): LearningRoute | undefined =>
  ROUTES.find((route) => route.id === id);

/** 排查链节点承载「现象 → 原因 → 处置」，不属于学习路线的练习关卡 */
export const isTroubleshootingNode = (id: string): boolean =>
  id.startsWith('symptom_') || id.startsWith('cause_') || id.startsWith('action_');

/**
 * 学习路线只收课程节点：
 * 排查链、采集页（kn_p_ 前缀或纯哈希 nodeKey）都不算关卡。
 */
export const isCourseNode = (node: { id: string; nodeKey?: string }): boolean => {
  if (isTroubleshootingNode(node.id)) return false;
  if (node.id.startsWith('kn_p_')) return false;
  if (node.nodeKey && !node.nodeKey.includes('/')) return false;
  return true;
};
