"""
Cache for synchronous engines pointing at user databases.

Discovery requests previously built a fresh engine (and TCP handshake) for
every call and disposed it immediately, so connection setup dominated the
latency of browsing a schema. Engines are now reused via an LRU+TTL cache
and disposed on demand when a connection's credentials change or it is deleted.
"""

import threading
import time
from collections.abc import Callable
from dataclasses import dataclass

from sqlalchemy.engine import Engine

_TTL_SECONDS = 300
_MAX_ENTRIES = 32


@dataclass
class _Entry:
    engine: Engine
    created_at: float
    last_used_at: float
    fingerprint: tuple


class EngineCache:
    """Thread-safe LRU + TTL cache of remote engines keyed by connection."""

    def __init__(self, ttl: int = _TTL_SECONDS, max_entries: int = _MAX_ENTRIES):
        self._ttl = ttl
        self._max_entries = max_entries
        self._entries: dict[str, _Entry] = {}
        self._lock = threading.Lock()

    def get(self, key: str, fingerprint: tuple) -> Engine | None:
        """Return a live engine whose credentials still match ``fingerprint``."""
        now = time.monotonic()
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None
            if entry.fingerprint != fingerprint or now - entry.created_at > self._ttl:
                self._entries.pop(key, None)
                entry.engine.dispose()
                return None
            entry.last_used_at = now
            return entry.engine

    def put(self, key: str, fingerprint: tuple, engine: Engine) -> Engine:
        """Store an engine, evicting the least recently used entry when full."""
        now = time.monotonic()
        with self._lock:
            existing = self._entries.pop(key, None)
            if existing is not None:
                existing.engine.dispose()

            self._evict_if_full()
            self._entries[key] = _Entry(
                engine=engine,
                created_at=now,
                last_used_at=now,
                fingerprint=fingerprint,
            )
        return engine

    def get_or_create(
        self,
        key: str,
        fingerprint: tuple,
        factory: Callable[[], Engine],
    ) -> Engine:
        """Atomically return a valid cached engine or build and cache a new one."""
        now = time.monotonic()
        with self._lock:
            entry = self._entries.get(key)
            if entry is not None:
                if entry.fingerprint == fingerprint and now - entry.created_at <= self._ttl:
                    entry.last_used_at = now
                    return entry.engine
                self._entries.pop(key, None)
                entry.engine.dispose()

            engine = factory()
            self._evict_if_full()
            now = time.monotonic()
            self._entries[key] = _Entry(
                engine=engine,
                created_at=now,
                last_used_at=now,
                fingerprint=fingerprint,
            )
            return engine

    def _evict_if_full(self) -> None:
        while len(self._entries) >= self._max_entries:
            lru_key = min(self._entries, key=lambda k: self._entries[k].last_used_at)
            self._entries.pop(lru_key).engine.dispose()

    def invalidate(self, key: str) -> None:
        """Dispose and forget the engine for a connection."""
        with self._lock:
            entry = self._entries.pop(key, None)
        if entry is not None:
            entry.engine.dispose()

    def clear(self) -> None:
        """Dispose every cached engine."""
        with self._lock:
            entries = list(self._entries.values())
            self._entries.clear()
        for entry in entries:
            entry.engine.dispose()


engine_cache = EngineCache()
