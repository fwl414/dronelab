import { ArrowUpRight, Download, ExternalLink, Search } from 'lucide-react';
import { useMemo, useState } from 'react';

/**
 * 固件 / 工具资源目录：只做策展与跳转，不在站内分发二进制。
 * 全部链接指向官方发布页，避免版本过期与来源不明的问题。
 */

type ResourceCategory = 'firmware' | 'gcs' | 'dev' | 'log' | 'driver' | 'sim';

const CATEGORIES: { value: ResourceCategory | 'all'; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'firmware', label: '飞控固件' },
  { value: 'gcs', label: '地面站' },
  { value: 'dev', label: '开发工具' },
  { value: 'log', label: '日志分析' },
  { value: 'driver', label: '驱动' },
  { value: 'sim', label: '仿真' },
];

interface ResourceItem {
  name: string;
  category: ResourceCategory;
  description: string;
  tags: string[];
  url: string;
  note: string;
}

const RESOURCES: ResourceItem[] = [
  {
    name: 'PX4 Autopilot',
    category: 'firmware',
    description: '官方源码与 Release 页面，按飞控板型号选择稳定版固件。',
    tags: ['PX4', '开源', '多旋翼/固定翼'],
    url: 'https://github.com/PX4/PX4-Autopilot/releases',
    note: '教学机统一使用 Stable 版本，升级前先备份参数',
  },
  {
    name: 'ArduPilot',
    category: 'firmware',
    description: 'Copter / Plane / Rover 固件与固件服务器，支持丰富的机型配置。',
    tags: ['ArduPilot', '多机型'],
    url: 'https://firmware.ardupilot.org/',
    note: '按飞控芯片选择对应目录，注意区分稳定版与最新版',
  },
  {
    name: 'QGroundControl',
    category: 'gcs',
    description: 'PX4 官方地面站，支持参数、航线、日志与固件烧录。',
    tags: ['PX4', '航线', '参数'],
    url: 'https://docs.qgroundcontrol.com/master/en/qgc-user-guide/getting_started/download_and_install.html',
    note: '日常调参与航线规划的主入口',
  },
  {
    name: 'Mission Planner',
    category: 'gcs',
    description: 'ArduPilot 生态的地面站，配置向导与日志分析都比较完整。',
    tags: ['ArduPilot', 'Windows'],
    url: 'https://ardupilot.org/planner/docs/mission-planner-installation.html',
    note: '做 ArduPilot 课程时与 QGC 二选一即可',
  },
  {
    name: 'MAVSDK',
    category: 'dev',
    description: '跨语言 MAVLink SDK，适合写航线任务与机队管理程序。',
    tags: ['MAVLink', 'Python/C++/Swift'],
    url: 'https://github.com/mavlink/MAVSDK',
    note: '面试项目里常用它做自动化任务',
  },
  {
    name: 'MAVProxy',
    category: 'dev',
    description: '命令行 MAVLink 工具，支持转发、日志与脚本化操作。',
    tags: ['MAVLink', 'CLI'],
    url: 'https://ardupilot.org/mavproxy/',
    note: '排查链路与多地面站转发时很顺手',
  },
  {
    name: 'pymavlink',
    category: 'dev',
    description: 'Python MAVLink 实现，解析日志、批量取参数都方便。',
    tags: ['Python', '日志解析'],
    url: 'https://github.com/ArduPilot/pymavlink',
    note: '适合把课堂日志处理成 CSV 做分析',
  },
  {
    name: 'PlotJuggler',
    category: 'log',
    description: '多通道时序曲线工具，可拖拽对比姿态、角速度与控制量。',
    tags: ['时序', '调参', 'ULog'],
    url: 'https://github.com/facontidavide/PlotJuggler',
    note: '配合本项目「数据流」页面的通道着色一起看',
  },
  {
    name: 'Flight Review',
    category: 'log',
    description: 'PX4 官方在线日志体检，自动给出振动、磁力计与姿态跟踪结论。',
    tags: ['体检', '振动', '在线'],
    url: 'https://review.px4.io/',
    note: '上传 ULog 前先确认不含敏感位置信息',
  },
  {
    name: 'FlightPlot',
    category: 'log',
    description: '轻量 ULog 曲线查看器，适合课堂演示与快速定位。',
    tags: ['ULog', 'Java'],
    url: 'https://github.com/PX4/FlightPlot',
    note: '老工具，胜在启动快',
  },
  {
    name: 'Zadig',
    category: 'driver',
    description: 'Windows 下把飞控/串口设备绑定到 WinUSB 或 libusb 驱动。',
    tags: ['Windows', 'USB', 'WebUSB'],
    url: 'https://zadig.akeo.ie/',
    note: 'WebUSB 连接失败时优先检查驱动绑定',
  },
  {
    name: 'CP210x 驱动',
    category: 'driver',
    description: 'Silicon Labs 串口桥驱动，常见于数传与调试转接板。',
    tags: ['串口', 'Windows/macOS'],
    url: 'https://www.silabs.com/developers/usb-to-uart-bridge-vcp-drivers',
    note: '装完在设备管理器确认端口号',
  },
  {
    name: 'FTDI VCP 驱动',
    category: 'driver',
    description: 'FT232 系列 USB 转串口驱动，接线沙盘里的常见芯片。',
    tags: ['串口', 'FT232'],
    url: 'https://ftdichip.com/drivers/vcp-drivers/',
    note: '注意区分正品芯片与克隆芯片',
  },
  {
    name: 'Gazebo',
    category: 'sim',
    description: 'PX4 SITL 常用仿真环境，支持相机、激光与风场插件。',
    tags: ['SITL', 'ROS', '仿真'],
    url: 'https://gazebosim.org/',
    note: '先跑通 SITL，再接 Gazebo 做视觉/避障',
  },
  {
    name: 'jMAVSim',
    category: 'sim',
    description: '轻量多旋翼仿真器，启动快，适合验证基础控制逻辑。',
    tags: ['SITL', '多旋翼'],
    url: 'https://github.com/PX4/jMAVSim',
    note: '没有显卡的机房也能跑',
  },
  {
    name: 'ArduPilot SITL',
    category: 'sim',
    description: 'ArduPilot 官方软件在环仿真，支持多机型与多实例。',
    tags: ['SITL', 'ArduPilot'],
    url: 'https://ardupilot.org/dev/docs/sitl-simulator-software-in-the-loop.html',
    note: '配合 MAVProxy 可以做编队实验',
  },
];

