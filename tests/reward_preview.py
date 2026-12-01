"""Check commission previews, settlement amounts and the standalone design atlas offline."""
import json

from playthrough import Browser, ROOT


CURRENCIES = ['jade', 'fragments', 'power']
NAMES = dict(jade='星琼', fragments='宇宙碎片', power='开拓力')


def amounts(wallet):
    return [wallet[key] for key in CURRENCIES]


def change_save(browser, edit):
    browser.js("""(async () => {
      const store = await new Station.Storage().open();
      try {
        await store.transaction(s => {
          const J = Station.Journey;
    """ + edit + """
          return s;
        });
      } finally { store.channel?.close(); }
    })()""")
    browser.cmd('Page.reload')


def check_card(browser, card, budget):
    sel = f'.mission:has([data-action="inspect-card"][data-value="{card}"])'
    numbers = browser.js(f"Array.from(document.querySelectorAll('{sel} .currency b'), el => Number(el.textContent))")
    assert numbers == amounts(budget['total']), (card, numbers, budget)
    focus = '、'.join(NAMES[key] for key in budget['focus']) + '优先'
    assert focus == browser.js(f"document.querySelector('{sel} .reward-caption b').textContent")
    browser.act('inspect-card', card)
    assert focus in browser.js("document.querySelector('.preview-rewards caption').textContent")
    query = "row => Array.from(row.querySelectorAll('td'), el => Number(el.textContent))"
    rows = browser.js(f"Array.from(document.querySelectorAll('.preview-rewards tbody tr'), {query})")
    assert rows == [amounts(r) for r in budget['boards']], card
    total = browser.js(f"Array.from(document.querySelectorAll('.preview-rewards tfoot tr'), {query})")
    assert total == [amounts(budget['total'])], card
    assert total[0] == [sum(column) for column in zip(*rows)], card
    for i, row in enumerate(rows):
        browser.act('detail-board', str(i))
        assert browser.js(f"({query})(document.querySelector('.preview-rewards tr.current'))") == row
    browser.act('close')


def settlement_values(browser):
    return browser.js("""Array.from(document.querySelectorAll('.reward-strip'),
      strip => Array.from(strip.querySelectorAll('.currency b'), el => Number(el.textContent)))""")


def run():
    b = Browser()
    try:
        b.wait("document.querySelector('[data-action=new]')")
        budgets = b.js("Object.fromEntries(Station.levels.cards.map(c => [c.id, Station.Journey.rewardPreview(c.id)]))")
        b.act('new')
        b.act('close')
        b.cmd('Emulation.setDeviceMetricsOverride', dict(width=360, height=820, deviceScaleFactor=1, mobile=True))
        for batch in range(1, 13):
            b.wait("document.querySelector('[data-action=inspect-card]')")
            cards = b.js("Array.from(document.querySelectorAll('[data-action=inspect-card]'), el => el.dataset.value)")
            assert set(cards) == {card for card in budgets if int(card[:2]) == batch}
            assert b.js('document.documentElement.scrollWidth <= innerWidth')
            for card in cards:
                check_card(b, card, budgets[card])
            chosen = cards[-1]
            for i, reward in enumerate(budgets[chosen]['boards']):
                op = f'J.accept(s,{json.dumps(chosen)});' if i == 0 else 'J.startNext(s);'
                change_save(b, op + "J.outcome(s, J.fightKey(s), {win:true, reason:'阵位已清', throws:1});")
                b.wait("document.querySelector('.reward-strip')")
                assert settlement_values(b)[0] == amounts(reward)
            receipt = b.disk()['receipts'][-1]
            assert receipt['rewards'] == budgets[chosen]['total']
            if len(receipt['outcomes']) > 1:
                assert settlement_values(b)[1] == amounts(receipt['rewards'])
            if batch == 1:
                # A pre-update receipt can have a different payout than today's preview.
                change_save(b, """const old={jade:160,fragments:120,power:20};
                    s.receipts[0].rewards=old;s.receipts[0].outcomes[0].reward=old;
                    s.last.reward=old;s.wallet=old;""")
                b.wait("document.querySelector('.reward-strip')")
                assert settlement_values(b)[0] == [160, 120, 20]
            if batch < 12:
                b.act('next-batch')
                if b.js("document.querySelector('#overlay').open"):
                    b.act('close')
        manual = (ROOT / '完整游戏设计' / '设计手册.html').as_uri() + '#atlas:12E'
        b.cmd('Page.navigate', dict(url=manual))
        b.wait("document.querySelector('#atlas-total')?.textContent")
        assert b.js("JSON.parse(document.querySelector('#rewarddata').textContent)") == budgets
        text = b.js("document.querySelector('#atlas-total').textContent")
        assert all(f'{amount} {NAMES[key]}' in text for key, amount in budgets['12E']['total'].items())
        b.click('#boardbuttons button:last-child')
        last = budgets['12E']['boards'][-1]
        assert b.js("document.querySelector('#board-reward').textContent") == '、'.join(f'{last[k]} {NAMES[k]}' for k in CURRENCIES)
        assert not b.errors, b.errors
        print('PASS 48 cards, per-board previews, all 30 payouts, historical receipt and standalone atlas.')
    finally:
        b.close()


if __name__ == '__main__':
    run()
