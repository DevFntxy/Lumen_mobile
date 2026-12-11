"""LUMEN data layer and development-only FastAPI entrypoint.

Use `extended_api:app` for the local-account API used by game clients.
"""
import json
import os
import sqlite3
from datetime import datetime, timezone
from typing import Any, Callable, Iterable
from urllib.parse import unquote, urlsplit

from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

DATABASE_URL = os.getenv("DATABASE_URL")
ITEMS_JSON = os.path.join(os.path.dirname(os.path.abspath(__file__)), "items.json")
API_VERSION = "0.1.0"
MIN_CLIENT_VERSION = "0.1.0"
DEFAULT_SETTINGS = {
    "language": "es",
    "language_code": "es",
    "notifications_enabled": True,
    "crt_enabled": True,
    "sound_volume": 0.7,
}

app = FastAPI(title="LUMEN API", version=API_VERSION)
save_update_notifier: Callable[[str], None] | None = None


# ---------- DB ----------
class _JsonbParameter:
    def __init__(self, value: Any):
        self.value = value


class DatabaseCursor:
    def __init__(self, cursor: Any):
        self._cursor = cursor

    def _row_dict(self, row: Any) -> dict[str, Any]:
        columns = [column[0] for column in self._cursor.description]
        return dict(zip(columns, row))

    def fetchone(self) -> dict[str, Any] | None:
        row = self._cursor.fetchone()
        return self._row_dict(row) if row is not None else None

    def fetchall(self) -> list[dict[str, Any]]:
        return [self._row_dict(row) for row in self._cursor.fetchall()]

    def __iter__(self):
        while True:
            row = self._cursor.fetchone()
            if row is None:
                return
            yield self._row_dict(row)


class DatabaseConnection:
    def __init__(self, connection: Any, *, is_postgres: bool):
        self._connection = connection
        self.is_postgres = is_postgres

    def execute(self, query: str, params: Iterable[Any] = ()):
        if self.is_postgres:
            query = query.replace("?", "%s")
            if query.strip().upper() == "BEGIN IMMEDIATE":
                query = "BEGIN"
            cursor = self._connection.cursor()
            cursor.execute(query, tuple(params))
            return DatabaseCursor(cursor)
        return self._connection.execute(query, tuple(params))

    def executemany(self, query: str, params: Iterable[Iterable[Any]]):
        if self.is_postgres:
            query = query.replace("?", "%s")
            cursor = self._connection.cursor()
            cursor.executemany(query, params)
            return DatabaseCursor(cursor)
        return self._connection.executemany(query, params)

    def executescript(self, script: str) -> None:
        if not self.is_postgres:
            self._connection.executescript(script)
            return
        for statement in script.split(";"):
            if statement.strip():
                self.execute(statement)

    def json_param(self, value: Any) -> Any:
        if self.is_postgres:
            return _JsonbParameter(value)
        return json.dumps(value, ensure_ascii=False)

    def commit(self) -> None:
        self._connection.commit()

    def rollback(self) -> None:
        self._connection.rollback()

    def close(self) -> None:
        self._connection.close()


def db() -> DatabaseConnection:
    if not DATABASE_URL:
        raise RuntimeError("DATABASE_URL debe apuntar a una base PostgreSQL.")
    if DATABASE_URL.startswith(("postgres://", "postgresql://")):
        import pg8000.dbapi

        parsed = urlsplit(DATABASE_URL)
        if not parsed.hostname or not parsed.path.strip("/"):
            raise RuntimeError("DATABASE_URL debe incluir host y nombre de base.")
        connection = pg8000.dbapi.connect(
            user=unquote(parsed.username or ""),
            password=unquote(parsed.password or ""),
            host=parsed.hostname,
            port=parsed.port or 5432,
            database=unquote(parsed.path.lstrip("/")),
        )
        connection.register_out_adapter(
            _JsonbParameter,
            lambda parameter: json.dumps(parameter.value, ensure_ascii=False),
        )
        return DatabaseConnection(connection, is_postgres=True)
    if DATABASE_URL.startswith("sqlite:///"):
        path = DATABASE_URL[len("sqlite:///"):]
        conn = sqlite3.connect(path)
        conn.row_factory = sqlite3.Row
        return DatabaseConnection(conn, is_postgres=False)
    raise RuntimeError("DATABASE_URL debe usar PostgreSQL.")


def read_json(value: Any) -> Any:
    return json.loads(value) if isinstance(value, str) else value


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def ensure_settings(conn: DatabaseConnection, sub: str) -> None:
    conn.execute(
        "INSERT INTO settings (sub, data) VALUES (?,?) ON CONFLICT(sub) DO NOTHING",
        (sub, conn.json_param(DEFAULT_SETTINGS)),
    )


