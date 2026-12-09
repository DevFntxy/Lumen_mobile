"""Seed demo game data for an existing Keycloak subject."""

import argparse
import copy

import extended_api
import main


def seed_demo_account(
    sub: str,
    username: str = "Diego",
    email: str | None = None,
) -> dict[str, bool]:
    sub = sub.strip()
    username = username.strip()
    if not sub:
        raise ValueError("El sub de Keycloak no puede estar vacío.")
    if not username:
        raise ValueError("El nombre de usuario no puede estar vacío.")

    main.init_db()
    extended_api.init_mobile_schema()

    timestamp = main.now()
    conn = main.db()
    try:
        conn.execute(
            """INSERT INTO accounts (sub, username, email, last_seen)
               VALUES (?,?,?,?)
               ON CONFLICT(sub) DO UPDATE SET
               username=excluded.username,
               email=COALESCE(excluded.email, accounts.email),
               last_seen=excluded.last_seen""",
            (sub, username, email, timestamp),
        )
        conn.execute(
            """INSERT INTO mobile_account_metadata (sub, created_at)
               VALUES (?,?) ON CONFLICT(sub) DO NOTHING""",
            (sub, timestamp),
        )

        has_save = conn.execute(
            "SELECT id FROM game_saves WHERE sub=? LIMIT 1", (sub,)
        ).fetchone() is not None
        if not has_save:
            data = main.initial_save().model_dump(mode="json")
            data.update(
                {
                    "level": 3,
                    "exp": 350,
                    "hp": 85,
                    "unlocked_zones": ["Interior_Fabrica", "Darsena_04"],
                    "inventory": [
                        {"item_id": "energy-cell", "qty": 2, "slot": 0},
                        {"item_id": "scrap", "qty": 250, "slot": 1},
                    ],
                }
            )
            features = copy.deepcopy(extended_api.DEFAULT_FEATURES)
            features["quests"]["entries"][0]["progress"] = 2
            features["achievements"]["entries"][0]["progress"] = 3
            features["threats"]["entries"][0]["is_identified"] = True
            features["memories"]["entries"][0]["is_unlocked"] = True
            features["skills"] = {"points": 2, "levels": {"impact": 1}}
            data["story_flags"]["lumen_mobile"] = {
                **features,
                "act_progress": 0.25,
                "overall_completion": 0.12,
            }
            conn.execute(
                """INSERT INTO game_saves
                   (sub, version, data, created_at, updated_at)
                   VALUES (?,1,?,?,?)""",
                (sub, conn.json_param(data), timestamp, timestamp),
            )

        conn.execute(
            """INSERT INTO settings (sub, data) VALUES (?,?)
               ON CONFLICT(sub) DO NOTHING""",
            (
                sub,
                conn.json_param(
                    {
                        "language": "es",
                        "notifications_enabled": True,
                        "crt_enabled": True,
                        "sound_volume": 0.7,
                    }
                ),
            ),
        )
        conn.commit()
        return {"account_seeded": True, "save_created": not has_save}
    finally:
        conn.close()


def main_cli() -> None:
    parser = argparse.ArgumentParser(
        description="Crea datos demo para un usuario existente de Keycloak."
    )
    parser.add_argument(
        "--sub",
        required=True,
        help="Claim sub del usuario en el access token válido de Keycloak.",
    )
    parser.add_argument("--username", default="Diego")
    parser.add_argument("--email")
    args = parser.parse_args()

    result = seed_demo_account(args.sub, args.username, args.email)
    print(
        f"Cuenta demo lista para {args.username!r}; "
        f"partida creada: {'sí' if result['save_created'] else 'no, ya existía'}."
    )


if __name__ == "__main__":
    main_cli()
