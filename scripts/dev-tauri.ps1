param(
  [switch]$NoInstall,
  [switch]$NoAdmin
)

$ErrorActionPreference = 'Stop'

function Test-IsAdmin {
  try {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  } catch {
    return $false
  }
}

if (-not $NoAdmin -and -not (Test-IsAdmin)) {
  Write-Host "Relance du script en mode administrateur..." -ForegroundColor Yellow
  $argList = @(
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', "`"$PSCommandPath`""
  )
  if ($NoInstall) { $argList += '-NoInstall' }
  $argList += '-NoAdmin'
  Start-Process -FilePath 'powershell.exe' -Verb RunAs -ArgumentList $argList | Out-Null
  exit 0
}

if (-not (Get-Command bun -ErrorAction SilentlyContinue)) {
  Write-Error "bun introuvable dans le PATH. Installe Bun ou ajoute-le au PATH."
}

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
  $cargoBin = Join-Path $env:USERPROFILE ".cargo\\bin"
  if (Test-Path $cargoBin) {
    $env:PATH = "$cargoBin;" + $env:PATH
  }
}

if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
  Write-Error "cargo introuvable. Installe Rust (rustup) ou ajoute cargo au PATH."
}

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$cargoTargetDir = Join-Path $repoRoot "src-tauri\\target"
$env:CARGO_TARGET_DIR = $cargoTargetDir

if (-not $NoInstall) {
  bun install
}

if (Get-Command docker -ErrorAction SilentlyContinue) {
  try {
    docker info | Out-Null
  } catch {
    Write-Warning "Docker semble installé mais indisponible. Si tu utilises WSL2, démarre Docker dans Ubuntu puis réessaie (commande: docker info)."
  }
} else {
  Write-Warning "Docker n'est pas installé (commande `docker` introuvable). DevEngine utilise Docker via WSL2 (Ubuntu)."
}

bun run tauri dev
