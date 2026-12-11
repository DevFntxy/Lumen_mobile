import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import test from "node:test";

const projectDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const outputDirectory = join(projectDirectory, "dist");
const buildScript = join(projectDirectory, "scripts", "build.mjs");

test("production build requires a public HTTPS API", () => {
  const result = spawnSync(process.execPath, [buildScript], {
    cwd: projectDirectory,
    env: { ...process.env, LUMEN_API_BASE_URL: "" },
    encoding: "utf8"
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /LUMEN_API_BASE_URL/);
});

test("production build packages the installable shell and public settings", () => {
  rmSync(outputDirectory, { recursive: true, force: true });
  const publicKey = Buffer.from([4, ...new Array(64).fill(7)]).toString("base64url");
  const result = spawnSync(process.execPath, [buildScript], {
    cwd: projectDirectory,
    env: {
      ...process.env,
      LUMEN_API_BASE_URL: "https://api.example.test",
      LUMEN_PUSH_VAPID_PUBLIC_KEY: publicKey
    },
    encoding: "utf8"
  });
  try {
    assert.equal(result.status, 0, result.stderr);
    for (const file of ["index.html", "app.js", "offline-store.js", "sw.js", "manifest.json", "icons/Icon-192.png"]) {
      assert.equal(existsSync(join(outputDirectory, file)), true, `${file} is included in the build`);
    }
    const config = readFileSync(join(outputDirectory, "config.js"), "utf8");
    assert.match(config, /https:\/\/api\.example\.test/);
    assert.ok(config.includes(publicKey));
  } finally {
    rmSync(outputDirectory, { recursive: true, force: true });
  }
});
