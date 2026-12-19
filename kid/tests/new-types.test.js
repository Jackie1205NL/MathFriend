import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createApi } from '../server/game.js'
import { buildPack, checkPack, gapSpots, gapTicks, instantiate, packKeys } from '../../shared/contract.js'

const DATE = '2026-10-24', WEEK = '2026-W43'
const base = { group: 'g1', level: '同构', knowledge_point: '04.2 长度单位', error_type: '概念不清' }
const TEMPLATES = [
  { ...base, id: 'read', format: 'multi', text: '读一读，铅笔长多少？', slots: { cm: [3, 9], mm: [1, 9], f: [1, 2] }, fig: { kind: 'ruler', from: '{f}*10', to: '{f}*10+{cm}*10+{mm}', obj: 'pencil' }, blanks: [{ t: '长 □ 厘米 □ 毫米', e: ['{cm}', '{mm}'] }] },
  { ...base, id: 'draw', format: 'draw', text: '画一条 {cm} 厘米 {mm} 毫米的线段', slots: { cm: [2, 9], mm: [1, 9] }, len: '{cm}*10+{mm}' },
  { ...base, id: 'cmp', format: 'choice', mode: 'compare', slots: { k: [2, 40] }, compare: { l: '{k} 千米', r: '{k}000 米', lv: '{k}*1000', rv: '{k}000' } },
  { ...base, id: 'one', format: 'choice', mode: 'one', text: '量一支铅笔的长度，用什么单位合适？', opts: [{ t: '厘米', ok: 1 }, { t: '千米', say: '千米太大了' }, { t: '米' }] },
  { ...base, id: 'many', format: 'choice', mode: 'multi', text: '选出所有比 1 米短的', opts: [{ t: '课桌高', ok: 1 }, { t: '操场长', say: '操场有几十米' }, { t: '铅笔', ok: 1 }, { t: '教室长' }] },
  { ...base, id: 'sort', format: 'bins', mode: 'sort', nums: { n: 10, min: 14, max: 30, dec: 1, edge: 3 }, bins: [{ t: '低于 18.5', hi: 18.4 }, { t: '18.5～23.9', lo: 18.5, hi: 23.9 }, { t: '24.0 及以上', lo: 24 }] },
  { ...base, id: 'count', format: 'bins', mode: 'count', nums: { n: 12, min: 120, max: 160, dec: 0, edge: 2 }, bins: [{ t: '120～129', lo: 120, hi: 129 }, { t: '130～139', lo: 130, hi: 139 }, { t: '140 及以上', lo: 140 }] },
]

test('新题型：模板生成的题库包通过检查，小数 / 端点 / 选项乱序都符合约定', () => {
  const { pack, report } = buildPack({ groups: [{ id: 'g1', name: '新题型', bucket: '本周重点' }], templates: TEMPLATES, tuning: {} }, WEEK)
  assert.deepEqual(checkPack(pack), [])
  for (const r of report) if (!['one', 'many'].includes(r.id)) assert.ok(r.made >= 20, `${r.id} 只出了 ${r.made} 道`)
  const sort = pack.items.filter(it => it.tpl === 'sort')
  for (const it of sort) {
    assert.equal(it.nums.length, 10); assert.ok(it.nums.every(x => /^\d+\.\d$/.test(x)))
    assert.ok(it.nums.filter(x => ['18.4', '18.5', '23.9', '24.0'].includes(x)).length >= 2, '端点的数要出现')
    it.nums.forEach((x, j) => assert.equal(it.binOf[j], +x <= 18.4 ? 0 : +x <= 23.9 ? 1 : 2))
  }
  const cmp = pack.items.filter(it => it.tpl === 'cmp')
  assert.ok(cmp.every(it => it.opts.map(o => o.t).join('') === '＞＜＝' && it.opts[it.answer].t === '＝'))
  const bad = instantiate({ ...TEMPLATES[5], bins: [{ t: 'a', hi: 18 }, { t: 'b', lo: 24 }] }, { id: 'g1' }, WEEK, 0, 30)
  assert.ok(Object.keys(bad.problems).some(k => k.includes('落不进')))
  const svg = instantiate({ ...TEMPLATES[3], opts: [{ t: 'a', ok: 1, svg: '<svg onload="x()"></svg>' }, { t: 'b' }] }, { id: 'g1' }, WEEK, 0, 3)
  assert.equal(svg.items.length, 0)
})

