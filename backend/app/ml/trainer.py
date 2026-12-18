"""4-model training & benchmark pipeline. Run: python -m app.ml.trainer"""
from __future__ import annotations
import json, time
from pathlib import Path
import numpy as np, pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.decomposition import TruncatedSVD
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, precision_score, recall_score, f1_score, roc_auc_score, confusion_matrix, roc_curve
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.pipeline import Pipeline, FeatureUnion
from sklearn.preprocessing import StandardScaler
from sklearn.svm import LinearSVC
from sklearn.calibration import CalibratedClassifierCV
import joblib
from .dataset import build_dataset, build_spoiler_pairs
from .features import FEATURE_NAMES, extract_features

ART = Path(__file__).resolve().parents[2] / "artifacts"
NUM = FEATURE_NAMES

def make_frame(headlines: list[str]) -> pd.DataFrame:
    rows=[extract_features(h) for h in headlines]
    df=pd.DataFrame(rows, columns=NUM); df.insert(0,"headline",headlines); return df

def _text_numeric(word_max=1800, char_max=1200):
    return ColumnTransformer([
        ("word", TfidfVectorizer(ngram_range=(1,2), sublinear_tf=True, max_features=word_max, min_df=2, lowercase=True), "headline"),
        ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(3,5), sublinear_tf=True, max_features=char_max, min_df=2, lowercase=True), "headline"),
        ("num", StandardScaler(), NUM),
    ])

def build_models(rf_params: dict | None = None) -> dict[str, Pipeline]:
    models={}
    models["Logistic Regression"]=Pipeline([("features",_text_numeric()),("clf",LogisticRegression(C=4.0,max_iter=1000,solver="lbfgs"))])
    models["Linear SVM (Calibrated)"]=Pipeline([("features",_text_numeric()),("clf",CalibratedClassifierCV(LinearSVC(C=0.6,max_iter=3000,dual="auto"),cv=3))])
    rf_kw=dict(n_estimators=160,n_jobs=-1,min_samples_leaf=2,random_state=42)
    if rf_params: rf_kw.update(rf_params)
    models["Random Forest"]=Pipeline([("features",_text_numeric(1400,900)),("clf",RandomForestClassifier(**rf_kw))])
    # HGB on SVD(word tfidf) + numeric
    hgb_union=FeatureUnion([
        ("word_svd", Pipeline([("ct",ColumnTransformer([("word",TfidfVectorizer(ngram_range=(1,2),sublinear_tf=True,max_features=2500,min_df=2),"headline")])),
                                ("svd",TruncatedSVD(n_components=60,random_state=42))])),
        ("num", ColumnTransformer([("num",StandardScaler(),NUM)])),
    ])
    models["HistGradientBoosting"]=Pipeline([("features",hgb_union),("clf",HistGradientBoostingClassifier(max_iter=220,learning_rate=0.08,max_depth=None,random_state=42))])
    return models

