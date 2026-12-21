import socket
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch, Mock
import windows
import public_pages
import workspace
import disclosure


class Recovery(unittest.TestCase):
    def test_interrupted_rename(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(windows,"confirm"),patch.object(windows,"guard"):
            root=Path(tmp)
            with patch.object(windows,"HERE",root):
                for name in ("first.txt","second.txt"):
                    (root/name).write_text(name)
                original=Path.rename
                def crash(source,target):
                    original(source,target)
                    raise InterruptedError()
                with patch.object(Path,"rename",crash),self.assertRaises(InterruptedError):
                    windows.organize(root)
                with self.assertRaisesRegex(ValueError,"previous"):
                    windows.organize(root)
                self.assertIn("Moved 1",windows.organize(root,True))
                for name in ("first.txt","second.txt"):
                    self.assertEqual((root/name).read_text(),name)

    def test_definition_bound(self):
        self.assertNotEqual(workspace.grant_digest({"work":"a"}),workspace.grant_digest({"work":"b"}))

    def test_public_destination_only(self):
        for ip in ("127.0.0.1","192.168.1.10","::1","169.254.169.254","224.0.0.1"):
            with patch.object(socket,"getaddrinfo",return_value=[(0,0,0,"",(ip,443))]),self.assertRaises(ValueError):
                public_pages.destination("https://source.invalid/")

    def test_redirect_never_followed(self):
        with patch.object(public_pages,"guard"),patch.object(socket,"getaddrinfo",return_value=[(0,0,0,"",("8.8.8.8",443))]), \
             patch.object(public_pages,"Pinned") as cls:
            cls.return_value.getresponse.return_value=Mock(status=302)
            with self.assertRaisesRegex(ValueError,"Redirect"):
                public_pages.fetch("https://source.invalid/")
            self.assertEqual(cls.return_value.request.call_count,1)

    def test_exact_payload_preview(self):
        with patch.object(disclosure,"guard"),patch.object(disclosure,"preview") as display:
            a=disclosure.review('{"context":{"goal":"test"},"image":"AQID"}')
            display.assert_called_once_with('{"goal":"test"}',"AQID")
            b=disclosure.review('{"context":{"goal":"test"},"image":"AAID"}')
            self.assertNotEqual(a,b)

    def test_local_files(self):
        import local_files
        with tempfile.TemporaryDirectory() as tmp,patch.object(local_files,"guard"),patch.object(local_files,"confirm"):
            root=Path(tmp).resolve()
            original=root/"agenda.txt"
            original.write_text("sample",encoding="utf8")
            def perform(op,name):
                return local_files.operate(root,op,name,lambda:None)
            self.assertEqual(perform("find files","agenda"),"agenda.txt")
            self.assertIn("sample",perform("preview file","agenda.txt"))
            self.assertIn("Verified copy",perform("copy file","agenda.txt"))
            self.assertEqual([f.read_text() for f in root.glob("*.txt")],["sample","sample"])
            for bad in ("../agenda.txt","sub/agenda.txt","agenda.txt:ads.txt","secrets.txt",".env","run.cmd"):
                with self.assertRaises(ValueError):
                    perform("copy file",bad)
            self.assertEqual(original.read_text(),"sample")

    def test_file_replacement_before_dispatch(self):
        import local_files
        with tempfile.TemporaryDirectory() as tmp,patch.object(local_files,"guard"):
            root=Path(tmp).resolve()
            original=root/"agenda.md"
            original.write_text("first")
            with patch.object(local_files,"confirm",side_effect=lambda _:original.write_text("second version")):
                with self.assertRaisesRegex(ValueError,"Source changed"):
                    local_files.operate(root,"copy file","agenda.md",lambda:None)
            self.assertEqual(len(list(root.iterdir())),1)

    def test_revised_document(self):
        import local_files
        with tempfile.TemporaryDirectory() as tmp,patch.object(local_files,"guard"),patch.object(local_files,"confirm") as ask:
            root=Path(tmp).resolve()
            original=root/"agenda.md"
            original.write_bytes(b"Alpha\r\nBeta\r\n")
            def revise():
                return local_files.operate(root,"revise file",'agenda.md replace "Beta" with "Gamma"',lambda:None)
            result=revise()
            self.assertEqual(ask.call_count,2)
            self.assertEqual(original.read_bytes(),b"Alpha\r\nBeta\r\n")
            self.assertEqual((root/result.split(": ")[1]).read_bytes(),b"Alpha\r\nGamma\r\n")
            original.write_text("Beta Beta")
            with self.assertRaises(ValueError):revise()
            original.write_text("Beta")
            def changed(_):
                if ask.call_count==5:original.write_text("manual edit")
            ask.side_effect=changed
            with self.assertRaisesRegex(ValueError,"Source changed"):revise()
            self.assertEqual(original.read_text(),"manual edit")
            self.assertEqual(len(list(root.glob("*.md"))),2)

    def test_reconcile_output(self):
        import outputs
        with tempfile.TemporaryDirectory() as tmp,patch.object(outputs,"guard"):
            root=Path(tmp).resolve()
            dest=root/("Ultron-"+"a"*32+".txt")
            with patch.object(Path,"rename",side_effect=InterruptedError),self.assertRaises(InterruptedError):
                outputs.publish(dest,b"fixture",lambda:None)
            self.assertFalse(dest.exists())
            self.assertEqual(outputs.reconcile(root)["pending"],1)
            other=root/("Ultron-"+"b"*32+".txt")
            outputs.publish(other,b"verified",lambda:None)
            self.assertEqual(outputs.reconcile(root)["committed"],1)
            other.write_bytes(b"manual")
            self.assertEqual(outputs.reconcile(root)["ambiguous"],1)
            self.assertEqual(other.read_bytes(),b"manual")

    def test_exclusive_edit(self):
        import local_files
        import pywintypes
        with tempfile.TemporaryDirectory() as tmp,patch.object(local_files,"confirm"),patch.object(local_files,"guard"):
            root=Path(tmp).resolve()
            source=root/"draft.md"
            source.write_bytes(b"heading\r\nBlue\r\n")
            def edit(new):
                return local_files.operate(root,"edit file",'draft.md replace "Blue" with "'+new+'"',lambda:None)
            with self.assertRaises(ValueError):edit("Green")
            with source.open("rb"),self.assertRaises(pywintypes.error):edit("Gold")
            self.assertEqual(source.read_bytes(),b"heading\r\nBlue\r\n")
            self.assertIn("Verified",edit("Gold"))
            self.assertEqual(source.read_bytes(),b"heading\r\nGold\r\n")
            self.assertEqual(next(root.glob("Ultron-backup-*")).read_bytes(),b"heading\r\nBlue\r\n")
