import {adj,atlasRules,afterRun,coord,eligible,linked,options,place,reachable,royalAtRisk} from './engine.js'
import {pathAnchor,direction,rewardEdges} from './connections.js'
import {restricted} from './rooms.js'
import {doorsNeed} from './rush.js'

// A spine only uses real Path cards. Existing converted roads are still
// walkable in the game, but cannot supply a new Path card.
export const natural=c=>!!c&&pathAnchor(c)
export function roadLine(b,omit=-1){
 if(!natural(b[76]))return []
 const protectedCells=rewardEdges(b)
 const best=Array(81).fill(Infinity),via=Array(81).fill(-1),todo=[76]
 const k=b.findIndex(c=>c?.id==='access')
 best[76]=0
 while(todo.length){
  const i=todo.shift()
  for(const j of adj[i]){
   if(j===omit||protectedCells.has(j)||b[j]&&!natural(b[j]))continue
   const price=best[i]+1+(b[j]?0:100+(j%9===4?0:3)+(j!==4&&adj[j].includes(k)?850:0))
   if(price>=best[j])continue
   via[j]=i;best[j]=price;todo.push(j)
  }
 }
 if(via[4]<0)return []
 const route=[]
 for(let j=4;j>=0;j=via[j])route.unshift(j)
 return route
}
const prior=b=>reachable(b.map(c=>['access','architect'].includes(c?.id)?null:c))
const good=(b,x,a)=>!royalAtRisk(x)&&!b.some((c,i)=>c&&x[i]?.id!==c.id)&&[...a].every(i=>reachableOnce(x).has(i))
const memo=new WeakMap()
function reachableOnce(b){
 if(!memo.has(b))memo.set(b,reachable(b))
 return memo.get(b)
}
export function reserveRoad(b){
 const path=roadLine(b)
 const tiles=new Set(path)
 for(let i=4;i<=76;i+=9)tiles.add(i)
 return [...tiles]
}
// Compare directions before using a four-way card that might be needed
// for the next bend. A layout is never allowed to reveal the key early.
export function layRoad(s,line,cards){
 const cap=atlasRules(s).cap
 let beam=[{b:s.board,moves:[],score:0}],best=beam[0]
 for(const [n,i] of line.entries()){
  if(s.board[i])continue
  const next=[]
  for(const cur of beam){
   const b=cur.b,a=reachable(b),near=options(b,a).get(i)
   if(!near||!prior(b).has(line[n-1]))continue
   const seen=new Set()
   for(const [index,c] of cards.entries()){
    if(c.id!=='path'||c.source||cur.moves.some(m=>m.index===index)||seen.has(c.mask))continue
    if(!(c.mask&direction(i,line[n-1]))||!eligible(b,i,c,near,a))continue
    seen.add(c.mask)
    const x=place(b,i,c,cap)
    if(!good(b,x,a))continue
    const open=prior(x)
    if(!open.has(i))continue
    if(x.some((v,j)=>v?.id==='access'&&reachableOnce(x).has(j))&&(!open.has(4)||doorsNeed(x)))continue
    const onward=n+1<line.length?direction(i,line[n+1]):1
    const score=cur.score+100+((c.mask&onward)?9:0)-(c.mask===15?1:0)
    next.push({b:x,moves:[...cur.moves,{index,i,extra:'用路徑鋪到女王門口'}],score})
   }
  }
  if(!next.length)break
  beam=next.sort((a,b)=>b.score-a.score).slice(0,12)
  best=beam[0]
 }
 return best
}
export function bestBackbone(s,cards){
 const route=roadLine(s.board)
 let best=layRoad(s,route,cards)
 const gap=route.find(i=>!s.board[i])
 if(gap!=null&&gap!==4&&gap%9!==4){
  const alt=roadLine(s.board,gap)
  if(alt.length&&alt.filter(i=>!s.board[i]).length<=route.filter(i=>!s.board[i]).length+1){
   const other=layRoad(s,alt,cards)
   if(other.moves.length>best.moves.length)best=other
  }
 }
 return best
}
export function missingRoad(b){
 const route=roadLine(b)
 return route.length?route.filter(i=>!b[i]).length:99
}
export function anchorTile(b){
 const r=roadLine(b)
 let last=76
 for(const i of r){if(!b[i])break;last=i}
 return last
}
export function capRoom(b,i){
 const a=reachable(b)
 return adj[i].find(j=>a.has(j)&&b[j]&&!b[j].locked&&!b[j].upgraded&&
  !['architect','path','generator',...restricted].includes(b[j].id)&&linked(b,j).length===1)
}
function ends(b,original){
 const active=reachable(b)
 return [...active].filter(i=>i!==76&&!original[i]?.locked&&!['architect',...restricted].includes(b[i].id)&&linked(b,i).length===1)
}
const drop=(b,i)=>{const x=b.slice();x[i]=null;return x}
// Stress test single and consecutive exposed ends. These are counterfactual
// layouts, not equal-probability draws from the game.
export function stress(b,original,test){
 let total=0,ok=0
 const weak=new Set(),checked=new Set()
 function probe(x,ids){
  const token=ids.slice().sort((a,b)=>a-b).join(',')
  if(checked.has(token))return
  checked.add(token);total++
  if(test(x))ok++
  else ids.forEach(i=>weak.add(i))
 }
 for(const i of ends(b,original)){
  const x=drop(b,i)
  probe(x,[i])
  for(const j of ends(x,original)){
   if(!adj[i].includes(j))continue
   probe(drop(x,j),[i,j])
  }
 }
 return {ok,total,weak:[...weak]}
}
export function forecastRoad(s,p,order){
 const b=p.board,route=roadLine(b),tip=anchorTile(b)
 const endpoint=route.length?tip:4
 const gaps=route.filter(i=>!b[i])
 const nonRoad=b.flatMap((c,i)=>c&&i%9===4&&!natural(c)?[coord(i)]:[])
 const architect=order?.kind==='architect'
 const report=afterRun(b,{...atlasRules(s),architectDefeated:architect})
 const y=report.board
 const checks=stress(y,b,x=>prior(x).has(endpoint)&&natural(x[endpoint]))
 const messages=[]
 if(nonRoad.length)messages.push(nonRoad.join('、')+' 已經有房間或舊路。'+(route.length?'主路改從旁邊繞。':'現在找不到全用路徑的走法。'))
 if(!route.length&&!nonRoad.length)messages.push('找不到能保住未接獎勵房的全道路路線，先核對亮格。')
 if(gaps.length)messages.push('還要鋪 '+gaps.map(coord).join(' → ')+'。這幾格先別放房間。')
 if(route.length&&!gaps.length)messages.push('E9 到 E1 全是路徑。')
 if(report.changes.some(i=>b[i]?.id!=='architect'))messages.push('離開後可能變掉的格子有 '+report.changes.filter(i=>b[i]?.id!=='architect').map(coord).join('、')+'。')
 if(endpoint!==76&&checks.total){
  messages.push('試了 '+checks.total+' 種岔路尾端塌掉的情況，'+checks.ok+' 種還能走到 '+coord(endpoint)+'。這是試算，不是機率。')
 }
 const lock=capRoom(b,endpoint)
 const medal=s.inventory.findIndex((v,n)=>v==='lock'&&!p.spend?.some(m=>m.n===n))
 let protect=null
 if(endpoint!==76&&lock!==undefined&&medal>=0&&checks.weak.includes(lock)&&!p.reroll&&p.moves.length){
  protect={i:lock,n:medal}
  messages.unshift('開廟前，若遊戲允許，建議用第 '+(medal+1)+' 枚瓦爾羅特聖徽保 '+coord(lock)+'，幫 '+coord(endpoint)+' 留住房間。')
 }else if(endpoint!==76&&checks.weak.includes(endpoint))messages.push(coord(endpoint)+' 在路尾，可能會塌。下趟先看這格還在不在。')
 return {route,gaps,protect,messages,checks}
}

export function repairCost(b){
 const route=roadLine(b)
 if(!route.length)return {count:99,bridge:null,gaps:[]}
 const gaps=route.filter(i=>!b[i])
 const key=b.findIndex(c=>c?.id==='access')
 const line=new Set(route)
 const guarded=rewardEdges(b)
 const candidates=key<0?[]:adj[key].filter(i=>!b[i]&&!guarded.has(i)&&!line.has(i)&&adj[i].some(j=>line.has(j)))
 const minDistance=key<0?0:Math.min(...route.map(j=>Math.abs(key%9-j%9)+Math.abs(Math.floor(key/9)-Math.floor(j/9))))
 return {count:gaps.length+Math.max(0,minDistance-1),gaps,bridge:candidates.find(i=>adj[i].some(j=>line.has(j)&&natural(b[j])))??candidates[0]??null}
}
