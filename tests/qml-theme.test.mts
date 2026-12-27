import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { createIsolatedRuntimeDir, findOnPath, isolateDesktopEnv, repoDir } from "./helpers/qml-test-utils.mts";

test("ArdoiseIcon: warning color reads the theme's yellow and follows a live theme switch", async (t) => {
  const quickshellPath = findOnPath("quickshell");
  if (!quickshellPath) {
    if (process.env.CI) throw new Error("quickshell must be installed in CI");
    t.skip("quickshell binary not found on system PATH; skipping warning-color runtime test");
    return;
  }

  const omarchyPath = process.env.OMARCHY_PATH || "/usr/share/omarchy";
  const commonsDir = path.join(omarchyPath, "shell", "Commons");
  if (!fs.existsSync(commonsDir)) {
    if (process.env.CI) {
      throw new Error("Omarchy shell Commons module must be provided in CI (OMARCHY_PATH=" + omarchyPath + ")");
    }
    t.skip("Omarchy shell Commons module not found; skipping warning-color runtime test");
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-warn-test-"));
  const currentDir = path.join(tmpDir, ".local", "state", "omarchy", "current");
  const currentThemeDir = path.join(currentDir, "theme");
  const themeNameFile = path.join(currentDir, "theme.name");

  // Mirrors omarchy-theme-set: colors.toml lives inside the swapped theme dir,
  // theme.name is a regular file written last beside it.
  const writeColors = (yellow: string) =>
    fs.writeFileSync(
      path.join(currentThemeDir, "colors.toml"),
      `mode = "light"\naccent = "#1e66f5"\nred = "#d20f39"\nyellow = "${yellow}"\nbackground = "#eff1f5"\nforeground = "#4c4f69"\n`,
      "utf8"
    );

  let child: ReturnType<typeof spawn> | null = null;
  try {
    fs.mkdirSync(currentThemeDir, { recursive: true });
    fs.symlinkSync(commonsDir, path.join(tmpDir, "Commons"));
    fs.symlinkSync(repoDir, path.join(tmpDir, "plugin"));
    writeColors("#df8e1d");
    fs.writeFileSync(themeNameFile, "catppuccin-latte", "utf8");

    // Import through the plugin module path so ArdoiseIcon's own
    // `../TodoStore.js` relative import still resolves.
    const harnessQml = `//@ pragma OmarchyLoadPatch
import QtQuick
import Quickshell
import "plugin/ui" as Ui

ShellRoot {
    id: root

    property bool beforeLogged: false
    property string initialColor: ""

    Ui.ArdoiseIcon {
        id: icon
        store: null
        forcedKey: "overdue"

        onThemeYellowChanged: root.checkState()
        onWarningColorChanged: root.checkState()
    }

    function checkState() {
        var cur = ("" + icon.warningColor).toLowerCase()
        if (!root.beforeLogged && icon.themeYellow !== "") {
            root.beforeLogged = true
            root.initialColor = cur
            console.log("[TEST] before=" + ("" + icon.warningColor))
            return
        }
        if (root.beforeLogged && cur !== root.initialColor) {
            console.log("[TEST] after=" + ("" + icon.warningColor))
            Qt.exit(0)
        }
    }

    // Fallback in case themeYellow loaded synchronously before signal connection
    Timer {
        interval: 25
        running: true
        repeat: true
        onTriggered: {
            root.checkState()
            if (root.beforeLogged) stop()
        }
    }

    // Safety fallback: if initial load or theme.name watch ever breaks, report
    // the current color cleanly so assertions fail fast instead of timing out.
    Timer {
        id: fallbackTimer
        interval: 4000
        running: true
        repeat: false
        onTriggered: {
            if (!root.beforeLogged) {
                console.log("[TEST] before=" + ("" + icon.warningColor))
            }
            console.log("[TEST] after=" + ("" + icon.warningColor))
            Qt.exit(0)
        }
    }
}
`;
    fs.writeFileSync(path.join(tmpDir, "shell.qml"), harnessQml, "utf8");

    const runtimeDir = createIsolatedRuntimeDir(tmpDir);
    let out = "";
    let themeSwitched = false;
    let switchTimerId: NodeJS.Timeout | undefined;
    child = spawn(quickshellPath, ["-p", tmpDir, "--no-color"], {
      env: isolateDesktopEnv(tmpDir, {
        ...process.env,
        HOME: tmpDir,
        XDG_RUNTIME_DIR: runtimeDir,
        WAYLAND_DISPLAY: "",
        DISPLAY: "",
        QT_QPA_PLATFORMTHEME: "",
        QT_QPA_PLATFORM: "offscreen"
      })
    });

    const handleChunk = (d: Buffer) => {
      out += String(d);
      if (!themeSwitched && /\[TEST\] before=\S+/.test(out)) {
        themeSwitched = true;
        // Brief 50ms settle so FileView's inotify watch on theme.name is active,
        // then perform a theme switch the way omarchy-theme-set does:
        // replace colors.toml, then rewrite theme.name.
        switchTimerId = setTimeout(() => {
          writeColors("#f9e2af");
          fs.writeFileSync(themeNameFile, "catppuccin", "utf8");
        }, 50);
        switchTimerId.unref?.();
      }
    };
    child.stdout?.on("data", handleChunk);
    child.stderr?.on("data", handleChunk);

    let timerId: NodeJS.Timeout | undefined;
    const closed = new Promise<void>((resolve) => child!.once("close", () => resolve()));
    const timedOut = new Promise<void>((resolve) => {
      timerId = setTimeout(resolve, 12000);
      timerId.unref?.();
    });
    await Promise.race([closed, timedOut]);
    if (timerId) clearTimeout(timerId);
    if (switchTimerId) clearTimeout(switchTimerId);
    if (child.exitCode === null) child.kill("SIGKILL");

    assert.ok(!/is not a type|ReferenceError|Type .* unavailable/i.test(out),
      "warning-color harness reported QML errors:\n" + out);

    const before = /\[TEST\] before=(\S+)/.exec(out)?.[1];
    const after = /\[TEST\] after=(\S+)/.exec(out)?.[1];
    assert.ok(before, "harness did not report `before`:\n" + out);
    assert.ok(after, "harness did not report `after`:\n" + out);

    // The theme's yellow must be read verbatim - not the hardcoded #df8e1d
    // fallback, and not the theme's red.
    assert.equal(before.toLowerCase(), "#df8e1d",
      "initial warning color should equal the theme's yellow key");

    // If the theme.name watch works, the live component re-reads colors.toml.
    // This guards the failure mode where watching colors.toml directly goes
    // deaf once omarchy-theme-set replaces its inode.
    assert.equal(after.toLowerCase(), "#f9e2af",
      "warning color should follow a live theme switch (theme.name watch)");
  } finally {
    if (child && child.exitCode === null) child.kill("SIGKILL");
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
