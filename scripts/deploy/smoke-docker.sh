#!/usr/bin/env bash
# ── 容器化部署冒烟 ────────────────────────────────────────────────────────────
# 校验：首页可访问且含应用标记、经 frontend 反代的 /api/health 返回预期结构。
# 用法：bash scripts/deploy/smoke-docker.sh [--base-url http://127.0.0.1:5173] [--timeout 10]
# 退出码：0 通过；1 校验失败；2 参数错误。
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:5173}"
TIMEOUT="${TIMEOUT:-10}"

usage() {
  echo "用法: $0 [--base-url <url>] [--timeout <秒>]" >&2
  exit 2
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --base-url) BASE_URL="${2:?--base-url 需要值}"; shift 2 ;;
    --timeout) TIMEOUT="${2:?--timeout 需要值}"; shift 2 ;;
    -h|--help) usage ;;
    *) echo "未知参数: $1" >&2; usage ;;
  esac
done

fail() { echo "SMOKE FAIL: $*" >&2; exit 1; }
ok() { echo "SMOKE OK: $*"; }

command -v curl >/dev/null 2>&1 || fail "缺少 curl"

home="$(curl -fsS --max-time "$TIMEOUT" "${BASE_URL%/}/")" || fail "首页不可达: ${BASE_URL}/"
grep -q "RagBase" <<<"$home" || fail "首页缺少应用标记 RagBase"
ok "首页可访问且含应用标记"

health="$(curl -fsS --max-time "$TIMEOUT" "${BASE_URL%/}/api/health")" || fail "健康检查不可达: ${BASE_URL}/api/health"
grep -q '"status"' <<<"$health" || fail "健康检查响应缺少 status 字段: $health"
ok "反代链路可用: /api/health -> $health"

echo "SMOKE PASS: $BASE_URL"
