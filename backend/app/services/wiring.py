"""接线题任务表与判卷逻辑（对应设计文档 5.2 / 「接线与链路」主线）。

约定：
- 正确答案只存在于服务端，前端只拿到引脚列表；
- 串口数据线一律要求 TX↔RX 交叉，电源线一一对应；
- 每接对一对给 10 XP，全部接对额外 20 XP，且同一对重复提交不重复加分。
"""

from __future__ import annotations

from dataclasses import dataclass

PAIR_XP = 10
TASK_BONUS_XP = 20
WIRING_SESSION_ID = "wiring"
WIRING_ACTION_TYPE = "WIRE_CONNECT"


@dataclass(frozen=True)
class WiringPort:
    id: str
    label: str
    # 沙盘画布坐标，统一使用 0–100 的百分比坐标，便于前端按比例绘制连线
    x: float
    y: float


@dataclass(frozen=True)
class WiringTask:
    id: str
    title: str
    scenario: str
    hint: str
    left_label: str
    right_label: str
    left_ports: tuple[WiringPort, ...]
    right_ports: tuple[WiringPort, ...]
    correct_pairs: frozenset[frozenset[str]]
    # 明确禁止的连接：命中时给出针对性说明，比“接错了”更有教学价值
    forbidden: dict[frozenset[str], str] | None = None

    @property
    def all_pairs(self) -> list[tuple[str, str]]:
        return [tuple(pair) for pair in self.correct_pairs]  # type: ignore[misc]

    def known_port_ids(self) -> set[str]:
        return {port.id for port in self.left_ports + self.right_ports}

    @property
    def floating_ports(self) -> tuple[WiringPort, ...]:
        """设计要求悬空的引脚：不参与任何正确连线。"""
        required = {port_id for pair in self.correct_pairs for port_id in pair}
        return tuple(
            port
            for port in self.left_ports + self.right_ports
            if port.id not in required
        )


_TELEM2_FTDI = WiringTask(
    id="telem2_ftdi",
    title="TELEM2 ↔ FT232RL 串口转接",
    scenario="CUAV 飞控的 TELEM2 实际是 7Pin，本关只接其中 4 根；FT232RL 模块是 3.3V 逻辑。",
    hint="串口数据线必须 TX↔RX 交叉、GND 共地；Pin1 的 5V 一律悬空，不要接到模块上。",
    left_label="CUAV 飞控 · TELEM2",
    right_label="FT232RL 转接板",
    left_ports=(
        WiringPort("telem2_5v", "Pin1 · 5V", x=20, y=30),
        WiringPort("telem2_tx", "Pin2 · TX", x=20, y=48),
        WiringPort("telem2_rx", "Pin3 · RX", x=20, y=66),
        WiringPort("telem2_gnd", "Pin4 · GND", x=20, y=84),
    ),
    right_ports=(
        WiringPort("ftdi_vcc", "VCC · 3.3V", x=80, y=30),
        WiringPort("ftdi_tx", "TXD", x=80, y=48),
        WiringPort("ftdi_rx", "RXD", x=80, y=66),
        WiringPort("ftdi_gnd", "GND", x=80, y=84),
    ),
    correct_pairs=frozenset(
        {
            frozenset({"telem2_tx", "ftdi_rx"}),
            frozenset({"telem2_rx", "ftdi_tx"}),
            frozenset({"telem2_gnd", "ftdi_gnd"}),
        }
    ),
    forbidden={
        frozenset({"telem2_5v", "ftdi_vcc"}): "Pin1 是 5V，接到 3.3V 逻辑的 VCC 会烧毁模块，这一根必须悬空。",
    },
)

_GPS_UART = WiringTask(
    id="gps_uart",
    title="GPS 模块 ↔ 飞控 UART",
    scenario="M9N GPS 走 UART 接飞控，供电也由飞控这个口提供。",
    hint="供电与地线一一对应，数据线 TX/RX 仍然要交叉。",
    left_label="飞控 · GPS 口",
    right_label="M9N GPS 模块",
    left_ports=(
        WiringPort("fc_5v", "5V", x=20, y=30),
        WiringPort("fc_rx", "RX", x=20, y=48),
        WiringPort("fc_tx", "TX", x=20, y=66),
        WiringPort("fc_gnd", "GND", x=20, y=84),
    ),
    right_ports=(
        WiringPort("gps_vcc", "VCC", x=80, y=30),
        WiringPort("gps_tx", "TX", x=80, y=48),
        WiringPort("gps_rx", "RX", x=80, y=66),
        WiringPort("gps_gnd", "GND", x=80, y=84),
    ),
    correct_pairs=frozenset(
        {
            frozenset({"fc_5v", "gps_vcc"}),
            frozenset({"fc_rx", "gps_tx"}),
            frozenset({"fc_tx", "gps_rx"}),
            frozenset({"fc_gnd", "gps_gnd"}),
        }
    ),
    forbidden={
        frozenset({"fc_tx", "gps_tx"}): "TX 接 TX 双方都只发不收，数据线必须交叉。",
        frozenset({"fc_rx", "gps_rx"}): "RX 接 RX 双方都只收不发，数据线必须交叉。",
    },
)

TASKS: dict[str, WiringTask] = {task.id: task for task in (_TELEM2_FTDI, _GPS_UART)}


def get_task(task_id: str) -> WiringTask | None:
    return TASKS.get(task_id)


def judge(task: WiringTask, start_port: str, end_port: str) -> tuple[bool, str]:
    """返回 (是否正确, 反馈文案)。仅做单对判卷，不读写数据库。"""
    left_ids = {port.id for port in task.left_ports}
    right_ids = {port.id for port in task.right_ports}
    same_side = (
        start_port in left_ids and end_port in left_ids
    ) or (start_port in right_ids and end_port in right_ids)
    if same_side:
        return False, "两端都在同一侧接口内，跨接只会把同板引脚短接，请从一侧引脚连到另一侧。"

    pair = frozenset({start_port, end_port})
    if pair in task.correct_pairs:
        return True, "接线正确，数据流已打通。"

    forbidden = task.forbidden or {}
    if pair in forbidden:
        return False, forbidden[pair]
    return False, "这两根线不该接在一起，对照上面的引脚定义再试一次。"


def normalize_pair(pair: list[str] | tuple[str, str]) -> frozenset[str]:
    """把一对引脚归一化成无序集合，避免正接/反接被当成两条记录。"""
    return frozenset(str(item) for item in pair)
