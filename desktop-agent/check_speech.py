"""Exercise SAPI and Whisper without a mic, speakers, network or desktop effects."""
import os
import sys
import json
import time
os.environ["HF_HUB_OFFLINE"]="1"
from win32com.client import Dispatch
from listen import load_model, transcribe
from wake import phrase

voice=Dispatch("SAPI.SpVoice")
stream=Dispatch("SAPI.SpMemoryStream")
fmt=Dispatch("SAPI.SpAudioFormat")
fmt.Type=18  # 16 kHz mono 16-bit PCM
stream.Format=fmt
voice.AllowAudioOutputFormatChangesOnNextSet=False
voice.AudioOutputStream=stream
assert voice.AudioOutputStream.Format.Type==18
phrase_text="enable calendar" if "--calendar" in sys.argv else "open calculator"
voice.Speak("Hey Ultron, "+phrase_text+".",16)
audio=bytes(stream.GetData())
assert 10000<len(audio)<480000
print("PASS SAPI in-memory speech",len(audio),"bytes")
start=time.perf_counter()
model=load_model()
ready=time.perf_counter()
text=transcribe(model,b"\0"*8000+audio+b"\0"*24000)
end=time.perf_counter()
print("Local model load",round((ready-start)*1000),"ms, transcription",round((end-ready)*1000),"ms")
command=phrase(text)
if not command or command.strip(".!?").casefold()!=phrase_text:
    raise AssertionError("Synthetic wake command was not recognized")
print(json.dumps({"command":command}) if "--calendar" in sys.argv else "PASS offline synthetic wake and command, no dispatch")
