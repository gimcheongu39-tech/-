"""Rule-based analytics. No synthetic market data."""
import datetime as dt
from io import StringIO
from xml.etree import ElementTree as ET
from email.utils import parsedate_to_datetime
import re
import numpy as np
import pandas as pd
import requests
from engine import clean

TOPICS={
'반도체':('HBM','반도체','D램','메모리','엔비디아'), '조선':('조선','LNG선','선박','조선소'),
'전력기기':('전력망','변압기','송전','데이터센터','전력기기'), '방산':('방산','국방비','군비','무기 수출'),
'원전·에너지':('원전','SMR','원자력','에너지'), '금융':('은행','금리','가계대출','주주환원'),
'K푸드':('식품 수출','K푸드','라면'), '화장품':('화장품','K뷰티'), '로봇':('로봇','휴머노이드'),
'자동차':('자동차','완성차','관세'), '2차전지':('배터리','이차전지','2차전지','전기차'),
'바이오':('바이오','임상','FDA'), 'AI·플랫폼':('인공지능','AI 투자','플랫폼','클라우드'),
'통신':('통신','5G','6G'), '엔터':('K팝','K-pop','엔터','공연')}
POS=('수주','증설','승인','상향','확대','호조','성장','흑자','최고','급증','완화')
NEG=('축소','하향','감소','적자','둔화','제재','규제','중단','실패','급락','부진','지연')
MACRO={'DEXKOUS':('원/달러 환율','원/USD'),'DGS10':('미국 10년 국채금리','%'),'DFF':('미국 실효 연방기금금리','%'),'VIXCLS':('VIX','지수'),'DCOILWTICO':('WTI','USD/배럴')}

def rotation(t,hist):
    if t.empty:return pd.DataFrame()
    rows=[]
    for r in t[t.fresh & t.theme.ne('미분류')].itertuples():
        d=clean(hist[r.code]); c=d.Close; v=d.Volume
        if len(c)<31:continue
        prior=(c.iloc[-6]/c.iloc[-11]-1)*100
        prevvol=v.iloc[-30:-10].mean()
        if prevvol<=0:continue
        rows.append((r.theme,r.code,r.r5,prior,r.vm,v.iloc[-10:-5].mean()/prevvol))
    a=pd.DataFrame(rows,columns=['theme','code','now','prev','volume','prev_volume'])
    if a.empty:return a
    out=a.groupby('theme').agg(n=('code','size'),now=('now','median'),prev=('prev','median'),volume=('volume','median'),prev_volume=('prev_volume','median'),breadth=('now',lambda x:100*(x>0).mean())).reset_index()
    out['accel']=out.now-out.prev
    out['rank_gain']=out.prev.rank(ascending=False,method='min')-out.now.rank(ascending=False,method='min')
    out['phase']=np.select([out.n<3,(out.now>0)&(out.accel>0)&(out.volume>=1.2)&(out.breadth>=60),(out.now>0)&(out.accel<0),(out.now<0)&(out.accel<0),out.now>0],['표본 부족','유입 가속 관찰','상승 둔화','약화 관찰','상승 유지'],default='혼조')
    return out.sort_values('now',ascending=False)

def timing(df,hot=15):
    d=clean(df);c=d.Close;v=d.Volume
    if len(d)<61:raise ValueError('61거래일 이상 필요')
    p=float(c.iloc[-1]);ma20=float(c.tail(20).mean());ma60=float(c.tail(60).mean());priorhi=float(c.iloc[-21:-1].max());priorlo=float(c.iloc[-21:-1].min());risk=float(c.pct_change().tail(20).std()*100)
    volbase=float(v.iloc[-21:-1].mean());vr=float(v.iloc[-1]/volbase) if volbase>0 else None
    dist=(p/ma20-1)*100
    if p<ma60:status='중기 추세 약화 / 비중 재검토'
    elif p<ma20:status='단기 추세 약화 / 관찰'
    elif dist>hot:status='과열 / 추격 진입 경계'
    elif p>priorhi and vr is not None and vr>=1.5:status='거래량 동반 돌파 관찰'
    elif ma20>=ma60 and 0<=dist<=3:status='20일선 부근 눌림 관찰'
    else:status='조건 미충족 / 대기'
    return dict(price=p,ma20=ma20,ma60=ma60,priorhi=priorhi,priorlo=priorlo,vol_ratio=vr,volatility=risk,status=status,date=str(d.index[-1].date()),dist=dist)

def number(v):
    try:return float(str(v).replace(',','').replace('배','').replace('%','').replace('원','').strip())
    except (ValueError,TypeError):return np.nan

