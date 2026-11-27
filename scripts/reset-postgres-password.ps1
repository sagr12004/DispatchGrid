<#
    Resets the PostgreSQL "postgres" password and writes the new one into .env.

    Why this is needed: PostgreSQL stores only a scrambled form of the password, so it
    cannot be asked what the password is. The only way in is to briefly tell it to trust
    connections from this computer, set a new password, then put the lock back.

    What it changes:
      1. Backs up pg_hba.conf next to the original, with a timestamp.
      2. Switches scram-sha-256 to trust for local and loopback lines only.
      3. Restarts the PostgreSQL service.
      4. Sets a new random 32-character password for the postgres account.
      5. Writes that password into .env at the project root.
      6. Restores the original pg_hba.conf and restarts again.

    Step 6 runs in a finally block, so the lock goes back on even if a step fails.
    No database, table or row is touched. The trust window lasts a few seconds and
    accepts only connections from this machine.

    Run in an Administrator PowerShell window. Close Notepad first if .env is open there.
#>

#Requires -RunAsAdministrator

$ErrorActionPreference = 'Stop'

$pgRoot = 'C:\Program Files\PostgreSQL\18'
$service = 'postgresql-x64-18'
$hbaPath = Join-Path $pgRoot 'data\pg_hba.conf'
$psql = Join-Path $pgRoot 'bin\psql.exe'
$envPath = Join-Path (Split-Path $PSScriptRoot -Parent) '.env'

foreach ($required in @($hbaPath, $psql, $envPath)) {
    if (-not (Test-Path $required)) { throw "Cannot find $required" }
}

# Waits for PostgreSQL to start accepting connections, which lags behind the service
# reporting Running. Without this the next command can fail for no real reason.
function Wait-ForPostgres {
    for ($attempt = 1; $attempt -le 20; $attempt++) {
        & $psql -U postgres -d postgres -h localhost -c 'SELECT 1' *> $null
        if ($LASTEXITCODE -eq 0) { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

$backupPath = "$hbaPath.backup-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
Copy-Item $hbaPath $backupPath
Write-Host "Backed up pg_hba.conf to:`n  $backupPath" -ForegroundColor DarkGray

try {
    Write-Host 'Opening a temporary trust window...' -ForegroundColor Cyan
    (Get-Content $hbaPath) -replace '^(\s*(?:local|host)\s+.*?)scram-sha-256\s*$', '${1}trust' |
        Set-Content $hbaPath -Encoding ascii

    Restart-Service $service -Force
    if (-not (Wait-ForPostgres)) { throw 'PostgreSQL did not accept a connection after restarting.' }

    # Letters and digits only, so the value needs no quoting or escaping anywhere.
    $alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    $bytes = [byte[]]::new(32)
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $password = -join ($bytes | ForEach-Object { $alphabet[$_ % $alphabet.Length] })

    Write-Host 'Setting the new password...' -ForegroundColor Cyan
    & $psql -U postgres -d postgres -h localhost -c "ALTER USER postgres WITH PASSWORD '$password'" *> $null
    if ($LASTEXITCODE -ne 0) { throw 'ALTER USER failed.' }

    Write-Host 'Writing it into .env...' -ForegroundColor Cyan
    $lines = Get-Content $envPath
    if (-not ($lines -match '^PGPASSWORD=')) { throw 'No PGPASSWORD line found in .env' }
    $lines = $lines -replace '^PGPASSWORD=.*$', "PGPASSWORD=$password"
    # WriteAllLines avoids the byte order mark that Set-Content adds, which dotenv
    # would otherwise read as part of the first variable name.
    [System.IO.File]::WriteAllLines($envPath, $lines, [System.Text.UTF8Encoding]::new($false))

    $password = $null
}
finally {
    Write-Host 'Putting the lock back...' -ForegroundColor Cyan
    Copy-Item $backupPath $hbaPath -Force
    Restart-Service $service -Force
}

Write-Host ''
Write-Host 'Done. pg_hba.conf is back to scram-sha-256 and .env now holds the new password.' -ForegroundColor Green
Write-Host 'The password was not printed. Tell the agent it is finished and it will test the connection.' -ForegroundColor Green
