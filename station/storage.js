(() => {
  'use strict';
  const S=globalThis.Station, key='station.evacuation.v1', settingsKey=key+'.settings';
  const defaults={master:75,music:40,sfx:80,muted:false,reducedMotion:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches||false,fontScale:100,tutorial:true,seen:{}};
  const clone=o=>JSON.parse(JSON.stringify(o));
  const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
  const integer=(n,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
  const unique=values=>new Set(values).size===values.length;
  const wallet=value=>object(value)&&S.Journey.currencies.every(key=>integer(value[key]));
  const legacyItems=['博士之袍','人造陨石球','福灵胶','碎星芳饵','天倾','莳者的复明义眼','圣骑的沉默誓环'];
  const legacyDie=m=>integer(m.level,1,4)&&(!m.curio||legacyItems.slice(0,4).includes(m.curio))&&
    ['cone','eye','ring'].every(key=>integer(m[key]??0,0,2));
  function validLegacy(s,owns){
    return object(s.items)&&
      Object.entries(s.items).every(([name,e])=>legacyItems.includes(name)&&object(e)&&integer(e.rank,1,2)&&(!e.holder||owns(e.holder)))&&
      integer(s.supply)&&['locked','open','used','skipped','expired'].includes(s.etch)&&[null,'relic','upgrade'].includes(s.pending);
  }
  function validRelic(r,old){
    const J=S.Journey;
    const stat=roll=>object(roll)&&Object.hasOwn(J.statNames,roll.stat)&&Number.isFinite(roll.value);
    if(!object(r)||typeof r.id!=='string'||typeof r.name!=='string'||!J.slots.includes(r.slot)||
      !stat(r.positive)||!stat(r.negative)||r.positive.stat===r.negative.stat)return false;
    if(old)return ['purple','gold'].includes(r.rarity)&&integer(r.positive.value,1,100)&&integer(-r.negative.value,1,r.positive.value-1);
    return r.rarity===undefined&&[1,6,11,15].includes(r.level)&&r.positive.value>0&&r.negative.value<0&&
      r.positive.value>-r.negative.value&&Array.isArray(r.bonusRolls)&&r.bonusRolls.length===Math.floor(r.level/3)&&
      r.bonusRolls.every(roll=>stat(roll)&&roll.value>0);
  }
  function validInventory(s,owns){
    const J=S.Journey, knownHolder=e=>e.holder===null||owns(e.holder);
    if(!wallet(s.wallet)||!integer(s.rngState,0,0xffffffff)||!integer(s.contractSerial)||
      !object(s.cones)||!object(s.teamGoods)||!Array.isArray(s.relics)||!object(s.shop))return false;
    if(!Object.entries(s.cones).every(([name,e])=>Object.hasOwn(J.cones,name)&&object(e)&&integer(e.rank,1,5)&&knownHolder(e))||
      !unique(Object.values(s.cones).map(c=>c.holder).filter(Boolean)))return false;
    if(!Object.entries(s.teamGoods).every(([name,count])=>Object.hasOwn(J.goods,name)&&integer(count,1)&&
      (J.goods[name].kind==='blessing'||count===1)))return false;
    if(!Array.isArray(s.shop.offers)||s.shop.offers.length!==3||!unique(s.shop.offers)||
      !s.shop.offers.every(n=>Object.hasOwn(J.goods,n)&&(J.goods[n].kind==='blessing'||!s.teamGoods[n]))||
      !integer(s.shop.refreshCost,10,100)||s.shop.refreshCost%10!==0)return false;
    const old=s.version===2;
    if(!old&&(!integer(s.crystals)||!integer(s.relicSerial)||!unique(s.relics.map(r=>r?.id))))return false;
    return s.relics.every((r,i)=>validRelic(r,old)&&knownHolder(r)&&
      (old?r.id==='r'+(i+1):/^r[1-9]\d*$/.test(r.id)&&integer(Number(r.id.slice(1)),1,s.relicSerial)))&&
      unique(s.relics.filter(r=>r.holder).map(r=>r.holder+'/'+r.slot));
  }
  function valid(s){
    const J=S.Journey,legacy=s?.version===1;
    if((!legacy&&s?.version!==2&&s?.version!==3)||typeof s.id!=='string'||!integer(s.seed,0,0xffffffff)||!integer(s.batch,1,12))return false;
    if(s.offerVersion!==undefined&&(legacy||s.offerVersion!==1))return false;
    if(s.difficulty!=null&&S.Difficulty.normalize(s.difficulty,null)!==s.difficulty)return false;
    if(s.difficultyCurve!==undefined&&!S.Difficulty.isSupported(s.difficultyCurve))return false;
    if(!['board','playing','between','lost','receipt','complete'].includes(s.phase)||!Array.isArray(s.members)||s.members.length<3||s.members.length>6)return false;
    const member=m=>object(m)&&J.names.includes(m.name)&&(legacy?integer(m.level,1,4):integer(m.eidolon,0,6));
    if(!s.members.every(member)||!unique(s.members.map(m=>m.name)))return false;
    const owns=name=>s.members.some(m=>m.name===name);
    if(legacy?!validLegacy(s,owns):!validInventory(s,owns))return false;
    const finished=['receipt','complete'].includes(s.phase);
    if(!Array.isArray(s.receipts)||s.receipts.length!==s.batch-(finished?0:1)||(s.phase==='complete'&&s.batch!==12))return false;
    const won=(o,id)=>o?.win===true&&o.board===id&&typeof o.reason==='string'&&integer(o.throws)&&(legacy||wallet(o.reward));
    if(!s.receipts.every((r,i)=>{
      const c=J.byCard.get(r?.card);
      return c?.batch===i+1&&r.batch===c.batch&&(!s.offerVersion||J.offers(s,c.batch).includes(c))&&
        (legacy?Array.isArray(r.rewards):wallet(r.rewards))&&
        Array.isArray(r.outcomes)&&r.outcomes.length===c.boards.length&&r.outcomes.every((o,j)=>won(o,c.boards[j]))&&
        (legacy||J.currencies.every(key=>r.rewards[key]===r.outcomes.reduce((total,o)=>total+o.reward[key],0)));
    }))return false;
    if(['playing','between','lost'].includes(s.phase)){
      const l=s.lock,c=J.byCard.get(l?.card);
      if(c?.batch!==s.batch||!integer(l.index,0,c.boards.length-1)||!integer(l.attempt??0))return false;
      if(s.offerVersion===1&&(!J.offers(s).includes(c)||!object(l.shareUnits)||
        !J.currencies.every(key=>Number.isFinite(l.shareUnits[key])&&l.shareUnits[key]>0)))return false;
      if(!Array.isArray(l.outcomes)||l.outcomes.length!==l.index||!l.outcomes.every((o,i)=>won(o,c.boards[i])))return false;
      const originalDice=legacy||l.legacyRoster===true;
      if(!Array.isArray(l.roster)||l.roster.length<3||l.roster.length>s.members.length||
        !l.roster.every(m=>object(m)&&owns(m.name)&&(originalDice?legacyDie(m):member(m)))||!unique(l.roster.map(m=>m.name)))return false;
      if(!originalDice&&!l.roster.every(m=>
        (m.lightCone===null||(object(m.lightCone)&&Object.hasOwn(J.cones,m.lightCone.name)&&integer(m.lightCone.rank,1,5)))&&
        Array.isArray(m.relics)&&m.relics.every(r=>validRelic(r,s.version===2||l.legacyRelics===true))&&unique(m.relics.map(r=>r.slot))&&
        Array.isArray(m.teamGoods)&&m.teamGoods.every(n=>Object.hasOwn(J.goods,n))))return false;
    }else if(s.lock)return false;
    return true;
  }
  function usable(name){try{const store=globalThis[name];const k=key+'.check';store.setItem(k,'1');store.removeItem(k);return store}catch{return null}}
  function recover(envelope){
    if(!envelope)return {revision:0,state:null,previous:null};
    const upgrade=s=>valid(s)?(s.version===1?S.Journey.migrateLegacy(s):s.version===2?S.Journey.migrateRelics(s):s):null;
    const state=upgrade(envelope.state);
    if(state&&state===envelope.state&&![1,2].includes(envelope.previous?.version))return envelope;
    const previous=upgrade(envelope.previous);
    if(state)return {...envelope,state,previous:previous||state,notice:envelope.state.version===1?
      '旧旅程已转换，已补发胜利奖励并折算剩余补给与待领权益。':'旧遗器已转为 1 级，部位、主副属性种类和装备归属均已保留。'};
    if(previous)return {...envelope,state:previous,previous:null,notice:'已恢复上一处有效检查点。'};
    return {revision:envelope.revision||0,state:null,previous:null,notice:'此前旅程无法读取，请重新进入空间站。'};
  }
  function upgradeArchive(raw){
    if(!raw||![raw.state?.version,raw.previous?.version].some(v=>v===1||v===2))return raw;
    const upgraded=recover(raw);
    return upgraded.state?{...upgraded,revision:raw.revision+1}:raw;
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
              try{const alt=JSON.parse(storage?.getItem(key)||'null');if(alt?.revision>(chosen?.revision||0)&&(valid(alt.state)||valid(alt.previous)))chosen=alt}catch{}
            }
            chosen=upgradeArchive(chosen);
            if(chosen!==r.result)slot.put(chosen,'run');
          };
          tx.oncomplete=()=>resolve(chosen);tx.onabort=()=>reject(tx.error);tx.onerror=()=>{};
        });
        this.load(envelope);
      }catch{
        this.db=null;this.fallback=this.local||this.session;
        const loadWeb=()=>{
          const raw=this.readWeb(),upgraded=upgradeArchive(raw);
          if(upgraded!==raw){
            try{this.fallback?.setItem(key,JSON.stringify(upgraded))}catch{this.fallback=null}
          }
          this.load(upgraded);
        };
        if(globalThis.navigator?.locks?.request)await globalThis.navigator.locks.request(key,loadWeb);
        else loadWeb();
        this.notifyScope();
      }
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
        next=globalThis.navigator?.locks?.request?await globalThis.navigator.locks.request(key,mutate):mutate();
      }
      this.load(next);this.channel?.postMessage(next.revision);
      if(!this.channel){try{this.local?.setItem(key+'.revision',String(next.revision))}catch{}}
      return this.state;
    }
  }
  S.Storage=Storage;
})();
