import { imageData, loadTemplates, bestMatch, readLayout, verifyRewardBoard } from './capture-match.js'
import { locateBoard, recoverBoard, pathConflicts, raisedByMedallion, readGround, readTier, readHighlights } from './capture-board.js'
import { readTrays } from './capture-trays.js'

// 遊戲亮度調高、HDR 或錄影轉檔時，整張圖的黑色會浮起來，空地和道路就讀不到。
// 用棋盤上最暗的那批格子估計浮起多少，扣掉後再辨識；正常亮度的圖不動。
function lifted(image, { x, y, dx, dy }) {
  const cells = []
  for (let i = 0; i < 81; i++) {
    const cx = x + (i % 9 - Math.floor(i / 9)) * dx, cy = y + (i % 9 + Math.floor(i / 9)) * dy
    if (cx < dx || cy < dy || cx > image.w - dx || cy > image.h - dy) continue
    let sum = 0, n = 0
    for (let b = -dy * 0.3; b <= dy * 0.3; b += 2) for (let a = -dx * 0.25; a <= dx * 0.25; a += 2) { sum += image.g[Math.round(cy + b) * image.w + Math.round(cx + a)]; n++ }
    cells.push(sum / n)
  }
  if (cells.length < 30) return 0
  cells.sort((a, b) => a - b)
  const dark = cells[Math.floor(cells.length * 0.3)]
  return dark > 19 && dark < 90 ? (dark - 12) / (1 - 12 / 255) : 0
}
function lower(raw, by) {
  const table = Uint8ClampedArray.from({ length: 256 }, (_, v) => (v - by) * 255 / (255 - by)), data = new Uint8ClampedArray(raw.data)
  for (let i = 0; i < data.length; i++) if ((i & 3) !== 3) data[i] = table[data[i]]
  return new ImageData(data, raw.width, raw.height)
}

async function decode(blob, keep) {
  const bitmap = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, 2400 / bitmap.height, 5400 / bitmap.width)
    const w = Math.round(bitmap.width * scale),
      h = Math.round(bitmap.height * scale)
    const surface = new OffscreenCanvas(w, h)
    const context = surface.getContext('2d', { willReadFrequently: true })
    context.drawImage(bitmap, 0, 0, w, h)
    const raw = context.getImageData(0, 0, w, h), image = imageData(raw)
    if (keep) keep.raw = raw
    return image
  } finally {
    bitmap.close()
  }
}

self.onmessage = async ({ data }) => {
  const file=data.file??data
  let consoleMode=data.consoleMode===true
  try {
    const keep = {}
    let [image, templates] = await Promise.all([
      decode(file, keep),
      loadTemplates(async (path) => {
        const response = await fetch(path)
        if (!response.ok) throw new Error()
        return decode(await response.blob())
      }),
    ])
    let geometry = (!data.points&&locateBoard(image, templates, bestMatch)) ||
      recoverBoard(image,templates,bestMatch,data.points)
    if(!geometry){
      let visible=0
      for(let j=0;j<image.g.length;j+=37)if(image.g[j]>32)visible++
      self.postMessage({width:image.w,height:image.h,noBoard:true,blank:visible<image.g.length/37000})
      return
    }
    const read = (im, geo) => readLayout(im, geo, templates, readGround, readTier, raisedByMedallion)
    let layout = read(image, geometry)
    const by = lifted(image, geometry)
    if (by) { // 棋盤的光不均勻，試幾種程度，留下讀到最多、問號最少的
      const score = l => l.board ? Object.keys(l.board).length - l.uncertain.length : -99
      for (const k of [0, 4, 8, -4]) {
        const fixed = imageData(lower(keep.raw, Math.max(4, by + k))), found = locateBoard(fixed, templates, bestMatch)
        if (!found || Math.hypot(found.x - geometry.x, found.y - geometry.y) > geometry.dx * 0.4) continue
        const next = read(fixed, found)
        if (score(next) > score(layout)) { image = fixed; geometry = found; layout = next }
        if (score(layout) >= 78) break
      }
    }
    keep.raw = null
    if(geometry.recovery&&(!layout.board||Object.keys(layout.board).length<58||!Object.values(layout.board).some(c=>c&&c.id!=='path'))){
      self.postMessage({width:image.w,height:image.h,noBoard:true})
      return
    }
    let trays = readTrays(image, geometry, templates, bestMatch, consoleMode)
    if(!consoleMode&&data.autoReward&&geometry){
      const offers=readTrays(image,geometry,templates,bestMatch,true)
      const ids=offers.hand?.items?.filter(Boolean)??[]
      // A single remaining reward counts only when its selected frame and
      // the corresponding empty highlighted cells are both visible.
      const lone=offers.hand?.items.length===1&&ids.length===1&&
        readHighlights(image,geometry,layout.board,offers.hand,layout.hidden,true)
      if((ids.length>=2||(lone?.selected===0&&lone.cells.length))&&ids.length>(trays.hand?.items.filter(Boolean).length||0)){
        consoleMode=true
        trays=offers
      }
    }
    if(consoleMode)verifyRewardBoard(image,geometry,templates,layout)
    const conflicts = consoleMode ? {} : pathConflicts(image, geometry, layout.board, trays.hand)
    const highlights=readHighlights(image,geometry,layout.board,trays.hand,layout.hidden,consoleMode)
    self.postMessage({ ...layout, ...trays, consoleMode, geometry, conflicts, highlights, width: image.w, height: image.h })
  } catch {
    self.postMessage({ error: true })
  }
}
