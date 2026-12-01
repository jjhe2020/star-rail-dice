(function (Station) {
  'use strict';
  const root=new URL('cast/',document.currentScript.src);
  const scripts=new Map(), loading=new Map();
  const slugs={'三月七':'march','黑塔':'herta','艾丝妲':'asta','娜塔莎':'natasha','开拓者':'stelle'};

  function script(path) {
    if(!scripts.has(path)){
      const pending=new Promise((resolve,reject)=>{
        const tag=document.createElement('script');
        tag.src=new URL(path,root).href;
        tag.onload=resolve;
        tag.onerror=()=>{tag.remove();reject(new Error('无法读取 '+path))};
        document.head.append(tag);
      }).catch(error=>{scripts.delete(path);throw error});
      scripts.set(path,pending);
    }
    return scripts.get(path);
  }
  async function character(name) {
    if(name==='丹恒'){
      await Promise.all(['weapon-tracks','skill-wind','ultimate-wind','motions'].map(
        file=>script('danheng/'+file+'.js')));
      return (await Station.loadDanHengMotions())[name];
    }
    const slug=slugs[name];
    if(!slug)throw new Error('没有该角色的动作素材');
    await Promise.all(['tracks','effects','motions'].map(file=>script('roster/'+file+'.js')));
    return Station.loadHeroMotionAtlas(name,slug,new URL('roster/frames/',root));
  }
  Station.loadCastMotions=async function(names) {
    const entries=await Promise.all([...new Set(names)].map(async name=>{
      // A battle keeps its decoded sprites until the board closes. Concurrent
      // requests share work, while leaving the gallery releases the old sheets.
      if(!loading.has(name))loading.set(name,character(name).finally(()=>loading.delete(name)));
      return [name,await loading.get(name)];
    }));
    return Object.fromEntries(entries);
  };
})(globalThis.Station);
