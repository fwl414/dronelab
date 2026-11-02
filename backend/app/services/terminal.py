"""Mock 终端：在白名单内模拟无人机机载 Linux 环境。

设计约束：
- 只做脚本化回显，绝不执行真实命令；
- 命令不认识时给出明确提示，而不是假装成功；
- 任务完成情况写入黑匣子，刷新页面后可还原。
"""

from __future__ import annotations

from dataclasses import dataclass

TERMINAL_SESSION_ID = "terminal_lab"
TERMINAL_ACTION_TYPE = "TERMINAL_COMMAND"
TASK_XP = 15
ALL_TASKS_BONUS_XP = 25

HOSTNAME = "dfsils-sim"
USERNAME = "dfsils"
CWD = "/home/dfsils"
INTRO = (
    "已连接到机载计算机 dfsils-sim。这是一台只读的 Mock 终端，仅支持 help 中列出的命令。"
    "目标：按左侧任务单完成串口、服务、端口与日志四项排查。"
)


@dataclass(frozen=True)
class TerminalTask:
    id: str
    title: str
    hint: str


TASKS: tuple[TerminalTask, ...] = (
    TerminalTask(
        id="serial_device",
        title="定位飞控串口",
        hint="列出 /dev 下的串口设备，确认飞控接在 ttyUSB0。",
    ),
    TerminalTask(
        id="service_state",
        title="确认 mavlink-router 服务",
        hint="用 systemctl 查看服务是否处于 active (running)。",
    ),
    TerminalTask(
        id="udp_listen",
        title="确认 UDP 14550 监听",
        hint="用 ss -lunp 或 netstat -lunp 查看端口占用。",
    ),
    TerminalTask(
        id="log_review",
        title="读日志定位链路",
        hint="tail 一下 /var/log/mavlink-router.log，看有没有报错。",
    ),
)

TASKS_BY_ID = {task.id: task for task in TASKS}

_FILES: dict[str, str] = {
    "/home/dfsils/README.md": (
        "# 机载链路调试台\n\n"
        "1. 飞控串口：/dev/ttyUSB0（FT232RL，3.3V 逻辑）\n"
        "2. mavlink-router 把串口数据转发到 UDP 14550\n"
        "3. 地面站 QGC 通过 14550 连接\n"
    ),
    "/home/dfsils/notes/link-checklist.md": (
        "# 链路排查清单\n\n"
        "- TX ↔ RX 必须交叉，GND 必须共地\n"
        "- 3.3V 逻辑模块禁止接 5V\n"
        "- 先看 dmesg 是否识别到 ttyUSB，再看波特率\n"
        "- 最后确认 14550 端口没有被其他进程占用\n"
    ),
    "/home/dfsils/drone/mavlink-router.conf": (
        "[General]\n"
        "TcpServerPort=5760\n\n"
        "[UartEndpoint fc]\n"
        "Device=/dev/ttyUSB0\n"
        "Baud=57600\n\n"
        "[UdpEndpoint qgc]\n"
        "Mode=Server\n"
        "Address=0.0.0.0\n"
        "Port=14550\n"
    ),
    "/etc/mavlink-router/main.conf": (
        "[General]\n"
        "TcpServerPort=5760\n\n"
        "[UartEndpoint fc]\n"
        "Device=/dev/ttyUSB0\n"
        "Baud=57600\n\n"
        "[UdpEndpoint qgc]\n"
        "Mode=Server\n"
        "Address=0.0.0.0\n"
        "Port=14550\n"
    ),
    "/var/log/mavlink-router.log": (
        "2026-10-25 21:03:11 | INFO  | UartEndpoint fc: opened /dev/ttyUSB0 @57600\n"
        "2026-10-25 21:03:11 | INFO  | UdpEndpoint qgc: listening on 0.0.0.0:14550\n"
        "2026-10-25 21:03:12 | INFO  | flight stack detected: PX4 heartbeat\n"
        "2026-10-25 21:03:12 | WARN  | 1 packet lost during link warm-up\n"
        "2026-10-25 21:05:40 | INFO  | 254 packets/s forwarded, link stable\n"
    ),
}

_USB_DEVICES = """Bus 001 Device 001: ID 1d6b:0002 Linux Foundation 2.0 root hub
Bus 001 Device 003: ID 0403:6001 Future Technology Devices International FT232 Serial (UART) IC
Bus 001 Device 004: ID 10c4:ea60 Silicon Labs CP210x UART Bridge
Bus 001 Device 005: ID 2c7c:0125 Quectel EC25 LTE modem"""

