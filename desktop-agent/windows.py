"""One structured command per process. No shell or model-generated scripts."""
from safety import confirm, guard
import uuid
import hashlib
import ctypes
import json
import os
from pathlib import Path
import subprocess
import sys
import time
from urllib.parse import urlencode, urlsplit

HERE = Path(__file__).resolve().parent
GROUPS = {
    "Images": "jpg jpeg png webp gif bmp heic",
    "Documents": "doc docx pdf txt ppt pptx xls xlsx csv rtf",
    "Media": "mp3 wav flac mp4 mkv mov avi",
    "Archives": "zip rar 7z tar gz",
}
def fingerprint(file):
    with file.open("rb") as stream:
        stat=os.fstat(stream.fileno())
        return [stat.st_dev,stat.st_ino,stat.st_size,stat.st_mtime_ns,hashlib.file_digest(stream, "sha256").hexdigest()]


def record(journal, entries):
    tmp=journal.with_name(".moves-"+uuid.uuid4().hex+".tmp")
    with tmp.open("x",encoding="utf8") as out:
        json.dump(entries,out)
        out.flush()
        os.fsync(out.fileno())
    os.replace(tmp,journal)


def organize(root, undo=False):
    from workspace import folder
    root=folder(root)
    root_id=root.stat().st_ino
    journal=HERE/".moves.json"
    if journal.is_symlink() or journal.is_junction():
        raise ValueError("Journal unavailable.")
    entries=json.loads(journal.read_text(encoding="utf8")) if journal.exists() else []
    if not isinstance(entries,list) or any(len(entry)!=4 or not isinstance(entry[2],list) or entry[3] not in ("planned","moved") for entry in entries):
        raise ValueError("Legacy journal lacks verification data. Review manually.")
    remaining=[]
    for name,group,expected,state in entries:
        if group not in GROUPS or Path(name).name!=name or name in ("",".","..") or ":" in name:
            raise ValueError("Invalid journal.")
        original=root/name
        target=root/group/name
        if target.parent.exists():
            folder(target.parent)
        # A crash immediately before a move or after undo leaves the original.
        if not target.exists() and original.is_file() and not original.is_symlink() and fingerprint(original)==expected:
            continue
        remaining.append([name,group,expected,state])
    if remaining and not undo:
        raise ValueError("Undo or reconcile the previous batch first.")
    skipped=0
    if not undo:
        for file in root.iterdir():
            if not file.is_file() or file.is_symlink() or file.name.startswith((".","~")):
                continue
            for group, extensions in GROUPS.items():
                if file.suffix[1:].lower() in extensions.split():
                    dest=root/group/file.name
                    if dest.parent.exists():
                        folder(dest.parent)
                    if dest.exists() or dest.is_symlink():
                        skipped+=1
                    else:
                        remaining.append([file.name,group,fingerprint(file),"planned"])
                    break
    if not remaining:
        return "No organization to undo." if undo else "No eligible files to move."
    if len(remaining)>40:
        raise ValueError("Too many files to review. Choose a smaller batch manually.")
    for index in range(0,len(remaining),6):
        confirm(("Undo moves in " if undo else "Organize files in ")+str(root)+
                f"? Review {index+1}-{min(index+6,len(remaining))} of {len(remaining)}.\n"+
                "\n".join(f"{name}  ({group})" for name,group,_,_ in remaining[index:index+6]))
    moved=0
    guard()
    record(journal,remaining)
    for entry in remaining[:]:
        name,group,expected,_=entry
        parent=root/group
        source,dest=root/name,parent/name
        if undo:
            source,dest=dest,source
        guard()
        if folder(root)!=root or root.stat().st_ino!=root_id:
            raise ValueError("Downloads directory changed.")
        if not undo:
            parent.mkdir(exist_ok=True)
        folder(parent)
        parent_id=parent.stat().st_ino
        if (not source.is_file() or source.is_symlink() or dest.exists() or dest.is_symlink()
                or fingerprint(source)!=expected):
            skipped+=1
            continue
        guard()
        if folder(parent)!=parent or parent.stat().st_ino!=parent_id or root.stat().st_ino!=root_id:
            raise ValueError("Directory changed.")
        if fingerprint(source)!=expected:
            raise ValueError("File changed before move.")
        guard()
        source.rename(dest)
        if fingerprint(dest)!=expected:
            raise ValueError("Move unverified. Inspect Downloads.")
        moved+=1
        if undo:
            remaining.remove(entry)
        else:
            entry[3]="moved"
        record(journal,remaining)
    return f"Moved {moved} files. Skipped {skipped}."


