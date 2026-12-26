import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const PanelLogic = require("../PanelLogic.js");
const TodoStore = require("../TodoStore.js");

const {
  cleanRepoName,
  buildEditorCommand,
  buildCodebaseCommand,
  getKeybindingsList,
  filterKeybindings,
  getNextSection,
  getNextSubSection,
  getPrevSubSection,
  handleEscape,
  handleMove,
  handleTab,
  handleActivate,
  handleReturn,
  handleDelete,
  handleKeyRelease,
  handleTextKey,
  DEFAULT_BINDINGS,
  stepContextMenuIndex,
  getTaskMenuItems,
  taskMenuActionForKey,
  getArchiveMenuItems,
  getDeletedMenuItems,
  archiveMenuActionForKey,
  normalizeKey,
  resolveBindings
} = PanelLogic;

test("cleanRepoName: strips repo owner prefix cleanly", () => {
  assert.equal(cleanRepoName("Tablerase/omarchy-ardoise"), "omarchy-ardoise");
  assert.equal(cleanRepoName("github.com/org/repo"), "repo");
  assert.equal(cleanRepoName("standalone-repo"), "standalone-repo");
  assert.equal(cleanRepoName(""), "");
  assert.equal(cleanRepoName(null), "");
  assert.equal(cleanRepoName(undefined), "");
});

test("buildEditorCommand: formats launch commands with and without taskId", () => {
  const basic = buildEditorCommand("/home/user/.config/omarchy/todos.json");
  assert.equal(basic, 'omarchy-launch-editor "/home/user/.config/omarchy/todos.json"');

  const withId = buildEditorCommand("/home/user/.config/omarchy/todos.json", 123456);
  assert.ok(withId.includes("omarchy-launch-editor"), "includes editor launch executable");
  assert.ok(withId.includes("123456"), "includes target task id");
  assert.ok(withId.includes("defaults/editor"), "inspects defaults/editor for editor variant");
});

test("buildCodebaseCommand: expands tilde and builds launch command", () => {
  assert.equal(buildCodebaseCommand(""), "");
  const cmd = buildCodebaseCommand("~/Work/ardoise", "/home/testuser");
  assert.equal(cmd, 'omarchy-launch-editor "/home/testuser/Work/ardoise"');

  const absCmd = buildCodebaseCommand("/var/log", "/home/testuser");
  assert.equal(absCmd, 'omarchy-launch-editor "/var/log"');
});

test("getKeybindingsList & filterKeybindings: lists and filters shortcuts", () => {
  const defaultList = getKeybindingsList();
  assert.ok(defaultList.length >= 15, "contains full list of shortcuts");
  assert.ok(defaultList.some((item: any) => item.key === "SUPER + SHIFT + ALT + T" && item.desc.includes("toggle Ardoise panel")), "includes default panel toggle shortcut");
  assert.ok(defaultList.some((item: any) => item.key === "SUPER + ALT + T" && item.desc.includes("Quick Add")), "includes default quick add shortcut");
  assert.ok(defaultList.some((item: any) => item.key === "r / F2" && item.desc.includes("Edit title")), "includes r / F2 title edit shortcut");

  const customList = getKeybindingsList("SUPER + T");
  assert.ok(customList.some((item: any) => item.key === "SUPER + T"), "includes custom detected shortcut");

  const customDualList = getKeybindingsList("SUPER + P", "SUPER + Q");
  assert.ok(customDualList.some((item: any) => item.key === "SUPER + P" && item.desc.includes("toggle Ardoise panel")), "includes custom panel toggle shortcut");
  assert.ok(customDualList.some((item: any) => item.key === "SUPER + Q" && item.desc.includes("Quick Add")), "includes custom quick add shortcut");

  const filteredEditor = filterKeybindings(defaultList, "editor");
  assert.ok(filteredEditor.length > 0, "finds editor references");

  const filteredNav = filterKeybindings(defaultList, "Navigation");
  assert.ok(filteredNav.every((item: any) => item.category === "Navigation" || item.desc.includes("Navigation") || item.key.includes("Navigation")));

  const emptySearch = filterKeybindings(defaultList, "");
  assert.equal(emptySearch.length, defaultList.length, "returns full list on empty search query");
});

test("getNextSection: handles forward and backward focus transitions", () => {
  assert.equal(getNextSection("profiles", 1), "input");
  assert.equal(getNextSection("input", 1), "tasks");
  assert.equal(getNextSection("tasks", 1), "footer");
  assert.equal(getNextSection("footer", 1), null);

  assert.equal(getNextSection("footer", -1), "tasks");
  assert.equal(getNextSection("tasks", -1), "input");
  assert.equal(getNextSection("input", -1), "profiles");
  assert.equal(getNextSection("profiles", -1), null);
});

test("getNextSubSection & getPrevSubSection: navigates expanded task drawer hierarchy", () => {
  // Forward without codebase
  assert.equal(getNextSubSection("header", false), "notes");
  assert.equal(getNextSubSection("notes", false), "dueDate");
  assert.equal(getNextSubSection("dueDate", false), "reminders");
  assert.equal(getNextSubSection("reminders", false), "profiles");
  assert.equal(getNextSubSection("profiles", false), "tags");
  assert.equal(getNextSubSection("tags", false), null);

  // Forward with codebase
  assert.equal(getNextSubSection("profiles", true), "codebase");
  assert.equal(getNextSubSection("codebase", true), "tags");
  assert.equal(getNextSubSection("tags", true), null);

  // Backward without codebase
  assert.equal(getPrevSubSection("tags", false), "profiles");
  assert.equal(getPrevSubSection("profiles", false), "reminders");
  assert.equal(getPrevSubSection("reminders", false), "dueDate");
  assert.equal(getPrevSubSection("dueDate", false), "notes");

  // Backward with codebase
  assert.equal(getPrevSubSection("tags", true), "codebase");
  assert.equal(getPrevSubSection("codebase", true), "profiles");
  assert.equal(getPrevSubSection("profiles", true), "reminders");
  assert.equal(getPrevSubSection("reminders"), "dueDate");
  assert.equal(getPrevSubSection("dueDate"), "notes");
  assert.equal(getPrevSubSection("notes"), "header");
  assert.equal(getPrevSubSection("header"), null);
});

test("handleEscape: handles two-stage escape state machine", () => {
  let notesSaved = false;
  const mockRoot: any = {
    showKeyHelp: false,
    focusSection: "tasks",
    expandedSubSection: "notes",
    expandedTaskId: 101,
    expandedViaKeyboard: true,
    savePendingNotes: () => { notesSaved = true; }
  };

  // 1. In sub-section: Esc returns to header without closing drawer
  const handledSub = handleEscape(mockRoot);
  assert.equal(handledSub, true);
  assert.equal(mockRoot.expandedSubSection, "header");
  assert.equal(mockRoot.expandedTaskId, 101);

  // 2. In header: Esc collapses drawer and saves notes
  const handledCollapse = handleEscape(mockRoot);
  assert.equal(handledCollapse, true);
  assert.equal(mockRoot.expandedTaskId, -1);
  assert.equal(mockRoot.expandedViaKeyboard, false);
  assert.equal(notesSaved, true);

  // 3. When nothing expanded: returns false to let parent close panel
  const handledDismiss = handleEscape(mockRoot);
  assert.equal(handledDismiss, false);

  // 4. In help modal: closes help modal
  mockRoot.showKeyHelp = true;
  const handledHelp = handleEscape(mockRoot);
  assert.equal(handledHelp, true);
  assert.equal(mockRoot.showKeyHelp, false);

  // 5. While editing title: Esc cancels editing without closing drawer or panel
  let editingCancelled = false;
  mockRoot.editingTaskId = 101;
  mockRoot.cancelEditingTask = () => {
    editingCancelled = true;
    mockRoot.editingTaskId = -1;
  };
  const handledEditCancel = handleEscape(mockRoot);
  assert.equal(handledEditCancel, true);
  assert.equal(editingCancelled, true);
  assert.equal(mockRoot.editingTaskId, -1);
});

