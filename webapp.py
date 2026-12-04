"""Investment Master web service. Single process, HTTPS in hosted mode."""
import os,json,time,threading,datetime as dt,hashlib,secrets,re,math
from pathlib import Path
from contextlib import asynccontextmanager
from collections import defaultdict,deque
from fastapi import FastAPI,Request,HTTPException,Depends
from fastapi.responses import FileResponse,JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel,Field
from sqlalchemy import create_engine,MetaData,Table,Column,String,Text,Integer,select,insert,update,delete
from sqlalchemy.exc import IntegrityError
from data_engine import now,stamp,SCHEDULE,scan_market,collect_brief,policy,conditions,rank,company,financial,dart_financial,backtest,eligible,universe,news,classify_news,QUERIES
ROOT=Path(__file__).resolve().parent
DB=os.getenv('DATABASE_URL') or 'sqlite:///'+str(ROOT/'radar.sqlite3')
if DB.startswith('postgres://'):DB=DB.replace('postgres://','postgresql+psycopg://',1)
if DB.startswith('postgresql://'):DB=DB.replace('postgresql://','postgresql+psycopg://',1)
engine=create_engine(DB,pool_pre_ping=True,connect_args={'check_same_thread':False,'timeout':30} if DB.startswith('sqlite') else {})
meta=MetaData()
users=Table('radar_users',meta,Column('id',String(64),primary_key=True),Column('email',String(254),unique=True,nullable=False),Column('password',Text,nullable=False),Column('profile',Text,nullable=False))
sessions=Table('radar_sessions',meta,Column('token',String(64),primary_key=True),Column('user_id',String(64),nullable=False),Column('expires',Integer,nullable=False))
store=Table('radar_store',meta,Column('key',String(100),primary_key=True),Column('value',Text,nullable=False))
HOSTED=os.getenv('RADAR_HOSTED')=='1';ALLOW=os.getenv('DATA_USE_APPROVED')=='1';INVITE=os.getenv('RADAR_INVITE_CODE','');ENABLE=os.getenv('RADAR_DISABLE_WORKER')!='1'
DATA_ENABLED=not HOSTED or ALLOW
# Explicit opt-in for disposable, invite-only hosted testing. Never a persistent database.
TEMPORARY_BETA=HOSTED and DB.startswith('sqlite') and os.getenv('RADAR_PERSISTENT_DISK')!='1' and os.getenv('RADAR_EPHEMERAL_BETA')=='1'
lock=threading.RLock()
def loads(x,default=None):
    try:return json.loads(x)
    except (ValueError,TypeError):return default
def read(k,default=None):
    with engine.connect() as c:r=c.execute(select(store.c.value).where(store.c.key==k)).scalar_one_or_none()
    return loads(r,default)
def write(k,v):
    val=json.dumps(v,ensure_ascii=False,allow_nan=False,default=str)
    with lock,engine.begin() as c:
        if c.execute(update(store).where(store.c.key==k).values(value=val)).rowcount==0:c.execute(insert(store).values(key=k,value=val))

