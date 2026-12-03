import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseSync } from 'vite'
import arabic from '../src/lib/translations/ar.js'
import {
  LANGUAGE_STORAGE_KEY,
  getLanguage,
  getLocale,
  initializeLanguage,
  setLanguage,
  setPageTitle,
  subscribeLanguage,
  t,
  formatNumber,
} from '../src/lib/language.js'
import { calendarTime, daySlot, slotRange } from '../src/lib/calendar.js'
import { FIXING_TEXT_FIELDS } from '../../shared/fixing-report.js'
import { INSTALLATION_TEXT_FIELDS } from '../../shared/installation-report.js'
import { SMALL_HORSEPOWER_FIELDS } from '../../shared/small-horsepower-report.js'
import {
  OVERLOOK_TEXT_FIELDS,
  OVERLOOK_ACCEPTANCE_OPTIONS,
} from '../../shared/overlook-report.js'
import {
  CUSTOMER_RATINGS,
  PRICE_FAIRNESS_OPTIONS,
} from '../../shared/customer-review.js'
import {
  FIXING_MAINTENANCE_TYPES,
  INTERNAL_TASK_SUBTYPES,
  JOB_TITLES,
  TASK_TYPES_BY_JOB_TITLE,
  TASK_STATUS_LABELS,
} from '../../shared/tasks.js'
import { USER_ROLES, roleLabel } from '../../shared/roles.js'

beforeEach(() => setLanguage('en'))

function browser(t) {
  const stored = new Map()
  const events = new Map()
  const objects = {
    localStorage: {
      getItem: (key) => stored.get(key) ?? null,
      setItem: (key, value) => stored.set(key, value),
    },
    document: { documentElement: { lang: 'en', dir: 'ltr' }, title: '' },
    window: {
      addEventListener: (event, handler) => events.set(event, handler),
    },
  }
  for (const [key, value] of Object.entries(objects)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else delete globalThis[key]
    })
  }
  return { ...objects, stored, events }
}

test('the selected language persists and updates page direction, titles, and subscribers', (testContext) => {
  const { document, stored } = browser(testContext)
  let changes = 0
  const unsubscribe = subscribeLanguage(() => changes++)
  testContext.after(unsubscribe)
  setPageTitle('TJ | My tasks')
  setLanguage('ar')
  assert.equal(getLanguage(), 'ar')
  assert.equal(getLocale(), 'ar-EG')
  assert.equal(stored.get(LANGUAGE_STORAGE_KEY), 'ar')
  assert.equal(document.documentElement.lang, 'ar')
  assert.equal(document.documentElement.dir, 'rtl')
  assert.equal(document.title, 'TJ | مهامي')
  assert.equal(t('Sign out'), 'تسجيل الخروج')
  setLanguage('en')
  assert.equal(document.documentElement.dir, 'ltr')
  assert.equal(document.title, 'TJ | My tasks')
  assert.equal(t('Sign out'), 'Sign out')
  assert.equal(changes, 2)
  setLanguage('invalid')
  assert.equal(getLanguage(), 'en')
})

test('saved preferences load on startup and follow changes from another tab', (testContext) => {
  const { stored, document, events } = browser(testContext)
  stored.set(LANGUAGE_STORAGE_KEY, 'ar')
  initializeLanguage()
  assert.equal(getLanguage(), 'ar')
  assert.equal(document.documentElement.dir, 'rtl')
  stored.set(LANGUAGE_STORAGE_KEY, 'en')
  events.get('storage')({ key: LANGUAGE_STORAGE_KEY })
  assert.equal(getLanguage(), 'en')
  stored.set(LANGUAGE_STORAGE_KEY, 'ar')
  events.get('storage')({ key: 'unrelated.preference' })
  assert.equal(getLanguage(), 'en')
})

test('blocked storage does not prevent language switching', (testContext) => {
  const { localStorage } = browser(testContext)
  localStorage.getItem = () => {
    throw new Error('Storage blocked')
  }
  localStorage.setItem = () => {
    throw new Error('Storage blocked')
  }
  initializeLanguage()
  assert.equal(getLanguage(), 'en')
  setLanguage('ar')
  assert.equal(t('My tasks'), 'مهامي')
})

test('translations preserve names and user-entered values in messages', () => {
  setLanguage('ar')
  const name = 'Alex <script> & أحمد {count}'
  assert.equal(
    t('Assign {publicName}', { publicName: name }),
    `إسناد المهمة إلى ${name}`,
  )
  assert.equal(t('Account deleted for Alex Smith.'), 'تم حذف حساب Alex Smith.')
  assert.equal(
    t('Unknown customer-entered model'),
    'Unknown customer-entered model',
  )
  assert.equal(t(' Notes '), ' ملاحظات ')
  assert.equal(t(undefined), undefined)
})

