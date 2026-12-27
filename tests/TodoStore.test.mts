import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const TodoStore = require("../TodoStore.js");

const {
  CURRENT_SCHEMA_VERSION,
  CURRENT_ARCHIVE_VERSION,
  defaultStore,
  cleanProfileName,
  normalizeTask,
  normalizeLocation,
  normalize,
  parseTitleAndProfile,
  parseTaskInput,
  cloneStore,
  cloneTask,
  addTodo,
  toggleTodo,
  removeTodo,
  getTaskById,
  updateTodo,
  addProfile,
  removeProfile,
  clearCompleted,
  getPendingCount,
  getPendingCountsByProfile,
  getFilteredTodos,
  compareTasks,
  getSortedProfiles,
  isList,
  getEffectiveReminders,
  isTaskDueToday,
  getDueDateState,
  getReminderChipState,
  formatReminderTooltip,
  isOverdue,
  pendingReminders,
  formatReminder,
  formatDueDate,
  formatReminderBadge,
  getDueDatePresets,
  addReminder,
  removeReminder,
  clearReminders,
  setDueDate,
  clearDueDate,
  markReminderNotified,
  getProfileGlyph,
  setProfileIcon,
  getProfileIcons,
  PROFILE_ICON_CATALOG,
  ALL_GLYPHS_CATALOG,
  getRecentIcons,
  searchIconCatalog,
  getReminderPresets,
  computePresetReminder,
  formatCustomPreview,
  parseCustomReminder,
  parseCustomDate,
  getLocaleDateOrder,
  getMonthName,
  normalizeArchive,
  normalizeDeletedTask,
  softDeleteTodo,
  getDeletedCount,
  getDeletedTasks,
  filterDeletedTasks,
  restoreDeleted,
  purgeDeleted,
  archiveCompleted,
  getArchivedCount,
  getArchivedTasks,
  filterArchivedTasks,
  unarchive,
  purgeArchived,
  reconcileArchive,
  formatTaskForLLM,
  formatKeybind,
  formatRelativeDiff,
  getTaskUrgencyBreakdown,
  getArdoiseIconState,
  ardoiseIconStateForKey,
  makeProgressBar,
  markTasksNotified,
  capitalizeTitle,
  mergeStores,
  mergeArchives,
  filterMissingTasks,
  searchProfiles,
  getAllTags,
  searchTags,
  getTagCounts,
  invalidateTagCache,
  resolveDefaultProfile,
  isSensitiveContextPath,
  getContextKey,
  normalizeContextProfiles,
  recordContextProfile,
  CURRENT_RELEASE_VERSION,
  RELEASE_HIGHLIGHTS,
  getTutorialTasks,
  createInitialStore,
  seedTutorialTasks,
  hasNewRelease,
  markReleaseSeen,
  resetReleaseHighlights,
  getIpcHelp,
  parseColorComponents,
  getRelativeLuminance,
  getContrastRatio,
  rgbToHex,
  getReadableSecondary
} = TodoStore;

test("defaultStore: initializes schema v1 default structure", () => {
  const store = defaultStore();
  assert.equal(store.version, 1);
  assert.equal(store.activeProfile, "personal");
  assert.deepEqual(store.profiles, ["personal", "work"]);
  assert.deepEqual(store.todos, []);
});

test("cleanProfileName: handles formatting and aliases", () => {
  assert.equal(cleanProfileName("Work"), "work");
  assert.equal(cleanProfileName("#Work"), "work");
  assert.equal(cleanProfileName("##study_plan!"), "study_plan");
  assert.equal(cleanProfileName("perso"), "personal");
  assert.equal(cleanProfileName("#perso"), "personal");
  assert.equal(cleanProfileName(""), "personal");
  assert.equal(cleanProfileName(null), "personal");
  assert.equal(cleanProfileName(undefined), "personal");
});

test("parseTitleAndProfile: parses hashtag syntax and preserves title", () => {
  // Hashtag at start
  const res1 = parseTitleAndProfile("#work Review pull request", "personal");
  assert.equal(res1.title, "Review pull request");
  assert.equal(res1.profile, "work");

  // Hashtag at end
  const res2 = parseTitleAndProfile("Buy milk #shopping", "personal");
  assert.equal(res2.title, "Buy milk");
  assert.equal(res2.profile, "shopping");

  // Hashtag with space (# work)
  const res3 = parseTitleAndProfile("# work Clean room", "personal");
  assert.equal(res3.title, "Clean room");
  assert.equal(res3.profile, "work");

  // Perso alias mapping
  const res4 = parseTitleAndProfile("#perso Workout routine", "work");
  assert.equal(res4.title, "Workout routine");
  assert.equal(res4.profile, "personal");

  // No hashtag: falls back to default profile
  const res5 = parseTitleAndProfile("Simple task", "work");
  assert.equal(res5.title, "Simple task");
  assert.equal(res5.profile, "work");
});

test("addTodo: adds task and updates profiles dynamically", () => {
  let store = defaultStore();
  store = addTodo(store, "Call bank #finances", "urgent notes", null, null);

  assert.equal(store.todos.length, 1);
  const task = store.todos[0];
  assert.equal(task.title, "Call bank");
  assert.equal(task.description, "urgent notes");
  assert.equal(task.profile, "finances");
  assert.equal(task.done, false);
  assert.ok(store.profiles.includes("finances"));

  // Ignores empty title
  const store2 = addTodo(store, "   ", "", null, null);
  assert.equal(store2.todos.length, 1);
});

test("toggleTodo: toggles done status and manages reminder notification reset", () => {
  let store = defaultStore();
  const futureReminder = new Date(Date.now() + 3600000).toISOString();
  store = addTodo(store, "Meeting", "", "work", futureReminder);
  const taskId = store.todos[0].id;

  // Mark task as done
  store = toggleTodo(store, taskId);
  assert.equal(store.todos[0].done, true);

  // Mark task as undone: future reminder should reset notified to false
  store.todos[0].notified = true;
  store = toggleTodo(store, taskId);
  assert.equal(store.todos[0].done, false);
  assert.equal(store.todos[0].notified, false);
});

test("removeTodo: removes task by id", () => {
  let store = defaultStore();
  store = addTodo(store, "Task 1", "", "personal", null);
  store = addTodo(store, "Task 2", "", "personal", null);
  assert.equal(store.todos.length, 2);

  const idToRemove = store.todos[0].id;
  store = removeTodo(store, idToRemove);
  assert.equal(store.todos.length, 1);
  assert.equal(store.todos[0].title, "Task 1");
});

test("updateTodo: edits task properties and updates profile if changed", () => {
  let store = defaultStore();
  store = addTodo(store, "Original title", "Original desc", "personal", null);
  const taskId = store.todos[0].id;

  store = updateTodo(store, taskId, {
    title: "Updated title",
    description: "New desc",
    profile: "work",
    reminder: "2026-10-01T10:00:00Z"
  });

  const updated = store.todos[0];
  assert.equal(updated.title, "Updated title");
  assert.equal(updated.description, "New desc");
  assert.equal(updated.profile, "work");
  assert.equal(updated.reminder, "2026-10-01T10:00:00Z");
  assert.equal(updated.notified, false);
});

test("updateTodo: title editing validates non-empty and parses embedded hashtags", () => {
  let store = defaultStore();
  store = addTodo(store, "Original title", "Notes", "personal", null);
  const taskId = store.todos[0].id;

  // 1. Empty or whitespace title is rejected (preserves existing title)
  store = updateTodo(store, taskId, { title: "   " });
  assert.equal(store.todos[0].title, "Original title");

  // 2. Simple title rename with trimming and capitalization
  store = updateTodo(store, taskId, { title: "  renamed task title  " });
  assert.equal(store.todos[0].title, "Renamed task title");

  // 3. Embedded hashtag in title renames title and updates profile
  store = updateTodo(store, taskId, { title: "#projects Build widget" });
  assert.equal(store.todos[0].title, "Build widget");
  assert.equal(store.todos[0].profile, "projects");
  assert.ok(store.profiles.includes("projects"));

  // 4. Embedded repo and tags in title
  store = updateTodo(store, taskId, { title: "#projects/my-repo Fix bug" });
  assert.equal(store.todos[0].title, "Fix bug");
  assert.equal(store.todos[0].profile, "projects");
  assert.equal(store.todos[0].repo, "my-repo");
});

test("addProfile & removeProfile: profile lifecycle and protected personal default", () => {
  let store = defaultStore();
  store = addProfile(store, "travel");
  assert.ok(store.profiles.includes("travel"));

  store = addTodo(store, "Pack bags", "", "travel", null);
  store.activeProfile = "travel";

  // Removing "travel" reassigns tasks and activeProfile to "personal"
  store = removeProfile(store, "travel");
  assert.ok(!store.profiles.includes("travel"));
  assert.equal(store.todos[0].profile, "personal");
  assert.equal(store.activeProfile, "personal");

  // Attempting to remove "personal" is blocked
  store = removeProfile(store, "personal");
  assert.ok(store.profiles.includes("personal"));

  // Attempting to add reserved "all" as a profile is rejected
  store = addProfile(store, "all");
  assert.ok(!store.profiles.includes("all"));

  // getSortedProfiles never includes "all"
  assert.ok(!getSortedProfiles(store, false).includes("all"));
  assert.ok(!getSortedProfiles(store, true).includes("all"));
});

test("clearCompleted: clears completed tasks per profile or all", () => {
  let store = defaultStore();
  store = addTodo(store, "Task 1", "", "personal", null);
  store = addTodo(store, "Task 2", "", "work", null);
  store = toggleTodo(store, store.todos[0].id); // Task 2 done (work)
  store = toggleTodo(store, store.todos[1].id); // Task 1 done (personal)

  // Clear only personal
  store = clearCompleted(store, "personal");
  assert.equal(store.todos.length, 1);
  assert.equal(store.todos[0].profile, "work");

  // Clear all
  store = clearCompleted(store, "all");
  assert.equal(store.todos.length, 0);
});

test("getPendingCount & getFilteredTodos: counts and filters tasks correctly", () => {
  let store = defaultStore();
  store = addTodo(store, "Personal task 1", "", "personal", null);
  store = addTodo(store, "Personal task 2", "", "personal", null);
  store = addTodo(store, "Work task 1", "", "work", null);

  // Complete one personal task
  store = toggleTodo(store, store.todos[1].id);

  assert.equal(getPendingCount(store, "all"), 2);
  assert.equal(getPendingCount(store, "personal"), 1);
  assert.equal(getPendingCount(store, "work"), 1);

  assert.equal(getFilteredTodos(store, "all").length, 3);
  assert.equal(getFilteredTodos(store, "personal").length, 2);
  assert.equal(getFilteredTodos(store, "work").length, 1);
});

test("pendingReminders: triggers only for due, unnotified, incomplete tasks", () => {
  let store = defaultStore();
  const pastReminder = new Date(Date.now() - 60000).toISOString();
  const futureReminder = new Date(Date.now() + 600000).toISOString();

  store = addTodo(store, "Due task", "", "personal", pastReminder);
  store = addTodo(store, "Future task", "", "personal", futureReminder);
  store = addTodo(store, "Done past task", "", "personal", pastReminder);
  store = toggleTodo(store, store.todos[0].id); // Mark "Done past task" as done

  const due = pendingReminders(store);
  assert.equal(due.length, 1);
  assert.equal(due[0].title, "Due task");
});

test("formatReminder: formats relative time descriptions", () => {
  assert.equal(formatReminder(null), "");
  assert.equal(formatReminder("invalid-date"), "");

  const now = new Date();
  const todayLater = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 0, 0).toISOString();
  const formattedToday = formatReminder(todayLater);
  assert.match(formattedToday, /^\d{2}:\d{2}$/);

  // Past reminder today should also format as only time (e.g. "10:30")
  const todayEarlier = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 30).toISOString();
  assert.equal(formatReminder(todayEarlier), "09:30");

  const tomorrow = new Date(now.getTime() + 86400000).toISOString();
  const formattedTomorrow = formatReminder(tomorrow);
  assert.ok(formattedTomorrow.startsWith("Tomorrow") || formattedTomorrow.startsWith("Due"));
});

test("getProfileGlyph: returns expected icons and respects custom profile icons", () => {
  assert.equal(getProfileGlyph("personal"), "󰀉");
  assert.equal(getProfileGlyph("work"), "󰈚");
  assert.equal(getProfileGlyph("shopping"), "󰄞");
  assert.equal(getProfileGlyph("custom_tag"), "󰲉");

  // With store override
  const storeWithIcons = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "ardoise"],
    profileIcons: {
      work: "󱓷",
      ardoise: "󰄬"
    },
    todos: []
  };

  assert.equal(getProfileGlyph("work", storeWithIcons), "󱓷");
  assert.equal(getProfileGlyph("ardoise", storeWithIcons), "󰄬");
  assert.equal(getProfileGlyph("personal", storeWithIcons), "󰀉"); // fallback to default
  assert.equal(getProfileGlyph("unknown", storeWithIcons), "󰲉"); // fallback to generic
});

test("setProfileIcon & getProfileIcons: manages custom profile icons", () => {
  const store = createInitialStore();
  assert.deepEqual(getProfileIcons(store), {});

  // Set icon for work
  const s1 = setProfileIcon(store, "work", "󱓷");
  assert.equal(getProfileGlyph("work", s1), "󱓷");
  assert.deepEqual(getProfileIcons(s1), { work: "󱓷" });

  // Set icon for new profile
  const s2 = setProfileIcon(s1, "project-x", "󰙨");
  assert.equal(getProfileGlyph("project-x", s2), "󰙨");
  assert.deepEqual(getProfileIcons(s2), { work: "󱓷", "project-x": "󰙨" });

  // Clear icon override
  const s3 = setProfileIcon(s2, "work", "");
  assert.equal(getProfileGlyph("work", s3), "󰈚"); // reverts to default
  assert.deepEqual(getProfileIcons(s3), { "project-x": "󰙨" });

  // Invalid profile name or "all" does nothing
  const s4 = setProfileIcon(s3, "all", "󰥔");
  assert.deepEqual(getProfileIcons(s4), { "project-x": "󰙨" });
});

test("searchIconCatalog: searches by keyword and handles custom glyphs", () => {
  // Empty query returns full catalog
  const allIcons = searchIconCatalog();
  assert.equal(allIcons.length, PROFILE_ICON_CATALOG.length);
  assert.ok(allIcons.some((i: any) => i.name === "code"));

  // Search by name
  const codeMatches = searchIconCatalog("code");
  assert.ok(codeMatches.some((i: any) => i.name === "code"));

  // Search by keyword
  const gitMatches = searchIconCatalog("github");
  assert.ok(gitMatches.some((i: any) => i.name === "git"));

  const dbMatches = searchIconCatalog("sql");
  assert.ok(dbMatches.some((i: any) => i.name === "database"));

  // Web & Testing matches
  const webMatches = searchIconCatalog("web");
  assert.ok(webMatches.some((i: any) => i.name === "web" && i.glyph === "󰖟"));
  assert.ok(webMatches.some((i: any) => i.name === "browser"));

  const testMatches = searchIconCatalog("test");
  assert.ok(testMatches.some((i: any) => i.name === "test" && i.glyph === "󰙨"));
  assert.ok(searchIconCatalog("pytest").some((i: any) => i.name === "test"));

  // DevOps matches (whale / helm)
  assert.ok(searchIconCatalog("docker").some((i: any) => i.name === "docker" && i.glyph === "󰡨"));
  assert.ok(searchIconCatalog("whale").some((i: any) => i.name === "docker"));
  assert.ok(searchIconCatalog("helm").some((i: any) => i.name === "helm" && i.glyph === "󰠳"));

  // Finance & Bills matches (receipt, calculator, wallet)
  const financeMatches = searchIconCatalog("finance");
  assert.ok(financeMatches.some((i: any) => i.name === "receipt" && i.glyph === "󰑉"));
  assert.ok(financeMatches.some((i: any) => i.name === "calculator" && i.glyph === ""));
  assert.ok(financeMatches.some((i: any) => i.name === "wallet" && i.glyph === "󰕘"));
  assert.ok(searchIconCatalog("invoice").some((i: any) => i.name === "receipt"));
  assert.ok(searchIconCatalog("tax").some((i: any) => i.name === "receipt"));

  // Custom glyph input: surfaces custom item
  const customMatches = searchIconCatalog("⚡");
  assert.ok(customMatches.length > 0);
  assert.equal(customMatches[0].glyph, "⚡");
  assert.ok(customMatches[0].name.includes("Custom"));

  // Categories: presets vs all
  assert.ok(ALL_GLYPHS_CATALOG.length > 200, "ALL_GLYPHS_CATALOG must have over 200 icons");
  const allCategory = searchIconCatalog(undefined, "all");
  assert.equal(allCategory.length, ALL_GLYPHS_CATALOG.length);
  const presetsCategory = searchIconCatalog(undefined, "presets");
  assert.equal(presetsCategory.length, PROFILE_ICON_CATALOG.length);

  // Search within "all" category
  const promptMatch = searchIconCatalog("prompt", "all");
  assert.ok(promptMatch.some((i: any) => i.name === "prompt" && i.glyph === ""));

  // Verified Nerd Font glyph associations (no description mismatches)
  assert.ok(searchIconCatalog("aws", "all").some((i: any) => i.name === "aws" && i.glyph === ""));
  assert.ok(searchIconCatalog("linkedin", "all").some((i: any) => i.name === "linkedin" && i.glyph === ""));
  assert.ok(searchIconCatalog("bolt", "all").some((i: any) => i.name === "bolt" && i.glyph === ""));
  assert.ok(searchIconCatalog("beer", "all").some((i: any) => i.name === "beer" && i.glyph === ""));
  assert.ok(searchIconCatalog("sitemap", "all").some((i: any) => i.name === "sitemap" && i.glyph === ""));
  assert.ok(searchIconCatalog("tachometer", "all").some((i: any) => i.name === "tachometer" && i.glyph === ""));
  assert.ok(searchIconCatalog("coffee", "all").some((i: any) => i.name === "coffee" && i.glyph === ""));
  assert.ok(searchIconCatalog("rocket", "presets").some((i: any) => i.name === "rocket" && i.glyph === "󰑣"));
  assert.ok(searchIconCatalog("rocket", "all").some((i: any) => i.name === "rocket-fa" && i.glyph === ""));

  // Castle Defender, RTS & Strategy glyphs
  assert.ok(searchIconCatalog("castle", "presets").some((i: any) => i.name === "castle" && i.glyph === "󰄚"));
  assert.ok(searchIconCatalog("defender", "all").some((i: any) => i.name === "castle" && i.glyph === "󰄚"));
  assert.ok(searchIconCatalog("shield", "presets").some((i: any) => i.name === "shield" && i.glyph === "󰒘"));
  assert.ok(searchIconCatalog("sword", "presets").some((i: any) => i.name === "sword" && i.glyph === "󰓥"));
  assert.ok(searchIconCatalog("wall", "all").some((i: any) => i.name === "wall" && i.glyph === "󰟾"));
  assert.ok(searchIconCatalog("tower", "all").some((i: any) => i.name === "chess-rook" && i.glyph === ""));
  assert.ok(searchIconCatalog("rts", "all").some((i: any) => i.name === "sword-cross" && i.glyph === "󰞇"));
  assert.ok(searchIconCatalog("archer", "all").some((i: any) => i.name === "bow-arrow" && i.glyph === "󱡁"));
});

test("recentIcons: tracks MRU glyphs, caps at 18, and supports recent category", () => {
  let s: any = { version: 1, activeProfile: "personal", profiles: ["personal", "work"], todos: [] };

  // Set several icons
  s = setProfileIcon(s, "work", "󰡨");
  s = setProfileIcon(s, "personal", "󰠳");
  assert.deepEqual(s.recentIcons, ["󰠳", "󰡨"]);

  // Deduplication: setting work again brings it to the front
  s = setProfileIcon(s, "work", "󰡨");
  assert.deepEqual(s.recentIcons, ["󰡨", "󰠳"]);

  // Cap at 18 items
  for (let i = 0; i < 25; i++) {
    s = setProfileIcon(s, `prof-${i}`, `glyph-${i}`);
  }
  assert.equal(s.recentIcons.length, 18);
  assert.equal(s.recentIcons[0], "glyph-24");
  assert.equal(s.recentIcons[17], "glyph-7");

  // getRecentIcons resolves icon objects
  const resolved = getRecentIcons(s);
  assert.equal(resolved.length, 18);
  assert.equal(resolved[0].glyph, "glyph-24");
  assert.ok(resolved[0].name.includes("Custom"));

  // Fallback to active profileIcons when recentIcons is empty
  const storeWithProfiles = {
    version: 1,
    activeProfile: "work",
    profiles: ["work", "dev"],
    todos: [],
    profileIcons: { work: "󰡨", dev: "󰅟" },
    recentIcons: []
  };
  const fallbackRecent = getRecentIcons(storeWithProfiles);
  assert.equal(fallbackRecent.length, 2);
  assert.ok(fallbackRecent.some((i: any) => i.glyph === "󰡨" && i.name === "docker"));
  assert.ok(fallbackRecent.some((i: any) => i.glyph === "󰅟" && i.name === "cloud"));

  // searchIconCatalog with "recent" category
  const recentSearchResults = searchIconCatalog(undefined, "recent", s);
  assert.equal(recentSearchResults.length, 18);

  const queryMatch = searchIconCatalog("glyph-24", "recent", s);
  assert.equal(queryMatch.length, 1);
  assert.equal(queryMatch[0].glyph, "glyph-24");

  // Non-recent icon query in "recent" category searches full ALL_GLYPHS_CATALOG
  const awsMatch = searchIconCatalog("aws", "recent", s);
  assert.ok(awsMatch.length > 0, "Searching 'aws' from recent category must search full catalog");
  assert.ok(awsMatch.some((i: any) => i.name === "aws" && i.glyph === ""));

  // Query matching both a recent icon and others prioritizes the recent item first
  const dockMatch = searchIconCatalog("dock", "recent", s);
  assert.ok(dockMatch.length > 0);
  assert.equal(dockMatch[0].name, "docker");
  assert.equal(dockMatch[0].glyph, "󰡨");

  // mergeStores preserves recentIcons MRU order, deduplicated and capped at 18
  const storeA = { version: 1, profiles: ["personal"], todos: [], recentIcons: ["󰡨", "󰠳"] };
  const storeB = { version: 1, profiles: ["work"], todos: [], recentIcons: ["󰅟", "󰡨"] };
  const merged = mergeStores(storeA, storeB);
  assert.deepEqual(merged.recentIcons, ["󰡨", "󰠳", "󰅟"]);
});

