"""SSRF 主机校验 —— 供所有 URL 抓取调用点共用。

拒绝私有/回环/链路本地/保留/未指定/组播主机，使受用户影响的
URL 永远无法访问内部基础设施（RFC1918、云元数据 169.254.169.254、
localhost 服务）。

与传输层无关：主机被封锁时抛出 ``ValueError``，由各调用方
决定如何呈现失败（HTTP 错误还是软失败消息）。
"""

from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlparse


def resolve_host_ip(hostname: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address:
    """将主机名解析为 IP 地址，失败时抛出 ``ValueError``。"""
    try:
        return ipaddress.ip_address(hostname)
    except ValueError:
        try:
            return ipaddress.ip_address(socket.gethostbyname(hostname))
        except OSError:
            raise ValueError(f"无法解析链接域名: {hostname}") from None


def is_private_host(host_ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """当某个 IP 绝不应被服务端请求访问时为 True。"""
    return (
        host_ip.is_private
        or host_ip.is_loopback
        or host_ip.is_link_local
        or host_ip.is_reserved
        or host_ip.is_unspecified
        or host_ip.is_multicast
    )


def validate_public_host(hostname: str) -> None:
    """拒绝私有/回环/链路本地/保留主机（检查每一次重定向跳转）。

    主机被封锁或无法解析时，抛出带面向用户的中文消息的
    ``ValueError``。
    """
    host_ip = resolve_host_ip(hostname)
    if is_private_host(host_ip):
        raise ValueError("不允许连接内网地址")


def validate_public_url(url: str) -> None:
    """拒绝 URL 中的非 http(s) scheme 和私有主机。

    scheme 或主机被封锁时抛出 ``ValueError``。
    """
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("仅支持 http/https 链接")
    validate_public_host(parsed.hostname or "")
