import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import { findOnPath } from "./qml-test-utils.mts";

export interface WaylandTestSession {
  /** Environment variables to merge into Quickshell child processes. */
  env: Record<string, string | undefined>;
  /** True when running inside a private headless compositor (never touches the live desktop). */
  isolated: boolean;
  /** Name of the compositor backing this session (e.g. "sway", "labwc", or "live"). */
  compositor: string;
  /** Tear down the private compositor and temporary runtime directory. */
  cleanup: () => void;
}

export interface AcquireWaylandResult {
  session: WaylandTestSession | null;
  skipReason: string | null;
}

function findWaylandSocket(runtimeDir: string): string | null {
  try {
    const entries = fs.readdirSync(runtimeDir);
    for (const entry of entries) {
      if (entry.startsWith("wayland-") && !entry.endsWith(".lock")) {
        return entry;
      }
    }
  } catch {
    // Directory may not exist yet or was removed.
  }
  return null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Acquire a Wayland display environment for windowed Quickshell tests without
 * popping up windows or stealing keyboard focus on the user's live desktop.
 *
 * Resolution order:
 * 1. Spawn an isolated headless wlroots compositor (`sway` or `labwc`) with
 *    `WLR_BACKENDS=headless` + `WLR_LIBINPUT_NO_DEVICES=1` + `WLR_RENDERER=pixman`
 *    in a private `XDG_RUNTIME_DIR`. Supports `wlr-layer-shell` completely offscreen.
 * 2. If no headless compositor is installed and `WINDOWED_LIVE=1` is explicitly set,
 *    fall back to the caller's live `WAYLAND_DISPLAY`.
 * 3. Otherwise return `session: null` with a skip reason so tests never hijack
 *    the user's active desktop session by surprise.
 */
export async function acquireWaylandSession(): Promise<AcquireWaylandResult> {
  if (process.env.CI) {
    return {
      session: null,
      skipReason: "local-only: QuickAdd/PanelWindow needs a wlr-layer-shell compositor; CI covers the core harness instead"
    };
  }

  const headlessBin = findOnPath("sway")
    ? { name: "sway", bin: findOnPath("sway")! }
    : findOnPath("labwc")
      ? { name: "labwc", bin: findOnPath("labwc")! }
      : null;

  if (headlessBin && process.env.WINDOWED_LIVE !== "1") {
    const runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-wl-"));
    fs.chmodSync(runtimeDir, 0o700);

    const baseEnv: Record<string, string | undefined> = { ...process.env };
    delete baseEnv.WAYLAND_DISPLAY;
    delete baseEnv.DISPLAY;
    delete baseEnv.HYPRLAND_INSTANCE_SIGNATURE;
    delete baseEnv.SWAYSOCK;
    delete baseEnv.I3SOCK;

    let args: string[] = [];
    if (headlessBin.name === "sway") {
      const cfgPath = path.join(runtimeDir, "sway.conf");
      fs.writeFileSync(cfgPath, "output HEADLESS-1 resolution 1920x1080\n", "utf8");
      args = ["--config", cfgPath];
    } else if (headlessBin.name === "labwc") {
      const cfgDir = path.join(runtimeDir, "labwc-cfg");
      fs.mkdirSync(cfgDir, { recursive: true });
      args = ["-C", cfgDir];
    }

    let child: ChildProcess | null = null;
    let exited = false;
    let cleaningUp = false;
    let stderrLog = "";

    const removeRuntimeDir = () => {
      try {
        fs.rmSync(runtimeDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    };

    const cleanup = () => {
      cleaningUp = true;
      if (child && !exited) {
        try {
          child.kill("SIGTERM");
        } catch {
          // ignore
        }
      }
      removeRuntimeDir();
    };

    try {
      child = spawn(headlessBin.bin, args, {
        stdio: ["ignore", "ignore", "pipe"],
        env: {
          ...baseEnv,
          XDG_RUNTIME_DIR: runtimeDir,
          WLR_BACKENDS: "headless",
          WLR_LIBINPUT_NO_DEVICES: "1",
          WLR_RENDERER: "pixman",
          NO_AT_BRIDGE: "1"
        }
      });

      child.stderr?.on("data", (chunk: Buffer) => {
        if (stderrLog.length < 4096) stderrLog += chunk.toString("utf8");
      });
      child.on("exit", () => {
        exited = true;
        if (cleaningUp) removeRuntimeDir();
      });

      const onProcessExit = () => cleanup();
      process.once("exit", onProcessExit);

      let socketName: string | null = null;
      const deadline = Date.now() + 4000;
      while (Date.now() < deadline && !exited) {
        socketName = findWaylandSocket(runtimeDir);
        if (socketName) break;
        await sleep(50);
      }

      if (socketName && !exited) {
        // Brief settle so the headless output & layer-shell globals are advertised.
        await sleep(100);
        return {
          session: {
            env: {
              XDG_RUNTIME_DIR: runtimeDir,
              WAYLAND_DISPLAY: socketName,
              DISPLAY: undefined,
              HYPRLAND_INSTANCE_SIGNATURE: undefined,
              QT_QPA_PLATFORM: "wayland"
            },
            isolated: true,
            compositor: headlessBin.name,
            cleanup: () => {
              process.off("exit", onProcessExit);
              cleanup();
            }
          },
          skipReason: null
        };
      }

      cleanup();
      process.off("exit", onProcessExit);
    } catch {
      cleanup();
    }
  }

  if (process.env.WINDOWED_LIVE === "1") {
    if (!process.env.WAYLAND_DISPLAY) {
      return {
        session: null,
        skipReason: "WINDOWED_LIVE=1 requested, but WAYLAND_DISPLAY is not set"
      };
    }
    return {
      session: {
        env: {
          WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY
        },
        isolated: false,
        compositor: "live",
        cleanup: () => {}
      },
      skipReason: null
    };
  }

  return {
    session: null,
    skipReason:
      "no headless Wayland compositor (sway/labwc) found; skipping to avoid stealing desktop focus (install sway or labwc for invisible offscreen runs, or run npm run test:windowed:live)"
  };
}
