"""Disposable real Tk document. No global input."""
import tkinter as tk
from draft import Draft

root=tk.Tk()
root.withdraw()
try:
    widget=tk.Text(root)
    widget.insert("end","Keep this")
    draft=Draft(widget)
    def change(i,text,check=lambda:None):
        return draft.change("draft" if text else "undo",text,i,draft.stamp(),check)
    def refuse(callback):
        try:
            callback()
        except ValueError:
            return
        raise AssertionError("Expected refusal")
    change(1,"old")
    change(2,"new")
    assert draft.read()=="Keep this\nnew"
    change(3,"")
    assert draft.read()=="Keep this\nold"
    print("PASS owned suffix, revision, undo")
    refuse(lambda:change(3,"duplicate"))
    assert draft.read()=="Keep this\nold"
    print("PASS replay refused even if receipt lost")
    def cancel():
        raise ValueError("Stopped")
    refuse(lambda:change(4,"stopped",cancel))
    assert draft.read()=="Keep this\nold"
    print("PASS cancellation before commit")
    refuse(lambda:change(5,"race",lambda:widget.insert("end"," manual")))
    refuse(lambda:change(6,""))
    assert draft.read()=="Keep this\nold manual"
    print("PASS concurrent manual edit at commit preserved, subsequent undo refused")
finally:
    root.destroy()