const matches = (item: ResourceItem, keyword: string): boolean => {
  if (!keyword) return true;
  const text = `${item.name} ${item.description} ${item.tags.join(' ')} ${item.note}`.toLowerCase();
  return text.includes(keyword.toLowerCase());
};

export default function Resources() {
  const [category, setCategory] = useState<ResourceCategory | 'all'>('all');
  const [keyword, setKeyword] = useState('');

  const visible = useMemo(
    () =>
      RESOURCES.filter(
        (item) => (category === 'all' || item.category === category) && matches(item, keyword),
      ),
    [category, keyword],
  );

  return (
    <div className="h-full overflow-y-auto px-8 py-8">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent/10 text-accent">
          <Download size={17} />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-100">资源下载</h2>
          <p className="text-xs text-slate-500">
            飞控固件、地面站、开发与日志工具、驱动与仿真环境，统一指向官方发布页
          </p>
        </div>
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {CATEGORIES.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setCategory(item.value)}
              aria-pressed={category === item.value}
              className={[
                'rounded-full border px-3 py-1 text-[11px] transition-colors',
                category === item.value
                  ? 'border-accent/50 bg-accent/10 text-accent'
                  : 'border-line text-slate-400 hover:border-slate-600',
              ].join(' ')}
            >
              {item.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 rounded-lg border border-line bg-slate-900/50 px-3 py-1.5 sm:w-64">
          <Search size={13} className="shrink-0 text-slate-500" />
          <input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            aria-label="搜索资源"
            placeholder="搜索工具或关键词"
            className="min-w-0 flex-1 bg-transparent text-xs text-slate-200 outline-none placeholder:text-slate-600"
          />
        </label>
      </div>

      <p className="mb-3 text-[11px] text-slate-500">
        共 {visible.length} 项。本站不托管安装包，下载前请核对官网域名与版本说明。
      </p>

      {visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-panel/40 px-6 py-12 text-center">
          <p className="text-sm text-slate-400">没有匹配的资源</p>
          <p className="mt-1 text-[11px] text-slate-500">换个关键词，或切回「全部」分类。</p>
        </div>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((item) => (
            <li key={item.url} className="flex flex-col rounded-xl border border-line bg-panel/70 p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm text-slate-100">{item.name}</p>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`打开 ${item.name} 官方页面`}
                  className="shrink-0 text-slate-500 transition-colors hover:text-accent"
                >
                  <ExternalLink size={14} />
                </a>
              </div>
              <p className="mt-1.5 flex-1 text-[11px] leading-5 text-slate-400">
                {item.description}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {item.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded border border-line px-1.5 py-0.5 text-[10px] text-slate-500"
                  >
                    {tag}
                  </span>
                ))}
              </div>
              <p className="mt-2 border-t border-line pt-2 text-[10px] leading-4 text-slate-500">
                {item.note}
              </p>
              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="mt-2 flex items-center gap-1 text-[11px] text-accent/80 transition-colors hover:text-accent"
              >
                前往官方页面
                <ArrowUpRight size={11} />
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
