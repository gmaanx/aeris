param(
    [Parameter(Mandatory = $true)][ValidateSet('start','stop','status')][string]$Action,
    [Parameter(Mandatory = $true)][string]$Root,
    [Parameter(Mandatory = $true)][int]$Port
)

$ErrorActionPreference = 'Stop'
$rootPath = [IO.Path]::GetFullPath($Root)
$pidFile = Join-Path $rootPath '.aeris.pid'
$logDir = Join-Path $rootPath 'logs'
$stdoutLog = Join-Path $logDir 'aeris-console.log'
$stderrLog = Join-Path $logDir 'aeris-console.err.log'

function Get-ListenerPid {
    $connection = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($null -eq $connection) { return $null }
    return [int]$connection.OwningProcess
}

function Get-ProcessInfo([int]$ProcessId) {
    try { return Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction Stop } catch { return $null }
}

function Test-AerisProcess($ProcessInfo) {
    if ($null -eq $ProcessInfo -or [string]::IsNullOrWhiteSpace($ProcessInfo.CommandLine)) { return $false }
    $command = $ProcessInfo.CommandLine
    return $command -match '(?i)dist[\\/]src[\\/]index\.js' -and $command -match [regex]::Escape($rootPath)
}

$listenerPid = Get-ListenerPid
$trackedPid = $null
if (Test-Path -LiteralPath $pidFile) {
    try { $trackedPid = [int](Get-Content -LiteralPath $pidFile -Raw).Trim() } catch { $trackedPid = $null }
}

if ($Action -eq 'status') {
    $candidate = if ($listenerPid) { $listenerPid } elseif ($trackedPid) { $trackedPid } else { $null }
    if ($candidate) {
        $info = Get-ProcessInfo $candidate
        if (Test-AerisProcess $info) { Write-Output "RUNNING $candidate"; exit 0 }
        if ($listenerPid) { Write-Output "COLLISION $candidate"; exit 2 }
    }
    Write-Output 'STOPPED'
    exit 0
}

if ($Action -eq 'start') {
    if ($listenerPid) {
        $info = Get-ProcessInfo $listenerPid
        if (Test-AerisProcess $info) { Write-Output "ALREADY_RUNNING $listenerPid"; exit 0 }
        Write-Error "Port $Port is already in use by PID $listenerPid; refusing to start Aeris."
        exit 2
    }
    New-Item -ItemType Directory -Force -Path $logDir | Out-Null
    $entrypoint = Join-Path $rootPath 'dist/src/index.js'
    $process = Start-Process -FilePath 'node.exe' -ArgumentList @($entrypoint) -WorkingDirectory $rootPath -WindowStyle Minimized -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog -PassThru
    Set-Content -LiteralPath $pidFile -Value $process.Id -NoNewline
    Write-Output "STARTED $($process.Id)"
    exit 0
}

if ($Action -eq 'stop') {
    $candidate = if ($trackedPid) { $trackedPid } elseif ($listenerPid) { $listenerPid } else { $null }
    if (-not $candidate) { Write-Output 'NOT_RUNNING'; exit 0 }
    $info = Get-ProcessInfo $candidate
    if (-not (Test-AerisProcess $info)) {
        if ($listenerPid) { Write-Error "Port $Port is owned by PID $listenerPid, not an Aeris process; refusing to stop it."; exit 1 }
        Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
        Write-Output 'NOT_RUNNING'
        exit 0
    }
    Stop-Process -Id $candidate -ErrorAction Stop
    $deadline = (Get-Date).AddSeconds(10)
    while ((Get-Date) -lt $deadline -and (Get-Process -Id $candidate -ErrorAction SilentlyContinue)) { Start-Sleep -Milliseconds 250 }
    if (Get-Process -Id $candidate -ErrorAction SilentlyContinue) { Stop-Process -Id $candidate -Force -ErrorAction Stop }
    Remove-Item -LiteralPath $pidFile -Force -ErrorAction SilentlyContinue
    Write-Output "STOPPED $candidate"
}
