"""Decode bounded 16 kHz PCM from the paired browser. No microphone or file access."""
import json
import sys
from pathlib import Path
import numpy as np
from faster_whisper import WhisperModel

model = WhisperModel("tiny.en", device="cpu", compute_type="int8",
                     download_root=str(Path(__file__).parent / ".models"),
                     local_files_only="--install" not in sys.argv)
if "--install" in sys.argv:
    sys.exit(0)
samples = np.frombuffer(sys.stdin.buffer.read(480000), dtype="<i2").astype(np.float32) / 32768
segments, _ = model.transcribe(samples, language="en", beam_size=2, vad_filter=True,
                               condition_on_previous_text=False, hotwords="Ultron")
print(json.dumps({"text": " ".join(s.text.strip() for s in segments if s.no_speech_prob < .55)}))
