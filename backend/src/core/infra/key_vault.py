"""企业级 API Key 密钥库 —— 使用 Fernet 加密的静态密钥存储。

Key 在写入数据库之前先使用
AES-128-CBC + HMAC-SHA256（Fernet）加密。
主加密密钥通过 KEY_VAULT_SECRET 环境变量设置，且必须：

  - 至少 32 字节的高熵随机数据
  - 通过密钥轮换协议轮换（支持多个密钥）
  - 绝不记录到日志，绝不通过 API 暴露

Architecture:
  用户只需配置一次 Key → 服务端加密并存储 → 此后不再离开服务端。
  后续 LLM 调用通过 ID 引用该 Key；服务端即时解密。
"""

import base64
import hashlib
import os
import platform
import uuid

from core.infra.logging_config import get_logger
from cryptography.fernet import Fernet, MultiFernet
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

logger = get_logger(__name__)


def _derive_fernet_key(secret: str) -> bytes:
    """通过 PBKDF2 从任意长度的密钥派生出 32 字节的 Fernet 密钥。"""
    salt = b"ragbase-key-vault-v2"  # static salt — secret provides the entropy
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        iterations=600_000,
    )
    key = base64.urlsafe_b64encode(kdf.derive(secret.encode()))
    return key


# Memoize derived Fernet instances — PBKDF2 (600k iterations) takes ~0.6s,
# and encrypt/decrypt run per request. Keyed by the raw secrets so rotation
# and test env changes still produce a fresh instance.
_fernet_cache: dict[tuple[str, str], Fernet | MultiFernet] = {}


def _get_fernet() -> Fernet | MultiFernet:
    """获取当前主密钥对应的 Fernet 实例。

    如果设置了 KEY_VAULT_SECRET_ROTATED，则返回 MultiFernet，
    它支持用旧密钥解密、用新密钥加密。
    从而实现零停机密钥轮换。
    """
    primary_secret = os.environ.get("KEY_VAULT_SECRET", "")
    rotated_secret = os.environ.get("KEY_VAULT_SECRET_ROTATED", "")

    cache_key = (primary_secret, rotated_secret)
    if cache_key in _fernet_cache:
        return _fernet_cache[cache_key]

    if not primary_secret:
        # Fallback: derive from a machine fingerprint (NOT for multi-instance deploys)
        logger.warning(
            "KEY_VAULT_SECRET not set — using machine-local derivation. "
            "Keys will be unreadable on other instances."
        )
        primary_secret = _machine_fingerprint()

    primary_key = _derive_fernet_key(primary_secret)

    if rotated_secret:
        rotated_key = _derive_fernet_key(rotated_secret)
        fernet: Fernet | MultiFernet = MultiFernet([Fernet(primary_key), Fernet(rotated_key)])
    else:
        fernet = Fernet(primary_key)

    _fernet_cache[cache_key] = fernet
    return fernet


def _machine_fingerprint() -> str:
    """根据机器身份派生确定性的密钥。

    使用主机名 + 文件系统 UUID 作为熵源。
    这是最后的兜底方案 —— 生产环境必须设置 KEY_VAULT_SECRET。
    """

    fingerprint = f"{platform.node()}-{uuid.getnode()}"
    return hashlib.sha256(fingerprint.encode()).hexdigest()


def encrypt_api_key(plaintext: str) -> str:
    """加密 API Key 以便存入数据库。

    返回 Fernet token（base64 编码的密文 + HMAC）。
    明文 Key 绝不记录到日志。
    """
    if not plaintext:
        raise ValueError("API key must not be empty")
    f = _get_fernet()
    return f.encrypt(plaintext.encode()).decode()


def decrypt_api_key(ciphertext: str) -> str:
    """解密数据库中存储的 API Key。

    若密文被篡改或加密密钥已变更，抛出
    cryptography.fernet.InvalidToken。
    """
    if not ciphertext:
        raise ValueError("Ciphertext must not be empty")
    f = _get_fernet()
    return f.decrypt(ciphertext.encode()).decode()


def try_decrypt_api_key(ciphertext: str) -> str | None:
    """解密存储的密钥；密文不可用时返回 None。"""
    if not ciphertext:
        return None
    try:
        return decrypt_api_key(ciphertext)
    except Exception:
        return None


def mask_api_key(plaintext: str) -> str:
    """返回便于人工查看的脱敏版本：'sk-...xyz'。

    仅显示前 3 个字符和后 4 个字符。用于前端 Key 列表
    和审计日志中的展示。
    """
    if len(plaintext) <= 8:
        return plaintext[:2] + "***"
    return plaintext[:3] + "..." + plaintext[-4:]
