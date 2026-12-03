<#
FundedGym installer for Windows (Docker Desktop). Same questions and flags as install.sh.

  irm https://raw.githubusercontent.com/knowtific/fundedgym/main/install.ps1 | iex

Unattended (scripts and AI agents): download it, then
  powershell -ExecutionPolicy Bypass -File install.ps1 -Yes -Json [-Dir C:\fundedgym] [-Port 8787]
    [-LocalOnly] [-Password <pass>] [-DatabentoKey db-...] [-Version latest] [-NoStart] [-NoPull]

Run it again in the same folder to upgrade: settings and data are kept.
#>
param(
  [string]$Dir = $(if ($env:FUNDEDGYM_DIR) { $env:FUNDEDGYM_DIR } else { Join-Path $HOME 'fundedgym' }),
  [string]$Port = '',
  [switch]$LocalOnly,
  [switch]$Network,
  [string]$Password = '',
  [string]$PasswordFile = '',
  [string]$DatabentoKey = '',
  [string]$DatabentoKeyFile = '',
  [string]$Version = '',
  [switch]$NoStart,
  [switch]$NoPull,
  [switch]$Yes,
  [switch]$Json
)
$ErrorActionPreference = 'Stop'
$Raw = if ($env:FUNDEDGYM_RAW) { $env:FUNDEDGYM_RAW } else { 'https://raw.githubusercontent.com/knowtific/fundedgym/main' }
if ($Json) { $Yes = $true }
# Piped into iex there is still a console to ask on; with -Yes or no console, defaults are used.
if (-not [Environment]::UserInteractive) { $Yes = $true }

function Say([string]$m) { if ($Json) { [Console]::Error.WriteLine($m) } else { Write-Host $m } }
function Fail([string]$m) {
  [Console]::Error.WriteLine("fundedgym install: $m")
  if ($Json) { @{ ok = $false; error = $m } | ConvertTo-Json -Compress | Write-Output }
  exit 1
}
function Ask([string]$q, [string]$def) {
  if ($Yes) { return $def }
  $r = Read-Host "$q [$def]"
  if ([string]::IsNullOrWhiteSpace($r)) { return $def } else { return $r.Trim() }
}
function AskSecret([string]$q) {
  if ($Yes) { return '' }
  $s = Read-Host $q -AsSecureString
  return [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
}

if ($PasswordFile) { $Password = (Get-Content -LiteralPath $PasswordFile -TotalCount 1).Trim() }
if ($DatabentoKeyFile) { $DatabentoKey = (Get-Content -LiteralPath $DatabentoKeyFile -TotalCount 1).Trim() }

# ---- requirements ---------------------------------------------------------------------------
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Fail 'Docker is not installed. Install Docker Desktop (https://docs.docker.com/desktop/) and run this again.' }
docker info *> $null
if ($LASTEXITCODE -ne 0) { Fail 'Docker is installed but not running. Start Docker Desktop and run this again.' }
docker compose version *> $null
if ($LASTEXITCODE -ne 0) { Fail 'Docker Compose v2 is missing. Update Docker Desktop and run this again.' }

Say ''
Say 'FundedGym installer'
Say '  Bar replay for futures, with prop-firm accounts. Docs: https://knowtific.github.io/fundedgym/docs/'
Say ''

$Dir = Ask 'Install folder' $Dir
New-Item -ItemType Directory -Force -Path (Join-Path $Dir 'data'), (Join-Path $Dir 'import') | Out-Null
Set-Location $Dir
$EnvFile = Join-Path $Dir '.env'
$Upgrade = Test-Path $EnvFile
$Settings = [ordered]@{}
if ($Upgrade) {
  foreach ($line in Get-Content $EnvFile) {
    if ($line -match '^([A-Z_]+)=(.*)$') { $Settings[$Matches[1]] = $Matches[2] -replace "^'(.*)'$", '$1' }
  }
  Say "Found an existing install in ${Dir}: upgrading it, settings kept."
}

# ---- questions ------------------------------------------------------------------------------
if (-not $Port) { $Port = if ($Settings['FUNDEDGYM_PORT']) { $Settings['FUNDEDGYM_PORT'] } else { '8787' } ; $Port = Ask 'Port' $Port }
if ($Port -notmatch '^\d+$') { Fail 'the port must be a number' }

$Access = if ($LocalOnly) { 'local' } elseif ($Network) { 'network' } elseif ($Settings['FUNDEDGYM_LOCAL_ONLY'] -eq '1') { 'local' } elseif ($Upgrade) { 'network' } else { '' }
if (-not $Access) { $Access = Ask "Who can open it: 'local' (this computer only) or 'network' (other devices too, with a password)" 'network' }
if ($Access -notin @('local', 'network')) { Fail 'answer local or network' }

# A fresh install needs a free port (on an upgrade it is FundedGym itself that holds it).
if (-not $Upgrade) {
  $probe = New-Object Net.Sockets.TcpClient
  try { $probe.Connect('127.0.0.1', [int]$Port); $inUse = $true } catch { $inUse = $false } finally { $probe.Dispose() }
  if ($inUse) { Fail "port $Port is already in use on this machine: choose another with -Port" }
}

$Generated = $false
if (-not $Password -and $Settings['APP_PASSWORD'] -and $Settings['APP_PASSWORD'] -ne 'change-me') { $Password = $Settings['APP_PASSWORD'] }
if (-not $Password) { $Password = AskSecret 'App password (leave empty to generate one)' }
if (-not $Password) {
  $chars = [char[]]'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
  $bytes = New-Object byte[] 20
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $Password = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
  $Generated = $true
}
if ($Password -notmatch '^[A-Za-z0-9._@+=-]{8,}$') { Fail 'the password needs 8+ characters: letters, digits and - _ . @ + =' }