@app.on_event("startup")
def init_db() -> None:
    conn = db()
    if conn.is_postgres:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS accounts (
                sub TEXT PRIMARY KEY, username TEXT, email TEXT, last_seen TEXT
            );
            CREATE TABLE IF NOT EXISTS items (
                id TEXT PRIMARY KEY, name TEXT NOT NULL,
                description TEXT, stackable BOOLEAN NOT NULL DEFAULT TRUE
            );
            CREATE TABLE IF NOT EXISTS game_saves (
                id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                sub TEXT NOT NULL REFERENCES accounts(sub),
                version INTEGER NOT NULL DEFAULT 1,
                data JSONB NOT NULL,
                created_at TEXT NOT NULL, updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS settings (
                sub TEXT PRIMARY KEY REFERENCES accounts(sub), data JSONB NOT NULL
            );
            """
        )
    else:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS accounts (
                sub TEXT PRIMARY KEY, username TEXT, email TEXT, last_seen TEXT
            );
            CREATE TABLE IF NOT EXISTS items (
                id TEXT PRIMARY KEY, name TEXT NOT NULL,
                description TEXT, stackable INTEGER DEFAULT 1
            );
            CREATE TABLE IF NOT EXISTS game_saves (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sub TEXT NOT NULL REFERENCES accounts(sub),
                version INTEGER NOT NULL DEFAULT 1,
                data TEXT NOT NULL,
                created_at TEXT NOT NULL, updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS settings (
                sub TEXT PRIMARY KEY REFERENCES accounts(sub), data TEXT NOT NULL
            );
            """
        )
    seed = [
        ("llave_acceso", "Llave de acceso", "Abre puertas de la fábrica", False),
        ("bateria", "Batería", "Recarga energía", True),
        ("chip_memoria", "Chip de memoria", "Fragmento de recuerdos", True),
    ]
    conn.executemany(
        "INSERT INTO items VALUES (?,?,?,?) ON CONFLICT (id) DO NOTHING", seed
    )

    # Si existe items.json (exportado desde Unity: LUMEN > Export Items JSON), sincroniza el catálogo
    if os.path.exists(ITEMS_JSON):
        with open(ITEMS_JSON, encoding="utf-8") as f:
            for it in json.load(f):
                conn.execute(
                    """INSERT INTO items (id, name, description, stackable) VALUES (?,?,?,?)
                       ON CONFLICT (id) DO UPDATE SET name=excluded.name,
                       description=excluded.description, stackable=excluded.stackable""",
                    (it["id"], it["name"], it.get("description", ""), bool(it.get("stackable", True))),
                )
    conn.commit()
    conn.close()


# ---------- Auth (stub DEV) ----------
def get_sub(authorization: str = Header(default="")) -> str:
    if not authorization.lower().startswith("bearer ") or len(authorization) < 8:
        raise HTTPException(401, "Falta header Authorization: Bearer <token>")
    sub = authorization[7:].strip()
    conn = db()
    conn.execute(
        """INSERT INTO accounts (sub, username, last_seen) VALUES (?,?,?)
           ON CONFLICT(sub) DO UPDATE SET last_seen=excluded.last_seen""",
        (sub, sub, now()),
    )
    ensure_settings(conn, sub)
    conn.commit()
    conn.close()
    return sub


# ---------- Modelos ----------
class InventoryEntry(BaseModel):
    item_id: str
    qty: int = Field(ge=1)
    slot: int | None = Field(default=None, ge=0)  # posición en la cuadrícula del inventario
    

class MinigameState(BaseModel):
    id: str
    locked: bool = False


class SaveData(BaseModel):
    schema_version: int = 1
    scene: str
    checkpoint_id: str
    level: int = Field(default=1, ge=1)
    exp: int = Field(default=0, ge=0)
    hp: int = Field(default=100, ge=0)
    chapter: str
    story_flags: dict[str, Any] = {}
    unlocked_zones: list[str] = []
    unlocked_codex_entries: list[str] = Field(default_factory=list)
    unlocked_achievements: list[str] = Field(default_factory=list)
    picked_items: list[str] = []
    minigames: list[MinigameState] = []
    inventory: list[InventoryEntry] = []
    playtime_seconds: int = Field(default=0, ge=0)
    client_saved_at: str | None = None


class SaveUpdate(BaseModel):
    version: int  # versión que el cliente cargó; si no coincide -> 409
    data: SaveData


class Settings(BaseModel):
    values: dict[str, Any] = {}


def initial_save() -> SaveData:
    return SaveData(
        scene="Interior_Fabrica",
        checkpoint_id="Spawn_Inicial",
        chapter="acto1_inicio",
        unlocked_zones=["Interior_Fabrica"],
    )


def save_out(row: Any) -> dict:
    return {
        "id": row["id"],
        "version": row["version"],
        "updated_at": row["updated_at"],
        "data": read_json(row["data"]),
    }


