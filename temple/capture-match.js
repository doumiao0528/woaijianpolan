import { artwork, medallionArt } from './icons.js'
import { minimum } from './engine.js'
import { rooms } from './rooms.js'

export function imageData({ width: w, height: h, data: pixels }) {
  const g = new Float32Array(w * h)
  for (let i = 0, j = 0; i < g.length; i++, j += 4) {
    const light = 0.25 * pixels[j] + 0.6 * pixels[j + 1] + 0.15 * pixels[j + 2]
    g[i] = ((light - 20) * pixels[j + 3]) / 255 + 20
  }
  return { w, h, g, pixels }
}

export async function loadTemplates(readAsset) {
  const entries = [...Object.entries(artwork), ...Object.entries(medallionArt)]
  return Promise.all(
    entries.map(async ([id, file]) => {
      const img = await readAsset('./assets/' + file + '.webp')
      const name = file.replace(/^Icon/, '').replace(/^Medallion/, 'M')
      const kind = id === 'atziri' ? 'anchor' : file.startsWith('Medallion') ? 'medal' : 'room'
      return {
        ...img,
        id,
        kind,
        name,
        pts: sampleIcon(img),
        smoothed: sampleIcon(img, 16, Math.max(1, Math.floor(img.w / 42))),
        color: chroma(img, img.w / 2, img.h / 2, img.w * 0.26),
      }
    }),
  )
}
function chroma(image, x, y, radius) {
  let red = 0,
    blue = 0,
    total = 0
  const { w, pixels } = image
  for (let j = -Math.floor(radius); j <= radius; j++)
    for (let i = -Math.floor(radius); i <= radius; i++) {
      if (i * i + j * j > radius * radius) continue
      const k = (Math.round(y + j) * w + Math.round(x + i)) * 4
      const r = pixels[k],
        g = pixels[k + 1],
        b = pixels[k + 2],
        a = pixels[k + 3]
      red += (r - g) * a
      blue += (b - g) * a
      total += (r + g + b) * a
    }
  return [(red * 3) / Math.max(total, 1), (blue * 3) / Math.max(total, 1)]
}

function sampleIcon(t, n = 16, blur = 0) {
  const points = []
  let mean = 0,
    rms = 0
  for (let v = 0; v < n; v++)
    for (let u = 0; u < n; u++) {
      let x = (u + 0.5) / n - 0.5,
        y = (v + 0.5) / n - 0.5
      if (x * x + y * y > 0.242) continue
      let j = Math.floor(t.w * (x + 0.5)) + Math.floor(t.h * (y + 0.5)) * t.w
      let lv = t.g[j]
      if (blur) {
        let sum = 0
        for (let b = -blur; b <= blur; b++) for (let a = -blur; a <= blur; a++) sum += t.g[j + b * t.w + a]
        lv = sum / (2 * blur + 1) ** 2
      }
      points.push({ x, y, lv })
      mean += lv
    }
  mean /= points.length
  for (let p of points) {
    p.lv -= mean
    rms += p.lv * p.lv
  }
  for (let p of points) p.lv /= Math.sqrt(rms)
  return points
}

function edgeScore(image, points, cx, cy, size) {
  let count = 0,
    sum = 0,
    squared = 0,
    weight = 0,
    norm = 0,
    dot = 0
  for (const p of points) {
    const x = cx + Math.round(p.x * size)
    const y = cy + Math.round(p.y * size)
    if (x < 0 || x >= image.w || y < 0 || y >= image.h) continue
    const light = image.g[y * image.w + x]
    sum += light
    squared += light * light
    weight += p.lv
    norm += p.lv * p.lv
    dot += p.lv * light
    count++
  }
  if (count < points.length * 0.6) return -1
  const contrast = Math.max(20 * count, squared - (sum * sum) / count)
  const energy = norm - (weight * weight) / count
  if (energy < 0.26) return -1
  return (dot - (sum * weight) / count) / Math.sqrt(contrast * energy) - 0.1 * (1 - count / points.length)
}

