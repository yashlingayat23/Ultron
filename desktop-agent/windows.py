"""One structured command per process. No shell or model-generated scripts."""
import base64
import ctypes
import io
import json
import os
import shutil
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
KEYS = {
    "copy": ("ctrl", "c"), "paste": ("ctrl", "v"), "select all": ("ctrl", "a"),
    "undo": ("ctrl", "z"), "redo": ("ctrl", "y"), "save": ("ctrl", "s"),
    "new document": ("ctrl", "n"), "find": ("ctrl", "f"),
    "next tab": ("ctrl", "tab"), "previous tab": ("ctrl", "shift", "tab"),
    "back": ("alt", "left"), "forward": ("alt", "right"),
    "refresh": ("f5",), "escape": ("esc",), "tab": ("tab",),
    "enter": ("enter",), "page up": ("pageup",), "page down": ("pagedown",)
}


def confirm(message):
    # Foreground, topmost, default No. Approval stays on the physical device.
    if ctypes.windll.user32.MessageBoxW(None, message, "Ultron | Confirm on this laptop", 0x50134) != 6:
        raise ValueError("Cancelled on the laptop.")


def organize(root, undo=False):
    journal = HERE / ".moves.json"
    if not root.is_dir() or root.is_junction() or root.is_symlink():
        raise ValueError("Downloads folder unavailable.")
    if undo:
        if not journal.exists():
            return "No organization to undo."
        entries = json.loads(journal.read_text(encoding="utf8"))
    else:
        entries = []
        for file in root.iterdir():
            if not file.is_file() or file.is_symlink() or file.name.startswith((".", "~")):
                continue
            for group, extensions in GROUPS.items():
                if file.suffix[1:].lower() in extensions.split():
                    entries.append([file.name, group])
                    break
    if not entries:
        return "No supported files to move."
    confirm(("Undo organization of " if undo else "Organize ") + str(len(entries)) +
            " Downloads files?\nExisting files will be skipped. Only the last batch can be undone.\n\n" +
            "\n".join(f"{name}  ({group})" for name, group in entries[:8]))
    moved, skipped = [], []
    for name, group in entries:
        if group not in GROUPS or Path(name).name != name or name in ("", ".", "..") or ":" in name:
            raise ValueError("Invalid file record.")
        folder = root / group
        source, dest = root / name, folder / name
        if undo:
            source, dest = dest, source
        try:
            if folder.is_symlink() or folder.is_junction() or not source.is_file() or source.is_symlink() or dest.exists():
                skipped.append([name, group])
                continue
            folder.mkdir(exist_ok=True)
            source.rename(dest)  # On Windows rename refuses existing destinations.
            moved.append([name, group])
        except OSError:
            skipped.append([name, group])
    if moved:
        journal.write_text(json.dumps(skipped if undo else moved), encoding="utf8")
    return f"Moved {len(moved)} files. Skipped {len(skipped)}."


def focus_target():
    import win32gui
    time.sleep(3)
    handle = win32gui.GetForegroundWindow()
    title = win32gui.GetWindowText(handle)
    if not handle or not title:
        raise ValueError("Focus a window and try again.")
    return handle, title


def interact(kind, value):
    import pyautogui as keys
    import win32gui
    handle, title = focus_target()
    if kind == "inspect":
        confirm(f"Read visible control names from {title} into Ultron chat history?")
    elif kind == "copy_word":
        confirm(f"Copy the selection in {title} to the clipboard and paste plain text into a new Word document?")
    elif kind == "shortcut":
        if value not in KEYS:
            raise ValueError("Unsupported shortcut.")
        confirm(f"Use {value} in {title}?")
    elif kind == "click":
        if not value or len(value) > 80:
            raise ValueError("Specify a control name.")
        confirm(f'Click the control named "{value}" in {title}?')
    elif kind == "scroll":
        if value not in ("up", "down"):
            raise ValueError("Unknown direction.")
        confirm(f"Scroll {value} in {title}?")
    else:
        raise ValueError("Unknown interaction.")
    time.sleep(.25)
    if win32gui.GetForegroundWindow() != handle:
        raise ValueError("Window changed. Command cancelled.")
    if kind == "copy_word":
        import win32clipboard
        from win32com.client import Dispatch
        before = ctypes.windll.user32.GetClipboardSequenceNumber()
        keys.hotkey("ctrl", "c")
        time.sleep(.4)
        if before == ctypes.windll.user32.GetClipboardSequenceNumber():
            raise ValueError("No new selection copied.")
        win32clipboard.OpenClipboard()
        try:
            selection = win32clipboard.GetClipboardData(win32clipboard.CF_UNICODETEXT)
        finally:
            win32clipboard.CloseClipboard()
        word = Dispatch("Word.Application")
        word.Visible = True
        doc = word.Documents.Add()
        doc.Content.Text = selection
        return "Copied selected text into a new Word document."
    if kind == "shortcut":
        keys.hotkey(*KEYS[value])
        return f"Sent {value} to {title}."
    if kind == "scroll":
        keys.press("pgup" if value == "up" else "pgdn")
        return f"Scrolled {value}."
    from pywinauto import Desktop
    window = Desktop(backend="uia").window(handle=handle)
    controls = [c for c in window.descendants() if c.element_info.control_type in
                ("Button", "Hyperlink", "MenuItem", "TabItem", "CheckBox", "RadioButton")
                and c.is_visible() and c.is_enabled() and c.window_text().strip()]
    if kind == "inspect":
        return title + "\n" + ", ".join(dict.fromkeys(c.window_text() for c in controls))[:1500]
    matches = [c for c in controls if c.window_text().strip().casefold() == value.casefold()]
    if len(matches) != 1 or win32gui.GetForegroundWindow() != handle:
        raise ValueError("No unique visible match. Try 'list screen controls'.")
    from pywinauto.uia_defines import NoPatternInterfaceError
    try:
        matches[0].iface_invoke.Invoke()
    except NoPatternInterfaceError:
        matches[0].click_input()
    return f"Activated {value}."


