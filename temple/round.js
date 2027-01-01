import {coord,reachable} from './engine.js'
import {openTemple} from './state.js'
import {restricted} from './rooms.js'

export const phaseNames={plan:'建造',run:'進神廟',reward:'建築師獎勵',loot:'領獎離場',next:'等待新盤'}
export function normalizeRound(o){
 o.round=Number.isSafeInteger(o.round)&&o.round>0?o.round:1
 o.sinceQueen=Number.isSafeInteger(o.sinceQueen)&&o.sinceQueen>=0?o.sinceQueen:0
 if(!Number.isSafeInteger(o.lastQueen))delete o.lastQueen
 if(!Array.isArray(o.savedSafety))delete o.savedSafety
 o.stage=o.console?'reward':['run','loot','next'].includes(o.stage)?o.stage:'plan'
 o.console=o.stage==='reward'
 o.openRecorded=o.openRecorded===true&&o.stage!=='next'
 if(!o.console){o.rewards=[];o.slots=[];o.limit=1}
 if(o.stage!=='plan'){delete o.field;delete o.denied}
}
export function transition(o,stage){
 if(!Object.hasOwn(phaseNames,stage))throw Error('未知階段')
 Object.assign(o,{stage,console:stage==='reward',slots:[],rewards:[],limit:1})
 delete o.field
 delete o.denied
 delete o.review
 delete o.placed
 delete o.shotReward
 delete o.shotIndex
}
export function finishRound(d,boss='skip'){
 const {o,s}=d
 if(o.stage==='next')return false
 if(!o.openRecorded)s.waystones=openTemple(s.waystones,0)
 transition(o,'next')
 delete o.compare
 delete o.savedSafety
 const streak=(Number.isSafeInteger(o.sinceQueen)?o.sinceQueen:0)+1
 o.lastBoss=boss
 if(boss==='queen')o.lastQueen=streak
 o.sinceQueen=boss==='queen'?0:streak
 o.round++
 o.openRecorded=false
 s.hand=[]
 o.locks=s.board.flatMap((c,i)=>c?.locked?[i]:[]) // 塌房紀錄要用：上一趟有保護的格子
 // Keep the last board as a reference for converted paths only. Locks expire.
 s.board=s.board.map(cell=>{
  if(!cell?.locked)return cell
  const {locked,...rest}=cell
  return rest
 })
 d.notes=[]
 d.uncertain=[]
 return true
}
const layoutToken=c=>c?c.id+(c.id==='path'?'/'+c.mask:''):''
export function boardDiff(before,after){
 return before.flatMap((c,i)=>layoutToken(c)!==layoutToken(after[i])?[i]:[])
}
export function audit(d){
 const {s,o}=d,b=s.board
 if(o.stage==='next')return '上一輪已結束。請載入本輪的新截圖，再分析坍塌和建築師位置。'
 if(d.uncertain.length)return '請先核對 '+d.uncertain.map(coord).join('、')+'。'
 if(o.review)return o.review
 if(o.console){
  if(!o.rewards.length)return '沒讀到候選房。請拍到左側獎勵卡，或按「＋ 加入」。'
  if(!Number.isInteger(o.shotIndex)||!o.shotReward||o.rewards[o.shotIndex]!==o.shotReward)return '先選這張圖裡點亮的獎勵卡，再核對亮格。'
  if(!o.slots.length)return '還沒有亮格。請選中獎勵卡再貼圖，或點棋盤上遊戲有亮的空格。'
  if(o.slots.some(i=>!Number.isInteger(i)||i<0||i>=81||b[i])||new Set(o.slots).size!==o.slots.length)return '亮格重複或已有房間，請重新核對。'
  if(o.rewards.some(id=>!restricted.includes(id))||o.rewards.filter(id=>id==='access').length>1)return '請核對候選房，皇家通道室最多一間。'
  if(o.rewards.includes('access')&&b.some(c=>c?.id==='access'))return '棋盤已有皇家通道室，請核對候選房和原盤。'
  if(!reachable(b).has(b.findIndex(c=>c?.id==='architect')))return '入口走不到建築師，請檢查建築師位置與道路。'
 }
 if(o.stage==='plan'&&!s.hand.length&&!s.inventory.some(v=>v.startsWith('add:')))return '沒有可用手牌。請拍到左側房間卡，或手動加入。'
 return ''
}
