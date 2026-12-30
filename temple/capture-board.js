import { adj, direction, reachable } from './connections.js'

const pitch = 6 / 7

function diamondFraction({ w, h, pixels }, cx, cy, dx, dy, inner, match) {
  if (cx < dx || cy < dy || cx + dx >= w || cy + dy >= h) return
  let hits = 0
  let samples = 0
  for (let y = Math.ceil(cy - dy); y <= cy + dy; y++) {
    const v = Math.abs(y - cy) / dy
    for (let x = Math.ceil(cx - dx); x <= cx + dx; x++) {
      const d = v + Math.abs(x - cx) / dx
      if (d < inner || d > 1) continue
      const k = 4 * (y * w + x)
      if (match(pixels[k], pixels[k + 1], pixels[k + 2])) hits++
      samples++
    }
  }
  return hits / samples
}

// Inspect the border as well as the fill. Only the user can confirm which
// card owns these highlights. A hover alone must never authorise a move.
export function readHighlights(image,geometry,board,hand,hidden=[],consoleMode=false){
  const cells=[]
  if(!geometry||!board||(!hand&&!consoleMode))return {cells,selected:-1}
  const {x,y,dx,dy}=geometry
  const gold=(r,g,b)=>r>135&&g>90&&b<g*.8
  const selected=(hand?.positions||[]).flatMap(({x,y,size},i)=>
    diamondFraction(image,x,y,size*.64,size*.55,.58,gold)>.05?[i]:[])
  const green=(r,g,b)=>g>=21&&g>r+7&&g>b+7
  for(let i=0;i<81;i++){
    if(board[i]!=null||hidden.includes(i)||(!consoleMode&&!adj[i].some(j=>board[j])))continue
    const cx=x+(i%9-Math.floor(i/9))*dx,cy=y+(i%9+Math.floor(i/9))*dy
    const edge=diamondFraction(image,cx,cy,dx*.99,dy*.99,.71,green)
    const fill=diamondFraction(image,cx,cy,dx*.81,dy*.81,0,green)
    if(edge>.085||fill>.08)cells.push(i)
  }
  return {cells,selected:!hand?.partial&&selected.length===1?selected[0]:-1}
}

export function pathConflicts(image, geometry, board, hand) {
  if (!board || !hand || hand.partial || !hand.items.some((c) => c?.id === 'path')) return {}
  const gold = (r, g, b) => r > 135 && g > 90 && b < g * 0.8
  const selected = hand.positions.flatMap(({ x, y, size }, i) =>
    diamondFraction(image, x, y, size * 0.64, size * 0.55, 0.58, gold) > 0.05 ? [i] : [],
  )
  const card = hand.items[selected[0]]
  if (selected.length !== 1 || card?.id !== 'path') return {}
  const { x, y, dx, dy } = geometry
  const active = reachable(board)
  const green = (r, g, b) => g > r + 6 && g > b + 7
  const blocked = {}
  let highlighted = 0
  for (let i = 0; i < 81; i++) {
    if (board[i] !== null) continue
    const cx = x + ((i % 9) - Math.floor(i / 9)) * dx
    const cy = y + ((i % 9) + Math.floor(i / 9)) * dy
    const color = diamondFraction(image, cx, cy, dx * 0.94, dy * 0.94, 0, green)
    const sources = adj[i].filter((j) => active.has(j) && board[j].id === 'path' && card.mask & direction(i, j))
    if (color > 0.06) {
      if (!sources.length) return {}
      highlighted++
    } else if (color < 0.01 && sources.length === 1 && sources[0] !== 76) {
      blocked[sources[0]] = i
    }
  }
  return highlighted >= 3 ? blocked : {}
}

function diagonalEdges({ w, h, g }) {
  const span = w + Math.ceil(h / pitch)
  const rows = new Float32Array(span)
  const columns = new Float32Array(span)
  for (let y = 1; y < h - 1; y++) {
    const offset = Math.round(y / pitch)
    for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      const a = g[i + 1] - g[i - 1]
      const b = g[i + w] - g[i - w]
      const edge = Math.abs(a + b) - Math.abs(a - b)
      if (edge > 0) columns[offset + x] += Math.min(15, edge)
      else rows[offset + w - x] -= Math.max(-15, edge)
    }
  }
  return [rows, columns]
}

