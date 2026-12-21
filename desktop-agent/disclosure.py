"""Review an immutable, exact local copy of one Gemini request. No recapture."""
import base64
import hashlib
import io
import json
import time
import tkinter as tk

import activity
from safety import guard


def preview(text, image):
    from PIL import Image, ImageTk
    root = tk.Tk()
    root.withdraw()
    root.title("Ultron | Private data review")
    root.attributes("-topmost", True)
    root.configure(bg="#121219", padx=12, pady=10)
    approved = False
    try:
        width, height = root.winfo_screenwidth(), root.winfo_screenheight()
        tk.Label(root,text="Gemini   /   Review every page. Press Y to share once, N to cancel.",
                 bg="#121219",fg="#ff5869",font=("Segoe UI",11,"bold")).pack()
        if image:
            data = Image.open(io.BytesIO(base64.b64decode(image,validate=True)))
            if data.format!="JPEG" or data.width>width-100 or data.height>height//2:
                raise ValueError("Image too large to review.")
            bitmap = ImageTk.PhotoImage(data)
            tk.Label(root,image=bitmap).pack()
        # Escaped JSON ensures control characters, bidi marks and newlines cannot hide fields.
        area = tk.Text(root,width=min(95,(width-100)//10),height=8,wrap="char",
                       font=("Consolas",10),bg="#1e1e28",fg="#ffffff")
        area.pack()
        area.insert("1.0",text)
        area.configure(state="disabled")
        label=tk.Label(root,bg="#121219",fg="#ffffff")
        label.pack()
        root.update_idletasks()
        if root.winfo_reqwidth()>width-30 or root.winfo_reqheight()>height-90:
            raise ValueError("Review does not fit on this display.")
        root.geometry("+10+10")
        root.deiconify()
        root.update()
        root.focus_force()
        deadline=time.monotonic()+30

        def show():
            more=area.yview()[1]<.999999
            label.configure(text="Y = next page   /   N = cancel" if more else "Y = send exactly the above   /   N = cancel")
        def accept(_):
            nonlocal approved
            if time.monotonic()>deadline:
                root.quit()
                return
            if activity.state is not None:
                activity.review(False)
                guard()
            if area.yview()[1]<.999999:
                area.yview_scroll(6,"units")
                show()
                activity.review(True)
                return
            approved=True
            root.quit()
        root.bind("<KeyPress-y>",accept)
        root.bind("<KeyPress-n>",lambda _:root.quit())
        root.protocol("WM_DELETE_WINDOW",root.quit)
        root.after(30000,root.quit)
        show()
        activity.review(True)
        root.mainloop()
        if not approved or time.monotonic()>deadline:
            raise ValueError("Disclosure declined or expired.")
        guard()
    finally:
        root.destroy()


def review(serialized):
    guard()
    payload = json.loads(serialized)
    if set(payload)-{"context","image"} or "context" not in payload:
        raise ValueError("Invalid disclosure.")
    text=json.dumps(payload["context"],ensure_ascii=True,separators=(",",":"))
    if len(text)>24000:
        raise ValueError("Too much data for review. Choose a smaller window.")
    expires=int(time.time()*1000)+30000
    preview(text,payload.get("image"))
    guard()
    return {"expires":expires,"digest":hashlib.sha256(serialized.encode()).hexdigest()}
