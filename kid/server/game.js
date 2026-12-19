// 孩子端后端：判分、金币、照顾、存档都在这里，页面拿不到答案。
// 存储只要有 get(key) / set(key, value) 两个方法：线上是 Netlify Blobs（kid/functions/kid.mjs），本地开发是文件（kid/vite.config.js）。
import { FORMATS, needsRest, petRest, bedtimeMinutes, MIN_SECONDS, SKILLS, SKILL_COST, GOODS, DECAY, NEED_FLOOR, PATS_PER_DAY, LEVELS, LEVEL_MIX, STORY_PAGES, BOSS_SIZE, BOSS_PASS, BOSS_COINS, BOSS_RATE, EXTRA_STEP, STAGES,
  SEASON, PLACES, POSTCARDS, POSTCARD_DAYS, JAR, TRIP_MOOD, EVENT_COINS, coinsFor, maxCoins, publicItem, stageOf, placeOpen, eventOf, cleanName, addDays, dayDiff,
  SKILL_EVERY, SKILL_USES, SKILL_AT, SKILL_L2, FLOWS, STEP_NAME, flowOf, dailyOf, DAILY_TOTAL, packDays, checkPack, packKeys, circleRole, askSeg, LOG_FORMAT, toTokens, showExpr, validExpr, exprValue, exprSteps, sameNums, stripParens, nextOp, canTap, calcOp, reduceAt, gapSpots, gapTicks, GAP_ITEMS } from '../../shared/contract.js'

const DAY = 86400000
const today = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(now)
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } })
const digest = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('')
const cookies = req => Object.fromEntries((req.headers.get('cookie') || '').split(';').map(c => c.trim().split('=')))
const hash = s => { let h = 7; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h }
const SAMPLE = { id: 'sample', name: '题型样板（测试）', sub: '每种题型一道，看界面和交互用', bucket: '本周重点', sample: true }
const MONSTERS = 3      // 本周闯关的像素怪兽有几种（按周轮换，样子在页面里画）
const EXTRA = { id: 'extra', name: '再练一会儿', sub: '想多练就做，金币减半', bucket: '加练', extra: true }
/** 测试账号：用户名以 test 开头，或者管理员标成测试的。只有测试账号能拨日期、改小狗参数 */
const isTest = u => !!u && (u.test ?? /^test/i.test(u.name || ''))
const DAILY_CAP = DAILY_TOTAL      // 每天题量默认值（题库包的 tuning.daily_total 优先）
// 同一运行实例里的账号写入串行，避免交卷、刷新与复盘互相覆盖；请求重试另按 request_id 去重。
const accountWrites = new Map()
async function serialAccount(key, work) {
  const before = accountWrites.get(key) || Promise.resolve()
  let release
  const wait = new Promise(resolve => { release = resolve })
  accountWrites.set(key, wait)
  await before
  try { return await work() } finally { release(); if (accountWrites.get(key) === wait) accountWrites.delete(key) }
}
const FRIDAY = { id: 'friday', name: '本周闯关', sub: `周五到周日每天可试一次，通关后本周休息。答对 ${BOSS_PASS} 题打败怪兽，解锁一页故事`, bucket: '本周重点', boss: true, friday: true }
/** ISO 周，如 2026-W41 */
const isoWeek = date => { const d = new Date(date + 'T00:00:00Z'), w = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - w); const y = d.getUTCFullYear(); return `${y}-W${String(Math.ceil(((d - Date.UTC(y, 0, 1)) / DAY + 1) / 7)).padStart(2, '0')}` }

const freshState = () => ({ name: '', kid: '', hatched: false, coins: 60, grow: 0, needs: { full: 70, mood: 70, clean: 70, at: Date.now() },
  bag: { rice: 1, soap: 1 }, toy: {}, own: {}, combo: 0, best: 0, pats: { date: '', n: 0 }, ladder: {}, slow: 0, story: 0, att: { week: '', days: [] }, album: [],
  pts: Object.fromEntries(SKILLS.map(s => [s.k, 0])), prog: Object.fromEntries(SKILLS.map(s => [s.k, 0])), skill: Object.fromEntries(SKILLS.map(s => [s.k, 0])),
  // 第四期「学期之旅」
  season: SEASON.id, days: 0, lastDay: '', st: 0, minStage: 0, jar: 0, trip: null, cards: [], pcLast: '', gift: null, greet: '', event: '', hide: null,
  alumni: [], grad: '', qn: 0, months: {}, visited: [], lastSay: '', escapeCount: 0, away: null,
  // 第五期：本领次数、列式档位、技能点每天上限
  uses: {}, tiers: {}, ptDay: {} })

/** 需求按时间慢慢下降，读的时候再算，不需要定时任务。 */
/** 管理员看板和导出用的每日记录：在线时段、做题用时、题数、第一次就对、差一点（没全对但拿到 6 成以上金币）、答错、赚和花的金币（按来源分）。只留最近 60 天 */
function dayStat(s, date) {
  const D = s.daily ||= {}
  if (!D[date]) { D[date] = { q: 0, ok: 0, near: 0, wrong: 0, ms: 0, earn: 0, spend: 0, earnBy: {}, spendBy: {}, first: null, last: null }; Object.keys(D).sort().slice(0, -60).forEach(k => delete D[k]) }
  return D[date]
}
function decay(s, now = Date.now()) {
  const days = Math.max(0, (now - s.needs.at) / DAY)
  for (const k of Object.keys(DECAY)) if (s.needs[k] > NEED_FLOOR) s.needs[k] = Math.max(NEED_FLOOR, Math.round((s.needs[k] - DECAY[k] * days) * 10) / 10)
  s.needs.at = now
  return s
}
const good = s => ['full', 'mood', 'clean'].every(k => s.needs[k] >= 60)
const add = (s, k, v) => { s.needs[k] = Math.min(100, s.needs[k] + v) }
/** 日记：记一件值得留下的事 */
const mark = (s, date, t, extra = {}) => { s.album.push({ at: date, t, st: stageOf(s, date), ...extra }); if (s.album.length > 200) s.album.shift() }
/**
 * 两项需求真的到 0，小狗就出门旅行；away 留在存档里，反复打开不会重复计次。
 * 2026-12-10 起不再花金币找回：孩子回来做完一张题卡（或今天的题已经做完），小狗就带着明信片回家。断档不罚回来的那一天。
 */
function checkAway(s, date) {
  if (s.away) delete s.away.cost       // 旧存档里记的找回价不再用
  if (!s.hatched || s.away || Object.keys(DECAY).filter(k => s.needs[k] <= 0).length < 2) return
  const count = s.escapeCount = Math.max(0, Math.floor(Number(s.escapeCount) || 0)) + 1
  s.away = { at: date, count, trip: true }
  s.hide = null
  mark(s, date, '小狗出门旅行去了，等你回来做完一张题卡，它就回家')
}
/** 旅行回家：需求恢复到能好好玩的程度，带回一张明信片（集齐了就不带）。返回 { card } */
function comeHome(s, date, now, give) {
  s.away = null
  for (const k of Object.keys(DECAY)) s.needs[k] = Math.max(60, s.needs[k])
  s.needs.at = now; s.greet = date
  const card = give(s, date)
  mark(s, date, card ? '小狗旅行回来了，还带回一张明信片' : '小狗旅行回来了，小窝又热闹起来')
  return { card: !!card }
}
/** 阶段变了就记一笔。返回新阶段（长大了）或 0。 */
function grow(s, date) {
  const st = stageOf(s, date), was = s.st || 0
  if (st <= was) return 0
  s.st = st
  if (was >= 1) { mark(s, date, `长成${STAGES[st].n}了`); return st }
  return 0
}
/** 换学期：旧宠物住进老朋友墙，小窝留给新朋友。金币清零（余额记进毕业礼物）。 */
function newSeason(s) {
  if (s.hatched) s.alumni.push({ name: s.name, kid: s.kid, season: s.season, days: s.days, st: s.st || 1, grad: s.grad, coins: s.coins })
  const keep = { kid: s.kid, alumni: s.alumni, ladder: s.ladder, pts: s.pts, prog: s.prog, skill: s.skill, best: s.best, story: 0, escapeCount: s.escapeCount || 0 }
  return { ...freshState(), ...keep, coins: 0, gift: { date: '', what: null, left: s.coins } }
}
/** 第四期以前的存档：按已经做完任务的天数（答题流水里有记录的日期数）折算陪伴天数；旧规则下已经长到的阶段保留，不退回。 */
async function migrate(s, load, date) {
  const days = new Set()
  for (let d = addDays(SEASON.start, -28); d <= date; d = addDays(d, 7)) for (const r of await load(`log:${isoWeek(d)}`, [])) days.add(r.day)
  s.days = days.size; s.lastDay = [...days].sort().at(-1) || ''
  s.minStage = !s.hatched ? 0 : s.grow < 2500 ? 1 : s.grow < 7000 ? 2 : s.grow < 13500 ? 3 : 4
  s.st = Math.max(stageOf(s, date), s.minStage); s.season = SEASON.id
  return s
}
/** 藏骨头：三只杯子各一个算式，线索是其中一个的得数。平时是乘加、退位减、进位加（一步到两步）；稳稳爪 2 级可以选「难一点」（三步、两个乘法、括号）。 */
function makeHide(date, hard) {
  for (let salt = 0; ; salt++) {
    const r = k => (hash(date + salt + k) % 1000) / 1000, n = (k, lo, hi) => lo + Math.floor(r(k) * (hi - lo + 1)), cups = []
    let tidy = true      // 退位减、进位加要真的退位、进位（试到第 50 次还凑不出就不再强求）
    if (hard) {
      const a = n('a', 3, 9), b = n('b', 3, 9), c = n('c', 3, 9), d = n('d', 3, 9); cups.push({ e: `${a} × ${b} + ${c} × ${d}`, v: a * b + c * d })
      const e = n('e', 100, 200), f = n('f', 3, 9), g = n('g', 4, 9); cups.push({ e: `${e} − ${f} × ${g}`, v: e - f * g })
      const h = n('h', 15, 45), i = n('i', 15, 45), j = n('j', 3, 4); cups.push({ e: `(${h} + ${i}) × ${j}`, v: (h + i) * j })
    } else {
      const a = n('a', 4, 9), b = n('b', 4, 9), c = n('c', 5, 25); cups.push({ e: `${a} × ${b} + ${c}`, v: a * b + c })
      const d = n('d', 110, 190), e = n('e', 27, 78); cups.push({ e: `${d} − ${e}`, v: d - e }); tidy &&= d % 10 < e % 10
      const f = n('f', 36, 79), g = n('g', 27, 68); cups.push({ e: `${f} + ${g}`, v: f + g }); tidy &&= f % 10 + g % 10 >= 10
    }
    if ((new Set(cups.map(x => x.v)).size < 3 || !tidy) && salt < 50) continue
    cups.sort((p, q) => hash(date + p.e) - hash(date + q.e))
    return { date, cups, target: cups[hash(date + 't') % 3].v, open: [], win: false, hard: !!hard }
  }
}

/**
 * 今天的题：每组按 daily 抽，避开本周已经做过的题；前几天答错过的模板，优先出它的新变式。
 * 三种难度按该「知识点 × 错因」的难度档位加权抽。本周闯关另外出（pickChallenge），不占每天的题。
 */
/**
 * 每组今天出几题：题型（组）一个不少，总数压到 cap 以内（题库包的 tuning.daily_total）。按各组 daily 的比例分，每组至少 1 题。
 * 返回 { 组 id: 题数 } 和缩放比例（本周闯关的题数也按这个比例缩）
 */
export function shareDaily(groups, cap, friday) {
  const want = Object.fromEntries(groups.map(g => [g.id, friday ? Math.ceil(dailyOf(g) / 2) : dailyOf(g)])), total = Object.values(want).reduce((a, b) => a + b, 0)
  if (!cap || total <= cap) return { want, k: 1 }
  const k = cap / total, out = Object.fromEntries(groups.map(g => [g.id, Math.max(1, Math.floor(want[g.id] * k))]))
  // 剩下的名额按小数部分大的先给
  const rest = groups.map(g => [g.id, want[g.id] * k - Math.floor(want[g.id] * k)]).sort((a, b) => b[1] - a[1])
  for (const [id] of rest) { if (Object.values(out).reduce((a, b) => a + b, 0) >= cap) break; if (out[id] < want[id]) out[id]++ }
  return { want: out, k }
}
function pickToday(pack, log, date, ladder, cap) {
  const seen = new Set(log.map(r => r.item)), redo = new Set(log.filter(r => !r.correct && r.day !== date).map(r => r.tpl))
  const items = pack.items.filter(it => FORMATS.includes(it.format))
  const weight = it => LEVEL_MIX[ladder[`${it.kp}|${it.err}`]?.lv ?? 1][Math.max(0, LEVELS.indexOf(it.level))]
  const order = a => a.map(it => [-Math.log((hash(date + it.id) % 99991 + 1) / 99992) / weight(it), it]).sort((p, q) => p[0] - q[0]).map(p => p[1])
  // 每组的题型和顺序不变；约三分之一换成别的组、往周（综合复习题池 mix 组）里同题型的题，同一模板尽量平均出，不让一组题翻来覆去一个样
  const taken = new Set()
  const shown = pack.groups.filter(g => !g.mix), share = shareDaily(shown, cap, false)
  const groups = shown.map(g => {
    const pool = items.filter(it => it.group === g.id), fresh = pool.filter(it => !seen.has(it.id))
    const ordered = [...order(fresh.filter(it => redo.has(it.tpl))), ...order(fresh.filter(it => !redo.has(it.tpl))), ...order(pool.filter(it => seen.has(it.id)))]
    const want = share.want[g.id], out = [], perTpl = {}
    const fmts = new Set(pool.map(it => it.format)), boss = pack.groups.filter(x => x.boss).map(x => x.id)
    const others = g.boss ? [] : order(items.filter(it => it.group !== g.id && !boss.includes(it.group) && fmts.has(it.format) && !seen.has(it.id)))
    const nMix = Math.min(Math.floor(want / 3), new Set(others.map(it => it.tpl)).size)
    const per = Math.max(1, Math.ceil((want - nMix) / Math.max(1, new Set(pool.map(it => it.tpl)).size)))
    const take = (list, n, cap) => { for (const it of list) { if (out.length >= n) break; if (taken.has(it.id) || (perTpl[it.tpl] || 0) >= cap) continue; perTpl[it.tpl] = (perTpl[it.tpl] || 0) + 1; taken.add(it.id); out.push(it) } }
    take(ordered, want - nMix, per); take(others, want, 1); take(ordered, want, per + 1); take(ordered, want, 99)
    // 同一模板的题错开（轮流出），混进来的题均匀插在中间
    const own = out.filter(it => it.group === g.id), mix = out.filter(it => it.group !== g.id), byTpl = {}
    own.forEach(it => (byTpl[it.tpl] ||= []).push(it))
    const lists = Object.values(byTpl), rr = []
    for (let k = 0; rr.length < own.length; k++) lists.forEach(l => { if (l[k]) rr.push(l[k]) })
    mix.forEach((it, j) => rr.splice(Math.min(rr.length, Math.round((j + 1) * (rr.length + 1) / (mix.length + 1))), 0, it))
    return { id: g.id, items: rr.map(it => it.id) }
  }).filter(g => g.items.length)
  return sectionize(pack, groups, date)
}
/**
 * 题库 tuning.sections ≥ 2 时，今天各组抽到的题（关底题除外）重新发进几个题型：一道一道轮流发，每个题型里什么题都有；
 * 每个题型里先口算热身、再按金币从少到多。题型名字从 tuning.section_names 里按日期轮着挑，连着两天不重名。
 */
function sectionize(pack, groups, date) {
  const k = Number(pack.tuning?.sections) || 0, names = (pack.tuning?.section_names || []).filter(n => n?.name)
  if (k < 2 || names.length < k) return groups
  const boss = new Set(pack.groups.filter(g => g.boss).map(g => g.id)), byId = Object.fromEntries(pack.items.map(it => [it.id, it]))
  const secs = Array.from({ length: k }, () => []), warm = id => byId[id].bucket === '已掌握保温' ? 0 : 1
  groups.filter(g => !boss.has(g.id)).flatMap(g => g.items).forEach((id, i) => secs[i % k].push(id))
  // 名字先按固定顺序打乱，再按日期往后数 k 个：连着两天不重名，名字够多时一个周期内不重样
  const order = [...names].sort((a, b) => hash(a.name) - hash(b.name)), day = Math.floor(Date.parse(date + 'T00:00:00Z') / 864e5)
  const pick = Array.from({ length: k }, (_, j) => order[(day * k + j) % order.length])
  return [...secs.map((items, i) => ({ id: `s${i + 1}`, sec: true, name: pick[i].name, sub: pick[i].sub || '', items: items.sort((a, b) => warm(a) - warm(b) || byId[a].price - byId[b].price) })), ...groups.filter(g => boss.has(g.id))]
}
/**
 * 昨天的错题今天先复现：上一个做题日第一次就错的模板，今天抽到它的新变式时，挪到第一个题型的最前面（最多 2 道）。
 * 分了题型时和第一个题型的最后一道换位置，每个题型题数不变；没分题型时只在本组里提前。返回挪到前面的题号。
 */
export function warmRedo(pack, log, date, groups) {
  const prev = log.filter(r => r.day < date).map(r => r.day).sort().at(-1)
  if (!prev) return []
  const tpls = new Set(log.filter(r => r.day === prev && !r.correct && r.try === 1).map(r => r.tpl))
  const byId = Object.fromEntries(pack.items.map(it => [it.id, it])), boss = new Set(pack.groups.filter(g => g.boss).map(g => g.id))
  const ord = groups.filter(g => !boss.has(g.id) && g.id !== 'friday'), sectioned = ord.some(g => g.sec), first = ord[0], out = []
  if (!tpls.size || !first) return out
  for (const g of ord) for (const id of [...g.items]) {
    const it = byId[id]
    if (out.length >= 2 || !it || !tpls.has(it.tpl) || out.some(x => byId[x].tpl === it.tpl)) continue
    const home = sectioned ? first : g
    if (home !== g) {
      if (home.items.length <= out.length + 1) continue
      const swap = home.items.pop(); g.items[g.items.indexOf(id)] = swap
    } else home.items.splice(home.items.indexOf(id), 1)
    home.items.splice(sectioned ? out.length : out.filter(x => home.items.includes(x)).length, 0, id)
    out.push(id)
  }
  return out
}
/** 本周闯关：优先新题，不够时复习往日题；避开今天的普通题和已经交过的题。 */
function pickChallenge(pack, log, date, today, size = BOSS_SIZE) {
  const items = pack.items.filter(it => FORMATS.includes(it.format) && !pack.groups.find(g => g.id === it.group)?.mix), seen = new Set(log.map(r => r.item)), taken = new Set([...today, ...log.filter(r => r.day === date).map(r => r.item)])
  const cand = items.filter(it => !taken.has(it.id)).sort((p, q) => Number(seen.has(p.id)) - Number(seen.has(q.id)) || LEVELS.indexOf(q.level) - LEVELS.indexOf(p.level) || q.price - p.price || hash(date + p.id) - hash(date + q.id))
  const out = [], perTpl = {}, perFmt = {}
  // 先每个模板 1 道、每种题型最多 2 道（不全是长应用题），不够再放宽
  for (const used of [false, true]) for (const round of [1, 2, size]) for (const it of cand) {
    if (out.length >= size) break
    if (seen.has(it.id) !== used || out.includes(it.id) || (perTpl[it.tpl] || 0) >= round || (round === 1 && (perFmt[it.format] || 0) >= 2)) continue
    perTpl[it.tpl] = (perTpl[it.tpl] || 0) + 1; perFmt[it.format] = (perFmt[it.format] || 0) + 1; out.push(it.id)
  }
  return { items: out, pass: Math.min(BOSS_PASS, out.length) }
}
const chalDay = date => (new Date(date + 'T12:00:00Z').getUTCDay() || 7) >= 5     // 周五、周六、周日

/**
 * 账号：每个孩子账号有自己的小狗、存档、每天的题和答题流水，题库大家共用。
 * 第一个孩子账号 id 是 main，用不带前缀的老键（以前的存档不用搬）；其他账号的键前面加 u:<id>:。
 */
