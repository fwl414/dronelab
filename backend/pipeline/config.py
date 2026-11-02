"""管道配置：全部可用环境变量覆盖，默认值与设计文档 2.4 / 2.10 对齐。"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

# 管道与业务侧共用同一份 LLM 配置（DFSILS_LLM_* 优先，PIPELINE_LLM_* 兼容）
from app.core.llm import LLMSettings

BACKEND_ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.getenv("PIPELINE_DATA_DIR", str(BACKEND_ROOT / "var" / "pipeline")))
RAW_DIR = DATA_DIR / "raw"
CACHE_DIR = DATA_DIR / "cache"
RUNS_DIR = DATA_DIR / "runs"


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except (TypeError, ValueError):
        return default


@dataclass(frozen=True)
class CrawlSettings:
    """抓取侧的合规参数（2.4 技术选型 + 2.10 反爬约定）。"""

    user_agent: str = os.getenv(
        "PIPELINE_USER_AGENT",
        "DFSILS-Bot/1.0 (+contact: ops@dfsils.local)",
    )
    download_delay: float = _env_float("PIPELINE_DOWNLOAD_DELAY", 1.0)
    delay_jitter: float = _env_float("PIPELINE_DELAY_JITTER", 1.0)
    concurrent_per_domain: int = _env_int("PIPELINE_CONCURRENCY", 2)
    retry_times: int = _env_int("PIPELINE_RETRY_TIMES", 3)
    timeout: float = _env_float("PIPELINE_TIMEOUT", 20.0)
    cache_days: int = _env_int("PIPELINE_CACHE_DAYS", 180)


# LLMSettings 已在 app.core.llm 中定义：缺 key 时 enabled=False，
# 管道与面试评分都据此显式降级，不伪造模型结果。


# 切块参数（2.5 切块策略）
CHUNK_MIN_TOKENS = 800
CHUNK_MAX_TOKENS = 1500
CHUNK_OVERLAP_TOKENS = 100

RUN_STAGES = ("crawl", "parse", "normalize", "structurize", "validate", "store")
