import { read, write } from './lib'

let ctx: AudioContext | null = null
let muted = read<boolean>('muted', false)
let voice = read<boolean>('voice', false)

export const isMuted = () => muted
export const setMuted = (m: boolean) => { muted = m; write('muted', m) }
export const voiceOn = () => voice
export const canSpeak = typeof speechSynthesis !== 'undefined'
export function setVoice(on: boolean) {
  voice = on; write('voice', on)
  if (canSpeak) { speechSynthesis.cancel(); if (on) say('I am your host tonight.') }
}
export function say(text: string) {
  if (!voice || !canSpeak || document.hidden) return
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'en-US'; u.rate = 1.1
  speechSynthesis.speak(u)
}

const unlock = () => {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
  } catch { /* no audio */ }
}
addEventListener('pointerdown', unlock)
addEventListener('keydown', unlock)

function tone(freq: number, at: number, len: number, vol = .08, type: OscillatorType = 'square') {
  if (!ctx) return
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at
  o.type = type; o.frequency.value = freq
  g.gain.setValueAtTime(vol, t)
  g.gain.exponentialRampToValueAtTime(.001, t + len)
  o.connect(g).connect(ctx.destination)
  o.start(t); o.stop(t + len)
}
function noise(at: number, len: number, freq: number, vol: number) {
  if (!ctx) return
  const n = Math.floor(ctx.sampleRate * len)
  const buf = ctx.createBuffer(1, n, ctx.sampleRate)
  const d = buf.getChannelData(0)
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / n)
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain()
  s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; g.gain.value = vol
  s.connect(f).connect(g).connect(ctx.destination)
  s.start(ctx.currentTime + at)
}
const ready = () => !muted && ctx?.state === 'running' && !document.hidden

export type Sound = 'spin' | 'beep' | 'go' | 'bid' | 'hammer' | 'horn' | 'win' | 'crowd' | 'reveal'
export function play(s: Sound) {
  if (!ready()) return
  if (s === 'spin') for (let i = 0; i < 18; i++) noise(i * i * .009, .03, 2600, .4)
  if (s === 'beep') tone(660, 0, .12, .07, 'triangle')
  if (s === 'go') tone(1320, 0, .3, .08, 'triangle')
  if (s === 'bid') { tone(880, 0, .07, .06, 'triangle'); tone(1320, .06, .09, .06, 'triangle') }
  if (s === 'hammer') for (const at of [0, .19]) { tone(150, at, .12, .3, 'sine'); tone(92, at, .16, .3, 'triangle'); noise(at, .05, 1500, .9) }   // wood on wood, twice
  if (s === 'horn') { tone(233, 0, .7, .07, 'sawtooth'); tone(294, 0, .7, .05, 'sawtooth'); tone(349, 0, .7, .04, 'square') }
  if (s === 'crowd') { noise(0, 2.6, 700, .3); noise(.2, 2.1, 1500, .16) }
  if (s === 'reveal') { tone(988, 0, .09, .06, 'triangle'); tone(1319, .08, .22, .06, 'triangle') }
  if (s === 'win') { [523, 659, 784, 1047].forEach((f, i) => tone(f, i * .13, .28, .07, 'triangle')); noise(.3, 2.8, 900, .3) }
}
/** The falling price: `heat` runs from 0 at the start to 1 at the floor. */
export const tick = (heat: number) => { if (ready()) tone(420 + heat * 1100, 0, .05, .05 + heat * .05) }
