import tempfile
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
import windows
import workspace
import live_tools

class GrantTests(TestCase):
    def test_path_and_title(self):
        with patch.object(workspace.win32gui,"EnumWindows",side_effect=lambda fn,_:fn(1,None)), \
             patch.object(workspace.win32gui,"IsWindowVisible",return_value=True), \
             patch.object(workspace.win32gui,"GetWindowText",return_value="a.py - project - Visual Studio Code"), \
             patch.object(live_tools,"process_path",return_value=r"c:\fixture\code.exe"):
            self.assertTrue(workspace.visible(r"C:\Fixture\Code.exe","project"))
            self.assertFalse(workspace.visible(r"C:\Other\Code.exe","project"))
            self.assertFalse(workspace.visible(r"C:\Fixture\Code.exe","proj"))

    def test_workday_dispatch(self):
        with tempfile.TemporaryDirectory() as root,patch.object(workspace,"guard"), \
             patch.object(workspace,"profile") as profile, patch.object(workspace,"visible") as visible, \
             patch.object(workspace,"explorer_open",return_value=True),patch.object(workspace.time,"sleep"), \
             patch.object(workspace.subprocess,"Popen") as launch:
            grant=dict(work=root,project=root,executables={"editor":["local-editor"],"browser":["local-browser"],"explorer":["shell"]})
            profile.return_value=grant
            visible.side_effect=[False,True,False,True,True,True]
            workspace.workday()
            self.assertEqual([args.args[0] for args in launch.call_args_list],[["local-editor",root],["local-browser","about:blank"]])
            launch.reset_mock()
            visible.side_effect=None
            visible.return_value=False
            profile.side_effect=[grant,grant,{}]
            with self.assertRaises(ValueError):
                workspace.workday()
            launch.assert_not_called()

    def test_identical_replacement(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(windows,"confirm"),patch.object(windows,"guard"):
            root=Path(tmp)
            with patch.object(windows,"HERE",root):
                (root/"test.txt").write_text("same")
                windows.organize(root)
                moved=root/"Documents/test.txt"
                moved.rename(root/"kept")
                moved.write_text("same")
                self.assertIn("Moved 0",windows.organize(root,True))
                self.assertTrue(moved.exists())
                self.assertFalse((root/"test.txt").exists())

    def test_project_grant_changed_before_execution(self):
        with tempfile.TemporaryDirectory() as tmp,patch.object(windows,"guard"),patch.object(windows,"confirm"), \
             patch.object(workspace,"profile") as profile,patch.object(windows.subprocess,"Popen") as launch:
            root=Path(tmp).resolve()
            npm=root/"node_modules/npm/bin/npm-cli.js"
            npm.parent.mkdir(parents=True)
            npm.touch()
            (root/"package.json").write_text('{"scripts":{"dev":"fixture"}}')
            grant={"project":str(root),"executables":{"editor":["editor-fixture"]}}
            profile.side_effect=[grant,{**grant,"project":"changed"}]
            with patch.object(windows.sys,"argv",["fixture",str(root/"node.exe")]),self.assertRaisesRegex(ValueError,"changed"):
                windows.project(True,str(root))
            launch.assert_not_called()
