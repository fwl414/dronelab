"""AeroMind 学习安排计划：10 周路线、逐日安排与资料清单。

计划内容是静态文案，放在代码里随版本演进，不落库；
只有「哪些任务已完成」按用户存库（见 StudyPlanProgress）。

任务 id 约定：
- `w{周}-goal-{序号}`   每周目标
- `w{周}-practice-{序号}` 每周实践
- `w{周}-accept-{序号}` 每周验收
- `day-{序号}`          第一周逐日安排
- `basic-{序号}`        穿插补齐的基础项
"""

from __future__ import annotations

from dataclasses import dataclass

PLAN_TITLE = "AeroMind 学习安排计划"
PLAN_SUBTITLE = "从“能把 AeroMind 跑起来”，逐步走到“能解释为什么运行、在哪里失败、如何验证改动”。"
PLAN_TOTAL_WEEKS = 10
XP_PER_TASK = 2


@dataclass(frozen=True)
class PlanWeek:
    week: int
    title: str
    goals: tuple[str, ...]
    practices: tuple[str, ...]
    acceptances: tuple[str, ...]
    deliverable: str
    note: str | None = None

    def tasks(self) -> list[dict]:
        items: list[dict] = []
        for index, text in enumerate(self.goals, start=1):
            items.append(
                {
                    "id": f"w{self.week}-goal-{index}",
                    "kind": "GOAL",
                    "text": text,
                }
            )
        for index, text in enumerate(self.practices, start=1):
            items.append(
                {
                    "id": f"w{self.week}-practice-{index}",
                    "kind": "PRACTICE",
                    "text": text,
                }
            )
        for index, text in enumerate(self.acceptances, start=1):
            items.append(
                {
                    "id": f"w{self.week}-accept-{index}",
                    "kind": "ACCEPTANCE",
                    "text": text,
                }
            )
        return items


