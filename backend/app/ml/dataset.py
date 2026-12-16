"""Deterministic curated corpus: 2,400 headlines + 120 spoiler pairs (seed=42)."""
from __future__ import annotations
import random
import pandas as pd

TOPICS = ["weight loss","your phone battery","your morning routine","a celebrity marriage","this viral dance","home cleaning",
 "a billionaire's morning habit","dog training","a forgotten 90s gadget","your credit score","sleep","a street food trend",
 "a football transfer","a royal secret","your brain on weekends","a new diet trend","an abandoned mansion","a TikTok hack",
 "a space discovery","a lottery idea"]
PEOPLE = ["A retired teacher","One grandmother","A 19-year-old student","A former athlete","A local chef","A nurse","A billionaire",
 "One silent partner","A young mother","Three strangers","A famous actor","A small-town mayor","A teenage inventor"]
PLACES = ["in Ohio","in a small village","at a wedding","on a flight","in her kitchen","at a local school","in a billion-dollar mansion",
 "on live television","in a hospital ward","at a football stadium","in a quiet library","during a family dinner"]
NUMS = [3,5,7,8,9,10,11,12,15,21]

def _bait(rng: random.Random) -> tuple[str,str]:
    tactic = rng.choice(["Curiosity Gap","Listicle/Number Bait","Emotional Hyperbole","Exaggerated YouTube/Viral","False Urgency/Shock","Forward-Referencing Teaser"])
    t = rng.choice(TOPICS); p = rng.choice(PEOPLE); pl = rng.choice(PLACES); n = rng.choice(NUMS)
    if tactic=="Curiosity Gap":
        h = rng.choice([
          f"You Won't Believe What {p} Did {pl} — And {n} onlookers stayed silent",
          f"Here's Why {p} Never Talks About {t} — The Real Reason Will Stun You",
          f"What {p} Found {pl} Shatters Everything You Knew About {t}",
          f"{p} Did This One Thing {pl}... Nobody Tells You Why It Works",
          f"The Secret {p} Hid for {n} Years About {t}",
          f"You Need to See What Happened When {p} Tried {t}",
        ])
    elif tactic=="Listicle/Number Bait":
        h = rng.choice([
          f"{n} {t.title()} Secrets Doctors Hate — Number {n} Will Shock You!",
          f"Top {n} Things About {t} You Never Knew (You'll Hate #{n})",
          f"{n} Ways {t.title()} Will Change Your Life Forever!!!",
          f"{n} Photos of {t} That Broke the Internet — Wait for Number {n}",
          f"{n} Tricks for {t} Experts Don't Want You to Know",
        ])
    elif tactic=="Emotional Hyperbole":
        h = rng.choice([
          f"SHOCKING!!! {p} Just EXPOSED the Truth About {t.title()}?!",
          f"UNBELIEVABLE! {p} Left Everyone SPEECHLESS {pl}",
          f"You Won't Believe This INSANE {t} Story — Gone Viral!",
          f"Doctors HATE This Strange {t} Secret!!!",
          f"This OUTRAGEOUS {t} Scandal Will Blow Your Mind!",
        ])
    elif tactic=="Exaggerated YouTube/Viral":
        h = rng.choice([
          f"I Tried {t.title()} for 30 Days — It Went Horribly Wrong!!!",
          f"EXTREME {t.title()} Challenge Gone Wrong at {pl}!",
          f"Watch Till the End: {p} Attempts {t.title()} ({n} Attempts Later...)",
          f"I Survived {t.title()} for 24 Hours — You Won't Believe the Ending",
          f"{p} vs {t.title()}: The Most INSANE Viral Moment Ever!",
        ])
    elif tactic=="False Urgency/Shock":
        h = rng.choice([
          f"Act Now! {p} Warns: {t.title()} Will Destroy You in Minutes?!",
          f"Before It's Too Late: The {t} News Nobody Is Telling You",
          f"HURRY! Doctors Hate This {t} Trick — Try It Before It's Banned",
          f"Don't Miss This: {p} Discovered a {t} Secret Just in Time",
          f"WARNING: {t.title()} Could Ruin You — Experts Are Silent for a Reason",
        ])
    else:
        h = rng.choice([
          f"What Happened Next {pl} Left Everyone Speechless...",
          f"{p} Opened the Door {pl} — What Happened Next Will Leave You Stunned",
          f"Wait for It: {p} Said One Sentence About {t} and the Room Went Silent",
          f"This Is Why {p} Suddenly Stopped Talking About {t}",
          f"And Then {p} Did the Unthinkable With {t}... You Won't Believe #{n}",
        ])
    # stylistic noise
    r = rng.random()
    if r < 0.12: h = h.upper()
    elif r < 0.22: h = h.rstrip(".") + "!!!"
    elif r < 0.30: h = h.rstrip(".") + "..."
    return h, tactic

