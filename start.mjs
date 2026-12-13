import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.join(rootDir, "backend");
const frontendDir = path.join(rootDir, "frontend");
const isWin = process.platform === "win32";

function runSync(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit", shell: isWin });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (!existsSync(path.join(frontendDir, "node_modules"))) {
  console.log("[setup] Installing frontend dependencies...");
  runSync("npm", ["install"], frontendDir);
}

const wrapperName = isWin ? "mvnw.cmd" : "mvnw";
const wrapperPath = path.join(backendDir, wrapperName);
let mavenCmd = "mvn";
if (existsSync(wrapperPath)) {
  if (!isWin) {
    try {
      chmodSync(wrapperPath, 0o755);
    } catch {
      // Ignore permission errors if filesystem does not support chmod
    }
  }
  mavenCmd = isWin ? wrapperName : "./mvnw";
}

function prefixOutput(stream, label) {
  let buffer = "";
  stream.on("data", (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      console.log(`[${label}] ${line}`);
    }
  });
  stream.on("end", () => {
    if (buffer) console.log(`[${label}] ${buffer}`);
  });
}

function startService(label, command, args, cwd) {
  const child = spawn(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"], shell: isWin });
  prefixOutput(child.stdout, label);
  prefixOutput(child.stderr, label);
  return child;
}

console.log("[runner] Starting backend (http://localhost:8080) and frontend (http://localhost:5173)...");
const backend = startService("backend", mavenCmd, ["spring-boot:run"], backendDir);
const frontend = startService("frontend", "npm", ["run", "dev"], frontendDir);

let shuttingDown = false;
function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  if (isWin && child.pid) {
    spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
  } else {
    child.kill("SIGTERM");
  }
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  stopChild(frontend);
  stopChild(backend);
  process.exit(code);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

for (const [label, child] of [["backend", backend], ["frontend", frontend]]) {
  child.on("exit", (code) => {
    if (!shuttingDown) {
      console.error(`[${label}] exited with code ${code ?? 0}. Stopping all services...`);
      shutdown(code ?? 1);
    }
  });
}