if (-not $DatabentoKey -and $Settings['DATABENTO_API_KEY']) { $DatabentoKey = $Settings['DATABENTO_API_KEY'] }
if (-not $DatabentoKey -and -not $Yes) {
  Say ''
  Say 'Real prices: FundedGym ships only made-up DEMO prices, because exchange data licences forbid'
  Say 'sharing real ones. With your own Databento key you buy bars once (no subscription) and keep them.'
  $DatabentoKey = AskSecret 'Databento API key (db-..., optional, Enter to skip)'
}
# Same shape the server accepts. Anything else (a quote, a newline) would corrupt .env.
if ($DatabentoKey -and $DatabentoKey -cnotmatch '^db-[A-Za-z0-9]{20,64}\z') { Fail 'that does not look like a Databento key (db- followed by 20-64 letters and digits)' }
if (-not $Version) { $Version = if ($Settings['FUNDEDGYM_TAG']) { $Settings['FUNDEDGYM_TAG'] } else { 'latest' } }

# ---- files ----------------------------------------------------------------------------------
Say ''
Say 'Downloading docker-compose.yml...'
try {
  if ($Raw -like 'file://*') { Copy-Item ([Uri]"$Raw/docker-compose.yml").LocalPath (Join-Path $Dir 'docker-compose.yml') -Force }
  else { Invoke-WebRequest -UseBasicParsing "$Raw/docker-compose.yml" -OutFile (Join-Path $Dir 'docker-compose.yml') }
} catch { Fail "could not download $Raw/docker-compose.yml" }

$Settings['APP_PASSWORD'] = $Password
$Settings['FUNDEDGYM_PORT'] = $Port
$Settings['FUNDEDGYM_TAG'] = $Version
$Settings['FUNDEDGYM_BIND'] = if ($Access -eq 'local') { '127.0.0.1' } else { '0.0.0.0' }
$Settings['FUNDEDGYM_LOCAL_ONLY'] = if ($Access -eq 'local') { '1' } else { '0' }
if ($DatabentoKey) { $Settings['DATABENTO_API_KEY'] = $DatabentoKey }
$text = ($Settings.GetEnumerator() | ForEach-Object { "$($_.Key)='$($_.Value)'" }) -join "`n"
[IO.File]::WriteAllText($EnvFile, "$text`n", (New-Object Text.UTF8Encoding $false))
# Only this user may read the secrets.
icacls $EnvFile /inheritance:r /grant:r "$($env:USERNAME):(R,W)" *> $null

$Url = "http://localhost:$Port"
if (-not $NoStart) {
  if (-not $NoPull) {
    $img = if ($Settings['FUNDEDGYM_IMAGE']) { $Settings['FUNDEDGYM_IMAGE'] } else { 'ghcr.io/knowtific/fundedgym' }
    Say "Pulling the image (${img}:$Version)..."
    docker compose pull --quiet
    if ($LASTEXITCODE -ne 0) { Fail 'could not pull the image' }
  }
  Say 'Starting...'
  docker compose up -d --remove-orphans *> $null
  if ($LASTEXITCODE -ne 0) { Fail "could not start (see: cd $Dir; docker compose logs)" }
  $ok = $false
  foreach ($i in 1..60) {
    try { Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:$Port/api/health" -TimeoutSec 2 | Out-Null; $ok = $true; break } catch { Start-Sleep -Seconds 1 }
  }
  if (-not $ok) { Fail "FundedGym did not answer on port $Port within 60 s. See: cd $Dir; docker compose logs" }
}

# ---- after a reboot -------------------------------------------------------------------------
# The container restarts by itself whenever Docker starts ("restart: unless-stopped"), and the
# sessions are saved, so after a reboot it is all back once Docker Desktop is running. Check that
# Docker Desktop starts when the user signs in.
$Boot = 'unknown'
$BootFix = ''
foreach ($f in @("$env:APPDATA\Docker\settings-store.json", "$env:APPDATA\Docker\settings.json")) {
  if (-not (Test-Path $f)) { continue }
  $t = Get-Content -LiteralPath $f -Raw
  if ($t -match '(?i)"autostart"\s*:\s*true') { $Boot = 'yes' }
  elseif ($t -match '(?i)"autostart"\s*:\s*false') { $Boot = 'no'; $BootFix = 'Docker Desktop > Settings > General > Start Docker Desktop when you sign in' }
  break
}

if ($Json) {
  [ordered]@{
    ok = $true; started = (-not $NoStart); upgraded = $Upgrade; url = $Url; dir = $Dir; env_file = $EnvFile
    password_generated = $Generated; access = $Access; version = $Version; databento_key = [bool]$DatabentoKey
    starts_on_boot = $Boot; boot_fix = $BootFix
  } | ConvertTo-Json -Compress | Write-Output
  exit 0
}
Say ''
if ($NoStart) { Say "FundedGym is set up (not started: run 'docker compose up -d' in $Dir)." } else { Say 'FundedGym is running.' }
Say "  Open:      $Url"
Say '  Sign in:   any user name, and the password below'
if ($Generated) { Say "  Password:  $Password   (generated; also saved in $EnvFile)" } else { Say "  Password:  the one you chose (saved in $EnvFile)" }
Say "  Data:      $Dir\data   (back this folder up)"
switch ($Boot) {
  'yes' { Say '  Restarts:  by itself when this computer restarts; your sessions are saved.' }
  'no' { Say "  Restarts:  NOT after a reboot, because Docker Desktop does not start with Windows. Fix: $BootFix" }
  default { Say '  Restarts:  by itself whenever Docker Desktop runs. Make sure it starts when you sign in.' }
}
Say ''
Say '  DEMO prices are made up. For real ones: Data -> Databento in the app (your own key).'
Say '  Upgrade later: run this installer again.'
