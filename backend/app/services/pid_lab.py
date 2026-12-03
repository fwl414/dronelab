"""PID 调参台：在浏览器里对二阶姿态 / 高度对象做阶跃响应仿真。

设计约束（对应设计文档「六大进阶模块」中的 PID 调参）：
- 纯 Python 固定步长积分，不依赖 numpy / SciPy，也不连接真实飞控；
- 场景参数、指标阈值全部静态给出，前端只负责画曲线，判分在服务端；
- 同一场景只有第一次达标才发 XP，是否达标由黑匣子 ActionLog 推导。
"""

from __future__ import annotations

from dataclasses import dataclass
from math import isfinite

PID_TUNE_ACTION = "PID_TUNE"
PID_SESSION_ID = "s_pidlab"
XP_PER_SCENARIO = 30
DT = 0.01
MAX_SAMPLES = 120


@dataclass(frozen=True)
class GainRange:
    """前端滑杆的取值范围，服务端只做兜底校验。"""

    minimum: float
    maximum: float
    step: float
    default: float


@dataclass(frozen=True)
class PidScenario:
    id: str
    title: str
    subtitle: str
    description: str
    difficulty: int
    # 被控量与执行器
    unit: str
    target: float
    target_label: str
    duration: float
    inertia: float
    damping: float
    bias: float
    actuator_limit: float
    # 调参区间与判定阈值
    kp: GainRange
    ki: GainRange
    kd: GainRange
    pass_line: int
    max_overshoot: float
    target_rise: float
    target_settle: float
    max_steady_error: float
    reference_gains: tuple[float, float, float]


SCENARIOS: tuple[PidScenario, ...] = (
    PidScenario(
        id="pid_attitude",
        title="姿态角环：让机身稳稳转到 1.0 rad",
        subtitle="二阶角度对象 · 无重力偏置",
        description=(
            "被控对象近似为 J·θ'' = u - b·θ'：力矩推动机身转动，阻尼随角速度增大。"
            "目标是让角度从 0 平滑爬到 1.0 rad，超调小、收敛快，且不出现长时间振荡。"
        ),
        difficulty=2,
        unit="rad",
        target=1.0,
        target_label="目标角度 1.0 rad（约 57°）",
        duration=6.0,
        inertia=0.08,
        damping=0.15,
        bias=0.0,
        actuator_limit=2.0,
        kp=GainRange(0.0, 6.0, 0.05, 0.25),
        ki=GainRange(0.0, 6.0, 0.05, 0.0),
        kd=GainRange(0.0, 2.0, 0.01, 0.05),
        pass_line=75,
        max_overshoot=12.0,
        target_rise=0.9,
        target_settle=2.2,
        max_steady_error=1.5,
        reference_gains=(0.7, 0.0, 0.2),
    ),
    PidScenario(
        id="pid_altitude",
        title="高度保持环：带重力偏置爬升 2 m",
        subtitle="二阶位置对象 · 需要积分消除静差",
        description=(
            "高度对象近似为 m·h'' = u - m·g - b·h'：除了阻尼，还持续受到向下的重力偏置。"
            "只给 P 与 D 会停在偏低的高度，需要合适的 I 把静差压下去。"
        ),
        difficulty=3,
        unit="m",
        target=2.0,
        target_label="目标高度 2.0 m",
        duration=8.0,
        inertia=1.0,
        damping=0.9,
        bias=2.0,
        actuator_limit=12.0,
        kp=GainRange(0.0, 12.0, 0.1, 4.0),
        ki=GainRange(0.0, 6.0, 0.05, 0.5),
        kd=GainRange(0.0, 6.0, 0.1, 2.0),
        pass_line=75,
        max_overshoot=10.0,
        target_rise=1.6,
        target_settle=4.0,
        max_steady_error=1.0,
        reference_gains=(2.9, 1.0, 1.3),
    ),
)

SCENARIOS_BY_ID: dict[str, PidScenario] = {scenario.id: scenario for scenario in SCENARIOS}


def get_scenario(scenario_id: str) -> PidScenario | None:
    return SCENARIOS_BY_ID.get(scenario_id)


