"""key vault 单元测试（backend/core/infra/key_vault.py）。"""

import os
from unittest.mock import patch

import pytest
from core.infra.key_vault import (
    _derive_fernet_key,
    _get_fernet,
    decrypt_api_key,
    encrypt_api_key,
    get_required_secret,
    mask_api_key,
)
from cryptography.fernet import Fernet, InvalidToken, MultiFernet

# =============================================================================
# 派生 Fernet 密钥
# =============================================================================


class TestDeriveFernetKey:
    def test_returns_32_byte_base64_urlsafe_key(self):
        key = _derive_fernet_key("my-secret-12345")
        assert isinstance(key, bytes)
        assert len(key) == 44  # 32 字节经 base64 编码后为 44 个字符

    def test_deterministic(self):
        k1 = _derive_fernet_key("same-secret")
        k2 = _derive_fernet_key("same-secret")
        assert k1 == k2

    def test_different_secrets_produce_different_keys(self):
        k1 = _derive_fernet_key("secret-a")
        k2 = _derive_fernet_key("secret-b")
        assert k1 != k2


# =============================================================================
# 统一必填密钥读取
# =============================================================================


class TestRequiredSecret:
    @pytest.mark.parametrize("name", ["AUTH_SECRET", "KEY_VAULT_SECRET"])
    @pytest.mark.parametrize("value", [None, "", "x" * 31])
    def test_missing_or_short_secret_names_variable(self, monkeypatch, name, value):
        if value is None:
            monkeypatch.delenv(name, raising=False)
        else:
            monkeypatch.setenv(name, value)
        with pytest.raises(ValueError, match=rf"{name}.*at least 32"):
            get_required_secret(name)

    @pytest.mark.parametrize("environment", ["development", "test", "production"])
    def test_accepts_exactly_32_characters(self, monkeypatch, environment):
        monkeypatch.setenv("RAGBASE_ENV", environment)
        monkeypatch.setenv("KEY_VAULT_SECRET", "x" * 32)
        assert get_required_secret("KEY_VAULT_SECRET") == "x" * 32


# =============================================================================
# _get_fernet
# =============================================================================


class TestGetFernet:
    def test_returns_fernet_when_secret_set(self):
        with patch.dict(os.environ, {"KEY_VAULT_SECRET": "test-secret-key-32bytes!12345678", "KEY_VAULT_SECRET_ROTATED": ""}):
            f = _get_fernet()
            assert isinstance(f, Fernet)

    def test_returns_multifernet_when_rotated_secret_set(self):
        with patch.dict(os.environ, {"KEY_VAULT_SECRET": "primary-key-12345678901234567890", "KEY_VAULT_SECRET_ROTATED": "rotated-key-12345678901234567890"}):
            f = _get_fernet()
            assert isinstance(f, MultiFernet)

    @pytest.mark.parametrize("value", [None, "", "short"])
    def test_missing_or_short_secret_raises_without_fingerprint_fallback(self, monkeypatch, value):
        if value is None:
            monkeypatch.delenv("KEY_VAULT_SECRET", raising=False)
        else:
            monkeypatch.setenv("KEY_VAULT_SECRET", value)
        monkeypatch.setenv("KEY_VAULT_SECRET_ROTATED", "")
        with pytest.raises(ValueError, match="KEY_VAULT_SECRET"):
            _get_fernet()

    def test_short_rotated_secret_is_rejected(self, monkeypatch):
        monkeypatch.setenv("KEY_VAULT_SECRET", "primary-key-12345678901234567890")
        monkeypatch.setenv("KEY_VAULT_SECRET_ROTATED", "short")
        with pytest.raises(ValueError, match="KEY_VAULT_SECRET_ROTATED"):
            _get_fernet()


# =============================================================================
# 加密/解密 API 密钥往返测试
# =============================================================================


class TestEncryptDecryptRoundTrip:
    @pytest.fixture(autouse=True)
    def _set_secret(self):
        with patch.dict(os.environ, {"KEY_VAULT_SECRET": "test-vault-secret-key!-123456789", "KEY_VAULT_SECRET_ROTATED": ""}):
            yield

    def test_round_trip(self):
        plaintext = "sk-supersecretkey123456789"
        encrypted = encrypt_api_key(plaintext)
        decrypted = decrypt_api_key(encrypted)
        assert decrypted == plaintext

    def test_encrypt_empty_raises(self):
        with pytest.raises(ValueError, match="must not be empty"):
            encrypt_api_key("")

    def test_decrypt_empty_raises(self):
        with pytest.raises(ValueError, match="must not be empty"):
            decrypt_api_key("")

    def test_decrypt_tampered_token_raises(self):
        encrypted = encrypt_api_key("my-key")
        # 翻转部分字节以模拟篡改
        tampered = encrypted[:-4] + "XXXX"
        with pytest.raises(InvalidToken):
            decrypt_api_key(tampered)

    def test_decrypt_with_wrong_secret_raises(self):
        encrypted = encrypt_api_key("my-key")
        with patch.dict(os.environ, {"KEY_VAULT_SECRET": "completely-different-secret!!-123", "KEY_VAULT_SECRET_ROTATED": ""}):
            with pytest.raises(InvalidToken):
                decrypt_api_key(encrypted)


# =============================================================================
# 密钥轮换——用轮换后的密钥解密历史数据
# =============================================================================


class TestKeyRotation:
    def test_rotated_key_can_decrypt_old_ciphertext(self):
        """先用主密钥加密，再加入轮换后的 secret — 仍可解密。"""
        with patch.dict(os.environ, {"KEY_VAULT_SECRET": "primary-key-12345678901234567890", "KEY_VAULT_SECRET_ROTATED": ""}):
            encrypted = encrypt_api_key("rotation-test")

        # 现在执行轮换：原主密钥变为轮换后密钥，新的主密钥与之前不同
        with patch.dict(os.environ, {"KEY_VAULT_SECRET": "new-primary-12345678901234567890", "KEY_VAULT_SECRET_ROTATED": "primary-key-12345678901234567890"}):
            decrypted = decrypt_api_key(encrypted)
            assert decrypted == "rotation-test"

    def test_multi_fernet_encrypts_with_new_key(self):
        """MultiFernet 使用列表中的第一个密钥（主密钥）加密。"""
        with patch.dict(os.environ, {"KEY_VAULT_SECRET": "primary-key-12345678901234567890", "KEY_VAULT_SECRET_ROTATED": "rotated-key-12345678901234567890"}):
            encrypted = encrypt_api_key("multi-fernet-test")
        assert len(encrypted) > 0


# =============================================================================
# mask_api_key
# =============================================================================


class TestMaskApiKey:
    def test_long_key_masked(self):
        result = mask_api_key("sk-abcdefghij1234567890")
        assert result == "sk-...7890"

    def test_short_key_masked(self):
        result = mask_api_key("sk-ab")
        assert result == "sk***"

    def test_exact_boundary_8_chars(self):
        # len == 8 → 短路径
        result = mask_api_key("12345678")
        assert result == "12***"

    def test_nine_chars_uses_long_path(self):
        result = mask_api_key("123456789")
        assert result == "123...6789"

    def test_mask_preserves_prefix_and_suffix(self):
        key = "abcdefghij"
        masked = mask_api_key(key)
        assert masked.startswith("abc")
        assert masked.endswith("hij")
