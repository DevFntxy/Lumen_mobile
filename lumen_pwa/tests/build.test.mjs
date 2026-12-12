import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { runInNewContext } from "node:vm";
import test from "node:test";

const projectDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const outputDirectory = join(projectDirectory, "dist");
const buildScript = join(projectDirectory, "scripts", "build.mjs");

test("manifest has the install metadata and correctly sized icons", () => {
  const manifest = JSON.parse(readFileSync(join(projectDirectory, "manifest.json"), "utf8"));
  assert.equal(manifest.name, "LUMEN");
  assert.equal(manifest.short_name, "LUMEN");
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.theme_color);
  assert.ok(manifest.background_color);
  const document = readFileSync(join(projectDirectory, "index.html"), "utf8");
  assert.match(document, new RegExp(`<meta name="theme-color" content="${manifest.theme_color}">`));
  assert.ok(manifest.icons.some(icon => icon.purpose.includes("maskable")));

  for (const icon of manifest.icons) {
    const [width, height] = icon.sizes.split("x").map(Number);
    const image = readFileSync(join(projectDirectory, icon.src));
    assert.equal(image.toString("hex", 0, 8), "89504e470d0a1a0a");
    assert.equal(image.readUInt32BE(16), width, `${icon.src} width`);
    assert.equal(image.readUInt32BE(20), height, `${icon.src} height`);
  }
});

test("local API config follows the PWA host on port 8000", () => {
  const configSource = readFileSync(join(projectDirectory, "config.js"), "utf8");
  for (const [pageUrl, expectedApiUrl] of [
    ["http://localhost:5000/", "http://localhost:8000"],
    ["http://172.26.62.55:5000/", "http://172.26.62.55:8000"]
  ]) {
    const window = { location: { href: pageUrl } };
    runInNewContext(configSource, { window, URL });
    assert.equal(window.LUMEN_CONFIG.apiBaseUrl, expectedApiUrl);
  }
});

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
