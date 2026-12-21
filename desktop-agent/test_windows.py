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


if __name__ == "__main__":
    unittest.main()