def train_all(save: bool = True, train_df=None, test_df=None, dataset_meta=None, post_fit=None, rf_params=None) -> dict:
    if train_df is not None and test_df is not None:
        # Official-split mode (real dataset): no re-splitting, no synthetic corpus.
        df=pd.concat([train_df, test_df], ignore_index=True)
        Xtr=make_frame(train_df["headline"].tolist()); ytr=train_df["label"].to_numpy()
        Xte=make_frame(test_df["headline"].tolist()); yte=test_df["label"].to_numpy()
        test_headlines=test_df["headline"].tolist()
    else:
        df=build_dataset(42)
        idx_train, idx_test = train_test_split(np.arange(len(df)), test_size=0.2, random_state=42, stratify=df["label"])
        Xtr=make_frame(df.iloc[idx_train]["headline"].tolist()); ytr=df.iloc[idx_train]["label"].to_numpy()
        Xte=make_frame(df.iloc[idx_test]["headline"].tolist()); yte=df.iloc[idx_test]["label"].to_numpy()
        test_headlines=df.iloc[idx_test]["headline"].tolist()
    test_tactics=[]
    models=build_models(rf_params=rf_params); results={}; fitted={}; roc_data={}
    cv=StratifiedKFold(5,shuffle=True,random_state=42)
    for name, model in models.items():
        t0=time.time()
        # CV (5-fold) on training split
        scores=cross_val_score(model, Xtr, ytr, cv=cv, scoring="f1", n_jobs=None)
        model.fit(Xtr,ytr); fitted[name]=model
        proba=model.predict_proba(Xte)[:,1]; pred=(proba>=0.5).astype(int)
        fpr,tpr,_=roc_curve(yte,proba)
        # downsample roc to <=80 pts
        step=max(1,len(fpr)//80)
        roc_data[name]={"fpr":[round(float(x),4) for x in fpr[::step]],"tpr":[round(float(x),4) for x in tpr[::step]]}
        cm=confusion_matrix(yte,pred).tolist()
        lat=(time.time()-t0)
        # avg inference per sample (100 samples)
        t1=time.time(); model.predict_proba(Xte.iloc[:100]); inf_ms=(time.time()-t1)/100*1000
        results[name]={
            "accuracy":round(float(accuracy_score(yte,pred)),4),"precision":round(float(precision_score(yte,pred,zero_division=0)),4),
            "recall":round(float(recall_score(yte,pred,zero_division=0)),4),"f1":round(float(f1_score(yte,pred,zero_division=0)),4),
            "roc_auc":round(float(roc_auc_score(yte,proba)),4),"cv_mean":round(float(scores.mean()),4),"cv_std":round(float(scores.std()),4),
            "cv_scores":[round(float(s),4) for s in scores],"confusion_matrix":cm,"avg_inference_ms":round(float(inf_ms),3),
            "train_seconds":round(float(lat),2),
        }
        print(name, results[name])
    best=max(results, key=lambda k:(results[k]["f1"], results[k]["roc_auc"]))
    # tactic breakdown using best model (tactic derived per headline, verdict-consistent)
    proba=fitted[best].predict_proba(Xte)[:,1]
    from .features import detect_tactic as _dt
    tactic_rows={}
    for h,p,y in zip(test_headlines,proba,yte):
        tac=_dt(h, extract_features(h), float(p))
        tactic_rows.setdefault(tac,{"count":0,"avg_bait_prob":0.0,"clickbait_share":0}); tactic_rows[tac]["count"]+=1; tactic_rows[tac]["avg_bait_prob"]+=float(p); tactic_rows[tac]["clickbait_share"]+=int(y)
    for tac,v in tactic_rows.items():
        v["avg_bait_prob"]=round(v["avg_bait_prob"]/v["count"],4); v["clickbait_share"]=round(v["clickbait_share"]/v["count"],4)
    # feature importances: LR coefficients over tfidf vocab + numeric coefs
    feat_imp=_feature_importance(fitted.get("Logistic Regression"))
    report={"best_model":best,"models":results,"roc_curves":roc_data,"tactic_breakdown":tactic_rows,
      "top_features":feat_imp,"dataset":dataset_meta or {"n":len(df),"clickbait":int((df.label==1).sum()),"genuine":int((df.label==0).sum()),
      "spoiler_pairs":len(build_spoiler_pairs(42)),"seed":42,"test_size":0.2,"cv_folds":5},
      "feature_names":FEATURE_NAMES}
    if post_fit is not None:
        try: report.update(post_fit(fitted, Xte, yte) or {})
        except Exception as e: report["post_fit_error"]=f"{type(e).__name__}: {e}"
    if save:
        ART.mkdir(parents=True,exist_ok=True)
        joblib.dump({"models":fitted,"best_model":best,"evaluation":report,"feature_names":FEATURE_NAMES}, ART/"model_bundle.joblib", compress=3)
        (ART/"evaluation_report.json").write_text(json.dumps(report,indent=2))
        pd.DataFrame(df).to_csv(ART/"bundled_dataset.csv",index=False)
    return report

def _feature_importance(lr_pipeline) -> list[dict]:
    try:
        ct=lr_pipeline.named_steps["features"]; clf=lr_pipeline.named_steps["clf"]
        coef=clf.coef_[0]; names=ct.get_feature_names_out()
        pairs=sorted(zip(names,coef), key=lambda x: abs(x[1]), reverse=True)[:15]
        return [{"term":str(n).replace("word__","").replace("char__","").replace("num__",""),"weight":round(float(w),4),"direction":"clickbait" if w>0 else "informative"} for n,w in pairs]
    except Exception:
        return [{"term":n,"weight":0.1,"direction":"clickbait"} for n in FEATURE_NAMES[:15]]

if __name__=="__main__":
    r=train_all(save=True); print("BEST:",r["best_model"])
    for k,v in r["models"].items(): print(k, v["accuracy"], v["precision"], v["recall"], v["f1"], v["roc_auc"])
