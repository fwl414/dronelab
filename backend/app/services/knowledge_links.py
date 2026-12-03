"""知识库故障排查链：现象 ↔ 原因 ↔ 处置 的双向展开。

库里只存有向边（现象→原因、原因→处置），这里把两个方向都展开：

- 现象页：直接给出原因，并沿原因再看一跳拿到处置（hops=2）；
- 原因页：同时给出上游现象与下游处置；
- 处置页：直接给出原因，并沿原因反查现象（hops=2）。

只暴露 PUBLISHED 节点，未发布或已删除的节点不会出现在结果里。
"""

from __future__ import annotations

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models.knowledge import (
    LINK_CAUSE_ACTION,
    LINK_RELATED,
    LINK_SYMPTOM_CAUSE,
    KnowledgeLink,
    KnowledgeNode,
)

ROLE_SYMPTOM = "SYMPTOM"
ROLE_CAUSE = "CAUSE"
ROLE_ACTION = "ACTION"
# 展示顺序固定为 现象 → 原因 → 处置，前端不需要再排序
ROLE_ORDER = (ROLE_SYMPTOM, ROLE_CAUSE, ROLE_ACTION)


def _links_touching(db: Session, node_id: str) -> list[KnowledgeLink]:
    # 按 id 排序保证同一份数据每次返回的顺序一致，前端列表不会跳动
    return list(
        db.scalars(
            select(KnowledgeLink)
            .where(or_(KnowledgeLink.from_id == node_id, KnowledgeLink.to_id == node_id))
            .order_by(KnowledgeLink.id)
        )
    )


def _links_from(db: Session, node_ids: list[str], relation: str) -> list[KnowledgeLink]:
    if not node_ids:
        return []
    return list(
        db.scalars(
            select(KnowledgeLink)
            .where(KnowledgeLink.from_id.in_(node_ids), KnowledgeLink.relation == relation)
            .order_by(KnowledgeLink.id)
        )
    )


def _links_to(db: Session, node_ids: list[str], relation: str) -> list[KnowledgeLink]:
    if not node_ids:
        return []
    return list(
        db.scalars(
            select(KnowledgeLink)
            .where(KnowledgeLink.to_id.in_(node_ids), KnowledgeLink.relation == relation)
            .order_by(KnowledgeLink.id)
        )
    )


def _published(db: Session, node_ids: set[str]) -> dict[str, KnowledgeNode]:
    if not node_ids:
        return {}
    nodes = db.scalars(
        select(KnowledgeNode).where(
            KnowledgeNode.id.in_(node_ids), KnowledgeNode.status == "PUBLISHED"
        )
    )
    return {node.id: node for node in nodes}


class _Collector:
    """按 id 去重并保留首次出现，避免同一节点在多条路径上重复出现。"""

    def __init__(self) -> None:
        self._order: list[str] = []
        self._hops: dict[str, int] = {}

    def add(self, node_id: str, hops: int) -> None:
        if node_id in self._hops:
            self._hops[node_id] = min(self._hops[node_id], hops)
            return
        self._order.append(node_id)
        self._hops[node_id] = hops

    def ids(self) -> list[str]:
        return list(self._order)

    def hops(self, node_id: str) -> int:
        return self._hops[node_id]

    def drop(self, node_id: str) -> None:
        """剔除自身，避免异常数据里的自环把节点显示成自己的邻居。"""
        if node_id in self._hops:
            self._order.remove(node_id)
            del self._hops[node_id]


def _dump(collector: _Collector, nodes: dict[str, KnowledgeNode]) -> list[dict]:
    items: list[dict] = []
    for node_id in collector.ids():
        node = nodes.get(node_id)
        if node is None:
            # 邻居未发布或已删除：静默跳过，不把半条链路展示给学员
            continue
        items.append(
            {
                "id": node.id,
                "title": node.title,
                "category": node.category,
                "difficulty": node.difficulty,
                "hops": collector.hops(node_id),
            }
        )
    return items


