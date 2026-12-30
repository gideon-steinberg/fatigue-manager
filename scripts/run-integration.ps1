$ErrorActionPreference = "Stop"

$exitCode = 1

try {
    Write-Host "Starting isolated ephemeral PostgreSQL (fatigue-e2e on 127.0.0.1:5433)..."
    docker compose -p fatigue-e2e -f docker-compose.test.yml up -d --wait postgres
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to start fatigue-e2e postgres container"
    }

    $env:DATABASE_URL = "postgresql://fatigue_app:test_password@127.0.0.1:5433/fatigue_manager_test"
    $env:POSTGRES_READONLY_USER = "fatigue_readonly"
    $env:POSTGRES_READONLY_PASSWORD = "test_readonly_password"

    Write-Host "Running API & DB integration tests against fatigue_manager_test..."
    pnpm.cmd --filter @fatigue/api test:integration
    $exitCode = $LASTEXITCODE
}
finally {
    Write-Host "Tearing down isolated fatigue-e2e stack..."
    docker compose -p fatigue-e2e -f docker-compose.test.yml down -v
}

exit $exitCode
