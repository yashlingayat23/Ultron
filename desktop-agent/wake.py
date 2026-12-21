"""Windows tray wake listener. Audio is short-lived, local, and never logged."""
from safety import unlocked
import json
import os
import re
import queue
import sys
import threading
import time
from collections import deque

import numpy as np

from listen import load_model, transcribe

WAKE = re.compile(r"^hey[\s,.!-]+(?:ultron|altron|oltron)\b[\s,:.!?-]*(.*)$", re.I)


def phrase(text):
    """None means no trigger. Empty text means the wake phrase alone."""
    match = WAKE.fullmatch(text.strip())
    return match[1].strip() if match else None


def emit(**event):
    print(json.dumps(event), flush=True)


def monitor_parent():
    # The pipe closes on agent shutdown, including an unexpected process exit.
    sys.stdin.buffer.read(1)
    os._exit(0)


def interrupt(sd):
    # Local energy only. Any sustained speech/noise stops the wake routine.
    rate=int(sd.query_devices(kind="input")["default_samplerate"])
    with sd.InputStream(channels=1,samplerate=rate,blocksize=rate//20,dtype="float32") as stream:
        count=0
        emit(state="listening")
        while unlocked():
            data,overflow=stream.read(rate//20)
            count=count+1 if np.mean(data*data)>.000064 else 0
            if overflow or count>=2:
                break
        emit(state="interrupt")


def live_capture(model,sd):
    # Do not let synchronous transcription delay the next onset notification.
    rate=int(sd.query_devices(kind="input")["default_samplerate"])
    clips=queue.Queue(maxsize=1)
    def recognize():
        while True:
            acquired,signal=clips.get()
            try:
                if rate!=16000:
                    signal=np.interp(np.arange(0,len(signal),rate/16000),np.arange(len(signal)),signal)
                text=transcribe(model,(np.clip(signal,-1,1)*32767).astype("<i2").tobytes())
                if unlocked():
                    emit(command=text[:500],acquired=acquired) if text else emit(state="empty",acquired=acquired)
            except Exception:
                emit(state="unavailable")
                return
    threading.Thread(target=recognize,daemon=True).start()
    with sd.InputStream(channels=1,samplerate=rate,blocksize=rate//20,dtype="float32") as stream:
        emit(state="listening")
        frames=[]
        pre=deque(maxlen=4)
        quiet=0
        while unlocked():
            data,overflow=stream.read(rate//20)
            if overflow:
                emit(state="overflow")
                return
            samples=data[:,0].copy()
            loud=np.mean(samples*samples)>.000064
            if not frames:
                if not loud:
                    pre.append(samples)
                    continue
                acquired=int(time.time()*1000)-50
                emit(state="speech",acquired=acquired)
                frames.extend(pre)
                pre.clear()
            frames.append(samples)
            quiet=0 if loud else quiet+1
            if quiet>=12 or len(frames)>=220:
                try:
                    clips.put_nowait((acquired,np.concatenate(frames)))
                except queue.Full:
                    emit(state="overflow")
                    return
                frames.clear()
        emit(state="locked")


def listen(model, sd, live=False):
    if live:
        return live_capture(model,sd)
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
                continue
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
    import sounddevice as sd
    if "--interrupt" in sys.argv:
        interrupt(sd)
        sys.exit(0)
    recognizer = load_model()
    while True:
        if not unlocked():
            emit(state="locked")
            while not unlocked():
                time.sleep(1)
        try:
            listen(recognizer, sd, "--live" in sys.argv)
            if "--live" in sys.argv:break
        except (sd.PortAudioError, OSError, ValueError):
            emit(state="unavailable")
            time.sleep(8)