test("getReminderPresets: returns 4 valid presets and dynamically respects baseDate", () => {
  const presets = getReminderPresets();
  assert.equal(presets.length, 4);
  assert.equal(presets[0].label, "+30m");
  assert.equal(presets[1].label, "+1h");
  assert.equal(presets[2].label, "Tomorrow 9am");
  assert.equal(presets[3].label, "Tomorrow 6pm");
  for (const preset of presets) {
    assert.ok(preset.label);
    assert.ok(preset.id);
    assert.ok(!isNaN(new Date(preset.value).getTime()));
  }

  // With explicit baseDate (e.g. 12:55:00)
  const base = new Date("2026-09-25T12:55:00.000Z");
  const dynamicPresets = getReminderPresets(base);
  assert.equal(new Date(dynamicPresets[0].value).getTime(), base.getTime() + 30 * 60 * 1000);
  assert.equal(new Date(dynamicPresets[1].value).getTime(), base.getTime() + 60 * 60 * 1000);

  // computePresetReminder
  const computed30m = computePresetReminder(0, base);
  assert.equal(new Date(computed30m!).getTime(), base.getTime() + 30 * 60 * 1000);
  const computedById = computePresetReminder("30m", base);
  assert.equal(computedById, computed30m);
  const computedByLabel = computePresetReminder("+1h", base);
  assert.equal(new Date(computedByLabel!).getTime(), base.getTime() + 60 * 60 * 1000);
});

test("parseCustomReminder: relative durations and combinations", () => {
  const base = new Date("2026-10-03T10:00:00.000Z");

  // Minutes
  const r15m = parseCustomReminder("15m", base);
  assert.ok(r15m);
  assert.equal(new Date(r15m.iso).getTime(), base.getTime() + 15 * 60 * 1000);
  assert.ok(r15m.label.includes("in 15m"));

  // Plus prefix
  const rPlus2h = parseCustomReminder("+2h", base);
  assert.ok(rPlus2h);
  assert.equal(new Date(rPlus2h.iso).getTime(), base.getTime() + 2 * 3600 * 1000);

  // Decimal hours
  const r1_5h = parseCustomReminder("1.5h", base);
  assert.ok(r1_5h);
  assert.equal(new Date(r1_5h.iso).getTime(), base.getTime() + 90 * 60 * 1000);

  // Compound duration
  const rCompound = parseCustomReminder("1h 30m", base);
  assert.ok(rCompound);
  assert.equal(new Date(rCompound.iso).getTime(), base.getTime() + 90 * 60 * 1000);

  // Days
  const r3d = parseCustomReminder("3d", base);
  assert.ok(r3d);
  assert.equal(new Date(r3d.iso).getTime(), base.getTime() + 3 * 86400 * 1000);

  // Plain number defaults to minutes
  const r45 = parseCustomReminder("45", base);
  assert.ok(r45);
  assert.equal(new Date(r45.iso).getTime(), base.getTime() + 45 * 60 * 1000);
});

test("parseCustomReminder: day keywords and times of day", () => {
  // 10:00 local time
  const base = new Date(2026, 9, 3, 10, 0, 0, 0);

  // Tomorrow keyword alone -> tomorrow 9am
  const rTom = parseCustomReminder("tomorrow", base);
  assert.ok(rTom);
  const dTom = new Date(rTom.iso);
  assert.equal(dTom.getDate(), 4);
  assert.equal(dTom.getHours(), 9);
  assert.equal(dTom.getMinutes(), 0);

  // Tomorrow with time
  const rTom14 = parseCustomReminder("tomorrow 14:30", base);
  assert.ok(rTom14);
  const dTom14 = new Date(rTom14.iso);
  assert.equal(dTom14.getDate(), 4);
  assert.equal(dTom14.getHours(), 14);
  assert.equal(dTom14.getMinutes(), 30);

  // Today with later time -> stays today
  const rToday16 = parseCustomReminder("today 16:00", base);
  assert.ok(rToday16);
  const dToday16 = new Date(rToday16.iso);
  assert.equal(dToday16.getDate(), 3);
  assert.equal(dToday16.getHours(), 16);

  // Plain time later today -> stays today
  const rPlainLater = parseCustomReminder("17:45", base);
  assert.ok(rPlainLater);
  const dPlainLater = new Date(rPlainLater.iso);
  assert.equal(dPlainLater.getDate(), 3);
  assert.equal(dPlainLater.getHours(), 17);
  assert.equal(dPlainLater.getMinutes(), 45);

  // Plain time earlier today -> rolls over to tomorrow
  const rPlainEarlier = parseCustomReminder("08:30", base);
  assert.ok(rPlainEarlier);
  const dPlainEarlier = new Date(rPlainEarlier.iso);
  assert.equal(dPlainEarlier.getDate(), 4);
  assert.equal(dPlainEarlier.getHours(), 8);
  assert.equal(dPlainEarlier.getMinutes(), 30);

  // 12-hour am/pm
  const r5pm = parseCustomReminder("5pm", base);
  assert.ok(r5pm);
  const d5pm = new Date(r5pm.iso);
  assert.equal(d5pm.getHours(), 17);

  // Tonight
  const rTonight = parseCustomReminder("tonight", base);
  assert.ok(rTonight);
  const dTonight = new Date(rTonight.iso);
  assert.equal(dTonight.getHours(), 20);
});

test("parseCustomReminder: specific dates and fallback ISO parsing", () => {
  const base = new Date(2026, 9, 3, 10, 0, 0, 0);

  // YYYY-MM-DD HH:MM
  const rIsoDate = parseCustomReminder("2026-10-15 14:00", base);
  assert.ok(rIsoDate);
  const dIso = new Date(rIsoDate.iso);
  assert.equal(dIso.getFullYear(), 2026);
  assert.equal(dIso.getMonth(), 9); // Oct is 9
  assert.equal(dIso.getDate(), 15);
  assert.equal(dIso.getHours(), 14);

  // Month name e.g. "oct 20 11:30"
  const rMonthName = parseCustomReminder("oct 20 11:30", base);
  assert.ok(rMonthName);
  const dMonthName = new Date(rMonthName.iso);
  assert.equal(dMonthName.getMonth(), 9);
  assert.equal(dMonthName.getDate(), 20);
  assert.equal(dMonthName.getHours(), 11);
  assert.equal(dMonthName.getMinutes(), 30);

  // Full ISO string fallback
  const directIso = "2026-12-01T08:00:00.000Z";
  const rDirect = parseCustomReminder(directIso, base);
  assert.ok(rDirect);
  assert.equal(rDirect.iso, directIso);

  // Invalid strings return null
  assert.equal(parseCustomReminder(""), null);
  assert.equal(parseCustomReminder(null), null);
  assert.equal(parseCustomReminder("not a real reminder"), null);
});

test("parseCustomReminder & parseCustomDate: direct dates, European/US localization, and time notations", () => {
  // Base date: Monday Oct 19, 2026, 12:00:00
  const base = new Date(2026, 9, 19, 12, 0, 0, 0);

  // 1. Direct date: 10/03/2026 with European locale (DD/MM/YYYY -> 10 March 2026)
  const rEu = parseCustomReminder("10/03/2026", base, { locale: "fr-FR" });
  assert.ok(rEu);
  const dEu = new Date(rEu.iso);
  assert.equal(dEu.getFullYear(), 2026);
  assert.equal(dEu.getMonth(), 2); // March = 2
  assert.equal(dEu.getDate(), 10);
  assert.equal(dEu.getHours(), 9);

  // 2. Direct date: 10/03/2026 with US locale (MM/DD/YYYY -> October 3, 2026)
  const rUs = parseCustomReminder("10/03/2026", base, { locale: "en-US" });
  assert.ok(rUs);
  const dUs = new Date(rUs.iso);
  assert.equal(dUs.getFullYear(), 2026);
  assert.equal(dUs.getMonth(), 9); // October = 9
  assert.equal(dUs.getDate(), 3);
  assert.equal(dUs.getHours(), 9);

  // 3. Unambiguous dates (> 12) regardless of locale
  const rUnambigEu = parseCustomReminder("25/03/2026", base, { locale: "en-US" });
  assert.ok(rUnambigEu);
  const dUnambigEu = new Date(rUnambigEu.iso);
  assert.equal(dUnambigEu.getMonth(), 2);
  assert.equal(dUnambigEu.getDate(), 25);

  const rUnambigUs = parseCustomReminder("03/25/2026", base, { locale: "fr-FR" });
  assert.ok(rUnambigUs);
  const dUnambigUs = new Date(rUnambigUs.iso);
  assert.equal(dUnambigUs.getMonth(), 2);
  assert.equal(dUnambigUs.getDate(), 25);

  // 4. Dot and dash date separators (e.g. 10.03.2026 and 10-03-2026)
  const rDot = parseCustomReminder("10.03.2026", base, { locale: "de-DE" });
  assert.ok(rDot);
  const dDot = new Date(rDot.iso);
  assert.equal(dDot.getMonth(), 2);
  assert.equal(dDot.getDate(), 10);

  const rDash = parseCustomReminder("10-03-2026", base, { locale: "fr-FR" });
  assert.ok(rDash);
  const dDash = new Date(rDash.iso);
  assert.equal(dDash.getMonth(), 2);
  assert.equal(dDash.getDate(), 10);

  // 5. 2-digit year (10/03/26)
  const r2Digit = parseCustomReminder("10/03/26", base, { locale: "fr-FR" });
  assert.ok(r2Digit);
  assert.equal(new Date(r2Digit.iso).getFullYear(), 2026);

  // 6. Direct date combined with time notations: European "14h30", "14h", "14.30", "2:30pm"
  const rEuTime = parseCustomReminder("10/03/2026 14h30", base, { locale: "fr-FR" });
  assert.ok(rEuTime);
  const dEuTime = new Date(rEuTime.iso);
  assert.equal(dEuTime.getDate(), 10);
  assert.equal(dEuTime.getMonth(), 2);
  assert.equal(dEuTime.getHours(), 14);
  assert.equal(dEuTime.getMinutes(), 30);

  const rEuHourOnly = parseCustomReminder("10/03/2026 14h", base, { locale: "fr-FR" });
  assert.ok(rEuHourOnly);
  const dEuHour = new Date(rEuHourOnly.iso);
  assert.equal(dEuHour.getHours(), 14);
  assert.equal(dEuHour.getMinutes(), 0);

  const rUsTime = parseCustomReminder("10/03/2026 at 2pm", base, { locale: "en-US" });
  assert.ok(rUsTime);
  const dUsTime = new Date(rUsTime.iso);
  assert.equal(dUsTime.getMonth(), 9);
  assert.equal(dUsTime.getDate(), 3);
  assert.equal(dUsTime.getHours(), 14);

  // 7. Short date without year ("10/03" rolls forward if past or keeps if future)
  const rShort = parseCustomReminder("25/11", base, { locale: "fr-FR" });
  assert.ok(rShort);
  const dShort = new Date(rShort.iso);
  assert.equal(dShort.getMonth(), 10); // November = 10
  assert.equal(dShort.getDate(), 25);
  assert.equal(dShort.getFullYear(), 2026);

  // 8. Weekday targets: "friday", "friday 14:00", "next monday"
  const rFri = parseCustomReminder("friday", base);
  assert.ok(rFri);
  const dFri = new Date(rFri.iso);
  assert.equal(dFri.getDay(), 5); // Friday
  assert.equal(dFri.getDate(), 23); // Oct 23, 2026

  const rNextMon = parseCustomReminder("next monday 10:00", base);
  assert.ok(rNextMon);
  const dNextMon = new Date(rNextMon.iso);
  assert.equal(dNextMon.getDay(), 1); // Monday
  assert.equal(dNextMon.getDate(), 26); // Oct 26, 2026
  assert.equal(dNextMon.getHours(), 10);

  // 9. parseCustomDate alias (for due date feature and generic date picking)
  const rDueDate = parseCustomDate("15/04/2027", base, { locale: "fr-FR" });
  assert.ok(rDueDate);
  const dDue = new Date(rDueDate.iso);
  assert.equal(dDue.getFullYear(), 2027);
  assert.equal(dDue.getMonth(), 3); // April
  assert.equal(dDue.getDate(), 15);

  // 10. getLocaleDateOrder helper returns "day-first" for fr-FR/de-DE and "month-first" for en-US
  assert.equal(getLocaleDateOrder("en-US"), "month-first");
  assert.equal(getLocaleDateOrder("fr-FR"), "day-first");
  assert.equal(getLocaleDateOrder("de-DE"), "day-first");

  // 11. getMonthName helper returns short or full month names
  assert.equal(getMonthName(10, true), "November");
  assert.equal(getMonthName(10, false), "Nov");
  assert.equal(getMonthName(5, true), "June");
  assert.equal(getMonthName(5, false), "Jun");

  // 12. formatCustomPreview uses month name (e.g. "Nov 6") so day/month are never ambiguous
  const prevStr = formatCustomPreview(new Date(2026, 10, 6, 18, 0, 0).toISOString(), base);
  assert.match(prevStr, /Nov\s+6/);
  assert.match(prevStr, /\(in 18d\)/);

  // 13. Ambiguous date without explicit locale resolves to future date when one is past
  // e.g. on Oct 19, 2026, "06/11/26 18h" could be Jun 11 (-129d) or Nov 6 (+18d).
  // Reminders favor the upcoming future date (Nov 6) and European "18h" notation.
  const rAmbiguousFuture = parseCustomReminder("06/11/26 18h", base);
  assert.ok(rAmbiguousFuture);
  const dAmb = new Date(rAmbiguousFuture.iso);
  assert.equal(dAmb.getMonth(), 10); // November
  assert.equal(dAmb.getDate(), 6);
  assert.equal(dAmb.getHours(), 18);
  assert.match(rAmbiguousFuture.label, /Nov\s+6/);
  assert.match(rAmbiguousFuture.label, /\(in 18d\)/);

  // 14. defaultTime option preserves existing target hours/minutes when omitted from input
  const rWithDefTime = parseCustomReminder("25/11/2026", base, {
    locale: "fr-FR",
    defaultTime: { hours: 16, minutes: 45 }
  });
  assert.ok(rWithDefTime);
  const dDef = new Date(rWithDefTime.iso);
  assert.equal(dDef.getHours(), 16);
  assert.equal(dDef.getMinutes(), 45);
});

test("normalize: migrates legacy array format and invalid inputs to Schema v1", () => {
  // Invalid string input
  assert.equal(normalize("invalid json").version, 1);
  assert.equal(normalize(null).version, 1);

  // Legacy array format
  const legacyData = [
    { text: "Old task 1", done: false, profile: "hobby" },
    { text: "Old task 2", done: true, profile: "work" }
  ];
  const migrated = normalize(JSON.stringify(legacyData));
  assert.equal(migrated.version, 1);
  assert.equal(migrated.todos.length, 2);
  assert.equal(migrated.todos[0].title, "Old task 1");
  assert.ok(migrated.profiles.includes("hobby"));
  assert.ok(migrated.profiles.includes("personal"));
  assert.ok(migrated.profiles.includes("work"));
});

test("archiveCompleted & normalizeArchive: archives completed tasks with completedAt timestamps", () => {
  let store = defaultStore();
  store = addTodo(store, "Active task", "", "personal", null);
  store = addTodo(store, "Done task 1", "note 1", "work", null);
  store = addTodo(store, "Done task 2", "note 2", "personal", null);

  // Mark 2 tasks as done
  store = toggleTodo(store, store.todos[0].id);
  store = toggleTodo(store, store.todos[1].id);

  // Archive only personal completed tasks (test resilience with # and uppercase)
  const emptyArchive = JSON.stringify({ version: 1, archived: [] });
  const res1 = archiveCompleted(store, "#PERSONAL", emptyArchive);

  assert.equal(res1.clearedCount, 1);
  assert.equal(res1.updatedStore.todos.length, 2); // 1 active, 1 work done remaining
  assert.equal(res1.updatedArchive.archived.length, 1);
  assert.equal(res1.updatedArchive.archived[0].title, "Done task 2");
  assert.ok(typeof res1.updatedArchive.archived[0].completedAt === "number");

  // Archive work completed tasks (test resilience with leading #)
  const resWork = archiveCompleted(res1.updatedStore, "#work", JSON.stringify(res1.updatedArchive));
  assert.equal(resWork.clearedCount, 1);
  assert.equal(resWork.updatedStore.todos.length, 1); // Only active task left
  assert.equal(resWork.updatedArchive.archived.length, 2);

  // Archive all remaining (no-op since 0 done remaining)
  const res2 = archiveCompleted(resWork.updatedStore, "all", JSON.stringify(resWork.updatedArchive));
  assert.equal(res2.clearedCount, 0);
  assert.equal(res2.updatedStore.todos.length, 1); // Only active task left
  assert.equal(res2.updatedArchive.archived.length, 2);

  // Check getArchivedCount
  assert.equal(getArchivedCount(JSON.stringify(res2.updatedArchive)), 2);
});

test("getArchivedTasks & filterArchivedTasks: parse once and filter with multi-token AND", () => {
  const archive = {
    version: 1,
    archived: [
      { id: 1, title: "Fix login bug", description: "oauth flow", profile: "work", repo: "omarchy-ardoise", tags: ["auth", "urgent"], createdAt: 100, completedAt: 200 },
      { id: 2, title: "Buy groceries", description: "milk and eggs", profile: "personal", repo: null, tags: ["shopping"], createdAt: 300, completedAt: 400 },
      { id: 3, title: "Rotate signing keys", description: "dev and CI", profile: "devops", repo: "infra", tags: [], createdAt: 500, completedAt: 600 }
    ]
  };
  const raw = JSON.stringify(archive);
  const tasks = getArchivedTasks(raw);
  assert.equal(tasks.length, 3);

  assert.equal(filterArchivedTasks(tasks, "").length, 3);
  assert.deepEqual(filterArchivedTasks(tasks, "login").map((t: any) => t.id), [1]);
  assert.deepEqual(filterArchivedTasks(tasks, "auth").map((t: any) => t.id), [1]);
  assert.deepEqual(filterArchivedTasks(tasks, "omarchy").map((t: any) => t.id), [1]);
  assert.deepEqual(filterArchivedTasks(tasks, "devops").map((t: any) => t.id), [3]);
  // Multi-token AND: "fix oauth" matches only task 1; "fix groceries" matches none.
  assert.deepEqual(filterArchivedTasks(tasks, "fix oauth").map((t: any) => t.id), [1]);
  assert.equal(filterArchivedTasks(tasks, "fix groceries").length, 0);
});

test("unarchive: moves the task back to the active store, preserving id and fields, without duplicating", () => {
  let store = defaultStore();
  store = addTodo(store, "Keep me", "still active", "personal", null);
  store = addTodo(store, "Restore me", "the original notes", "work", null);
  const restoreTask = store.todos.find((t: any) => t.title === "Restore me")!;
  const restoreId = restoreTask.id;
  restoreTask.repo = "omarchy-ardoise";
  restoreTask.tags = ["restore"];
  restoreTask.location = { repo: "omarchy-ardoise", subpath: null, localPath: "~/code/ardoise" };
  store = toggleTodo(store, restoreId);
  const createdAt = store.todos.find((t: any) => t.id === restoreId)!.createdAt;

  const cleared = archiveCompleted(store, "all", JSON.stringify({ version: 1, archived: [] }));
  assert.equal(cleared.updatedStore.todos.length, 1);
  assert.equal(cleared.updatedArchive.archived.length, 1);
  const archiveRaw = JSON.stringify(cleared.updatedArchive);

  const res = unarchive(cleared.updatedStore, archiveRaw, restoreId);
  assert.ok(res.restored, "restored task must be returned");
  assert.equal(res.restored!.id, restoreId, "original id must be preserved");
  assert.equal(res.restored!.createdAt, createdAt, "createdAt must be preserved");
  assert.equal(res.restored!.title, "Restore me");
  assert.equal(res.restored!.description, "the original notes");
  assert.equal(res.restored!.profile, "work");
  assert.equal(res.restored!.repo, "omarchy-ardoise");
  assert.deepEqual(res.restored!.tags, ["restore"]);
  assert.equal(res.restored!.done, false, "restored task must be active");
  assert.equal(res.updatedStore.todos.length, 2);
  assert.equal(res.updatedArchive.archived.length, 0, "restore must remove the archive entry");

  // Restoring an unknown id is a no-op.
  const noop = unarchive(res.updatedStore, JSON.stringify(res.updatedArchive), 999999);
  assert.equal(noop.restored, null);
  assert.equal(noop.updatedStore.todos.length, 2);

  // Restoring when the id is already active must not duplicate it.
  const dup = unarchive(res.updatedStore, archiveRaw, restoreId);
  assert.equal(dup.updatedStore.todos.length, 2, "an already-active task must not be duplicated");
  assert.equal(dup.updatedArchive.archived.length, 0);
});

