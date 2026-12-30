import { build } from 'esbuild'
import { cp, mkdir, rm } from 'node:fs/promises'
await rm('dist', { recursive: true, force: true })
await mkdir('dist', { recursive: true })
await cp('public', 'dist', { recursive: true })
await build({
  entryPoints: { app: 'src/client/main.tsx' },
  bundle: true, minify: true, sourcemap: false, outdir: 'dist',
  jsx: 'automatic', jsxImportSource: 'preact', target: 'es2022',
  loader: { '.woff2': 'dataurl' }, logLevel: 'info',
})