def resolve_links(db: Session, node_id: str) -> dict | None:
    """返回 {node_id, roles, symptoms, causes, actions, related}；节点不存在或未发布返回 None。"""
    node = db.get(KnowledgeNode, node_id)
    if node is None or node.status != "PUBLISHED":
        return None

    touching = _links_touching(db, node_id)
    # 用有序列表而不是集合：列表顺序决定展示顺序，集合在 Python 里不稳定
    out_symptom_cause: list[str] = []
    in_symptom_cause: list[str] = []
    out_cause_action: list[str] = []
    in_cause_action: list[str] = []
    related_ids: list[str] = []

    for link in touching:
        if link.relation == LINK_SYMPTOM_CAUSE:
            if link.from_id == node_id and link.to_id not in out_symptom_cause:
                out_symptom_cause.append(link.to_id)
            elif link.to_id == node_id and link.from_id not in in_symptom_cause:
                in_symptom_cause.append(link.from_id)
        elif link.relation == LINK_CAUSE_ACTION:
            if link.from_id == node_id and link.to_id not in out_cause_action:
                out_cause_action.append(link.to_id)
            elif link.to_id == node_id and link.from_id not in in_cause_action:
                in_cause_action.append(link.from_id)
        elif link.relation == LINK_RELATED:
            other = link.to_id if link.from_id == node_id else link.from_id
            if other not in related_ids:
                related_ids.append(other)

    symptoms = _Collector()
    causes = _Collector()
    actions = _Collector()

    # 直接关系
    for cause_id in out_symptom_cause:
        causes.add(cause_id, 1)
    for symptom_id in in_symptom_cause:
        symptoms.add(symptom_id, 1)
    for action_id in out_cause_action:
        actions.add(action_id, 1)
    for cause_id in in_cause_action:
        causes.add(cause_id, 1)

    # 两跳：现象 → 原因 → 处置
    for link in _links_from(db, out_symptom_cause, LINK_CAUSE_ACTION):
        actions.add(link.to_id, 2)
    # 两跳：处置 → 原因 → 现象
    for link in _links_to(db, in_cause_action, LINK_SYMPTOM_CAUSE):
        symptoms.add(link.from_id, 2)

    roles = []
    if out_symptom_cause:
        roles.append(ROLE_SYMPTOM)
    if in_symptom_cause or out_cause_action:
        roles.append(ROLE_CAUSE)
    if in_cause_action:
        roles.append(ROLE_ACTION)
    roles.sort(key=ROLE_ORDER.index)

    # 自己永远不出现在邻居列表里（自环或异常数据）
    for collector in (symptoms, causes, actions):
        collector.drop(node_id)

    # 原理类知识点只挂在「相关」里，不参与现象 / 原因 / 处置的分组
    related = _Collector()
    linked_ids = set(symptoms.ids()) | set(causes.ids()) | set(actions.ids())
    for related_id in related_ids:
        if related_id != node_id and related_id not in linked_ids:
            related.add(related_id, 1)

    neighbor_ids = linked_ids | set(related.ids())
    nodes = _published(db, neighbor_ids)

    return {
        "node_id": node_id,
        "roles": roles,
        "symptoms": _dump(symptoms, nodes),
        "causes": _dump(causes, nodes),
        "actions": _dump(actions, nodes),
        "related": _dump(related, nodes),
    }


def chain_overview(db: Session) -> list[dict]:
    """所有以「现象」为起点的排查链，供知识库总览视图使用。

    结构：现象 → 原因列表 → 每个原因下的处置列表；未发布节点不出现。
    """
    nodes = {
        node.id: node
        for node in db.scalars(
            select(KnowledgeNode).where(KnowledgeNode.status == "PUBLISHED")
        )
    }
    links = list(db.scalars(select(KnowledgeLink).order_by(KnowledgeLink.id)))

    symptom_causes: dict[str, list[str]] = {}
    cause_actions: dict[str, list[str]] = {}
    for link in links:
        if link.from_id not in nodes or link.to_id not in nodes:
            continue
        if link.relation == LINK_SYMPTOM_CAUSE:
            symptom_causes.setdefault(link.from_id, []).append(link.to_id)
        elif link.relation == LINK_CAUSE_ACTION:
            cause_actions.setdefault(link.from_id, []).append(link.to_id)

    chains: list[dict] = []
    for symptom_id, cause_ids in symptom_causes.items():
        symptom = nodes[symptom_id]
        causes = []
        for cause_id in dict.fromkeys(cause_ids):
            actions = [
                {
                    "id": action_id,
                    "title": nodes[action_id].title,
                    "category": nodes[action_id].category,
                    "difficulty": nodes[action_id].difficulty,
                }
                for action_id in dict.fromkeys(cause_actions.get(cause_id, []))
            ]
            causes.append(
                {
                    "id": cause_id,
                    "title": nodes[cause_id].title,
                    "category": nodes[cause_id].category,
                    "difficulty": nodes[cause_id].difficulty,
                    "actions": actions,
                }
            )
        chains.append(
            {
                "id": f"chain_{symptom_id}",
                "symptom": {
                    "id": symptom_id,
                    "title": symptom.title,
                    "category": symptom.category,
                    "difficulty": symptom.difficulty,
                },
                "causes": causes,
            }
        )

    chains.sort(key=lambda item: (item["symptom"]["category"], item["symptom"]["id"]))
    return chains


def troubleshooting_for(db: Session, node_id: str) -> dict | None:
    """取某个知识点的排查线索，供导师引用 / 面试依据复用。

    只返回现象 / 原因 / 处置，不带 related，避免把原理节点混进排查建议；
    没有任何链路时返回 None，调用方据此隐藏整块。
    """
    links = resolve_links(db, node_id)
    if links is None:
        return None
    if not (links["symptoms"] or links["causes"] or links["actions"]):
        return None
    return {
        "node_id": node_id,
        "roles": links["roles"],
        "symptoms": links["symptoms"],
        "causes": links["causes"],
        "actions": links["actions"],
    }


__all__ = [
    "ROLE_SYMPTOM",
    "ROLE_CAUSE",
    "ROLE_ACTION",
    "ROLE_ORDER",
    "chain_overview",
    "resolve_links",
    "troubleshooting_for",
]
