// Loaded exclusively by preview.html. All prices, events and clocks are synthetic.
;(function (api) {
  'use strict'
  function sample(mode) {
    const day = '2026-06-10'
    const empty = asOf => ({...api.plan(asOf),asOf,bars:[],bench:{SOX:[],IXIC:[]},
      news:[],quote:null,inputs:{},config:{synthetic:true,warnings:['合成测试，仅用于复核界面。']}})
    if (mode === 'empty' || mode === 'error') {
      return empty(mode === 'empty' ? day + 'T16:00:00Z' : '2029-01-03T17:00:00Z')
    }
    const pre = empty(day + 'T13:10:00Z')
    let date = api.lastClose(pre.asOf)
    for (let i=0; i<60; i++) {
      const point = {date,knownAt:api.closeAt(date),source:'合成测试'}
      pre.bars.unshift({...point,open:99,low:98,high:101,close:100,volume:100000000})
      pre.bench.SOX.unshift({...point,value:5000})
      pre.bench.IXIC.unshift({...point,value:22000})
      date = api.lastClose(date + 'T12:00:00Z')
    }
    const event = {id:'sample-A',title:'合成测试 · 公司上调收入指引',tone:'positive',
      source:'nvidia',topic:'guidance',publishedAt:day+'T14:00:00Z',knownAt:day+'T16:06:00Z'}
    const intra = {...pre,phase:'intra',asOf:day+'T16:00:00Z',
      quote:{source:'IEX',stale:false,session:'regular',knownAt:day+'T15:59:00Z',price:102}}
    const revised = {...intra,asOf:day+'T16:08:00Z',news:[event]}
    const post = {...revised,phase:'post',asOf:day+'T20:48:00Z',quote:null}
    if (mode === 'cycle') {
      const point = {date:day,knownAt:api.closeAt(day),source:'合成测试'}
      post.bars = [...pre.bars,{...point,open:101,low:100,high:105,close:104,volume:165000000}]
      post.bench = {SOX:[...pre.bench.SOX,{...point,value:5050}],IXIC:[...pre.bench.IXIC,{...point,value:22100}]}
    }
    const history = [pre,intra,revised,post].map(ctx => api.compute(ctx).data.snapshot)
    return {...post,config:{...post.config,history}}
  }
  api.sample = sample
})(globalThis.NVDAResearch.sessions)
