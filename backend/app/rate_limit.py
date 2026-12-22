"""Small in-process sliding-window rate limiter used for auth and AI/cowork abuse controls.

Single-process only (same deployment model as the realtime hub). Thread-safe so FastAPI's
sync endpoints and websocket handlers can share it. Never logs the keys (emails/IPs).
"""
import threading
import time
from collections import deque


class SlidingWindowLimiter:
    def __init__(self, limit: int, window_seconds: float, max_keys: int = 10_000) -> None:
        self.limit = limit
        self.window = window_seconds
        self.max_keys = max_keys
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _trim(self, key: str, now: float) -> deque[float] | None:
        q = self._hits.get(key)
        if q is None:
            return None
        cutoff = now - self.window
        while q and q[0] <= cutoff:
            q.popleft()
        if not q:
            self._hits.pop(key, None)
            return None
        return q

    def retry_after(self, key: str) -> int:
        """Seconds until another attempt is allowed, or 0 when not limited."""
        now = time.monotonic()
        with self._lock:
            q = self._trim(key, now)
            if q is None or len(q) < self.limit:
                return 0
            return max(1, int(self.window - (now - q[0])) + 1)

    def hit(self, key: str) -> int:
        now = time.monotonic()
        with self._lock:
            if len(self._hits) >= self.max_keys and key not in self._hits:
                # Drop expired buckets first; if still huge, evict the oldest key (bounded memory).
                for k in list(self._hits)[: self.max_keys // 4]:
                    self._trim(k, now)
                while len(self._hits) >= self.max_keys:
                    self._hits.pop(next(iter(self._hits)))
            q = self._hits.get(key)
            if q is None:
                q = deque()
                self._hits[key] = q
            q.append(now)
            return len(q)

    def reset(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)

    def reset_all(self) -> None:
        with self._lock:
            self._hits.clear()


# 8 failed passwords per account+IP in 5 minutes, 40 failures per IP in 5 minutes.
login_account_limiter = SlidingWindowLimiter(limit=8, window_seconds=300)
login_ip_limiter = SlidingWindowLimiter(limit=40, window_seconds=300)
# General AI assistance requests per user: 40 per minute (burst protection / cost control).
ai_assist_limiter = SlidingWindowLimiter(limit=40, window_seconds=60)
# CoWork writes per user: 120 messages per minute.
cowork_write_limiter = SlidingWindowLimiter(limit=120, window_seconds=60)
# Research: DuckDuckGo live search (public, per IP) and autonomous scraper jobs per user.
research_public_limiter = SlidingWindowLimiter(limit=20, window_seconds=60)
research_scraper_limiter = SlidingWindowLimiter(limit=6, window_seconds=60)
# Streaming AI Assistant: chat turns and search-intent refinement per user.
assistant_chat_limiter = SlidingWindowLimiter(limit=30, window_seconds=60)
assistant_refine_limiter = SlidingWindowLimiter(limit=60, window_seconds=60)
# Docs writing/grammar analysis per user: 24 checks per minute (covers live typing + re-checks).
writing_check_limiter = SlidingWindowLimiter(limit=24, window_seconds=60)
