"""OIDC-secured entrypoint and mobile game-state endpoints.

The original main.py remains the owner of the existing REST API and schema.
Run this module instead of main:app when Keycloak authentication is required.
"""
import copy
import os
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Iterator

import jwt
from fastapi import Body, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from jwt import PyJWKClient
from jwt.exceptions import PyJWKClientConnectionError, PyJWTError
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

import main

app = main.app

OIDC_ISSUER = os.getenv(
    "LUMEN_OIDC_ISSUER", "http://172.26.62.55:8080/realms/lumen"
).rstrip("/")
OIDC_CLIENT_ID = os.getenv("LUMEN_OIDC_CLIENT_ID", "lumen-mobile")
OIDC_API_AUDIENCE = os.getenv("LUMEN_OIDC_AUDIENCE", "lumen-api")
OIDC_JWKS_URI = os.getenv(
    "LUMEN_OIDC_JWKS_URI",
    f"{OIDC_ISSUER}/protocol/openid-connect/certs",
)
CORS_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "LUMEN_CORS_ORIGINS",
        "http://localhost:5000,http://127.0.0.1:5000,"
        "http://172.26.62.55:5000,http://172.26.62.36:5000",
    ).split(",")
    if origin.strip()
]

jwks_client = PyJWKClient(OIDC_JWKS_URI, cache_jwk_set=True, timeout=5)

