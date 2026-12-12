import { access, cp } from "node:fs/promises";
import { resolve } from "node:path";

const standalone = ".next/standalone";
const server = new URL("../.next/standalone/server.js", import.meta.url);

try {
  await access(server);
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  console.error("Production build is missing. Run npm run build first.");
  process.exit(1);
}

await Promise.all([
  cp(".next/static", `${standalone}/.next/static`, { recursive: true }),
  cp("public", `${standalone}/public`, { recursive: true }),
]);

process.env.VAANISETU_DB_PATH = resolve(process.env.VAANISETU_DB_PATH || "data/vaanisetu.sqlite");
process.env.HOSTNAME = "127.0.0.1";
process.env.NEXT_TELEMETRY_DISABLED = "1";
await import(server.href);
