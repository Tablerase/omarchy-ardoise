import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  createIsolatedRuntimeDir,
  findOnPath,
  isolateDesktopEnv,
  repoDir,
  spawnAsync
} from "./helpers/qml-test-utils.mts";

const CORE_CONCURRENCY = Math.min(3, Math.max(2, Math.floor(os.availableParallelism() / 2)));

// All tests in this tier need the same three prerequisites: quickshell,
// Omarchy's Commons/Ui modules, and a writable sandbox. Anything CI is
// expected to provide must THROW under CI=1 rather than skip, otherwise a
// green CI would silently stop covering the real mounted component.
function requireShellEnv(t: { skip: (msg: string) => void }) {
  const quickshellPath = findOnPath("quickshell");
  if (!quickshellPath) {
    if (process.env.CI) throw new Error("quickshell must be installed in CI");
    t.skip("quickshell binary not found on system PATH");
    return null;
  }

  const omarchyPath = process.env.OMARCHY_PATH || "/usr/share/omarchy";
  const commonsDir = path.join(omarchyPath, "shell", "Commons");
  const uiDir = path.join(omarchyPath, "shell", "Ui");
  if (!fs.existsSync(commonsDir) || !fs.existsSync(uiDir)) {
    if (process.env.CI) {
      throw new Error(
        "Omarchy shell Commons/Ui modules must be provided in CI (OMARCHY_PATH=" + omarchyPath + ")"
      );
    }
    t.skip("Omarchy shell Commons/Ui modules not found at " + omarchyPath);
    return null;
  }

  return { quickshellPath, commonsDir, uiDir };
}

function createSandbox(commonsDir: string, uiDir: string) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-core-test-"));
  fs.symlinkSync(commonsDir, path.join(tmpDir, "Commons"));
  fs.symlinkSync(uiDir, path.join(tmpDir, "Ui"));
  fs.symlinkSync(repoDir, path.join(tmpDir, "plugin"));

  const dataDir = path.join(tmpDir, ".config", "omarchy", "tablerase.ardoise");
  fs.mkdirSync(dataDir, { recursive: true });
  return { tmpDir, dataDir };
}

function seedStore(dataDir: string, todos: unknown[]) {
  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work"],
    todos
  };
  fs.writeFileSync(path.join(dataDir, "todos.json"), JSON.stringify(store), "utf8");
  fs.writeFileSync(
    path.join(dataDir, "todos-archive.json"),
    JSON.stringify({ version: 1, archived: [], deleted: [] }),
    "utf8"
  );
}

async function runHarness(
  quickshellPath: string,
  sandbox: { tmpDir: string; dataDir: string },
  harnessQml: string
) {
  const patchedQml = harnessQml.trimStart().startsWith("//@ pragma OmarchyLoadPatch")
    ? harnessQml
    : "//@ pragma OmarchyLoadPatch\n" + harnessQml.trimStart();
  fs.writeFileSync(path.join(sandbox.tmpDir, "shell.qml"), patchedQml, "utf8");

  const runtimeDir = createIsolatedRuntimeDir(sandbox.tmpDir);
  const qsResult = await spawnAsync(quickshellPath, ["-p", sandbox.tmpDir, "--no-color"], {
    timeout: 20000,
    env: isolateDesktopEnv(sandbox.tmpDir, {
      ...process.env,
      HOME: sandbox.tmpDir,
      XDG_RUNTIME_DIR: runtimeDir,
      ARDOISE_DATA_DIR: sandbox.dataDir,
      // Never inherit a real display: the point is to prove the core
      // mounts without a compositor.
      WAYLAND_DISPLAY: "",
      DISPLAY: "",
      QT_QPA_PLATFORMTHEME: "",
      QT_QPA_PLATFORM: "offscreen"
    })
  });

  const output = (qsResult.stdout || "") + "\n" + (qsResult.stderr || "");

  // BarWidget lazily Loads Panel.qml, a wlr-layer-shell surface built on
  // Ui.KeyboardPanel. With no compositor it can only warn - it cannot
  // resolve the PanelWindow backend or the KeyboardPanel type. That is a
  // property of running without a display, not a defect, and the
  // windowed path is covered by the local-only lifecycle test.
  //
  // Isolate exactly those known-benign lines. Anything else complaining
  // about a backend or an unresolved type is still a failure.
  const isCompositorOnly = (line: string) =>
    /PanelWindow backend/i.test(line) ||
    /KeyboardPanel/.test(line) ||
    /@plugin\/Panel\.qml/.test(line) ||
    /ReloadPopup/.test(line);

  const unexpectedBackend = output
    .split("\n")
    .filter((line) => /PanelWindow backend/i.test(line))
    .filter((line) => !/KeyboardPanel|@plugin\/Panel\.qml|ReloadPopup/.test(line))
    .join("\n");
  assert.equal(
    unexpectedBackend.trim(),
    "",
    "Unexpected PanelWindow backend errors outside the known Panel.qml path:\n" + unexpectedBackend
  );

  const sanitized = output
    .split("\n")
    .filter((line) => !isCompositorOnly(line))
    .join("\n");

  assert.ok(
    !/is not a type|ReferenceError|Type .* unavailable|Cannot read property/i.test(sanitized),
    "Core harness reported QML errors:\n" + output
  );
  assert.ok(
    !/Binding loop detected for property/i.test(sanitized),
    "Core harness reported a binding loop:\n" + output
  );
  // Unconditional: a failed load must never be able to pass quietly.
  assert.equal(
    qsResult.status,
    0,
    "Core harness failed with exit code " + qsResult.status + ":\n" + output
  );

  return output;
}

function pick(output: string, key: string) {
  return new RegExp("\\[TEST\\] " + key + "=(\\S+)").exec(output)?.[1];
}

