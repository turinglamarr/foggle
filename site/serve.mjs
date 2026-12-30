import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

// Serves the assembled site bundle (publish/), which is the same tree
// deploy-site.yml publishes: landing at /, docs at /docs/, deck at /deck/,
// engineers at /engineers/, light at /light/ and Studio at /studio/.
// Run `pnpm site` to assemble the bundle first; re-run it after editing
// site files.
const root = resolve(fileURLToPath(new URL('../publish', import.meta.url)))
const port = Number(process.env.PORT ?? 5175)

if (!existsSync(join(root, 'index.html'))) {
  console.error(`publish/ is missing or incomplete at ${root}. Run \`pnpm site\` first.`)
  process.exit(1)
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
}

function sendText(response, status, text) {
  response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' })
  response.end(text)
}

/**
 * Resolves a request pathname to a file inside `root`.
 * Returns null for malformed paths, traversal attempts, missing files and
 * anything that is not a regular file inside the bundle directory.
 */
async function resolveFile(pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (decoded.includes('\0')) return null
  // Reject any explicit `..` segment before URL/path normalisation can hide it.
  if (decoded.split(/[\\/]/).includes('..')) return null

  // Directory paths serve their index.html so /docs/ and /light/ work.
  const relative = decoded.endsWith('/') ? `${decoded}index.html` : decoded
  const file = resolve(join(root, '.' + relative))
  if (file !== root && !file.startsWith(root + sep)) return null

  try {
    const info = await stat(file)
    if (!info.isFile()) return null
    return file
  } catch {
    return null
  }
}

const server = createServer(async (request, response) => {
  const method = request.method ?? 'GET'
  if (method !== 'GET' && method !== 'HEAD') {
    response.writeHead(405, {
      'content-type': 'text/plain; charset=utf-8',
      allow: 'GET, HEAD',
    })
    response.end('method not allowed')
    return
  }

  let pathname = '/'
  try {
    pathname = new URL(request.url ?? '/', 'http://localhost').pathname
  } catch {
    sendText(response, 400, 'bad request')
    return
  }

  const file = await resolveFile(pathname)
  if (!file) {
    sendText(response, 404, 'not found')
    return
  }

  try {
    const body = await readFile(file)
    response.writeHead(200, {
      'content-type': types[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'content-length': body.byteLength,
      'cache-control': 'no-cache',
    })
    response.end(method === 'HEAD' ? undefined : body)
  } catch {
    sendText(response, 404, 'not found')
  }
})

server.listen(port, () => {
  console.log(`foggle site -> http://localhost:${port}`)
})
