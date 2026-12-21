"""Session-only text editor. Range mutations and revision checks run on its UI thread."""
import hashlib
import threading


class DraftFence:
    def __init__(self):
        self.task=0
        self.document=0
        self.latest=0
        self.lock=threading.Lock()

    def snapshot(self,draft):
        return [self.task,self.document,draft.stamp().hex()]

    def advance(self,revision):
        with self.lock:
            self.latest=max(self.latest,revision)

    def commit(self,draft,job,check):
        check()
        with self.lock:
            def valid():
                check()
                if job["revision"]!=self.latest or job["snapshot"]!=self.snapshot(draft):
                    raise ValueError("Stopped or changed draft.")
            valid()
            return draft.change(job["op"],job["text"],job["id"],bytes.fromhex(job["snapshot"][2]),valid)


class Draft:
    def __init__(self, widget):
        self.widget = widget
        self.thread = threading.get_ident()
        self.owned = ""
        self.versions = []
        self.last = None
        self.applied = set()

    def read(self):
        return self.widget.get("1.0","end-1c")

    def stamp(self):
        return hashlib.sha256(self.read().encode()).digest()

    def change(self, operation, text, request, expected, check):
        if threading.get_ident()!=self.thread:
            raise ValueError("Wrong editor thread.")
        if request in self.applied:
            raise ValueError("Already applied.")
        if operation not in ("draft","undo") or len(text)>2400 or "\x00" in text:
            raise ValueError("Unsupported draft change.")
        if operation=="undo" and not self.versions:
            raise ValueError("No owned revision.")
        before=self.read()
        if not before.endswith(self.owned) or self.last is not None and self.stamp()!=self.last:
            raise ValueError("Draft changed. Preserve manual edits.")
        prefix=before[:len(before)-len(self.owned)]
        suffix=self.versions[-1] if operation=="undo" else ("\n" if prefix and not prefix.endswith("\n") else "")+text
        # Compute the start from the prefix, using Tcl's own character units.
        start=self.widget.index("1.0 + %d chars" % self.widget.tk.call("string","length",prefix))
        if self.widget.get(start,"end-1c")!=self.owned:
            raise ValueError("Ambiguous draft range.")
        check()
        if self.stamp()!=expected or self.read()!=before:
            raise ValueError("Concurrent edit. Nothing replaced.")
        # No event loop, dialog, RPC or await between the comparison and replace.
        self.widget.replace(start,"end-1c",suffix)
        self.applied.add(request)
        self.last=self.stamp()
        if self.read()!=prefix+suffix:
            raise ValueError("Draft uncertain. Inspect it before continuing.")
        self.versions=self.versions[:-1] if operation=="undo" else (self.versions+[self.owned])[-6:]
        self.owned=suffix
        return "Verified session draft. External documents unchanged."