PLAN_WEEKS: tuple[PlanWeek, ...] = (
    PlanWeek(
        week=1,
        title="系统全景——先知道每一层在做什么",
        goals=(
            "认识网页、任务规划、任务编译、执行器、ROS2、PX4、传感器七个盒子",
            "区分飞控、机载计算、地面站、Agent 的职责",
        ),
        practices=(
            "画一页系统图，用箭头区分命令方向与反馈方向",
            "从已有任务中追踪一条指令，标出输入、DSL、确认、命令、状态、完成证据",
        ),
        acceptances=(
            "脱稿口述一条指令如何执行，以及失败后从哪里看到证据",
            "能解释“生成正确、送达、到位”为什么需要分别检查",
        ),
        deliverable="一页系统图、一次口述记录、未弄懂的问题清单",
    ),
    PlanWeek(
        week=2,
        title="Python 与工程——读懂数据和小段代码",
        goals=(
            "掌握函数、列表、字典、JSON、异常和日志的基础用法",
            "先会读 async / await，认识等待、超时和异常传播；暂不追求复杂并发",
        ),
        practices=(
            "离线读取一份任务记录，提取动作名称、耗时、结果与失败原因",
            "观察一次 Git diff，说明代码、配置和测试分别改了什么",
        ),
        acceptances=(
            "能解释脚本的输入、处理过程、输出；遇到缺字段或损坏记录能记录错误",
            "保留输入样例、运行命令、输出和代码版本，让自己能够再次运行",
        ),
        deliverable="离线日志分析小脚本及样例输出（基础不足时允许延长本阶段）",
    ),
    PlanWeek(
        week=3,
        title="Linux 与网络——理解链路在哪里变慢或断开",
        goals=(
            "认识文件、进程、环境变量、IP、端口、SSH",
            "区分带宽、延迟、抖动、丢包与连接状态",
        ),
        practices=(
            "阅读已有双网卡测试报告，写出测试对象、方法、条件和结果",
            "列出报告已经测到的内容，以及没有测到、不能据此推断的内容",
        ),
        acceptances=(
            "能解释“SSH 连得上”为什么不等于整个控制链路满足要求",
            "能从一段日志指出时间、设备、网络接口和问题发生的位置；不确定处明确标记",
        ),
        deliverable="一页网络报告解读，不为练习更改现有网络配置",
    ),
    PlanWeek(
        week=4,
        title="无人机与飞控——目标如何变成运动",
        goals=(
            "认识 roll / pitch / yaw、位置、速度与目标反馈",
            "建立 PID 的直觉，理解状态估计、飞行模式和 failsafe 的作用",
        ),
        practices=(
            "读取已有仿真轨迹，比较目标、实际值和误差随时间的变化",
            "标出响应延迟、超调或未到位片段，并将观察与推测分开记录",
        ),
        acceptances=(
            "能解释控制器为什么需要反馈，以及错误估计为什么会影响控制",
            "能说明一种故障保护触发条件及预期行为，依据项目配置核实",
        ),
        deliverable="目标 / 实际 / 误差图或数据表与解释；本周不调整真机 PID",
    ),
    PlanWeek(
        week=5,
        title="ROS2 与通信——命令和反馈如何传递",
        goals=(
            "区分 node、topic、service、action、message，认识 QoS、频率和时间戳",
            "理解 DDS 与 MAVLink 的分工，并对照 AeroMind 实际配置确认使用位置",
        ),
        practices=(
            "在隔离仿真中观察一条命令及其反馈，记录消息类型、方向与时间",
            "区分“消息发布了”“对端收到”“执行完成”三个事件",
        ),
        acceptances=(
            "能画出这条消息经过的节点，并指出超时或数据过期应如何发现",
            "保留命令、配置和观测记录；不更换现有 ROS2 / uXRCE-DDS 主链",
        ),
        deliverable="消息流图及一段命令与反馈的对照记录",
    ),
    PlanWeek(
        week=6,
        title="坐标与感知——看见目标和知道位置的差别",
        goals=(
            "认识机体、世界、相机坐标系，区分 NED 与 ENU",
            "知道相机内参、外参分别描述什么",
            "区分检测、跟踪、深度估计和目标定位",
        ),
        practices=(
            "用一张图解释像素位置如何结合深度、姿态或地面假设变成空间位置",
            "列出平地假设、目标脚点、遮挡和时间不同步可能造成的误差",
        ),
        acceptances=(
            "能解释“看见目标”为什么不等于“可以安全飞过去”，并指出缺少哪些证据",
        ),
        deliverable="坐标关系草图与感知误差清单，避免只背公式",
    ),
    PlanWeek(
        week=7,
        title="机载 AI——理解算力和端到端延迟",
        goals=(
            "区分训练与推理，理解 CPU、GPU、内存、模型输入与输出",
            "认识功耗、温度与持续运行性能的关系",
        ),
        practices=(
            "分析从相机采集到感知、传输、决策、控制输出的延迟链",
            "对已有日志可测的环节做统计；缺失时间戳的环节标记为未知",
        ),
        acceptances=(
            "能区分模型推理耗时和端到端耗时，解释平均值可能隐藏什么问题",
            "说明测量条件、样本数和局限，不凭单次结果判断硬件是否足够",
        ),
        deliverable="延迟分解表；学习不要求刷机、升级系统或购买设备",
    ),
    PlanWeek(
        week=8,
        title="Agent——先掌握可靠执行机制",
        goals=(
            "认识结构化输出、工具调用、Schema、状态机、超时、幂等、人工确认与结果证据",
        ),
        practices=(
            "编写只调用假工具的巡检 Agent：接受目标、执行动作、读取结果、决定下一步",
            "加入非法参数、重复调用与超时案例，记录系统如何拒绝、去重或退出",
        ),
        acceptances=(
            "能解释一次调用为什么可以执行、如何判断完成，以及失败后如何恢复或终止",
            "能说明取消与重试的区别，并防止重试造成重复副作用",
        ),
        deliverable="假工具巡检 Agent、异常案例记录；不连接飞控，先学机制再选框架",
        note=(
            "Skill / SKILL.md：可复用的流程知识包，说明什么时候用、怎么做、如何验收；"
            "Tool：可调用的动作或查询接口，需要明确输入输出与执行边界；"
            "MCP：连接工具与资源的协议，不等于完整 Agent 调度器或实时飞控；"
            "子 Agent：被委派具体子任务的执行者，需要任务范围、权限与结果约定。"
        ),
    ),
    PlanWeek(
        week=9,
        title="具身智能——证据不足时主动观察",
        goals=("理解部分观测、信息过期与主动观察",),
        practices=(
            "用录像或玩具仿真准备同一组任务和观测输入",
            "比较“直接判断”和“证据不足时追加观察”两种方法",
            "统计错误率、追加观察次数、耗时等成本，并保留失败案例",
        ),
        acceptances=(
            "能说明追加观察在什么情况下有帮助、什么情况下仍无法解决问题",
            "区分观测事实、模型推断和行动建议，不把一次正确判断当作可靠性证明",
        ),
        deliverable="对照实验表及失败案例分析，不需要实机动作",
    ),
    PlanWeek(
        week=10,
        title="综合实验——用证据解释系统表现",
        goals=("把系统、通信、感知、执行与验证串成完整解释",),
        practices=(
            "选择“三点虚拟巡检”或“已有任务日志复盘”作为小项目",
            "预先写清目标、方法、对照条件、重复次数和成功标准",
            "重复实验，记录任务、配置、观测、日志、结果与失败原因",
        ),
        acceptances=(
            "交付更新后的系统图、实验记录和简短报告",
            "能解释结果支持什么、不支持什么，以及下一次应验证什么",
        ),
        deliverable="系统图 + 可复现记录 + 实验报告；真机飞行不是毕业条件",
    ),
)

