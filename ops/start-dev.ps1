# ragbase 本地开发启动脚本（全 Windows：PostgreSQL + Redis + API + Celery + 前端）
# 用法：powershell -ExecutionPolicy Bypass -File .\start-dev.ps1 [-SkipFrontend] [-SkipCelery]
#
# 相对旧版的优化：
#   1. pg_ctl 权威判定：端口未监听但 postmaster.pid 残留时先清陈旧 pid，再走
#      `pg_ctl start -w -t 45`（带就绪等待与超时），不再撞 "other server process
#      is running" 的重试路径；
#   2. 后端走 scripts/dev/run_api.py（含 WMI 绕过）——裸 uvicorn 在本机会静默卡死；
#   3. Celery 走 scripts/dev/run_worker.py（同样先套 WMI 绕过），并以 pidfile 判活；
#   4. 去掉固定 Start-Sleep 6，改为轮询 /api/health（最多 60s），慢启动也能快速返回；
#   5. 每个阶段计时，结尾打印总耗时，慢在哪一环一眼可见。
param(
    [switch]$SkipFrontend,
    [switch]$SkipCelery
)

$ErrorActionPreference = 'Stop'
# 脚本位于仓库 ops/ 下：$Root 取脚本目录的上一级（仓库根）。
# 用 $PSScriptRoot 而非 $MyInvocation.MyCommand.Path——后者在 -File 相对路径
# 调用时会解析成目录本身，导致 Root 停在 ops/。
$Root      = Split-Path -Parent $PSScriptRoot
$PgHome    = 'D:\pg16\pgsql'
$PgData    = 'D:\pg16\data'
$RedisHome = 'D:\redis8\Redis-8.12.0-Windows-x64-msys2'
$Python    = Join-Path $Root '.venv\Scripts\python.exe'
$LogDir    = Join-Path $Root 'logs'
$DevDir    = Join-Path $Root '.dev'
$ApiPid    = Join-Path $DevDir 'api.pid'
$WorkerPid = Join-Path $DevDir 'worker.pid'
if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Path $LogDir -Force | Out-Null }
if (-not (Test-Path $DevDir)) { New-Item -ItemType Directory -Path $DevDir -Force | Out-Null }

function Test-Port {
    param([string]$HostName = '127.0.0.1', [int]$Port)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $client.Connect($HostName, $Port)
        return $true
    } catch {
        return $false
    } finally {
        $client.Dispose()
    }
}

# pidfile 指向的进程仍存活？
function Test-Pidfile {
    param([string]$Pidfile)
    if (-not (Test-Path $Pidfile)) { return $false }
    # 不能用 $pid：那是 PowerShell 的只读自动变量（当前进程 PID）
    $filePid = [int](Get-Content $Pidfile -ErrorAction SilentlyContinue)
    if ($filePid -le 0) { return $false }
    return [bool](Get-Process -Id $filePid -ErrorAction SilentlyContinue)
}

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$Phases = [ordered]@{}

# ── 1. PostgreSQL 5433 ────────────────────────────────────────────────────
$t = $sw.Elapsed
if (Test-Port -Port 5433) {
    Write-Host '[ok]    PostgreSQL 127.0.0.1:5433'
} else {
    # 端口没监听：postmaster.pid 指向死进程时先清掉，否则 pg_ctl 会走
    # "other server process is running" 的重试路径，白耗时间还拷打日志。
    $pidFile = Join-Path $PgData 'postmaster.pid'
    if (Test-Path $pidFile) {
        $pgPid = [int](Get-Content $pidFile -ErrorAction SilentlyContinue)
        if ($pgPid -gt 0 -and -not (Get-Process -Id $pgPid -ErrorAction SilentlyContinue)) {
            Remove-Item $pidFile -Force
            Write-Host ('[clean] 陈旧 postmaster.pid (PID {0}) 已清理' -f $pgPid)
        }
    }
    & "$PgHome\bin\pg_ctl.exe" -D $PgData -l 'D:\pg16\pg.log' start -w -t 45 | Out-Null
    Write-Host '[start] PostgreSQL 127.0.0.1:5433'
}
$Phases['PostgreSQL'] = $sw.Elapsed - $t

# ── 2. Redis 6380 ───────────────────────────────────────────────────────────
$t = $sw.Elapsed
if (Test-Port -Port 6380) {
    Write-Host '[ok]    Redis 127.0.0.1:6380'
} else {
    Start-Process -FilePath "$RedisHome\redis-server.exe" `
        -ArgumentList '--port', '6380', '--bind', '127.0.0.1', '--appendonly', 'no', '--save', '""' `
        -WorkingDirectory $RedisHome -WindowStyle Hidden
    $deadline = (Get-Date).AddSeconds(20)
    while ((Get-Date) -lt $deadline -and -not (Test-Port -Port 6380)) { Start-Sleep -Milliseconds 500 }
    Write-Host '[start] Redis 127.0.0.1:6380'
}
$Phases['Redis'] = $sw.Elapsed - $t

# ── 3. 载入 backend/.env 到当前会话（后端进程继承） ─────────────────────────
Get-Content (Join-Path $Root 'backend\.env') | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#') -and $line.Contains('=')) {
        $k, $v = $line.Split('=', 2)
        Set-Item -Path "env:$($k.Trim())" -Value ($v.Trim().Trim('"').Trim("'"))
    }
}
$env:PYTHONPATH = Join-Path $Root 'backend\src'

