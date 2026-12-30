import {liveKey} from './cycle.js'
import {coord} from './engine.js'
import {label,medalName} from './zh.js'
import {roomMedallions} from './state.js'
// https://poe2db.tw/tw/Atziris_Temple — listed possibilities only.
export function drops(c){
 if(c.id==='architect')return ['add','reroll','waystone']
 if(!['commander','smithy','spymaster','legion','surgeon','alchemy','thaumaturge','golem','sacrifice'].includes(c.id))return []
 if(c.t<3)return c.id==='spymaster'?['lock','upgrade','add']:['upgrade','add']
 if(c.id==='commander')return ['add','waystone']
 if(c.id==='spymaster')return ['lock','add','reroll']
 if(c.id==='golem')return ['upgrade','add','reroll']
 return ['lock','reward','add','extra',c.id==='thaumaturge'?'reroll':'waystone']
}
export function advice(s,o,p,active){
 const target=o.target||'add',b=p.board,notes=[],rows=[]
 if(o.console)return {choices:p.choices,notes:[(liveKey(s.board)?'鑰匙房已經通了，先選這趟走得到的獎勵房。':'有皇家通道室就先選它，其他再挑你想要的。')+'每放一間就看一下亮格。亮格變了就重拍。'],rows}
 const usable=p.moves.length&&!p.reroll?roomMedallions(s,p):[]
 const marks=[],stops=[]
 for(const [n,item] of s.inventory.entries()){
  const move=p.spend?.find(m=>m.n===n)
  const use=item==='extra'&&(!s.rush||b.some(c=>c?.id==='access'))?null:usable.find(m=>m.item===item)
  if(move)marks.push({i:move.i,n,item,optional:false})
  else if(use&&s.inventory.indexOf(item)===n)marks.push({i:use.i,n,item,optional:true})
  const hint=move?'這枚用在 '+coord(move.i):use&&s.inventory.indexOf(item)===n?
   (item==='extra'?'這趟要打建築師的話，開廟前可用在 ':'想換獎勵房才用在 ')+coord(use.i)+'。用完再貼新圖。':
   ({lock:'先留著，重要的路快斷了再用',upgrade:'先留著。升階後可能掉的東西會變',reroll:p.reroll?'照順序放好，再重骰剩下的牌、貼新圖':'先留著，重骰也會換掉道路',reward:'先留著，別把鑰匙房洗掉',extra:'等要打建築師再用',waystone:'整座神廟都會變，先看棋盤上方'})[item]||'這趟用不到，留著'
  notes.push((n+1)+' · '+medalName(item)+'　'+hint)
 }
 if(s.inventory.length===6)notes.push('聖徽已經有 6 枚了，撿新的之前先看還有沒有空位。')
 const hits=[]
 for(const i of active){
  const c=b[i],pool=drops(c)
  if(!pool.length||c.id==='architect'&&(!s.rush||b.some(x=>x?.id==='access')))continue
  const name=coord(i)+' '+label(c)+(c.t===1?' I':'')
  if(pool.includes(target)){hits.push(name);stops.push(i)}
  rows.push((pool.includes(target)?'★ ':'')+name+'　'+pool.map(k=>medalName(k).split('・')[0].replace('聖徽','')).join('、'))
 }
 notes.push('想找'+medalName(target)+(hits.length?'，順路打有黃箭頭的房間。':'，目前沒看到哪間會掉。'))
 return {notes,rows,marks,stops}
}