function scan(s, t, x, y, size) {
  const n = t.pts.length,
    weights = new Float32Array(n),
    offsets = new Int32Array(n)
  const edge = Math.round((size * 15) / 32)
  const right = Math.min(s.w - 1, x[1]),
    bottom = Math.min(s.h - 1, y[1])
  let best = -1,
    bx,
    by
  for (let i = 0; i < n; i++) {
    const p = t.pts[i]
    weights[i] = p.lv
    offsets[i] = Math.round(p.x * size) + s.w * Math.round(p.y * size)
  }
  for (let j = Math.max(0, y[0]); j <= bottom; j++)
    for (let k = Math.max(0, x[0]); k <= right; k++) {
      if (k < edge || j < edge || k + edge >= s.w || j + edge >= s.h) {
        const score = edgeScore(s, t.pts, k, j, size)
        if (score > best) {
          best = score
          bx = k
          by = j
        }
        continue
      }
      const offset = j * s.w + k
      let sum = 0,
        squared = 0,
        dot = 0
      for (let i = 0; i < n; i++) {
        const light = s.g[offsets[i] + offset]
        sum += light
        squared += light * light
        dot += weights[i] * light
      }
      const val = dot / Math.sqrt(Math.max(20 * n, squared - (sum * sum) / n))
      if (val > best) {
        best = val
        bx = k
        by = j
      }
    }
  return [best, bx, by, size]
}
export function bestMatch(s, types, x, y, sizes, rad, color) {
  const ranked = types
    .map((t) => {
      let best = [-1, x, y, 0]
      for (const size of sizes) {
        const r = scan(
          s,
          t,
          [Math.round(x) - rad, Math.round(x) + rad],
          [Math.round(y) - rad, Math.round(y) + rad],
          size,
        )
        if (r[0] > best[0]) best = r
      }
      if (color && t.color)
        best[0] -= Math.min(0.028, 0.08 * Math.hypot(color[0] - t.color[0], color[1] - t.color[1]))
      return [t.name, ...best]
    })
    .sort((a, b) => b[1] - a[1])
  return [...ranked[0], ...(ranked[1]?.slice(0, 2) ?? [null, -1])]
}
function tooltip(image, geometry) {
  const { g, w, h } = image
  const { x, y, dx, dy } = geometry
  const left = Math.max(0, Math.round(x - 12 * dx)),
    right = Math.min(w, Math.round(x + 12 * dx))
  const height = Math.max(2, Math.round(0.08 * dy))
  const top = Math.max(height, Math.round(y - dy))
  const bottom = Math.min(h - height, Math.round(y + 17 * dy))
  const stride = Math.max(1, Math.round(dx / 16))
  for (let row = bottom - 1; row >= top; row--) {
    let start = left,
      misses = 0,
      hits = 0
    for (let col = left; col < right; col += stride) {
      const k = row * w + col
      const shade = g[k]
      if (shade < 15 && Math.abs(g[k - w] - shade) < 4 && g[k + height * w] - shade >= 2) {
        hits++
        misses = 0
        continue
      }
      if (++misses * stride < dx * 0.6 && col + stride < right) continue
      const end = col - misses * stride
      if (end - start > dx * 5 && hits * stride > (end - start) * 0.63) {
        const first = Math.max(1, Math.round(row - dy * 9))
        const last = row - Math.round(dy * 1.85)
        for (let j = first; j < last; j++) {
          let edge = 0,
            samples = 0
          for (let u = start; u < end; u += stride) {
            const idx = j * w + u
            if (g[idx + 2 * w] - g[idx - w] > 6) edge++
            samples++
          }
          if (edge > samples * 0.45) return { left: start, right: end, top: j, bottom: row + height }
        }
      }
      hits = 0
      start = col + stride
      misses = 0
    }
  }
}

