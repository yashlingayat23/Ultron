"""Windows tray wake listener. Audio is short-lived, local, and never logged."""
import ctypes
import json
import os
import re
import sys
import threading
import time
from collections import deque

import numpy as np
import sounddevice as sd
from listen import load_model, transcribe

WAKE = re.compile(r"^hey[\s,.!-]+(?:ultron|altron|oltron)\b[\s,:.!?-]*(.*)$", re.I)


def phrase(text):
    """None means no trigger. Empty text means the wake phrase alone."""
    match = WAKE.fullmatch(text.strip())
    return match[1].strip() if match else None


def unlocked():
    # Stop capturing while Windows shows a protected desktop, including lock.
    user = ctypes.windll.user32
    user.OpenInputDesktop.restype = ctypes.c_void_p
    desktop = user.OpenInputDesktop(0, False, 1)
    if not desktop:
        return False
    handle = ctypes.c_void_p(desktop)
    try:
        name = ctypes.create_unicode_buffer(128)
        length = ctypes.c_uint()
        return bool(user.GetUserObjectInformationW(handle, 2, name, ctypes.sizeof(name),
                                                    ctypes.byref(length))) and name.value.lower() == "default"
    finally:
        user.CloseDesktop(handle)


def emit(**event):
    print(json.dumps(event), flush=True)


def monitor_parent():
    # The pipe closes on agent shutdown, including an unexpected process exit.
    sys.stdin.buffer.read(1)
    os._exit(0)


def listen(model):
    import winsound
    rate = int(sd.query_devices(kind="input")["default_samplerate"])
    block = rate // 20
    with sd.InputStream(channels=1, samplerate=rate, blocksize=block, dtype="float32") as stream:
        emit(state="listening")
        pre = deque(maxlen=5)
        frames = []
        silence = 0
        follow_until = 0
        while unlocked():
            data, overflow = stream.read(block)
            if overflow:
                frames.clear()
                pre.clear()
            samples = data[:, 0].copy()
            if follow_until and time.monotonic() > follow_until and not frames:
                emit(command="")
                return
            loud = np.mean(samples * samples) > .000064
            if not frames and not loud:
                pre.append(samples)
                continue
            if not frames:
                frames.extend(pre)
                pre.clear()
            frames.append(samples)
            silence = 0 if loud else silence + 1
            if silence < 12 and len(frames) < 220:
                continue
            signal = np.concatenate(frames)
            frames.clear()
            if len(signal) < rate * .75:
                continue
            if rate != 16000:
                signal = np.interp(np.arange(0, len(signal), rate / 16000), np.arange(len(signal)), signal)
            text = transcribe(model, (np.clip(signal, -1, 1) * 32767).astype("<i2").tobytes())
            if not text or not unlocked():
                continue
            command = phrase(text)
            if follow_until and command is None:
                command = text
            if command is None:
                continue
            if not command:
                follow_until = time.monotonic() + 6
                emit(state="awake")
                winsound.MessageBeep()
                continue
            emit(command=command[:500])
            return


if __name__ == "__main__":
    threading.Thread(target=monitor_parent, daemon=True).start()
    recognizer = load_model()
    while True:
        if not unlocked():
            emit(state="locked")
            while not unlocked():
                time.sleep(1)
        try:
            listen(recognizer)
        except (sd.PortAudioError, OSError, ValueError):
            emit(state="unavailable")
            time.sleep(8)
