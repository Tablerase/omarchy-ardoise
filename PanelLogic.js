// @ts-check
// =============================================================================
// PanelLogic.js
//
// Logic and navigation state machine for Ardoise panel:
// - Navigation state transitions across sections and drawer sub-sections
// - 2D navigation and key event handling (handleMove, handleTab, handleActivate,
//   handleReturn, handleEscape, handleTextKey, handleDelete)
// - Formatter and command generators (cleanRepoName, buildEditorCommand, buildCodebaseCommand)
// - Keybindings catalog and search filter
// =============================================================================

/**
 * Checks whether a value is a JS Array or a Qt6/QV4 QVariantList sequence.
 * In Qt6's QV4 engine, QML `property var` arrays become `QV4::Sequence` objects
 * where `typeof seq === "object"` and `typeof seq.length === "number"`, but
 * `Array.isArray(seq)` returns `false`.
 * @param {any} val
 * @returns {boolean}
 */
function isList(val) {
  return Boolean(val && typeof val === "object" && typeof val.length === "number");
}

/**
 * Strips the owner/organization prefix from a git repository string for compact display.
 * Example: "Tablerase/omarchy-ardoise" -> "omarchy-ardoise"
 * @param {string|null|undefined} repo
 * @returns {string}
 */
function cleanRepoName(repo) {
  if (!repo) return "";
  var str = String(repo).trim();
  var idx = str.lastIndexOf("/");
  return (idx !== -1 && idx < str.length - 1) ? str.slice(idx + 1) : str;
}

/**
 * Builds the shell command string for launching the user's preferred editor
 * optionally jumping to a specific task line in todos.json.
 * @param {string} filePath
 * @param {number|string|null|undefined} [taskId]
 * @returns {string}
 */
