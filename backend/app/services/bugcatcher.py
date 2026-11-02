"""疑难解析（Bug Catcher）：给一台“坏掉的无人机”，排查线序 / 参数 / 代码三类故障。

设计约束（对应设计文档 0.4 与 Sprint 7）：
- 场景、检查项、根因全部由静态数据给出，不调用 LLM，也不执行真实命令；
- 用户先点检查项看回显，再选根因；判定与解析只在服务端，避免前端偷看答案；
- 是否已解决由 ActionLog 推导，不另建“已修复”表。
"""

from dataclasses import dataclass

BUG_CHECK_ACTION = "BUG_CHECK"
BUG_DIAGNOSE_ACTION = "BUG_DIAGNOSE"
BUG_SESSION_ID = "s_bugcatcher"
XP_PER_SCENARIO = 25


@dataclass(frozen=True)
class BugCheck:
    """一个可执行的排查步骤：只回显脚本化结果，不真正跑命令。"""

    id: str
    label: str
    output: str
    clue: bool


@dataclass(frozen=True)
class BugCause:
    id: str
    label: str


@dataclass(frozen=True)
class BugScenario:
    id: str
    title: str
    category: str
    category_label: str
    difficulty: int
    symptom: str
    hint: str
    checks: tuple[BugCheck, ...]
    causes: tuple[BugCause, ...]
    answer_cause_id: str
    explanation: str
    fix: str