DEFAULT_FEATURES: dict[str, dict[str, Any]] = {
    "profile": {"avatar_id": "m4"},
    "achievements": {
        "entries": [
            {"id": "city-explorer-1", "name": "Explorador urbano I", "description": "Explora 5 zonas distintas.", "progress": 0, "target": 5, "reward": "250 XP", "completed_at": None, "reward_claimed": False},
            {"id": "boss-terminator", "name": "Terminator de jefes", "description": "Derrota a 3 jefes.", "progress": 0, "target": 3, "reward": "500 XP", "completed_at": None, "reward_claimed": False},
            {"id": "collector-1", "name": "Coleccionista I", "description": "Recupera 10 objetos.", "progress": 0, "target": 10, "reward": "100 créditos", "completed_at": None, "reward_claimed": False},
            {"id": "secret-agent", "name": "Agente secreto", "description": "Encuentra registros ocultos.", "progress": 0, "target": 10, "reward": "Marco de perfil", "completed_at": None, "reward_claimed": False},
            {"id": "city-explorer-2", "name": "Explorador urbano II", "description": "Descubre todos los sectores.", "progress": 0, "target": 8, "reward": "750 XP", "completed_at": None, "reward_claimed": False},
            {"id": "collector-2", "name": "Coleccionista II", "description": "Recupera 20 objetos.", "progress": 0, "target": 20, "reward": "200 créditos", "completed_at": None, "reward_claimed": False},
            {"id": "first-contact", "name": "Primer contacto", "description": "Identifica tu primera unidad.", "progress": 0, "target": 1, "reward": "100 XP", "completed_at": None, "reward_claimed": False},
            {"id": "first-mission", "name": "Primera misión", "description": "Completa tu primera misión.", "progress": 0, "target": 1, "reward": "100 XP", "completed_at": None, "reward_claimed": False},
            {"id": "survivor", "name": "Superviviente", "description": "Completa 5 misiones sin retirarte.", "progress": 0, "target": 5, "reward": "Insignia de superviviente", "completed_at": None, "reward_claimed": False},
        ],
        "total": 24,
    },
    "quests": {
        "entries": [
            {"id": "dragon-bane", "title": "La perdición del dragón ancestral", "progress": 0, "target": 5, "location": "Cumbre ígnea", "reward": "250 chatarra", "reward_claimed": False},
            {"id": "galaxy-gem", "title": "Recolector de gema azul", "progress": 0, "target": 5, "location": "Campo de asteroides", "reward": "1 núcleo azul", "reward_claimed": False},
            {"id": "captain-blackbeard", "title": "Se busca: Capitán Blackbeard", "progress": 0, "target": 5, "location": "Galaxia Nebulosa", "reward": "500 chatarra", "reward_claimed": False},
            {"id": "forging-materials", "title": "Materiales de forja del gremio", "progress": 0, "target": 10, "location": "Fabricación", "reward": "Plano de reparación", "reward_claimed": False},
            {"id": "reactivate-terminal", "title": "Reactivar terminal de la fábrica", "progress": 0, "target": 3, "location": "Fábrica hundida", "reward": "150 chatarra", "reward_claimed": False},
        ],
    },
    "codex": {
        "entries": [
            {"id": "m4", "name": "M-4", "avatar_id": "m4", "description": "Unidad principal vinculada al perfil del operador.", "is_unlocked": True},
            {"id": "sentinel", "name": "Centinela", "avatar_id": "sentinel", "description": "Registro de unidad centinela identificado.", "is_unlocked": False},
            {"id": "a7", "name": "A-7", "avatar_id": "a7", "description": "Registro de unidad aliada identificado.", "is_unlocked": False},
            {"id": "r5", "name": "R-5", "avatar_id": None, "description": "Registro de unidad recuperado en una zona explorada.", "is_unlocked": False},
            {"id": "scavenger", "name": "Carroñero", "avatar_id": "scavenger", "description": "Registro de unidad de recuperación identificado.", "is_unlocked": False},
            {"id": "c9", "name": "Registro cifrado", "avatar_id": None, "description": "", "is_unlocked": False},
            {"id": "mk1", "name": "Registro cifrado", "avatar_id": None, "description": "", "is_unlocked": False},
            {"id": "m41", "name": "Registro cifrado", "avatar_id": None, "description": "", "is_unlocked": False},
            {"id": "unknown-1", "name": "Registro cifrado", "avatar_id": None, "description": "", "is_unlocked": False},
            {"id": "unknown-2", "name": "Registro cifrado", "avatar_id": None, "description": "", "is_unlocked": False},
            {"id": "unknown-3", "name": "Registro cifrado", "avatar_id": None, "description": "", "is_unlocked": False},
            {"id": "unknown-4", "name": "Registro cifrado", "avatar_id": None, "description": "", "is_unlocked": False},
        ],
    },
    "threats": {
        "entries": [
            {"id": "watcher", "name": "Dron de vigilancia", "description": "Unidad de patrulla ligera que alerta a otras amenazas.", "kind": "enemy", "avatar_id": "sentinel", "is_identified": False, "weakness": None},
            {"id": "scrapper", "name": "Carroñero mecánico", "description": "Recolecta piezas y protege su territorio.", "kind": "enemy", "avatar_id": "scavenger", "is_identified": False, "weakness": None},
            {"id": "damaged", "name": "Autómata defectuoso", "description": "Unidades inestables que reaccionan ante cualquier ruido.", "kind": "enemy", "avatar_id": "a7", "is_identified": False, "weakness": None},
            {"id": "overseer", "name": "Centinela del núcleo", "description": "Guardián de los accesos a la zona central.", "kind": "boss", "avatar_id": "sentinel", "is_identified": False, "weakness": None},
            {"id": "gardener", "name": "El Jardinero", "description": "Máquina de mantenimiento convertida en amenaza mayor.", "kind": "boss", "avatar_id": "scavenger", "is_identified": False, "weakness": None},
            {"id": "conductor", "name": "El Conductor", "description": "Una unidad pesada que domina los corredores industriales.", "kind": "boss", "avatar_id": "m4", "is_identified": False, "weakness": None},
        ],
    },
    "memories": {
        "entries": [
            {"id": "foundry-01", "title": "Turno de noche", "sector": "foundry", "summary": "Una última llamada antes del apagón.", "transcript": "No cierres la fundición todavía. Aún hay alguien dentro.", "is_unlocked": False},
            {"id": "foundry-02", "title": "Registro de mantenimiento", "sector": "foundry", "summary": "La unidad M-4 vuelve a responder.", "transcript": "M-4 ha reactivado su núcleo. No recuerda quién la reparó.", "is_unlocked": False},
            {"id": "foundry-03", "title": "Órdenes pendientes", "sector": "foundry", "summary": "Una orden contradice el protocolo.", "transcript": "Prioridad nueva: mantener abierta la salida del sector.", "is_unlocked": False},
            {"id": "foundry-04", "title": "Señal perdida", "sector": "foundry", "summary": "Una transmisión interrumpida.", "transcript": "Si recibes esto, busca el terminal junto a los ascensores.", "is_unlocked": False},
            {"id": "flooded-01", "title": "Nivel del agua", "sector": "flooded", "summary": "El sistema de compuertas dejó de obedecer.", "transcript": "El nivel sube demasiado rápido. Las compuertas no responden.", "is_unlocked": False},
            {"id": "flooded-02", "title": "Eco bajo el agua", "sector": "flooded", "summary": "Una voz aparece en los sensores.", "transcript": "Hay actividad al otro lado de la compuerta norte.", "is_unlocked": False},
            {"id": "flooded-03", "title": "Reparación de emergencia", "sector": "flooded", "summary": "Un equipo improvisa una solución.", "transcript": "Usa las piezas del generador. No hay tiempo para esperar.", "is_unlocked": False},
            {"id": "flooded-04", "title": "Baliza", "sector": "flooded", "summary": "Una baliza sigue transmitiendo.", "transcript": "Baliza activa. Coordenadas guardadas en el núcleo.", "is_unlocked": False},
            {"id": "core-01", "title": "Protocolo de evacuación", "sector": "core", "summary": "El protocolo fue modificado.", "transcript": "La evacuación se detiene. El núcleo debe permanecer estable.", "is_unlocked": False},
            {"id": "core-02", "title": "Sala de control", "sector": "core", "summary": "Un mensaje dirigido a la unidad principal.", "transcript": "M-4, si puedes oírme, decide por ti misma.", "is_unlocked": False},
            {"id": "core-03", "title": "Último acceso", "sector": "core", "summary": "La identidad del operador permanece oculta.", "transcript": "Acceso concedido. Operador: registro eliminado.", "is_unlocked": False},
            {"id": "core-04", "title": "Despertar", "sector": "core", "summary": "Una señal inicia el reinicio.", "transcript": "Núcleo encendido. Esperando instrucciones.", "is_unlocked": False},
        ],
    },
    "skills": {"points": 0, "levels": {}},
}

