import base64, io, json
import pytest
from PIL import Image
from app.ml.features import extract_features, FEATURE_NAMES
from app.ml.dataset import build_dataset, build_spoiler_pairs
from app.ml.spoiler import alignment_and_spoiler, classify_spoiler_type
from app.ml.explainer import neutral_rewrite
from app.services.url_analyzer import is_blocked_ip, assert_url_allowed, extract_article
from app.services.youtube_analyzer import extract_video_id, thumbnail_metrics, multimodal_score
from app.ml.predictor import get_evaluation

def test_features_18_keys():
    f=extract_features("You Won't Believe This SHOCKING Secret!!! Number 7 Will Leave You Stunned")
    assert list(f.keys())==FEATURE_NAMES and len(f)==18
    assert f["exclamation_count"]>=2 and f["baitness_lexicon_score"]>2
    g=extract_features("City council approves budget of $450 million in 12-to-3 vote, officials say")
    assert g["informativeness_score"]>1 and g["second_person_pronoun_ratio"]==0

def test_dataset_shape():
    df=build_dataset(42)
    assert len(df)==2400 and df.label.value_counts().to_dict()=={1:1200,0:1200}
    pairs=build_spoiler_pairs(42); assert len(pairs)==120
    assert {p["spoiler_type"] for p in pairs} <= {"Phrase","Passage","Multi-part"}

def test_evaluation_quality_gate():
    ev=get_evaluation()
    assert ev.get("models"), "models not trained — run python -m app.ml.trainer"
    best=ev["models"][ev["best_model"]]
    assert best["f1"]>=0.88 and best["roc_auc"]>=0.93
    assert len(ev["models"])==4

def test_ssrf_blocker():
    for ip in ["127.0.0.1","10.0.0.5","169.254.169.254","192.168.1.1","::1"]:
        assert is_blocked_ip(ip)
    assert not is_blocked_ip("8.8.8.8")
    with pytest.raises(ValueError): assert_url_allowed("http://127.0.0.1/admin")
    with pytest.raises(ValueError): assert_url_allowed("http://localhost:8000/x")
    with pytest.raises(ValueError): assert_url_allowed("file:///etc/passwd")

def test_extract_article():
    html="<html><head><title>T Title</title><meta property='og:title' content='OG Title'><meta name='description' content='Desc here'></head><body><p>"+("This is a sufficiently long paragraph about the city council budget vote and officials said on Tuesday. "*2)+"</p></body></html>"
    a=extract_article(html,"https://example.com/a")
    assert a["title"]=="OG Title" and "budget" in a["body"]

def test_spoiler():
    body="The mayor resigned on Tuesday after an audit found irregularities in the road contract budget. She submitted her resignation at noon. The deputy mayor will act until a by-election in 90 days."
    r=alignment_and_spoiler("Why did the mayor resign?", body)
    assert r["spoiler_type"] in {"Phrase","Passage","Multi-part"} and len(r["spoiler_answer"])>10
    assert 0<=r["alignment_score"]<=100
    assert classify_spoiler_type("7 Ways to Sleep Better")=="Multi-part"

def test_neutral_rewrite():
    out=neutral_rewrite("You Won't Believe This SHOCKING Secret Doctors Hate!!!")
    assert "!" not in out and len(out)>5

def test_youtube():
    assert extract_video_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ")=="dQw4w9WgXcQ"
    assert extract_video_id("https://youtu.be/dQw4w9WgXcQ")=="dQw4w9WgXcQ"
    img=Image.new("RGB",(160,90),(255,0,0))
    m=thumbnail_metrics(img); assert 0<=m["visual_exaggeration_score"]<=100 and m["shock_palette_ratio"]>0.5
    mm=multimodal_score(80,m,50); assert 0<=mm["multimodal_misleading_score"]<=100

def test_api_flow(tmp_path):
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as c:
        _api_flow(c)

def _api_flow(c):
    assert c.get("/health").status_code==200
    r=c.post("/api/scan/text",json={"headline":"You Won't Believe This SHOCKING Secret!!! Number 7 Will Shock You","channel":"social"})
    assert r.status_code==200, r.text
    d=r.json(); assert d["risk_score"]>=40 and d["tokens"] and d["neutral_rewrite"] and d["subscores"]
    r2=c.post("/api/scan/text",json={"headline":"City council approves budget in 12-to-3 vote, officials say","channel":"news"})
    assert r2.json()["risk_score"] < d["risk_score"]
    ov=c.get("/api/dashboard/overview"); assert ov.status_code==200 and ov.json()["total_scans"]>=2
    bm=c.get("/api/models/benchmarks"); assert bm.status_code==200 and len(bm.json()["models"])==4
    sp=c.post("/api/spoiler",json={"headline":"Why did the mayor resign?","body":"The mayor resigned on Tuesday after an audit found irregularities in the road contract budget of $4 million. She submitted her resignation at noon to the governor."})
    assert sp.status_code==200 and sp.json()["spoiler_answer"]
    # batch demo
    bd=c.post("/api/scan/batch/demo"); assert bd.status_code==200 and bd.json()["stats"]["count"]>=10
    # youtube json with red thumbnail
    buf=io.BytesIO(); Image.new("RGB",(160,90),(255,200,0)).save(buf,format="JPEG")
    b64=base64.b64encode(buf.getvalue()).decode()
    yt=c.post("/api/scan/youtube",json={"title":"EXTREME Challenge Gone Wrong!!! You Won't Believe It","description":"A calm documentary about bees.","thumbnail_base64":b64})
    assert yt.status_code==200, yt.text; assert yt.json()["multimodal"]["multimodal_misleading_score"]>0
    rep=c.get("/api/research/export-report?fmt=md"); assert "Amity" in rep.text and "Chapter 4" in rep.text
    dels=c.delete(f"/api/scans/{d['scan_id']}"); assert dels.status_code==200
