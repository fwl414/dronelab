import asyncio

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import decode_token
from app.models import RoomMatch, User
from app.services import room
from app.services.room import RoomConnection, manager

router = APIRouter(tags=["rooms"])


async def _reject(websocket: WebSocket, code: int, detail: str) -> None:
    """先接受再关闭，客户端才能读到业务错误码与原因。"""
    await websocket.accept()
    await websocket.send_json({"type": "error", "detail": detail})
    await websocket.close(code=code)


async def _pump(conn: RoomConnection) -> None:
    """单连接读循环：把客户端消息投递到 inbox，断线时投递关闭哨兵。"""
    try:
        while conn.connected:
            message = await conn.websocket.receive_json()
            if isinstance(message, dict):
                conn.inbox.put_nowait(message)
    except (WebSocketDisconnect, RuntimeError, ValueError):
        pass
    finally:
        conn.inbox.put_nowait({"type": "__closed"})


@router.websocket("/api/rooms/{room_id}/ws")
async def room_socket(
    websocket: WebSocket,
    room_id: str,
    token: str | None = Query(default=None),
    db: Session = Depends(get_db),
) -> None:
    if not token:
        await _reject(websocket, 4401, "缺少访问令牌")
        return
    try:
        payload = decode_token(token)
    except HTTPException as exc:
        await _reject(websocket, 4401, str(exc.detail))
        return

    user = db.get(User, payload["sub"])
    if user is None:
        await _reject(websocket, 4401, "令牌对应的用户不存在")
        return

    state = manager.get(room_id)
    match = db.get(RoomMatch, room_id)
    if state is None or match is None:
        await _reject(websocket, 4404, "房间不存在或已失效")
        return
    if state.status == "FINISHED":
        await _reject(websocket, 4409, "对局已结束")
        return

    if user.id not in state.participants:
        if state.status != "WAITING":
            await _reject(websocket, 4403, "对局已开始，无法加入")
            return
        if len(state.participants) >= room.MAX_PARTICIPANTS:
            await _reject(websocket, 4403, "房间已满")
            return
        room.add_participant(state, user, db)
        manager.publish(state)

    await websocket.accept()
    conn = RoomConnection(
        websocket=websocket,
        loop=asyncio.get_running_loop(),
        user_id=user.id,
    )
    manager.attach(state, conn, db)

    sent_question_index = -1
    reader = asyncio.create_task(_pump(conn))
    try:
        await manager.safe_send(conn, manager.state_payload(state))
        if state.status == "PLAYING" and state.current_index >= 0:
            await manager.safe_send(conn, manager.question_payload(state, conn.user_id))
            sent_question_index = state.current_index
        last_revision = state.revision

        while conn.connected:
            if state.status == "FINISHED":
                await manager.safe_send(conn, manager.finished_payload(state))
                break

            if state.revision != last_revision:
                last_revision = state.revision
                await manager.safe_send(conn, manager.state_payload(state))

            if (
                state.status == "PLAYING"
                and state.current_index >= 0
                and state.current_index != sent_question_index
            ):
                await manager.safe_send(conn, manager.question_payload(state, conn.user_id))
                sent_question_index = state.current_index

            manager.maybe_transfer_host(state, db)

            try:
                incoming = await asyncio.wait_for(
                    conn.inbox.get(), timeout=manager.next_timeout(state)
                )
            except asyncio.TimeoutError:
                incoming = None

            if incoming is not None and incoming.get("type") == "__closed":
                break

            if incoming is not None and incoming.get("type") != "__wake":
                await manager.handle_message(state, conn, incoming, db)
                last_revision = state.revision
                await manager.safe_send(conn, manager.state_payload(state))

            manager.advance_if_due(state, db)
    except WebSocketDisconnect:
        pass
    finally:
        reader.cancel()
        try:
            await reader
        except (asyncio.CancelledError, Exception):
            pass
        manager.detach(state, conn, db)
