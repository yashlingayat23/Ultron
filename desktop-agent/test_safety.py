import unittest
from unittest.mock import patch
import live_tools
import safety


class SafetyTests(unittest.TestCase):
    def test_approval_expires(self):
        with patch.object(safety, "unlocked", return_value=True), \
                patch.object(safety.time, "monotonic", side_effect=[0,31]), \
                patch.object(safety.ctypes.windll.user32, "MessageBoxW", return_value=6):
            with self.assertRaisesRegex(ValueError,"expired"):
                safety.confirm("synthetic")
    def test_lock_before_click(self):
        with patch.object(safety, "unlocked", side_effect=[True,False]), \
                patch.object(safety.ctypes.windll.user32, "MessageBoxW", return_value=6):
            with self.assertRaisesRegex(ValueError,"locked"):
                safety.confirm("synthetic")
    def test_unsafe_external_write_removed(self):
        self.assertFalse(hasattr(live_tools,"write"))
