from pathlib import Path
import numpy as np
import pandas as pd

ROOT=Path(__file__).resolve().parent

def universe():
    return pd.read_csv(ROOT/'themes.csv',dtype={'code':str}).drop_duplicates('code')

def clean(df):
    if not isinstance(df,pd.DataFrame): raise ValueError('가격 데이터 형식 오류')
    d=df.copy()
    d.index=pd.to_datetime(d.index)
    if d.index.tz is not None: d.index=d.index.tz_localize(None)
    d=d[~d.index.duplicated(keep='last')].sort_index()
    for k in ['Close','Volume']:
        d[k]=pd.to_numeric(d[k],errors='coerce')
    return d.dropna(subset=['Close','Volume']).loc[lambda x:(x.Close>0)&(x.Volume>=0)&np.isfinite(x.Close)&np.isfinite(x.Volume)]

def metrics(df):
    d=clean(df)
    if len(d)<26: raise ValueError('26 거래일 미만')
    c,v=d.Close,d.Volume
    base=v.iloc[-25:-5].mean()
    if base<=0: raise ValueError('기준 거래량 0')
    delta=c.pct_change(fill_method=None)
    p=float(c.iloc[-1]); ma20=float(c.tail(20).mean())
    ma60=float(c.tail(60).mean()) if len(c)>=60 else np.nan
    r5=float((p/c.iloc[-6]-1)*100); r20=float((p/c.iloc[-21]-1)*100)
    vm=float(v.tail(5).mean()/base); up=int((delta.tail(5)>0).sum())
    high20=float(c.tail(20).max())
    return dict(date=d.index[-1].strftime('%Y-%m-%d'),price=p,r5=r5,r20=r20,vm=vm,up=up,turnover=float((c*v).tail(5).mean()/1e8),ma20=ma20,ma60=ma60,dist20=(p/ma20-1)*100,drawdown=(p/high20-1)*100)

def table(u,hist,caps):
    rows=[]; errors=[]
    for row in u.itertuples(index=False):
        if row.code not in hist:
            errors.append(row.code);continue
        try: rows.append({**row._asdict(),**metrics(hist[row.code]),'cap':caps.get(row.code,np.nan)})
        except (ValueError,KeyError,IndexError): errors.append(row.code)
    t=pd.DataFrame(rows)
    if t.empty:return t,errors
    t['fresh']=t.date.eq(t.date.max())
    t['score']=(.45*t.r5.clip(-20,30)/30+.30*t.vm.clip(0,4)/4+.25*t.up/5)*100
    return t,errors

def screen(t,r5=10,vm=2,up=3,cap=1000,turn=0,overheat=25):
    if t.empty:return t.copy()
    mask=t.fresh & (t.r5>=r5)&(t.vm>=vm)&(t.up>=up)&(t.turnover>=turn)&(t.dist20<=overheat)
    if cap>0:mask &= t.cap.notna() & (t.cap>=cap)
    return t[mask].sort_values('score',ascending=False)

def groups(t,hits):
    if t.empty:return pd.DataFrame()
    valid=t[t.fresh & t.theme.ne('미분류')]
    rows=[]
    for theme,g in valid.groupby('theme'):
        h=hits[hits.theme==theme]; med=float(g.r5.median()); breadth=float((g.r5>0).mean())
        rows.append(dict(theme=theme,n=len(g),hits=len(h),hit_rate=len(h)/len(g)*100,median=med,vm=g.vm.median(),breadth=breadth*100,score=0.5*len(h)/len(g)*100+0.3*breadth*100+0.2*max(0,min(100,med*5))))
    return pd.DataFrame(rows).sort_values('score',ascending=False) if rows else pd.DataFrame()

def followers(t,hits,theme,cap=1000,turn=0,overheat=25):
    h=hits[hits.theme==theme].sort_values('score',ascending=False)
    if h.empty:return t.iloc[0:0]
    lead=h.iloc[0]; g=t[t.fresh & t.theme.eq(theme) & ~t.code.isin(h.code) & (t.r5>=0)&(t.r5<lead.r5)&(t.vm>=1)&(t.price>=t.ma20)&(t.turnover>=turn)&(t.dist20<=overheat)]
    if cap>0:g=g[g.cap.notna() & (g.cap>=cap)]
    return g.sort_values('score',ascending=False)
