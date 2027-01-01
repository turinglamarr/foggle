import { css } from 'lit'

const lightTokens = css`color-scheme:light;--foggle-ambient-canvas:#EEF0F3;--foggle-stage-surface:#F6F7F9;--foggle-card-surface:#FFFFFF;--foggle-focal-row-surface:#F7F8FA;--foggle-recessed-footer-surface:#F9FAFB;--foggle-card-border:rgba(15,23,42,0.09);--foggle-hairline-divider:rgba(15,23,42,0.07);--foggle-ink-primary:#181B20;--foggle-ink-secondary:#58606E;--foggle-ink-muted:#5B6270;--foggle-ink-neutral-value:#4A5160;--foggle-sync-pip:#7D8696;--foggle-bar-track:#E8EBF0;--foggle-bar-fill-neutral:#949EB0;--foggle-focal-terracotta-text:#A63F29;--foggle-focal-terracotta-bar:#BA4A32;--foggle-skeleton-base:#ECEFF4;--foggle-skeleton-highlight:#E2E6EE;--foggle-cta-background:#313744;--foggle-cta-background-hover:#272D38;--foggle-cta-background-active:#1F242E;--foggle-cta-border:#262B36;--foggle-cta-ink:#FFFFFF;--foggle-focus-ring:#313744;--foggle-card-shadow:0 1px 2px rgba(15,23,42,0.03),0 6px 20px -8px rgba(15,23,42,0.06);--foggle-cta-shadow:inset 0 1px 0 rgba(255,255,255,0.14),0 1px 2px rgba(15,23,42,0.08);`

const darkTokens = css`color-scheme:dark;--foggle-ambient-canvas:#090A0D;--foggle-stage-surface:#0D0F12;--foggle-card-surface:#14171C;--foggle-focal-row-surface:#1B1F27;--foggle-recessed-footer-surface:#111318;--foggle-card-border:rgba(255,255,255,0.09);--foggle-hairline-divider:rgba(255,255,255,0.07);--foggle-ink-primary:#ECEEF2;--foggle-ink-secondary:#969EAD;--foggle-ink-muted:#9199A8;--foggle-ink-neutral-value:#A7AFBE;--foggle-sync-pip:#757E90;--foggle-bar-track:#262B35;--foggle-bar-fill-neutral:#656E80;--foggle-focal-terracotta-text:#E4856F;--foggle-focal-terracotta-bar:#DF7D67;--foggle-skeleton-base:#1E222B;--foggle-skeleton-highlight:#272D38;--foggle-cta-background:#2A2F3A;--foggle-cta-background-hover:#343A47;--foggle-cta-background-active:#232832;--foggle-cta-border:rgba(255,255,255,0.15);--foggle-cta-ink:#F3F5F8;--foggle-focus-ring:#C5CBD6;--foggle-card-shadow:0 1px 2px rgba(0,0,0,0.35),0 10px 26px -10px rgba(0,0,0,0.55);--foggle-cta-shadow:inset 0 1px 0 rgba(255,255,255,0.08),0 1px 2px rgba(0,0,0,0.25);`

