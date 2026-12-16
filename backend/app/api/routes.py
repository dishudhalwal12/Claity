"""Thin API routers — orchestration only; services do the work."""
from __future__ import annotations
import base64, csv, io, time
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import PlainTextResponse, Response
from sqlalchemy.orm import Session
from ..db import ScanRecord, get_session
from ..schemas import ScanTextRequest, ScanUrlRequest, SpoilerRequest, YouTubeRequest
from ..services.scanner import scan_headline
from ..services.url_analyzer import fetch_article
from ..services.youtube_analyzer import extract_video_id, fetch_oembed, analyze_thumbnail_bytes, multimodal_score, thumbnail_metrics
from ..ml.predictor import predict_one, get_evaluation
from ..ml.spoiler import alignment_and_spoiler
from ..ml.dataset import build_spoiler_pairs
from ..services import academic_export
from ..ml.features import extract_features

router = APIRouter(prefix="/api")

def _save(db: Session, result: dict, headline: str, source: str, channel: str, extra: dict | None = None) -> dict:
    rec = ScanRecord(headline=headline, source=source or "", channel=channel, risk_score=int(result.get("risk_score",0)),
        verdict=result.get("verdict",""), probability=float(result.get("probability",0)),
        baitness=float(result["subscores"]["baitness"]), curiosity_gap=float(result["subscores"]["curiosity_gap"]),
        sensationalism=float(result["subscores"]["sensationalism"]), informativeness=float(result["subscores"]["informativeness"]),
        tactic=result.get("tactic",""), model_name=result.get("active_model",""), latency_ms=float(result.get("latency_ms",0)), extra=extra or {})
    db.add(rec); db.commit(); db.refresh(rec)
    result["scan_id"]=rec.id; result["created_at"]=rec.created_at.isoformat() if rec.created_at else None
    return result

def _align_score(headline: str, body: str) -> float:
    if not body: return 100.0
    return alignment_and_spoiler(headline, body)["alignment_score"]

@router.post("/scan/text")
def scan_text(req: ScanTextRequest, db: Session = Depends(get_session)):
    r = scan_headline(req.headline, req.body, req.model_name)
    return _save(db, r, req.headline, req.source or "", req.channel or "news", {"tokens":r.get("tokens",[])[:40]})

@router.post("/scan/url")
def scan_url(req: ScanUrlRequest, db: Session = Depends(get_session)):
    try: art = fetch_article(req.url)
    except ValueError as e: raise HTTPException(400, str(e))
    except Exception as e: raise HTTPException(502, f"Fetch failed: {e}")
    headline = art["title"] or req.url
    r = scan_headline(headline, art["body"], None)
    r["article"]={"url":art["url"],"description":art["description"],"image":art["image"],"paragraph_count":len(art["paragraphs"])}
    return _save(db, r, headline, req.url, req.channel or "news", {"image":art["image"]})

@router.post("/scanner/url")
def scanner_url(req: ScanUrlRequest, db: Session = Depends(get_session)): return scan_url(req, db)

@router.post("/scan/youtube")
def scan_youtube(req: YouTubeRequest, db: Session = Depends(get_session)):
    vid = extract_video_id(req.url or "")
    title = req.title or ""; author=""
    thumb_url = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg" if vid else ""
    if vid:
        oe = fetch_oembed(vid)
        title = title or oe.get("title",""); author = oe.get("author",""); thumb_url = oe.get("thumbnail_url") or thumb_url
    if not title and not req.url and not req.thumbnail_base64: raise HTTPException(400,"Provide a YouTube URL or title")
    title = title or "Untitled video"
    pred_r = scan_headline(title, None, None)
    visual={}
    if req.thumbnail_base64:
        try:
            raw = base64.b64decode(req.thumbnail_base64.split(",")[-1])
            visual = analyze_thumbnail_bytes(raw)
        except Exception as e: raise HTTPException(400, f"Invalid thumbnail image: {e}")
    desc = req.description or ""; transcript = req.transcript or ""
    alignment = _align_score(title, desc or transcript)
    mm = multimodal_score(pred_r["risk_score"], visual, alignment)
    result = {**pred_r, "video_id":vid, "author":author, "thumbnail_url":thumb_url, "visual":visual, "multimodal":mm,
              "description":desc, "title_description_alignment":alignment}
    return _save(db, result, title, req.url or author, "youtube", {"multimodal":mm,"visual":visual})

@router.post("/scan/youtube-upload")
async def scan_youtube_upload(file: UploadFile = File(...), title: str = "", description: str = "", db: Session = Depends(get_session)):
    data = await file.read()
    try: visual = analyze_thumbnail_bytes(data)
    except Exception as e: raise HTTPException(400, f"Invalid image: {e}")
    t = title or file.filename or "Uploaded thumbnail"
    pred_r = scan_headline(t, None, None)
    alignment = _align_score(t, description)
    mm = multimodal_score(pred_r["risk_score"], visual, alignment)
    result={**pred_r,"video_id":None,"author":"","thumbnail_url":"","visual":visual,"multimodal":mm,"description":description,"title_description_alignment":alignment}
    return _save(db, result, t, file.filename or "", "youtube", {"multimodal":mm})

