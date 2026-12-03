import hashlib
import json
from pathlib import Path

from sqlalchemy import select

from app.core.database import Base, SessionLocal, engine
from app.models import (
    ArenaMatch,
    CrashRecord,
    InterviewQuestion,
    KnowledgeLink,
    KnowledgeNode,
    Quiz,
    ShowcasePost,
    User,
)

# 教程正文与前端 /tutorials 共用同一份 JSON，避免两处手写内容出现漂移
TUTORIAL_JSON = Path(__file__).resolve().parents[2] / "dfsils-web/src/data/tutorials.json"
# 实验室真机/配套设备与官方文档进阶知识同样由前端与后端共用，避免离线与在线内容分叉
SHARED_KNOWLEDGE_JSON = (
    Path(__file__).resolve().parents[2] / "dfsils-web/src/data/labKnowledge.json",
    Path(__file__).resolve().parents[2] / "dfsils-web/src/data/officialKnowledge.json",
)


def _tutorial_markdown(tutorial: dict) -> str:
    """把教程的结构化小节展开成知识库可检索的 Markdown"""
    parts = [tutorial["summary"]]
    for section in tutorial["sections"]:
        block = [f"## {section['title']}"]
        block.extend(section.get("paragraphs") or [])
        steps = section.get("steps") or []
        if steps:
            block.append("\n".join(f"{index}. {step}" for index, step in enumerate(steps, 1)))
        code = section.get("code")
        if code:
            block.append(f"```{code['language']}\n{code['content']}\n```")
        notes = section.get("notes") or []
        if notes:
            block.append("\n".join(f"- {note}" for note in notes))
        parts.append("\n\n".join(block))
    return "\n\n".join(parts)


