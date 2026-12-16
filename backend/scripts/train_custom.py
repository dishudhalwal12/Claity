"""Train on external CSV/JSONL: columns headline,title?, label (1=clickbait). Usage: python scripts/train_custom.py path.csv"""
from __future__ import annotations
import sys, json
from pathlib import Path
import pandas as pd
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.ml import dataset as dsmod  # noqa

def load(path: str) -> pd.DataFrame:
    p=Path(path)
    if p.suffix==".jsonl":
        rows=[json.loads(l) for l in p.read_text().splitlines() if l.strip()]
        df=pd.DataFrame(rows)
    else:
        df=pd.read_csv(path)
    hcol="headline" if "headline" in df.columns else "title"
    return pd.DataFrame({"headline":df[hcol].astype(str),"label":df["label"].astype(int)})

if __name__=="__main__":
    if len(sys.argv)<2: raise SystemExit("Usage: python scripts/train_custom.py <file.csv|file.jsonl>")
    df=load(sys.argv[1]); print(df["label"].value_counts().to_dict(), len(df))
    dsmod.build_dataset=lambda seed=42: df  # bundled generator replaced for trainer import path
    from app.ml.trainer import train_all
    # trainer calls build_dataset from .dataset; monkeypatch there too
    import app.ml.trainer as tr
    orig=tr.build_dataset
    tr.build_dataset=lambda seed=42: df
    r=train_all(save=True); print("BEST",r["best_model"], r["models"][r["best_model"]])
