"""Native local session UI. Only JSON events cross the private agent pipes."""
import ctypes
import json
import queue
import sys
import threading
import time
import tkinter as tk
from tkinter import messagebox
import win32gui
from safety import unlocked, guard
from draft import Draft, DraftFence
fence=DraftFence()

user = ctypes.windll.user32
user.SetProcessDpiAwarenessContext(-4)
events = queue.Queue()
bg, fg, accent = "#111118", "#f5f4fa", "#ff475b"
root = tk.Tk()
root.title("ULTRON   /   Live")
root.attributes("-topmost", True)
root.configure(bg=bg, padx=12, pady=9)
root.resizable(False, False)
root.geometry("+24+48")
mode = tk.StringVar(value="Guide")
status = tk.StringVar(value="Choose a window to begin")
scope = tk.StringVar(value="Screen off")
mic = tk.StringVar(value="Muted")
cloud = tk.BooleanVar()
vision = tk.BooleanVar()
speak = tk.BooleanVar()
transcript = tk.StringVar()
answer = tk.StringVar()
marks = []
speaker = None
speaking = False
target = None
expires = 0


def emit(**event):
    if any(k in event for k in ("goal","stop","end","choose","cloud","mode","mute")):
        fence.task+=1
    event["snapshot"]=fence.snapshot(draft)
    print(json.dumps(event), flush=True)


def read():
    for line in sys.stdin:
        message=json.loads(line)
        fence.advance(message["revision"])
        events.put(message)
    events.put({"end": True})


def clear():
    while marks:
        marks.pop().destroy()


def mark(bounds, acting):
    clear()
    if not target or win32gui.GetForegroundWindow() != target:
        return
    pos = win32gui.GetWindowRect(target)
    x, y, r, b = bounds
    color = accent if acting else "#46e5c3"
    for left, top, width, height in ((x,y,r-x,3),(x,b-3,r-x,3),(x,y,3,b-y),(r-3,y,3,b-y)):
        edge = tk.Toplevel(root, bg=color)
        edge.overrideredirect(True)
        edge.attributes("-topmost", True)
        edge.update_idletasks()
        h = win32gui.GetParent(edge.winfo_id()) or edge.winfo_id()
        win32gui.SetWindowLong(h, -20, win32gui.GetWindowLong(h,-20) | 0x08080020)
        user.SetLayeredWindowAttributes(h, 0, 240, 2)
        win32gui.SetWindowPos(h,-1,left,top,max(3,width),max(3,height),0x50)
        marks.append(edge)
    first = marks[0]
    until = time.monotonic()+2
    def validate():
        if not marks or marks[0] != first:
            return
        if time.monotonic()>until or win32gui.GetForegroundWindow()!=target or win32gui.GetWindowRect(target)!=pos:
            clear()
        else:
            root.after(60, validate)
    validate()


def silence():
    global speaking
    if speaker and speaking:
        speaker.Speak("", 3)
    speaking = False


def stop():
    clear()
    silence()
    emit(stop=True)
    status.set("Stopped")


def choose():
    stop()
    cloud.set(False)
    vision.set(False)
    mode.set("Guide")
    status.set("Switch to the target window within 3 seconds")
    emit(choose=True)


def consent():
    if cloud.get() and (not target or not messagebox.askyesno("Ultron | Gemini",
            "For this window until End or expiry, share your submitted commands, recent conversation, draft and visible control names, states and bounds with Gemini? Microphone input will also be submitted while unmuted. Exclude sensitive windows. Images require separate approval.",
            default="no", parent=root)):
        cloud.set(False)
    emit(cloud=cloud.get())


def submit(event=None):
    text = entry.get().strip()
    if not text:
        return
    command = text.lower().rstrip(".!")
    if command in ("stop", "cancel", "end session"):
        entry.delete(0, "end")
        vision.set(False)
        if command == "end session":
            silence()
            emit(end=True)
        else:
            stop()
        return
    if target and win32gui.IsWindow(target):
        try:
            win32gui.SetForegroundWindow(target)
        except Exception:
            status.set("Focus the approved window first")
            return
    entry.delete(0, "end")
    silence()
    emit(goal=text[:800], vision=vision.get())
    vision.set(False)


def button(parent, text, command, color=fg):
    tk.Button(parent,text=text,command=command,bg="#282831",fg=color,activebackground="#434350",
              activeforeground=fg,relief="flat",padx=7,font=("Segoe UI",9,"bold")).pack(side="left",padx=2)


def row():
    frame = tk.Frame(root,bg=bg)
    frame.pack(fill="x",pady=2)
    return frame


def label(parent,var,color=fg):
    tk.Label(parent,textvariable=var,fg=color,bg=bg,justify="left",anchor="w",wraplength=510,
             font=("Segoe UI",10)).pack(fill="x")


