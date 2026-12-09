from dotenv import load_dotenv

load_dotenv()
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import admin, chat
from app import auth
from app.api import simulate_router
from app.api import admin_system
from app.core import settings_store
from app.db.database import init_db
from app.api import chats
from app.api import password_reset


app = FastAPI(
    title="Prompt Injection Firewall",
    description="Segment-level prompt injection localization with adaptive drift detection for RAG applications",
    version="0.1.0",
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(simulate_router.router)


# Register API routers
app.include_router(admin.router)
app.include_router(admin_system.router)
app.include_router(chat.router)
app.include_router(auth.router)
app.include_router(chats.router)
app.include_router(password_reset.router)


@app.on_event("startup")
def on_startup():
    init_db()

    # Re-apply the thresholds / signal switches an admin saved on the
    # Settings page. Must run after init_db() so the settings table exists.
    settings_store.load_into_runtime()

    # One-time cleanup of the old placeholder row from earlier versions.
    from app.db.database import SessionLocal
    from app.db.models import ChatSession
    db = SessionLocal()
    try:
        seed = db.query(ChatSession).filter(ChatSession.id == "sess_seed01").first()
        if seed:
            db.delete(seed)  # ORM delete also removes its segments (cascade)
            db.commit()
    finally:
        db.close()

@app.get("/")
def root():
    return {
        "status": "ok",
        "service": "prompt-injection-firewall",
    }


@app.get("/health")
def health():
    return {
        "status": "healthy",
    }