#!/usr/bin/env bash
# RagBase 生产部署脚本（宿主机 nginx + systemd：runner 构建 dist → 服务器执行本脚本）
#
# 由 .github/workflows/cd-pipeline.yml 通过 SSH 调用。职责：
#   1. 前端：把 runner 传来的 dist 压缩包解到带 SHA 的版本目录，切换软链，reload nginx
#   2. 后端：本脚本执行前 workflow 已 git reset 到目标 commit，这里负责重启 + 健康检查
#   3. 失败自动回滚：前端切回上一软链；后端回退到 .deployed_sha 记录的旧 commit
#
# 用法：
#   bash scripts/deploy/deploy.sh --sha <commit-sha> --dist <dist.tar.gz 路径> [--mode all|frontend|backend]
set -euo pipefail

REPO="/root/projects/ragbase"
WEB_ROOT="/var/www"
RELEASES_DIR="${WEB_ROOT}/ragbase-releases"
CURRENT_LINK="${WEB_ROOT}/ragbase"
NGINX_CONF="/etc/nginx/conf.d/ragbase.conf"
KEEP=3
HEALTH_URL="http://127.0.0.1:8081/api/health"
# 健康检查走本地 nginx 的 443（TLS 在本地终结），不依赖服务器出站网络。
# 用 127.0.0.1 而非 localhost：nginx 只监听 IPv4，localhost 解析到 ::1 会拒绝连接。
PUBLIC_URL="https://127.0.0.1/"

SHA=""
DIST_ARCHIVE=""
MODE="all"

usage() {
  echo "Usage: $0 --sha <sha> --dist <path> [--mode all|frontend|backend]" >&2
  exit 2
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --sha) SHA="${2:?--sha 需要值}"; shift 2 ;;
    --dist) DIST_ARCHIVE="${2:?--dist 需要值}"; shift 2 ;;
    --mode) MODE="${2:?--mode 需要值}"; shift 2 ;;
    -h|--help) usage ;;
    *) echo "未知参数: $1" >&2; usage ;;
  esac
done

[[ -n "$SHA" ]] || { echo "缺少 --sha" >&2; usage; }
[[ "$MODE" =~ ^(all|frontend|backend)$ ]] || { echo "mode 非法: $MODE" >&2; usage; }

log() { printf '[deploy %s] %s\n' "$(date '+%F %T')" "$*"; }
fail() { log "ERROR: $*"; exit 1; }

export XDG_RUNTIME_DIR="/run/user/$(id -u)"

