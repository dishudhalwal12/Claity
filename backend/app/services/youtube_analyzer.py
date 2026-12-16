"""YouTube URL ingest + Pillow thumbnail heuristics + multimodal score."""
from __future__ import annotations
import base64, io, re
import httpx
import numpy as np
from PIL import Image, ImageStat

YT_RE = re.compile(r"(?:youtube\.com/(?:watch\?v=|shorts/|embed/|live/)|youtu\.be/)([\w-]{6,20})")

def extract_video_id(url: str) -> str | None:
    if not url: return None
    m=YT_RE.search(url); return m.group(1) if m else None

def fetch_oembed(video_id: str) -> dict:
    try:
        r=httpx.get("https://www.youtube.com/oembed", params={"url":f"https://www.youtube.com/watch?v={video_id}","format":"json"}, timeout=5)
        r.raise_for_status(); d=r.json()
        return {"title":d.get("title",""),"author":d.get("author_name",""),"thumbnail_url":d.get("thumbnail_url","")}
    except Exception:
        return {"title":"","author":"","thumbnail_url":f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"}

def thumbnail_metrics(img: Image.Image) -> dict:
    im=img.convert("RGB"); small=im.resize((120,90))
    arr=np.asarray(small).astype(float)/255.0
    mx=arr.max(axis=2); mn=arr.min(axis=2)
    saturation=np.where(mx==0,0,(mx-mn)/np.maximum(mx,1e-9))
    r,g,b=arr[:,:,0],arr[:,:,1],arr[:,:,2]
    # shock palette: high saturation + high value red/yellow/neon
    shock_mask=(saturation>0.65)&(mx>0.55)&(((r>0.7)&(g<0.5))|((r>0.75)&(g>0.7)&(b<0.45))|((g>0.7)&(b>0.6)))
    shock=float(shock_mask.mean())
    brightness=float(arr.mean())
    gray=np.asarray(small.convert("L")).astype(float)
    contrast=float(gray.std()/128.0)
    # edge density via gradients
    gx=np.abs(np.diff(gray,axis=1)); gy=np.abs(np.diff(gray,axis=0))
    edge=float((gx>25).mean()*0.5+(gy>25).mean()*0.5)
    hist,_=np.histogram(saturation, bins=[0,0.2,0.4,0.6,0.8,1.01]); hist=(hist/max(1,hist.sum())).round(4).tolist()
    visual=float(np.clip(shock*55 + max(0,brightness-0.62)*45 + max(0,contrast-0.55)*35 + edge*28, 0, 100))
    return {"shock_palette_ratio":round(shock,4),"mean_saturation":round(float(saturation.mean()),4),
      "brightness":round(brightness,4),"contrast":round(contrast,4),"edge_density":round(edge,4),
      "visual_exaggeration_score":round(visual,1),"saturation_histogram":hist}

def decode_image(data: bytes) -> Image.Image:
    im=Image.open(io.BytesIO(data)); im.load(); return im

def analyze_thumbnail_bytes(data: bytes) -> dict:
    return thumbnail_metrics(decode_image(data))

def multimodal_score(title_risk: int, visual: dict, title_desc_alignment: float) -> dict:
    vis=visual.get("visual_exaggeration_score",0.0) if visual else 0.0
    mismatch=100-title_desc_alignment
    score=float(np.clip(title_risk*0.55 + vis*0.30 + mismatch*0.15,0,100))
    return {"multimodal_misleading_score":round(score,1),"title_bait":title_risk,"thumbnail_exaggeration":round(float(vis),1),
      "content_mismatch":round(float(mismatch),1),"title_description_alignment":round(float(title_desc_alignment),1)}
