"""Run explicitly on an unlocked Windows desktop. Never binds a non-fixture HWND."""
import ctypes
import json
import subprocess
import sys
import time
from pathlib import Path
from unittest.mock import patch
import win32gui as gui
import win32process
import live_tools as live

ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)


def rejected(call, reason):
    try:
        call()
    except ValueError as err:
        assert reason in str(err), str(err)
        return
    raise AssertionError("Expected refusal")


def main():
    child = subprocess.Popen([sys.executable, "-B", "-u", str(Path(__file__).with_name("fixture_windows.py"))],
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    try:
        pid, fixture = json.loads(child.stdout.readline())
        handles = [row[0] for row in fixture]
        def app(hwnd):
            assert hwnd in handles and win32process.GetWindowThreadProcessId(hwnd)[1] == pid
            return "notepad.exe"  # fixture permits the same Edit role as Notepad

        def switch(index):
            child.stdin.write(str(index)+"\n")
            child.stdin.flush()
            assert child.stdout.readline().strip() == "ready"
            time.sleep(.18)
            assert gui.GetForegroundWindow() == handles[index], "Fixture could not acquire foreground"

        with patch.object(live, "executable", app), patch.object(live, "confirm", lambda _: None):
            switch(0)
            hwnd, edit, button = fixture[0]
            scope = live.bind(hwnd)
            def read_edit():
                buffer = ctypes.create_unicode_buffer(256)
                ctypes.windll.user32.SendMessageW(edit, 0x000D, len(buffer), buffer)
                return buffer.value
            def find(role):
                return next(row for row in live.observe(scope)["controls"] if row["role"] == role)
            target = find("CheckBox")
            assert live.apply(scope, target, {"op":"point"})["bounds"] == target["bounds"]
            print("PASS fresh target")
            gui.SetWindowText(button, "Cyan")
            rejected(lambda: live.apply(scope, target, {"op":"on"}), "Stale")
            assert gui.SendMessage(button, 0xF0) == 0
            print("PASS stale target refused")
            current = find("CheckBox")
            switch(1)
            rejected(lambda: live.apply(scope, current, {"op":"on"}), "Window changed")
            assert live.bind(handles[1])["key"][0] == handles[1]
            assert "Orchid" in [r["name"] for r, _ in live.controls(handles[1]).values()]
            print("PASS foreground switch refused and second layout observed")
            switch(0)
            live.apply(scope, find("CheckBox"), {"op":"on"})
            assert gui.SendMessage(button, 0xF0) == 1
            print("PASS verified toggle")
            rejected(lambda:live.apply(scope,find("Edit"),{"op":"draft","text":"test"}),"atomic")
            assert read_edit()=="Keep this"
            print("PASS unsafe foreign write refused, original preserved")
            assert len(live.capture(hwnd)) > 500
            print("PASS in-memory fixture window capture")
            import activity
            from test_activity import latch, synthetic
            for keyboard in (True,False):
                fresh = find("CheckBox")
                with patch.object(activity, "state",latch()):
                    synthetic(keyboard)
                    for _ in range(2):
                        rejected(lambda:live.apply(scope,fresh,{"op":"off"}),"Interrupted")
                    assert gui.SendMessage(button, 0xF0)==1
            print("PASS synthetic key and mouse interrupts before dispatch and later step")
            with patch.object(activity, "state",latch()),patch.object(activity,"tag",123):
                synthetic(False,True,123)
                live.apply(scope,find("CheckBox"),{"op":"off"})
                assert gui.SendMessage(button, 0xF0)==0
            print("PASS own synthetic tag permits verified toggle")
    finally:
        child.stdin.close()
        child.wait()


if __name__ == "__main__":
    if "--wait" in sys.argv:
        import os
        print(os.getpid(), flush=True)
        time.sleep(30)
    else:
        main()
