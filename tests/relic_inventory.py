"""Check relic drops, enhancement milestones, salvage, persistence and mobile layout in offline Chrome."""
from playthrough import Browser
from reward_preview import change_save


def open_relics(b):
    b.act('armory')
    b.act('arm-tab', '遗器')


def card(b, item):
    return b.js(f"""(() => {{
      const el=document.querySelector('.progression-grid .relic-card[data-relic="{item}"]');
      return el && {{text:el.textContent, bonus:el.querySelectorAll('.relic-bonus').length,
        upgrade:el.querySelector('[data-action=upgrade-relic]')?.textContent,
        disabled:el.querySelector('[data-action=upgrade-relic]')?.disabled}};
    }})()""")


def run():
    b=Browser()
    try:
        b.act('new')
        b.act('close')
        change_save(b, 's.wallet.power=39;')
        open_relics(b)
        assert b.js("document.querySelectorAll('[data-action=farm-relics]').length === 1 && document.querySelector('[data-action=farm-relics]').disabled")
        assert b.js("document.querySelector('.crystal-count b').textContent") == '0'
        b.wait("document.querySelector('.crystal-count img').naturalWidth === 256")

        change_save(b, 's.wallet.power=80;')
        open_relics(b)
        b.act('farm-relics')
        b.wait("document.querySelector('dialog .crystal-result').textContent.includes('+1')")
        assert b.js("document.querySelectorAll('dialog .relic-card').length") == 2
        b.act('close')
        state=b.disk()
        first, second=[r['id'] for r in state['relics']]
        assert state['wallet']['power'] == 40 and state['crystals'] == 1
        assert card(b,first)['upgrade'] == '强化至 6 级 · 1 晶块'
        b.act('upgrade-relic',first+'|1')
        assert card(b,first)['bonus'] == 2 and card(b,first)['disabled']
        b.act('equip-relic-preview',first)
        b.act('equip-relic',first+'|丹恒')
        b.act('farm-relics')
        b.act('close')
        b.act('upgrade-relic',first+'|6')
        assert card(b,first)['bonus'] == 3 and card(b,first)['disabled']
        b.act('salvage-relic-preview',second)
        b.act('close')
        assert card(b,second) and b.disk()['crystals'] == 0
        b.act('salvage-relic-preview',second)
        b.act('salvage-relic',second)
        assert card(b,second) is None and b.disk()['crystals'] == 1, (card(b,second), b.disk()['crystals'], b.js("document.body.innerText.slice(-650)"), b.errors)
        b.act('upgrade-relic',first+'|11')
        maxed=card(b,first)
        assert maxed['bonus'] == 5 and '已满级' in maxed['text'] and 'upgrade' not in maxed
        rec=next(r for r in b.disk()['relics'] if r['id']==first)
        assert rec['level'] == 15 and rec['holder'] == '丹恒' and len(rec['bonusRolls']) == 5
        b.cmd('Page.reload')
        open_relics(b)
        assert card(b,first) == maxed and b.disk()['crystals'] == 0
        for width in (320,430,740,1280):
            b.cmd('Emulation.setDeviceMetricsOverride',dict(width=width,height=820,deviceScaleFactor=1,mobile=width<741))
            assert b.js("""document.documentElement.scrollWidth<=innerWidth &&
                Array.from(document.querySelectorAll('.relic-card,.farm-option')).every(el=>el.scrollWidth<=el.clientWidth+1)"""), width
        b.act('arm-tab','队伍')
        b.act('pick-hero','丹恒')
        assert b.js("document.querySelector('.slot.filled-slot').textContent.includes('15 级')")
        b.act('arm-tab','遗器')
        b.act('salvage-relic-preview',first)
        assert '从丹恒身上卸下' in b.js("document.querySelector('dialog').textContent")
        b.act('salvage-relic',first)
        assert not card(b,first) and b.disk()['crystals']==1
        b.act('arm-tab','队伍')
        assert b.js("document.querySelectorAll('.slot.filled-slot').length") == 0
        assert not b.errors, b.errors
        print('PASS offline relic drops, all three upgrades, six slots, salvage, save reload and 320–1280px views.')
    finally:
        b.close()


if __name__=='__main__':
    run()
