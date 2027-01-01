import {reserveRoad,bestBackbone,roadLine,missingRoad,anchorTile,capRoom,forecastRoad,stress,repairCost} from './road-safety.js'
import {liveKey,cycleInfo,buildReturn,keyBridges,projected} from './cycle.js'
import {shape,constrain,pathHint} from './field.js'
import {drops,advice} from "./advice.js"
import {applyUpgrade,growthTiles,blocksGrowth,turnCards,adj,reachable,linked,coord,atlasRules,place,eligible,options,royalAtRisk,disconnected,displayedTotals,afterRun,tile,exposedRewards,chainFor} from './engine.js'
import {restricted,rooms,offered} from './rooms.js'
import {bossRoute,doorsNeed} from './rush.js'
import {planTurn} from './state.js'
import {architect} from './encounters.js'
import {reservedSlot} from './snake.js'
import {zh,label,medalName,cardLabel} from './zh.js'
import {offerName} from './zh.js'

export const spine=[76,67,58,49,40,31,22,13,4]
const idx=(b,id)=>b.findIndex(x=>x?.id===id)
const key=b=>idx(b,'access')
const ordinary=c=>c&&offered.includes(c.id)&&!['path','generator','sacrifice'].includes(c.id)
const connected=(b,i)=>reachable(b).has(i)
export function spares(b){
 const active=reachable(b)
 return [...active].filter(i=>i%9!==4&&ordinary(b[i])&&b[i].t===1&&!b[i].locked&&!b[i].upgraded&&linked(b,i).length===1)
}
const warn=(msg)=>{throw new Error(msg)}
function validate(s,o){
 const b=s.board
 if (!b||b.length!==81||b[76]?.id!=='path'||!(b[76].mask&4)||b[76].converted) warn('先看入口 E9。路徑要有朝左下 ↙ 的出口。')
 for(const id of ['access','architect','sacrifice']) if(b.filter(x=>x?.id===id).length>1)warn(zh[id]+' 重複，請修正棋盤。')
 if(disconnected(b).length)warn('從入口走不到這些房間，請檢查路有沒有接反。看這幾格 '+disconnected(b).map(coord).join('、'))
 if(architect(b)<0&&key(b)<0)warn('找不到建築師或皇家通道室。請點棋盤補上遊戲裡的位置。')
 if(!s.rush&&!s.atlasReady)warn('天賦還沒點滿 36 點，先選「中線速刷」。點滿了就勾選左邊的天賦欄。')
 if(!s.rush&&key(b)>=0)warn('還有鑰匙房。先切到「中線速刷」打女王，再回來養房。')
 if(!s.rush&&o.console)warn('養房時先別打王。要選獎勵請切回「中線速刷」。')
 if(b.some(x=>x?.t>atlasRules(s).cap))warn('有超過目前天賦上限的房間。請核對階級或確認是否已點超凡進展。')
 if(s.hand.some(c=>!offered.includes(c.id)))warn('先在遊戲用完特殊卡，再貼一張新截圖。')
 if(s.hand.length>12||s.inventory.length>6)warn('手牌或聖徽超出上限，請重新核對。')
}
function beforeDoor(b){return reachable(b.map(c=>['architect','access'].includes(c?.id)?null:c))}
function fight(b){
 const a=beforeDoor(b),k=key(b),boss=architect(b)
 const side=i=>i>=0&&adj[i].some(j=>a.has(j))
 return k>=0?side(k)&&a.has(4):side(boss)
}
// Only give a kill order for a complete, reachable path. A pre-built
// connection to the next run's boss is not a second kill order.
export function runOrder(b,rush=true){
 const k=key(b),boss=architect(b)
 if(!rush)return {kind:'skip',title:'這趟養房，不打王',steps:'沿路清怪、領獎，再離開神廟。'}
 if(!fight(b))return {kind:'skip',title:'這趟先鋪路，不打王',steps:k<0?'還走不到建築師。':'鑰匙房和女王門還沒全接好。'}
 if(doorsNeed(b))return {kind:'wait',title:'先別打王',steps:'先看遊戲的門上提示，預估還缺 '+doorsNeed(b)+' 間可清的房間。'}
 if(k<0)return {kind:'architect',title:'這趟打建築師 '+coord(boss),steps:'沿路清怪 → 打建築師 → 打開獎勵台，選中一張卡再截圖。'}
 const skip=boss>=0&&connected(b,boss)?'。'+coord(boss)+' 的路留給下趟，這趟不用進去。':'。'
 return {kind:'queen',title:'只打女王，跳過建築師',steps:'先清沿路房間 → 到 '+coord(k)+' 鑰匙房啟動儀式 → 等儀式完成 → 去 E1 打女王'+skip}
}
// Only advise closing a real, verified run. A preview, missing hand or
// incomplete queen route alone cannot establish that both bosses are unreachable.
export function activeOrder({s,o,uncertain,sample}){
 if(o.stage!=='run'||o.console)return null
 const hold=steps=>({kind:'wait',title:'先別關廟',steps})
 if(uncertain.length||o.review)return hold(uncertain.length?'請核對 '+uncertain.map(coord).join('、')+'，再看這趟能不能打王。':o.review)
 if(s.hand.length)return hold('還有手牌，請確認遊戲已進場，再貼一次神廟截圖。')
 const b=s.board
 try{validate(s,o)}catch(e){return hold(e.message)}
 const order=runOrder(b,s.rush)
 if(!s.rush||order.kind!=='skip'||sample)return order
 const a=reachable(b),k=key(b),boss=architect(b)
 if(a.has(k))return hold(coord(k)+' 鑰匙房已接通，關廟可能會消失。請先看女王入口 E1 能不能走。')
 if(a.has(boss))return hold(coord(boss)+' 建築師已接通。你已有鑰匙房，請先核對女王路線和建築師的門。')
 if(boss<0)return hold('找不到建築師。請先核對他的位置。')
 const loot=exposedRewards(b,a)
 if(loot.length)return {kind:'skip',title:'先看獎勵房',steps:loot.map(coord).join('、')+' 已經接通，關廟可能會消失。想要獎勵就先去拿。'}
 const reason='建築師 '+coord(boss)+' 沒接通。'+(k<0?'還沒有鑰匙房。':'鑰匙房 '+coord(k)+' 沒接通。')+(a.has(4)?'':'女王入口 E1 也沒接通。')
 return {kind:'skip',canExit:true,title:'這趟可以直接關廟',steps:reason}
}
function possible(b,i,card){
 const active=reachable(b),near=options(b,active).get(i)
 return !!near&&eligible(b,i,card,near,active)
}
function sideScore(b,i){
 const c=i%9, r=Math.floor(i/9)
 return (Math.abs(c-4)===1?8:0)+Math.abs(r-4)-adj[i].filter(j=>b[j]).length*2
}
// Extend the centre before committing a reward; only make a new leaf when it cannot expose the key.
function pad(b,moves,cards,cap,limit,target,road=false){
 let spare=spares(b)
 const used=new Set(moves.map(m=>m.index))
 const tip=road?anchorTile(b):76
 // Do not count an architect or a disappearing reward as a guard for the road tip.
 const exposed=()=>tip!==76&&linked(b,tip).filter(i=>b[i].id!=='architect'&&!restricted.includes(b[i].id)).length===1&&capRoom(b,tip)==null
 while(spare.length<limit||exposed()){
  let best
  const active=reachable(b)
  const capEnd=exposed()
  for(const [i,near] of options(b,active)){
   if(spare.length>=limit&&!near.includes(tip))continue
   if(i%9===4||!near.some(j=>b[j].id==='path')||adj[i].some(j=>['access','architect'].includes(b[j]?.id)))continue
   for(const [index,c] of cards.entries()){
    if(c.source||used.has(index)||!ordinary(c)||!eligible(b,i,c,near,active))continue
    const trial=place(b,i,c,cap)
    if(royalAtRisk(trial)||!spares(trial).includes(i)||spares(trial).length<=spare.length)continue
    if(b.some((x,j)=>x&&trial[j]?.id!==x.id))continue
    const score=(capEnd&&near.includes(tip)?1000:0)+sideScore(b,i)+(i<18?7:0)+(drops(trial[i]).includes(target)?0.5:0)
    if(!best||score>best.score)best={i,index,score,trial}
   }
  }
  if(!best)break
  b=best.trial
  moves.push({i:best.i,index:best.index,extra:tip!==76&&adj[tip].includes(best.i)?'蓋在路旁，幫忙保住 '+coord(tip):'在岔路多蓋一間，幫忙保路'})
  used.add(best.index)
  spare=spares(b)
 }
 return b
}
// Bilibili variant: never substitute a normal room for a centre path. Beam over the branches.
function straight(s,o){
 const cap=atlasRules(s).cap,cards=turnCards(s.hand,s.inventory)
 let b=s.board, moves=[]
 const k=key(b), goal=k<0?architect(b):k
 const backbone=bestBackbone(s,cards)
 b=backbone.b
 moves=backbone.moves
 const dist=(x,y)=>Math.abs(x%9-y%9)+Math.abs(Math.floor(x/9)-Math.floor(y/9))
 const metric=(bd,ms)=>{
  const a=beforeDoor(bd)
  const min=Math.min(...[...a].map(i=>dist(i,goal)))
  return (fight(bd)?600:0)-min*60-Math.max(0,doorsNeed(bd))*22+Math.min(o.buffer,spares(bd).length)*2-ms.length*6-ms.filter(m=>cards[m.index].source).length*12
 }
 const anchor={b,moves,score:metric(b,moves)}
 let beam=[anchor],best=royalAtRisk(b)?null:anchor
 for(let d=0;d<Math.min(6,cards.length-moves.length)&&beam.length&&!fight(beam[0].b);d++){
  const candidates=[],memo=new Set()
  for(const cur of beam){
   const active=reachable(cur.b),used=new Set(cur.moves.map(m=>m.index))
   const nearGoal=Math.min(...[...active].map(i=>dist(i,goal)))
   for(const [i,near] of options(cur.b,active)){
    if(i%9===4||dist(i,goal)>nearGoal+1||!near.some(j=>!['architect','access'].includes(cur.b[j].id)))continue
    for(const [index,c] of cards.entries()){
     if(used.has(index)||!eligible(cur.b,i,c,near,active))continue
     if(c.id!=='path'&&dist(i,goal)>1&&!near.some(j=>dist(j,goal)<=3))continue
     const test=place(cur.b,i,c,cap)
     if(royalAtRisk(test)||cur.b.some((x,j)=>x&&test[j]?.id!==x.id))continue
     const ms=[...cur.moves,{index,i,extra:k>=0?'接到鑰匙房':'接到建築師'}]
     const id=ms.map(m=>m.i+':'+cards[m.index].id+'/'+cards[m.index].mask).sort().join()
     if(memo.has(id))continue
     memo.add(id)
     const score=metric(test,ms), next={b:test,moves:ms,score}
     if(!best||score>best.score)best=next
     candidates.push(next)
    }
   }
  }
  beam=candidates.sort((a,b)=>b.score-a.score).slice(0,9)
 }
 if(!best)warn('鋪直線會提早接到鑰匙，卻還走不到女王。先別放，改試「最短路」。')
 b=best.b
 return {board:b,moves:best.moves,cards,spend:best.moves.filter(m=>cards[m.index].source).map(m=>({n:cards[m.index].source-1,i:m.i}))}
}
// 沒接通的獎勵房不會塌，可以拿來佔位置。建築師換地方時要有空位，遠處被佔住，就比較會刷在路旁邊（KBON 的卡位法）。
// 他說九宮格內不能有別的房間；實際截圖看過斜角相鄰的例子，所以斜角只算三成
const around=[...Array(81)].map((_,i)=>{const r=Math.floor(i/9),c=i%9,o=[];for(let y=-1;y<2;y++)for(let x=-1;x<2;x++)if((x||y)&&r+y>=0&&r+y<9&&c+x>=0&&c+x<9)o.push([(r+y)*9+c+x,!!(x&&y)]);return o})
export function bossDistance(b){
 const live=reachable(b);let sum=0,all=0
 for(let i=0;i<81;i++){
  if(b[i]||i===4||around[i].some(([j,diag])=>!diag&&b[j]))continue
  const w=around[i].some(([j,diag])=>diag&&b[j])?.3:1,seen=new Map([[i,0]]);let d=9
  for(const [k,n] of seen){if(adj[k].some(j=>live.has(j))){d=n;break}for(const j of adj[k])if(!seen.has(j)&&!b[j])seen.set(j,n+1)}
  sum+=w*d;all+=w
 }
 return all?sum/all:0
}
function rewards(s,o){
 const {board:b}=s, slots=o.slots, ids=o.rewards
 const alreadyLive=liveKey(b)
 if(!beforeDoor(b).size||!connected(b,architect(b)))warn('從入口走不到建築師。打完才勾「建築師已擊敗」，再確認房間和路有沒有讀對。')
 if(!slots.length||!ids.length)warn('在遊戲點一張獎勵卡，讓空格亮起來，再貼完整截圖。也可以手動補房和亮格。')
 if(new Set(slots).size!==slots.length||slots.some(i=>!Number.isInteger(i)||b[i]||i<0||i>80))warn('你選的亮格裡有房間，請只選空格。')
 if(ids.includes('access')&&(o.level<75||key(b)>=0))warn('檢查有沒有重複選到鑰匙房，或左邊的等級有沒有填到 75 級。')
 if(!Number.isInteger(o.limit)||o.limit<1||o.limit>6||ids.some(id=>!restricted.includes(id))||ids.filter(id=>id==='access').length>1)warn('請核對選項與剩餘數量。')
 let next=b.slice(),moves=[],comparison=null
 const keep=o.mode==='road'?reserveRoad(b):spine
 const k=ids.indexOf('access')
 // Highlighted cells only describe one option on this exact board.
 const selected=o.shotIndex??(o.shotReward?ids.indexOf(o.shotReward):ids.length===1?0:null)
 if(selected===null)warn('先選遊戲點亮的那張獎勵卡，再標出亮格。')
 if(!Number.isInteger(selected)||!ids[selected]||(o.shotReward&&ids[selected]!==o.shotReward))
  warn('獎勵卡已經變了，請重選這張牌，再標亮格。')
 if(k>=0&&selected!==k)warn('先點皇家通道室，再貼它的亮格。現在這張牌的亮格不能拿來放鑰匙。')
 const risks=new Map(), liveSlots=[]
 const reservedChain=(x,i)=>[...reachable(x,i)].filter(j=>j!==i&&restricted.includes(b[j]?.id))
 if(k>=0){
  const futureBoard=projected(b,s)
  const candidates=slots.filter(i=>!keep.includes(i)).map(i=>{
   const x=b.slice(),y=futureBoard.slice()
   x[i]=y[i]=tile('access')
   if(connected(x,i)||connected(y,i))return null
   const chain=reservedChain(x,i)
   if(chain.length){risks.set(i,chain);return null}
   const ways=keyBridges(y,s)
   const route=bossRoute(y)
   if(!Number.isFinite(route.steps))return null
   const score=(ways[0]?.score||0)+Math.min(3,ways.filter(w=>w.count).length)*10-route.steps*8-Math.abs(i%9-4)
   const cost=repairCost(y)
   const immediate=ways.some(w=>w.count)
   const trials=stress(y,b,z=>immediate?keyBridges(z,s).some(w=>w.count):cost.count<99&&repairCost(z).count<=cost.count)
   const resilient=trials.total?Math.round(trials.ok/trials.total*(immediate?500:45)):0
   const effort=o.mode==='road'?Math.min(cost.count,14)*65:0
   return {i,score:score+resilient-effort,bridge:ways[0]?.i??(o.mode==='road'?cost.bridge:null),cost,trials,immediate}
  }).filter(Boolean).sort((a,b)=>b.score-a.score)
  if(!candidates.length&&risks.size)warn('先別放鑰匙。'+[...risks].map(([i,chain])=>coord(i)+' 會跟 '+chain.map(coord).join('、')+' 串在一起').join('。')+'，下趟接鑰匙會連帶接通舊獎勵房。再看看其他亮格。')
  if(!candidates.length)warn('現在選的鑰匙格會太早接上、擋路，或下趟接不到。先別放，看看還有沒有其他亮格。')
  const {i,bridge}=candidates[0]
  if(o.mode==='road'){
   const {trials,cost,immediate}=candidates[0]
   const messages=['皇家通道室放 '+coord(i)+'。'+(bridge!=null?'先空著 '+coord(bridge)+'，等 E1 通了再接。':'先別接，等下趟看新圖。')]
   messages.push('比過這幾格，估計鋪到 E1 並接鑰匙還缺 '+candidates.map(c=>coord(c.i)+' '+(c.cost.count>=99?'暫時走不通':c.cost.count+' 格')).join('、')+'。')
   if(cost.gaps.length)messages.push('下趟先試 '+cost.gaps.map(coord).join(' → ')+'。要看新牌和亮格，這趟先留空。')
   if(trials.total)messages.push('試了 '+trials.total+' 種路尾塌法，'+trials.ok+' 種'+(immediate?'還能用一張牌接好。':'不用多補路。')+'這是試算，不是機率。')
   comparison={messages,gaps:cost.gaps,checks:trials,bridge,route:cost.gaps}
  }
  next[i]=tile('access'); moves.push({i,index:k,extra:bridge==null?'先放鑰匙房，這趟別接路，下趟再接':'先空著 '+coord(bridge)+'，下趟從這裡接鑰匙'})
 }
 if(comparison)keep.push(...comparison.gaps,...(comparison.bridge!=null?[comparison.bridge]:[]))
 const order=[...new Set(['access',o.focus||'reward',...restricted])]
 const ranked=ids.map((id,index)=>({id,index})).sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id))
 const choices=[];let optional=false,holds=false
 for(const {id,index} of ranked){
  const name='選項 '+(index+1)+' '+offerName(id)
  if(id==='access'){choices.push(name+' → '+coord(moves[0].i)+'，下趟打女王要用');continue}
  if(moves.length||index!==selected){choices.push(name+' · 換這張要重看亮格');continue}
  const future=projected(next,s)
  // An active key can disappear in the post-run projection. Only reserve
  // a future bridge when the key was offline at the start of the console.
  const door=alreadyLive?-1:key(next)
  const route=door>=0?bossRoute(future):null
  const reserve=door>=0?keyBridges(future,s)[0]:null
  const activeBefore=reachable(next)
  const safe=slots.filter(i=>!next[i]&&!keep.includes(i)&&!adj[i].includes(door)&&!route?.gaps.includes(i)).map(i=>{
   const x=next.slice(),y=future.slice()
   x[i]=y[i]=tile(id)
   if(door>=0&&(connected(x,door)||connected(y,door)||bossRoute(y).steps>route.steps))return null
   const accessible=connected(x,i)
   const chain=[...reachable(x)].filter(j=>j!==i&&!activeBefore.has(j)&&restricted.includes(next[j]?.id))
   if(chain.length){
    risks.set(i,chain)
    return null
   }
   if(accessible){liveSlots.push(i);return null}
   if(reservedChain(x,i).length)return null
   // An isolated vault beside a future road would make that road unsafe next turn.
   if(adj[i].some(j=>!future[j]&&(keep.includes(j)||route?.gaps.includes(j))))return null
   if(reserve){
    const after=projected(x,s)
    if(connected(after,door)||!keyBridges(after,s).some(w=>w.i===reserve.i&&w.count>=reserve.count))return null
   }
   const gone=future.map(c=>c?.id==='architect'?null:c),filled=gone.slice();filled[i]=tile(id)
   return {i,gain:bossDistance(gone)-bossDistance(filled),score:sideScore(next,i)}
  }).filter(Boolean).sort((a,b)=>Math.abs(b.gain-a.gain)>.02?b.gain-a.gain:b.score-a.score)
  if(!safe.length&&door>=0&&!alreadyLive){
   // 只剩緊鄰鑰匙房的格子：下趟去鑰匙房會一起接通，順路就能領，列為「可放可不放」
   const near=slots.filter(i=>!next[i]&&!keep.includes(i)&&adj[i].includes(door)).filter(i=>{
    const x=next.slice(),y=future.slice();x[i]=y[i]=tile(id)
    if(connected(x,i)||connected(x,door)||connected(y,door)||bossRoute(y).steps>route.steps)return false
    if([...reachable(x,i)].some(j=>j!==i&&j!==door&&restricted.includes(next[j]?.id)))return false
    const after=projected(x,s)
    return !reserve||keyBridges(after,s).some(w=>w.i===reserve.i&&w.count>=reserve.count)
   })
   if(near.length){
    next[near[0]]=tile(id);moves.push({i:near[0],index,extra:'可放可不放。緊鄰鑰匙房，下趟會一起接通，記得順手領。'})
    choices.push(name+' → '+coord(near[0])+'，可放可不放');optional=true;break
   }
  }
  if(!safe.length){choices.push(name+' · 沒有安全的亮格，先跳過');break}
  const {i}=safe[0]
  next[i]=tile(id)
  holds=safe[0].gain>.02;optional=!holds
  moves.push({i,index,extra:holds?'不會接通、不會塌，佔住遠處的位置，下次建築師比較會刷在路旁。':'預留給之後，這趟先不接通。能跳過也可以不放。'})
  choices.push(name+' → '+coord(i)+'，先留在主路外')
 }
 return {optional,holds,risks,liveSlots,comparison,choices,board:next,cards:ids.map(id=>tile(id)),moves,spend:[]}
}
// Compare both searches before spending spare cards. Don't count a connection through a locked boss.
function speedPlan(s,o,notes){
 const fast=planTurn(s)
 if(o.mode!=='road')return fast
 let road
 try{road=straight(s,o)}catch(e){
  if(!e.message.includes('鋪直線會提早'))throw e
 }
 const ready=b=>fight(b)&&!doorsNeed(b)
 const blocked=spine.some(i=>s.board[i]&&s.board[i].id!=='path')
 const comparable=road&&missingRoad(fast.board)<=missingRoad(road.board)
 const better=!road||(!ready(road.board)&&ready(fast.board))||
  (ready(road.board)&&ready(fast.board)&&key(s.board)<0&&!beforeDoor(projected(road.board,s)).has(4)&&beforeDoor(projected(fast.board,s)).has(4))||
  (fast.reroll&&!fight(road.board)&&bossRoute(fast.board).steps<=bossRoute(road.board).steps)||
  (!fight(road.board)&&fight(fast.board))||
  (blocked&&!fight(road.board)&&bossRoute(fast.board).steps<bossRoute(road.board).steps)
 const winsNow=ready(fast.board)&&!ready(road?.board||s.board)
 if(better&&(!road||winsNow||comparable||fast.reroll)&&!royalAtRisk(fast.board)){
  notes.push(fast.reroll?'先別開廟，還可以重骰。':'已經比過兩條路。'+(blocked?'中間有房間，照編號繞過去就好。':'照編號走這條路。'))
  return fast
 }
 if(!road)warn('這樣放可能會丟掉鑰匙房。先檢查入口和路徑方向。')
 return road
}
// If optimising the route left zero tiles, try one low-impact placement.
// Replan from the original board so unconfirmed upgrades/locks cannot be mistaken for a room.
function minimumTurn(s,o,p){
 if(p.moves.length||p.reroll)return p
 const b=s.board,active=reachable(b),open=growthTiles(b,active),cap=atlasRules(s).cap
 const cards=turnCards(s.hand,s.inventory),chain=s.rush?null:chainFor(b,s)
 const prev=bossRoute(b),k=key(b),existing=spares(b).length
 let best
 for(const [i,near] of options(b,active)){
  if(i===4||reservedSlot(chain,i))continue
  for(const [index,c] of cards.entries()){
   if(!eligible(b,i,c,near,active))continue
   if(o.mode==='road'&&i%9===4&&(c.id!=='path'||(c.mask&5)!==5))continue
   const trial=place(b,i,c,cap),now=reachable(trial)
   if(!now.has(i)||royalAtRisk(trial)||[...active].some(j=>!now.has(j)))continue
   if(b.some((x,j)=>x&&x.id!==trial[j]?.id)||blocksGrowth(trial,open))continue
   if(k>=0&&!active.has(k)&&now.has(k))continue
   if(exposedRewards(trial).some(j=>!active.has(j)))continue
   if(doorsNeed(trial)>doorsNeed(b)||(!o.field&&spares(trial).length<existing))continue
   if(!s.rush&&(linked(trial,i).length!==1||!near.some(j=>b[j].id==='path')||adj[i].some(j=>reservedSlot(chain,j)&&!b[j])))continue
   const route=s.rush?bossRoute(trial):null
   if(route&&route.steps>prev.steps)continue
   const leaf=spares(trial).includes(i)
   const score=(c.source?-1000:0)+(leaf?120:ordinary(c)?70:c.id==='path'?40:0)
    +(linked(trial,i).length===1?20:0)+(drops(trial[i]).includes(o.target||'add')?6:0)
    +(route&&route.steps<prev.steps?180:0)+sideScore(b,i)
   if(!best||score>best.score)best={score,board:trial,cards,moves:[{i,index,extra:leaf?'先在旁邊多蓋一間，才能開廟':'先放這張，原本的路不用動'}],spend:c.source?[{n:c.source-1,i}]:[]}
  }
 }
 if(best)return best
 return {board:b,cards,moves:[],spend:[],reroll:!!s.hand.length&&s.inventory.includes('reroll')}
}
function checkPlan(s,o,p){
 const cap=atlasRules(s).cap, used=new Set(), actions=[]
 let b=s.board.slice()
 const originalReach=reachable(b)
 const withKey=key(b)>=0?reachable(b,key(b)):new Set() // 跟鑰匙房相連的獎勵房，去打女王時順路領
 for(const m of p.moves){
  const card=p.cards[m.index],i=m.i
  if(!card||used.has(m.index)||b[i]||!Number.isInteger(i)||i<0||i>80)warn('這張牌或這格已經用過了，先別放。請貼新圖。')
  used.add(m.index)
  const link=pathHint(b,i,card)
  if(!o.console&&o.denied?.some(x=>x.i===i&&x.shape===shape(card)))warn('重算後又選到放不了的格子。請選中這張牌再拍一次。')
  if(o.console){
   if(used.size>1||o.shotReward&&o.shotReward!==card.id||o.shotIndex!=null&&o.shotIndex!==m.index)warn('換了獎勵卡，請重新貼亮格。')
   if(!restricted.includes(card.id)||!o.slots.includes(i)||used.size>o.limit)warn('請再看一次還能放幾間、哪幾格有亮。')
   b[i]=card
   if(reachable(b).has(i))warn('這間新獎勵房會直接接通，可能來不及領就消失。先別放。')
  }else{
   if(!possible(b,i,card))warn('第 '+(actions.length+1)+' 步的路接不上，請檢查 '+coord(i))
   const old=reachable(b)
   b=place(b,i,card,cap)
   const now=reachable(b)
   if(!now.has(i)||[...old].some(j=>!now.has(j)))warn('放了可能會斷路。先別放，再看一次遊戲的亮格。')
  }
  const exposed=[...reachable(b)].filter(j=>!originalReach.has(j)&&restricted.includes(s.board[j]?.id)&&s.board[j].id!=='access'&&!withKey.has(j))
  if(exposed.length)warn('先別放 '+coord(i)+'。會接通 '+exposed.map(coord).join('、')+'，這些獎勵房離場會變不穩定。換一張牌再試。')
  const handCard=!o.console&&!card.source
  if(!o.console&&card.id==='path'&&!link)warn('這張路徑接不到舊路。看看箭頭有沒有朝向舊路。房間塌出來的路不能拿來接新路。')
  actions.push({i,returnLeg:!!m.returnLeg,text:o.console?offerName(card.id):handCard?cardLabel(card):label(card),index:m.index,card,via:card.source?'第 '+card.source+' 枚 '+medalName(s.inventory[card.source-1]):(o.console?'獎勵 ':'手牌 ')+(m.index+1),why:m.returnLeg?'可跳過 · '+m.extra+(link?' · '+link:''):link||m.extra||(s.rush?'把路接好，讓你有房間能清':'把房間串起來，留住旁邊的房間')})
 }
 for(let i=0;i<81;i++)if(b[i]?.id!==p.board[i]?.id)warn('前後算出的房間不同。先別放，請重拍。')
 if(o.console&&!liveKey(s.board)&&liveKey(b))warn('這次放置才會接通 '+coord(key(b))+' 鑰匙房。若要留給下一趟，請改選其他亮格。')
 if(!o.console&&key(b)>=0&&connected(b,key(b))&&!fight(b)&&!royalAtRisk(b))warn('這條路中間有鎖住的門。請繞過建築師和鑰匙房，再接到 E1。')
 if(!o.console&&!liveKey(s.board)&&liveKey(b)&&fight(b)&&doorsNeed(b)){
  warn('先別接 '+coord(key(b))+' 鑰匙房。路雖然通了，但估計還缺 '+doorsNeed(b)+' 間開門前能清的普通房。先選旁邊能放的普通房，再貼亮格。')
 }
 if(!o.console&&royalAtRisk(b))warn('皇家通道室已接通，但女王入口 E1 還沒通。不要開廟，先修路或重骰手牌。')
 const paid=new Set()
 for(const {n,i} of p.spend||[]){
  if(paid.has(n))warn('同一枚聖徽被排了兩次，先別用。請重新貼圖。')
  paid.add(n)
  const item=s.inventory[n]
  if(!item||!p.board[i])warn('聖徽數量對不上，請核對右邊的聖徽。')
  if(item.startsWith('add:')){
   if(!actions.some(a=>a.i===i&&a.card?.source===n+1&&item==='add:'+a.card.id))warn('加房聖徽和建議的房型不同，請核對聖徽。')
  }else if(!['lock','upgrade'].includes(item))warn('聖徽用途不符，先別使用。')
  if(item==='upgrade'||item==='lock'){
   const c=b[i]
   if(!c||c.locked||c.upgraded||['architect','path',...restricted].includes(c.id))warn('請再核對 '+coord(i)+'，這間房可能不能使用聖徽。')
   if(item==='upgrade'){
    if(c.t>=Math.min(rooms[c.id].max,cap))warn(coord(i)+' 已達最高階，先別用升階聖徽。')
    b=applyUpgrade(b,i,cap)
   }else b[i]={...c,locked:true}
  }
  if(!item.startsWith('add:'))actions.push({i,medalIndex:n,text:medalName(item),via:'聖徽 '+(n+1),why:'開廟前使用，請核對房間階級與效果'})
 }
 if(actions.some(a=>a.card?.source&&!paid.has(a.card.source-1)))warn('這一步需要的加房聖徽未列入消耗。先別放。')
 if(!o.console&&b.some((c,i)=>{
  const v=p.board[i]
  return c?.id!==v?.id||c?.t!==v?.t||c?.mask!==v?.mask||!!c?.locked!==!!v?.locked||!!c?.converted!==!!v?.converted||(!!c?.upgraded&&!v?.upgraded) // 規劃時會替高階房間補上「已升階」記號，多出這個記號不算錯
 }))warn('照順序重算後，房間、道路或聖徽狀態對不上。先別放，請重拍。')
 return actions
}
// Accept only steps the player has actually confirmed, never the simulated suffix.
export function completedPrefix(s,p,n){
 let board=s.board.slice()
 const used=new Set(),spent=new Set()
 for(const m of p.actions.slice(0,n)){
  if(m.card){
   if(!possible(board,m.i,m.card))warn('打勾的步驟跟棋盤對不上。請貼一張新截圖。')
   board=place(board,m.i,m.card,atlasRules(s).cap)
   if(m.card.source)spent.add(m.card.source-1)
   else used.add(m.index)
  }else{
   const item=s.inventory[m.medalIndex]
   if(!['lock','upgrade'].includes(item))warn('請重新核對已使用的聖徽。')
   spent.add(m.medalIndex)
   if(item==='lock')board[m.i]={...board[m.i],locked:true}
   else board=applyUpgrade(board,m.i,atlasRules(s).cap)
  }
 }
 return {board,hand:s.hand.filter((_,i)=>!used.has(i)),inventory:s.inventory.filter((_,i)=>!spent.has(i))}
}
// 鎖定的計畫：第一次算好就記下每一步，之後只核對、不重算
// 衛兵所旁邊有情報師或合膚實驗室會變身，仍然算同一張
const sameCard=(c,x)=>c&&(x.id==='garrison'?['garrison','legion','transcendent'].includes(c.id):c.id===x.id&&(x.id!=='path'||c.mask===x.mask))
// 已經在盤面上的：路徑旁邊接了房間，遊戲會多開一個口，所以只要計畫的開口都在就算對
const laid=(c,x)=>c?.id==='path'&&x.id==='path'?(c.mask&x.mask)===x.mask:sameCard(c,x)
export function lockDone(lock,board,inventory){
 const used={}
 for(const k of Object.keys(lock.inv))used[k]=lock.inv[k]-inventory.filter(v=>v===k).length
 return lock.steps.map(x=>x.fixed?true:x.id?laid(board[x.i],x):used[x.item]-->0)
}
export const lockOff=(lock,board)=>board.flatMap((c,i)=>c&&!lock.base.includes(i)&&!lock.steps.some(x=>!x.fixed&&x.i===i&&x.id&&laid(c,x))?[i]:[])
export const lockKey=o=>[o.round,o.mode,o.buffer,o.target||'',o.level].join()
function followLock(s,o){
 const lock=o.lock
 if(!lock||lock.key!==lockKey(o)||lock.steps.some((x,n)=>x.re&&lockDone(lock,s.board,s.inventory)[n])|| // 重骰過了，手牌全換，要重新規劃
  lockOff(lock,s.board).length||lock.base.some(i=>!s.board[i]))return null
 const done=lockDone(lock,s.board,s.inventory),cap=atlasRules(s).cap,cards=turnCards(s.hand,s.inventory).map(c=>({...c})),used=new Set(),paid=new Set(),moves=[],spend=[] // 複製一份：限制在鎖定時就檢查過，放到一半不用重算
 let b=s.board.slice()
 for(const [k,x] of lock.steps.entries()){
  if(done[k]||x.opt)continue
  if(x.id){
   const n=cards.findIndex((c,j)=>!used.has(j)&&sameCard(c,x)&&!!c.source===!!x.src)
   if(n<0||b[x.i]||!possible(b,x.i,cards[n])||o.denied?.some(v=>v.i===x.i&&v.shape===shape(cards[n])))return null
   used.add(n);b=place(b,x.i,cards[n],cap);moves.push({i:x.i,index:n})
   if(cards[n].source){paid.add(cards[n].source-1);spend.push({n:cards[n].source-1,i:x.i})}
  }else{
   const n=s.inventory.findIndex((v,j)=>v===x.item&&!paid.has(j))
   if(n<0||!b[x.i])return null
   paid.add(n);spend.push({n,i:x.i})
   if(x.item==='upgrade')b=applyUpgrade(b,x.i,cap);else b[x.i]={...b[x.i],locked:true}
  }
 }
 return {board:b,cards,moves,spend,reroll:false,kept:true}
}
// 為什麼這手牌不行：用實際試放的結果講原因，不用套話
function whyStuck(s,p,b){
 const k=key(b),target=k>=0?'鑰匙房和女王':'建築師',n=p.moves.length,left=s.hand.length-p.moves.filter(m=>!p.cards[m.index].source).length
 const need=doorsNeed(b)
 if(fight(b)&&need)return '路已經通了，但開門前要清的房間還少 '+need+' 間，剩下的牌補不上。'
 const now=bossRoute(b),active=reachable(b),cap=atlasRules(s).cap
 if(!Number.isFinite(now.steps))return '現在找不到能走到'+target+'的路，中間被房間擋住了。'
 const gap=now.gaps.length,used=new Set(p.moves.map(m=>m.index));let closer=0,early=0
 for(const [i,near] of options(b,active))for(const [j,c] of p.cards.entries()){
  if(used.has(j)||c.source||!offered.includes(c.id)||!eligible(b,i,{...c},near,active))continue
  const t=place(b,i,{...c},cap);if(bossRoute(t).steps>=now.steps)continue
  if(royalAtRisk(t))early++;else closer++
 }
 if(!closer&&early)return '能接的牌會先接到鑰匙房，可是女王那邊還沒通，鑰匙房會白白塌掉。'
 if(!closer)return '離'+target+'還差 '+gap+' 格，'+(n?'放完後剩下的 ':'手上 ')+left+' 張，沒有一張能讓路更近。'
 return '離'+target+'還差 '+gap+' 格，'+(n?'放完後剩下的 ':'手上 ')+left+' 張接不完。'
}
export function calculate(s,o){
 validate(s,o)
 const road=s.rush&&o.mode==='road'
 const protectedCells=road?reserveRoad(s.board):[]
 s=constrain(s,{...o,pathCells:protectedCells,protectRewards:true})
 const cap=atlasRules(s).cap, notes=[], warnings=[]
 let placedAlready=!o.console&&o.began===o.round&&!!o.round
 let p
 const kept=!o.console&&s.rush?followLock(s,o):null
 if(kept){p=kept;placedAlready=true}
 else if(o.console)p=rewards(s,o)
 else {
  p=s.rush?speedPlan(s,o,notes):planTurn(s)
  if(s.rush&&!p.reroll){
   p.board=pad(p.board,p.moves,p.cards,cap,o.buffer,o.target||"add",road)
  }
  if(!placedAlready)p=minimumTurn(s,o,p) // 這輪已經放過牌，就不用再湊「至少放一張」
  if(s.rush&&!p.reroll&&fight(p.board))buildReturn(s,o,p,spares)
 }
 if(!o.console&&o.field){
  const first=p.moves[0],f=o.field
  if(!first)warn('這張牌目前沒有合適的亮格。先看箭頭有沒有接到舊路，或換張牌再拍。')
  if(!f.cells.includes(first.i)||p.cards[first.index].source||shape(p.cards[first.index])!==f.shape)
   warn('第一步在遊戲裡沒有亮。先別放，重新選牌拍圖。')
  // Equivalent copies may have been deduplicated during the search.
  const from=first.index,to=f.index
  if(from!==to)p.moves=p.moves.map(m=>({...m,index:m.index===from?to:m.index===to?from:m.index}))
 }
 if(road&&!kept&&p.moves.some(m=>protectedCells.includes(m.i)&&p.cards[m.index].id!=='path'))warn('這樣會把房間放到主路上。先別放，請改選一張路徑。')
 const actions=checkPlan(s,o,p),b=p.board, a=reachable(b), k=key(b),route=bossRoute(b), leaves=spares(b)
 const extra=afterRun(b,atlasRules(s))
 const summary=displayedTotals(b,a,atlasRules(s))
 const routeCells=route.tiles, gaps=route.gaps
 let goal='',tip='',ideal=[]
 if(o.console){
  goal='建築師控制台'
  for(const [i,chain] of p.risks)warnings.push('先別放 '+coord(i)+'！'+(o.shotReward==='access'?'下趟接鑰匙時會連帶接通 ':'會連帶接通 ')+chain.length+' 間舊獎勵房（'+chain.map(coord).join('、')+'），離場會一起變不穩定。')
  if(p.liveSlots.length)warnings.push('避開 '+p.liveSlots.map(coord).join('、')+'。新獎勵房現在就會接通，可能還沒領到就消失。')
  tip='只放遊戲有亮的格子。下趟貼新圖，再看哪裡塌了、建築師搬去哪裡。'
  if(liveKey(s.board)){
   const from=coord(k)
   goal='建築師控制台 · 原盤鑰匙已通'
   tip=fight(b)&&!doorsNeed(b)?'若還沒打女王，處理完控制台後到 '+from+' 啟動儀式，等它結束再去 E1 打女王。若已打完，先領寶庫。':'原本的 '+from+' 已連通，但還不能確認女王門能開。先檢查 E1 和遊戲門上的提示。'
   notes.unshift('原本就能走到 '+from+'，不用拆路，也不必再放一間皇家通道室。')

  }
  if(!o.rewards.includes('access')&&k===-1)warnings.push('沒看到皇家通道室。確認神廟有沒有 75 級、左邊卡片有沒有漏。')
  if(!p.moves.length)warnings.push('沒有安全的亮格。能跳過就跳過，否則先換一張卡看亮格。')
 }else if(!s.rush){
  goal='把房間串起來，兩隻王都跳過'
  const chain=chainFor(s.board,s)
  ideal=chain&&!chain.adaptive?[...chain.plan.route]:[]
  tip='照編號放，遊戲沒亮就停。打完想刷的房間就走，下趟貼新圖。'
  if(chain?.relocating)warnings.push('建築師擋路了。先繞路或換位置，不用急著打他。')
  if(chain?.adaptive)notes.push('已經蓋了不少房間，這趟照現有的路接下去。')
  if(extra.avoid.length)warnings.push('怕斷路，先別在 '+extra.avoid.map(coord).join('、')+' 用會讓房間塌掉的裝置。')
  if(extra.spies.length)warnings.push('留意情報師可能消失：'+extra.spies.map(coord).join('、'))
  
 }else{
  const ready=fight(b)
  goal=k>=0?'先開鑰匙，再打女王':'接通建築師'
  if(o.level<75)warnings.push('神廟未達 75 級，先用較高等地圖充能，控制台可能沒有皇家通道室。')
  if(o.mode==='road'){
   const blocks=spine.filter(i=>b[i]&&b[i].id!=='path')
   if(blocks.length&&!ready)notes.push('中線已有房間 '+blocks.map(coord).join('、')+'，不必拆掉重蓋。')
   if(!a.has(4)&&!blocks.length&&!ready&&spine.some(i=>!b[i]))notes.push('中線還差 '+spine.filter(i=>!b[i]).length+' 格，等有 ↗↙ 出口的道路再補。')
  }
  if(!ready){goal=k<0?'修路到建築師':'接好鑰匙房和去女王的路'
   tip='這趟先鋪路，不打王。下次取得新手牌後再讀圖。'
   if(gaps.length)notes.push('還缺 '+gaps.map(coord).join('、')+'。只有遊戲有亮的格子才能放。')
   else warnings.push('目標可能隔著另一扇鎖門，請另找一條路。')
  }else{
   tip=k<0?'打完建築師，去控制台找「皇家通道室」。它就是鑰匙房。':'打完女王，撿「阿茲里的聖徽」。回女王房入口開寶庫，還有 6 個皇家藏品，拿完再走。'
   if(doorsNeed(b))warnings.push('估計開門還缺 '+doorsNeed(b)+' 間可先清的普通房，先別進場。')
   if(leaves.length<o.buffer)warnings.push('旁邊能幫忙保路的房間只有 '+leaves.length+' / '+o.buffer+'。可以在岔路尾端加房，或用瓦爾羅特聖徽保護重要房間。')
   if(k>=0&&connected(b,architect(b))&&!doorsNeed(b))notes.push('路接好就行，不用多打一隻王。')
  }
  if(k>=0&&a.has(k)&&fight(b)&&!p.reroll&&p.moves.length&&!doorsNeed(b))warnings.push('鑰匙房接上後，離開可能會消失。先打完女王再走。')
 }
 const count=o.console?0:p.moves.length
 const redraw=!o.console&&!!p.reroll
 const finished=placedAlready&&!count&&!redraw&&!actions.length
 const blocked=!o.console&&(!count&&!placedAlready||redraw)
 if(blocked){
  goal=redraw?'先重骰，別開廟':s.hand.length?'這手牌先別放':'請核對手牌'
  tip=redraw?(count?'放完上列卡片後，':'')+'用普希瓦爾聖徽重骰剩餘手牌，再匯入新截圖。':'先別開廟。'+(s.hand.length?'選一張牌拍亮格。塌成的通道不能當新路起點，旁邊能不能放一般房請看亮格。':'請補上手牌，若本輪已放完，請直接核對遊戲畫面。')
  if(!count){
   const old=reachable(s.board)
   const saved=s.board.flatMap((c,i)=>restricted.includes(c?.id)&&c.id!=='access'&&!old.has(i)?[i]:[])
   if(saved.length)warnings.push('已避開會接通舊獎勵房的格子。可以換一張牌看亮格。')
   warnings.unshift('這次沒有排到安全位置。開廟前至少要放一張，保房、升階、重骰都不算。')
  }
 }else if(!o.console&&s.rush&&fight(b)&&doorsNeed(b)){
  goal='先補開門條件'
  tip='路通了，但能清的房間可能太少。先看門上要求，別急著打王。'
 }
 if(!o.console&&k>=0&&a.has(k)&&!reachable(s.board).has(k)){
  let test=s.board
  for(const [n,m] of p.moves.entries()){
   test=place(test,m.i,p.cards[m.index],cap)
   if(reachable(test).has(k)){
    if(!fight(test)&&fight(b))warnings.unshift('第 '+(n+1)+' 步會接通鑰匙。先確認後續手牌與空格，全程放到 E1 接通再開廟。')
    break
   }
  }
 }
 if(!o.console&&s.rush&&!fight(b)&&!blocked&&bossRoute(s.board).steps<=route.steps&&(!road||missingRoad(b)>=missingRoad(s.board)))
  warnings.unshift('這手牌還接不到王。先看遊戲還有哪些路徑能放，別為了省一趟把主路堵住。')
 const loot=exposedRewards(b).filter(i=>i!==k)

 if(loot.length)warnings.push('這些獎勵房離場會變不穩定，能進去就先拿 '+loot.map(i=>coord(i)+' '+zh[b[i].id]).join('、'))
 if(!o.console&&s.rush&&k>=0&&count&&!redraw){
  const path=beforeDoor(b)
  notes.unshift('試蓋結果　鑰匙 '+coord(k)+(adj[k].some(j=>path.has(j))?' 已接':' 未接')+' ／ 女王入口 E1 '+(path.has(4)?'已接':'未接')+' ／ '+(doorsNeed(b)?'要先多清幾間房':fight(b)?'預估可開門':'還要鋪路'))
 }
 if(!o.console&&o.denied?.length)notes.unshift('本輪已排除 '+o.denied.map(x=>coord(x.i)).join('、')+' 對應的卡型。')
 if(!o.console&&s.rush){
  const target=k>=0?k:architect(b)
  if(target>=0&&!a.has(target)){
   const group=[...reachable(b,target)].filter(i=>i!==target&&restricted.includes(b[i]?.id)&&b[i].id!=='access')
   if(group.length&&k>=0)warnings.unshift('去鑰匙房會順路接通 '+group.map(i=>zh[b[i].id]).join('、')+'，記得先領再離開。')
   else if(group.length)warnings.unshift(coord(target)+' 已跟 '+group.map(coord).join('、')+' 串在一起。接王也會接通這些獎勵房，這趟先避開。要一起領才手動接，接完請貼新圖。')
  }
 }
 const analysis=advice(s,o,p,a)
 if(!o.console&&p.moves.length&&p.moves.every(m=>p.cards[m.index].source))
  notes.unshift('用烏爾摩堤聖徽加房。放好後看「運行神廟」能不能按。')
 if(!o.console&&p.moves.length&&p.moves.every(m=>p.cards[m.index].id==='path'))
  notes.unshift('這趟只放路。放好後看「運行神廟」能不能按。')
 // 整條路已接到 E1：保住 E1，路一定連著入口，中間就不會斷
 const lockAt=s.inventory.findIndex((v,n)=>v==='lock'&&!p.spend?.some(m=>m.n===n))
 const tipLock=!o.console&&s.rush&&!blocked&&a.has(4)&&b[4]&&!b[4].locked&&!restricted.includes(b[4].id)&&b[4].id!=='architect'&&lockAt>=0?{i:4,n:lockAt}:null
 const used=new Set(p.moves.map(m=>m.index))
 const cycle=cycleInfo(s,o,p,blocked,fight(b))
 const order=o.console||blocked?null:runOrder(b,s.rush)
 if(o.console&&actions.length&&o.limit>1)notes.unshift('這次只排一間。放完請保存，點下一張獎勵卡，再貼新圖。')
 const safety=p.comparison??(road&&!blocked&&!o.console?forecastRoad(s,p,order):null)
 if(p.comparison&&cycle&&!cycle.ok&&p.comparison.bridge!=null)cycle.bridge=p.comparison.bridge
 if(safety?.protect){
  const {i,n}=safety.protect
  analysis.marks.push({i,n,item:'lock',optional:true})
  analysis.notes[n]=medalName('lock')+'　可用在 '+coord(i)+'，保住路尾。遊戲有亮才用。'
 }
 if(safety?.route.length)routeCells.splice(0,routeCells.length,...new Set([...safety.route,...routeCells]))
 return {why:blocked?whyStuck(s,p,b):'',tipLock,holds:!!p.holds,optional:!!p.optional,nearKey:!!p.optional&&p.moves.some(m=>adj[m.i].includes(key(s.board))),kept:!!kept,safety,order,cycle,count,finished,blocked,redraw,analysis,goal,tip,actions,warnings,notes,routeCells:s.rush?routeCells:[],gaps,ideal,leaves,summary,board:b,spend:(p.spend||[]).map(m=>m.n),unused:s.hand.flatMap((_,i)=>used.has(i)?[]:[i+1])}
}
