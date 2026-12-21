# PerformClick targets these menu items only. No system hotkeys or tray settings.
Add-Type -AssemblyName System.Windows.Forms
$driver = New-Object System.Windows.Forms.Timer
$driver.Interval = 250
$driver.add_Tick({
    $driver.Stop()
    $live.PerformClick()
    $quit.PerformClick()
})
$driver.Start()
. (Join-Path $PSScriptRoot 'tray.ps1') -AgentProcessId $PID