SCENARIOS: tuple[BugScenario, ...] = (
    BugScenario(
        id="bug_uart_swap",
        title="串口链路一条报文都没有",
        category="WIRING",
        category_label="线序",
        difficulty=1,
        symptom=(
            "飞控上电正常，QGC 一直显示「未连接」。mavlink-router 日志里 /dev/ttyUSB0 "
            "已打开成功，但没有任何 MAVLink 报文进出。"
        ),
        hint="先确认设备与转发进程都正常，再把注意力放到 TX/RX 和共地上。",
        checks=(
            BugCheck(
                id="check_device",
                label="检查串口设备是否被识别",
                output="ls /dev/ttyUSB* → ttyUSB0  ttyUSB1\nFT232RL 已在 ttyUSB0 注册。",
                clue=False,
            ),
            BugCheck(
                id="check_process",
                label="检查 mavlink-router 是否在转发",
                output=(
                    "systemctl status mavlink-router → active (running)\n"
                    "已加载 /etc/mavlink-router/main.conf。"
                ),
                clue=False,
            ),
            BugCheck(
                id="check_wiring",
                label="逐根核对接线顺序",
                output=(
                    "TELEM2 Pin2 (TX) → FT232RL TX\n"
                    "TELEM2 Pin3 (RX) → FT232RL RX\n"
                    "两根信号线直连，没有交叉。"
                ),
                clue=True,
            ),
            BugCheck(
                id="check_ground",
                label="测量共地是否导通",
                output="万用表蜂鸣档：TELEM2 GND 与 FT232RL GND 导通。",
                clue=False,
            ),
        ),
        causes=(
            BugCause(id="uart_not_crossed", label="TX/RX 没有交叉"),
            BugCause(id="baud_mismatch", label="两端波特率不一致"),
            BugCause(id="no_ground", label="信号地没有共地"),
            BugCause(id="driver_missing", label="FT232RL 驱动没有装好"),
        ),
        answer_cause_id="uart_not_crossed",
        explanation=(
            "UART 的方向是固定的：一端的 TX 只能接另一端的 RX。两端 TX 直连时，"
            "双方都在发、没有人收，所以串口能打开却一个报文都看不到。"
        ),
        fix=(
            "把 TELEM2 Pin2 (TX) 改接 FT232RL RX、Pin3 (RX) 改接 FT232RL TX，"
            "保持 GND 共地后重新上电。"
        ),
    ),
    BugScenario(
        id="bug_baud_mismatch",
        title="链路时通时断，日志全是 frame error",
        category="PARAM",
        category_label="参数",
        difficulty=2,
        symptom=(
            "QGC 偶尔能收到心跳，但绝大多数报文校验失败，mavlink-router 日志"
            "不断刷「frame error」，换一根线也没有改善。"
        ),
        hint="乱码通常不是线接错，而是两端对「一秒钟发多少位」的理解不一致。",
        checks=(
            BugCheck(
                id="check_param",
                label="读取飞控串口参数",
                output="param show SER_TEL2_BAUD → SER_TEL2_BAUD = 115200",
                clue=False,
            ),
            BugCheck(
                id="check_ground_baud",
                label="查看地面站与数传模块的串口设置",
                output=(
                    "地面站串口设置：57600 8N1\n"
                    "数传模块上位机配置：57600 8N1"
                ),
                clue=True,
            ),
            BugCheck(
                id="check_wiring",
                label="核对 TX/RX 与共地",
                output="TX/RX 已交叉，GND 导通，目视检查没有虚焊。",
                clue=False,
            ),
            BugCheck(
                id="check_log",
                label="抓取链路日志",
                output="frame error / CRC mismatch 连续出现，偶发心跳可以解析。",
                clue=False,
            ),
        ),
        causes=(
            BugCause(id="baud_mismatch", label="飞控与地面站波特率不一致"),
            BugCause(id="uart_not_crossed", label="TX/RX 没有交叉"),
            BugCause(id="power_short", label="数传模块供电不足"),
            BugCause(id="firmware", label="飞控固件不支持该数传"),
        ),
        answer_cause_id="baud_mismatch",
        explanation=(
            "串口是异步通信，双方必须约定相同的波特率。115200 与 57600 对同一位宽"
            "的理解差一倍，接收端采样点全部错位，表现就是校验失败与乱码。"
        ),
        fix=(
            "把地面站与数传模块的波特率统一改成 115200（或把 SER_TEL2_BAUD 调到"
            " 57600），重启两端后确认日志不再出现 frame error。"
        ),
    ),
    BugScenario(
        id="bug_mavlink_parse",
        title="自研脚本解析 MAVLink 报文总是失败",
        category="CODE",
        category_label="代码",
        difficulty=3,
        symptom=(
            "自己写的 Python 脚本能收到 UDP 14550 数据，但解出来的字段全是 0，"
            "日志里偶发「payload length mismatch」。"
        ),
        hint="先看帧起始字节，再核对 payload 长度是从哪里来的。",
        checks=(
            BugCheck(
                id="check_header",
                label="打印原始帧的前两个字节",
                output="b'\\xfd\\x09' → 帧起始位是 0xFD（MAVLink v2），不是 0xFE（v1）。",
                clue=True,
            ),
            BugCheck(
                id="check_length",
                label="核对解析代码里的长度字段",
                output=(
                    "payload_len = 12  # 代码里写死\n"
                    "没有读取帧头中的 payload 长度字段。"
                ),
                clue=True,
            ),
            BugCheck(
                id="check_udp",
                label="确认 UDP 端口与数据源",
                output=(
                    "mavlink-router 转发到 127.0.0.1:14550，"
                    "脚本已稳定收到 254 帧/秒。"
                ),
                clue=False,
            ),
            BugCheck(
                id="check_crc",
                label="计算校验和",
                output="按 CRC_EXTRA 计算后与帧内校验一致；错误发生在读取 payload 之后。",
                clue=False,
            ),
        ),
        causes=(
            BugCause(id="payload_len_fixed", label="payload 长度写死，没有读 v2 帧头"),
            BugCause(id="udp_port", label="UDP 端口没有监听"),
            BugCause(id="crc_algorithm", label="CRC 算法写错"),
            BugCause(id="baud_mismatch", label="串口波特率不对"),
        ),
        answer_cause_id="payload_len_fixed",
        explanation=(
            "MAVLink v2 的帧头是 0xFD，payload 长度随消息类型变化，必须在帧头里读；"
            "把长度写死成 12 会让后续字段整体错位，看起来就像字段全为 0。"
        ),
        fix=(
            "按帧头首字节区分 v1/v2，从帧头读取 payload 长度再切片解析，"
            "最后用 CRC_EXTRA 校验；不要写死 payload 长度。"
        ),
    ),
)

SCENARIOS_BY_ID: dict[str, BugScenario] = {scenario.id: scenario for scenario in SCENARIOS}


def get_scenario(scenario_id: str) -> BugScenario | None:
    return SCENARIOS_BY_ID.get(scenario_id)


def get_check(scenario: BugScenario, check_id: str) -> BugCheck | None:
    return next((check for check in scenario.checks if check.id == check_id), None)


def get_cause(scenario: BugScenario, cause_id: str) -> BugCause | None:
    return next((cause for cause in scenario.causes if cause.id == cause_id), None)


def is_correct(scenario: BugScenario, cause_id: str) -> bool:
    return scenario.answer_cause_id == cause_id