# 计划任务 ↔ 知识关卡：把关键任务挂到可练习的知识点，避免计划与课程脱节
TASK_NODE_IDS: dict[str, str] = {
    "w1-goal-2": "fc_01",
    "w1-practice-2": "mission_01",
    "w3-goal-2": "radio_01",
    "w4-goal-1": "attitude_01",
    "w4-goal-2": "ekf_01",
    "w4-practice-1": "ulog_01",
    "w5-goal-2": "mavlink_01",
    "w5-practice-1": "offboard_01",
    "w6-goal-1": "gps_01",
    "w10-practice-2": "mission_01",
}

# 第一周逐日安排：概念 → 实践 → 复述 / 验收
PLAN_DAILY: tuple[dict, ...] = (
    {
        "id": "day-1",
        "day": "D1",
        "concept": "认识七层职责",
        "practice": "画网页、任务规划、任务编译、执行器、ROS2、PX4、传感器七盒图",
        "review": "解释每个盒子的输入和输出；未知处写问号",
    },
    {
        "id": "day-2",
        "day": "D2",
        "concept": "飞控与机载计算的区别",
        "practice": "在图上标出实时控制与任务计算的位置",
        "review": "回答“模型卡住时，谁稳定飞机？”",
    },
    {
        "id": "day-3",
        "day": "D3",
        "concept": "任务生命周期",
        "practice": "追踪已有任务：用户指令 → DSL → 确认 → 命令 → 状态 → 完成",
        "review": "指出每一步的记录或证据；没找到就标记缺失",
    },
    {
        "id": "day-4",
        "day": "D4",
        "concept": "整理关键术语",
        "practice": "用自己的话解释 15 个词，每词一两句",
        "review": "可写“不确定”，不照抄术语定义",
    },
    {
        "id": "day-5",
        "day": "D5",
        "concept": "复盘本周图和记录",
        "practice": "补齐缺失箭头和证据，整理 3 个问题",
        "review": "脱稿 5 分钟解释系统，以及“生成正确 / 送达 / 到位”不同",
    },
)

PLAN_DAILY_TERMS = (
    "无人机", "飞控", "PX4", "机载计算", "地面站", "Agent", "任务规划", "DSL",
    "任务编译", "执行器", "ROS2", "传感器", "状态估计", "反馈", "failsafe",
)

PLAN_BASICS: tuple[dict, ...] = (
    {"id": "basic-1", "text": "单位、向量、角度与弧度、采样率、时间戳"},
    {"id": "basic-2", "text": "平均值、分位数、误差、误报、漏报，相关与因果的区别"},
    {"id": "basic-3", "text": "测试、日志、代码版本、配置、取消、重试与可复现记录"},
)

PLAN_MATERIALS: tuple[dict, ...] = (
    {
        "topic": "系统与飞控",
        "name": "PX4 Basic Concepts",
        "url": "https://docs.px4.io/main/en/getting_started/px4_basic_concepts",
        "usage": "第 1、4 周查概念",
    },
    {
        "topic": "Python",
        "name": "Python 中文教程",
        "url": "https://docs.python.org/zh-cn/3/tutorial/",
        "usage": "第 2 周围绕脚本所需内容阅读",
    },
    {
        "topic": "ROS2",
        "name": "ROS2 Humble Tutorials",
        "url": "https://docs.ros.org/en/humble/Tutorials.html",
        "usage": "第 5 周选读基础通信；先核对项目发行版",
    },
    {
        "topic": "PX4 与 ROS2",
        "name": "PX4 ROS2 User Guide",
        "url": "https://docs.px4.io/main/en/ros2/user_guide",
        "usage": "对照主链理解接口，不照搬升级或替换操作",
    },
    {
        "topic": "相机标定",
        "name": "OpenCV Camera Calibration",
        "url": "https://docs.opencv.org/4.x/dc/dbb/tutorial_py_calibration.html",
        "usage": "第 6 周先理解内外参含义",
    },
    {
        "topic": "Agent 工具调用",
        "name": "OpenAI Function Calling",
        "url": "https://developers.openai.com/api/docs/guides/function-calling",
        "usage": "第 8 周认识 Schema 和工具调用流程",
    },
    {
        "topic": "Kalman",
        "name": "MATLAB 中国 Kalman（视频）",
        "url": "https://www.bilibili.com/video/av458208730/",
        "usage": "后补时选第 1、3、5 集，不要求一次看完",
    },
    {
        "topic": "传感器融合",
        "name": "传感器融合（视频）",
        "url": "https://www.bilibili.com/video/BV1qV411e78g/",
        "usage": "选第 1、3 集，结合状态估计问题阅读",
    },
    {
        "topic": "PX4 状态估计",
        "name": "PX4 ECL EKF 中文文档",
        "url": "https://docs.px4.io/main/zh/advanced_config/tuning_the_ecl_ekf",
        "usage": "理解估计器与日志，不以真机调参作为练习",
    },
)