def get_save_row(conn: DatabaseConnection, save_id: int, sub: str):
    row = conn.execute(
        "SELECT * FROM game_saves WHERE id=? AND sub=?", (save_id, sub)
    ).fetchone()
    if row is None:
        conn.close()
        raise HTTPException(404, "Partida no encontrada")
    return row


# ---------- Sistema ----------
@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/version")
def version():
    return {"api_version": API_VERSION, "min_client_version": MIN_CLIENT_VERSION}


# ---------- Cuenta ----------
@app.get("/me")
def me(sub: str = Depends(get_sub)):
    conn = db()
    row = conn.execute("SELECT * FROM accounts WHERE sub=?", (sub,)).fetchone()
    conn.close()
    return dict(row)


# ---------- Catálogo ----------
@app.get("/items")
def items(sub: str = Depends(get_sub)):
    conn = db()
    rows = conn.execute("SELECT * FROM items ORDER BY id").fetchall()
    conn.close()
    return [{**dict(r), "stackable": bool(r["stackable"])} for r in rows]


# ---------- Partidas ----------
@app.get("/me/saves")
def list_saves(sub: str = Depends(get_sub)):
    conn = db()
    rows = conn.execute(
        "SELECT * FROM game_saves WHERE sub=? ORDER BY updated_at DESC", (sub,)
    ).fetchall()
    conn.close()
    out = []
    for r in rows:
        d = read_json(r["data"])
        out.append(
            {
                "id": r["id"],
                "scene": d["scene"],
                "level": d["level"],
                "chapter": d["chapter"],
                "playtime_seconds": d["playtime_seconds"],
                "updated_at": r["updated_at"],
            }
        )
    return out


@app.post("/me/saves", status_code=201)
def create_save(sub: str = Depends(get_sub)):
    conn = db()
    ts = now()
    inserted = conn.execute(
        "INSERT INTO game_saves (sub, version, data, created_at, updated_at) VALUES (?,?,?,?,?) RETURNING id",
        (sub, 1, conn.json_param(initial_save().model_dump(mode="json")), ts, ts),
    ).fetchone()
    conn.commit()
    row = conn.execute("SELECT * FROM game_saves WHERE id=?", (inserted["id"],)).fetchone()
    conn.close()
    return save_out(row)


@app.get("/me/saves/{save_id}")
def get_save(save_id: int, sub: str = Depends(get_sub)):
    conn = db()
    row = get_save_row(conn, save_id, sub)
    conn.close()
    return save_out(row)


@app.put("/me/saves/{save_id}")
def update_save(
    save_id: int,
    body: SaveUpdate,
    background_tasks: BackgroundTasks,
    sub: str = Depends(get_sub),
):
    conn = db()
    row = get_save_row(conn, save_id, sub)
    if body.version != row["version"]:
        conn.close()
        raise HTTPException(
            409, f"Conflicto de versión: servidor={row['version']}, cliente={body.version}"
        )
    known = {r["id"] for r in conn.execute("SELECT id FROM items")}
    unknown = [i.item_id for i in body.data.inventory if i.item_id not in known]
    if unknown:
        conn.close()
        raise HTTPException(422, f"item_id inexistente en catálogo: {unknown}")
    conn.execute(
        "UPDATE game_saves SET data=?, version=version+1, updated_at=? WHERE id=?",
        (conn.json_param(body.data.model_dump(mode="json")), now(), save_id),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM game_saves WHERE id=?", (save_id,)).fetchone()
    conn.close()
    if save_update_notifier is not None:
        background_tasks.add_task(save_update_notifier, sub)
    return save_out(row)


@app.delete("/me/saves/{save_id}", status_code=204)
def delete_save(save_id: int, sub: str = Depends(get_sub)):
    conn = db()
    get_save_row(conn, save_id, sub)
    conn.execute("DELETE FROM game_saves WHERE id=?", (save_id,))
    conn.commit()
    conn.close()


# ---------- Settings ----------
@app.get("/me/settings")
def get_settings(sub: str = Depends(get_sub)):
    conn = db()
    ensure_settings(conn, sub)
    row = conn.execute("SELECT data FROM settings WHERE sub=?", (sub,)).fetchone()
    conn.commit()
    conn.close()
    return {"values": read_json(row["data"])}


@app.put("/me/settings")
def put_settings(body: Settings, sub: str = Depends(get_sub)):
    conn = db()
    ensure_settings(conn, sub)
    row = conn.execute("SELECT data FROM settings WHERE sub=?", (sub,)).fetchone()
    values = read_json(row["data"])
    updates = dict(body.values)
    language = updates.get("language", updates.get("language_code"))
    values.update(updates)
    if language is not None:
        values["language"] = language
        values["language_code"] = language
    conn.execute(
        """INSERT INTO settings (sub, data) VALUES (?,?)
           ON CONFLICT(sub) DO UPDATE SET data=excluded.data""",
        (sub, conn.json_param(values)),
    )
    conn.commit()
    conn.close()
    return {"values": values}
