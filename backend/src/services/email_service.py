"""邮件发送抽象层，支持 SMTP / Resend API 后端及日志回退。"""

import asyncio
import json
import os
import re
import smtplib
import ssl
import sys
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from urllib.request import Request, urlopen

from core.infra.logging_config import get_logger

logger = get_logger(__name__)

EMAIL_BACKEND = os.environ.get("EMAIL_BACKEND", "log")

# 开发态是否把验证码回显到控制台。结构化日志（stdout）永远只记脱敏概要，
# 回显走 stderr 并由该开关控制；生产必须配置 smtp / resend 后端。
EMAIL_DEV_SHOW_CODE = os.environ.get("EMAIL_DEV_SHOW_CODE", "1")

RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "")
EMAIL_FROM = os.environ.get("EMAIL_FROM", "onboarding@resend.dev")

SMTP_HOST = os.environ.get("EMAIL_SMTP_HOST", "")
SMTP_PORT = int(os.environ.get("EMAIL_SMTP_PORT", "587"))
SMTP_USER = os.environ.get("EMAIL_SMTP_USER", "")
SMTP_PASSWORD = os.environ.get("EMAIL_SMTP_PASSWORD", "")
SMTP_USE_TLS = os.environ.get("EMAIL_SMTP_TLS", "1") == "1"


class EmailSendError(RuntimeError):
    """当配置了真实后端（smtp/resend）但发送失败时抛出。

    只有 ``EMAIL_BACKEND=log`` 才允许降级为输出到控制台。
    配置了真实后端时必须成功投递或显式暴露失败，因此对于用户
    收不到的邮件，API 绝不会报告发送成功。
    """


def _mask_email(email: str) -> str:
    """脱敏收件人地址，只保留首部少量字符与域名。"""
    name, _, domain = email.partition("@")
    if not domain:
        return "***"
    head = name[:2] if len(name) > 2 else name
    return f"{head}***@{domain}"


def _redact_codes(text: str) -> str:
    """把文本里的 6 位数字串替换为掩码，避免验证码进入日志。"""
    return re.sub(r"\d{6}", "******", text)


def _dev_show_code() -> bool:
    """开发态是否把验证码回显到控制台。"""
    return EMAIL_DEV_SHOW_CODE.strip().lower() not in {"0", "false", "no"}


class LogMailer:
    """开发用邮件发送器 —— 只把邮件概要写入日志。

    验证码属于一次性凭据，不进入结构化日志与可观测性事件流；
    需要在开发机上直接看到验证码时由 ``EMAIL_DEV_SHOW_CODE`` 开关控制，
    回显内容写到 stderr，不污染 stdout 的日志流。
    """

    def send(self, to: str, subject: str, html: str) -> None:
        """记录邮件概要；验证码仅在开关允许时回显到 stderr。"""
        code_match = re.search(r"(\d{6})", html)
        code = code_match.group(1) if code_match else ""
        logger.info(
            "[EMAIL] 已生成邮件 | to=%s | subject=%s",
            _mask_email(to),
            _redact_codes(subject),
        )
        if code and _dev_show_code():
            print(
                f"╔═══════════════════════════════════════\n"
                f"║ TO: {to}\n"
                f"║ SUBJECT: {subject}\n"
                f"║ CODE: {code}\n"
                f"╚═══════════════════════════════════════",
                file=sys.stderr,
            )


class SmtpMailer:
    """生产环境 SMTP 邮件发送器 —— 发送真实邮件。"""

    async def send(self, to: str, subject: str, html: str) -> None:
        """通过 SMTP 发送邮件（阻塞调用在工作线程中运行）。"""
        await asyncio.to_thread(self._send_sync, to, subject, html)

    def _send_sync(self, to: str, subject: str, html: str) -> None:
        """在线程池执行器中通过 SMTP 同步发送邮件。"""
        msg = MIMEMultipart("alternative")
        msg["From"] = EMAIL_FROM or SMTP_USER
        msg["To"] = to
        msg["Subject"] = subject
        msg.attach(MIMEText(html, "html", "utf-8"))

        ctx = ssl.create_default_context()
        if SMTP_PORT == 465:
            with smtplib.SMTP_SSL(SMTP_HOST, SMTP_PORT, context=ctx, timeout=15) as server:
                if SMTP_USER and SMTP_PASSWORD:
                    server.login(SMTP_USER, SMTP_PASSWORD)
                server.sendmail(msg["From"], to, msg.as_string())
        else:
            with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=15) as server:
                if SMTP_USE_TLS:
                    server.starttls(context=ctx)
                if SMTP_USER and SMTP_PASSWORD:
                    server.login(SMTP_USER, SMTP_PASSWORD)
                server.sendmail(msg["From"], to, msg.as_string())

        logger.info("[SMTP] Sent to=%s | subject=%s", to, subject)


