#!/usr/bin/env bash
# =============================================================================
# detect-context.sh
#
# Detects the user's active/focused codebase context across:
# Priority 0: Default Editor in Omarchy (~/.local/state/omarchy/defaults/editor)
# Priority 1: VS Code / VSCodium / Cursor (prioritized for GUI IDE users)
# Priority 2: Zed Editor (~/.local/share/zed/db/*/db.sqlite)
# Priority 3: Herdr (hedr) workspace manager (socket API: focused pane + foreground proc)
# Priority 4: Tmux (active pane path)
# Priority 5: Neovim (instance with latest interaction on its controlling TTY)
# Priority 6: Hyprland active terminal foreground child process
# Priority 7: Fallback to most recent editor workspace (VS Code or Zed)
# =============================================================================

dir=""

urldecode() {
  local url="${1#file://}"
  printf "%b" "${url//%/\\x}"
}

is_shell_overlay_class() {
  local cls="${1:-}"
  [[ "$cls" =~ ^(org\.quickshell|quickshell|omarchy-shell|omarchy|walker)$ ]]
}

is_valid_workspace_dir() {
  local d="${1:-}"
  [ -n "$d" ] && [ -d "$d" ] && [ "$d" != "$HOME" ] && [ "$d" != "/" ]
}

is_in_git_repo() {
  local d="${1:-}"
  [ -n "$d" ] && [ -d "$d" ] && git -C "$d" rev-parse --show-toplevel >/dev/null 2>&1
}

is_editor_name() {
  case "${1:-}" in
    nvim|vim|vi|hx|helix|nano|micro|kak|emacs|emacsclient) return 0 ;;
    *) return 1 ;;
  esac
}

