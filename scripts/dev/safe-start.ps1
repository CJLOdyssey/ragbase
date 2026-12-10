<#
.SYNOPSIS
    RagBase 安全启动器：预检 → 幂等启动 → 就绪等待 → 健康检查。

.DESCRIPTION
    相比 start-dev.ps1，本脚本针对本机踩过的坑做了加固：
      1. 预检磁盘/内存/句柄水位，资源不足时拒绝启动；
      2. 端口已监听即跳过，可反复执行，不会撞端口或重复拉起；
      3. PostgreSQL 带 -c autovacuum=off 启动，规避系统资源不足时
         autovacuum fork 失败引发的连锁崩溃（仅本次进程参数，不改配置）；
      4. 强制校验 Redis 主版本 >= 6，避免使用 5.x 导致 Celery 5.7 崩溃；
      5. 每个组件启动后等待端口真正就绪，最后请求 /api/health 验收。

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\dev\safe-start.ps1

.EXAMPLE
    # 只预检，不启动任何进程
    powershell -ExecutionPolicy Bypass -File scripts\dev\safe-start.ps1 -CheckOnly

.NOTES
    可用环境变量覆盖本机路径：
      PG_BIN, PG_DATA, REDIS_HOME, VENV_DIR, PG_PORT, REDIS_PORT, API_PORT, FRONT_PORT
#>
[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [switch]$SkipFrontend,
    [switch]$SkipCelery
)

$ErrorActionPreference = 'Stop'
$Root    = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$LogDir  = Join-Path $Root 'logs'
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
$Tag     = Get-Date -Format 'yyyyMMdd-HHmmss'

# ── 可覆盖配置 ────────────────────────────────────────────────────────────
$PgBin      = if ($env:PG_BIN)     { $env:PG_BIN }     else { 'D:\pg16\pgsql\bin' }
$PgData     = if ($env:PG_DATA)    { $env:PG_DATA }    else { 'D:\pg16\data' }
$RedisHome  = if ($env:REDIS_HOME) { $env:REDIS_HOME } else { 'D:\redis8\Redis-8.12.0-Windows-x64-msys2' }
$VenvDir    = if ($env:VENV_DIR)   { $env:VENV_DIR }   else { Join-Path $Root '.venv' }
$PgPort     = if ($env:PG_PORT)    { [int]$env:PG_PORT }    else { 5433 }
$RedisPort  = if ($env:REDIS_PORT) { [int]$env:REDIS_PORT } else { 6380 }
$ApiPort    = if ($env:API_PORT)   { [int]$env:API_PORT }   else { 8081 }
$FrontPort  = if ($env:FRONT_PORT) { [int]$env:FRONT_PORT } else { 5174 }

# ── 工具函数 ──────────────────────────────────────────────────────────────
function Test-Port {
    param([string]$HostName = '127.0.0.1', [int]$Port)
    if ($Port -le 0) { return $false }
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $task = $client.ConnectAsync($HostName, $Port)
        return $task.Wait(1000) -and $client.Connected
    } catch { return $false } finally { $client.Dispose() }
}

function Wait-Port {
    param([string]$HostName = '127.0.0.1', [int]$Port, [int]$TimeoutSec = 40)
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        if (Test-Port -HostName $HostName -Port $Port) { return $true }
        Start-Sleep -Milliseconds 700
    }
    return $false
}

function Wait-Http {
    param([int]$Port, [int]$TimeoutSec = 45)
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        try {
            $r = Invoke-WebRequest -Uri ("http://localhost:{0}/" -f $Port) -UseBasicParsing -TimeoutSec 3
            if ($r.StatusCode -eq 200) { return $true }
        } catch { }
        Start-Sleep -Milliseconds 700
    }
    return $false
}

function Start-Detached {
    param([string]$FilePath, [string[]]$ArgumentList, [string]$WorkDir, [string]$Name)
    $out = Join-Path $LogDir "safe-start-$Name-$Tag.out.log"
    $err = Join-Path $LogDir "safe-start-$Name-$Tag.err.log"
    $splat = @{
        FilePath               = $FilePath
        ArgumentList           = $ArgumentList
        WorkingDirectory       = $WorkDir
        RedirectStandardOutput = $out
        RedirectStandardError  = $err
        PassThru               = $true
        WindowStyle            = 'Hidden'
    }
    return (Start-Process @splat).Id
}

