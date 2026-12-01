import os
from unittest.mock import AsyncMock, MagicMock, patch

os.environ["EMAIL_BACKEND"] = "log"
os.environ["EMAIL_FROM"] = "test@example.com"
os.environ["EMAIL_SMTP_HOST"] = "smtp.test.com"
os.environ["EMAIL_SMTP_PORT"] = "587"
os.environ["EMAIL_SMTP_USER"] = "user"
os.environ["EMAIL_SMTP_PASSWORD"] = "pass"
os.environ["EMAIL_SMTP_TLS"] = "1"
os.environ["RESEND_API_KEY"] = "re_test_key"

import pytest
from services.email_service import (
    EmailSendError,
    LogMailer,
    ResendApiMailer,
    SmtpMailer,
    build_password_changed_email,
    build_reset_email,
    build_verification_email,
    send_email,
)


class TestBuildEmail:

    def test_build_verification_email(self):
        subject, html = build_verification_email("123456")
        assert "123456" in subject
        assert "123456" in html
        assert "验证码" in html

    def test_build_reset_email(self):
        subject, html = build_reset_email("654321")
        assert "654321" in html
        assert "密码重置" in subject
        assert "验证码" in html

    def test_build_password_changed_email(self):
        subject, html = build_password_changed_email()
        assert "密码已被修改" in subject
        assert "密码已被修改" in html

    def test_build_verification_email_ttl(self):
        subject, html = build_verification_email("000000", ttl_minutes=10)
        assert "000000" in html
        assert "10 分钟" in html

    def test_build_reset_email_ttl(self):
        subject, html = build_reset_email("111111", ttl_minutes=30)
        assert "111111" in html
        assert "30 分钟" in html


class TestLogMailer:

    def test_log_mailer_send(self):
        mailer = LogMailer()
        mailer.send("test@example.com", "Test Subject", "<p>Your code is 123456</p>")

    def test_log_mailer_no_code(self):
        mailer = LogMailer()
        mailer.send("test@example.com", "No Code", "<p>No digits here</p>")

    def test_structured_log_has_no_code(self):
        """结构化日志只记脱敏概要，验证码不得进入日志流。"""
        mailer = LogMailer()
        with patch("services.email_service.logger.info") as mock_info:
            mailer.send("test@example.com", "验证码 123456", "<p>Your code is 123456</p>")
        mock_info.assert_called_once()
        args = mock_info.call_args[0]
        assert "123456" not in " ".join(str(a) for a in args)
        assert "123456" not in str(mock_info.call_args)

    def test_code_echo_goes_to_stderr_only(self):
        """开发回显走 stderr，不污染 stdout 的日志流。"""
        mailer = LogMailer()
        with patch("services.email_service.logger.info"), patch("sys.stderr") as mock_err:
            mailer.send("test@example.com", "验证码 123456", "<p>Your code is 123456</p>")
        printed = " ".join(str(c) for c in mock_err.write.call_args_list)
        assert "123456" in printed

    def test_code_echo_can_be_disabled(self):
        """开关关闭时控制台不回显验证码。"""
        mailer = LogMailer()
        with (
            patch("services.email_service.EMAIL_DEV_SHOW_CODE", "0"),
            patch("services.email_service.logger.info"),
            patch("sys.stderr") as mock_err,
        ):
            mailer.send("test@example.com", "验证码 123456", "<p>Your code is 123456</p>")
        mock_err.write.assert_not_called()


class TestSmtpMailer:

    @pytest.mark.asyncio
    async def test_send_email_calls_smtp(self):
        mailer = SmtpMailer()
        with patch("services.email_service.SMTP_HOST", "smtp.test.com"), \
             patch("services.email_service.SMTP_USER", "user"), \
             patch("services.email_service.SMTP_PASSWORD", "pass"), \
             patch("services.email_service.smtplib.SMTP") as mock_smtp:
            instance = mock_smtp.return_value.__enter__.return_value
            await mailer.send("to@test.com", "Subj", "<p>Body</p>")
            instance.sendmail.assert_called_once()
            instance.starttls.assert_called_once()
            instance.login.assert_called_once_with("user", "pass")

    @pytest.mark.asyncio
    async def test_send_email_port_465(self):
        mailer = SmtpMailer()
        with patch("services.email_service.SMTP_PORT", 465), \
             patch("services.email_service.SMTP_HOST", "smtp.test.com"), \
             patch("services.email_service.SMTP_USER", "user"), \
             patch("services.email_service.SMTP_PASSWORD", "pass"), \
             patch("services.email_service.smtplib.SMTP_SSL") as mock_smtp_ssl:
            instance = mock_smtp_ssl.return_value.__enter__.return_value
            await mailer.send("to@test.com", "Subj", "<p>Body</p>")
            instance.sendmail.assert_called_once()


