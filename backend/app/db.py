"""SQLite engine/session setup. WAL gives durable local commits and one writer."""
from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import get_settings


class Base(DeclarativeBase):
    pass


def make_engine(db_path=None):
    settings = get_settings()
    if db_path is None:
        settings.db_path.parent.mkdir(parents=True, exist_ok=True)
        url = f"sqlite:///{settings.db_path}"
    else:
        url = db_path if str(db_path).startswith("sqlite:") else f"sqlite:///{db_path}"
    # hide_parameters keeps document text/user data out of SQLAlchemy error messages and logs.
    eng = create_engine(url, connect_args={"check_same_thread": False, "timeout": 30},
                        future=True, hide_parameters=True)

    @event.listens_for(eng, "connect")
    def _pragmas(dbapi_conn, _record):  # pragma: no cover - driver hook
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA foreign_keys=ON")
        cur.execute("PRAGMA busy_timeout=10000")
        cur.execute("PRAGMA synchronous=NORMAL")
        cur.close()

    return eng


engine = make_engine()
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False, autoflush=False, future=True)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def migrate_db(bind=None) -> None:
    """Tiny forward migration for existing local SQLite files (create_all never alters tables)."""
    eng = bind or engine
    with eng.begin() as conn:
        cols = {row[1] for row in conn.exec_driver_sql("PRAGMA table_info(users)")}
        additions = {
            "token_version": "ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0",
            "is_admin": "ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0",
            "access_level": "ALTER TABLE users ADD COLUMN access_level VARCHAR(20) NOT NULL DEFAULT 'standard'",
            "username": "ALTER TABLE users ADD COLUMN username VARCHAR(80)",
            "designation": "ALTER TABLE users ADD COLUMN designation VARCHAR(160) NOT NULL DEFAULT ''",
        }
        for name, ddl in additions.items():
            if name not in cols:
                conn.exec_driver_sql(ddl)


def init_db() -> None:
    from . import models  # noqa: F401  (register tables)

    Base.metadata.create_all(bind=engine)
    migrate_db()