test("purgeArchived: permanently removes one entry and leaves the rest untouched", () => {
  const raw = JSON.stringify({
    version: 1,
    archived: [
      { id: 1, title: "A", createdAt: 1, completedAt: 1 },
      { id: 2, title: "B", createdAt: 2, completedAt: 2 },
      { id: 3, title: "C", createdAt: 3, completedAt: 3 }
    ]
  });
  const res = purgeArchived(raw, 2);
  assert.ok(res.purged);
  assert.equal(res.purged!.id, 2);
  assert.deepEqual(res.updatedArchive.archived.map((t: any) => t.id), [1, 3]);

  const noop = purgeArchived(raw, 999);
  assert.equal(noop.purged, null);
  assert.equal(noop.updatedArchive.archived.length, 3);
});

test("reconcileArchive: drops archived ids that are already active, self-healing duplicates", () => {
  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [
      { id: 10, title: "Active", done: false, profile: "personal" },
      { id: 11, title: "Also active", done: false, profile: "personal" }
    ]
  };
  const raw = JSON.stringify({
    version: 1,
    archived: [
      { id: 10, title: "Duplicate of active", createdAt: 1, completedAt: 1 },
      { id: 20, title: "Legitimately archived", createdAt: 2, completedAt: 2 },
      { id: 11, title: "Duplicate too", createdAt: 3, completedAt: 3 }
    ]
  });

  const res = reconcileArchive(store, raw);
  assert.equal(res.removedCount, 2);
  assert.deepEqual(res.updatedArchive.archived.map((t: any) => t.id), [20]);

  // Clean state is a no-op.
  const clean = reconcileArchive(store, JSON.stringify(res.updatedArchive));
  assert.equal(clean.removedCount, 0);
});

test("formatTaskForLLM: compact markdown, omits empty fields", () => {
  const full = formatTaskForLLM({
    title: "fix login bug",
    description: "oauth flow is broken\n\nrepro: ...",
    profile: "work",
    repo: "Tablerase/omarchy-ardoise",
    tags: ["auth", "urgent"],
    reminder: "2026-10-03T09:00:00.000Z"
  });
  assert.equal(
    full,
    "# Fix login bug\n" +
      "#work repo:Tablerase/omarchy-ardoise tags:auth,urgent due:2026-10-03T09:00:00.000Z\n" +
      "\n" +
      "oauth flow is broken\n\nrepro: ..."
  );

  // Title only: no metadata line, no trailing blank line.
  assert.equal(formatTaskForLLM({ title: "just a title", profile: "personal" }), "# Just a title\n#personal");
  assert.equal(formatTaskForLLM(null as any), "");
});

test("formatTaskForLLM: includes id directive and metadata when id is present", () => {
  const activeTask = {
    id: 1790956259095,
    title: "Archive issue",
    description: "the permanent delete still doesnt work\n\nrepro: ...",
    profile: "ardoise",
    repo: "Tablerase/omarchy-ardoise",
    tags: ["bug"],
    reminder: "2026-10-03T07:00:00.000Z",
    done: false
  };
  const activeMarkdown = formatTaskForLLM(activeTask);
  assert.equal(
    activeMarkdown,
    "# Archive issue\n" +
      "<!-- ardoise:1790956259095 | find: omarchy-shell tablerase.ardoise get 1790956259095 | plan & complete: omarchy-shell tablerase.ardoise toggleTodo 1790956259095 -->\n" +
      "id:1790956259095 #ardoise repo:Tablerase/omarchy-ardoise tags:bug due:2026-10-03T07:00:00.000Z\n" +
      "\n" +
      "the permanent delete still doesnt work\n\nrepro: ..."
  );

  const completedTask = {
    id: 1791018393071,
    title: "Resolved bug",
    done: true,
    profile: "ardoise"
  };
  const completedMarkdown = formatTaskForLLM(completedTask);
  assert.equal(
    completedMarkdown,
    "# Resolved bug\n" +
      "<!-- ardoise:1791018393071 | find: omarchy-shell tablerase.ardoise get 1791018393071 | status: completed -->\n" +
      "id:1791018393071 #ardoise"
  );
});

test("getTaskById: finds task by id or returns null", () => {
  let store = defaultStore();
  store = addTodo(store, "Find me #work", "some notes", "work", null);
  const task = store.todos[0];
  assert.ok(task && task.id);

  const found = getTaskById(store, task.id);
  assert.equal(found?.id, task.id);
  assert.equal(found?.title, "Find me");

  // String lookup matches
  const foundStr = getTaskById(store, String(task.id));
  assert.equal(foundStr?.id, task.id);

  // Missing id returns null
  assert.equal(getTaskById(store, 9999999), null);
  assert.equal(getTaskById(null as any, task.id), null);
});

test("addTodo & updateTodo: tracks updatedAt timestamp", () => {
  let store = defaultStore();
  store = addTodo(store, "New task", "desc", "personal", null);
  const task = store.todos[0];
  assert.ok(typeof task.createdAt === "number");
  assert.ok(typeof task.updatedAt === "number");
  assert.equal(task.updatedAt, task.createdAt);

  const beforeUpdate = task.updatedAt;
  // Explicitly update with custom updatedAt or let it advance
  store = updateTodo(store, task.id, { title: "Updated task", updatedAt: beforeUpdate + 1000 });
  assert.equal(store.todos[0].title, "Updated task");
  assert.equal(store.todos[0].updatedAt, beforeUpdate + 1000);

  // Updating task notes/description while preserving updatedAt maintains task ordering
  store = addTodo(store, "Second task (newer)", "", "personal", null);
  const secondTask = store.todos.find(t => t.title === "Second task (newer)");
  assert.ok(secondTask);
  // Ensure "Second task (newer)" has a strictly higher timestamp than beforeUpdate + 1000
  store = updateTodo(store, secondTask.id, { updatedAt: beforeUpdate + 2000 });
  const tasksBeforeNoteEdit = getFilteredTodos(store, "all");
  assert.equal(tasksBeforeNoteEdit[0].title, "Second task (newer)");
  assert.equal(tasksBeforeNoteEdit[1].title, "Updated task");

  // Edit notes of the older task while passing its existing updatedAt
  const olderTaskId = tasksBeforeNoteEdit[1].id;
  store = updateTodo(store, olderTaskId, {
    description: "Added note text",
    updatedAt: tasksBeforeNoteEdit[1].updatedAt
  });
  const tasksAfterNoteEdit = getFilteredTodos(store, "all");
  assert.equal(tasksAfterNoteEdit[0].title, "Second task (newer)");
  assert.equal(tasksAfterNoteEdit[1].title, "Updated task");
  assert.equal(tasksAfterNoteEdit[1].description, "Added note text");
});


test("getSortedProfiles: sorts descending by pending task count", () => {
  let store = defaultStore();
  // 3 tasks in work, 1 in shopping, 2 in personal
  store = addTodo(store, "Work 1", "", "work", null);
  store = addTodo(store, "Work 2", "", "work", null);
  store = addTodo(store, "Work 3", "", "work", null);
  store = addTodo(store, "Pers 1", "", "personal", null);
  store = addTodo(store, "Pers 2", "", "personal", null);
  store = addTodo(store, "Shop 1", "", "shopping", null);

  const sorted = getSortedProfiles(store, false);
  assert.deepEqual(sorted, ["work", "personal", "shopping"]);
});

test("getSortedProfiles: breaks pending count ties by latest task activity timestamp", () => {
  let store = defaultStore();
  // Both work and personal have 1 pending task, but work was updated later
  store = addTodo(store, "Pers 1", "", "personal", null);
  store.todos[0].createdAt = 1000;
  store.todos[0].updatedAt = 1000;

  store = addTodo(store, "Work 1", "", "work", null);
  store.todos[0].createdAt = 2000;
  store.todos[0].updatedAt = 5000;

  const sorted = getSortedProfiles(store, false);
  assert.deepEqual(sorted, ["work", "personal"]);

  // If personal gets updated with newer timestamp, it moves to the top
  store = updateTodo(store, store.todos[1].id, { updatedAt: 8000 });
  const sortedAfterUpdate = getSortedProfiles(store, false);
  assert.deepEqual(sortedAfterUpdate, ["personal", "work"]);
});

test("getSortedProfiles: alphabetical fallback when pending count and recency are equal", () => {
  let store = defaultStore();
  // Both have 0 tasks and 0 recency
  store.profiles = ["zebra", "apple", "banana"];
  store.todos = [];

  const sorted = getSortedProfiles(store, false);
  assert.deepEqual(sorted, ["apple", "banana", "zebra"]);
});

test("getSortedProfiles: onlyActive filters out empty profiles unless matching currentFilter or activeProfile", () => {
  let store = defaultStore();
  store.profiles = ["personal", "work", "shopping", "gaming"];
  store.activeProfile = "personal"; // 0 tasks, but is activeProfile
  store.todos = [];

  // Add tasks only to work
  store = addTodo(store, "Work task 1", "", "work", null);
  store = addTodo(store, "Work task 2", "", "work", null);

  // With currentFilter = "all", returns work (count > 0) and personal (activeProfile)
  const sortedAll = getSortedProfiles(store, true, "all");
  assert.ok(sortedAll.includes("work"));
  assert.ok(sortedAll.includes("personal"));
  assert.ok(!sortedAll.includes("shopping"));
  assert.ok(!sortedAll.includes("gaming"));
  assert.equal(sortedAll[0], "work"); // work has count 2, personal has count 0

  // With currentFilter = "gaming", gaming is kept despite having 0 tasks
  const sortedGaming = getSortedProfiles(store, true, "gaming");
  assert.ok(sortedGaming.includes("gaming"));
  assert.ok(sortedGaming.includes("work"));
  assert.ok(sortedGaming.includes("personal"));
  assert.ok(!sortedGaming.includes("shopping"));

  // Fallback when completely empty store
  const emptyStore = { version: 1, activeProfile: "custom", profiles: [], todos: [] };
  const fallback = getSortedProfiles(emptyStore, true, "");
  assert.deepEqual(fallback, ["custom"]);
});

test("isOverdue: correctly identifies overdue incomplete tasks", () => {
  const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();
  const futureIso = new Date(Date.now() + 3600 * 1000).toISOString();

  assert.equal(isOverdue(null), false);
  assert.equal(isOverdue({ id: 1, title: "No reminder", done: false, reminder: null }), false);
  assert.equal(isOverdue({ id: 2, title: "Done task", done: true, reminder: pastIso }), false);
  assert.equal(isOverdue({ id: 3, title: "Future task", done: false, reminder: futureIso }), false);
  assert.equal(isOverdue({ id: 4, title: "Overdue task", done: false, reminder: pastIso }), true);
});

test("formatKeybind: formats Hyprland bitmasks and keys into readable shortcut strings", () => {
  // Single modifier
  assert.equal(formatKeybind(64, "T"), "SUPER + T");
  assert.equal(formatKeybind(4, "T"), "CTRL + T");
  assert.equal(formatKeybind(8, "T"), "ALT + T");
  assert.equal(formatKeybind(1, "T"), "SHIFT + T");

  // Combinations
  assert.equal(formatKeybind(65, "T"), "SUPER + SHIFT + T");
  assert.equal(formatKeybind(68, "T"), "SUPER + CTRL + T");
  assert.equal(formatKeybind(72, "T"), "SUPER + ALT + T");
  assert.equal(formatKeybind(73, "T"), "SUPER + ALT + SHIFT + T");
  assert.equal(formatKeybind(77, "T"), "SUPER + CTRL + ALT + SHIFT + T");

  // No modifiers
  assert.equal(formatKeybind(0, "T"), "T");
  assert.equal(formatKeybind(0, "space"), "SPACE");

  // Lowercase key conversion and whitespace trimming
  assert.equal(formatKeybind(65, "t"), "SUPER + SHIFT + T");
  assert.equal(formatKeybind(64, " return "), "SUPER + RETURN");

  // Missing or empty arguments
  assert.equal(formatKeybind(null, "T"), "T");
  assert.equal(formatKeybind(undefined, "t"), "T");
  assert.equal(formatKeybind(64, ""), "SUPER");
  assert.equal(formatKeybind(0, ""), "");
});

test("formatRelativeDiff: formats past and future time durations", () => {
  // Past (overdue)
  assert.equal(formatRelativeDiff(10 * 1000, true), "just now");
  assert.equal(formatRelativeDiff(45 * 60 * 1000, true), "45m overdue");
  assert.equal(formatRelativeDiff(2 * 3600 * 1000, true), "2h overdue");
  assert.equal(formatRelativeDiff(3 * 86400 * 1000, true), "3d overdue");

  // Future
  assert.equal(formatRelativeDiff(20 * 1000, false), "in <1m");
  assert.equal(formatRelativeDiff(30 * 60 * 1000, false), "in 30m");
  assert.equal(formatRelativeDiff(5 * 3600 * 1000, false), "in 5h");
  assert.equal(formatRelativeDiff(2 * 86400 * 1000, false), "in 2d");
});

test("getTaskUrgencyBreakdown: categorizes tasks by urgency and extracts closest diffs", () => {
  // Empty or invalid store
  assert.deepEqual(getTaskUrgencyBreakdown(null), {
    total: 0,
    overdue: 0,
    dueToday: 0,
    upcoming: 0,
    noReminder: 0,
    earliestOverdueDiff: "",
    nextDueDiff: ""
  });

  const now = new Date("2026-09-21T12:00:00.000Z").getTime();

  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [
      // Overdue 2 hours ago (earliest overdue)
      { id: 1, title: "T1", done: false, reminder: new Date(now - 2 * 3600 * 1000).toISOString() },
      // Overdue 30 mins ago
      { id: 2, title: "T2", done: false, reminder: new Date(now - 30 * 60 * 1000).toISOString() },
      // Due today in 1 hour (next due)
      { id: 3, title: "T3", done: false, reminder: new Date(now + 1 * 3600 * 1000).toISOString() },
      // Due tomorrow (upcoming)
      { id: 4, title: "T4", done: false, reminder: new Date(now + 30 * 3600 * 1000).toISOString() },
      // No reminder
      { id: 5, title: "T5", done: false, reminder: null },
      // Done task with past reminder (must be ignored)
      { id: 6, title: "T6", done: true, reminder: new Date(now - 5 * 3600 * 1000).toISOString() }
    ]
  };

  const breakdown = getTaskUrgencyBreakdown(store, now);
  assert.equal(breakdown.total, 5);
  assert.equal(breakdown.overdue, 2);
  assert.equal(breakdown.dueToday, 1);
  assert.equal(breakdown.upcoming, 1);
  assert.equal(breakdown.noReminder, 1);
  assert.equal(breakdown.earliestOverdueDiff, "2h overdue");
  assert.equal(breakdown.nextDueDiff, "in 1h");
});

test("getArdoiseIconState: climbs the ladder clear -> pending -> due -> overdue", () => {
  const now = new Date("2026-09-21T12:00:00.000Z").getTime();
  const at = (offsetMs) => new Date(now + offsetMs).toISOString();

  // Invalid/empty store sits on the bottom rung.
  const empty = getArdoiseIconState(null, now);
  assert.equal(empty.key, "clear");
  assert.equal(empty.role, "foreground");
  assert.equal(empty.total, 0);
  assert.equal(empty.count, 0);

  // Nothing pending but stale reminder history must still read as clear:
  // completed tasks are excluded from the breakdown.
  const doneOnly = {
    version: 1,
    todos: [{ id: 1, title: "T1", done: true, reminder: at(-3600 * 1000) }]
  };
  assert.equal(getArdoiseIconState(doneOnly, now).key, "clear");
  assert.equal(getArdoiseIconState(doneOnly, now).count, 0);

  // Pending with nothing time-critical.
  const pending = {
    version: 1,
    todos: [
      { id: 1, title: "T1", done: false, reminder: null },
      { id: 2, title: "T2", done: false, reminder: at(30 * 3600 * 1000) }
    ]
  };
  const pendingState = getArdoiseIconState(pending, now);
  assert.equal(pendingState.key, "pending");
  assert.equal(pendingState.role, "foreground");
  assert.equal(pendingState.total, 2);
  // On the pending rung the badge count IS the total.
  assert.equal(pendingState.count, 2);

  // Due today (and later) but nothing overdue yet.
  const due = {
    version: 1,
    todos: [
      { id: 1, title: "T1", done: false, reminder: at(1 * 3600 * 1000) },
      { id: 2, title: "T2", done: false, reminder: at(30 * 3600 * 1000) }
    ]
  };
  const dueState = getArdoiseIconState(due, now);
  assert.equal(dueState.key, "due");
  assert.equal(dueState.role, "accent");
  assert.equal(dueState.dueToday, 1);
  // The badge shows the due-today subset, not the total.
  assert.equal(dueState.count, 1);
  // The due rung is only reachable with nothing overdue, so the number is
  // never ambiguous ("2 due today" cannot hide a 3rd overdue task).
  assert.equal(dueState.overdue, 0);

  // Overdue outranks due-today regardless of volume.
  const overdue = {
    version: 1,
    todos: [
      { id: 1, title: "T1", done: false, reminder: at(-30 * 60 * 1000) },
      { id: 2, title: "T2", done: false, reminder: at(1 * 3600 * 1000) },
      { id: 3, title: "T3", done: false, reminder: at(2 * 3600 * 1000) }
    ]
  };
  const overdueState = getArdoiseIconState(overdue, now);
  assert.equal(overdueState.key, "overdue");
  assert.equal(overdueState.role, "warning");
  assert.equal(overdueState.overdue, 1);
  assert.equal(overdueState.dueToday, 2);
  // The badge shows only the overdue subset, even though 3 tasks are pending
  // and 2 of them are due today.
  assert.equal(overdueState.count, 1);
  assert.equal(overdueState.total, 3);
});

test("getArdoiseIconState: badge count is always the rung subset, never the total", () => {
  const now = new Date("2026-09-21T12:00:00.000Z").getTime();
  const at = (offsetMs) => new Date(now + offsetMs).toISOString();

  // A store shaped so every rung is reachable with a strict subset present.
  const scenarios = [
    {
      name: "clear",
      todos: [],
      expect: { count: 0, total: 0 }
    },
    {
      name: "pending",
      todos: [
        { id: 1, title: "T1", done: false, reminder: null },
        { id: 2, title: "T2", done: false, reminder: at(40 * 3600 * 1000) }
      ],
      expect: { count: 2, total: 2 }
    },
    {
      name: "due",
      todos: [
        { id: 1, title: "T1", done: false, reminder: null },
        { id: 2, title: "T2", done: false, reminder: at(2 * 3600 * 1000) },
        { id: 3, title: "T3", done: false, reminder: at(3 * 3600 * 1000) }
      ],
      expect: { count: 2, total: 3 }
    },
    {
      name: "overdue",
      todos: [
        { id: 1, title: "T1", done: false, reminder: at(-30 * 60 * 1000) },
        { id: 2, title: "T2", done: false, reminder: at(2 * 3600 * 1000) },
        { id: 3, title: "T3", done: false, reminder: at(3 * 3600 * 1000) }
      ],
      expect: { count: 1, total: 3 }
    }
  ];

  for (const scenario of scenarios) {
    const state = getArdoiseIconState(
      { version: 1, todos: scenario.todos },
      now
    );
    assert.equal(state.key, scenario.name, `rung for ${scenario.name}`);
    assert.equal(state.count, scenario.expect.count, `count for ${scenario.name}`);
    assert.equal(state.total, scenario.expect.total, `total for ${scenario.name}`);

    // Invariant: the badge is a subset of what is pending, never more.
    assert.ok(
      state.count <= state.total,
      `count (${state.count}) must not exceed total (${state.total}) on ${scenario.name}`
    );
    // A non-clear rung always has something to report.
    if (state.key !== "clear") {
      assert.ok(
        state.count > 0,
        `${state.key} rung must have a non-zero badge count`
      );
    }
  }
});

test("getArdoiseIconState: every rung has a distinct Nerd Font glyph and a color role", () => {
  const rungs = ["clear", "pending", "due", "overdue"].map(
    (key) => ardoiseIconStateForKey(key)
  );
  assert.equal(rungs.filter(Boolean).length, 4);

  // A stateful mark must not change identity silently: no glyph repeats.
  const glyphs = new Set(rungs.map((r) => r.glyph));
  assert.equal(glyphs.size, 4, "each ladder rung needs its own glyph");

  // The first two rungs are lists of work; the last is a distinct silhouette.
  assert.notEqual(rungs[0].glyph, rungs[1].glyph);
  assert.notEqual(rungs[2].glyph, rungs[3].glyph);

  // Severity ramp: neutral -> neutral -> informational -> warning. A task due
  // today is on track, so it stays accent; only a genuinely late task
  // escalates past accent.
  assert.deepEqual(
    rungs.map((r) => r.role),
    ["foreground", "foreground", "accent", "warning"]
  );

  // Unknown keys are rejected rather than silently rendering a wrong rung.
  assert.equal(ardoiseIconStateForKey("nope"), null);
});

