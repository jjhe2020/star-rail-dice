"""Drive the offline game's normal UI through twelve commissions. Requires Chrome and websocket-client."""
import base64
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time
from urllib.request import urlopen

import websocket

ROOT = Path(os.environ.get('STATION_GAME_ROOT') or Path(__file__).resolve().parents[1])

class Browser:
    def __init__(self):
        self.tmp = tempfile.TemporaryDirectory(prefix='evacuation-qa-')
        sock = socket.socket()
        sock.bind(('127.0.0.1', 0))
        port = sock.getsockname()[1]
        sock.close()
        default = Path(os.environ.get('PROGRAMFILES','/opt')) / 'Google/Chrome/Application/chrome.exe'
        exe = os.environ.get('CHROME_PATH') or shutil.which('google-chrome') or str(default)
        self.proc = subprocess.Popen([exe,'--headless=new','--disable-gpu','--no-first-run','--disable-background-timer-throttling','--disable-renderer-backgrounding','--remote-allow-origins=*','--user-data-dir='+self.tmp.name,'--remote-debugging-port='+str(port),'about:blank'], creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0), stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        for _ in range(120):
            try:
                target = json.load(urlopen(f'http://127.0.0.1:{port}/json/list',timeout=.4))[0]
                break
            except OSError: time.sleep(.1)
        else: raise RuntimeError('Chrome failed to launch')
        self.ws=websocket.create_connection(target['webSocketDebuggerUrl'],timeout=65)
        self.n=0
        self.errors=[]
        self.cmd('Page.enable')
        self.cmd('Runtime.enable')
        self.cmd('Network.enable')
        self.cmd('Network.emulateNetworkConditions',dict(offline=True,latency=0,downloadThroughput=0,uploadThroughput=0))
        self.cmd('Emulation.setDeviceMetricsOverride',dict(width=1440,height=900,deviceScaleFactor=1,mobile=False))
        self.cmd('Page.navigate',dict(url=(ROOT/'index.html').as_uri()))

    def cmd(self,method,params=None):
        self.n+=1
        sent=self.n
        self.ws.send(json.dumps(dict(id=sent,method=method,params=params or {})))
        while True:
            item=json.loads(self.ws.recv())
            if item.get('method')=='Runtime.exceptionThrown': self.errors.append(item['params']['exceptionDetails'])
            if item.get('method')=='Runtime.consoleAPICalled' and item['params'].get('type')=='error':self.errors.append(item['params']['args'])
            if item.get('id')==sent:
                if 'error' in item: raise RuntimeError(item['error'])
                return item['result']

    def js(self,code):
        val=self.cmd('Runtime.evaluate',dict(expression=code,returnByValue=True,awaitPromise=True))
        if 'exceptionDetails' in val: raise RuntimeError(val['exceptionDetails'])
        return val.get('result',{}).get('value')

    def wait(self,expression,timeout=10):
        end=time.monotonic()+timeout
        while time.monotonic()<end:
            if self.js('Boolean('+expression+')'):return
            time.sleep(.04)
        raise AssertionError((expression,self.js("document.body.innerText.slice(-1100)"),self.errors))

    def click(self,selector):
        sel=json.dumps(selector)
        self.wait(f"document.querySelector('#app')?.getAttribute('aria-busy')!=='true' && document.querySelector({sel})?.getClientRects().length && !document.querySelector({sel}).disabled")
        self.js(f"document.querySelector({sel}).click()")
        self.wait("document.querySelector('#app')?.getAttribute('aria-busy')!=='true'")

    def act(self,action,value=None):
        self.click(f'[data-action="{action}"]'+(f'[data-value="{value}"]' if value is not None else ''))

    def screenshot(self,name):
        directory=os.environ.get('STATION_QA_IMAGES')
        if directory:
            target=Path(directory)
            target.mkdir(parents=True,exist_ok=True)
            (target/(name+'.png')).write_bytes(base64.b64decode(self.cmd('Page.captureScreenshot',dict(format='png'))['data']))

    def disk(self):
        return self.js("""new Promise((ok,no)=>{const r=indexedDB.open('station.evacuation.v1');r.onerror=()=>no(r.error);r.onsuccess=()=>{const d=r.result;const read=d.transaction('slot').objectStore('slot').get('run');read.onsuccess=()=>{ok(read.result?.state);d.close()}}})""")

    def close(self):
        try:self.cmd('Browser.close')
        except Exception:pass
        self.ws.close()
        try:self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:self.proc.kill()
        try:self.tmp.cleanup()
        except OSError:pass


def close_result(b):
    if b.js("!!document.querySelector('dialog[open] [data-action=close]')"):
        b.act('close')


