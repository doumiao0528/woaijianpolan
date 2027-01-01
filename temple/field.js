// Keep evidence on actual cards, never on the solver's hypothetical future draws.
// A green outline is evidence for one card on one board only.
import {direction,adj,pathAnchor,coord,reachable,rewardEdges,canExtendFrom,connects} from './connections.js'
const hands=new WeakMap(), limits=new WeakMap()
export const shape=c=>c.id==='path'?'path/'+c.mask:c.id
export function fieldKey(s){
 return JSON.stringify([s.board.map(c=>c&&[c.id,c.t,c.mask,!!c.converted,!!c.locked,!!c.upgraded]),s.hand.map(shape),s.inventory])
}
export function constrain(s,o){
 if(o.console||(!o.field&&!o.denied?.length&&!o.pathCells?.length&&!o.protectRewards))return s
 const field=o.field, denied=o.denied||[]
 const empty=i=>Number.isInteger(i)&&i>=0&&i<81&&!s.board[i]
 if(field&&(!Number.isInteger(field.index)||!s.hand[field.index]||field.shape!==shape(s.hand[field.index])||
   !Array.isArray(field.cells)||!field.cells.every(empty)))throw Error('手牌或盤面變了，請重拍現在的亮格。')
 if(field&&!field.cells.length)throw Error('還沒看到這張牌的亮格。先在遊戲點這張牌，再拍一次。')
 const hand=s.hand.slice()
 const guarded=o.protectRewards?rewardEdges(s.board):null
 hands.set(hand,{field,denied,guarded,pathCells:o.pathCells,count:s.board.filter(Boolean).length})
 return {...s,hand}
}
export function bindCards(hand,cards){
 const rule=hands.get(hand)
 if(!rule)return cards
 return cards.map(c=>{
  const copy={...c}
  limits.set(copy,rule)
  return copy
 })
}
export function fieldAllows(board,i,card){
 const rule=limits.get(card)
 if(!rule)return true
 const {field,denied,count}=rule
 if(rule.guarded?.has(i))return false
 if(rule.pathCells?.includes(i)&&card.id!=='path')return false
 if(denied.some(x=>x.i===i&&x.shape===shape(card)))return false
 const first=field&&board.filter(Boolean).length===count
 if(first)return !card.source&&shape(card)===field.shape&&field.cells.includes(i)
 // Rebuilt paths can be walked but may not accept new rooms. Only
 // trust a confirmed highlight if this is the sole possible attachment.
 if(rule.guarded && card.id!=='path' &&
    adj[i].some(j=>board[j]?.converted) &&
    !adj[i].some(j=>board[j]&&!board[j].converted&&canExtendFrom(board[j])&&connects(board[j],card,j,i)))return false
 return true
}
export function pathSource(board,i,card){
 const active=reachable(board)
 return adj[i].filter(j=>active.has(j)&&pathAnchor(board[j])&&(card.mask&direction(i,j)))
}
export function pathHint(board,i,card){
 if(card.id!=='path')return ''
 return pathSource(board,i,card).map(j=>({1:'↗',2:'↘',4:'↙',8:'↖'})[direction(i,j)]+' 接回 '+coord(j)).join(' 或 ')
}
export function pathIcon(mask){
 const ends=[[20,-17],[20,17],[-20,17],[-20,-17]]
 const lines=ends.map(([x,y],k)=>mask&(1<<k)?'M0 0L'+x+' '+y:'').join('')
 return '<svg class="pathIcon" aria-hidden="true" viewBox="-26 -23 52 46"><path d="M0 -22L25 0L0 22L-25 0Z" fill="#10181b" stroke="#af8b48" stroke-width="2"/><path d="'+lines+'" stroke="#ffdb88" stroke-width="7" fill="none"/><circle r="4" fill="#ffdb88"/></svg>'
}