MOBILE_ITEMS = [
    ("wrench-x3", "Llave de ajuste X-3", "Herramienta de mantenimiento pesada, reconvertida en arma cuerpo a cuerpo.", 0, "weapon", None, [{"label": "Daño", "value": "45"}, {"label": "Crítico", "value": "10%"}]),
    ("energy-cell", "Celda de energía", "Restablece la carga de M-4 al instante.", 1, "consumable", 10, [{"label": "Recupera", "value": "200"}]),
    ("chassis-plate", "Blindaje de chasis", "Placas de aleación soldadas sobre el torso.", 0, "armor", None, [{"label": "Defensa", "value": "60"}, {"label": "Evasión", "value": "5%"}]),
    ("blueprint-filter", "Plano: filtro de aceite", "Esquema para fabricar un filtro que mejora la refrigeración.", 0, "blueprint", None, [{"label": "Uso", "value": "Fabricación"}]),
    ("welding-torch", "Soplete de soldar", "Permite reparar estructuras y abrir compuertas selladas.", 0, "tool", None, [{"label": "Potencia", "value": "15"}]),
    ("blue-core", "Núcleo azul", "Componente raro que aún conserva carga.", 0, "component", None, [{"label": "Rareza", "value": "Raro"}]),
    ("repair-blueprint", "Plano de reparación", "Esquema de reparación para estaciones dañadas.", 0, "blueprint", None, [{"label": "Uso", "value": "Fabricación"}]),
    ("scrap", "Chatarra", "Restos metálicos que los talleres aceptan como pago.", 1, "currency", 1000, []),
]

