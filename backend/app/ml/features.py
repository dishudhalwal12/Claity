"""18 engineered linguistic & stylistic features (pure, unit-testable)."""
from __future__ import annotations
import re
import numpy as np

FEATURE_NAMES = [
    "baitness_lexicon_score","curiosity_gap_score","sensationalism_score","informativeness_score",
    "exclamation_count","question_mark_count","ellipsis_or_combo_punct","all_caps_word_ratio",
    "title_case_ratio","digit_listicle_start","second_person_pronoun_ratio","first_person_clickbait_ratio",
    "word_count","avg_word_length","char_count","sentiment_extremity","readability_fk_grade","stopword_ratio",
]
BAIT_LEXICON = {
    "you won't believe":3.0,"you wont believe":3.0,"what happened next":3.0,"doctors hate":3.0,"one trick":2.5,
    "this trick":2.5,"secret":2.0,"shocking":2.2,"gone wrong":2.5,"will shock":2.5,"speechless":2.0,
    "leave you stunned":2.5,"stunned":1.8,"unbelievable":2.0,"insane":1.8,"crazy":1.5,"amazing":1.2,
    "incredible":1.5,"viral":1.2,"breaking":0.8,"must see":2.2,"won't believe":3.0,"wont believe":3.0,
    "number":0.7,"will leave":1.5,"has gone viral":2.0,"gone viral":2.0,"you won't":2.0,"you will not believe":3.0,
    "sick trick":2.5,"hack":1.2,"never knew":2.0,"before it's too late":2.0,"act now":2.0,"shameful":1.8,
    "disgusting":1.8,"outrageous":2.0,"jaw-dropping":2.2,"mind-blowing":2.2,"epic":1.2,"extreme":1.2,
    "banned":1.8,"miracle":2.0,"lose weight fast":2.5,"destroyed":1.8,"exposed":1.8,"finally revealed":2.5,
    "the truth about":2.0,"what nobody tells":2.5,"nobody tells you":2.5,"here's why":1.8,"heres why":1.8,
    "this is why":1.8,"real reason":1.8,"you need to see":2.2,"watch till the end":2.0,"wait for it":2.0,
    "left everyone":1.8,"left fans":1.8,"will blow your mind":2.5,"blow your mind":2.2,"game changer":1.5,
    "everyone is talking about":2.0,"going viral":2.0,"trending now":1.0,
}
CURIOSITY_PATTERNS = [r"you (won't|wont|will not) believe", r"what happened next", r"this one \w+", r"here'?s why",
    r"there'?s a reason", r"the real reason", r"why \w+ (never|won't|refuses|hides)", r"what (he|she|they|this) (did|said|found)",
    r"you (need|have) to (see|know)", r"wait (for it|until)", r"nobody (tells|knows)", r"\bthis (one|simple|odd|weird)\b",
    r"reasons? you", r"the reason why"]
SENSATIONAL = {"shocking","insane","unbelievable","incredible","amazing","stunning","jaw-dropping","mind-blowing",
    "outrageous","disgusting","shameful","epic","extreme","viral","miracle","banned","destroyed","exposed","crazy",
    "wild","terrible","horrible","awful","scandalous","explosive","sensational","bizarre","weird","odd","strange","secret"}
POSITIVE = {"amazing","incredible","wonderful","fantastic","brilliant","excellent","best","perfect","beautiful","great","awesome","lovely"}
NEGATIVE = {"terrible","awful","horrible","worst","hate","disgusting","shameful","outrageous","scary","deadly","dangerous","failed","crisis","shock"}
STOPWORDS = set("the a an and or but if then else when while of at by for with about against between into through during before after above below to from up down in out on off over under again further once here there all any both each few more most other some such no nor not only own same so than too very can will just should now is are was were be been being have has had do does did would could shall may might must i you he she it we they me him her us them my your his its our their this that these those am an".split())
ENT_SUFFIX = ("son","ton","ville","berg","stein","ford","ley","ham","stadt","burgh")

def _tokens(text: str) -> list[str]: return re.findall(r"[A-Za-z][A-Za-z'\-]*", text or "")
def _sentences(text: str) -> list[str]: return max(1, len(re.findall(r"[.!?]+", text or "")))