_DMESG = """[    2.114563] usb 1-1.2: new full-speed USB device number 3 using xhci_hcd
[    2.208341] ftdi_sio 1-1.2:1.0: FTDI USB Serial Device converter detected
[    2.211902] usb 1-1.2: FTDI USB Serial Device converter now attached to ttyUSB0
[    2.436118] usb 1-1.3: cp210x converter now attached to ttyUSB1
[    3.884230] mavlink-router[402]: started, config=/etc/mavlink-router/main.conf"""

_IP_ADDR = """1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN
    inet 127.0.0.1/8 scope host lo
2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc mq state UP
    inet 192.168.144.10/24 brd 192.168.144.255 scope global eth0
3: wwan0: <BROADCAST,NOARP,UP,LOWER_UP> mtu 1500 qdisc fq_codel state UNKNOWN
    inet 10.64.7.23/29 scope global wwan0"""

_SS = """Netid State  Recv-Q Send-Q Local Address:Port   Peer Address:Port Process
udp   UNCONN 0      0      0.0.0.0:14550        0.0.0.0:*     users:(("mavlink-router",pid=402,fd=7))
udp   UNCONN 0      0      0.0.0.0:5353         0.0.0.0:*     users:(("avahi-daemon",pid=311,fd=12))
tcp   LISTEN 0      128    0.0.0.0:5760         0.0.0.0:*     users:(("mavlink-router",pid=402,fd=6))
tcp   LISTEN 0      128    0.0.0.0:22           0.0.0.0:*     users:(("sshd",pid=280,fd=3))"""

_SYSTEMCTL = """● mavlink-router.service - MAVLink Router
     Loaded: loaded (/lib/systemd/system/mavlink-router.service; enabled; vendor preset: enabled)
     Active: active (running) since Sat 2026-10-25 21:03:10 CST; 14min ago
       Docs: https://github.com/mavlink-router/mavlink-router
   Main PID: 402 (mavlink-router)
      Tasks: 3 (limit: 951)
     Memory: 3.1M
        CPU: 218ms
     CGroup: /system.slice/mavlink-router.service
             └─402 /usr/bin/mavlink-router --conf /etc/mavlink-router/main.conf"""

_HELP = """可用命令（Mock 终端，不会真正执行）：
  help                          查看本帮助
  pwd / whoami / uname -a       查看当前身份与环境
  ls [路径]                     列目录（默认当前目录）
  cat <文件>                    查看文件内容
  lsusb                         列出 USB 设备
  ls /dev/tty*                  列出串口设备
  dmesg                         查看内核识别日志
  ip a                          查看网络接口
  ping <主机>                    模拟连通性测试
  systemctl status mavlink-router
                                查看转发服务状态
  ss -lunp | netstat -lunp      查看端口监听
  mavlink-router --help         查看转发器用法
  tail -n 20 /var/log/mavlink-router.log
  journalctl -u mavlink-router  查看服务日志"""

_MAVLINK_ROUTER_HELP = """Usage: mavlink-router [OPTIONS]
  --conf <file>   指定配置文件，默认 /etc/mavlink-router/main.conf
  --verbose       打开调试日志
  --help          显示本帮助

本 Mock 环境仅回显用法，不启动真实进程。"""


@dataclass
class CommandResult:
    stdout: str = ""
    stderr: str = ""
    exit_code: int = 0


def _tokens(command: str) -> list[str]:
    return command.strip().lower().split()


def solved_tasks(command: str) -> list[str]:
    """根据命令判定它能完成哪些任务；只认真正的排查动作。"""
    normalized = " ".join(_tokens(command))
    solved: list[str] = []

    if "ls" in _tokens(command) and "/dev/tty" in normalized.replace(" ", ""):
        solved.append("serial_device")
    if normalized.startswith("systemctl status mavlink-router"):
        solved.append("service_state")
    if normalized.startswith("ss ") or normalized.startswith("netstat "):
        solved.append("udp_listen")
    if (
        (normalized.startswith("tail ") or normalized.startswith("journalctl "))
        and "mavlink-router" in normalized
    ):
        solved.append("log_review")

    return [task_id for task_id in solved if task_id in TASKS_BY_ID]


def _ls(path: str | None) -> CommandResult:
    target = (path or CWD).rstrip("/")
    listings = {
        CWD: "README.md  drone/  notes/",
        f"{CWD}/notes": "link-checklist.md",
        f"{CWD}/drone": "mavlink-router.conf",
        "/etc/mavlink-router": "main.conf",
        "/var/log": "mavlink-router.log  syslog  wtmp",
        "/dev": "ttyAMA0  ttyUSB0  ttyUSB1  ttyS0  null  zero",
    }
    if target in listings:
        return CommandResult(stdout=listings[target])

    # 支持 ls /dev/tty* 这类通配（命令已统一转小写，设备名需忽略大小写比较）
    if target.startswith("/dev/tty"):
        prefix = target.split("*")[0].removeprefix("/dev/")
        devices = [
            line for line in listings["/dev"].split() if line.lower().startswith(prefix)
        ]
        if devices:
            return CommandResult(stdout="  ".join(devices))

    return CommandResult(stderr=f"ls: 无法访问 '{target}': 没有那个文件或目录", exit_code=2)


