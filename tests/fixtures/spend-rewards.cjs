"use strict";

// A reproducible shopping policy for end-to-end campaigns and difficulty measurements.
module.exports = function spendRewards(state, partyLimit = 6) {
  const J = globalThis.Station.Journey;
  while (state.wallet.jade >= J.warpCost && (partyLimit === 6 || state.members.length < partyLimit)) {
    J.warp(state);
  }

  for (const [name, cone] of Object.entries(state.cones)) {
    if (cone.holder) continue;
    const free = state.members.find(m => !Object.values(state.cones).some(c => c.holder === m.name));
    if (free) J.equipCone(state, name, free.name);
  }

  const affordable = state.shop.offers.filter(name => J.goods[name].price <= state.wallet.fragments);
  affordable.sort((a, b) => (state.teamGoods[a] || 0) - (state.teamGoods[b] || 0));
  if (affordable.length) J.buy(state, affordable[0]);

  while (state.wallet.power >= J.relicCosts.gold) {
    for (const relic of J.farmRelics(state, "gold")) {
      const free = state.members.find(m => !state.relics.some(r => r.slot === relic.slot && r.holder === m.name));
      if (free) J.equipRelic(state, relic.id, free.name);
    }
  }
};
