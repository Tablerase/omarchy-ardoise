// =============================================================================
// QuickAdd.qml
//
// Fullscreen overlay modal for keyboard-first task capture.
// Supports schema v1, profiles (#work, #personal, etc.), optional descriptions,
// and configurable reminder presets.
// =============================================================================

import QtQuick
import QtQuick.Controls
import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import qs.Commons
import qs.Ui
import "TodoStore.js" as TodoStore
import "./ui" as Ui

Item {
  id: root

  property var shell: null
  property var manifest: null
  property bool opened: false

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
  property var archiveStore: ({ version: 1, archived: [] })

  property var store: TodoStore.defaultStore()
  property string baseProfile: "personal"
  property string selectedProfile: "personal"
  property string selectedDueDate: ""
  property string selectedReminder: ""
  property bool showNote: false
  property bool showDueDateOptions: false
  property bool showReminderOptions: false

  property string draftTitle: ""
  property string draftDescription: ""
  property string draftProfile: ""
  property bool profileManuallySelected: false
  property string draftDueDate: ""
  property string draftReminder: ""
  property var draftReminders: []
  property var selectedReminders: []
  property var detectedContext: null
  property bool attachLocation: true
  readonly property bool hasDraft: draftTitle.trim().length > 0 || draftDescription.trim().length > 0 || draftDueDate.trim().length > 0 || draftReminder.trim().length > 0 || (draftReminders && draftReminders.length > 0)
  readonly property bool hasSubModalOpen: Boolean((datePicker && datePicker.isOpen)
    || (reminderPicker && reminderPicker.isOpen)
    || (profileIconPicker && profileIconPicker.isOpen)
    || root.showProfileSearchBox
    || root.showTagSearchBox)
  readonly property bool canClearDraft: !root.isEditMode && (
    root.hasDraft
    || root.showNote
    || root.showDueDateOptions
    || root.showReminderOptions
    || root.showTitleError
    || root.profileManuallySelected
    || (root.editTags && root.editTags.length > 0)
    || taskInput.text.length > 0
    || Boolean(descNotesArea && ((descNotesArea.text && descNotesArea.text.length > 0)
        || (descNotesArea.textArea && descNotesArea.textArea.text.length > 0)))
  )

  property bool showTitleError: false
  readonly property alias titleInput: taskInput
  readonly property alias notesArea: descNotesArea
  readonly property alias cardItem: card
  readonly property var parsedInput: TodoStore.parseTaskInput(taskInput.text, root.baseProfile, { treatEmbeddedAsTags: true })
  readonly property bool hasValidTitle: Boolean(parsedInput && parsedInput.title && parsedInput.title.trim().length > 0)
  readonly property bool canSubmit: hasValidTitle
  readonly property color secondaryText: TodoStore.getReadableSecondary(Color.popups.background, Color.muted, Color.foreground)

  property var reminderPresets: TodoStore.getReminderPresets()
  property var dueDatePresets: TodoStore.getDueDatePresets()

  // --- Task Edit Mode State ---
  property var editingTaskId: null
  readonly property bool isEditMode: editingTaskId !== null && editingTaskId !== undefined
  property var editingTask: null
  property var editTags: []
  readonly property var activeTags: {
    var list = (Array.isArray(root.editTags) ? root.editTags.slice() : [])
    if (parsedInput && Array.isArray(parsedInput.tags)) {
      for (var i = 0; i < parsedInput.tags.length; i++) {
        var t = parsedInput.tags[i]
        if (t && list.indexOf(t) === -1) {
          list.push(t)
        }
      }
    }
    return list
  }
  property int profileChipIndex: 0
  property bool showProfileSearchBox: false
  property int tagChipIndex: -1
  property bool showTagSearchBox: false

  function removeEditTag(tag) {
    if (!tag) return
    var clean = (typeof TodoStore !== "undefined" && typeof TodoStore.cleanProfileName === "function")
      ? TodoStore.cleanProfileName(tag)
      : String(tag).replace(/^#+/, "").trim()
    if (Array.isArray(root.editTags)) {
      var next = []
      for (var i = 0; i < root.editTags.length; i++) {
        if (root.editTags[i] !== tag && root.editTags[i] !== clean) next.push(root.editTags[i])
      }
      root.editTags = next
    }
    if (taskInput.text && taskInput.text.indexOf("#") !== -1) {
      var escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      var newText = taskInput.text.replace(new RegExp("(^|\\s)#" + escaped + "(?=\\s|$)", "g"), " ").trim()
      if (newText !== taskInput.text) {
        taskInput.text = newText
      }
    }
    if (root.tagChipIndex >= root.activeTags.length) {
      root.tagChipIndex = Math.max(-1, root.activeTags.length - 1)
    }
  }

  function addEditTag(tag) {
    if (!tag) return
    var clean = (typeof TodoStore !== "undefined" && typeof TodoStore.cleanProfileName === "function")
      ? TodoStore.cleanProfileName(tag)
      : String(tag).replace(/^#+/, "").trim()
    if (!clean) return
    var current = Array.isArray(root.editTags) ? root.editTags.slice() : []
    if (current.indexOf(clean) === -1) {
      current.push(clean)
      root.editTags = current
    }
    if (taskInput.text && !taskInput.text.match(new RegExp("(^|\\s)#" + clean + "(?=\\s|$)"))) {
      taskInput.text = taskInput.text.trim() + " #" + clean
    }
  }

  function refreshReminderPresets() {
    reminderPresets = TodoStore.getReminderPresets()
    dueDatePresets = TodoStore.getDueDatePresets()
  }

  // --- Profile & Tag Autocomplete State ---
  property bool autocompleteActive: false
  property string autocompleteMode: "profile" // "profile" | "tag"
  property string autocompleteQuery: ""
  property int autocompleteIndex: 0
  property int autocompleteTokenStart: -1
  property int autocompleteTokenEnd: -1

  readonly property var tagCounts: (typeof TodoStore !== "undefined" && typeof TodoStore.getTagCounts === "function")
    ? TodoStore.getTagCounts(root.store, root.archiveStore)
    : ({})

  readonly property var autocompleteMatches: {
    if (!autocompleteActive) return []
    if (autocompleteMode === "tag") {
      var found = (typeof TodoStore.searchTags === "function")
        ? TodoStore.searchTags(root.store, autocompleteQuery, root.archiveStore)
        : []
      if (autocompleteQuery && autocompleteQuery.trim().length > 0) {
        var cleanQ = (typeof TodoStore.cleanProfileName === "function")
          ? TodoStore.cleanProfileName(autocompleteQuery)
          : String(autocompleteQuery).replace(/^#+/, "").trim().toLowerCase()
        if (cleanQ && found.indexOf(cleanQ) === -1) {
          found = found.concat([cleanQ])
        }
      }
      return found
    }
    var profs = (typeof TodoStore.searchProfiles === "function")
      ? TodoStore.searchProfiles(root.store, autocompleteQuery)
      : []
    if (autocompleteQuery && autocompleteQuery.trim().length > 0) {
      var cleanP = (typeof TodoStore.cleanProfileName === "function")
        ? TodoStore.cleanProfileName(autocompleteQuery)
        : String(autocompleteQuery).replace(/^#+/, "").trim().toLowerCase()
      if (cleanP && profs.indexOf(cleanP) === -1) {
        profs = profs.concat([cleanP])
      }
    }
    return profs
  }

  function checkAutocompleteAtCursor() {
    if (!taskInput.activeFocus) {
      autocompleteActive = false
      return
    }
    var pos = taskInput.cursorPosition
    var text = taskInput.text
    var before = text.slice(0, pos)

    var match = before.match(/(^|\s)#([a-zA-Z0-9_\/-]*)$/)
    if (!match) {
      autocompleteActive = false
      return
    }

    var query = match[2]
    var hashIndex = before.length - query.length - 1

    var textBeforeHash = before.slice(0, hashIndex)
    var isLeadingHash = (hashIndex === 0 || textBeforeHash.trim().length === 0)

    var after = text.slice(pos)
    var afterMatch = after.match(/^[a-zA-Z0-9_\/-]*/)
    var endPos = pos + (afterMatch ? afterMatch[0].length : 0)

    autocompleteTokenStart = hashIndex
    autocompleteTokenEnd = endPos
    autocompleteMode = isLeadingHash ? "profile" : "tag"
    autocompleteQuery = query
    autocompleteActive = true
    if (autocompleteIndex >= autocompleteMatches.length) {
      autocompleteIndex = 0
    }
  }

  function applyAutocomplete(item) {
    if (!item) return
    var text = taskInput.text
    var start = autocompleteTokenStart
    var end = autocompleteTokenEnd
    if (start < 0 || end < start) return

    var afterChar = text.charAt(end)
    var replacement = "#" + item + (afterChar === " " ? "" : " ")
    var newText = text.slice(0, start) + replacement + text.slice(end)
    var newCursor = start + replacement.length + (afterChar === " " ? 1 : 0)

    taskInput.text = newText
    taskInput.cursorPosition = newCursor

    if (autocompleteMode === "profile") {
      var cleanProf = TodoStore.cleanProfileName(item)
      root.profileManuallySelected = true
      root.baseProfile = cleanProf
      root.selectedProfile = cleanProf
    }
    autocompleteActive = false
    taskInput.forceActiveFocus()
  }

  function closeAutocomplete() {
    autocompleteActive = false
    autocompleteIndex = 0
  }

  property string focusSection: "title" // "title", "profiles", "options", "notes", "dueDate", "reminders", "actions"
  property int optionIndex: 0 // 0: note, 1: due date, 2: reminder
  property int dueDatePresetIndex: 0
  property int reminderPresetIndex: 0
  property int actionIndex: 1 // 0: cancel, 1: add

  function getActiveSections() {
    var secs = ["title", "options"]
    if (root.showNote) secs.push("notes")
    if (root.showDueDateOptions) secs.push("dueDate")
    if (root.showReminderOptions) secs.push("reminders")
    secs.push("profiles")
    if (root.isEditMode || (root.activeTags && root.activeTags.length > 0) || root.showTagSearchBox) secs.push("tags")
    if (Boolean(root.detectedContext && root.attachLocation)) secs.push("location")
    secs.push("actions")
    return secs
  }

  function advanceSection(dir) {
    var secs = getActiveSections()
    var idx = secs.indexOf(focusSection)
    if (idx === -1) idx = 0
    var nextIdx = (idx + dir + secs.length) % secs.length
    focusSection = secs[nextIdx]
    applySectionFocus()
  }

  function applySectionFocus() {
    taskInput.focus = false
    if (descNotesArea) {
      if (descNotesArea.textArea) descNotesArea.textArea.focus = false
      descNotesArea.focus = false
    }
    card.forceActiveFocus()
  }

  function cycleProfileSelection(step) {
    var profs = TodoStore.getSortedProfiles(root.store, false, root.selectedProfile)
    var count = profs ? profs.length : 0
    if (count === 0) {
      root.profileChipIndex = -1
      return
    }
    // Total items: index -1 (search chip) + indices 0..(count-1) (profile pills) -> (count + 1) items
    // Map -1..count-1 to 0..count
    var cur = root.profileChipIndex + 1
    var total = count + 1
    var next = (cur + step + total) % total
    var nextIdx = next - 1
    root.profileChipIndex = nextIdx
    if (nextIdx >= 0 && nextIdx < count) {
      root.profileManuallySelected = true
      root.baseProfile = profs[nextIdx]
      root.selectedProfile = profs[nextIdx]
      root.ensureProfileVisible(root.selectedProfile)
    }
  }

  function cycleDueDatePreset(step) {
    var count = root.dueDatePresets.length + 1 + (root.selectedDueDate ? 1 : 0)
    if (count <= 0) return
    dueDatePresetIndex = (dueDatePresetIndex + step + count) % count
  }

  function copyList(val) {
    var out = []
    if (TodoStore.isList(val)) {
      for (var i = 0; i < val.length; i++) out.push(val[i])
    }
    return out
  }

  function cycleReminderPreset(step) {
    var actCount = TodoStore.isList(root.selectedReminders) ? root.selectedReminders.length : (root.selectedReminder ? 1 : 0)
    var count = actCount + (root.reminderPresets ? root.reminderPresets.length : 0) + 1 + (actCount > 0 ? 1 : 0)
    if (count <= 0) return
    reminderPresetIndex = (reminderPresetIndex + step + count) % count
  }

  function isClearDraftShortcut(event) {
    if (!event) return false
    var isClearKey = (event.key === Qt.Key_Backspace || event.key === Qt.Key_Delete)
    var hasCtrl = Boolean(event.modifiers & Qt.ControlModifier)
    var hasBlockingMods = Boolean(event.modifiers & (Qt.AltModifier | Qt.MetaModifier))
    return isClearKey && hasCtrl && !hasBlockingMods
  }

  function handleClearDraftShortcut(event) {
    if (!isClearDraftShortcut(event)) return false
    if (root.isEditMode || root.hasSubModalOpen) return false
    if (root.canClearDraft) {
      root.clearDraft()
    }
    event.accepted = true
    return true
  }

  function handleTitleKeyPress(event) {
    return root.handleClearDraftShortcut(event)
  }

  function handleCardKeyPress(event) {
    if ((datePicker && datePicker.isOpen) || (reminderPicker && reminderPicker.isOpen) || (profileIconPicker && profileIconPicker.isOpen)) {
      event.accepted = true
      return
    }

    if (root.handleClearDraftShortcut(event)) {
      return
    }

    if (event.key === Qt.Key_Escape) {
      event.accepted = true
      root.dismiss()
      return
    }

    if (event.key === Qt.Key_Tab) {
      event.accepted = true
      root.advanceSection(1)
      return
    }

    if (event.key === Qt.Key_Backtab) {
      event.accepted = true
      root.advanceSection(-1)
      return
    }

    if (event.key === Qt.Key_Down || event.text === "j") {
      event.accepted = true
      root.advanceSection(1)
      return
    }

    if (event.key === Qt.Key_Up || event.text === "k") {
      event.accepted = true
      root.advanceSection(-1)
      return
    }

    if ((event.key === Qt.Key_Delete || event.text === "x") && !(event.modifiers & (Qt.ControlModifier | Qt.AltModifier | Qt.MetaModifier))) {
      if (root.focusSection === "reminders") {
        var activeRemCount = TodoStore.isList(root.selectedReminders) ? root.selectedReminders.length : 0
        if (activeRemCount > 0 && root.reminderPresetIndex < activeRemCount) {
          event.accepted = true
          var nextRemList = root.copyList(root.selectedReminders)
          nextRemList.splice(root.reminderPresetIndex, 1)
          root.selectedReminders = nextRemList
          root.selectedReminder = nextRemList[0] || ""
          root.reminderPresetIndex = Math.max(0, nextRemList.length - 1)
          return
        }
      }
    }

    if (event.key === Qt.Key_Left || event.text === "h") {
      event.accepted = true
      if (root.focusSection === "profiles") {
        root.cycleProfileSelection(-1)
      } else if (root.focusSection === "tags") {
        var tagCountL = root.activeTags ? root.activeTags.length : 0
        if (root.tagChipIndex > -1) {
          root.tagChipIndex--
        } else {
          root.tagChipIndex = tagCountL - 1
        }
      } else if (root.focusSection === "options") {
        root.optionIndex = Math.max(0, root.optionIndex - 1)
      } else if (root.focusSection === "dueDate") {
        root.cycleDueDatePreset(-1)
      } else if (root.focusSection === "reminders") {
        root.cycleReminderPreset(-1)
      } else if (root.focusSection === "actions") {
        root.actionIndex = 0
      }
      return
    }

    if (event.key === Qt.Key_Right || event.text === "l") {
      event.accepted = true
      if (root.focusSection === "profiles") {
        root.cycleProfileSelection(1)
      } else if (root.focusSection === "tags") {
        var tagCountR = root.activeTags ? root.activeTags.length : 0
        if (root.tagChipIndex < tagCountR - 1) {
          root.tagChipIndex++
        } else {
          root.tagChipIndex = -1
        }
      } else if (root.focusSection === "options") {
        root.optionIndex = Math.min(2, root.optionIndex + 1)
      } else if (root.focusSection === "dueDate") {
        root.cycleDueDatePreset(1)
      } else if (root.focusSection === "reminders") {
        root.cycleReminderPreset(1)
      } else if (root.focusSection === "actions") {
        root.actionIndex = 1
      }
      return
    }

    if (root.focusSection === "profiles") {
      if (event.text === "/") {
        event.accepted = true
        root.profileChipIndex = -1
        root.showProfileSearchBox = true
        return
      }
      if (event.text === "e" || event.text === "E" || event.key === Qt.Key_E || event.text === "I") {
        event.accepted = true
        if (profileIconPicker && root.profileChipIndex >= 0) {
          var profs = TodoStore.getSortedProfiles(root.store, false, root.selectedProfile)
          var target = (root.profileChipIndex < profs.length) ? profs[root.profileChipIndex] : root.selectedProfile
          profileIconPicker.open(target, TodoStore.getProfileGlyph(target, root.store))
        }
        return
      }
    }

    if (root.focusSection === "tags") {
      if ((event.key === Qt.Key_Delete || event.key === Qt.Key_Backspace || event.text === "x" || event.text === "X" || event.key === Qt.Key_X)
          && !(event.modifiers & (Qt.ControlModifier | Qt.AltModifier | Qt.MetaModifier))) {
        event.accepted = true
        if (root.tagChipIndex >= 0 && root.activeTags && root.tagChipIndex < root.activeTags.length) {
          root.removeEditTag(root.activeTags[root.tagChipIndex])
        }
        return
      }
      if (event.text === "/") {
        event.accepted = true
        root.tagChipIndex = -1
        root.showTagSearchBox = true
        return
      }
    }

    if (root.focusSection === "location") {
      if ((event.key === Qt.Key_Delete || event.key === Qt.Key_Backspace || event.text === "x" || event.text === "X" || event.key === Qt.Key_X)
          && !(event.modifiers & (Qt.ControlModifier | Qt.AltModifier | Qt.MetaModifier))) {
        event.accepted = true
        root.attachLocation = false
        root.advanceSection(1)
        return
      }
    }

    if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter || event.key === Qt.Key_Space) {
      event.accepted = true
      if (root.focusSection === "tags") {
        if (root.tagChipIndex === -1) {
          root.showTagSearchBox = !root.showTagSearchBox
        } else if (root.tagChipIndex >= 0 && root.activeTags && root.tagChipIndex < root.activeTags.length) {
          root.removeEditTag(root.activeTags[root.tagChipIndex])
        }
        return
      }
      if (root.focusSection === "location") {
        root.attachLocation = false
        root.advanceSection(1)
        return
      }
      if (root.focusSection === "options") {
        if (root.optionIndex === 0) {
          root.showNote = !root.showNote
          if (root.showNote) {
            root.focusSection = "notes"
            Qt.callLater(function() { if (descNotesArea) descNotesArea.forceActiveFocus() })
          }
        } else if (root.optionIndex === 1) {
          root.showDueDateOptions = !root.showDueDateOptions
          if (root.showDueDateOptions) {
            root.focusSection = "dueDate"
            root.dueDatePresetIndex = 0
          }
        } else {
          root.showReminderOptions = !root.showReminderOptions
          if (root.showReminderOptions) {
            root.focusSection = "reminders"
            root.reminderPresetIndex = 0
          }
        }
      } else if (root.focusSection === "notes") {
        if (descNotesArea) descNotesArea.forceActiveFocus()
      } else if (root.focusSection === "dueDate") {
        var isCustomDueQA = Boolean(root.selectedDueDate && (!root.dueDatePresets || !root.dueDatePresets.some(function(p) { return p && p.value === root.selectedDueDate; })))
        var presetsDueLenQA = root.dueDatePresets ? root.dueDatePresets.length : 0
        if (isCustomDueQA) {
          if (root.dueDatePresetIndex === 0) {
            if (datePicker) datePicker.open(root.selectedDueDate)
          } else if (root.dueDatePresetIndex >= 1 && root.dueDatePresetIndex <= presetsDueLenQA) {
            var pIdxDue = root.dueDatePresetIndex - 1
            root.selectedDueDate = root.dueDatePresets[pIdxDue].value
            root.showDueDateOptions = false
            root.focusSection = "options"
          } else if (root.dueDatePresetIndex === presetsDueLenQA + 1) {
            root.selectedDueDate = ""
            root.showDueDateOptions = false
            root.focusSection = "options"
          }
        } else {
          if (root.dueDatePresetIndex >= 0 && root.dueDatePresetIndex < presetsDueLenQA) {
            root.selectedDueDate = root.dueDatePresets[root.dueDatePresetIndex].value
            root.showDueDateOptions = false
            root.focusSection = "options"
          } else if (root.dueDatePresetIndex === presetsDueLenQA) {
            if (datePicker) datePicker.open(root.selectedDueDate)
          } else if (root.dueDatePresetIndex === presetsDueLenQA + 1) {
            root.selectedDueDate = ""
            root.showDueDateOptions = false
            root.focusSection = "options"
          }
        }
      } else if (root.focusSection === "reminders") {
        var actCountQA = TodoStore.isList(root.selectedReminders) ? root.selectedReminders.length : (root.selectedReminder ? 1 : 0)
        var presetsLenQA = root.reminderPresets ? root.reminderPresets.length : 0
        if (actCountQA > 0 && root.reminderPresetIndex < actCountQA) {
          var selIso = (root.selectedReminders && root.selectedReminders[root.reminderPresetIndex]) ? root.selectedReminders[root.reminderPresetIndex] : root.selectedReminder
          if (reminderPicker) reminderPicker.open(selIso)
        } else if (root.reminderPresetIndex >= actCountQA && root.reminderPresetIndex < actCountQA + presetsLenQA) {
          var pIdxQA = root.reminderPresetIndex - actCountQA
          var freshValQA = (typeof TodoStore.computePresetReminder === "function")
            ? TodoStore.computePresetReminder(pIdxQA)
            : root.reminderPresets[pIdxQA].value
          var nextListQA = root.copyList(root.selectedReminders)
          nextListQA.push(freshValQA)
          root.selectedReminders = nextListQA
          root.selectedReminder = nextListQA[0] || ""
        } else if (root.reminderPresetIndex === actCountQA + presetsLenQA) {
          if (reminderPicker) reminderPicker.open("")
        } else {
          root.selectedReminders = []
          root.selectedReminder = ""
          root.showReminderOptions = false
          root.focusSection = "options"
        }
      } else if (root.focusSection === "profiles") {
        if (root.profileChipIndex === -1) {
          root.showProfileSearchBox = !root.showProfileSearchBox
        }
      } else if (root.focusSection === "actions") {
        if (root.actionIndex === 0) root.dismiss()
        else root.submit()
      } else {
        root.submit()
      }
      return
    }

    if (event.key === Qt.Key_I || event.key === Qt.Key_A || (event.text === "i" || event.text === "a")) {
      event.accepted = true
      if (root.focusSection === "notes" && root.showNote && descNotesArea) {
        descNotesArea.forceActiveFocus()
      } else {
        root.focusSection = "title"
        taskInput.forceActiveFocus()
      }
      return
    }

    if (event.text === "e" && root.focusSection === "notes" && root.showNote && descNotesArea) {
      event.accepted = true
      descNotesArea.forceActiveFocus()
      return
    }

    // Typing any printable character automatically directs to notes (if focused) or task title!
    if (event.text && event.text.length === 1 && !event.modifiers) {
      event.accepted = true
      if (root.focusSection === "notes" && root.showNote && descNotesArea) {
        descNotesArea.forceActiveFocus()
        if (descNotesArea.textArea) {
          descNotesArea.textArea.insert(descNotesArea.textArea.cursorPosition, event.text)
        }
      } else {
        root.focusSection = "title"
        taskInput.forceActiveFocus()
        taskInput.text += event.text
        taskInput.cursorPosition = taskInput.text.length
      }
    }
  }

  function clearDraft() {
    closeAutocomplete()
    showTitleError = false
    draftTitle = ""
    draftDescription = ""
    draftProfile = ""
    profileManuallySelected = false
    draftDueDate = ""
    draftReminder = ""
    draftReminders = []
    editTags = []
    tagChipIndex = -1
    showTagSearchBox = false
    dueDatePresetIndex = 0
    reminderPresetIndex = 0
    detectedContext = null
    attachLocation = false
    taskInput.text = ""
    if (descNotesArea) {
      descNotesArea.text = ""
      if (descNotesArea.textArea) descNotesArea.textArea.text = ""
      descNotesArea.releaseFocus()
    }
    showNote = false
    showDueDateOptions = false
    selectedDueDate = ""
    showReminderOptions = false
    selectedReminder = ""
    selectedReminders = []
    refreshReminderPresets()
    baseProfile = TodoStore.resolveDefaultProfile(root.store, root.detectedContext, root.archiveStore)
    selectedProfile = baseProfile
    focusSection = "title"
    optionIndex = 0
    actionIndex = 1
    var clearedProfs = TodoStore.getSortedProfiles(root.store, false, root.selectedProfile)
    var clearedIdx = clearedProfs ? clearedProfs.indexOf(root.selectedProfile) : -1
    profileChipIndex = clearedIdx >= 0 ? clearedIdx : 0
    showProfileSearchBox = false
    if (quickAddProfileSelector && typeof quickAddProfileSelector.resetScroll === "function") {
      quickAddProfileSelector.resetScroll()
    }
    if (root.opened) {
      taskInput.forceActiveFocus()
    }
    Qt.callLater(function() {
      if (!root.opened) return
      root.ensureProfileVisible(root.selectedProfile)
      taskInput.forceActiveFocus()
    })
  }

  function open(payloadJson) {
    root.opened = true
    root.focusSection = "title"
    root.optionIndex = 0
    root.actionIndex = 1
    root.profileChipIndex = 0
    root.showProfileSearchBox = false
    root.tagChipIndex = -1
    root.showTagSearchBox = false
    root.refreshReminderPresets()

    var payload = null
    try {
      if (payloadJson && typeof payloadJson === "string") {
        payload = JSON.parse(payloadJson)
      } else if (payloadJson && typeof payloadJson === "object") {
        payload = payloadJson
      }
    } catch (_e) {
      payload = null
    }

    var targetId = (payload && (payload.taskId !== undefined ? payload.taskId : (payload.mode === "edit" ? payload.id : null)))
    var targetTask = null
    if (targetId !== null && targetId !== undefined && root.store && TodoStore.isList(root.store.todos)) {
      for (var i = 0; i < root.store.todos.length; i++) {
        if (String(root.store.todos[i].id) === String(targetId)) {
          targetTask = root.store.todos[i]
          break
        }
      }
    }

    if (targetTask) {
      root.editingTaskId = targetTask.id
      root.editingTask = targetTask
      root.editTags = root.copyList(targetTask.tags)
      taskInput.text = targetTask.title || ""
      root.baseProfile = targetTask.profile || "personal"
      root.selectedProfile = root.baseProfile
      var editProfs = TodoStore.getSortedProfiles(root.store, false, root.selectedProfile)
      var editIdx = editProfs ? editProfs.indexOf(root.selectedProfile) : -1
      root.profileChipIndex = editIdx >= 0 ? editIdx : 0
      if (targetTask.description && targetTask.description.trim().length > 0) {
        root.showNote = true
        Qt.callLater(function() {
          if (descNotesArea) {
            descNotesArea.text = targetTask.description
            if (descNotesArea.textArea) descNotesArea.textArea.text = targetTask.description
          }
        })
      } else {
        root.showNote = false
        if (descNotesArea) {
          descNotesArea.text = ""
          if (descNotesArea.textArea) descNotesArea.textArea.text = ""
        }
      }
      if (targetTask.dueDate) {
        root.selectedDueDate = targetTask.dueDate
        root.showDueDateOptions = true
      } else {
        root.selectedDueDate = ""
        root.showDueDateOptions = false
      }
      if (TodoStore.isList(targetTask.reminders) && targetTask.reminders.length > 0) {
        var mappedRems = []
        for (var rmIdx = 0; rmIdx < targetTask.reminders.length; rmIdx++) {
          var rmItem = targetTask.reminders[rmIdx]
          mappedRems.push((rmItem && rmItem.time) ? rmItem.time : String(rmItem))
        }
        root.selectedReminders = mappedRems
        root.selectedReminder = root.selectedReminders[0] || ""
        root.showReminderOptions = true
      } else if (targetTask.reminder) {
        root.selectedReminders = [targetTask.reminder]
        root.selectedReminder = targetTask.reminder
        root.showReminderOptions = true
      } else {
        root.selectedReminders = []
        root.selectedReminder = ""
        root.showReminderOptions = false
      }
      if (targetTask.location) {
        root.detectedContext = targetTask.location
        root.attachLocation = true
      } else if (targetTask.repo) {
        root.detectedContext = { repo: targetTask.repo, subpath: null, localPath: null }
        root.attachLocation = true
      } else {
        root.detectedContext = null
        root.attachLocation = false
      }
      Qt.callLater(function() {
        root.ensureProfileVisible(root.selectedProfile)
        taskInput.forceActiveFocus()
      })
      return
    }

    // Normal Add Mode:
    root.editingTaskId = null
    root.editingTask = null
    root.editTags = []
    detectContextProc.running = true
    if (root.hasDraft) {
      taskInput.text = root.draftTitle
      if (root.draftDescription) {
        root.showNote = true
        Qt.callLater(function() {
          if (root.opened && !root.isEditMode && root.draftDescription && descNotesArea) {
            descNotesArea.text = root.draftDescription
            if (descNotesArea.textArea) descNotesArea.textArea.text = root.draftDescription
          }
        })
      }
      if (root.draftProfile) {
        root.profileManuallySelected = true
        root.baseProfile = root.draftProfile
        root.selectedProfile = root.draftProfile
      } else {
        root.profileManuallySelected = false
        root.baseProfile = TodoStore.resolveDefaultProfile(root.store, null, root.archiveStore)
        root.selectedProfile = root.baseProfile
      }
      if (root.draftDueDate) {
        root.selectedDueDate = root.draftDueDate
        root.showDueDateOptions = true
      } else {
        root.selectedDueDate = ""
        root.showDueDateOptions = false
      }
      if (root.draftReminders && root.draftReminders.length > 0) {
        root.selectedReminders = root.draftReminders.slice()
        root.selectedReminder = root.selectedReminders[0] || ""
        root.showReminderOptions = true
      } else if (root.draftReminder) {
        root.selectedReminders = [root.draftReminder]
        root.selectedReminder = root.draftReminder
        root.showReminderOptions = true
      } else {
        root.selectedReminders = []
        root.selectedReminder = ""
        root.showReminderOptions = false
      }
    } else {
      taskInput.text = ""
      if (descNotesArea) {
        descNotesArea.text = ""
        if (descNotesArea.textArea) descNotesArea.textArea.text = ""
      }
      showNote = false
      showDueDateOptions = false
      selectedDueDate = ""
      showReminderOptions = false
      selectedReminder = ""
      root.detectedContext = null
      root.attachLocation = false
      root.profileManuallySelected = false
      root.baseProfile = TodoStore.resolveDefaultProfile(root.store, null, root.archiveStore)
      root.selectedProfile = root.baseProfile
    }
    var addProfs = TodoStore.getSortedProfiles(root.store, false, root.selectedProfile)
    var addIdx = addProfs ? addProfs.indexOf(root.selectedProfile) : -1
    root.profileChipIndex = addIdx >= 0 ? addIdx : 0
    Qt.callLater(function() {
      root.ensureProfileVisible(root.selectedProfile)
      taskInput.forceActiveFocus()
    })
  }

  function close() {
    root.opened = false
    root.closeAutocomplete()
    root.editingTaskId = null
    root.editingTask = null
    root.editTags = []
    root.showProfileSearchBox = false
    root.profileChipIndex = 0
    root.showTagSearchBox = false
    if (profileIconPicker && profileIconPicker.isOpen) {
      profileIconPicker.close()
    }
  }

  function updateProfileIcon(profileName, glyph) {
    var p = TodoStore.cleanProfileName(profileName)
    var updated = TodoStore.setProfileIcon(root.store, p, glyph)
    root.store = updated
    todoFile.setText(JSON.stringify(updated, null, 2) + "\n")
  }

  function dismiss() {
    root.close()
    if (root.shell && typeof root.shell.hide === "function") {
      root.shell.hide((root.manifest && root.manifest.id) || "tablerase.ardoise")
    }
  }

  function toggle() {
    if (root.opened) root.dismiss()
    else root.open("{}")
  }

  function ensureProfileVisible(profileName) {
    if (typeof quickAddProfileSelector === "undefined" || !quickAddProfileSelector) return
    var profs = TodoStore.getSortedProfiles(root.store, false, root.selectedProfile)
    var idx = profs.indexOf(profileName)
    if (idx !== -1) {
      quickAddProfileSelector.ensureVisible(idx)
    }
  }

  onSelectedProfileChanged: {
    if (root.opened && !root.isEditMode && root.profileManuallySelected) {
      root.draftProfile = root.selectedProfile
    }
    var profs = TodoStore.getSortedProfiles(root.store, false, root.selectedProfile)
    var idx = profs ? profs.indexOf(root.selectedProfile) : -1
    if (idx >= 0) {
      root.profileChipIndex = idx
    }
    Qt.callLater(function() { root.ensureProfileVisible(root.selectedProfile) })
  }

  onSelectedDueDateChanged: {
    if (root.opened && !root.isEditMode) {
      root.draftDueDate = root.selectedDueDate
    }
  }

  onShowDueDateOptionsChanged: {
    if (root.showDueDateOptions) {
      root.refreshReminderPresets()
    }
  }

  onSelectedReminderChanged: {
    if (root.opened && !root.isEditMode) {
      root.draftReminder = root.selectedReminder
    }
  }

  onSelectedRemindersChanged: {
    if (root.opened && !root.isEditMode) {
      root.draftReminders = root.copyList(root.selectedReminders)
      root.draftReminder = root.draftReminders.length > 0 ? root.draftReminders[0] : ""
    }
  }

  onOpenedChanged: {
    if (root.opened) {
      root.showTitleError = false
      root.refreshReminderPresets()
      Qt.callLater(function() {
        root.ensureProfileVisible(root.selectedProfile)
      })
    }
  }

  onShowReminderOptionsChanged: {
    if (root.showReminderOptions) {
      root.refreshReminderPresets()
    }
  }

  function submit() {
    if (!root.canSubmit) {
      root.showTitleError = true
      root.focusSection = "title"
      taskInput.forceActiveFocus()
      return
    }

    var rawText = taskInput.text.trim()
    var desc = (showNote && descNotesArea) ? descNotesArea.text.trim() : ""
    var rem = (root.selectedReminders && root.selectedReminders.length > 0)
      ? root.selectedReminders
      : (selectedReminder || null)
    var loc = (root.attachLocation && root.detectedContext) ? root.detectedContext : null

    if (root.isEditMode && root.editingTaskId) {
      var parsed = TodoStore.parseTaskInput(rawText, root.selectedProfile)
      var finalTitle = (parsed && parsed.title && parsed.title.trim().length > 0) ? parsed.title.trim() : rawText
      var finalProfile = root.selectedProfile
      if (parsed && parsed.profile && rawText.indexOf("#" + parsed.profile) !== -1) {
        finalProfile = parsed.profile
      }
      var mergedTags = (Array.isArray(root.editTags) ? root.editTags.slice() : [])
      if (parsed && Array.isArray(parsed.tags)) {
        for (var pi = 0; pi < parsed.tags.length; pi++) {
          var pt = parsed.tags[pi]
          if (pt && mergedTags.indexOf(pt) === -1) mergedTags.push(pt)
        }
      }
      var finalRepo = (parsed && parsed.repo) ? parsed.repo : (loc && loc.repo ? loc.repo : null)
      if (loc && finalRepo && !loc.repo) {
        loc.repo = finalRepo
      }
      var newStore = TodoStore.updateTodo(root.store, root.editingTaskId, {
        title: finalTitle,
        description: desc,
        profile: finalProfile,
        tags: mergedTags,
        dueDate: root.selectedDueDate || null,
        reminders: (root.selectedReminders && root.selectedReminders.length > 0) ? root.selectedReminders : (rem ? [rem] : []),
        reminder: (root.selectedReminders && root.selectedReminders.length > 0) ? root.selectedReminders[0] : (selectedReminder || null),
        location: loc,
        repo: finalRepo
      })
      root.store = newStore
      todoFile.setText(JSON.stringify(newStore, null, 2) + "\n")
      root.editingTaskId = null
      root.editingTask = null
      root.editTags = []
      root.dismiss()
      return
    }

    var newStore = (root.selectedDueDate)
      ? TodoStore.addTodo(root.store, rawText, desc, root.selectedProfile, rem, loc, null, root.selectedDueDate)
      : TodoStore.addTodo(root.store, rawText, desc, root.selectedProfile, rem, loc)
    root.store = newStore
    todoFile.setText(JSON.stringify(newStore, null, 2) + "\n")
    root.clearDraft()
    root.dismiss()
  }

  Process {
    id: detectContextProc
    command: [
      "bash",
      "-c",
      "SCRIPT=\"$1\"; if [ -x \"$SCRIPT\" ]; then exec \"$SCRIPT\"; elif [ -x \"$HOME/.local/share/omarchy/plugins/tablerase.ardoise/tools/detect-context.sh\" ]; then exec \"$HOME/.local/share/omarchy/plugins/tablerase.ardoise/tools/detect-context.sh\"; elif [ -x \"./tools/detect-context.sh\" ]; then exec \"./tools/detect-context.sh\"; else echo 'null'; fi",
      "--",
      Qt.resolvedUrl("tools/detect-context.sh").toString().replace(/^file:\/\//, "")
    ]
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        try {
          var res = JSON.parse(text)
          if (res && (res.repo || res.localPath)) {
            root.detectedContext = res
            root.attachLocation = true
            var detectedProf = TodoStore.resolveDefaultProfile(root.store, res, root.archiveStore)
            root.baseProfile = detectedProf
            var parsed = TodoStore.parseTaskInput(taskInput.text, root.baseProfile, { treatEmbeddedAsTags: true })
            var hasExplicit = Boolean(parsed && parsed.explicitProfile)
            if (!hasExplicit && !root.profileManuallySelected) {
              root.selectedProfile = detectedProf
            }
          } else {
            root.detectedContext = null
            root.attachLocation = false
            var defProf = TodoStore.resolveDefaultProfile(root.store, null, root.archiveStore)
            root.baseProfile = defProf
            var parsed2 = TodoStore.parseTaskInput(taskInput.text, root.baseProfile, { treatEmbeddedAsTags: true })
            var hasExplicit2 = Boolean(parsed2 && parsed2.explicitProfile)
            if (!hasExplicit2 && !root.profileManuallySelected) {
              root.selectedProfile = defProf
            }
          }
        } catch (_e) {
          root.detectedContext = null
          root.attachLocation = false
          var errDef = TodoStore.resolveDefaultProfile(root.store, null, root.archiveStore)
          root.baseProfile = errDef
          var parsed3 = TodoStore.parseTaskInput(taskInput.text, root.baseProfile, { treatEmbeddedAsTags: true })
          var hasExplicit3 = Boolean(parsed3 && parsed3.explicitProfile)
          if (!hasExplicit3 && !root.profileManuallySelected) {
            root.selectedProfile = errDef
          }
        }
      }
    }
  }

  FileView {
    id: todoFile
    path: root.todoFilePath
    watchChanges: true
    atomicWrites: true
    printErrors: false
    onLoaded: {
      root.store = TodoStore.normalize(text())
      if (!root.opened) {
        root.selectedProfile = TodoStore.resolveDefaultProfile(root.store, root.detectedContext, root.archiveStore)
      }
    }
    onFileChanged: reload()
  }

  FileView {
    id: archiveFile
    path: root.archiveFilePath
    watchChanges: true
    printErrors: false
    onLoaded: {
      try {
        root.archiveStore = JSON.parse(text())
      } catch (_e) {
        root.archiveStore = ({ version: 1, archived: [] })
      }
    }
    onLoadFailed: {
      root.archiveStore = ({ version: 1, archived: [] })
    }
    onFileChanged: reload()
  }

  PanelWindow {
    id: panel
    visible: root.opened
    anchors { top: true; bottom: true; left: true; right: true }
    color: "transparent"
    WlrLayershell.namespace: "omarchy-todo-quick-add"
    WlrLayershell.layer: WlrLayer.Overlay
    WlrLayershell.keyboardFocus: root.opened ? WlrKeyboardFocus.Exclusive : WlrKeyboardFocus.None
    exclusionMode: ExclusionMode.Ignore

    // Dimmed background scrim
    Rectangle {
      anchors.fill: parent
      color: Color.menu.scrim
    }

    // Dismiss when clicking outside the card
    MouseArea {
      anchors.fill: parent
      onClicked: root.dismiss()
    }

    // Centered quick-add card
    Rectangle {
      id: card
      anchors.centerIn: parent
      width: Math.min(Style.space(560), panel.width - Style.space(32))
      height: contentCol.implicitHeight + Style.space(32)
      color: Color.menu.background
      border.color: Color.menu.border
      border.width: 1
      radius: Style.cornerRadius
      focus: true

      Keys.onPressed: function(event) {
        root.handleCardKeyPress(event)
      }

      MouseArea {
        anchors.fill: parent
      }

      Column {
        id: contentCol
        anchors.top: parent.top
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.margins: Style.space(16)
        spacing: Style.space(12)

        // Header
        Row {
          width: parent.width
          spacing: Style.space(8)

          Ui.ArdoiseIcon {
            anchors.verticalCenter: parent.verticalCenter
            store: root.store
            iconSize: Style.font.subtitle
            foregroundOverride: Color.menu.text || Color.foreground
          }

          Text {
            anchors.verticalCenter: parent.verticalCenter
            text: root.isEditMode ? "Edit Task" : "Quick Add Task"
            color: Color.menu.text || Color.foreground
            font.family: Style.font.family
            font.pixelSize: Style.font.subtitle
            font.bold: true
          }
        }

        PanelSeparator { width: parent.width }

        // Focused Input Field for task title
        TextField {
          id: taskInput
          width: parent.width
          placeholderText: "What needs to be done? (e.g. #work Fix navbar #ui)"
          font.family: Style.font.family
          font.pixelSize: Style.font.body
          color: Color.menu.text || Color.foreground
          placeholderTextColor: Color.muted
          leftPadding: Style.space(10)
          rightPadding: Style.space(10)
          topPadding: Style.space(8)
          bottomPadding: Style.space(8)
          background: BorderSurface {
            id: taskInputBg
            readonly property bool isNavFocused: (root.focusSection === "title") && !taskInput.activeFocus
            readonly property bool hasError: root.showTitleError || (taskInput.text.trim().length > 0 && !root.hasValidTitle)
            readonly property color errorColor: Color.urgent || "#d20f39"
            color: taskInput.activeFocus
              ? Util.alpha(hasError ? errorColor : Color.accent, hasError ? 0.10 : 0.08)
              : (hasError
                  ? Util.alpha(errorColor, (isNavFocused && taskInput.hovered) ? 0.10 : (taskInput.hovered ? 0.08 : (isNavFocused ? 0.06 : 0.03)))
                  : Style.controlFill(false, taskInput.hovered, Color.foreground, Color.accent))
            borderSpec: hasError
              ? (taskInput.activeFocus
                  ? Border.flat(errorColor, 2)
                  : (isNavFocused
                      ? Border.flat(Color.accent, 1)
                      : (taskInput.hovered
                          ? Border.flat(errorColor, 1)
                          : Border.flat(Util.alpha(errorColor, 0.5), 1))))
              : (taskInput.activeFocus
                  ? Border.flat(Color.accent, 2)
                  : (isNavFocused
                      ? Border.flat(Color.accent, 1)
                      : (taskInput.hovered ? Border.controlSpec("hover-cursor", Color.foreground, Color.accent)
                                           : Border.controlSpec("normal", Color.foreground, Color.accent))))
            radius: Style.cornerRadius
          }
          onAccepted: {
            if (root.autocompleteActive && root.autocompleteMatches.length > 0) {
              root.applyAutocomplete(root.autocompleteMatches[root.autocompleteIndex])
            } else {
              root.submit()
            }
          }
          Keys.onEscapePressed: function(event) {
            event.accepted = true
            if (root.autocompleteActive && root.autocompleteMatches.length > 0) {
              root.closeAutocomplete()
              return
            }
            if (taskInput.text.trim().length === 0) {
              root.dismiss()
            } else {
              taskInput.focus = false
              root.focusSection = "title"
              card.forceActiveFocus()
            }
          }
          Keys.onTabPressed: function(event) {
            event.accepted = true
            if (root.autocompleteActive && root.autocompleteMatches.length > 0) {
              root.applyAutocomplete(root.autocompleteMatches[root.autocompleteIndex])
              return
            }
            root.advanceSection(1)
          }
          Keys.onBacktabPressed: function(event) {
            event.accepted = true
            if (root.autocompleteActive && root.autocompleteMatches.length > 0) {
              var len = root.autocompleteMatches.length
              root.autocompleteIndex = (root.autocompleteIndex - 1 + len) % len
              return
            }
            root.advanceSection(-1)
          }
          Keys.onDownPressed: function(event) {
            event.accepted = true
            if (root.autocompleteActive && root.autocompleteMatches.length > 0) {
              root.autocompleteIndex = (root.autocompleteIndex + 1) % root.autocompleteMatches.length
              return
            }
            root.advanceSection(1)
          }
          Keys.onUpPressed: function(event) {
            event.accepted = true
            if (root.autocompleteActive && root.autocompleteMatches.length > 0) {
              var len = root.autocompleteMatches.length
              root.autocompleteIndex = (root.autocompleteIndex - 1 + len) % len
              return
            }
            root.advanceSection(-1)
          }
          Keys.onReturnPressed: function(event) {
            if (root.autocompleteActive && root.autocompleteMatches.length > 0) {
              event.accepted = true
              root.applyAutocomplete(root.autocompleteMatches[root.autocompleteIndex])
              return
            }
            event.accepted = true
            root.submit()
          }
          Keys.onEnterPressed: function(event) {
            if (root.autocompleteActive && root.autocompleteMatches.length > 0) {
              event.accepted = true
              root.applyAutocomplete(root.autocompleteMatches[root.autocompleteIndex])
              return
            }
            event.accepted = true
            root.submit()
          }
          Keys.priority: Keys.BeforeItem
          Keys.onPressed: function(event) {
            root.handleTitleKeyPress(event)
          }
          onActiveFocusChanged: {
            if (activeFocus) {
              root.focusSection = "title"
              root.checkAutocompleteAtCursor()
            } else {
              root.closeAutocomplete()
            }
          }
          onCursorPositionChanged: {
            root.checkAutocompleteAtCursor()
          }
          onTextChanged: {
            if (!root.isEditMode) {
              root.draftTitle = text
            }
            if (root.hasValidTitle) {
              root.showTitleError = false
            }
            var parsed = TodoStore.parseTaskInput(text, root.baseProfile, { treatEmbeddedAsTags: true })
            if (parsed && parsed.explicitProfile) {
              root.selectedProfile = parsed.explicitProfile
            } else {
              root.selectedProfile = root.baseProfile
            }
            root.checkAutocompleteAtCursor()
          }
        }

        // Autocomplete suggestions popup for #profile and #tag
        Rectangle {
          id: autocompleteBox
          width: parent.width
          visible: root.autocompleteActive && root.autocompleteMatches.length > 0
          color: (Color.popups && Color.popups.background) ? Color.popups.background : Color.menu.background
          border.color: (Color.popups && Color.popups.border) ? Color.popups.border : Color.menu.border
          border.width: 1
          radius: Style.cornerRadius
          clip: true
          implicitHeight: Math.min(Style.space(160), autocompleteInnerCol.implicitHeight + Style.space(8))

          Connections {
            target: root
            function onAutocompleteIndexChanged() {
              if (!root.autocompleteActive) return
              var itemHeight = Style.space(28) + Style.space(2)
              var headerHeight = Style.space(20) + Style.space(2)
              var targetY = headerHeight + root.autocompleteIndex * itemHeight
              if (targetY < autocompleteFlickable.contentY) {
                autocompleteFlickable.contentY = targetY
              } else if (targetY + itemHeight > autocompleteFlickable.contentY + autocompleteFlickable.height) {
                autocompleteFlickable.contentY = targetY + itemHeight - autocompleteFlickable.height
              }
            }
          }

          Flickable {
            id: autocompleteFlickable
            anchors.fill: parent
            anchors.margins: Style.space(4)
            contentWidth: width
            contentHeight: autocompleteInnerCol.implicitHeight
            clip: true
            boundsBehavior: Flickable.StopAtBounds

            Column {
              id: autocompleteInnerCol
              width: parent.width
              spacing: Style.space(2)

              // Header indicating mode (Profile or Tag)
              Row {
                width: parent.width
                height: Style.space(20)
                spacing: Style.space(6)
                padding: Style.space(4)

                Text {
                  anchors.verticalCenter: parent.verticalCenter
                  text: root.autocompleteMode === "profile" ? "󰭤" : "󰓹"
                  color: Color.accent
                  font.family: Style.font.family
                  font.pixelSize: Style.font.caption
                }

                Text {
                  anchors.verticalCenter: parent.verticalCenter
                  text: root.autocompleteMode === "profile" ? "Profiles" : "Tags"
                  color: root.secondaryText
                  font.family: Style.font.family
                  font.pixelSize: Style.font.caption
                  font.bold: true
                }
              }

              Repeater {
                model: root.autocompleteMatches
                delegate: Rectangle {
                  id: matchItem
                  width: autocompleteInnerCol.width
                  height: Style.space(28)
                  radius: Style.cornerRadius - 2
                  readonly property bool isSelected: index === root.autocompleteIndex
                  color: isSelected
                    ? Util.alpha(Color.accent, 0.2)
                    : (matchMouse.containsMouse ? Util.alpha(Color.foreground, 0.05) : "transparent")
                  border.color: isSelected ? Util.alpha(Color.accent, 0.4) : "transparent"
                  border.width: 1

                  Row {
                    anchors.left: parent.left
                    anchors.leftMargin: Style.space(8)
                    anchors.right: metaCountText.left
                    anchors.rightMargin: Style.space(8)
                    anchors.verticalCenter: parent.verticalCenter
                    spacing: Style.space(8)

                    Text {
                      anchors.verticalCenter: parent.verticalCenter
                      text: root.autocompleteMode === "profile" ? TodoStore.getProfileGlyph(modelData, root.store) : "󰓹"
                      color: matchItem.isSelected ? Color.accent : root.secondaryText
                      font.family: Style.font.family
                      font.pixelSize: Style.font.caption
                    }

                    Text {
                      anchors.verticalCenter: parent.verticalCenter
                      text: "#" + modelData
                      color: Color.menu.text || Color.foreground
                      font.family: Style.font.family
                      font.pixelSize: Style.font.body
                      font.bold: matchItem.isSelected
                      elide: Text.ElideRight
                    }
                  }

                  Text {
                    id: metaCountText
                    anchors.right: parent.right
                    anchors.rightMargin: Style.space(8)
                    anchors.verticalCenter: parent.verticalCenter
                    text: {
                      if (root.autocompleteMode === "profile") {
                        var pending = TodoStore.getPendingCount(root.store, modelData)
                        if (pending > 0) return pending + (pending === 1 ? " task" : " tasks")
                        var knownProfs = TodoStore.getSortedProfiles(root.store, false)
                        if (knownProfs.indexOf(modelData) === -1) return "new profile"
                        return ""
                      } else {
                        var tagCount = root.tagCounts ? (root.tagCounts[modelData] || 0) : 0
                        if (tagCount > 0) return tagCount + (tagCount === 1 ? " task" : " tasks")
                        return "new tag"
                      }
                    }
                    color: root.secondaryText
                    font.family: Style.font.family
                    font.pixelSize: Style.font.caption
                  }

                  MouseArea {
                    id: matchMouse
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    onEntered: {
                      root.autocompleteIndex = index
                    }
                    onClicked: {
                      root.applyAutocomplete(modelData)
                    }
                  }
                }
              }
            }
          }
        }

        // Inline validation cue when task title is missing
        Row {
          id: titleErrorRow
          width: parent.width
          visible: root.showTitleError || (taskInput.text.trim().length > 0 && !root.hasValidTitle)
          spacing: Style.space(6)

          Text {
            anchors.verticalCenter: parent.verticalCenter
            text: "󰅚"
            color: Color.urgent || "#d20f39"
            font.family: Style.font.family
            font.pixelSize: Style.font.caption
          }

          Text {
            anchors.verticalCenter: parent.verticalCenter
            text: taskInput.text.trim().length > 0
              ? ("Title required: add task name after hashtag (e.g. " + taskInput.text.trim() + " My task)")
              : "Task title is required"
            color: Color.urgent || "#d20f39"
            font.family: Style.font.family
            font.pixelSize: Style.font.caption
            elide: Text.ElideRight
          }
        }

        // Draft notice banner when a saved draft is active
        Row {
          width: parent.width
          visible: !root.isEditMode && root.hasDraft
          spacing: Style.space(6)

          Text {
            anchors.verticalCenter: parent.verticalCenter
            text: "󰁯"
            color: root.secondaryText
            font.family: Style.font.family
            font.pixelSize: Style.font.caption
          }

          Text {
            anchors.verticalCenter: parent.verticalCenter
            text: "Draft restored"
            color: root.secondaryText
            font.family: Style.font.family
            font.pixelSize: Style.font.caption
          }

          Text {
            anchors.verticalCenter: parent.verticalCenter
            text: "•"
            color: root.secondaryText
            font.family: Style.font.family
            font.pixelSize: Style.font.caption
          }

          Text {
            id: clearDraftAction
            anchors.verticalCenter: parent.verticalCenter
            text: "Clear"
            color: clearDraftMouse.containsMouse ? Color.urgent : Color.accent
            font.family: Style.font.family
            font.pixelSize: Style.font.caption
            font.bold: true

            MouseArea {
              id: clearDraftMouse
              anchors.fill: parent
              cursorShape: Qt.PointingHandCursor
              hoverEnabled: true
              onClicked: root.clearDraft()
            }
          }
        }


        // Option Toggles (Note, Due Date, Reminder)
        Row {
          width: parent.width
          spacing: Style.space(8)

          Button {
            id: noteBtn
            readonly property bool isActive: root.showNote
            iconText: "󰏫"
            text: root.showNote ? "Hide Note" : "Add Note"
            bordered: true
            fontSize: Style.font.caption
            fontFamily: Style.font.family
            hasCursor: (root.focusSection === "options") && (root.optionIndex === 0)
            foreground: (hasCursor || isActive) ? Color.accent : (Color.menu.text || Color.foreground)
            background: isActive ? Util.alpha(Color.accent, 0.12) : "transparent"
            borderSpec: hasCursor
              ? Border.flat(Color.accent, 2)
              : (isActive ? Border.flat(Color.accent, 1) : Border.controlSpec("normal", Color.foreground, Color.accent))
            scale: hasCursor ? 1.05 : 1.0
            Behavior on scale { NumberAnimation { duration: 80 } }
            onClicked: {
              root.showNote = !root.showNote
              if (root.showNote) {
                root.focusSection = "notes"
                Qt.callLater(function() { descNotesArea.forceActiveFocus() })
              } else {
                if (root.focusSection === "notes") root.focusSection = "options"
                root.applySectionFocus()
              }
            }
          }

          Button {
            id: dueDateBtn
            readonly property bool isActive: Boolean(root.selectedDueDate)
            iconText: "󰃭"
            text: root.selectedDueDate ? ("Due: " + TodoStore.formatDueDate(root.selectedDueDate)) : "Set Due Date"
            bordered: true
            fontSize: Style.font.caption
            fontFamily: Style.font.family
            hasCursor: (root.focusSection === "options") && (root.optionIndex === 1)
            foreground: (hasCursor || isActive) ? Color.accent : (Color.menu.text || Color.foreground)
            background: isActive ? Util.alpha(Color.accent, 0.12) : "transparent"
            borderSpec: hasCursor
              ? Border.flat(Color.accent, 2)
              : (isActive ? Border.flat(Color.accent, 1) : Border.controlSpec("normal", Color.foreground, Color.accent))
            scale: hasCursor ? 1.05 : 1.0
            Behavior on scale { NumberAnimation { duration: 80 } }
            onClicked: {
              root.showDueDateOptions = !root.showDueDateOptions
              if (root.showDueDateOptions) {
                root.focusSection = "dueDate"
                root.dueDatePresetIndex = 0
              } else if (root.focusSection === "dueDate") {
                root.focusSection = "options"
              }
              root.applySectionFocus()
            }
          }

          Button {
            id: reminderBtn
            readonly property bool isActive: Boolean((root.selectedReminders && root.selectedReminders.length > 0) || root.selectedReminder)
            iconText: "󰥔"
            text: {
              if (root.selectedReminders && root.selectedReminders.length > 0) {
                if (root.selectedReminders.length === 1) {
                  return "Remind: " + TodoStore.formatReminder(root.selectedReminders[0])
                }
                return "Remind: " + TodoStore.formatReminder(root.selectedReminders[0]) + " (+" + (root.selectedReminders.length - 1) + ")"
              }
              return root.selectedReminder ? ("Remind: " + TodoStore.formatReminder(root.selectedReminder)) : "Set Reminder"
            }
            bordered: true
            fontSize: Style.font.caption
            fontFamily: Style.font.family
            hasCursor: (root.focusSection === "options") && (root.optionIndex === 2)
            foreground: (hasCursor || isActive) ? Color.accent : (Color.menu.text || Color.foreground)
            background: isActive ? Util.alpha(Color.accent, 0.12) : "transparent"
            borderSpec: hasCursor
              ? Border.flat(Color.accent, 2)
              : (isActive ? Border.flat(Color.accent, 1) : Border.controlSpec("normal", Color.foreground, Color.accent))
            scale: hasCursor ? 1.05 : 1.0
            Behavior on scale { NumberAnimation { duration: 80 } }
            onClicked: {
              root.showReminderOptions = !root.showReminderOptions
              if (root.showReminderOptions) {
                root.focusSection = "reminders"
                root.reminderPresetIndex = 0
              } else if (root.focusSection === "reminders") {
                root.focusSection = "options"
              }
              root.applySectionFocus()
            }
          }
        }

        // Expandable Description field (multi-line auto-expanding)
        Column {
          width: parent.width
          visible: root.showNote
          spacing: Style.space(4)

          TaskNotesArea {
            id: descNotesArea
            width: parent.width
            placeholderText: "Add note / description (Shift+Enter for newline)..."
            isNavFocused: (root.focusSection === "notes") && !editorActiveFocus
            interceptClearShortcut: !root.isEditMode && !root.hasSubModalOpen
            onEditorActiveFocusChanged: {
              if (editorActiveFocus) {
                root.focusSection = "notes"
              }
            }
            onClearShortcutPressed: {
              if (root.canClearDraft) {
                root.clearDraft()
              }
            }
            onSubmitted: root.submit()
            onEscapePressed: {
              taskInput.focus = false
              if (descNotesArea.textArea) descNotesArea.textArea.focus = false
              descNotesArea.focus = false
              root.focusSection = "notes"
              card.forceActiveFocus()
            }
            onTabPressed: function(direction) {
              root.advanceSection(direction)
            }
            onTextChanged: {
              if (root.opened && !root.isEditMode) {
                root.draftDescription = text
              }
            }
            Connections {
              target: descNotesArea.textArea
              function onTextChanged() {
                if (root.opened && !root.isEditMode) {
                  root.draftDescription = descNotesArea.textArea.text
                }
              }
            }
          }
        }

        // Expandable Due Date Presets
        Item {
          id: quickAddDueDateRow
          width: parent.width
          implicitHeight: Style.space(26)
          visible: root.showDueDateOptions

          Row {
            id: qaDueDateLabelRow
            width: Style.space(66)
            anchors.left: parent.left
            anchors.top: parent.top
            anchors.topMargin: (Style.space(22) - implicitHeight) / 2
            spacing: Style.space(4)

            Text {
              anchors.verticalCenter: parent.verticalCenter
              text: "󰃭 Due:"
              color: (root.focusSection === "dueDate") ? Color.accent : Color.muted
              font.family: Style.font.family
              font.pixelSize: Style.space(9.5)
              font.bold: root.focusSection === "dueDate"
            }
          }

          Ui.ReminderPills {
            anchors.left: qaDueDateLabelRow.right
            anchors.leftMargin: Style.space(4)
            anchors.right: parent.right
            anchors.top: parent.top
            anchors.bottom: parent.bottom
            iconText: "󰃭"
            fadeColor: Color.menu.background
            presets: root.dueDatePresets
            formatSelected: TodoStore.formatDueDate
            selectedValue: root.selectedDueDate
            hasReminder: Boolean(root.selectedDueDate)
            focusedIndex: root.dueDatePresetIndex
            isNavFocused: root.focusSection === "dueDate"
            onReminderSelected: function(val, idx) {
              root.selectedDueDate = val
              root.showDueDateOptions = false
              root.focusSection = "options"
            }
            onCustomSelected: function(idx) {
              if (datePicker) datePicker.open(root.selectedDueDate)
            }
            onClearSelected: function(idx) {
              root.selectedDueDate = ""
              root.showDueDateOptions = false
              root.focusSection = "options"
            }
          }
        }

        // Expandable Reminder Presets
        Item {
          id: quickAddReminderRow
          width: parent.width
          implicitHeight: Style.space(26)
          visible: root.showReminderOptions

          Row {
            id: qaReminderLabelRow
            width: Style.space(66)
            anchors.left: parent.left
            anchors.top: parent.top
            anchors.topMargin: (Style.space(22) - implicitHeight) / 2
            spacing: Style.space(4)

            Text {
              anchors.verticalCenter: parent.verticalCenter
              text: (root.selectedReminders && root.selectedReminders.length > 1) ? "󰥔 Reminders:" : "󰥔 Reminder:"
              color: (root.focusSection === "reminders") ? Color.accent : Color.muted
              font.family: Style.font.family
              font.pixelSize: Style.space(9.5)
              font.bold: root.focusSection === "reminders"
            }
          }

          Ui.ReminderPills {
            anchors.left: qaReminderLabelRow.right
            anchors.leftMargin: Style.space(4)
            anchors.right: parent.right
            anchors.top: parent.top
            anchors.bottom: parent.bottom
            iconText: "󰥔"
            fadeColor: Color.menu.background
            presets: root.reminderPresets
            reminders: root.copyList(root.selectedReminders).map(function(t, i) { return { id: String(i), time: t }; })
            selectedValue: root.selectedReminder
            hasReminder: Boolean((root.selectedReminders && root.selectedReminders.length > 0) || root.selectedReminder)
            focusedIndex: root.reminderPresetIndex
            isNavFocused: root.focusSection === "reminders"
            onReminderSelected: function(val, idx, pIdx) {
              var freshVal = (typeof TodoStore !== "undefined" && typeof TodoStore.computePresetReminder === "function" && typeof pIdx === "number")
                ? TodoStore.computePresetReminder(pIdx)
                : val
              var nextList = root.copyList(root.selectedReminders)
              nextList.push(freshVal)
              root.selectedReminders = nextList
              root.selectedReminder = nextList[0] || ""
            }
            onCustomSelected: function(idx) {
              if (reminderPicker) reminderPicker.open("")
            }
            onRemoveReminderRequested: function(remId, idx) {
              var nextList = root.copyList(root.selectedReminders)
              var rIdx = Number(remId)
              if (!isNaN(rIdx) && rIdx >= 0 && rIdx < nextList.length) {
                nextList.splice(rIdx, 1)
                root.selectedReminders = nextList
                root.selectedReminder = nextList[0] || ""
              }
            }
            onClearSelected: function(idx) {
              root.selectedReminders = []
              root.selectedReminder = ""
              root.showReminderOptions = false
              root.focusSection = "options"
            }
          }
        }

        // Profile Selector & Chips Row
        Column {
          id: quickAddProfileContainer
          width: parent.width
          spacing: Style.space(6)

          Item {
            id: quickAddProfileRow
            width: parent.width
            implicitHeight: Style.space(26)

            Row {
              id: quickAddProfileLabelRow
              width: Style.space(66)
              anchors.left: parent.left
              anchors.top: parent.top
              anchors.topMargin: (Style.space(22) - implicitHeight) / 2
              spacing: Style.space(4)

              Text {
                anchors.verticalCenter: parent.verticalCenter
                text: "Profile:"
                color: (root.focusSection === "profiles") ? Color.accent : Color.muted
                font.bold: (root.focusSection === "profiles")
                font.family: Style.font.family
                font.pixelSize: Style.font.caption
              }
            }

            // Profile Search Chip (󰍉)
            Rectangle {
              id: quickAddProfileSearchChip
              anchors.left: quickAddProfileLabelRow.right
              anchors.leftMargin: Style.space(4)
              anchors.top: parent.top
              anchors.topMargin: (Style.space(22) - height) / 2
              width: Style.space(22)
              height: Style.space(20)
              implicitWidth: Style.space(22)
              implicitHeight: Style.space(20)
              radius: height / 2
              readonly property bool isSearchNavFocused: (root.focusSection === "profiles") && (root.profileChipIndex === -1)
              color: root.showProfileSearchBox
                ? Color.accent
                : (isSearchNavFocused
                    ? Util.alpha(Color.accent, 0.25)
                    : (profSearchMouse.containsMouse ? Util.alpha(Color.foreground, 0.1) : Util.alpha(Color.foreground, 0.05)))
              border.color: isSearchNavFocused ? Color.accent : Util.alpha(Color.foreground, 0.15)
              border.width: isSearchNavFocused ? 1.5 : 1

              Text {
                anchors.centerIn: parent
                text: "󰍉"
                color: root.showProfileSearchBox ? (Color.menu.background || Color.background) : (quickAddProfileSearchChip.isSearchNavFocused ? Color.accent : Color.muted)
                font.family: Style.font.family
                font.pixelSize: Style.font.caption
              }

              MouseArea {
                id: profSearchMouse
                anchors.fill: parent
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onClicked: {
                  root.showProfileSearchBox = !root.showProfileSearchBox
                  if (root.showProfileSearchBox) {
                    root.focusSection = "profiles"
                    root.profileChipIndex = -1
                  }
                }
              }
            }

            // Divider between search chip and profiles
            Rectangle {
              id: quickAddProfileDivider
              anchors.left: quickAddProfileSearchChip.right
              anchors.leftMargin: Style.space(4)
              anchors.verticalCenter: quickAddProfileSearchChip.verticalCenter
              width: 1
              height: Style.space(12)
              color: Util.alpha(Color.foreground, 0.15)
            }

            Ui.ProfileSelector {
              id: quickAddProfileSelector
              anchors.left: quickAddProfileDivider.right
              anchors.leftMargin: Style.space(4)
              anchors.right: parent.right
              anchors.top: parent.top
              anchors.bottom: parent.bottom
              wrap: false
              fadeColor: Color.menu.background
              store: root.store
              profiles: TodoStore.getSortedProfiles(root.store, false, root.selectedProfile)
              selectedProfile: root.selectedProfile
              focusedIndex: (root.focusSection === "profiles" && root.profileChipIndex >= 0)
                ? root.profileChipIndex
                : -1
              isNavFocused: (root.focusSection === "profiles") && (root.profileChipIndex >= 0)
              onProfileSelected: function(name, idx) {
                root.profileManuallySelected = true
                root.baseProfile = name
                root.selectedProfile = name
                root.profileChipIndex = idx
                root.ensureProfileVisible(name)
                var parsed = TodoStore.parseTaskInput(taskInput.text, name)
                if (parsed && parsed.explicitProfile && parsed.explicitProfile !== name) {
                  var newText = taskInput.text.replace(/#\s*[a-zA-Z0-9_\-\.\/]+/, "#" + name)
                  if (newText !== taskInput.text) {
                    taskInput.text = newText
                  }
                }
              }
              onEditIconRequested: function(name, idx) {
                root.selectedProfile = name
                root.profileChipIndex = idx
                if (profileIconPicker) {
                  profileIconPicker.open(name, TodoStore.getProfileGlyph(name, root.store))
                }
              }
            }
          }

          // Embedded TagProfileSearchBox for Profiles
          Ui.TagProfileSearchBox {
            id: quickAddProfileSearchBox
            visible: root.showProfileSearchBox
            width: parent.width
            mode: "profile"
            store: root.store
            currentProfile: root.selectedProfile
            onProfileSelected: function(prof) {
              root.profileManuallySelected = true
              root.baseProfile = prof
              root.selectedProfile = prof
              root.showProfileSearchBox = false
              var profs = TodoStore.getSortedProfiles(root.store, false, prof)
              root.profileChipIndex = profs ? profs.indexOf(prof) : 0
              root.ensureProfileVisible(prof)
              var parsed = TodoStore.parseTaskInput(taskInput.text, prof)
              if (parsed && parsed.explicitProfile && parsed.explicitProfile !== prof) {
                var newText = taskInput.text.replace(/#\s*[a-zA-Z0-9_\-\.\/]+/, "#" + prof)
                if (newText !== taskInput.text) {
                  taskInput.text = newText
                }
              }
              card.forceActiveFocus()
            }
            onClosed: {
              root.showProfileSearchBox = false
              card.forceActiveFocus()
            }
          }
        }

        // Tags Selector & Chips Row
        Column {
          id: quickAddTagsContainer
          width: parent.width
          spacing: Style.space(6)
          visible: root.isEditMode || (root.activeTags && root.activeTags.length > 0) || root.showTagSearchBox

          Row {
            width: parent.width
            spacing: Style.space(6)

            Text {
              anchors.verticalCenter: parent.verticalCenter
              text: "Tags:"
              color: (root.focusSection === "tags") ? Color.accent : Color.muted
              font.bold: (root.focusSection === "tags")
              font.family: Style.font.family
              font.pixelSize: Style.font.caption
            }

            Flow {
              id: quickAddTagsFlow
              width: parent.width - Style.space(48)
              spacing: Style.space(6)

              // Tag Search / Add Chip (󰍉)
              Rectangle {
                id: quickAddTagSearchChip
                width: Style.space(22)
                height: Style.space(20)
                implicitWidth: Style.space(22)
                implicitHeight: Style.space(20)
                radius: height / 2
                readonly property bool isSearchNavFocused: (root.focusSection === "tags") && (root.tagChipIndex === -1)
                color: root.showTagSearchBox
                  ? Color.accent
                  : (isSearchNavFocused
                      ? Util.alpha(Color.accent, 0.25)
                      : (tagSearchMouse.containsMouse ? Util.alpha(Color.foreground, 0.1) : Util.alpha(Color.foreground, 0.05)))
                border.color: isSearchNavFocused ? Color.accent : Util.alpha(Color.foreground, 0.15)
                border.width: isSearchNavFocused ? 1.5 : 1

                Text {
                  anchors.centerIn: parent
                  text: "󰍉"
                  color: root.showTagSearchBox ? (Color.menu.background || Color.background) : (quickAddTagSearchChip.isSearchNavFocused ? Color.accent : Color.muted)
                  font.family: Style.font.family
                  font.pixelSize: Style.font.caption
                }

                MouseArea {
                  id: tagSearchMouse
                  anchors.fill: parent
                  hoverEnabled: true
                  cursorShape: Qt.PointingHandCursor
                  onClicked: {
                    root.showTagSearchBox = !root.showTagSearchBox
                    if (root.showTagSearchBox) {
                      root.focusSection = "tags"
                      root.tagChipIndex = -1
                    }
                  }
                }
              }

              // Divider between add chip and tags
              Item {
                width: Style.space(5)
                height: Style.space(20)
                visible: root.activeTags && root.activeTags.length > 0

                Rectangle {
                  width: 1
                  height: Style.space(12)
                  anchors.centerIn: parent
                  color: Util.alpha(Color.foreground, 0.15)
                }
              }

              Repeater {
                model: root.activeTags || []

                Ui.Chip {
                  required property string modelData
                  required property int index
                  readonly property bool isChipNavFocused: (root.focusSection === "tags") && (root.tagChipIndex === index)
                  text: "#" + modelData
                  variant: "tag"
                  removable: true
                  chipColor: isChipNavFocused ? Color.accent : Color.muted
                  textColor: isChipNavFocused ? Color.accent : Color.muted
                  maximumWidth: Style.space(120)
                  fontFamily: Style.font.family
                  onRemoved: {
                    root.removeEditTag(modelData)
                  }
                  onClicked: {
                    root.focusSection = "tags"
                    root.tagChipIndex = index
                    root.applySectionFocus()
                  }
                }
              }
            }
          }

          // Embedded TagProfileSearchBox
          Ui.TagProfileSearchBox {
            id: quickAddTagSearchBox
            visible: root.showTagSearchBox
            width: parent.width
            mode: "tag"
            store: root.store
            currentTags: root.activeTags || []
            onTagSelected: function(tag) {
              root.addEditTag(tag)
              root.showTagSearchBox = false
              card.forceActiveFocus()
            }
            onClosed: {
              root.showTagSearchBox = false
              card.forceActiveFocus()
            }
          }
        }

        // Auto-detected codebase context pill (positioned above actions)
        Row {
          visible: Boolean(root.detectedContext && root.attachLocation)
          spacing: Style.space(6)
          height: visible ? Style.space(22) : 0

          Ui.Chip {
            id: locationPill
            anchors.verticalCenter: parent.verticalCenter
            variant: "location"
            iconText: root.detectedContext && root.detectedContext.repo ? "󰊤" : "󰉋"
            text: {
              if (!root.detectedContext) return ""
              if (root.detectedContext.repo) {
                var txt = root.detectedContext.repo
                if (root.detectedContext.subpath) txt += "/" + root.detectedContext.subpath
                return txt
              }
              return root.detectedContext.localPath || ""
            }
            removable: true
            maximumWidth: Style.space(260)
            borderAlpha: (root.focusSection === "location") ? 1.0 : 0.35
            scale: (root.focusSection === "location") ? 1.04 : 1.0
            Behavior on scale { NumberAnimation { duration: 100; easing.type: Easing.OutCubic } }
            onClicked: {
              root.focusSection = "location"
              root.applySectionFocus()
            }
            onRemoved: {
              root.attachLocation = false
              if (root.focusSection === "location") root.advanceSection(1)
            }
          }

          Text {
            anchors.verticalCenter: parent.verticalCenter
            text: (root.focusSection === "location") ? "(press x or Del to remove)" : "(auto-detected)"
            color: (root.focusSection === "location") ? Color.accent : Color.muted
            font.family: Style.font.family
            font.pixelSize: Style.space(8.5)
            font.bold: root.focusSection === "location"
          }
        }

        PanelSeparator { width: parent.width }

        // Action controls
        Item {
          width: parent.width
          implicitHeight: Math.max(hintText.implicitHeight, actionButtons.implicitHeight)

          Text {
            id: hintText
            anchors.left: parent.left
            anchors.right: actionButtons.left
            anchors.rightMargin: Style.space(12)
            anchors.verticalCenter: parent.verticalCenter
            text: {
              if (root.showTitleError || (taskInput.text.trim().length > 0 && !root.hasValidTitle)) return "⚠ Title required before sending  •  Esc Cancel"
              if (root.focusSection === "profiles") return "󰍉 / Search  •  e Edit Icon  •  Tab/Vim Nav  •  Esc Cancel"
              if (root.focusSection === "tags") return "󰆴 x/Del Tag  •  / Search  •  Tab/Vim Nav  •  Esc Cancel"
              if (root.focusSection === "location") return "󰆴 x / Del Remove Location  •  Tab/Vim Nav  •  Esc Cancel"
              if (root.isEditMode) return "󰌑 Enter Save Changes  •  Tab/Vim Nav  •  Esc Cancel"
              if (root.hasDraft) return "󰌑 Enter  •  Tab/Vim Nav  •  Esc Dismiss  •  Ctrl+⌫ Discard"
              return "󰌑 Enter  •  Tab/Vim Nav  •  Esc Cancel"
            }
            color: root.secondaryText
            font.family: Style.font.family
            font.pixelSize: Style.font.caption
            elide: Text.ElideRight

            HoverHandler {
              id: hintHover
            }

            PanelToolTip {
              visible: hintHover.hovered && hintText.truncated
              text: hintText.text
              fontFamily: Style.font.family
            }
          }

          Row {
            id: actionButtons
            anchors.right: parent.right
            anchors.verticalCenter: parent.verticalCenter
            spacing: Style.space(8)

            Button {
              id: cancelBtn
              iconText: "󰅖"
              text: "Cancel"
              fontSize: Style.font.caption
              fontFamily: Style.font.family
              bordered: true
              hasCursor: (root.focusSection === "actions") && (root.actionIndex === 0)
              selected: (root.focusSection === "actions") && (root.actionIndex === 0)
              borderSpec: hasCursor
                ? Border.flat(Color.accent, 2)
                : Border.controlSpec("normal", Color.foreground, Color.accent)
              scale: hasCursor ? 1.05 : 1.0
              Behavior on scale { NumberAnimation { duration: 100; easing.type: Easing.OutCubic } }
              onClicked: root.dismiss()
            }

            Button {
              id: addBtn
              iconText: root.isEditMode ? "󰆓" : "󰐕"
              text: root.isEditMode ? "Save" : "Add"
              fontSize: Style.font.caption
              fontFamily: Style.font.family
              bordered: true
              enabled: root.canSubmit
              opacity: root.canSubmit ? 1.0 : 0.4
              Behavior on opacity { NumberAnimation { duration: 120 } }
              hasCursor: (root.focusSection === "actions") && (root.actionIndex === 1)
              selected: (root.focusSection === "actions") && (root.actionIndex === 1)
              borderSpec: hasCursor
                ? (root.canSubmit ? Border.flat(Color.accent, 2) : Border.flat(Color.muted, 1))
                : Border.controlSpec("normal", Color.foreground, Color.accent)
              scale: (hasCursor && root.canSubmit) ? 1.05 : 1.0
              Behavior on scale { NumberAnimation { duration: 100; easing.type: Easing.OutCubic } }
              onClicked: {
                if (root.canSubmit) {
                  root.submit()
                } else {
                  root.showTitleError = true
                  root.focusSection = "title"
                  taskInput.forceActiveFocus()
                }
              }
            }
          }
        }
      }
    }

    Ui.DatePicker {
      id: datePicker
      anchors.fill: parent
      onDateConfirmed: function(iso) {
        root.selectedDueDate = iso
        root.showDueDateOptions = false
        root.focusSection = "options"
        card.forceActiveFocus()
      }
      onDateCleared: function() {
        root.selectedDueDate = ""
        root.showDueDateOptions = false
        root.focusSection = "options"
        card.forceActiveFocus()
      }
      onCloseRequested: {
        card.forceActiveFocus()
      }
    }

    Ui.ReminderPicker {
      id: reminderPicker
      anchors.fill: parent
      onReminderConfirmed: function(iso) {
        var nextList = root.copyList(root.selectedReminders)
        nextList.push(iso)
        root.selectedReminders = nextList
        root.selectedReminder = nextList[0] || ""
        root.showReminderOptions = true
        root.focusSection = "reminders"
        card.forceActiveFocus()
      }
      onReminderCleared: function() {
        root.selectedReminders = []
        root.selectedReminder = ""
        root.showReminderOptions = false
        root.focusSection = "options"
        card.forceActiveFocus()
      }
      onCloseRequested: {
        card.forceActiveFocus()
      }
    }

    Ui.ProfileIconPicker {
      id: profileIconPicker
      anchors.fill: parent
      bar: root.bar
      store: root.store
      onIconSelected: function(prof, glyph) {
        root.updateProfileIcon(prof, glyph)
        card.forceActiveFocus()
      }
      onIconReset: function(prof) {
        root.updateProfileIcon(prof, "")
        card.forceActiveFocus()
      }
      onCloseRequested: {
        card.forceActiveFocus()
      }
    }
  }
}
