(() => {
  "use strict";
  const S=globalThis.Station ||= {};
  const curio=(price,desc,effects)=>({kind:"curio",price,desc,...effects});
  const blessing=(price,desc,effects)=>({kind:"blessing",price,desc:"每层"+desc,...effects});
  // bonus combines additively with relics. scale preserves the original physics multipliers.
  // trait values are read at the corresponding combat event, including in planning forks.
  const goods={
    博士之袍:curio(100,"全队最后一个普攻面变为终结面。普攻、成功战技与受击各多回 10 能量。",{art:"博士之袍",face:"终",trait:{castEnergy:10,hitEnergy:10}}),
    人造陨石球:curio(95,"全队质量 ×1.38，边长 ×1.15，弹性 ×0.90。",{art:"人造陨石球",scale:{mass:1.38,size:1.15,bounce:.90}}),
    福灵胶:curio(85,"全队弹性 ×1.28，质量 ×0.84。",{art:"福灵胶",scale:{bounce:1.28,mass:.84}}),
    碎星芳饵:curio(160,"全队出手力道 ×1.22，边长 ×0.90。",{art:"碎星芳饵",scale:{power:1.22,size:.90}}),
    引星罗盘:curio(140,"全队出手力道 +12%，行动速度 +6%。",{bonus:{power:12,interval:6}}),
    叠影透镜:curio(50,"全队最后一个普攻面变为战技面，战技强度 +10%。",{face:"技",bonus:{strength:10}}),
    静止星图:curio(175,"全队对满生命目标造成的伤害 +24%。",{trait:{opening:24}}),
    裂隙测深仪:curio(205,"全队对半血及以下目标造成的伤害 +24%。",{trait:{execute:24}}),
    冰纹瞄具:curio(155,"全队对迟缓或冻结目标的伤害 +25%，攻击 +4%。",{trait:{impaired:25},bonus:{attack:4}}),
    短程相位尺:curio(185,"全队对距离不超过 3 的目标造成的伤害 +20%。",{trait:{close:20}}),
    深空窥镜:curio(200,"全队对距离超过 3 的目标造成的伤害 +20%。",{trait:{far:20}}),
    琥珀发条:curio(165,"每位队员开局获得 2 点护盾，持续至其首次正常行动结束。持盾时伤害 +12%。",{trait:{openingShield:2,guarded:12}}),
    晨星胸针:curio(235,"每位队员生命高于一半时，造成的伤害 +16%。",{trait:{healthy:16}}),
    逆行怀表:curio(195,"每位队员生命在一半及以下时，造成的伤害 +30%。",{trait:{comeback:30}}),
    裂纹面甲:curio(170,"每位队员生命在一半及以下时，防御 +28%。",{trait:{brace:28}}),
    恒温护符:curio(240,"每位队员生命高于一半时，防御 +18%。",{trait:{bulwark:18}}),
    猎星执照:curio(170,"全队对精英、增援和首领敌棋的伤害 +18%。",{trait:{elite:18}}),
    回收义肢:curio(160,"队员击倒敌人后为自己恢复 2 点生命。",{trait:{killHeal:2}}),
    余响唱片:curio(165,"队员击倒敌人后，为自己额外恢复 14 能量。",{trait:{killEnergy:14}}),
    反冲电容:curio(175,"队员受击存活时，额外恢复 8 能量。",{trait:{hitEnergy:8}}),
    空相蓄电瓶:curio(150,"未充满的终结面额外蓄能 20，全队开场能量 +10%。",{trait:{charge:20},bonus:{startEnergy:10}}),
    回旋星盘:curio(165,"全队释放终结技后额外返还 18 能量。",{trait:{refund:18}}),
    刻度熔炉:curio(165,"全队终结技效率 +14%，战技强度 +8%。",{bonus:{maxEnergy:14,strength:8}}),
    罐装黎明:curio(185,"全队开场能量 +45%，行动速度 +3%。",{bonus:{startEnergy:45,interval:3}}),
    星轨秒针:curio(265,"全队行动速度 +13%，质量 −8%。",{bonus:{interval:13,mass:-8}}),
    铆钉护鞘:curio(215,"全队防御 +12%，质量 +16%。",{bonus:{defense:12,mass:16}}),
    奥秘线轴:curio(120,"全队战技强度 +20%，边长 −6%。",{bonus:{strength:20,size:-6}}),
    磁流体骰核:curio(95,"全队质量 +20%，出手力道 +14%。",{bonus:{mass:20,power:14}}),
    真空折尺:curio(50,"全队边长 −16%，出手力道 +9%，攻击 +5%。",{bonus:{size:-16,power:9,attack:5}}),
    膨胀星核:curio(105,"全队边长 +18%，生命上限 +12%。",{bonus:{size:18,maxHp:12}}),
    回音橡皮:curio(85,"全队弹性 +20%，出手力道 +10%。",{bonus:{bounce:20,power:10}}),
    着陆缓冲靴:curio(160,"全队弹性 −15%，防御 +14%。",{bonus:{bounce:-15,defense:14}}),
    破晓齿轮:curio(220,"全队攻击 +10%，开场能量 +16%。",{bonus:{attack:10,startEnergy:16}}),
    岩盐晶灯:curio(210,"全队生命上限 +14%，受击存活时额外恢复 3 能量。",{bonus:{maxHp:14},trait:{hitEnergy:3}}),
    双相指针:curio(180,"全队攻击 +8%，战技强度 +10%。",{bonus:{attack:8,strength:10}}),
    界域路标:curio(110,"全队防御 +8%，距离超过 3 时伤害 +12%。",{bonus:{defense:8},trait:{far:12}}),
    辉光绷带:curio(140,"全队生命上限 +8%，击倒敌人后为自己恢复 1 点生命。",{bonus:{maxHp:8},trait:{killHeal:1}}),
    列车检票钳:curio(140,"全队普攻和成功战技额外恢复 5 能量，行动速度 +5%。",{trait:{castEnergy:5},bonus:{interval:5}}),
    袖珍筑城器:curio(125,"每位队员开局获得 4 点护盾，持续至其首次正常行动结束。",{trait:{openingShield:4}}),
    折返磁针:curio(115,"全队近距伤害（距离不超过 3）+12%，终结技额外返还 8 能量。",{trait:{close:12,refund:8}}),

    锋镝:blessing(215,"提高全队 8% 攻击。",{bonus:{attack:8}}),
    坚壁:blessing(90,"提高全队 8% 防御。",{bonus:{defense:8}}),
    回春:blessing(160,"提高全队 8% 生命上限。",{bonus:{maxHp:8}}),
    疾行:blessing(165,"提高全队 5% 行动速度。",{bonus:{interval:5}}),
    研武:blessing(115,"提高全队 12% 战技强度。",{bonus:{strength:12}}),
    流转:blessing(140,"提高全队 10% 终结技效率。",{bonus:{maxEnergy:10}}),
    启明:blessing(140,"提高全队 22% 开场能量。",{bonus:{startEnergy:22}}),
    推潮:blessing(50,"提高全队 14% 出手力道。",{bonus:{power:14}}),
    镇岳:blessing(110,"提高全队 13% 质量与 4% 防御。",{bonus:{mass:13,defense:4}}),
    跃迁:blessing(105,"提高全队 12% 弹性与 3% 行动速度。",{bonus:{bounce:12,interval:3}}),
    先声:blessing(150,"使全队对满生命目标的伤害 +15%。",{trait:{opening:15}}),
    追猎:blessing(155,"使全队对半血及以下目标的伤害 +15%。",{trait:{execute:15}}),
    短兵:blessing(130,"使全队对距离不超过 3 的目标伤害 +13%。",{trait:{close:13}}),
    长弓:blessing(215,"使全队对距离超过 3 的目标伤害 +13%。",{trait:{far:13}}),
    伏流:blessing(125,"使全队每次受击存活额外恢复 5 能量。",{trait:{hitEnergy:5}}),
    余韵:blessing(115,"使全队每次释放终结技后额外返还 10 能量。",{trait:{refund:10}}),
    再燃:blessing(125,"使全队每次击倒敌人额外恢复 7 能量并为自己恢复 1 点生命。",{trait:{killEnergy:7,killHeal:1}}),
    背水:blessing(155,"使每位队员在半血及以下时，伤害 +14%，防御 +8%。",{trait:{comeback:14,brace:8}}),
    护航:blessing(115,"为每位队员提供 2 点开场护盾，持续至其首次正常行动结束。",{trait:{openingShield:2}}),
    破阵:blessing(60,"使全队对精英、增援和首领敌棋的伤害 +12%。",{trait:{elite:12}})
  };
  // Catalogue quotes are calibrated together so the relative price of each item is preserved.
  S.fragmentPricePercent=100;
  S.fragmentPriceAdd=35;
  for(const good of Object.values(goods)){
    good.referencePrice=good.price;
    good.price=Math.round(good.referencePrice*S.fragmentPricePercent/100)+S.fragmentPriceAdd;
  }
  S.shopGoods=goods;
  if(typeof module!=="undefined")module.exports=goods;
})();
