"""Versioned case storage. Original uploads are never written to this database."""
from datetime import datetime, timezone
from pathlib import Path
import os
import uuid

from sqlalchemy import JSON, Boolean, DateTime, Integer, String, Text, create_engine, text
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, sessionmaker


class Base(DeclarativeBase):
    pass


def now():
    return datetime.now(timezone.utc)


class SchemaVersion(Base):
    __tablename__ = "schema_version"
    version: Mapped[int] = mapped_column(Integer, primary_key=True)


class Case(Base):
    __tablename__ = "cases"
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    workspace: Mapped[str] = mapped_column(String(36), index=True)
    title: Mapped[str] = mapped_column(String(100))
    view: Mapped[str] = mapped_column(String(8))
    platform: Mapped[str] = mapped_column(String(16))
    analysis: Mapped[dict] = mapped_column(JSON, default=dict)
    annotations: Mapped[list] = mapped_column(JSON, default=list)
    notes: Mapped[str] = mapped_column(Text, default="")
    reviewed: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)


def make_database(url=None):
    if url is None:
        runtime = Path(__file__).resolve().parents[1] / "work"
        runtime.mkdir(exist_ok=True)
        url = os.environ.get("DATABASE_URL", f"sqlite:///{runtime / 'lifes.sqlite'}")
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+psycopg://", 1)
    elif url.startswith("postgresql://"):
        url = url.replace("postgresql://", "postgresql+psycopg://", 1)
    options = {"pool_pre_ping": True}
    if url.startswith("sqlite"):
        options["connect_args"] = {"check_same_thread": False}
    engine = create_engine(url, **options)
    # Migration 1: the initial schema. Future revisions must add explicit migrations.
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        version = session.query(SchemaVersion).first()
        if version is None:
            session.add(SchemaVersion(version=1))
            session.commit()
        elif version.version != 1:
            raise RuntimeError("Unsupported database schema version")
    return engine, sessionmaker(engine, expire_on_commit=False)


def database_ready(engine):
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))
        return True
    except Exception:
        return False


def serialize(case):
    fields = ("id", "title", "view", "platform", "analysis", "annotations", "notes",
              "reviewed", "created_at", "updated_at")
    values={field:getattr(case,field) for field in fields}
    for field in ('created_at','updated_at'):
        if values[field].tzinfo is None:
            values[field]=values[field].replace(tzinfo=timezone.utc)
    return values
