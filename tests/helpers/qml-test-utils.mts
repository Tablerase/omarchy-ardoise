import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

export const repoDir = path.resolve(import.meta.dirname, "../..");

export interface SpawnAsyncOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeout?: number;
}

export interface SpawnAsyncResult {
  status: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/**
 * Non-blocking equivalent of `spawnSync` so concurrent `node:test` suites can
 * execute multiple Quickshell / git / shell subprocesses in parallel without
 * blocking the Node event loop.
 */
export function spawnAsync(
  command: string,
  args: string[],
  options: SpawnAsyncOptions = {}
): Promise<SpawnAsyncResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env,
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    let timeoutId: NodeJS.Timeout | undefined;
    let killId: NodeJS.Timeout | undefined;

    const cleanupTimers = () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = undefined;
      }
      if (killId) {
        clearTimeout(killId);
        killId = undefined;
      }
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });

    if (options.timeout && options.timeout > 0) {
      timeoutId = setTimeout(() => {
        timedOut = true;
        try {
          child.kill("SIGTERM");
        } catch {
          // ignore
        }
        killId = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            // ignore
          }
        }, 500);
        killId.unref?.();
      }, options.timeout);
      timeoutId.unref?.();
    }

    child.once("error", (err) => {
      cleanupTimers();
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    child.once("close", (status, signal) => {
      cleanupTimers();
      if (!settled) {
        settled = true;
        resolve({ status, signal, stdout, stderr, timedOut });
      }
    });
  });
}

/**
 * Create a private 0700 XDG_RUNTIME_DIR inside a test sandbox so offscreen
 * Quickshell runs never touch the user's real /run/user/<uid>/quickshell dir.
 */
export function createIsolatedRuntimeDir(sandboxDir: string): string {
  const runtimeDir = path.join(sandboxDir, "_xdg-runtime");
  fs.mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(runtimeDir, 0o700);
  } catch {
    // ignore
  }
  return runtimeDir;
}

/**
 * Extract the brace-balanced body of a named QML handler on the element
 * identified by `anchor`.
 *
 * Braces inside line comments and quoted strings are ignored so the match does
 * not terminate early. A plain non-greedy regex cannot do this: in a handler
 * like
 *
 *   onPositionChanged: { if (!x) { x = true } }
 *   onClicked: { doThing() }
 *
 * the first `}` closes an inner block, not the element.
 */
export function extractHandler(source: string, anchor: string, handler: string): string | null {
  const anchorAt = source.indexOf(anchor);
  if (anchorAt === -1) return null;
  const handlerAt = source.indexOf(handler, anchorAt);
  if (handlerAt === -1) return null;

  const open = source.indexOf("{", handlerAt);
  if (open === -1) return null;

  let depth = 0;
  let inLine = false;
  let inDouble = false;
  let inSingle = false;

  for (let i = open; i < source.length; i++) {
    const c = source[i];
    const next = source[i + 1];

    if (inLine) {
      if (c === "\n") inLine = false;
      continue;
    }
    if (inDouble) {
      if (c === "\\") i++;
      else if (c === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (c === "\\") i++;
      else if (c === "'") inSingle = false;
      continue;
    }

    if (c === "/" && next === "/") {
      inLine = true;
      i++;
      continue;
    }
    if (c === '"') { inDouble = true; continue; }
    if (c === "'") { inSingle = true; continue; }
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  return null;
}

/**
 * Resolve a binary on PATH without shelling out.
 *
 * `which` is a separate package on Arch and is absent from a bare container,
 * so `execSync("which ...")` fails there for the wrong reason - it looks like
 * the target is missing rather than the lookup tool. Scanning PATH directly
 * is dependency-free and correct in any minimal environment.
 */
export function findOnPath(bin: string): string | null {
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, bin);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return candidate;
    } catch {
      // not here; keep looking
    }
  }
  return null;
}

/**
 * Isolates a child Quickshell test process from the live desktop session so
 * automated tests can NEVER pop real desktop notifications, launch editors,
 * or clobber the user's clipboard.
 *
 * - Strips `DBUS_SESSION_BUS_ADDRESS` so D-Bus notification daemons are unreachable.
 * - Shadows `notify-send`, `omarchy-notification-send`, `omarchy-launch-editor`,
 *   and `wl-copy` with silent no-op stubs ahead of PATH.
 * - Points `OMARCHY_PATH` at a stub directory containing a silent
 *   `bin/omarchy-notification-send` (Commons/Ui are already symlinked into the sandbox).
 */
export function isolateDesktopEnv(
  sandboxDir: string,
  baseEnv: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  const stubBinDir = path.join(sandboxDir, "_test-bin");
  const stubOmarchyBinDir = path.join(sandboxDir, "_test-omarchy", "bin");
  fs.mkdirSync(stubBinDir, { recursive: true });
  fs.mkdirSync(stubOmarchyBinDir, { recursive: true });

  const writeStub = (dir: string, name: string, body: string) => {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, body, { mode: 0o755 });
    }
  };

  const noop = "#!/bin/sh\nexit 0\n";
  const drainStdin = "#!/bin/sh\ncat >/dev/null\nexit 0\n";
  writeStub(stubBinDir, "notify-send", noop);
  writeStub(stubBinDir, "omarchy-notification-send", noop);
  writeStub(stubBinDir, "omarchy-launch-editor", noop);
  writeStub(stubBinDir, "wl-copy", drainStdin);
  writeStub(stubOmarchyBinDir, "omarchy-notification-send", noop);

  const env: NodeJS.ProcessEnv = {
    ...baseEnv,
    PATH: stubBinDir + path.delimiter + (baseEnv.PATH || ""),
    OMARCHY_PATH: path.join(sandboxDir, "_test-omarchy"),
    GIT_TERMINAL_PROMPT: "0"
  };
  delete env.DBUS_SESSION_BUS_ADDRESS;
  for (const key of Object.keys(env)) {
    if (env[key] === undefined) delete env[key];
  }
  return env;
}
