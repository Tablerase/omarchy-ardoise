import fs from "node:fs";
import path from "node:path";

export const repoDir = path.resolve(import.meta.dirname, "../..");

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
    OMARCHY_PATH: path.join(sandboxDir, "_test-omarchy")
  };
  delete env.DBUS_SESSION_BUS_ADDRESS;
  for (const key of Object.keys(env)) {
    if (env[key] === undefined) delete env[key];
  }
  return env;
}