CITIES = ["Delhi","Mumbai","Lucknow","Jaipur","Patna","Indore","Kochi","Pune","Bengaluru","Hyderabad","Chennai","Bhopal","Surat","Nagpur"]
ORGS = ["the municipal council","a parliamentary panel","the state government","the district administration","the university senate","the health ministry","the finance committee","the national regulator"]
SUBJECTS = ["budget allocation","infrastructure plan","education policy","water supply scheme","public transport upgrade","vaccination drive","digital services rollout","housing programme","renewable energy target","road safety rules"]
COMPANIES = ["TechNova Industries","AgroSeed Ltd","MetroRail Systems","SunGrid Energy","FinTrust Bank","HealthBridge Labs","Orbital Foods","KrishiTech Pvt Ltd"]
TEAMS = ["Arsenal","Chennai City","Mumbai United","Real Madrid","FC Bengaluru","Delhi Dynamos","Liverpool","Punjab Kings"]
UNIS = ["Amity University","IIT Bombay","University of Oxford","Stanford","AIIMS New Delhi","ISRO","a research team in Tokyo","scientists at CSIR"]

def _genuine(rng: random.Random) -> tuple[str,str]:
    cat = rng.choice(["Hard News","Science/Tech","Finance","Health","Policy","Sports"])
    city = rng.choice(CITIES); org = rng.choice(ORGS); subj = rng.choice(SUBJECTS); n = rng.choice(NUMS)
    if cat=="Hard News":
        h=rng.choice([f"{city} council approves {subj} in {n}-to-{rng.randint(2,9)} vote, officials say",
          f"Flood relief teams reach {rng.randint(12,80)} villages near {city} as water levels fall, says {org}",
          f"{org.capitalize()} announces new {subj} for {city} residents from {rng.choice([2024,2025,2026])}"])
    elif cat=="Science/Tech":
        uni=rng.choice(UNIS)
        h=rng.choice([f"Researchers at {uni} publish{f' {rng.randint(2,12)}-year' if rng.random()<.4 else ''} study on {subj} in peer-reviewed journal",
          f"{uni.capitalize()} team reports {rng.randint(15,90)}% improvement in {subj} trial with {rng.randint(100,900)} participants",
          f"New satellite data from {uni} shows {subj} changes across {city} region, study finds"])
    elif cat=="Finance":
        co=rng.choice(COMPANIES); amt=rng.choice([120,450,820,1500,2400,3900])
        h=rng.choice([f"{co} reports quarterly revenue of ${amt} million, up {rng.randint(3,28)}% year on year",
          f"{co} shares rise {rng.randint(2,14)}% after {org} announces {subj}; profit stands at ${rng.randint(40,900)} million",
          f"India's services sector grows {rng.randint(4,11)}% in {rng.choice(['March quarter','June quarter'])} quarter, official data show"])
    elif cat=="Health":
        h=rng.choice([f"WHO releases updated guidelines on {subj} for adults and children, health officials confirm",
          f"Study of {rng.randint(200,4000)} patients links {subj} to lower hospital admissions, researchers report",
          f"{org.capitalize()} launches {subj} clinics in {city} for {rng.randint(50,800)} residents this year"])
    elif cat=="Policy":
        h=rng.choice([f"Parliament passes {subj} bill after {rng.randint(5,18)} hours of debate; vote {rng.randint(180,340)} to {rng.randint(60,180)}",
          f"State assembly adopts {subj} rules with amendments, {org} says in statement",
          f"New {subj} policy takes effect in {city} from April, government notification states"])
    else:
        t1,t2=rng.sample(TEAMS,2)
        h=rng.choice([f"{t1} defeats {t2} {rng.randint(1,4)}–{rng.randint(0,2)} in {city} league match on Saturday",
          f"{t1} beats {t2} by {rng.randint(15,120)} runs in {city}; captain praised team effort, coach says",
          f"{t1} signs {rng.choice(['young midfielder','experienced striker','goalkeeper'])} on {rng.randint(2,5)}-year deal worth ${rng.randint(5,80)} million"])
    return h,cat

def _shared(rng):
    city=rng.choice(CITIES); subj=rng.choice(SUBJECTS); co=rng.choice(COMPANIES)
    return rng.choice([f"{city} announces update on {subj}", f"Questions remain over {subj} in {city}", f"{co} shares update on {subj} this week",
      f"{city} {subj}: key points to know", f"Update expected on {subj} in {city} this month", f"{subj.capitalize()} in {city} — what to know",
      f"{co} and {city} officials discuss {subj}", f"{city} residents follow {subj} developments", f"Can {city} improve {subj}? Officials respond",
      f"{co} outlines {subj} plans for the coming year"])
