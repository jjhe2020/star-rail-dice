"""Exercise cancellation and reuse of a real auto-battle plan in offline Chrome."""
from playthrough import Browser


def run():
    b=Browser()
    try:
        b.wait("document.querySelector('[data-action=practice-menu]')")
        b.act('practice-menu')
        b.act('practice-start','舱1')
        b.wait("document.querySelector('[data-b=hint]')")
        # Observe normal planner calls. Stop auto as soon as a hypothetical throw has run.
        b.js("""window.probe={plans:0,commits:0,aborted:false};
          const engineShot=Station.Engine.prototype.shot, steps=Station.Tactician.planSteps;
          Station.Engine.prototype.shot=function(shot){
            if(!this.planning){probe.commits++;probe.committed=JSON.stringify(shot)}
            return engineShot.call(this,shot)
          };
          Station.Tactician.planSteps=function*(...args){
            const s=steps(...args);probe.plans++;
            for(let n=s.next();;n=s.next()){
              if(n.done){probe.proposed=JSON.stringify(n.value);return n.value}
              if(!probe.aborted){
                probe.aborted=true;
                setTimeout(()=>document.querySelector('[data-b=auto]').click(),0);
              }
              yield;
            }
          };""")
        b.click('[data-b=auto]')
        b.wait("probe.aborted && document.querySelector('[data-b=auto]').getAttribute('aria-pressed')==='false'")
        b.js("new Promise(r=>setTimeout(r,180))")
        assert b.js("probe.commits")==0
        b.click('[data-b=hint]')
        b.wait("document.querySelector('[data-b=inputline]').textContent.includes('建议落点已标')")
        count=b.js("probe.plans")
        b.click('[data-b=assist]')
        b.wait("probe.commits===1")
        assert b.js("probe.plans")==count
        assert b.js("probe.proposed===probe.committed")
        assert not b.errors,b.errors
        print('PASS stopping during search committed zero throws; preview and assist shared one decision and identical shot.')
    finally:
        b.close()


if __name__=='__main__':
    run()