async function fixture(t, templates = TEMPLATES) {
  t.mock.method(Date, 'now', () => Date.parse(`${DATE}T12:00:00+08:00`))
  const { pack } = buildPack({ groups: [{ id: 'g1', name: '新题型', bucket: '本周重点', daily: 14 }], templates, tuning: {} }, WEEK)
  pack.tuning.daily_total = 40
  const data = new Map(), store = { get: async k => structuredClone(data.get(k) ?? null), set: async (k, v) => data.set(k, structuredClone(v)) }
  data.set('pack', pack)
  const api = createApi(store, { DEV: true, KID_USER: '甲', KID_PIN: '1234', ADMIN_PIN: '5678', SYNC_TOKEN: 'fixture-only' })
  const call = async (path, body, cookie, status = 200) => {
    const res = await api(new Request(`http://local/api/kid${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { cookie: cookie || '', 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }))
    const out = await res.json(); assert.equal(res.status, status, `${path}: ${JSON.stringify(out)}`)
    return { out, res }
  }
  const cookie = (await call('/login', { name: '甲', pin: '1234' })).res.headers.get('set-cookie').split(';')[0]
  await call('/state', undefined, cookie)
  Object.assign(data.get('state'), { hatched: true, gift: { date: DATE, what: null }, greet: DATE })
  const state = (await call('/state', undefined, cookie)).out
  const todayIds = state.today.flatMap(g => g.items.map(it => it.id))
  const server = tpl => { const it = pack.items.find(x => x.tpl === tpl && todayIds.includes(x.id)); assert.ok(it, `今天的题里没有 ${tpl}`); return it }
  const publicOf = id => state.today.flatMap(g => g.items).find(x => x.id === id)
  return { pack, server, publicOf, state, answer: async (it, steps) => (await call('/answer', { item: it.id, ms: 20000, steps }, cookie)).out.fin }
}

test('新题型：发给页面的题目里没有答案', async t => {
  const f = await fixture(t)
  const text = JSON.stringify(f.state.today)
  assert.ok(!text.includes('binOf') && !text.includes('"ok":1') && !text.includes('"say"'), '页面拿到的题目不能带答案或提示')
  const one = f.publicOf(f.server('one').id)
  assert.equal(one.flow[0].type, 'choose'); assert.ok(one.flow[0].opts.every(o => Object.keys(o).join() === 't'))
})

test('尺子读数和画线段：对 / 错 / 没从 0 开始 / 差整厘米 / 差几毫米 / 没画', async t => {
  const f = await fixture(t)
  const r = f.server('read'), [cm, mm] = r.blanks[0].a
  assert.ok(r.fig.from > 0)
  assert.equal((await f.answer(r, [{ vals: [cm, mm] }])).ok, true)
  const r2 = f.server('read'); assert.equal(r2.id, r.id)
  const d = f.server('draw'), good = d.answer
  assert.equal((await f.answer(d, [{ mm: good }])).ok, true)
})

test('尺子读数：把终点读数当长度，得到专门的提示', async t => {
  const f = await fixture(t)
  const r = f.server('read'), to = r.fig.to
  const fin = await f.answer(r, [{ vals: [Math.floor(to / 10), to % 10] }])
  assert.equal(fin.ok, false)
  assert.ok(fin.items.some(x => x.msg.includes('没有从 0 开始')), JSON.stringify(fin.items))
})

test('画线段：差整厘米、差毫米、没画都不算对，提示说得清楚', async t => {
  const cases = [[d => d.answer + 10, '整厘米数错了 1 厘米'], [d => d.answer + 3, '毫米差了 3 毫米'], [d => d.from, '线段还没画'], [() => null, '线段还没画']]
  for (const [wrong, msg] of cases) {
    const f = await fixture(t), d = f.server('draw'), fin = await f.answer(d, [{ mm: wrong(d) }])
    assert.equal(fin.ok, false); assert.ok(fin.items.some(x => x.msg.includes(msg)), `${msg}：${JSON.stringify(fin.items)}`)
  }
})

test('选择题和比大小：单选、多选（漏选 / 多选）、＞＜＝', async t => {
  const f = await fixture(t)
  const one = f.server('one'), right = one.opts.findIndex(o => o.ok), wrong = one.opts.findIndex(o => o.say)
  assert.equal(right, one.answer)
  const bad = await f.answer(one, [{ i: wrong }])
  assert.equal(bad.ok, false); assert.ok(bad.items.some(x => x.msg.includes('千米太大了')))
  const f2 = await fixture(t), one2 = f2.server('one'); assert.equal((await f2.answer(one2, [{ i: one2.answer }])).ok, true)
  const many = f.server('many'), ok = many.opts.flatMap((o, k) => o.ok ? [k] : []), over = many.opts.findIndex(o => o.say)
  const f3 = await fixture(t), m3 = f3.server('many'); assert.equal((await f3.answer(m3, [{ sel: ok }])).ok, true)
  const f4 = await fixture(t), m4 = f4.server('many'), fin4 = await f4.answer(m4, [{ sel: [...ok, over] }])
  assert.equal(fin4.ok, false); assert.ok(fin4.items.some(x => x.msg.includes('多选了「操场长」：操场有几十米')))
  const f5 = await fixture(t), m5 = f5.server('many'), fin5 = await f5.answer(m5, [{ sel: [ok[0]] }])
  assert.equal(fin5.ok, false); assert.ok(fin5.items.some(x => x.msg.includes('漏选了')))
  const f6 = await fixture(t), c = f6.server('cmp'), fin6 = await f6.answer(c, [{ i: c.opts.findIndex(o => !o.ok) }])
  assert.equal(fin6.ok, false); assert.ok(fin6.items.some(x => x.msg.includes('应该是 ＝')))
  const f7 = await fixture(t), c7 = f7.server('cmp'); assert.equal((await f7.answer(c7, [{ i: c7.answer }])).ok, true)
})

test('分段分类：放对 / 放错 / 漏放；数一数模式按栏填个数', async t => {
  const f = await fixture(t), s = f.server('sort')
  assert.equal((await f.answer(s, [{ put: s.binOf }])).ok, true)
  const f2 = await fixture(t), s2 = f2.server('sort'), put = [...s2.binOf]; put[0] = (put[0] + 1) % 3; put[1] = -1
  const fin = await f2.answer(s2, [{ put }])
  assert.equal(fin.ok, false)
  assert.ok(fin.items.some(x => x.msg.includes('应该放在')) && fin.items.some(x => x.msg.includes('没放进栏里')), JSON.stringify(fin.items))
  const f3 = await fixture(t), c = f3.server('count'); assert.equal((await f3.answer(c, [{ vals: c.blanks.map(b => b.a) }])).ok, true)
  const f4 = await fixture(t), c4 = f4.server('count'), vals = c4.blanks.map(b => b.a); vals[1] += 1
  assert.equal((await f4.answer(c4, [{ vals }])).ok, false)
})

test('公开通用模板可跨周参数化生成，除法余数验算及生活应用关系独立核对', () => {
  const library = JSON.parse(fs.readFileSync(new URL('../../.claude/skills/weekly/examples/arithmetic-templates.json', import.meta.url)))
  assert.ok(library.templates.length > 0)
  assert.equal(new Set(library.templates.map(t => t.id)).size, library.templates.length)
  assert.ok(library.templates.every(t => t.id.startsWith('practice-') && !t.id.includes('W47')))
  const groups = [...new Set(library.templates.map(t => t.group))].map(id => ({ id, name: '示例练习', daily: 1, bucket: '本周重点' }))
  const seen = new Map()
  for (const week of ['2026-W47', '2026-W48', '2027-W02']) {
    const { pack, report } = buildPack({ groups, templates: library.templates.map(t => ({ ...structuredClone(t), count: 4 })), tuning: {} }, week)
    assert.deepEqual(checkPack(pack), []); assert.ok(report.every(r => r.made === 4))
    const keys = packKeys(pack); assert.equal(keys.fixed, 0); assert.equal(keys.warned, 0)
    assert.ok(!/\{\w+\}/.test(JSON.stringify(pack)))
    for (const it of pack.items) {
      const values = seen.get(it.tpl) || new Set(); values.add(it.text); seen.set(it.tpl, values)
      if (it.tpl.startsWith('practice-division-')) {
        assert.equal(it.check, 'mul'); assert.equal(it.answer * it.b + it.rem, it.a)
        assert.ok(it.rem >= 0 && it.rem < it.b)
        if (it.tpl.endsWith('remainder')) assert.ok(it.rem > 0)
      }
      if (it.tpl.endsWith('box-weight-difference')) {
        const [n, small, big, heavy] = it.text.match(/\d+/g).map(Number), part = (heavy - small) / (big - n), box = small - n * part
        assert.equal(it.answer, box); assert.equal(it.parts[1].v, part)
        assert.ok(box > 0 && part > 0); assert.equal(box + big * part, heavy)
      }
      if (it.tpl.endsWith('water-remaining-time')) {
        const [cap, initial, added, one, seconds] = it.text.match(/\d+/g).map(Number)
        assert.equal(one, 1); assert.equal(it.answer, (cap - initial - added) * seconds)
        assert.ok(initial + added < cap)
      }
      if (it.tpl.endsWith('route-round-trips')) {
        const [a, b] = it.text.match(/\d+/g).map(Number)
        assert.equal(it.parts[0].v, a + b); assert.equal(it.answer, a + a + a + b + b + a)
      }
      if (it.tpl.endsWith('arrival-time')) {
        const [h, m, hours, minutes] = it.text.match(/\d+/g).map(Number), [outH, outM] = it.blanks[0].a
        assert.equal(outH * 60 + outM, h * 60 + m + hours * 60 + minutes)
        assert.ok(outH < 24 && outM < 60)
      }
    }
  }
  assert.ok([...seen.values()].every(v => v.size > 4), '不同周应生成不同实例，不是固定例题副本')
})

// ---------- W51 新题型：间隔摆一摆、拆一拆分一分、两个钟面算经过时间 ----------
const W51 = [
  { ...base, id: 'bridge', format: 'gap', slots: { d: [3, 6], n: [6, 8], L: '={d}*{n}' }, text: '一座桥长 {L} 米，桥的两侧从头到尾每隔 {d} 米立一根石柱（两头都立）。两侧一共立多少根？', gap: { shape: 'bridge', len: '{L}', every: '{d}', ends: 'both', sides: 2, item: 'pillar' } },
  { ...base, id: 'sq', format: 'gap', slots: { d: [2, 4], n: [2, 5], s: '={d}*{n}' }, text: '正方形花坛边长 {s} 米，沿四周每隔 {d} 米放一盆花，四个角都放。一共放多少盆？', gap: { shape: 'square', side: '{s}', every: '{d}', item: 'pot' } },
  { ...base, id: 'road', format: 'gap', slots: { d: [4, 8], n: [8, 12], L: '={d}*{n}' }, text: '小路长 {L} 米，在路的一边每隔 {d} 米栽一棵树，两端都不栽。一共栽多少棵？', gap: { shape: 'line', len: '{L}', every: '{d}', ends: 'none', item: 'tree' } },
  { ...base, id: 'div', format: 'split', slots: { k: [3, 4], q: [112, 160], n: '={q}*{k}' }, where: ['{n}<1000'], split: { n: '{n}', k: '{k}' } },
  { ...base, id: 'clk', format: 'elapsed', slots: { h1: [2, 5], m1: [8, 11], dh: [1, 2], m2: [1, 4] }, text: '月全食从开始到结束，钟面如下。', from: { h: '{h1}', m: '{m1}*5' }, to: { h: '{h1}+{dh}', m: '{m2}*5' }, ask: '月全食经过了 □ 小时 □ 分' },
]
const vals = it => it.blanks.flatMap(b => [b.a].flat())

test('W51 新题型：模板能出题、通过检查，页面拿到的题里没有答案和错法提示', async t => {
  const { pack, report } = buildPack({ groups: [{ id: 'g1', name: '新题型', bucket: '本周重点' }], templates: W51, tuning: {} }, WEEK)
  assert.deepEqual(checkPack(pack), [])
  for (const r of report) assert.ok(r.made >= 10, `${r.id} 只出了 ${r.made} 道`)
  for (const it of pack.items.filter(x => x.format === 'gap')) assert.equal(it.answer, vals(it).at(-1))
  for (const it of pack.items.filter(x => x.format === 'split')) assert.equal(it.answer * it.fig.k, it.fig.n)
  const f = await fixture(t, W51), text = JSON.stringify(f.state.today, (k, x) => k === 'fig' ? undefined : x)   // 钟面图里的 a、b 是两个钟面本身，不算答案
  assert.ok(!text.includes('"traps"') && !text.includes('"say"') && !/"a":/.test(text), '页面拿到的题目不能带答案或错法提示')
  const g = f.publicOf(f.server('bridge').id)
  assert.deepEqual(g.flow.map(s => s.type), ['place', 'blanks']); assert.equal(g.flow[0].fig.kind, 'gap')
  assert.equal(f.publicOf(f.server('div').id).flow[0].type, 'share')
  const bad = instantiate({ ...W51[0], gap: { ...W51[0].gap, every: '{L}' } }, { id: 'g1' }, WEEK, 0, 5)
  assert.equal(bad.items.length, 0); assert.ok(Object.keys(bad.problems).some(k => k.includes('整数')))
})

test('讲解里等号右边抄了左边的算式（49+2＝（49＋2））不让入库', () => {
  const bad = instantiate({ ...TEMPLATES[0], explain: '{cm}+2＝（{cm}＋2） 厘米' }, { id: 'g1' }, WEEK, 0, 5)
  assert.equal(bad.items.length, 0); assert.ok(Object.keys(bad.problems).some(k => k.includes('抄了一遍')), JSON.stringify(bad.problems))
  const good = instantiate({ ...TEMPLATES[0], slots: { ...TEMPLATES[0].slots, s: '={cm}+2' }, explain: '{cm}+2＝{s} 厘米' }, { id: 'g1' }, WEEK, 0, 5)
  assert.ok(good.items.length > 0, JSON.stringify(good.problems))
})

test('间隔摆一摆：桥两侧摆对填对算对；两头没摆、只算一侧都有专门的提示', async t => {
  const f = await fixture(t, W51), b = f.server('bridge')
  assert.equal((await f.answer(b, [{ at: gapSpots(b.fig) }, { vals: vals(b) }])).ok, true)
  const f2 = await fixture(t, W51), b2 = f2.server('bridge'), per = gapSpots(b2.fig).length, v = vals(b2); v[2] = per
  const fin = await f2.answer(b2, [{ at: gapSpots(b2.fig).slice(1, -1) }, { vals: v }])
  assert.equal(fin.ok, false)
  assert.ok(fin.items.some(x => x.msg.includes('两头也要摆')) && fin.items.some(x => x.msg.includes('只算了一侧')), JSON.stringify(fin.items))
  assert.ok(fin.lines.some(x => x.includes(`${per} × 2`)), JSON.stringify(fin.lines))
})

test('间隔摆一摆：正方形漏了角、四个角算两次；两端不栽却栽了两头', async t => {
  const f = await fixture(t, W51), s = f.server('sq'), n = s.fig.n, v = vals(s); v[1] = 4 * (n + 1)
  const fin = await f.answer(s, [{ at: gapSpots(s.fig).filter(k => k % n) }, { vals: v }])
  assert.equal(fin.ok, false)
  assert.ok(fin.items.some(x => x.msg.includes('四个角上也要摆')) && fin.items.some(x => x.msg.includes('四个角上的被算了两次')), JSON.stringify(fin.items))
  const f2 = await fixture(t, W51), r = f2.server('road'), all = Array.from({ length: gapTicks(r.fig) }, (_, k) => k)
  const fin2 = await f2.answer(r, [{ at: all }, { vals: vals(r) }])
  assert.equal(fin2.ok, false); assert.ok(fin2.items.some(x => x.msg.includes('两头不摆')), JSON.stringify(fin2.items))
})

test('拆一拆分一分：分完算对；百、十没拆开就停下不算对；填空按常见错法提示', async t => {
  const f = await fixture(t, W51), d = f.server('div'), q = d.answer, digits = { h: Math.floor(q / 100), t: Math.floor(q / 10) % 10, o: q % 10 }
  assert.equal((await f.answer(d, [{ per: digits, left: {} }, { vals: vals(d) }])).ok, true)
  const f2 = await fixture(t, W51), d2 = f2.server('div'), k = d2.fig.k, n = d2.fig.n
  const per = { h: Math.floor(n / 100 / k) }, left = { t: Math.floor(n / 10) - per.h * k * 10, o: n % 10 }
  const fin = await f2.answer(d2, [{ per, left }, { vals: vals(d2) }])
  assert.equal(fin.ok, false); assert.ok(fin.items.some(x => x.msg.includes('没分')), JSON.stringify(fin.items))
  const f3 = await fixture(t, W51), d3 = f3.server('div'), j = d3.blanks.findIndex(b => b.traps?.length), v = []
  d3.blanks.forEach((b, i) => v.push(...(i === j ? [b.traps[0].a] : [b.a].flat())))
  const fin3 = await f3.answer(d3, [{ per: { h: Math.floor(d3.answer / 100), t: Math.floor(d3.answer / 10) % 10, o: d3.answer % 10 }, left: {} }, { vals: v }])
  assert.equal(fin3.ok, false); assert.ok(fin3.items.some(x => x.msg.includes('合起来')), JSON.stringify(fin3.items))
})

test('两个钟面算经过时间：对；分不够减忘了借小时有提示；讲解画成时间线', async t => {
  const f = await fixture(t, W51), c = f.server('clk')
  const ok = await f.answer(c, [{ vals: vals(c) }])
  assert.equal(ok.ok, true); assert.ok(ok.lines.some(x => x.startsWith('一共经过')) && ok.lines.some(x => /:00 到 /.test(x)), JSON.stringify(ok.lines))
  const f2 = await fixture(t, W51), c2 = f2.server('clk'), { a, b } = c2.fig, v = vals(c2), H = v.at(-2)
  v.splice(-2, 2, H + 1, a.m - b.m)
  const fin = await f2.answer(c2, [{ vals: v }])
  assert.equal(fin.ok, false); assert.ok(fin.items.some(x => x.msg.includes('借 1 小时')), JSON.stringify(fin.items))
})
