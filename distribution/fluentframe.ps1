param([Parameter(Mandatory)][ValidateSet('update','version','doctor','uninstall')][string]$Action)
$ErrorActionPreference = 'Stop'
if ($Action -eq 'update') {
  & "$PSScriptRoot\install.ps1"
  return
}
& "$PSScriptRoot\node.exe" "$PSScriptRoot\manage.mjs" $Action.ToLowerInvariant()
if ($LASTEXITCODE -ne 0) { throw "FluentFrame $Action failed" }
if ($Action -eq 'uninstall') {
  $release = Join-Path $HOME '.fluent-frame\release'
  if ($PSScriptRoot -ne $release) { throw 'Unexpected installation directory' }
  Remove-Item -LiteralPath $release -Force -Recurse
}
