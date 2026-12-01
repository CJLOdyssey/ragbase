"""S14: 统一 URL/DNS SSRF 校验测试。"""

import socket
from unittest.mock import patch

import pytest
from domain.ssrf import resolve_public_ips, validate_public_host, validate_public_url

pytestmark = pytest.mark.unit


def _addrinfo(ip: str, family: int = socket.AF_INET) -> tuple:
    sockaddr = (ip, 443) if family == socket.AF_INET else (ip, 443, 0, 0)
    return (family, socket.SOCK_STREAM, 6, "", sockaddr)


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1/",
        "http://10.0.0.1/",
        "http://169.254.169.254/latest/meta-data",
        "http://100.64.0.1/",
        "http://[::1]/",
        "http://[fe80::1]/",
        "http://[::ffff:127.0.0.1]/",
        "https://user:pass@example.com/",
        "ftp://example.com/file",
        "http://example.com:0/",
        "http://example.com:65536/",
        "http://example.com:not-a-port/",
        "http://example.com:/",
        "http:///missing-host",
    ],
)
def test_rejects_unsafe_url_shapes_without_network(url):
    with patch("domain.ssrf.socket.getaddrinfo") as dns:
        with pytest.raises(ValueError):
            validate_public_url(url)
    dns.assert_not_called()


@pytest.mark.parametrize("host", ["127.0.0.1", "10.1.2.3", "169.254.169.254", "100.64.0.1", "::1", "::ffff:127.0.0.1"])
def test_rejects_non_global_literals(host):
    with pytest.raises(ValueError):
        validate_public_host(host)


def test_mixed_dns_answers_reject_entire_host():
    with patch(
        "domain.ssrf.socket.getaddrinfo",
        return_value=[_addrinfo("93.184.216.34"), _addrinfo("10.0.0.8")],
    ):
        with pytest.raises(ValueError, match="内网|公网"):
            validate_public_host("example.com")


def test_mixed_ipv4_ipv6_dns_answers_reject_entire_host():
    with patch(
        "domain.ssrf.socket.getaddrinfo",
        return_value=[_addrinfo("93.184.216.34"), _addrinfo("::1", socket.AF_INET6)],
    ):
        with pytest.raises(ValueError):
            validate_public_host("example.com")


def test_public_dns_returns_all_addresses():
    with patch(
        "domain.ssrf.socket.getaddrinfo",
        return_value=[
            _addrinfo("93.184.216.34"),
            _addrinfo("2606:2800:220:1:248:1893:25c8:1946", socket.AF_INET6),
        ],
    ) as dns:
        assert [str(ip) for ip in resolve_public_ips("example.com")] == [
            "93.184.216.34",
            "2606:2800:220:1:248:1893:25c8:1946",
        ]
    assert dns.call_args.args[:2] == ("example.com", None)
    assert dns.call_args.kwargs["type"] == socket.SOCK_STREAM


def test_dns_failure_is_value_error():
    with patch("domain.ssrf.socket.getaddrinfo", side_effect=socket.gaierror("no dns")):
        with pytest.raises(ValueError, match="无法解析"):
            validate_public_host("does-not-exist.invalid")


def test_empty_dns_answers_are_rejected():
    with patch("domain.ssrf.socket.getaddrinfo", return_value=[]):
        with pytest.raises(ValueError):
            validate_public_host("example.com")


def test_accepts_public_url():
    validate_public_url("https://example.com:8443/path")