def _tutorial_nodes() -> list[dict]:
    """读取教程 JSON 生成知识节点；文件缺失时跳过，不影响其余种子数据"""
    if not TUTORIAL_JSON.exists():
        return []
    tutorials = json.loads(TUTORIAL_JSON.read_text(encoding="utf-8"))
    return [
        {
            "id": f"tutorial_{tutorial['id']}",
            "node_key": tutorial["nodeKey"],
            "title": f"教程：{tutorial['title']}",
            "category": tutorial["category"],
            "difficulty": tutorial["difficulty"],
            "model_anchor": None,
            "content_markdown": _tutorial_markdown(tutorial),
            "video_url": None,
            "source_url": tutorial["sourceUrl"],
            "quizzes": [],
            "interview_questions": [],
        }
        for tutorial in tutorials
    ]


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
            },
            {
                "id": "iq_207",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "同一机架把 920KV 电机换成 1400KV，还需要同步改什么？为什么？",
                "reference_answer": (
                    "KV 升高意味着同电压下空载转速更高、扭矩更小，必须换更小的桨，"
                    "否则维持目标转速所需的电流会超出电机与 ESC 的承受范围；"
                    "同时核对电调持续电流、电池放电能力与续航变化。只换电机不换桨，短期表现为发热、"
                    "电流偏大，长期会退磁或烧功率管。"
                ),
                "rubric_keywords": ["KV", "桨", "过流", "电调", "续航", "扭矩"],
                "follow_up_seeds": [
                    "如果必须保留原桨，应该往哪个方向选电机？",
                    "换完电机后，用哪些数据确认动力系统回到了安全区间？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_208",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "装好机第一次推油门时机身明显振动，你怎么判断问题在桨、电机还是机架？",
                "reference_answer": (
                    "拆桨空转：若空转就有振动，问题在电机轴承、电机座或机架刚性，而不是桨；"
                    "空转平稳再逐支装桨复测，振动随某支桨出现即可锁定该桨，做动平衡或更换。"
                    "同时检查机臂与电机座螺丝、减震垫是否压死，并用日志看振动峰值与转速的相关性。"
                ),
                "rubric_keywords": ["空转", "动平衡", "振动", "减震", "螺丝", "机架"],
                "follow_up_seeds": [
                    "为什么桨的问题在日志里常表现为与转速相关的高频峰值？",
                    "减震垫压得过紧或过松分别会带来什么问题？",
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
            },
            {
                "id": "iq_209",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "为一条巡检航线选飞控，你会看哪些指标？哪些是可以妥协的？",
                "reference_answer": (
                    "必看项：串口与 CAN 接口数量、IMU 冗余与减震设计、支持的目标固件版本、"
                    "供电与散热能力、日志存储、生态与文档。可以妥协的是接口数量与尺寸，"
                    "取决于是否要接伴飞计算机；不能妥协的是 IMU 冗余、固件支持与供电余量。"
                ),
                "rubric_keywords": ["接口", "IMU", "冗余", "减震", "固件", "供电", "日志"],
                "follow_up_seeds": [
                    "双 IMU 冗余在什么情况下才真正起作用？",
                    "飞控供电余量不足时，通常会先出现什么现象？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_210",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "飞控上电后指示灯不亮，如何判断是供电、固件还是硬件损坏？",
                "reference_answer": (
                    "先量输入电压，检查电源模块、保险与 BEC 输出是否正常；再用 USB 直连，"
                    "看电脑是否识别到串口或 DFU 设备。能进 bootloader 说明主控基本正常，"
                    "优先重新烧录固件；USB 与电池供电都不亮且无法识别，才怀疑硬件损坏。"
                    "整个过程中不要反复插拔带桨上电。"
                ),
                "rubric_keywords": ["电压", "BEC", "USB", "DFU", "bootloader", "烧录", "硬件"],
                "follow_up_seeds": [
                    "能进 bootloader 说明了什么、不能说明什么？",
                    "电源模块输出正常但飞控不亮，下一步量哪里？",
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
            },
            {
                "id": "iq_211",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "RTK 和普通 GPS 的差别在哪？什么任务必须上 RTK？",
                "reference_answer": (
                    "RTK 通过基站或网络差分修正卫星信号误差，把定位精度从米级提升到厘米级；"
                    "普通 GPS 只能提供米级位置。测绘建图、精准悬停、贴近建筑的自动巡检需要 RTK；"
                    "航拍与目视范围内的飞行，普通 GPS 加良好安装即可满足。"
                ),
                "rubric_keywords": ["差分", "基站", "厘米级", "测绘", "悬停", "精度"],
                "follow_up_seeds": [
                    "没有基站的情况下，能不能用网络 RTK？代价是什么？",
                    "RTK 精度高但航向仍然漂移，问题可能在哪？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_212",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "RTK 长时间停留在 Float，进不了 Fixed，你会按什么顺序排查？",
                "reference_answer": (
                    "先确认差分数据是否持续到达（链路、基站坐标、服务账号），再查卫星数与 PDOP、"
                    "天线遮挡与多路径，最后看移动站与基站的基线距离是否过远。"
                    "差分中断或基线过长时，解算会稳定停在 Float，而不是硬件故障。"
                ),
                "rubric_keywords": ["差分", "基站", "PDOP", "遮挡", "多路径", "基线"],
                "follow_up_seeds": [
                    "差分数据中断时，移动站的表现和静止时不收敛有什么区别？",
                    "多路径在什么环境下最容易出现？怎么缓解？",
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
        "source_url": "https://docs.px4.io/main/en/peripherals/serial_configuration.html",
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
            },
            {
                "id": "iq_213",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "飞控串口是 3.3V 电平，模块却是 5V，直接接会发生什么？",
                "reference_answer": (
                    "飞控 MCU 的 IO 耐压通常是 3.3V，5V 电平会超出输入耐压，"
                    "轻则通信异常，重则击穿 IO 造成永久损坏。正确做法是使用电平转换，"
                    "或选支持 3.3V 的模块；用 FTDI 类转接板时必须把跳线拨到 3.3V。"
                ),
                "rubric_keywords": ["3.3V", "5V", "耐压", "电平转换", "跳线", "IO"],
                "follow_up_seeds": [
                    "3.3V 设备之间通信，为什么仍然需要共地？",
                    "如果已经误接 5V，怎么判断飞控那一路串口是否损坏？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_214",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 2,
                "question": "同一根 USB 转串口线接电脑能识别，接飞控却收不到数据，怎么定位？",
                "reference_answer": (
                    "能识别只说明 USB 侧与驱动正常。先做回环测试确认转接板收发通路，"
                    "再查 TX/RX 是否交叉、GND 是否共地、电平跳线是否 3.3V，"
                    "然后核对飞控侧串口协议与波特率参数，最后排除地面站占用了同一端口。"
                ),
                "rubric_keywords": ["回环", "交叉", "共地", "3.3V", "协议", "波特率", "占用"],
                "follow_up_seeds": [
                    "回环通过但接飞控仍无数据，说明问题范围缩小到了哪里？",
                    "飞控侧需要确认哪几个参数才算把这一路串口配好？",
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
        "source_url": "https://docs.px4.io/main/en/telemetry/",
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
            },
            {
                "id": "iq_215",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "4G 数传和 915MHz 电台各适合什么场景？能不能只用其中一种？",
                "reference_answer": (
                    "4G 带宽大、可超视距，但依赖基站覆盖、延迟更高、按流量计费；"
                    "915MHz 电台延迟低、不依赖运营商，适合视距内手动飞行与低延迟控制。"
                    "巡检、超视距回传优先 4G；对操控时延敏感或野外无覆盖时用电台。"
                    "关键任务可以双链路并存，但要处理切换与端口冲突。"
                ),
                "rubric_keywords": ["带宽", "超视距", "延迟", "覆盖", "流量", "双链路"],
                "follow_up_seeds": [
                    "双链路同时接入时，飞控和地面站需要额外配置什么？",
                    "为什么说提高波特率不一定能改善 4G 链路的卡顿？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_216",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "4G 数传白天正常、晚上频繁断线，可能是什么原因？怎么验证？",
                "reference_answer": (
                    "夜间基站负载高，拥塞会导致延迟上升与丢包；也可能是当地限速策略或基站切换。"
                    "验证方式：记录不同时段的信号强度与丢包率做对比，换 APN 或换运营商 SIM 复测，"
                    "同时降低高频消息的发送频率，避免链路被自己的数据流压满。"
                ),
                "rubric_keywords": ["基站", "拥塞", "信号", "APN", "丢包", "消息频率"],
                "follow_up_seeds": [
                    "如何判断是空口拥塞而不是服务器带宽不足？",
                    "为什么降低消息频率往往比换天线更有效？",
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
            },
            {
                "id": "iq_217",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "改了 PX4 参数却感觉没生效，可能有哪些原因？",
                "reference_answer": (
                    "常见原因：改完没有保存；该参数需要重启对应模块或飞控才生效；"
                    "改的是另一套固件或另一架机的参数；参数被启动脚本或地面站模板覆盖。"
                    "排查时先重读参数确认当前值，再确认是否重启，最后检查启动脚本与配置文件。"
                ),
                "rubric_keywords": ["保存", "重启", "模块", "启动脚本", "重读", "覆盖"],
                "follow_up_seeds": [
                    "哪些类型的参数改完必须重启，哪些可以热生效？",
                    "启动脚本会覆盖参数时，应该改哪里才持久？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_218",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "调参后飞机出现低频摆动，你怎么用日志区分是参数问题还是机械问题？",
                "reference_answer": (
                    "看角速率设定值与实测值的跟踪：参数问题通常表现为固定频率的滞后或过冲，"
                    "调整增益后幅度明显变化；机械问题在振动频谱上有与转速相关的峰值，"
                    "且换桨、紧螺丝后就会变化。正确顺序是先排除机械，再小步回调增益。"
                ),
                "rubric_keywords": ["角速率", "跟踪", "过冲", "频谱", "振动", "增益"],
                "follow_up_seeds": [
                    "为什么机械问题没解决时，加 D 反而可能让抖动更严重？",
                    "日志里应该看哪几条曲线来确认跟踪质量？",
                ],
                "source_url": None,
            }
        ],
    },
    # ---------- 扩充路线：硬件装配 ----------
    {
        "id": "esc_01",
        "node_key": "hardware/esc",
        "title": "电调（ESC）与动力输出",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "电调把电池的直流电逆变成三相交流电驱动无刷电机，并执行飞控下发的油门指令。"
            "常见协议从早期的 PWM（约 400Hz）到数字的 DShot150/300/600：数字协议抗干扰更好，"
            "也不需要做行程校准。\n\n"
            "**选型看两个电流**：持续电流决定能不能长时间飞，瞬时电流决定短时爆发余量。"
            "电调持续电流要高于该轴满载电流并留出两成余量，四合一电调还要注意整块板的散热。\n\n"
            "接线与调试：\n"
            "- 三根相线任意对调两根即可反转，不需要改飞控参数；\n"
            "- 信号线与 GND 必须成对连接，只接信号线容易受干扰；\n"
            "- 上电前必须接好桨或做好绝缘，电调自检时可能短暂转动。\n\n"
            "DShot 支持单线回传转速与温度，配合日志能直接判断某个电机是否长期过载。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/peripherals/esc_motors.html",
        "quizzes": [
            {
                "id": "q_301",
                "question": "电调标称的 45A 通常指什么？",
                "options": ["瞬时峰值电流", "持续工作电流", "电池放电倍率", "电机输出功率"],
                "answer_index": 1,
                "explanation": "电商标称的是持续工作电流，短时峰值会更高；选型时应按满载电流并留余量。",
            },
            {
                "id": "q_302",
                "question": "DShot 相比传统 PWM 的主要优势是？",
                "options": ["供电电压更高", "数字编码、无需行程校准", "可以省掉 GND", "只适用于大电机"],
                "answer_index": 1,
                "explanation": "DShot 用数字帧传油门，不需要 PWM 行程校准，抗干扰更好，还能单线回传。",
            },
            {
                "id": "q_303",
                "question": "想让某个电机反转，正确的做法是？",
                "options": ["交换任意两根相线", "改飞控混控表", "换一个更大的电调", "把桨反过来装"],
                "answer_index": 0,
                "explanation": "无刷电机三根相线任意两相对调即可改变旋转方向，桨的正反不能代替接线。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_301",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "电调的持续电流与瞬时电流分别怎么影响选型？",
                "reference_answer": (
                    "持续电流决定长时间悬停与爬升时是否过热，选型要高于该轴满载电流并留两成余量；"
                    "瞬时电流只在短时机动出现，可以略高于持续值，但不能用来评估长时间负载。"
                    "四合一电调还要按整板散热条件折减。"
                ),
                "rubric_keywords": ["持续电流", "瞬时电流", "余量", "散热", "满载"],
                "follow_up_seeds": [
                    "同一块四合一电调，为什么单路标称电流要打折使用？",
                    "怎么用日志或电流计确认电调长期工作在安全区间？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_302",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "起飞瞬间某个电机停转或明显掉速，你会怎么排查电调这一路？",
                "reference_answer": (
                    "先断电检查相线焊点与插头是否虚接，再确认信号线与 GND 成对连接、"
                    "协议与飞控输出配置一致；随后单轴空转测试，观察是否只在带载时出现。"
                    "如果空转正常、带载异常，优先怀疑电调过流保护或电机相线接触不良，"
                    "而不是直接换飞控。"
                ),
                "rubric_keywords": ["相线", "虚接", "信号线", "GND", "协议", "空转", "过流"],
                "follow_up_seeds": [
                    "空转正常但带载掉速，说明问题范围在哪里？",
                    "DShot 回传的转速与温度能提供什么证据？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_303",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "PWM 与 DShot 在调试和故障定位上的差异是什么？",
                "reference_answer": (
                    "PWM 是模拟占空比信号，需要行程校准，干扰下容易出现油门抖动；"
                    "DShot 是数字帧，不需要校准，错误可被识别，并且支持单线回传转速、温度与告警。"
                    "因此 DShot 在定位电机过载、缺相时能提供直接证据，PWM 只能靠外部电流计。"
                ),
                "rubric_keywords": ["PWM", "DShot", "行程校准", "数字帧", "回传", "抗干扰"],
                "follow_up_seeds": [
                    "什么情况下仍然只能用 PWM？",
                    "DShot 速率选 150、300 还是 600 取决于什么？",
                ],
                "source_url": None,
            },
        ],
    },
    {
        "id": "frame_01",
        "node_key": "hardware/frame",
        "title": "机架与结构刚度",
        "category": "HARDWARE",
        "difficulty": 1,
        "model_anchor": None,
        "content_markdown": (
            "机架决定轴距、桨盘空间与整机刚性。轴距越大能装越大的桨，效率更高，"
            "但转动惯量增大、姿态响应变慢；轴距与桨径不匹配时，桨叶可能打到机臂或相邻桨。\n\n"
            "**刚性比轻更重要**：机臂偏软会让电机座在推力变化时产生形变，"
            "表现为姿态抖动与振动峰值升高，这类问题靠调参解决不了。\n\n"
            "装配要点：\n"
            "- 电机座安装面要平整，四颗螺丝对角均匀拧紧，避免电机轴倾斜；\n"
            "- 折叠机架检查快拆夹块间隙，飞行中松动会产生周期性振动；\n"
            "- 碳板边缘与线缆接触处加护套，避免磨破绝缘层。\n\n"
            "判断方法：拆桨空转仍有振动，问题多半在机架或电机座，而不是桨。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/airframes/airframe_reference.html",
        "quizzes": [
            {
                "id": "q_304",
                "question": "轴距增大后最直接的变化是？",
                "options": ["能装更大的桨、效率更高", "电机 KV 必须升高", "电池电压必须升高", "必须换更强的飞控"],
                "answer_index": 0,
                "explanation": "轴距决定桨盘空间，轴距越大可装更大桨，但转动惯量增加、响应变慢。",
            },
            {
                "id": "q_305",
                "question": "机架刚性不足最典型的表现是？",
                "options": ["起飞重量增加", "姿态抖动、振动峰值升高", "GPS 搜星变慢", "图传距离变短"],
                "answer_index": 1,
                "explanation": "机臂形变会把推力变化变成振动，直接污染 IMU 数据，调参无法根治。",
            },
            {
                "id": "q_306",
                "question": "电机座安装面不平整会导致？",
                "options": ["电机轴倾斜、推力方向偏移", "电调烧毁", "电池鼓包", "遥控失联"],
                "answer_index": 0,
                "explanation": "安装面倾斜会让电机轴与机体不垂直，产生侧向分力并加剧振动。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_304",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 1,
                "question": "选机架时，轴距、材质与刚性你会怎么权衡？",
                "reference_answer": (
                    "轴距先由任务与桨径决定：大桨需要更长轴距，但惯量增加、响应变慢。"
                    "材质上碳纤维刚性好、重量低，塑料件适合小机但刚性差。"
                    "优先保证电机座与机臂连接处的刚性，再考虑减重，否则振动会限制调参上限。"
                ),
                "rubric_keywords": ["轴距", "桨径", "碳纤维", "刚性", "惯量", "减重"],
                "follow_up_seeds": [
                    "轴距变大后，为什么姿态响应会变慢？",
                    "机臂刚性不足会在日志里留下什么特征？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_305",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 2,
                "question": "如何判断振动来自机架而不是桨？",
                "reference_answer": (
                    "拆桨空转：如果仍有明显振动，问题在电机、电机座或机架；空转平稳再逐支装桨复测，"
                    "振动随某支桨出现才归因于桨。同时检查机臂螺丝、折叠夹块与减震垫，"
                    "并用日志确认振动是否与转速强相关。"
                ),
                "rubric_keywords": ["空转", "逐支复测", "螺丝", "夹块", "减震", "转速"],
                "follow_up_seeds": [
                    "折叠机架的快拆夹块松动会产生什么特征？",
                    "为什么减震垫压得过紧也会传递振动？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_306",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 2,
                "question": "换机架后飞机出现持续右偏，可能是什么装配问题？",
                "reference_answer": (
                    "先检查四个电机座是否在同一水平面、电机轴是否垂直，再确认机架是否变形导致桨盘不平行；"
                    "随后核对飞控安装方向与水平校准。持续单方向偏斜通常是结构或安装问题，"
                    "而不是遥控微调能解决的。"
                ),
                "rubric_keywords": ["电机座", "水平", "电机轴", "机架变形", "安装方向", "校准"],
                "follow_up_seeds": [
                    "飞控安装方向错误时，除了偏移还会出现什么现象？",
                    "怎么用水平仪和直尺快速确认电机座是否共面？",
                ],
                "source_url": None,
            },
        ],
    },
    {
        "id": "battery_01",
        "node_key": "hardware/battery",
        "title": "动力电池与供电",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "多旋翼常用锂聚合物电池：单节标称 3.7V、满电 4.2V、存放约 3.8V。"
            "6S 表示 6 节串联，满电 25.2V。S 数决定电压平台，容量（mAh）决定续航，"
            "C 值表示最大放电倍率，例如 1000mAh 的 20C 电池持续放电约 20A。\n\n"
            "**内阻是老化最直观的指标**：带载掉压明显、落地静置回升、充电发热，都说明内阻变大。"
            "此时容量可能看起来还正常，但大电流下已经撑不住。\n\n"
            "使用要点：\n"
            "- 单片电压低于 3.5V 应尽快降落，长期过放会永久损伤；\n"
            "- 长期不用存到 3.8V，满电或空电存放都会加速衰减；\n"
            "- 鼓包、单片压差超过 0.1V 的电池应退役，不要继续装机。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/power_module.html",
        "quizzes": [
            {
                "id": "q_307",
                "question": "6S 锂电池的满电电压是多少？",
                "options": ["22.2V", "25.2V", "26.4V", "12.6V"],
                "answer_index": 1,
                "explanation": "单节满电 4.2V，6 节串联即 25.2V；22.2V 是标称电压。",
            },
            {
                "id": "q_308",
                "question": "1000mAh、20C 的电池持续放电电流约为？",
                "options": ["2A", "20A", "200A", "1000A"],
                "answer_index": 1,
                "explanation": "放电电流 = 容量 × C 值 = 1Ah × 20 = 20A。",
            },
            {
                "id": "q_309",
                "question": "电池长期存放的推荐单片电压是？",
                "options": ["3.0V", "3.8V", "4.2V", "4.35V"],
                "answer_index": 1,
                "explanation": "约 3.8V/片 是锂电存储电压，满电或空电长期存放都会加速衰减。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_307",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "怎么判断一块电池该退役了？",
                "reference_answer": (
                    "看三类信号：带载时压降明显变大、静置回升幅度大；充电或放电时发热异常；"
                    "单片压差超过 0.1V 或出现鼓包。满足其一就应退役，"
                    "因为内阻升高后容量看似正常，但大电流下会突然掉压导致失控。"
                ),
                "rubric_keywords": ["压降", "内阻", "发热", "压差", "鼓包", "退役"],
                "follow_up_seeds": [
                    "为什么内阻变大后，续航下降会比容量下降更明显？",
                    "飞行中单片电压突然掉到 3.3V 应该怎么处置？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_308",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "同一块电池，昨天能飞 15 分钟，今天 5 分钟就告警，怎么排查？",
                "reference_answer": (
                    "先排除环境与负载变化：气温低会显著增加内阻，载重或风速变大也会增加电流；"
                    "再看电池单体压差与充电是否充满、接头是否氧化发热；"
                    "最后对比同负载下的电压曲线，若压降明显变大则说明电池老化。"
                ),
                "rubric_keywords": ["温度", "载重", "压差", "接头", "电压曲线", "老化"],
                "follow_up_seeds": [
                    "低温环境下应该怎么做才能减少掉压？",
                    "接头接触电阻变大时，日志里会有什么表现？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_309",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "低电量保护应该怎么配置，为什么不建议只设一个阈值？",
                "reference_answer": (
                    "建议分两级：一级告警提醒返航，二级强制降落或上锁保护；"
                    "阈值要结合单片电压而不是总电压，并考虑大电流下的瞬时压降。"
                    "只设一个阈值容易在机动时误触发，或在真正危险前没有缓冲。"
                ),
                "rubric_keywords": ["分级", "单片电压", "返航", "强制降落", "压降", "缓冲"],
                "follow_up_seeds": [
                    "为什么按总电压设阈值容易误判？",
                    "低电量保护与失控保护的动作应该如何配合？",
                ],
                "source_url": None,
            },
        ],
    },
    # ---------- 扩充路线：通信链路 ----------
    {
        "id": "mavlink_01",
        "node_key": "protocol/mavlink",
        "title": "MAVLink 消息与链路",
        "category": "PROTOCOL",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "MAVLink 是飞控与地面站、机载计算机之间的通信协议。消息按 ID 区分，"
            "帧内带系统 ID 与组件 ID，接收端用 CRC_EXTRA 校验消息定义是否一致。"
            "两端消息定义不一致时，典型现象是能收到字节但解析失败。\n\n"
            "HEARTBEAT 每秒发送一次，是判断链路是否存活的基础；"
            "地面站通过它确认飞控在线、当前飞行模式与解锁状态。\n\n"
            "带宽与优先级：\n"
            "- 链路带宽由波特率与消息流速率共同决定，不是越高越好；\n"
            "- 遥测丢包时先降低高频消息频率（如 ATTITUDE），再考虑提高波特率；\n"
            "- 关键指令需要确认机制，不能假设发出去就一定到达。\n\n"
            "排查顺序：先确认有没有心跳，再看具体消息能否解析，最后才怀疑物理链路。"
        ),
        "video_url": None,
        "source_url": "https://mavlink.io/en/",
        "quizzes": [
            {
                "id": "q_310",
                "question": "地面站判断“飞控在线”主要依赖哪条消息？",
                "options": ["HEARTBEAT", "ATTITUDE", "GPS_RAW_INT", "PARAM_VALUE"],
                "answer_index": 0,
                "explanation": "HEARTBEAT 周期发送，携带系统状态与飞行模式，是在线判断的基础。",
            },
            {
                "id": "q_311",
                "question": "两端 MAVLink 消息定义不一致时，最典型的现象是？",
                "options": ["完全收不到字节", "能收到字节但解析错误", "波特率自动匹配", "飞控自动重启"],
                "answer_index": 1,
                "explanation": "CRC_EXTRA 校验消息定义，定义不一致会解析失败，但物理层仍在收字节。",
            },
            {
                "id": "q_312",
                "question": "遥测链路出现丢包时，优先做的是？",
                "options": ["直接提高波特率", "降低高频消息的发送频率", "更换飞控", "缩短天线"],
                "answer_index": 1,
                "explanation": "多数丢包是链路被高频消息占满，先降消息频率比提高波特率更有效。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_310",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 3,
                "question": "MAVLink 的心跳、消息 ID 与 CRC_EXTRA 各自解决什么问题？",
                "reference_answer": (
                    "心跳解决链路存活与状态同步；消息 ID 区分消息类型，决定如何解析负载；"
                    "CRC_EXTRA 把消息定义参与校验，防止两端字段不一致时“看起来能收、实际解析错”。"
                    "三者分别对应可用性、语义与兼容性。"
                ),
                "rubric_keywords": ["心跳", "消息 ID", "CRC_EXTRA", "存活", "解析", "兼容"],
                "follow_up_seeds": [
                    "升级固件后地面站解析异常，最可能和哪一项有关？",
                    "为什么心跳要固定频率发送，而不是等地面站请求？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_311",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "地面站能看到心跳但看不到姿态与位置，你会怎么查？",
                "reference_answer": (
                    "心跳正常说明物理链路与基本协议没问题，问题在具体消息流。"
                    "先确认飞控侧该消息的发送频率配置与目标端口，再看地面站是否订阅、"
                    "端口是否与其他进程冲突，最后检查带宽是否已被其他消息占满。"
                ),
                "rubric_keywords": ["心跳", "消息流", "频率配置", "端口", "订阅", "带宽"],
                "follow_up_seeds": [
                    "怎么用抓包确认消息确实发出了？",
                    "如果只有某一类消息缺失，说明问题在哪一层？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_312",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "为什么不能把所有遥测消息的发送频率都开到最高？",
                "reference_answer": (
                    "链路带宽由波特率与消息总速率共同决定，全部拉满会占满带宽，"
                    "导致心跳与关键指令被延迟或丢弃，表现为地面站卡顿、指令响应慢。"
                    "应按重要性分配频率：状态类低频、姿态与控制类中频、调试类按需开启。"
                ),
                "rubric_keywords": ["带宽", "频率", "心跳", "关键指令", "延迟", "优先级"],
                "follow_up_seeds": [
                    "哪些消息可以提高频率，哪些应该保持低频？",
                    "带宽不足时，先降频还是先提高波特率，为什么？",
                ],
                "source_url": None,
            },
        ],
    },
    {
        "id": "rc_01",
        "node_key": "protocol/rc",
        "title": "遥控链路与失控保护",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "遥控链路负责把摇杆与开关通道送到飞控，常见 2.4G 跳频方案，接收机输出 SBUS、"
            "CRSF 等串口协议。SBUS 是反向串口信号，直接接普通串口需要反相；"
            "CRSF 带宽更高，还能回传链路质量。\n\n"
            "**失控保护分三种**：遥控失联、数传失联、低电量，三者要分别配置，不能只配一种。"
            "常见做法是遥控失联触发返航，数传失联保持任务，低电量优先降落。\n\n"
            "配置要点：\n"
            "- 先在遥控器上确认各通道行程打满，再做遥控器校准；\n"
            "- 飞行模式通道要能覆盖手动、定高、定点与 offboard；\n"
            "- 返航高度要高于航线附近最高障碍物。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/config/radio.html",
        "quizzes": [
            {
                "id": "q_313",
                "question": "遥控失联保护最常用的动作是？",
                "options": ["继续执行当前任务", "自动返航", "立即关闭电机", "切换手动模式"],
                "answer_index": 1,
                "explanation": "遥控失联通常触发返航；空中关闭电机会直接坠机，不能作为默认动作。",
            },
            {
                "id": "q_314",
                "question": "SBUS 与普通串口的差别之一是？",
                "options": ["波特率固定 9600", "信号反向、需要反相", "不能传多通道", "只能有线连接"],
                "answer_index": 1,
                "explanation": "SBUS 使用反相串口电平，接普通串口需反相器；它同样可以承载多通道。",
            },
            {
                "id": "q_315",
                "question": "飞行模式通道的作用是？",
                "options": ["控制油门大小", "切换手动、定高、定点等模式", "校准罗盘", "设置返航高度"],
                "answer_index": 1,
                "explanation": "模式通道把开关位置映射到飞控的飞行模式，是接管与切换的主要手段。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_313",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "遥控失联、数传失联、低电量三种失控保护应该如何分别配置？",
                "reference_answer": (
                    "遥控失联是最高优先级，通常返航或悬停等待接管；数传失联不影响飞控自身控制，"
                    "可保持任务或继续航线；低电量应分级，先告警再强制降落。"
                    "三者要分别设置并做地面测试，避免动作冲突导致反复切换。"
                ),
                "rubric_keywords": ["遥控失联", "数传失联", "低电量", "返航", "分级", "冲突"],
                "follow_up_seeds": [
                    "三种保护同时触发时，飞控应该听谁的？",
                    "怎么在地面验证遥控失联保护真的会触发？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_314",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 2,
                "question": "遥控器能控制，但飞控里看不到通道变化，怎么排查？",
                "reference_answer": (
                    "先确认接收机与飞控的连接协议（SBUS/CRSF）与端口配置是否匹配，"
                    "再看接收机指示灯是否对频成功、通道是否输出；SBUS 还要注意是否接反或缺少反相。"
                    "最后检查飞控串口协议参数与遥控器校准是否完成。"
                ),
                "rubric_keywords": ["协议", "端口", "对频", "SBUS", "反相", "校准"],
                "follow_up_seeds": [
                    "接收机对频成功但完全没输出，下一步查什么？",
                    "通道有变化但方向相反，应该改哪里？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_315",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "CRSF 相比 SBUS 的典型优势是什么？",
                "reference_answer": (
                    "CRSF 是双向协议，带宽更高，可以回传链路质量、RSSI 与遥测，"
                    "并且原生支持更多通道；SBUS 是单向、固定帧率，需要额外回传线。"
                    "在对链路质量要求高的场景，CRSF 更容易定位丢包。"
                ),
                "rubric_keywords": ["双向", "带宽", "回传", "RSSI", "通道", "SBUS"],
                "follow_up_seeds": [
                    "链路质量回传在调试时能帮你判断什么？",
                    "换协议后需要同步改飞控的哪些配置？",
                ],
                "source_url": None,
            },
        ],
    },
    {
        "id": "can_01",
        "node_key": "protocol/can",
        "title": "DroneCAN 与 CAN 总线",
        "category": "PROTOCOL",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "CAN 是差分总线，所有节点挂在同一对双绞线上，靠报文 ID 仲裁，"
            "适合多设备、长距离、强干扰的机载环境。DroneCAN 在 CAN 之上定义设备类型与参数，"
            "GPS、电调、电源模块都可以作为节点接入。\n\n"
            "**终端电阻必须是 120Ω，且整条总线只有两端各一个**。少接会产生反射、通信不稳；"
            "多接会让总线负载过重，同样连不上。\n\n"
            "常见问题：\n"
            "- 两个节点 ID 冲突时，表现为其中一个设备时有时无；\n"
            "- 只接 CAN_H / CAN_L 不共地，长线时容易误码；\n"
            "- 总线拓扑尽量一字排开，避免星形分支过长。\n\n"
            "相比 UART，CAN 支持多主多从、自带错误检测，但配置更复杂，需要分配节点 ID。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/dronecan/",
        "quizzes": [
            {
                "id": "q_316",
                "question": "CAN 总线两端的终端电阻通常是？",
                "options": ["60Ω", "120Ω", "1kΩ", "10kΩ"],
                "answer_index": 1,
                "explanation": "CAN 标准终端电阻为 120Ω，总线两端各一个，用于抑制信号反射。",
            },
            {
                "id": "q_317",
                "question": "两个 CAN 节点 ID 冲突时，最典型的现象是？",
                "options": ["整条总线立刻断电", "其中一个设备时有时无", "波特率自动提高", "GPS 精度下降"],
                "answer_index": 1,
                "explanation": "ID 冲突会导致仲裁异常，两个设备都抢总线，表现为间歇性在线。",
            },
            {
                "id": "q_318",
                "question": "相比 UART，CAN 的主要优势是？",
                "options": ["线更少、只能点对点", "支持多主多从、自带错误检测", "不需要供电", "传输距离更短"],
                "answer_index": 1,
                "explanation": "CAN 是差分多主总线，具备仲裁与错误检测，适合挂多个设备。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_316",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 3,
                "question": "为什么 CAN 总线只在两端各接一个 120Ω 电阻？",
                "reference_answer": (
                    "120Ω 终端电阻用于匹配总线阻抗、吸收信号反射，保证边沿干净。"
                    "只在物理两端各接一个，整条总线等效约 60Ω。"
                    "少接会反射导致误码，多接会加重驱动负载，同样通信不稳。"
                ),
                "rubric_keywords": ["120Ω", "阻抗匹配", "反射", "两端", "60Ω", "误码"],
                "follow_up_seeds": [
                    "用万用表测总线电阻，正常应该读到多少？",
                    "星形分支过长会带来什么后果？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_317",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "接上 DroneCAN 的 GPS 后，设备列表里时有时无，怎么定位？",
                "reference_answer": (
                    "先确认节点 ID 是否与其他设备冲突，再检查终端电阻数量与阻值、"
                    "CAN_H/CAN_L 是否接反以及是否共地；随后检查供电与线缆长度、分支拓扑。"
                    "时有时无通常来自冲突、反射或供电不足，而不是设备损坏。"
                ),
                "rubric_keywords": ["节点 ID", "终端电阻", "CAN_H", "共地", "供电", "拓扑"],
                "follow_up_seeds": [
                    "怎么快速确认总线上到底有几个终端电阻？",
                    "供电不足时，CAN 设备会表现成什么样？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_318",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 3,
                "question": "什么情况下你会选 CAN 设备而不是 UART 设备？",
                "reference_answer": (
                    "需要挂多个同类设备、走线较长或干扰较强时优先 CAN：它支持多主多从、"
                    "差分传输抗干扰、自带错误检测，并且减少飞控串口占用。"
                    "单设备、短距离、调试简单时 UART 更直接。"
                ),
                "rubric_keywords": ["多设备", "差分", "抗干扰", "错误检测", "串口占用", "UART"],
                "follow_up_seeds": [
                    "CAN 设备多了以后，节点 ID 应该怎么规划？",
                    "为什么 CAN 可以减少飞控的串口压力？",
                ],
                "source_url": None,
            },
        ],
    },
    {
        "id": "radio_01",
        "node_key": "protocol/link/radio",
        "title": "数传电台（915 / 433MHz）",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "数传电台负责地面站与飞控之间的遥测与指令，常见 433MHz、915MHz 等频段。"
            "频率越低绕射越好、穿透更强，但可用带宽更小；频率越高带宽越大，视距传播更明显。\n\n"
            "**空中速率与串口波特率是两件事**：串口波特率是电台与飞控之间的有线速率，"
            "空中速率是两台电台之间的无线速率，两者都要匹配，否则会出现“本地能连、远端丢包”。\n\n"
            "使用要点：\n"
            "- 天线保持竖直、远离碳板与电池，尽量朝下；\n"
            "- 两端频段、信道、空中速率必须一致；\n"
            "- 可靠距离受功率、天线增益与环境共同影响，标称值通常是最理想条件。\n\n"
            "丢包排查顺序：信号强度 → 天线位置与极化 → 空中速率 → 串口波特率。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/telemetry/",
        "quizzes": [
            {
                "id": "q_319",
                "question": "数传电台的“空中速率”指的是？",
                "options": ["串口波特率", "两台电台之间的无线速率", "飞控主频", "GPS 更新率"],
                "answer_index": 1,
                "explanation": "空中速率是无线侧速率，与电台和飞控之间的串口波特率是两回事。",
            },
            {
                "id": "q_320",
                "question": "两端天线极化方向不一致会导致？",
                "options": ["带宽变大", "链路距离明显缩短", "电池电压下降", "飞控重启"],
                "answer_index": 1,
                "explanation": "极化不匹配会带来额外损耗，表现为同样距离下信号更弱、更容易丢包。",
            },
            {
                "id": "q_321",
                "question": "数传丢包时最先应该看的是？",
                "options": ["飞控固件版本", "信号强度与天线位置", "电机 KV", "桨的尺寸"],
                "answer_index": 1,
                "explanation": "先确认信号强度与天线布置，再逐层排查速率与配置，避免一上来换模块。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_319",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "433MHz、915MHz 与 2.4G 在数传场景中怎么选？",
                "reference_answer": (
                    "低频段绕射与穿透更好，适合有遮挡的近距离场景，但带宽小；"
                    "915MHz 在距离与带宽之间较均衡，常用于远程遥测；"
                    "2.4G 带宽大但穿透差，更适合视距内高数据量链路。选型还要看当地法规与同场干扰。"
                ),
                "rubric_keywords": ["绕射", "穿透", "带宽", "视距", "法规", "干扰"],
                "follow_up_seeds": [
                    "为什么低频段在城区更容易保持链路？",
                    "同场多机使用时，信道应该怎么规划？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_320",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 2,
                "question": "电台本地能连上，但飞远后频繁丢包，怎么排查？",
                "reference_answer": (
                    "先看天线是否竖直、是否被碳板或电池遮挡，再确认两端频段、信道与空中速率一致；"
                    "随后检查发射功率与天线增益匹配、地面站天线高度与极化。"
                    "本地能连只说明近场链路正常，远距离问题多在天线与链路预算。"
                ),
                "rubric_keywords": ["天线", "遮挡", "频段", "信道", "空中速率", "链路预算"],
                "follow_up_seeds": [
                    "天线增益越高越好吗？什么时候会适得其反？",
                    "怎么用 RSSI 与丢包率判断是距离问题还是配置问题？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_321",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "为什么提高地面站串口波特率不一定能改善遥测卡顿？",
                "reference_answer": (
                    "串口波特率只影响电台与地面站之间的有线速率，真正瓶颈可能是空中速率、"
                    "消息总速率或信号质量。若空口已经饱和，提高串口波特率只会让数据在电台侧排队，"
                    "甚至加剧丢包。应先降低高频消息频率或提升空口质量。"
                ),
                "rubric_keywords": ["串口波特率", "空中速率", "瓶颈", "消息频率", "排队", "丢包"],
                "follow_up_seeds": [
                    "怎么判断瓶颈在空口还是串口？",
                    "降低哪些消息频率对遥测流畅度提升最大？",
                ],
                "source_url": None,
            },
        ],
    },
    # ---------- 扩充路线：飞控软件 ----------
    {
        "id": "ekf_01",
        "node_key": "code/px4/ekf2",
        "title": "状态估计 EKF2",
        "category": "CODE",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "EKF2 把 IMU、GPS、气压计与磁罗盘的数据融合成位置、速度与姿态估计。"
            "它输出的是**估计值**而不是传感器原始值，所以传感器看起来正常、估计发散时，"
            "飞机同样会失控。\n\n"
            "**创新（innovation）是判断传感器是否可信的关键指标**：它表示测量值与预测值的偏差，"
            "持续偏大说明该传感器被拒绝或存在干扰。\n\n"
            "常见需要复位估计的场景：\n"
            "- 长时间断电后 IMU 温度漂移，零偏估计需要重新收敛；\n"
            "- GPS 从无星到定位后位置发生跳变；\n"
            "- 更换飞控安装方向或罗盘朝向。\n\n"
            "EKF2_AID_MASK 决定使用哪些辅助源，改动前先确认传感器本身可用。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/advanced_config/tuning_the_ecl_ekf.html",
        "quizzes": [
            {
                "id": "q_322",
                "question": "EKF2 输出的位置与姿态属于？",
                "options": ["传感器原始数据", "多源融合后的估计值", "遥控指令", "电调回传数据"],
                "answer_index": 1,
                "explanation": "EKF2 融合多路传感器，输出估计值；原始数据由各驱动单独提供。",
            },
            {
                "id": "q_323",
                "question": "EKF 创新值持续偏大说明？",
                "options": ["飞控算力不足", "该传感器测量与预测偏差大、可能被拒绝", "电池电压低", "电机转向错误"],
                "answer_index": 1,
                "explanation": "创新是测量与预测之差，持续偏大意味着该传感器数据不可信或受干扰。",
            },
            {
                "id": "q_324",
                "question": "下列哪种情况最需要复位 EKF？",
                "options": ["更换桨叶", "罗盘朝向改变后航向持续错误", "调整遥控器行程", "更换图传频点"],
                "answer_index": 1,
                "explanation": "安装朝向变化会让估计基准失效，需要重新收敛；换桨与遥控调整不影响估计。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_322",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 3,
                "question": "EKF2 融合了哪些传感器，各自主要修正什么？",
                "reference_answer": (
                    "IMU 提供高频姿态与加速度，是控制的基础；GPS 修正水平位置与速度；"
                    "气压计修正高度；磁罗盘修正航向。融合后由 EKF 输出一致的状态估计，"
                    "任一传感器异常都会被创新检测识别。"
                ),
                "rubric_keywords": ["IMU", "GPS", "气压计", "磁罗盘", "姿态", "位置", "航向"],
                "follow_up_seeds": [
                    "为什么姿态主要依赖 IMU，而不是 GPS？",
                    "气压计受风影响时，估计会表现成什么样？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_323",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "飞行日志里 EKF 创新持续超限，你会按什么顺序排查？",
                "reference_answer": (
                    "先确认是哪一个传感器的创新超限，再检查该传感器的安装、供电与干扰；"
                    "GPS 看星数与多路径，磁罗盘看电源线干扰，气压计看气流与遮罩。"
                    "排除硬件后，再考虑复位估计或调整融合参数，不能直接关掉该传感器。"
                ),
                "rubric_keywords": ["创新", "传感器", "安装", "干扰", "星数", "复位"],
                "follow_up_seeds": [
                    "GPS 创新超限时，为什么先看星数与 HDOP？",
                    "直接关闭某个传感器融合会带来什么风险？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_324",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 3,
                "question": "什么时候应该复位 EKF，什么时候不应该？",
                "reference_answer": (
                    "安装方向变化、长时间断电后估计明显漂移、GPS 定位后位置跳变时应复位；"
                    "飞行中不要随意复位，会导致姿态估计短暂失效。"
                    "复位只是让滤波器重新收敛，不能代替排查传感器问题。"
                ),
                "rubric_keywords": ["复位", "安装方向", "漂移", "收敛", "飞行中", "传感器"],
                "follow_up_seeds": [
                    "飞行中估计发散，正确的处置顺序是什么？",
                    "复位后多久可以确认估计已经收敛？",
                ],
                "source_url": None,
            },
        ],
    },
    {
        "id": "attitude_01",
        "node_key": "code/px4/attitude-control",
        "title": "姿态控制与 PID",
        "category": "CODE",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "姿态控制是级联结构：外环把目标角度转成目标角速率，内环用 PID 跟踪角速率。"
            "内环响应快、外环慢，调参顺序应先内环再外环。\n\n"
            "**P / I / D 的作用**：\n"
            "- P 决定响应力度，过大出现高频振荡；\n"
            "- I 消除稳态误差，过大容易在突变时过冲；\n"
            "- D 抑制超调，但对振动和噪声敏感，机械振动大时加 D 会让抖动更严重。\n\n"
            "判断方法：看角速率设定值与实测值的跟踪曲线。跟踪滞后说明增益不足，"
            "等幅振荡说明增益过大，高频毛刺多半来自振动而不是参数。\n\n"
            "先解决机械问题（桨平衡、机架松动、减震），再动参数，这是唯一可靠的顺序。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/config_mc/pid_tuning_guide_multicopter.html",
        "quizzes": [
            {
                "id": "q_325",
                "question": "姿态控制的内环跟踪的是？",
                "options": ["位置", "角速率", "高度", "航向"],
                "answer_index": 1,
                "explanation": "级联结构中内环是角速率环，外环把角度误差转成角速率目标。",
            },
            {
                "id": "q_326",
                "question": "角速率曲线出现等幅高频振荡，通常是？",
                "options": ["增益过大", "增益过小", "电池电压低", "GPS 丢星"],
                "answer_index": 0,
                "explanation": "等幅振荡是典型的高增益特征；滞后才是增益不足。",
            },
            {
                "id": "q_327",
                "question": "机械振动明显时继续加大 D 会怎样？",
                "options": ["抖动减轻", "抖动更严重、可能烧电机", "没有影响", "自动限幅"],
                "answer_index": 1,
                "explanation": "D 对噪声敏感，会把振动放大成控制输出，加剧抖动与发热。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_325",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 3,
                "question": "姿态控制为什么采用级联结构，而不是单环 PID？",
                "reference_answer": (
                    "级联把慢速的角度跟踪与快速的角速率稳定分开：内环快速抑制扰动，"
                    "外环负责目标姿态。这样抗风与响应可以分别调，单环难以同时满足稳定性与响应速度。"
                ),
                "rubric_keywords": ["级联", "内环", "外环", "角速率", "扰动", "响应"],
                "follow_up_seeds": [
                    "内环没调好时，外环会出现什么现象？",
                    "为什么抗风主要看内环？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_326",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "悬停时飞机左右轻微摆动，你怎么判断是参数还是振动？",
                "reference_answer": (
                    "看角速率跟踪曲线：参数问题表现为固定频率的滞后或过冲，调增益后幅度明显变化；"
                    "振动问题在频谱上有与转速相关的峰值，换桨或紧螺丝后就会变化。"
                    "先排除机械，再小步回调增益。"
                ),
                "rubric_keywords": ["角速率", "跟踪", "过冲", "频谱", "振动", "增益"],
                "follow_up_seeds": [
                    "为什么同样的增益，换一副桨后就可能振荡？",
                    "回调增益时一次改多少比较合适？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_327",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "积分项 I 在姿态控制里解决什么问题，过大会带来什么副作用？",
                "reference_answer": (
                    "I 用来消除持续存在的稳态误差，例如重心偏移导致的固定倾角偏差；"
                    "过大会在快速机动时累积过多、产生过冲甚至振荡。"
                    "通常先保证机械配平，再小幅增加 I。"
                ),
                "rubric_keywords": ["积分", "稳态误差", "重心", "过冲", "振荡", "配平"],
                "follow_up_seeds": [
                    "重心偏移时，为什么先配平比加大 I 更好？",
                    "积分饱和一般出现在什么场景？",
                ],
                "source_url": None,
            },
        ],
    },
    {
        "id": "offboard_01",
        "node_key": "code/px4/offboard",
        "title": "Offboard 模式与机载控制",
        "category": "CODE",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "Offboard 模式允许飞控接受外部（机载计算机或地面站）持续下发的设定值，"
            "用于视觉导航、编队与复杂任务。飞控仍负责底层姿态控制与安全保护。\n\n"
            "**进入条件**：必须先以不低于 2Hz 持续发送设定值，再请求切换到 Offboard，"
            "顺序颠倒会被拒绝。一旦停止发送，飞控会判定外部控制失效并触发失控保护。\n\n"
            "坐标系注意：PX4 本地位置默认 NED，ROS 侧常用 ENU，转换错误会让飞机朝反方向飞。\n\n"
            "首次验证建议在 SITL 完成，并准备好遥控接管与紧急降落流程。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/flight_modes/offboard.html",
        "quizzes": [
            {
                "id": "q_328",
                "question": "进入 Offboard 模式的正确顺序是？",
                "options": ["先切模式再发设定值", "先持续发设定值再切模式", "先解锁再切模式", "任意顺序都可以"],
                "answer_index": 1,
                "explanation": "飞控要求先有稳定的设定值流，才会接受 Offboard 切换请求。",
            },
            {
                "id": "q_329",
                "question": "进入 Offboard 后停止发送设定值会怎样？",
                "options": ["保持当前指令", "触发失控保护", "自动进入定高", "自动上锁"],
                "answer_index": 1,
                "explanation": "设定值流中断会被判定为外部控制失效，飞控按失控保护动作接管。",
            },
            {
                "id": "q_330",
                "question": "PX4 本地位置默认使用哪个坐标系？",
                "options": ["ENU", "NED", "WGS84", "ECEF"],
                "answer_index": 1,
                "explanation": "PX4 本地坐标系默认 NED（北-东-地），与 ROS 常用的 ENU 不同，需要转换。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_328",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 3,
                "question": "Offboard 模式的安全前提有哪些？",
                "reference_answer": (
                    "必须有稳定的设定值流（不低于 2Hz）、明确的失控保护动作、可随时接管的遥控链路，"
                    "以及经过 SITL 验证的控制逻辑。还要确认坐标系与位置源可用，"
                    "否则会出现方向错误或位置跳变。"
                ),
                "rubric_keywords": ["设定值", "2Hz", "失控保护", "遥控接管", "SITL", "坐标系"],
                "follow_up_seeds": [
                    "为什么说 Offboard 的安全责任有一半在机载程序侧？",
                    "断流触发保护后，应该由谁决定是否恢复？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_329",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "Offboard 模式切不进去，你会怎么排查？",
                "reference_answer": (
                    "先确认设定值是否以足够频率持续发送、消息类型是否正确；"
                    "再检查是否已解锁、是否有其他模式限制或保护处于激活状态；"
                    "最后确认飞控参数允许 Offboard，并看地面站的具体拒绝原因。"
                ),
                "rubric_keywords": ["设定值", "频率", "消息类型", "解锁", "保护", "参数"],
                "follow_up_seeds": [
                    "为什么“发过一次”设定值不足以进入 Offboard？",
                    "地面站显示的拒绝原因在哪里看？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_330",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 3,
                "question": "NED 与 ENU 混用会导致什么现象，怎么避免？",
                "reference_answer": (
                    "NED 的 Z 轴朝下、ENU 的 Z 轴朝上，Y 轴方向也不同；混用会让高度或前后方向反向，"
                    "表现为飞机朝相反方向飞或高度指令失效。做法是在接口层统一转换，"
                    "并在 SITL 中用固定目标点验证方向。"
                ),
                "rubric_keywords": ["NED", "ENU", "坐标系", "高度", "方向", "转换"],
                "follow_up_seeds": [
                    "怎么用一次简单的起飞悬停验证坐标系是否正确？",
                    "为什么位置与速度指令的坐标系要分别确认？",
                ],
                "source_url": None,
            },
        ],
    },
    {
        "id": "ulog_01",
        "node_key": "code/tools/ulog",
        "title": "飞行日志分析",
        "category": "CODE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "PX4 飞行日志为 ULog 格式，包含传感器、估计、控制与电池等关键数据。"
            "下载后可以上传 Flight Review 查看图表，也可以本地解析做定量对比。\n\n"
            "**推荐排查顺序**：振动 → EKF 创新 → 姿态跟踪 → 控制输出饱和 → 电池电压。"
            "先看机械与估计，再看控制，顺序颠倒容易把机械问题当成参数问题。\n\n"
            "几个关键判据：\n"
            "- 振动峰值长期偏高，先查桨平衡、机架松动与减震；\n"
            "- 控制输出长时间贴限幅，说明动力余量不足或配平有问题；\n"
            "- 电压曲线在悬停时快速下探，先怀疑电池内阻。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/log/flight_log_analysis.html",
        "quizzes": [
            {
                "id": "q_331",
                "question": "日志排查的推荐起点是？",
                "options": ["电池电压", "振动", "遥控通道", "航点数量"],
                "answer_index": 1,
                "explanation": "先确认机械与振动，再看估计与控制，避免把机械问题误判为参数问题。",
            },
            {
                "id": "q_332",
                "question": "控制输出长时间贴限幅说明？",
                "options": ["动力余量不足或配平异常", "飞控算力不足", "GPS 精度过高", "桨装反了"],
                "answer_index": 0,
                "explanation": "输出长期饱和意味着控制器已用尽执行能力，常见于超重、配平差或动力不足。",
            },
            {
                "id": "q_333",
                "question": "PX4 飞行日志的格式是？",
                "options": ["CSV", "ULog", "JSON", "TXT"],
                "answer_index": 1,
                "explanation": "PX4 使用 ULog 二进制日志，可上传 Flight Review 或本地解析。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_331",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 2,
                "question": "拿到一份“飞得不对劲”的日志，你会按什么顺序看？",
                "reference_answer": (
                    "先看振动是否异常，再看 EKF 创新是否超限，然后看角速率跟踪是否滞后或振荡，"
                    "接着看控制输出是否长期饱和，最后核对电池电压与电流。"
                    "这个顺序保证先排查机械与估计，再判断控制参数。"
                ),
                "rubric_keywords": ["振动", "EKF 创新", "角速率", "饱和", "电压", "顺序"],
                "follow_up_seeds": [
                    "为什么振动问题会让姿态跟踪看起来也变差？",
                    "控制输出饱和与电池内阻之间可能有什么联系？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_332",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "日志里的振动数据应该怎么判断“高不高”？",
                "reference_answer": (
                    "看振动峰值与频谱：峰值长期偏高、且与转速成倍数关系，说明来自桨或电机；"
                    "与动作相关的突变则可能是机架松动。单看某个瞬时值意义不大，"
                    "要结合飞行阶段与前后对比。"
                ),
                "rubric_keywords": ["峰值", "频谱", "转速", "桨", "机架", "对比"],
                "follow_up_seeds": [
                    "为什么频谱比单个峰值更能定位振动来源？",
                    "振动数据正常但姿态仍抖动，下一步看什么？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_333",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "如何用日志证明“是电池的问题”而不是“电机的问题”？",
                "reference_answer": (
                    "看电压与电流的对应关系：大电流时电压同步下探、静置后回升，指向电池内阻；"
                    "若某一路转速明显偏低且电流分配异常，才更像电机或电调问题。"
                    "两者可以同时存在，但证据链要分开验证。"
                ),
                "rubric_keywords": ["电压", "电流", "内阻", "转速", "电流分配", "证据"],
                "follow_up_seeds": [
                    "四轴电流分配不均时，还能排除哪些原因？",
                    "换电池复飞对比时，应该保持一致哪些条件？",
                ],
                "source_url": None,
            },
        ],
    },
    {
        "id": "mission_01",
        "node_key": "code/px4/mission",
        "title": "航点任务与航线",
        "category": "CODE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "航点任务把起飞、航线、盘旋与返航组织成一条可执行指令序列，"
            "由地面站编辑并上传到飞控。飞控存储任务后可以独立执行，不依赖地面站持续在线。\n\n"
            "**上传前检查**：航点顺序、起飞点、高度基准、盘旋半径、返航高度与失控保护动作。"
            "高度基准常见相对起飞点与海拔两种，混用会让实际高度与预期差一个地面高程。\n\n"
            "执行要点：\n"
            "- 返航高度必须高于航线沿途最高障碍物；\n"
            "- 任务中修改参数或模式可能触发中断，改完要重新上传；\n"
            "- 长航线建议开启断点续飞，避免链路中断后从头开始。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/en/flight_modes_mc/mission.html",
        "quizzes": [
            {
                "id": "q_334",
                "question": "航点任务上传前最应该确认的是？",
                "options": ["桨的颜色", "航点顺序、高度基准与返航高度", "电机 KV", "图传频点"],
                "answer_index": 1,
                "explanation": "顺序、高度基准与返航高度直接决定任务能否安全执行，是上传前的必检项。",
            },
            {
                "id": "q_335",
                "question": "高度基准混用（相对起飞点与海拔）会导致？",
                "options": ["飞控重启", "实际飞行高度与预期不符", "电池过放", "罗盘失效"],
                "answer_index": 1,
                "explanation": "两种基准相差一个地面高程，混用会让航点高度整体偏移。",
            },
            {
                "id": "q_336",
                "question": "返航高度的设置原则是？",
                "options": ["越低越省电", "高于航线沿途最高障碍物", "等于起飞点高度", "随意设置"],
                "answer_index": 1,
                "explanation": "返航高度要留出障碍物余量，否则返航段可能撞上高塔、树木或建筑。",
            },
        ],
        "interview_questions": [
            {
                "id": "iq_334",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "设计一条巡检航线时，你会先确认哪些参数？",
                "reference_answer": (
                    "先确认任务区域与障碍物分布，据此定航点高度与返航高度；"
                    "再确认高度基准、盘旋半径与速度，保证相机覆盖与安全余量；"
                    "最后设定失控保护动作并准备断点续飞。"
                ),
                "rubric_keywords": ["障碍物", "航点高度", "返航高度", "高度基准", "盘旋半径", "失控保护"],
                "follow_up_seeds": [
                    "为什么巡检任务更关注盘旋半径而不是航点数量？",
                    "断点续飞在什么场景下最有用？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_335",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "TROUBLESHOOTING",
                "difficulty": 3,
                "question": "任务执行到一半中断并原地悬停，可能有哪些原因？",
                "reference_answer": (
                    "常见原因是链路中断后按失控保护悬停、电池触发低电量保护、"
                    "或者某个航点校验失败。先看地面站的告警与日志中的模式切换点，"
                    "再区分是保护动作还是任务本身的问题。"
                ),
                "rubric_keywords": ["链路中断", "失控保护", "低电量", "航点校验", "模式切换", "日志"],
                "follow_up_seeds": [
                    "原地悬停和自动返航分别对应哪类保护？",
                    "怎么确认中断是任务数据问题而不是链路问题？",
                ],
                "source_url": None,
            },
            {
                "id": "iq_336",
                "job_role": "FLIGHT_CONTROL_ENGINEER",
                "dimension": "KNOWLEDGE",
                "difficulty": 2,
                "question": "为什么任务上传后还要在地面复核一遍航点？",
                "reference_answer": (
                    "上传过程可能出现断点、顺序错乱或高度基准不一致，地面复核能在地面发现"
                    "返航点错误、航点越界等问题。复核内容包括航点数量、首尾点、最高点与返航高度，"
                    "成本远低于空中处置。"
                ),
                "rubric_keywords": ["上传", "断点", "顺序", "高度基准", "返航点", "复核"],
                "follow_up_seeds": [
                    "上传中断后继续上传，可能留下什么隐患？",
                    "航点越界一般会有什么表现？",
                ],
                "source_url": None,
            },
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
            "每改一处就回读一次数据，避免同时改动多个变量。\n\n"
            "先做回环测试：短接转接板自身的 TX 与 RX，自发自收能收到，"
            "就说明转接板与驱动正常，问题在对端接线或参数。"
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
            "对调后仍无数据，再去看波特率是否一致，不要继续在接线上反复试。\n\n"
            "## 验证\n"
            "回环测试：短接转接板自身的 TX 与 RX，串口助手发送任意字节应原样收到，"
            "证明转接板与驱动正常；再接回飞控，应能看到周期性的心跳帧。\n\n"
            "成功判据：接收计数器持续增长、帧内容可被解析。若只有发送没有接收，"
            "回到共地与电平跳线继续查，而不是反复重启。"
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
            "而不是帧格式本身不匹配。\n\n"
            "## 验证\n"
            "用串口助手连续采集 10 秒以上，统计正确帧与乱码帧的比例。\n\n"
            "成功判据：帧头稳定出现、校验通过，连续 1 分钟不出现乱帧。"
            "若大部分帧正确、偶发乱码，先查地线与线长，而不是继续试不同波特率。"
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
            "4. 双天线机型确认两天线间距足够，间距过小航向会不稳。\n\n"
            "## 验证\n"
            "在室外开阔处冷启动，记录 5 分钟内的卫星数与 HDOP 变化。\n\n"
            "成功判据：卫星数稳定在 10 星以上、HDOP 小于 1.5，解锁检查中的定位项通过；"
            "推油门时卫星数不应明显下降，掉星说明仍存在干扰，继续加大与图传、电源线的间距。"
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
            "先排除桨的匹配与电机转向问题，再怀疑轴承与绕组。\n\n"
            "先分清是单轴发烫还是四轴都烫：只有一轴烫，优先查该轴的电机、电调与接线；"
            "四轴都烫，更可能是桨与 KV 不匹配或整机超重。"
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
            "4. 复测悬停电流与温度，确认回到正常区间再继续飞。\n\n"
            "## 验证\n"
            "换桨后悬停 2 分钟，用地面站或电流计记录悬停电流与电机温度。\n\n"
            "成功判据：悬停电流回落到同级别机型的常见区间，电机外壳温热不烫手（约 60°C 以下），"
            "且四轴之间温差不大。若只有某一个电机持续偏烫，问题在该轴电机、电调或接线，"
            "而不是桨与 KV 的匹配。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "symptom_vtx_snow",
        "node_key": "troubleshoot/vtx/snow",
        "title": "现象：图传画面雪花或卡顿",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "现象描述：起飞后画面出现雪花、条纹或明显卡顿，近距离也可能出现。\n\n"
            "先判断是**信号问题**还是**供电问题**：更换场地或降低功率后是否变化、"
            "地面端电池是否亏电。不要一上来就换图传模块。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "cause_vtx_antenna",
        "node_key": "troubleshoot/vtx/antenna",
        "title": "原因：天线接触不良或损坏",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "图传天线是易损件：摔机后接头松动、振子断裂都很常见。\n\n"
            "天线断开时功率会反射回发射模块，轻则画面变差，重则烧毁功放。"
            "检查天线座是否旋紧、振子是否有裂纹、接口是否氧化。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "cause_vtx_channel",
        "node_key": "troubleshoot/vtx/channel",
        "title": "原因：频点与同场机组冲突",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "同一场地多机同时飞行时，相近频点会互相压制，表现就是只有某几台画面差。\n\n"
            "多人飞行的常规做法是提前分配频点，并在场地内固定几个互不重叠的频道。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "action_vtx_antenna",
        "node_key": "troubleshoot/vtx/replace-antenna",
        "title": "处置：更换天线并检查接头",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "1. 断电后拆下天线，检查接头与振子；\n"
            "2. 换一根确认完好的天线，**通电前必须接好天线**；\n"
            "3. 重新上电观察画面，近距离仍差就继续查供电与频点。\n\n"
            "## 验证\n"
            "接好天线后再上电，近距离（3 米内）观察画面 1 分钟，并缓慢转动机身。\n\n"
            "成功判据：画面无雪花与条纹，转动过程中不断流。"
            "若近距离正常、拉远才变差，属于链路距离问题，转到频点与天线位置继续排查。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "action_vtx_channel",
        "node_key": "troubleshoot/vtx/change-channel",
        "title": "处置：错开频点避开干扰",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "1. 与同场飞手确认各自频点，改到互不重叠的频道；\n"
            "2. 改完重新搜索并锁定，确认画面稳定；\n"
            "3. 记录本次可用频点，下次直接复用。\n\n"
            "## 验证\n"
            "改频后与同场机组同时通电，各自观察 1 分钟。\n\n"
            "成功判据：多机同时工作时画面互不影响。"
            "若只有某几台变差，说明频点仍有重叠，按场地分配的频道表继续错开。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "symptom_compass_mismatch",
        "node_key": "troubleshoot/compass/mismatch",
        "title": "现象：解锁提示罗盘不一致",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "现象描述：上电后地面站报罗盘不一致，或航向角明显偏离实际朝向，无法解锁。\n\n"
            "常见于改装后走线变化、罗盘被强磁体靠近，或校准数据过期。\n\n"
            "先区分静置漂移和推油门才漂：静置就漂，多为校准数据过期或模块朝向错误；"
            "推油门才明显漂移，多为电源线与电机的磁场干扰。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "cause_compass_interference",
        "node_key": "troubleshoot/compass/interference",
        "title": "原因：罗盘靠近电源线或电机",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "磁罗盘测的是地磁，大电流导线和电机磁钢都会带来持续偏置。\n\n"
            "表现是通电后航向缓慢漂移，推油门时变化更明显——这是干扰的典型特征。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "action_compass_raise",
        "node_key": "troubleshoot/compass/raise",
        "title": "处置：抬高罗盘并重新校准",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "1. 把罗盘移到远离电源线与电机的位置，必要时用支架抬高；\n"
            "2. 在空旷处重新做罗盘校准，避免身边有金属与磁体；\n"
            "3. 通电推油门观察航向是否仍漂移，必要时再加大间距。\n\n"
            "## 验证\n"
            "校准后静置 1 分钟，再缓慢把油门推到 50%，观察航向角变化。\n\n"
            "成功判据：静置时航向漂移小于 2°/分钟，推油门时航向波动小于 5°，"
            "地面站不再报罗盘不一致。若推油门仍明显漂移，干扰源还在，继续拉开与电源线的距离。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "symptom_battery_sag",
        "node_key": "troubleshoot/battery/voltage-sag",
        "title": "现象：悬停电压快速掉到底",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "现象描述：满电起飞后电压迅速下探到告警线，落地后又回升明显。\n\n"
            "这种“带载掉压、静置回升”是内阻偏大的典型表现，先确认电池老化与容量参数。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "cause_battery_aging",
        "node_key": "troubleshoot/battery/aging",
        "title": "原因：电芯老化导致内阻升高",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "锂电循环次数多了内阻会上升，大电流下压降明显，续航与动力同时变差。\n\n"
            "鼓包、单片电压差异大、充电发热明显，都是该退役的信号。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "action_battery_replace",
        "node_key": "troubleshoot/battery/replace",
        "title": "处置：更换电池并核对容量设置",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "1. 换一块状态良好的电池复测掉压情况；\n"
            "2. 核对飞控里的电池容量与单片节数设置；\n"
            "3. 检查电源线接头与分电板焊点，虚焊也会造成大电流压降。\n\n"
            "## 验证\n"
            "换电后悬停 1 分钟，对比新旧电池在相同负载下的电压曲线。\n\n"
            "成功判据：悬停时单片电压不低于 3.5V，落地静置后回升幅度小于 0.2V/片。"
            "若新电池仍然快速掉压，检查分电板焊点与电源线接头是否存在虚焊。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "symptom_fc_no_boot",
        "node_key": "troubleshoot/fc/no-boot",
        "title": "现象：上电后飞控无心跳无法解锁",
        "category": "CODE",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "现象描述：上电后地面站收不到心跳，或能连上但解锁被拒绝且提示检查未通过。\n\n"
            "先分清是**根本没启动**（无心跳、灯不亮）还是**启动但拒绝解锁**（有提示）。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "cause_fc_calibration",
        "node_key": "troubleshoot/fc/calibration-missing",
        "title": "原因：传感器校准缺失或未完成",
        "category": "CODE",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "飞控在解锁前会检查传感器校准、遥控器校准与安全检查项。\n\n"
            "刷固件或恢复参数后，这些检查项会回到未完成状态，"
            "表现就是能连上但一直无法解锁。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "action_fc_recalibrate",
        "node_key": "troubleshoot/fc/recalibrate",
        "title": "处置：按地面站提示重新校准",
        "category": "CODE",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "1. 在地面站逐项完成加速度计、罗盘、遥控器校准；\n"
            "2. 按解锁检查提示逐条排除，不要跳过告警；\n"
            "3. 校准后重启飞控，确认心跳与解锁状态恢复正常。\n\n"
            "## 验证\n"
            "重启飞控后重新连接，查看心跳与解锁检查列表。\n\n"
            "成功判据：心跳持续出现、全部检查项显示通过，可以正常解锁。"
            "若某项始终不通过，按该项提示单独处理，不要通过关闭检查绕过。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "symptom_link_drop",
        "node_key": "troubleshoot/link/frequent-drop",
        "title": "现象：数传频繁掉线",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "现象描述：地面站与飞控的连接反复断开重连，遥测曲线出现断点。\n\n"
            "先确认是链路问题还是地面端软件问题：换一根数据线、换 USB 口往往能快速排除后者。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "cause_link_signal",
        "node_key": "troubleshoot/link/weak-signal",
        "title": "原因：信号弱或天线被遮挡",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "数传天线应尽量朝下、避开碳板与电池遮挡；天线贴机身时距离一远就掉线。\n\n"
            "蜂窝数传还要看当地信号覆盖与套餐限速。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    {
        "id": "action_link_position",
        "node_key": "troubleshoot/link/adjust-antenna",
        "title": "处置：调整天线位置并核对频段",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "1. 把数传天线移出机身遮挡区，保持竖直；\n"
            "2. 核对两端波特率与频段配置是否一致；\n"
            "3. 到开阔处复测丢包率，仍掉线再考虑更换模块。\n\n"
            "## 验证\n"
            "在开阔场地做距离测试，记录地面站的丢包率与信号强度。\n\n"
            "成功判据：视距 300 米内丢包率低于 1%，遥测曲线连续无断点。"
            "若近距离正常、远处开始掉线，属于链路预算不足，考虑提高天线增益或改用蜂窝链路。"
        ),
        "video_url": None,
        "source_url": None,
        "quizzes": [],
        "interview_questions": [],
    },
    # ---------- PX4 基础概念（对齐官方 Basic Concepts） ----------
    {
        "id": "platform_01",
        "node_key": "concept/vehicle-types",
        "title": "机型分类",
        "category": "HARDWARE",
        "difficulty": 1,
        "model_anchor": None,
        "content_markdown": (
            "PX4 支持多种载具：多旋翼、直升机、固定翼、VTOL、地面车、水面船与水下航行器等。\n\n"
            "**多旋翼**能精准悬停与垂直起降，适合航拍、巡检与短程任务；"
            "**固定翼**续航长、覆盖广，适合测绘与巡线；**VTOL** 兼顾两者但结构更复杂；"
            "直升机效率高，但机械复杂、操作难度大。\n\n"
            "选型先看任务：需要悬停定点选多旋翼；长航时大范围选固定翼或 VTOL；"
            "室内或无 GNSS 环境要考虑光流与视觉定位。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/zh/getting_started/px4_basic_concepts.html#drone-types",
        "quizzes": [
            {
                "id": "q_401",
                "question": "长航时、大范围测绘任务最适合选哪种机型？",
                "options": ["多旋翼", "固定翼", "VTOL", "直升机"],
                "answer_index": 1,
                "explanation": "固定翼续航长、覆盖广，适合测绘与巡线；多旋翼更适合短程悬停任务。",
            },
            {
                "id": "q_402",
                "question": "需要精准悬停与垂直起降的航拍任务应优先选？",
                "options": ["多旋翼", "固定翼", "水面船", "水下航行器"],
                "answer_index": 0,
                "explanation": "多旋翼能精准悬停与垂直起降，是航拍与巡检的常见选择。",
            },
            {
                "id": "q_403",
                "question": "室内或无 GNSS 环境下，主要依靠什么辅助定位？",
                "options": ["气压计", "磁力计", "RTK", "光流与视觉定位"],
                "answer_index": 3,
                "explanation": "没有卫星定位时，光流与视觉定位可以辅助估计位置与速度。",
            },
        ],
        "interview_questions": [],
    },
    {
        "id": "gcs_01",
        "node_key": "concept/gcs",
        "title": "地面站 QGC",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "地面站（GCS）是运行在地面电脑或平板上的监控与操作软件，"
            "通过数传电台或 4G 链路与机体建立双向 MAVLink 连接。\n\n"
            "常用 **QGroundControl（QGC）**：查看实时姿态、位置、电压与链路质量，"
            "规划并上传航线，设置电子围栏，修改参数、校准传感器、烧录固件。"
            "Auterion Mission Control（AMC）更偏飞行操作而不是机体配置。\n\n"
            "使用要点：数传的频段与波特率必须两端一致；起飞前先确认心跳包与链路质量；"
            "刷固件或改参数前先导出备份，避免把调试中的配置带上天。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/zh/getting_started/px4_basic_concepts.html#ground-control-stations",
        "quizzes": [
            {
                "id": "q_404",
                "question": "地面站与机体之间常用的通信协议是？",
                "options": ["HTTP", "FTP", "MAVLink", "CANopen"],
                "answer_index": 2,
                "explanation": "地面站通过数传或 4G 链路与机体建立双向 MAVLink 连接。",
            },
            {
                "id": "q_405",
                "question": "使用数传链路时，两端必须保持一致的是？",
                "options": ["机型与桨径", "频段与波特率", "电池电压", "云台型号"],
                "answer_index": 1,
                "explanation": "数传的频段与波特率必须两端一致，否则无法建立稳定链路。",
            },
            {
                "id": "q_406",
                "question": "刷固件或修改参数前的正确做法是？",
                "options": ["直接刷写", "在空中修改", "先导出备份", "关闭心跳包"],
                "answer_index": 2,
                "explanation": "先导出备份，避免把调试中的配置带上天，出问题时也能快速恢复。",
            },
        ],
        "interview_questions": [],
    },
    {
        "id": "imu_01",
        "node_key": "hardware/sensor-set",
        "title": "机载传感器最小集",
        "category": "HARDWARE",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "飞控靠传感器确定机体状态：姿态、角速率、航向、高度、速度与电量，"
            "这些状态是稳定飞行与自主控制的前提。\n\n"
            "**最小配置**（Pixhawk 系列已板载）：陀螺仪、加速度计、磁力计（罗盘）与气压计。"
            "**建议外置**：GNSS/罗盘模块用于自动模式，外置罗盘远离电源与电调后航向更稳；"
            "空速管对固定翼与 VTOL 几乎是必需；测距雷达让降落更平顺并支持地形跟随；"
            "光流传感器可在无 GNSS 环境辅助定位。\n\n"
            "装机注意：磁力计远离电机相线、电源线与图传天线；"
            "装好后必须做传感器校准，并检查内外罗盘一致性，偏差过大先排查干扰再起飞。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/zh/getting_started/px4_basic_concepts.html#sensors",
        "quizzes": [
            {
                "id": "q_407",
                "question": "Pixhawk 系列板载的最小传感器组合包含？",
                "options": ["陀螺仪、加速度计、磁力计、气压计", "只有 GPS", "只有空速管", "只有测距雷达"],
                "answer_index": 0,
                "explanation": "陀螺仪、加速度计、磁力计与气压计是确定姿态、航向与高度的最小配置。",
            },
            {
                "id": "q_408",
                "question": "对固定翼与 VTOL 几乎必需的传感器是？",
                "options": ["光流传感器", "空速管", "测距雷达", "图传模块"],
                "answer_index": 1,
                "explanation": "固定翼与 VTOL 依赖空速判断失速边界，空速管几乎是必需件。",
            },
            {
                "id": "q_409",
                "question": "外置罗盘安装时应远离？",
                "options": ["机头", "地面", "电机相线与电源线", "遥控器"],
                "answer_index": 2,
                "explanation": "磁力计靠近电机相线、电源线与图传天线会受到干扰，导致航向漂移。",
            },
        ],
        "interview_questions": [],
    },
    {
        "id": "safety_01",
        "node_key": "hardware/safety-switch",
        "title": "安全开关 / 蜂鸣器 / LED",
        "category": "HARDWARE",
        "difficulty": 1,
        "model_anchor": None,
        "content_markdown": (
            "很多整机带**安全开关**，必须先按下才允许解锁；解锁后电机上电、桨可能转动。"
            "它通常与蜂鸣器、UI LED 一起集成在 GPS 模块上，接 Pixhawk 的 `GPS1` 口。\n\n"
            "蜂鸣器用不同音调提示上电自检、解锁成功、低电量与 failsafe；"
            "UI LED 用颜色和闪烁表示当前是否可飞。带 SD 卡缺失时，"
            "PX4 会在启动时播放两遍格式失败提示音。\n\n"
            "参数：`COM_SAFETY_MODE` 控制安全开关是否启用，`CBRK_BUZZER` 可关闭提示音。"
            "安全开关属于可选件；更稳妥的习惯是任何时候都不要靠近已经上电的机体。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/zh/getting_started/px4_basic_concepts.html#safety-switch",
        "quizzes": [
            {
                "id": "q_410",
                "question": "安全开关的主要作用是？",
                "options": ["控制自动返航", "未按下就不允许解锁", "关闭 GPS", "限制飞行高度"],
                "answer_index": 1,
                "explanation": "安全开关必须先按下才允许解锁，避免误触油门让电机上电。",
            },
            {
                "id": "q_411",
                "question": "安全开关、蜂鸣器与 UI LED 通常集成在哪个模块？",
                "options": ["GPS 模块", "电调", "电池", "图传"],
                "answer_index": 0,
                "explanation": "它们通常集成在 GPS 模块上，并接到飞控的 GPS1 口。",
            },
            {
                "id": "q_412",
                "question": "关闭蜂鸣器提示音应调整哪个参数？",
                "options": ["COM_SAFETY_MODE", "SERIAL2_PROTOCOL", "CBRK_BUZZER", "BAT_LOW_ACT"],
                "answer_index": 2,
                "explanation": "CBRK_BUZZER 用于关闭提示音；COM_SAFETY_MODE 控制安全开关是否启用。",
            },
        ],
        "interview_questions": [],
    },
    {
        "id": "payload_01",
        "node_key": "hardware/payload",
        "title": "载荷与相机",
        "category": "HARDWARE",
        "difficulty": 1,
        "model_anchor": None,
        "content_markdown": (
            "载荷是机体为完成任务携带的设备：测绘相机、巡检传感器、投放货物、喊话器、探照灯等。\n\n"
            "载荷一般接在飞控的 `MAIN` / `AUX` 输出口（PWM 或 DroneCAN），"
            "可在航线任务中自动触发，也可由遥控器通道、摇杆或地面站用 MAVLink 指令手动触发。\n\n"
            "装机要点：先核对载荷的工作电压与电流，大功率设备单独 BEC 供电，避免拖垮飞控；"
            "载荷天线与云台要远离 GPS/罗盘；起飞前在地面完成触发与云台动作测试。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/zh/getting_started/px4_basic_concepts.html#payloads",
        "quizzes": [
            {
                "id": "q_413",
                "question": "大功率载荷的供电方式应该是？",
                "options": ["直接接飞控 5V", "单独 BEC 供电", "接 USB 口", "不用供电"],
                "answer_index": 1,
                "explanation": "大功率设备应单独用 BEC 供电，避免把飞控电源拖垮。",
            },
            {
                "id": "q_414",
                "question": "载荷通常接在飞控的哪些接口？",
                "options": ["TELEM 串口", "USB 口", "MAIN / AUX 输出口", "SD 卡槽"],
                "answer_index": 2,
                "explanation": "载荷一般接 MAIN / AUX 输出口，用 PWM 或 DroneCAN 控制。",
            },
            {
                "id": "q_415",
                "question": "安装载荷天线与云台时应远离？",
                "options": ["GPS / 罗盘", "机臂", "起落架", "脚架螺丝"],
                "answer_index": 0,
                "explanation": "载荷天线与云台靠近 GPS/罗盘会造成干扰，影响定位与航向。",
            },
        ],
        "interview_questions": [],
    },
    {
        "id": "arming_01",
        "node_key": "concept/arming",
        "title": "解锁与加锁",
        "category": "PROTOCOL",
        "difficulty": 1,
        "model_anchor": None,
        "content_markdown": (
            "**解锁（Arm）**让电机上电、桨可以转动；**加锁（Disarm）**切断动力。\n\n"
            "解锁前 PX4 会做预检：传感器校准、EKF 收敛、定位质量、电池电压、遥控器与 failsafe 配置、"
            "安全开关状态等。任一项不满足都会拒绝解锁，并在 QGC 给出具体原因。\n\n"
            "解锁方式：遥控器油门低位加解锁摇杆组合，或在地面站点击解锁。"
            "安全习惯：地面测试先拆桨；解锁后确认电机转向与怠速；落地后先加锁再靠近机体。"
            "空中加锁会直接停桨，等同于坠机。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/zh/getting_started/px4_basic_concepts.html#arming-and-disarming",
        "quizzes": [
            {
                "id": "q_416",
                "question": "下列哪一项不属于 PX4 解锁前的预检内容？",
                "options": ["传感器校准", "EKF 收敛", "云台型号", "电池电压"],
                "answer_index": 2,
                "explanation": "预检关注传感器、EKF、定位、电池、遥控与 failsafe 等飞行安全项。",
            },
            {
                "id": "q_417",
                "question": "在空中执行加锁（Disarm）会导致什么？",
                "options": ["自动返航", "直接停桨，等同于坠机", "进入定高模式", "缓慢降落"],
                "answer_index": 1,
                "explanation": "空中加锁会切断动力直接停桨，等同于坠机，只能在落地后加锁。",
            },
            {
                "id": "q_418",
                "question": "地面测试解锁流程时最稳妥的安全习惯是？",
                "options": ["先拆桨", "带桨测试", "靠近机体观察", "关闭遥控器"],
                "answer_index": 0,
                "explanation": "地面测试先拆桨，避免误触油门时桨叶伤人。",
            },
        ],
        "interview_questions": [],
    },
    {
        "id": "mode_01",
        "node_key": "concept/flight-modes",
        "title": "飞行模式",
        "category": "PROTOCOL",
        "difficulty": 2,
        "model_anchor": None,
        "content_markdown": (
            "飞行模式决定飞控如何使用传感器与遥控输入。常用模式：\n\n"
            "- **Stabilized / Manual**：只稳定姿态，摇杆直接控制角度，适合调试与手动飞行。\n"
            "- **Altitude**：稳住高度，摇杆控制水平速度与航向，不需要 GPS。\n"
            "- **Position**：GPS 辅助定点，松杆自动刹车悬停。\n"
            "- **Mission**：按上传的航线自动飞行。\n"
            "- **Return**：自动爬升、返航并降落。\n"
            "- **Land**：原地自动降落。\n"
            "- **Offboard**：由机载计算机或地面站以 MAVLink 指令控制。\n\n"
            "模式通常由遥控器通道切换，也可在地面站切换；"
            "切换前先确认该模式对定位与传感器的要求，例如 Position / Mission 需要良好 GPS。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/zh/flight_modes/",
        "quizzes": [
            {
                "id": "q_419",
                "question": "下列哪个模式不需要 GPS 就能稳定高度？",
                "options": ["Position", "Mission", "Altitude", "Return"],
                "answer_index": 2,
                "explanation": "Altitude 只稳住高度，不依赖 GPS；Position、Mission 与 Return 需要定位。",
            },
            {
                "id": "q_420",
                "question": "松开摇杆后自动刹车并悬停的模式是？",
                "options": ["Position", "Stabilized", "Manual", "Land"],
                "answer_index": 0,
                "explanation": "Position 模式由 GPS 辅助定点，松杆会自动刹车悬停。",
            },
            {
                "id": "q_421",
                "question": "切换 Position / Mission 模式前应重点确认？",
                "options": ["云台型号", "GPS 定位质量", "图传分辨率", "电池品牌"],
                "answer_index": 1,
                "explanation": "这两个模式依赖良好定位，GPS 未收敛或质量差时不要切换。",
            },
        ],
        "interview_questions": [],
    },
    {
        "id": "failsafe_01",
        "node_key": "concept/failsafe",
        "title": "失控保护（Failsafe）",
        "category": "PROTOCOL",
        "difficulty": 3,
        "model_anchor": None,
        "content_markdown": (
            "失控保护在链路或电量异常时自动接管，避免机体失控。"
            "常见触发源：遥控信号丢失、数传链路丢失、电池电压或电量过低、飞出电子围栏、"
            "Offboard 指令中断。\n\n"
            "处置动作可配置为继续任务、悬停、返航（RTL）或原地降落。"
            "相关参数：`COM_RC_LOSS_T`（遥控丢失判定时间）、`COM_DL_LOSS_T`（数传丢失判定）、"
            "`COM_LOW_BAT_ACT` / `COM_LOW_BAT_FAIL`（低电动作）、`NAV_DLL_ACT`（数传丢失动作）。\n\n"
            "验证方法：拆桨、解锁后在安全场地关闭遥控器，确认地面站按预期进入 failsafe。"
            "每次改完参数都要复测，不要只在纸面上配置。"
        ),
        "video_url": None,
        "source_url": "https://docs.px4.io/main/zh/config/safety.html",
        "quizzes": [
            {
                "id": "q_422",
                "question": "遥控信号丢失的判定时间由哪个参数控制？",
                "options": ["COM_DL_LOSS_T", "COM_RC_LOSS_T", "NAV_DLL_ACT", "COM_LOW_BAT_ACT"],
                "answer_index": 1,
                "explanation": "COM_RC_LOSS_T 是遥控丢失判定时间，COM_DL_LOSS_T 对应数传链路。",
            },
            {
                "id": "q_423",
                "question": "下列哪一项不是常见的失控保护触发源？",
                "options": ["遥控信号丢失", "电池电压过低", "飞出电子围栏", "云台未校准"],
                "answer_index": 3,
                "explanation": "失控保护关注链路、电量、围栏与外部控制中断，云台校准不属于触发源。",
            },
            {
                "id": "q_424",
                "question": "验证失控保护的正确做法是？",
                "options": ["拆桨、解锁后关闭遥控器观察动作", "带桨飞行中关闭遥控器", "只看参数不实测", "拔掉 GPS"],
                "answer_index": 0,
                "explanation": "拆桨解锁后在安全场地关闭遥控器，确认按预期进入 failsafe。",
            },
        ],
        "interview_questions": [],
    },
]

SEED_NODES.extend(_tutorial_nodes())


def _shared_nodes() -> list[dict]:
    """读取共享知识 JSON 生成节点；单个文件缺失时跳过，不影响其余种子数据"""
    nodes: list[dict] = []
    for path in SHARED_KNOWLEDGE_JSON:
        if path.exists():
            nodes.extend(json.loads(path.read_text(encoding="utf-8")))
    return [
        {
            "id": node["id"],
            "node_key": node["nodeKey"],
            "title": node["title"],
            "category": node["category"],
            "difficulty": node.get("difficulty", 2),
            "model_anchor": None,
            "content_markdown": node["content"],
            "video_url": None,
            "source_url": node.get("sourceUrl"),
            "quizzes": [
                {
                    "id": quiz["id"],
                    "question": quiz["question"],
                    "options": quiz["options"],
                    "answer_index": quiz["answerIndex"],
                    "explanation": quiz["explanation"],
                }
                for quiz in node.get("quizzes") or []
            ],
            "interview_questions": [],
        }
        for node in nodes
    ]


SEED_NODES.extend(_shared_nodes())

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
    # 图传画面差
    {"id": "lk_vtx_1", "from_id": "symptom_vtx_snow", "to_id": "cause_vtx_antenna",
     "relation": "SYMPTOM_CAUSE"},
    {"id": "lk_vtx_2", "from_id": "symptom_vtx_snow", "to_id": "cause_vtx_channel",
     "relation": "SYMPTOM_CAUSE"},
    {"id": "lk_vtx_3", "from_id": "cause_vtx_antenna", "to_id": "action_vtx_antenna",
     "relation": "CAUSE_ACTION"},
    {"id": "lk_vtx_4", "from_id": "cause_vtx_channel", "to_id": "action_vtx_channel",
     "relation": "CAUSE_ACTION"},
    # 罗盘不一致
    {"id": "lk_compass_1", "from_id": "symptom_compass_mismatch",
     "to_id": "cause_compass_interference", "relation": "SYMPTOM_CAUSE"},
    {"id": "lk_compass_2", "from_id": "cause_compass_interference",
     "to_id": "action_compass_raise", "relation": "CAUSE_ACTION"},
    # 电池掉压
    {"id": "lk_battery_1", "from_id": "symptom_battery_sag", "to_id": "cause_battery_aging",
     "relation": "SYMPTOM_CAUSE"},
    {"id": "lk_battery_2", "from_id": "cause_battery_aging", "to_id": "action_battery_replace",
     "relation": "CAUSE_ACTION"},
    # 飞控无法解锁
    {"id": "lk_fc_1", "from_id": "symptom_fc_no_boot", "to_id": "cause_fc_calibration",
     "relation": "SYMPTOM_CAUSE"},
    {"id": "lk_fc_2", "from_id": "cause_fc_calibration", "to_id": "action_fc_recalibrate",
     "relation": "CAUSE_ACTION"},
    # 数传掉线
    {"id": "lk_link_1", "from_id": "symptom_link_drop", "to_id": "cause_link_signal",
     "relation": "SYMPTOM_CAUSE"},
    {"id": "lk_link_2", "from_id": "cause_link_signal", "to_id": "action_link_position",
     "relation": "CAUSE_ACTION"},
    # 原理知识点 ↔ 排查链：只做「相关」，不改变现象/原因/处置的角色
    {"id": "lk_ref_serial_1", "from_id": "serial_01", "to_id": "cause_serial_not_crossed",
     "relation": "RELATED"},
    {"id": "lk_ref_serial_2", "from_id": "serial_01", "to_id": "cause_serial_baud",
     "relation": "RELATED"},
    {"id": "lk_ref_gps_1", "from_id": "gps_01", "to_id": "cause_gps_antenna_blocked",
     "relation": "RELATED"},
    {"id": "lk_ref_motor_1", "from_id": "motor_01", "to_id": "cause_motor_kv_prop",
     "relation": "RELATED"},
    {"id": "lk_ref_fc_1", "from_id": "fc_01", "to_id": "cause_fc_calibration",
     "relation": "RELATED"},
    {"id": "lk_ref_px4_1", "from_id": "px4_01", "to_id": "cause_fc_calibration",
     "relation": "RELATED"},
    {"id": "lk_ref_link_1", "from_id": "link_01", "to_id": "cause_link_signal",
     "relation": "RELATED"},
]


# 方案广场 / 方案对决 / 事故复盘库的首屏示例内容。
# 统一挂在官方教研账号下，id 固定，重复执行 seed 不会重复插入。
OFFICIAL_USER_ID = "u_official"

SEED_SHOWCASE_POSTS: list[dict] = [
    {
        "id": "sp_builtin_inspection",
        "title": "PX4 室内巡检机：4S 动力 + 光流定位的稳定配置",
        "summary": "面向走廊与设备间的低速巡检，重点解决无 GPS 环境下的定高与定点漂移。",
        "category": "HARDWARE",
        "tags": ["巡检", "PX4", "光流", "室内"],
        "content": (
            "整机 650mm 轴距，2216 920KV 电机配 1045 桨，4S 5200mAh 电池，悬停电流约 14A。\n\n"
            "定位链路：PMW3901 光流 + TFmini-S 激光测距，EKF2 中把光流与测距设为水平/高度主源，"
            "GPS 只作为辅助观测。室内地面纹理不足时，光流会持续报 quality 低，需要在起降点铺防滑纹理垫。\n\n"
            "参数上把 MPC_XY_VEL_MAX 限制到 1.0 m/s，MPC_Z_VEL_MAX_UP 限制到 0.8 m/s，"
            "并把 RTL 改成 Land，避免失控时向外飞。"
        ),
    },
    {
        "id": "sp_builtin_endurance",
        "title": "长航时测绘固定翼：降低巡航电流的三个改动",
        "summary": "把巡航时间从 38 分钟拉到 52 分钟，改动集中在桨效、巡航速度与重心。",
        "category": "GENERAL",
        "tags": ["固定翼", "续航", "测绘", "ArduPilot"],
        "content": (
            "第一是换桨：原 9x6 桨在 15 m/s 巡航时电流 9.8A，换 10x5 后降到 8.1A，"
            "爬升率略降但对测绘航线没有影响。\n\n"
            "第二是把巡航速度从 18 m/s 压到 14 m/s，处在升阻比最佳区间，"
            "航线覆盖率下降约 12%，但单架次有效航时明显增加。\n\n"
            "第三是重心前移 8mm，配合升降舵配平量减小，平飞时舵面阻力下降。"
            "改动后一定要重新做失速测试，并在日志里确认电流与姿态没有异常抖动。"
        ),
    },
    {
        "id": "sp_builtin_tuning",
        "title": "抗风调参：姿态环先降 P 还是先加 D？",
        "summary": "用同一段 5 级风日志对比两种调参顺序，给出可复现的判据。",
        "category": "CODE",
        "tags": ["调参", "抗风", "PID", "日志"],
        "content": (
            "先看角速度环的跟踪误差：如果误差的主频集中在 3-5Hz，优先加 D 提升阻尼；"
            "如果误差表现为低频大幅摆动，先降 P 并检查姿态估计是否被振动污染。\n\n"
            "这段日志里横滚角速度在阵风到来时出现 6Hz 振荡，先把 MC_ROLLRATE_D 从 0.003 提到 0.0045，"
            "振荡幅度下降 40%，再把 P 从 0.15 降到 0.12，相位滞后改善。\n\n"
            "每次只改一个参数，保存改动前后的同航线日志做对比，避免把风的变化当成参数效果。"
        ),
    },
    {
        "id": "sp_builtin_payload",
        "title": "挂载云台后的重心与减震：一次完整的配平记录",
        "summary": "把 380g 云台挂到机腹后，重新配平并调整减震球硬度，消除画面果冻。",
        "category": "HARDWARE",
        "tags": ["云台", "配平", "减震", "航拍"],
        "content": (
            "云台前移会让重心偏离几何中心 22mm，用电池后移 18mm 抵消，"
            "四角称重误差控制在 20g 以内。\n\n"
            "原减震球硬度偏高，画面在 120Hz 附近出现果冻；换成更软的硅胶球后，"
            "配合飞控减震板，果冻基本消失。\n\n"
            "最后把 IMU 振动频谱导出来确认：三轴加速度峰值从 0.9g 降到 0.35g，"
            "FFT 主峰不再落在 100-150Hz 区间。"
        ),
    },
]

SEED_ARENAS: list[dict] = [
    {
        "id": "ar_builtin_battery",
        "title": "巡检机动力方案：6S 高压低电流 vs 4S 大容量",
        "description": "同一架 650mm 巡检机，两种电池与动力组合，你更倾向哪一种？",
        "category": "HARDWARE",
        "option_a_title": "6S 5000mAh",
        "option_a_detail": "电流更低、线损小，电机与电调温升低，但电池与电调成本更高。",
        "option_b_title": "4S 8000mAh",
        "option_b_detail": "容量大、采购方便，悬停时间接近，但大电流下压降与发热更明显。",
        "vote_a": 18,
        "vote_b": 11,
    },
    {
        "id": "ar_builtin_height",
        "title": "室内定高：激光测距 vs 气压计融合",
        "description": "地面平整、需要贴地飞行的场景，定高方案怎么选？",
        "category": "CODE",
        "option_a_title": "激光测距为主",
        "option_a_detail": "近地面精度高、响应快，但遇到玻璃、地毯等反射面容易跳变。",
        "option_b_title": "气压计融合",
        "option_b_detail": "不受地面材质影响，但受气流与温度漂移影响，近地面绝对精度较差。",
        "vote_a": 21,
        "vote_b": 7,
    },
    {
        "id": "ar_builtin_log",
        "title": "日志复盘入口：PlotJuggler vs Flight Review",
        "description": "排查一次姿态振荡，你更愿意从哪个工具开始？",
        "category": "CODE",
        "option_a_title": "PlotJuggler",
        "option_a_detail": "多通道自由叠加、实时拖拽，适合快速定位时序关系与频谱。",
        "option_b_title": "Flight Review",
        "option_b_detail": "自动体检与振动分析开箱即用，适合先看结论再深入曲线。",
        "vote_a": 9,
        "vote_b": 16,
    },
]

SEED_CRASHES: list[dict] = [
    {
        "id": "crash_builtin_attitude",
        "title": "起飞 8 秒横滚失控，机臂断裂",
        "aircraft": "F450 训练机",
        "cause_tag": "ATTITUDE",
        "damage_level": 3,
        "loss_amount": 860,
        "description": (
            "更换新桨后未重新做电机转向检查，起飞后横滚角迅速增大，"
            "打杆无法修正，最终侧翻撞地，两根机臂断裂、一支桨报废。"
        ),
        "lesson": "换桨、换电机后必须做电机顺序与转向检查，并在低高度悬停确认姿态响应方向。",
        "log_name": "2026-10-18_f450_roll.jsonl",
        "log_ref": "review/f450-roll",
    },
    {
        "id": "crash_builtin_nav",
        "title": "GPS 未锁定强行起飞，返航撞树",
        "aircraft": "450 测绘机",
        "cause_tag": "NAVIGATION",
        "damage_level": 2,
        "loss_amount": 320,
        "description": (
            "等待时间不足，GPS 星数只有 6 颗就起飞，返航点记录漂移。"
            "触发自动返航后航向偏差约 30 米，撞上路旁树木后坠落。"
        ),
        "lesson": "室外起飞前确认星数、HDOP 与 EKF 状态；返航高度要高于航线周边最高障碍物。",
        "log_name": "2026-09-30_nav_return.jsonl",
        "log_ref": "review/nav-return",
    },
    {
        "id": "crash_builtin_power",
        "title": "电池鼓包未更换，爬升中掉压迫降",
        "aircraft": "650mm 巡检机",
        "cause_tag": "POWER",
        "damage_level": 1,
        "loss_amount": 180,
        "description": (
            "循环 180 次以上的电池已出现轻微鼓包，满油爬升时单体电压从 4.1V 掉到 3.4V，"
            "触发低压保护自动降落，落地时脚架轻微变形。"
        ),
        "lesson": "建立电池循环与内阻台账，鼓包或压降异常立即退役，不再用于高负载任务。",
        "log_name": "2026-11-02_power_sag.jsonl",
        "log_ref": "review/power-sag",
    },
]


def _seed_showcase(db) -> int:
    """写入官方示例内容；按固定 id 判重，重复执行不会产生副本。"""
    official = db.get(User, OFFICIAL_USER_ID)
    if official is None:
        official = User(id=OFFICIAL_USER_ID, username="DFSILS 教研组", role="LEARNER")
        db.add(official)
        db.flush()

    created = 0
    for spec in SEED_SHOWCASE_POSTS:
        if db.get(ShowcasePost, spec["id"]) is None:
            db.add(ShowcasePost(author_id=official.id, status="PUBLISHED", **spec))
            created += 1
    for spec in SEED_ARENAS:
        if db.get(ArenaMatch, spec["id"]) is None:
            db.add(ArenaMatch(status="OPEN", **spec))
            created += 1
    for spec in SEED_CRASHES:
        if db.get(CrashRecord, spec["id"]) is None:
            db.add(CrashRecord(author_id=official.id, status="PUBLISHED", **spec))
            created += 1
    return created


def _content_hash(text: str) -> str:
    return hashlib.sha1(text.encode("utf-8")).hexdigest()


def main() -> None:
    Base.metadata.create_all(bind=engine)
    created = updated = linked = 0

    with SessionLocal() as db:
        for spec in SEED_NODES:
            node = db.scalar(select(KnowledgeNode).where(KnowledgeNode.node_key == spec["node_key"]))
            digest = _content_hash(spec["content_markdown"])

            if node:
                # 内容以 seed 为准：正文、来源、难度同步更新；没有变化就不写库
                changed = False
                if node.content_markdown != spec["content_markdown"]:
                    node.content_markdown = spec["content_markdown"]
                    node.content_hash = digest
                    changed = True
                for field in ("source_url", "difficulty", "title"):
                    if getattr(node, field) != spec[field]:
                        setattr(node, field, spec[field])
                        changed = True

                # 题目按 id 补齐：已有题更新评分要素，新题直接插入
                for quiz in spec["quizzes"]:
                    if db.get(Quiz, quiz["id"]) is None:
                        db.add(Quiz(node_id=node.id, **quiz))
                        changed = True
                for question in spec["interview_questions"]:
                    existing = db.get(InterviewQuestion, question["id"])
                    if existing is None:
                        db.add(InterviewQuestion(node_id=node.id, **question))
                        changed = True
                        continue
                    existing.dimension = question["dimension"]
                    existing.rubric_keywords = question["rubric_keywords"]
                    existing.follow_up_seeds = question["follow_up_seeds"]

                if changed:
                    updated += 1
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
                content_hash=digest,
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

        # 方案广场 / 对决 / 事故复盘库的内置示例内容
        showcase_created = _seed_showcase(db)

        db.commit()

    print(
        f"seed finished: created={created}, updated={updated}, links={linked}, "
        f"showcase={showcase_created}"
    )


if __name__ == "__main__":
    main()
