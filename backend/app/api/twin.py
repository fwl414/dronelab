"""真机孪生数据流接口：日志目录查询 + WebSocket 位姿帧（只读，不下发指令）。"""

import asyncio

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

from app.services.twin import get_twin_bridge

router = APIRouter(prefix="/api/twin", tags=["twin"])


@router.get("/status")
def twin_status() -> dict:
    return get_twin_bridge().status()


@router.get("/logs")
def twin_logs() -> dict:
    """列出日志目录中可播放的真机日志，active 为当前正在推流的一份。"""
    bridge = get_twin_bridge()
    bridge.refresh()
    status = bridge.status()
    return {"dir": status["dir"], "active": status["file"], "files": status["logs"]}


@router.get("/log")
def twin_log(name: str) -> dict:
    """按文件名返回整份日志，供离线回放与双机对比按需加载。"""
    bridge = get_twin_bridge()
    bridge.refresh()
    log = bridge.logs.get(name)
    if log is None:
        raise HTTPException(status_code=404, detail="日志不存在或没有可用帧")
    return {
        "name": log.name,
        "frames": log.frames,
        "duration_s": round(log.duration_s, 2),
        "hz": round(log.hz, 1),
    }


@router.websocket("/ws")
async def twin_socket(websocket: WebSocket) -> None:
    bridge = get_twin_bridge()
    # 每次连接都重扫目录，新录制的日志无需重启后端即可出现在列表里
    bridge.refresh()
    requested = websocket.query_params.get("log")
    if requested:
        bridge.select(requested)

    await websocket.accept()
    queue = bridge.subscribe()

    try:
        await websocket.send_json({"type": "hello", "data": bridge.status()})
        while True:
            try:
                # 5 秒没有新帧就补一次状态，前端据此判断流是否还在推进
                payload = await asyncio.wait_for(queue.get(), timeout=5.0)
            except asyncio.TimeoutError:
                await websocket.send_json({"type": "status", "data": bridge.status()})
                continue

            if payload.get("type") == "__closed":
                break
            await websocket.send_json({"type": "frame", "data": payload})
    except (WebSocketDisconnect, RuntimeError):
        # 客户端正常关闭或连接已断开，无需额外处理
        pass
    finally:
        bridge.unsubscribe(queue)