function period(edges, limit) {
  const corr = new Float64Array(limit * 3 + 1)
  for (const signal of edges) {
    const residual = new Float32Array(signal.length)
    let sum = 0
    for (let i = -7; i < signal.length; i++) {
      if (i + 7 < signal.length) sum += signal[i + 7]
      if (i >= 8) sum -= signal[i - 8]
      if (i >= 0) residual[i] = signal[i] - sum / 15
    }
    for (let lag = 0; lag < corr.length; lag++) {
      let sum = 0
      for (let i = lag; i < signal.length; i++) sum += residual[i] * signal[i - lag]
      corr[lag] += sum
    }
  }
  if (!(corr[0] > 0)) return null
  let quality = 0
  let step = 0
  for (let n = 30; n < limit; n += 0.25) {
    const score =
      (3 * corr[Math.round(n)] + 2 * corr[Math.round(n * 2)] + corr[Math.round(n * 3)]) / (6 * corr[0])
    if (score > quality) {
      quality = score
      step = n
    }
  }
  return quality > 0.12 ? step : null
}

function axisOrigin(signal, step) {
  const omega = (2 * Math.PI) / step
  let a = 0
  let b = 0
  for (let i = 0; i < signal.length; i++) {
    a += Math.cos(i * omega) * signal[i]
    b += Math.sin(i * omega) * signal[i]
  }
  const offset = Math.atan2(b, a) / omega
  const bars = []
  for (let i = offset; i < signal.length; i += step) {
    let weight = 0
    for (let k = -1; k <= 1; k += 2) {
      for (let j = 0.025; j <= 0.085; j += 0.01) {
        weight += signal[Math.round(i + step * j * k)] || 0
        weight -= signal[Math.round(i + step * (j + 0.2) * k)] || 0
      }
    }
    bars.push(weight)
  }
  let best = -Infinity
  let start = 0
  for (let i = 0; i + 9 < bars.length; i++) {
    let score = 0
    for (let j = 0; j <= 9; j++) score += bars[i + j]
    if (score > best) {
      best = score
      start = i
    }
  }
  const strong = bars.slice(start, start + 10).filter((v) => v > best * 0.025).length
  return { pos: offset + (start + 0.5) * step, strong }
}

const lighting = new WeakMap()

function calibrate(image, x, y, dx, dy) {
  const { g, w, h } = image
  const shadows = []
  const highlights = []
  for (let i = 0; i < 81; i++) {
    const row = Math.floor(i / 9)
    const col = i % 9
    const cx = x + (col - row) * dx
    const cy = y + (col + row) * dy
    if (cx < dx || cx >= w - dx || cy < dy || cy >= h - dy) continue
    for (const u of [-1, 1]) {
      for (const v of [-1, 1]) {
        for (const t of [-0.31, 0.31]) {
          let dark = Infinity
          let bright = 0
          for (let d = 0.32; d <= 0.48; d += 0.012) {
            const px = Math.round(cx + u * (d + t) * dx)
            const py = Math.round(cy + v * (d - t) * dy)
            const level = g[py * w + px]
            dark = Math.min(dark, level)
            bright = Math.max(bright, level)
          }
          shadows.push(dark)
          highlights.push(bright)
        }
      }
    }
  }
  shadows.sort((a, b) => a - b)
  highlights.sort((a, b) => b - a)
  const floor = shadows[Math.floor(shadows.length * 0.14)]
  const border = highlights[Math.floor(highlights.length * 0.018)]
  const scale = (border - floor) / 82
  if (scale > 0.5 && scale < 1.7 && floor < 26) lighting.set(image, { floor, scale })
  else lighting.delete(image)
}

function tone(image, value) {
  const exposure = lighting.get(image)
  return exposure ? exposure.floor + (value - 4) * exposure.scale : value
}

function entrance(image, x, y, dx, dy) {
  const { g, w, h } = image
  if (x < 0.75 * dx || y < 0.75 * dy || x >= w - 0.75 * dx || y >= h - 0.75 * dy) return false
  if (!readGround(image, x + dx, y - dy, dx, dy)) return false
  const minimum = tone(image, 23)
  const maximum = tone(image, 65)
  const contrast = 7 * (lighting.get(image)?.scale ?? 1)
  let ring = 0
  for (let i = 0; i < 40; i++) {
    const angle = i * 0.12
    const u = dx * Math.cos(angle)
    const v = dy * Math.sin(angle)
    const sample = (r) => g[Math.round(y + r * v) * w + Math.round(x + r * u)]
    let peak = 0
    for (let r = 0.52; r < 0.69; r += 0.015) peak = Math.max(peak, sample(r))
    if (peak > minimum && peak < maximum && peak > Math.max(sample(0.45), sample(0.72)) + contrast) ring++
  }
  return ring >= 24
}

