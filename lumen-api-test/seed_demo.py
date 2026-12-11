"""Seed demo game data for an existing LUMEN account subject."""

import argparse
import copy
import secrets
import uuid

import extended_api
import main


def seed_demo_account(
    sub: str,
    username: str = "Diego",
    email: str | None = None,
    password: str | None = None,
) -> dict[str, bool]:
    sub = sub.strip()
    username = username.strip()
    if not sub:
        raise ValueError("El sub de LUMEN no puede estar vacío.")
    if not username:
        raise ValueError("El nombre de usuario no puede estar vacío.")
    if password is not None:
        if email is None:
            raise ValueError("El email es obligatorio para crear credenciales.")
        if not 8 <= len(password) <= 128:
            raise ValueError("La contraseña debe tener entre 8 y 128 caracteres.")
        email = email.strip().lower()
        if not extended_api._valid_email(email):
            raise ValueError("Escribe un correo electrónico válido.")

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
        if password is not None:
            existing_credentials = conn.execute(
                "SELECT sub FROM local_credentials WHERE email=?", (email,)
            ).fetchone()
            if existing_credentials and existing_credentials["sub"] != sub:
                raise ValueError("Ya existe una cuenta con ese correo.")
            conn.execute(
                """INSERT INTO local_credentials (email, sub, password_hash)
                   VALUES (?,?,?) ON CONFLICT(email) DO NOTHING""",
                (email, sub, extended_api._password_hash(password)),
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


def seed_loginable_demo_accounts(count: int = 2) -> list[dict[str, str]]:
    if not 1 <= count <= 5:
        raise ValueError("El número de cuentas demo debe estar entre 1 y 5.")

    accounts = [
        {
            "sub": uuid.uuid4().hex,
            "username": f"LUMEN Demo {index}",
            "email": f"lumen-demo-{index}@example.test",
            "password": secrets.token_urlsafe(18),
        }
        for index in range(1, count + 1)
    ]

    main.init_db()
    extended_api.init_mobile_schema()
    conn = main.db()
    try:
        for account in accounts:
            existing = conn.execute(
                "SELECT sub FROM accounts WHERE email=?",
                (account["email"],),
            ).fetchone()
            if existing is not None:
                raise ValueError(
                    f"Ya existe una cuenta demo para {account['email']}; "
                    "no se modificó."
                )
    finally:
        conn.close()

    for account in accounts:
        seed_demo_account(
            sub=account["sub"],
            username=account["username"],
            email=account["email"],
            password=account["password"],
        )
    return accounts


def main_cli() -> None:
    parser = argparse.ArgumentParser(
        description="Crea datos demo para cuentas LUMEN."
    )
    account_group = parser.add_mutually_exclusive_group()
    account_group.add_argument(
        "--sub",
        help="Claim sub de la cuenta en el access token LUMEN válido.",
    )
    account_group.add_argument(
        "--create-login-accounts",
        type=int,
        metavar="COUNT",
        help="Crea entre 1 y 5 cuentas demo autenticables y sus partidas.",
    )
    parser.add_argument("--username", default="Diego")
    parser.add_argument("--email")
    args = parser.parse_args()

    if args.create_login_accounts is not None:
        accounts = seed_loginable_demo_accounts(args.create_login_accounts)
        print("Credenciales demo (guárdalas; no se vuelven a mostrar):")
        for account in accounts:
            print(
                f"{account['username']}: "
                f"email={account['email']} password={account['password']}"
            )
        return
    if not args.sub:
        parser.error("indica --sub o --create-login-accounts COUNT")

    result = seed_demo_account(args.sub, args.username, args.email)
    print(
        f"Cuenta demo lista para {args.username!r}; "
        f"partida creada: {'sí' if result['save_created'] else 'no, ya existía'}."
    )


if __name__ == "__main__":
    main_cli()
