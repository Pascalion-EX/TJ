import { useLanguage } from '../lib/use-language.js'

export default function LanguageButton() {
  const { language, setLanguage, t } = useLanguage()
  return (
    <button
      type="button"
      className="language-button"
      onClick={() => setLanguage(language === 'en' ? 'ar' : 'en')}
      aria-label={t(
        language === 'en' ? 'Switch to Arabic' : 'Switch to English',
      )}
      lang={language}
      dir="auto"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a17 17 0 0 1 0 18 17 17 0 0 1 0-18Z" />
      </svg>
      <span lang={language === 'en' ? 'ar' : 'en'}>
        {language === 'en' ? 'العربية' : 'English'}
      </span>
    </button>
  )
}
