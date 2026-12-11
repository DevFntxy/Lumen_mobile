import asyncio
import copy
import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import jwt
from fastapi import BackgroundTasks, HTTPException
from starlette.requests import Request

import extended_api
import main


class ExtendedApiTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_url = main.DATABASE_URL
        self.jwt_secret = extended_api.JWT_SECRET
        extended_api.JWT_SECRET = "test-secret-with-more-than-32-characters"
        database_path = Path(self.temp_dir.name) / "test.db"
        main.DATABASE_URL = f"sqlite:///{database_path.as_posix()}"
        main.init_db()
        extended_api.init_mobile_schema()

    def tearDown(self):
        main.DATABASE_URL = self.database_url
        extended_api.JWT_SECRET = self.jwt_secret
        self.temp_dir.cleanup()

    def _request(self, subject):
        return Request(
            {
                "type": "http",
                "headers": [],
                "state": {
                    "auth_claims": {
                        "sub": subject,
                        "preferred_username": subject,
                        "email": f"{subject}@example.test",
                    }
                },
            }
        )

    def _update_save(self, **kwargs):
        return main.update_save(background_tasks=BackgroundTasks(), **kwargs)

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
        saved = main.get_settings(sub="player-main")["values"]
        self.assertEqual(saved["theme"], "dark")
        self.assertEqual(saved["language"], "es")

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

    def test_database_cursor_supports_iteration(self):
        class Cursor:
            description = (("id",),)

            def __init__(self):
                self.rows = iter([(1,), (2,)])

            def fetchone(self):
                return next(self.rows, None)

        self.assertEqual(
            list(main.DatabaseCursor(Cursor())),
            [{"id": 1}, {"id": 2}],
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

    def test_account_feature_defaults_are_persisted_before_reading(self):
        request = self._request("player-defaults")

        result = extended_api.get_mobile_feature("quests", request)

        self.assertEqual(result["data"], extended_api.DEFAULT_FEATURES["quests"])
        with extended_api.db_connection() as conn:
            row = extended_api.latest_save(conn, "player-defaults", create=False)
            saved = json.loads(row["data"])
            settings = conn.execute(
                "SELECT data FROM settings WHERE sub=?", ("player-defaults",)
            ).fetchone()
        self.assertEqual(
            saved["story_flags"]["lumen_mobile"]["quests"], result["data"]
        )
        self.assertEqual(json.loads(settings["data"])["language"], "es")

    def test_new_achievements_are_merged_without_resetting_existing_progress(self):
        created = main.create_save(sub="player-old-achievements")
        save_data = dict(created["data"])
        existing_entry = {
            "id": "first-contact",
            "name": "Primer contacto",
            "description": "Identifica tu primera unidad.",
            "progress": 1,
            "target": 1,
            "reward": "100 XP",
            "completed_at": "2026-01-01T00:00:00+00:00",
            "reward_claimed": True,
        }
        save_data["story_flags"] = {
            "lumen_mobile": {
                "achievements": {"entries": [existing_entry], "total": 24}
            }
        }
        self._update_save(
            save_id=created["id"],
            body=main.SaveUpdate(
                version=created["version"],
                data=main.SaveData(**save_data),
            ),
            sub="player-old-achievements",
        )

        result = extended_api.get_mobile_feature(
            "achievements", self._request("player-old-achievements")
        )["data"]
        entries = {entry["id"]: entry for entry in result["entries"]}

        self.assertTrue(entries["first-contact"]["reward_claimed"])
        self.assertEqual(entries["first-contact"]["progress"], 1)
        self.assertEqual(entries["first-conversation"]["progress"], 0)
        self.assertIn("first-chest", entries)

    def test_settings_are_shared_and_updates_preserve_other_values(self):
        sub = main.get_sub(authorization="Bearer player-settings")
        defaults = main.get_settings(sub=sub)["values"]
        self.assertEqual(defaults["language"], "es")
        self.assertTrue(defaults["notifications_enabled"])

        main.put_settings(
            main.Settings(values={"language": "en", "sound_volume": 0.25}),
            sub=sub,
        )
        main.put_settings(
            main.Settings(values={"language_code": "es"}),
            sub=sub,
        )

        values = main.get_settings(sub=sub)["values"]
        self.assertEqual(values["language"], "es")
        self.assertEqual(values["language_code"], "es")
        self.assertEqual(values["sound_volume"], 0.25)
        self.assertTrue(values["notifications_enabled"])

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

    def test_progress_reflects_the_latest_game_save(self):
        created = main.create_save(sub="player-progress")
        body = main.SaveUpdate(
            version=created["version"],
            data=main.SaveData(
                scene="Exterior_Fabrica",
                checkpoint_id="Puerta_Norte",
                chapter="acto1_inicio",
                level=4,
                exp=35,
                unlocked_zones=[
                    "Interior_Fabrica",
                    "Exterior_Fabrica",
                    "Avenida_Fabrica",
                ],
                playtime_seconds=1830,
            ),
        )
        self._update_save(
            save_id=created["id"],
            body=body,
            sub="player-progress",
        )

        progress = extended_api.get_player_progress(
            self._request("player-progress")
        )

        self.assertEqual(progress["current_scene"], "Exterior_Fabrica")
        self.assertEqual(progress["checkpoint_id"], "Puerta_Norte")
        self.assertEqual(progress["level"], 4)
        self.assertEqual(progress["exp"], 35)
        self.assertEqual(progress["playtime_seconds"], 1830)
        self.assertEqual(progress["zones_unlocked"], 3)
        self.assertEqual(
            progress["unlocked_zones"],
            ["Avenida_Fabrica", "Exterior_Fabrica", "Interior_Fabrica"],
        )
        self.assertEqual(progress["zones_total"], 5)
        self.assertEqual(progress["act_progress"], 0.6)
        self.assertEqual(progress["overall_completion"], 0.6)
        self.assertEqual(progress["achievements_total"], 24)

    def test_game_achievement_unlock_is_visible_and_claimable(self):
        created = main.create_save(sub="player-achievement-unlock")
        save_data = dict(created["data"])
        save_data["unlocked_achievements"] = ["first-conversation"]
        self._update_save(
            save_id=created["id"],
            body=main.SaveUpdate(
                version=created["version"],
                data=main.SaveData(**save_data),
            ),
            sub="player-achievement-unlock",
        )
        request = self._request("player-achievement-unlock")

        achievements = extended_api.get_mobile_feature("achievements", request)["data"]
        first_conversation = next(
            entry
            for entry in achievements["entries"]
            if entry["id"] == "first-conversation"
        )
        progress = extended_api.get_player_progress(request)
        claimed = extended_api.claim_feature_reward(
            "achievements", "first-conversation", request
        )

        self.assertEqual(first_conversation["progress"], 1)
        self.assertEqual(progress["achievements_unlocked"], 1)
        self.assertEqual(progress["unlocked_achievements"], ["first-conversation"])
        self.assertTrue(
            next(
                entry
                for entry in claimed["data"]["entries"]
                if entry["id"] == "first-conversation"
            )["reward_claimed"]
        )
        with extended_api.db_connection() as conn:
            row = extended_api.latest_save(
                conn, "player-achievement-unlock", create=False
            )
            saved = json.loads(row["data"])
        self.assertEqual(saved["exp"], 50)

    def test_npc_codex_unlock_is_reflected_in_mobile_codex_and_progress(self):
        created = main.create_save(sub="player-npc-unlock")
        save_data = dict(created["data"])
        save_data["unlocked_codex_entries"] = ["sentinel"]
        self._update_save(
            save_id=created["id"],
            body=main.SaveUpdate(
                version=created["version"],
                data=main.SaveData(**save_data),
            ),
            sub="player-npc-unlock",
        )
        request = self._request("player-npc-unlock")

        codex = extended_api.get_mobile_feature("codex", request)["data"]
        sentinel = next(
            entry for entry in codex["entries"] if entry["id"] == "sentinel"
        )
        progress = extended_api.get_player_progress(request)

        self.assertTrue(sentinel["is_unlocked"])
        self.assertEqual(progress["codex_unlocked"], 2)

    def test_inventory_exposes_items_from_the_latest_game_save(self):
        created = main.create_save(sub="player-inventory")
        save_data = dict(created["data"])
        save_data["inventory"] = [
            {"item_id": "bateria", "qty": 2, "slot": 0}
        ]
        self._update_save(
            save_id=created["id"],
            body=main.SaveUpdate(
                version=created["version"],
                data=main.SaveData(**save_data),
            ),
            sub="player-inventory",
        )

        inventory = extended_api.get_inventory(self._request("player-inventory"))

        self.assertEqual(len(inventory), 1)
        self.assertEqual(inventory[0]["id"], "bateria")
        self.assertEqual(inventory[0]["quantity"], 2)
        self.assertEqual(inventory[0]["type"], "component")

    def test_push_subscriptions_are_validated_and_scoped_to_the_account(self):
        request = self._request("player-push")
        subscription = {
            "endpoint": "https://fcm.googleapis.com/subscription/opaque-token",
            "keys": {"p256dh": "public-key", "auth": "auth-secret"},
        }
        with patch.dict(os.environ, {
            "LUMEN_VAPID_PRIVATE_KEY": "test-key",
            "LUMEN_VAPID_SUBJECT": "mailto:admin@example.test",
        }):
            result = extended_api.put_push_subscription(
                extended_api.PushSubscriptionRequest(subscription=subscription),
                request,
            )
        self.assertTrue(result["ok"])

        with extended_api.db_connection() as conn:
            row = conn.execute(
                "SELECT sub, subscription FROM push_subscriptions WHERE endpoint=?",
                (subscription["endpoint"],),
            ).fetchone()
        self.assertEqual(row["sub"], "player-push")
        self.assertEqual(json.loads(row["subscription"]), subscription)

        extended_api.delete_push_subscription(
            extended_api.PushSubscriptionDelete(endpoint=subscription["endpoint"]),
            request,
        )
        with extended_api.db_connection() as conn:
            self.assertIsNone(conn.execute(
                "SELECT endpoint FROM push_subscriptions WHERE endpoint=?",
                (subscription["endpoint"],),
            ).fetchone())

    def test_push_subscription_requires_vapid_config_and_https(self):
        request = self._request("player-push-validation")
        subscription = {
            "endpoint": "http://push.example.test/subscription",
            "keys": {"p256dh": "public-key", "auth": "auth-secret"},
        }
        with patch.dict(os.environ, {
            "LUMEN_VAPID_PRIVATE_KEY": "",
            "LUMEN_VAPID_SUBJECT": "",
        }):
            with self.assertRaises(HTTPException) as missing_config:
                extended_api.put_push_subscription(
                    extended_api.PushSubscriptionRequest(subscription=subscription),
                    request,
                )
        self.assertEqual(missing_config.exception.status_code, 503)

        with patch.dict(os.environ, {
            "LUMEN_VAPID_PRIVATE_KEY": "test-key",
            "LUMEN_VAPID_SUBJECT": "mailto:admin@example.test",
        }):
            with self.assertRaises(HTTPException) as invalid_endpoint:
                extended_api.put_push_subscription(
                    extended_api.PushSubscriptionRequest(subscription=subscription),
                    request,
                )
        self.assertEqual(invalid_endpoint.exception.status_code, 422)
        subscription["endpoint"] = "https://untrusted.example.test/subscription"
        with patch.dict(os.environ, {
            "LUMEN_VAPID_PRIVATE_KEY": "test-key",
            "LUMEN_VAPID_SUBJECT": "mailto:admin@example.test",
        }):
            with self.assertRaises(HTTPException) as untrusted_endpoint:
                extended_api.put_push_subscription(
                    extended_api.PushSubscriptionRequest(subscription=subscription),
                    request,
                )
        self.assertEqual(untrusted_endpoint.exception.status_code, 422)

    def test_game_save_schedules_push_delivery_after_success(self):
        created = main.create_save(sub="player-push-delivery")
        background_tasks = BackgroundTasks()
        with patch.object(main, "save_update_notifier") as notifier:
            main.update_save(
                save_id=created["id"],
                body=main.SaveUpdate(
                    version=created["version"],
                    data=main.SaveData(**created["data"]),
                ),
                background_tasks=background_tasks,
                sub="player-push-delivery",
            )
            asyncio.run(background_tasks())
        notifier.assert_called_once_with("player-push-delivery")

    def test_game_save_sends_push_only_to_the_subscribed_account(self):
        subscription = {
            "endpoint": "https://fcm.googleapis.com/player-a",
            "keys": {"p256dh": "public-key", "auth": "auth-secret"},
        }
        request = self._request("player-push-send")
        background_tasks = BackgroundTasks()
        webpush = Mock()
        push_module = types.SimpleNamespace(
            WebPushException=type("WebPushException", (Exception,), {}),
            webpush=webpush,
        )
        with patch.dict(os.environ, {
            "LUMEN_VAPID_PRIVATE_KEY": "test-key",
            "LUMEN_VAPID_SUBJECT": "mailto:admin@example.test",
        }), patch.dict(sys.modules, {"pywebpush": push_module}):
            extended_api.put_push_subscription(
                extended_api.PushSubscriptionRequest(subscription=subscription),
                request,
            )
            created = main.create_save(sub="player-push-send")
            main.update_save(
                save_id=created["id"],
                body=main.SaveUpdate(
                    version=created["version"],
                    data=main.SaveData(**created["data"]),
                ),
                background_tasks=background_tasks,
                sub="player-push-send",
            )
            asyncio.run(background_tasks())

        webpush.assert_called_once()
        self.assertEqual(
            webpush.call_args.kwargs["subscription_info"],
            subscription,
        )
        self.assertEqual(
            webpush.call_args.kwargs["vapid_private_key"],
            "test-key",
        )

    def test_local_registration_login_and_refresh_rotate_tokens(self):
        registration = extended_api.register(
            extended_api.RegisterRequest(
                username="  Operador  ",
                email=" PLAYER@example.test ",
                password="correct-horse-battery",
            )
        )
        claims = extended_api._validate_access_token(registration["access_token"])
        self.assertEqual(claims["email"], "player@example.test")
        self.assertEqual(claims["preferred_username"], "Operador")

        with self.assertRaises(HTTPException) as duplicate:
            extended_api.register(
                extended_api.RegisterRequest(
                    username="Other",
                    email="player@example.test",
                    password="correct-horse-battery",
                )
            )
        self.assertEqual(duplicate.exception.status_code, 409)

        with self.assertRaises(HTTPException) as bad_password:
            extended_api.login(
                extended_api.LoginRequest(
                    email="player@example.test",
                    password="incorrect-password",
                )
            )
        self.assertEqual(bad_password.exception.status_code, 401)

        login = extended_api.login(
            extended_api.LoginRequest(
                email="PLAYER@example.test",
                password="correct-horse-battery",
            )
        )
        refreshed = extended_api.refresh_session(
            extended_api.RefreshRequest(refresh_token=login["refresh_token"])
        )
        self.assertEqual(
            extended_api._validate_access_token(refreshed["access_token"])["sub"],
            claims["sub"],
        )
        with self.assertRaises(HTTPException) as replay:
            extended_api.refresh_session(
                extended_api.RefreshRequest(refresh_token=login["refresh_token"])
            )
        self.assertEqual(replay.exception.status_code, 401)

    def test_auth_profile_and_password_change_use_local_account(self):
        registration = extended_api.register(
            extended_api.RegisterRequest(
                username="player-profile",
                email="player-profile@example.test",
                password="initial-password",
            )
        )
        request = Request(
            {
                "type": "http",
                "headers": [],
                "state": {
                    "auth_claims": extended_api._validate_access_token(
                        registration["access_token"]
                    )
                },
            }
        )

        profile = extended_api.auth_me(request)
        self.assertEqual(profile["username"], "player-profile")
        self.assertEqual(profile["email"], "player-profile@example.test")
        self.assertTrue(profile["created_at"])

        extended_api.change_password(
            extended_api.PasswordChangeRequest(
                current_password="initial-password",
                new_password="replacement-password",
            ),
            request,
        )
        with self.assertRaises(HTTPException) as old_password:
            extended_api.login(
                extended_api.LoginRequest(
                    email="player-profile@example.test",
                    password="initial-password",
                )
            )
        self.assertEqual(old_password.exception.status_code, 401)
        self.assertTrue(
            extended_api.login(
                extended_api.LoginRequest(
                    email="player-profile@example.test",
                    password="replacement-password",
                )
            )["access_token"]
        )

    def test_auth_middleware_validates_and_forwards_local_subject(self):
        session = extended_api.register(
            extended_api.RegisterRequest(
                username="player-1",
                email="player-1@example.test",
                password="correct-horse-battery",
            )
        )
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
            "path": "/auth/me",
            "headers": [
                (b"authorization", f"Bearer {session['access_token']}".encode())
            ],
            "state": {},
        }
        middleware = extended_api.LocalAccessTokenMiddleware(app)
        asyncio.run(middleware(scope, receive, send))

        self.assertIn(
            (b"authorization", f"Bearer {session['user']['sub']}".encode()),
            captured["headers"],
        )
        self.assertEqual(
            captured["state"]["auth_claims"]["sub"],
            session["user"]["sub"],
        )


if __name__ == "__main__":
    unittest.main()
