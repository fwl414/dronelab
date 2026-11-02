"""面试历史与统计：全部从 InterviewSession 真实记录汇总，不补零、不推断缺失场次。"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import InterviewSession
from app.services.interview_scoring import WEIGHTS, build_report

GRADE_ORDER = ("优秀", "良好", "合格", "待提升")


def _scored_turns(session: InterviewSession) -> bool:
    return any(turn.get("score") is not None for turn in (session.turns or []))


def history_items(db: Session, user_id: str, limit: int = 50) -> list[dict]:
    sessions = list(
        db.scalars(
            select(InterviewSession)
            .where(InterviewSession.user_id == user_id)
            .order_by(InterviewSession.created_at.desc())
            .limit(limit)
        )
    )

    items: list[dict] = []
    for session in sessions:
        # 中止会话也保留报告，已答题目仍然计入；未答过的中止会话不编造分数
        if session.status == "FINISHED" or (
            session.status == "ABORTED" and _scored_turns(session)
        ):
            report = build_report(db, session)
        else:
            report = None
        turns = session.turns or []
        items.append(
            {
                "id": session.id,
                "job_role": session.job_role,
                "status": session.status,
                "question_total": len(session.question_ids or []),
                "answered": sum(1 for turn in turns if turn.get("score") is not None),
                "skipped_count": sum(1 for turn in turns if turn.get("status") == "SKIPPED"),
                "total_score": report["totalScore"] if report else None,
                "grade": report["grade"] if report else None,
                "weak_count": len(report["weakNodes"]) if report else 0,
                "scoring_mode": report["scoringMode"] if report else None,
                "created_at": session.created_at,
                "finished_at": session.finished_at,
            }
        )
    return items


def build_stats(db: Session, user_id: str) -> dict:
    sessions = list(
        db.scalars(
            select(InterviewSession).where(InterviewSession.user_id == user_id)
        )
    )
    finished = [session for session in sessions if session.status == "FINISHED"]
    aborted = [session for session in sessions if session.status == "ABORTED"]
    reports = {
        session.id: build_report(db, session)
        for session in [*finished, *aborted]
        if _scored_turns(session)
    }
    scored = [session for session in [*finished, *aborted] if session.id in reports]

    total_sessions = len(sessions)
    finished_sessions = len(finished)
    aborted_sessions = len(aborted)
    in_progress = total_sessions - finished_sessions - aborted_sessions

    scores = [reports[session.id]["totalScore"] for session in scored]
    average = round(sum(scores) / len(scores), 1) if scores else None
    best = max(scores) if scores else None

    latest = None
    if scored:
        latest_session = max(
            scored,
            key=lambda session: session.finished_at or session.created_at,
        )
        latest = {
            "session_id": latest_session.id,
            "score": reports[latest_session.id]["totalScore"],
            "grade": reports[latest_session.id]["grade"],
            "finished_at": latest_session.finished_at or latest_session.created_at,
        }

    # 趋势按结束时间升序，便于前端画折线
    trend = [
        {
            "session_id": session.id,
            "score": reports[session.id]["totalScore"],
            "grade": reports[session.id]["grade"],
            "finished_at": session.finished_at or session.created_at,
        }
        for session in sorted(
            scored, key=lambda session: session.finished_at or session.created_at
        )
    ][-10:]

    dimension_averages = None
    if scored:
        dimension_averages = {
            name: round(
                sum(reports[session.id]["dimensions"].get(name, 0.0) for session in scored)
                / len(scored),
                3,
            )
            for name in WEIGHTS
        }

    grade_counts = {label: 0 for label in GRADE_ORDER}
    scoring_counts: dict[str, int] = {}
    low_evidence_total = 0
    weak_nodes: dict[str, dict] = {}

    for session in scored:
        report = reports[session.id]
        grade_counts[report["grade"]] = grade_counts.get(report["grade"], 0) + 1
        scoring_counts[report["scoringMode"]] = scoring_counts.get(report["scoringMode"], 0) + 1
        low_evidence_total += report["lowEvidenceCount"]
        for node in report["weakNodes"]:
            existing = weak_nodes.get(node["nodeId"])
            if existing is None:
                weak_nodes[node["nodeId"]] = {
                    "node_id": node["nodeId"],
                    "title": node["title"],
                    "category": node["category"],
                    "score": node["score"],
                    "count": 1,
                }
            else:
                existing["count"] += 1
                existing["score"] = min(existing["score"], node["score"])

    weak_list = sorted(weak_nodes.values(), key=lambda item: (-item["count"], item["score"]))

    return {
        "total_sessions": total_sessions,
        "finished_sessions": finished_sessions,
        "aborted_sessions": aborted_sessions,
        "in_progress_sessions": in_progress,
        "scored_sessions": len(scored),
        "average_score": average,
        "best_score": best,
        "latest": latest,
        "trend": trend,
        "dimension_averages": dimension_averages,
        "grade_counts": grade_counts,
        "scoring_mode_counts": scoring_counts,
        "low_evidence_total": low_evidence_total,
        "weak_nodes": weak_list[:6],
    }
