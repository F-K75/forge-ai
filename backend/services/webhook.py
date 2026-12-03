import asyncio
import json
import hmac
import hashlib
from typing import Dict, Any
from core.models import utcnow

import httpx

from core.config import get_settings
from core.database import get_db, get_redis
from core.encryption import cipher
from core.security import validate_webhook_url

settings = get_settings()


async def deliver_webhook(url: str, payload: Dict[str, Any], secret: str) -> bool:
    """Deliver a webhook to a URL with HMAC signature.

    Re-validates the URL against SSRF at delivery time (not just at creation
    time) since DNS can change between when a webhook is registered and when
    it's actually delivered.
    """
    valid, _error = await validate_webhook_url(url)
    if not valid:
        return False

    timestamp = str(int(utcnow().timestamp()))
    body = json.dumps(payload, separators=(",", ":"))

    signature = hmac.new(
        secret.encode(),
        f"{timestamp}.{body}".encode(),
        hashlib.sha256
    ).hexdigest()

    headers = {
        "Content-Type": "application/json",
        "X-Forge-Timestamp": timestamp,
        "X-Forge-Signature": f"v1={signature}",
    }

    try:
        async with httpx.AsyncClient(timeout=30.0, follow_redirects=False) as client:
            response = await client.post(url, data=body, headers=headers)
            return response.status_code in (200, 201, 204)
    except Exception:
        return False


def signing_secret(stored: str, encrypted: bool) -> str:
    """Return the plaintext signing secret for a stored webhook secret.

    Secrets are Fernet-encrypted at rest (``secret_encrypted: True``); rows
    created before that (and not yet migrated) hold plaintext. Raises if an
    encrypted secret can't be decrypted rather than signing with ciphertext.
    """
    if not encrypted:
        return stored
    return cipher.decrypt(stored.encode()).decode()


async def queue_webhook_delivery(
    user_id: str,
    event_type: str,
    payload: Dict[str, Any]
) -> None:
    """Queue webhook for delivery via background worker."""
    redis = await get_redis()
    db = await get_db()
    
    # Get user webhooks
    webhooks = await db.webhooks.find({"user_id": user_id, "active": True}).to_list(10)
    
    for webhook in webhooks:
        queue_item = {
            "id": f"wh_{utcnow().timestamp()}",
            "webhook_id": webhook["id"],
            "url": webhook["url"],
            # Stored form (ciphertext) only: the plaintext never sits in Redis;
            # it's decrypted by the worker right before signing.
            "secret": webhook["secret"],
            "secret_encrypted": bool(webhook.get("secret_encrypted")),
            "event_type": event_type,
            "payload": payload,
            "attempts": 0,
            "max_attempts": 3,
            # ISO string, not a datetime: this dict goes straight through
            # json.dumps below, which cannot serialize datetime objects. The
            # queue consumer reads created_at back as a string.
            "created_at": utcnow().isoformat(),
        }
        await redis.lpush("webhook_queue", json.dumps(queue_item))


async def process_webhook_queue() -> None:
    """Process webhook delivery queue - should run as background worker."""
    redis = await get_redis()
    
    while True:
        try:
            item_json = await redis.brpop("webhook_queue", timeout=10)
            if not item_json:
                continue
            
            item = json.loads(item_json[1])
            success = await deliver_webhook(
                item["url"],
                item["payload"],
                signing_secret(item["secret"], item.get("secret_encrypted", False)),
            )
            
            if not success:
                item["attempts"] += 1
                if item["attempts"] < item["max_attempts"]:
                    await redis.lpush("webhook_queue", json.dumps(item))
        except Exception:
            await asyncio.sleep(1)


def init_webhook_worker():
    """Initialize webhook delivery worker."""
    asyncio.create_task(process_webhook_queue())