export function locateBoard(image, templates, bestMatch) {
  const edges = diagonalEdges(image)
  const step = period(edges, Math.floor(Math.min(image.w, image.h) / 3))
  if (!step) return null
  const rows = axisOrigin(edges[0], step)
  const columns = axisOrigin(edges[1], step)
  if (Math.min(rows.strong, columns.strong) < 5) return null
  const dx = step / 2
  const dy = dx * pitch
  const x = (columns.pos - rows.pos + image.w) / 2
  const y = ((columns.pos + rows.pos - image.w) * pitch) / 2
  calibrate(image, x, y, dx, dy)
  const marker = templates.filter((t) => t.name === 'Atziri')
  const sizes = [0.73, 0.77, 0.8, 0.83, 0.87].map((f) => f * dx)
  const radius = Math.max(2, Math.ceil(dx * 0.075))
  let fallback = null
  for (let off = 0; off <= 2; off++) {
    for (let r = -off; r <= off; r++) {
      for (let c = -off; c <= off; c++) {
        if (Math.max(Math.abs(c), Math.abs(r)) !== off) continue
        const origin = { x: x + (c - r) * dx, y: y + (c + r) * dy, dx, dy }
        if (!fallback && entrance(image, origin.x - 5 * dx, origin.y + 13 * dy, dx, dy)) fallback = origin
        const mx = origin.x + 5 * dx
        const my = origin.y + 3 * dy
        if (mx < dx * 0.5 || my < dy * 0.5 || mx > image.w - dx * 0.5 || my > image.h - dy * 0.5) continue
        const [, score] = bestMatch(image, marker, mx, my, sizes, radius)
        if (score > 0.53) return origin
      }
    }
  }
  return fallback
}

function visibleEdges({ g, w }, x, y, dx, dy, floor) {
  let edges = 0
  for (const u of [-1, 1]) {
    for (const v of [-1, 1]) {
      let peak = 0
      for (let d = 0.38; d <= 0.51; d += 0.012) {
        for (const t of [-0.08, 0, 0.08]) {
          const px = Math.round(x + u * dx * (d + t))
          const py = Math.round(y + v * dy * (d - t))
          peak = Math.max(peak, g[py * w + px])
        }
      }
      if (peak > floor + 2.5) edges++
    }
  }
  return edges >= 2
}

function pathExits(image, x, y, dx, dy) {
  const { g, w } = image
  const rail = tone(image, 38)
  let mask = 0
  let rails = 0
  for (const [u, v, bit] of [
    [1, -1, 1],
    [1, 1, 2],
    [-1, 1, 4],
    [-1, -1, 8],
  ]) {
    let wall = 0
    for (let d = 0.13; d <= 0.44; d += 0.01) {
      let total = 0
      for (let j = -5; j <= 5; j++) {
        const px = Math.round(x + u * dx * (d + j * 0.02))
        const py = Math.round(y + v * dy * (d - j * 0.02))
        total += g[py * w + px]
      }
      wall = Math.max(wall, total / 11)
    }
    if (wall >= tone(image, 44)) continue
    mask |= bit
    for (const side of [-1, 1]) {
      for (let j = 0.11; j < 0.29; j += 0.012) {
        const px = Math.round(x + u * dx * (0.3 + j * side))
        const py = Math.round(y + v * dy * (0.3 - j * side))
        if (g[py * w + px] > rail) {
          rails++
          break
        }
      }
    }
  }
  return rails >= 2 ? mask : 0
}

export function readGround(image, x, y, dx, dy) {
  const { g, w, h } = image
  if (x < dx * 0.6 || x >= w - dx * 0.6 || y < dy * 0.6 || y >= h - dy * 0.6) return
  let sum = 0
  let peak = 0
  let count = 0
  for (let a = Math.round(y - dy * 0.13); a <= y + dy * 0.13; a++) {
    for (let b = Math.round(x - dx * 0.13); b <= x + dx * 0.13; b++) {
      const value = g[a * w + b]
      sum += value
      peak = Math.max(peak, value)
      count++
    }
  }
  const level = sum / count
  if (level > tone(image, 35) || peak > tone(image, 56)) return
  if (level >= tone(image, 12)) {
    const mask = pathExits(image, x, y, dx, dy)
    if (mask && mask & (mask - 1)) return { id: 'path', t: 1, mask }
  }
  if (
    level >= 1 &&
    level < tone(image, 15) &&
    peak < tone(image, 24) &&
    visibleEdges(image, x, y, dx, dy, level)
  )
    return null
}

