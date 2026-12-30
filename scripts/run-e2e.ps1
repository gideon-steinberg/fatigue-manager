param(
    [string]$Spec = "",
    [switch]$NoBuild
)

$ErrorActionPreference = "Stop"

$exitCode = 1

try {
    $upArgs = @("-p", "fatigue-e2e", "-f", "docker-compose.test.yml", "up", "-d", "--wait")
    if (-not $NoBuild) {
        $upArgs += "--build"
    }
    $upArgs += "web"

    Write-Host "Starting isolated fatigue-e2e stack (web + api + ephemeral postgres)..."
    & docker compose @upArgs
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to start fatigue-e2e stack"
    }

    if (-not $NoBuild) {
        Write-Host "Building Playwright E2E runner image..."
        docker compose -p fatigue-e2e -f docker-compose.test.yml build playwright
        if ($LASTEXITCODE -ne 0) {
            throw "Failed to build playwright image"
        }
    }

    $pwArgs = @("-p", "fatigue-e2e", "-f", "docker-compose.test.yml", "run", "--rm", "playwright", "npx", "playwright", "test")
    if ($Spec -and $Spec.Trim().Length -gt 0) {
        $pwArgs += $Spec.Trim()
    }

    Write-Host "Running containerized Playwright E2E suite..."
    & docker compose @pwArgs
    $exitCode = $LASTEXITCODE

    if ($exitCode -ne 0) {
        Write-Host "Playwright failed (exit code $exitCode). Capturing api/postgres logs:"
        docker compose -p fatigue-e2e -f docker-compose.test.yml logs --tail 100 api postgres
    }
}
finally {
    Write-Host "Tearing down isolated fatigue-e2e stack..."
    docker compose -p fatigue-e2e -f docker-compose.test.yml down -v
}

exit $exitCode