# ── 4. 后端 API 8081 ───────────────────────────────────────────────────────
$t = $sw.Elapsed
if (Test-Port -Port 8081) {
    Write-Host '[ok]    API 127.0.0.1:8081'
} elseif (Test-Pidfile $ApiPid) {
    Write-Host '[warn]  API pidfile 存活但端口未监听，重启 API'
    Stop-Process -Id ([int](Get-Content $ApiPid)) -Force -ErrorAction SilentlyContinue
    Remove-Item $ApiPid -Force -ErrorAction SilentlyContinue
    $p = Start-Process -FilePath $Python `
        -ArgumentList '-u', 'scripts\dev\run_api.py', '--port', '8081' `
        -WorkingDirectory $Root `
        -RedirectStandardOutput (Join-Path $LogDir 'api-dev.log') `
        -RedirectStandardError  (Join-Path $LogDir 'api-dev.err.log') `
        -WindowStyle Hidden -PassThru
    Set-Content -Path $ApiPid -Value $p.Id
    Write-Host ('[start] API 127.0.0.1:8081 (run_api.py, PID {0}, 旧实例已重启)' -f $p.Id)
} else {
    $p = Start-Process -FilePath $Python `
        -ArgumentList '-u', 'scripts\dev\run_api.py', '--port', '8081' `
        -WorkingDirectory $Root `
        -RedirectStandardOutput (Join-Path $LogDir 'api-dev.log') `
        -RedirectStandardError  (Join-Path $LogDir 'api-dev.err.log') `
        -WindowStyle Hidden -PassThru
    Set-Content -Path $ApiPid -Value $p.Id
    Write-Host ('[start] API 127.0.0.1:8081 (run_api.py, PID {0})' -f $p.Id)
}
$Phases['API'] = $sw.Elapsed - $t

# ── 5. Celery worker（Windows 必须用 --pool=solo；先套 WMI 绕过） ───────────
$t = $sw.Elapsed
if ($SkipCelery) {
    Write-Host '[skip]  Celery（参数指定）'
} elseif (Test-Pidfile $WorkerPid) {
    Write-Host '[ok]    Celery worker (pidfile 存活)'
} else {
    $p = Start-Process -FilePath $Python `
        -ArgumentList '-u', 'scripts\dev\run_worker.py' `
        -WorkingDirectory $Root `
        -RedirectStandardOutput (Join-Path $LogDir 'worker-dev.log') `
        -RedirectStandardError  (Join-Path $LogDir 'worker-dev.err.log') `
        -WindowStyle Hidden -PassThru
    Set-Content -Path $WorkerPid -Value $p.Id
    Write-Host '[start] Celery worker (run_worker.py, PID $($p.Id))'
}
$Phases['Celery'] = $sw.Elapsed - $t

# ── 6. 前端 dev server 5174（vite 监听 [::1]，探测用 localhost） ──────────────
$t = $sw.Elapsed
if ($SkipFrontend) {
    Write-Host '[skip]  前端（参数指定）'
} elseif (Test-Port -HostName 'localhost' -Port 5174) {
    Write-Host '[ok]    Frontend localhost:5174'
} else {
    $fe = Join-Path $Root 'frontend'
    Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'npm run dev' `
        -WorkingDirectory $fe `
        -RedirectStandardOutput (Join-Path $fe 'frontend-dev.log') `
        -RedirectStandardError  (Join-Path $fe 'frontend-dev.err.log') `
        -WindowStyle Hidden
    $deadline = (Get-Date).AddSeconds(30)
    while ((Get-Date) -lt $deadline -and -not (Test-Port -HostName 'localhost' -Port 5174)) { Start-Sleep -Milliseconds 500 }
    Write-Host '[start] Frontend localhost:5174'
}
$Phases['Frontend'] = $sw.Elapsed - $t

# ── 7. 等待后端就绪（轮询 /api/health，去掉固定 sleep） ──────────────────────
$t = $sw.Elapsed
$ready = $false
$deadline = (Get-Date).AddSeconds(60)
while ((Get-Date) -lt $deadline) {
    try {
        $resp = Invoke-WebRequest -Uri 'http://127.0.0.1:8081/api/health' -UseBasicParsing -TimeoutSec 3
        if ($resp.StatusCode -eq 200) { $ready = $true; break }
    } catch { }
    Start-Sleep -Milliseconds 700
}
if ($ready) {
    Write-Host ('[health] {0}' -f $resp.Content.Trim())
} else {
    Write-Host '[health] 后端 60s 内未就绪，查看 logs\api-dev.err.log'
}
$Phases['health-wait'] = $sw.Elapsed - $t

Write-Host ''
Write-Host '── 耗时（本脚本内） ──'
foreach ($k in $Phases.Keys) {
    Write-Host ('  {0,-12} {1,7:N1}s' -f $k, $Phases[$k].TotalSeconds)
}
Write-Host ('  {0,-12} {1,7:N1}s' -f 'TOTAL', $sw.Elapsed.TotalSeconds)
Write-Host ''
Write-Host '前端: http://localhost:5174/    后端: http://127.0.0.1:8081/api/health'
Write-Host '账号: admin@example.com / admin123'
Write-Host '日志: logs\api-dev.err.log / logs\worker-dev.err.log / frontend\frontend-dev.log'
