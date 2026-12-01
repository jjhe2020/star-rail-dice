"use strict";

// fit --pilot=pilot.json [--out=fit.json]
// refit --pilot=pilot.json --initial=initial-standard.json [--out=refit.json]
// report --baseline=baseline.json --pilot=pilot.json --final=final.json
//        --alternate=alternate.json --out=measurements.json --js=curve-results.js
//        [--initial=initial-standard.json --initialalternate=initial-alternative.json [--matched=matched-before.json]]
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {seedFor, wilson} = require("./curve-audit.cjs");
const {standardRoute} = require("./calibrate.cjs");
const {refine} = require("./refine-progression-curve.cjs");
const {Difficulty,Journey} = globalThis.Station;
const routeCards = {
  standard:standardRoute,
  alternative:["01B","02B","03B","04C","05D","06D","07C","08A","09B","10B","11D","12C"]
};
const routes = Object.fromEntries(Object.entries(routeCards).map(([name,cards]) => [
  name, cards.flatMap(card=>Journey.byCard.get(card).boards.map((board,i)=>({card,position:i+1,board})))
]));
const allLevels = Array.from({length:20},(_,i)=>i+1);
const targets = allLevels.map(level=>(level<10 ? 100-3*level : 70-6*(level-10))/100);
const sha256 = data => crypto.createHash("sha256").update(data).digest("hex");
const integer = (value,lo,hi) => Number.isSafeInteger(value) && value>=lo && value<=hi;
function check(ok,message){if(!ok) throw new Error(message)}

function publishedCoordinate(level) {
  const center=Difficulty.profile(level,{curveVersion:3,batch:1});
  return (center.health-.48)/1.44;
}
function verifyPublishedFit(model) {
  check(model.t.length===20,"拟合须给出 20 档压力坐标");
  for(const level of allLevels){
    check(Math.abs(model.t[level-1]-publishedCoordinate(level))<=1e-8,
      "难度 "+level+" 的拟合参数与当前生产曲线不符");
  }
}
function checkFormation(row,batch,coordinates,actual,prefix) {
  const expected=Difficulty.profile(row.level,{curveVersion:row.curveVersion,batch,strengthSeed:row.seed});
  check(actual && actual.level===row.level,prefix+" 缺少对应档位的实际敌方倍率");
  if(coordinates){
    // Historical candidates share the production seed offset and batch slopes.
    // Restore their original center without changing today's play configuration.
    const delta=coordinates[row.level-1]-publishedCoordinate(row.level);
    const step=delta*(batch<=8?24-2*(batch-1)/7:22+40*(batch-8)/4);
    expected.health+=.06*step;
    expected.attack+=.08*step;
    expected.tempo+=.027*step;
    for(const key of ["health","attack","tempo"])check(Math.abs(actual[key]-expected[key])<=1e-10,prefix+" 与历史候选的 "+key+" 倍率不符");
    return;
  }
  for(const key of ["health","attack","tempo"])check(actual[key]===expected[key],prefix+" 与生产曲线的 "+key+" 倍率不符");
}
function checkedBoards(row,layout,coordinates) {
  const id = row.route+"/难度"+row.level+"/种子"+row.seed;
  check(typeof row.complete==="boolean" && typeof row.ordered==="boolean",id+" 缺少旅程判定");
  check(Array.isArray(row.boards) && integer(row.boards.length,1,layout.length),id+" 盘数错误");
  const seen = new Set();
  let failed = false;
  const boards = row.boards.map((board,order)=>{
    const index=board.index, expected=layout[index-1], prefix=id+"/盘"+index;
    check(expected && !seen.has(index) && integer(index,1,layout.length),prefix+" 盘号重复或超界");
    seen.add(index);
    check(!row.ordered || index===order+1,prefix+" 正序旅程盘序不连续");
    check(expected.card===board.card && expected.board===board.board && expected.position===board.position,prefix+" 与路线不符");
    check(Array.isArray(board.attempts) && integer(board.attempts.length,1,3),prefix+" 尝试数超界");
    const attempts = board.attempts.map((a,i)=>{
      const key=board.card+"/"+(board.position-1)+(i?"/retry/"+i:"");
      check(a.seed===Journey.pathSeed(row.seed,key),prefix+" 尝试种子与旅程、盘序和重试号不符");
      checkFormation(row,Journey.byCard.get(board.card).batch,coordinates,a.enemyProfile,prefix+"/尝试"+(i+1));
      check(typeof a.win==="boolean" && integer(a.throws,0,350) && !a.capped &&
        typeof a.reason==="string" && a.reason && !a.reason.includes("投掷上限"),prefix+" 缺少真实战果或投数不合法");
      check(!a.win || i===board.attempts.length-1,prefix+" 成功后发生多余重试");
      return (a.win?1:-1)*(a.throws+1);
    });
    if(attempts.at(-1)<0) {
      check(attempts.length===3 && order===row.boards.length-1,prefix+" 未在一盘三败时停止");
      failed=true;
    }
    return [index,...attempts];
  });
  check(row.complete ? (!failed && seen.size===30) : failed,id+" 整趟判定与逐盘证据不一致");
  return boards;
}

