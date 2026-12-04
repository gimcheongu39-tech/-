'use strict';
const $=id=>document.getElementById(id), preview=location.protocol==='file:'||location.hostname.endsWith('.github.io');
let page='home',me=null,data=null,category='all',inviteRequired=false,hosted=false,dataEnabled=true,quotes=null,busy=false,generation=0,term='',newsFilter='all';
const names={home:'오늘의 시장',stocks:'기업 찾기',market:'테마·경제',news:'뉴스 브리핑',portfolio:'내 자산',history:'분석 기록',settings:'설정·데이터'};
const esc=x=>String(x??'').replace(/[&<>"']/g,a=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]));
const fmt=(x,d=0)=>x==null||!Number.isFinite(Number(x))?'—':Number(x).toLocaleString('ko-KR',{maximumFractionDigits:d,minimumFractionDigits:d});
const won=x=>x==null?'—':fmt(x)+'원',pct=x=>x==null?'—':(x>0?'+':'')+fmt(x,1)+'%',cls=x=>x>0?'up':x<0?'down':'';
const safeLink=x=>{try{const u=new URL(x);return u.protocol==='https:'?esc(u.href):'#'}catch{return '#'}};
const ds=x=>x?esc(String(x).replace('T',' ').slice(0,16)):'—';
const defaults={style:'balanced',period:'medium',mode:'auto',manual:{r5:3,vm:1.3,up:3,cap:1000,hot:15},exclude:false,watch:[],holdings:[],cash:0,journal:[],alerts:[]};
const profile=()=>me?.profile||defaults;
const schedule=[{time:'07:30',label:'세계 경제 아침 브리핑'},{time:'08:30',label:'개장 전 검색 조건 재평가'},{time:'16:30',label:'장 마감 종가·테마 분석'},{time:'18:00',label:'일일 리포트'},{time:'23:30',label:'야간 국제 뉴스'}];
const d=()=>data||{policy:{state:'데이터 연결 대기',conditions:[],reasons:[],allow:false,note:'실제 지수 확보 후 검색 조건을 자동으로 결정합니다.'},indices:[],macro:[],themes:[],candidates:[],news:[],coverage:{valid:0,count:0,eligible:false},portfolio:{holdings:[],alerts:[],cash:0,total:null},sources:{},schedule,universe:[],worker:{}};
async function api(path,method='GET',body){
 if(preview)throw Error('이 화면은 정적 미리보기입니다. 서버 배포 후 사용할 수 있습니다.');
 const res=await fetch('/api/'+path,{method,headers:{'Content-Type':'application/json','X-Radar-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 let j;try{j=await res.json()}catch{throw Error('서버 응답을 읽지 못했습니다.')}
 if(!res.ok)throw Error(typeof j.detail==='string'?j.detail:'입력값 또는 서버 상태를 확인하세요.');return j;
}
function notify(s){$('notice').textContent=s;$('notice').classList.remove('hidden')}
function clearNotice(){$('notice').classList.add('hidden')}
const btn=(label,attr,primary=false)=>'<button class="button'+(primary?' primary':'')+'" '+attr+'>'+esc(label)+'</button>';
function empty(title,desc,icon='⌕'){return '<div class="empty"><span class="emptyicon">'+icon+'</span><b>'+esc(title)+'</b><p>'+esc(desc)+'</p></div>'}
function intro(label,title,sub){return '<div class="intro"><span class="eyebrow">'+esc(label)+'</span><h1>'+esc(title)+'</h1><p>'+esc(sub)+'</p></div>'}
function section(title,sub='',action=''){return '<div class="section-head"><div><h2>'+esc(title)+'</h2><p>'+esc(sub)+'</p></div>'+action+'</div>'}
function panel(title,body,action=''){return '<div class="panel"><div class="panel-head"><h3>'+esc(title)+'</h3>'+action+'</div>'+body+'</div>'}
function metrics(){
 const a=d(),list=['KOSPI','KOSDAQ','NASDAQ','USD/KRW'];
 return '<div class="metrics">'+list.map(n=>{
 const o=n==='USD/KRW'?a.macro.find(x=>x.code==='DEXKOUS'):a.indices.find(x=>x.name===n);
 return '<div class="metric"><div class="row"><b>'+esc(n==='USD/KRW'?'원·달러 환율':n)+'</b><span class="small">'+(o?'일별':'미연결')+'</span></div><div class="num">'+fmt(o?.value,2)+'</div><span class="small '+cls(o?.change??o?.change5)+'">'+(o?n==='USD/KRW'?'5관측치 '+fmt(o.change5,1)+'원':pct(o.change):'실제 데이터 대기')+'</span><span class="small">'+(o?esc(o.date+' · '+o.source):'—')+'</span></div>';
 }).join('')+'</div>';
}
function policyCard(){
 const p=d().policy;
 return '<div class="panel market-policy"><div class="policy-left"><div class="row"><span class="eyebrow">오늘의 시장 판단</span><span class="pill green">'+(profile().mode==='auto'?'자동 검색':'직접 설정')+'</span></div><div class="state">'+esc(p.state)+'</div>'+((p.reasons||[]).length?p.reasons.map(x=>'<p>'+esc(x)+'</p>').join(''):'<p>코스피, 국내외 경제와 위험 신호를 분석합니다.</p>')+'<p>'+(p.allow?'조건에 맞는 기업을 탐색합니다.':'자료가 부족하거나 위험이 크면 신규 후보 추천을 보류합니다.')+'</p></div><div class="policy-right"><div class="row"><h3>오늘 어떤 기업을 찾나요?</h3>'+btn('설정','data-go="settings"')+'</div>'+((p.conditions||[]).length?'<ul>'+p.conditions.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul>':'<p>실제 시장 데이터 확보 후 검색 기준을 자동으로 결정합니다.</p>')+'<details><summary>기준을 정한 이유 · 전문 지표</summary><p>'+esc(p.note)+'</p><p>점수는 상승 확률이 아닙니다. 기본 뉴스 분석은 제목 키워드 기반입니다. 선택 AI 브리핑도 기사 사실 검증은 아닙니다.</p></details></div></div>';
}
function stockCard(r,i){
 const saved=profile().watch.includes(r.code),entry=r.entry?fmt(r.entry[0])+'~'+won(r.entry[1])+' (20일 평균 부근)':'평균 가격 조건 미충족';
 return '<article class="stock"><div class="row"><span class="rank">RANK '+String(i+1).padStart(2,'0')+'</span><span class="pill green">'+esc(r.kind||'관찰 후보')+' · '+esc(r.theme)+'</span></div><div class="stock-title"><span class="symbol">'+esc(r.name.slice(0,1))+'</span><div><h3>'+esc(r.name)+'</h3><p class="small">'+esc(r.code)+' · '+esc(r.date)+' 종가</p></div><div class="price"><strong>'+won(r.price)+'</strong><span class="small '+cls(r.r5)+'">5일 '+pct(r.r5)+'</span></div></div><div class="stats"><div><span>탐색 점수</span><strong>'+fmt(r.score,1)+' / 100</strong></div><div><span>평소보다 거래</span><strong>'+fmt(r.vm,1)+'배</strong></div><div><span>테마 흐름</span><strong>'+esc(r.phase||'미확인')+'</strong></div></div><div class="why"><b>왜 주목하나요?</b>'+esc(r.reason)+'</div><div class="why"><b>언제 관심을 가져볼까요?</b>'+esc(entry)+' · '+esc(r.status)+'</div><div class="risk">주의: '+esc(r.risk)+'</div><div class="stock-foot">'+btn(saved?'★ 저장됨':'☆ 관심 기업','data-watch="'+esc(r.code)+'"')+btn('상세 분석 →','data-detail="'+esc(r.code)+'"',true)+'</div></article>';
}
function noCandidates(){
 const a=d();
 return empty(!data?'실제 데이터 연결 대기':!a.dataEnabled?'데이터 권한 확인 필요':!a.coverage.eligible?'신뢰할 수 있는 자료 부족':!a.policy.allow?'위험 관리 우선':'현재 조건에 맞는 기업 없음',!data?'실제 시세를 수집하면 기업명과 추천 이유가 표시됩니다.':!a.coverage.eligible?'기준일과 유효 종목 수가 확보되어야 합니다.':'조건에 맞지 않는 기업을 억지로 추천하지 않습니다.');
}
function themesCard(all=false){
 let list=all?d().themes:d().themes.slice(0,5);
 return panel('주목할 테마',list.length?list.map(x=>'<div class="theme-row"><b>'+esc(x.theme)+'</b><span class="small '+cls(x.median)+'">'+pct(x.median)+' · '+fmt(x.score,1)+'점</span><progress max="100" value="'+Math.max(0,Math.min(100,x.score))+'"></progress><span class="small">'+esc(x.phase||'흐름 미확인')+' · '+fmt(x.n)+'개 기업</span><span class="small">순위 변화 '+fmt(x.rank_gain)+'</span></div>').join(''):empty('테마 순위 대기','실제 거래량과 주가를 비교해 강도를 계산합니다.','▥'),all?'':btn('전체','data-go="market"'));
}
function article(n){return '<div class="article"><a href="'+safeLink(n.url)+'" target="_blank" rel="noopener noreferrer">'+esc(n.title)+' ↗</a><p class="small">'+esc(n.source)+' · '+ds(n.date)+' · '+esc(n.themes||'미분류')+' · '+esc(n.tone||'')+'</p></div>'}
function home(){
 const a=d();
 return intro('MARKET OVERVIEW','오늘의 투자 리서치','시장의 변화를 빠르게 포착하고, 투자 기회를 발견하세요.')+metrics()+policyCard()+(a.ai?panel('AI 시장 브리핑','<p>'+esc(a.ai.text)+'</p><p class="small">'+ds(a.ai.time)+' · '+esc(a.ai.source)+' · 기사 본문 미검증</p>'):'')+section('오늘의 추천 기업',a.marketDate?a.marketDate+' 종가 · 실제 자료 '+a.coverage.valid+'/'+a.coverage.count:'실제 데이터 수집 후 표시 · 최대 10개',btn('기업 더 보기 →','data-go="stocks"'))+'<div class="dashboard"><div class="stack">'+(a.candidates.length?a.candidates.slice(0,5).map(stockCard).join(''):noCandidates())+'</div><aside class="stack">'+themesCard()+panel('주요 뉴스',a.news.length?a.news.slice(0,4).map(article).join(''):empty('뉴스 수집 대기','기사 제목, 발행일, 원문 링크를 제공합니다.','≡'),btn('전체','data-go="news"'))+'</aside></div>';
}
function stocks(){
 const a=d(),cats=[['all','종합 후보'],['leader','대장주 후보'],['follower','후발주 후보'],['pullback','평균 가격 부근'],['breakout','상승 추세'],['watch','관심 기업']];let list=a.candidates;
 if(category==='leader')list=list.filter(x=>x.kind==='대장주 후보');
 if(category==='follower')list=list.filter(x=>x.kind==='후발주 후보');
 if(category==='pullback')list=list.filter(x=>x.status.includes('눌림'));
 if(category==='breakout')list=list.filter(x=>x.status.includes('돌파'));
 if(category==='watch')list=list.filter(x=>profile().watch.includes(x.code));
 return intro('STOCK EXPLORER','기업 찾기','기업의 실제 가격, 추천 근거와 위험 요인을 비교하세요.')+panel('기업명 또는 종목코드로 검색','<input id="stockSearch" aria-label="기업 검색" placeholder="기업명 또는 6자리 코드" value="'+esc(term)+'"><div id="searchResults"></div>')+section('관찰 후보','기술적 후보입니다. 실적·수급·가치는 상세 분석에서 확인하세요.')+'<div class="tabs">'+cats.map(([k,n])=>'<button class="tab '+(k===category?'selected':'')+'" data-cat="'+k+'">'+esc(n)+'</button>').join('')+'</div><div class="stack">'+(list.length?list.slice(0,10).map(stockCard).join(''):category==='all'?noCandidates():empty('해당 후보 없음','조건을 만족하는 실제 후보만 표시합니다.'))+'</div>';
}
function market(){
 const a=d();
 return intro('MARKET & THEMES','테마와 경제','어느 산업에 관심이 모이는지, 시장 위험은 어떻게 변하는지 확인합니다.')+metrics()+policyCard()+'<div class="two">'+themesCard(true)+panel('경제 지표',a.macro.length?a.macro.map(x=>'<div class="article row"><div><b>'+esc(x.name)+'</b><p class="small">'+esc(x.date+' · '+x.source)+'</p></div><strong>'+fmt(x.value,2)+' '+esc(x.unit)+'</strong></div>').join(''):empty('경제지표 대기','FRED 및 선택 ECOS 연동 자료입니다.','▥'))+'</div>';
}
function newsPage(){
 const a=d(),themes=[...new Set(a.news.flatMap(x=>x.theme_list||[]))],list=a.news.filter(x=>newsFilter==='all'||x.theme_list?.includes(newsFilter));
 return intro('NEWS BRIEFING','국내외 뉴스','뉴스 제목에서 산업 관련 키워드를 찾습니다. 기사 내용의 검증이나 주가 예측은 아닙니다.')+panel('주요 뉴스','<div class="row"><span class="small">수집 시각 '+ds(a.briefFetched)+'</span>'+btn('뉴스·경제 갱신','data-job="brief"')+'</div><div class="margintop field"><label>관련 산업</label><select id="newsFilter"><option value="all">전체 산업</option>'+themes.map(x=>'<option '+(x===newsFilter?'selected':'')+' value="'+esc(x)+'">'+esc(x)+'</option>').join('')+'</select></div>'+(list.length?list.map(article).join(''):empty('뉴스 자료 대기','실제 기사 제목만 표시합니다.','≡')));
}
const field=(name,label,type='text',value='',attrs='')=>'<div class="field"><label>'+esc(label)+'</label><input name="'+esc(name)+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></div>';
function selectField(name,label,choices,value){return '<div class="field"><label>'+esc(label)+'</label><select name="'+esc(name)+'">'+choices.map(([k,v])=>'<option value="'+esc(k)+'" '+(String(k)===String(value)?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select></div>'}
function form(id,fields,label='저장'){return '<form id="'+id+'"><div class="controls">'+fields+'</div><button class="button primary">'+esc(label)+'</button></form>'}
function quoteHTML(){
 if(!quotes)return '<p class="small">장중 현재가 조회 대기 · 기본 무료 일봉 모드</p>';
 return '<p class="small">'+esc(quotes.note)+'</p>'+quotes.rows.map(r=>'<div class="article row"><b>'+esc(d().universe.find(x=>x.code===r.code)?.name||r.code)+'</b><span>'+won(r.price)+' <span class="'+cls(r.change)+'">'+pct(r.change)+'</span><br><small>'+ds(r.time)+'</small></span></div>').join('')+(quotes.errors||[]).map(x=>'<p class="risk">'+esc(x)+'</p>').join('');
}
function portfolio(){
 if(!me)return intro('MY PORTFOLIO','내 자산','회원별로 보유 종목과 관심 기업을 저장합니다.')+empty('로그인이 필요합니다.','서버 연결 후 PC와 휴대폰에서 동일한 투자 기록을 확인할 수 있습니다.','▣')+btn('로그인 / 회원가입','data-login="1"',true);
 const pr=profile(),p=d().portfolio;
 const metric=(n,v)=>'<div class="metric"><span class="small">'+esc(n)+'</span><div class="num">'+esc(v)+'</div></div>';
 const rows=p.holdings.map(x=>'<tr><td>'+btn(x.name,'data-detail="'+esc(x.code)+'"')+'</td><td>'+fmt(x.qty)+'</td><td>'+won(x.cost)+'</td><td>'+won(x.price)+'<br><small>'+esc(x.date||'미확인')+'</small></td><td class="'+cls(x.profit)+'">'+won(x.profit)+'</td><td>'+esc(x.observe)+'</td><td><button class="delete" data-removeholding="'+esc(x.code)+'">삭제</button></td></tr>').join('');
 const holdingForm=form('holdingForm',field('code','종목코드 (6자리)','text','','pattern="[0-9]{6}" required')+field('qty','보유 수량','number','','min="1" max="1000000" required')+field('cost','평균 매수단가 (원)','number','','min="1" required'),'등록 / 수정');
 const watch=pr.watch.map(c=>'<div class="search-row">'+btn(d().universe.find(x=>x.code===c)?.name||c,'data-detail="'+esc(c)+'"')+'<button class="delete" data-watch="'+esc(c)+'">삭제</button></div>').join('');
 const alerts=p.alerts.map((a,i)=>'<div class="article"><div class="row"><b>'+esc(a.name)+' '+won(a.price)+' '+(a.direction==='above'?'이상':'이하')+'</b><button class="delete" data-removealert="'+i+'">삭제</button></div><small>'+(a.triggered==null?'시세 대기':a.triggered?'관찰 조건 도달':'아직 미도달')+' · '+esc(a.date||'—')+'</small></div>').join('');
 const rebalance=form('rebalanceForm',selectField('sell','매도할 종목',p.holdings.map(x=>[x.code,x.name+' ('+x.qty+'주)']),'')+field('sq','매도 주수','number',0,'min="0" required')+selectField('buy','새 매수 후보',[['','선택 안 함'],...d().candidates.slice(0,10).map(x=>[x.code,x.name+' · '+won(x.price)])],'')+field('bq','매수 주수','number',0,'min="0" required'),'예산 계산')+'<p class="subtle" id="rebalanceResult"></p>';
 return intro('MY PORTFOLIO','내 자산','매도·매수 시기를 함께 검토하고 실제 보유 종목을 관리하세요.')+'<div class="metrics">'+metric('총 평가액',won(p.total))+metric('보유 현금',won(pr.cash))+metric('보유 기업',pr.holdings.length+'개')+metric('관심 기업',pr.watch.length+'개')+'</div>'+panel('보유 종목',(rows?'<div class="table-wrap"><table><thead><tr><th>기업</th><th>수량</th><th>매수단가</th><th>종가</th><th>평가손익</th><th>관찰</th><th></th></tr></thead><tbody>'+rows+'</tbody></table></div>':empty('등록된 주식 없음','수량과 매수단가를 등록하세요.','▣'))+holdingForm,btn('현금 수정','id="editCash"'))+'<div class="two margintop">'+panel('관심 기업 및 현재가','<div id="quotesContent">'+quoteHTML()+'</div>'+watch+form('watchForm',field('code','종목코드','text','','pattern="[0-9]{6}" required'),'추가'))+panel('가격 관찰 알림','<p class="small">앱 내 조건 도달 표시 · 푸시 알림은 미연결</p>'+alerts+form('alertForm',field('code','종목코드','text','','pattern="[0-9]{6}" required')+field('price','가격 (원)','number','','min="1" required')+selectField('direction','관찰 방향',[['above','이상 도달'],['below','이하 도달']],'above'),'추가'))+'</div><div class="margintop">'+panel('매도 후 새 종목 매수 계산','<p class="small">실제 종가 기준 단순 계산 · 수수료 및 세금 제외 · 주문 없음</p>'+rebalance)+panel('투자 일지',pr.journal.map((j,i)=>'<div class="article row"><span>'+esc(j)+'</span><button class="delete" data-removejournal="'+i+'">삭제</button></div>').join('')+'<form id="journalForm" class="margintop"><textarea name="text" maxlength="900" rows="3" required placeholder="매수 또는 매도하려는 이유와 배운 점"></textarea><button class="button primary margintop">일지 저장</button></form>')+'</div>';
}
function settings(){
 const pr=profile(),a=d(),manual=[['r5','최근 5거래일 상승률 (%)',-10,30,.5],['vm','평소보다 거래량 몇 배',1,5,.1],['up','최근 5거래일 상승 일수',0,5,1],['cap','기업 규모 (억 원)',0,1000000,100],['hot','한 달 평균 가격 대비 과열 한도 (%)',3,30,1]];
 const pref='<form id="prefs"><div class="controls">'+selectField('mode','검색 기준',[['auto','시장에 맞게 자동 설정'],['manual','직접 설정']],pr.mode)+selectField('style','투자 성향',[['stable','안정형 · 큰 손실을 피하고 싶어요'],['balanced','균형형 · 안정과 성장 모두'],['growth','공격형 · 성장성 중시']],pr.style)+selectField('period','투자 기간',[['short','단기 · 1일~1개월'],['medium','중기 · 1~6개월'],['long','장기 · 6개월 이상']],pr.period)+'</div><label><input type="checkbox" name="exclude" '+(pr.exclude?'checked':'')+'> 반도체 기업은 추천에서 제외</label><details '+(pr.mode==='manual'?'open':'')+'><summary>전문 검색 조건 직접 설정</summary><div class="controls">'+manual.map(([k,n,min,max,step])=>field(k,n,'number',pr.manual[k],'min="'+min+'" max="'+max+'" step="'+step+'" required')).join('')+'</div><p class="subtle">급락 또는 자료 부족 시 수동 모드에서도 추천을 중지합니다.</p></details><button class="button primary margintop">설정 저장</button></form>';
 const sources=Object.entries(a.sources).map(([k,v])=>'<div class="article row"><b>'+esc(k)+'</b><small>'+esc(v)+'</small></div>').join('');
 const status=Object.entries(a.status||{}).map(([k,v])=>'<details><summary>'+esc(k)+' · '+ds(v.time)+'</summary>'+(v.errors?.length?v.errors.map(x=>'<p class="risk">'+esc(x)+'</p>').join(''):'<p>작업 오류 기록 없음 (개별 누락 가능)</p>')+'</details>').join('');
 return intro('PREFERENCES','설정과 데이터','쉬운 검색 기준, 데이터 출처와 자동 분석 일정을 확인합니다.')+panel('내 투자 방식',pref)+'<div class="two margintop">'+panel('데이터 연결 현황','<p class="small">연결 가능과 수집 성공은 구분됩니다.</p>'+(sources||empty('데이터 서버 대기','무료 출처와 추가 인증키 상태를 표시합니다.'))+'<p class="small">종가 '+ds(a.marketFetched)+' · 뉴스 '+ds(a.briefFetched)+'</p>'+status)+panel('자동 분석 일정','<ul class="timeline">'+a.schedule.map(x=>'<li><time>'+esc(x.time)+'</time>'+esc(x.label)+'</li>').join('')+'</ul><p class="small">뉴스 약 10분, 거시 약 1시간. 장중 현재가는 허용된 증권사 API 연결 시 내 자산 화면에서 30초 목표. 서버 실행 중에만 작동합니다.</p>'+btn('일일 리포트 생성','data-job="daily"'))+'</div><div class="margintop">'+panel('서비스 안내','<p class="small">실제 데이터 전용 · 기본 77개 종목, 15개 테마 · 전 시장 조회 옵션은 운영자 설정 · 이메일/비밀번호 로그인은 초대 테스트용입니다. 이메일 인증, 계정 복구, 외부 푸시 알림은 미구현입니다.</p>')+'</div>';
}
function historyPage(){return intro('RESEARCH HISTORY','분석 기록','자동 생성한 리포트와 고정 탐색 규칙의 과거 성과를 확인하세요.')+panel('일일 리포트','<div id="reports">'+empty('리포트 조회','실제 수집한 기록만 표시합니다.','◷')+'</div>',btn('기록 불러오기','id="getReports"'))+panel('백테스팅','<p class="small">기술적 검색 규칙의 과거 성과입니다. 자동 검색·뉴스·가치 평가를 포함한 전체 전략의 검증은 아닙니다.</p><div id="backtest"></div>'+btn('성과 계산','id="getBacktest"'))}
function render(){
 const views={home,stocks,market,news:newsPage,portfolio,history:historyPage,settings};
 $('content').innerHTML=views[page]();$('crumb').textContent=names[page];$('account').textContent=me?'내 계정':'로그인';$('status').textContent=preview?'정적 미리보기':!me?'로그인 대기':!dataEnabled?'데이터 권한 대기':d().worker.active?'수집 중':d().marketDate?'종가 '+d().marketDate:'시세 대기';
 document.querySelectorAll('[data-page]').forEach(x=>x.classList.toggle('active',x.dataset.page===page));
 if(page==='stocks')showSearch();
}
function go(p){if(!names[p])return;page=p;location.hash=p;render();if(p==='portfolio')refreshQuotes();window.scrollTo(0,0)}
function showSearch(){
 const out=$('searchResults');if(!out)return;
 const q=term.trim().toLowerCase(),list=q?d().universe.filter(x=>(x.name+' '+x.code).toLowerCase().includes(q)).slice(0,12):[];
 out.innerHTML=list.map(x=>'<div class="search-row"><div><b>'+esc(x.name)+'</b><br><small>'+esc(x.code+' · '+x.theme)+'</small></div>'+btn('상세 분석','data-detail="'+esc(x.code)+'"')+'</div>').join('')+(q&&!list.length?'<p class="small margintop">일치하는 기업 자료 없음</p>':'');
}
function modal(html){$('modalBody').innerHTML=html;if(!$('modal').open)$('modal').showModal()}
function account(mode='login'){
 if(preview){modal('<h2>서버 연결 대기</h2><p>정적 미리보기에서는 계정을 만들거나 실제 개인정보를 입력하지 않습니다. 서버 배포 후 회원가입을 사용할 수 있습니다.</p>');return;}
 if(me){modal('<h2>내 계정</h2><p>'+esc(me.email)+'</p><p class="small">개인별 관심 기업과 보유 내역은 서버에 저장됩니다.</p>'+btn('로그아웃','id="logout"'));return;}
 modal('<h2>'+(mode==='login'?'로그인':'회원가입')+'</h2><p class="small">비밀번호는 10자 이상 · 테스트용 이메일/비밀번호 인증</p>'+form('authForm',field('email','이메일','email','','required maxlength="254" autocomplete="email"')+field('password','비밀번호','password','','required minlength="10" maxlength="128" autocomplete="'+(mode==='login'?'current-password':'new-password')+'"')+(mode==='signup'&&inviteRequired?field('invite','초대 코드','password','','required'):'')+(mode==='signup'?'<input type="hidden" name="mode" value="signup">':''),mode==='signup'?'회원가입':'로그인')+btn(mode==='login'?'새 계정 만들기':'로그인으로 이동','data-authmode="'+(mode==='login'?'signup':'login')+'"')+'<p class="risk" id="authError"></p>');
}
function requireMe(){if(!me){account();return false}return true}
async function refreshState(force=false){
 if(!me||busy||preview)return;
 const g=generation;busy=true;
 try{const x=await api('state');if(g!==generation||!me)return;data=x;dataEnabled=x.dataEnabled;if(force||(['home','market','news'].includes(page)&&!$('modal').open&&!document.querySelector('details[open]')))render();else $('status').textContent=x.worker.active?'수집 중':x.marketDate?'종가 '+x.marketDate:'시세 대기'}
 catch(e){if(force)notify(e.message)}finally{busy=false}
}
async function refreshQuotes(){if(!me||!dataEnabled||preview||page!=='portfolio')return;try{quotes=await api('quotes');if($('quotesContent'))$('quotesContent').innerHTML=quoteHTML()}catch(e){if($('quotesContent'))$('quotesContent').textContent=e.message}}
async function save(p){if(!requireMe())return;const x=await api('profile','POST',p);me.profile=x.profile;await refreshState(true);render();notify('저장했습니다.')}
function chart(series){
 const arr=series?.map(r=>r.Close).filter(Number.isFinite)||[];
 if(arr.length<2)return empty('차트 자료 부족','실제 종가가 필요합니다.');
 const min=Math.min(...arr),max=Math.max(...arr),x=i=>20+i/(arr.length-1)*600,y=v=>170-(v-min)/(max-min||1)*140,pts=arr.map((v,i)=>x(i).toFixed(1)+','+y(v).toFixed(1)).join(' ');
 return '<svg class="chart" viewBox="0 0 640 200" role="img" aria-label="실제 종가 차트"><path d="M20 30H620M20 100H620M20 170H620" stroke="#293b46" fill="none"/><polyline points="'+pts+'" fill="none" stroke="#53d2ad" stroke-width="2.5"/><text x="24" y="24" fill="#a0b0bd" font-size="11">'+fmt(max)+'원</text><text x="24" y="190" fill="#a0b0bd" font-size="11">'+fmt(min)+'원 · '+esc(series[0].date.slice(0,10))+' ~ '+esc(series.at(-1).date.slice(0,10))+'</text></svg>';
}
async function detail(code){
 if(!requireMe())return;
 modal('<h2>기업 상세 분석</h2><p class="small">실제 종가와 차트 조회 중…</p>');
 try{
 const r=await api('company/'+code),t=r.timing,c=d().candidates.find(x=>x.code===code),articles=c?.news||d().news.filter(x=>x.theme_list?.includes(r.theme)).slice(0,5);
 modal('<h2>'+esc(r.name)+'</h2><p class="small">'+esc(r.code+' · '+r.theme+' · '+r.date+' · '+r.source+' · '+r.check)+'</p><h2 class="margintop">'+won(r.price)+'</h2>'+chart(r.series)+'<div class="stats"><div><span>5일 수익률</span><strong>'+pct(r.r5)+'</strong></div><div><span>평소보다 거래</span><strong>'+fmt(r.vm,1)+'배</strong></div><div><span>기업 규모</span><strong>'+fmt(r.cap)+'억 원</strong></div></div>'+panel('왜 주목하나요?',c?esc(c.reason):'현재 추천 후보에 포함되지 않았습니다.')+panel('매수·매도 관찰 조건',t?'<p>'+esc(t.status)+'</p><p>20일 평균 가격 '+won(t.ma20)+' · 최근 고점 '+won(t.priorhi)+' · 중기 추세 약화 관찰 '+won(t.ma60)+'</p><p class="small">조건 관찰 가격이지 적정주가 또는 수익 보장이 아닙니다.</p>':empty('가격 관찰 자료 부족','61거래일 이상 필요합니다.'))+panel('실적·가치·외국인·기관 수급','<div id="fundResult"><p class="small">실제 재무 자료와 수급을 별도로 조회합니다.</p></div>',btn('조회','data-fund="'+esc(code)+'"'))+panel('관련 뉴스',articles.length?articles.map(article).join(''):empty('관련 기사 없음','테마 제목 검색 기준입니다.'))+btn('관심 기업 저장 / 해제','data-watch="'+esc(code)+'"'));
 }catch(e){modal('<h2>기업 상세 분석</h2><p class="risk">'+esc(e.message)+'</p>')}
}
async function fund(code){
 const target=$('fundResult');if(!target)return;target.textContent='재무·수급 조회 중…';
 try{
 const v=await api('company/'+code+'/fund'),f=v.fund||{},flow=v.flow;
 let body='<p class="small">'+esc(v.date+' · '+v.source)+'</p>';
 if(v.fund)body+='<div class="stats"><div><span>이익 대비 가격 (PER)</span><strong>'+fmt(f.PER,2)+'배</strong></div><div><span>순자산 대비 가격 (PBR)</span><strong>'+fmt(f.PBR,2)+'배</strong></div><div><span>배당수익률</span><strong>'+fmt(f.DIV,2)+'%</strong></div></div><p class="small">주당 이익 '+won(f.EPS)+' · 주당 순자산 '+won(f.BPS)+'</p>';
 if(flow)body+='<p>외국인 20일 순매수 '+fmt(flow.foreign,1)+'억 원 · 기관 '+fmt(flow.institution,1)+'억 원</p>';
 if(v.fund&&(f.EPS>0||f.BPS>0))body+='<details><summary>가치 시나리오 계산 (가정 배수)</summary><form id="valuationForm">'+field('eps','주당 이익','number',f.EPS||0,'step="any"')+field('bps','주당 순자산','number',f.BPS||0,'step="any"')+field('per','가정 PER 배수','number',f.PER>0?f.PER:'','min="0.01" step="any"')+field('pbr','가정 PBR 배수','number',f.PBR>0?f.PBR:'','min="0.01" step="any"')+'<button class="button">계산</button></form><p id="valueResult" class="small"></p></details>';
 if(v.dart)body+='<details><summary>Open DART 실제 공시 재무제표 · '+esc(v.dart.year)+' / '+esc(v.dart.report)+'</summary><div class="table-wrap"><table><thead><tr><th>계정</th><th>당기</th><th>전기</th></tr></thead><tbody>'+v.dart.rows.slice(0,40).map(r=>'<tr><td>'+esc(r.account_nm)+'</td><td>'+esc(r.thstrm_amount)+'</td><td>'+esc(r.frmtrm_amount)+'</td></tr>').join('')+'</tbody></table></div></details>';
 body+=(v.errors||[]).map(x=>'<p class="risk">'+esc(x)+'</p>').join('');
 target.innerHTML=body;
 }catch(e){target.textContent=e.message}
}
async function job(k){if(!requireMe())return;await api('refresh/'+k,'POST');notify('분석 요청을 등록했습니다. 서버가 실행 중이면 수집 결과를 갱신합니다.');await refreshState(true)}
async function reportView(){
 if(!requireMe())return;const x=await api('reports');$('reports').innerHTML=x.length?x.map(r=>'<details><summary>'+esc(r.day)+' · '+esc(r.data.policy.state)+' · '+r.data.candidates.length+'개 후보</summary>'+r.data.candidates.map(c=>'<p>'+esc(c.name)+' · '+won(c.price)+' · '+fmt(c.score,1)+'점</p>').join('')+'</details>').join(''):empty('저장된 리포트 없음','일일 분석 후 확인할 수 있습니다.');
}
async function backtestView(){
 if(!requireMe())return;const out=$('backtest');out.textContent='계산 중…';const r=await api('backtest');out.innerHTML=r.count?'<p class="small">관측 신호 '+fmt(r.count)+'개 · 20일 양수 수익 비율 '+pct(r.win20)+'</p><div class="stats">'+[5,20,60].map(n=>'<div><span>'+n+'거래일 평균 (n='+fmt(r['n'+n])+')</span><strong>'+pct(r['avg'+n])+'</strong><small>코스피 대비 '+pct(r['excess'+n])+'</small></div>').join('')+'</div><p class="small">'+esc(r.note)+'</p>':empty('검증 자료 부족','실제 일봉과 해당 과거 조건이 필요합니다.');
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b)return;const a=b.dataset;
 try{
 if(a.page||a.go){go(a.page||a.go);return}
 if(a.cat){category=a.cat;render();return}
 if(a.authmode){account(a.authmode);return}
 if(a.login||b.id==='account'){account();return}
 if(b.id==='close'){$('modal').close();return}
 if(b.id==='logout'){await api('logout','POST');generation++;me=null;data=null;quotes=null;$('modal').close();go('home');notify('로그아웃했습니다.');return}
 if(b.id==='refresh'){await job('daily');return}
 if(a.job){await job(a.job);return}
 if(a.detail){await detail(a.detail);return}
 if(a.fund){await fund(a.fund);return}
 if(b.id==='getReports'){await reportView();return}
 if(b.id==='getBacktest'){await backtestView();return}
 if(a.watch){if(!requireMe())return;const p=structuredClone(profile());p.watch=p.watch.includes(a.watch)?p.watch.filter(x=>x!==a.watch):[...p.watch,a.watch];await save(p);return}
 if(a.removeholding!==undefined||a.removealert!==undefined||a.removejournal!==undefined){if(!requireMe())return;const p=structuredClone(profile());if(a.removeholding!==undefined)p.holdings=p.holdings.filter(x=>x.code!==a.removeholding);if(a.removealert!==undefined)p.alerts.splice(Number(a.removealert),1);if(a.removejournal!==undefined)p.journal.splice(Number(a.removejournal),1);await save(p);return}
 if(b.id==='editCash'){if(!requireMe())return;modal('<h2>보유 현금</h2>'+form('cashForm',field('cash','금액 (원)','number',profile().cash,'min="0" required')));return}
 }catch(err){notify(err.message)}
});
document.addEventListener('input',e=>{if(e.target.id==='stockSearch'){term=e.target.value;showSearch()}});
document.addEventListener('change',e=>{if(e.target.id==='newsFilter'){newsFilter=e.target.value;render()}});
document.addEventListener('submit',async e=>{
 e.preventDefault();const id=e.target.id,f=Object.fromEntries(new FormData(e.target).entries());
 try{
 if(id==='authForm'){
  await api(f.mode==='signup'?'signup':'login','POST',{email:f.email,password:f.password,invite:f.invite||''});generation++;const m=await api('me');me=m.user;dataEnabled=m.dataEnabled;$('modal').close();await refreshState(true);render();notify(dataEnabled?'로그인했습니다. 실제 데이터 수집 결과를 확인하세요.':'로그인했습니다. 데이터 이용권한 확인 전 시세 수집은 중지됩니다.');return;
 }
 if(id==='valuationForm'){const scenarios=[];for(const [label,base,mult] of [['이익 기준',Number(f.eps),Number(f.per)],['순자산 기준',Number(f.bps),Number(f.pbr)]])if(base>0&&mult>0)scenarios.push(label+' '+won(base*mult*.8)+' / '+won(base*mult)+' / '+won(base*mult*1.2));$('valueResult').textContent=scenarios.length?'보수 / 기준 / 낙관 (가정): '+scenarios.join(' · '):'유효한 양수 지표와 배수가 필요합니다.';return}
 if(!requireMe())return;
 const p=structuredClone(profile());
 if(id==='prefs'){p.style=f.style;p.period=f.period;p.mode=f.mode;p.exclude=!!f.exclude;for(const k of Object.keys(p.manual))p.manual[k]=Number(f[k]);}
 else if(id==='holdingForm'){p.holdings=p.holdings.filter(x=>x.code!==f.code);p.holdings.push({code:f.code,qty:Number(f.qty),cost:Number(f.cost)});}
 else if(id==='watchForm'){if(!p.watch.includes(f.code))p.watch.push(f.code);}
 else if(id==='cashForm'){p.cash=Number(f.cash);$('modal').close()}
 else if(id==='journalForm'){p.journal.push(f.text.trim());}
 else if(id==='alertForm'){p.alerts.push({code:f.code,price:Number(f.price),direction:f.direction});}
 else if(id==='rebalanceForm'){
  const h=d().portfolio.holdings.find(x=>x.code===f.sell),b=d().candidates.find(x=>x.code===f.buy),sq=Number(f.sq),bq=Number(f.bq),out=$('rebalanceResult');
  if(sq>0&&(!h||h.price==null||sq>h.qty)||bq>0&&!b){out.textContent='보유 수량과 실제 가격을 확인하세요.';return}
  const sell=sq*(h?.price||0),buy=bq*(b?.price||0),left=p.cash+sell-buy;out.textContent='매도 '+won(sell)+' · 매수 '+won(buy)+' · '+(left<0?'부족한 예산 '+won(-left):'남은 현금 '+won(left));return;
 }else return;
 await save(p);
 }catch(err){if(id==='authForm'&&$('authError'))$('authError').textContent=err.message;else notify(err.message)}
});
window.addEventListener('hashchange',()=>{const p=location.hash.slice(1);if(names[p]&&p!==page){page=p;render()}});
async function init(){
 page=names[location.hash.slice(1)]?location.hash.slice(1):'home';render();
 if(preview){notify('웹사이트 디자인 미리보기 · 실제 시세 및 회원 계정은 서버 배포 후 연결됩니다. 가상 시세는 사용하지 않습니다.');return;}
 try{const a=await api('me');me=a.user;inviteRequired=a.inviteRequired;dataEnabled=a.dataEnabled;hosted=a.hosted;render();if(a.temporaryBeta){const f=document.createElement('p');f.className='notice';f.textContent='임시 테스트 모드: 계정·관심종목·분석 기록은 재시작이나 재배포 시 사라질 수 있습니다. 실제 개인정보 및 투자 내역은 입력하지 마세요.';document.querySelector('main').insertBefore(f,$('content'));}if(!dataEnabled)notify('데이터 재배포 권한 확인 전에는 서버의 실제 시세 수집을 중지합니다.');if(me){await refreshState(true);if(page==='portfolio')refreshQuotes()}else if(dataEnabled)notify('회원가입 또는 로그인 후 실제 분석을 이용할 수 있습니다.')}catch(e){notify(e.message)}
}
if(!preview)setInterval(()=>{if(document.visibilityState==='visible'){refreshState();if(page==='portfolio')refreshQuotes()}},30000);
init();
