import { useId, useState } from 'react'
import type { FoggleEventV2 } from '@foggle/core'
import {
  countPayloadFields,
  describePayloadValue,
  envelopeFields,
  metadataFields,
  rawEventJson,
  timestampHint,
} from './eventPayload'
import type { PayloadEntry } from './eventPayload'

type CopyState = 'idle' | 'copied' | 'failed'

function PayloadValueView({ value }: { readonly value: unknown }) {
  const described = describePayloadValue(value)
  if (described.kind === 'leaf') return <span className="event-payload-value">{described.text}</span>
  if (described.entries.length === 0) return <span className="event-payload-value event-payload-empty">{described.emptyLabel}</span>
  return (
    <dl className="event-payload-nested">
      {described.entries.map((entry) => (
        <PayloadRow key={entry.name} entry={entry} />
      ))}
    </dl>
  )
}

function PayloadRow({ entry }: { readonly entry: PayloadEntry }) {
  const hint = timestampHint(entry.name, entry.value)
  return (
    <div className="event-payload-row">
      <dt className="event-payload-key">{entry.name}</dt>
      <dd className="event-payload-cell">
        <PayloadValueView value={entry.value} />
        {hint !== undefined && <span className="event-payload-hint">{hint}</span>}
      </dd>
    </div>
  )
}

function PayloadSection({
  title,
  entries,
  emptyLabel,
}: {
  readonly title: string
  readonly entries: readonly PayloadEntry[]
  readonly emptyLabel: string
}) {
  return (
    <section className="event-payload-section">
      <h4 className="event-payload-heading">
        {title}
        <span className="event-payload-count">{entries.length}</span>
      </h4>
      {entries.length === 0 ? (
        <p className="event-payload-empty">{emptyLabel}</p>
      ) : (
        <dl className="event-payload-list">
          {entries.map((entry) => (
            <PayloadRow key={entry.name} entry={entry} />
          ))}
        </dl>
      )}
    </section>
  )
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function copyLabel(state: CopyState): string {
  if (state === 'copied') return 'Copied'
  if (state === 'failed') return 'Copy failed'
  return 'Copy JSON'
}

function RawJsonBlock({ event }: { readonly event: FoggleEventV2 }) {
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const json = rawEventJson(event)
  const copy = () => {
    void writeClipboard(json).then((copied) => setCopyState(copied ? 'copied' : 'failed'))
  }
  return (
    <section className="event-payload-section event-payload-raw">
      <h4 className="event-payload-heading">
        Raw JSON
        <button type="button" className="event-payload-copy" onClick={copy}>
          {copyLabel(copyState)}
        </button>
      </h4>
      <pre className="event-payload-json" tabIndex={0} aria-label="Raw JSON payload">
        {json}
      </pre>
    </section>
  )
}

/** Full stored payload of one event: every envelope field, every metadata key, and the raw JSON. */
export function EventPayloadInspector({ event }: { readonly event: FoggleEventV2 }) {
  return (
    <div className="event-payload" aria-label="Event details">
      <PayloadSection title="Event fields" entries={envelopeFields(event)} emptyLabel="No event fields" />
      <PayloadSection
        title="Metadata"
        entries={metadataFields(event)}
        emptyLabel="This event carries no metadata."
      />
      <RawJsonBlock event={event} />
    </div>
  )
}

export function EventPayloadDisclosure({ event }: { readonly event: FoggleEventV2 }) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const fieldCount = countPayloadFields(event)
  return (
    <div className="event-payload-disclosure">
      <button
        type="button"
        className="event-payload-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Hide event details' : 'Event details'}
        <span className="event-payload-count">{fieldCount} fields</span>
      </button>
      <div id={panelId} hidden={!open}>
        {open && <EventPayloadInspector event={event} />}
      </div>
    </div>
  )
}