// 用過保房聖徽的格子，左下方有一個小鎖頭：上半暖白、下半青藍
function lockMark({ pixels, w, h }, cx, cy, dx, dy) {
  const l = Math.round(cx - 0.31 * dx), r = Math.round(cx - 0.09 * dx), t = Math.round(cy + 0.2 * dy), b = Math.round(cy + 0.5 * dy)
  if (l < 0 || r >= w || t < 0 || b >= h) return false
  let cream = 0, cyan = 0
  for (let y = t; y < b; y++)
    for (let x = l; x < r; x++) {
      const k = (y * w + x) * 4, R = pixels[k], G = pixels[k + 1], B = pixels[k + 2]
      if (R > 170 && G > 170 && B > 110 && R > B + 5) cream++
      else if (B > 150 && B > R + 35 && G > R + 5) cyan++
    }
  const unit = (dx * dx) / 1e4
  return cream > 20 * unit && cyan > 5.5 * unit
}

export function readLayout(image, geometry, templates, readGround, readTier, raisedByMedallion) {
  const board = {},
    uncertain = []
  if (!geometry) return { board: null, uncertain }
  const { x, y, dx, dy } = geometry
  const covered = tooltip(image, geometry)
  const hidden = [], soft = []
  const types = templates
    .filter((t) => t.kind === 'room' && t.id !== 'sacrificial')
    .map((t) => ({ ...t, pts: t.smoothed }))
  const sizes = [0.72, 0.78, 0.84, 0.9, 0.96, 1].map((z) => z * dx)
  const radius = Math.ceil(dx * 0.075)
  for (let i = 0; i < 81; i++) {
    const row = Math.floor(i / 9),
      col = i % 9
    const cx = x + (col - row) * dx,
      cy = y + (col + row) * dy
    if (cx < dx * 0.15 || cy < dy * 0.15 || cx >= image.w - dx * 0.15 || cy >= image.h - dy * 0.15) continue
    const ground = readGround(image, cx, cy, dx, dy)
    const marginX = (ground === undefined ? 0.12 : 0.6) * dx
    const marginY = (ground === undefined ? 0.33 : 0.6) * dy
    if (
      covered &&
      cx > covered.left - marginX &&
      cx < covered.right + marginX &&
      cy > covered.top - marginY &&
      cy < covered.bottom + marginY
    ) {
      hidden.push(i)
      continue
    }
    const clipped = cx < dx * 0.6 || cy < dy * 0.6 || cx >= image.w - dx * 0.6 || cy >= image.h - dy * 0.6
    if (ground !== undefined && (i !== 76 || ground?.mask & 4)) {
      board[i] = ground
      continue
    }
    const color = clipped ? null : chroma(image, cx, cy, dx * 0.21)
    const [name, score, , , , runner, second] = bestMatch(
      image,
      types,
      cx,
      cy,
      sizes,
      radius,
      color,
    )
    if (clipped && (score < 0.61 || score - second < 0.08)) continue
    if (score >= 0.46 && i !== 76) {
      const id = types.find((t) => t.name === name).id
      const level = rooms[id].max > 1 ? readTier(image, cx, cy, dx, dy) : 1
      const tier = level >= minimum(id) && level <= rooms[id].max ? level : null
      board[i] = { id, t: tier }
      if (tier > minimum(id) && raisedByMedallion(image, cx, cy, dx, dy)) board[i].upgraded = true
      // A Legion banner shares its silhouette with a red Garrison banner,
      // and at 1440p/4K the runner-up can be the Transcendent Barracks instead.
      // Require olive fabric and agreement on the numeral at adjacent baselines.
      const legionFlag = id === 'legion' && (runner === 'Garrison' || runner === 'TranscendentBarracks') && color &&
        score >= 0.70 && score - second >= 0.025 &&
        Math.abs(color[0]) < 0.14 && color[1] < -0.20 &&
        (tier === 2 || tier === 3) &&
        [1, -1].some(offset => readTier(image, cx, cy + offset, dx, dy) === tier)
      if (!tier || (score - second < 0.07 && !legionFlag) || score < 0.49) uncertain.push(i)
      if (!tier && (score - second >= 0.07 || legionFlag) && score >= 0.49) soft.push(i) // 房間認得出來，只有階級看不清
    } else uncertain.push(i)
  }
  for (const [i, c] of Object.entries(board))
    if (c && c.id !== 'architect' && +i !== 76 && lockMark(image, x + (i % 9 - Math.floor(i / 9)) * dx, y + (i % 9 + Math.floor(i / 9)) * dy, dx, dy)) c.locked = true
  return { board, uncertain, hidden, soft }
}

