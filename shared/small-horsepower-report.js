export const SMALL_HORSEPOWER_FIELDS = Object.freeze([
  {
    key: 'requiredDevices',
    label: 'Number of required devices',
    type: 'number',
    min: 1,
    max: Number.MAX_SAFE_INTEGER,
  },
  { key: 'horsepower', label: 'Horsepower', maxLength: 140 },
  {
    key: 'installationWay',
    label: 'Installation way',
    maxLength: 500,
    multiline: true,
  },
  { key: 'model', label: 'Model', maxLength: 140 },
  { key: 'make', label: 'Make', maxLength: 140 },
  {
    key: 'wayOfInstallation',
    label: 'Way of installation',
    maxLength: 500,
    multiline: true,
  },
])
