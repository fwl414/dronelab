import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.database import Base, get_db
from app.core.ratelimit import limiter
from app.main import app
from app.models import KnowledgeNode, Quiz, User

# 测试用内存库：StaticPool 保证多个连接共享同一份 sqlite
engine = create_engine(
    "sqlite://",
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False)


@pytest.fixture(autouse=True)
def _no_llm_env(monkeypatch):
    """测试默认不接真实 LLM / embedding：清掉环境变量，需要时由用例自行 setenv。"""
    monkeypatch.delenv("DFSILS_LLM_API_KEY", raising=False)
    monkeypatch.delenv("PIPELINE_LLM_API_KEY", raising=False)
    monkeypatch.delenv("DFSILS_EMBEDDING_API_KEY", raising=False)


@pytest.fixture(autouse=True)
def _reset_ratelimit():
    """频控计数是进程内全局状态，用例之间必须清空，避免用户 id 复用导致误判。"""
    limiter.reset()
    yield
    limiter.reset()


@pytest.fixture()
def db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    with TestingSession() as session:
        yield session


@pytest.fixture()
def client(db):
    def override_db():
        yield db

    app.dependency_overrides[get_db] = override_db
    # 不进入 with 上下文，避免触发 lifespan 在真实库上建表
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture()
def seeded(db):
    db.add(User(id="u_1", username="tester", xp=0))
    db.add(
        KnowledgeNode(
            id="kn_1",
            node_key="protocol/serial/ftdi-uart",
            title="串口与 FT232RL 转接",
            category="PROTOCOL",
            difficulty=2,
            content_markdown="UART 需要交叉接线。",
            status="PUBLISHED",
        )
    )
    db.add(
        KnowledgeNode(
            id="kn_hidden",
            node_key="code/px4/parameter-system",
            title="PX4 参数体系",
            category="CODE",
            difficulty=3,
            content_markdown="参数全大写下划线。",
            status="PENDING",
        )
    )
    db.add(
        Quiz(
            id="q_110",
            node_id="kn_1",
            question="两个串口设备通信前必须保持一致的是？",
            options=["线材颜色", "波特率与帧格式", "供电电压", "引脚数量"],
            answer_index=1,
            explanation="UART 双方波特率必须一致。",
        )
    )
    db.add(
        Quiz(
            id="q_hidden",
            node_id="kn_hidden",
            question="未发布节点的题目",
            options=["A", "B"],
            answer_index=0,
        )
    )
    db.commit()
    return db
