"""Drive only the disposable overlay's own widget callbacks. Never send OS input."""
import runpy
import tkinter as tk
from pathlib import Path
import sys
from unittest.mock import patch

original = tk.Tk.mainloop


def exercise(root):
    ui = sys._getframe(1).f_globals
    phase = 0
    def button(name):
        for parent in root.winfo_children():
            for c in parent.winfo_children():
                if isinstance(c, tk.Button) and c.cget("text") == name:
                    c.invoke()
                    return
        raise AssertionError(name)

    def submit(text):
        ui["entry"].insert(0,text)
        button("Go")

    def drive():
        nonlocal phase
        state = ui["status"].get()
        reply = ui["reply"].get("1.0", "end").strip()
        if phase == 0 and "mic and cloud off" in state:
            assert not ui["cloud"].get() and not ui["speak"].get() and "Muted" in ui["mic"].get()
            button("Window")
            phase = 1
        elif phase == 1 and "10 min" in state:
            button("Act")
            ui["emit"](cloud=True)
            submit("old request")
            phase = 2
        elif phase == 2 and "Waiting for Gemini" in state:
            button("Stop")
            root.after(650,lambda:submit("change this"))
            phase = 3
        elif phase == 3 and "Waiting for Gemini" in state and ui["transcript"].get()=="change this":
            submit("enable Amber")
            phase = 4
        elif phase == 4 and reply == "Complete":
            submit("Point to Amber")
            phase = 5
        elif phase == 5 and ui["marks"]:
            assert "Muted" in ui["mic"].get()
            submit("session draft Alpha")
            phase = 6
        elif phase==6 and "Verified session draft" in state and ui["draft"].read()=="Alpha":
            submit("revise draft Beta")
            phase = 7
        elif phase==7 and "Verified session draft" in state and ui["draft"].read()=="Beta":
            submit("undo draft")
            phase = 8
        elif phase==8 and "Verified session draft" in state and ui["draft"].read()=="Alpha":
            button("End")
            return
        root.after(35,drive)
    root.after(100,drive)
    original(root)


with patch.object(tk.Tk,"mainloop",exercise):
    runpy.run_path(str(Path(__file__).with_name("overlay.py")),run_name="__main__")