test("handleMove: 2D navigation across tasks, sub-sections, and sections", () => {
  let inputFocused = false;
  let releaseFocused = false;
  let visibleTaskIndex = -1;
  let reassignVisibleIndex = -1;

  const store = TodoStore.defaultStore();
  const storeWithTasks = TodoStore.addTodo(
    store,
    "Task 1",
    "Notes 1",
    "personal",
    null,
    { repo: "test/repo", localPath: "/path/to/repo" }
  );

  let reminderVisibleIndex = -1;
  let dueDateVisibleIndex = -1;
  let cycleFilterCallCount = 0;

  const mockRoot: any = {
    store: storeWithTasks,
    filteredTodos: storeWithTasks.todos,
    cursorIndex: 0,
    cursorActive: false,
    mouseMovementDetected: false,
    focusSection: "tasks",
    expandedTaskId: -1,
    expandedViaKeyboard: false,
    expandedSubSection: "header",
    expandedDueDateIndex: 0,
    expandedReminderIndex: 0,
    expandedProfileIndex: 0,
    dueDatePresets: TodoStore.getDueDatePresets(),
    reminderPresets: TodoStore.getReminderPresets(),
    footerButtonIndex: 0,
    focusInputField: () => { inputFocused = true; },
    releaseFocus: () => { releaseFocused = true; },
    ensureTaskVisible: (idx: number) => { visibleTaskIndex = idx; },
    ensureReassignProfileVisible: (idx: number) => { reassignVisibleIndex = idx; },
    ensureDueDateVisible: (idx: number) => { dueDateVisibleIndex = idx; },
    ensureReminderVisible: (idx: number) => { reminderVisibleIndex = idx; },
    cycleProfileFilter: () => { cycleFilterCallCount++; }
  };

  // Navigating UP from task 0 transitions to input (normal mode)
  handleMove(mockRoot, 0, -1, TodoStore);
  assert.equal(mockRoot.focusSection, "input");
  assert.equal(releaseFocused, true);

  // Activating while on input triggers focusInputField
  handleActivate(mockRoot, TodoStore);
  assert.equal(inputFocused, true);

  // Navigating DOWN from profiles transitions to input (normal mode)
  mockRoot.focusSection = "profiles";
  inputFocused = false;
  releaseFocused = false;
  handleMove(mockRoot, 0, 1, TodoStore);
  assert.equal(mockRoot.focusSection, "input");
  assert.equal(releaseFocused, true);

  // Navigating inside expanded task
  const taskId = storeWithTasks.todos[0].id;
  mockRoot.focusSection = "tasks";
  mockRoot.cursorIndex = 0;
  mockRoot.expandedTaskId = taskId;
  mockRoot.expandedViaKeyboard = true;
  mockRoot.expandedSubSection = "header";

  // Down -> notes
  handleMove(mockRoot, 0, 1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "notes");

  // Horizontal motion on notes should be isolated (no cycleProfileFilter)
  handleMove(mockRoot, 1, 0, TodoStore);
  handleMove(mockRoot, -1, 0, TodoStore);
  assert.equal(cycleFilterCallCount, 0, "dx on notes should not cycle profile filter");

  // Down -> dueDate (scrolls to index 0)
  handleMove(mockRoot, 0, 1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "dueDate");
  assert.equal(mockRoot.expandedDueDateIndex, 0);
  assert.equal(dueDateVisibleIndex, 0);

  // Lateral motion on dueDate scrolls chips
  handleMove(mockRoot, 1, 0, TodoStore);
  assert.equal(mockRoot.expandedDueDateIndex, 1);
  assert.equal(dueDateVisibleIndex, 1);

  // Down -> reminders (scrolls to index 0)
  handleMove(mockRoot, 0, 1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "reminders");
  assert.equal(mockRoot.expandedReminderIndex, 0);
  assert.equal(reminderVisibleIndex, 0);

  // Lateral motion on reminders scrolls chips
  handleMove(mockRoot, 1, 0, TodoStore);
  assert.equal(mockRoot.expandedReminderIndex, 1);
  assert.equal(reminderVisibleIndex, 1);

  // Down -> profiles
  handleMove(mockRoot, 0, 1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "profiles");
  assert.ok(reassignVisibleIndex >= 0);

  // Down -> codebase (since task has localPath)
  handleMove(mockRoot, 0, 1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "codebase");

  // Horizontal motion on codebase should be isolated
  handleMove(mockRoot, 1, 0, TodoStore);
  assert.equal(cycleFilterCallCount, 0, "dx on codebase should not cycle profile filter");

  // Down -> tags
  handleMove(mockRoot, 0, 1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "tags");
  assert.equal(mockRoot.expandedTagIndex, -1);

  // Up -> codebase
  handleMove(mockRoot, 0, -1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "codebase");

  // Up -> profiles
  handleMove(mockRoot, 0, -1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "profiles");

  // Up -> reminders (ensures current reminder visible)
  reminderVisibleIndex = -1;
  handleMove(mockRoot, 0, -1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "reminders");
  assert.equal(reminderVisibleIndex, 1);

  // Up -> dueDate (ensures current due date visible)
  dueDateVisibleIndex = -1;
  handleMove(mockRoot, 0, -1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "dueDate");
  assert.equal(dueDateVisibleIndex, 1);

  // Up -> notes
  handleMove(mockRoot, 0, -1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "notes");

  // Up -> header
  handleMove(mockRoot, 0, -1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "header");
});

test("handleReturn & handleActivate: toggles drawer vs completion", () => {
  let toggledTaskId: any = null;
  const store = TodoStore.defaultStore();
  const storeWithTasks = TodoStore.addTodo(store, "Return Task", "", "personal");
  const task = storeWithTasks.todos[0];

  const mockRoot: any = {
    store: storeWithTasks,
    filteredTodos: storeWithTasks.todos,
    cursorIndex: 0,
    cursorActive: false,
    focusSection: "tasks",
    expandedTaskId: -1,
    expandedViaKeyboard: false,
    expandedSubSection: "header",
    toggleTodo: (id: any) => { toggledTaskId = id; },
    savePendingNotes: () => {}
  };

  // handleReturn expands task
  handleReturn(mockRoot, TodoStore);
  assert.equal(mockRoot.expandedTaskId, task.id);
  assert.equal(mockRoot.expandedViaKeyboard, true);
  assert.equal(toggledTaskId, null, "handleReturn does not toggle task completion");

  // handleReturn collapses task
  handleReturn(mockRoot, TodoStore);
  assert.equal(mockRoot.expandedTaskId, -1);
  assert.equal(mockRoot.expandedViaKeyboard, false);

  // handleActivate toggles completion
  mockRoot._suppressActivateOnReturn = false;
  handleActivate(mockRoot, TodoStore);
  assert.equal(toggledTaskId, task.id, "handleActivate toggles task completion");
});

test("handleTextKey: focuses notes and inserts character when on notes subsection", () => {
  let notesFocused = false;
  let insertedText = "";

  const mockRoot: any = {
    focusSection: "tasks",
    expandedSubSection: "notes",
    focusNotesEditor: () => {
      notesFocused = true;
      return true;
    },
    descArea: {
      textArea: {
        cursorPosition: 0,
        insert: (_pos: number, str: string) => {
          insertedText += str;
        }
      }
    }
  };

  // 'i' or 'a' focuses editor without typing character
  handleTextKey(mockRoot, "i");
  assert.equal(notesFocused, true);
  assert.equal(insertedText, "");

  // Any other text key focuses editor AND inserts character
  notesFocused = false;
  handleTextKey(mockRoot, "H");
  assert.equal(notesFocused, true);
  assert.equal(insertedText, "H");
});

test("handleTextKey: 'r' / 'F2' triggers title editing on focused task", () => {
  let startedEditingTaskId: any = null;

  const mockRoot: any = {
    focusSection: "tasks",
    cursorIndex: 0,
    cursorActive: true,
    filteredTodos: [{ id: 42, title: "Sample task", done: false }],
    expandedTaskId: -1,
    expandedSubSection: "header",
    startEditingTask: (id: any) => {
      startedEditingTaskId = id;
    }
  };

  // 1. Pressing 'r' on collapsed task triggers editing
  handleTextKey(mockRoot, "r", TodoStore);
  assert.equal(startedEditingTaskId, 42);

  // 2. While editing, other text keys are ignored
  startedEditingTaskId = null;
  mockRoot.editingTaskId = 42;
  handleTextKey(mockRoot, "j", TodoStore);
  assert.equal(startedEditingTaskId, null);

  // 3. Pressing 'r' while expanded on header triggers editing
  mockRoot.editingTaskId = -1;
  mockRoot.expandedTaskId = 42;
  mockRoot.expandedSubSection = "header";
  handleTextKey(mockRoot, "r", TodoStore);
  assert.equal(startedEditingTaskId, 42);

  // 4. Pressing 'r' while on reminders does not trigger editing
  startedEditingTaskId = null;
  mockRoot.expandedSubSection = "reminders";
  handleTextKey(mockRoot, "r", TodoStore);
  assert.equal(startedEditingTaskId, null);
});

