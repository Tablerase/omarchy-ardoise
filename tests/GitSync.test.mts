import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createRequire } from "node:module";
import { spawnAsync } from "./helpers/qml-test-utils.mts";

const require = createRequire(import.meta.url);
const GitSync = require("../GitSync.js");
const TodoStore = require("../TodoStore.js");

const {
  extractDeviceName,
  extractCleanMessage,
  extractPendingCount,
  parseGitLog,
  buildCommitMessage,
  describeStoreChange,
  formatRelativeTime,
  isValidRemoteUrl,
  filterSnapshots,
  diagnoseGitSyncError,
  diagnoseSnapshotError,
  computeSnapshotDiff,
  sliceUtf8Bytes,
  parseGitCatFileBatch,
  extractDeletedTasksFromBatch
} = GitSync;

test("extractDeviceName: extracts device bracket tag or falls back to author", () => {
  assert.equal(extractDeviceName("[omarchy] Auto-save: new task", "author-x"), "omarchy");
  assert.equal(extractDeviceName("[ThinkPad-X1] Commit title", "author-y"), "ThinkPad-X1");
  assert.equal(extractDeviceName("Plain commit message", "author-z"), "author-z");
  assert.equal(extractDeviceName("", "fallback"), "fallback");
});

test("extractCleanMessage: removes device tag and pending count suffix from commit message", () => {
  assert.equal(extractCleanMessage("[omarchy] Auto-save: added task"), "Auto-save: added task");
  assert.equal(extractCleanMessage("[laptop] Manual backup"), "Manual backup");
  assert.equal(extractCleanMessage("No tag commit"), "No tag commit");
  assert.equal(extractCleanMessage("[omarchy] Complete #work task (2 pending)"), "Complete #work task");
  assert.equal(extractCleanMessage("[thinkpad] Delete #ardoise task (5 pending)"), "Delete #ardoise task");
});

test("extractPendingCount: extracts pending task count if formatted", () => {
  assert.equal(extractPendingCount("[omarchy] Auto-save: added task (14 pending)"), 14);
  assert.equal(extractPendingCount("[laptop] Task update (0 pending)"), 0);
  assert.equal(extractPendingCount("No pending count in message"), undefined);
});

test("buildCommitMessage: constructs device-tagged commit message", () => {
  assert.equal(
    buildCommitMessage("omarchy", "Add task: buy milk", 5),
    "[omarchy] Add task: buy milk (5 pending)"
  );
  assert.equal(
    buildCommitMessage("omarchy", "Add #work task", 3),
    "[omarchy] Add #work task (3 pending)"
  );
  assert.equal(
    buildCommitMessage("omarchy", "Complete #work task", 2),
    "[omarchy] Complete #work task (2 pending)"
  );
  assert.equal(
    buildCommitMessage("omarchy", "Set reminder in #work task", 2),
    "[omarchy] Set reminder in #work task (2 pending)"
  );
  assert.equal(
    buildCommitMessage("laptop", "Clear completed"),
    "[laptop] Clear completed"
  );
  assert.equal(
    buildCommitMessage("", "Fallback test"),
    "[unknown] Fallback test"
  );
});

test("parseGitLog: parses standard git log format into structured snapshots", () => {
  const rawLog = `4a57f9876543210|omarchy|rcutte@omarchy|1790200000|[omarchy] Auto-save: add task (12 pending)
b2c3d4e56789012|thinkpad|rcutte@thinkpad|1790100000|[thinkpad] Completed 3 tasks (9 pending)
c3d4e5f67890123|dev-box|rcutte@dev|1790000000|Initial task repository`;

  const snapshots = parseGitLog(rawLog);
  assert.equal(snapshots.length, 3);

  assert.equal(snapshots[0].hash, "4a57f9876543210");
  assert.equal(snapshots[0].shortHash, "4a57f98");
  assert.equal(snapshots[0].author, "omarchy");
  assert.equal(snapshots[0].deviceName, "omarchy");
  assert.equal(snapshots[0].cleanMessage, "Auto-save: add task");
  assert.equal(snapshots[0].pendingCount, 12);
  assert.equal(snapshots[0].timestamp, 1790200000 * 1000);

  assert.equal(snapshots[1].deviceName, "thinkpad");
  assert.equal(snapshots[1].pendingCount, 9);

  assert.equal(snapshots[2].deviceName, "dev-box");
  assert.equal(snapshots[2].cleanMessage, "Initial task repository");
  assert.equal(snapshots[2].pendingCount, undefined);
});

test("formatRelativeTime: formats relative times correctly", () => {
  const now = 1000000000000;
  assert.equal(formatRelativeTime(now - 10000, now), "just now");
  assert.equal(formatRelativeTime(now - 5 * 60 * 1000, now), "5m ago");
  assert.equal(formatRelativeTime(now - 3 * 3600 * 1000, now), "3h ago");
  assert.equal(formatRelativeTime(now - 25 * 3600 * 1000, now), "yesterday");
  assert.equal(formatRelativeTime(now - 3 * 24 * 3600 * 1000, now), "3d ago");
});

test("isValidRemoteUrl: validates git remote URLs", () => {
  assert.ok(isValidRemoteUrl("git@github.com:tablerase/ardoise-data.git"));
  assert.ok(isValidRemoteUrl("git@gitlab.com:user/tasks.git"));
  assert.ok(isValidRemoteUrl("https://github.com/tablerase/ardoise-data.git"));
  assert.ok(isValidRemoteUrl("ssh://git@github.com/user/repo.git"));

  assert.ok(!isValidRemoteUrl("not-a-url"));
  assert.ok(!isValidRemoteUrl("ftp://invalid.com/repo.git"));
  assert.ok(!isValidRemoteUrl(""));
});

// Shared fixture for filterSnapshots tests
const FIXTURE_SNAPSHOTS = [
  {
    hash: "aabbcc1122334455",
    shortHash: "aabbcc1",
    author: "rcutte",
    email: "rcutte@omarchy",
    timestamp: 1790200000000,
    message: "[omarchy] Auto-save: added task (12 pending)",
    cleanMessage: "Auto-save: added task",
    deviceName: "omarchy",
    pendingCount: 12
  },
  {
    hash: "ddeeff6677889900",
    shortHash: "ddeeff6",
    author: "pierre",
    email: "pierre@thinkpad",
    timestamp: 1790100000000,
    message: "[thinkpad] Completed 3 tasks (9 pending)",
    cleanMessage: "Completed 3 tasks",
    deviceName: "thinkpad",
    pendingCount: 9
  },
  {
    hash: "112233aabbccddee",
    shortHash: "112233a",
    author: "dev-box",
    email: "dev@dev-box",
    timestamp: 1790000000000,
    message: "Initial task repository",
    cleanMessage: "Initial task repository",
    deviceName: "dev-box",
    pendingCount: undefined
  }
];

test("filterSnapshots: empty / whitespace query returns original array unchanged", () => {
  assert.strictEqual(filterSnapshots(FIXTURE_SNAPSHOTS, ""), FIXTURE_SNAPSHOTS);
  assert.strictEqual(filterSnapshots(FIXTURE_SNAPSHOTS, "   "), FIXTURE_SNAPSHOTS);
  assert.strictEqual(filterSnapshots(FIXTURE_SNAPSHOTS, null as any), FIXTURE_SNAPSHOTS);
  assert.strictEqual(filterSnapshots(FIXTURE_SNAPSHOTS, undefined as any), FIXTURE_SNAPSHOTS);
});

test("filterSnapshots: returns [] safely for invalid snapshot input", () => {
  assert.deepStrictEqual(filterSnapshots(null as any, "foo"), []);
  assert.deepStrictEqual(filterSnapshots(undefined as any, "foo"), []);
  assert.deepStrictEqual(filterSnapshots("not-an-array" as any, "foo"), []);
});

