import pytest
from sqlalchemy import select

from app.models import ActionLog, User
from app.services.terminal import run_command, solved_tasks


def _run(client, command: str, user_id: str | None = "u_1"):
    payload = {"command": command}
    if user_id is not None:
        payload["user_id"] = user_id
    return client.post("/api/game/terminal/run", json=payload)


def _seed(db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.commit()


def test_status_lists_four_tasks_and_validates_user(client, db):
    _seed(db)

    body = client.get("/api/game/terminal").json()
    assert body["hostname"] == "dfsils-sim"
    assert len(body["tasks"]) == 4
    assert body["completed"] == 0
    assert all(task["solved"] is False for task in body["tasks"])

    assert client.get("/api/game/terminal?user_id=u_missing").status_code == 404


def test_whitelisted_command_returns_scripted_output(client, db):
    _seed(db)

    ss = _run(client, "ss -lunp").json()
    assert ss["exit_code"] == 0
    assert "14550" in ss["stdout"]
    assert "mavlink-router" in ss["stdout"]

    config = _run(client, "cat /etc/mavlink-router/main.conf").json()
    assert "Device=/dev/ttyUSB0" in config["stdout"]
    assert "Port=14550" in config["stdout"]

    ls = _run(client, "ls /dev/tty*").json()
    assert "ttyUSB0" in ls["stdout"]


def test_unknown_command_is_rejected_with_hint(client, db):
    _seed(db)

    body = _run(client, "rm -rf /").json()
    assert body["exit_code"] == 127
    assert body["stderr"].startswith("bash: rm")
    assert "command not found" in body["stderr"]
    assert body["xp_awarded"] == 0
    assert body["solved_task_ids"] == []


def test_task_completion_awards_xp_only_once(client, db):
    _seed(db)

    first = _run(client, "ls /dev/tty*").json()
    assert first["newly_solved_task_ids"] == ["serial_device"]
    assert first["xp_awarded"] == 15
    assert first["completed"] == 1

    repeat = _run(client, "ls /dev/tty*").json()
    assert repeat["newly_solved_task_ids"] == []
    assert repeat["xp_awarded"] == 0

    db.expire_all()
    assert db.get(User, "u_1").xp == 15
    assert len(list(db.scalars(select(ActionLog)))) == 2


def test_all_tasks_grant_bonus_and_restore_status(client, db):
    _seed(db)

    assert _run(client, "ls /dev/tty*").json()["xp_awarded"] == 15
    assert _run(client, "systemctl status mavlink-router").json()["xp_awarded"] == 15
    assert _run(client, "ss -lunp").json()["xp_awarded"] == 15
    last = _run(client, "tail -n 20 /var/log/mavlink-router.log").json()

    assert last["completed"] == 4
    assert last["bonus_awarded"] is True
    assert last["xp_awarded"] == 15 + 25

    db.expire_all()
    assert db.get(User, "u_1").xp == 85

    status = client.get("/api/game/terminal?user_id=u_1").json()
    assert status["completed"] == 4
    assert all(task["solved"] for task in status["tasks"])


def test_anonymous_run_does_not_persist(client, db):
    _seed(db)

    body = _run(client, "help", user_id=None).json()
    assert "可用命令" in body["stdout"]
    assert body["xp_awarded"] == 0
    assert list(db.scalars(select(ActionLog))) == []

    assert _run(client, "help", user_id="u_missing").status_code == 404


def test_empty_command_is_rejected_and_whitespace_is_trimmed(client, db):
    _seed(db)

    assert _run(client, "   ").status_code == 422

    body = _run(client, "  PWD  ").json()
    assert body["exit_code"] == 0
    assert body["stdout"] == "/home/dfsils"
    assert body["command"] == "PWD"


def test_ls_wildcards_flags_and_cat_errors(client, db):
    _seed(db)

    usb = _run(client, "ls /dev/ttyUSB*").json()
    assert "ttyUSB0" in usb["stdout"]
    assert "ttyAMA0" not in usb["stdout"]

    flagged = _run(client, "ls -la /dev").json()
    assert "ttyUSB0" in flagged["stdout"]

    missing = _run(client, "ls /dev/nonexistent").json()
    assert missing["exit_code"] == 2
    assert "没有那个文件或目录" in missing["stderr"]

    absolute = _run(client, "cat /home/dfsils/README.md").json()
    assert "ttyUSB0" in absolute["stdout"]

    relative = _run(client, "cat README.md").json()
    assert "机载链路调试台" in relative["stdout"]

    assert _run(client, "cat").json()["exit_code"] == 1
    unknown = _run(client, "cat /etc/hosts").json()
    assert unknown["exit_code"] == 1
    assert "没有那个文件或目录" in unknown["stderr"]


def test_tail_and_journalctl_respect_line_limits(client, db):
    _seed(db)

    two = _run(client, "tail -n 2 /var/log/mavlink-router.log").json()
    rows = two["stdout"].splitlines()
    assert len(rows) == 2
    assert "254 packets/s" in rows[-1]

    one = _run(client, "tail -n 1 /var/log/mavlink-router.log").json()
    assert len(one["stdout"].splitlines()) == 1

    no_arg = _run(client, "tail").json()
    assert no_arg["exit_code"] == 1
    assert "tail -n" in no_arg["stderr"]

    journal = _run(client, "journalctl -u mavlink-router").json()
    assert "opened /dev/ttyUSB0" in journal["stdout"]
    assert journal["exit_code"] == 0


def test_identity_network_and_router_help(client, db):
    _seed(db)

    assert _run(client, "whoami").json()["stdout"] == "dfsils"
    assert "aarch64" in _run(client, "uname -a").json()["stdout"]
    assert "ttyUSB0" in _run(client, "dmesg").json()["stdout"]
    assert "192.168.144.10" in _run(client, "ip a").json()["stdout"]

    ping = _run(client, "ping 8.8.8.8").json()
    assert ping["stdout"].startswith("PING 8.8.8.8")
    assert "0% packet loss" in ping["stdout"]
    assert "127.0.0.1" in _run(client, "ping").json()["stdout"]

    router = _run(client, "mavlink-router --help").json()
    assert router["stdout"].startswith("Usage: mavlink-router")


@pytest.mark.parametrize(
    "command, expected",
    [
        ("systemctl status mavlink-router", ["service_state"]),
        ("systemctl status mavlink-router --no-pager", ["service_state"]),
        ("systemctl restart mavlink-router", []),
        ("ss -lunp", ["udp_listen"]),
        ("netstat -lunp", ["udp_listen"]),
        ("ls /dev/tty*", ["serial_device"]),
        ("ls /dev", []),
        ("tail -n 20 /var/log/mavlink-router.log", ["log_review"]),
        ("tail /etc/hosts", []),
        ("journalctl -u mavlink-router", ["log_review"]),
        ("dmesg", []),
    ],
)
def test_solved_task_detection_only_counts_real_checks(command, expected):
    assert solved_tasks(command) == expected


def test_run_command_is_scripted_and_never_executes(client):
    """未知命令不会落到真实 shell：rm 只返回 command not found，且无任何输出文件副作用。"""
    result = run_command("rm -rf /tmp/dfsils")
    assert result.exit_code == 127
    assert result.stdout == ""
    assert "command not found" in result.stderr


def test_bonus_is_not_awarded_twice(client, db):
    _seed(db)

    for command in (
        "ls /dev/tty*",
        "systemctl status mavlink-router",
        "ss -lunp",
        "tail -n 20 /var/log/mavlink-router.log",
    ):
        assert _run(client, command).status_code == 200

    repeat = _run(client, "ss -lunp").json()
    assert repeat["completed"] == 4
    assert repeat["newly_solved_task_ids"] == []
    assert repeat["xp_awarded"] == 0
    assert repeat["bonus_awarded"] is False

    db.expire_all()
    assert db.get(User, "u_1").xp == 85
