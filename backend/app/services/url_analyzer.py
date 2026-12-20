"""SSRF-safe article fetcher + extraction."""
from __future__ import annotations
import ipaddress, re, socket
from urllib.parse import urljoin, urlparse
import httpx
from bs4 import BeautifulSoup

BLOCKED_HOSTS = {"localhost","metadata.google.internal"}
MAX_BYTES = 2*1024*1024

def is_blocked_ip(ip: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return True
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        addr = addr.ipv4_mapped
    return bool(
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_reserved
        or addr.is_multicast
        or addr.is_unspecified
    )


def assert_url_allowed(url: str, *, allow_localhost: bool = False) -> str:
    p = urlparse(url)
    if p.scheme not in ("http", "https"):
        raise ValueError("Only http/https URLs are allowed")
    host = (p.hostname or "").lower().strip("[]")
    if allow_localhost and host in {"localhost", "127.0.0.1", "::1"}:
        return url
    if not host or host in BLOCKED_HOSTS or host.endswith(".local") or host.endswith(".internal"):
        raise ValueError("Blocked host")
    # IP literal fast path
    try:
        ipaddress.ip_address(host)
        if is_blocked_ip(host):
            raise ValueError("Blocked private/reserved IP")
        return url
    except ValueError as e:
        if "Blocked" in str(e):
            raise
    # DNS resolution check
    try:
        infos = socket.getaddrinfo(host, None, proto=socket.IPPROTO_TCP)
    except Exception as e:
        raise ValueError(f"Cannot resolve host: {host}") from e
    for info in infos:
        ip = str(info[4][0])
        if is_blocked_ip(ip):
            raise ValueError("Blocked host resolves to private/reserved IP")
    return url

def fetch_article(url: str) -> dict:
    # Manual redirect handling: EVERY hop (incl. relative->absolute) is
    # re-validated by assert_url_allowed before following (QA sweep fix;
    # blanket follow_redirects=True allowed redirect-to-private-IP SSRF).
    headers={"User-Agent":"BaitLens/1.0 (+research; headline integrity)"}
    current = assert_url_allowed(url)
    with httpx.Client(timeout=8.0, follow_redirects=False, headers=headers) as client:
        for _hop in range(6):
            with client.stream("GET", current) as r:
                if r.status_code in (301, 302, 303, 307, 308):
                    loc = r.headers.get("location") if hasattr(r, "headers") else None
                    if not loc: raise ValueError(f"Upstream returned HTTP {r.status_code} without Location")
                    current = assert_url_allowed(urljoin(current, loc))
                    continue
                if r.status_code >= 400: raise ValueError(f"Upstream returned HTTP {r.status_code}")
                chunks=[]; total=0
                for chunk in r.iter_bytes():
                    total+=len(chunk)
                    if total>MAX_BYTES: break
                    chunks.append(chunk)
                html=b"".join(chunks).decode("utf-8","ignore")
                return extract_article(html, current)
    raise ValueError("Too many redirects")

def extract_article(html: str, url: str = "") -> dict:
    soup=BeautifulSoup(html, "lxml")
    def meta(name, prop=None):
        tag=soup.find("meta", attrs={"property":prop} if prop else {"name":name}) or soup.find("meta", attrs={"name":name})
        return tag.get("content","").strip() if tag and tag.get("content") else ""
    title=meta(None,"og:title") or (soup.title.string.strip() if soup.title and soup.title.string else "")
    desc=meta("description") or meta(None,"og:description")
    image=meta(None,"og:image")
    paras=[]
    for p in soup.find_all("p"):
        txt=re.sub(r"\s+"," ",p.get_text()).strip()
        if len(txt)>=40: paras.append(txt)
    article=soup.find("article")
    if article:
        ap=[re.sub(r"\s+"," ",x.get_text()).strip() for x in article.find_all("p") if len(x.get_text().strip())>=40]
        if len(ap)>=2: paras=ap
    body="\n\n".join(paras[:30])
    return {"url":url,"title":title,"description":desc,"image":image,"body":body,"paragraphs":paras}