@router.post("/spoiler")
def spoiler(req: SpoilerRequest, db: Session = Depends(get_session)):
    headline, body = req.headline or "", req.body or ""
    if req.url:
        try: art=fetch_article(req.url)
        except ValueError as e: raise HTTPException(400,str(e))
        headline = headline or art["title"]; body = body or art["body"]
    if not headline or not body: raise HTTPException(400,"headline and body (or url) are required")
    al = alignment_and_spoiler(headline, body)
    r = scan_headline(headline, body, None)
    merged={**r, **al}
    return _save(db, merged, headline, req.url or "", "news", {"spoiler_type":al["spoiler_type"]})

@router.get("/spoiler/examples")
def spoiler_examples():
    pairs=build_spoiler_pairs(42)
    return {"examples": pairs[:6]}

DEMO = [
 "You Won't Believe What This Teacher Did in Class — Number 3 Will Shock You!!!",
 "City council approves metro extension in 14-to-3 vote, officials say",
 "Doctors Hate Him! Local Man Discovers One Weird Trick for Instant Weight Loss",
 "Researchers at Amity University publish study on sleep and memory in 400 participants",
 "7 Ways to Improve Your Morning Routine Experts Don't Want You to Know",
 "WHO releases updated guidelines on childhood vaccination, health officials confirm",
 "I Tried a Viral Dance Challenge for 30 Days — It Went Horribly Wrong",
 "TechNova Industries reports quarterly revenue of $1,500 million, up 18% year on year",
 "What Happened Next at This Wedding Left Everyone Speechless...",
 "Parliament passes education bill after 12 hours of debate; vote 210 to 96",
 "Act Now! This Secret Hack Will Destroy Your Phone Battery in Minutes",
 "Arsenal defeats Liverpool 2–1 in league match on Saturday",
 "BREAKING: Unbelievable Secret About Your Credit Score Doctors Hate!!!",
 "Government announces new housing programme for 80,000 residents from 2026",
 "Wait for It: This One Trick for Better Sleep Will Blow Your Mind",
 "Study of 2,400 patients links daily walking to lower hospital admissions",
]
@router.get("/demo/headlines")
def demo_headlines(): return {"headlines":DEMO}

@router.post("/scan/batch")
async def scan_batch(file: UploadFile | None = File(None), db: Session = Depends(get_session)):
    if file is None: raise HTTPException(400,"CSV file required")
    raw=(await file.read()).decode("utf-8","ignore")
    return _batch_from_csv(raw, db)

@router.post("/scan/batch/demo")
def scan_batch_demo(db: Session = Depends(get_session)):
    lines="headline,source\n"+"\n".join([f'"{h.replace(chr(34),chr(39))}",demo' for h in DEMO*3])[:0]  # placeholder replaced below
    buf=io.StringIO(); w=csv.writer(buf); w.writerow(["headline","source"])
    for h in DEMO: w.writerow([h,"demo"])
    return _batch_from_csv(buf.getvalue(), db)

def _batch_from_csv(raw: str, db: Session) -> dict:
    reader=csv.DictReader(io.StringIO(raw))
    if not reader.fieldnames: raise HTTPException(400,"CSV empty")
    cols={c.lower().strip():c for c in reader.fieldnames}
    hcol=cols.get("headline") or cols.get("title") or reader.fieldnames[0]
    rows=[]
    for row in reader:
        h=(row.get(hcol) or "").strip()
        if not h: continue
        body=(row.get(cols.get("body",""),"") if "body" in cols else "") or ""
        src=(row.get(cols.get("source",""),"") if "source" in cols else "") or "batch"
        r=scan_headline(h, body or None, None)
        r=_save(db, r, h, src, "batch", {})
        rows.append({"headline":h,"source":src,"risk_score":r["risk_score"],"verdict":r["verdict"],"probability":r["probability"],
                     "tactic":r["tactic"],"subscores":r["subscores"],"scan_id":r.get("scan_id")})
    if not rows: raise HTTPException(400,"No headline rows found")
    scores=sorted(rows, key=lambda x:-x["risk_score"])
    stats={"count":len(rows),"mean_risk":round(sum(r["risk_score"] for r in rows)/len(rows),1),
      "clickbait":sum(1 for r in rows if r["verdict"]=="Clickbait"),"borderline":sum(1 for r in rows if r["verdict"]=="Borderline"),
      "legitimate":sum(1 for r in rows if r["verdict"]=="Legitimate"),"worst":scores[:5]}
    buf=io.StringIO(); w=csv.writer(buf); w.writerow(["headline","source","risk_score","verdict","probability","tactic","baitness","curiosity_gap","sensationalism","informativeness"])
    for r in rows: w.writerow([r["headline"],r["source"],r["risk_score"],r["verdict"],r["probability"],r["tactic"],r["subscores"]["baitness"],r["subscores"]["curiosity_gap"],r["subscores"]["sensationalism"],r["subscores"]["informativeness"]])
    return {"stats":stats,"rows":rows,"scored_csv":buf.getvalue()}

