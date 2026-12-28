// bias.js also initializes the old archive view on load. Give *only* that
// initializer an empty row (it reads archiveDays.at(-1)) and no storage.
// The public model always receives explicit, verified rows from public.js.
const DATA = [[]], PEERS = {}, THESIS = [], NV = 'https://nvidianews.nvidia.com/news/'
const getStore = (_key, fallback) => fallback
// Same arithmetic and formatting as assets/model.js without its UI globals.
const avg = values => values.reduce((sum, value) => sum + value, 0) / values.length
const fmt = (value, digits = 2) => Number(value).toLocaleString('en-US', {
  minimumFractionDigits: digits, maximumFractionDigits: digits
})