test("getArdoiseIconState: no rung uses the urgent role (red is reserved for errors)", () => {
  // Red is the shell's error channel. Using it for a late task would train the
  // eye to ignore it, so the task ladder must stay on the softer warning ramp
  // and leave urgent to genuine failure surfaces (QuickAdd title-required,
  // GitModal errors, invalid input). This fails loudly if someone reintroduces
  // red as a task severity.
  for (const key of ["clear", "pending", "due", "overdue"]) {
    const rung = ardoiseIconStateForKey(key);
    assert.ok(rung, `rung ${key} must exist`);
    assert.notEqual(
      rung.role,
      "urgent",
      `rung ${key} must not paint in urgent red`
    );
  }

  // Only the late rung escalates, and it escalates to warning specifically.
  // `timer_alert` (U+F1ACC) is used rather than a clock glyph so it cannot be
  // confused with the plain clock already reserved for reminders.
  const late = ardoiseIconStateForKey("overdue");
  assert.equal(late.role, "warning");
  assert.equal(late.glyph, "󱫌");

  // Due-today is informational, not a warning: a task due today is on track.
  assert.equal(ardoiseIconStateForKey("due").role, "accent");
});

test("makeProgressBar: renders visual progress block bars", () => {
  assert.equal(makeProgressBar(0, 0), "[░░░░░░░░]");
  assert.equal(makeProgressBar(0, 10), "[░░░░░░░░]");
  assert.equal(makeProgressBar(5, 10), "[████░░░░]");
  assert.equal(makeProgressBar(10, 10), "[████████]");
  assert.equal(makeProgressBar(1, 4, 4), "[█░░░]");
});

test("updateTodo: correctly updates notified flag and resets on new reminder", () => {
  const pastIso = new Date(Date.now() - 3600 * 1000).toISOString();
  let store = defaultStore();
  store = addTodo(store, "Test task", "", "personal", pastIso);
  const taskId = store.todos[0].id;
  assert.equal(store.todos[0].notified, false);

  // Update notified flag
  store = updateTodo(store, taskId, { notified: true });
  assert.equal(store.todos[0].notified, true);

  // When changing reminder, notified must reset to false
  const futureIso = new Date(Date.now() + 7200 * 1000).toISOString();
  store = updateTodo(store, taskId, { reminder: futureIso });
  assert.equal(store.todos[0].notified, false);
});

test("markTasksNotified: batch updates notified flag for multiple tasks", () => {
  let store = defaultStore();
  store = addTodo(store, "Task 1", "", "personal", "2026-09-21T10:00:00.000Z");
  store = addTodo(store, "Task 2", "", "personal", "2026-09-21T10:00:00.000Z");
  store = addTodo(store, "Task 3", "", "personal", "2026-09-21T10:00:00.000Z");

  const id1 = store.todos[0].id;
  const id3 = store.todos[2].id;

  const updated = markTasksNotified(store, [id1, id3]);
  assert.equal(updated.todos.find(t => t.id === id1)?.notified, true);
  assert.equal(updated.todos.find(t => t.id === store.todos[1].id)?.notified, false);
  assert.equal(updated.todos.find(t => t.id === id3)?.notified, true);
});

test("reminder loop prevention: pendingReminders never returns notified tasks", () => {
  const pastIso = new Date(Date.now() - 1800 * 1000).toISOString();
  let store = defaultStore();
  store = addTodo(store, "Overdue 1", "", "personal", pastIso);
  store = addTodo(store, "Overdue 2", "", "personal", pastIso);

  // Initially both are due
  const due = pendingReminders(store);
  assert.equal(due.length, 2);

  // After marking notified, pendingReminders must return 0, breaking any infinite loop
  const notifiedStore = markTasksNotified(store, due.map(t => t.id));
  const remainingDue = pendingReminders(notifiedStore);
  assert.equal(remainingDue.length, 0);
});

test("capitalizeTitle: capitalizes first letter and handles symbols/whitespace cleanly", () => {
  assert.equal(capitalizeTitle(""), "");
  assert.equal(capitalizeTitle(null), "");
  assert.equal(capitalizeTitle(undefined), "");
  assert.equal(capitalizeTitle("capitalize item title"), "Capitalize item title");
  assert.equal(capitalizeTitle("already Capitalized"), "Already Capitalized");
  assert.equal(capitalizeTitle("  spaced text"), "  Spaced text");
  assert.equal(capitalizeTitle("#hashtag first"), "#hashtag first");
  assert.equal(capitalizeTitle("123 numbers"), "123 numbers");
  assert.equal(capitalizeTitle("npm run check"), "Npm run check");
});

test("getFilteredTodos: orders tasks by due/reminder time first, then active, then last completed", () => {
  let store = defaultStore();

  const now = Date.now();
  const pastTime = new Date(now - 3600000).toISOString(); // 1h overdue
  const futureTime1 = new Date(now + 3600000).toISOString(); // due in 1h
  const futureTime2 = new Date(now + 7200000).toISOString(); // due in 2h

  // 1. Incomplete task with future reminder 2
  store = addTodo(store, "Future Task 2", "", "work", futureTime2);
  // 2. Incomplete task with future reminder 1
  store = addTodo(store, "Future Task 1", "", "work", futureTime1);
  // 3. Incomplete task with overdue reminder
  store = addTodo(store, "Overdue Task", "", "work", pastTime);
  // 4. Incomplete task without reminder (older)
  store = addTodo(store, "Older Active Task", "", "work", null);
  const tOlder = store.todos.find(t => t.title === "Older Active Task")!;
  tOlder.createdAt = 1000;
  tOlder.updatedAt = 1000;

  // 5. Incomplete task without reminder (newer)
  store = addTodo(store, "Newer Active Task", "", "work", null);
  const tNewer = store.todos.find(t => t.title === "Newer Active Task")!;
  tNewer.createdAt = 2000;
  tNewer.updatedAt = 2000;

  // 6. Completed task (older completed)
  store = addTodo(store, "First Completed Task", "", "work", null);
  const tDone1 = store.todos.find(t => t.title === "First Completed Task")!;
  tDone1.done = true;
  tDone1.createdAt = 1000;
  tDone1.updatedAt = 3000;

  // 7. Completed task (last completed)
  store = addTodo(store, "Last Completed Task", "", "work", null);
  const tDone2 = store.todos.find(t => t.title === "Last Completed Task")!;
  tDone2.done = true;
  tDone2.createdAt = 1000;
  tDone2.updatedAt = 4000;

  const sorted = getFilteredTodos(store, "work");
  const titles = sorted.map(t => t.title);

  // Expected sequence:
  // 1. Overdue Task (earliest reminder)
  // 2. Future Task 1 (earlier than Future 2)
  // 3. Future Task 2
  // 4. Newer Active Task (recency 2000 > 1000)
  // 5. Older Active Task
  // 6. Last Completed Task (last completed: recency 4000 > 3000)
  // 7. First Completed Task
  assert.deepEqual(titles, [
    "Overdue Task",
    "Future Task 1",
    "Future Task 2",
    "Newer Active Task",
    "Older Active Task",
    "Last Completed Task",
    "First Completed Task"
  ]);
});

test("compareTasks: correctly compares task priority according to due, active, and completed rules", () => {
  const tDueSoon = { id: 1, title: "Soon", done: false, reminder: "2026-09-23T14:00:00Z", createdAt: 100, description: "", profile: "work" };
  const tDueLater = { id: 2, title: "Later", done: false, reminder: "2026-09-23T18:00:00Z", createdAt: 200, description: "", profile: "work" };
  const tActiveNew = { id: 3, title: "Active New", done: false, reminder: null, createdAt: 500, updatedAt: 500, description: "", profile: "work" };
  const tActiveOld = { id: 4, title: "Active Old", done: false, reminder: null, createdAt: 100, updatedAt: 100, description: "", profile: "work" };
  const tDoneRecent = { id: 5, title: "Done Recent", done: true, reminder: null, createdAt: 100, updatedAt: 800, description: "", profile: "work" };
  const tDoneOlder = { id: 6, title: "Done Older", done: true, reminder: null, createdAt: 100, updatedAt: 300, description: "", profile: "work" };

  // Due tasks come before active tasks
  assert.ok(compareTasks(tDueSoon, tActiveNew) < 0);
  assert.ok(compareTasks(tActiveNew, tDueSoon) > 0);

  // Earliest due task comes first
  assert.ok(compareTasks(tDueSoon, tDueLater) < 0);
  assert.ok(compareTasks(tDueLater, tDueSoon) > 0);

  // Active tasks: newest comes first
  assert.ok(compareTasks(tActiveNew, tActiveOld) < 0);
  assert.ok(compareTasks(tActiveOld, tActiveNew) > 0);

  // Active tasks come before completed tasks
  assert.ok(compareTasks(tActiveOld, tDoneRecent) < 0);
  assert.ok(compareTasks(tDoneRecent, tActiveOld) > 0);

  // Completed tasks: last completed comes first
  assert.ok(compareTasks(tDoneRecent, tDoneOlder) < 0);
  assert.ok(compareTasks(tDoneOlder, tDoneRecent) > 0);
});

test("parseTaskInput: parses leading #project/repo, #tags, and preserves title", () => {
  // Project with repo and multiple tags
  const res1 = parseTaskInput("#omarchy/ardoise #ui #drawer Fix viewport jump on expand", "personal");
  assert.equal(res1.profile, "omarchy");
  assert.equal(res1.repo, "ardoise");
  assert.deepEqual(res1.tags, ["ui", "drawer"]);
  assert.equal(res1.title, "Fix viewport jump on expand");

  // Project without repo, with tags and embedded # in title
  const res2 = parseTaskInput("#omarchy #ui #panel Fix collision with issue #42 in C#", "personal");
  assert.equal(res2.profile, "omarchy");
  assert.equal(res2.repo, null);
  assert.deepEqual(res2.tags, ["ui", "panel"]);
  assert.equal(res2.title, "Fix collision with issue #42 in C#");

  // Space after hashtag (# work)
  const res3 = parseTaskInput("# work Clean room", "personal");
  assert.equal(res3.profile, "work");
  assert.equal(res3.repo, null);
  assert.deepEqual(res3.tags, []);
  assert.equal(res3.title, "Clean room");

  // Fallback embedded hashtag
  const res4 = parseTaskInput("Buy milk #shopping", "personal");
  assert.equal(res4.profile, "shopping");
  assert.equal(res4.repo, null);
  assert.deepEqual(res4.tags, []);
  assert.equal(res4.title, "Buy milk");

  // Plain task without hashtags
  const res5 = parseTaskInput("Simple standalone task", "work");
  assert.equal(res5.profile, "work");
  assert.equal(res5.repo, null);
  assert.deepEqual(res5.tags, []);
  assert.equal(res5.title, "Simple standalone task");

  // Trailing tags after task title (#profile at first, text, #tag at end)
  const res6 = parseTaskInput("#work Fix navbar #ui", "personal");
  assert.equal(res6.profile, "work");
  assert.equal(res6.repo, null);
  assert.deepEqual(res6.tags, ["ui"]);
  assert.equal(res6.title, "Fix navbar");

  // Multiple trailing tags
  const res7 = parseTaskInput("#work Fix navbar #ui #urgent", "personal");
  assert.equal(res7.profile, "work");
  assert.equal(res7.repo, null);
  assert.deepEqual(res7.tags, ["ui", "urgent"]);
  assert.equal(res7.title, "Fix navbar");

  // Embedded hashtags in fallback with trailing tag
  const res8 = parseTaskInput("Buy milk #work #shopping", "personal");
  assert.equal(res8.profile, "work");
  assert.equal(res8.repo, null);
  assert.deepEqual(res8.tags, ["shopping"]);
  assert.equal(res8.title, "Buy milk");

  // Issue numbers (#42) preserved in title while trailing tags are parsed
  const res9 = parseTaskInput("#work Fix issue #42 in C# #ui", "personal");
  assert.equal(res9.profile, "work");
  assert.equal(res9.repo, null);
  assert.deepEqual(res9.tags, ["ui"]);
  assert.equal(res9.title, "Fix issue #42 in C#");
  assert.equal(res9.explicitProfile, "work");

  // Verify explicitProfile contract across styles
  assert.equal(res1.explicitProfile, "omarchy");
  assert.equal(res2.explicitProfile, "omarchy");
  assert.equal(res3.explicitProfile, "work");
  assert.equal(res4.explicitProfile, "shopping");
  assert.equal(res5.explicitProfile, null);
  assert.equal(res6.explicitProfile, "work");
  assert.equal(res7.explicitProfile, "work");
  assert.equal(res8.explicitProfile, "work");
  assert.equal(parseTaskInput("", "personal").explicitProfile, null);
});

test("parseTaskInput & getSortedProfiles: dynamic profile synchronization", () => {
  // Input without hashtag preserves defaultProfile and reports explicitProfile: null
  const noTag = parseTaskInput("Do building mechanic", "kensaverien");
  assert.equal(noTag.profile, "kensaverien");
  assert.equal(noTag.explicitProfile, null);

  // Input with new hashtag reports new explicitProfile
  const withTag = parseTaskInput("Do building mechanic #brandnew", "kensaverien");
  assert.equal(withTag.profile, "brandnew");
  assert.equal(withTag.explicitProfile, "brandnew");

  // Input with leading hashtag reports new explicitProfile
  const leadingTag = parseTaskInput("#superproject Do building mechanic", "kensaverien");
  assert.equal(leadingTag.profile, "superproject");
  assert.equal(leadingTag.explicitProfile, "superproject");

  // getSortedProfiles must include the selectedProfile / currentFilter even if not in store.profiles or todos
  const initial = defaultStore();
  const sorted = getSortedProfiles(initial, false, "brandnew");
  assert.ok(sorted.includes("brandnew"), "getSortedProfiles must include brandnew when passed as currentFilter");

  const activeOnly = getSortedProfiles(initial, true, "brandnew");
  assert.ok(activeOnly.includes("brandnew"), "getSortedProfiles(onlyActive=true) must include currentFilter");
});

test("parseTaskInput & addTodo: input containing only hashtags yields empty title and prevents task creation", () => {
  // Only project/repo
  const res1 = parseTaskInput("#ardoise/widget", "personal");
  assert.equal(res1.profile, "ardoise");
  assert.equal(res1.repo, "widget");
  assert.deepEqual(res1.tags, []);
  assert.equal(res1.title, "");

  // Multiple hashtags only
  const res2 = parseTaskInput("#ardoise #widget #urgent", "personal");
  assert.equal(res2.profile, "ardoise");
  assert.equal(res2.repo, null);
  assert.deepEqual(res2.tags, ["widget", "urgent"]);
  assert.equal(res2.title, "");

  // Single hashtag
  const res3 = parseTaskInput("#work", "personal");
  assert.equal(res3.profile, "work");
  assert.equal(res3.title, "");

  // Attempting addTodo with only hashtags and a description must return store unmodified
  const initial = defaultStore();
  const result = addTodo(initial, "#ardoise/widget", "Detailed notes about widget layout");
  assert.equal(result.todos.length, 0, "addTodo must not create a task when title is missing");
  assert.deepEqual(result, initial, "Store must remain untouched when title is missing");
});

test("normalizeLocation: normalizes string, object, and path formats", () => {
  // String shorthand
  assert.deepEqual(normalizeLocation("~/Work/omarchy-ardoise"), {
    repo: null,
    subpath: null,
    localPath: "~/Work/omarchy-ardoise"
  });

  // Structured object
  assert.deepEqual(normalizeLocation({
    repo: "Tablerase/omarchy-ardoise",
    subpath: "ui/",
    localPath: "~/Work/ardoise"
  }), {
    repo: "Tablerase/omarchy-ardoise",
    subpath: "ui/",
    localPath: "~/Work/ardoise"
  });

  // Path alias in object
  assert.deepEqual(normalizeLocation({ path: "/var/log" }), {
    repo: null,
    subpath: null,
    localPath: "/var/log"
  });

  // Empty or invalid
  assert.equal(normalizeLocation(null), null);
  assert.equal(normalizeLocation(""), null);
  assert.equal(normalizeLocation({}), null);
});

test("addTodo & updateTodo: stores repo, tags, and location, and supports tag/repo filtering", () => {
  let store = defaultStore();

  // Add task with #omarchy/ardoise #ui and explicit location
  store = addTodo(
    store,
    "#omarchy/ardoise #ui #panel Auto-scroll top",
    "Detailed notes",
    "personal",
    null,
    { subpath: "ui/", localPath: "~/Work/ardoise" }
  );

  assert.equal(store.todos.length, 1);
  const task = store.todos[0];
  assert.equal(task.profile, "omarchy");
  assert.equal(task.repo, "ardoise");
  assert.deepEqual(task.tags, ["ui", "panel"]);
  assert.deepEqual(task.location, {
    repo: "ardoise",
    subpath: "ui/",
    localPath: "~/Work/ardoise"
  });

  // Add second task in different repo under same project
  store = addTodo(
    store,
    "#omarchy/shell #ipc Add window hook",
    "",
    "personal"
  );
  assert.equal(store.todos.length, 2);

  // Filter by tag
  const uiTasks = getFilteredTodos(store, "all", "ui");
  assert.equal(uiTasks.length, 1);
  assert.equal(uiTasks[0].title, "Auto-scroll top");

  // Filter by repo
  const shellTasks = getFilteredTodos(store, "omarchy", undefined, "shell");
  assert.equal(shellTasks.length, 1);
  assert.equal(shellTasks[0].title, "Add window hook");

  // Update task tags and location
  store = updateTodo(store, task.id, {
    tags: ["ui", "v2"],
    location: "~/Custom/Path"
  });
  const updatedTask = store.todos.find((t: any) => t.id === task.id);
  assert.deepEqual(updatedTask?.tags, ["ui", "v2"]);
  assert.deepEqual(updatedTask?.location, {
    repo: null,
    subpath: null,
    localPath: "~/Custom/Path"
  });
  assert.equal(updatedTask?.repo, null);

  // Re-attach context with repo and localPath
  store = updateTodo(store, task.id, {
    location: { repo: "Tablerase/omarchy-ardoise", localPath: "~/Work/ardoise" }
  });
  const reattached = store.todos.find((t: any) => t.id === task.id);
  assert.equal(reattached?.repo, "Tablerase/omarchy-ardoise");
  assert.deepEqual(reattached?.location, {
    repo: "Tablerase/omarchy-ardoise",
    subpath: null,
    localPath: "~/Work/ardoise"
  });

  // Removing context via location: null also clears repo
  store = updateTodo(store, task.id, {
    location: null
  });
  const stripped = store.todos.find((t: any) => t.id === task.id);
  assert.equal(stripped?.location, null);
  assert.equal(stripped?.repo, null);

  // Explicitly passing repo: null and location: null
  store = updateTodo(store, task.id, {
    location: { repo: "foo/bar", localPath: "/tmp" },
    repo: "foo/bar"
  });
  store = updateTodo(store, task.id, {
    location: null,
    repo: null
  });
  const fullyCleared = store.todos.find((t: any) => t.id === task.id);
  assert.equal(fullyCleared?.location, null);
  assert.equal(fullyCleared?.repo, null);
});

test("mergeStores: 3-way conflict-free store merging", () => {
  const localStore = {
    version: 1,
    activeProfile: "work",
    profiles: ["personal", "work", "project-a"],
    todos: [
      {
        id: 101,
        title: "Task 1 local update",
        description: "",
        profile: "work",
        done: true,
        createdAt: 1000,
        updatedAt: 5000
      },
      {
        id: 102,
        title: "Local only task",
        description: "",
        profile: "personal",
        done: false,
        createdAt: 2000,
        updatedAt: 2000
      }
    ]
  };

  const remoteStore = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "project-b"],
    todos: [
      {
        id: 101,
        title: "Task 1 older remote",
        description: "remote note",
        profile: "work",
        done: false,
        createdAt: 1000,
        updatedAt: 4000
      },
      {
        id: 103,
        title: "Remote only task",
        description: "from laptop",
        profile: "project-b",
        done: false,
        createdAt: 3000,
        updatedAt: 3000
      }
    ]
  };

  const merged = mergeStores(localStore, remoteStore);

  // Profiles unioned
  assert.deepEqual(merged.profiles, ["personal", "work", "project-a", "project-b"]);
  assert.equal(merged.activeProfile, "work");

  // Todos: 3 total
  assert.equal(merged.todos.length, 3);

  // Task 101 took local because updatedAt 5000 > 4000
  const t101 = merged.todos.find((t: any) => t.id === 101);
  assert.equal(t101?.title, "Task 1 local update");
  assert.equal(t101?.done, true);

  // Both local-only and remote-only tasks preserved
  assert.ok(merged.todos.some((t: any) => t.id === 102));
  assert.ok(merged.todos.some((t: any) => t.id === 103));

  // ProfileIcons unioned/merged
  const localWithIcons = { ...localStore, profileIcons: { work: "󱓷", "project-a": "󱓷" } };
  const remoteWithIcons = { ...remoteStore, profileIcons: { work: "󰈚", "project-b": "󰄞" } };
  const mergedIcons = mergeStores(localWithIcons, remoteWithIcons);
  assert.deepEqual(mergedIcons.profileIcons, {
    work: "󰈚",
    "project-a": "󱓷",
    "project-b": "󰄞"
  });
});

