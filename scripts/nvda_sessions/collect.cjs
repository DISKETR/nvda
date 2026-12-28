'use strict'
// One publication path. Only --ci can write, and only in a Pages build.
const fs = require('node:fs/promises')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {TidalMarket} = require('../../docs/assets/market-adapter.js')
const sessions = require('../../docs/modules/sessions/index.js')
const sources = require('../../docs/modules/sessions/public.js')

const repository = path.resolve(__dirname, '../..')
const local = file => path.join(repository, file)
const filename = 'docs/data/sessions.json'
const cacheFile = '.cache/sessions.json'
const maxBytes = 16 * 1024 * 1024
const dailyChecks = ['23 22 * * 1-5', '31 0 * * 2-6']
const nowISO = () => new Date().toISOString()
class ReleaseError extends Error {}
function check(ok, message) {
  if (!ok) throw new ReleaseError(message)
}

// The first minute in a cron lists the target. Subsequent minutes are retries.
// Match against the local exchange calendar, including its UTC offset on that day.
function route(asOf, cron, disabled = false, config = {}) {
  if (!cron) return {mode: 'code', phase: null}
  const daily = dailyChecks.includes(cron)
  const idle = {mode: daily ? 'daily' : 'skip', phase: null}
  if (disabled) return idle
  const plan = sessions.plan(asOf, config)
  if (!plan.trading || !plan.plannedAt || Date.parse(asOf) < Date.parse(plan.plannedAt)) return idle
  if (daily) return plan.phase === 'post' ? {...idle, phase: 'post'} : idle
  const time = new Date(plan.plannedAt)
  const match = /^(\d+)(?:,\d+)* (\d+) \* \* (?:1-5|2-6)$/.exec(cron)
  if (!match || Number(match[1]) !== time.getUTCMinutes() || Number(match[2]) !== time.getUTCHours()) return idle
  return {mode: 'stage', phase: plan.phase}
}

// tests/public-data.cjs checks the committed baseline. After Yahoo, apply the
// same checks with the exchange cutoff, so a verified 13:00 close is legal.
function verifyDaily(csv, asOf) {
  const latest = TidalMarket.lastClose(Date.parse(asOf))
  check(latest, 'Exchange calendar needs updating')
  const {biases, raw} = sources.customSeries(csv, latest)
  check(biases.length >= 200 && !raw.events.length, 'Invalid closing series')
  for (const b of biases.slice(20)) {
    check(Number.isFinite(b.exSOX) && Number.isFinite(b.exIX) && b.c > 0 && b.ratio > 0 &&
      (!b.dir || b.stop > 0) && !b.latest && !b.scheduled && !b.important.length, 'Invalid public closing model')
  }
  return biases.at(-1).date
}

function encode(history) {
  check(sessions.validate(history), 'Invalid public snapshot history')
  const body = JSON.stringify({version: 1, snapshots: history}) + '\n'
  check(Buffer.byteLength(body) <= maxBytes, 'History needs archiving before the next release')
  return body
}
function decode(text) {
  if (!text || Buffer.byteLength(text) > maxBytes) return null
  try {
    const data = JSON.parse(text)
    if (data?.version === 1 && Object.keys(data).length === 2 && Array.isArray(data.snapshots) &&
        sessions.validate(data.snapshots)) return data.snapshots
  } catch {}
  return null
}
const digest = history => createHash('sha256').update(encode(history)).digest('hex')
function marker(history, date) {
  return '<!-- nvda-sessions-v1 ' + date + ' ' + history.length + ' ' + digest(history) + ' -->'
}

// The deployed lab carries the digest of the exact public prefix. A cold or
// stale cache may never truncate it. A cache from an interrupted deploy may
// extend it, but a fork is not merged silently.
function restore({lab, live, site, cached, legacyDaily}, latestDate, asOf) {
  const cache = decode(cached)
  const online = decode(site)
  let count = 0, previousDate = null, hash = digest([])
  if (lab === null) {
    check(site === null && live?.includes('function liveShell()') && !live.includes('lab.html'),
      'Cannot establish first deployment')
    check(legacyDaily && verifyDaily(legacyDaily, asOf) <= latestDate, 'Cannot verify previous closing series')
  } else {
    const proof = /<!-- nvda-sessions-v1 (\d{4}-\d\d-\d\d) (\d+) ([0-9a-f]{64}) -->/.exec(lab)
    check(proof && proof[1] <= latestDate, 'Missing release proof or daily regression')
    check(online || cache, 'Neither public history nor cache could be validated')
    previousDate = proof[1]
    count = Number(proof[2])
    hash = proof[3]
    check(!online || online.length === count && digest(online) === hash, 'Inconsistent Pages release')
  }
  let history = online || []
  if (cache) {
    const n = Math.min(cache.length, history.length)
    check(digest(cache.slice(0, n)) === digest(history.slice(0, n)), 'Divergent session histories')
    if (cache.length > history.length) history = cache
  }
  check(history.length >= count && digest(history.slice(0, count)) === hash, 'Verified public history unavailable')
  check(history.every(s => Date.parse(s.asOf) <= Date.parse(asOf) && (!s.anchor || s.anchor.date <= latestDate)),
    'Previous collection newer than this build')
  return {history, count, previousDate}
}

async function readPublic(file) {
  const url = 'https://disketr.github.io/nvda/' + file + '?v=' + Date.now()
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {redirect: 'error', credentials: 'omit', cache: 'no-store',
        signal: AbortSignal.timeout(10000)})
      if (res.status === 404) return null
      if (res.ok && Number(res.headers.get('content-length')) <= maxBytes) {
        const text = await res.text()
        if (Buffer.byteLength(text) <= maxBytes) return text
      }
    } catch {}
  }
  throw new ReleaseError('Cannot verify prior Pages release')
}