class Worker:
    def __init__(self):
        self.stop=threading.Event();self.pending=[];self.active=None;self.last={};self.mutex=threading.Lock();self.thread=threading.Thread(target=self.loop,daemon=True)
    def start(self):self.thread.start()
    def request(self,k):
        with self.mutex:
            if k not in self.pending and self.active!=k:self.pending.append(k)
    def status(self):
        with self.mutex:return {'active':self.active,'queued':list(self.pending)}
    def run(self,k):
        errors=[]
        if k in ('scan','daily'):
            try:write('market',scan_market())
            except Exception as e:errors.append('시세 수집 실패: '+type(e).__name__)
        if k in ('brief','daily'):
            try:write('brief',collect_brief())
            except Exception as e:errors.append('브리핑 수집 실패: '+type(e).__name__)
        if k=='news':
            try:
                n=[]
                for q in QUERIES:
                    try:n+=news(q)
                    except Exception:pass
                if not n:raise ValueError('기사 없음')
                b=read('brief',{}) or {};b['news']=classify_news(n);b['news_fetched']=stamp();write('brief',b)
            except Exception as e:errors.append('뉴스 수집 실패: '+type(e).__name__)
        if k=='daily':
            try:
                s=read('market');b=read('brief');p=policy(s,b);rows,g=rank(s,b,p)
                rep={'time':stamp(),'date':s.get('date') if s else None,'policy':p,'candidates':rows[:10],'errors':errors};write('report_'+str(now().date()),rep);write('report_latest',rep)
            except Exception as e:errors.append('리포트 실패: '+type(e).__name__)
        status=read('status',{}) or {};status[k]={'time':stamp(),'errors':errors};write('status',status)
    def loop(self):
        while not self.stop.is_set():
            try:
                n=now();today=str(n.date());done=set(read('schedule',[]) or [])
                due=[(today+' '+tm,kind) for tm,_,kind in SCHEDULE if tm<=n.strftime('%H:%M') and today+' '+tm not in done and (kind=='brief' or n.weekday()<5)]
                if due:
                    ks={k for _,k in due};ks={'daily'} if 'daily' in ks else ks
                    for k in sorted(ks):self.request(k)
                    done.update(x for x,_ in due);write('schedule',sorted(x for x in done if x[:10]>=str(n.date()-dt.timedelta(days=7))))
                if not read('market') and time.monotonic()-self.last.get('scan',-10000)>3600 and 'daily' not in self.pending:self.request('scan')
                b=read('brief')
                if not b and time.monotonic()-self.last.get('brief',-10000)>1800 and 'daily' not in self.pending:self.request('brief')
                if b:
                    old=b.get('fetched');age=(n-dt.datetime.fromisoformat(old)).total_seconds() if old else 1e9
                    if age>3600 and time.monotonic()-self.last.get('brief',-10000)>3600:self.request('brief')
                    elif time.monotonic()-max(self.last.get('news',-10000),self.last.get('brief',-10000),self.last.get('daily',-10000))>600:self.request('news')
                with self.mutex:self.active=self.pending.pop(0) if self.pending else None;k=self.active
                if k:
                    try:self.run(k)
                    finally:
                        self.last[k]=time.monotonic()
                        if k=='daily':self.last.update(scan=self.last[k],brief=self.last[k])
                        with self.mutex:self.active=None
                else:self.stop.wait(15)
            except Exception:self.stop.wait(30)
worker=Worker()
@asynccontextmanager
async def lifespan(app):
    if HOSTED and DB.startswith('sqlite') and os.getenv('RADAR_PERSISTENT_DISK')!='1' and not TEMPORARY_BETA:raise RuntimeError('Hosted accounts require persistent DATABASE_URL or configured disk')
    if TEMPORARY_BETA:print('WARNING: temporary beta storage; accounts and analysis can disappear on restart or redeploy.',flush=True)
    if HOSTED and not INVITE:raise RuntimeError('Set RADAR_INVITE_CODE for private beta')
    meta.create_all(engine)
    if DATA_ENABLED and ENABLE:worker.start()
    yield
    worker.stop.set()
app=FastAPI(title='투자마스터',lifespan=lifespan,docs_url=None,redoc_url=None,openapi_url=None)
@app.middleware('http')
async def security(req,call_next):
    if req.url.path.startswith('/api') and req.method not in ('GET','HEAD'):
        if req.headers.get('x-radar-request')!='1':return JSONResponse({'detail':'요청 확인 실패'},403)
    response=await call_next(req)
    response.headers['X-Content-Type-Options']='nosniff';response.headers['X-Frame-Options']='DENY';response.headers['Referrer-Policy']='same-origin';response.headers['Content-Language']='ko'
    response.headers['Content-Security-Policy']="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    if req.url.path.startswith('/api'):response.headers['Cache-Control']='no-store'
    return response
@app.get('/')
def index():return FileResponse(ROOT/'docs'/'index.html')
@app.get('/health')
def health():return {'ok':True}
def digest(x):return hashlib.sha256(x.encode()).hexdigest()
def pw_hash(p,salt=None):
    salt=salt or secrets.token_hex(16);return salt+':'+hashlib.scrypt(p.encode(),salt=bytes.fromhex(salt),n=2**14,r=8,p=1,dklen=32).hex()
def profile_default():return {'style':'balanced','period':'medium','exclude':False,'watch':[],'holdings':[],'cash':0,'journal':[],'alerts':[],'mode':'auto','manual':{'r5':3,'vm':1.3,'up':3,'cap':1000,'hot':15}}
def get_user(req:Request):
    token=req.cookies.get('radar_session','')
    if not token:return None
    with engine.connect() as c:
        r=c.execute(select(users).join(sessions,users.c.id==sessions.c.user_id).where(sessions.c.token==digest(token),sessions.c.expires>int(time.time()))).mappings().first()
    return dict(r) if r else None