test("mergeArchives: deduplicates by id and takes latest completedAt", () => {
  const localArchive = {
    version: 1,
    archived: [
      { id: 1, title: "Old task", completedAt: 1000 },
      { id: 2, title: "Shared task", completedAt: 2000 }
    ]
  };
  const remoteArchive = {
    version: 1,
    archived: [
      { id: 2, title: "Shared task re-completed", completedAt: 3000 },
      { id: 3, title: "Remote archived task", completedAt: 2500 }
    ]
  };

  const merged = mergeArchives(localArchive, remoteArchive);
  assert.equal(merged.archived.length, 3);
  // Sorted by completedAt descending
  assert.equal(merged.archived[0].id, 2);
  assert.equal(merged.archived[0].completedAt, 3000);
  assert.equal(merged.archived[1].id, 3);
  assert.equal(merged.archived[2].id, 1);
});

test("filterMissingTasks: finds tasks present in snapshot but absent currently", () => {
  const current = {
    version: 1,
    todos: [{ id: 10, title: "Existing" }]
  };
  const snapshot = {
    version: 1,
    todos: [
      { id: 10, title: "Existing" },
      { id: 20, title: "Deleted task" },
      { id: 30, title: "Another deleted task" }
    ]
  };

  const missing = filterMissingTasks(current, snapshot);
  assert.equal(missing.length, 2);
  assert.equal(missing[0].id, 20);
  assert.equal(missing[1].id, 30);
});

test("cloneTask: deep copies task, normalizes schema, and strips transient diff metadata", () => {
  const raw = {
    id: 12345,
    title: "clean me",
    profile: "work",
    done: false,
    diffStatus: "removed",
    diffDetail: "deleted",
    isMissing: true,
    extraFutureField: "preserve-me"
  };

  const cloned = cloneTask(raw);
  assert.ok(cloned);
  assert.equal(cloned.id, 12345);
  assert.equal(cloned.title, "Clean me");
  assert.equal(cloned.profile, "work");
  assert.equal(cloned.done, false);
  assert.equal((cloned as any).diffStatus, undefined, "diffStatus must be stripped");
  assert.equal((cloned as any).diffDetail, undefined, "diffDetail must be stripped");
  assert.equal((cloned as any).isMissing, undefined, "isMissing must be stripped");
  assert.equal((cloned as any).extraFutureField, "preserve-me", "future fields must be preserved");

  // Mutating original should not affect clone
  raw.title = "mutated";
  assert.equal(cloned.title, "Clean me");
});

function measureLatencyMs<T>(budgetMs: number, fn: () => T): { value: T; ms: number } {
  const t0 = performance.now();
  let value = fn();
  let ms = performance.now() - t0;
  // Under parallel test-runner CPU load, a single V8 GC pause or OS scheduling
  // slice can cause a one-off wall-clock spike; retry once so only real latency
  // regressions fail the budget.
  if (ms >= budgetMs) {
    const t1 = performance.now();
    value = fn();
    ms = Math.min(ms, performance.now() - t1);
  }
  return { value, ms };
}

test("scale performance: handles 500 active tasks within strict latency budgets", () => {
  const now = Date.now();
  const tasks = [];
  const profiles = ["personal", "work", "project-x", "devops"];

  for (let i = 0; i < 500; i++) {
    tasks.push({
      id: now + i,
      title: `Task #${i + 1} scale test item with details and extra context`,
      description: `Task ${i + 1} description and notes.`,
      profile: profiles[i % profiles.length],
      repo: i % 3 === 0 ? "omarchy-ardoise" : null,
      tags: ["scale", `tag-${i % 5}`],
      location: i % 2 === 0 ? "/home/rcutte/Work/tries/omarchy-ardoise" : null,
      reminder: i % 10 === 0 ? new Date(now + 3600000).toISOString() : null,
      done: i % 7 === 0,
      createdAt: now - i * 60000
    });
  }

  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: profiles,
    todos: tasks
  };

  const { value: filtered, ms: tFilter } = measureLatencyMs(50, () => getFilteredTodos(store, "all"));
  const { value: pendingCount, ms: tCount } = measureLatencyMs(10, () => getPendingCount(store, "all"));
  const { ms: tUrgency } = measureLatencyMs(25, () => getTaskUrgencyBreakdown(store));

  assert.equal(filtered.length, 500);
  assert.ok(pendingCount > 0, "Pending count should be greater than 0");
  assert.ok(tFilter < 50, `getFilteredTodos for 500 tasks took ${tFilter.toFixed(2)}ms (expected <50ms)`);
  assert.ok(tCount < 10, `getPendingCount for 500 tasks took ${tCount.toFixed(2)}ms (expected <10ms)`);
  assert.ok(tUrgency < 25, `getTaskUrgencyBreakdown for 500 tasks took ${tUrgency.toFixed(2)}ms (expected <25ms)`);
});

test("scale performance: handles 5,000 archived tasks and merge without degradation", () => {
  const now = Date.now();
  const archived = [];

  for (let i = 0; i < 5000; i++) {
    archived.push({
      id: now + i,
      title: `Archived task #${i + 1}`,
      description: "Archived notes",
      profile: "personal",
      tags: ["archived"],
      createdAt: now - i * 60000,
      completedAt: now - i * 1000
    });
  }

  const archiveData = { version: 1, archived };
  const rawJson = JSON.stringify(archiveData);

  const { value: normalized, ms: tNorm } = measureLatencyMs(100, () => normalizeArchive(rawJson));

  assert.equal(normalized.archived.length, 5000);
  assert.ok(tNorm < 100, `normalizeArchive for 5,000 tasks took ${tNorm.toFixed(2)}ms (expected <100ms)`);

  const dummyStore = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [
      { id: now + 99999, title: "Just completed", done: true, profile: "personal" }
    ]
  };

  const { value: res, ms: tClear } = measureLatencyMs(100, () => archiveCompleted(dummyStore, "all", rawJson));

  assert.equal(res.clearedCount, 1);
  assert.equal(res.updatedArchive.archived.length, 5001);
  assert.ok(tClear < 100, `archiveCompleted with 5,000 tasks took ${tClear.toFixed(2)}ms (expected <100ms)`);
});

test("scale performance: archive restore path (parse, filter, unarchive) over 5,000 items", () => {
  const now = Date.now();
  const archived = [];
  for (let i = 0; i < 5000; i++) {
    archived.push({
      id: now + i,
      title: `Archived task #${i + 1} ${i % 2 === 0 ? "alpha" : "beta"}`,
      description: "Archived notes for filtering",
      profile: i % 3 === 0 ? "work" : "personal",
      repo: i % 4 === 0 ? "omarchy-ardoise" : null,
      tags: ["archived", `tag-${i % 5}`],
      createdAt: now - i * 60000,
      completedAt: now - i * 1000
    });
  }
  const rawJson = JSON.stringify({ version: 1, archived });

  const { value: tasks, ms: tParse } = measureLatencyMs(100, () => getArchivedTasks(rawJson));
  assert.equal(tasks.length, 5000);
  assert.ok(tParse < 100, `getArchivedTasks for 5,000 tasks took ${tParse.toFixed(2)}ms (expected <100ms)`);

  const { value: filtered, ms: tFilter } = measureLatencyMs(50, () => filterArchivedTasks(tasks, "alpha tag-3"));
  assert.ok(filtered.length > 0, "filter must match something");
  assert.ok(tFilter < 50, `filterArchivedTasks for 5,000 tasks took ${tFilter.toFixed(2)}ms (expected <50ms)`);

  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work"],
    todos: [{ id: now + 999999, title: "Active", done: false, profile: "personal", createdAt: now }]
  };
  const { value: res, ms: tUnarchive } = measureLatencyMs(100, () => unarchive(store, rawJson, now + 123));
  assert.ok(res.restored, "the requested task must be restored");
  assert.equal(res.updatedArchive.archived.length, 4999);
  assert.ok(tUnarchive < 100, `unarchive over 5,000 archived tasks took ${tUnarchive.toFixed(2)}ms (expected <100ms)`);
});

test("scale performance: handles tag indexing and searching over 1,000 tasks and 5,000 archived items within strict latency budgets", () => {
  const now = Date.now();
  const tasks = [];
  for (let i = 0; i < 1000; i++) {
    tasks.push({
      id: now + i,
      title: `Active task #${i + 1}`,
      tags: [`tag-${i % 25}`, "shared", `batch-${i % 5}`],
      done: i % 10 === 0,
      updatedAt: now - i * 1000,
      createdAt: now - i * 2000
    });
  }

  const archived = [];
  for (let j = 0; j < 5000; j++) {
    archived.push({
      id: now + 100000 + j,
      title: `Archived task #${j + 1}`,
      tags: [`arch-${j % 30}`, "shared"],
      completedAt: now - j * 500
    });
  }

  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: tasks
  };

  const archive = {
    version: 1,
    archived: archived
  };

  // 1. Initial tag indexing across all 1,000 active + 5,000 archived tasks
  const { value: allTags, ms: tInitial } = measureLatencyMs(25, () => {
    invalidateTagCache();
    return getAllTags(store, archive);
  });
  assert.ok(allTags.length > 50, "must extract all distinct tags");
  assert.ok(tInitial < 25, `initial tag indexing for 6,000 tasks took ${tInitial.toFixed(2)}ms (expected <25ms)`);

  // 2. Cached retrieval on subsequent keystrokes (simulating active typing)
  const { ms: tCached } = measureLatencyMs(10, () => {
    for (let k = 0; k < 100; k++) {
      searchTags(store, `tag-${k % 5}`, archive);
    }
  });
  assert.ok(tCached < 10, `100 successive tag searches took ${tCached.toFixed(2)}ms (expected <10ms)`);

  // 3. getTagCounts provides O(1) lookup dictionary
  const counts = getTagCounts(store, archive);
  assert.equal(counts["shared"], 6000, "shared tag must be counted across all 1,000 active and 5,000 archived tasks");
  assert.equal(typeof counts["tag-0"], "number");
});

test("versioning & extensibility: normalizeTask preserves unknown/future extension fields", () => {
  const futureRaw = {
    id: 12345,
    title: "Future task",
    description: "Task from a future schema version",
    profile: "work",
    priority: "high",
    subtasks: [{ id: 1, text: "Subtask 1", done: false }],
    recurrence: { freq: "weekly", interval: 1 },
    customMetadata: { score: 99 }
  };

  const normalized = normalizeTask(futureRaw);
  assert.ok(normalized, "Task should be normalized");
  assert.equal(normalized.title, "Future task");
  assert.equal(normalized.profile, "work");
  // Assert future fields are preserved without data loss
  assert.equal(normalized.priority, "high");
  assert.deepEqual(normalized.subtasks, [{ id: 1, text: "Subtask 1", done: false }]);
  assert.deepEqual(normalized.recurrence, { freq: "weekly", interval: 1 });
  assert.deepEqual(normalized.customMetadata, { score: 99 });
});

test("versioning & extensibility: normalize preserves future schema version and root properties", () => {
  assert.equal(CURRENT_SCHEMA_VERSION, 1);
  assert.equal(CURRENT_ARCHIVE_VERSION, 1);

  const futureStore = {
    version: 2,
    activeProfile: "work",
    profiles: ["personal", "work", "research"],
    profileIcons: {
      work: "󱓷",
      research: "󰄬",
      empty: "   "
    },
    todos: [
      { id: 1, title: "v2 task", profile: "work", priority: "critical" }
    ],
    workspaceSettings: { theme: "dark", autoArchiveDays: 30 }
  };

  const normalized = normalize(JSON.stringify(futureStore));
  // Must not downgrade version 2 to version 1
  assert.equal(normalized.version, 2);
  assert.equal(normalized.activeProfile, "work");
  assert.equal(normalized.todos.length, 1);
  assert.equal(normalized.todos[0].priority, "critical");
  // Custom profile icons normalized
  assert.deepEqual(normalized.profileIcons, {
    work: "󱓷",
    research: "󰄬"
  });
  // Root level extension properties must be preserved
  assert.deepEqual(normalized.workspaceSettings, { theme: "dark", autoArchiveDays: 30 });
});

test("versioning & extensibility: mergeStores resolves version skew adopting the higher schema version", () => {
  const localV1 = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work"],
    todos: [
      { id: 10, title: "Local task v1", done: false, updatedAt: 1000 }
    ]
  };

  const remoteV2 = {
    version: 2,
    activeProfile: "work",
    profiles: ["personal", "work", "research"],
    todos: [
      { id: 20, title: "Remote task v2", done: false, priority: "urgent", updatedAt: 2000 }
    ]
  };

  const merged = mergeStores(localV1, remoteV2);
  // Merged store must adopt the higher version (v2) and preserve tasks and v2 fields
  assert.equal(merged.version, 2);
  assert.equal(merged.todos.length, 2);
  const v2Task = merged.todos.find((t) => t.id === 20);
  assert.ok(v2Task, "Remote v2 task should be present");
  assert.equal(v2Task.priority, "urgent");
});

test("versioning & extensibility: normalizeArchive preserves future archive versions and extra task properties", () => {
  const futureArchive = {
    version: 3,
    archived: [
      {
        id: 99,
        title: "Archived future task",
        profile: "work",
        category: "billing",
        completedAt: 50000
      }
    ]
  };

  const normArc = normalizeArchive(JSON.stringify(futureArchive));
  assert.equal(normArc.version, 3);
  assert.equal(normArc.archived.length, 1);
  assert.equal(normArc.archived[0].category, "billing");

  const localArcV1 = {
    version: 1,
    archived: [{ id: 1, title: "Old archived", completedAt: 10000 }]
  };
  const mergedArc = mergeArchives(localArcV1, futureArchive);
  assert.equal(mergedArc.version, 3);
  assert.equal(mergedArc.archived.length, 2);
  assert.equal(mergedArc.archived[0].id, 99);
  assert.equal(mergedArc.archived[0].category, "billing");
});

test("searchProfiles: searches profiles with substring and hashtag support", () => {
  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "omarchy-dev", "research"],
    todos: [
      { id: 1, title: "task 1", profile: "work", done: false },
      { id: 2, title: "task 2", profile: "work", done: false },
      { id: 3, title: "task 3", profile: "omarchy-dev", done: false }
    ]
  };

  // Empty or undefined returns all sorted profiles
  const allProfs = searchProfiles(store);
  assert.deepEqual(allProfs, ["work", "omarchy-dev", "personal", "research"]);

  // Substring match
  assert.deepEqual(searchProfiles(store, "dev"), ["omarchy-dev"]);
  assert.deepEqual(searchProfiles(store, "search"), ["research"]);
  assert.deepEqual(searchProfiles(store, "arch"), ["omarchy-dev", "research"]);
  assert.deepEqual(searchProfiles(store, "work"), ["work"]);

  // Strips leading hashtag
  assert.deepEqual(searchProfiles(store, "#work"), ["work"]);
  assert.deepEqual(searchProfiles(store, "##omarchy"), ["omarchy-dev"]);

  // Case insensitive
  assert.deepEqual(searchProfiles(store, "PERSONAL"), ["personal"]);

  // No match
  assert.deepEqual(searchProfiles(store, "nonexistent"), []);
});

test("getAllTags: extracts unique tags sorted by usage frequency descending then alphabetical", () => {
  assert.deepEqual(getAllTags(null), []);
  assert.deepEqual(getAllTags(undefined), []);
  assert.deepEqual(getAllTags({ version: 1, activeProfile: "personal", profiles: [], todos: [] }), []);

  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [
      { id: 1, title: "Task 1", tags: ["backend", "urgent"], done: false },
      { id: 2, title: "Task 2", tags: ["frontend", "urgent"], done: false },
      { id: 3, title: "Task 3", tags: ["urgent", "api"], done: false },
      { id: 4, title: "Task 4", tags: ["frontend"], done: false },
      { id: 5, title: "Task 5", done: false } // no tags
    ]
  };

  // urgent has 3, frontend has 2, api and backend have 1 each (api before backend alphabetically)
  assert.deepEqual(getAllTags(store), ["urgent", "frontend", "api", "backend"]);
});

test("searchTags: searches tags with substring and hashtag support", () => {
  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [
      { id: 1, title: "Task 1", tags: ["backend", "urgent"], done: false },
      { id: 2, title: "Task 2", tags: ["frontend", "urgent"], done: false },
      { id: 3, title: "Task 3", tags: ["urgent", "ui-component"], done: false }
    ]
  };

  // Empty or undefined returns all sorted tags
  assert.deepEqual(searchTags(store), ["urgent", "backend", "frontend", "ui-component"]);
  assert.deepEqual(searchTags(store, ""), ["urgent", "backend", "frontend", "ui-component"]);

  // Substring match
  assert.deepEqual(searchTags(store, "end"), ["backend", "frontend"]);
  assert.deepEqual(searchTags(store, "comp"), ["ui-component"]);

  // Strips leading hashtag
  assert.deepEqual(searchTags(store, "#urgent"), ["urgent"]);
  assert.deepEqual(searchTags(store, "##back"), ["backend"]);

  // Case insensitive
  assert.deepEqual(searchTags(store, "FRONTEND"), ["frontend"]);

  // No match
  assert.deepEqual(searchTags(store, "nonexistent"), []);
});

test("updateTodo tag removal: preserves other tasks sharing the tag and cleans up orphans from getAllTags", () => {
  let store: any = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [
      { id: 1, title: "Task 1", tags: ["alpha", "beta"], done: false, createdAt: 1000, updatedAt: 1000 },
      { id: 2, title: "Task 2", tags: ["beta", "gamma"], done: false, createdAt: 1000, updatedAt: 1000 }
    ]
  };

  // 1. Initial state check
  assert.ok(getAllTags(store).includes("beta"));

  // 2. Remove "beta" from Task 1 only
  store = updateTodo(store, 1, { tags: ["alpha"] });
  const t1 = store.todos.find((t: any) => t.id === 1);
  const t2 = store.todos.find((t: any) => t.id === 2);
  assert.deepEqual(t1.tags, ["alpha"]);
  // Task 2 must strictly preserve its tags (isolation guarantee)
  assert.deepEqual(t2.tags, ["beta", "gamma"]);
  // "beta" must still exist in the store because Task 2 still uses it
  assert.ok(getAllTags(store).includes("beta"));
  assert.ok(searchTags(store, "beta").includes("beta"));

  // 3. Remove "beta" from Task 2 as well
  store = updateTodo(store, 2, { tags: ["gamma"] });
  const t2After = store.todos.find((t: any) => t.id === 2);
  assert.deepEqual(t2After.tags, ["gamma"]);
  // Now "beta" is not used anywhere; it must disappear from getAllTags without lingering ghost entries
  assert.equal(getAllTags(store).includes("beta"), false);
  assert.equal(searchTags(store, "beta").includes("beta"), false);
});

test("getFilteredTodos: live search across title, notes, tags, repo, and #profile", () => {
  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "omarchy"],
    todos: [
      {
        id: 1,
        title: "Implement auth login flow",
        description: "Must support OAuth2 and PKCE tokens",
        profile: "work",
        repo: "backend-api",
        tags: ["security", "auth"],
        done: false,
        createdAt: 1000
      },
      {
        id: 2,
        title: "Fix button hover style",
        description: "Need subtle opacity animation on hover",
        profile: "personal",
        tags: ["ui", "css"],
        location: { repo: "Tablerase/omarchy-ardoise", localPath: "~/Work/ardoise" },
        done: false,
        createdAt: 2000
      },
      {
        id: 3,
        title: "Refactor database migrations",
        description: "Clean up schema v1 migration script",
        profile: "work",
        repo: "backend-api",
        tags: ["database"],
        done: true,
        createdAt: 3000
      }
    ]
  };

  // Search by title substring
  const titleMatch = getFilteredTodos(store, "all", "all", "all", "login");
  assert.equal(titleMatch.length, 1);
  assert.equal(titleMatch[0].id, 1);

  // Search by description / notes
  const descMatch = getFilteredTodos(store, "all", "all", "all", "PKCE");
  assert.equal(descMatch.length, 1);
  assert.equal(descMatch[0].id, 1);

  const notesMatch = getFilteredTodos(store, "all", "all", "all", "opacity animation");
  assert.equal(notesMatch.length, 1);
  assert.equal(notesMatch[0].id, 2);

  // Search by tag
  const tagMatch = getFilteredTodos(store, "all", "all", "all", "css");
  assert.equal(tagMatch.length, 1);
  assert.equal(tagMatch[0].id, 2);

  // Search by repo name (direct or location)
  const repoMatch = getFilteredTodos(store, "all", "all", "all", "ardoise");
  assert.equal(repoMatch.length, 1);
  assert.equal(repoMatch[0].id, 2);

  // Search by #profile query across all profiles
  const hashMatch = getFilteredTodos(store, "work", "all", "all", "#personal");
  assert.equal(hashMatch.length, 1);
  assert.equal(hashMatch[0].id, 2);

  // Search respecting currentFilter when not using hashtag
  const scopedMatch = getFilteredTodos(store, "work", "all", "all", "backend");
  assert.equal(scopedMatch.length, 2);

  // Query with no match
  const noneMatch = getFilteredTodos(store, "all", "all", "all", "xyz12345");
  assert.equal(noneMatch.length, 0);
});

