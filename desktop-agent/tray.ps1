param([int]$AgentProcessId)
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$icon = New-Object System.Windows.Forms.NotifyIcon
$icon.Icon = [System.Drawing.SystemIcons]::Application
$icon.Text = 'Ultron Desktop Agent'
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$status = $menu.Items.Add('Starting Ultron...')
$status.Enabled = $false
$mic = $menu.Items.Add('Pause Hey Ultron')
$mic.add_Click({
    if (Test-Path -LiteralPath (Join-Path $PSScriptRoot '.wake-paused')) {
        [Console]::WriteLine('unmute')
    } else {
        [Console]::WriteLine('mute')
    }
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
    if ($state -and $labels[$state]) {
        $status.Text = $labels[$state]
        $icon.Text = 'Ultron - ' + $status.Text
        $icon.Icon = if ($state -eq 'listening' -or $state -eq 'awake') { [System.Drawing.SystemIcons]::Information } else { [System.Drawing.SystemIcons]::Application }
    }
    $mic.Text = if (Test-Path -LiteralPath (Join-Path $PSScriptRoot '.wake-paused')) { 'Resume Hey Ultron' } else { 'Pause Hey Ultron' }
    if (-not (Get-Process -Id $AgentProcessId -ErrorAction SilentlyContinue)) {
        [System.Windows.Forms.Application]::Exit()
    }
})
$timer.Start()
try { [System.Windows.Forms.Application]::Run() }
finally { $timer.Dispose(); $icon.Visible = $false; $icon.Dispose(); $menu.Dispose() }
