const CIRCLE = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z'
const CALENDAR = 'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM4 10h16M8 3v4M16 3v4'
const PERSON = 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4.5 20a7.5 6 0 0 1 15 0'
const SHIELD_LOCK = 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v9H6z'
const GENERIC_ICON_PATH = 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'

const ICON_PATH_BY_NAME: ReadonlyMap<string, string> = new Map([
  ['accountCircle', `${CIRCLE}M12 8a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM7 18.5a6 5 0 0 1 10 0`],
  ['add', 'M12 5v14M5 12h14'],
  ['arrowBack', 'M19 12H5M11 6l-6 6 6 6'],
  ['arrowForward', 'M5 12h14M13 6l6 6-6 6'],
  ['calendarToday', CALENDAR],
  ['check', 'M5 12.5l4.5 4.5L19 7.5'],
  ['close', 'M6 6l12 12M18 6L6 18'],
  ['error', CIRCLE + 'M12 7.5v5.5M12 16.5v.01'],
  ['event', CALENDAR + 'M11 14h5'],
  ['help', CIRCLE + 'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 17v.01'],
  ['home', 'M4 11l8-7 8 7M6 10v10h12V10'],
  ['info', CIRCLE + 'M12 11v5.5M12 7.5v.01'],
  ['lock', SHIELD_LOCK],
  ['payment', 'M4 6h16v12H4zM4 10h16M8 14.5h3'],
  ['person', PERSON],
  ['refresh', 'M19 12a7 7 0 1 1-2-4.9M19 4v4h-4'],
  ['search', 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l4 4'],
  ['shoppingCart', 'M3 4h2.5l2.5 11h10l2-8H6.5M9 19v.01M17 19v.01'],
  ['star', 'M12 4l2.5 5.2 5.5.8-4 4 1 5.6-5-2.7-5 2.7 1-5.6-4-4 5.5-.8z'],
  ['visibility', 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'],
  ['warning', 'M12 4l9 16H3zM12 10v4.5M12 17.5v.01'],
])

export function dynamicSurfaceIconPath(iconName: string): string {
  return ICON_PATH_BY_NAME.get(iconName) ?? GENERIC_ICON_PATH
}
