import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApi, warmRedo } from '../server/game.js'
import { askSeg, publicItem } from '../../shared/contract.js'

const DATE = '2026-10-29', WEEK = '2026-W44'
const oral = id => ({ id, tpl: id, group: 'g', format: 'oral', level: '同构', kp: '02.2', err: '审题', text: '174 + 148', answer: 322, price: 12 })
const word = id => ({ ...oral(id), format: 'word', kp: '01.4', text: '每箱12盒牛奶，4箱共有多少盒？', answer: 48,
  flow: ['build', 'chain', 'say'], choices: [{ t: '12 × 4', ok: 1 }], ask: '答：共有', unit: '盒', units: ['本', '盒', '个'], segs: [{ t: '每箱12盒，4箱共有多少盒？', k: 2 }] })
const stat = id => ({ ...oral(id), format: 'stat', kp: '03.1', title: '喜爱的活动', cats: ['唱歌', '舞蹈'], vals: [7, 4], answer: 11, record: 'check', unit: '人', asks: [], flow: ['table'], parts: [0] })
const wordSteps = unit => [{ expr: [12, '×', 4] }, { lines: [{ k: 1, v: 48 }] }, { v: 48, unit }]
async function fixture(t, items = [oral('one')]) {
  t.mock.method(Date, 'now', () => Date.parse(`${DATE}T12:00:00+08:00`))
  const data = new Map([['pack', { week: WEEK, groups: [{ id: 'g', name: '练习', daily: items.length }], items, tuning: { sections: 0, daily_total: items.length, slow: 0 } }]])
  let failKey = null
  const store = { get: async k => structuredClone(data.get(k) ?? null), set: async (k, v) => { if (k === failKey) { failKey = null; throw new Error('injected write failure') } data.set(k, structuredClone(v)) } }
  const token = crypto.randomUUID(), env = { DEV: true, KID_USER: 'test-review', KID_PIN: '1234', ADMIN_PIN: '9999', SYNC_TOKEN: token }
  const api = createApi(store, env)
  let cookie = ''
  async function call(path, body, status = 200, headers = {}) {
    const r = await api(new Request(`http://memory/api/kid${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { cookie, 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }))
    const out = await r.json(); assert.equal(r.status, status, `${path}: ${JSON.stringify(out)}`)
    return { out, response: r }
  }
  cookie = (await call('/login', { name: 'test-review', pin: '1234' })).response.headers.get('set-cookie').split(';')[0]
  await call('/state')
  Object.assign(data.get('state'), { hatched: true, greet: DATE, gift: { date: DATE, what: null } })
  const day = data.get(`day:${DATE}`); day.groups = [{ id: 'g', items: items.map(it => it.id) }]
  const answer = async (item, steps) => (await call('/answer', { item, steps, ms: 30000 })).out
  const send = async (item, action, value, request_id = crypto.randomUUID(), status = 200) => {
    const review_id = data.get(`day:${DATE}`).items[item].fin.review?.id
    return (await call('/review', { item, review_id, action, value, request_id }, status)).out
  }
  const snapshot = () => {
    const s = data.get('state')
    return structuredClone({ log: data.get(`log:${WEEK}`), coins: s.coins, grow: s.grow, ladder: s.ladder, tiers: s.tiers, qn: s.qn, daily: s.daily, months: s.months })
  }
  return { data, call, answer, send, snapshot, token, env, store, failOnce: key => { failKey = key } }
}

test('应用题识别漏单位，奖励单列且同题只发一次，首答与阶梯保持', async t => {
  const f = await fixture(t, [word('unit')]), a = await f.answer('unit', wordSteps('本')), r = a.fin.review
  assert.equal(a.fin.ok, false); assert.equal(r.kind, 'diagnose'); assert.ok(r.input.choices.includes('单位'))
  for (const key of ['expected', 'answer', 'corrected', 'hint', 'demo', 'solution', 'source']) assert.equal(r[key], undefined)
  const before = f.snapshot(), good = await f.send('unit', 'check', '单位', 'same-request')
  assert.equal(good.fin.review.outcome, 'independent'); assert.equal(good.fin.review.reward, 2)
  assert.match(good.fin.review.corrected, /单位/)
  await f.send('unit', 'check', '单位', 'same-request'); await f.send('unit', 'skip')
  const after = f.snapshot(); assert.equal(after.coins, before.coins + 2); assert.equal(after.grow, before.grow + 2)
  for (const key of ['log', 'ladder', 'tiers', 'qn', 'months']) assert.deepEqual(after[key], before[key])
  assert.equal(after.daily[DATE].q, before.daily[DATE].q); assert.equal(after.daily[DATE].ok, before.daily[DATE].ok)
  assert.equal(after.daily[DATE].earnBy['复盘识别'], 2)
  await f.send('unit', 'solution'); await f.send('unit', 'solution')
  const row = f.data.get(`reviews:${WEEK}`)[0]
  assert.equal(row.outcome, 'independent'); assert.equal(row.solution, true); assert.equal(row.completedExposure.solution, false)
  assert.equal(row.events.filter(e => e.action === 'solution').length, 1)
})

test('计数按每日已分配上限2，跳过/重导包不释放，正确题与不适合题不占名额', async t => {
  const bad = { ...word('method'), flow: ['build', 'say'] }, items = [bad, oral('correct'), oral('a'), oral('b'), oral('c')]
  const f = await fixture(t, items)
  assert.equal((await f.answer('method', [{ expr: [12, '+', 4] }, { v: 16, unit: '盒' }])).fin.review.kind, 'diagnose')
  await f.send('method', 'skip')
  assert.equal((await f.answer('correct', [{ v: 322 }])).fin.review, undefined)
  assert.ok((await f.answer('a', [{ v: 332 }])).fin.review)
  await f.send('a', 'skip')
  assert.equal((await f.answer('b', [{ v: 332 }])).fin.review, undefined)
  assert.equal((await f.answer('c', [{ v: 332 }])).fin.review, undefined)
  assert.equal(f.data.get(`review-day:${DATE}`).ids.length, 2)
  f.data.get('pack').week = '2026-W45'; await f.call('/state')
  assert.equal((await f.answer('a', [{ v: 332 }])).fin.review, undefined, '换题库周也不能重置当天额度')
})

test('第一错误数值可传播，微复盘只重算那个二元步骤；算序错或两次独立算错fallback', async t => {
  const item = id => ({ ...oral(id), format: 'steps', text: '100 + 20 × 4', answer: 180 })
  const f = await fixture(t, ['safe', 'order', 'twice'].map(item))
  const good = await f.answer('safe', [{ lines: [{ k: 3, v: 90 }, { k: 1, v: 190 }] }])
  assert.equal(good.fin.review.kind, 'calc'); assert.equal(good.fin.review.expression, '20 × 4')
  const wrong = await f.send('safe', 'check', '180', 'wrong-final'); assert.equal(wrong.fin.review.status, 'pending')
  assert.equal((await f.send('safe', 'check', '80', 'micro-correct')).fin.review.status, 'done')
  assert.equal((await f.answer('order', [{ lines: [{ k: 1, v: 120 }, { k: 1, v: 480 }] }])).fin.review, undefined)
  assert.equal((await f.answer('twice', [{ lines: [{ k: 3, v: 90 }, { k: 1, v: 195 }] }])).fin.review, undefined)
})

test('stat仅合计错可核对；分类本身错误不能被一个合计数替代', async t => {
  const f = await fixture(t, [stat('total'), stat('wrong-category')])
  const a = await f.answer('total', [{ cells: [7, 4, 12] }])
  assert.equal(a.fin.review.kind, 'total'); assert.deepEqual(a.fin.review.table, { cats: ['唱歌', '舞蹈'], vals: [7, 4] })
  assert.equal((await f.send('total', 'check', '11')).fin.review.outcome, 'independent')
  assert.equal((await f.answer('wrong-category', [{ cells: [8, 4, 12] }])).fin.review, undefined)
})

test('两错、提示、示范、完整解析曝光持久；同请求/并发重试不多算一次', async t => {
  const f = await fixture(t); await f.answer('one', [{ v: 332 }]); const before = f.snapshot()
  const replies = await Promise.all([f.send('one', 'check', '332', 'retry'), f.send('one', 'check', '332', 'retry')])
  assert.ok(replies.every(x => x.fin.review.attempts === 1)); assert.equal(replies[0].fin.review.hintUsed, true)
  assert.equal(replies[0].fin.review.hint.includes('322'), false)
  const two = await f.send('one', 'check', '331', 'second'); assert.equal(two.fin.review.attempts, 2); assert.equal(two.fin.review.canDemo, true)
  const demo = await f.send('one', 'demo'); assert.ok(demo.fin.review.demo.text); assert.equal(demo.fin.review.demo.text.includes('322'), false)
  const restored = (await f.call('/state')).out.today.flatMap(g => g.items).find(it => it.id === 'one').done.review
  assert.equal(restored.demoUsed, true); assert.equal(restored.attempts, 2)
  assert.equal((await f.send('one', 'check', '322')).fin.review.outcome, 'demonstrated'); assert.deepEqual(f.snapshot(), before)
})

test('提示后与主动看解析后完成分别记录，跳过终态不冒充完成', async t => {
  const f = await fixture(t, [oral('hint'), oral('solution')])
  await f.answer('hint', [{ v: 332 }]); await f.send('hint', 'hint'); await f.send('hint', 'hint')
  assert.equal((await f.send('hint', 'check', '322')).fin.review.outcome, 'hinted')
  await f.answer('solution', [{ v: 332 }]); const full = await f.send('solution', 'solution')
  assert.ok(full.fin.review.solution.some(line => line.includes('322')))
  assert.equal((await f.send('solution', 'skip')).fin.review.outcome, 'skipped')
  assert.equal((await f.send('solution', 'check', '322')).fin.review.status, 'skipped')
  assert.deepEqual(f.data.get(`reviews:${WEEK}`).map(x => x.outcome), ['hinted', 'skipped'])
})

test('旧已完成题不回溯；闯关/样板/加练不分配，错review_id拒绝且同ID换包用创建快照', async t => {
  const f = await fixture(t, [oral('old'), oral('new')]); await f.answer('old', [{ v: 322 }])
  assert.equal((await f.call('/state')).out.today[0].items.find(it => it.id === 'old').done.review, undefined)
  await f.answer('new', [{ v: 332 }])
  await f.call('/review', { item: 'new', review_id: 'stale-id', action: 'check', value: '322', request_id: 'old' }, 409)
  f.data.get('pack').items.find(it => it.id === 'new').answer = 999
  f.data.get('pack').items.find(it => it.id === 'new').text = '900 + 99'
  assert.equal((await f.send('new', 'check', '322')).fin.review.outcome, 'independent')
  for (const id of ['sample', 'extra']) {
    const x = await fixture(t, [oral(id)]); x.data.get(`day:${DATE}`).groups = [{ id, items: [id] }]
    assert.equal((await x.answer(id, [{ v: 332 }])).fin.review, undefined)
  }
  const fri = await fixture(t, [oral('friday')]), date = '2026-10-30'
  await fri.call('/dev/clock', { date, time: '12:00' }); await fri.call('/state')
  fri.data.get('state').chal = { week: WEEK, attemptDate: date, items: ['friday'], pass: 1, recs: {}, done: false }
  fri.data.get(`day:${date}`).groups = []
  assert.equal((await fri.answer('friday', [{ v: 332 }])).fin.review, undefined)
})

test('两个导出接口均有独立reviews，账号隔离且不混入首答log', async t => {
  const f = await fixture(t); await f.answer('one', [{ v: 332 }]); await f.send('one', 'check', '322')
  const sync = (await f.call(`/log?week=${WEEK}`, undefined, 200, { 'x-sync-token': f.token })).out
  assert.equal(sync.reviews.length, 1); assert.equal(sync.log.length, 1); assert.equal(sync.log[0].correct, false); assert.equal(sync.log[0].review, undefined)
  const admin = (await f.call('/login', { name: 'admin', pin: '9999' })).response.headers.get('set-cookie').split(';')[0]
  const exported = (await f.call(`/admin/log?week=${WEEK}&user=main`, undefined, 200, { cookie: admin })).out
  assert.deepEqual(exported.reviews, sync.reviews)
  const added = (await f.call('/admin/users', { name: 'test-other', pin: '5678' }, 200, { cookie: admin })).out.user
  const other = (await f.call(`/admin/log?week=${WEEK}&user=${added.id}`, undefined, 200, { cookie: admin })).out
  assert.deepEqual(other.reviews, [])
  assert.equal(exported.reviews[0]._snapshot, undefined)
})

test('review已落盘而day失败后，刷新恢复曝光，重复check不增加attempt或重复事件', async t => {
  const f = await fixture(t); await f.answer('one', [{ v: 332 }]); const before = f.snapshot()
  f.failOnce(`day:${DATE}`)
  await assert.rejects(f.send('one', 'check', '332', 'persisted-before-failure'), /injected write failure/)
  assert.equal(f.data.get(`day:${DATE}`).items.one.review.attempts, 0)
  const retried = await f.send('one', 'check', '332', 'persisted-before-failure')
  assert.equal(retried.fin.review.attempts, 1); assert.equal(retried.fin.review.hintUsed, true)
  f.failOnce(`day:${DATE}`)
  await assert.rejects(f.send('one', 'solution'), /injected write failure/)
  const restored = (await f.call('/state')).out.today[0].items[0].done.review
  assert.equal(restored.solutionSeen, true); assert.ok(restored.solution.length)
  await f.send('one', 'check', '322')
  assert.equal(f.data.get(`reviews:${WEEK}`)[0].outcome, 'demonstrated')
  assert.equal(f.data.get(`reviews:${WEEK}`)[0].events.filter(e => e.action === 'check' && e.request_id === 'persisted-before-failure').length, 1)
  assert.deepEqual(f.snapshot(), before)
})

test('所有允许的request_id均按自身字段去重，特殊对象键也不重复计算', async t => {
  const f = await fixture(t); await f.answer('one', [{ v: 332 }])
  await f.send('one', 'check', '332', '__proto__')
  const repeated = await f.send('one', 'check', '332', '__proto__')
  assert.equal(repeated.fin.review.attempts, 1)
  assert.equal(f.data.get(`reviews:${WEEK}`)[0].events.length, 1)
})


test('检查提醒每日最多两题、刷新与换包不重置，与短复盘额度分开', async t => {
  const f = await fixture(t, ['a', 'b', 'c'].map(word))
  const ask = async item => (await f.call('/check-reminder', { item })).out.reminder
  assert.equal((await ask('a')).kind, 'question'); assert.ok(await ask('a')); assert.ok(await ask('b')); assert.equal(await ask('c'), null)
  assert.equal(f.data.get(`check-day:${DATE}`).ids.length, 2)
  assert.equal(f.data.get(`review-day:${DATE}`), undefined)
  assert.equal((await f.answer('a', wordSteps('本'))).fin.review.kind, 'diagnose')
  assert.equal((await f.answer('b', wordSteps('本'))).fin.review.kind, 'diagnose')
  assert.equal(f.data.get(`review-day:${DATE}`).ids.length, 2)
  const row = f.data.get(`log:${WEEK}`)[0]; assert.equal(row.check_reminder.kind, 'question')
  f.data.get('pack').week = '2026-W45'; await f.call('/state'); assert.equal(await ask('c'), null)
})

test('同类连续三次首答且未用本领答对后提醒淡出，再错后恢复', async t => {
  const f = await fixture(t, ['a', 'b', 'c', 'd', 'e'].map(word))
  for (const id of ['a', 'b', 'c']) await f.answer(id, wordSteps('盒'))
  assert.equal(f.data.get('state').checkHabits.question.streak, 3)
  assert.equal((await f.call('/check-reminder', { item: 'd' })).out.reminder, null)
  await f.answer('d', wordSteps('本'))
  assert.ok((await f.call('/check-reminder', { item: 'e' })).out.reminder)
})

test('诊断问最先错误；记录提示/答案曝光，已看答案也不能记独立完成', async t => {
  const f = await fixture(t, [word('method'), word('calc')])
  const a = await f.answer('method', [{ expr: [12, '+', 4] }, { lines: [{ k: 1, v: 18 }] }, { v: 18, unit: '本' }])
  assert.match(a.fin.review.note, /不止一处/)
  const wrong = await f.send('method', 'check', '单位'); assert.equal(wrong.fin.review.status, 'pending')
  const fixed = await f.send('method', 'check', '列式'); assert.equal(fixed.fin.review.outcome, 'hinted'); assert.equal(fixed.fin.review.reward, 2)
  const b = await f.answer('calc', [{ expr: [12, '×', 4] }, { lines: [{ k: 1, v: 44 }] }, { v: 44, unit: '盒' }])
  assert.match(b.fin.review.original, /12 × 4 = 44/)
  await f.send('calc', 'solution')
  const done = await f.send('calc', 'check', '计算与填写得数'); assert.equal(done.fin.review.outcome, 'demonstrated'); assert.equal(done.fin.review.reward, 2)
  assert.equal(f.data.get(`log:${WEEK}`).filter(r => !r.correct).length, 2)
})

test('复盘奖励在部分写入失败后可恢复，并发重试或刷新只入账一次', async t => {
  const f = await fixture(t, [word('reward')]); await f.answer('reward', wordSteps('本')); const coins = f.data.get('state').coins
  f.failOnce('state')
  await assert.rejects(f.send('reward', 'check', '单位', 'reward-id'), /injected write failure/)
  assert.equal(f.data.get('state').coins, coins)
  await f.call('/state')
  await Promise.all([f.send('reward', 'check', '单位', 'reward-id'), f.send('reward', 'check', '单位', 'another-id')])
  await f.call('/state')
  assert.equal(f.data.get('state').coins, coins + 2)
  assert.equal(f.data.get('state').daily[DATE].earnBy['复盘识别'], 2)
  assert.equal(f.data.get(`reviews:${WEEK}`)[0].events.filter(e => e.action === 'check').length, 1)
})


test('同一题跨日再次诊断不给第二份奖励，另一题仍可获得', async t => {
  const f = await fixture(t, [word('again')]); await f.answer('again', wordSteps('本')); await f.send('again', 'check', '单位')
  const next = '2026-10-30'; await f.call('/dev/clock', { date: next, time: '12:00' }); await f.call('/state')
  f.data.get(`day:${next}`).groups = [{ id: 'g', items: ['again'] }]
  f.data.get('state').chal = null
  const answer = await f.answer('again', wordSteps('本')), coins = f.data.get('state').coins
  const result = (await f.call('/review', { item: 'again', review_id: answer.fin.review.id, action: 'check', value: '单位', request_id: 'day-two' })).out
  assert.equal(result.fin.review.status, 'done'); assert.equal(result.fin.review.reward, 0)
  assert.equal(f.data.get('state').coins, coins)
})

// ---------- 2026-12-10 做题习惯：先圈问句、指一指、秒答轻拦、说出关键一步、昨日错题热身 ----------
const segWord = id => ({ ...word(id), err: '计算失误', segs: [{ t: '每箱12盒，', k: 1 }, { t: '运来4箱，', k: 1 }, { t: '店门口有2只猫。', n: 1 }, { t: '一共有多少盒？', k: 2 }] })
const choice = id => ({ ...oral(id), format: 'choice', mode: 'one', kp: '04.3', text: '量一支铅笔的长度，用什么单位合适？', opts: [{ t: '厘米', ok: 1 }, { t: '千米' }, { t: '米' }], answer: undefined })

test('问句是最后一段带「多少 / 几」的线索；只有要圈关键词的题才把它发给页面', () => {
  assert.equal(askSeg(segWord('w')), 3)
  assert.equal(askSeg({ segs: [{ t: '小明有5本书', k: 2 }, { t: '店里有几只猫？', n: 1 }] }), 0)
  assert.equal(askSeg({ segs: [] }), -1)
  assert.equal(publicItem({ ...segWord('w'), flow: ['circle', 'build', 'chain', 'say'] }).qseg, 3)
  assert.equal(publicItem(segWord('w')).qseg, undefined)
})

test('检查提醒先指一指问句：第一次就点对 +1 金币只发一次，点错不给，答题记录留下 point_ok', async t => {
  const f = await fixture(t, [segWord('a'), segWord('b')])
  const r = (await f.call('/check-reminder', { item: 'a' })).out.reminder
  assert.equal(r.kind, 'question'); assert.deepEqual(r.pick.map(x => x.i).sort(), [0, 1, 3])
  assert.ok(!r.pick.some(x => x.i === 2), '噪音句不进选项')
  const c0 = f.data.get('state').coins
  const ok = (await f.call('/check-reminder', { item: 'a', point: 3 })).out
  assert.equal(ok.point.ok, true); assert.equal(ok.point.paid, true); assert.equal(ok.point.ask, '一共有多少盒？')
  assert.equal((await f.call('/check-reminder', { item: 'a', point: 3 })).out.point.paid, false)
  assert.equal(f.data.get('state').coins, c0 + 1)
  assert.equal(f.data.get('state').daily[DATE].earnBy['检查习惯'], 1)
  await f.call('/check-reminder', { item: 'a', point: 2 }, 400)
  await f.answer('a', wordSteps('盒'))
  assert.equal(f.data.get(`log:${WEEK}`)[0].check_reminder.point_ok, 1)
  await f.call('/check-reminder', { item: 'b' })
  const bad = (await f.call('/check-reminder', { item: 'b', point: 0 })).out
  assert.equal(bad.point.ok, false); assert.equal(bad.point.ask, '')
  const late = (await f.call('/check-reminder', { item: 'b', point: 3 })).out
  assert.equal(late.point.ok, true); assert.equal(late.point.paid, false)
  assert.equal(f.data.get('state').daily[DATE].earnBy['检查习惯'], 1)
})

test('选择题秒答先轻拦一次：不占检查提醒的每日两题，第二次直接放行', async t => {
  const f = await fixture(t, [choice('c1'), choice('c2')])
  const first = (await f.call('/check-reminder', { item: 'c1', ms: 2000 })).out.reminder
  assert.equal(first.kind, 'rush')
  assert.notEqual((await f.call('/check-reminder', { item: 'c1', ms: 2000 })).out.reminder?.kind, 'rush')
  assert.equal((await f.call('/check-reminder', { item: 'c2', ms: 20000 })).out.reminder?.kind, undefined)
  assert.equal(f.data.get(`check-day:${DATE}`)?.ids.length || 0, 0)
})

test('做对的应用题每天只问两道「最容易错在哪一步」，选对 +1 金币，其余直接说出关键一步', async t => {
  const f = await fixture(t, ['a', 'b', 'c'].map(segWord))
  const a = await f.answer('a', wordSteps('盒'))
  assert.equal(a.fin.ok, true); assert.deepEqual([...a.fin.ask.opts].sort(), ['列式', '单位和答句', '计算'].sort())
  assert.equal(a.fin.key, undefined)
  const c0 = f.data.get('state').coins
  const right = (await f.call('/act', { kind: 'explain', item: 'a', v: '计算' })).out
  assert.equal(right.fin.ask.done.right, true); assert.match(right.fin.key, /计算/)
  assert.equal((await f.call('/act', { kind: 'explain', item: 'a', v: '计算' })).out.msg, '已经回答过啦。')
  assert.equal(f.data.get('state').coins, c0 + 1)
  assert.equal(f.data.get('state').daily[DATE].earnBy['说清思路'], 1)
  const b = await f.answer('b', wordSteps('盒')); assert.ok(b.fin.ask)
  const wrong = (await f.call('/act', { kind: 'explain', item: 'b', v: '列式' })).out
  assert.equal(wrong.fin.ask.done.right, false); assert.equal(f.data.get('state').coins, c0 + 1 + b.fin.c)
  const c = await f.answer('c', wordSteps('盒'))
  assert.equal(c.fin.ask, undefined); assert.match(c.fin.key, /关键是「计算」/)
  assert.equal(f.data.get(`log:${WEEK}`).find(r => r.item === 'a').explain, 1)
})

test('关底题做对了也不问「最容易错在哪一步」，也不说关键一步（开发记录第 25 节）', async t => {
  const f = await fixture(t, ['a', 'z'].map(segWord))
  const pack = f.data.get('pack'); pack.groups.push({ id: 'boss', name: '关底题', boss: true }); f.data.set('pack', pack)
  const day = f.data.get(`day:${DATE}`); day.groups = [{ id: 'g', items: ['a'] }, { id: 'boss', items: ['z'] }]; f.data.set(`day:${DATE}`, day)
  const z = await f.answer('z', wordSteps('盒'))
  assert.equal(z.fin.ok, true); assert.equal(z.fin.ask, undefined); assert.equal(z.fin.key, undefined)
  assert.ok((await f.answer('a', wordSteps('盒'))).fin.ask, '普通题照常问')
})

test('昨天首答错的题型，今天同模板的题提到最前面热身（最多两道，分段时换到第一段）', () => {
  const pack = { items: ['a1', 'a2', 'b1', 'b2', 'x', 'c'].map(id => ({ id, tpl: id[0] })), groups: [{ id: 'g1' }, { id: 'g2' }, { id: 'boss', boss: true }] }
  const log = [{ day: '2026-12-08', tpl: 'b', correct: false, try: 1 }, { day: '2026-12-09', tpl: 'a', correct: false, try: 1 }, { day: '2026-12-09', tpl: 'c', correct: true, try: 1 }]
  const plain = [{ id: 'g1', items: ['b1', 'x'] }, { id: 'g2', items: ['c', 'a2'] }, { id: 'boss', items: ['a1'] }]
  assert.deepEqual(warmRedo(pack, log, '2026-12-10', plain), ['a2'])
  assert.deepEqual(plain.map(g => g.items), [['b1', 'x'], ['a2', 'c'], ['a1']])
  const sec = [{ id: 'g1', sec: 1, items: ['b1', 'x'] }, { id: 'g2', sec: 2, items: ['c', 'a2'] }]
  assert.deepEqual(warmRedo(pack, log, '2026-12-10', sec), ['a2'])
  assert.deepEqual(sec.map(g => g.items), [['a2', 'b1'], ['c', 'x']])
  assert.deepEqual(warmRedo(pack, [], '2026-12-10', plain), [])
})
