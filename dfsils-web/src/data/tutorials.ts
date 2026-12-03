import type { NodeCategory } from '../types';
import tutorialsData from './tutorials.json';

/** 教程小节：正文、步骤与代码块按顺序渲染，避免引入 Markdown 渲染依赖 */
export interface TutorialSection {
  id: string;
  title: string;
  paragraphs: string[];
  steps?: string[];
  code?: { language: string; content: string };
  notes?: string[];
}

export interface Tutorial {
  id: string;
  title: string;
  subtitle: string;
  summary: string;
  category: NodeCategory;
  difficulty: number;
  duration: string;
  /** 对应后端已入库的知识节点 node_key，便于从教程跳到知识库 */
  nodeKey: string;
  /** 学完这篇教程建议接着练的知识点，点击直接进入对应路线 */
  practiceNodeIds: string[];
  sourceUrl: string;
  prerequisites: string[];
  tags: string[];
  sections: TutorialSection[];
}

/**
 * 教程正文的唯一来源是 tutorials.json：
 * 前端教程页直接渲染，后端 seed 也从同一文件生成知识节点，避免两份内容漂移。
 */
export const TUTORIALS: Tutorial[] = tutorialsData.map((tutorial) => ({
  ...tutorial,
  category: tutorial.category as NodeCategory,
}));

export const findTutorialById = (id: string | undefined): Tutorial | undefined =>
  TUTORIALS.find((tutorial) => tutorial.id === id);

/** 教程页底部入口：围绕整篇教程提问 */
export const tutorialQuestion = (tutorial: Tutorial): string =>
  `请结合知识库概括《${tutorial.title}》的学习顺序，以及三个最容易出错的地方。`;

/** 小节入口：教程名与章节名一起带入，检索更容易命中对应片段 */
export const tutorialSectionQuestion = (
  tutorial: Tutorial,
  section: TutorialSection,
): string =>
  `我在学《${tutorial.title}》的「${section.title}」，请讲解这一节的关键步骤和常见误区。`;