function readPhase(filename,route,phase,firstT) {
  const firstRound=["initial","initialAlternate","matched"].includes(phase);
  if(firstRound)check(Array.isArray(firstT)&&firstT.length===20&&firstT.every((v,i)=>Number.isFinite(v)&&(!i||v>firstT[i-1])),"首轮实测校验需要拟合自 pilot 的 20 档压力坐标");
  const coordinates=phase==="pilot"?allLevels.map(level=>(level-1)/19):firstRound?firstT:null;
  const bytes=fs.readFileSync(filename), raw=JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/,""));
  check(/^[0-9a-f]{64}$/.test(raw.signature),filename+" 缺少采样代码 SHA-256");
  check(Array.isArray(raw.design) && Array.isArray(raw.rows) && raw.options,filename+" 并非 curve-audit 输出");
  const groups=new Map(), seenDesign=new Set();
  for(const d of raw.design) {
    const key=d.route+"/"+d.level;
    check(routes[d.route] && integer(d.level,1,20) && integer(d.count,1,1e7) &&
      ["discovery","validation","alternative"].includes(d.stream) && !seenDesign.has(key),filename+" 设计分组无效或重复");
    seenDesign.add(key);
    if(d.route===route)groups.set(d.level,{design:d,seeds:new Set(),indices:new Set(),samples:[],wins:0,orderedRuns:0});
  }
  check(groups.size,filename+" 缺少路线 "+route);
  const versions=new Set(), seedSet=new Set();
  const offset=Number(raw.options.offset);
  check(integer(offset,0,1e7),filename+" 样本偏移无效");
  for(const row of raw.rows) {
    check(seenDesign.has(row.route+"/"+row.level),filename+" 含未计划的路线或档位");
    if(row.route!==route)continue;
    const g=groups.get(row.level), d=g.design;
    check(integer(row.sample,offset,offset+d.count-1) && !g.indices.has(row.sample),filename+" 样本号重复或超出预定范围");
    check(seedFor(d.stream,row.sample)===row.seed && !g.seeds.has(row.seed),filename+" 种子重复或与预定样本不符");
    check(integer(row.curveVersion,1,3),filename+" 曲线版本无效");
    versions.add(row.curveVersion);
    g.seeds.add(row.seed);g.indices.add(row.sample);seedSet.add(row.seed);
    const boards=checkedBoards(row,routes[route],coordinates);
    g.samples.push([row.sample,row.seed,Number(row.ordered),Number(row.complete),boards]);
    g.wins+=Number(row.complete);g.orderedRuns+=Number(row.ordered);
  }
  check(versions.size===1,filename+" 混合了不同曲线版本");
  const version=[...versions][0];
  if(raw.options.curveversion!=null)check(version===Number(raw.options.curveversion),filename+" 预定版本与实际版本不同");
  check(version===(phase==="baseline"?2:3),filename+" 采样阶段与实际曲线版本不同");
  const levels=[...groups.keys()].sort((a,b)=>a-b).map(level=>{
    const g=groups.get(level), runs=g.samples.length, stats=raw.byRoute?.[route]?.[level];
    check(runs===g.design.count,filename+" 档位 "+level+" 采样未完成");
    check(stats?.wins===g.wins && stats.runs===runs,filename+" 档位 "+level+" 原始汇总与逐趟实测不符");
    g.samples.sort((a,b)=>a[0]-b[0]);
    return {level,wins:g.wins,runs,rate:g.wins/runs,ci95:wilson(g.wins,runs),orderedRuns:g.orderedRuns,samples:g.samples};
  });
  if(phase==="final")check(levels.length===20,filename+" 最终标准路线必须包含全部 20 档");
  const adjacentPairs=[];
  for(let i=1;i<levels.length;i++){
    const lower=levels[i-1], higher=levels[i];
    if(higher.level!==lower.level+1)continue;
    const bySeed=new Map(higher.samples.map(sample=>[sample[1],sample[3]]));
    const pairs=lower.samples.filter(sample=>bySeed.has(sample[1]));
    adjacentPairs.push({lower:lower.level,higher:higher.level,sameSeeds:pairs.length,
      lowerOnly:pairs.filter(sample=>sample[3]&&!bySeed.get(sample[1])).length,
      higherOnly:pairs.filter(sample=>!sample[3]&&bySeed.get(sample[1])).length});
  }
  const {out,...options}=raw.options;
  return {source:path.basename(filename),sha256:sha256(bytes),signature:raw.signature,curveVersion:version,route,
    method:raw.method,options,design:raw.design.filter(d=>d.route===route),distinctSeeds:seedSet.size,adjacentPairs,levels};
}

