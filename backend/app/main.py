import os
import time
from datetime import datetime, timedelta, timezone
from typing import Optional

import redis
from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, HttpUrl, Field
from sqlalchemy.orm import Session

from app.database import Base, engine, get_db
from app.models import ClickEvent, ShortURL
from app.shortcode import generate_base62

Base.metadata.create_all(bind=engine)

app = FastAPI(title="URL Shortener API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")
try:
    redis_client = redis.from_url(REDIS_URL, decode_responses=True, socket_connect_timeout=1)
    redis_client.ping()
except Exception:
    redis_client = None

RATE_LIMIT_MAX = 30
RATE_LIMIT_WINDOW = 60
CACHE_TTL_SECONDS = 3600

def check_rate_limit(client_ip: str):
    if not redis_client:
        return
    key = f"rl:{client_ip}:{int(time.time() // RATE_LIMIT_WINDOW)}"
    count = redis_client.incr(key)
    if count == 1:
        redis_client.expire(key, RATE_LIMIT_WINDOW)
    if count > RATE_LIMIT_MAX:
        raise HTTPException(status_code=429, detail="Rate limit exceeded. Try again shortly.")

class ShortenRequest(BaseModel):
    target_url: HttpUrl
    custom_alias: Optional[str] = Field(default=None, min_length=3, max_length=32, pattern=r"^[a-zA-Z0-9_-]+$")
    expires_in_hours: Optional[int] = Field(default=None, ge=1, le=24 * 365)

class ShortenResponse(BaseModel):
    short_code: str
    short_url: str
    target_url: str
    expires_at: Optional[datetime] = None

@app.get("/api/health")
def health():
    return {"status": "ok", "redis_connected": redis_client is not None}

@app.post("/api/shorten", response_model=ShortenResponse, status_code=201)
def shorten_url(payload: ShortenRequest, request: Request, db: Session = Depends(get_db)):
    check_rate_limit(request.client.host if request.client else "unknown")

    if payload.custom_alias:
        if db.query(ShortURL).filter(ShortURL.short_code == payload.custom_alias).first():
            raise HTTPException(status_code=409, detail="Custom alias is already taken.")
        code = payload.custom_alias
    else:
        code = generate_base62(6)
        while db.query(ShortURL).filter(ShortURL.short_code == code).first():
            code = generate_base62(6)

    expires_at = None
    if payload.expires_in_hours:
        expires_at = datetime.now(timezone.utc) + timedelta(hours=payload.expires_in_hours)

    record = ShortURL(
        short_code=code,
        target_url=str(payload.target_url),
        expires_at=expires_at,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    if redis_client:
        ttl = int(payload.expires_in_hours * 3600) if payload.expires_in_hours else CACHE_TTL_SECONDS
        redis_client.setex(f"url:{code}", min(ttl, CACHE_TTL_SECONDS), record.target_url)

    base = str(request.base_url).rstrip("/")
    return ShortenResponse(
        short_code=record.short_code,
        short_url=f"{base}/{record.short_code}",
        target_url=record.target_url,
        expires_at=record.expires_at,
    )

@app.get("/api/urls")
def list_urls(db: Session = Depends(get_db)):
    rows = db.query(ShortURL).order_by(ShortURL.created_at.desc()).limit(50).all()
    return [
        {
            "short_code": r.short_code,
            "target_url": r.target_url,
            "clicks": r.clicks,
            "expires_at": r.expires_at,
            "created_at": r.created_at,
        }
        for r in rows
    ]

@app.get("/api/urls/{short_code}/analytics")
def url_analytics(short_code: str, db: Session = Depends(get_db)):
    record = db.query(ShortURL).filter(ShortURL.short_code == short_code).first()
    if not record:
        raise HTTPException(status_code=404, detail="Short URL not found.")
    events = (
        db.query(ClickEvent)
        .filter(ClickEvent.url_id == record.id)
        .order_by(ClickEvent.clicked_at.desc())
        .limit(50)
        .all()
    )
    return {
        "short_code": record.short_code,
        "target_url": record.target_url,
        "total_clicks": record.clicks,
        "expires_at": record.expires_at,
        "recent_clicks": [
            {
                "clicked_at": e.clicked_at,
                "referrer": e.referrer,
                "user_agent": e.user_agent,
            }
            for e in events
        ],
    }

@app.get("/{short_code}")
def redirect_url(short_code: str, request: Request, db: Session = Depends(get_db)):
    cached = redis_client.get(f"url:{short_code}") if redis_client else None
    record = db.query(ShortURL).filter(ShortURL.short_code == short_code).first()

    if not record:
        raise HTTPException(status_code=404, detail="Short URL not found.")

    if record.expires_at:
        exp = record.expires_at.replace(tzinfo=timezone.utc) if record.expires_at.tzinfo is None else record.expires_at
        if datetime.now(timezone.utc) > exp:
            if redis_client:
                redis_client.delete(f"url:{short_code}")
            raise HTTPException(status_code=410, detail="This short URL has expired.")

    record.clicks += 1
    db.add(
        ClickEvent(
            url_id=record.id,
            referrer=request.headers.get("referer"),
            user_agent=request.headers.get("user-agent"),
        )
    )
    db.commit()

    target = cached or record.target_url
    if redis_client and not cached:
        redis_client.setex(f"url:{short_code}", CACHE_TTL_SECONDS, target)

    return RedirectResponse(url=target, status_code=307)
