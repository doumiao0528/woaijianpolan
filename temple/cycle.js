import {adj,afterRun,atlasRules,coord,eligible,options,paths,place,possibleDraws,reachable,tile} from './engine.js'
import {bossRoute,doorsNeed} from './rush.js'
import {architect} from './encounters.js'

const key=b=>b.findIndex(c=>c?.id==='access')
export function liveKey(b){
 const i=key(b)
 return i>=0&&reachable(b).has(i)
}
export const cyclePhase=(b,consoleMode)=>key(b)<0||(consoleMode&&!liveKey(b))?1:2
const clear=b=>reachable(b.map(c=>['access','architect'].includes(c?.id)?null:c))
const nextTo=(a,i)=>i>=0&&adj[i].some(j=>a.has(j))
const shapes=[...possibleDraws.filter(c=>c.id!=='path'),...paths.map(m=>tile('path',1,m))]
const safe=(b,x,a)=>{
 const next=reachable(x)
 return !b.some((c,i)=>c&&x[i]?.id!==c.id)&&[...a].every(i=>next.has(i))
}
// Count distinct playable shapes, not drop probabilities. Only test the next
// turn on the projected layout, never reuse the current hand or green cells.
export function keyBridges(b,s){
 const k=key(b),a=reachable(b),ways=[]
 if(k<0||a.has(k))return ways
 const frontier=options(b,a),cap=atlasRules(s).cap
 for(const i of adj[k]){
  const near=frontier.get(i)
  if(!near)continue
  const good=[],linked=[]
  for(const c of shapes){
   if(!eligible(b,i,c,near,a))continue
   const x=place(b,i,c,cap),open=clear(x)
   if(!nextTo(open,k)||!open.has(4)||!safe(b,x,a))continue
   linked.push(c)
   if(!doorsNeed(x))good.push(c)
  }
  if(!linked.length)continue
  const stored=good.some(c=>s.inventory.includes('add:'+c.id))
  const road=near.some(j=>b[j]?.id==='path'&&!b[j].converted)
  ways.push({i,stored,road,count:good.length,score:(good.length?1000:0)+(stored?100:0)+(road?35:0)+good.length*2+linked.length})
 }
 return ways.sort((x,y)=>y.score-x.score)
}
export function projected(b,s){
 return afterRun(b,{...atlasRules(s),architectDefeated:true}).board
}
// Atziri consumes the key. Never rely on that room, a reward vault or a
// locked door as the sole connection back to the next Architect.
function returnMap(b,s){
 const y=afterRun(b,atlasRules(s)).board.slice()
 const k=key(y)
 if(k>=0)y[k]=null
 return y
}
function returnRoute(b,s){
 const y=returnMap(b,s)
 const r=bossRoute(y)
 const open=clear(y)
 return {ready:nextTo(open,architect(y)),gaps:r.gaps,steps:r.steps,door:open.has(4)}
}
// Spend leftover ordinary cards only. A shorter future route is never worth
// breaking today's access, burning a medallion or reducing the buffer.
export function buildReturn(s,o,p,spares){
 if(p.reroll||!p.moves.length||key(p.board)<0||architect(p.board)<0||doorsNeed(p.board))return
 const cap=atlasRules(s).cap
 const used=new Set(p.moves.map(m=>m.index))
 for(let depth=0;depth<4;depth++){
  const b=p.board,k=key(b),a=reachable(b),open=clear(b)
  if(!open.has(4)||!nextTo(open,k))return
  const r=returnRoute(b,s)
  if(r.ready||!r.door||!r.gaps.length)return
  const buffers=spares(b).length
  let best
  for(const [i,near] of options(b,a)){
   if(!r.gaps.includes(i)||i%9===4||!near.some(j=>open.has(j)))continue
   for(const [index,c] of p.cards.entries()){
    if(used.has(index)||c.source||['generator','sacrifice'].includes(c.id)||!eligible(b,i,c,near,a))continue
    const x=place(b,i,c,cap)
    if(!safe(b,x,a)||!reachable(x).has(i)||doorsNeed(x)||spares(x).length<buffers)continue
    const now=clear(x)
    if(!now.has(4)||!nextTo(now,k))continue
    const future=returnRoute(x,s)
    if(!future.door||(!future.ready&&future.steps>=r.steps))continue
    const score=(future.ready?1000:0)-future.steps*20+(c.id==='path'?5:0)+spares(x).length
    if(!best||score>best.score)best={score,i,index,x}
   }
  }
  if(!best)return
  used.add(best.index)
  p.moves.push({index:best.index,i:best.i,extra:'預鋪下趟的路，這趟別打建築師',returnLeg:true})
  p.board=best.x
 }
}
export function cycleInfo(s,o,p,blocked,ready){
 if(!s.rush)return null
 const b=p.board,k=key(b)
 const phase=cyclePhase(b,o.console)
 const state=(ok,text,bridge=null)=>({phase,ok,text,bridge})
 if(o.console){
  if(liveKey(s.board)){
   const from=coord(k)
   return reachable(b).has(4)
    ?state(true,from+' 鑰匙房早就接好了，E1 也能走。這次選別的獎勵就好。')
    :state(false,from+' 鑰匙房接好了，但還走不到 E1。先看一下哪裡斷了。')
  }
  if(k<0)return state(false,'沒看到鑰匙房，可能要多跑一趟。')
  const y=projected(b,s),best=keyBridges(y,s)[0]
  if(!best)return state(false,'下趟可能還要鋪路，離開後記得貼新圖。')
  return state(!!best.count,'這趟先空著 '+coord(best.i)+'，下趟再接鑰匙。'+(best.count?(best.stored?'缺房卡時可以用加房聖徽。':'估計再放一格就通了。'):'還要多蓋幾間普通房。'),best.i)
 }
 if(blocked)return state(false,p.reroll?'先重骰剩牌，再確認這趟能否打王。':'先看這張牌在遊戲裡哪幾格有亮。')
 if(!ready||doorsNeed(b))return state(false,ready?'能清的房間不夠，先加幾間普通房。':'這趟路線還沒通，可能要多花 6 水晶。')
 if(phase===1){
  if(o.level<75)return state(false,'核對神廟等級，控制台可能沒有鑰匙房。')
  if(!clear(projected(b,s)).has(4))return state(false,'這趟打建築師。下趟再把去 E1 的路接好。')
  return state(true,'打建築師 → 選皇家通道室 → 先空一格，下趟再接。')
 }
 const r=returnRoute(b,s)
 const back=architect(b)<0?'':r.ready?'去建築師的路先留著。':p.moves.some(m=>m.returnLeg)?'旁邊的路是幫下趟先鋪的。':'下趟再鋪路去建築師。'
 return state(true,'這趟只打女王，跳過建築師。'+back)
}
