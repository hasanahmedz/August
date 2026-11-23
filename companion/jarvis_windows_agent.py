#!/usr/bin/env python3
"""
jarvis_windows_agent.py — Localhost-only Python Windows Desktop Agent for August / J.A.R.V.I.S.
Runs on http://127.0.0.1:4850 and requires X-Companion-Token matching ~/.august-companion-token.

Capabilities:
  - Installed app discovery (Windows Start Menu, Program Files, Registry Uninstall + PATH)
  - Verified app launching & running process/window enumeration
  - Window management (focus, minimize, maximize, restore, close) via pywinauto / ctypes
  - Mouse & Keyboard automation (move, click, double_click, right_click, scroll, drag, type, hotkey) via pyautogui
  - Screen Vision & OCR (mss desktop capture -> base64 PNG + rapidocr-onnxruntime bounding boxes)
  - File & folder management (search, category organizer for Downloads, SHA-256 duplicate scan)
  - System telemetry (CPU, RAM, battery, uptime, active foreground window) via psutil
  - System controls (volume via pycaw, brightness via screen-brightness-control, workstation lock)
"""

from __future__ import annotations

import base64
import ctypes
import hashlib
import hmac
import io
import json
import os
import platform
import re
import secrets
import shutil
import subprocess
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

HOST = "127.0.0.1"
PORT = int(os.environ.get("AUGUST_PYTHON_PORT", "4850"))
TOKEN_FILE = Path.home() / ".august-companion-token"
IS_WINDOWS = platform.system().lower() == "windows"


def load_or_create_token() -> str:
    env_tok = os.environ.get("AUGUST_COMPANION_TOKEN", "").strip()
    if env_tok:
        return env_tok
    if TOKEN_FILE.exists():
        tok = TOKEN_FILE.read_text(encoding="utf-8").strip()
        if len(tok) >= 16:
            return tok
    tok = secrets.token_hex(24)
    try:
        TOKEN_FILE.write_text(tok, encoding="utf-8")
    except OSError:
        pass
    return tok


PAIRING_TOKEN = load_or_create_token()
AGENT_START_TIME = time.time()
REGISTERED_DEVICES: Dict[str, Dict[str, Any]] = {}

# Optional native modules (degrade gracefully if a package is missing or OS is non-Windows)
import tempfile
import threading

try:
    import psutil  # type: ignore
except Exception:
    psutil = None

try:
    import pyautogui  # type: ignore
    pyautogui.FAILSAFE = True
    pyautogui.PAUSE = 0.05
except Exception:
    pyautogui = None

try:
    import mss  # type: ignore
    from PIL import Image, ImageEnhance, ImageFilter, ImageOps  # type: ignore
except Exception:
    mss = None
    Image = None
    ImageEnhance = None
    ImageFilter = None
    ImageOps = None

try:
    from rapidocr_onnxruntime import RapidOCR  # type: ignore
    OCR_ENGINE = RapidOCR()
except Exception:
    OCR_ENGINE = None

try:
    import pytesseract  # type: ignore
except Exception:
    pytesseract = None

try:
    import screen_brightness_control as sbc  # type: ignore
except Exception:
    sbc = None

try:
    from pywinauto import Desktop  # type: ignore
except Exception:
    Desktop = None

CANCELLED_OCR_REQUESTS: set[str] = set()
TEMP_OCR_FILES: Dict[str, Tuple[Path, float]] = {}
TEMP_OCR_LOCK = threading.Lock()


ALLOWED_SHORTCUT_KEYS = {
    "ctrl", "control", "alt", "shift", "win", "tab", "enter", "return",
    "escape", "esc", "space", "backspace", "delete", "up", "down", "left", "right",
    "home", "end", "pageup", "pagedown",
    *[chr(c) for c in range(ord("a"), ord("z") + 1)],
    *[str(d) for d in range(0, 10)],
    *[f"f{n}" for n in range(1, 13)],
}

CATEGORY_MAP = {
    "Documents": {".pdf", ".doc", ".docx", ".txt", ".md", ".rtf", ".odt", ".xlsx", ".csv", ".pptx"},
    "Images": {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".ico"},
    "Videos": {".mp4", ".mkv", ".mov", ".avi", ".webm", ".flv"},
    "Audio": {".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg"},
    "Archives": {".zip", ".rar", ".7z", ".tar", ".gz"},
    "Installers": {".exe", ".msi", ".msix", ".bat"},
    "Code": {".py", ".ts", ".tsx", ".js", ".jsx", ".json", ".html", ".css", ".cpp", ".java"},
}

