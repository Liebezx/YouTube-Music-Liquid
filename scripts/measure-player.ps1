# One sample, one row per PID even when several WebView2 tasks share a renderer.
[CmdletBinding()]
param([int]$PlayerId, [ValidateRange(1,120)][int]$Seconds = 3)
$ErrorActionPreference = "Stop"
if (!$PlayerId) {
    $players = @(Get-Process -Name 'yt-music-liquid*','yt-music-tauri' -ErrorAction SilentlyContinue)
    if ($players.Count -ne 1) { throw "Start one player or pass -PlayerId." }
    $PlayerId = $players[0].Id
}
$player = Get-Process -Id $PlayerId
$nodes = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'")
$ids = @($PlayerId)
for ($i = 0; $i -lt $ids.Count; $i++) {
    $ids += @($nodes | Where-Object { $_.ParentProcessId -eq $ids[$i] -and $_.ProcessId -notin $ids -and $_.CreationDate -ge $player.StartTime } | Select-Object -ExpandProperty ProcessId)
}
$units = @(Get-CimInstance Win32_PerfRawData_WorkUnitCounterProvider_WorkUnit -Filter "AppOwnerProcessID=$PlayerId")
$start = @{}
Get-Process -Id $ids -ErrorAction SilentlyContinue | ForEach-Object { $start[$_.Id] = $_.CPU }
$sampleStart = Get-Date
$clock = [Diagnostics.Stopwatch]::StartNew()
Start-Sleep -Seconds $Seconds
$end = @(Get-Process -Id $ids -ErrorAction SilentlyContinue | Where-Object { $start.ContainsKey($_.Id) -and $_.StartTime -le $sampleStart })
if ($PlayerId -notin $end.Id) { throw "Player closed during the sample." }
$clock.Stop()
$mem = Get-CimInstance Win32_PerfRawData_PerfProc_Process -Filter (($ids | ForEach-Object {"IDProcess=$_"}) -join " OR ")
$rows = foreach ($p in $end) {
    $procId = $p.Id
    $ram = $mem | Where-Object IDProcess -eq $procId
    if (!$ram -and !$p.HasExited) { throw "Missing memory data for PID $procId." }
    if (!$ram) { continue }
    $kind = if ($procId -eq $PlayerId) { "player" } else {
        $child = $nodes | Where-Object ProcessId -eq $procId
        if ($child.CommandLine -match '--type=([^ ]+)') { $Matches[1] } else { "browser" }
    }
    [pscustomobject]@{
        PID = $procId
        Role = $kind
        CPU_pct = [Math]::Round(100 * ($p.CPU - $start[$procId]) / $clock.Elapsed.TotalSeconds / [Environment]::ProcessorCount, 3)
        PrivateWS_MiB = [Math]::Round($ram.WorkingSetPrivate / 1MB, 2)
        Owner = ($units | Where-Object HostProcessID -eq $procId | Select-Object -First 1 -ExpandProperty AppOwnerProcessID)
    }
}
$rows | Sort-Object PID | Format-Table -AutoSize
"Total ({0} processes)  CPU {1:N2}%  Private working set {2:N1} MiB" -f $rows.Count, ($rows | Measure-Object CPU_pct -Sum).Sum, ($rows | Measure-Object PrivateWS_MiB -Sum).Sum
if ($rows | Where-Object Owner -ne $PlayerId) { throw "Incomplete Work Unit coverage for player $PlayerId" }
