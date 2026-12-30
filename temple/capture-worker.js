import { imageData, loadTemplates, bestMatch, readLayout, verifyRewardBoard } from './capture-match.js'
import { locateBoard, recoverBoard, pathConflicts, raisedByMedallion, readGround, readTier, readHighlights } from './capture-board.js'
import { readTrays } from './capture-trays.js'

async function decode(blob) {
  const bitmap = await createImageBitmap(blob)
  try {
    const scale = Math.min(1, 2400 / bitmap.height, 5400 / bitmap.width)
    const w = Math.round(bitmap.width * scale),
      h = Math.round(bitmap.height * scale)
    const surface = new OffscreenCanvas(w, h)
    const context = surface.getContext('2d', { willReadFrequently: true })
    context.drawImage(bitmap, 0, 0, w, h)
    return imageData(context.getImageData(0, 0, w, h))
  } finally {
    bitmap.close()
  }
}

self.onmessage = async ({ data }) => {
  const file=data.file??data
  let consoleMode=data.consoleMode===true
  try {
    const [image, templates] = await Promise.all([
      decode(file),
      loadTemplates(async (path) => {
        const response = await fetch(path)
        if (!response.ok) throw new Error()
        return decode(await response.blob())
      }),
    ])
    const geometry = (!data.points&&locateBoard(image, templates, bestMatch)) ||
      recoverBoard(image,templates,bestMatch,data.points)
    if(!geometry){
      let visible=0
      for(let j=0;j<image.g.length;j+=37)if(image.g[j]>32)visible++
      self.postMessage({width:image.w,height:image.h,noBoard:true,blank:visible<image.g.length/37000})
      return
    }
    const layout = readLayout(image, geometry, templates, readGround, readTier, raisedByMedallion)
    if(geometry.recovery&&(!layout.board||Object.keys(layout.board).length<58||!Object.values(layout.board).some(c=>c&&c.id!=='path'))){
      self.postMessage({width:image.w,height:image.h,noBoard:true})
      return
    }
    let trays = readTrays(image, geometry, templates, bestMatch, consoleMode)
    if(!consoleMode&&data.autoReward&&geometry){
      const offers=readTrays(image,geometry,templates,bestMatch,true)
      const ids=offers.hand?.items?.filter(Boolean)??[]
      if(ids.length>=2&&ids.length>(trays.hand?.items.filter(Boolean).length||0)){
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
