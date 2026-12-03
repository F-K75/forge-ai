from fastapi import APIRouter, HTTPException, Depends, Request
from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime
import secrets

from core.models import User, PaginationParams, utcnow
from core.database import get_db, paginated_query
from core.security import validate_webhook_url
from core.audit import record_audit_log
from core.encryption import encrypt_field
from api.auth import get_current_user

router = APIRouter(prefix="/webhooks", tags=["webhooks"])


class WebhookCreateRequest(BaseModel):
    url: str
    events: List[str] = []  # e.g., ["build.completed", "build.failed"]
    active: bool = True


class WebhookResponse(BaseModel):
    id: str
    url: str
    events: List[str]
    active: bool
    created_at: datetime
    last_triggered: Optional[datetime]


class WebhookCreateResponse(WebhookResponse):
    """Returned by POST /webhooks/ only: the one time the signing secret is
    shown, so the receiver can verify X-Forge-Signature. Every other
    endpoint uses WebhookResponse, which has no `secret` field at all --
    01e9aa3 put an optional `secret` on WebhookResponse itself, which made
    every list item carry "secret": null."""
    secret: str


class PaginatedWebhooks(BaseModel):
    webhooks: List[WebhookResponse]
    total: int
    page: int
    per_page: int
    total_pages: int


def _generate_secret() -> str:
    """Generate webhook signing secret."""
    return secrets.token_urlsafe(32)


@router.post("/", response_model=WebhookCreateResponse)
async def create_webhook(
    req: WebhookCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user)
):
    valid, error = await validate_webhook_url(req.url)
    if not valid:
        raise HTTPException(status_code=400, detail=error)

    db = await get_db()

    # The plaintext is returned exactly once (below); at rest it is stored
    # Fernet-encrypted and only decrypted when a delivery is signed.
    signing_secret = _generate_secret()
    webhook = {
        "id": f"wh_{secrets.token_urlsafe(16)}",
        "user_id": current_user.id,
        "url": req.url,
        "secret": encrypt_field(signing_secret),
        "secret_encrypted": True,
        "events": req.events,
        "active": req.active,
        "created_at": utcnow(),
        "last_triggered": None,
    }
    
    await db.webhooks.insert_one(webhook)
    await record_audit_log(
        db, request, current_user, "create_webhook", "webhook",
        resource_id=webhook["id"],
        changes={"url": req.url, "events": req.events, "active": req.active},
    )
    
    return WebhookCreateResponse(
        id=webhook["id"],
        url=webhook["url"],
        events=webhook["events"],
        active=webhook["active"],
        created_at=webhook["created_at"],
        last_triggered=None,
        secret=signing_secret,
    )


@router.get("/", response_model=PaginatedWebhooks)
async def list_webhooks(
    current_user: User = Depends(get_current_user),
    params: PaginationParams = Depends(),
):
    db = await get_db()
    result = await paginated_query(
        db.webhooks,
        {"user_id": current_user.id},
        page=params.page,
        per_page=params.per_page,
        sort=[("created_at", -1)],
        projection={"_id": 0, "secret": 0, "secret_encrypted": 0},
    )
    return PaginatedWebhooks(
        webhooks=result.items,
        total=result.total,
        page=result.page,
        per_page=result.per_page,
        total_pages=result.total_pages,
    )


@router.delete("/{webhook_id}")
async def delete_webhook(webhook_id: str, request: Request, current_user: User = Depends(get_current_user)):
    db = await get_db()
    result = await db.webhooks.delete_one({"id": webhook_id, "user_id": current_user.id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Webhook not found")
    await record_audit_log(
        db, request, current_user, "delete_webhook", "webhook",
        resource_id=webhook_id,
    )
    return {"ok": True}