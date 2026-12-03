import {
  ArrowLeft,
  ArrowRight,
  Bot,
  BookOpen,
  ChevronRight,
  Clock,
  ExternalLink,
  GraduationCap,
  ListChecks,
  Sparkles,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  findTutorialById,
  TUTORIALS,
  tutorialQuestion,
  tutorialSectionQuestion,
} from '../data/tutorials';
import { ROUTES } from '../data/routes';
import { useAppStore } from '../store/useAppStore';
import type { KnowledgeNode } from '../types';

/** 教程中心：三篇独立教程的入口页 */
export default function Tutorials() {
  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6">
        <p className="text-xs uppercase tracking-[0.22em] text-accent">Tutorials</p>
        <h2 className="mt-2 flex items-center gap-2 text-2xl font-semibold text-slate-100">
          <GraduationCap size={22} /> 教程中心
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-slate-400">
          三篇循序渐进的实操教程：先用地面站把飞机连起来，再理解固件，最后用 ROS 做机载开发。
          每篇摘要都已收录进知识库，AI 导师回答时会引用对应片段。
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {TUTORIALS.map((tutorial) => (
          <Link
            key={tutorial.id}
            to={`/tutorials/${tutorial.id}`}
            className="group flex flex-col rounded-xl border border-line bg-panel/70 p-5 transition-colors hover:border-accent/40 hover:bg-panel"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
                <BookOpen size={17} />
              </div>
              <div>
                <h3 className="text-sm font-medium text-slate-100 group-hover:text-accent">
                  {tutorial.title}
                </h3>
                <p className="text-[11px] text-slate-500">{tutorial.subtitle}</p>
              </div>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-slate-400">{tutorial.summary}</p>

            <div className="mt-4 flex flex-wrap gap-1.5">
              {tutorial.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded border border-line px-1.5 py-0.5 text-[10px] text-slate-500"
                >
                  {tag}
                </span>
              ))}
            </div>

            <div className="mt-5 flex items-center justify-between text-[11px] text-slate-500">
              <span className="flex items-center gap-1">
                <Clock size={12} /> {tutorial.duration}
              </span>
              <span className="flex items-center gap-1 text-accent/80 group-hover:text-accent">
                开始学习
                <ArrowRight size={12} />
              </span>
            </div>
          </Link>
        ))}
      </div>

      <div className="mt-6 rounded-xl border border-line bg-panel/50 p-4 text-xs text-slate-500">
        <p className="flex items-center gap-1.5 text-slate-400">
          <Sparkles size={13} className="text-accent" /> 每篇教程对应一个已发布知识节点
        </p>
        <p className="mt-1">
          教程正文适合连续阅读，知识节点摘要适合检索与提问；两者内容保持一致，只是粒度不同。
        </p>
      </div>
    </div>
  );
}

