export type DependencyMarkIdentifier = 'plaid' | 'stripe'

export interface DependencyBrandMark {
  readonly markIdentifier: DependencyMarkIdentifier
  readonly viewBox: string
  readonly fillRule: 'evenodd' | 'nonzero'
  readonly pathData: string
}

const DEPENDENCY_BRAND_MARKS: ReadonlyMap<string, DependencyBrandMark> = new Map<string, DependencyBrandMark>([
  ['plaid', { markIdentifier: 'plaid', viewBox: '0 0 28 29', fillRule: 'evenodd', pathData: 'M25.7629 26.2628L28 17.5309L24.9691 14.5001L27.9999 11.4691L25.7628 2.73706L17.0309 0.5L14.0001 3.531L10.969 0.50014L2.23706 2.73734L0 11.4691L3.03128 14.4999L0.00014 17.531L2.2372 26.2629L10.9691 28.5L14.0001 25.469L17.031 28.4999L25.7629 26.2628ZM15.7321 23.7371L18.6186 20.8505L22.2912 24.5233L17.6956 25.7007L15.7321 23.7371ZM11.1136 9.88154L14.0003 6.99502L16.8868 9.8814L14.0001 12.7679L11.1136 9.88154ZM12.2682 14.5L9.38154 17.3865L6.49502 14.5L9.38154 11.6135L12.2682 14.5ZM18.6187 11.6133L21.5053 14.5L18.6186 17.3865L15.7321 14.5L18.6187 11.6133ZM16.8867 19.1186L14.0001 22.0051L11.1135 19.1185L14.0001 16.2319L16.8867 19.1186ZM10.3044 25.7007L5.70864 24.5233L9.38154 20.8504L12.2682 23.7371L10.3044 25.7007ZM4.76308 16.2319L7.6496 19.1185L3.9767 22.7914L2.7993 18.1957L4.76308 16.2319ZM3.9767 6.20836L7.64974 9.8814L4.76308 12.7681L2.7993 10.8041L3.9767 6.20836ZM12.2683 5.26294L9.38168 8.1496L5.70892 4.4767L10.3047 3.2993L12.2683 5.26294ZM17.6959 3.2993L22.2915 4.4767L18.6186 8.14946L15.7321 5.26294L17.6959 3.2993ZM23.2372 12.7681L20.3505 9.8814L24.0233 6.20878L25.2007 10.8046L23.2372 12.7681ZM24.0233 22.7914L20.3505 19.1186L23.2372 16.2321L25.2007 18.1957L24.0233 22.7914Z' }],
  ['stripe', { markIdentifier: 'stripe', viewBox: '0 0 24 24', fillRule: 'nonzero', pathData: 'M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697 0 12.165 0 9.667 0 7.589.654 6.104 1.872 4.56 3.147 3.757 4.992 3.757 7.218c0 4.039 2.467 5.76 6.476 7.219 2.585.92 3.445 1.574 3.445 2.583 0 .98-.84 1.545-2.354 1.545-1.875 0-4.965-.921-6.99-2.109l-.9 5.555C5.175 22.99 8.385 24 11.714 24c2.641 0 4.843-.624 6.328-1.813 1.664-1.305 2.525-3.236 2.525-5.732 0-4.128-2.524-5.851-6.594-7.305h.003z' }],
])

const WORD_SEPARATOR = /\s+/
const NON_ALPHANUMERIC = /[^A-Za-z0-9]/g

function wordsOf(dependencyServiceName: string): readonly string[] {
  return dependencyServiceName.trim().split(WORD_SEPARATOR)
}

export function resolveDependencyBrandMark(
  dependencyMarkIdentifier: unknown,
  dependencyServiceName: string,
): DependencyBrandMark | undefined {
  if (dependencyMarkIdentifier !== undefined) {
    return typeof dependencyMarkIdentifier === 'string' ? DEPENDENCY_BRAND_MARKS.get(dependencyMarkIdentifier) : undefined
  }
  return DEPENDENCY_BRAND_MARKS.get((wordsOf(dependencyServiceName)[0] ?? '').toLowerCase())
}

export function deriveDependencyMonogram(dependencyServiceName: string): string {
  const [firstWord = '', nextWord = ''] = wordsOf(dependencyServiceName)
    .map((word) => word.replace(NON_ALPHANUMERIC, ''))
    .filter((word) => word.length > 0)
  const monogram = firstWord.length === 1 ? firstWord + nextWord.slice(0, 1) : firstWord.slice(0, 2)
  return monogram.toUpperCase()
}
