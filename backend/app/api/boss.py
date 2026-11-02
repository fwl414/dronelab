"""Boss 战接口：综合测验题目、判卷与通关记账。"""

from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models import ActionLog, User
from app.schemas.boss import (
    BossAttemptIn,
    BossAttemptOut,
    BossOut,
    BossProfileOut,
    BossQuestionOut,
    BossQuestionResultOut,
    BossStateOut,
)
from app.services.boss import (
    BOSS_ATTEMPT_ACTION,
    BOSS_CLEAR_ACTION,
    BOSS_CLEAR_BONUS_XP,
    BOSS_ID,
    BOSS_PASS_LINE,
    BOSS_SESSION_ID,
    BOSS_XP_PER_CORRECT,
    boss_profile,
    boss_state,
    judge_attempt,
    pick_questions,
    question_payload,
)

router = APIRouter(prefix="/api/game/boss", tags=["boss"])


def _require_user(db: Session, user_id: str) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail=f"用户 {user_id} 不存在")
    return user


def _state_out(state: dict) -> BossStateOut:
    cleared_at = state["cleared_at"]
    return BossStateOut(
        defeated=state["defeated"],
        attempts=state["attempts"],
        best_score=state["best_score"],
        cleared_at=cleared_at.isoformat() if cleared_at else None,
    )


@router.get("", response_model=BossOut)
def get_boss(
    user_id: str | None = Query(default=None, description="带用户时返回其通关状态"),
    db: Session = Depends(get_db),
) -> BossOut:
    if user_id is not None:
        _require_user(db, user_id)

    quizzes = pick_questions(db)
    state = boss_state(db, user_id) if user_id else {
        "defeated": False,
        "attempts": 0,
        "best_score": 0,
        "cleared_at": None,
    }

    return BossOut(
        boss=BossProfileOut(**boss_profile()),
        questions=[BossQuestionOut(**question_payload(quiz)) for quiz in quizzes],
        state=_state_out(state),
        available=bool(quizzes),
        message=None if quizzes else "题库暂无已发布题目，无法组建 Boss 关。",
    )


@router.post("/attempt", response_model=BossAttemptOut)
def submit_boss_attempt(payload: BossAttemptIn, db: Session = Depends(get_db)) -> BossAttemptOut:
    if payload.boss_id != BOSS_ID:
        raise HTTPException(status_code=404, detail=f"Boss {payload.boss_id} 不存在")
    user = _require_user(db, payload.user_id)

    quizzes = pick_questions(db)
    if not quizzes:
        raise HTTPException(status_code=409, detail="题库暂无已发布题目，无法开战")

    expected_ids = [quiz.id for quiz in quizzes]
    answer_ids = [answer.quiz_id for answer in payload.answers]
    if len(set(answer_ids)) != len(answer_ids):
        raise HTTPException(status_code=422, detail="同一道题不能重复作答")
    missing = set(expected_ids) - set(answer_ids)
    if missing:
        raise HTTPException(status_code=422, detail=f"还有 {len(missing)} 道题未作答")
    unknown = set(answer_ids) - set(expected_ids)
    if unknown:
        raise HTTPException(status_code=422, detail=f"题目 {sorted(unknown)[0]} 不属于本场 Boss")

    for answer in payload.answers:
        quiz = next(item for item in quizzes if item.id == answer.quiz_id)
        if answer.selected_index >= len(quiz.options):
            raise HTTPException(
                status_code=422,
                detail=f"题目 {quiz.id} 的选项下标超出范围（共 {len(quiz.options)} 项）",
            )

    details, correct_count = judge_attempt(
        quizzes, [answer.model_dump() for answer in payload.answers]
    )
    total = len(quizzes)
    score = round(correct_count / total * 100)
    passed = score >= BOSS_PASS_LINE

    previous = boss_state(db, user.id)
    first_clear = passed and not previous["defeated"]

    xp_awarded = correct_count * BOSS_XP_PER_CORRECT
    bonus_xp = BOSS_CLEAR_BONUS_XP if first_clear else 0
    xp_awarded += bonus_xp
    user.xp += xp_awarded

    db.add(
        ActionLog(
            id=f"log_{uuid4().hex[:10]}",
            user_id=user.id,
            session_id=BOSS_SESSION_ID,
            action_type=BOSS_ATTEMPT_ACTION,
            payload={
                "bossId": BOSS_ID,
                "score": score,
                "correctCount": correct_count,
                "total": total,
                "passed": passed,
                "xpAwarded": xp_awarded,
            },
        )
    )
    if passed:
        db.add(
            ActionLog(
                id=f"log_{uuid4().hex[:10]}",
                user_id=user.id,
                session_id=BOSS_SESSION_ID,
                action_type=BOSS_CLEAR_ACTION,
                payload={"bossId": BOSS_ID, "score": score, "firstClear": first_clear},
            )
        )
    db.commit()

    best_score = max(previous["best_score"], score)
    if first_clear:
        feedback = f"Boss 通关！正确率 {score}%，额外奖励 {BOSS_CLEAR_BONUS_XP} XP。"
    elif passed:
        feedback = f"本次正确率 {score}%，Boss 已通关过，不再发放通关奖励。"
    else:
        feedback = f"正确率 {score}%，未达到 {BOSS_PASS_LINE}% 通关线，对照解析再试一次。"

    return BossAttemptOut(
        boss_id=BOSS_ID,
        score=score,
        correct_count=correct_count,
        total=total,
        pass_line=BOSS_PASS_LINE,
        passed=passed,
        first_clear=first_clear,
        defeated=previous["defeated"] or passed,
        best_score=best_score,
        xp_awarded=xp_awarded,
        bonus_xp=bonus_xp,
        details=[BossQuestionResultOut(**detail) for detail in details],
        feedback=feedback,
    )
