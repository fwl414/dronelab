from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """应用配置，全部可通过环境变量或 .env 覆盖。"""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "DFSILS API"
    app_env: str = "dev"
    database_url: str = "sqlite:///./dfsils.db"
    # 是否允许启动时自动建表：仅用于本地快速开发，生产应关闭并执行 alembic upgrade head
    auto_create_tables: bool = True
    cors_origins: str = "http://127.0.0.1:5173,http://localhost:5173"

    # 鉴权：HMAC 无状态令牌，生产环境必须通过 AUTH_SECRET 覆盖
    auth_secret: str = "dfsils-dev-secret-change-me"
    auth_token_ttl_hours: int = 72
    admin_usernames: str = ""

    # 日志：JSON 行日志级别与请求日志开关
    log_level: str = "INFO"
    request_log: bool = True

    # SITL 桥接：监听 MAVLink UDP，超时无数据时自动回放内置样例
    sitl_enabled: bool = True
    sitl_bind_host: str = "127.0.0.1"
    sitl_bind_port: int = 14560
    sitl_stream_hz: float = 5.0
    sitl_idle_timeout_seconds: float = 3.0
    # 为空时使用内置样例；可指向录制出来的 JSONL
    sitl_replay_file: str = ""
    # 非空时把实时遥测录到该 JSONL（相对路径基于后端工作目录）
    sitl_record_file: str = ""

    # 真机孪生数据流：把 twin 日志按 1:1 时间轴广播到 WebSocket
    twin_enabled: bool = True
    # 真机日志目录：扫描其中所有非空 *.jsonl，默认接入 F:\jianmo\runs
    twin_log_dir: str = r"F:\jianmo\runs"
    # 指定单份日志时优先级最高；为空则按目录扫描
    twin_log_file: str = ""
    # 回放倍速：1.0 为原速，调小可放慢观察
    twin_stream_speed: float = 1.0

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def admin_username_set(self) -> set[str]:
        return {name.strip() for name in self.admin_usernames.split(",") if name.strip()}


@lru_cache
def get_settings() -> Settings:
    return Settings()