test('dynamic validation messages and activity notices translate without changing saved values', () => {
  setLanguage('ar')
  assert.equal(
    t('Provide recommended horsepower (up to 100 characters).'),
    'أدخل القدرة الموصى بها بالحصان (بحد أقصى 100 حرفًا).',
  )
  assert.equal(
    t(
      'Amount paid must be a nonnegative amount with up to two decimal places.',
    ),
    'يجب أن يكون المبلغ المدفوع مبلغًا لا يقل عن صفر وبحد أقصى منزلتين عشريتين.',
  )
  assert.equal(
    t(
      'Cleared 37 activity records. New activity will continue to be recorded.',
    ),
    'تم مسح سجلات النشاط وعددها 37. سيستمر تسجيل النشاط الجديد.',
  )
  assert.equal(t('No'), 'لا')
  assert.equal(OVERLOOK_ACCEPTANCE_OPTIONS[1], 'No')
})

test('Arabic calendar labels and numbers retain Cairo instants and machine-readable input values', () => {
  const english = daySlot('2026-11-21')
  setLanguage('ar')
  const slot = daySlot('2026-11-21')
  assert.deepEqual(slot, english)
  assert.equal(slot.start, '2026-11-21T09:00')
  assert.deepEqual(slotRange(slot), {
    startAt: '2026-11-21T07:00:00.000Z',
    endAt: '2026-11-21T08:00:00.000Z',
  })
  assert.match(
    calendarTime('2026-11-21').toFormat('LLLL yyyy'),
    /[\u0600-\u06ff]/,
  )
  assert.equal(formatNumber(1234), new Intl.NumberFormat('ar-EG').format(1234))
})

function walk(node, visitor) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    node.forEach((child) => walk(child, visitor))
    return
  }
  visitor(node)
  for (const [key, child] of Object.entries(node))
    if (!['start', 'end', 'loc', 'comments'].includes(key)) walk(child, visitor)
}

test('all static interface translations and shared form labels have Arabic entries', () => {
  const directory = fileURLToPath(new URL('../src/', import.meta.url))
  const sources = readdirSync(directory, { recursive: true }).filter((file) =>
    file.endsWith('.jsx'),
  )
  for (const file of sources) {
    const { program, errors } = parseSync(
      file,
      readFileSync(`${directory}${file}`, 'utf8'),
    )
    assert.deepEqual(errors, [])
    walk(program, (node) => {
      if (
        node.type === 'CallExpression' &&
        node.callee.name === 't' &&
        typeof node.arguments[0]?.value === 'string'
      )
        assert.ok(
          Object.hasOwn(arabic, node.arguments[0].value.trim()),
          `${file}: ${node.arguments[0].value}`,
        )
    })
  }
  const labels = [
    ...[
      ...FIXING_TEXT_FIELDS,
      ...INSTALLATION_TEXT_FIELDS,
      ...SMALL_HORSEPOWER_FIELDS,
      ...OVERLOOK_TEXT_FIELDS,
      ...CUSTOMER_RATINGS,
      ...PRICE_FAIRNESS_OPTIONS,
    ].map(({ label }) => label),
    ...JOB_TITLES,
    ...Object.values(TASK_TYPES_BY_JOB_TITLE).flatMap(Object.values),
    ...Object.values(FIXING_MAINTENANCE_TYPES),
    ...Object.values(INTERNAL_TASK_SUBTYPES),
    ...Object.values(TASK_STATUS_LABELS),
    ...USER_ROLES.map(roleLabel),
    ...OVERLOOK_ACCEPTANCE_OPTIONS,
  ]
  for (const label of labels)
    assert.match(arabic[label] || '', /[\u0600-\u06ff]/, label)
})

test('Arabic templates keep interpolation parameters valid', () => {
  for (const [source, translated] of Object.entries(arabic)) {
    assert.match(translated, /[\u0600-\u06ff]/, source)
    const sourceNames = new Set(
      [...source.matchAll(/\{(\w+)\}/g)].map((match) => match[1]),
    )
    const targetNames = new Set(
      [...translated.matchAll(/\{(\w+)\}/g)].map((match) => match[1]),
    )
    assert.deepEqual(targetNames, sourceNames, source)
  }
})
