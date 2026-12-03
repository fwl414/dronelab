"""实时房间：进程内状态 + 服务端权威计时。

一期只支持单 worker：房间状态保存在内存，结算时一次性落库。
每个 WebSocket 连接用「读队列 + 超时」自行驱动对局推进，不依赖后台定时任务。
"""

import asyncio
import random
from dataclasses import dataclass, field
from datetime import datetime
from time import monotonic
from uuid import uuid4

from fastapi import HTTPException, WebSocket
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.ratelimit import limiter
from app.models import (
    ActionLog,
    CommunityEntry,
    KnowledgeNode,
    Quiz,
    RoomMatch,
    RoomParticipant,
    User,
)
from app.models.knowledge import utcnow
from app.schemas.room import RoomCreate, RoomOut, RoomParticipantOut, RoomRankingRow

MAX_PARTICIPANTS = 8
ROOM_FINISH_XP = 5
ROOM_FIRST_PLACE_XP = 15
# 建房频控：按用户维度每小时计数，超限返回 429
ROOM_CREATE_HOURLY_LIMIT = 10
ROOM_ACTION_TYPE = "ROOM_MATCH"
HOST_TRANSFER_DELAY_SECONDS = 30
QUESTION_BASE_SCORE = 100
SECONDS_SCORE = 2
# 轮询间隔：跨事件循环时靠 revision 比对兜底推送，同时兼顾房主掉线检测
POLL_INTERVAL_SECONDS = 0.25


def _new_id(prefix: str) -> str:
    return f"{prefix}_{uuid4().hex[:8]}"


@dataclass
class QuestionView:
    """建房时固化的题目快照，不依赖题库后续改动。"""

    ref: str
    prompt: str
    options: list[str]
    category: str
    difficulty: int
    source: str
    answer_index: int


@dataclass
class ParticipantState:
    user_id: str
    username: str
    joined_at: datetime
    score: int = 0
    correct_count: int = 0
    total_ms: int = 0
    answered_index: int = -1
    selected_index: int | None = None
    last_gain: int = 0
    connected: bool = False


@dataclass(eq=False)
class RoomConnection:
    websocket: WebSocket
    loop: asyncio.AbstractEventLoop
    user_id: str
    inbox: asyncio.Queue = field(default_factory=asyncio.Queue)
    connected: bool = True


@dataclass(eq=False)
class RoomState:
    id: str
    host_id: str
    status: str
    question_source: str
    questions: list[QuestionView]
    seconds_per_question: int
    created_at: datetime
    started_at: datetime | None = None
    finished_at: datetime | None = None
    current_index: int = -1
    participants: dict[str, ParticipantState] = field(default_factory=dict)
    connections: dict[str, RoomConnection] = field(default_factory=dict)
    revision: int = 0
    question_started_at: float = 0.0
    deadline: float = 0.0
    host_offline_since: float | None = None
    settled: bool = False
    advancing: bool = False


def _ordered(participants) -> list[ParticipantState]:
    """同分按累计答题耗时升序，再按加入时间与 ID 保证结果稳定。"""
    return sorted(participants, key=lambda p: (-p.score, p.total_ms, p.joined_at, p.user_id))


def _ranking(participants) -> list[RoomRankingRow]:
    return [
        RoomRankingRow(
            rank=index + 1,
            user_id=p.user_id,
            username=p.username,
            score=p.score,
            correct_count=p.correct_count,
            total_ms=p.total_ms,
        )
        for index, p in enumerate(_ordered(participants))
    ]


