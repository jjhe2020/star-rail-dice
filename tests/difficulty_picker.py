"""Check current difficulty ranges, practice and historical save labels offline."""
from playthrough import Browser


def select(b, field, level):
    return b.js(f"""(()=>{{
      const picker=document.querySelector('#choose-{field}');
      picker.value={level};picker.dispatchEvent(new Event('change',{{bubbles:true}}));
      return picker.parentElement.querySelector('output').textContent;
    }})()""")


def check_saved_curve(b, version):
    b.js(f"""(async()=>{{
      const store=await new Station.Storage().open();
      await store.transaction(()=>{{const s=Station.Journey.initial(10,'history',10);s.difficultyCurve={version};delete s.offerVersion;return s}});
      store.channel?.close();
    }})()""")
    b.cmd('Page.reload')
    b.wait("document.querySelector('[data-action=armory]') || document.querySelector('[data-action=resume]')")
    if b.js("!!document.querySelector('[data-action=armory]')"):
        b.act('title')
    label = b.js(f'Station.Difficulty.curveLabel({version})')
    saved=b.js("document.querySelector('.saved').textContent")
    assert label in saved and '三币旧规则' in saved
    b.act('resume')
    assert label in b.js("document.querySelector('.pagehead').textContent")
    b.act('inspect-card', '01A')
    assert label in b.js("document.querySelector('#overlay').textContent")
    b.act('accept','01A')
    b.wait("document.querySelector('[data-b=breadcrumb]')")
    assert label in b.js("document.querySelector('[data-b=breadcrumb]').textContent")


def run():
    b=Browser()
    try:
        b.wait("document.querySelector('#choose-newDifficulty')")
        version = b.js('Station.Difficulty.currentVersion')
        scope=b.js("document.querySelector('.difficulty-picker small').textContent")
        assert '+4%' in scope and '重试沿用' in scope
        b.cmd('Emulation.setDeviceMetricsOverride',dict(width=390,height=844,deviceScaleFactor=1,mobile=True))
        for level in range(1,21):
            line=select(b,'newDifficulty',level)
            profile=b.js(f"Station.Difficulty.range({level},Station.Difficulty.currentVersion,true)")
            assert '敌方生命 ×' in line and '行动频率 ×' in line
            assert f"{profile['high']['health']:.2f}" in line and f"{profile['high']['attack']:.2f}" in line
            assert '实测' not in line and '通关' not in line and '标准路线' not in line
            assert b.js('document.documentElement.scrollWidth<=391')
        b.act('practice-menu')
        for level in [1,10,20]:
            line=select(b,'practiceDifficulty',level)
            assert '伤害 ×' in line and '%' not in line
        b.act('practice-start','清1')
        b.wait("document.querySelector('[data-b=breadcrumb]')")
        assert f'曲线 v{version}' in b.js("document.querySelector('[data-b=breadcrumb]').textContent")
        b.cmd('Page.reload')
        b.wait("document.querySelector('[data-action=new]')")
        b.act('new');b.act('close');b.act('title')
        b.act('new-preview')
        assert '敌方生命' in select(b,'newDifficulty',10)
        assert '实测' not in select(b,'newDifficulty',1)
        b.act('close')
        for old in [1,2,version]:
            check_saved_curve(b,old)
        assert not b.errors,b.errors
        print('PASS all 20 contract-inclusive difficulty ranges, practice, restart and historical curve labels.')
    finally:
        b.close()


if __name__=='__main__':
    run()
