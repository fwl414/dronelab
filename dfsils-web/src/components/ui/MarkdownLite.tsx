import { Fragment, type ReactNode } from 'react';

/**
 * 轻量 Markdown 渲染：只覆盖知识库正文实际用到的语法，
 * 避免为几类标记引入完整的 Markdown 依赖。
 * 支持：## 标题、**加粗**、`行内代码`、- 无序列表、1. 有序列表、| 表格 |、``` 代码块、
 * ![说明](图片地址) 图片。
 */

type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; rows: string[][] }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'image'; alt: string; src: string };

const splitRow = (line: string): string[] =>
  line
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());

/** 表格分隔行：只含 | - : 与空格，例如 | --- | :--: | */
const isDivider = (line: string): boolean => {
  const stripped = line.replace(/[|\s:-]/g, '');
  return stripped === '' && line.includes('-');
};

export function parseMarkdownLite(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let table: string[][] | null = null;
  let fenced: { language: string; lines: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: 'paragraph', text: paragraph.join('') });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list) {
      blocks.push({ kind: 'list', ordered: list.ordered, items: list.items });
      list = null;
    }
  };
  const flushTable = () => {
    if (table && table.length > 0) {
      blocks.push({ kind: 'table', rows: table });
      table = null;
    }
  };
  const flushAll = () => {
    flushParagraph();
    flushList();
    flushTable();
  };

  for (const rawLine of source.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();

    // 代码块内部原样保留缩进与空行，不参与其他语法解析
    if (line.startsWith('```')) {
      if (fenced) {
        blocks.push({ kind: 'code', language: fenced.language, text: fenced.lines.join('\n') });
        fenced = null;
      } else {
        flushAll();
        fenced = { language: line.slice(3).trim(), lines: [] };
      }
      continue;
    }
    if (fenced) {
      fenced.lines.push(rawLine);
      continue;
    }

    if (!line) {
      flushAll();
      continue;
    }

    // 独立一行的图片，渲染为带说明的配图块
    const image = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (image) {
      flushAll();
      blocks.push({ kind: 'image', alt: image[1], src: image[2] });
      continue;
    }

    if (line.startsWith('## ') || line.startsWith('# ')) {
      flushAll();
      blocks.push({ kind: 'heading', text: line.replace(/^#{1,6}\s+/, '') });
      continue;
    }

    if (line.startsWith('|')) {
      flushParagraph();
      flushList();
      if (!isDivider(line)) {
        table = table ?? [];
        table.push(splitRow(line));
      }
      continue;
    }
    flushTable();

    const ordered = /^\d+\.\s+/.test(line);
    if (ordered || line.startsWith('- ')) {
      flushParagraph();
      if (list && list.ordered !== ordered) flushList();
      list = list ?? { ordered, items: [] };
      list.items.push(line.replace(/^\d+\.\s+/, '').replace(/^-\s+/, ''));
      continue;
    }

    flushList();
    paragraph.push(line);
  }

  if (fenced) {
    blocks.push({ kind: 'code', language: fenced.language, text: fenced.lines.join('\n') });
  }
  flushAll();
  return blocks;
}

const INLINE_PATTERN = /(\*\*[^*]+\*\*|`[^`]+`)/g;

function renderInline(text: string): ReactNode {
  return text.split(INLINE_PATTERN).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={index} className="font-medium text-slate-100">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={index}
          className="rounded bg-slate-800/70 px-1 py-0.5 font-mono text-[0.92em] text-accent/90"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}

/** 从 Markdown 里剥离标记，供列表摘要等只需要纯文本的位置使用 */
export const stripMarkdown = (source: string): string =>
  source
    .replace(/^```.*$/gm, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\|.*\|$/gm, '')
    .replace(/^!\[[^\]]*\]\([^)]+\)$/gm, '')
    .replace(/\s+/g, ' ')
    .trim();

export function MarkdownLite({ content }: { content: string }) {
  const blocks = parseMarkdownLite(content);

  return (
    <div className="space-y-3 text-sm leading-7 text-slate-300">
      {blocks.map((block, index) => {
        if (block.kind === 'heading') {
          return (
            <h3 key={index} className="pt-1 text-sm font-semibold text-slate-100">
              {renderInline(block.text)}
            </h3>
          );
        }

        if (block.kind === 'paragraph') {
          return <p key={index}>{renderInline(block.text)}</p>;
        }

        if (block.kind === 'list') {
          const Tag = block.ordered ? 'ol' : 'ul';
          return (
            <Tag
              key={index}
              className={block.ordered ? 'list-decimal space-y-1 pl-5' : 'list-disc space-y-1 pl-5'}
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>{renderInline(item)}</li>
              ))}
            </Tag>
          );
        }

        if (block.kind === 'code') {
          return (
            <pre
              key={index}
              className="overflow-x-auto rounded-lg border border-line bg-slate-950/60 p-3 font-mono text-[11px] leading-relaxed text-slate-300"
            >
              <code>{block.text}</code>
            </pre>
          );
        }

        if (block.kind === 'image') {
          return (
            <figure key={index} className="overflow-hidden rounded-lg border border-line bg-slate-900/40">
              <img src={block.src} alt={block.alt} loading="lazy" className="w-full object-cover" />
              {block.alt && (
                <figcaption className="px-3 py-2 text-[11px] text-slate-500">{block.alt}</figcaption>
              )}
            </figure>
          );
        }

        const [head, ...body] = block.rows;
        return (
          <div key={index} className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900/60 text-slate-400">
                <tr>
                  {head.map((cell, cellIndex) => (
                    <th key={cellIndex} className="whitespace-nowrap px-3 py-2 font-medium">
                      {renderInline(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.map((row, rowIndex) => (
                  <tr key={rowIndex} className="border-t border-line">
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex} className="px-3 py-2 text-slate-300">
                        {renderInline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