test("getAllTags & searchTags: extracts unique tags sorted by frequency and supports querying", () => {
  let store = defaultStore();
  store = addTodo(store, "Task 1", "", "work");
  const id1 = store.todos[0].id;
  store = updateTodo(store, id1, { tags: ["urgent", "bug", "frontend"] });

  store = addTodo(store, "Task 2", "", "work");
  const id2 = store.todos[0].id;
  store = updateTodo(store, id2, { tags: ["bug", "backend"] });

  store = addTodo(store, "Task 3", "", "personal");
  const id3 = store.todos[0].id;
  store = updateTodo(store, id3, { tags: ["bug"] });

  const allTags = getAllTags(store);
  // 'bug' count = 3, others count = 1
  assert.equal(allTags[0], "bug");
  assert.deepEqual(allTags.slice(1).sort(), ["backend", "frontend", "urgent"]);

  // Test searchTags
  assert.deepEqual(searchTags(store, "bu"), ["bug"]);
  assert.deepEqual(searchTags(store, "#bug"), ["bug"]);
  assert.deepEqual(searchTags(store, "end").sort(), ["backend", "frontend"]);
  assert.deepEqual(searchTags(store, "nonexistent"), []);
  assert.equal(searchTags(store, "").length, 4);
});

test("resolveDefaultProfile: 3-tier resolution hierarchy (location > last used > default)", () => {
  // Tier 3: Empty store defaults to activeProfile or personal
  assert.equal(resolveDefaultProfile(null), "personal");
  assert.equal(resolveDefaultProfile(undefined), "personal");
  assert.equal(resolveDefaultProfile({ version: 1, activeProfile: "work", profiles: ["work"], todos: [] }), "work");

  // Tier 3: Outside workspace (browser, desktop apps) - defaults to activeProfile or personal
  const storeWithTasks = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "omarchy"],
    todos: [
      { id: 1, title: "Old task", profile: "work", createdAt: 1000, updatedAt: 1000, done: false },
      { id: 2, title: "Latest task", profile: "omarchy", createdAt: 2000, updatedAt: 3000, done: false },
      { id: 3, title: "Older task", profile: "personal", createdAt: 1500, done: false }
    ]
  };
  assert.equal(resolveDefaultProfile(storeWithTasks, null), "personal");
  assert.equal(resolveDefaultProfile(storeWithTasks, undefined), "personal");
  assert.equal(resolveDefaultProfile(storeWithTasks, {}), "personal");
  assert.equal(resolveDefaultProfile({ ...storeWithTasks, activeProfile: "work" }, null), "work");

  // Tier 1: Matches location context to previous task with that location
  const storeWithLocations = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "omarchy", "client-x"],
    todos: [
      {
        id: 1,
        title: "Task in repo A",
        profile: "work",
        createdAt: 1000,
        updatedAt: 1000,
        done: false,
        location: { repo: "Company/RepoA", localPath: "~/Work/RepoA" }
      },
      {
        id: 2,
        title: "Newer task in repo B",
        profile: "omarchy",
        createdAt: 2000,
        updatedAt: 2000,
        done: false,
        location: { repo: "Tablerase/omarchy-ardoise", localPath: "~/Work/ardoise" }
      },
      {
        id: 3,
        title: "Latest global task in repo A with client-x profile",
        profile: "client-x",
        createdAt: 3000,
        updatedAt: 4000,
        done: false,
        location: { repo: "Company/RepoA", localPath: "~/Work/RepoA" }
      }
    ]
  };

  // Searching for RepoA context returns "client-x" (most recent task in RepoA)
  assert.equal(
    resolveDefaultProfile(storeWithLocations, { repo: "company/repoa", localPath: "~/Work/RepoA" }),
    "client-x"
  );

  // Searching for omarchy-ardoise context returns "omarchy" (task 2)
  assert.equal(
    resolveDefaultProfile(storeWithLocations, { repo: "Tablerase/omarchy-ardoise", localPath: "/tmp" }),
    "omarchy"
  );

  // Searching by localPath only
  assert.equal(
    resolveDefaultProfile(storeWithLocations, { repo: null, localPath: "~/Work/ardoise" }),
    "omarchy"
  );

  // Tier 1b: If no task has this location yet, candidate match from repo/repoName
  const storeWithCandidate = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "omarchy-dev"],
    todos: [
      { id: 1, title: "Global task", profile: "work", createdAt: 5000, done: false }
    ]
  };
  // repo is "Tablerase/omarchy-dev" -> candidate "omarchy-dev" exists in profiles!
  assert.equal(
    resolveDefaultProfile(storeWithCandidate, { repo: "Tablerase/omarchy-dev", repoName: "omarchy-dev" }),
    "omarchy-dev"
  );

  // If no candidate matches in profiles and no task has this location, fallback to global latest task (Tier 2)
  assert.equal(
    resolveDefaultProfile(storeWithCandidate, { repo: "Unknown/mystery-repo", repoName: "mystery-repo" }),
    "work"
  );
});

test("contextProfiles MRU: persistence, archive survival, ancestor fallback, reassignment, pruning & mergeStores", () => {
  // 1. addTodo with repo location records repo:<lowercased> key and survives clearing/archiving all tasks
  let s = defaultStore();
  s = addTodo(s, "Fix Herdr detection", "", "ardoise", null, {
    repo: "Tablerase/omarchy-ardoise",
    subpath: "tools",
    localPath: "~/Work/tries/2026-09-21-omarchy-todo-plugin/tools"
  });
  assert.ok(s.contextProfiles && s.contextProfiles["repo:tablerase/omarchy-ardoise"]);
  assert.equal(s.contextProfiles["repo:tablerase/omarchy-ardoise"].profile, "ardoise");
  // Must NOT redundantly store local machine path when repo is present
  assert.equal(Object.keys(s.contextProfiles).length, 1);

  // Clear all tasks (simulating archiving everything for that repo)
  const taskId = s.todos[0].id;
  s = toggleTodo(s, taskId);
  s = clearCompleted(s);
  assert.equal(s.todos.length, 0);
  // Even with 0 active tasks, contextProfiles MRU remembers "ardoise"
  assert.equal(
    resolveDefaultProfile(s, { repo: "Tablerase/omarchy-ardoise", localPath: "~/DifferentMachine/ardoise" }),
    "ardoise"
  );

  // 2. addTodo with location=null (detached chip) does NOT overwrite workspace MRU
  s = addTodo(s, "Buy milk", "", "personal", null, null);
  assert.equal(
    resolveDefaultProfile(s, { repo: "Tablerase/omarchy-ardoise" }),
    "ardoise"
  );
  // Non-workspace (browser/Discord) still uses activeProfile ("personal")
  assert.equal(resolveDefaultProfile(s, null), "personal");

  // 3. Non-git workspace stores normalized root path (stripping subpath) and enables ancestor fallback
  s = addTodo(s, "Update traefik", "", "selfhosted", null, {
    repo: null,
    subpath: "configs",
    localPath: "~/Work/SelfHostedServices/configs"
  });
  assert.ok(s.contextProfiles["path:~/Work/SelfHostedServices"]);
  assert.equal(s.contextProfiles["path:~/Work/SelfHostedServices"].profile, "selfhosted");
  // Brand-new sub-repo under ~/Work/SelfHostedServices inherits parent folder profile via ancestor fallback
  assert.equal(
    resolveDefaultProfile(s, { repo: "Tablerase/brand-new-svc", localPath: "~/Work/SelfHostedServices/brand-new-svc" }),
    "selfhosted"
  );
  // Explicit child repo mapping overrides parent folder mapping
  s = addTodo(s, "Tweak portfolio CSS", "", "frontend", null, {
    repo: "Tablerase/portfolio",
    localPath: "~/Work/SelfHostedServices/portfolio"
  });
  assert.equal(
    resolveDefaultProfile(s, { repo: "Tablerase/portfolio", localPath: "~/Work/SelfHostedServices/portfolio" }),
    "frontend"
  );

  // 4. updateTodo profile reassignment updates MRU; toggling done / editing reminder does NOT
  const portfolioTask = s.todos[0];
  s = updateTodo(s, portfolioTask.id, { profile: "selfhosted" });
  assert.equal(s.contextProfiles["repo:tablerase/portfolio"].profile, "selfhosted");
  const tsAfterReassign = s.contextProfiles["repo:tablerase/portfolio"].updatedAt;
  s = updateTodo(s, portfolioTask.id, { done: true });
  assert.equal(s.contextProfiles["repo:tablerase/portfolio"].updatedAt, tsAfterReassign);

  // 5. Tier 1b archiveStore fallback for legacy repos with no contextProfiles entry yet
  const legacyStore = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "infra"],
    todos: []
  };
  const archive = {
    version: 1,
    archived: [
      {
        id: 101,
        title: "Old ansible task",
        description: "",
        profile: "infra",
        location: { repo: "Tablerase/AnsibleServerConfig", localPath: "~/Work/Ansible" },
        createdAt: 1000,
        completedAt: 2000
      }
    ]
  };
  assert.equal(
    resolveDefaultProfile(legacyStore, { repo: "tablerase/ansibleserverconfig" }, archive),
    "infra"
  );

  // 6. Tier 1c folder basename match for non-git workspaces
  const folderStore = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "resume"],
    todos: []
  };
  assert.equal(
    resolveDefaultProfile(folderStore, { repo: null, localPath: "~/Documents/Resume" }),
    "resume"
  );

  // 7. Tier 2 falls back to latest workspace MRU for completely unrecognized workspace
  const mruOnlyStore = normalize({
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "ardoise"],
    todos: [],
    contextProfiles: {
      "repo:tablerase/older": { profile: "work", updatedAt: 1000 },
      "repo:tablerase/newer": { profile: "ardoise", updatedAt: 5000 }
    }
  });
  assert.equal(
    resolveDefaultProfile(mruOnlyStore, { repo: "Unknown/brand-new-repo", localPath: "~/Work/brand-new" }),
    "ardoise"
  );

  // 8. removeProfile prunes dangling contextProfiles entries
  const pruned = removeProfile(s, "selfhosted");
  assert.equal(pruned.contextProfiles["path:~/Work/SelfHostedServices"], undefined);
  assert.equal(pruned.contextProfiles["repo:tablerase/portfolio"], undefined);
  assert.ok(pruned.contextProfiles["repo:tablerase/omarchy-ardoise"]);

  // 9. mergeStores resolves contextProfiles by latest updatedAt (local wins ties)
  const localMerge = normalize({
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "ardoise"],
    todos: [],
    contextProfiles: {
      "repo:tablerase/a": { profile: "work", updatedAt: 2000 },
      "repo:tablerase/tie": { profile: "ardoise", updatedAt: 3000 },
      "repo:tablerase/local-only": { profile: "work", updatedAt: 1000 }
    }
  });
  const remoteMerge = normalize({
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "ardoise", "ops"],
    todos: [],
    contextProfiles: {
      "repo:tablerase/a": { profile: "ops", updatedAt: 4000 },
      "repo:tablerase/tie": { profile: "ops", updatedAt: 3000 },
      "repo:tablerase/remote-only": { profile: "ops", updatedAt: 1500 }
    }
  });
  const merged = mergeStores(localMerge, remoteMerge);
  assert.equal(merged.contextProfiles["repo:tablerase/a"].profile, "ops");
  assert.equal(merged.contextProfiles["repo:tablerase/tie"].profile, "ardoise");
  assert.equal(merged.contextProfiles["repo:tablerase/local-only"].profile, "work");
  assert.equal(merged.contextProfiles["repo:tablerase/remote-only"].profile, "ops");
});

test("contextProfiles security: blocks prototype pollution, sensitive paths, traversal, control chars & unbounded growth", () => {
  // 1. Sensitive / system / home / traversal paths rejected
  const blockedPaths = [
    "",
    "~",
    "/",
    "/etc",
    "/etc/passwd",
    "/tmp",
    "/tmp/work",
    "/root",
    "/var/log",
    "/proc/1",
    "/home",
    "/home/alice",
    "/Users/bob",
    "~/.ssh",
    "~/.ssh/config",
    "~/.gnupg",
    "~/.aws",
    "~/.password-store",
    "~/.local/share/keyrings",
    "~/.pki",
    "~/.docker",
    "~/.kube",
    "~/.netrc",
    "/home/alice/.ssh/keys",
    "~/Work/../.ssh",
    "~/Work/proj\x00evil",
    "~/Work/proj\nevil"
  ];
  for (const p of blockedPaths) {
    assert.equal(isSensitiveContextPath(p), true, `Expected sensitive/unsafe path to be rejected: ${JSON.stringify(p)}`);
    assert.equal(getContextKey({ repo: null, localPath: p }), null, `getContextKey must return null for ${JSON.stringify(p)}`);
  }
  assert.equal(isSensitiveContextPath("~/Work/SelfHostedServices"), false);
  assert.equal(isSensitiveContextPath("/home/alice/Work/my-app"), false);

  // 2. Prototype pollution & unprefixed keys rejected by normalizeContextProfiles / normalize
  const poisonedJson = JSON.parse(
    '{"version":1,"activeProfile":"personal","profiles":["personal","work"],"todos":[],"contextProfiles":{"__proto__":{"profile":"evil","updatedAt":99999},"constructor":{"profile":"evil","updatedAt":99999},"prototype":{"profile":"evil","updatedAt":99999},"plainKey":{"profile":"work","updatedAt":100},"repo:owner/../escape":{"profile":"work","updatedAt":100},"path:~/.ssh":{"profile":"work","updatedAt":100},"path:~/Work/../.aws":{"profile":"work","updatedAt":100},"repo:ok/good":{"profile":"all","updatedAt":100},"repo:tablerase/valid":{"profile":"work","updatedAt":5000}}}'
  );
  const cleaned = normalize(poisonedJson);
  assert.deepEqual(Object.keys(cleaned.contextProfiles || {}), ["repo:tablerase/valid"]);
  assert.equal(({} as any).polluted, undefined);

  // 3. Bounds enforcement: cap at 64 entries keeping newest updatedAt, reject oversized keys
  const hugeMap: Record<string, { profile: string; updatedAt: number }> = {};
  for (let i = 1; i <= 80; i++) {
    hugeMap[`repo:org/repo-${String(i).padStart(2, "0")}`] = { profile: "work", updatedAt: i * 100 };
  }
  hugeMap[`repo:${"a".repeat(600)}`] = { profile: "work", updatedAt: 99999999 };
  const capped = normalizeContextProfiles(hugeMap);
  const cappedKeys = Object.keys(capped);
  assert.equal(cappedKeys.length, 64);
  assert.ok(capped["repo:org/repo-80"], "Newest entry must be kept");
  assert.ok(capped["repo:org/repo-17"], "64th newest entry must be kept");
  assert.equal(capped["repo:org/repo-16"], undefined, "Oldest entries beyond 64 must be evicted");
  assert.equal(capped[`repo:${"a".repeat(600)}`], undefined, "Oversized key must be dropped");
});

test("contextProfiles zero-touch migration: auto-backfills pre-upgrade stores, survives immediate archive & mixed-version sync", () => {
  // 1. Pre-upgrade v1 store (no contextProfiles field) auto-backfills on normalize()
  const preUpgradeV1 = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "ardoise"],
    todos: [
      {
        id: 1,
        title: "Old ardoise task",
        profile: "ardoise",
        location: { repo: "Tablerase/omarchy-ardoise", localPath: "~/Work/ardoise" },
        done: true,
        createdAt: 1000,
        updatedAt: 2000
      },
      {
        id: 2,
        title: "Sensitive path task",
        profile: "work",
        location: { repo: null, localPath: "~/.ssh" },
        done: false,
        createdAt: 3000,
        updatedAt: 3000
      }
    ]
  };
  const migrated = normalize(preUpgradeV1);
  assert.equal(migrated.version, 1, "Schema version stays 1 for seamless backward/forward compatibility");
  assert.equal(migrated.contextProfiles["repo:tablerase/omarchy-ardoise"]?.profile, "ardoise");
  assert.equal(migrated.contextProfiles["repo:tablerase/omarchy-ardoise"]?.updatedAt, 2000);
  assert.equal(Object.keys(migrated.contextProfiles).length, 1, "Sensitive paths must not be backfilled");

  // 2. Pre-upgrade store cleared/archived immediately (even without prior normalize) preserves MRU
  const archivedRes = archiveCompleted(preUpgradeV1, "all", "");
  assert.equal(archivedRes.clearedCount, 1);
  assert.equal(
    resolveDefaultProfile(archivedRes.updatedStore, { repo: "Tablerase/omarchy-ardoise" }),
    "ardoise"
  );

  // 3. Explicit empty contextProfiles ({}) is respected and NOT re-seeded (e.g. after removeProfile)
  const explicitlyCleared = normalize({
    ...preUpgradeV1,
    contextProfiles: {}
  });
  assert.deepEqual(explicitlyCleared.contextProfiles, {});

  // 4. Legacy v0 array-only todos.json migrates cleanly with backfilled contextProfiles
  const legacyV0 = [
    {
      id: 10,
      title: "Legacy task",
      profile: "work",
      location: { repo: "Org/legacy-repo", localPath: "~/Work/legacy" },
      done: false,
      createdAt: 5000
    }
  ];
  const migratedV0 = normalize(legacyV0);
  assert.equal(migratedV0.contextProfiles["repo:org/legacy-repo"]?.profile, "work");

  // 5. Mixed-version sync: new device merges with older remote store (no contextProfiles field)
  const newLocal = normalize({
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "ardoise"],
    todos: [],
    contextProfiles: {
      "repo:tablerase/omarchy-ardoise": { profile: "work", updatedAt: 1000 }
    }
  });
  const oldRemote = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "ardoise"],
    todos: [
      {
        id: 99,
        title: "Newer remote task from older Ardoise",
        profile: "ardoise",
        location: { repo: "Tablerase/omarchy-ardoise", localPath: "~/Work/ardoise" },
        done: false,
        createdAt: 4000,
        updatedAt: 4000
      }
    ]
  };
  const synced = mergeStores(newLocal, oldRemote);
  assert.equal(synced.contextProfiles["repo:tablerase/omarchy-ardoise"]?.profile, "ardoise");
  assert.equal(synced.contextProfiles["repo:tablerase/omarchy-ardoise"]?.updatedAt, 4000);
});

test("onboarding tutorial & release highlights: task catalog and keyboard invariants", () => {
  assert.equal(typeof CURRENT_RELEASE_VERSION, "string");
  assert.ok(RELEASE_HIGHLIGHTS && typeof RELEASE_HIGHLIGHTS === "object");
  assert.equal(RELEASE_HIGHLIGHTS.version, CURRENT_RELEASE_VERSION);
  assert.ok(Array.isArray(RELEASE_HIGHLIGHTS.items) && RELEASE_HIGHLIGHTS.items.length >= 4);

  const baseTime = 1791000000000;
  const tasks = getTutorialTasks(baseTime);
  assert.equal(tasks.length, 8);

  // Assert descending timestamps so Task 1 appears at top of pending list
  for (let i = 0; i < tasks.length - 1; i++) {
    assert.ok(tasks[i].createdAt > tasks[i + 1].createdAt, "tasks must be descending in createdAt");
  }

  // Check key invariants taught across tasks
  const titles = tasks.map((t: any) => t.title);
  assert.ok(titles[0].includes("j / k"), "Task 1 teaches j/k navigation");
  assert.ok(titles[1].includes("Space to complete"), "Task 2 teaches Space key invariant");
  assert.ok(titles[2].includes("h / l"), "Task 3 teaches profile cycling");
  assert.ok(titles[3].includes("Enter to open notes"), "Task 4 teaches Enter for drawer");
  assert.ok(titles[4].includes("global shortcuts"), "Task 5 teaches global shortcuts");
  assert.ok(tasks[4].description.includes("bindings.lua"), "Task 5 description must specify ~/.config/hypr/bindings.lua");
  assert.ok(tasks[4].description.includes('{ panel = "tablerase.ardoise" }'), "Task 5 description must use Omarchy panel binding for Quick Add");
  assert.ok(tasks[4].description.includes("SUPER + ALT + T"), "Task 5 description must include SUPER + ALT + T");
  assert.ok(tasks[4].description.includes("SUPER + SHIFT + ALT + T"), "Task 5 description must include SUPER + SHIFT + ALT + T");
  assert.ok(titles[5].includes("Press Shift+A (or Super+Alt+T)"), "Task 6 teaches Quick Add modal with Shift+A and Super+Alt+T");
  assert.ok(titles[6].includes("Press ?"), "Task 7 teaches Help cheat sheet");
  assert.ok(titles[7].includes("Hold x"), "Task 8 teaches hold to delete");

  // Every task must be incomplete and tagged tutorial
  for (const t of tasks) {
    assert.equal(t.done, false);
    assert.equal(t.isTutorial, true);
    assert.equal(t.profile, "personal");
  }
});

test("createInitialStore & seedTutorialTasks: seeding lifecycle and idempotency", () => {
  const init = createInitialStore();
  assert.equal(init.tutorialSeeded, true);
  assert.equal(init.lastSeenVersion, CURRENT_RELEASE_VERSION);
  assert.equal(init.todos.length, 8);

  // Calling seedTutorialTasks on a store that already has tutorialSeeded or tutorial tasks is idempotent
  const reseeded = seedTutorialTasks(init);
  assert.equal(reseeded.todos.length, 8, "Must not duplicate tutorial tasks if already seeded");

  // Calling seedTutorialTasks on an existing user store prepends tutorial tasks
  const userStore = {
    version: 1,
    activeProfile: "work",
    profiles: ["personal", "work"],
    todos: [{ id: 999, title: "Existing task", done: false, createdAt: 1000 }]
  };
  const seededUserStore = seedTutorialTasks(userStore);
  assert.equal(seededUserStore.tutorialSeeded, true);
  assert.equal(seededUserStore.todos.length, 9);
  assert.equal(seededUserStore.todos[8].id, 999, "Existing task preserved at the end");
});

