"""Window-scoped observation and effects. Invoked only by the local runner."""
import base64
import ctypes
import hashlib
import io
import os
import re
import uuid
from collections import deque

import win32api
import win32gui
import win32process
from safety import confirm, guard, identity

ROLES = {"Button", "MenuItem", "CheckBox", "RadioButton", "TabItem", "Edit",
         "Document", "ListItem", "ComboBox", "Hyperlink", "Text", "MenuBar", "TreeItem", "Pane"}
BLOCK = re.compile(r"password|passkey|private key|secret|token|credential|sign.in|login|verification code|\.env\b", re.I)
DANGER = re.compile(r"\b(send|share|post|publish|delete|remove|submit|purchase|buy|pay|install|execute|run|save|close|exit|upload|allow|approve|accept|download|confirm|reset|clear|agree|ok|yes)\b", re.I)


def process_path(hwnd):
    process = win32api.OpenProcess(0x1000, False, win32process.GetWindowThreadProcessId(hwnd)[1])
    name = ctypes.create_unicode_buffer(32768)
    size = ctypes.c_ulong(len(name))
    if not ctypes.windll.kernel32.QueryFullProcessImageNameW(ctypes.c_void_p(int(process)), 0, name, ctypes.byref(size)):
        raise ValueError("Cannot identify application.")
    return os.path.normcase(os.path.realpath(name.value))


def executable(hwnd):
    full=process_path(hwnd)
    roots=[os.environ[key] for key in ("SystemRoot","ProgramFiles","ProgramFiles(x86)") if key in os.environ]
    if not any(full.startswith(os.path.normcase(root).rstrip(os.sep)+os.sep) for root in roots):
        raise ValueError("Application outside trusted installation directories.")
    return os.path.basename(full).lower()


def bind(hwnd):
    key = identity(hwnd)
    app = executable(hwnd)
    title = win32gui.GetWindowText(hwnd)
    if app not in {"notepad.exe", "calculatorapp.exe", "calculator.exe", "mspaint.exe",
                   "msedge.exe", "chrome.exe", "winword.exe", "wordpad.exe"} or BLOCK.search(title):
        raise ValueError("Choose a supported non-sensitive app.")
    return {"key": key, "app": app, "title": title}


def check(scope):
    hwnd = scope["key"][0]
    if win32gui.GetForegroundWindow() != hwnd:
        raise ValueError("Window changed. Choose it again.")
    current = bind(hwnd)
    if current["app"] == "notepad.exe" and current["title"].lstrip("*") == scope["title"].lstrip("*"):
        current["title"] = scope["title"]
    if current != scope:
        raise ValueError("Window changed. Choose it again.")
    return hwnd


def protected(c):
    return bool(c.element_info.element.CurrentIsPassword)


def bounded(window, strict=False):
    queue = deque([window])
    for _ in range(240):
        if not queue:
            break
        control = queue.popleft()
        if protected(control):
            raise ValueError("Protected control. No observation shared.")
        yield control
        children=control.children()
        if strict and len(children)+len(queue)>240:
            raise ValueError("Incomplete screen inspection.")
        queue.extend(children[:max(0, 240-len(queue))])
    if strict and queue:
        raise ValueError("Incomplete screen inspection.")


def describe(c):
    info = c.element_info
    role = info.control_type
    if role not in ROLES or not c.is_visible() or not c.is_enabled():
        return None
    bounds = c.rectangle()
    if bounds.width() <= 0 or bounds.height() <= 0:
        return None
    name = info.name.strip()[:100]
    if BLOCK.search(name):
        raise ValueError("Sensitive control detected.")
    if role in ("Document","Edit"):
        name=""
    if role not in ("Document", "Edit") and not name:
        return None
    rid = list(info.element.GetRuntimeId())
    row = {"id": hashlib.sha256(str(rid).encode()).hexdigest()[:20],
           "role": role, "name": name, "focused": bool(c.has_keyboard_focus()),
           "bounds": [bounds.left, bounds.top, bounds.right, bounds.bottom]}
    for field, pattern, prop in (("toggle", "iface_toggle", "CurrentToggleState"),
                                 ("selected", "iface_selection_item", "CurrentIsSelected")):
        try:
            row[field] = int(getattr(getattr(c, pattern), prop))
        except Exception:
            pass
    return row