def clamp(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


@dataclass(frozen=True)
class PidSample:
    t: float
    output: float
    control: float


@dataclass(frozen=True)
class PidMetrics:
    overshoot: float | None
    rise_time: float | None
    settling_time: float | None
    steady_state_error: float | None
    saturation: float | None
    final_value: float | None
    stable: bool
    peak: float | None


@dataclass(frozen=True)
class PidResult:
    metrics: PidMetrics
    samples: tuple[PidSample, ...]
    score: int
    passed: bool
    suggestions: tuple[str, ...]
    feedback: str


def _simulate_curve(
    scenario: PidScenario,
    kp: float,
    ki: float,
    kd: float,
    disturbance: tuple[float, float] | None = None,
) -> list[tuple[float, float, float]]:
    """固定步长积分，返回 (t, 输出, 控制量) 的完整采样。

    disturbance 为 (时刻, 速度冲量)：到点直接叠加到速度上，模拟侧风 / 磕碰。
    """
    dt = DT
    steps = int(round(scenario.duration / dt))
    target = scenario.target
    y = 0.0
    velocity = 0.0
    integral = 0.0
    disturbance_time = disturbance[0] if disturbance else None
    disturbance_magnitude = disturbance[1] if disturbance else 0.0
    disturbance_applied = False
    # 积分限幅：避免 I 项在饱和期间无限累积
    integral_limit = (
        2.0 * scenario.actuator_limit / ki if ki > 1e-9 else 0.0
    )
    trajectory: list[tuple[float, float, float]] = []

    for index in range(steps + 1):
        if (
            disturbance_time is not None
            and not disturbance_applied
            and index * dt >= disturbance_time
        ):
            velocity += disturbance_magnitude
            disturbance_applied = True

        error = target - y
        if ki > 1e-9:
            integral = clamp(integral + error * dt, -integral_limit, integral_limit)
        # 微分项作用在测量值上，避免目标突变时的微分冲击
        raw_control = kp * error + ki * integral - kd * velocity
        control = clamp(raw_control, -scenario.actuator_limit, scenario.actuator_limit)

        trajectory.append((index * dt, y, control))

        acceleration = (
            control - scenario.bias - scenario.damping * velocity
        ) / scenario.inertia
        velocity += acceleration * dt
        y += velocity * dt

        if not isfinite(y) or not isfinite(velocity):
            break

    return trajectory


def _extract_metrics(
    scenario: PidScenario, trajectory: list[tuple[float, float, float]]
) -> PidMetrics:
    if not trajectory:
        return PidMetrics(
            overshoot=None,
            rise_time=None,
            settling_time=None,
            steady_state_error=None,
            saturation=None,
            final_value=None,
            stable=False,
            peak=None,
        )

    target = scenario.target
    outputs = [point[1] for point in trajectory]
    controls = [point[2] for point in trajectory]
    times = [point[0] for point in trajectory]
    finite = all(isfinite(value) for value in outputs)
    peak = max(outputs) if finite else None

    final_window = max(1, len(outputs) // 10)
    final_value = (
        sum(outputs[-final_window:]) / final_window if finite else None
    )

    # 稳定：输出有限，且没有飞到目标量程的 20 倍以外
    stable = bool(
        finite
        and peak is not None
        and final_value is not None
        and abs(peak) <= target * 20
        and abs(final_value) <= target * 5
    )

    if finite and peak is not None:
        overshoot = max(0.0, (peak - target) / target * 100.0)
    else:
        overshoot = None

    t10: float | None = None
    t90: float | None = None
    if finite:
        for time, value in zip(times, outputs):
            if value >= target * 0.1:
                t10 = time
                break
        if t10 is not None:
            for time, value in zip(times, outputs):
                if time >= t10 and value >= target * 0.9:
                    t90 = time
                    break
    rise_time = (t90 - t10) if t10 is not None and t90 is not None else None

    settling_time: float | None = None
    if finite:
        band = target * 0.02
        outside = [
            time for time, value in zip(times, outputs) if abs(value - target) > band
        ]
        if not outside:
            settling_time = 0.0
        elif outside[-1] < times[-1] - 2 * DT:
            settling_time = outside[-1] + DT
    else:
        settling_time = None

    steady_state_error = (
        abs(target - final_value) / target * 100.0 if final_value is not None else None
    )

    saturation = (
        sum(
            1
            for control in controls
            if abs(control) >= scenario.actuator_limit - 1e-9
        )
        / len(controls)
        * 100.0
        if controls
        else None
    )

    return PidMetrics(
        overshoot=overshoot,
        rise_time=rise_time,
        settling_time=settling_time,
        steady_state_error=steady_state_error,
        saturation=saturation,
        final_value=final_value,
        stable=stable,
        peak=peak,
    )


def _metric_score(value: float | None, limit: float, points: float) -> float:
    """指标在阈值内拿满分，超过 1.5 倍阈值记 0 分；缺测按 0 分。"""
    if value is None:
        return 0.0
    if value <= limit:
        return points
    if value >= limit * 1.5:
        return 0.0
    return points * (limit * 1.5 - value) / (limit * 0.5)


def _build_suggestions(scenario: PidScenario, metrics: PidMetrics) -> list[str]:
    suggestions: list[str] = []
    if not metrics.stable:
        suggestions.append("系统已经发散：先大幅降低 Kp 与 Ki，保留少量 Kd 提供阻尼。")
        return suggestions

    overshoot = metrics.overshoot or 0.0
    rise = metrics.rise_time
    settle = metrics.settling_time
    error = metrics.steady_state_error or 0.0
    saturation = metrics.saturation or 0.0

    if overshoot > scenario.max_overshoot:
        suggestions.append(
            f"超调 {overshoot:.1f}% 超过 {scenario.max_overshoot:.0f}%："
            "适当降低 Kp，或增大 Kd 增加阻尼。"
        )
    if rise is None:
        suggestions.append("响应几乎没动起来：先增大 Kp，让执行器产生有效推力/力矩。")
    elif rise > scenario.target_rise:
        suggestions.append(
            f"上升时间 {rise:.2f}s 偏慢（目标 ≤{scenario.target_rise:.1f}s）：增大 Kp。"
        )
    if settle is None:
        suggestions.append("到仿真结束仍未进入 ±2% 误差带：增大 Kd 抑制振荡，必要时降低 Ki。")
    elif settle > scenario.target_settle:
        suggestions.append(
            f"收敛时间 {settle:.2f}s 偏长（目标 ≤{scenario.target_settle:.1f}s）："
            "增大 Kd 抑制振荡，并检查 Ki 是否过大。"
        )
    if error > scenario.max_steady_error:
        suggestions.append(
            f"稳态误差 {error:.1f}% 偏大（目标 ≤{scenario.max_steady_error:.1f}%）："
            "增大 Ki 消除静差。"
        )
    if saturation > 20.0:
        suggestions.append(
            f"执行器有 {saturation:.0f}% 的时间处于饱和：增益偏大，可整体降低或放宽目标。"
        )
    if not suggestions:
        suggestions.append("参数达标：超调、响应速度与稳态误差都在目标范围内，可以进入下一场景。")
    return suggestions


def _feedback(score: int, passed: bool) -> str:
    if passed:
        return f"调参达标，综合得分 {score} 分。把参数写进飞控前记得先在真机上低速验证。"
    if score >= 60:
        return f"综合得分 {score} 分，已经接近达标，按建议微调一两项即可。"
    return f"综合得分 {score} 分，响应还不理想，先从 Kp 与 Kd 的关系入手。"


def simulate(
    scenario: PidScenario,
    kp: float,
    ki: float,
    kd: float,
    disturbance: tuple[float, float] | None = None,
) -> PidResult:
    """运行一次阶跃仿真并给出指标、得分与调参建议。"""
    trajectory = _simulate_curve(scenario, kp, ki, kd, disturbance)
    metrics = _extract_metrics(scenario, trajectory)

    if not metrics.stable:
        score = 0
    else:
        # 完全没跟到目标时，不因为“没有超调”白拿分
        overshoot_score = (
            _metric_score(
                metrics.overshoot if metrics.overshoot is not None else 0.0,
                scenario.max_overshoot,
                25,
            )
            if metrics.rise_time is not None
            else 0.0
        )
        rise_score = _metric_score(metrics.rise_time, scenario.target_rise, 25)
        settle_score = _metric_score(metrics.settling_time, scenario.target_settle, 30)
        error_score = _metric_score(
            metrics.steady_state_error, scenario.max_steady_error, 20
        )
        score = int(round(overshoot_score + rise_score + settle_score + error_score))

    passed = metrics.stable and score >= scenario.pass_line

    # 曲线下采样到固定点数，避免响应体过大
    stride = max(1, len(trajectory) // MAX_SAMPLES)
    samples = tuple(
        PidSample(t=round(t, 3), output=round(y, 5), control=round(u, 5))
        for t, y, u in trajectory[::stride]
    )
    # 保证最后一帧在曲线上
    last = trajectory[-1]
    if not samples or samples[-1].t != round(last[0], 3):
        samples = samples + (
            PidSample(t=round(last[0], 3), output=round(last[1], 5), control=round(last[2], 5)),
        )

    return PidResult(
        metrics=metrics,
        samples=samples,
        score=score,
        passed=passed,
        suggestions=tuple(_build_suggestions(scenario, metrics)),
        feedback=_feedback(score, passed),
    )
