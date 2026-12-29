import { css } from 'lit'

export const dynamicSurfaceStyles = css`
.dynamic-surface-body{min-width:0}
.dynamic-surface-text{margin:0;font-size:14px;line-height:20px;color:var(--foggle-on-surface);font-variant-numeric:tabular-nums;overflow-wrap:anywhere;min-width:0}
.dynamic-surface-text-title{font-size:18px;line-height:24px;font-weight:600;letter-spacing:-0.015em;text-wrap:balance}
.dynamic-surface-text-lead{font-size:15px;font-weight:600}
.dynamic-surface-text-value{font-size:20px;line-height:26px;font-weight:600;letter-spacing:-0.02em}
.dynamic-surface-text-caption{font-size:13px;line-height:18px;color:var(--foggle-muted)}
.dynamic-surface-column{display:flex;flex-direction:column;gap:12px;min-width:0}
.dynamic-surface-column-top > .dynamic-surface-text-title + .dynamic-surface-text-caption{margin-top:-8px}
.dynamic-surface-column-top > .dynamic-surface-column-group,.dynamic-surface-column-top > .dynamic-surface-column-group + .dynamic-surface-text-caption{padding-top:12px;border-top:1px solid var(--foggle-hairline)}
.dynamic-surface-column-group,.dynamic-surface-column-block{gap:2px}
.dynamic-surface-column-group > .dynamic-surface-text-caption{color:var(--foggle-on-surface-variant)}
.dynamic-surface-row{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0}
.dynamic-surface-row-blocks{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(120px,100%),1fr));align-items:start;gap:16px;padding-top:4px}
.dynamic-surface-row-spread{display:grid;grid-template-columns:minmax(0,1fr) fit-content(55%);align-items:center;column-gap:12px}
.dynamic-surface-list:has(.dynamic-surface-row-spread > :nth-child(3)) .dynamic-surface-row-spread{grid-template-columns:minmax(0,1fr) fit-content(40%) 4rem}
.dynamic-surface-row-spread > :nth-child(2){font-weight:500;text-align:right}
.dynamic-surface-row-spread > :nth-child(3){justify-self:end;padding:0 8px;border:1px solid var(--foggle-outline);border-radius:10px;text-align:center;font-size:12px;line-height:18px;color:var(--foggle-on-surface-variant)}
.dynamic-surface-row-spread:has(> :nth-child(4)),.dynamic-surface-row-spread:has(> :not(.dynamic-surface-text)){display:flex;align-items:center}
.dynamic-surface-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;min-width:0}
.dynamic-surface-list-vertical > .dynamic-surface-list-item{padding:10px 0;border-top:1px solid var(--foggle-hairline)}
.dynamic-surface-list-vertical > .dynamic-surface-list-item:last-child{padding-bottom:0}
.dynamic-surface-list-horizontal{flex-direction:row;flex-wrap:wrap;gap:12px}
.dynamic-surface-card-nested{padding:16px;border-radius:10px;background:var(--foggle-surface-elevated);border:1px solid var(--foggle-hairline)}
.dynamic-surface-divider{margin:0;border:0;min-width:0}
.dynamic-surface-divider-horizontal{width:100%;border-top:1px solid var(--foggle-outline-variant)}
.dynamic-surface-divider-vertical{align-self:stretch;min-height:20px;border-left:1px solid var(--foggle-outline-variant)}
.dynamic-surface-icon,.dynamic-surface-copy-icon{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.dynamic-surface-icon{color:var(--foggle-on-surface-variant)}
.dynamic-surface-tabs,.dynamic-surface-footer{display:flex;flex-direction:column;gap:12px;min-width:0}
.dynamic-surface-tab-list{display:flex;flex-wrap:wrap;gap:8px;padding-bottom:8px;border-bottom:1px solid var(--foggle-hairline)}
.dynamic-surface-tab{min-height:44px;min-width:44px;padding:8px 14px;border:1px solid transparent;border-radius:10px;background:transparent;color:var(--foggle-on-surface-variant);font:500 14px/20px var(--foggle-font-sans,"Inter",sans-serif);cursor:pointer;overflow-wrap:anywhere}
.dynamic-surface-tab[aria-selected="true"]{background:var(--foggle-surface-highest);border-color:var(--foggle-outline);color:var(--foggle-on-surface);font-weight:600}
.dynamic-surface-copy-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:48px;padding:12px 18px;border:1px solid var(--foggle-outline);border-radius:10px;background:transparent;color:var(--foggle-on-surface);font:600 14px/20px var(--foggle-font-sans,"Inter",sans-serif);cursor:pointer}
.dynamic-surface-copy-button:hover{background:var(--foggle-surface-highest)}
.dynamic-surface-copy-button:active{border-color:var(--foggle-on-surface-variant)}
.dynamic-surface-copy-button-confirmed{border-color:var(--foggle-ok);color:var(--foggle-ok)}
.dynamic-surface-copy-button:focus-visible,.dynamic-surface-tab:focus-visible,.dynamic-surface-tab-panel:focus-visible,.dynamic-surface-manual-copy-box:focus-visible{outline:2px solid var(--foggle-focus-ring);outline-offset:2px}
.dynamic-surface-manual-copy{display:flex;flex-direction:column;gap:8px}
.dynamic-surface-manual-copy-box{width:100%;min-height:88px;padding:10px 12px;border:1px solid var(--foggle-outline);border-radius:10px;background:var(--foggle-surface-elevated);color:var(--foggle-on-surface);font:400 13px/19px var(--foggle-font-sans,"Inter",sans-serif);resize:vertical}
.dynamic-surface-fallback{margin:0;font-size:14px;line-height:22px;color:var(--foggle-on-surface-variant);overflow-wrap:anywhere}
.dynamic-surface-fallback strong{color:var(--foggle-on-surface);font-weight:600}
code{padding:1px 4px;border-radius:4px;background:var(--foggle-surface-highest);color:var(--foggle-on-surface);font:400 12.5px/18px var(--foggle-font-mono,"JetBrains Mono",ui-monospace,monospace)}
`
