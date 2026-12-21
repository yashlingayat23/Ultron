import unittest
from unittest.mock import patch
import numpy as np
import wake


class WakeTests(unittest.TestCase):
    def test_require_wake_phrase(self):
        for text in ("Open Chrome", "Ultron", "I said hey Ultron", "Hey Ultronics", "hey"):
            self.assertIsNone(wake.phrase(text))
        self.assertEqual(wake.phrase("Hey, Ultron!"), "")
        self.assertEqual(wake.phrase("Hey Ultron, open Chrome"), "open Chrome")

    def test_only_wake_command_leaves_listener(self):
        audio = np.full((800, 1), .12, dtype="float32")
        silence = np.zeros_like(audio)
        clip = [(audio, False)] * 12 + [(silence, False)] * 12
        with patch.object(wake.sd,"query_devices",return_value={"default_samplerate":16000}), \
                patch.object(wake.sd,"InputStream") as mic, \
                patch.object(wake,"unlocked",return_value=True), \
                patch.object(wake,"transcribe",side_effect=["unrelated speech","Hey Ultron, open Chrome"]), \
                patch.object(wake,"emit") as emit:
            mic.return_value.__enter__.return_value.read.side_effect = clip * 2
            wake.listen(None)
            self.assertEqual([call.kwargs for call in emit.call_args_list],
                             [{"state":"listening"},{"command":"open Chrome"}])


if __name__ == "__main__":
    unittest.main()