test("handleMove & handleTextKey: navigation respects completed fold collapse", () => {
  const activeTask = { id: 1, title: "Active 1", done: false };
  const doneTask1 = { id: 2, title: "Done 1", done: true };
  const doneTask2 = { id: 3, title: "Done 2", done: true };
  const todos = [activeTask, doneTask1, doneTask2];

  const mockRoot: any = {
    filteredTodos: todos,
    cursorIndex: 0,
    cursorActive: true,
    focusSection: "tasks",
    footerButtonIndex: 0,
    completedFoldOpen: false,
    pendingCompletionIds: [],
    ensureTaskVisible: () => {}
  };

  // 1. Moving down from active task when fold is closed jumps directly to footer
  handleMove(mockRoot, 0, 1, TodoStore);
  assert.equal(mockRoot.focusSection, "footer");
  assert.equal(mockRoot.footerButtonIndex, 0);

  // 2. Moving up from footer when fold is closed lands on last active task (index 0)
  handleMove(mockRoot, 0, -1, TodoStore);
  assert.equal(mockRoot.focusSection, "tasks");
  assert.equal(mockRoot.cursorIndex, 0, "lands on last active task, not folded completed task");

  // 3. 'G' key when fold is closed targets last active task (index 0)
  mockRoot.cursorIndex = 0;
  handleTextKey(mockRoot, "G");
  assert.equal(mockRoot.cursorIndex, 0, "G jumps to last active task when fold is closed");

  // 4. When fold is open, navigation traverses into completed tasks
  mockRoot.completedFoldOpen = true;
  mockRoot.cursorIndex = 0;
  handleMove(mockRoot, 0, 1, TodoStore);
  assert.equal(mockRoot.focusSection, "tasks");
  assert.equal(mockRoot.cursorIndex, 1, "moves into completed task 1");

  handleTextKey(mockRoot, "G");
  assert.equal(mockRoot.cursorIndex, 2, "G jumps to last completed task when fold is open");
});

test("handleActivate & handleReturn: apply dynamic reminder on reminder sub-section", () => {
  let updatedTodoId = -1;
  let updatedFields: any = null;

  const task = { id: 42, title: "Reminder Task", done: false };
  const mockRoot: any = {
    filteredTodos: [task],
    cursorIndex: 0,
    cursorActive: true,
    focusSection: "tasks",
    expandedTaskId: 42,
    expandedSubSection: "reminders",
    expandedReminderIndex: 0, // +30m
    reminderPresets: TodoStore.getReminderPresets(),
    updateTodo: (id: number, fields: any) => {
      updatedTodoId = id;
      updatedFields = fields;
    }
  };

  const before = Date.now();
  handleActivate(mockRoot, TodoStore);
  const after = Date.now();

  assert.equal(updatedTodoId, 42);
  assert.ok(updatedFields && updatedFields.reminder);
  const reminderTime = new Date(updatedFields.reminder).getTime();
  assert.ok(reminderTime >= before + 30 * 60 * 1000 - 500);
  assert.ok(reminderTime <= after + 30 * 60 * 1000 + 500);
});

test("handleActivate: activating Custom reminder pill (index 4) calls openCustomReminderPicker", () => {
  const task = { id: 42, title: "Test", done: false, profile: "personal", reminder: null };
  let openedTask: any = null;
  const mockRoot: any = {
    filteredTodos: [task],
    cursorIndex: 0,
    cursorActive: true,
    focusSection: "tasks",
    expandedTaskId: 42,
    expandedSubSection: "reminders",
    expandedReminderIndex: 4, // Custom... pill (index = presets.length)
    reminderPresets: TodoStore.getReminderPresets(),
    openCustomReminderPicker: (t: any) => {
      openedTask = t;
    },
    updateTodo: () => {
      assert.fail("updateTodo should not be called directly on Custom pill activation");
    }
  };

  handleActivate(mockRoot, TodoStore);
  assert.equal(openedTask, task, "openCustomReminderPicker must be called with selected task");
});

test("handleActivate: when active custom reminder is set, index 0 opens custom reminder picker", () => {
  const task = { id: 42, title: "Test", done: false, profile: "personal", reminder: "2026-10-15T10:00:00.000Z" };
  let openedTask: any = null;
  const mockRoot: any = {
    filteredTodos: [task],
    cursorIndex: 0,
    cursorActive: true,
    focusSection: "tasks",
    expandedTaskId: 42,
    expandedSubSection: "reminders",
    expandedReminderIndex: 0, // Active custom reminder displayed first at index 0
    reminderPresets: TodoStore.getReminderPresets(),
    openCustomReminderPicker: (t: any) => {
      openedTask = t;
    },
    updateTodo: () => {
      assert.fail("updateTodo should not be called when opening picker on index 0");
    }
  };

  handleActivate(mockRoot, TodoStore);
  assert.equal(openedTask, task, "openCustomReminderPicker must be called when activating index 0 with active custom reminder");
});

test("handleActivate: when active custom reminder is set, index 1 activates first preset (+30m)", () => {
  const task = { id: 42, title: "Test", done: false, profile: "personal", reminder: "2026-10-15T10:00:00.000Z" };
  let updatedTodoId: any = null;
  let updatedFields: any = null;
  const mockRoot: any = {
    filteredTodos: [task],
    cursorIndex: 0,
    cursorActive: true,
    focusSection: "tasks",
    expandedTaskId: 42,
    expandedSubSection: "reminders",
    expandedReminderIndex: 1, // Preset 0 (+30m) shifted to visual index 1
    reminderPresets: TodoStore.getReminderPresets(),
    updateTodo: (id: number, fields: any) => {
      updatedTodoId = id;
      updatedFields = fields;
    }
  };

  const before = Date.now();
  handleActivate(mockRoot, TodoStore);
  const after = Date.now();

  assert.equal(updatedTodoId, 42);
  assert.ok(updatedFields && updatedFields.reminder);
  const reminderTime = new Date(updatedFields.reminder).getTime();
  assert.ok(reminderTime >= before + 30 * 60 * 1000 - 500);
  assert.ok(reminderTime <= after + 30 * 60 * 1000 + 500);
});

test("handleActivate: when active custom reminder is set, index 5 clears reminder", () => {
  const task = { id: 42, title: "Test", done: false, profile: "personal", reminder: "2026-10-15T10:00:00.000Z" };
  let updatedTodoId: any = null;
  let updatedFields: any = null;
  const mockRoot: any = {
    filteredTodos: [task],
    cursorIndex: 0,
    cursorActive: true,
    focusSection: "tasks",
    expandedTaskId: 42,
    expandedSubSection: "reminders",
    expandedReminderIndex: 5, // Clear button at index 5
    reminderPresets: TodoStore.getReminderPresets(),
    updateTodo: (id: number, fields: any) => {
      updatedTodoId = id;
      updatedFields = fields;
    }
  };

  handleActivate(mockRoot, TodoStore);
  assert.equal(updatedTodoId, 42);
  assert.deepEqual(updatedFields, { reminder: null }, "activating index 5 must clear reminder");
});

