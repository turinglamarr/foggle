import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve, sep } from 'node:path'

// Marketing CSS and JS keep stable filenames on disk so local fetches and
// tests still work. Published HTML gets ?v=<content-hash> so browsers skip
// the 24h S3/CloudFront cache after a deploy. Studio files stay untouched.

export const MARKETING_ASSET_HASH_LENGTH = 10

const EXTERNAL_OR_SPECIAL_URL_PATTERN = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i
const STYLESHEET_OR_SCRIPT_EXTENSIONS = new Set(['.css', '.js'])
const LINK_TAG_PATTERN = /<link\b[^>]*>/gi
const SCRIPT_TAG_PATTERN = /<script\b[^>]*>/gi

export function shortContentHash(bytes) {
  return createHash('sha256').update(bytes).digest('hex').slice(0, MARKETING_ASSET_HASH_LENGTH)
}

export function shortContentHashForFile(filePath) {
  return shortContentHash(readFileSync(filePath))
}

export function isLocalRelativeUrl(assetUrl) {
  if (assetUrl === '') return false
  if (assetUrl.startsWith('#')) return false
  if (assetUrl.startsWith('/')) return false
  return !EXTERNAL_OR_SPECIAL_URL_PATTERN.test(assetUrl)
}

function splitAssetUrl(assetUrl) {
  const fragmentIndex = assetUrl.indexOf('#')
  const withoutFragment = fragmentIndex === -1 ? assetUrl : assetUrl.slice(0, fragmentIndex)
  const fragment = fragmentIndex === -1 ? '' : assetUrl.slice(fragmentIndex)
  const queryIndex = withoutFragment.indexOf('?')
  const pathname = queryIndex === -1 ? withoutFragment : withoutFragment.slice(0, queryIndex)
  const query = queryIndex === -1 ? '' : withoutFragment.slice(queryIndex + 1)
  return { pathname, query, fragment }
}

function isCssOrJsPath(assetPathname) {
  return STYLESHEET_OR_SCRIPT_EXTENSIONS.has(extname(assetPathname).toLowerCase())
}

function queryWithoutVersion(query) {
  return query
    .split('&')
    .filter((part) => part !== '' && part !== 'v' && !part.startsWith('v='))
    .join('&')
}

export function assetUrlWithContentHash(assetUrl, contentHash) {
  const { pathname, query, fragment } = splitAssetUrl(assetUrl)
  const remainingQuery = queryWithoutVersion(query)
  const versionedQuery = remainingQuery === '' ? 'v=' + contentHash : remainingQuery + '&v=' + contentHash
  return pathname + '?' + versionedQuery + fragment
}

function isPathInsideDirectory(directoryPath, candidatePath) {
  const resolvedDirectory = resolve(directoryPath)
  const resolvedCandidate = resolve(candidatePath)
  if (resolvedCandidate === resolvedDirectory) return true
  return resolvedCandidate.startsWith(resolvedDirectory + sep)
}

function htmlAttributeValue(tag, attributeName) {
  const pattern = new RegExp('\\s' + attributeName + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i')
  const match = tag.match(pattern)
  if (match === null) return null
  return match[1] ?? match[2] ?? ''
}

function replaceHtmlAttributeValue(tag, attributeName, nextValue) {
  const pattern = new RegExp('(\\s' + attributeName + '\\s*=\\s*)(["\'])([^"\']*)\\2', 'i')
  return tag.replace(pattern, '$1$2' + nextValue + '$2')
}

function isStylesheetLinkTag(tag) {
  const rel = htmlAttributeValue(tag, 'rel')
  if (rel === null) return false
  return rel.toLowerCase().split(/\s+/).includes('stylesheet')
}

function hashedLocalAssetUrl(assetUrl, htmlFilePath, publishRoot) {
  if (!isLocalRelativeUrl(assetUrl)) return assetUrl
  const assetPathname = splitAssetUrl(assetUrl).pathname
  if (!isCssOrJsPath(assetPathname)) return assetUrl
  const resolvedAssetPath = resolve(dirname(htmlFilePath), assetPathname)
  if (!isPathInsideDirectory(publishRoot, resolvedAssetPath)) return assetUrl
  if (isPathInsideDirectory(join(publishRoot, 'studio'), resolvedAssetPath)) return assetUrl
  if (!existsSync(resolvedAssetPath)) return assetUrl
  if (!statSync(resolvedAssetPath).isFile()) return assetUrl
  return assetUrlWithContentHash(assetUrl, shortContentHashForFile(resolvedAssetPath))
}

function rewrittenStylesheetTag(tag, htmlFilePath, publishRoot) {
  if (!isStylesheetLinkTag(tag)) return tag
  const href = htmlAttributeValue(tag, 'href')
  if (href === null) return tag
  const hashedHref = hashedLocalAssetUrl(href, htmlFilePath, publishRoot)
  if (hashedHref === href) return tag
  return replaceHtmlAttributeValue(tag, 'href', hashedHref)
}

function rewrittenScriptTag(tag, htmlFilePath, publishRoot) {
  const src = htmlAttributeValue(tag, 'src')
  if (src === null) return tag
  const hashedSrc = hashedLocalAssetUrl(src, htmlFilePath, publishRoot)
  if (hashedSrc === src) return tag
  return replaceHtmlAttributeValue(tag, 'src', hashedSrc)
}

export function rewriteHtmlAssetUrls(html, htmlFilePath, publishRoot) {
  const htmlWithHashedStylesheets = html.replace(LINK_TAG_PATTERN, (tag) =>
    rewrittenStylesheetTag(tag, htmlFilePath, publishRoot),
  )
  return htmlWithHashedStylesheets.replace(SCRIPT_TAG_PATTERN, (tag) =>
    rewrittenScriptTag(tag, htmlFilePath, publishRoot),
  )
}

function listFilesRecursively(directoryPath) {
  if (!existsSync(directoryPath)) return []
  return readdirSync(directoryPath, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = join(directoryPath, entry.name)
    if (entry.isDirectory()) return listFilesRecursively(entryPath)
    return entry.isFile() ? [entryPath] : []
  })
}

function rewritePublishedHtmlFile(htmlFilePath, publishRoot) {
  const originalHtml = readFileSync(htmlFilePath, 'utf8')
  const rewrittenHtml = rewriteHtmlAssetUrls(originalHtml, htmlFilePath, publishRoot)
  if (rewrittenHtml === originalHtml) return
  writeFileSync(htmlFilePath, rewrittenHtml)
}

export function applyMarketingAssetCacheBusting(publishRoot) {
  const studioRoot = join(publishRoot, 'studio')
  const htmlFiles = listFilesRecursively(publishRoot)
    .filter((filePath) => filePath.endsWith('.html'))
    .filter((filePath) => !isPathInsideDirectory(studioRoot, filePath))
  htmlFiles.forEach((htmlFilePath) => {
    rewritePublishedHtmlFile(htmlFilePath, publishRoot)
  })
}