class ResendApiMailer:
    """Resend HTTP API 邮件发送器 —— 无需域名即可使用 onboarding@resend.dev。"""

    async def send(self, to: str, subject: str, html: str) -> None:
        """通过 Resend HTTP API 发送邮件（阻塞调用在工作线程中运行）。"""
        await asyncio.to_thread(self._send_sync, to, subject, html)

    def _send_sync(self, to: str, subject: str, html: str) -> None:
        """在线程池中通过 Resend API 同步发送邮件。"""
        payload = json.dumps({"from": EMAIL_FROM, "to": to, "subject": subject, "html": html}).encode()
        req = Request(
            "https://api.resend.com/emails",
            data=payload,
            headers={
                "Authorization": f"Bearer {RESEND_API_KEY}",
                "Content-Type": "application/json",
                "User-Agent": "RagBase/1.0",
            },
        )
        resp = urlopen(req, timeout=15)  # nosec B310
        body = resp.read().decode()
        logger.info("[ResendAPI] Sent to=%s | subject=%s | response=%s", to, subject, body)


async def send_email(to: str, subject: str, html: str) -> None:
    """使用配置的后端发送邮件。

    ``log``（默认）将邮件打印到控制台，用于本地开发。``smtp``
    和 ``resend`` 会发送真实邮件，失败时（包括配置缺失）抛出
    ``EmailSendError``，而非静默回退到日志邮件发送器
    （后者曾导致 API 对未送达的验证码报告成功）。
    """
    if EMAIL_BACKEND == "smtp":
        if not SMTP_HOST:
            raise EmailSendError("EMAIL_BACKEND=smtp requires EMAIL_SMTP_HOST")
        try:
            await SmtpMailer().send(to, subject, html)
        except Exception as exc:
            logger.exception("[SMTP] Failed to send email")
            raise EmailSendError("SMTP send failed") from exc
        return
    if EMAIL_BACKEND == "resend":
        if not RESEND_API_KEY:
            raise EmailSendError("EMAIL_BACKEND=resend requires RESEND_API_KEY")
        try:
            await ResendApiMailer().send(to, subject, html)
        except Exception as exc:
            logger.exception("[ResendAPI] Failed to send email")
            raise EmailSendError("Resend API send failed") from exc
        return
    if EMAIL_BACKEND == "log":
        LogMailer().send(to, subject, html)
        return
    raise EmailSendError(f"Unknown EMAIL_BACKEND: {EMAIL_BACKEND!r} (expected log|smtp|resend)")


def build_verification_email(code: str, ttl_minutes: int = 5) -> tuple[str, str]:
    """构建包含数字验证码的验证邮件。"""
    subject = f"【RagBase】您的验证码是 {code}"
    html = f"""<p>您好，</p>
<p>您的邮箱验证码为：</p>
<h2 style="letter-spacing:8px;font-size:32px;text-align:center;">{code}</h2>
<p>验证码 {ttl_minutes} 分钟内有效，请勿泄露给他人。</p>
<p>如果这不是您本人的操作，请忽略此邮件。</p>"""
    return subject, html


def build_reset_email(code: str, ttl_minutes: int = 15) -> tuple[str, str]:
    """构建密码重置验证邮件。"""
    subject = "【RagBase】密码重置验证码"
    html = f"""<p>您好，</p>
<p>您的密码重置验证码为：</p>
<h2 style="letter-spacing:8px;font-size:32px;text-align:center;">{code}</h2>
<p>验证码 {ttl_minutes} 分钟内有效，请勿泄露给他人。</p>
<p>如果这不是您本人的操作，请忽略此邮件。</p>"""
    return subject, html


def build_password_changed_email() -> tuple[str, str]:
    """构建密码修改确认邮件。"""
    subject = "【RagBase】您的密码已被修改"
    html = """<p>您好，</p>
<p>您的账户密码已被修改。</p>
<p>如果这不是您本人的操作，请立即重置密码或联系管理员。</p>"""
    return subject, html
