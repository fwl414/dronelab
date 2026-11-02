from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models import User
from app.schemas.room import RoomCreate, RoomOut
from app.services import room

router = APIRouter(tags=["rooms"])


@router.post("/api/rooms", response_model=RoomOut, status_code=201)
async def create_room(
    payload: RoomCreate,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> RoomOut:
    return room.create_room(db, user, payload)


@router.get("/api/rooms/{room_id}", response_model=RoomOut)
async def get_room(room_id: str, db: Session = Depends(get_db)) -> RoomOut:
    return room.room_out(db, room.get_match(db, room_id))


@router.post("/api/rooms/{room_id}/join", response_model=RoomOut)
async def join_room(
    room_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> RoomOut:
    return room.join_room(db, user, room_id)


@router.post("/api/rooms/{room_id}/start", response_model=RoomOut)
async def start_room(
    room_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
) -> RoomOut:
    return room.start_room(db, user, room_id)
