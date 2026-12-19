// 孩子端页面：小屋、学期地图、今日任务、题型、本领、小卖部、纪念册。答案和金币都在后端（kid/server/game.js），这里只负责显示和把操作发过去。
import './style.css'
import { SKILLS, needsRest, petRest, wornAccessory, SKILL_COST, GOODS, STORY_PAGES, STAGES, SCARF_AT, SEASON, PLACES, POSTCARDS, JAR, TRICKS, POSE_MS, placeOpen, addDays, dayDiff,
  SKILL_AT, SKILL_L2, STEP_NAME, circleRole, toTokens, showExpr, validExpr, stripParens, nextOp, canTap, calcOp, reduceAt, isOp, eventOf, gapTicks, GAP_ITEMS } from '../../shared/contract.js'
import { LINES } from './lines.js'
import { STORY } from './story.js'
import { itemArt, itemIcon, itemScene } from './pet-items.js'
import { postcardSource } from './postcards.js'
import { interactionReaction } from './interactions.js'
import { normalizeMotionAction, resolveMotion } from './pet-motion.js'
import * as ops from './oplog.js'

const app = document.getElementById('app')
let V = null, page = 'home', Q = null, say = '', act = '', pose = '', poseTimer = 0, sel = '审题', pin = '', loginErr = '', busy = false, taps = [], cere = null
let learned = null, sheet = null, place = null, card = null, meetBack = false, meetHi = false, grad = 0, toast = '', toastTimer = 0, clockSkew = 0
const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* 隐私模式下不保存 */ } } }
let touchedItem = ''
let brk = 0             // 做完一张普通题卡后的小休息开始时间（20 秒，可以跳过）
const BRK_MS = 20000
let sp = null          // 故事书里正在看的那一页
const POSES = ['eat', 'bath', 'catch', 'shake', 'wag', 'sleep']
const ACT = { blink: 'squish', look: 'look', yawn: 'squish', stretch: 'stretch', hop: 'hop', spin: 'spin', sniff: 'sniff', wave: 'hop', think: 'think', giggle: 'giggle', sleepy: 'squish', walk: 'walk' }
const motionPreference = window.matchMedia?.('(prefers-reduced-motion: reduce)')
let petMotion = null, motionSerial = 0, motionTimer = 0
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const pick = a => a[Math.floor(Math.random() * a.length)]
const md = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`
const cnDate = d => `${+d.slice(5, 7)} 月 ${+d.slice(8, 10)} 日 星期${'日一二三四五六'[new Date(d + 'T00:00:00Z').getUTCDay()]}`

async function api(path, body) {
  const t = Date.now()
  const controller = ['/answer', '/review', '/check-reminder', '/state'].includes(path) ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), 20000) : 0
  try {
    const r = await fetch('/api/kid' + path, { ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}), ...(controller ? { signal: controller.signal } : {}) })
    const d = await r.json().catch(e => { if (e.name === 'AbortError') throw e; throw new Error('答复没有读取完整，填写内容已保留，请再试一次。') })
    ops.api(path, Date.now() - t, r.status, { code: d.code, q: ['/answer', '/review'].includes(path) ? body?.item : undefined })
    if (r.status === 401 && path !== '/login') { storeDraft(); V = null; Q = null; page = 'login'; if (path.startsWith('/admin')) ADM = null }
    if (!r.ok) { const error = new Error(d.error || '出错了，再试一次。'); error.status = r.status; error.code = d.code; throw error }
    const v = d.view || (path === '/state' ? d : null)
    if (v?.now) clockSkew = v.now - Date.now()
    return d
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('等待有点久，填写内容已保留，请再试一次。')
    throw e
  } finally { clearTimeout(timer) }
}
async function run(fn) {
  if (busy) return
  busy = true
  try { await fn() } catch (e) { if (page === 'q' && Q) Q.msg = e.message; else showToast(e.message) }
  busy = false; render()
}
function showToast(t) { toast = t; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast = ''; render() }, 2800) }

// 全部动画缓存独立运行，不占用答题和照顾的请求锁。
let motionCacheBusy = false, motionCacheText = '', motionWorkerPromise
function motionWorker() {
  if (!globalThis.navigator?.serviceWorker) return Promise.reject(new Error('当前浏览器暂不支持缓存，请使用新版浏览器打开。'))
  return (motionWorkerPromise ||= (async () => {
    const sw = navigator.serviceWorker
    await sw.register('/pet-motion-sw.js', { scope: '/', updateViaCache: 'none' })
    await new Promise((resolve, reject) => {
      const check = () => { if (sw.controller?.scriptURL.endsWith('/pet-motion-sw.js')) { clearTimeout(timer); sw.removeEventListener('controllerchange', check); resolve() } }
      const timer = setTimeout(() => { sw.removeEventListener('controllerchange', check); reject(new Error('缓存准备超时，请再试一次。')) }, 15000)
      sw.addEventListener('controllerchange', check); check()
    })
    return sw.controller
  })().catch(error => { motionWorkerPromise = null; throw error })).then(() => navigator.serviceWorker.controller)
}
async function cacheMotion() {
  if (motionCacheBusy) return
  motionCacheBusy = true; motionCacheText = '正在准备缓存…'; render()
  try {
    const worker = await motionWorker()
    await new Promise((resolve, reject) => {
      const channel = new MessageChannel(); let timer
      const finish = error => { clearTimeout(timer); channel.port1.close(); error ? reject(error) : resolve() }
      const watch = () => { clearTimeout(timer); timer = setTimeout(() => finish(new Error('下载等待太久，请重试；已缓存的图片会保留。')), 45000) }
      channel.port1.onmessage = ({ data }) => {
        watch()
        if (data.error) return finish(new Error(data.error))
        motionCacheText = data.complete ? data.failed ? `还有 ${data.failed} 张未缓存，点按钮重试即可。` : '全部动画已缓存，换动作更快啦！' : `正在缓存 ${data.done} / ${data.total} 张图片…`
        if (page === 'shop') render()
        if (data.complete) finish()
      }
      watch(); worker.postMessage({ type: 'cache-motion' }, [channel.port2])
    })
  } catch (error) { motionCacheText = error.message }
  finally { motionCacheBusy = false; if (page === 'shop') render() }
}

// ---------- 小狗 ----------
const S = () => V.state
const stage = () => S().stage
const D = () => V.date
const name = () => esc(S().name || '小狗')
const kid = () => esc(S().kid || '小朋友')
const fillNames = t => esc(t).replace(/\{name\}/g, name()).replace(/\{kid\}/g, kid())
const now = () => new Date(Date.now() + clockSkew)
const hello = () => { const h = (now().getUTCHours() + 8) % 24; return h < 12 ? '早上好' : h < 18 ? '下午好' : '晚上好' }
const rest = () => petRest(now().getTime(), V?.rest?.seed || 'main')
const away = () => !!V?.state?.away
const late = () => !!V?.state?.hatched && !away() && rest().sleeping
const month = () => +D().slice(5, 7)
const winter = () => D() >= `${D().slice(0, 4)}-12-01` || month() <= 2
const ownOn = k => S().own[k]
// 学士帽仍用矢量图；商店配饰使用与柴犬同画风的透明图片。
const CAP = '<svg class="cap" viewBox="0 0 100 60" aria-hidden="true"><polygon points="50,4 98,22 50,40 2,22" fill="#1d2430"/><path d="M24 30 v14 q26 14 52 0 v-14 l-26 10z" fill="#2b3442"/><line x1="86" y1="26" x2="88" y2="50" stroke="#ffd766" stroke-width="3"/><circle cx="88" cy="52" r="4" fill="#ffd766"/></svg>'
const propAttrs = k => `data-a="item" data-v="${k}" aria-label="摸摸${esc(GOODS.find(g => g.k === k)?.n || k)}"`
const propClass = k => `prop-hit${touchedItem === k ? ' touched' : ''}`
const wornAttrs = (k, interactive) => interactive ? ` ${propAttrs(k)} role="button" tabindex="0"` : ''
const motionScope = () => page === 'q' ? `q:${Q?.id}` : page === 'place' ? `place:${place}` : page
const activeMotion = () => petMotion?.scope === motionScope() ? petMotion : null
function stopMotion() {
  clearTimeout(motionTimer); clearTimeout(poseTimer)
  petMotion = null; pose = ''; act = ''
}
function finishMotion(serial) {
  if (!petMotion || petMotion.serial !== serial) return
  const visible = petMotion.scope === motionScope()
  stopMotion()
  if (visible) render()
}
function motionLoaded(img) {
  const playing = activeMotion()
  if (!playing || playing.started || String(playing.serial) !== img.dataset.motionRun) return
  playing.started = Date.now()
  clearTimeout(motionTimer)
  motionTimer = setTimeout(() => finishMotion(playing.serial), playing.durationMs)
}
// 复用实际图片节点，输入、提示和计时器重绘不重启 GIF。
function paint(html) {
  if (!document.createElement || !app.replaceChildren || !app.querySelectorAll) { app.innerHTML = html; return }
  const old = new Map([...app.querySelectorAll('img[data-motion-key]')].map(img => [img.dataset.motionKey, img]))
  const template = document.createElement('template'); template.innerHTML = html
  const shared = new Set([...template.content.querySelectorAll('img[data-motion-key]')]
    .filter(img => old.get(img.dataset.motionKey)?.getAttribute('src') === img.getAttribute('src')).map(img => img.dataset.motionKey))
  const keys = node => node.nodeType === 1 ? [node, ...node.querySelectorAll('img[data-motion-key]')].map(n => n.dataset.motionKey).filter(k => shared.has(k)) : []
  function updateChildren(parent, next) {
    const before = [...parent.childNodes], after = [...next.childNodes]
    after.forEach((node, index) => {
      const previous = before[index]
      if (!previous) { parent.appendChild(node); return }
      const nextKeys = keys(node)
      const keep = previous.nodeType === 1 && node.nodeType === 1 && previous.tagName === node.tagName && keys(previous).some(k => nextKeys.includes(k))
      if (!keep) { previous.replaceWith(node); return }
      // 播放中的图片和整条祖先链都留在原处，避免原生 GIF 因 detach 从首帧重播。
      if (previous.outerHTML === node.outerHTML) return
      for (const attribute of [...previous.attributes]) if (!node.hasAttribute(attribute.name)) previous.removeAttribute(attribute.name)
      for (const attribute of [...node.attributes]) if (previous.getAttribute(attribute.name) !== attribute.value) previous.setAttribute(attribute.name, attribute.value)
      updateChildren(previous, node)
    })
    before.slice(after.length).forEach(node => node.remove())
  }
  if (shared.size) updateChildren(app, template.content)
  else app.replaceChildren(template.content)
  for (const img of app.querySelectorAll('img[data-motion-run]')) if (img.complete && img.naturalWidth) motionLoaded(img)
}
function motionImage(motion, { slot = 'pet', fallback, alt = '', playing = activeMotion() } = {}) {
  const run = playing ? ` data-motion-run="${playing.serial}"` : ''
  const src = motion.src + (playing && !motionPreference?.matches ? `?play=${playing.serial}` : '')
  const key = `${slot}:${stage()}:${motion.action}:${playing?.serial || 'ambient'}:${!!motionPreference?.matches}`
  return `<img src="${src}" alt="${alt}" data-motion-key="${key}" data-motion-action="${motion.action}" data-motion-fallback="${fallback || motion.poster}"${run}>`
}
function motionProp(prop) {
  if (!prop) return ''
  const artwork = prop === 'blocks' ? '<svg viewBox="0 0 90 60" aria-hidden="true"><rect x="4" y="26" width="27" height="27" rx="4" fill="#f2b943"/><rect x="32" y="8" width="27" height="27" rx="4" fill="#61accd"/><rect x="60" y="26" width="27" height="27" rx="4" fill="#e99174"/></svg>'
    : prop === 'bone' ? itemIcon('cookie')
      : prop === 'card' ? '<svg viewBox="0 0 90 60" aria-hidden="true"><rect x="3" y="3" width="84" height="54" rx="5" fill="#fff4d5" stroke="#966a3d" stroke-width="3"/><path d="M12 44l19-23 17 18 10-11 20 17" fill="#8dc58a"/><circle cx="68" cy="17" r="6" fill="#ffd362"/></svg>'
        : GOODS.some(g => g.k === prop) ? itemArt(prop) || itemIcon(prop)
          : `<span class="motion-object-icon" aria-hidden="true">${{ leaf: '🍁', bird: '🌾', snow: '❄', dumpling: '🥟', calendar: '▦', couplet: '春', map: '⌁', jar: '●' }[prop] || ''}</span>`
  return `<span class="motion-object" data-motion-prop="${prop}">${artwork}</span>`
}
function petHtml(o = {}) {
  if (away() && !o.st) return ''
  const st = o.st ?? stage(), p = o.st ? '' : late() && !o.awake ? 'sleep' : pose, a = SCARF_AT[st]
  const playing = o.st ? null : activeMotion()
  const motion = o.st ? null : resolveMotion({ stage: st, action: playing?.action, sleeping: late() && !o.awake, low: needsRest(S().needs), away: away(), reduced: !!motionPreference?.matches })
  const capOn = o.cap ?? S().graduated
  const dressedIdle = motion?.action === 'idle' && !playing && (capOn || wornAccessory(S(), 'neck') || wornAccessory(S(), 'head') || SKILLS.some(x => S().skill[x.k] >= 3))
  if (motion && !dressedIdle) return `<div class="pet motion-pet"><div><span class="wear">${motionImage(motion, { slot: o.slot || 'pet', fallback: late() && !o.awake ? `/pet/s${st}-act-sleep.webp` : `/pet/s${st}.webp`, alt: '小柴犬', playing })}${motionProp(playing?.prop)}</span></div></div>`
  const src = st && p ? `/pet/s${st}-act-${p}.webp` : `/pet/s${st}.webp`
  const still = st && !p
  const neck = still && a ? `left:${a.x - a.w * 0.5}%;top:${a.y - 2}%;width:${a.w}%` : ''
  const scarf = neck && wornAccessory(S(), 'neck') === 'scarf' && !capOn ? `<span class="accessory ${o.interactive ? propClass('scarf') : ''}"${wornAttrs('scarf', o.interactive)} style="${neck}">${itemArt('scarf')}</span>` : ''
  const bow = neck && wornAccessory(S(), 'neck') === 'bow' ? `<span class="bow ${o.interactive ? propClass('bow') : ''}"${wornAttrs('bow', o.interactive)} style="left:${a.x - 13}%;top:${a.y - 8}%;width:26%">${itemArt('bow')}</span>` : ''
  const hat = still && (capOn ? CAP : wornAccessory(S(), 'head') === 'hat' ? itemArt('hat') : '')
  const full = SKILLS.filter(x => S().skill[x.k] >= 3)
  const badges = neck && full.length ? `<span class="medals" style="left:${a.x - 2 - full.length * 3}%;top:${a.y + 6}%">${full.map(x => `<img src="/pet/badge-${x.badge}.webp" alt="">`).join('')}</span>` : ''
  const cls = o.st || p === 'sleep' ? '' : act ? 'a-' + (ACT[act] || act) : p && p !== 'sleep' ? 'p-' + p : ''
  const bubbles = p === 'bath' ? `<div class="bubbles">${[12, 30, 48, 66, 82].map((x, k) => `<i style="left:${x}%;animation-delay:-${k * 0.45}s"></i>`).join('')}</div>` : ''
  return `<div class="pet"><div class="${cls}"><span class="wear ${p ? '' : 'breathe'}"><img src="${src}" alt="${st ? '小柴犬' : '小窝'}">${scarf}${bow}${hat ? `<span class="hat ${o.interactive && !capOn ? propClass('hat') : ''}"${wornAttrs('hat', o.interactive && !capOn)}${capOn ? '' : ` style="top:${[0, -17, -9, -12, -12][st]}%"`}>${hat}</span>` : ''}${badges}</span></div>${bubbles}</div>`
}
const face = k => stage() ? `/pet/s${stage()}-face-${k}.webp` : '/pet/s0.webp'
function faceHtml(kind, slot = 'face') {
  if (away()) return ''
  const playing = activeMotion()
  const body = slot === 'dock' && playing && !['idle', 'think', 'proud', 'shy-encourage'].includes(playing.action)
  const action = playing?.action || (kind === 'happy' ? undefined : kind)
  const motion = resolveMotion({ stage: stage(), action, sleeping: late(), low: needsRest(S().needs), away: away(), reduced: !!motionPreference?.matches, portrait: !body })
  if (!motion) return `<img src="${late() ? `/pet/s${stage()}-act-sleep.webp` : face(kind)}" alt="">`
  // 反馈播完后保留对应表情静帧。
  const source = !playing && kind !== 'happy' ? { ...motion, src: motion.poster } : motion
  return motionImage(source, { slot, fallback: face(kind), playing }) + (body ? motionProp(playing.prop) : '')
}
const fact = t => t.replace('{kid}', S().kid || '小朋友').replace('{fixed}', V.facts?.fixed ?? 0).replace('{focus}', V.facts?.focus || '今天的题').replace('{days}', S().days).replace('{circled}', ls.get('kid-circled', 0)).replace('{best}', S().best)
function chat(kind) {
  if (away()) { say = '小狗去旅行了。做完今天的一张题卡，它就回家。'; act = ''; return }
  const n = S().needs, f = V.facts || {}
  let pool
  if (late()) pool = LINES[needsRest(n) ? 'rest_sleep' : 'time_late']
  else if (needsRest(n)) pool = LINES[kind === 'tap' || kind === 'tap_too_much' ? 'rest_tap' : 'state_rest']
  else if (kind) pool = LINES[kind]
  else {
    const need = [['state_hungry', n.full], ['state_bored', n.mood], ['state_dirty', n.clean]].filter(([, v]) => v < 40), r = Math.random()
    const mine = LINES.remember.filter(l => (!l.need || f[l.need]) && (!l.kid || S().kid))
    pool = need.length && r < .45 ? LINES[pick(need)[0]] : V.allDone && r < .6 ? LINES.after_practice : r < .72 && mine.length ? mine : r < .85 ? LINES.idle : r < .94 ? LINES.math : LINES[(now().getUTCHours() + 8) % 24 < 11 ? 'time_morning' : (now().getUTCHours() + 8) % 24 >= 18 ? 'time_evening' : 'idle']
  }
  const l = pick(pool || LINES.idle)
  say = fact(l.t); act = l.act
  if (!late()) strike(needsRest(n) ? 'low-rest' : l.act)
}
/** 少年／青年 GIF 载入后播完一次；其他阶段保留原动作图和 CSS 动效。 */
// 运动时暂收配饰，结束后回到对应状态并恢复穿戴。
function strike(p, anim = '', prop = '') {
  if (away()) { stopMotion(); return }
  const action = normalizeMotionAction(p)
  const motion = resolveMotion({ stage: stage(), action, sleeping: late(), low: needsRest(S().needs), away: away(), reduced: !!motionPreference?.matches })
  stopMotion()
  if (motion && action && !motion.loop) {
    petMotion = { action: motion.action, serial: ++motionSerial, scope: motionScope(), prop, started: 0, durationMs: motion.durationMs }
    // 下载失败或挂起时退回正常状态，避免动作一直卡住。
    const serial = petMotion.serial
    motionTimer = setTimeout(() => finishMotion(serial), 20000)
    return
  }
  const legacy = { pat: 'shake', ball: 'catch', disc: 'catch', proud: 'wag', 'present-find': 'wag', 'carry-object': 'catch', 'paw-craft': 'shake', 'night-pat': 'sleep', blanket: 'sleep', hum: 'sleep', 'sleep-low': 'sleep', 'low-rest': 'blink', 'stretch-yawn': 'stretch', 'shy-encourage': 'think' }[p] || p
  if (!POSES.includes(legacy)) { act = legacy || anim; return }
  pose = legacy; act = anim
  poseTimer = setTimeout(() => { pose = ''; act = ''; render() }, POSE_MS)
}
function reaction(action, scope, prop = '') {
  if (scope !== motionScope()) return
  if (action) strike(action, '', prop)
  else stopMotion()
}

// ---------- 画面零件 ----------
const coin = n => `<span class="pill"><i class="ico coin"></i>${n}</span>`
const stars = () => Object.values(S().pts).reduce((a, b) => a + b, 0)
const bar = (n, v, cls) => `<span>${n}</span><span class="bar ${cls} ${v < 40 ? 'low' : ''}"><i style="width:${v}%"></i></span><span>${Math.ceil(v)}</span>`
const groups = () => V.today || []
const allItems = () => groups().flatMap(g => g.items)
const doneCount = () => allItems().filter(it => it.done).length
const fx = (kind, n = 12) => `<div class="fx ${kind}">${Array.from({ length: n }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-duration:${4 + (i % 5)}s;animation-delay:-${((i * 0.7) % 5).toFixed(1)}s"></i>`).join('')}</div>`
function itemReply(k) {
  if (!S().own[k] || !GOODS.some(g => g.k === k && g.kind === 'keep')) return
  const line = interactionReaction({ item: k, sleeping: late(), resting: needsRest(S().needs), previous: say })
  if (!line) return
  say = line.t; touchedItem = k; if (!late()) strike(needsRest(S().needs) ? 'low-rest' : line.act); showToast(say)
  if (!late()) sfx('chirp')
}
function explore() {
  const p = PLACES.find(p => p.k === place)
  if (page !== 'place' || !p || !placeOpen(p, stage(), D())) return
  const line = interactionReaction({ place, sleeping: late(), resting: needsRest(S().needs), previous: say })
  if (!line) return
  say = line.t; if (!late()) { strike(needsRest(S().needs) ? 'low-rest' : line.act); sfx('chirp') }
}
const sceneTouch = (action, label) => `<button class="scene-touch" data-a="${action}" aria-label="${label}"></button>`
const awayNote = () => '<div class="away-scene"><b>去旅行了</b><span>做完一张题卡就回家</span></div>'
function findPetCard() {
  if (!away()) return ''
  const left = tripLeft()
  return `<section class="card find-pet"><b>${name()}去旅行了</b><p>${left == null ? '今天的题已经做完，点一下接它回家。' : `做完今天的任意一张题卡，它就带着明信片回家。最快的那张还差 ${left} 题。`}</p>${left == null ? '<button class="btn" data-a="findPet">接它回家</button>' : '<button class="btn" data-a="go" data-v="quests">去做题</button>'}<p class="dim">不用花金币。</p></section>`
}
/** 旅行中：离做完一张题卡最少还差几题；今天没题或都做完了返回 null */
const tripLeft = () => { const gs = (V.today || []).filter(g => !g.friday && !g.extra && !g.sample && g.items.length); return !gs.length || V.allDone ? null : Math.min(...gs.map(g => g.items.filter(x => !x.done).length)) }
function room() {
  const s = S(), ev = V.event
  return `<div class="room ${late() ? 'resting' : ''}" ${away() ? '' : 'data-a="tap"'}>
    ${away() ? '' : sceneTouch('tap', late() ? '轻轻陪小狗' : '戳一戳小狗')}
    ${stage() ? `<div class="win">${fx(winter() ? 'snow' : 'leaf', 10)}</div>` : ''}
    ${s.own.curtain ? `<button class="curtain room-item ${propClass('curtain')}" ${propAttrs('curtain')} ${away() ? 'disabled' : ''}>${itemArt('curtain')}</button>` : ''}
    ${['lantern', 'pillow'].map(k => ownOn(k) ? `<button class="${k} room-item ${propClass(k)}" ${propAttrs(k)} ${away() ? 'disabled' : ''}>${itemArt(k)}</button>` : '').join('')}
    ${late() ? '<span class="sleep-stars" aria-hidden="true">☾ · ✧</span>' : ''}
    ${away() ? awayNote() : petHtml({ interactive: true })}
    <span class="tag">${away() ? '做完一张题卡，它就回家' : !stage() ? '小窝' : late() ? '梦乡里 · 早上 7 点醒来' : needsRest(s.needs) ? '慢慢恢复精神 · 从一件小事开始' : s.good ? '状态好 · 明早有小礼物' : winter() ? '窗外在下雪' : '窗外是秋天'}</span></div>${ev && !late() && !away() ? `<button class="room-event" data-a="event"><span>${esc(ev.t)}</span><u>${esc(ev.b)}</u></button>` : ''}`
}
// ---------- 登录和账号管理 ----------
let loginName = ls.get('kid-user', ''), adminMode = false, ADM = null, ADMP = null, ADMW = [], admMsg = '', admEdit = null
function vLogin() {
  const n = adminMode ? 8 : 4
  return `<div class="top"><h1>${adminMode ? '管理员登录' : house(ls.get('kid-pet', ''))}</h1></div><div class="body login">
    ${adminMode ? '' : '<div class="room"><div class="pet"><span class="wear breathe"><img src="/pet/s1.webp" alt=""></span></div></div>'}
    <div class="card"><p>${adminMode ? '输入管理员密码。' : '写上你的名字，再输入 4 位密码，进小屋找小狗玩。'}</p>
      ${adminMode ? '' : `<input id="login-name" class="lname" maxlength="12" autocomplete="username" placeholder="你的名字" aria-label="用户名" value="${esc(loginName)}">`}
      <div class="pin">${Array.from({ length: adminMode ? Math.max(4, pin.length) : n }, (_, i) => `<i class="${i < pin.length ? 'f' : ''}"></i>`).join('')}</div>${loginErr ? `<p class="dim" style="color:var(--berry);text-align:center">${esc(loginErr)}</p>` : ''}</div>
    ${pad(null, '进去')}
    <button class="link" data-a="adminmode">${adminMode ? '‹ 回到孩子登录' : '管理员登录'}</button></div>`
}
function vAdmin() {
  const us = ADM || [], row = u => `<div class="card urow ${u.off ? 'off' : ''}"><div><b>${esc(u.name)}</b>${u.off ? ' <span class="tagx">停用</span>' : ''}<small>${u.test ? `<span class="tagx">测试账号${u.clockDate ? ` · 日期拨到 ${md(u.clockDate)}` : ''}</span> ` : ''}${u.today?.q ? `今天做了 ${u.today.q} 题、错 ${u.today.wrong} 题、做题 ${mins(u.today.ms)} · ` : ''}${u.kid ? `孩子「${esc(u.kid)}」· ` : ''}${u.pet ? `小狗「${esc(u.pet)}」· ` : ''}陪伴 ${u.days} 天 · ${u.seen ? `最近来过 ${md(u.seen)}` : '还没来过'}</small></div>
    ${admEdit?.id === u.id ? `<div class="field"><input id="adm-v" ${{ pin: 'inputmode="numeric" maxlength="4" placeholder="新的 4 位密码"', name: 'maxlength="12" placeholder="新的用户名"', kid: `maxlength="6" placeholder="孩子的名字" value="${esc(u.kid)}"`, pet: `maxlength="6" placeholder="小狗的名字" value="${esc(u.pet)}"` }[admEdit.k]} aria-label="新值"><button class="btn" data-a="admsave">保存</button><button class="btn alt" data-a="admcancel">取消</button></div>`
      : `<div class="ubtns"><button class="buy" data-a="admstats" data-v="${u.id}">看板</button>${u.test ? `<button class="buy" data-a="admtest" data-v="${u.id}">测试工具</button>` : ''}<button class="buy" data-a="admedit" data-v="${u.id}:pin">重置密码</button><button class="buy" data-a="admedit" data-v="${u.id}:name">改用户名</button><button class="buy" data-a="admedit" data-v="${u.id}:kid">改孩子名字</button><button class="buy" data-a="admedit" data-v="${u.id}:pet">改小狗名字</button><button class="buy" data-a="admoff" data-v="${u.id}">${u.off ? '启用' : '停用'}</button><button class="buy" data-a="admflag" data-v="${u.id}">${u.test ? '取消测试账号' : '设为测试账号'}</button></div>`}${ADT?.user.id === u.id ? vAdmTest() : ''}</div>`
  return `<div class="top"><h1>账号管理</h1><button class="pill scr" data-a="admout">退出</button></div><div class="body">
    ${admMsg ? `<div class="bubble plain">${esc(admMsg)}</div>` : ''}
    <div class="card"><b>新建孩子账号</b><p class="dim">每个账号有自己的小狗和存档，题目大家共用。用户名最多 12 个字，密码是 4 位数字。</p>
      <div class="field"><input id="adm-name" maxlength="12" placeholder="用户名" aria-label="用户名"><input id="adm-pin" inputmode="numeric" maxlength="4" placeholder="4 位密码" aria-label="密码"><button class="btn" data-a="admadd">新建</button></div></div>
    ${us.map(row).join('') || '<p class="dim">还没有账号。</p>'}
    <div class="card"><b>导入题库</b><p class="dim">${ADMP ? `现在是 ${esc(ADMP.week)} 的题库（${ADMP.created ? md(ADMP.created.slice(0, 10)) + ' ' : ''}生成），${ADMP.items} 道题，按每天都来做够 ${ADMP.days} 天${ADMP.days < 14 ? '（不够两周）' : ''}。` : '还没有题库，孩子进来会看到「还没有题」。'}每周家长端归集完，会在数据文件夹的「孩子端题库」里生成 <code>pack-周.json</code>，选它导入。导入新的就换掉旧的，孩子的存档不受影响。</p>
      <div class="field"><input id="adm-pack" type="file" accept=".json,application/json" aria-label="题库文件"><button class="btn" data-a="admpack">导入</button></div></div>
    <div class="card"><b>导出答题记录</b><p class="dim">每周归集前导出，放进家长端的「孩子端题库」文件夹，家长端会读入，用来决定哪些题要再练。</p>
      <div class="field"><select id="adm-lu" aria-label="账号">${us.map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('')}</select><select id="adm-lw" aria-label="哪一周的题库">${[...ADMW].reverse().map(w => `<option>${esc(w)}</option>`).join('')}</select><button class="btn" data-a="admlog" ${us.length && ADMW.length ? '' : 'disabled'}>导出</button></div></div>
    <p class="dim">管理员只管账号、题库和答题记录文件，网页上不显示孩子的答题。停用的账号登录不了，存档还在，启用后接着玩。</p></div>`
}
// ---------- 管理员看板：一个账号最近 14 天每天的使用情况 + 小狗现在的样子 ----------
let ADS = null
const mins = ms => ms >= 60000 ? `${Math.round(ms / 60000)} 分钟` : ms ? '不到 1 分钟' : '—'
const hm = t => t == null ? '' : new Date(t + 8 * 3600000).toISOString().slice(11, 16)
const pct = (a, b) => b ? `${Math.round(a / b * 100)}%` : '—'
function vAdmStats() {
  const { user, pet, days } = ADS, week = days.slice(0, 7), sum = k => week.reduce((n, d) => n + (d[k] || 0), 0), used = week.filter(d => d.q || d.first)
  const by = k => { const o = {}; week.forEach(d => Object.entries(d[k] || {}).forEach(([n, v]) => { o[n] = (o[n] || 0) + v })); return Object.entries(o).sort((a, b) => b[1] - a[1]).map(([n, v]) => `${esc(n)} ${v}`).join('、') || '—' }
  const top = Math.max(1, ...days.map(d => d.q)), bar = (v, c) => `<div class="hbar"><i style="width:${Math.round(v / top * 100)}%;background:${c}"></i></div>`
  const need = (n, v, c) => `<div class="nrow"><span>${n}</span><div class="hbar"><i style="width:${v}%;background:${c}"></i></div><b>${v}</b></div>`
  const petCard = pet ? `<div class="card"><b>小狗「${esc(pet.name || '还没起名')}」${pet.stageName ? ` · ${esc(pet.stageName)}` : ''}${pet.graduated ? ' · 已毕业' : ''}</b>
      <p class="dim">孩子「${esc(pet.kid || '还没写')}」· 陪伴 ${pet.days || 0} 天 · 一共做了 ${pet.qn} 题 · 最多连对 ${pet.best} 题</p>
      <div class="stat4"><div><small>现在的金币</small><b>${pet.coins}</b></div><div><small>一共赚过</small><b>${pet.grow}</b></div><div><small>储蓄罐</small><b>${pet.jar}</b></div><div><small>明信片 / 故事</small><b>${pet.cards} / ${pet.story}</b></div></div>
      ${need('饱食', pet.needs.full, 'var(--leaf)')}${need('心情', pet.needs.mood, 'var(--berry)')}${need('清洁', pet.needs.clean, 'var(--sky)')}
      <p class="dim">本领：${SKILLS.map(x => `${x.n} ${pet.skill?.[x.k] || 0} 级`).join('、')}${pet.own.length ? `；买过的东西：${pet.own.map(k => esc(GOODS.find(g => g.k === k)?.n || k)).join('、')}` : ''}</p></div>` : '<div class="card"><p class="dim">这个账号还没进过小屋。</p></div>'
  const rows = days.map(d => `<tr class="${d.q || d.first ? '' : 'idle'}"><td>${md(d.date)} 周${'日一二三四五六'[new Date(d.date + 'T00:00:00Z').getUTCDay()]}</td><td>${d.first ? `${hm(d.first)}–${hm(d.last)}` : '没来'}</td><td>${mins(d.ms)}</td><td>${d.q || ''}${d.q ? bar(d.q, 'var(--leaf)') : ''}</td><td>${d.q ? pct(d.ok, d.q) : ''}</td><td>${d.q ? `${d.near || 0} 题` : ''}</td><td>${d.q ? pct(d.wrong, d.q) : ''}</td><td>${d.earn || ''}</td><td>${d.spend || ''}</td></tr>`).join('')
  return `<div class="top"><button class="back" data-a="admback" aria-label="回到账号管理">‹</button><h1>${esc(user.name)} 的看板</h1></div><div class="body">
    <div class="card"><b>最近 7 天</b><div class="stat4"><div><small>来了几天</small><b>${used.length}</b></div><div><small>做了几题</small><b>${sum('q')}</b></div><div><small>错误率</small><b>${pct(sum('wrong'), sum('q'))}</b></div><div><small>做题用时</small><b>${mins(sum('ms'))}</b></div></div>
      <p class="dim">第一次就对 ${pct(sum('ok'), sum('q'))} · 差一点（没全对但拿到 6 成以上金币）${sum('near')} 题 · 赚了 ${sum('earn')} 金币 · 花了 ${sum('spend')} 金币</p>
      <p class="dim">金币从哪来：${by('earnBy')}<br>花到哪去：${by('spendBy')}</p></div>
    ${petCard}
    <div class="card dashcard"><b>每天的情况</b><div class="tscroll"><table class="dash"><tr><th>日期</th><th>在线</th><th>做题用时</th><th>题数</th><th>第一次就对</th><th>差一点</th><th>错误率</th><th>赚</th><th>花</th></tr>${rows}</table></div>
      <p class="dim">第一次就对 + 错误率 = 100%（被守护接住、改好再交的除外）。差一点：没全对、但拿到 6 成以上金币的题（多半是忘写单位、算错一个数、错一个空这类小问题），算在错误率里面。做题用时每题最多算 5 分钟。屏幕上的成绩只做参考，不并入纸面错误率。</p></div></div>`
}
// 测试工具（只给测试账号）：拨日期、改小狗参数、清空存档
let ADT = null
function vAdmTest() {
  const { user, pet } = ADT, P = pet || { coins: 60, days: 0, jar: 0, needs: { full: 70, mood: 70, clean: 70 }, skill: {} }, num = (id, label, v) => `<label class="tf"><span>${label}</span><input id="${id}" type="number" inputmode="numeric" value="${v ?? ''}"></label>`
  return `<div class="testbox"><b>测试工具</b>
    <p class="dim">日期：拨到某一天的下午 4 点（只影响这个测试账号），看长大、本周闯关（周五到周日）、毕业典礼。${user.clockDate ? `现在拨到 ${esc(user.clockDate)}。` : '现在是真实的今天。'}</p>
    <div class="field"><input id="adt-date" type="date" value="${esc(user.clockDate || '')}" aria-label="日期"><button class="btn" data-a="admclock">拨到这天</button><button class="btn alt" data-a="admclock" data-v="reset">回到今天</button></div>
    <p class="dim">小狗参数（空着的不改）：</p>
    <div class="tgrid">${num('adt-coins', '金币', P.coins)}${num('adt-days', '陪伴天数', P.days)}${num('adt-jar', '储蓄罐', P.jar)}${num('adt-full', '饱食', P.needs.full)}${num('adt-mood', '心情', P.needs.mood)}${num('adt-clean', '清洁', P.needs.clean)}${num('adt-pts', '每个本领的技能点', '')}</div>
    <div class="duo"><button class="btn" data-a="admpet">保存参数</button><button class="btn alt" data-a="admwipe">清空存档</button></div>
    <p class="dim">今天的题（按上面拨到的日期）：「全部做完」直接记成答对，可以马上看本周闯关（周五到周日才有）和做完以后的页面；「题型样板」加一组每种题型各一道，看界面和交互。</p>
    <div class="tbtns"><button class="buy" data-a="admtoday" data-v="done">今天的题全部做完</button><button class="buy" data-a="admtoday" data-v="redeal">重新出今天的题</button><button class="buy" data-a="admtoday" data-v="sample">加一组题型样板</button><button class="buy" data-a="admtoday" data-v="chal">重置本周闯关</button></div>
    <button class="link" data-a="admtest" data-v="">收起</button></div>`
}
async function loadAdmin() { const r = await api('/admin/users'); ADM = r.users; ADMP = r.pack; ADMW = r.weeks || []; page = 'admin' }
function vHome() {
  const s = S(), n = s.needs, st = stage(), sleeping = late(), gone = away(), low = needsRest(n), bag = kind => GOODS.filter(g => g.kind === kind).reduce((a, g) => a + (s.bag[g.k] || 0), 0)
  const pats = s.pats.date === D() ? s.pats.n : 0
  const canLearn = SKILLS.filter(x => s.skill[x.k] < 3 && s.pts[x.k] >= SKILL_COST[s.skill[x.k]]).length
  const breakTime = D() > SEASON.ceremony
  const cta = !V.week || (breakTime && !allItems().length) ? `<button class="btn" disabled>${breakTime ? '寒假没有任务' : '还没有任务'}<small>${breakTime ? `来陪${name()}玩吧` : '等爸爸妈妈发这周的题'}</small></button>`
    : late() ? `<button class="btn" disabled>${name()}睡觉了<small>可以轻轻陪它一会儿</small></button>`
    : V.allDone && chalOpen() ? `<button class="btn red" data-a="go" data-v="quests">本周闯关开放了<small>打败${MONS[(groups().find(g => g.friday).monster ?? 0) % MONS.length].n}，解锁一页故事 · 周五到周日每天可试一次，通关后本周结束</small></button>`
    : V.allDone ? `<button class="btn" data-a="go" data-v="result">今天完成啦<small>看看今天的成绩</small></button>`
    : `<button class="btn" data-a="go" data-v="quests">今日任务 ${doneCount()} / ${allItems().length}<small>最多可赚 ${allItems().reduce((a, it) => a + it.max, 0)}${canLearn ? ` · 有 ${canLearn} 个本领可以学` : ''}</small></button>`
  const banner = s.graduated && !gone ? `<div class="card banner snow"><b>${breakTime ? '寒假中' : '毕业啦'}</b> ${name()}戴着学士帽住在小屋里${breakTime ? '，下学期开学那天会来一位新朋友' : ''}。</div>`
    : D() >= SEASON.finale ? `<button class="btn red" data-a="go" data-v="book">毕业周 · ${D() >= SEASON.ceremony ? '今天可以举行毕业典礼' : `周五 ${md(SEASON.ceremony)} 毕业典礼`}<small>去纪念册看看</small></button>` : ''
  return `<div class="top"><h1>${house(s.name)}</h1><button class="pill scr" data-a="sound" aria-label="声音">${ls.get('kid-sound', true) ? '声音开' : '声音关'}</button><button class="pill scr" data-a="logout" aria-label="换人">换人</button>${coin(s.coins)}<span class="pill"><i class="ico star"></i>${stars()}</span></div>
  <div class="body">
    ${banner}
    <div class="bubble" role="status" aria-live="polite">${gone ? '小狗出门旅行了。做完今天的任意一张题卡，它就带着明信片回家，不用花金币。' : esc(say) || (st ? `嗨，${kid()}！今天也一起加油吧。` : '它还在小窝里睡觉。做完第一道题，它就会醒来。')}</div>
    ${room()}
    ${findPetCard()}
    ${sleeping ? `<div class="acts night-acts"><button data-a="quiet" data-v="blanket">盖好被子<small>暖暖的</small></button><button data-a="quiet" data-v="pat">轻轻摸摸<small>安心陪伴</small></button><button data-a="quiet" data-v="hum">哼晚安曲<small>轻轻的</small></button></div><p class="dim">每种陪伴每晚首次心情 ＋3，之后也可以再陪一会儿。你也可以安心去休息。</p>` : ''}
    ${st && !gone ? `<div class="rest-note"><span>${sleeping ? '' : `今天约 ${rest().bedtime} 入睡 · 早上 7 点醒来`}</span><button data-a="sheet" data-v="wardrobe">换配饰 ›</button></div>` : ''}
    ${low && !sleeping && !gone ? '<div class="care-note"><b>慢慢恢复精神</b><p>先吃一点、洗个澡，或轻轻摸摸。选一件就好，不用一下全做完。</p></div>' : ''}
    <div class="card bars">${bar('饱食', n.full, '')}${bar('心情', n.mood, 'b')}${bar('清洁', n.clean, 'c')}</div>
    ${!sleeping && !gone ? `<div class="acts"><button data-a="sheet" data-v="food">喂食<small>${bag('food')} 份</small></button><button data-a="care" data-v="soap">洗澡<small>${bag('soap')} 块</small></button><button class="new" data-a="sheet" data-v="play" ${st ? '' : 'disabled'}>陪玩<small>三选一</small></button><button data-a="care" data-v="pat">摸摸<small>今天 ${Math.max(0, 3 - pats)} 次</small></button></div>` : ''}
    ${cta}
    ${allItems().some(pendingReview) ? '<button class="btn alt" data-a="go" data-v="quests">接着补好一小处<small>刚刚那题已经交好了</small></button>' : ''}
    ${V.wish ? `<p class="dim">心愿单：${esc(V.wish.text)} · 这周做完任务 ${V.wish.got} / ${V.wish.need} 天</p>` : ''}
    ${s.hatched ? `<div class="tri"><button class="card quest" data-a="story" data-v=""><b>故事书</b><span class="pill">${s.story} / ${STORY_PAGES}</span></button><button class="card quest" data-a="go" data-v="diary"><b>日记</b><span class="pill">${s.album.length} 件事</span></button><button class="card quest" data-a="go" data-v="book"><b>纪念册</b><span class="pill">${s.cards.length} / 12</span></button></div>` : ''}
  </div>`
}
function vQuests() {
  const gs = groups(), open = gs.filter(g => !g.boss && !g.extra && !g.sample).every(g => g.items.every(it => it.done))
  return `<div class="top"><h1>今天的任务</h1>${coin(S().coins)}</div><div class="body">${vRest()}${gs.map(g => {
    const left = g.items.filter(it => !it.done).length, reviewing = g.items.filter(pendingReview).length, top = Math.max(...g.items.map(it => it.max)), mx = g.extra ? Math.ceil(top / 2) : top, lock = g.boss && !open && left > 0
    const tag = g.bucket === '本周重点' && !g.boss ? '<span class="tagx">本周重点</span>' : g.bucket === '往周未过关' ? '<span class="tagx old">以前的</span>' : g.extra ? '<span class="tagx old">金币减半</span>' : ''
    return `<button class="card quest ${left || reviewing ? '' : 'done'} ${lock ? 'lock' : ''}" ${lock || (!left && !reviewing) ? 'disabled' : ''} data-a="group" data-v="${g.id}"><b>${esc(g.name)}${tag}</b>${coin((g.items.every(it => it.format === 'oral' && it.max === top) ? '每题 ' : '最高 ') + mx)}${g.friday ? monSvg(g.monster ?? 0) : ''}<span class="dim">${lock ? (g.friday ? '做完今天的任务就开放，打败这只怪兽' : '做完上面几组后解锁') : `${esc(g.sub || '')} · ${left ? `还有 ${left} 题${(n => n ? `（跳过了 ${n} 题，待会儿回来做）` : '')(g.items.filter(x => !x.done && skips().includes(x.id)).length)}` : reviewing ? `题已交好，有 ${reviewing} 处可以收尾` : '做完了'}`}</span></button>`
  }).join('')}<p class="dim">题目难一些、步骤多一些，做对会有更多金币。</p></div>`
}

/** 一张题卡做完，先歇 20 秒：站起来动一动、看看远处，随时可以跳过 */
const brkLeft = () => brk ? Math.max(0, Math.ceil((BRK_MS - (Date.now() - brk)) / 1000)) : 0
function vRest() {
  const left = brkLeft(); if (!left) return ''
  return `<div class="card rest" role="status">${away() ? '' : faceHtml('happy', 'rest')}<div><b>做完一张题卡，歇一会儿</b><span>站起来伸个懒腰，看看窗外远处，<i data-brk>${left}</i> 秒后再开始下一张。</span></div><button class="btn alt" data-a="brkdone">好了，继续</button></div>`
}
// ---------- 做题：题目由积木拼成，每一步只收作答，整道题做完再判 ----------
function pad(units, go = '交卷', goAct = 'submit', off = false) {
  const u = units ? units.map(x => `<button class="u ${Q?.unit === x ? 'on' : ''}" data-a="unit" data-v="${esc(x)}">${esc(x)}</button>`).join('') + '<span></span>'.repeat(Math.max(0, 4 - units.length)) : ''
  return `<div class="pad">${[1, 2, 3, '⌫', 4, 5, 6, 0, 7, 8, 9].map(k => `<button data-a="key" data-v="${k}">${k}</button>`).join('')}<button class="go" data-a="${goAct}" ${go && !off ? '' : 'disabled'}>${go || '　'}</button>${u}</div>`
}
// ---------- 声音：电子宠物那种「哔哔」声，用 Web Audio 现场合成，不用声音文件；小屋顶上可以关 ----------
const SFX = {
  chirp: [[880, 60], [1320, 90]], spin: [[660, 50], [880, 50], [1100, 50], [1320, 80]], eat: [[330, 50], [0, 40], [330, 50], [0, 40], [392, 70]],
  bath: [[600, 40], [900, 40], [700, 40], [1100, 60]], bounce: [[523, 60], [784, 60], [1047, 100]], trick: [[523, 70], [659, 70], [784, 70], [1047, 150]],
  coin: [[988, 60], [1319, 170]], no: [[220, 90, 'triangle']], happy: [[784, 90], [988, 90], [1175, 180]], sad: [[440, 140, 'triangle'], [349, 220, 'triangle']],
  lullaby: [[392, 320, 'sine'], [330, 320, 'sine'], [294, 360, 'sine'], [262, 560, 'sine']],
  win: [[523, 80], [659, 80], [784, 80], [1047, 80], [784, 80], [1047, 240]],
}
let actx = null
function sfx(k) {
  if (!SFX[k] || !ls.get('kid-sound', true)) return
  try {
    actx ||= new (window.AudioContext || window.webkitAudioContext)()
    let t = actx.currentTime + 0.01
    for (const [f, ms, type = 'square'] of SFX[k]) {
      if (f) { const o = actx.createOscillator(), g = actx.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(k === 'lullaby' ? 0.025 : 0.07, t); g.gain.exponentialRampToValueAtTime(0.001, t + ms / 1000); o.connect(g).connect(actx.destination); o.start(t); o.stop(t + ms / 1000) }
      t += ms / 1000
    }
  } catch { /* 不支持声音就算了 */ }
}
// iPad 上声音要在点屏幕的那一下启动；喂食之类的声音要等服务器回来才响，所以每次点屏幕都先把声音叫醒
document.addEventListener('pointerdown', () => { try { actx ||= new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume() } catch { /* 不支持声音 */ } })
/** 圈关键词的点评：圈对了夸一句；漏圈的、多圈的分别点出来 */
function cfbMsg(fb) {
  const q0 = a => a.map(t => `「${t.replace(/[，。,.]$/, '').trim()}」`).join('')
  const missed = fb.missed || [], must = fb.must || [], extra = fb.extra || [], target = must.filter(t => fb.unitTarget?.includes(t)), conditions = must.filter(t => !target.includes(t))
  if (fb.kw === 2 && !fb.allSelected) return `关键线索圈到了。${fb.why || ''}`
  return [fb.allSelected ? '整段都圈起来，就分不出重点了。只保留决定怎么算、求什么的短语。' : '', conditions.length ? `${q0(conditions)}是决定怎么算的线索，要圈上。` : '', target.length ? `${q0(target)}说明求什么、答案用什么单位，也要圈上。` : '',
    !fb.must && missed.length ? `${q0(missed)}也可以再看看。` : '', extra.length ? `${q0(extra)}是可以不圈的背景。只保留决定怎么算、求什么的短语。` : '', fb.why].filter(Boolean).join('')
}
// 跳过的题（当天有效，按跳过的先后排）和做到一半的草稿（每题一份）
const skips = () => { const k = ls.get('kid-skip', null); return k?.date === V.date ? k.ids : [] }
const setSkip = ids => ls.set('kid-skip', { date: V.date, ids })
const drafts = () => { const d = ls.get('kid-draft', null); return d?.date === V.date && d.all ? d.all : {} }
// 已确认的步骤仍放 rec；正在编辑的值另存，清空也要记下来，不能被旧 rec 覆盖。
const EDIT_KEYS = ['input', 'unit', 'pick', 'expr', 'zone', 'vals', 'units', 'cur', 'lines', 'op', 'cells', 'pos', 'mm', 'put', 'hold', 'sh']
function keepEdit() {
  if (!Q || Q.demo || Q.fin || Q.catch || Q.pending) return
  const edit = Object.fromEntries(EDIT_KEYS.map(k => [k, Q[k]]))
  ;(Q.edits ||= {})[Q.i] = structuredClone({ ...edit, sel: [...Q.sel], basis: JSON.stringify(Q.rec.slice(0, Q.i)) })
}
function storeDraft(drop = false) {
  if (!V || !Q || Q.demo) return
  if (!drop) keepEdit()
  const all = drafts()
  if (drop || (Q.fin && Q.fin.review?.status !== 'pending')) delete all[Q.id]
  else if (Q.fin) all[Q.id] = { sig: sigOf(Q.flow), review: { id: Q.fin.review.id, value: Q.reviewValue || '', request: Q.reviewRequest || null } }
  else all[Q.id] = { i: Q.i, rec: Q.rec, edits: Q.edits, sig: sigOf(Q.flow), ms: Math.max(0, Date.now() - Q.t0) }     // ms：这题已经用了多久，跳过再回来接着算
  ls.set('kid-draft', { date: V.date, all })
}
/** 这一组下一道：先做没跳过的，都做完了再按跳过的先后回来做 */
const pendingReview = it => it.done?.review?.status === 'pending'
function nextItem(g) {
  const left = g.items.filter(x => !x.done || pendingReview(x)), sk = skips()
  return left.find(x => !sk.includes(x.id)) || sk.map(id => left.find(x => x.id === id)).find(Boolean) || left[0]
}
// ---------- 本周闯关的像素怪兽（按周轮换，用小方块画，不用图片） ----------
const MONS = [
  { n: '绿泡泡怪', c: { X: '#5cb85c', W: '#fff', B: '#1d3327', M: '#2d6a2d', H: '#3e8e3e', T: '#fff' }, px: [
    '....XXXX....', '..XXXXXXXX..', '.XXXXXXXXXX.', '.XXWWXXWWXX.', 'XXXWBXXWBXXX', 'XXXXXXXXXXXX', 'XXXXMMMMXXXX', 'XXXXXMMXXXXX', '.XXXXXXXXXX.', '..XX.XX.XX..'] },
  { n: '紫角角怪', c: { X: '#8e5cc8', W: '#fff', B: '#1d1330', M: '#3a1d5c', H: '#e0527a', T: '#fff' }, px: [
    'H..........H', 'HH........HH', '.HXXXXXXXXH.', '.XXXXXXXXXX.', 'XXWWXXXXWWXX', 'XXWBXXXXWBXX', 'XXXXXXXXXXXX', 'XXXMTMMTMXXX', 'XXXXMMMMXXXX', '.XXXXXXXXXX.', '..X..XX..X..', '.XX..XX..XX.'] },
  { n: '橙眼眼怪', c: { X: '#f08a1c', W: '#fff', B: '#3b1d05', M: '#7a3d0a', H: '#ffd766', T: '#fff' }, px: [
    '.....HH.....', '.....HH.....', '..XXXXXXXX..', '.XXXXXXXXXX.', 'XXXXWWWWXXXX', 'XXXWWBBWWXXX', 'XXXXWWWWXXXX', 'XXXXXXXXXXXX', 'XXTMTMTMTXXX', '.XXXXXXXXXX.', '.X.X.XX.X.X.'] },
]
const monSvg = (k, cls = '') => { const m = MONS[k % MONS.length], h = m.px.length; return `<svg class="mon ${cls}" viewBox="0 0 12 ${h}" shape-rendering="crispEdges" aria-hidden="true">${m.px.flatMap((row, y) => [...row].map((ch, x) => m.c[ch] ? `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${m.c[ch]}"/>` : '')).join('')}</svg>` }
/** 做本周闯关时顶上的怪兽：心是还要答对几题，答对一题打掉一颗，打完就赢 */
function vBoss() {
  const g = groups().find(x => x.id === 'friday'); if (!g) return ''
  // 怪兽的血 = 要答对几题；下面一排是每道题的结果，让孩子看懂「一共 5 题、4 滴血、可以错 1 题」
  const shownDone = g.items.filter(it => it.done).length, shownOk = g.items.filter(it => it.done?.ok).length
  const total = g.total ?? g.items.length, completed = g.completed ?? shownDone, okN = g.correct ?? shownOk, badN = completed - okN, spare = total - g.pass - badN
  const left = Math.max(0, g.pass - okN), dead = !left, lost = !dead && spare < 0, hit = Q.fin?.ok && Q.gid === 'friday'
  const dots = '<i class="y" title="换题库前已答对">✓</i>'.repeat(Math.max(0, okN - shownOk)) + '<i class="n" title="换题库前未答对">✗</i>'.repeat(Math.max(0, completed - shownDone - okN + shownOk)) + g.items.map(it => `<i class="${it.done ? it.done.ok ? 'y' : 'n' : ''}">${it.done ? it.done.ok ? '✓' : '✗' : ''}</i>`).join('')
  const say = dead ? '打败它了！把剩下的题做完就结算，本周闯关结束。' : lost ? `这次差一点，把题做完。${challengeRetry()}` : `答对 1 题打掉 1 滴血，还要答对 ${left} 题。${spare > 0 ? `还能错 ${spare} 题。` : '一题都不能错了！'}`
  return `<div class="boss ${dead ? 'won' : ''}">${monSvg(g.monster ?? 0, dead || lost ? 'dead' : hit ? 'hit' : '')}<div><b>${MONS[(g.monster ?? 0) % MONS.length].n}</b> <span class="hp">${g.pass} 滴血</span>
    <div class="hearts">${'<i class="f"></i>'.repeat(left)}${'<i></i>'.repeat(Math.min(g.pass, okN))}</div>
    <div class="bdots"><span>${total} 道题</span>${dots}</div>
    <small>${say}</small></div></div>`
}
const challengeRetry = () => new Date(D() + 'T00:00:00Z').getUTCDay() === 0 ? '下周五再来挑战新的怪兽。' : '明天还可以再挑战一次。'
const chalOpen = () => groups().some(g => g.friday && g.items.some(it => !it.done))      // 本周闯关还没做完
const house = n => n ? `${n}的小屋` : '小柴犬的家'
const greyed = i => [Q.fx.grey ?? []].flat().includes(i)
const curItem = () => Q.demo || groups().find(x => x.id === Q.gid).items.find(x => x.id === Q.id)
// 「试一试」用的示范题：学会新等级后停在这个本领用得上的那一步，菜单直接打开，不扣次数、不计分
const DEMO_WORD = { id: 'demo', format: 'word', max: 0, segs: [{ t: '妈妈' }, { t: '带了 100 元，' }, { t: '去文具店。' }, { t: '店门口趴着 2 只小猫。' }, { t: '一盒彩笔' }, { t: ' 12 元，' }, { t: '买了' }, { t: ' 3 盒，' }, { t: '应找回' }, { t: '多少元？' }],
  flow: [{ type: 'circle' }, { type: 'build', tier: 1, chips: [{ v: 100, seg: 1 }, { v: 12, seg: 5 }, { v: 3, seg: 7 }] }, { type: 'chain' }, { type: 'say', ask: '答：应找回', units: ['元', '盒', '支'], tail: '' }], hide: { grey: [3], digits: 2 } }
const DEMO_PLAN = { id: 'demo', format: 'plan', max: 0, text: '图书馆上午借出 45 本书，下午借出的是上午的 2 倍。这一天一共借出多少本书？',
  flow: [{ type: 'goal', opts: ['下午借出多少本', '一共借出多少本', '上午比下午少借多少本'] }, { type: 'build', tier: 0, choices: ['45 + 45 × 2', '45 × 2', '45 + 2'] }, { type: 'chain' }, { type: 'say', ask: '答：这一天一共借出', units: ['本', '倍'], tail: '' }], hide: { strike: 2, digits: 3 } }
function startDemo(k) {
  const plan = k === '策略缺失', it = plan ? DEMO_PLAN : DEMO_WORD
  const at = { 审题: 0, 概念不清: 2, 计算失误: 2, 格式规范: 3, 漏题: 3, 策略缺失: 0 }[k]
  const rec = [{ sel: [0, 3, 4, 5] }, { expr: [100, '−', 12, '×', 3], chips: [0, null, 1, null, 2] }, { lines: [{ k: 3, v: 36 }, { k: 1, v: 64 }] }].slice(0, at)
  Q = { demo: it, gid: 'demo', id: 'demo', flow: it.flow, i: at, rec, t0: Date.now(), say: '', sk: '', menu: k, fire: null, fin: null, catch: null, cover: false, mood: '', guard: null, caught: null }
  enter(); page = 'q'; sayPet('点菜单里的一级试试看，这次不扣次数。', 'skill')
}
const step = () => Q.flow[Q.i]
const lastStep = () => Q.i === Q.flow.length - 1
const sayPet = (t, kind = '') => { Q.say = t; Q.sk = kind }
const TIPS = { place: '先看清每隔多远、两头摆不摆，再在刻度上摆一摆。', share: '从百开始分，不够每盘 1 个就拆开。', draw: '拖一拖红点，也可以用旁边的按钮一毫米一毫米地调。', choose: '想一想，再选。', bins: '先点一个数，再点它该放的那一栏。', fill: '算好了填进去。', first: '点一下你觉得要先算的那个符号。', clock: '点钟面边上的小圆点，时针就会指过去。', range: '先不急着算。估一估，得数大概在哪一段？', chain: '每一行先点你要先算的符号，再填得数。',
  spot: '这是小狗做的题，有一步算错了。点出最先出错的那一行。', blanks: '点一个空再填数。每个空都要填。', circle: '先点题目问的是什么，再圈决定怎么算的地方，可以点好几处。', goal: '这道题一步算不出来。要先求出什么？', build: '点下面的数和符号，自己拼出算式。', say: '把答句写完整。' }
const sigOf = flow => JSON.stringify(flow)
function startQ(g, it) {
  brk = 0
  stopMotion()
  storeDraft()
  Q = { gid: g.id, id: it.id, flow: it.flow, i: 0, rec: [], edits: {}, t0: Date.now(), say: '', sk: '', menu: null, fire: null, fin: it.done || null, catch: null, cover: false, mood: '', guard: it.guard, caught: it.caught }
  const d = drafts()[it.id]       // 刷新页面前、或者跳过之前做到一半的，接着做（题库换过、选项顺序不一样了就不接）
  if (!it.done && d && d.sig === sigOf(it.flow) && d.i < it.flow.length) Object.assign(Q, { rec: d.rec || [], edits: d.edits || {}, i: d.i })
  // 跳过或离开前已经用掉的时间接着算（W51：跳过再回来的题只记了第二次的用时）
  if (!it.done && d && Number(d.ms) > 0) { Q.ms0 = Math.min(Number(d.ms), 600000); Q.t0 -= Q.ms0; Q.lastAct = Date.now() }
  if (it.circle) {
    const ci = it.flow.findIndex(b => b.type === 'circle')
    if (ci >= 0) { Q.rec[ci] = { sel: it.circle.sel, cfb: it.circle }; if (it.circle.readyAt > now().getTime()) Q.i = ci }
  }
  setSkip(skips().filter(x => x !== it.id))
  if (!Q.fin) enter()
  else setResult(Q, Q.fin)
  if (!Q.fin && S().slow > 0 && S().slowFrom !== it.id) {      // 「慢慢来」：先盖住 3 秒，剩几题由服务器记
    Q.cover = true
    setTimeout(() => { if (Q?.id === it.id) { Q.cover = false; Q.t0 = Date.now() - (Q.ms0 || 0); render() } }, 3000)
  }
  if (!Q.fin && it.redo) sayPet('昨天这类题错过一次，今天再来！先把题目读完。')
  page = 'q'
  if (Q.cover) strike('think')
}
/** 进入一步：沿用这一步以前填过的内容（被守护拦下回来改时要用） */
function enter() {
  const b = step(), r = Q.rec[Q.i] || {}
  Object.assign(Q, { input: r.v != null ? String(r.v) : '', unit: r.unit ?? null, sel: new Set(r.sel || []), pick: r.i ?? null, expr: (r.expr || []).map((x, j) => ({ x, chip: r.chips?.[j] })), zone: r.zone ?? null,
    vals: r.vals ? [...r.vals] : r.vs ? r.vs.map(String) : Array(b.blanks ? b.blanks.join('').split('□').length - 1 : b.type === 'check' ? (b.kind === 'mul' ? 4 : b.kind === 'back' ? 3 : 2) : b.cells || (b.rem ? 2 : 0)).fill(''), units: r.units ? [...r.units] : [], cur: 0, lines: null, op: null, fx: {},
    cells: r.cells ? (Array.isArray(r.cells) ? [...r.cells] : { ...r.cells }) : b.type === 'column' ? {} : (b.cats || []).map(() => '').concat(''), pos: 0 })
  Object.assign(Q, { mm: r.mm ?? (b.type === 'draw' ? b.from : null), put: r.put ? [...r.put] : b.type === 'bins' ? b.nums.map(() => -1) : [], hold: null })
  if (b.type === 'place') Q.sel = new Set(r.at || [])
  if (b.type === 'share') Q.sh = r.per ? { pile: { ...r.left }, per: { ...r.per }, brk: { ...(r.brk || { h: 0, t: 0 }) } } : shareStart(b.n)
  if (b.type === 'column' && b.op === '÷') { Q.seq = divSeq(b); Q.pos = Math.max(0, Q.seq.findIndex(k => Q.cells[k] == null)) }
  else if (b.type === 'column') { Q.seq = colSeq(b); Q.pos = Math.max(0, Q.seq.findIndex(k => k[0] === 'd' && Q.cells[k] == null)) }
  sayPet(TIPS[b.type] || '')
  if (b.type === 'chain') {
    const start = b.start || built()
    Q.lines = [{ t: stripParens(start) }]
    if (Q.lines[0].t.length < 2) { save({ lines: [] }); return next() }     // 列出来就是一个数，不用算
    autoOp()
  }
  const edit = Q.edits?.[Q.i]
  if (edit && !(b.type === 'circle' && r.cfb) && edit.basis === JSON.stringify(Q.rec.slice(0, Q.i))) {
    for (const k of EDIT_KEYS) if (Object.hasOwn(edit, k)) Q[k] = structuredClone(edit[k])
    Q.sel = new Set(edit.sel || [])
  }
}
const fi = type => Q.flow.findIndex(b => b.type === type)
const shareStart = n => ({ pile: { h: Math.floor(n / 100), t: Math.floor(n / 10) % 10, o: n % 10 }, per: { h: 0, t: 0, o: 0 }, brk: { h: 0, t: 0 } })
// 数字卡的值：统计表取孩子自己填的格子，分步题「第一步」卡取孩子上一步写的得数；没填就是 NaN，页面显示「？」
const num = x => x === '' || x == null ? NaN : Number(x)
const chipVal = (b, i) => b.stat ? num(Q.rec[0]?.cells?.[b.chips[i].cat]) : b.chips[i].from != null ? num(Q.rec[Q.flow.findIndex(x => x.type === 'say' && x.ms === b.chips[i].from)]?.v) : b.chips[i].v
/** 竖式填格子的顺序：个位得数 → 写在十位上方的进位（进位小格就画在它要进到的那一位上面）→ 十位得数 → …… */
const colSeq = b => { const out = []; for (let c = 0; c < b.width; c++) { out.push('d' + c); if (b.carries.includes(c + 1)) out.push('c' + (c + 1)) } return out }
const divSeq = b => { const n = String(b.a).length, out = [...Array(n).keys()].map(j => 'q' + j); b.rows.forEach((r, k) => { for (let p = 0; p < r.len; p++) out.push(`r${k}_${p}`) }); return out }
/** 除法竖式：商在上面，除数在左边，下面一行乘积、一行减下来再落下一位 */
function divGrid(b) {
  const n = String(b.a).length, cell = (k, small) => { const v = Q.cells[k], cur = Q.seq[Q.pos] === k
    return `<button class="cslot ${small ? 'sm' : ''} ${cur ? 'cur' : ''} ${Q.fx.flash && v == null && k[0] === 'q' ? 'bad' : ''}" data-a="ccell" data-v="${k}">${v ?? ''}</button>` }
  const line = xs => `<div class="drow"><span></span>${xs.join('')}</div>`, span = x => `<span>${x}</span>`
  let out = line([...Array(n).keys()].map(j => span(cell('q' + j))))
  out += `<div class="drow dtop"><span class="dv">${b.b}</span>${[...String(b.a)].map((x, j) => `<span class="${j === 0 ? 'br' : ''}">${x}</span>`).join('')}</div>`
  b.rows.forEach((r, k) => {
    const from = r.col - r.len + 1
    out += `<div class="drow"><span></span>${[...Array(n).keys()].map(j => j >= from && j <= r.col ? `<span class="${r.kind === 'prod' ? 'u' : ''}">${cell(`r${k}_${j - from}`, true)}</span>` : span('')).join('')}</div>`
  })
  return `<div class="card col div">${out}</div>`
}
function colGrid(b) {
  const w = b.width, A = String(b.a).padStart(w, ' '), B = String(b.b).padStart(w, ' '), cell = k => {
    const v = Q.cells[k], cur = Q.seq[Q.pos] === k, paw = k[0] === 'c' && Q.fx.paws?.includes(+k.slice(1))
    return `<button class="${k[0] === 'd' ? 'cslot' : 'ccarry'} ${cur ? 'cur' : ''} ${paw ? 'paw' : ''} ${Q.fx.flash && k[0] === 'd' && v == null ? 'bad' : ''}" data-a="ccell" data-v="${k}">${v ?? ''}</button>` }
  const row = (xs, cls = '') => `<div class="crow ${cls}">${xs.join('')}</div>`, cols = [...Array(w).keys()].reverse()
  return `<div class="card col">${row(cols.map(c => `<span>${b.carries.includes(c) ? cell('c' + c) : ''}</span>`), 'carry')}
    ${row([...A].map(x => `<span>${x.trim()}</span>`))}${row([...B].map((x, i) => `<span>${i === 0 ? b.op : x.trim()}</span>`))}<div class="rule"></div>
    ${row(cols.map(c => `<span>${cell('d' + c)}</span>`))}</div>`
}
const lastOf = type => { for (let j = Math.min(Q.i, Q.flow.length - 1); j >= 0; j--) if (Q.flow[j].type === type) return j; return Q.flow.findIndex(b => b.type === type) }
const built = () => { const bi = lastOf('build'), r = Q.rec[bi]; return !r ? [] : r.expr || (r.i != null ? toTokens(curItem().flow[bi].choices[r.i]) : []) }
const chainFinal = () => { const r = Q.rec[fi('chain')]; if (!r) return null; let t = stripParens(curItem().flow[fi('chain')].start || built()); for (const L of r.lines) t = reduceAt(t, L.k, L.v); return t.length === 1 ? t[0] : null }
/** 这一行只剩一个能算的符号（其他的被括号挡着），就直接选上，出填写的框 */
function autoOp() { const L = Q.lines.at(-1), ks = L.t.flatMap((x, k) => canTap(L.t, k) ? [k] : []); Q.op = ks.length === 1 ? ks[0] : null }
function save(x) { Q.rec[Q.i] = { ...(Q.rec[Q.i] || {}), ...x }; if (Q.edits) delete Q.edits[Q.i] }
const circleWait = () => Q && !Q.demo ? Math.max(0, Math.ceil(((Q.rec[fi('circle')]?.cfb?.readyAt || 0) - now().getTime()) / 1000)) : 0
function next() { if (circleWait()) return; if (lastStep()) return submitQ(); Q.i++; enter() }
function submitQ(checked = false) {
  if (Q.demo) { Q = null; page = 'skills'; showToast('试过了！真正做题时，点亮着的徽章就能用。'); return }
  return waitQuestion('正在交卷，请稍等…', async q => {
    if (!checked && !q.checkReady) {
      const { reminder } = await api('/check-reminder', { item: q.id, ms: Date.now() - q.t0 })
      if (reminder) { q.checkPrompt = reminder; q.pointed = null; q.ticks = []; return }
      q.checkReady = true
    }
    q.checkPrompt = null
    const body = { item: q.id, ms: Date.now() - q.t0, steps: structuredClone(q.rec) }
    let res
    try { res = await api('/answer', body) } catch (e) {
      if (page !== 'q') throw e
      q.msg = e.message
      q.pending = '正在核对任务状态，请稍等…'; render()
      // 可能是旧页面重复交卷，或答卷已收下但响应丢失；先核对服务器状态。
      try { await refreshQuestion(q) } catch { q.msg += '。任务状态暂时没刷新成功，填写内容已保留，可以再试。' }
      return
    }
    V = res.view; q.t0 = Date.now()
    if (res.caught) { q.catch = res.caught; q.guard = null; q.mood = 'think'; strike('shy-encourage'); return }
    const d = res.fin
    setResult(q, d); q.menu = null; q.mood = d.ok ? 'hop' : 'think'; strike(d.ok ? 'proud' : 'shy-encourage'); sayPet(d.ok && d.key ? d.key : ''); sfx(d.ok ? 'happy' : d.c ? 'chirp' : 'sad')
    if (d.points?.length) cere = d.points.join('」「')
  })
}
function waitQuestion(text, fn) {
  if (!Q || busy || Q.pending) return
  storeDraft()
  const q = Q
  q.pending = text; q.msg = ''; render()
  return run(async () => { try { await fn(q) } finally { q.pending = '' } })
}
function setResult(q, fin) {
  q.fin = fin
  const r = fin.review
  if (r?.id !== q.reviewId) {
    const d = drafts()[q.id]
    const edit = r && d?.review?.id === r.id ? d.review : null
    q.reviewId = r?.id; q.reviewValue = edit?.value || ''; q.reviewRequest = edit?.request || null; q.reviewSolutionOpen = false
  }
  if (q.reviewRequest && (r?.status !== 'pending' || r.attempts > q.reviewRequest.attempts)) q.reviewRequest = null
}
async function refreshQuestion(q, keepMessage = false) {
  const view = await api('/state')
  if (Q !== q || page !== 'q') return
  V = view
  const g = groups().find(g => g.items.some(it => it.id === q.id)), it = g?.items.find(it => it.id === q.id)
  if (!it) {
    storeDraft(true); Q = null; page = V.allDone ? 'result' : 'quests'
    showToast('任务已经更新，回到任务列表看看。')
  } else if (it.done) {
    q.gid = g.id; q.flow = it.flow; setResult(q, it.done); if (!keepMessage || it.done.review?.status !== 'pending') q.msg = ''; q.menu = null
    storeDraft()
  } else if (q.fin || sigOf(it.flow) !== sigOf(q.flow)) {
    startQ(g, it); Q.msg = '题目已经更新，请按新题目继续。'
  }
}
function reviewAction(action) {
  const r = Q?.fin?.review
  if (!r) return
  if (action === 'check' && !String(Q.reviewValue || '').trim()) { sayPet(r.input.kind === 'choice' ? '先选一个需要检查的环节。' : '先填上这一处，再试试看。'); return }
  return waitQuestion(action === 'check' ? '正在核对这一处…' : '正在准备，请稍等…', async q => {
    let body = { item: q.id, review_id: r.id, action }
    if (action === 'check') {
      const value = String(q.reviewValue).trim()
      if (!q.reviewRequest || q.reviewRequest.value !== value) q.reviewRequest = { value, request_id: crypto.randomUUID(), attempts: r.attempts }
      body = { ...body, value, request_id: q.reviewRequest.request_id }; storeDraft()
    }
    let res
    try { res = await api('/review', body) } catch (e) {
      if (page !== 'q') throw e
      q.msg = e.message; q.pending = '正在核对复盘进度…'; render()
      try { await refreshQuestion(q, true) } catch { q.msg += '。填写内容已保留，可以再试。' }
      return
    }
    V = res.view; setResult(q, res.fin)
    if (action === 'solution') q.reviewSolutionOpen = true
    if (action === 'skip') QA.next()
    else if (res.fin.review?.status === 'done') { strike('proud'); sayPet(res.fin.review.kind === 'diagnose' ? '找到需要检查的地方了，下一题再自己试试。' : '这一处补好了，下一题再自己试试。'); sfx('happy') }
    else if (action === 'check') strike('think')
  })
}

// 题干：应用题按段显示（圈关键词时能点），其他题型一句话
function qText(mode) {
  const it = curItem()
  if (it.format === 'stat') {
    const tb = Q.flow[0], own = Q.rec[0]?.cells || Q.cells, q = step()?.t || ''
    return `${statTable(tb, own, false)}${q && step()?.type !== 'say' ? `<div class="bubble plain good">${esc(q)}</div>` : ''}`
  }
  if (it.segs) {
    const ci = fi('circle'), circ = new Set(Q.rec[ci]?.sel || []), last = it.segs.length - 1
    return `<div class="card q">${speaker()}${it.segs.map((s, i) => {
      const selectable = circleRole(s) !== 'ignore'
      let c = mode === 'pick' && selectable ? 'seg' : 'seg flat'
      const fb = Q.rec[ci]?.cfb
      if (mode === 'pick') { if (selectable && Q.sel.has(i)) c += ' on'; if (greyed(i)) c += ' grey'; if (i === it.qseg && (Q.sel.has(i) || Q.fx.ask)) c += ' ask' }
      else if (mode === 'review' && fb) c = 'seg fixed ' + ((fb.keys || []).includes(i) ? (circ.has(i) ? 'key' : fb.mustIdx?.includes(i) ? 'miss must' : fb.mustIdx ? '' : 'miss') : (fb.noise || []).includes(i) && circ.has(i) ? 'noise' : '')
      else if (circ.has(i) && (!fb || (fb.keys || []).includes(i))) c += ' on'
      if (Q.fx.trail && i === last) c += ' trail'
      return `<span class="${c}" ${mode === 'pick' && selectable && !greyed(i) ? `role="button" tabindex="0" data-a="seg" data-v="${i}"` : ''}>${esc(s.t)}</span>`
    }).join('')}</div>`
  }
  return it.text ? `<div class="card q">${speaker()}${esc(it.text)}</div>` : ''
}
const speaker = () => V.tuning.read_aloud ? '<button class="spk" data-a="read" aria-label="读题">🔊</button>' : ''
/** 统计记录：每一类后面是正字或 ✓；稳稳爪 2 级时在每个整的「正」下面标 5 */
const record = b => `<div class="card rec"><p class="dim">${esc(curItem().title)}，记录如下。</p>${b.cats.map((c, i) => `<div><b>${esc(c)}</b><span>${[...b.marks[i]].map(m => m === '正' && Q.fx.five ? '<i>正<sub>5</sub></i>' : esc(m)).join('')}</span></div>`).join('')}</div>`
function statTable(b, cells, live) {
  const n = b.cats.length, td = i => live ? `<td><button class="tc ${i === Q.pos ? 'cur' : ''} ${Q.fx.flash && (cells[i] ?? '') === '' ? 'bad' : ''}" data-a="tcell" data-v="${i}" aria-label="${i < n ? esc(b.cats[i]) : '合计'}">${esc(cells[i] ?? '')}</button></td>` : `<td><b>${esc(cells[i] ?? '')}</b></td>`
  return `<div class="card stab"><p class="dim">${esc(curItem().title)}统计表</p><table><tr><th>种类</th>${b.cats.map(c => `<th>${esc(c)}</th>`).join('')}<th>合计</th></tr><tr><th>${esc(b.head || '数量')}</th>${b.cats.map((_, i) => td(i)).join('')}${td(n)}</tr></table></div>`
}
const box = (v, cur = true, cls = '') => `<span class="box ${cur ? 'cur' : ''} ${cls}">${v === '' || v == null ? '&nbsp;' : esc(v)}</span>`
// ---------- 尺子和数表 ----------
const RW = 680, RP = 24         // 尺子图的宽度和左右留白（viewBox 单位）
/** 一把 cm 厘米的尺子。o.to：上面放一个物体，从 o.from 量到 o.to（毫米）；o.draw：让孩子拖红点画线段 */
function rulerSvg(cm, o = {}) {
  const u = (RW - 2 * RP) / (cm * 10), X = mm => +(RP + mm * u).toFixed(1)
  let ticks = '', nums = '', top = ''
  for (let m = 0; m <= cm * 10; m++) ticks += `<line class="rtick" x1="${X(m)}" y1="76" x2="${X(m)}" y2="${76 + (m % 10 === 0 ? 26 : m % 5 === 0 ? 18 : 11)}"/>`
  for (let c = 0; c <= cm; c++) nums += `<text class="rnum" x="${X(c * 10)}" y="124">${c}</text>`
  if (o.to != null) {
    const a = X(o.from || 0), z = X(o.to)
    top = (o.obj === 'pencil' ? `<polygon class="robj" points="${a},22 ${z - 22},22 ${z},38 ${z - 22},54 ${a},54"/><polygon class="rtip" points="${z - 22},22 ${z},38 ${z - 22},54"/>` : `<rect class="robj" x="${a}" y="22" width="${z - a}" height="32" rx="4"/>`)
      + `<line class="rguide" x1="${a}" y1="54" x2="${a}" y2="76"/><line class="rguide" x1="${z}" y1="54" x2="${z}" y2="76"/>`
  }
  if (o.draw) { const a = X(o.draw.from), z = X(o.draw.mm); top = `<line class="rguide" x1="${a}" y1="40" x2="${a}" y2="76"/><line id="dg" class="rguide" x1="${z}" y1="40" x2="${z}" y2="76"/><line id="dline" class="rline" x1="${a}" y1="40" x2="${z}" y2="40"/><circle class="rstart" cx="${a}" cy="40" r="8"/><circle id="dh" class="rhandle" cx="${z}" cy="40" r="17"/>` }
  return `<svg class="rsvg" viewBox="0 0 ${RW} 140" ${o.draw ? 'data-ruler="1"' : ''} role="img" aria-label="一把尺子"><rect class="rbody" x="${RP - 12}" y="70" width="${RW - 2 * RP + 24}" height="64" rx="8"/>${ticks}${nums}${top}</svg>`
}
// ---------- 间隔摆一摆、拆一拆分一分、两个钟面 ----------
// 贴纸先用占位图（kid/public/stickers/*.svg）；家长用 Antigravity 生成的透明贴纸到了以后换成 .webp，只改这一行
const stickerSrc = k => `/stickers/${k}.svg`
/** 间隔图：line 一条路、bridge 一座桥、square 正方形四周、ring 一圈。at：摆了东西的刻度；live 时每个刻度都能点 */
function gapSvg(f, at, live) {
  const on = new Set(at || []), N = gapTicks(f), sq = f.shape === 'square', ring = f.shape === 'ring', W = sq || ring ? 440 : 680, H = sq || ring ? 420 : f.sides === 2 ? 290 : 250
  let pts, size, deco = '', label = ''
  if (sq || ring) {
    const c = 210, r = 150
    pts = Array.from({ length: N }, (_, k) => {
      if (ring) { const t = k / N * 2 * Math.PI; return [W / 2 + r * Math.sin(t), c - r * Math.cos(t)] }
      const side = Math.floor(k / f.n), u = (k % f.n) / f.n, L = W / 2 - r, T = c - r, R = W / 2 + r, B = c + r
      return [[L + u * 2 * r, T], [R, T + u * 2 * r], [R - u * 2 * r, B], [L, B - u * 2 * r]][side]
    })
    size = Math.min(56, (ring ? 2 * Math.PI * r / N : 2 * r / f.n) * 0.85)
    deco = ring ? `<circle class="gp-bed" cx="${W / 2}" cy="${c}" r="${r - 22}"/><circle class="gp-path" cx="${W / 2}" cy="${c}" r="${r}"/>` : `<rect class="gp-bed" x="${W / 2 - r + 22}" y="${c - r + 22}" width="${2 * r - 44}" height="${2 * r - 44}" rx="8"/><rect class="gp-path" x="${W / 2 - r}" y="${c - r}" width="${2 * r}" height="${2 * r}"/>`
    label = ring ? `<text class="gp-t" x="${W / 2}" y="${c + 6}">一圈 ${esc(f.len)}</text>` : `<text class="gp-t" x="${W / 2}" y="${c - 4}">边长 ${esc(f.len)}</text><text class="gp-s" x="${W / 2}" y="${c + 26}">每隔 ${esc(f.every)}</text>`
  } else {
    const x0 = 44, x1 = W - 44, y = f.sides === 2 ? 170 : 130, step = (x1 - x0) / f.n
    pts = Array.from({ length: N }, (_, k) => [x0 + k * step, y])
    size = Math.min(60, step * 0.9)
    const bridge = f.shape === 'bridge'
    deco = (bridge ? `<rect class="gp-water" x="0" y="${y + 16}" width="${W}" height="${H - y - 16}"/><rect class="gp-deck" x="${x0 - 10}" y="${y}" width="${x1 - x0 + 20}" height="16" rx="4"/>` : `<rect class="gp-road" x="${x0 - 10}" y="${y}" width="${x1 - x0 + 20}" height="22" rx="6"/>`)
      + (f.sides === 2 ? `<line class="gp-far" x1="${x0}" y1="34" x2="${x1}" y2="34"/><text class="gp-s" x="${W / 2}" y="26">另一侧也要${bridge ? '立' : '摆'}，这里先摆近的这一侧</text>` : '')
      + `<path class="gp-dim" d="M${x0} ${y + 48}H${x1}M${x0} ${y + 40}v16M${x1} ${y + 40}v16"/><path class="gp-dim1" d="M${x0} ${y + 70}H${x0 + step}M${x0} ${y + 64}v12M${x0 + step} ${y + 64}v12"/>`
    label = `<text class="gp-t" x="${W / 2}" y="${y + 46}">${bridge ? '桥长' : '全长'} ${esc(f.len)}</text><text class="gp-s" x="${x0 + Math.max(step / 2, 40)}" y="${y + 96}">${esc(f.every)}</text>`
    // 桥上相邻两根都立好了，中间连上石栏
    if (bridge) for (let k = 0; k < f.n; k++) if (on.has(k) && on.has(k + 1)) deco += `<image href="${stickerSrc('rail')}" x="${pts[k][0]}" y="${y - size * 0.45}" width="${step}" height="${size * 0.45}" preserveAspectRatio="none"/>`
  }
  const spots = pts.map(([x, y], k) => {
    const pic = on.has(k) ? `<image href="${stickerSrc(f.item)}" x="${x - size / 2}" y="${(sq || ring) ? y - size / 2 : y - size}" width="${size}" height="${size}"/>` : `<circle class="gp-tick" cx="${x}" cy="${y}" r="7"/>`
    const hit = live ? `<rect class="gp-hit" x="${x - Math.max(size, 34) / 2}" y="${y - (sq || ring ? 34 : 74)}" width="${Math.max(size, 34)}" height="${sq || ring ? 68 : 100}" data-a="spot" data-v="${k}"/>` : ''
    return pic + hit
  }).join('')
  return `<svg class="gsvg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(GAP_ITEMS[f.item]?.n || '')}摆放图">${deco}${label}${spots}</svg>`
}
/** 钟面（只看）：h 时 m 分，时针跟着分钟走 */
function clockFace(h, m, title) {
  const p = (a, r) => [+(100 + r * Math.sin(a * Math.PI / 180)).toFixed(1), +(100 - r * Math.cos(a * Math.PI / 180)).toFixed(1)]
  const nums = Array.from({ length: 12 }, (_, i) => { const [x, y] = p((i + 1) * 30, 74); return `<text x="${x}" y="${y}">${i + 1}</text>` }).join('')
  const ticks = Array.from({ length: 60 }, (_, i) => { const [a, b] = p(i * 6, 94), [c, d] = p(i * 6, i % 5 ? 89 : 84); return `<line class="${i % 5 ? 'mt' : 'ht'}" x1="${a}" y1="${b}" x2="${c}" y2="${d}"/>` }).join('')
  const [hx, hy] = p((h % 12 + m / 60) * 30, 46), [mx, my] = p(m * 6, 72)
  return `<figure class="cface"><svg class="clock ro" viewBox="0 0 200 200" role="img" aria-label="${esc(title)}的钟面"><circle class="face" cx="100" cy="100" r="97"/>${ticks}${nums}<line class="hh" x1="100" y1="100" x2="${hx}" y2="${hy}"/><line class="mh" x1="100" y1="100" x2="${mx}" y2="${my}"/><circle cx="100" cy="100" r="4"/></svg><figcaption>${esc(title)}</figcaption></figure>`
}
/** 小方块：百（10×10 的板）、十（一根长条）、一（一个小块） */
const blk = (p, n, cls = '') => n > 0 ? `<span class="blks ${cls}">${Array.from({ length: n }, () => `<i class="blk-${p}"></i>`).join('')}</span>` : ''
const blkRow = x => `${blk('h', x.h)}${blk('t', x.t)}${blk('o', x.o)}` || '<span class="dim">空</span>'
function sharePlates(k, per, small) { return `<div class="plates ${small ? 'small' : ''}">${Array.from({ length: k }, (_, j) => `<div class="plate"><small>第 ${j + 1} 盘</small><div>${blkRow(per)}</div></div>`).join('')}</div>` }
/** 题目上方的图：尺子上放着物体，或者一排要数的数，或者摆好的间隔图、分好的盘子、两个钟面 */
const figure = f => f.kind === 'ruler' ? `<div class="card fig">${rulerSvg(f.cm, f)}</div>` : f.kind === 'nums' ? `<div class="card numfig">${f.nums.map(n => `<b>${esc(n)}</b>`).join('')}</div>`
  : f.kind === 'gap' ? `<div class="card fig">${gapSvg(f, Q.rec[fi('place')]?.at, false)}</div>`
  : f.kind === 'blocks' ? (r => r ? `<div class="card share">${sharePlates(f.k, r.per, true)}${(r.left.h || r.left.t || r.left.o) ? `<p class="dim">剩下：${blkRow(r.left)}</p>` : ''}</div>` : '')(Q.rec[fi('share')])
  : f.kind === 'clocks' ? `<div class="card clocks">${clockFace(f.a.h, f.a.m, f.labels[0])}<span class="carrow">→</span>${clockFace(f.b.h, f.b.m, f.labels[1])}</div>` : ''
const optLabel = o => `${o.svg ? `<span class="osvg">${o.svg}</span>` : ''}${o.t ? esc(o.t) : ''}`
function vStep() {
  const it = curItem(), b = step(), go = lastStep() ? '交卷' : '下一步'
  if (b.type === 'place') {
    const f = b.fig, q = GAP_ITEMS[f.item]?.q || '个'
    return `${qText()}<div class="card fig">${gapSvg(f, [...Q.sel], true)}</div><p class="dim">点刻度摆上${esc(GAP_ITEMS[f.item]?.n || '')}，再点一下拿掉。${f.sides === 2 ? '先摆近的这一侧。' : ''}已经摆了 ${Q.sel.size} ${q}。</p><button class="btn" data-a="stepgo" ${Q.sel.size ? '' : 'disabled'}>摆好了，${go === '交卷' ? '交卷' : '去填空'}</button>`
  }
  if (b.type === 'share') {
    const S = Q.sh, P = { h: '百', t: '十', o: '一' }, done = !S.pile.h && !S.pile.t && S.pile.o < b.k
    const ctl = p => S.pile[p] ? `<div class="sh-row"><div class="sh-pile">${blk(p, S.pile[p], 'big')}<b>${S.pile[p]} 个${P[p]}</b></div><div class="sh-btns"><button data-a="deal" data-v="${p}">每盘分 1 个${P[p]}</button>${p !== 'o' ? `<button data-a="brk" data-v="${p}">拆开 1 个${P[p]}</button>` : ''}</div></div>` : ''
    return `${qText()}<div class="card share"><p class="dim">还没分的：</p>${['h', 't', 'o'].map(ctl).join('') || '<p>都分完了。</p>'}</div>
      <div class="card share">${sharePlates(b.k, S.per)}</div>
      <p class="dim">从百开始分：够每盘 1 个就分；不够了，就把它拆开（1 个百拆成 10 个十，1 个十拆成 10 个一）接着分。<button class="link" data-a="sreset">重来</button></p>
      <button class="btn" data-a="stepgo" ${S.per.h || S.per.t || S.per.o ? '' : 'disabled'}>${done ? '分好了' : '先这样'}，${go === '交卷' ? '交卷' : '去填空'}</button>`
  }
  if (b.type === 'draw') return `${qText()}<div class="card fig">${rulerSvg(b.cm, { draw: { from: b.from, mm: Q.mm } })}<div class="mmbtns"><button data-a="mm" data-v="-10">« 1 厘米</button><button data-a="mm" data-v="-1">‹ 1 毫米</button><button data-a="mm" data-v="1">1 毫米 ›</button><button data-a="mm" data-v="10">1 厘米 »</button></div></div><p class="dim">拖一拖红点，或者用按钮一点一点调，调到你要画到的刻度。</p><button class="btn" data-a="stepgo" ${Q.mm > b.from ? '' : 'disabled'}>${go}</button>`
  if (b.type === 'choose') {
    const pic = b.svg ? `<div class="card fig">${b.svg}</div>` : '', hasSvgOpt = b.opts.some(o => o.svg)
    const isLong = !hasSvgOpt && !b.stem && b.opts.some(o => (o.t || '').length > 10)
    const lay = b.stem ? 'sym' : hasSvgOpt ? 'gopts' : isLong ? 'lopts' : b.opts.length === 4 ? 'qopts' : ''
    if (b.mode === 'multi') return `${qText()}${pic}<div class="opts copts ${lay}">${b.opts.map((o, i) => `<button class="${Q.sel.has(i) ? 'on' : ''}" data-a="tog" data-v="${i}" aria-pressed="${Q.sel.has(i)}">${optLabel(o)}</button>`).join('')}</div><p class="dim">可以选好几个，再点一下就取消。</p><button class="btn" data-a="stepgo" ${Q.sel.size ? '' : 'disabled'}>${go}</button>`
    return `${qText()}${b.stem ? `<div class="card q big cmp"><span>${esc(b.stem.l)}</span><i>○</i><span>${esc(b.stem.r)}</span></div>` : ''}${pic}<div class="opts copts ${lay}">${b.opts.map((o, i) => `<button data-a="pickgo" data-v="${i}">${optLabel(o)}</button>`).join('')}</div>`
  }
  if (b.type === 'bins') {
    const chip = (j, cls, a) => `<button class="nchip ${cls}" data-a="${a}" data-v="${j}">${esc(b.nums[j])}</button>`, pool = b.nums.flatMap((_, j) => Q.put[j] < 0 ? [chip(j, Q.hold === j ? 'sel' : '', 'bn')] : [])
    return `${qText()}<div class="card pool"><div class="chips">${pool.join('') || '<span class="dim">都放好了，再看一遍就交卷。</span>'}</div></div>
      <div class="bins">${b.bins.map((t, k) => `<div class="bin ${Q.hold != null ? 'ready' : ''}" data-a="bb" data-v="${k}"><h4>${esc(t)}</h4><div class="chips">${b.nums.flatMap((_, j) => Q.put[j] === k ? [chip(j, 'in', 'bx')] : []).join('')}</div></div>`).join('')}</div>
      <p class="dim">先点一个数，再点它该放的那一栏。放错了，点一下这个数就能拿回来。栏的两头也算在这一栏里。</p><button class="btn" data-a="stepgo">${go}</button>`
  }
  if (b.type === 'column' && b.op === '÷') return `<div class="card q">用竖式计算 ${b.a} ÷ ${b.b}。</div><p class="dim">从最高位除起，商写在上面；一位不够除，商就写 0。下面一行写乘积，一行写减下来的数和落下来的一位。</p>${divGrid(b)}${pad(null, go, 'stepgo')}`
  if (b.type === 'check') {
    const tpl = { mul: '□ × □ + □ = □', back: it.op === '+' ? '□ − □ = □' : '□ + □ = □', estimate: `□ × ${b.b} ≈ □` }[b.kind], parts = tpl.split('□')
    return `<div class="bubble plain good">验算一下：${b.kind === 'mul' ? '商 × 除数 + 余数，应该等于被除数（没有余数就填 0）' : b.kind === 'back' ? (it.op === '+' ? '和 − 一个加数 = 另一个加数' : '差 + 减数 = 被减数') : `把 ${b.a} 看成接近它的整十或整百数，估一估`}</div>
      <div class="card"><div class="ans big2">${parts.map((x, j) => esc(x) + (j < parts.length - 1 ? `<button class="bx" data-a="blank" data-v="${j}">${box(Q.vals[j], Q.cur === j)}</button>` : '')).join('')}</div></div>${pad(null, go, 'stepgo')}`
  }
  if (b.type === 'column') return `<div class="card q">用竖式计算 ${b.a} ${b.op} ${b.b}。</div><p class="dim">从个位算起。${b.op === '−' ? '退位' : '进位'}写在上面的小格里，没有就空着。点格子可以改。</p>${colGrid(b)}${pad(null, go, 'stepgo')}`
  if (b.type === 'table') return `${record(b)}${statTable(b, Q.cells, true)}<p class="dim">点一个格子再填数，合计也要填。</p>${pad(null, go, 'stepgo')}`
  if (b.type === 'pickcat') return `${qText()}<div class="opts">${b.opts.map((o, i) => `<button data-a="pickgo" data-v="${i}">${esc(o)}</button>`).join('')}</div>`
  if (b.type === 'tapnum') {
    const order = b.nums.map((_, i) => i); if (Q.fx.sorted) order.sort((x, y) => b.nums[x] - b.nums[y])
    const slot = Q.unit ? `<button class="uchip" data-a="unit" data-v="">${esc(Q.unit)}</button>` : V.tuning.unit_hint ? '<span class="uslot" aria-label="空着的单位格"></span>' : ''
    return `${it.segs ? qText() : `<div class="card q">${esc(b.text)}</div>`}<div class="card nums">${order.map(i => `<button class="${Q.sel.has(i) ? 'on' : ''}" data-a="seg" data-v="${i}">${b.nums[i]}</button>`).join('')}</div>
      <div class="card"><div class="ans">${esc(b.ask)} ${box(Q.input)} ${slot}</div></div>${pad(b.units, go, 'stepgo')}`
  }
  if (b.type === 'fill') {
    const r = fi('range'), spot = fi('spot')
    if (it.format === 'fix') return `<div class="card"><div class="line">${esc(curItem().flow[spot].text)}</div>${curItem().flow[spot].shown.map((t, i) => `<div class="frow ${i === Q.rec[spot]?.i ? 'bad' : ''}">${esc(t)}</div>`).join('')}<div class="line">正确的得数 ＝ ${box(Q.input)}</div></div>${pad(null, go, 'stepgo')}`
    if (b.rem) return `<div class="card q big">${esc(b.text)} ＝ <button class="bx" data-a="blank" data-v="0">${box(Q.vals[0], Q.cur === 0)}</button> …… <button class="bx" data-a="blank" data-v="1">${box(Q.vals[1], Q.cur === 1)}</button></div><p class="dim">左边填商，右边填余数。点格子可以换。</p>${pad(null, go, 'stepgo')}`
    return `<div class="card q big">${esc(b.text)} ＝ ${box(Q.input)}</div>${r >= 0 ? `<p class="dim">你估的是 ${esc(curItem().flow[r].opts[Q.rec[r]?.i] ?? '')}。现在算出准确的得数。</p>` : ''}${pad(null, go, 'stepgo')}`
  }
  if (b.type === 'first') return `<div class="card q big">${b.tokens.map((t, i) => /^[+−×÷]$/.test(t) ? `<button class="tok ${Q.pick === i ? 'on' : ''}" data-a="pick" data-v="${i}">${t}</button>` : `<span>${esc(t)}</span>`).join(' ')}</div><button class="btn" data-a="stepgo" ${Q.pick == null ? 'disabled' : ''}>就先算它</button>`
  if (b.type === 'clock') return `${qText()}${clock(b)}<button class="btn" data-a="stepgo" ${Q.zone == null ? 'disabled' : ''}>拨好了</button>`
  if (b.type === 'range') return `<div class="card q big">${esc(b.text)}</div><div class="opts">${b.opts.map((o, i) => `<button data-a="pickgo" data-v="${i}">${esc(o)}</button>`).join('')}</div>`
  if (b.type === 'spot') return `<div class="card"><div class="line">${esc(b.text)}</div>${b.shown.map((t, i) => `<button class="frow" data-a="pickgo" data-v="${i}">${esc(t)}</button>`).join('')}</div>`
  if (b.type === 'blanks') {
    let g = 0
    const rows = b.blanks.map(t => { const parts = t.split('□'), start = g; g += parts.length - 1
      return `<div class="mrow ${Q.cur >= start && Q.cur < g ? 'cur' : ''}">${parts.map((x, j) => esc(x) + (j < parts.length - 1 ? `<button class="bx ${Q.fx.flash && Q.vals[start + j] === '' ? 'bad' : ''}" data-a="blank" data-v="${start + j}">${box(Q.vals[start + j], Q.cur === start + j)}</button>` : '')).join('')}</div>` }).join('')
    return `${qText()}${b.fig ? figure(b.fig) : ''}<div class="card multi">${rows}</div><p class="dim">点一个空再填数。每个空都要填。</p>${pad(null, go, 'stepgo')}`
  }
  if (b.type === 'circle' && Q.rec[Q.i]?.cfb) {
    // 圈完马上点评：绿色是圈对的，橙色虚线是漏圈的，灰色划掉的是可以不圈的背景。点评过就定下来了，回到这一步只能看
    const fb = Q.rec[Q.i].cfb, wait = circleWait()
    return `${qText('review')}<div class="review ${fb.kw === 2 ? 'good' : ''}">${away() ? '' : `${faceHtml(fb.kw === 2 ? "proud" : "thinking", "circle-review")}`}<div><b>${away() ? '关键词点评：' : name() + '说：'}</b>${esc(cfbMsg(fb))}</div></div>
      <p class="dim">绿色是圈对的${fb.must?.length ? '，红色虚线是漏掉的最要紧的' : ''}${!fb.mustIdx && fb.missed?.length ? '，橙色虚线是还可以圈的' : ''}${fb.extra.length ? '，灰色划掉的是和算数没关系的' : ''}。</p>${fb.extra.length > 2 ? '<p class="dim">无关内容超过 2 处，本题无过程奖。</p>' : ''}<p class="dim">${fb.penalty ? `漏圈核心关键词，本题奖励扣 ${fb.penalty} 金币（最低为 0）。先看看红色标记。` : ''}</p><button class="btn" data-a="stepgo" data-circle-next ${wait ? 'disabled' : ''}>${wait ? `再看 ${wait} 秒` : '知道了，继续'}</button>`
  }
  if (b.type === 'circle') return `${qText('pick')}<p class="dim">${curItem().qseg != null ? '第一下先点题目问的是什么，' : ''}圈出决定怎么算、求什么的短语。背景读懂就好，再点一次可以取消。漏掉核心词时，先看 5 秒提示，再继续做题。</p><button class="btn" data-a="stepgo" ${Q.sel.size ? '' : 'disabled'}>圈好了，${Q.flow[Q.i + 1]?.type === 'build' ? '去列式' : '下一步'}</button>`
  if (b.type === 'goal') return `${qText()}<div class="opts">${b.opts.map((o, i) => `<button class="${i === Q.fx.strike ? 'struck' : ''}" data-a="pickgo" data-v="${i}" ${i === Q.fx.strike ? 'disabled' : ''}>${esc(o)}</button>`).join('')}</div>`
  if (b.type === 'build') {
    const gi = fi('goal'), head = b.head ? `<div class="bubble plain good">${esc(b.head + (gi >= 0 && !b.ms && Q.rec[gi]?.i != null ? `：求${it.flow[gi].opts[Q.rec[gi].i]}` : ''))}</div>` : gi >= 0 ? `<div class="bubble plain good">先求：${esc(it.flow[gi].opts[Q.rec[gi]?.i] ?? '')}</div>` : ''
    if (b.tier === 0) return `${qText()}${head}<p class="dim">选一个算式。选了直接进下一步，交卷后再看对不对。</p><div class="opts">${b.choices.map((o, i) => `<button data-a="pickgo" data-v="${i}">${esc(o)}</button>`).join('')}</div>`
    // 数字卡只写数，不注明是哪一类、哪一步、有没有圈过：每个数的意思让孩子自己记住
    const chips = b.chips.map((c, i) => `<button class="chip" data-a="chip" data-v="${i}" ${Q.expr.some(e => e.chip === i) ? 'disabled' : ''}>${b.stat || c.from != null ? esc(Number.isFinite(chipVal(b, i)) ? chipVal(b, i) : '？') : c.v}</button>`).join('')
    return `${qText()}${head}<div class="card"><div class="expr">${Q.expr.length ? esc(showExpr(Q.expr.map(e => e.x))) : '<span class="ph">点下面的数和符号拼算式</span>'}</div></div>
      <div class="chips">${chips}</div>
      <div class="ops">${['+', '−', '×', '÷', '(', ')'].map(o => `<button data-a="op" data-v="${o}">${o}</button>`).join('')}<button data-a="del" aria-label="退一格">⌫</button><button data-a="clr">清空</button></div>
      <button class="btn" data-a="stepgo" ${Q.expr.length ? '' : 'disabled'}>列好了</button>`
  }
  if (b.type === 'chain') {
    const rows = Q.lines.map((L, r) => {
      const live = r === Q.lines.length - 1
      return `<div class="line">${r ? '= ' : ''}${L.t.map((x, k) => {
        if (live && isOp(x)) return `<button class="op ${Q.fx.mark && k === nextOp(L.t) ? 'mark' : ''} ${Q.op === k ? 'used' : ''}" data-a="tapop" data-v="${k}" ${canTap(L.t, k) ? '' : 'disabled'}>${x}</button>`
        if (!live && k >= L.k - 1 && k <= L.k + 1) return `<span class="used">${x}</span>`
        return `<span>${x}</span>`
      }).join(' ')}</div>`
    }).join('')
    const L = Q.lines.at(-1), nl = Q.op == null ? '' : `<div class="line">= ${[...L.t.slice(0, Q.op - 1), '□', ...L.t.slice(Q.op + 2)].map(x => x === '□' ? box(Q.input) : `<span>${x}</span>`).join(' ')}</div>`
    return `${qText()}<div class="card">${rows}${nl}</div><p class="dim">算错了也不会被打断，交卷后一起看。</p>${pad(null, Q.op == null ? '先点符号' : '填好了', 'stepgo', Q.op == null)}`
  }
  if (b.type === 'say') {
    const slot = Q.unit ? `<button class="uchip" data-a="unit" data-v="">${esc(Q.unit)}</button>` : V.tuning.unit_hint ? '<span class="uslot" aria-label="空着的单位格"></span>' : ''
    const ex = built(), fin = ['stat', 'multistep'].includes(curItem().format) ? null : chainFinal()
    if (b.cells) {
      const parts = b.ask.split('□'), cell = j => `<button class="bx" data-a="blank" data-v="${j}">${box(Q.vals[j], Q.cur === j)}</button>${Q.units[j] ? `<span class="uchip">${esc(Q.units[j])}</span>` : V.tuning.unit_hint ? '<span class="uslot"></span>' : ''}`
      return `${qText()}${ex.length ? `<div class="card"><div class="expr">${esc(showExpr(ex))}</div></div>` : ''}<div class="card"><div class="ans">${parts.map((x, j) => esc(x) + (j < parts.length - 1 ? cell(j) : '')).join('')} ${esc(b.tail || '')}</div></div><p class="dim">点一格，填数，再点下面的单位。</p>${pad(b.units, go, 'stepgo')}`
    }
    return `${qText()}${ex.length ? `<div class="card"><div class="expr">${esc(showExpr(ex))}${fin != null ? ` ＝ ${fin}` : ''}</div></div>` : ''}<div class="card"><div class="ans">${esc(b.ask)} ${box(Q.input, true, Q.fx.flash && !Q.input ? 'bad' : '')} ${slot} ${esc(b.tail || '')}</div></div>${pad(b.units, go, 'stepgo')}`
  }
  return ''
}
// 陪伴条：小狗、它说的话、这一步用得上的本领徽章
function vDock() {
  const it = curItem(), b = Q.fin ? null : step(), sk = b ? SKILLS.filter(x => S().skill[x.k] > 0 && SKILL_AT[x.k].includes(b.type)) : []
  const f = Q.catch ? 'shy' : Q.fin ? (Q.fin.ok || Q.fin.review?.status === 'done' ? 'proud' : 'thinking') : Q.mood === 'think' ? 'thinking' : 'happy'
  const badges = sk.map(x => {
    const lv = S().skill[x.k], any = [1, 2, 3].some(L => L <= lv && canUse(x.k, L, b) === '')
    return `<button class="badge ${any ? 'can' : 'used'} ${Q.guard === x.k ? 'guard' : ''} ${Q.fire?.k === x.k ? 'fire' : ''}" data-a="menu" data-v="${x.k}" aria-label="${x.n} ${lv} 级"><img src="/pet/badge-${x.badge}.webp" alt=""><b>${x.n}</b><span class="dots">${[1, 2, 3].map(i => `<i class="${i <= lv ? 'f' : ''}"></i>`).join('')}</span>${Q.guard === x.k ? '<span class="shield">守护中</span>' : ''}</button>`
  }).join('')
  const said = Q.say || (away() ? '认真读题，一步一步来。做完这张题卡，小狗就旅行回来了。' : Q.fin?.review ? (Q.fin.review.status === 'pending' ? '只把这一处补完整，不用重做整道题。' : '下一题，再自己试试看。') : Q.fin ? (Q.fin.ok ? '做对啦！' : Q.fin.c ? '大部分都做对了，就差一点！看看哪里不一样。' : '没关系，看看正确做法。') : '我陪着你。')
  return `<div class="dock ${away() ? 'pet-away' : ''}">${away() ? '' : `<span class="dog ${activeMotion() && !['idle', 'think', 'proud', 'shy-encourage'].includes(activeMotion().action) ? 'motion-body-dock' : ''}">${faceHtml(f, "dock")}</span>`}<div class="say ${Q.sk}">${esc(said)}</div><div class="badges">${badges}</div></div>${it ? '' : ''}`
}
const LV = ['', '提醒', '帮忙', '守护']
const GUARD = { 审题: '题目里的条件用错', 概念不清: '先算错了顺序', 计算失误: '算错了数', 格式规范: '答句单位没写对', 漏题: '有空着的就交', 策略缺失: '先求的东西选错' }
const HELP2 = { 审题: '把一句用不上的话变灰', 概念不清: '给先算的那块标 ①', 计算失误: '说出得数是几位数', 格式规范: '把答句读出声', 漏题: '陪你验算', 策略缺失: '划掉一个走不通的' }
const HELP1 = { 审题: '提醒先看它问什么', 概念不清: '提醒运算顺序的规矩', 计算失误: '提醒估一估', 格式规范: '提醒从头读一遍答句', 漏题: '看看还有几个空着', 策略缺失: '告诉你这题要走几步' }
/** 这一级现在能不能用：'' 能用，否则是原因 */
function canUse(k, L, b) {
  if (L === 2 && !SKILL_L2[k].includes(b.type)) return '这一步用不上'
  if (L === 3 && (Q.guard || Q.caught)) return Q.guard === k ? '正在守着这道题' : '这题已经有本领守着了'
  if (!Q.demo && (V.uses?.[k]?.[L] ?? 0) <= 0) return `${L === 3 ? '这周' : '今天'}的次数用完了`
  return ''
}
function vMenu() {
  const k = Q.menu, x = SKILLS.find(s => s.k === k), b = step()
  const rows = [1, 2, 3].filter(L => L <= S().skill[k]).map(L => {
    const why = canUse(k, L, b), d = L === 1 ? HELP1[k] : L === 2 ? HELP2[k] : `守着这道题：交卷时如果${GUARD[k]}，先拦下让你改`
    return `<button class="opt pw" data-a="use" data-v="${k}:${L}" ${why ? 'disabled' : ''}><span class="ic lv">${L}</span><span><b>${L} 级 · ${LV[L]}</b><small>${esc(why && why !== `${L === 3 ? '这周' : '今天'}的次数用完了` ? why : d)}</small></span><span class="r">${L === 3 ? '这周' : '今天'}剩 ${Math.max(0, V.uses?.[k]?.[L] ?? 0)}</span></button>`
  }).join('')
  return `<div class="sheet" data-a="shut"><div><h2><img class="hb" src="/pet/badge-${x.badge}.webp" alt="">请${x.n}帮什么？</h2>${rows}<p class="dim">${L2note()}</p><button class="btn alt" data-a="shut">先不用了</button></div></div>`
}
const L2note = () => '用了 2 级帮忙，这题就没有过程奖；3 级守护没用上，次数会退回。'
async function useSkill(k, L) {
  const it = curItem(), b = step(), sk = SKILLS.find(x => x.k === k)
  const r = Q.demo ? { fx: { k, L, ...it.hide } } : await api('/act', { kind: 'skill', k, L, item: it.id, step: Q.i })
  if (r.view) V = r.view
  Q.menu = null
  if (!r.fx) { if (r.msg) sayPet(r.msg); return }
  const skillMotion = { 审题: 'sniff', 概念不清: 'carry-object', 计算失误: 'shake', 格式规范: 'wag', 漏题: 'walk', 策略缺失: 'present-find' }
  strike(L === 3 ? 'shake' : skillMotion[k], '', k === '概念不清' ? 'blocks' : k === '策略缺失' ? 'map' : '')
  const fx = r.fx, L1 = {
    审题: { pickcat: '（嗅嗅）看清楚问的是最多还是最少。', tapnum: '（嗅嗅）看清楚条件：「超过」包不包括它本身？', circle: '（嗅嗅）先看最后一句，它问的是什么？我在下面留了一串脚印。', build: '（嗅嗅）看清楚题目问的是什么，要用的数都在题目里。', goal: '（嗅嗅）想想问题问的是什么，要知道它，先得知道什么？' },
    概念不清: '有括号先算括号里的；没括号先算乘除，再算加减。',
    计算失误: { column: '每算完一位，想想要不要往前进位（减法看要不要退位）。', table: '一个「正」是 5。先数整的正，再数零头。', range: '先看最高位，大概是几百、几十？', blanks: '每个空算完，再对一遍。', default: '交之前估一估：得数大概几位数？和你写的对得上吗？' },
    格式规范: '写完了从头读一遍答句，看看有没有落下什么。',
    策略缺失: '（拿出小地图）这题要走两步：先求一个中间的数，再求问题问的。',
  }
  if (L === 3) { Q.guard = k; sayPet(`${sk.n}守着这道题。交卷时如果${GUARD[k]}，它会先拦下来。`, 'skill') }
  if (L === 1) {
    if (k === '审题' && b.type === 'circle') Q.fx.trail = true
    if (k === '漏题') { const n = b.type === 'column' ? Q.seq.filter(x => x[0] === 'd' && Q.cells[x] == null).length : b.type === 'blanks' ? Q.vals.filter(v => v === '').length : b.type === 'table' ? Q.cells.filter(v => v === '').length : (Q.input ? 0 : 1) + (Q.unit ? 0 : 1); Q.fx.flash = true; sayPet(n ? `（巡逻绕一圈）还有 ${n} 个格子空着。` : '（巡逻绕一圈）每个格子都填了。', 'skill') }
    else { const t = L1[k], line = typeof t === 'string' ? t : t[b.type] || t.default || ''; sayPet(fx.hint ? `${line} ${fx.hint}` : line, 'skill') }
  }
  if (L === 2) {
    if (k === '审题') { Q.fx.grey = [fx.grey].flat(); Q.fx.grey.forEach(i => Q.sel.delete(i)); sayPet('（嗅嗅）变灰的这句和算数没关系，不用管它。', 'skill') }
    if (k === '概念不清') { Q.fx.mark = true; sayPet('先算标着 ① 的那块。', 'skill') }
    if (k === '计算失误') {
      if (b.type === 'column') { Q.fx.paws = fx.paws; sayPet('亮着爪印的小格要写进位（或退位）。', 'skill') }
      else if (b.type === 'table') { Q.fx.five = true; sayPet('每个整的「正」下面都标了 5，零头自己数。', 'skill') }
      else if (b.type === 'chain') { const L = Q.lines.at(-1), j = nextOp(L.t); sayPet(`（爪子比一比）这一行先算的那块，得数是 ${String(calcOp(L.t[j - 1], L.t[j], L.t[j + 1])).length} 位数。`, 'skill') }
      else sayPet(`（爪子比一比）得数是 ${fx.digits} 位数。`, 'skill')
    }
    if (k === '格式规范') {
      const text = `${b.ask} ${Q.input || '……'} ${Q.unit || '……'} ${b.tail || ''}`
      try { const u = new SpeechSynthesisUtterance(text.replace(/……/g, '，嗯，')); u.lang = 'zh-CN'; speechSynthesis.cancel(); speechSynthesis.speak(u) } catch { /* 不支持朗读就只显示文字 */ }
      sayPet(`（读出声）「${text}」${Q.unit ? '' : '……读到最后好像停住了？'}`, 'skill')
    }
    if (k === '漏题' && b.type === 'column') sayPet(`（巡逻陪你估一估）${fx.est}`, 'skill')
    else if (k === '漏题') { if (b.type === 'tapnum') Q.fx.sorted = true; sayPet(b.type === 'say' ? '验算：把答句里的得数代回题目想一想，说得通吗？' : b.type === 'table' ? '验算：把各类加起来，和合计对一对。' : b.type === 'tapnum' ? '我把数从小到大排好了，你再找。' : '验算：每个空填好后，从头到尾再算一遍。', 'skill') }
    if (k === '策略缺失') { Q.fx.strike = fx.strike; sayPet('（探路跑了一圈）这条路走不通，我先帮你划掉。', 'skill') }
  }
  Q.fire = { k, text: `${sk.n} ${L} 级 · ${LV[L]}` }
}
function vCatch() {
  const c = Q.catch, x = SKILLS.find(s => s.k === c.k)
  return `<div class="sheet"><div class="catch"><img class="big" src="/pet/badge-${x.badge}.webp" alt=""><h2>${x.n}接住了！</h2><div class="motion-stage compact">${petHtml({ slot: "guard" })}</div><p>${esc(c.msg)}。</p><p class="dim">回去改这一步再交。这次金币照给，但不算第一次就做对。</p><button class="btn" data-a="fix">回去改</button></div></div>`
}
const HABIT = { 审题: '圈得刚刚好', 格式规范: '单位第一次就写对', 概念不清: '先算的顺序都对', 计算失误: '每一步都算对了', 策略缺失: '先求什么找对了' }
function reviewSolution(r) {
  return r.solution ? `<details class="result-details review-solution" ${Q.reviewSolutionOpen ? 'open' : ''}><summary>完整做法</summary><div class="right">${r.solution.map(esc).join('<br>')}</div></details>`
    : '<button class="review-link" data-a="reviewhelp" data-v="solution">需要时，再看完整做法</button>'
}
function vShortReview(g) {
  const d = Q.fin, r = d.review, pending = r.status === 'pending', value = Q.reviewValue || ''
  const next = `<button class="btn" data-a="next">${g.items.some(x => !x.done) ? '下一题' : V.allDone ? '看今天的成绩' : '回到任务'}</button>`
  const table = r.table ? `<div class="review-table">${r.table.cats.map((cat, i) => `<div><span>${esc(cat)}</span><b>${esc(r.table.vals[i])}</b></div>`).join('')}</div>` : ''
  const keep = `<div class="review-keep"><i>✓</i><div><b>${esc(r.keep)}</b>${r.expression ? `<p>${esc(r.expression)}</p>` : ''}</div></div>`
  const original = `<p class="review-original">你原来写的：<b>${esc(r.original)}</b></p>`
  const unit = r.input.kind === 'unit', choice = r.input.kind === 'choice'
  const keyboard = choice ? `<div class="review-choices">${r.input.choices.map(v => `<button class="btn alt ${value === v ? 'on' : ''}" data-a="reviewkey" data-v="${esc(v)}" aria-pressed="${value === v}">${esc(v)}</button>`).join('')}</div>` : unit ? `<div class="review-units">${(r.input.units || []).map(u => `<button data-a="reviewkey" data-v="${esc(u)}" class="${value === u ? 'on' : ''}" aria-pressed="${value === u}">${esc(u)}</button>`).join('')}</div>`
    : `<div class="pad review-pad">${[1, 2, 3, '⌫', 4, 5, 6, '清空', 7, 8, 9, 0].map(k => `<button data-a="reviewkey" data-v="${k}">${k}</button>`).join('')}</div>`
  const work = pending ? `<section class="card review-task"><h2>${esc(r.title)}</h2>${r.note ? `<p class="dim">${esc(r.note)}</p>` : ''}${r.prompt && r.prompt !== r.title ? `<p class="review-prompt">${esc(r.prompt)}</p>` : ''}
    ${r.hint ? `<div class="review-guidance"><b>给你一个提醒</b><p>${esc(r.hint)}</p></div>` : ''}
    ${r.demo ? `<div class="review-guidance demo"><b>${esc(r.demo.title)}</b><p>${esc(r.demo.text)}</p></div>` : ''}
    ${choice ? '' : `<label class="review-answer">${esc(r.input.prefix || '')}<input id="review-value" class="box" aria-label="${unit ? '订正后的单位' : '重新填写的得数'}" value="${esc(value)}" placeholder="${unit ? '单位' : '得数'}" ${unit ? '' : 'inputmode="numeric" pattern="[0-9]*"'} maxlength="5" autocomplete="off">${esc(r.input.suffix || '')}</label>`}${keyboard}
    ${r.message ? `<div class="review-feedback" role="status">${esc(r.message)}</div>` : ''}
    ${r.canDemo ? '<button class="btn alt review-demo" data-a="reviewhelp" data-v="demo">看一个示范</button>' : ''}
    <button class="btn" data-a="reviewcheck" ${value.trim() ? '' : 'disabled'}>${choice ? '我选好了' : '我填好了'}</button>
    <div class="review-actions"><button data-a="reviewhelp" data-v="hint">给我一点提示</button><button data-a="reviewhelp" data-v="skip">先做下一题 ›</button></div>${reviewSolution(r)}</section>`
    : `<section class="card review-complete">${faceHtml(r.status === 'done' ? 'proud' : 'happy', "review-complete")}<h2>${r.status === 'done' ? (choice ? '找到要检查的环节了！' : '这一处，补好啦！') : '这题先放一放'}</h2><p class="dim">${esc(r.message || (r.status === 'done' ? '下一题，再自己试试看。' : '接着做下一题，过些时候再来试试。'))}</p>${r.reward ? `<p class="review-reward">复盘识别 ＋${r.reward} 金币${r.outcome === 'independent' ? '' : ' · 在帮助后完成'}</p>` : ''}${r.corrected ? `<div class="review-corrected"><small>这次订正</small><b>${esc(r.corrected)}</b></div>` : ''}${next}${reviewSolution(r)}</section>`
  // 短复盘只用服务器给出的安全提示，不能先把旧判分里的正确答案摊开。
  return `${r.question ? `<div class="card q review-question">${esc(r.question)}</div>` : ''}<div class="verdict review-verdict"><b>${pending ? (choice ? '先找到这一处' : '只改这一处') : '这一题，收个尾'}</b></div>${keep}${table}${original}${work}<details class="result-details"><summary>本题奖励与过程记录</summary><p>本题奖励 ＋${d.c || 0}</p>${d.keywordPenalty ? `<p>核心关键词漏圈扣 ${d.keywordPenalty} 金币。</p>` : ''}${d.processDenied ? '<p>无关内容圈得较多，本题没有过程奖。</p>' : ''}</details>`
}
function vQResult(g) {
  if (Q.fin.review) return vShortReview(g)
  const d = Q.fin, more = g.items.some(x => !x.done), b = d.boss, mark = { y: '✓', n: '✗', h: '!' }
  const sk = cat => { const x = SKILLS.find(s => s.k === cat); return x && S().skill[cat] ? `<small class="dim"> · ${x.n}管这个</small>` : '' }
  const it = curItem(), lab = h => it.format === 'stat' ? { 审题: '看清了问的是什么', 计算失误: '统计表填对了' }[h] || HABIT[h] : it.format === 'data' ? { 审题: '条件看清楚了' }[h] || HABIT[h] : HABIT[h]
  const habits = (d.habits || []).filter(h => lab(h)).map(h => `<span class="cond ok">${lab(h)}</span>`).join('')
  const extra = [...(d.help || []).map(h => `<div class="h"><i>★</i><span>本领帮了你 · ${esc(h)}</span></div>`),
    ...(d.caught ? [`<div class="h"><i>◆</i><span>被${esc(d.caught.n)}接住了一次（不算第一次就做对，金币照给）</span></div>`] : []),
    ...(d.refund ? [`<div class="y"><i>↺</i><span>${esc(d.refund)}守着这题，没用上，这周的守护次数退回去了</span></div>`] : [])].join('')
  const ask = d.ask && !d.ask.done ? `<section class="card review-task explain-ask"><h2>${esc(d.ask.q)}</h2><div class="opts copts">${d.ask.opts.map(o => `<button data-a="explain" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div><p class="dim">选一个，选对 ＋1 金币。也可以直接做下一题。</p></section>` : ''
  const said = d.ask?.done ? `<div class="bubble plain ${d.ask.done.right ? 'good' : ''}">${d.ask.done.right ? '说对了！＋1 金币。' : `你选的是「${esc(d.ask.done.pick)}」。`}${esc(d.key || '')}</div>` : d.key ? `<div class="bubble plain good">${esc(d.key)}</div>` : ''
  return `<div class="verdict"><b>${d.ok ? '做对了！' : '这一题，看看哪里不一样'}</b></div>
    ${d.redo === 'ok' ? '<div class="bubble plain good">复习成功！昨天错过的这类题，今天做对了。</div>' : d.redo === 'again' ? '<div class="bubble plain">这类题昨天也错过。看看正确做法，过两天它还会再来。</div>' : ''}
    ${ask}${said}
    ${habits ? `<div class="conds">${habits}</div>` : ''}
    <div class="card items">${(d.items || []).map(x => `<div class="${x.good}"><i>${mark[x.good]}</i><span>${esc(x.msg)}${x.good !== 'y' ? sk(x.cat) : ''}</span></div>`).join('')}${extra}</div>
    ${d.ok ? '' : `<details class="result-details" ${d.rightSvg || d.stemSvg ? 'open' : ''}><summary>完整做法</summary><div class="right">${d.stemSvg || d.rightSvg ? `<div class="sol-figs">${d.stemSvg ? `<div class="sol-fig"><small>原图</small>${d.stemSvg}</div>` : ''}${d.rightSvg ? `<div class="sol-fig"><small>正确图形</small>${d.rightSvg}</div>` : ''}</div>` : ''}${d.lines.map(esc).join('<br>')}${d.explain ? `<br><span class="dim">${esc(d.explain)}</span>` : ''}</div></details>`}
    <details class="result-details"><summary>本题奖励与过程记录 · ＋${d.c || 0}</summary>
    ${d.processDenied ? `<p class="dim">圈了 ${d.extraKeywords} 处无关内容，超过 2 处，本题无过程奖。</p>` : ''}
    ${d.keywordPenalty ? `<p class="dim">核心关键词漏圈扣 ${d.keywordPenalty} 金币，本题实际少得 ${d.penaltyApplied} 金币，已计入上方奖励。</p>` : ''}
    <p class="dim">${d.ok ? [d.bonus ? '连续 5 题第一次就对，再加 5。' : '', d.l2 ? '用了 2 级帮忙，这题没有过程奖。' : d.pb ? `过程奖 ＋${d.pb} 已算在里面。` : '', d.patrol ? '今天没有急着答错的题，得到 1 个「巡逻」技能点。' : '', d.extra ? '加练的题金币减半。' : ''].join('') : (d.flash ? '太快啦，还没看清题。接下来几题我们慢慢来。' : (d.c ? `做对的部分给了 ${d.c} 金币，错的那一处看看正确做法。过两天它会换个样子再来。` : '这题没有做对的部分，所以没有金币。过两天它会换个样子再来。'))}</p>
    </details>${d.day ? `<div class="bubble plain">今天的任务做完了，${name()}已经陪你 ${d.day} 天。</div>` : ''}
    ${d.home ? `<div class="bubble plain good">${name()}旅行回来啦${d.home.card ? '，还带回一张明信片' : ''}！回小屋看看它。</div>` : ''}
    ${d.grew ? `<div class="bubble plain">${name()}长大了，现在是${STAGES[d.grew].n}！回小屋看看。</div>` : ''}
    ${d.wish ? `<div class="bubble plain">这周来满啦！可以去找爸爸妈妈兑换心愿：${esc(d.wish)}。</div>` : ''}
    ${b ? `<div class="bubble plain">${b.pass ? `打败怪兽，闯关成功！${b.n} 题答对 ${b.okN} 题，再得 ${b.coins} 金币${b.story ? `，解锁了故事书第 ${b.story} 页` : b.card ? `。这一章的故事读完了，${name()}带回一张明信片` : ''}。` : `闯关 ${b.n} 题答对 ${b.okN} 题，这次差一点。${challengeRetry()}`}</div>` : ''}
    ${!d.ok && d.walk ? '<button class="btn alt" data-a="walk">跟着正确做法再做一遍<small>不计金币，亲手做对一次</small></button>' : ''}
    ${b?.pass && b.story ? `<button class="btn" data-a="story" data-v="${b.story - 1}">看新故事</button>` : `<button class="btn" data-a="next">${more ? '下一题' : V.allDone ? '看今天的成绩' : '回到任务'}</button>`}`
}
/** 跟着做一遍：一步一个空，填对了才往下走，不计金币 */
function vWalk() {
  const W = Q.walk, st = Q.fin.walk[W.i]
  if (!st) return `<div class="verdict"><b>你亲手做对了一遍！</b></div><div class="right">${Q.fin.lines.map(esc).join('<br>')}</div><button class="btn" data-a="next">${groups().find(x => x.id === Q.gid)?.items.some(x => !x.done) ? '下一题' : '回到任务'}</button>`
  const done = Q.fin.walk.slice(0, W.i).map(x => `<div class="y"><i>✓</i><span>${esc(x.q.replace('□', x.a + (x.unit ? ' ' + x.unit : '')))}</span></div>`).join('')
  const slot = st.unit ? (W.unit ? `<button class="uchip" data-a="unit" data-v="">${esc(W.unit)}</button>` : '<span class="uslot"></span>') : ''
  const [l, r = ''] = st.q.split('□')
  return `<div class="bubble plain good">跟着正确做法再做一遍，不计金币。第 ${W.i + 1} / ${Q.fin.walk.length} 步</div><div class="right"><b>正确做法</b><br>${Q.fin.lines.map(esc).join('<br>')}</div>${done ? `<div class="card items">${done}</div>` : ''}
    <div class="card"><div class="ans">${esc(l)} ${box(W.input, true, W.bad ? 'bad' : '')} ${slot} ${esc(r)}</div></div>${pad(st.units || null, '填好了', 'walkgo')}`
}
/** 交卷前的检查：选择题太快时问一句；应用题先在题干里指出问句，再和自己的答句对一对；长度、统计两类逐条勾 */
function vCheck() {
  const R = Q.checkPrompt
  if (R.kind === 'rush') return `<section class="card review-task check-reminder"><h2>先别急</h2><p>${esc(R.text)}</p><button class="btn alt" data-a="checkback">再看一眼</button><button class="btn" data-a="checksend">确定，交卷</button></section>`
  if (R.pick && !Q.pointed) return `<section class="card review-task check-reminder"><h2>交卷前，指一指</h2><p>${esc(R.text)}</p><div class="opts">${R.pick.map(o => `<button data-a="checkpoint" data-v="${o.i}">${esc(o.t)}</button>`).join('')}</div><button class="btn alt" data-a="checkback">回去改</button></section>`
  if (R.pick) return `<section class="card review-task check-reminder"><h2>对一对</h2><div class="check-compare"><p><small>题目问</small><b>${esc(Q.pointed.ask)}</b></p><p><small>你的答句</small><b>${esc(myAnswer())}</b></p></div><p class="dim">最后一步求的是不是这个量？单位合适吗？</p>${Q.pointed.paid ? '<p class="review-reward">一下就找到了问句 ＋1 金币</p>' : ''}<button class="btn alt" data-a="checkback">回去改</button><button class="btn" data-a="checksend">对得上，交卷</button></section>`
  if (R.ticks) { const on = new Set(Q.ticks || []), all = R.ticks.every((_, j) => on.has(j)); return `<section class="card review-task check-reminder"><h2>交卷前，逐条勾一勾</h2><p>${esc(R.text)}</p><div class="opts copts">${R.ticks.map((t, j) => `<button class="${on.has(j) ? 'on' : ''}" data-a="checktick" data-v="${j}" aria-pressed="${on.has(j)}">${on.has(j) ? '✓ ' : ''}${esc(t)}</button>`).join('')}</div><button class="btn alt" data-a="checkback">回去改</button><button class="btn" data-a="checksend" ${all ? '' : 'disabled'}>${all ? '都核对过了，交卷' : '每一条核对过就点一下'}</button></section>` }
  return `<section class="card review-task check-reminder"><h2>交卷前，检查这一点</h2><p>${esc(R.text)}</p><button class="btn alt" data-a="checkback">回去检查</button><button class="btn" data-a="checksend">检查好了，交卷</button></section>`
}
/** 孩子自己写的答句（最后一个「写答句」步骤），对一对时摆在问句旁边 */
function myAnswer() {
  const j = Q.flow.map(b => b.type).lastIndexOf('say'), b = Q.flow[j], r = Q.rec[j]
  if (!b || !r) return '（还没写答句）'
  if (b.cells) { const parts = String(b.ask || '').split('□'); return parts.map((x, k) => x + (k < parts.length - 1 ? `${r.vs?.[k] ?? '?'}${r.units?.[k] ? ' ' + r.units[k] : ''}` : '')).join('') + (b.tail || '') }
  return `${b.ask || ''} ${r.v ?? '?'}${r.unit ? ' ' + r.unit : ''}${b.tail ? ' ' + b.tail : ''}`.trim()
}
function vQ() {
  const g = Q.demo ? { name: '试一试', items: [Q.demo] } : groups().find(x => x.id === Q.gid), it = curItem()
  const total = g.total ?? g.items.length, idx = g.items.indexOf(it) + 1 + Math.max(0, (g.completed || 0) - g.items.filter(x => x.done).length)
  // 做过的步骤可以点回去改，不扣分；回去改完再往后走，后面填过的还在
  const live = !Q.fin && !Q.catch && !Q.walk && !Q.cover
  const bar = Q.flow.length > 1 ? `<div class="stepbar">${live && Q.i > 0 ? '<button class="pill" data-a="backto" data-v="">‹ 上一步</button>' : ''}<div class="steps" style="grid-template-columns:repeat(${Q.flow.length},1fr)">${Q.flow.map((t, i) => live && i < Q.i ? `<button class="done" data-a="backto" data-v="${i}">${STEP_NAME[t.type]}</button>` : `<span class="${Q.fin || i < Q.i ? 'done' : i === Q.i ? 'now' : ''}">${STEP_NAME[t.type]}</span>`).join('')}</div></div>` : ''
  return `<div class="top qtop"><button class="back" data-a="go" data-v="quests" aria-label="回到任务">‹</button><h1>${esc(g.name)} ${idx}/${total}</h1>${!Q.demo && !Q.fin && !Q.catch && !Q.walk ? '<button class="pill scr" data-a="skip">跳过</button>' : ''}<button class="pill scr" data-a="scratch">草稿</button>${!Q.fin ? coin('最高 ' + (g.extra ? Math.ceil(it.max / 2) : it.max)) : ''}</div>
  <div class="body qbody">${Q.gid === 'friday' && !Q.demo ? vBoss() : ''}${Q.cover ? `<div class="cover">${away() ? '' : `${faceHtml("thinking", "question-cover")}`}<b style="font:400 30px var(--kid)">慢慢来</b><span>${away() ? '先把题目再读一遍，想一想条件。' : name() + '在帮你把题目再读一遍……'}</span></div>` : ''}${bar}${Q.walk ? vWalk() : Q.fin ? (!Q.fin.review && (it.segs || it.format === 'stat') ? qText() : '') + vQResult(g) : Q.checkPrompt ? vCheck() : vStep()}${Q.msg ? `<div class="note qerror" role="alert"><p>${esc(Q.msg)}</p><button class="btn alt" data-a="recover">刷新任务状态</button></div>` : ''}</div>
  ${vDock()}${Q.menu ? vMenu() : ''}${Q.scratch ? '<div class="scratch"><canvas id="scratch"></canvas><div class="duo"><button class="btn alt" data-a="sclear">擦干净</button><button class="btn" data-a="scratch">关上</button></div></div>' : ''}${Q.catch ? vCatch() : ''}${Q.pending ? `<div class="toast" role="status" aria-live="polite">${esc(Q.pending)}</div>` : ''}${Q.fire ? `<div class="toast fire"><img src="/pet/badge-${SKILLS.find(x => x.k === Q.fire.k).badge}.webp" alt="">${esc(Q.fire.text)}</div>` : ''}`
}
/** 草稿纸：随手写画，不保存、不判分 */
function initScratch() {
  const c = document.getElementById('scratch'); if (!c || c.dataset.on) return
  c.dataset.on = 1; c.width = c.clientWidth * 2; c.height = c.clientHeight * 2
  const g = c.getContext('2d'); g.lineWidth = 5; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#1d3327'
  let down = false
  const at = e => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * 2, (e.clientY - r.top) * 2] }
  c.addEventListener('pointerdown', e => { down = true; c.setPointerCapture(e.pointerId); g.beginPath(); g.moveTo(...at(e)) })
  c.addEventListener('pointermove', e => { if (down) { g.lineTo(...at(e)); g.stroke() } })
  c.addEventListener('pointerup', () => { down = false })
}
const QA = {
  scratch() { Q.scratch = !Q.scratch },
  backto(v) {
    if (!Q || Q.fin || Q.catch || Q.walk || Q.i === 0) return
    keepEdit()
    let j = v === '' || v == null ? Q.i - 1 : Math.min(+v, Q.i - 1)
    Q.menu = null
    // 自动跳过的步骤（比如列出来就是一个数的递等式）回去会马上往前走，再往前退一步
    do { Q.i = j; enter() } while (Q.i > j && --j >= 0)
    sayPet('回到这一步，改好了再往下走。')
  },
  sclear() { const c = document.getElementById('scratch'); c?.getContext('2d').clearRect(0, 0, c.width, c.height) },
  read() { const it = curItem(), t = it.segs ? it.segs.map(x => x.t).join('') : it.text || ''; try { const u = new SpeechSynthesisUtterance(t.replace(/×/g, '乘').replace(/÷/g, '除以').replace(/−/g, '减')); u.lang = 'zh-CN'; u.rate = 0.9; speechSynthesis.cancel(); speechSynthesis.speak(u) } catch { /* 不支持朗读 */ } },
  key(k) {
    if (page === 'login') { pin = k === '⌫' ? pin.slice(0, -1) : (pin + k).slice(0, adminMode ? 8 : 4); return }
    if (Q?.walk) { Q.walk.input = k === '⌫' ? Q.walk.input.slice(0, -1) : (Q.walk.input + k).slice(0, 5); Q.walk.bad = false; return }
    if (!Q || busy || Q.pending || Q.cover || Q.fin || Q.catch || circleWait()) return
    const b = step(), edit = v => k === '⌫' ? v.slice(0, -1) : (v + k).slice(0, 5)
    if (b.type === 'blanks' || b.type === 'check' || (b.type === 'fill' && b.rem) || (b.type === 'say' && b.cells)) { Q.vals[Q.cur] = edit(Q.vals[Q.cur]); return }
    if (b.type === 'chain' && Q.op == null) { sayPet('先点你要先算的那个符号。'); return }
    if (b.type === 'column') { const key = Q.seq[Q.pos]; if (k === '⌫') { delete Q.cells[key]; return } Q.cells[key] = String(k); const nx = Q.seq.findIndex((x, i) => i > Q.pos && Q.cells[x] == null); Q.pos = nx >= 0 ? nx : Math.min(Q.pos + 1, Q.seq.length - 1); return }
    if (b.type === 'table') { Q.cells[Q.pos] = (k === '⌫' ? Q.cells[Q.pos].slice(0, -1) : (Q.cells[Q.pos] + k).slice(0, 3)); return }
    if (['fill', 'chain', 'say', 'tapnum'].includes(b.type)) Q.input = edit(Q.input)
  },
  submit() {
    if (page !== 'login') return
    const name = adminMode ? 'admin' : (document.getElementById('login-name')?.value || loginName).trim()
    if (!name) { loginErr = '先写上你的名字。'; return }
    return run(async () => {
      try {
        const r = await api('/login', { name, pin }); loginErr = ''
        if (r.admin) { await loadAdmin(); admMsg = '' } else { loginName = r.name; ls.set('kid-user', r.name); V = await api('/state'); page = 'home'; chat() }
      } catch (e) { loginErr = e.message }
      pin = ''
    })
  },
  adminmode() { adminMode = !adminMode; pin = ''; loginErr = '' },
  logout() { return run(async () => { ops.stop(); await api('/logout', {}).catch(() => {}); V = null; Q = null; page = 'login'; loginName = ''; ls.set('kid-user', ''); ls.set('kid-pet', ''); ls.set('kid-draft', null); ls.set('kid-skip', null); pin = '' }) },
  admout() { return run(async () => { await api('/admin/logout', {}).catch(() => {}); ADM = null; ADS = null; ADT = null; adminMode = false; page = 'login' }) },
  admadd() { const name = document.getElementById('adm-name')?.value, p2 = document.getElementById('adm-pin')?.value; return run(async () => { try { const r = await api('/admin/users', { name, pin: p2 }); admMsg = `建好了：${r.user.name}`; await loadAdmin() } catch (e) { admMsg = e.message } }) },
  admedit(v) { const [id, k] = v.split(':'); admEdit = { id, k } },
  admcancel() { admEdit = null },
  admtest(id) { if (!id || ADT?.user.id === id) { ADT = null; return } return run(async () => { try { ADT = await api('/admin/stats?user=' + encodeURIComponent(id)) } catch (e) { admMsg = e.message } }) },
  admflag(id) { const u = ADM.find(x => x.id === id); return run(async () => { try { await api('/admin/users/' + id, { test: !u.test }); admMsg = `「${u.name}」${u.test ? '不再是' : '设成了'}测试账号。`; if (u.test) ADT = null; await loadAdmin() } catch (e) { admMsg = e.message } }) },
  admclock(v) { const id = ADT.user.id, d = v === 'reset' ? null : document.getElementById('adt-date')?.value; if (v !== 'reset' && !d) { admMsg = '先选一个日期。'; return } return run(async () => { try { await api('/admin/users/' + id, { clock: d }); admMsg = d ? `「${ADT.user.name}」的日期拨到了 ${d}。重新登录这个账号就能看到。` : `「${ADT.user.name}」回到真实的今天了。`; await loadAdmin(); ADT = await api('/admin/stats?user=' + id) } catch (e) { admMsg = e.message } }) },
  admpet() {
    const id = ADT.user.id, g = k => document.getElementById('adt-' + k)?.value ?? ''
    return run(async () => { try { await api('/admin/users/' + id, { tune: { coins: g('coins'), days: g('days'), jar: g('jar'), full: g('full'), mood: g('mood'), clean: g('clean'), pts: g('pts') } }); admMsg = `「${ADT.user.name}」的小狗参数改好了。`; ADT = await api('/admin/stats?user=' + id); await loadAdmin() } catch (e) { admMsg = e.message } })
  },
  admtoday(v) { const id = ADT.user.id, say = { done: '今天的题都记成做完了', redeal: '今天的题重新出了', sample: '加了一组题型样板（每种题型一道）', chal: '本周闯关重置了，周五到周日会重新出题' }[v]; return run(async () => { try { await api('/admin/users/' + id, { today: v }); admMsg = `「${ADT.user.name}」${say}。重新登录这个账号就能看到。`; ADT = await api('/admin/stats?user=' + id); await loadAdmin() } catch (e) { admMsg = e.message } }) },
  admwipe() { const id = ADT.user.id; if (!confirm(`清空「${ADT.user.name}」的存档？小狗、金币、记录都会重来。`)) return; return run(async () => { try { await api('/admin/users/' + id, { wipe: true }); admMsg = `「${ADT.user.name}」的存档清空了，下次登录重新认识小狗。`; ADT = await api('/admin/stats?user=' + id); await loadAdmin() } catch (e) { admMsg = e.message } }) },
  admstats(id) { return run(async () => { try { ADS = await api('/admin/stats?user=' + encodeURIComponent(id)); window.scrollTo(0, 0) } catch (e) { admMsg = e.message } }) },
  admback() { ADS = null },
  admsave() { const v = document.getElementById('adm-v')?.value, e = admEdit; return run(async () => { try { const r = await api('/admin/users/' + e.id, { [e.k]: v }); admMsg = { pin: `「${r.user.name}」的密码改好了，告诉孩子新密码。`, name: `用户名改成了：${r.user.name}`, kid: `「${r.user.name}」里孩子的名字改好了。`, pet: `「${r.user.name}」的小狗改名了，小屋的名字也跟着变。` }[e.k]; admEdit = null; await loadAdmin() } catch (er) { admMsg = er.message } }) },
  admpack() {
    const f = document.getElementById('adm-pack')?.files?.[0]
    if (!f) { admMsg = '先选一个题库包文件。'; return }
    return run(async () => { try { const r = await api('/admin/pack', { pack: JSON.parse(await f.text()) }); admMsg = `导入好了：${r.week} 的题库，${r.items} 道题，按每天都来做够 ${r.days} 天。${r.keys?.fixed ? `关键词标记自动校正了 ${r.keys.fixed} 处。` : ''}${r.keys?.warned ? `另有 ${r.keys.warned} 处标得可疑，回家长端运行 npm run kid keys 看。` : ''}`; await loadAdmin() } catch (e) { admMsg = e instanceof SyntaxError ? '这个文件不是题库文件（打不开）。' : e.message } })
  },
  admlog() {
    const u = document.getElementById('adm-lu')?.value, w = document.getElementById('adm-lw')?.value, name = ADM.find(x => x.id === u)?.name || u
    return run(async () => { try {
      const d = await api(`/admin/log?user=${encodeURIComponent(u)}&week=${encodeURIComponent(w)}`)
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(d)], { type: 'application/json' })); a.download = `log-${w}-${u}.json`; document.body.append(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(a.href) }, 1000)
      admMsg = `导出了「${name}」${w} 的答题记录（${d.log.length} 条，操作日志 ${(d.ops || []).reduce((n, b) => n + b.ev.length, 0)} 条事件，文件 log-${w}-${u}.json）。放进家长端的「孩子端题库」文件夹。`
    } catch (e) { admMsg = e.message } })
  },
  admoff(id) { const u = ADM.find(x => x.id === id); return run(async () => { try { await api('/admin/users/' + id, { off: !u.off }); admMsg = `「${u.name}」${u.off ? '启用' : '停用'}了。`; await loadAdmin() } catch (e) { admMsg = e.message } }) },
  stepgo() {
    if (!Q || busy || Q.pending || Q.cover || Q.fin || Q.catch || circleWait()) return
    const b = step()
    if (b.type === 'fill' && b.rem) { if (Q.vals.some(v => v === '')) return sayPet('商和余数都要填。'); save({ vs: Q.vals.map(Number) }); return next() }
    if (b.type === 'fill') { if (!Q.input) return sayPet('还没填得数呢。'); save({ v: Number(Q.input) }); return next() }
    if (b.type === 'first') { save({ i: Q.pick }); return next() }
    if (b.type === 'clock') { save({ zone: Q.zone }); return next() }
    if (b.type === 'draw') { if (!(Q.mm > b.from)) return sayPet('先把红点拖到你要画到的刻度上。'); save({ mm: Q.mm }); return next() }
    if (b.type === 'choose') { if (!Q.sel.size) return sayPet('至少要选一个。'); save({ sel: [...Q.sel] }); return next() }
    if (b.type === 'bins') { const left = Q.put.filter(x => x < 0).length; if (left && V.tuning.blank_hint) return sayPet(`还有 ${left} 个数没放进栏里，放完再交卷。`); save({ put: [...Q.put] }); return next() }
    if (b.type === 'place') { if (!Q.sel.size) return sayPet('先在刻度上摆一摆。'); save({ at: [...Q.sel].sort((x, y) => x - y) }); return next() }
    if (b.type === 'share') { const S = Q.sh; if (!S.per.h && !S.per.t && !S.per.o) return sayPet('先分一分。'); if (S.pile.h || S.pile.t || S.pile.o >= b.k) { if (!Q.shWarn) { Q.shWarn = true; return sayPet('还没分完哦。不够每盘 1 个的，拆开再分。真的分好了就再点一次。') } } save({ per: { ...S.per }, left: { ...S.pile }, brk: { ...S.brk } }); return next() }
    if (b.type === 'blanks') { const empty = Q.vals.filter(v => v === '').length; if (empty && V.tuning.blank_hint) return sayPet(`还有 ${empty} 个空没填，填完再交卷。`); save({ vals: Q.vals }); return next() }
    if (b.type === 'circle') {
      if (Q.rec[Q.i]?.cfb || Q.demo) { if (!Q.rec[Q.i]?.cfb) save({ sel: [...Q.sel] }); return next() }
      // 先让小狗点评一下圈得对不对，再去列式
      return run(async () => {
        const r = await api('/act', { kind: 'circle', item: Q.id, sel: [...Q.sel] })
        if (!r.circle) { save({ sel: [...Q.sel] }); return next() }
        save({ sel: r.circle.sel, cfb: r.circle }); Q.mood = r.circle.kw === 2 ? 'hop' : 'think'; strike(r.circle.kw === 2 ? 'proud' : 'think'); sayPet(r.circle.kw === 2 ? (r.circle.missed.length ? '圈得不错！' : '圈得真准！') : r.circle.must?.length ? '有最要紧的没圈到，看看我标出来的地方。' : '看看我标出来的地方。'); sfx(r.circle.kw === 2 ? 'happy' : 'chirp')
      })
    }
    if (b.type === 'build') { const t = Q.expr.map(e => e.x); if (!validExpr(t)) return sayPet('算式还没写完整：数和符号要一个隔一个，括号要成对。'); save({ expr: t, chips: Q.expr.map(e => e.chip) }); return next() }
    if (b.type === 'chain') {
      if (!Q.input) return sayPet('还没填得数呢。')
      const L = Q.lines.at(-1), v = Number(Q.input); Object.assign(L, { k: Q.op, v }); Q.input = ''
      const nt = reduceAt(L.t, Q.op, v); Q.op = null; Q.fx.mark = false
      if (nt.length === 1) { save({ lines: Q.lines.map(x => ({ k: x.k, v: x.v })) }); return next() }
      Q.lines.push({ t: nt }); autoOp(); sayPet(Q.op != null ? '这一行只能先算这一个，直接算。' : '下一行，先点你要先算的符号。'); return
    }
    if (b.type === 'say' && b.cells) { if (Q.vals.some(v => v === '')) return sayPet('答句里还有空着的格子。'); save({ vs: Q.vals.map(Number), units: [...Q.units] }); return next() }
    if (b.type === 'say') { if (!Q.input) return sayPet('还没填得数呢。'); save({ v: Number(Q.input), unit: Q.unit }); return next() }
    if (b.type === 'table') { save({ cells: [...Q.cells] }); return next() }
    if (b.type === 'column') { save({ cells: { ...Q.cells } }); return next() }
    if (b.type === 'check') { save({ vs: Q.vals.map(v => v === '' ? null : Number(v)) }); return next() }
    if (b.type === 'tapnum') { if (!Q.input) return sayPet('还没填个数呢。'); save({ sel: [...Q.sel], v: Number(Q.input), unit: Q.unit }); return next() }
  },
  pick(i) { Q.pick = +i },
  tog(i) { if (Q.fin || Q.catch) return; i = +i; Q.sel.has(i) ? Q.sel.delete(i) : Q.sel.add(i) },
  mm(d) { if (Q.fin || Q.catch) return; const b = step(); Q.mm = Math.max(b.from, Math.min(b.cm * 10, Q.mm + +d)) },
  bn(j) { if (Q.fin || Q.catch) return; j = +j; Q.hold = Q.hold === j ? null : j },
  bb(k) { if (Q.fin || Q.catch || Q.hold == null) return; Q.put[Q.hold] = +k; Q.hold = null },
  bx(j) { if (Q.fin || Q.catch) return; Q.put[+j] = -1; Q.hold = null },
  pickgo(i, el) { if (Q.fin || Q.catch) return; const t = el?.textContent?.trim(); save({ i: +i, ...(t ? { t: t.slice(0, 80) } : {}) }); return next() },
  zone(z) { Q.zone = +z },
  blank(i) { Q.cur = +i },
  spot(k) { if (Q.fin || Q.catch) return; k = +k; Q.sel.has(k) ? Q.sel.delete(k) : Q.sel.add(k) },
  deal(p) {
    if (Q.fin || Q.catch) return
    const S = Q.sh, k = step().k, P = { h: '百', t: '十', o: '一' }, lower = { h: '十', t: '一' }[p]
    if (S.pile[p] < k) return sayPet(p === 'o' ? `只剩 ${S.pile.o} 个一，不够每盘再分 1 个了，这就是余数。` : `${S.pile[p]} 个${P[p]}不够每盘分 1 个。把 1 个${P[p]}拆开，变成 10 个${lower}，再接着分。`)
    S.pile[p] -= k; S.per[p]++; Q.shWarn = false
  },
  brk(p) {
    if (Q.fin || Q.catch) return
    const S = Q.sh, lower = { h: 't', t: 'o' }[p]
    if (!S.pile[p]) return
    S.pile[p]--; S.pile[lower] += 10; S.brk[p]++; Q.shWarn = false
    sayPet(`拆开了：1 个${p === 'h' ? '百' : '十'}变成 10 个${p === 'h' ? '十' : '一'}。`)
  },
  sreset() { if (Q.fin || Q.catch) return; Q.sh = shareStart(step().n) },
  seg(i) {
    i = +i; if (greyed(i)) return
    const a = Q.demo ? -1 : curItem()?.qseg ?? -1
    // 先圈问句：问句还没圈时，点别处只提醒；问句要最后一个才能取消
    if (a >= 0 && !Q.sel.has(a) && i !== a) { sayPet('先找问句：题目最后问的是什么？点那一句。'); Q.fx.ask = true; return }
    if (a >= 0 && i === a && Q.sel.has(a) && Q.sel.size > 1) { sayPet('问句先留着，其他的可以随时取消。'); return }
    Q.sel.has(i) ? Q.sel.delete(i) : Q.sel.add(i)
    if (a >= 0 && i === a && Q.sel.has(a)) { Q.fx.ask = false; sayPet('找到问句了！再圈决定怎么算的地方。') }
  },
  chip(i) { i = +i; if (Q.expr.some(e => e.chip === i)) return; const x = chipVal(step(), i); if (!Number.isFinite(x)) return sayPet('这张卡要用上一步的得数，上一步还没填。点「上一步」回去填上。'); Q.expr.push({ x, chip: i }) },
  tcell(i) { Q.pos = +i },
  ccell(k) { Q.pos = Q.seq.indexOf(k) },
  op(o) { Q.expr.push({ x: o }) },
  del() { Q.expr.pop() },
  clr() { Q.expr = [] },
  tapop(k) { k = +k; const L = Q.lines.at(-1); if (Q.op === k) { Q.op = null; return } if (canTap(L.t, k)) Q.op = k },
  unit(u) { if (busy || Q?.pending) return; if (Q?.walk) { Q.walk.unit = u && Q.walk.unit !== u ? u : null; return } if (Q && !Q.fin && step().cells) { Q.units[Q.cur] = Q.units[Q.cur] === u ? null : u; return } if (Q && !Q.fin) Q.unit = u && Q.unit !== u ? u : null },
  recover() { return waitQuestion('正在刷新任务，请稍等…', refreshQuestion) },
  checkback() { if (busy || Q?.pending) return; Q.checkReady = true; Q.checkPrompt = null; Q.pointed = null; Q.ticks = [] },
  checkpoint(i) {
    if (!Q?.checkPrompt?.pick || Q.pending) return
    const q = Q
    return run(async () => {
      const r = await api('/check-reminder', { item: q.id, point: +i }); V = r.view
      if (r.point.ok) { q.pointed = r.point; sayPet('找到了！把问句和你的答句对一对。'); if (r.point.paid) sfx('coin') } else sayPet('这是题目里的条件。再找找：题目最后问的是什么？')
    })
  },
  explain(v) {
    if (!Q?.fin?.ask || Q.fin.ask.done) return
    const q = Q
    return run(async () => { const r = await api('/act', { kind: 'explain', item: q.id, v }); V = r.view; if (r.fin) q.fin = r.fin; sayPet(r.msg); if (r.fin?.ask?.done?.right) sfx('happy') })
  },
  checktick(j) { j = +j; const on = new Set(Q.ticks || []); on.has(j) ? on.delete(j) : on.add(j); Q.ticks = [...on] },
  checksend() { return submitQ(true) },
  reviewcheck() { return reviewAction('check') },
  reviewhelp(action) { return reviewAction(action) },
  reviewkey(k) {
    if (busy || Q?.pending || Q?.fin?.review?.status !== 'pending') return
    const select = ['unit', 'choice'].includes(Q.fin.review.input.kind), old = Q.reviewValue || ''
    Q.reviewValue = k === '清空' ? '' : k === '⌫' ? old.slice(0, -1) : select ? k : (old + k).slice(0, 5)
    if (old !== Q.reviewValue) Q.reviewRequest = null
  },
  walk() { Q.walk = { i: 0, input: '', unit: null, bad: false }; sayPet('一步一步来，我陪着你。') },
  walkgo() {
    const W = Q.walk, st = Q.fin.walk[W.i]
    if (!W.input) return sayPet('还没填呢。')
    if (Number(W.input) !== st.a) { W.bad = true; return sayPet('再算一算，看看上面的正确做法。') }
    if (st.unit && W.unit !== st.unit) { W.bad = true; return sayPet(W.unit ? '单位再想想。' : '得数对了，单位呢？') }
    Object.assign(W, { i: W.i + 1, input: '', unit: null, bad: false }); sayPet(W.i >= Q.fin.walk.length ? '做对啦！' : '对，下一步。')
  },
  menu(k) { if (Q.fin || Q.catch) return; Q.menu = Q.menu === k ? null : k },
  shut() { Q.menu = null },
  use(v) { const [k, L] = v.split(':'); return run(() => useSkill(k, +L)) },
  fix() { const c = Q.catch; Q.catch = null; Q.caught = c; Q.rec = Q.rec.slice(0, c.step + 1); Q.i = c.step; enter(); sayPet(`${c.n}接住了：${c.msg}。改好再交。`, 'skill'); Q.t0 = Date.now() },
  next() { if (Q.fin?.review?.status === 'pending') return reviewAction('skip'); const g = groups().find(x => x.id === Q.gid), it = nextItem(g); if (it) return startQ(g, it); if (g && !g.boss && !g.friday && !g.extra && !g.sample && !V.allDone) brk = Date.now(); Q = null; page = V.allDone ? 'result' : 'quests'; if (V.allDone) chat('after_practice') },
  group(id) { const g = groups().find(x => x.id === id), it = g && nextItem(g); if (it) startQ(g, it) },
  skip() {
    // 跳过：这题先放到这一组最后，做了一半的留着，回来接着做
    if (!Q || Q.demo || Q.fin || Q.catch) return
    const g = groups().find(x => x.id === Q.gid), left = g.items.filter(x => !x.done && x.id !== Q.id)
    if (!left.length) { showToast('这一组只剩这一题了。可以先去做别的组，待会儿再回来。'); Q = null; page = 'quests'; return }
    setSkip([...skips().filter(x => x !== Q.id), Q.id]); sfx('chirp')
    startQ(g, nextItem(g)); showToast('先跳过，待会儿再回来做这题。')
  },
}

function vResult() {
  const its = allItems(), first = its.filter(it => it.done?.ok && !it.done.caught).length, fix = its.filter(it => it.done?.ok && it.done.caught).length, again = its.filter(it => it.done && !it.done.ok).length
  return `<div class="top"><h1>今天完成啦</h1></div><div class="body">
    <div class="room">${away() ? awayNote() : petHtml({ slot: "daily-result" })}</div>${findPetCard()}<div class="sum"><i class="ico coin"></i>＋${its.reduce((a, it) => a + (it.done?.c || 0), 0)}</div>
    <div class="card rows"><span>第一次就答对</span><b>${first} 题</b>${fix ? `<span>本领接住后改对</span><b>${fix} 题</b>` : ''}<span>过两天换个样子再来</span><b>${again} 题</b><span>最长认真连击</span><b>${S().best} 题</b><span>已陪伴</span><b>${S().days} 天</b></div>
    ${chalOpen() ? `<button class="btn red" data-a="group" data-v="friday">去本周闯关<small>打败${MONS[(groups().find(g => g.friday).monster ?? 0) % MONS.length].n} · 周五到周日每天可试一次，通关后本周结束</small></button>` : ''}
    ${allItems().some(pendingReview) ? '<button class="btn alt" data-a="go" data-v="quests">还有一小处可以收尾</button>' : ''}
    <button class="btn" data-a="go" data-v="home">回小屋</button>
    <button class="btn alt" data-a="extra">再练一会儿<small>最多再加几题，金币减半</small></button></div>`
}
function vDiary() {
  const a = [...S().album].reverse()
  return `<div class="top"><button class="back" data-a="go" data-v="home" aria-label="回小屋">‹</button><h1>${name()}的日记</h1></div><div class="body">
    ${a.length ? '' : '<div class="bubble plain">日记还是空的。小狗长大、学会本领、散步、闯关成功，都会记在这里。</div>'}
    <div class="diary">${a.map(m => `<div class="card memo"><img src="/pet/s${m.st}.webp" alt=""><span><small>${esc(m.at)}${m.photo ? ' · 照片' : ''}</small>${esc(m.t)}</span></div>`).join('')}</div></div>`
}
// 本领在小屋和地图上解锁的东西（答题时的效果见答题流程方案）
const SKILL_PET = {
  审题: ['答题时能用这个本领', '散步时多捡一样东西', '项圈上多一枚徽章，纪念册单独一页'],
  概念不清: ['答题时能用这个本领', '每日小事件可能多一件「整理积木」', '项圈上多一枚徽章，纪念册单独一页'],
  计算失误: ['答题时能用这个本领', '藏骨头可以选「难一点」的杯子', '项圈上多一枚徽章，纪念册单独一页'],
  格式规范: ['答题时能用这个本领', '早安时会念一遍昨天的答句', '项圈上多一枚徽章，纪念册单独一页'],
  漏题: ['答题时能用这个本领', '地图上提前显示本周闯关考什么', '项圈上多一枚徽章，纪念册单独一页'],
  策略缺失: ['答题时能用这个本领', '地图上标出下一站还差什么', '项圈上多一枚徽章，纪念册单独一页'],
}
function vSkills() {
  const s = S(), k = SKILLS.find(x => x.k === sel), lv = s.skill[sel], cost = SKILL_COST[lv], have = s.pts[sel]
  return `<div class="top"><h1>本领</h1><span class="pill"><i class="ico star"></i>${stars()}</span></div><div class="body">
    <div class="skills">${SKILLS.map(x => `<button class="skill ${x.k === sel ? 'sel' : ''}" data-a="sel" data-v="${x.k}"><img src="/pet/badge-${x.badge}.webp" alt=""><b>${x.n}</b><small>${x.s} · ${s.pts[x.k]} 点</small><span class="dots">${[0, 1, 2].map(i => `<i class="${i < s.skill[x.k] ? 'f' : ''}"></i>`).join('')}</span></button>`).join('')}</div>
    <div class="card"><b>${k.n} · ${lv ? `第 ${lv} 级` : '还没学会'}</b><p style="margin:4px 0">${k.d}</p>
      ${sel === '漏题' ? '' : `<div class="bars"><span>下一个技能点</span><span class="bar s"><i style="width:${s.prog[sel] * 20}%"></i></span><span>${s.prog[sel]} / 5</span></div>`}
      <p class="dim" style="margin-top:6px">${lv >= 3 ? '已经学满了。' : `学第 ${lv + 1} 级要 ${cost} 个「${k.s}」技能点，现在有 ${have} 个。`}${sel === '漏题' ? '' : '换了样子的题第一次就做对，每 5 道得 1 点。'}</p>
      <ol class="unlock">${SKILL_PET[sel].map((t, i) => `<li class="${i < lv ? 'ok' : ''}">第 ${i + 1} 级：${t}${i < lv ? ' ✓' : ''}</li>`).join('')}</ol></div>
    <button class="btn" data-a="learn" ${!away() && lv < 3 && have >= cost ? '' : 'disabled'}>${away() ? '小狗回家后再学本领' : lv >= 3 ? '学满了' : have >= cost ? `教${name()}学「${k.n}」第 ${lv + 1} 级` : `还差 ${cost - have} 个技能点`}</button></div>`
}
const COLORS = { yard: '#d9682e', park: '#3f9c5f', snow: '#5b8fc9', month: '#cf406a', home: '#e9a23b' }
function vShop() {
  const s = S(), m = month(), left = Math.max(0, JAR.goal - s.jar), open = D() < SEASON.ceremony && !s.graduated
  const icon = x => s.own[x.k] ? `<button class="shop-item ${propClass(x.k)}" ${propAttrs(x.k)} ${away() ? 'disabled' : ''}>${itemIcon(x.k)}</button>` : itemIcon(x.k)
  const buy = (x, lock) => s.own[x.k] ? (['scarf', 'bow', 'hat'].includes(x.k) ? `<button class="buy equip" data-a="equip" data-v="${x.k}" ${away() ? 'disabled' : ''}>${away() ? '回家后再戴' : wornAccessory(s, x.k === 'hat' ? 'head' : 'neck') === x.k ? '收起来' : '戴上'}</button>` : `<button class="buy" ${propAttrs(x.k)} ${away() ? 'disabled' : ''}>${away() ? '回家后再玩' : '摸摸看'}</button>`) : lock ? `<span class="dim">${lock}</span>` : `<button class="buy" data-a="buy" data-v="${x.k}" ${s.coins < x.p ? 'disabled' : ''}><i class="ico coin"></i>${x.p}</button>`
  const row = (x, _color, sub, lock) => `<div class="srow">${icon(x)}<span><b>${esc(x.n)}</b><small>${sub}</small></span>${buy(x, lock)}</div>`
  const bagRow = x => row(x, '', `${x.d} · 背包里 ${x.kind === 'toy' ? (s.toy[x.k] || 0) + ' 次' : (s.bag[x.k] || 0) + ' 份'}`)
  const places = PLACES.filter(p => GOODS.some(g => g.place === p.k)).map(p => { const on = placeOpen(p, stage(), D()); return `<div><h3>${p.n}${on ? '' : ' · 还没开放'}</h3>${GOODS.filter(g => g.place === p.k).map(g => row(g, COLORS[p.k], g.d, on ? '' : '开放后')).join('')}</div>` }).join('')
  const monthly = GOODS.filter(g => g.month).map(g => row(g, COLORS.month, `<span class="tagm">${g.month} 月限定</span>`, g.month === m ? '' : (g.month - m + 12) % 12 < 6 ? `${g.month} 月见` : '已下架')).join('')
  return `<div class="top"><h1>小卖部</h1>${coin(s.coins)}</div><div class="body">${say ? `<div class="bubble plain shop-feedback">${activeMotion() ? `<div class="motion-stage compact">${petHtml({ slot: "shop" })}</div>` : ""}${esc(say)}</div>` : ''}
    <div class="card"><button class="btn alt" data-a="cacheMotion" ${motionCacheBusy ? 'disabled' : ''}>${motionCacheBusy ? '正在缓存动画…' : '一键缓存全部动画'}</button><p class="dim">少年、青年精选动画和静帧约 18 MB，保存到当前设备的浏览器。浏览器清理后可再次缓存。</p><p class="dim" role="status" aria-live="polite">${esc(motionCacheText)}</p></div>
    <div class="duo"><div class="card shop"><h3>吃的</h3>${GOODS.filter(g => g.kind === 'food').map(bagRow).join('')}</div>
      <div class="card shop"><h3>洗澡和玩具</h3>${GOODS.filter(g => ['soap', 'toy'].includes(g.kind)).map(bagRow).join('')}</div></div>
    <div class="card"><div class="jar"><svg viewBox="0 0 56 64" aria-hidden="true"><rect x="8" y="10" width="40" height="50" rx="10" fill="#e6f2fb" stroke="#3b8fd6" stroke-width="2.5"/><rect x="10.5" y="${(12 + 46 * (1 - Math.min(1, s.jar / JAR.goal))).toFixed(1)}" width="35" height="${(46 * Math.min(1, s.jar / JAR.goal)).toFixed(1)}" rx="7" fill="#f6b84a"/><rect x="18" y="4" width="20" height="8" rx="3" fill="#3b8fd6"/></svg>
      <div><b>储蓄罐 · 毕业旅行基金</b><p class="dim">存满 ${JAR.goal.toLocaleString()}，毕业典礼那天和${name()}一起去旅行。</p>
      <div class="math">已经存了 ${s.jar}，还差 ${left}。${left ? `每次存 ${JAR.step}，还要存 ${left} ÷ ${JAR.step} = ${Math.ceil(left / JAR.step)} 次。` : '存满啦！'}</div></div></div>
      <div class="sig"><span>${JAR.sig} 枚可兑换 1 个签名</span><span>罐里 ${s.jar} ÷ ${JAR.sig} = <b>${Math.floor(s.jar / JAR.sig)}</b> 个</span></div>
      ${open ? `<button class="btn" data-a="jar" ${left && s.coins >= Math.min(JAR.step, left) ? '' : 'disabled'}>${left ? `存 ${Math.min(JAR.step, left)} 金币` : '存满啦'}</button>` : '<p class="dim">储蓄罐在毕业典礼上打开了。</p>'}</div>
    <div class="card shop tri3">${places}</div>
    <div class="duo"><div class="card shop"><h3>本月限定</h3>${monthly}</div>
      <div class="card shop"><h3>小屋</h3>${GOODS.filter(g => g.kind === 'keep' && !g.place && !g.month).map(g => row(g, COLORS.home, g.d)).join('')}</div></div>
    ${V.wish ? `<div class="wish"><b>心愿单 · ${esc(V.wish.text)}</b><p>这周做完任务满 ${V.wish.need} 天就能兑换。爸爸妈妈设的，和金币没关系。</p><div class="stamps">${Array.from({ length: V.wish.need }, (_, i) => `<i class="${i < V.wish.got ? 'f' : ''}"></i>`).join('')}</div>${V.wish.got >= V.wish.need ? '<p><b>来满啦，去找爸爸妈妈兑换吧！</b></p>' : ''}</div>` : ''}</div>`
}
function clock(it) {
  const p = (a, r) => [100 + r * Math.sin(a * Math.PI / 180), 100 - r * Math.cos(a * Math.PI / 180)]
  const nums = Array.from({ length: 12 }, (_, i) => { const [x, y] = p((i + 1) * 30, 62); return `<text x="${x}" y="${y}">${i + 1}</text>` }).join('')
  const dots = Array.from({ length: 24 }, (_, z) => { const [x, y] = p(z * 15, 85); return `<circle class="dot ${Q.zone === z ? 'on' : ''}" cx="${x}" cy="${y}" r="${z % 2 ? 6.5 : 9}" data-a="zone" data-v="${z}"/>` }).join('')
  const [mx, my] = p(it.minute === 30 ? 180 : 0, 58), hand = Q.zone == null ? '' : (([x, y]) => `<line class="hh" x1="100" y1="100" x2="${x}" y2="${y}"/>`)(p(Q.zone * 15, 38))
  return `<svg class="clock" viewBox="0 0 200 200"><circle class="face" cx="100" cy="100" r="97"/>${nums}${dots}<line class="mh" x1="100" y1="100" x2="${mx}" y2="${my}"/>${hand}<circle cx="100" cy="100" r="4"/></svg>`
}
function vStory() {
  const n = S().story, cap = Math.min(STORY_PAGES, stage() * 4), fill = t => esc(t).replace(/\{name\}/g, name())
  if (sp != null && sp < n) {
    const pg = STORY[sp], st = sp === 0 ? 0 : pg.ch
    return `<div class="top"><button class="back" data-a="story" data-v="" aria-label="回到目录">‹</button><h1>第 ${sp + 1} 页</h1></div><div class="body">
      ${pg.image ? `<figure class="story-postcard"><img src="${pg.image}" alt="${esc(pg.title)}：小狗成长故事插画" width="1200" height="800" decoding="async"><figcaption><span>和${name()}的第 ${sp + 1} 个小故事</span><span class="postcard-mark" aria-hidden="true">✧</span></figcaption></figure>` : `<div class="room"><div class="pet"><span class="wear breathe"><img src="/pet/s${st}.webp" alt=""></span></div></div>`}
      <div class="card story"><h2>${esc(pg.title)}</h2><p>${fill(pg.text)}</p></div>
      ${sp + 1 < n ? `<button class="btn" data-a="story" data-v="${sp + 1}">下一页</button>` : `<button class="btn" data-a="go" data-v="home">回小屋</button>`}</div>`
  }
  const chap = [1, 2, 3, 4].map(c => `<h3 class="chap">第 ${c} 章 · ${STAGES[c].n}</h3><div class="duo">${STORY.map((pg, i) => [pg, i]).filter(([pg]) => pg.ch === c).map(([pg, i]) =>
    `<button class="card quest ${i < n ? '' : 'lock'}" ${i < n ? '' : 'disabled'} data-a="story" data-v="${i}"><b>${i < n ? esc(pg.title) : '还没解锁'}</b><span class="dim">第 ${i + 1} 页${i >= n && i >= cap ? ` · 长成${STAGES[c].n}以后` : ''}</span></button>`).join('')}</div>`).join('')
  return `<div class="top"><button class="back" data-a="go" data-v="home" aria-label="回小屋">‹</button><h1>故事书</h1><span class="pill">${n} / ${STORY_PAGES} 页</span></div><div class="body">
    <div class="bubble plain">${n ? '' : `故事书还是空的。`}每周闯关打败怪兽，就多一页${name()}的故事。一章读完了，要等${name()}长大才有下一章，这时闯关成功会带回一张明信片。</div>${chap}</div>`
}

// ---------- 学期地图和地方 ----------
const weekOf = d => Math.floor(dayDiff(SEASON.start, d) / 7)
const WEEKS = Math.ceil(dayDiff(SEASON.start, SEASON.ceremony) / 7)
const me = () => away() ? '<span class="me away-map">旅行</span>' : `<span class="me"><img src="${stage() ? `/pet/s${stage()}-face-happy.webp` : '/pet/s0.webp'}" alt=""></span>`
const openDate = p => p.finale ? SEASON.finale : STAGES[p.st].from || SEASON.start
function placeCard(p, hintNext) {
  const open = placeOpen(p, stage(), D()), g = STAGES[p.st]
  const lock = `${md(openDate(p))} 开放`
  const miss = !open && hintNext && !p.finale ? `<span class="hint">还差：等到 ${md(g.from)}</span>` : ''
  return `<button class="place ${open ? '' : 'lock'}" data-a="${open ? 'place' : 'nope'}" data-v="${p.k}"><span class="th">${scene(p.k, { thumb: true })}</span><span class="t"><b>${p.n}</b><small>${open ? p.sub : lock}</small>${miss}${open ? `<span class="go">${p.k === 'home' ? '回小屋 ›' : '去看看 ›'}</span>` : ''}</span></button>`
}
function vMap() {
  const now = weekOf(D()), s = S(), at = {}
  PLACES.forEach(p => { (at[Math.max(0, weekOf(openDate(p)))] ||= []).push(p) })
  const next = PLACES.find(p => !placeOpen(p, stage(), D()))
  let rows = ''
  for (let w = 0; w < WEEKS; w++) {
    for (const p of at[w] || []) rows += placeCard(p, s.skill['策略缺失'] >= 2 && p === next)
    const mon = addDays(SEASON.start, w * 7), fri = addDays(mon, 4)
    const tags = `${w === WEEKS - 1 ? `<span class="flag">${md(SEASON.ceremony)} 毕业典礼</span>` : `<span class="flag">${md(fri)}–${md(addDays(mon, 6))} 本周闯关</span>`}${mon <= `${mon.slice(0, 4)}-12-31` && addDays(mon, 6) >= `${+mon.slice(0, 4) + 1}-01-01` ? '<span class="hol">1/1 元旦</span>' : ''}`
    const peek = w === now && s.skill['漏题'] >= 2 && V.boss?.groups.length ? `<span class="hint">这周闯关考：${V.boss.groups.map(esc).join('、')}</span>` : ''
    rows += `<div class="wk ${w < now ? 'past' : w === now ? 'now' : ''}" ${w === now ? 'id="now"' : ''}>${w === now ? me() : ''}第 ${w + 1} 周 · ${md(mon)}–${md(addDays(mon, 6))} ${tags}${peek}</div>`
  }
  rows += `<div class="wk ${now >= WEEKS ? 'now' : ''}" ${now >= WEEKS ? 'id="now"' : ''}>${now >= WEEKS ? me() : ''}${md(addDays(SEASON.ceremony, 1))} 以后 · 寒假 <span class="hol">下学期开学换新朋友</span></div>`
  return `<div class="top"><h1>学期地图</h1>${coin(s.coins)}</div><div class="body"><p class="dim">从小屋出发，${md(SEASON.finale)} 走到毕业礼堂。${away() ? '小狗去旅行了，做完一张题卡它就回家。' : name() + '停在这一周。'}</p><div class="road">${rows}</div></div>`
}
function vPlace() {
  const p = PLACES.find(x => x.k === place), s = S(), walked = V.walked
  if (!p || !placeOpen(p, stage(), D())) { page = 'map'; return vMap() }
  if (p.finale) return `<div class="top"><button class="back" data-a="go" data-v="map" aria-label="回地图">‹</button><h1>毕业礼堂</h1>${coin(s.coins)}</div><div class="body">
    <div class="bubble" role="status" aria-live="polite">${away() ? '小狗去旅行了，做完一张题卡它就回家。' : esc(say) || (late() ? '小狗在小屋睡觉，先轻轻看看彩旗吧。' : '点点小狗和舞台，一起练习打招呼吧！')}</div><div class="scene" ${away() ? '' : 'data-a="explore"'}>${away() ? '' : sceneTouch('explore', '探索毕业礼堂')}${scene('hall')}${late() || away() ? '' : petHtml({ cap: true, awake: true, interactive: true })}</div><div class="bubble plain">周五 ${md(SEASON.ceremony)} 在这里举行毕业典礼。典礼上会打开储蓄罐，还会做一本学期纪念册。</div>
    <button class="btn" data-a="ceremony" ${D() >= SEASON.ceremony && !s.graduated && !away() ? '' : 'disabled'}>${away() ? '小狗回家后再举行毕业典礼' : s.graduated ? '毕业典礼办完啦' : D() >= SEASON.ceremony ? '举行毕业典礼' : `${+SEASON.ceremony.slice(5, 7)} 月 ${+SEASON.ceremony.slice(8)} 日周五举行`}</button></div>`
  const items = GOODS.filter(g => g.place === p.k), got = s.cards.filter(c => c.k === p.k).length
  return `<div class="top"><button class="back" data-a="go" data-v="map" aria-label="回地图">‹</button><h1>${p.n}</h1>${coin(s.coins)}</div><div class="body">
    <div class="bubble" role="status" aria-live="polite">${away() ? '小狗去旅行了，做完一张题卡它就回家。' : esc(say) || (late() ? '小狗在小屋里睡觉。先看看风景，醒来再一起散步吧。' : needsRest(s.needs) ? '慢慢逛一会儿也很好，或先回小屋吃一点。' : `这里是${p.n}！${walked ? '今天已经散过步啦。' : '我们去走一走吧？'}`)}</div>
    <div class="scene" ${away() ? '' : 'data-a="explore"'}>${away() ? '' : sceneTouch('explore', `探索${p.n}，和小狗玩一玩`)}${scene(p.k, away() ? { thumb: true, card: true } : {})}${p.k === 'snow' ? fx('snow', 18) : p.k === 'yard' ? fx('leaf', 8) : ''}${late() || away() ? '' : petHtml({ awake: true, interactive: true })}</div>${away() ? '<button class="btn alt" data-a="go" data-v="quests">去做题，接小狗回家</button>' : `<p class="dim">点点风景${late() ? '' : '、小狗'}和摆设，看看有什么小发现。</p>`}
    <button class="btn" data-a="trip" ${walked || late() || away() ? 'disabled' : ''}>${away() ? '小狗回家后再一起散步' : late() ? '小狗睡醒后再一起散步' : walked ? '今天散过步了，明天再来' : `去散步${p.trip ? `（${p.trip} 金币）` : '（自家院子，免费）'}`}<small>心情 ＋20 · 这里的明信片 ${got} / 4</small></button>
    <div class="card"><b>${p.n}的摆设</b><div class="own">${items.map(i => `<button class="${s.own[i.k] ? 'have' : ''}" data-a="${s.own[i.k] ? 'item' : 'buy'}" data-v="${i.k}" ${(s.own[i.k] && away()) || (!s.own[i.k] && s.coins < i.p) ? 'disabled' : ''}>${itemIcon(i.k)}${esc(i.n)}<small>${s.own[i.k] ? '摆好了 · 摸摸看' : `${i.p} 金币`}</small></button>`).join('')}</div><p class="dim">买了就摆在这里，点一下就能和小狗一起玩。</p></div></div>`
}
// 地点插画：素材还没画，先用代码画（院子、公园、雪山、礼堂）
let sceneN = 0
function scene(k, o = {}) {
  const own = x => S().own[x] && (!o.thumb || o.card), id = `g${k}${++sceneN}`
  const decor = (k, attrs) => o.thumb ? itemScene(k, attrs) : `<g class="${propClass(k)}" ${propAttrs(k)} role="button" tabindex="0"><rect ${attrs} rx="8" fill="transparent"/>${itemScene(k, attrs)}</g>`
  const sky = (a, b) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="360" height="270" fill="url(#${id})"/>`
  let s = ''
  if (k === 'home') s = '<image href="/pet/room.webp" width="360" height="640" preserveAspectRatio="xMidYMin slice"/>'
  if (k === 'yard') s = sky('#bfe4f6', '#eaf7fb') + '<rect y="150" width="360" height="120" fill="#a8d88f"/>'
    + Array.from({ length: 12 }, (_, i) => `<rect x="${i * 30 + 4}" y="108" width="22" height="56" rx="4" fill="#e7bf86" stroke="#8a5a2b" stroke-width="2"/>`).join('')
    + '<rect x="0" y="124" width="360" height="7" fill="#d9a865"/><rect x="282" y="58" width="16" height="104" fill="#8a5a2b"/><circle cx="290" cy="56" r="44" fill="#e8743b"/><circle cx="254" cy="78" r="28" fill="#f0a040"/><circle cx="322" cy="82" r="30" fill="#d9542e"/>'
    + [[60, 240], [110, 252], [300, 236], [210, 258], [30, 214]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="8" ry="4" fill="#e8743b"/>`).join('')
    + (own('house') ? decor('house', 'x="0" y="131" width="120" height="120"') : '')
    + (own('swing') ? decor('swing', 'x="227" y="85" width="109" height="122"') : '')
    + (own('flower') ? decor('flower', 'x="276" y="208" width="82" height="58"') : '')
  if (k === 'park') s = sky('#cfeafc', '#f1fafe') + '<ellipse cx="70" cy="196" rx="210" ry="70" fill="#9dd28a"/><ellipse cx="310" cy="206" rx="200" ry="66" fill="#8cc879"/><rect y="200" width="360" height="70" fill="#a8d88f"/><polygon points="150,270 210,270 196,200 170,200" fill="#efdcb0"/>'
    + [[36, 120], [330, 130]].map(([x, y]) => `<rect x="${x - 6}" y="${y}" width="12" height="60" fill="#7a5130"/><circle cx="${x}" cy="${y - 4}" r="30" fill="#4caa6a"/>`).join('')
    + (own('kite') ? decor('kite', 'x="248" y="10" width="89" height="126"') : '')
    + (own('mat') ? decor('mat', 'x="0" y="211" width="125" height="60"') : '')
    + (own('pond') ? decor('pond', 'x="247" y="204" width="111" height="60"') : '')
  if (k === 'snow') s = sky('#d7e5f3', '#f4f8fc') + '<polygon points="-10,170 70,78 150,170" fill="#c9d8ea"/><polygon points="44,108 70,78 96,108 84,102 70,112 56,102" fill="#fff"/><polygon points="90,170 200,56 310,170" fill="#b9cce3"/><polygon points="168,90 200,56 232,90 216,84 200,96 184,84" fill="#fff"/><polygon points="230,170 305,96 380,170" fill="#c9d8ea"/><rect y="166" width="360" height="104" fill="#f7fbff"/>'
    + [[34, 150], [330, 156]].map(([x, y]) => `<polygon points="${x},${y - 60} ${x + 26},${y} ${x - 26},${y}" fill="#3f8a5a"/><polygon points="${x},${y - 60} ${x + 10},${y - 38} ${x - 10},${y - 38}" fill="#fff"/><rect x="${x - 4}" y="${y}" width="8" height="14" fill="#7a5130"/>`).join('')
    + (own('snowman') ? decor('snowman', 'x="8" y="163" width="91" height="100"') : '')
    + (own('sled') ? decor('sled', 'x="248" y="224" width="104" height="46"') : '')
    + (own('stove') ? decor('stove', 'x="275" y="147" width="68" height="68"') : '')
  // 毕业礼堂：明亮的学校礼堂，红底黄字横幅、彩旗、气球、木地板舞台、台前一排花
  if (k === 'hall') s = sky('#e3f3ff', '#c4e4fb')
    + '<rect x="34" y="66" width="292" height="132" rx="14" fill="#ffffff" opacity=".75"/>'
    + [[70, 92], [120, 80], [240, 84], [292, 98], [180, 74]].map(([x, y], i) => `<polygon points="${x},${y - 7} ${x + 2},${y - 2} ${x + 7},${y - 2} ${x + 3},${y + 1} ${x + 5},${y + 6} ${x},${y + 3} ${x - 5},${y + 6} ${x - 3},${y + 1} ${x - 7},${y - 2} ${x - 2},${y - 2}" fill="${['#ffd766', '#f6a5c0', '#9ad7ff', '#ffd766', '#b6e3a1'][i]}"/>`).join('')
    + '<path d="M0 10 Q90 34 180 14 Q270 34 360 10" fill="none" stroke="#c99a52" stroke-width="1.5"/>'
    + Array.from({ length: 13 }, (_, i) => { const x = 8 + i * 27, y = 13 + Math.sin(i / 12 * Math.PI) * 12; return `<polygon points="${x},${y} ${x + 16},${y} ${x + 8},${y + 16}" fill="${['#e0322f', '#ffc928', '#3b8fd6', '#2f9e5b', '#f08a1c'][i % 5]}"/>` }).join('')
    + '<rect x="78" y="36" width="204" height="40" rx="5" fill="#d92b2b"/><rect x="82" y="40" width="196" height="32" rx="3" fill="none" stroke="#ffd766" stroke-width="1.5"/>'
    + '<text x="180" y="64" text-anchor="middle" font-size="24" fill="#ffe27a" font-family="ZCOOL KuaiLe, sans-serif" letter-spacing="6">毕业典礼</text>'
    + '<rect y="196" width="360" height="74" fill="#f0c78a"/>' + Array.from({ length: 8 }, (_, i) => `<line x1="${i * 48}" y1="196" x2="${i * 48 - 20}" y2="270" stroke="#dcae6c" stroke-width="2"/>`).join('') + '<rect y="192" width="360" height="8" fill="#c98f4f"/>'
    + [[22, 150], [338, 150]].map(([cx, cy], side) => [0, 1, 2, 3].map(j => { const x = cx + (side ? -1 : 1) * (j % 2) * 16, y = cy - j * 26; return `<line x1="${x}" y1="${y + 16}" x2="${cx}" y2="196" stroke="#8aa0b0" stroke-width="1"/><ellipse cx="${x}" cy="${y}" rx="12" ry="15" fill="${['#e0322f', '#ffc928', '#3b8fd6', '#2f9e5b'][(j + side) % 4]}"/><ellipse cx="${x - 4}" cy="${y - 5}" rx="3" ry="4" fill="#fff" opacity=".5"/>` }).join('')).join('')
    + Array.from({ length: 12 }, (_, i) => { const x = 14 + i * 30; return `<rect x="${x + 6}" y="238" width="3" height="20" fill="#3f9c5f"/><circle cx="${x + 7}" cy="234" r="8" fill="${['#ffc928', '#f6a5c0', '#f08a1c'][i % 3]}"/><circle cx="${x + 7}" cy="234" r="3" fill="#8a5a2b"/>` }).join('')
  return `<svg viewBox="0 0 360 270" preserveAspectRatio="xMidYMid slice"${o.thumb ? ' aria-hidden="true"' : ''}>${s}</svg>`
}
// 收藏插画固定保存，不随当前家具变化；收集索引和日期沿用原存档。
const cardHtml = (c, clickable = false) => {
  const title = fillNames(POSTCARDS[c.k][c.i].t), tag = clickable ? 'button' : 'div'
  return `<${tag} class="pcard${clickable ? ' postcard-link' : ''}"${clickable ? ` type="button" data-a="postcard" data-v="${c.k}:${c.i}" aria-label="放大查看：${title}"` : ''}><img src="${postcardSource(c)}" alt="${title}" width="1200" height="800" decoding="async"${clickable ? ' loading="lazy"' : ''}><span class="postcard-title">${title}</span><small>${md(c.at)} · ${PLACES.find(p => p.k === c.k).n}</small></${tag}>`
}

// ---------- 纪念册 ----------
function pcGrid() {
  const cards = S().cards, ps = PLACES.filter(p => POSTCARDS[p.k])
  const cell = (p, r) => {
    const mine = cards.filter(x => x.k === p.k), c = mine[r]
    if (c) return cardHtml(c, true)
    if (!placeOpen(p, stage(), D())) return `<div class="empty lock">${r ? '' : `${md(STAGES[p.st].from)} 以后<br>开放`}</div>`
    return `<div class="empty">${r === mine.length ? '散步时<br>带回来' : ''}</div>`
  }
  return ps.map(p => `<section class="postcard-group"><h3>${p.n}<span>${cards.filter(x => x.k === p.k).length} / 4</span></h3><div class="pgrid">${[0, 1, 2, 3].map(r => cell(p, r)).join('')}</div></section>`).join('')
}
function vBook() {
  const s = S(), fin = D() >= SEASON.finale, learned = SKILLS.filter(x => s.skill[x.k] >= 1).length
  const months = Object.entries(s.months || {}).sort(([a], [b]) => a.localeCompare(b))
  const rate = months.length ? `<div class="mrate">${months.map(([m, [n, f]]) => `<span><i style="height:${n ? Math.round(f / n * 100) : 0}%"></i><b>${n ? Math.round(f / n * 100) : 0}%</b><small>${+m.slice(5)} 月</small></span>`).join('')}</div><p class="dim">每个月第一次就做对的比例（屏幕练习，只做参考）。</p>` : ''
  const head = fin ? `<div class="grad"><h2>${kid()}和${name()}的学期纪念册</h2><div class="stats">
      <div><b>${s.days}</b><small>陪伴天数</small></div><div><b>${s.qn}</b><small>一起做的题</small></div><div><b>${learned}</b><small>学会的本领</small></div>
      <div><b>${s.cards.length} / 12</b><small>明信片</small></div><div><b>${s.story} / ${STORY_PAGES}</b><small>故事书</small></div><div><b>${(s.visited || []).length} / 3</b><small>去过的地方</small></div></div>
      ${rate}<p class="dim">毕业旅行基金：${s.jar} / ${JAR.goal}</p>
      ${s.graduated ? `<p><b>毕业典礼办完啦（${md(s.grad)}）。</b></p>` : `<button class="btn" data-a="ceremony" ${D() >= SEASON.ceremony && !away() ? '' : 'disabled'}>${away() ? '小狗回家后再举行毕业典礼' : D() >= SEASON.ceremony ? '举行毕业典礼' : `周五 ${md(SEASON.ceremony)} 举行毕业典礼`}</button>`}</div>`
    : `<div class="card"><b>毕业周还有 ${dayDiff(D(), SEASON.finale)} 天</b><p class="dim">${md(SEASON.finale)} 起，这里会变成${name()}的学期纪念册，周五 ${md(SEASON.ceremony)} 举行毕业典礼。</p></div>`
  const full = SKILLS.filter(x => s.skill[x.k] >= 3)
  const pages = full.map(x => { const m = s.album.filter(a => a.t.includes(`「${x.n}」`)); return `<div class="card memo"><img src="/pet/badge-${x.badge}.webp" alt=""><span><b>${x.n} · 学满三级</b><small>${m.map(a => md(a.at)).join(' → ')}</small>${x.s}的好习惯，${name()}都记住了。</span></div>` }).join('')
  return `<div class="top"><button class="back" data-a="go" data-v="home" aria-label="回小屋">‹</button><h1>纪念册</h1></div><div class="body">${head}
    <div class="card postcard-album"><b>散步带回的明信片 ${s.cards.length} / 12</b><p class="dim">点一张明信片，看看旅途里的小风景。</p>${pcGrid()}</div>
    ${pages ? `<h3 class="chap">学满的本领</h3><div class="duo">${pages}</div>` : ''}
    <div class="card"><b>老朋友墙</b><div class="alumni">${(s.alumni || []).map(a => `<div><img src="/pet/s${a.st || 4}.webp" alt=""><b>${esc(a.name)}</b>${esc(a.season)} · 陪伴 ${a.days} 天<br>去小镇当巡逻队长了</div>`).join('')}<div class="empty">${s.graduated ? `下学期开学那天，<br>${name()}会住进这里` : '毕业的小狗<br>会住在这里'}</div></div></div>
    <button class="btn alt" data-a="go" data-v="diary">看${name()}的日记<small>${s.album.length} 件事</small></button></div>`
}

// ---------- 弹层 ----------
const meetStep = () => !V || !S() ? 0 : !S().name || meetBack ? 1 : !S().kid ? 2 : meetHi ? 3 : 0
function vSheet() {
  const m = away() ? 0 : meetStep()
  if (away() && ['wardrobe', 'food', 'toy', 'play', 'hide', 'tricks'].includes(sheet)) return ''
  if (m === 1) return `<div class="sheet"><div class="hello"><div class="meet"><img src="/pet/s0.webp" alt=""><h2>小窝里有一只小柴犬</h2><p class="dim">它刚刚睁开眼睛，还没有名字。给它起一个吧。</p></div>
    <input id="nm-pet" maxlength="6" placeholder="写一个名字" aria-label="小狗的名字" value="${esc(S().name)}"><div class="picks">${['团团', '豆豆', '阿柴', '小橘'].map(x => `<button data-a="petname" data-v="${x}">${x}</button>`).join('')}</div>
    <button class="btn" data-a="petname">就叫它这个</button></div></div>`
  if (m === 2) return `<div class="sheet"><div class="hello"><div class="meet"><img src="/pet/s1-act-wag.webp" alt=""><h2>我叫${name()}！那你叫什么名字？</h2><p class="dim">以后${name()}会这样叫你。</p></div>
    <input id="nm-kid" maxlength="6" placeholder="你的名字或小名" aria-label="你的名字" value="${esc(S().kid)}">
    <button class="btn" data-a="kidname">告诉${name()}</button><button class="btn alt" data-a="meetback">回去改小狗的名字</button></div></div>`
  if (m === 3) return `<div class="sheet"><div class="hello"><div class="meet"><img src="/pet/s1-act-wag.webp" alt=""><h2>${kid()}，你好！</h2><p>我是${name()}。以后每天做完题来小屋看我，我们一起过完这个学期，${+SEASON.ceremony.slice(5, 7)} 月 ${+SEASON.ceremony.slice(8)} 日一起毕业。</p></div>
    <button class="btn" data-a="meetdone">好呀，进小屋</button></div></div>`
  if (page === 'home' && !sheet && V.morning && !late() && !away()) {
    const M = V.morning, f = M.facts, gift = M.gift === 'cookie' ? '一块骨头饼干（放进背包了）' : M.gift === 'coins' ? '10 金币' : ''
    const said = [f.fixed ? `昨天你订正对了 ${f.fixed} 道题，我都看见了。` : f.firstOk ? `昨天你有 ${f.firstOk} 道题第一次就做对了！` : '', f.focus ? `这周我们一起练「${esc(f.focus)}」。` : '', f.lastSay ? `昨天的答句我还记得：「${esc(f.lastSay)}」` : ''].filter(Boolean).join('')
    return `<div class="sheet"><div class="morning"><div class="hello"><div class="motion-stage">${petHtml({ slot: "morning" })}</div><div><h2>${hello()}，${kid()}！</h2><p class="dim">${cnDate(D())} · 已陪伴 ${S().days} 天</p></div></div>
      ${gift ? `<div class="gift"><i class="ico coin"></i>昨天你把我照顾得好好的，我叼来了${gift}。</div>` : ''}
      ${M.note ? `<div class="note">${esc(M.note)}<br><small class="dim">爸爸妈妈的留言，${name()}来转达</small></div>` : ''}
      ${needsRest(S().needs) ? '<div class="bubble plain">见到你真好！今天先做一件小事，吃一点、洗个澡，慢慢恢复精神。</div>' : said ? `<div class="bubble plain">${said}</div>` : ''}
      <button class="btn" data-a="greet">${gift ? '收下，' : ''}进小屋</button></div></div>`
  }
  if (['card', 'postcard'].includes(sheet) && card) return `<div class="sheet" data-a="close"><div class="postcard-view" role="dialog" aria-modal="true" aria-label="散步明信片"><h2>${sheet === 'card' ? '带回来一张明信片！' : '旅途里的小风景'}</h2>${sheet === "card" && activeMotion() ? `<div class="motion-stage compact">${petHtml({ slot: "new-card" })}</div>` : ""}${cardHtml(card)}${sheet === 'card' ? '<p class="dim">已经放进纪念册。下一张要过一两天才会出现。</p>' : ''}<button class="btn" data-a="close">${sheet === 'card' ? '收好啦' : '回纪念册'}</button></div></div>`
  // 喂什么、玩什么：背包里有的都列出来，孩子自己挑（不替他选）
  if (sheet === 'wardrobe') {
    const owned = GOODS.filter(g => ['scarf', 'bow', 'hat'].includes(g.k) && S().own[g.k])
    return `<div class="sheet" data-a="close"><div><h2>小狗的衣橱</h2><p class="dim">围巾和领结轮着戴，帽子可以一起戴。睡觉时先收在床边。</p>${owned.length ? owned.map(g => `<button class="opt" data-a="equip" data-v="${g.k}">${itemIcon(g.k)}<span><b>${g.n}</b><small>${wornAccessory(S(), g.k === 'hat' ? 'head' : 'neck') === g.k ? '正在戴 · 点一下收起来' : '点一下换上'}</small></span></button>`).join('') : '<p>衣橱还是空的，去小卖部挑一件喜欢的吧。</p>'}<button class="btn alt" data-a="close">收好衣橱</button></div></div>`
  }
  if (sheet === 'food' || sheet === 'toy') {
    const food = sheet === 'food', have = GOODS.filter(g => g.kind === sheet && (food ? S().bag[g.k] : S().toy[g.k]) > 0)
    const opt = g => `<button class="opt" data-a="${food ? 'feed' : 'ball'}" data-v="${g.k}">${itemIcon(g.k)}<span><b>${esc(g.n)}</b><small>${food ? `背包里还有 ${S().bag[g.k]} 份` : `还能玩 ${S().toy[g.k]} 次`}</small></span><span class="r">${food ? `饱食 ＋${g.full}${g.mood ? `，心情 ＋${g.mood}` : ''}` : `心情 ＋${g.mood}`}</span></button>`
    return `<div class="sheet" data-a="close"><div><h2>${food ? `给${name()}吃什么？` : `和${name()}玩什么？`}</h2>
      ${have.length ? have.map(opt).join('') : `<p class="dim">${food ? '背包里没有吃的了。' : '没有玩具了。'}去小卖部买一点吧。</p><button class="btn" data-a="go" data-v="shop">去小卖部</button>`}
      <button class="btn alt" data-a="close">算了</button></div></div>`
  }
  if (sheet === 'play') {
    const H = V.hide, toys = Object.values(S().toy).reduce((a, b) => a + b, 0)
    return `<div class="sheet" data-a="close"><div><h2>陪${name()}玩什么？</h2>
      <button class="opt" data-a="sheet" data-v="toy"><span class="ic" style="background:#3b8fd6">球</span><span><b>玩玩具</b><small>${toys ? `挑一个玩具和它玩。背包里的玩具还能玩 ${toys} 次。` : '没有玩具了，小卖部有小球和飞盘。'}</small></span><span class="r">›</span></button>
      <button class="opt" data-a="hidestart" ${H?.win ? 'disabled' : ''}><span class="ic" style="background:#e9a23b">骨</span><span><b>藏骨头</b><small>${H?.win ? '今天找到过了，明天再藏。' : '看线索，猜骨头在哪只杯子下面。不计时。'}</small></span><span class="r">心情 ＋20</span></button>
      <button class="opt" data-a="go" data-v="map"><span class="ic" style="background:#3f9c5f">走</span><span><b>去散步</b><small>${V.walked ? '今天散过步了。' : '打开学期地图，去开放了的地方。有时会带回明信片。'}</small></span><span class="r">›</span></button>
      <button class="btn alt" data-a="close">算了</button></div></div>`
  }
  if (sheet === 'hide' && V.hide) {
    const H = V.hide, opened = i => H.open.find(o => o.i === i), canHard = S().skill['计算失误'] >= 2 && !H.open.length && !H.win
    const bone = '<g class="bone"><g transform="translate(45 112)"><rect x="-22" y="-5" width="44" height="10" rx="5" fill="#fff6e0" stroke="#c99a52" stroke-width="2"/>' + [[-22, -5], [-22, 5], [22, -5], [22, 5]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6" fill="#fff6e0" stroke="#c99a52" stroke-width="2"/>`).join('') + '</g></g>'
    const msg = H.win ? `找到骨头啦！心情 ＋20。` : H.open.length ? `这只下面是 ${H.open.at(-1).v}，骨头不在这儿。再看看线索。` : '先在心里算一算，再翻杯子。'
    return `<div class="sheet"><div><h2>藏骨头</h2><div class="motion-stage compact">${petHtml({ slot: "hide" })}</div><div class="clue">骨头藏在得数是 ${H.target} 的杯子下面</div>
      ${canHard ? `<button class="btn alt" data-a="hard">${H.hard ? '换回简单的杯子' : '稳稳爪：换难一点的（两步算式）'}</button>` : ''}
      <div class="cups">${H.cups.map((e, i) => { const o = opened(i); return `<button class="cup ${o ? 'up' : ''}" data-a="cup" data-v="${i}" ${o || H.win ? 'disabled' : ''}>
        <svg viewBox="0 0 90 130" aria-hidden="true"><ellipse cx="45" cy="121" rx="38" ry="5" fill="#00000018"/>${o && o.v === H.target ? bone : ''}<g class="lid"><path d="M18 40 h54 l10 72 h-74z" fill="${['#e0527a', '#3b8fd6', '#2f8f5b'][i]}"/><path d="M24 52 h8 l-4 50 h-8z" fill="#ffffff33"/><rect x="12" y="108" width="66" height="8" rx="4" fill="#00000022"/></g></svg>
        <span>${esc(e)}</span>${o ? `<small>＝ ${o.v}</small>` : ''}</button>` }).join('')}</div>
      <div class="bubble plain">${msg}</div>
      ${H.win ? '<button class="btn" data-a="close">好耶，回小屋</button>' : '<button class="btn alt" data-a="close">先不玩了</button>'}</div></div>`
  }
  if (sheet === 'learned' && learned) {
    const x = SKILLS.find(s => s.k === learned.k), L = learned.lv, d = L === 1 ? HELP1[x.k] : L === 2 ? HELP2[x.k] : `守着一道题：交卷时如果${GUARD[x.k]}，先拦下让你改`
    return `<div class="sheet"><div class="catch"><img class="big" src="/pet/badge-${x.badge}.webp" alt=""><h2>${x.n}学会第 ${L} 级！</h2><div class="motion-stage">${petHtml({ slot: "learned" })}</div>
      <p>${L} 级${LV[L]}：${esc(d)}。${L === 3 ? '每周 1 次，没用上会退回。' : `每天 ${L === 1 ? 3 : 1} 次。`}</p><p class="dim">做题时，陪伴条上的徽章亮着就能点。</p>
      <button class="btn" data-a="tryit">试一试</button><button class="btn alt" data-a="close">以后再说</button></div></div>`
  }
  if (sheet === 'tricks') return `<div class="sheet" data-a="close"><div><h2>${name()}的把戏</h2><p class="dim">学会一级本领，就多一个把戏。点一下让它表演。</p>
      ${TRICKS.map(t => { const on = S().skill[t.k] >= 1, sk = SKILLS.find(x => x.k === t.k); return `<button class="opt" data-a="trick" data-v="${t.k}" ${on ? '' : 'disabled'}><span class="ic" style="background:${on ? '#2f8f5b' : '#b8c4bb'}">${t.n[0]}</span><span><b>${t.n}</b><small>${on ? `来自本领「${sk.n}」` : `学会「${sk.n}」第 1 级后解锁`}</small></span><span class="r">${on ? '表演' : ''}</span></button>` }).join('')}
      <button class="btn alt" data-a="close">关上</button></div></div>`
  return ''
}
function vGrad() {
  if (!grad || away()) return ''
  const s = S(), conf = `<div class="conf">${Array.from({ length: 24 }, (_, i) => `<i style="left:${(i * 29) % 100}%;background:${['#ffd766', '#e0527a', '#3b8fd6', '#5cc48a'][i % 4]};animation-delay:-${((i * 0.37) % 3).toFixed(2)}s"></i>`).join('')}</div>`
  if (grad === 1) return `<div class="gradcere">${conf}<h2>${name()}毕业啦！</h2>${petHtml({ st: stage(), cap: true, awake: true })}<p>${kid()}，谢谢你陪我一整个学期。陪伴 ${s.days} 天，一起做了 ${s.qn} 道题，学会了 ${SKILLS.filter(x => s.skill[x.k] >= 1).length} 个本领，带回 ${s.cards.length} 张明信片。${s.jar >= JAR.goal ? '毕业旅行基金存满了，我们去海边旅行！' : s.jar ? `毕业旅行基金存了 ${s.jar}，我们去公园野餐一次。` : ''}</p><button class="btn" data-a="gradnext">下一页</button></div>`
  return `<div class="gradcere green"><h2>寒假也在一起</h2>${petHtml({ st: stage(), cap: true, awake: true })}<p>${name()}戴着学士帽回到小屋，寒假里照样陪你吃饭、散步、藏骨头。下学期开学那天，它去小镇当巡逻队长，住进老朋友墙，把小窝留给新朋友。</p><button class="btn" data-a="gradnext">回小屋</button></div>`
}
const NAV = [['home', '小屋'], ['map', '地图'], ['quests', '任务'], ['skills', '本领'], ['shop', '小卖部']]
const NAV_OF = { result: 'home', story: 'home', diary: 'home', book: 'home', place: 'map' }
let lastPage = '', lastQError = '', lastReviewState = ''
function render() {
  app.setAttribute('aria-busy', String(!!(page === 'q' && Q?.pending)))
  V ? ops.start() : ops.stop()          // 孩子登录着就记操作日志（见 oplog.js）
  if (page === 'admin' && ADM) { app.innerHTML = ADS ? vAdmStats() : vAdmin(); return }
  // 小屋的名字跟着小狗的名字走（浏览器标签和登录页也是，这台设备记住上一次的）
  if (V?.state?.name && ls.get('kid-pet', '') !== V.state.name) ls.set('kid-pet', V.state.name)
  document.title = house(page === 'login' || !V ? ls.get('kid-pet', '') : V.state?.name)
  if (page === 'login' || !V) { stopMotion(); app.innerHTML = vLogin(); return }
  if (petMotion && petMotion.scope !== motionScope()) stopMotion()
  const v = { home: vHome, quests: vQuests, q: vQ, result: vResult, skills: vSkills, shop: vShop, story: vStory, diary: vDiary, map: vMap, place: vPlace, book: vBook }[page]()
  paint(v + (page === 'q' ? '' : `<div class="nav">${NAV.map(([k, n]) => `<button class="${page === k || NAV_OF[page] === k ? 'on' : ''}" data-a="go" data-v="${k}">${n}</button>`).join('')}</div>`)
    + vSheet() + vGrad()
    + (cere && !away() ? `<div class="cere" aria-hidden="true"><div class="stars">${[[-80, -40], [80, -40], [-60, 60], [65, 50], [0, -90]].map(([x, y]) => `<i style="--x:${x}px;--y:${y}px"></i>`).join('')}</div><span class="ava">${faceHtml("proud", "celebration")}</span><b>叮！「${cere}」技能点 ＋1</b><span>${name()}又离新本领近了一步</span></div>` : '')
    + (toast ? `<div class="toast" role="status">${esc(toast)}</div>` : ''))
  if (page === 'shop' && activeMotion()) document.querySelector('.shop-feedback')?.scrollIntoView({ block: 'nearest' })
  if (page !== lastPage) { if (page === 'map') document.getElementById('now')?.scrollIntoView({ block: 'center' }); else if (page !== 'q') window.scrollTo(0, 0) }
  lastPage = page
  if (page === 'q') storeDraft()
  if (page === 'q' && Q?.pending) app.querySelectorAll('button,input').forEach(b => { b.disabled = true })
  const error = page === 'q' && Q?.msg ? Q.id + Q.msg : ''
  if (error && error !== lastQError) document.querySelector('.qerror')?.scrollIntoView({ block: 'nearest' })
  lastQError = error
  const r = page === 'q' && Q?.fin?.review, reviewState = r ? JSON.stringify([r.id, r.status, r.attempts, !!r.hint, !!r.demo]) : ''
  if (reviewState && reviewState !== lastReviewState) document.querySelector(r.status !== 'pending' ? '.review-complete' : r.message ? '.review-feedback' : r.hint || r.demo ? '.review-guidance' : '.review-keep')?.scrollIntoView({ block: 'nearest' })
  lastReviewState = reviewState
  if (Q?.scratch) initScratch()
  touchedItem = ''
  if (!pose) act = ''
  cere = null; if (Q) { Q.mood = ''; Q.fire = null }
  const q = page === 'q' && Q && !Q.demo ? Q : null
  ops.state({ page, sheet: typeof sheet === 'string' ? sheet : sheet ? 'open' : '', q: q?.id, gid: q?.gid, step: q?.i, type: q ? q.flow[q.i]?.type : '', n: q?.flow.length, fin: !!q?.fin, ok: q?.fin?.ok, caught: !!q?.catch })
}

const A = {
  ...QA,
  brkdone() { brk = 0 },
  cacheMotion,
  go(v) { storeDraft(); const changed = page !== v; if (changed) stopMotion(); page = v; Q = null; sheet = null; if (v === 'home' && changed) chat(); if (['shop', 'place'].includes(v)) say = ''; if (v === 'result' && changed && !late()) strike('proud') },
  postcard(v) { const [k, i] = v.split(':'); card = S().cards.find(c => c.k === k && c.i === +i); if (card) { sheet = 'postcard'; setTimeout(() => document.querySelector('.postcard-view [data-a="close"]')?.focus(), 0) } },
  story(i) { sp = i === '' || i == null ? null : +i; page = 'story'; Q = null },
  extra() { return run(async () => { const r = await api('/act', { kind: 'extra' }); V = r.view; if (r.extra) page = 'quests'; else say = r.msg, page = 'home' }) },
  // 初次见面：先给小狗起名，再问孩子的名字
  petname(v) { const n = v ?? document.getElementById('nm-pet')?.value; return run(async () => { const r = await api('/act', { kind: 'name', name: n }); V = r.view; if (S().name) meetBack = false; else showToast(r.msg) }) },
  kidname() { const n = document.getElementById('nm-kid')?.value; return run(async () => { const r = await api('/act', { kind: 'kidname', name: n }); V = r.view; if (S().kid) meetHi = true; else showToast(r.msg) }) },
  meetback() { meetBack = true },
  meetdone() { meetHi = false; say = `${S().kid}，以后请多关照！`; strike('hop') },
  findPet() { const wasAway = away(), scope = motionScope(); return run(async () => { const r = await api('/act', { kind: 'findPet' }); V = r.view; say = r.msg; if (wasAway && !away() && r.act) { reaction(late() ? 'sleep' : 'wave', scope); if (!late()) sfx('happy') } else reaction('', scope); showToast(r.msg) }) },
  greet() { const scope = motionScope(); return run(async () => { const r = await api('/act', { kind: 'greet' }); V = r.view; say = r.msg; reaction(r.act === 'wag' ? 'wave' : '', scope); if (!late()) sfx('chirp') }) },
  care(kind) { const scope = motionScope(), toy = Object.keys(S().toy).find(k => S().toy[k] > 0); return run(async () => { const r = await api('/act', { kind }); V = r.view; say = r.msg; const action = r.act === 'shake' && kind === 'pat' ? 'pat' : r.act === 'catch' && kind === 'toy' ? toy : r.act === 'sleep' ? '' : r.act; reaction(action, scope); if (action && !late()) sfx({ food: 'eat', soap: 'bath', pat: 'chirp', toy: 'bounce' }[kind]) }) },
  buy(k) { const c0 = S().coins, have = Number(S().own[k] || S().bag[k] || S().toy[k] || 0), scope = motionScope(); return run(async () => { const r = await api('/act', { kind: 'buy', k }); V = r.view; say = r.msg; const bought = S().coins < c0 || Number(S().own[k] || S().bag[k] || S().toy[k] || 0) > have; reaction(bought && !away() && !late() ? 'proud' : '', scope); sfx(bought ? 'coin' : 'no'); if (page !== 'shop') showToast(r.msg) }) },
  learn() { const level = S().skill[sel], scope = motionScope(); return run(async () => { const r = await api('/act', { kind: 'learn', k: sel }); V = r.view; say = r.msg; if (r.act && S().skill[sel] > level) { learned = { k: sel, lv: S().skill[sel] }; sheet = 'learned'; reaction('proud', scope); sfx('win') } else { reaction('', scope); showToast(r.msg) } }) },
  tryit() { sheet = null; startDemo(learned.k) },
  sel(k) { sel = k },
  item(k) { itemReply(k) },
  explore() { explore() },
  tap() { if (late()) return A.quiet('pat'); const t = Date.now(); taps = [...taps.filter(x => t - x < 3000), t]; chat(taps.length >= 5 ? 'tap_too_much' : 'tap'); sfx('chirp') },
  sheet(v) { if (late() && ['food', 'toy', 'play', 'tricks'].includes(v)) { showToast('小狗睡着啦，回小屋轻轻陪它吧。'); return } sheet = v },
  quiet(k) { const scope = motionScope(); return run(async () => { const r = await api('/act', { kind: 'quiet', k }); V = r.view; say = r.msg; reaction(r.act === 'sleep' && late() ? { blanket: 'blanket', pat: 'night-pat', hum: 'hum' }[k] : '', scope); if (k === 'hum' && r.act === 'sleep') sfx('lullaby') }) },
  equip(k) { const scope = motionScope(); return run(async () => { const slot = k === 'hat' ? 'head' : 'neck'; const r = await api('/act', { kind: 'equip', k, off: wornAccessory(S(), slot) === k }); V = r.view; say = r.msg; reaction('', scope); showToast(r.msg) }) },
  sound() { ls.set('kid-sound', !ls.get('kid-sound', true)); sfx('chirp') },
  close() { const previous = sheet === 'postcard' && card; sheet = null; card = null; if (previous) setTimeout(() => document.querySelector(`[data-a="postcard"][data-v="${previous.k}:${previous.i}"]`)?.focus(), 0) },
  event() { const scope = motionScope(), before = S().event, event = eventOf(D(), S().skill['概念不清'] >= 2); return run(async () => { const r = await api('/act', { kind: 'event' }); V = r.view; say = r.msg; const action = event?.k === 'blocks' ? 'carry-object' : event?.k === 'bird' ? 'look' : 'paw-craft'; reaction(r.act === 'wag' && S().event !== before ? action : '', scope, event?.k); if (r.act && !late()) sfx('chirp') }) },
  ball(k) { sheet = null; const scope = motionScope(), count = S().toy[k] || 0; return run(async () => { const r = await api('/act', { kind: 'toy', k }); V = r.view; say = r.msg; const action = r.act === 'catch' && (S().toy[k] || 0) < count ? k : r.act === 'think' ? 'think' : ''; reaction(action, scope); if (action === k && !late()) sfx('bounce') }) },
  feed(k) { sheet = null; const scope = motionScope(), count = S().bag[k] || 0; return run(async () => { const r = await api('/act', { kind: 'food', k }); V = r.view; say = r.msg; const fed = r.act === 'eat' && (S().bag[k] || 0) < count; reaction(fed ? 'eat' : r.act === 'think' ? 'think' : '', scope); if (fed && !late()) sfx('eat') }) },
  hidestart() { const scope = motionScope(); return run(async () => { const r = await api('/act', { kind: 'hide' }); V = r.view; if (V.hide && !late()) { sheet = 'hide'; reaction('sniff', scope) } else { reaction('', scope); showToast(r.msg) } }) },
  hard() { const scope = motionScope(), before = V.hide?.hard; return run(async () => { const r = await api('/act', { kind: 'hide', hard: !before }); V = r.view; reaction(V.hide && V.hide.hard !== before && !late() ? 'think' : '', scope) }) },
  cup(i) { const scope = motionScope(), before = V.hide?.open.length || 0; return run(async () => { const r = await api('/act', { kind: 'cup', i: +i }); V = r.view; if (V.hide?.open.length > before) { say = r.msg; reaction(V.hide.win ? 'present-find' : 'think', scope, V.hide.win ? 'bone' : ''); sfx(V.hide.win ? 'win' : 'no') } else reaction('', scope) }) },
  trick(k) { if (late()) { sheet = null; chat(); return } const t = TRICKS.find(x => x.k === k); if (!t || S().skill[k] < 1) return; sheet = null; say = fact(t.say); const action = { 计算失误: 'shake', 审题: 'sniff', 格式规范: 'spin', 漏题: 'walk', 概念不清: 'carry-object', 策略缺失: 'present-find' }[k]; strike(action, '', k === '概念不清' ? 'blocks' : k === '策略缺失' ? 'map' : ''); sfx('trick') },
  place(k) { if (k === 'home') return A.go('home'); stopMotion(); place = k; page = 'place'; say = '' },
  nope() { showToast('还没开放，看看卡片上还差什么。') },
  trip() { const scope = motionScope(), before = S().trip?.date; return run(async () => { const r = await api('/act', { kind: 'trip', k: place }); V = r.view; say = r.msg; const walked = r.anim === 'walk' && S().trip?.date !== before; reaction(walked ? r.card ? 'present-find' : 'walk' : '', scope, r.card ? 'card' : ''); if (walked) sfx(r.card ? 'win' : 'bounce'); if (r.card && scope === motionScope()) { card = r.card; sheet = 'card' } }) },
  jar() { const scope = motionScope(), before = S().jar; return run(async () => { const r = await api('/act', { kind: 'jar' }); V = r.view; say = r.msg; reaction(S().jar > before && !away() && !late() ? S().jar >= JAR.goal ? 'proud' : 'shake' : '', scope, 'jar') }) },
  ceremony() { return run(async () => { const r = await api('/act', { kind: 'ceremony' }); V = r.view; if (S().graduated && S().grad === D()) { grad = 1; sfx('win') } else showToast(r.msg) }) },
  gradnext() { grad = grad >= 2 ? 0 : grad + 1; if (!grad) { page = 'home'; say = `${S().kid || '小朋友'}，寒假也要一起玩哦！`; strike('hop') } },
}
const onAct = e => {
  const t = e.target.closest('[data-a]')
  const locked = page === 'q' && (busy || Q?.pending)
  if (t) ops.act(t.dataset.a, t.dataset.v, t.disabled || locked || (Q?.cover && page === 'q' && t.dataset.a !== 'go'))
  if (!t || t.disabled || locked || (Q?.cover && page === 'q' && t.dataset.a !== 'go')) return
  if (away() && ['tap', 'care', 'quiet', 'equip', 'event', 'ball', 'feed', 'hidestart', 'hard', 'cup', 'trick', 'trip', 'explore', 'item', 'learn', 'ceremony'].includes(t.dataset.a)) { showToast('小狗在旅行，做完一张题卡它就回家。'); render(); return }
  if (t.classList.contains('sheet') && e.target !== t) return        // 点弹层里面不关
  const restore = e.detail === 0 && ['item', 'explore', 'tap'].includes(t.dataset.a) && document.activeElement === t
  const selector = `[data-a="${t.dataset.a}"]${t.dataset.v ? `[data-v="${t.dataset.v}"]` : ''}`
  const r = A[t.dataset.a]?.(t.dataset.v, t)
  if (!(r instanceof Promise)) { render(); if (restore) document.querySelector(`${selector}[tabindex],button${selector}`)?.focus({ preventScroll: true }) }
}
// 触屏轻点：手指抬起就按点按处理，紧跟着的那次 click 不再重复执行。
// W51 日志（Windows 触屏 1280×649）：圈词 20 次 pointerup 都落在词上，浏览器只发了 2 次 click，其余点了没反应。
let touchDown = null, touchDone = 0
const tapKey = el => el ? `${el.dataset.a}|${el.dataset.v ?? ''}` : ''
document.addEventListener('pointerdown', e => {
  const t = e.target.closest?.('[data-a]')
  touchDown = page === 'q' && e.pointerType !== 'mouse' && e.isPrimary && t && !t.matches('input,textarea,select') ? { key: tapKey(t), x: e.clientX, y: e.clientY, at: Date.now() } : null
}, true)
document.addEventListener('pointercancel', () => { touchDown = null }, true)
document.addEventListener('pointerup', e => {
  const d = touchDown; touchDown = null
  if (!d || page !== 'q') return
  const t = e.target.closest?.('[data-a]')
  if (tapKey(t) !== d.key || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 40 || Date.now() - d.at > 1200) return
  touchDone = Date.now()
  onAct({ target: e.target, detail: 1 })
})
document.addEventListener('click', e => { if (touchDone && Date.now() - touchDone < 800) { touchDone = 0; return } touchDone = 0; onAct(e) })
document.addEventListener('pointerdown', () => { if (page === 'q' && Q) Q.lastAct = Date.now() }, true)
// 卡住提醒：题目页 45 秒没有任何点按，小狗轻轻提醒一次（每题一次）
const IDLE_MS = 45000
setInterval(() => {
  if (page !== 'q' || !Q || Q.demo || Q.fin || Q.checkPrompt || Q.cover || Q.catch || Q.walk || Q.nudged || Q.menu || busy || Q.pending) return
  if (Date.now() - (Q.lastAct || Q.t0) < IDLE_MS) return
  Q.nudged = true; ops.act('nudge'); sayPet('卡住了吗？可以打开草稿纸写一写，或者点下面的本领请小狗帮忙。'); render()
}, 5000)
// 小休息倒计时
setInterval(() => { if (!brk) return; const n = brkLeft(), el = document.querySelector('[data-brk]'); if (!n) { brk = 0; if (page === 'quests') render() } else if (el) el.textContent = n }, 500)
document.addEventListener('load', e => { if (e.target?.matches?.('img[data-motion-run]')) motionLoaded(e.target) }, true)
document.addEventListener('error', e => { const img = e.target; if (img?.dataset?.motionFallback && img.getAttribute('src') !== img.dataset.motionFallback) { img.src = img.dataset.motionFallback; delete img.dataset.motionKey } }, true)
motionPreference?.addEventListener?.('change', () => { if (V) render() })
// 画线段：在尺子上按住拖，红点跟着手指走（拖的时候只改图，不重绘整页，松手再重绘）
let dragging = null
function dragTo(e) {
  if (busy || Q?.pending) return
  const b = Q && !Q.fin && !Q.catch && step(), r = dragging.getBoundingClientRect()
  if (b?.type !== 'draw') return
  const u = (RW - 2 * RP) / (b.cm * 10), mm = Math.max(b.from, Math.min(b.cm * 10, Math.round(((e.clientX - r.left) * RW / r.width - RP) / u))), z = +(RP + mm * u).toFixed(1)
  Q.mm = mm
  document.getElementById('dline')?.setAttribute('x2', z); document.getElementById('dh')?.setAttribute('cx', z)
  for (const k of ['x1', 'x2']) document.getElementById('dg')?.setAttribute(k, z)
}
document.addEventListener('pointerdown', e => { const s = e.target.closest?.('svg[data-ruler]'); if (!s || !Q || busy || Q.pending || Q.fin || Q.catch) return; dragging = s; s.setPointerCapture?.(e.pointerId); dragTo(e) })
document.addEventListener('pointermove', e => { if (dragging) dragTo(e) })
const endDrag = () => { if (dragging) { dragging = null; render() } }
document.addEventListener('pointerup', endDrag); document.addEventListener('pointercancel', endDrag)
document.addEventListener('input', e => {
  if (e.target.id === 'login-name') loginName = e.target.value
  if (e.target.id !== 'review-value' || Q?.fin?.review?.status !== 'pending') return
  if (busy || Q.pending) { e.target.value = Q.reviewValue || ''; return }
  const raw = e.target.value.normalize('NFKC'), unit = Q.fin.review.input.kind === 'unit'
  const value = (unit ? raw : raw.replace(/\D/g, '')).slice(0, 5)
  if (value !== Q.reviewValue) Q.reviewRequest = null
  Q.reviewValue = value; e.target.value = value; storeDraft()
  const button = document.querySelector('[data-a="reviewcheck"]'); if (button) button.disabled = !value.trim()
  if (unit) document.querySelectorAll('[data-a="reviewkey"]').forEach(b => { b.classList.toggle('on', b.dataset.v === value); b.setAttribute('aria-pressed', String(b.dataset.v === value)) })
})
document.addEventListener('toggle', e => { if (Q?.fin?.review && e.target.classList?.contains('review-solution')) Q.reviewSolutionOpen = e.target.open }, true)
document.addEventListener('keydown', e => {
  if (page === 'q' && (busy || Q?.pending)) { e.preventDefault(); return }
  if (e.target.id === 'review-value' && e.key === 'Enter' && !e.isComposing) { e.preventDefault(); const r = reviewAction('check'); if (!(r instanceof Promise)) render(); return }
  if (sheet === 'postcard' && e.key === 'Escape') { e.preventDefault(); A.close(); render(); return }
  if (sheet === 'postcard' && e.key === 'Tab') { e.preventDefault(); document.querySelector('.postcard-view [data-a="close"]')?.focus(); return }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.seg[data-a],[role="button"][data-a]')) { e.preventDefault(); onAct(e) }
  if (e.key === 'Enter' && e.target.id === 'nm-pet') A.petname()
  if (e.key === 'Enter' && e.target.id === 'nm-kid') A.kidname()
})
window.addEventListener('pagehide', () => storeDraft())
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') storeDraft() })
setInterval(() => { if (V && page === 'home' && !busy && !sheet && !pose && !activeMotion() && !meetStep() && (!V.morning || late()) && S().name) { chat(); render() } }, 12000)

;(async () => {
  motionWorker().catch(() => {})
  try { V = await api('/state'); page = 'home'; if (S().name) chat() } catch (e) {
    if (page !== 'login') { app.innerHTML = `<p class="boot">${esc(e.message)}</p>`; return }
    try { await loadAdmin() } catch { page = 'login' }   // 管理员登录过，直接进账号管理
  }
  render()
})()

// 只更新倒计时按钮，避免每秒重绘答题区。
setInterval(() => { const b = document.querySelector('[data-circle-next]'); if (b) { const wait = circleWait(); b.disabled = !!(wait || busy || Q?.pending); b.textContent = wait ? `再看 ${wait} 秒` : '知道了，继续' } }, 200)