# ── 0. 预检 ───────────────────────────────────────────────────────────────
Write-Host '[preflight] 资源水位' -ForegroundColor Cyan
$drives = Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Name -in @('C','D') }
foreach ($d in $drives) {
    $free = [math]::Round($d.Free / 1GB, 1)
    Write-Host ("  disk {0}: free {1} GB" -f $d.Name, $free)
    if ($free -lt 5) { throw "磁盘 {0} 剩余不足 5 GB，拒绝启动" -f $d.Name }
}
$os = Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 5 -ErrorAction SilentlyContinue
if ($os) {
    $memFree = [math]::Round($os.FreePhysicalMemory / 1MB, 2)
    Write-Host ("  memory free: {0} GB" -f $memFree)
    if ($memFree -lt 1) { throw '可用内存不足 1 GB，拒绝启动' }
} else {
    # WMI 仓库异常时 Get-CimInstance 会挂起/超时：预检本身不能成为启动阻塞点。
    Write-Host '  [warn] 内存水位查询不可用（WMI 异常），跳过该检查' -ForegroundColor Yellow
}
$handles = (Get-Process | Measure-Object -Property HandleCount -Sum).Sum
Write-Host ("  handles: {0}" -f $handles)
if ($handles -gt 200000) { Write-Host '  [warn] 句柄数偏高，PG 子进程 fork 可能失败' -ForegroundColor Yellow }

foreach ($p in @($PgPort,$RedisPort,$ApiPort,$FrontPort)) {
    if ($p -eq $FrontPort) {
        $state = if (Wait-Http -Port $p -TimeoutSec 2) { 'LISTENING' } else { 'closed' }
    } else {
        $state = if (Test-Port -Port $p) { 'LISTENING' } else { 'closed' }
    }
    Write-Host ("  port {0}: {1}" -f $p, $state)
}
if ($CheckOnly) { Write-Host '[check] 仅预检，未启动任何进程'; return }

# ── 1. PostgreSQL ─────────────────────────────────────────────────────────
if (Test-Port -Port $PgPort) {
    Write-Host '[skip]   PostgreSQL 已就绪' -ForegroundColor Green
} else {
    $pgExe = Join-Path $PgBin 'postgres.exe'
    if (-not (Test-Path $pgExe)) { throw "未找到 $pgExe，请设置 PG_BIN" }
    $alive = Get-Process postgres -ErrorAction SilentlyContinue
    if (-not $alive) {
        $pidFile = Join-Path $PgData 'postmaster.pid'
        if (Test-Path $pidFile) { Remove-Item $pidFile -Force; Write-Host '[clean] 残留 postmaster.pid 已清理' }
    }
    # autovacuum=off：规避系统资源不足时 fork 失败导致的连锁崩溃
    $id = Start-Detached -FilePath $pgExe -ArgumentList @('-D', $PgData, '-c', 'autovacuum=off') -WorkDir $Root -Name 'postgres'
    if (-not (Wait-Port -Port $PgPort -TimeoutSec 50)) { throw "PostgreSQL 启动超时，请查看 logs\safe-start-postgres-*$Tag.err.log (PID $id)" }
    Write-Host ("[start]  PostgreSQL  {0} (autovacuum=off, PID {1})" -f $PgPort, $id) -ForegroundColor Cyan
}

# ── 2. Redis ──────────────────────────────────────────────────────────────
if (Test-Port -Port $RedisPort) {
    Write-Host '[skip]   Redis 已就绪' -ForegroundColor Green
} else {
    $redisExe = Join-Path $RedisHome 'redis-server.exe'
    if (-not (Test-Path $redisExe)) { throw "未找到 $redisExe，请设置 REDIS_HOME" }
    $ver = & $redisExe --version 2>&1 | Out-String
    $major = 0
    if ($ver -match 'v=(\d+)') { $major = [int]$Matches[1] }
    if ($major -lt 6) { throw "Redis 主版本 $major 过低，Celery 5.7 会使用不兼容的 Lua 脚本；请使用 Redis 8" }
    $id = Start-Detached -FilePath $redisExe -ArgumentList @('--port', "$RedisPort", '--bind', '127.0.0.1', '--dir', $RedisHome) -WorkDir $RedisHome -Name 'redis'
    if (-not (Wait-Port -Port $RedisPort -TimeoutSec 30)) { throw "Redis 启动超时 (PID $id)" }
    Write-Host ("[start]  Redis {0} v{1}  {2} (PID {3})" -f $major, $RedisPort, $ver.Trim(), $id) -ForegroundColor Cyan
}

