(() => {
  "use strict";
  const S = globalThis.Station;
  const el = id => document.getElementById(id);
  const tiers = ["普", "技", "终"], labels = ["普攻", "战技", "终结技"];
  const roles = Object.keys(S.heroes);
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const settings = {master: 75, music: 40, sfx: 80, muted: false, reducedMotion: preference.matches};
  const sound = new S.BattleSound(settings);
  const arena = new S.Arena(el("arena"), {zoom: 1.22});
  const cinema = el("cinema"), dialog = el("pause-dialog");
  const feedback = el("feedback"), roster = el("roster"), skills = el("skills");
  // Snapshots of a real battle use a static close camera for the exhibition.
  el("arena").tabIndex = -1;
  el("arena").setAttribute("role", "img");
  el("arena").setAttribute("aria-label", "试招棋盘，可从技能栏选择动作。");
  el("arena").style.touchAction = "pan-y";
  let name, game, actor, ready = false, busy = false, generation = 0;
  const meters = new Map();
  const cinematic = {nodes: {cinema}, settings, sound, arena, find: id => game.index.get(id), openPause};
  const vitals = el("vitals");

  function make(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function art(folder, file) {
    return "完整游戏设计/美术/" + folder + "/" + file + ".png";
  }
  function addButton(host, action) {
    const button = make("button");
    button.type = "button";
    button.addEventListener("click", action);
    host.append(button);
    return button;
  }
  function image(url) {
    const img = make("img");
    img.alt = "";
    img.src = url;
    return img;
  }
  function stateText(unit) {
    return [unit.hp === 0 && "已击破", unit.shield && "护盾 " + unit.shield,
      unit.frozen && "冻结", unit.slow && "迟缓", unit.haste && "加速",
      unit.healTicks && "持续治疗"].filter(Boolean).join(" · ");
  }
  function updateMeter(unit) {
    const {value, state, progress} = meters.get(unit.id);
    value.textContent = unit.hp + "/" + unit.maxHp;
    state.textContent = stateText(unit);
    progress.value = unit.hp;
  }
  function buildMeters() {
    meters.clear();
    vitals.replaceChildren();
    for (const unit of game.units) {
      const row = make("div");
      row.className = "unit";
      row.dataset.side = unit.side;
      row.dataset.name = unit.name;
      const value = make("span"), state = make("small"), progress = make("progress");
      value.className = "value";
      progress.max = unit.maxHp;
      progress.setAttribute("aria-label", unit.name + "生命");
      row.append(make("strong", unit.name), "　", value, " ", state, progress);
      meters.set(unit.id, {value, state, progress});
      vitals.append(row);
      updateMeter(unit);
    }
  }
  function showBoard() {
    arena.setState({...game, side: 9}, {canAim: false});
  }
  function resetBoard() {
    const levels = S.levels;
    const single = name === "丹恒";
    const support = ["三月七", "艾丝妲", "娜塔莎"].includes(name);
    const enemies = single ? [[1.05,-.25]] : [[1.05,-.52], [2.27,.82], [-.58,-1.88]];
    const party = [{name}];
    if (support) party.push({name: "开拓者"});
    if (name === "娜塔莎") party.push({name: "三月七"});
    const data = {
      ...levels,
      modes: {...levels.modes, 精: {...levels.modes["精"], roles: ["精","近","远"],
        hp: [29,18,18], first: [10,11,12], interval: [7,8,8]}},
      layouts: {"精试招": {title: "试招场", pillars: [], enemies}},
      placements: {...levels.placements, hero: [single ? [-1.65,1.85] : [-1.55,1], [-2.45,-1.15], [-2.85,2.1]]}
    };
    game = new S.Engine({boardId: "精试招", data, roster: party, seed: 1, difficulty: 1});
    actor = game.active;
    if (name === "娜塔莎") {
      // Leave two wounded allies in range so single- and multi-target healing
      // have distinct, visible recipients in a continuous three-skill sequence.
      game.units.filter(u => u.kind === "die" && u !== actor).forEach((u, i) => {u.hp = 2+i;});
    }
    showBoard();
    buildMeters();
  }
  function controls() {
    for (const button of roster.children) button.disabled = busy;
    for (const button of skills.children) button.disabled = busy || !ready;
    el("sequence").disabled = busy || !ready;
    el("reset").disabled = busy;
    el("pause").disabled = !busy;
    el("full-motion").disabled = busy;
  }
  function buildSkills() {
    skills.replaceChildren();
    S.heroes[name].skills.forEach((skill, index) => {
      const button = addButton(skills, () => play([index]));
      button.dataset.tier = tiers[index];
      button.className = "skill";
      button.setAttribute("aria-label", "释放" + labels[index] + "：" + skill);
      const text = make("span"), arrow = make("b", "›");
      arrow.setAttribute("aria-hidden", "true");
      text.append(make("small", labels[index]), make("strong", skill));
      button.append(image(art("行迹/" + name, skill)), text, arrow);
    });
  }
  async function select(hero) {
    if (busy) return;
    const request = ++generation;
    name = hero;
    const profile = S.heroes[name];
    el("hero-name").textContent = name;
    el("model-credit").textContent = "模型编辑：" + (name === "艾丝妲" ? "流云景" : "神帝宇");
    el("path").textContent = profile.element + "　／　" + profile.path;
    el("hero-art").src = art("角色", name);
    for (const button of roster.children) button.setAttribute("aria-pressed", String(button.dataset.hero === name));
    ready = false;
    arena.castMotions = null;
    el("retry").hidden = true;
    buildSkills();
    resetBoard();
    controls();
    feedback.textContent = "正在准备" + name + "的动作…";
    try {
      const motions = await S.loadCastMotions([hero]);
      if (request !== generation) return;
      arena.castMotions = motions;
      ready = true;
      feedback.textContent = "选择技能试招，或依次播放三招。";
    } catch (error) {
      if (request !== generation) return;
      console.error("试招动作加载失败", hero, error);
      feedback.textContent = name + "的动作未能加载，请确认试玩文件夹已完整解压。";
      el("retry").hidden = false;
    }
    controls();
  }
  function openPause() {
    if (!busy || dialog.open) return;
    sound.setPaused(true);
    arena.setPaused(true);
    dialog.showModal();
    el("resume").focus({preventScroll: true});
  }
  function present(event, progress) {
    S.BattleScreen.prototype.cutin.call(cinematic, event, progress);
    if (event && progress === 0) cinema.querySelector("button")?.focus({preventScroll: true});
  }
  function prepareCast(index) {
    if (game.result || game.units.some(u => u.side === 1 && u.hp <= 0)) resetBoard();
    if (name === "娜塔莎" && index > 0 && !game.units.some(u => u.side === 0 && u.hp < u.maxHp)) resetBoard();
    if (name === "艾丝妲" && index === 2 && actor.haste) resetBoard();
    actor.energy = actor.maxEnergy;
    game.sp[actor.side] = Math.max(1, game.sp[actor.side]);
    const face = actor.faces.indexOf(tiers[index]) + 1;
    const h = Math.SQRT1_2;
    const orientations = [[0,0,0,1], [0,0,h,h], [-h,0,0,h], [h,0,0,h], [0,0,-h,h], [1,0,0,0]];
    actor.face = face;
    actor.q = orientations[face-1];
    showBoard();
    game.units.forEach(updateMeter);
    game.beginTrack();
    game.clock = .12;
    S.combat.castFace(game, actor, face);
    game.clock += .30;
    return game.endTrack();
  }
  async function cast(index) {
    const track = prepareCast(index);
    const activeButton = skills.children[index];
    activeButton.classList.add("playing");
    feedback.textContent = labels[index] + " · " + actor.skills[index];
    const results = [];
    function eventFeedback(event) {
      sound.castImpact(event);
      const unit = arena.snap.get(event.target);
      if (!unit || !["hit","heal","shield","status","miss"].includes(event.type)) return;
      if (event.type === "status") {
        const flag = {加速:"haste",冻结:"frozen",迟缓:"slow"}[event.name];
        if (flag) unit[flag] = true;
      }
      updateMeter(unit);
      if (event.type === "miss") results.push(event.text);
      else if (event.type === "status") results.push(unit.name + event.name);
      else results.push(unit.name + " " + ({hit:"−",heal:"+",shield:"盾 +"}[event.type]) + event.amount);
      feedback.textContent = results.join("　·　");
    }
    settings.reducedMotion = preference.matches && !el("full-motion").checked;
    try {
      await arena.play(track.frames, {events: track.events, finalState: game,
        onCastVoice: (hero,tier) => sound.castVoice(hero,tier),
        onMotionStart: (...args) => sound.windup(...args),
        dialoguePlaying: () => sound.dialoguePlaying(), waitForDialogueEnd: true,
        onCutin: present, onEvent: eventFeedback, reducedMotion: settings.reducedMotion});
    } finally {
      activeButton.classList.remove("playing");
      showBoard();
      game.units.forEach(updateMeter);
    }
  }
  async function play(list) {
    if (!ready || busy) return;
    busy = true;
    sound.enable();
    controls();
    try {
      await sound.prepare([name]);
      for (const index of list) await cast(index);
    } catch (error) {
      console.error("试招演出中断", error);
      ready = false;
      feedback.textContent = "演出中断，请重新加载动作。";
      el("retry").hidden = false;
    } finally {
      busy = false;
      controls();
    }
  }
  for (const hero of roles) {
    const b = addButton(roster, () => select(hero));
    b.dataset.hero = hero;
    b.append(image(art("头像", hero)), make("span", hero));
  }
  el("reset").addEventListener("click", () => {resetBoard();feedback.textContent = "战场已重置。";});
  el("retry").addEventListener("click", () => select(name));
  el("sequence").addEventListener("click", () => play([0,1,2]));
  el("pause").addEventListener("click", openPause);
  el("resume").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {sound.setPaused(false);arena.setPaused(false);});
  el("sound").addEventListener("click", () => {
    settings.muted = !settings.muted;
    el("sound").textContent = settings.muted ? "声音关" : "声音开";
    el("sound").setAttribute("aria-pressed", String(!settings.muted));
    sound.apply();
    if (!settings.muted) sound.enable();
  });
  function followPreference() {el("motion-option").hidden = !preference.matches;el("full-motion").checked = false;}
  preference.addEventListener("change", followPreference);
  document.addEventListener("visibilitychange", () => {if (document.hidden) openPause();});
  document.addEventListener("keydown", event => {
    if (dialog.open) return;
    if (event.key === "Escape" && busy) {event.preventDefault();openPause();}
    if (event.key === "Tab" && !cinema.hidden) {
      const buttons = [...cinema.querySelectorAll("button")];
      event.preventDefault();
      const i = buttons.indexOf(document.activeElement);
      buttons[(i + buttons.length + (event.shiftKey ? -1 : 1)) % buttons.length].focus();
    }
  });
  window.addEventListener("pagehide", event => {if (!event.persisted) sound.close();});
  followPreference();
  const deepLink = new URLSearchParams(location.search).get("hero");
  select(roles.includes(deepLink) ? deepLink : roles[0]);
})();
