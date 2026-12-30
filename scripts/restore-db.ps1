param(
    [Parameter(Mandatory = $true)]
    [string]$BackupFile
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $BackupFile)) {
    throw "Backup file not found: $BackupFile"
}

function Get-EnvConfig {
    $config = @{
        POSTGRES_DB            = "fatigue_manager"
        POSTGRES_USER          = "fatigue_app"
        POSTGRES_READONLY_USER = "fatigue_readonly"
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
$containerTmp = "/tmp/fatigue_restore.dump"
$resolvedBackup = (Resolve-Path $BackupFile).Path

Write-Host "Stopping API container prior to restore..."
docker compose stop api
if ($LASTEXITCODE -ne 0) {
    throw "Failed to stop api container"
}

try {
    Write-Host "Copying backup into postgres container..."
    docker compose cp "$resolvedBackup" "postgres:$containerTmp"
    if ($LASTEXITCODE -ne 0) {
        throw "docker compose cp failed with exit code $LASTEXITCODE"
    }

    Write-Host "Running pg_restore --clean --if-exists --no-owner..."
    docker compose exec -T postgres pg_restore --clean --if-exists --no-owner -U $cfg.POSTGRES_USER -d $cfg.POSTGRES_DB $containerTmp
    if ($LASTEXITCODE -ne 0) {
        throw "pg_restore failed with exit code $LASTEXITCODE"
    }

    Write-Host "Reapplying fatigue_readonly SELECT grants..."
    $grantSql = "GRANT USAGE ON SCHEMA public TO $($cfg.POSTGRES_READONLY_USER); GRANT SELECT ON ALL TABLES IN SCHEMA public TO $($cfg.POSTGRES_READONLY_USER); GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO $($cfg.POSTGRES_READONLY_USER);"
    docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U $cfg.POSTGRES_USER -d $cfg.POSTGRES_DB -c $grantSql
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to reapply readonly grants"
    }

    Write-Host "Verifying fatigue_readonly access and row counts..."
    $verifySql = @"
SELECT 'user_settings' AS table_name, count(*) AS rows FROM user_settings
UNION ALL SELECT 'fatigue_entries', count(*) FROM fatigue_entries
UNION ALL SELECT 'activity_templates', count(*) FROM activity_templates
UNION ALL SELECT 'activity_logs', count(*) FROM activity_logs
UNION ALL SELECT 'daily_factor_templates', count(*) FROM daily_factor_templates
UNION ALL SELECT 'daily_context_entries', count(*) FROM daily_context_entries;
"@
    docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U $cfg.POSTGRES_READONLY_USER -d $cfg.POSTGRES_DB -c $verifySql
    if ($LASTEXITCODE -ne 0) {
        throw "Readonly verification query failed"
    }
}
finally {
    docker compose exec -T postgres rm -f $containerTmp | Out-Null
    Write-Host "Starting API container..."
    docker compose start api | Out-Null
}

Write-Host "Database restore complete."