# 学习边界：只读、离线、隔离仿真，不把练习落到实机
PLAN_BOUNDARIES: tuple[str, ...] = (
    "所有练习使用离线数据、假工具或隔离仿真；不把控制消息回放到实机，不自动执行真实飞行或硬件动作。",
    "观察项目以已有资料、只读查看和隔离练习为主；不要为了学习替换当前主链。",
    "对项目现状区分“已记录”“已验证”“未确认”，保留 Orin 集成 / 回部署未确认与仿真不等于实机的边界。",
    "每次练习保留任务输入、代码版本、配置、观测数据和日志；没有证据的结论写成待验证问题。",
)

PLAN_DEFERRED = (
    "四元数、卡尔曼滤波、PID 推导、相机标定推导与路径规划：先能说清输入输出和作用，再补公式。",
    "从零写飞控、训练大语言模型、强化学习直接控飞、完整 SLAM 推导、复杂多 Agent 框架、多机实飞：暂缓是学习次序，不影响项目保留扩展边界。",
)


def _all_task_ids() -> set[str]:
    ids = {task["id"] for week in PLAN_WEEKS for task in week.tasks()}
    ids |= {item["id"] for item in PLAN_DAILY}
    ids |= {item["id"] for item in PLAN_BASICS}
    return ids


PLAN_TASK_IDS = _all_task_ids()
PLAN_TASK_TOTAL = len(PLAN_TASK_IDS)


def _week_payload(week: PlanWeek, completed: set[str]) -> dict:
    tasks = [
        {
            **task,
            "node_id": TASK_NODE_IDS.get(task["id"]),
            "done": task["id"] in completed,
        }
        for task in week.tasks()
    ]
    done_count = sum(1 for task in tasks if task["done"])
    return {
        "week": week.week,
        "title": week.title,
        "deliverable": week.deliverable,
        "note": week.note,
        "tasks": tasks,
        "completed": done_count,
        "total": len(tasks),
        "done": done_count == len(tasks),
    }


def build_plan(completed: set[str]) -> dict:
    """返回给前端的完整计划快照；已完成项用 done 标记。"""
    weeks = [_week_payload(week, completed) for week in PLAN_WEEKS]
    daily = [{**item, "done": item["id"] in completed} for item in PLAN_DAILY]
    basics = [{**item, "done": item["id"] in completed} for item in PLAN_BASICS]
    done_count = len(completed & PLAN_TASK_IDS)
    return {
        "title": PLAN_TITLE,
        "subtitle": PLAN_SUBTITLE,
        "totalWeeks": PLAN_TOTAL_WEEKS,
        "xpPerTask": XP_PER_TASK,
        "completed": done_count,
        "total": PLAN_TASK_TOTAL,
        "percent": round(done_count / PLAN_TASK_TOTAL * 100, 1) if PLAN_TASK_TOTAL else 0.0,
        "weeks": weeks,
        "daily": daily,
        "dailyTerms": list(PLAN_DAILY_TERMS),
        "basics": basics,
        "materials": [dict(item) for item in PLAN_MATERIALS],
        "boundaries": list(PLAN_BOUNDARIES),
        "deferred": list(PLAN_DEFERRED),
    }


__all__ = [
    "PLAN_TITLE",
    "PLAN_TOTAL_WEEKS",
    "PLAN_TASK_IDS",
    "PLAN_TASK_TOTAL",
    "XP_PER_TASK",
    "build_plan",
]