def auth(req:Request):
    u=get_user(req)
    if not u:raise HTTPException(401,'로그인해 주세요.')
    return u
attempts=defaultdict(deque);attemptlock=threading.Lock()
def limit(req,kind,maxn=10,window=300):
    ip=req.client.host if req.client else 'local';key=(ip,kind);n=time.monotonic()
    with attemptlock:
        q=attempts[key]
        while q and q[0]<n-window:q.popleft()
        if len(q)>=maxn:raise HTTPException(429,'요청이 많습니다. 잠시 후 다시 시도해 주세요.')
        q.append(n)
class Credentials(BaseModel):
    email:str=Field(min_length=3,max_length=254);password:str=Field(min_length=10,max_length=128);invite:str=Field(default='',max_length=200)
def session(uid):
    token=secrets.token_urlsafe(32)
    with engine.begin() as c:
        c.execute(delete(sessions).where(sessions.c.expires<=int(time.time())));c.execute(insert(sessions).values(token=digest(token),user_id=uid,expires=int(time.time())+7*86400))
    res=JSONResponse({'ok':True});res.set_cookie('radar_session',token,max_age=7*86400,httponly=True,secure=HOSTED,samesite='strict',path='/');return res
@app.get('/api/me')
def me(req:Request):
    u=get_user(req);return {'user':{'email':u['email'],'profile':loads(u['profile'],profile_default())} if u else None,'inviteRequired':bool(INVITE),'dataEnabled':DATA_ENABLED,'hosted':HOSTED,'temporaryBeta':TEMPORARY_BETA}
@app.post('/api/signup')
def signup(payload:Credentials,req:Request):
    limit(req,'auth');email=payload.email.strip().lower()
    if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email):raise HTTPException(400,'이메일 형식을 확인해 주세요.')
    if INVITE and not secrets.compare_digest(payload.invite,INVITE):raise HTTPException(403,'초대 코드가 필요합니다.')
    uid=secrets.token_hex(24)
    try:
        with engine.begin() as c:c.execute(insert(users).values(id=uid,email=email,password=pw_hash(payload.password),profile=json.dumps(profile_default(),ensure_ascii=False)))
    except IntegrityError:raise HTTPException(409,'가입할 수 없습니다. 로그인 또는 이메일을 확인하세요.')
    return session(uid)
@app.post('/api/login')
def login(payload:Credentials,req:Request):
    limit(req,'auth');email=payload.email.strip().lower()
    with engine.connect() as c:u=c.execute(select(users).where(users.c.email==email)).mappings().first()
    stored=u['password'] if u else '0'*32+':'+'0'*64
    calc=pw_hash(payload.password,stored.split(':')[0]);ok=secrets.compare_digest(calc,stored)
    if not u or not ok:raise HTTPException(401,'이메일 또는 비밀번호를 확인하세요.')
    return session(u['id'])
@app.post('/api/logout')
def logout(req:Request):
    with engine.begin() as c:c.execute(delete(sessions).where(sessions.c.token==digest(req.cookies.get('radar_session',''))))
    res=JSONResponse({'ok':True});res.delete_cookie('radar_session',path='/');return res
class Holding(BaseModel):
    code:str=Field(pattern=r'^\d{6}$');qty:int=Field(ge=1,le=1000000);cost:float=Field(gt=0,le=1e10,allow_inf_nan=False)
class Alert(BaseModel):
    code:str=Field(pattern=r'^\d{6}$');price:float=Field(gt=0,le=1e10,allow_inf_nan=False);direction:str=Field(pattern=r'^(above|below)$')
class Manual(BaseModel):
    r5:float=Field(ge=-10,le=30);vm:float=Field(ge=1,le=5);up:int=Field(ge=0,le=5);cap:int=Field(ge=0,le=1000000);hot:float=Field(ge=3,le=30)
