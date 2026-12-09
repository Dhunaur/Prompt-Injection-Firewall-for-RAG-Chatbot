"""
SQLAlchemy engine and session setup for persistent storage.

Uses a local SQLite file so the project needs no separate database server
to install or configure — fits a final-year project / demo environment.
The file lives at backend/app/db/firewall.db and is created automatically
on first run. Swapping to MySQL later only means changing DATABASE_URL and
installing a MySQL server; the rest of the app (models, queries) does not
need to change, since SQLAlchemy abstracts the underlying engine.
"""

import os
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, declarative_base

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "firewall.db")
DATABASE_URL = f"sqlite:///{DB_PATH}"

# check_same_thread=False is required for SQLite when used with FastAPI,
# since FastAPI can handle a single request across multiple threads.
engine = create_engine(DATABASE_URL, connect_args={"check_same_thread": False})

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def init_db():
    """Create all tables if they don't already exist. Called once at app startup."""
    # Import models here (not at module top) so they register with Base
    # before create_all runs, without creating a circular import at
    # module-load time between database.py and models.py.
    from app.db import models  # noqa: F401
    Base.metadata.create_all(bind=engine)


def get_db():
    """FastAPI dependency: yields a DB session, closes it after the request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()