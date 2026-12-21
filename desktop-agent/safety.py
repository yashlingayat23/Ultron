"""Local desktop checks. No microphone, screen or provider initialization."""
import activity
import ctypes
import os
import time

import win32gui
import win32process
import win32ts


def unlocked():
    user = ctypes.windll.user32
    user.OpenInputDesktop.restype = ctypes.c_void_p
    desktop = user.OpenInputDesktop(0, False, 1)
    if not desktop:
        return False
    handle = ctypes.c_void_p(desktop)
    try:
        name = ctypes.create_unicode_buffer(128)
        length = ctypes.c_uint()
        session = win32ts.ProcessIdToSessionId(os.getpid())
        return (win32ts.WTSQuerySessionInformation(None, session, win32ts.WTSConnectState) == win32ts.WTSActive
                and bool(user.GetUserObjectInformationW(handle, 2, name, ctypes.sizeof(name),
                                                        ctypes.byref(length))) and name.value.lower() == "default")
    except Exception:
        return False
    finally:
        user.CloseDesktop(handle)


def guard():
    activity.check()
    if not unlocked():
        raise ValueError("Windows session locked or inactive.")


class ApprovalDeclined(ValueError):
    code = "APPROVAL_DECLINED"


class ApprovalExpired(ValueError):
    code = "APPROVAL_EXPIRED"


def confirm(message):
    guard()
    start = time.monotonic()
    activity.review(True)
    if activity.state is not None:
        message += "\n\nPress Y to approve. Moving the pointer or typing anything else cancels."
    if ctypes.windll.user32.MessageBoxW(None, message, "Ultron | Review on this laptop", 0x50134) != 6:
        raise ApprovalDeclined("Cancelled on the laptop.")
    activity.review(False)
    if time.monotonic() - start > 30:
        raise ApprovalExpired("Approval expired.")
    guard()


def identity(hwnd):
    guard()
    if not hwnd or not win32gui.IsWindowVisible(hwnd) or win32gui.IsIconic(hwnd):
        raise ValueError("Window unavailable.")
    pid = win32process.GetWindowThreadProcessId(hwnd)[1]
    if win32ts.ProcessIdToSessionId(pid) != win32ts.ProcessIdToSessionId(os.getpid()):
        raise ValueError("Wrong session.")
    return [hwnd, pid, win32gui.GetClassName(hwnd)]
