"""Synthetic callback tests. No SendInput or system-wide event generation."""
import ctypes
import struct
import time
from unittest import TestCase
from unittest.mock import patch
import activity
import input_batch
import safety


def latch():
    state = bytearray(activity.SIZE)
    struct.pack_into("d",state,8,time.monotonic())
    return state


def synthetic(keyboard, injected=False, tag=0, approve=False):
    data = ctypes.create_string_buffer(40)
    if approve:ctypes.c_uint32.from_buffer(data).value=0x59
    offset = 16 if keyboard else (24 if ctypes.sizeof(ctypes.c_void_p)==8 else 20)
    ctypes.c_size_t.from_buffer(data,offset).value=tag
    if injected:
        ctypes.c_uint32.from_buffer(data,8 if keyboard else 12).value=16 if keyboard else 1
    with patch.object(activity.user,"CallNextHookEx",return_value=41) as forward:
        result=activity.hook(keyboard)(0,0x100 if keyboard else 0x200,ctypes.addressof(data))
        forward.assert_called_once()
        assert result == 41


class ActivityTests(TestCase):
    def test_only_own_tagged_injection_continues(self):
        for keyboard in (True,False):
            for injected, tag in [(False,0),(False,123),(True,0),(True,456),(True,123)]:
                with patch.object(activity,"state",latch()), patch.object(activity,"tag",123):
                    synthetic(keyboard,injected,tag)
                    self.assertEqual(activity.state[0],int(not(injected and tag==123)))

    def test_approval_interruption(self):
        for keyboard in (True,False):
            def interrupt(*args):
                synthetic(keyboard)
                return 6
            with patch.object(activity,"state",latch()),patch.object(activity,"reviewing",return_value=False), \
                    patch.object(safety,"unlocked",return_value=True),patch.object(activity.user,"MessageBoxW",side_effect=interrupt), \
                    patch.object(safety.ctypes.windll.user32,"MessageBoxW",side_effect=interrupt):
                with self.assertRaisesRegex(ValueError,"Interrupted"):
                    safety.confirm("synthetic")

    def test_explicit_physical_approval_rechecked(self):
        def approve(*args):
            synthetic(True,approve=True)
            with self.assertRaises(ValueError):
                activity.check()
            activity.activity(True,0x101,False,0,True)
            return 6
        with patch.object(activity,"state",latch()), patch.object(activity,"reviewing",return_value=True), \
                patch.object(safety,"unlocked",return_value=True), \
                patch.object(safety.ctypes.windll.user32,"MessageBoxW",side_effect=approve):
            safety.confirm("synthetic")
            activity.check()

    def test_non_approval_during_review(self):
        with patch.object(activity,"state",latch()),patch.object(activity,"reviewing",return_value=True):
            activity.review(True)
            synthetic(True)
            with self.assertRaises(ValueError):
                activity.check()

    def test_stale_heartbeat_blocks(self):
        with patch.object(activity,"state",bytearray(activity.SIZE)):
            with self.assertRaises(ValueError):
                activity.check()

    def test_atomic_chord_tagged_and_released(self):
        def send(n,events,size):
            self.assertEqual([e.data.key.extra for e in events],[123]*4)
            self.assertEqual([e.data.key.flags for e in events],[0,0,2,2])
            return n
        with patch.object(activity,"state",latch()),patch.object(activity,"tag",123), \
                patch.object(safety,"unlocked",return_value=True),patch.object(input_batch.win32gui,"GetForegroundWindow",return_value=42), \
                patch.object(input_batch.user,"GetAsyncKeyState",return_value=0),patch.object(input_batch.user,"SendInput",side_effect=send) as function:
            input_batch.chord(42,("ctrl","c"))
            synthetic(False)
            with self.assertRaises(ValueError):
                input_batch.chord(42,("ctrl","c"))
            function.assert_called_once()
