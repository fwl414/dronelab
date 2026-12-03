import type { KnowledgeNode } from '../types';
import labKnowledgeJson from './labKnowledge.json';
import officialKnowledgeJson from './officialKnowledge.json';

/**
 * 实验室真机与官方文档进阶知识节点。
 * 与后端 seed 共用同一份 JSON，避免在线/离线两套内容漂移；
 * JSON 里多出的 quizzes / sourceUrl 字段前端不渲染，保留给后端使用。
 */
const labKnowledge = labKnowledgeJson as unknown as KnowledgeNode[];
const officialKnowledge = officialKnowledgeJson as unknown as KnowledgeNode[];

// MVP 阶段的 Mock 知识点：内容取自项目真实硬件经验（非占位文本）
// 后续 Sprint 5 接入后端后，这份数据由 /api/knowledge 返回
export const mockKnowledge: KnowledgeNode[] = [
  {
    id: 'motor_01',
    title: '无刷电机',
    category: 'HARDWARE',
    content:
      '无刷电机通过电调把电池的直流电逆变成三相交流电，靠定子线圈产生的旋转磁场驱动转子永磁体转动。' +
      '四旋翼采用对角同向、相邻反向的布置：PX4 Quad-X 编号下 M1 前右与 M2 后左逆时针，M3 前左与 M4 后右顺时针，' +
      '两组反扭矩相互抵消，机体才不会自旋。' +
      '注意：电机转向由电调输出线序决定，任意交换三根线中的两根即可反转。',
    videos: [
      {
        url: 'https://www.youtube.com/watch?v=drf3nycn3aY&t=0',
        title: '无刷电机！电机中的高端货，原理反而更简单！',
      },
      {
        url: 'https://www.youtube.com/watch?v=J_pLCGmSW2c&t=65',
        title: 'Quad build #6：安装电机、电调与电源走线',
      },
      {
        url: 'https://www.bilibili.com/video/BV1xx411c7mD?t=42',
      },
    ],
  },
  {
    id: 'prop_fr',
    title: '前右螺旋桨（CCW）',
    category: 'HARDWARE',
    content:
      '前右桨装在 M1 电机上，从机头方向看逆时针旋转，桨叶攻角朝上把空气向下推，产生升力。' +
      '它与对角的后左桨同向、同为逆时针；与相邻的前左、后右桨反向，四支桨的反扭矩正好两两抵消。' +
      '更换时只能用同为 CCW 的正桨，正反桨混装会导致机身自旋甚至翻机。',
  },
  {
    id: 'prop_fl',
    title: '前左螺旋桨（CW）',
    category: 'HARDWARE',
    content:
      '前左桨装在 M3 电机上，顺时针旋转，与前右桨互为反向。' +
      '桨叶通常用颜色或桨夹标识区分正反：同一对角线上必须装同向桨，相邻两支必须是反向桨。' +
      '检查方法：轻推油门看四支桨的旋转方向，若与 PX4 Quad-X 定义不符，先对调该电机任意两根相线再起飞。',
  },
  {
    id: 'prop_br',
    title: '后右螺旋桨（CW）',
    category: 'HARDWARE',
    content:
      '后右桨装在 M4 电机上，顺时针旋转，与前左桨同向、与对角的后左桨反向。' +
      '它是姿态控制的主要执行面：飞控通过四支桨的差速改变升力分布，实现俯仰、横滚与偏航。' +
      '桨叶缺口、裂纹或动平衡变差会直接引入高频振动，进而污染 IMU 数据，务必成对更换。',
  },
  {
    id: 'prop_bl',
    title: '后左螺旋桨（CCW）',
    category: 'HARDWARE',
    content:
      '后左桨装在 M2 电机上，逆时针旋转，与前右桨同向。' +
      '对角同向的布局让两组反扭矩相互抵消：若把任意一支桨装反，偏航通道会立刻出现持续修正甚至失控。' +
      '桨距与桨径决定推力效率：大桨径配低 KV 电机适合长航时，小桨径配高 KV 电机响应更快。',
  },
  {
    id: 'fc_01',
    title: '飞控（CUAV / Pixhawk）',
    category: 'HARDWARE',
    content:
      '飞控是整机的“大脑”，负责姿态解算、控制律运算与外设调度。' +
      '主控通过 IMU 获取角速度与加速度，融合后输出 PWM / DShot 给电调，同时经 TELEM 口与地面站通信。' +
      '接线关键：TELEM2 为 7Pin，Pin1 为 5V（接外设时悬空），Pin2/3 为 TX/RX，Pin6 为 GND，必须与转接模块交叉连接。',
    videos: [
      {
        url: 'https://www.youtube.com/watch?v=EwIJKjR73OM&t=165',
        title: 'CUAV Pixhawk V6X 开箱与接口介绍',
      },
    ],
  },
  {
    id: 'gps_01',
    title: 'GPS / RTK 天线',
    category: 'PROTOCOL',
    content:
      'GPS 模块提供经纬度与高度，是定点、返航、航线任务的基础。' +
      'RTK 通过基站差分把定位精度从米级提升到厘米级，但需要额外的数传链路回传差分数据。' +
      '安装要点：天线必须远离 4G 模块与图传天线（建议 ≥ 5–10cm），并尽量抬高避开碳纤维机臂遮挡。',
    videos: [
      {
        url: 'https://www.youtube.com/watch?v=en_a5XBx2vU&t=16',
        title: 'u-blox & PX4 RTK integration on M8P',
      },
      {
        url: 'https://www.bilibili.com/video/BV1yy411c7nE?t=15',
      },
    ],
  },
  {
    id: 'computer_01',
    title: '机载计算机',
    category: 'HARDWARE',
    content:
      '机载计算机是挂在飞控上方的红色模块，负责跑视觉、避障、航线规划这类重计算任务。' +
      '它不直接控电机，而是通过网口或 USB 与飞控建立 MAVLink 连接，把目标位置、速度指令下发给飞控，' +
      '再由飞控做姿态与电机闭环。' +
      '注意：机载计算机要单独供电（通常 5V/12V BEC），并做好减震与散热，否则会拖垮飞控的 IMU。',
  },
  {
    id: 'battery_01',
    title: '动力电池',
    category: 'HARDWARE',
    content:
      '动力电池挂在机腹电池仓内，为电调与电机提供大电流。' +
      '选型看三个参数：电压（如 6S 22.2V 决定电机转速）、容量（Ah 决定续航）、放电倍率（C 值决定瞬时电流）。' +
      'XT90 插头能承受大电流，插拔时先接负极再接正极，避免打火。' +
      '长期存放请把单片电压放到 3.8V 左右，满电或过放都会加速鼓包。',
  },
  {
    id: 'bay_01',
    title: '电池仓',
    category: 'HARDWARE',
    content:
      '电池仓由机腹托板、四周限位围框和两根扎带组成，作用是把电池牢牢固定在重心附近。' +
      '电池越靠近重心，俯仰与横滚的转动惯量越小，姿态响应越干脆。' +
      '更换电池时先松扎带、再从仓内抽出；起飞前必须确认扎带扣紧、XT90 插头没有虚接，' +
      '否则大电流下接触电阻发热，严重时会空中断电。',
  },
  {
    id: 'radio_01',
    title: '数传电台',
    category: 'PROTOCOL',
    content:
      '数传电台负责把飞控的遥测数据（姿态、位置、电压、飞行模式）回传给地面站，同时把地面站的指令发回飞控。' +
      '常见 915MHz / 2.4GHz 频段，串口波特率通常设为 57600，协议走 MAVLink。' +
      '安装要点：天线尽量垂直向下、远离 GPS 与图传天线，否则会压低定位精度；' +
      '起飞前先在地面确认心跳包与链路质量，再解锁。',
    videos: [
      {
        url: 'https://www.youtube.com/watch?v=VakhFXMNp98&t=11',
        title: 'Modern PixHawk Telemetry Radios: 选型与设置',
      },
    ],
  },
  {
    id: 'frame_01',
    title: '机架与机臂',
    category: 'HARDWARE',
    content:
      '机架是整机骨架：上下两层碳纤维板用四根铝柱撑开，四根碳管机臂通过折叠快拆夹块固定，臂端再装 CNC 电机座。' +
      '轴距与机臂长度决定桨盘面积：轴距越大，同转速下推力越足、抗风越好，但机动性与便携性下降。' +
      '碳板厚度（常见 3–6mm）和机臂管径决定刚性，结构偏软会让振动顺着机臂传回 IMU，表现为姿态抖动或高度漂移。' +
      '组装时四颗夹块螺栓对角均匀拧紧，折叠关节的锁紧销必须到位；每次飞行前检查机臂有无裂纹、铝柱有无松动。',
  },
  {
    id: 'landing_01',
    title: '起落架',
    category: 'HARDWARE',
    content:
      '起落架是四条从机身四角向外下方伸出的斜撑，下半段套泡棉护套并缠红黑条纹，底部是橡胶脚垫。' +
      '它把机腹的电池、电台、图传抬离地面（离地间隙一般 15–25cm），并把落地冲击吸收在泡棉与脚垫上，保护机腹设备。' +
      '泡棉既减震又防滑，拆装运输时还可以把斜撑折起减小包装体积。' +
      '检查要点：脚垫是否脱落、泡棉是否压扁开裂、斜撑夹块有无裂纹；硬着陆后先复查起落架再起飞。',
  },
  {
    id: 'esc_01',
    title: '电调（四合一）',
    category: 'HARDWARE',
    content:
      '电调（ESC）把电池的直流电逆变成三相交流电，按飞控给出的油门信号控制电机转速，是飞控与电机之间的执行环节。' +
      '这台机器用四合一电调，四路输出共用一块散热铝块，MOS 管的热量靠朝下的散热齿带走，持续电流规格通常按单路 60–80A 选型。' +
      '信号协议常用 PWM / DShot；DShot 是数字协议，无需行程校准，抗干扰更好。' +
      '接线时注意三相线顺序，任意对调两根即可反转；电调行程校准必须在拆桨状态下做，否则上电瞬间可能伤到人。' +
      '常见故障：MOS 烧毁（上电即冒烟）、焊点虚接（大电流下掉电）、散热不足（高油门自动降功率）。',
  },
  {
    id: 'pm_01',
    title: '电源模块 PM02',
    category: 'HARDWARE',
    content:
      '电源模块（PM02）串在电池与飞控之间，把电池电压、电流采样后通过模拟口送给飞控，同时输出稳定的 5V 给飞控与接收机。' +
      '飞控靠它计算剩余电量、电流消耗与电压补偿，因此参数里必须正确填写电池容量、分压比与电流系数，否则电量显示会偏差很大。' +
      '接线顺序：电池 XT90 → 电源模块 → 飞控 POWER 口；电流采样线要远离电机相线，避免大电流干扰。' +
      '常见故障：电压读数跳变（插头虚接）、飞控反复重启（BEC 过载或输入欠压），上电前先量输出端 5V。',
  },
  {
    id: 'rx_01',
    title: '遥控接收机',
    category: 'PROTOCOL',
    content:
      '遥控接收机把遥控器摇杆指令以 SBUS / CRSF 协议送进飞控，是人工接管与失控保护的最后一道链路。' +
      '两根 2.4G 天线要互成 90° 摆放，避免机体姿态变化时两根同时进入信号盲区；天线尽量远离碳板与金属件。' +
      '使用前先对频，再在飞控里完成遥控器校准、通道映射与失控保护（Failsafe）测试：关掉遥控器应能看到模式切换或自动返航。' +
      '接收机通常由飞控 5V 供电，注意协议与电压匹配；起飞前确认 RSSI / LQ 链路质量。',
  },
  {
    id: 'vtx_01',
    title: '图传（VTX）',
    category: 'PROTOCOL',
    content:
      '图传（VTX）把相机画面实时回传给地面端，常用 5.8G 频段，与 2.4G 遥控、915M 数传分频段共存。' +
      '功率常见 25 / 200 / 600mW：功率越大距离越远，但发热与耗电也更高；多机同飞要错开频点并留出保护带。' +
      '天线必须拧紧再上电，空载发射会烧功放；天线极化方向要一致，地面端天线尽量与机载天线保持平行。' +
      '供电多为 5V / 9V / 12V，接错电压会直接烧模块；飞行前确认画面延迟与信号强度。',
  },
  // ---------- PX4 基础概念（对齐官方 Basic Concepts，补充离线缺失） ----------
  {
    id: 'platform_01',
    title: '机型分类',
    category: 'HARDWARE',
    difficulty: 1,
    content:
      'PX4 支持多种载具：多旋翼、直升机、固定翼、VTOL、地面车、水面船与水下航行器等。\n\n' +
      '多旋翼能精准悬停与垂直起降，适合航拍、巡检与短程任务；固定翼续航长、覆盖广，适合测绘与巡线；' +
      'VTOL 兼顾两者但结构更复杂；直升机效率高，但机械复杂、操作难度大。\n\n' +
      '选型先看任务：需要悬停定点选多旋翼；长航时大范围选固定翼或 VTOL；' +
      '室内或无 GNSS 环境要考虑光流与视觉定位。',
  },
  {
    id: 'gcs_01',
    title: '地面站 QGC',
    category: 'PROTOCOL',
    difficulty: 2,
    content:
      '地面站（GCS）运行在地面电脑或平板上，通过数传电台或 4G 链路与机体建立双向 MAVLink 连接。\n\n' +
      'QGroundControl（QGC）可以查看实时姿态、位置、电压与链路质量，规划并上传航线，' +
      '设置电子围栏，修改参数、校准传感器与烧录固件；Auterion Mission Control（AMC）更偏飞行操作。\n\n' +
      '使用要点：数传的频段与波特率必须两端一致；起飞前先确认心跳包与链路质量；' +
      '刷固件或改参数前先导出备份，避免把调试中的配置带上天。',
  },
  {
    id: 'imu_01',
    title: '机载传感器最小集',
    category: 'HARDWARE',
    difficulty: 2,
    content:
      '飞控靠传感器确定姿态、角速率、航向、高度、速度与电量，这些状态是稳定飞行与自主控制的前提。\n\n' +
      '最小配置是陀螺仪、加速度计、磁力计（罗盘）与气压计，Pixhawk 系列已板载；' +
      '自动模式还需要 GNSS/罗盘模块，固定翼与 VTOL 建议加空速管，测距雷达可让降落更平顺并支持地形跟随，' +
      '光流传感器能在无 GNSS 环境辅助定位。\n\n' +
      '装机注意：磁力计远离电机相线、电源线与图传天线；装好后必须做传感器校准，' +
      '并检查内外罗盘一致性，偏差过大先排查干扰再起飞。',
  },
  {
    id: 'safety_01',
    title: '安全开关 / 蜂鸣器 / LED',
    category: 'HARDWARE',
    difficulty: 1,
    content:
      '很多整机带安全开关，必须先按下才允许解锁；解锁后电机上电、桨可能转动。' +
      '它通常与蜂鸣器、UI LED 一起集成在 GPS 模块上，接飞控的 GPS1 口。\n\n' +
      '蜂鸣器用不同音调提示上电自检、解锁成功、低电量与 failsafe，UI LED 用颜色和闪烁表示当前是否可飞；' +
      '没有 SD 卡时，PX4 会在启动时播放两遍格式失败提示音。\n\n' +
      '参数 COM_SAFETY_MODE 控制安全开关是否启用，CBRK_BUZZER 可关闭提示音。' +
      '安全开关属于可选件；更稳妥的习惯是任何时候都不要靠近已经上电的机体。',
  },
  {
    id: 'payload_01',
    title: '载荷与相机',
    category: 'HARDWARE',
    difficulty: 1,
    content:
      '载荷是机体为完成任务携带的设备：测绘相机、巡检传感器、投放货物、喊话器、探照灯等。\n\n' +
      '载荷一般接在飞控的 MAIN / AUX 输出口（PWM 或 DroneCAN），可在航线任务中自动触发，' +
      '也可由遥控器通道、摇杆或地面站用 MAVLink 指令手动触发。\n\n' +
      '装机要点：先核对载荷的工作电压与电流，大功率设备单独 BEC 供电，避免拖垮飞控；' +
      '载荷与云台要远离 GPS/罗盘；起飞前在地面完成触发与云台动作测试。',
  },
  {
    id: 'arming_01',
    title: '解锁与加锁',
    category: 'PROTOCOL',
    difficulty: 1,
    content:
      '解锁（Arm）让电机上电、桨可以转动；加锁（Disarm）切断动力。\n\n' +
      '解锁前 PX4 会做预检：传感器校准、EKF 收敛、定位质量、电池电压、遥控器与 failsafe 配置、' +
      '安全开关状态等，任一项不满足都会拒绝解锁，并在 QGC 给出具体原因。\n\n' +
      '解锁方式：遥控器油门低位加解锁摇杆组合，或在地面站点击解锁。' +
      '地面测试先拆桨；解锁后确认电机转向与怠速；落地后先加锁再靠近机体，空中加锁等同于坠机。',
  },
  {
    id: 'mode_01',
    title: '飞行模式',
    category: 'PROTOCOL',
    difficulty: 2,
    content:
      '飞行模式决定飞控如何使用传感器与遥控输入。常用模式：\n\n' +
      '- Stabilized / Manual：只稳定姿态，摇杆直接控制角度。\n' +
      '- Altitude：稳住高度，摇杆控制水平速度与航向，不需要 GPS。\n' +
      '- Position：GPS 辅助定点，松杆自动刹车悬停。\n' +
      '- Mission：按上传的航线自动飞行。\n' +
      '- Return：自动爬升、返航并降落。\n' +
      '- Land：原地自动降落。\n' +
      '- Offboard：由机载计算机或地面站以 MAVLink 指令控制。\n\n' +
      '模式通常由遥控器通道切换，也可在地面站切换；切换前先确认该模式对定位与传感器的要求，' +
      '例如 Position / Mission 需要良好 GPS。',
  },
  {
    id: 'failsafe_01',
    title: '失控保护（Failsafe）',
    category: 'PROTOCOL',
    difficulty: 3,
    content:
      '失控保护在链路或电量异常时自动接管，避免机体失控。' +
      '常见触发源：遥控信号丢失、数传链路丢失、电池电压或电量过低、飞出电子围栏、Offboard 指令中断。\n\n' +
      '处置动作可配置为继续任务、悬停、返航（RTL）或原地降落。相关参数：COM_RC_LOSS_T（遥控丢失判定）、' +
      'COM_DL_LOSS_T（数传丢失判定）、COM_LOW_BAT_ACT / COM_LOW_BAT_FAIL（低电动作）、' +
      'NAV_DLL_ACT（数传丢失动作）。\n\n' +
      '验证方法：拆桨、解锁后在安全场地关闭遥控器，确认地面站按预期进入 failsafe；每次改完参数都要复测。',
  },
  {
    id: 'rc_01',
    title: '遥控器与通道',
    category: 'PROTOCOL',
    difficulty: 2,
    content:
      '遥控器通过 2.4G 把摇杆、开关与通道值发到机载接收机，再由接收机以 SBUS / CRSF 送进飞控。\n\n' +
      '装好后要在地面站完成通道映射、行程校准与模式开关配置：至少留出姿态/定高/定点与返航的切换通道，' +
      '并确认油门低位时才能解锁。\n\n' +
      '起飞前必须做失控保护测试：关闭遥控器应观察到模式切换、返航或降落。' +
      '接收机天线互成 90°，远离碳板与金属件，避免姿态变化时同时进入信号盲区。',
  },
  {
    id: 'mission_01',
    title: '任务与航线',
    category: 'PROTOCOL',
    difficulty: 2,
    content:
      '航线任务由一串航点组成，每个航点包含经纬度、高度、速度、航点类型以及可选的云台/相机动作，' +
      '在 QGC 规划后上传到飞控。\n\n' +
      '切到 Mission 模式即自动执行，可暂停、继续或随时切回返航；执行前逐点核对高度与转弯半径，' +
      '并设置电子围栏、返航高度与失控保护动作。\n\n' +
      '注意：航点坐标依赖定位质量，GPS 未收敛或罗盘偏差大时不要上传任务；' +
      '山区与高楼环境要预留爬升余量，避免航线贴地。',
  },
  {
    id: 'ulog_01',
    title: 'SD 卡与飞行日志',
    category: 'PROTOCOL',
    difficulty: 2,
    content:
      'PX4 把飞行日志以 ULog 格式写入飞控 SD 卡，记录传感器、状态估计、控制输出、模式切换与事件。\n\n' +
      '排查顺序：振动 → EKF 创新 → 姿态跟踪 → 电池电压。日志还能用于复现参数问题与检查 failsafe 是否按预期触发。\n\n' +
      'SD 卡不是必需件，但缺卡时无法存日志、保存任务或使用 DroneCAN 外设，启动还会响两遍格式失败提示音；' +
      'Pixhawk 最大支持 32GB，建议用高耐久卡并定期导出。',
  },
  {
    id: 'px4_01',
    title: 'PX4 飞行栈',
    category: 'CODE',
    difficulty: 3,
    content:
      'PX4 是运行在 NuttX 实时操作系统上的开源飞控固件（flight stack），' +
      '负责状态估计、控制律、混控输出、安全保护与任务执行，支持多旋翼、固定翼、VTOL、地面与水下机型。\n\n' +
      '它与 QGC 地面站、Pixhawk 硬件以及 MAVSDK / ROS 2 组成完整平台；' +
      '机载计算机通过 MAVLink 接入，承担视觉、避障与航线规划等高层任务。\n\n' +
      '参数按前缀分组（SYS_、COM_、EKF2_、MC_、BAT_、SERIAL_），部分参数需要重启才生效，' +
      '调参前先导出备份，调参顺序必须先完成机架、转向与传感器校准。',
  },
  {
    id: 'ekf_01',
    title: 'EKF2 状态估计',
    category: 'CODE',
    difficulty: 3,
    content:
      'EKF2 把 IMU、GNSS、气压计、磁力计与空速数据融合成姿态、位置与速度估计，是自动模式能稳定飞行的前提。\n\n' +
      '融合前会做创新检查：某一路数据偏离预测太多会被拒绝或降权，' +
      '因此 GPS 跳变、多路径或罗盘受干扰时，先看创新门限与罗盘一致性，而不是急着调控制参数。\n\n' +
      '常见信号：EKF 长时间不收敛先查 IMU 振动与校准；位置突然漂移优先怀疑磁干扰或 GNSS 质量；' +
      '换机架或改传感器安装位置后要重新校准并做悬停验证。',
  },
  {
    id: 'attitude_01',
    title: '姿态、航向与机体系',
    category: 'PROTOCOL',
    difficulty: 2,
    content:
      '姿态用横滚（roll）、俯仰（pitch）、偏航（yaw）描述，航向以正北为 0° 顺时针增加。\n\n' +
      '机体系通常为前-右-下（FRD）：x 指向机头、y 指向右侧、z 指向下方；' +
      '飞控的姿态控制与电机混控都基于这个坐标系。\n\n' +
      '装反飞控、罗盘朝向错误或电机转向不符，都会表现为航向整体偏移或一起飞就偏航；' +
      '装机后先在地面检查姿态球随倾斜方向变化，再解锁。',
  },
  {
    id: 'offboard_01',
    title: 'Offboard 模式',
    category: 'PROTOCOL',
    difficulty: 3,
    content:
      'Offboard 模式由机载计算机或地面站通过 MAVLink 持续发送位置、速度或姿态设定值来控制机体。\n\n' +
      '飞控要求设定值流保持稳定频率（常见 10–50Hz），一旦中断会触发 Offboard 丢失保护；' +
      '切入前必须确认遥控器随时可以接管，并设置好失控动作。\n\n' +
      '调试顺序：先在 SITL 验证消息流与频率，再上台架检查输出，最后在空旷场地低速试飞；' +
      '不要在 GPS 未收敛或避障未启用时直接跑高层任务。',
  },
  {
    id: 'mavlink_01',
    title: 'MAVLink 消息',
    category: 'PROTOCOL',
    difficulty: 2,
    content:
      'MAVLink 是飞控与地面站、机载计算机之间的轻量消息协议，按消息 ID 定义字段，' +
      '常用 HEARTBEAT、ATTITUDE、GLOBAL_POSITION_INT、BATTERY_STATUS、COMMAND_LONG 等。\n\n' +
      '心跳包用于判断链路是否存活，链路质量看丢包率、CRC 错误与消息速率；' +
      '两端必须使用一致的波特率与协议版本。\n\n' +
      '排查链路问题先确认物理层（接线、频段、天线），再看心跳与消息频率；' +
      '带宽不足时优先降低高频消息的发送频率，而不是一味提高波特率。',
  },
  {
    id: 'serial_01',
    title: '串口与 FT232RL 转接',
    category: 'PROTOCOL',
    difficulty: 2,
    content:
      'UART 是最常见的板间通信方式：TX 发、RX 收，两端必须交叉连接并共地，' +
      '波特率、数据位、校验位要完全一致，否则收到的就是乱码或空白。\n\n' +
      'FT232RL 这类 USB 转串口芯片负责把 USB 协议转换成 TTL 串口。' +
      '飞控与 GPS 的串口都是 3.3V 电平，跳线拨到 5V 可能直接打坏 IO。\n\n' +
      '排查顺序：先看驱动是否装好、端口号是否正确，再做回环测试' +
      '（短接转接板的 TX 与 RX，自发自收能收到即说明转接板正常），最后核对飞控侧的串口协议与波特率参数。',
  },
  {
    id: 'link_01',
    title: '4G/5G 数传与组网',
    category: 'PROTOCOL',
    difficulty: 3,
    content:
      '数传分成两类：点对点电台（如 915MHz、2.4GHz）延迟低、距离受视距限制；' +
      '蜂窝网络（4G/5G）带宽大、可超视距，但依赖基站覆盖与公网可达性。\n\n' +
      '无人机侧通常用 4G 模块通过 USB 或串口接入飞控/伴飞计算机，与地面站之间走 TCP 或 UDP；' +
      '两端都在 NAT 后面时，需要中转服务器或端口映射把链路打通。\n\n' +
      '工程要点：4G 天线与 GPS 天线保持距离避免干扰；确认 APN 与流量套餐；' +
      'UDP 丢包时先查信号强度与基站切换，再看服务器带宽和 MTU。',
  },
  {
    id: 'can_01',
    title: 'DroneCAN 与 CAN 总线',
    category: 'PROTOCOL',
    difficulty: 3,
    content:
      'CAN 是差分总线，所有节点挂在同一对双绞线上，靠报文 ID 仲裁，适合多设备、长距离、强干扰的机载环境。' +
      'DroneCAN 在 CAN 之上定义设备类型与参数，GPS、电调、电源模块都可以作为节点接入。\n\n' +
      '终端电阻必须是 120Ω，且整条总线只有两端各一个：少接会产生反射、通信不稳，多接会让总线负载过重，同样连不上。\n\n' +
      '常见问题：两个节点 ID 冲突时，表现为其中一个设备时有时无；只接 CAN_H / CAN_L 不共地，长线时容易误码；' +
      '总线拓扑尽量一字排开，避免星形分支过长。\n\n' +
      '相比 UART，CAN 支持多主多从、自带错误检测，但配置更复杂，需要分配节点 ID。',
  },
  ...labKnowledge,
  ...officialKnowledge,
];

/** 按 ID 查单个知识点，未命中返回 undefined */
export const findKnowledgeById = (id: string | null): KnowledgeNode | undefined =>
  id ? mockKnowledge.find((node) => node.id === id) : undefined;
