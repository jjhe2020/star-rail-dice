(() => {
  'use strict';
  const S=globalThis.Station, key='station.evacuation.v1', settingsKey=key+'.settings';
  const defaults={master:75,music:40,sfx:80,muted:false,reducedMotion:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches||false,fontScale:100,tutorial:true,seen:{}};
  const clone=o=>JSON.parse(JSON.stringify(o));
  function valid(s){
    const J=S.Journey;
    if(s?.version!==1||typeof s.id!=='string'||!Number.isInteger(s.seed)||!Number.isInteger(s.batch)||s.batch<1||s.batch>12)return false;
    if(s.difficulty!=null && S.Difficulty.normalize(s.difficulty,null)!==s.difficulty)return false;
    if(s.difficultyCurve!==undefined && ![1,2].includes(s.difficultyCurve))return false;
    if(!['board','playing','between','lost','receipt','complete'].includes(s.phase)||!Array.isArray(s.members)||s.members.length<3||s.members.length>6)return false;
    const validMember=m=>m&&J.names.includes(m.name)&&Number.isInteger(m.level)&&m.level>=1&&m.level<=4;
    if(!s.members.every(validMember)||new Set(s.members.map(m=>m.name)).size!==s.members.length||!s.items||typeof s.items!=='object')return false;
    if(!Object.entries(s.items).every(([name,e])=>J.items[name]&&e&&[1,2].includes(e.rank)&&(!e.holder||s.members.some(m=>m.name===e.holder))))return false;
    if(!Number.isInteger(s.supply)||s.supply<0||!['locked','open','used','skipped','expired'].includes(s.etch)||![null,'relic','upgrade'].includes(s.pending))return false;
    const finished=['receipt','complete'].includes(s.phase);
    if(!Array.isArray(s.receipts)||s.receipts.length!==s.batch-(finished?0:1))return false;
    const validOutcome=(o,id)=>o?.board===id&&typeof o.reason==='string'&&Number.isInteger(o.throws)&&o.throws>=0;
    if(!s.receipts.every((r,i)=>{
      const c=J.byCard.get(r?.card);
      return c?.batch===i+1&&r.batch===c.batch&&Array.isArray(r.rewards)&&Array.isArray(r.outcomes)&&r.outcomes.length===c.boards.length&&r.outcomes.every((o,j)=>o?.win===true&&validOutcome(o,c.boards[j]));
    }))return false;
    if(['playing','between','lost'].includes(s.phase)){
      const l=s.lock,c=J.byCard.get(l?.card);
      if(c?.batch!==s.batch||!Number.isInteger(l.index)||l.index<0||l.index>=c.boards.length)return false;
      if(!Array.isArray(l.roster)||l.roster.length!==s.members.length||!l.roster.every(validMember)||!Array.isArray(l.outcomes)||l.outcomes.length!==l.index)return false;
    }
    return s.phase!=='complete'||s.batch===12;
  }
  function usable(name){try{const store=globalThis[name];const k=key+'.check';store.setItem(k,'1');store.removeItem(k);return store}catch{return null}}
  function recover(envelope){
    if(!envelope)return {revision:0,state:null,previous:null};
    if(valid(envelope.state))return envelope;
    if(valid(envelope.previous))return {...envelope,state:envelope.previous,previous:null,notice:'已恢复上一处有效检查点。'};
    return {revision:envelope.revision||0,state:null,previous:null,notice:'此前旅程无法读取，请重新进入空间站。'};
  }
  class Storage {
    constructor(){this.local=usable('localStorage');this.session=usable('sessionStorage');this.memory=null;this.revision=0;this.state=null;this.queue=Promise.resolve();this.notice='';this.channel=null;this.settings=clone(defaults);
      try{Object.assign(this.settings,JSON.parse((this.local||this.session)?.getItem(settingsKey)||'{}'))}catch{}
      this.settings.seen||={};
    }
    async open(){
      try{
        this.db=await new Promise((resolve,reject)=>{
          const req=indexedDB.open(key,1);
          req.onupgradeneeded=()=>req.result.createObjectStore('slot');
          req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('blocked'));
        });
        this.db.onversionchange=()=>this.db.close();
        // A previous session may have fallen back to Web Storage while the database was unavailable.
        const envelope=await new Promise((resolve,reject)=>{
          const tx=this.db.transaction('slot','readwrite'),slot=tx.objectStore('slot'),r=slot.get('run');
          let chosen;
          r.onsuccess=()=>{
            chosen=r.result;
            for(const storage of [this.local,this.session]){
              try{const alt=JSON.parse(storage?.getItem(key)||'null');if(valid(alt?.state)&&alt.revision>(chosen?.revision||0))chosen=alt}catch{}
            }
            if(chosen!==r.result)slot.put(chosen,'run');
          };
          tx.oncomplete=()=>resolve(chosen);tx.onabort=()=>reject(tx.error);tx.onerror=()=>{};
        });
        this.load(envelope);
      }catch{this.db=null;this.fallback=this.local||this.session;this.load(this.readWeb());this.notifyScope()}
      try{this.channel=new BroadcastChannel(key);this.channel.onmessage=e=>{if(e.data>this.revision)this.onRemote?.()}}catch{}
      if(!this.channel)globalThis.addEventListener?.('storage',e=>{if(e.key===key||e.key===key+'.revision')this.onRemote?.()});
      return this;
    }
    notifyScope(){if(!this.fallback)this.notice='进度暂存在本页面。关闭或刷新会结束本趟。';else if(this.fallback===this.session)this.notice='进度仅在此标签页保留。'}
    readWeb(){try{return this.fallback?JSON.parse(this.fallback.getItem(key)||'null'):this.memory}catch{return {revision:0,state:null,notice:'此前旅程无法读取。'}}}
    load(value){const env=recover(value);this.revision=env.revision;this.state=env.state;this.memory=env;if(env.notice)this.notice=env.notice}
    async reload(){
      if(!this.db){this.load(this.readWeb());return}
      const env=await new Promise((ok,no)=>{const r=this.db.transaction('slot').objectStore('slot').get('run');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});this.load(env);
    }
    updateSettings(patch){
      this.settings={...this.settings,...patch};
      try{(this.local||this.session)?.setItem(settingsKey,JSON.stringify(this.settings))}catch{}
    }
    transaction(edit){
      const run=()=>this.write(edit);
      const task=this.queue.then(run,run);this.queue=task.catch(()=>{});return task;
    }
    async write(edit){
      const expected=this.revision;
      const prepare=raw=>{
        const env=recover(raw);
        if(env.revision!==expected){this.load(raw);const conflict=new Error('本趟已在另一个页面更新。已恢复最新进度。');conflict.conflict=true;throw conflict}
        const candidate=edit(env.state?clone(env.state):null);
        if(!valid(candidate))throw Error('旅程状态无效。');
        return {revision:expected+1,state:candidate,previous:env.state};
      };
      let next,editError;
      if(this.db){
        try{next=await new Promise((resolve,reject)=>{
          const tx=this.db.transaction('slot','readwrite'),slot=tx.objectStore('slot'),read=slot.get('run');
          let out;read.onsuccess=()=>{try{out=prepare(read.result);slot.put(out,'run')}catch(e){editError=e;tx.abort()}};
          tx.oncomplete=()=>resolve(out);tx.onabort=()=>reject(editError||tx.error||Error('保存失败'));tx.onerror=()=>{};
        })}catch(e){
          if(editError)throw e;
          this.db.close();this.db=null;this.fallback=this.local||this.session;
          try{if(this.fallback&&(this.readWeb()?.revision||0)<=expected)this.fallback.setItem(key,JSON.stringify(this.memory))}catch{this.fallback=null}
          this.notice='已切换本地保存方式。';this.notifyScope();
        }
      }
      if(!next){
        const mutate=()=>{const out=prepare(this.readWeb());try{this.fallback?.setItem(key,JSON.stringify(out))}catch{this.fallback=null;this.notifyScope()}return out};
        next=navigator.locks?.request?await navigator.locks.request(key,mutate):mutate();
      }
      this.load(next);this.channel?.postMessage(next.revision);
      if(!this.channel){try{this.local?.setItem(key+'.revision',String(next.revision))}catch{}}
      return this.state;
    }
  }
  S.Storage=Storage;
})();
