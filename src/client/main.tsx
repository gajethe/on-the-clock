import { render } from 'preact'
import './style.css'
import { usePath } from './lib'
import './sound'
import { Home } from './Home'
import { Group } from './Group'
import { Room } from './Room'

function App() {
  const path = usePath(), room = /^\/r\/([A-Za-z0-9]{5})\/?$/.exec(path), group = /^\/g\/([A-Za-z0-9]{8})\/?$/.exec(path)
  if (group) return <Group key={group[1]!.toUpperCase()} code={group[1]!.toUpperCase()} />
  return room ? <Room key={room[1]!.toUpperCase()} code={room[1]!.toUpperCase()} /> : <Home />
}
render(<App />, document.getElementById('app')!)