class Profile(BaseModel):
    style:str=Field(pattern=r'^(stable|balanced|growth)$');period:str=Field(pattern=r'^(short|medium|long)$');exclude:bool=False;watch:list[str]=Field(max_length=50);holdings:list[Holding]=Field(max_length=100);cash:float=Field(ge=0,le=1e12,allow_inf_nan=False);journal:list[str]=Field(max_length=100);alerts:list[Alert]=Field(max_length=50);mode:str=Field(default='auto',pattern=r'^(auto|manual)$');manual:Manual=Manual(r5=3,vm=1.3,up=3,cap=1000,hot=15)
@app.post('/api/profile')
def save_profile(p:Profile,u=Depends(auth)):
    if any(not re.fullmatch(r'\d{6}',x) for x in p.watch) or any(len(x)>1000 for x in p.journal) or len({h.code for h in p.holdings})!=len(p.holdings):raise HTTPException(400,'종목코드·일지 길이·중복 종목 확인')
    val=p.model_dump();val['watch']=list(dict.fromkeys(val['watch']))
    with engine.begin() as c:c.execute(update(users).where(users.c.id==u['id']).values(profile=json.dumps(val,ensure_ascii=False)))
    return {'profile':val}
def require_data():
    if not DATA_ENABLED:raise HTTPException(403,'데이터 배포 권한 확인 전에는 공개 수집을 중지합니다.')
rankcache={};cachelock=threading.Lock()
def get_rank(s,b,p,exclude):
    key=(str(now().date()),s.get('fetched') if s else None,b.get('fetched') if b else None,b.get('news_fetched') if b else None,json.dumps(p,sort_keys=True,ensure_ascii=False),exclude)
    with cachelock:
        if key not in rankcache:
            if len(rankcache)>=16:rankcache.clear()
            rankcache[key]=rank(s,b,p,exclude)
        return rankcache[key]
@app.get('/api/state')
def state(u=Depends(auth)):
    pr={**profile_default(),**loads(u['profile'],{})};s=read('market') if DATA_ENABLED else None;b=read('brief') if DATA_ENABLED else None;b=b or {}
    p=policy(s,b,pr['style'],pr['period'])
    if pr['mode']=='manual':
        p.update(pr['manual']);p['conditions']=conditions(p);p['note']+=' 사용자 설정 적용. 위험·자료 부족 시 신규 추천 중지 유지.'
    rows,groups=get_rank(s,b,p,pr['exclude'])
    bycode={r['code']:r for r in (s or {}).get('rows',[])};hold=[];alerts=[];total=pr['cash'];complete=True
    for h in pr['holdings']:
        r=bycode.get(h['code']);valid=bool(r and r.get('fresh') and eligible(s));price=r['price'] if valid else None
        value=price*h['qty'] if price is not None else None
        if value is not None:total+=value
        else:complete=False
        hold.append({**h,'name':r['name'] if r else h['code'],'price':price,'date':r['date'] if valid else None,'value':value,'profit':value-h['qty']*h['cost'] if value is not None else None,'observe':('60일 평균 아래: 비중 재검토' if price<r['ma60'] else '추세 관찰') if price and r.get('ma60') else '자료 부족'})
    for a in pr['alerts']:
        r=bycode.get(a['code']);v=r['price'] if r and r.get('fresh') and eligible(s) else None
        alerts.append({**a,'name':r['name'] if r else a['code'],'observed':v,'date':r['date'] if v else None,'triggered':None if v is None else (v>=a['price'] if a['direction']=='above' else v<=a['price'])})
    ix={**(s or {}).get('indices',{}),**b.get('indices',{})};ix=[{k:v for k,v in r.items() if k!='series'} for r in ix.values()]
    return {'serverTime':stamp(),'policy':p,'candidates':rows,'themes':groups,'indices':ix,'macro':b.get('macro',[]),'ai':b.get('ai'),'news':b.get('news',[])[:100],'marketDate':s.get('date') if s else None,'marketFetched':s.get('fetched') if s else None,'briefFetched':b.get('news_fetched',b.get('fetched')),'coverage':{'valid':sum(bool(r.get('fresh')) for r in (s or {}).get('rows',[])),'count':s.get('count') if s else 0,'eligible':eligible(s)},'status':read('status',{}) if DATA_ENABLED else {},'worker':worker.status(),'dataEnabled':DATA_ENABLED,'portfolio':{'holdings':hold,'cash':pr['cash'],'total':total if complete else None,'alerts':alerts},'universe':[{k:r[k] for k in ['code','name','theme']} for r in bycode.values()] or universe()[['code','name','theme']].to_dict('records'),'schedule':[{'time':tm,'label':label} for tm,label,_ in SCHEDULE],'report':read('report_latest') if DATA_ENABLED else None,'sources':{'FinanceDataReader':'기본 일봉','Yahoo Finance':'대체 일봉','공공데이터포털':'키 설정됨' if os.getenv('DATA_GO_KR_KEY') else '선택 인증키 필요','KRX Open API':'키 설정됨' if os.getenv('KRX_API_KEY') else '선택 인증키 필요','Open DART':'키 설정됨' if os.getenv('DART_API_KEY') else '선택 인증키 필요','한국은행 ECOS':'키 설정됨' if os.getenv('ECOS_API_KEY') else '선택 인증키 필요','FRED':'거시 관측치','Google News RSS':'기사 제목·원문 링크','pykrx':'선택 조회 / 인증 요구 가능'}}