test("multiple reminders: handleMove, handleActivate, and handleDelete in drawer", () => {
  let store = TodoStore.createInitialStore();
  store = TodoStore.addTodo(store, "Multi Rem Task", "Notes", "personal");
  const taskId = store.todos[0].id;
  store = TodoStore.addReminder(store, taskId, "2026-10-24T09:00:00.000Z");
  store = TodoStore.addReminder(store, taskId, "2026-10-25T14:00:00.000Z");

  const task = store.todos[0];
  assert.equal(task.reminders.length, 2);

  let openedPicker = false;
  let savedMsg: string | null = null;
  const mockRoot: any = {
    store: store,
    filteredTodos: [task],
    cursorIndex: 0,
    cursorActive: true,
    focusSection: "tasks",
    expandedTaskId: taskId,
    expandedSubSection: "reminders",
    expandedReminderIndex: 0,
    reminderPresets: TodoStore.getReminderPresets(),
    openCustomReminderPicker: () => {
      openedPicker = true;
    },
    saveStore: (s: any, msg: string) => {
      savedMsg = msg;
      mockRoot.store = s;
    },
    updateTodo: () => {}
  };

  // 1. Activating index 0 (first active reminder) opens picker
  handleActivate(mockRoot, TodoStore);
  assert.equal(openedPicker, true);

  // 2. Activating preset at index 2 (+30m, 2 active reminders + preset 0) adds a third reminder
  mockRoot.expandedReminderIndex = 2; // preset 0
  handleActivate(mockRoot, TodoStore);
  const updatedTask = mockRoot.store.todos[0];
  assert.equal(updatedTask.reminders.length, 3);
  assert.equal(savedMsg, "Add reminder");

  // 3. Deleting active reminder at index 0 via handleDelete removes first reminder
  mockRoot.filteredTodos = [mockRoot.store.todos[0]];
  mockRoot.expandedReminderIndex = 0;
  handleDelete(mockRoot, TodoStore);
  const afterDeleteTask = mockRoot.store.todos[0];
  assert.equal(afterDeleteTask.reminders.length, 2);
  assert.equal(savedMsg, "Remove reminder");

  // 4. Activating Clear All at index (2 active + 4 presets + 1 custom = 7)
  mockRoot.filteredTodos = [mockRoot.store.todos[0]];
  mockRoot.expandedReminderIndex = 7;
  handleActivate(mockRoot, TodoStore);
  const afterClearTask = mockRoot.store.todos[0];
  assert.equal(afterClearTask.reminders.length, 0);
  assert.equal(savedMsg, "Clear reminders");
});

test("handleEscape: closes showReminderPickerModal when open", () => {
  let closed = false;
  const mockRoot: any = {
    showReminderPickerModal: true,
    closeReminderPickerModal: () => {
      closed = true;
      mockRoot.showReminderPickerModal = false;
    }
  };

  const consumed = handleEscape(mockRoot);
  assert.equal(consumed, true, "Escape must be consumed by reminder picker modal");
  assert.equal(closed, true, "closeReminderPickerModal must be invoked");
  assert.equal(mockRoot.showReminderPickerModal, false);
});

test("handleTextKey: 'c' / 'C' triggers startClearHold when available or clearCompleted fallback", () => {
  let clearedFilter: string | null = null;
  let holdStarted = false;
  const mockRoot: any = {
    focusSection: "tasks",
    currentFilter: "work",
    clearCompleted: (filter: string) => {
      clearedFilter = filter;
    }
  };

  // Fallback when startClearHold is not provided
  handleTextKey(mockRoot, "c");
  assert.equal(clearedFilter, "work");

  // Uses startClearHold when provided
  mockRoot.startClearHold = () => {
    holdStarted = true;
  };
  handleTextKey(mockRoot, "c");
  assert.equal(holdStarted, true);
});

test("handleDelete: triggers startDeleteHold when available or removeTodo fallback", () => {
  let removedId: number | null = null;
  let deleteHoldId: number | null = null;
  const mockRoot: any = {
    focusSection: "tasks",
    cursorIndex: 0,
    filteredTodos: [{ id: 42, title: "Test task" }],
    removeTodo: (id: number) => {
      removedId = id;
    }
  };

  // Direct fallback
  handleDelete(mockRoot);
  assert.equal(removedId, 42);

  // Uses startDeleteHold when provided
  mockRoot.startDeleteHold = (id: number) => {
    deleteHoldId = id;
  };
  handleDelete(mockRoot);
  assert.equal(deleteHoldId, 42);
});

test("handleKeyRelease: stops active holds for x, c, and footer action", () => {
  let stopDeleteCalled = false;
  let stopClearCalled = false;
  const mockRoot: any = {
    focusSection: "tasks",
    stopDeleteHold: () => {
      stopDeleteCalled = true;
    },
    stopClearHold: () => {
      stopClearCalled = true;
    }
  };

  handleKeyRelease(mockRoot, "x");
  assert.equal(stopDeleteCalled, true);

  handleKeyRelease(mockRoot, "c");
  assert.equal(stopClearCalled, true);

  stopClearCalled = false;
  mockRoot.focusSection = "footer";
  mockRoot.footerButtonIndex = 0;
  handleKeyRelease(mockRoot, "action");
  assert.equal(stopClearCalled, true);
});

test("footer activation: Space and Enter on button 0 trigger clearCompleted", () => {
  let triggeredIndex = -1;
  const mockRoot: any = {
    focusSection: "footer",
    footerButtonIndex: 0,
    cursorActive: true,
    triggerFooterButton: (idx: number) => {
      triggeredIndex = idx;
    }
  };

  // Space (handleActivate)
  handleActivate(mockRoot, TodoStore);
  assert.equal(triggeredIndex, 0);

  // Enter (handleReturn)
  triggeredIndex = -1;
  handleReturn(mockRoot, TodoStore);
  assert.equal(triggeredIndex, 0);
});

test("search activation & keybindings: '/' triggers search, and catalog lists '/ / Ctrl+F'", () => {
  let searchActivated = false;
  let focusedInput = false;

  const mockRoot: any = {
    focusSection: "tasks",
    cursorActive: true,
    activateSearch: () => {
      searchActivated = true;
    },
    focusInputField: () => {
      focusedInput = true;
    }
  };

  // '/' triggers activateSearch
  handleTextKey(mockRoot, "/");
  assert.equal(searchActivated, true);
  assert.equal(focusedInput, false);

  // 'i' and 'a' still focus new task input
  searchActivated = false;
  handleTextKey(mockRoot, "i");
  assert.equal(focusedInput, true);
  assert.equal(searchActivated, false);

  // Keybindings catalog includes '/ / Ctrl+F'
  const list = getKeybindingsList();
  const searchItem = list.find((item: any) => item.key === "/ / Ctrl+F");
  assert.ok(searchItem, "Catalog must list '/ / Ctrl+F'");
  assert.equal(searchItem.desc, "Search tasks, notes & profiles");
});

test("handleTextKey: '[' and ']' bracket keys cycle profiles left and right", () => {
  let cycledDelta = 0;
  const mockRoot: any = {
    focusSection: "tasks",
    cycleProfileFilter: (dx: number) => {
      cycledDelta = dx;
    }
  };

  handleTextKey(mockRoot, "[", TodoStore);
  assert.equal(cycledDelta, -1, "'[' must trigger cycleProfileFilter(-1)");

  handleTextKey(mockRoot, "]", TodoStore);
  assert.equal(cycledDelta, 1, "']' must trigger cycleProfileFilter(1)");
});

test("handleEscape: two-stage escape for in-panel search", () => {
  let clearedTextCalled = false;
  let closedSearchCalled = false;

  const mockRoot: any = {
    expandedTaskId: -1,
    searchActive: true,
    searchQuery: "auth flow",
    clearSearchText: () => {
      clearedTextCalled = true;
    },
    closeSearch: () => {
      closedSearchCalled = true;
    }
  };

  // Stage 1: non-empty query clears search query
  const res1 = handleEscape(mockRoot);
  assert.equal(res1, true);
  assert.equal(mockRoot.searchQuery, "");
  assert.equal(clearedTextCalled, true);
  assert.equal(closedSearchCalled, false);

  // Stage 2: empty query collapses search bar
  const res2 = handleEscape(mockRoot);
  assert.equal(res2, true);
  assert.equal(closedSearchCalled, true);
});

test("normalizeKey: standardizes key representation and aliases", () => {
  assert.equal(normalizeKey("escape"), "Escape");
  assert.equal(normalizeKey("Esc"), "Escape");
  assert.equal(normalizeKey("space"), "Space");
  assert.equal(normalizeKey("return"), "Return");
  assert.equal(normalizeKey("enter"), "Return");
  assert.equal(normalizeKey("ctrl+f"), "Ctrl+F");
  assert.equal(normalizeKey("control+f"), "Ctrl+F");
  assert.equal(normalizeKey("up"), "Up");
  assert.equal(normalizeKey("down"), "Down");
  assert.equal(normalizeKey("left"), "Left");
  assert.equal(normalizeKey("right"), "Right");
  assert.equal(normalizeKey("o"), "o");
  assert.equal(normalizeKey("O"), "O");
});

