"""Restrict test worker access to the dedicated synthetic process."""
import json
import sys
import win32gui
import win32process
from unittest.mock import patch
import live_tools as live

pid, hwnd, body, session = json.load(sys.stdin)
if session:
    import activity
    activity.attach(session)
assert win32process.GetWindowThreadProcessId(hwnd)[1] == pid
assert win32gui.GetWindowText(hwnd) == "Ultron disposable 0"


def fixture(handle):
    assert handle == hwnd
    return "notepad.exe"


with patch.object(live, "executable", fixture), patch.object(live, "confirm", lambda _: None):
    if body["type"] == "authorize":
        print("{}")
    else:
        assert body.get("scope", {"key":[hwnd]})["key"][0] == hwnd
        assert win32gui.GetForegroundWindow() == hwnd
        print(json.dumps(live.dispatch(body)))
