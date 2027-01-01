import {track,showStats} from './personal.js'
import {logCollapse,showCollapse} from './collapse.js'
import {cyclePhase,liveKey} from './cycle.js'
import {fieldKey,shape,pathIcon,pathSource} from './field.js'
import {phaseNames,normalizeRound,transition,finishRound,boardDiff,audit} from './round.js'
import {completedPrefix,runOrder,activeOrder,lockDone,lockOff,lockKey} from './guard.js'
import {openTemple,waystoneSettings,initial,demo,restore,medallions} from './state.js'
import {tile,paths,minimum,coord,linked,reachable,atlasRules} from './engine.js'
import {offered,rooms,restricted,medallionRooms} from './rooms.js'
import {artwork,medallionArt,medal} from './icons.js'
import {zh,medalName,label,cardLabel,dir} from './zh.js'
import {offerName} from './zh.js'
import {importShot} from './importer.js'
import {ledger} from './ledger.js'
import {guide} from './guide.js'
const $=s=>document.querySelector(s),on=(s,f)=>$(s).onclick=f,html=(s,h)=>$(s).innerHTML=h,
 esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const modes={road:'中線速刷',rush:'最短路',snake:'長期養房（先別用）'}
const fresh=()=>({s:initial(),o:{level:75,mode:'road',buffer:4,round:1,stage:'plan',console:false,slots:[],rewards:[],limit:1},uncertain:[],notes:[],sample:false})
let d=fresh(),hist=[],p=null,worker,done=0,preview=true,timer,confirmed=false,busy=false
const msg=t=>{$('#notice').textContent=t;clearTimeout(timer);timer=setTimeout(()=>$('#notice').textContent='',5000)}
const pack=()=>JSON.stringify(d),key='vaal.3'
function read(str){
 const v=JSON.parse(str),s=restore(JSON.stringify(v.s)),o=v.o
 // Do not trust stale green cells after restoring a backup.
 delete o.field
 delete o.denied
 normalizeRound(o)
 delete o.shotIndex
 delete o.shotReward
 if(o.console){o.slots=[];o.review='已載入存檔。請重選獎勵卡，再標亮格或貼新圖。'}
 if(o.savedSafety&&!o.savedSafety.every(v=>typeof v==='string'))delete o.savedSafety
 if(typeof o.review!=='string')delete o.review
 if(typeof o.compare!=='string')delete o.compare
 if(!Number.isInteger(o.began))delete o.began
 if(!(o.rw&&Number.isInteger(o.rw.round)&&Array.isArray(o.rw.base)))delete o.rw
 if(!(o.lock&&typeof o.lock.key==='string'&&Array.isArray(o.lock.base)&&Array.isArray(o.lock.steps)&&o.lock.steps.every(x=>x&&Number.isInteger(x.i))&&o.lock.inv&&typeof o.lock.inv==='object'))delete o.lock
 if(!Array.isArray(o.locks)||!o.locks.every(Number.isInteger))delete o.locks
 if(o.stage==='next')s.hand=[]
 if(!restricted.slice(1).includes(o.focus))o.focus='reward'
 if(!Object.hasOwn(medallions,o.target))o.target='add'
 if(!Object.hasOwn(modes,o.mode)||![o.level,o.buffer,o.limit].every(Number.isInteger)||o.limit<1||o.limit>6||o.buffer<4||o.buffer>12||o.level<1||o.level>100||!o.rewards.every(x=>restricted.includes(x))||![...o.slots,...v.uncertain].every(i=>Number.isInteger(i)&&i>=0&&i<81)||!Array.isArray(v.notes))throw Error()
 return {...fresh(),s,o,uncertain:v.uncertain,notes:v.notes.map(String),sample:!!v.sample}
}
try{if(localStorage[key])d=read(localStorage[key])}catch{msg('上次存檔無法讀取，已開新盤。')}
function save(){try{localStorage[key]=pack()}catch{msg('無法自動存檔，請匯出 JSON。')}}
function change(f){
 if(worker){worker.terminate();worker=null}
 hist.push(pack());if(hist.length>60)hist.shift()
 const stageBefore=d.o.stage,prior=d.o.field,oldDenied=d.o.denied,before=fieldKey(d.s)
 f()
 if(d.o.console||before!==fieldKey(d.s)){
  if(d.o.field===prior)delete d.o.field
  if(d.o.denied===oldDenied)delete d.o.denied
 }
 p=null;done=0;preview=true;confirmed=false;save();render()
 if(stageBefore!==d.o.stage)$('#round').scrollIntoView({block:'nearest'})
}
function example(){
 const mode=d.o.mode
 d=fresh();d.o.mode=mode;d.sample=true;d.s.atlasReady=true;d.o.level=80
 if(mode==='snake'){d.s=demo();d.s.atlasReady=true;return}
 const b=d.s.board
 for(let i of [67,58,49,40,31,22])b[i]=tile('path')
 b[24]=tile('architect');b[48]=tile('garrison');b[59]=tile('smithy')
 d.s.hand=[tile('path',1,5),tile('path',1,15),tile('path',1,10),tile('commander'),tile('armoury'),tile('golem')]
}
const img=id=>artwork[id]?'<img alt="" src="./assets/'+artwork[id]+'.webp">':''
const medalPath=item=>'./assets/'+medallionArt[item.split(':')[0]]+'.webp'
function wayPanel(){
 const {s,o}=d,w=waystoneSettings(s.waystones),held=s.inventory.filter(x=>x==='waystone').length
 const use=o.console||!p||p.blocked?0:Math.min(held,Math.max(0,w.target-w.active))
 const status=o.console||o.stage==='loot'?'已進場':o.stage==='run'?'已放好':w.active===8?'已滿 8 條':!held?'未持有':!p?'還沒算':p.blocked?'先不用':use?'開廟前用 '+use+' 枚':'保留'
 const desc=w.active?'再開 '+w.remaining+' 次減 1':'每 10 次減 1'
 const top='<button id="waySettings" title="設定善堤比聖徽與記錄開廟">'+medal('waystone')+'<b>善堤比</b> 全廟效果 '+w.active+'/8　'+desc+'<strong>'+status+'</strong> ⚙</button>'
 const reroll=p?.redraw?'<div class="reroll">'+medal('reroll')+' 普希瓦爾 · 重骰剩餘手牌</div>':''
 const c=p?.cycle
 const phase=c?.phase??cyclePhase(s.board,o.console)
 const closing=activeOrder(d)?.canExit
 const loop=closing?'<section class="loop"><div><b>這趟只修路</b><span>下趟貼新圖，再看哪裡塌了</span></div></section>':s.rush?'<section class="loop'+(c&&!c.ok?' waiting':'')+'"><div><b>目標　2～3 趟 · 12～18 水晶</b><span class="'+(phase===1?'here':'')+'">① 建築師 · 6</span>→<span class="'+(phase===2?'here':'')+'">② 女王 · 6</span></div>'+
 (c?'<p>'+esc(c.text)+'</p>':o.console&&liveKey(s.board)?'<p>原盤的 '+coord(s.board.findIndex(x=>x?.id==='access'))+' 鑰匙房已接通。這次只要選別的獎勵。</p>':'')+'</section>':''
 const risk=p?.safety?.messages||(['run','loot'].includes(o.stage)?o.savedSafety:null)||[]
  const changes=o.compare||''
  const runs=o.sinceQueen||0
  const turns=o.mode==='road'?'<div class="roundCount">這次第 '+(runs+1)+' 趟'+(runs>=2&&p?.order?.kind==='skip'?'　先修通往 E1 的路。':'')+(o.lastQueen?'　上次打到女王用了 '+o.lastQueen+' 趟。':'')+'</div>':''
  const notice=changes||risk.length?'<div class="safeRoad">'+(changes?'<p>'+esc(changes)+'</p>':'')+risk.map(t=>'<p>'+esc(t)+'</p>').join('')+'</div>':''
  html('#globalMedals',loop+turns+notice+top+reroll)
 on('#waySettings',()=>{
  if(done)return msg('請先保存勾好的步驟，再登記善堤比聖徽。')
  const field=(id,t,value,min,max)=>'<label>'+t+' <input type="number" min="'+min+'" max="'+max+'" id="'+id+'" value="'+value+'"></label>'
  modal('善堤比聖徽 · 全廟','<p>用一枚，整座神廟就多一條換界石詞綴。開廟才知道是哪條。最多 8 條，每開 10 次少 1 條。想快刷可以先留著。</p><div class="wayForm">'+
   field('wActive','目前條數',w.active,0,8)+field('wLeft','距減少還有幾次',w.remaining,1,10)+field('wTarget','想維持幾條',w.target,0,8)+
   '<button id="wSave">儲存設定</button></div><hr><p>持有 '+held+' 枚。有用才填用了幾枚，開廟後按一次。沒用就不用填，結束這輪時會自動記一次。</p><div class="wayForm">'+
   field('wUsed','實際使用枚數',0,0,Math.min(held,8-w.active))+'<button id="wRecord">已開廟，登記一次</button></div><p id="wError"></p>')
  const update=record=>{
   const nums=['wActive','wLeft','wTarget','wUsed'].map(id=>$('#'+id))
   if(nums.some(el=>!el.value||!el.checkValidity()))return $('#wError').textContent='看看數字有沒有超過上限，聖徽夠不夠。'
   const [active,remaining,target,added]=nums.map(el=>+el.value)
   if(record&&(d.o.openRecorded||d.o.stage==='next'))return $('#wError').textContent='本輪已登記或尚未載入新盤。'
   if(record&&(active!==w.active||target!==w.target||remaining!==w.remaining))return $('#wError').textContent='先儲存設定，再重新開啟登記。'
   change(()=>{
    s.waystones=record?openTemple(w,added):waystoneSettings({active,target,remaining})
    if(record){d.o.openRecorded=true;let left=added;s.inventory=s.inventory.filter(x=>{if(x!=='waystone'||left<=0)return true;left--;return false})}
   })
   dlg.close();msg(record?'已記一次。按錯可以按「復原」。':'已存好，再按一次分析。')
  }
  on('#wSave',()=>update(false));on('#wRecord',()=>update(true))
 })
}
function board(){
 wayPanel()
 const {s,o}=d,b=p&&preview?p.board:s.board,active=reachable(b)
 const order=p&&preview?p.order:activeOrder(d)
 let svg='<defs><linearGradient id="bg" x2="0" y2="1"><stop stop-color="#20353a"/><stop offset="1" stop-color="#14232b"/></linearGradient></defs>'
 const pos=i=>[408+((i%9)-Math.floor(i/9))*42,338+((i%9)+Math.floor(i/9)-8)*33]
 const text=(x,y,t,k='')=>'<text class="'+k+'" x="'+x+'" y="'+y+'">'+t+'</text>'
 for(let i=0;i<81;i++){
  const [x,y]=pos(i),c=b[i],n=p?.actions.findIndex(a=>a.i===i)??-1, bad=d.uncertain.includes(i),marked=o.console?o.slots.includes(i):!!o.field?.cells.includes(i),goal=p?.ideal.find(z=>z[0]===i)?.[1]
  const route=p?p.routeCells.includes(i)||goal:!o.console&&o.mode==='road'&&i%9===4
  const info=p&&preview?p.analysis:null
  const stop=info?.stops?.includes(i)
  const badges=info?.marks?.filter(m=>m.i===i)||[]
  const reserved=preview&&p?.cycle?.bridge===i&&!c
  const roadGap=preview&&p?.safety?.gaps?.includes(i)&&!c
  const detail=(reserved?' · 先空著，下趟再放':'')+(stop?' · 順路打，可能掉 '+medalName(o.target||'add'):'')+badges.map(m=>' · '+(m.optional?'可選':'使用')+'第 '+(m.n+1)+' 枚 '+medalName(m.item)).join('')+(s.board[i]?.locked?' · 已保護':'')
  const projected=n>=0&&p.actions[n].card?.id==='path'&&!o.console&&!(n===0&&o.field)
  const color=bad?'#ff8b78':projected?'#edbd71':n>=0||marked?'#6ae4be':c?'#c49e65':route?'#749bc1':'#385158'
  svg+='<g class="cell" data-i="'+i+'" data-detail="'+detail+'" transform="translate('+x+' '+y+')"><title>'+coord(i)+' '+label(c)+detail+(goal?' ／ 目標 '+zh[goal]:'')+'</title><polygon points="0,-32 41,0 0,32 -41,0" fill="'+(bad?'#6b342a':projected?'#44361f':marked||n>=0?'#21594f':c?'#332e24':route?'#1d3449':'url(#bg)')+'" stroke="'+color+'" stroke-width="'+(n>=0||bad?3:1)+'"/>'
  if(c){
   svg+='<g opacity="'+(active.has(i)?1:.66)+'">'
   for(const j of linked(b,i)){
    const [u,v]=pos(j);svg+='<path d="M0 0 L'+(u-x)/2+' '+(v-y)/2+'" fill="none" stroke="#e4b974" stroke-width="6"/>'
   }
   if(c.id==='path'){
    ;[[20,-16],[20,16],[-20,16],[-20,-16]].forEach(([u,v],k)=>{if(c.mask&(1<<k))svg+='<path d="M0 0 L'+u+' '+v+'" stroke="'+(c.converted?'#9d9991':'#efcb92')+'" stroke-width="7"/>'})
    if(c.converted)svg+=text(0,5,'轉','tier')
   }else svg+='<image x="-21" y="-21" width="42" height="42" href="./assets/'+artwork[c.id]+'.webp"/>'
   if(c.t>1)svg+=text(0,23,c.t,'tier')
   svg+='</g>'
  }else if(reserved){
   svg+='<path class="reserve" d="M0 -29L37 0L0 29L-37 0Z" fill="#122643" stroke="#97c7ff" stroke-dasharray="5 3" stroke-width="3"/>'+text(0,-2,coord(i),'reserveText')+text(0,15,'預留','reserveText')
  }else if(roadGap)svg+=text(0,-2,coord(i),'reserveText')+text(0,15,'只放路','reserveText')
  else svg+=text(0,6,marked?'✓':coord(i))
  if(n>=0)svg+='<circle cx="21" cy="-9" r="13" fill="'+(projected?'#f2c57c':'#70dfc2')+'"/>'+text(21,-2,n+1,'num')
  if(stop)svg+='<path class="stopArrow" d="M-29 -22 L-23 -28 L-14 -19 L-10 -23 L-8 -7 L-24 -9 L-20 -13 Z" fill="#ffe478" stroke="#231604" stroke-width="2" stroke-linejoin="round"/>'
  if(s.board[i]?.locked)svg+='<g transform="translate(-21 6)" pointer-events="none"><circle r="11" fill="#12312d" stroke="#61e9c2" stroke-width="2"/><path d="M-4 -1v-3a4 4 0 0 1 8 0v3" stroke="#76f5d3" stroke-width="2" fill="none"/><rect x="-6" y="-1" width="12" height="9" rx="2" fill="#76f5d3"/></g>'
  badges.forEach((m,j)=>{
   svg+='<g class="useMedal" pointer-events="none" transform="translate('+(j?19:-23)+' '+(j?14:5)+')"><circle r="15" fill="#191422" stroke="#e0acff" stroke-width="2.5" '+(m.optional?'stroke-dasharray="4 3"':'')+'/><image x="-13" y="-13" width="26" height="26" href="'+medalPath(m.item)+'"/></g>'
  })
  if(order?.kind==='queen'&&c?.id==='architect'&&active.has(i))svg+=text(0,26,'跳過','bossHint')
  if(order?.kind==='queen'&&c?.id==='access')svg+=text(0,26,'先開','bossHint')
  if(order?.kind==='architect'&&c?.id==='architect')svg+=text(0,26,'去打','bossHint')
  if(bad)svg+=text(-19,4,'?','tier')
  svg+='</g>'
 }
 svg+=text(653,159,'↗ 女王 E1','marker')+text(155,536,'入口 E9 ↗','marker')
 html('#board',svg)
 const hint=()=>$('#hint').textContent=o.field&&!p?'看一下 '+cardLabel(s.hand[o.field.index])+'，遊戲有亮就點一下，多點了再點一次。':o.console?'點遊戲允許的空格，可複選。已標記 '+o.slots.length+' 格。':p&&preview?'在遊戲放好，再點右邊那一步打勾。':'左下是入口，右上是女王。點格子能改房間，按右鍵能清空。'
 hint()
 $('#board').querySelectorAll('.cell').forEach(g=>{
  const i=+g.dataset.i
  g.onmouseenter=()=>$('#hint').textContent=coord(i)+'　'+label(b[i])+g.dataset.detail+(b[i]&&!active.has(i)?'・未接通':'')+(p?.leaves.includes(i)?'・可以幫忙保路的房間':'')+(p?.ideal.find(z=>z[0]===i)?'・目標 '+zh[p.ideal.find(z=>z[0]===i)[1]]:'')
  g.onmouseleave=hint
  g.onclick=()=>{
   if(o.stage==='next')return msg('這是上輪參考圖，請先匯入新盤。')
   if(p&&done)return msg('請先保存已放的步驟，再更改棋盤。')
   if(o.console&&d.uncertain.includes(i))return pick('cell',i)
   if(o.field&&!o.console&&!d.uncertain.length){
    if(s.board[i])return msg('這裡已經有房間。想改房間，先把左邊「遊戲亮格」改成「不指定」。')
    change(()=>{const f=o.field;f.cells=f.cells.includes(i)?f.cells.filter(x=>x!==i):[...f.cells,i];f.kind='manual'})
    return
   }
   if(o.console){if(!o.shotReward)return msg('先在左邊選這張圖裡點亮的獎勵卡。');if(!s.board[i])change(()=>o.slots=o.slots.includes(i)?o.slots.filter(x=>x!==i):[...o.slots,i]);else msg('這裡已經有房間。請點遊戲有亮的空格。')}else pick('cell',i)}
  g.oncontextmenu=e=>{e.preventDefault();if(!done&&i!==76&&o.stage==="plan"&&!o.field)change(()=>{s.board[i]=null;d.uncertain=d.uncertain.filter(x=>x!==i)})}
 })
 $('#source').textContent=(d.sample?'範例 · ':'')+(o.stage==='next'?'上一趟的圖，請貼新圖':p&&preview?'照建議放完的樣子':'目前棋盤')
 $('#toggle').disabled=!p;$('#toggle').textContent=preview?'看原本的圖':'看放好後的圖'
}
const dlg=$('#edit')
function modal(title,body){
 dlg.innerHTML='<div class="row"><h2>'+title+'</h2><button id="close">關閉 ×</button></div>'+body
 on('#close',()=>dlg.close());dlg.showModal()
}
function pick(kind,i){
 const {s,o}=d,cell=kind==='cell',med=kind==='inventory',reward=kind==='rewards',old=s.board[i]
 const ids=med?[...Object.keys(medallions).filter(k=>k!=='add'),...medallionRooms.map(id=>'add:'+id)]:reward?restricted:cell?i===76?['path']:Object.keys(rooms).filter(x=>x!=='sacrificial'):offered
 let items=ids.flatMap(id=>id==='path'?paths.filter(m=>i!==76||m&4).map(m=>tile(id,1,m)):[med?id:tile(id,minimum(id))])
 modal(cell?coord(i)+'　'+label(old):med?'加入聖徽':reward?'遊戲讓你選哪些獎勵房？':'加入一張手牌',
 (cell?'<div class="choiceRow">階級 <select id="tier">'+[1,2,3,4].map(t=>'<option '+(old?.t===t?'selected':'')+'>'+t+'</option>').join('')+'</select>　<label><input id="conv" type="checkbox" '+(old?.converted?'checked':'')+'> 坍塌轉成的道路</label>　<label><input id="lock" type="checkbox" '+(old?.locked?'checked':'')+'> 已保護</label></div>':med?'<p>照聖徽的「增加房間」文字選房型。尚未拿到的先別加。</p>':reward?'<p>按圖示加房間，再點遊戲有亮的空格。也可以直接載入獎勵圖。</p>':'<p>箭頭指向可以接路的方向。</p>')+
 '<div class="choices">'+items.map((c,j)=>'<button data-choice="'+j+'" class="'+(cell&&old?.id===c.id&&old.mask===c.mask?'sel':'')+'">'+(med?medal(c)+medalName(c):(c.id==='path'?pathIcon(c.mask):img(c.id))+(kind==='hand'?cardLabel(c):reward?offerName(c.id):label(c)))+'</button>').join('')+(cell&&i!==76?'<button data-choice="-1">清空這格</button>':'')+'</div>')
 dlg.querySelectorAll('[data-choice]').forEach(btn=>btn.onclick=()=>{
  const c=items[+btn.dataset.choice]||null
  change(()=>{
   if(cell){
    if(c){
     c.t=Math.min(rooms[c.id].max,Math.max(minimum(c.id),+$('#tier').value))
     if(c.id==='path'&&i!==76)c.converted=$('#conv').checked
     if($('#lock').checked)c.locked=true
    }
    s.board[i]=c;d.uncertain=d.uncertain.filter(x=>x!==i)
    if(o.console){o.slots=[];delete o.shotReward;delete o.shotIndex}
   }else if(reward){
    o.rewards.push(c.id)
    if(o.rewards.length===1){o.shotIndex=0;o.shotReward=c.id}
   }
   else s[kind].push(c)
  });dlg.close()
 })
}
function tray(kind,title,list,max){
 return '<div class="row"><h3>'+title+' · '+list.length+'</h3><button data-add="'+kind+'" '+(list.length>=max?'disabled':'')+'>＋ 加入</button></div><div class="tray">'+list.map((c,i)=>'<button title="點一下移除" data-cut="'+kind+':'+i+'"><b>'+(i+1)+'</b>'+(kind==='inventory'?medal(c)+medalName(c):kind==='rewards'?img(c)+offerName(c):(c.id==='path'?pathIcon(c.mask):img(c.id))+cardLabel(c))+' ×</button>').join('')+'</div>'
}
function rewardControls(o){
 const options=o.rewards.map((id,i)=>'<option value="'+i+'" '+(o.shotIndex===i?'selected':'')+'>第 '+(i+1)+' 張 '+offerName(id)+'</option>').join('')
 return '<div class="verify"><label>遊戲選中的獎勵卡<select id="rewardPick"><option value="">先選一張</option>'+options+'</select></label><p>只算這張牌。換牌後要重新標亮格或貼圖。已標 '+o.slots.length+' 格。</p></div>'
}
function fieldControls(s,o){
 if(!s.hand.length||o.console)return ''
 const f=o.field
 const c=f?s.hand[f.index]:null
 const mismatches=c?.id==='path'?f.cells.filter(i=>!pathSource(s.board,i,c).length):[]
 return '<div class="verify"><b>遊戲亮格</b><select id="fieldPick"><option value="">不指定，讓程式先算</option>'+
 s.hand.map((c,i)=>'<option value="'+i+'" '+(f?.index===i?'selected':'')+'>第 '+(i+1)+' 張 '+cardLabel(c)+'</option>').join('')+'</select>'+
 (f?'<p>第一步用這張。點棋盤可以改亮格。<br>'+(f.cells.length?f.cells.map(coord).join('、'):'點遊戲裡有亮的空格')+'</p>':'')+
 (c?.id==='path'?'<button id="correctPath">'+pathIcon(c.mask)+' 修正這張路徑方向</button>':'')+
 (mismatches.length?'<p>方向或道路來源不符 '+mismatches.map(coord).join('、')+'。看看箭頭有沒有接到舊路。</p>':'')+
 (o.denied?.length?'<button id="clearDenied">重新考慮之前放不了的格子 × '+o.denied.length+'</button>':'')+'</div>'
}
function orderBox(order){
 if(!order)return ''
 if(order.canExit)return '<section class="runOrder quickExit" data-boss="skip" role="status">'+
  '<div class="exitLabel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H4v16h6M9 12h12m-5-5 5 5-5 5"/></svg>速刷女王 · 兩隻王都打不到</div>'+
  '<b>'+esc(order.title)+'</b><strong>不用清怪，也不用清完房間。</strong>'+
  '<p>'+esc(order.steps)+'</p><ol><li>進場後，直接從入口出去。</li><li>回遊戲主控台按「關閉神廟」。</li></ol>'+
  '<small>關廟仍可能塌房。想拿聖徽就先去刷。</small>'+
  '<button type="button" class="accent" id="closeRound">已在遊戲關廟 → 下一輪</button></section>'
 return '<div class="runOrder" data-boss="'+order.kind+'" role="status"><b>'+esc(order.title)+'</b>'+esc(order.steps)+
 (['queen','architect'].includes(order.kind)?'<small>不用全清。門鎖著就看門上提示，先清附近普通房，約一半再試。</small>':'')+'</div>'
}
function stagePanel(){
 const {o,s}=d,wait=o.stage==='next',run=o.stage==='run',loot=o.stage==='loot'
 const order=activeOrder(d)
 const rewardUpload=o.console||order?.kind==='architect'
 $('#upload').textContent=rewardUpload?'＋ 載入建築師獎勵截圖':wait?'＋ 載入本輪新截圖':'＋ 載入遊戲截圖'
 const stages=['plan','run',...(s.rush?['reward']:[]),'loot']
 const index=wait?0:stages.indexOf(o.stage)
 const stageList=stages.map((stage,j)=>'<span class="'+(j===index?'current':j<index?'past':'')+'">'+(j+1)+' '+(wait&&j===0?'等待新盤':phaseNames[stage])+'</span>').join('<i>›</i>')
 const button=(id,t,primary=false)=>'<button id="'+id+'" class="'+(primary?'accent':'')+'">'+t+'</button>'
 const canFinish=!wait&&(run||loot||o.console||s.hand.length||s.board.some(c=>c&&c.id!=='path'))
 const skipBoss=order?.kind==='queen'||p?.order?.kind==='queen'
 html('#round','<div class="track"><strong>第 '+o.round+' 輪</strong>'+stageList+'</div><div class="phaseBtns">'+
 (wait?button('nextShot','載入新截圖並分析',true):s.rush&&!loot&&!skipBoss&&!order?.canExit?button('rewardShot',o.console?'換一張獎勵圖':run&&rewardUpload?'下一階段 · 載入獎勵截圖':'打完建築師，貼獎勵圖',rewardUpload):'')+
 ((run&&!order?.canExit&&order?.kind!=='wait')||o.console?button('goLoot',o.console?'已選完，去領獎':'下一階段 · 領獎',!rewardUpload):'')+
 (canFinish?button('finish','這輪結束 → 下一輪',loot||order?.canExit):'')+'</div>')
 if($('#rewardShot'))on('#rewardShot',()=>$('#rewardFile').click())
 if($('#nextShot'))on('#nextShot',()=>$('#shot').click())
 if($('#goLoot'))on('#goLoot',()=>{
   if(o.console&&done)return msg('先在右側保存已打勾的獎勵，再領獎。')
   const go=()=>change(()=>{s.hand=[];o.recommended=o.console?'architect':order?.kind;transition(o,'loot');d.notes=order?.kind==='queen'?d.notes:[]})
   if(!o.console)return go()
   modal('已經選完獎勵了嗎？','<p>會清除還沒保存的候選房與亮格。若有放房，請先回去打勾並保存。</p><button id="skipRewards">已確認，去領獎</button>')
   on('#skipRewards',()=>{dlg.close();go()})
 })
 if($('#finish'))on('#finish',()=>{
   const expected=o.console?'architect':order?.kind||o.recommended||p?.order?.kind||'skip'
   const bossPick=s.rush?'<label>這趟實際打了誰？ <select id="actualBoss">'+[['skip','只修路，沒打王'],['architect','建築師'],['queen','女王']].map(([v,t])=>'<option value="'+v+'" '+(expected===v?'selected':'')+'>'+t+'</option>').join('')+'</select></label><p>照遊戲結果選，打完女王才重新計算趟數。</p>':''
   modal(order?.canExit?'已在遊戲按「關閉神廟」了嗎？':'已離開第 '+o.round+' 輪神廟？','<p>清除手牌、候選房和亮格，保留盤面供下輪對照。'+(o.openRecorded?'本輪已登記過開廟，不重複扣次數。':'會記一次開廟。若有使用善堤比聖徽，請先在棋盤上方登記。')+'</p>'+
    (done||o.console||o.stage==='plan'?'<p class="warning">尚未保存的步驟會清除，請先確認遊戲內已完成本輪。</p>':'')+
    bossPick+'<button class="accent" id="endRound">已離場，開始第 '+(o.round+1)+' 輪</button>')
   on('#endRound',()=>{const result=$('#actualBoss')?.value||'skip';if(!d.sample&&o.stage!=='next')track(o.mode,s.rush?result:'farm');dlg.close();change(()=>{finishRound(d,result);delete o.recommended})})
 })
 $('#form').hidden=wait||loot
 if(run&&order?.canExit)$('#form').hidden=true
 if(run)$('#form').querySelectorAll(':scope > :not(label:has(#console))').forEach(el=>el.style.display='none')
 $('#action').hidden=wait||run||loot
}
function render(){
 const {s,o}=d
 s.rush=o.mode!=='snake';s.snake=!s.rush
 html('#modes',Object.entries(modes).map(([k,v])=>'<button data-mode="'+k+'" class="'+(k===o.mode?'sel':'')+'">'+v+'</button>').join(''))
 $('#undo').disabled=!hist.length
 const num=(id,t,min,max)=>'<label><input type="number" min="'+min+'" max="'+max+'" id="'+id+'" value="'+o[id]+'">'+t+'</label>'
 const ck=(id,t,v)=>'<label><input type="checkbox" id="'+id+'" '+(v?'checked':'')+'> '+t+'</label>'
 const select=(key,title,items,show)=>'<label>'+title+' <select id="'+key+'">'+items.map(id=>'<option value="'+id+'" '+(o[key]===id?'selected':'')+'>'+show(id)+'</option>').join('')+'</select></label>'
 html('#form',(s.rush?ck('console','建築師已擊敗，選獎勵格',o.console):'')+
 (o.console?tray('rewards','可選的獎勵房',o.rewards,16)+rewardControls(o)+num('limit','還能放幾間',1,6)+'<p>看遊戲還能放幾間。亮格有漏就點一下，多了再點一次。</p>':tray('hand','房間手牌',s.hand,12)+fieldControls(s,o)+tray('inventory','已持有聖徽',s.inventory,6)+'<button id="commander" '+(s.inventory.length>=6?'disabled':'')+'>＋ 烏爾摩堤聖徽・指揮官</button>'+select('target','想找的聖徽',['add','lock','extra','reroll','upgrade','reward','waystone'],medalName))+
 '<hr style="border:0;border-top:1px solid var(--line);margin:16px 0">'+num('level','神廟區域等級',1,100)+(s.rush&&!o.console?num('buffer','岔路想留幾間房',4,12):'')+
 ck('atlasReady','已點滿 36 點神廟天賦',s.atlasReady)+(!s.atlasReady?ck('progress','已點「超凡進展」',s.progress)+ck('prerogative','已點「皇家特權」',s.prerogative):'')+'<p class="tiny">等級、天賦請手動確認。點手牌或聖徽可移除。</p>')
 if($('#commander'))on('#commander',()=>change(()=>s.inventory.push('add:commander')))
 if($('#correctPath'))on('#correctPath',()=>{
  const f=o.field
  modal('對照遊戲，選這張牌的形狀','<p>保留手牌位置與已標亮格。箭頭指向卡片開口。</p><div class="choices">'+paths.map(m=>'<button data-mask="'+m+'" class="'+(m===s.hand[f.index].mask?'sel':'')+'">'+pathIcon(m)+dir(m)+'</button>').join('')+'</div>')
  dlg.querySelectorAll('[data-mask]').forEach(btn=>btn.onclick=()=>{
   const c=tile('path',1,+btn.dataset.mask)
   change(()=>{s.hand[f.index]=c;o.field={...f,shape:shape(c)}})
   dlg.close()
  })
 })
 if($('#clearDenied'))on('#clearDenied',()=>change(()=>{delete o.denied}))
 if($('#rewardPick'))$('#rewardPick').onchange=e=>change(()=>{
  const v=e.target.value
  o.slots=[];delete o.shotIndex;delete o.shotReward
  if(v!==''){o.shotIndex=+v;o.shotReward=o.rewards[+v]}
 })
 $('#form').querySelectorAll('select:not(#fieldPick):not(#rewardPick)').forEach(el=>el.onchange=()=>change(()=>{o[el.id]=el.value}))
 if($('#fieldPick'))$('#fieldPick').onchange=e=>change(()=>{
   const index=e.target.value
   if(index==='')delete o.field
   else o.field={index:+index,shape:shape(s.hand[+index]),cells:[],kind:'manual'}
 })
 $('#form').querySelectorAll('input').forEach(el=>el.onchange=()=>change(()=>{
  if(el.type==='number')o[el.id]=Math.min(+el.max,Math.max(+el.min,Math.round(+el.value)))
  else if(el.id==='console'){transition(o,el.checked?'reward':'plan');d.notes=[]}
  else s[el.id]=el.checked
 }))
 document.querySelectorAll('[data-mode]').forEach(el=>el.onclick=()=>change(()=>{o.mode=el.dataset.mode;if(o.console&&o.mode==='snake')transition(o,'plan')}))
 document.querySelectorAll('[data-add]').forEach(el=>el.onclick=()=>pick(el.dataset.add))
 document.querySelectorAll('[data-cut]').forEach(el=>el.onclick=()=>change(()=>{const [k,j]=el.dataset.cut.split(':');(k==='rewards'?o:s)[k].splice(+j,1);if(k==='rewards'){o.slots=[];delete o.shotIndex;delete o.shotReward}}))
 html('#action',d.uncertain.length?'<div class="error">請點紅格逐一核對，還有 '+d.uncertain.length+' 格。<br>'+d.uncertain.map(coord).join('、')+'</div>':
 '<label><input id="check" type="checkbox" '+(confirmed||d.sample?'checked':'')+'> '+(d.sample?'這是練習用的圖':'房間、牌、路的方向和等級都看過了')+'</label><button class="accent" id="solve" '+(confirmed||d.sample?'':'disabled')+'>幫我算怎麼放</button>')
 if($('#check')){$('#check').onchange=e=>{confirmed=e.target.checked;$('#solve').disabled=!confirmed};on('#solve',solve)}
 stagePanel();board();output()
}
function output(){
 const {s,o}=d
 // Editing a different hand midway would silently discard ticks. Keep
 // upload and explicit save/reject actions available instead.
 for(const name of ['#form','#modes'])$(name).inert=!!done
 if(!p){
 const accessible=reachable(s.board)
 const atRisk=[...accessible].filter(i=>restricted.includes(s.board[i]?.id)&&s.board[i].id!=='access')
 const reminders=['run','loot'].includes(o.stage)&&atRisk.length?['離場會變不穩定，能進去就先領獎 '+atRisk.map(coord).join('、')]:[]
 const body=[...reminders,...d.notes].map(t=>'<p class="warning">'+esc(t)+'</p>').join('')
 const problem=audit(d)
 if(o.stage==='next'){html('#output','<h3>第 '+o.round+' 輪 · 請貼新截圖</h3><p>'+esc(problem)+'</p><p>在遊戲開啟神廟主控台，按 Ctrl + Alt + F8，圖會自己進來。</p>');return}
 if(o.stage==='run'){
  const target=activeOrder(d)
  if(target.canExit){
   html('#output',orderBox(target))
   on('#closeRound',()=>$('#finish').click())
   return
  }
  if(target.kind==='wait'){html('#output',orderBox(target)+body);return}
  html('#output',orderBox(target)+body+'<div class="box">'+(target.kind==='architect'?'打完建築師後，開獎勵台、點一張候選房讓可放位置亮起，再貼圖。':'離場後，按上方「這輪結束 → 下一輪」。')+'</div>');return
 }
 if(o.stage==='loot'){html('#output','<h3>領完獎再離場</h3>'+body+'<p>確認寶箱和掉落都拿了。離開神廟後，按上方「這輪結束 → 下一輪」。</p>');return}
 if(o.console||o.review||d.uncertain.length){
   html('#output','<h3>'+(o.console?'建築師獎勵':'核對這張圖')+'</h3>'+body+(problem?'<div class="warning">'+esc(problem)+'</div>':'')+
    (o.console?'<p>遊戲選一張候選房，讓左邊選項和中間亮格都看得到，再按 Ctrl + Alt + F8。</p>':'')+'<p>都看過了就按「幫我算怎麼放」。</p>');return
 }
 const intro={
  road:'想速刷女王，先用這條。中間被房間擋住時，工具會找旁邊能接的路。',
  rush:'想先打到王就選這條。工具會把能接通的一般房間也算進去。',
  snake:'作者說養房的判斷還會出錯，暫時不建議用。想把房間串起來升階才選這條。先點滿 36 點神廟天賦，養房時跳過兩隻王。'
 }[o.mode]
 const start=d.sample
  ? '<div class="warning">這是練習盤。按「幫我算怎麼放」試一次，貼上遊戲截圖就能換回自己的盤。</div>'
  : '<section class="firstSteps"><h3>一開始蓋亂了？沒關係</h3>'+
    '<p>先別按「新盤」。貼上現在的棋盤，跟著 AI 指引，一次放一張就好。</p>'+
    '<ol><li>選一張牌，讓能放的格子亮起來，再截整張圖。</li>'+
    '<li>貼圖後先核對問號和箭頭。從第 1 步開始，有亮才放，放好才打勾。</li>'+
    '<li>下一趟再貼新圖。路塌了，就從剩下的路接著修。</li></ol>'+
    '<button type="button" id="repairHelp">看修路教學 →</button></section>'
 html('#output','<h3>'+modes[o.mode]+'</h3><p>'+intro+'</p>'+body+start)
 if($('#repairHelp'))on('#repairHelp',()=>{
  document.querySelector('[data-tab="guide"]').click()
 })

 return}
 const a=p.actions,current=a[done]
 const checked=!!o.field&&done===0
 const reject=!o.console&&current?.card
 const control=reject?'<div class="verify '+(checked?'green':'')+'">'+
 '<div class="fieldNow">'+(current.card.id==='path'?pathIcon(current.card.mask):img(current.card.id))+
 '<div><b>'+current.via+'　'+current.text+' → '+coord(current.i)+'</b><br>'+
 (checked?'第一步符合你選的亮格':'看遊戲，這格有亮才放')+(current.card.id==='path'?'<br>'+esc(current.why):'')+'</div></div>'+
 (current.returnLeg?'<button id="skipPrep">不幫下趟鋪路了，儲存已放的房間</button>':'')+
 '<button id="reject">這格放不了，換一格</button>'+
 (!current.card.source?'<button id="markNow">'+(done?'保留已放，核對下一張':checked?'重新標記這張牌':'手動選這張牌能放哪裡')+'</button>':'')+'</div>':''
 html('#output',orderBox(p.order)+(p.order&&p.order.kind!=='wait'?'':'<h3 class="big">'+p.goal+'</h3>')+'<p>'+(o.console?'獎勵 '+a.length+' 間':p.finished?'都放好了':'這趟放 '+p.count+' 張')+'　·　'+(s.rush?'岔路尾端有 '+p.leaves.length+' 間':'能走到 '+reachable(p.board).size+' / 81')+'</p>'+
 (p.order?.kind==='queen'?'<p>先開鑰匙，再打女王。只有遊戲亮起的格子才能放。</p>':'')+
 p.warnings.map(t=>'<div class="warning">'+esc(t)+'</div>').join('')+
 control+'<div class="steps">'+a.map((m,n)=>{const badge=p.analysis.marks?.find(x=>!x.optional&&x.i===m.i&&(m.card?.source===x.n+1||m.via==='聖徽 '+(x.n+1)));return '<button data-step="'+n+'" class="'+(n<done?'done':n===done?'sel':'')+'"><i>'+(n<done?'✓':n+1)+'</i><b>'+coord(m.i)+'</b>'+(badge?medal(badge.item):m.card?.id==='path'?pathIcon(m.card.mask):'')+'<span>'+esc(m.text)+'<small>'+m.via+' · '+m.why+'</small></span></button>'}).join('')+'</div>'+
 (done?'<p>已勾 '+done+' 步。請先保存，或點已勾步驟取消，再改左側資料或切換路線。</p>':'')+
 (a.length?'<p>'+(o.console?'想繼續放，請保存這間，點下一張卡再貼圖。':'照編號放。看牌的圖案和箭頭，遊戲沒亮就停。')+'在遊戲放好才打勾。</p>':'')+
 (!o.console&&done>0&&(done<a.length||p.blocked)?'<button id="keepPrefix">保存已放的 '+done+' 步，留在建造</button>':'')+
 (o.console&&done>0&&done<o.limit?'<button id="partial">保存這間，換下一張獎勵圖</button>':'')+
 ((a.length||p.finished)&&!p.blocked?'<div class="actions"><button class="accent" id="commit" '+(done===a.length?'':'disabled')+'>已經放好 → '+(o.console?(o.limit>done?'不放其他房，去領獎':'領獎'):'下一階段')+'</button></div>':'')+
 (p.unused.length&&!o.console&&(p.count||p.redraw||p.finished)?'<p>'+(p.redraw?'等待重骰':p.finished?'剩下的牌不用放':p.unused.length===s.hand.length?'用加房聖徽，保留手牌':'這趟先不用的牌')+'　'+p.unused.join('、')+'</p>':'')+
 '<div class="box"><h3>'+(o.console?'建築師選項排序':'聖徽與順路房間')+'</h3>'+[...p.analysis.notes,...(p.analysis.choices||[])].map((t,i)=>'<p>'+(!o.console&&s.inventory[i]?medal(s.inventory[i]):'')+esc(t)+'</p>').join('')+
 (o.console?'':'<details><summary>各房可能掉落 · '+p.analysis.rows.length+' 間</summary><p>有 ★ 的房間可能掉你想找的聖徽。實際掉什麼看天賦和運氣。</p>'+p.analysis.rows.map(t=>'<p>'+esc(t)+'</p>').join('')+'</details>')+'</div>'+
 '<div class="call">'+esc(p.tip)+'</div>'+p.notes.filter(t=>!t.startsWith('試蓋結果')&&!t.startsWith('已經比過')&&!t.startsWith('路接好')).map(t=>'<p>'+esc(t)+'</p>').join('')+
 '<p class="tiny">離開後哪裡會塌沒辦法預知。下趟記得貼新圖。</p>')
 const light=i=>{$('#board').querySelectorAll('.lit').forEach(x=>x.classList.remove('lit'));$('#board [data-i="'+i+'"]')?.classList.add('lit')}
 $('#output').querySelectorAll('[data-step]').forEach(el=>{
  const n=+el.dataset.step;el.onmouseenter=()=>light(a[n].i)
  el.onclick=()=>{if(n>done)return msg('請先完成前面的放置。');if(!d.sample&&!o.console&&n===done&&a[n].card&&!a[n]._logged){track(o.mode,'placed');a[n]._logged=true}
   done=n===done?n+1:n;output()}
 })
 light(a[done]?.i)
 function refreshFirst(mark){
  if(!mark&&!d.sample&&!o.console)track(o.mode,'blocked')
  const card=current.card
  const prefix=completedPrefix(s,p,done)
  const index=current.index-a.slice(0,done).filter(m=>m.card&&!m.card.source&&m.index<current.index).length
  change(()=>{
   Object.assign(s,prefix)
   if(mark){
    o.field={index,shape:shape(card),cells:[],kind:'manual'}
    if(done)delete o.denied
   }else{
    o.denied=[...(done?[]:o.denied||[]),{shape:shape(card),i:current.i}]
    if(done)delete o.field
    else if(o.field)o.field.cells=o.field.cells.filter(i=>i!==current.i)
   }
   d.notes=[(done?'保留已打勾的 '+done+' 步，剩餘手牌已重新編號。':'')+(mark?'請標出這張牌在遊戲中的亮格。':'已排除 '+cardLabel(card)+' 在 '+coord(current.i)+' 的放置。')]
  })
  if(!mark&&(!o.field||o.field.cells.length)&&!audit(d)){
   confirmed=true;$('#check').checked=true;$('#solve').disabled=false;solve()
  }
 }
 if($('#keepPrefix'))on('#keepPrefix',()=>change(()=>{
  Object.assign(s,completedPrefix(s,p,done))
  delete o.field;delete o.denied
  d.notes=['只保存已打勾的 '+done+' 步，剩餘手牌已重新編號。請核對遊戲或貼一張新圖。']
 }))
 if($('#skipPrep'))on('#skipPrep',()=>change(()=>{
  const placed=completedPrefix(s,p,done)
  s.board=placed.board;s.inventory=placed.inventory;s.hand=[]
  transition(o,'run')
  o.recommended=runOrder(s.board,s.rush).kind
  d.notes=['已放的房間存好了。下趟的路以後再鋪。']
 }))
 if($('#reject'))on('#reject',()=>refreshFirst(false))
 if($('#markNow'))on('#markNow',()=>refreshFirst(true))
 if($('#partial'))on('#partial',()=>change(()=>{
  const placed=a.slice(0,done)
  for(const m of placed)s.board[m.i]=p.board[m.i]
  o.rewards=o.rewards.filter((_,i)=>!placed.some(m=>m.index===i))
  o.limit-=done;o.slots=[];o.placed=true;delete o.shotReward;delete o.shotIndex
  d.notes=['已放的房間存好了。點下一張獎勵卡，再貼新圖。']
 }))
 if($('#commit'))on('#commit',()=>change(()=>{
  s.board=p.board;s.inventory=s.inventory.filter((_,i)=>!p.spend.includes(i))
  s.hand=[]
  const reward=o.console
  transition(o,reward?'loot':'run')
  o.recommended=reward?'architect':p.order?.kind
  if(p.safety)o.savedSafety=p.safety.messages
  d.notes=reward||p.order?.kind==='queen'?[p.tip]:['已存好。拿完東西再走，下趟記得貼新圖。']
 }))
}
// 遊戲畫面上的標示（F10）：讀圖、算好，再把每一步的位置和圖示交給主程式去畫
let solved=null,solveErr=''
const T1={path:'路徑',garrison:'衛兵所',commander:'指揮官之室',armoury:'倉庫',smithy:'青銅工坊',spymaster:'情報大師書房',synth:'義肢研究室',surgeon:'手術病房',golem:'工坊',alchemy:'靈魂密室',thaumaturge:'奇術師實驗室',corruption:'緋紅大廳',sacrifice:'獻祭祭壇',generator:'發電機房',vault:'密封密庫',access:'皇家通道室'}
const wait=()=>new Promise(r=>{if(!worker)return r();solved=()=>{solved=null;r()}})
const pics={}
async function pic(src){return pics[src]??=await (async()=>{try{const b=await createImageBitmap(await (await fetch(src)).blob()),c=new OffscreenCanvas(56,56);c.getContext('2d').drawImage(b,0,0,56,56);const f=await c.convertToBlob(),r=new FileReader();return await new Promise(k=>{r.onload=()=>k(r.result);r.readAsDataURL(f)})}catch{return ''}})()}
// 一輪一份計畫：第一次按 F10 算好就鎖住，之後每按一次只核對「放了沒、放對沒」。放錯格或那格放不了才重新規劃
window.liveShot=async file=>{
 if(busy)return {problem:'busy'}
 document.querySelectorAll('dialog[open]').forEach(x=>x.close())
 solveErr=''
 const old=d.o.lock?.key===lockKey(d.o)?d.o.lock:null
 const r=await ingest(file,false,true)
 if(r?.problem==='pick')return {...r,reward:true,rw:{access:r.access,offer:r.offer,placed:[],loot:[]}}
 if(!r||r.problem)return r||{problem:'error'}
 const geo=r.geo
 // 打完建築師：必放的鑰匙房、可放可不放的獎勵房、領獎、離開
 const rewardInfo=()=>{const b=d.s.board,a=reachable(b);return {access:b.some(c=>c?.id==='access'),offer:d.o.rewards.includes('access'),placed:b.flatMap((c,i)=>c&&c.id!=='access'&&restricted.includes(c.id)&&!d.o.rw.base.includes(i)?[offerName(c.id)]:[]),loot:b.flatMap((c,i)=>c&&c.id!=='access'&&restricted.includes(c.id)&&a.has(i)?[offerName(c.id)]:[])}}
 if(r.inTemple&&d.o.rw?.round===d.o.round)return {geo,reward:true,rw:rewardInfo(),cur:null}
 if(r.reward&&d.o.rw?.round!==d.o.round){d.o.rw={round:d.o.round,base:d.s.board.flatMap((c,i)=>c&&c.id!=='access'&&restricted.includes(c.id)?[i]:[])};save()}
 if(r.reward&&d.o.rewards.includes('access')&&d.o.shotReward!=='access'){await wait();return {problem:'access',geo,cards:[d.o.rewards.indexOf('access')],rw:rewardInfo(),reward:true}}
 if(r.inTemple){const t=activeOrder(d);return {run:true,geo,order:t&&{kind:t.canExit?'exit':t.kind,title:t.title,steps:t.steps}}}
 await wait()
 const same=old&&!r.reward&&old.key===lockKey(d.o) // 還在同一輪
 const now=same?lockDone(old,d.s.board,d.s.inventory):[]
 const ok=now.flatMap((v,k)=>v&&!old.seen[k]?[old.steps[k]]:[]).map(x=>({i:x.i,name:x.name}))
 const off=same?lockOff(old,d.s.board).map(i=>({i,name:T1[d.s.board[i].id]||zh[d.s.board[i].id]})):[]
 // 選著的牌沒有亮在建議的格子：換一格再算
 let swapped=0
 for(let n=0;n<8&&p?.actions.length&&!r.reward&&geo.guess>=0&&geo.cells.length;n++){
  const a=p.actions[0],c=d.s.hand[geo.guess]
  if(!c||!a.card||a.card.source||shape(c)!==shape(a.card)||geo.cells.includes(a.i))break
  change(()=>{d.o.denied=[...(d.o.denied||[]),{shape:shape(c),i:a.i}]})
  swapped++;autoAnalyze();await wait()
 }
 if(!p)return {problem:'solve',msg:solveErr||audit(d),geo}
 const steps=p.actions.map(a=>{
  const id=a.card?.id,src=a.card?.source,item=a.card?(src?d.s.inventory[src-1]:null):d.s.inventory[a.medalIndex]
  return {i:a.i,...(id?{id}:{}),...(item?{item}:{}),...(src?{src:1}:{}),name:item?medalName(item).split('・').join('：'):r.reward?offerName(id):T1[id]||zh[id]||a.text,mask:id==='path'?a.card.mask:0,from:item?(src?src-1:a.medalIndex):a.index}
 })
 if(p.tipLock&&!r.reward&&!p.kept&&!(same&&old.steps.some((x,k)=>now[k]&&x.item==='lock'&&x.i===p.tipLock.i)))steps.push({i:p.tipLock.i,item:'lock',opt:1,name:medalName('lock').split('・').join('：'),mask:0,from:p.tipLock.n})
 const re=!r.reward&&p.redraw?{i:76,item:'reroll',opt:1,re:1,why:p.why,name:'用聖徽重骰手牌',mask:0,from:d.s.inventory.indexOf('reroll')}:null
 if(re)steps.push(re)
 let list=steps.map(x=>({...x,done:false})),event='start'
 const carry=same?old.steps.filter((_,k)=>now[k]).map(x=>({...x,fixed:true})):[] // 重新規劃時，做完的步驟留在清單上
 if(!r.reward&&(!p.redraw||steps.length>1)){
  if(p.kept){
   const L=d.o.lock;L.seen=lockDone(L,d.s.board,d.s.inventory);list=L.steps.map((x,k)=>({...x,done:L.seen[k]}));event=ok.length?'ok':'wait'
  }else if(steps.length){
   const inv={};for(const v of d.s.inventory)inv[v]=(inv[v]||0)+1
   d.o.lock={key:lockKey(d.o),base:d.s.board.flatMap((c,i)=>c?[i]:[]),inv,seen:[...carry.map(()=>true),...steps.map(()=>false)],steps:[...carry,...steps.map(({from,...x})=>x)]}
   list=[...carry.map(x=>({...x,done:true})),...list]
   if(same)event=off.length?'off':swapped?'swap':old.steps.some((x,k)=>x.re&&now[k])?'rerolled':'replan'
  }else if(same){event=off.length?'off':'ok';old.seen=now}
  save()
 }
 for(const x of list)x.img=x.item?await pic(medalPath(x.item)):x.id!=='path'&&artwork[x.id]?await pic('./assets/'+artwork[x.id]+'.webp'):''
 const t=p.order,todo=list.find(x=>!x.done),cur=steps[0]?{...todo,from:steps[0].from}:todo?.opt?{...todo,from:d.s.inventory.indexOf(todo.item)}:null
 const live=reachable(p.board),loot=p.board.flatMap((c,i)=>c&&c.id!=='access'&&restricted.includes(c.id)&&live.has(i)?[offerName(c.id)]:[])
 return {geo,loot,rw:r.reward?rewardInfo():null,optional:!!p.optional,nearKey:!!p.nearKey,holds:!!p.holds,cur,list,event,ok,off,finished:!!p.finished,left:r.reward||p.redraw?[]:p.unused.map(n=>d.s.hand[n-1]).filter(Boolean).map(c=>T1[c.id]||zh[c.id]),why:p.why,reward:!!r.reward,redraw:!!p.redraw,blocked:!!p.blocked,order:t&&{kind:t.kind,title:t.title,steps:t.steps},goal:p.goal,tip:p.tip,warn:p.warnings.filter(t=>!/[A-I][1-9]/.test(t)).slice(0,1),bridge:p.cycle?.bridge??null}
}
function solve(){
 if(!$('#check')?.checked||!['plan','reward'].includes(d.o.stage)||d.uncertain.length)return
 if(done)return msg('已經有打勾的步驟。請先保存進度，或直接貼遊戲目前的截圖。')
 const issue=audit({...d,o:{...d.o,review:''}})
 if(issue){html('#output','<div class="error">'+esc(issue)+'</div>');return}
 if(d.o.review){delete d.o.review;save()}
 worker?.terminate();worker=new Worker('./solve.js',{type:'module'})
 const w=worker;$('#solve').disabled=true;html('#output','<div class="call">正在找路，檢查每張牌能放哪裡…</div>')
 const end=err=>{if(worker!==w)return;w.terminate();worker=null;$('#solve').disabled=false
  if(err){p=null;solveErr=err;stagePanel();board();html('#output','<div class="error">'+esc(err)+'</div>');solved?.();return}
 done=0;preview=true;stagePanel();board();output();solved?.()}
 w.onmessage=e=>{
  if(worker!==w)return
  p=e.data.result
  if(p&&!e.data.error&&!d.sample){
   track(d.o.mode,d.o.console?'reward':'plans')
   if(!d.o.console&&p.blocked)track(d.o.mode,'stalled')
  }
  end(e.data.error)
 }
 w.onerror=e=>end('計算中止，請重新載入。'+(e.message||''))
 w.postMessage({s:d.s,o:d.o})
 setTimeout(()=>{if(worker===w)end('這次算太久了。看看有沒有多加的牌，再試一次。')},25000)
}
function autoAnalyze(){
 if(audit(d)||!$('#check')||!['plan','reward'].includes(d.o.stage))return
 confirmed=true
 $('#check').checked=true
 solve()
}
async function ingest(file,forceReward=false,live=false){
 if(!file||busy||document.querySelector('dialog[open]'))return
 const {o,s}=d
 let reward=!live&&(forceReward||o.console||(o.stage==='run'&&s.rush&&runOrder(s.board,true).kind==='architect'))
 busy=true
 try{
 const old=d.sample?initial():s
 let result
 do{
  result=await importShot(file,old,reward,s.rush,live?s.rush:!o.console&&!forceReward&&s.rush&&o.stage!=='loot',live)
  if(result?.retry)file=result.retry
 }while(result?.retry)
 if(!result||result.problem)return result
 if(d.s!==s||d.o!==o)return
 reward=!!result.reward
 const incoming=result.patch
 if(live){const cap=atlasRules(s).cap;incoming.board=incoming.board.map(c=>c&&c.t>cap&&c.id!=='path'?{...c,t:cap}:c)} // 階級看錯不該擋住放牌
 // 手牌變多代表已經是下一趟：先把上一趟收掉，趟數才會對
 if(live&&!reward&&!result.inTemple&&!d.sample&&((['run','loot'].includes(o.stage)||o.stage==='reward'&&incoming.hand.length)||(o.stage==='plan'&&o.lastShot&&incoming.hand.length>s.hand.length)))change(()=>{finishRound(d,o.recommended||'skip');delete o.recommended})
 if(result.inTemple){
  change(()=>{
   if(d.sample){const mode=d.o.mode;d=fresh();d.o.mode=mode;d.s.rush=mode!=='snake';d.s.snake=!d.s.rush}
   Object.assign(d.s,incoming)
   transition(d.o,'run')
   delete d.o.savedSafety
   delete d.o.compare
   d.uncertain=result.uncertain
   d.notes=[]
   d.o.recommended=activeOrder(d).kind
  })
  return result
 }
 const changes=boardDiff(old.board,incoming.board)
 const reviews=[result.review].filter(Boolean)
 if(!reward&&!d.sample&&o.stage==='next'&&o.lastShot?.key!==fieldKey(incoming)){logCollapse({before:old.board,after:incoming.board,locks:o.locks,dim:result.uncertain,mode:o.mode,last:o.lastBoss,n:o.round-1});delete o.locks}
 const notes=result.notes.slice()
 if(reward){
  const checkedBoard=!d.sample&&(o.stage==='run'||o.placed)
  if(checkedBoard&&changes.length){
   reviews.push('與剛保存的棋盤不同，請先比對 '+changes.map(coord).join('、')+'。')
  }
  if(o.placed&&result.reward.limit!==o.limit)reviews.push('上次記錄還能放 '+o.limit+' 間，請核對剩餘次數。')
  if(result.reward.limit>result.reward.rewards.length)reviews.push('剩餘次數比候選房多，請核對有沒有漏卡。')
  notes.unshift('讀到 '+result.reward.rewards.length+' 張候選房、'+result.reward.slots.length+' 個亮格，剩餘 '+result.reward.limit+' 次。')
 }else{
  if(o.stage==='next'){
   const lost=changes.filter(i=>old.board[i]&&!incoming.board[i]&&old.board[i].id!=='architect')
   const roads=changes.filter(i=>old.board[i]?.id==='path'&&incoming.board[i]?.id!=='path')
   const converted=changes.filter(i=>old.board[i]&&old.board[i].id!=='path'&&incoming.board[i]?.id==='path')
   const architect=incoming.board.findIndex(c=>c?.id==='architect')
   notes.unshift('跟上一趟比，有 '+changes.length+' 格變了。'+(roads.length?'原來的路不見了，先看 '+roads.map(coord).join('、')+'。':'')+(converted.length?'房間變成路 '+converted.map(coord).join('、')+'，別從這裡接新路。':'')+(lost.length?'空出來的格子有 '+lost.map(coord).join('、')+'。':'')+(architect>=0?'建築師在 '+coord(architect)+'。':'請留意建築師位置。'))
  }
  if(o.lastShot&&o.lastShot.round<o.round&&o.lastShot.key===fieldKey(incoming))reviews.push('棋盤和手牌跟上輪截圖相同，請確認貼的是本輪新圖。')
 }
 change(()=>{
  if(d.sample){const mode=d.o.mode;d=fresh();d.o.mode=mode;d.s.rush=mode!=='snake';d.s.snake=!d.s.rush}
  const opt=d.o
  if(!reward&&!d.sample&&opt.stage==='plan'&&opt.lastShot?.round===opt.round&&incoming.hand.length<s.hand.length&&incoming.board.some((c,i)=>c&&!old.board[i]))opt.began=opt.round // 這輪已經放過牌
  const keepPlaced=opt.placed
  const fromNext=opt.stage==='next'
  transition(opt,reward?'reward':'plan')
  if(fromNext&&!reward)opt.compare=notes[0]
  if(!reward)delete opt.recommended
  delete opt.savedSafety
  Object.assign(d.s,incoming)
  if(reward){
   opt.recommended='architect'
   Object.assign(opt,result.reward)
   if(keepPlaced)opt.placed=true
  }else{
   if(result.field)opt.field=result.field
   opt.lastShot={round:opt.round,key:fieldKey(incoming)}
  }
  if(reviews.length&&!live)opt.review=reviews.join(' ')
  d.uncertain=result.uncertain;d.notes=notes
 })
 autoAnalyze()
 return result
 }catch(e){if(live)return {problem:'error'};msg('這張圖看不清楚。請貼完整遊戲截圖，或直接點棋盤加房間。')}finally{busy=false}
}
$('#rewardFile').onchange=e=>{ingest(e.target.files[0],true);e.target.value=''}
on('#upload',()=>$('#shot').click())
$('#shot').onchange=e=>{ingest(e.target.files[0]);e.target.value=''}
document.addEventListener('paste',e=>{if(!$('#build').hidden&&e.clipboardData.files.length)ingest(e.clipboardData.files[0])})
document.ondragover=e=>e.preventDefault()
document.ondrop=e=>{e.preventDefault();if(!$('#build').hidden)ingest(e.dataTransfer.files[0])}
on('#toggle',()=>{preview=!preview;board()})
on('#sample',()=>change(example));on('#new',()=>change(()=>d=fresh()))
on('#undo',()=>{if(hist.length){worker?.terminate();worker=null;d=JSON.parse(hist.pop());p=null;done=0;preview=true;confirmed=false;save();render()}})
on('#more',()=>{
 modal('棋盤備份','<p>棋盤會自動保存在這台電腦。換電腦前請匯出。要接續舊版棋盤，按「載入備份」選擇 JSON。</p><div class="actions"><button id="export">匯出棋盤 JSON</button><button id="load">載入備份</button></div>')
 on('#load',()=>{dlg.close();$('#backup').click()})
 on('#export',()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([pack()],{type:'application/json'}));a.download='Temple-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500);dlg.close()})
})
$('#backup').onchange=async e=>{try{const next=read(await e.target.files[0].text());change(()=>d=next)}catch{msg('備份格式錯誤。')}e.target.value=''}
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{
 document.querySelectorAll('[data-tab]').forEach(t=>{t.classList.toggle('sel',t===b);$('#'+t.dataset.tab).hidden=t!==b})
 if(b.dataset.tab==='totals'){html('#totals','<div id="tallies"></div><div id="falls"></div>');showStats($('#tallies'));showCollapse($('#falls'))}
 if(b.dataset.tab==='guide')window.scrollTo(0,0)
 if(b.dataset.tab==='profits')ledger($('#profits'))
})
if(location.hash==='#manual'){
 $('#drop p').innerHTML='快捷鍵被占用。請按 <kbd>Win + Shift + S</kbd><br>框住整個遊戲，再回來按 <kbd>Ctrl V</kbd>'
}
html('#guide',guide)
render()
document.head.insertAdjacentHTML('beforeend','<style>#form label{display:flow-root}#form label:has(input[type=number]){line-height:31px}#form label input[type=number]{height:31px}.steps button:hover{border-color:#73e0c1}</style>')

document.title="神廟規劃"