const logistic=x=>x>=0?1/(1+Math.exp(-x)):Math.exp(x)/(1+Math.exp(x));
const logit=p=>Math.log(p/(1-p));
function bisect(lo,hi,score) {
  for(let i=0;i<70;i++){
    const mid=(lo+hi)/2;
    if(score(mid)>0)lo=mid;else hi=mid;
  }
  return (lo+hi)/2;
}
function safeCoordinate(raw) {
  // First-batch health at the weakest formation is 0.468 + 1.44*t.
  // A smooth tail above -0.30 keeps even extrapolated grades positive.
  if(raw<-.2)return -.3+.1/(1+(-.2-raw)/.1);
  if(raw>1.5)return 2-.5/(1+(raw-1.5)/.5);
  return raw;
}
function fit(pilot) {
  const {levels}=pilot;
  check(levels.length>=2,"调参至少需要两个不同压力锚点");
  const seedOrder=levels[0].samples.map(row=>row[1]);
  for(const g of levels)check(g.runs===seedOrder.length && g.samples.every((row,i)=>row[1]===seedOrder[i]),
    "调参压力锚点必须使用同一组配对种子");
  const anchors=levels.map(({level,wins,runs})=>({level,x:(level-1)/19,wins,runs}));
  const wins=anchors.reduce((n,g)=>n+g.wins,0), runs=anchors.reduce((n,g)=>n+g.runs,0);
  check(wins>0&&wins<runs,"所有压力均全胜或全败，无法辨识难度曲线");
  // Fit a common monotone mean to the binomial margins. Seed reuse affects
  // uncertainty; no intercept/slope standard errors are estimated from these margins.
  const interceptAt=b=>bisect(-64,64,a=>anchors.reduce((n,g)=>
    n+g.wins-g.runs*logistic(a-b*(g.x-.5)),-a/16));
  const slope=bisect(.25,32,b=>{
    const a=interceptAt(b);
    return anchors.reduce((n,g)=>n-(g.x-.5)*(g.wins-g.runs*logistic(a-b*(g.x-.5))),-(b-6)/25);
  });
  const intercept=interceptAt(slope);
  const inverse=targets.map(target=>.5+(intercept-logit(target))/slope);
  const t=inverse.map(x=>Number(safeCoordinate(x).toFixed(8)));
  check(t.every((v,i)=>Number.isFinite(v)&&(!i||v>t[i-1])),"拟合无法产生严格递增的参数");
  return {method:"拟合配对种子在各锚点的边际通关率。logit(p) = a − b × (t − 0.5)。仅用于点估计，不从跨档独立性推断不确定度。",
    inputs:"初始均匀压力 t=(锚点档位−1)/19",pilotSignature:pilot.signature,pilotSha256:pilot.sha256,distinctSeeds:seedOrder.length,
    regularization:{aMean:0,aVariance:16,bMean:6,bVariance:25,bLimits:[.25,32]},
    extrapolation:"原样使用 [−0.2,1.5] 内的逆解。更低按 −0.3+0.1/(1+(−0.2−x)/0.1)，更高按 2−0.5/(1+(x−1.5)/0.5) 轻缓外推。",
    intercept,slope,targets,t,unboundedT:inverse,
    anchors:anchors.map(g=>({...g,fittedRate:logistic(intercept-slope*(g.x-.5))}))};
}

