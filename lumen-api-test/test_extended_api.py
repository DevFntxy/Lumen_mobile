import asyncio
import copy
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import HTTPException
from starlette.requests import Request

import extended_api
import main


class ExtendedApiTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_url = main.DATABASE_URL
        database_path = Path(self.temp_dir.name) / "test.db"
        main.DATABASE_URL = f"sqlite:///{database_path.as_posix()}"
        main.init_db()
        extended_api.init_mobile_schema()

    def tearDown(self):
        main.DATABASE_URL = self.database_url
        self.temp_dir.cleanup()

    def _request(self, subject):
        return Request(
            {
                "type": "http",
                "headers": [],
                "state": {
                    "oidc_claims": {
                        "sub": subject,
                        "preferred_username": subject,
                        "email": f"{subject}@example.test",
                    }
                },
            }
        )

    def test_main_api_persists_saves_and_settings(self):
        created = main.create_save(sub="player-main")

        self.assertEqual(created["version"], 1)
        self.assertEqual(created["data"]["chapter"], "acto1_inicio")
        self.assertEqual(
            main.get_save(save_id=created["id"], sub="player-main")["data"],
            created["data"],
        )

        settings = main.Settings(values={"theme": "dark"})
        main.put_settings(body=settings, sub="player-main")
        self.assertEqual(main.get_settings(sub="player-main"), {"values": settings.values})

    def test_database_cursor_maps_pg8000_rows_by_column_name(self):
        class Cursor:
            description = (("id",), ("name",))

            def fetchone(self):
                return (7, "player")

            def fetchall(self):
                return [(8, "another-player")]

        cursor = main.DatabaseCursor(Cursor())
        self.assertEqual(cursor.fetchone(), {"id": 7, "name": "player"})
        self.assertEqual(
            cursor.fetchall(), [{"id": 8, "name": "another-player"}]
        )

    def test_feature_state_is_isolated_and_uses_atomic_save(self):
        request = self._request("player-1")
        data = {"entries": [{"id": "quest-1", "progress": 3}]}

        updated = extended_api.put_mobile_feature(
            "quests", extended_api.FeatureUpdate(data=data), request
        )

        self.assertEqual(updated["data"], data)
        with extended_api.db_connection() as conn:
            row = extended_api.latest_save(conn, "player-1", create=False)
            saved = json.loads(row["data"])
            self.assertEqual(
                saved["story_flags"]["lumen_mobile"]["quests"], data
            )
            self.assertIsNone(
                extended_api.latest_save(conn, "player-2", create=False)
            )

    def test_claiming_quest_grants_reward_once_in_game_save(self):
        request = self._request("player-1")
        quests = copy.deepcopy(extended_api.DEFAULT_FEATURES["quests"])
        quests["entries"][0]["progress"] = quests["entries"][0]["target"]
        extended_api.put_mobile_feature(
            "quests", extended_api.FeatureUpdate(data=quests), request
        )

        result = extended_api.claim_feature_reward(
            "quests", "dragon-bane", request
        )
        self.assertTrue(result["data"]["entries"][0]["reward_claimed"])

        with extended_api.db_connection() as conn:
            row = extended_api.latest_save(conn, "player-1", create=False)
            saved = json.loads(row["data"])
        self.assertEqual(saved["exp"], 0)
        self.assertEqual(saved["inventory"][0], {
            "item_id": "scrap",
            "qty": 250,
            "slot": None,
        })

        with self.assertRaises(HTTPException) as error:
            extended_api.claim_feature_reward("quests", "dragon-bane", request)
        self.assertEqual(error.exception.status_code, 409)

    def test_access_token_requires_valid_signature_issuer_and_client(self):
        private_key = rsa.generate_private_key(
            public_exponent=65537,
            key_size=2048,
        )
        now = int(extended_api.datetime.now(extended_api.timezone.utc).timestamp())
        token = jwt.encode(
            {
                "sub": "player-1",
                "iss": extended_api.OIDC_ISSUER,
                "azp": extended_api.OIDC_CLIENT_ID,
                "aud": "account",
                "iat": now,
                "exp": now + 60,
            },
            private_key,
            algorithm="RS256",
            headers={"kid": "test-key"},
        )
        signing_key = SimpleNamespace(key=private_key.public_key())

        with patch.object(
            extended_api.jwks_client,
            "get_signing_key_from_jwt",
            return_value=signing_key,
        ):
            claims = extended_api._validate_access_token(token)
            self.assertEqual(claims["sub"], "player-1")

            wrong_client = jwt.encode(
                {
                    "sub": "player-1",
                    "iss": extended_api.OIDC_ISSUER,
                    "azp": "untrusted-client",
                    "iat": now,
                    "exp": now + 60,
                },
                private_key,
                algorithm="RS256",
                headers={"kid": "test-key"},
            )
            with self.assertRaises(jwt.InvalidTokenError):
                extended_api._validate_access_token(wrong_client)

    def test_auth_middleware_validates_and_forwards_the_subject(self):
        private_key = rsa.generate_private_key(
            public_exponent=65537,
            key_size=2048,
        )
        now = int(extended_api.datetime.now(extended_api.timezone.utc).timestamp())
        token = jwt.encode(
            {
                "sub": "player-1",
                "iss": extended_api.OIDC_ISSUER,
                "azp": extended_api.OIDC_CLIENT_ID,
                "iat": now,
                "exp": now + 60,
            },
            private_key,
            algorithm="RS256",
            headers={"kid": "test-key"},
        )
        signing_key = SimpleNamespace(key=private_key.public_key())
        captured = {}

        async def app(scope, receive, send):
            captured.update(scope)

        async def receive():
            return {"type": "http.request", "body": b"", "more_body": False}

        async def send(message):
            return None

        scope = {
            "type": "http",
            "method": "GET",
            "path": "/me/oidc",
            "headers": [(b"authorization", f"Bearer {token}".encode())],
            "state": {},
        }
        middleware = extended_api.KeycloakAccessTokenMiddleware(app)

        with patch.object(
            extended_api.jwks_client,
            "get_signing_key_from_jwt",
            return_value=signing_key,
        ):
            asyncio.run(middleware(scope, receive, send))

        self.assertIn((b"authorization", b"Bearer player-1"), captured["headers"])
        self.assertEqual(captured["state"]["oidc_claims"]["sub"], "player-1")


if __name__ == "__main__":
    unittest.main()