bar = row()
def show_draft():
    if editor.winfo_ismapped():
        editor.pack_forget()
    else:
        editor.pack(fill="x",pady=4)

button(bar,"Window",choose)
button(bar,"Draft",show_draft)
button(bar,"Guide",lambda: set_mode("Guide"))
button(bar,"Act",lambda: set_mode("Act"),accent)
button(bar,"Mic on/off",lambda: emit(mute=True))
button(bar,"Stop",stop,accent)
button(bar,"End",lambda: emit(end=True))
label(root,scope,"#8be3d0")
label(root,mic,"#c4c3d2")
options = row()
for name, var, fn in [("Gemini",cloud,consent),("Image next typed turn",vision,None),("Speak replies",speak,lambda: emit(speak=speak.get()))]:
    tk.Checkbutton(options,text=name,variable=var,command=fn,bg=bg,fg=fg,selectcolor=bg,activebackground=bg,
                   activeforeground=fg).pack(side="left")
label(root,status,accent)
label(root,transcript,"#bbbaca")
reply = tk.Text(root,width=62,height=4,bg=bg,fg=fg,wrap="word",relief="flat",font=("Segoe UI",10),state="disabled")
reply.pack(fill="x")
line = row()
entry = tk.Entry(line,bg="#20202b",fg=fg,insertbackground=fg,font=("Segoe UI",11),relief="flat")
entry.pack(side="left",fill="x",expand=True,ipady=5)
editor = tk.Text(root,width=62,height=6,bg="#20202b",fg=fg,insertbackground=fg,wrap="word",font=("Segoe UI",10))
draft = Draft(editor)
def modified(_):
    if editor.edit_modified():
        editor.edit_modified(False)
        fence.document+=1
        emit(changed=True)
editor.bind("<<Modified>>",modified)
entry.bind("<Return>",submit)
button(line,"Go",submit)
root.bind("<Escape>",lambda _: stop())
root.protocol("WM_DELETE_WINDOW",lambda: emit(end=True))


def set_mode(value):
    stop()
    mode.set(value)
    emit(mode=value)


def poll():
    global target, speaker, speaking, expires, playback
    if not unlocked() or (expires and time.monotonic() >= expires):
        emit(end=True)
        root.destroy()
        return
    while not events.empty():
        e = events.get()
        if e.get("end"):
            silence()
            root.destroy()
            return
        if "prepareDraft" in e:
            emit(prepared=e["prepareDraft"])
        if "draftRequest" in e:
            import activity
            job=e["draftRequest"]
            try:
                if mode.get()!="Act" or not target or not unlocked():
                    raise ValueError("No active editor grant.")
                activity.attach(job["session"])
                fence.commit(draft,job,guard)
                if not editor.winfo_ismapped():
                    show_draft()
                status.set("Draft applied. Waiting for acknowledgement.")
                emit(receipt=job["id"],ok=True)
            except Exception:
                status.set("Draft unchanged or unverified. Inspect the draft.")
                emit(receipt=job["id"],ok=False)
            finally:
                if activity.state is not None:
                    activity.state.close()
                    activity.state=None
                    activity.tag=0
        if e.get("stop"):
            clear()
            silence()
        if "scope" in e:
            target = e.get("hwnd")
            scope.set(e["scope"][:105])
            expires = time.monotonic()+600 if target else 0
        if "state" in e:
            status.set(mode.get()+"   /   "+e["state"]+("   ·   "+str(e["elapsed"])+" ms" if "elapsed" in e else ""))
        if e.get("mic")=="Loading local Whisper" and target and win32gui.GetForegroundWindow()==win32gui.GetParent(root.winfo_id()):
            try:
                win32gui.SetForegroundWindow(target)
            except Exception:
                status.set("Focus the approved window first")
        if "mic" in e:
            mic.set("Microphone   /   "+e["mic"])
        if "draft" in e:
            entry.insert(0,e["draft"])
        if "goal" in e:
            transcript.set(e["goal"][:130])
        if "reply" in e:
            reply.configure(state="normal")
            reply.delete("1.0","end")
            reply.insert("end",e["reply"])
            reply.configure(state="disabled")
        if e.get("bounds"):
            mark(e["bounds"],bool(e.get("op")))
        if e.get("say") and speak.get():
            playback=e["revision"]
            try:
                from win32com.client import Dispatch
                speaker = speaker or Dispatch("SAPI.SpVoice")
                speaker.Speak(e["say"][:600], 19)  # async, purge, plain text
                speaking = True
            except Exception:
                status.set("Windows speech unavailable")
                emit(spoken=playback)
    if speaking and speaker.WaitUntilDone(0):
        speaking = False
        emit(spoken=playback)
    root.after(45,poll)


threading.Thread(target=read,daemon=True).start()
root.update_idletasks()
root.deiconify()
emit(ready=True)
poll()
root.mainloop()