test("resolveBindings: defaults match DEFAULT_BINDINGS and fall back safely", () => {
  const resolved = resolveBindings({});
  assert.deepEqual(resolved.bindings.next_task, ["j", "Down"]);
  assert.deepEqual(resolved.bindings.prev_task, ["k", "Up"]);
  assert.deepEqual(resolved.bindings.focus_input, ["i", "a"]);
  assert.deepEqual(resolved.bindings.open_editor, ["e"]);
  assert.deepEqual(resolved.bindings.open_codebase, ["o"]);
  assert.deepEqual(resolved.bindings.copy_task, ["y"]);
  assert.equal(resolved.keyToAction["j"], "next_task");
  assert.equal(resolved.keyToAction["k"], "prev_task");
  assert.equal(resolved.keyToAction["i"], "focus_input");
  assert.equal(resolved.keyToAction["e"], "open_editor");
  assert.equal(resolved.keyToAction["o"], "open_codebase");
  assert.equal(resolved.keyToAction["y"], "copy_task");
});

test("resolveBindings: custom overrides and alias normalization", () => {
  const resolved = resolveBindings({
    open_editor: "o",
    jump_top: ["t", "home"],
    search: "ctrl+s",
    unknown_action: "z"
  });
  assert.deepEqual(resolved.bindings.open_editor, ["o"]);
  assert.deepEqual(resolved.bindings.jump_top, ["t", "Home"]);
  assert.deepEqual(resolved.bindings.search, ["Ctrl+S"]);
  assert.equal(resolved.keyToAction["o"], "open_editor");
  assert.equal(resolved.keyToAction["t"], "jump_top");
  assert.equal(resolved.keyToAction["Home"], "jump_top");
  assert.equal(resolved.keyToAction["Ctrl+S"], "search");
  // Default for unaffected actions remains
  assert.deepEqual(resolved.bindings.next_task, ["j", "Down"]);
});

test("resolveBindings: invariant protection rejects remapping Escape", () => {
  const resolved = resolveBindings({
    open_editor: "Escape",
    delete_task: "esc"
  });
  // Escape must not be bound to open_editor or delete_task
  assert.notEqual(resolved.bindings.open_editor, ["Escape"]);
  assert.notEqual(resolved.bindings.delete_task, ["Escape"]);
  assert.equal(resolved.keyToAction["Escape"], undefined);
});

test("handleTextKey: respects active custom bindings", () => {
  let editorOpened = false;
  let openedTaskId = null;
  const mockRoot: any = {
    focusSection: "tasks",
    cursorIndex: 0,
    filteredTodos: [{ id: 42, title: "Test" }],
    openEditor: (id: any) => {
      editorOpened = true;
      openedTaskId = id;
    }
  };

  const customBindings = resolveBindings({
    open_editor: "o"
  });

  // Default 'e' is no longer bound to open_editor if overridden
  handleTextKey(mockRoot, "e", TodoStore, customBindings);
  assert.equal(editorOpened, false);

  // 'o' triggers openEditor
  handleTextKey(mockRoot, "o", TodoStore, customBindings);
  assert.equal(editorOpened, true);
  assert.equal(openedTaskId, 42);
});

test("getKeybindingsList: formats custom keys in catalog dynamically", () => {
  const customBindings = resolveBindings({
    open_editor: "o",
    next_task: "Down",
    search: "Ctrl+S"
  });

  const list = getKeybindingsList("SUPER + ALT + T", "SUPER + SHIFT + T", customBindings);
  const editorItem = list.find((item: any) => item.desc.includes("todos.json"));
  assert.ok(editorItem);
  assert.equal(editorItem.key, "o");

  const searchItem = list.find((item: any) => item.desc.includes("Search tasks"));
  assert.ok(searchItem);
  assert.ok(searchItem.key.includes("Ctrl+S"));
});



test("task context menu: K opens, j/k navigates, Enter/Space activate, Esc closes, stray keys are swallowed", () => {
  const store = TodoStore.addTodo(TodoStore.defaultStore(), "Menu task", "some notes", "personal", null);
  const task = store.todos[0];

  let activated: string[] = [];
  const mockRoot: any = {
    store,
    filteredTodos: store.todos,
    cursorIndex: 0,
    cursorActive: true,
    mouseMovementDetected: false,
    focusSection: "tasks",
    expandedTaskId: -1,
    expandedViaKeyboard: false,
    expandedSubSection: "header",
    showTaskMenu: false,
    taskMenuIndex: 0,
    taskMenuItems: [],
    openTaskMenu: () => {
      mockRoot.taskMenuItems = getTaskMenuItems(task);
      mockRoot.taskMenuIndex = 0;
      mockRoot.showTaskMenu = true;
    },
    closeTaskMenu: () => { mockRoot.showTaskMenu = false; mockRoot.taskMenuIndex = 0; },
    activateTaskMenuItem: (id?: string) => {
      const action = id || (mockRoot.taskMenuItems[mockRoot.taskMenuIndex] || {}).id;
      activated.push(action);
      mockRoot.showTaskMenu = false;
    }
  };

  // K opens the menu on a focused task.
  handleTextKey(mockRoot, "K", TodoStore);
  assert.equal(mockRoot.showTaskMenu, true);
  assert.ok(mockRoot.taskMenuItems.length >= 4);

  // j/k move the selection and clamp at the ends.
  handleMove(mockRoot, 0, 1, TodoStore);
  assert.equal(mockRoot.taskMenuIndex, 1);
  handleMove(mockRoot, 0, -1, TodoStore);
  handleMove(mockRoot, 0, -1, TodoStore);
  assert.equal(mockRoot.taskMenuIndex, 0, "selection clamps at the top");
  const last = mockRoot.taskMenuItems.length - 1;
  for (let i = 0; i < mockRoot.taskMenuItems.length + 3; i++) handleMove(mockRoot, 0, 1, TodoStore);
  assert.equal(mockRoot.taskMenuIndex, last, "selection clamps at the bottom");

  // Tab / Shift+Tab wrap around the task menu without leaving the menu or
  // changing focusSection behind it.
  let inputFocused = 0;
  mockRoot.focusInputField = () => { inputFocused++; };
  mockRoot.focusSection = "tasks";
  mockRoot.taskMenuIndex = last;
  assert.equal(handleTab(mockRoot, 1, TodoStore), true, "Tab must be consumed while task menu is open");
  assert.equal(mockRoot.taskMenuIndex, 0, "Tab wraps from last menu item back to first");
  assert.equal(mockRoot.focusSection, "tasks", "Tab must not change focusSection behind the open task menu");
  assert.equal(inputFocused, 0, "Tab must not focus input field behind the open task menu");
  assert.equal(handleTab(mockRoot, -1, TodoStore), true, "Shift+Tab must be consumed while task menu is open");
  assert.equal(mockRoot.taskMenuIndex, last, "Shift+Tab wraps from first menu item to last");

  // g / G jump to top / bottom of the task menu.
  handleTextKey(mockRoot, "g", TodoStore);
  assert.equal(mockRoot.taskMenuIndex, 0, "g jumps to first menu item");
  handleTextKey(mockRoot, "G", TodoStore);
  assert.equal(mockRoot.taskMenuIndex, last, "G jumps to last menu item");

  // stepContextMenuIndex clamps when wrap=false and wraps when wrap=true.
  assert.equal(stepContextMenuIndex(0, 5, -1, false), 0);
  assert.equal(stepContextMenuIndex(4, 5, 1, false), 4);
  assert.equal(stepContextMenuIndex(0, 5, -1, true), 4);
  assert.equal(stepContextMenuIndex(4, 5, 1, true), 0);

  // Enter is delivered as return + activate: handleReturn must NOT consume it.
  mockRoot.taskMenuIndex = 0;
  handleReturn(mockRoot, TodoStore);
  assert.equal(mockRoot.showTaskMenu, true, "handleReturn must leave the menu open for handleActivate");
  assert.equal(activated.length, 0);
  handleActivate(mockRoot, TodoStore);
  assert.deepEqual(activated, ["copy_llm"]);
  assert.equal(mockRoot.showTaskMenu, false, "activation closes the menu");

  // y runs copy-for-LLM directly.
  handleTextKey(mockRoot, "K", TodoStore);
  handleTextKey(mockRoot, "y", TodoStore);
  assert.deepEqual(activated, ["copy_llm", "copy_llm"]);

  // Stray printable keys are swallowed, not routed to task navigation.
  handleTextKey(mockRoot, "K", TodoStore);
  mockRoot.focusSection = "tasks";
  handleTextKey(mockRoot, "z", TodoStore);
  assert.equal(mockRoot.showTaskMenu, true, "an unknown key must not close or act on the menu");

  // Esc closes the menu first.
  assert.equal(handleEscape(mockRoot), true);
  assert.equal(mockRoot.showTaskMenu, false);

  // x is routed through handleDelete while the menu is open.
  mockRoot.showTaskMenu = true;
  mockRoot.taskMenuItems = getTaskMenuItems(task);
  handleDelete(mockRoot);
  assert.equal(activated[activated.length - 1], "delete_task");
  assert.equal(mockRoot.showTaskMenu, false);
});

