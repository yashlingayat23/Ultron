param([int]$AgentProcessId, [int]$WakeEnabled = 0)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$icon = New-Object System.Windows.Forms.NotifyIcon
$icon.Icon = [System.Drawing.SystemIcons]::Application
$icon.Text = 'Ultron Desktop Agent'
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$status = $menu.Items.Add('Starting Ultron...')
$status.Enabled = $false
if (-not $WakeEnabled) { $status.Text = 'Background microphone off' }
$mic = $menu.Items.Add('Pause Hey Ultron')
$mic.Enabled = $WakeEnabled -eq 1
$mic.add_Click({
    if (Test-Path -LiteralPath (Join-Path $PSScriptRoot '.wake-paused')) {
        [Console]::WriteLine('unmute')
    } else {
        [Console]::WriteLine('mute')
    }
})
$live = $menu.Items.Add('Open Ultron Live (Ctrl+Alt+U)')
$live.add_Click({ [Console]::WriteLine('live') })
$arm = $menu.Items.Add('Open Live on wake (this run)')
$arm.Enabled = $WakeEnabled -eq 1
$arm.CheckOnClick = $true
$arm.add_Click({ if ($arm.Checked) { [Console]::WriteLine('arm') } else { [Console]::WriteLine('disarm') } })
$setup = $menu.Items.Add('Set up local workspace...')
$setup.add_Click({ [Console]::WriteLine('setup') })
$enable = $menu.Items.Add('Enable approved workday this run')
$enable.add_Click({ [Console]::WriteLine('enable') })
$disable = $menu.Items.Add('Disable workday')
$disable.add_Click({ [Console]::WriteLine('disable') })
$stop = $menu.Items.Add('Stop current task (Ctrl+Alt+X)')
$stop.add_Click({ [Console]::WriteLine('stop') })
# Opt-in registered shortcuts. No background keyboard polling.
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @"
using System;
using System.Windows.Forms;
using System.Runtime.InteropServices;
public sealed class UltronShortcuts : NativeWindow, IDisposable {
    [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h,int id,uint mods,uint key);
    [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h,int id);
    public UltronShortcuts() { CreateHandle(new CreateParams()); }
    public bool Enable() {
        if (RegisterHotKey(Handle,1,0x4003,85) && RegisterHotKey(Handle,2,0x4003,88)) return true;
        Disable();
        return false;
    }
    public void Disable() { UnregisterHotKey(Handle,1); UnregisterHotKey(Handle,2); }
    protected override void WndProc(ref Message m) {
        if (m.Msg == 0x312) Console.WriteLine(m.WParam.ToInt32()==1 ? "live" : "stop");
        base.WndProc(ref m);
    }
    public void Dispose() { Disable(); DestroyHandle(); }
}
"@
$keys = New-Object UltronShortcuts
$shortcuts = $menu.Items.Add('Enable Live and Stop shortcuts')
$shortcuts.CheckOnClick = $true
$shortcuts.add_Click({
    if ($shortcuts.Checked) { $shortcuts.Checked = $keys.Enable() }
    else { $keys.Disable() }
})
$copy = $menu.Items.Add('Copy one-time pairing code')
$copy.add_Click({
    $code = Get-Content -LiteralPath (Join-Path $PSScriptRoot '.agent-token') -Raw
    [System.Windows.Forms.Clipboard]::SetText($code.Trim())
})
$pause = $menu.Items.Add('Pause and revoke access')
$pause.add_Click({
    if ($pause.Text -eq 'Resume') {
        [Console]::WriteLine('resume')
        $pause.Text = 'Pause and revoke access'
        $copy.Enabled = $true
    } else {
        [Console]::WriteLine('pause')
        $pause.Text = 'Resume'
        $copy.Enabled = $false
    }
})
$revoke = $menu.Items.Add('Revoke all sessions')
$revoke.add_Click({ [Console]::WriteLine('revoke') })
$quit = $menu.Items.Add('Exit agent')
$quit.add_Click({ [Console]::WriteLine('quit'); [System.Windows.Forms.Application]::Exit() })
$icon.ContextMenuStrip = $menu
$icon.Visible = $true
[Console]::WriteLine('ready')
$labels = @{
    starting = 'Loading local speech'
    listening = 'Listening for Hey Ultron'
    interrupting = 'Workday mic on - speak to stop'
    awake = 'Listening for your command'
    opening = 'Opening Core'
    locked = 'Paused while Windows is locked'
    core = 'Core controls the microphone'
    paused = 'Background microphone paused'
    unavailable = 'Check microphone or Whisper setup'
    offline = 'Background wake off'
}
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 1000
$timer.add_Tick({
    $state = Get-Content -LiteralPath (Join-Path $PSScriptRoot '.wake-status') -Raw -ErrorAction SilentlyContinue
    if (($WakeEnabled -or $state -eq "interrupting" -or $state -eq "core") -and $labels[$state]) {
        $status.Text = $labels[$state]
        $icon.Text = 'Ultron - ' + $status.Text
        $icon.Icon = if ($state -eq 'listening' -or $state -eq 'awake') { [System.Drawing.SystemIcons]::Information } else { [System.Drawing.SystemIcons]::Application }
    }
    if (-not $WakeEnabled -and $state -ne "interrupting" -and $state -ne "core") { $status.Text = "Background microphone off"; $icon.Text = "Ultron Desktop Agent" }
    $mic.Text = if (Test-Path -LiteralPath (Join-Path $PSScriptRoot '.wake-paused')) { 'Resume Hey Ultron' } else { 'Pause Hey Ultron' }
    if (-not (Get-Process -Id $AgentProcessId -ErrorAction SilentlyContinue)) {
        [System.Windows.Forms.Application]::Exit()
    }
})
$timer.Start()
try { [System.Windows.Forms.Application]::Run() }
finally { $keys.Dispose(); $timer.Dispose(); $icon.Visible = $false; $icon.Dispose(); $menu.Dispose() }
