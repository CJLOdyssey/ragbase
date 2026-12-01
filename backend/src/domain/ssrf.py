"""统一的 URL 解析与 SSRF 校验。

所有 A/AAAA 答案都必须是全局可路由地址。校验结果还用于 HTTP
连接层：连接时重新解析，并只把已校验的 IP 字面量交给 socket，
避免 DNS rebinding。传输层无关，失败统一抛出 ``ValueError``。
"""

from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlsplit

IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address


def resolve_public_ips(hostname: str) -> list[IPAddress]:
    """解析全部 A/AAAA 地址；任一非全局地址即拒绝整个主机。"""
    if not hostname:
        raise ValueError("链接缺少主机名")
    try:
        literal = ipaddress.ip_address(hostname)
    except ValueError:
        try:
            answers = socket.getaddrinfo(
                hostname,
                None,
                family=socket.AF_UNSPEC,
                type=socket.SOCK_STREAM,
            )
        except OSError:
            raise ValueError(f"无法解析链接域名: {hostname}") from None
        addresses: list[IPAddress] = []
        for family, _, _, _, sockaddr in answers:
            if family not in (socket.AF_INET, socket.AF_INET6):
                continue
            try:
                addresses.append(ipaddress.ip_address(sockaddr[0]))
            except ValueError:
                raise ValueError(f"无法解析链接域名: {hostname}") from None
    else:
        addresses = [literal]

    if not addresses:
        raise ValueError(f"无法解析链接域名: {hostname}")
    if any(_is_non_global(address) for address in addresses):
        raise ValueError("不允许连接内网或非公网地址")
    return addresses


def _is_non_global(address: IPAddress) -> bool:
    """Python 的 is_global 已覆盖私网、回环、链路本地、CGNAT 等。"""
    if isinstance(address, ipaddress.IPv6Address) and address.ipv4_mapped is not None:
        address = address.ipv4_mapped
    return not address.is_global


def is_private_host(host_ip: IPAddress) -> bool:
    """兼容旧调用名：非全局地址均视为不可请求。"""
    return _is_non_global(host_ip)


def validate_public_host(hostname: str) -> None:
    """校验主机全部 DNS 答案均为公网地址。"""
    resolve_public_ips(hostname)


def validate_public_url(url: str) -> None:
    """拒绝 userinfo、非法端口、非 HTTP(S) 及非公网主机。"""
    try:
        parsed = urlsplit(url)
        hostname = parsed.hostname
        port = parsed.port
    except (TypeError, ValueError):
        raise ValueError("链接格式或端口非法") from None

    if parsed.scheme.lower() not in ("http", "https") or not hostname:
        raise ValueError("仅支持带主机名的 http/https 链接")
    if parsed.username is not None or parsed.password is not None:
        raise ValueError("链接不允许包含 userinfo")
    if port is not None and not 1 <= port <= 65535:
        raise ValueError("链接端口非法")
    # urlsplit 对尾部空端口返回 None；显式拒绝 example.com: 这类非法形式。
    host_port = parsed.netloc.rsplit("@", 1)[-1]
    if host_port.endswith(":"):
        raise ValueError("链接端口非法")

    validate_public_host(hostname)
