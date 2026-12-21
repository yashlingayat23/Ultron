"""Local profile grants, offline workday and isolated, read-only comparison."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import time
import uuid
from urllib.parse import urlsplit

import win32crypt
import win32gui
from safety import confirm, guard

VERSION = 2
def grant_digest(data):
    definition={k:v for k,v in data.items() if k!="digest"}
    digest=hashlib.sha256(json.dumps(definition,sort_keys=True).encode())
    for module in ("workspace.py","windows.py","public_pages.py","launch.py","local_files.py","outputs.py"):
        digest.update(Path(__file__).with_name(module).read_bytes())
    return digest.hexdigest()

PROFILE = Path(os.environ["LOCALAPPDATA"]) / "Ultron" / "workspace.bin"


def folder(raw):
    path = Path(raw)
    if not path.is_absolute() or path.drive.startswith("\\") or ".." in path.parts or not path.is_dir():
        raise ValueError("Select an existing local directory.")
    for part in (path, *path.parents):
        if part.is_symlink() or part.is_junction():
            raise ValueError("Linked folders are excluded.")
    return path.resolve(strict=True)


def save_profile(data):
    guard()
    PROFILE.parent.mkdir(exist_ok=True)
    folder(PROFILE.parent)
    encrypted = win32crypt.CryptProtectData(json.dumps(data).encode(), "Ultron workspace", None, None, None, 1)
    tmp = PROFILE.with_name(uuid.uuid4().hex)
    with tmp.open("xb") as out:
        out.write(encrypted)
    tmp.replace(PROFILE)


def reviewed_files(browser):
    from launch import resolve
    relative="Microsoft/Edge/Application/msedge.exe" if browser=="edge" else "Google/Chrome/Application/chrome.exe"
    candidate=next((Path(os.environ[k])/relative for k in ("ProgramFiles","ProgramFiles(x86)","LOCALAPPDATA")
                    if k in os.environ and (Path(os.environ[k])/relative).is_file()),None)
    if candidate is None:
        raise ValueError("Configured browser missing.")
    files={}
    for key,path in {"editor":resolve("vscode"),"browser":candidate,"explorer":resolve("explorer")}.items():
        folder(path.parent)
        if path.is_symlink() or not path.is_file() or path.stat().st_file_attributes & 0x400:
            raise ValueError("Unsupported installation.")
        stat=path.stat()
        files[key]=[str(path.resolve(strict=True)),stat.st_dev,stat.st_ino,stat.st_size,stat.st_mtime_ns]
    return files


def profile():
    guard()
    if not PROFILE.is_file():
        raise ValueError("Choose Set up workspace in the tray.")
    data = json.loads(win32crypt.CryptUnprotectData(PROFILE.read_bytes(),None,None,None,1)[1])
    if data.get("digest")!=grant_digest(data) or data.get("version") != VERSION or data.get("browser") not in ("edge","chrome"):
        raise ValueError("Review workspace settings again.")
    for key in ("project","work","notes"):
        if str(folder(data[key])) != data[key]:
            raise ValueError("Workspace changed.")
    if data.get("executables")!=reviewed_files(data["browser"]):
        raise ValueError("Application identity changed. Review setup again.")
    return data


def setup():
    import tkinter as tk
    from tkinter import filedialog, messagebox
    root = tk.Tk()
    root.withdraw()
    root.attributes("-topmost", True)
    data = {"version":VERSION}
    for key, label in (("project","Trusted VS Code project"),("work","Work folder"),("notes","New text notes")):
        choice = filedialog.askdirectory(title=label, parent=root, mustexist=True)
        if not choice:
            raise ValueError("Setup cancelled.")
        data[key] = str(folder(choice))
    data["browser"] = "edge" if messagebox.askyesno("Browser","Use Edge? Choose No for Chrome.",parent=root) else "chrome"
    root.destroy()
    data["executables"]=reviewed_files(data["browser"])
    paths="\n".join(item[0] for item in data["executables"].values())
    confirm(f"Replace workspace grant v{VERSION}? Enable separately in tray after setup.\n{paths}\n\n"
            f"Start my workday: VS Code ({data['project']}), Explorer ({data['work']}), {data['browser']} blank tab. "
            "No scripts requested. Apps can run their own extensions and network activity.\n"
            "Work folder: locally reviewed .txt/.md search, preview, open and exclusive copy.\n"
            f"New text notes only in {data['notes']}. Public page comparisons use isolated Edge after separate approval.\n"
            "Nearby speech can trigger the routine while enabled. No provider uploads.")
    data["digest"]=grant_digest(data)
    save_profile(data)
    return "Workspace saved."


def visible(exe, title=""):
    from live_tools import process_path
    found = []
    def inspect(hwnd, _):
        try:
            if win32gui.IsWindowVisible(hwnd) and process_path(hwnd)==os.path.normcase(exe) and (not title or title.casefold() in [part.strip().casefold() for part in win32gui.GetWindowText(hwnd).split(" - ")]):
                found.append(hwnd)
        except Exception:
            pass
    win32gui.EnumWindows(inspect,None)
    return bool(found)


def explorer_open(work):
    from win32com.client import Dispatch
    for window in Dispatch("Shell.Application").Windows():
        try:
            if Path(window.Document.Folder.Self.Path).resolve() == work:
                return True
        except Exception:
            pass
    return False


def workday():
    grant = profile()
    work = folder(grant["work"])
    editor,browser,explorer=(grant["executables"][k][0] for k in ("editor","browser","explorer"))
    steps = [
        (lambda:visible(editor,Path(grant["project"]).name),lambda:subprocess.Popen([editor,grant["project"]])),
        (lambda:explorer_open(work),lambda:subprocess.Popen([explorer,str(work)])),
        (lambda:visible(browser),lambda:subprocess.Popen([browser,"about:blank"])),
    ]
    for index, (verify, launch) in enumerate(steps):
        if profile()!=grant:
            raise ValueError("Grant changed.")
        if not verify():
            guard()
            if profile()!=grant:
                raise ValueError("Grant changed.")
            guard()
            launch()
            for _ in range(35):
                time.sleep(.25)
                guard()
                if verify():
                    break
            else:
                raise ValueError(f"Verified {index} of 3 windows. Next launch unverified.")
    guard()
    if profile()!=grant or not all(verify() for verify,_ in steps):
        raise ValueError("Workspace changed. Inspect launched windows.")
    return "Verified editor window by project name, work folder and browser window."


def note(root, body, verify=guard):
    root = folder(root)
    if not body.strip() or len(body)>16000:
        raise ValueError("Use a shorter non-empty note.")
    target = root / ("Ultron-" + uuid.uuid4().hex + ".txt")
    guard()
    from outputs import publish
    return publish(target,body.encode("utf8"),verify)


def read_pages(browser, urls, load=None):
    from public_pages import fetch
    load=load or fetch
    rows=[]
    for url in urls:
        guard()
        html=load(url)
        guard()
        page = browser.new_page(accept_downloads=False,java_script_enabled=False,service_workers="block")
        try:
            def restrict(route):
                req=route.request
                if req.url==url and req.method=="GET" and req.resource_type=="document" and req.frame==page.main_frame:
                    guard()
                    route.fulfill(status=200,body=html,content_type="text/html",
                                  headers={"Content-Security-Policy":"default-src 'none'; sandbox"})
                else:
                    route.abort()
            page.route("**/*",restrict)
            guard()
            response = page.goto(url,wait_until="domcontentloaded",timeout=12000)
            if not response or not response.ok or page.url!=url:
                raise ValueError("Source unavailable or redirected.")
            text = " ".join(page.locator("body").inner_text(timeout=2500).split())[:700]
            if not text:
                raise ValueError("No readable page text.")
            rows.append((page.title()[:140],url,text))
        finally:
            page.close()
    return rows


def compare(rows):
    def terms(text):
        return set(re.findall(r"[a-z]{5,}",text.lower()))-{"about","their","which","there","these","would"}
    a,b = [terms(r[2]) for r in rows]
    def labels(words):
        return ", ".join(sorted(words)[:8]) or "none"
    summary = f"Common terms: {labels(a&b)}\nOnly in first excerpt: {labels(a-b)}\nOnly in second excerpt: {labels(b-a)}"
    return summary+"\n\n"+"\n\n".join(f"{title}\n{url}\nExcerpt: {text}" for title,url,text in rows)


def local(body):
    guard()
    if body["type"]=="setup":
        return setup()
    if body["type"]=="workday":
        return workday()
    from live_tools import check
    if body.get("mode")!="Act":
        raise ValueError("Act mode required.")
    check(body["scope"])
    data=profile()
    content=body["content"]
    if body["type"]=="files":
        from local_files import operate
        def verify():
            check(body["scope"])
            if profile()!=data:
                raise ValueError("Workspace changed.")
        return operate(data["work"],body["operation"],content,verify)
    if body["type"] in ("compare","research"):
        from playwright.sync_api import sync_playwright
        urls=content.split()
        if len(urls)!=2:
            raise ValueError("Provide two exact HTTPS page URLs.")
        for url in urls:
            parsed=urlsplit(url)
            if (parsed.scheme!="https" or not parsed.hostname or parsed.username or parsed.password or
                    parsed.fragment or parsed.port not in (None,443) or "\\" in url):
                raise ValueError("Only HTTPS pages without credentials or fragments.")
        research=body["type"]=="research"
        purpose=" for separately reviewed Gemini synthesis" if research else " and create a comparison note in "+data["notes"]
        confirm("Fetch only these two public pages in isolated Edge"+purpose+"?\n"+"\n".join(urls))
        check(body["scope"])
        with sync_playwright() as pw:
            browser=pw.chromium.launch(channel="msedge",headless=True)
            try:
                rows=read_pages(browser,urls)
                if research:
                    check(body["scope"])
                    guard()
                    return {"sources":rows}
                content=compare(rows)
            finally:
                browser.close()
    else:
        confirm("Create a new text note in "+data["notes"]+"?\n"+content)
    check(body["scope"])
    if profile()!=data:
        raise ValueError("Workspace changed.")
    def approved():
        check(body["scope"])
        if profile()!=data:
            raise ValueError("Workspace changed.")
    return "Verified new note: "+note(data["notes"],content,approved)