FEATURE_KEYS = frozenset(DEFAULT_FEATURES)
REWARD_GRANTS = {
    "quests": {
        "dragon-bane": {"items": {"scrap": 250}},
        "galaxy-gem": {"items": {"blue-core": 1}},
        "captain-blackbeard": {"items": {"scrap": 500}},
        "forging-materials": {"items": {"repair-blueprint": 1}},
        "reactivate-terminal": {"items": {"scrap": 150}},
    },
    "achievements": {
        "city-explorer-1": {"exp": 250},
        "boss-terminator": {"exp": 500},
        "collector-1": {"items": {"scrap": 100}},
        "secret-agent": {"profile_frame": "secret-agent"},
        "city-explorer-2": {"exp": 750},
        "collector-2": {"items": {"scrap": 200}},
        "first-contact": {"exp": 100},
        "first-mission": {"exp": 100},
        "survivor": {"profile_frame": "survivor"},
    },
}
SKILL_DEFINITIONS = {
    "impact": {"cost": 1, "max_level": 3, "prerequisites": []},
    "overload": {"cost": 2, "max_level": 1, "prerequisites": ["impact"]},
    "scanner": {"cost": 1, "max_level": 3, "prerequisites": []},
    "salvage": {"cost": 2, "max_level": 1, "prerequisites": ["scanner"]},
    "repair": {"cost": 1, "max_level": 3, "prerequisites": []},
    "shield": {"cost": 2, "max_level": 1, "prerequisites": ["repair"]},
}


@contextmanager
def db_connection() -> Iterator[main.DatabaseConnection]:
    conn = main.db()
    try:
        yield conn
    finally:
        conn.close()


def _validate_access_token(token: str) -> dict[str, Any]:
    signing_key = jwks_client.get_signing_key_from_jwt(token)
    claims = jwt.decode(
        token,
        signing_key.key,
        algorithms=["RS256"],
        issuer=OIDC_ISSUER,
        options={"verify_aud": False},
    )
    if not isinstance(claims.get("sub"), str) or not claims["sub"]:
        raise jwt.InvalidTokenError("Missing subject")
    if claims.get("azp") != OIDC_CLIENT_ID:
        raise jwt.InvalidTokenError("Unexpected authorized party")
    audience = claims.get("aud", [])
    if isinstance(audience, str):
        audience = [audience]
    if OIDC_API_AUDIENCE in audience or claims.get("azp") == OIDC_CLIENT_ID:
        return claims
    raise jwt.InvalidAudienceError("Token is not intended for this API")


class KeycloakAccessTokenMiddleware:
    def __init__(self, application):
        self.application = application

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.application(scope, receive, send)
            return

        path = scope.get("path", "")
        if (
            scope.get("method") == "OPTIONS"
            or path in {"/health", "/version", "/openapi.json"}
            or path.startswith(("/docs", "/redoc"))
        ):
            await self.application(scope, receive, send)
            return

        headers = list(scope.get("headers", []))
        authorization = next(
            (value.decode("latin-1") for key, value in headers if key.lower() == b"authorization"),
            "",
        )
        if not authorization.lower().startswith("bearer "):
            response = JSONResponse({"detail": "Falta el token Bearer de Keycloak"}, status_code=401)
            await response(scope, receive, send)
            return

        token = authorization[7:].strip()
        try:
            claims = await run_in_threadpool(_validate_access_token, token)
        except PyJWKClientConnectionError:
            response = JSONResponse(
                {"detail": "No se pudo consultar las claves públicas de Keycloak"},
                status_code=503,
            )
            await response(scope, receive, send)
            return
        except PyJWTError:
            response = JSONResponse({"detail": "El token de Keycloak no es válido"}, status_code=401)
            await response(scope, receive, send)
            return

        sub = claims["sub"].encode("latin-1")
        replaced = False
        forwarded_headers = []
        for key, value in headers:
            if key.lower() == b"authorization":
                forwarded_headers.append((key, b"Bearer " + sub))
                replaced = True
            else:
                forwarded_headers.append((key, value))
        if not replaced:
            forwarded_headers.append((b"authorization", b"Bearer " + sub))

        forwarded_scope = dict(scope)
        forwarded_scope["headers"] = forwarded_headers
        forwarded_scope["state"] = dict(scope.get("state", {}))
        forwarded_scope["state"]["oidc_claims"] = claims
        await self.application(forwarded_scope, receive, send)


class FeatureUpdate(BaseModel):
    data: dict[str, Any]


class InventoryUpdate(BaseModel):
    inventory: list[main.InventoryEntry]


def current_sub(request: Request) -> str:
    claims = getattr(request.state, "oidc_claims", None)
    if not claims:
        raise HTTPException(401, "Se requiere una sesión OIDC")
    return claims["sub"]


