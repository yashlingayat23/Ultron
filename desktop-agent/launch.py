"""Native confirmation and dispatch happen in the same guarded process."""
import os
import ctypes
from pathlib import Path
import subprocess
from urllib.parse import quote, urlsplit
from safety import guard, confirm

SYSTEM = Path(os.environ["SystemRoot"]) / "System32"
APPS = {"notepad":"notepad.exe", "calculator":"calc.exe","paint":"mspaint.exe","taskmanager":"taskmgr.exe",
        "word":"winword.exe","excel":"excel.exe","powerpoint":"powerpnt.exe","terminal":"wt.exe",
        "vscode":"Code.exe","edge":"msedge.exe","chrome":"chrome.exe","explorer":"explorer.exe"}
URIS = {"camera":"microsoft.windows.camera:", "settings":"ms-settings:", "spotify":"spotify:", "whatsapp":"whatsapp:"}


def resolve(name):
    import winreg
    if name=="explorer":
        return Path(os.environ["SystemRoot"]) / APPS[name]
    exe=APPS[name]
    if (SYSTEM/exe).is_file():
        return SYSTEM/exe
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
    raise ValueError("Application unavailable.")


def launch(body):
    guard()
    kind=body["type"]
    args=[]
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
        if name in URIS:
            confirm("Open registered application "+URIS[name]+"?")
            guard()
            os.startfile(URIS[name])
            return "Launch requested."
        exe=resolve(name)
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
        raise ValueError("Application unavailable.")
    if kind!="handoff":
        confirm("Launch this application once?\n"+str(exe)+"\n"+"\n".join(args))
    guard()
    subprocess.Popen([str(exe),*args],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    return "Launch requested. Check the target window."
