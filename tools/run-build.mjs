import { spawn } from "node:child_process";
import { resolve } from "node:path";

const viteBin = resolve(process.cwd(), "node_modules", "vite", "bin", "vite.js");
const args = process.argv.slice(2);

const child = spawn(process.execPath, [viteBin, "build", ...args], {
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "production",
  },
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
