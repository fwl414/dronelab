import { useEffect, useRef, useState } from 'react';
import { findKnowledgeById } from '../../data/mockKnowledge';
import type { WiringCheckItem } from '../../lib/wiringCheck';
import { useAppStore } from '../../store/useAppStore';

interface Lesson {
  principle: string;
  nodeKey?: string;
  mockId?: string;
  question?: string;
  options?: { text: string; explanation: string }[];
  answer?: number;
}

const lessons: Record<string, Lesson> = {
  short: {
    principle: '电源正极不能直接接到 GND，否则会形成短路。实机必须先断电、拆桨，再核对极性与焊点，不能带电试错。',
    nodeKey: 'hardware/battery/lipo',
    mockId: 'battery_lipo_01',
    question: '发现 BAT 直接接到了 GND，应该先做什么？',
    options: [
      { text: '先断电，再拆除短路线并核对极性', explanation: '先切断能量来源，再排查短路；修改后仍需重新检查。' },
      { text: '保持通电，换一根更粗的线', explanation: '加粗导线不能消除短路，继续通电可能损坏电池和板卡。' },
      { text: '只修改信号协议', explanation: '短路属于电源接线问题，修改通信协议不能修复它。' },
    ],
    answer: 0,
  },
  signal: {
    principle: '先核对供电电压与信号类型，再连线：5V 不能当作 3V3，UART 要 TX 接 RX、RX 接 TX，并共地。',
    nodeKey: 'hardware/lab550/wiring',
    mockId: 'serial_01',
    question: '电平兼容的两个 UART 设备应该怎样连接？',
    options: [
      { text: 'TX 接 TX，RX 接 RX', explanation: 'TX 是发送端，两个发送端相连不能把数据送入对方的 RX。' },
      { text: 'TX 接对方 RX，RX 接对方 TX，并共地', explanation: '发送端连接接收端，公共地提供一致的电平参考。' },
      { text: '把 TX 接到 5V 电源', explanation: 'UART 信号线不是供电线，连接到电源会造成电平或信号不匹配。' },
    ],
    answer: 1,
  },
  fanout: {
    principle: '本模拟器中，UART、LED、视频等信号焊盘要求一对一连接；同一设备的 TX/RX 还必须留在同一组串口，不能拆到两个端口。先找出被多根线占用或跨端口使用的信号。',
    nodeKey: 'hardware/lab550/wiring',
    mockId: 'serial_01',
    question: '同一设备的 TX 接在 UART1、RX 却接到 UART2，应怎样调整？',
    options: [
      { text: '两个端口都用了，保留现状', explanation: 'TX/RX 拆开会让同一设备的串口通信不完整，端口表也会判为冲突。' },
      { text: '把 TX 改接到 GND', explanation: '把信号接到地不解决跨端口问题，还会造成新的信号错误。' },
      { text: '把 TX/RX 移到同一组串口，并移除多余分支', explanation: '同一设备使用同一组串口，并保持每个信号焊盘一对一连接。' },
    ],
    answer: 2,
  },
  motor: {
    principle: '本练习要求电机三相来自同一组电调，并按 A/B/C 对齐；飞控 M1–M4 与电调编号一一对应。实机调整转向与校准必须拆桨。',
    nodeKey: 'hardware/esc/protocol',
    mockId: 'esc_01',
    question: '按本练习的规则，电机 A/B/C 应接到哪组输出？',
    options: [
      { text: 'M1A、M1B、M1C，依次对应 A/B/C', explanation: '三相同组且相序对齐，飞控与电调的信号编号也应一致。' },
      { text: 'M1A、M2B、M3C', explanation: '这三根线来自不同电调组，不能组成同一台电机的三相输出。' },
      { text: 'M1B、M1A、M1C', explanation: '实机交换两相可改变转向，但本练习的检查规则要求 A/B/C 相序对齐。' },
    ],
    answer: 0,
  },
  led: {
    principle: 'LED 数据有方向：飞控 LED 输出接灯条 DIN；串接下一条时，上一级 DOUT 接下一级 DIN，而不是 DIN 接 DIN。',
    question: '飞控 LED 焊盘应该连接灯条的哪个焊盘？',
    options: [
      { text: 'DOUT', explanation: 'DOUT 是灯条向下一级发送数据的输出，不能作为飞控数据的入口。' },
      { text: 'DIN', explanation: 'DIN 是灯条的数据输入，接收飞控 LED 输出。' },
      { text: '5V', explanation: '5V 是供电焊盘，不是 LED 数据输入。' },
    ],
    answer: 1,
  },
  video: {
    principle: '摄像头 VIDEO 必须能到达图传 VIDEO，可以直连，也可以经飞控 CAM 输入与 VTX 输出形成 OSD 链路。只有供电不代表视频已接通。',
    mockId: 'vtx_01',
    question: '经飞控 OSD 传输画面时，哪条链路完整？',
    options: [
      { text: '摄像头只接电源，图传只接电源', explanation: '供电不能代替视频信号线，摄像头画面仍无法到达图传。' },
      { text: '摄像头 VIDEO 接到 UART TX', explanation: '模拟视频与 UART 是不同信号，不能互相替代。' },
      { text: '摄像头 VIDEO → 飞控 CAM，飞控 VTX → 图传 VIDEO', explanation: '飞控的 CAM/VTX 内部桥接使视频信号能到达图传。' },
    ],
    answer: 2,
  },
  required: {
    principle: '按报告逐个核对必需焊盘。电源、地和必要信号都要连接；导线没有错接，不代表所有必需连接已经齐全。',
    nodeKey: 'hardware/lab550/wiring',
    mockId: 'labwiring_01',
    question: '没有红色错线，但仍提示必需焊盘未连接，应该怎样做？',
    options: [
      { text: '按缺线清单补齐对应连接，再重新检查', explanation: '检查完整性需要逐项补齐必需焊盘，并验证新连接是否正确。' },
      { text: '直接认为已经通过', explanation: '没有错线只说明已有连接未被标错，缺少的连接仍然存在。' },
      { text: '把任意两个空焊盘连起来', explanation: '补线必须核对电压、类型和方向，随意连接会引入新的错误。' },
    ],
    answer: 0,
  },
  source: {
    principle: '两个稳压输出即使都标为 5V，也不能在本练习中直接并联，可能互相倒灌。负载可以共用合适的电源，但不能把两个电源输出接在一起。',
    mockId: 'pm_01',
    question: '两个独立的 5V 稳压输出被接在一起，应怎样处理？',
    options: [
      { text: '电压标注相同，保留并联', explanation: '标注相同不代表实际输出完全一致，直接并联可能产生倒灌。' },
      { text: '断电后拆开输出间连接，选用合适的一路供电', explanation: '拆开独立输出，核对负载所需电压与供电能力后再检查。' },
      { text: '再接入第三个 5V 输出', explanation: '增加稳压输出不会消除冲突，反而引入更多可能倒灌的路径。' },
    ],
    answer: 1,
  },
  power: {
    principle: '焊盘互相连通不等于有电：电池正负极要完整接入，飞控 BAT 要有电池电压，5V 配件还要到达飞控或图传的 5V 输出。没有电源来源的环形互连在实机上不会工作。',
    nodeKey: 'hardware/lab550/wiring',
    mockId: 'labwiring_01',
    question: '接收机和 GPS 互相连了 5V、GND、TX/RX，但没有接电池，为什么仍不能工作？',
    options: [
      { text: '因为没有有效的电源来源，焊盘之间只是互相连通', explanation: '电能不能由两个负载互相产生，必须从电池经飞控或图传供电。' },
      { text: '因为 TX 和 RX 没有接成同名', explanation: '串口交叉本身是正确的，问题在于整条链路没有电源。' },
      { text: '因为 GPS 不需要 GND', explanation: 'GPS 需要共地，缺少地线本身就是另一个错误。' },
    ],
    answer: 0,
  },
  empty: {
    principle: '先返回画布，打开顶部「配件」，添加飞控和接收机，再依次点两个焊盘连线。也可以加载「完整接线示例」，观察供电、地与信号的对应关系后再自己练习。',
    nodeKey: 'hardware/lab550/wiring',
    mockId: 'labwiring_01',
  },
};

