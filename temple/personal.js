// Private local counters only. No requests, user identifiers, or screenshots.
const key='vaal.offline.totals.1'
const modes={road:'中線速刷',rush:'最短路',snake:'長期養房'}
const names={plans:'試算',stalled:'需要重骰或沒位置',reward:'獎勵試算',placed:'放置打勾',blocked:'回報放不了',skip:'沒打王',architect:'建築師',queen:'女王',farm:'養房結算'}
const empty=()=>Object.fromEntries(Object.keys(names).map(k=>[k,0]))
const blank=()=>({road:empty(),rush:empty(),snake:empty(),found:0,miss:0})
let data=blank(),temporary=false
try{
 const old=JSON.parse(localStorage.getItem(key)||'null')
 const valid=n=>Number.isSafeInteger(n)&&n>=0
 if(old&&valid(old.found)&&valid(old.miss)&&Object.keys(modes).every(m=>Object.keys(names).every(k=>valid(old[m]?.[k]))))data=old
}catch{temporary=true}
function save(){
 try{localStorage.setItem(key,JSON.stringify(data))}catch{temporary=true}
}
export function track(mode,id){
 if(!Object.hasOwn(modes,mode)||!Object.hasOwn(names,id))return
 data[mode][id]++
 save()
}
export function scan(ok){data[ok?'found':'miss']++;save()}
const rate=(a,b)=>b?Math.round(a*1000/b)/10+'%':'—'
const trips=r=>r.queen+r.skip+r.architect+r.farm
export function showStats(el){
 const total=empty()
 for(const m of Object.keys(modes))for(const k of Object.keys(names))total[k]+=data[m][k]
 const n=trips(total),count=data.found+data.miss
 const top=[['已結算',n+' 趟'],['打了女王',total.queen+' 次'],['平均每次女王',total.queen?((n-total.farm)/total.queen).toFixed(2)+' 趟':'—'],['棋盤定位成功',rate(data.found,count)]]
 const head=['路線','試算','獎勵試算','已結算','建築師','女王','放不了','放不了比例']
 const rows=Object.entries(modes).map(([m,title])=>{
   const r=data[m]
   return [title,r.plans,r.reward,trips(r),m==='snake'?'—':r.architect,m==='snake'?'—':r.queen,r.blocked,rate(r.blocked,r.blocked+r.placed)]
 })
 el.innerHTML='<article class="statsBox"><div class="row"><h2>我的神廟紀錄</h2><button id="outTotals">匯出 CSV</button></div>'+
  (temporary?'<p class="warning">目前無法儲存，請先匯出紀錄。</p>':'')+
  '<div class="totals">'+top.map(([name,value])=>'<div>'+name+'<strong>'+value+'</strong></div>').join('')+'</div>'+
  '<table><thead><tr>'+head.map(v=>'<th>'+v+'</th>').join('')+'</tr></thead><tbody>'+
  rows.map(row=>'<tr>'+row.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+
  '<p>定位成功 '+data.found+' 次，找不到棋盤 '+data.miss+' 次。找到棋盤後，仍要核對手牌與亮格。</p>'+
  '<p>一般試算中有 '+total.stalled+' 次建議重骰或沒有位置。放不了比例以打勾與回報放不了的總次數計算。</p>'+
  '<p>只有本機紀錄。平均趟數用速刷總趟數除以女王次數，含尚未完成的循環。試用範例不計入，重算與重拍會另計，復原不回扣。</p></article>'
 el.querySelector('#outTotals').onclick=()=>{
  const lines=[['路線',...Object.values(names)],...Object.keys(modes).map(m=>[modes[m],...Object.keys(names).map(k=>data[m][k])]),[],['定位成功','定位失敗'],[data.found,data.miss]]
  const a=document.createElement('a')
  a.download='神廟統計.csv'
  a.href=URL.createObjectURL(new Blob(['\uFEFF'+lines.map(row=>row.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}))
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),6000)
 }
}
