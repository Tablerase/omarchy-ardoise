import QtQuick
import qs.Commons
import qs.Ui

// Single-line (or expandable multi-line) title label with:
//   - Crisp `...` elision at rest
//   - Keyboard-focus marquee: dwell -> constant-speed pan left -> end pause ->
//     brisk OutCubic return -> rest -> gentle loop while focused
//   - Subtle opaque-composited left/right edge fades while panning
//   - Optional lazy-loaded PanelToolTip on mouse hover when truncated
//   - Full respect for Style.reduceMotion and LayoutMirroring (RTL)
//
// Exposes Text-compatible properties (text, color, font, wrapMode, elide,
// verticalAlignment, lineCount, truncated, contentWidth) so callers and
// measured-geometry tests can treat it as a drop-in title label.
Item {
  id: root

  // Text-compatible API
  property string text: ""
  property color color: Color.foreground
  property alias font: displayText.font
  property int wrapMode: Text.NoWrap
  property int elide: Text.ElideRight
  property int verticalAlignment: Text.AlignVCenter
  property int horizontalAlignment: Text.AlignLeft
  property int textFormat: Text.PlainText

  // Keyboard-focus marquee controls (disabled when mouse is hovering or reduceMotion is set)
  property bool marqueeActive: false
  property int dwellDelay: 650
  property real pixelsPerSecond: 52
  property real endPadding: Style.space(10)
  property int endPauseMs: 1300
  property int startPauseMs: 1400
  property int resetDurationMs: 180
  property bool suppressTransitions: false

  // Opaque composite color matching the focused row background; transparent disables edge fades.
  property color fadeColor: "transparent"

  // Optional built-in mouse hover tooltip (used in modals; PanelContent provides its own).
  property bool tooltipEnabled: false
  property string tooltipText: ""
  property string tooltipFontFamily: displayText.font.family

  // Geometry & observable state
  readonly property int lineCount: displayText.lineCount
  readonly property real measuredTextWidth: Math.ceil(Math.max(textMetrics.advanceWidth, textMetrics.boundingRect.width))
  readonly property real overflowPx: (root.wrapMode === Text.NoWrap && root.width > 0)
    ? Math.max(0, root.measuredTextWidth - root.width)
    : 0
  readonly property real scrollDistance: root.overflowPx > 0 ? (root.overflowPx + root.endPadding) : 0
  readonly property bool truncated: (root.wrapMode === Text.NoWrap && root._panning)
    ? (root._activeScrollDistance > 0)
    : displayText.truncated
  readonly property real contentWidth: displayText.contentWidth
  readonly property bool isScrolling: root._panning
  readonly property bool isMouseHovered: root.tooltipEnabled && internalHover.hovered

  readonly property bool canMarquee: root.visible
    && root.marqueeActive
    && root.wrapMode === Text.NoWrap
    && root.width > 0
    && root.overflowPx > 1
    && (root._panning ? (root._activeScrollDistance > 0) : displayText.truncated)
    && !Style.reduceMotion
    && !root.isMouseHovered

  readonly property real _effectiveSpeed: {
    var base = Math.max(20, Style.spaceReal(root.pixelsPerSecond))
    // Gently accelerate only on very large overflows (>350px) so reading stays brisk.
    if (root._activeScrollDistance > Style.spaceReal(350)) {
      return base * 1.25
    }
    return base
  }
  readonly property int _panDurationMs: Math.max(450, Math.round((root._activeScrollDistance / root._effectiveSpeed) * 1000))
  readonly property int _returnDurationMs: Math.min(420, Math.max(240, Math.round(root._activeScrollDistance * 1.1)))

  // Internal animation state
  property bool _panning: false
  property real _activeScrollDistance: 0
  property real scrollOffset: 0

  clip: root.wrapMode === Text.NoWrap
  implicitWidth: displayText.implicitWidth
  implicitHeight: displayText.implicitHeight

  function _resetImmediate() {
    dwellTimer.stop()
    marqueeAnim.stop()
    resetAnim.stop()
    root.scrollOffset = 0
    root._activeScrollDistance = 0
    root._panning = false
  }

  function _syncMarqueeState() {
    if (root.canMarquee) {
      if (!root._panning && !dwellTimer.running) {
        resetAnim.stop()
        if (root.scrollOffset > 0.5) {
          root.scrollOffset = 0
        }
        dwellTimer.restart()
      }
      return
    }

    dwellTimer.stop()
    marqueeAnim.stop()

    if (!root._panning && root.scrollOffset <= 0.5) {
      resetAnim.stop()
      root.scrollOffset = 0
      root._activeScrollDistance = 0
      return
    }

    if (root.suppressTransitions || Style.reduceMotion || !root.visible || root.wrapMode !== Text.NoWrap || root.scrollOffset <= 0.5) {
      root._resetImmediate()
    } else {
      resetAnim.restart()
    }
  }

  onCanMarqueeChanged: root._syncMarqueeState()
  onTextChanged: {
    root._resetImmediate()
    root._syncMarqueeState()
  }
  onWrapModeChanged: {
    if (root.wrapMode !== Text.NoWrap) {
      root._resetImmediate()
    } else {
      root._syncMarqueeState()
    }
  }
  onWidthChanged: {
    if (root._panning) {
      root._resetImmediate()
      root._syncMarqueeState()
    } else if (root.canMarquee && !dwellTimer.running) {
      root._syncMarqueeState()
    }
  }
  onVisibleChanged: {
    if (!root.visible) {
      root._resetImmediate()
    } else {
      root._syncMarqueeState()
    }
  }

  TextMetrics {
    id: textMetrics
    font: displayText.font
    text: root.text
  }

  Timer {
    id: dwellTimer
    interval: Math.max(0, root.dwellDelay)
    repeat: false
    onTriggered: {
      if (!root.canMarquee) return
      var dist = root.scrollDistance
      if (dist <= 0) return
      root._activeScrollDistance = dist
      root._panning = true
      marqueeAnim.restart()
    }
  }

  SequentialAnimation {
    id: marqueeAnim
    loops: Animation.Infinite

    NumberAnimation {
      target: root
      property: "scrollOffset"
      from: 0
      to: root._activeScrollDistance
      duration: Style.duration(root._panDurationMs)
      easing.type: Easing.Linear
    }
    PauseAnimation {
      duration: Style.duration(root.endPauseMs)
    }
    NumberAnimation {
      target: root
      property: "scrollOffset"
      to: 0
      duration: Style.duration(root._returnDurationMs)
      easing.type: Easing.OutCubic
    }
    PauseAnimation {
      duration: Style.duration(root.startPauseMs)
    }
  }

  NumberAnimation {
    id: resetAnim
    target: root
    property: "scrollOffset"
    to: 0
    duration: Style.duration(root.resetDurationMs)
    easing.type: Easing.OutCubic
    onStopped: {
      if (!marqueeAnim.running && root.scrollOffset <= 0.5) {
        root.scrollOffset = 0
        root._activeScrollDistance = 0
        root._panning = false
      }
    }
  }

  Text {
    id: displayText
    x: (root.wrapMode === Text.NoWrap && root._panning)
      ? (LayoutMirroring.enabled ? (root.width - width + root.scrollOffset) : -root.scrollOffset)
      : 0
    y: 0
    width: (root.wrapMode === Text.NoWrap && root._panning)
      ? Math.max(root.width, root.measuredTextWidth + Style.space(2))
      : root.width
    height: root.height
    text: root.text
    textFormat: root.textFormat
    color: root.color
    wrapMode: root.wrapMode
    elide: (root.wrapMode === Text.NoWrap && root._panning) ? Text.ElideNone : root.elide
    verticalAlignment: root.verticalAlignment
    horizontalAlignment: root.horizontalAlignment
  }

  // Left edge fade while scrolling (dissolves text exiting on the leading edge)
  Rectangle {
    id: leftFade
    anchors.left: parent.left
    anchors.top: parent.top
    anchors.bottom: parent.bottom
    width: Math.min(Style.space(14), Math.max(0, root.width * 0.15))
    visible: root.wrapMode === Text.NoWrap && root.fadeColor.a > 0.01 && opacity > 0.01
    opacity: root._panning && (LayoutMirroring.enabled
      ? (root.scrollOffset < root._activeScrollDistance - 1)
      : (root.scrollOffset > 1)) ? 1.0 : 0.0
    z: 2
    enabled: false

    Behavior on opacity {
      enabled: !root.suppressTransitions
      NumberAnimation { duration: Style.duration(120) }
    }

    gradient: Gradient {
      orientation: Gradient.Horizontal
      GradientStop { position: 0.0; color: root.fadeColor }
      GradientStop { position: 1.0; color: Qt.rgba(root.fadeColor.r, root.fadeColor.g, root.fadeColor.b, 0) }
    }
  }

  // Right edge fade while scrolling (dissolves incoming text until end clears)
  Rectangle {
    id: rightFade
    anchors.right: parent.right
    anchors.top: parent.top
    anchors.bottom: parent.bottom
    width: Math.min(Style.space(16), Math.max(0, root.width * 0.18))
    visible: root.wrapMode === Text.NoWrap && root.fadeColor.a > 0.01 && opacity > 0.01
    opacity: root._panning && (LayoutMirroring.enabled
      ? (root.scrollOffset > 1)
      : (root.scrollOffset < root._activeScrollDistance - 1)) ? 1.0 : 0.0
    z: 2
    enabled: false

    Behavior on opacity {
      enabled: !root.suppressTransitions
      NumberAnimation { duration: Style.duration(120) }
    }

    gradient: Gradient {
      orientation: Gradient.Horizontal
      GradientStop { position: 0.0; color: Qt.rgba(root.fadeColor.r, root.fadeColor.g, root.fadeColor.b, 0) }
      GradientStop { position: 1.0; color: root.fadeColor }
    }
  }

  // Passive mouse hover tracker for optional built-in tooltip (never steals clicks).
  HoverHandler {
    id: internalHover
    enabled: root.tooltipEnabled
  }

  readonly property bool _wantsTooltip: root.tooltipEnabled
    && internalHover.hovered
    && root.truncated
    && root.wrapMode === Text.NoWrap

  Loader {
    id: tooltipLoader
    anchors.fill: parent
    active: root._wantsTooltip
    sourceComponent: Component {
      PanelToolTip {
        parent: root
        visible: false
        text: root.tooltipText.length > 0 ? root.tooltipText : root.text
        fontFamily: root.tooltipFontFamily
        Component.onCompleted: {
          visible = Qt.binding(function() { return root._wantsTooltip })
        }
      }
    }
  }
}
