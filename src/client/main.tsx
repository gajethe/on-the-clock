import { render } from 'preact'
import './style.css'
import { usePath } from './lib'
import './sound'
import { Home } from './Home'
import { Room } from './Room'

function App() {
  const room = /^\/r\/([A-Za-z0-9]{5})\/?$/.exec(usePath())
  return room ? <Room key={room[1]!.toUpperCase()} code={room[1]!.toUpperCase()} /> : <Home />
}
render(<App />, document.getElementById('app')!)
