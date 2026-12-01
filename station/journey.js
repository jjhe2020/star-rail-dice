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
  const items = {
    博士之袍:{slot:'curio',desc:'最后一个普攻面变为终结面。普攻、成功战技与受击各多回 10 点能量。'},
    人造陨石球:{slot:'curio',desc:'质量 ×1.38，边长 ×1.15，弹性 ×0.90。更适合在窄口阻挡追兵。'},
    福灵胶:{slot:'curio',desc:'弹性 ×1.28，质量 ×0.84。撞向柱脚时更容易弹去另一翼。'},
    碎星芳饵:{slot:'curio',desc:'出手力道 ×1.22，边长 ×0.90。从窄隙投进敌阵，冲得更远。'},
    天倾:{slot:'cone',desc:'普攻伤害 +1，强化后 +2。伤害战技每次至多给一名目标 +1。'},
    莳者的复明义眼:{slot:'eye',desc:'头部遗器。生命上限 +2，强化后 +3。'},
    圣骑的沉默誓环:{slot:'ring',desc:'手部遗器。为其他队友或舱施盾时盾量 +1，强化后 +2。'}
  };
  const relics=['莳者的复明义眼','圣骑的沉默誓环'];
  const zones=['基座舱段','收容舱段','支援舱段'];
  const modes=Object.keys(S.levels.modes);
  const byCard=new Map(S.levels.cards.map(c=>[c.id,c]));
  const member=(name,level=1)=>({name,level,engraved:false});
  const clone=o=>JSON.parse(JSON.stringify(o));
  const difficultyOf=s=>S.Difficulty.normalize(s?.difficulty,1);
  const curveOf=s=>s?.difficultyCurve===2?2:1;
  const initial=(seed,id,difficulty=10)=>({version:1,id,seed:seed>>>0,difficulty:S.Difficulty.normalize(difficulty),difficultyCurve:2,phase:'board',batch:1,members:names.slice(0,3).map(n=>member(n)),items:{},freeRecruit:true,freeCurio:true,supply:0,etch:'locked',pending:null,lock:null,receipts:[],last:null});
  const hand=(state)=>state.members.map(m=>{
    const result={...m,curio:null,cone:0,eye:0,ring:0};
    for(const [name,item] of Object.entries(state.items)) if(item.holder===m.name) {
      const slot=items[name].slot;result[slot]=slot==='curio'?name:item.rank;
    }
    return result;
  });
  function nominations(s){
    const baseSeen=new Set(), proposed=new Set(), values={};
    const lowest=s.members.reduce((a,b)=>b.level<a.level?b:a);
    for(const card of S.levels.cards.filter(c=>c.batch===s.batch)){
      let name=card.trainingBase;
      if(baseSeen.has(name)){
        const next=s.members.slice(3).find(m=>!proposed.has(m.name));
        if(next){name=next.name;proposed.add(name)}
      }
      baseSeen.add(card.trainingBase);
      if(s.members.find(m=>m.name===name).level===4)name=lowest.level<4?lowest.name:null;
      values[card.id]=name;
    }
    return values;
  }
  function pathSeed(seed,word){
    let hash=2166136261 ^ seed;
    for(const c of word)hash=Math.imul(hash^c.charCodeAt(0),16777619);
    return hash>>>0;
  }
  function requireThat(ok,reason){if(!ok)throw Error(reason)}
  function atBoard(s){requireThat(s.phase==='board','需要在委托板整备。')}
  function obtain(s,name){s.items[name]={holder:null,rank:1}}
  function pay(s,free){
    requireThat(s[free]||s.supply>0,'通用补给不足。');
    if(s[free])s[free]=false;else s.supply--;
  }
  function recruit(s,name){
    atBoard(s);requireThat(names.slice(3).includes(name)&&!s.members.some(m=>m.name===name),'该队员已在名册中。');
    pay(s,'freeRecruit');s.members.push(member(name,Math.ceil(s.batch/4)));
  }
  function claim(s,name){
    atBoard(s);requireThat(items[name]?.slot==='curio'&&!s.items[name],'该奇物已领取。');
    pay(s,'freeCurio');obtain(s,name);
  }
  function equip(s,name,who){
    atBoard(s);requireThat(!!s.items[name],'请先领取装备。');
    requireThat(!who||s.members.some(m=>m.name===who),'未找到队员。');
    if(who)for(const [other,entry] of Object.entries(s.items)){
      if(items[other].slot===items[name].slot && entry.holder===who)entry.holder=null;
    }
    s.items[name].holder=who||null;
  }
  function etch(s,name){
    atBoard(s);requireThat(s.batch===2&&s.etch==='open','本次编辑机会已经结束。');
    if(name){const m=s.members.find(m=>m.name===name);requireThat(m,'未找到队员。');m.engraved=true}
    s.etch=name?'used':'skipped';
  }
  function takeRelic(s,name){
    atBoard(s);requireThat(relics.includes(name),'未找到遗器。');
    if(s.pending==='relic'&&!s.items[name])obtain(s,name);
    else if(s.pending==='upgrade'&&s.items[name]?.rank===1)s.items[name].rank=2;
    else throw Error('本次遗器选择已经完成。');
    s.pending=null;
  }
  function accept(s,id){
    atBoard(s);const c=byCard.get(id);
    requireThat(c?.batch===s.batch,'这份委托不属于当前批次。');
    requireThat(!s.pending,'出发前需先选择本批遗器。');
    s.lock={card:id,index:0,attempt:0,roster:clone(hand(s)),trainee:nominations(s)[id],outcomes:[]};
    s.phase='playing';s.last=null;
  }
  function delivery(s){
    const n=s.batch,labels=[];
    if(n===1){s.etch='open';labels.push('下批开放一次骰面编辑')}
    if(n===2){if(s.etch==='open')s.etch='expired';obtain(s,'天倾');labels.push('获得光锥「天倾」')}
    if([4,8,10].includes(n)){s.supply++;labels.push('通用补给 +1')}
    if(n===5){s.pending='relic';labels.push('任选一件遗器')}
    if(n===7){s.items['天倾'].rank=2;labels.push('天倾强化 · 普攻增伤 +2')}
    if(n===9){const missing=relics.find(r=>!s.items[r]);if(missing){obtain(s,missing);labels.push('获得「'+missing+'」')}}
    if(n===11){s.pending='upgrade';labels.push('任选一件遗器强化')}
    return labels;
  }
  function outcome(s,token,result){
    const l=s.lock;
    if(s.phase!=='playing'||!l||token!==fightKey(s))return false;
    const record={board:byCard.get(l.card).boards[l.index],win:!!result.win,reason:String(result.reason||''),detail:String(result.detail||''),throws:result.throws||0};
    if(result.remaining)record.remaining={...result.remaining};
    record.attempts=(l.attempt||0)+1;
    s.last=record;
    if(!record.win){s.phase='lost';return true}
    l.outcomes.push(record);
    const card=byCard.get(l.card);
    if(l.index+1<card.boards.length){l.index++;s.phase='between';return true}
    if(s.receipts.some(r=>r.batch===s.batch))return false;
    const m=s.members.find(x=>x.name===l.trainee),before=m?.level;
    if(m)m.level=Math.min(4,m.level+1);
    s.receipts.push({card:card.id,batch:s.batch,training:m?{name:m.name,before,after:m.level}:null,
      rewards:delivery(s),outcomes:l.outcomes,roster:l.roster});
    s.phase=s.batch===12?'complete':'receipt';s.lock=null;return true;
  }
  function fightKey(s){return s.lock?[s.id,s.lock.card,s.lock.index,s.lock.attempt||0].join('/'):null}
  function startNext(s){
    requireThat(['between','lost'].includes(s.phase),'当前盘无法重开。');
    s.lock.attempt=s.phase==='lost'?(s.lock.attempt||0)+1:0;
    s.phase='playing';
  }
  function abandon(s){requireThat(['playing','between','lost'].includes(s.phase),'当前没有进行中的委托。');s.lock=null;s.phase='board';s.last=null}
  function nextBatch(s){requireThat(s.phase==='receipt'&&s.batch<12,'已完成本批推进。');s.batch++;s.phase='board'}
  function config(s){
    const l=s.lock,c=byCard.get(l.card),attempt=l.attempt||0;
    const path=c.id+'/'+l.index+(attempt?'/retry/'+attempt:'');
    return {boardId:c.boards[l.index],data:S.levels,seed:pathSeed(s.seed,path),difficulty:difficultyOf(s),
      curveVersion:curveOf(s),strengthSeed:s.seed>>>0,batch:s.batch,attempt,roster:clone(l.roster)};
  }
  S.Journey={names,roles,items,relics,zones,modes,byCard,initial,difficultyOf,curveOf,hand,nominations,pathSeed,recruit,claim,equip,etch,takeRelic,accept,outcome,fightKey,startNext,abandon,nextBatch,config};
})();
