// One line icon set, one stroke.
const PATHS = {
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  down: 'M5 9l7 7 7-7',
  close: 'M6 6l12 12M18 6L6 18',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M4 13l5 5L20 7',
  menu: 'M4 7h16M4 12h16M4 17h16',
  pause: 'M8 5v14M16 5v14',
  play: 'M7 5l12 7-12 7z',
  team: 'M7.500 4H9Q9.500 8 12 8T15 4h1.500Q16.500 9 19 11v9H5v-9Q7.500 9 7.500 4z',
  sound: 'M4 9h4l5-4v14l-5-4H4zM16.5 9q2.5 3 0 6M19 6.5q5 5.500 0 11',
  soundOff: 'M4 9h4l5-4v14l-5-4H4zM17 9.500l4 5M21 9.500l-4 5',
  voice: 'M9.5 6a2.5 2.5 0 015 0v5a2.5 2.5 0 01-5 0zM6 11a6 6 0 0012 0M12 17v3',
  smile: 'M12 3a9 9 0 100 18 9 9 0 000-18zM8 14q4 4 8 0M9 9v1M15 9v1',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 017 0v3',
  share: 'M12 15V4M8 8l4-4 4 4M5 12v8h14v-8',
  leave: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
}
export type IconName = keyof typeof PATHS
export const Icon = ({ name, size = 20 }: { name: IconName; size?: number }) => (
  <svg class="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d={PATHS[name]} fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" />
  </svg>
)
