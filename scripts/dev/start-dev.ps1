<#
.SYNOPSIS
    ragbase 本地开发环境启动器（跨平台 PowerShell，不写死任何本机路径）。

.DESCRIPTION
    从 backend/.env 与 frontend/.env.local 读取实际配置，自动探测 PostgreSQL /
    Redis 端口，然后按需启动 API(uvicorn) / Celery worker / 前端(vite)。
    已就绪的组件会被跳过，可以反复执行。

    自动拉起数据库/缓存（可选，仅当提供了对应环境变量时）：
        $env:PG_HOME   = PostgreSQL 安装目录（含 bin/pg_ctl）
        $env:PG_DATA   = 数据目录
        $env:REDIS_HOME= Redis 安装目录（含 redis-server）

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts/dev/start-dev.ps1

.EXAMPLE
    # 只做检查，不启动任何进程
    ./scripts/dev/start-dev.ps1 -CheckOnly

.EXAMPLE
    # 不走前端，只关心后端
    ./scripts/dev/start-dev.ps1 -SkipFrontend
#>
[CmdletBinding()]
param(
    [int]$ApiPort = 0,
    [int]$FrontendPort = 0,
    [switch]$SkipFrontend,
    [switch]$SkipCelery,
    [switch]$CheckOnly
)

$ErrorActionPreference = 'Stop'
$IsWindowsOS = ($env:OS -eq 'Windows_NT')

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Root      = (Resolve-Path (Join-Path $ScriptDir '..\..')).Path
$LogDir    = Join-Path $Root 'logs'
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }

# ── 工具函数 ────────────────────────────────────────────────────────────────

function Read-DotEnv {
    param([string]$Path)
    $map = [ordered]@{}
    if (-not (Test-Path $Path)) { return $map }
    foreach ($raw in (Get-Content $Path -Encoding UTF8)) {
        $line = $raw.Trim()
        if (-not $line -or $line.StartsWith('#')) { continue }
        if ($line -notmatch '^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') { continue }
        $key = $Matches[1]
        $val = $Matches[2].Trim()
        if ($val.Length -ge 2 -and (($val[0] -eq '"' -and $val[-1] -eq '"') -or ($val[0] -eq "'" -and $val[-1] -eq "'"))) {
            $val = $val.Substring(1, $val.Length - 2)
        } else {
            $val = ($val -replace '\s+#.*$', '').Trim()
        }
        $map[$key] = $val
    }
    # 展开 ${VAR} 引用（.env 里常见 redis://:${REDIS_PASSWORD}@host:port）
    for ($pass = 0; $pass -lt 3; $pass++) {
        foreach ($k in @($map.Keys)) {
            $v = [string]$map[$k]
            foreach ($n in @($map.Keys)) {
                $v = $v.Replace('${' + $n + '}', [string]$map[$n])
            }
            $map[$k] = $v
        }
    }
    return $map
}

function Get-UrlParts {
    param([string]$Url, [int]$DefaultPort)
    $result = @{ Host = '127.0.0.1'; Port = $DefaultPort }
    if (-not $Url) { return $result }
    if ($Url -match '^[A-Za-z][A-Za-z0-9+.\-]*://(?:[^@/]*@)?(?<host>[^:/?#]+?)(?::(?<port>\d+))?(?:/|$)') {
        $result.Host = $Matches['host']
        if ($Matches['port']) { $result.Port = [int]$Matches['port'] }
    }
    return $result
}

