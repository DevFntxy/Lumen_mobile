import json
import tempfile
import unittest
from pathlib import Path

import main
import seed_demo


class SeedDemoTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.database_url = main.DATABASE_URL
        database_path = Path(self.temp_dir.name) / "seed.db"
        main.DATABASE_URL = f"sqlite:///{database_path.as_posix()}"

    def tearDown(self):
        main.DATABASE_URL = self.database_url
        self.temp_dir.cleanup()

    def test_seed_creates_account_and_visible_demo_save(self):
        result = seed_demo.seed_demo_account("keycloak-sub-1", "Diego")

        self.assertEqual(result, {"account_seeded": True, "save_created": True})
        conn = main.db()
        try:
            account = conn.execute(
                "SELECT username FROM accounts WHERE sub=?", ("keycloak-sub-1",)
            ).fetchone()
            save = conn.execute(
                "SELECT data FROM game_saves WHERE sub=?", ("keycloak-sub-1",)
            ).fetchone()
            settings = conn.execute(
                "SELECT data FROM settings WHERE sub=?", ("keycloak-sub-1",)
            ).fetchone()
        finally:
            conn.close()

        self.assertEqual(account["username"], "Diego")
        data = json.loads(save["data"])
        self.assertEqual(data["level"], 3)
        self.assertEqual(
            data["story_flags"]["lumen_mobile"]["quests"]["entries"][0]["progress"],
            2,
        )
        self.assertIsNotNone(settings)

    def test_seed_is_idempotent_and_preserves_existing_save(self):
        seed_demo.seed_demo_account("keycloak-sub-1", "Diego")
        conn = main.db()
        try:
            conn.execute(
                "UPDATE game_saves SET data=? WHERE sub=?",
                (json.dumps({"chapter": "saved-by-game"}), "keycloak-sub-1"),
            )
            conn.commit()
        finally:
            conn.close()

        result = seed_demo.seed_demo_account("keycloak-sub-1", "Diego")

        self.assertFalse(result["save_created"])
        conn = main.db()
        try:
            rows = conn.execute(
                "SELECT data FROM game_saves WHERE sub=?", ("keycloak-sub-1",)
            ).fetchall()
        finally:
            conn.close()
        self.assertEqual(len(rows), 1)
        self.assertEqual(json.loads(rows[0]["data"]), {"chapter": "saved-by-game"})

    def test_seed_requires_a_keycloak_subject(self):
        with self.assertRaises(ValueError):
            seed_demo.seed_demo_account("  ")


if __name__ == "__main__":
    unittest.main()
