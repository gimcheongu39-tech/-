"""Read-only KIS current-price REST. No order endpoints."""
import time, threading, math
import requests
BASE='https://openapi.koreainvestment.com:9443'
class KIS:
    def __init__(self,key,secret):
        self.key=key;self.secret=secret;self.token=None;self.expiry=0;self.last_auth=0;self.last_call=0;self.lock=threading.Lock()
    def _auth(self):
        if self.token and time.time()<self.expiry:return
        if time.time()-self.last_auth<65:raise RuntimeError('토큰 재발급 제한 대기')
        self.last_auth=time.time()
        r=requests.post(BASE+'/oauth2/tokenP',json={'grant_type':'client_credentials','appkey':self.key,'appsecret':self.secret},timeout=(4,8));r.raise_for_status();d=r.json();self.token=d['access_token'];self.expiry=time.time()+max(0,int(d.get('expires_in',86400))-120)
    def quote(self,code):
        if len(code)!=6 or not code.isdigit():raise ValueError('종목코드 오류')
        with self.lock:
            self._auth();time.sleep(max(0,1.1-(time.monotonic()-self.last_call)));self.last_call=time.monotonic()
            r=requests.get(BASE+'/uapi/domestic-stock/v1/quotations/inquire-price',headers={'authorization':'Bearer '+self.token,'appkey':self.key,'appsecret':self.secret,'tr_id':'FHKST01010100','custtype':'P'},params={'FID_COND_MRKT_DIV_CODE':'J','FID_INPUT_ISCD':code},timeout=(4,8))
            if r.status_code==401:self.token=None
            r.raise_for_status();d=r.json()
            if str(d.get('rt_cd'))!='0':raise RuntimeError('KIS 시세 조회 거절')
            o=d['output'];price=float(o['stck_prpr']);change=float(o['prdy_ctrt']);volume=int(o['acml_vol'])
            if not math.isfinite(price) or price<=0 or not math.isfinite(change) or volume<0:raise ValueError('시세 값 오류')
            return {'code':code,'price':price,'change':change,'volume':volume}