def _resolve_file(path: str) -> str | None:
    """把命令里的路径归一化成 _FILES 的键；命令已转小写，文件名按忽略大小写匹配。"""
    normalized = path.rstrip("/")
    if not normalized.startswith("/"):
        normalized = f"{CWD}/{normalized}"
    if normalized in _FILES:
        return normalized
    lowered = {key.lower(): key for key in _FILES}
    return lowered.get(normalized.lower())


def _cat(path: str) -> CommandResult:
    key = _resolve_file(path)
    if key is None:
        return CommandResult(stderr=f"cat: {path}: 没有那个文件或目录", exit_code=1)
    return CommandResult(stdout=_FILES[key].rstrip())


def _tail(path: str, lines: int = 20) -> CommandResult:
    key = _resolve_file(path)
    if key is None:
        return CommandResult(stderr=f"tail: 无法打开 '{path}' 读取数据: 没有那个文件或目录", exit_code=1)
    rows = _FILES[key].rstrip().splitlines()
    return CommandResult(stdout="\n".join(rows[-lines:]))


def run_command(command: str) -> CommandResult:
    """按白名单回显命令结果。未知命令一律返回 command not found。"""
    tokens = _tokens(command)
    if not tokens:
        return CommandResult()

    normalized = " ".join(tokens)
    head = tokens[0]

    if normalized == "help":
        return CommandResult(stdout=_HELP)
    if normalized == "pwd":
        return CommandResult(stdout=CWD)
    if normalized == "whoami":
        return CommandResult(stdout=USERNAME)
    if normalized == "uname" or normalized == "uname -a":
        return CommandResult(
            stdout=(
                "Linux dfsils-sim 6.1.0-mock #1 SMP PREEMPT aarch64 GNU/Linux"
            )
        )
    if head == "ls":
        args = [token for token in tokens[1:] if not token.startswith("-")]
        return _ls(args[0] if args else None)
    if head == "cat":
        if len(tokens) < 2:
            return CommandResult(stderr="cat: 缺少文件参数", exit_code=1)
        return _cat(tokens[1])
    if normalized == "lsusb":
        return CommandResult(stdout=_USB_DEVICES)
    if head == "dmesg":
        return CommandResult(stdout=_DMESG)
    if normalized in {"ip a", "ip addr", "ip addr show", "ip -br a"}:
        return CommandResult(stdout=_IP_ADDR)
    if head == "ping":
        host = tokens[1] if len(tokens) > 1 else "127.0.0.1"
        return CommandResult(
            stdout=(
                f"PING {host} ({host}) 56(84) bytes of data.\n"
                f"64 bytes from {host}: icmp_seq=1 ttl=64 time=0.42 ms\n"
                f"64 bytes from {host}: icmp_seq=2 ttl=64 time=0.38 ms\n"
                f"64 bytes from {host}: icmp_seq=3 ttl=64 time=0.41 ms\n\n"
                f"--- {host} ping statistics ---\n"
                "3 packets transmitted, 3 received, 0% packet loss, time 2002ms\n"
                "rtt min/avg/max/mdev = 0.380/0.403/0.420/0.017 ms"
            )
        )
    if normalized.startswith("systemctl status mavlink-router"):
        return CommandResult(stdout=_SYSTEMCTL)
    if normalized.startswith("ss ") or normalized.startswith("netstat "):
        return CommandResult(stdout=_SS)
    if normalized.startswith("mavlink-router --help") or normalized.startswith("mavlink-router -h"):
        return CommandResult(stdout=_MAVLINK_ROUTER_HELP)
    if head == "tail":
        args = [token for token in tokens[1:] if not token.startswith("-")]
        # 支持 tail -n 20 file：过滤掉 -n 后面的数字
        file_args = [token for token in args if not token.isdigit()]
        if not file_args:
            return CommandResult(
                stderr="tail: 本 Mock 终端只支持 tail -n <行数> <文件>", exit_code=1
            )
        lines = 20
        if "-n" in tokens:
            index = tokens.index("-n")
            if index + 1 < len(tokens) and tokens[index + 1].isdigit():
                lines = int(tokens[index + 1])
        return _tail(file_args[-1], lines)
    if normalized.startswith("journalctl -u mavlink-router"):
        return _tail("/var/log/mavlink-router.log")

    return CommandResult(
        stderr=(
            f"bash: {head}: command not found（Mock 终端只支持白名单命令，输入 help 查看）"
        ),
        exit_code=127,
    )