test("task context menu: getTaskMenuItems adapts to the task and taskMenuActionForKey maps keys", () => {
  const bare = getTaskMenuItems({ title: "Bare", description: "", location: null });
  const ids = bare.map((i: any) => i.id);
  assert.ok(ids.includes("copy_llm"));
  assert.ok(ids.includes("edit_task"));
  assert.ok(ids.includes("edit_title"));
  assert.ok(ids.includes("delete_task"));
  assert.ok(!ids.includes("copy_notes"), "no notes -> no copy-notes item");
  assert.ok(!ids.includes("open_codebase"), "no local path -> no open-codebase item");

  const rich = getTaskMenuItems({ title: "Rich", description: "notes", location: { localPath: "/tmp/x" } });
  const richIds = rich.map((i: any) => i.id);
  assert.ok(richIds.includes("copy_notes"));
  assert.ok(richIds.includes("open_codebase"));
  const openCodebaseItem = rich.find((i: any) => i.id === "open_codebase");
  assert.equal(openCodebaseItem?.icon, "󰅩", "open_codebase uses code braces glyph distinct from pen/notes");

  const editItem = bare.find((i: any) => i.id === "edit_title");
  assert.equal(editItem?.shortcut, "r");
  const editTaskItem = bare.find((i: any) => i.id === "edit_task");
  assert.equal(editTaskItem?.shortcut, "e");

  assert.equal(taskMenuActionForKey("y"), "copy_llm");
  assert.equal(taskMenuActionForKey("T"), "copy_title");
  assert.equal(taskMenuActionForKey("n"), "copy_notes");
  assert.equal(taskMenuActionForKey("o"), "open_codebase");
  assert.equal(taskMenuActionForKey("e"), "edit_task");
  assert.equal(taskMenuActionForKey("r"), "edit_title");
  assert.equal(taskMenuActionForKey("x"), "delete_task");
  assert.equal(taskMenuActionForKey("z"), null);
});

test("task context menu: K is a documented default action that does not collide with existing keys", () => {
  assert.deepEqual(DEFAULT_BINDINGS.task_menu, ["K"]);
  // resolveBindings must keep uppercase K distinct from lowercase k.
  const resolved = resolveBindings({});
  assert.equal(resolved.keyToAction["K"], "task_menu");
  assert.equal(resolved.keyToAction["k"], "prev_task");

  const list = getKeybindingsList("SUPER+ALT+T", "SUPER+SHIFT+T", resolved);
  const menuItem = list.find((item: any) => item.desc.includes("context menu"));
  assert.ok(menuItem, "the help catalog must document the task menu action");
  assert.ok(menuItem.key.includes("K"));
});

test("archive context menu: items adapt to the task and keys map to actions", () => {
  const bare = getArchiveMenuItems({ title: "Bare", description: "" });
  const ids = bare.map((i: any) => i.id);
  assert.ok(ids.includes("restore"));
  assert.ok(ids.includes("copy_llm"));
  assert.ok(ids.includes("delete_permanent"));
  assert.ok(!ids.includes("copy_notes"), "no notes -> no copy-notes item");
  const del = bare.find((i: any) => i.id === "delete_permanent");
  assert.equal(del.hold, true, "permanent delete must be a hold-to-confirm item");

  const rich = getArchiveMenuItems({ title: "Rich", description: "notes" });
  assert.ok(rich.map((i: any) => i.id).includes("copy_notes"));

  assert.equal(archiveMenuActionForKey("r"), "restore");
  assert.equal(archiveMenuActionForKey("y"), "copy_llm");
  assert.equal(archiveMenuActionForKey("T"), "copy_title");
  assert.equal(archiveMenuActionForKey("n"), "copy_notes");
  assert.equal(archiveMenuActionForKey("e"), "open_file");
  assert.equal(archiveMenuActionForKey("x"), "delete_permanent");
  assert.equal(archiveMenuActionForKey("z"), null);
});

test("task menu hold: Enter/x/release route through the menu hold instead of deleting at once", () => {
  let activated = 0;
  let startedSelected = 0;
  let startedFor: string[] = [];
  let stopped = 0;

  const mockRoot: any = {
    store: TodoStore.defaultStore(),
    filteredTodos: [{ id: 7, title: "T", done: false, profile: "personal" }],
    cursorIndex: 0,
    cursorActive: true,
    mouseMovementDetected: false,
    focusSection: "tasks",
    expandedTaskId: -1,
    expandedSubSection: "header",
    showTaskMenu: true,
    taskMenuIndex: 1,
    taskMenuItems: [
      { id: "copy_llm", hold: false },
      { id: "delete_task", hold: true }
    ],
    taskMenu: {
      startSelectedHold: () => { startedSelected++; return true; },
      startHoldFor: (id: string) => { startedFor.push(id); return id === "delete_task"; },
      stopHold: () => { stopped++; }
    },
    activateTaskMenuItem: () => { activated++; }
  };

  // Enter on a hold item charges it (does not activate).
  handleActivate(mockRoot, TodoStore);
  assert.equal(startedSelected, 1);
  assert.equal(activated, 0);

  // x targets delete and charges the hold.
  handleDelete(mockRoot);
  assert.deepEqual(startedFor, ["delete_task"]);
  assert.equal(activated, 0);

  // Release stops the hold.
  handleKeyRelease(mockRoot, "action");
  assert.equal(stopped, 1);

  // A non-hold selected item still activates normally.
  mockRoot.taskMenuItems = [{ id: "copy_llm", hold: false }];
  mockRoot.taskMenuIndex = 0;
  mockRoot.taskMenu.startSelectedHold = () => false;
  handleActivate(mockRoot, TodoStore);
  assert.equal(activated, 1);
});

test("handleTextKey: 'y' / copy_task triggers copySelectedTask on focused task", () => {
  let copied = false;
  const mockRoot: any = {
    focusSection: "tasks",
    copySelectedTask: () => {
      copied = true;
    }
  };

  handleTextKey(mockRoot, "y", TodoStore);
  assert.equal(copied, true);

  // If focusSection is not tasks, does not trigger
  copied = false;
  mockRoot.focusSection = "input";
  handleTextKey(mockRoot, "y", TodoStore);
  assert.equal(copied, false);
});

test("handleTextKey: 'o' / open_codebase triggers openCodebase on focused task with local path", () => {
  let openedTask: any = null;
  const mockRoot: any = {
    focusSection: "tasks",
    cursorIndex: 0,
    filteredTodos: [
      { id: 1, title: "Repo Task", location: { localPath: "~/Work/tries/omarchy-todo" } },
      { id: 2, title: "No Repo Task" }
    ],
    openCodebase: (task: any) => {
      openedTask = task;
    }
  };

  // 'o' on task with localPath triggers openCodebase
  handleTextKey(mockRoot, "o", TodoStore);
  assert.equal(openedTask?.id, 1);

  // 'o' on task without localPath does not trigger openCodebase
  openedTask = null;
  mockRoot.cursorIndex = 1;
  handleTextKey(mockRoot, "o", TodoStore);
  assert.equal(openedTask, null);

  // 'o' when focusSection is not tasks does not trigger openCodebase
  mockRoot.cursorIndex = 0;
  mockRoot.focusSection = "input";
  handleTextKey(mockRoot, "o", TodoStore);
  assert.equal(openedTask, null);
});

