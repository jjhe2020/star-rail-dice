(() => {
  "use strict";
  const S = globalThis.Station;
  const byId = id => document.getElementById(id);
  const tiers = ["普", "技", "终"];
  const names = ["普攻", "战技", "终结技"];
  const template = S.heroes["丹恒"];
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const settings = {master: 75, music: 40, sfx: 80, muted: false, reducedMotion: reduced.matches};
  const sound = new S.BattleSound(settings);
  const arena = new S.Arena(byId("arena"), {zoom: 1.45});
  const canvas = byId("arena");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "丹恒与虚卒·践踏者的试招棋盘。使用技能按钮释放动作。");
  canvas.tabIndex = -1;
  canvas.style.touchAction = "pan-y";

  let game, actor, target;
  let loading = false, ready = false, busy = false;
  const skillButtons = [];
  const feedback = byId("feedback");
  const pauseDialog = byId("pause-dialog");
  const cinemaLayer = byId("cinema");
  // Use the game's actual cinematic so artwork, timing and skip match combat.
  const cinematic = {
    nodes: {cinema: cinemaLayer},
    settings, sound,
    arena, find: id => game.index.get(id), openPause,
  };

  function renderVitals(hp, slow) {
    byId("hp").textContent = hp + " / " + target.maxHp;
    byId("health").max = target.maxHp;
    byId("health").value = hp;
    byId("target-status").textContent = hp <= 0 ? "已击破" : slow ? "迟缓" : "";
  }
  function showBoard() {
    // Frame the two units closely. The original physics board stays full size.
    arena.setState({...game, side: 8.4}, {canAim: false});
  }
  function resetBoard() {
    const levels = S.levels;
    const data = {
      ...levels,
      layouts: {"精试招": {title: "试招场", pillars: [], enemies: [[1.05,-.25]]}},
      placements: {...levels.placements, hero: [[-1.65,1.85]]}
    };
    game = new S.Engine({boardId: "精试招", data, roster: [{name: "丹恒"}], seed: 1, difficulty: 1});
    actor = game.active;
    target = game.units.find(unit => unit.kind === "enemy");
    showBoard();
    renderVitals(target.hp, target.slow);
  }
  function updateControls() {
    const disabled = !ready || busy;
    skillButtons.forEach(button => { button.disabled = disabled; });
    byId("sequence").disabled = disabled;
    byId("pause").disabled = !busy;
    byId("reset").disabled = disabled;
    byId("full-motion").disabled = busy;
  }
  function openPause() {
    if (!busy || pauseDialog.open) return;
    arena.setPaused(true);
    sound.setPaused(true);
    pauseDialog.showModal();
    byId("resume").focus({preventScroll: true});
  }
  function present(event, progress) {
    S.BattleScreen.prototype.cutin.call(cinematic, event, progress);
    if (event && progress === 0) cinemaLayer.querySelector("button")?.focus({preventScroll: true});
  }
  function onEvent(event) {
    sound.castImpact(event);
    if (event.type === "hit" && event.target === target.id) {
      const visible = arena.snap.get(target.id);
      renderVitals(visible.hp, visible.slow);
      feedback.textContent = event.name + "命中，造成 " + event.amount + " 点伤害。";
    }
    if (event.type === "status" && event.name === "迟缓" && event.target === target.id) {
      renderVitals(arena.snap.get(target.id).hp, true);
      feedback.textContent += "目标已迟缓。";
    }
  }
  async function cast(index) {
    if (target.hp === 0) resetBoard();
    actor.energy = actor.maxEnergy;
    game.sp[actor.side] = Math.max(1, game.sp[actor.side]);
    const face = actor.faces.indexOf(tiers[index]) + 1;
    actor.face = face;
    // The stock Dan Heng die uses faces 1, 3 and 5 for these three actions.
    const h = Math.SQRT1_2;
    actor.q = [[0,0,0,1], [-h,0,0,h], [0,0,-h,h]][index];
    showBoard();
    skillButtons[index].classList.add("playing");
    feedback.textContent = names[index] + " · " + template.skills[index];
    game.beginTrack();
    game.clock = .12;
    S.combat.castFace(game, actor, face);
    game.clock += .30;
    const track = game.endTrack();
    settings.reducedMotion = reduced.matches && !byId("full-motion").checked;
    try {
      await arena.play(track.frames, {
        events: track.events, finalState: game, reducedMotion: settings.reducedMotion,
        onCastVoice: (hero,tier) => sound.castVoice(hero,tier),
        onMotionStart: (...args) => sound.windup(...args),
        dialoguePlaying: () => sound.dialoguePlaying(), waitForDialogueEnd: true, onCutin: present, onEvent
      });
    } finally {
      skillButtons[index].classList.remove("playing");
      showBoard();
      renderVitals(target.hp, target.slow);
    }
  }
  async function run(indices) {
    if (!ready || busy) return;
    sound.enable();
    busy = true;
    updateControls();
    try {
      await sound.prepare(["丹恒"]);
      for (const index of indices) await cast(index);
    } catch (error) {
      console.error("试招演出失败", error);
      ready = false;
      feedback.textContent = "演出中断，可重新加载动作后再试。";
      byId("retry").hidden = false;
    } finally {
      busy = false;
      updateControls();
    }
  }
  async function load() {
    if (loading || busy) return;
    loading = true;
    ready = false;
    updateControls();
    byId("retry").hidden = true;
    feedback.textContent = "正在准备丹恒的动作…";
    try {
      arena.castMotions = await S.loadCastMotions(["丹恒"]);
      ready = true;
      feedback.textContent = "点选技能试招，也可按普攻、战技、终结技依次播放。";
    } catch (error) {
      console.error("丹恒动作加载失败", error);
      byId("retry").hidden = false;
      feedback.textContent = "动作资源加载失败，请确认演示文件夹已完整解压。";
    } finally {
      loading = false;
      updateControls();
    }
  }
  template.skills.forEach((skill, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "skill";
    button.dataset.tier = tiers[i];
    button.setAttribute("aria-label", "释放" + names[i] + "：" + skill);
    const icon = document.createElement("img");
    icon.alt = "";
    icon.src = "完整游戏设计/美术/行迹/丹恒/" + skill + ".png";
    const text = document.createElement("span");
    const label = document.createElement("small"), title = document.createElement("strong");
    label.textContent = names[i];
    title.textContent = skill;
    text.append(label, title);
    const arrow = document.createElement("b");
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "›";
    button.append(icon, text, arrow);
    button.addEventListener("click", () => run([i]));
    skillButtons.push(button);
    byId("skills").append(button);
  });
  byId("sequence").addEventListener("click", () => run([0,1,2]));
  byId("reset").addEventListener("click", () => {
    resetBoard();
    feedback.textContent = "目标生命已恢复，可重新试招。";
  });
  byId("pause").addEventListener("click", openPause);
  byId("resume").addEventListener("click", () => pauseDialog.close());
  pauseDialog.addEventListener("close", () => {
    arena.setPaused(false);
    sound.setPaused(false);
  });
  byId("sound").addEventListener("click", event => {
    settings.muted = !settings.muted;
    event.currentTarget.textContent = settings.muted ? "声音关" : "声音开";
    event.currentTarget.setAttribute("aria-label", settings.muted ? "开启声音" : "静音");
    event.currentTarget.setAttribute("aria-pressed", String(!settings.muted));
    sound.apply();
    if (!settings.muted) sound.enable();
  });
  function motionPreference() {
    byId("motion-option").hidden = !reduced.matches;
    byId("full-motion").checked = false;
  }
  reduced.addEventListener("change", motionPreference);
  window.addEventListener("pagehide", event => { if (!event.persisted) sound.close(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) openPause(); });
  document.addEventListener("keydown", event => {
    if (pauseDialog.open) return;
    if (event.key === "Escape" && busy) {
      event.preventDefault();
      openPause();
    } else if (!cinemaLayer.hidden && event.key === "Tab") {
      const buttons = Array.from(cinemaLayer.querySelectorAll("button"));
      event.preventDefault();
      const index = buttons.indexOf(document.activeElement);
      buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
    }
  });
  byId("retry").addEventListener("click", load);
  motionPreference();
  resetBoard();
  load();
})();