test("hasNewRelease & markReleaseSeen: version tracking and acknowledgement", () => {
  const freshStore = createInitialStore();
  assert.equal(hasNewRelease(freshStore), false, "Fresh store matches CURRENT_RELEASE_VERSION");

  const olderStore = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work"],
    todos: [],
    lastSeenVersion: "0.9.0"
  };
  assert.equal(hasNewRelease(olderStore), true, "Older version triggers hasNewRelease");

  const unversionedStore = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work"],
    todos: []
  };
  assert.equal(hasNewRelease(unversionedStore), true, "Store with no lastSeenVersion triggers hasNewRelease");

  const acknowledged = markReleaseSeen(olderStore);
  assert.equal(acknowledged.lastSeenVersion, CURRENT_RELEASE_VERSION);
  assert.equal(hasNewRelease(acknowledged), false);

  const reset = resetReleaseHighlights(acknowledged);
  assert.equal(reset.lastSeenVersion, "0.9.0");
  assert.equal(hasNewRelease(reset), true, "Reset highlights enables hasNewRelease");
});

test("getIpcHelp: outputs comprehensive CLI reference", () => {
  const helpText = getIpcHelp();
  assert.ok(typeof helpText === "string" && helpText.length > 500);
  assert.ok(helpText.includes("Ardoise IPC Commands Reference"));
  assert.ok(helpText.includes("toggle"));
  assert.ok(helpText.includes("addDetailed"));
  assert.ok(helpText.includes("gitSnapshotWarning"));
  assert.ok(helpText.includes("gitDisableSigning"));
  assert.ok(helpText.includes("gitRefresh"));
  assert.ok(helpText.includes("seedTutorial"));
  assert.ok(helpText.includes("resetReleaseHighlights"));
});

test("v1.2.0 to v1.3.0 zero-touch migration: legacy stores normalize cleanly and mergeStores preserves release/forward-compat metadata", () => {
  // 1. Exact v1.2.0 todos.json shape (no dueDate, no reminders[], no contextProfiles)
  const v120StoreJson = JSON.stringify({
    version: 1,
    activeProfile: "work",
    profiles: ["personal", "work", "ardoise"],
    profileIcons: { ardoise: "󰅩" },
    lastSeenVersion: "1.2.0",
    tutorialSeeded: true,
    todos: [
      {
        id: 1790000000001,
        title: "Ship migration cleanly",
        description: "Existing task from 1.2.0",
        profile: "ardoise",
        repo: "Tablerase/omarchy-ardoise",
        tags: ["release"],
        location: { repo: "Tablerase/omarchy-ardoise", localPath: "~/Work/ardoise" },
        done: false,
        createdAt: 1790000000001,
        updatedAt: 1790000005000,
        reminder: "2026-12-30T09:00:00.000Z",
        notified: false
      }
    ]
  });

  const migrated = normalize(v120StoreJson);
  assert.equal(migrated.version, 1, "Schema version stays 1 for safe mixed-version sync and downgrade");
  assert.equal(migrated.todos.length, 1);
  assert.equal(migrated.todos[0].dueDate, null);
  assert.equal(migrated.todos[0].reminders.length, 1, "Legacy single reminder must backfill reminders[]");
  assert.equal(migrated.todos[0].reminders[0].time, "2026-12-30T09:00:00.000Z");
  assert.equal(migrated.contextProfiles["repo:tablerase/omarchy-ardoise"]?.profile, "ardoise", "contextProfiles must auto-seed from legacy todos");
  assert.equal(hasNewRelease(migrated), true, "Upgrading from 1.2.0 must surface v1.3.0 release highlights");

  // 2. Exact v1.2.0 todos-archive.json shape (no deleted[] array)
  const v120ArchiveJson = JSON.stringify({
    version: 1,
    archived: [
      { id: 901, title: "Old completed item", profile: "work", createdAt: 1000, completedAt: 2000 }
    ]
  });
  const migratedArchive = normalizeArchive(v120ArchiveJson);
  assert.equal(migratedArchive.version, 1);
  assert.equal(migratedArchive.archived.length, 1);
  assert.deepEqual(migratedArchive.deleted, [], "Missing deleted[] in v1.2.0 archive must default to []");

  // 3. Mixed-version 3-way merge preserves higher lastSeenVersion, tutorialSeeded, and unknown future fields
  const local130 = markReleaseSeen(migrated);
  (local130 as any).futureLocalKey = "keep-local";
  const remote120 = JSON.parse(v120StoreJson);
  remote120.futureRemoteKey = "keep-remote";

  const merged = mergeStores(local130, remote120, migratedArchive);
  assert.equal(merged.lastSeenVersion, CURRENT_RELEASE_VERSION, "Higher lastSeenVersion must survive merge with older 1.2.0 device");
  assert.equal(hasNewRelease(merged), false, "Dismissed release banner must not reappear after multi-device merge");
  assert.equal(merged.tutorialSeeded, true, "tutorialSeeded must survive mergeStores");
  assert.equal((merged as any).futureLocalKey, "keep-local", "Unknown local root properties must be preserved");
  assert.equal((merged as any).futureRemoteKey, "keep-remote", "Unknown remote root properties must be preserved");
});

test("WCAG Color Utilities: parseColorComponents, getRelativeLuminance, and getContrastRatio", () => {
  // Test black & white contrast
  const black = "#000000";
  const white = "#ffffff";
  const cr = getContrastRatio(black, white);
  assert.equal(Math.round(cr), 21, "Black on white contrast ratio must be 21:1");

  // Same color contrast
  const same = getContrastRatio("#ffffff", "#ffffff");
  assert.equal(Math.round(same), 1, "Same color contrast must be 1:1");

  // Relative luminance values
  assert.equal(getRelativeLuminance(0, 0, 0), 0, "Black relative luminance is 0");
  assert.equal(Math.round(getRelativeLuminance(1, 1, 1)), 1, "White relative luminance is 1");

  // Parsing formats
  const parsedHex3 = parseColorComponents("#fff");
  assert.deepEqual(parsedHex3, [1, 1, 1, 1]);

  const parsedHex6 = parseColorComponents("#1e66f5");
  assert.ok(parsedHex6[0] > 0.1 && parsedHex6[2] > 0.9);

  const parsedRgb = parseColorComponents("rgb(255, 0, 0)");
  assert.deepEqual(parsedRgb, [1, 0, 0, 1]);

  const parsedObj = parseColorComponents({ r: 0.5, g: 0.5, b: 0.5, a: 1 });
  assert.deepEqual(parsedObj, [0.5, 0.5, 0.5, 1]);
});

test("WCAG Color Utilities: getReadableSecondary dynamically guarantees readability across custom themes", () => {
  // Scenario 1: Dark theme (matte-black) where muted (#333333) against background (#121212) has low contrast (~1.48:1)
  const darkBg = "#121212";
  const darkMuted = "#333333";
  const darkFg = "#bebebe";
  const darkSecondary = getReadableSecondary(darkBg, darkMuted, darkFg, 3.5);
  const darkRatio = getContrastRatio(darkSecondary, darkBg);
  assert.ok(darkRatio >= 3.5, `Dark theme secondary contrast ratio ${darkRatio} must meet target 3.5`);
  assert.notEqual(darkSecondary, darkMuted, "Muted color should have been brightened towards foreground");

  // Scenario 2: Light theme (catppuccin-latte) where muted (#acb0be) on light background (#eff1f5) has low contrast (~1.9:1)
  const lightBg = "#eff1f5";
  const lightMuted = "#acb0be";
  const lightFg = "#4c4f69";
  const lightSecondary = getReadableSecondary(lightBg, lightMuted, lightFg, 3.0);
  const lightRatio = getContrastRatio(lightSecondary, lightBg);
  assert.ok(lightRatio >= 3.0, `Light theme secondary contrast ratio ${lightRatio} must meet target 3.0`);
  assert.notEqual(lightSecondary, lightMuted, "Light muted color should have been darkened towards foreground");

  // Scenario 3: Theme with already sufficient contrast (ethereal, muted contrast 4.9:1)
  const etherealBg = "#060B1E";
  const etherealMuted = "#6d7db6";
  const etherealFg = "#ffcead";
  const etherealSecondary = getReadableSecondary(etherealBg, etherealMuted, etherealFg, 3.0);
  assert.equal(etherealSecondary.toLowerCase(), etherealMuted.toLowerCase(), "Already legible muted color should be preserved");

  // Scenario 4: Dynamic adaptation without explicit target override for low-contrast dark themes (everforest)
  const efBg = "#2d353b";
  const efMuted = "#475258";
  const efFg = "#d3c6aa";
  const efSecondary = getReadableSecondary(efBg, efMuted, efFg);
  const efRatio = getContrastRatio(efSecondary, efBg);
  const efFgDist = getContrastRatio(efFg, efSecondary);
  assert.ok(efRatio >= 3.15, `Everforest dynamic secondary contrast ratio ${efRatio} must meet readable threshold`);
  assert.ok(efFgDist >= 2.0, `Everforest secondary must maintain visual distinction from title (distance ${efFgDist} >= 2.0)`);

  // Scenario 5: Dynamic adaptation for light themes (catppuccin-latte) ensuring chips/details are not too close to title
  const clBg = "#eff1f5";
  const clMuted = "#acb0be";
  const clFg = "#4c4f69";
  const clSecondary = getReadableSecondary(clBg, clMuted, clFg);
  const clRatio = getContrastRatio(clSecondary, clBg);
  const clFgDist = getContrastRatio(clFg, clSecondary);
  assert.ok(clRatio >= 3.15, `Catppuccin Latte secondary contrast ratio ${clRatio} must be readable`);
  assert.ok(clFgDist >= 2.0, `Catppuccin Latte secondary must remain distinct from title (distance ${clFgDist} >= 2.0)`);
});

test("QuickAdd tagging & autocompletion contracts: parseTaskInput with treatEmbeddedAsTags, searchTags, and addTodo", () => {
  // 1. When treatEmbeddedAsTags is enabled, embedded hashtags after title become tags and do not override defaultProfile
  const parsed = parseTaskInput("Fix layout glitch #ui #urgent", "ardoise", { treatEmbeddedAsTags: true });
  assert.equal(parsed.title, "Fix layout glitch");
  assert.equal(parsed.profile, "ardoise");
  assert.deepEqual(parsed.tags, ["ui", "urgent"]);
  assert.equal(parsed.explicitProfile, null);

  // 2. Leading hashtag still sets explicitProfile even when treatEmbeddedAsTags is enabled
  const leading = parseTaskInput("#work Fix layout glitch #ui", "ardoise", { treatEmbeddedAsTags: true });
  assert.equal(leading.title, "Fix layout glitch");
  assert.equal(leading.profile, "work");
  assert.deepEqual(leading.tags, ["ui"]);
  assert.equal(leading.explicitProfile, "work");

  // 3. TodoStore.addTodo with explicitProfile preserves tags and assigns them to created task
  let store = defaultStore();
  store = addTodo(store, "Fix button styling #ui #frontend", "", "ardoise", null, null);
  const created = store.todos.find((t: any) => t.title === "Fix button styling");
  assert.ok(created, "Created task must exist in store");
  assert.equal(created.profile, "ardoise");
  assert.deepEqual(created.tags, ["ui", "frontend"]);

  // 4. searchTags retrieves tags matching query
  const tagMatches = searchTags(store, "ui");
  assert.ok(tagMatches.includes("ui"), "searchTags must return 'ui' for query 'ui'");
  const emptyQueryTags = searchTags(store, "");
  assert.ok(emptyQueryTags.includes("ui") && emptyQueryTags.includes("frontend"), "searchTags must return all tags for empty query");

  // 5. Autocomplete simulation: check leading vs non-leading hashtag logic
  function resolveAutocompleteMode(text: string, pos: number) {
    const before = text.slice(0, pos);
    const match = before.match(/(^|\s)#([a-zA-Z0-9_\/-]*)$/);
    if (!match) return null;
    const query = match[2];
    const hashIndex = before.length - query.length - 1;
    const textBeforeHash = before.slice(0, hashIndex);
    const isLeadingHash = (hashIndex === 0 || textBeforeHash.trim().length === 0);
    return {
      mode: isLeadingHash ? "profile" : "tag",
      query,
    };
  }

  // At position 0, '#' triggers profile autocomplete
  const ac1 = resolveAutocompleteMode("#", 1);
  assert.ok(ac1);
  assert.equal(ac1.mode, "profile");

  // After title, '#' triggers tag autocomplete
  const ac2 = resolveAutocompleteMode("Do task #u", 10);
  assert.ok(ac2);
  assert.equal(ac2.mode, "tag");
  assert.equal(ac2.query, "u");

  // Search results for 'u' in tag mode return matching tags from store
  const tagResults = searchTags(store, ac2.query);
  assert.ok(tagResults.includes("ui"));
});

test("getAllTags & searchTags: archives integration and MRU ordering", () => {
  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [
      { id: 1, title: "Active 1", tags: ["frontend"], done: false, updatedAt: 1000 },
      { id: 2, title: "Active 2", tags: ["urgent"], done: false, updatedAt: 3000 }
    ]
  };

  const archive = {
    version: 1,
    archived: [
      { id: 3, title: "Archived 1", tags: ["backend"], completedAt: 2000 },
      { id: 4, title: "Archived 2", tags: ["security"], completedAt: 4000 }
    ]
  };

  // MRU order: security (4000) > urgent (3000) > backend (2000) > frontend (1000)
  const allTags = getAllTags(store, archive);
  assert.deepStrictEqual(allTags, ["security", "urgent", "backend", "frontend"]);

  // searchTags with empty query returns MRU list
  const emptyQuery = searchTags(store, "", archive);
  assert.deepStrictEqual(emptyQuery, ["security", "urgent", "backend", "frontend"]);

  // searchTags with query filters while preserving MRU order
  const filtered = searchTags(store, "end", archive);
  assert.deepStrictEqual(filtered, ["backend", "frontend"]);

  // Option 1 behavior: when a typed tag is new, it can be appended/suggested as a new candidate
  const query = "newtag";
  const existingMatches = searchTags(store, query, archive);
  assert.deepStrictEqual(existingMatches, []);
  const option1Matches = existingMatches.includes(query) ? existingMatches : [query];
  assert.deepStrictEqual(option1Matches, ["newtag"]);
});

test("due dates: setDueDate, clearDueDate, getDueDatePresets, formatDueDate", () => {
  let store = defaultStore();
  store = addTodo(store, "Submit taxes", "Important", "work");
  const taskId = store.todos[0].id;

  const now = new Date(2026, 9, 23, 12, 0);
  const presets = getDueDatePresets(now);
  assert.equal(presets.length, 4);
  assert.equal(presets[0].id, "today");
  assert.equal(presets[1].id, "tomorrow");

  // Set due date
  const dueIso = new Date(2026, 9, 25, 18, 0).toISOString();
  store = setDueDate(store, taskId, dueIso);
  let task = getTaskById(store, taskId);
  assert.equal(task?.dueDate, dueIso);

  // Formatting
  const dueToday = new Date(2026, 9, 23, 18, 0).toISOString();
  const dueTom = new Date(2026, 9, 24, 18, 0).toISOString();
  const dueYest = new Date(2026, 9, 22, 18, 0).toISOString();
  const duePast = new Date(2026, 9, 20, 18, 0).toISOString();
  assert.equal(formatDueDate(dueToday, now), "Today 18:00");
  assert.equal(formatDueDate(dueTom, now), "Tomorrow 18:00");
  assert.equal(formatDueDate(dueYest, now), "Yesterday 18:00");
  assert.ok(formatDueDate(duePast, now).includes("overdue"));

  // Clear due date
  store = clearDueDate(store, taskId);
  task = getTaskById(store, taskId);
  assert.equal(task?.dueDate, null);
});

test("multiple reminders: addReminder, removeReminder, clearReminders, markReminderNotified", () => {
  let store = defaultStore();
  store = addTodo(store, "Doctor appointment", "Bring records", "personal");
  const taskId = store.todos[0].id;

  const rem1 = "2026-10-24T09:00:00.000Z";
  const rem2 = "2026-10-25T08:00:00.000Z";

  // Add 1st reminder
  store = addReminder(store, taskId, rem1, "1 day before");
  let task = getTaskById(store, taskId);
  assert.equal(task?.reminders?.length, 1);
  assert.equal(task?.reminders?.[0].time, rem1);
  assert.equal(task?.reminder, rem1);
  assert.equal(task?.notified, false);

  // Add 2nd reminder
  store = addReminder(store, taskId, rem2, "1 hour before");
  task = getTaskById(store, taskId);
  assert.equal(task?.reminders?.length, 2);
  assert.equal(task?.reminders?.[1].time, rem2);
  assert.equal(task?.reminder, rem1); // Points to earliest active

  // Badge formatting
  const badgeText = formatReminderBadge(task?.reminders, new Date("2026-10-23T00:00:00.000Z"));
  assert.ok(badgeText.includes("(+1)"));

  // Mark first reminder notified
  store = markReminderNotified(store, taskId, task!.reminders![0].id);
  task = getTaskById(store, taskId);
  assert.equal(task?.reminders?.[0].notified, true);
  assert.equal(task?.reminders?.[1].notified, false);
  assert.equal(task?.reminder, rem2); // Updated to next active reminder
  assert.equal(task?.notified, false); // Still has unnotified reminder

  // Mark second reminder notified
  store = markReminderNotified(store, taskId, task!.reminders![1].id);
  task = getTaskById(store, taskId);
  assert.equal(task?.notified, true); // All notified

  // Remove first reminder
  store = removeReminder(store, taskId, 0);
  task = getTaskById(store, taskId);
  assert.equal(task?.reminders?.length, 1);
  assert.equal(task?.reminders?.[0].time, rem2);

  // Clear reminders
  store = clearReminders(store, taskId);
  task = getTaskById(store, taskId);
  assert.equal(task?.reminders?.length, 0);
  assert.equal(task?.reminder, null);
});

test("due date vs reminder urgency ladder priority", () => {
  const now = new Date("2026-10-23T12:00:00.000Z").getTime();

  // Task 1: Due tomorrow, but had an earlier reminder 1 hour ago
  // Because deadline is tomorrow, task is NOT overdue!
  const tOnTrack = {
    id: 1,
    title: "On Track",
    done: false,
    dueDate: new Date(now + 24 * 3600 * 1000).toISOString(),
    reminders: [{ id: "rem1", time: new Date(now - 3600 * 1000).toISOString(), notified: true }],
    reminder: new Date(now - 3600 * 1000).toISOString()
  };
  assert.equal(isOverdue(tOnTrack, now), false);

  // Task 2: Due yesterday, but reminder set for next week
  // Because deadline is past, task IS overdue!
  const tLate = {
    id: 2,
    title: "Late task",
    done: false,
    dueDate: new Date(now - 24 * 3600 * 1000).toISOString(),
    reminders: [{ id: "rem2", time: new Date(now + 48 * 3600 * 1000).toISOString(), notified: false }],
    reminder: new Date(now + 48 * 3600 * 1000).toISOString()
  };
  assert.equal(isOverdue(tLate, now), true);

  // Task 3: No due date, but has a past reminder -> fallback makes it overdue
  const tFallback = {
    id: 3,
    title: "Quick reminder task",
    done: false,
    dueDate: null,
    reminders: [{ id: "rem3", time: new Date(now - 1800 * 1000).toISOString(), notified: false }],
    reminder: new Date(now - 1800 * 1000).toISOString()
  };
  assert.equal(isOverdue(tFallback, now), true);

  // Urgency breakdown test with due dates
  const breakdownStore = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [tOnTrack, tLate, tFallback]
  };
  const breakdown = getTaskUrgencyBreakdown(breakdownStore, now);
  assert.equal(breakdown.total, 3);
  assert.equal(breakdown.overdue, 2); // tLate + tFallback
  assert.equal(breakdown.upcoming, 1); // tOnTrack (due tomorrow)
});

test("compareTasks: sorts by dueDate first, then reminders", () => {
  const now = new Date("2026-10-23T12:00:00.000Z").getTime();
  const tEarlyDue = { id: 1, title: "Due early", done: false, dueDate: new Date(now + 3600 * 1000).toISOString() };
  const tLateDue = { id: 2, title: "Due later", done: false, dueDate: new Date(now + 7200 * 1000).toISOString() };
  const tReminderOnly = { id: 3, title: "Reminder only", done: false, reminder: new Date(now + 3600 * 1000).toISOString() };
  const tNoDate = { id: 4, title: "No date", done: false, createdAt: 100 };

  // Earliest due date comes first
  assert.ok(compareTasks(tEarlyDue, tLateDue) < 0);
  assert.ok(compareTasks(tLateDue, tEarlyDue) > 0);

  // Same time: explicit due date comes before reminder-only
  assert.ok(compareTasks(tEarlyDue, tReminderOnly) < 0);

  // Date tasks come before undated tasks
  assert.ok(compareTasks(tEarlyDue, tNoDate) < 0);
  assert.ok(compareTasks(tReminderOnly, tNoDate) < 0);
});

