"""Check measured campaign rates, practice previews and retained curve labels offline."""
import json
from decimal import Decimal, ROUND_HALF_UP

from playthrough import Browser, ROOT


def select(b, field, level):
    return b.js(f"""(()=>{{
      const picker=document.querySelector('#choose-{field}');
      picker.value={level};picker.dispatchEvent(new Event('change',{{bubbles:true}}));
      return picker.parentElement.querySelector('output').textContent;
    }})()""")


def check_saved_curve(b, version):
    b.js(f"""(async()=>{{
      const store=await new Station.Storage().open();
      await store.transaction(()=>({{...Station.Journey.initial(10,'history',10),difficultyCurve:{version}}}));
      store.channel?.close();
    }})()""")
    b.cmd('Page.reload')
    b.wait("document.querySelector('[data-action=armory]') || document.querySelector('[data-action=resume]')")
    if b.js("!!document.querySelector('[data-action=armory]')"):
        b.act('title')
    label = f'历史曲线 v{version}'
    assert label in b.js("document.querySelector('.saved').textContent")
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
        report = b.js('Station.curveResults')
        raw = json.loads((ROOT/'完整游戏设计'/'体验'/'新版养成难度实测.json').read_text(encoding='utf8'))
        counted = [{key: row[key] for key in ('level','wins','runs')} for row in raw['phases']['final']['levels']]
        assert report['version'] == raw['curveVersion'] == version
        assert report['levels'] == counted
        assert [row['level'] for row in report['levels']] == list(range(1,21))
        scope = b.js("document.querySelector('.difficulty-picker small').textContent")
        assert '同趟敌方编制固定，重试沿用。' in scope and '每盘最多重试 2 次' in scope
        b.cmd('Emulation.setDeviceMetricsOverride',dict(width=390,height=844,deviceScaleFactor=1,mobile=True))
        for row in report['levels']:
            level,wins,runs=row['level'],row['wins'],row['runs']
            line=select(b,'newDifficulty',level)
            assert '敌方生命 ×' in line and '行动频率 ×' in line
            assert runs > 0 and 0 <= wins <= runs
            percent=Decimal.from_float(100*wins/runs).quantize(Decimal('0.1'), rounding=ROUND_HALF_UP)
            assert f'实测 {wins}/{runs} 趟通关（{percent}%）' in line
            target = 100-3*level if level <= 10 else 70-6*(level-10)
            assert f'设计目标 {target}%' in line, (level, line)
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
        assert '设计目标 70%' in select(b,'newDifficulty',10)
        assert '实测' in select(b,'newDifficulty',1)
        b.act('close')
        for old in [1,2]:
            check_saved_curve(b,old)
        assert not b.errors,b.errors
        print('PASS all 20 measured campaign previews, practice, restart and historical curve labels.')
    finally:
        b.close()


if __name__=='__main__':
    run()