export const performanceOpportunitiesStyles = css`
:host{display:block;width:100%;max-width:460px;min-width:0;container-type:inline-size;container-name:foggle-card;font-family:var(--foggle-font-sans,'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif);font-feature-settings:'cv02','cv03','cv04','cv11';-webkit-font-smoothing:antialiased;${darkTokens}}
:host-context([data-theme='light']),:host([data-theme='light']){${lightTokens}}
@media (prefers-color-scheme:light){:host(:not([data-theme='dark'])){${lightTokens}}}
:host-context([data-theme='dark']),:host([data-theme='dark']){${darkTokens}}
*,*::before,*::after{box-sizing:border-box}
.foggle-card{display:flex;flex-direction:column;width:100%;min-width:0;overflow:hidden;border-radius:14px;border:1px solid var(--foggle-card-border);background:var(--foggle-card-surface);box-shadow:var(--foggle-card-shadow);color:var(--foggle-ink-primary)}
.card-body{display:flex;flex-direction:column;gap:14px;padding:20px 20px 14px;min-width:0}
.card-header{display:flex;align-items:baseline;justify-content:space-between;gap:12px;min-width:0}
.card-title{margin:0;font-size:15px;font-weight:600;line-height:1.3;letter-spacing:-0.015em;color:var(--foggle-ink-primary);min-width:0;overflow-wrap:break-word}
.card-meta{flex-shrink:0;font-size:12px;font-weight:450;line-height:1.4;color:var(--foggle-ink-muted);font-variant-numeric:tabular-nums;white-space:nowrap}
.opportunity-list{display:flex;flex-direction:column;gap:4px;margin:0;padding:0;list-style:none;min-width:0}
.opportunity-row{display:flex;flex-direction:column;gap:8px;min-height:52px;padding:11px 12px;border-radius:10px;min-width:0}
.opportunity-row--focal{background:var(--foggle-focal-row-surface);border:1px solid var(--foggle-hairline-divider)}
.row-text-group{display:flex;flex-direction:column;gap:2px;min-width:0}
.row-top-line{display:flex;align-items:baseline;justify-content:space-between;gap:8px;min-width:0}
.focal-eyebrow{font-size:11px;font-weight:600;line-height:1.3;letter-spacing:0.01em;color:var(--foggle-focal-terracotta-text);min-width:0;overflow-wrap:break-word}
.row-title{margin:0;font-size:13.5px;font-weight:550;line-height:1.3;letter-spacing:-0.01em;color:var(--foggle-ink-primary);min-width:0;overflow-wrap:break-word}
.row-metric{flex-shrink:0;font-size:13px;font-weight:500;line-height:1.3;color:var(--foggle-ink-neutral-value);font-variant-numeric:tabular-nums;white-space:nowrap}
.row-metric--focal{font-weight:600;color:var(--foggle-focal-terracotta-text)}
.row-subtext{margin:0;font-size:12px;font-weight:400;line-height:1.4;color:var(--foggle-ink-secondary);font-variant-numeric:tabular-nums;overflow-wrap:break-word}
.micro-bar-track{width:100%;height:3px;border-radius:99px;background:var(--foggle-bar-track);overflow:hidden}
.micro-bar-fill{display:block;height:100%;border-radius:99px;background:var(--foggle-bar-fill-neutral)}
.micro-bar-fill--focal{background:var(--foggle-focal-terracotta-bar)}
.bar-w-0{width:0%}.bar-w-5{width:5%}.bar-w-10{width:10%}.bar-w-15{width:15%}.bar-w-20{width:20%}.bar-w-25{width:25%}.bar-w-30{width:30%}.bar-w-35{width:35%}.bar-w-40{width:40%}.bar-w-45{width:45%}.bar-w-50{width:50%}.bar-w-55{width:55%}.bar-w-60{width:60%}.bar-w-65{width:65%}.bar-w-70{width:70%}.bar-w-75{width:75%}.bar-w-80{width:80%}.bar-w-85{width:85%}.bar-w-90{width:90%}.bar-w-95{width:95%}.bar-w-100{width:100%}
.state-copy-block{display:flex;flex-direction:column;gap:4px;min-width:0}
.state-title{margin:0;font-size:14.5px;font-weight:600;line-height:1.35;letter-spacing:-0.015em;color:var(--foggle-ink-primary)}
.state-description{margin:0;font-size:12.5px;font-weight:400;line-height:1.5;color:var(--foggle-ink-secondary);overflow-wrap:break-word}
.recessed-footer{display:flex;flex-direction:column;gap:12px;padding:13px 20px 18px;background:var(--foggle-recessed-footer-surface);border-top:1px solid var(--foggle-hairline-divider);min-width:0}
.recessed-footer--passive{padding:12px 20px 14px}
.sync-line{display:flex;align-items:center;gap:7px;min-width:0}
.sync-pip{width:5px;height:5px;border-radius:50%;flex-shrink:0;background:var(--foggle-sync-pip)}
.sync-caption{margin:0;font-size:12px;font-weight:450;line-height:1.4;color:var(--foggle-ink-muted);font-variant-numeric:tabular-nums;overflow-wrap:break-word}
.send-to-agent-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;width:100%;height:48px;padding:0 16px;border-radius:10px;border:1px solid var(--foggle-cta-border);background:var(--foggle-cta-background);color:var(--foggle-cta-ink);box-shadow:var(--foggle-cta-shadow);font-family:inherit;font-size:13.5px;font-weight:550;line-height:1;letter-spacing:-0.005em;cursor:pointer;transition:background-color 140ms ease}
.send-to-agent-button:hover{background:var(--foggle-cta-background-hover)}
.send-to-agent-button:active{background:var(--foggle-cta-background-active)}
.send-to-agent-button:focus-visible{outline:2px solid var(--foggle-focus-ring);outline-offset:2px}
.send-to-agent-icon{width:14px;height:14px;flex-shrink:0}
.skeleton-bar{display:block;border-radius:6px;background:linear-gradient(90deg,var(--foggle-skeleton-base) 0%,var(--foggle-skeleton-highlight) 50%,var(--foggle-skeleton-base) 100%);background-size:200% 100%;animation:foggle-skeleton-shimmer 1.6s ease-in-out infinite}
.skeleton-header-title{width:34%;height:14px}
.skeleton-header-meta{width:18%;height:12px}
.skeleton-row-eyebrow{width:28%;height:10px}
.skeleton-row-title{width:48%;height:13px}
.skeleton-row-subtext{width:68%;height:11px}
.skeleton-row-metric{width:44px;height:13px;flex-shrink:0}
.skeleton-footer-caption{width:46%;height:11px}
@keyframes foggle-skeleton-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
@container foggle-card (max-width:400px){.card-body{gap:12px;padding:18px 16px 14px}.recessed-footer{padding:12px 16px 16px}.recessed-footer--passive{padding:12px 16px 14px}}
@media (prefers-reduced-motion:reduce){.send-to-agent-button{transition:none}.skeleton-bar{animation:none;background:var(--foggle-skeleton-base)}}
`