# ── 3. 后端 API ───────────────────────────────────────────────────────────
if (Test-Port -Port $ApiPort) {
    Write-Host '[skip]   API 已就绪' -ForegroundColor Green
} else {
    $py = Join-Path $VenvDir 'Scripts\python.exe'
    if (-not (Test-Path $py)) { throw "未找到 $py，请设置 VENV_DIR" }
    $env:PYTHONPATH = Join-Path $Root 'backend\src'
    # 走 run_api.py 而不是直接 uvicorn：它会在 import 前处理本机 WMI 故障
    # （platform.* 依赖 WMI，仓库异常时 sqlalchemy import 会永久挂起）。
    $id = Start-Detached -FilePath $py -ArgumentList @('-u', (Join-Path $Root 'scripts\dev\run_api.py'), '--port', "$ApiPort") -WorkDir $Root -Name 'api'
    if (-not (Wait-Port -Port $ApiPort -TimeoutSec 45)) { throw "API 启动超时，请查看 logs\safe-start-api-*$Tag.err.log (PID $id)" }
    Write-Host ("[start]  API         127.0.0.1:{0} (PID {1})" -f $ApiPort, $id) -ForegroundColor Cyan
}

# ── 4. 前端 ───────────────────────────────────────────────────────────────
if ($SkipFrontend) {
    Write-Host '[skip]   前端（参数指定）' -ForegroundColor Green
} elseif (Wait-Http -Port $FrontPort -TimeoutSec 2) {
    Write-Host '[skip]   前端已就绪' -ForegroundColor Green
} else {
    $fe = Join-Path $Root 'frontend'
    $id = Start-Detached -FilePath 'cmd.exe' -ArgumentList @('/c','npm','run','dev') -WorkDir $fe -Name 'frontend'
    if (-not (Wait-Http -Port $FrontPort -TimeoutSec 45)) { throw "前端启动超时 (PID $id)" }
    Write-Host ("[start]  Frontend    localhost:{0} (PID {1})" -f $FrontPort, $id) -ForegroundColor Cyan
}

# ── 5. Celery ─────────────────────────────────────────────────────────────
if ($SkipCelery) {
    Write-Host '[skip]   Celery（参数指定）' -ForegroundColor Green
} elseif (Get-Process celery -ErrorAction SilentlyContinue) {
    Write-Host '[skip]   Celery 已就绪' -ForegroundColor Green
} else {
    $celery = Join-Path $VenvDir 'Scripts\celery.exe'
    if (Test-Path $celery) {
        $env:PYTHONPATH = Join-Path $Root 'backend\src'
        $id = Start-Detached -FilePath $celery -ArgumentList @('-A','broker','worker','-l','info','--pool','solo','--concurrency','1') -WorkDir $Root -Name 'celery'
        Write-Host ("[start]  Celery worker (PID {0})" -f $id) -ForegroundColor Cyan
    } else {
        Write-Host '[warn]   未找到 celery.exe，跳过 worker' -ForegroundColor Yellow
    }
}

# ── 6. 验收 ───────────────────────────────────────────────────────────────
Start-Sleep -Seconds 3
try {
    $health = Invoke-RestMethod -Uri ("http://127.0.0.1:{0}/api/health" -f $ApiPort) -TimeoutSec 10
    Write-Host ("[health] {0} | db={1} redis={2}" -f $health.status, $health.checks.database, $health.checks.redis) -ForegroundColor Green
} catch {
    Write-Host ("[health] FAILED: {0}" -f $_.Exception.Message) -ForegroundColor Red
}
Write-Host ("访问: http://localhost:{0}/    日志: {1}" -f $FrontPort, $LogDir)