# Given base_cwd and argv entries (starting after argv[0]), resolve the first
# non-flag filesystem path argument to an existing directory (dirname if file).
resolve_editor_arg_dir() {
  local base_cwd="${1:-}"
  shift
  local skip_next=false
  local after_double_dash=false
  local arg
  for arg in "$@"; do
    if [ "$skip_next" = true ]; then
      skip_next=false
      continue
    fi
    if [ "$after_double_dash" = false ]; then
      case "$arg" in
        --)
          after_double_dash=true
          continue
          ;;
        -u|-i|-c|--cmd|-S|-s|-w|-W|--listen|--server|--remote|--remote-silent|--remote-wait|--remote-wait-silent|--remote-tab|--remote-tab-silent|--remote-send|--remote-expr|-l|--startuptime|-t|--log)
          skip_next=true
          continue
          ;;
        -*|+*)
          continue
          ;;
      esac
    fi
    [ -n "$arg" ] || continue
    # Skip URI schemes (e.g. oil://, fugitive://, term://, http://)
    case "$arg" in
      *://*) continue ;;
    esac

    local candidate="$arg"
    if [[ "$candidate" == "~" ]]; then
      candidate="$HOME"
    elif [[ "$candidate" == "~/"* ]]; then
      candidate="$HOME/${candidate#\~/}"
    elif [[ "$candidate" != /* ]] && [ -n "$base_cwd" ]; then
      candidate="$base_cwd/$candidate"
    fi

    local target_dir=""
    if [ -d "$candidate" ]; then
      target_dir=$(cd -- "$candidate" 2>/dev/null && pwd -P)
    elif [ -e "$candidate" ]; then
      target_dir=$(cd -- "$(dirname -- "$candidate")" 2>/dev/null && pwd -P)
    else
      local parent_dir
      parent_dir=$(dirname -- "$candidate")
      if [ -d "$parent_dir" ]; then
        target_dir=$(cd -- "$parent_dir" 2>/dev/null && pwd -P)
      fi
    fi

    if is_valid_workspace_dir "$target_dir"; then
      echo "$target_dir"
      return 0
    fi
  done
  return 1
}

# Resolve live CWD for a process PID (preferring nvim --embed child when applicable),
# optionally upgrading via editor CLI path args when cwd is $HOME/empty or outside git.
resolve_proc_workspace_dir() {
  local pid="${1:-}"
  local pname="${2:-}"
  local fallback_cwd="${3:-}"
  local resolved=""

  if [ -n "$pid" ]; then
    local live_cwd=""
    if [ "$pname" = "nvim" ]; then
      local embed_pid
      embed_pid=$(pgrep -P "$pid" -x nvim 2>/dev/null | head -n1)
      if [ -n "$embed_pid" ]; then
        live_cwd=$(readlink "/proc/$embed_pid/cwd" 2>/dev/null || true)
      fi
    fi
    if [ -z "$live_cwd" ]; then
      live_cwd=$(readlink "/proc/$pid/cwd" 2>/dev/null || true)
    fi
    if [ -n "$live_cwd" ] && [ -d "$live_cwd" ]; then
      fallback_cwd="$live_cwd"
    fi
  fi

  if is_valid_workspace_dir "$fallback_cwd"; then
    resolved="$fallback_cwd"
  fi

  if is_editor_name "$pname" && [ -n "$pid" ] && [ -r "/proc/$pid/cmdline" ]; then
    if [ -z "$resolved" ] || ! is_in_git_repo "$resolved"; then
      local proc_args=()
      while IFS= read -r -d '' a; do
        proc_args+=("$a")
      done < "/proc/$pid/cmdline"
      if [ "${#proc_args[@]}" -gt 1 ]; then
        local arg_dir
        arg_dir=$(resolve_editor_arg_dir "$fallback_cwd" "${proc_args[@]:1}" 2>/dev/null || true)
        if is_valid_workspace_dir "$arg_dir"; then
          if [ -z "$resolved" ] || is_in_git_repo "$arg_dir"; then
            resolved="$arg_dir"
          fi
        fi
      fi
    fi
  fi

  if is_valid_workspace_dir "$resolved"; then
    echo "$resolved"
    return 0
  fi
  return 1
}

# Check if a PID has a descendant process matching an exact comm name (bounded BFS)
has_descendant_proc() {
  local root_pid="${1:-}"
  local target_name="${2:-}"
  [ -n "$root_pid" ] || return 1
  local queue=("$root_pid")
  local depth=0
  while [ "${#queue[@]}" -gt 0 ] && [ "$depth" -lt 6 ]; do
    local next_queue=()
    local p
    for p in "${queue[@]}"; do
      local cp
      for cp in $(pgrep -P "$p" 2>/dev/null); do
        local cname
        cname=$(ps -o comm= -p "$cp" 2>/dev/null | tr -d ' ')
        if [ "$cname" = "$target_name" ]; then
          return 0
        fi
        next_queue+=("$cp")
      done
    done
    queue=("${next_queue[@]}")
    depth=$((depth + 1))
  done
  return 1
}

# Detect a named herdr session from a descendant herdr client cmdline (if any)
detect_herdr_session_for_pid() {
  local root_pid="${1:-}"
  [ -n "$root_pid" ] || return 1
  local queue=("$root_pid")
  local depth=0
  while [ "${#queue[@]}" -gt 0 ] && [ "$depth" -lt 4 ]; do
    local next_queue=()
    local p
    for p in "${queue[@]}"; do
      local cp
      for cp in $(pgrep -P "$p" 2>/dev/null); do
        local cname
        cname=$(ps -o comm= -p "$cp" 2>/dev/null | tr -d ' ')
        if [ "$cname" = "herdr" ]; then
          local args=()
          if [ -r "/proc/$cp/cmdline" ]; then
            while IFS= read -r -d '' arg; do
              args+=("$arg")
            done < "/proc/$cp/cmdline"
          fi
          local i=1
          while [ "$i" -lt "${#args[@]}" ]; do
            case "${args[$i]}" in
              --session)
                if [ $((i + 1)) -lt "${#args[@]}" ] && [ -n "${args[$((i + 1))]}" ]; then
                  echo "${args[$((i + 1))]}"
                  return 0
                fi
                ;;
              --session=*)
                local sess="${args[$i]#--session=}"
                if [ -n "$sess" ]; then
                  echo "$sess"
                  return 0
                fi
                ;;
              session)
                if [ $((i + 2)) -lt "${#args[@]}" ] && [ "${args[$((i + 1))]}" = "attach" ] && [ -n "${args[$((i + 2))]}" ]; then
                  echo "${args[$((i + 2))]}"
                  return 0
                fi
                ;;
            esac
            i=$((i + 1))
          done
          return 1
        fi
        next_queue+=("$cp")
      done
    done
    queue=("${next_queue[@]}")
    depth=$((depth + 1))
  done
  return 1
}

# -----------------------------------------------------------------------------
# Hyprland Active Window Inspection
# -----------------------------------------------------------------------------
win_json=$(hyprctl activewindow -j 2>/dev/null)
win_class=$(echo "$win_json" | jq -r '.class // empty' 2>/dev/null | tr '[:upper:]' '[:lower:]')
win_title=$(echo "$win_json" | jq -r '.title // empty' 2>/dev/null)
win_pid=$(echo "$win_json" | jq -r '.pid // empty' 2>/dev/null)
win_tags=$(echo "$win_json" | jq -r '(.tags // []) | join(" ")' 2>/dev/null | tr '[:upper:]' '[:lower:]')

# If active window is a quickshell/omarchy shell overlay or empty, get the top non-shell application
if is_shell_overlay_class "$win_class" || [ -z "$win_class" ]; then
  top_client=$(hyprctl clients -j 2>/dev/null | jq -c 'sort_by(.focusHistoryID)[] | select((.class // "" | test("^(org\\.quickshell|quickshell|omarchy-shell|omarchy|walker)$"; "i")) | not)' 2>/dev/null | head -n1)
  if [ -n "$top_client" ]; then
    win_class=$(echo "$top_client" | jq -r '.class // empty' 2>/dev/null | tr '[:upper:]' '[:lower:]')
    win_title=$(echo "$top_client" | jq -r '.title // empty' 2>/dev/null)
    win_pid=$(echo "$top_client" | jq -r '.pid // empty' 2>/dev/null)
    win_tags=$(echo "$top_client" | jq -r '(.tags // []) | join(" ")' 2>/dev/null | tr '[:upper:]' '[:lower:]')
  fi
fi

is_herdr_win=false
if [[ "$win_class" =~ (^|\.)(herdr|herdr-app)$ ]]; then
  is_herdr_win=true
fi

is_terminal_win=false
if [ "$is_herdr_win" = true ] || \
   [[ "$win_class" =~ (ghostty|kitty|alacritty|foot|wezterm|xterm|st|urxvt|terminator|tilix|konsole|gnome-terminal|xfce4-terminal|rio|zellij) ]] || \
   [[ "$win_class" =~ ^org\.omarchy\.(terminal|bash|agent|agy|amp|claude|codex|copilot|crush|cursor-agent|devin|dsh|freebuff|grok|kilo|kimi|mcode|muse|omp|opencode|ori|pi|qwen|nvim|vim|helix|hx|lazygit)$ ]] || \
   [[ "$win_class" =~ ^tui\. ]] || \
   [[ "$win_tags" =~ (^|[[:space:]])terminal\*?([[:space:]]|$) ]]; then
  is_terminal_win=true
fi

if [ "$is_terminal_win" = true ] && [ "$is_herdr_win" = false ] && [ -n "$win_pid" ]; then
  if has_descendant_proc "$win_pid" "herdr"; then
    is_herdr_win=true
  fi
fi

# -----------------------------------------------------------------------------
# Engine: VS Code / Cursor / VSCodium
# -----------------------------------------------------------------------------
get_vscode_dir() { detect_vscode "$@"; }
detect_vscode() {
  local storages=(
    "$HOME/.config/Code/User/globalStorage/storage.json"
    "$HOME/.config/Cursor/User/globalStorage/storage.json"
    "$HOME/.config/VSCodium/User/globalStorage/storage.json"
    "$HOME/.config/Code - OSS/User/globalStorage/storage.json"
    "$HOME/.var/app/com.visualstudio.code/config/Code/User/globalStorage/storage.json"
    "$HOME/.var/app/com.vscodium.codium/config/VSCodium/User/globalStorage/storage.json"
    "$HOME/snap/code/current/.config/Code/User/globalStorage/storage.json"
  )
  for s in "${storages[@]}"; do
    if [ -f "$s" ]; then
      local raw_folder
      raw_folder=$(jq -r ".windowsState.lastActiveWindow.folder // .windowsState.openedWindows[0].folder // empty" "$s" 2>/dev/null)
      if [ -n "$raw_folder" ]; then
        local dec
        dec=$(urldecode "$raw_folder")
        if [ -d "$dec" ] && [ "$dec" != "$HOME" ]; then
          echo "$dec"
          return 0
        fi
      fi
      local raw_ws
      raw_ws=$(jq -r ".windowsState.lastActiveWindow.workspace.configPath // .windowsState.openedWindows[0].workspace.configPath // empty" "$s" 2>/dev/null)
      if [ -n "$raw_ws" ]; then
        local dec_ws
        dec_ws=$(dirname "$(urldecode "$raw_ws")")
        if [ -d "$dec_ws" ] && [ "$dec_ws" != "$HOME" ]; then
          echo "$dec_ws"
          return 0
        fi
      fi
    fi
  done
  if [[ "$win_class" =~ (code|codium|cursor) ]] && [ -n "$win_pid" ]; then
    local code_proc_cwd
    code_proc_cwd=$(readlink "/proc/$win_pid/cwd" 2>/dev/null)
    if [ -n "$code_proc_cwd" ] && [ -d "$code_proc_cwd" ] && [ "$code_proc_cwd" != "$HOME" ]; then
      echo "$code_proc_cwd"
      return 0
    fi
  fi
  return 1
}

is_vscode_running() {
  pgrep -x code >/dev/null 2>&1 || \
  pgrep -x codium >/dev/null 2>&1 || \
  pgrep -x cursor >/dev/null 2>&1 || \
  pgrep -f "electron.*code" >/dev/null 2>&1 || \
  hyprctl clients -j 2>/dev/null | jq -e '.[] | select(.class | test("(code|codium|cursor)"; "i"))' >/dev/null 2>&1
}

# -----------------------------------------------------------------------------
# Engine: Zed Editor
# -----------------------------------------------------------------------------
detect_zed() {
  local zed_dbs=(
    "$HOME/.local/share/zed/db/0-stable/db.sqlite"
    "$HOME/.local/share/zed/db/0-global/db.sqlite"
    "$HOME/.var/app/dev.zed.Zed/data/zed/db/0-stable/db.sqlite"
  )
  for zdb in "${zed_dbs[@]}"; do
    if [ -f "$zdb" ] && command -v sqlite3 >/dev/null 2>&1; then
      local zpath
      zpath=$(sqlite3 -csv "$zdb" "SELECT paths FROM workspaces WHERE paths IS NOT NULL AND length(paths) > 0 ORDER BY timestamp DESC LIMIT 1;" 2>/dev/null | tr -d '\r' | head -n1)
      if [ -n "$zpath" ] && [ -d "$zpath" ] && [ "$zpath" != "$HOME" ]; then
        echo "$zpath"
        return 0
      fi
    fi
  done
  if [[ "$win_class" =~ (zed|dev\.zed\.zed) ]] && [ -n "$win_pid" ]; then
    local z_cwd
    z_cwd=$(readlink "/proc/$win_pid/cwd" 2>/dev/null)
    if [ -n "$z_cwd" ] && [ -d "$z_cwd" ] && [ "$z_cwd" != "$HOME" ]; then
      echo "$z_cwd"
      return 0
    fi
  fi
  return 1
}

is_zed_running() {
  pgrep -x zed >/dev/null 2>&1 || \
  pgrep -x zed-editor >/dev/null 2>&1 || \
  hyprctl clients -j 2>/dev/null | jq -e '.[] | select(.class | test("(zed|dev\\.zed\\.Zed)"; "i"))' >/dev/null 2>&1
}

# -----------------------------------------------------------------------------
# Engine: Herdr (hedr) Workspace Manager
# -----------------------------------------------------------------------------
run_herdr() {
  local session="${1:-}"
  shift
  if [ -n "$session" ]; then
    env -u HERDR_ENV -u HERDR_PANE_ID -u HERDR_TAB_ID -u HERDR_WORKSPACE_ID \
      herdr --session "$session" "$@" 2>/dev/null
  else
    env -u HERDR_ENV -u HERDR_PANE_ID -u HERDR_TAB_ID -u HERDR_WORKSPACE_ID \
      herdr "$@" 2>/dev/null
  fi
}

detect_herdr() {
  command -v herdr >/dev/null 2>&1 || return 1

  local herdr_session=""
  if [ -n "$win_pid" ]; then
    herdr_session=$(detect_herdr_session_for_pid "$win_pid" 2>/dev/null || true)
  fi

  # For default session, fast-fail if the socket doesn't exist
  if [ -z "$herdr_session" ] && [ ! -S "$HOME/.config/herdr/herdr.sock" ]; then
    return 1
  fi

  local pane_json
  pane_json=$(run_herdr "$herdr_session" pane current)
  [ -n "$pane_json" ] || return 1

  local pane_id workspace_id pane_fg_cwd pane_cwd
  pane_id=$(echo "$pane_json" | jq -r '.result.pane.pane_id // empty' 2>/dev/null)
  workspace_id=$(echo "$pane_json" | jq -r '.result.pane.workspace_id // empty' 2>/dev/null)
  pane_fg_cwd=$(echo "$pane_json" | jq -r '.result.pane.foreground_cwd // empty' 2>/dev/null)
  pane_cwd=$(echo "$pane_json" | jq -r '.result.pane.cwd // empty' 2>/dev/null)

  local resolved_dir=""

  # Inspect live foreground process in the focused pane (handles nvim :cd/:tcd/:lcd and file/dir args)
  if [ -n "$pane_id" ]; then
    local proc_json
    proc_json=$(run_herdr "$herdr_session" pane process-info --pane "$pane_id")
    if [ -n "$proc_json" ]; then
      # Pick primary foreground process: prefer an editor (nvim/vim/hx/helix),
      # otherwise the foreground process group leader (avoiding child MCP/LSP helpers),
      # otherwise foreground_processes[0].
      local fg_entry
      fg_entry=$(echo "$proc_json" | jq -c '
        .result.process_info as $pi |
        ($pi.foreground_processes // []) as $fps |
        (
          ($fps | map(select((.name // "") | test("^(nvim|vim|vi|hx|helix|nano|micro|kak|emacs|emacsclient)$"))) | .[0])
          // ($fps | map(select(.pid == $pi.foreground_process_group_id)) | .[0])
          // $fps[0]
          // empty
        )
      ' 2>/dev/null)

      if [ -n "$fg_entry" ]; then
        local fg_pid fg_name fg_cwd
        fg_pid=$(echo "$fg_entry" | jq -r '.pid // empty' 2>/dev/null)
        fg_name=$(echo "$fg_entry" | jq -r '.name // empty' 2>/dev/null)
        fg_cwd=$(echo "$fg_entry" | jq -r '.cwd // empty' 2>/dev/null)

        # Prefer live /proc/<pid>/cwd (and nvim --embed child cwd if present)
        if [ -n "$fg_pid" ]; then
          local live_cwd=""
          if [ "$fg_name" = "nvim" ]; then
            local embed_pid
            embed_pid=$(pgrep -P "$fg_pid" -x nvim 2>/dev/null | head -n1)
            if [ -n "$embed_pid" ]; then
              live_cwd=$(readlink "/proc/$embed_pid/cwd" 2>/dev/null || true)
            fi
          fi
          if [ -z "$live_cwd" ]; then
            live_cwd=$(readlink "/proc/$fg_pid/cwd" 2>/dev/null || true)
          fi
          if [ -n "$live_cwd" ] && [ -d "$live_cwd" ]; then
            fg_cwd="$live_cwd"
          fi
        fi

        if is_valid_workspace_dir "$fg_cwd"; then
          resolved_dir="$fg_cwd"
        fi

        # If running an editor and cwd is $HOME/empty or outside git, inspect CLI path arguments
        if is_editor_name "$fg_name"; then
          if [ -z "$resolved_dir" ] || ! is_in_git_repo "$resolved_dir"; then
            local base_for_arg="${fg_cwd:-${pane_fg_cwd:-$pane_cwd}}"
            local fg_args=()
            while IFS= read -r -d '' a; do
              fg_args+=("$a")
            done < <(echo "$fg_entry" | jq -j '(.argv // [])[1:][] | . + "\u0000"' 2>/dev/null)

            if [ "${#fg_args[@]}" -gt 0 ]; then
              local arg_dir
              arg_dir=$(resolve_editor_arg_dir "$base_for_arg" "${fg_args[@]}" 2>/dev/null || true)
              if is_valid_workspace_dir "$arg_dir"; then
                if [ -z "$resolved_dir" ] || is_in_git_repo "$arg_dir"; then
                  resolved_dir="$arg_dir"
                fi
              fi
            fi
          fi
        fi
      fi
    fi
  fi

  # Fallback to pane.foreground_cwd, then pane.cwd
  if [ -z "$resolved_dir" ] && is_valid_workspace_dir "$pane_fg_cwd"; then
    resolved_dir="$pane_fg_cwd"
  fi
  if [ -z "$resolved_dir" ] && is_valid_workspace_dir "$pane_cwd"; then
    resolved_dir="$pane_cwd"
  fi

  # Fallback to Herdr workspace worktree checkout path if available
  if [ -z "$resolved_dir" ] && [ -n "$workspace_id" ]; then
    local wt_dir
    wt_dir=$(run_herdr "$herdr_session" workspace get "$workspace_id" | jq -r '.result.workspace.worktree.checkout_path // .result.workspace.worktree.repo_root // empty' 2>/dev/null)
    if is_valid_workspace_dir "$wt_dir"; then
      resolved_dir="$wt_dir"
    fi
  fi

  if is_valid_workspace_dir "$resolved_dir"; then
    echo "$resolved_dir"
    return 0
  fi
  return 1
}

# -----------------------------------------------------------------------------
# Engine: Tmux
# -----------------------------------------------------------------------------
detect_tmux() {
  if command -v tmux >/dev/null 2>&1; then
    local tmux_cwd
    tmux_cwd=$(tmux display-message -p -F "#{pane_current_path}" 2>/dev/null | tr -d '\r')
    if [ -n "$tmux_cwd" ] && [ -d "$tmux_cwd" ] && [ "$tmux_cwd" != "$HOME" ]; then
      echo "$tmux_cwd"
      return 0
    fi
  fi
  return 1
}

# -----------------------------------------------------------------------------
# Engine: Neovim (Most Recently Active Instance by TTY Activity)
# -----------------------------------------------------------------------------
detect_nvim() {
  local best_nvim_dir=""
  local best_nvim_time=0
  for np in $(pgrep -x nvim 2>/dev/null); do
    local tty_name
    tty_name=$(ps -o tty= -p "$np" 2>/dev/null | tr -d ' ')
    if [ -n "$tty_name" ] && [ "$tty_name" != "?" ] && [ -e "/dev/$tty_name" ]; then
      local t_mtime
      local t_atime
      t_mtime=$(stat -c %Y "/dev/$tty_name" 2>/dev/null || echo 0)
      t_atime=$(stat -c %X "/dev/$tty_name" 2>/dev/null || echo 0)
      local t_latest=$(( t_mtime > t_atime ? t_mtime : t_atime ))
      if [ "$t_latest" -gt "$best_nvim_time" ]; then
        local np_cwd
        np_cwd=$(resolve_proc_workspace_dir "$np" "nvim" "" 2>/dev/null || true)
        if is_valid_workspace_dir "$np_cwd"; then
          best_nvim_time="$t_latest"
          best_nvim_dir="$np_cwd"
        fi
      fi
    fi
  done
  if [ -n "$best_nvim_dir" ]; then
    echo "$best_nvim_dir"
    return 0
  fi
  return 1
}

# -----------------------------------------------------------------------------
# Engine: Terminal Foreground Process
# -----------------------------------------------------------------------------
detect_terminal() {
  if [ -n "$win_pid" ] && [ "$is_terminal_win" = true ]; then
    local best_fg_dir=""
    local best_fg_score=-1
    local best_fg_time=0
    local best_any_dir=""
    local best_any_time=0

    # Walk descendant processes (up to depth 4) so child editors like nvim under bash are seen
    local queue=("$win_pid")
    local depth=1
    while [ "${#queue[@]}" -gt 0 ] && [ "$depth" -le 4 ]; do
      local next_queue=()
      local p
      for p in "${queue[@]}"; do
        local cp
        for cp in $(pgrep -P "$p" 2>/dev/null); do
          next_queue+=("$cp")
          local ps_line tty_name p_stat p_comm
          ps_line=$(ps -o tty=,stat=,comm= -p "$cp" 2>/dev/null)
          read -r tty_name p_stat p_comm <<< "$ps_line"
          if [ -n "$tty_name" ] && [ "$tty_name" != "?" ] && [ -e "/dev/$tty_name" ]; then
            local t_mtime t_atime t_latest
            t_mtime=$(stat -c %Y "/dev/$tty_name" 2>/dev/null || echo 0)
            t_atime=$(stat -c %X "/dev/$tty_name" 2>/dev/null || echo 0)
            t_latest=$(( t_mtime > t_atime ? t_mtime : t_atime ))

            local cp_cwd
            cp_cwd=$(resolve_proc_workspace_dir "$cp" "$p_comm" "" 2>/dev/null || true)
            if is_valid_workspace_dir "$cp_cwd"; then
              if [[ "$p_stat" == *"+"* ]]; then
                local score=$depth
                if is_editor_name "$p_comm"; then
                  score=$((score + 10))
                fi
                if [ "$t_latest" -gt "$best_fg_time" ] || { [ "$t_latest" -eq "$best_fg_time" ] && [ "$score" -gt "$best_fg_score" ]; }; then
                  best_fg_time="$t_latest"
                  best_fg_score="$score"
                  best_fg_dir="$cp_cwd"
                fi
              elif [ "$t_latest" -ge "$best_any_time" ]; then
                best_any_time="$t_latest"
                best_any_dir="$cp_cwd"
              fi
            fi
          fi
        done
      done
      queue=("${next_queue[@]}")
      depth=$((depth + 1))
    done

    if [ -n "$best_fg_dir" ]; then
      echo "$best_fg_dir"
      return 0
    elif [ -n "$best_any_dir" ]; then
      echo "$best_any_dir"
      return 0
    else
      local p_cwd
      p_cwd=$(readlink "/proc/$win_pid/cwd" 2>/dev/null)
      if is_valid_workspace_dir "$p_cwd"; then
        echo "$p_cwd"
        return 0
      fi
    fi
  fi
  return 1
}

# -----------------------------------------------------------------------------
# Active Window Direct Resolution
# If the user is currently focused on an editor or terminal, that active
# window ALWAYS takes precedence over background/unfocused applications.
# If focused on a non-dev app (discord, browser, obsidian), do not auto-detect.
# -----------------------------------------------------------------------------
if [[ "$win_class" =~ (code|codium|cursor) ]]; then
  dir=$(detect_vscode)
  if [ -z "$dir" ]; then
    echo "null"
    exit 0
  fi
elif [[ "$win_class" =~ (zed|dev\.zed\.zed) ]]; then
  dir=$(detect_zed)
  if [ -z "$dir" ]; then
    echo "null"
    exit 0
  fi
elif [ "$is_herdr_win" = true ]; then
  dir=$(detect_herdr)
  if [ -z "$dir" ]; then
    echo "null"
    exit 0
  fi
elif [ "$is_terminal_win" = true ]; then
  if [ -n "$win_pid" ]; then
    if has_descendant_proc "$win_pid" "tmux"; then
      dir=$(detect_tmux)
    fi
    [ -z "$dir" ] && dir=$(detect_terminal)
    if [ -z "$dir" ]; then
      echo "null"
      exit 0
    fi
  else
    dir=$(detect_herdr)
    [ -z "$dir" ] && dir=$(detect_tmux)
    [ -z "$dir" ] && dir=$(detect_nvim)
    [ -z "$dir" ] && dir=$(detect_terminal)
  fi
elif [ -n "$win_class" ]; then
  # The focused window is another application (e.g. Discord, Browser, Obsidian)
  # Do not attach an unrelated background project to avoid issues.
  echo "null"
  exit 0
fi

# -----------------------------------------------------------------------------
# Background Resolution (User is in Browser, Desktop, or non-editor application)
# -----------------------------------------------------------------------------
default_editor_raw=""
if [ -f "$HOME/.local/state/omarchy/defaults/editor" ]; then
  read -r default_editor_raw < "$HOME/.local/state/omarchy/defaults/editor"
elif [ -n "$EDITOR" ]; then
  default_editor_raw="$EDITOR"
fi
default_editor=$(basename "${default_editor_raw:-}" | tr '[:upper:]' '[:lower:]')

# Priority 0: Default Editor in Omarchy (~/.local/state/omarchy/defaults/editor)
if [ -z "$dir" ]; then
  case "$default_editor" in
    code*|codium*|cursor*)
      if is_vscode_running; then
        dir=$(detect_vscode)
      fi
      ;;
    zed*)
      if is_zed_running; then
        dir=$(detect_zed)
      fi
      ;;
    nvim*|vim*|helix*|hx*|nano*|micro*)
      dir=$(detect_herdr)
      [ -z "$dir" ] && dir=$(detect_tmux)
      [ -z "$dir" ] && dir=$(detect_nvim)
      [ -z "$dir" ] && dir=$(detect_terminal)
      ;;
  esac
fi

# Priority 1: VS Code / Cursor / VSCodium (Running in background)
if [ -z "$dir" ] && is_vscode_running; then
  dir=$(detect_vscode)
fi

# Priority 2: Zed Editor (Running in background)
if [ -z "$dir" ] && is_zed_running; then
  dir=$(detect_zed)
fi

# Priority 3: Herdr (hedr) Workspace Manager
if [ -z "$dir" ]; then
  dir=$(detect_herdr)
fi

# Priority 4: Tmux
if [ -z "$dir" ]; then
  dir=$(detect_tmux)
fi

# Priority 5: Neovim (Active instance by TTY interaction)
if [ -z "$dir" ]; then
  dir=$(detect_nvim)
fi

# Priority 6: Terminal Foreground Process
if [ -z "$dir" ]; then
  dir=$(detect_terminal)
fi

# Priority 7: Fallback to Recent VS Code or Zed Workspace
if [ -z "$dir" ]; then
  dir=$(detect_vscode)
fi
if [ -z "$dir" ]; then
  dir=$(detect_zed)
fi

# -----------------------------------------------------------------------------
# Resolve Git Root, Origin Remote, Subpath, and Repo Name
# -----------------------------------------------------------------------------
if [ -z "$dir" ] || [ ! -d "$dir" ] || [ "$dir" = "$HOME" ]; then
  echo "null"
  exit 0
fi

# Ignore sensitive system or credential directories to prevent private path extraction
case "$dir" in
  "$HOME"|"/"|"/root"|"/etc"|"/var"|"/tmp"|"/dev"|"/proc"|"/sys")
    echo "null"
    exit 0
    ;;
  "$HOME/.ssh"*|"$HOME/.gnupg"*|"$HOME/.aws"*|"$HOME/.password-store"*|"$HOME/.local/share/keyrings"*|"$HOME/.pki"*|"$HOME/.docker"*|"$HOME/.kube"*|"$HOME/.netrc"*)
    echo "null"
    exit 0
    ;;
esac

repo_root=""
remote=""
subpath=""
repo_name=""

if cd -- "$dir" 2>/dev/null; then
  repo_root=$(git rev-parse --show-toplevel 2>/dev/null)
  if [ -n "$repo_root" ]; then
    remote=$(git config --get remote.origin.url 2>/dev/null | sed -E 's/^(https?:\/\/|git@)(github\.com[:\/])?//' | sed -E 's/\.git$//')
    repo_name=$(basename "$repo_root")
    if [ "$dir" != "$repo_root" ]; then
      subpath="${dir#$repo_root/}"
    fi
  fi
fi

# Tilde-normalize localPath
rel_dir="$dir"
if [[ "$dir" == "$HOME"* ]]; then
  rel_dir="~${dir#$HOME}"
fi

jq -n \
  --arg lp "$rel_dir" \
  --arg repo "$remote" \
  --arg subpath "$subpath" \
  --arg repoName "$repo_name" \
  '{localPath: $lp, repo: (if $repo == "" then null else $repo end), subpath: (if $subpath == "" then null else $subpath end), repoName: (if $repoName == "" then null else $repoName end)}'
