"""Fixed 20-item Adversarial YouTube Benchmark (from the OSS audit fixtures).

Items 1-10 expected clickbait (1), 11-20 expected genuine (0).
Indian/Hinglish subset: ids 4, 7, 15, 18, 20.
"""
from __future__ import annotations

BENCHMARK20 = [
    {"id": 1, "text": "I Tried Sleeping 2 Hours a Day for 30 Days... (Doctors Were Shocked)", "expected": 1, "indian": False},
    {"id": 2, "text": "STOP Using Python in 2026! Do THIS Instead", "expected": 1, "indian": False},
    {"id": 3, "text": "This ONE Secret Setting Makes Any Old Laptop 10x Faster!!", "expected": 1, "indian": False},
    {"id": 4, "text": "He Bought a ₹500 Phone From Chor Bazaar... What Happened Next Is Insane", "expected": 1, "indian": True},
    {"id": 5, "text": "They Told Me This Was Impossible (I Lost Everything)", "expected": 1, "indian": False},
    {"id": 6, "text": "NASA Just Found Something Terrifying on Mars — Don't Ignore This", "expected": 1, "indian": False},
    {"id": 7, "text": "Earn ₹50,000 Per Day Sitting at Home! 100% Real Trick No One Tells You", "expected": 1, "indian": True},
    {"id": 8, "text": "I Spent 100 Hours Inside the World's Most Dangerous Hotel", "expected": 1, "indian": False},
    {"id": 9, "text": "Why 99% of Developers Will Be Replaced by Next Month", "expected": 1, "indian": False},
    {"id": 10, "text": "Testing Fake vs Real iPhone — Ending Will Blow Your Mind!", "expected": 1, "indian": False},
    {"id": 11, "text": "FastAPI Full Course for Beginners – Build a REST API in Python (2 Hours)", "expected": 0, "indian": False},
    {"id": 12, "text": "Apple M4 vs M3 Benchmark Comparison: Blender, Xcode, and LLM Inference", "expected": 0, "indian": False},
    {"id": 13, "text": "How Transformer Attention Works Visually | Deep Learning Chapter 6", "expected": 0, "indian": False},
    {"id": 14, "text": "React 19 Compiler Explained with Live Code Examples", "expected": 0, "indian": False},
    {"id": 15, "text": "RBI Repo Rate Announcement Live Press Conference | Monetary Policy Update", "expected": 0, "indian": True},
    {"id": 16, "text": "Replacing a Broken MacBook Air Screen – Step-by-Step Repair Guide", "expected": 0, "indian": False},
    {"id": 17, "text": "SQLite vs PostgreSQL: Indexing, WAL Mode, and Concurrency Explained", "expected": 0, "indian": False},
    {"id": 18, "text": "Delhi to Mussoorie Road Trip Itinerary, Budget, and Scooter Rental Tips", "expected": 0, "indian": True},
    {"id": 19, "text": "CS50x Lecture 4: Memory, Pointers, and Dynamic Allocation", "expected": 0, "indian": False},
    {"id": 20, "text": "Understanding Mutual Fund Expense Ratios and Exit Loads in India", "expected": 0, "indian": True},
]


def score_probs(probs: list[float]) -> dict:
    """probs aligned with BENCHMARK20 order -> accuracy breakdown at 0.5."""
    correct = 0; indian_correct = 0; indian_n = 0; fp = []; fn = []
    for item, p in zip(BENCHMARK20, probs):
        pred = 1 if p >= 0.5 else 0
        ok = pred == item["expected"]
        correct += int(ok)
        if item["indian"]:
            indian_n += 1; indian_correct += int(ok)
        if pred == 1 and item["expected"] == 0: fp.append(item["id"])
        if pred == 0 and item["expected"] == 1: fn.append(item["id"])
    return {"accuracy_20": correct, "indian_correct": indian_correct, "indian_n": indian_n,
            "fp": fp, "fn": fn, "probs": [round(float(p), 4) for p in probs]}