const SHARED = k => k === 'pack' || k === 'pack-weeks' || k === 'settings' || k === 'dev-clock' || k === 'users' || k.startsWith('fail:')
const scoped = (base, id) => { const pre = id === 'main' ? '' : `u:${id}:`, key = k => SHARED(k) ? k : pre + k; return { get: k => base.get(key(k)), set: (k, v) => base.set(key(k), v) } }
const pinOk = pin => /^\d{4}$/.test(String(pin ?? ''))
const userName = v => [...String(v ?? '').replace(/[\u0000-\u001f<>&"'`\s]/g, '')].slice(0, 12).join('')

// ---------- 操作日志 ----------
// 页面把做题时的点按、填写、滑动、停留攒成一批批发来（见 kid/src/oplog.js），按题库包的周存，管理员导出答题记录时一起导出。
// 存储只有 get / set：一周的日志分成多块 ops:周:序号，每块不超过 OPS_CHUNK 字节，ops-meta:周 记当前块号、已用字节和每个会话收到的最后一批序号（重发的批次靠它去重）。
const OPS_CHUNK = 150000, OPS_MAX_CHUNKS = 40
/** 一条事件只留扁平的数字 / 短字符串 / 布尔，防止页面发来乱七八糟的东西占地方 */
function cleanOp(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e) || typeof e.k !== 'string' || !Number.isFinite(e.t)) return null
  const out = {}
  for (const [k, v] of Object.entries(e).slice(0, 14)) {
    if (!/^[\w.]{1,12}$/.test(k)) continue
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.round(v * 10) / 10
    else if (typeof v === 'boolean') out[k] = v
    else if (typeof v === 'string') out[k] = v.slice(0, 40)
  }
  return out.k && out.t != null ? out : null
}
async function saveOps(S, b) {
  if (!b || !/^[\w-]{4,40}$/.test(b.sid || '') || !Number.isInteger(b.seq) || !Array.isArray(b.ev) || !b.ev.length) return json({ error: '操作日志的格式不对' }, 400)
  const week = (await S.get('pack'))?.week || isoWeek(today()), mk = `ops-meta:${week}`, meta = (await S.get(mk)) || { n: 0, size: 0, last: {} }
  if ((meta.last[b.sid] ?? -1) >= b.seq) return json({ ok: true, dup: true })
  const batch = { sid: b.sid, seq: b.seq, t0: Number.isFinite(b.t0) ? Math.round(b.t0) : 0, at: new Date().toISOString(), ev: b.ev.slice(0, 400).map(cleanOp).filter(Boolean) }
  const size = JSON.stringify(batch).length
  if (!batch.ev.length) return json({ error: '操作日志的格式不对' }, 400)
  if (meta.size && meta.size + size > OPS_CHUNK) { meta.n++; meta.size = 0 }
  if (meta.n >= OPS_MAX_CHUNKS) return json({ error: '这一周的操作日志满了' }, 413)
  const key = `ops:${week}:${meta.n}`, cur = meta.size ? (await S.get(key)) || [] : []
  await S.set(key, [...cur, batch])
  meta.size += size; meta.last[b.sid] = b.seq
  const sids = Object.keys(meta.last); if (sids.length > 30) for (const s of sids.slice(0, sids.length - 30)) delete meta.last[s]
  await S.set(mk, meta)
  return json({ ok: true })
}
/** 一周的操作日志：按会话分批，按先后排好。导出答题记录时放在 ops 字段里 */
async function readOps(S, week) {
  const meta = await S.get(`ops-meta:${week}`), out = []
  for (let i = 0; meta && i <= meta.n; i++) out.push(...((await S.get(`ops:${week}:${i}`)) || []))
  return out.sort((a, b) => (a.t0 + (a.ev[0]?.t || 0)) - (b.t0 + (b.ev[0]?.t || 0)))
}
const readReviews = async (S, week) => ((await S.get(`reviews:${week}`)) || []).map(({ _snapshot, ...row }) => row)

export function createApi(base, env) {
  const store = base
  const load = async (k, d) => (await store.get(k)) ?? d
  const pinHash = (salt, pin) => digest(`${salt}:${pin}`)
  // 登录凭证：账号 id + 用这个账号的密码哈希和服务器密钥算的签名。改了密码、停用账号，旧凭证就失效
  const sign = (id, h) => digest(`${id}:${h}:${env.SYNC_TOKEN}`).then(x => `${id}.${x.slice(0, 40)}`)
  const cookie = (name, v, age = 86400 * 180) => `${name}=${v}; Path=/; HttpOnly; ${env.DEV ? '' : 'Secure; '}SameSite=Lax; Max-Age=${age}`
  /** 账号表；第一次用时，用以前的口令 KID_PIN 建第一个孩子账号（以前的存档就是它的） */
  async function users() {
    let list = await store.get('users')
    if (!list && env.KID_PIN && pinOk(env.KID_PIN)) {
      const salt = crypto.randomUUID()
      list = [{ id: 'main', name: userName(env.KID_USER) || '宝贝', salt, hash: await pinHash(salt, env.KID_PIN), created: new Date().toISOString() }]
      await store.set('users', list)
    }
    return list || []
  }
  async function whoami(req) {
    const c = cookies(req)
    if (c.adm && env.ADMIN_PIN && c.adm === await sign('admin', await digest(`admin:${env.ADMIN_PIN}`))) return { admin: true }
    const [id] = String(c.kid || '').split('.'), u = (await users()).find(x => x.id === id)
    if (u && !u.off && c.kid === await sign(u.id, u.hash)) return { user: u }
    // 以前的口令凭证：密码没被管理员改过时，继续认作第一个孩子账号
    const main = (await users()).find(x => x.id === 'main')
    if (main && !main.off && env.KID_PIN && c.kid === await digest(`kid:${env.KID_PIN}`) && main.hash === await pinHash(main.salt, env.KID_PIN)) return { user: main, legacy: true }
    return {}
  }
  // 本地开发和 dev 分支部署可以拨时间（POST /api/kid/dev/clock），正式站没有这个接口
  let offset = 0
  const nowMs = () => Date.now() + offset

  async function context(S, user) {
    const load = async (k, d) => (await S.get(k)) ?? d
    offset = (env.DEV || env.CLOCK ? await load('dev-clock', 0) : 0) + (isTest(user) ? user.clock || 0 : 0)     // 测试账号可以由管理员拨到任意日期
    const pack = await S.get('pack')
    const now = nowMs(), date = today(new Date(now))
    const raw = await S.get('state')
    let state = { ...freshState(), ...raw }   // 旧存档缺的字段用默认值补上
    if (!raw) state.needs.at = now
    if (raw && raw.days == null) state = await migrate(state, load, date)
    else if (raw && raw.season && raw.season !== SEASON.id) state = newSeason(state)
    const s = state
    // 早安小礼物：前一天睡前三项需求都 ≥60，今天第一次打开时叼来一样东西
    if (s.hatched && !s.away && s.gift?.date !== date) {
      const minutes = bedtimeMinutes(addDays(date, -1), user.id), h = Math.floor(minutes / 60), m = minutes % 60
      const bed = Date.parse(`${addDays(date, -1)}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+08:00`), at = s.needs.at
      const ok = ['full', 'mood', 'clean'].every(k => (at >= bed || s.needs[k] <= NEED_FLOOR ? s.needs[k] : s.needs[k] - DECAY[k] * (bed - at) / DAY) >= 60)
      const what = !ok ? null : hash(date) % 2 ? 'cookie' : 'coins'
      if (what === 'cookie') s.bag.cookie = (s.bag.cookie || 0) + 1
      if (what === 'coins') { s.coins += 10; const D = dayStat(s, date); D.earn += 10; D.earnBy ||= {}; D.earnBy['早安礼物'] = (D.earnBy['早安礼物'] || 0) + 10 }
      s.gift = { date, what }
    }
    decay(s, now)
    checkAway(s, date)
    grow(s, date)
    const log = pack ? await load(`log:${pack.week}`, []) : [], reviews = pack ? await load(`reviews:${pack.week}`, []) : []
    let day = await S.get(`day:${date}`)
    const ids = new Set(pack?.items.map(it => it.id))   // 家长重新推送后题号对不上，就重抽今天的题
    const wk = isoWeek(date), C = state.chal
    if (C?.week === wk) {
      C.recs ||= {}
      // 旧存档还没有日期，优先用这一轮题目的答题流水补齐，缺记录时保守算今天。
      const dates = log.filter(r => C.items.includes(r.item) && isoWeek(r.day) === wk).map(r => r.day).sort()
      C.attemptDate ||= dates[0] || date
      if (C.done) C.finishedDate ||= dates.at(-1) || C.attemptDate
    }
    // 每天题量：题库包的 tuning.daily_total，老题库没写就是 14。换了题量以后，今天还没开始做的会按新题量重抽
    const cap = Number(pack?.tuning?.daily_total) || DAILY_CAP
    const fresh = day && !Object.values(day.items).some(r => r.fin) && day.cap !== cap
    if (pack && (!day || fresh || day.week !== pack.week || day.groups.some(g => g.items.some(id => !ids.has(id))))) {
      const reserved = new Set(C?.week === wk && !C.done ? C.items : [])
      const ordinaryPack = reserved.size ? { ...pack, items: pack.items.filter(it => !reserved.has(it.id)) } : pack
      const groups = pickToday(ordinaryPack, log, date, state.ladder, cap)
      day = { date, week: pack.week, cap, groups, redo: warmRedo(pack, log, date, groups), items: {}, flash: 0, done: false }
      await S.set(`day:${date}`, day)
    }
    // 每天最多结算一轮；未完成的跨日接着做，通关以后整周锁定，换题库也不重开。
    let settle = false
    if (pack && day) {
      day.groups = day.groups.filter(g => g.id !== 'friday')
      if (chalDay(date)) {
        const ordinary = day.groups.flatMap(g => g.items), finished = Object.keys(day.items).filter(id => day.items[id].fin)
        let c = state.chal
        if (c?.week !== wk || (c.done && !c.result?.pass && c.finishedDate < date)) {
          c = state.chal = { week: wk, attemptDate: date, ...pickChallenge(pack, log, date, [...ordinary, ...finished]), recs: {}, done: false }
          delete day.boss
        }
        if (!c.done) {
          // 换包只替换不在题库或与今日普通题冲突的未答题，已经结算的题继续计入这一轮。
          const bad = c.items.filter(id => !c.recs[id] && (!ids.has(id) || ordinary.includes(id) || finished.includes(id)))
          if (bad.length || !c.items.length) {
            const keep = c.items.filter(id => !bad.includes(id)), replacements = pickChallenge(pack, log, date, [...ordinary, ...finished, ...keep], bad.length || BOSS_SIZE).items
            c.items = c.items.length ? c.items.flatMap(id => bad.includes(id) ? replacements.splice(0, 1) : [id]) : replacements
            c.pass = Math.min(BOSS_PASS, c.items.length)
            settle = !!bad.length
          }
        }
        const shown = c.items.filter(id => ids.has(id) && !ordinary.includes(id))
        if (shown.length && (!c.done || c.finishedDate === date)) day.groups.push({ id: 'friday', items: shown, pass: c.pass })
      }
    }
    // 复盘奖励账本与金币同存 state；reviews 先写成功而 state 失败时，刷新补记且只记一次。
    for (const row of reviews) creditReview(state, row)
    // reviews先落盘，day随后失败时也能恢复曝光/请求去重状态，不从旧day重算一次。
    for (const row of reviews) if (row.day === date && row._snapshot && day?.items[row.item]?.fin) {
      const rec = day.items[row.item]
      rec.review = structuredClone(row._snapshot); rec.fin.review = reviewPublic(rec.review)
    }
    const ctx = { S, pack, state, date, log, day, reviews, now, rest: petRest(now, user.id), c0: state.coins }
    if (settle && finishChallenge(ctx)) {
      // 换包后只剩已答题时也要结算；奖励单独记，避免与这次请求的买东西、找回等支出相抵。
      const earned = s.coins - ctx.c0, D = dayStat(s, date)
      D.earnBy ||= {}; D.earn += earned; D.earnBy['做题'] = (D.earnBy['做题'] || 0) + earned; ctx.c0 = s.coins
    }
    return ctx      // c0：这次请求开始时的金币（早安礼物已经单独记了），存档时算出赚了还是花了
  }
  /** 记得你：小狗说话时能用上的几件事 */
  function facts({ pack, state, date, log }) {
    const y = addDays(date, -1)
    return { fixed: log.filter(r => r.day === y && r.correct && r.try > 1).length, firstOk: log.filter(r => r.day === y && r.correct && r.try === 1).length,
      focus: pack?.groups.find(g => g.bucket === '本周重点' && !g.boss)?.name || '', days: state.days, lastSay: state.skill['格式规范'] >= 2 ? state.lastSay : '' }
  }
  const view = ctx => {
    const { pack, state, day, date } = ctx, s = state
    const byId = pack ? Object.fromEntries(pack.items.map(it => [it.id, it])) : {}
    const st = stageOf(s, date), ev = s.hatched && !s.away && s.event !== date ? eventOf(date, s.skill['概念不清'] >= 2) : null
    const H = !s.away && s.hide?.date === date ? s.hide : null
    const C = s.chal, progress = C ? { total: C.items.length, completed: C.items.filter(id => C.recs[id]).length, correct: C.items.filter(id => C.recs[id]?.ok).length } : {}
    return {
      date, now: ctx.now, rest: ctx.rest,
      state: { ...s, hide: undefined, stage: st, good: good(s), finale: date >= SEASON.finale, graduated: !!s.grad, pcPending: POSTCARD_DAYS.some(d => d > (s.pcLast || '') && d <= date) },
      week: pack?.week || null, tuning: pack?.tuning || {},
      today: day ? day.groups.map(dg => ({ ...(dg.id === 'friday' ? { ...FRIDAY, ...progress, pass: dg.pass ?? BOSS_PASS, monster: hash(isoWeek(date)) % MONSTERS, sub: `周五到周日每天可试一次，通关后本周休息。答对 ${dg.pass ?? BOSS_PASS} 题打败怪兽，解锁一页故事` } : dg.id === 'extra' ? EXTRA : dg.id === 'sample' ? SAMPLE : dg.sec ? { id: dg.id, name: dg.name, sub: dg.sub, bucket: '' } : pack.groups.find(g => g.id === dg.id)), items: dg.items.map(id => { const it = byId[id], r = day.items[id] || {}; return { ...publicItem(it, { tier: s.tiers?.[`${it.kp}|${it.err}`]?.lv ?? 0 }), ...(dg.id === 'friday' ? { max: Math.round(maxCoins(it) * BOSS_RATE) } : {}), checkReminder: r.checkReminder || null, redo: !!day.redo?.includes(id), circle: r.circle ? circleFeedback(it, r) : null, done: r.fin || (dg.id === 'friday' && s.chal?.recs?.[id]) || null, guard: r.guard || null, caught: r.caught || null, l2: !!r.l2, help: r.help || [] } }) })) : [],
      uses: usesLeft(s, date),
      allDone: !!day?.done,
      wish: pack?.tuning?.wish ? { text: String(pack.tuning.wish), need: Number(pack.tuning.wish_days) || 4, got: s.att.week === isoWeek(date) ? s.att.days.length : 0 } : null,
      morning: s.hatched && !s.away && s.name && s.kid && s.greet !== date ? { gift: s.gift?.date === date ? s.gift.what : null, note: pack?.tuning?.note ? String(pack.tuning.note) : '', facts: facts(ctx) } : null,
      facts: facts(ctx),
      event: ev && { t: ev.t, b: ev.b },
      hide: H && { cups: H.cups.map(c => c.e), target: H.target, open: H.open.map(i => ({ i, v: H.cups[i].v })), win: H.win, hard: H.hard },
      walked: s.trip?.date === date ? s.trip.k : '',
      boss: pack ? { groups: pack.groups.filter(g => g.bucket === '本周重点' && !g.boss).map(g => g.name) } : null,
    }
  }
  const save = async ctx => {
    checkAway(ctx.state, ctx.date)
    const D = dayStat(ctx.state, ctx.date), dc = ctx.state.coins - ctx.c0, tag = ctx.tag || '其他'
    D.earnBy ||= {}; D.spendBy ||= {}
    if (dc > 0) { D.earn += dc; D.earnBy[tag] = (D.earnBy[tag] || 0) + dc } else if (dc < 0) { D.spend -= dc; D.spendBy[tag] = (D.spendBy[tag] || 0) - dc }
    D.first ??= ctx.now; D.last = ctx.now; ctx.c0 = ctx.state.coins
    if (ctx.reviewsDirty) { await ctx.S.set(`review-day:${ctx.date}`, ctx.reviewDay); await ctx.S.set(`reviews:${ctx.pack.week}`, ctx.reviews) }
    await ctx.S.set('state', ctx.state); if (ctx.day) await ctx.S.set(`day:${ctx.date}`, ctx.day); if (ctx.pack) await ctx.S.set(`log:${ctx.pack.week}`, ctx.log) }
  /** 给一张明信片：优先给 k 这个地方，没有就给开放了的最新地方里还没集齐的。 */
  function giveCard(s, date, k) {
    const st = stageOf(s, date), open = PLACES.filter(p => POSTCARDS[p.k] && placeOpen(p, st, date)).reverse()
    const p = (k ? open.filter(x => x.k === k) : open).find(x => s.cards.filter(c => c.k === x.k).length < POSTCARDS[x.k].length)
    if (!p) return null
    const card = { k: p.k, i: s.cards.filter(c => c.k === p.k).length, at: date }
    s.cards.push(card)
    mark(s, date, `带回明信片「${POSTCARDS[p.k][card.i].t.replace('{name}', s.name)}」`)
    return card
  }
  /** 一轮闯关只结算一次；换包删掉未答题时，也可以用留下的有效进度结束这一轮。 */
  function finishChallenge(ctx) {
    const s = ctx.state, C = s.chal
    if (!C || C.done || !C.items.every(id => C.recs[id])) return null
    const okN = C.items.filter(id => C.recs[id].ok).length, pass = C.items.length > 0 && okN >= Math.min(C.pass ?? BOSS_PASS, C.items.length)
    let story = 0, card = null
    if (pass) {
      s.coins += BOSS_COINS; s.grow += BOSS_COINS
      if (s.story < Math.min(STORY_PAGES, stageOf(s, ctx.date) * 4)) story = ++s.story
      else card = giveCard(s, ctx.date)
      mark(s, ctx.date, `本周闯关打败了怪兽，${C.items.length} 题答对 ${okN} 题`)
    }
    C.done = true; C.finishedDate = ctx.date
    return C.result = ctx.day.boss = { pass, okN, n: C.items.length, story, card, coins: pass ? BOSS_COINS : 0 }
  }

  // ---------- 做题：整道题做完再判 ----------
  /**
   * 按积木逐步判分。每一步都照孩子自己的结果往下走：列错了式子，递等式就照他的式子算；
   * 所以能分清是列式错还是计算错。返回 { items: [{ i, good: 'y'|'n'|'h', msg, cat }], ok, habits, given, final }
   */
  /** 圈词只评价线索选择；背景多圈不扣主答金币，可选词漏圈不扣分。 */
  function judgeCircle(it, a) {
    const sel = new Set((Array.isArray(a?.sel) ? a.sel : []).map(Number)), roles = it.segs.map(s => circleRole(s, it))
    const keys = roles.flatMap((r, j) => ['must', 'support'].includes(r) ? [j] : []), mustIdx = roles.flatMap((r, j) => r === 'must' ? [j] : [])
    const noise = roles.flatMap((r, j) => r !== 'ignore' && it.segs[j].n ? [j] : []), context = roles.flatMap((r, j) => r === 'context' ? [j] : []), semantic = roles.flatMap((r, j) => r !== 'ignore' ? [j] : [])
    const must = mustIdx.filter(j => !sel.has(j)).length, extra = noise.filter(j => sel.has(j)).length
    // 全选仅在题目确有可省背景时成立；标点不参与覆盖，全是必要线索的短题不会被误伤。
    const allSelected = context.length > 0 && semantic.length > 0 && semantic.every(j => sel.has(j))
    const hit = keys.filter(j => sel.has(j)).length, half = mustIdx.length ? (mustIdx.length - must) * 2 >= mustIdx.length : hit * 2 >= keys.length
    const kw = !must && !extra && !allSelected && hit ? 2 : hit && half ? 1 : 0
    const msg = kw === 2 ? '关键线索圈到了。'
      : [must ? `漏圈了 ${must} 处关键线索。` : '', allSelected ? '整段都圈起来，就分不出重点了。只保留决定怎么算、求什么的短语。' : '', extra ? '背景说明读懂就好，只圈决定怎么算、求什么的短语。' : '', it.why || '再看看数量和它们之间的关系。'].join('')
    return { keys, mustIdx, noise, allSelected, must, penalty: must ? Math.min(5, must + 2) : 0, extraKeywords: extra, kw, good: kw === 2 ? 'y' : 'h', cat: kw === 2 ? '' : '审题', msg }
  }
  function circleFeedback(it, r) {
    const c = judgeCircle(it, { sel: r.circle }), sel = new Set(r.circle)
    return { sel: r.circle, keys: c.keys, noise: c.noise, allSelected: c.allSelected, kw: c.kw, penalty: c.penalty, readyAt: r.circleReadyAt || 0,
      missed: c.keys.filter(j => !sel.has(j)).map(j => it.segs[j].t), must: c.mustIdx.filter(j => !sel.has(j)).map(j => it.segs[j].t), mustIdx: c.mustIdx, unitTarget: c.mustIdx.filter(j => it.segs[j].target === 'unit').map(j => it.segs[j].t), extra: c.noise.filter(j => sel.has(j)).map(j => it.segs[j].t), why: it.why || '' }
  }
  /** 统计表：先填表，再答几个小问。后面的小问照孩子自己填的数往下走，按小问判分 */
  function judgeStat(it, steps) {
    const items = [], habits = new Set(), add = (i, good, msg, cat = '') => items.push({ i, good, msg, cat }), n = it.cats.length
    const cells = steps?.[0]?.cells || [], own = it.cats.map((_, j) => cells[j] === '' || cells[j] == null ? null : Number(cells[j])), tot = cells[n] === '' || cells[n] == null ? null : Number(cells[n])
    const partsOk = [true, ...it.asks.map(() => true)], mark = it.record === 'check' ? '✓' : '正字'
    it.cats.forEach((c, j) => {
      if (own[j] == null) { partsOk[0] = false; add(0, 'n', `${c}没填`, '漏题') }
      else if (own[j] !== it.vals[j]) { partsOk[0] = false; add(0, 'n', `${c}应该是 ${it.vals[j]}，你写了 ${own[j]}。${it.record === 'check' ? '一个一个数清楚' : '一个「正」是 5，先数整的正，再数零头'}`, '计算失误') }
    })
    const sum = own.reduce((a, b) => a + (b || 0), 0)
    if (tot == null) { partsOk[0] = false; add(0, 'n', '合计没填', '漏题') }
    else if (tot !== sum) { partsOk[0] = false; add(0, 'n', `合计：你填的${n}个数加起来是 ${sum}，合计写了 ${tot}`, '漏题') }
    if (partsOk[0]) { add(0, 'y', `统计表都填对了，合计 ${tot}`); habits.add('计算失误') }
    let expr = null, chipsCat = null, given = [`表 ${own.join(',')} 合计 ${tot}`]
    it.flow.forEach((type, i) => {
      if (!i) return
      const a = steps?.[i] || {}, P = it.parts[i], q = it.asks[P - 1], tag = `（${P}）`
      if (type === 'pickcat') {
        const k = Number(a.i); given.push(it.cats[k])
        if (k === q.ans) { habits.add('审题'); return add(i, 'y', `${tag}${q.kind === 'max' ? '最多' : '最少'}的是${it.cats[k]}，对`) }
        partsOk[P] = false; add(i, 'n', `${tag}${q.kind === 'max' ? '最多' : '最少'}的是${it.cats[q.ans]}（${it.vals[q.ans]}），你选了${it.cats[k] ?? '？'}${own[k] != null && own[q.ans] != null && (q.kind === 'max' ? own[k] < own[q.ans] : own[k] > own[q.ans]) ? '。看清楚问的是最多还是最少' : ''}`, '审题')
      } else if (type === 'build') {
        const t = Array.isArray(a.expr) ? a.expr.map(x => typeof x === 'number' || /^\d+$/.test(x) ? Number(x) : String(x)) : []
        chipsCat = (a.chips || []).filter(x => x != null).map(Number); expr = validExpr(t) ? t : null; given.push(showExpr(t))
        // 数字卡就是孩子自己填进表里的数：按卡片对应的类别，用他填的数重新算一遍
        let ci = 0
        if (expr) expr = expr.map(x => typeof x === 'number' ? (chipsCat[ci] != null && own[chipsCat[ci]] != null ? own[chipsCat[ci++]] : (ci++, x)) : x)
        const cats = new Set(chipsCat), want = [q.use[0], q.use[2]], v = expr ? exprValue(expr) : NaN
        const should = own[want[0]] != null && own[want[1]] != null ? calcOp(own[want[0]], q.use[1], own[want[1]]) : null
        if (!expr) { partsOk[P] = false; return add(i, 'n', `${tag}算式没写完整`, '漏题') }
        // 数字卡不再注明类别：两类的数一样时点了哪张都算对，只看用的数对不对
        const nums = expr ? expr.filter(x => typeof x === 'number') : [], sameVals = JSON.stringify([...nums].sort((x, y) => x - y)) === JSON.stringify([own[want[0]], own[want[1]]].sort((x, y) => x - y))
        const right = (cats.size === 2 && want.every(c => cats.has(c)) || sameVals) && nums.length === 2 && expr.includes(q.use[1])
        if (right && v === should) return add(i, 'y', `${tag}列式 ${showExpr(t)}，方法对`)
        partsOk[P] = false
        if (right && q.use[1] === '−' && Number.isNaN(v)) return add(i, 'n', `${tag}相差要用大数减小数`, '概念不清')
        if ((cats.size === 2 && want.every(c => cats.has(c))) || sameVals) return add(i, 'n', `${tag}列式 ${showExpr(t)}：${q.use[1] === '−' ? '「多多少」要用减法' : '「一共」要用加法'}`, '审题')
        add(i, 'n', `${tag}列式 ${showExpr(t)}：比的不是题目问的两类，要用${it.cats[want[0]]}和${it.cats[want[1]]}`, '审题')
      } else if (type === 'say') {
        const v = a.v === '' || a.v == null ? null : Number(a.v), unit = a.unit || '', fin = expr ? exprValue(expr) : null
        given.push(`${v ?? ''}${unit}`)
        if (v == null) add(i, 'n', `${tag}答句里的得数没填`, '漏题')
        else if (fin != null && !Number.isNaN(fin) && v !== fin) add(i, 'n', `${tag}算式算出来是 ${fin}，答句写了 ${v}`, '计算失误')
        if (!unit) add(i, 'n', `${tag}答句忘写单位`, '格式规范')
        else if (unit !== q.unit) add(i, 'n', `${tag}单位写成了「${unit}」`, '格式规范')
        else { habits.add('格式规范'); if (v === fin) add(i, 'y', `${tag}${q.pre} ${v} ${unit}`) }
        if (v != null && v !== q.ans && !items.some(x => x.i === i && x.good === 'n')) add(i, 'n', `${tag}答句写了 ${v}，应该是 ${q.ans}`, '计算失误')
        if (!(v === q.ans && unit === q.unit)) partsOk[P] = false
      }
    })
    return { items, ok: partsOk.every(Boolean), partsOk, habits: [...habits], given: given.join(' | '), kw: 0, unitMiss: items.some(x => x.msg.endsWith('忘写单位')) }
  }
  /** 整理数据：点出符合条件的数，再数个数 */
  function judgeData(it, steps) {
    const flow = flowOf(it), ti = flow.indexOf('tapnum'), items = [], habits = new Set(), add = (good, msg, cat = '') => items.push({ i: ti, good, msg, cat }), a = steps?.[ti] || {}
    let kw = 0
    if (flow[0] === 'circle') { const c = judgeCircle(it, steps?.[0]); kw = c.kw; if (kw === 2) habits.add('审题'); items.push({ i: 0, good: c.good, msg: c.msg, cat: c.cat }) }
    const sel = new Set((Array.isArray(a.sel) ? a.sel : []).map(Number)), test = { over: x => x > it.over, under: x => x < it.over, atleast: x => x >= it.over }[it.kind]
    const want = it.nums.flatMap((x, j) => test(x) ? [j] : []), word = { over: '超过', under: '少于', atleast: '不少于' }[it.kind]
    const eq = [...sel].filter(j => it.nums[j] === it.over && !test(it.over)), extra = [...sel].filter(j => !test(it.nums[j]) && it.nums[j] !== it.over), miss = want.filter(j => !sel.has(j))
    if (eq.length) add('n', `点了 ${it.over}：「${word} ${it.over}」不包括 ${it.over} 本身`, '审题')
    if (extra.length) add('n', `点了不符合的：${extra.map(j => it.nums[j]).join('、')}`, '审题')
    if (miss.length) add('n', `漏了 ${miss.length} 个：${miss.map(j => it.nums[j]).join('、')}`, '漏题')
    if (!eq.length && !extra.length && !miss.length) { habits.add('审题'); add('y', `${word} ${it.over} 的都找对了`) }
    const v = a.v === '' || a.v == null ? null : Number(a.v), unit = a.unit || ''
    if (v == null) add('n', '个数没填', '漏题')
    else if (v !== sel.size) add('n', `你点了 ${sel.size} 个，却写了 ${v}`, '计算失误')
    if (!unit) add('n', '答句忘写单位', '格式规范'); else if (unit !== it.unit) add('n', `单位写成了「${unit}」`, '格式规范'); else habits.add('格式规范')
    const ok = v === want.length && unit === it.unit
    if (ok) add('y', `${it.ask} ${v} ${unit}`)
    return { items, ok, habits: [...habits], given: `点了 ${[...sel].map(j => it.nums[j]).join(',')} | ${v ?? ''}${unit}`, kw, unitMiss: !unit && v === want.length }
  }
  /** 竖式：每一位对不对，能认出「忘了加进位」「忘了退位」 */
  /** 除法竖式：商每一位、下面各行、余数 */
  function judgeDiv(it, steps) {
    const items = [], habits = new Set(), add = (good, msg, cat = '') => items.push({ i: 0, good, msg, cat }), got = steps?.[0]?.cells || {}, L = it.div
    const num = x => x === '' || x == null ? null : Number(x), WEI = n => ['个位', '十位', '百位', '千位'][n] || ''
    const n = String(it.a).length, place = j => WEI(n - 1 - j)
    let ok = true, rowsOk = true
    L.q.forEach((x, j) => {
      const w = num(got['q' + j])
      if (x == null) { if (w) { ok = false; add('n', `${String(it.a).slice(0, j + 1)} 比 ${it.b} 小，不够商 1，商的${place(j)}不写`, '计算失误') } return }
      if (w === x) return
      ok = false
      if (x === 0 && w == null) add('n', `商的${place(j)}漏了 0：这一位不够除，要在商上写 0`, '计算失误')
      else if (w == null) add('n', `商的${place(j)}空着没填`, '漏题')
      else add('n', `商的${place(j)}应该是 ${x}，你写了 ${w}`, '计算失误')
    })
    L.rows.forEach((r, k) => {
      const len = String(r.v).length, w = num([...Array(len).keys()].map(p => got[`r${k}_${p}`] ?? '').join(''))
      const last = k === L.rows.length - 1
      if (w === r.v) return
      if (last) { ok = false; add('n', w != null && w >= it.b ? `余数 ${w} 比除数 ${it.b} 还大，商还能再大` : `最后的余数应该是 ${r.v}，你写了 ${w ?? '空'}`, '计算失误') }
      else { rowsOk = false; add('h', `第 ${k + 1} 行应该是 ${r.v}${r.kind === 'prod' ? '（商 × 除数）' : '（减下来再落下一位）'}，你写了 ${w ?? '空'}`, '计算失误') }
    })
    if (ok) { add('y', `${it.text} = ${it.answer}${it.rem ? ` …… ${it.rem}` : ''}，商和余数都对`); if (rowsOk) habits.add('计算失误') }
    // 部分得分：商的每一位和最后的余数，写对几个占几成
    const qs = L.q.map((x, j) => [x, num(got['q' + j])]).filter(([x]) => x != null), lastRow = L.rows.at(-1), lenR = String(lastRow?.v ?? '').length
    const remOk = !lastRow || num([...Array(lenR).keys()].map(p => got[`r${L.rows.length - 1}_${p}`] ?? '').join('')) === lastRow.v
    const part = (qs.filter(([x, w]) => x === w).length + (remOk ? 1 : 0)) / (qs.length + 1)
    return { items, ok, part, habits: [...habits], given: L.q.map((_, j) => got['q' + j] ?? '_').join('') + '……' + (got[`r${L.rows.length - 1}_0`] ?? ''), kw: 0, chainOk: ok && rowsOk }
  }
  /** 验算：除法用乘法验，加减用逆运算，乘法估一估。只算过程，对了给过程奖 */
  function judgeCheck(it, a, i, J) {
    const v = (Array.isArray(a?.vs) ? a.vs : []).map(x => x === '' || x == null ? null : Number(x)), add = (good, msg) => J.items.push({ i, good, msg, cat: good === 'y' ? '' : '漏题' })
    let good = false
    if (it.check === 'mul') good = v[0] === it.answer && v[1] === it.b && (v[2] ?? 0) === it.rem && v[3] === it.a
    if (it.check === 'back') good = it.op === '+' ? v[0] === it.answer && v[1] === it.b && v[2] === it.a : v[0] === it.answer && v[1] === it.b && v[2] === it.a
    if (it.check === 'estimate') good = v[0] != null && v[0] % 10 === 0 && Math.abs(v[0] - it.a) <= (v[0] % 100 === 0 ? 50 : 5) && v[1] === v[0] * it.b
    add(good ? 'y' : 'h', good ? '验算对上了' : { mul: `验算：${it.answer} × ${it.b}${it.rem ? ` + ${it.rem}` : ''} = ${it.a}`, back: it.op === '+' ? `验算：${it.answer} − ${it.b} = ${it.a}` : `验算：${it.answer} + ${it.b} = ${it.a}`, estimate: '估算：把第一个数看成接近它的整十或整百数，再乘' }[it.check])
    return good
  }
  function judgeColumn(it, steps) {
    const items = [], habits = new Set(), add = (good, msg, cat = '') => items.push({ i: 0, good, msg, cat }), got = steps?.[0]?.cells || {}
    const NAME = ['个位', '十位', '百位', '千位', '万位'], num = x => x === '' || x == null ? null : Number(x), da = String(it.a).split('').reverse().map(Number), db = String(it.b).split('').reverse().map(Number)
    let ok = true, carryOk = true
    for (const c of it.cells) {
      const w = num(got[`${c.kind === 'digit' ? 'd' : 'c'}${c.col}`])
      if (c.kind === 'carry') { if ((w ?? 0) !== c.v) { carryOk = false; const nm = it.op === '−' ? '退位' : '进位'; add('h', c.v ? `${NAME[c.col]}上面要写${nm} ${c.v}${w ? `，你写了 ${w}` : '，你空着'}` : `${NAME[c.col]}上面不用写${nm}，你写了 ${w}`, '计算失误') } continue }
      if (w == null) { ok = false; add('n', `${NAME[c.col]}空着没填`, '漏题'); continue }
      if (w === c.v) continue
      ok = false
      if (c.trap === w) add('n', it.op === '×' ? `${NAME[c.col]}忘了加进位：${da[c.col]} × ${it.b} 得 ${da[c.col] * it.b}，加上进位 ${c.cin} 是 ${da[c.col] * it.b + c.cin}，写 ${c.v}` : it.op === '+' ? `${NAME[c.col]}忘了加进位 1：${da[c.col] || 0} + ${db[c.col] || 0} + 1，写 ${c.v}` : `${NAME[c.col]}忘了退位：这一位被右边借走了 1，要先减 1，写 ${c.v}`, '计算失误')
      else add('n', `${NAME[c.col]}应该是 ${c.v}，你写了 ${w}`, '计算失误')
    }
    const top = Math.max(...it.cells.filter(c => c.kind === 'digit').map(c => c.col))
    for (const k of Object.keys(got)) if (k[0] === 'd' && +k.slice(1) > top && num(got[k])) { ok = false; add('n', `${NAME[+k.slice(1)]}不用写，得数只有 ${top + 1} 位`, '计算失误') }
    if (ok) { add('y', `${it.text} = ${it.answer}，每一位都对`); if (carryOk) habits.add('计算失误') }
    // 部分得分按得数里写对的位数算（进位小格不算）
    const digits = it.cells.filter(c => c.kind === 'digit'), part = digits.filter(c => num(got[`d${c.col}`]) === c.v).length / digits.length
    return { items, ok, part, habits: [...habits], given: digits.map(c => got[`d${c.col}`] ?? '_').reverse().join(''), kw: 0, chainOk: ok && carryOk }
  }
  /** 算式在小学范围里算不下去时说清楚原因：中间不够减（出现负数）或除不尽 */
  function unreasonable(t) {
    if (!validExpr(t)) return ''
    let u = stripParens(t)
    while (u.length > 1) {
      const k = nextOp(u); if (k < 0) return ''
      const v = calcOp(u[k - 1], u[k], u[k + 1]), part = showExpr(u.slice(k - 1, k + 2))
      if (Number.isInteger(v) && v < 0) return `${part} 不够减，算出来是负数，说明方法不对`
      if (!Number.isInteger(v)) return `${part} 除不尽，说明方法不对`
      u = reduceAt(u, k, v)
    }
    return ''
  }
  /** 分步应用题：每一步列式和得数都照孩子自己上一步的得数往下走 */
  function judgeMulti(it, steps) {
    const items = [], habits = new Set(), add = (i, good, msg, cat = '') => items.push({ i, good, msg, cat }), flow = it.flow
    let ok = true, goalOk = false, own = [], unitsOk = true, calcOk = true, exprs = [], given = [], kwM = 0
    flow.forEach((type, i) => {
      const a = steps?.[i] || {}, k = it.stepOf[i], P = it.parts[k], tag = it.parts.length > 1 ? `第${'一二三四'[k]}步` : ''
      if (type === 'circle') { const c = judgeCircle(it, a); kwM = c.kw; if (c.kw === 2) habits.add('审题'); return add(i, c.good, c.msg, c.cat) }
      if (type === 'goal') {
        const g = Number(a.i); given.push('先求 ' + (it.goals[g]?.t ?? '?'))
        if (it.goals[g]?.ok) { goalOk = true; habits.add('策略缺失'); return add(i, 'y', `先求「${it.goals[g].t}」，找对了`) }
        return add(i, 'n', `先求「${it.goals[g]?.t ?? '？'}」走不通，要先求「${it.goals.find(x => x.ok).t}」`, '策略缺失')
      }
      if (type === 'build') {
        const raw = Array.isArray(a.expr) ? a.expr.map(x => typeof x === 'number' || /^\d+$/.test(x) ? Number(x) : String(x)) : [], chips = (a.chips || [])
        const prevChip = P.tk.slice(0, P.prevAt).filter(x => typeof x === 'number').length
        // chips 和算式一一对应（符号那一格是 null）
        const mine = raw.map((x, j) => typeof x === 'number' && k && chips[j] === prevChip ? own[k - 1] ?? x : x)   // 照孩子自己上一步的得数
        const truth = raw.map((x, j) => typeof x === 'number' && k && chips[j] === prevChip ? it.parts[k - 1].v : x)   // 换成上一步正确的得数，看方法对不对
        given.push(showExpr(mine))
        if (!validExpr(raw)) { ok = false; exprs[k] = null; return add(i, 'n', `${tag}算式没写完整`, '漏题') }
        exprs[k] = exprValue(mine)
        const v = exprValue(truth)
        if (v === P.v && sameNums(truth, P.tk)) return add(i, 'y', `${tag}列式 ${showExpr(mine)}，方法对`)
        if (v === P.v) return add(i, 'h', `${tag}列式 ${showExpr(mine)} 得数碰巧对了，但用到的数和题目对不上`, '审题')
        // 方法不对：哪怕最后的得数碰巧写对，整题也不算对（W51 爬楼梯：中间减出负数，最后照样填对了答案）
        ok = false
        const tp = it.traps?.find(x => x.value === v), part = (exprSteps(P.tk) || []).some(st => st.v === v) || (k && v === it.parts[k - 1].v)
        add(i, 'n', `${tag}列式 ${showExpr(mine)}：${tp?.say || (part ? `这只算出了一部分，这一步要求的是${P.ask}` : unreasonable(truth) || `求${P.ask}，和这个算式对不上`)}`, tp?.error_type || (part ? '审题' : it.err))
      }
      if (type === 'say') {
        const v = a.v === '' || a.v == null ? null : Number(a.v), unit = a.unit || '', fin = exprs[k]
        own[k] = v; given.push(`${v ?? ''}${unit}`)
        if (v == null) { ok = false; return add(i, 'n', `${tag}得数没填`, '漏题') }
        if (fin != null && !Number.isNaN(fin) && v !== fin) { calcOk = false; add(i, 'n', `${tag}算式算出来是 ${fin}，你写了 ${v}`, '计算失误') }
        else if (fin != null && Number.isNaN(fin)) ok = false      // 自己的算式算不下去（不够减、除不尽），得数不能算对
        if (!unit) { unitsOk = false; add(i, 'n', `${tag}得数后面忘写单位`, '格式规范') }
        else if (unit !== P.unit) { unitsOk = false; add(i, 'n', `${tag}单位写成了「${unit}」，这里是「${P.unit}」`, '格式规范') }
        else if (v === fin) add(i, 'y', `${tag}${k === it.parts.length - 1 ? it.ask : P.pre} ${v} ${unit}`)
        if (k === it.parts.length - 1 && !(v === it.answer && unit === it.unit)) ok = false
      }
    })
    if (unitsOk) habits.add('格式规范')
    if (calcOk) habits.add('计算失误')
    return { items, ok, habits: [...habits], given: given.join(' | '), kw: kwM, goalOk, unitMiss: items.filter(x => x.good === 'n').every(x => x.msg.includes('忘写单位')) && items.some(x => x.msg.includes('忘写单位')) }
  }
  function judge(it, steps) {
    if (it.format === 'column') {
      const J = it.op === '÷' ? judgeDiv(it, steps) : judgeColumn(it, steps)
      if (it.check) { const g = judgeCheck(it, steps?.[1], 1, J); J.chainOk = J.chainOk && g }
      return J
    }
    if (it.format === 'multistep') return judgeMulti(it, steps)
    if (it.format === 'stat') return judgeStat(it, steps)
    if (it.format === 'data') return judgeData(it, steps)
    const flow = flowOf(it), items = [], habits = new Set()
    const add = (i, good, msg, cat = '') => items.push({ i, good, msg, cat })
    const trap = v => it.traps?.find(t => t.value === v)
    let expr = null, final = null, ok = true, given = [], kw = 0, goalOk = false, chainOk = true, rangeOk = false, blankMiss = false, unitMiss = false
    flow.forEach((type, i) => {
      const a = steps?.[i] || {}
      if (type === 'fill' && it.rem != null) {
        // 有余数的除法：商和余数两格
        const [q, r] = (Array.isArray(a.vs) ? a.vs : []).map(x => x === '' || x == null ? null : Number(x)); given.push(`${q ?? ''}……${r ?? ''}`)
        if (q === it.answer && r === it.rem) { habits.add('计算失误'); return add(i, 'y', `${it.text} = ${q} …… ${r}，对`) }
        ok = false
        if (q == null || r == null) return add(i, 'n', '商和余数都要填', '漏题')
        if (r >= it.div) return add(i, 'n', `余数 ${r} 比除数 ${it.div} 还大（或一样大），说明商还能再大。余数一定要比除数小`, '计算失误')
        return add(i, 'n', q * it.div + r === it.answer * it.div + it.rem ? `商和余数凑起来是对的，但商要尽量大：应该是 ${it.answer} …… ${it.rem}` : `应该是 ${it.answer} …… ${it.rem}，你写了 ${q} …… ${r}。验算：商 × 除数 + 余数 = 被除数`, '计算失误')
      }
      if (type === 'fill') {
        const v = a.v === '' || a.v == null ? null : Number(a.v); given.push(v)
        if (v === it.answer) { add(i, 'y', `${it.format === 'fix' ? '正确的得数' : '得数'} ${v}，对`); return }
        ok = false
        if (v == null) return add(i, 'n', '得数没填', '漏题')
        const tp = trap(v); add(i, 'n', tp?.say || `得数应该是 ${it.answer}，你写了 ${v}`, tp?.error_type || '计算失误')
      } else if (type === 'first') {
        const k = Number(a.i), right = it.first; given.push('先算 ' + (it.tokens[k] ?? '?'))
        if (k === right) { habits.add('概念不清'); return add(i, 'y', `先算 ${it.tokens[k]}，对`) }
        ok = false; add(i, 'n', `先算了 ${it.tokens[k] ?? '？'}。${it.tokens.includes('(') ? '有括号，先算括号里面的' : '没有括号，先算乘除，再算加减'}，应该先算 ${it.tokens[right]}`, it.err)
      } else if (type === 'clock') {
        const z = Number(a.zone); given.push(`钟面位置 ${z}`)
        if (z === it.answer) return add(i, 'y', '时针拨对了')
        ok = false; add(i, 'n', trap(z) ? '几时半，时针在两个数的正中间，不是正好指着整点' : '时针拨的位置不对', trap(z)?.error_type || it.err)
      } else if (type === 'range') {
        const k = Number(a.i); given.push(it.ranges[k]?.t)
        if (it.ranges[k]?.ok) { rangeOk = true; habits.add('计算失误'); return add(i, 'y', `估在 ${it.ranges[k].t}，估得对`) }
        ok = false; add(i, 'n', `估的范围不对，应该在 ${it.ranges.find(r => r.ok).t}。先看最高位，大概是几百、几十`, '计算失误')
      } else if (type === 'spot') {
        const k = Number(a.i); given.push(`第 ${k + 1} 行`)
        if (k === it.bad) return add(i, 'y', `找到了，最先错的是第 ${k + 1} 行`)
        ok = false; add(i, 'n', `最先出错的是第 ${it.bad + 1} 行，你点了第 ${k + 1} 行。从上往下一行一行对`, '漏题')
      } else if (type === 'blanks') {
        const vals = Array.isArray(a.vals) ? a.vals : []; given.push(vals.join(','))
        let n = 0   // vals 按 □ 的顺序排，一行里可以有几个 □
        it.blanks.forEach(b => {
          const want = [b.a].flat(), got = want.map(() => { const x = vals[n++]; return String(x ?? '') === '' ? null : Number(x) }), t = b.t.replace(/□/g, '（ ）')
          if (got.every((x, j) => x === want[j])) add(i, 'y', `${t}：${got.join('、')}，对`)
          else if (got.some(x => x == null)) { ok = false; blankMiss = true; add(i, 'n', `${t}：有空着没填`, '漏题') }
          else {
            ok = false
            // 尺子没从 0 刻度开始量：把终点的读数当成了长度
            const hint = it.fig?.kind === 'ruler' && it.fig.from > 0 && got.length === 2 && got[0] * 10 + got[1] === it.fig.to ? '。尺子没有从 0 开始，要用终点的读数减去起点的读数' : ''
            const tp = (b.traps || []).find(x => JSON.stringify([x.a].flat()) === JSON.stringify(got))     // 新题型按常见错法给的提示
            add(i, 'n', `${t}：应该是 ${want.join('、')}，你写了 ${got.join('、')}${hint}${tp ? '。' + tp.say : ''}`, tp ? it.err : '计算失误')
          }
        })
      } else if (type === 'place') {
        // 间隔摆一摆：一侧要摆的刻度和孩子点上的刻度一一对上才算对
        const f = it.fig, want = gapSpots(f), total = gapTicks(f), q = GAP_ITEMS[f.item]?.q || '个'
        const got = [...new Set((Array.isArray(a.at) ? a.at : []).map(Number).filter(k => Number.isInteger(k) && k >= 0 && k < total))].sort((p, r) => p - r)
        given.push(`摆了 ${got.length} ${q}`)
        const miss = want.filter(k => !got.includes(k)), extra = got.filter(k => !want.includes(k)), end = k => k === 0 || k === f.n
        if (!miss.length && !extra.length) return add(i, 'y', `摆对了，${f.sides === 2 ? '一侧' : '一共'}摆 ${want.length} ${q}`)
        ok = false
        if (!got.length) return add(i, 'n', '还没摆', '漏题')
        const msgs = []
        if (f.shape === 'square' && miss.some(k => k % f.n === 0)) msgs.push('四个角上也要摆，一个角只摆一个（两条边共用）')
        if (f.ends === 'both' && miss.some(end)) msgs.push('两头也要摆：起点和终点都有')
        if (f.ends === 'none' && extra.some(end)) msgs.push('题目说两头不摆，起点和终点要空着')
        if (f.ends === 'one' && extra.includes(f.n)) msgs.push('只摆起点那一头，终点不摆')
        if (f.ends === 'one' && miss.includes(0)) msgs.push('起点那一头要摆')
        const midMiss = miss.filter(k => !(f.shape === 'square' ? k % f.n === 0 : end(k)))
        if (midMiss.length) msgs.push(`中间还有 ${midMiss.length} 个刻度没摆，每隔一段都要摆`)
        add(i, 'n', msgs.join('；') || `应该摆 ${want.length} ${q}，你摆了 ${got.length} ${q}`, it.err)
      } else if (type === 'share') {
        // 拆一拆分一分：每盘分到的和剩下的，合起来要等于原数；分完时剩下的只能是不够每盘 1 个的一
        const f = it.fig, k = f.k, nums = x => ['h', 't', 'o'].map(p => Math.max(0, Math.floor(Number(x?.[p]) || 0)))
        const [ph, pt, po] = nums(a.per), [lh, lt, lo] = nums(a.left), val = ph * 100 + pt * 10 + po, rest = lh * 100 + lt * 10 + lo, q = Math.floor(f.n / k), r = f.n % k
        given.push(`每盘 ${ph} 个百 ${pt} 个十 ${po} 个一，剩 ${rest}`)
        if (val * k + rest !== f.n) { ok = false; return add(i, 'n', '还没分', '漏题') }
        if (val === q && rest === r && !lh && !lt) {
          if (ph === Math.floor(q / 100) && pt === Math.floor(q / 10) % 10 && po === q % 10) return add(i, 'y', `分完了，每盘 ${q}${r ? `，剩下 ${r} 个一不够再分` : ''}`)
          return add(i, 'h', `每盘 ${q} 是对的。下次可以先整百整百地分，分不完的再拆开`, it.err)
        }
        ok = false
        if (lh || lt) add(i, 'n', `还剩 ${[lh ? `${lh} 个百` : '', lt ? `${lt} 个十` : ''].filter(Boolean).join('、')}没分：不够每盘 1 个，就拆开接着分`, it.err)
        else if (rest >= k) add(i, 'n', `还剩 ${rest} 个一，还够每盘再分`, '漏题')
        else add(i, 'n', `每盘应该是 ${q}`, it.err)
      } else if (type === 'draw') {
        const e = a.mm == null || a.mm === '' ? NaN : Number(a.mm), cm = mm => `${Math.floor(mm / 10)} 厘米 ${mm % 10} 毫米`
        given.push(Number.isFinite(e) ? `画到 ${cm(e)}` : '没画')
        if (e === it.answer) { habits.add('计算失误'); return add(i, 'y', `从 ${cm(it.from)} 画到 ${cm(it.answer)}，长 ${cm(it.len)}，对`) }
        ok = false
        if (!Number.isFinite(e) || e === it.from) return add(i, 'n', '线段还没画', '漏题')
        const d = e - it.answer
        add(i, 'n', it.from > 0 && e === it.len ? `线段要从 ${cm(it.from)} 的刻度开始画，不是从 0 开始，应该画到 ${cm(it.answer)}`
          : d % 10 === 0 ? `整厘米数错了 ${Math.abs(d) / 10} 厘米，应该画到 ${cm(it.answer)}，你画到了 ${cm(e)}。再数一遍大格`
          : Math.abs(d) < 10 ? `厘米数对了，毫米差了 ${Math.abs(d)} 毫米，应该画到 ${cm(it.answer)}。数一数小格`
          : `应该画到 ${cm(it.answer)}，你画到了 ${cm(e)}`, it.err)
      } else if (type === 'choose') {
        const name = k => it.opts[k]?.t || `第 ${k + 1} 个`, right = it.opts.flatMap((o, k) => o.ok ? [k] : [])
        if (it.mode === 'multi') {
          const sel = [...new Set((Array.isArray(a.sel) ? a.sel : []).map(Number).filter(k => Number.isInteger(k) && k >= 0 && k < it.opts.length))].sort((p, q) => p - q)
          given.push(sel.map(name).join('、') || '没选')
          if (sel.length === right.length && sel.every((k, j) => k === right[j])) return add(i, 'y', `选对了：${right.map(name).join('、')}`)
          ok = false
          if (!sel.length) return add(i, 'n', '一个都没选', '漏题')
          const extra = sel.filter(k => !it.opts[k].ok), miss = right.filter(k => !sel.includes(k))
          if (extra.length) add(i, 'n', `多选了「${name(extra[0])}」：${it.opts[extra[0]].say || '它不符合题目的要求'}`, it.opts[extra[0]].err || it.err)
          if (miss.length) add(i, 'n', `漏选了「${miss.map(name).join('、')}」，要选出全部符合的`, '漏题')
        } else {
          const k = a.i == null ? NaN : Number(a.i), o = it.opts[k]; given.push(o ? name(k) : '没选')
          if (o?.ok) return add(i, 'y', it.stem ? `${it.stem.l} ${o.t} ${it.stem.r}，对` : `选「${name(k)}」，对`)
          ok = false
          add(i, 'n', it.stem ? `${it.stem.l} ○ ${it.stem.r}：应该是 ${name(right[0])}。${o?.say || ''}` : `应该选「${name(right[0])}」，你选了「${o ? name(k) : '？'}」。${o?.say || ''}`.replace(/。$/, ''), o?.err || it.err)
        }
      } else if (type === 'bins') {
        const put = Array.isArray(a.put) ? a.put.map(x => x == null || x === '' ? -1 : Number(x)) : [], valid = k => Number.isInteger(k) && k >= 0 && k < it.bins.length
        given.push(it.nums.map((x, j) => `${x}→${valid(put[j]) ? it.bins[put[j]].t : '没放'}`).join(' '))
        const miss = it.nums.filter((_, j) => !valid(put[j])).length, wrong = it.nums.flatMap((_, j) => valid(put[j]) && put[j] !== it.binOf[j] ? [j] : [])
        if (!miss && !wrong.length) return add(i, 'y', '每个数都放对了栏')
        ok = false
        if (miss) add(i, 'n', `还有 ${miss} 个数没放进栏里`, '漏题')
        for (const j of wrong.slice(0, 3)) add(i, 'n', `${it.nums[j]} 应该放在「${it.bins[it.binOf[j]].t}」，你放在了「${it.bins[put[j]].t}」。每一栏的两头也算在这一栏里`, it.err)
        if (wrong.length > 3) add(i, 'n', `还有 ${wrong.length - 3} 个数放错了栏`, it.err)
      } else if (type === 'circle') {
        const c = judgeCircle(it, a); kw = c.kw
        if (kw === 2) habits.add('审题')
        add(i, c.good, c.msg, c.cat)
      } else if (type === 'goal') {
        const k = Number(a.i); given.push('先求 ' + (it.goals[k]?.t ?? '?'))
        if (it.goals[k]?.ok) { goalOk = true; habits.add('策略缺失'); return add(i, 'y', `先求「${it.goals[k].t}」，找对了`) }
        add(i, 'n', `先求「${it.goals[k]?.t ?? '？'}」走不通，要先求「${it.goals.find(g => g.ok).t}」`, '策略缺失')
      } else if (type === 'build') {
        const t = a.i != null ? toTokens(it.choices[Number(a.i)]?.t || '') : (Array.isArray(a.expr) ? a.expr.map(x => typeof x === 'number' || /^\d+$/.test(x) ? Number(x) : String(x)) : [])
        expr = validExpr(t) ? t : null; given.push(showExpr(t))
        const v = expr ? exprValue(expr) : NaN, okT = toTokens(it.choices.find(c => c.ok).t)
        if (!expr) { ok = false; return add(i, 'n', '算式没写完整', '漏题') }
        if (it.remDiv) {   // 有余数的除法：算式本身算不出一个整数，看算式是不是同一个
          if (showExpr(expr) === showExpr(okT)) return add(i, 'y', `列式 ${showExpr(expr)}，方法对`)
          const tp = it.traps?.find(x => x.value === v); ok = false
          return add(i, 'n', `列式 ${showExpr(expr)}：${tp?.say || '和题目问的对不上'}`, tp?.error_type || it.err)
        }
        if (v === it.answer && sameNums(expr, okT)) return add(i, 'y', `列式 ${showExpr(expr)}，方法对`)
        if (v === it.answer) return add(i, 'h', `列式 ${showExpr(expr)} 得数碰巧对了，但用到的数和题目对不上`, '审题')
        // 方法不对：后面的得数就算碰巧写对，整题也不算对
        ok = false
        const tp = trap(v), part = (exprSteps(okT) || []).some(st => st.v === v)
        add(i, 'n', `列式 ${showExpr(expr)}：${tp?.say || (part ? `这只算出了一部分（${v}），问题问的是「${(it.ask || '').replace(/^答：/, '')}……」，还差一步` : unreasonable(expr) || '和题目问的对不上')}`, tp?.error_type || (part ? '审题' : it.err))
      } else if (type === 'chain') {
        let t = stripParens(flow.includes('build') ? expr || [] : toTokens(it.text))
        const lines = Array.isArray(a.lines) ? a.lines : []
        if (!t.length) return
        let r = 0, orderOk = true, calcOk = true
        for (const L of lines) {
          if (t.length < 2) break
          const k = Number(L.k), v = Number(L.v), right = nextOp(t)
          if (!canTap(t, k) || !Number.isInteger(v)) { ok = false; chainOk = false; add(i, 'n', `第 ${r + 1} 行没算完整`, '漏题'); t = []; break }
          const part = showExpr(t.slice(k - 1, k + 2)), should = calcOp(t[k - 1], t[k], t[k + 1])
          if (k !== right) {
            orderOk = false; chainOk = false
            add(i, 'n', `第 ${r + 1} 行先算了 ${part}，应该先算 ${showExpr(t.slice(right - 1, right + 2))}。${t.includes('(') ? '有括号先算括号里的' : '有乘除又有加减，先算乘除'}`, '概念不清')
          } else if (v !== should) {
            calcOk = false; chainOk = false
            const tp = it.lines?.[r]?.traps?.find(x => x.value === v)
            add(i, 'n', tp?.say || `第 ${r + 1} 行 ${part} 应该等于 ${should}，你写了 ${v}`, tp?.error_type || '计算失误')
          } else add(i, 'y', `第 ${r + 1} 行 ${part} = ${v}，对`)
          t = reduceAt(t, k, v); r++
        }
        if (t.length > 1) { ok = false; chainOk = false; add(i, 'n', '递等式还没算到最后', '漏题') }
        else final = t[0]
        if (orderOk && r) habits.add('概念不清')
        if (calcOk && r) habits.add('计算失误')
        if (it.format === 'steps') { given.push(final); if (!chainOk || final !== it.answer) ok = false }
      } else if (type === 'say' && it.answers) {
        // 答句有几格，每格一个数一个单位
        const vs = (Array.isArray(a.vs) ? a.vs : []).map(x => x === '' || x == null ? null : Number(x)), us = Array.isArray(a.units) ? a.units : []
        given.push(it.answers.map((_, j) => `${vs[j] ?? ''}${us[j] || ''}`).join(' '))
        let allUnit = true
        it.answers.forEach((x, j) => {
          const tag = it.answers.length > 1 ? `答句第 ${j + 1} 格` : '答句'
          if (vs[j] == null) { ok = false; add(i, 'n', `${tag}没填`, '漏题') }
          else if (vs[j] !== x.a) { ok = false; add(i, 'n', `${tag}应该是 ${x.a}，你写了 ${vs[j]}`, '计算失误') }
          if (!us[j]) { ok = false; allUnit = false; unitMiss = true; add(i, 'n', `${tag}忘写单位`, '格式规范') }
          else if (us[j] !== x.unit) { ok = false; allUnit = false; add(i, 'n', `${tag}单位写成了「${us[j]}」，应该是「${x.unit}」`, '格式规范') }
        })
        if (allUnit) habits.add('格式规范')
        if (ok) add(i, 'y', `${it.answers.reduce((t, x) => t.replace('□', `${x.a} ${x.unit}`), it.ask)}，都对`)
      } else if (type === 'say') {
        const v = a.v === '' || a.v == null ? null : Number(a.v), unit = a.unit || ''
        const fin = final ?? (expr ? exprValue(expr) : it.answer)
        given.push(`${v ?? ''}${unit}`)
        if (v == null) add(i, 'n', '答句里的得数没填', '漏题')
        else if (v !== fin) add(i, 'n', `上面算出的是 ${fin}，答句里写了 ${v}`, '计算失误')
        if (!unit) { unitMiss = true; add(i, 'n', '答句忘写单位', '格式规范') }
        else if (unit !== it.unit) add(i, 'n', `单位写成了「${unit}」，这里应该是「${it.unit}」`, '格式规范')
        else { habits.add('格式规范'); if (v === fin) add(i, 'y', `${it.ask} ${v} ${unit}，单位写对了`) }
        if (!(v === it.answer && unit === it.unit)) ok = false
      }
    })
    if (['word', 'plan'].includes(it.format) && !flow.includes('say')) ok = false
    return { items, ok, habits: [...habits], given: given.filter(x => x != null && x !== '').join(' | '), kw, goalOk, chainOk, rangeOk, blankMiss, unitMiss }
  }
  /** 经过时间画成一条时间线：先走到整时，再数整小时，最后数到结束的分 */
  function timeline(a, b) {
    const H = x => `${(Math.floor(x / 60) + 11) % 12 + 1}:00`, hm = x => `${x.h}:${String(x.m).padStart(2, '0')}`
    const A = a.h % 12 * 60 + a.m, B = A + ((b.h % 12 * 60 + b.m - A + 720) % 720), up = Math.ceil(A / 60) * 60, down = Math.floor(B / 60) * 60, d = B - A
    const total = `一共经过 ${Math.floor(d / 60) ? `${Math.floor(d / 60)} 小时 ` : ''}${d % 60 ? `${d % 60} 分` : ''}`.trim()
    if (up > down) return [`${hm(a)} 到 ${hm(b)} 是 ${d} 分`]
    return [...(A < up ? [`${hm(a)} 到 ${H(up)} 是 ${up - A} 分`] : []), ...(down > up ? [`${H(up)} 到 ${H(down)} 是 ${(down - up) / 60} 小时`] : []), ...(B > down ? [`${H(down)} 到 ${hm(b)} 是 ${B - down} 分`] : []), total]
  }
  /** 正确做法，交卷后给孩子看 */
  function solution(it) {
    if (it.format === 'column' && it.op === '÷') return { explain: it.explain, lines: [`${it.text} = ${it.answer}${it.rem ? ` …… ${it.rem}` : ''}`, ...(it.div.zeroMid ? ['商的中间有一位不够除，要写 0'] : []), `验算：${it.answer} × ${it.b}${it.rem ? ` + ${it.rem}` : ''} = ${it.a}`] }
    if (it.format === 'column') { const ca = it.cells.filter(c => c.kind === 'carry' && c.v).map(c => `往${['个', '十', '百', '千'][c.col]}位${it.op === '−' ? '退' : '进'} ${c.v}`); return { explain: it.explain, lines: [`${it.text} = ${it.answer}`, ...(ca.length ? [ca.join('，')] : [])] } }
    if (it.format === 'multistep') return { explain: it.explain, lines: [...(it.goals ? [`先求：${it.goals.find(g => g.ok).t}`] : []), ...it.parts.map((P, k) => `第${'一二三四'[k]}步：求${P.ask}  ${P.e} = ${P.v}（${P.unit}）`), `${it.ask} ${it.answer} ${it.unit}`] }
    if (it.format === 'stat') return { explain: it.explain, lines: [it.cats.map((c, j) => `${c} ${it.vals[j]}`).join('，') + `，合计 ${it.answer}`,
      ...it.asks.map((q, j) => `（${j + 1}）${q.flow[0] === 'pickcat' ? `${q.kind === 'max' ? '最多' : '最少'}的是${it.cats[q.ans]}` : `${it.vals[q.use[0]]} ${q.use[1]} ${it.vals[q.use[2]]} = ${q.ans}（${q.unit}）  ${q.pre} ${q.ans} ${q.unit}`}`)] }
    if (it.format === 'data') { const t = { over: x => x > it.over, under: x => x < it.over, atleast: x => x >= it.over }[it.kind]; return { explain: it.explain, lines: [`符合的是 ${it.nums.filter(t).join('、')}`, `${it.ask} ${it.answer} ${it.unit}`] } }
    const cm = mm => `${Math.floor(mm / 10)} 厘米 ${mm % 10} 毫米`
    if (it.format === 'draw') return { explain: it.explain, lines: [`从 ${cm(it.from)} 的刻度画到 ${cm(it.answer)}，线段长 ${cm(it.len)}`] }
    if (it.format === 'choice') {
      const okOpts = it.opts.filter(o => o.ok)
      return { explain: it.explain, lines: [it.stem ? `${it.stem.l} ${okOpts[0].t} ${it.stem.r}` : `正确答案：${okOpts.map(o => o.t || '图').join('、')}`], ...(it.svg ? { stemSvg: it.svg } : {}), ...(okOpts.length === 1 && okOpts[0].svg ? { rightSvg: okOpts[0].svg } : {}) }
    }
    if (it.format === 'bins' && !it.blanks) return { explain: it.explain, lines: it.bins.map((b, j) => `${b.t}：${it.nums.filter((_, k) => it.binOf[k] === j).join('、') || '没有'}`) }
    const t = it.choices ? toTokens(it.choices.find(c => c.ok).t) : ['steps', 'oral', 'estimate', 'fix'].includes(it.format) ? toTokens(it.text) : null
    const lines = t && exprSteps(t)?.length > 1 ? [showExpr(t), ...exprSteps(t).map(st => '= ' + showExpr(reduceAt(st.t, st.k, st.v)))] : t ? [`${showExpr(t)} = ${it.answer}`] : []
    if (it.format === 'first') lines.push(`先算 ${it.tokens[it.first]}`)
    if (it.format === 'clock') lines.push(`时针指在 ${it.minute ? `${Math.floor(it.answer / 2) || 12} 和 ${Math.floor(it.answer / 2) % 12 + 1} 的正中间` : `${Math.floor(it.answer / 2) || 12}`}`)
    if (it.fig?.kind === 'ruler') lines.push(`尺子上从 ${it.fig.from / 10} 厘米量到 ${it.fig.to / 10} 厘米，长度是 ${cm(it.fig.to - it.fig.from)}${it.fig.from ? '（终点的读数减起点的读数）' : ''}`)
    if (it.format === 'gap') {
      const f = it.fig, per = gapSpots(f).length, q = GAP_ITEMS[f.item]?.q || '个'
      lines.push(`间隔数：${f.len.split(' ')[0]} ÷ ${f.every.split(' ')[0]} = ${f.n} 个${f.shape === 'square' ? '（一条边）' : ''}`,
        { both: `两头都摆：${f.n} + 1 = ${per} ${q}`, none: `两头不摆：${f.n} − 1 = ${per} ${q}`, one: `只摆一头：和间隔数一样，${per} ${q}`, loop: f.shape === 'square' ? `围成一圈，角上的两条边共用：${f.n} × 4 = ${per} ${q}` : `围成一圈，首尾相接：和间隔数一样，${per} ${q}` }[f.ends],
        ...(f.sides === 2 ? [`两侧：${per} × 2 = ${per * 2} ${q}`] : []))
    }
    if (it.format === 'elapsed') lines.push(...timeline(it.fig.a, it.fig.b))
    if (['multi', 'bins', 'split', 'elapsed'].includes(it.format)) lines.push(...it.blanks.map(b => [b.a].flat().reduce((t, x) => t.replace('□', x), b.t)))
    if (it.format === 'fix') lines.unshift(`最先错的是第 ${it.bad + 1} 行`)
    if (it.format === 'plan') lines.unshift(`先求：${it.goals.find(g => g.ok).t}`)
    if (it.rem != null) lines.splice(0, lines.length, `${it.text} = ${it.answer} …… ${it.rem}`, `验算：${it.answer} × ${it.div} + ${it.rem} = ${it.answer * it.div + it.rem}`)
    if (it.remDiv) lines.splice(0, lines.length, `${showExpr(toTokens(it.choices.find(c => c.ok).t))} = ${it.answers.map(x => x.a).join(' …… ')}`)
    if (it.answers) lines.push(it.answers.reduce((t, x) => t.replace('□', `${x.a} ${x.unit}`), it.ask) + (it.tail ? ' ' + it.tail : ''))
    else if (it.ask) lines.push(`${it.ask} ${it.answer} ${it.unit}${it.tail ? ' ' + it.tail : ''}`)
    return { lines, explain: it.explain }
  }
  /** 答错以后「跟着正确做法再做一遍」：一步一个空，孩子填，不计金币。答案交卷后已经给孩子看过了 */
  function walk(it) {
    const out = [], NAME = ['个位', '十位', '百位', '千位', '万位']
    const chainOf = t => (exprSteps(t) || []).forEach(st => out.push({ q: `${showExpr(st.t)}，先算 ${showExpr(st.t.slice(st.k - 1, st.k + 2))} = □`, a: st.v }))
    if (it.format === 'column' && it.op === '÷') { it.div.q.forEach((x, j) => { if (x != null) out.push({ q: `${it.text}：商的第 ${j + 1} 位（对着被除数的第 ${j + 1} 位）写几？ □`, a: x }) }); if (it.rem) out.push({ q: `余数是 □`, a: it.rem }) }
    else if (it.format === 'column') it.cells.filter(c => c.kind === 'digit').forEach(c => out.push({ q: `${it.text}：${NAME[c.col]}写几？${c.cin ? `（别忘了${it.op === '−' ? '退位' : '进位'} ${c.cin}）` : ''} □`, a: c.v }))
    else if (it.format === 'stat') { it.cats.forEach((c, j) => out.push({ q: `${c}：□`, a: it.vals[j] })); out.push({ q: '合计：□', a: it.answer }); it.asks.forEach((q, j) => { if (q.use) out.push({ q: `（${j + 1}）${it.vals[q.use[0]]} ${q.use[1]} ${it.vals[q.use[2]]} = □`, a: q.ans, unit: q.unit, units: q.units }) }) }
    else if (it.format === 'data') out.push({ q: `${it.ask} □`, a: it.answer, unit: it.unit, units: it.units })
    else if (it.format === 'multistep') it.parts.forEach((P, k) => out.push({ q: `第${'一二三四'[k]}步：${P.e} = □`, a: P.v, unit: P.unit, units: P.units }))
    else if (it.answers) it.answers.forEach((x, j) => out.push({ q: it.answers.reduce((t, y, m) => t.replace('□', m < j ? `${y.a} ${y.unit}` : m === j ? '\u0000' : '……'), it.ask).replace('\u0000', '□'), a: x.a, unit: x.unit, units: it.units }))
    else if (it.rem != null) out.push({ q: `${it.text} = □ …… ${it.rem}（先填商）`, a: it.answer }, { q: `${it.text} = ${it.answer} …… □`, a: it.rem })
    else if (['multi', 'gap', 'split', 'elapsed'].includes(it.format) || (it.format === 'bins' && it.blanks)) it.blanks.forEach(b => [b.a].flat().forEach((x, j) => out.push({ q: [b.a].flat().reduce((t, y, m) => t.replace('□', m === j ? '\u0001' : m < j ? y : '…'), b.t).replace('\u0001', '□'), a: x })))
    else if (it.choices) { chainOf(toTokens(it.choices.find(c => c.ok).t)); out.push({ q: `${it.ask} □ ${it.tail || ''}`, a: it.answer, unit: it.unit, units: it.units }) }
    else if (['steps', 'oral', 'estimate', 'fix'].includes(it.format)) { const t = toTokens(it.text); if (exprSteps(t)?.length > 1) chainOf(t); else out.push({ q: `${it.text} = □`, a: it.answer }) }
    return out.length ? out : null
  }
  // 检查提醒只问一个习惯，不判答案；每天独立限两题，连续三题首答且未用本领答对后淡出。
  // 2026-12-10「指一指」：检查要落在一个动作上。问句类先在题干里点出问的是什么，再把问句和自己的答句放在一起对；长度、统计两类逐条勾。
  function checkHabit(it) {
    if (['04.1', '04.2'].includes(it.kp)) return { kind: 'length', text: '先看看单位是否一致，再核对量的是起点到终点的距离。', ticks: ['单位一样', '从起点量到终点'] }
    if (['data', 'bins', 'stat'].includes(it.format)) return { kind: 'count', text: '边界上的数算进去了吗？从第一个数按顺序检查，有没有漏掉或重复。', ticks: ['边界上的数看过了', '从头到尾按顺序数过一遍'] }
    if (['word', 'plan', 'multistep'].includes(it.format)) {
      const a = askSeg(it), habit = { kind: 'question', text: '题目最后问的是什么？再看最后一步，求的是不是这个量，单位合适吗？' }
      if (a < 0) return habit
      // 选项：问句 + 最多 3 段别的线索（条件），顺序按题号固定打乱
      const others = it.segs.flatMap((sg, i) => i !== a && !sg.n && ['must', 'support'].includes(circleRole(sg, it)) ? [i] : []).sort((x, y) => hash(it.id + x) - hash(it.id + y)).slice(0, 3)
      if (!others.length) return habit
      return { ...habit, text: '先点一下：题目最后问的是什么？', pick: [a, ...others].sort((x, y) => hash(it.id + 'p' + x) - hash(it.id + 'p' + y)).map(i => ({ i, t: it.segs[i].t })) }
    }
    return null
  }
  /** 选择题作答比最短阅读时间还快：交卷前问一句（不判对错，每题一次，不占检查提醒的额度） */
  const RUSH_FORMATS = ['choice']
  const rushMs = it => Math.max(6, Math.round(String([it.text || '', ...(it.opts || []).map(o => o.t || '')].join('')).length / 10)) * 1000
  function habitStreak(ctx, kind) {
    const saved = ctx.state.checkHabits?.[kind]
    if (saved) return saved.streak
    const byId = new Map((ctx.pack?.items || []).map(it => [it.id, it])); let streak = 0
    for (const row of [...ctx.log].reverse()) {
      const it = byId.get(row.item)
      if (!it || row.try !== 1 || checkHabit(it)?.kind !== kind) continue
      if (!row.correct || row.help?.length) break
      if (++streak >= 3) break
    }
    return streak
  }
  function creditReview(s, row) {
    if (row.status !== 'done' || row.kind !== 'diagnose' || row.reward !== 2 || Object.hasOwn(s.reviewRewards || {}, row.item)) return 0
    s.reviewRewards = { ...s.reviewRewards, [row.item]: true }; s.coins += 2; s.grow += 2
    const d = dayStat(s, row.day); d.earn += 2; d.earnBy ||= {}; d.earnBy['复盘识别'] = (d.earnBy['复盘识别'] || 0) + 2
    return 2
  }
  function diagnosticTarget(it, steps) {
    if (!['word', 'plan', 'multistep'].includes(it.format)) return null
    const flow = flowOf(it), j = judge(it, steps), wrong = j.items.filter(x => x.good === 'n' && flow[x.i] !== 'circle'), first = wrong[0]
    if (!first || j.ok || !flow.some(type => ['goal', 'build'].includes(type))) return null
    const labels = { goal: '理解题意与先求什么', build: '列式', chain: '计算与填写得数', say: '计算与填写得数' }
    const expected = first.cat === '格式规范' && flow[first.i] === 'say' ? '单位' : labels[flow[first.i]]
    if (!expected) return null
    const choices = [...new Set(flow.flatMap(type => labels[type] ? [labels[type], ...(type === 'say' ? ['单位'] : [])] : []))]
    if (choices.length < 2) return null
    choices.sort((a, b) => hash(it.id + a) - hash(it.id + b))
    const calculations = []
    const bi = flow.indexOf('build'), built = steps[bi], ci = flow.indexOf('chain')
    let tokens = built?.expr || (built?.i != null ? toTokens(it.choices?.[built.i]?.t || '') : [])
    tokens = stripParens([...tokens])
    for (const line of steps[ci]?.lines || []) {
      const k = Number(line.k)
      if (!canTap(tokens, k)) return null
      calculations.push(`${showExpr(tokens.slice(k - 1, k + 2))} = ${line.v}`); tokens = reduceAt(tokens, k, Number(line.v))
    }
    const original = j.given + (calculations.length ? `；计算过程：${calculations.join('；')}` : '')
    return { kind: 'diagnose', expected, original, corrected: `最先需要检查的是「${expected}」。${first.msg}`,
      input: { kind: 'choice', choices }, multiple: wrong.length > 1 }
  }
  // 短复盘只从原提交与实际判分定位，不用题目的 err 标签猜错因。
  const reviewNum = x => x === '' || x == null ? null : Number.isInteger(Number(x)) ? Number(x) : null
  const fullyRight = (it, steps) => { const j = judge(it, steps), flow = flowOf(it); return j.ok && j.items.every(x => flow[x.i] === 'circle' || x.good === 'y') }
  const reviewExpression = t => Array.isArray(t) && t.length === 3 && Number.isInteger(t[0]) && Number.isInteger(t[2]) && ['+', '−', '×', '÷'].includes(t[1]) &&
    (t[1] !== '×' || Math.min(t[0], t[2]) <= 9 && Math.max(t[0], t[2]) <= 999) && (t[1] !== '÷' || t[2] > 0 && t[2] <= 9) && Number.isInteger(calcOp(...t))
  function reviewTarget(it, steps) {
    const flow = flowOf(it), copy = () => structuredClone(steps), value = a => reviewNum(a?.v)
    // 只替换一处单位后整份答卷就全对，才称“数值和方法已经对了”。
    for (let i = 0; i < flow.length; i++) {
      if (!['say', 'tapnum'].includes(flow[i])) continue
      const a = steps[i] || {}, targets = [], p = it.format === 'multistep' ? it.parts[it.stepOf[i]] : it.format === 'stat' ? it.asks[it.parts[i] - 1] : null
      if (it.answers) it.answers.forEach((x, j) => targets.push({ n: reviewNum(a.vs?.[j]), want: x.a, unit: x.unit, got: a.units?.[j], j }))
      else {
        targets.push({ n: value(a), want: p?.v ?? p?.ans ?? it.answer, unit: p?.unit ?? it.unit, got: a.unit })
      }
      for (const x of targets) {
        if (!x.unit || x.n !== x.want || x.got === x.unit) continue
        const fixed = copy(); fixed[i] ||= {}
        if (x.j != null) { fixed[i].units = [...(a.units || [])]; fixed[i].units[x.j] = x.unit } else fixed[i].unit = x.unit
        if (fullyRight(it, fixed)) {
          const units = [...new Set([...(p?.units || it.units || []), x.unit])].slice(0, 6)
          const question = p ? `${it.format === 'multistep' ? `第${it.stepOf[i] + 1}步` : '这一小问'}：${p.ask || p.t || p.pre}` : undefined
          return { kind: 'unit', expected: x.unit, original: `${x.n} ${x.got || '（未写单位）'}`, corrected: `${x.n} ${x.unit}`, question,
            input: { kind: 'unit', prefix: String(x.n), suffix: '', units: units.length >= 2 && units.includes(x.unit) ? units : [] } }
        }
      }
    }
    // 统计题四类/各栏本身全对，只有合计错；其他小问也必须已对。
    if (it.format === 'stat') {
      const cells = steps[0]?.cells || [], n = it.vals.length, got = reviewNum(cells[n]), want = it.vals.reduce((a, b) => a + b, 0)
      if (got == null || got === want || !it.vals.every((v, j) => reviewNum(cells[j]) === v)) return null
      const fixed = copy(); fixed[0].cells = [...cells]; fixed[0].cells[n] = want
      return fullyRight(it, fixed) ? { kind: 'total', expected: want, original: `合计 ${got}`, corrected: `合计 ${want}${it.unit || ''}`, table: { cats: [...it.cats], vals: [...it.vals] }, input: { kind: 'number', prefix: '合计', suffix: it.unit || '' } } : null
    }
    if (!['oral', 'estimate', 'steps', 'word', 'plan'].includes(it.format) || it.answers || it.rem != null || it.remDiv) return null
    // goal/build 必须真对，不能把方法错或“数字碰巧相同”变成重填最终数值。
    const graded = judge(it, steps)
    if (flow.some((type, i) => ['goal', 'build'].includes(type) && !graded.items.some(x => x.i === i && x.good === 'y'))) return null
    const build = flow.indexOf('build'), a = steps[build] || {}, base = build < 0 ? toTokens(it.text) : a.i != null ? toTokens(it.choices[a.i]?.t || '') : a.expr
    if (!validExpr(base)) return null
    const ci = flow.indexOf('chain'), fixed = copy(), si = flow.indexOf('say')
    let target
    if (ci >= 0) {
      let own = stripParens([...base]), truth = [...own], wrong = 0
      const lines = steps[ci]?.lines
      if (!Array.isArray(lines) || !lines.length) return null
      for (const [j, line] of lines.entries()) {
        const k = Number(line.k), got = reviewNum(line.v)
        if (!canTap(own, k) || k !== nextOp(own) || got == null) return null
        const t = own.slice(k - 1, k + 2), want = calcOp(...t)
        if (got !== want) { if (++wrong > 1 || !reviewExpression(t)) return null; target = { t, got, want } }
        own = reduceAt(own, k, got)
        if (!canTap(truth, k) || k !== nextOp(truth)) return null
        const correct = calcOp(truth[k - 1], truth[k], truth[k + 1])
        fixed[ci].lines[j].v = correct; truth = reduceAt(truth, k, correct)
      }
      if (!target || own.length !== 1 || truth.length !== 1) return null
      if (si >= 0) { if (value(steps[si]) !== own[0] || steps[si]?.unit !== it.unit) return null; fixed[si].v = truth[0] }
    } else {
      const i = flow.indexOf('fill') >= 0 ? flow.indexOf('fill') : si, got = value(steps[i])
      if (i < 0 || got == null || !reviewExpression(base)) return null
      const want = calcOp(...base)
      if (got === want) return null
      fixed[i] = { ...fixed[i], v: want }; target = { t: [...base], got, want }
    }
    if (!fullyRight(it, fixed)) return null
    const expression = showExpr(target.t)
    return { kind: 'calc', expected: target.want, original: `${expression} = ${target.got}`, corrected: `${expression} = ${target.want}`, expression, input: { kind: 'number', prefix: '', suffix: '' } }
  }
  function arithmeticPattern(a, op, b) {
    if (op === '÷') return `${String(a).length}:${String(a / b).replace(/[1-9]/g, 'n')}`
    if (op === '×' && a < b) [a, b] = [b, a]
    const n = Math.max(String(a).length, op === '×' ? 0 : String(b).length), out = []
    let carry = 0
    for (let k = 0; k < n; k++) {
      const x = Math.floor(a / 10 ** k) % 10, y = Math.floor(b / 10 ** k) % 10
      carry = op === '+' ? +(x + y + carry >= 10) : op === '−' ? +(x - carry < y) : Math.floor((x * b + carry) / 10)
      out.push(op === '×' ? +!!carry : carry)
    }
    return out.join('') + (op === '×' ? `:${String(a).replace(/[1-9]/g, 'n')}:${String(b).replace(/[1-9]/g, 'n')}` : '')
  }
  function reviewDemo(target) {
    if (target.kind === 'unit') {
      const unit = target.expected === '支' ? '本' : '支', thing = unit === '本' ? '书' : '彩笔'
      return { title: '换一道小题看一看', text: `每包有3${unit}${thing}，买2包，共有6${unit}。问题问的是“多少${unit}”，得数后面也写“${unit}”。再回原题，找它自己问的单位。` }
    }
    if (target.kind === 'total') {
      const ns = target.expected === 14 ? [3, 6, 2, 5] : [2, 5, 3, 4]
      return { title: '先用另一张表试一试', text: `另一张表四栏是${ns.join('、')}，按顺序各加一次：${ns.join(' + ')} = ${ns.reduce((a, b) => a + b, 0)}。再回原表，把它自己的各栏合起来。` }
    }
    const [a, op, b] = toTokens(target.expression), pattern = arithmeticPattern(a, op, b), digits = Math.max(String(a).length, String(b).length), start = digits > 1 ? 10 ** (digits - 1) : 1
    for (let x = start; x < Math.min(start * 10, 10000); x += Math.max(1, Math.floor(start / 9))) for (let y = op === '×' || op === '÷' ? 2 : start; y < (op === '×' || op === '÷' ? 10 : Math.min(start * 10, 10000)); y += op === '×' || op === '÷' ? 1 : Math.max(1, Math.floor(start / 7))) {
      const v = calcOp(x, op, y)
      if (!Number.isInteger(v) || v < 0 || v >= 10000 || [x, y, v].some(n => [a, b, target.expected].includes(n)) || arithmeticPattern(x, op, y) !== pattern) continue
      const rule = { '+': '从个位加起，进到下一位的数也要算进去。', '−': '从个位减起，不够减时退一位；被借走的那一位也要少1。', '×': '从个位乘起，每一位都要处理进位。', '÷': '用商乘除数检查，应该回到被除数。' }[op]
      return { title: '先看另一道同类计算', text: `${x} ${op} ${y} = ${v}。${rule}再回本题，自己重算这一行。` }
    }
    return null
  }
  function reviewPublic(r) {
    const out = Object.fromEntries(['id', 'kind', 'title', 'note', 'keep', 'prompt', 'question', 'original', 'expression', 'table', 'input', 'status', 'attempts', 'hintUsed', 'demoUsed', 'solutionSeen', 'outcome', 'message', 'reward'].filter(k => r[k] !== undefined).map(k => [k, r[k]]))
    out.canDemo = r.attempts >= 2 && !!r.demoContent
    if (r.hintUsed) out.hint = r.hintText
    if (r.demoUsed && r.demoContent) out.demo = r.demoContent
    if (r.solutionSeen) out.solution = r.solutionLines
    if (r.status === 'done') out.corrected = r.corrected
    return out
  }
  function recordReview(ctx, it, rec) {
    const r = rec.review
    rec.fin.review = reviewPublic(r)
    const row = { id: r.id, week: r.week, day: r.day, item: it.id, kind: r.kind, original: r.original, status: r.status, outcome: r.outcome, attempts: r.attempts, hint: r.hintUsed, demo: r.demoUsed, solution: r.solutionSeen, completedAt: r.completedAt, completedExposure: r.completedExposure, ...(r.kind === 'diagnose' ? { reward: r.reward || 0 } : {}), created: r.created, updated: new Date(ctx.now).toISOString(), events: r.events, _snapshot: structuredClone(r) }
    const i = ctx.reviews.findIndex(x => x.id === r.id)
    if (i < 0) ctx.reviews.push(row); else ctx.reviews[i] = row
    ctx.reviewsDirty = true
  }
  function assignReview(ctx, it, rec, steps) {
    if (rec.fin.ok || rec.review || ctx.reviewDay.ids.length >= 2 || ctx.day.groups.some(g => ['friday', 'sample', 'extra'].includes(g.id) && g.items.includes(it.id))) return
    const target = diagnosticTarget(it, steps) || reviewTarget(it, steps)
    if (!target) return
    const words = {
      diagnose: ['哪一个环节先需要检查？', target.multiple ? '有不止一处需要检查，这次只找最先的一处。' : '回看原来的作答，选一个需要检查的环节。', '原来的作答已保存，先找出问题出现在哪里', '从先求什么、列式、计算到单位，按做题顺序比较原来的作答。'],
      unit: ['给得数补一个合适的单位', '只改单位，算对的数不用重填。', '得数和计算方法已经对了', '回到这一步的问题里找一找：“多少”后面跟着什么？'],
      calc: ['重新算这一行', '只重算这一处，不用把整题重新做一遍。', '这一行要用的数和运算顺序已经找对了', '从这一行的第一个数开始，按运算顺序检查计算，别漏进位或退位。'],
      total: ['把各栏数量再合一遍', '每一栏都算一次，只改合计。', '各栏数量都填对了', '按顺序点过各栏，每一栏加一次，检查有没有漏掉或重复。'],
    }[target.kind]
    rec.review = { ...target, id: `${ctx.pack.week}:${ctx.date}:${it.id}`, week: ctx.pack.week, day: ctx.date, item: it.id, title: words[0], note: words[1], keep: words[2], prompt: words[0], hintText: words[3],
      question: target.question || it.text || it.segs?.map(s => s.t).join('') || it.title || '', source: { signature: JSON.stringify(it), submitted: structuredClone(steps) },
      status: 'pending', attempts: 0, hintUsed: false, demoUsed: false, solutionSeen: false, outcome: null, message: '', seen: {}, events: [], created: new Date(ctx.now).toISOString(), demoContent: target.kind === 'diagnose' ? null : reviewDemo(target), solutionLines: [...(rec.fin.lines || []), ...(rec.fin.explain ? [rec.fin.explain] : [])] }
    ctx.reviewDay.ids.push(rec.review.id); recordReview(ctx, it, rec)
  }
  function review(ctx, body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: '复盘操作的格式不对。', code: 'INVALID_REVIEW_ACTION' }, 400)
    const it = ctx.pack?.items.find(it => it.id === body.item), rec = ctx.day?.items[body.item], r = rec?.review
    if (!it || !r || !rec.fin) return json({ error: '这道题没有待收尾的短复盘。', code: 'REVIEW_NOT_FOUND' }, 404)
    if (body.review_id !== r.id) return json({ error: '复盘已经更新，请刷新任务状态。', code: 'REVIEW_CHANGED' }, 409)
    if (r.status !== 'pending' && body.action !== 'solution') return { fin: rec.fin }
    const action = body.action
    if (!['check', 'hint', 'demo', 'solution', 'skip'].includes(action)) return json({ error: '不认识这个复盘操作。', code: 'INVALID_REVIEW_ACTION' }, 400)
    const requestId = String(body.request_id || '')
    if (action === 'check' && (!/^[\w-]{1,100}$/.test(requestId) || body.value == null || String(body.value).length > 40 || String(body.value).trim() === '')) return json({ error: '先填这一处，再试试看。', code: 'INVALID_REVIEW_VALUE' }, 400)
    if (action === 'check' && Object.hasOwn(r.seen, requestId)) return { fin: rec.fin }
    if (action === 'hint' && r.hintUsed || action === 'demo' && r.demoUsed || action === 'solution' && r.solutionSeen) return { fin: rec.fin }
    if (action === 'demo' && (!r.demoContent || r.attempts < 2)) return json({ error: '先自己试试看；也可以随时看完整做法或先继续。', code: 'REVIEW_DEMO_NOT_READY' }, 409)
    const event = { action, at: new Date(ctx.now).toISOString() }
    if (action === 'hint') r.hintUsed = true
    if (action === 'demo') r.demoUsed = true
    if (action === 'solution') r.solutionSeen = true
    if (action === 'skip') { r.status = 'skipped'; r.outcome = 'skipped' }
    if (action === 'check') {
      const value = String(body.value).trim(), ok = ['unit', 'diagnose'].includes(r.kind) ? value === r.expected : /^\d+$/.test(value) && Number(value) === r.expected
      r.seen = { ...r.seen, [requestId]: true }; r.attempts++; Object.assign(event, { request_id: requestId, value: value.slice(0, 40), correct: ok })
      if (ok) { r.status = 'done'; r.outcome = r.demoUsed || r.solutionSeen ? 'demonstrated' : r.hintUsed ? 'hinted' : 'independent'; r.message = r.kind === 'diagnose' ? '找到了！接着看看这一处为什么需要改。' : '这一处补好了！'; if (r.kind === 'diagnose') { r.reward = Object.hasOwn(ctx.state.reviewRewards || {}, it.id) ? 0 : 2; ctx.c0 += creditReview(ctx.state, r) } }
      else { r.hintUsed = true; r.message = r.attempts >= 2 ? `还没对上，可以看${r.demoContent ? '一个示范' : '完整做法'}，也可以先做下一题。` : '再检查这一处，已经做对的部分不用重填。' }
    }
    if (r.status !== 'pending' && !r.completedAt) { r.completedAt = event.at; r.completedExposure = { hint: r.hintUsed, demo: r.demoUsed, solution: r.solutionSeen } }
    r.events.push(event); recordReview(ctx, it, rec)
    return { fin: rec.fin }
  }
  // 2026-12-10 做对也说清楚好在哪：这道题是冲着哪一步出的（模板的错因落在流程里的哪一步），做对后小狗点出来。
  const STEP_LABEL = { circle: '圈关键词', goal: '先求什么', build: '列式', chain: '计算', say: '单位和答句' }
  const ERR_STEPS = { 审题: ['goal', 'circle'], 策略缺失: ['goal', 'build'], 概念不清: ['build', 'goal'], 计算失误: ['chain'], 格式规范: ['say'] }
  function keyStep(it) {
    if (!['word', 'plan', 'multistep'].includes(it.format)) return null
    const flow = flowOf(it), type = (ERR_STEPS[it.err] || []).find(t => flow.includes(t))
    if (!type) return null
    const opts = [...new Set(flow.map(t => STEP_LABEL[t]).filter(Boolean))]
    return opts.length >= 2 ? { key: STEP_LABEL[type], opts } : null
  }
  const KEY_SAY = { 圈关键词: '读题时先找到了问的是什么', 先求什么: '先求什么找对了', 列式: '数量关系想清楚了，算式列对了', 计算: '每一步都算对了', 单位和答句: '单位和答句写对了' }
  function finish(ctx, it, rec, J) {
    const s = ctx.state, ok = J.ok, firstOk = ok && !rec.caught
    const boss = !!ctx.state.chal && !!ctx.day.groups.find(g => g.id === 'friday')?.items.includes(it.id)
    const circle = rec.circle && it.segs ? judgeCircle(it, { sel: rec.circle }) : null
    const extraKeywords = circle?.extraKeywords || 0, processDenied = extraKeywords >= 3
    const pb = rec.l2 || processDenied ? 0 : { word: J.kw, steps: J.chainOk ? 2 : 0, estimate: J.rangeOk ? 2 : 0, multi: J.blankMiss ? 0 : 2, plan: J.goalOk ? 2 : 0, column: J.chainOk ? 2 : 0, multistep: (it.goals ? J.goalOk : J.habits.includes('格式规范')) ? 2 : 0 }[it.format] || 0
    const extra = ctx.day.groups.find(g => g.id === 'extra')?.items.includes(it.id)
    // 部分得分：一个细节错了不至于前功尽弃。统计表按小问；其他题按做对的步骤 / 空格占比给金币（圈关键词不算，它只管过程奖）。
    // 没全对的题仍然算错：不算第一次就对、过两天换个样子再来，也没有过程奖
    // 方法错了（应用题列式、先求什么选错）不给：部分得分只给方法对了、细节出错（算错一个数、忘写单位、一个空、一位数）
    const graded = (J.items || []).filter(x => x.good !== 'h' && flowOf(it)[x.i] !== 'circle')
    const wrongWay = ['word', 'plan'].includes(it.format) && graded.some(x => x.good === 'n' && ['build', 'goal'].includes(flowOf(it)[x.i]))
    const share = !graded.length || wrongWay ? 0 : graded.filter(x => x.good === 'y').length / graded.length
    const frac = ok ? 1 : J.partsOk ? J.partsOk.filter(Boolean).length / J.partsOk.length : J.part ?? share      // 竖式按写对的位数
    let { c, core } = coinsFor(it.price, frac, ok ? pb : 0), bonus = false
    if (extra) c = Math.ceil(c / 2)                      // 加练的题金币减半
    if (boss && c) { c = Math.max(1, Math.round(c * BOSS_RATE)); core = Math.min(core, c) }   // 闯关题都是最难最长的，按原价的 7 成给
    if (firstOk) { s.combo++; s.best = Math.max(s.best, s.combo); if (s.combo % 5 === 0) { c += 5; bonus = true } } else if (!rec.caught) s.combo = 0   // 被守护接住的，连击不断
    const keywordPenalty = circle?.penalty || 0
    const penaltyApplied = Math.min(c, keywordPenalty)
    c -= penaltyApplied; core = Math.min(core, c)
    // 技能点：做出习惯就攒，攒满 SKILL_EVERY 次得 1 点，每个本领每天最多 1 点
    const points = []
    for (const k of J.habits) if (SKILL_EVERY[k]) {
      s.prog[k] = Math.min(SKILL_EVERY[k], (s.prog[k] || 0) + 1)
      if (s.prog[k] >= SKILL_EVERY[k] && s.ptDay?.[k] !== ctx.date) { s.prog[k] = 0; s.pts[k]++; (s.ptDay ||= {})[k] = ctx.date; points.push(SKILLS.find(x => x.k === k).n) }
    }
    if (!s.hatched) { s.hatched = true; s.needs = { full: 70, mood: 70, clean: 70, at: ctx.now }; s.st = 1; s.gift = { date: ctx.date, what: null }; mark(s, ctx.date, `从小窝里醒来了，${s.kid || '小主人'}给我起名叫${s.name || '小狗'}`) }
    s.coins += c; s.grow += c                            // grow 只是「一共赚过多少金币」，和长大无关
    { const D = dayStat(s, ctx.date); D.q++; if (firstOk) D.ok++; if (!ok) { D.wrong++; if (frac >= 0.6) D.near = (D.near || 0) + 1 } }
    s.qn++; const ym = ctx.date.slice(0, 7), M = s.months[ym] ||= [0, 0]; M[0]++; if (firstOk) M[1]++
    if (ok && ['word', 'plan'].includes(it.format)) s.lastSay = `${it.ask} ${it.answer}${it.unit || ''}${it.tail || ''}`
    if (s.slow > 0 && s.slowFrom !== it.id) s.slow--
    // 难度阶梯和列式档位：只看第一次交卷。最近 10 题 ≥85% 且跨两天升一档；最近 8 题 <60% 或连错 3 题降一档
    const step = (L, max) => {
      const rate = a => a.reduce((n, x) => n + x[0], 0) / a.length
      L.hist.push([firstOk ? 1 : 0, ctx.date]); if (L.hist.length > 10) L.hist.shift()
      const h = L.hist
      if (L.lv < max && h.length >= 10 && rate(h) >= 0.85 && new Set(h.map(x => x[1])).size >= 2) Object.assign(L, { lv: L.lv + 1, hist: [], moved: { dir: 'up', at: ctx.date } })
      else if (L.lv > 0 && ((h.length >= 8 && rate(h.slice(-8)) < 0.6) || (h.length >= 3 && h.slice(-3).every(x => !x[0])))) Object.assign(L, { lv: L.lv - 1, hist: [], moved: { dir: 'down', at: ctx.date } })
    }
    const habit = checkHabit(it)
    if (habit) { const h = (s.checkHabits ||= {})[habit.kind] ||= { streak: habitStreak(ctx, habit.kind) }; h.streak = firstOk && !rec.help?.length ? Math.min(3, h.streak + 1) : 0 }
    const key = `${it.kp}|${it.err}`
    step(s.ladder[key] ||= { lv: 1, hist: [] }, 2)
    if (flowOf(it).includes('build')) step((s.tiers ||= {})[key] ||= { lv: 0, hist: [] }, 2)   // 新的「知识点 × 错因」从第 0 档（选算式）开始
    // 3 级守护没用上：这周的次数退回
    let refund = ''
    if (rec.guard) { const U = s.uses?.[rec.guard]; if (U && U.w3 > 0) U.w3--; refund = SKILLS.find(x => x.k === rec.guard).n; rec.guard = null }
    rec.fin = { c, core, keywordPenalty, penaltyApplied, extraKeywords, processDenied, ok, part: ok ? 1 : Math.round(frac * 100) / 100, partsOk: J.partsOk || null, pb, bonus, points, point: points[0] || '', extra: !!extra, grew: 0, items: J.items, habits: J.habits, caught: rec.caught || null, help: rec.help || [], refund, l2: !!rec.l2, ...solution(it), walk: ok ? null : walk(it) }
    // 做对的应用题：每天抽 2 道先问「你觉得这类题最容易错在哪一步」，答完再揭晓；其余直接说出关键一步
    // 关底题（题库里 boss 组）也不问：开发记录第 25 节约定「关底、样板、加练不问」，W50 发现关底题还在问
    const bossIds = new Set((ctx.pack?.groups || []).filter(g => g.boss).map(g => g.id))
    const ks = ok && !boss && !ctx.day.groups.some(g => (['sample', 'extra'].includes(g.id) || bossIds.has(g.id)) && g.items.includes(it.id)) ? keyStep(it) : null
    if (ks) {
      ctx.day.asks ||= []
      if (ctx.day.asks.length < 2 && !ctx.day.asks.includes(it.id)) { ctx.day.asks.push(it.id); rec.askKey = ks.key; rec.fin.ask = { q: '你觉得这类题最容易在哪一步出错？', opts: [...ks.opts].sort((a, b) => hash(it.id + a) - hash(it.id + b)) } }
      else rec.fin.key = `这题的关键是「${ks.key}」：${KEY_SAY[ks.key]}。`
    }
    if (ctx.day.redo?.includes(it.id)) rec.fin.redo = ok ? 'ok' : 'again'
    ctx.log.push(row(ctx, it, { try: rec.caught ? 2 : 1, correct: ok, given: J.given, ...(J.idxFix ? { idx_fix: J.idxFix } : {}), coins: c, keyword_penalty: keywordPenalty, penalty_applied: penaltyApplied, extra_keywords: extraKeywords, process_denied: processDenied, trap_error_type: ok ? null : J.items.find(x => x.good === 'n')?.cat || it.err,
      step_failed: ok ? null : J.unitMiss && J.items.filter(x => x.good === 'n').length === 1 ? '忘写单位' : STEP_NAME[flowOf(it)[J.items.find(x => x.good === 'n')?.i]] || null,
      ms: rec.ms, ...(rec.checkReminder ? { check_reminder: { kind: rec.checkReminder.kind, shownAt: rec.checkReminder.shownAt, ...(rec.checkReminder.point ? { point_ok: rec.checkReminder.point.ok ? 1 : 0 } : {}) } } : {}), ...(rec.rush ? { rush_ms: rec.rush.ms } : {}), help: rec.help?.length ? rec.help : null, steps: flowOf(it).map((_, i) => J.items.filter(x => x.i === i).every(x => x.good === 'y') ? 1 : 0).join('') }))
    const all = ctx.day.groups.filter(g => !['friday', 'sample'].includes(g.id)).flatMap(g => g.items)      // 本周闯关和测试用的题型样板不算今天的任务
    if (all.every(id => ctx.day.items[id]?.fin) && !ctx.day.done) {
      ctx.day.done = true; if (!ctx.day.flash) { s.pts['漏题']++; rec.fin.patrol = true }
      // 陪伴天数：做完当天的任务算陪了 1 天，周末也算，只增不减；毕业典礼以后不再计
      if (s.lastDay !== ctx.date && ctx.date <= SEASON.end) { s.days++; s.lastDay = ctx.date; rec.fin.day = s.days }
      // 出勤：心愿单按这个兑换
      // 按日历上的这一周算（一份题库可能用两周）
      if (s.att.week !== isoWeek(ctx.date)) s.att = { week: isoWeek(ctx.date), days: [] }
      if (!s.att.days.includes(ctx.date)) s.att.days.push(ctx.date)
      const need = Number(ctx.pack.tuning?.wish_days) || 4
      if (ctx.pack.tuning?.wish && s.att.days.length === need) { rec.fin.wish = String(ctx.pack.tuning.wish); mark(s, ctx.date, `这周来满 ${need} 天，可以兑换心愿：${rec.fin.wish}`) }
    }
    // 小狗旅行中：做完一张题卡（今天的任意一个普通题型），它就回家
    if (s.away) {
      const g = ctx.day.groups.find(x => !['friday', 'sample', 'extra'].includes(x.id) && x.items.includes(it.id))
      if (g && g.items.every(id => ctx.day.items[id]?.fin)) rec.fin.home = comeHome(s, ctx.date, ctx.now, giveCard)
    }
    rec.fin.grew = grow(s, ctx.date)
    // 本周闯关：每做完一题记进 state.chal.recs（跨天也算）；全部做完时结算，答对够数就打败怪兽、解锁一页故事（不超过小狗现在的阶段；这一章读完了就改送明信片）
    const C = s.chal, fri = ctx.day.groups.find(g => g.id === 'friday')
    if (C && fri?.items.includes(it.id) && !C.done) {
      C.recs[it.id] = { ok: rec.fin.ok, c: rec.fin.c }
      const result = finishChallenge(ctx)
      if (result) rec.fin.boss = result
    }
    return { ok: true, fin: rec.fin }
  }
  const row = (ctx, it, x) => ({ item: it.id, tpl: it.tpl, kp: it.kp, err: it.err, format: it.format, level: it.level, bucket: it.bucket, day: ctx.date, at: new Date(ctx.now).toISOString(), trap_error_type: null, step_failed: null, ms: null, ...x })
  /**
   * 选择类的步骤（先求什么、选算式、估一估、单选）页面除了发第几个，还发孩子点的那个选项上的字。
   * 页面里的顺序和后端对不上时（旧页面没刷新、存档里的草稿），以孩子点的字为准，不让「点了第二个按第一个判」。返回改了几处。
   */
  function pickByText(it, steps) {
    let n = 0
    flowOf(it).forEach((type, i) => {
      const a = steps[i]
      if (!a || typeof a.t !== 'string' || !a.t || a.i == null) return
      const texts = type === 'goal' ? it.goals?.map(g => g.t) : type === 'build' ? it.choices?.map(c => c.t) : type === 'range' ? it.ranges?.map(r => r.t) : type === 'choose' && it.mode !== 'multi' ? it.opts?.map(o => o.t) : type === 'pickcat' ? it.cats : null
      const j = texts ? texts.indexOf(a.t) : -1
      if (j >= 0 && j !== Number(a.i)) { steps[i] = { ...a, i: j, was: a.i }; n++ }
    })
    return n
  }
  function answer(ctx, body) {
    const it = ctx.pack?.items.find(x => x.id === body.item)
    if (!it || !ctx.day.groups.some(g => g.items.includes(it.id))) return json({ error: '这道题不在今天的任务里', code: 'ITEM_NOT_IN_TASK' }, 400)
    if (!FORMATS.includes(it.format)) return json({ error: '不认识的题型', code: 'UNSUPPORTED_FORMAT' }, 400)
    const rec = ctx.day.items[it.id] ||= {}
    if (rec.fin || (ctx.day.groups.find(g => g.id === 'friday')?.items.includes(it.id) && ctx.state.chal?.recs?.[it.id])) return json({ error: '这道题已经做完了', code: 'ALREADY_DONE' }, 400)
    if (flowOf(it).includes('circle') && !rec.circle) return json({ error: '先圈关键词，看完点评再继续。' }, 409)
    if (rec.circleReadyAt > ctx.now) return json({ error: '再看一会儿漏掉的核心关键词，5 秒后再继续。' }, 409)
    const ms = Math.min(Number(body.ms) || 0, 600000)
    rec.ms = (rec.ms || 0) + ms
    ctx.day.ms = (ctx.day.ms || 0) + Math.min(ms, 300000)      // 今天做题用了多久（一道题最多算 5 分钟）
    dayStat(ctx.state, ctx.date).ms += Math.min(ms, 300000)
    const steps = Array.isArray(body.steps) ? [...body.steps] : [], ci = flowOf(it).indexOf('circle')
    if (rec.circle && ci >= 0) steps[ci] = { sel: rec.circle }      // 圈关键词按点评时定下来的算
    const idxFix = pickByText(it, steps)
    const J = judge(it, steps)
    if (idxFix) J.idxFix = idxFix
    // 3 级守护：错在它管的地方，先拦下来，回去改那一步再交（这次不算首答正确）
    const first = J.items.find(x => x.good === 'n' && !(rec.circle && x.i === ci))     // 圈关键词已经点评过、改不了，守护不拦它
    if (!J.ok && rec.guard && first && first.cat === rec.guard) {
      const k = rec.guard; rec.guard = null
      rec.caught = { k, n: SKILLS.find(x => x.k === k).n, msg: first.msg, step: first.i }
      ctx.log.push(row(ctx, it, { try: 1, correct: false, caught: SKILLS.find(x => x.k === k).n, help: rec.help?.length ? rec.help : null, given: J.given, trap_error_type: first.cat, step_failed: STEP_NAME[flowOf(it)[first.i]], ms }))
      return { ok: false, caught: rec.caught }
    }
    // 急着答错：整道题的用时比最短思考时间还短。只是忘写单位不算
    const strict = Number(ctx.pack.tuning?.slow ?? 1)
    const fast = !J.ok && strict > 0 && !(J.unitMiss && J.items.filter(x => x.good === 'n').length === 1) && rec.ms < MIN_SECONDS[it.format] * 1000 * strict
    if (fast) { ctx.day.flash++; ctx.state.slow = 3; ctx.state.slowFrom = it.id }   // 接下来 3 道题先盖住几秒
    const res = finish(ctx, it, rec, J)
    res.fin.flash = fast
    assignReview(ctx, it, rec, steps)
    return res
  }
  /** 孩子点了本领徽章：扣次数，返回效果。2 级要用到答案的信息在这里算，答案不出后端。 */
  function useSkill(ctx, b) {
    const s = ctx.state, k = b.k, L = Number(b.L), sk = SKILLS.find(x => x.k === k)
    const it = ctx.pack?.items.find(x => x.id === b.item), rec = it && ctx.day?.items[it.id]
    const type = it && flowOf(it)[Number(b.step)]
    if (!sk || ![1, 2, 3].includes(L) || (s.skill[k] || 0) < L) return { msg: '还没学会这一级。' }
    if (!it || !ctx.day.groups.some(g => g.items.includes(it.id)) || rec?.fin) return { msg: '' }
    if (!SKILL_AT[k].includes(type) || (L === 2 && !SKILL_L2[k].includes(type))) return { msg: '这一步用不上。' }
    const U = s.uses[k] ||= {}, wk = isoWeek(ctx.date)
    if (U.day !== ctx.date) Object.assign(U, { day: ctx.date, d1: 0, d2: 0 })
    if (U.week !== wk) Object.assign(U, { week: wk, w3: 0 })
    const used = L === 1 ? U.d1 : L === 2 ? U.d2 : U.w3
    if (used >= SKILL_USES[L]) return { msg: `${L === 3 ? '这周' : '今天'}的次数用完了。` }
    const r = ctx.day.items[it.id] ||= {}, fx = { k, L }
    if (L === 3) { if (r.guard) return { msg: '这题已经有本领守着了。' }; r.guard = k }
    if (L === 2) {
      r.l2 = true
      if (k === '审题') fx.grey = (it.segs || []).flatMap((x, i) => x.n ? [i] : [])     // 用不上的那句（切碎后是几段）都变灰
      if (k === '策略缺失') fx.strike = it.goals ? it.goals.map((g, i) => [g, i]).filter(([g]) => !g.ok).at(-1)?.[1] ?? -1 : -1
      if (k === '计算失误' && type === 'column' && it.op === '÷') fx.digits = String(it.answer).length
      else if (k === '计算失误' && type === 'column') fx.paws = it.cells.filter(c => c.kind === 'carry' && c.v).map(c => c.col)
      else if (k === '计算失误' && type !== 'chain') fx.digits = String(it.answer).length
      if (k === '漏题' && type === 'column' && it.op === '÷') { const h = Math.pow(10, String(it.a).length - 1), ea = Math.round(it.a / h) * h; fx.est = `${it.a} 接近 ${ea}，${ea} ÷ ${it.b} 大约是 ${Math.round(ea / it.b)}。你的商和它接近吗？` }
      else if (k === '漏题' && type === 'column') { const r10 = x => x >= 100 ? Math.round(x / 100) * 100 : Math.round(x / 10) * 10, ea = r10(it.a), eb = it.op === '×' ? it.b : r10(it.b); fx.est = `${it.a} 接近 ${ea}${it.op === '×' ? '' : `，${it.b} 接近 ${eb}`}，${ea} ${it.op} ${eb} = ${calcOp(ea, it.op, eb)}。你的得数和它接近吗？` }
    }
    if (L === 1 && k === it.err && it.hint) fx.hint = it.hint
    if (L === 1) U.d1++; else if (L === 2) U.d2++; else U.w3++
    ;(r.help ||= []).push(`${sk.n} ${L} 级`)
    return { msg: '', fx }
  }
  /** 每个本领今天 / 这周还剩几次 */
  const usesLeft = (s, date) => Object.fromEntries(SKILLS.map(({ k }) => { const U = s.uses?.[k] || {}, d = U.day === date, w = U.week === isoWeek(date); return [k, { 1: SKILL_USES[1] - (d ? U.d1 : 0), 2: SKILL_USES[2] - (d ? U.d2 : 0), 3: SKILL_USES[3] - (w ? U.w3 : 0) }] }))

  // ---------- 照顾、买东西、学本领、散步、陪玩 ----------
  function act(ctx, b) {
    const s = ctx.state, date = ctx.date, st = stageOf(s, date), kid = s.kid || '小主人', low = needsRest(s.needs)
    if (b.kind === 'findPet') {
      if (!s.away) return { msg: '小狗已经在家啦。' }
      // 不花金币：今天没有题（没题库）或今天的题已经做完，直接回家；否则做完一张题卡它自己回来
      const ordinary = ctx.day?.groups.filter(g => !['friday', 'sample', 'extra'].includes(g.id)) || []
      if (ordinary.length && !ctx.day.done) return { msg: '小狗在旅行，做完今天的任意一张题卡，它就带着明信片回家。' }
      const home = comeHome(s, date, ctx.now, giveCard)
      return { msg: home.card ? '小狗旅行回来啦，还带回一张明信片！' : '小狗旅行回来啦！', act: ctx.rest.sleeping ? 'sleep' : 'wag' }
    }
    if (b.kind === 'explain') {
      const rec = ctx.day?.items[b.item], A = rec?.fin?.ask
      if (!A || !rec.askKey) return { msg: '这题不用回答这个。' }
      if (A.done) return { msg: '已经回答过啦。', fin: rec.fin }
      const pick = String(b.v || ''), right = pick === rec.askKey
      if (!A.opts.includes(pick)) return { msg: '从下面几步里选一个。', fin: rec.fin }
      A.done = { pick, right, key: rec.askKey }
      rec.fin.key = `这题的关键是「${rec.askKey}」：${KEY_SAY[rec.askKey]}。`
      if (right) { s.coins += 1; s.grow += 1; ctx.tag = '说清思路'; rec.fin.c += 1 }
      const row = [...ctx.log].reverse().find(r => r.item === b.item && r.day === date)
      if (row) row.explain = right ? 1 : 0
      return { msg: right ? '说对了！这就是这类题最要紧的一步。＋1 金币' : `这类题最容易错在「${rec.askKey}」，你这次做对了，下次也盯住它。`, fin: rec.fin }
    }
    if (s.away) {
      if (b.kind === 'greet') { s.greet = date; return { msg: '小狗出门旅行了，做完一张题卡它就回家。' } }
      if (['quiet', 'food', 'soap', 'toy', 'pat', 'trip', 'hide', 'cup', 'event', 'learn', 'equip', 'ceremony'].includes(b.kind)) return { msg: '小狗出门旅行了，等它回家再一起玩吧。' }
    }
    if (b.kind === 'quiet' || (ctx.rest.sleeping && b.kind === 'pat')) {
      if (!s.hatched) return { msg: '小狗还在小窝里，先和它认识一下吧。' }
      if (!ctx.rest.sleeping) return { msg: '我睡醒啦！现在可以摸摸我，或一起玩。' }
      const k = b.kind === 'pat' ? 'pat' : b.k
      const lines = { blanket: '被角掖好啦，小狗把鼻尖藏进暖暖的毯子里。', pat: '你轻轻摸了摸它，小狗在梦里把爪子靠近了一点。', hum: '你轻轻哼着晚安曲，小狗的呼吸慢慢悠悠。' }
      if (!lines[k]) return { msg: '选一种安静的陪伴吧。' }
      if (s.nightCare?.night !== ctx.rest.night) s.nightCare = { night: ctx.rest.night, done: [] }
      const first = !s.nightCare.done.includes(k)
      if (first) { s.nightCare.done.push(k); add(s, 'mood', 3) }
      const lowLines = { blanket: '小狗睡得有点蜷缩，心里闷闷的。被子盖好后，它慢慢放松了一点。', pat: '小狗在梦里有点不太开心，轻轻哼了一声。摸摸它，呼吸渐渐安稳了。', hum: '小狗今天有点没精神，睡着了也轻轻叹气。晚安曲让它慢慢安心下来。' }
      return { msg: (low ? lowLines[k] : lines[k]) + (low ? ' 醒来再吃一点、洗个澡，一件件来就好。' : ' 你也可以放心去休息啦。') + (first ? ' 心情 ＋3。' : ''), act: 'sleep' }
    }
    if (ctx.rest.sleeping && ['food', 'soap', 'toy', 'trip', 'hide', 'cup', 'event'].includes(b.kind)) return { msg: '小狗睡着啦。可以盖被子、轻轻摸摸或哼晚安曲，其他的等睡醒再玩。', act: 'sleep' }
    if (b.kind === 'equip') {
      const x = GOODS.find(g => g.k === b.k && ['scarf', 'bow', 'hat'].includes(g.k))
      if (!x || !s.own[x.k]) return { msg: '先在小卖部找到喜欢的配饰吧。' }
      const slot = x.k === 'hat' ? 'head' : 'neck'
      s.outfit ||= {}; s.outfit[slot] = b.off ? '' : x.k
      return { msg: b.off ? '收好啦，想戴时再拿出来。' : `换上${x.n}啦，回小屋看看！` }
    }
    // 金币的来源 / 去处（看板和导出按这个分类）
    const good = b.kind === 'buy' && GOODS.find(g => g.k === b.k)
    ctx.tag = good ? { food: '吃的', soap: '洗澡', toy: '玩具', keep: '装扮和摆设' }[good.kind] || '买东西' : { event: '小事件', trip: '散步', jar: '储蓄罐', extra: '做题' }[b.kind] || '其他'
    if (b.kind === 'name') { const n = cleanName(b.name); if (!n) return { msg: '先给它起个名字吧。' }; if (!s.name) mark(s, date, `给小狗起名叫${n}`); s.name = n; return { msg: `我叫${n}！那你叫什么名字？` } }
    if (b.kind === 'kidname') { const n = cleanName(b.name); if (!n) return { msg: `写上你的名字，${s.name || '小狗'}才知道怎么叫你。` }; if (!s.kid) s.greet = date; s.kid = n; return { msg: `${n}，你好！` } }      // 第一次认识就算今天打过招呼了
    if (b.kind === 'skill') return useSkill(ctx, b)
    if (b.kind === 'circle') {
      // 圈完关键词马上点评一次：第一次圈的就定下来（判分用这个），之后回到这一步只能看，不能改了再判
      const it = ctx.pack?.items.find(x => x.id === b.item)
      if (!it?.segs || !ctx.day.groups.some(g => g.items.includes(it.id)) || !flowOf(it).includes('circle')) return { msg: '这道题没有圈关键词。' }
      const r = ctx.day.items[it.id] ||= {}
      if (r.fin) return { msg: '这道题已经做完了。' }
      r.circle ||= [...new Set((Array.isArray(b.sel) ? b.sel : []).map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < it.segs.length))]
      const c = judgeCircle(it, { sel: r.circle })
      if (c.penalty && r.circleReadyAt == null) r.circleReadyAt = ctx.now + 5000
      return { circle: circleFeedback(it, r) }
    }
    if (b.kind === 'greet') { s.greet = date; return { msg: ctx.rest.sleeping ? '小狗已经睡着啦，轻轻陪它一会儿吧。' : low ? `${kid}，见到你真好！先吃一点、洗个澡，咱们一件件来。` : `${kid}，我们今天也一起慢慢来！`, act: ctx.rest.sleeping ? 'sleep' : 'wag' } }
    if (b.kind === 'buy') {
      const x = GOODS.find(g => g.k === b.k); if (!x) return { msg: '没有这个东西。' }
      if (x.kind === 'keep' && s.own[x.k]) return { msg: '已经有了。' }
      const p = x.place && PLACES.find(q => q.k === x.place)
      if (p && !placeOpen(p, st, date)) return { msg: `${p.n}开放以后才能买。` }
      if (x.month && x.month !== +date.slice(5, 7)) return { msg: `这是 ${x.month} 月限定，${x.month} 月才卖。` }
      if (s.coins < x.p) return { msg: `还差 ${x.p - s.coins} 金币，做任务就能赚到。` }
      s.coins -= x.p
      if (x.kind === 'keep') { s.own[x.k] = true; if (['scarf', 'bow', 'hat'].includes(x.k)) { s.outfit ||= {}; s.outfit[x.k === 'hat' ? 'head' : 'neck'] = x.k } mark(s, date, `买了${x.n}`) } else if (x.kind === 'toy') s.toy[x.k] = (s.toy[x.k] || 0) + x.uses; else s.bag[x.k] = (s.bag[x.k] || 0) + 1
      return { msg: x.kind === 'keep' ? `买到「${x.n}」了，${p ? `已经摆在${p.n}。` : '回小屋看看。'}` : `「${x.n}」放进背包了，回小屋就能用。` }
    }
    // 喂食、玩具：孩子自己选用哪一样（b.k）；没选的老页面才按以前的办法挑
    if (b.kind === 'toy') {
      const k = b.k ? (s.toy[b.k] > 0 ? b.k : null) : Object.keys(s.toy).find(k => s.toy[k] > 0); if (!k) return { msg: b.k ? '这个玩具用完了，换一个吧。' : '没有玩具了。小卖部有暖阳拼色球和薄荷飞盘。', act: 'think' }
      const x = GOODS.find(g => g.k === k); s.toy[k]--; add(s, 'mood', x.mood); return { msg: `${low ? '慢慢玩一小会儿，心情亮起来一点啦。' : `玩${x.n}真开心！`}心情 ＋${x.mood}。`, act: 'catch' }
    }
    if (b.kind === 'food' || b.kind === 'soap') {
      const x = b.k ? GOODS.find(g => g.k === b.k && g.kind === b.kind && s.bag[g.k] > 0) : GOODS.filter(g => g.kind === b.kind && s.bag[g.k] > 0).sort((p, q) => q.p - p.p)[0]
      if (!x) return { msg: b.k ? '背包里没有这个了，换一个吧。' : b.kind === 'food' ? '背包里没有吃的了，去小卖部看看？' : '没有香皂了，小卖部有泡泡香皂。', act: 'think' }
      s.bag[x.k]--
      if (b.kind === 'food') { add(s, 'full', x.full); if (x.mood) add(s, 'mood', x.mood); return { msg: `${low ? '先吃一口，肚子暖暖的了。我们慢慢恢复精神！' : `${x.n}好好吃！`}饱食 ＋${x.full}。`, act: 'eat' } }
      add(s, 'clean', x.clean); return { msg: low ? '温温的水、软软的泡泡，洗好舒服多啦。下一件事慢慢来。' : '泡泡澡好舒服，香香的！', act: 'bath' }
    }
    if (b.kind === 'pat') {
      if (s.pats.date !== date) s.pats = { date, n: 0 }
      if (s.pats.n >= PATS_PER_DAY) return { msg: low ? '你的手暖暖的，安静坐一会儿也很好。' : '今天已经摸了好多次啦，陪我玩吧！', act: 'wag' }
      s.pats.n++; add(s, 'mood', 3); return { msg: low ? '摸摸真舒服，谢谢你陪着我。先做一件小事就很好。心情 ＋3。' : '嘿嘿，舒服。心情 ＋3。', act: 'shake' }
    }
    if (b.kind === 'learn') {
      const k = b.k, lv = s.skill[k]; if (lv == null || lv >= 3 || s.pts[k] < SKILL_COST[lv]) return { msg: '技能点还不够。' }
      const sk = SKILLS.find(x => x.k === k)
      s.pts[k] -= SKILL_COST[lv]; s.skill[k]++; mark(s, date, `学会了「${sk.n}」第 ${lv + 1} 级`); return { msg: `我学会「${sk.n}」第 ${lv + 1} 级啦！`, act: 'wag' }
    }
    if (b.kind === 'event') {
      const ev = s.hatched && s.event !== date && eventOf(date, s.skill['概念不清'] >= 2); if (!ev) return { msg: '' }
      s.event = date
      const done = ev.done.replace('{name}', s.name || '小狗')
      if (hash(date + 'ev') % 2) { s.coins += EVENT_COINS; mark(s, date, done); return { msg: `${done} 得到 ${EVENT_COINS} 金币。`, act: 'wag' } }
      mark(s, date, done, { photo: ev.k }); return { msg: `${done} 拍了一张照片，放进日记了。`, act: 'wag' }
    }
    if (b.kind === 'trip') {
      const p = PLACES.find(x => x.k === b.k && x.trip != null)
      if (!p || !placeOpen(p, st, date)) return { msg: '这里还没开放。' }
      if (s.trip?.date === date) return { msg: '今天已经散过步啦，明天再来。' }
      if (s.coins < p.trip) return { msg: `去${p.n}要 ${p.trip} 金币，还差 ${p.trip - s.coins}。` }
      s.coins -= p.trip; s.trip = { date, k: p.k }; add(s, 'mood', TRIP_MOOD); if (!s.visited.includes(p.k)) s.visited.push(p.k)
      const pending = POSTCARD_DAYS.some(d => d > (s.pcLast || '') && d <= date)
      const card = pending ? giveCard(s, date, p.k) : null
      if (card) { s.pcLast = date; return { msg: `散步真开心！我带回来一张明信片。心情 ＋${TRIP_MOOD}。`, act: 'wag', anim: 'walk', card } }
      const i = hash(date + p.k) % p.finds.length, f = p.finds[i], f2 = s.skill['审题'] >= 2 ? p.finds[(i + 1) % p.finds.length] : ''
      mark(s, date, `在${p.n}散步，捡到${f}${f2 ? `，灵鼻子还嗅到了${f2}` : ''}`)
      return { msg: `散步真开心！我捡到了${f}${f2 ? `，还用灵鼻子嗅到了${f2}` : ''}。心情 ＋${TRIP_MOOD}。`, act: 'wag', anim: 'walk' }
    }
    if (b.kind === 'jar') {
      if (s.grad || date >= SEASON.ceremony) return { msg: '储蓄罐已经在毕业典礼上打开了。' }
      const n = Math.min(JAR.step, JAR.goal - s.jar)
      if (n <= 0) return { msg: '储蓄罐存满啦！' }
      if (s.coins < n) return { msg: `存一次要 ${n} 金币，还差 ${n - s.coins}。` }
      s.coins -= n; s.jar += n
      if (s.jar >= JAR.goal) mark(s, date, '毕业旅行基金存满了')
      return { msg: s.jar >= JAR.goal ? '存满啦！毕业典礼那天一起去旅行。' : `存进 ${n}，罐子里有 ${s.jar} 了。` }
    }
    if (b.kind === 'hide') {
      if (!s.hatched) return { msg: '' }
      if (s.hide?.date === date && s.hide.win) return { msg: '今天已经找到骨头啦，明天再藏。' }
      if (s.hide?.date !== date || (b.hard != null && !s.hide.open.length && !!b.hard !== s.hide.hard)) s.hide = makeHide(date, b.hard && s.skill['计算失误'] >= 2)
      return { msg: '' }
    }
    if (b.kind === 'cup') {
      const H = s.hide, i = Number(b.i)
      if (H?.date !== date || H.win || !H.cups[i] || H.open.includes(i)) return { msg: '' }
      H.open.push(i)
      if (H.cups[i].v === H.target) { H.win = true; add(s, 'mood', 20); return { msg: `${kid}找到啦！骨头好香，明天再藏给你找。心情 ＋20。`, act: 'wag' } }
      return { msg: `这只下面是 ${H.cups[i].v}，骨头不在这儿。再看看线索。` }
    }
    if (b.kind === 'ceremony') {
      if (date < SEASON.ceremony) return { msg: `毕业典礼在 ${+SEASON.ceremony.slice(5, 7)} 月 ${+SEASON.ceremony.slice(8)} 日。` }
      if (s.grad) return { msg: '毕业典礼已经办过啦。' }
      s.grad = date
      mark(s, date, `举行了毕业典礼。${s.jar >= JAR.goal ? '毕业旅行基金存满了，一起去海边旅行！' : s.jar ? `毕业旅行基金存了 ${s.jar}，一起去公园野餐了一次。` : ''}`)
      return { msg: `${kid}，谢谢你陪我一整个学期！`, act: 'wag' }
    }
    if (b.kind === 'extra') {
      // 加练：今天的任务做完后可以再要几题，金币减半；有每天的题数和时长上限
      const t = ctx.pack?.tuning || {}, cap = Number(t.extra ?? 10), mins = Number(t.minutes ?? 25), used = Math.round((ctx.day?.ms || 0) / 60000)
      if (!ctx.day?.done) return { msg: '先把今天的任务做完。' }
      let g = ctx.day.groups.find(x => x.id === 'extra')
      if (used >= mins) return { msg: `今天已经练了 ${used} 分钟，够啦，明天见。` }
      if ((g?.items.length || 0) >= cap) return { msg: '今天的加练做满了，明天见。' }
      const today = new Set(ctx.day.groups.flatMap(x => x.items)), seen = new Set(ctx.log.map(r => r.item))
      const bossGroups = new Set(ctx.pack.groups.filter(x => x.boss).map(x => x.id))
      const pool = ctx.pack.items.filter(it => FORMATS.includes(it.format) && !today.has(it.id) && !seen.has(it.id) && !bossGroups.has(it.group))
        .map(it => [hash(ctx.date + 'x' + it.id), it]).sort((p, q) => p[0] - q[0]).map(p => p[1])
      const out = [], per = {}
      for (const it of pool) { if (out.length >= Math.min(EXTRA_STEP, cap - (g?.items.length || 0))) break; if ((per[it.tpl] || 0) >= 1) continue; per[it.tpl] = 1; out.push(it.id) }
      if (!out.length) return { msg: '这周的题都做过啦，明天见。' }
      if (g) g.items.push(...out); else ctx.day.groups.push({ id: 'extra', items: out })
      return { msg: `多了 ${out.length} 道加练题，金币减半。`, extra: out.length }
    }
    return { msg: '' }
  }

  /** 存题库包（家长端 push，或管理员页面上传）。家长用 tune 改了名字：写进第一个孩子账号的存档 */
  async function savePack(pack, S) {
    const bad = checkPack(pack)
    if (bad.length) return json({ error: '题库包格式不对：' + bad.join('；'), problems: bad }, 400)
    const keys = packKeys(pack, { fix: true })      // 导入时统一核对关键词标记：不管题库是谁出的，列式要用的数和问题一定是必圈
    await store.set('pack', pack)
    const weeks = (await store.get('pack-weeks')) || []        // 导入过哪些周：管理员导出答题记录时选
    if (!weeks.includes(pack.week)) await store.set('pack-weeks', [...weeks, pack.week].sort().slice(-12))
    const t = pack.tuning || {}, st = await S.get('state')
    if (st && (cleanName(t.kid_name) || cleanName(t.pet_name))) { if (cleanName(t.kid_name)) st.kid = cleanName(t.kid_name); if (cleanName(t.pet_name)) st.name = cleanName(t.pet_name); await S.set('state', st) }
    return json({ ok: true, week: pack.week, items: pack.items.length, keys: { fixed: keys.fixed, warned: keys.warned }, days: Math.min(...packDays(pack).filter(g => pack.items.some(it => it.group === g.id)).map(g => g.days)) })
  }

  // ---------- 账号管理（管理员） ----------
  async function admin(req, p, body) {
    if (env.DEV || env.CLOCK) offset = (await store.get('dev-clock')) ?? 0      // dev 站拨过日期时，看板的「今天」跟着走
    let list = await users()
    const pub = u => ({ id: u.id, name: u.name, off: !!u.off, created: u.created, seen: u.seen || null, test: isTest(u), clockDate: isTest(u) && u.clock ? u.clockDate : null })
    if (p === '/admin/users' && req.method === 'GET') {
      // 顺便带上每个孩子的小狗名字和陪伴天数，方便认人（不带答题记录）
      const out = []
      for (const u of list) { const st = await scoped(store, u.id).get('state'); out.push({ ...pub(u), pet: st?.name || '', kid: st?.kid || '', days: st?.days || 0, today: st?.daily?.[today(new Date(nowMs() + (isTest(u) ? u.clock || 0 : 0)))] || null }) }
      const pack = await store.get('pack'), days = pack && packDays(pack).filter(g => pack.items.some(it => it.group === g.id))
      return json({ users: out, weeks: (await store.get('pack-weeks')) || (pack ? [pack.week] : []), pack: pack ? { week: pack.week, created: pack.created, items: pack.items.length, days: Math.min(...days.map(g => g.days)), groups: days } : null })
    }
    // 看板：一个账号的小狗现在的样子 + 最近 14 天每天的使用情况
    if (p === '/admin/stats' && req.method === 'GET') {
      const u = list.find(x => x.id === new URL(req.url).searchParams.get('user'))
      if (!u) return json({ error: '没有这个账号' }, 404)
      const raw = await scoped(store, u.id).get('state')
      if (!raw) return json({ user: pub(u), pet: null, days: [] })
      const st = { ...freshState(), ...structuredClone(raw) }, now = nowMs() + (isTest(u) ? u.clock || 0 : 0), date = today(new Date(now))     // 测试账号按它拨到的日期
      decay(st, now)
      const days = [...Array(14).keys()].map(k => addDays(date, -k)).map(d => ({ date: d, near: 0, earnBy: {}, spendBy: {}, ...(st.daily?.[d] || { q: 0, ok: 0, wrong: 0, ms: 0, earn: 0, spend: 0, first: null, last: null }) }))
      const stage = stageOf(st, date)
      return json({ user: pub(u), days, pet: { name: st.name, kid: st.kid, stage, stageName: STAGES[stage]?.n || '', days: st.days, coins: st.coins, grow: st.grow, jar: st.jar || 0,
        needs: { full: Math.round(st.needs.full), mood: Math.round(st.needs.mood), clean: Math.round(st.needs.clean) }, skill: st.skill, cards: st.cards?.length || 0, story: st.story || 0,
        own: Object.keys(st.own || {}).filter(k => st.own[k]), graduated: !!st.graduated, best: st.best || 0, qn: st.qn || 0 } })
    }
    // 导出答题记录（文件，家长端 npm run kid pull 读入）。答题记录按题库包的周存
    if (p === '/admin/log' && req.method === 'GET') {
      const url = new URL(req.url), u = list.find(x => x.id === url.searchParams.get('user')), week = url.searchParams.get('week')
      if (!u || !/^\d{4}-W\d{2}$/.test(week || '')) return json({ error: '选一个账号和一周' }, 400)
      const S = scoped(store, u.id)
      const st = await S.get('state')
      // 使用情况：最近 21 天每天的记录（在线时段、做题用时、题数、第一次就对、差一点、答错、金币赚花按来源分），调金币用
      const usage = Object.entries(st?.daily || {}).sort().slice(-21).map(([date, d]) => ({ date, ...d }))
      return json({ format: LOG_FORMAT, week, user: u.name, made: new Date().toISOString(), log: (await S.get(`log:${week}`)) ?? [], reviews: await readReviews(S, week), ops: await readOps(S, week), usage, state: st })
    }
    // 上传题库包：家长端 npm run kid pack <周> <文件> 生成的文件。命令行推不上去时（比如站点开了 Netlify 登录保护）用
    if (p === '/admin/pack' && req.method === 'POST') return savePack(body.pack, scoped(store, 'main'))
    if (req.method !== 'POST') return json({ error: '不支持' }, 405)
    if (p === '/admin/users') {
      const name = userName(body.name)
      if (!name) return json({ error: '用户名不能是空的（最多 12 个字，不能有空格）' }, 400)
      if (name.toLowerCase() === 'admin' || list.some(u => u.name.toLowerCase() === name.toLowerCase())) return json({ error: `已经有叫「${name}」的账号了` }, 400)
      if (!pinOk(body.pin)) return json({ error: '密码要是 4 位数字' }, 400)
      const salt = crypto.randomUUID(), u = { id: list.some(x => x.id === 'main') ? crypto.randomUUID().slice(0, 8) : 'main', name, salt, hash: await pinHash(salt, body.pin), created: new Date().toISOString() }
      list = [...list, u]; await store.set('users', list)
      return json({ ok: true, user: pub(u) })
    }
    const m = p.match(/^\/admin\/users\/([\w-]+)$/), u = m && list.find(x => x.id === m[1])
    if (!u) return json({ error: '没有这个账号' }, 404)
    if (body.pin != null) { if (!pinOk(body.pin)) return json({ error: '密码要是 4 位数字' }, 400); u.salt = crypto.randomUUID(); u.hash = await pinHash(u.salt, body.pin); await store.set(`fail:${u.name.toLowerCase()}`, { n: 0, until: 0 }) }
    if (body.name != null) { const name = userName(body.name); if (!name || name.toLowerCase() === 'admin' || list.some(x => x !== u && x.name.toLowerCase() === name.toLowerCase())) return json({ error: '这个用户名不能用或已经有人用了' }, 400); u.name = name }
    if (body.off != null) u.off = !!body.off
    if (body.test != null) u.test = !!body.test
    // 测试工具（只给测试账号）：拨日期（下午 4 点，北京时间）、回到今天、改小狗参数、清空存档
    if ((body.clock !== undefined || body.tune || body.wipe || body.today) && !isTest(u)) return json({ error: '只有测试账号能用测试工具' }, 400)
    if (body.clock !== undefined) {
      if (body.clock === null || body.clock === '') { u.clock = 0; u.clockDate = null }
      else if (/^\d{4}-\d{2}-\d{2}$/.test(body.clock)) { u.clock = Date.parse(`${body.clock}T16:00:00+08:00`) - nowMs(); u.clockDate = body.clock }     // 相对「现在」（dev 站拨过总时钟的话已经算进去）
      else return json({ error: '日期写成 2026-11-21' }, 400)
    }
    // 今天的题（测试账号）：done 全部做完（直接记成答对，金币、陪伴天数照常算）、redeal 重新出今天的题、sample 加一组每种题型各一道、chal 重置本周闯关
    if (body.today) {
      const S = scoped(store, u.id), ctx = await context(S, u)
      if (!ctx.pack) return json({ error: '还没有题库' }, 400)
      if (body.today === 'redeal') { await S.set(`day:${ctx.date}`, null); if (ctx.state.chal?.week === isoWeek(ctx.date) && !ctx.state.chal.done) ctx.state.chal = null; ctx.day = null }
      else if (body.today === 'chal') { ctx.state.chal = null; if (ctx.day) ctx.day.groups = ctx.day.groups.filter(g => g.id !== 'friday') }
      else if (body.today === 'sample') {
        const have = new Set(ctx.day.groups.flatMap(g => g.items)), byFmt = {}
        for (const it of ctx.pack.items) if (FORMATS.includes(it.format) && !have.has(it.id) && !byFmt[it.format]) byFmt[it.format] = it.id
        ctx.day.groups = [...ctx.day.groups.filter(g => g.id !== 'sample'), { id: 'sample', items: FORMATS.map(f => byFmt[f]).filter(Boolean) }]
      } else if (body.today === 'done') {
        ctx.tag = '做题'
        for (const g of ctx.day.groups.filter(g => !['friday', 'sample', 'extra'].includes(g.id))) for (const id of g.items) {
          const it = ctx.pack.items.find(x => x.id === id), rec = ctx.day.items[id] ||= {}
          if (!it || rec.fin) continue
          finish(ctx, it, rec, { ok: true, items: [{ i: 0, good: 'y', msg: '测试工具直接记成做完' }], habits: [], kw: 2, chainOk: true, goalOk: true, rangeOk: true })
        }
      } else return json({ error: '不认识的操作' }, 400)
      await save(ctx)
    }
    if (body.tune || body.wipe) {     // tune：测试账号的小狗参数（pet 是改小狗名字，别混）
      const S = scoped(store, u.id), date = today(new Date(nowMs() + (u.clock || 0)))
      if (body.wipe) { await S.set('state', null); await S.set(`day:${date}`, null) }
      else {
        const st = { ...freshState(), ...((await S.get('state')) || {}) }, P = body.tune, n = (v, lo, hi) => v === '' || v == null || !Number.isFinite(Number(v)) ? null : Math.max(lo, Math.min(hi, Math.round(Number(v))))
        if (n(P.coins, 0, 99999) != null) st.coins = n(P.coins, 0, 99999)
        if (n(P.days, 0, 200) != null) { st.days = n(P.days, 0, 200); if (st.days > 0) st.hatched = true; if (!st.st) st.st = 1 }
        for (const k of ['full', 'mood', 'clean']) if (n(P[k], 0, 100) != null) st.needs[k] = n(P[k], 0, 100)
        st.needs.at = nowMs() + (u.clock || 0)
        if (n(P.pts, 0, 99) != null) for (const k of Object.keys(st.pts)) st.pts[k] = n(P.pts, 0, 99)
        if (n(P.jar, 0, 99999) != null) st.jar = n(P.jar, 0, 99999)
        await S.set('state', st)
      }
    }
    // 改孩子的名字、小狗的名字：写进这个账号的存档（还没进过小屋的先建一个空存档，进来时不用再起名）
    if (typeof body.kid === 'string' || typeof body.pet === 'string') {
      const S = scoped(store, u.id), st = (await S.get('state')) || { ...freshState(), needs: { ...freshState().needs, at: Date.now() } }, n = cleanName(body.kid ?? body.pet)
      if (!n) return json({ error: '名字不能是空的（最多 6 个字）' }, 400)
      if (body.kid != null) st.kid = n; else st.name = n
      await S.set('state', st)
    }
    await store.set('users', list)
    return json({ ok: true, user: pub(u) })
  }

  // ---------- 路由 ----------
  return async function handle(req) {
    const url = new URL(req.url), p = url.pathname.replace(/^\/api\/kid/, '')
    if (!env.SYNC_TOKEN) return json({ error: '孩子端还没有设置同步令牌' }, 503)
    // 家长端同步：用同步令牌，不用孩子的密码。题库大家共用；答题记录默认取第一个孩子账号的，?user=用户名 取别的账号
    if (p === '/pack' || p === '/log') {
      if (req.headers.get('x-sync-token') !== env.SYNC_TOKEN) return json({ error: '同步令牌不对' }, 401)
      const list = await users(), who = url.searchParams.get('user'), u = who ? list.find(x => x.name === who) : list.find(x => x.id === 'main') || list[0]
      if (who && !u) return json({ error: `没有叫「${who}」的账号` }, 404)
      const S = scoped(store, u?.id || 'main')
      if (p === '/pack' && req.method === 'PUT') return savePack(await req.json().catch(() => null), S)
      if (p === '/log' && req.method === 'GET') { const st = await S.get('state'), week = url.searchParams.get('week'); return json({ format: LOG_FORMAT, week, user: u?.name || null, log: (await S.get(`log:${week}`)) ?? [], reviews: await readReviews(S, week), ops: await readOps(S, week), usage: Object.entries(st?.daily || {}).sort().slice(-21).map(([date, d]) => ({ date, ...d })), state: st }) }
      return json({ error: '不支持' }, 405)
    }
    // 拨时钟：本地开发随便拨；dev 分支部署（env.CLOCK）要带同步令牌；正式站没有这个接口
    if ((env.DEV || (env.CLOCK && req.headers.get('x-sync-token') === env.SYNC_TOKEN)) && p === '/dev/clock' && req.method === 'POST') {
      const b = await req.json().catch(() => ({})), ms = b.date ? Date.parse(`${b.date}T${b.time || '16:00'}:00+08:00`) - Date.now() : 0
      await store.set('dev-clock', ms); return json({ ok: true, offset: ms })
    }
    if (p === '/logout' && req.method === 'POST') return json({ ok: true }, 200, { 'set-cookie': cookie('kid', '', 0) })
    if (p === '/login' && req.method === 'POST') {
      const body = await req.json().catch(() => ({})), name = userName(body.name), admin = name.toLowerCase() === 'admin'
      const fk = `fail:${name.toLowerCase() || '?'}`, fail = await load(fk, { n: 0, until: 0 })
      if (Date.now() < fail.until) return json({ error: '试了太多次，5 分钟后再来' }, 429)
      const u = admin ? null : (await users()).find(x => x.name.toLowerCase() === name.toLowerCase())
      const good = admin ? env.ADMIN_PIN && String(body.pin) === String(env.ADMIN_PIN) : u && !u.off && pinOk(body.pin) && u.hash === await pinHash(u.salt, body.pin)
      if (!good) {
        const n = fail.n + 1; await store.set(fk, n >= 5 ? { n: 0, until: Date.now() + 300000 } : { n, until: 0 })
        return json({ error: u?.off ? '这个账号停用了，找爸爸妈妈' : admin && !env.ADMIN_PIN ? '还没有设置管理员密码（ADMIN_PIN）' : '用户名或密码不对' }, 401)
      }
      await store.set(fk, { n: 0, until: 0 })
      if (admin) return json({ ok: true, admin: true }, 200, { 'set-cookie': cookie('adm', await sign('admin', await digest(`admin:${env.ADMIN_PIN}`)), 86400 * 7) })
      return json({ ok: true, name: u.name }, 200, { 'set-cookie': cookie('kid', await sign(u.id, u.hash)) })
    }
    const me = await whoami(req)
    if (p.startsWith('/admin')) {
      if (p === '/admin/logout') return json({ ok: true }, 200, { 'set-cookie': cookie('adm', '', 0) })
      if (!me.admin) return json({ error: '请先用管理员账号登录' }, 401)
      return admin(req, p, req.method === 'POST' ? await req.json().catch(() => ({})) : {})
    }
    if (!me.user) return json({ error: me.admin ? '管理员账号不能养小狗，换孩子的账号登录' : '请先登录' }, 401)
    const S = scoped(store, me.user.id)
    if (p === '/oplog' && req.method === 'POST') return saveOps(S, await req.json().catch(() => null))     // 只存日志，不碰存档，不用算 context
    return serialAccount(`${env.SYNC_TOKEN}:${me.user.id}`, async () => {
    const ctx = await context(S, me.user)
    if (p === '/state' && req.method === 'GET') {
      if (me.user.seen !== ctx.date) { const list = await users(), u = list.find(x => x.id === me.user.id); if (u) { u.seen = ctx.date; await store.set('users', list) } }
      await save(ctx); return json({ ...view(ctx), user: me.user.name })
    }
    if (req.method !== 'POST') return json({ error: '不支持' }, 405)
    const body = await req.json().catch(() => ({}))
    if (p === '/check-reminder') {
      const it = ctx.pack?.items.find(x => x.id === body.item)
      if (!it || !ctx.day?.groups.some(g => g.items.includes(it.id))) return json({ error: '这道题不在今天的任务里' }, 400)
      const rec = ctx.day.items[it.id] ||= {}, habit = checkHabit(it)
      // 指一指：孩子在题干里点了一段，回答点得对不对、问句是哪一段；第一次就点对 +1 金币（每题一次）
      if (body.point != null) {
        const R = rec.checkReminder, a = askSeg(it), i = Number(body.point)
        if (rec.fin || !R?.pick || !R.pick.some(x => x.i === i)) return json({ error: '这一题现在不用指一指。' }, 400)
        const ok = i === a
        R.point ||= { first: i, ok }
        R.tries = (R.tries || 0) + 1
        if (ok && R.point.ok && !R.paid) { R.paid = true; ctx.state.coins += 1; ctx.state.grow += 1; ctx.tag = '检查习惯' }
        await save(ctx)
        return json({ point: { ok, ask: ok ? it.segs[a].t : '', paid: ok && !!R.paid && R.tries === 1 }, reminder: R, view: view(ctx) })
      }
      const ms = Number(body.ms)
      if (!rec.fin && !rec.rush && RUSH_FORMATS.includes(it.format) && Number.isFinite(ms) && ms > 0 && ms < rushMs(it) &&
          !ctx.day.groups.some(g => ['sample'].includes(g.id) && g.items.includes(it.id))) {
        rec.rush = { ms: Math.round(ms), shownAt: new Date(ctx.now).toISOString() }
        await save(ctx)
        return json({ reminder: { kind: 'rush', text: '这么快就选好了？再看一眼图和每个选项，确定了再交。' } })
      }
      const quota = (await S.get(`check-day:${ctx.date}`)) || { ids: [] }, id = `${ctx.pack.week}:${it.id}`
      if (!rec.fin && !rec.checkReminder && habit && habitStreak(ctx, habit.kind) < 3 &&
          !ctx.day.groups.some(g => ['friday', 'sample', 'extra'].includes(g.id) && g.items.includes(it.id)) && (quota.ids.includes(id) || quota.ids.length < 2)) {
        rec.checkReminder = { ...habit, shownAt: new Date(ctx.now).toISOString() }
        if (!quota.ids.includes(id)) quota.ids.push(id)
        await S.set(`check-day:${ctx.date}`, quota)
      }
      await save(ctx); return json({ reminder: rec.fin ? null : rec.checkReminder || null })
    }
    if (p === '/answer' || p === '/review') {
      ctx.reviewDay = (await S.get(`review-day:${ctx.date}`)) || { ids: [] }
      ctx.reviewDay.ids = [...new Set([...ctx.reviewDay.ids, ...ctx.reviews.filter(r => r.day === ctx.date).map(r => r.id)])]
    }
    if (p === '/review') {
      const res = review(ctx, body)
      if (res instanceof Response) return res
      await save(ctx); return json({ ...res, view: view(ctx) })
    }
    if (p === '/answer') {
      if (!ctx.pack) return json({ error: '还没有题库' }, 400)
      let res
      ctx.tag = '做题'      // 做题、连对奖励、本周闯关奖励都记在这里
      try { res = answer(ctx, body) } catch (e) { console.error(e); return json({ error: '这道题的作答格式不对，刷新一下再做', code: 'INVALID_ANSWER' }, 400) }
      if (res instanceof Response) return res
      await save(ctx)
      return json({ ...res, view: view(ctx) })
    }
    if (p === '/act') { let res; try { res = act(ctx, body) } catch (e) { console.error(e); return json({ error: '出错了，刷新一下再试' }, 400) } await save(ctx); return json({ ...res, view: view(ctx) }) }
    return json({ error: '找不到' }, 404)
    })
  }
}
