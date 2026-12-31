param(
    [string]$OutputDir = "backups",
    [string]$ComposeProject = ""
)

$ErrorActionPreference = "Stop"

function Get-EnvConfig {
    $config = @{
        POSTGRES_DB   = "fatigue_manager"
        POSTGRES_USER = "fatigue_app"
    }
    if (Test-Path ".env") {
        Get-Content ".env" | ForEach-Object {
            if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') {
                $key = $matches[1]
                $val = $matches[2].Trim()
                if ($config.ContainsKey($key)) {
                    $config[$key] = $val
                }
            }
        }
    }
    return $config
}

$cfg = Get-EnvConfig
$composeArgs = @("compose")
if ($ComposeProject) {
    $composeArgs += @("-p", $ComposeProject)
}

$nzTz = [System.TimeZoneInfo]::FindSystemTimeZoneById("New Zealand Standard Time")
$nzNow = [System.TimeZoneInfo]::ConvertTimeFromUtc([DateTime]::UtcNow, $nzTz)
$timestamp = $nzNow.ToString("yyyyMMdd-HHmmss")

$fileName = "fatigue_manager_$timestamp.dump"
$containerTmp = "/tmp/$fileName"
$hostPath = Join-Path $OutputDir $fileName

if (-not (Test-Path $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir | Out-Null
}

Write-Host "Creating PostgreSQL custom-format backup inside container: $fileName"

try {
    & docker @composeArgs exec -T postgres pg_dump -U $cfg.POSTGRES_USER -d $cfg.POSTGRES_DB -Fc -f $containerTmp
    if ($LASTEXITCODE -ne 0) {
        throw "pg_dump failed with exit code $LASTEXITCODE"
    }

    & docker @composeArgs cp "postgres:$containerTmp" "$hostPath"
    if ($LASTEXITCODE -ne 0) {
        throw "docker compose cp failed with exit code $LASTEXITCODE"
    }
}
finally {
    & docker @composeArgs exec -T postgres rm -f $containerTmp | Out-Null
}

$item = Get-Item $hostPath -ErrorAction Stop
if ($item.Length -le 0) {
    throw "Backup file is empty: $hostPath"
}

Write-Host "Backup complete: $hostPath ($($item.Length) bytes)"