function digitPeaks(profile, offset, dx, threshold) {
  const radius = Math.round(0.04 * dx)
  const peaks = []
  for (let i = radius; i < profile.length - radius; i++) {
    const x = i + offset
    const v = profile[i]
    if (x <= 0.14 * dx || x >= 0.49 * dx || v <= threshold) continue
    let isPeak = true
    for (let j = 1; j <= radius; j++) {
      if (profile[i - j] > v || profile[i + j] >= v) isPeak = false
    }
    if (isPeak) peaks.push(x)
  }
  return peaks
}

function romanVScore(rows, offset, dx, dy) {
  const depth = Math.max(1, Math.round(0.064 * dy))
  const average = (start) => {
    const band = rows.slice(start, start + depth)
    const profile = rows[0].map((_, i) => band.reduce((sum, row) => sum + row[i], 0) / depth)
    const peak = Math.max(
      1,
      ...profile.slice(Math.round(0.16 * dx - offset), Math.round(0.46 * dx - offset) + 1),
    )
    return profile.map((v) => v / peak)
  }
  const top = average(0)
  const bottom = average(rows.length - depth)
  const gain = bottom.map((v, i) => v - top[i])
  const radius = Math.max(1, Math.round(0.08 * dx))
  let score = 0
  for (let center = Math.round(0.32 * dx - offset); center <= 0.46 * dx - offset; center++) {
    const left = Math.min(...gain.slice(center - radius, center))
    const right = Math.min(...gain.slice(center + 1, center + radius + 1))
    score = Math.max(score, gain[center] - Math.max(left, right))
  }
  return score
}

export function readTier(image, x, y, dx, dy) {
  const { pixels, w, h } = image
  const start = Math.round(x + 0.08 * dx)
  const end = Math.floor(x + 0.57 * dx)
  const first = Math.round(y + 0.225 * dy)
  const baseline = Math.round(y + 0.376 * dy)
  const last = Math.max(Math.floor(y + 0.39 * dy), baseline)
  if (start < 0 || end >= w || first < 0 || last >= h || last <= first) return null
  const rows = []
  for (let j = first; j <= last; j++) {
    const row = []
    for (let i = start; i <= end; i++) row.push(pixels[(j * w + i) * 4 + 1])
    rows.push(row)
  }
  const peaks = (values) => digitPeaks(values, start - x, dx, tone(image, 50))
  const top = peaks(rows[0])
  const bottom = peaks(rows.at(-1))
  if (
    top.length === 3 &&
    bottom.length >= 2 &&
    bottom.at(-1) < top[2] - dx * 0.035 &&
    bottom[1] > top[1] + dx * 0.025
  )
    return 4
  const candidates = peaks(
    rows[0].map((_, i) => {
      const column = rows.map((row) => row[i]).sort((a, b) => a - b)
      const position = (column.length - 1) * 0.3
      const low = Math.floor(position)
      return column[low] + (column[low + 1] - column[low]) * (position - low)
    }),
  )
  if (!candidates.some((px) => px > 0.16 * dx)) return 1
  if (dx < 21) return null
  const slope = romanVScore(rows.slice(0, baseline - first + 1), start - x, dx, dy)
  if (slope > 0.75 && candidates.some((px) => px < dx * 0.275)) return 4
  if (slope > 0.65) return null
  const bars = candidates.filter((px) => rows.some((row) => peaks(row).includes(px)))
  if (dx < 31 && bars.length === 2 && bars[1] > 0.38 * dx) return null
  if (bars.length !== 2 && bars.length !== 3) return null
  if (bars.some((v, i) => i && v - bars[i - 1] > 0.158 * dx)) return null
  return bars.length
}

