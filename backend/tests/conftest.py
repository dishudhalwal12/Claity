import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
# isolate test DB
os.environ.setdefault("DATABASE_URL", f"sqlite:///{Path(__file__).parent/'test_baitlens.db'}")
# Deterministic tests: never trip the scan rate limiter.
os.environ.setdefault("RATE_LIMIT_ENABLED", "false")
# Deterministic tests: classical-ML path only; Phase-3 tests opt into full per-test.
os.environ.setdefault("BAITLENS_MODEL_PROFILE", "lite")
# Deterministic tests: no live community-signal HTTP unless a test opts in.
os.environ.setdefault("BAITLENS_COMMUNITY_SIGNALS", "false")
