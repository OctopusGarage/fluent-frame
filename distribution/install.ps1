$ErrorActionPreference = 'Stop'
if (-not [Environment]::Is64BitOperatingSystem) { throw 'Windows x64 required' }
$root = Join-Path $HOME '.fluent-frame'
$work = Join-Path $root ('.install.' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $work -Force | Out-Null
function Get-VerifiedFile($url, $dest, $hash) {
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $dest
  if ((Get-FileHash -Algorithm SHA256 $dest).Hash -ne $hash) { throw "Checksum failed for $dest" }
}
Push-Location $work
try {
  $base = 'https://github.com/OctopusGarage/fluent-frame/releases/latest/download'
  Invoke-WebRequest -UseBasicParsing "$base/SHA256SUMS" -OutFile sums.txt
  $line = Get-Content sums.txt | Where-Object { $_ -match '^[a-f0-9]{64}  fluent-frame-helper\.zip$' }
  if (!$line) { throw 'Missing checksum' }
  Get-VerifiedFile "$base/fluent-frame-helper.zip" helper.zip $line.Substring(0,64)
  Expand-Archive helper.zip stage
  Get-VerifiedFile 'https://nodejs.org/dist/v24.24.0/node-v24.24.0-win-x64.zip' node.zip '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
  Expand-Archive node.zip runtime
  $node = '.\runtime\node-v24.24.0-win-x64\node.exe'
  Copy-Item $node stage
  Copy-Item '.\runtime\node-v24.24.0-win-x64\LICENSE' 'stage\NODE-LICENSE'
  Get-VerifiedFile 'https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp.exe' 'stage\yt-dlp.exe' '4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6'
  & $node stage/manage.mjs install
  if ($LASTEXITCODE -ne 0) { throw 'Installation failed. Close FluentFrame jobs before retrying.' }
  if (!$env:FF_NO_OPEN) { Invoke-Item "$root\release\extension" }
} finally {
  Pop-Location
  Remove-Item -LiteralPath $work -Force -Recurse
}