def ensure_account(conn: main.DatabaseConnection, sub: str, claims: dict[str, Any]) -> None:
    conn.execute(
        """INSERT INTO accounts (sub, username, email, last_seen) VALUES (?,?,?,?)
           ON CONFLICT(sub) DO UPDATE SET
           username=excluded.username, email=COALESCE(excluded.email, accounts.email),
           last_seen=excluded.last_seen""",
        (
            sub,
            claims.get("preferred_username") or claims.get("name") or sub,
            claims.get("email"),
            main.now(),
        ),
    )
    conn.execute(
        """INSERT INTO mobile_account_metadata (sub, created_at)
           VALUES (?,?) ON CONFLICT (sub) DO NOTHING""",
        (sub, main.now()),
    )


def latest_save(
    conn: main.DatabaseConnection,
    sub: str,
    create: bool = True,
    lock: bool = False,
):
    if conn.is_postgres and lock:
        conn.execute(
            "SELECT sub FROM mobile_account_metadata WHERE sub=? FOR UPDATE",
            (sub,),
        ).fetchone()
    row = conn.execute(
        "SELECT * FROM game_saves WHERE sub=? ORDER BY updated_at DESC, id DESC LIMIT 1",
        (sub,),
    ).fetchone()
    if row is not None or not create:
        return row
    if conn.is_postgres and not lock:
        conn.execute(
            "SELECT sub FROM mobile_account_metadata WHERE sub=? FOR UPDATE",
            (sub,),
        ).fetchone()
        row = conn.execute(
            "SELECT * FROM game_saves WHERE sub=? ORDER BY updated_at DESC, id DESC LIMIT 1",
            (sub,),
        ).fetchone()
        if row is not None:
            return row
    timestamp = main.now()
    inserted = conn.execute(
        """INSERT INTO game_saves (sub, version, data, created_at, updated_at)
           VALUES (?, 1, ?, ?, ?) RETURNING id""",
        (
            sub,
            conn.json_param(main.initial_save().model_dump(mode="json")),
            timestamp,
            timestamp,
        ),
    )
    return conn.execute(
        "SELECT * FROM game_saves WHERE id=?", (inserted.fetchone()["id"],)
    ).fetchone()


def save_feature(conn: main.DatabaseConnection, sub: str, key: str, value: dict[str, Any]):
    conn.commit()
    conn.execute("BEGIN IMMEDIATE")
    row = latest_save(conn, sub, lock=True)
    data = main.read_json(row["data"])
    flags = data.setdefault("story_flags", {})
    mobile = flags.setdefault("lumen_mobile", {})
    mobile[key] = value
    conn.execute(
        "UPDATE game_saves SET data=?, version=version+1, updated_at=? WHERE id=?",
        (conn.json_param(data), main.now(), row["id"]),
    )
    conn.commit()
    return conn.execute(
        "SELECT * FROM game_saves WHERE id=?", (row["id"],)
    ).fetchone()


def apply_reward(save_data: dict[str, Any], feature: str, entry_id: str) -> None:
    grant = REWARD_GRANTS.get(feature, {}).get(entry_id)
    if grant is None:
        raise HTTPException(500, "No hay una recompensa configurada para este registro")

    save_data["exp"] = save_data.get("exp", 0) + grant.get("exp", 0)
    inventory = save_data.setdefault("inventory", [])
    for item_id, quantity in grant.get("items", {}).items():
        existing = next(
            (entry for entry in inventory if entry.get("item_id") == item_id),
            None,
        )
        if existing is None:
            inventory.append({"item_id": item_id, "qty": quantity, "slot": None})
        else:
            existing["qty"] += quantity
    profile_frame = grant.get("profile_frame")
    if profile_frame:
        mobile = (
            save_data.setdefault("story_flags", {})
            .setdefault("lumen_mobile", {})
        )
        frames = mobile.setdefault("profile_frames", [])
        if profile_frame not in frames:
            frames.append(profile_frame)


