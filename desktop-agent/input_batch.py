"""Submit a complete chord or a click in one system call. Never sleep with input down."""
import ctypes as c
from ctypes import wintypes as w
import win32gui
import activity
from safety import guard

user = c.windll.user32


class Mouse(c.Structure):
    _fields_ = [("x", w.LONG), ("y", w.LONG), ("data", w.DWORD), ("flags", w.DWORD),
                ("time", w.DWORD), ("extra", c.c_size_t)]


class Key(c.Structure):
    _fields_ = [("vk", w.WORD), ("scan", w.WORD), ("flags", w.DWORD),
                ("time", w.DWORD), ("extra", c.c_size_t)]


class Payload(c.Union):
    _fields_ = [("mouse", Mouse), ("key", Key)]


class Input(c.Structure):
    _fields_ = [("kind", w.DWORD), ("data", Payload)]


CODES = {"ctrl":17, "alt":18, "shift":16, "pgup":33, "pgdn":34, "tab":9, "enter":13, "esc":27, "f5":116}


def submit(events, releases, hwnd):
    guard()
    if win32gui.GetForegroundWindow() != hwnd or any(user.GetAsyncKeyState(k) & 0x8000 for k in (1,2,16,17,18,91,92)):
        raise ValueError("Window or input changed.")
    if not activity.tag:
        raise ValueError("Input monitor required.")
    for event in events:
        payload = event.data.key if event.kind else event.data.mouse
        payload.extra = activity.tag
    activity.check()
    def send(batch):
        return user.SendInput(len(batch), (Input*len(batch))(*batch), c.sizeof(Input))
    count = send(events)
    if count != len(events):
        if count:
            send(releases)
        raise ValueError("Input refused or incomplete.")


def chord(hwnd, keys):
    codes = [k if isinstance(k,int) else CODES[k] if k in CODES else ord(k.upper()) for k in keys]
    down = [Input(1,Payload(key=Key(code,0,0))) for code in codes]
    up = [Input(1,Payload(key=Key(code,0,2))) for code in reversed(codes)]
    submit(down+up, up, hwnd)


def click(hwnd, rect):
    x, y = (rect.left+rect.right)//2, (rect.top+rect.bottom)//2
    hit = win32gui.WindowFromPoint((x,y))
    if not hit or user.GetAncestor(hit, 2) != hwnd:
        raise ValueError("Obscured control.")
    x = round((x-user.GetSystemMetrics(76))*65535/max(1,user.GetSystemMetrics(78)-1))
    y = round((y-user.GetSystemMetrics(77))*65535/max(1,user.GetSystemMetrics(79)-1))
    move = Input(0,Payload(mouse=Mouse(x,y,0,0xC001)))
    down = Input(0,Payload(mouse=Mouse(0,0,0,2)))
    up = Input(0,Payload(mouse=Mouse(0,0,0,4)))
    submit([move,down,up],[up],hwnd)
