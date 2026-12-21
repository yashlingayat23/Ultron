import unittest
from unittest.mock import patch, MagicMock
import numpy as np
import wake


class WakeTests(unittest.TestCase):
    def test_require_wake_phrase(self):
        for text in ("Open Chrome", "Ultron", "I said hey Ultron", "Hey Ultronics", "hey"):
            self.assertIsNone(wake.phrase(text))
        self.assertEqual(wake.phrase("Hey, Ultron!"), "")
        self.assertEqual(wake.phrase("Hey Ultron, open Chrome"), "open Chrome")

    def test_onset_while_transcription_stalled(self):
        import threading
        started=threading.Event()
        second=threading.Event()
        done=threading.Event()
        acquired=[]
        sd=MagicMock()
        sd.query_devices.return_value={"default_samplerate":16000}
        loud=np.full((800,1),.12,dtype="float32")
        def blocks():
            yield loud,False
            for _ in range(12):
                yield np.zeros_like(loud),False
            self.assertTrue(started.wait(2))
            yield loud,False
            self.assertTrue(done.wait(2))
            yield loud,True
        def transcribe(*_):
            started.set()
            second.wait(2)
            return "first"
        def emitted(**event):
            if event.get("state")=="speech":
                acquired.append(event["acquired"])
                if len(acquired)==2:second.set()
            if event.get("command"):
                self.assertEqual(event["acquired"],acquired[0])
                done.set()
        sd.InputStream.return_value.__enter__.return_value.read.side_effect=blocks()
        with patch.object(wake,"unlocked",return_value=True),patch.object(wake,"emit",side_effect=emitted), \
                patch.object(wake,"transcribe",side_effect=transcribe),patch.object(wake.time,"time",side_effect=[1,2]):
            wake.live_capture(None,sd)
        self.assertEqual(acquired,[950,1950])

    def test_workday_interrupt(self):
        sd=MagicMock()
        sd.query_devices.return_value={"default_samplerate":16000}
        stream=sd.InputStream.return_value.__enter__.return_value
        audio=np.full((800,1),.12,dtype="float32")
        stream.read.side_effect=[(np.zeros_like(audio),False),(audio,False),(audio,False)]
        with patch.object(wake,"unlocked",return_value=True),patch.object(wake,"emit") as emit:
            wake.interrupt(sd)
            self.assertEqual([e.kwargs["state"] for e in emit.call_args_list],["listening","interrupt"])
            self.assertEqual(stream.read.call_count,3)

    def test_only_wake_command_leaves_listener(self):
        audio = np.full((800, 1), .12, dtype="float32")
        silence = np.zeros_like(audio)
        clip = [(audio, False)] * 12 + [(silence, False)] * 12
        sd = MagicMock()
        with patch.object(sd,"query_devices",return_value={"default_samplerate":16000}), \
                patch.object(sd,"InputStream") as mic, \
                patch.object(wake,"unlocked",return_value=True), \
                patch.object(wake,"transcribe",side_effect=["unrelated speech","Hey Ultron, open Chrome"]), \
                patch.object(wake,"emit") as emit:
            mic.return_value.__enter__.return_value.read.side_effect = clip * 2
            wake.listen(None, sd)
            self.assertEqual([call.kwargs for call in emit.call_args_list],
                             [{"state":"listening"},{"command":"open Chrome"}])


if __name__ == "__main__":
    unittest.main()
