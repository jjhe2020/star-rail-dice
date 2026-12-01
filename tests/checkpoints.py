"""Check storage fallback and concurrent ownership using an isolated Chrome profile."""
from playthrough import Browser, ROOT

URL=(ROOT/'index.html').as_uri()

def step(b,code):
    return b.js('(async()=>{'+code+'})()')

def run():
    b=Browser()
    try:
        b.wait("document.querySelector('[data-action=new]')")
        b.act('new');b.act('close')
        primary=b.disk()
        assert primary['phase']=='board'
        # Two connections represent tabs that opened the same revision.
        step(b,"window.firstCheck=await new Station.Storage().open();window.secondCheck=await new Station.Storage().open()")
        a=step(b,"await firstCheck.transaction(s=>{Station.Journey.recruit(s,'娜塔莎');return s});try{await secondCheck.transaction(s=>{Station.Journey.recruit(s,'艾丝妲');return s});return false}catch(e){return e.conflict===true}")
        assert a and [m['name'] for m in b.disk()['members']][-1]=='娜塔莎'
        # Actual UI restart while only the previous commit is readable.
        step(b,"""await new Promise((ok,no)=>{const r=indexedDB.open('station.evacuation.v1');r.onsuccess=()=>{const db=r.result,tx=db.transaction('slot','readwrite'),s=tx.objectStore('slot'),rd=s.get('run');rd.onsuccess=()=>{const x=rd.result;x.state={version:99};s.put(x,'run')};tx.oncomplete=()=>{db.close();ok()};tx.onerror=()=>no(tx.error)}})""")
        b.cmd('Page.reload');b.wait("document.querySelector('.save-notice')?.textContent.includes('恢复上一处')")
        assert b.js("document.querySelectorAll('.party-mini span').length")==3
        b.act('inspect-card','01A');b.act('accept','01A')
        assert b.disk()['phase']=='playing'
        # Next launches have no database. The first can write only sessionStorage, the next only memory.
        fallback="""Object.defineProperty(window,'indexedDB',{get(){throw Error('disabled')}});Object.defineProperty(window,'localStorage',{get(){throw Error('disabled')}});"""
        b.cmd('Page.addScriptToEvaluateOnNewDocument',dict(source=fallback))
        b.cmd('Page.reload');b.wait("document.querySelector('[data-action=new]')")
        b.act('new');b.act('close')
        b.wait("document.querySelector('.save-notice')?.textContent.includes('此标签页')")
        b.act('inspect-card','01B');b.act('accept','01B')
        b.cmd('Page.reload');b.wait("document.querySelector('[data-b=title]')?.textContent==='远哨试枪'")
        b.cmd('Page.addScriptToEvaluateOnNewDocument',dict(source="Object.defineProperty(window,'sessionStorage',{get(){throw Error('disabled')}});"))
        b.cmd('Page.reload');b.wait("document.querySelector('[data-action=new]')")
        b.act('new');b.act('close')
        b.wait("document.querySelector('.save-notice')?.textContent.includes('本页面')")
        b.act('inspect-card','01C');b.act('accept','01C');b.wait("document.querySelector('[data-b=title]')?.textContent==='护住调度台'")
        assert not b.errors,b.errors
        print('PASS concurrent stale transaction rejected; previous commit restored; session-only survives refresh; memory-only starts battle.')
    finally:
        b.close()

if __name__=='__main__':run()

