"""run 目录读写：每个阶段一份产物文件，支持断点重跑。"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Iterable, TypeVar

from pydantic import BaseModel

T = TypeVar("T", bound=BaseModel)


def write_json(path: Path, payload: dict | BaseModel) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    data = payload.model_dump(by_alias=True) if isinstance(payload, BaseModel) else payload
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def read_json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def write_jsonl(path: Path, items: Iterable[BaseModel | dict]) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    count = 0
    with path.open("w", encoding="utf-8", newline="\n") as handle:
        for item in items:
            data = item.model_dump(by_alias=True) if isinstance(item, BaseModel) else item
            handle.write(json.dumps(data, ensure_ascii=False) + "\n")
            count += 1
    return count


def read_jsonl(path: Path, model: type[T]) -> list[T]:
    if not path.exists():
        return []
    items: list[T] = []
    with path.open("r", encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                items.append(model.model_validate(json.loads(line)))
    return items
