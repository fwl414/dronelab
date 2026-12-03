import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { WORKSHOP_STORAGE_KEY, type WorkshopDraft } from '../lib/workshop';
import { useAppStore } from '../store/useAppStore';
import Workshop from './Workshop';

const renderWorkshop = () =>
  render(
    <MemoryRouter>
      <Workshop />
    </MemoryRouter>,
  );

const completeDraft = (
  overrides: Partial<WorkshopDraft> = {},
): WorkshopDraft => ({
  id: 'draft_seed',
  title: '电机转向判断',
  scenario: '四轴首次解锁后自转',
  question: '机身自转时应先检查什么？',
  options: ['桨叶是否装反', '电池电压', '遥控器电量', 'GPS 星数'],
  correctIndex: 0,
  explanation: '桨叶装反会导致反扭矩不平衡。',
  updatedAt: '2026-10-26T08:00:00.000Z',
  ...overrides,
});

const storedDrafts = (): WorkshopDraft[] =>
  JSON.parse(localStorage.getItem(WORKSHOP_STORAGE_KEY) ?? '[]') as WorkshopDraft[];

beforeEach(() => {
  localStorage.clear();
});

describe('创作工坊', () => {
  it('空状态展示一期边界与新建入口', () => {
    renderWorkshop();

    expect(screen.getByRole('heading', { name: '创作工坊' })).toBeInTheDocument();
    expect(screen.getByText(/一期边界：草稿只保存在当前浏览器/)).toBeInTheDocument();
    expect(screen.getByText('还没有草稿')).toBeInTheDocument();
    expect(screen.getByText('草稿 0/20')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新建草稿' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新建第一份草稿' })).toBeInTheDocument();
  });

  it('新建草稿后进入编辑器，并即时写入本地存储', () => {
    renderWorkshop();

    fireEvent.click(screen.getByRole('button', { name: '新建草稿' }));

    expect(screen.getByLabelText('关卡标题')).toHaveValue('未命名草稿');
    expect(screen.getByLabelText('选项 A')).toHaveValue('');
    expect(screen.getByLabelText('选项 D')).toHaveValue('');
    expect(screen.getByText('草稿 1/20')).toBeInTheDocument();
    expect(screen.getByText('待补充项')).toBeInTheDocument();
    expect(storedDrafts()).toHaveLength(1);
  });

  it('编辑完整草稿并保存，正确答案与解析写入本机', () => {
    renderWorkshop();
    fireEvent.click(screen.getByRole('button', { name: '新建草稿' }));

    fireEvent.change(screen.getByLabelText('关卡标题'), {
      target: { value: '电机转向与桨叶安装' },
    });
    fireEvent.change(screen.getByLabelText('场景说明（可选）'), {
      target: { value: '四轴装机后首次解锁自转' },
    });
    fireEvent.change(screen.getByLabelText('题干'), {
      target: { value: '机身自转时应先检查什么？' },
    });
    fireEvent.change(screen.getByLabelText('选项 A'), {
      target: { value: '桨叶是否装反' },
    });
    fireEvent.change(screen.getByLabelText('选项 B'), {
      target: { value: '电池电压' },
    });
    fireEvent.change(screen.getByLabelText('选项 C'), {
      target: { value: '遥控器电量' },
    });
    fireEvent.change(screen.getByLabelText('选项 D'), {
      target: { value: 'GPS 星数' },
    });
    fireEvent.click(screen.getByRole('radio', { name: '设为正确答案：选项 B' }));
    fireEvent.change(screen.getByLabelText('答案解析（可选）'), {
      target: { value: '电机转向与桨叶不匹配会破坏反扭矩平衡。' },
    });

    expect(screen.getByText('草稿完整')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));

    expect(
      screen.getByText('草稿已保存到当前浏览器。'),
    ).toBeInTheDocument();

    const [saved] = storedDrafts();
    expect(saved.title).toBe('电机转向与桨叶安装');
    expect(saved.question).toBe('机身自转时应先检查什么？');
    expect(saved.options).toEqual([
      '桨叶是否装反',
      '电池电压',
      '遥控器电量',
      'GPS 星数',
    ]);
    expect(saved.correctIndex).toBe(1);
    expect(saved.explanation).toBe('电机转向与桨叶不匹配会破坏反扭矩平衡。');
  });

  it('信息不完整时给出待补充项，并禁用预览', () => {
    renderWorkshop();
    fireEvent.click(screen.getByRole('button', { name: '新建草稿' }));

    fireEvent.change(screen.getByLabelText('关卡标题'), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: '保存草稿' }));

    expect(screen.getByText(/还有 \d+ 项待补充/)).toBeInTheDocument();
    expect(screen.getAllByText(/标题不能为空/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/题干不能为空/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: '预览答题' })).toBeDisabled();
  });

  it('从本地存储恢复草稿并预览答题结果', () => {
    localStorage.setItem(WORKSHOP_STORAGE_KEY, JSON.stringify([completeDraft()]));

    renderWorkshop();

    expect(screen.getByLabelText('关卡标题')).toHaveValue('电机转向判断');
    expect(screen.getByText('草稿 1/20')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '预览答题' }));
    fireEvent.click(screen.getByRole('button', { name: '预览选项：A' }));

    expect(screen.getByText('回答正确')).toBeInTheDocument();
    expect(screen.getByText(/解析：桨叶装反会导致反扭矩不平衡。/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重做预览' }));
    fireEvent.click(screen.getByRole('button', { name: '预览选项：C' }));

    expect(
      screen.getByText('回答错误，正确答案是 A'),
    ).toBeInTheDocument();
  });

  it('删除草稿同时清理本地存储', () => {
    localStorage.setItem(WORKSHOP_STORAGE_KEY, JSON.stringify([completeDraft()]));

    renderWorkshop();
    fireEvent.click(screen.getByRole('button', { name: '删除草稿' }));

    expect(screen.getByText('还没有草稿')).toBeInTheDocument();
    expect(screen.getByText('草稿 0/20')).toBeInTheDocument();
    expect(screen.getByText('草稿已从本机删除。')).toBeInTheDocument();
    expect(storedDrafts()).toHaveLength(0);
  });

  it('支持生成 JSON、按 id 合并导入，并提示错误格式', () => {
    localStorage.setItem(WORKSHOP_STORAGE_KEY, JSON.stringify([completeDraft()]));

    renderWorkshop();
    fireEvent.click(screen.getByRole('button', { name: '数据交换' }));

    const textarea = screen.getByLabelText('草稿 JSON') as HTMLTextAreaElement;
    fireEvent.click(screen.getByRole('button', { name: '生成 JSON' }));
    expect(textarea.value).toContain('电机转向判断');
    expect(screen.getByText(/已生成 1 份草稿的 JSON/)).toBeInTheDocument();

    fireEvent.change(textarea, {
      target: {
        value: JSON.stringify({
          version: 1,
          drafts: [
            completeDraft({
              id: 'draft_imported',
              title: '导入的草稿',
              question: '导入后能直接预览吗？',
            }),
          ],
        }),
      },
    });
    fireEvent.click(screen.getByRole('button', { name: '导入草稿' }));

    expect(
      screen.getByText('已导入 1 份草稿（新增 1、更新 0）。'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('关卡标题')).toHaveValue('导入的草稿');
    expect(storedDrafts()).toHaveLength(2);

    fireEvent.change(textarea, { target: { value: '{bad json' } });
    fireEvent.click(screen.getByRole('button', { name: '导入草稿' }));
    expect(screen.getByText(/JSON 解析失败/)).toBeInTheDocument();
  });

  it('草稿绑定知识点后可在预览中直接跳转', () => {
    localStorage.setItem(
      WORKSHOP_STORAGE_KEY,
      JSON.stringify([completeDraft({ nodeKey: 'hardware/motor' })]),
    );
    useAppStore.setState({
      activePartId: null,
      knowledgeNodes: [
        {
          id: 'motor_01',
          title: '无刷电机',
          category: 'HARDWARE',
          difficulty: 2,
          content: '',
          nodeKey: 'hardware/motor',
        },
      ],
    });

    renderWorkshop();
    fireEvent.click(screen.getByRole('button', { name: '预览答题' }));
    fireEvent.click(screen.getByRole('button', { name: '关联知识点：无刷电机' }));

    expect(useAppStore.getState().activePartId).toBe('motor_01');
  });
});
