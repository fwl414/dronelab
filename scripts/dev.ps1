<#
DFSILS 本地开发一键启动
  powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1
可选参数：
  -NoInstall    跳过依赖安装
  -BackendOnly  只启动后端
  -WebOnly      只启动前端
#>
[CmdletBinding()]
param(
  [switch]$NoInstall,
  [switch]$BackendOnly,
  [switch]$WebOnly
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backendDir = Join-Path $root 'backend'
$webDir = Join-Path $root 'dfsils-web'
$python = Join-Path $backendDir '.venv\Scripts\python.exe'
$backendUrl = 'http://127.0.0.1:8000'
$webUrl = 'http://localhost:5173'

function Step($msg) { Write-Host "[DFSILS] $msg" -ForegroundColor Cyan }
function PortBusy($port) {
  return [bool](Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
}

if (-not $WebOnly) {
  # 1. 虚拟环境
  if (-not (Test-Path $python)) {
    Step '未找到 backend\.venv，正在创建…'
    python -m venv (Join-Path $backendDir '.venv')
  }
  # 2. 依赖
  if (-not $NoInstall) {
    Step '安装后端依赖…'
    & $python -m pip install --disable-pip-version-check -q -r (Join-Path $backendDir 'requirements.txt')
    & $python -m pip install --disable-pip-version-check -q -r (Join-Path $backendDir 'requirements-dev.txt')
  }
  # 3. 配置文件
  $envFile = Join-Path $backendDir '.env'
  if (-not (Test-Path $envFile)) {
    Copy-Item (Join-Path $backendDir '.env.example') $envFile
    Step '已由 .env.example 生成 backend\.env'
  }
}

if (-not $BackendOnly -and -not (Test-Path (Join-Path $webDir 'node_modules'))) {
  Step '安装前端依赖…'
  Push-Location $webDir
  try { npm install } finally { Pop-Location }
}

# 4. 启动后端（新窗口）
if (-not $WebOnly) {
  if (PortBusy 8000) {
    Step '端口 8000 已在监听，跳过后端启动'
  } else {
    Step '启动后端…'
    $cmd = "Set-Location '$backendDir'; & '$python' -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"
    Start-Process powershell.exe -ArgumentList "-NoExit -Command `"$cmd`""
  }
}

# 5. 启动前端（新窗口）
if (-not $BackendOnly) {
  if (PortBusy 5173) {
    Step '端口 5173 已在监听，跳过前端启动'
  } else {
    Step '启动前端…'
    $cmd = "Set-Location '$webDir'; npm run dev"
    Start-Process powershell.exe -ArgumentList "-NoExit -Command `"$cmd`""
  }
}

# 6. 等待后端健康检查
if (-not $WebOnly) {
  Step '等待后端 /health 就绪…'
  $ready = $false
  for ($i = 0; $i -lt 60; $i++) {
    try {
      $resp = Invoke-WebRequest -Uri "$backendUrl/health" -UseBasicParsing -TimeoutSec 2
      if ($resp.StatusCode -eq 200) { $ready = $true; break }
    } catch {
      Start-Sleep -Milliseconds 1000
    }
  }
  if ($ready) { Step '后端已就绪' } else { Write-Warning '后端 60 秒内未就绪，请查看后端窗口日志' }
}

Write-Host ''
Write-Host '启动完成' -ForegroundColor Green
if (-not $WebOnly) { Write-Host "  后端  $backendUrl  （接口文档 $backendUrl/docs）" }
if (-not $BackendOnly) { Write-Host "  前端  $webUrl" }
