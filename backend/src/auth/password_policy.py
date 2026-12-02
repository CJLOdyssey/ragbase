"""注册和修改密码时的密码强度校验。"""

from dataclasses import dataclass
from enum import StrEnum

from core.error_codes import ErrorCode
from fastapi import HTTPException

__all__ = [
    "COMMON_PASSWORDS",
    "PasswordPolicy",
    "PasswordRule",
    "check_password",
    "password_policy_error",
    "policy",
    "validate_password",
]

COMMON_PASSWORDS = {
    # SecLists top-100 (2023) + 中文常见弱密码 — 与 HIBP 前 10 万重合度高
    "password", "123456", "123456789", "12345678", "12345", "1234567",
    "qwerty", "abc123", "password1", "qwerty123", "111111", "123123",
    "admin", "letmein", "welcome", "monkey", "dragon", "baseball",
    "football", "shadow", "master", "michael", "mustang", "superman",
    "batman", "freedom", "whatever", "trustno1", "passw0rd", "iloveyou",
    "sunshine", "princess", "football1", "charlie", "hunter", "ginger",
    "buster", "soccer", "harley", "george", "andrew", "joshua", "thomas",
    "anthony", "daniel", "matthew", "jordan", "tigger", "pepper", "loveme",
    "jennifer", "secret", "access", "pass", "starwars", "qazwsx",
    "zaq12wsx", "1qaz2wsx", "qwertyuiop", "asdfghjkl", "zxcvbnm",
    "11111111", "222222", "333333", "555555", "666666", "888888", "999999",
    "123321", "654321", "112233", "121212", "abcabc", "a1b2c3",
    "password123", "password1234", "password12", "p@ssw0rd", "passw0rd123",
    "admin123", "admin888", "admin666", "administrator", "root",
    "toor", "guest", "test", "test123", "demo", "demo123",
    "changeme", "default", "none", "unknown", "newuser", "login",
    # 中文常见弱密码
    "woaini", "woaini520", "aini1314", "5201314", "1314520", "woainima",
    "a123456", "a123456789", "qq123456", "taobao", "alipay", "weixin",
    "wang123", "zhang123", "li123456", "chen123", "liu123", "yang123",
    "woshishui", "nihao123", "zheshimima", "wojia123", "xiexie123",
}


@dataclass
class PasswordPolicy:
    """注册和修改密码时的密码强度要求。"""

    min_length: int = 8
    max_length: int = 128
    min_digits: int = 1
    min_lowercase: int = 1
    min_uppercase: int = 1
    min_special: int = 1
    special_chars: str = r"!@#$%^&*()_+\-=\[\]{}|;':\",./<>?~"


policy = PasswordPolicy()


class PasswordRule(StrEnum):
    """密码策略失败原因，供前端按规则翻译。"""

    TOO_SHORT = "TOO_SHORT"
    TOO_LONG = "TOO_LONG"
    TOO_COMMON = "TOO_COMMON"
    NEED_DIGIT = "NEED_DIGIT"
    NEED_LOWER = "NEED_LOWER"
    NEED_UPPER = "NEED_UPPER"
    NEED_SPECIAL = "NEED_SPECIAL"
    SAME_AS_OLD = "SAME_AS_OLD"


RULE_MESSAGES: dict[PasswordRule, str] = {
    PasswordRule.TOO_SHORT: f"密码长度不能少于 {policy.min_length} 位",
    PasswordRule.TOO_LONG: f"密码长度不能超过 {policy.max_length} 位",
    PasswordRule.TOO_COMMON: "此密码过于常见，请更换",
    PasswordRule.NEED_DIGIT: f"密码至少包含 {policy.min_digits} 个数字",
    PasswordRule.NEED_LOWER: f"密码至少包含 {policy.min_lowercase} 个小写字母",
    PasswordRule.NEED_UPPER: f"密码至少包含 {policy.min_uppercase} 个大写字母",
    PasswordRule.NEED_SPECIAL: f"密码至少包含 {policy.min_special} 个特殊字符",
    PasswordRule.SAME_AS_OLD: "新密码不能与旧密码相同",
}


def check_password(password: str) -> PasswordRule | None:
    """按配置策略返回失败规则，通过则返回 None。"""
    if len(password) < policy.min_length:
        return PasswordRule.TOO_SHORT
    if len(password) > policy.max_length:
        return PasswordRule.TOO_LONG
    if password.lower() in COMMON_PASSWORDS:
        return PasswordRule.TOO_COMMON
    if sum(c.isdigit() for c in password) < policy.min_digits:
        return PasswordRule.NEED_DIGIT
    if sum(c.islower() for c in password) < policy.min_lowercase:
        return PasswordRule.NEED_LOWER
    if sum(c.isupper() for c in password) < policy.min_uppercase:
        return PasswordRule.NEED_UPPER
    if sum(c in policy.special_chars for c in password) < policy.min_special:
        return PasswordRule.NEED_SPECIAL
    return None


def password_policy_error(rule: PasswordRule) -> HTTPException:
    """构造带规则标识的结构化错误，前端据此显示字段级提示。"""
    return HTTPException(
        status_code=400,
        detail={
            "error": {
                "code": ErrorCode.AUTH_PASSWORD_POLICY.value,
                "message": RULE_MESSAGES[rule],
                "rule": rule.value,
            },
        },
    )


def validate_password(password: str) -> str | None:
    """按配置的策略校验密码。

    校验失败返回错误信息字符串，通过则返回 None。
    """
    rule = check_password(password)
    if rule is None:
        return None
    return RULE_MESSAGES[rule]