@app.on_event("startup")
def init_mobile_schema() -> None:
    with db_connection() as conn:
        conn.execute(
            """CREATE TABLE IF NOT EXISTS mobile_account_metadata (
                sub TEXT PRIMARY KEY REFERENCES accounts(sub),
                created_at TEXT NOT NULL
            )"""
        )
        stats_type = "JSONB NOT NULL DEFAULT '[]'::jsonb" if conn.is_postgres else "TEXT NOT NULL DEFAULT '[]'"
        conn.execute(
            """CREATE TABLE IF NOT EXISTS mobile_item_metadata (
                item_id TEXT PRIMARY KEY REFERENCES items(id),
                item_type TEXT NOT NULL,
                capacity INTEGER,
                stats {stats_type}
            )""".format(stats_type=stats_type)
        )
        for item_id, name, description, stackable, item_type, capacity, stats in MOBILE_ITEMS:
            conn.execute(
                """INSERT INTO items (id, name, description, stackable) VALUES (?,?,?,?)
                   ON CONFLICT (id) DO NOTHING""",
                (item_id, name, description, bool(stackable)),
            )
            conn.execute(
                """INSERT INTO mobile_item_metadata
                   (item_id, item_type, capacity, stats) VALUES (?,?,?,?)
                   ON CONFLICT (item_id) DO NOTHING""",
                (item_id, item_type, capacity, conn.json_param(stats)),
            )
        conn.commit()


@app.get("/me/oidc")
def oidc_profile(request: Request):
    claims = request.state.oidc_claims
    sub = claims["sub"]
    with db_connection() as conn:
        ensure_account(conn, sub, claims)
        row = conn.execute("SELECT * FROM accounts WHERE sub=?", (sub,)).fetchone()
        metadata = conn.execute(
            "SELECT created_at FROM mobile_account_metadata WHERE sub=?", (sub,)
        ).fetchone()
        save = latest_save(conn, sub)
        conn.commit()
        flags = main.read_json(save["data"]).get("story_flags", {}).get("lumen_mobile", {})
        return {
            "sub": sub,
            "username": row["username"],
            "email": row["email"],
            "avatar_id": flags.get("profile", {}).get("avatar_id", "m4"),
            "created_at": metadata["created_at"],
        }


@app.get("/me/mobile/{feature}")
def get_mobile_feature(feature: str, request: Request):
    if feature not in FEATURE_KEYS:
        raise HTTPException(404, "Sección de juego desconocida")
    sub = current_sub(request)
    with db_connection() as conn:
        ensure_account(conn, sub, request.state.oidc_claims)
        row = latest_save(conn, sub)
        conn.commit()
        data = main.read_json(row["data"])
        stored = (
            data.get("story_flags", {})
            .get("lumen_mobile", {})
            .get(feature, DEFAULT_FEATURES[feature])
        )
        return {"version": row["version"], "data": stored, "updated_at": row["updated_at"]}


@app.put("/me/mobile/{feature}")
def put_mobile_feature(feature: str, body: FeatureUpdate, request: Request):
    if feature not in FEATURE_KEYS:
        raise HTTPException(404, "Sección de juego desconocida")
    sub = current_sub(request)
    with db_connection() as conn:
        ensure_account(conn, sub, request.state.oidc_claims)
        row = save_feature(conn, sub, feature, body.data)
        return {"version": row["version"], "data": body.data, "updated_at": row["updated_at"]}


@app.get("/me/inventory")
def get_inventory(request: Request):
    sub = current_sub(request)
    with db_connection() as conn:
        ensure_account(conn, sub, request.state.oidc_claims)
        row = latest_save(conn, sub)
        conn.commit()
        entries = main.read_json(row["data"]).get("inventory", [])
        out = []
        for entry in entries:
            item = conn.execute(
                """SELECT i.id, i.name, i.description, i.stackable,
                          m.item_type, m.capacity, m.stats
                   FROM items i LEFT JOIN mobile_item_metadata m ON m.item_id=i.id
                   WHERE i.id=?""",
                (entry["item_id"],),
            ).fetchone()
            if item is None:
                raise HTTPException(422, f"Ítem inexistente: {entry['item_id']}")
            out.append(
                {
                    "id": item["id"],
                    "name": item["name"],
                    "description": item["description"] or "",
                    "type": item["item_type"] or "component",
                    "quantity": entry["qty"],
                    "capacity": item["capacity"],
                    "stats": main.read_json(item["stats"] or []),
                    "slot": entry.get("slot"),
                }
            )
        return out


