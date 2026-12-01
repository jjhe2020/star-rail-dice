"""Exercise current and historic commission offers, payouts and the standalone atlas offline."""
import json

from playthrough import Browser, ROOT


CURRENCIES = ['jade', 'fragments', 'power']
NAMES = dict(jade='星琼', fragments='宇宙碎片', power='开拓力')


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


def paid(wallet):
    return {key:wallet[key] for key in CURRENCIES if wallet[key] > 0}


def currency_row(browser, selector):
    return browser.js(f"""Array.from(document.querySelectorAll({json.dumps(selector)}),el=>[
        el.dataset.currency,Number(el.querySelector('b').textContent),el.querySelector('small')?.textContent ?? null])""")


def expected_row(wallet, shares=None):
    return [[k,v,f'每盘 {shares[k]} 份' if shares else None] for k,v in paid(wallet).items()]


def check_card(browser, card, budget, stats):
    sel = f'.mission:has([data-action="inspect-card"][data-value="{card}"])'
    shares = budget['shares']
    assert currency_row(browser, sel+' .currency') == expected_row(budget['total'], shares), card
    if shares:
        focus = '单资源挑战' if len(budget['focus']) == 1 else '双资源委托'
        threat = '敌方生命与伤害 +4%' if len(budget['focus']) == 1 else '标准敌方强度'
        assert threat == browser.js(f"document.querySelector('{sel} .contract-threat').textContent")
    else:
        focus = '、'.join(NAMES[key] for key in budget['focus']) + '优先'
        assert not browser.js(f"!!document.querySelector('{sel} .contract-threat')")
    assert focus == browser.js(f"document.querySelector('{sel} .reward-caption b').textContent")
    browser.act('inspect-card', card)
    assert focus in browser.js("document.querySelector('.preview-rewards caption').textContent")
    line = browser.js("document.querySelector('.contract-level').textContent")
    assert all(label+' ×'+value in line for label,value in zip(['敌方生命','伤害','行动频率'], stats)), (card, line, stats)
    if shares:
        assert threat in line
    headers = browser.js("""Array.from(document.querySelectorAll('.preview-rewards th[data-currency]'),
        el=>[el.dataset.currency, el.querySelector('small')?.textContent ?? null])""")
    assert headers == [[k,f'每盘 {shares[k]} 份' if shares else None] for k in paid(budget['total'])]
    query = "row=>Array.from(row.querySelectorAll('td'),el=>Number(el.textContent))"
    rows = browser.js(f"Array.from(document.querySelectorAll('.preview-rewards tbody tr'),{query})")
    assert rows == [list(paid(r).values()) for r in budget['boards']], card
    total = browser.js(f"({query})(document.querySelector('.preview-rewards tfoot tr'))")
    assert total == list(paid(budget['total']).values()) == [sum(column) for column in zip(*rows)], card
    assert browser.js("document.querySelector('#overlay').scrollWidth<=document.querySelector('#overlay').clientWidth+1")
    for i, row in enumerate(rows):
        browser.act('detail-board', str(i))
        assert browser.js(f"({query})(document.querySelector('.preview-rewards tr.current'))") == row
    browser.act('close')


