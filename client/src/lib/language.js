import arabic from './translations/ar.js'

export const LANGUAGE_STORAGE_KEY = 'tj.language'
const listeners = new Set()
const caseKeys = new Map(
  Object.keys(arabic).map((key) => [key.toLowerCase(), key]),
)
let language = readLanguage()
let pageTitle = 'TJ | Workspace'

function readLanguage() {
  try {
    return globalThis.localStorage?.getItem(LANGUAGE_STORAGE_KEY) === 'ar'
      ? 'ar'
      : 'en'
  } catch {
    return 'en'
  }
}

export const getLanguage = () => language
export const getLocale = () => (language === 'ar' ? 'ar-EG' : 'en-GB')

const patterns = Object.keys(arabic)
  .filter(
    (key) =>
      /\{\w+\}/.test(key) && key.replace(/\{\w+\}/g, '').trim().length >= 4,
  )
  .map((key) => {
    const names = []
    const expression = key
      .split(/(\{\w+\})/)
      .map((part) => {
        if (/^\{\w+\}$/.test(part)) {
          names.push(part.slice(1, -1))
          return '(.+?)'
        }
        return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      })
      .join('')
    return { key, names, expression: new RegExp(`^${expression}$`, 's') }
  })

export function t(source, values = {}) {
  if (typeof source !== 'string') return source
  const key = source.trim()
  let translated = source
  let parameters = values
  if (language === 'ar') {
    const catalogKey = Object.hasOwn(arabic, key)
      ? key
      : caseKeys.get(key.toLowerCase())
    if (catalogKey) {
      translated = source.replace(key, () => arabic[catalogKey])
    } else {
      for (const pattern of patterns) {
        const match = pattern.expression.exec(key)
        if (!match) continue
        translated = source.replace(key, () => arabic[pattern.key])
        parameters = {
          ...Object.fromEntries(
            pattern.names.map((name, index) => [
              name,
              ['field', 'label', 'message', 'unit'].includes(name)
                ? t(match[index + 1])
                : match[index + 1],
            ]),
          ),
          ...values,
        }
        break
      }
    }
  }
  return translated.replace(/\{(\w+)\}/g, (match, name) =>
    Object.hasOwn(parameters, name) ? String(parameters[name]) : match,
  )
}

export function formatNumber(value, options) {
  return new Intl.NumberFormat(getLocale(), options).format(value)
}

function applyLanguage() {
  if (typeof document === 'undefined') return
  document.documentElement.lang = language
  document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr'
  document.title = t(pageTitle)
}

export function setPageTitle(value) {
  pageTitle = value
  applyLanguage()
}

export function setLanguage(value) {
  if (!['en', 'ar'].includes(value)) return
  language = value
  try {
    globalThis.localStorage?.setItem(LANGUAGE_STORAGE_KEY, value)
  } catch {
    // Language switching also works when browser storage is unavailable.
  }
  applyLanguage()
  listeners.forEach((listener) => listener())
}

export function subscribeLanguage(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function initializeLanguage() {
  language = readLanguage()
  applyLanguage()
  if (typeof window !== 'undefined')
    window.addEventListener('storage', (event) => {
      if (event.key !== LANGUAGE_STORAGE_KEY && event.key !== null) return
      language = readLanguage()
      applyLanguage()
      listeners.forEach((listener) => listener())
    })
}