def prepare_team(b):
    b.act('armory')
    b.act('arm-tab','跃迁')
    while b.disk()['wallet']['jade'] >= 160:
        b.act('warp')
        close_result(b)
    state=b.disk()
    for name,cone in state['cones'].items():
        if cone['holder']: continue
        used={entry['holder'] for entry in b.disk()['cones'].values()}
        free=next((m['name'] for m in state['members'] if m['name'] not in used),None)
        if free:
            b.act('equip-cone-preview',name)
            b.act('equip-cone',name+'|'+free)
            close_result(b)

    b.act('arm-tab','碎片商店')
    while True:
        offers=b.js("Array.from(document.querySelectorAll('[data-action=buy]:not(:disabled)'),el=>el.dataset.value)")
        if not offers: break
        goods=b.disk()['teamGoods']
        b.act('buy',min(offers,key=lambda name:goods.get(name,0)))
        close_result(b)
    b.act('arm-tab','遗器')
    while True:
        state=b.disk()
        if state['wallet']['power']<40: break
        b.act('farm-relics')
        close_result(b)
        state=b.disk()
        for relic in state['relics'][-2:]:
            used={r['holder'] for r in b.disk()['relics'] if r['slot']==relic['slot']}
            free=next((m['name'] for m in state['members'] if m['name'] not in used),None)
            if free:
                b.act('equip-relic-preview',relic['id'])
                b.act('equip-relic',relic['id']+'|'+free)
                close_result(b)
            else:
                b.act('salvage-relic-preview',relic['id'])
                b.act('salvage-relic',relic['id'])
        # Spend crystals on occupied slots, starting with the lowest level.
        state=b.disk()
        while state['crystals']:
            eligible=[r for r in state['relics'] if r['holder'] and r['level']<15]
            if not eligible: break
            target=min(eligible,key=lambda r:r['level'])
            b.act('upgrade-relic',target['id']+'|'+str(target['level']))
            state=b.disk()
    b.act('board')


