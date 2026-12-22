"""Indigenous research engine: DuckDuckGo live search + autonomous web scraper.

Built in-house on httpx + the standard-library HTML parser (no third-party scraping service).

Safety properties:
- SSRF guard: only http/https; hostnames are resolved and any private, loopback, link-local,
  multicast, reserved or unspecified address is rejected. Redirects are validated hop by hop.
- Politeness: robots.txt is fetched and obeyed per host; requests are spaced out; HTML only,
  responses are size-capped and time-limited.
- Budgets: depth <= 2, pages <= 10, seeds <= 5, response text is truncated before storing.
- Everything is in-process memory (single worker) with a per-user job limit; jobs and pages
  are only visible to the user who started them.
"""
from __future__ import annotations

import html as html_lib
import ipaddress
import re
import socket
import threading
import time
import urllib.robotparser
import uuid
from collections import deque
from html.parser import HTMLParser
from typing import Any
from urllib.parse import parse_qs, quote_plus, urljoin, urlparse, urlunparse

import httpx

UA = "SamhitaResearchBot/1.0 (+local legal workspace; polite crawler)"
MAX_SEEDS = 5
MAX_DEPTH = 2
MAX_PAGES = 10
MAX_TOPIC = 160
MAX_URL = 500
FETCH_TIMEOUT = 8.0
MAX_BYTES = 1_500_000
STORE_TEXT = 4000
POLITE_DELAY = 0.35
MAX_JOBS = 120
MAX_RUNNING_PER_USER = 2
LIBRARY_DOMAINS = (
    # Indian legal sources
    "indiankanoon.org", "indiacode.nic.in", "sci.gov.in", "main.sci.gov.in", "ecourts.gov.in",
    "legislative.gov.in", "lawcommissionofindia.nic.in", "njdg.ecourts.gov.in", "nalsa.gov.in",
    "nhrc.nic.in", "prsindia.org", "sansad.in", "mea.gov.in", "clpr.org.in", "indlaw.com",
    # International legal sources
    "courtlistener.com", "worldlii.org", "bailii.org", "austlii.edu.au", "canlii.org",
    "law.cornell.edu", "legal.un.org", "icj-cij.org", "hudoc.echr.coe.int", "eur-lex.europa.eu",
    "wipo.int", "wto.org", "uncitral.un.org", "refworld.org", "case.law",
    # Open book/archive libraries
    "archive.org", "openlibrary.org", "gutenberg.org", "wikisource.org", "wikibooks.org",
    "loc.gov", "worldcat.org", "doaj.org", "arxiv.org", "jstor.org", "ssrn.com",
)

