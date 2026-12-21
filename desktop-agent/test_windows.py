import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import windows


class WindowsActions(unittest.TestCase):
    def test_sort_and_undo(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(windows, "confirm") as confirm, patch.object(windows,"guard"):
            root = Path(tmp)
            with patch.object(windows, "HERE", root):
                (root / "Images").mkdir()
                (root / "Images" / "existing.jpg").write_text("original")
                (root / "existing.jpg").write_text("second")
                (root / "example.pdf").write_text("example")
                (root / "leave.exe").touch()
                self.assertIn("Moved 1", windows.organize(root))
                confirm.assert_called_once()
                self.assertTrue((root / "leave.exe").exists())
                self.assertEqual((root / "Images" / "existing.jpg").read_text(), "original")
                self.assertEqual((root / "Documents" / "example.pdf").read_text(), "example")
                self.assertIn("Moved 1", windows.organize(root, True))
                self.assertEqual((root / "example.pdf").read_text(), "example")

    def test_changed_file_not_undone(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(windows,"confirm"), patch.object(windows,"guard"):
            root=Path(tmp)
            with patch.object(windows,"HERE",root):
                (root/"first.txt").write_text("first")
                windows.organize(root)
                edited=root/"Documents"/"first.txt"
                edited.write_text("changed")
                self.assertIn("Moved 0",windows.organize(root,True))
                self.assertEqual(edited.read_text(),"changed")

    def test_cancel(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(windows, "confirm", side_effect=ValueError):
            file = Path(tmp) / "report.txt"
            file.touch()
            with self.assertRaises(ValueError):
                windows.organize(Path(tmp))
            self.assertTrue(file.exists())

    def test_unknown_action(self):
        with self.assertRaises(ValueError):
            windows.execute({"type": "shell"})


class ChromeLaunch(unittest.TestCase):
    def test_already_open_does_not_spawn(self):
        import launch
        with patch.object(launch,"guard"), patch.object(launch,"resolve",return_value=Path("chrome.exe")), \
                patch.object(launch,"chrome_window_visible",return_value=True), \
                patch.object(launch,"confirm") as confirm, patch.object(launch.subprocess,"Popen") as spawn:
            self.assertEqual(launch.launch({"type":"open_app","app":"chrome"}),"Chrome is already open.")
            confirm.assert_not_called()
            spawn.assert_not_called()

    def test_approved_launch_reports_verified_window_once(self):
        import launch
        with tempfile.TemporaryDirectory() as tmp:
            exe=Path(tmp)/"chrome.exe"
            exe.touch()
            with patch.object(launch,"guard"), patch.object(launch,"resolve",return_value=exe), \
                    patch.object(launch,"chrome_window_visible",side_effect=[False,True]), \
                    patch.object(launch,"confirm") as confirm, patch.object(launch.subprocess,"Popen") as spawn:
                self.assertEqual(launch.launch({"type":"open_app","app":"chrome"}),"Chrome is open.")
                confirm.assert_called_once()
                spawn.assert_called_once()

    def test_explicit_flag_needs_trusted_path_and_live_monitor(self):
        import launch
        for monitored,trusted,should_confirm in ((True,True,False),(False,True,True),(True,False,True)):
            with tempfile.TemporaryDirectory() as tmp:
                exe=Path(tmp)/"notepad.exe"
                exe.touch()
                with patch.object(launch,"guard"), patch.object(launch,"resolve",return_value=exe), \
                        patch.object(launch,"activity_monitor_attached",return_value=monitored), \
                        patch.object(launch,"direct_installation",return_value=trusted), \
                        patch.object(launch,"confirm") as confirm, patch.object(launch.subprocess,"Popen") as spawn:
                    launch.launch({"type":"open_app","app":"notepad","_directOpen":True})
                    self.assertEqual(confirm.call_count,int(should_confirm))
                    spawn.assert_called_once()

    def test_direct_whatsapp_only_activates_the_fixed_store_identity(self):
        import launch
        exe=Path("C:/Windows/explorer.exe")
        with patch.object(launch,"guard"),patch.object(launch,"resolve",return_value=exe), \
                patch.object(launch,"activity_monitor_attached",return_value=True), \
                patch.object(launch,"confirm") as confirm,patch.object(launch.subprocess,"Popen") as spawn:
            result=launch.launch({"type":"open_app","app":"whatsapp","_directOpen":True})
            self.assertIn("No message was sent.",result)
            self.assertEqual(spawn.call_args.args[0],[str(exe),launch.WHATSAPP_APP_ID])
            confirm.assert_not_called()

    def test_declined_approval_does_not_spawn(self):
        import launch
        from safety import ApprovalDeclined
        with tempfile.TemporaryDirectory() as tmp:
            exe=Path(tmp)/"chrome.exe"
            exe.touch()
            with patch.object(launch,"guard"), patch.object(launch,"resolve",return_value=exe), \
                    patch.object(launch,"chrome_window_visible",return_value=False), \
                    patch.object(launch,"confirm",side_effect=ApprovalDeclined), patch.object(launch.subprocess,"Popen") as spawn:
                with self.assertRaises(ApprovalDeclined):
                    launch.launch({"type":"open_app","app":"chrome"})
                spawn.assert_not_called()


if __name__ == "__main__":
    unittest.main()