def run():
    b=Browser()
    currencies=('jade','fragments','power')
    try:
        b.wait("document.querySelector('[data-action=new]')")
        level=int(os.environ.get('STATION_QA_LEVEL',10))
        seed=int(os.environ.get('STATION_QA_SEED',42))
        assert b.js("Array.from(document.querySelector('#choose-newDifficulty').options,o=>Number(o.value))")==list(range(1,21))
        assert b.js("document.querySelector('#choose-newDifficulty').value")=='10'
        b.js(f"const selector=document.querySelector('#choose-newDifficulty'); selector.value={level};selector.dispatchEvent(new Event('change',{{bubbles:true}}))")
        b.screenshot('01-title')
        b.act('settings')
        if not b.js("document.querySelector('input[name=reducedMotion]').checked"):
            b.click('input[name=reducedMotion]')
        b.act('close')
        # Set the run seed once. Journey setup, physics and every throw use the production path.
        b.js(f"crypto.getRandomValues=function(a){{delete crypto.getRandomValues;a[0]={seed};return a}}")
        b.act('new')
        opened=b.disk()
        assert opened['difficulty']==level and opened['seed']==seed
        assert opened['difficultyCurve']==b.js('Station.Difficulty.currentVersion') and opened['offerVersion']==1
        b.wait("document.querySelector('dialog[open]')")
        b.act('close')
        b.screenshot('02-dispatch')
        selected=set()
        lost_throws=0
        losses=0
        load = {key:0 for key in currencies}
        route = []
        for n in range(1,13):
            if n>1: prepare_team(b)
            offers=b.js(f'''(()=>{{
                const J=Station.Journey,s=J.initial({seed},'preview',{level});
                return J.offers(s,{n}).map(card=>({{id:card.id,modes:card.boards.map(id=>id[0]),shares:J.rewardPreview(card.id,s).shares}}));
            }})()''')
            visible=b.js("Array.from(document.querySelectorAll('[data-action=inspect-card]'), b=>b.dataset.value)")
            assert len(offers)==3 and visible==[item['id'] for item in offers]
            # Spend across all systems, preferring board types not seen on this run.
            focus=min(load,key=load.get)
            pick=max(offers,key=lambda item:(len(set(item['modes'])-selected),item['shares'][focus]))
            card=pick['id']
            route.append(card)
            for key in currencies: load[key]+=pick['shares'][key]*len(pick['modes'])
            b.act('inspect-card',card)
            # Read the displayed per-board quote before accepting, independently of the receipts.
            paid=b.js("Array.from(document.querySelectorAll('.preview-rewards th[data-currency]'),el=>el.dataset.currency)")
            assert set(paid)=={key for key in currencies if pick['shares'][key]}
            quotes=b.js("Array.from(document.querySelectorAll('.preview-rewards tbody tr'), row=>Array.from(row.querySelectorAll('td'),td=>Number(td.textContent)))")
            quoted_total=b.js("Array.from(document.querySelectorAll('.preview-rewards tfoot td'),td=>Number(td.textContent))")
            assert quotes and quoted_total==[sum(col) for col in zip(*quotes)],card
            forecast=b.js("document.querySelector('.contract-level').innerText.split('本卡').at(-1)")
            risk='敌方生命与伤害 +4%' if len(paid)==1 else '标准敌方强度'
            b.act('accept',card)
            b.click('[data-b=objective]')
            briefing=b.js("document.querySelector('.bs-dialog-body').innerText")
            assert ('本盘'+forecast) in briefing and risk in briefing, (card,briefing)
            b.click('.bs-dialog-close')
            count=0
            while True:
                b.wait("document.querySelector('[data-b=assist]')")
                if n==1 and count==0:
                    b.wait("Array.from(document.querySelectorAll('#battle-host img')).every(i=>i.complete)")
                    b.screenshot('03-battle')
                if n==4 and count==1:
                    before=b.disk()
                    b.cmd('Page.reload');b.wait("document.querySelector('[data-b=assist]')")
                    assert b.disk()['lock']==before['lock']
                # One click hands the battle to the same planner used by the offline calibration runner.
                before_wallet=b.disk()['wallet']
                b.click('[data-b=auto]')
                b.wait("!document.querySelector('[data-b=auto]')",timeout=180)
                state=b.disk()
                if state['phase']=='lost':
                    assert state['wallet']==before_wallet and 'reward' not in state['last']
                    losses+=1
                    lost_throws+=state['last']['throws']
                    print(card,state['last']['board'],'lost attempt',state['last']['attempts'],state['last']['reason'],flush=True)
                    assert state['lock'].get('attempt',0)<2,(card,state['last'],state['seed'])
                    b.act('next-board')
                    continue
                received=[state['wallet'][key]-before_wallet[key] for key in paid]
                assert all(state['wallet'][k]==before_wallet[k] and state['last']['reward'][k]==0 for k in currencies if k not in paid)
                displayed=b.js("Array.from(document.querySelector('.reward-strip').querySelectorAll('.currency b'),n=>Number(n.textContent))")
                assert received==quotes[count]==[state['last']['reward'][key] for key in paid],(card,count,received)
                assert displayed==received,(card,count,displayed,received)
                count+=1
                if state['phase']=='between':
                    b.act('next-board');continue
                assert state['phase'] in ('receipt','complete'),state['phase']
                receipt=state['receipts'][-1]
                assert receipt['card']==card and count==len(receipt['outcomes'])==len(quotes)
                assert [receipt['rewards'][key] for key in paid]==quoted_total
                selected.update(o['board'][0] for o in receipt['outcomes'])
                print(card,count,'boards,',sum(o['throws'] for o in receipt['outcomes']),'throws',flush=True)
                if n==4:
                    before=state
                    b.cmd('Page.reload');b.wait("document.querySelector('[data-action=next-batch]')")
                    assert before==b.disk(),'refresh should retain one award'
                if n<12:
                    b.act('next-batch')
                    if b.js("!!document.querySelector('dialog[open][data-transit]')"):b.act('close')
                break
        b.wait("document.querySelector('.ending')")
        if b.js("!!document.querySelector('dialog[open][data-transit]')"):b.act('close')
        b.screenshot('04-extraction')
        state=b.disk()
        board_count=sum(len(r['outcomes']) for r in state['receipts'])
        total=sum(o['throws'] for r in state['receipts'] for o in r['outcomes'])
        assert state['difficulty']==level
        earned=[sum(r['rewards'][key] for r in state['receipts']) for key in currencies]
        print('Confirmed victory payouts (jade, fragments, power):',*earned,flush=True)
        assert all('remaining' in o for r in state['receipts'] for o in r['outcomes'])
        assert len(state['receipts'])==12 and board_count==30 and [r['card'] for r in state['receipts']]==route
        assert losses==sum(o['attempts']-1 for r in state['receipts'] for o in r['outcomes'])
        assert 3 <= len(state['members']) <= 6 and state['teamGoods'] and state['relics']
        assert any(r['holder'] for r in state['relics'])
        for receipt in state['receipts']:
            preview=b.js(f"Station.Journey.rewardPreview({json.dumps(receipt['card'])},Station.Journey.initial({seed},'preview',{level}))")
            assert [o['reward'] for o in receipt['outcomes']]==preview['boards']
            assert receipt['rewards']==preview['total']
        assert b.js("Array.from(document.images).filter(i=>i.complete && !i.naturalWidth).map(i=>i.src)")==[]
        b.cmd('Page.reload');b.wait("document.querySelector('.ending')");assert state==b.disk()
        assert not b.errors,b.errors
        print(f'PASS file:// browser auto journey level {level}, seed {state["seed"]}: 12 receipts, 30 winning boards, {len(selected)} modes, {losses} retries, {total+lost_throws} total throws ({total} on wins). Saved finale survives refresh.',flush=True)
    finally:b.close()

if __name__=='__main__':
    run()