describe("Quickshell Core (no compositor)", { concurrency: CORE_CONCURRENCY }, () => {
  test("Quickshell Core (no compositor): BarWidget, PanelContent and Service mount and resolve the icon ladder", async (t) => {
    // Runs everywhere, including CI: no layer-shell, no Wayland. Only
    // QuickAdd.qml needs a compositor (it is a WlrLayer.Overlay), so this
    // harness mounts the window-free components and asserts real resolved
    // state. The windowed lifecycle is covered by the local-only test.
    const env = requireShellEnv(t);
    if (!env) return;

    const sandbox = createSandbox(env.commonsDir, env.uiDir);
    try {
      // Seed two late tasks and one undated so the ladder must resolve to
      // `overdue` and the badge to the overdue subset (2), not the total (3).
      // Instants are absolute and far from any timezone edge, because
      // getTaskUrgencyBreakdown computes end-of-day in LOCAL time.
      const now = Date.now();
      const iso = (ms: number) => new Date(ms).toISOString();
      seedStore(sandbox.dataDir, [
        { id: 1, title: "Late", done: false, profile: "personal", reminder: iso(now - 3 * 3600 * 1000) },
        { id: 2, title: "Someday", done: false, profile: "personal", reminder: null },
        { id: 3, title: "Also late", done: false, profile: "work", reminder: iso(now - 5 * 3600 * 1000) }
      ]);

      // No WlrLayer here, so no PanelWindow backend is required.
      const harnessQml = `
import QtQuick
import Quickshell
import "plugin" as Plugin

ShellRoot {
    id: root

    Plugin.Service { id: svc }
    Plugin.BarWidget { id: barWidget }
    Plugin.PanelContent { id: panelContent; barWidget: barWidget }

    property int waitedMs: 0
    Timer {
        interval: 25
        running: true
        repeat: true
        onTriggered: {
            root.waitedMs += interval
            if (!barWidget._storeLoaded && root.waitedMs < 4000) return
            if ((!panelContent.store.todos || panelContent.store.todos.length < 3) && root.waitedMs < 4000) return
            stop()
            console.log("[TEST] pending=" + barWidget.pendingCount);
            console.log("[TEST] rung=" + barWidget.ladderState.key);
            console.log("[TEST] count=" + barWidget.ladderState.count);
            console.log("[TEST] role=" + barWidget.ladderState.role);
            console.log("[TEST] panelTasks=" + (panelContent.store.todos ? panelContent.store.todos.length : -1));
            console.log("[TEST] hasPickerModal=" + (typeof panelContent.openCustomReminderPicker === "function" ? 1 : 0));
            console.log("[TEST] done=1");
            Qt.exit(0);
        }
    }
}
`;
      const output = await runHarness(env.quickshellPath, sandbox, harnessQml);

      assert.equal(pick(output, "done"), "1", "core harness did not run to completion:\n" + output);
      assert.equal(pick(output, "hasPickerModal"), "1", "PanelContent should have openCustomReminderPicker method");
      assert.equal(pick(output, "pending"), "3", "bar should report total pending tasks");
      assert.equal(pick(output, "panelTasks"), "3", "PanelContent should load the seeded store");

      // The ladder invariant, asserted through live mounted components: two
      // tasks are late, so the rung is `overdue` and the badge shows that
      // subset (2) rather than the 3 pending tasks.
      assert.equal(pick(output, "rung"), "overdue", "two late tasks should resolve to the overdue rung");
      assert.equal(pick(output, "count"), "2", "badge must show the overdue subset, not total pending");
      assert.equal(pick(output, "role"), "warning", "the late rung must use the warning role, never urgent red");
    } finally {
      fs.rmSync(sandbox.tmpDir, { recursive: true, force: true });
    }
  });

  test("Quickshell Core (no compositor): the expanded drawer reveals a long title by wrapping, collapsed stays elided", async (t) => {
    // The regression this pins: the drawer used to keep the title on a single
    // elided line, so a long title stayed truncated even with the task open.
    // The title now wraps only while expanded, and the checkbox has to stay on
    // the FIRST line rather than the paragraph's vertical center. All of that
    // is measured geometry, so it can only be asserted against a real mount.
    const env = requireShellEnv(t);
    if (!env) return;

    const sandbox = createSandbox(env.commonsDir, env.uiDir);
    try {
      const longTitle =
        "Reveal the whole title of this long task inside the expanded drawer instead of truncating it at the panel edge";
      seedStore(sandbox.dataDir, [
        { id: 1, title: longTitle, done: false, profile: "personal", reminder: null },
        { id: 2, title: "Short", done: false, profile: "personal", reminder: null }
      ]);

      // PanelContent is a plain Item: the real panel sizes it, so the harness
      // has to. 420px is the real panel order of magnitude.
      const harnessQml = `
import QtQuick
import Quickshell
import "plugin" as Plugin

ShellRoot {
    id: root

    Plugin.Service { id: svc }
    Plugin.BarWidget { id: barWidget }
    Plugin.PanelContent { id: panelContent; barWidget: barWidget; width: 420 }

    function walk(item, out) {
        var kids = item.children
        for (var i = 0; i < kids.length; i++) {
            var k = kids[i]
            if (!k) continue
            out.push(k)
            if (k.children) walk(k, out)
        }
        return out
    }

    // The delegate's ids are scoped to the Repeater, so the title is found by
    // its resolved text. Only Text items expose both text and lineCount.
    function titleStartingWith(prefix) {
        var all = walk(panelContent, [])
        for (var i = 0; i < all.length; i++) {
            if (all[i].text !== undefined && all[i].lineCount !== undefined &&
                String(all[i].text).indexOf(prefix) === 0) {
                return all[i]
            }
        }
        return null
    }

    // The checkbox is the only sibling of the title that carries 'checked'.
    function checkboxOf(title) {
        if (!title || !title.parent) return null
        var kids = title.parent.children
        for (var i = 0; i < kids.length; i++) {
            if (kids[i] && kids[i].checked !== undefined) return kids[i]
        }
        return null
    }

    function report(tag) {
        var t = titleStartingWith("Reveal")
        if (!t) {
            console.log("[TEST] " + tag + "=NOT_FOUND")
            return
        }
        var c = checkboxOf(t)
        // Distance between the checkbox center and the center of the title's
        // first line. 0 means the checkbox rides the first line; a positive
        // value would mean it drifted to the wrapped block's center.
        var firstLineCenter = t.y + t.height / t.lineCount / 2
        var delta = c ? Math.round((c.y + c.height / 2) - firstLineCenter) : -99
        var short = titleStartingWith("Short")
        console.log("[TEST] " + tag + "=" + t.lineCount
            + "/" + (t.truncated ? 1 : 0)
            + "/" + delta
            + "/" + (short ? short.lineCount : -1))
    }

    property int step: 0
    property int waitedMs: 0

    Timer {
        interval: 25
        running: true
        repeat: true
        onTriggered: {
            root.waitedMs += interval
            if (root.step === 0) {
                var t = titleStartingWith("Reveal")
                var s = titleStartingWith("Short")
                if ((!barWidget._storeLoaded || !t || !s || t.width <= 0 || t.lineCount <= 0) && root.waitedMs < 4000) return
                report("collapsed")
                panelContent.expandedTaskId = 1
                root.step = 1
                root.waitedMs = 0
                return
            }
            if (root.step === 1) {
                var te = titleStartingWith("Reveal")
                if ((!te || te.lineCount < 2 || te.truncated) && root.waitedMs < 2000) return
                stop()
                Qt.callLater(function() {
                    report("expanded")
                    console.log("[TEST] done=1")
                    Qt.exit(0)
                })
            }
        }
    }
}
`;
      const output = await runHarness(env.quickshellPath, sandbox, harnessQml);

      assert.equal(pick(output, "done"), "1", "title harness did not run to completion:\n" + output);
      // lineCount/truncated/checkboxFirstLineDelta/shortTitleLineCount
      assert.equal(
        pick(output, "collapsed"),
        "1/1/0/1",
        "collapsed row must keep the title on one elided line, centered checkbox, short title unwrapped:\n" + output
      );
      assert.match(
        pick(output, "expanded") || "",
        /^[2-9][0-9]*\/0\/0\/1$/,
        "expanded drawer must wrap the long title into several untruncated lines with the checkbox on the first line, leaving a short title on one line:\n" + output
      );
    } finally {
      fs.rmSync(sandbox.tmpDir, { recursive: true, force: true });
    }
  });

  test("Quickshell Core (no compositor): due/reminder chips render distinct visual cues, non-empty text, and QVariantList-safe drawer pills", async (t) => {
    const env = requireShellEnv(t);
    if (!env) return;

    const sandbox = createSandbox(env.commonsDir, env.uiDir);
    try {
      const now = Date.now();
      const iso = (ms: number) => new Date(ms).toISOString();
      const todayLater = (() => {
        const d = new Date(now);
        // Pick a time safely later today (or 23:55 if late evening)
        if (d.getHours() < 23) {
          d.setMinutes(d.getMinutes() + 30);
        } else {
          d.setHours(23, 59, 0, 0);
        }
        return d.toISOString();
      })();
      const nextWeek = iso(now + 7 * 86400000);
      const overdueDue = iso(now - 15 * 86400000);

      seedStore(sandbox.dataDir, [
        {
          id: 1792160854312,
          title: "Fired reminder task",
          done: false,
          profile: "personal",
          dueDate: null,
          reminders: [{ id: "rem_1792160854312_0", time: "2026-10-17T07:00:00.000Z", notified: true }],
          reminder: "2026-10-17T07:00:00.000Z"
        },
        {
          id: 2001,
          title: "Desynced legacy reminder",
          done: false,
          profile: "personal",
          dueDate: null,
          reminders: [],
          reminder: nextWeek
        },
        {
          id: 2002,
          title: "Overdue due date task",
          done: false,
          profile: "work",
          dueDate: overdueDue,
          reminders: [],
          reminder: null
        },
        {
          id: 2003,
          title: "Future due with today reminder",
          done: false,
          profile: "work",
          dueDate: nextWeek,
          reminders: [{ id: "rem_2003_0", time: todayLater, notified: false }],
          reminder: todayLater
        }
      ]);

      const harnessQml = `
import QtQuick
import Quickshell
import "plugin" as Plugin

ShellRoot {
    id: root

    Plugin.Service { id: svc }
    Plugin.BarWidget { id: barWidget }
    Plugin.PanelContent { id: panelContent; barWidget: barWidget; width: 420 }

    function walk(item, out) {
        var kids = item.children
        for (var i = 0; i < kids.length; i++) {
            var k = kids[i]
            if (!k) continue
            out.push(k)
            if (k.children) walk(k, out)
        }
        return out
    }

    function textChildOf(chip) {
        var found = 0
        for (var i = 0; i < chip.children.length; i++) {
            var c = chip.children[i]
            if (c && c.text !== undefined) {
                found++
                if (found === 2) return c
            }
        }
        return null
    }

    property int step: 0
    property int waitedMs: 0

    Timer {
        interval: 25
        running: true
        repeat: true
        onTriggered: {
            root.waitedMs += interval
            if (root.step === 0) {
                var all = walk(panelContent, [])
                var visibleChips = 0
                for (var vi = 0; vi < all.length; vi++) {
                    if (all[vi].variant === "time" && all[vi].visible) visibleChips++
                }
                if ((!barWidget._storeLoaded || visibleChips < 5) && root.waitedMs < 4000) return

                var firedInfo = "MISSING"
                var legacyInfo = "MISSING"
                var overdueDueInfo = "MISSING"
                var futureDueInfo = "MISSING"
                var todayRemInfo = "MISSING"
                var emptyTimeChips = 0

                for (var i = 0; i < all.length; i++) {
                    var item = all[i]
                    if (item.variant === "time" && item.visible) {
                        var txt = String(item.text || "")
                        if (txt.length === 0) emptyTimeChips++
                        var tc = textChildOf(item)
                        var trunc = tc ? (tc.truncated ? 1 : 0) : -1
                        var bold = tc ? (tc.font.bold ? 1 : 0) : -1
                        var summary = txt.replace(/\\s+/g, "_")
                            + "|r=" + Math.round(item.radius)
                            + "|ov=" + (item.isOverdue ? 1 : 0)
                            + "|td=" + (item.isDueToday ? 1 : 0)
                            + "|mu=" + (item.isMuted ? 1 : 0)
                            + "|b=" + bold
                            + "|tr=" + trunc
                            + "|ic=" + item.iconText
                        if (txt.indexOf("Oct 17") === 0) firedInfo = summary + "|tip=" + (String(item.tooltipText).indexOf("(Fired)") !== -1 ? 1 : 0)
                        else if (txt.indexOf("15d overdue") === 0) overdueDueInfo = summary
                        else if (item.iconText === "󰃭") futureDueInfo = summary
                        else if (item.iconText === "󰥔" && item.isDueToday) todayRemInfo = summary
                        else if (item.iconText === "󰥔" && !item.isDueToday && !item.isMuted) legacyInfo = summary
                    }
                }
                console.log("[TEST] emptyTimeChips=" + emptyTimeChips)
                console.log("[TEST] firedInfo=" + firedInfo)
                console.log("[TEST] legacyInfo=" + legacyInfo)
                console.log("[TEST] overdueDueInfo=" + overdueDueInfo)
                console.log("[TEST] futureDueInfo=" + futureDueInfo)
                console.log("[TEST] todayRemInfo=" + todayRemInfo)
                panelContent.expandedTaskId = 1792160854312
                root.step = 1
                root.waitedMs = 0
                return
            }

            if (root.step === 1) {
                var all2 = walk(panelContent, [])
                var remPillsCount = -1
                var remPillsCustomSel = -1
                for (var j = 0; j < all2.length; j++) {
                    var item2 = all2[j]
                    if (item2.activeRemindersCount !== undefined && item2.isCustomSelected !== undefined && item2.iconText === "󰥔") {
                        remPillsCount = item2.activeRemindersCount
                        remPillsCustomSel = item2.isCustomSelected ? 1 : 0
                    }
                }
                if (remPillsCount === -1 && root.waitedMs < 2000) return
                stop()
                console.log("[TEST] remPillsCount=" + remPillsCount)
                console.log("[TEST] remPillsCustomSel=" + remPillsCustomSel)
                console.log("[TEST] done=1")
                Qt.exit(0)
            }
        }
    }
}
`;
      const output = await runHarness(env.quickshellPath, sandbox, harnessQml);
      assert.equal(pick(output, "done"), "1", "due/reminder chips harness did not complete:\n" + output);
      assert.equal(pick(output, "emptyTimeChips"), "0", "No visible time chip may render empty text:\n" + output);

      const firedInfo = pick(output, "firedInfo") || "";
      assert.match(
        firedInfo,
        /^Oct_17_\d{2}:\d{2}\|r=9\|ov=0\|td=0\|mu=1\|b=0\|tr=0\|ic=󰂛\|tip=1$/,
        "Fired reminder chip must render non-empty date/time pill with muted bell-off state and (Fired) tooltip, got: " + firedInfo
      );

      const legacyInfo = pick(output, "legacyInfo") || "";
      assert.match(
        legacyInfo,
        /^[A-Z][a-z]{2}_\d{1,2}(?:_\d{4})?_\d{2}:\d{2}\|r=9\|ov=0\|td=0\|mu=0\|b=0\|tr=0\|ic=󰥔$/,
        "Legacy reminders:[] + scalar reminder must render formatted pill chip (never empty), got: " + legacyInfo
      );

      const overdueDueInfo = pick(output, "overdueDueInfo") || "";
      assert.equal(
        overdueDueInfo,
        "15d_overdue|r=4|ov=1|td=0|mu=0|b=1|tr=0|ic=󱫌",
        "Overdue dueDate chip must render compact untruncated bold squircle warning ticket, got: " + overdueDueInfo
      );

      const futureDueInfo = pick(output, "futureDueInfo") || "";
      assert.match(
        futureDueInfo,
        /\|r=4\|ov=0\|td=0\|mu=0\|b=1\|tr=0\|ic=󰃭$/,
        "Future dueDate chip must NOT be falsely marked due-today when sibling reminder is today, got: " + futureDueInfo
      );

      const todayRemInfo = pick(output, "todayRemInfo") || "";
      assert.match(
        todayRemInfo,
        /^\d{2}:\d{2}\|r=9\|ov=0\|td=1\|mu=0\|b=1\|tr=0\|ic=󰥔$/,
        "Today's active reminder chip must render bold accent pill even when task has a future dueDate, got: " + todayRemInfo
      );

      assert.equal(
        pick(output, "remPillsCount"),
        "1",
        "ReminderPills.activeRemindersCount must recognize QVariantList reminders array"
      );
      assert.equal(
        pick(output, "remPillsCustomSel"),
        "0",
        "ReminderPills.isCustomSelected must be false when activeRemindersCount > 0 so single-mode pill is not duplicated"
      );
    } finally {
      fs.rmSync(sandbox.tmpDir, { recursive: true, force: true });
    }
  });

  test("Quickshell Core (no compositor): tab switching reuses pooled delegates, stabilizes visibleProfiles, and lazy-loads drawers", async (t) => {
    const env = requireShellEnv(t);
    if (!env) return;

    const sandbox = createSandbox(env.commonsDir, env.uiDir);
    try {
      const now = Date.now();
      const todos = [];
      for (let i = 0; i < 6; i++) {
        todos.push({
          id: 3000 + i,
          title: "Ardoise task " + i,
          description: i === 0 ? "Drawer note body" : "",
          done: i >= 4,
          profile: "ardoise",
          tags: ["ui", "perf"],
          createdAt: now - i * 1000,
          updatedAt: now - i * 1000
        });
      }
      todos.push({
        id: 3100,
        title: "Work task",
        description: "",
        done: false,
        profile: "work",
        tags: ["ops"],
        createdAt: now - 500,
        updatedAt: now - 500
      });
      fs.writeFileSync(
        path.join(sandbox.dataDir, "todos.json"),
        JSON.stringify({
          version: 1,
          activeProfile: "personal",
          profiles: ["personal", "work", "ardoise", "portfolio"],
          todos
        }),
        "utf8"
      );
      fs.writeFileSync(
        path.join(sandbox.dataDir, "todos-archive.json"),
        JSON.stringify({ version: 1, archived: [], deleted: [] }),
        "utf8"
      );

      const harnessQml = `
import QtQuick
import Quickshell
import "plugin" as Plugin

ShellRoot {
    id: root

    Plugin.BarWidget { id: barWidget }
    Plugin.PanelContent { id: panelContent; barWidget: barWidget; width: 420 }

    function walk(item, out) {
        if (!item) return out
        out.push(item)
        var kids = item.children
        if (kids) {
            for (var i = 0; i < kids.length; i++) walk(kids[i], out)
        }
        return out
    }

    function countNotesAreas() {
        var all = walk(panelContent, [])
        var count = 0
        for (var i = 0; i < all.length; i++) {
            if (all[i] && all[i].editorActiveFocus !== undefined) count++
        }
        return count
    }

    property int waitedMs: 0

    Timer {
        interval: 25
        running: true
        repeat: true
        onTriggered: {
            root.waitedMs += interval
            if ((!barWidget._storeLoaded || panelContent.taskSlotCount < 7) && root.waitedMs < 4000) return
            stop()

            var initialProfsRef = panelContent.visibleProfiles
            var initialNotes = countNotesAreas()
            var slotsInitial = panelContent.taskSlotCount

            // Warm tag slot pools on first pass, then measure exact steady-state stability
            panelContent.currentFilter = "ardoise"
            panelContent.currentFilter = "all"
            var itemsSteady = walk(panelContent, []).length

            panelContent.currentFilter = "ardoise"
            var ardoiseCount = panelContent.filteredTodos.length
            var sameProfsAfterArdoise = (panelContent.visibleProfiles === initialProfsRef)

            panelContent.currentFilter = "work"
            var workCount = panelContent.filteredTodos.length

            panelContent.currentFilter = "personal"
            var personalCount = panelContent.filteredTodos.length

            panelContent.currentFilter = "all"
            var allCount = panelContent.filteredTodos.length
            var itemsAfterRoundtrip = walk(panelContent, []).length
            var slotsAfterRoundtrip = panelContent.taskSlotCount
            var sameProfsAfterRoundtrip = (panelContent.visibleProfiles === initialProfsRef)

            // Expand one task after switching tabs and verify drawer lazy-loads synchronously
            panelContent.expandedTaskId = 3000
            var notesWhileExpanded = countNotesAreas()

            console.log("[TEST] initialNotes=" + initialNotes)
            console.log("[TEST] counts=" + ardoiseCount + "/" + workCount + "/" + personalCount + "/" + allCount)
            console.log("[TEST] slots=" + slotsInitial + "/" + slotsAfterRoundtrip)
            console.log("[TEST] itemsStable=" + (itemsSteady === itemsAfterRoundtrip ? 1 : 0) + ":" + itemsSteady + "/" + itemsAfterRoundtrip)
            console.log("[TEST] profsStable=" + (sameProfsAfterArdoise && sameProfsAfterRoundtrip ? 1 : 0))
            console.log("[TEST] notesWhileExpanded=" + notesWhileExpanded)
            console.log("[TEST] done=1")
            Qt.exit(0)
        }
    }
}
`;
      const output = await runHarness(env.quickshellPath, sandbox, harnessQml);

      assert.equal(pick(output, "done"), "1", "tab-switch pooling harness did not complete:\n" + output);
      assert.equal(pick(output, "initialNotes"), "0", "collapsed task rows must NOT instantiate TaskNotesArea eagerly:\n" + output);
      assert.equal(pick(output, "counts"), "6/1/0/7", "filteredTodos must reflect each tab accurately:\n" + output);
      assert.equal(pick(output, "slots"), "7/7", "taskSlotCount must reuse pooled delegates without shrinking/rebuilding on tab switch:\n" + output);
      assert.ok(
        (pick(output, "itemsStable") || "").startsWith("1:"),
        "scene graph item count must stay identical across a full tab roundtrip (zero delegate churn), got: " + pick(output, "itemsStable")
      );
      assert.equal(pick(output, "profsStable"), "1", "visibleProfiles must keep reference stability across tab switches so profile pills do not rebuild:\n" + output);
      assert.equal(pick(output, "notesWhileExpanded"), "1", "expanding a task after tab switches must synchronously lazy-load exactly 1 TaskNotesArea:\n" + output);
    } finally {
      fs.rmSync(sandbox.tmpDir, { recursive: true, force: true });
    }
  });

  test("Quickshell Core (no compositor): soft-delete moves task to ArchiveModal Deleted tab, cross-tab search auto-switches, and restore recovers losslessly", async (t) => {
    const env = requireShellEnv(t);
    if (!env) return;

    const sandbox = createSandbox(env.commonsDir, env.uiDir);
    try {
      seedStore(sandbox.dataDir, [
        {
          id: 4001,
          title: "Keep active task",
          description: "",
          profile: "personal",
          done: false
        },
        {
          id: 4002,
          title: "Recoverable backup task",
          description: "Preserved notes on soft-delete",
          profile: "ardoise",
          tags: ["backup"],
          dueDate: "2026-12-31T23:59:00.000Z",
          done: false
        }
      ]);
      fs.writeFileSync(
        path.join(sandbox.dataDir, "todos-archive.json"),
        JSON.stringify({
          version: 1,
          archived: [
            {
              id: 4000,
              title: "Completed history task",
              description: "done earlier",
              profile: "work",
              tags: [],
              createdAt: 1000,
              completedAt: 2000
            }
          ],
          deleted: []
        }),
        "utf8"
      );

      const harnessQml = `
import QtQuick
import Quickshell
import "plugin" as Plugin

ShellRoot {
    id: root

    Plugin.BarWidget { id: barWidget }
    Plugin.PanelContent { id: panelContent; barWidget: barWidget; width: 420; height: 500 }

    property int step: 0
    property int waitedMs: 0

    Timer {
        interval: 25
        running: true
        repeat: true
        onTriggered: {
            root.waitedMs += interval
            if (root.step === 0) {
                if ((!barWidget._storeLoaded || !barWidget._archiveLoaded) && root.waitedMs < 4000) return

                // 1. Soft-delete task 4002
                barWidget.removeTodo(4002)
                var activeAfterDelete = barWidget.todos.length

                // 2. Open ArchiveModal (starts on Tab 0: Completed)
                panelContent.openArchiveModal()
                var modal = panelContent.archiveModal
                modal.refresh()
                var countsOnOpen = modal.archivedTasks.length + "/" + modal.deletedTasks.length

                // 3. Search for the deleted task while still on Completed tab (0)
                modal.searchActive = true
                modal.searchQuery = "backup recoverable"
                var preSwitch = modal.activeTab + ":" + modal.filteredArchived.length + "/" + modal.filteredDeleted.length

                // 4. Press Enter (handleSearchAccepted) -> auto-switches to Deleted tab (1)
                modal.handleSearchAccepted()
                var postSwitch = modal.activeTab + ":" + (modal.selectedTask ? modal.selectedTask.id : "none")

                // 5. Restore the deleted task
                modal.restoreSelected()
                var trashAfterRestore = modal.deletedTasks.length

                console.log("[TEST] activeAfterDelete=" + activeAfterDelete)
                console.log("[TEST] countsOnOpen=" + countsOnOpen)
                console.log("[TEST] preSwitch=" + preSwitch)
                console.log("[TEST] postSwitch=" + postSwitch)
                console.log("[TEST] trashAfterRestore=" + trashAfterRestore)
                root.step = 1
                root.waitedMs = 0
                return
            }

            if (root.step === 1) {
                var restored = null
                for (var i = 0; i < barWidget.todos.length; i++) {
                    if (String(barWidget.todos[i].id) === "4002") restored = barWidget.todos[i]
                }
                if ((barWidget._archiveOpInFlight || !restored) && root.waitedMs < 3000) return
                stop()
                console.log("[TEST] restoredFound=" + (restored ? 1 : 0))
                console.log("[TEST] restoredMeta=" + (restored ? (String(restored.description || "").split(" ").join("_") + "|" + restored.dueDate + "|" + restored.profile) : "none"))
                console.log("[TEST] done=1")
                Qt.exit(0)
            }
        }
    }
}
`;
      const output = await runHarness(env.quickshellPath, sandbox, harnessQml);

      assert.equal(pick(output, "done"), "1", "soft-delete/restore harness did not complete:\n" + output);
      assert.equal(pick(output, "activeAfterDelete"), "1", "soft-delete must remove task from active store:\n" + output);
      assert.equal(pick(output, "countsOnOpen"), "1/1", "ArchiveModal must show 1 archived and 1 deleted task:\n" + output);
      assert.equal(pick(output, "preSwitch"), "0:0/1", "cross-tab search must report 0 archived hits and 1 deleted hit:\n" + output);
      assert.equal(pick(output, "postSwitch"), "1:4002", "handleSearchAccepted must auto-switch to Deleted tab selecting 4002:\n" + output);
      assert.equal(pick(output, "trashAfterRestore"), "0", "restoreSelected must splice restored task out of deletedTasks:\n" + output);
      assert.equal(pick(output, "restoredFound"), "1", "restored task 4002 must land back in active barWidget.todos:\n" + output);
      assert.equal(
        pick(output, "restoredMeta"),
        "Preserved_notes_on_soft-delete|2026-12-31T23:59:00.000Z|ardoise",
        "restored task must preserve notes, dueDate, and profile losslessly:\n" + output
      );
      assert.ok(!output.includes("Binding loop"), "ArchiveModal two-tab mount must have zero binding loops:\n" + output);
    } finally {
      fs.rmSync(sandbox.tmpDir, { recursive: true, force: true });
    }
  });

  test("Quickshell Core (no compositor): MarqueeText pans cropped title on keyboard focus, respects reduceMotion, and resets on expand/mouse", async (t) => {
    const env = requireShellEnv(t);
    if (!env) return;

    const sandbox = createSandbox(env.commonsDir, env.uiDir);
    try {
      const longTitle =
        "Keyboard focused cropped task title that pans smoothly left after dwell so the whole title is readable without expanding";
      seedStore(sandbox.dataDir, [
        { id: 5002, createdAt: 2000, title: longTitle, done: false, profile: "personal", reminder: null },
        { id: 5001, createdAt: 1000, title: "Short task", done: false, profile: "personal", reminder: null }
      ]);

      const harnessQml = `
import QtQuick
import Quickshell
import qs.Commons
import "plugin" as Plugin

ShellRoot {
    id: root

    Plugin.Service { id: svc }
    Plugin.BarWidget { id: barWidget }
    Plugin.PanelContent { id: panelContent; barWidget: barWidget; width: 400; height: 420 }

    function walk(item, out) {
        var kids = item.children
        for (var i = 0; i < kids.length; i++) {
            var k = kids[i]
            if (!k) continue
            out.push(k)
            if (k.children) walk(k, out)
        }
        return out
    }

    function marqueeStartingWith(prefix) {
        var all = walk(panelContent, [])
        for (var i = 0; i < all.length; i++) {
            if (all[i].scrollOffset !== undefined && all[i].isScrolling !== undefined &&
                String(all[i].text || "").indexOf(prefix) === 0) {
                return all[i]
            }
        }
        return null
    }

    property int step: 0
    property int waitedMs: 0

    Timer {
        interval: 25
        running: true
        repeat: true
        onTriggered: {
            root.waitedMs += interval
            var longM = marqueeStartingWith("Keyboard focused")
            var shortM = marqueeStartingWith("Short task")

            // 1. Before keyboard focus: idle, truncated, not scrolling.
            if (root.step === 0) {
                if ((!barWidget._storeLoaded || !longM || !shortM || longM.width <= 0 || !longM.truncated) && root.waitedMs < 4000) return
                console.log("[TEST] idle=" + (longM ? ((longM.truncated ? 1 : 0) + "/" + (longM.isScrolling ? 1 : 0) + "/" + Math.round(longM.scrollOffset)) : "MISSING"))
                console.log("[TEST] shortIdle=" + (shortM ? ((shortM.truncated ? 1 : 0) + "/" + (shortM.isScrolling ? 1 : 0)) : "MISSING"))

                // Shorten dwell for test runtime while keeping real dwell + pan animation path
                if (longM) longM.dwellDelay = 80
                if (shortM) shortM.dwellDelay = 80

                // Activate keyboard focus on task 0 (longTitle, id 5002)
                panelContent.focusSection = "tasks"
                panelContent.cursorIndex = 0
                panelContent.cursorActive = true
                panelContent.keyboardNavActive = true
                root.step = 1
                root.waitedMs = 0
                return
            }

            // 2. After dwell + pan time: long title is scrolling with positive scrollOffset; short stays idle.
            if (root.step === 1) {
                if ((!longM || !longM.isScrolling || longM.scrollOffset <= 2) && root.waitedMs < 2000) return
                console.log("[TEST] focused=" + (longM ? ((longM.isScrolling ? 1 : 0) + "/" + (longM.scrollOffset > 2 ? 1 : 0) + "/" + (longM.truncated ? 1 : 0)) : "MISSING"))
                console.log("[TEST] shortFocused=" + (shortM ? ((shortM.isScrolling ? 1 : 0) + "/" + Math.round(shortM.scrollOffset)) : "MISSING"))

                // 3. Expanding drawer immediately cancels marquee and wraps title.
                panelContent.expandedTaskId = 5002
                root.step = 2
                root.waitedMs = 0
                return
            }

            if (root.step === 2) {
                if ((!longM || longM.isScrolling || longM.lineCount <= 1 || longM.truncated) && root.waitedMs < 1000) return
                console.log("[TEST] expanded=" + (longM ? ((longM.isScrolling ? 1 : 0) + "/" + Math.round(longM.scrollOffset) + "/" + (longM.lineCount > 1 ? 1 : 0) + "/" + (longM.truncated ? 1 : 0)) : "MISSING"))

                // 4. Collapse with Style.reduceMotion = true -> must NOT scroll.
                Style.reduceMotion = true
                panelContent.expandedTaskId = -1
                root.step = 3
                root.waitedMs = 0
                return
            }

            if (root.step === 3) {
                // Wait past dwellDelay (80ms) + generous margin to prove scrolling stays suppressed
                if (root.waitedMs < 200) return
                console.log("[TEST] reduceMotion=" + (longM ? ((longM.isScrolling ? 1 : 0) + "/" + Math.round(longM.scrollOffset)) : "MISSING"))

                // 5. Re-enable motion -> starts scrolling again, then switch to mouse mode -> glides back to 0.
                Style.reduceMotion = false
                root.step = 4
                root.waitedMs = 0
                return
            }

            if (root.step === 4) {
                if ((!longM || !longM.isScrolling || longM.scrollOffset <= 2) && root.waitedMs < 2000) return
                console.log("[TEST] resumed=" + (longM ? ((longM.isScrolling ? 1 : 0) + "/" + (longM.scrollOffset > 2 ? 1 : 0)) : "MISSING"))
                panelContent.keyboardNavActive = false
                root.step = 5
                root.waitedMs = 0
                return
            }

            if (root.step === 5) {
                if ((!longM || longM.isScrolling || Math.round(longM.scrollOffset) !== 0) && root.waitedMs < 1500) return
                stop()
                console.log("[TEST] mouseMode=" + (longM ? ((longM.isScrolling ? 1 : 0) + "/" + Math.round(longM.scrollOffset)) : "MISSING"))
                console.log("[TEST] done=1")
                Qt.exit(0)
            }
        }
    }
}
`;
      const output = await runHarness(env.quickshellPath, sandbox, harnessQml);

      assert.equal(pick(output, "done"), "1", "marquee harness did not complete:\n" + output);
      assert.equal(
        pick(output, "idle"),
        "1/0/0",
        "before keyboard focus, long title must be truncated, not scrolling, offset 0:\n" + output
      );
      assert.equal(
        pick(output, "shortIdle"),
        "0/0",
        "short title must not be truncated or scrolling:\n" + output
      );
      assert.equal(
        pick(output, "focused"),
        "1/1/1",
        "after keyboard focus dwell, long title must scroll left (isScrolling=1, scrollOffset>2, truncated=1):\n" + output
      );
      assert.equal(
        pick(output, "shortFocused"),
        "0/0",
        "unfocused short title must stay idle:\n" + output
      );
      assert.equal(
        pick(output, "expanded"),
        "0/0/1/0",
        "expanding the drawer must immediately stop marquee, reset offset to 0, wrap multi-line, and clear truncated:\n" + output
      );
      assert.equal(
        pick(output, "reduceMotion"),
        "0/0",
        "Style.reduceMotion=true must suppress marquee scrolling:\n" + output
      );
      assert.equal(
        pick(output, "resumed"),
        "1/1",
        "clearing Style.reduceMotion while keyboard-focused must resume scrolling:\n" + output
      );
      assert.equal(
        pick(output, "mouseMode"),
        "0/0",
        "switching to mouse mode (keyboardNavActive=false) while scrolling must stop and smoothly reset to 0:\n" + output
      );
      assert.ok(!output.includes("Binding loop"), "MarqueeText runtime harness must have zero binding loops:\n" + output);
    } finally {
      fs.rmSync(sandbox.tmpDir, { recursive: true, force: true });
    }
  });

  test("Quickshell Core (no compositor): Archive Safety restore/purge never lose data and duplicates self-heal", async (t) => {
    // Drives BarWidget's durable archive operations offscreen, then asserts
    // the ON-DISK files after the process exits:
    //   - restore immediately after startup (the race that caused the original
    //     duplicate) leaves the id in exactly one file,
    //   - restoring twice does not duplicate,
    //   - a duplicate seeded in both files is reconciled on load,
    //   - permanent delete removes only the archive entry.
    const env = requireShellEnv(t);
    if (!env) return;

    const sandbox = createSandbox(env.commonsDir, env.uiDir);
    try {
      const store = {
        version: 1,
        activeProfile: "personal",
        profiles: ["personal"],
        todos: [
          { id: 1, title: "Active one", done: false, profile: "personal", createdAt: 1 },
          { id: 2, title: "Duplicate active", done: false, profile: "personal", createdAt: 2 }
        ]
      };
      const archived = [
        { id: 2, title: "Duplicate in archive", profile: "personal", createdAt: 2, completedAt: 2 },
        { id: 100, title: "Restore me", description: "notes", profile: "personal", createdAt: 100, completedAt: 100 },
        { id: 101, title: "Purge me", profile: "personal", createdAt: 101, completedAt: 101 }
      ];
      fs.writeFileSync(path.join(sandbox.dataDir, "todos.json"), JSON.stringify(store), "utf8");
      fs.writeFileSync(path.join(sandbox.dataDir, "todos-archive.json"), JSON.stringify({ version: 1, archived, deleted: [] }), "utf8");

      const harnessQml = `
import QtQuick
import Quickshell
import qs.Commons
import "plugin" as Plugin

ShellRoot {
    id: root

    Plugin.BarWidget { id: barWidget }

    property int step: 0
    property int waitedMs: 0
    property bool diskVerified: false

    // Restore IMMEDIATELY after startup, inside the old race window.
    Timer {
        interval: 30
        running: true
        repeat: false
        onTriggered: {
            barWidget.unarchiveTask(100)
            root.step = 1
            driver.start()
        }
    }

    Timer {
        id: driver
        interval: 30
        running: false
        repeat: true
        onTriggered: {
            root.waitedMs += interval
            if (root.step === 1) {
                if ((!barWidget._storeLoaded || !barWidget._archiveLoaded || barWidget._archiveOpInFlight) && root.waitedMs < 5000) return
                barWidget.unarchiveTask(100)
                root.step = 2
                root.waitedMs = 0
                return
            }
            if (root.step === 2) {
                if (barWidget._archiveOpInFlight && root.waitedMs < 5000) return
                barWidget.purgeArchivedTask(101)
                root.step = 3
                root.waitedMs = 0
                return
            }
            if (root.step === 3) {
                if (barWidget._archiveOpInFlight && root.waitedMs < 5000) return
                // Ensure both maybeReconcileArchive() and purge writes landed on disk
                root.step = 4
                root.waitedMs = 0
                barWidget.readFile(barWidget.archiveFilePath, function(raw) {
                    var has2 = raw.indexOf('"id": 2') !== -1 || raw.indexOf('"id":2') !== -1
                    var has100 = raw.indexOf('"id": 100') !== -1 || raw.indexOf('"id":100') !== -1
                    var has101 = raw.indexOf('"id": 101') !== -1 || raw.indexOf('"id":101') !== -1
                    if (!has2 && !has100 && !has101) {
                        root.diskVerified = true
                    } else {
                        // Retry check on next tick if reconcile atomic write is still flushing
                        root.step = 3
                    }
                })
                return
            }
            if (root.step === 4) {
                if (!root.diskVerified && root.waitedMs < 3000) return
                stop()
                console.log("[SAFE] done=1")
                Qt.exit(0)
            }
        }
    }
}
`;
      const output = await runHarness(env.quickshellPath, sandbox, harnessQml);
      assert.ok(/\[SAFE\] done=1/.test(output), "archive-safety harness did not run to completion:\n" + output);

      // Assert the ON-DISK result.
      const active = JSON.parse(fs.readFileSync(path.join(sandbox.dataDir, "todos.json"), "utf8"));
      const archive = JSON.parse(fs.readFileSync(path.join(sandbox.dataDir, "todos-archive.json"), "utf8"));
      const activeIds = active.todos.map((x: any) => x.id);
      const archivedIds = archive.archived.map((x: any) => x.id);
      const count = (arr: number[], id: number) => arr.filter((x) => x === id).length;

      // Restored task: exactly once in active, gone from the archive.
      assert.equal(count(activeIds, 100), 1, "restored task must appear exactly once in the active store (ids " + activeIds + ")");
      assert.equal(count(archivedIds, 100), 0, "restored task must leave the archive (ids " + archivedIds + ")");
      // Duplicate healed: only in active, not the archive.
      assert.equal(count(activeIds, 2), 1, "duplicate id must appear once in active (ids " + activeIds + ")");
      assert.equal(count(archivedIds, 2), 0, "duplicate id must be reconciled out of the archive (ids " + archivedIds + ")");
      // Untouched task survives.
      assert.equal(count(activeIds, 1), 1, "unrelated active task must survive (ids " + activeIds + ")");
      // Purged task: gone from the archive and never added to active.
      assert.equal(count(archivedIds, 101), 0, "purged task must leave the archive (ids " + archivedIds + ")");
      assert.equal(count(activeIds, 101), 0, "purged task must not appear in the active store (ids " + activeIds + ")");
      // No unexpected survivors in the archive.
      assert.equal(archivedIds.length, 0, "archive should be empty after reconcile/restore/purge (ids " + archivedIds + ")");
    } finally {
      fs.rmSync(sandbox.tmpDir, { recursive: true, force: true });
    }
  });

  test("Quickshell Core (no compositor): Restored Task Cycle unarchive, toggle done, and clear completed without vanishing", async (t) => {
    const env = requireShellEnv(t);
    if (!env) return;

    const sandbox = createSandbox(env.commonsDir, env.uiDir);
    try {
      const store = { version: 1, activeProfile: "personal", profiles: ["personal"], todos: [] };
      const archived = [
        { id: 500, title: "Cycle task", description: "notes", profile: "personal", createdAt: 100, completedAt: 100 }
      ];
      fs.writeFileSync(path.join(sandbox.dataDir, "todos.json"), JSON.stringify(store), "utf8");
      fs.writeFileSync(path.join(sandbox.dataDir, "todos-archive.json"), JSON.stringify({ version: 1, archived, deleted: [] }), "utf8");

      const harnessQml = `
import QtQuick
import Quickshell
import qs.Commons
import "plugin" as Plugin

ShellRoot {
    id: root

    Plugin.BarWidget { id: barWidget }

    property int step: 0
    property int waitedMs: 0
    property bool diskLanded: false

    Timer {
        interval: 30
        running: true
        repeat: true
        onTriggered: {
            root.waitedMs += interval
            if (root.step === 0) {
                if ((!barWidget._storeLoaded || !barWidget._archiveLoaded) && root.waitedMs < 4000) return
                barWidget.unarchiveTask(500)
                root.step = 1
                root.waitedMs = 0
                return
            }
            if (root.step === 1) {
                if (barWidget._archiveOpInFlight && root.waitedMs < 4000) return
                var inMemHas500 = barWidget.store && barWidget.store.todos && barWidget.store.todos.some(function(t) { return t.id === 500 })
                console.log("[CYCLE] inMemHas500=" + (inMemHas500 ? 1 : 0))
                barWidget.toggleTodo(500)
                var isDone = barWidget.store && barWidget.store.todos && barWidget.store.todos.some(function(t) { return t.id === 500 && t.done })
                console.log("[CYCLE] isDone=" + (isDone ? 1 : 0))
                barWidget.clearCompleted("personal")
                var inMemActiveCount = barWidget.store ? barWidget.store.todos.length : -1
                console.log("[CYCLE] inMemActiveCount=" + inMemActiveCount)
                root.step = 2
                root.waitedMs = 0
                return
            }
            if (root.step === 2) {
                root.step = 3
                barWidget.readFile(barWidget.todoFilePath, function(todoRaw) {
                    var activeHas500 = todoRaw.indexOf("Cycle task") !== -1
                    barWidget.readFile(barWidget.archiveFilePath, function(arcRaw) {
                        var arcHas500 = arcRaw.indexOf("Cycle task") !== -1
                        if (!activeHas500 && arcHas500) {
                            root.diskLanded = true
                        } else if (root.waitedMs < 3500) {
                            root.step = 2
                        } else {
                            root.diskLanded = true
                        }
                    })
                })
                return
            }
            if (root.step === 3 && root.diskLanded) {
                stop()
                console.log("[CYCLE] done=1")
                Qt.exit(0)
            }
        }
    }
}
`;
      const output = await runHarness(env.quickshellPath, sandbox, harnessQml);

      assert.ok(/\[CYCLE\] done=1/.test(output), "restore-cycle harness did not complete:\n" + output);
      assert.ok(/\[CYCLE\] inMemHas500=1/.test(output), "unarchiveTask must update barWidget.store in memory:\n" + output);
      assert.ok(/\[CYCLE\] isDone=1/.test(output), "restored task must be toggleable in memory:\n" + output);
      assert.ok(/\[CYCLE\] inMemActiveCount=0/.test(output), "clearCompleted must clear task from active store:\n" + output);

      const active = JSON.parse(fs.readFileSync(path.join(sandbox.dataDir, "todos.json"), "utf8"));
      const archive = JSON.parse(fs.readFileSync(path.join(sandbox.dataDir, "todos-archive.json"), "utf8"));
      const activeIds = active.todos.map((x: any) => x.id);
      const archivedIds = archive.archived.map((x: any) => x.id);

      assert.ok(!activeIds.includes(500), "task 500 must not be in active store after clearCompleted");
      assert.ok(archivedIds.includes(500), "task 500 MUST be preserved in archive and not vanish!");
    } finally {
      fs.rmSync(sandbox.tmpDir, { recursive: true, force: true });
    }
  });

  test("Quickshell Core (no compositor): ContextActionMenu Hold charge confirms and early release cancels", async (t) => {
    // Exercises the menu-level hold state machine directly offscreen: a hold
    // item must charge over holdDuration and only fire itemActivated on
    // completion; releasing early must cancel.
    const env = requireShellEnv(t);
    if (!env) return;

    const sandbox = createSandbox(env.commonsDir, env.uiDir);
    try {
      const harnessQml = `
import QtQuick
import Quickshell
import qs.Commons
import "plugin/ui" as ArdoiseUi

ShellRoot {
    id: root

    property int activated: 0
    property string activatedId: ""
    property int phase: 0
    property int waitedMs: 0

    Item {
        id: host
        width: 400
        height: 400

        ArdoiseUi.ContextActionMenu {
            id: menu
            anchors.fill: parent
            isOpen: true
            selectedIndex: 1
            items: [
                { id: "copy", icon: "󰆏", label: "Copy", shortcut: "y", desc: "" },
                { id: "del", icon: "󰅙", label: "Delete", shortcut: "hold x", desc: "", hold: true }
            ]
        }

        Connections {
            target: menu
            function onItemActivated(actionId) {
                root.activated++
                root.activatedId = actionId
                if (root.phase === 3) {
                    console.log("[HOLD] done prog=" + menu.holdProgress.toFixed(2) + " activated=" + root.activated + " id=" + root.activatedId)
                    console.log("[HOLD] complete=1")
                    Qt.exit(0)
                }
            }
        }
    }

    Timer {
        interval: 25
        running: true
        repeat: true
        onTriggered: {
            root.waitedMs += interval
            if (root.phase === 0) {
                menu.startSelectedHold()
                console.log("[HOLD] start prog=" + menu.holdProgress.toFixed(2))
                root.phase = 1
                root.waitedMs = 0
                return
            }
            if (root.phase === 1) {
                if (menu.holdProgress <= 0.15 && root.waitedMs < 700) return
                console.log("[HOLD] mid prog=" + menu.holdProgress.toFixed(2))
                menu.stopHold()
                root.phase = 2
                root.waitedMs = 0
                return
            }
            if (root.phase === 2) {
                if (root.waitedMs < 100) return
                console.log("[HOLD] cancelled prog=" + menu.holdProgress.toFixed(2) + " activated=" + root.activated)
                root.phase = 3
                root.waitedMs = 0
                menu.startSelectedHold()
                return
            }
            if (root.phase === 3 && root.waitedMs >= 2500) {
                stop()
                console.log("[HOLD] done prog=" + menu.holdProgress.toFixed(2) + " activated=" + root.activated + " id=" + root.activatedId)
                console.log("[HOLD] complete=1")
                Qt.exit(0)
            }
        }
    }
}
`;
      const output = await runHarness(env.quickshellPath, sandbox, harnessQml);

      assert.ok(/\[HOLD\] complete=1/.test(output), "hold harness did not complete:\n" + output);
      const mid = Number(new RegExp("\\[HOLD\\] mid prog=([\\d.]+)").exec(output)?.[1]);
      assert.ok(mid > 0 && mid < 1, "a held item must charge over time (mid progress " + mid + "):\n" + output);
      assert.ok(/\[HOLD\] cancelled prog=[\d.]+ activated=0/.test(output), "releasing early must cancel without activating:\n" + output);
      assert.ok(/\[HOLD\] done prog=0\.00 activated=1 id=del/.test(output), "holding to completion must activate the hold item:\n" + output);
    } finally {
      fs.rmSync(sandbox.tmpDir, { recursive: true, force: true });
    }
  });

  test("Quickshell Core (no compositor): EmptyStateBuddy lazy-loads on empty tabs, reacts to typing, and stops animations under reduced motion", async (t) => {
    const env = requireShellEnv(t);
    if (!env) return;

    const sandbox = createSandbox(env.commonsDir, env.uiDir);
    try {
      // Seed one task in #work so "all" is non-empty while "#personal" is empty.
      seedStore(sandbox.dataDir, [
        { id: 1, title: "Work task", done: false, profile: "work", reminder: null }
      ]);

      const harnessQml = `
import QtQuick
import Quickshell
import "plugin" as Plugin

ShellRoot {
    id: root

    Plugin.BarWidget { id: barWidget }
    Plugin.PanelContent {
        id: panelContent
        width: 480
        height: 648
        barWidget: barWidget
        panelOpen: true
    }

    property int step: 0
    property int waitedMs: 0

    Timer {
        interval: 25
        running: true
        repeat: true
        onTriggered: {
            root.waitedMs += interval
            if (root.step === 0) {
                if (!barWidget._storeLoaded && root.waitedMs < 4000) return
                if ((!panelContent.store.todos || panelContent.store.todos.length < 1) && root.waitedMs < 4000) return
                // "all" has 1 task -> companion must stay unloaded
                console.log("[TEST] nonEmptyActive=" + (panelContent.emptyBuddyLoader.active ? 1 : 0))
                console.log("[TEST] nonEmptyHasItem=" + (panelContent.emptyBuddyLoader.item ? 1 : 0))
                panelContent.currentFilter = "personal"
                root.step = 1
                root.waitedMs = 0
                return
            }
            if (root.step === 1) {
                if (!panelContent.emptyBuddyLoader.item && root.waitedMs < 2000) return
                var b = panelContent.emptyBuddyLoader.item
                console.log("[TEST] emptyActive=" + (panelContent.emptyBuddyLoader.active ? 1 : 0))
                console.log("[TEST] emptyHasItem=" + (b ? 1 : 0))
                console.log("[TEST] initialPhase=" + (b ? b.phase : "none"))
                console.log("[TEST] initialAnimating=" + (b && b.isAnimating ? 1 : 0))
                console.log("[TEST] boundsOk=" + ((b && panelContent.emptyBuddyLoader.x >= 0 && panelContent.emptyBuddyLoader.y >= 0 && (panelContent.emptyBuddyLoader.x + b.width) <= panelContent.width) ? 1 : 0))

                // Quick Add typing reaction
                panelContent.newTodoField.text = "Buy milk"
                console.log("[TEST] typingPhase=" + (b ? b.phase : "none"))
                console.log("[TEST] typingFlag=" + (b && b.userTyping ? 1 : 0))

                // Clearing input restores thinking phase
                panelContent.newTodoField.text = ""
                console.log("[TEST] clearedPhase=" + (b ? b.phase : "none"))

                // Reduced motion halts all animations and switches to reduced phase
                if (b) b.reducedMotion = true
                console.log("[TEST] reducedPhase=" + (b ? b.phase : "none"))
                console.log("[TEST] reducedAnimating=" + (b && b.isAnimating ? 1 : 0))
                if (b) b.reducedMotion = false

                // Search no-match keeps empty state text-only (unloads companion)
                panelContent.searchActive = true
                panelContent.searchQuery = "nomatch"
                console.log("[TEST] searchActiveBuddy=" + (panelContent.emptyBuddyLoader.active ? 1 : 0))
                panelContent.searchActive = false
                panelContent.searchQuery = ""

                // Overlay modals unload companion
                panelContent.showGitModal = true
                console.log("[TEST] gitModalBuddy=" + (panelContent.emptyBuddyLoader.active ? 1 : 0))
                panelContent.showGitModal = false

                panelContent.showArchiveModal = true
                console.log("[TEST] archiveModalBuddy=" + (panelContent.emptyBuddyLoader.active ? 1 : 0))
                panelContent.showArchiveModal = false

                panelContent.showKeyHelp = true
                console.log("[TEST] helpModalBuddy=" + (panelContent.emptyBuddyLoader.active ? 1 : 0))
                panelContent.showKeyHelp = false

                // Closing panel unloads companion completely
                panelContent.panelOpen = false
                console.log("[TEST] closedPanelActive=" + (panelContent.emptyBuddyLoader.active ? 1 : 0))
                console.log("[TEST] closedPanelHasItem=" + (panelContent.emptyBuddyLoader.item ? 1 : 0))
                console.log("[TEST] done=1")
                stop()
                Qt.exit(0)
            }
        }
    }
}
`;
      const output = await runHarness(env.quickshellPath, sandbox, harnessQml);

      assert.equal(pick(output, "done"), "1", "empty buddy harness did not finish:\n" + output);
      assert.equal(pick(output, "nonEmptyActive"), "0", "Loader must be inactive when tasks exist");
      assert.equal(pick(output, "nonEmptyHasItem"), "0", "Loader must not instantiate buddy when tasks exist");
      assert.equal(pick(output, "emptyActive"), "1", "Loader must activate on empty profile tab");
      assert.equal(pick(output, "emptyHasItem"), "1", "Loader must instantiate EmptyStateBuddy on empty tab");
      assert.equal(pick(output, "initialPhase"), "thinking", "companion should begin in thinking phase");
      assert.equal(pick(output, "initialAnimating"), "1", "companion should animate when open and motion is enabled");
      assert.equal(pick(output, "boundsOk"), "1", "companion should stay within panel bounds");
      assert.equal(pick(output, "typingFlag"), "1", "typing in newTodoField must set userTyping=true");
      assert.equal(pick(output, "typingPhase"), "idea", "typing in newTodoField must immediately trigger idea phase");
      assert.equal(pick(output, "clearedPhase"), "thinking", "clearing newTodoField must return to thinking phase");
      assert.equal(pick(output, "reducedPhase"), "reduced", "reducedMotion must switch companion to reduced phase");
      assert.equal(pick(output, "reducedAnimating"), "0", "reducedMotion must stop all animations");
      assert.equal(pick(output, "searchActiveBuddy"), "0", "search no-match must unload companion");
      assert.equal(pick(output, "gitModalBuddy"), "0", "GitModal must unload companion");
      assert.equal(pick(output, "archiveModalBuddy"), "0", "ArchiveModal must unload companion");
      assert.equal(pick(output, "helpModalBuddy"), "0", "HelpModal must unload companion");
      assert.equal(pick(output, "closedPanelActive"), "0", "closing panel must deactivate Loader");
      assert.equal(pick(output, "closedPanelHasItem"), "0", "closing panel must destroy buddy instance");
    } finally {
      fs.rmSync(sandbox.tmpDir, { recursive: true, force: true });
    }
  });

  test("Quickshell Core (no compositor): BarWidget auto-snapshots external atomic QuickAdd writes and flushes dirty startup repos", async (t) => {
    const env = requireShellEnv(t);
    if (!env) return;

    const sandbox = createSandbox(env.commonsDir, env.uiDir);
    try {
      // Seed a pre-existing git repo with 4 committed tasks, then leave a 5th
      // task uncommitted on disk before BarWidget mounts (exact 4-vs-5 scenario),
      // and after startup flush simulate a 6th task written atomically via QuickAdd.
      const baseTodos = [
        { id: 1, title: "Task one", done: false, profile: "ardoise", createdAt: 1001 },
        { id: 2, title: "Task two", done: false, profile: "ardoise", createdAt: 1002 },
        { id: 3, title: "Task three", done: false, profile: "ardoise", createdAt: 1003 },
        { id: 4, title: "Task four", done: false, profile: "ardoise", createdAt: 1004 }
      ];
      seedStore(sandbox.dataDir, baseTodos);

      await spawnAsync("git", ["init", "-b", "main", sandbox.dataDir], { timeout: 10000 });
      await spawnAsync("git", ["-C", sandbox.dataDir, "config", "user.name", "TestUser"], { timeout: 10000 });
      await spawnAsync("git", ["-C", sandbox.dataDir, "config", "user.email", "test@example.com"], { timeout: 10000 });
      await spawnAsync("git", ["-C", sandbox.dataDir, "config", "commit.gpgsign", "false"], { timeout: 10000 });
      await spawnAsync("git", ["-C", sandbox.dataDir, "add", "todos.json", "todos-archive.json"], { timeout: 10000 });
      await spawnAsync("git", ["-C", sandbox.dataDir, "commit", "-m", "[testbox] Initial 4 tasks (4 pending)"], { timeout: 10000 });

      // Leave a 5th uncommitted task on disk before BarWidget mounts
      const dirtyTodos = [
        ...baseTodos,
        { id: 5, title: "Uncommitted fifth task", done: false, profile: "ardoise", createdAt: 1005 }
      ];
      seedStore(sandbox.dataDir, dirtyTodos);

      // Prepare payload for a 6th task that the harness will atomically rename into todos.json
      const sixthStore = {
        version: 1,
        activeProfile: "ardoise",
        profiles: ["personal", "work", "ardoise"],
        todos: [
          ...dirtyTodos,
          { id: 6, title: "Secret QuickAdd task", done: false, profile: "ardoise", createdAt: 1006 }
        ]
      };
      const sixthPayloadPath = path.join(sandbox.tmpDir, "sixth-store.json");
      fs.writeFileSync(sixthPayloadPath, JSON.stringify(sixthStore, null, 2) + "\n", "utf8");

      const harnessQml = `
import QtQuick
import Quickshell
import Quickshell.Io
import "plugin" as Plugin

ShellRoot {
    id: root

    Plugin.BarWidget { id: barWidget }

    Process {
        id: atomicQuickAddProc
        command: [
            "bash", "-c",
            'cp "$1" "$2.tmp" && mv -f "$2.tmp" "$2"',
            "_",
            ${JSON.stringify(sixthPayloadPath)},
            barWidget.todoFilePath
        ]
    }

    property int step: 0
    property int waitedMs: 0

    Timer {
        interval: 40
        running: true
        repeat: true
        onTriggered: {
            root.waitedMs += interval
            if (root.step === 0) {
                // Wait for startup dirty snapshot flush (initial commit + startup flush = >= 2 commits, top pendingCount === 5)
                var ready = barWidget._storeLoadedOk
                    && barWidget._gitRepoInitialized
                    && barWidget._startupSnapshotChecked
                    && barWidget.pendingCount === 5
                    && barWidget.gitSnapshots.length >= 2
                    && barWidget.gitSnapshots[0].pendingCount === 5
                if (!ready && root.waitedMs < 6000) return
                console.log("[TEST] startupPending=" + barWidget.pendingCount)
                console.log("[TEST] startupSnaps=" + barWidget.gitSnapshots.length)
                console.log("[TEST] startupTopPending=" + (barWidget.gitSnapshots.length > 0 ? barWidget.gitSnapshots[0].pendingCount : -1))
                root.step = 1
                root.waitedMs = 0
                atomicQuickAddProc.running = true
                return
            }
            if (root.step === 1) {
                // Wait for FileView watchChanges to reload the atomic QuickAdd write and arm autoCommitTimer
                var detected = barWidget.pendingCount === 6 && barWidget.hasPendingCommit
                if (!detected && root.waitedMs < 5000) return
                console.log("[TEST] quickAddPending=" + barWidget.pendingCount)
                console.log("[TEST] quickAddArmed=" + (barWidget.hasPendingCommit ? 1 : 0))
                console.log("[TEST] quickAddAction=" + barWidget.lastCommitAction.replace(/\\s+/g, "_"))
                barWidget.flushPendingCommit()
                root.step = 2
                root.waitedMs = 0
                return
            }
            if (root.step === 2) {
                var flushed = barWidget.gitSnapshots.length >= 3 && barWidget.gitSnapshots[0].pendingCount === 6
                if (!flushed && root.waitedMs < 5000) return
                console.log("[TEST] finalSnaps=" + barWidget.gitSnapshots.length)
                console.log("[TEST] finalTopPending=" + (barWidget.gitSnapshots.length > 0 ? barWidget.gitSnapshots[0].pendingCount : -1))
                console.log("[TEST] finalTopClean=" + (barWidget.gitSnapshots.length > 0 ? barWidget.gitSnapshots[0].cleanMessage.replace(/\\s+/g, "_") : "none"))
                console.log("[TEST] done=1")
                stop()
                Qt.exit(0)
            }
        }
    }
}
`;
      const output = await runHarness(env.quickshellPath, sandbox, harnessQml);

      assert.equal(pick(output, "done"), "1", "snapshot harness did not finish:\n" + output);
      assert.equal(pick(output, "startupPending"), "5");
      assert.equal(pick(output, "startupTopPending"), "5", "startup dirty flush must commit pre-existing 5th task:\n" + output);
      assert.equal(pick(output, "quickAddPending"), "6", "BarWidget must reload externally atomically-written 6th task:\n" + output);
      assert.equal(pick(output, "quickAddArmed"), "1", "external QuickAdd write must arm auto-commit timer:\n" + output);
      assert.equal(pick(output, "quickAddAction"), "Add_#ardoise_task", "external QuickAdd write must infer semantic action without leaking title:\n" + output);
      assert.equal(pick(output, "finalTopPending"), "6", "flushed snapshot must record all 6 pending tasks:\n" + output);
      assert.equal(pick(output, "finalTopClean"), "Add_#ardoise_task");

      // Verify tracked task stores are clean in git and HEAD:todos.json has all 6 tasks without title leakage in commit log
      const statusRes = await spawnAsync("git", ["-C", sandbox.dataDir, "status", "--porcelain", "--", "todos.json", "todos-archive.json"], { timeout: 10000 });
      assert.equal(statusRes.stdout.trim(), "", "Task store files must be clean in git after auto-snapshot");

      const headShow = await spawnAsync("git", ["-C", sandbox.dataDir, "show", "HEAD:todos.json"], { timeout: 10000 });
      assert.equal(headShow.status, 0);
      assert.equal(JSON.parse(headShow.stdout).todos.length, 6, "HEAD:todos.json must contain all 6 tasks");

      const logRes = await spawnAsync("git", ["-C", sandbox.dataDir, "log", "-n", "1", "--pretty=%s"], { timeout: 10000 });
      assert.ok(!logRes.stdout.includes("Secret QuickAdd task"), "Commit message must never leak task title");
    } finally {
      fs.rmSync(sandbox.tmpDir, { recursive: true, force: true });
    }
  });
});
