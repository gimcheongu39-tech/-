import os
import tempfile
from datetime import timedelta
from pathlib import Path
import pandas as pd
import numpy as np
from fastapi.testclient import TestClient
from unittest.mock import patch

tmp=tempfile.TemporaryDirectory()
os.environ["DATABASE_URL"]="sqlite:///"+str(Path(tmp.name)/"test.sqlite3")
os.environ["RADAR_DISABLE_WORKER"]="1"
os.environ["RADAR_HOSTED"]="0"
os.environ.pop("RADAR_INVITE_CODE",None)

from webapp import app,profile_default
from engine import metrics,universe
from data_engine import policy,rank,now,financial
from intelligence import validate_flow

def test_real_data_only():
    assert len(universe())==77
    p=policy(None,None)
    assert not p["allow"]
    assert rank(None,None,p)==([],[])

def test_risk_stops_recommendation():
    today=str(now().date())
    p=policy({"indices":{"KOSPI":{"date":today,"r5":-9,"r20":-6,"change":-5}}},None)
    assert not p["allow"]

def test_price_metrics():
    # Synthetic fixture only for mathematical unit testing, never served by the app.
    d=pd.DataFrame({"Close":np.arange(100.,170.),"Volume":1000.},index=pd.bdate_range("2025-01-01",periods=70))
    r=metrics(d)
    assert r["price"]==169
    assert r["vm"]==1
    assert abs(r["r5"]-(169/164-1)*100)<1e-9

def test_invalid_flow_rejected():
    for item in [1.0,None,pd.DataFrame({"x":[1]})]:
        try:validate_flow(item,"2025-02-01")
        except ValueError:pass
        else:raise AssertionError("invalid flow accepted")

def test_financial_missing_data_safe():
    with patch("data_engine.krx_fund",side_effect=ValueError),patch("data_engine.krx_flow",return_value=1.0):
        r=financial("005930","2025-02-01")
        assert "flow" not in r and "fund" not in r and len(r["errors"])==2

def test_profile_isolation_and_missing_prices():
    headers={"X-Radar-Request":"1"}
    with TestClient(app) as a:
        b=TestClient(app)
        assert a.get("/health").json()=={"ok":True}
        assert a.get("/").status_code==200
        assert a.get("/app.js").status_code==200
        assert a.get("/api/state").status_code==401
        assert a.post("/api/signup",json={"email":"a@example.test","password":"safe-test-123"}).status_code==403
        assert a.post("/api/signup",headers=headers,json={"email":"a@example.test","password":"safe-test-123"}).status_code==200
        p=profile_default();p["holdings"]=[{"code":"005930","qty":2,"cost":100}];p["cash"]=1000
        assert a.post("/api/profile",headers=headers,json=p).status_code==200
        s=a.get("/api/state").json()
        assert s["portfolio"]["total"] is None and s["portfolio"]["holdings"][0]["price"] is None
        assert s["candidates"]==[]
        assert b.post("/api/signup",headers=headers,json={"email":"b@example.test","password":"safe-test-123"}).status_code==200
        assert b.get("/api/me").json()["user"]["profile"]["holdings"]==[]
        assert a.get("/api/me").json()["user"]["profile"]["cash"]==1000
        assert a.post("/api/logout",headers=headers).status_code==200
        assert a.get("/api/state").status_code==401

def test_index_history_without_volume():
    import datetime as dt
    from data_engine import fetch_index
    sample=pd.DataFrame({"Close":np.arange(100.,130.)},index=pd.bdate_range("2025-01-01",periods=30))
    with patch("data_engine.fdr_read",return_value=sample):
        r=fetch_index("KOSPI",dt.date(2025,1,1),dt.date(2025,3,1))
    assert r["value"]==129 and r["source"]=="FinanceDataReader"
    assert len(r["series"])==30
