"""WebUSB 连接台：在浏览器里演练飞控 USB 连接顺序与安全预检。

设计约束（对应设计文档「六大进阶模块」中的 WebUSB）：
- 本模块不发真实的飞控指令，只校验连接流程、预检与心跳；
- 没有硬件时使用明确标注的模拟设备，真实设备走浏览器 WebUSB API；
- WebUSB 被驱动占用或浏览器不支持时，可用 Web Serial 作为兜底通道；
- 步骤、预检项与模拟遥测均为静态教学内容，判分在服务端。
"""

from __future__ import annotations

from dataclasses import dataclass

WEBUSB_ACTION = "WEBUSB_CONNECT"
WEBUSB_SESSION_ID = "s_webusb"
XP_PER_DRILL = 35
PASS_LINE = 85

STEP_POINTS = 55
PREFLIGHT_POINTS = 30
HEARTBEAT_POINTS = 15
OUT_OF_ORDER_PENALTY = 10


@dataclass(frozen=True)
class UsbStep:
    id: str
    title: str
    detail: str
    snippet: str


@dataclass(frozen=True)
class PreflightItem:
    id: str
    label: str
    detail: str


@dataclass(frozen=True)
class TelemetryField:
    label: str
    value: str
    unit: str


STEPS: tuple[UsbStep, ...] = (
    UsbStep(
        id="request",
        title="请求设备",
        detail="在用户点击的回调里调用 requestDevice，浏览器会弹出设备选择框。",
        snippet="navigator.usb.requestDevice({ filters })",
    ),
    UsbStep(
        id="open",
        title="打开设备",
        detail="拿到 USBDevice 后先 open，失败通常意味着驱动被系统串口占用。",
        snippet="await device.open()",
    ),
    UsbStep(
        id="configure",
        title="选择配置",
        detail="飞控一般只有一个配置，选中后接口才会出现在 configuration 里。",
        snippet="await device.selectConfiguration(1)",
    ),
    UsbStep(
        id="claim",
        title="声明接口",
        detail="声明要通信的接口；被地面站占用时 claimInterface 会直接报错。",
        snippet="await device.claimInterface(0)",
    ),
    UsbStep(
        id="handshake",
        title="读取心跳",
        detail="从 IN 端点读一帧数据，收到非空字节才说明链路真正打通。",
        snippet="await device.transferIn(endpoint, 64)",
    ),
    UsbStep(
        id="telemetry",
        title="解析遥测",
        detail="按飞控协议解析电压、姿态、模式与卫星数，再决定是否允许解锁。",
        snippet="parse(heartbeat / telemetry frame)",
    ),
)

PREFLIGHT_ITEMS: tuple[PreflightItem, ...] = (
    PreflightItem(
        id="props_removed",
        label="拆除桨叶",
        detail="桌面连接与参数读取阶段必须拆桨，避免误解锁伤人。",
    ),
    PreflightItem(
        id="usb_direct",
        label="USB 数据线直连",
        detail="使用数据线直连飞控，避开劣质 Hub 与仅充电线。",
    ),
    PreflightItem(
        id="power_stable",
        label="供电与电池正常",
        detail="确认电池电压在安全范围，USB 供电不足以驱动舵机。",
    ),
    PreflightItem(
        id="firmware_match",
        label="固件与地面站版本匹配",
        detail="协议版本不一致时会出现心跳超时或参数读取失败。",
    ),
)

TELEMETRY: tuple[TelemetryField, ...] = (
    TelemetryField(label="电池电压", value="12.4", unit="V"),
    TelemetryField(label="机体姿态", value="0.3", unit="°"),
    TelemetryField(label="可见卫星", value="12", unit="颗"),
    TelemetryField(label="飞行模式", value="STABILIZE", unit=""),
    TelemetryField(label="心跳频率", value="1", unit="Hz"),
)

NOTES: tuple[str, ...] = (
    "WebUSB 需要 HTTPS 或 localhost，并且 requestDevice 必须由用户手势触发。",
    "Windows 下飞控常被系统串口驱动占用，需要先用 Zadig 等工具替换为 WinUSB 驱动。",
    "连接前关闭 Mission Planner / QGroundControl，避免接口被独占。",
    "WebUSB 不可用或被 Zadig 驱动占用时，可切到 Web Serial 兜底：选择串口后按 115200 波特率读心跳。",
    "页面里的模拟设备只用于练习连接顺序，不会向真实飞控发送任何指令。",
)

STEP_IDS: tuple[str, ...] = tuple(step.id for step in STEPS)
PREFLIGHT_IDS: tuple[str, ...] = tuple(item.id for item in PREFLIGHT_ITEMS)
STEPS_BY_ID = {step.id: step for step in STEPS}
PREFLIGHT_BY_ID = {item.id: item for item in PREFLIGHT_ITEMS}


@dataclass(frozen=True)
class DrillResult:
    score: int
    passed: bool
    missing_steps: tuple[str, ...]
    out_of_order: tuple[str, ...]
    missing_preflight: tuple[str, ...]
    invalid_steps: tuple[str, ...]
    invalid_preflight: tuple[str, ...]
    heartbeat: bool
    suggestions: tuple[str, ...]
    feedback: str


def _normalize_steps(steps: list[str]) -> tuple[list[str], list[str]]:
    """保留首次出现的合法步骤，返回（有效步骤顺序，无效/重复步骤）。"""
    present: list[str] = []
    invalid: list[str] = []
    seen: set[str] = set()
    for step in steps:
        if step not in STEPS_BY_ID or step in seen:
            invalid.append(step)
            continue
        seen.add(step)
        present.append(step)
    return present, invalid