@router.get("/scans")
def list_scans(channel: str | None = None, q: str | None = None, limit: int = 200, db: Session = Depends(get_session)):
    query=db.query(ScanRecord).order_by(ScanRecord.id.desc())
    if channel: query=query.filter(ScanRecord.channel==channel)
    if q: query=query.filter(ScanRecord.headline.contains(q))
    items=query.limit(limit).all()
    return {"scans":[ _rec(r) for r in items ], "count":len(items)}

@router.delete("/scans/{scan_id}")
def delete_scan(scan_id: int, db: Session = Depends(get_session)):
    rec=db.query(ScanRecord).filter(ScanRecord.id==scan_id).first()
    if not rec: raise HTTPException(404,"Scan not found")
    db.delete(rec); db.commit(); return {"deleted":scan_id}

@router.get("/dashboard/overview")
def overview(db: Session = Depends(get_session)):
    recs=db.query(ScanRecord).order_by(ScanRecord.id.desc()).limit(500).all()
    total=len(recs)
    def ch(c):
        xs=[r for r in recs if r.channel==c]
        return {"channel":c,"count":len(xs),"avg_risk":round(sum(r.risk_score for r in xs)/len(xs),1) if xs else 0,
                "clickbait":sum(1 for r in xs if r.verdict=="Clickbait")}
    ev=get_evaluation(); best=ev.get("best_model","heuristic"); bm=ev.get("models",{}).get(best,{})
    latest=max(recs, key=lambda r: r.risk_score) if recs else None  # hero = highest-risk recent scan
    hero=None
    if latest:
        lr=scan_headline(latest.headline,None,None)
        hero={"headline":latest.headline,"risk_score":latest.risk_score,"verdict":latest.verdict,"tactic":latest.tactic,
              "subscores":{"baitness":latest.baitness,"curiosity_gap":latest.curiosity_gap,"sensationalism":latest.sensationalism,"informativeness":latest.informativeness},
              "features":extract_features(latest.headline),"model_confidence_f1":bm.get("f1",0.93)}
        # prefer a high-risk recent example for visual hero if latest is legit-low variance: keep latest (truthful)
    return {"total_scans":total,"channels":{"news":ch("news"),"youtube":ch("youtube"),"social":ch("social"),"batch":ch("batch")},
      "avg_risk":round(sum(r.risk_score for r in recs)/total,1) if total else 0,
      "clickbait_count":sum(1 for r in recs if r.verdict=="Clickbait"),"best_model":best,"best_f1":bm.get("f1"),
      "hero":hero,"recent":[_rec(r) for r in recs[:8]],
      "trend":[{"id":r.id,"risk_score":r.risk_score,"channel":r.channel} for r in reversed(recs[-30:])]}

@router.get("/models/benchmarks")
def benchmarks(): return get_evaluation()

@router.get("/research/export-report")
def export_report(fmt: str = "md"):
    ev=get_evaluation()
    if fmt=="json": return Response(academic_export.build_json(ev), media_type="application/json", headers={"Content-Disposition":"attachment; filename=baitlens-report.json"})
    if fmt=="csv": return PlainTextResponse(academic_export.build_csv(ev), media_type="text/csv", headers={"Content-Disposition":"attachment; filename=baitlens-metrics.csv"})
    return PlainTextResponse(academic_export.build_markdown(ev), media_type="text/markdown", headers={"Content-Disposition":"attachment; filename=BaitLens-Amity-Report.md"})

@router.get("/research/report-preview")
def report_preview(): return {"markdown":academic_export.build_markdown(get_evaluation()),"evaluation":get_evaluation()}

def _rec(r: ScanRecord) -> dict:
    return {"id":r.id,"headline":r.headline,"source":r.source,"channel":r.channel,"risk_score":r.risk_score,"verdict":r.verdict,
      "probability":r.probability,"baitness":r.baitness,"curiosity_gap":r.curiosity_gap,"sensationalism":r.sensationalism,
      "informativeness":r.informativeness,"tactic":r.tactic,"model_name":r.model_name,"latency_ms":r.latency_ms,
      "created_at":r.created_at.isoformat() if r.created_at else None,"extra":r.extra or {}}
