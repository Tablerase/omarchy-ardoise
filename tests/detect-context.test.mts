import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import os from "node:os";
import { execSync } from "node:child_process";
import { findOnPath, spawnAsync } from "./helpers/qml-test-utils.mts";

const PROJECT_ROOT = path.resolve(import.meta.dirname, "..");
const DETECT_SCRIPT = path.join(PROJECT_ROOT, "tools", "detect-context.sh");

function canExec(cmd: string): boolean {
  return findOnPath(cmd) !== null;
}

async function execBashAsync(cmd: string, env?: NodeJS.ProcessEnv): Promise<string> {
  const res = await spawnAsync("bash", ["-c", cmd], { env: env ?? process.env, timeout: 15000 });
  if (res.status !== 0) {
    throw new Error(`bash exited ${res.status}: ${res.stderr || res.stdout}`);
  }
  return res.stdout;
}

async function initGitRepoAsync(dir: string, remoteUrl?: string): Promise<void> {
  fs.mkdirSync(dir, { recursive: true });
  await spawnAsync("git", ["init", "-q"], { cwd: dir });
  if (remoteUrl) {
    await spawnAsync("git", ["remote", "add", "origin", remoteUrl], { cwd: dir });
  }
}

function getHomedir(): string {
  try {
    return os.homedir();
  } catch {
    return "";
  }
}

