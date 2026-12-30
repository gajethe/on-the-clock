import type { GameView } from '../shared/types'
export const playerById = (g: GameView, id: string) => g.players.find(p => p.id === id)!