def valuation(price,eps,bps,per,pbr):
    rows=[]
    for method,base,multiple in [('PER',eps,per),('PBR',bps,pbr)]:
        if not all(np.isfinite(x) and x>0 for x in [price,base,multiple]):continue
        for label,factor in [('보수적',.8),('기준',1.),('낙관적',1.2)]:
            p=base*multiple*factor;rows.append([method,label,base,multiple*factor,p,(p/price-1)*100])
    return pd.DataFrame(rows,columns=['방식','시나리오','주당 지표(원)','가정 배수','시나리오 가격(원)','현재가 대비(%)'])

def get(url,params=None):
    r=requests.get(url,params=params,timeout=(5,15));r.raise_for_status();return r

def parse_feed(xml,now=None):
    now=now or dt.datetime.now(dt.timezone.utc);rows=[]
    for item in ET.fromstring(xml).findall('./channel/item'):
        title=(item.findtext('title') or '').strip();link=(item.findtext('link') or '').strip();source=item.findtext('source') or '출처 미상'
        try:pub=parsedate_to_datetime(item.findtext('pubDate')).astimezone(dt.timezone.utc)
        except (TypeError,ValueError,AttributeError):continue
        if title and link.startswith('https://') and now-dt.timedelta(days=7)<=pub<=now+dt.timedelta(minutes=5):rows.append(dict(title=title,source=source,date=pub.isoformat(),url=link))
    return rows

def news(query):
    return parse_feed(get('https://news.google.com/rss/search',{'q':query+' when:7d','hl':'ko','gl':'KR','ceid':'KR:ko'}).content)[:30]

def classify_news(items):
    seen=set();rows=[]
    for item in items:
        title=item['title'];key=re.sub(r'[^\w]','',title.lower())
        if key in seen:continue
        seen.add(key)
        tags=[theme for theme,words in TOPICS.items() if any(w.lower() in title.lower() for w in words)]
        pos=[w for w in POS if w in title];neg=[w for w in NEG if w in title]
        rows.append({**item,'themes':', '.join(tags) or '미분류','theme_list':tags,'tone':'혼재' if pos and neg else '긍정 키워드' if pos else '부정 키워드' if neg else '중립/미판정','keywords':', '.join(pos+neg)})
    return sorted(rows,key=lambda x:x['date'],reverse=True)

def macro_series(code):
    r=get('https://fred.stlouisfed.org/graph/fredgraph.csv',{'id':code,'cosd':str(dt.date.today()-dt.timedelta(days=60))})
    d=pd.read_csv(StringIO(r.text));s=pd.Series(pd.to_numeric(d[code],errors='coerce').values,index=pd.to_datetime(d.iloc[:,0])).dropna().sort_index()
    if len(s)<6:raise ValueError('관측값 부족')
    return s

def validate_flow(raw,end):
    cols=['외국인합계','기관합계']
    if not isinstance(raw,pd.DataFrame) or not raw.columns.is_unique or not set(cols).issubset(raw.columns):raise ValueError('수급 자료 형식 오류')
    d=raw[cols].copy();d.index=pd.to_datetime(d.index.astype(str));d=d.sort_index();d=d[~d.index.duplicated(keep='last')].loc[:pd.Timestamp(end)].apply(pd.to_numeric,errors='coerce').dropna().tail(20)
    if len(d)<20 or d.index[-1]!=pd.Timestamp(end) or not np.isfinite(d.to_numpy(dtype=float)).all() or (d==0).all().all():raise ValueError('20일 자료 부족·기준일 불일치·전부 0 응답')
    return d

def krx_flow(code,end):
    from pykrx import stock
    end=pd.Timestamp(end);start=end-pd.Timedelta(days=50)
    raw=stock.get_market_trading_value_by_date(start.strftime('%Y%m%d'),end.strftime('%Y%m%d'),code,on='순매수')
    return validate_flow(raw,end)

def krx_fund(code,date):
    from pykrx import stock
    stamp=pd.Timestamp(date).strftime('%Y%m%d');d=stock.get_market_fundamental_by_date(stamp,stamp,code)
    if not isinstance(d,pd.DataFrame) or d.empty or pd.Timestamp(d.index[-1]).date()!=pd.Timestamp(date).date():raise ValueError('기준일 자료 없음')
    out={k:number(d.iloc[-1].get(k)) for k in ['EPS','BPS','PER','PBR','DIV']}
    if not any(np.isfinite(out[k]) and out[k]>0 for k in ['EPS','BPS']):raise ValueError('유효한 주당 지표 없음')
    return out