function Test-Port {
    param([string]$HostName = '127.0.0.1', [int]$Port = 0)
    if ($Port -le 0) { return $false }
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $task = $client.ConnectAsync($HostName, $Port)
        return $task.Wait(1500) -and $client.Connected
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

function New-DetachedProcess {
    param(
        [string]$FilePath,
        [string[]]$ArgumentList,
        [string]$WorkingDirectory,
        [string]$LogName
    )
    $stdout = Join-Path $LogDir "$LogName.log"
    $stderr = Join-Path $LogDir "$LogName.err.log"
    $splat = @{
        FilePath               = $FilePath
        ArgumentList           = $ArgumentList
        WorkingDirectory       = $WorkingDirectory
        RedirectStandardOutput = $stdout
        RedirectStandardError  = $stderr
        PassThru               = $true
    }
    if ($IsWindowsOS) { $splat['WindowStyle'] = 'Hidden' }
    return Start-Process @splat
}

# ── 读取配置 ────────────────────────────────────────────────────────────────

$backendEnv = Read-DotEnv (Join-Path $Root 'backend\.env')
$frontendEnv = Read-DotEnv (Join-Path $Root 'frontend\.env.local')

if ($backendEnv.Count -eq 0) {
    Write-Host '[warn]  未找到 backend\.env（可先复制 .env.example）' -ForegroundColor Yellow
}

$dbUrl  = $backendEnv['DATABASE_URL']
$rdbUrl = if ($backendEnv['REDIS_URL']) { $backendEnv['REDIS_URL'] } else { $backendEnv['CELERY_BROKER_URL'] }

$dbParts  = Get-UrlParts -Url $dbUrl  -DefaultPort 5432
$rdbParts = Get-UrlParts -Url $rdbUrl -DefaultPort 6379

# API 端口：显式参数 > 前端 VITE_API_BASE_URL > 8081
if ($ApiPort -le 0) {
    $apiParts = Get-UrlParts -Url $frontendEnv['VITE_API_BASE_URL'] -DefaultPort 8081
    $ApiPort = $apiParts.Port
}
# 前端端口：显式参数 > VITE_DEV_PORT > 5174
if ($FrontendPort -le 0) {
    $FrontendPort = if ($frontendEnv['VITE_DEV_PORT']) { [int]$frontendEnv['VITE_DEV_PORT'] } else { 5174 }
}

$venvPython = if ($IsWindowsOS) { Join-Path $Root '.venv\Scripts\python.exe' } else { Join-Path $Root '.venv/bin/python' }
$venvCelery = if ($IsWindowsOS) { Join-Path $Root '.venv\Scripts\celery.exe' } else { Join-Path $Root '.venv/bin/celery' }

# ── 1. PostgreSQL ──────────────────────────────────────────────────────────

$dbReady = Test-Port -HostName $dbParts.Host -Port $dbParts.Port
if ($dbReady) {
    Write-Host ("[ok]    PostgreSQL  {0}:{1}" -f $dbParts.Host, $dbParts.Port) -ForegroundColor Green
} elseif ($CheckOnly) {
    Write-Host ("[down]  PostgreSQL  {0}:{1}" -f $dbParts.Host, $dbParts.Port) -ForegroundColor Red
} elseif ($env:PG_DATA -and (Get-Command pg_ctl -ErrorAction SilentlyContinue)) {
    $pgLog = Join-Path $LogDir 'postgres.log'
    & pg_ctl -D $env:PG_DATA -l $pgLog start | Out-Null
    Write-Host ("[start] PostgreSQL  {0}:{1}" -f $dbParts.Host, $dbParts.Port) -ForegroundColor Cyan
} elseif ($env:PG_HOME -and (Test-Path (Join-Path $env:PG_HOME 'bin/pg_ctl.exe'))) {
    & (Join-Path $env:PG_HOME 'bin/pg_ctl.exe') -D $env:PG_DATA -l (Join-Path $LogDir 'postgres.log') start | Out-Null
    Write-Host ("[start] PostgreSQL  {0}:{1}" -f $dbParts.Host, $dbParts.Port) -ForegroundColor Cyan
} else {
    Write-Host ("[down]  PostgreSQL  {0}:{1} 未监听——请先启动数据库（或设置 `$env:PG_DATA / `$env:PG_HOME 让脚本代启）" -f $dbParts.Host, $dbParts.Port) -ForegroundColor Yellow
}

# ── 2. Redis ───────────────────────────────────────────────────────────────

$redisReady = Test-Port -HostName $rdbParts.Host -Port $rdbParts.Port
if ($redisReady) {
    Write-Host ("[ok]    Redis       {0}:{1}" -f $rdbParts.Host, $rdbParts.Port) -ForegroundColor Green
} elseif ($CheckOnly) {
    Write-Host ("[down]  Redis       {0}:{1}" -f $rdbParts.Host, $rdbParts.Port) -ForegroundColor Red
} elseif ($env:REDIS_HOME -and (Test-Path (Join-Path $env:REDIS_HOME 'redis-server.exe'))) {
    New-DetachedProcess -FilePath (Join-Path $env:REDIS_HOME 'redis-server.exe') `
        -ArgumentList '--port', "$($rdbParts.Port)", '--bind', $rdbParts.Host `
        -WorkingDirectory $env:REDIS_HOME -LogName 'redis' | Out-Null
    Write-Host ("[start] Redis       {0}:{1}" -f $rdbParts.Host, $rdbParts.Port) -ForegroundColor Cyan
} elseif (Get-Command redis-server -ErrorAction SilentlyContinue) {
    New-DetachedProcess -FilePath 'redis-server' `
        -ArgumentList '--port', "$($rdbParts.Port)", '--bind', $rdbParts.Host `
        -WorkingDirectory $Root -LogName 'redis' | Out-Null
    Write-Host ("[start] Redis       {0}:{1}" -f $rdbParts.Host, $rdbParts.Port) -ForegroundColor Cyan
} else {
    Write-Host ("[down]  Redis       {0}:{1} 未监听——请先启动 Redis（或设置 `$env:REDIS_HOME）" -f $rdbParts.Host, $rdbParts.Port) -ForegroundColor Yellow
}

if ($CheckOnly) {
    Write-Host ''
    Write-Host '仅检查模式，未启动任何进程。'
    return
}

# ── 3. 后续进程需要 .env 里的环境变量 ──────────────────────────────────────

foreach ($k in @($backendEnv.Keys)) {
    Set-Item -Path "env:$k" -Value ([string]$backendEnv[$k])
}
$env:PYTHONPATH = Join-Path $Root 'backend\src'

# ── 4. 后端 API ────────────────────────────────────────────────────────────

if (Test-Port -Port $ApiPort) {
    Write-Host ("[ok]    API         {0}:{1}" -f '127.0.0.1', $ApiPort) -ForegroundColor Green
} elseif (-not (Test-Path $venvPython)) {
    Write-Host '[warn]  未找到 .venv，跳过 API（先执行 uv sync 或 pip install -e .）' -ForegroundColor Yellow
} else {
    New-DetachedProcess -FilePath $venvPython `
        -ArgumentList '-m', 'uvicorn', 'core.app:app', '--host', '127.0.0.1', '--port', "$ApiPort" `
        -WorkingDirectory $Root -LogName 'backend-dev' | Out-Null
    Write-Host ("[start] API         {0}:{1}" -f '127.0.0.1', $ApiPort) -ForegroundColor Cyan
}

# ── 5. Celery worker ───────────────────────────────────────────────────────

if (-not $SkipCelery) {
    $celeryArgs = @('-A', 'broker', 'worker', '-l', 'info')
    if ($IsWindowsOS) {
        # Windows 不支持 prefork，必须 solo
        $celeryArgs += @('--pool', 'solo', '--concurrency', '1')
    }
    $running = Get-Process -Name 'celery' -ErrorAction SilentlyContinue
    if ($running) {
        Write-Host '[ok]    Celery worker' -ForegroundColor Green
    } elseif (-not (Test-Path $venvCelery)) {
        Write-Host '[warn]  未找到 celery 可执行文件，跳过 worker' -ForegroundColor Yellow
    } else {
        New-DetachedProcess -FilePath $venvCelery -ArgumentList $celeryArgs `
            -WorkingDirectory $Root -LogName 'celery-dev' | Out-Null
        Write-Host '[start] Celery worker' -ForegroundColor Cyan
    }
}

# ── 6. 前端 dev server ─────────────────────────────────────────────────────

if (-not $SkipFrontend) {
    # vite 默认只监听 localhost（可能解析到 ::1），探测时两种都试
    if ((Test-Port -HostName '127.0.0.1' -Port $FrontendPort) -or (Test-Port -HostName 'localhost' -Port $FrontendPort)) {
        Write-Host ("[ok]    Frontend    localhost:{0}" -f $FrontendPort) -ForegroundColor Green
    } else {
        $frontendDir = Join-Path $Root 'frontend'
        if (-not (Test-Path (Join-Path $frontendDir 'package.json'))) {
            Write-Host '[warn]  未找到 frontend/package.json，跳过前端' -ForegroundColor Yellow
        } else {
            # npm 在 Windows 上是 .cmd，必须经 cmd.exe 启动
            if ($IsWindowsOS) {
                New-DetachedProcess -FilePath 'cmd.exe' -ArgumentList '/c', 'npm', 'run', 'dev' `
                    -WorkingDirectory $frontendDir -LogName 'frontend-dev' | Out-Null
            } else {
                New-DetachedProcess -FilePath 'npm' -ArgumentList 'run', 'dev' `
                    -WorkingDirectory $frontendDir -LogName 'frontend-dev' | Out-Null
            }
            Write-Host ("[start] Frontend    localhost:{0}" -f $FrontendPort) -ForegroundColor Cyan
        }
    }
}

# ── 7. 健康检查 ────────────────────────────────────────────────────────────

Start-Sleep -Seconds 6
try {
    $resp = Invoke-WebRequest -Uri ("http://127.0.0.1:{0}/api/health" -f $ApiPort) -UseBasicParsing -TimeoutSec 10
    Write-Host ("[health] {0} {1}" -f $resp.StatusCode, $resp.Content)
} catch {
    Write-Host ("[health] 请求失败：{0}" -f $_.Exception.Message) -ForegroundColor Yellow
}

Write-Host ''
Write-Host ("前端: http://localhost:{0}/    后端: http://127.0.0.1:{1}/api/health" -f $FrontendPort, $ApiPort)
Write-Host ("日志: {0}" -f $LogDir)