test("Tag and Profile Search Chips: navigation, activation, autocompletion trigger, and deletion", () => {
  const store = TodoStore.defaultStore();
  const storeWithTags = TodoStore.addTodo(store, "Test Task with Tags #work #ui #bug", "", "work");
  const task = storeWithTags.todos[0];
  assert.deepEqual(task.tags, ["ui", "bug"]);

  let openedSearchMode: string | null = null;
  let openedTaskId: any = null;
  let removedTag: string | null = null;
  let updatedTodoFields: any = null;

  const mockRoot: any = {
    store: storeWithTags,
    filteredTodos: [task],
    cursorIndex: 0,
    focusSection: "tasks",
    expandedTaskId: task.id,
    expandedViaKeyboard: true,
    expandedSubSection: "profiles",
    expandedProfileIndex: 0,
    expandedTagIndex: -1,
    activeSearchTaskId: null,
    activeSearchMode: "",
    openTaskSearch: (id: any, mode: string) => {
      openedTaskId = id;
      openedSearchMode = mode;
      mockRoot.activeSearchTaskId = id;
      mockRoot.activeSearchMode = mode;
    },
    closeTaskSearch: () => {
      mockRoot.activeSearchTaskId = null;
      mockRoot.activeSearchMode = "";
    },
    removeTagFromTask: (id: any, tag: string) => {
      removedTag = tag;
    },
    updateTodo: (id: any, fields: any) => {
      updatedTodoFields = fields;
    }
  };

  // 1. In profiles: lateral left moves from index 0 to -1 (Search Chip)
  handleMove(mockRoot, -1, 0, TodoStore);
  assert.equal(mockRoot.expandedProfileIndex, -1, "Profile search chip is focused at index -1");

  // Activating at -1 opens profile search
  handleActivate(mockRoot, TodoStore);
  assert.equal(openedTaskId, task.id);
  assert.equal(openedSearchMode, "profile");

  // Escape dismisses task search
  const escHandled = handleEscape(mockRoot);
  assert.equal(escHandled, true);
  assert.equal(mockRoot.activeSearchTaskId, null);
  assert.equal(mockRoot.activeSearchMode, "");

  // Lateral right moves back to profile index 0
  handleMove(mockRoot, 1, 0, TodoStore);
  assert.equal(mockRoot.expandedProfileIndex, 0);

  // Pressing '/' on profiles opens profile search
  openedSearchMode = null;
  handleTextKey(mockRoot, "/", TodoStore);
  assert.equal(openedSearchMode, "profile");
  handleEscape(mockRoot);

  // 2. Down to tags sub-section
  handleMove(mockRoot, 0, 1, TodoStore);
  assert.equal(mockRoot.expandedSubSection, "tags");
  assert.equal(mockRoot.expandedTagIndex, -1, "Tags start on search chip at index -1");

  // Activating at -1 opens tag search
  openedSearchMode = null;
  handleActivate(mockRoot, TodoStore);
  assert.equal(openedSearchMode, "tag");
  handleEscape(mockRoot);

  // Lateral right navigates into existing tags (index 0: 'ui', index 1: 'bug')
  handleMove(mockRoot, 1, 0, TodoStore);
  assert.equal(mockRoot.expandedTagIndex, 0);

  // Pressing Delete / x on tag removes the tag
  handleDelete(mockRoot);
  assert.equal(removedTag, "ui");

  // Pressing '/' on tags opens tag search
  openedSearchMode = null;
  handleTextKey(mockRoot, "/", TodoStore);
  assert.equal(openedSearchMode, "tag");
});

test("closeTaskSearch: resets search state and requests focus return to keycatcher", () => {
  let focusReturned = false;
  const mockRoot: any = {
    activeSearchTaskId: 101,
    activeSearchMode: "tag",
    returnFocusRequested: () => {
      focusReturned = true;
    },
    closeTaskSearch: function () {
      this.activeSearchTaskId = null;
      this.activeSearchMode = "";
      this.returnFocusRequested();
    }
  };

  mockRoot.closeTaskSearch();
  assert.equal(mockRoot.activeSearchTaskId, null);
  assert.equal(mockRoot.activeSearchMode, "");
  assert.equal(focusReturned, true, "returnFocusRequested must be called on search close");
});

