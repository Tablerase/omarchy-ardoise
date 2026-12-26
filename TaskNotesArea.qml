// =============================================================================
// TaskNotesArea.qml
//
// Reusable multi-line auto-expanding notes & description editor with scrollbar,
// Shift+Enter line breaks, Enter to commit, Escape to blur, and blur autosave.
// Shared across PanelContent task rows and the QuickAdd modal.
// =============================================================================

import QtQuick
import QtQuick.Controls
import qs.Commons
import qs.Ui

ScrollView {
  id: root

  property string text: ""
  property string placeholderText: "Notes / description (Shift+Enter for newline)..."
  property var bar: null
  property color foreground: bar ? bar.foreground : Color.foreground
  property color accentColor: Color.accent
  property int minHeight: Style.space(56)
  property int maxHeight: Style.space(130)
  property bool isNavFocused: false
  property bool interceptClearShortcut: false

  readonly property bool editorActiveFocus: textArea.activeFocus
  readonly property alias textArea: textArea

  signal saved(string newText)
  signal submitted()
  signal escapePressed()
  signal tabPressed(int direction)
  signal clearShortcutPressed()

  function forceActiveFocus() {
    textArea.forceActiveFocus()
  }

  function focusEditor() {
    textArea.forceActiveFocus()
  }

  function releaseFocus() {
    textArea.focus = false
    root.focus = false
  }

  function save() {
    if (root.text !== textArea.text) {
      root.text = textArea.text
      root.saved(textArea.text)
    }
  }

  function handleTextAreaKeyPress(event) {
    if (root.interceptClearShortcut
        && (event.key === Qt.Key_Backspace || event.key === Qt.Key_Delete)
        && (event.modifiers & Qt.ControlModifier)
        && !(event.modifiers & (Qt.AltModifier | Qt.MetaModifier))) {
      event.accepted = true
      root.clearShortcutPressed()
      return true
    }
    return false
  }

  onTextChanged: {
    if (textArea.text !== root.text) {
      textArea.text = root.text
    }
  }

  implicitHeight: Math.min(maxHeight, Math.max(minHeight, textArea.implicitHeight))
  clip: true

  background: BorderSurface {
    color: textArea.activeFocus
      ? Util.alpha(root.accentColor, 0.08)
      : Style.controlFill(false, textArea.hovered, root.foreground, root.accentColor)
    borderSpec: textArea.activeFocus
      ? Border.flat(root.accentColor, 2)
      : (root.isNavFocused
          ? Border.flat(root.accentColor, 1)
          : (textArea.hovered ? Border.controlSpec("hover-cursor", root.foreground, root.accentColor)
                              : Border.controlSpec("normal", root.foreground, root.accentColor)))
    radius: Style.cornerRadius
  }

  ScrollBar.vertical: ScrollBar {
    id: scrollBar
    policy: textArea.implicitHeight > root.height ? ScrollBar.AsNeeded : ScrollBar.AlwaysOff
    interactive: true
    padding: 0
    implicitWidth: Style.space(3)

    contentItem: Rectangle {
      implicitWidth: Style.space(3)
      radius: Style.space(1.5)
      color: scrollBar.pressed ? root.accentColor : (scrollBar.hovered ? root.accentColor : Color.muted)
      opacity: scrollBar.active ? 0.9 : 0.4
    }

    background: Rectangle {
      implicitWidth: Style.space(3)
      radius: Style.space(1.5)
      color: Color.menu.selectedBackground
      opacity: 0.25
    }
  }

  TextArea {
    id: textArea
    width: root.availableWidth
    text: root.text
    placeholderText: root.placeholderText
    wrapMode: TextEdit.Wrap
    font.family: root.bar ? root.bar.fontFamily : Style.font.family
    font.pixelSize: Style.font.caption
    color: root.foreground
    selectionColor: Style.selectionFillFor(root.foreground, root.accentColor)
    selectedTextColor: root.foreground
    placeholderTextColor: Qt.darker(root.foreground, 1.6)
    leftPadding: Style.space(8)
    rightPadding: Style.space(8)
    topPadding: Style.space(6)
    bottomPadding: Style.space(6)
    background: null

    function insertLineBreak() {
      if (selectedText && selectedText.length > 0) {
        var s = selectionStart
        var e = selectionEnd
        remove(s, e)
        insert(s, "\n")
      } else {
        insert(cursorPosition, "\n")
      }
    }

    Keys.priority: Keys.BeforeItem

    Keys.onPressed: function(event) {
      root.handleTextAreaKeyPress(event)
    }

    Keys.onReturnPressed: function(event) {
      if (event.modifiers & Qt.ShiftModifier) {
        insertLineBreak()
        event.accepted = true
      } else {
        event.accepted = true
        root.releaseFocus()
        root.submitted()
        root.save()
      }
    }

    Keys.onEnterPressed: function(event) {
      if (event.modifiers & Qt.ShiftModifier) {
        insertLineBreak()
        event.accepted = true
      } else {
        event.accepted = true
        root.releaseFocus()
        root.submitted()
        root.save()
      }
    }

    Keys.onEscapePressed: function(event) {
      event.accepted = true
      root.save()
      root.releaseFocus()
      root.escapePressed()
    }

    Keys.onTabPressed: function(event) {
      event.accepted = true
      root.releaseFocus()
      root.tabPressed(1)
      root.save()
    }

    Keys.onBacktabPressed: function(event) {
      event.accepted = true
      root.releaseFocus()
      root.tabPressed(-1)
      root.save()
    }

    onActiveFocusChanged: {
      if (!activeFocus) {
        root.save()
      }
    }

    onEditingFinished: {
      root.save()
    }

    Component.onDestruction: {
      root.save()
    }
  }
}