/** 单篇教程：目录 + 正文 + 上一课 / 下一课 */
export function TutorialDetail() {
  const { tutorialId } = useParams();
  const tutorial = findTutorialById(tutorialId);
  const openMentorWithQuestion = useAppStore((s) => s.openMentorWithQuestion);
  const knowledgeNodes = useAppStore((s) => s.knowledgeNodes);
  const setActivePartId = useAppStore((s) => s.setActivePartId);
  const navigate = useNavigate();

  // 只展示本地确实存在的知识点，离线时不出现死链
  const practiceNodes: KnowledgeNode[] = tutorial
    ? tutorial.practiceNodeIds
        .map((id) => knowledgeNodes.find((node) => node.id === id))
        .filter((node): node is KnowledgeNode => Boolean(node))
    : [];

  const goPractice = (node: KnowledgeNode) => {
    const route = ROUTES.find((item) => item.category === node.category);
    if (!route) return;
    setActivePartId(node.id);
    navigate(`/route/${route.id}`);
  };

  if (!tutorial) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-slate-400">
        <p>没有找到这篇教程。</p>
        <Link to="/tutorials" className="text-accent hover:underline">
          返回教程中心
        </Link>
      </div>
    );
  }

  const index = TUTORIALS.findIndex((item) => item.id === tutorial.id);
  const previous = index > 0 ? TUTORIALS[index - 1] : undefined;
  const next = index >= 0 && index < TUTORIALS.length - 1 ? TUTORIALS[index + 1] : undefined;

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mx-auto max-w-5xl">
        <Link
          to="/tutorials"
          className="inline-flex items-center gap-1 text-xs text-slate-500 transition-colors hover:text-accent"
        >
          <ArrowLeft size={13} /> 教程中心
        </Link>

        <header className="mt-4 border-b border-line pb-5">
          <h2 className="text-2xl font-semibold text-slate-100">{tutorial.title}</h2>
          <p className="mt-1 text-sm text-slate-400">{tutorial.subtitle}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
            <span className="rounded border border-accent/30 bg-accent/5 px-2 py-0.5 text-accent">
              难度 {tutorial.difficulty} / 5
            </span>
            <span className="flex items-center gap-1">
              <Clock size={12} /> {tutorial.duration}
            </span>
            <span className="flex items-center gap-1">
              <ListChecks size={12} /> {tutorial.sections.length} 个小节
            </span>
            <a
              href={tutorial.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1 hover:text-accent"
            >
              官方文档 <ExternalLink size={11} />
            </a>
          </div>

          <div className="mt-4 rounded-lg border border-line bg-panel/60 p-3 text-xs text-slate-400">
            <p className="text-slate-300">开始前准备</p>
            <ul className="mt-1 space-y-1">
              {tutorial.prerequisites.map((item) => (
                <li key={item} className="flex items-start gap-1.5">
                  <ChevronRight size={12} className="mt-0.5 shrink-0 text-accent" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </header>

        <div className="mt-6 grid gap-8 lg:grid-cols-[210px_1fr]">
          <nav aria-label="教程目录" className="hidden lg:block">
            <div className="sticky top-0 space-y-1 rounded-lg border border-line bg-panel/50 p-3">
              <p className="px-1 pb-1 text-[11px] uppercase tracking-wider text-slate-500">目录</p>
              {tutorial.sections.map((section, sectionIndex) => (
                <a
                  key={section.id}
                  href={`#${section.id}`}
                  className="flex items-start gap-2 rounded px-1.5 py-1 text-xs text-slate-400 transition-colors hover:bg-white/5 hover:text-accent"
                >
                  <span className="font-mono text-[10px] text-slate-600">
                    {String(sectionIndex + 1).padStart(2, '0')}
                  </span>
                  {section.title}
                </a>
              ))}
            </div>
          </nav>

          <div className="min-w-0 space-y-8">
            {tutorial.sections.map((section, sectionIndex) => (
              <section key={section.id} id={section.id} className="scroll-mt-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="flex items-baseline gap-2 text-base font-medium text-slate-100">
                    <span className="font-mono text-xs text-accent">
                      {String(sectionIndex + 1).padStart(2, '0')}
                    </span>
                    {section.title}
                  </h3>
                  <button
                    type="button"
                    aria-label={`问导师：${section.title}`}
                    onClick={() =>
                      openMentorWithQuestion(tutorialSectionQuestion(tutorial, section))
                    }
                    className="inline-flex items-center gap-1 rounded border border-line px-2 py-0.5 text-[11px] text-slate-500 transition-colors hover:border-accent/40 hover:text-accent"
                  >
                    <Bot size={11} /> 问导师本节
                  </button>
                </div>

                <div className="mt-2 space-y-2 text-sm leading-relaxed text-slate-400">
                  {section.paragraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </div>

                {section.steps && (
                  <ol className="mt-3 space-y-1.5 rounded-lg border border-line bg-panel/50 p-3 text-xs text-slate-400">
                    {section.steps.map((step, stepIndex) => (
                      <li key={step} className="flex items-start gap-2">
                        <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-accent/15 font-mono text-[10px] text-accent">
                          {stepIndex + 1}
                        </span>
                        {step}
                      </li>
                    ))}
                  </ol>
                )}

                {section.code && (
                  <pre className="mt-3 overflow-x-auto rounded-lg border border-line bg-slate-950/60 p-3 font-mono text-[11px] leading-relaxed text-slate-300">
                    <code>{section.code.content}</code>
                  </pre>
                )}

                {section.notes && (
                  <ul className="mt-3 space-y-1 rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-200/90">
                    {section.notes.map((note) => (
                      <li key={note} className="flex items-start gap-1.5">
                        <span className="mt-0.5 text-amber-400">!</span>
                        {note}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}

            {practiceNodes.length > 0 && (
              <div className="rounded-xl border border-accent/25 bg-accent/5 p-4 text-xs">
                <p className="flex items-center gap-1.5 text-slate-200">
                  <ListChecks size={13} className="text-accent" /> 学完这篇，接着练这几个知识点
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {practiceNodes.map((node) => (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => goPractice(node)}
                      className="inline-flex items-center gap-1 rounded border border-accent/30 bg-panel/60 px-2.5 py-1 text-[11px] text-slate-200 transition-colors hover:border-accent/60 hover:text-accent"
                    >
                      {node.title}
                      <ArrowRight size={11} />
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[11px] leading-5 text-slate-500">
                  点击会进入对应学习路线并打开该知识点的讲解，右侧抽屉里可以直接做随堂练习。
                </p>
              </div>
            )}

            <div className="rounded-xl border border-line bg-panel/60 p-4 text-xs text-slate-400">
              <p className="text-slate-300">这篇教程已收录进知识库</p>
              <p className="mt-1">
                节点键 <span className="font-mono text-slate-500">{tutorial.nodeKey}</span>
                ，切换分类到「代码」即可在知识库中找到。遇到不明白的地方可以直接问 AI 导师，
                它回答时会引用教程原文。
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openMentorWithQuestion(tutorialQuestion(tutorial))}
                  className="inline-flex items-center gap-1.5 rounded border border-accent/40 bg-accent/10 px-2.5 py-1 text-accent transition-colors hover:bg-accent/20"
                >
                  <Bot size={13} /> 问 AI 导师
                </button>
                <Link
                  to="/knowledge"
                  className="inline-flex items-center gap-1.5 rounded border border-line px-2.5 py-1 transition-colors hover:border-accent/40 hover:text-accent"
                >
                  <BookOpen size={13} /> 打开知识库
                </Link>
              </div>
              <p className="mt-2 text-[11px] leading-5 text-slate-500">
                会把教程名和章节名带入导师的提问框，直接补充你的具体困惑即可发送；
                导师仍以知识库原文作为回答依据。
              </p>
            </div>

            <nav className="flex items-center justify-between border-t border-line pt-4 text-xs">
              {previous ? (
                <Link
                  to={`/tutorials/${previous.id}`}
                  className="flex items-center gap-1 text-slate-400 transition-colors hover:text-accent"
                >
                  <ArrowLeft size={13} /> 上一课：{previous.title}
                </Link>
              ) : (
                <span />
              )}
              {next ? (
                <Link
                  to={`/tutorials/${next.id}`}
                  className="flex items-center gap-1 text-slate-400 transition-colors hover:text-accent"
                >
                  下一课：{next.title} <ArrowRight size={13} />
                </Link>
              ) : (
                <span />
              )}
            </nav>
          </div>
        </div>
      </div>
    </div>
  );
}
