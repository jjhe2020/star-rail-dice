(() => {
  'use strict';
  const S = globalThis.Station;
  const base = '完整游戏设计/美术/';
  const folders = {portrait:'角色',avatar:'头像',skill:'行迹',enemy:'敌人',curio:'奇物',gear:'装备',station:'场景',effect:'动作'};
  S.art = (kind,name,skill) => base + folders[kind] + '/' + (kind === 'station' ? '空间站「黑塔」' : name) + (kind === 'skill' ? '/' + skill : '') + (kind === 'effect' ? '.jpg' : '.png');
  const names = ['三月七','丹恒','黑塔','艾丝妲','娜塔莎','开拓者'];
  const roles = {
    三月七:['冰','存护','让离自己最近的队友或救援舱获得护盾。'],
    丹恒:['风','巡猎','每掷第一次碰到敌人时，长枪追加一击。'],
    黑塔:['冰','智识','把锤子带进敌群，对半血以上的敌人打出更高伤害。'],
    艾丝妲:['火','同谐','以弹射清理近邻，让身边队员提早行动。'],
    娜塔莎:['物理','丰饶','为最近的伤员或救援舱恢复生命。'],
    开拓者:['物理','毁灭','挥动球棒，同时打击主目标和周围敌人。']
  };
  const cones = {
    天倾:{desc:'每阶叠影提高 10% 攻击。'},
    琥珀:{desc:'每阶叠影提高 10% 防御。'},
    物穰:{desc:'每阶叠影提高 10% 生命上限。'}
  };
  const goods=S.shopGoods ||= require('./shop-goods.js');
  const slots=['头部','手部','躯干','脚部','位面球','连结绳'];
  const statNames={attack:'攻击',defense:'防御',strength:'战技强度',maxHp:'生命上限',interval:'行动速度',maxEnergy:'终结技效率',startEnergy:'开场能量',mass:'质量',bounce:'弹性',power:'出手力道',size:'边长'};
  const stats=Object.keys(statNames);
  const relicBalance=S.relicBalance ||= require('./relic-balance.js');
  const relicCost=40;
  const relicUpgrades={1:{level:6,cost:1},6:{level:11,cost:1},11:{level:15,cost:1}};
  const warpCost=160, overflowRefund=32;
  const legacyVictoryReward={jade:160,fragments:120,power:20};
  const rewardUnits={jade:8,fragments:6,power:1};
  const currencies=Object.freeze(Object.keys(rewardUnits));
  const emptyWallet=()=>({jade:0,fragments:0,power:0});
  const zones=['基座舱段','收容舱段','支援舱段'];
  const modes=Object.keys(S.levels.modes);
  const byCard=new Map(S.levels.cards.map(c=>[c.id,c]));
  const batchRewardBase=new Map();
  let previousLastBase;
  for(const card of S.levels.cards.filter(c=>c.id.endsWith('A')).sort((a,b)=>a.batch-b.batch)){
    const hasMixedOffers=byCard.has(card.id.slice(0,-1)+'D');
    const firstBase=previousLastBase===undefined?18:previousLastBase+(hasMixedOffers?5:4);
    batchRewardBase.set(card.batch,firstBase);
    previousLastBase=firstBase+card.boards.length-1;
  }
  const mixedFocus=[['jade','fragments'],['fragments','power'],['power','jade']];
  function legacyQuote(card){
    const route='ABCDE'.indexOf(card.id.slice(-1));
    const focus=route<3?[currencies[route]]:mixedFocus[(card.batch-5+route-3)%3].slice();
    const boost=focus.length===1?2:1, discount=focus.length===1?1:2;
    const boards=card.boards.map((board,index)=>{
      const base=batchRewardBase.get(card.batch)+index;
      return Object.fromEntries(currencies.map(key=>[
        key,(base+(focus.includes(key)?boost:-discount))*rewardUnits[key]
      ]));
    });
    return {focus,shares:null,boards,total:boards.reduce(addReward,emptyWallet())};
  }
  const clone=o=>JSON.parse(JSON.stringify(o));
  const difficultyOf=s=>S.Difficulty.normalize(s?.difficulty,1);
  const curveOf=s=>S.Difficulty.isSupported(s?.difficultyCurve)?s.difficultyCurve:1;
  function pathSeed(seed,word){
    let hash=2166136261 ^ seed;
    for(const c of word)hash=Math.imul(hash^c.charCodeAt(0),16777619);
    return hash>>>0;
  }
  function requireThat(ok,reason){if(!ok)throw Error(reason)}
  function atRest(s){requireThat(['board','between','receipt','lost','complete'].includes(s.phase),'战斗结束后可整备。')}
  // This stream belongs to the inventory. Planning a shot or reloading a save cannot reroll it.
  function randomIndex(s,length){
    s.rngState=(s.rngState+0x6D2B79F5)>>>0;
    let x=s.rngState;
    x=Math.imul(x^x>>>15,x|1);
    x^=x+Math.imul(x^x>>>7,x|61);
    return Math.floor(((x^x>>>14)>>>0)/4294967296*length);
  }
  function pick(s,values){return values[randomIndex(s,values.length)]}
  function shuffle(values,seed,key){
    const stream={rngState:pathSeed(seed,key)},result=values.slice();
    for(let i=result.length-1;i>0;i--){
      const j=randomIndex(stream,i+1);
      [result[i],result[j]]=[result[j],result[i]];
    }
    return result;
  }
  function offers(s,batch=s.batch){
    const pool=S.levels.cards.filter(c=>c.batch===batch);
    if(s.offerVersion!==1)return pool;
    const selected=new Set(shuffle(pool,s.seed,'contracts/cards/'+batch).slice(0,3));
    return pool.filter(c=>selected.has(c));
  }
  function sharesFor(s,card){
    // Card selection, assignment of the harder job and rotation of its currency
    // have independent streams. A three-batch block offers each single focus once.
    const batch=card.batch, cycle=Math.floor((batch-1)/3),pos=(batch-1)%3;
    const jobs=shuffle(offers(s,batch),s.seed,'contracts/types/'+batch);
    const slot=jobs.findIndex(c=>c.id===card.id);
    requireThat(slot>=0,'这份委托不在本趟报价中。');
    const order=shuffle(currencies,s.seed,'contracts/focus/'+cycle);
    const direction=shuffle([1,2],s.seed,'contracts/pair/'+cycle)[0];
    const single=order[pos],partner=order[(pos+direction)%3],shares=emptyWallet();
    for(const key of currencies){
      if(slot===0)shares[key]=key===single?5:0;
      else if(slot===1)shares[key]=key===single?0:2;
      else shares[key]=key===single||key===partner?2:0;
    }
    return shares;
  }
  function shareScale(card,index){
    if(typeof card==='string')card=byCard.get(card);
    requireThat(card && Number.isInteger(index) && index>=0 && index<card.boards.length,'委托盘序无效。');
    return (batchRewardBase.get(card.batch)+index)/batchRewardBase.get(1);
  }
  function rewardPreview(id,s){
    const card=byCard.get(id);
    requireThat(card,'未找到委托。');
    if(s?.offerVersion!==1)return legacyQuote(card);
    const shares=sharesFor(s,card),focus=currencies.filter(key=>shares[key]>0);
    const units=s.lock?.card===id?s.lock.shareUnits:S.resourceValues;
    const boards=card.boards.map((_,index)=>{
      const scale=shareScale(card,index);
      return Object.fromEntries(currencies.map(key=>[key,shares[key]*Math.round(units[key]*scale)]));
    });
    return {focus,shares,boards,total:boards.reduce(addReward,emptyWallet())};
  }
  function challengeOptions(s,id){
    const card=byCard.get(id);
    requireThat(card,'未找到委托。');
    const singleCurrency=s.offerVersion===1 && Object.values(sharesFor(s,card)).includes(5);
    return {curveVersion:curveOf(s),strengthSeed:s.seed>>>0,batch:card.batch,singleCurrency};
  }
  function cardChallenge(s,id){
    return S.Difficulty.profile(difficultyOf(s),challengeOptions(s,id));
  }
  function refreshOffers(s){
    const pool=Object.keys(goods).filter(n=>goods[n].kind==='blessing'||!s.teamGoods[n]);
    const offers=[];
    for(let i=0;i<3;i++)offers.push(pool.splice(randomIndex(s,pool.length),1)[0]);
    // At least one new item is visible even when the random draw repeats the previous trio.
    if(offers.every(name=>s.shop.offers.includes(name)))offers[2]=pick(s,pool);
    s.shop.offers=offers;
  }
  function initial(seed,id,difficulty=10){
    const s={version:3,offerVersion:1,id,seed:seed>>>0,difficulty:S.Difficulty.normalize(difficulty),difficultyCurve:S.Difficulty.currentVersion,
      phase:'board',batch:1,members:names.slice(0,3).map(name=>({name,eidolon:0})),wallet:emptyWallet(),
      cones:{},teamGoods:{},relics:[],relicSerial:0,crystals:0,shop:{offers:[],refreshCost:10},rngState:pathSeed(seed,'progression'),
      contractSerial:0,lock:null,receipts:[],last:null};
    refreshOffers(s);
    return s;
  }
  function hand(s){
    const teamGoods=Object.entries(s.teamGoods).flatMap(([name,count])=>Array(count).fill(name));
    return s.members.map(m=>{
      const equipped=Object.entries(s.cones).find(([,c])=>c.holder===m.name);
      return {...m,lightCone:equipped?{name:equipped[0],rank:equipped[1].rank}:null,
        relics:clone(s.relics.filter(r=>r.holder===m.name)),teamGoods:teamGoods.slice()};
    });
  }
  function spend(s,key,price){
    atRest(s);
    requireThat(s.wallet[key]>=price,({jade:'星琼',fragments:'宇宙碎片',power:'开拓力'})[key]+'不足。');
    s.wallet[key]-=price;
  }
  const drawPool=[...names,...Object.keys(cones)];
  function warp(s){
    spend(s,'jade',warpCost);
    const name=pick(s,drawPool),character=names.includes(name);
    const entry=character?s.members.find(m=>m.name===name):s.cones[name];
    const previous=entry?(character?entry.eidolon:entry.rank):null;
    const cap=character?6:5;
    const rank=previous===null?(character?0:1):Math.min(previous+1,cap);
    const refund=previous===cap?overflowRefund:0;
    if(character){
      if(entry)entry.eidolon=rank;
      else s.members.push({name,eidolon:rank});
    }else if(entry)entry.rank=rank;
    else s.cones[name]={rank,holder:null};
    s.wallet.jade+=refund;
    return {kind:character?'character':'cone',name,rank,refund,isNew:!entry};
  }
  function buy(s,name){
    requireThat(s.shop.offers.includes(name),'商品已刷新。');
    const good=goods[name];
    requireThat(good.kind==='blessing'||!s.teamGoods[name],'已持有该奇物。');
    spend(s,'fragments',good.price);
    s.teamGoods[name]=(s.teamGoods[name]||0)+1;
    s.shop.refreshCost=10;
    refreshOffers(s);
  }
  function refreshShop(s){
    spend(s,'fragments',s.shop.refreshCost);
    s.shop.refreshCost=Math.min(100,s.shop.refreshCost+10);
    refreshOffers(s);
  }
  function rollValue(range,fraction){
    const [min,max]=range;
    return Math.round((min+(max-min)*fraction)*relicBalance.scale*10000)/10000;
  }
  const bonusRange=i=>relicBalance.stages===undefined?relicBalance.bonus:relicBalance.stages[i];
  function maxRelicPositive(){
    const {stages,scale,repeatMain=0,positive,negative}=relicBalance;
    requireThat(Number.isFinite(scale)&&scale>0&&Number.isFinite(repeatMain)&&repeatMain>=0&&repeatMain<=100,'遗器强度或主属性重复概率无效。');
    requireThat(stages===undefined||Array.isArray(stages)&&stages.length===5,'遗器需有五档强化词条区间。');
    const extra=Array.from({length:5},(_,i)=>bonusRange(i));
    for(const range of [positive,negative,...extra]){
      requireThat(Array.isArray(range)&&range.length===2&&range.every(Number.isFinite)&&range[0]>0&&range[1]>=range[0]&&rollValue(range,0)>0,'遗器百分比区间无效。');
    }
    requireThat(rollValue(positive,0)>rollValue(negative,1),'初始正属性下限应大于负属性上限。');
    return [positive,...extra].reduce((ticks,r)=>ticks+Math.round(rollValue(r,1)*10000),0)/10000;
  }
  function positiveStat(stream,weights){
    if(!weights||!Object.keys(weights).length)return pick(stream,stats);
    const entries=Object.entries(weights);
    requireThat(entries.every(([key,n])=>stats.includes(key)&&Number.isSafeInteger(n)&&n>0),'遗器正属性权重必须为正整数。');
    const total=stats.length+entries.reduce((sum,[,n])=>sum+n-1,0);
    requireThat(Number.isSafeInteger(total),'遗器正属性权重总和过大。');
    let ticket=randomIndex(stream,total);
    for(const key of stats){
      ticket-=weights[key]??1;
      if(ticket<0)return key;
    }
  }
  function makeRelic(s,slot,weights=relicBalance.weights){
    const stat=positiveStat(s,weights);
    return {id:'r'+(++s.relicSerial),name:slot+'遗器',slot,holder:null,level:1,bonusRolls:[],
      positive:{stat,value:rollValue(relicBalance.positive,randomIndex(s,11)/10)},
      negative:{stat:pick(s,stats.filter(key=>key!==stat)),value:-rollValue(relicBalance.negative,randomIndex(s,5)/4)}};
  }
  function farmRelics(s){
    requireThat(maxRelicPositive()<14,'满级遗器的正向属性总和须低于旧紫色遗器的 14%。');
    spend(s,'power',relicCost);
    const pair=[makeRelic(s,pick(s,slots)),makeRelic(s,pick(s,slots))];
    s.relics.push(...pair);
    s.crystals++;
    return pair;
  }
  function nextRelicUpgrade(relic){return relicUpgrades[relic.level]||null}
  function earnedTicks(relic){
    return [relic.positive,...relic.bonusRolls].reduce((sum,r)=>sum+Math.round(r.value*10000),0);
  }
  function expectedBonus(relic,from,to){
    const limit=relic.positive?139999-earnedTicks(relic)-(5-to):Infinity;
    let max=0,sum=0;
    for(let i=from;i<to;i++){
      const range=bonusRange(i);
      max+=Math.round(rollValue(range,1)*10000);
      for(let roll=0;roll<=10;roll++)sum+=Math.round(rollValue(range,roll/10)*10000);
    }
    if(max<=limit)return sum/110000;
    // Only a saved item rolled under a different balance can hit the aggregate cap.
    // Once capped, every remaining line has exactly one tick of headroom reserved for it.
    let counts=new Map([[0,1]]);
    for(let i=from;i<to;i++){
      const next=new Map(),range=bonusRange(i);
      for(let roll=0;roll<=10;roll++){
        const ticks=Math.round(rollValue(range,roll/10)*10000);
        for(const [earned,count] of counts){
          const value=Math.min(limit,earned+ticks);
          next.set(value,(next.get(value)||0)+count);
        }
      }
      counts=next;
    }
    let weighted=0;
    for(const [ticks,count] of counts)weighted+=ticks*count;
    return weighted/(11**(to-from))/10000;
  }
  function expectedRelicUpgrade(relic){
    const next=nextRelicUpgrade(relic);
    if(!next)return null;
    let totalCost=0;
    for(let level=relic.level;level<15;){
      const step=relicUpgrades[level];
      totalCost+=step.cost;
      level=step.level;
    }
    const from=Math.floor(relic.level/3);
    const immediate=expectedBonus(relic,from,Math.floor(next.level/3)),all=expectedBonus(relic,from,5);
    return {next:{...next,mean:immediate,perCrystal:immediate/next.cost},
      toMax:{level:15,cost:totalCost,mean:all,perCrystal:all/totalCost}};
  }
  function upgradeRelic(s,id,expectedLevel){
    atRest(s);
    const relic=s.relics.find(r=>r.id===id);
    requireThat(relic,'尚未获得这件遗器。');
    requireThat(expectedLevel===undefined||relic.level===expectedLevel,'遗器等级已变动。');
    const next=nextRelicUpgrade(relic);
    requireThat(next,'遗器已达 15 级。');
    requireThat(s.crystals>=next.cost,'遗失晶块不足。');
    requireThat(maxRelicPositive()<14,'满级遗器的正向属性总和须低于旧紫色遗器的 14%。');
    requireThat(139999-earnedTicks(relic)>=5-relic.bonusRolls.length,'已有遗器词条超过强化上限。');
    for(let n=relic.bonusRolls.length+1;n<=Math.floor(next.level/3);n++){
      const label='relic/'+id+'/'+(n*3),stream={rngState:pathSeed(s.seed,label)};
      let stat=positiveStat(stream,relicBalance.weights);
      if(relicBalance.repeatMain>0){
        const repeat={rngState:pathSeed(s.seed,label+'/repeat')};
        if(randomIndex(repeat,2**32)/2**32*100<relicBalance.repeatMain)stat=relic.positive.stat;
      }
      const value=rollValue(bonusRange(n-1),randomIndex(stream,11)/10);
      // An older save can combine a strong earlier roll with a newly strengthened late stage.
      // Preserve its earned stats and leave at least one tick for each later positive roll.
      const headroom=(139999-earnedTicks(relic)-(5-n))/10000;
      relic.bonusRolls.push({stat,value:Math.min(value,headroom)});
    }
    s.crystals-=next.cost;
    relic.level=next.level;
    return relic;
  }
  function salvageRelic(s,id){
    atRest(s);
    const index=s.relics.findIndex(r=>r.id===id);
    requireThat(index>=0,'尚未获得这件遗器。');
    const [relic]=s.relics.splice(index,1);
    s.crystals++;
    return relic;
  }
  function equip(s,item,peers,who){
    atRest(s);
    requireThat(item,'尚未获得这件装备。');
    requireThat(!who||s.members.some(m=>m.name===who),'未找到队员。');
    if(who)for(const other of peers)if(other.holder===who)other.holder=null;
    item.holder=who||null;
  }
  function equipRelic(s,id,who){
    const item=s.relics.find(r=>r.id===id);
    equip(s,item,item?s.relics.filter(r=>r.slot===item.slot):[],who);
  }
  function equipCone(s,name,who){
    equip(s,Object.hasOwn(s.cones,name)?s.cones[name]:null,Object.values(s.cones),who);
  }
  function accept(s,id){
    requireThat(s.phase==='board','需要在委托板接取。');
    requireThat(byCard.get(id)?.batch===s.batch,'这份委托不属于当前批次。');
    requireThat(offers(s).some(card=>card.id===id),'这份委托不在本趟报价中。');
    s.contractSerial++;
    s.lock={card:id,index:0,attempt:0,roster:hand(s),outcomes:[]};
    if(s.offerVersion===1)s.lock.shareUnits={...S.resourceValues};
    s.phase='playing';s.last=null;
  }
  function addReward(wallet,reward){
    for(const key of currencies)wallet[key]+=reward[key];
    return wallet;
  }
  function outcome(s,token,result){
    const l=s.lock;
    if(s.phase!=='playing'||!l||token!==fightKey(s))return false;
    const card=byCard.get(l.card);
    const record={board:card.boards[l.index],win:!!result.win,reason:String(result.reason||''),detail:String(result.detail||''),throws:result.throws||0,attempts:(l.attempt||0)+1};
    if(result.remaining)record.remaining={...result.remaining};
    s.last=record;
    if(!record.win){s.phase='lost';return true}
    record.reward=rewardPreview(card.id,s).boards[l.index];
    addReward(s.wallet,record.reward);
    l.outcomes.push(record);
    if(l.index+1<card.boards.length){l.index++;s.phase='between';return true}
    const rewards=l.outcomes.reduce((sum,o)=>addReward(sum,o.reward),emptyWallet());
    s.receipts.push({card:card.id,batch:s.batch,rewards,outcomes:l.outcomes,roster:l.roster});
    s.phase=s.batch===12?'complete':'receipt';s.lock=null;return true;
  }
  function fightKey(s){return s.lock?[s.id,s.contractSerial,s.lock.card,s.lock.index,s.lock.attempt||0].join('/'):null}
  function startNext(s){
    requireThat(['between','lost'].includes(s.phase),'当前盘无法重开。');
    s.lock.attempt=s.phase==='lost'?(s.lock.attempt||0)+1:0;
    s.lock.roster=hand(s);
    delete s.lock.legacyRoster;
    delete s.lock.legacyRelics;
    s.phase='playing';
  }
  function abandon(s){requireThat(['playing','between','lost'].includes(s.phase),'当前没有进行中的委托。');s.lock=null;s.phase='board';s.last=null}
  function nextBatch(s){requireThat(s.phase==='receipt'&&s.batch<12,'已完成本批推进。');s.batch++;s.phase='board'}
  function config(s){
    const l=s.lock,c=byCard.get(l.card),attempt=l.attempt||0;
    const path=c.id+'/'+l.index+(attempt?'/retry/'+attempt:'');
    return {boardId:c.boards[l.index],data:S.levels,seed:pathSeed(s.seed,path),difficulty:difficultyOf(s),
      ...challengeOptions(s,c.id),attempt,roster:clone(l.roster)};
  }
  function migrateLegacy(old){
    const s=initial(old.seed,old.id,old.difficulty);
    delete s.offerVersion;
    for(const key of ['batch','phase','difficulty','difficultyCurve'])s[key]=old[key];
    s.members=old.members.map(m=>({name:m.name,eidolon:m.level-1+Number(!!m.engraved)}));
    s.wallet.jade=warpCost*(Number(!!old.freeRecruit)+old.supply+Number(old.etch==='open'));
    // The unspent pick in a v1 save was worth the original shop maximum.
    if(old.freeCurio)s.wallet.fragments=200;
    if(old.pending)s.wallet.power=old.pending==='upgrade'?40:10;
    for(const [name,item] of Object.entries(old.items)){
      if(goods[name]?.kind==='curio')s.teamGoods[name]=1;
      else if(name==='天倾')s.cones[name]={rank:item.rank,holder:item.holder||null};
      else{
        const slot=name==='莳者的复明义眼'?'头部':'手部';
        const relic=makeRelic(s,slot,null);
        relic.holder=item.holder||null;s.relics.push(relic);
      }
    }
    refreshOffers(s);
    function credit(o){
      addReward(s.wallet,legacyVictoryReward);
      return {...o,reward:{...legacyVictoryReward}};
    }
    s.receipts=old.receipts.map(r=>{
      const outcomes=r.outcomes.map(credit);
      return {card:r.card,batch:r.batch,outcomes,roster:r.roster,
        rewards:outcomes.reduce((sum,o)=>addReward(sum,o.reward),emptyWallet())};
    });
    s.contractSerial=s.receipts.length+(old.lock?1:0);
    if(old.lock){
      const {card,index,attempt=0,outcomes}=old.lock;
      s.lock={card,index,attempt,roster:hand(s),outcomes:outcomes.map(credit)};
      if(old.phase==='playing'){
        s.lock.roster=clone(old.lock.roster);
        s.lock.legacyRoster=true;
      }
    }
    if(old.last)s.last=old.last.win?{...old.last,reward:{...legacyVictoryReward}}:{...old.last};
    return s;
  }
  function migrateRelics(old){
    const s=clone(old);
    s.version=3;
    s.crystals=0;
    s.relicSerial=s.relics.length;
    for(const r of s.relics){
      const gold=r.rarity==='gold';
      const clamp=n=>Math.max(0,Math.min(1,n));
      r.positive.value=rollValue(relicBalance.positive,clamp((r.positive.value-(gold?26:14))/(gold?10:6)));
      r.negative.value=-rollValue(relicBalance.negative,clamp((-r.negative.value-(gold?3:6))/3));
      delete r.rarity;
      r.level=1;
      r.bonusRolls=[];
    }
    if(s.lock&&!s.lock.legacyRoster)s.lock.legacyRelics=true;
    return s;
  }
  S.Journey={names,roles,cones,goods,slots,statNames,relicCost,warpCost,overflowRefund,currencies,
    offers,shareScale,rewardPreview,cardChallenge,get shareUnits(){return S.resourceValues},zones,modes,byCard,
    initial,difficultyOf,curveOf,hand,pathSeed,warp,buy,refreshShop,farmRelics,maxRelicPositive,nextRelicUpgrade,expectedRelicUpgrade,upgradeRelic,salvageRelic,equipRelic,equipCone,
    accept,outcome,fightKey,startNext,abandon,nextBatch,config,migrateLegacy,migrateRelics};
})();
