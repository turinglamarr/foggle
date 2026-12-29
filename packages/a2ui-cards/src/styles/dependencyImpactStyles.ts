import { css } from 'lit'

const darkDependencyImpactTheme = css`
--dependency-impact-service-name-color:#FFFFFF;
--dependency-impact-specular-highlight:rgba(255,255,255,0.06);
--dependency-impact-status-surface:rgba(244,63,94,0.14);
--dependency-impact-status-border:rgba(244,63,94,0.36);
--dependency-impact-status-text:#FDA4AF;
--dependency-impact-button-hover-surface:rgba(255,255,255,0.04);`

const lightDependencyImpactTheme = css`
--dependency-impact-service-name-color:#111318;
--dependency-impact-specular-highlight:transparent;
--dependency-impact-status-surface:#FEE2E2;
--dependency-impact-status-border:#FCA5A5;
--dependency-impact-status-text:#991B1B;
--dependency-impact-button-hover-surface:rgba(17,19,24,0.04);`

export const dependencyImpactStyles = css`
:host{${darkDependencyImpactTheme}}
:host-context([data-theme="light"]),:host([data-theme="light"]){${lightDependencyImpactTheme}}
@media (prefers-color-scheme:light){:host(:not([data-theme="dark"])){${lightDependencyImpactTheme}}}
:host-context([data-theme="dark"]),:host([data-theme="dark"]){${darkDependencyImpactTheme}}
.dependency-impact-card{container-type:inline-size;container-name:dependency-impact-card;display:flex;flex-direction:column;gap:16px;width:100%;min-width:0;min-height:var(--foggle-card-min-height,auto);padding:20px;border-radius:var(--foggle-radius-card);background:var(--foggle-surface);border:1px solid var(--foggle-card-border-color,var(--foggle-hairline));box-shadow:inset 0 1px 0 var(--dependency-impact-card-specular-highlight,var(--dependency-impact-specular-highlight));color:var(--foggle-on-surface)}
.dependency-impact-card :is(p,h2,h3,dl,dd,ol){margin:0}
.dependency-impact-card ol{padding:0;list-style:none}
.dependency-impact-upstream{display:flex;flex-direction:column;gap:12px}
.dependency-impact-eyebrow-row{display:flex;align-items:center;justify-content:space-between;gap:12px}
.dependency-impact-eyebrow,.dependency-impact-connector-label{font-size:11px;line-height:16px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:var(--foggle-muted)}
.dependency-impact-started{display:inline-flex;align-items:center;gap:8px;white-space:nowrap;font-size:12px;line-height:16px;font-weight:500;color:var(--foggle-on-surface-variant);font-variant-numeric:tabular-nums}
.dependency-impact-live-dot{position:relative;width:8px;height:8px;border-radius:50%;background:var(--foggle-err);flex:none}
.dependency-impact-live-dot::after{content:"";position:absolute;inset:-4px;border-radius:50%;border:1px solid var(--foggle-err);opacity:0;animation:dependency-impact-live-pulse 2s ease-out infinite}
@keyframes dependency-impact-live-pulse{0%{transform:scale(0.5);opacity:0.7}100%{transform:scale(1.3);opacity:0}}
.dependency-impact-cause-row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.dependency-impact-service-identity{display:inline-flex;align-items:center;gap:10px;min-width:0}
.dependency-impact-mark-tile{flex:none;width:28px;height:28px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;background:#171A22;border:1px solid rgba(255,255,255,0.10);box-shadow:inset 0 1px 0 rgba(255,255,255,0.08);color:#F1F3F8}
.dependency-impact-mark-icon{display:block;width:18px;height:18px}
.dependency-impact-mark-tile[data-dependency-mark="plaid"] .dependency-impact-mark-icon{width:17.4px}
.dependency-impact-mark-monogram{font-size:11px;line-height:1;font-weight:600;letter-spacing:0.04em;text-indent:0.04em;color:#E2E7F0}
.dependency-impact-service-name{font-size:16px;line-height:24px;font-weight:600;letter-spacing:-0.01em;color:var(--dependency-impact-service-name-color);min-width:0;overflow-wrap:anywhere}
.dependency-impact-status-badge{position:relative;display:inline-flex;align-items:center;gap:6px;max-width:100%;padding:3px 8px;border-radius:6px;background:var(--dependency-impact-status-surface);border:1px solid var(--dependency-impact-status-border);color:var(--dependency-impact-status-text);font-size:12px;line-height:16px;font-weight:600;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.dependency-impact-status-code{font-weight:700}
.dependency-impact-telemetry{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));padding-top:12px;border-top:1px solid var(--foggle-hairline)}
.dependency-impact-telemetry-item{display:flex;flex-direction:column;gap:4px;min-width:0;padding-right:16px}
.dependency-impact-telemetry-item+.dependency-impact-telemetry-item{padding-left:16px;border-left:1px solid var(--foggle-hairline)}
.dependency-impact-telemetry-item:last-child{padding-right:0}
.dependency-impact-telemetry-label{font-size:12px;line-height:16px;color:var(--foggle-muted)}
.dependency-impact-telemetry-value{display:flex;align-items:baseline;flex-wrap:wrap;column-gap:6px;font-size:20px;line-height:24px;font-weight:600;letter-spacing:-0.02em;font-variant-numeric:tabular-nums;color:var(--foggle-on-surface);overflow-wrap:anywhere}
.dependency-impact-telemetry-delta{font-size:12px;line-height:16px;font-weight:600;letter-spacing:0;white-space:nowrap;color:var(--foggle-err)}
.dependency-impact-connector{display:flex;align-items:center;gap:12px}
.dependency-impact-connector-line{flex:1 1 auto;height:1px;background:var(--foggle-hairline)}
.dependency-impact-connector-label{display:inline-flex;align-items:center;gap:6px;min-width:0}
.dependency-impact-connector-arrow{width:14px;height:14px;flex:none;color:var(--foggle-on-surface-variant)}
.dependency-impact-downstream{display:flex;flex-direction:column}
.dependency-impact-row{display:flex;flex-direction:column;gap:8px;padding:12px 0}
.dependency-impact-row:first-child{padding-top:0}
.dependency-impact-row:last-child{padding-bottom:0}
.dependency-impact-row+.dependency-impact-row{border-top:1px solid var(--foggle-hairline)}
.dependency-impact-row-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}
.dependency-impact-flow-name{font-size:14px;line-height:20px;font-weight:600;color:var(--foggle-on-surface);min-width:0;overflow-wrap:anywhere}
.dependency-impact-severity{display:inline-flex;align-items:center;gap:6px;flex:none;font-size:12px;line-height:16px;font-weight:600}
.dependency-impact-severity-marker{width:8px;height:8px;flex:none;background:currentColor}
.dependency-impact-severity[data-severity-level="critical"]{color:var(--foggle-err)}
.dependency-impact-severity[data-severity-level="critical"] .dependency-impact-severity-marker{border-radius:2px}
.dependency-impact-severity[data-severity-level="high"]{color:var(--foggle-warn)}
.dependency-impact-severity[data-severity-level="high"] .dependency-impact-severity-marker{border-radius:50%}
.dependency-impact-severity[data-severity-level="elevated"]{color:var(--foggle-on-surface-variant)}
.dependency-impact-severity[data-severity-level="elevated"] .dependency-impact-severity-marker{background:transparent;border:1.5px solid currentColor;border-radius:50%}
.dependency-impact-row-measure{display:grid;grid-template-columns:minmax(0,1fr) 120px;align-items:center;gap:16px}
.dependency-impact-row-detail{font-size:13px;line-height:18px;color:var(--foggle-on-surface-variant);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.dependency-impact-row-detail strong{font-weight:600;color:var(--foggle-on-surface)}
.dependency-impact-bar{display:block;width:100%;height:4px;border-radius:999px;background:var(--foggle-track);overflow:hidden}
.dependency-impact-bar-fill{fill:var(--foggle-bar-snag)}
.dependency-impact-copy-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:48px;padding:12px 18px;border:1px solid var(--foggle-outline);border-radius:10px;margin-top:var(--foggle-card-primary-action-margin-top,0);background:transparent;color:var(--foggle-on-surface);font:600 14px/20px var(--foggle-font-sans,"Inter",sans-serif);cursor:pointer;transition:background-color 120ms ease,border-color 120ms ease}
.dependency-impact-copy-button:hover{background:var(--dependency-impact-button-hover-surface)}
.dependency-impact-copy-button:active{border-color:var(--foggle-on-surface-variant)}
.dependency-impact-copy-button:focus-visible{outline:2px solid var(--foggle-focus-ring);outline-offset:2px}
.dependency-impact-copy-icon{width:16px;height:16px;flex:none;color:var(--foggle-on-surface-variant)}
.dependency-impact-visually-hidden{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
@container dependency-impact-card (max-width:400px){
.dependency-impact-row-measure{grid-template-columns:minmax(0,1fr);gap:8px}
.dependency-impact-telemetry-item{padding-right:12px}
.dependency-impact-telemetry-item+.dependency-impact-telemetry-item{padding-left:12px}
.dependency-impact-telemetry-item:last-child{padding-right:0}
}
@container dependency-impact-card (max-width:330px){.dependency-impact-telemetry-value{font-size:18px;line-height:22px}}
@media (prefers-reduced-motion:reduce){.dependency-impact-live-dot::after{animation:none}.dependency-impact-copy-button{transition:none}}
`
