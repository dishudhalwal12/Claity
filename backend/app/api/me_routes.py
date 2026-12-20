"""Authenticated per-user saved library endpoints (/api/me/*)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from ..db import UserSavedScan, get_session
from ..schemas import SaveScanRequest, SavedScanItem, SavedScansResponse
from ..services.auth import VerifiedUser, require_user
from ..services.rate_limit import enforce_rate_limit

me_router = APIRouter(prefix="/api/me", tags=["me"])


def _rl_me(request: Request) -> None:
    enforce_rate_limit(request, "me")


def _to_item(row: UserSavedScan) -> SavedScanItem:
    return SavedScanItem(
        id=row.id,
        scan_id=row.scan_id,
        collection=row.collection,
        headline=row.headline,
        source=row.source or "",
        channel=row.channel or "youtube",
        risk_score=int(row.risk_score or 0),
        verdict=row.verdict or "",
        payload=row.payload if isinstance(row.payload, dict) else {},
        created_at=row.created_at.isoformat() if row.created_at else "",
    )


@me_router.get("/saved", response_model=SavedScansResponse)
def list_saved_scans(
    collection: str | None = None,
    limit: int = Query(default=200, ge=1, le=500),
    user: VerifiedUser = Depends(require_user),
    db: Session = Depends(get_session),
    _rl: None = Depends(_rl_me),
) -> SavedScansResponse:
    query = db.query(UserSavedScan).filter(UserSavedScan.uid == user.uid)
    if collection:
        query = query.filter(UserSavedScan.collection == collection)
    rows = query.order_by(UserSavedScan.id.desc()).limit(limit).all()
    items = [_to_item(r) for r in rows]
    return SavedScansResponse(items=items, total=len(items))


@me_router.post("/saved", response_model=SavedScanItem, status_code=201)
def create_saved_scan(
    req: SaveScanRequest,
    user: VerifiedUser = Depends(require_user),
    db: Session = Depends(get_session),
    _rl: None = Depends(_rl_me),
) -> SavedScanItem:
    row = UserSavedScan(
        uid=user.uid,
        scan_id=req.scan_id,
        collection=req.collection,
        headline=req.headline,
        source=req.source,
        channel=req.channel,
        risk_score=req.risk_score,
        verdict=req.verdict,
        payload=req.payload,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _to_item(row)


@me_router.delete("/saved/{item_id}")
def delete_saved_scan(
    item_id: int,
    user: VerifiedUser = Depends(require_user),
    db: Session = Depends(get_session),
    _rl: None = Depends(_rl_me),
) -> dict[str, int]:
    row = db.query(UserSavedScan).filter(UserSavedScan.id == item_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Saved item not found.")
    if row.uid != user.uid:
        raise HTTPException(status_code=403, detail="Forbidden: cannot modify another user's saved item.")
    db.delete(row)
    db.commit()
    return {"deleted": item_id}
