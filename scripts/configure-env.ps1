$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $root '.env'
$templatePath = Join-Path $root '.env.example'

if (-not (Test-Path -LiteralPath $envPath)) {
    if (-not (Test-Path -LiteralPath $templatePath)) { throw 'Missing .env.example.' }
    Copy-Item -LiteralPath $templatePath -Destination $envPath
    Write-Host 'Created .env from template.'
}

$lines = [System.Collections.Generic.List[string]](Get-Content -LiteralPath $envPath)
function Get-Setting([string]$name) {
    $line = $lines | Where-Object { $_ -match "^\s*$([regex]::Escape($name))\s*=" } | Select-Object -First 1
    if ($null -eq $line) { return '' }
    return (($line -split '=', 2)[1]).Trim().Trim('"').Trim("'")
}
function Set-Setting([string]$name, [string]$value) {
    $escaped = [regex]::Escape($name)
    for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($lines[$i] -match "^\s*$escaped\s*=") { $lines[$i] = "$name=$value"; return }
    }
    $lines.Add("$name=$value")
}

function Quote-EnvValue([string]$value) {
    return '"' + $value.Replace('"', '\"') + '"'
}

$adminPassword = Get-Setting 'AERIS_ADMIN_PASSWORD'
while ([string]::IsNullOrWhiteSpace($adminPassword)) {
    $secure = Read-Host 'Enter dashboard admin password (must not be empty)' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { $adminPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
    if ([string]::IsNullOrWhiteSpace($adminPassword)) { Write-Warning 'Password cannot be empty. Please try again.' }
}
if ($adminPassword.Length -lt 8 -or $adminPassword -match '^(?i:password|admin|aeris|123456|qwerty)$') { Write-Warning 'This password is weak; use a longer unique password when possible.' }
Set-Setting 'AERIS_ADMIN_PASSWORD' (Quote-EnvValue $adminPassword)

$sessionKey = Get-Setting 'AERIS_SESSION_KEY'
if ([string]::IsNullOrWhiteSpace($sessionKey)) {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
    Set-Setting 'AERIS_SESSION_KEY' ([Convert]::ToBase64String($bytes))
    Write-Host 'Generated a cryptographically secure AERIS_SESSION_KEY.'
}

[IO.File]::WriteAllLines($envPath, $lines, [Text.UTF8Encoding]::new($false))
Write-Host 'Environment configuration is ready.'
