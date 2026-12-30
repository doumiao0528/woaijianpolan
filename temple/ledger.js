const tracks = ['速刷女王', '長期養房', '祭祀']
const fields = ['minutes','crystals','cost','cash','sales','jackpot']
const target = 100
const storageKey = 'temple.earn.v1'
const pretty = n => n.toLocaleString('zh-TW', {maximumFractionDigits:2})
const fmtTime = ms => [Math.floor(ms/3600000), Math.floor(ms/60000)%60, Math.floor(ms/1000)%60].map(n=>String(n).padStart(2,'0')).join(':')

function totals(rows) {
  const minutes = rows.reduce((s,r)=>s+r.minutes,0)
  const crystals = rows.reduce((s,r)=>s+r.crystals,0)
  const regular = rows.reduce((s,r)=>s+r.cash+r.sales-r.cost,0)
  const profit = regular + rows.reduce((s,r)=>s+r.jackpot,0)
  const rate = n => minutes ? n*60/minutes : null
  const goal = target*minutes/60
  return {minutes, crystals, regular, profit, rate:rate(profit), baseRate:rate(regular), goal,
    shortfall:Math.max(0,goal-profit), gap:Math.max(0,goal-regular)}
}

export function ledger(root) {
  if (root.querySelector('.ld-tracks')) return
  root.classList.add('ledger')
  root.innerHTML = `
    <div class="ld-top">
      <h2>刷圖收益</h2>
      <button type="button" data-act="export">匯出全部 CSV</button>
    </div>
    <div class="ld-tracks" aria-label="選擇記錄玩法"></div>
    <div class="ld-goal"></div>
    <form class="ld-panel">
      <div class="ld-head">
        <h3></h3>
        <div class="ld-timer">
          <time>00:00:00</time>
          <button type="button" data-act="start">開始計時</button>
          <button type="button" data-act="zero">歸零</button>
        </div>
      </div>
      <div class="ld-grid">
        <label>這趟花幾分鐘<input required name="minutes" type="number" step="any" min="0.001" placeholder="含跑圖、充能"></label>
        <label>用了幾顆水晶<input name="crystals" type="number" min="0" step="1" placeholder="0"></label>
        <label>總成本（D）<input name="cost" type="number" step="any" min="0" placeholder="碑牌、換界石"></label>
        <label>通貨收入（D）<input name="cash" type="number" step="any" min="0" placeholder="0"></label>
        <label>其他物品賣了多少（D）<input name="sales" type="number" step="any" min="0" placeholder="0"></label>
        <label>大獎賣了多少（D）<input name="jackpot" type="number" step="any" min="0" placeholder="0"></label>
      </div>
      <p>從刷水晶開始計時，領完獎按暫停。大獎只填在大獎那格。還沒賣掉的先不算。</p>
      <div class="ld-head">
        <output></output>
        <div>
          <button type="button" data-act="cancel" hidden>取消</button>
          <button class="ld-primary" type="submit">記下這輪</button>
        </div>
      </div>
    </form>
    <div class="ld-alert" role="status"></div>
    <div class="ld-panel">
      <div class="ld-head"><h3 class="ld-log"></h3><span class="ld-totals"></span></div>
      <div class="ld-scroll"></div>
    </div>`
  const el = sel=>root.querySelector(sel)
  const act = id=>el('[data-act="'+id+'"]')
  const form = el('form')
  const input = name=>form.elements.namedItem(name)
  const note = msg=>{el('.ld-alert').textContent=msg}
  let mode=0, edit=-1, rows=[], stored='', locked=false, started=0, elapsed=0
  try {
    stored=localStorage.getItem(storageKey)||''
    const data=stored ? JSON.parse(stored) : []
    if(!Array.isArray(data)||!data.every(r=>r && Number.isInteger(r.mode)&&tracks[r.mode]&&Number.isFinite(r.at)&&r.minutes>0&&fields.every(k=>Number.isFinite(r[k])&&r[k]>=0))) throw Error()
    rows=data
  } catch {
    locked=true
    note('無法讀取本機紀錄，本次只保留在頁面中，請匯出 CSV。')
  }
  function save(next) {
    if (!locked) {
      try {
        if((localStorage.getItem(storageKey)||'')!==stored) {
          note('另一個視窗已變更紀錄，請重新整理頁面再編輯。')
          return false
        }
        const json=JSON.stringify(next)
        localStorage.setItem(storageKey,json)
        stored=json
      } catch {
        locked=true
        note('儲存空間不足或無法存取。這次資料只留在頁面，請匯出 CSV。')
      }
    }
    rows=next
    return true
  }
  const read=()=>Object.fromEntries(fields.map(k=>[k,Number(input(k).value)]))
  const selected=()=>rows.filter(r=>r.mode===mode)
  function estimate(){
    const r=read()
    const t=totals([r])
    el('output').textContent=t.minutes>0 ? '這趟淨賺 '+pretty(t.profit)+' D　這趟目標 '+pretty(t.goal)+' D' : '先填分鐘，查看這輪要賺多少。'
  }
  const rate=n=>n==null?'—':pretty(n)
  function render(){
    el('.ld-tracks').innerHTML=tracks.map((label,i)=>{
      const hits=rows.filter(r=>r.mode===i)
      const t=totals(hits)
      return `<button type="button" data-mode="${i}" aria-pressed="${i===mode}">${label} · ${hits.length} 輪
        <strong>${rate(t.rate)} <small>D/時</small></strong>
        <span>扣除大獎　${rate(t.baseRate)} D/時</span></button>`
    }).join('')
    const hits=selected(), t=totals(hits)
    const gap=n=>n>1e-8?'還差 '+pretty(n)+' D':'已達標'
    el('.ld-goal').innerHTML=`<b>目標 ${target} D/時</b>　${hits.length?'累計 '+pretty(t.minutes)+' 分需淨賺 '+pretty(t.goal)+' D　含大獎'+gap(t.shortfall)+'　扣除大獎'+gap(t.gap):'先記一趟，就能看一小時賺多少。'}`
    el('.ld-log').textContent=tracks[mode]+'紀錄'
    el('.ld-totals').textContent='合計 '+pretty(t.crystals)+' 顆水晶　淨利 '+pretty(t.profit)+' D'
    el('.ld-scroll').innerHTML=hits.length?`<table><thead><tr>
      <th>日期</th><th>分鐘</th><th>水晶</th><th>成本 D</th><th>通貨 D</th><th>已售 D</th><th>大獎 D</th><th>淨利 D</th><th>操作</th>
      </tr></thead><tbody>${rows.map((r,i)=>r.mode!==mode?'':`<tr>
      <td>${new Date(r.at).toLocaleDateString('zh-TW')}</td>${fields.map(k=>'<td>'+pretty(r[k])+'</td>').join('')}
      <td>${pretty(totals([r]).profit)}</td><td><button type="button" data-edit="${i}">編輯</button> <button type="button" data-remove="${i}">刪除</button></td></tr>`).join('')}</tbody></table>`:'<p>尚無紀錄。時薪以累計淨利除以總時數計算，會計入每輪準備時間。</p>'
    el('form h3').textContent=tracks[mode]+(edit<0?' · 新增一輪':' · 編輯紀錄')
    act('cancel').hidden=edit<0
    el('.ld-primary').textContent=edit<0?'記下這輪':'儲存修改'
    act('export').disabled=!rows.length
    input('crystals').disabled=mode===2
    el('.ld-timer').hidden=edit>=0
    estimate()
  }
  const now=()=>elapsed+(started ? Math.max(0,Date.now()-started):0)
  let ticker
  function timer(){
    clearInterval(ticker)
    const display=()=>{el('time').textContent=fmtTime(now())}
    display()
    if(started) ticker=setInterval(display,500)
    act('start').textContent=started?'暫停並填入':elapsed?'繼續計時':'開始計時'
    input('minutes').readOnly=!!started
    el('.ld-primary').disabled=!!started
  }
  function reset(){
    form.reset(); started=elapsed=0; edit=-1; timer(); render()
  }
  function canReset(){
    return !(started||elapsed||edit>=0||fields.some(k=>input(k).value))||confirm('要放棄目前未儲存的內容與計時嗎？')
  }
  act('start').onclick=()=>{
    if(started){
      elapsed=now(); started=0
      input('minutes').value=Math.max(0.001,elapsed/60000).toFixed(3)
      estimate()
    } else started=Date.now()
    timer()
  }
  act('zero').onclick=()=>{
    if((started||elapsed||input('minutes').value)&&!confirm('要將計時和分鐘歸零嗎？')) return
    started=elapsed=0; input('minutes').value=''; timer(); estimate()
  }
  act('cancel').onclick=reset
  form.oninput=estimate
  form.onsubmit=e=>{
    e.preventDefault()
    if(started||!form.reportValidity()) return
    const row={mode,at:edit>=0?rows[edit].at:Date.now(),...read()}
    if(save(edit>=0?rows.map((r,i)=>i===edit?row:r):[row,...rows])) reset()
  }
  root.addEventListener('click',e=>{
    const b=e.target.closest('button')
    if(!b) return
    const d=b.dataset
    if(d.mode!=null&&mode!==+d.mode&&canReset()){mode=+d.mode; reset()}
    if(d.edit!=null&&canReset()){
      reset(); edit=+d.edit
      fields.forEach(k=>input(k).value=rows[edit][k])
      render(); input('minutes').focus()
    }
    if(d.remove!=null&&confirm('刪除此輪紀錄？')){
      const index=+d.remove
      if(!save(rows.filter((_,i)=>i!==index))) return
      if(index===edit) reset()
      else {if(edit>index) edit--;render()}
    }
  })
  act('export').onclick=()=>{
    const header='時間 UTC,玩法,分鐘,水晶,成本 D,通貨 D,已售 D,大獎 D,淨利 D,時薪 D,不含大獎時薪 D'
    const lines=rows.map(r=>{
      const t=totals([r])
      return [new Date(r.at).toISOString(),tracks[r.mode],...fields.map(k=>r[k]),t.profit.toFixed(4),t.rate.toFixed(4),t.baseRate.toFixed(4)].join(',')
    })
    const url=URL.createObjectURL(new Blob(['\uFEFF'+[header,...lines].join('\r\n')],{type:'text/csv;charset=utf-8'}))
    const a=document.createElement('a');a.href=url;a.download='神廟收益.csv';a.click()
    setTimeout(()=>URL.revokeObjectURL(url),5000)
  }
  render()
}
