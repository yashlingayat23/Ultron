"""Two local Win32 windows for opt-in integration tests. No desktop-wide input."""
import ctypes
import json
import os
import sys
import threading
import win32con as wc
import win32gui as gui

ctypes.windll.user32.SetProcessDpiAwarenessContext(-4)
windows = []
for i in range(2):
    h = gui.CreateWindow("Static", "Ultron disposable " + str(i), wc.WS_OVERLAPPEDWINDOW | wc.WS_VISIBLE,
                         80 + i*420, 100, 390, 250, 0, 0, 0, None)
    editor = gui.CreateWindow("Edit", "Keep this", wc.WS_CHILD | wc.WS_VISIBLE | wc.ES_MULTILINE | wc.WS_BORDER,
                              10, 10, 300, 100, h, 100, 0, None)
    button = gui.CreateWindow("Button", ("Calendar" if "--calendar" in sys.argv else "Amber") if not i else "Orchid", wc.WS_CHILD | wc.WS_VISIBLE | wc.BS_AUTOCHECKBOX,
                              30 + 90*i, 130, 120, 35, h, 101, 0, None)
    gui.ShowWindow(h,wc.SW_SHOW)
    windows.append([h, editor, button])
print(json.dumps([os.getpid(), windows]), flush=True)


def read():
    for line in sys.stdin:
        gui.PostMessage(windows[0][0], wc.WM_APP, int(line), 0)
    os._exit(0)


def process(handle, message, w, l):
    if message == wc.WM_APP:
        try:
            gui.SetForegroundWindow(windows[w][0])
        except Exception:
            pass
        print("ready", flush=True)
        return 0
    return gui.CallWindowProc(previous, handle, message, w, l)


previous = gui.SetWindowLong(windows[0][0], wc.GWL_WNDPROC, process)
threading.Thread(target=read, daemon=True).start()
gui.PumpMessages()
