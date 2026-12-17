import QtQuick
import QtQuick.Controls
import qs.Commons
import qs.Ui
import "../TodoStore.js" as TodoStore

Item {
  id: root

  property var presets: []
  property var reminders: []
  property string selectedValue: ""
  property bool hasReminder: false
  property int focusedIndex: -1
  property bool isNavFocused: false
  property var bar: null
  property color barForeground: root.bar ? root.bar.foreground : Color.foreground
  property color accentColor: Color.accent
  property color urgentColor: root.bar ? root.bar.urgent : Color.urgent
  property color fadeColor: Color.menu.background
  readonly property color secondaryText: TodoStore.getReadableSecondary(Color.popups.background, Color.muted, root.barForeground)

  property bool showCustomPill: true
  property string iconText: "󰥔"
  property var formatSelected: null
  readonly property int activeRemindersCount: (root.reminders && typeof root.reminders === "object" && typeof root.reminders.length === "number") ? root.reminders.length : 0
  readonly property int effectiveActiveCount: root.activeRemindersCount > 0
    ? root.activeRemindersCount
    : (root.isCustomSelected ? 1 : 0)
  readonly property bool isCustomSelected: {
    if (!root.hasReminder || root.activeRemindersCount > 0) return false
    if (root.presets && typeof root.presets.length === "number") {
      for (var i = 0; i < root.presets.length; i++) {
        if (root.presets[i] && root.presets[i].value === root.selectedValue) return false
      }
    }
    return true
  }

  signal reminderSelected(string value, int index, int presetIndex)
  signal customSelected(int index)
  signal clearSelected(int index)
  signal removeReminderRequested(var reminderIdOrIndex, int visualIndex)
  signal reminderClicked(var item, int visualIndex)

  implicitHeight: Style.space(26)
  implicitWidth: reminderRow.implicitWidth

  function getItemAtVisualIndex(idx) {
    if (root.activeRemindersCount > 0) {
      if (idx >= 0 && idx < root.activeRemindersCount && activeRemindersRepeater) {
        return activeRemindersRepeater.itemAt(idx)
      }
      var pIdxMulti = idx - root.activeRemindersCount
      if (presetRepeater && pIdxMulti >= 0 && pIdxMulti < presetRepeater.count) {
        return presetRepeater.itemAt(pIdxMulti)
      }
      var customIdxMulti = root.showCustomPill ? (root.activeRemindersCount + root.presets.length) : -1
      if (idx === customIdxMulti && customBtnTrailing && customBtnTrailing.visible) {
        return customBtnTrailing
      }
      var clearIdxMulti = root.activeRemindersCount + root.presets.length + (root.showCustomPill ? 1 : 0)
      if (idx === clearIdxMulti && clearBtn && clearBtn.visible) {
        return clearBtn
      }
      return null
    }

    if (root.isCustomSelected) {
      if (idx === 0) return (customBtn && customBtn.visible) ? customBtn : null
      var pIdx = idx - 1
      if (presetRepeater && pIdx >= 0 && pIdx < presetRepeater.count) {
        return presetRepeater.itemAt(pIdx)
      }
      var clearIdxCustom = root.presets.length + 1
      if (idx === clearIdxCustom && clearBtn && clearBtn.visible) {
        return clearBtn
      }
    } else {
      if (presetRepeater && idx >= 0 && idx < presetRepeater.count) {
        return presetRepeater.itemAt(idx)
      }
      var customIdx = root.showCustomPill ? root.presets.length : -1
      if (idx === customIdx && customBtnTrailing && customBtnTrailing.visible) {
        return customBtnTrailing
      }
      var clearIdxStandard = root.showCustomPill ? (root.presets.length + 1) : root.presets.length
      if (idx === clearIdxStandard && clearBtn && clearBtn.visible) {
        return clearBtn
      }
    }
    return null
  }

  function ensureVisible(idx) {
    var item = getItemAtVisualIndex(idx)
    if (!item) return

    var itemLeft = item.x
    var itemRight = item.x + item.width
    if (itemLeft - Style.space(6) < reminderFlickable.contentX) {
      reminderFlickable.contentX = Math.max(0, itemLeft - Style.space(6))
    } else if (itemRight + Style.space(6) > reminderFlickable.contentX + reminderFlickable.width) {
      var maxContentX = Math.max(0, reminderFlickable.contentWidth - reminderFlickable.width)
      reminderFlickable.contentX = Math.min(maxContentX, itemRight + Style.space(6) - reminderFlickable.width)
    }
  }

  onFocusedIndexChanged: {
    if (focusedIndex >= 0) {
      ensureVisible(focusedIndex)
    }
  }

  onIsNavFocusedChanged: {
    if (isNavFocused && focusedIndex >= 0) {
      ensureVisible(focusedIndex)
    }
  }

  Flickable {
    id: reminderFlickable
    anchors.fill: parent
    anchors.bottomMargin: Style.space(4)
    contentWidth: reminderRow.implicitWidth
    contentHeight: height
    clip: true
    boundsBehavior: Flickable.StopAtBounds

    Behavior on contentX {
      NumberAnimation { duration: 120; easing.type: Easing.OutCubic }
    }

    ScrollBar.horizontal: ScrollBar {
      id: hScrollBar
      policy: reminderFlickable.contentWidth > reminderFlickable.width ? ScrollBar.AsNeeded : ScrollBar.AlwaysOff
      implicitHeight: Style.space(3)
      contentItem: Rectangle {
        radius: height / 2
        color: Util.alpha(Color.foreground, hScrollBar.pressed ? 0.5 : (hScrollBar.hovered ? 0.35 : 0.2))
        Behavior on color { ColorAnimation { duration: 100 } }
      }
      background: Item {}
    }

    Row {
      id: reminderRow
      leftPadding: Style.space(6)
      rightPadding: Style.space(6)
      spacing: Style.space(4)
      anchors.verticalCenter: parent.verticalCenter

      // Custom reminder pill (displayed FIRST when selected in single mode so info is immediately visible)
      Rectangle {
        id: customBtn
        visible: root.showCustomPill && root.isCustomSelected && (root.activeRemindersCount === 0)
        readonly property bool isCustomNavFocused: root.isNavFocused && (root.focusedIndex === 0)
        implicitWidth: customText.implicitWidth + Style.space(12)
        implicitHeight: Style.space(20)
        radius: implicitHeight / 2
        color: root.accentColor
        border.color: isCustomNavFocused ? root.accentColor : Color.menu.border
        border.width: isCustomNavFocused ? 1.5 : 1
        scale: isCustomNavFocused ? 1.05 : 1.0
        Behavior on scale { NumberAnimation { duration: 80 } }

        Text {
          id: customText
          anchors.centerIn: parent
          text: {
            if (!root.selectedValue) return root.iconText + " Custom..."
            if (typeof root.formatSelected === "function") {
              return root.iconText + " " + root.formatSelected(root.selectedValue)
            }
            return root.iconText + " " + ((typeof TodoStore !== "undefined" && typeof TodoStore.formatReminder === "function") ? TodoStore.formatReminder(root.selectedValue) : "Custom")
          }
          color: "white"
          font.family: root.bar ? root.bar.fontFamily : Style.font.family
          font.pixelSize: Style.font.caption
          font.bold: true
        }

        MouseArea {
          anchors.fill: parent
          hoverEnabled: true
          cursorShape: Qt.PointingHandCursor
          onClicked: root.customSelected(0)
        }
      }

      // Active reminders list (when root.reminders is provided)
      Repeater {
        id: activeRemindersRepeater
        model: root.reminders || []

        Rectangle {
          id: activeRemPill
          required property var modelData
          required property int index
          readonly property int visualIndex: index
          readonly property bool isBtnNavFocused: root.isNavFocused && (root.focusedIndex === visualIndex)
          implicitWidth: remRowInner.implicitWidth + Style.space(12)
          implicitHeight: Style.space(20)
          radius: implicitHeight / 2
          color: isBtnNavFocused ? root.accentColor : Util.alpha(root.accentColor, 0.22)
          border.color: root.accentColor
          border.width: isBtnNavFocused ? 1.5 : 1
          scale: isBtnNavFocused ? 1.05 : 1.0
          Behavior on scale { NumberAnimation { duration: 80 } }

          Row {
            id: remRowInner
            anchors.centerIn: parent
            spacing: Style.space(4)

            Text {
              anchors.verticalCenter: parent.verticalCenter
              text: "󰥔 " + ((typeof TodoStore !== "undefined" && typeof TodoStore.formatReminder === "function")
                ? TodoStore.formatReminder(activeRemPill.modelData.time || activeRemPill.modelData)
                : "Reminder")
              color: activeRemPill.isBtnNavFocused ? "white" : (root.barForeground || Color.foreground)
              font.family: root.bar ? root.bar.fontFamily : Style.font.family
              font.pixelSize: Style.font.caption
              font.bold: true
            }

            Rectangle {
              id: remRemoveBtn
              anchors.verticalCenter: parent.verticalCenter
              width: Style.space(14)
              height: Style.space(14)
              radius: height / 2
              color: remRemoveHover.hovered ? Util.alpha(root.urgentColor, 0.3) : "transparent"

              Text {
                anchors.centerIn: parent
                text: "󰅖"
                color: remRemoveHover.hovered ? root.urgentColor : (activeRemPill.isBtnNavFocused ? "white" : root.secondaryText)
                font.family: root.bar ? root.bar.fontFamily : Style.font.family
                font.pixelSize: Style.space(8.5)
              }

              HoverHandler {
                id: remRemoveHover
              }

              MouseArea {
                anchors.fill: parent
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onClicked: {
                  var rId = (activeRemPill.modelData && activeRemPill.modelData.id) ? activeRemPill.modelData.id : activeRemPill.index
                  root.removeReminderRequested(rId, activeRemPill.index)
                }
              }
            }
          }

          MouseArea {
            anchors.fill: parent
            anchors.rightMargin: Style.space(18)
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: root.reminderClicked(activeRemPill.modelData, activeRemPill.index)
          }
        }
      }

      Repeater {
        id: presetRepeater
        model: root.presets

        Rectangle {
          id: presetBtn
          required property var modelData
          required property int index
          readonly property int visualIndex: root.effectiveActiveCount + index
          readonly property bool isSelected: (root.activeRemindersCount === 0) && root.hasReminder && (root.selectedValue === modelData.value)
          readonly property bool isBtnNavFocused: root.isNavFocused && (root.focusedIndex === visualIndex)

          implicitWidth: presetText.implicitWidth + Style.space(12)
          implicitHeight: Style.space(20)
          radius: implicitHeight / 2
          color: isSelected ? root.accentColor : (isBtnNavFocused ? Util.alpha(root.accentColor, 0.25) : Color.menu.background)
          border.color: isBtnNavFocused ? root.accentColor : (isSelected ? root.accentColor : Color.menu.border)
          border.width: isBtnNavFocused ? 1.5 : 1
          scale: isBtnNavFocused ? 1.05 : 1.0
          Behavior on scale { NumberAnimation { duration: 80 } }

          Text {
            id: presetText
            anchors.centerIn: parent
            text: presetBtn.modelData.label
            color: presetBtn.isSelected ? "white" : (presetBtn.isBtnNavFocused ? root.accentColor : root.barForeground)
            font.family: root.bar ? root.bar.fontFamily : Style.font.family
            font.pixelSize: Style.font.caption
            font.bold: presetBtn.isSelected || presetBtn.isBtnNavFocused
          }

          MouseArea {
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: {
              var freshVal = (typeof TodoStore !== "undefined" && typeof TodoStore.computePresetReminder === "function")
                ? TodoStore.computePresetReminder(presetBtn.index)
                : presetBtn.modelData.value
              root.reminderSelected(freshVal, presetBtn.visualIndex, presetBtn.index)
            }
          }
        }
      }

      // Custom reminder pill (displayed AFTER presets when not selected)
      Rectangle {
        id: customBtnTrailing
        visible: root.showCustomPill && (root.activeRemindersCount > 0 ? true : !root.isCustomSelected)
        readonly property int visualIndex: root.effectiveActiveCount + (root.presets ? root.presets.length : 0)
        readonly property bool isCustomNavFocused: root.isNavFocused && (root.focusedIndex === visualIndex)
        implicitWidth: customTextTrailing.implicitWidth + Style.space(12)
        implicitHeight: Style.space(20)
        radius: implicitHeight / 2
        color: isCustomNavFocused ? Util.alpha(root.accentColor, 0.25) : Color.menu.background
        border.color: isCustomNavFocused ? root.accentColor : Color.menu.border
        border.width: isCustomNavFocused ? 1.5 : 1
        scale: isCustomNavFocused ? 1.05 : 1.0
        Behavior on scale { NumberAnimation { duration: 80 } }

        Text {
          id: customTextTrailing
          anchors.centerIn: parent
          text: root.iconText + " Custom..."
          color: customBtnTrailing.isCustomNavFocused ? root.accentColor : root.barForeground
          font.family: root.bar ? root.bar.fontFamily : Style.font.family
          font.pixelSize: Style.font.caption
          font.bold: customBtnTrailing.isCustomNavFocused
        }

        MouseArea {
          anchors.fill: parent
          hoverEnabled: true
          cursorShape: Qt.PointingHandCursor
          onClicked: root.customSelected(customBtnTrailing.visualIndex)
        }
      }

      // Clear reminder pill
      Rectangle {
        id: clearBtn
        visible: root.effectiveActiveCount > 0 || root.hasReminder
        readonly property int clearIndex: root.effectiveActiveCount + (root.presets ? root.presets.length : 0) + (root.showCustomPill ? 1 : 0)
        readonly property bool isClearNavFocused: root.isNavFocused && (root.focusedIndex === clearIndex)
        implicitWidth: clearText.implicitWidth + Style.space(10)
        implicitHeight: Style.space(20)
        radius: implicitHeight / 2
        color: isClearNavFocused ? Util.alpha(root.urgentColor, 0.2) : "transparent"
        border.color: isClearNavFocused ? root.urgentColor : Color.menu.border
        border.width: isClearNavFocused ? 1.5 : 1
        scale: isClearNavFocused ? 1.05 : 1.0
        Behavior on scale { NumberAnimation { duration: 80 } }

        Text {
          id: clearText
          anchors.centerIn: parent
          text: (root.activeRemindersCount > 1) ? "󰅖 Clear All" : "󰅖 Clear"
          color: clearBtn.isClearNavFocused ? root.urgentColor : root.secondaryText
          font.family: root.bar ? root.bar.fontFamily : Style.font.family
          font.pixelSize: Style.font.caption
        }

        MouseArea {
          anchors.fill: parent
          hoverEnabled: true
          cursorShape: Qt.PointingHandCursor
          onClicked: root.clearSelected(clearBtn.clearIndex)
        }
      }
    }
  }

  // Soft blur/fade edge on the left
  Rectangle {
    id: leftFadeEdge
    z: 1
    anchors.left: parent.left
    anchors.top: parent.top
    anchors.bottom: parent.bottom
    width: Style.space(24)
    enabled: false
    visible: opacity > 0
    opacity: (reminderFlickable.contentWidth > reminderFlickable.width && reminderFlickable.contentX > 2) ? 1.0 : 0.0

    Behavior on opacity {
      NumberAnimation { duration: 150 }
    }

    gradient: Gradient {
      orientation: Gradient.Horizontal
      GradientStop { position: 0.0; color: root.fadeColor }
      GradientStop { position: 1.0; color: Qt.rgba(root.fadeColor.r, root.fadeColor.g, root.fadeColor.b, 0) }
    }
  }

  // Soft blur/fade edge on the right
  Rectangle {
    id: rightFadeEdge
    z: 1
    anchors.right: parent.right
    anchors.top: parent.top
    anchors.bottom: parent.bottom
    width: Style.space(32)
    enabled: false
    visible: opacity > 0
    opacity: (reminderFlickable.contentWidth > reminderFlickable.width && reminderFlickable.contentX < (reminderFlickable.contentWidth - reminderFlickable.width - 2)) ? 1.0 : 0.0

    Behavior on opacity {
      NumberAnimation { duration: 150 }
    }

    gradient: Gradient {
      orientation: Gradient.Horizontal
      GradientStop { position: 0.0; color: Qt.rgba(root.fadeColor.r, root.fadeColor.g, root.fadeColor.b, 0) }
      GradientStop { position: 1.0; color: root.fadeColor }
    }
  }
}