def extract_features(text: str) -> dict[str, float]:
    t = text or ""
    low = t.lower()
    toks = _tokens(t); n = max(1, len(toks)); low_toks = [x.lower() for x in toks]
    # lexicon
    bait = 0.0
    for phrase, w in BAIT_LEXICON.items():
        c = low.count(phrase)
        if c: bait += w * (1 + 0.4*(c-1))
    baitness = min(10.0, bait / max(1.0, n**0.5) * 2.2 + (2.0 if "!" in t else 0))
    curiosity = 0.0
    for p in CURIOSITY_PATTERNS:
        if re.search(p, low): curiosity += 2.0
    if re.match(r"\s*(why|how|what|when|where|who)\b", low) and "?" not in t: curiosity += 1.2
    if re.search(r"\b(this|that|these|it|they)\b[^.]{0,30}\b(will|did|does|is)\b", low): curiosity += 0.8
    if "?" in t: curiosity += 0.7
    curiosity = min(10.0, curiosity)
    sens_words = sum(1 for x in low_toks if x in SENSATIONAL)
    superl = sum(1 for x in low_toks if x.endswith("est") and len(x) > 4)
    sens = min(10.0, sens_words*2.2 + superl*0.7 + t.count("!")*0.9)
    # informativeness proxy: proper nouns, numbers, dates, %, $, info density
    proper = sum(1 for x in toks[1:] if x[:1].isupper())
    nums = len(re.findall(r"\d+(?:[.,]\d+)?\s*(%|percent|billion|million|km|kg|years?|days?)?", t))
    dates = len(re.findall(r"\b(19|20)\d{2}\b|\b(january|february|march|april|may|june|july|august|september|october|november|december)\b", low))
    money = len(re.findall(r"[$€£]\s*\d|\b(billion|million|trillion)\b", low))
    specific = sum(1 for x in low_toks if x in {"study","report","researchers","officials","says","said","according","data","survey","trial","budget","revenue","vote","policy","guidelines","published","participants"})
    informativeness = min(10.0, proper*0.55 + nums*0.9 + dates*1.0 + money*1.2 + specific*0.5 + (1.5 if proper >= 2 else 0))
    if baitness > 5: informativeness *= 0.55
    caps_words = [x for x in toks if len(x) > 1 and x.isupper()]
    title_words = sum(1 for x in toks if x[:1].isupper())
    excl = t.count("!"); ques = t.count("?")
    ellipsis = len(re.findall(r"\.\.\.|…|\?!|\.\s*\.\s*|—|–", t))
    digit_start = 1.0 if re.match(r"\s*(\d+|top\s+\d+|best\s+\d+|\d+\s+(ways|reasons|things|tips|secrets|facts|photos|videos|ways to))", low) else 0.0
    second = sum(1 for x in low_toks if x in {"you","your","yours","yourself"})
    first = sum(1 for x in low_toks if x in {"i","we","our","my","me","us"})
    avg_len = float(np.mean([len(x) for x in toks])) if toks else 0.0
    syl = sum(max(1, len(re.findall(r"[aeiouy]+", x.lower()))) for x in toks)
    fk = 0.39*(n/max(1,_sentences(t))) + 11.8*(syl/max(1,n)) - 15.59 if toks else 0.0
    pos = sum(1 for x in low_toks if x in POSITIVE); neg = sum(1 for x in low_toks if x in NEGATIVE)
    extremity = min(10.0, (pos+neg)/n*40 + abs(pos-neg)/n*10)
    stop_ratio = sum(1 for x in low_toks if x in STOPWORDS)/n
    return {
        "baitness_lexicon_score": round(float(baitness),4), "curiosity_gap_score": round(float(curiosity),4),
        "sensationalism_score": round(float(sens),4), "informativeness_score": round(float(informativeness),4),
        "exclamation_count": float(excl), "question_mark_count": float(ques), "ellipsis_or_combo_punct": float(ellipsis),
        "all_caps_word_ratio": round(len(caps_words)/n,4), "title_case_ratio": round(title_words/n,4),
        "digit_listicle_start": float(digit_start), "second_person_pronoun_ratio": round(second/n,4),
        "first_person_clickbait_ratio": round(first/n,4), "word_count": float(len(toks)), "avg_word_length": round(float(avg_len),4),
        "char_count": float(len(t)), "sentiment_extremity": round(float(extremity),4),
        "readability_fk_grade": round(float(fk),4), "stopword_ratio": round(float(stop_ratio),4),
    }

def feature_vector(text: str) -> np.ndarray:
    f = extract_features(text); return np.array([f[k] for k in FEATURE_NAMES], dtype=float)

def subscores_from_features(f: dict[str,float], prob: float) -> dict[str,float]:
    baitness = min(10.0, max(0.0, f["baitness_lexicon_score"]*0.7 + prob*3.0))
    curiosity = min(10.0, max(0.0, f["curiosity_gap_score"]*0.8 + prob*2.5))
    sens = min(10.0, max(0.0, f["sensationalism_score"]*0.85 + prob*1.8))
    info = min(10.0, max(0.0, f["informativeness_score"] * (1.15 - prob*0.45)))
    # Direct from engineered features (probability-independent on first three scales mostly)
    return {"baitness": round(float(min(10,baitness)),1), "curiosity_gap": round(float(curiosity),1),
            "sensationalism": round(float(sens),1), "informativeness": round(float(info),1)}

def detect_tactic(text: str, f: dict[str,float] | None = None, prob: float | None = None) -> str:
    low = (text or "").lower()
    if f is None: f = extract_features(text)
    if f["digit_listicle_start"] or re.search(r"\b\d+\s+(ways|reasons|things|tips|facts|secrets)\b", low): return "Listicle / Number Bait"
    if re.search(r"watch|tried|i tested|extreme|24 hours|gone wrong", low): return "Exaggerated YouTube / Viral"
    if re.search(r"act now|before it'?s too late|in minutes|hurry|last chance|don'?t miss", low): return "False Urgency / Shock"
    if re.search(r"what happened next|left everyone|will leave|what (he|she|they) did|here'?s why", low): return "Forward-Referencing Teaser"
    if f["curiosity_gap_score"] >= 3.5: return "Curiosity Gap"
    if f["sensationalism_score"] >= 3.5 or f["all_caps_word_ratio"] > 0.12: return "Emotional Hyperbole"
    # Tactic-vs-verdict consistency: never call a Borderline/Clickbait verdict informational.
    if prob is not None and prob >= 0.40: return "Sensational / General Bait"
    return "Informational / Genuine"