test("filterSnapshots: single-token match on cleanMessage", () => {
  const result = filterSnapshots(FIXTURE_SNAPSHOTS, "auto-save");
  assert.equal(result.length, 1);
  assert.equal(result[0].deviceName, "omarchy");
});

test("filterSnapshots: single-token match on raw message fallback", () => {
  const result = filterSnapshots(FIXTURE_SNAPSHOTS, "repository");
  assert.equal(result.length, 1);
  assert.equal(result[0].deviceName, "dev-box");
});

test("filterSnapshots: device name match via plain token", () => {
  const result = filterSnapshots(FIXTURE_SNAPSHOTS, "thinkpad");
  assert.equal(result.length, 1);
  assert.equal(result[0].deviceName, "thinkpad");
});

test("filterSnapshots: device name match via #device token syntax", () => {
  const result = filterSnapshots(FIXTURE_SNAPSHOTS, "#omarchy");
  assert.equal(result.length, 1);
  assert.equal(result[0].deviceName, "omarchy");
});

test("filterSnapshots: device name match via [device] token syntax", () => {
  const result = filterSnapshots(FIXTURE_SNAPSHOTS, "[thinkpad]");
  assert.equal(result.length, 1);
  assert.equal(result[0].deviceName, "thinkpad");
});

test("filterSnapshots: shortHash substring match", () => {
  const result = filterSnapshots(FIXTURE_SNAPSHOTS, "aabbcc1");
  assert.equal(result.length, 1);
  assert.equal(result[0].shortHash, "aabbcc1");
});

test("filterSnapshots: full hash prefix match", () => {
  const result = filterSnapshots(FIXTURE_SNAPSHOTS, "ddeeff66778");
  assert.equal(result.length, 1);
  assert.equal(result[0].shortHash, "ddeeff6");
});

test("filterSnapshots: author match", () => {
  const result = filterSnapshots(FIXTURE_SNAPSHOTS, "pierre");
  assert.equal(result.length, 1);
  assert.equal(result[0].author, "pierre");
});

test("filterSnapshots: multi-token AND matching (all tokens must match)", () => {
  // Both tokens must match the same snapshot
  const result = filterSnapshots(FIXTURE_SNAPSHOTS, "thinkpad completed");
  assert.equal(result.length, 1);
  assert.equal(result[0].deviceName, "thinkpad");
});

test("filterSnapshots: multi-token query with no matches", () => {
  // "omarchy" matches one snapshot but "completed" does not -> 0 results
  const result = filterSnapshots(FIXTURE_SNAPSHOTS, "omarchy completed");
  assert.equal(result.length, 0);
});

test("filterSnapshots: case-insensitive matching", () => {
  assert.equal(filterSnapshots(FIXTURE_SNAPSHOTS, "OMARCHY").length, 1);
  assert.equal(filterSnapshots(FIXTURE_SNAPSHOTS, "AUTO-SAVE").length, 1);
  assert.equal(filterSnapshots(FIXTURE_SNAPSHOTS, "INITIAL").length, 1);
});

test("filterSnapshots: query matching multiple snapshots", () => {
  // "pending" appears in the cleanMessage of two snapshots
  const result = filterSnapshots(FIXTURE_SNAPSHOTS, "pending");
  assert.equal(result.length, 2);
});

test("filterSnapshots: empty snapshot array returns []", () => {
  assert.deepStrictEqual(filterSnapshots([], "omarchy"), []);
});

test("diagnoseGitSyncError: handles passphrase prompt output", () => {
  const output = "Enter passphrase for key '/home/user/.ssh/id_ed25519':\nPermission denied (publickey).";
  assert.equal(
    diagnoseGitSyncError(output, 1),
    "SSH key locked. Run 'ssh-add' in terminal to load key."
  );
});

test("diagnoseGitSyncError: handles Permission denied (publickey)", () => {
  const output = "git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.";
  assert.equal(
    diagnoseGitSyncError(output, 1),
    "SSH auth failed (Permission denied). Run 'ssh-add' or check remote keys."
  );
});

test("diagnoseGitSyncError: handles couldn't find remote ref (empty repo)", () => {
  const output = "fatal: couldn't find remote ref main";
  assert.equal(
    diagnoseGitSyncError(output, 128),
    "Remote branch not found (empty remote repository)."
  );
});

test("diagnoseGitSyncError: handles network disconnection", () => {
  const output = "fatal: Could not resolve host: github.com";
  assert.equal(
    diagnoseGitSyncError(output, 1),
    "Network offline: Could not connect to remote host."
  );
});

test("diagnoseGitSyncError: handles repository not found", () => {
  const output = "ERROR: Repository not found.\nfatal: Could not read from remote repository.";
  assert.equal(
    diagnoseGitSyncError(output, 1),
    "Remote repository not found on remote."
  );
});

test("diagnoseGitSyncError: handles general fatal error", () => {
  const output = "fatal: unable to access 'https://github.com/repo': Failed to connect";
  assert.equal(
    diagnoseGitSyncError(output, 1),
    "Network offline: Could not connect to remote host."
  );
});

test("diagnoseGitSyncError: falls back cleanly on empty output", () => {
  assert.equal(diagnoseGitSyncError("", 1), "Sync failed (exit code 1)");
  assert.equal(diagnoseGitSyncError("", undefined), "Sync failed (check connection/auth)");
});

test("diagnoseGitSyncError: handles DESTINATION_NOT_PRIVATE error", () => {
  assert.equal(
    diagnoseGitSyncError("DESTINATION_NOT_PRIVATE", 4),
    "Push blocked: Remote repository is public. Personal tasks must only be stored in private repositories."
  );
  assert.equal(
    diagnoseGitSyncError("Remote repository is public", 1),
    "Push blocked: Remote repository is public. Personal tasks must only be stored in private repositories."
  );
});

// =============================================================================
// Remote Sync Data Preservation & Non-Regression Tests
// =============================================================================

async function gitAsync(args: string[], cwd?: string) {
  return spawnAsync("git", args, { cwd, timeout: 15000 });
}

async function runSyncShellProcess(
  dataDir: string,
  commitMessage = "[omarchy] Update tasks"
): Promise<{ stdout: string; status: number }> {
  const syncScript = `
cd "$1" && \\
git add todos.json todos-archive.json 2>/dev/null || true; \\
if ! git diff --cached --quiet 2>/dev/null; then \\
  COMMIT_OUT=$(printf '%s\\n' "$2" | git commit -F - 2>&1); \\
  if [ $? -ne 0 ]; then \\
    echo "$COMMIT_OUT"; \\
    exit 5; \\
  fi; \\
fi; \\
if git remote get-url origin >/dev/null 2>&1; then \\
  FETCH_OUT=$(git fetch origin main 2>&1); \\
  FETCH_CODE=$?; \\
  if [ $FETCH_CODE -ne 0 ]; then \\
    if echo "$FETCH_OUT" | grep -qE "couldn't find remote ref"; then \\
      PUSH_INIT_OUT=$(git push -u origin main 2>&1); \\
      if [ $? -eq 0 ]; then \\
        echo "INITIALIZED_AND_PUSHED"; \\
      else \\
        echo "$PUSH_INIT_OUT"; \\
        exit 2; \\
      fi; \\
    else \\
      echo "$FETCH_OUT"; \\
      exit 1; \\
    fi; \\
  else \\
    LOCAL_HEAD=$(git rev-parse HEAD); \\
    REMOTE_HEAD=$(git rev-parse origin/main 2>/dev/null || echo "$LOCAL_HEAD"); \\
    if [ "$LOCAL_HEAD" != "$REMOTE_HEAD" ] && git merge-base --is-ancestor origin/main HEAD 2>/dev/null; then \\
      PUSH_OUT=$(git push origin main 2>&1); \\
      if [ $? -eq 0 ]; then \\
        echo "UP_TO_DATE"; \\
      else \\
        echo "$PUSH_OUT"; \\
        exit 3; \\
      fi; \\
    elif [ "$LOCAL_HEAD" != "$REMOTE_HEAD" ]; then \\
      echo "NEEDS_MERGE"; \\
    else \\
      echo "UP_TO_DATE"; \\
    fi; \\
  fi; \\
else \\
  echo "NO_REMOTE"; \\
fi
`;
  const res = await spawnAsync("bash", ["-c", syncScript, "_", dataDir, commitMessage], { timeout: 15000 });
  return { stdout: (res.stdout || "").trim(), status: res.status ?? -1 };
}