def capture():
    from PIL import ImageGrab
    confirm("In 3 seconds Ultron will capture your primary display and send one image to Gemini for analysis. Hide sensitive information before continuing.")
    time.sleep(3)
    image = ImageGrab.grab().convert("RGB")
    image.thumbnail((1440, 960))
    data = io.BytesIO()
    image.save(data, format="JPEG", quality=75)
    return {"image": base64.b64encode(data.getvalue()).decode("ascii")}


def project(run):
    root = Path(os.environ.get("ULTRON_PROJECT_DIR", HERE.parent)).resolve()
    if not root.is_dir():
        raise ValueError("Project directory missing.")
    exe = next((p for p in (Path(os.environ["LOCALAPPDATA"]) / "Programs/Microsoft VS Code/Code.exe",
                            Path(os.environ["ProgramFiles"]) / "Microsoft VS Code/Code.exe") if p.is_file()), None)
    launcher = shutil.which("code.cmd")
    if not exe and launcher:
        candidate = Path(launcher).resolve().parent.parent / "Code.exe"
        if candidate.is_file():
            exe = candidate
    if not exe:
        raise ValueError("Install VS Code to open your project.")
    if run:
        node = Path(sys.argv[1])
        npm = node.parent / "node_modules/npm/bin/npm-cli.js"
        package = json.loads((root / "package.json").read_text(encoding="utf8"))
        script = package.get("scripts", {}).get("dev")
        if not npm.is_file() or not script:
            raise ValueError("Project needs npm and a dev script.")
        confirm(f"Run npm run dev in {root}?\n\n{script}\n\nThis executes project code including npm hooks. Only approve trusted projects.")
        subprocess.Popen([str(node), str(npm), "run", "dev"], cwd=root,
                         creationflags=subprocess.CREATE_NEW_CONSOLE, close_fds=True)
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
    kind, value = command["type"], command.get("key", "")
    if kind in ("click", "shortcut", "inspect", "scroll", "copy_word"):
        return interact(kind, value)
    if kind == "screen":
        return capture()
    if kind == "brightness":
        import screen_brightness_control as monitor
        level = int(value)
        if not 5 <= level <= 100:
            raise ValueError("Use 5 to 100 percent.")
        confirm(f"Set laptop display brightness to {level}%?")
        monitor.set_brightness(level, display=0)
        return f"Display brightness is {monitor.get_brightness(display=0)[0]}%."
    if kind == "organize":
        return organize(Path.home() / "Downloads", value == "undo")
    if kind == "project":
        return project(value == "run")
    if kind == "shortlist":
        return shortlist(command.get("query", ""))
    if kind == "photoshop":
        paths = sorted(Path(os.environ["ProgramFiles"]).glob("Adobe/Adobe Photoshop */Photoshop.exe"))
        if not paths:
            raise ValueError("Photoshop is not installed in Program Files.")
        subprocess.Popen([str(paths[-1])], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if value == "new":
            from pywinauto import Desktop
            target = Desktop(backend="uia").window(title_re=".*Photoshop.*", class_name="Photoshop")
            target.wait("ready", timeout=35)
            target.set_focus()
            target.type_keys("^n")
            return "Opened the Photoshop new document dialog."
        return "Started Photoshop."
    raise ValueError("Unsupported Windows command.")


if __name__ == "__main__":
    try:
        result = execute(json.load(sys.stdin))
        print(json.dumps(result if isinstance(result, dict) else {"message": result}))
    except Exception as exc:
        print(json.dumps({"error": str(exc)[:300] or "Windows could not complete that command."}))
