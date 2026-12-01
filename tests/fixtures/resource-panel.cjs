"use strict";
const {createHash}=require("node:crypto");
require("../../station/levels.js");
require("../../station/difficulty.js");
const {levels,Difficulty}=globalThis.Station;
const version="resource-panel-v1", curveVersion=3;

// Source commissions supply the actual endgame layout and objective. The two
// pressure columns select a point on the production curve for a ten-share party.
const selections=[
  {id:"clear",boardId:"清4",cardId:"10D",batch:7,level:10,reason:"窄门前连续清三波，考察清杂和队伍续航。"},
  {id:"elite",boardId:"精3",cardId:"10B",batch:5,level:10,reason:"精英与远程护卫分居两翼，考察集中输出与打断。"},
  {id:"rescue",boardId:"舱5",cardId:"10C",batch:7,level:10,reason:"舱门承受远程火力，需同时挡住援军并凑足救援分。"},
  {id:"escort",boardId:"车4",cardId:"10A",batch:10,level:1,reason:"推车路线从右向左折返，考察占圈、位移与护送。"},
  {id:"stations",boardId:"站4",cardId:"10E",batch:10,level:1,reason:"两站横跨中线双柱，考察分兵并同步占点。"},
  {id:"boss",boardId:"首3",cardId:"12C",batch:8,level:10,reason:"终局首领占住中门，考察对单爆发及队伍存活。"},
  {id:"battle",boardId:"会3",cardId:"12D",batch:1,level:5,reason:"终局大盘同时面对十敌，考察多目标输出和抗压。"}
];

const boards=selections.map(s=>{
  const card=levels.cards.find(c=>c.id===s.cardId), mode=s.boardId[0];
  const sourcePosition=card?.boards.indexOf(s.boardId)??-1;
  if(sourcePosition<0)throw Error("正式委托中找不到校验布局 "+s.cardId+" / "+s.boardId);
  return {...s,sourceBatch:card.batch,sourcePosition:sourcePosition+1,mode,modeName:levels.modes[mode].kind,
    title:levels.layouts[s.boardId].title,goal:levels.modes[mode].goal,weight:1/selections.length};
});

const pilot={
  seeds:12, firstIndex:0, inventoryDomain:"panel-v1-pilot/inventory", battleDomain:"panel-v1-pilot/battle/",
  formationDomain:"panel-v1-pilot/formation/", budget:{jade:267,fragments:200,power:47},
  // Each row is [difficulty level, pressure batch]; 0 means the source commission's own batch.
  settings:[[1,1],[5,1],[10,2],[10,5],[10,7],[10,8],[1,0],[10,0],[20,0]],
  wins:{
    clear:[11,12,12,11,7,8,1,1,0], elite:[10,9,8,5,3,3,0,0,0], rescue:[11,10,10,8,6,5,0,0,0],
    escort:[12,12,11,11,11,8,4,3,1], stations:[12,12,11,9,8,7,6,4,0],
    boss:[10,10,8,8,9,8,2,1,0], battle:[9,5,2,2,1,0,0,0,0]
  },
  selectionRule:"各图选择独立均衡预算预试中胜率最接近50%的压力；相同时依次优先原始批次、最接近难度10、批次较后、难度较低。",
  description:"开局三人均分十份，80/60/14按原币四舍五入至267/200/47。各组共享12个采购种子和每个种子每张图的骰运、编制；每局只打一次。此预试仅用于设定压力。"
};

function canonical(value) {
  if(Array.isArray(value))return value.map(canonical);
  if(value!==null && typeof value==="object")
    return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
  return value;
}
function panelSignature(data=levels,profile=Difficulty.profile,selected=boards) {
  const cases=selected.map(({id,cardId,boardId,sourceBatch,sourcePosition,mode,level,batch,weight})=>{
    const source=data.cards.find(c=>c.id===cardId);
    if(source?.batch!==sourceBatch || source.boards[sourcePosition-1]!==boardId)
      throw Error("校验关的来源或盘序已改变 "+id);
    return {id,cardId,boardId,sourceBatch,sourcePosition,mode,level,batch,weight,
      rules:data.modes[mode],layout:data.layouts[boardId],
      profiles:[0,0x437fbdd1,0xffffffff].map(strengthSeed=>profile(level,{curveVersion,batch,strengthSeed,singleCurrency:false}))};
  });
  const content={version,curveVersion,placements:data.placements,reinforcements:data.objectiveReinforcements,cases};
  return createHash("sha256").update(JSON.stringify(canonical(content))).digest("hex");
}
function deepFreeze(value) {
  if(value!==null && typeof value==="object"){
    for(const item of Object.values(value))deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}
const layoutSignature=panelSignature();
if(layoutSignature!=="d97126e6c87a774e0916698f5c7fb2c56150759378bf7889b21d27fe55772f3f")
  throw Error("校验关卡组 v1 的布局、目标或强度与定版指纹不同。请核对改动并为有意变更的关卡组设新版本。");
const panel=deepFreeze({version,curveVersion,layoutSignature,boards,pilot});
module.exports={panel,panelSignature};

// Optional design audit: rerun the neutral pressure pilot after a gameplay change.
// It only prints observed wins and never selects new parameters or writes results.
if(require.main===module){
  if(process.argv.slice(2).join(" ")!=="--pilot")throw Error("用法：node tests/fixtures/resource-panel.cjs --pilot");
  const {board}=require("../calibrate.cjs");
  const spend=require("./resource-spending.cjs"), {Journey:J,Engine}=globalThis.Station;
  const rows=[];
  for(const entry of boards){
    const wins=pilot.settings.map(()=>0);
    for(let index=pilot.firstIndex;index<pilot.firstIndex+pilot.seeds;index++){
      const state=J.initial(J.pathSeed(index,pilot.inventoryDomain),"pilot",10);
      Object.assign(state.wallet,pilot.budget);spend(state);
      const roster=J.hand(state);
      for(const [column,[level,batch]] of pilot.settings.entries()){
        const engine=new Engine({boardId:entry.boardId,roster:structuredClone(roster),difficulty:level,
          curveVersion,batch:batch||entry.sourceBatch,seed:J.pathSeed(index,pilot.battleDomain+entry.boardId),
          strengthSeed:J.pathSeed(index,pilot.formationDomain+entry.boardId),recordFrames:false});
        const {result}=board(engine,350);
        if(result.capped)throw Error("压力预试没有分出胜负 "+entry.boardId+"/"+index);
        wins[column]+=Number(result.win);
      }
    }
    const pressures=pilot.settings.map(([level,batch],i)=>
      ["难度"+level+"／批"+(batch||"原"),wins[i]+"/"+pilot.wins[entry.id][i]]);
    rows.push({关卡:entry.boardId,样本:pilot.seeds,...Object.fromEntries(pressures)});
  }
  console.log("每格为本次胜场 / v1定版胜场，各用同一组 "+pilot.seeds+" 个中性采购种子。");
  console.table(rows);
}
