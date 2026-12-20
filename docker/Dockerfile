# pip 镜像源的构建参数（默认：面向国内用户使用清华镜像）
# 海外环境可覆盖：--build-arg PIP_INDEX_URL=https://pypi.org/simple --build-arg PIP_TRUSTED_HOST=pypi.org
ARG PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple
ARG PIP_TRUSTED_HOST=pypi.tuna.tsinghua.edu.cn

# ── 阶段 1：构建（builder）──
# 在 FROM 之前声明的 ARG 仅对 FROM 可见 —— 必须在阶段内重新声明，
# 否则 pip RUN 中的变量会展开为空。
FROM python:3.12-slim AS builder
ARG PIP_INDEX_URL
ARG PIP_TRUSTED_HOST
RUN apt-get update && apt-get install -y --no-install-recommends gcc && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml uv.lock ./
RUN pip install --no-cache-dir uv \
    && uv export --frozen --no-dev --format requirements.txt -o /tmp/prod-requirements.txt \
    && pip install --prefix=/install --no-cache-dir -r /tmp/prod-requirements.txt \
    --index-url ${PIP_INDEX_URL} \
    --trusted-host ${PIP_TRUSTED_HOST}

# ── 阶段 2：运行时（runtime）──
FROM python:3.12-slim
ARG PIP_INDEX_URL
ARG PIP_TRUSTED_HOST
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
# pg_isready 用于等待数据库就绪；LibreOffice + 中文字体用于二进制 .doc/.xls/.ppt 转换
RUN apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client psmisc \
        libreoffice-writer libreoffice-calc libreoffice-impress fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -r appgroup -g 1000 && useradd -r -g appgroup -u 1000 -m appuser
WORKDIR /app
COPY --from=builder /install /usr/local
COPY backend/ backend/
COPY alembic.ini .
COPY backend/alembic/ alembic/
COPY scripts/ scripts/

# 设置 PYTHONPATH，使 backend/src/ 下的导入可用
ENV PYTHONPATH=/app/backend/src
ENV HOME=/home/appuser
RUN mkdir -p /app/uploads /app/data && chown -R appuser:appgroup /app
USER appuser

# 供 Docker 健康检查使用的监控脚本
COPY scripts/dev/health.py scripts/health.py

EXPOSE 8080

# 容器健康探针：只探测 /api/health，连续失败由 Docker 标记 unhealthy。
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python scripts/health.py --health-only || exit 1

ENTRYPOINT ["scripts/dev/docker-entrypoint.sh"]
CMD ["uvicorn", "core.app:app", "--host", "0.0.0.0", "--port", "8080"]
