'use strict'
// Reuse the desk's public view and chart options at publish time. The preview
// works before JS is ready, even on a first visit with no browser storage.
const {readFileSync} = require('node:fs')
const {resolve} = require('node:path')
const {runInNewContext} = require('node:vm')
const echarts = require('../../docs/assets/echarts.min.js')
const {icons} = require('../../docs/assets/icons.js')
const read = file => readFileSync(resolve(__dirname, '../../docs', file), 'utf8')
const files = ['data','finance','fields','model','macro','import','bias','charts','market-adapter',
  '../modules/regime/index','../modules/strength/index','context','evidence','live']

function plot(options) {
  const chart = echarts.init(null, null, {ssr:true, renderer:'svg', width:640, height:258})
  try {
    chart.setOption({...options, animation:false})
    return chart.renderToSVGString().replace('<svg ', '<svg preserveAspectRatio="none" ')
  } finally { chart.dispose() }
}

// Only local Lucide definitions are serialized, never CSV or remote markup.
function icon(tag, key, size) {
  const node = icons[key.replace(/(^|-)([a-z0-9])/g, (_, sep, c) => c.toUpperCase())]
  if (!node) return tag
  const svg = ([name, attrs, children = []]) =>
    '<' + name + Object.entries(attrs).map(([k,v]) => ' ' + k + '="' + v + '"').join('') + '>' +
    children.map(svg).join('') + '</' + name + '>'
  return svg(['svg', {...node[1], width:size, height:size, 'aria-hidden':'true'}, node[2]])
}

function buildHome(page, csv, date) {
  const marker = /<!-- close-preview -->[\s\S]*?<!-- \/close-preview -->/
  if (!marker.test(page)) throw Error('Missing close preview slot')
  const code = files.map(file => read('assets/'+file+'.js')).join('\n')
  const palette = {up:'#31d0a0',down:'#fc7486',muted:'#8e9fb3',grid:'#24303b',
    line:'#222e39',gold:'#f3b960',violet:'#ac94ff'}
  const {html, options, day} = runInNewContext(code + `
    const LIVE=true
    S.page='live'
    acceptCloses(csv)
    desk.checking=true
    desk.preview=true
    const html=liveShell()
    ;({html,options:drawers.find(([id])=>id==='publicChart')[1]().opt,day:liveLast().date})
  `, {csv, history:{}, URL, document:{}, getComputedStyle:()=>({getPropertyValue:k=>palette[k.slice(2)]})})
  if (day !== date) throw Error('Preview and release dates differ')
  const slot = 'id="publicChart" class="plot">'
  if (!html.includes(slot)) throw Error('Missing public chart')
  const preview = html.replace(slot, () => slot + plot(options))
    .replace(/<i data-lucide="([^"]+)" width="(\d+)" height="\d+"><\/i>/g, icon)
  const text = csv.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  return page.replace(marker, () => '<div class="closePreview" inert>' + preview + '</div>' +
    '<template id="publishedCloses">' + text + '</template>')
}
module.exports = {buildHome}