@app.put("/me/inventory")
def put_inventory(body: InventoryUpdate, request: Request):
    sub = current_sub(request)
    with db_connection() as conn:
        ensure_account(conn, sub, request.state.oidc_claims)
        conn.commit()
        known = {row["id"] for row in conn.execute("SELECT id FROM items")}
        unknown = [entry.item_id for entry in body.inventory if entry.item_id not in known]
        if unknown:
            raise HTTPException(422, f"item_id inexistente en catálogo: {unknown}")
        conn.execute("BEGIN IMMEDIATE")
        row = latest_save(conn, sub, lock=True)
        data = main.read_json(row["data"])
        data["inventory"] = [entry.model_dump() for entry in body.inventory]
        conn.execute(
            "UPDATE game_saves SET data=?, version=version+1, updated_at=? WHERE id=?",
            (conn.json_param(data), main.now(), row["id"]),
        )
        conn.commit()
        return {"version": row["version"] + 1, "inventory": body.inventory}


@app.post("/me/mobile/{feature}/{entry_id}/claim")
def claim_feature_reward(feature: str, entry_id: str, request: Request):
    if feature not in {"quests", "achievements"}:
        raise HTTPException(404, "Esta sección no tiene recompensas")
    sub = current_sub(request)
    with db_connection() as conn:
        ensure_account(conn, sub, request.state.oidc_claims)
        conn.commit()
        conn.execute("BEGIN IMMEDIATE")
        row = latest_save(conn, sub, lock=True)
        save_data = main.read_json(row["data"])
        mobile = save_data.setdefault("story_flags", {}).setdefault("lumen_mobile", {})
        section = mobile.get(feature, copy.deepcopy(DEFAULT_FEATURES[feature]))
        entries = section.get("entries", [])
        entry = next((item for item in entries if item["id"] == entry_id), None)
        if entry is None:
            raise HTTPException(404, "Registro no encontrado")
        if entry.get("progress", 0) < entry.get("target", 0):
            raise HTTPException(409, "Completa el objetivo antes de reclamar la recompensa")
        if entry.get("reward_claimed", False):
            raise HTTPException(409, "La recompensa ya fue reclamada")
        apply_reward(save_data, feature, entry_id)
        entry["reward_claimed"] = True
        mobile[feature] = section
        conn.execute(
            "UPDATE game_saves SET data=?, version=version+1, updated_at=? WHERE id=?",
            (conn.json_param(save_data), main.now(), row["id"]),
        )
        conn.commit()
        return {"version": row["version"] + 1, "data": section}


@app.post("/me/mobile/skills/upgrade")
def upgrade_skill(request: Request, skill_id: str = Body(embed=True)):
    if skill_id not in SKILL_DEFINITIONS:
        raise HTTPException(404, "Habilidad desconocida")
    sub = current_sub(request)
    with db_connection() as conn:
        ensure_account(conn, sub, request.state.oidc_claims)
        conn.commit()
        conn.execute("BEGIN IMMEDIATE")
        row = latest_save(conn, sub, lock=True)
        save_data = main.read_json(row["data"])
        mobile = save_data.setdefault("story_flags", {}).setdefault("lumen_mobile", {})
        tree = mobile.get("skills", copy.deepcopy(DEFAULT_FEATURES["skills"]))
        levels = tree.setdefault("levels", {})
        definition = SKILL_DEFINITIONS[skill_id]
        level = levels.get(skill_id, 0)
        if level >= definition["max_level"]:
            raise HTTPException(409, "La habilidad ya alcanzó su nivel máximo")
        if any(levels.get(dep, 0) < 1 for dep in definition["prerequisites"]):
            raise HTTPException(409, "Desbloquea primero las habilidades anteriores")
        cost = definition["cost"] + level
        if tree.get("points", 0) < cost:
            raise HTTPException(409, "No tienes suficientes puntos de habilidad")
        tree["points"] -= cost
        levels[skill_id] = level + 1
        mobile["skills"] = tree
        conn.execute(
            "UPDATE game_saves SET data=?, version=version+1, updated_at=? WHERE id=?",
            (conn.json_param(save_data), main.now(), row["id"]),
        )
        conn.commit()
        return tree


