import os, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
# isolate test DB
os.environ.setdefault("DATABASE_URL", f"sqlite:///{Path(__file__).parent/'test_baitlens.db'}")
