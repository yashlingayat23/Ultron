"""Offline English transcription for Core and the Windows wake listener."""
import json
import sys
from pathlib import Path
import numpy as np
from faster_whisper import WhisperModel

def load_model(install=False):
    return WhisperModel("tiny.en", device="cpu", compute_type="int8", cpu_threads=2,
                        download_root=str(Path(__file__).parent / ".models"),
                        local_files_only=not install)


def transcribe(model, pcm):
    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
    segments, _ = model.transcribe(samples, language="en", beam_size=2, vad_filter=True,
                                   condition_on_previous_text=False, hotwords="Ultron")
    return " ".join(s.text.strip() for s in segments if s.no_speech_prob < .55)


if __name__ == "__main__":
    install = "--install" in sys.argv
    model = load_model(install)
    if not install:
        print(json.dumps({"text": transcribe(model, sys.stdin.buffer.read(480000))}))
