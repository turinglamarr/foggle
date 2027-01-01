import { describe, expect, it } from 'vitest'
import { BASIC_CATALOG_ID, TEXT_VARIANTS } from '../src/catalog.js'
import { readPath, resolveDynamic, writePath } from '../src/protocol/dataModel.js'
import { hasRootComponent, ingestMessages, reduceSurfaceState } from '../src/protocol/surfaceState.js'
import { validateA2uiMessages } from '../src/security/validateMessage.js'

describe('Text heading variants in basic catalog', () => {
  it.each(TEXT_VARIANTS)('accepts Text variant "%s" in compiled schema validation', (variant) => {
    const result = validateA2uiMessages([
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'heading_check',
          catalogId: BASIC_CATALOG_ID,
          components: [{ id: 'root', component: 'Text', text: 'Overview', variant }],
        },
      },
    ])
    expect(result.ok).toBe(true)
  })

  it('rejects unknown Text variants', () => {
    const result = validateA2uiMessages([
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'heading_check',
          catalogId: BASIC_CATALOG_ID,
          components: [{ id: 'root', component: 'Text', text: 'Overview', variant: 'h6' }],
        },
      },
    ])
    expect(result.ok).toBe(false)
  })
})

describe('dataModel writePath array handling and nested binding resolution', () => {
  it('updates nested object fields inside arrays without corrupting the array into an object', () => {
    const initial = {
      items: [
        { name: 'alpha', count: 1 },
        { name: 'beta', count: 2 },
      ],
    }
    const updated = writePath(initial, '/items/0/name', 'gamma')
    expect(Array.isArray(updated.items)).toBe(true)
    expect(updated.items).toEqual([
      { name: 'gamma', count: 1 },
      { name: 'beta', count: 2 },
    ])
    expect(initial.items[0]?.name).toBe('alpha')
  })

  it('replaces, appends, and removes array leaves immutably', () => {
    const initial = { steps: ['visit', 'signup'] }
    const replaced = writePath(initial, '/steps/1', 'checkout')
    expect(replaced.steps).toEqual(['visit', 'checkout'])

    const appended = writePath(replaced, '/steps/-', 'retain')
    expect(appended.steps).toEqual(['visit', 'checkout', 'retain'])

    const removed = writePath(appended, '/steps/0', null)
    expect(removed.steps).toEqual(['checkout', 'retain'])
    expect(initial.steps).toEqual(['visit', 'signup'])
  })

  it('resolves nested @path bindings inside objects and arrays', () => {
    const model = {
      header: { title: 'Checkout funnel', subtitle: 'Last 7 days' },
      metrics: [{ label: 'Conversion', value: 42 }],
    }
    const resolved = resolveDynamic(
      {
        heading: { title: { '@path': '/header/title' }, note: { '@path': '/header/subtitle' } },
        list: [{ name: { '@path': '/metrics/0/label' }, score: { '@path': '/metrics/0/value' } }],
      },
      model,
    )
    expect(resolved).toEqual({
      heading: { title: 'Checkout funnel', note: 'Last 7 days' },
      list: [{ name: 'Conversion', score: 42 }],
    })
    expect(readPath(model, '/metrics/0/label')).toBe('Conversion')
  })
})

describe('surfaceState incremental reducer and structural checks', () => {
  it('reduces messages incrementally across batches without mutating prior state', () => {
    const step1 = reduceSurfaceState({}, [
      {
        version: '1.0',
        createSurface: {
          surfaceId: 's1',
          catalogId: BASIC_CATALOG_ID,
          dataModel: { count: 1 },
        },
      },
    ])
    expect(step1.ok).toBe(true)
    if (!step1.ok) return
    expect(hasRootComponent(step1.surfaces.s1!)).toBe(false)

    const step2 = reduceSurfaceState(step1.surfaces, [
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 's1',
          components: [{ id: 'root', component: 'Text', text: { '@path': '/count' }, variant: 'h1' }],
        },
      },
      {
        version: '1.0',
        updateDataModel: {
          surfaceId: 's1',
          path: '/count',
          value: 2,
        },
      },
    ])
    expect(step2.ok).toBe(true)
    if (!step2.ok) return
    expect(hasRootComponent(step2.surfaces.s1!)).toBe(true)
    expect(step2.surfaces.s1?.dataModel).toEqual({ count: 2 })
    expect(step1.surfaces.s1?.dataModel).toEqual({ count: 1 })
    expect(step1.surfaces.s1?.components).toEqual({})
  })

  it('rejects duplicate component ids within a message', () => {
    const result = ingestMessages([
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'dup',
          catalogId: BASIC_CATALOG_ID,
          components: [
            { id: 'root', component: 'Text', text: 'First' },
            { id: 'root', component: 'Text', text: 'Second' },
          ],
        },
      },
    ])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('duplicate_component_id')
  })

  it('rejects non-empty component lists that omit a root component', () => {
    const result = ingestMessages([
      {
        version: '1.0',
        createSurface: {
          surfaceId: 'no_root',
          catalogId: BASIC_CATALOG_ID,
          components: [{ id: 'heading', component: 'Text', text: 'No root' }],
        },
      },
    ])
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.code).toBe('missing_root_component')
  })
})