def _ambiguous_bait(rng):
    return _shared(rng), "Curiosity Gap"
def _ambiguous_genuine(rng):
    return _shared(rng), "Hard News"

def build_dataset(seed: int = 42) -> pd.DataFrame:
    rng = random.Random(seed)
    rows=[]
    for i in range(1200):
        if i < 140: h,tac=_ambiguous_bait(rng)
        else: h,tac=_bait(rng)
        rows.append({"headline":h,"label":1,"tactic":tac,"source":"bundled"})
    for i in range(1200):
        if i < 140: h,cat=_ambiguous_genuine(rng)
        else: h,cat=_genuine(rng)
        rows.append({"headline":h,"label":0,"tactic":cat,"source":"bundled"})
    rng.shuffle(rows)
    return pd.DataFrame(rows)

SPOILER_TOPICS = [
 ("Why did the mayor resign on Tuesday?","The mayor of Jaipur resigned on Tuesday after a council audit found irregularities in the road contract budget. She submitted her resignation to the governor at noon and said she would cooperate with the inquiry. The deputy mayor will serve as acting mayor until a by-election is held within 90 days. Council members said the audit covered three years of spending.","Passage","The mayor resigned after an audit found irregularities in the road contract budget."),
 ("How many ways can you improve sleep according to doctors?","Doctors say sleep improves with a regular wake time, a cool bedroom below 19 degrees, limiting caffeine after noon, and avoiding screens for an hour before bed. Exercise during the day also helps most people fall asleep faster. Alcohol may make people sleepy initially but fragments sleep later in the night. Keeping a consistent schedule works even on weekends.","Multi-part","Regular wake time; cool bedroom; limit caffeine after noon; no screens an hour before bed (and daytime exercise)"),
 ("What did scientists find in the ancient tomb?","Archaeologists found gold ornaments, inscribed tablets and a limestone statue of a queen in the tomb. The tablets record grain deliveries to the palace over 12 years. Carbon dating places the burial around 1200 BCE. The excavation team said the chamber had remained sealed since the queen's burial.","Passage","Gold ornaments, inscribed tablets recording grain deliveries, and a limestone statue — dated to about 1200 BCE."),
]
def build_spoiler_pairs(seed: int = 42) -> list[dict]:
    rng = random.Random(seed+7)
    pairs=[]
    # 3 hand-written + generated
    for q,b,typ,a in SPOILER_TOPICS:
        pairs.append({"headline":q,"body":b,"spoiler_type":typ,"spoiler_answer":a,"source":"curated"})
    for i in range(117):
        city=rng.choice(CITIES); co=rng.choice(COMPANIES); n=rng.choice(NUMS); yr=rng.choice([2023,2024,2025,2026])
        kind=i%3
        if kind==0:
            pairs.append({"headline":f"Why did {co} stop production at its {city} plant?",
              "body":f"{co} stopped production at its {city} plant on Monday after a power failure damaged a key assembly line. The company said repairs would take three weeks and that 420 workers would be moved to the Pune facility meanwhile. Orders will be fulfilled from existing stock, a spokesperson confirmed. The plant normally produces {n}00 units a week for the domestic market.",
              "spoiler_type":"Passage","spoiler_answer":f"A power failure damaged a key assembly line at the {city} plant.","source":"generated"})
        elif kind==1:
            pairs.append({"headline":f"How many steps did officials list to renew a driving licence in {city}?",
              "body":f"Officials in {city} listed four steps to renew a driving licence: submit the old licence, provide a recent photograph, complete the biometric check, and pay the renewal fee online or at the counter. The transport office said most renewals are processed within seven working days. Medical certificates are required only for drivers above 60 years of age. Applicants can track the process with their application number.",
              "spoiler_type":"Phrase","spoiler_answer":"Submit the old licence, provide a photograph, complete biometric check, and pay the fee.","source":"generated"})
        else:
            pairs.append({"headline":f"What did the {yr} {city} survey find about bus travel?",
              "body":f"The {yr} {city} survey found that bus punctuality improved to 87 percent, average waiting time fell to nine minutes, and ridership rose by {n} percent. It also found that 63 percent of passengers wanted more evening services. The report covered 48 routes and 6,200 passengers interviewed at stops. Officials said the findings would guide the next timetable revision in June.",
              "spoiler_type":"Multi-part","spoiler_answer":"Punctuality 87%; waiting time 9 minutes; ridership up; 63% wanted more evening buses.","source":"generated"})
    return pairs

if __name__=="__main__":
    df=build_dataset(); print(df["label"].value_counts().to_dict(), len(build_spoiler_pairs()))
