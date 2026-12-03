from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.database import get_db
from app.models import KnowledgeNode
from app.schemas.knowledge import (
    KnowledgeChainCauseOut,
    KnowledgeChainNodeOut,
    KnowledgeChainOut,
    KnowledgeChainsOut,
    KnowledgeCitationOut,
    KnowledgeGraphGroupOut,
    KnowledgeGraphNodeOut,
    KnowledgeGraphOut,
    KnowledgeLinkedNodeOut,
    KnowledgeLinksOut,
    KnowledgeNodeDetailOut,
    KnowledgeNodeOut,
    KnowledgeSearchOut,
)
from app.services.knowledge_links import chain_overview, resolve_links
from app.services.knowledge_search import resolve_citation, search_knowledge_with_mode

router = APIRouter(prefix="/api/knowledge", tags=["knowledge"])


@router.get("", response_model=list[KnowledgeNodeOut])
def list_nodes(
    category: str | None = Query(default=None, description="HARDWARE / PROTOCOL / CODE"),
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
) -> list[KnowledgeNode]:
    stmt = select(KnowledgeNode).where(KnowledgeNode.status == "PUBLISHED")
    if category:
        stmt = stmt.where(KnowledgeNode.category == category.upper())
    stmt = stmt.order_by(KnowledgeNode.difficulty, KnowledgeNode.id).limit(limit)
    return list(db.scalars(stmt))


@router.get("/search", response_model=KnowledgeSearchOut)
def search_nodes(
    q: str = Query(min_length=1, max_length=200, description="检索词"),
    limit: int = Query(default=8, ge=1, le=20),
    db: Session = Depends(get_db),
) -> KnowledgeSearchOut:
    """知识库检索（设计文档 5.1）：返回节点摘要、命中片段与来源链接。"""
    hits, rag_mode = search_knowledge_with_mode(db, q, limit=limit)
    return KnowledgeSearchOut(query=q, total=len(hits), rag_mode=rag_mode, hits=hits)


@router.get("/citations/{chunk_id}", response_model=KnowledgeCitationOut)
def get_citation(chunk_id: str, db: Session = Depends(get_db)) -> KnowledgeCitationOut:
    """引用回溯：按 chunk_id 返回片段所在章节、字符偏移与前后文。"""
    citation = resolve_citation(db, chunk_id)
    if citation is None:
        raise HTTPException(status_code=404, detail=f"引用片段 {chunk_id} 不存在或已失效")
    return KnowledgeCitationOut(**citation)


@router.get("/graph", response_model=KnowledgeGraphOut)
def get_graph(
    category: str | None = Query(default=None, description="HARDWARE / PROTOCOL / CODE"),
    db: Session = Depends(get_db),
) -> KnowledgeGraphOut:
    """已发布知识点的图谱视图（设计文档 2.11 / 3.2）。

    只暴露 PUBLISHED 节点，附带 modelAnchor 与关联的 quiz / 面试题 id，
    并按分类汇总锚点覆盖情况；未匹配 3D 部件的节点 modelAnchor 为空。
    """
    stmt = (
        select(KnowledgeNode)
        .where(KnowledgeNode.status == "PUBLISHED")
        .options(
            selectinload(KnowledgeNode.quizzes),
            selectinload(KnowledgeNode.interview_questions),
        )
        .order_by(KnowledgeNode.category, KnowledgeNode.difficulty, KnowledgeNode.id)
    )
    if category:
        stmt = stmt.where(KnowledgeNode.category == category.upper())
    nodes = list(db.scalars(stmt))

    groups: dict[str, KnowledgeGraphGroupOut] = {}
    graph_nodes: list[KnowledgeGraphNodeOut] = []
    for node in nodes:
        anchored = node.model_anchor is not None
        group = groups.setdefault(
            node.category, KnowledgeGraphGroupOut(category=node.category, total=0, anchored=0)
        )
        group.total += 1
        group.anchored += int(anchored)
        graph_nodes.append(
            KnowledgeGraphNodeOut(
                id=node.id,
                title=node.title,
                category=node.category,
                difficulty=node.difficulty,
                model_anchor=node.model_anchor,
                quiz_ids=[quiz.id for quiz in node.quizzes],
                interview_question_ids=[question.id for question in node.interview_questions],
                source_url=node.source_url,
            )
        )

    return KnowledgeGraphOut(
        total=len(graph_nodes),
        anchored=sum(1 for item in graph_nodes if item.model_anchor is not None),
        groups=sorted(groups.values(), key=lambda item: item.category),
        nodes=graph_nodes,
    )


@router.get("/link-chains", response_model=KnowledgeChainsOut)
def get_link_chains(db: Session = Depends(get_db)) -> KnowledgeChainsOut:
    """排查链总览：按现象列出原因与处置，供知识库的「排查链」视图使用。"""
    chains = chain_overview(db)
    return KnowledgeChainsOut(
        total=len(chains),
        chains=[
            KnowledgeChainOut(
                id=chain["id"],
                symptom=KnowledgeChainNodeOut(**chain["symptom"]),
                causes=[
                    KnowledgeChainCauseOut(
                        **{key: value for key, value in cause.items() if key != "actions"},
                        actions=[
                            KnowledgeChainNodeOut(**action) for action in cause["actions"]
                        ],
                    )
                    for cause in chain["causes"]
                ],
            )
            for chain in chains
        ],
    )


@router.get("/{node_id}", response_model=KnowledgeNodeDetailOut)
def get_node(node_id: str, db: Session = Depends(get_db)) -> KnowledgeNode:
    stmt = (
        select(KnowledgeNode)
        .where(KnowledgeNode.id == node_id, KnowledgeNode.status == "PUBLISHED")
        .options(
            selectinload(KnowledgeNode.quizzes),
            selectinload(KnowledgeNode.interview_questions),
        )
    )
    node = db.scalar(stmt)
    if node is None:
        raise HTTPException(status_code=404, detail=f"知识点 {node_id} 不存在或未发布")
    return node


@router.get("/{node_id}/links", response_model=KnowledgeLinksOut)
def get_node_links(node_id: str, db: Session = Depends(get_db)) -> KnowledgeLinksOut:
    """现象 ↔ 原因 ↔ 处置 双向链接。

    有向边存一份，两个方向都展开：现象能看到原因与处置，
    处置也能反查原因与现象；间接关系用 hops=2 标注。
    """
    links = resolve_links(db, node_id)
    if links is None:
        raise HTTPException(status_code=404, detail=f"知识点 {node_id} 不存在或未发布")
    return KnowledgeLinksOut(
        node_id=links["node_id"],
        roles=links["roles"],
        symptoms=[KnowledgeLinkedNodeOut(**item) for item in links["symptoms"]],
        causes=[KnowledgeLinkedNodeOut(**item) for item in links["causes"]],
        actions=[KnowledgeLinkedNodeOut(**item) for item in links["actions"]],
        related=[KnowledgeLinkedNodeOut(**item) for item in links["related"]],
    )