class TestResendApiMailer:

    @pytest.mark.asyncio
    async def test_send_via_resend(self):
        mailer = ResendApiMailer()
        with patch("services.email_service.urlopen") as mock_urlopen:
            mock_resp = MagicMock()
            mock_resp.read.return_value = b'{"id": "test-id"}'
            mock_urlopen.return_value = mock_resp
            await mailer.send("to@test.com", "Subj", "<p>Body</p>")
            mock_urlopen.assert_called_once()


class TestSendEmailTopLevel:

    @pytest.mark.asyncio
    async def test_send_email_log_backend(self):
        with patch("services.email_service.LogMailer.send", new_callable=MagicMock) as mock_send:
            await send_email("to@test.com", "Subj", "<p>Body</p>")
            mock_send.assert_called_once_with("to@test.com", "Subj", "<p>Body</p>")

    @pytest.mark.asyncio
    async def test_send_email_smtp_backend(self):
        with patch("services.email_service.EMAIL_BACKEND", "smtp"), \
             patch("services.email_service.SMTP_HOST", "smtp.test.com"):
            with patch("services.email_service.SmtpMailer.send", new_callable=AsyncMock) as mock_send:
                await send_email("to@test.com", "Subj", "<p>Body</p>")
                mock_send.assert_awaited_once_with("to@test.com", "Subj", "<p>Body</p>")

    @pytest.mark.asyncio
    async def test_send_email_resend_backend(self):
        with patch("services.email_service.EMAIL_BACKEND", "resend"), \
             patch("services.email_service.RESEND_API_KEY", "re_test"):
            with patch("services.email_service.ResendApiMailer.send", new_callable=AsyncMock) as mock_send:
                await send_email("to@test.com", "Subj", "<p>Body</p>")
                mock_send.assert_awaited_once_with("to@test.com", "Subj", "<p>Body</p>")

    @pytest.mark.asyncio
    async def test_send_email_smtp_failure_raises(self):
        # smtp 发送失败必须抛错（由路由转 503），不得静默降级为日志——
        # 否则用户收不到验证码却看到“已发送”。
        with patch("services.email_service.EMAIL_BACKEND", "smtp"), \
             patch("services.email_service.SMTP_HOST", "smtp.test.com"), \
             patch("services.email_service.SmtpMailer.send", new_callable=AsyncMock) as mock_smtp, \
             patch("services.email_service.logger.exception") as mock_log:
            mock_smtp.side_effect = Exception("SMTP error")
            with pytest.raises(EmailSendError):
                await send_email("to@test.com", "Subj", "<p>Body</p>")
        # 失败必须走 logger.exception（含堆栈），供集中日志采集与告警检索。
        mock_log.assert_called_once_with("[SMTP] Failed to send email")

    @pytest.mark.asyncio
    async def test_send_email_resend_failure_raises(self):
        with patch("services.email_service.EMAIL_BACKEND", "resend"), \
             patch("services.email_service.RESEND_API_KEY", "re_test"):
            with patch("services.email_service.ResendApiMailer.send", new_callable=AsyncMock) as mock_resend:
                mock_resend.side_effect = Exception("Resend error")
                with pytest.raises(EmailSendError):
                    await send_email("to@test.com", "Subj", "<p>Body</p>")

    @pytest.mark.asyncio
    async def test_send_email_smtp_missing_host_raises(self):
        with patch("services.email_service.EMAIL_BACKEND", "smtp"), \
             patch("services.email_service.SMTP_HOST", ""):
            with pytest.raises(EmailSendError):
                await send_email("to@test.com", "Subj", "<p>Body</p>")

    @pytest.mark.asyncio
    async def test_send_email_resend_missing_key_raises(self):
        with patch("services.email_service.EMAIL_BACKEND", "resend"), \
             patch("services.email_service.RESEND_API_KEY", ""):
            with pytest.raises(EmailSendError):
                await send_email("to@test.com", "Subj", "<p>Body</p>")

    @pytest.mark.asyncio
    async def test_send_email_unknown_backend_raises(self):
        with patch("services.email_service.EMAIL_BACKEND", "sendgrid"):
            with pytest.raises(EmailSendError):
                await send_email("to@test.com", "Subj", "<p>Body</p>")
