import { acceptCallbackState, clearPkceStorage, readPkceSession, savePendingAuthCode } from './cloudSession.js'

function queryParam(search: string, key: string): string {
  return new URLSearchParams(search).get(key) ?? ''
}

export function completeAuthCallback(locationLike: { readonly search: string; readonly assign: (url: string) => void }): void {
  const code = queryParam(locationLike.search, 'code')
  const state = queryParam(locationLike.search, 'state')
  const session = readPkceSession()
  if (!acceptCallbackState(session, state) || code.length === 0) {
    clearPkceStorage()
    locationLike.assign('/studio/')
    return
  }
  savePendingAuthCode({ code, state })
  locationLike.assign('/studio/')
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  completeAuthCallback({
    search: window.location.search,
    assign: (url) => {
      window.location.replace(url)
    },
  })
}