@app.post('/api/refresh/{kind}')
def refresh(kind:str,req:Request,u=Depends(auth)):
    require_data();limit(req,'refresh',3,600)
    if kind not in ('scan','brief','daily'):raise HTTPException(400,'알 수 없는 작업')
    if not ENABLE:raise HTTPException(503,'자동 수집기가 중지되었습니다.')
    worker.request(kind);return {'queued':True}
@app.get('/api/company/{code}')
def detail(code:str,u=Depends(auth)):
    require_data();d=company(read('market'),code)
    if not d:raise HTTPException(404,'실제 일봉이 아직 없습니다.')
    return d
@app.get('/api/company/{code}/fund')
def fund(code:str,req:Request,u=Depends(auth)):
    require_data();limit(req,'fund',10,300);s=read('market');d=company(s,code)
    if not d:raise HTTPException(404,'실제 일봉 없음')
    key=f'fund_{code}_{d["date"]}';v=read(key)
    if v and (now()-dt.datetime.fromisoformat(v['fetched'])).total_seconds()<3600:return v
    v=financial(code,d['date']);v['fetched']=stamp()
    if os.getenv('DART_API_KEY'):
        try:v['dart']=dart_financial(code)
        except Exception:v['errors'].append('Open DART 조회 실패')
    write(key,v);return v
@app.get('/api/backtest')
def test(u=Depends(auth)):
    require_data();s=read('market');key='backtest_latest';v=read(key)
    if s and v and v.get('fetched')==s['fetched']:return v
    v=backtest(s);v['fetched']=s.get('fetched') if s else None;write(key,v);return v
@app.get('/api/reports')
def reports(u=Depends(auth)):
    require_data()
    with engine.connect() as c:rr=c.execute(select(store.c.key,store.c.value).where(store.c.key.like('report_20%')).order_by(store.c.key.desc()).limit(30)).all()
    return [{'day':k[7:],'data':loads(v)} for k,v in rr]
from kis import KIS
kis_client=KIS(os.getenv('KIS_APP_KEY'),os.getenv('KIS_APP_SECRET')) if os.getenv('KIS_APP_KEY') and os.getenv('KIS_APP_SECRET') else None
quotes={};qlock=threading.Lock()
@app.get('/api/quotes')
def quote(u=Depends(auth)):
    require_data();p=loads(u['profile'],{});codes=list(dict.fromkeys([h['code'] for h in p.get('holdings',[])]+p.get('watch',[])))[:5]
    if not kis_client:return {'available':False,'rows':[],'note':'무료 일봉 모드 · 허용된 증권사 API 미연결'}
    if not (now().weekday()<5 and dt.time(9)<=now().time()<dt.time(15,30)):return {'available':False,'rows':[],'note':'정규장 시간 외 (휴장일 포함 여부는 제공처 확인 필요)'}
    rows=[];errors=[]
    for c in codes:
        with qlock:
            item=quotes.get(c)
            if item and time.monotonic()-item[0]<28:rows.append(item[1]);continue
            try:
                r=kis_client.quote(c);r['time']=stamp();quotes[c]=(time.monotonic(),r);rows.append(r)
            except Exception:errors.append(c+' 조회 실패')
    return {'available':True,'rows':rows,'errors':errors,'note':'KIS REST 조회 시각 기준 · 체결 시각 아님'}
app.mount('/',StaticFiles(directory=ROOT/'docs',html=True),name='web')
