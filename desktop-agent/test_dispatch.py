import unittest
from unittest.mock import patch,Mock
import live_tools as tools
from draft import DraftFence

class Boundary(unittest.TestCase):
    def setUp(self):
        self.scope={"app":"notepad.exe","title":"Synthetic"}
        self.row={"name":"Amber","role":"CheckBox","toggle":0,"id":"a","focused":True}
        self.control=Mock()
        self.control.iface_toggle.CurrentToggleState=1
        self.rows={"a":(self.row,self.control)}
        for name,value in {"check":1,"controls":self.rows,"guard":None,"protected":False,
                           "describe":self.row,"confirm":None}.items():
            hook=patch.object(tools,name,return_value=value)
            hook.start()
            self.addCleanup(hook.stop)

    def test_exact_checkbox(self):
        self.assertIn("Verified",tools.core_control(self.scope,"click","amber","enable Amber"))
        self.control.iface_toggle.Toggle.assert_called_once()

    def test_replaced_or_duplicate(self):
        for identity in ("a","b"):
            def replace(_):
                if identity=="a":
                    self.rows.clear()
                self.rows["b"]=({**self.row,"id":"b"},Mock())
            tools.confirm.side_effect=replace
            with self.assertRaises(ValueError):
                tools.core_control(self.scope,"click","amber","enable Amber")
            self.rows.clear()
            self.rows["a"]=(self.row,self.control)
        self.control.iface_toggle.Toggle.assert_not_called()

    def test_denied(self):
        for key in ("enter","paste","save","undo","tab"):
            with self.assertRaises(ValueError):
                tools.core_control(self.scope,"shortcut",key,"press "+key)
        for goal in ("click Amber","enable Amber and send","enable Other","do not enable Amber","press Enter"):
            with self.assertRaises(ValueError):
                tools.core_control(self.scope,"click","amber",goal)
        with self.assertRaises(ValueError):
            tools.core_control({"app":"chrome.exe"},"click","amber","enable Amber")
        tools.confirm.assert_not_called()

    def test_page_scroll(self):
        self.row["role"]="Document"
        pattern=self.control.iface_scroll
        pattern.CurrentVerticalScrollPercent=10
        pattern.Scroll.side_effect=lambda *_:setattr(pattern,"CurrentVerticalScrollPercent",60)
        self.assertIn("Verified",tools.core_control(self.scope,"shortcut","page down","press page down"))
        pattern.Scroll.assert_called_once_with(2,3)
        tools.confirm.side_effect=lambda _:self.rows.clear()
        with self.assertRaises(ValueError):
            tools.core_control(self.scope,"scroll","down","scroll down")
        pattern.Scroll.assert_called_once()

    def test_pending_draft(self):
        for change in ("edit","restored","stop","newer","fresh"):
            fence=DraftFence()
            draft=Mock()
            draft.stamp.return_value=b"first"
            job=dict(snapshot=fence.snapshot(draft),revision=0,id="one",op="draft",text="fixture")
            if change=="edit":draft.stamp.return_value=b"changed"
            if change=="restored":fence.document+=2
            if change=="stop":fence.task+=1
            if change=="newer":fence.advance(1)
            if change=="fresh":
                fence.commit(draft,job,lambda:None)
                draft.change.assert_called_once()
            else:
                with self.assertRaises(ValueError):
                    fence.commit(draft,job,lambda:None)
                draft.change.assert_not_called()

    def test_dispatch_guard(self):
        import activity
        import windows
        with patch.object(windows,"guard") as guard,patch.object(windows.time,"time",return_value=10):
            with patch.object(activity,"state",None),self.assertRaises(ValueError):
                windows.execute({"type":"dispatch_guard","scope":self.scope,"expires":20000})
            with patch.object(activity,"state",bytearray(16)):
                with self.assertRaises(ValueError):
                    windows.execute({"type":"dispatch_guard","scope":self.scope,"expires":10000})
                self.assertEqual(windows.execute({"type":"dispatch_guard","scope":self.scope,"expires":20000}),{"checked":10000})
                tools.check.assert_called_with(self.scope)
                tools.check.side_effect=ValueError("Window changed")
                with self.assertRaisesRegex(ValueError,"Window changed"):
                    windows.execute({"type":"dispatch_guard","scope":self.scope,"expires":20000})
                tools.check.side_effect=None
                guard.side_effect=[None,ValueError("locked")]
                with self.assertRaisesRegex(ValueError,"locked"):
                    windows.execute({"type":"dispatch_guard","scope":self.scope,"expires":20000})