# Publicly available legal databases, weighted 70% Indian / 30% international. Every entry is a
# legitimate public source (no shadow libraries). `search` builds a site-scoped query link.
LEGAL_LIBRARIES: list[dict[str, str]] = [
    {"name": "Indian Kanoon", "region": "India", "url": "https://indiankanoon.org/",
     "search": "https://indiankanoon.org/search/?formInput={q}", "note": "Supreme Court, High Courts and tribunal judgments"},
    {"name": "Supreme Court of India", "region": "India", "url": "https://www.sci.gov.in/",
     "search": "https://www.sci.gov.in/?s={q}", "note": "Official judgments, orders and cause lists"},
    {"name": "India Code", "region": "India", "url": "https://www.indiacode.nic.in/",
     "search": "https://www.indiacode.nic.in/simple-search?query={q}", "note": "Central and State legislations"},
    {"name": "eCourts Services", "region": "India", "url": "https://www.ecourts.gov.in/",
     "search": "https://www.ecourts.gov.in/", "note": "Case status and court orders across districts"},
    {"name": "Legislative Department", "region": "India", "url": "https://www.legislative.gov.in/",
     "search": "https://www.legislative.gov.in/", "note": "Acts, Bills, rules and official gazette records"},
    {"name": "National Judicial Data Grid", "region": "India", "url": "https://njdg.ecourts.gov.in/",
     "search": "https://njdg.ecourts.gov.in/", "note": "Pending-case statistics for Indian courts"},
    {"name": "Law Commission of India", "region": "India", "url": "https://lawcommissionofindia.nic.in/",
     "search": "https://lawcommissionofindia.nic.in/", "note": "Law reform reports and consultation papers"},
    {"name": "NHRC India", "region": "India", "url": "https://nhrc.nic.in/",
     "search": "https://nhrc.nic.in/?s={q}", "note": "Human-rights complaints, orders and reports"},
    {"name": "PRS Legislative Research", "region": "India", "url": "https://prsindia.org/",
     "search": "https://prsindia.org/search?q={q}", "note": "Bill summaries and parliamentary analysis"},
    {"name": "Sansad (Parliament of India)", "region": "India", "url": "https://sansad.in/",
     "search": "https://sansad.in/", "note": "Debates, questions and committee reports"},
    {"name": "NALSA", "region": "India", "url": "https://nalsa.gov.in/",
     "search": "https://nalsa.gov.in/", "note": "Legal-services authorities and schemes"},
    {"name": "Ministry of External Affairs", "region": "India", "url": "https://www.mea.gov.in/",
     "search": "https://www.mea.gov.in/", "note": "Treaties, bilateral documents and notifications"},
    {"name": "Open Library — Indian law", "region": "India", "url": "https://openlibrary.org/",
     "search": "https://openlibrary.org/search?q={q}+law+India", "note": "Digitised Indian legal treatises and reports"},
    {"name": "Internet Archive — India law", "region": "India", "url": "https://archive.org/",
     "search": "https://archive.org/search?query={q}+India+law", "note": "Scanned Indian law reports and commentaries"},
    {"name": "CourtListener (RECAP / opinions)", "region": "International", "url": "https://www.courtlistener.com/",
     "search": "https://www.courtlistener.com/?q={q}", "note": "US federal and state opinions, PACER dockets"},
    {"name": "WorldLII", "region": "International", "url": "https://www.worldlii.org/",
     "search": "https://www.worldlii.org/cgi-bin/sinosrch.cgi?query={q}", "note": "Legal information institutes worldwide"},
    {"name": "BAILII", "region": "International", "url": "https://www.bailii.org/",
     "search": "https://www.bailii.org/cgi-bin/lucy_search_1.cgi?query={q}", "note": "UK and Irish case law and legislation"},
    {"name": "AustLII", "region": "International", "url": "https://www.austlii.edu.au/",
     "search": "https://www.austlii.edu.au/cgi-bin/sinosrch.cgi?query={q}", "note": "Australian case law and statutes"},
    {"name": "CanLII", "region": "International", "url": "https://www.canlii.org/",
     "search": "https://www.canlii.org/en/#search/text={q}", "note": "Canadian court decisions and legislation"},
    {"name": "Cornell LII", "region": "International", "url": "https://www.law.cornell.edu/",
     "search": "https://www.law.cornell.edu/search?query={q}", "note": "US Code, CFR and legal encyclopedia"},
]


def library_collections(query: str, limit: int = 10) -> list[dict[str, str]]:
    """Return search links for public legal libraries, weighted 70% Indian / 30% international."""
    encoded = quote_plus(query or "")
    indian = [x for x in LEGAL_LIBRARIES if x["region"] == "India"]
    intl = [x for x in LEGAL_LIBRARIES if x["region"] != "India"]
    # Pick 7 Indian and 3 international links per page (70/30).
    picked = indian[:7] + intl[:3]
    if limit and limit < len(picked):
        picked = picked[:limit]
    return [{
        "name": x["name"],
        "region": x["region"],
        "url": x["search"].format(q=encoded),
        "search": x["search"].format(q=encoded),
        "website": x["url"],
        "note": x["note"],
    } for x in picked]


