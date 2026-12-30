import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { applyFoggleMcpServerUrl, resolveFoggleMcpServerUrl } from './connect-ai-server-url.mjs'
import { applyMarketingAssetCacheBusting } from './marketing-asset-cache-bust.mjs'

// Assembles publish/: the exact tree the live site serves, and the tree
// `site/serve.mjs` previews locally. Always rebuilds the Studio bundle first
// so no stale dist can leak into the deploy. The standalone demo stays in
// `demo/` for local work and as Studio's shared Northstar source; it is not
// copied into the published site.
//
//   /           site/ landing (serve.mjs excluded)
//   /agent.md   site/agent.md, instructions for coding agents
//   /docs/      site/docs/ plus the repo guide at /docs/guide.md
//   /deck/      site/deck/ public product deck
//   /engineers/ site/engineers/ architecture and audit page
//   /brand/     site/brand/ Icon A, Foggy v2-C, and favicon files
//   /light/     site-light/ landing
//   /studio/    dashboard/dist (foggle Studio)
//   /README.md  and /spec/MVP.md, still linked from README, the guide, and the engineers FAQ
//   /.nojekyll  keep the published tree free of Jekyll processing

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = resolve(root, 'publish')

console.log('building marketing cards ...')
execSync('node scripts/build-marketing-cards.mjs', { cwd: root, stdio: 'inherit' })

console.log('building dashboard ...')
execSync('node build.mjs', { cwd: resolve(root, 'dashboard'), stdio: 'inherit' })

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

cpSync(resolve(root, 'site'), out, {
  recursive: true,
  filter: (src) => !src.endsWith('serve.mjs'),
})

const foggleMcpServerUrl = resolveFoggleMcpServerUrl()
const marketingIndexPath = resolve(out, 'index.html')
writeFileSync(marketingIndexPath, applyFoggleMcpServerUrl(readFileSync(marketingIndexPath, 'utf8'), foggleMcpServerUrl))
console.log('marketing connect server url -> ' + foggleMcpServerUrl)
cpSync(resolve(root, 'docs/guide.md'), resolve(out, 'docs/guide.md'))
cpSync(resolve(root, 'site-light'), resolve(out, 'light'), { recursive: true })
cpSync(resolve(root, 'dashboard/dist'), resolve(out, 'studio'), { recursive: true })
cpSync(resolve(root, 'README.md'), resolve(out, 'README.md'))
mkdirSync(resolve(out, 'spec'), { recursive: true })
cpSync(resolve(root, 'spec/MVP.md'), resolve(out, 'spec/MVP.md'))
writeFileSync(resolve(out, '.nojekyll'), '')
applyMarketingAssetCacheBusting(out)

console.log(`pages bundle -> ${out}`)