export function raisedByMedallion({ pixels, w, h }, x, y, dx, dy) {
  const samples = []
  const [left, right] = [Math.round(x + 0.16 * dx), Math.floor(x + 0.5 * dx)]
  const [first, last] = [Math.round(y + 0.225 * dy), Math.round(y + 0.39 * dy)]
  if (left < 0 || right >= w || first < 0 || last >= h) return false
  for (let j = first; j <= last; j++)
    for (let i = left; i <= right; i++) {
      const k = (j * w + i) * 4
      samples.push([pixels[k + 1], pixels[k]])
    }
  samples.sort(([a], [b]) => a - b)
  const bright = samples[Math.floor(samples.length * 0.97)][0]
  const tints = samples.filter(([green]) => green && green >= bright * 0.82).map(([green, red]) => 1 - red / green)
  tints.sort((a, b) => a - b)
  return tints[Math.floor(tints.length / 2)] > 0.14
}

// The normal grid detector can lose its periodic signal to overlays or
// scaling. A second pass independently checks the in-game portrait at
// the opposite end of the entrance, never an unverified fixed grid.
export function fitAnchors(image,points){
 if(!Array.isArray(points)||points.length!==2)return null
 if(points.some(p=>!p||![p.x,p.y].every(Number.isFinite)||p.x<0||p.x>1||p.y<0||p.y>1))return null
 const [a,b]=points.map(p=>({x:p.x*image.w,y:p.y*image.h}))
 const sx=(a.x-b.x)/10,sy=(b.y-a.y)/(10*pitch)
 if(sx<16||sy<16||Math.abs(sx-sy)>.08*sx)return null
 const dx=(sx+sy)/2,dy=dx*pitch
 return {x:(a.x+b.x)/2,y:(a.y+b.y)/2-8*dy,dx,dy}
}
export function recoverBoard(image,templates,bestMatch,points){
 const marker=templates.filter(t=>t.name==='Atziri')
 if(!marker.length)return null
 let geo=points?fitAnchors(image,points):null
 if(!points){
  if(image.w<image.h*1.05||image.h<400)return null
  const dx=image.h*52/1080
  geo={x:image.w/2,y:image.h*163/1080,dx,dy:dx*pitch}
 }
 if(!geo)return null
 const {x,y,dx,dy}=geo
 const mx=x+5*dx,my=y+3*dy
 const sizes=[.73,.77,.8,.83,.87].map(f=>dx*f)
 const [,score,bx,by]=bestMatch(image,marker,mx,my,sizes,Math.ceil(dx*(points ? .38 : .18)))
 if(!(score>.60)||![bx,by].every(Number.isFinite))return null
 // Prefer the unscaled client grid when all three landmarks agree.
 const unit=image.h*52/1080,center=image.w/2,top=image.h*163/1080
 const step=unit*pitch
 if(Math.hypot(bx-center-5*unit,by-top-3*step)<.08*unit&&
    Math.hypot(x-5*dx-center+5*unit,y+13*dy-top-13*step)<.35*unit){
  calibrate(image,center,top,unit,step)
  if(entrance(image,center-5*unit,top+13*step,unit,step)){
   const first=readGround(image,center-4*unit,top+12*step,unit,step)
   if(first?.id==='path'&&(first.mask&4))
    return {x:center,y:top,dx:unit,dy:step,recovery:points?'manual':'auto'}
  }
 }
 // Calibrate from two anchors, refining the click near the circular entrance.
 let best=null
 const span=points?3:1
 for(let du=-span;du<=span;du++)for(let dv=-span;dv<=span;dv++){
  const ex=x-5*dx+du*dx*.07,ey=y+13*dy+dv*dy*.07
  const size=((bx-ex)+(ey-by)/pitch)/20
  if(Math.abs(size-dx)>dx*.055)continue
  const height=size*pitch
  const cx=bx-5*size,cy=by-3*height
  const dist=Math.hypot(cx-5*size-ex,cy+13*height-ey)
  if(dist>.09*size)continue
  calibrate(image,cx,cy,size,height)
  if(!entrance(image,cx-5*size,cy+13*height,size,height))continue
  const e9=readGround(image,cx-4*size,cy+12*height,size,height)
  if(e9?.id!=='path'||!(e9.mask&4))continue
  const quality=dist+Math.hypot(du,dv)*.15
  if(!best||quality<best.quality)best={x:cx,y:cy,dx:size,dy:height,quality}
 }
 if(!best)return null
 calibrate(image,best.x,best.y,best.dx,best.dy)
 return {x:best.x,y:best.y,dx:best.dx,dy:best.dy,recovery:points?'manual':'auto'}
}
