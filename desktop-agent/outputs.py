"""Recoverable local outputs. Never replace an existing destination."""
import hashlib
import json
import os
import re
import uuid
from contextlib import contextmanager
from pathlib import Path
import win32file
from safety import guard


@contextmanager
def pinned(root):
    from workspace import folder
    root=folder(root)
    # Share read/write but not delete. Prevent renaming the selected directory.
    handle=win32file.CreateFile(str(root),0,3,None,3,0x02000000|0x00200000,None)
    try:
        before=root.stat()
        def check():
            guard()
            if folder(root)!=root or not os.path.samestat(before,root.stat()):
                raise ValueError("Output directory changed.")
        check()
        yield check
    finally:
        handle.Close()


def write(path,data):
    with path.open("xb") as stream:
        if stream.write(data)!=len(data):
            raise ValueError("Incomplete output.")
        stream.flush()
        os.fsync(stream.fileno())


def matches(path,entry):
    if not path.is_file() or path.is_symlink() or path.is_junction():
        return False
    info=path.stat()
    return (info.st_nlink==1 and not info.st_file_attributes & 0x400 and info.st_size<=131072
            and [info.st_dev,info.st_ino]==entry["identity"]
            and hashlib.sha256(path.read_bytes()).hexdigest()==entry["digest"])


def publish(dest,data,verify):
    if len(data)>131072:
        raise ValueError("Output too large.")
    with pinned(dest.parent) as check:
        check()
        verify()
        pending=dest.parent/(".ultron-"+uuid.uuid4().hex+".part")
        record=pending.with_suffix(".json")
        write(pending,data)
        stat=pending.stat()
        entry={"name":dest.name,"identity":[stat.st_dev,stat.st_ino],"digest":hashlib.sha256(data).hexdigest()}
        write(record,json.dumps(entry).encode())
        check()
        verify()
        if not matches(pending,entry) or dest.exists():
            raise ValueError("Output conflict. Inspect pending files.")
        guard()
        pending.rename(dest)  # Windows rename fails on collision.
        check()
        if not matches(dest,entry):
            raise ValueError("Output uncertain. Inspect the destination.")
        # The immutable receipt remains for restart reconciliation.
        return dest.name


def reconcile(root):
    counts={"committed":0,"pending":0,"ambiguous":0}
    with pinned(root) as check:
        for record in root.glob(".ultron-*.json"):
            check()
            try:
                if record.is_symlink() or record.stat().st_size>1024 or record.stat().st_nlink!=1:
                    raise ValueError()
                entry=json.loads(record.read_bytes())
                if not re.fullmatch(r"Ultron-(?:(?:copy|revision|backup)-)?[a-f0-9]{32}\.(txt|md)",entry["name"],re.I):
                    raise ValueError()
                dest=root/entry["name"]
                part=record.with_suffix(".part")
                if not part.exists() and matches(dest,entry):
                    counts["committed"]+=1
                elif not dest.exists() and matches(part,entry):
                    counts["pending"]+=1
                else:
                    counts["ambiguous"]+=1
            except (ValueError,TypeError,KeyError,OSError):
                counts["ambiguous"]+=1
        for part in root.glob(".ultron-*.part"):
            if not part.with_suffix(".json").exists():
                counts["ambiguous"]+=1
    return counts
