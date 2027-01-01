// 塌房紀錄：每趟開始讀到新棋盤時，記下上一趟留下的棋盤和現在的差別。只存文字，只留在這台電腦。
import {coord,linked,reachable} from './engine.js'
import {restricted} from './rooms.js'
import {zh} from './zh.js'
const key='vaal.collapse.1',limit=200,boss={queen:'女王',architect:'建築師',skip:'沒打王'}
const short=c=>c?[c.id,c.id==='path'?c.mask:c.t||1,c.converted?1:0].join('.'):''
const long=t=>{if(!t)return null;const [id,n,x]=t.split('.');return id==='path'?{id,t:1,mask:+n,...(x==='1'?{converted:true}:{})}:{id,t:+n,mask:15}}
const pack=b=>b.map(short).join(','),open=t=>t.split(',').map(long)
const good=r=>r&&Number.isFinite(r.at)&&Number.isInteger(r.n)&&[r.a,r.b].every(t=>typeof t==='string'&&/^[\w.,]*$/.test(t)&&t.split(',').length===81&&t.split(',').every(v=>!v||Object.hasOwn(zh,v.split('.')[0])))&&[r.locks,r.dim].every(v=>Array.isArray(v)&&v.every(Number.isInteger))
let list=[],broken=false
try{const old=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(old))list=old.filter(good)}catch{broken=true}
const save=()=>{try{localStorage.setItem(key,JSON.stringify(list))}catch{broken=true}}
export function logCollapse({before,after,locks=[],dim=[],mode,last,n}){
 if(before.every((c,i)=>!c||i===76))return // 上一趟沒有留下棋盤，沒東西可比
 list.push({at:Date.now(),n,mode,last,a:pack(before),b:pack(after),locks,dim})
 list=list.slice(-limit);save()
}
const kinds=['路的尾端','路的中間','房間尾端','房間中間','沒接到路','有保護','限制房']
function read(r){
 const a=open(r.a),b=open(r.b),live=reachable(a),gone=[],turned=[],seen=[]
 a.forEach((c,i)=>{
  if(!c||i===76||c.id==='architect'||r.dim.includes(i))return
  const lost=!b[i]||b[i].id==='architect',road=c.id!=='path'&&b[i]?.id==='path',links=linked(a,i).length
  const kind=restricted.includes(c.id)?6:r.locks.includes(i)?5:!live.has(i)?4:(c.id==='path'?0:2)+(links>1?1:0)
  seen.push([kind,lost||road])
  if(lost)gone.push(i);else if(road)turned.push(i)
 })
 return {a,gone,turned,seen}
}
const say=(a,v)=>v.length?v.map(i=>coord(i)+' '+zh[a[i].id]).join('、'):'沒有'
export function showCollapse(el){
 const all=list.map(read),sum=kinds.map(()=>[0,0]);all.forEach(v=>v.seen.forEach(([k,x])=>{sum[k][0]++;if(x)sum[k][1]++}))
 const lost=all.reduce((t,v)=>t+v.gone.length+v.turned.length,0),day=t=>new Date(t).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
 el.innerHTML='<article class="statsBox"><div class="row"><h2>塌房紀錄</h2><div class="group"><button id="outFall"'+(list.length?'':' disabled')+'>匯出 CSV</button><button id="wipeFall"'+(list.length?'':' disabled')+'>清除</button></div></div>'+
  (broken?'<p class="warning">目前無法儲存塌房紀錄。</p>':'')+
  '<p>'+(list.length?'記了 '+list.length+' 趟，平均每趟塌 '+(lost/list.length).toFixed(1)+' 格。'+(list.length<20?'滿 20 趟再看比例比較準。':''):'還沒有紀錄。照平常那樣打，下一趟開主控台按 F10 就會自動記一筆。')+'</p>'+
  (list.length?'<table class="fall"><thead><tr><th>位置</th><th>看過幾格</th><th>塌掉</th><th>比例</th></tr></thead><tbody>'+kinds.map((k,i)=>'<tr><td>'+k+'</td><td>'+sum[i][0]+'</td><td>'+sum[i][1]+'</td><td>'+(sum[i][0]?Math.round(sum[i][1]*100/sum[i][0])+'%':'—')+'</td></tr>').join('')+'</tbody></table>'+
  '<div class="falls">'+list.map((r,i)=>({r,v:all[i]})).reverse().slice(0,30).map(({r,v})=>'<div><b>第 '+r.n+' 輪</b><span>'+day(r.at)+'　'+(boss[r.last]||'')+'</span><p>塌掉：'+say(v.a,v.gone)+(v.turned.length?'<br>變成路：'+say(v.a,v.turned):'')+(r.dim.length?'<br>沒讀清楚、不算：'+r.dim.map(coord).join('、'):'')+'</p></div>').join('')+'</div>':'')+
  '<p class="quiet">只存格子和房間名稱，不存截圖，最多留 '+limit+' 趟。放完牌進神廟前再按一次 F10，最後放的那幾間才會算進去。</p></article>'
 el.querySelector('#outFall').onclick=()=>{
  const rows=[['時間','輪','上一趟打誰','格子','房間','階級','位置','結果']]
  list.forEach((r,n)=>{const v=all[n];let k=0;v.a.forEach((c,i)=>{if(!c||i===76||c.id==='architect'||r.dim.includes(i))return;const [t]=v.seen[k++];rows.push([new Date(r.at).toLocaleString('sv'),r.n,boss[r.last]||'',coord(i),zh[c.id],c.id==='path'?'':c.t,kinds[t],v.gone.includes(i)?'塌掉':v.turned.includes(i)?'變成路':'還在'])})})
  const a=document.createElement('a');a.download='塌房紀錄.csv';a.href=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(v=>v.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6000)
 }
 const w=el.querySelector('#wipeFall');w.onclick=()=>{if(w.dataset.sure){list=[];save();showCollapse(el)}else{w.dataset.sure=1;w.textContent='再按一次就清掉';w.classList.add('danger');setTimeout(()=>{if(w.isConnected){delete w.dataset.sure;w.textContent='清除';w.classList.remove('danger')}},4000)}}
}
