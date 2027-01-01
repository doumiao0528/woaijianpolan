import { rooms, restricted } from './rooms.js'

export const coord = (i) => 'ABCDEFGHI'[i % 9] + (1 + Math.floor(i / 9))
export const adj = Array.from({ length: 81 }, (_, i) =>
  [i - 9, i % 9 === 8 ? -1 : i + 1, i + 9, i % 9 === 0 ? -1 : i - 1].filter((x) => x >= 0 && x < 81),
)
export const direction = (i, j) => ({ '-9': 1, 1: 2, 9: 4, '-1': 8 })[j - i]
export const pairedRoom = {
  alchemy: 'armoury',
  armoury: 'alchemy',
  thaumaturge: 'corruption',
  corruption: 'thaumaturge',
}
const anyNeighbor = new Set(['path', 'architect', ...restricted])
export const canExtendFrom = (room) => room.id === 'path' || rooms[room.id].links.length > 0
export const pathAnchor = (c) => c.id === 'path' && !c.converted
export function connects(a, b, i, j) {
  if (!a || !b) return false
  if (a.id === 'generator' && b.id === 'path') return !!(b.mask & direction(j, i))
  if (b.id === 'generator' && a.id === 'path') return !!(a.mask & direction(i, j))
  return (
    anyNeighbor.has(a.id) ||
    anyNeighbor.has(b.id) ||
    rooms[a.id].links.includes(b.id) ||
    rooms[b.id].links.includes(a.id)
  )
}
export const linked = (b, i) => adj[i].filter((j) => connects(b[i], b[j], i, j))
export function reachable(b, from = 76) {
  const seen = new Set(b[from] ? [from] : [])
  for (const i of seen) for (const j of linked(b, i)) seen.add(j)
  return seen
}
export function needsConnection(c) {
  return !!c && c.id !== 'architect' && !restricted.includes(c.id)
}

// Only the frontier of a currently unreachable component can expose it.
// Include a linked Architect or Royal Access Chamber in the component.
// A lone access chamber remains a valid destination for the Queen run.
export function rewardEdges(board, active = reachable(board)) {
  const edge = new Set()
  const seen = new Set(active)
  for (let i = 0; i < board.length; i++) {
    const c = board[i]
    if (!c || seen.has(i) || c.id === 'access' || !restricted.includes(c.id)) continue
    const group = reachable(board, i)
    // 跟皇家通道室連在一起的獎勵房，去打女王時本來就會經過、順手能領，不該為了保留它而不去接鑰匙房
    const keyed = [...group].some((j) => board[j].id === 'access')
    for (const j of group) {
      seen.add(j)
      if (!keyed) for (const k of adj[j]) if (!board[k]) edge.add(k)
    }
  }
  return edge
}