describe("GitSync git integration", { concurrency: 3 }, () => {
test("sync safety: connecting an empty remote pushes local tasks without losing any local data", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-sync-test-"));
  const localDir = path.join(tmpRoot, "local");
  const remoteDir = path.join(tmpRoot, "remote.git");

  try {
    fs.mkdirSync(localDir, { recursive: true });
    fs.mkdirSync(remoteDir, { recursive: true });

    // 1. Initialize bare remote repository (simulates empty GitHub repo)
    await gitAsync(["init", "--bare", "-b", "main", remoteDir]);

    // 2. Initialize local repository with existing tasks
    await gitAsync(["init", "-b", "main", localDir]);
    await gitAsync(["-C", localDir, "config", "user.name", "TestUser"]);
    await gitAsync(["-C", localDir, "config", "user.email", "test@example.com"]);
    await gitAsync(["-C", localDir, "config", "commit.gpgsign", "false"]);

    const initialStore = {
      version: 1,
      activeProfile: "personal",
      profiles: ["personal", "work"],
      todos: [
        { id: 101, title: "Important Local Task 1", done: false, profile: "personal", createdAt: 1000 },
        { id: 102, title: "Important Local Task 2", done: false, profile: "work", createdAt: 1001 }
      ]
    };
    fs.writeFileSync(path.join(localDir, "todos.json"), JSON.stringify(initialStore, null, 2), "utf8");
    fs.writeFileSync(path.join(localDir, "todos-archive.json"), JSON.stringify({ version: 1, archived: [] }), "utf8");

    await gitAsync(["-C", localDir, "add", "-A"]);
    await gitAsync(["-C", localDir, "commit", "-m", "[omarchy] Initial local tasks"]);

    // 3. User configures remote origin to the new empty remote
    await gitAsync(["-C", localDir, "remote", "add", "origin", remoteDir]);

    // 4. Run sync process
    const syncRes = await runSyncShellProcess(localDir);
    assert.equal(syncRes.status, 0, `Sync should succeed on empty remote: ${syncRes.stdout}`);
    assert.equal(syncRes.stdout, "INITIALIZED_AND_PUSHED");

    // 5. Verify local data is 100% intact (NOT wiped or corrupted)
    const localStoreAfter = JSON.parse(fs.readFileSync(path.join(localDir, "todos.json"), "utf8"));
    assert.equal(localStoreAfter.todos.length, 2, "Local tasks must not disappear when connecting remote");
    assert.equal(localStoreAfter.todos[0].title, "Important Local Task 1");
    assert.equal(localStoreAfter.todos[1].title, "Important Local Task 2");

    // 6. Verify remote repository received the exact same tasks on main
    const remoteShow = await gitAsync(["--git-dir", remoteDir, "show", "main:todos.json"]);
    assert.equal(remoteShow.status, 0, "Remote must have received main branch with todos.json");
    const remoteStore = JSON.parse(remoteShow.stdout);
    assert.equal(remoteStore.todos.length, 2, "Remote must contain both pushed tasks");
    assert.equal(remoteStore.todos[0].title, "Important Local Task 1");
    assert.equal(remoteStore.todos[1].title, "Important Local Task 2");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("sync safety: newly added local tasks are preserved and pushed incrementally to remote", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-sync-inc-"));
  const localDir = path.join(tmpRoot, "local");
  const remoteDir = path.join(tmpRoot, "remote.git");

  try {
    fs.mkdirSync(localDir, { recursive: true });
    await gitAsync(["init", "--bare", "-b", "main", remoteDir]);

    await gitAsync(["init", "-b", "main", localDir]);
    await gitAsync(["-C", localDir, "config", "user.name", "TestUser"]);
    await gitAsync(["-C", localDir, "config", "user.email", "test@example.com"]);
    await gitAsync(["-C", localDir, "config", "commit.gpgsign", "false"]);

    let store = {
      version: 1,
      activeProfile: "personal",
      profiles: ["personal"],
      todos: [
        { id: 201, title: "Base Task 1", done: false, profile: "personal", createdAt: 1000 }
      ]
    };
    fs.writeFileSync(path.join(localDir, "todos.json"), JSON.stringify(store, null, 2), "utf8");
    fs.writeFileSync(path.join(localDir, "todos-archive.json"), JSON.stringify({ version: 1, archived: [] }), "utf8");
    await gitAsync(["-C", localDir, "add", "-A"]);
    await gitAsync(["-C", localDir, "commit", "-m", "[omarchy] Base task"]);
    await gitAsync(["-C", localDir, "remote", "add", "origin", remoteDir]);

    // Initial sync initializes remote
    assert.equal((await runSyncShellProcess(localDir)).stdout, "INITIALIZED_AND_PUSHED");

    // 1. User adds a second task locally
    store = TodoStore.addTodo(store, "Second Task Added Later #work");
    fs.writeFileSync(path.join(localDir, "todos.json"), JSON.stringify(store, null, 2), "utf8");
    await gitAsync(["-C", localDir, "add", "todos.json"]);
    await gitAsync(["-C", localDir, "commit", "-m", "[omarchy] Add second task"]);

    // 2. Incremental sync
    const incSync = await runSyncShellProcess(localDir);
    assert.equal(incSync.status, 0, `Incremental sync must succeed: ${incSync.stdout}`);
    assert.equal(incSync.stdout, "UP_TO_DATE");

    // 3. User adds a third task locally
    store = TodoStore.addTodo(store, "Third Task Added");
    fs.writeFileSync(path.join(localDir, "todos.json"), JSON.stringify(store, null, 2), "utf8");
    await gitAsync(["-C", localDir, "add", "todos.json"]);
    await gitAsync(["-C", localDir, "commit", "-m", "[omarchy] Add third task"]);

    const thirdSync = await runSyncShellProcess(localDir);
    assert.equal(thirdSync.status, 0);
    assert.equal(thirdSync.stdout, "UP_TO_DATE");

    // 4. Assert all 3 tasks remain locally intact
    const finalLocal = JSON.parse(fs.readFileSync(path.join(localDir, "todos.json"), "utf8"));
    assert.equal(finalLocal.todos.length, 3, "All 3 tasks must remain in local store");
    assert.ok(finalLocal.todos.some((t: any) => t.title === "Base Task 1"));
    assert.ok(finalLocal.todos.some((t: any) => t.title.includes("Second Task Added Later")));
    assert.ok(finalLocal.todos.some((t: any) => t.title === "Third Task Added"));

    // 5. Assert all 3 tasks were pushed to remote
    const remoteShow = await gitAsync(["--git-dir", remoteDir, "show", "main:todos.json"]);
    const finalRemote = JSON.parse(remoteShow.stdout);
    assert.equal(finalRemote.todos.length, 3, "All 3 tasks must be present in remote store");
    assert.ok(finalRemote.todos.some((t: any) => t.title === "Base Task 1"));
    assert.ok(finalRemote.todos.some((t: any) => t.title.includes("Second Task Added Later")));
    assert.ok(finalRemote.todos.some((t: any) => t.title === "Third Task Added"));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("sync safety: multi-device divergence merges remote changes without dropping local tasks", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-sync-div-"));
  const devADir = path.join(tmpRoot, "devA");
  const devBDir = path.join(tmpRoot, "devB");
  const remoteDir = path.join(tmpRoot, "remote.git");

  try {
    fs.mkdirSync(devADir, { recursive: true });
    await gitAsync(["init", "--bare", "-b", "main", remoteDir]);

    // Device A starts with shared Task 1 and unique Task 2
    await gitAsync(["init", "-b", "main", devADir]);
    await gitAsync(["-C", devADir, "config", "user.name", "DeviceA"]);
    await gitAsync(["-C", devADir, "config", "user.email", "a@example.com"]);
    await gitAsync(["-C", devADir, "config", "commit.gpgsign", "false"]);

    const devAStore = {
      version: 1,
      activeProfile: "personal",
      profiles: ["personal"],
      todos: [
        { id: 301, title: "Shared Task", done: false, profile: "personal", createdAt: 1000, updatedAt: 1000 },
        { id: 302, title: "Local Task from Device A", done: false, profile: "personal", createdAt: 1001, updatedAt: 1001 }
      ]
    };
    fs.writeFileSync(path.join(devADir, "todos.json"), JSON.stringify(devAStore, null, 2), "utf8");
    fs.writeFileSync(path.join(devADir, "todos-archive.json"), JSON.stringify({ version: 1, archived: [] }), "utf8");
    await gitAsync(["-C", devADir, "add", "-A"]);
    await gitAsync(["-C", devADir, "commit", "-m", "[deviceA] Initial tasks"]);
    await gitAsync(["-C", devADir, "remote", "add", "origin", remoteDir]);

    // Push base commit to remote
    assert.equal((await runSyncShellProcess(devADir)).stdout, "INITIALIZED_AND_PUSHED");

    // Device B clones the repo and makes independent edits
    await gitAsync(["clone", "-b", "main", remoteDir, devBDir]);
    await gitAsync(["-C", devBDir, "config", "user.name", "DeviceB"]);
    await gitAsync(["-C", devBDir, "config", "user.email", "b@example.com"]);
    await gitAsync(["-C", devBDir, "config", "commit.gpgsign", "false"]);

    let devBStore = JSON.parse(fs.readFileSync(path.join(devBDir, "todos.json"), "utf8"));
    // Device B updates Shared Task (newer timestamp) and adds Task 303
    devBStore = TodoStore.updateTodo(devBStore, 301, { description: "Updated description on Device B", updatedAt: 2000 });
    devBStore = TodoStore.addTodo(devBStore, "Task Created on Device B");
    fs.writeFileSync(path.join(devBDir, "todos.json"), JSON.stringify(devBStore, null, 2), "utf8");
    await gitAsync(["-C", devBDir, "add", "todos.json"]);
    await gitAsync(["-C", devBDir, "commit", "-m", "[deviceB] Update and add task"]);
    await gitAsync(["-C", devBDir, "push", "origin", "main"]);

    // Meanwhile Device A adds another local task without fetching first (divergence!)
    let devACurrent = JSON.parse(fs.readFileSync(path.join(devADir, "todos.json"), "utf8"));
    devACurrent = TodoStore.addTodo(devACurrent, "Another Local Task on Device A");
    fs.writeFileSync(path.join(devADir, "todos.json"), JSON.stringify(devACurrent, null, 2), "utf8");
    await gitAsync(["-C", devADir, "add", "todos.json"]);
    await gitAsync(["-C", devADir, "commit", "-m", "[deviceA] Another local task"]);

    // Device A runs sync: must detect divergence (NEEDS_MERGE)
    const divSync = await runSyncShellProcess(devADir);
    assert.equal(divSync.stdout, "NEEDS_MERGE", "Divergent branches must trigger NEEDS_MERGE");

    // Device A runs 3-way store merge (simulating mergeRemoteChangesProc in BarWidget.qml)
    const remoteShow = await gitAsync(["-C", devADir, "show", "origin/main:todos.json"]);
    const remoteArchShow = await gitAsync(["-C", devADir, "show", "origin/main:todos-archive.json"]);
    const mergedStore = TodoStore.mergeStores(devACurrent, remoteShow.stdout);
    const mergedArch = TodoStore.mergeArchives(
      fs.readFileSync(path.join(devADir, "todos-archive.json"), "utf8"),
      remoteArchShow.stdout
    );

    await gitAsync(["-C", devADir, "merge", "--no-commit", "-s", "ours", "origin/main"]);
    fs.writeFileSync(path.join(devADir, "todos.json"), JSON.stringify(mergedStore, null, 2), "utf8");
    fs.writeFileSync(path.join(devADir, "todos-archive.json"), JSON.stringify(mergedArch, null, 2), "utf8");
    await gitAsync(["-C", devADir, "add", "todos.json", "todos-archive.json"]);
    await gitAsync(["-C", devADir, "commit", "-m", "[deviceA] Auto-merge remote changes"]);
    const pushRes = await gitAsync(["-C", devADir, "push", "origin", "main"]);
    assert.equal(pushRes.status, 0, `Push after auto-merge must succeed: ${pushRes.stderr || pushRes.stdout}`);

    // Run sync again: should now be clean and up-to-date
    const postMergeSync = await runSyncShellProcess(devADir);
    assert.equal(postMergeSync.stdout, "UP_TO_DATE");

    // CRITICAL ASSERTION: Assert ALL tasks from both sides are preserved!
    const finalDevA = JSON.parse(fs.readFileSync(path.join(devADir, "todos.json"), "utf8"));
    assert.equal(finalDevA.todos.length, 4, "Must contain all 4 tasks without any loss");

    // 1. Shared task updated with Device B's changes
    const shared = finalDevA.todos.find((t: any) => t.id === 301);
    assert.ok(shared, "Shared task 301 must exist");
    assert.equal(shared.description, "Updated description on Device B");

    // 2. Local tasks from Device A MUST NOT HAVE DISAPPEARED
    assert.ok(finalDevA.todos.some((t: any) => t.id === 302 && t.title === "Local Task from Device A"), "Task 302 from Device A must NOT be lost");
    assert.ok(finalDevA.todos.some((t: any) => t.title === "Another Local Task on Device A"), "Local Task from Device A must NOT be lost");

    // 3. Remote task from Device B must be merged in
    assert.ok(finalDevA.todos.some((t: any) => t.title === "Task Created on Device B"), "Task from Device B must be merged in");

    // Verify remote also has all 4 tasks
    const finalRemoteShow = await gitAsync(["--git-dir", remoteDir, "show", "main:todos.json"]);
    const finalRemote = JSON.parse(finalRemoteShow.stdout);
    assert.equal(finalRemote.todos.length, 4, "Remote repository must also contain all 4 tasks");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("snapshot rollback & task recovery: restores past state or recovers deleted tasks without corruption", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-gitmodal-test-"));
  try {
    await gitAsync(["init", "-b", "main", tmpRoot]);
    await gitAsync(["-C", tmpRoot, "config", "user.name", "TestUser"]);
    await gitAsync(["-C", tmpRoot, "config", "user.email", "test@example.com"]);
    await gitAsync(["-C", tmpRoot, "config", "commit.gpgsign", "false"]);

    // Commit A: Task 1 and Task 2
    const storeA = {
      version: 1,
      activeProfile: "default",
      profiles: ["default"],
      todos: [
        { id: 101, title: "Keep me", done: false, profile: "default", createdAt: 1000 },
        { id: 102, title: "Delete me later", done: false, profile: "default", createdAt: 1001 }
      ]
    };
    fs.writeFileSync(path.join(tmpRoot, "todos.json"), JSON.stringify(storeA, null, 2), "utf8");
    fs.writeFileSync(path.join(tmpRoot, "todos-archive.json"), JSON.stringify({ version: 1, archived: [] }), "utf8");
    await gitAsync(["-C", tmpRoot, "add", "-A"]);
    await gitAsync(["-C", tmpRoot, "commit", "-m", "[omarchy] Commit A: initial tasks"]);

    const hashA = (await gitAsync(["-C", tmpRoot, "rev-parse", "HEAD"])).stdout.trim();

    // Commit B: Task 2 deleted, Task 3 added
    const storeB = {
      version: 1,
      activeProfile: "default",
      profiles: ["default"],
      todos: [
        { id: 101, title: "Keep me", done: false, profile: "default", createdAt: 1000 },
        { id: 103, title: "Newly added", done: false, profile: "default", createdAt: 1002 }
      ]
    };
    fs.writeFileSync(path.join(tmpRoot, "todos.json"), JSON.stringify(storeB, null, 2), "utf8");
    await gitAsync(["-C", tmpRoot, "add", "-A"]);
    await gitAsync(["-C", tmpRoot, "commit", "-m", "[omarchy] Commit B: deleted task 102, added 103"]);

    const hashB = (await gitAsync(["-C", tmpRoot, "rev-parse", "HEAD"])).stdout.trim();

    // 1. Recovery inspection logic: inspect commit B and parent commit A
    const showB = await gitAsync(["-C", tmpRoot, "show", `${hashB}:todos.json`]);
    const showParent = await gitAsync(["-C", tmpRoot, "show", `${hashB}^:todos.json`]);
    assert.equal(showB.status, 0);
    assert.equal(showParent.status, 0);

    const bTasks = JSON.parse(showB.stdout).todos;
    const parentTasks = JSON.parse(showParent.stdout).todos;

    // Diff against current active store (storeB)
    const currentTasks = storeB.todos;
    const diff = computeSnapshotDiff(bTasks, parentTasks, currentTasks);

    // Task 102 was deleted in Commit B -> diff identifies it as removed & recoverable
    const removedTask = diff.tasks.find((t: any) => t.id === 102);
    assert.ok(removedTask, "Task deleted in snapshot must be identified from parent commit");
    assert.equal(removedTask.diffStatus, "removed");
    assert.equal(removedTask.isMissing, true);

    // 2. Recovery execution: cloneTask strips diff metadata and safely re-inserts into current store
    const cloned = TodoStore.cloneTask(removedTask);
    assert.equal(cloned.id, 102);
    assert.equal(cloned.title, "Delete me later");
    assert.equal(cloned.diffStatus, undefined);
    assert.equal(cloned.isMissing, undefined);

    const recoveredStore = TodoStore.cloneStore(storeB);
    cloned.done = false;
    recoveredStore.todos.push(cloned);
    recoveredStore.todos.sort(TodoStore.compareTasks);

    assert.equal(recoveredStore.todos.length, 3, "Store must now contain 3 tasks");
    assert.ok(recoveredStore.todos.some((t: any) => t.id === 101));
    assert.ok(recoveredStore.todos.some((t: any) => t.id === 102));
    assert.ok(recoveredStore.todos.some((t: any) => t.id === 103));

    // 3. Rollback execution: rollback to Commit A
    const rollbackCmd = `git checkout "${hashA}" -- todos.json todos-archive.json && printf '[omarchy] Restored snapshot %s\\n' "${hashA.substring(0, 7)}" | git commit -F -`;
    const rollbackRes = await spawnAsync("bash", ["-c", rollbackCmd], { cwd: tmpRoot, timeout: 15000 });
    assert.equal(rollbackRes.status, 0, `Rollback command must succeed: ${rollbackRes.stderr}`);

    const storeAfterRollback = JSON.parse(fs.readFileSync(path.join(tmpRoot, "todos.json"), "utf8"));
    assert.equal(storeAfterRollback.todos.length, 2);
    assert.equal(storeAfterRollback.todos[0].id, 101);
    assert.equal(storeAfterRollback.todos[1].id, 102);

    const logRes = await gitAsync(["-C", tmpRoot, "log", "-n", "1", "--pretty=%s"]);
    assert.equal(logRes.stdout.trim(), `[omarchy] Restored snapshot ${hashA.substring(0, 7)}`);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("extractDeletedTasksFromBatch: end-to-end git cat-file --batch handles Nerd Font UTF-8, debounce-masked deletes, and excludes live/archived/trash", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-git-deleted-scan-"));
  try {
    await gitAsync(["init", "-b", "main", tmpRoot]);
    await gitAsync(["-C", tmpRoot, "config", "user.name", "TestUser"]);
    await gitAsync(["-C", tmpRoot, "config", "user.email", "test@example.com"]);
    await gitAsync(["-C", tmpRoot, "config", "commit.gpgsign", "false"]);

    // Commit 1: 4 tasks, including 4-byte UTF-8 Nerd Font icon, accents, emoji, and literal marker string in notes!
    const store1 = {
      version: 1,
      activeProfile: "personal",
      profiles: ["personal", "ardoise"],
      todos: [
        { id: 10, title: "Active task stays", description: "", profile: "personal", done: false, createdAt: 1000 },
        { id: 20, title: "󰅙 Deleted Unicode task é 🚀", description: "Contains literal ===ARDOISE_BLOBS=== marker", profile: "ardoise", tags: ["backup"], done: false, createdAt: 1001 },
        { id: 30, title: "Completed & archived task", description: "", profile: "work", done: true, createdAt: 1002 },
        { id: 40, title: "Already in local trash", description: "", profile: "personal", done: false, createdAt: 1003 }
      ]
    };
    fs.writeFileSync(path.join(tmpRoot, "todos.json"), JSON.stringify(store1, null, 2), "utf8");
    await gitAsync(["-C", tmpRoot, "add", "todos.json"]);
    await gitAsync(["-C", tmpRoot, "commit", "-m", "[omarchy] Initial tasks"]);

    // Commit 2: Delete 20, archive 30, trash 40 — with generic debounced commit message ("Update tasks")!
    const store2 = {
      version: 1,
      activeProfile: "personal",
      profiles: ["personal", "ardoise"],
      todos: [
        { id: 10, title: "Active task stays", description: "", profile: "personal", done: false, createdAt: 1000 },
        { id: 50, title: "Second deleted later", description: "notes for 50", profile: "ardoise", done: false, createdAt: 1004 }
      ]
    };
    fs.writeFileSync(path.join(tmpRoot, "todos.json"), JSON.stringify(store2, null, 2), "utf8");
    await gitAsync(["-C", tmpRoot, "add", "todos.json"]);
    await gitAsync(["-C", tmpRoot, "commit", "-m", "[omarchy] Update tasks"]);
    const hash2 = (await gitAsync(["-C", tmpRoot, "rev-parse", "HEAD"])).stdout.trim();

    // Commit 3: Delete 50
    const store3 = {
      version: 1,
      activeProfile: "personal",
      profiles: ["personal", "ardoise"],
      todos: [
        { id: 10, title: "Active task stays", description: "", profile: "personal", done: false, createdAt: 1000 }
      ]
    };
    fs.writeFileSync(path.join(tmpRoot, "todos.json"), JSON.stringify(store3, null, 2), "utf8");
    await gitAsync(["-C", tmpRoot, "add", "todos.json"]);
    await gitAsync(["-C", tmpRoot, "commit", "-m", "[omarchy] Delete #ardoise task"]);
    const hash3 = (await gitAsync(["-C", tmpRoot, "rev-parse", "HEAD"])).stdout.trim();

    // Execute the exact batch scan pipeline used by BarWidget.gitDeletedScanProc
    const scanCmd =
      'cd "$1" && ' +
      'git rev-list -n 120 --format="%H|%at|%s" HEAD -- todos.json | grep -v "^commit "; ' +
      'printf "===ARDOISE_BLOBS===\\n"; ' +
      'git rev-list -n 120 HEAD -- todos.json | while IFS= read -r h; do [ -n "$h" ] && printf "%s:todos.json\\n" "$h"; done | git cat-file --batch';
    const scanRes = await spawnAsync("bash", ["-c", scanCmd, "_", tmpRoot], { timeout: 15000 });
    assert.equal(scanRes.status, 0);

    const archived = [{ id: 30, title: "Completed & archived task", completedAt: 5000 }];
    const trashed = [{ id: 40, title: "Already in local trash", deletedAt: 6000 }];

    const extracted = extractDeletedTasksFromBatch(scanRes.stdout, store3.todos, archived, trashed);
    // Only id 50 and id 20 should appear (10 is active, 30 is archived, 40 is already in trash)
    assert.deepEqual(extracted.map((t: any) => t.id).sort((a: number, b: number) => a - b), [20, 50]);

    const t20 = extracted.find((t: any) => t.id === 20);
    assert.equal(t20.title, "󰅙 Deleted Unicode task é 🚀");
    assert.equal(t20.description, "Contains literal ===ARDOISE_BLOBS=== marker");
    assert.equal(t20.deletedSource, "git");
    assert.equal(t20.deletedInHash, hash2);
    assert.equal(t20.deletedInShortHash, hash2.slice(0, 7));

    const t50 = extracted.find((t: any) => t.id === 50);
    assert.equal(t50.deletedInHash, hash3);
    assert.equal(t50.deletedSource, "git");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
});

test("computeSnapshotDiff: computes added, removed, completed, reopened, modified, and unchanged diffs", () => {
  const parentTasks = [
    { id: 1, title: "Keep unchanged", done: false, description: "desc", profile: "personal", tags: [] },
    { id: 2, title: "Will be completed", done: false, description: "", profile: "work", tags: [] },
    { id: 3, title: "Will be deleted", done: false, description: "", profile: "personal", tags: [] },
    { id: 4, title: "Original title", done: false, description: "", profile: "personal", tags: [] },
    { id: 5, title: "Was done", done: true, description: "", profile: "work", tags: [] }
  ];

  const snapshotTasks = [
    { id: 1, title: "Keep unchanged", done: false, description: "desc", profile: "personal", tags: [] },
    { id: 2, title: "Will be completed", done: true, description: "", profile: "work", tags: [] },
    { id: 4, title: "Edited title", done: false, description: "", profile: "personal", tags: [] },
    { id: 5, title: "Was done", done: false, description: "", profile: "work", tags: [] },
    { id: 6, title: "Brand new task", done: false, description: "", profile: "personal", tags: [] }
  ];

  const liveStoreTasks = [
    { id: 1, title: "Keep unchanged", done: false },
    { id: 2, title: "Will be completed", done: true },
    { id: 4, title: "Edited title", done: false }
    // Note: id 3, 5, 6 are missing from live store
  ];

  const diff = computeSnapshotDiff(snapshotTasks, parentTasks, liveStoreTasks);

  assert.equal(diff.hasChanges, true);
  assert.equal(diff.summary.added, 1);
  assert.equal(diff.summary.removed, 1);
  assert.equal(diff.summary.completed, 1);
  assert.equal(diff.summary.reopened, 1);
  assert.equal(diff.summary.modified, 1);
  assert.equal(diff.summary.unchanged, 1);

  // Assert tasks are sorted by changed status first
  const added = diff.tasks.find((t: any) => t.id === 6);
  assert.ok(added);
  assert.equal(added.diffStatus, "added");
  assert.equal(added.isMissing, true);

  const removed = diff.tasks.find((t: any) => t.id === 3);
  assert.ok(removed);
  assert.equal(removed.diffStatus, "removed");
  assert.equal(removed.isMissing, true);

  const completed = diff.tasks.find((t: any) => t.id === 2);
  assert.ok(completed);
  assert.equal(completed.diffStatus, "completed");
  assert.equal(completed.isMissing, false);

  const reopened = diff.tasks.find((t: any) => t.id === 5);
  assert.ok(reopened);
  assert.equal(reopened.diffStatus, "reopened");
  assert.equal(reopened.isMissing, true);

  const modified = diff.tasks.find((t: any) => t.id === 4);
  assert.ok(modified);
  assert.equal(modified.diffStatus, "modified");
  assert.equal(modified.diffDetail, "title");
  assert.equal(modified.isMissing, false);

  const unchanged = diff.tasks.find((t: any) => t.id === 1);
  assert.ok(unchanged);
  assert.equal(unchanged.diffStatus, "unchanged");
  assert.equal(unchanged.isMissing, false);

  // Assert order: added, removed, completed, reopened, modified, unchanged
  const statuses = diff.tasks.map((t: any) => t.diffStatus);
  assert.deepEqual(statuses, ["added", "removed", "completed", "reopened", "modified", "unchanged"]);
});

test("computeSnapshotDiff: handles initial root commit (no parent)", () => {
  const snapshotTasks = [
    { id: 10, title: "Initial task", done: false }
  ];

  const diff = computeSnapshotDiff(snapshotTasks, [], []);
  assert.equal(diff.summary.added, 1);
  assert.equal(diff.summary.removed, 0);
  assert.equal(diff.tasks.length, 1);
  assert.equal(diff.tasks[0].diffStatus, "added");
  assert.equal(diff.tasks[0].isMissing, true);
});

test("diagnoseSnapshotError: identifies signing and key lock failures without false positives", () => {
  const sshAskpassErr = "error: ssh_askpass: exec(/usr/lib/ssh/ssh-askpass): No such file or directory\nLoad key: incorrect passphrase supplied to decrypt private key";
  const diag1 = diagnoseSnapshotError(sshAskpassErr, 1);
  assert.ok(diag1.includes("Commit signing failed because the private key is locked"));

  const gpgErr = "gpg: signing failed: Inappropriate ioctl for device\nfatal: failed to write commit object";
  const diag2 = diagnoseSnapshotError(gpgErr, 128);
  assert.ok(diag2.includes("Commit signing failed"));

  const lockErr = "fatal: Unable to create '/path/.git/index.lock': File exists.";
  const diag3 = diagnoseSnapshotError(lockErr, 1);
  assert.ok(diag3.includes("Git index locked"));

  const genericErr = "fatal: pathspec 'todos.json' did not match any files";
  const diag4 = diagnoseSnapshotError(genericErr, 1);
  assert.equal(diag4, "Snapshot error: Pathspec 'todos.json' did not match any files");

  assert.equal(diagnoseSnapshotError("", 0), "");
  assert.equal(diagnoseSnapshotError("", 1), "Automatic snapshot failed (exit code 1)");
});

// (snapshot rollback & extractDeletedTasksFromBatch moved into GitSync git integration suite above)

test("computeSnapshotDiff: marks archived completed tasks as isArchived (not isMissing) while keeping deleted tasks recoverable", () => {
  const parentTasks = [
    { id: 1, title: "Still active", done: false, profile: "personal" },
    { id: 2, title: "Cleared to archive", done: true, profile: "personal" },
    { id: 3, title: "Actually deleted", done: false, profile: "personal" }
  ];
  const snapshotTasks = [
    { id: 1, title: "Still active", done: false, profile: "personal" }
  ];
  const liveTasks = [
    { id: 1, title: "Still active", done: false, profile: "personal" }
  ];
  const archivedTasks = [
    { id: 2, title: "Cleared to archive", completedAt: 5000 }
  ];

  const diff = computeSnapshotDiff(snapshotTasks, parentTasks, liveTasks, archivedTasks);
  const archivedEntry = diff.tasks.find((t: any) => t.id === 2);
  const deletedEntry = diff.tasks.find((t: any) => t.id === 3);

  assert.ok(archivedEntry);
  assert.equal(archivedEntry.isArchived, true);
  assert.equal(archivedEntry.isMissing, false);
  assert.equal(archivedEntry.diffDetail, "archived");

  assert.ok(deletedEntry);
  assert.equal(deletedEntry.isArchived, false);
  assert.equal(deletedEntry.isMissing, true);
  assert.equal(deletedEntry.diffDetail, "deleted");
});

test("filterSnapshots: matches snapshots by historically deleted task content when deletedTasks is supplied", () => {
  const deletedTasks = [
    {
      id: 901,
      title: "Fix herdr workspace detection",
      description: "nvim inside herdr",
      profile: "ardoise",
      tags: ["backup"],
      deletedInHash: "ddeeff6677889900",
      deletedInShortHash: "ddeeff6"
    }
  ];

  // Querying by deleted task content matches snapshot ddeeff6 even though commit message doesn't mention it
  const matches = filterSnapshots(FIXTURE_SNAPSHOTS, "herdr backup", deletedTasks);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].shortHash, "ddeeff6");

  // Multi-token mismatch returns 0
  assert.equal(filterSnapshots(FIXTURE_SNAPSHOTS, "herdr nonexistent", deletedTasks).length, 0);
});



test("sliceUtf8Bytes & parseGitCatFileBatch: handles missing entries and multi-byte characters accurately", () => {
  const sample = "é🚀󰅙abc";
  const sliced = sliceUtf8Bytes(sample, 0, 2 + 4 + 4); // é (2) + 🚀 (4) + 󰅙 (4)
  assert.equal(sliced.text, "é🚀󰅙");
  assert.equal(sample.slice(sliced.nextIdx), "abc");

  const blob1 = '{"todos":[{"id":1,"title":"󰅙 ok"}]}';
  const byteLen = Buffer.byteLength(blob1, "utf8");
  const rawBatch = `abc1234 blob ${byteLen}\n${blob1}\ndef5678:todos.json missing\n`;
  const parsed = parseGitCatFileBatch(rawBatch);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0], blob1);
  assert.equal(parsed[1], null);
});

test("computeSnapshotDiff: detects dueDate and reminders[] modifications with accurate diffDetail", () => {
  const parentTasks = [
    { id: 1, title: "Due task", done: false, profile: "work", dueDate: "2026-10-10T23:59:00.000Z", reminders: [] },
    { id: 2, title: "Rem task", done: false, profile: "work", dueDate: null, reminders: [{ id: "r1", time: "2026-10-10T09:00:00.000Z" }] },
    { id: 3, title: "Same task", done: false, profile: "work", dueDate: null, reminders: [] }
  ];
  const snapshotTasks = [
    { id: 1, title: "Due task", done: false, profile: "work", dueDate: "2026-10-12T23:59:00.000Z", reminders: [] },
    { id: 2, title: "Rem task", done: false, profile: "work", dueDate: null, reminders: [{ id: "r1", time: "2026-10-10T09:00:00.000Z" }, { id: "r2", time: "2026-10-11T09:00:00.000Z" }] },
    { id: 3, title: "Same task", done: false, profile: "work", dueDate: null, reminders: [] }
  ];

  const diff = computeSnapshotDiff(snapshotTasks, parentTasks, snapshotTasks, []);
  assert.equal(diff.summary.modified, 2);
  assert.equal(diff.summary.unchanged, 1);
  assert.equal(diff.hasChanges, true);

  const dueEntry = diff.tasks.find((t: any) => t.id === 1);
  const remEntry = diff.tasks.find((t: any) => t.id === 2);
  const sameEntry = diff.tasks.find((t: any) => t.id === 3);

  assert.equal(dueEntry.diffStatus, "modified");
  assert.equal(dueEntry.diffDetail, "due");
  assert.equal(remEntry.diffStatus, "modified");
  assert.equal(remEntry.diffDetail, "reminder");
  assert.equal(sameEntry.diffStatus, "unchanged");
});

test("describeStoreChange: infers privacy-safe semantic action names for external writes and returns null on no-op", () => {
  const base = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "ardoise"],
    profileIcons: {},
    lastSeenVersion: "1.2.0",
    todos: [
      {
        id: 1,
        title: "Secret existing title",
        description: "Private notes",
        profile: "ardoise",
        done: false,
        tags: [],
        dueDate: null,
        reminders: [{ id: "r1", time: "2026-12-28T09:00:00.000Z", notified: false }],
        reminder: "2026-12-28T09:00:00.000Z",
        notified: false,
        location: null,
        repo: null,
        subtasks: []
      }
    ]
  };

  // No-op: identical store returns null
  assert.equal(describeStoreChange(base, JSON.parse(JSON.stringify(base))), null);

  // Single task added (e.g. via QuickAdd) — must never leak title or description
  const addedOne = JSON.parse(JSON.stringify(base));
  addedOne.todos.push({
    id: 2,
    title: "Super secret password reset",
    description: "Confidential details",
    profile: "ardoise",
    done: false,
    tags: [],
    dueDate: null,
    reminders: [],
    reminder: null,
    notified: false,
    location: { repo: "Tablerase/omarchy-ardoise" },
    repo: "Tablerase/omarchy-ardoise",
    subtasks: []
  });
  const addMsg = describeStoreChange(base, addedOne);
  assert.equal(addMsg, "Add #ardoise task");
  assert.ok(!addMsg!.includes("password") && !addMsg!.includes("Confidential"));

  // Multiple tasks added
  const addedTwo = JSON.parse(JSON.stringify(addedOne));
  addedTwo.todos.push({ id: 3, title: "Another task", profile: "work", done: false });
  assert.equal(describeStoreChange(base, addedTwo), "Add 2 tasks");

  // Single task completed / reopened / deleted / updated
  const completed = JSON.parse(JSON.stringify(base));
  completed.todos[0].done = true;
  assert.equal(describeStoreChange(base, completed), "Complete #ardoise task");
  assert.equal(describeStoreChange(completed, base), "Reopen #ardoise task");

  const deleted = JSON.parse(JSON.stringify(base));
  deleted.todos = [];
  assert.equal(describeStoreChange(base, deleted), "Delete #ardoise task");

  const edited = JSON.parse(JSON.stringify(base));
  edited.todos[0].title = "Edited confidential title";
  const editMsg = describeStoreChange(base, edited);
  assert.equal(editMsg, "Update #ardoise task");
  assert.ok(!editMsg!.includes("confidential"));

  // Mixed edits (add + complete)
  const mixed = JSON.parse(JSON.stringify(addedOne));
  mixed.todos[0].done = true;
  assert.equal(describeStoreChange(base, mixed), "Update tasks");

  // Service.qml marking reminder notified only
  const notified = JSON.parse(JSON.stringify(base));
  notified.todos[0].notified = true;
  notified.todos[0].reminders[0].notified = true;
  assert.equal(describeStoreChange(base, notified), "Mark reminder notified");

  // Profile icon set / reset (e.g. QuickAdd updateProfileIcon)
  const iconSet = JSON.parse(JSON.stringify(base));
  iconSet.profileIcons = { ardoise: "󰄲" };
  assert.equal(describeStoreChange(base, iconSet), "Set icon for #ardoise");
  assert.equal(describeStoreChange(iconSet, base), "Reset icon for #ardoise");

  // Profile add / remove / active switch / release seen
  const profAdded = JSON.parse(JSON.stringify(base));
  profAdded.profiles.push("mobile");
  assert.equal(describeStoreChange(base, profAdded), "Add profile: mobile");
  assert.equal(describeStoreChange(profAdded, base), "Remove profile: mobile");

  const switched = JSON.parse(JSON.stringify(base));
  switched.activeProfile = "ardoise";
  assert.equal(describeStoreChange(base, switched), "Switch profile: ardoise");

  const seenRel = JSON.parse(JSON.stringify(base));
  seenRel.lastSeenVersion = "1.3.0";
  assert.equal(describeStoreChange(base, seenRel), "Acknowledge release highlights");
});

test("sync safety: uncommitted QuickAdd task in working tree is auto-committed and pushed instead of falsely reporting up to date", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-dirty-sync-"));
  const localDir = path.join(tmpRoot, "local");
  const remoteDir = path.join(tmpRoot, "remote.git");

  try {
    fs.mkdirSync(localDir, { recursive: true });
    await gitAsync(["init", "--bare", "-b", "main", remoteDir]);
    await gitAsync(["init", "-b", "main", localDir]);
    await gitAsync(["-C", localDir, "config", "user.name", "TestUser"]);
    await gitAsync(["-C", localDir, "config", "user.email", "test@example.com"]);
    await gitAsync(["-C", localDir, "config", "commit.gpgsign", "false"]);

    // 4 committed tasks initially synced with remote
    const store4 = {
      version: 1,
      activeProfile: "ardoise",
      profiles: ["personal", "ardoise"],
      todos: [
        { id: 1, title: "Task 1", done: false, profile: "ardoise", createdAt: 1001 },
        { id: 2, title: "Task 2", done: false, profile: "ardoise", createdAt: 1002 },
        { id: 3, title: "Task 3", done: false, profile: "ardoise", createdAt: 1003 },
        { id: 4, title: "Task 4", done: false, profile: "ardoise", createdAt: 1004 }
      ]
    };
    fs.writeFileSync(path.join(localDir, "todos.json"), JSON.stringify(store4, null, 2) + "\n", "utf8");
    fs.writeFileSync(path.join(localDir, "todos-archive.json"), JSON.stringify({ version: 1, archived: [], deleted: [] }) + "\n", "utf8");
    await gitAsync(["-C", localDir, "add", "-A"]);
    await gitAsync(["-C", localDir, "commit", "-m", "[omarchy] Initial 4 tasks (4 pending)"]);
    await gitAsync(["-C", localDir, "remote", "add", "origin", remoteDir]);

    assert.equal((await runSyncShellProcess(localDir)).stdout, "INITIALIZED_AND_PUSHED");

    // Simulate a 5th task written directly to todos.json without committing (QuickAdd / external edit)
    const store5 = TodoStore.addTodo(store4, "Git panel -> sync panel", "", "ardoise");
    fs.writeFileSync(path.join(localDir, "todos.json"), JSON.stringify(store5, null, 2) + "\n", "utf8");

    // Verify dirty before sync
    const dirtyBefore = await gitAsync(["-C", localDir, "status", "--porcelain"]);
    assert.ok(dirtyBefore.stdout.includes("todos.json"), "Working tree should be dirty before sync");

    // Sync must commit the 5th task AND push it to remote!
    const syncRes = await runSyncShellProcess(
      localDir,
      buildCommitMessage("omarchy", "Add #ardoise task", 5)
    );
    assert.equal(syncRes.status, 0, `Dirty sync must succeed: ${syncRes.stdout}`);
    assert.equal(syncRes.stdout, "UP_TO_DATE");

    // Working tree must now be clean
    const statusAfter = await gitAsync(["-C", localDir, "status", "--porcelain"]);
    assert.equal(statusAfter.stdout.trim(), "", "Working tree must be clean after sync");

    // Remote must contain all 5 tasks
    const remoteShow = await gitAsync(["--git-dir", remoteDir, "show", "main:todos.json"]);
    assert.equal(remoteShow.status, 0);
    const remoteStore = JSON.parse(remoteShow.stdout);
    assert.equal(remoteStore.todos.length, 5, "Remote must receive the uncommitted 5th task");
    assert.ok(remoteStore.todos.some((t: any) => t.title === "Git panel -> sync panel"));

    const latestMsg = (await gitAsync(["-C", localDir, "log", "-n", "1", "--pretty=%s"])).stdout.trim();
    assert.equal(latestMsg, "[omarchy] Add #ardoise task (5 pending)");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("rollback safety: uncommitted working-tree edits are snapshotted before checking out an older commit", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ardoise-dirty-rollback-"));
  try {
    await gitAsync(["init", "-b", "main", tmpRoot]);
    await gitAsync(["-C", tmpRoot, "config", "user.name", "TestUser"]);
    await gitAsync(["-C", tmpRoot, "config", "user.email", "test@example.com"]);
    await gitAsync(["-C", tmpRoot, "config", "commit.gpgsign", "false"]);

    const store1 = {
      version: 1,
      activeProfile: "personal",
      profiles: ["personal"],
      todos: [{ id: 1, title: "Old task", done: false, profile: "personal", createdAt: 1000 }]
    };
    fs.writeFileSync(path.join(tmpRoot, "todos.json"), JSON.stringify(store1, null, 2) + "\n", "utf8");
    fs.writeFileSync(path.join(tmpRoot, "todos-archive.json"), JSON.stringify({ version: 1, archived: [], deleted: [] }) + "\n", "utf8");
    await gitAsync(["-C", tmpRoot, "add", "-A"]);
    await gitAsync(["-C", tmpRoot, "commit", "-m", "[omarchy] Initial (1 pending)"]);
    const hash1 = (await gitAsync(["-C", tmpRoot, "rev-parse", "HEAD"])).stdout.trim();

    // Write an uncommitted 2nd task to todos.json
    const store2 = TodoStore.addTodo(store1, "Uncommitted QuickAdd task", "", "personal");
    fs.writeFileSync(path.join(tmpRoot, "todos.json"), JSON.stringify(store2, null, 2) + "\n", "utf8");

    const rollbackCmd =
      'cd "$1" && ' +
      'git add todos.json todos-archive.json 2>/dev/null || true; ' +
      'if ! git diff --cached --quiet 2>/dev/null; then ' +
      '  printf \'%s\\n\' "$4" | git commit -F - || exit 1; ' +
      'fi && ' +
      'git checkout "$2" -- todos.json && ' +
      'if git cat-file -e "$2:todos-archive.json" 2>/dev/null; then ' +
      '  git checkout "$2" -- todos-archive.json && git add todos.json todos-archive.json; ' +
      'else ' +
      '  git add todos.json; ' +
      'fi && ' +
      'if ! git diff --cached --quiet; then ' +
      '  printf \'[%s] Restored snapshot %s\\n\' "$3" "${2:0:7}" | git commit -F -; ' +
      'fi';
    const res = await spawnAsync(
      "bash",
      ["-c", rollbackCmd, "_", tmpRoot, hash1, "omarchy", buildCommitMessage("omarchy", "Snapshot before rollback", 2)],
      { timeout: 15000 }
    );
    assert.equal(res.status, 0, `Rollback failed: ${res.stderr}`);

    // Current working tree is rolled back to hash1 (1 task)
    const after = JSON.parse(fs.readFileSync(path.join(tmpRoot, "todos.json"), "utf8"));
    assert.equal(after.todos.length, 1);
    assert.equal(after.todos[0].title, "Old task");

    // Previous commit (HEAD^) preserved the uncommitted 2nd task!
    const prevCommitMsg = (await gitAsync(["-C", tmpRoot, "log", "-n", "1", "--skip=1", "--pretty=%s"])).stdout.trim();
    assert.equal(prevCommitMsg, "[omarchy] Snapshot before rollback (2 pending)");
    const prevTodos = JSON.parse((await gitAsync(["-C", tmpRoot, "show", "HEAD^:todos.json"])).stdout);
    assert.equal(prevTodos.todos.length, 2);
    assert.ok(prevTodos.todos.some((t: any) => t.title === "Uncommitted QuickAdd task"));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});





