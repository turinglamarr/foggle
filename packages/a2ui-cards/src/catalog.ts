export const BASIC_CATALOG_ID = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json'

export const BASIC_COMPONENT_TYPES = [
  'Text',
  'Image',
  'Icon',
  'Video',
  'AudioPlayer',
  'Row',
  'Column',
  'List',
  'Card',
  'Tabs',
  'Modal',
  'Divider',
  'Button',
  'TextField',
  'CheckBox',
  'ChoicePicker',
  'Slider',
  'DateTimeInput',
] as const

export type BasicComponentType = (typeof BASIC_COMPONENT_TYPES)[number]

export const TEXT_VARIANTS = ['h1', 'h2', 'h3', 'h4', 'h5', 'caption', 'body'] as const

export type TextVariant = (typeof TEXT_VARIANTS)[number]

export const BASIC_FUNCTION_NAMES = [
  'required',
  'regex',
  'length',
  'numeric',
  'email',
  'formatString',
  'formatNumber',
  'formatCurrency',
  'formatDate',
  'pluralize',
  'openUrl',
  'and',
  'or',
  'not',
] as const

export type BasicFunctionName = (typeof BASIC_FUNCTION_NAMES)[number]

export const RENDERER_ONLY_FUNCTIONS = new Set<string>(['openUrl', 'required', 'regex', 'length', 'numeric', 'email'])

export const USER_ACTIVATION_FUNCTIONS = new Set<string>(['openUrl'])

export const ICON_NAMES = [
  'accountCircle',
  'add',
  'arrowBack',
  'arrowForward',
  'attachFile',
  'calendarToday',
  'call',
  'camera',
  'check',
  'close',
  'delete',
  'download',
  'edit',
  'event',
  'error',
  'fastForward',
  'favorite',
  'favoriteOff',
  'folder',
  'help',
  'home',
  'info',
  'locationOn',
  'lock',
  'lockOpen',
  'mail',
  'menu',
  'moreVert',
  'moreHoriz',
  'notificationsOff',
  'notifications',
  'pause',
  'payment',
  'person',
  'phone',
  'photo',
  'play',
  'print',
  'refresh',
  'rewind',
  'search',
  'send',
  'settings',
  'share',
  'shoppingCart',
  'skipNext',
  'skipPrevious',
  'star',
  'starHalf',
  'starOff',
  'stop',
  'upload',
  'visibility',
  'visibilityOff',
  'volumeDown',
  'volumeMute',
  'volumeOff',
  'volumeUp',
  'warning',
] as const

export function isBasicComponentType(value: string): value is BasicComponentType {
  return (BASIC_COMPONENT_TYPES as readonly string[]).includes(value)
}

export function isBasicFunctionName(value: string): value is BasicFunctionName {
  return (BASIC_FUNCTION_NAMES as readonly string[]).includes(value)
}

export const COMPONENT_TAGS: Readonly<Record<BasicComponentType, string>> = {
  Text: 'a2ui-text',
  Image: 'a2ui-image',
  Icon: 'a2ui-icon',
  Video: 'a2ui-video',
  AudioPlayer: 'a2ui-audio-player',
  Row: 'a2ui-row',
  Column: 'a2ui-column',
  List: 'a2ui-list',
  Card: 'a2ui-card',
  Tabs: 'a2ui-tabs',
  Modal: 'a2ui-modal',
  Divider: 'a2ui-divider',
  Button: 'a2ui-button',
  TextField: 'a2ui-text-field',
  CheckBox: 'a2ui-check-box',
  ChoicePicker: 'a2ui-choice-picker',
  Slider: 'a2ui-slider',
  DateTimeInput: 'a2ui-date-time-input',
}
