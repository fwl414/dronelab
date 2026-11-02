"""SITL 遥测接口：状态查询 + WebSocket 快照流（只读，不向飞控下发指令）。"""

import asyncio

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.schemas.sitl import SitlStatusOut
from app.services.sitl import get_sitl_bridge

router = APIRouter(prefix="/api/sitl", tags=["sitl"])


@router.get("/status", response_model=SitlStatusOut)
def sitl_status() -> SitlStatusOut:
    return SitlStatusOut(**get_sitl_bridge().status())


@router.websocket("/ws")
async def sitl_socket(websocket: WebSocket) -> None:
    bridge = get_sitl_bridge()
    await websocket.accept()
    queue = bridge.subscribe()

    try:
        await websocket.send_json({"type": "hello", "data": bridge.status()})
        while True:
            try:
                # 5 秒没新数据也发一次状态，前端可据此判断桥接是否仍在工作
                snapshot = await asyncio.wait_for(queue.get(), timeout=5.0)
            except asyncio.TimeoutError:
                await websocket.send_json({"type": "status", "data": bridge.status()})
                continue

            if snapshot.get("type") == "__closed":
                break
            await websocket.send_json({"type": "telemetry", "data": snapshot})
    except (WebSocketDisconnect, RuntimeError):
        # 客户端正常关闭或连接已断开，无需额外处理
        pass
    finally:
        bridge.unsubscribe(queue)
