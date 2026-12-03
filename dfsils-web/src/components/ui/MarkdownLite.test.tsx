import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownLite, parseMarkdownLite, stripMarkdown } from './MarkdownLite';

describe('轻量 Markdown 渲染', () => {
  it('把小节标题、加粗与行内代码渲染成对应元素', () => {
    render(
      <MarkdownLite content={'## 验证\n回环测试要**短接 TX 与 RX**，再执行 `make upload`。'} />,
    );

    expect(screen.getByRole('heading', { name: '验证' })).toBeInTheDocument();
    expect(screen.getByText('短接 TX 与 RX').tagName).toBe('STRONG');
    expect(screen.getByText('make upload').tagName).toBe('CODE');
  });

  it('区分有序列表与无序列表', () => {
    render(<MarkdownLite content={'1. 断电\n2. 对调线序\n\n- 检查共地\n- 确认电平'} />);

    const ordered = screen.getAllByRole('list')[0];
    const unordered = screen.getAllByRole('list')[1];
    expect(ordered.tagName).toBe('OL');
    expect(ordered).toHaveTextContent('断电');
    expect(unordered.tagName).toBe('UL');
    expect(unordered).toHaveTextContent('检查共地');
  });

  it('把管道表格渲染成表头与数据行，分隔行不显示', () => {
    render(<MarkdownLite content={'| Pin | 定义 |\n| --- | --- |\n| 2 | TX |'} />);

    expect(screen.getByRole('columnheader', { name: 'Pin' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '定义' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'TX' })).toBeInTheDocument();
    expect(screen.queryByText('---')).not.toBeInTheDocument();
  });

  it('代码块原样保留内容，不解析其中的 Markdown 标记', () => {
    render(<MarkdownLite content={'```bash\nmake px4_sitl gazebo\n# **不要**解析\n```'} />);

    const code = screen.getByText(/make px4_sitl gazebo/);
    expect(code.tagName).toBe('CODE');
    expect(code).toHaveTextContent('# **不要**解析');
    expect(code.textContent).not.toBe('');
  });

  it('纯文本内容按空行分段，不被当作 Markdown 破坏', () => {
    const blocks = parseMarkdownLite('第一段。\n\n第二段。');
    expect(blocks).toEqual([
      { kind: 'paragraph', text: '第一段。' },
      { kind: 'paragraph', text: '第二段。' },
    ]);
  });

  it('独立一行的图片渲染成配图，说明显示在图注里', () => {
    render(<MarkdownLite content={'正文介绍。\n\n![红色旧款 550](/images/lab/red-550.jpg)'} />);

    const image = screen.getByRole('img', { name: '红色旧款 550' });
    expect(image).toHaveAttribute('src', '/images/lab/red-550.jpg');
    expect(screen.getByText('红色旧款 550')).toBeInTheDocument();
    expect(screen.queryByText(/!\[/)).not.toBeInTheDocument();
  });

  it('摘要剥离标题、加粗、代码、表格行与图片行', () => {
    expect(stripMarkdown('## 标题\n**重点** `code`\n| a | b |\n![图](/a.jpg)')).toBe('标题 重点 code');
  });
});
