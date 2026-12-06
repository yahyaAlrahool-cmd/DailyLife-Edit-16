import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const serverEntry = resolve(process.cwd(), ".output", "server", "index.mjs");
if (!existsSync(serverEntry)) {
  console.error(
    'Missing ".output/server/index.mjs". Run "npm run build" before "npm run preview".',
  );
  process.exit(1);
}

const port = process.env.PORT ?? process.env.NITRO_PORT ?? "3000";
const host = process.env.HOST ?? process.env.NITRO_HOST ?? "0.0.0.0";

process.env.NODE_ENV = process.env.NODE_ENV || "production";
process.env.PORT = port;
process.env.NITRO_PORT = port;
process.env.HOST = host;
process.env.NITRO_HOST = host;

await import(pathToFileURL(serverEntry).href);