def focus_target():
    import win32gui
    handle = win32gui.GetForegroundWindow()
    title = win32gui.GetWindowText(handle)
    if not handle or not title:
        raise ValueError("Focus a window and try again.")
    return handle, title


def interact(kind, value, intent=""):
    from live_tools import bind, check, controls, protected
    import win32gui
    handle, title = focus_target()
    scope = bind(handle)
    if kind in ("click","scroll","shortcut"):
        from live_tools import core_control
        return core_control(scope,kind,value,intent)
    initial = controls(handle)
    focused = [row for row,c in initial.values() if row["focused"]]
    if kind == "inspect":
        confirm(f"Read visible control names from {title} into Ultron chat history?")
    elif kind == "copy_word":
        confirm(f"Transfer the selection in {title} as plain text into a new Word document?")
    else:
        raise ValueError("Unknown interaction.")
    time.sleep(.25)
    current = controls(check(scope))
    if kind in ("shortcut","scroll","copy_word") and (len(focused)!=1 or
            focused != [r for r,c in current.values() if r["focused"]]):
        raise ValueError("Focus unavailable or changed.")
    if win32gui.GetForegroundWindow() != handle:
        raise ValueError("Window changed. Command cancelled.")
    if kind == "copy_word":
        from win32com.client import Dispatch
        def selection_text():
            if not focused:
                raise ValueError("Focus a supported selection.")
            control=current[focused[0]["id"]][1]
            if protected(control):
                raise ValueError("Protected selection.")
            ranges=control.iface_text.GetSelection()
            if ranges.Length!=1:
                raise ValueError("Select one range.")
            return ranges.GetElement(0).GetText(2001)
        check(scope)
        selection=selection_text()
        if not selection or len(selection)>2000:
            raise ValueError("Select up to 2000 characters.")
        confirm("Transfer exactly this selection to a new Word document?\n"+selection)
        check(scope)
        if selection_text()!=selection:
            raise ValueError("Selection changed.")
        guard()
        word=Dispatch("Word.Application")
        guard()
        word.Visible=True
        guard()
        doc=word.Documents.Add()
        guard()
        doc.Range(0,0).InsertAfter(selection)
        guard()
        if doc.Content.Text.rstrip("\r")!=selection.rstrip("\r"):
            raise ValueError("Document unverified.")
        return "Copied selected text into a new Word document."
    if kind == "inspect":
        return title + "\n" + ", ".join(dict.fromkeys(r["name"] for r,c in current.values()))[:1500]

def capture():
    from live_tools import bind, observe
    handle, _ = focus_target()
    scope=bind(handle)
    return {"image":observe(scope,True)["image"],"scope":scope}


