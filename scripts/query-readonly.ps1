param(
    [Parameter(Mandatory = $true)]
    [string]$Query
)

$ErrorActionPreference = "Stop"

$db = "fatigue_manager"
$readonlyUser = "fatigue_readonly"

if (Test-Path ".env") {
    Get-Content ".env" | ForEach-Object {
        if ($_ -match '^\s*POSTGRES_DB=(.*)$') { $db = $matches[1].Trim() }
        if ($_ -match '^\s*POSTGRES_READONLY_USER=(.*)$') { $readonlyUser = $matches[1].Trim() }
    }
}

docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U $readonlyUser -d $db -c $Query
exit $LASTEXITCODE
