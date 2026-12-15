param([int]$AgentProcessId)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$icon = New-Object System.Windows.Forms.NotifyIcon
$icon.Icon = [System.Drawing.SystemIcons]::Application
$icon.Text = 'Ultron Desktop Agent'
$menu = New-Object System.Windows.Forms.ContextMenuStrip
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
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 2000
$timer.add_Tick({
    if (-not (Get-Process -Id $AgentProcessId -ErrorAction SilentlyContinue)) {
        [System.Windows.Forms.Application]::Exit()
    }
})
$timer.Start()
try { [System.Windows.Forms.Application]::Run() }
finally { $timer.Dispose(); $icon.Visible = $false; $icon.Dispose(); $menu.Dispose() }