class RoomManager:
    def __init__(self) -> None:
        self.rooms: dict[str, RoomState] = {}

    def get(self, room_id: str) -> RoomState | None:
        return self.rooms.get(room_id)

    # ---------- 连接管理 ----------

    def attach(self, state: RoomState, conn: RoomConnection, db: Session) -> None:
        previous = state.connections.get(conn.user_id)
        if previous is not None and previous is not conn:
            previous.connected = False
        state.connections[conn.user_id] = conn
        participant = state.participants.get(conn.user_id)
        if participant is not None:
            participant.connected = True
        if state.host_id == conn.user_id:
            state.host_offline_since = None
        state.revision += 1
        self.notify(state)

    def detach(self, state: RoomState, conn: RoomConnection, db: Session) -> None:
        current = state.connections.get(conn.user_id)
        conn.connected = False
        # 被重连替换的旧连接只能清理自己，不能改变新连接的在线状态。
        if current is not conn:
            return
        state.connections.pop(conn.user_id, None)
        participant = state.participants.get(conn.user_id)
        if participant is not None:
            participant.connected = False
        if state.host_id == conn.user_id and state.status != "FINISHED":
            state.host_offline_since = monotonic()
        state.revision += 1
        self.maybe_transfer_host(state, db)

    def wake(self, conn: RoomConnection | None) -> None:
        """只有同事件循环才能直接入队；跨循环由 revision 轮询兜底。"""
        if conn is None or not conn.connected:
            return
        try:
            running = asyncio.get_running_loop()
        except RuntimeError:
            return
        if running is conn.loop:
            conn.inbox.put_nowait({"type": "__wake"})

    def notify(self, state: RoomState) -> None:
        for conn in list(state.connections.values()):
            self.wake(conn)

    def publish(self, state: RoomState) -> None:
        state.revision += 1
        self.notify(state)

    async def safe_send(self, conn: RoomConnection, payload: dict) -> bool:
        if not conn.connected:
            return False
        try:
            if asyncio.get_running_loop() is not conn.loop:
                return False
        except RuntimeError:
            return False
        try:
            await conn.websocket.send_json(payload)
            return True
        except Exception:  # 连接已关闭或处于关闭中，静默放弃本次推送
            conn.connected = False
            return False

    # ---------- 消息载荷 ----------

    def _room_payload(self, state: RoomState) -> dict:
        remaining_ms = 0
        if state.status == "PLAYING":
            remaining_ms = int(max(0.0, state.deadline - monotonic()) * 1000)
        ordered = _ordered(state.participants.values())
        ranked = state.status != "WAITING"
        return {
            "id": state.id,
            "host_id": state.host_id,
            "status": state.status,
            "question_source": state.question_source,
            "question_count": len(state.questions),
            "seconds_per_question": state.seconds_per_question,
            "current_index": state.current_index,
            "remaining_ms": remaining_ms,
            "participants": [
                {
                    "user_id": p.user_id,
                    "username": p.username,
                    "score": p.score,
                    "correct_count": p.correct_count,
                    "total_ms": p.total_ms,
                    "connected": p.connected,
                }
                for p in ordered
            ],
            "ranking": [
                {
                    "rank": row.rank,
                    "user_id": row.user_id,
                    "username": row.username,
                    "score": row.score,
                    "correct_count": row.correct_count,
                    "total_ms": row.total_ms,
                }
                for row in (_ranking(state.participants.values()) if ranked else [])
            ],
            "created_at": state.created_at.isoformat(),
            "started_at": state.started_at.isoformat() if state.started_at else None,
            "finished_at": state.finished_at.isoformat() if state.finished_at else None,
        }

    def state_payload(self, state: RoomState) -> dict:
        return {"type": "state", "room": self._room_payload(state)}

    def question_payload(self, state: RoomState, user_id: str | None = None) -> dict:
        question = state.questions[state.current_index]
        payload = {
            "type": "question",
            "index": state.current_index,
            "total": len(state.questions),
            "seconds": state.seconds_per_question,
            "remaining_ms": int(max(0.0, state.deadline - monotonic()) * 1000),
            "question": {
                "ref": question.ref,
                "prompt": question.prompt,
                "options": list(question.options),
                "category": question.category,
                "difficulty": question.difficulty,
                "source": question.source,
            },
        }
        # 断线重连时让本人恢复本题的作答反馈，避免重复提交后只收到“已作答”。
        participant = state.participants.get(user_id) if user_id else None
        if (
            participant is not None
            and participant.answered_index == state.current_index
            and participant.selected_index is not None
        ):
            payload["your_answer"] = {
                "index": state.current_index,
                "selected_index": participant.selected_index,
                "answer_index": question.answer_index,
                "correct": participant.selected_index == question.answer_index,
                "gain": participant.last_gain,
                "score": participant.score,
            }
        return payload

    def finished_payload(self, state: RoomState) -> dict:
        return {
            "type": "finished",
            "room": self._room_payload(state),
            "ranking": [row.model_dump() for row in _ranking(state.participants.values())],
        }

    # ---------- 作答与推进 ----------

    async def handle_message(
        self, state: RoomState, conn: RoomConnection, message: dict, db: Session
    ) -> None:
        message_type = message.get("type")
        if message_type == "ping":
            await self.safe_send(conn, {"type": "pong"})
            return
        if message_type != "answer":
            await self.safe_send(conn, {"type": "error", "detail": f"未知消息类型：{message_type}"})
            return

        reason, result = self._apply_answer(state, conn, message)
        if reason is not None:
            await self.safe_send(conn, {"type": "error", "detail": reason})
            return

        await self.safe_send(conn, {"type": "answer_result", **result})
        self.publish(state)

    def _apply_answer(
        self, state: RoomState, conn: RoomConnection, message: dict
    ) -> tuple[str | None, dict]:
        if state.status != "PLAYING" or state.current_index < 0:
            return "对局尚未开始", {}
        participant = state.participants.get(conn.user_id)
        if participant is None:
            return "你不在该房间", {}
        index = message.get("question_index")
        if isinstance(index, bool) or not isinstance(index, int):
            return "题号不合法", {}
        if index != state.current_index:
            return "题号与当前题目不一致", {}
        if participant.answered_index == index:
            return "本题已作答", {}
        question = state.questions[index]

        selected = message.get("selected_index", message.get("index"))
        if isinstance(selected, bool) or not isinstance(selected, int):
            return "作答选项不合法", {}
        if selected < 0 or selected >= len(question.options):
            return "作答选项超出范围", {}

        elapsed_ms = int(max(0.0, monotonic() - state.question_started_at) * 1000)
        if elapsed_ms > state.seconds_per_question * 1000:
            return "本题已超时", {}

        correct = selected == question.answer_index
        remaining_seconds = max(0, state.seconds_per_question - elapsed_ms // 1000)
        gain = QUESTION_BASE_SCORE + remaining_seconds * SECONDS_SCORE if correct else 0

        participant.score += gain
        participant.correct_count += 1 if correct else 0
        participant.total_ms += elapsed_ms
        participant.answered_index = index
        participant.selected_index = selected
        participant.last_gain = gain
        return None, {
            "index": index,
            "selected_index": selected,
            "answer_index": question.answer_index,
            "correct": correct,
            "gain": gain,
            "score": participant.score,
        }

    def _all_active_answered(self, state: RoomState) -> bool:
        active = [p for p in state.participants.values() if p.connected]
        return bool(active) and all(p.answered_index == state.current_index for p in active)

    def advance_if_due(self, state: RoomState, db: Session) -> None:
        """题目到期或所有在线成员都已作答时推进；纯内存操作在 GIL 下天然原子。"""
        if state.status != "PLAYING" or state.current_index < 0 or state.advancing:
            return
        due = state.deadline <= monotonic()
        if not due and not self._all_active_answered(state):
            return

        state.advancing = True
        try:
            next_index = state.current_index + 1
            if next_index >= len(state.questions):
                self._finish(state, db)
                return
            state.current_index = next_index
            state.question_started_at = monotonic()
            state.deadline = state.question_started_at + state.seconds_per_question
            self.publish(state)
        finally:
            state.advancing = False

    def next_timeout(self, state: RoomState) -> float:
        if state.status != "PLAYING":
            return POLL_INTERVAL_SECONDS
        remaining = state.deadline - monotonic()
        if remaining <= 0:
            return 0.0
        return min(remaining, POLL_INTERVAL_SECONDS)

    # ---------- 房主移交 ----------

    def maybe_transfer_host(self, state: RoomState, db: Session) -> None:
        if state.status == "FINISHED":
            return
        host_conn = state.connections.get(state.host_id)
        if host_conn is not None and host_conn.connected:
            state.host_offline_since = None
            return
        if state.host_offline_since is None:
            state.host_offline_since = monotonic()
            return
        if monotonic() - state.host_offline_since >= HOST_TRANSFER_DELAY_SECONDS:
            self.transfer_host(state, db)

    def transfer_host(self, state: RoomState, db: Session) -> ParticipantState | None:
        candidates = [p for p in state.participants.values() if p.user_id != state.host_id]
        if not candidates:
            return None
        online = [p for p in candidates if p.connected]
        target = _ordered(online or candidates)[0]
        state.host_id = target.user_id
        state.host_offline_since = None
        match = db.get(RoomMatch, state.id)
        if match is not None:
            match.host_id = target.user_id
            db.commit()
        self.publish(state)
        return target

    # ---------- 结算 ----------

    def _finish(self, state: RoomState, db: Session) -> None:
        if state.settled:
            return
        state.settled = True
        state.status = "FINISHED"
        state.finished_at = utcnow()
        match = db.get(RoomMatch, state.id)
        if match is not None:
            match.status = "FINISHED"
            match.current_index = state.current_index
            match.finished_at = state.finished_at

        ordered = _ordered(state.participants.values())
        top_score = ordered[0].score if ordered else 0
        for rank, participant in enumerate(ordered, start=1):
            row = db.get(RoomParticipant, (state.id, participant.user_id))
            if row is not None:
                row.score = participant.score
                row.correct_count = participant.correct_count
                row.total_ms = participant.total_ms

            xp = 0
            if participant.answered_index >= 0:
                xp += ROOM_FINISH_XP
            if rank == 1 and top_score > 0:
                xp += ROOM_FIRST_PLACE_XP
            user = db.get(User, participant.user_id)
            if user is not None:
                user.xp += xp
            db.add(
                ActionLog(
                    id=_new_id("log"),
                    user_id=participant.user_id,
                    session_id=f"room:{state.id}",
                    action_type=ROOM_ACTION_TYPE,
                    payload={
                        "matchId": state.id,
                        "score": participant.score,
                        "correctCount": participant.correct_count,
                        "rank": rank,
                        "xpAwarded": xp,
                    },
                )
            )
        if match is not None:
            db.commit()
        self.publish(state)


manager = RoomManager()


# ---------- 建房 / 加入 / 开局 / 查询 ----------


def add_participant(state: RoomState, user: User, db: Session) -> ParticipantState:
    participant = ParticipantState(
        user_id=user.id,
        username=user.username,
        joined_at=utcnow(),
    )
    state.participants[user.id] = participant
    db.add(RoomParticipant(match_id=state.id, user_id=user.id, username=user.username))
    db.commit()
    return participant


def _load_entries(db: Session, entry_ids: list[str]) -> list[CommunityEntry]:
    if not entry_ids:
        return []
    rows = db.scalars(
        select(CommunityEntry).where(
            CommunityEntry.id.in_(entry_ids),
            CommunityEntry.status == "PUBLISHED",
        )
    ).all()
    by_id = {row.id: row for row in rows}
    missing = [entry_id for entry_id in entry_ids if entry_id not in by_id]
    if missing:
        raise HTTPException(status_code=404, detail=f"社区题目不存在或未发布：{', '.join(missing)}")
    return [by_id[entry_id] for entry_id in entry_ids]


def _sample_builtin(db: Session, count: int) -> list[QuestionView]:
    if count <= 0:
        return []
    pool = list(
        db.scalars(
            select(Quiz)
            .options(joinedload(Quiz.node))
            .join(KnowledgeNode, Quiz.node_id == KnowledgeNode.id)
            .where(KnowledgeNode.status == "PUBLISHED")
        )
    )
    if not pool:
        return []
    picked = random.sample(pool, min(count, len(pool)))
    return [
        QuestionView(
            ref=f"builtin:{quiz.id}",
            prompt=quiz.question,
            options=list(quiz.options),
            category=quiz.node.category,
            difficulty=quiz.node.difficulty,
            source="BUILTIN",
            answer_index=quiz.answer_index,
        )
        for quiz in picked
    ]


def create_room(db: Session, host: User, payload: RoomCreate) -> RoomOut:
    limiter.hit(
        "room.create",
        host.id,
        limit=ROOM_CREATE_HOURLY_LIMIT,
        window_seconds=3600,
    )
    entries = _load_entries(db, payload.entry_ids)
    questions = [
        QuestionView(
            ref=f"community:{entry.id}",
            prompt=entry.question,
            options=list(entry.options),
            category=entry.category,
            difficulty=entry.difficulty,
            source="COMMUNITY",
            answer_index=entry.answer_index,
        )
        for entry in entries
    ][: payload.question_count]

    if payload.include_builtin and len(questions) < payload.question_count:
        questions.extend(_sample_builtin(db, payload.question_count - len(questions)))

    if not questions:
        raise HTTPException(
            status_code=422,
            detail="至少需要一道可用题目：请选择已发布社区题或允许混入内置题库",
        )

    source = "MIXED" if any(q.source == "BUILTIN" for q in questions) else "COMMUNITY"
    match = RoomMatch(
        id=_new_id("rm"),
        host_id=host.id,
        status="WAITING",
        question_source=source,
        questions=[q.ref for q in questions],
        answers=[q.answer_index for q in questions],
        seconds_per_question=payload.seconds_per_question,
        current_index=-1,
    )
    db.add(match)
    db.commit()
    db.refresh(match)

    state = RoomState(
        id=match.id,
        host_id=host.id,
        status="WAITING",
        question_source=source,
        questions=questions,
        seconds_per_question=payload.seconds_per_question,
        created_at=match.created_at,
    )
    manager.rooms[match.id] = state
    add_participant(state, host, db)
    return room_out(db, match)


def join_room(db: Session, user: User, room_id: str) -> RoomOut:
    match = get_match(db, room_id)
    if match.status == "FINISHED":
        raise HTTPException(status_code=409, detail="对局已结束")
    state = manager.get(room_id)
    if state is None:
        raise HTTPException(status_code=410, detail="房间已失效，请重新建房")
    if user.id in state.participants:
        raise HTTPException(status_code=409, detail="你已在该房间")
    if state.status != "WAITING":
        raise HTTPException(status_code=409, detail="对局已开始，无法加入")
    if len(state.participants) >= MAX_PARTICIPANTS:
        raise HTTPException(status_code=409, detail=f"房间已满（最多 {MAX_PARTICIPANTS} 人）")

    add_participant(state, user, db)
    manager.publish(state)
    return room_out(db, match)


def start_room(db: Session, user: User, room_id: str) -> RoomOut:
    match = get_match(db, room_id)
    state = manager.get(room_id)
    if state is None:
        raise HTTPException(status_code=410, detail="房间已失效，请重新建房")
    if state.status != "WAITING":
        raise HTTPException(status_code=409, detail="对局已经开始")
    if user.id != state.host_id:
        raise HTTPException(status_code=403, detail="只有房主可以开始对局")

    now = monotonic()
    state.status = "PLAYING"
    state.current_index = 0
    state.question_started_at = now
    state.deadline = now + state.seconds_per_question
    state.started_at = utcnow()

    match.status = "PLAYING"
    match.started_at = state.started_at
    match.current_index = state.current_index
    db.commit()
    db.refresh(match)

    manager.publish(state)
    return room_out(db, match)


def get_match(db: Session, room_id: str) -> RoomMatch:
    match = db.get(RoomMatch, room_id)
    if match is None:
        raise HTTPException(status_code=404, detail=f"房间 {room_id} 不存在")
    return match


def room_out(db: Session, match: RoomMatch) -> RoomOut:
    state = manager.get(match.id)
    if state is not None:
        participants = [
            RoomParticipantOut(
                user_id=p.user_id,
                username=p.username,
                score=p.score,
                correct_count=p.correct_count,
                total_ms=p.total_ms,
                connected=p.connected,
            )
            for p in _ordered(state.participants.values())
        ]
        ranking = [] if match.status == "WAITING" else _ranking(state.participants.values())
        return RoomOut(
            id=match.id,
            host_id=match.host_id,
            status=match.status,
            question_source=match.question_source,
            question_count=len(match.questions),
            seconds_per_question=match.seconds_per_question,
            current_index=state.current_index,
            participants=participants,
            ranking=ranking,
            created_at=match.created_at,
            started_at=match.started_at,
            finished_at=match.finished_at,
        )

    rows = list(
        db.scalars(
            select(RoomParticipant)
            .where(RoomParticipant.match_id == match.id)
            .order_by(RoomParticipant.joined_at, RoomParticipant.user_id)
        )
    )
    participants = [
        RoomParticipantOut(
            user_id=row.user_id,
            username=row.username,
            score=row.score,
            correct_count=row.correct_count,
            total_ms=row.total_ms,
            connected=False,
        )
        for row in rows
    ]
    ranking = [] if match.status == "WAITING" else _ranking_from_rows(rows)
    return RoomOut(
        id=match.id,
        host_id=match.host_id,
        status=match.status,
        question_source=match.question_source,
        question_count=len(match.questions),
        seconds_per_question=match.seconds_per_question,
        current_index=match.current_index,
        participants=participants,
        ranking=ranking,
        created_at=match.created_at,
        started_at=match.started_at,
        finished_at=match.finished_at,
    )


def _ranking_from_rows(rows: list[RoomParticipant]) -> list[RoomRankingRow]:
    ordered = sorted(rows, key=lambda row: (-row.score, row.total_ms, row.joined_at, row.user_id))
    return [
        RoomRankingRow(
            rank=index + 1,
            user_id=row.user_id,
            username=row.username,
            score=row.score,
            correct_count=row.correct_count,
            total_ms=row.total_ms,
        )
        for index, row in enumerate(ordered)
    ]