def project(run, approved):
    from workspace import folder
    root=folder(approved)
    if not root.is_dir():
        raise ValueError("Project directory missing.")
    from workspace import profile
    grant=profile()
    if str(root)!=grant["project"]:
        raise ValueError("Project grant changed.")
    exe=Path(grant["executables"]["editor"][0])
    if run:
        node = Path(sys.argv[1])
        npm = node.parent / "node_modules/npm/bin/npm-cli.js"
        package = json.loads((root / "package.json").read_text(encoding="utf8"))
        script = package.get("scripts", {}).get("dev")
        if not npm.is_file() or not script:
            raise ValueError("Project needs npm and a dev script.")
        hooks = {k:v for k,v in package["scripts"].items() if k in ("predev","dev","postdev")}
        confirm(f"Run npm run dev in {root}?\n\n{hooks}\n\nThis executes project code including npm hooks. Only approve trusted projects.")
        if json.loads((root / "package.json").read_text(encoding="utf8")) != package:
            raise ValueError("Project changed after review.")
        if profile()!=grant:
            raise ValueError("Workspace changed before execution.")
        guard()
        subprocess.Popen([str(node), str(npm), "run", "dev"], cwd=root,
                         creationflags=subprocess.CREATE_NEW_CONSOLE, close_fds=True)
    if profile()!=grant:
        raise ValueError("Workspace changed.")
    guard()
    subprocess.Popen([str(exe), str(root)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return "Started the dev command and opened VS Code." if run else "Opened your project in VS Code."


def shortlist(query):
    from playwright.sync_api import sync_playwright
    if not query or len(query) > 200:
        raise ValueError("Provide a short search topic.")
    confirm(f"Send this search to DuckDuckGo and read up to five public results?\n{query}")
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=False)
        try:
            page = browser.new_page(accept_downloads=False)
            guard()
            page.goto("https://duckduckgo.com/?" + urlencode({"q": query}), wait_until="domcontentloaded", timeout=18000)
            links = page.locator('a[data-testid="result-title-a"]')
            links.first.wait_for(timeout=12000)
            rows = []
            for link in links.all()[:5]:
                url = link.get_attribute("href") or ""
                if urlsplit(url).scheme == "https":
                    rows.append(link.inner_text()[:120] + "\n" + url[:500])
            return "\n\n".join(rows) or "No usable search results."
        finally:
            browser.close()


def execute(command):
    guard()
    ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
    kind, value = command["type"], command.get("key", "")
    if kind in ("open_app","close_app","open_folder","new_tab","new_window","google_search","youtube_search","open_url","lock_screen","handoff"):
        from launch import launch
        return launch(command)
    if kind=="dispatch_guard":
        import activity
        if activity.state is None or time.time()*1000>=command["expires"]:
            raise ValueError("Review expired or monitoring unavailable.")
        from live_tools import check
        check(command["scope"])
        guard()
        return {"checked":int(time.time()*1000)}
    if kind=="disclosure":
        from disclosure import review
        return review(command["serialized"])
    if kind in ("workday","setup","note","compare","research","files"):
        from workspace import local
        return local(command)
    if kind == "summary":
        from win32com.client import Dispatch
        Dispatch("SAPI.SpVoice").Speak("Workday ready." if command["ok"] else "Workday stopped. Check the workspace setup.",16)
        return "Spoken."
    if kind in ("bind", "observe", "effect"):
        from live_tools import dispatch
        return dispatch(command)
    if kind == "authorize":
        if value:
            confirm(value)
        return {"allowed": True}
    if kind == "type_text":
        raise ValueError("External editor lacks atomic writes. Use the Live session draft.")
    if kind == "media":
        from input_batch import chord
        import win32gui
        codes = {"play_pause":179, "next":176, "previous":177, "mute":173, "volume_up":175, "volume_down":174}
        if value not in codes:
            raise ValueError("Unsupported media key.")
        confirm("Send "+value+(" five times?" if value.startswith("volume") else " once?"))
        hwnd = win32gui.GetForegroundWindow()
        for _ in range(5 if value.startswith("volume") else 1):
            chord(hwnd,(codes[value],))
        return "Sent media key."
    if kind in ("click", "shortcut", "inspect", "scroll", "copy_word"):
        return interact(kind, value, command.get("intent",""))
    if kind == "screen":
        return capture()
    if kind == "brightness":
        import screen_brightness_control as monitor
        level = int(value)
        if not 5 <= level <= 100:
            raise ValueError("Use 5 to 100 percent.")
        confirm(f"Set laptop display brightness to {level}%?")
        guard()
        monitor.set_brightness(level, display=0)
        return f"Display brightness is {monitor.get_brightness(display=0)[0]}%."
    if kind == "organize":
        return organize(Path.home() / "Downloads", value == "undo")
    if kind == "project":
        from workspace import profile
        root=profile()["project"]
        if value=="open":
            confirm("Open this approved project in VS Code? "+root)
        return project(value=="run",root)
    if kind == "shortlist":
        return shortlist(command.get("query", ""))
    if kind == "photoshop":
        paths = sorted(Path(os.environ["ProgramFiles"]).glob("Adobe/Adobe Photoshop */Photoshop.exe"))
        if not paths:
            raise ValueError("Photoshop is not installed in Program Files.")
        confirm("Start "+str(paths[-1])+" operation "+value+"?")
        guard()
        subprocess.Popen([str(paths[-1])], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if value == "new":
            from pywinauto import Desktop
            target = Desktop(backend="uia").window(title_re=".*Photoshop.*", class_name="Photoshop")
            target.wait("ready", timeout=35)
            guard()
            target.set_focus()
            from input_batch import chord
            chord(target.wrapper_object().handle,("ctrl","n"))
            return "Requested the Photoshop new document dialog."
        return "Started Photoshop."
    raise ValueError("Unsupported Windows command.")


if __name__ == "__main__":
    try:
        body = json.load(sys.stdin)
        import activity
        if "_activity" in body:
            activity.attach(body.pop("_activity"))
        result = execute(body)
        print(json.dumps(result if isinstance(result, dict) else {"message": result}))
    except TimeoutError:
        print(json.dumps({"error":"Windows read timed out.", "code":"READ_TRANSIENT"}))
    except Exception as exc:
        if isinstance(exc, ValueError) and getattr(exc,"code",None) in {
            "APP_NOT_FOUND", "APP_LAUNCH_FAILED", "APPROVAL_DECLINED", "APPROVAL_EXPIRED"
        }:
            print(json.dumps({"error":"Windows stopped the request.", "code":exc.code}))
        else:
            print(json.dumps({"error": str(exc)[:300] if type(exc) is ValueError else "Windows could not verify this action."}))
