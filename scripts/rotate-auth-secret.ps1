<#
DFSILS 生成并替换 AUTH_SECRET
  powershell -ExecutionPolicy Bypass -File .\scripts\rotate-auth-secret.ps1
可选参数：
  -EnvFile  指定要改写的配置文件；默认 backend\.env，不存在时自动由 .env.example 生成
  -Length   随机字节数，默认 32（Base64 后 44 个字符）
#>
[CmdletBinding()]
param(
  [string]$EnvFile = '',
  [ValidateRange(16, 64)]
  [int]$Length = 32
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

if ($EnvFile) {
  $envPath = if ([System.IO.Path]::IsPathRooted($EnvFile)) { $EnvFile } else { Join-Path $root $EnvFile }
} else {
  $envPath = Join-Path $root 'backend\.env'
}

if (-not (Test-Path $envPath)) {
  $example = Join-Path $root 'backend\.env.example'
  if (-not (Test-Path $example)) { throw "找不到模板：$example" }
  $dir = Split-Path -Parent $envPath
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  Copy-Item $example $envPath
  Write-Host "[AUTH] 已由 .env.example 生成 $envPath" -ForegroundColor Cyan
}

# 加密强随机数，再转 Base64；不使用时间种子或 Guid
$bytes = [byte[]]::new($Length)
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
$secret = [Convert]::ToBase64String($bytes)

$content = [System.IO.File]::ReadAllText($envPath)
$newline = if ($content.Contains("`r`n")) { "`r`n" } else { "`n" }
# 只吃到行尾，不用 .*，避免把 CRLF 的 \r 一起替换掉
$pattern = '(?m)^[ \t]*AUTH_SECRET[ \t]*=[^\r\n]*'

$old = ''
if ([regex]::IsMatch($content, $pattern)) {
  $old = ([regex]::Match($content, $pattern).Value -split '=', 2)[1].Trim()
  $content = [regex]::Replace($content, $pattern, "AUTH_SECRET=$secret")
  $action = '已替换'
} else {
  if ($content.Length -gt 0 -and -not $content.EndsWith($newline)) { $content += $newline }
  $content += "AUTH_SECRET=$secret" + $newline
  $action = '已新增'
}

# 不带 BOM 写回，保持 \n / \r\n 原样
[System.IO.File]::WriteAllText($envPath, $content, (New-Object System.Text.UTF8Encoding($false)))

function Mask($value) {
  if ([string]::IsNullOrEmpty($value)) { '(空)' }
  elseif ($value.Length -le 8) { '****' }
  else { $value.Substring(0, 4) + '…' + $value.Substring($value.Length - 4) }
}

Write-Host "[AUTH] $action AUTH_SECRET：$(Mask $old) -> $(Mask $secret)" -ForegroundColor Green
Write-Host "[AUTH] 文件：$envPath（$($secret.Length) 个字符）"
Write-Host '[AUTH] 已签发的登录 token 会立即失效，请重启后端并重新登录。' -ForegroundColor Yellow
Write-Host '[AUTH] .env 已被 .gitignore 忽略，不会提交到仓库。'