class ResearchError(Exception):
    def __init__(self, code: str, status: int, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.status = status
        self.message = message


# ---- URL safety -------------------------------------------------------------

def _forbidden_ip(ip_str: str) -> bool:
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return True
    return bool(ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast
                or ip.is_reserved or ip.is_unspecified or getattr(ip, "is_site_local", False))


def validate_url(url: str) -> str:
    """Return a normalised URL or raise ResearchError if it is unsafe/invalid."""
    if not isinstance(url, str) or not url.strip():
        raise ResearchError("URL_INVALID", 400, "URL is required")
    url = url.strip()
    if len(url) > MAX_URL:
        raise ResearchError("URL_INVALID", 400, "URL is too long")
    try:
        p = urlparse(url)
    except ValueError:
        raise ResearchError("URL_INVALID", 400, "URL could not be parsed")
    if p.scheme not in ("http", "https"):
        raise ResearchError("URL_BLOCKED", 400, "Only http and https URLs are allowed")
    host = (p.hostname or "").strip().lower()
    if not host or host in ("localhost", "localhost.localdomain") or host.endswith(".local") or host.endswith(".internal"):
        raise ResearchError("URL_BLOCKED", 400, "Local and internal hosts are not allowed")
    try:
        infos = socket.getaddrinfo(host, p.port or (443 if p.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        raise ResearchError("URL_UNRESOLVED", 400, "The host name could not be resolved")
    for info in infos:
        addr = info[4][0]
        if _forbidden_ip(addr):
            raise ResearchError("URL_BLOCKED", 400, "Private, loopback and reserved addresses are not allowed")
    # Drop fragments; keep the rest.
    return urlunparse((p.scheme, p.netloc, p.path or "/", "", p.query, ""))


# ---- HTML parsing -----------------------------------------------------------

class _PageParser(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "template", "iframe", "nav", "footer"}
    BLOCK = {"p", "div", "section", "article", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "br", "blockquote"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.title = ""
        self._in_title = False
        self._skip_depth = 0
        self._text: list[str] = []
        self._links: list[tuple[str, str]] = []
        self._href: str | None = None
        self._anchor: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        if tag == "title":
            self._in_title = True
        if tag in self.SKIP:
            self._skip_depth += 1
            return
        if tag == "a":
            href = dict(attrs).get("href")
            if href:
                self._href = href
                self._anchor = []
        if tag in self.BLOCK:
            self._text.append("\n")

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag == "title":
            self._in_title = False
        if tag in self.SKIP:
            if self._skip_depth:
                self._skip_depth -= 1
            return
        if tag == "a" and self._href:
            self._links.append((self._href, " ".join("".join(self._anchor).split())))
            self._href = None
            self._anchor = []
        if tag in self.BLOCK:
            self._text.append("\n")

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title += data
        if self._skip_depth:
            return
        self._text.append(data)
        if self._href is not None:
            self._anchor.append(data)

    def result(self) -> tuple[str, str, list[tuple[str, str]]]:
        text = " ".join(" ".join(self._text).split())
        return " ".join(self.title.split()), text, self._links


def _parse_page(html: str) -> tuple[str, str, list[tuple[str, str]]]:
    p = _PageParser()
    try:
        p.feed(html)
        p.close()
    except Exception:
        pass
    return p.result()


class _DDGParser(HTMLParser):
    """Parses DuckDuckGo HTML/Lite result markup (result__a + result__snippet)."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.results: list[dict[str, str]] = []
        self._cur: dict[str, str] | None = None
        self._field: str | None = None
        self._buf: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag != "a":
            if self._cur is not None and tag in ("div", "td", "span") and self._field == "snippet":
                self._field = None
            return
        a = dict(attrs)
        cls = a.get("class") or ""
        href = a.get("href") or ""
        if "result__a" in cls or (cls == "result-link" and href):
            self._cur = {"title": "", "url": href, "snippet": ""}
            self._buf = []
            self._field = "title"
        elif "result__snippet" in cls and self.results:
            self._field = "snippet"
            self._buf = []
            self._cur = self.results[-1]

    def handle_endtag(self, tag: str) -> None:
        if tag == "a" and self._cur is not None and self._field:
            val = " ".join("".join(self._buf).split())
            if self._field == "title":
                self._cur["title"] = val or self._cur.get("title", "")
                if self._cur not in self.results:
                    self.results.append(self._cur)
                self._cur = None
            elif self._field == "snippet":
                self._cur["snippet"] = val
                self._cur = None
            self._field = None

    def handle_data(self, data: str) -> None:
        if self._field:
            self._buf.append(data)


def _decode_ddg_url(href: str) -> str:
    if href.startswith("//"):
        href = "https:" + href
    try:
        p = urlparse(href)
        if "duckduckgo.com" in (p.hostname or "") and p.path.startswith("/l/"):
            q = parse_qs(p.query).get("uddg")
            if q:
                return q[0]
        if p.path.startswith("/l/") and "uddg=" in href:
            from urllib.parse import unquote
            m = re.search(r"uddg=([^&]+)", href)
            if m:
                return unquote(m.group(1))
    except Exception:
        pass
    return href


def parse_ddg_html(html: str, limit: int = 10) -> list[dict[str, Any]]:
    p = _DDGParser()
    try:
        p.feed(html)
        p.close()
    except Exception:
        pass
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for r in p.results:
        url = _decode_ddg_url(html_lib.unescape(r.get("url") or ""))
        if not url or not r.get("title") or url in seen:
            continue
        seen.add(url)
        out.append({"title": r["title"], "url": url, "snippet": r.get("snippet", ""), "kind": "organic",
                    "source": "DuckDuckGo"})
        if len(out) >= limit:
            break
    return out


# ---- safe HTTP fetch --------------------------------------------------------

def _safe_get(url: str, timeout: float = FETCH_TIMEOUT) -> tuple[str, int, str, str]:
    """GET with SSRF validation on every redirect. Returns (final_url, status, content_type, text)."""
    current = url
    headers = {"User-Agent": UA, "Accept": "text/html,application/xhtml+xml,text/plain;q=0.8,*/*;q=0.1",
               "Accept-Language": "en-US,en;q=0.7"}
    with httpx.Client(timeout=timeout, follow_redirects=False, headers=headers) as client:
        for _ in range(4):
            safe = validate_url(current)
            with client.stream("GET", safe) as res:
                if res.status_code in (301, 302, 303, 307, 308):
                    loc = res.headers.get("location")
                    if not loc:
                        return safe, res.status_code, res.headers.get("content-type", ""), ""
                    current = urljoin(safe, loc)
                    continue
                ctype = (res.headers.get("content-type") or "").split(";")[0].strip().lower()
                if ctype and not (ctype.startswith("text/") or ctype in ("application/xhtml+xml", "application/xml", "application/json")):
                    return safe, res.status_code, ctype, ""
                chunks = []
                total = 0
                for chunk in res.iter_bytes():
                    chunks.append(chunk)
                    total += len(chunk)
                    if total >= MAX_BYTES:
                        break
                raw = b"".join(chunks)[:MAX_BYTES]
                enc = res.encoding or "utf-8"
                try:
                    text = raw.decode(enc, errors="replace")
                except LookupError:
                    text = raw.decode("utf-8", errors="replace")
                return safe, res.status_code, ctype, text
    raise ResearchError("TOO_MANY_REDIRECTS", 400, "Too many redirects")


# ---- DuckDuckGo live search -------------------------------------------------

def _norm_results_from_ia(query: str, data: dict[str, Any], limit: int) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    seen: set[str] = set()

    def add(title: str, url: str, snippet: str, kind: str) -> None:
        url = (url or "").strip()
        if not url.startswith(("http://", "https://")) or url in seen:
            return
        seen.add(url)
        out.append({"title": " ".join((title or query).split())[:180], "url": url,
                    "snippet": " ".join((snippet or "").split())[:420], "kind": kind, "source": "DuckDuckGo"})

    if data.get("AbstractText") and data.get("AbstractURL"):
        add(data.get("Heading") or query, data["AbstractURL"], data["AbstractText"], "answer")
    if data.get("Answer"):
        add(f"Answer: {query}", data.get("AbstractURL") or f"https://duckduckgo.com/?q={query}", str(data["Answer"]), "answer")
    for r in data.get("Results") or []:
        if isinstance(r, dict):
            add(r.get("Text", ""), r.get("FirstURL", ""), r.get("Text", ""), "result")
    for item in data.get("RelatedTopics") or []:
        if not isinstance(item, dict):
            continue
        if "Topics" in item:
            for sub in item.get("Topics") or []:
                if isinstance(sub, dict):
                    text = sub.get("Text", "")
                    parts = text.split(" - ", 1)
                    add(parts[0] if len(parts) > 1 else text, sub.get("FirstURL", ""),
                        parts[1] if len(parts) > 1 else "", "related")
        else:
            text = item.get("Text", "")
            parts = text.split(" - ", 1)
            add(parts[0] if len(parts) > 1 else text, item.get("FirstURL", ""),
                parts[1] if len(parts) > 1 else "", "related")
        if len(out) >= limit:
            break
    # DuckDuckGo topic links are DDG redirect pages; expose the query target as well.
    return out[:limit]


def parse_news_rss(xml: str, limit: int = 10) -> list[dict[str, Any]]:
    """Parse Google News RSS items into search-like results."""
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    items: list[tuple[str, str, str, str]] = []
    try:
        import xml.etree.ElementTree as ET
        root = ET.fromstring(xml)
        for item in root.iter("item"):
            title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            desc = (item.findtext("description") or "").strip()
            pub = (item.findtext("pubDate") or "").strip()
            items.append((title, link, desc, pub))
    except Exception:
        for block in re.findall(r"<item>(.*?)</item>", xml, re.S):
            def _pick(tag: str) -> str:
                m = re.search(rf"<{tag}>(.*?)</{tag}>", block, re.S)
                if not m:
                    return ""
                txt = html_lib.unescape(m.group(1))
                txt = re.sub(r"<!\[CDATA\[(.*?)\]\]>", r"\1", txt)
                return re.sub(r"<[^>]+>", " ", txt).strip()
            items.append((_pick("title"), _pick("link"), _pick("description"), _pick("pubDate")))
    for title, link, desc, pub in items:
        if not title or not link.startswith(("http://", "https://")) or link in seen:
            continue
        seen.add(link)
        # Google News descriptions just repeat the headline; the publication date is more useful.
        snippet = " ".join(pub.split())
        out.append({"title": title[:200], "url": link, "snippet": snippet[:360], "kind": "news", "source": "Google News"})
        if len(out) >= limit:
            break
    return out


def ddg_search(query: str, scope: str = "web", limit: int = 10) -> dict[str, Any]:
    q = " ".join((query or "").split())
    if not q:
        raise ResearchError("QUERY_REQUIRED", 400, "Search query is required")
    if len(q) > 200:
        raise ResearchError("QUERY_TOO_LONG", 400, "Search query must be at most 200 characters")
    if scope not in ("web", "library"):
        scope = "web"
    limit = max(1, min(int(limit or 10), 15))
    search_q = q
    if scope == "library":
        search_q = f"{q} (site:archive.org OR site:openlibrary.org OR site:gutenberg.org OR site:wikisource.org OR site:loc.gov OR site:indiankanoon.org)"
    headers = {"User-Agent": UA, "Accept": "text/html,application/xhtml+xml", "Accept-Language": "en-US,en;q=0.7"}
    results: list[dict[str, Any]] = []
    notice: str | None = None
    # 1) DuckDuckGo HTML endpoint (organic results).
    try:
        with httpx.Client(timeout=FETCH_TIMEOUT, follow_redirects=True, headers=headers) as client:
            res = client.get("https://html.duckduckgo.com/html/", params={"q": search_q, "kl": "wt-wt"})
            if res.status_code == 200 and "anomaly" not in res.text.lower():
                results = parse_ddg_html(res.text, limit=limit)
    except Exception:
        pass
    # 2) Fallback: official DuckDuckGo Instant Answer JSON API.
    if not results:
        try:
            # The Instant Answer API may answer 202 with a valid JSON body for
            # non-browser user agents, so accept both 200 and 202 and parse the JSON.
            browser_ua = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
                          "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")
            with httpx.Client(timeout=FETCH_TIMEOUT, follow_redirects=True,
                              headers={"User-Agent": browser_ua, "Accept": "application/json"}) as client:
                res = client.get("https://api.duckduckgo.com/", params={
                    "q": q, "format": "json", "no_html": 1, "skip_disambig": 1, "t": "samhita-research",
                })
                data = None
                if res.status_code in (200, 202):
                    try:
                        data = res.json()
                    except Exception:
                        data = None
                if isinstance(data, dict):
                    results = _norm_results_from_ia(q, data, limit)
                    if results:
                        notice = "Live DuckDuckGo Instant Answer results (web results endpoint was busy)."
        except Exception:
            notice = "DuckDuckGo did not respond. Try again shortly."
    # 3) Fallback for web scope: Google News RSS gives current, date-stamped sources when
    #    DuckDuckGo's web endpoint is busy or rate-limiting this network.
    if not results and scope == "web":
        try:
            with httpx.Client(timeout=FETCH_TIMEOUT, follow_redirects=True, headers=headers) as client:
                res = client.get("https://news.google.com/rss/search", params={
                    "q": q, "hl": "en-IN", "gl": "IN", "ceid": "IN:en",
                })
                if res.status_code == 200:
                    results = parse_news_rss(res.text, limit=limit)
                    if results:
                        notice = "Live news results via Google News RSS (DuckDuckGo web results were busy)."
        except Exception:
            pass
    if scope == "library" and results:
        def _is_library(u: str) -> bool:
            host = (urlparse(u).hostname or "").lower()
            return any(host == d or host.endswith("." + d) for d in LIBRARY_DOMAINS)
        filtered = [r for r in results if _is_library(r["url"])]
        if filtered:
            results = filtered
        else:
            # Keep live results but point the user to the open library collections too.
            notice = (notice + " " if notice else "") + "No open-library domain matched exactly; showing live DuckDuckGo results and open collections."
    encoded = quote_plus(q)
    return {"query": q, "scope": scope, "engine": "DuckDuckGo", "results": results[:limit],
            "count": len(results[:limit]), "notice": notice,
            "library_collections": library_collections(q) if scope == "library" else [],
            }


# ---- Autonomous scraper -----------------------------------------------------

def _keywords(text: str) -> list[str]:
    stop = {"the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "not",
            "but", "you", "your", "all", "can", "will", "shall", "may", "its", "their", "into", "about", "which",
            "there", "what", "when", "where", "who", "how", "why", "www", "http", "https", "com", "org", "net"}
    return [w for w in re.findall(r"[a-zA-Z]{3,}", (text or "").lower()) if w not in stop][:80]


def _relevance(text: str, terms: list[str]) -> float:
    if not terms:
        return 0.0
    low = text.lower()
    hits = sum(1 for t in terms if t in low)
    return round(hits / len(terms), 3)


def _same_host(a: str, b: str) -> bool:
    ha = (urlparse(a).hostname or "").lower().removeprefix("www.")
    hb = (urlparse(b).hostname or "").lower().removeprefix("www.")
    return ha == hb


def _iso(ts: float | None) -> str | None:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ts)) if ts else None


class ResearchStore:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.jobs: dict[str, dict[str, Any]] = {}
        self._cancel: set[str] = set()
        self._robots: dict[str, urllib.robotparser.RobotFileParser | None] = {}

    # ---- robots ------------------------------------------------------------
    def robots_allowed(self, url: str) -> bool:
        p = urlparse(url)
        host = f"{p.scheme}://{p.netloc}"
        with self._lock:
            cached = self._robots.get(host, "__miss__")
        if cached == "__miss__":
            rp: urllib.robotparser.RobotFileParser | None = urllib.robotparser.RobotFileParser()
            rp.parse([])  # explicit empty ruleset => allow all (an unparsed parser denies everything)
            try:
                _, status, ctype, text = _safe_get(f"{host}/robots.txt", timeout=5.0)
                if status == 200 and text and ("text" in ctype or not ctype):
                    rp.parse(text.splitlines())
                elif status in (401, 403):
                    rp = None  # treat as disallow
                else:
                    rp = urllib.robotparser.RobotFileParser()  # missing robots.txt => allow all
                    rp.parse([])
            except Exception:
                rp = urllib.robotparser.RobotFileParser()
                rp.parse([])
            with self._lock:
                self._robots[host] = rp
            cached = rp
        if cached is None:
            return False
        try:
            return cached.can_fetch(UA, url)
        except Exception:
            return True

    # ---- jobs --------------------------------------------------------------
    def _public(self, job: dict[str, Any], full: bool = False) -> dict[str, Any]:
        out = {k: v for k, v in job.items() if k not in ("pages",)}
        pages = job.get("pages", [])
        out["page_count"] = len(pages)
        out["word_total"] = sum(p.get("word_count", 0) for p in pages)
        if full:
            out["pages"] = [{k: v for k, v in p.items() if k != "full_text"} for p in pages]
        else:
            out["pages"] = [{k: v for k, v in p.items() if k not in ("full_text", "links")} for p in pages[:3]]
        out["created_at"] = _iso(job.get("created_ts"))
        out["started_at"] = _iso(job.get("started_ts"))
        out["finished_at"] = _iso(job.get("finished_ts"))
        return out

    def create_job(self, user_id: str, topic: str = "", urls: list[str] | None = None,
                   depth: int = 1, max_pages: int = 4) -> dict[str, Any]:
        topic = " ".join((topic or "").split())[:MAX_TOPIC]
        urls = [u.strip() for u in (urls or []) if isinstance(u, str) and u.strip()][:MAX_SEEDS]
        if not topic and not urls:
            raise ResearchError("INPUT_REQUIRED", 400, "Provide a topic or at least one seed URL")
        for u in urls:
            validate_url(u)
        try:
            depth = max(0, min(int(depth if depth is not None else 1), MAX_DEPTH))
        except (TypeError, ValueError):
            raise ResearchError("INVALID_INPUT", 400, "depth must be an integer")
        try:
            max_pages = max(1, min(int(max_pages if max_pages is not None else 4), MAX_PAGES))
        except (TypeError, ValueError):
            raise ResearchError("INVALID_INPUT", 400, "max_pages must be an integer")
        with self._lock:
            if len(self.jobs) >= MAX_JOBS:
                # drop oldest finished job
                finished = [j for j in self.jobs.values() if j["status"] in ("done", "failed", "cancelled")]
                if finished:
                    oldest = min(finished, key=lambda j: j.get("created_ts", 0))
                    self.jobs.pop(oldest["id"], None)
                else:
                    raise ResearchError("TOO_MANY_JOBS", 409, "Too many research jobs are running; try again shortly")
            running = [j for j in self.jobs.values() if j["created_by"] == user_id and j["status"] in ("queued", "running")]
            if len(running) >= MAX_RUNNING_PER_USER:
                raise ResearchError("JOB_LIMIT", 409, "You already have research jobs running. Wait for one to finish.")
            jid = f"job_{uuid.uuid4().hex[:12]}"
            job = {
                "id": jid, "created_by": user_id, "topic": topic, "seed_urls": urls, "depth": depth,
                "max_pages": max_pages, "status": "queued", "created_ts": time.time(), "started_ts": None,
                "finished_ts": None, "pages": [], "skipped": [], "log": [], "error": None, "mode": "auto" if topic and not urls else "crawl",
                "discovered_seeds": [],
            }
            self.jobs[jid] = job
            self._cancel.discard(jid)
            return self._public(job, full=True)

    def get(self, job_id: str, user_id: str | None = None) -> dict[str, Any]:
        with self._lock:
            job = self.jobs.get(job_id)
            if job is None or (user_id is not None and job["created_by"] != user_id):
                raise ResearchError("JOB_NOT_FOUND", 404, "Research job not found")
            return self._public(job, full=True)

    def list_jobs(self, user_id: str) -> list[dict[str, Any]]:
        with self._lock:
            jobs = [j for j in self.jobs.values() if j["created_by"] == user_id]
            jobs.sort(key=lambda j: j.get("created_ts", 0), reverse=True)
            return [self._public(j, full=False) for j in jobs]

    def cancel(self, job_id: str, user_id: str) -> dict[str, Any]:
        with self._lock:
            job = self.jobs.get(job_id)
            if job is None or job["created_by"] != user_id:
                raise ResearchError("JOB_NOT_FOUND", 404, "Research job not found")
            if job["status"] in ("done", "failed", "cancelled"):
                return self._public(job, full=True)
            self._cancel.add(job_id)
            job["log"].append({"at": time.time(), "text": "Cancellation requested."})
            return self._public(job, full=True)

    def is_cancelled(self, job_id: str) -> bool:
        with self._lock:
            return job_id in self._cancel

    def search_index(self, user_id: str, query: str, limit: int = 20) -> list[dict[str, Any]]:
        terms = [t for t in _keywords(query)]
        if not terms:
            return []
        out = []
        with self._lock:
            jobs = [j for j in self.jobs.values() if j["created_by"] == user_id]
            for j in jobs:
                for p in j["pages"]:
                    text = (p.get("full_text") or "")
                    low = text.lower()
                    score = sum(low.count(t) for t in terms)
                    if score <= 0 and not all(t in (p.get("title") or "").lower() for t in terms[:1]):
                        continue
                    # snippet around first hit
                    first = min([low.find(t) for t in terms if low.find(t) >= 0] or [0])
                    start = max(0, first - 80)
                    out.append({"job_id": j["id"], "topic": j["topic"], "url": p["url"], "title": p["title"],
                                "snippet": text[start:start + 260], "score": score, "fetched_at": p.get("fetched_at")})
        out.sort(key=lambda x: x["score"], reverse=True)
        return out[:limit]

    def stats(self) -> dict[str, Any]:
        with self._lock:
            jobs = list(self.jobs.values())
            return {"jobs": len(jobs), "running": sum(1 for j in jobs if j["status"] in ("queued", "running")),
                    "pages": sum(len(j["pages"]) for j in jobs)}

    def reset(self) -> None:
        with self._lock:
            self.jobs.clear()
            self._cancel.clear()
            self._robots.clear()


store = ResearchStore()


def _log(job: dict[str, Any], text: str) -> None:
    job["log"].append({"at": time.time(), "text": text[:300]})
    if len(job["log"]) > 60:
        del job["log"][: len(job["log"]) - 60]


def _run_job(job_id: str) -> None:
    started = time.time()
    with store._lock:
        job = store.jobs.get(job_id)
        if job is None:
            return
        job["status"] = "running"
        job["started_ts"] = started
        seeds = list(job["seed_urls"])
        topic = job["topic"]
        depth_limit = job["depth"]
        max_pages = job["max_pages"]
        _log(job, "Research job started.")
    terms = list(dict.fromkeys(_keywords(topic)))
    try:
        if not seeds and topic:
            with store._lock:
                _log(job, f"Autonomous discovery: searching DuckDuckGo for “{topic}”.")
            found = ddg_search(topic, scope="web", limit=min(6, max_pages))
            discovered = []
            for r in found.get("results", []):
                u = r.get("url", "")
                if u.startswith(("http://", "https://")):
                    discovered.append(u)
                if len(discovered) >= MAX_SEEDS:
                    break
            # Prefer non-DDG hosts first so we crawl the destination directly.
            discovered.sort(key=lambda u: 0 if "duckduckgo.com" not in (urlparse(u).hostname or "") else 1)
            seeds = discovered[:MAX_SEEDS]
            with store._lock:
                job["discovered_seeds"] = seeds
                if not seeds:
                    _log(job, "DuckDuckGo returned no crawlable seed URLs.")
        if not seeds:
            with store._lock:
                job["status"] = "done"
                job["finished_ts"] = time.time()
                job["error"] = "No seed URLs could be discovered for this topic."
                _log(job, "Finished without pages: no seeds.")
            return

        queue: deque[tuple[str, int]] = deque((u, 0) for u in seeds)
        visited: set[str] = set()
        queued: set[str] = {u for u in seeds}
        pages_done = 0
        while queue and pages_done < max_pages:
            if store.is_cancelled(job_id):
                with store._lock:
                    job["status"] = "cancelled"
                    job["finished_ts"] = time.time()
                    _log(job, f"Cancelled after {pages_done} page(s).")
                return
            url, depth = queue.popleft()
            key = url.rstrip("/")
            if key in visited:
                continue
            visited.add(key)
            try:
                safe = validate_url(url)
            except ResearchError as exc:
                with store._lock:
                    job["skipped"].append({"url": url[:MAX_URL], "reason": exc.code})
                continue
            if not store.robots_allowed(safe):
                with store._lock:
                    job["skipped"].append({"url": safe[:MAX_URL], "reason": "robots_disallow"})
                    _log(job, "Skipped by robots.txt: " + safe[:120])
                continue
            try:
                final_url, status, ctype, body = _safe_get(safe)
            except Exception as exc:
                with store._lock:
                    job["skipped"].append({"url": safe[:MAX_URL], "reason": "fetch_failed"})
                    _log(job, f"Fetch failed ({type(exc).__name__}): {safe[:100]}")
                continue
            if status >= 400 or not body:
                with store._lock:
                    job["skipped"].append({"url": safe[:MAX_URL], "reason": f"http_{status}" if status >= 400 else "empty"})
                continue
            title, text, links = _parse_page(body)
            if not text.strip():
                with store._lock:
                    job["skipped"].append({"url": final_url[:MAX_URL], "reason": "no_text"})
                continue
            words = len(text.split())
            score = _relevance(f"{title} {text[:6000]}", terms) if terms else 0.25
            page = {
                "url": final_url, "requested_url": url, "title": title or urlparse(final_url).netloc,
                "status": status, "depth": depth, "word_count": words, "relevance": score,
                "excerpt": text[:360], "full_text": text[:STORE_TEXT],
                "links_count": len(links), "fetched_at": _iso(time.time()),
            }
            with store._lock:
                job["pages"].append(page)
                _log(job, f"Scraped depth {depth}: {page['title'][:90]} ({words} words)")
                pages_done += 1
            # Autonomous link choice: follow same-host links whose anchor/url relates to the topic.
            if depth < depth_limit and pages_done < max_pages:
                scored_links: list[tuple[float, str]] = []
                for href, anchor in links:
                    if not href or href.startswith(("mailto:", "javascript:", "tel:", "#")):
                        continue
                    try:
                        nxt = urljoin(final_url, href)
                        pp = urlparse(nxt)
                        if pp.scheme not in ("http", "https"):
                            continue
                        nxt = urlunparse((pp.scheme, pp.netloc, pp.path or "/", "", pp.query, ""))
                    except Exception:
                        continue
                    if not _same_host(nxt, final_url) or nxt.rstrip("/") == final_url.rstrip("/") or nxt in queued:
                        continue
                    if len(nxt) > MAX_URL:
                        continue
                    rel = _relevance(f"{anchor} {nxt}", terms) if terms else 0.0
                    if terms and rel <= 0:
                        continue
                    # avoid obvious binary/file links
                    if re.search(r"\.(pdf|jpg|jpeg|png|gif|zip|docx?|xlsx?|pptx?)(\?|$)", nxt, re.I):
                        continue
                    scored_links.append((rel, nxt))
                scored_links.sort(key=lambda x: x[0], reverse=True)
                for _, nxt in scored_links[:3]:
                    if nxt not in queued and len(queued) < max_pages * 4:
                        queued.add(nxt)
                        queue.append((nxt, depth + 1))
            if POLITE_DELAY:
                time.sleep(POLITE_DELAY)

        with store._lock:
            job["status"] = "done"
            job["finished_ts"] = time.time()
            _log(job, f"Finished: {len(job['pages'])} page(s) stored, {len(job['skipped'])} skipped.")
    except Exception as exc:  # noqa: BLE001
        with store._lock:
            job["status"] = "failed"
            job["error"] = f"Scraper error: {type(exc).__name__}"
            job["finished_ts"] = time.time()
            _log(job, "Job failed: " + type(exc).__name__)


def start_job(job_id: str) -> None:
    t = threading.Thread(target=_run_job, args=(job_id,), name=f"research-{job_id}", daemon=True)
    t.start()
