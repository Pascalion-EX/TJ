export const OVERLOOK_TEXT_FIELDS = Object.freeze([
  {
    key: 'recommendedHorsepower',
    label: 'Recommended horsepower',
    maxLength: 100,
  },
  { key: 'roomSpace', label: 'Room space', maxLength: 140 },
  { key: 'recommendedModel', label: 'Recommended model', maxLength: 140 },
  {
    key: 'futureInstallationPlace',
    label: 'Place of future installation',
    maxLength: 500,
    multiline: true,
  },
])

export const OVERLOOK_ACCEPTANCE_OPTIONS = Object.freeze(['Yes', 'No'])
export const MAX_OVERLOOK_NOTES_LENGTH = 2000
