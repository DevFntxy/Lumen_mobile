import { cpSync, copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const projectDirectory = dirname(dirname(fileURLToPath(import.meta.url)));
const outputDirectory = join(projectDirectory, "dist");
const apiBaseUrl = process.env.LUMEN_API_BASE_URL?.replace(/\/+$/, "");
const publicKey = process.env.LUMEN_PUSH_VAPID_PUBLIC_KEY || "";

if (!apiBaseUrl) {
  throw new Error("Define LUMEN_API_BASE_URL con la URL HTTPS pública del API.");
}

const apiUrl = new URL(apiBaseUrl);
if (apiUrl.protocol !== "https:" || apiUrl.username || apiUrl.password) {
  throw new Error("LUMEN_API_BASE_URL debe ser HTTPS y no incluir credenciales.");
}
if (publicKey) {
  if (!/^[A-Za-z0-9_-]+$/.test(publicKey)) {
    throw new Error("LUMEN_PUSH_VAPID_PUBLIC_KEY no tiene formato base64url.");
  }
  const keyBytes = Buffer.from(publicKey, "base64url");
  if (keyBytes.length !== 65 || keyBytes[0] !== 4) {
    throw new Error("LUMEN_PUSH_VAPID_PUBLIC_KEY debe ser una clave pública P-256.");
  }
}

rmSync(outputDirectory, { recursive: true, force: true });
mkdirSync(outputDirectory, { recursive: true });

for (const file of ["index.html", "styles.css", "app.js", "offline-store.js", "sw.js", "manifest.json"]) {
  copyFileSync(join(projectDirectory, file), join(outputDirectory, file));
}
for (const directory of ["assets", "icons"]) {
  cpSync(join(projectDirectory, directory), join(outputDirectory, directory), { recursive: true });
}
writeFileSync(
  join(outputDirectory, "config.js"),
  `window.LUMEN_CONFIG = Object.freeze(${JSON.stringify({
    apiBaseUrl,
    vapidPublicKey: publicKey
  })});\n`
);
