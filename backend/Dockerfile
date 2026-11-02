FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements.txt ./
RUN pip install -r requirements.txt

COPY app ./app
COPY pipeline ./pipeline
COPY alembic.ini ./
COPY alembic ./alembic

# 容器内不自动建表，启动前统一执行迁移
ENV AUTO_CREATE_TABLES=false

# SQLite 数据落在独立卷，重建容器不丢数据
ENV DATABASE_URL=sqlite:////data/dfsils.db
RUN mkdir -p /data
VOLUME ["/data"]

EXPOSE 8000
CMD ["sh", "-c", "alembic upgrade head && exec python -m uvicorn app.main:app --host 0.0.0.0 --port 8000"]