function buildEditorCommand(filePath, taskId) {
  if (taskId) {
    var escapedPath = String(filePath).replace(/'/g, "'\\''");
    return "bash -c 'file=\"$1\"; tid=\"$2\"; line=$(grep -n \"\\\"id\\\": $tid\" \"$file\" 2>/dev/null | head -n1 | cut -d: -f1); ed_file=\"$HOME/.local/state/omarchy/defaults/editor\"; ed=\"\"; [ -f \"$ed_file\" ] && read -r ed < \"$ed_file\"; [ -z \"$ed\" ] && ed=\"nvim\"; if [ -n \"$line\" ]; then case \"${ed##*/}\" in hx|helix) exec omarchy-launch-editor \"$file:$line\" ;; code|codium|cursor) exec omarchy-launch-editor -g \"$file:$line\" ;; *) exec omarchy-launch-editor \"+$line\" \"$file\" ;; esac; else exec omarchy-launch-editor \"$file\"; fi' -- '" + escapedPath + "' '" + taskId + "'";
  }
  return 'omarchy-launch-editor "' + filePath + '"';
}

/**
 * Builds the shell command string for opening a local repository path in the editor.
 * @param {string} localPath
 * @param {string} [homeDir]
 * @returns {string}
 */
function buildCodebaseCommand(localPath, homeDir) {
  if (!localPath) return "";
  var p = String(localPath);
  if (p.startsWith("~")) {
    var h = homeDir || (typeof process !== "undefined" && process.env && process.env.HOME ? process.env.HOME : "");
    p = h + p.slice(1);
  }
  return 'omarchy-launch-editor "' + p + '"';
}

/**
 * Canonical default keybindings mapping actions to arrays of key tokens.
 * @type {Record<string, string[]>}
 */
var DEFAULT_BINDINGS = {
  next_task: ["j", "Down"],
  prev_task: ["k", "Up"],
  cycle_left: ["h", "Left"],
  cycle_right: ["l", "Right"],
  jump_top: ["g"],
  jump_bottom: ["G"],
  toggle_done: ["Space"],
  toggle_expand: ["Return"],
  delete_task: ["x"],
  copy_task: ["y"],
  edit_title: ["r", "F2"],
  open_codebase: ["o"],
  task_menu: ["K"],
  open_editor: ["e"],
  git_undo: ["u"],
  clear_completed: ["c"],
  open_archive: ["d"],
  focus_input: ["i", "a"],
  search: ["/"],
  quick_add: ["A"],
  help: ["?"]
};

/**
 * Contextual menu actions offered on the focused task. `getTaskMenuItems`
 * drops entries that cannot apply to the task (no notes, no local path).
 * @type {Array<{id: string, icon: string, label: string, shortcut: string, desc: string, hold?: boolean}>}
 */
var TASK_MENU_ITEMS = [
  { id: "copy_llm", icon: "󰆏", label: "Copy for LLM", shortcut: "y", desc: "Compact markdown for an AI agent" },
  { id: "copy_title", icon: "󰆏", label: "Copy title", shortcut: "t", desc: "" },
  { id: "copy_notes", icon: "󰆏", label: "Copy notes", shortcut: "n", desc: "" },
  { id: "open_codebase", icon: "󰅩", label: "Open codebase", shortcut: "o", desc: "Open the task's local path in the editor" },
  { id: "edit_task", icon: "󰏫", label: "Edit task", shortcut: "e", desc: "Modify in modal" },
  { id: "edit_title", icon: "󰏫", label: "Edit title", shortcut: "r", desc: "" },
  { id: "delete_task", icon: "󰅙", label: "Delete task", shortcut: "hold x", desc: "Hold to confirm", hold: true }
];

/**
 * Returns the contextual menu items that apply to a task.
 * @param {any} task
 * @returns {Array<{id: string, icon: string, label: string, shortcut: string, desc: string, hold?: boolean}>}
 */
function getTaskMenuItems(task) {
  /** @type {Array<{id: string, icon: string, label: string, shortcut: string, desc: string, hold?: boolean}>} */
  var items = [];
  for (var i = 0; i < TASK_MENU_ITEMS.length; i++) {
    var item = TASK_MENU_ITEMS[i];
    if (item.id === "copy_notes" && !(task && String(task.description || "").trim())) continue;
    if (item.id === "open_codebase" && !(task && task.location && task.location.localPath)) continue;
    items.push(item);
  }
  return items;
}

/**
 * Steps a contextual menu selection index by `delta`, either clamping at the
 * bounds (vim/arrow motions) or wrapping around (Tab / Shift+Tab).
 * @param {number} currentIndex
 * @param {number} count
 * @param {number} delta
 * @param {boolean} [wrap]
 * @returns {number}
 */
function stepContextMenuIndex(currentIndex, count, delta, wrap) {
  if (!count || count <= 0) return 0;
  var cur = (currentIndex >= 0 && currentIndex < count) ? currentIndex : 0;
  if (wrap) {
    return ((cur + delta) % count + count) % count;
  }
  return Math.max(0, Math.min(count - 1, cur + delta));
}

/**
 * Maps a menu keypress to a contextual menu action id, or null.
 * @param {string} text
 * @returns {string|null}
 */
function taskMenuActionForKey(text) {
  if (!text || typeof text !== "string") return null;
  var t = text.toLowerCase();
  if (t === "y") return "copy_llm";
  if (t === "t") return "copy_title";
  if (t === "n") return "copy_notes";
  if (t === "o") return "open_codebase";
  if (t === "e") return "edit_task";
  if (t === "r") return "edit_title";
  if (t === "x") return "delete_task";
  return null;
}

/**
 * Contextual menu actions offered on an archived task. `hold: true` items
 * require the hold-to-confirm charge (permanent delete).
 * @type {Array<{id: string, icon: string, label: string, shortcut: string, desc: string, hold: boolean}>}
 */
var ARCHIVE_MENU_ITEMS = [
  { id: "restore", icon: "󰅍", label: "Restore to active list", shortcut: "r", desc: "Move the task back, keeping its id and notes", hold: false },
  { id: "copy_llm", icon: "󰆏", label: "Copy for LLM", shortcut: "y", desc: "Compact markdown for an AI agent", hold: false },
  { id: "copy_title", icon: "󰆏", label: "Copy title", shortcut: "t", desc: "", hold: false },
  { id: "copy_notes", icon: "󰆏", label: "Copy notes", shortcut: "n", desc: "", hold: false },
  { id: "open_file", icon: "󰏫", label: "Open todos-archive.json", shortcut: "e", desc: "In the editor", hold: false },
  { id: "delete_permanent", icon: "󰅙", label: "Delete permanently", shortcut: "hold x", desc: "Irreversible except via git history", hold: true }
];

/**
 * Contextual menu actions offered on a deleted task (Trash or Git history).
 * Git-history-only entries omit permanent delete because commits are immutable.
 * @type {Array<{id: string, icon: string, label: string, shortcut: string, desc: string, hold: boolean}>}
 */
var DELETED_MENU_ITEMS = [
  { id: "restore", icon: "󰅍", label: "Restore to active list", shortcut: "r", desc: "Recover task with notes, tags, due date & reminders", hold: false },
  { id: "copy_llm", icon: "󰆏", label: "Copy for LLM", shortcut: "y", desc: "Compact markdown for an AI agent", hold: false },
  { id: "copy_title", icon: "󰆏", label: "Copy title", shortcut: "t", desc: "", hold: false },
  { id: "copy_notes", icon: "󰆏", label: "Copy notes", shortcut: "n", desc: "", hold: false },
  { id: "open_file", icon: "󰏫", label: "Open todos-archive.json", shortcut: "e", desc: "In the editor", hold: false },
  { id: "delete_permanent", icon: "󰅙", label: "Delete permanently", shortcut: "hold x", desc: "Remove from Trash (recoverable via git history)", hold: true }
];

/**
 * Returns the contextual menu items that apply to an archived task.
 * @param {any} task
 * @returns {Array<{id: string, icon: string, label: string, shortcut: string, desc: string, hold: boolean}>}
 */
function getArchiveMenuItems(task) {
  /** @type {Array<{id: string, icon: string, label: string, shortcut: string, desc: string, hold: boolean}>} */
  var items = [];
  for (var i = 0; i < ARCHIVE_MENU_ITEMS.length; i++) {
    var item = ARCHIVE_MENU_ITEMS[i];
    if (item.id === "copy_notes" && !(task && String(task.description || "").trim())) continue;
    items.push(item);
  }
  return items;
}

/**
 * Returns the contextual menu items that apply to a deleted task (Trash or Git).
 * @param {any} task
 * @returns {Array<{id: string, icon: string, label: string, shortcut: string, desc: string, hold: boolean}>}
 */
function getDeletedMenuItems(task) {
  var isGitOnly = Boolean(task && task.deletedSource === "git");
  /** @type {Array<{id: string, icon: string, label: string, shortcut: string, desc: string, hold: boolean}>} */
  var items = [];
  for (var i = 0; i < DELETED_MENU_ITEMS.length; i++) {
    var item = DELETED_MENU_ITEMS[i];
    if (item.id === "copy_notes" && !(task && String(task.description || "").trim())) continue;
    if (isGitOnly && (item.id === "delete_permanent" || item.id === "open_file")) continue;
    if (isGitOnly && item.id === "restore") {
      items.push({
        id: "restore",
        icon: "󰊢",
        label: "Recover from git history",
        shortcut: "r",
        desc: "Restore task snapshot back into active list",
        hold: false
      });
      continue;
    }
    items.push(item);
  }
  return items;
}

/**
 * Maps an archive menu keypress to an action id, or null.
 * @param {string} text
 * @returns {string|null}
 */
function archiveMenuActionForKey(text) {
  if (!text || typeof text !== "string") return null;
  var t = text.toLowerCase();
  if (t === "r") return "restore";
  if (t === "y") return "copy_llm";
  if (t === "t") return "copy_title";
  if (t === "n") return "copy_notes";
  if (t === "e") return "open_file";
  if (t === "x") return "delete_permanent";
  return null;
}

/**
 * Normalizes a raw key string into a standardized token.
 * @param {string} k
 * @returns {string}
 */
function normalizeKey(k) {
  if (!k || typeof k !== "string") return "";
  var trimmed = k.trim();
  var lower = trimmed.toLowerCase();
  if (lower === "space") return "Space";
  if (lower === "return" || lower === "enter") return "Return";
  if (lower === "escape" || lower === "esc") return "Escape";
  if (lower === "tab") return "Tab";
  if (lower === "backtab") return "Backtab";
  if (lower === "up" || lower === "↑") return "Up";
  if (lower === "down" || lower === "↓") return "Down";
  if (lower === "left" || lower === "←") return "Left";
  if (lower === "right" || lower === "→") return "Right";
  if (lower === "home") return "Home";
  if (lower === "end") return "End";
  if (lower === "pageup") return "PageUp";
  if (lower === "pagedown") return "PageDown";
  if (lower === "backspace") return "Backspace";
  if (lower === "f2") return "F2";
  if (lower.indexOf("+") !== -1) {
    var parts = trimmed.split("+");
    var normalizedParts = parts.map(function(p) {
      var pl = p.trim().toLowerCase();
      if (pl === "ctrl" || pl === "control") return "Ctrl";
      if (pl === "shift") return "Shift";
      if (pl === "alt") return "Alt";
      if (pl === "super" || pl === "meta" || pl === "cmd") return "Super";
      if (pl.length === 1) return pl.toUpperCase();
      return normalizeKey(p.trim());
    });
    return normalizedParts.join("+");
  }
  return trimmed;
}

/**
 * Resolves user keybindings overrides with safe defaults.
 * @param {Record<string, any>} [userConfig]
 * @returns {{bindings: Record<string, string[]>, keyToAction: Record<string, string>}}
 */
function resolveBindings(userConfig) {
  /** @type {Record<string, string[]>} */
  var resolved = {};
  /** @type {Record<string, string>} */
  var keyToAction = {};
  var user = (userConfig && typeof userConfig === "object") ? userConfig : {};

  for (var action in DEFAULT_BINDINGS) {
    if (Object.prototype.hasOwnProperty.call(DEFAULT_BINDINGS, action)) {
      resolved[action] = DEFAULT_BINDINGS[action].slice();
    }
  }

  for (var userAction in user) {
    if (Object.prototype.hasOwnProperty.call(user, userAction) && Object.prototype.hasOwnProperty.call(DEFAULT_BINDINGS, userAction)) {
      var val = user[userAction];
      /** @type {string[]} */
      var keys = [];
      if (typeof val === "string" && val.trim().length > 0) {
        keys = [normalizeKey(val)];
      } else if (Array.isArray(val)) {
        for (var i = 0; i < val.length; i++) {
          if (typeof val[i] === "string" && val[i].trim().length > 0) {
            keys.push(normalizeKey(val[i]));
          }
        }
      }
      if (keys.length > 0) {
        // Enforce invariants: "Escape" is protected and cannot be remapped to task actions
        keys = keys.filter(function(k) { return k !== "Escape"; });
        if (keys.length > 0) {
          resolved[userAction] = keys;
        }
      }
    }
  }

  for (var act in resolved) {
    var actKeys = resolved[act];
    for (var j = 0; j < actKeys.length; j++) {
      keyToAction[actKeys[j]] = act;
    }
  }

  return {
    bindings: resolved,
    keyToAction: keyToAction
  };
}

/**
 * Returns the catalog of supported keyboard shortcuts and navigation commands.
 * @param {string} [detectedPanelShortcut]
 * @param {string} [detectedQuickAddShortcut]
 * @param {any} [activeBindings] Optional resolved bindings object
 * @returns {Array<{key: string, desc: string, category: string}>}
 */
function getKeybindingsList(detectedPanelShortcut, detectedQuickAddShortcut, activeBindings) {
  var panelShortcut = detectedPanelShortcut || "SUPER + SHIFT + ALT + T";
  var quickAddShortcut = detectedQuickAddShortcut || "SUPER + ALT + T";
  var b = (activeBindings && activeBindings.bindings) ? activeBindings.bindings : DEFAULT_BINDINGS;

  /**
   * @param {string} action
   * @param {string} fallback
   * @returns {string}
   */
  function fmt(action, fallback) {
    var keys = b[action];
    if (!keys || keys.length === 0) return fallback;
    return keys.map(/** @param {string} k */ function(k) {
      if (k === "Up") return "↑";
      if (k === "Down") return "↓";
      if (k === "Left") return "←";
      if (k === "Right") return "→";
      if (k === "Return") return "Enter / Return";
      return k;
    }).join(" / ");
  }

  var searchKey = fmt("search", "/");
  var searchDisplay = (searchKey === "/") ? "/ / Ctrl+F" : (searchKey.indexOf("Ctrl+F") !== -1 ? searchKey : searchKey + " / Ctrl+F");
  var helpKey = fmt("help", "?");
  var helpDisplay = (helpKey === "?") ? "? / Backspace" : (helpKey.indexOf("Backspace") !== -1 ? helpKey : helpKey + " / Backspace");

  var cycleLeft = fmt("cycle_left", "h / ←");
  var cycleRight = fmt("cycle_right", "l / →");
  var cycleDisplay = (cycleLeft === "h / ←" && cycleRight === "l / →")
    ? "h / l / ← / →"
    : cycleLeft + " / " + cycleRight;

  return [
    { key: fmt("next_task", "j / ↓"), desc: "Next task", category: "Navigation" },
    { key: fmt("prev_task", "k / ↑"), desc: "Previous task", category: "Navigation" },
    { key: cycleDisplay, desc: "Cycle profile filters or footer buttons", category: "Navigation" },
    { key: "Tab / Shift+Tab", desc: "Switch section (profiles ↔ input ↔ tasks ↔ footer)", category: "Navigation" },
    { key: fmt("jump_top", "g") + " / " + fmt("jump_bottom", "G"), desc: "Jump to top / bottom of task list", category: "Navigation" },
    { key: fmt("toggle_done", "Space"), desc: "Toggle completed status of selected task", category: "Task Actions" },
    { key: fmt("toggle_expand", "Enter / Return"), desc: "Expand or collapse task details (notes & reminders)", category: "Task Actions" },
    { key: fmt("delete_task", "x"), desc: "Delete selected task (hold 800ms)", category: "Task Actions" },
    { key: fmt("copy_task", "y"), desc: "Copy selected task for LLM", category: "Task Actions" },
    { key: fmt("edit_title", "r / F2"), desc: "Edit title of selected task", category: "Task Actions" },
    { key: fmt("open_codebase", "o"), desc: "Open codebase in editor (if task has local path)", category: "Task Actions" },
    { key: fmt("task_menu", "K"), desc: "Open task context menu (copy, edit, open, delete)", category: "Task Actions" },
    { key: fmt("open_editor", "e"), desc: "Edit selected task in modal (or open todos.json)", category: "Actions & Storage" },
    { key: fmt("git_undo", "u"), desc: "Open Git Snapshots & Undo modal", category: "Actions & Storage" },
    { key: fmt("clear_completed", "c"), desc: "Archive and clear completed tasks in current profile (hold 800ms)", category: "Actions & Storage" },
    { key: fmt("open_archive", "d"), desc: "Open Archive & Trash browser (completed & deleted tasks)", category: "Actions & Storage" },
    { key: fmt("focus_input", "i / a"), desc: "Focus new task input field", category: "Input & Create" },
    { key: searchDisplay, desc: "Search tasks, notes & profiles", category: "Navigation" },
    { key: fmt("quick_add", "A"), desc: "Open Quick Add modal", category: "Input & Create" },
    { key: "Shift+Enter", desc: "Insert newline in task notes", category: "Input & Create" },
    { key: "Esc", desc: "Leave input / editor or close panel", category: "Global" },
    { key: helpDisplay, desc: "Toggle or dismiss keybindings help modal", category: "Global" },
    { key: panelShortcut, desc: "Global desktop shortcut: toggle Ardoise panel", category: "Global" },
    { key: quickAddShortcut, desc: "Global desktop shortcut: summon Quick Add modal", category: "Global" }
  ];
}

/**
 * Filters the list of keybindings based on a search query across key, desc, and category.
 * @param {Array<{key: string, desc: string, category: string}>} list
 * @param {string} search
 * @returns {Array<{key: string, desc: string, category: string}>}
 */
function filterKeybindings(list, search) {
  if (!list) return [];
  var q = String(search || "").toLowerCase().trim();
  if (!q) return list;
  return list.filter(function(item) {
    return item.key.toLowerCase().includes(q) ||
           item.desc.toLowerCase().includes(q) ||
           item.category.toLowerCase().includes(q);
  });
}

/**
 * Returns the next major focus section on Tab navigation.
 * @param {string} current
 * @param {number} direction 1 for forward, -1 for backward
 * @returns {string|null}
 */
function getNextSection(current, direction) {
  var sections = ["profiles", "input", "tasks", "footer"];
  var currentIdx = sections.indexOf(current);
  if (currentIdx === -1) return "tasks";
  var nextIdx = currentIdx + direction;
  if (nextIdx < 0 || nextIdx >= sections.length) return null;
  return sections[nextIdx];
}

/**
 * Returns the next expanded sub-section inside an expanded task.
 * @param {string} current
 * @param {boolean} hasCodebase
 * @returns {string|null}
 */
function getNextSubSection(current, hasCodebase) {
  if (current === "header") return "notes";
  if (current === "notes") return "dueDate";
  if (current === "dueDate") return "reminders";
  if (current === "reminders") return "profiles";
  if (current === "profiles") return hasCodebase ? "codebase" : "tags";
  if (current === "codebase") return "tags";
  return null;
}

/**
 * Returns the previous expanded sub-section inside an expanded task.
 * @param {string} current
 * @param {boolean} [hasCodebase]
 * @returns {string|null}
 */
function getPrevSubSection(current, hasCodebase) {
  if (current === "tags") return hasCodebase ? "codebase" : "profiles";
  if (current === "codebase") return "profiles";
  if (current === "profiles") return "reminders";
  if (current === "reminders") return "dueDate";
  if (current === "dueDate") return "notes";
  if (current === "notes") return "header";
  return null;
}

/**
 * Handles two-stage escape state machine.
 * @param {any} root PanelContent root QML object
 * @returns {boolean} true if the escape was consumed
 */
function handleEscape(root) {
  if (root.showTaskMenu) {
    if (typeof root.closeTaskMenu === "function") root.closeTaskMenu();
    else root.showTaskMenu = false;
    return true;
  }
  if (root.showDatePickerModal) {
    if (typeof root.closeDatePickerModal === "function") root.closeDatePickerModal();
    else root.showDatePickerModal = false;
    return true;
  }
  if (root.showReminderPickerModal) {
    if (typeof root.closeReminderPickerModal === "function") root.closeReminderPickerModal();
    else root.showReminderPickerModal = false;
    return true;
  }
  if (root.showArchiveModal) {
    if (typeof root.closeArchiveModal === "function") root.closeArchiveModal();
    else root.showArchiveModal = false;
    return true;
  }
  if (root.showGitModal) {
    root.showGitModal = false;
    return true;
  }
  if (root.showKeyHelp) {
    root.showKeyHelp = false;
    return true;
  }
  if (root.activeSearchTaskId !== undefined && root.activeSearchTaskId !== null && root.activeSearchTaskId !== -1) {
    if (typeof root.closeTaskSearch === "function") root.closeTaskSearch();
    else {
      root.activeSearchTaskId = null;
      root.activeSearchMode = "";
    }
    return true;
  }
  if (root.editingTaskId !== undefined && root.editingTaskId !== null && root.editingTaskId !== -1) {
    if (typeof root.cancelEditingTask === "function") {
      root.cancelEditingTask();
    } else {
      root.editingTaskId = -1;
    }
    return true;
  }
  if (root.focusSection === "tasks" && root.expandedSubSection !== "header") {
    root.expandedSubSection = "header";
    return true;
  }
  if (root.expandedTaskId !== undefined && root.expandedTaskId !== null && root.expandedTaskId !== -1) {
    if (typeof root.savePendingNotes === "function") root.savePendingNotes();
    root.expandedTaskId = -1;
    root.expandedViaKeyboard = false;
    root.expandedSubSection = "header";
    return true;
  }
  if (root.searchActive) {
    if (root.searchQuery && root.searchQuery.length > 0) {
      root.searchQuery = "";
      if (typeof root.clearSearchText === "function") root.clearSearchText();
      return true;
    }
    if (typeof root.closeSearch === "function") {
      root.closeSearch();
      return true;
    }
  }
  return false;
}

/**
 * Handles 2D directional keyboard navigation (j/k, up/down, h/l, left/right).
 * @param {any} root PanelContent root QML object
 * @param {number} dx -1 for left/h, 1 for right/l
 * @param {number} dy -1 for up/k, 1 for down/j
 * @param {any} TodoStore TodoStore module
 */
function handleMove(root, dx, dy, TodoStore) {
  // While the contextual menu is open, j/k (and arrows) move its selection
  // instead of the task cursor.
  if (root.showTaskMenu) {
    var menuLen = (root.taskMenuItems && root.taskMenuItems.length) ? root.taskMenuItems.length : 0;
    if (menuLen > 0 && dy !== 0) {
      root.taskMenuIndex = stepContextMenuIndex(root.taskMenuIndex || 0, menuLen, dy, false);
    }
    return;
  }

  root.cursorActive = true;
  root.mouseMovementDetected = false;

  if (!root.expandedViaKeyboard && root.expandedTaskId !== -1) {
    if (typeof root.savePendingNotes === "function") root.savePendingNotes();
    root.expandedTaskId = -1;
  }

  if (root.focusSection === "tasks") {
    var currentTask = (root.filteredTodos && root.filteredTodos.length > root.cursorIndex && root.cursorIndex >= 0)
      ? root.filteredTodos[root.cursorIndex]
      : null;

    if (currentTask && root.expandedTaskId === currentTask.id) {
      if (dy > 0) {
        if (root.expandedSubSection === "header") {
          root.expandedSubSection = "notes";
        } else if (root.expandedSubSection === "notes") {
          root.expandedSubSection = "dueDate";
          root.expandedDueDateIndex = 0;
          if (typeof root.ensureDueDateVisible === "function") {
            root.ensureDueDateVisible(0);
          }
        } else if (root.expandedSubSection === "dueDate") {
          root.expandedSubSection = "reminders";
          root.expandedReminderIndex = 0;
          if (typeof root.ensureReminderVisible === "function") {
            root.ensureReminderVisible(0);
          }
        } else if (root.expandedSubSection === "reminders") {
          root.expandedSubSection = "profiles";
          var profsDown = TodoStore.getSortedProfiles(root.store, false, "");
          var curIdxDown = profsDown.indexOf(currentTask.profile);
          root.expandedProfileIndex = curIdxDown >= 0 ? curIdxDown : 0;
          if (typeof root.ensureReassignProfileVisible === "function") {
            root.ensureReassignProfileVisible(root.expandedProfileIndex);
          }
        } else if (root.expandedSubSection === "profiles") {
          if (currentTask.location && currentTask.location.localPath) {
            root.expandedSubSection = "codebase";
          } else {
            root.expandedSubSection = "tags";
            root.expandedTagIndex = -1;
          }
        } else if (root.expandedSubSection === "codebase") {
          root.expandedSubSection = "tags";
          root.expandedTagIndex = -1;
        } else if (root.expandedSubSection === "tags") {
          if (root.cursorIndex < root.filteredTodos.length - 1) {
            root.cursorIndex++;
            root.expandedSubSection = "header";
            if (typeof root.ensureTaskVisible === "function") root.ensureTaskVisible(root.cursorIndex, false);
          } else {
            root.focusSection = "footer";
            root.footerButtonIndex = 0;
          }
        }
        return;
      } else if (dy < 0) {
        if (root.expandedSubSection === "tags") {
          root.expandedSubSection = (currentTask.location && currentTask.location.localPath) ? "codebase" : "profiles";
        } else if (root.expandedSubSection === "codebase") {
          root.expandedSubSection = "profiles";
        } else if (root.expandedSubSection === "profiles") {
          root.expandedSubSection = "reminders";
          if (typeof root.ensureReminderVisible === "function") {
            root.ensureReminderVisible(root.expandedReminderIndex);
          }
        } else if (root.expandedSubSection === "reminders") {
          root.expandedSubSection = "dueDate";
          if (typeof root.ensureDueDateVisible === "function") {
            root.ensureDueDateVisible(root.expandedDueDateIndex || 0);
          }
        } else if (root.expandedSubSection === "dueDate") {
          root.expandedSubSection = "notes";
        } else if (root.expandedSubSection === "notes") {
          root.expandedSubSection = "header";
        } else if (root.expandedSubSection === "header") {
          if (root.cursorIndex > 0) {
            root.cursorIndex--;
            root.expandedSubSection = "header";
            if (typeof root.ensureTaskVisible === "function") root.ensureTaskVisible(root.cursorIndex, false);
          } else {
            root.focusSection = "input";
            if (typeof root.releaseFocus === "function") root.releaseFocus();
          }
        }
        return;
      } else if (dx !== 0) {
        if (root.expandedSubSection === "dueDate") {
          var maxDue = (root.dueDatePresets ? root.dueDatePresets.length : 4) + 1 + (currentTask.dueDate ? 1 : 0);
          root.expandedDueDateIndex = Math.max(0, Math.min(maxDue - 1, (root.expandedDueDateIndex || 0) + dx));
          if (typeof root.ensureDueDateVisible === "function") {
            root.ensureDueDateVisible(root.expandedDueDateIndex);
          }
          return;
        } else if (root.expandedSubSection === "reminders") {
          var hasMultiRemsMove = Boolean(currentTask && isList(currentTask.reminders) && currentTask.reminders.length > 0);
          var activeRems = hasMultiRemsMove
            ? currentTask.reminders.length
            : (currentTask && currentTask.reminder ? 1 : 0);
          var maxRem = hasMultiRemsMove
            ? (activeRems + (root.reminderPresets ? root.reminderPresets.length : 0) + 2)
            : ((root.reminderPresets ? root.reminderPresets.length : 0) + 1 + (currentTask && currentTask.reminder ? 1 : 0));
          root.expandedReminderIndex = Math.max(0, Math.min(maxRem - 1, root.expandedReminderIndex + dx));
          if (typeof root.ensureReminderVisible === "function") {
            root.ensureReminderVisible(root.expandedReminderIndex);
          }
          return;
        } else if (root.expandedSubSection === "profiles") {
          var allProfs = TodoStore.getSortedProfiles(root.store, false, "");
          root.expandedProfileIndex = Math.max(-1, Math.min(allProfs.length - 1, root.expandedProfileIndex + dx));
          if (typeof root.ensureReassignProfileVisible === "function") {
            root.ensureReassignProfileVisible(root.expandedProfileIndex);
          }
          return;
        } else if (root.expandedSubSection === "tags") {
          var taskTags = (currentTask && isList(currentTask.tags)) ? currentTask.tags : [];
          var maxTagIdx = Math.max(-1, taskTags.length - 1);
          root.expandedTagIndex = Math.max(-1, Math.min(maxTagIdx, (root.expandedTagIndex !== undefined ? root.expandedTagIndex : -1) + dx));
          return;
        } else if (root.expandedSubSection === "notes" || root.expandedSubSection === "codebase") {
          return;
        }
      }
    }

    if (dy < 0) {
      if (root.cursorIndex > 0) {
        root.cursorIndex--;
        root.expandedSubSection = "header";
        if (typeof root.ensureTaskVisible === "function") root.ensureTaskVisible(root.cursorIndex, false);
      } else {
        root.focusSection = "input";
        if (typeof root.releaseFocus === "function") root.releaseFocus();
      }
    } else if (dy > 0) {
      if (root.filteredTodos.length > 0 && root.cursorIndex < root.filteredTodos.length - 1) {
        var nextIdx = root.cursorIndex + 1;
        if (root.completedFoldOpen === false && root.filteredTodos[nextIdx].done && (!root.pendingCompletionIds || root.pendingCompletionIds.indexOf(root.filteredTodos[nextIdx].id) === -1)) {
          root.focusSection = "footer";
          root.footerButtonIndex = 0;
        } else {
          root.cursorIndex++;
          root.expandedSubSection = "header";
          if (typeof root.ensureTaskVisible === "function") root.ensureTaskVisible(root.cursorIndex, false);
        }
      } else {
        root.focusSection = "footer";
        root.footerButtonIndex = 0;
      }
    } else if (dx !== 0) {
      if (typeof root.cycleProfileFilter === "function") root.cycleProfileFilter(dx);
    }
  } else if (root.focusSection === "profiles") {
    if (dx !== 0) {
      if (typeof root.cycleProfileFilter === "function") root.cycleProfileFilter(dx);
    } else if (dy > 0) {
      root.focusSection = "input";
      if (typeof root.releaseFocus === "function") root.releaseFocus();
    }
  } else if (root.focusSection === "input") {
    if (dy > 0) {
      if (root.filteredTodos.length > 0) {
        root.focusSection = "tasks";
        root.cursorIndex = 0;
        root.expandedSubSection = "header";
        if (typeof root.ensureTaskVisible === "function") root.ensureTaskVisible(root.cursorIndex, false);
      } else {
        root.focusSection = "footer";
        root.footerButtonIndex = 0;
      }
    } else if (dy < 0) {
      root.focusSection = "profiles";
    }
  } else if (root.focusSection === "footer") {
    if (dx !== 0) {
      root.footerButtonIndex = Math.max(0, Math.min(1, root.footerButtonIndex + dx));
    } else if (dy < 0) {
      if (root.filteredTodos.length > 0) {
        root.focusSection = "tasks";
        var targetIdx = root.filteredTodos.length - 1;
        if (root.completedFoldOpen === false) {
          while (targetIdx >= 0 && root.filteredTodos[targetIdx].done && (!root.pendingCompletionIds || root.pendingCompletionIds.indexOf(root.filteredTodos[targetIdx].id) === -1)) {
            targetIdx--;
          }
        }
        if (targetIdx >= 0) {
          root.cursorIndex = targetIdx;
          root.expandedSubSection = "header";
          if (typeof root.ensureTaskVisible === "function") root.ensureTaskVisible(root.cursorIndex, false);
        } else {
          root.focusSection = "input";
          if (typeof root.releaseFocus === "function") root.releaseFocus();
        }
      } else {
        root.focusSection = "input";
        if (typeof root.releaseFocus === "function") root.releaseFocus();
      }
    }
  }
}

/**
 * Handles Tab and Shift+Tab navigation.
 * @param {any} root PanelContent root QML object
 * @param {number} direction 1 for Tab, -1 for Shift+Tab
 * @param {any} TodoStore TodoStore module
 * @returns {boolean}
 */
function handleTab(root, direction, TodoStore) {
  // While the contextual menu is open, Tab / Shift+Tab cycles its selection
  // instead of moving panel focus sections or switching bar panels.
  if (root.showTaskMenu) {
    var menuLen = (root.taskMenuItems && root.taskMenuItems.length) ? root.taskMenuItems.length : 0;
    if (menuLen > 0) {
      var step = direction < 0 ? -1 : 1;
      root.taskMenuIndex = stepContextMenuIndex(root.taskMenuIndex || 0, menuLen, step, true);
    }
    return true;
  }

  root.cursorActive = true;
  root.mouseMovementDetected = false;

  if (!root.expandedViaKeyboard && root.expandedTaskId !== -1) {
    if (typeof root.savePendingNotes === "function") root.savePendingNotes();
    root.expandedTaskId = -1;
  }

  if (root.focusSection === "tasks") {
    var currentTask = (root.filteredTodos && root.filteredTodos.length > root.cursorIndex && root.cursorIndex >= 0)
      ? root.filteredTodos[root.cursorIndex]
      : null;

    if (currentTask && root.expandedTaskId === currentTask.id) {
      if (direction > 0) {
        var nextSub = getNextSubSection(root.expandedSubSection, Boolean(currentTask.location && currentTask.location.localPath));
        if (nextSub) {
          root.expandedSubSection = nextSub;
          if (nextSub === "reminders") {
            root.expandedReminderIndex = 0;
            if (typeof root.ensureReminderVisible === "function") {
              root.ensureReminderVisible(0);
            }
          } else if (nextSub === "profiles") {
            var profsTab = TodoStore.getSortedProfiles(root.store, false, "");
            var curIdxTab = profsTab.indexOf(currentTask.profile);
            root.expandedProfileIndex = curIdxTab >= 0 ? curIdxTab : 0;
            if (typeof root.ensureReassignProfileVisible === "function") {
              root.ensureReassignProfileVisible(root.expandedProfileIndex);
            }
          } else if (nextSub === "tags") {
            root.expandedTagIndex = -1;
          }
          return true;
        }
      } else if (direction < 0) {
        var prevSub = getPrevSubSection(root.expandedSubSection, Boolean(currentTask.location && currentTask.location.localPath));
        if (prevSub) {
          root.expandedSubSection = prevSub;
          if (prevSub === "reminders" && typeof root.ensureReminderVisible === "function") {
            root.ensureReminderVisible(root.expandedReminderIndex);
          } else if (prevSub === "profiles" && typeof root.ensureReassignProfileVisible === "function") {
            root.ensureReassignProfileVisible(root.expandedProfileIndex);
          } else if (prevSub === "tags") {
            root.expandedTagIndex = -1;
          }
          return true;
        }
      }
    }
  }

  var nextSec = getNextSection(root.focusSection, direction);
  if (!nextSec) return false;

  root.focusSection = nextSec;
  if (root.focusSection === "tasks") {
    root.expandedSubSection = "header";
  }
  if (root.focusSection === "input") {
    if (typeof root.focusInputField === "function") root.focusInputField();
  } else {
    if (typeof root.releaseFocus === "function") root.releaseFocus();
  }
  return true;
}

/**
 * Handles action keypresses (?, A, c, d, e, i, a, /, g, G).
 * @param {any} root PanelContent root QML object
 * @param {string} text
 * @param {any} [TodoStore] TodoStore module
 * @param {any} [activeBindings]
 */
function handleTextKey(root, text, TodoStore, activeBindings) {
  // While the contextual menu is open it owns printable keys: shortcut
  // actions run their item, everything else is swallowed so stray keys cannot
  // leak into task navigation.
  if (root.showTaskMenu) {
    if (text === "q" || text === "Q") {
      if (typeof root.closeTaskMenu === "function") root.closeTaskMenu();
      else root.showTaskMenu = false;
      return;
    }
    if (text === "g") {
      root.taskMenuIndex = 0;
      return;
    }
    if (text === "G") {
      var lastMenuIdx = (root.taskMenuItems && root.taskMenuItems.length > 0) ? (root.taskMenuItems.length - 1) : 0;
      root.taskMenuIndex = lastMenuIdx;
      return;
    }
    var menuAction = taskMenuActionForKey(text);
    if (menuAction) {
      // Hold actions charge the menu row; others activate immediately.
      if (root.taskMenu && typeof root.taskMenu.startHoldFor === "function" && root.taskMenu.startHoldFor(menuAction)) return;
      if (typeof root.activateTaskMenuItem === "function") root.activateTaskMenuItem(menuAction);
    }
    return;
  }

  root.cursorActive = true;
  root.mouseMovementDetected = false;

  if (root.editingTaskId !== undefined && root.editingTaskId !== null && root.editingTaskId !== -1) {
    return;
  }

  if (root.focusSection === "tasks" && root.expandedSubSection === "notes") {
    if (typeof root.focusNotesEditor === "function" && root.focusNotesEditor()) {
      if (text !== "i" && text !== "a" && text && text.length === 1) {
        var area = (typeof root.getActiveDescArea === "function") ? root.getActiveDescArea() : root.descArea;
        if (area && area.textArea) {
          area.textArea.insert(area.textArea.cursorPosition, text);
        }
      }
      return;
    }
    return;
  }
  if (root.focusSection === "input") {
    if (typeof root.focusInputField === "function") root.focusInputField();
    if (text !== "i" && text !== "a" && typeof root.insertInputText === "function") {
      root.insertInputText(text);
    }
    return;
  }

  var active = (activeBindings && activeBindings.keyToAction)
    ? activeBindings
    : (root && root.activeBindings && root.activeBindings.keyToAction)
      ? root.activeBindings
      : resolveBindings({});
  var map = active ? active.keyToAction : null;

  var action = map ? (map[text] || map[text.toLowerCase()]) : null;

  if (action === "help" || (!map && text === "?")) {
    root.showKeyHelp = !root.showKeyHelp;
    return;
  }
  if (action === "git_undo" || (!map && (text === "u" || text === "U"))) {
    root.showGitModal = !root.showGitModal;
    return;
  }
  if ((action === "edit_title" || (!map && (text === "r" || text === "R"))) && root.focusSection === "tasks") {
    if (root.expandedTaskId === -1 || root.expandedTaskId === null || root.expandedSubSection === "header" || !root.expandedTaskId) {
      if (root.filteredTodos && root.filteredTodos.length > root.cursorIndex && root.cursorIndex >= 0) {
        var currentTask = root.filteredTodos[root.cursorIndex];
        if (currentTask && typeof root.startEditingTask === "function") {
          root.startEditingTask(currentTask.id);
          return;
        }
      }
    }
  }
  if ((action === "copy_task" || (!map && (text === "y" || text === "Y"))) && root.focusSection === "tasks") {
    if (typeof root.copySelectedTask === "function") {
      root.copySelectedTask();
      return;
    }
  }
  if ((action === "open_codebase" || (!map && (text === "o" || text === "O"))) && root.focusSection === "tasks") {
    if (root.filteredTodos && root.filteredTodos.length > root.cursorIndex && root.cursorIndex >= 0) {
      var curTask = root.filteredTodos[root.cursorIndex];
      if (curTask && curTask.location && curTask.location.localPath && typeof root.openCodebase === "function") {
        root.openCodebase(curTask);
      }
    }
    return;
  }
  if (action === "delete_task" || (!map && (text === "x" || text === "X"))) {
    handleDelete(root);
    return;
  }
  if (action === "toggle_done" || (!map && (text === " " || text === "Space"))) {
    handleActivate(root, TodoStore);
    return;
  }
  if (action === "toggle_expand" || (!map && (text === "Return" || text === "Enter"))) {
    handleReturn(root, TodoStore);
    return;
  }
  if (action === "next_task" || (!map && (text === "j" || text === "Down"))) {
    handleMove(root, 0, 1, TodoStore);
    return;
  }
  if (action === "prev_task" || (!map && (text === "k" || text === "Up"))) {
    handleMove(root, 0, -1, TodoStore);
    return;
  }
  if (action === "cycle_left" || text === "[" || (!map && (text === "h" || text === "Left"))) {
    handleMove(root, -1, 0, TodoStore);
    return;
  }
  if (action === "cycle_right" || text === "]" || (!map && (text === "l" || text === "Right"))) {
    handleMove(root, 1, 0, TodoStore);
    return;
  }
  if ((action === "task_menu" || (!map && text === "K")) && root.focusSection === "tasks") {
    if (typeof root.openTaskMenu === "function") root.openTaskMenu();
    return;
  }
  if (action === "quick_add" || (!map && text === "A")) {
    if (typeof root.openQuickAdd === "function") root.openQuickAdd();
    return;
  }
  if (action === "clear_completed" || (!map && (text === "c" || text === "C"))) {
    if (typeof root.startClearHold === "function") {
      root.startClearHold();
    } else if (typeof root.clearCompleted === "function") {
      root.clearCompleted(root.currentFilter);
    }
    return;
  }
  if (action === "open_archive" || (!map && text === "d")) {
    if (typeof root.openArchiveModal === "function") root.openArchiveModal();
    else if (typeof root.openArchive === "function") root.openArchive();
    return;
  }
  if (action === "open_editor" || (!map && text === "e")) {
    var currentTaskId = null;
    if (root.focusSection === "tasks" && root.filteredTodos && root.filteredTodos.length > root.cursorIndex && root.cursorIndex >= 0) {
      var t = root.filteredTodos[root.cursorIndex];
      if (t) currentTaskId = t.id;
    }
    if (typeof root.openEditor === "function") root.openEditor(currentTaskId);
    return;
  }
  if (action === "search" || (!map && text === "/")) {
    if (root.focusSection === "tasks" && root.expandedTaskId && (root.expandedSubSection === "profiles" || root.expandedSubSection === "tags")) {
      var mode = (root.expandedSubSection === "profiles") ? "profile" : "tag";
      if (typeof root.openTaskSearch === "function") {
        root.openTaskSearch(root.expandedTaskId, mode);
        return;
      }
    }
    if (typeof root.activateSearch === "function") root.activateSearch();
    return;
  }
  if (action === "focus_input" || (!map && (text === "i" || text === "a"))) {
    root.focusSection = "input";
    if (typeof root.focusInputField === "function") root.focusInputField();
  } else if ((action === "jump_top" || (!map && text === "g")) && root.focusSection === "tasks") {
    root.cursorIndex = 0;
    if (typeof root.ensureTaskVisible === "function") root.ensureTaskVisible(0, false);
  } else if ((action === "jump_bottom" || (!map && text === "G")) && root.focusSection === "tasks") {
    if (root.filteredTodos && root.filteredTodos.length > 0) {
      var lastIdx = root.filteredTodos.length - 1;
      if (root.completedFoldOpen === false) {
        while (lastIdx >= 0 && root.filteredTodos[lastIdx].done && (!root.pendingCompletionIds || root.pendingCompletionIds.indexOf(root.filteredTodos[lastIdx].id) === -1)) {
          lastIdx--;
        }
      }
      if (lastIdx >= 0) {
        root.cursorIndex = lastIdx;
        if (typeof root.ensureTaskVisible === "function") root.ensureTaskVisible(root.cursorIndex, false);
      }
    }
  }
}

/**
 * Checks whether a reminder string matches one of the preset values.
 * @param {any[]} [presets]
 * @param {string|null} [reminder]
 * @returns {boolean}
 */
function isPresetReminder(presets, reminder) {
  if (!presets || !reminder) return false;
  for (var i = 0; i < presets.length; i++) {
    var p = presets[i];
    if (p && p.value === reminder) return true;
  }
  return false;
}

/**
 * Handles Space/Enter action activation.
 * @param {any} root PanelContent root QML object
 * @param {any} TodoStore TodoStore module
 */
function handleActivate(root, TodoStore) {
  if (root.showTaskMenu) {
    // A hold item (e.g. delete) charges instead of activating immediately.
    if (root.taskMenu && typeof root.taskMenu.startSelectedHold === "function" && root.taskMenu.startSelectedHold()) return;
    if (typeof root.activateTaskMenuItem === "function") root.activateTaskMenuItem();
    return;
  }
  if (root._suppressActivateOnReturn) return;
  root.cursorActive = true;
  root.mouseMovementDetected = false;

  if (root.focusSection === "tasks") {
    if (root.filteredTodos && root.filteredTodos.length > root.cursorIndex && root.cursorIndex >= 0) {
      var task = root.filteredTodos[root.cursorIndex];
      if (task) {
        if (root.expandedTaskId === task.id && root.expandedSubSection !== "header") {
          if (root.expandedSubSection === "notes") {
            if (typeof root.focusNotesEditor === "function" && root.focusNotesEditor()) return;
          } else if (root.expandedSubSection === "dueDate") {
            var isCustomDue = Boolean(task.dueDate && !isPresetReminder(root.dueDatePresets, task.dueDate));
            var dueLen = root.dueDatePresets ? root.dueDatePresets.length : 0;
            if (isCustomDue) {
              if (root.expandedDueDateIndex === 0) {
                if (typeof root.openCustomDatePicker === "function") root.openCustomDatePicker(task);
              } else if (root.expandedDueDateIndex >= 1 && root.expandedDueDateIndex <= dueLen) {
                var dIdx = root.expandedDueDateIndex - 1;
                var freshDue = root.dueDatePresets[dIdx].value;
                root.updateTodo(task.id, { dueDate: freshDue });
              } else {
                root.updateTodo(task.id, { dueDate: null });
              }
            } else {
              if (root.expandedDueDateIndex < dueLen) {
                var freshDueVal = root.dueDatePresets[root.expandedDueDateIndex].value;
                root.updateTodo(task.id, { dueDate: freshDueVal });
              } else if (root.expandedDueDateIndex === dueLen) {
                if (typeof root.openCustomDatePicker === "function") root.openCustomDatePicker(task);
              } else {
                root.updateTodo(task.id, { dueDate: null });
              }
            }
          } else if (root.expandedSubSection === "reminders") {
            var hasMultiRemsAct = Boolean(task && isList(task.reminders) && task.reminders.length > 0);
            var activeCount = hasMultiRemsAct ? task.reminders.length : (task && task.reminder ? 1 : 0);
            var presetsLen = root.reminderPresets ? root.reminderPresets.length : 0;
            var isCustomSel = Boolean(task && task.reminder && !isPresetReminder(root.reminderPresets, task.reminder));

            if (hasMultiRemsAct) {
              if (root.expandedReminderIndex < activeCount) {
                var clickedRem = task.reminders[root.expandedReminderIndex];
                if (typeof root.openCustomReminderPicker === "function") {
                  root.openCustomReminderPicker(task, clickedRem ? clickedRem.time : "");
                }
              } else if (root.expandedReminderIndex >= activeCount && root.expandedReminderIndex < activeCount + presetsLen) {
                var pIdx = root.expandedReminderIndex - activeCount;
                var freshRem = (TodoStore && typeof TodoStore.computePresetReminder === "function")
                  ? TodoStore.computePresetReminder(pIdx)
                  : root.reminderPresets[pIdx].value;
                if (typeof root.addReminder === "function") {
                  root.addReminder(task.id, freshRem);
                } else if (typeof TodoStore.addReminder === "function" && root.store) {
                  root.store = TodoStore.addReminder(root.store, task.id, freshRem);
                  if (typeof root.saveStore === "function") root.saveStore(root.store, "Add reminder");
                } else if (typeof root.updateTodo === "function") {
                  root.updateTodo(task.id, { reminder: freshRem });
                }
              } else if (root.expandedReminderIndex === activeCount + presetsLen) {
                if (typeof root.openCustomReminderPicker === "function") {
                  root.openCustomReminderPicker(task, "");
                }
              } else {
                if (typeof root.clearReminders === "function") {
                  root.clearReminders(task.id);
                } else if (typeof TodoStore.clearReminders === "function" && root.store) {
                  root.store = TodoStore.clearReminders(root.store, task.id);
                  if (typeof root.saveStore === "function") root.saveStore(root.store, "Clear reminders");
                } else if (typeof root.updateTodo === "function") {
                  root.updateTodo(task.id, { reminder: null });
                }
              }
            } else if (isCustomSel) {
              if (root.expandedReminderIndex === 0) {
                if (typeof root.openCustomReminderPicker === "function") {
                  root.openCustomReminderPicker(task, task.reminder);
                }
              } else if (root.expandedReminderIndex >= 1 && root.expandedReminderIndex <= presetsLen) {
                var pIdxSingle = root.expandedReminderIndex - 1;
                var freshRemSingle = (TodoStore && typeof TodoStore.computePresetReminder === "function")
                  ? TodoStore.computePresetReminder(pIdxSingle)
                  : root.reminderPresets[pIdxSingle].value;
                if (typeof root.updateTodo === "function") {
                  root.updateTodo(task.id, { reminder: freshRemSingle });
                }
              } else {
                if (typeof root.updateTodo === "function") {
                  root.updateTodo(task.id, { reminder: null });
                }
              }
            } else {
              if (root.expandedReminderIndex < presetsLen) {
                var freshRemNone = (TodoStore && typeof TodoStore.computePresetReminder === "function")
                  ? TodoStore.computePresetReminder(root.expandedReminderIndex)
                  : root.reminderPresets[root.expandedReminderIndex].value;
                if (typeof root.addReminder === "function") {
                  root.addReminder(task.id, freshRemNone);
                } else if (typeof TodoStore.addReminder === "function" && root.store) {
                  root.store = TodoStore.addReminder(root.store, task.id, freshRemNone);
                  if (typeof root.saveStore === "function") root.saveStore(root.store, "Add reminder");
                } else if (typeof root.updateTodo === "function") {
                  root.updateTodo(task.id, { reminder: freshRemNone });
                }
              } else if (root.expandedReminderIndex === presetsLen) {
                if (typeof root.openCustomReminderPicker === "function") {
                  root.openCustomReminderPicker(task, "");
                }
              }
            }
          } else if (root.expandedSubSection === "profiles") {
            if (root.expandedProfileIndex === -1) {
              if (typeof root.openTaskSearch === "function") root.openTaskSearch(task.id, "profile");
            } else {
              var profs = TodoStore.getSortedProfiles(root.store, false, "");
              if (root.expandedProfileIndex >= 0 && root.expandedProfileIndex < profs.length) {
                root.updateTodo(task.id, { profile: profs[root.expandedProfileIndex] });
              }
            }
          } else if (root.expandedSubSection === "tags") {
            if (root.expandedTagIndex === -1) {
              if (typeof root.openTaskSearch === "function") root.openTaskSearch(task.id, "tag");
            } else if (isList(task.tags) && root.expandedTagIndex >= 0 && root.expandedTagIndex < task.tags.length) {
              if (typeof root.removeTagFromTask === "function") {
                root.removeTagFromTask(task.id, task.tags[root.expandedTagIndex]);
              }
            }
          } else if (root.expandedSubSection === "codebase") {
            if (typeof root.openCodebase === "function") root.openCodebase(task);
          }
        } else {
          if (typeof root.toggleTodo === "function") root.toggleTodo(task.id);
        }
      }
    }
  } else if (root.focusSection === "input") {
    if (typeof root.focusInputField === "function") root.focusInputField();
  } else if (root.focusSection === "footer") {
    if (typeof root.triggerFooterButton === "function") root.triggerFooterButton(root.footerButtonIndex);
  }
}

/**
 * Handles Enter/Return key navigation and drawer toggle.
 * @param {any} root PanelContent root QML object
 * @param {any} TodoStore TodoStore module
 */
function handleReturn(root, TodoStore) {
  // Enter is delivered as both returnRequested and activateRequested. While
  // the contextual menu is open, let handleActivate run the selection, and do
  // NOT arm the activate-suppression flag (it would swallow that activation).
  if (root.showTaskMenu) return;

  root._suppressActivateOnReturn = true;
  var resetSuppress = function() { root._suppressActivateOnReturn = false; };
  var _qt = (typeof globalThis !== "undefined" && /** @type {any} */ (globalThis).Qt) ? /** @type {any} */ (globalThis).Qt : null;
  if (_qt && typeof _qt.callLater === "function") {
    _qt.callLater(resetSuppress);
  } else if (typeof root.callLater === "function") {
    root.callLater(resetSuppress);
  } else if (typeof setTimeout !== "undefined") {
    setTimeout(resetSuppress, 0);
  } else {
    root._suppressActivateOnReturn = false;
  }

  root.cursorActive = true;
  root.mouseMovementDetected = false;

  if (root.focusSection === "tasks") {
    if (root.filteredTodos && root.filteredTodos.length > root.cursorIndex && root.cursorIndex >= 0) {
      var task = root.filteredTodos[root.cursorIndex];
      if (task) {
        if (root.expandedTaskId === task.id && root.expandedSubSection !== "header") {
          if (root.expandedSubSection === "notes") {
            if (typeof root.focusNotesEditor === "function" && root.focusNotesEditor()) return;
          } else if (root.expandedSubSection === "dueDate") {
            var isCustomDue = Boolean(task.dueDate && !isPresetReminder(root.dueDatePresets, task.dueDate));
            var dueLen = root.dueDatePresets ? root.dueDatePresets.length : 0;
            if (isCustomDue) {
              if (root.expandedDueDateIndex === 0) {
                if (typeof root.openCustomDatePicker === "function") root.openCustomDatePicker(task);
              } else if (root.expandedDueDateIndex >= 1 && root.expandedDueDateIndex <= dueLen) {
                var dIdx = root.expandedDueDateIndex - 1;
                var freshDue = root.dueDatePresets[dIdx].value;
                root.updateTodo(task.id, { dueDate: freshDue });
              } else {
                root.updateTodo(task.id, { dueDate: null });
              }
            } else {
              if (root.expandedDueDateIndex < dueLen) {
                var freshDueVal = root.dueDatePresets[root.expandedDueDateIndex].value;
                root.updateTodo(task.id, { dueDate: freshDueVal });
              } else if (root.expandedDueDateIndex === dueLen) {
                if (typeof root.openCustomDatePicker === "function") root.openCustomDatePicker(task);
              } else {
                root.updateTodo(task.id, { dueDate: null });
              }
            }
          } else if (root.expandedSubSection === "reminders") {
            var hasMultiRemsRet = Boolean(task && isList(task.reminders) && task.reminders.length > 0);
            var activeCountReturn = hasMultiRemsRet ? task.reminders.length : (task && task.reminder ? 1 : 0);
            var presetsLenReturn = root.reminderPresets ? root.reminderPresets.length : 0;
            var isCustomSelReturn = Boolean(task && task.reminder && !isPresetReminder(root.reminderPresets, task.reminder));

            if (hasMultiRemsRet) {
              if (root.expandedReminderIndex < activeCountReturn) {
                var clickedRemRet = task.reminders[root.expandedReminderIndex];
                if (typeof root.openCustomReminderPicker === "function") {
                  root.openCustomReminderPicker(task, clickedRemRet ? clickedRemRet.time : "");
                }
              } else if (root.expandedReminderIndex >= activeCountReturn && root.expandedReminderIndex < activeCountReturn + presetsLenReturn) {
                var pIdxReturn = root.expandedReminderIndex - activeCountReturn;
                var freshRemReturnVal = (TodoStore && typeof TodoStore.computePresetReminder === "function")
                  ? TodoStore.computePresetReminder(pIdxReturn)
                  : root.reminderPresets[pIdxReturn].value;
                if (typeof root.addReminder === "function") {
                  root.addReminder(task.id, freshRemReturnVal);
                } else if (typeof TodoStore.addReminder === "function" && root.store) {
                  root.store = TodoStore.addReminder(root.store, task.id, freshRemReturnVal);
                  if (typeof root.saveStore === "function") root.saveStore(root.store, "Add reminder");
                } else if (typeof root.updateTodo === "function") {
                  root.updateTodo(task.id, { reminder: freshRemReturnVal });
                }
              } else if (root.expandedReminderIndex === activeCountReturn + presetsLenReturn) {
                if (typeof root.openCustomReminderPicker === "function") {
                  root.openCustomReminderPicker(task, "");
                }
              } else {
                if (typeof root.clearReminders === "function") {
                  root.clearReminders(task.id);
                } else if (typeof TodoStore.clearReminders === "function" && root.store) {
                  root.store = TodoStore.clearReminders(root.store, task.id);
                  if (typeof root.saveStore === "function") root.saveStore(root.store, "Clear reminders");
                } else if (typeof root.updateTodo === "function") {
                  root.updateTodo(task.id, { reminder: null });
                }
              }
            } else if (isCustomSelReturn) {
              if (root.expandedReminderIndex === 0) {
                if (typeof root.openCustomReminderPicker === "function") {
                  root.openCustomReminderPicker(task, task.reminder);
                }
              } else if (root.expandedReminderIndex >= 1 && root.expandedReminderIndex <= presetsLenReturn) {
                var pIdxSingleRet = root.expandedReminderIndex - 1;
                var freshRemSingleRet = (TodoStore && typeof TodoStore.computePresetReminder === "function")
                  ? TodoStore.computePresetReminder(pIdxSingleRet)
                  : root.reminderPresets[pIdxSingleRet].value;
                if (typeof root.updateTodo === "function") {
                  root.updateTodo(task.id, { reminder: freshRemSingleRet });
                }
              } else {
                if (typeof root.updateTodo === "function") {
                  root.updateTodo(task.id, { reminder: null });
                }
              }
            } else {
              if (root.expandedReminderIndex < presetsLenReturn) {
                var freshRemNoneRet = (TodoStore && typeof TodoStore.computePresetReminder === "function")
                  ? TodoStore.computePresetReminder(root.expandedReminderIndex)
                  : root.reminderPresets[root.expandedReminderIndex].value;
                if (typeof root.addReminder === "function") {
                  root.addReminder(task.id, freshRemNoneRet);
                } else if (typeof TodoStore.addReminder === "function" && root.store) {
                  root.store = TodoStore.addReminder(root.store, task.id, freshRemNoneRet);
                  if (typeof root.saveStore === "function") root.saveStore(root.store, "Add reminder");
                } else if (typeof root.updateTodo === "function") {
                  root.updateTodo(task.id, { reminder: freshRemNoneRet });
                }
              } else if (root.expandedReminderIndex === presetsLenReturn) {
                if (typeof root.openCustomReminderPicker === "function") {
                  root.openCustomReminderPicker(task, "");
                }
              }
            }
          } else if (root.expandedSubSection === "profiles") {
            if (root.expandedProfileIndex === -1) {
              if (typeof root.openTaskSearch === "function") root.openTaskSearch(task.id, "profile");
            } else {
              var profs = TodoStore.getSortedProfiles(root.store, false, "");
              if (root.expandedProfileIndex >= 0 && root.expandedProfileIndex < profs.length) {
                root.updateTodo(task.id, { profile: profs[root.expandedProfileIndex] });
              }
            }
          } else if (root.expandedSubSection === "tags") {
            if (root.expandedTagIndex === -1) {
              if (typeof root.openTaskSearch === "function") root.openTaskSearch(task.id, "tag");
            } else if (isList(task.tags) && root.expandedTagIndex >= 0 && root.expandedTagIndex < task.tags.length) {
              if (typeof root.removeTagFromTask === "function") {
                root.removeTagFromTask(task.id, task.tags[root.expandedTagIndex]);
              }
            }
          } else if (root.expandedSubSection === "codebase") {
            if (typeof root.openCodebase === "function") root.openCodebase(task);
          }
        } else {
          if (typeof root.savePendingNotes === "function") root.savePendingNotes();
          if (root.expandedTaskId === task.id) {
            root.expandedTaskId = -1;
            root.expandedViaKeyboard = false;
            root.expandedSubSection = "header";
          } else {
            root.expandedTaskId = task.id;
            root.expandedViaKeyboard = true;
            root.expandedSubSection = "header";
          }
        }
      }
    }
  } else if (root.focusSection === "input") {
    if (typeof root.focusInputField === "function") root.focusInputField();
  } else if (root.focusSection === "footer") {
    if (typeof root.triggerFooterButton === "function") root.triggerFooterButton(root.footerButtonIndex);
  }
}

/**
 * Handles task deletion via x or Delete key.
 * @param {any} root PanelContent root QML object
 * @param {any} [TodoStore] TodoStore module
 */
function handleDelete(root, TodoStore) {
  // PanelKeyCatcher routes x/X here before handleTextKey, so a menu-open x
  // must run the menu's delete item rather than acting blindly.
  if (root.showTaskMenu) {
    // x targets delete: charge the hold item instead of deleting at once.
    if (root.taskMenu && typeof root.taskMenu.startHoldFor === "function" && root.taskMenu.startHoldFor("delete_task")) return;
    if (typeof root.activateTaskMenuItem === "function") root.activateTaskMenuItem("delete_task");
    return;
  }
  if (root.focusSection === "tasks" && root.expandedTaskId && root.expandedSubSection === "tags" && root.expandedTagIndex >= 0) {
    if (root.filteredTodos && root.filteredTodos.length > root.cursorIndex && root.cursorIndex >= 0) {
      var curTask = root.filteredTodos[root.cursorIndex];
      if (curTask && isList(curTask.tags) && root.expandedTagIndex < curTask.tags.length) {
        if (typeof root.removeTagFromTask === "function") {
          root.removeTagFromTask(curTask.id, curTask.tags[root.expandedTagIndex]);
          if (root.expandedTagIndex >= curTask.tags.length - 1) {
            root.expandedTagIndex = Math.max(-1, curTask.tags.length - 2);
          }
        }
        return;
      }
    }
  }
  if (root.focusSection === "tasks" && root.expandedTaskId && root.expandedSubSection === "reminders") {
    if (root.filteredTodos && root.filteredTodos.length > root.cursorIndex && root.cursorIndex >= 0) {
      var remTask = root.filteredTodos[root.cursorIndex];
      var rems = (remTask && isList(remTask.reminders) && remTask.reminders.length > 0)
        ? remTask.reminders
        : (remTask && remTask.reminder ? [{ id: "rem_" + remTask.id + "_0", time: remTask.reminder }] : []);
      if (root.expandedReminderIndex >= 0 && root.expandedReminderIndex < rems.length) {
        var targetRemId = rems[root.expandedReminderIndex].id;
        if (typeof root.removeReminder === "function") {
          root.removeReminder(remTask.id, targetRemId);
        } else if (TodoStore && typeof TodoStore.removeReminder === "function" && root.store) {
          root.store = TodoStore.removeReminder(root.store, remTask.id, targetRemId);
          if (typeof root.saveStore === "function") root.saveStore(root.store, "Remove reminder");
        } else if (typeof root.updateTodo === "function") {
          root.updateTodo(remTask.id, { reminder: null });
        }
        if (root.expandedReminderIndex >= rems.length - 1) {
          root.expandedReminderIndex = Math.max(0, rems.length - 2);
        }
        return;
      }
    }
  }
  root.cursorActive = true;
  root.mouseMovementDetected = false;
  if (root.focusSection === "tasks") {
    if (root.filteredTodos && root.filteredTodos.length > root.cursorIndex && root.cursorIndex >= 0) {
      var task = root.filteredTodos[root.cursorIndex];
      if (task) {
        if (typeof root.startDeleteHold === "function") {
          root.startDeleteHold(task.id);
        } else if (typeof root.removeTodo === "function") {
          root.removeTodo(task.id);
          if (root.cursorIndex >= root.filteredTodos.length) {
            root.cursorIndex = Math.max(0, root.filteredTodos.length - 1);
          }
        }
      }
    }
  }
}

/**
 * Handles release of hold-action keys (x, c, action).
 * @param {any} root PanelContent root QML object
 * @param {string} key
 */
function handleKeyRelease(root, key) {
  // Releasing a held key cancels an in-progress context-menu hold.
  if (root.showTaskMenu && root.taskMenu && typeof root.taskMenu.stopHold === "function") {
    root.taskMenu.stopHold();
    return;
  }
  if (key === "x" || key === "X") {
    if (typeof root.stopDeleteHold === "function") root.stopDeleteHold();
  } else if (key === "c" || key === "C") {
    if (typeof root.stopClearHold === "function") root.stopClearHold();
  } else if (key === "action") {
    if (root.focusSection === "footer" && root.footerButtonIndex === 0) {
      if (typeof root.stopClearHold === "function") root.stopClearHold();
    }
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    cleanRepoName: cleanRepoName,
    buildEditorCommand: buildEditorCommand,
    buildCodebaseCommand: buildCodebaseCommand,
    getKeybindingsList: getKeybindingsList,
    filterKeybindings: filterKeybindings,
    getNextSection: getNextSection,
    getNextSubSection: getNextSubSection,
    getPrevSubSection: getPrevSubSection,
    handleEscape: handleEscape,
    handleMove: handleMove,
    handleTab: handleTab,
    handleActivate: handleActivate,
    handleReturn: handleReturn,
    handleDelete: handleDelete,
    handleKeyRelease: handleKeyRelease,
    handleTextKey: handleTextKey,
    DEFAULT_BINDINGS: DEFAULT_BINDINGS,
    TASK_MENU_ITEMS: TASK_MENU_ITEMS,
    stepContextMenuIndex: stepContextMenuIndex,
    getTaskMenuItems: getTaskMenuItems,
    taskMenuActionForKey: taskMenuActionForKey,
    ARCHIVE_MENU_ITEMS: ARCHIVE_MENU_ITEMS,
    getArchiveMenuItems: getArchiveMenuItems,
    getDeletedMenuItems: getDeletedMenuItems,
    archiveMenuActionForKey: archiveMenuActionForKey,
    normalizeKey: normalizeKey,
    resolveBindings: resolveBindings
  };
}
