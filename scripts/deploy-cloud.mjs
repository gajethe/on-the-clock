// Deploys from a cloud session. There the network adds the Cloudflare token to every request by itself, which breaks
// wrangler's upload of new static files (that step needs its own key). So the page, script and style travel inside
// the worker. The fonts are inside the style (see build.mjs), so no static file is left.
// Usage: node build.mjs && node scripts/deploy-cloud.mjs deploy | dev --port 8787
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..'), out = join(root, '.cloud')
await rm(out, { recursive: true, force: true }); await mkdir(out, { recursive: true })
const files = {}
for (const [name, type] of [['index.html', 'text/html; charset=utf-8'], ['app.js', 'text/javascript; charset=utf-8'], ['app.css', 'text/css; charset=utf-8'], ['favicon.svg', 'image/svg+xml']]) {
  const body = await readFile(join(root, 'dist', name), 'utf8')
  files['/' + name] = { body, type, etag: `"${createHash('sha256').update(body).digest('hex').slice(0, 32)}"` }
}
// The same headers as the static files have.
const headers = Object.fromEntries((await readFile(join(root, 'dist/_headers'), 'utf8')).split('\n').filter(l => l.startsWith('  ')).map(l => { const i = l.indexOf(':'); return [l.slice(0, i).trim(), l.slice(i + 1).trim()] }))
await writeFile(join(out, 'files.json'), JSON.stringify({ files, headers }))
await writeFile(join(out, 'worker.ts'), `import base, { Group, Room, type Env } from '../src/server/worker'
import data from './files.json'
export { Group, Room }
const files: Record<string, { body: string; type: string; etag: string }> = data.files
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url)
    if (pathname.startsWith('/api/')) return base.fetch(req, env)
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 })
    const f = files[pathname] ?? files['/index.html']!
    const headers = { ...data.headers, 'content-type': f.type, etag: f.etag, 'cache-control': 'public, max-age=0, must-revalidate' }
    if (req.headers.get('if-none-match')?.replace('W/', '') === f.etag) return new Response(null, { status: 304, headers })
    return new Response(req.method === 'HEAD' ? null : f.body, { headers })
  },
}
`)
const config = JSON.parse(await readFile(join(root, 'wrangler.jsonc'), 'utf8'))
delete config.$schema
await writeFile(join(out, 'wrangler.json'), JSON.stringify({ ...config, main: 'worker.ts', assets: undefined }, null, 2))
process.exit(spawnSync('npx', ['wrangler', ...process.argv.slice(2), '--config', join(out, 'wrangler.json')], { cwd: root, stdio: 'inherit' }).status ?? 1)
