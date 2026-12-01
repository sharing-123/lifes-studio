param(
  [string]$Server,
  [string]$Domain,
  [string]$Login = 'lifes',
  [string]$Key = (Join-Path $env:USERPROFILE '.ssh\lifes_linode'),
  [switch]$ResetPassword,
  [switch]$Public,
  [switch]$PackageOnly
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
function Invoke-Step([string]$Name, [scriptblock]$Action) {
  Write-Host "== $Name" -ForegroundColor Cyan
  & $Action
  if ($LASTEXITCODE -ne 0) { throw "$Name failed (exit code $LASTEXITCODE)" }
}

if (-not $PackageOnly) {
  if ($Server -notmatch '^(\d{1,3}\.){3}\d{1,3}$') { throw 'Pass -Server with the IPv4 address, for example -Server 203.0.113.10' }
  if (-not $Domain) { $Domain = ($Server -replace '\.', '-') + '.sslip.io' }
  if ($Domain -notmatch '^[A-Za-z0-9.-]+$') { throw 'Invalid domain (omit https://)' }
  if ($Login -notmatch '^[A-Za-z0-9._-]{1,32}$') { throw 'Invalid login name' }
}
if (-not (Test-Path -LiteralPath (Join-Path $root 'work\models\camus\model_card.json'))) { throw 'work\models\camus was not found' }

$package = Join-Path $env:TEMP 'lifes-deploy.tgz'
$items = 'Dockerfile', '.dockerignore', 'requirements.txt', 'server', 'tests', 'scripts', 'web',
         'docs/NOTICE.md', 'work/models/camus',
         'deploy/compose.prod.yaml', 'deploy/Caddyfile', 'deploy/Caddyfile.public', 'deploy/server-setup.sh', 'docs/DEPLOY.md'
Invoke-Step 'Packaging' {
  & "$env:SystemRoot\System32\tar.exe" -czf $package -C $root --exclude=node_modules --exclude=web/dist --exclude=__pycache__ --exclude=.pytest_cache --exclude=.env* $items
}
Write-Host ('Package {0} ({1:N0} MB)' -f $package, ((Get-Item -LiteralPath $package).Length / 1MB))
if ($PackageOnly) { return }

$target = "root@$Server"
$auth = @(if (Test-Path -LiteralPath $Key) { '-i'; $Key })
Invoke-Step 'Uploading' { scp.exe @auth $package "${target}:/root/lifes-deploy.tgz" }
Invoke-Step 'Unpacking on the server' { ssh.exe @auth $target 'mkdir -p /opt/lifes && tar -xzf /root/lifes-deploy.tgz -C /opt/lifes --no-same-owner && rm /root/lifes-deploy.tgz' }
$reset = if ($ResetPassword) { 'RESET_PASSWORD=1 ' } else { '' }
if ($Public) { $reset += 'PUBLIC=1 ' }
Invoke-Step 'Installing on the server' { ssh.exe @auth -t $target "${reset}bash /opt/lifes/deploy/server-setup.sh $Domain $Login" }
Remove-Item -LiteralPath $package
Write-Host "Address https://$Domain" -ForegroundColor Green