deploy_frontend() {
  [[ -f "$DIST_ARCHIVE" ]] || fail "dist 压缩包不存在: $DIST_ARCHIVE"
  command -v nginx >/dev/null 2>&1 || fail "nginx 未安装"

  mkdir -p "$RELEASES_DIR"

  # 首次运行：把现有的真实目录迁成 releases/bootstrap，再用软链接管
  if [[ -d "$CURRENT_LINK" && ! -L "$CURRENT_LINK" ]]; then
    log "首次运行：迁移现有 dist 到 releases/bootstrap"
    mv "$CURRENT_LINK" "$RELEASES_DIR/bootstrap"
  fi

  local prev=""
  [[ -L "$CURRENT_LINK" ]] && prev="$(readlink "$CURRENT_LINK")"

  local target="${RELEASES_DIR}/${SHA}"
  rm -rf "$target"
  mkdir -p "$target"
  tar xzf "$DIST_ARCHIVE" -C "$target" || fail "解包失败: $DIST_ARCHIVE"

  # 产物完整性校验（在切软链前做，避免坏包上线）：必须有 index.html、
  # 引用了带哈希的 /assets/ 资源且该资源存在。仅查 HTTP 200 不够——
  # SPA fallback 对任何路径都返回 index.html + 200。
  local entry="${target}/index.html"
  [[ -s "$entry" ]] || fail "dist 缺少 index.html"
  grep -qE '/assets/[^" ]+\.(js|css)' "$entry" || fail "index.html 未引用 /assets 资源"
  local asset
  asset="$(grep -oE '/assets/[^" ]+\.js' "$entry" | head -1)"
  [[ -s "${target}${asset}" ]] || fail "dist 缺少资源文件: $asset"

  if grep -qE 'href="data:application/' "$entry"; then
    fail "index.html 含 data: 资源内联（疑似开发期 modulepreload 未清理）"
  fi
  if grep -qE '"/[^"]*\.(ts|tsx)"' "$entry"; then
    fail "index.html 引用了 .ts/.tsx 源文件"
  fi
  if grep -qE '/node_modules/' "$entry"; then
    fail "index.html 引用了 /node_modules/ 开发期路径"
  fi
  if find "$target" -type f \( -name '*.ts' -o -name '*.tsx' \) | grep -q .; then
    fail "dist 中残留 .ts/.tsx 源文件（检查 index.html 是否仍有 /src 引用）"
  fi

  chown -R www-data:www-data "$target"
  chmod -R a+rX "$target"

  ln -sfn "$target" "$CURRENT_LINK"
  log "前端软链切换到 $target"

  REPO_NGINX="deploy/nginx/ragbase.conf"
  # 容器化切流后，服务器 nginx 由 compose 反代接管（proxy_pass → 5173）。
  # 仓库配置是 systemd 基线（8081），若有 .nginx-cutover 标记则跳过覆盖，
  # 否则 CD 会把切流静默回滚。删除标记即恢复「仓库=权威」，可回退 systemd。
  if [[ -f "$REPO/.nginx-cutover" ]]; then
    log "检测到 .nginx-cutover，跳过 nginx 配置覆盖（保留容器化反代）"
  elif [[ -f "$REPO_NGINX" ]] && ! cmp -s "$REPO_NGINX" "$NGINX_CONF"; then
    log "同步 nginx 配置 $REPO_NGINX → $NGINX_CONF"
    cp -a "$NGINX_CONF" "$NGINX_CONF.bak.$(date +%Y%m%d%H%M%S)" 2>/dev/null || true
    install -m 644 "$REPO_NGINX" "$NGINX_CONF"
    if ! nginx -t >/dev/null 2>&1; then
      cp -a "$(ls -t "$NGINX_CONF".bak.* 2>/dev/null | head -1)" "$NGINX_CONF" 2>/dev/null || true
      fail "nginx 配置校验失败，已回滚"
    fi
  fi

  nginx -t >/dev/null 2>&1 || fail "nginx 配置校验失败"
  systemctl reload nginx

  # 健康检查：本地 nginx 443 首页可取到且含应用标记（<title>RagBase</title>）
  if curl -kfsS --max-time 15 -H "Host: ragbase.odopen.top" "$PUBLIC_URL" | grep -q "RagBase"; then
    log "前端健康检查通过"
  else
    log "前端健康检查失败，回滚软链"
    [[ -n "$prev" ]] && ln -sfn "$prev" "$CURRENT_LINK"
    systemctl reload nginx
    fail "前端部署失败，已回滚"
  fi

  # 滚动清理历史版本（保留 KEEP）
  ls -1dt "$RELEASES_DIR"/*/ 2>/dev/null | tail -n +$((KEEP + 1)) | xargs -r rm -rf
}

wait_healthy() {
  # 轮询健康检查（后端启动需数秒），最多 $1 次、每次 3 秒
  local tries="${1:-20}"
  for ((i = 0; i < tries; i++)); do
    if curl -fsS --max-time 5 -o /dev/null "$HEALTH_URL"; then
      return 0
    fi
    sleep 3
  done
  return 1
}

deploy_backend() {
  cd "$REPO" || fail "无法进入 $REPO"
  [[ -f .env.systemd ]] || fail ".env.systemd 缺失"

  # systemd 的 EnvironmentFile 只对服务进程生效；迁移在部署 shell 中运行，
  # 必须显式加载同一份环境变量，否则应用导入期会报密钥缺失。
  set -a
  # shellcheck disable=SC1091
  source .env.systemd
  set +a

  local prev_sha=""
  [[ -f .deployed_sha ]] && prev_sha="$(cat .deployed_sha)"

  # 依赖必须与新代码同步：git reset 只更新源码，venv 仍停在此前版本。
  # 用 python -m uv 绕过 venv 内脚本失效的 shebang；uv 不在 venv 时先装。
  local py="${REPO}/.venv/bin/python"
  [[ -x "$py" ]] || fail "venv python 不存在: $py"
  if ! "$py" -m uv --version >/dev/null 2>&1; then
    log "安装 uv 到 venv"
    "$py" -m pip install -q uv
  fi
  log "同步依赖 (uv sync)"
  "$py" -m uv sync --group dev --group test || fail "uv sync 失败"

  log "执行数据库迁移 (alembic upgrade head)"
  PYTHONPATH=backend/src "$py" -m alembic -c alembic.ini upgrade head || fail "数据库迁移失败"

  if [[ -f "$REPO/.nginx-cutover" ]]; then
    # 容器化切流后：systemd 不再承载流量，避免与 compose 双写。
    # 健康检查走 nginx 443 → compose 5173，确认真实流量链路可用。
    log "检测到 .nginx-cutover，跳过 systemd 重启，按容器链路健康检查"
    systemctl --user stop ragbase-backend ragbase-celery >/dev/null 2>&1 || true
    if curl -kfsS --max-time 10 "${PUBLIC_URL%/}/api/health" | grep -q '"status"'; then
      echo "$SHA" > .deployed_sha
      log "容器链路健康检查通过，记录 .deployed_sha=$SHA"
    else
      fail "容器链路健康检查失败"
    fi
    return
  fi

  systemctl --user restart ragbase-backend ragbase-celery

  if wait_healthy 20; then
    echo "$SHA" > .deployed_sha
    log "后端健康检查通过，记录 .deployed_sha=$SHA"
  else
    log "后端健康检查失败，回滚到 ${prev_sha:-上一稳定状态}"
    if [[ -n "$prev_sha" ]]; then
      git reset --hard "$prev_sha" >/dev/null 2>&1 || true
      "$py" -m uv sync --group dev --group test >/dev/null 2>&1 || true
      systemctl --user restart ragbase-backend ragbase-celery
      wait_healthy 10 || true
    fi
    fail "后端部署失败，已回滚"
  fi
}

log "开始部署 sha=$SHA mode=$MODE"
case "$MODE" in
  all) deploy_frontend; deploy_backend ;;
  frontend) deploy_frontend ;;
  backend) deploy_backend ;;
esac
log "部署完成 sha=$SHA"
