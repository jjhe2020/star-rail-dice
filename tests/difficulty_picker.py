"""Exercise the displayed campaign targets in the offline entry and restart dialog."""
from playthrough import Browser


def select(b, field, level):
    return b.js(f"""(()=>{{
      const picker=document.querySelector('#choose-{field}');
      picker.value={level};picker.dispatchEvent(new Event('change',{{bubbles:true}}));
      return picker.parentElement.querySelector('output').textContent;
    }})()""")


def run():
    b=Browser()
    try:
        b.wait("document.querySelector('#choose-newDifficulty')")
        assert '同趟敌方编制固定，重试沿用。' in b.js("document.querySelector('.difficulty-picker small').textContent")
        b.cmd('Emulation.setDeviceMetricsOverride',dict(width=390,height=844,deviceScaleFactor=1,mobile=True))
        for level in range(1,21):
            line=select(b,'newDifficulty',level)
            assert '敌方生命 ×' in line and '行动频率 ×' in line
            if level<10:
                assert '%' not in line and '整程目标' not in line
            else:
                assert f'AI 整程目标 {70-6*(level-10)}%（标准路线）' in line
            assert b.js('document.documentElement.scrollWidth<=391')
        b.act('practice-menu')
        for level in [1,10,20]:
            line=select(b,'practiceDifficulty',level)
            assert '伤害 ×' in line and '%' not in line
        b.act('title');b.act('new');b.act('close');b.act('title')
        b.act('new-preview')
        assert 'AI 整程目标 70%（标准路线）' in select(b,'newDifficulty',10)
        assert '%' not in select(b,'newDifficulty',9)
        assert not b.errors,b.errors
        print('PASS all 20 campaign previews, practice and restart, 390px viewport.')
    finally:
        b.close()


if __name__=='__main__':
    run()