def check_campaign(b, old):
    change_save(b, "s=J.initial(148,'preview',10);" + ('delete s.offerVersion;' if old else ''))
    result = {}
    for batch in range(1,13):
        b.wait("document.querySelector('[data-action=inspect-card]')")
        state = json.dumps(b.disk(), ensure_ascii=False)
        quotes = b.js(f"""(()=>{{const J=Station.Journey,s={state};
            return J.offers(s).map(c=>{{const profile=J.cardChallenge(s,c.id);
            return [c.id,J.rewardPreview(c.id,s),['health','attack','tempo'].map(k=>profile[k].toFixed(2))]}})}})()""")
        cards = b.js("Array.from(document.querySelectorAll('[data-action=inspect-card]'),el=>el.dataset.value)")
        assert cards == [card for card,_,_ in quotes], (batch, cards)
        if old:
            assert len(cards) == [3,4,5][(batch-1)//4]
            assert all(quote['shares'] is None for _,quote,_ in quotes)
        else:
            groups = [sorted(paid(quote['shares']).values()) for _,quote,_ in quotes]
            assert sorted(groups) == [[2,2],[2,2],[5]], (batch, groups)
            assert len(set(tuple(q['focus']) for _,q,_ in quotes)) == 3
        assert b.js('document.documentElement.scrollWidth<=innerWidth'), batch
        for card, budget, stats in quotes:
            result[card] = budget
            check_card(b,card,budget,stats)
        chosen = cards[-1]
        budget = result[chosen]
        for i,reward in enumerate(budget['boards']):
            op = f'J.accept(s,{json.dumps(chosen)});' if i == 0 else 'J.startNext(s);'
            change_save(b,op + "J.outcome(s,J.fightKey(s),{win:true,reason:'阵位已清',throws:1});")
            b.wait("document.querySelector('.reward-strip')")
            assert currency_row(b,'.reward-strip:first-of-type .currency') == expected_row(reward,budget['shares']), (batch,i)
        receipt = b.disk()['receipts'][-1]
        assert receipt['rewards'] == budget['total']
        if len(receipt['outcomes']) > 1:
            assert currency_row(b,'.reward-strip + .reward-strip .currency') == expected_row(receipt['rewards'])
        if old and batch == 1:
            change_save(b,"""const old={jade:160,fragments:120,power:20};
                s.receipts[0].rewards=old;s.receipts[0].outcomes[0].reward=old;
                s.last.reward=old;s.wallet=old;""")
            b.wait("document.querySelector('.reward-strip')")
            assert currency_row(b,'.reward-strip .currency') == expected_row(dict(jade=160,fragments=120,power=20))
        if batch < 12:
            b.act('next-batch')
            if b.js("document.querySelector('#overlay').open"):
                b.act('close')
    archived = b.js("document.querySelectorAll('.records details').length")
    assert archived == 12
    return result


def check_manual(b, current, all_cards):
    available = next(card for card in reversed(current) if card.startswith('12'))
    absent = next(card for card in all_cards if card not in current)
    address = (ROOT / '完整游戏设计' / '设计手册.html').as_uri() + '#atlas:'
    b.cmd('Page.navigate',dict(url=address+available))
    b.wait("document.querySelector('#atlas-total')?.textContent")
    assert b.js("JSON.parse(document.querySelector('#rewarddata').textContent)") == current
    text = b.js("document.querySelector('#atlas-total').textContent")
    assert '种子 148' in text
    assert all(f'{amount} {NAMES[key]}' in text for key,amount in paid(current[available]['total']).items())
    b.click('#boardbuttons button:last-child')
    last = paid(current[available]['boards'][-1])
    assert b.js("document.querySelector('#board-reward').textContent") == '、'.join(f'{v} {NAMES[k]}' for k,v in last.items())
    b.cmd('Page.navigate',dict(url=address+absent))
    b.wait("document.querySelector('#atlas-total').textContent.includes('未抽中')")
    assert '没有报价' in b.js("document.querySelector('#board-reward').textContent")


def run():
    b=Browser()
    try:
        b.wait("document.querySelector('[data-action=new]')")
        b.act('new')
        b.act('close')
        b.cmd('Emulation.setDeviceMetricsOverride',dict(width=360,height=820,deviceScaleFactor=1,mobile=True))
        current = check_campaign(b,False)
        historical = check_campaign(b,True)
        assert len(current)==36 and len(historical)==48
        check_manual(b,current,historical)
        assert not b.errors, b.errors
        print('PASS all 36 seeded offers, 48 historic cards, 60 board payouts, 2 ledgers, 360px and the offline atlas.')
    finally:
        b.close()


if __name__=='__main__':
    run()