test("legacy schema normalization: converts single reminder to reminders array", () => {
  const legacyRaw = {
    id: 999,
    title: "Legacy task",
    reminder: "2026-10-30T10:00:00.000Z",
    notified: true
  };
  const normalized = normalizeTask(legacyRaw);
  assert.ok(Array.isArray(normalized.reminders));
  assert.equal(normalized.reminders.length, 1);
  assert.equal(normalized.reminders[0].time, "2026-10-30T10:00:00.000Z");
  assert.equal(normalized.reminders[0].notified, true);
  assert.equal(normalized.reminder, "2026-10-30T10:00:00.000Z");
  assert.equal(normalized.notified, true);

  // Also migrate tasks where reminders is [] (empty array) while scalar reminder is populated
  const desyncedRaw = {
    id: 1000,
    title: "Desynced reminder task",
    reminders: [],
    reminder: "2026-11-05T09:00:00.000Z",
    notified: false
  };
  const fixed = normalizeTask(desyncedRaw);
  assert.equal(fixed.reminders.length, 1);
  assert.equal(fixed.reminders[0].time, "2026-11-05T09:00:00.000Z");
  assert.equal(fixed.reminder, "2026-11-05T09:00:00.000Z");
});

test("formatReminder, formatDueDate & formatReminderBadge: explicit month names, compact overdue, and QVariantList sequences", () => {
  const baseDate = new Date("2026-11-03T10:00:00.000Z");
  const pastReminder = "2026-10-17T07:00:00.000Z";
  const formatted = formatReminder(pastReminder, baseDate);
  assert.ok(!formatted.startsWith("Due "), `Past reminder should not start with 'Due ', got: ${formatted}`);
  assert.match(formatted, /^Oct 17 \d{2}:\d{2}$/);

  const nextYearRem = "2027-01-15T14:30:00.000Z";
  assert.match(formatReminder(nextYearRem, baseDate), /^Jan 15 2027 \d{2}:\d{2}$/);

  // Compact overdue dueDate format never elides at 120px chip cap
  const oldDue = new Date("2026-10-19T12:00:00.000Z").toISOString();
  assert.equal(formatDueDate(oldDue, baseDate), "15d overdue");

  // Simulate Qt6/QV4 QVariantList sequence where Array.isArray(seq) === false
  const qmlSequence = {
    length: 1,
    0: { id: "rem_1792160854312_0", time: pastReminder, notified: true }
  };
  assert.equal(Array.isArray(qmlSequence), false);
  assert.equal(isList(qmlSequence), true);

  const badgeText = formatReminderBadge(qmlSequence, baseDate);
  assert.equal(badgeText, formatted);
  assert.ok(badgeText.length > 0, "formatReminderBadge must not return empty string for QVariantList sequence");

  // Multi-item QVariantList sequence (picks next upcoming reminder)
  const nextReminder = "2026-11-04T09:00:00.000Z";
  const qmlMultiSequence = {
    length: 2,
    0: { id: "rem_1", time: pastReminder, notified: true },
    1: { id: "rem_2", time: nextReminder, notified: false }
  };
  assert.equal(
    formatReminderBadge(qmlMultiSequence, baseDate),
    `${formatReminder(nextReminder, baseDate)} (+1)`
  );

  // All-past multi-reminder picks the most recent past timestamp + (+N) instead of vague "2 reminders"
  const olderPast = "2026-10-10T07:00:00.000Z";
  const allPastBadge = formatReminderBadge(
    [
      { id: "r1", time: olderPast, notified: true },
      { id: "r2", time: pastReminder, notified: true }
    ],
    baseDate
  );
  assert.equal(allPastBadge, `${formatReminder(pastReminder, baseDate)} (+1)`);

  // Task with QVariantList reminders in isOverdue and normalizeTask
  const qmlTask = {
    id: 1792160854312,
    title: "Do building mechanic",
    done: false,
    dueDate: null,
    reminders: qmlSequence,
    reminder: pastReminder
  };
  assert.equal(isOverdue(qmlTask, baseDate.getTime()), true);
  const normTask = normalizeTask(qmlTask);
  assert.equal(normTask.reminders.length, 1);
  assert.equal(normTask.reminders[0].time, pastReminder);
});

test("per-chip urgency isolation: getDueDateState, getReminderChipState, isTaskDueToday & formatReminderTooltip", () => {
  const now = new Date(2026, 11, 17, 12, 0, 0); // Dec 17 2026 12:00 local
  const todayLater = new Date(2026, 11, 17, 16, 0, 0).toISOString();
  const nextWeek = new Date(2026, 11, 24, 18, 0, 0).toISOString();
  const pastTime = new Date(2026, 11, 10, 9, 0, 0).toISOString();

  // Task due next week with a reminder firing today:
  // dueDate chip must stay upcoming (NOT falsely dueToday), while reminder chip IS dueToday!
  const mixedTask = {
    id: 1,
    title: "Prep demo",
    done: false,
    dueDate: nextWeek,
    reminders: [{ id: "r1", time: todayLater, notified: false }],
    reminder: todayLater
  };
  const dueState = getDueDateState(mixedTask.dueDate, mixedTask.done, now);
  assert.deepEqual(dueState, { valid: true, isOverdue: false, isDueToday: false, isUpcoming: true });

  const remState = getReminderChipState(mixedTask, now);
  assert.deepEqual(remState, { hasReminders: true, count: 1, isOverdue: false, isDueToday: true, isFired: false, isUpcoming: false });

  // Task-level due-today follows dueDate precedence (so TaskCheck is not due-today when deadline is next week)
  assert.equal(isTaskDueToday(mixedTask, now), false);

  // Task with NO dueDate and a reminder today: task-level isTaskDueToday IS true
  const remOnlyToday = {
    id: 2,
    title: "Call dentist",
    done: false,
    dueDate: null,
    reminders: [
      { id: "r_past", time: pastTime, notified: true },
      { id: "r_today", time: todayLater, notified: false }
    ]
  };
  assert.equal(getEffectiveReminders(remOnlyToday).length, 2);
  assert.equal(getReminderChipState(remOnlyToday, now).isDueToday, true);

  // Past notified reminder (no dueDate) resolves as isFired (muted), NOT overdue warning
  const firedTask = {
    id: 3,
    title: "Fired alert",
    done: false,
    dueDate: null,
    reminders: [{ id: "rf", time: pastTime, notified: true }],
    reminder: pastTime
  };
  assert.deepEqual(getReminderChipState(firedTask, now), {
    hasReminders: true,
    count: 1,
    isOverdue: false,
    isDueToday: false,
    isFired: true,
    isUpcoming: false
  });

  // Past UNNOTIFIED reminder (no dueDate) resolves as isOverdue warning
  const missedTask = {
    id: 4,
    title: "Missed alert",
    done: false,
    dueDate: null,
    reminders: [{ id: "rm", time: pastTime, notified: false }],
    reminder: pastTime
  };
  assert.deepEqual(getReminderChipState(missedTask, now), {
    hasReminders: true,
    count: 1,
    isOverdue: true,
    isDueToday: false,
    isFired: false,
    isUpcoming: false
  });

  // Past UNNOTIFIED reminder WITH an active dueDate resolves as isFired (muted) so it doesn't compete with deadline
  const pastRemWithDue = {
    id: 5,
    title: "Has deadline",
    done: false,
    dueDate: nextWeek,
    reminders: [{ id: "rm2", time: pastTime, notified: false }],
    reminder: pastTime
  };
  assert.equal(getReminderChipState(pastRemWithDue, now).isFired, true);
  assert.equal(getReminderChipState(pastRemWithDue, now).isOverdue, false);

  // Invalid dueDate / reminder strings yield valid: false / hasReminders: false (never render blank chips)
  assert.equal(getDueDateState("not-a-date", false, now).valid, false);
  assert.equal(getReminderChipState({ id: 6, title: "Bad", done: false, reminder: "not-a-date" }, now).hasReminders, false);

  // Tooltip details: single fired & multi mixed
  const singleTip = formatReminderTooltip(firedTask, now);
  assert.ok(singleTip.includes("Dec 10 09:00 (Fired)"), `Expected formatted fired tooltip, got: ${singleTip}`);
  assert.ok(singleTip.includes("Click to configure reminders"));

  const multiTip = formatReminderTooltip(remOnlyToday, now);
  assert.ok(multiTip.includes("2 reminders:"), `Expected count header, got: ${multiTip}`);
  assert.ok(multiTip.includes("(Fired)"));
  assert.ok(multiTip.includes("(Scheduled)"));
});

test("getPendingCountsByProfile: aggregates pending counts in a single pass and excludes completed tasks", () => {
  assert.deepEqual(getPendingCountsByProfile(null), {});
  assert.deepEqual(getPendingCountsByProfile({ version: 1, activeProfile: "personal", profiles: [], todos: [] }), {});

  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal", "work", "ardoise"],
    todos: [
      { id: 1, title: "A", profile: "ardoise", done: false },
      { id: 2, title: "B", profile: "ardoise", done: false },
      { id: 3, title: "C", profile: "ardoise", done: true },
      { id: 4, title: "D", profile: "work", done: false },
      { id: 5, title: "E", profile: "perso", done: false },
      { id: 6, title: "F", profile: "personal", done: true }
    ]
  };
  assert.deepEqual(getPendingCountsByProfile(store), {
    ardoise: 2,
    work: 1,
    personal: 1
  });
});

test("getReadableSecondary: memoizes identical palettes and updates when theme colors change", () => {
  const darkBg = { r: 0.08, g: 0.08, b: 0.1, a: 1.0 };
  const darkMuted = { r: 0.25, g: 0.25, b: 0.28, a: 1.0 };
  const darkFg = { r: 0.92, g: 0.92, b: 0.95, a: 1.0 };

  const first = TodoStore.getReadableSecondary(darkBg, darkMuted, darkFg);
  const second = TodoStore.getReadableSecondary(darkBg, darkMuted, darkFg);
  assert.equal(first, second);
  assert.ok(TodoStore.getContrastRatio(first, darkBg) >= 3.15);

  // Changing theme palette (light background) must never return stale dark-theme color
  const lightBg = { r: 0.95, g: 0.96, b: 0.98, a: 1.0 };
  const lightMuted = { r: 0.72, g: 0.74, b: 0.78, a: 1.0 };
  const lightFg = { r: 0.1, g: 0.12, b: 0.16, a: 1.0 };

  const lightRes = TodoStore.getReadableSecondary(lightBg, lightMuted, lightFg);
  assert.notEqual(lightRes, first);
  assert.ok(TodoStore.getContrastRatio(lightRes, lightBg) >= 3.15);

  // Distinct targetContrast parameter must not collide in cache
  const strictRes = TodoStore.getReadableSecondary(darkBg, darkMuted, darkFg, 5.5);
  assert.ok(TodoStore.getContrastRatio(strictRes, darkBg) >= 5.5);
});

test("softDeleteTodo, getDeletedTasks & filterDeletedTasks: lossless soft-delete with zero-touch archive migration", () => {
  let store = defaultStore();
  store = addTodo(
    store,
    "#ardoise/plugin #backup Check deleted task recovery",
    "Should preserve notes, dueDate, reminders, tags & location",
    "ardoise",
    "2026-12-30T10:00:00.000Z",
    { repo: "Tablerase/omarchy-ardoise", subpath: null, localPath: "~/Work/ardoise" },
    ["backup", "recovery"],
    "2026-12-31T23:59:00.000Z"
  );
  const task = store.todos[0];
  // Pre-upgrade archive JSON has no `deleted` key at all
  const legacyArchiveRaw = JSON.stringify({ version: 1, archived: [{ id: 1, title: "Old done", completedAt: 100 }] });

  const delRes = softDeleteTodo(store, legacyArchiveRaw, task.id);
  assert.ok(delRes.deleted, "softDeleteTodo must return deleted entry");
  assert.equal(delRes.updatedStore.todos.length, 0, "task must be removed from active store");
  assert.equal(delRes.updatedArchive.archived.length, 1, "completed archive must remain untouched");
  assert.equal(delRes.updatedArchive.deleted!.length, 1);
  assert.equal(delRes.deleted!.id, task.id);
  assert.equal(delRes.deleted!.description, "Should preserve notes, dueDate, reminders, tags & location");
  assert.equal(delRes.deleted!.dueDate, "2026-12-31T23:59:00.000Z");
  assert.equal(delRes.deleted!.reminders!.length, 1);
  assert.deepEqual(delRes.deleted!.tags, ["backup", "recovery"]);
  assert.equal(delRes.deleted!.location!.repo, "Tablerase/omarchy-ardoise");
  assert.ok(typeof delRes.deleted!.deletedAt === "number" && delRes.deleted!.deletedAt > 0);

  // Workspace contextProfiles MRU must survive deleting the last task for that repo
  assert.equal(
    resolveDefaultProfile(delRes.updatedStore, { repo: "Tablerase/omarchy-ardoise" }),
    "ardoise"
  );

  // Zero pollution: deleted tasks must NOT pollute tag autocomplete or resolveDefaultProfile
  const trashOnlyArchive = { version: 1, archived: [], deleted: delRes.updatedArchive.deleted };
  assert.equal(getAllTags(defaultStore(), trashOnlyArchive).includes("recovery"), false, "deleted tags must not pollute autocomplete");
  assert.equal(
    resolveDefaultProfile(defaultStore(), { repo: "Tablerase/omarchy-ardoise" }, trashOnlyArchive),
    "personal",
    "deleted tasks must not drive workspace profile resolution"
  );

  // getDeletedCount / getDeletedTasks / filterDeletedTasks (multi-token AND)
  const rawAfter = JSON.stringify(delRes.updatedArchive);
  assert.equal(getDeletedCount(rawAfter), 1);
  const deletedList = getDeletedTasks(rawAfter);
  assert.equal(deletedList.length, 1);
  assert.equal(filterDeletedTasks(deletedList, "backup ardoise").length, 1);
  assert.equal(filterDeletedTasks(deletedList, "omarchy-ardoise recovery").length, 1);
  assert.equal(filterDeletedTasks(deletedList, String(task.id)).length, 1);
  assert.equal(filterDeletedTasks(deletedList, "backup nonexistent").length, 0);

  // formatTaskForLLM marks deleted tasks cleanly
  const llmText = formatTaskForLLM(delRes.deleted!);
  assert.ok(llmText.includes("status: deleted"), `Expected deleted status in LLM export, got: ${llmText}`);

  // Unknown id is a safe no-op
  const noop = softDeleteTodo(delRes.updatedStore, rawAfter, 999999);
  assert.equal(noop.deleted, null);
  assert.equal(noop.updatedArchive.deleted!.length, 1);
});

test("restoreDeleted & purgeDeleted: lossless restore, profile recovery, duplicate guard, and permanent purge", () => {
  const deletedAt = Date.now() - 5000;
  const trashRaw = JSON.stringify({
    version: 1,
    archived: [],
    deleted: [
      {
        id: 501,
        title: "Lost task",
        description: "important notes",
        profile: "customproj",
        repo: "ardoise",
        tags: ["backup"],
        location: { repo: "Tablerase/omarchy-ardoise", localPath: "~/Work/ardoise" },
        done: true,
        createdAt: 1000,
        updatedAt: 2000,
        dueDate: "2026-12-31T23:59:00.000Z",
        reminders: [{ id: "rem_501_0", time: "2026-12-30T09:00:00.000Z", notified: false }],
        deletedAt
      },
      {
        id: 502,
        title: "Purge me",
        description: "",
        profile: "personal",
        done: false,
        createdAt: 1001,
        deletedAt: deletedAt - 1000
      }
    ]
  });

  // Restore 501 into an empty defaultStore (without customproj profile yet)
  const res = restoreDeleted(defaultStore(), trashRaw, 501);
  assert.ok(res.restored, "restoreDeleted must return restored task");
  assert.equal(res.restored!.id, 501);
  assert.equal(res.restored!.done, false, "restored task must become active pending");
  assert.equal(res.restored!.description, "important notes");
  assert.equal(res.restored!.dueDate, "2026-12-31T23:59:00.000Z");
  assert.equal(res.restored!.reminders!.length, 1);
  assert.equal((res.restored as any).deletedAt, undefined, "deletedAt must be stripped on restore");
  assert.ok((res.restored!.updatedAt || 0) > deletedAt, "updatedAt must exceed deletedAt so sync keeps restored task");
  assert.ok(res.updatedStore.profiles.includes("customproj"), "missing profile must be re-added on restore");
  assert.equal(res.updatedStore.todos.length, 1);
  assert.equal(res.updatedArchive.deleted!.length, 1);
  assert.equal(res.updatedArchive.deleted![0].id, 502);

  // Restoring an already-active task must not duplicate it
  const dup = restoreDeleted(res.updatedStore, trashRaw, 501);
  assert.equal(dup.updatedStore.todos.length, 1);
  assert.equal(dup.updatedArchive.deleted!.length, 1);

  // Purge 502 permanently
  const purged = purgeDeleted(JSON.stringify(res.updatedArchive), 502);
  assert.ok(purged.purged);
  assert.equal(purged.purged!.id, 502);
  assert.equal(purged.updatedArchive.deleted!.length, 0);

  // Unknown id purge is a no-op
  const noopPurge = purgeDeleted(JSON.stringify(purged.updatedArchive), 999);
  assert.equal(noopPurge.purged, null);
});

test("reconcileArchive: self-heals active duplicates across both archived[] and deleted[]", () => {
  const store = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [
      { id: 10, title: "Active 10", done: false, profile: "personal" },
      { id: 11, title: "Active 11", done: false, profile: "personal" }
    ]
  };
  const raw = JSON.stringify({
    version: 1,
    archived: [
      { id: 10, title: "Dup in archive", createdAt: 1, completedAt: 100 },
      { id: 20, title: "Legit archive", createdAt: 2, completedAt: 200 }
    ],
    deleted: [
      { id: 11, title: "Dup in trash", createdAt: 3, deletedAt: 300 },
      { id: 21, title: "Legit trash", createdAt: 4, deletedAt: 400 }
    ]
  });

  const res = reconcileArchive(store, raw);
  assert.equal(res.removedCount, 2);
  assert.deepEqual(res.updatedArchive.archived.map((t: any) => t.id), [20]);
  assert.deepEqual(res.updatedArchive.deleted!.map((t: any) => t.id), [21]);
});

test("mergeArchives & mergeStores: merges deleted[], prevents zombie resurrection on sync, and honors newer restore", () => {
  // Device A deleted task 1 at t=5000 and archived task 2 at t=6000; task 3 was restored on Device B at t=8000
  const localStore = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [
      { id: 4, title: "Local active", done: false, profile: "personal", createdAt: 1000, updatedAt: 1000 }
    ]
  };
  const remoteStore = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [
      { id: 1, title: "Deleted on A", done: false, profile: "personal", createdAt: 1000, updatedAt: 2000 },
      { id: 2, title: "Archived on A", done: false, profile: "personal", createdAt: 1000, updatedAt: 2000 },
      { id: 3, title: "Restored on B", done: false, profile: "personal", createdAt: 1000, updatedAt: 8000 }
    ]
  };

  const localArch = {
    version: 1,
    archived: [{ id: 2, title: "Archived on A", createdAt: 1000, completedAt: 6000 }],
    deleted: [
      { id: 1, title: "Deleted on A", profile: "personal", createdAt: 1000, deletedAt: 5000 },
      { id: 3, title: "Restored on B", profile: "personal", createdAt: 1000, deletedAt: 4000 }
    ]
  };
  const remoteArch = {
    version: 1,
    archived: [{ id: 1, title: "Older archive entry", createdAt: 1000, completedAt: 3000 }],
    deleted: [{ id: 9, title: "Deleted on B", profile: "personal", createdAt: 1000, deletedAt: 7000 }]
  };

  const mergedArch = mergeArchives(localArch, remoteArch);
  // Task 1 had deletedAt 5000 >= completedAt 3000 -> stays only in deleted[], not duplicated in archived[]
  assert.deepEqual(mergedArch.archived.map((t: any) => t.id), [2]);
  assert.deepEqual(mergedArch.deleted!.map((t: any) => t.id), [9, 1, 3]);

  const mergedStore = mergeStores(localStore, remoteStore, mergedArch);
  const activeIds = mergedStore.todos.map((t: any) => t.id).sort((a: number, b: number) => a - b);
  // Task 1 (deletedAt 5000 > 2000) & Task 2 (completedAt 6000 > 2000) must NOT resurrect!
  // Task 3 (restored updatedAt 8000 > deletedAt 4000) & Task 4 stay active!
  assert.deepEqual(activeIds, [3, 4]);

  // Reconciling drops Task 3 from mergedArch.deleted cleanly
  const reconciled = reconcileArchive(mergedStore, mergedArch);
  assert.equal(reconciled.removedCount, 1);
  assert.deepEqual(reconciled.updatedArchive.deleted!.map((t: any) => t.id), [9, 1]);
});

test("filterMissingTasks: excludes completed archived tasks while keeping deleted trash tasks recoverable", () => {
  const current = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [{ id: 1, title: "Active", done: false, profile: "personal" }]
  };
  const snapshot = {
    version: 1,
    activeProfile: "personal",
    profiles: ["personal"],
    todos: [
      { id: 1, title: "Active", done: false, profile: "personal" },
      { id: 2, title: "Completed and archived", done: true, profile: "personal" },
      { id: 3, title: "Deleted to trash", done: false, profile: "personal" },
      { id: 4, title: "Hard deleted earlier", done: false, profile: "personal" }
    ]
  };
  const archiveRaw = JSON.stringify({
    version: 1,
    archived: [{ id: 2, title: "Completed and archived", completedAt: 5000 }],
    deleted: [{ id: 3, title: "Deleted to trash", profile: "personal", deletedAt: 6000 }]
  });

  const missing = filterMissingTasks(current, snapshot, archiveRaw);
  assert.deepEqual(missing.map((t: any) => t.id), [3, 4]);
});