def _normalize_preflight(preflight: list[str]) -> tuple[list[str], list[str]]:
    checked: list[str] = []
    invalid: list[str] = []
    seen: set[str] = set()
    for item in preflight:
        if item not in PREFLIGHT_BY_ID or item in seen:
            invalid.append(item)
            continue
        seen.add(item)
        checked.append(item)
    return checked, invalid


def _out_of_order(present: list[str]) -> list[str]:
    """找出相对标准顺序发生回退的步骤。"""
    order = {step: index for index, step in enumerate(STEP_IDS)}
    offenders: list[str] = []
    highest = -1
    for step in present:
        index = order[step]
        if index < highest:
            offenders.append(step)
        else:
            highest = index
    return offenders


def _score(
    present: list[str],
    order_ok: bool,
    missing_steps: list[str],
    checked: list[str],
    missing_preflight: list[str],
    heartbeat: bool,
) -> tuple[int, bool]:
    step_ratio = (len(STEPS) - len(missing_steps)) / len(STEPS)
    step_points = STEP_POINTS * step_ratio
    if present and not order_ok:
        step_points = max(0.0, step_points - OUT_OF_ORDER_PENALTY)

    preflight_points = PREFLIGHT_POINTS * (
        (len(PREFLIGHT_ITEMS) - len(missing_preflight)) / len(PREFLIGHT_ITEMS)
    )
    heartbeat_points = HEARTBEAT_POINTS if heartbeat else 0

    score = int(round(step_points + preflight_points + heartbeat_points))
    passed = bool(
        not missing_steps
        and order_ok
        and not missing_preflight
        and heartbeat
        and score >= PASS_LINE
    )
    return score, passed


def _suggestions(
    mode: str,
    score: int,
    passed: bool,
    missing_steps: list[str],
    order_ok: bool,
    missing_preflight: list[str],
    invalid_steps: list[str],
    heartbeat: bool,
) -> list[str]:
    if passed:
        suggestions = ["连接流程与安全预检全部完成，可以继续读取遥测并做参数备份。"]
        if mode == "simulated":
            suggestions.append(
                "本次是模拟设备演练：接真机前先确认 WinUSB 驱动与串口未被占用。"
            )
        else:
            suggestions.append("真实设备握手成功：下一步先低速读取参数，不要立即解锁。")
        return suggestions

    suggestions: list[str] = []
    if missing_steps:
        titles = "、".join(STEPS_BY_ID[step].title for step in missing_steps)
        suggestions.append(f"还缺少连接步骤：{titles}。按步骤列表从上到下依次执行。")
    if not order_ok and missing_steps != list(STEP_IDS):
        suggestions.append(
            "步骤顺序不对：必须先请求设备，再 open / 选择配置 / 声明接口，最后读心跳。"
        )
    if missing_preflight:
        labels = "、".join(PREFLIGHT_BY_ID[item].label for item in missing_preflight)
        suggestions.append(f"安全预检未完成：{labels}。")
    if not heartbeat:
        suggestions.append(
            "没有读到心跳：检查数据线、驱动与地面站占用，再重试读取 IN 端点。"
        )
    if invalid_steps:
        suggestions.append("存在无法识别的步骤，已忽略；请只使用页面提供的流程按钮。")
    if not suggestions:
        suggestions.append(f"连接流程接近完成，得分 {score} 分，检查遗漏项后再提交。")
    return suggestions


def _feedback(score: int, passed: bool, mode: str, heartbeat: bool) -> str:
    if passed:
        channel = {
            "simulated": "模拟设备",
            "webusb": "真实 WebUSB 设备",
            "webserial": "真实 Web Serial 设备",
        }.get(mode, "真实设备")
        return f"{channel}连接流程通过，得分 {score} 分。"
    if not heartbeat:
        return f"连接流程未通过，得分 {score} 分：没有收到非空心跳帧。"
    return f"连接流程未通过，得分 {score} 分：步骤或安全预检还有遗漏。"


def evaluate_drill(
    mode: str,
    steps: list[str],
    preflight: list[str],
    heartbeat: bool,
) -> DrillResult:
    """校验一次连接演练的步骤顺序、安全预检与心跳结果。"""
    present, invalid_steps = _normalize_steps(steps)
    checked, invalid_preflight = _normalize_preflight(preflight)

    required_present = set(present)
    missing_steps = [step for step in STEP_IDS if step not in required_present]
    order_ok = present == [step for step in STEP_IDS if step in required_present]

    missing_preflight = [
        item for item in PREFLIGHT_IDS if item not in set(checked)
    ]
    offenders = _out_of_order(present)

    score, passed = _score(
        present, order_ok, missing_steps, checked, missing_preflight, heartbeat
    )
    suggestions = _suggestions(
        mode,
        score,
        passed,
        missing_steps,
        order_ok,
        missing_preflight,
        invalid_steps + invalid_preflight,
        heartbeat,
    )
    return DrillResult(
        score=score,
        passed=passed,
        missing_steps=tuple(missing_steps),
        out_of_order=tuple(offenders),
        missing_preflight=tuple(missing_preflight),
        invalid_steps=tuple(invalid_steps),
        invalid_preflight=tuple(invalid_preflight),
        heartbeat=heartbeat,
        suggestions=tuple(suggestions),
        feedback=_feedback(score, passed, mode, heartbeat),
    )
