"""One HTTPS request to a pinned public address. No proxies, credentials or redirects."""
import http.client
import ipaddress
import socket
import ssl
from urllib.parse import urlsplit
from safety import guard


def destination(url):
    parsed=urlsplit(url)
    if (parsed.scheme!="https" or not parsed.hostname or parsed.port not in (None,443)
            or "@" in parsed.netloc or parsed.fragment or "\\" in url or not url.isascii()
            or any(ord(c)<33 or ord(c)==127 for c in url)):
        raise ValueError("Use an exact public HTTPS address.")
    addresses=socket.getaddrinfo(parsed.hostname,443,type=socket.SOCK_STREAM)
    if not addresses:
        raise ValueError("No public address.")
    for _,_,_,_,address in addresses:
        ip=ipaddress.ip_address(address[0])
        if (not ip.is_global or ip.is_multicast or ip.is_reserved or ip.is_unspecified or
                (ip.version==6 and (ip.ipv4_mapped or ip.sixtofour or ip.teredo))):
            raise ValueError("Non-public destination refused.")
    return parsed,addresses[0]


class Pinned(http.client.HTTPSConnection):
    def connect(self):
        family,kind,protocol,_,address=self.destination
        raw=socket.socket(family,kind,protocol)
        try:
            raw.settimeout(8)
            guard()
            raw.connect(address)
            self.sock=self._context.wrap_socket(raw,server_hostname=self.host)
        except BaseException:
            raw.close()
            raise


def fetch(url):
    guard()
    parsed,address=destination(url)
    connection=Pinned(parsed.hostname,context=ssl.create_default_context(),timeout=8)
    connection.destination=address
    try:
        connection.connect()
        guard()
        path=(parsed.path or "/")+("?"+parsed.query if parsed.query else "")
        connection.request("GET",path,headers={"Accept":"text/html","Accept-Encoding":"identity"})
        response=connection.getresponse()
        if response.status!=200 or response.headers.get_content_type()!="text/html":
            raise ValueError("Redirect or unsupported response refused.")
        raw=response.read(1000001)
        if len(raw)>1000000:
            raise ValueError("Source too large.")
        return raw
    finally:
        connection.close()