function seeds(phase){return new Set(phase.levels.flatMap(g=>g.samples.map(s=>s[1])))}
function checkDisjoint(a,b,message){
  const seen=seeds(a);
  check(![...seeds(b)].some(seed=>seen.has(seed)),message);
}
function verifyFirstRound(pilot,initial,initialAlternate){
  check(initial.levels.length===allLevels.length,"首轮标准路线须覆盖 1 至 20 档");
  const cohort=initial.levels[0].samples;
  for(const [i,g] of initial.levels.entries()){
    check(g.level===i+1&&g.runs===48&&g.samples.length===48&&g.orderedRuns===48,
      "首轮标准路线难度 "+(i+1)+" 需要 48 趟正序实测");
    check(g.samples.every((row,j)=>row[0]===cohort[j][0]&&row[1]===cohort[j][1]&&row[2]===1),
      "首轮标准路线难度 "+g.level+" 的配对样本不同");
  }
  checkDisjoint(pilot,initial,"首轮标准路线与 pilot 调参样本重合");
  if(!initialAlternate)return;
  check(initial.signature===initialAlternate.signature,"首轮标准与替代路线的代码指纹不同");
  check(initialAlternate.levels.length===allLevels.length,"首轮替代路线须覆盖 1 至 20 档");
  for(const [i,g] of initialAlternate.levels.entries()){
    check(g.level===i+1&&g.runs===12&&g.samples.length===12&&
      g.samples.every((row,j)=>row[0]===cohort[j][0]&&row[1]===cohort[j][1]),
      "首轮替代路线难度 "+(i+1)+" 必须匹配标准路线前 12 个样本");
  }
}
function verifyReportEvidence({baseline,pilot,initial,initialAlternate,matched,final,alternate},model){
  verifyPublishedFit(model);
  check(model.targets?.length===allLevels.length && allLevels.every(level=>
    model.targets[level-1]===Difficulty.targetProbability(level,3)),"拟合的逐档目标与生产曲线不符");
  check(baseline.signature===pilot.signature,"基线与调参使用的候选代码指纹不同");
  check(final.signature===alternate.signature,"标准与替代验证使用的代码指纹不同");
  checkDisjoint(pilot,final,"最终验证与调参样本重合");
  for(const phase of [final,alternate]){
    check(phase.levels.length===allLevels.length && phase.levels.every((g,i)=>g.level===allLevels[i]),
      "最终标准与替代路线均须覆盖 1 至 20 档");
  }
  const cohort=new Set(final.levels[0].samples.map(sample=>sample[1]));
  for(const group of final.levels){
    check(group.orderedRuns===group.runs,"标准路线难度 "+group.level+" 含乱序验证");
    check(group.samples.length===cohort.size && group.samples.every(s=>cohort.has(s[1])),
      "标准路线难度 "+group.level+" 的验证种子与其他档位不同");
  }
  for(const group of alternate.levels){
    check(group.samples.every(s=>cohort.has(s[1])),
      "替代路线难度 "+group.level+" 的种子无法与同档标准路线配对");
  }
  check(!!initial===!!initialAlternate,"首轮标准和替代路线证据须同时提供");
  if(matched){
    check(initial,"同种子前后对照需要首轮拟合证据");
    check(matched.signature===initial.signature,"同种子前后对照的旧参数代码指纹与首轮不同");
    check(matched.levels.length===2&&matched.levels[0].level===14&&matched.levels[1].level===15,
      "同种子前后对照仅接受 14、15 两档");
    for(const g of matched.levels){
      const current=final.levels[g.level-1];
      check(g.runs===32&&g.samples.length===32&&g.orderedRuns===32&&g.samples.every(row=>row[2]===1),
        "同种子前后对照难度 "+g.level+" 需要 32 趟正序实测");
      check(g.runs===current.runs&&g.samples.length===current.samples.length&&g.samples.every(([sample,seed],i)=>
        sample===current.samples[i][0]&&seed===current.samples[i][1]),"旧参数对照与最终验证难度 "+g.level+" 的种子不匹配");
    }
  }
  if(initial){
    verifyFirstRound(pilot,initial,initialAlternate);
    for(const first of [initial,initialAlternate])for(const last of [final,alternate]){
      checkDisjoint(first,last,"用于二次调参的首轮种子与最终验证重合");
    }
    const original=fit(pilot),recalculated=refine(original,initial);
    check(model.refinement?.firstSha256===initial.sha256&&model.refinement.firstSignature===initial.signature&&
      model.refinement.firstT?.length===20&&original.t.every((v,i)=>model.refinement.firstT[i]===v),
      "二次拟合的首轮参数或数据签名不符");
    check(recalculated.t.every((v,i)=>v===model.t[i]),"二次拟合坐标无法由已记录的首轮资料复算");
  }else check(!model.refinement,"二次拟合模型缺少首轮证据");
}
function parse(args) {
  const [command,...params]=args, options={};
  check(["fit","refit","report"].includes(command),"需要 fit、refit 或 report 子命令");
  const required={fit:["pilot"],refit:["pilot","initial"],report:["baseline","pilot","final","alternate","out","js"]}[command];
  const allowed=command==="report"?[...required,"initial","initialalternate","matched"]:[...required,"out"];
  for(const param of params) {
    const m=/^--([a-z]+)=(.+)$/.exec(param);
    check(m && allowed.includes(m[1]) && !Object.hasOwn(options,m[1]),"未知或重复参数 "+param);
    options[m[1]]=m[2];
  }
  for(const key of required)check(options[key],"缺少 --"+key+"=文件");
  if(command==="report")check(!!options.initial===!!options.initialalternate,"--initial 和 --initialalternate 须同时提供");
  check(!options.matched||options.initial,"--matched 需要 --initial 和 --initialalternate");
  const inputs=["baseline","pilot","initial","initialalternate","matched","final","alternate"].filter(k=>options[k]).map(k=>path.resolve(options[k]));
  const outputs=["out","js"].filter(k=>options[k]).map(k=>path.resolve(options[k]));
  check(new Set(outputs).size===outputs.length && outputs.every(p=>!inputs.includes(p)),"输出不得覆盖输入或彼此重叠");
  return {command,options};
}
function formatReport({phases,...header}){
  const fields=Object.entries(header).map(([k,v])=>JSON.stringify(k)+":"+JSON.stringify(v));
  const sections=Object.entries(phases).map(([role,{levels,...metadata}])=>{
    const groups=levels.map(({samples,...statistics})=>
      JSON.stringify(statistics).slice(0,-1)+',"samples":[\n'+samples.map(row=>JSON.stringify(row)).join(",\n")+'\n]}');
    return JSON.stringify(role)+":"+JSON.stringify(metadata).slice(0,-1)+',"levels":[\n'+groups.join(",\n")+'\n]}';
  });
  return "{\n"+fields.join(",\n")+',\n"phases":{\n'+sections.join(",\n")+"\n}\n}\n";
}
function main(args) {
  const {command,options}=parse(args);
  const pilot=readPhase(options.pilot,"standard","pilot"),firstModel=fit(pilot);
  let model=firstModel,initial,initialAlternate;
  if(options.initial){
    initial=readPhase(options.initial,"standard","initial",firstModel.t);
    if(options.initialalternate)initialAlternate=readPhase(options.initialalternate,"alternative","initialAlternate",firstModel.t);
    verifyFirstRound(pilot,initial,initialAlternate);
    model=refine(firstModel,initial);
  }
  if(command!=="report") {
    const json=JSON.stringify(model,null,2)+"\n";
    if(options.out)fs.writeFileSync(options.out,json);
    process.stdout.write(json);
    return;
  }
  const baseline=readPhase(options.baseline,"standard","baseline");
  const final=readPhase(options.final,"standard","final");
  const alternate=readPhase(options.alternate,"alternative","alternate");
  const phases=initial?{baseline,pilot,initial,initialAlternate,final,alternate}:{baseline,pilot,final,alternate};
  if(options.matched)phases.matched=readPhase(options.matched,"standard","matched",firstModel.t);
  verifyReportEvidence(phases,model);
  const report={schema:1,curveVersion:3,
    endpoint:"预定十二张委托共 30 盘全部获胜。每盘最多重试两次，三败终止。乱序旅程的失败盘不表示正序可到达进度。",
    sampling:"种子是旅程的采样单位。相同种子在多个档位的结果配对。每档 Wilson 95% 区间仅针对该档，未将不同档位的样本量合并。",
    roles:{baseline:"改曲线前的对照",pilot:"用于首次拟合的均匀压力标准路线",
      ...(initial?{initial:"用于二次拟合的首轮标准路线",initialAlternate:"首轮替代路线配对复核"}:{}),
      final:"独立种子的标准路线验证",alternate:"与最终标准路线配对的替代路线检验",
      ...(options.matched?{matched:"用最终验证的同一组种子重跑首轮参数，比较 14、15 档细调前后的逐趟结果"}:{})},
    encoding:{sample:["样本号","旅程种子","是否正序(1/0)","是否通关(1/0)","按实际评估顺序排列的盘记录"],
      board:["路线盘号(从1开始)","尝试依次编码为 ±(主动投数+1)，正号胜、负号败"],
      attemptSeed:"Journey.pathSeed(旅程种子, 委托编号+'/'+从0开始的盘序+[重试时 '/retry/'+重试号])"},
    routes,model,phases};
  const ui={version:3,levels:final.levels.map(({level,wins,runs})=>({level,wins,runs}))};
  const script='"use strict";\n(globalThis.Station ||= {}).curveResults = '+JSON.stringify(ui)+';\n';
  fs.writeFileSync(options.out,formatReport(report));
  fs.writeFileSync(options.js,script);
  console.log("已生成 "+options.out+" 和 "+options.js);
}
if(require.main===module){
  try{main(process.argv.slice(2))}catch(error){console.error(error.message);process.exitCode=1}
}
module.exports={readPhase,fit,verifyFirstRound,verifyPublishedFit,verifyReportEvidence};