async function priorRelease() {
  const [lab, site, cached] = await Promise.all([
    readPublic('lab.html'),
    readPublic('data/sessions.json').catch(() => undefined),
    fs.readFile(local(cacheFile), 'utf8').catch(() => null)
  ])
  if (lab === null && site === null) {
    const [live, legacyDaily] = await Promise.all([readPublic('assets/live.js'), readPublic('data/daily.csv')])
    return {lab, site, live, cached, legacyDaily}
  }
  return {lab, site, cached}
}

async function collect({history, csv, asOf, phase, config, load = sources.loadContext, clock = nowISO}) {
  if (!phase) return history
  const start = sessions.plan(asOf, config)
  if (!start.trading || start.phase !== phase || Date.parse(asOf) < Date.parse(start.plannedAt)) return history
  const ctx = await load({asOf, sessionDate: start.sessionDate, phase, csv, config})
  const end = sessions.plan(clock(), config)
  if (end.sessionDate !== start.sessionDate || end.phase !== phase) return history
  const snapshot = sessions.compute(ctx).data.snapshot
  if (!snapshot) return history
  check(snapshot.sessionDate === start.sessionDate && snapshot.asOf === asOf &&
    snapshot.phase === phase && snapshot.plannedAt === start.plannedAt, 'Unexpected collection window')
  return sessions.append(history, snapshot)
}

function withSchedule(lab, config, date) {
  if (config?.schedule === undefined) return lab
  // Validate the ET ranges even when the build is a manual release on a holiday.
  check(sessions.plan(date + 'T12:00:00Z', config).trading, 'Invalid schedule date')
  const {pre = '09:10', intra = '12:00', postMinutes = 45} = config.schedule
  const attr = [pre, intra, postMinutes].join(',')
  check(/^\d\d:[0-5]\d,\d\d:[0-5]\d,\d{1,3}$/.test(attr) &&
    lab.includes('data-schedule=""'), 'Invalid schedule placeholder')
  return lab.replace('data-schedule=""', 'data-schedule="' + attr + '"')
}

async function prepare({prior, csv, lab, asOf, cron, disabled, config, load, clock}) {
  const date = verifyDaily(csv, asOf)
  const {history, count, previousDate} = restore(prior, date, asOf)
  const page = withSchedule(lab, config, date)
  const {phase} = route(asOf, cron, disabled, config)
  const next = await collect({history, phase, csv, asOf, config, load, clock})
  check(lab.includes('</head>'), 'Missing lab header')
  return {
    body: encode(next), page: page.replace('</head>', marker(next, date) + '\n</head>'),
    changed: next.length !== count || date !== previousDate,
    date, count, total: next.length
  }
}

async function save(file, text) {
  await fs.writeFile(local(file + '.tmp'), text)
  await fs.rename(local(file + '.tmp'), local(file))
}

async function main(args) {
  const disabled = /^(true|1|yes)$/i.test(process.env.NVDA_SESSIONS_DISABLED || '')
  const config = process.env.NVDA_SESSION_SCHEDULE ? {schedule: JSON.parse(process.env.NVDA_SESSION_SCHEDULE)} : {}
  const cron = process.env.SESSION_CRON
  if (args[0] === '--dry-run') {
    const at = args.find(v => v.startsWith('--at='))?.slice(5)
    const live = args.includes('--live')
    check(!at || !live, 'Only offline dry runs support --at')
    check(!at || /Z$/.test(at), 'Use a UTC ISO timestamp for --at')
    const asOf = at ? new Date(at).toISOString() : nowISO()
    const plan = sessions.plan(asOf, config)
    const history = await collect({history: [], csv: await fs.readFile(local('docs/data/daily.csv'), 'utf8'),
      asOf, phase: disabled ? null : plan.phase, config,
      load: live ? sources.loadContext : sources.buildContext, clock: live ? nowISO : () => asOf})
    console.log(JSON.stringify({dryRun: true, live, disabled, asOf, plan, snapshot: history.at(-1) ?? null}, null, 2))
    return
  }
  check(process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_OUTPUT, 'Use --dry-run locally')
  const output = message => fs.appendFile(process.env.GITHUB_OUTPUT, message + '\n')
  if (args[0] === '--plan') return output('mode=' + route(nowISO(), cron, disabled, config).mode)
  check(args[0] === '--ci', 'Expected --dry-run, --plan or --ci')
  const [prior, csv, lab] = await Promise.all([
    priorRelease(), fs.readFile(local('docs/data/daily.csv'), 'utf8'), fs.readFile(local('docs/lab.html'), 'utf8')
  ])
  const release = await prepare({prior, csv, lab, asOf: nowISO(), cron, disabled, config})
  const home = require('./home.cjs').buildHome(await fs.readFile(local('docs/index.html'), 'utf8'), csv, release.date)
  await save('docs/index.html', home)
  await save(filename, release.body)
  await save(cacheFile, release.body)
  await save('docs/lab.html', release.page)
  console.log('Verified public close %s, previous snapshots %d, prepared %d.', release.date, release.count, release.total)
  await output('changed=' + release.changed)
}

module.exports = {route, verifyDaily, collect, encode, decode, marker, restore, prepare}
if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(error instanceof ReleaseError ? error.message : 'Session validation or collection failed.')
  console.error('Do not replace the previous public release.')
  process.exitCode = 1
})