export default function WiringLearningPanel({ item, stale }: { item: WiringCheckItem; stale: boolean }) {
  const nodes = useAppStore((state) => state.knowledgeNodes);
  const setActivePartId = useAppStore((state) => state.setActivePartId);
  const [choice, setChoice] = useState<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const lesson = lessons[item.id];
  const node = lesson && (
    (lesson.nodeKey ? nodes.find((candidate) => candidate.nodeKey === lesson.nodeKey) : undefined) ??
    (lesson.mockId ? nodes.find((candidate) => candidate.id === lesson.mockId) ?? findKnowledgeById(lesson.mockId) : undefined)
  );

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <section aria-label={`学习与练习：${item.label}`} className="mt-3 space-y-3 text-xs leading-5">
      <h3 ref={headingRef} tabIndex={-1} className="font-semibold">{item.label}</h3>
      <p className="text-[var(--ws-muted)]">{item.detail}</p>
      <p>{lesson?.principle ?? '请根据检查说明核对接线，修改后重新检查。'}</p>
      <div>
        <button
          type="button"
          disabled={!node}
          onClick={() => node && setActivePartId(node.id)}
          className="rounded border border-[var(--ws-border)] px-2 py-1 text-[var(--ws-text)] hover:bg-[var(--ws-hover)] disabled:opacity-50"
        >
          阅读相关知识
        </button>
        <p className="mt-1 text-[var(--ws-muted)]">
          {node ? `相关背景：${node.title}` : '暂无匹配的知识节点，请先参考上方原理。'}
        </p>
      </div>
      <p className="text-[var(--ws-muted)]">本地练习，不计入云端成绩</p>
      {lesson?.question && lesson.options && (
        <fieldset className="min-w-0 space-y-2">
          <legend className="mb-2 font-medium">{lesson.question}</legend>
          {lesson.options.map((option, index) => (
            <button
              key={option.text}
              type="button"
              aria-pressed={choice === index}
              onClick={() => setChoice(index)}
              className={`block w-full rounded border px-2 py-1.5 text-left hover:bg-[var(--ws-hover)] ${choice === index ? 'border-sky-400' : 'border-[var(--ws-border)]'}`}
            >
              {option.text}
            </button>
          ))}
        </fieldset>
      )}
      {choice !== null && lesson?.options && (
        <div role="status" className="rounded border border-[var(--ws-border)] p-2">
          <p>{choice === lesson.answer ? '回答正确。' : '还不正确，请再试一次。'}{lesson.options[choice].explanation}</p>
          <p className="mt-1 text-[var(--ws-muted)]">练习作答不会修复接线，请返回画布修改，再重新检查。</p>
          {choice !== lesson.answer && (
            <button type="button" onClick={() => setChoice(null)} className="mt-1 underline">再试一次</button>
          )}
        </div>
      )}
      {stale && <p className="text-[#f8cf83]">当前内容来自上次检查，画布修改后的结果以重新检查为准。</p>}
    </section>
  );
}