test("Keybindings Invariant: exhaustive execution test for all 21 DEFAULT_BINDINGS actions (default keys & custom remap)", () => {
  function createMock(overrides: any = {}) {
    return {
      focusSection: "tasks",
      cursorIndex: 0,
      cursorActive: true,
      mouseMovementDetected: false,
      expandedTaskId: -1,
      expandedViaKeyboard: false,
      expandedSubSection: "header",
      showKeyHelp: false,
      showGitModal: false,
      filteredTodos: [
        { id: 10, title: "Task 1", location: { localPath: "/tmp" } },
        { id: 20, title: "Task 2" },
        { id: 30, title: "Task 3" }
      ],
      store: TodoStore.defaultStore(),
      ...overrides
    };
  }

  // 1. help (?)
  {
    const r = createMock();
    handleTextKey(r, "?", TodoStore);
    assert.equal(r.showKeyHelp, true, "help default ?");
    const c = resolveBindings({ help: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(r.showKeyHelp, false, "help remap F9");
  }

  // 2. git_undo (u)
  {
    const r = createMock();
    handleTextKey(r, "u", TodoStore);
    assert.equal(r.showGitModal, true, "git_undo default u");
    const c = resolveBindings({ git_undo: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(r.showGitModal, false, "git_undo remap F9");
  }

  // 3. edit_title (r, F2)
  {
    let edited: any = null;
    const r = createMock({ startEditingTask: (id: any) => { edited = id; } });
    handleTextKey(r, "r", TodoStore);
    assert.equal(edited, 10, "edit_title default r");
    edited = null;
    handleTextKey(r, "F2", TodoStore);
    assert.equal(edited, 10, "edit_title default F2");
    edited = null;
    const c = resolveBindings({ edit_title: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(edited, 10, "edit_title remap F9");
  }

  // 4. copy_task (y)
  {
    let copied = false;
    const r = createMock({ copySelectedTask: () => { copied = true; } });
    handleTextKey(r, "y", TodoStore);
    assert.equal(copied, true, "copy_task default y");
    copied = false;
    const c = resolveBindings({ copy_task: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(copied, true, "copy_task remap F9");
  }

  // 5. open_codebase (o)
  {
    let opened: any = null;
    const r = createMock({ openCodebase: (t: any) => { opened = t; } });
    handleTextKey(r, "o", TodoStore);
    assert.equal(opened?.id, 10, "open_codebase default o");
    opened = null;
    const c = resolveBindings({ open_codebase: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(opened?.id, 10, "open_codebase remap F9");
  }

  // 6. delete_task (x)
  {
    let deleted: any = null;
    const r = createMock({ startDeleteHold: (id: any) => { deleted = id; } });
    handleTextKey(r, "x", TodoStore);
    assert.equal(deleted, 10, "delete_task default x");
    deleted = null;
    const c = resolveBindings({ delete_task: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(deleted, 10, "delete_task remap F9");
  }

  // 7. toggle_done (Space)
  {
    let toggled: any = null;
    const r = createMock({ toggleTodo: (id: any) => { toggled = id; } });
    handleTextKey(r, "Space", TodoStore);
    assert.equal(toggled, 10, "toggle_done default Space");
    toggled = null;
    const c = resolveBindings({ toggle_done: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(toggled, 10, "toggle_done remap F9");
  }

  // 8. toggle_expand (Return)
  {
    const r = createMock();
    handleTextKey(r, "Return", TodoStore);
    assert.equal(r.expandedTaskId, 10, "toggle_expand default Return");
    const c = resolveBindings({ toggle_expand: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(r.expandedTaskId, -1, "toggle_expand remap F9");
  }

  // 9. next_task (j, Down)
  {
    const r = createMock({ cursorIndex: 0 });
    handleTextKey(r, "j", TodoStore);
    assert.equal(r.cursorIndex, 1, "next_task default j");
    handleTextKey(r, "Down", TodoStore);
    assert.equal(r.cursorIndex, 2, "next_task default Down");
    const c = resolveBindings({ next_task: "F9" });
    r.cursorIndex = 0;
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(r.cursorIndex, 1, "next_task remap F9");
  }

  // 10. prev_task (k, Up)
  {
    const r = createMock({ cursorIndex: 2 });
    handleTextKey(r, "k", TodoStore);
    assert.equal(r.cursorIndex, 1, "prev_task default k");
    handleTextKey(r, "Up", TodoStore);
    assert.equal(r.cursorIndex, 0, "prev_task default Up");
    const c = resolveBindings({ prev_task: "F9" });
    r.cursorIndex = 2;
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(r.cursorIndex, 1, "prev_task remap F9");
  }

  // 11. cycle_left (h, Left) — footer has 2 buttons (0: Clear, 1: Quick Add)
  {
    const r = createMock({ focusSection: "footer", footerButtonIndex: 1 });
    handleTextKey(r, "h", TodoStore);
    assert.equal(r.footerButtonIndex, 0, "cycle_left default h");
    handleTextKey(r, "Left", TodoStore);
    assert.equal(r.footerButtonIndex, 0, "cycle_left clamps at 0");
    r.footerButtonIndex = 1;
    handleTextKey(r, "Left", TodoStore);
    assert.equal(r.footerButtonIndex, 0, "cycle_left default Left");
    r.footerButtonIndex = 1;
    const c = resolveBindings({ cycle_left: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(r.footerButtonIndex, 0, "cycle_left remap F9");
  }

  // 12. cycle_right (l, Right) — footer has 2 buttons (0: Clear, 1: Quick Add)
  {
    const r = createMock({ focusSection: "footer", footerButtonIndex: 0 });
    handleTextKey(r, "l", TodoStore);
    assert.equal(r.footerButtonIndex, 1, "cycle_right default l");
    handleTextKey(r, "Right", TodoStore);
    assert.equal(r.footerButtonIndex, 1, "cycle_right clamps at 1");
    r.footerButtonIndex = 0;
    handleTextKey(r, "Right", TodoStore);
    assert.equal(r.footerButtonIndex, 1, "cycle_right default Right");
    r.footerButtonIndex = 0;
    const c = resolveBindings({ cycle_right: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(r.footerButtonIndex, 1, "cycle_right remap F9");
  }

  // 13. jump_top (g)
  {
    const r = createMock({ cursorIndex: 2 });
    handleTextKey(r, "g", TodoStore);
    assert.equal(r.cursorIndex, 0, "jump_top default g");
    r.cursorIndex = 2;
    const c = resolveBindings({ jump_top: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(r.cursorIndex, 0, "jump_top remap F9");
  }

  // 14. jump_bottom (G)
  {
    const r = createMock({ cursorIndex: 0 });
    handleTextKey(r, "G", TodoStore);
    assert.equal(r.cursorIndex, 2, "jump_bottom default G");
    r.cursorIndex = 0;
    const c = resolveBindings({ jump_bottom: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(r.cursorIndex, 2, "jump_bottom remap F9");
  }

  // 15. task_menu (K)
  {
    let menu = false;
    const r = createMock({ openTaskMenu: () => { menu = true; } });
    handleTextKey(r, "K", TodoStore);
    assert.equal(menu, true, "task_menu default K");
    menu = false;
    const c = resolveBindings({ task_menu: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(menu, true, "task_menu remap F9");
  }

  // 16. open_editor (e)
  {
    let editId: any = null;
    const r = createMock({ openEditor: (id: any) => { editId = id; } });
    handleTextKey(r, "e", TodoStore);
    assert.equal(editId, 10, "open_editor default e");
    editId = null;
    const c = resolveBindings({ open_editor: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(editId, 10, "open_editor remap F9");
  }

  // 17. clear_completed (c)
  {
    let cleared = false;
    const r = createMock({ startClearHold: () => { cleared = true; } });
    handleTextKey(r, "c", TodoStore);
    assert.equal(cleared, true, "clear_completed default c");
    cleared = false;
    const c = resolveBindings({ clear_completed: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(cleared, true, "clear_completed remap F9");
  }

  // 18. open_archive (d)
  {
    let archive = false;
    const r = createMock({ openArchiveModal: () => { archive = true; } });
    handleTextKey(r, "d", TodoStore);
    assert.equal(archive, true, "open_archive default d");
    archive = false;
    const c = resolveBindings({ open_archive: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(archive, true, "open_archive remap F9");
  }

  // 19. focus_input (i, a)
  {
    let input = false;
    const r = createMock({ focusInputField: () => { input = true; } });
    handleTextKey(r, "i", TodoStore);
    assert.equal(r.focusSection, "input", "focus_input section via i");
    assert.equal(input, true, "focus_input default i");
    r.focusSection = "tasks";
    input = false;
    handleTextKey(r, "a", TodoStore);
    assert.equal(r.focusSection, "input", "focus_input section via a");
    assert.equal(input, true, "focus_input default a");
    r.focusSection = "tasks";
    input = false;
    const c = resolveBindings({ focus_input: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(r.focusSection, "input");
    assert.equal(input, true, "focus_input remap F9");
  }

  // 20. search (/)
  {
    let searched = false;
    const r = createMock({ activateSearch: () => { searched = true; } });
    handleTextKey(r, "/", TodoStore);
    assert.equal(searched, true, "search default /");
    searched = false;
    const c = resolveBindings({ search: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(searched, true, "search remap F9");
  }

  // 21. quick_add (A)
  {
    let qa = false;
    const r = createMock({ openQuickAdd: () => { qa = true; } });
    handleTextKey(r, "A", TodoStore);
    assert.equal(qa, true, "quick_add default A");
    qa = false;
    const c = resolveBindings({ quick_add: "F9" });
    handleTextKey(r, "F9", TodoStore, c);
    assert.equal(qa, true, "quick_add remap F9");
  }
});

test("Keybindings Invariant: context menu shortcuts (TASK_MENU_ITEMS) execution and key swallowing", () => {
  let activated: string | null = null;
  let closed = false;
  let deleted = false;
  const mockRoot: any = {
    showTaskMenu: true,
    closeTaskMenu: () => { closed = true; },
    activateTaskMenuItem: (action: string) => { activated = action; },
    taskMenu: {
      startHoldFor: (action: string) => {
        if (action === "delete_task") { deleted = true; return true; }
        return false;
      }
    },
    cursorIndex: 0,
    filteredTodos: [{ id: 1 }],
    focusSection: "tasks"
  };

  handleTextKey(mockRoot, "y", TodoStore);
  assert.equal(activated, "copy_llm");

  handleTextKey(mockRoot, "t", TodoStore);
  assert.equal(activated, "copy_title");

  handleTextKey(mockRoot, "n", TodoStore);
  assert.equal(activated, "copy_notes");

  handleTextKey(mockRoot, "o", TodoStore);
  assert.equal(activated, "open_codebase");

  handleTextKey(mockRoot, "e", TodoStore);
  assert.equal(activated, "edit_task");

  handleTextKey(mockRoot, "r", TodoStore);
  assert.equal(activated, "edit_title");

  handleTextKey(mockRoot, "x", TodoStore);
  assert.equal(deleted, true);

  handleTextKey(mockRoot, "q", TodoStore);
  assert.equal(closed, true);

  // Stray keys swallowed when context menu is open
  activated = null;
  handleTextKey(mockRoot, "j", TodoStore);
  assert.equal(activated, null);
  assert.equal(mockRoot.cursorIndex, 0);
});

test("getDeletedMenuItems: exposes Trash actions and omits permanent delete for immutable Git-history items", () => {
  const trashWithNotes = { id: 1, title: "Trashed", description: "notes here", deletedAt: 1000 };
  const trashItems = getDeletedMenuItems(trashWithNotes);
  assert.deepEqual(
    trashItems.map((i: any) => i.id),
    ["restore", "copy_llm", "copy_title", "copy_notes", "open_file", "delete_permanent"]
  );
  assert.equal(trashItems.find((i: any) => i.id === "delete_permanent")!.hold, true);

  const trashNoNotes = { id: 2, title: "No notes", description: "", deletedAt: 1000 };
  assert.equal(getDeletedMenuItems(trashNoNotes).some((i: any) => i.id === "copy_notes"), false);

  const gitHistoryTask = { id: 3, title: "Old git delete", description: "details", deletedSource: "git", deletedInShortHash: "abc1234" };
  const gitItems = getDeletedMenuItems(gitHistoryTask);
  assert.deepEqual(gitItems.map((i: any) => i.id), ["restore", "copy_llm", "copy_title", "copy_notes"]);
  assert.equal(gitItems[0].label, "Recover from git history");
});