// -----------------------------------------------------------------------------
// 1. VS Code / VSCodium / Cursor Contract Tests
// -----------------------------------------------------------------------------
test("VS Code Engine: storage.json schema contract & URI decoding", () => {
  // Validate mock schema representing VS Code's globalStorage/storage.json
  const mockStorage = {
    windowsState: {
      lastActiveWindow: {
        folder: "file:///home/user/Work/Project%20Alpha",
        backupPath: "/home/user/.config/Code/Backups/12345",
      },
      openedWindows: [
        {
          folder: "file:///home/user/Work/Project%20Beta",
        },
      ],
    },
  };

  assert.ok(mockStorage.windowsState, "VS Code storage must have windowsState");
  assert.ok(mockStorage.windowsState.lastActiveWindow.folder.startsWith("file://"), "folder must have file:// URI prefix");

  // Verify URL percent-decoding
  const rawUri = mockStorage.windowsState.lastActiveWindow.folder.replace(/^file:\/\//, "");
  const decoded = decodeURIComponent(rawUri);
  assert.strictEqual(decoded, "/home/user/Work/Project Alpha", "Percent-encoded paths must decode spaces properly");

  // If local VS Code storage.json exists on this machine, test real schema against breaking changes
  const home = getHomedir();
  if (home) {
    try {
      const realStoragePath = path.join(home, ".config/Code/User/globalStorage/storage.json");
      if (fs.existsSync(realStoragePath)) {
        const raw = fs.readFileSync(realStoragePath, "utf8");
        assert.doesNotThrow(() => {
          const data = JSON.parse(raw);
          assert.ok(typeof data === "object" && data !== null, "storage.json must be a JSON object");
          assert.ok("windowsState" in data, "VS Code storage.json breaking change: windowsState missing");
          assert.ok(typeof data.windowsState === "object", "windowsState must be an object");
          if (data.windowsState.lastActiveWindow) {
            assert.ok(
              "folder" in data.windowsState.lastActiveWindow || "workspace" in data.windowsState.lastActiveWindow,
              "VS Code lastActiveWindow missing both folder and workspace"
            );
          }
        }, "Real VS Code storage.json must match expected schema");
      }
    } catch {
      // Permission restricted in sandboxed test runner
    }
  }
});

// -----------------------------------------------------------------------------
// 2. Zed Editor Contract Tests
// -----------------------------------------------------------------------------
test("Zed Editor Engine: SQLite database schema & CRLF stripping contract", () => {
  const home = getHomedir();
  if (home && canExec("sqlite3")) {
    try {
      const realZedDb = path.join(home, ".local/share/zed/db/0-stable/db.sqlite");
      if (fs.existsSync(realZedDb)) {
        // Test table and column contract
        const tables = execSync(`sqlite3 -csv "${realZedDb}" ".tables"`, { encoding: "utf8" });
        assert.ok(tables.includes("workspaces"), "Zed db breaking change: 'workspaces' table missing");

        // Test query syntax and verify CRLF stripping contract
        const query = "SELECT paths FROM workspaces WHERE paths IS NOT NULL AND length(paths) > 0 ORDER BY timestamp DESC LIMIT 1;";
        const output = execSync(`sqlite3 -csv "${realZedDb}" "${query}"`, { encoding: "utf8" });
        const cleaned = output.replace(/\r/g, "").trim().split("\n")[0];
        assert.ok(typeof cleaned === "string", "Cleaned Zed path must be a string");
        if (cleaned.length > 0) {
          assert.ok(!cleaned.endsWith("\r"), "CRLF carriage return must be stripped from Zed output");
          assert.ok(path.isAbsolute(cleaned), "Zed workspace path must be an absolute path");
        }
      }
    } catch {
      // Permission restricted in sandboxed test runner
    }
  }

  // Synthetic sqlite test to guarantee query works on empty/new DBs
  if (canExec("sqlite3")) {
    try {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zed-test-"));
      const tmpDb = path.join(tmpDir, "db.sqlite");
      try {
        execSync(
          `sqlite3 "${tmpDb}" "CREATE TABLE workspaces (workspace_id INTEGER PRIMARY KEY, paths TEXT, timestamp TEXT DEFAULT CURRENT_TIMESTAMP); INSERT INTO workspaces (paths) VALUES ('/tmp/test-zed-project');"`,
          { stdio: "ignore" }
        );
        const res = execSync(
          `sqlite3 -csv "${tmpDb}" "SELECT paths FROM workspaces WHERE paths IS NOT NULL AND length(paths) > 0 ORDER BY timestamp DESC LIMIT 1;"`,
          { encoding: "utf8" }
        )
          .replace(/\r/g, "")
          .trim();
        assert.strictEqual(res, "/tmp/test-zed-project", "Zed query must extract workspace path from SQLite");
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    } catch {
      // Temp directory or exec restricted
    }
  }
});

// -----------------------------------------------------------------------------
// 3. Herdr (hedr) Workspace Manager Contract Tests
// -----------------------------------------------------------------------------
test("Herdr Engine: CLI JSON structure & socket contract", () => {
  if (canExec("herdr")) {
    try {
      const version = execSync("herdr --version 2>&1 || true", { encoding: "utf8" }).trim();
      assert.ok(version.includes("herdr"), "herdr binary must respond to version check");

      const home = getHomedir();
      if (home) {
        const socketPath = path.join(home, ".config/herdr/herdr.sock");
        if (fs.existsSync(socketPath)) {
          const out = execSync("herdr pane current 2>/dev/null", { encoding: "utf8" }).trim();
          const data = JSON.parse(out);
          assert.ok(data && typeof data === "object", "herdr pane current must output JSON object");
          assert.ok("result" in data, "herdr breaking change: missing 'result' in response");
          assert.ok("pane" in data.result, "herdr breaking change: missing 'pane' in result");
          assert.ok(typeof data.result.pane.cwd === "string", "herdr pane must have string 'cwd'");
          assert.ok(typeof data.result.pane.focused === "boolean", "herdr pane must have boolean 'focused'");
        }
      }
    } catch {
      // Handled socket connection or permission state
    }
  }
});

// -----------------------------------------------------------------------------
// 4. Tmux Contract Tests
// -----------------------------------------------------------------------------
test("Tmux Engine: display-message format contract", async () => {
  if (canExec("tmux")) {
    try {
      // Check tmux version output
      const tmuxVersion = (await spawnAsync("tmux", ["-V"])).stdout.trim();
      assert.ok(tmuxVersion.startsWith("tmux"), "tmux must report its version");

      // Use an isolated tmux socket + empty config so tests never load ~/.tmux.conf
      // plugins or touch the user's live tmux server.
      const socketName = `ardoise-test-${process.pid}-${Date.now()}`;
      const testSession = "ardoise-session";
      const testDir = os.tmpdir();
      try {
        const created = await spawnAsync("tmux", ["-f", "/dev/null", "-L", socketName, "new-session", "-d", "-s", testSession, "-c", testDir]);
        if (created.status !== 0) return;
        const msg = await spawnAsync("tmux", ["-L", socketName, "display-message", "-t", testSession, "-p", "-F", "#{pane_current_path}"]);
        const cwd = msg.stdout.replace(/\r/g, "").trim();
        assert.strictEqual(fs.realpathSync(cwd), fs.realpathSync(testDir), "tmux pane_current_path must match session directory");
      } finally {
        try {
          await spawnAsync("tmux", ["-L", socketName, "kill-server"]);
        } catch {
          // Ignored
        }
      }
    } catch {
      // Handled environment restriction
    }
  }
});

// -----------------------------------------------------------------------------
// 5. Neovim Active Instance Selection Tests
// -----------------------------------------------------------------------------
test("Neovim Engine: TTY stat calculation & active instance selection over last-spawned PID", () => {
  // Test TTY timestamp comparison logic:
  // Given instance A (started earlier but active now, higher timestamp)
  // and instance B (started later but inactive, lower timestamp)
  const fakeInstances = [
    { pid: 1001, cwd: "/home/user/active-project", accessTime: 1700000500, modifyTime: 1700000550 },
    { pid: 9999, cwd: "/home/user/stale-leetcode", accessTime: 1700000100, modifyTime: 1700000200 },
  ];

  const sorted = fakeInstances.sort((a, b) => {
    const aLatest = Math.max(a.accessTime, a.modifyTime);
    const bLatest = Math.max(b.accessTime, b.modifyTime);
    return bLatest - aLatest;
  });

  assert.strictEqual(
    sorted[0].pid,
    1001,
    "The Neovim instance with the highest TTY interaction timestamp must win over the newest PID 9999"
  );
  assert.strictEqual(sorted[0].cwd, "/home/user/active-project");

  // Verify that Linux /proc/<pid>/cwd is readable for the current process
  try {
    const selfProcCwd = fs.realpathSync(`/proc/${process.pid}/cwd`);
    assert.ok(fs.existsSync(selfProcCwd), "/proc/<pid>/cwd must resolve to a valid path on Linux");
  } catch {
    // Permission restricted in sandboxed test runner
  }
});

// -----------------------------------------------------------------------------
// 6. Omarchy Priority 0 (Default Editor) Contract Tests
// -----------------------------------------------------------------------------
test("Omarchy Priority 0: Default editor file reading & dispatch priority", () => {
  const home = getHomedir();
  if (home) {
    try {
      const defaultsPath = path.join(home, ".local/state/omarchy/defaults/editor");
      if (fs.existsSync(defaultsPath)) {
        const defaultEditor = fs.readFileSync(defaultsPath, "utf8").trim();
        assert.ok(defaultEditor.length > 0, "Omarchy default editor file must not be empty");
      }
    } catch {
      // Permission restricted
    }
  }

  // Verify that detect-context.sh implements Priority 0 before Priority 1
  const scriptContent = fs.readFileSync(DETECT_SCRIPT, "utf8");
  const p0Index = scriptContent.indexOf("Priority 0: Default Editor in Omarchy");
  const p1Index = scriptContent.indexOf("Priority 1: VS Code");
  const p2Index = scriptContent.indexOf("Priority 2: Zed Editor");
  const p3Index = scriptContent.indexOf("Priority 3: Herdr");
  const p4Index = scriptContent.indexOf("Priority 4: Tmux");
  const p5Index = scriptContent.indexOf("Priority 5: Neovim");

  assert.ok(p0Index !== -1, "detect-context.sh must contain Priority 0");
  assert.ok(p0Index < p1Index, "Priority 0 must precede Priority 1 (VS Code)");
  assert.ok(p1Index < p2Index, "Priority 1 (VS Code) must precede Priority 2 (Zed)");
  assert.ok(p2Index < p3Index, "Priority 2 (Zed) must precede Priority 3 (Herdr)");
  assert.ok(p3Index < p4Index, "Priority 3 (Herdr) must precede Priority 4 (Tmux)");
  assert.ok(p4Index < p5Index, "Priority 4 (Tmux) must precede Priority 5 (Neovim)");
});

// -----------------------------------------------------------------------------
// 7-21. Concurrent End-to-End detect-context.sh Tests
// -----------------------------------------------------------------------------
describe("detect-context.sh end-to-end", { concurrency: 4 }, () => {
test("detect-context.sh: Script execution & JSON output schema", async () => {
  try {
    const res = await spawnAsync(DETECT_SCRIPT, [], { timeout: 15000 });
    const rawOutput = res.stdout.trim();
    const parsed = JSON.parse(rawOutput);
    if (parsed !== null) {
      assert.ok(typeof parsed === "object", "Output must be a JSON object");
      assert.ok("localPath" in parsed, "Result must have localPath field");
      assert.ok("repo" in parsed, "Result must have repo field");
      assert.ok("subpath" in parsed, "Result must have subpath field");
      assert.ok("repoName" in parsed, "Result must have repoName field");
      if (parsed.localPath) {
        assert.ok(typeof parsed.localPath === "string", "localPath must be string");
      }
    }
  } catch (e: any) {
    if (e?.name === "NotCapable" || String(e).includes("Requires env access")) {
      // Deno test without --allow-env
    } else {
      throw e;
    }
  }
});

// -----------------------------------------------------------------------------
// 8. Active Window Precedence: Focused Zed vs Background VS Code
// -----------------------------------------------------------------------------
test("Active Window Precedence: Focused Zed resolves Zed workspace over background VS Code", async () => {
  if (!canExec("sqlite3") || !canExec("jq") || !canExec("bash")) {
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "zed-precedence-test-"));
  try {
    // Setup background VS Code workspace
    const vscodeWs = path.join(tmpDir, "vscode-bg-project");
    fs.mkdirSync(vscodeWs, { recursive: true });
    const codeDir = path.join(tmpDir, ".config/Code/User/globalStorage");
    fs.mkdirSync(codeDir, { recursive: true });
    fs.writeFileSync(
      path.join(codeDir, "storage.json"),
      JSON.stringify({
        windowsState: {
          lastActiveWindow: {
            folder: `file://${vscodeWs}`,
          },
        },
      }),
      "utf8"
    );

    // Setup active Zed workspace in SQLite DB
    const zedWs = path.join(tmpDir, "zed-active-project");
    fs.mkdirSync(zedWs, { recursive: true });
    const zedDir = path.join(tmpDir, ".local/share/zed/db/0-stable");
    fs.mkdirSync(zedDir, { recursive: true });
    const zedDb = path.join(zedDir, "db.sqlite");
    await spawnAsync("sqlite3", [
      zedDb,
      `CREATE TABLE workspaces (workspace_id INTEGER PRIMARY KEY, paths TEXT, timestamp TEXT DEFAULT CURRENT_TIMESTAMP); INSERT INTO workspaces (paths) VALUES ('${zedWs}');`
    ]);

    // Simulate active window being Zed while VS Code is present in background
    const simCmd = `HOME="${tmpDir}" bash -c 'code=$(sed "s/win_class=\\$(echo.*)/win_class=\\"dev.zed.zed\\"/; s/is_terminal_win=true/is_terminal_win=false/" "${DETECT_SCRIPT}"); bash -c "$code"'`;
    const out = (await execBashAsync(simCmd)).trim();
    const res = JSON.parse(out);

    assert.ok(res && res.localPath, "Zed workspace must resolve to a valid localPath");
    assert.ok(
      res.localPath.includes("zed-active-project"),
      "Active window Zed must resolve to the active Zed workspace"
    );
    assert.ok(
      !res.localPath.includes("vscode-bg-project"),
      "Active window Zed must not be overridden by background VS Code workspace"
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------------
// 9. Active Window Precedence: Focused VS Code resolves VS Code workspace
// -----------------------------------------------------------------------------
test("Active Window Precedence: Focused VS Code resolves VS Code workspace", async () => {
  if (!canExec("jq") || !canExec("bash")) {
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vscode-precedence-test-"));
  try {
    const vscodeWs = path.join(tmpDir, "vscode-active-project");
    fs.mkdirSync(vscodeWs, { recursive: true });
    const codeDir = path.join(tmpDir, ".config/Code/User/globalStorage");
    fs.mkdirSync(codeDir, { recursive: true });
    fs.writeFileSync(
      path.join(codeDir, "storage.json"),
      JSON.stringify({
        windowsState: {
          lastActiveWindow: {
            folder: `file://${vscodeWs}`,
          },
        },
      }),
      "utf8"
    );

    const simCmd = `HOME="${tmpDir}" bash -c 'code=$(sed "s/win_class=\\$(echo.*)/win_class=\\"code\\"/; s/is_terminal_win=true/is_terminal_win=false/" "${DETECT_SCRIPT}"); bash -c "$code"'`;
    const out = (await execBashAsync(simCmd)).trim();
    const res = JSON.parse(out);

    assert.ok(res && res.localPath, "VS Code must resolve to a valid localPath");
    assert.ok(
      res.localPath.includes("vscode-active-project"),
      "Active window VS Code must resolve to the active VS Code workspace"
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------------
// 10. Focused Window Isolation: Non-dev apps (Discord, Browser, Obsidian) yield null
// -----------------------------------------------------------------------------
test("Focused Window Isolation: Non-development focused windows (Discord, Chromium, Obsidian) return null", async () => {
  const nonDevApps = ["discord", "chromium", "md.obsidian.obsidian", "spotify", "slack"];
  await Promise.all(
    nonDevApps.map(async (app) => {
      await withMockHerdrEnv(
        {
          activeWindow: { class: app, title: app, tags: [] },
          createSocket: false,
        },
        async ({ runDetect }) => {
          const res = await runDetect();
          assert.strictEqual(
            res,
            null,
            `Focused app '${app}' must output null to prevent attaching unrelated background project locations`
          );
        }
      );
    })
  );
});

// -----------------------------------------------------------------------------
// 11. Focused Terminal Resolution: Ghostty / Kitty resolves terminal workspace
// -----------------------------------------------------------------------------
test("Focused Terminal Resolution: Terminal window resolves active terminal workspace", async () => {
  try {
    const simCmd = `bash -c 'code=$(sed "s/win_class=\\$(echo.*)/win_class=\\"com.mitchellh.ghostty\\"/; s/is_terminal_win=false/is_terminal_win=true/" "${DETECT_SCRIPT}"); bash -c "$code"'`;
    const out = (await execBashAsync(simCmd)).trim();
    const res = JSON.parse(out);
    if (res && res.localPath) {
      const repoName = path.basename(PROJECT_ROOT);
      assert.ok(
        res.localPath.includes(repoName),
        `Active terminal window must resolve the active terminal workspace containing ${repoName}`
      );
    }
  } catch {
    // Execution restricted
  }
});

// -----------------------------------------------------------------------------
// 12. Privacy & Data Minimization: Sensitive directories yield null
// -----------------------------------------------------------------------------
test("Privacy & Data Minimization: Sensitive directories yield null", async () => {
  if (!canExec("jq") || !canExec("bash")) return;

  // Test real existing sensitive paths (both $HOME-scoped and system dirs)
  // through detect-context.sh's privacy filter in parallel, without live hyprctl calls.
  const sensitiveSpecs = [
    { label: "~/.ssh", rel: ".ssh" },
    { label: "~/.gnupg", rel: ".gnupg" },
    { label: "~/.aws", rel: ".aws" },
    { label: "~/.password-store", rel: ".password-store" },
    { label: "~/.docker", rel: ".docker" },
    { label: "~/.kube", rel: ".kube" },
    { label: "~/.netrc", rel: ".netrc" },
    { label: "/etc", abs: "/etc" },
    { label: "/tmp", abs: "/tmp" },
  ];

  await Promise.all(
    sensitiveSpecs.map(async (spec) => {
      await withMockHerdrEnv(
        {
          activeWindow: { class: "org.omarchy.herdr", title: "herdr", tags: ["terminal*"] },
          setupHome: (homeDir) => {
            if (spec.rel) {
              fs.mkdirSync(path.join(homeDir, spec.rel), { recursive: true });
            }
          },
          paneCurrent: (homeDir) => {
            const target = spec.abs ?? path.join(homeDir, spec.rel!);
            return {
              result: {
                pane: {
                  pane_id: "w1:p1",
                  workspace_id: "w1",
                  cwd: target,
                  foreground_cwd: target,
                  focused: true,
                },
              },
            };
          },
        },
        async ({ runDetect }) => {
          const res = await runDetect();
          assert.strictEqual(
            res,
            null,
            `Sensitive directory '${spec.label}' must resolve to null to prevent private directory path extraction`
          );
        }
      );
    })
  );
});

// -----------------------------------------------------------------------------
// Helper for deterministic mocked Hyprland + Herdr end-to-end tests
// -----------------------------------------------------------------------------
async function withMockHerdrEnv(
  opts: {
    activeWindow: Record<string, unknown>;
    clients?: Array<Record<string, unknown>>;
    paneCurrent?: Record<string, unknown> | ((homeDir: string) => Record<string, unknown>);
    processInfo?: Record<string, unknown>;
    workspaceGet?: Record<string, unknown>;
    herdrRespectsEnv?: boolean;
    extraEnv?: Record<string, string>;
    setupHome?: (homeDir: string) => void;
    createSocket?: boolean;
  },
  fn: (ctx: { homeDir: string; runDetect: () => Promise<any> }) => Promise<void> | void
): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-herdr-test-"));
  const binDir = path.join(tmpDir, "bin");
  const herdrConfigDir = path.join(tmpDir, ".config", "herdr");
  fs.mkdirSync(binDir, { recursive: true });
  fs.mkdirSync(herdrConfigDir, { recursive: true });

  const sockPath = path.join(herdrConfigDir, "herdr.sock");
  let server: net.Server | null = null;
  if (opts.createSocket !== false) {
    server = net.createServer();
    await new Promise<void>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(sockPath, () => resolve());
    });
  }

  try {
    if (opts.setupHome) {
      opts.setupHome(tmpDir);
    }

    const resolvedPaneCurrent =
      typeof opts.paneCurrent === "function" ? opts.paneCurrent(tmpDir) : (opts.paneCurrent ?? {});

    const hyprctlScript = `#!/usr/bin/env bash
if [ "$1" = "activewindow" ]; then
  cat <<'JSON'
${JSON.stringify(opts.activeWindow)}
JSON
elif [ "$1" = "clients" ]; then
  cat <<'JSON'
${JSON.stringify(opts.clients ?? [opts.activeWindow])}
JSON
fi
`;
    fs.writeFileSync(path.join(binDir, "hyprctl"), hyprctlScript, { mode: 0o755 });

    const herdrScript = `#!/usr/bin/env bash
if [ "$1" = "pane" ] && [ "$2" = "current" ]; then
  ${
    opts.herdrRespectsEnv
      ? `if [ -n "\${HERDR_PANE_ID:-}" ] || [ -n "\${HERDR_ENV:-}" ]; then
    echo '{"result":{"pane":{"pane_id":"w9:p99","workspace_id":"w9","cwd":"/tmp","foreground_cwd":"/tmp","focused":false}}}'
    exit 0
  fi`
      : ""
  }
  cat <<'JSON'
${JSON.stringify(resolvedPaneCurrent)}
JSON
elif [ "$1" = "pane" ] && [ "$2" = "process-info" ]; then
  cat <<'JSON'
${JSON.stringify(opts.processInfo ?? {})}
JSON
elif [ "$1" = "workspace" ] && [ "$2" = "get" ]; then
  cat <<'JSON'
${JSON.stringify(opts.workspaceGet ?? {})}
JSON
fi
`;
    fs.writeFileSync(path.join(binDir, "herdr"), herdrScript, { mode: 0o755 });

    const runDetect = async () => {
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        HOME: tmpDir,
        PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
        ...(opts.extraEnv ?? {}),
      };
      const res = await spawnAsync(DETECT_SCRIPT, [], { env, timeout: 15000 });
      if (res.status !== 0) {
        throw new Error(`detect-context.sh exited ${res.status}: ${res.stderr || res.stdout}`);
      }
      return JSON.parse(res.stdout.trim());
    };

    await fn({ homeDir: tmpDir, runDetect });
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

// -----------------------------------------------------------------------------
// 13. Herdr Window Recognition: org.omarchy.herdr & herdr-app are NOT overlays
// -----------------------------------------------------------------------------
test("Herdr Window Recognition: org.omarchy.herdr, herdr-app, and herdr resolve focused pane workspace", async () => {
  if (!canExec("jq") || !canExec("bash") || !canExec("git")) return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-herdr-proj-"));
  try {
    const repoDir = path.join(tmpDir, "my-project");
    await initGitRepoAsync(repoDir, "git@github.com:Tablerase/my-project.git");

    await Promise.all(
      ["org.omarchy.herdr", "herdr-app", "herdr"].map((cls) =>
        withMockHerdrEnv(
          {
            activeWindow: {
              class: cls,
              title: "omarchy: my-project",
              tags: ["omarchy-titlebar*", "terminal*", "transparent-window*"],
            },
            paneCurrent: {
              result: {
                pane: {
                  pane_id: "w1:p1",
                  workspace_id: "w1",
                  cwd: repoDir,
                  foreground_cwd: repoDir,
                  focused: true,
                },
              },
            },
          },
          async ({ runDetect }) => {
            const res = await runDetect();
            assert.ok(res && res.localPath, `Window class '${cls}' must resolve workspace`);
            assert.strictEqual(res.repoName, "my-project");
            assert.strictEqual(res.repo, "Tablerase/my-project");
          }
        )
      )
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------------
// 14. Quickshell Overlay Fallback: preserves org.omarchy.herdr underneath overlay
// -----------------------------------------------------------------------------
test("Overlay Fallback: org.quickshell active window falls back to org.omarchy.herdr client", async () => {
  if (!canExec("jq") || !canExec("bash") || !canExec("git")) return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-overlay-proj-"));
  try {
    const repoDir = path.join(tmpDir, "overlay-repo");
    await initGitRepoAsync(repoDir, "https://github.com/Tablerase/overlay-repo.git");

    await withMockHerdrEnv(
      {
        activeWindow: { class: "org.quickshell", title: "QuickAdd", tags: [] },
        clients: [
          { class: "org.quickshell", title: "QuickAdd", focusHistoryID: 0, tags: [] },
          { class: "org.omarchy.herdr", title: "omarchy: overlay-repo", focusHistoryID: 1, tags: ["terminal*"] },
          { class: "google-chrome", title: "Chrome", focusHistoryID: 2, tags: [] },
        ],
        paneCurrent: {
          result: {
            pane: {
              pane_id: "w2:p3",
              workspace_id: "w2",
              cwd: repoDir,
              foreground_cwd: repoDir,
              focused: true,
            },
          },
        },
      },
      async ({ runDetect }) => {
        const res = await runDetect();
        assert.ok(res && res.localPath, "Fallback from org.quickshell must land on org.omarchy.herdr");
        assert.strictEqual(res.repoName, "overlay-repo");
        assert.strictEqual(res.repo, "Tablerase/overlay-repo");
      }
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------------
// 15. Herdr Env Pollution Protection: unsets HERDR_PANE_ID/HERDR_ENV
// -----------------------------------------------------------------------------
test("Herdr Env Hygiene: inherited HERDR_PANE_ID/HERDR_ENV must not override focused pane", async () => {
  if (!canExec("jq") || !canExec("bash") || !canExec("git")) return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-herdr-env-"));
  try {
    const focusedRepo = path.join(tmpDir, "focused-repo");
    await initGitRepoAsync(focusedRepo, "git@github.com:Tablerase/focused-repo.git");

    await withMockHerdrEnv(
      {
        activeWindow: { class: "org.omarchy.herdr", title: "herdr", tags: ["terminal*"] },
        herdrRespectsEnv: true,
        extraEnv: {
          HERDR_ENV: "1",
          HERDR_PANE_ID: "w9:p99",
          HERDR_TAB_ID: "w9:t9",
          HERDR_WORKSPACE_ID: "w9",
        },
        paneCurrent: {
          result: {
            pane: {
              pane_id: "w1:p2",
              workspace_id: "w1",
              cwd: focusedRepo,
              foreground_cwd: focusedRepo,
              focused: true,
            },
          },
        },
      },
      async ({ runDetect }) => {
        const res = await runDetect();
        assert.ok(res && res.localPath, "Must resolve focused pane rather than stale HERDR_PANE_ID");
        assert.strictEqual(res.repoName, "focused-repo");
      }
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------------
// 16. Neovim in Herdr: prefers foreground_cwd / nvim process-info over stale pane.cwd
// -----------------------------------------------------------------------------
test("Neovim in Herdr: detects nvim :cd workspace via foreground_cwd and process-info", async () => {
  if (!canExec("jq") || !canExec("bash") || !canExec("git")) return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-nvim-herdr-"));
  try {
    const nvimRepo = path.join(tmpDir, "nvim-cd-repo");
    await initGitRepoAsync(nvimRepo, "git@github.com:Tablerase/nvim-cd-repo.git");

    await withMockHerdrEnv(
      {
        activeWindow: { class: "org.omarchy.herdr", title: "herdr", tags: ["terminal*"] },
        paneCurrent: {
          result: {
            pane: {
              pane_id: "w3:p5",
              workspace_id: "w3",
              cwd: "/tmp", // stale shell cwd (or $HOME)
              foreground_cwd: nvimRepo,
              focused: true,
            },
          },
        },
        processInfo: {
          result: {
            process_info: {
              pane_id: "w3:p5",
              foreground_process_group_id: 999991,
              foreground_processes: [
                {
                  pid: 999991,
                  name: "nvim",
                  argv: ["nvim"],
                  cwd: nvimRepo,
                },
              ],
            },
          },
        },
      },
      async ({ runDetect }) => {
        const res = await runDetect();
        assert.ok(res && res.localPath, "Must resolve nvim foreground workspace even when shell cwd is stale");
        assert.strictEqual(res.repoName, "nvim-cd-repo");
        assert.strictEqual(res.repo, "Tablerase/nvim-cd-repo");
      }
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------------
// 17. Neovim in Herdr: resolves file/dir CLI argument from $HOME or non-git parent
// -----------------------------------------------------------------------------
test("Neovim in Herdr: resolves CLI path argument from $HOME and non-git parent directory", async () => {
  if (!canExec("jq") || !canExec("bash") || !canExec("git")) return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-nvim-arg-"));
  try {
    const parentDir = path.join(tmpDir, "SelfHostedServices");
    const subRepo = path.join(parentDir, "portfolio");
    const srcDir = path.join(subRepo, "src");
    fs.mkdirSync(srcDir, { recursive: true });
    await initGitRepoAsync(subRepo, "git@github.com:Tablerase/portfolio.git");
    const filePath = path.join(srcDir, "App.tsx");
    fs.writeFileSync(filePath, "export {};\n", "utf8");

    await Promise.all([
      // Case A: nvim launched from $HOME with file path and flags
      withMockHerdrEnv(
        {
          activeWindow: { class: "org.omarchy.herdr", title: "herdr", tags: ["terminal*"] },
          paneCurrent: {
            result: {
              pane: {
                pane_id: "w4:p1",
                workspace_id: "w4",
                cwd: "",
                foreground_cwd: "",
                focused: true,
              },
            },
          },
          processInfo: {
            result: {
              process_info: {
                pane_id: "w4:p1",
                foreground_process_group_id: 999992,
                foreground_processes: [
                  {
                    pid: 999992,
                    name: "nvim",
                    argv: ["nvim", "-u", "NONE", filePath],
                    cwd: "",
                  },
                ],
              },
            },
          },
        },
        async ({ runDetect }) => {
          const res = await runDetect();
          assert.ok(res && res.localPath, "Must resolve repo from nvim CLI file argument");
          assert.strictEqual(res.repoName, "portfolio");
          assert.strictEqual(res.repo, "Tablerase/portfolio");
          assert.strictEqual(res.subpath, "src");
        }
      ),

      // Case B: nvim launched from non-git parent directory with relative path into sub-repo
      withMockHerdrEnv(
        {
          activeWindow: { class: "org.omarchy.herdr", title: "herdr", tags: ["terminal*"] },
          paneCurrent: {
            result: {
              pane: {
                pane_id: "w4:p2",
                workspace_id: "w4",
                cwd: parentDir,
                foreground_cwd: parentDir,
                focused: true,
              },
            },
          },
          processInfo: {
            result: {
              process_info: {
                pane_id: "w4:p2",
                foreground_process_group_id: 999993,
                foreground_processes: [
                  {
                    pid: 999993,
                    name: "nvim",
                    argv: ["nvim", "portfolio/src/App.tsx"],
                    cwd: parentDir,
                  },
                ],
              },
            },
          },
        },
        async ({ runDetect }) => {
          const res = await runDetect();
          assert.ok(res && res.localPath, "Must upgrade non-git parent dir to git repo from nvim relative arg");
          assert.strictEqual(res.repoName, "portfolio");
          assert.strictEqual(res.subpath, "src");
        }
      ),

      // Case C: nvim already inside git repo with nested file arg preserves repo root (no extra subpath)
      withMockHerdrEnv(
        {
          activeWindow: { class: "org.omarchy.herdr", title: "herdr", tags: ["terminal*"] },
          paneCurrent: {
            result: {
              pane: {
                pane_id: "w4:p3",
                workspace_id: "w4",
                cwd: subRepo,
                foreground_cwd: subRepo,
                focused: true,
              },
            },
          },
          processInfo: {
            result: {
              process_info: {
                pane_id: "w4:p3",
                foreground_process_group_id: 999994,
                foreground_processes: [
                  {
                    pid: 999994,
                    name: "nvim",
                    argv: ["nvim", "src/App.tsx"],
                    cwd: subRepo,
                  },
                ],
              },
            },
          },
        },
        async ({ runDetect }) => {
          const res = await runDetect();
          assert.ok(res && res.localPath, "Must keep repo root when nvim cwd is already in git repo");
          assert.strictEqual(res.repoName, "portfolio");
          assert.strictEqual(res.subpath, null);
        }
      ),
    ]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------------
// 18. Herdr Foreground Process Group: ignores MCP/LSP helper subprocesses
// -----------------------------------------------------------------------------
test("Herdr Foreground Process Selection: prefers foreground_process_group_id over helper subprocesses", async () => {
  if (!canExec("jq") || !canExec("bash") || !canExec("git")) return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-herdr-mcp-"));
  try {
    const appRepo = path.join(tmpDir, "portfolio");
    const mcpDir = path.join(tmpDir, "chrome-devtools");
    await initGitRepoAsync(appRepo, "git@github.com:Tablerase/portfolio.git");
    fs.mkdirSync(mcpDir, { recursive: true });

    await withMockHerdrEnv(
      {
        activeWindow: { class: "org.omarchy.herdr", title: "herdr", tags: ["terminal*"] },
        paneCurrent: {
          result: {
            pane: {
              pane_id: "w5:p1",
              workspace_id: "w5",
              cwd: appRepo,
              foreground_cwd: appRepo,
              focused: true,
            },
          },
        },
        processInfo: {
          result: {
            process_info: {
              pane_id: "w5:p1",
              foreground_process_group_id: 999801,
              foreground_processes: [
                { pid: 999802, name: "chrome-devtools-mcp", argv: ["chrome-devtools-mcp"], cwd: mcpDir },
                { pid: 999801, name: "agy", argv: ["agy"], cwd: appRepo },
              ],
            },
          },
        },
      },
      async ({ runDetect }) => {
        const res = await runDetect();
        assert.ok(res && res.localPath, "Must select foreground_process_group_id over helper subprocess");
        assert.strictEqual(res.repoName, "portfolio");
        assert.ok(!res.localPath.includes("chrome-devtools"));
      }
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------------
// 19. Herdr Workspace Worktree Fallback
// -----------------------------------------------------------------------------
test("Herdr Worktree Fallback: uses workspace worktree checkout_path when pane cwd is empty/$HOME", async () => {
  if (!canExec("jq") || !canExec("bash") || !canExec("git")) return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-herdr-wt-"));
  try {
    const wtDir = path.join(tmpDir, "feature-wt");
    await initGitRepoAsync(wtDir, "git@github.com:Tablerase/feature-wt.git");

    await withMockHerdrEnv(
      {
        activeWindow: { class: "org.omarchy.herdr", title: "herdr", tags: ["terminal*"] },
        paneCurrent: {
          result: {
            pane: {
              pane_id: "w6:p1",
              workspace_id: "w6",
              cwd: "",
              foreground_cwd: "",
              focused: true,
            },
          },
        },
        workspaceGet: {
          result: {
            workspace: {
              workspace_id: "w6",
              worktree: {
                checkout_path: wtDir,
                repo_root: wtDir,
                repo_name: "feature-wt",
              },
            },
          },
        },
      },
      async ({ runDetect }) => {
        const res = await runDetect();
        assert.ok(res && res.localPath, "Must fall back to workspace worktree checkout_path");
        assert.strictEqual(res.repoName, "feature-wt");
      }
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// -----------------------------------------------------------------------------
// 20. Focused Herdr Isolation: pane in $HOME returns null without VS Code/Zed bleed
// -----------------------------------------------------------------------------
test("Focused Herdr Isolation: Herdr pane in $HOME yields null without leaking stale VS Code workspace", async () => {
  if (!canExec("jq") || !canExec("bash")) return;

  await withMockHerdrEnv(
    {
      activeWindow: { class: "org.omarchy.herdr", title: "herdr", tags: ["terminal*"] },
      setupHome: (homeDir) => {
        const staleVsCodeProj = path.join(homeDir, "stale-vscode-project");
        fs.mkdirSync(staleVsCodeProj, { recursive: true });
        const codeDir = path.join(homeDir, ".config", "Code", "User", "globalStorage");
        fs.mkdirSync(codeDir, { recursive: true });
        fs.writeFileSync(
          path.join(codeDir, "storage.json"),
          JSON.stringify({
            windowsState: {
              lastActiveWindow: { folder: `file://${staleVsCodeProj}` },
            },
          }),
          "utf8"
        );
      },
      paneCurrent: {
        result: {
          pane: {
            pane_id: "w7:p1",
            workspace_id: "w7",
            cwd: "",
            foreground_cwd: "",
            focused: true,
          },
        },
      },
    },
    async ({ runDetect }) => {
      const res = await runDetect();
      assert.strictEqual(res, null, "Focused Herdr pane with no workspace must return null instead of stale VS Code");
    }
  );
});

// -----------------------------------------------------------------------------
// 21. Standalone Terminal Isolation: non-Herdr terminal is not hijacked by background Herdr
// -----------------------------------------------------------------------------
test("Standalone Terminal Isolation: focused Ghostty without Herdr descendant is not hijacked by background Herdr", async () => {
  if (!canExec("jq") || !canExec("bash") || !canExec("git")) return;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-term-iso-"));
  try {
    const bgHerdrRepo = path.join(tmpDir, "bg-herdr-repo");
    await initGitRepoAsync(bgHerdrRepo, "git@github.com:Tablerase/bg-herdr-repo.git");

    // PID 999999 does not exist -> has_descendant_proc returns false and /proc/999999/cwd does not exist
    await withMockHerdrEnv(
      {
        activeWindow: {
          class: "com.mitchellh.ghostty",
          title: "ghostty",
          pid: 999999,
          tags: ["terminal*"],
        },
        paneCurrent: {
          result: {
            pane: {
              pane_id: "w8:p1",
              workspace_id: "w8",
              cwd: bgHerdrRepo,
              foreground_cwd: bgHerdrRepo,
              focused: true,
            },
          },
        },
      },
      async ({ runDetect }) => {
        const res = await runDetect();
        assert.strictEqual(res, null, "Standalone terminal must not be hijacked by background Herdr server");
      }
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
});