def controls(hwnd,strict=False):
    from pywinauto import Desktop
    root = Desktop(backend="uia").window(handle=hwnd).wrapper_object()
    result = {}
    for c in bounded(root,strict):
        row = describe(c)
        if strict and row and len(result)>=90:
            raise ValueError("Incomplete control list.")
        if row and len(result) < 90:
            if row["id"] in result:
                raise ValueError("Ambiguous controls.")
            result[row["id"]] = (row, c)
    return result


def capture(hwnd):
    from PIL import ImageGrab
    image = ImageGrab.grab(window=hwnd).convert("RGB")
    image.thumbnail((min(900,ctypes.windll.user32.GetSystemMetrics(0)-120), min(540,ctypes.windll.user32.GetSystemMetrics(1)//2)))
    data = io.BytesIO()
    image.save(data, format="JPEG", quality=76)
    return base64.b64encode(data.getvalue()).decode("ascii")


def observe(scope, vision=False):
    hwnd = check(scope)
    rows = [r for r, _ in controls(hwnd).values()]
    check(scope)
    snapshot = {"id": uuid.uuid4().hex, "app": scope["app"], "controls": rows}
    if vision:
        if scope["app"] not in ("notepad.exe","mspaint.exe","calculatorapp.exe","calculator.exe"):
            raise ValueError("Window images unavailable for this application.")
        confirm("Capture a local preview of "+scope["title"]+"? Transmission requires a separate review.")
        check(scope)
        if not controls(hwnd,strict=True):
            raise ValueError("No inspectable controls.")
        snapshot["image"] = capture(check(scope))
        check(scope)
    return snapshot


def apply(scope, target, action, prior=None):
    hwnd = check(scope)
    current=controls(hwnd,True)
    row, c = current.get(target["id"], (None, None))
    if row != target:
        raise ValueError("Stale target. Try again.")
    op = action["op"]
    name = row["name"]
    if op!="point" and sum(r["name"].casefold()==name.casefold() for r,_ in current.values())!=1:
        raise ValueError("Ambiguous target.")
    def verify():
        if protected(c) or describe(c) != row:
            raise ValueError("Control changed.")
        check(scope)
        guard()
    verify()
    if op == "point":
        return {"effect": "Located " + name, "bounds": row["bounds"]}
    if op in ("draft","undo"):
        raise ValueError("External editor lacks atomic revision checks. Use the session draft.")
    if op == "focus":
        verify()
        c.element_info.element.SetFocus()
        if not c.has_keyboard_focus():
            raise ValueError("Focus unverified.")
        return {"effect": "Focused " + name}
    if op in ("up", "down"):
        pattern = c.iface_scroll
        old = pattern.CurrentVerticalScrollPercent
        verify()
        pattern.Scroll(2, 3 if op == "down" else 1)
        if pattern.CurrentVerticalScrollPercent == old:
            raise ValueError("Scroll unverified.")
        return {"effect": "Verified scroll"}
    if not name or DANGER.search(name) or row["role"] not in ("CheckBox", "Button", "MenuItem", "RadioButton", "TabItem", "ListItem"):
        raise ValueError("Control outside automation scope. Use Guide.")
    if op in ("on", "off"):
        if row.get("toggle") not in (0, 1):
            raise ValueError("Cannot determine current state.")
        if row["toggle"] == int(op == "on"):
            return {"effect": "Already " + op}
    confirm(f"{op} {row['role']} [{name}] in {scope['title']}?\nOnly approve a reversible local change.")
    fresh=controls(check(scope),True)
    if fresh.get(row["id"],(None,))[0]!=row or sum(r["name"].casefold()==name.casefold() for r,_ in fresh.values())!=1:
        raise ValueError("Control replaced or ambiguous.")
    verify()
    if op in ("on", "off"):
        c.iface_toggle.Toggle()
        if c.iface_toggle.CurrentToggleState != int(op == "on"):
            raise ValueError("Toggle unverified.")
    else:
        raise ValueError("Unsupported operation.")
    return {"effect": "Verified " + op + " " + name}


def core_control(scope,kind,value,intent):
    command=re.sub(r"^(?:(?:hey )?ultron[, ]+)?(?:please )?", "", intent.strip().casefold()).rstrip(".!")
    if scope["app"] not in ("notepad.exe","mspaint.exe","calculator.exe","calculatorapp.exe"):
        raise ValueError("Read-only window.")
    if kind=="click":
        match=re.fullmatch(r"(enable|disable|turn on|turn off) (?:the )?([^?!.,;]{1,80})",command)
        if not match or match[2]!=value.casefold() or re.search(r"\b(and|then|except|not|never|without|instead)\b",match[2]):
            raise ValueError("Specify enable or disable and an exact checkbox name.")
        rows=[r for r,c in controls(check(scope),True).values() if r["name"].casefold()==match[2]]
        if len(rows)!=1 or rows[0]["role"]!="CheckBox":
            raise ValueError("No unique checkbox.")
        return dispatch({"type":"effect","scope":scope,"target":rows[0],"mode":"Act","goal":command,
                         "action":{"op":"on" if match[1] in ("enable","turn on") else "off"}})["effect"]
    match=re.fullmatch(r"scroll (up|down)" if kind=="scroll" else r"(?:(?:press|go) )?page (up|down)",command)
    if not match or value!=(match[1] if kind=="scroll" else "page "+match[1]):
        raise ValueError("Only explicit document scrolling is supported.")
    def focused():
        rows=[(r,c) for r,c in controls(check(scope),True).values() if r["focused"]]
        if len(rows)!=1 or rows[0][0]["role"] not in ("Document","Edit"):
            raise ValueError("Focus a single document.")
        return rows[0]
    row,control=focused()
    pattern=control.iface_scroll
    before=pattern.CurrentVerticalScrollPercent
    confirm(f"Scroll the focused document {match[1]} in {scope['title']}?")
    if before<0 or focused()[0]!=row or protected(control) or describe(control)!=row or pattern.CurrentVerticalScrollPercent!=before:
        raise ValueError("Document changed.")
    check(scope)
    guard()
    down=match[1]=="down"
    pattern.Scroll(2,3 if down else 1)
    after=pattern.CurrentVerticalScrollPercent
    if after<0 or (after-before)*(1 if down else -1)<=0:
        raise ValueError("Scroll unverified.")
    return "Verified document scroll."


def dispatch(body):
    guard()
    ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
    if body["type"] == "bind":
        return bind(win32gui.GetForegroundWindow())
    if body["type"] == "observe":
        return observe(body["scope"], body["vision"])
    if body["type"] == "effect":
        op=body["action"]["op"]
        if op!="point":
            if body.get("mode")!="Act" or body["scope"]["app"] not in ("notepad.exe","mspaint.exe","calculator.exe","calculatorapp.exe"):
                raise ValueError("Read-only window.")
            intent=re.fullmatch(r"(?:please )?(enable|disable|turn on|turn off|focus|scroll up in|scroll down in) (?:the )?([^?!.,;]{1,80})[.!]?",body["goal"].strip(),re.I)
            allowed={"enable":"on","turn on":"on","disable":"off","turn off":"off","focus":"focus","scroll up in":"up","scroll down in":"down"}
            if not intent or allowed[intent[1].lower()]!=op or intent[2].casefold()!=body["target"]["name"].casefold():
                raise ValueError("No matching user instruction.")
            if op in ("on","off") and body["target"]["role"]!="CheckBox":
                raise ValueError("Only explicit checkboxes can be toggled.")
        return apply(body["scope"], body["target"], body["action"], body.get("prior"))
    raise ValueError("Unsupported live operation.")
