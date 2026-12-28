/** JSON-encoded real esbuild metafile of the demo widget modules. Injected by dashboard/build.mjs. */
declare const __DEMO_METAFILE__: string
/** JSON-encoded widget-to-module mapping. Injected by dashboard/build.mjs. */
declare const __DEMO_WIDGET_MAP__: string
/** Build id shared with the demo app. Injected by dashboard/build.mjs. */
declare const __DEMO_BUILD_ID__: string
/** Optional local cloud ingest URL. Empty keeps fixture mode. */
declare const __FOGGLE_INGEST_URL__: string
/** Optional local ingest write key. Empty keeps fixture mode. Never commit a real key. */
declare const __FOGGLE_WRITE_KEY__: string
/** Optional local HTTP API URL for public read-only Studio rollup reads. */
declare const __FOGGLE_API_URL__: string
/** Optional local Cognito Hosted UI origin. */
declare const __FOGGLE_COGNITO_DOMAIN__: string
/** Optional local Cognito app client id. */
declare const __FOGGLE_CLIENT_ID__: string
/** Optional cloud project id. Empty lets the API resolve a single membership. */
declare const __FOGGLE_PROJECT_ID__: string

declare module '*.css'
