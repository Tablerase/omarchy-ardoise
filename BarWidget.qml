import QtQuick
import Quickshell
import Quickshell.Hyprland
import Quickshell.Io
import qs.Commons
import qs.Ui
import "TodoStore.js" as TodoStore
import "./GitSync.js" as GitSync
import "./ui" as Ui

BarWidget {
  id: root
  moduleName: "tablerase.ardoise"

  property var store: TodoStore.defaultStore()
  readonly property var todos: store.todos || []
  readonly property int pendingCount: TodoStore.getPendingCount(store, "all")
  // Glyph, color and badge number all come from this one resolution, so the
  // mark and its count can never describe different states. `pendingCount`
  // above stays the *total* and is used by the tooltip and the `count` IPC.
  readonly property var ladderState: TodoStore.getArdoiseIconState(store)
  readonly property string activeProfile: store.activeProfile || "personal"
  readonly property var profiles: store.profiles || ["personal", "work"]

  readonly property string pluginDirPath: (function() {
    var url = Qt.resolvedUrl(".").toString()
    var p = url.replace(/^file:\/\//, "").replace(/\/$/, "")
    return p && p !== "." ? p : (Quickshell.env("HOME") + "/.config/omarchy/plugins/tablerase.ardoise")
  })()
  readonly property string dataDirPath: (function() {
    var custom = Quickshell.env("ARDOISE_DATA_DIR")
    if (custom && custom.length > 0) return custom
    var home = Quickshell.env("HOME")
    if (home && home.length > 0) return home + "/.config/omarchy/tablerase.ardoise"
    return pluginDirPath + "/data"
  })()
  readonly property string todoFilePath: dataDirPath + "/todos.json"
  readonly property string archiveFilePath: dataDirPath + "/todos-archive.json"
  readonly property string bindingsFilePath: dataDirPath + "/bindings.lua"
  readonly property string defaultBindingsTemplatePath: Qt.resolvedUrl("tools/default-bindings.lua").toString().replace(/^file:\/\//, "")
  readonly property string checkRemotePrivacyPath: Qt.resolvedUrl("tools/check-remote-privacy.sh").toString().replace(/^file:\/\//, "")

  property string deviceName: Quickshell.env("HOSTNAME") || "omarchy"
  property string lastCommitAction: "Update tasks"
  property var gitSnapshots: []
  property string lastGitLog: "[]"
  property string remoteUrl: ""
  property string gitSyncStatus: "idle" // "idle" | "syncing" | "success" | "error"
  property string gitSyncMessage: ""
  property bool isBackgroundSync: false
  property string lastSyncOutput: ""
  property string gitSnapshotWarning: ""
  property string lastCommitError: ""
  property string recoveringHash: ""
  property string rollingBackHash: ""
  property string inspectingHash: ""
  property bool isInspectingSnapshot: false
  property string _activeInspectHash: ""
  property string _pendingInspectHash: ""
  property var _pendingSnapshotTasks: []
  property var _pendingParentTasks: []
  property bool _snapExited: false
  property bool _snapStreamDone: false
  property int _snapExitCode: 0
  property bool _parentExited: false
  property bool _parentStreamDone: false
  property int _parentExitCode: 0
  property var inspectedSnapshotTasks: []
  property var inspectedSnapshotDiff: null
  property string lastArchiveText: ""
  property var gitDeletedTasks: []
  property string gitRecoverFeedback: ""
  signal gitRecoverCompleted(int count, string message, bool success)
  signal gitRollbackCompleted(string hash, string message, bool success)

  // Durable archive-operation state. Restore/purge read both files fresh from
  // disk (never the possibly-stale lastArchiveText), write the active store
  // before touching the archive, and confirm each write landed.
  property bool _storeLoaded: false
  property bool _storeLoadedOk: false
  property bool _archiveLoaded: false
  property bool _archiveOpInFlight: false
  property bool _gitRepoInitialized: false
  property bool _startupSnapshotChecked: false
  property bool _commitPending: false
  property bool _pendingSyncAfterCommit: false
  property bool _pendingSyncSilent: false
  property var _pendingSyncTarget: null
  property bool _gitLogPending: false
  property double _suppressExternalCommitUntil: 0
  property var _recentWrittenTodoJsons: []
  readonly property bool _isCommitRunning: commitProcess.running
  readonly property bool hasPendingCommit: autoCommitTimer.running || root._commitPending || commitProcess.running
  property var _readCb: null
  property var _writeCb: null

  function getArchiveText() {
    return root.lastArchiveText || archiveFile.text() || "{\"version\":1,\"archived\":[],\"deleted\":[]}"
  }

  function getAllDeletedTasks() {
    var trash = TodoStore.getDeletedTasks(root.getArchiveText())
    var gitOnly = Array.isArray(root.gitDeletedTasks) ? root.gitDeletedTasks : []
    if (gitOnly.length === 0) return trash
    var seen = Object.create(null)
    var combined = []
    for (var i = 0; i < trash.length; i++) {
      if (trash[i] && trash[i].id !== undefined) {
        seen[String(trash[i].id)] = true
        combined.push(trash[i])
      }
    }
    for (var j = 0; j < gitOnly.length; j++) {
      var gt = gitOnly[j]
      if (gt && gt.id !== undefined && !seen[String(gt.id)]) {
        seen[String(gt.id)] = true
        combined.push(gt)
      }
    }
    return combined
  }

  // Reads a file from disk, bypassing FileView's cached text. Authoritative.
  function readFile(path, cb) {
    var p = String(path || "")
    if (!p.startsWith(root.dataDirPath)) {
      console.warn("[Ardoise] Blocked read outside data directory scope:", p)
      if (cb) cb("")
      return
    }
    root._readCb = cb
    readProc.readPath = p
    readProc.running = true
  }

  function _completeWrite(ok) {
    var cb = root._writeCb
    root._writeCb = null
    writeTimeout.stop()
    if (cb) cb(ok)
  }

  function writeFileAndConfirm(fileView, json, cb) {
    root._writeCb = cb
    fileView.setText(json)
    writeTimeout.restart()
  }

  function _storeHasId(id, cb) {
    root.readFile(root.todoFilePath, function(raw) {
      var s = TodoStore.normalize(raw)
      for (var i = 0; i < s.todos.length; i++) {
        if (String(s.todos[i].id) === String(id)) { cb(true); return }
      }
      cb(false)
    })
  }

  function _archiveHasId(id, cb) {
    root.readFile(root.archiveFilePath, function(raw) {
      var arc = TodoStore.normalizeArchive(raw)
      for (var i = 0; i < arc.archived.length; i++) {
        if (String(arc.archived[i].id) === String(id)) { cb(true); return }
      }
      cb(false)
    })
  }

  function _deletedHasId(id, cb) {
    root.readFile(root.archiveFilePath, function(raw) {
      var arc = TodoStore.normalizeArchive(raw)
      var list = Array.isArray(arc.deleted) ? arc.deleted : []
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].id) === String(id)) { cb(true); return }
      }
      cb(false)
    })
  }

  // Writes the archive and confirms the id is gone, retrying a bounded number
  // of times to absorb any lost write.
  function _writeArchiveUntilGone(id, archiveJson, actionName, attempts, checkDeleted) {
    root.writeFileAndConfirm(archiveFile, archiveJson, function(ok) {
      var checker = checkDeleted ? root._deletedHasId : root._archiveHasId
      checker(id, function(still) {
        if (still && attempts > 0) {
          root._writeArchiveUntilGone(id, archiveJson, actionName, attempts - 1, checkDeleted)
          return
        }
        root.lastArchiveText = archiveJson
        root.primaryWidget().lastCommitAction = actionName || "Update archive"
        root.flushPendingCommit(false)
        root._archiveOpInFlight = false
      })
    })
  }

  // Self-heal duplicates left by a crash between the two restore writes: any
  // archived id that is also active is dropped from the archive.
  function maybeReconcileArchive() {
    if (!root._storeLoaded || !root._archiveLoaded) return
    var res = TodoStore.reconcileArchive(root.store, root.getArchiveText())
    if (res.removedCount > 0) {
      var json = JSON.stringify(res.updatedArchive, null, 2) + "\n"
      root.lastArchiveText = json
      archiveFile.setText(json)
      root.triggerAutoCommit("Reconcile archive (" + res.removedCount + " duplicate" + (res.removedCount === 1 ? "" : "s") + ")")
    }
  }

  function _recordSelfTodoWrite(json) {
    var primary = root.primaryWidget()
    var list = Array.isArray(primary._recentWrittenTodoJsons) ? primary._recentWrittenTodoJsons.slice() : []
    list.push(json)
    if (list.length > 5) list = list.slice(list.length - 5)
    primary._recentWrittenTodoJsons = list
  }

  function _stopAutoCommitTimer() {
    autoCommitTimer.stop()
  }

  function maybeFlushStartupSnapshot() {
    if (!root.isPrimaryWidget()) return
    if (root._startupSnapshotChecked) return
    if (!root._gitRepoInitialized || !root._storeLoadedOk || !root._archiveLoaded) return
    root._startupSnapshotChecked = true
    if (!autoCommitTimer.running && !commitProcess.running) {
      commitProcess.running = true
    }
  }

  function loadTodos(raw) {
    root.store = TodoStore.normalize(raw)
  }

  function triggerAutoCommit(actionName) {
    var primary = root.primaryWidget()
    if (primary !== root) {
      primary.triggerAutoCommit(actionName)
      return
    }
    root.lastCommitAction = actionName || "Update tasks"
    autoCommitTimer.restart()
  }

  function flushPendingCommit(refreshWhenNotReady) {
    var primary = root.primaryWidget()
    if (primary !== root) {
      primary.flushPendingCommit(refreshWhenNotReady)
      return
    }
    autoCommitTimer.stop()
    if (!root._gitRepoInitialized) {
      if (refreshWhenNotReady !== false) root.refreshGitHistory(true)
      return
    }
    if (commitProcess.running) {
      root._commitPending = true
      return
    }
    commitProcess.running = true
  }

  function saveStore(newStore, actionName) {
    var json = JSON.stringify(newStore, null, 2) + "\n"
    root._recordSelfTodoWrite(json)
    root.store = newStore
    todoFile.setText(json)
    root.triggerAutoCommit(actionName)
  }

  function addTodo(title, description, profile, reminder) {
    var prof = (profile && String(profile).trim()) ? "#" + String(profile).trim() + " " : ""
    saveStore(TodoStore.addTodo(root.store, title, description, profile, reminder), "Add " + prof + "task")
  }

  function toggleTodo(id) {
    var task = TodoStore.getTaskById(root.store, id)
    var prof = (task && task.profile && String(task.profile).trim()) ? "#" + String(task.profile).trim() + " " : ""
    var verb = (task && task.done) ? "Reopen " : "Complete "
    saveStore(TodoStore.toggleTodo(root.store, id), verb + prof + "task")
  }

  function removeTodo(id) {
    var task = TodoStore.getTaskById(root.store, id)
    var prof = (task && task.profile && String(task.profile).trim()) ? "#" + String(task.profile).trim() + " " : ""
    var result = TodoStore.softDeleteTodo(root.store, root.getArchiveText(), id)
    if (!result.deleted) return
    // Crash-safe order: persist the Trash copy to todos-archive.json BEFORE
    // removing the task from todos.json. On crash between writes,
    // reconcileArchive drops the duplicate on reload with zero data loss.
    var archiveJson = JSON.stringify(result.updatedArchive, null, 2) + "\n"
    root.lastArchiveText = archiveJson
    archiveFile.setText(archiveJson)
    saveStore(result.updatedStore, "Delete " + prof + "task")
  }

  function updateTodo(id, fields) {
    var task = TodoStore.getTaskById(root.store, id)
    var prof = (task && task.profile && String(task.profile).trim()) ? "#" + String(task.profile).trim() + " " : ""
    var act = "Update " + prof + "task"
    if (fields && fields.reminder !== undefined) {
      act = fields.reminder ? ("Set reminder in " + prof + "task").trim() : ("Clear reminder in " + prof + "task").trim()
    } else if (fields && fields.profile) {
      act = "Move task to #" + fields.profile
    } else if (fields && fields.tags) {
      act = "Update tags on " + prof + "task"
    }
    saveStore(TodoStore.updateTodo(root.store, id, fields), act)
  }

  function clearCompleted(profile) {
    var currentText = root.getArchiveText()
    var result = TodoStore.archiveCompleted(root.store, profile, currentText)
    var prof = (profile && String(profile).trim() && String(profile).trim() !== "all") ? " #" + String(profile).trim() : ""
    var count = result.clearedCount || 0
    var act = "Clear " + count + " completed" + prof + " task" + (count === 1 ? "" : "s")
    saveStore(result.updatedStore, act)
    var json = JSON.stringify(result.updatedArchive, null, 2) + "\n"
    root.lastArchiveText = json
    archiveFile.setText(json)
  }

  // Moves one archived task back into the active store. Idempotent and
  // data-loss safe: both files are read fresh, the active store is written and
  // confirmed to contain the id BEFORE the archive entry is removed, and the
  // archive write is verified with bounded retries. If any step fails the
  // archive is left untouched, so the task can never vanish.
  function unarchiveTask(id) {
    if (root._archiveOpInFlight) return false
    root._archiveOpInFlight = true
    root.readFile(root.todoFilePath, function(storeRaw) {
      root.readFile(root.archiveFilePath, function(archiveRaw) {
        var result = TodoStore.unarchive(TodoStore.normalize(storeRaw), archiveRaw, id)
        if (!result.restored) {
          root._archiveOpInFlight = false
          return
        }
        var storeJson = JSON.stringify(result.updatedStore, null, 2) + "\n"
        var archiveJson = JSON.stringify(result.updatedArchive, null, 2) + "\n"
        root._recordSelfTodoWrite(storeJson)
        root.writeFileAndConfirm(todoFile, storeJson, function(ok) {
          if (!ok) {
            root._archiveOpInFlight = false
            return
          }
          root._storeHasId(id, function(present) {
            if (!present) {
              // The active write did not land: never remove the archive entry.
              root._archiveOpInFlight = false
              return
            }
            root.store = result.updatedStore
            root.lastArchiveText = archiveJson
            root._writeArchiveUntilGone(id, archiveJson, "Restore task from archive", 3)
          })
        })
      })
    })
    return true
  }

  // Permanently removes one task from the archive (hold-to-confirm in the
  // archive browser). Irreversible except through git history.
  function purgeArchivedTask(id) {
    if (root._archiveOpInFlight) return false
    root._archiveOpInFlight = true
    root.readFile(root.archiveFilePath, function(archiveRaw) {
      var result = TodoStore.purgeArchived(archiveRaw, id)
      if (!result.purged) {
        root._archiveOpInFlight = false
        return
      }
      var archiveJson = JSON.stringify(result.updatedArchive, null, 2) + "\n"
      root.lastArchiveText = archiveJson
      root._writeArchiveUntilGone(id, archiveJson, "Delete archived task permanently", 3)
    })
    return true
  }

  // Moves one soft-deleted task from Trash back into the active store with the
  // same crash-safe write verification as unarchiveTask (or falls back to
  // gitDeletedTasks for pre-trash git history items).
  function restoreDeletedTask(id) {
    if (root._archiveOpInFlight) return false
    root._archiveOpInFlight = true
    root.readFile(root.todoFilePath, function(storeRaw) {
      root.readFile(root.archiveFilePath, function(archiveRaw) {
        var result = TodoStore.restoreDeleted(TodoStore.normalize(storeRaw), archiveRaw, id)
        if (!result.restored) {
          root._archiveOpInFlight = false
          // Fallback: check historical git-deleted tasks cache
          var gitList = Array.isArray(root.gitDeletedTasks) ? root.gitDeletedTasks : []
          for (var gi = 0; gi < gitList.length; gi++) {
            if (gitList[gi] && String(gitList[gi].id) === String(id)) {
              root.recoverSingleTask(gitList[gi])
              return
            }
          }
          return
        }
        var storeJson = JSON.stringify(result.updatedStore, null, 2) + "\n"
        var archiveJson = JSON.stringify(result.updatedArchive, null, 2) + "\n"
        root._recordSelfTodoWrite(storeJson)
        root.writeFileAndConfirm(todoFile, storeJson, function(ok) {
          if (!ok) {
            root._archiveOpInFlight = false
            return
          }
          root._storeHasId(id, function(present) {
            if (!present) {
              // The active write did not land: never remove the trash entry.
              root._archiveOpInFlight = false
              return
            }
            root.store = result.updatedStore
            root.lastArchiveText = archiveJson
            root._writeArchiveUntilGone(id, archiveJson, "Restore deleted task", 3, true)
          })
        })
      })
    })
    return true
  }

  // Permanently removes one task from Trash (`deleted[]`). Irreversible except
  // through git history.
  function purgeDeletedTask(id) {
    if (root._archiveOpInFlight) return false
    root._archiveOpInFlight = true
    root.readFile(root.archiveFilePath, function(archiveRaw) {
      var result = TodoStore.purgeDeleted(archiveRaw, id)
      if (!result.purged) {
        root._archiveOpInFlight = false
        return
      }
      var archiveJson = JSON.stringify(result.updatedArchive, null, 2) + "\n"
      root.lastArchiveText = archiveJson
      root._writeArchiveUntilGone(id, archiveJson, "Delete trashed task permanently", 3, true)
    })
    return true
  }

  function setActiveProfile(profile) {
    var s = TodoStore.cloneStore(root.store)
    s.activeProfile = TodoStore.cleanProfileName(profile)
    saveStore(s, "Switch profile: " + s.activeProfile)
  }

  function addProfile(name) {
    saveStore(TodoStore.addProfile(root.store, name), "Add profile: " + name)
  }

  function removeProfile(name) {
    saveStore(TodoStore.removeProfile(root.store, name), "Remove profile: " + name)
  }

  function setProfileIcon(profile, icon) {
    var p = TodoStore.cleanProfileName(profile)
    var updated = TodoStore.setProfileIcon(root.store, p, icon)
    saveStore(updated, (icon ? "Set icon for #" + p : "Reset icon for #" + p))
  }

  function seedTutorial() {
    var updated = TodoStore.seedTutorialTasks(root.store)
    saveStore(updated, "Seed onboarding tutorial tasks")
    return "ok"
  }

  function markReleaseSeen() {
    var updated = TodoStore.markReleaseSeen(root.store)
    saveStore(updated, "Acknowledge release highlights")
    return "ok"
  }

  function resetReleaseHighlights() {
    var updated = TodoStore.resetReleaseHighlights(root.store)
    saveStore(updated, "Reset release highlights")
    return "ok"
  }

  function getTooltip() {
    var lines = []

    // 1. Navigation and controls first
    lines.push("󰍽 [L] Panel   󰍽 [R] Quick Add   󰍽 [M] Edit")

    // Empty state
    if (root.pendingCount === 0) {
      lines.push("──────────────────────────────────────────")
      lines.push("󰄲 Inbox zero! All tasks completed.")
      return lines.join("\n")
    }

    lines.push("──────────────────────────────────────────")

    // 2. Completion Progress & Counts
    var completedCount = 0
    if (root.store && Array.isArray(root.store.todos)) {
      for (var i = 0; i < root.store.todos.length; i++) {
        if (root.store.todos[i].done) completedCount++
      }
    }
    var allTasks = root.pendingCount + completedCount
    var pct = allTasks > 0 ? Math.round((completedCount / allTasks) * 100) : 0
    var meter = TodoStore.makeProgressBar(completedCount, allTasks, 8)
    lines.push("󰄲 " + root.pendingCount + " pending   󰁯 " + completedCount + " done   " + meter + " " + pct + "%")

    // 3. Urgency & Deadlines (if any reminders)
    var urg = TodoStore.getTaskUrgencyBreakdown(root.store)
    var urgItems = []
    if (urg.overdue > 0) {
      urgItems.push("󰀦 " + urg.overdue + " overdue" + (urg.earliestOverdueDiff ? " (" + urg.earliestOverdueDiff + ")" : ""))
    }
    if (urg.dueToday > 0) {
      urgItems.push("󰥔 " + urg.dueToday + " due today" + (urg.nextDueDiff ? " (" + urg.nextDueDiff + ")" : ""))
    } else if (urg.upcoming > 0 && urg.nextDueDiff) {
      urgItems.push("󰥔 next " + urg.nextDueDiff)
    }

    if (urgItems.length > 0) {
      lines.push(urgItems.join("   "))
    }

    // 4. Profiles with Glyphs
    lines.push("──────────────────────────────────────────")
    var sortedProfs = TodoStore.getSortedProfiles(root.store, true, "")
    var profItems = []
    for (var j = 0; j < sortedProfs.length; j++) {
      var p = sortedProfs[j]
      var c = TodoStore.getPendingCount(root.store, p)
      if (c > 0) {
        var glyph = TodoStore.getProfileGlyph(p, root.store)
        profItems.push(glyph + " " + c + " " + p)
      }
    }

    if (profItems.length > 0) {
      if (profItems.length <= 3) {
        lines.push(profItems.join("   "))
      } else {
        var top3 = profItems.slice(0, 3).join("   ")
        var extra = profItems.length - 3
        lines.push(top3 + "   (+" + extra + " more)")
      }
    }

    return lines.join("\n")
  }

  // ---- Panel lifecycle contract for Omarchy Quattro shell
  readonly property bool opened: panelLoader.item ? panelLoader.item.opened === true : false
  readonly property bool popoutSwitchClosing: panelLoader.item ? panelLoader.item.popoutSwitchClosing === true : false

  function open() {
    if (panelLoader.item) panelLoader.item.open()
  }

  function close() {
    if (panelLoader.item) panelLoader.item.close()
  }

  function toggle() {
    if (panelLoader.item) panelLoader.item.toggle()
  }

  function closeForPopoutSwitch() {
    if (panelLoader.item) panelLoader.item.closeForPopoutSwitch()
  }

  function injectPanel() {
    var target = panelLoader.item
    if (!target) return
    if ("bar" in target) target.bar = root.bar
    if ("anchorItem" in target) target.anchorItem = button
    if ("hostWidget" in target) target.hostWidget = root
    if ("barWidget" in target) target.barWidget = root
  }

  readonly property string initialStoreJson: JSON.stringify(TodoStore.createInitialStore(), null, 2)

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  onBarChanged: injectPanel()

  // Ensure data folder, todos.json, and todos-archive.json exist, and git repo is initialized
  Process {
    id: initFileProc
    command: [
      "bash", "-c",
      'mkdir -p "$1" && chmod 700 "$1" 2>/dev/null || true; ' +
      "if [ ! -f \"$2\" ]; then cat << 'EOF' > \"$2\"\n" + root.initialStoreJson + "\nEOF\nfi\n" +
      'chmod 600 "$2" 2>/dev/null || true; ' +
      '[ -f "$3" ] || echo \'{"version":1,"archived":[],"deleted":[]}\' > "$3"; ' +
      'chmod 600 "$3" 2>/dev/null || true; ' +
      'if [ ! -f "$4" ] && [ -f "$5" ]; then cp "$5" "$4" 2>/dev/null || true; fi; ' +
      'if [ ! -f "$1/.gitignore" ]; then printf \'bindings.lua\\n*.tmp\\n\' > "$1/.gitignore"; fi; ' +
      'cd "$1" && ' +
      'git config gc.auto 100 2>/dev/null || true; ' +
      'if [ ! -d ".git" ]; then ' +
      '  git init -b main; ' +
      '  git config user.name "$6"; ' +
      '  git config user.email "$7@$6"; ' +
      '  git config gc.auto 100; ' +
      '  git add todos.json todos-archive.json .gitignore 2>/dev/null || git add todos.json todos-archive.json; ' +
      '  printf \'[%s] Initial task repository\\n\' "$6" | git commit -F -; ' +
      'fi',
      "_",
      root.dataDirPath,
      root.todoFilePath,
      root.archiveFilePath,
      root.bindingsFilePath,
      root.defaultBindingsTemplatePath,
      root.deviceName,
      Quickshell.env("USER") || "user"
    ]
    onExited: {
      root._gitRepoInitialized = true
      todoFile.reload()
      archiveFile.reload()
      root.refreshGitHistory()
      root.maybeFlushStartupSnapshot()
    }
  }

  Component.onCompleted: initFileProc.running = true

  Timer {
    id: autoCommitTimer
    interval: 3000
    repeat: false
    onTriggered: {
      if (commitProcess.running) {
        root._commitPending = true
      } else {
        commitProcess.running = true
      }
    }
  }

  Process {
    id: commitProcess
    command: [
      "bash", "-c",
      'cd "$1" && git add todos.json todos-archive.json && if ! git diff --cached --quiet; then printf \'%s\\n\' "$2" | git commit -F - && git gc --auto --quiet; fi',
      "_",
      root.dataDirPath,
      GitSync.buildCommitMessage(root.deviceName, root.lastCommitAction, root.pendingCount)
    ]
    stderr: StdioCollector {
      id: commitStderr
      waitForEnd: true
    }
    onExited: function(code) {
      if (code !== 0) {
        var err = commitStderr ? commitStderr.text.trim() : ""
        root.lastCommitError = err
        root.gitSnapshotWarning = GitSync.diagnoseSnapshotError(err, code)
        console.warn("[Ardoise] Commit failed with code", code, err)
      } else {
        root.lastCommitError = ""
        root.gitSnapshotWarning = ""
      }
      if (root._commitPending) {
        root._commitPending = false
        commitProcess.running = true
        return
      }
      var widgets = root.allWidgets()
      for (var wi = 0; wi < widgets.length; wi++) {
        if (widgets[wi] && typeof widgets[wi].refreshGitHistory === "function") {
          widgets[wi].refreshGitHistory()
        }
      }
      if (root._pendingSyncAfterCommit) {
        var pendingSilent = root._pendingSyncSilent
        var syncTarget = root._pendingSyncTarget || root
        root._pendingSyncAfterCommit = false
        root._pendingSyncSilent = false
        root._pendingSyncTarget = null
        syncTarget.syncWithRemote(pendingSilent)
      }
    }
  }

  function disableLocalSigning() {
    disableSigningProc.running = true
  }

  Process {
    id: disableSigningProc
    command: ["git", "-C", root.dataDirPath, "config", "commit.gpgsign", "false"]
    onExited: function(code) {
      if (code === 0) {
        root.gitSnapshotWarning = ""
        root.triggerAutoCommit("Retry after disabling signing")
      }
    }
  }

  property int gitLogLimit: 30
  property bool gitLogHasMore: true

  Process {
    id: gitLogProc
    command: ["git", "-C", root.dataDirPath, "log", "-n", String(root.gitLogLimit), "--pretty=format:%H|%an|%ae|%at|%s"]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var parsed = GitSync.parseGitLog(text)
        root.gitSnapshots = parsed
        root.lastGitLog = JSON.stringify(parsed)
        root.gitLogHasMore = (parsed.length >= root.gitLogLimit)
      }
    }
    onExited: {
      if (root._gitLogPending) {
        root._gitLogPending = false
        gitLogProc.running = true
      }
    }
  }

  Process {
    id: gitRemoteProc
    command: ["git", "-C", root.dataDirPath, "remote", "get-url", "origin"]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        root.remoteUrl = text.trim()
      }
    }
  }

  Process {
    id: gitDeletedScanProc
    command: [
      "bash", "-c",
      'cd "$1" 2>/dev/null || exit 0; ' +
      'git rev-parse --is-inside-work-tree >/dev/null 2>&1 || exit 0; ' +
      'git rev-list -n 120 --format="%H|%at|%s" HEAD -- todos.json 2>/dev/null | grep -v "^commit "; ' +
      'printf "===ARDOISE_BLOBS===\\n"; ' +
      'git rev-list -n 120 HEAD -- todos.json 2>/dev/null | while IFS= read -r h; do [ -n "$h" ] && printf "%s:todos.json\\n" "$h"; done | git cat-file --batch 2>/dev/null',
      "_",
      root.dataDirPath
    ]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var live = (root.store && Array.isArray(root.store.todos)) ? root.store.todos : []
        var arcText = root.getArchiveText()
        var archived = TodoStore.getArchivedTasks(arcText)
        var trashed = TodoStore.getDeletedTasks(arcText)
        root.gitDeletedTasks = GitSync.extractDeletedTasksFromBatch(text, live, archived, trashed)
      }
    }
  }

  function scanGitDeletedHistory() {
    if (!gitDeletedScanProc.running) {
      gitDeletedScanProc.running = true
    }
  }

  Process {
    id: recoverProc
    command: [
      "bash", "-c",
      'cd "$1" && git show "$2":todos.json 2>/dev/null; echo "---ARDOISE_SPLIT---"; git show "$2"^:todos.json 2>/dev/null',
      "_",
      root.dataDirPath,
      root.recoveringHash
    ]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        try {
          var parts = text.split("---ARDOISE_SPLIT---")
          var commitStore = null
          var parentStore = null
          try { commitStore = JSON.parse(parts[0]) } catch (_) {}
          try { parentStore = JSON.parse(parts[1]) } catch (_) {}

          var candidateTasks = []
          var seenIds = Object.create(null)

          if (commitStore && Array.isArray(commitStore.todos)) {
            for (var i = 0; i < commitStore.todos.length; i++) {
              var t = commitStore.todos[i]
              if (t && t.id !== undefined && !seenIds[String(t.id)]) {
                seenIds[String(t.id)] = true
                candidateTasks.push(t)
              }
            }
          }

          if (parentStore && Array.isArray(parentStore.todos)) {
            for (var j = 0; j < parentStore.todos.length; j++) {
              var pt = parentStore.todos[j]
              if (pt && pt.id !== undefined && !seenIds[String(pt.id)]) {
                seenIds[String(pt.id)] = true
                candidateTasks.push(pt)
              }
            }
          }

          var missing = TodoStore.filterMissingTasks(root.store, { todos: candidateTasks }, root.getArchiveText())
          if (missing.length > 0) {
            var updated = TodoStore.cloneStore(root.store)
            var nowMs = Date.now()
            for (var k = 0; k < missing.length; k++) {
              var rec = TodoStore.cloneTask(missing[k])
              if (rec) {
                rec.done = false
                rec.updatedAt = nowMs
                if (rec.profile && rec.profile !== "all" && updated.profiles.indexOf(rec.profile) === -1) {
                  updated.profiles.push(rec.profile)
                }
                updated.todos.push(rec)
              }
            }
            updated.todos.sort(TodoStore.compareTasks)
            var count = missing.length
            var msg = "Recovered " + count + " deleted task" + (count === 1 ? "" : "s")
            root.saveStore(updated, msg + " from " + root.recoveringHash.substring(0, 7))
            var recArc = TodoStore.reconcileArchive(updated, root.getArchiveText())
            if (recArc.removedCount > 0) {
              var recArcJson = JSON.stringify(recArc.updatedArchive, null, 2) + "\n"
              root.lastArchiveText = recArcJson
              archiveFile.setText(recArcJson)
            }
            root.gitRecoverFeedback = msg
            root.gitRecoverCompleted(count, msg, true)
            root.refreshGitHistory()
            root.reinspectCurrentSnapshot()
          } else {
            var noTasksMsg = "No deleted tasks to recover"
            root.gitRecoverFeedback = noTasksMsg
            root.gitRecoverCompleted(0, noTasksMsg, false)
          }
        } catch (_e) {
          var errMsg = "Failed to recover tasks"
          root.gitRecoverFeedback = errMsg
          root.gitRecoverCompleted(0, errMsg, false)
        }
      }
    }
  }

  function _startInspectForHash(h) {
    root._activeInspectHash = h
    root._pendingSnapshotTasks = []
    root._pendingParentTasks = []
    root._snapExited = false
    root._snapStreamDone = false
    root._snapExitCode = 0
    root._parentExited = false
    root._parentStreamDone = false
    root._parentExitCode = 0
    root.isInspectingSnapshot = true
    inspectSnapshotProc.running = true
  }

  function _launchNextQueuedInspect() {
    var nextHash = root._pendingInspectHash
    root._pendingInspectHash = ""
    if (nextHash && nextHash === root.inspectingHash) {
      root._activeInspectHash = nextHash
      root.isInspectingSnapshot = true
      Qt.callLater(function() {
        if (root._activeInspectHash === root.inspectingHash && !inspectSnapshotProc.running && !inspectParentSnapshotProc.running) {
          root._startInspectForHash(root._activeInspectHash)
        }
      })
      return true
    }
    return false
  }

  function _maybeFinishSnapStep() {
    if (!root._snapExited || !root._snapStreamDone) return
    if (root._pendingInspectHash || root._activeInspectHash !== root.inspectingHash) {
      if (!root._launchNextQueuedInspect()) {
        root.isInspectingSnapshot = false
      }
      return
    }
    if (root._snapExitCode === 0 && root.inspectingHash) {
      root._pendingParentTasks = []
      root._parentExited = false
      root._parentStreamDone = false
      root._parentExitCode = 0
      inspectParentSnapshotProc.running = true
    } else {
      root.inspectedSnapshotTasks = []
      root.inspectedSnapshotDiff = null
      root.isInspectingSnapshot = false
    }
  }

  function _maybeFinishParentStep() {
    if (!root._parentExited || !root._parentStreamDone) return
    if (root._pendingInspectHash || root._activeInspectHash !== root.inspectingHash) {
      if (!root._launchNextQueuedInspect()) {
        root.isInspectingSnapshot = false
      }
      return
    }
    var snapTasks = Array.isArray(root._pendingSnapshotTasks) ? root._pendingSnapshotTasks : []
    var parentTasks = (root._parentExitCode === 0 && Array.isArray(root._pendingParentTasks)) ? root._pendingParentTasks : []
    root.inspectedSnapshotTasks = snapTasks
    root.inspectedSnapshotDiff = GitSync.computeSnapshotDiff(
      snapTasks,
      parentTasks,
      (root.store && Array.isArray(root.store.todos)) ? root.store.todos : [],
      TodoStore.getArchivedTasks(root.getArchiveText())
    )
    root.isInspectingSnapshot = false
  }

  Process {
    id: inspectSnapshotProc
    command: ["git", "-C", root.dataDirPath, "show", root._activeInspectHash + ":todos.json"]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        if (root._activeInspectHash === root.inspectingHash) {
          try {
            var parsed = JSON.parse(text)
            root._pendingSnapshotTasks = (parsed && Array.isArray(parsed.todos)) ? parsed.todos : []
          } catch (_) {
            root._pendingSnapshotTasks = []
          }
        }
        root._snapStreamDone = true
        root._maybeFinishSnapStep()
      }
    }
    onExited: function(code) {
      root._snapExitCode = code
      root._snapExited = true
      root._maybeFinishSnapStep()
    }
  }

  Process {
    id: inspectParentSnapshotProc
    command: ["git", "-C", root.dataDirPath, "show", root._activeInspectHash + "^:todos.json"]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        if (root._activeInspectHash === root.inspectingHash) {
          try {
            var parsed = JSON.parse(text)
            root._pendingParentTasks = (parsed && Array.isArray(parsed.todos)) ? parsed.todos : []
          } catch (_) {
            root._pendingParentTasks = []
          }
        }
        root._parentStreamDone = true
        root._maybeFinishParentStep()
      }
    }
    onExited: function(code) {
      root._parentExitCode = code
      root._parentExited = true
      root._maybeFinishParentStep()
    }
  }

  Process {
    id: rollbackProc
    command: [
      "bash", "-c",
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
      'fi',
      "_",
      root.dataDirPath,
      root.rollingBackHash,
      root.deviceName,
      GitSync.buildCommitMessage(root.deviceName, "Snapshot before rollback", root.pendingCount)
    ]
    stderr: StdioCollector {
      id: rollbackStderr
      waitForEnd: true
    }
    onExited: function(code) {
      var h = root.rollingBackHash
      root.rollingBackHash = ""
      root.primaryWidget()._suppressExternalCommitUntil = Date.now() + 1500
      todoFile.reload()
      archiveFile.reload()
      if (code === 0) {
        root.refreshGitHistory()
        root.reinspectCurrentSnapshot()
        var rollbackMsg = "Rolled back to " + h.substring(0, 7)
        root.gitRollbackCompleted(h, rollbackMsg, true)
      } else {
        var err = rollbackStderr ? rollbackStderr.text.trim() : ""
        var errMsg = err ? GitSync.diagnoseSnapshotError(err, code) : ("Rollback failed (code " + code + ")")
        root.gitRollbackCompleted(h, errMsg, false)
      }
    }
  }

  Process {
    id: syncProcess
    command: [
      "bash", "-c",
      'cd "$1" && ' +
      'git add todos.json todos-archive.json 2>/dev/null || true; ' +
      'if ! git diff --cached --quiet 2>/dev/null; then ' +
      '  COMMIT_OUT=$(printf \'%s\\n\' "$3" | git commit -F - 2>&1); ' +
      '  if [ $? -ne 0 ]; then ' +
      '    echo "$COMMIT_OUT"; ' +
      '    exit 5; ' +
      '  fi; ' +
      'fi; ' +
      'if git remote get-url origin >/dev/null 2>&1; then ' +
      '  if [ -x "$2" ] && ! "$2" "$1" origin 2>&1; then ' +
      '    echo "DESTINATION_NOT_PRIVATE"; ' +
      '    exit 4; ' +
      '  fi; ' +
      '  FETCH_OUT=$(git fetch origin main 2>&1); ' +
      '  FETCH_CODE=$?; ' +
      '  if [ $FETCH_CODE -ne 0 ]; then ' +
      '    if echo "$FETCH_OUT" | grep -qE "couldn\'t find remote ref"; then ' +
      '      PUSH_INIT_OUT=$(git push -u origin main 2>&1); ' +
      '      if [ $? -eq 0 ]; then ' +
      '        echo "INITIALIZED_AND_PUSHED"; ' +
      '      else ' +
      '        echo "$PUSH_INIT_OUT"; ' +
      '        exit 2; ' +
      '      fi; ' +
      '    else ' +
      '      echo "$FETCH_OUT"; ' +
      '      exit 1; ' +
      '    fi; ' +
      '  else ' +
      '    LOCAL_HEAD=$(git rev-parse HEAD); ' +
      '    REMOTE_HEAD=$(git rev-parse origin/main 2>/dev/null || echo "$LOCAL_HEAD"); ' +
      '    if [ "$LOCAL_HEAD" != "$REMOTE_HEAD" ] && git merge-base --is-ancestor origin/main HEAD 2>/dev/null; then ' +
      '      PUSH_OUT=$(git push origin main 2>&1); ' +
      '      if [ $? -eq 0 ]; then ' +
      '        echo "UP_TO_DATE"; ' +
      '      else ' +
      '        echo "$PUSH_OUT"; ' +
      '        exit 3; ' +
      '      fi; ' +
      '    elif [ "$LOCAL_HEAD" != "$REMOTE_HEAD" ]; then ' +
      '      echo "NEEDS_MERGE"; ' +
      '    else ' +
      '      echo "UP_TO_DATE"; ' +
      '    fi; ' +
      '  fi; ' +
      'else ' +
      '  echo "NO_REMOTE"; ' +
      'fi',
      "_",
      root.dataDirPath,
      root.checkRemotePrivacyPath,
      GitSync.buildCommitMessage(root.deviceName, root.lastCommitAction, root.pendingCount)
    ]
    stdout: StdioCollector {
      id: syncStdout
      waitForEnd: true
      onStreamFinished: {
        var out = text.trim()
        root.lastSyncOutput = out
        if (out.indexOf("DESTINATION_NOT_PRIVATE") !== -1) {
          root.gitSyncStatus = "error"
          root.gitSyncMessage = "Push blocked: Remote repository is public. Personal tasks must only be stored in private repositories."
        } else if (out.indexOf("NEEDS_MERGE") !== -1) {
          root.gitSnapshotWarning = ""
          mergeRemoteChangesProc.running = true
        } else if (out.indexOf("INITIALIZED_AND_PUSHED") !== -1) {
          root.gitSnapshotWarning = ""
          root.gitSyncStatus = "success"
          root.gitSyncMessage = "Initialized remote & pushed tasks"
          root.refreshGitHistory()
        } else if (out.indexOf("UP_TO_DATE") !== -1 || out.indexOf("Everything up-to-date") !== -1) {
          root.gitSnapshotWarning = ""
          root.gitSyncStatus = "success"
          root.gitSyncMessage = "Up to date"
          root.refreshGitHistory()
        } else if (out.indexOf("NO_REMOTE") !== -1) {
          root.gitSnapshotWarning = ""
          root.gitSyncStatus = "idle"
          root.gitSyncMessage = "No remote configured"
          root.refreshGitHistory()
        }
      }
    }
    onExited: function(code) {
      if (code === 5) {
        var rawOut = root.lastSyncOutput || (syncStdout ? syncStdout.text.trim() : "")
        var snapErr = GitSync.diagnoseSnapshotError(rawOut, code)
        root.gitSnapshotWarning = snapErr
        root.gitSyncStatus = "error"
        root.gitSyncMessage = snapErr || GitSync.diagnoseGitSyncError(rawOut, code)
      } else if (code !== 0) {
        var errOut = root.lastSyncOutput || (syncStdout ? syncStdout.text.trim() : "")
        root.gitSyncStatus = "error"
        root.gitSyncMessage = GitSync.diagnoseGitSyncError(errOut, code)
      }
    }
  }

  Process {
    id: mergeRemoteChangesProc
    command: [
      "bash", "-c",
      'cd "$1" && REMOTE_TODOS=$(git show origin/main:todos.json 2>/dev/null || echo "") && REMOTE_ARCHIVE=$(git show origin/main:todos-archive.json 2>/dev/null || echo "") && printf \'%s\\n---SPLIT---\\n%s\' "$REMOTE_TODOS" "$REMOTE_ARCHIVE"',
      "_",
      root.dataDirPath
    ]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        try {
          var parts = text.split("\n---SPLIT---\n")
          if (parts.length >= 2) {
            var remoteTodos = parts[0].trim()
            var remoteArchive = parts[1].trim()
            if (remoteTodos) {
              var mergedArch = TodoStore.mergeArchives(root.getArchiveText(), remoteArchive)
              var mergedStore = TodoStore.mergeStores(root.store, remoteTodos, mergedArch)
              mergedArch = TodoStore.reconcileArchive(mergedStore, mergedArch).updatedArchive
              root.store = mergedStore
              var mergedStoreJson = JSON.stringify(mergedStore, null, 2) + "\n"
              root._recordSelfTodoWrite(mergedStoreJson)
              todoFile.setText(mergedStoreJson)
              var json = JSON.stringify(mergedArch, null, 2) + "\n"
              root.lastArchiveText = json
              archiveFile.setText(json)
              Quickshell.execDetached([
                "bash", "-c",
                'cd "$1" && if [ -x "$3" ] && ! "$3" "$1" origin >/dev/null 2>&1; then exit 4; fi; git merge --no-commit -s ours origin/main 2>/dev/null || true; git add todos.json todos-archive.json && printf \'[%s] Auto-merge remote changes\\n\' "$2" | git commit -F - && git push origin main',
                "_",
                root.dataDirPath,
                root.deviceName,
                root.checkRemotePrivacyPath
              ])
              root.gitSyncStatus = "success"
              root.gitSyncMessage = "Merged & synced with remote"
              root.refreshGitHistory()
            }
          }
        } catch (_e) {
          root.gitSyncStatus = "error"
          root.gitSyncMessage = "Merge failed"
        }
      }
    }
  }

  function refreshGitHistory(resetLimit) {
    if (resetLimit !== false) {
      root.gitLogLimit = 30
    }
    if (gitLogProc.running) {
      root._gitLogPending = true
    } else {
      gitLogProc.running = true
    }
    gitRemoteProc.running = true
    root.scanGitDeletedHistory()
  }

  function loadMoreGitHistory() {
    if (!gitLogProc.running && root.gitLogHasMore) {
      root.gitLogLimit += 30
      gitLogProc.running = true
    }
  }

  function setRemoteUrl(urlStr) {
    var u = (urlStr || "").trim()
    if (!u) {
      Quickshell.execDetached(["git", "-C", root.dataDirPath, "remote", "remove", "origin"])
      root.remoteUrl = ""
      root.gitSyncStatus = "idle"
      root.gitSyncMessage = "No remote configured"
      return "removed"
    }
    if (!GitSync.isValidRemoteUrl(u)) {
      return "invalid_url"
    }
    Quickshell.execDetached([
      "bash", "-c",
      'git -C "$1" remote remove origin 2>/dev/null || true; git -C "$1" remote add origin "$2"',
      "_",
      root.dataDirPath,
      u
    ])
    root.remoteUrl = u
    root.gitSyncStatus = "idle"
    root.gitSyncMessage = "Remote configured"
    return "ok"
  }

  function rollbackToCommit(hashStr) {
    if (!hashStr) return
    var h = String(hashStr).trim()
    if (!/^[0-9a-fA-F]{4,40}$/.test(h)) return
    if (rollbackProc.running) return
    root.primaryWidget()._stopAutoCommitTimer()
    root.rollingBackHash = h
    rollbackProc.running = true
  }

  function recoverFromCommit(hashStr) {
    if (!hashStr) return
    var h = String(hashStr).trim()
    if (!/^[0-9a-fA-F]{4,40}$/.test(h)) return
    root.recoveringHash = h
    recoverProc.running = true
  }

  function recoverSingleTask(task) {
    if (!task || task.id === undefined) {
      root.gitRecoverCompleted(0, "Invalid task", false)
      return false
    }
    if (root.store && TodoStore.getTaskById(root.store, task.id)) {
      root.gitRecoverCompleted(0, "Task already present in store", false)
      return false
    }
    var updated = TodoStore.cloneStore(root.store)
    var recovered = TodoStore.cloneTask(task)
    if (!recovered) {
      root.gitRecoverCompleted(0, "Could not restore task", false)
      return false
    }
    recovered.done = false
    recovered.updatedAt = Math.max(Date.now(), (Number(task.deletedAt) || 0) + 1)
    if (recovered.profile && recovered.profile !== "all" && updated.profiles.indexOf(recovered.profile) === -1) {
      updated.profiles.push(recovered.profile)
    }
    updated.todos.push(recovered)
    updated.todos.sort(TodoStore.compareTasks)
    var titlePreview = String(task.title || "").substring(0, 25)
    var msg = "Recovered: " + titlePreview
    root.saveStore(updated, "Recover task: " + titlePreview)
    var recArc = TodoStore.reconcileArchive(updated, root.getArchiveText())
    if (recArc.removedCount > 0) {
      var recArcJson = JSON.stringify(recArc.updatedArchive, null, 2) + "\n"
      root.lastArchiveText = recArcJson
      archiveFile.setText(recArcJson)
    }
    // Immediately prune from cached gitDeletedTasks so UI reflects recovery synchronously
    if (Array.isArray(root.gitDeletedTasks) && root.gitDeletedTasks.length > 0) {
      var nextGitDel = []
      for (var gd = 0; gd < root.gitDeletedTasks.length; gd++) {
        if (root.gitDeletedTasks[gd] && String(root.gitDeletedTasks[gd].id) !== String(task.id)) {
          nextGitDel.push(root.gitDeletedTasks[gd])
        }
      }
      root.gitDeletedTasks = nextGitDel
    }
    root.gitRecoverFeedback = msg
    root.gitRecoverCompleted(1, msg, true)
    root.refreshGitHistory()
    root.reinspectCurrentSnapshot()
    return true
  }

  function reinspectCurrentSnapshot() {
    if (!root.inspectingHash) return
    var h = root.inspectingHash
    root.isInspectingSnapshot = true
    if (inspectSnapshotProc.running || inspectParentSnapshotProc.running) {
      root._pendingInspectHash = h
      return
    }
    root._pendingInspectHash = ""
    root._startInspectForHash(h)
  }

  function inspectSnapshot(hashStr) {
    if (!hashStr) {
      root.inspectingHash = ""
      root._pendingInspectHash = ""
      root._activeInspectHash = ""
      root.isInspectingSnapshot = false
      root.inspectedSnapshotTasks = []
      root.inspectedSnapshotDiff = null
      return
    }
    var h = String(hashStr).trim()
    if (!/^[0-9a-fA-F]{4,40}$/.test(h)) {
      root.inspectingHash = ""
      root._pendingInspectHash = ""
      root._activeInspectHash = ""
      root.isInspectingSnapshot = false
      root.inspectedSnapshotTasks = []
      root.inspectedSnapshotDiff = null
      return
    }
    var hashChanged = (root.inspectingHash !== h)
    root.inspectingHash = h
    if (hashChanged) {
      root.inspectedSnapshotTasks = []
      root.inspectedSnapshotDiff = null
    }
    root.isInspectingSnapshot = true
    if (inspectSnapshotProc.running || inspectParentSnapshotProc.running) {
      root._pendingInspectHash = h
      return
    }
    root._pendingInspectHash = ""
    root._startInspectForHash(h)
  }

  function syncWithRemote(silent) {
    var primary = root.primaryWidget()
    primary._stopAutoCommitTimer()
    root.isBackgroundSync = Boolean(silent)
    root.gitSyncStatus = "syncing"
    root.gitSyncMessage = "Syncing..."
    if (primary._isCommitRunning) {
      primary._pendingSyncTarget = root
      primary._pendingSyncAfterCommit = true
      primary._pendingSyncSilent = Boolean(silent)
      return
    }
    if (syncProcess.running) return
    if (primary !== root && primary.lastCommitAction) {
      root.lastCommitAction = primary.lastCommitAction
    }
    root.lastSyncOutput = ""
    syncProcess.running = true
  }

  Process {
    id: setupGitRemoteProc
    property string targetRepoName: "ardoise-tasks"
    command: [
      "bash",
      Qt.resolvedUrl("tools/setup-git-remote.sh").toString().replace(/^file:\/\//, ""),
      targetRepoName,
      root.dataDirPath
    ]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        try {
          var res = JSON.parse(text)
          if (res && res.success) {
            root.remoteUrl = res.remoteUrl || ""
            root.gitSyncStatus = "success"
            root.gitSyncMessage = res.message || "Synced with GitHub"
            root.refreshGitHistory()
          } else {
            root.gitSyncStatus = "error"
            root.gitSyncMessage = (res && res.message) ? res.message : "GitHub setup failed"
          }
        } catch (_e) {
          root.gitSyncStatus = "error"
          root.gitSyncMessage = "Unexpected response from setup script"
        }
      }
    }
    onExited: function(code) {
      if (code !== 0 && root.gitSyncStatus === "syncing") {
        root.gitSyncStatus = "error"
        root.gitSyncMessage = "GitHub setup failed (code " + code + ")"
      }
    }
  }

  function autoSetupGitRemote(repoName) {
    if (setupGitRemoteProc.running) return "already_running"
    var name = (repoName && String(repoName).trim()) ? String(repoName).trim() : "ardoise-tasks"
    if (!/^[a-zA-Z0-9_\-\.]+$/.test(name)) return "invalid_repo_name"
    root.isBackgroundSync = false
    root.gitSyncStatus = "syncing"
    root.gitSyncMessage = "Setting up GitHub repository..."
    setupGitRemoteProc.targetRepoName = name
    setupGitRemoteProc.running = true
    return "started"
  }


  FileView {
    id: todoFile
    path: root.todoFilePath
    watchChanges: true
    atomicWrites: true
    printErrors: false
    onLoaded: {
      var raw = text()
      var wasLoadedOk = root._storeLoadedOk
      var prevStore = wasLoadedOk ? root.store : null
      root.loadTodos(raw)
      root._storeLoaded = true
      root._storeLoadedOk = true
      root.maybeReconcileArchive()
      if (wasLoadedOk && root._gitRepoInitialized && root.isPrimaryWidget()) {
        var recent = Array.isArray(root._recentWrittenTodoJsons) ? root._recentWrittenTodoJsons : []
        var matchedIdx = recent.indexOf(raw)
        var isSelfWrite = (matchedIdx !== -1) || (Date.now() < root._suppressExternalCommitUntil)
        if (matchedIdx !== -1) {
          var nextRecent = recent.slice()
          nextRecent.splice(matchedIdx, 1)
          root._recentWrittenTodoJsons = nextRecent
        }
        if (!isSelfWrite) {
          var externalAction = GitSync.describeStoreChange(prevStore, root.store)
          if (externalAction) {
            root.triggerAutoCommit(externalAction)
          }
        }
      }
      root.maybeFlushStartupSnapshot()
    }
    onLoadFailed: {
      root.loadTodos("{}")
      root._storeLoaded = true
    }
    onSaved: root._completeWrite(true)
    onSaveFailed: root._completeWrite(false)
    onFileChanged: reload()
  }

  FileView {
    id: archiveFile
    path: root.archiveFilePath
    watchChanges: true
    atomicWrites: true
    printErrors: false
    onLoaded: {
      root.lastArchiveText = text()
      root._archiveLoaded = true
      root.maybeReconcileArchive()
      root.maybeFlushStartupSnapshot()
    }
    onLoadFailed: {
      root.lastArchiveText = "{\"version\":1,\"archived\":[],\"deleted\":[]}"
      root._archiveLoaded = true
      root.maybeFlushStartupSnapshot()
    }
    onSaved: root._completeWrite(true)
    onSaveFailed: root._completeWrite(false)
    onFileChanged: reload()
  }

  // Authoritative disk reads for archive operations. `cat` is used (rather
  // than FileView.text()) so a restore can never act on stale cached text.
  Process {
    id: readProc
    property string readPath: ""
    command: ["cat", readPath]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var cb = root._readCb
        root._readCb = null
        if (cb) cb(text)
      }
    }
  }

  // Bounds a write confirmation; if neither saved nor saveFailed arrives the
  // operation aborts without touching the archive.
  Timer {
    id: writeTimeout
    interval: 2500
    repeat: false
    onTriggered: root._completeWrite(false)
  }

  Loader {
    id: panelLoader
    active: true
    source: Qt.resolvedUrl("Panel.qml")
    visible: false
    onLoaded: {
      root.injectPanel()
      Qt.callLater(root.injectPanel)
    }
  }

  function widgetScreenName(w) {
    if (!w) return ""
    var win = null
    if (w.button && w.button.QsWindow) win = w.button.QsWindow.window
    if (!win && w.QsWindow) win = w.QsWindow.window
    if (!win && w.parent && w.parent.QsWindow) win = w.parent.QsWindow.window
    return (win && win.screen) ? String(win.screen.name || "") : ""
  }

  readonly property string screenName: root.widgetScreenName(root)

  function allWidgets() {
    var items = (root.bar && typeof root.bar.moduleWidgets === "function")
      ? root.bar.moduleWidgets(root.moduleName)
      : []
    return (items && items.length > 0) ? items : [root]
  }

  function primaryWidget() {
    var widgets = root.allWidgets()
    return (widgets && widgets.length > 0 && widgets[0]) ? widgets[0] : root
  }

  function isPrimaryWidget() {
    return root.primaryWidget() === root
  }

  function findTargetWidget() {
    var widgets = root.allWidgets()
    if (widgets.length <= 1) return widgets[0] || root

    // If any widget's panel is currently open, target that one so toggle/close acts on it
    for (var i = 0; i < widgets.length; i++) {
      if (widgets[i] && widgets[i].opened) return widgets[i]
    }

    // Otherwise find the widget on the currently focused monitor
    var focusedName = (typeof Hyprland !== "undefined" && Hyprland && Hyprland.focusedMonitor)
      ? String(Hyprland.focusedMonitor.name || "")
      : ""

    if (focusedName) {
      for (var j = 0; j < widgets.length; j++) {
        var w = widgets[j]
        if (w && root.widgetScreenName(w) === focusedName) return w
      }
    }

    return widgets[0] || root
  }

  IpcHandler {
    target: "tablerase.ardoise"

    // Route open/close/toggle to the BarWidget on the focused monitor via
    // root.bar.moduleWidgets() and Hyprland.focusedMonitor.
    function toggle(): string {
      var target = root.findTargetWidget()
      if (target && typeof target.toggle === "function") {
        target.toggle()
      } else {
        root.toggle()
      }
      return "ok"
    }
    function open(): string {
      var widgets = root.allWidgets()
      var target = root.findTargetWidget()
      // Close other open panels so only the focused monitor panel is shown
      for (var i = 0; i < widgets.length; i++) {
        if (widgets[i] && widgets[i] !== target && widgets[i].opened && typeof widgets[i].close === "function") {
          widgets[i].close()
        }
      }
      if (target && typeof target.open === "function") {
        target.open()
      } else {
        root.open()
      }
      return "ok"
    }
    function close(): string {
      var widgets = root.allWidgets()
      for (var i = 0; i < widgets.length; i++) {
        if (widgets[i] && widgets[i].opened && typeof widgets[i].close === "function") {
          widgets[i].close()
        }
      }
      root.close()
      return "ok"
    }
    function add(task: string): string { root.addTodo(task); return "ok" }
    function addDetailed(task: string, notes: string, reminder: string, dueDate: string): string {
      var t = String(task || "").trim()
      var d = String(notes || "")
      var r = reminder && String(reminder).trim() ? String(reminder).trim() : null
      var finalRem = r
      var computed = (r && TodoStore && typeof TodoStore.computePresetReminder === "function")
        ? TodoStore.computePresetReminder(r)
        : null
      if (computed) {
        finalRem = computed
      } else if (r && TodoStore && typeof TodoStore.parseCustomReminder === "function") {
        var custom = TodoStore.parseCustomReminder(r)
        if (custom && custom.iso) finalRem = custom.iso
      }
      var dueStr = (dueDate !== undefined && dueDate && String(dueDate).trim()) ? String(dueDate).trim() : null
      var finalDue = dueStr
      if (dueStr && TodoStore && typeof TodoStore.parseCustomDate === "function") {
        var parsedDue = TodoStore.parseCustomDate(dueStr)
        if (parsedDue && parsedDue.iso) finalDue = parsedDue.iso
      }
      if (finalDue) {
        root.saveStore(TodoStore.addTodo(root.store, t, d, null, finalRem, null, null, finalDue), "Add task")
      } else {
        root.addTodo(t, d, null, finalRem)
      }
      return "ok"
    }
    function setDueDate(idStr: string, dateStr: string): string {
      var id = Number(idStr)
      if (isNaN(id)) return "invalid_id"
      var d = String(dateStr || "").trim()
      var finalDue = d
      if (d.length > 0 && TodoStore && typeof TodoStore.parseCustomDate === "function") {
        var parsed = TodoStore.parseCustomDate(d)
        if (parsed && parsed.iso) finalDue = parsed.iso
      }
      root.updateTodo(id, { dueDate: finalDue.length > 0 ? finalDue : null })
      return "ok"
    }
    function clearDueDate(idStr: string): string {
      var id = Number(idStr)
      if (isNaN(id)) return "invalid_id"
      root.updateTodo(id, { dueDate: null })
      return "ok"
    }
    function addReminder(idStr: string, reminderStr: string): string {
      var id = Number(idStr)
      if (isNaN(id)) return "invalid_id"
      var r = String(reminderStr || "").trim()
      if (!r) return "invalid_reminder"
      var finalRem = r
      var computed = (TodoStore && typeof TodoStore.computePresetReminder === "function")
        ? TodoStore.computePresetReminder(r)
        : null
      if (computed) finalRem = computed
      else if (TodoStore && typeof TodoStore.parseCustomReminder === "function") {
        var parsed = TodoStore.parseCustomReminder(r)
        if (parsed && parsed.iso) finalRem = parsed.iso
      }
      root.saveStore(TodoStore.addReminder(root.store, id, finalRem), "Add reminder")
      return "ok"
    }
    function removeReminder(idStr: string, reminderIdOrIdx: string): string {
      var id = Number(idStr)
      if (isNaN(id)) return "invalid_id"
      root.saveStore(TodoStore.removeReminder(root.store, id, reminderIdOrIdx), "Remove reminder")
      return "ok"
    }
    function clearReminders(idStr: string): string {
      var id = Number(idStr)
      if (isNaN(id)) return "invalid_id"
      root.saveStore(TodoStore.clearReminders(root.store, id), "Clear reminders")
      return "ok"
    }
    function toggleTodo(idStr: string): string {
      var id = Number(idStr)
      if (!isNaN(id)) { root.toggleTodo(id); return "ok" }
      return "invalid_id"
    }
    function remove(idStr: string): string {
      var id = Number(idStr)
      if (!isNaN(id)) { root.removeTodo(id); return "ok" }
      return "invalid_id"
    }
    function update(idStr: string, fieldsJson: string): string {
      var id = Number(idStr)
      if (isNaN(id)) return "invalid_id"
      try {
        var fields = JSON.parse(fieldsJson)
        if (fields && fields.reminder && typeof fields.reminder === "string") {
          var remStr = fields.reminder.trim()
          var comp = (remStr.length > 0 && TodoStore && typeof TodoStore.computePresetReminder === "function")
            ? TodoStore.computePresetReminder(remStr)
            : null
          if (comp) {
            fields.reminder = comp
          } else if (remStr.length > 0 && TodoStore && typeof TodoStore.parseCustomReminder === "function") {
            var parsed = TodoStore.parseCustomReminder(remStr)
            if (parsed && parsed.iso) fields.reminder = parsed.iso
          }
        }
        if (fields && fields.dueDate && typeof fields.dueDate === "string") {
          var dueInput = fields.dueDate.trim()
          if (dueInput.length > 0 && TodoStore && typeof TodoStore.parseCustomDate === "function") {
            var parsedD = TodoStore.parseCustomDate(dueInput)
            if (parsedD && parsedD.iso) fields.dueDate = parsedD.iso
          }
        }
        root.updateTodo(id, fields)
        return "ok"
      } catch (e) {
        return "invalid_json"
      }
    }
    function clear(): string { root.clearCompleted(); return "ok" }
    function count(): string { return String(root.pendingCount) }
    function list(): string { return JSON.stringify(root.todos) }
    function get(idStr: string): string {
      var id = Number(idStr)
      if (isNaN(id)) return "invalid_id"
      var task = TodoStore.getTaskById(root.store, id)
      if (task) return JSON.stringify(task)
      var arcText = root.getArchiveText()
      var arc = TodoStore.getArchivedTasks(arcText)
      for (var i = 0; i < arc.length; i++) {
        if (arc[i] && String(arc[i].id) === String(id)) return JSON.stringify(arc[i])
      }
      var allDel = root.getAllDeletedTasks()
      for (var j = 0; j < allDel.length; j++) {
        if (allDel[j] && String(allDel[j].id) === String(id)) return JSON.stringify(allDel[j])
      }
      return "not_found"
    }
    function profiles(): string { return JSON.stringify(root.profiles) }
    function searchProfiles(queryStr: string): string {
      return JSON.stringify(TodoStore.searchProfiles(root.store, queryStr || ""))
    }
    function setProfile(profile: string): string { root.setActiveProfile(profile); return "ok" }
    function setProfileIcon(profile: string, icon: string): string {
      root.setProfileIcon(profile, icon)
      return "ok"
    }
    function getProfileIcons(): string {
      return JSON.stringify(TodoStore.getProfileIcons(root.store))
    }
    function archived(): string { return root.getArchiveText() }
    function archiveCount(): string { return String(TodoStore.getArchivedCount(root.getArchiveText())) }
    function unarchive(id: string): string { return root.unarchiveTask(id) ? "ok" : "busy" }
    function purgeArchived(id: string): string { return root.purgeArchivedTask(id) ? "ok" : "busy" }
    function deleted(): string { return JSON.stringify(TodoStore.getDeletedTasks(root.getArchiveText())) }
    function deletedCount(): string { return String(TodoStore.getDeletedCount(root.getArchiveText())) }
    function searchDeleted(queryStr: string): string {
      return JSON.stringify(TodoStore.filterDeletedTasks(root.getAllDeletedTasks(), queryStr || ""))
    }
    function restoreDeleted(id: string): string { return root.restoreDeletedTask(id) ? "ok" : "busy" }
    function purgeDeleted(id: string): string { return root.purgeDeletedTask(id) ? "ok" : "busy" }
    function gitHistory(): string { return root.lastGitLog || "[]" }
    function gitRollback(hashStr: string): string { root.rollbackToCommit(hashStr); return "ok" }
    function gitRecover(hashStr: string): string { root.recoverFromCommit(hashStr); return "ok" }
    function gitSync(): string { root.syncWithRemote(true); return "ok" }
    function gitSetRemote(urlStr: string): string { return root.setRemoteUrl(urlStr) }
    function gitGetRemote(): string { return root.remoteUrl }
    function gitSearch(queryStr: string): string {
      return JSON.stringify(GitSync.filterSnapshots(root.gitSnapshots, queryStr || "", root.gitDeletedTasks))
    }
    function gitSnapshotWarning(): string { return root.gitSnapshotWarning || "" }
    function gitDisableSigning(): string { root.disableLocalSigning(); return "ok" }
    function gitRefresh(): string { root.refreshGitHistory(); return "ok" }
    function autoSetupGitRemote(repoName: string): string { return root.autoSetupGitRemote(repoName) }
    function gitAutoSetup(repoName: string): string { return root.autoSetupGitRemote(repoName) }
    function seedTutorial(): string { return root.seedTutorial() }
    function whatsNew(): string { return JSON.stringify(TodoStore.RELEASE_HIGHLIGHTS) }
    function markReleaseSeen(): string { return root.markReleaseSeen() }
    function resetReleaseHighlights(): string { return root.resetReleaseHighlights() }
    function help(): string { return TodoStore.getIpcHelp() }
  }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    labelVisible: false
    hasVisualContent: true
    fixedWidth: root.vertical ? barSize : readout.implicitWidth + scaledHorizontalMargin * 2
    fixedHeight: root.vertical ? readout.implicitHeight + scaledVerticalPadding * 2 : barSize
    tooltipText: root.getTooltip()
    active: false

    onPressed: function(buttonCode) {
      if (buttonCode === Qt.LeftButton) {
        root.toggle()
      } else if (buttonCode === Qt.RightButton) {
        if (root.bar && root.bar.shell) {
          root.close()
          root.bar.shell.summon(root.moduleName, "{}")
        }
      } else if (buttonCode === Qt.MiddleButton) {
        if (root.bar) root.bar.run("omarchy-launch-editor " + root.todoFilePath)
      }
    }

    Row {
      id: readout
      anchors.centerIn: parent
      spacing: Style.space(6)

      Ui.ArdoiseIcon {
        id: ardoiseIcon
        anchors.verticalCenter: parent.verticalCenter
        store: root.store
        bar: root.bar
        iconSize: Style.bar.iconFont
      }

      // Rung-scoped: the number always answers "how many tasks are in the
      // state the glyph depicts", and takes the glyph's color role. Total
      // pending stays available in the tooltip.
      Text {
        id: countLabel
        anchors.verticalCenter: parent.verticalCenter
        visible: !root.vertical && root.ladderState.count > 0
        text: String(root.ladderState.count)
        font.family: button.fontFamily
        font.pixelSize: button.fontSize
        color: ardoiseIcon.ladderColor

        Behavior on color {
          ColorAnimation { duration: 150 }
        }
      }
    }
  }
}
