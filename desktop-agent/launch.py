"""Native confirmation and dispatch happen in the same guarded process."""
import os
import ctypes
from pathlib import Path
import subprocess
import time
from urllib.parse import quote, urlsplit
from safety import guard, confirm


def activity_monitor_attached():
    import activity
    return activity.state is not None

SYSTEM = Path(os.environ["SystemRoot"]) / "System32"
APPS = {"notepad":"notepad.exe", "calculator":"calc.exe","paint":"mspaint.exe","taskmanager":"taskmgr.exe",
        "word":"winword.exe","excel":"excel.exe","powerpoint":"powerpnt.exe","terminal":"wt.exe",
        "vscode":"Code.exe","edge":"msedge.exe","chrome":"chrome.exe","explorer":"explorer.exe"}
WHATSAPP_APP_ID = r"shell:AppsFolder\5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App"
URIS = {"camera":"microsoft.windows.camera:", "settings":"ms-settings:", "spotify":"spotify:", "whatsapp":"whatsapp:"}


class LaunchError(ValueError):
    def __init__(self, code):
        self.code = code


def chrome_window_visible(exe):
    import win32gui
    import win32process
    import win32ts
    from live_tools import process_path
    expected = os.path.normcase(os.path.realpath(exe))
    session = win32ts.ProcessIdToSessionId(os.getpid())
    found = []
    def inspect(hwnd, _):
        try:
            if (win32gui.IsWindowVisible(hwnd) and win32gui.GetClassName(hwnd) == "Chrome_WidgetWin_1"
                    and win32ts.ProcessIdToSessionId(win32process.GetWindowThreadProcessId(hwnd)[1]) == session
                    and process_path(hwnd) == expected):
                found.append(hwnd)
        except Exception:
            pass
        return True
    win32gui.EnumWindows(inspect, None)
    return bool(found)


def resolve(name):
    import winreg
    if name=="explorer":
        return Path(os.environ["SystemRoot"]) / APPS[name]
    exe=APPS[name]
    if (SYSTEM/exe).is_file():
        return SYSTEM/exe
    if name=="chrome":
        for key in ("ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"):
            if os.environ.get(key):
                path = Path(os.environ[key]) / "Google/Chrome/Application/chrome.exe"
                if path.is_file():
                    return path
    if name=="terminal":
        return Path(os.environ["LOCALAPPDATA"])/"Microsoft/WindowsApps/wt.exe"
    if name=="vscode":
        for base in (Path(os.environ["LOCALAPPDATA"])/"Programs",Path(os.environ["ProgramFiles"])):
            if (base/"Microsoft VS Code/Code.exe").is_file():
                return base/"Microsoft VS Code/Code.exe"
    for root in (winreg.HKEY_CURRENT_USER,winreg.HKEY_LOCAL_MACHINE):
        try:
            path=Path(winreg.QueryValue(root,"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\"+exe))
            if path.is_absolute() and path.name.lower()==exe.lower() and path.is_file():
                return path
        except OSError:
            pass
    raise LaunchError("APP_NOT_FOUND")


def direct_installation(name, exe):
    roots = []
    if name == "chrome":
        for key in ("ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"):
            if os.environ.get(key):
                roots.append(Path(os.environ[key]) / "Google/Chrome/Application/chrome.exe")
    elif name in ("notepad", "calculator", "paint"):
        roots.append(SYSTEM / APPS[name])
    # Reject redirection to any executable other than the expected fixed path.
    real = os.path.normcase(os.path.realpath(exe))
    return any(real == os.path.normcase(os.path.abspath(path)) for path in roots)


def launch(body):
    guard()
    kind=body["type"]
    args=[]
    verify_chrome=False
    if kind=="lock_screen":
        confirm("Lock this Windows session?")
        guard()
        if not ctypes.windll.user32.LockWorkStation():
            raise ValueError("Lock request failed.")
        return "Lock requested."
    if kind=="close_app":
        from live_tools import executable, check, bind
        import win32gui
        hwnd=win32gui.GetForegroundWindow()
        scope=bind(hwnd)
        if executable(hwnd)!=APPS.get(body["app"],"").lower():
            raise ValueError("Focus the exact window first.")
        confirm("Request close of only this window, including its tabs? Unsaved work may be lost.\n"+scope["title"])
        check(scope)
        guard()
        win32gui.PostMessage(hwnd,0x0010,0,0)
        return "Close requested. Check unsaved work."
    if kind=="open_app":
        name=body["app"]
        if name=="whatsapp" and body.get("_directOpen") is True and activity_monitor_attached():
            # Activate only the installed app identity. Never pass a phone number,
            # chat, URI or message from the request into the shell.
            guard()
            try:
                subprocess.Popen([str(resolve("explorer")),WHATSAPP_APP_ID],
                                 stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            except OSError:
                raise LaunchError("APP_LAUNCH_FAILED") from None
            return "Requested WhatsApp to open. No message was sent."
        if name in URIS:
            confirm("Open registered application "+URIS[name]+"?")
            guard()
            os.startfile(URIS[name])
            return "Launch requested."
        exe=resolve(name)
        verify_chrome=name=="chrome"
        if verify_chrome and chrome_window_visible(exe):
            guard()
            return "Chrome is already open."
    elif kind=="open_folder":
        from workspace import folder
        target=folder(Path.home()/body["folder"].capitalize())
        exe=resolve("explorer")
        args=[str(target)]
    elif kind in ("open_url","new_tab","new_window","google_search","youtube_search","handoff"):
        exe=resolve("chrome")
        url=body.get("url") or "about:blank"
        if kind in ("google_search","youtube_search"):
            base="https://www.google.com/search?q=" if kind=="google_search" else "https://www.youtube.com/results?search_query="
            url=base+quote(body["query"])
        if url!="about:blank":
            if "://" not in url:
                url="https://"+url
            parsed=urlsplit(url)
            if parsed.scheme not in ("http","https") or not parsed.hostname or parsed.username or parsed.password or "\\" in url:
                raise ValueError("Invalid web address.")
        args=["--new-window" if kind=="new_window" else "--new-tab",url]
    else:
        raise ValueError("Unsupported launch.")
    if not exe.is_file():
        raise LaunchError("APP_NOT_FOUND")
    direct = (kind == "open_app" and body.get("_directOpen") is True and
              activity_monitor_attached() and direct_installation(body["app"],exe))
    if kind!="handoff" and not direct:
        confirm("Launch this application once?\n"+str(exe)+"\n"+"\n".join(args))
    guard()
    try:
        subprocess.Popen([str(exe),*args],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    except OSError:
        raise LaunchError("APP_LAUNCH_FAILED") from None
    if verify_chrome:
        until=time.monotonic()+3
        while time.monotonic()<until:
            guard()
            if chrome_window_visible(exe):
                guard()
                return "Chrome is open."
            time.sleep(.1)
    return "Launch requested. I could not verify a new window; check before retrying."