SAFE_BASE_APP_ALLOWLIST = {
    "chrome": ["chrome.exe", "google chrome", r"C:\Program Files\Google\Chrome\Application\chrome.exe"],
    "edge": ["msedge.exe", "microsoft edge", r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"],
    "firefox": ["firefox.exe", "mozilla firefox", r"C:\Program Files\Mozilla Firefox\firefox.exe"],
    "vscode": ["Code.exe", "visual studio code", str(Path.home() / "AppData/Local/Programs/Microsoft VS Code/Code.exe")],
    "terminal": ["wt.exe", "cmd.exe", "powershell.exe"],
    "notepad": ["notepad.exe"],
    "notes": ["notepad.exe"],
    "calculator": ["calc.exe"],
    "explorer": ["explorer.exe"],
    "taskmgr": ["taskmgr.exe"],
    "settings": ["ms-settings:"],
    "spotify": ["Spotify.exe", str(Path.home() / "AppData/Roaming/Spotify/Spotify.exe")],
    "discord": ["Discord.exe", str(Path.home() / "AppData/Local/Discord/Update.exe")],
    "whatsapp": ["WhatsApp.exe", str(Path.home() / "AppData/Local/WhatsApp/WhatsApp.exe"), "whatsapp:"],
    "telegram": ["Telegram.exe", str(Path.home() / "AppData/Roaming/Telegram Desktop/Telegram.exe"), "tg:"],
    "messenger": ["Messenger.exe", "fb-messenger:"],
    "slack": ["slack.exe", str(Path.home() / "AppData/Local/slack/slack.exe"), "slack:"],
    "vlc": ["vlc.exe", r"C:\Program Files\VideoLAN\VLC\vlc.exe"],
    "steam": ["steam.exe", r"C:\Program Files (x86)\Steam\steam.exe"],
}

URI_LAUNCH_PREFIXES = ("ms-settings:", "whatsapp:", "tg:", "fb-messenger:", "slack:")


def discover_installed_apps() -> List[Dict[str, str]]:
    found: Dict[str, Dict[str, str]] = {}

    # Seed common known apps present in PATH, standard folders, or supported URI protocols
    for key, candidates in SAFE_BASE_APP_ALLOWLIST.items():
        for cand in candidates:
            if cand.startswith(URI_LAUNCH_PREFIXES):
                display_name = "Windows Settings" if key == "settings" else key.title()
                found[key] = {"name": display_name, "execKey": key, "path": cand, "source": "uri"}
                break
            resolved = shutil.which(cand) or (cand if os.path.exists(cand) else None)
            if resolved:
                found[key] = {
                    "name": key.upper() if key in {"vlc", "obs"} else key.title(),
                    "execKey": key,
                    "path": resolved,
                    "source": "path",
                }
                break

    if IS_WINDOWS:
        # Scan Start Menu shortcuts (.lnk -> target via metadata name)
        start_dirs = [
            Path(os.environ.get("ProgramData", r"C:\ProgramData")) / "Microsoft/Windows/Start Menu/Programs",
            Path(os.environ.get("APPDATA", str(Path.home() / "AppData/Roaming"))) / "Microsoft/Windows/Start Menu/Programs",
        ]
        for sdir in start_dirs:
            if not sdir.exists():
                continue
            for lnk in sdir.rglob("*.lnk"):
                stem = lnk.stem.strip()
                norm = stem.lower()
                if not norm or "uninstall" in norm or norm in found:
                    continue
                found[norm] = {
                    "name": stem,
                    "execKey": norm,
                    "path": str(lnk),
                    "source": "start_menu",
                }
                if len(found) >= 160:
                    break

        # Scan Windows Registry Uninstall keys for DisplayName + InstallLocation/DisplayIcon
        try:
            import winreg  # type: ignore
            reg_paths = [
                (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
                (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
                (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            ]
            for root, sub in reg_paths:
                try:
                    with winreg.OpenKey(root, sub) as key_handle:
                        count = winreg.QueryInfoKey(key_handle)[0]
                        for idx in range(count):
                            try:
                                sub_name = winreg.EnumKey(key_handle, idx)
                                with winreg.OpenKey(key_handle, sub_name) as app_key:
                                    display_name, _ = winreg.QueryValueEx(app_key, "DisplayName")
                                    if not display_name or len(str(display_name)) > 80:
                                        continue
                                    norm = str(display_name).strip().lower()
                                    if norm in found:
                                        continue
                                    icon_or_loc = ""
                                    for field in ("DisplayIcon", "InstallLocation"):
                                        try:
                                            val, _ = winreg.QueryValueEx(app_key, field)
                                            if val:
                                                icon_or_loc = str(val).split(",")[0].strip().strip('"')
                                                break
                                        except OSError:
                                            continue
                                    if icon_or_loc and icon_or_loc.lower().endswith(".exe") and os.path.exists(icon_or_loc):
                                        found[norm] = {
                                            "name": str(display_name).strip(),
                                            "execKey": norm,
                                            "path": icon_or_loc,
                                            "source": "registry",
                                        }
                            except OSError:
                                continue
                except OSError:
                    continue
        except Exception:
            pass

    return sorted(found.values(), key=lambda x: x["name"].lower())[:180]


def list_open_windows() -> List[Dict[str, Any]]:
    windows: List[Dict[str, Any]] = []
    if IS_WINDOWS and Desktop is not None:
        try:
            desk = Desktop(backend="uia")
            for w in desk.windows():
                try:
                    title = (w.window_text() or "").strip()
                    if not title:
                        continue
                    pid = w.process_id()
                    proc_name = ""
                    if psutil is not None:
                        try:
                            proc_name = psutil.Process(pid).name()
                        except Exception:
                            proc_name = f"pid:{pid}"
                    windows.append({
                        "hwnd": w.handle,
                        "title": title[:160],
                        "processName": proc_name,
                        "active": bool(w.has_keyboard_focus()),
                    })
                except Exception:
                    continue
        except Exception:
            pass

    if not windows and IS_WINDOWS:
        # ctypes Win32 fallback enumeration
        user32 = ctypes.windll.user32
        titles: List[Dict[str, Any]] = []
        EnumWindowsProc = ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)
        fg_hwnd = user32.GetForegroundWindow()

        def foreach_win(hwnd: int, _lparam: int) -> bool:
            if user32.IsWindowVisible(hwnd):
                length = user32.GetWindowTextLengthW(hwnd)
                if length > 0:
                    buf = ctypes.create_unicode_buffer(length + 1)
                    user32.GetWindowTextW(hwnd, buf, length + 1)
                    title = buf.value.strip()
                    if title:
                        pid = ctypes.c_ulong()
                        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
                        pname = ""
                        if psutil is not None:
                            try:
                                pname = psutil.Process(pid.value).name()
                            except Exception:
                                pname = ""
                        titles.append({
                            "hwnd": int(hwnd),
                            "title": title[:160],
                            "processName": pname,
                            "active": int(hwnd) == int(fg_hwnd),
                        })
            return True

        user32.EnumWindows(EnumWindowsProc(foreach_win), 0)
        windows = titles

    return windows[:60]


def control_window(sub_action: str, target: str) -> Tuple[bool, str]:
    sub = sub_action.lower().strip()
    needle = target.lower().strip()
    if not needle:
        return False, "No target window name specified."

    wins = list_open_windows()
    matched = [
        w for w in wins
        if needle in str(w.get("title", "")).lower() or needle in str(w.get("processName", "")).lower()
    ]
    if not matched:
        return False, f'No open window matching "{target}" was found.'

    win_info = matched[0]
    hwnd = int(win_info.get("hwnd") or 0)
    title = str(win_info.get("title") or target)

    if IS_WINDOWS and hwnd:
        user32 = ctypes.windll.user32
        SW_MINIMIZE = 6
        SW_MAXIMIZE = 3
        SW_RESTORE = 9
        if sub == "minimize":
            user32.ShowWindow(hwnd, SW_MINIMIZE)
            return True, f'Minimized window "{title}".'
        if sub == "maximize":
            user32.ShowWindow(hwnd, SW_MAXIMIZE)
            user32.SetForegroundWindow(hwnd)
            return True, f'Maximized window "{title}".'
        if sub == "restore":
            user32.ShowWindow(hwnd, SW_RESTORE)
            return True, f'Restored window "{title}".'
        if sub == "focus":
            user32.ShowWindow(hwnd, SW_RESTORE)
            user32.SetForegroundWindow(hwnd)
            return True, f'Focused window "{title}".'
        if sub == "close":
            WM_CLOSE = 0x0010
            user32.PostMessageW(hwnd, WM_CLOSE, 0, 0)
            return True, f'Sent close signal to "{title}".'

    return False, f'Window control "{sub}" is unavailable for "{target}" on this host.'


def launch_installed_app(target: str) -> Tuple[bool, str, Dict[str, Any]]:
    needle = target.lower().strip()
    if not needle:
        return False, "Application name is empty.", {}

    apps = discover_installed_apps()
    match = next((a for a in apps if a["execKey"] == needle or a["name"].lower() == needle), None)
    if not match:
        match = next((a for a in apps if needle in a["name"].lower() or needle in a["execKey"]), None)

    if not match:
        return False, f'Application "{target}" was not found among installed apps.', {}

    app_path = match["path"]
    try:
        if IS_WINDOWS:
            if app_path.startswith(URI_LAUNCH_PREFIXES) or app_path.lower().endswith(".lnk"):
                os.startfile(app_path)  # type: ignore[attr-defined]
            else:
                subprocess.Popen([app_path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            subprocess.Popen([app_path], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

        time.sleep(0.6)
        windows = list_open_windows()
        opened_win = next(
            (w for w in windows if needle in w["title"].lower() or needle in w["processName"].lower()),
            None,
        )
        return True, f'Launched {match["name"]}.', {
            "app": match,
            "verifiedWindow": opened_win,
        }
    except Exception as exc:
        return False, f'Failed to launch {match["name"]}: {exc}', {}


def get_recent_notifications() -> Dict[str, Any]:
    if not IS_WINDOWS:
        return {
            "supported": False,
            "notifications": [],
            "note": "Windows toast notifications are only available when running on Windows 10/11.",
        }
    ps_script = r"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
Function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}
[Windows.UI.Notifications.Management.UserNotificationListener,Windows.UI.Notifications.Management,ContentType=WindowsRuntime] | Out-Null
[Windows.UI.Notifications.NotificationKinds,Windows.UI.Notifications,ContentType=WindowsRuntime] | Out-Null
$listener = [Windows.UI.Notifications.Management.UserNotificationListener]::Current
$access = Await ($listener.RequestAccessAsync()) ([Windows.UI.Notifications.Management.UserNotificationListenerAccessStatus])
if ($access -ne 'Allowed') {
  @{ supported = $false; notifications = @(); note = "Windows notification permission is $access. Enable Notifications access in Windows Privacy Settings." } | ConvertTo-Json -Compress
  exit 0
}
$notifs = Await ($listener.GetNotificationsAsync([Windows.UI.Notifications.NotificationKinds]::Toast)) ([System.Collections.Generic.IReadOnlyList`1[Windows.UI.Notifications.UserNotification]])
$out = @()
foreach ($n in ($notifs | Select-Object -First 20)) {
  $binding = $n.Notification.Visual.GetBinding('ToastGeneric')
  $texts = @()
  if ($binding) {
    $texts = @($binding.GetTextElements() | ForEach-Object { $_.Text })
  }
  $out += @{
    id = [string]$n.Id
    appName = [string]$n.AppInfo.DisplayInfo.DisplayName
    title = [string]($texts | Select-Object -First 1)
    preview = [string](($texts | Select-Object -Skip 1) -join ' ')
    receivedAt = $n.CreationTime.UtcDateTime.ToString('o')
  }
}
@{ supported = $true; notifications = $out; note = "Collected $($out.Count) recent Windows toast notifications." } | ConvertTo-Json -Depth 4 -Compress
"""
    try:
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps_script],
            capture_output=True,
            text=True,
            timeout=8,
        )
        raw = (proc.stdout or "").strip()
        if raw.startswith("{"):
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                return {
                    "supported": bool(parsed.get("supported", True)),
                    "notifications": parsed.get("notifications") or [],
                    "note": str(parsed.get("note") or ""),
                }
    except Exception as exc:
        return {
            "supported": False,
            "notifications": [],
            "note": f"Windows notification listener unavailable: {exc}",
        }
    return {
        "supported": False,
        "notifications": [],
        "note": "No recent Windows toast notifications available or permission denied.",
    }


def detect_supported_ocr_languages() -> List[str]:
    langs: List[str] = []
    if OCR_ENGINE is not None:
        langs.append("en")
    if pytesseract is not None and shutil.which("tesseract"):
        try:
            avail = pytesseract.get_languages(config="")
            if "eng" in avail and "en" not in langs:
                langs.append("en")
            if "ben" in avail:
                langs.append("bn")
        except Exception:
            pass
    return langs


def list_monitors() -> List[Dict[str, Any]]:
    if mss is None:
        return []
    monitors_out: List[Dict[str, Any]] = []
    try:
        with mss.mss() as sct:
            for idx, mon in enumerate(sct.monitors):
                if idx == 0:
                    continue
                monitors_out.append({
                    "index": idx,
                    "label": f"Display {idx} ({mon['width']}x{mon['height']}){' · Primary' if idx == 1 else ''}",
                    "left": int(mon["left"]),
                    "top": int(mon["top"]),
                    "width": int(mon["width"]),
                    "height": int(mon["height"]),
                    "isPrimary": idx == 1,
                })
    except Exception:
        pass
    return monitors_out


def get_window_rect_bounds(window_title: str = "", hwnd: Any = None) -> Optional[Dict[str, int]]:
    if not IS_WINDOWS:
        return None
    target_hwnd = 0
    if hwnd:
        try:
            target_hwnd = int(hwnd)
        except Exception:
            target_hwnd = 0
    if not target_hwnd and window_title:
        needle = window_title.lower().strip()
        for w in list_open_windows():
            if needle in str(w.get("title", "")).lower() or needle in str(w.get("processName", "")).lower():
                target_hwnd = int(w.get("hwnd") or 0)
                break
    if not target_hwnd:
        return None
    try:
        class RECT(ctypes.Structure):
            _fields_ = [("left", ctypes.c_long), ("top", ctypes.c_long), ("right", ctypes.c_long), ("bottom", ctypes.c_long)]
        rect = RECT()
        if ctypes.windll.user32.GetWindowRect(target_hwnd, ctypes.byref(rect)):
            w = max(1, int(rect.right - rect.left))
            h = max(1, int(rect.bottom - rect.top))
            return {"left": int(rect.left), "top": int(rect.top), "width": w, "height": h}
    except Exception:
        return None
    return None


def cleanup_temp_ocr_files(request_id: str = "") -> int:
    removed = 0
    now = time.time()
    with TEMP_OCR_LOCK:
        for key in list(TEMP_OCR_FILES.keys()):
            path_obj, expires_at = TEMP_OCR_FILES[key]
            if (request_id and key == request_id) or (not request_id and now >= expires_at):
                try:
                    if path_obj.exists():
                        path_obj.unlink()
                    removed += 1
                except OSError:
                    pass
                TEMP_OCR_FILES.pop(key, None)
    return removed


def _schedule_temp_cleanup(request_id: str, path_obj: Path, retention_seconds: int) -> None:
    if retention_seconds <= 0:
        try:
            if path_obj.exists():
                path_obj.unlink()
        except OSError:
            pass
        return
    with TEMP_OCR_LOCK:
        TEMP_OCR_FILES[request_id] = (path_obj, time.time() + retention_seconds)
    t = threading.Timer(float(retention_seconds), cleanup_temp_ocr_files, kwargs={"request_id": request_id})
    t.daemon = True
    t.start()


def preprocess_ocr_image(img: Any, mode: str = "auto") -> Any:
    if mode == "none" or ImageOps is None or ImageEnhance is None or ImageFilter is None:
        return img
    work = img.convert("L")
    work = ImageOps.autocontrast(work, cutoff=1)
    if mode == "high_contrast":
        work = ImageEnhance.Contrast(work).enhance(1.65)
        work = work.filter(ImageFilter.SHARPEN)
    else:
        work = ImageEnhance.Contrast(work).enhance(1.25)
        work = work.filter(ImageFilter.UnsharpMask(radius=1.2, percent=120, threshold=3))
    return work.convert("RGB")


def capture_screen_with_ocr(
    device_id: str = "",
    target_mode: str = "primary",
    monitor_index: int = 1,
    window_title: str = "",
    hwnd: Any = None,
    language: str = "en+bn",
    preprocess: str = "auto",
    retention_seconds: int = 0,
    request_id: str = "",
) -> Tuple[bool, str, Dict[str, Any]]:
    cleanup_temp_ocr_files()
    req_key = request_id or f"ocr_{int(time.time() * 1000)}"
    if req_key in CANCELLED_OCR_REQUESTS:
        CANCELLED_OCR_REQUESTS.discard(req_key)
        return False, "Screen OCR capture was cancelled before execution.", {"cancelled": True}

    if mss is None or Image is None:
        return False, "Screen capture dependencies (mss / Pillow) are not installed.", {
            "ocrAvailable": OCR_ENGINE is not None,
            "screenCaptureAvailable": False,
        }

    retention_seconds = max(0, min(86400, int(retention_seconds or 0)))
    temp_path: Optional[Path] = None

    try:
        with mss.mss() as sct:
            available_monitors = sct.monitors
            selected_idx = int(monitor_index or 1)
            if selected_idx < 1 or selected_idx >= len(available_monitors):
                selected_idx = 1 if len(available_monitors) > 1 else 0

            capture_box = available_monitors[selected_idx]
            resolved_mode = target_mode if target_mode in {"primary", "monitor", "window"} else "primary"
            if resolved_mode == "primary":
                capture_box = available_monitors[1] if len(available_monitors) > 1 else available_monitors[0]
                selected_idx = 1 if len(available_monitors) > 1 else 0
            elif resolved_mode == "window":
                win_bounds = get_window_rect_bounds(window_title=window_title, hwnd=hwnd)
                if win_bounds:
                    capture_box = win_bounds
                else:
                    return False, f'Could not resolve bounds for selected window "{window_title or hwnd}".', {
                        "cancelled": False,
                    }

            raw = sct.grab(capture_box)
            img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")
            orig_w, orig_h = img.size

            max_w = 1600
            if orig_w > max_w:
                ratio = max_w / float(orig_w)
                img = img.resize((max_w, max(1, int(orig_h * ratio))), Image.Resampling.LANCZOS)

            preview_buf = io.BytesIO()
            img.save(preview_buf, format="PNG", optimize=True)
            img_b64 = base64.b64encode(preview_buf.getvalue()).decode("ascii")

            if retention_seconds > 0:
                fd, tmp_name = tempfile.mkstemp(prefix="august_ocr_", suffix=".png")
                os.close(fd)
                temp_path = Path(tmp_name)
                temp_path.write_bytes(preview_buf.getvalue())
                _schedule_temp_cleanup(req_key, temp_path, retention_seconds)

        if req_key in CANCELLED_OCR_REQUESTS:
            CANCELLED_OCR_REQUESTS.discard(req_key)
            cleanup_temp_ocr_files(req_key)
            return False, "Screen OCR processing was cancelled by operator.", {"cancelled": True}

        ocr_img = preprocess_ocr_image(img, mode=preprocess)
        ocr_buf = io.BytesIO()
        ocr_img.save(ocr_buf, format="PNG")
        ocr_bytes = ocr_buf.getvalue()

        supported_langs = detect_supported_ocr_languages()
        ocr_lines: List[str] = []
        elements: List[Dict[str, Any]] = []
        langs_used: List[str] = []
        language_notice = ""
        engine_label = "rapidocr-onnxruntime"

        if OCR_ENGINE is not None:
            result, _ = OCR_ENGINE(ocr_bytes)
            langs_used.append("en")
            if result:
                for item in result[:100]:
                    box, text, conf = item[0], str(item[1]).strip(), float(item[2])
                    if not text or conf < 0.42:
                        continue
                    ocr_lines.append(text)
                    cx = int(sum(pt[0] for pt in box) / 4.0)
                    cy = int(sum(pt[1] for pt in box) / 4.0)
                    elements.append({"text": text[:80], "x": cx, "y": cy})

        if "bn" in language:
            if "bn" in supported_langs and pytesseract is not None:
                try:
                    bn_text = pytesseract.image_to_string(ocr_img, lang="ben+eng").strip()
                    langs_used.append("bn")
                    engine_label = "rapidocr+tesseract-ben"
                    if bn_text:
                        existing_set = set(ocr_lines)
                        for ln in bn_text.splitlines():
                            clean_ln = ln.strip()
                            if clean_ln and clean_ln not in existing_set:
                                ocr_lines.append(clean_ln)
                except Exception:
                    language_notice = "Bengali OCR pass failed on installed Tesseract binary; returned English RapidOCR output."
            else:
                language_notice = "RapidOCR default ONNX model covers English/Latin; install Tesseract Bengali traineddata (ben) for native Bengali script extraction."

        if req_key in CANCELLED_OCR_REQUESTS:
            CANCELLED_OCR_REQUESTS.discard(req_key)
            cleanup_temp_ocr_files(req_key)
            return False, "Screen OCR processing was cancelled.", {"cancelled": True}

        windows = list_open_windows()
        active = next((w for w in windows if w.get("active")), None)
        retention_policy_msg = (
            "In-memory only (zero temp files retained)"
            if retention_seconds == 0
            else f"Auto-delete temp capture in {retention_seconds}s"
        )

        if OCR_ENGINE is None and not langs_used:
            return False, "Local OCR engine (rapidocr-onnxruntime) is not installed. Run pip install -r requirements.txt.", {
                "capturedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "width": img.size[0],
                "height": img.size[1],
                "activeApp": active.get("processName") if active else "",
                "windowTitle": window_title or (active.get("title") if active else ""),
                "monitorIndex": selected_idx,
                "targetMode": resolved_mode,
                "languageRequested": language,
                "ocrLanguagesUsed": [],
                "preprocessMode": preprocess,
                "retentionSeconds": retention_seconds,
                "retentionPolicyApplied": retention_policy_msg,
                "ocrText": "",
                "ocrEngine": "unavailable",
                "ocrAvailable": False,
                "deviceId": device_id,
                "approved": True,
                "imageBase64": img_b64,
            }

        extracted_text = "\n".join(ocr_lines)[:6000]
        summary_msg = (
            f"Captured {resolved_mode} ({img.size[0]}x{img.size[1]}) and extracted {len(extracted_text)} characters via {engine_label}."
            if extracted_text
            else f"Captured {resolved_mode} ({img.size[0]}x{img.size[1]}). {engine_label} found no legible text."
        )
        return True, summary_msg, {
            "capturedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "width": img.size[0],
            "height": img.size[1],
            "activeApp": active.get("processName") if active else "",
            "windowTitle": window_title or (active.get("title") if active else ""),
            "monitorIndex": selected_idx,
            "targetMode": resolved_mode,
            "languageRequested": language,
            "ocrLanguagesUsed": langs_used,
            "languageNotice": language_notice,
            "preprocessMode": preprocess,
            "retentionSeconds": retention_seconds,
            "retentionPolicyApplied": retention_policy_msg,
            "ocrText": extracted_text,
            "ocrEngine": engine_label,
            "ocrAvailable": True,
            "deviceId": device_id,
            "approved": True,
            "detectedElements": elements,
            "imageBase64": img_b64,
        }
    except Exception as exc:
        cleanup_temp_ocr_files(req_key)
        return False, f"Screen capture failed: {exc}", {}


def get_hardware_telemetry() -> Dict[str, Any]:
    data: Dict[str, Any] = {
        "pythonAgentReady": True,
        "monitorsCount": len(list_monitors()),
        "ocrLanguages": detect_supported_ocr_languages(),
    }
    if psutil is not None:
        try:
            vm = psutil.virtual_memory()
            disk_root = "C:\\" if IS_WINDOWS else "/"
            du = psutil.disk_usage(disk_root)
            data["cpuPercent"] = round(psutil.cpu_percent(interval=0.15), 1)
            data["cpuCores"] = psutil.cpu_count(logical=True) or 1
            data["ramUsedGb"] = round(vm.used / (1024 ** 3), 2)
            data["ramTotalGb"] = round(vm.total / (1024 ** 3), 2)
            data["ramPercent"] = round(vm.percent, 1)
            data["diskUsedGb"] = round(du.used / (1024 ** 3), 1)
            data["diskTotalGb"] = round(du.total / (1024 ** 3), 1)
            data["diskPercent"] = round(du.percent, 1)
            data["uptimeMinutes"] = int((time.time() - psutil.boot_time()) / 60)
            bat = psutil.sensors_battery()
            if bat is not None:
                data["batteryPercent"] = round(bat.percent)
                data["batteryPlugged"] = bool(bat.power_plugged)
        except Exception:
            pass
    windows = list_open_windows()
    active = next((w for w in windows if w.get("active")), None)
    if active:
        data["activeApp"] = active.get("processName") or ""
        data["activeWindowTitle"] = active.get("title") or ""
    return data


def handle_mouse(params: Dict[str, Any]) -> Tuple[bool, str]:
    if pyautogui is None:
        return False, "pyautogui is not installed in the Python environment."
    sub = str(params.get("subAction") or "left_click").lower()
    x = params.get("x")
    y = params.get("y")
    try:
        if sub == "move" and x is not None and y is not None:
            pyautogui.moveTo(int(x), int(y), duration=0.25)
            return True, f"Moved cursor to ({int(x)}, {int(y)})."
        if sub == "left_click":
            if x is not None and y is not None:
                pyautogui.click(int(x), int(y), button="left")
                return True, f"Left-clicked at ({int(x)}, {int(y)})."
            pyautogui.click(button="left")
            return True, "Performed left click at current cursor position."
        if sub == "right_click":
            if x is not None and y is not None:
                pyautogui.click(int(x), int(y), button="right")
                return True, f"Right-clicked at ({int(x)}, {int(y)})."
            pyautogui.click(button="right")
            return True, "Performed right click."
        if sub == "double_click":
            if x is not None and y is not None:
                pyautogui.doubleClick(int(x), int(y))
                return True, f"Double-clicked at ({int(x)}, {int(y)})."
            pyautogui.doubleClick()
            return True, "Performed double click."
        if sub == "scroll":
            clicks = int(params.get("amount") or -350)
            pyautogui.scroll(clicks)
            return True, f"Scrolled screen ({clicks})."
        if sub == "drag" and x is not None and y is not None:
            pyautogui.dragTo(int(x), int(y), duration=0.35, button="left")
            return True, f"Dragged selection to ({int(x)}, {int(y)})."
        return False, f'Unsupported mouse action "{sub}".'
    except Exception as exc:
        return False, f"Mouse automation failed: {exc}"


def handle_keyboard(params: Dict[str, Any]) -> Tuple[bool, str]:
    if pyautogui is None:
        return False, "pyautogui is not installed in the Python environment."
    sub = str(params.get("subAction") or "type").lower()
    try:
        if sub == "type":
            text = str(params.get("value") or "")
            if not text:
                return False, "No text provided to type."
            pyautogui.write(text[:500], interval=0.02)
            return True, f'Typed "{text[:60]}" via keyboard.'
        if sub == "hotkey":
            raw_keys = params.get("keys") or []
            keys = [str(k).lower().strip() for k in raw_keys if str(k).lower().strip() in ALLOWED_SHORTCUT_KEYS]
            if not keys:
                return False, "No valid allowlisted keys specified."
            if len(keys) == 1:
                pyautogui.press(keys[0])
            else:
                pyautogui.hotkey(*keys)
            return True, f'Executed keyboard shortcut {" + ".join(keys)}.'
        return False, f'Unsupported keyboard action "{sub}".'
    except Exception as exc:
        return False, f"Keyboard automation failed: {exc}"


def set_system_volume(level: int) -> Tuple[bool, str]:
    level = max(0, min(100, int(level)))
    if IS_WINDOWS:
        try:
            from ctypes import POINTER, cast  # type: ignore
            from comtypes import CLSCTX_ALL  # type: ignore
            from pycaw.pycaw import AudioUtilities, IAudioEndpointVolume  # type: ignore
            devices = AudioUtilities.GetSpeakers()
            interface = devices.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
            volume = cast(interface, POINTER(IAudioEndpointVolume))
            volume.SetMasterVolumeLevelScalar(level / 100.0, None)
            return True, f"Windows master volume set to {level}%."
        except Exception as exc:
            return False, f"Audio endpoint adjustment failed: {exc}"
    return False, "pycaw volume control is Windows-only."


def set_screen_brightness(level: int) -> Tuple[bool, str]:
    level = max(5, min(100, int(level)))
    if sbc is None:
        return False, "screen-brightness-control package is not installed."
    try:
        sbc.set_brightness(level)
        return True, f"Display brightness set to {level}%."
    except Exception as exc:
        return False, f"Display brightness adjustment failed: {exc}"


def organize_downloads() -> Tuple[bool, str, Dict[str, Any]]:
    downloads = Path.home() / "Downloads"
    if not downloads.exists():
        return False, "Downloads directory does not exist.", {}
    moved: List[str] = []
    for entry in downloads.iterdir():
        if not entry.is_file() or entry.name.startswith("."):
            continue
        ext = entry.suffix.lower()
        dest_cat = "Other"
        for cat, exts in CATEGORY_MAP.items():
            if ext in exts:
                dest_cat = cat
                break
        if dest_cat == "Other":
            continue
        dest_dir = downloads / dest_cat
        dest_dir.mkdir(exist_ok=True)
        target = dest_dir / entry.name
        if target.exists():
            target = dest_dir / f"{entry.stem}_{int(time.time())}{entry.suffix}"
        shutil.move(str(entry), str(target))
        moved.append(f"{entry.name} -> {dest_cat}/")
        if len(moved) >= 120:
            break
    return True, f"Organized {len(moved)} file(s) in Downloads by category.", {"movedCount": len(moved), "sample": moved[:20]}


def find_duplicate_files(scope: str = "downloads") -> Tuple[bool, str, Dict[str, Any]]:
    root = Path.home() / ("Documents" if scope == "documents" else "Downloads")
    if not root.exists():
        return False, f'Folder "{root}" does not exist.', {}
    size_buckets: Dict[int, List[Path]] = {}
    for entry in root.iterdir():
        if entry.is_file():
            try:
                sz = entry.stat().st_size
                if sz > 0:
                    size_buckets.setdefault(sz, []).append(entry)
            except OSError:
                continue

    duplicates: List[Dict[str, Any]] = []
    for sz, paths in size_buckets.items():
        if len(paths) < 2:
            continue
        hashes: Dict[str, List[str]] = {}
        for p in paths[:20]:
            try:
                h = hashlib.sha256(p.read_bytes()[:1024 * 1024]).hexdigest()
                hashes.setdefault(h, []).append(p.name)
            except OSError:
                continue
        for h, names in hashes.items():
            if len(names) > 1:
                duplicates.append({"sizeBytes": sz, "files": names})

    return True, f"Found {len(duplicates)} duplicate file group(s) in {root.name}.", {"duplicates": duplicates[:25]}


def get_clipboard() -> Tuple[bool, str, Dict[str, Any]]:
    try:
        if IS_WINDOWS:
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-Command", "Get-Clipboard -Raw"],
                capture_output=True,
                text=True,
                timeout=4,
            )
            if proc.returncode == 0:
                text = (proc.stdout or "")[:8000]
                return True, "Read Windows clipboard.", {"text": text}
            return False, f"Clipboard read failed: {(proc.stderr or '').strip()}", {}
        if platform.system().lower() == "darwin":
            proc = subprocess.run(["pbpaste"], capture_output=True, text=True, timeout=4)
            return True, "Read macOS clipboard.", {"text": (proc.stdout or "")[:8000]}
        for cmd in (["xclip", "-selection", "clipboard", "-o"], ["xsel", "--clipboard", "--output"]):
            if shutil.which(cmd[0]):
                proc = subprocess.run(cmd, capture_output=True, text=True, timeout=4)
                if proc.returncode == 0:
                    return True, "Read clipboard.", {"text": (proc.stdout or "")[:8000]}
        return False, "No clipboard utility found on this host.", {}
    except Exception as exc:
        return False, f"Clipboard read failed: {exc}", {}


def set_clipboard(text: str) -> Tuple[bool, str, Dict[str, Any]]:
    clean = str(text or "")[:16000]
    try:
        if IS_WINDOWS:
            encoded = base64.b64encode(clean.encode("utf-8")).decode("ascii")
            ps = (
                f"$t=[System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('{encoded}'));"
                "Set-Clipboard -Value $t"
            )
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps],
                capture_output=True,
                text=True,
                timeout=4,
            )
            if proc.returncode == 0:
                return True, f"Copied {len(clean)} character(s) to Windows clipboard.", {"length": len(clean)}
            return False, f"Clipboard write failed: {(proc.stderr or '').strip()}", {}
        if platform.system().lower() == "darwin":
            proc = subprocess.run(["pbcopy"], input=clean, text=True, timeout=4)
            return proc.returncode == 0, "Updated macOS clipboard.", {"length": len(clean)}
        for cmd in (["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]):
            if shutil.which(cmd[0]):
                proc = subprocess.run(cmd, input=clean, text=True, timeout=4)
                if proc.returncode == 0:
                    return True, "Updated clipboard.", {"length": len(clean)}
        return False, "No clipboard utility found on this host.", {}
    except Exception as exc:
        return False, f"Clipboard write failed: {exc}", {}


def check_blender() -> Dict[str, Any]:
    candidates: List[str] = []
    which_path = shutil.which("blender")
    if which_path:
        candidates.append(which_path)
    if IS_WINDOWS:
        base = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Blender Foundation"
        if base.exists():
            for child in sorted(base.glob("Blender*"), reverse=True):
                exe = child / "blender.exe"
                if exe.exists():
                    candidates.append(str(exe))
    for cand in candidates:
        if os.path.exists(cand):
            try:
                proc = subprocess.run([cand, "--version"], capture_output=True, text=True, timeout=4)
                ver = (proc.stdout or "").strip().splitlines()[0] if proc.stdout else "Installed"
                return {"installed": True, "path": cand, "version": ver}
            except Exception:
                return {"installed": True, "path": cand, "version": "Detected"}
    return {"installed": False, "path": "", "version": ""}


def _run_probe_cmd(args: List[str], timeout: float = 2.0) -> Tuple[bool, str]:
    try:
        proc = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
        out = (proc.stdout or proc.stderr or "").strip()
        return proc.returncode == 0, out
    except Exception:
        return False, ""


def _running_process_names() -> set[str]:
    names: set[str] = set()
    if psutil is not None:
        try:
            for proc in psutil.process_iter(["name"]):
                nm = str(proc.info.get("name") or "").strip().lower()
                if nm:
                    names.add(nm)
        except Exception:
            pass
    return names


def check_local_ollama(base_url: str = "http://127.0.0.1:11434") -> Dict[str, Any]:
    import urllib.request
    clean_url = base_url.rstrip("/")
    try:
        req = urllib.request.Request(f"{clean_url}/api/tags", method="GET")
        with urllib.request.urlopen(req, timeout=1.8) as resp:
            raw = resp.read().decode("utf-8")
            parsed = json.loads(raw)
            models = [str(m.get("name") or "").strip() for m in parsed.get("models") or [] if m.get("name")]
            return {
                "ok": True,
                "baseUrl": clean_url,
                "models": models,
                "detail": f"Ollama local daemon active ({len(models)} model{'s' if len(models) != 1 else ''})",
            }
    except Exception as exc:
        return {
            "ok": False,
            "baseUrl": clean_url,
            "models": [],
            "detail": f"Ollama offline at {clean_url}: {exc}",
        }


def detect_dev_tools() -> Dict[str, Any]:
    procs = _running_process_names()
    home = Path.home()
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    # 1. Claude Code CLI
    claude_candidates = [
        shutil.which("claude"),
        str(home / "AppData/Roaming/npm/claude.cmd"),
        str(home / ".local/bin/claude.exe"),
        str(home / ".local/bin/claude"),
    ]
    claude_bin = next((c for c in claude_candidates if c and os.path.exists(c)), "")
    claude_ver = ""
    if claude_bin:
        ok, out = _run_probe_cmd([claude_bin, "--version"])
        if ok and out:
            claude_ver = out.splitlines()[0][:60]
    claude_auth = (home / ".claude.json").exists() or (home / ".claude/settings.json").exists()
    claude_running = any("claude" in p for p in procs)
    claude_res = {
        "id": "claude_code",
        "name": "Claude Code",
        "source": "companion",
        "installed": bool(claude_bin),
        "authenticated": bool(claude_bin and claude_auth),
        "running": claude_running,
        "version": claude_ver or None,
        "binaryPath": claude_bin or None,
        "detail": (
            f"Claude Code {claude_ver or 'CLI'} on Windows PC ({'session configured' if claude_auth else 'run claude login'})"
            if claude_bin
            else "Claude Code CLI not detected on Windows PC"
        ),
        "checkedAt": now_iso,
    }

    # 2. Cursor IDE
    local_app = Path(os.environ.get("LOCALAPPDATA", str(home / "AppData/Local")))
    cursor_candidates = [
        shutil.which("cursor"),
        str(local_app / "Programs/cursor/resources/app/bin/cursor.cmd"),
        str(local_app / "Programs/cursor/Cursor.exe"),
    ]
    cursor_bin = next((c for c in cursor_candidates if c and os.path.exists(c)), "")
    cursor_ver = ""
    if cursor_bin and not cursor_bin.lower().endswith("cursor.exe"):
        ok, out = _run_probe_cmd([cursor_bin, "--version"])
        if ok and out:
            cursor_ver = out.splitlines()[0][:60]
    cursor_running = any("cursor" in p for p in procs)
    cursor_installed = bool(cursor_bin or cursor_running)
    cursor_res = {
        "id": "cursor",
        "name": "Cursor",
        "source": "companion",
        "installed": cursor_installed,
        "authenticated": cursor_installed,
        "running": cursor_running,
        "version": cursor_ver or ("running" if cursor_running else None),
        "binaryPath": cursor_bin or None,
        "detail": (
            f"Cursor IDE {'running' if cursor_running else 'installed'} on Windows PC"
            if cursor_installed
            else "Cursor IDE not detected on Windows PC"
        ),
        "checkedAt": now_iso,
    }

    # 3. GitHub Copilot (gh copilot / VS Code / Cursor extension)
    gh_bin = shutil.which("gh") or ""
    gh_copilot_ok = False
    gh_auth_ok = False
    gh_ver = ""
    if gh_bin:
        ok_cp, out_cp = _run_probe_cmd([gh_bin, "copilot", "--version"])
        if ok_cp:
            gh_copilot_ok = True
            gh_ver = out_cp.splitlines()[0][:60]
        ok_auth, _ = _run_probe_cmd([gh_bin, "auth", "status"])
        gh_auth_ok = ok_auth
    ext_dirs = [home / ".vscode/extensions", home / ".cursor/extensions"]
    has_ext = False
    for ed in ext_dirs:
        if ed.exists():
            try:
                if any(child.name.lower().startswith("github.copilot") for child in ed.iterdir()):
                    has_ext = True
                    break
            except OSError:
                pass
    copilot_installed = bool(gh_copilot_ok or has_ext)
    copilot_res = {
        "id": "copilot",
        "name": "Copilot",
        "source": "companion",
        "installed": copilot_installed,
        "authenticated": bool((gh_copilot_ok and gh_auth_ok) or has_ext),
        "running": False,
        "version": gh_ver or ("ide-ext" if has_ext else None),
        "binaryPath": gh_bin if gh_copilot_ok else None,
        "detail": (
            f"Copilot CLI ready ({'gh authenticated' if gh_auth_ok else 'run gh auth login'})"
            if gh_copilot_ok
            else "GitHub Copilot IDE extension detected on Windows PC"
            if has_ext
            else "GitHub Copilot CLI / IDE extension not detected on Windows PC"
        ),
        "checkedAt": now_iso,
    }

    return {
        "devTools": {
            "claude_code": claude_res,
            "cursor": cursor_res,
            "copilot": copilot_res,
        },
        "ollama": check_local_ollama(),
    }


def dial_phone_number(phone: str) -> Tuple[bool, str, Dict[str, Any]]:
    raw = str(phone or "").strip()
    if not re.match(r"^[+0-9#*() -]{3,28}$", raw):
        return False, "Invalid phone number format.", {}
    compact = re.sub(r"[\s()-]+", "", raw)
    if len(compact) < 3:
        return False, "Phone number too short.", {}
    try:
        uri = f"tel:{compact}"
        if IS_WINDOWS:
            os.startfile(uri)  # type: ignore[attr-defined]
            return True, f"Handed off {compact} to Windows Phone Link / dialer.", {"uri": uri, "phone": compact}
        if platform.system().lower() == "darwin":
            subprocess.Popen(["open", uri], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return True, f"Handed off {compact} to system dialer.", {"uri": uri, "phone": compact}
        if shutil.which("xdg-open"):
            subprocess.Popen(["xdg-open", uri], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return True, f"Handed off {compact} to system dialer.", {"uri": uri, "phone": compact}
        return False, "No OS tel: handler available on this host.", {}
    except Exception as exc:
        return False, f"Phone dial handoff failed: {exc}", {}


class AgentHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        return

    def _allowed_origin(self) -> Optional[str]:
        origin = (self.headers.get("Origin") or "").strip()
        if not origin:
            return None
        try:
            parsed = urlparse(origin)
            host = (parsed.hostname or "").lower()
            if (
                host in {"127.0.0.1", "localhost", "aistudio.google.com"}
                or host.endswith(".run.app")
                or host.endswith(".web.app")
                or host.endswith(".firebaseapp.com")
            ):
                return origin
        except Exception:
            return None
        return None

    def _send_cors_headers(self) -> None:
        allowed = self._allowed_origin()
        if allowed:
            self.send_header("Access-Control-Allow-Origin", allowed)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Companion-Token")

    def _send_json(self, code: int, payload: Dict[str, Any]) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self._send_cors_headers()
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self) -> bool:
        tok = self.headers.get("X-Companion-Token", "").strip()
        return bool(tok) and hmac.compare_digest(tok, PAIRING_TOKEN)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/health":
            self._send_json(200, {
                "ok": True,
                "agent": "jarvis_windows_agent",
                "platform": platform.system(),
                "hostname": platform.node(),
                "port": PORT,
                "uptimeSeconds": int(time.time() - AGENT_START_TIME),
                "registeredDevices": len(REGISTERED_DEVICES),
                "ocrAvailable": OCR_ENGINE is not None,
                "ocrLanguages": detect_supported_ocr_languages(),
                "monitorsCount": len(list_monitors()),
                "screenCaptureAvailable": mss is not None and Image is not None,
                "mouseKeyboardAvailable": pyautogui is not None,
                "telemetryAvailable": psutil is not None,
                "windowControlAvailable": IS_WINDOWS,
            })
            return

        if not self._authorized():
            self._send_json(401, {"ok": False, "message": "Invalid or missing X-Companion-Token."})
            return

        if parsed.path == "/apps":
            apps = discover_installed_apps()
            self._send_json(200, {"ok": True, "message": f"Discovered {len(apps)} installed application(s).", "data": {"apps": apps}})
            return

        if parsed.path == "/monitors":
            mons = list_monitors()
            self._send_json(200, {"ok": True, "message": f"Detected {len(mons)} display monitor(s).", "data": {"monitors": mons}})
            return

        if parsed.path == "/windows":
            wins = list_open_windows()
            self._send_json(200, {"ok": True, "message": f"Found {len(wins)} open window(s).", "data": {"windows": wins}})
            return

        if parsed.path == "/system/telemetry":
            tel = get_hardware_telemetry()
            self._send_json(200, {"ok": True, "message": "Hardware telemetry collected.", "data": tel})
            return

        if parsed.path == "/clipboard":
            ok, msg, data = get_clipboard()
            self._send_json(200, {"ok": ok, "message": msg, "data": data})
            return

        if parsed.path == "/blender/check":
            info = check_blender()
            self._send_json(200, {
                "ok": True,
                "message": f"Blender {info['version']} detected." if info["installed"] else "Blender is not installed in standard PATH.",
                "data": info,
            })
            return

        if parsed.path == "/notifications/recent":
            data = get_recent_notifications()
            self._send_json(200, {
                "ok": True,
                "message": data.get("note") or "Notifications queried.",
                "data": data,
            })
            return

        if parsed.path == "/dev-tools":
            info = detect_dev_tools()
            self._send_json(200, {
                "ok": True,
                "message": "Probed local dev integrations and local Ollama daemon.",
                "data": info,
            })
            return

        self._send_json(404, {"ok": False, "message": "Unknown endpoint."})

    def do_POST(self) -> None:
        if not self._authorized():
            self._send_json(401, {"ok": False, "message": "Invalid or missing X-Companion-Token."})
            return

        length = int(self.headers.get("Content-Length", "0") or 0)
        raw_body = self.rfile.read(min(length, 1024 * 1024))
        try:
            params = json.loads(raw_body.decode("utf-8") or "{}")
        except Exception:
            self._send_json(400, {"ok": False, "message": "Invalid JSON body."})
            return

        path = urlparse(self.path).path

        if path == "/pair":
            device_id = str(params.get("deviceId") or "").strip()[:80]
            if not device_id:
                self._send_json(400, {"ok": False, "message": "deviceId is required for pairing."})
                return
            REGISTERED_DEVICES[device_id] = {
                "deviceId": device_id,
                "clientOrigin": str(params.get("clientOrigin") or "")[:120],
                "pairedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            }
            self._send_json(200, {
                "ok": True,
                "message": "Device paired with Python Windows Agent.",
                "data": {
                    "deviceId": device_id,
                    "hostname": platform.node(),
                    "platform": platform.system(),
                    "ocrAvailable": OCR_ENGINE is not None,
                    "ocrLanguages": detect_supported_ocr_languages(),
                    "registeredDevices": len(REGISTERED_DEVICES),
                },
            })
            return

        if path == "/launch":
            ok, msg, data = launch_installed_app(str(params.get("target") or params.get("appName") or ""))
            self._send_json(200, {"ok": ok, "message": msg, "data": data})
            return

        if path == "/window-control":
            ok, msg = control_window(str(params.get("subAction") or "focus"), str(params.get("target") or ""))
            self._send_json(200, {"ok": ok, "message": msg, "data": {"windows": list_open_windows()}})
            return

        if path == "/mouse":
            ok, msg = handle_mouse(params)
            self._send_json(200, {"ok": ok, "message": msg, "data": {}})
            return

        if path == "/keyboard":
            ok, msg = handle_keyboard(params)
            self._send_json(200, {"ok": ok, "message": msg, "data": {}})
            return

        if path == "/ocr/cancel":
            req_id = str(params.get("requestId") or "").strip()[:80]
            if req_id:
                CANCELLED_OCR_REQUESTS.add(req_id)
            removed = cleanup_temp_ocr_files(req_id)
            self._send_json(200, {
                "ok": True,
                "message": "Cancelled OCR capture request and purged temporary artifacts.",
                "data": {"cancelledRequestId": req_id, "cleanedFiles": removed},
            })
            return

        if path == "/ocr/cleanup":
            req_id = str(params.get("requestId") or "").strip()[:80]
            removed = cleanup_temp_ocr_files(req_id)
            self._send_json(200, {
                "ok": True,
                "message": f"Cleaned up {removed} temporary OCR screenshot(s).",
                "data": {"cleanedFiles": removed},
            })
            return

        if path == "/screenshot-ocr":
            if params.get("userApproved") is not True:
                self._send_json(403, {
                    "ok": False,
                    "message": "Explicit user approval is required before capturing the Windows screen.",
                    "data": {"requiresApproval": True},
                })
                return
            device_id = str(params.get("deviceId") or "").strip()[:80]
            if device_id and device_id not in REGISTERED_DEVICES:
                REGISTERED_DEVICES[device_id] = {
                    "deviceId": device_id,
                    "clientOrigin": str(params.get("clientOrigin") or "")[:120],
                    "pairedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                }
            ok, msg, data = capture_screen_with_ocr(
                device_id=device_id,
                target_mode=str(params.get("targetMode") or "primary"),
                monitor_index=int(params.get("monitorIndex") or 1),
                window_title=str(params.get("windowTitle") or ""),
                hwnd=params.get("hwnd"),
                language=str(params.get("language") or "en+bn"),
                preprocess=str(params.get("preprocess") or "auto"),
                retention_seconds=int(params.get("retentionSeconds") or 0),
                request_id=str(params.get("requestId") or ""),
            )
            self._send_json(200, {"ok": ok, "message": msg, "data": data})
            return

        if path == "/files/organize":
            ok, msg, data = organize_downloads()
            self._send_json(200, {"ok": ok, "message": msg, "data": data})
            return

        if path == "/files/duplicates":
            ok, msg, data = find_duplicate_files(str(params.get("target") or "downloads"))
            self._send_json(200, {"ok": ok, "message": msg, "data": data})
            return

        if path == "/system/volume":
            ok, msg = set_system_volume(int(params.get("value") or 50))
            self._send_json(200, {"ok": ok, "message": msg, "data": {}})
            return

        if path == "/system/brightness":
            ok, msg = set_screen_brightness(int(params.get("value") or 75))
            self._send_json(200, {"ok": ok, "message": msg, "data": {}})
            return

        if path == "/system/lock":
            if IS_WINDOWS:
                ctypes.windll.user32.LockWorkStation()
                self._send_json(200, {"ok": True, "message": "Windows workstation locked.", "data": {}})
            else:
                self._send_json(200, {"ok": False, "message": "Workstation lock is supported on Windows.", "data": {}})
            return

        if path == "/clipboard":
            ok, msg, data = set_clipboard(str(params.get("text") or params.get("value") or ""))
            self._send_json(200, {"ok": ok, "message": msg, "data": data})
            return

        if path == "/system/dial":
            ok, msg, data = dial_phone_number(str(params.get("phone") or ""))
            self._send_json(200, {"ok": ok, "message": msg, "data": data})
            return

        self._send_json(404, {"ok": False, "message": "Unknown endpoint."})


def main() -> None:
    try:
        server = ThreadingHTTPServer((HOST, PORT), AgentHandler)
    except OSError as exc:
        print(f"[August Python Agent] Port {PORT} unavailable ({exc}). Check if another instance is running or Windows Firewall blocked the port.")
        raise SystemExit(1)
    print(f"[August Python Agent] Listening on http://{HOST}:{PORT} ({platform.system()})")
    print(f"[August Python Agent] Pairing Token file: {TOKEN_FILE}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
