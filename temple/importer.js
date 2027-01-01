import {scan} from './personal.js'
// Offline review dialog for the local Temple Solver screenshot worker.
// The caller receives a patch only on explicit confirmation. Editing the
// draft never changes the planner, history, game, or screenshot on disk.
import {shape,pathIcon} from './field.js'
import { applyCapture } from './capture-state.js'
import { coord, minimum, paths, tile } from './engine.js'
import { rooms, medallionRooms, offered, restricted } from './rooms.js'
import { zh,cardLabel } from './zh.js'
import {offerName} from './zh.js'

const med = {
  lock: '保護房間', upgrade: '房間升階', reroll: '重骰剩餘手牌',
  extra: '額外獎勵房', reward: '重骰獎勵房', waystone: '新增換界石詞綴',
}
const roomName = id => zh[id] || rooms[id]?.name || id
const arrows = mask => ['↗','↘','↙','↖'].filter((_,i) => mask & (1<<i)).join('')
const cardName = card => card
  ? roomName(card.id) + (card.id==='path' ? ' '+arrows(card.mask) : rooms[card.id]?.max>1 ? ' '+(card.t??'?')+' 階' : '')
  : '空格'
const medName = item => item.startsWith('add:') ? '新增 '+roomName(item.slice(4)) : med[item] || item
const hex = (v) => String(v).replace(/[&<>"']/g, c => '&#'+c.charCodeAt(0)+';')
const medals = [...Object.keys(med), ...medallionRooms.map(id => 'add:'+id)]
const choices = (ids, names, selected) => ids.map(id =>
  '<option value="'+hex(id)+'"'+(id===selected?' selected':'')+'>'+hex(names(id))+'</option>').join('')
const handIds = offered.flatMap(id => id==='path' ? paths.map(m=>'path:'+m) : id)
const handName = id => id.startsWith('path:') ? '路徑 '+arrows(Number(id.slice(5))) : (id?cardLabel({id}):'')
const handValue = v => !v ? '' : v.id==='path' ? 'path:'+v.mask : v.id
const cardFrom = v => v.startsWith('path:') ? tile('path',1,Number(v.slice(5))) : tile(v,minimum(v))
const formats = ['image/png','image/jpeg','image/bmp','image/webp','image/avif']
const instructions = '開啟遊戲的神廟建造畫面，讓整座棋盤、左側房間卡與右側聖徽入鏡。移開游標收起提示框，重新截取原尺寸 PNG。'
let closeActive = null

export async function importShot(file, state, consoleMode=false,autoReward=false,allowRun=false,quick=false) {
  closeActive?.()
  return new Promise(resolve => {
    const modal = document.createElement('dialog')
    modal.className = 'ts-shot'
    modal.setAttribute('aria-labelledby','ts-shot-title')
    const $ = s => modal.querySelector(s)
    let worker, url, timer, ended = false
    function stop() {
      clearTimeout(timer)
      worker?.terminate()
      worker = null
    }
    function end(value=null) {
      if (ended) return
      ended = true
      stop()
      if (url) URL.revokeObjectURL(url)
      if (modal.open) modal.close()
      modal.remove()
      closeActive = null
      resolve(value)
    }
    closeActive = () => end()
    modal.addEventListener('cancel', e => {e.preventDefault();end()})
    modal.addEventListener('close', () => end())
    modal.addEventListener('click', e => {
      if (e.target.closest('[data-back]')) end()
    })
    modal.addEventListener('keydown', e => e.stopPropagation())
    modal.addEventListener('paste', e => e.stopPropagation())
    modal.innerHTML = '<header><strong id="ts-shot-title">辨識神廟截圖</strong><button type="button" data-back aria-label="取消匯入">✕</button></header><div class="ts-loading" role="status">正在比對格線、房間圖示與左右兩側卡片…</div><footer><span>圖片只留在這台電腦</span><button type="button" data-back>取消</button></footer>'
    document.body.append(modal)
    modal.showModal()


    const loading=modal.innerHTML
    function fail(msg,data) {
      if (ended) return
      if (quick) return end({problem:data?.blank?'blank':data?'noboard':'error',msg})
      stop()
      const preview=data?.width>0 && data?.height>0
      const manual=preview&&!data.blank
      modal.classList.toggle('ts-wide',preview)
      const tip=manual?'如果下圖是遊戲棋盤，請先點右上方棋盤外的女王頭像。':data?.blank?'請把遊戲切成無邊框視窗，用 Win + Shift + S 框選整個遊戲畫面，再按 Ctrl + V。':instructions
      modal.innerHTML = `<header><strong id="ts-shot-title">尚未匯入，原本的棋盤和卡片已保留</strong><button type="button" data-back aria-label="返回">✕</button></header>
        <div class="ts-error" role="alert">
          <b>${hex(data?.blank?'收到的是黑畫面。':msg)}</b>
          <p id="ts-tip" aria-live="polite">${tip}</p>
          ${preview?'<div id="ts-anchor"><img id="ts-preview" alt="程式收到的截圖" draggable="false"></div>':''}
        </div>
        <footer><span>${preview?'辨識尺寸 '+data.width+' × '+data.height+'　':''}可直接按 Ctrl + V 貼新圖</span>
        <input id="ts-retry" type="file" hidden accept="image/*"><button type="button" id="ts-swap">換一張圖</button><button type="button" data-back>返回</button></footer>`
      function retry(file){if(file)end({retry:file})}
      $('#ts-swap').onclick=()=>$('#ts-retry').click()
      $('#ts-retry').onchange=e=>retry(e.target.files[0])
      modal.onpaste=e=>{e.preventDefault();e.stopPropagation();retry(e.clipboardData?.files[0])}
      modal.ondrop=e=>{e.preventDefault();e.stopPropagation();retry(e.dataTransfer.files[0])}
      $('#ts-swap').focus()
      if(!preview)return
      url ||= URL.createObjectURL(file)
      const img=$('#ts-preview'),frame=$('#ts-anchor')
      frame.style.width='min(100%, '+(data.width*54/data.height)+'vh)'
      img.src=url
      if(!manual)return
      const points=[]
      img.style.cursor='crosshair'
      img.onclick=e=>{
        const r=img.getBoundingClientRect()
        if(!r.width||!r.height)return
        const x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height
        points.push({x,y})
        if(points.length===2)return recognize(points)
        $('.ts-error b').textContent='已標出女王的位置。'
        const pin=document.createElement('span')
        pin.style.left=x*100+'%'
        pin.style.top=y*100+'%'
        frame.append(pin)
        $('#ts-tip').textContent='再點左下方棋盤外的金色圓形入口。'
        const reset=document.createElement('button')
        reset.textContent='重新點選'
        reset.onclick=()=>{points.length=0;pin.remove();$('.ts-error b').textContent='請重新選取兩個位置。';$('#ts-tip').textContent=tip}
        $('#ts-tip').append('　',reset)
      }
    }
    if (!(file instanceof Blob) || !file.size || (file.type && !formats.includes(file.type)))
      return fail('請選擇 PNG、JPEG、WebP、AVIF 或 BMP 圖片。')
    if (file.size>40*1024*1024) return fail('檔案超過 40 MB，請改用遊戲視窗截圖。')
    recognize()
    function recognize(points=null){
      modal.onpaste=modal.ondrop=null
      modal.classList.remove('ts-wide')
      modal.innerHTML=loading
      $('[data-back]').focus()
      try {
        worker = new Worker(new URL('./capture-worker.js',import.meta.url),{type:'module'})
        worker.onerror = e => {e.preventDefault();fail('辨識程式無法啟動。請從附帶的啟動器開啟，並使用新版 Edge 或 Chrome。')}
        worker.onmessageerror = () => fail('無法接收辨識資料。')
        timer = setTimeout(()=>fail('辨識逾時。請只截取一個遊戲視窗。'),45000)
        worker.onmessage = ({data}) => {
          scan(!!data.geometry&&!!data.board&&Object.keys(data.board).length>=48)
          if (ended) return
          stop()
          if (data.error) return fail('無法解碼截圖或載入本機圖示。請檢查程式資料夾是否完整。')
          if (!data.geometry || !data.board || !Object.keys(data.board).length)
            return fail(points?'兩個位置對不上棋盤，請再點一次，或換一張遊戲截圖。':'沒找到棋盤。先看下圖是不是遊戲的神廟主控台。',data)
          if (Object.keys(data.board).length<48)
            return quick?end({problem:'cover'}):fail('可辨識格子不足，請關閉遮住棋盤的面板再截圖。',data)
          try {
            url ||= URL.createObjectURL(file)
            if(data.consoleMode)consoleMode=true
            review(data)
          } catch {
            fail('無法建立預覽。請改用完整截圖。')
          }
        }
        worker.postMessage({file,consoleMode,autoReward,points})
      } catch {
        fail('無法啟動本機辨識。請確認已完整解壓縮，再開啟 TempleGuide.exe。')
      }
    }

    function review(data) {
      const {geometry:g,board,width,height} = data
      const dirty = new Set(data.uncertain??[])
      const missing = new Set()
      const hidden = new Set(data.hidden??[])
      const mismatches = new Set(Object.keys(data.conflicts??{}).map(Number))
      const pathSource = new Set()
      // 打完建築師，圖示會變灰、又被自己的人像蓋住，單看圖認不出來。獎勵台就在建築師房裡，
      // 只要棋盤上別處沒有建築師，人像站的那格就是他；上一張圖有記到位置就再對一次
      if(consoleMode&&data.markers?.length===1){
        const [i]=data.markers,was=state.board.findIndex(c=>c?.id==='architect')
        if(board[i]&&board[i].id!=='architect'&&dirty.has(i)&&(was<0||was===i)&&!Object.values(board).some(c=>c?.id==='architect')){board[i]={id:'architect',t:1};dirty.delete(i)}
      }
      for (let i=0;i<81;i++) {
        const cell = board[i], old = state.board[i]
        if (!Object.hasOwn(board,i)) {
          missing.add(i)
          dirty.add(i)
        }
        if (cell?.id==='path' && i!==76 && old && old.id!=='path') {
          pathSource.add(i)
          dirty.add(i)
        }
        if (mismatches.has(i)) dirty.add(i)
      }
      if (board[76]?.id!=='path'||!(board[76].mask&4)) dirty.add(76)
      const cellAt = i => Object.hasOwn(board,i) ? board[i] : state.board[i]
      const currentPathType = i => cellAt(i)?.converted ?? (state.board[i] && (state.board[i].id!=='path' || state.board[i].converted))
      const pos = i => ({
        x:g.x+((i%9)-Math.floor(i/9))*g.dx,
        y:g.y+((i%9)+Math.floor(i/9))*g.dy,
      })
      modal.classList.add('ts-wide')
      modal.innerHTML = `
        <header><strong id="ts-shot-title">核對神廟截圖</strong><button type="button" data-back aria-label="取消匯入">✕</button></header>
        <div class="ts-body">
          <div class="ts-left">
            <div class="ts-caption"><b id="ts-total"></b><span>點格子可放大、校正</span></div>
            <div class="ts-photo"><img id="ts-pic" alt="本次神廟截圖"><div id="ts-marks"></div></div>
            <div id="ts-pending" aria-live="polite"></div>
            <div id="ts-edit"></div>
          </div>
          <div class="ts-right">
            <div class="ts-hint">看一下 E9 入口、建築師、鑰匙房和箭頭。問號是看不清楚的格子，點一下就能改。</div>
            <div id="ts-greenBox" hidden><b>遊戲亮格 · 只限第一步</b>
              <div id="ts-coords"></div>
              <label>拍圖時點了哪一張牌？ <select id="ts-card"></select></label>
              <p>先看箭頭有沒有讀對。等一下還可以改亮格。</p></div>
            <div id="ts-hand"></div><div id="ts-inventory"></div>
            <div id="ts-status" role="alert"></div>
          </div>
        </div>
        <footer><span>只會改工具裡的圖，不會動遊戲</span><button type="button" data-back>取消</button><button type="button" id="ts-confirm">確認匯入</button></footer>`
      const img = $('#ts-pic')
      img.src = url
      // No hand can also mean a cropped picture. Require an explicit in-temple
      // confirmation, no highlighted placement and all 81 cells accounted for.
      const runChoice=allowRun&&!data.hand?.items?.length&&!data.highlights?.cells?.length
      if(runChoice)consoleMode=false
      const trays = ['hand','inventory']
      let limit=0
      if(consoleMode){
        $('#ts-shot-title').textContent='建築師獎勵 · 核對候選房與亮格'
        $('.ts-hint').innerHTML='<b>遊戲還讓你放幾間？</b><div id="ts-limits">'+[1,2,3,4,5,6].map(n=>'<button type="button" data-limit="'+n+'">'+n+'</button>').join('')+'</div>看遊戲還能放幾間。3 個亮格不一定能放 3 間。右邊的 4/6 是聖徽數量。'
        $('#ts-greenBox').hidden=false
        $('#ts-greenBox').innerHTML='<b>這張獎勵卡可以放的位置</b><div id="ts-coords"></div><label>拍圖時選了哪張？ <select id="ts-card"></select></label><p>請核對金框和亮格。點左圖空格可補選或取消。換卡請重新拍圖。</p>'
        $('#ts-limits').onclick=e=>{
          if(!e.target.dataset.limit)return
          limit=Number(e.target.dataset.limit)
          for(const btn of $('#ts-limits').children)btn.setAttribute('aria-pressed',String(+btn.dataset.limit===limit))
          validate()
        }
      }
      const trayNames = {hand:consoleMode?'獎勵候選房':'房間卡',inventory:'聖徽'}
      let focus = [...dirty][0] ?? 76
      const notes = []
      const lights=new Set(data.highlights?.cells||[])
      const guess=data.highlights?.selected??-1
      const picker=$('#ts-card')
      if(consoleMode||lights.size){
        $('#ts-greenBox').hidden=false
        $('#ts-coords').textContent=[...lights].map(coord).join('、')
        picker.onchange=validate
      }
      for (const key of trays) {
        const tray = data[key]
        const items = tray?.items||[]
        const isHand = key==='hand'
        const opts = isHand ? (consoleMode ? restricted : handIds) : medals
        const warning = []
        if (!tray && consoleMode && isHand) warning.push('沒有讀到獎勵卡。請拍到控制台左側候選房，或返回手動加入。')
        else if (!tray) warning.push('未讀到'+trayNames[key]+'，上次的資料會清掉。回到主畫面後可以自己補。')
        else {
          if (tray.partial) warning.push(trayNames[key]+'可能未拍完整，請核對數量。')
          if (items.some(v=>!v)) warning.push('有問號的卡看不清楚，請幫忙選一下。')
          if (isHand && items.some(c=>c?.id==='sacrificial'))
            warning.push('紅色獻祭卡須先在遊戲內處理，再重新截圖。')
        }
        const holder = $('#ts-'+key)
        holder.innerHTML = '<div class="ts-caption"><b>'+trayNames[key]+' · '+items.length+'</b></div>'+
          (warning.length?'<p class="ts-alert">'+warning.join(' ')+'</p>':'')+
          items.map((item,i)=>{
            const v = isHand ? handValue(item) : item
            const valid = opts.includes(v)
            return '<label class="ts-slot"><span>'+(i+1)+'</span><canvas width="66" height="66" aria-hidden="true"></canvas>'+
              '<select aria-label="'+trayNames[key]+(i+1)+'"'+(valid?'':' class="ts-unread"')+'><option value="">'+(valid?'略過':'？ 未辨識，略過')+'</option>'+
              choices(opts,isHand?(consoleMode?offerName:handName):medName,v)+'</select></label>'
          }).join('')
        holder.querySelectorAll('select').forEach(el=>el.addEventListener('change',()=>{
          // Editing an already-bound slot can change which card owns its highlights.
          if(isHand&&picker?.value===String([...holder.querySelectorAll('select')].indexOf(el)))picker.value=''
          el.classList.toggle('ts-unread',!el.value)
          validate()
        }))
        if (!tray || tray.partial) notes.push(warning[0])
      }

      if(runChoice){
        $('#ts-hand').hidden=true
        $('.ts-hint').innerHTML='<div id="ts-runBox"><b>已經進神廟了嗎？</b><p id="ts-runTip"></p><button type="button" id="ts-run">我已進神廟，看看要打誰</button><p>還在放牌就先別按。請拍到左邊手牌，或在下方選「回建造補牌」。</p></div>'
        $('#ts-run').onclick=()=>{
          const payload=validate()
          if(!payload||dirty.size||$('#ts-run').disabled)return
          end({...payload,inTemple:true})
        }
      }
      function crop(canvas, p, size) {
        if (!p || !img.naturalWidth) return
        const sx = img.naturalWidth/width, sy=img.naturalHeight/height
        const ctx = canvas.getContext('2d')
        ctx.clearRect(0,0,canvas.width,canvas.height)
        ctx.drawImage(img,(p.x-size/2)*sx,(p.y-size/2)*sy,size*sx,size*sy,0,0,canvas.width,canvas.height)
      }
      function crops() {
        for (const key of trays) {
          $('#ts-'+key).querySelectorAll('canvas').forEach((canvas,i)=>{
            const p = data[key]?.positions?.[i]
            crop(canvas,p,p?.size||g.dx*2)
          })
        }
        if ($('#ts-edit canvas')) crop($('#ts-edit canvas'),pos(focus),g.dx*2.6)
      }
      img.onload=crops
      img.onerror=()=>fail('無法顯示截圖預覽。')
      function title(i) {
        return coord(i)+' · '+(missing.has(i)?'保留舊值 · ':'')+cardName(cellAt(i))
      }
      function markers() {
        const count = Array.from({length:81},(_,i)=>cellAt(i)).filter(Boolean).length
        $('#ts-total').textContent = (g.recovery?'重新定位，請核對格子 · ':'')+'已占用 '+count+' 格 · 要確認 '+dirty.size+' 格'
        $('#ts-marks').innerHTML = Array.from({length:81},(_,i)=>{
          const {x,y}=pos(i)
          if (x<0||y<0||x>=width||y>=height) return ''
          const cls = (lights.has(i)?'ts-lit ':'')+(i===focus?'ts-active ':'')+(dirty.has(i)?'ts-flag':'')
          return '<button type="button" data-tile="'+i+'" class="'+cls+'" title="'+hex(title(i))+'" aria-label="'+hex(title(i))+
            '" style="left:'+100*x/width+'%;top:'+100*y/height+'%;width:'+120*g.dx/width+'%;height:'+120*g.dy/height+'%">'+
            (dirty.has(i)?'?':'')+'</button>'
        }).join('')
        $('#ts-pending').innerHTML = dirty.size
          ? '<span>要確認</span>'+[...dirty].map(i=>'<button type="button" data-tile="'+i+'" title="'+hex(title(i))+'">'+coord(i)+'</button>').join('')
          : '<span>沒有問號。再看一次鑰匙房和建築師有沒有認對。</span>'
      }
      function editor(i) {
        focus = i
        markers()
        const el = $('#ts-edit')
        const card = cellAt(i)
        const kind = i===76 ? 'path' : card?.id??''
        const available = i===76 ? ['path'] : ['',...Object.keys(rooms).filter(id=>id!=='sacrificial')]
        const note = hidden.has(i)?'被提示框遮住':missing.has(i)?'未讀到，顯示舊值':mismatches.has(i)?
            '路的方向跟亮格對不上，看看這段路原本是不是房間':pathSource.has(i)?'原本是房間，請檢查道路來源':dirty.has(i)?'這一格有讀對嗎？':''
        el.innerHTML = '<canvas width="192" height="192" aria-label="選取格的原圖"></canvas><div><b>'+coord(i)+'</b> <span class="ts-alert">'+note+'</span>'+
          '<div class="ts-row"><select id="ts-type" aria-label="這格是什麼">'+choices(available,id=>id?roomName(id):'空格',kind)+
          '</select><span id="ts-details"></span></div><button type="button" id="ts-save">確認這一格</button></div>'
        function details() {
          const id = $('#ts-type').value
          const details = $('#ts-details')
          if (id==='path') {
            const values = paths.filter(m=>i!==76||m&4)
            details.innerHTML = '<select id="ts-mask" aria-label="道路方向">'+choices(values,arrows,card?.mask??15)+'</select>'+
              (i===76?'':'<label><input type="checkbox" id="ts-old"'+(currentPathType(i)?' checked':'')+'>這段路是房間塌掉後變的</label>')
          } else if (id && rooms[id].max>1) {
            const tiers = [1,2,3,4].filter(t=>minimum(id)<=t&&t<=rooms[id].max)
            details.innerHTML = '<select id="ts-tier" aria-label="房間等級">'+choices(tiers,t=>t+' 階',card?.t)+'</select>'+
              '<label><input type="checkbox" id="ts-raised"'+(card?.upgraded?' checked':'')+'>用過升階聖徽</label>'
          } else details.textContent = ''
        }
        $('#ts-type').onchange=details
        details()
        crop($('#ts-edit canvas'),pos(i),g.dx*2.6)
        $('#ts-save').onclick=()=>{
          const id = $('#ts-type').value
          const t = Number($('#ts-tier')?.value)||1
          const value = id ? tile(id,t,Number($('#ts-mask')?.value)||15) : null
          if (id==='path'&&i!==76) value.converted = $('#ts-old').checked
          if ($('#ts-raised')&&t>minimum(id)) value.upgraded=$('#ts-raised').checked
          board[i]=value
          if(value)lights.delete(i)
          for (const set of [dirty,missing,mismatches,pathSource,hidden]) set.delete(i)
          editor([...dirty][0]??i)
          validate()
        }
      }
      $('.ts-left').addEventListener('click',e=>{
        const btn = e.target.closest('[data-tile]')
        if (!btn)return
        const i=Number(btn.dataset.tile)
        if(consoleMode && cellAt(i)===null && !dirty.has(i) && i!==76 && !e.shiftKey){
          if(lights.has(i))lights.delete(i)
          else lights.add(i)
          markers()
          validate()
        }else editor(i)
      })
      function validate() {
        const values = key=>Array.from($('#ts-'+key).querySelectorAll('select'),e=>e.value)
        const raw=values('hand')
        const hand=consoleMode?[]:raw.filter(Boolean).map(cardFrom)
        let field=null, pending=false
        const cells=[...lights].filter(i=>cellAt(i)===null&&!dirty.has(i))
        $('#ts-hand').querySelectorAll('.ts-slot').forEach((slot,j)=>{
          const c=raw[j]&&cardFrom(raw[j])
          slot.querySelector('span').innerHTML=(j+1)+(c?.id==='path'?pathIcon(c.mask):'')
        })
        let shotIndex=-1
        if(consoleMode){
          const previous=picker.options.length?picker.value:(guess>=0?String(guess):'')
          picker.innerHTML='<option value="">請選一張獎勵卡</option>'+raw.map((v,j)=>v?
            '<option value="'+j+'">'+(j+1)+' · '+hex(offerName(v))+(guess===j?'（疑似選中）':'')+'</option>':'').join('')
          picker.value=previous
          if(picker.value)shotIndex=raw.slice(0,+picker.value).filter(Boolean).length
          $('#ts-coords').textContent=cells.length?cells.length+' 格 · '+cells.map(coord).join('、'):'沒讀到亮格。請選中獎勵卡重拍，或點左圖補選。'
          pending=!limit||!raw.some(Boolean)||(cells.length>0&&shotIndex<0)
        }else if(lights.size){
          const previous=picker.value
          picker.innerHTML='<option value="">請選一張牌</option>'+raw.map((v,j)=>v?
           '<option value="'+j+'">'+(j+1)+' · '+hex(handName(v))+(guess===j?'（疑似選中）':'')+'</option>':'').join('')+
           '<option value="ignore">先不看亮格，讓程式算</option>'
          picker.value=previous
          pending=!picker.value
          if(!pending&&picker.value!=='ignore'){
            const slot=+picker.value,index=raw.slice(0,slot).filter(Boolean).length
            field={index,shape:shape(hand[index]),cells,kind:'shot'}
          }
          $('#ts-coords').textContent=cells.map(coord).join('、')||'請核對亮格是否為空格'
        }
        const inventory=values('inventory').filter(Boolean)
        const next=applyCapture(state,{board,hand,inventory})
        const count = trays.reduce((s,k)=>s+values(k).filter(x=>!x).length,0)
        const items = [...notes]
        if (count) items.push('已略過 '+count+' 個欄位，編號會改變。請比對圖示與路徑方向。')
        const message = next===state ? '請檢查建築師、鑰匙房有沒有重複，或右邊的卡有沒有讀錯。' :
          (count?'略過 '+count+' 個欄位。':'')+(dirty.size?'將保留 '+dirty.size+' 格要確認，請先修正再規劃。':'')
        $('#ts-status').textContent=message
        $('#ts-confirm').disabled=next===state||pending
        if(pending)$('#ts-status').textContent=consoleMode?(!raw.some(Boolean)?'找不到獎勵房。請確認是打完建築師的畫面。':!limit?'請先點選剩餘次數。':'請核對亮格是左邊哪張獎勵卡的。'):'先選拍圖時點的牌，或選「先不看亮格」。'
        const skipped=count||trays.some(k=>data[k]?.partial)||!data.hand||raw.includes('sacrificial')||(!consoleMode&&!data.inventory)
        const review=skipped?'有卡片或聖徽沒讀完整，請補齊或核對數量。':''
        $('#ts-confirm').textContent=dirty.size||review||consoleMode&&!cells.length?'先存著，等我確認':'確認，幫我算'
        if(runChoice){
          $('#ts-run').disabled=next===state||dirty.size>0||pending
          $('#ts-runTip').textContent=dirty.size
           ? '先核對 '+[...dirty].map(coord).join('、')+'，方向和房間都對就按「確認這一格」。'
           : '已進場就按這裡。不用補手牌。'
          if(dirty.size)$('#ts-status').textContent='看左圖下方，先確認有問號的格子。'
          $('#ts-confirm').textContent='回建造補牌'
        }
        return next===state||pending?null:{field,review,reward:consoleMode?{limit,shotReward:raw.filter(Boolean)[shotIndex]||null,shotIndex,rewards:raw.filter(Boolean),slots:cells}:null,patch:{board:next.board,hand:next.hand,inventory:next.inventory},uncertain:[...dirty],notes:items}
      }
      $('#ts-confirm').onclick=()=>{
        const payload=validate()
        if (payload) end(payload)
      }
      editor(focus)
      crops()
      validate()
      if (quick) {
        // 我愛撿破爛的 F10：讀得完整就直接交回，有看不清楚的就把位置交回去，不自己猜
        const seen=k=>(data[k]?.items||[]).map((item,i)=>({item,...data[k].positions[i]}))
        const geo={g,width,height,hand:seen('hand'),inventory:seen('inventory'),guess,cells:[...lights]}
        for(const i of pathSource)if(!missing.has(i)&&!mismatches.has(i)&&!hidden.has(i)&&!(data.uncertain??[]).includes(i))dirty.delete(i)
        for(const i of data.soft??[])if(!missing.has(i)&&!pathSource.has(i))dirty.delete(i) // 階級不影響能不能放，沿用舊紀錄或最低階
        if(dirty.size)return end({problem:'cells',geo,cells:[...dirty]})
        if((data.hand?.items||[]).some(c=>c?.id==='sacrificial'))return end({problem:'sacrificial',geo})
        const bad=k=>$('#ts-'+k)?[...$('#ts-'+k).querySelectorAll('select')].flatMap((e,i)=>e.value?[]:[i]):[]
        const cards=bad('hand'),meds=consoleMode?[]:bad('inventory')
        if(cards.length||meds.length)return end({problem:'cards',geo,cards,meds})
        if(runChoice){
          const payload=validate()
          if(!payload)return end({problem:'state',geo})
          if(!data.inventory)payload.patch.inventory=state.inventory
          return end({...payload,inTemple:true,geo})
        }
        limit=1
        if(consoleMode&&(guess<0||!lights.size))return end({problem:'pick',geo,access:Object.values(board).some(c=>c?.id==='access'),offer:(data.hand?.items||[]).some(c=>c?.id==='access')})
        if(!consoleMode&&lights.size)picker.value='ignore'
        const payload=validate()
        return end(payload?{...payload,uncertain:[],geo}:{problem:'state',geo})
      }
      $('[data-back]').focus({preventScroll:true})
    }
  })
}
