"""Check the live fragment shop, all goods and persisted stacks in offline Chrome."""
import json

from playthrough import Browser
from reward_preview import change_save


def open_shop(b):
    b.act('armory')
    b.act('arm-tab', '碎片商店')


def check_generated_shelf(b):
    change_save(b, 's.wallet.fragments=10;')
    open_shop(b)
    b.act('refresh-shop')
    state = b.disk()
    assert state['wallet']['fragments'] == 0 and state['shop']['refreshCost'] == 20
    visible = b.js("Array.from(document.querySelectorAll('[data-action=buy]'),card=>card.dataset.value)")
    assert visible == state['shop']['offers'] and len(set(visible)) == 3
    assert b.js("document.querySelector('[data-action=refresh-shop]').disabled")


def check_all_shelves(b, goods):
    names = list(goods)
    for start in range(0, len(names), 3):
        shelf = (names + names[:2])[start:start + 3]
        wallet = min(goods[name]['price'] for name in shelf) - 1
        change_save(b, f's.shop.offers={json.dumps(shelf)}; s.wallet.fragments={wallet};')
        open_shop(b)
        b.wait("Array.from(document.querySelectorAll('.goods-art img')).every(img=>img.complete)")
        cards = b.js("""Array.from(document.querySelectorAll('.goods-card'),card=>{
          const button=card.querySelector('[data-action=buy]'), img=card.querySelector('img');
          return {name:card.querySelector('h3').textContent, desc:card.querySelector('p').textContent,
            price:button.textContent, disabled:button.disabled,
            art:img ? (img.naturalWidth>0 && decodeURIComponent(img.src).split('/').pop()) :
                !!card.querySelector('.goods-emblem')?.textContent};
        })""")
        assert [card['name'] for card in cards] == shelf
        for card in cards:
            name = card['name']
            item = goods[name]
            assert card['desc'] == item['desc'] and card['desc'], name
            assert card['price'] == f"购买 · {item['price']} 宇宙碎片" and card['disabled'], name
            art = name if name in ('博士之袍','人造陨石球','福灵胶','碎星芳饵') else item.get('art')
            expected_art = art+'.png' if art else True
            assert card['art'] == expected_art, (name, card['art'])


def check_purchase(b, goods, curio, blessings):
    shelf = [curio, *blessings[:2]]
    change_save(b, f"""s.shop.offers={json.dumps(shelf)}; s.wallet.fragments={goods[curio]['price']};
        s.shop.refreshCost=100;""")
    open_shop(b)
    b.act('buy', curio)
    state = b.disk()
    assert state['wallet']['fragments'] == 0 and state['teamGoods'] == {curio:1}
    assert state['shop']['refreshCost'] == 10 and curio not in state['shop']['offers']

    name = blessings[0]
    change_save(b, f"""s.teamGoods=Object.fromEntries(Object.entries(J.goods).map(([key,def])=>
        [key, def.kind==='curio' ? 1 : 2]));
        s.shop.offers={json.dumps(blessings[:3])}; s.wallet.fragments={goods[name]['price']};""")
    open_shop(b)
    b.act('buy', name)
    state = b.disk()
    assert state['wallet']['fragments'] == 0 and state['teamGoods'][name] == 3
    b.cmd('Page.reload')
    open_shop(b)
    assert b.disk()['shop'] == state['shop']
    owned = b.js("""Object.fromEntries(Array.from(document.querySelectorAll('.goods-grid:last-child .goods-card'),
        el=>[el.querySelector('h3').textContent,el.querySelector('small').textContent]))""")
    assert set(owned) == set(goods)
    for item, label in owned.items():
        if goods[item]['kind'] == 'blessing':
            assert label == f"祝福 · 全队 · 已生效 {state['teamGoods'][item]} 层", item
        else:
            assert label == '奇物 · 全队 · 已持有', item
    for width in (320, 430, 740, 1280):
        b.cmd('Emulation.setDeviceMetricsOverride', dict(width=width,height=820,deviceScaleFactor=1,mobile=width<741))
        assert b.js("""document.documentElement.scrollWidth <= innerWidth &&
            Array.from(document.querySelectorAll('.goods-card')).every(el=>el.scrollWidth <= el.clientWidth+1 &&
              (!el.querySelector('button') || el.querySelector('button').getBoundingClientRect().right <= el.getBoundingClientRect().right))"""), width


def run():
    b = Browser()
    try:
        b.act('new')
        b.act('close')
        goods = b.js('Station.Journey.goods')
        curios = [name for name, item in goods.items() if item['kind'] == 'curio']
        blessings = [name for name, item in goods.items() if item['kind'] == 'blessing']
        assert len(curios) >= 40 and len(blessings) >= 20
        check_generated_shelf(b)
        check_all_shelves(b, goods)
        check_purchase(b, goods, next(name for name in curios if not goods[name].get('art')), blessings)
        assert not b.errors, b.errors
        print(f'PASS offline shop: {len(curios)} curios, {len(blessings)} blessings, prices, purchases, reload and 320-1280px layouts.')
    finally:
        b.close()


if __name__ == '__main__':
    run()
