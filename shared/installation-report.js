export const INSTALLATION_TEXT_FIELDS = Object.freeze([
  { key: 'space', label: 'Space', maxLength: 140 },
  { key: 'brand', label: 'Brand', maxLength: 140 },
  { key: 'model', label: 'Model', maxLength: 140 },
  {
    key: 'installationPlace',
    label: 'Place of the installation',
    maxLength: 500,
    multiline: true,
  },
  {
    key: 'deviceStatus',
    label: 'Status of the device after the installation',
    maxLength: 1000,
    multiline: true,
  },
  {
    key: 'customerNotes',
    label: 'Notes from the customer',
    maxLength: 2000,
    multiline: true,
    placeholder: 'Enter the customer’s notes, or No notes.',
  },
])