// In the reward view a green player marker sometimes covers the middle
// of an icon. Verify the unoccluded sides separately. Never use the
// marker alone as proof of a room or resolve uncertain tier numbers.
export function verifyRewardBoard(image,g,templates,layout){
 if(!g||!layout.board)return
 const types=templates.filter(t=>t.kind==='room'&&t.id!=='sacrificial').map(t=>({...t,pts:t.smoothed}))
 const maskCenter=width=>types.map(t=>{
  const pts=t.pts.filter(p=>Math.abs(p.x)>width||p.y>.24)
  const mean=pts.reduce((s,p)=>s+p.lv,0)/pts.length
  const norm=Math.sqrt(pts.reduce((s,p)=>s+(p.lv-mean)**2,0))||1
  return {...t,pts:pts.map(p=>({...p,lv:(p.lv-mean)/norm}))}
 })
 const edges=maskCenter(.21)
 let sides
 const sizes=[.72,.78,.84,.9,.96,1].map(v=>v*g.dx)
 const unresolved=new Set(layout.uncertain)
 layout.markers=[] // 綠色人像（玩家）站的格子
 for(const [k,c] of Object.entries(layout.board)){
  if(!c||c.id==='path')continue
  const i=+k,x=g.x+(i%9-Math.floor(i/9))*g.dx,y=g.y+(i%9+Math.floor(i/9))*g.dy
  if(x<g.dx||y<g.dy||x+g.dx>=image.w||y+g.dy>=image.h||layout.hidden.includes(i))continue
  const rad=Math.ceil(g.dx*.075)
  let green=0
  for(let a=-rad;a<=rad;a++)for(let b=-rad*4;b<=rad*4;b++){
   const j=4*(Math.round(x+a)+Math.round(y+b)*image.w)
   const [r,v,blue]=[image.pixels[j],image.pixels[j+1],image.pixels[j+2]]
   if(v>110&&v>r+12&&v>blue+26)green++
  }
  const marker=green>g.dx*g.dx*.006
  if(marker)layout.markers.push(i)
  if(!marker&&!unresolved.has(i))continue
  const [outer,score,,,,,other]=bestMatch(image,edges,x,y,sizes,rad)
  const [main,full,,,,runner,second]=bestMatch(image,types,x,y,sizes,rad)
  const id=types.find(t=>t.name===outer)?.id
  // When the avatar covers the centre, the full match may even rank
  // the architect below two unrelated icons. Cross-check a second mask.
  let architectEdges=false
  if(marker&&id==='architect'&&score>.79&&score-other>.14&&full>.55){
   if([main,runner].includes(outer))architectEdges=true
   else{
    sides ||= maskCenter(.14)
    const [name,conf,,,,,next]=bestMatch(image,sides,x,y,sizes,rad)
    architectEdges=name===outer&&conf>.73&&conf-next>.095&&score>.83&&score-other>.19
   }
  }
  if(architectEdges){
   layout.board[i]={id,t:1}
   unresolved.delete(i)
  }else if(!marker&&c.t&&id===c.id&&main===outer&&score>=.74&&score-other>.08&&full>.8&&full-second>.045){
   unresolved.delete(i)
  }else if(marker&&id!==c.id)unresolved.add(i)
 }
 layout.uncertain=[...unresolved]
}
