// 全局类型定义：与《DFSILS 详细设计开发文档》3.2 的 KnowledgeNode 保持同构
// MVP 阶段只保留前端渲染必需字段，后续接后端时再扩展

export type NodeCategory = 'HARDWARE' | 'PROTOCOL' | 'CODE';

/** 知识点关联的视频：同一主题可以挂多条，供学习者按语言与时长挑选 */
export interface KnowledgeVideo {
  /** 视频外链 */
  url: string;
  /** 视频标题；缺省时按平台显示通用文案 */
  title?: string;
  /** 自定义封面；缺省时 YouTube 自动取缩略图，其他平台显示平台占位封面 */
  cover?: string;
}

export interface KnowledgeNode {
  /** 知识点唯一 ID，同时作为 3D 部件的选中键 */
  id: string;
  /** 后端节点键：课程节点形如 hardware/motor，采集页为纯哈希（可选） */
  nodeKey?: string;
  /** 显示标题 */
  title: string;
  /** 分类：硬件 / 协议 / 代码 */
  category: NodeCategory;
  /** 难度（1–5），后端返回；本地 Mock 可缺省 */
  difficulty?: number;
  /** 通俗讲解正文 */
  content: string;
  /** 视频外链（可选），MVP 阶段用占位地址 */
  videoUrl?: string;
  /** 视频候选列表（可选）：有多条时优先于 videoUrl 使用 */
  videos?: KnowledgeVideo[];
}
