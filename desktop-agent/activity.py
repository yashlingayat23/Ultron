"""Transient, task-only user activity latch. No input payloads leave Windows."""
import ctypes as c
from ctypes import wintypes as w
import mmap
import os
import struct
import sys
import threading
import time
import win32gui
import win32process

user = c.WinDLL("user32", use_last_error=True)
kernel = c.WinDLL("kernel32", use_last_error=True)
callback = c.WINFUNCTYPE(c.c_ssize_t, c.c_int, w.WPARAM, w.LPARAM)
user.SetWindowsHookExW.argtypes = [c.c_int,callback,w.HINSTANCE,w.DWORD]
user.SetWindowsHookExW.restype = w.HANDLE
user.UnhookWindowsHookEx.argtypes = [w.HANDLE]
user.CallNextHookEx.argtypes = [w.HANDLE,c.c_int,w.WPARAM,w.LPARAM]
user.CallNextHookEx.restype = c.c_ssize_t
kernel.GetModuleHandleW.restype = w.HMODULE
# Byte 0 is a sticky abort. Byte 1 is a transient approval handshake.
# 2..3 unused, 4..7 review PID, 8..15 heartbeat. No key or location fields.
SIZE = 16
state = None
tag = 0


def attach(name):
    global state, tag
    if len(name)!=32 or not name.isalnum():
        raise ValueError("Invalid activity session.")
    state = mmap.mmap(-1,SIZE,tagname="Local\\Ultron"+name)
    tag = int(name[:c.sizeof(c.c_void_p)*2],16)
    check()


def check():
    if state is not None and (state[0] or state[1] or
                              abs(time.monotonic()-struct.unpack_from("d",state,8)[0])>.45):
        raise ValueError("Interrupted or input monitor unavailable.")


def review(active):
    if state is None:
        return
    if active:
        check()
        struct.pack_into("I",state,4,os.getpid())
        return
    # A single physical keyboard gesture can explicitly authorize a fresh
    # decision via native Yes. An ordinary key that didn't choose Yes times out.
    deadline = time.monotonic()+.35
    while state[1]==1 and not state[0] and time.monotonic()<deadline:
        time.sleep(.005)
    struct.pack_into("I",state,4,0)
    if state[1]!=2:
        state[0]=1
    state[1]=0
    check()


def reviewing():
    pid = struct.unpack_from("I",state,4)[0]
    hwnd = win32gui.GetForegroundWindow()
    return bool(pid and hwnd and win32gui.GetClassName(hwnd) in ("#32770","TkTopLevel") and
                win32process.GetWindowThreadProcessId(hwnd)[1]==pid)


def activity(keyboard, message, injected, extra, approval=False):
    if injected and tag and extra==tag:
        return
    if not injected and keyboard and approval:
        if message==0x100 and state[1]==0 and reviewing():
            state[1]=1
            return
        if message==0x101 and state[1]==1:
            state[1]=2
            return
    state[0]=1


def hook(keyboard):
    @callback
    def notify(code, message, address):
        try:
            if code==0:
                # Compare the approval accelerator only while reviewing. Never store key or pointer data.
                flags = c.c_uint32.from_address(address+(8 if keyboard else 12)).value
                offset = 16 if keyboard else (24 if c.sizeof(c.c_void_p)==8 else 20)
                extra = c.c_size_t.from_address(address+offset).value
                approval=keyboard and (state[1]==1 or struct.unpack_from("I",state,4)[0]!=0) and c.c_uint32.from_address(address).value==0x59
                activity(keyboard,message,bool(flags & (16 if keyboard else 1)),extra,approval)
        except BaseException:
            state[0]=1
        return user.CallNextHookEx(None,code,message,address)
    return notify


def monitor(name, stop, ready,pulse=False):
    global state, tag
    state = mmap.mmap(-1,SIZE,tagname="Local\\Ultron"+name)
    tag = int(name[:c.sizeof(c.c_void_p)*2],16)
    handlers = [hook(True),hook(False)]
    hooks = []
    try:
        for kind, handler in zip((13,14),handlers):
            handle = user.SetWindowsHookExW(kind,handler,kernel.GetModuleHandleW(None),0)
            if not handle:
                raise OSError("Activity monitoring unavailable.")
            hooks.append(handle)
        struct.pack_into("d",state,8,time.monotonic())
        ready()
        last = time.monotonic()
        pending = None
        while not stop.is_set() and not state[0]:
            if win32gui.PumpWaitingMessages():
                break
            now = time.monotonic()
            if now-struct.unpack_from("d",state,8)[0]>.4:
                break
            struct.pack_into("d",state,8,now)
            if pulse and now-last>.12:
                print("alive",flush=True)
                last=now
            pending = (pending or now) if state[1] else None
            if pending and now-pending>.5:
                break
            stop.wait(.008)
    finally:
        state[0]=1
        for handle in hooks:
            user.UnhookWindowsHookEx(handle)


if __name__=="__main__":
    name=sys.stdin.readline().strip()
    done=threading.Event()
    def watch():
        sys.stdin.read(1)
        done.set()
    threading.Thread(target=watch,daemon=True).start()
    monitor(name,done,lambda:print("ready",flush=True),pulse=True)
