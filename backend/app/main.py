from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app import models  # noqa: F401  确保模型注册到 Base.metadata
from app.api import (
    action_logs,
    auth,
    badges,
    boss,
    bugcatcher,
    community,
    game,
    health,
    interview,
    interview_stats,
    knowledge,
    mentor,
    mission,
    pid_lab,
    pipeline,
    quizzes,
    review,
    rooms,
    showcase,
    sitl,
    study_plan,
    terminal,
    twin,
    users,
    webusb_lab,
    ws_rooms,
)

from app.core.config import get_settings
from app.core.database import Base, engine
from app.core.observability import (
    RequestContextMiddleware,
    configure_logging,
    unhandled_exception_handler,
)
from app.services.sitl import get_sitl_bridge
from app.services.twin import get_twin_bridge

configure_logging()
settings = get_settings()


@asynccontextmanager
async def lifespan(_: FastAPI):
    # 表结构以 Alembic 为准；仅在开启 AUTO_CREATE_TABLES（本地开发）时兜底建表
    if settings.auto_create_tables:
        Base.metadata.create_all(bind=engine)

    # SITL 桥接只读遥测：启动时拉起 UDP 监听，停机时释放端口
    bridge = get_sitl_bridge()
    if settings.sitl_enabled:
        await bridge.start()
    # 真机孪生流：按日志时间轴循环广播，供数据流页面实时渲染
    twin_bridge = get_twin_bridge()
    if settings.twin_enabled:
        await twin_bridge.start()
    try:
        yield
    finally:
        await bridge.stop()
        await twin_bridge.stop()


app = FastAPI(title=settings.app_name, version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
# 放在 CORS 之后加入 → 位于外层，保证所有响应都带追踪头
app.add_middleware(RequestContextMiddleware)
app.add_exception_handler(Exception, unhandled_exception_handler)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(community.router)
app.include_router(showcase.router)
app.include_router(knowledge.router)
app.include_router(study_plan.router)
app.include_router(users.router)
app.include_router(action_logs.router)
app.include_router(interview.router)
app.include_router(quizzes.router)
app.include_router(review.router)
app.include_router(rooms.router)
app.include_router(ws_rooms.router)
app.include_router(game.router)
app.include_router(terminal.router)
app.include_router(sitl.router)
app.include_router(twin.router)
app.include_router(boss.router)
app.include_router(bugcatcher.router)
app.include_router(badges.router)
app.include_router(interview_stats.router)
app.include_router(mentor.router)
app.include_router(pid_lab.router)
app.include_router(mission.router)
app.include_router(webusb_lab.router)
app.include_router(pipeline.router)


@app.get("/", include_in_schema=False)
def root() -> dict:
    return {"name": settings.app_name, "docs": "/docs", "health": "/health"}
