import hashlib

from sqlalchemy import select

from app.core.database import Base, SessionLocal, engine
from app.models import InterviewQuestion, KnowledgeLink, KnowledgeNode, Quiz

SEED_NODES: list[dict] = [
    {
        "id": "motor_01",
        "node_key": "hardware/motor/brushless",
        "title": "无刷电机",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": {"x": 1.6, "y": 0.0, "z": 0.0},
        "content_markdown": (
            "无刷电机把电能转成机械能，靠电子调速器（ESC）按 PWM 信号切换三相绕组电流来实现换相，"
            "没有电刷所以寿命长、效率高。\n\n"
            "选型看两个参数：**KV 值**（每伏特电压对应的空载转速，KV 越高转速越快、扭矩越小）"
            "和**桨的匹配**（大桨配低 KV，小桨配高 KV，否则过流烧 ESC）。\n\n"
            "接线注意三相线任意两相对调即可反转，不需要改飞控参数。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/",
        "quizzes": [
            {
                "id": "q_101",
                "question": "同一型号电机，KV 值越大意味着什么？",
                "options": ["扭矩越大", "空载转速越高、扭矩越小", "效率越低", "只能配大桨"],
                "answer_index": 1,
                "explanation": "KV 表示每伏特电压下的空载转速，KV 越高转速越高、可带动的桨越小。",
            },
            {
                "id": "q_102",
                "question": "想让电机反转，最直接的做法是？",
                "options": ["改飞控参数", "任意对调两根相线", "降低 PWM 频率", "换更高 KV 的电机"],
                "answer_index": 1,
                "explanation": "无刷电机三相线中任意两相对调即可改变旋转方向。",
            },
            {
                "id": "q_103",
                "question": "大桨配高 KV 电机的主要风险是？",
                "options": ["转速不足", "电流过大烧毁 ESC", "电机停转", "GPS 失锁"],
                "answer_index": 1,
                "explanation": "大桨阻力矩大，高 KV 电机为维持转速会拉大电流，容易过流烧 ESC。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_201",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "简述无刷电机的换相原理，以及 PWM 频率对换相的影响。",
                "reference_answer": (
                    "无刷电机依靠转子位置（霍尔传感器或无感反电动势）决定三相绕组的通电顺序，"
                    "ESC 按该顺序切换电流完成换相。PWM 占空比决定输出功率，换相频率需与转子转速同步；"
                    "频率过低会造成转矩脉动和噪音，过高则增加开关损耗。"
                ),
                "rubric_keywords": ["霍尔", "反电动势", "转子位置", "三相", "换相", "PWM", "占空比"],
                "follow_up_seeds": [
                    "取消霍尔传感器后，无感方案靠什么判断转子位置？",
                    "PWM 占空比与换相频率分别决定什么？两者的关系是什么？",
                ],
                "source_url": None,
            }
        ],
    },
    {
        "id": "fc_01",
        "node_key": "hardware/flight-controller/cuav-pixhawk",
        "title": "飞控（CUAV / Pixhawk）",
        "category": "HARDWARE",
        "difficulty": 3,
        "model_anchor": {"x": 0.0, "y": 0.0, "z": 0.0},
        "content_markdown": (
            "飞控是整机的大脑：读取 IMU、气压计、GPS 等传感器，运行姿态与控制律，"
            "再通过 PWM / DShot / DroneCAN 输出给 ESC。\n\n"
            "**TELEM2 口是 7Pin 定义**（从最左开始数）：\n\n"
            "| Pin | 定义 | 说明 |\n| --- | --- | --- |\n"
            "| 1 | 5V | 调试时悬空，不要给飞控反灌电 |\n"
            "| 2 | TX | 接 FTDI 的 RX |\n"
            "| 3 | RX | 接 FTDI 的 TX |\n"
            "| 6 | GND | 共地，必须接 |\n\n"
            "**TX/RX 必须交叉**：飞控 TX 接 USB 转串口 RX，反之亦然。\n\n"
            "用 FT232RL 转接板时，**跳线要拨到 3.3V**，5V 电平会损坏飞控串口。"
        ),
        "video_url": None,
        "source_url": "https://doc.cuav.net/",
        "quizzes": [
            {
                "id": "q_104",
                "question": "CUAV/Pixhawk 的 TELEM2 7Pin 中，Pin2 是？",
                "options": ["5V", "TX", "RX", "GND"],
                "answer_index": 1,
                "explanation": "从最左数 Pin1 为 5V、Pin2 为 TX、Pin3 为 RX、Pin6 为 GND。",
            },
            {
                "id": "q_105",
                "question": "飞控 TX 应该接到 USB 转串口的哪一脚？",
                "options": ["TX", "RX", "GND", "VCC"],
                "answer_index": 1,
                "explanation": "串口通信要求 TX→RX、RX→TX 交叉连接。",
            },
            {
                "id": "q_106",
                "question": "使用 FT232RL 连接飞控时，电平跳线应设为？",
                "options": ["1.8V", "3.3V", "5V", "任意"],
                "answer_index": 1,
                "explanation": "飞控串口为 3.3V 电平，5V 会损坏 IO。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_202",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "飞控串口连不上地面站，你会按什么顺序排查？",
                "reference_answer": (
                    "先确认物理层：TX/RX 是否交叉、GND 是否共地、电平是否为 3.3V；"
                    "再确认串口参数：波特率、端口号、协议（MAVLink）是否匹配；"
                    "然后用串口工具看是否有原始报文输出；最后检查飞控侧参数（如 SERIAL2_PROTOCOL）与端口是否被占用。"
                ),
                "rubric_keywords": [
                    "TX", "RX", "交叉", "共地", "3.3V", "波特率", "端口", "MAVLink", "SERIAL2_PROTOCOL"
                ],
                "follow_up_seeds": [
                    "如果物理层都正常，你会用哪个参数确认飞控这一路串口真的开启了 MAVLink？",
                    "回环测试具体怎么接、能说明什么？",
                ],
                "source_url": None,
            }
        ],
    },
    {
        "id": "gps_01",
        "node_key": "hardware/sensor/gps-rtk",
        "title": "GPS / RTK 天线",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": {"x": -1.5, "y": 0.55, "z": 0.0},
        "content_markdown": (
            "GPS 模块提供水平位置与航向参考，RTK 通过基站差分把定位精度从米级提升到厘米级。\n\n"
            "安装要点：天线**朝上、远离电源线与图传天线**，尽量抬高避开机体遮挡；"
            "双天线机型两天线间距越大，航向解算越稳。\n\n"
            "接线通常走 UART（TX/RX 交叉）或 DroneCAN；"
            "RTK 需要单独配置基站或网络 RTK 账号，否则只会输出普通 GPS 精度。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/gps/",
        "quizzes": [
            {
                "id": "q_107",
                "question": "RTK 相比普通 GPS 的核心提升是？",
                "options": ["搜星更快", "定位精度到厘米级", "不需要天线", "功耗更低"],
                "answer_index": 1,
                "explanation": "RTK 用基站差分改正，把精度从米级提升到厘米级。",
            },
            {
                "id": "q_108",
                "question": "GPS 天线安装位置应避开？",
                "options": ["机臂末端", "电源线与图传天线", "机身顶部", "起落架上方"],
                "answer_index": 1,
                "explanation": "电源线与图传天线会引入电磁干扰，导致搜星慢或精度差。",
            },
            {
                "id": "q_109",
                "question": "双天线 GPS 的航向精度主要取决于？",
                "options": ["天线颜色", "两天线间距", "电机转速", "电池电压"],
                "answer_index": 1,
                "explanation": "基线越长，航向解算误差越小。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_203",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "飞机悬停时航向缓慢漂移，可能有哪些原因？",
                "reference_answer": (
                    "优先怀疑磁罗盘受干扰（电源线、电机电流），其次是 GPS 航向未收敛或双天线基线过短；"
                    "也可能是罗盘未校准、安装角度参数错误。排查顺序：看磁罗盘干扰值、重新校准、"
                    "检查 GPS 航向状态与基线配置。"
                ),
                "rubric_keywords": ["磁罗盘", "干扰", "校准", "GPS", "基线", "航向"],
                "follow_up_seeds": [
                    "怎么判断是磁罗盘干扰还是 GPS 航向本身没收敛？",
                    "双天线基线长度对航向精度的影响是什么？",
                ],
                "source_url": None,
            }
        ],
    },
    {
        "id": "serial_01",
        "node_key": "protocol/serial/ftdi-uart",
        "title": "串口与 FT232RL 转接",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "UART 是最常见的板间通信方式：**TX 发、RX 收**，两端必须交叉连接并共地，"
            "波特率、数据位、校验位要完全一致，否则收到的就是乱码或空白。\n\n"
            "FT232RL 这类 USB 转串口芯片负责把 USB 协议转换成 TTL 串口。"
            "飞控与 GPS 的串口都是 **3.3V 电平**，跳线拨到 5V 可能直接打坏 IO。\n\n"
            "排查顺序建议：先看驱动是否装好、端口号是否正确，再做回环测试"
            "（短接转接板的 TX 与 RX，自发自收能收到即说明转接板正常），最后核对飞控侧的串口协议与波特率参数。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/advanced_config/parameter_reference.html",
        "quizzes": [
            {
                "id": "q_110",
                "question": "两个串口设备通信前，必须保持一致的是？",
                "options": ["线材颜色", "波特率与帧格式", "供电电压", "引脚数量"],
                "answer_index": 1,
                "explanation": "UART 是异步通信，双方波特率、数据位、校验位、停止位必须一致。",
            },
            {
                "id": "q_111",
                "question": "USB 转串口板与飞控连接时，TX/RX 应该怎么接？",
                "options": ["TX 接 TX、RX 接 RX", "TX 接 RX、RX 接 TX", "只接 TX", "只接 GND"],
                "answer_index": 1,
                "explanation": "一方发送要进另一方接收，因此 TX 与 RX 必须交叉。",
            },
            {
                "id": "q_112",
                "question": "能识别到 COM 口但收不到任何数据，最先应该核对？",
                "options": ["电机转向", "波特率是否一致", "GPS 星数", "电池电压"],
                "answer_index": 1,
                "explanation": "端口存在只说明驱动正常；无数据最常见原因是波特率不匹配或 TX/RX 未交叉。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_204",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 2,
                "question": "USB 转串口能识别到 COM 口，但飞控没有任何数据输出，你怎么排查？",
                "reference_answer": (
                    "先做转接板回环测试确认板子本身可用；再检查 TX/RX 是否交叉、GND 是否共地、电平跳线是否为 3.3V；"
                    "然后核对波特率与飞控串口协议参数（如 SERIAL2_PROTOCOL）；"
                    "最后用串口助手看原始字节，排除端口被地面站占用或驱动异常。"
                ),
                "rubric_keywords": [
                    "回环", "交叉", "共地", "3.3V", "波特率", "SERIAL2_PROTOCOL", "占用"
                ],
                "follow_up_seeds": [
                    "回环测试能证明转接板正常，但不能证明什么？",
                    "如果串口助手能看到字节但地面站连不上，下一步查什么？",
                ],
                "source_url": None,
            }
        ],
    },
    {
        "id": "link_01",
        "node_key": "protocol/link/4g-telemetry",
        "title": "4G/5G 数传与组网",
        "category": "PROTOCOL",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "数传分成两类：**点对点电台**（如 915MHz、2.4GHz）延迟低、距离受视距限制；"
            "**蜂窝网络**（4G/5G）带宽大、可超视距，但依赖基站覆盖与公网可达性。\n\n"
            "无人机侧通常用 4G 模块通过 USB 或串口接入飞控/伴飞计算机，"
            "与地面站之间走 TCP 或 UDP。两端都在 NAT 后面时，需要中转服务器或端口映射把链路打通。\n\n"
            "工程要点：4G 天线与 GPS 天线保持距离避免干扰；确认 APN 与流量套餐；"
            "UDP 丢包时先查信号强度与基站切换，再看服务器带宽和 MTU。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/advanced_config/",
        "quizzes": [
            {
                "id": "q_113",
                "question": "相比 915MHz 点对点电台，4G 数传的主要优势是？",
                "options": ["延迟更低", "带宽更大且可超视距", "不需要供电", "不需要天线"],
                "answer_index": 1,
                "explanation": "蜂窝网络带宽高、依赖基站覆盖，可实现超视距通信，但延迟通常高于专有电台。",
            },
            {
                "id": "q_114",
                "question": "机载 4G 与远端地面站通信，通常还需要什么？",
                "options": ["更高的电机 KV", "公网可达的中转服务或端口映射", "更换螺旋桨", "关闭 GPS"],
                "answer_index": 1,
                "explanation": "两端多处于 NAT 之后，需要中转服务器或端口映射才能建立连接。",
            },
            {
                "id": "q_115",
                "question": "4G 天线与 GPS 天线的布置原则是？",
                "options": ["尽量紧贴", "保持一定距离", "共用一根天线", "都放在机腹"],
                "answer_index": 1,
                "explanation": "两者频段与发射功率不同，紧贴会互相干扰，尤其影响 GPS 搜星。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_205",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "现场 4G 链路延迟高、偶发断连，你会如何定位？",
                "reference_answer": (
                    "先看信号强度与基站切换记录，确认是否为覆盖问题；再查 SIM 流量、APN 与模块供电；"
                    "然后检查中转服务器带宽、端口与 UDP 丢包（可用心跳间隔与 mavlink 丢包率判断）；"
                    "最后排查天线位置与干扰，必要时缩短心跳周期并改用更稳定的链路。"
                ),
                "rubric_keywords": [
                    "信号", "基站", "SIM", "APN", "中转", "UDP", "丢包", "天线", "心跳"
                ],
                "follow_up_seeds": [
                    "怎么区分是基站覆盖问题还是服务器侧带宽不足？",
                    "UDP 丢包和延迟高分别该看哪些指标？",
                ],
                "source_url": None,
            }
        ],
    },
    {
        "id": "px4_01",
        "node_key": "code/px4/parameter-system",
        "title": "PX4 参数体系与调参",
        "category": "CODE",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "PX4 的参数是**全大写 + 下划线**的扁平命名，靠前缀分组："
            "`SYS_` 系统、`COM_` 通信、`EKF2_` 状态估计、`MC_` 多旋翼控制、`BAT_` 电池、`SERIAL_` 串口。\n\n"
            "每个参数都有元数据描述取值范围与单位，地面站修改后写入飞控；"
            "**部分参数需要重启才生效**，改之前先导出参数备份或记录 diff。\n\n"
            "调参顺序不能反：先确认机架类型、电机转向、桨与传感器校准，再动 PID。"
            "姿态偏软看角速率环的 P/D 与滤波，位置抖动优先怀疑振动与 GPS 质量，而不是一味加 P。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/advanced_config/parameter_reference.html",
        "quizzes": [
            {
                "id": "q_116",
                "question": "PX4 参数命名通常采用什么形式？",
                "options": ["小写驼峰", "全大写下划线并带分组前缀", "纯数字编号", "随机字符串"],
                "answer_index": 1,
                "explanation": "如 MC_PITCH_P、EKF2_GPS_P_NOISE，前缀表示所属模块。",
            },
            {
                "id": "q_117",
                "question": "部分 PX4 参数修改后需要怎样才生效？",
                "options": ["重启飞控", "重新刷固件", "更换电池", "重新校准陀螺仪"],
                "answer_index": 0,
                "explanation": "部分参数在启动时读取，写入后需要重启飞控才生效。",
            },
            {
                "id": "q_118",
                "question": "多旋翼调参的正确顺序更接近？",
                "options": ["先调 PID 再校准传感器", "先完成机架/转向/传感器校准，再调 PID", "只改参数不做校准", "直接恢复默认参数"],
                "answer_index": 1,
                "explanation": "基础校准不正确时，PID 调参只会把错误放大。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_206",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 3,
                "question": "多旋翼姿态响应偏软、风扰下抖动，你会怎么用 PX4 参数排查？",
                "reference_answer": (
                    "先确认机架类型、电机转向、桨平衡与传感器校准；"
                    "再看角速率跟踪曲线，按需调整 MC_ROLLRATE_P/D 与 MC_PITCHRATE_P/D；"
                    "抖动明显时检查 IMU_GYRO_CUTOFF 与振动水平，而不是继续加 P；"
                    "每次小步调整并记录参数 diff，避免多参数同时改动。"
                ),
                "rubric_keywords": [
                    "机架", "转向", "校准", "角速率", "MC_ROLLRATE", "MC_PITCHRATE",
                    "振动", "IMU_GYRO_CUTOFF"
                ],
                "follow_up_seeds": [
                    "为什么抖动时不能继续加 P？应该先看什么？",
                    "调整角速率环参数时，P 和 D 各自影响什么？",
                ],
                "source_url": None,
            }
        ],
    },
    # ---------- 故障排查链：现象 → 原因 → 处置 ----------
    # 这三组节点只承载排查链路，讲解正文控制在一屏内，便于在抽屉里与相邻节点对照阅读
    {
        "id": "symptom_serial_silent",
        "node_key": "troubleshoot/serial/no-data",
        "title": "现象：串口能打开但收不到数据",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "现象描述：地面站或串口助手能成功打开端口，但收发区始终没有字节。\n\n"
            "能打开说明驱动与线缆基本正常，问题更可能在**接线方式**、"
            "**两端参数**或**端口占用**上。按原因清单逐条排除，"
            "每改一处就回读一次数据，避免同时改动多个变量。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "cause_serial_not_crossed",
        "node_key": "troubleshoot/serial/not-crossed",
        "title": "原因：TX/RX 未交叉",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "串口是全双工点对点链路，一端的 **TX 必须接另一端的 RX**。\n\n"
            "直接 TX 接 TX 时，两端都在发送、都在等对方发，"
            "表现出来的就是“端口能打开但一个字节也收不到”。\n\n"
            "同时确认 GND 已共地：只接信号线不共地，电平没有参考，同样读不出正确数据。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "cause_serial_baud",
        "node_key": "troubleshoot/serial/baud-mismatch",
        "title": "原因：两端波特率不匹配",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "UART 没有时钟线，双方完全依赖事先约定的波特率采样。\n\n"
            "两端波特率不一致时，接收端会在错误的时刻采样，"
            "结果要么全是乱码，要么被当成无效帧直接丢弃。\n\n"
            "飞控串口常见默认值是 57600 或 115200，改之前先查清固件与地面站的配置。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "action_serial_cross",
        "node_key": "troubleshoot/serial/cross-wires",
        "title": "处置：对调 TX/RX 并共地",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "1. 断电，把转接板的 TX 换到对方的 RX，RX 换到对方的 TX；\n"
            "2. 确认 GND 已连接，且转接板电平跳线为 3.3V；\n"
            "3. 重新上电，用已知会周期性发送的数据（如飞控心跳）验证是否有字节进来。\n\n"
            "对调后仍无数据，再去看波特率是否一致，不要继续在接线上反复试。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "action_serial_baud",
        "node_key": "troubleshoot/serial/unify-baud",
        "title": "处置：两端统一波特率与帧格式",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "1. 查清对端（飞控 / 模块）当前波特率，优先改本端去匹配；\n"
            "2. 数据位 8、停止位 1、无校验保持一致；\n"
            "3. 改完重新打开端口，观察是否仍有乱码。\n\n"
            "如果只有部分字节正确，通常是波特率偏差或地线干扰，"
            "而不是帧格式本身不匹配。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "symptom_gps_no_fix",
        "node_key": "troubleshoot/gps/no-fix",
        "title": "现象：GPS 迟迟不定位",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "现象描述：上电后卫星数长期为 0 或个位数，HDOP 迟迟降不下来，无法解锁。\n\n"
            "先区分是**收不到星**还是**收到但质量差**：前者多为遮挡与供电，"
            "后者多与干扰、安装位置有关。冷启动首次定位本身需要几十秒到数分钟，"
            "但长时间无星就要按原因排查。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "cause_gps_antenna_blocked",
        "node_key": "troubleshoot/gps/antenna-blocked",
        "title": "原因：天线被遮挡或靠近干扰源",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "GPS 天线需要朝天开阔视野，金属机身、电池、碳板都会遮挡信号。\n\n"
            "图传与电源线是常见干扰源：天线贴得太近时，"
            "卫星数可能在悬停或加大油门时突然掉下去。\n\n"
            "室内测试基本收不到星，这不是故障。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "action_gps_raise",
        "node_key": "troubleshoot/gps/raise-antenna",
        "title": "处置：抬高天线并拉开间距",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "1. 把 GPS 天线架高到机身之上，天线面朝上；\n"
            "2. 与图传天线、电源线保持尽量大的间距，必要时加屏蔽；\n"
            "3. 到室外开阔处重新冷启动，观察卫星数与 HDOP 的变化；\n"
            "4. 双天线机型确认两天线间距足够，间距过小航向会不稳。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "symptom_motor_hot",
        "node_key": "troubleshoot/motor/overheat",
        "title": "现象：悬停时电机与 ESC 发烫",
        "category": "HARDWARE",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "现象描述：悬停一两分钟后电机外壳烫手，ESC 也明显发热，"
            "有时伴随电流偏大、续航变短。\n\n"
            "温热是正常的，烫手说明长期工作在过流状态。"
            "先排除桨的匹配与电机转向问题，再怀疑轴承与绕组。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "cause_motor_kv_prop",
        "node_key": "troubleshoot/motor/kv-prop-mismatch",
        "title": "原因：大桨配高 KV 导致过流",
        "category": "HARDWARE",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "KV 表示每伏特电压对应的空载转速。高 KV 电机配大桨时，"
            "为维持目标转速需要更大的电流，超出 ESC 与电机绕组的承受范围。\n\n"
            "典型表现就是悬停电流偏高、电机与 ESC 发烫，"
            "长期如此会退磁或烧毁功率管。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "action_motor_change_prop",
        "node_key": "troubleshoot/motor/change-prop",
        "title": "处置：换小桨或换低 KV 电机",
        "category": "HARDWARE",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "1. 优先换小一号的桨，成本最低，先看悬停电流是否回落；\n"
            "2. 需要保持推力时，改用低 KV 电机配大桨；\n"
            "3. 检查电机转向与桨的正反装，装反也会导致效率骤降、发热；\n"
            "4. 复测悬停电流与温度，确认回到正常区间再继续飞。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
]

# 故障排查链：现象 → 原因、原因 → 处置。
# 只写单向边，接口会按两个方向展开，前端因此能看到双向链接。
SEED_LINKS: list[dict] = [
    # 串口无数据
    {"id": "lk_serial_1", "from_id": "symptom_serial_silent", "to_id": "cause_serial_not_crossed",
     "relation": "SYMPTOM_CAUSE"},
    {"id": "lk_serial_2", "from_id": "symptom_serial_silent", "to_id": "cause_serial_baud",
     "relation": "SYMPTOM_CAUSE"},
    {"id": "lk_serial_3", "from_id": "cause_serial_not_crossed", "to_id": "action_serial_cross",
     "relation": "CAUSE_ACTION"},
    {"id": "lk_serial_4", "from_id": "cause_serial_baud", "to_id": "action_serial_baud",
     "relation": "CAUSE_ACTION"},
    # GPS 不定位
    {"id": "lk_gps_1", "from_id": "symptom_gps_no_fix", "to_id": "cause_gps_antenna_blocked",
     "relation": "SYMPTOM_CAUSE"},
    {"id": "lk_gps_2", "from_id": "cause_gps_antenna_blocked", "to_id": "action_gps_raise",
     "relation": "CAUSE_ACTION"},
    # 电机发烫
    {"id": "lk_motor_1", "from_id": "symptom_motor_hot", "to_id": "cause_motor_kv_prop",
     "relation": "SYMPTOM_CAUSE"},
    {"id": "lk_motor_2", "from_id": "cause_motor_kv_prop", "to_id": "action_motor_change_prop",
     "relation": "CAUSE_ACTION"},
]


def _content_hash(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


def main() -> None:
    Base.metadata.create_all(bind=engine)
    created = skipped = linked = 0

    with SessionLocal() as db:
        for spec in SEED_NODES:
            exists = db.scalar(select(KnowledgeNode.id).where(KnowledgeNode.node_key == spec["node_key"]))
            if exists:
                # 已有知识点的面试题补齐评分关键词与追问种子（幂等）
                for question in spec["interview_questions"]:
                    existing = db.get(InterviewQuestion, question["id"])
                    if existing is None:
                        continue
                    existing.dimension = question["dimension"]
                    existing.rubric_keywords = question["rubric_keywords"]
                    existing.follow_up_seeds = question["follow_up_seeds"]
                skipped += 1
                continue

            node = KnowledgeNode(
                id=spec["id"],
                node_key=spec["node_key"],
                title=spec["title"],
                category=spec["category"],
                difficulty=spec["difficulty"],
                model_anchor=spec["model_anchor"],
                content_markdown=spec["content_markdown"],
                video_url=spec["video_url"],
                source_url=spec["source_url"],
                content_hash=_content_hash(spec["content_markdown"]),
                status="PUBLISHED",
            )
            db.add(node)
            db.flush()

            for quiz in spec["quizzes"]:
                db.add(Quiz(node_id=node.id, **quiz))
            for question in spec["interview_questions"]:
                db.add(InterviewQuestion(node_id=node.id, **question))

            created += 1

        # 排查链同样幂等：已存在的边不重复插入
        for spec in SEED_LINKS:
            if db.get(KnowledgeLink, spec["id"]) is not None:
                continue
            db.add(KnowledgeLink(**spec))
            linked += 1

        db.commit()

    print(f"seed finished: created={created}, skipped={skipped}, links={linked}")


if __name__ == "__main__":
    main()