@app.post("/me/mobile/skills/respec")
def respec_skills(request: Request):
    sub = current_sub(request)
    with db_connection() as conn:
        ensure_account(conn, sub, request.state.oidc_claims)
        conn.commit()
        conn.execute("BEGIN IMMEDIATE")
        row = latest_save(conn, sub, lock=True)
        save_data = main.read_json(row["data"])
        mobile = save_data.setdefault("story_flags", {}).setdefault("lumen_mobile", {})
        tree = mobile.get("skills", copy.deepcopy(DEFAULT_FEATURES["skills"]))
        points = tree.get("points", 0)
        for skill_id, level in tree.get("levels", {}).items():
            definition = SKILL_DEFINITIONS.get(skill_id)
            if definition:
                points += sum(definition["cost"] + index for index in range(level))
        updated = {"points": points, "levels": {}}
        mobile["skills"] = updated
        conn.execute(
            "UPDATE game_saves SET data=?, version=version+1, updated_at=? WHERE id=?",
            (conn.json_param(save_data), main.now(), row["id"]),
        )
        conn.commit()
        return updated


@app.get("/me/progress")
def get_player_progress(request: Request):
    sub = current_sub(request)
    with db_connection() as conn:
        ensure_account(conn, sub, request.state.oidc_claims)
        row = latest_save(conn, sub)
        conn.commit()
        data = main.read_json(row["data"])
        flags = data.get("story_flags", {}).get("lumen_mobile", {})
        quests = flags.get("quests", DEFAULT_FEATURES["quests"])["entries"]
        codex = flags.get("codex", DEFAULT_FEATURES["codex"])["entries"]
        achievements = flags.get("achievements", DEFAULT_FEATURES["achievements"])["entries"]
        return {
            "act_name": data.get("chapter", "acto1_inicio"),
            "act_progress": flags.get("act_progress", 0.0),
            "overall_completion": flags.get("overall_completion", 0.0),
            "last_session": row["updated_at"],
            "zones_unlocked": len(data.get("unlocked_zones", [])),
            "zones_total": 8,
            "active_quests": sum(
                q.get("progress", 0) < q.get("target", 0) for q in quests
            ),
            "codex_unlocked": sum(bool(item.get("is_unlocked")) for item in codex),
            "codex_total": len(codex),
            "achievements_unlocked": sum(
                item.get("progress", 0) >= item.get("target", 0) for item in achievements
            ),
            "achievements_total": len(achievements),
        }


@app.get("/leaderboard")
def get_leaderboard(scope: str, request: Request):
    if scope not in {"global", "friends", "weekly"}:
        raise HTTPException(422, "scope debe ser global, friends o weekly")
    sub = current_sub(request)
    with db_connection() as conn:
        ensure_account(conn, sub, request.state.oidc_claims)
        conn.commit()
        rows = conn.execute(
            """SELECT a.sub, COALESCE(a.username, a.sub) AS username,
                      g.data, g.updated_at
               FROM accounts a JOIN game_saves g ON g.id=(
                   SELECT id FROM game_saves WHERE sub=a.sub
                   ORDER BY updated_at DESC, id DESC LIMIT 1
               )"""
        ).fetchall()
        if scope == "friends":
            rows = [row for row in rows if row["sub"] == sub]
        elif scope == "weekly":
            cutoff = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
            rows = [row for row in rows if row["updated_at"] >= cutoff]

        scores = []
        for row in rows:
            save_data = main.read_json(row["data"])
            flags = save_data.get("story_flags", {}).get("lumen_mobile", {})
            profile = flags.get("profile", {})
            score = int(flags.get("leaderboard_score", save_data.get("exp", 0)))
            scores.append(
                {
                    "sub": row["sub"],
                    "name": row["username"],
                    "avatar_id": profile.get("avatar_id", "m4"),
                    "score": score,
                    "updated_at": row["updated_at"],
                }
            )
        scores.sort(key=lambda item: (-item["score"], item["name"]))
        player_rank = next(
            (index for index, item in enumerate(scores, 1) if item["sub"] == sub), 0
        )
        return {
            "entries": [
                {"rank": index, "name": item["name"], "score": item["score"], "avatar_id": item["avatar_id"]}
                for index, item in enumerate(scores[:20], 1)
            ],
            "player_rank": player_rank,
            "player_score": scores[player_rank - 1]["score"] if player_rank else 0,
        }


app.add_middleware(KeycloakAccessTokenMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)
