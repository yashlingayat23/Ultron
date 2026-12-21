"""Explicit local text-file operations. Never return file data to model context."""
import os
from pathlib import Path
import re
import uuid
from safety import guard, confirm

TEXT = {".txt",".md"}
PRIVATE = re.compile(r"password|passphrase|credential|token|private[ _-]?key|secret|api[ _-]?key|recovery|\.env",re.I)


def allowed(name):
    return bool(name and not PRIVATE.search(name) and not name.startswith((".", "~"))
                and not name.endswith((" ", ".")) and Path(name).suffix.lower() in TEXT
                and Path(name).name==name and not any(ch in name for ch in '\\/:*?"<>|')
                and not any(ord(ch)<32 for ch in name))


def regular(path):
    return (path.is_file() and not path.is_symlink() and not path.is_junction()
            and path.stat().st_nlink==1 and not path.stat().st_file_attributes & 0x400)


def identity(path):
    info=path.stat()
    return (info.st_dev,info.st_ino,info.st_size,info.st_mtime_ns)


def operate(root,operation,name,check):
    from workspace import folder
    root=folder(root)
    anchor=identity(root)[:2]
    def verify():
        guard()
        check()
        if folder(root)!=root or identity(root)[:2]!=anchor:
            raise ValueError("Workspace changed.")
    inplace=operation=="edit file"
    revision=inplace or operation=="revise file"
    if revision:
        change=re.fullmatch(r'(.+?\.(?:txt|md)) replace "([^"\r\n]{1,250})" with "([^"\r\n]{1,400})"',name,re.I)
        if not change or change[2]==change[3] or PRIVATE.search(change[3]):
            raise ValueError('Use Revise file name.txt replace "old" with "new".')
        name=change[1]
        operation="copy file"
    name=name.strip()
    if operation=="check outputs":
        from outputs import reconcile
        confirm("Check local output receipts in "+str(root)+"? No changes.")
        verify()
        return str(reconcile(root))
    if not name or len(name)>160 or PRIVATE.search(name):
        raise ValueError("Use a short non-sensitive name.")
    if operation=="find files":
        confirm("Find text and Markdown files in this folder only?\n"+str(root)+"\nFilter: "+name)
        verify()
        found=[]
        for item in root.iterdir():
            if len(found)>=20:
                break
            if name.casefold() in item.name.casefold() and allowed(item.name) and regular(item):
                found.append(item.name)
        verify()
        return "\n".join(sorted(found)) or "No eligible matching text files."
    if operation not in ("preview file","copy file","open file") or not allowed(name):
        raise ValueError("Use a single .txt or .md name from the approved folder.")
    path=root/name
    if not regular(path) or path.resolve()!=path or path.stat().st_size>65536:
        raise ValueError("Choose a regular text file up to 64 KiB.")
    original=identity(path)
    dest=root/(("Ultron-revision-" if revision else "Ultron-copy-")+uuid.uuid4().hex+path.suffix)
    detail={"preview file":"Display a local excerpt in Live", "copy file":"Create a new local copy at "+str(dest),
            "open file":"Open this source in Notepad (edits remain possible)"}
    if revision:detail[operation]="Read this source for a separately confirmed edit"
    confirm(detail[operation]+"?\nSource: "+str(path))
    verify()
    if not regular(path) or identity(path)!=original:
        raise ValueError("Source changed.")
    with path.open("rb") as stream:
        if os.fstat(stream.fileno()).st_ino!=original[1]:
            raise ValueError("Source replaced.")
        data=stream.read(65537)
    if len(data)>65536 or b"\0" in data or identity(path)!=original:
        raise ValueError("Source changed or binary.")
    text=data.decode("utf-8-sig")
    if PRIVATE.search(text):
        raise ValueError("Possible sensitive material. Open manually.")
    verify()
    if operation=="preview file":
        return "Local excerpt (untrusted)\n"+text[:1600]
    if operation=="open file":
        import subprocess
        from launch import resolve
        editor=resolve("notepad")
        verify()
        if not regular(path) or identity(path)!=original:
            raise ValueError("Source changed.")
        subprocess.Popen([str(editor),str(path)],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        return "Requested Notepad. Check the opened document."
    if revision:
        if text.count(change[2])!=1:
            raise ValueError("The original text must occur exactly once.")
        updated=text.replace(change[2],change[3],1)
        if PRIVATE.search(updated):
            raise ValueError("Sensitive revision refused.")
        if inplace:
            return edit_range(path,original,data,change[2],change[3],verify)
        data=updated.encode("utf-8-sig" if data.startswith(b"\xef\xbb\xbf") else "utf8")
        confirm("Create a new revision at "+str(dest)+"?\nReplace exactly "+repr(change[2])+" with "+repr(change[3])+". The source stays unchanged.")
    verify()
    if not regular(path) or identity(path)!=original:
        raise ValueError("Source changed.")
    guard()
    from outputs import publish
    def approved():
        verify()
        if not regular(path) or identity(path)!=original:
            raise ValueError("Source changed.")
    publish(dest,data,approved)
    return ("Verified new revision: " if revision else "Verified copy: ")+dest.name


def edit_range(path,original,data,old,new,verify):
    import msvcrt
    import win32file
    from outputs import pinned,publish
    before,after=old.encode(),new.encode()
    if len(before)!=len(after) or data.count(before)!=1 or path.name.startswith("Ultron-backup-"):
        raise ValueError("Use Revise file for a separate revision. In-place edits require equal byte lengths.")
    backup=path.with_name("Ultron-backup-"+uuid.uuid4().hex+path.suffix)
    confirm("Edit this closed local file in place?\n"+str(path)+"\nReplace "+repr(old)+" with "+repr(new)+
            "\nFirst preserve a verified backup at "+str(backup)+". Close all editors before approving.")
    with pinned(path.parent) as check:
        verify()
        if not regular(path) or identity(path)!=original:
            raise ValueError("Source changed.")
        # Exclusive access, existing object only, no reparse traversal at the leaf.
        handle=win32file.CreateFile(str(path),0xc0000000,0,None,3,0x00200000,None)
        fd=msvcrt.open_osfhandle(handle.Detach(),os.O_BINARY|os.O_RDWR)
        with os.fdopen(fd,"r+b",buffering=0) as stream:
            def validate():
                check()
                verify()
                info=os.fstat(fd)
                stream.seek(0)
                if (info.st_nlink!=1 or info.st_ino!=original[1] or info.st_size!=len(data)
                        or stream.read(65537)!=data):
                    raise ValueError("Original version changed.")
            validate()
            publish(backup,data,validate)
            validate()
            stream.seek(data.index(before))
            guard()
            if stream.write(after)!=len(after):
                raise ValueError("Incomplete edit. Inspect backup.")
            os.fsync(fd)
            stream.seek(0)
            if stream.read(65537)!=data.replace(before,after,1):
                raise ValueError("Edit uncertain. Inspect backup.")
    return "Verified range edit. Original preserved in "+backup.name
