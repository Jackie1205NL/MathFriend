// 家长端与孩子端共用的约定：题库包格式、题型、金币与照顾规则、模板实例化。
// 家长端（server/kid.js）用它出题，孩子端后端（kid/server/game.js）用它判分，孩子端页面用它显示价格。
// 这个文件不能引用 server/ 或 kid/ 下的任何东西。

import { buildMotion, MOTION_KINDS } from './motion.js'

export const PACK_VERSION = 1
// 家长端和孩子端交换的两种文件（见 rules.md 第 10 节）：题库包由家长端导出、管理员在孩子端导入；答题记录由管理员导出、家长端读入
export const PACK_FORMAT = 'shuban-kid-pack', LOG_FORMAT = 'shuban-kid-log'
export const FORMATS = ['oral', 'first', 'clock', 'estimate', 'steps', 'fix', 'multi', 'word', 'plan', 'stat', 'data', 'column', 'multistep', 'draw', 'choice', 'bins', 'gap', 'split', 'elapsed']   // 孩子端遇到不认识的题型会跳过
export const FORMAT_NAME = { oral: '口算闪答', first: '先算哪一步', clock: '拨钟面', estimate: '先估后算', steps: '递等式分步', fix: '小老师改错', multi: '多空题交卷', word: '应用题三步', plan: '挑战题', stat: '统计表', data: '整理数据', column: '竖式', multistep: '分步应用题', draw: '画线段', choice: '看图选一选', bins: '分段分类', gap: '间隔摆一摆', split: '拆一拆分一分', elapsed: '两个钟面算经过时间' }
export const BASE = { oral: 1, first: 2, clock: 4, estimate: 4, steps: 6, fix: 6, multi: 6, word: 12, plan: 25, stat: 14, data: 6, column: 5, multistep: 25, draw: 6, choice: 4, bins: 8, gap: 8, split: 8, elapsed: 6 }   // 题越长，每分钟赚得略多
export const MIN_SECONDS = { oral: 2, first: 3, clock: 4, estimate: 3, steps: 4, fix: 5, multi: 8, word: 8, plan: 10, stat: 20, data: 8, column: 8, multistep: 15, draw: 4, choice: 3, bins: 6, gap: 10, split: 15, elapsed: 8 }   // 比这还快又答错，算「急着答错」
export const HAS_PROCESS_BONUS = ['word', 'steps', 'estimate', 'multi', 'plan', 'column', 'multistep']   // 这些题型过程做全有 +2
export const LEVELS = ['同构', '略变', '综合']
// 难度阶梯：档位 0 / 1 / 2 时，抽题在三种难度上的比例
export const LEVEL_MIX = [[0.6, 0.3, 0.1], [0.4, 0.4, 0.2], [0.2, 0.5, 0.3]]
export const STORY_PAGES = 16
export const BOSS_SIZE = 4, BOSS_PASS = 3, BOSS_COINS = 30, BOSS_RATE = 0.7   // 本周闯关：周五到周日每天一次，通关后当周停止；固定 4 题、答对 3 题通关，每题原价 7 成，通关另加 30
export const EXTRA_STEP = 5                                   // 加练一次加几题（金币减半）
// 每次同步的题库至少够做多少天（按孩子每天都来算）。家长偶尔没及时更新，孩子也有新题做
export const PACK_DAYS = 14
export const PACK_MARGIN = 1.5                                // 本周闯关和加练也从里面抽，多留五成
export const DAILY_TOTAL = 14                                 // 每天的题量：口算热身 3 + 五个重点组各 2 + 关底题 1（含，本周闯关另算）
export const DAILY_SECTIONS = 3                               // 每天的题分成 3 个题型显示（关底题另算），题型名字从下面的名字里按日期轮换
export const SECTION_NAMES = [
  { name: '小侦探出动', sub: '看清条件，找出线索' }, { name: '动脑筋时间', sub: '想一想，再动笔' }, { name: '柴犬的任务单', sub: '帮小狗完成今天的任务' },
  { name: '数学探险队', sub: '一关一关往前走' }, { name: '稳稳算一算', sub: '一步一步，算对为止' }, { name: '数字魔法屋', sub: '变一变，算出来' },
  { name: '爪印大挑战', sub: '每一步都不能漏' }, { name: '超级小管家', sub: '把数字整理清楚' },
  { name: '柴犬小课堂', sub: '和小狗一起学本领' }, { name: '骨头寻宝站', sub: '做对一题，离骨头近一步' }, { name: '汪汪闯关', sub: '一道一道往前冲' },
  { name: '脑力加油站', sub: '给小脑袋加点油' }, { name: '算术小火车', sub: '一站一站开过去' }, { name: '星星任务', sub: '每做对一题摘一颗星' },
  { name: '聪明小帮手', sub: '帮小狗解决小问题' }, { name: '魔法算盘', sub: '拨一拨，算出来' }, { name: '小狗训练营', sub: '练好本领再出发' },
  { name: '解题大冒险', sub: '遇到难题也不怕' }, { name: '彩虹小路', sub: '一步一步走到头' }, { name: '勇敢小勇士', sub: '再难的题也要试一试' },
  { name: '数学小侦探社', sub: '仔细看，慢慢想' }, { name: '快乐加油站', sub: '做完这一站，奖励多多' }, { name: '尾巴摇一摇', sub: '做对了就摇尾巴' }, { name: '森林小探险', sub: '带着小狗去探路' },
]
export const BOSS_DAILY_MAX = 42                              // 每天的关底题最高金币（含过程奖 +2），本周闯关的 7 成价不受影响
/** 每组每天抽几题：模板没写 daily 时，口算热身（已掌握保温）3 题，其他 2 题 */
export const dailyOf = g => g.daily || (g.bucket === '已掌握保温' ? 3 : 2)
// 围巾戴在哪：各阶段站立图里项圈的位置（占图片宽高的百分比），由 kid/public/pet/s1～s4.webp 量出来
export const SCARF_AT = { 1: { x: 41.1, y: 60.4, w: 37 }, 2: { x: 31.7, y: 57.3, w: 32.8 }, 3: { x: 34.2, y: 57.2, w: 36.8 }, 4: { x: 32.1, y: 54, w: 32.8 } }
export const DIFF = { 同构: 1, 略变: 1.3, 综合: 1.6 }
export const SRC = { 本周重点: 1.5, 往周未过关: 1.2, 下周预习: 1, 已掌握保温: 0.8 }
export const ERROR_TYPES = ['计算失误', '审题', '概念不清', '格式规范', '漏题', '策略缺失']
export const SKILLS = [
  { k: '审题', n: '灵鼻子', s: '审题', badge: 'nose', d: '你圈对关键词时，它会凑过去嗅一嗅，跟着指出来。' },
  { k: '概念不清', n: '排排队', s: '运算顺序', badge: 'queue', d: '它会把先算的那块积木叼起来。' },
  { k: '计算失误', n: '稳稳爪', s: '计算', badge: 'paw', d: '算完先用爪子比一比，估估有几位数。' },
  { k: '格式规范', n: '收尾巴', s: '答句单位', badge: 'tail', d: '答句和单位一个不落，最后摇一下尾巴。' },
  { k: '漏题', n: '巡逻', s: '检查', badge: 'patrol', d: '交卷前绕着作业跑一圈。一整天没有急着答错的题，得 1 点。' },
  { k: '策略缺失', n: '探路', s: '找规律', badge: 'path', d: '画图、列表、找规律。' },
]
export const SKILL_COST = [3, 6, 10]
// 技能点：做出这个习惯攒一次，攒满 SKILL_EVERY 次得 1 点，每个本领每天最多 1 点（巡逻另算：一整天没有急着答错得 1 点）。
// 目标：常练的本领 1 级在第 2～3 周、2 级在第 6～8 周、3 级在第 12～14 周。上线后按真实数据调。
export const SKILL_EVERY = { 审题: 9, 概念不清: 9, 计算失误: 12, 格式规范: 12, 策略缺失: 3 }
// 本领在答题时：1 级提醒每天 3 次，2 级帮忙每天 1 次，3 级守护每周 1 次（每个本领单独算）。孩子点了才用。
export const SKILL_USES = { 1: 3, 2: 1, 3: 1 }
// 每种积木上哪些本领的徽章会亮；L2 是 2 级「帮忙」能用的积木（其他积木上 2 级用不上）
export const SKILL_AT = { 审题: ['circle', 'build', 'goal', 'pickcat', 'tapnum'], 概念不清: ['build', 'chain'], 计算失误: ['chain', 'say', 'fill', 'range', 'blanks', 'table', 'column', 'check'], 格式规范: ['say', 'tapnum'], 漏题: ['say', 'blanks', 'spot', 'table', 'tapnum', 'column', 'check'], 策略缺失: ['goal', 'build'] }
export const SKILL_L2 = { 审题: ['circle'], 概念不清: ['chain'], 计算失误: ['chain', 'say', 'fill', 'table', 'column'], 格式规范: ['say'], 漏题: ['say', 'blanks', 'table', 'tapnum', 'column'], 策略缺失: ['goal'] }
// 题型默认由哪些积木拼成；word / plan 的模板可以写 flow 改（只能从默认里删步骤，不能换顺序）
export const FLOWS = { oral: ['fill'], first: ['first'], clock: ['clock'], estimate: ['range', 'fill'], steps: ['chain'], fix: ['spot', 'fill'], multi: ['blanks'], word: ['circle', 'build', 'chain', 'say'], plan: ['circle', 'goal', 'build', 'chain', 'say'], data: ['circle', 'tapnum'], column: ['column'], draw: ['draw'], choice: ['choose'], bins: ['bins'], gap: ['place', 'blanks'], split: ['share', 'blanks'], elapsed: ['blanks'] }   // stat 的积木按小问由模板定；bins 的 count 模式在题上写 flow: ['blanks']
/** 一道题实际的积木：没有分段的旧题（比如以前生成的挑战题）跳过圈关键词 */
export const flowOf = it => (it.flow || FLOWS[it.format]).filter(b => b !== 'circle' || it.segs)
export const STEP_NAME = { fill: '填得数', first: '先算哪一步', clock: '拨时针', range: '估一估', chain: '一行一行算', spot: '找错行', blanks: '填空', circle: '圈关键词', goal: '先求什么', build: '列式', say: '写答句', table: '填统计表', pickcat: '选一类', tapnum: '找出来再数', column: '列竖式', check: '验算', draw: '画一画', choose: '选一选', bins: '分一分', place: '摆一摆', share: '拆一拆分一分' }
export const GOODS = [
  { k: 'cookie', n: '骨头饼干', d: '饱食 ＋10', p: 10, kind: 'food', full: 10 },
  { k: 'rice', n: '鸡肉蔬菜饭', d: '饱食 ＋35', p: 40, kind: 'food', full: 35 },
  { k: 'bento', n: '豪华便当', d: '饱食 ＋70，心情 ＋10', p: 80, kind: 'food', full: 70, mood: 10 },
  { k: 'soap', n: '泡泡香皂', d: '洗一次澡，清洁 ＋50', p: 30, kind: 'soap', clean: 50 },
  { k: 'ball', n: '暖阳小球', d: '能玩 4 次，每次心情 ＋15', p: 50, kind: 'toy', uses: 4, mood: 15 },
  { k: 'disc', n: '天蓝飞盘', d: '能玩 5 次，每次心情 ＋20', p: 80, kind: 'toy', uses: 5, mood: 20 },
  { k: 'scarf', n: '蓝色围巾', d: '装扮，买了就戴上，可在衣橱更换', p: 220, kind: 'keep', img: 1 },
  { k: 'curtain', n: '粉色小窗帘', d: '小屋家具', p: 400, kind: 'keep', img: 1 },
  // 地点摆设：地方开放后才能买，买了摆在那里
  { k: 'house', n: '森林木屋', d: '摆在院子', p: 450, kind: 'keep', place: 'yard' },
  { k: 'swing', n: '枫叶秋千', d: '摆在院子', p: 350, kind: 'keep', place: 'yard' },
  { k: 'flower', n: '木箱花园', d: '摆在院子', p: 200, kind: 'keep', place: 'yard' },
  { k: 'kite', n: '秋风菱形风筝', d: '摆在公园', p: 300, kind: 'keep', place: 'park' },
  { k: 'mat', n: '格纹野餐垫', d: '摆在公园', p: 250, kind: 'keep', place: 'park' },
  { k: 'pond', n: '睡莲小池', d: '摆在公园', p: 450, kind: 'keep', place: 'park' },
  { k: 'snowman', n: '围巾雪人', d: '摆在雪山', p: 250, kind: 'keep', place: 'snow' },
  { k: 'sled', n: '暖木雪橇', d: '摆在雪山', p: 400, kind: 'keep', place: 'snow' },
  { k: 'stove', n: '森林暖炉', d: '摆在雪山', p: 350, kind: 'keep', place: 'snow' },
  // 月度限定：只在当月卖
  { k: 'bow', n: '枫叶领结', d: '装扮，戴在项圈上', p: 180, kind: 'keep', month: 10 },
  { k: 'hat', n: '星星毛线帽', d: '装扮，软软的针织帽，可在衣橱更换', p: 220, kind: 'keep', month: 11 },
  { k: 'pillow', n: '晚安饺子抱枕', d: '放在小屋里', p: 160, kind: 'keep', month: 12 },
  { k: 'lantern', n: '爪印福灯', d: '挂在小屋里', p: 200, kind: 'keep', month: 1 },
]
export const DECAY = { full: 25, mood: 22, clean: 15 }            // 每天下降多少，照顾一天约 55 金币
export const NEED_FLOOR = 0
export const PATS_PER_DAY = 3
// 每只小狗每天固定抽一个入睡时刻，刷新不会重抽。统一按北京时间，次日 07:00 起床。
export const needsRest = needs => ['full', 'mood', 'clean'].every(k => needs[k] < 30)
export function bedtimeMinutes(date, seed = 'main') {
  let h = 2166136261
  for (const c of `${seed}:${date}:bed`) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  h ^= h >>> 16
  return 21 * 60 + 30 + (h >>> 0) % 61
}
export function petRest(ms, seed = 'main') {
  const local = new Date(Number(ms) + 8 * 3600000), date = local.toISOString().slice(0, 10)
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes(), bed = bedtimeMinutes(date, seed)
  const night = minute < 7 * 60 ? addDays(date, -1) : date
  return { seed, bedtime: `${Math.floor(bed / 60)}:${String(bed % 60).padStart(2, '0')}`, sleeping: minute < 7 * 60 || minute >= bed, night }
}
export const wornAccessory = (s, slot) => s.outfit?.[slot] ?? (slot === 'neck' ? (s.own.scarf ? 'scarf' : s.own.bow ? 'bow' : '') : s.own.hat ? 'hat' : '')
export const POSE_MS = 4500                                        // 动作图停留多久

// ---------- 学期 ----------
// 一个学期一份配置。下学期只换这里（id 不同就会让旧宠物毕业、住进老朋友墙）和素材。
// 长大要同时满足：陪伴天数够了（做完当天任务算 1 天，周末也算），并且到了最早日期。
export const SEASON = {
  id: '2026-秋', pet: '柴犬',
  start: '2026-10-05', finale: '2027-01-20', ceremony: '2027-01-22',
  end: '2027-01-22',            // 这天以后陪伴天数不再增加
  next: '2027-02-22',           // 下学期开学（家长确认后改）：换新宠物
  stages: [
    { n: '小窝' },
    { n: '幼犬', days: 0, from: '2026-10-05', place: 'home' },
    { n: '少年', days: 6, from: '2026-10-24', place: 'yard' },
    { n: '青年', days: 16, from: '2026-11-21', place: 'park' },
    { n: '成年', days: 25, from: '2026-12-26', place: 'snow' },
  ],
}
export const STAGES = SEASON.stages
/** 当前阶段：0 小窝，1～4 幼犬到成年。minStage 是旧存档迁移时保留的阶段，不退回。 */
export function stageOf(s, date) {
  if (!s.hatched) return 0
  let st = 1
  for (let i = 2; i < STAGES.length; i++) if ((s.days || 0) >= STAGES[i].days && date >= STAGES[i].from) st = i
  return Math.max(st, Math.min(4, s.minStage || 0))
}
export const PLACES = [
  { k: 'home', n: '小屋', st: 1, sub: '一开始就有' },
  { k: 'yard', n: '院子', st: 2, trip: 0, sub: '秋天的落叶和木栅栏', finds: ['一片很红的枫叶', '一颗圆圆的橡子', '一根小树枝'] },
  { k: 'park', n: '公园', st: 3, trip: 20, sub: '草坡、风筝和小池塘', finds: ['一根漂亮的羽毛', '一颗松果', '一片银杏叶'] },
  { k: 'snow', n: '雪山', st: 4, trip: 30, sub: '冬天的雪地和松树', finds: ['一个圆滚滚的雪球', '一串小鸟脚印', '一颗冻住的松果'] },
  { k: 'hall', n: '毕业礼堂', finale: true, sub: '1 月 20 日开放，周五 1/22 毕业典礼' },
]
/** 场景开放：小狗醒来以后，到了这个场景的开放日期就开放，不再要求陪满多少天（2026-12-10 家长要求）；毕业礼堂按日期 */
export const placeOpen = (p, st, date) => p.finale ? date >= SEASON.finale : st >= 1 && date >= (STAGES[p.st].from || SEASON.start)
export const TRIP_MOOD = 20
export const JAR = { goal: 1500, step: 100, sig: 10 }              // 储蓄罐「毕业旅行基金」，10 枚可兑换 1 个签名（只显示，不取出）
// 明信片：每个地方 4 张；地点与索引对应独立旅行插画，v 保留兼容。
export const POSTCARDS = {
  yard: [{ t: '院子里的第一片红叶', v: 'sun' }, { t: '和{name}一起扫落叶', v: 'leaves' }, { t: '傍晚的木栅栏', v: 'dusk' }, { t: '小鸟飞过枫树', v: 'birds' }],
  park: [{ t: '公园的早晨', v: 'sun' }, { t: '雨后的彩虹', v: 'rainbow' }, { t: '一群小鸟', v: 'birds' }, { t: '草坡上看星星', v: 'night' }],
  snow: [{ t: '第一场雪', v: 'snow' }, { t: '雪地里的太阳', v: 'sun' }, { t: '傍晚的雪山', v: 'dusk' }, { t: '冬夜的星空', v: 'night' }],
}
export const addDays = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * 86400000).toISOString().slice(0, 10)
export const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)
const hashDay = s => { let h = 7; for (const ch of s) h = (h * 31 + ch.codePointAt(0)) >>> 0; return h }
/** 明信片日：按学期种子排好，从第 3 天起，每张之后隔 1 或 2 天出下一张。 */
export const POSTCARD_DAYS = (() => { const out = []; for (let d = addDays(SEASON.start, 2); d <= SEASON.next; d = addDays(d, 2 + hashDay(SEASON.id + d) % 2)) out.push(d); return out })()
// 把戏：学会一级本领多一个（复用动作图），台词里 {kid} 是孩子的名字
export const TRICKS = [
  { k: '计算失误', n: '握手', pose: 'shake', say: '握握手！{kid}，算完先用爪子比一比。' },
  { k: '审题', n: '嗅嗅找东西', anim: 'sniff', say: '嗅嗅嗅……关键词就藏在这里！' },
  { k: '格式规范', n: '摇尾巴转圈', pose: 'wag', anim: 'spin', say: '答句写完、单位带上，最后摇一下尾巴！' },
  { k: '漏题', n: '绕小屋巡逻', anim: 'walk', say: '绕小屋跑一圈，看看有没有落下的。' },
  { k: '概念不清', n: '叼积木排队', pose: 'catch', say: '先算括号里的，我把这块叼到最前面。' },
  { k: '策略缺失', n: '带路', pose: 'catch', anim: 'hop', say: '跟我来，下一站在地图上亮着呢！' },
]
/** 每日小事件：按日期，每天最多一件。奖励 5 金币或一张照片（记进日记）。 */
export function eventOf(date, extraBlocks) {
  const m = +date.slice(5, 7), md = date.slice(5)
  if (extraBlocks && hashDay('blk' + date) % 3 === 0) return { k: 'blocks', t: '积木撒了一地', b: '帮它排排队', done: '积木按从小到大排好了，{name}一块一块叼回盒子里。' }
  if (m === 10) return { k: 'leaf', t: '窗外飘进来几片落叶', b: '扫一扫', done: '扫干净了！最红的那片，{name}夹进了日记里。' }
  if (m === 11) return { k: 'bird', t: '一只小麻雀落在窗台上', b: '撒点面包屑', done: '小麻雀吃饱飞走了，{name}看了好久。' }
  if (md >= '12-21' && md <= '12-22') return { k: 'dumpling', t: '冬至到了，一起包饺子', b: '包一个', done: '包了一个歪歪的饺子，{name}说最好看。' }
  if (m === 12) return { k: 'snow', t: '下雪啦！', b: '堆个小雪球', done: '雪球圆滚滚的，{name}用鼻子顶来顶去。' }
  if (m === 1 && md <= '01-03') return { k: 'calendar', t: '新年到了，挂上新日历', b: '挂起来', done: '新日历挂好了，{name}在 1 月 22 日上画了个圈。' }
  if (m === 1 || m === 2) return { k: 'couplet', t: '快过年了，写一副春联', b: '帮忙按纸', done: '春联贴好啦，{name}的爪印也在上面。' }
  return null
}
export const EVENT_COINS = 5
/** 名字：去掉控制字符和尖括号，最多 6 个字。页面显示前还会转义。 */
export const cleanName = v => [...String(v ?? '').replace(/[\u0000-\u001f<>&"'`]/g, '').trim()].slice(0, 6).join('')

/** 一道题答对后给多少金币。q：首答 1，订正 0.5（选择类 0.3），看讲解后 0.3，没答对 0；pb：过程奖。 */
export function coinsFor(price, q, pb = 0) {
  const core = q ? Math.max(1, Math.round(price * q)) : 0
  return { core, c: core + (q ? pb : 0) }
}
/** 只在生成时按真实算式估计口算负担；故事题干及旧题库 price 不参与重新定价。 */
function oralBase(expression) {
  if (typeof expression !== 'string' || !/^[\d\s+−×÷*/()（）-]+$/.test(expression)) return BASE.oral
  const tokens = toTokens(expression)
  if (!validExpr(tokens)) return BASE.oral
  const steps = exprSteps(tokens)
  if (!steps?.length) return BASE.oral
  if (steps.length > 1) return 5
  let [a, op, b] = steps[0].t.slice(steps[0].k - 1, steps[0].k + 2)
  const core = n => { while (n && n % 10 === 0) n /= 10; return n }
  if (op === '×') {
    if (!a || !b || a === 1 || b === 1) return 1
    a = core(a); b = core(b)
    return a <= 9 && b <= 9 ? 1 : Math.max(a, b) < 100 ? 3 : 4
  }
  if (op === '÷') {
    if (!a || b === 1 || core(a / b) <= 9 && core(b) <= 9) return 1
    while (a % 10 === 0 && b % 10 === 0) { a /= 10; b /= 10 }
    return a < 100 ? 3 : 4
  }
  if (!a || !b || op === '−' && a === b) return 1
  while (a % 10 === 0 && b % 10 === 0) { a /= 10; b /= 10 }
  let active = 0, carry = 0, exchanged = false
  while (a || b) {
    const x = a % 10, y = b % 10
    if (op === '+' ? x && y || carry : y || carry) active++
    carry = op === '+' ? +(x + y + carry >= 10) : +(x - carry < y)
    exchanged ||= !!carry; a = Math.floor(a / 10); b = Math.floor(b / 10)
  }
  return active <= 1 ? 1 : Math.min(4, active + Number(exchanged))
}
export const priceOf = (format, level, bucket, boost, boss, expression) => {
  const base = format === 'oral' ? oralBase(expression) : BASE[format]
  return boss
    ? Math.min(base * (DIFF[level] || 1), BOSS_DAILY_MAX - (HAS_PROCESS_BONUS.includes(format) ? 2 : 0))
    : base * (DIFF[level] || 1) * (bucket === '本周重点' && boost ? boost : SRC[bucket] || 1)
}
export const maxCoins = it => Math.round(it.price) + (HAS_PROCESS_BONUS.includes(it.format) ? 2 : 0)

// ---------- 模板实例化 ----------
const hashStr = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0), 16777619); return h >>> 0 }
/** 选项按题目 id 固定打乱（同一道题每次顺序一样）：模板里正确项写在哪都行，孩子不能靠「选第一个」蒙对 */
const mix = (a, key) => a.map((x, i) => [hashStr(`${key}|${i}`), x]).sort((p, q) => p[0] - q[0]).map(p => p[1])
/** 选择题选项里的小图：只收一小段纯 svg，不能有脚本、事件、链接、嵌入内容 */
export const svgOk = s => /^<svg[\s>]/.test(s.trim()) && s.length <= 3000 && !/<script|<foreignObject|<image|<use|\son\w+\s*=|javascript:|href\s*=/i.test(s)
const rng = seed => () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }

/** 只允许数字、四则运算、括号和比较，算式里的 × ÷ − 会先换成 JS 写法。 */
export function evalExpr(expr) {
  const js = String(expr).replace(/×/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/（/g, '(').replace(/）/g, ')').replace(/\s/g, '')
  if (!/^[\d+\-*/%().<>=!&|]+$/.test(js)) return NaN
  try { const v = Function(`"use strict";return (${js})`)(); return typeof v === 'boolean' ? v : Number(v) } catch { return NaN }
}
const fill = (s, v) => String(s ?? '').replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m)
export const pretty = s => String(s).replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−').replace(/\s*([+−×÷])\s*/g, ' $1 ').trim()
const okAnswer = a => Number.isInteger(a) && a >= 0 && a < 100000
/** 讲解里「49+2＝（49＋2） 人」：等号两边是同一个算式（模板想写算出来的数，却把式子又抄了一遍）。交换律「4×3＝3×4」不算 */
const copiedEq = text => [...String(text).matchAll(/([\d\s+＋\-−×÷*/（）()]+)[=＝]([\d\s+＋\-−×÷*/（）()]+)/g)].some(m => {
  const norm = x => x.replace(/＋/g, '+').replace(/[−-]/g, '−').replace(/[（）()\s]/g, '')
  const l = norm(m[1]), r = norm(m[2])
  return /\d[+−×÷*/]\d/.test(r) && l.endsWith(r)
})

// ---------- 算式：两端共用（页面生成递等式，后端判分） ----------
// 算式写成记号数组：数是 number，符号是 '+' '−' '×' '÷' '(' ')'
export const isOp = x => typeof x === 'string' && '+−×÷'.includes(x)
const isNum = x => typeof x === 'number'
/** "100 − 12 × 3" → [100, '−', 12, '×', 3] */
export const toTokens = str => (String(str).replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−').replace(/（/g, '(').replace(/）/g, ')').match(/\d+|[+−×÷()]/g) || []).map(x => /\d/.test(x) ? Number(x) : x)
export const showExpr = t => (t || []).join(' ').replace(/\( /g, '(').replace(/ \)/g, ')')
export function validExpr(t) {
  let i = 0
  const term = () => { if (isNum(t[i])) { i++; return true } if (t[i] === '(') { i++; if (!expr()) return false; if (t[i] !== ')') return false; i++; return true } return false }
  const expr = () => { if (!term()) return false; while (isOp(t[i])) { i++; if (!term()) return false } return true }
  return Array.isArray(t) && t.length > 0 && expr() && i === t.length
}
export const calcOp = (a, op, b) => op === '+' ? a + b : op === '−' ? a - b : op === '×' ? a * b : b && a % b === 0 ? a / b : NaN
/** 去掉只包着一个数的括号 */
export function stripParens(t) { t = [...t]; for (let i = 0; i + 2 < t.length; i++) if (t[i] === '(' && isNum(t[i + 1]) && t[i + 2] === ')') { t.splice(i, 3, t[i + 1]); i = -1 } return t }
/** 该先算的运算符的下标：最里面的括号，再乘除，再加减，都从左往右 */
export function nextOp(t) {
  let lo = 0, hi = t.length - 1
  const j = t.indexOf(')'); if (j >= 0) { hi = j - 1; lo = t.lastIndexOf('(', j) + 1 }
  for (const set of ['×÷', '+−']) for (let k = lo; k <= hi; k++) if (isOp(t[k]) && set.includes(t[k])) return k
  return -1
}
/** 能点的符号：两边都是数 */
export const canTap = (t, k) => isOp(t[k]) && isNum(t[k - 1]) && isNum(t[k + 1])
/** 算 t 里第 k 个符号，返回下一行 */
export const reduceAt = (t, k, v = calcOp(t[k - 1], t[k], t[k + 1])) => stripParens([...t.slice(0, k - 1), v, ...t.slice(k + 2)])
/** 按正确顺序算到底，返回递等式各行 [{ t, k, v }]；算不下去（除不尽、负数）返回 null */
export function exprSteps(t) {
  if (!validExpr(t)) return null
  t = stripParens(t); const out = []
  while (t.length > 1) { const k = nextOp(t); if (k < 0) return null; const v = calcOp(t[k - 1], t[k], t[k + 1]); if (!Number.isInteger(v) || v < 0) return null; out.push({ t, k, v }); t = reduceAt(t, k, v) }
  return out
}
/**
 * 竖式：a op b（加、减，或乘一位数）。返回从个位往左的每一格：digit 是得数这一位（trap 是忘了进位 / 退位会写成的数），
 * carry 是写在这一位上面的进位（乘法、加法）或退位（减法）小格，v 为 0 表示不用写。
 */
export function columnLayout(a, op, b) {
  const da = String(a).split('').reverse().map(Number), db = String(b).split('').reverse().map(Number), cells = []
  let c = 0
  if (op === '×') {
    if (b > 9) return null
    da.forEach((d, i) => { const p = d * b + c, raw = (d * b) % 10; cells.push({ kind: 'digit', col: i, v: p % 10, trap: c && raw !== p % 10 ? raw : null, cin: c }); c = Math.floor(p / 10); if (i < da.length - 1) cells.push({ kind: 'carry', col: i + 1, v: c }) })
    if (c) cells.push({ kind: 'digit', col: da.length, v: c, cin: 0 })
  } else if (op === '+') {
    const n = Math.max(da.length, db.length)
    for (let i = 0; i < n; i++) { const raw = (da[i] || 0) + (db[i] || 0), p = raw + c; cells.push({ kind: 'digit', col: i, v: p % 10, trap: c && raw % 10 !== p % 10 ? raw % 10 : null, cin: c }); c = Math.floor(p / 10); if (i < n - 1) cells.push({ kind: 'carry', col: i + 1, v: c }) }
    if (c) cells.push({ kind: 'digit', col: n, v: c, cin: 0 })
  } else if (op === '−') {
    if (a < b) return null
    const out = []
    for (let i = 0; i < da.length; i++) { let d = da[i] - (db[i] || 0) - c, nb = 0; if (d < 0) { d += 10; nb = 1 } out.push({ kind: 'digit', col: i, v: d, trap: c ? (d + 1) % 10 : null, cin: c }); c = nb; if (i < da.length - 1) out.push({ kind: 'carry', col: i + 1, v: c }) }
    // 得数最高位是 0 的不写
    let top = da.length - 1; while (top > 0 && out.find(x => x.kind === 'digit' && x.col === top).v === 0) top--
    cells.push(...out.filter(x => x.kind === 'carry' || x.col <= top))
  } else return null
  return cells
}
/**
 * 除法竖式（除数一位）：返回 { q: 每一位商（还没开始商的位是 null）, rows: 下面各行 [{ kind: 'prod' | 'rem', v, col }], rem }。
 * col 是这一行最后一位对齐到被除数的第几位（从左数，0 起）。商中间是 0 的那一步不写乘积，直接落下一位。
 */
export function divLayout(a, d) {
  const ds = String(a).split('').map(Number), n = ds.length, q = [], steps = []
  let r = 0, started = false
  ds.forEach((x, j) => {
    const cur = r * 10 + x
    if (!started && cur < d && j < n - 1) { q.push(null); r = cur; return }
    started = true
    const qd = Math.floor(cur / d); q.push(qd); steps.push({ col: j, cur, q: qd, prod: qd * d }); r = cur - qd * d
  })
  const S = steps.filter((st, k) => k === 0 || st.q > 0), rows = []
  S.forEach((st, k) => { rows.push({ kind: 'prod', v: st.prod, col: st.col }); const nx = S[k + 1]; rows.push(nx ? { kind: 'rem', v: nx.cur, col: nx.col } : { kind: 'rem', v: r, col: n - 1 }) })
  return { q, rows, rem: r, zeroMid: steps.some((st, k) => k > 0 && k < steps.length - 1 && st.q === 0), zeroEnd: steps.length > 1 && steps.at(-1).q === 0 }
}
export function exprValue(t) { if (!validExpr(t)) return NaN; const st = exprSteps(t); return st ? (st.length ? st.at(-1).v : stripParens(t)[0]) : NaN }
const sameNums = (a, b) => JSON.stringify(a.filter(isNum).sort((x, y) => x - y)) === JSON.stringify(b.filter(isNum).sort((x, y) => x - y))
export { sameNums }

/**
 * 应用题的题干分段（圈关键词用）。模板写了 segs 就用模板的（k 关键词、n 噪音）；
 * 没写就按逗号、句号、问号切开：带数的句子和问句算关键词，其他的不算错也不算对。
 */
function segsOf(t, text, v) {
  const big = Array.isArray(t.segs) ? t.segs.map(s => ({ t: fill(s.t, v), ...(s.k ? { k: s.k === 2 ? 2 : 1 } : {}), ...(s.n ? { n: 1 } : {}), ...(s.target === 'unit' ? { target: 'unit' } : {}) }))     // k: 2 必圈，k: 1 帮助理解
    : (String(text).match(/[^，。？！；,.?!;]+[，。？！；,.?!;]?/g) || [text]).map(x => ({ t: x, ...(/[\d一二两三四五六七八九十百千半倍]|？|\?/.test(x) ? { k: 1 } : {}) }))
  return Array.isArray(t.segs) ? big : big.flatMap(midSegs)      // 模板按短语写好的 segs 原样用；没写的才由程序切
}
// 圈关键词的切法：整句太粗（句句都是关键词，圈了等于没圈），切到词又太细（容易漏圈白扣分）。
// 折中：每句在「数 + 单位」或提示词前断开，前面的铺垫成一段、关键的成一段（一直到下一个关键处或句末）；
// 挨着的关键处合成一段（「每隔 3 小时」）；问句只分「铺垫 | 问的部分」两段。铺垫段能点，不算对也不算错
const UNITS = '千米|厘米|分米|毫米|千克|小时|分钟|元|角|分|米|克|吨|时|秒|天|周|月|年|岁|人|个|只|本|支|盒|箱|袋|瓶|张|辆|台|棵|朵|块|件|页|道|题|次|倍|名|位|条|头|双|套|层|排|行|组|份|杯|包|把|根|枝|颗|场|节|段|间|座|架|筐|捆|束|堆|圈|步'
const CUES = '平均分|平均|一共|总共|一半|还剩|剩下|还差|还要|每隔|每|几倍|超过|不少于|不到|少于|至少|最多|最少|比(?!赛|较|如)'
const HIT = new RegExp(`\\d+(?:[.:：]\\d+)?\\s*(?:${UNITS})?|[二两三四五六七八九十百千][一二两三四五六七八九十百千]*(?:${UNITS})|第\\s*\\S{1,3}?\\s*次|(?:多少|几)(?:${UNITS})?|${CUES}`, 'g')
export function midSegs(seg) {
  const hits = [...seg.t.matchAll(HIT)].map(m => [m.index, m.index + m[0].length])
  if (!hits.length || seg.n) return [seg]      // 噪音句整句一段
  const ask = /[？?]\s*$/.test(seg.t), starts = []
  for (const [a, e] of hits) if (!starts.length || /[，。,.；;]/.test(seg.t.slice(starts.at(-1).e, a)) || seg.t.slice(starts.at(-1).e, a).replace(/\s/g, '').length > 2) starts.push({ a, e }); else starts.at(-1).e = e     // 隔得很近的并成一段
  const keys = ask ? [{ a: starts[0].a, e: seg.t.length }] : starts, out = []
  let at = 0
  keys.forEach((x, i) => {
    // 关键段从这个关键处到句中的标点为止（标点归它），后面到下一个关键处之间的字是下一段的铺垫
    const stop = Math.min(keys[i + 1]?.a ?? seg.t.length, (() => { const m = seg.t.slice(x.e).search(/[，。,.；;？?！!]/); return m < 0 ? seg.t.length : x.e + m + 1 })())
    let pre = seg.t.slice(at, x.a)
    if (pre && pre.replace(/[\s，。,.]/g, '').length < 2) { x = { ...x, a: at }; pre = '' }     // 铺垫太短（一两个字）就并进关键段
    if (pre) out.push({ t: pre, key: false })
    out.push({ t: seg.t.slice(x.a, stop), key: true }); at = stop
  })
  if (at < seg.t.length) out.push({ t: seg.t.slice(at), key: false })
  if (out.length < 2) return [seg]
  return out.map(x => ({ t: x.t, ...(seg.k && x.key ? { k: 1 } : {}), ...(seg.n ? { n: 1 } : {}) }))
}
/**
 * 圈关键词的客观依据：标记是谁写的（模板、别的 AI、手工）都不能只信，要拿题目本身核对。
 * 依据只有两条：列式要用的数写在题干哪一段（数字卡对应的段，噪音句不算），问的是什么在哪一段。
 * 返回 { nums: [段号], ask: 段号 | -1 }；没有算式可依据的题型（统计表、钟面等）返回 null。
 */
export function segAnchors(it) {
  const segs = it.segs
  if (!Array.isArray(segs) || !segs.length) return null
  let nums
  if (it.chips) nums = it.chips.map(c => c.v)
  else if (it.parts) nums = it.parts.flatMap(P => (P.tk || []).filter((x, i) => typeof x === 'number' && i !== P.prevAt))
  else return null
  const used = new Set(), at = new Set()
  for (const [j, n] of nums.entries()) {
    const match = sg => sg && !sg.n && new RegExp(`(^|\\D)${n}(\\D|$)`).test(sg.t), source = it.chips?.[j]?.seg
    // 数字卡已有来源时先用来源；重复使用同一个数无需误标另一处同值叙述。
    const i = Number.isInteger(source) && source >= 0 && match(segs[source]) ? source : segs.findIndex((sg, k) => !used.has(k) && match(sg))
    if (i >= 0) { used.add(i); at.add(i) }
  }
  let ask = -1; segs.forEach((sg, j) => { if (!sg.n && /多少|几/.test(sg.t)) ask = j })
  return { nums: [...at].sort((a, b) => a - b), ask }
}
const JUSTIFIED = new RegExp(`${HIT.source}|倍|共|送|剩|差|平均|半|每|比(?!赛|较|如)|超过|不到|不足|至少|最多|最少|多出|少了|多了|增加|减少|同一|一样重|原路|往返|来回|装满|充满|全天|空[盒杯盆瓶桶箱]|总路程`)
const DECISIVE = /一共|总共|每隔|几倍|平均分|还剩|剩下|还差|至少|最多|最少/
const plain = t => String(t ?? '').replace(/[\s，。,.；;？?！!]/g, '')
const SIMPLE_ASK = new RegExp(`^(?:的)?(?:有|是|为)?(?:多少|几)(?:${UNITS}|钱|时间|长度|质量|重量)(?:呢|呀)?$`)
const UNIT_ONLY = new RegExp(`^(?:${UNITS})$`)
const optionalCircleText = t => SIMPLE_ASK.test(plain(t)) || UNIT_ONLY.test(plain(t))
const unitAsk = (text, it) => typeof it?.unit === 'string' && ['几' + it.unit, '多少' + it.unit].includes(plain(text).replace(/^(?:的)?(?:有|是|为)?/, ''))
const unitTarget = (seg, it) => it?.format === 'data' && it.keyword_policy === 'curated' && seg.k === 2 && seg.target === 'unit' &&
  typeof it.unit === 'string' && ['几' + it.unit, '多少' + it.unit].includes(plain(seg.t))
/** 精审data可显式指定短单位目标；未标记的普通问句可选，标点不参与判分。 */
export const circleRole = (seg, it) => !/[\p{L}\p{N}]/u.test(String(seg?.t || '')) ? 'ignore' : seg.n ? 'context'
  : unitTarget(seg, it) ? 'must' : seg.target === 'unit' || optionalCircleText(seg.t) || unitAsk(seg.t, it) || (it?.unit && it.unit === plain(seg.t)) ? 'support' : seg.k === 2 ? 'must' : seg.k ? 'support' : 'context'

/**
 * 应用题里「问的是什么」那一段：圈关键词时先圈它（孩子常常没读到问句就动手）。
 * 取最后一段带「多少 / 几」且能圈的段；没有就取最后一段必圈的段。噪音句不算。找不到返回 -1。
 */
export function askSeg(it) {
  const segs = it?.segs
  if (!Array.isArray(segs) || !segs.length) return -1
  let j = -1
  segs.forEach((sg, i) => { if (!sg.n && ['must', 'support'].includes(circleRole(sg, it)) && /多少|几/.test(sg.t)) j = i })
  if (j < 0) segs.forEach((sg, i) => { if (circleRole(sg, it) === 'must') j = i })
  return j
}

// 按原文从句检查覆盖，纯标点另切成seg或添加长背景句都不会掩盖整句标记。
function wholeCoreClauses(segs, it) {
  let text = '', marked = 0, count = 0
  const finish = () => {
    const clause = /(?:有|运入|运走|借出|卖出|买来|买了|加入|增加|减少|重|长|高)\d/.test(text) || /(?:还剩|一共|总共).*(?:多少|几)/.test(text)
    if (text && marked / text.length >= 0.9 && clause && !/^每/.test(text)) count++
    text = ''; marked = 0
  }
  for (const seg of segs) for (const ch of String(seg.t || '')) {
    if (/[，。！？；,.!?;]/.test(ch)) finish()
    else if (/[\p{L}\p{N}]/u.test(ch)) { text += ch; if (circleRole(seg, it) === 'must') marked++ }
  }
  finish(); return count
}
/**
 * 核对一道题的关键词标记。fix 是可以直接改的（客观依据明确），warn 只提醒（要回去看模板）。
 * - 默认模板补数字卡来源与有意义的问句；精审模板保留人工重点，data可显式标明独立数量单位目标。
 * - 必圈的段里既没有数、也没有决定怎么算的词 → 降成帮助理解（误标：孩子漏圈会被无故扣金币）
 */
export function auditSegs(it) {
  const segs = it.segs, fix = [], warn = []
  if (!Array.isArray(segs) || !segs.length) return { fix, warn }
  const A = segAnchors(it), anchor = new Set(A ? [...A.nums, ...(A.ask >= 0 ? [A.ask] : [])] : [])
  const curated = it.keyword_policy === 'curated'
  if (A && !curated) {
    A.nums.forEach(i => { if (segs[i].k !== 2) fix.push({ i, k: 2, why: '列式要用的数没标必圈' }) })
    if (A.ask >= 0 && !optionalCircleText(segs[A.ask].t) && segs[A.ask].k !== 2) fix.push({ i: A.ask, k: 2, why: '问的是什么没标必圈' })
    segs.forEach((sg, i) => { if (sg.k === 2 && !anchor.has(i) && !JUSTIFIED.test(sg.t)) fix.push({ i, k: 1, why: '必圈的段里没有数，也没有决定怎么算的词' }) })
    const nums = new Set((it.chips || []).map(c => c.v))
    segs.forEach(sg => { if (sg.n && [...nums].some(n => new RegExp(`(^|\\D)${n}(\\D|$)`).test(sg.t))) warn.push('噪音句里的数和列式要用的数一样，孩子分不清') })
  }
  const after = segs.map((sg, i) => { const f = fix.find(x => x.i === i); return f ? { ...sg, k: f.k } : sg })
  const meaningful = after.filter(sg => circleRole(sg, it) !== 'ignore'), must = meaningful.filter(sg => circleRole(sg, it) === 'must')
  if (it.format !== 'stat' && it.format !== 'clock') {
    if (must.length > 6) warn.push(`必圈有 ${must.length} 处，太多了（一般 3～5 处）`)
    else if (A && !curated && must.length < 2) warn.push('必圈不到 2 处')
    if (must.some(sg => plain(sg.t).length > 16)) warn.push('有必圈的段太长（整句都当关键词），再切短一点')
    if (wholeCoreClauses(after, it) >= 3) warn.push('多个完整叙述或问句几乎整句标为核心，请按数量关系与所求对象复核，不要靠增加噪音或拆标点降低覆盖率')
    const all = meaningful.reduce((n, sg) => n + plain(sg.t).length, 0), key = meaningful.reduce((n, sg) => n + (sg.k ? plain(sg.t).length : 0), 0)
    // 所有文字确有数学作用时允许全选；有多余标注才提醒，不要求编造噪音来压低比例。
    if (all && key / all > 0.7 && meaningful.some(sg => sg.k && !JUSTIFIED.test(sg.t) && !optionalCircleText(sg.t))) warn.push('句句都是关键词，圈了等于没圈')
    if (meaningful.some(sg => sg.k === 2 && optionalCircleText(sg.t) && !unitTarget(sg, it))) warn.push('普通问句或单独量词无需设为必圈，宜作为可选提示')
    if (curated && !must.length) warn.push('精审题缺少决定算法或所求目标的核心短语')
    if (A && !curated && A.ask < 0) warn.push('没找到「问的是什么」那一段（要含「多少」或「几」）')
    after.forEach(sg => { if (!sg.k && !sg.n && DECISIVE.test(sg.t) && !/\d/.test(sg.t)) warn.push(`「${sg.t.trim()}」像是决定怎么算的词，没标必圈`) })
    if (it.format === 'data') {
      const number = Number.isFinite(it.over) ? String(it.over) : '\\d+'
      const before = { over: '(?:超过|大于|高于)', under: '(?:少于|不到|低于|小于)', atleast: '(?:不少于|至少|不低于)' }[it.kind] || '(?:超过|大于|高于|少于|不到|低于|小于|不少于|至少|不低于)'
      const predicate = new RegExp(`^(?:${before}${number}(?:${UNITS})?${it.kind === 'atleast' ? `|${number}(?:${UNITS})?及以上` : ''})$`)
      if (!must.some(sg => predicate.test(plain(sg.t)))) warn.push('筛选条件应是一个完整核心短语：比较词与界限数；不要把成绩叙述或普通问句整句设为必圈')
      if (must.some(sg => !predicate.test(plain(sg.t)) && !unitTarget(sg, it))) warn.push('筛选题核心应是比较条件和独立的数量单位目标，记录说明不宜整句强制圈选')
      if (curated && !must.some(sg => unitTarget(sg, it))) warn.push('精审筛选题缺少独立数量单位目标：将几人、多少场等设为k:2与target:unit')
      if (meaningful.some(sg => sg.target === 'unit' && !unitTarget(sg, it))) warn.push('单位目标必须是与答案单位一致的独立短语，不能是单独量词或整段问句')
    }

  }
  return { fix, warn: [...new Set(warn)] }
}
/** 照 auditSegs 的 fix 改 it.segs，返回改了什么 */
export function calibrateSegs(it) {
  const { fix, warn } = auditSegs(it), done = []
  for (const f of fix) { const sg = it.segs[f.i]; if (sg.k === f.k) continue; sg.k = f.k; done.push(f.why) }
  return { fixed: done, warn }
}
/** 一批题（题库包）的关键词核对：按模板汇总。fix 为真时直接改题目里的标记 */
export function packKeys(pack, { fix = false } = {}) {
  const byTpl = {}, add = (o, msg, eg) => { (o[msg] ||= { n: 0, eg }).n++ }
  let fixed = 0, warned = 0
  for (const it of pack.items || []) {
    if (!Array.isArray(it.segs)) continue
    const r = fix ? calibrateSegs(it) : (a => ({ fixed: a.fix.map(f => f.why), warn: a.warn }))(auditSegs(it)), T = byTpl[it.tpl || it.id] ||= { fixed: {}, warn: {} }, eg = it.segs.map(x => x.t).join('')
    r.fixed.forEach(m => { add(T.fixed, m, eg); fixed++ }); r.warn.forEach(m => { add(T.warn, m, eg); warned++ })
  }
  return { fixed, warned, byTpl }
}

// ---------- W51 新题型：间隔摆一摆、拆一拆分一分、两个钟面算经过时间 ----------
// 间隔摆一摆的贴纸（页面上画在刻度上）：名字和量词。图片在 kid/public/stickers/，先用占位图，家长生成的贴纸到了再换
export const GAP_ITEMS = { tree: { n: '小树', q: '棵' }, pillar: { n: '石柱', q: '根' }, pot: { n: '花盆', q: '盆' }, lamp: { n: '路灯', q: '盏' }, sign: { n: '标志牌', q: '块' }, flag: { n: '小彩旗', q: '面' } }
/** 一侧有几个刻度：line / bridge 是 0～n，square 沿四边 4n 个（角是 0、n、2n、3n），ring 一圈 n 个 */
export const gapTicks = f => f.shape === 'square' ? 4 * f.n : f.shape === 'ring' ? f.n : f.n + 1
/** 一侧要摆的刻度：两头都摆 / 两头不摆 / 只摆起点那一头；围成一圈的全摆（首尾是同一个点） */
export function gapSpots(f) {
  const all = Array.from({ length: gapTicks(f) }, (_, i) => i)
  if (f.shape === 'square' || f.shape === 'ring') return all
  return f.ends === 'none' ? all.slice(1, -1) : f.ends === 'one' ? all.slice(0, -1) : all
}
/** 模板里自己写的空：和多空题一样 { t: '一侧 □ 根', e: '...' } */
const ownBlanks = (bs, v) => {
  const out = bs.map(b => ({ t: fill(b.t, v), a: Array.isArray(b.e) ? b.e.map(e => evalExpr(fill(e, v))) : evalExpr(fill(b.e, v)) }))
  return out.every(b => [b.a].flat().every(okAnswer) && (b.t.match(/□/g) || []).length === [b.a].flat().length) ? out : null
}
function makeGap(G, v) {
  const shape = ['line', 'bridge', 'square', 'ring'].includes(G.shape) ? G.shape : 'line', closed = shape === 'square' || shape === 'ring'
  const len = evalExpr(fill(shape === 'square' ? G.side : G.len, v)), every = evalExpr(fill(G.every, v)), n = len / every
  const [lo, hi] = { line: [2, 20], bridge: [2, 20], square: [1, 6], ring: [3, 24] }[shape]
  if (!Number.isInteger(len) || !Number.isInteger(every) || every <= 0 || !Number.isInteger(n) || n < lo || n > hi) return `gap 的 ${shape === 'square' ? 'side（边长）' : 'len（全长）'} ÷ every（间隔）要是 ${lo}～${hi} 的整数`
  const item = GAP_ITEMS[G.item] ? G.item : 'tree', q = GAP_ITEMS[item].q, unit = String(G.unit || '米')
  const ends = closed ? 'loop' : ['both', 'none', 'one'].includes(G.ends) ? G.ends : 'both', sides = !closed && Number(G.sides) === 2 ? 2 : 1
  const fig = { kind: 'gap', shape, n, ends, sides, item, len: `${len} ${unit}`, every: `${every} ${unit}` }
  const per = gapSpots(fig).length, total = per * sides
  const endSay = { both: `两头都摆，个数 = 间隔数 + 1 = ${per}`, none: `两头不摆，个数 = 间隔数 − 1 = ${per}`, one: `只摆一头，个数 = 间隔数 = ${per}`, loop: `围成一圈首尾相接，个数 = 间隔数 = ${per}` }[ends]
  const near = shape === 'square' ? [4 * (n + 1), 4 * n + 1, 4 * (n - 1)] : [n - 1, n, n + 1]
  const trapsPer = [...new Set(near)].filter(x => x !== per && x >= 0).map(a => ({ a, say: shape === 'square' && a === 4 * (n + 1) ? `四个角上的被算了两次。${endSay}` : endSay }))
  const gapsAsk = G.ask_gaps === false ? [] : [{ t: shape === 'square' ? '一条边上有 □ 个间隔' : shape === 'ring' ? '一圈有 □ 个间隔' : '一共有 □ 个间隔', a: n, traps: [{ a: n + 1, say: `间隔数 = ${shape === 'square' ? '边长' : '全长'} ÷ 间隔 = ${len} ÷ ${every} = ${n}` }] }]
  const blanks = sides === 2
    ? [...gapsAsk, { t: `一侧摆 □ ${q}`, a: per, traps: trapsPer }, { t: `两侧一共摆 □ ${q}`, a: total, traps: [{ a: per, say: `只算了一侧，两侧要乘 2：${per} × 2 = ${total}` }, ...trapsPer.map(x => ({ a: x.a * 2, say: x.say }))].filter(x => x.a !== total) }]
    : [...gapsAsk, { t: `一共摆 □ ${q}`, a: total, traps: trapsPer }]
  return { fig, blanks, total, per }
}
/** 拆一拆分一分：从最高位分起，每一位能分就分，分不完（或不够分）的拆成下一位的 10 个，和下一位合起来再分 */
export function splitRows(N, k) {
  const P = ['一', '十', '百'], ds = String(N).split('').map(Number), top = ds.length - 1, blanks = []
  let carry = 0, breaks = 0, lead = true
  ds.forEach((d, j) => {
    const pl = top - j, name = P[pl], cur = carry * 10 + d, per = Math.floor(cur / k)
    if (carry) blanks.push({ t: `${lead ? `${carry} 个${P[pl + 1]}不够每盘分 1 个，拆开后` : `剩下的${P[pl + 1]}拆开，`}${d ? `和原来的 ${d} 个${name}合起来` : ''}是 □ 个${name}`, a: cur, traps: [{ a: d, say: `拆开的 ${carry} 个${P[pl + 1]}是 ${carry * 10} 个${name}，要和原来的 ${d} 个${name}合起来：${carry * 10} + ${d} = ${cur}` }, { a: carry + d, say: `1 个${P[pl + 1]}拆开是 10 个${name}，${carry} 个${P[pl + 1]}是 ${carry * 10} 个${name}，合起来是 ${cur} 个${name}` }].filter(x => x.a !== cur) })
    if (per) { blanks.push({ t: `${carry ? '' : `${cur} 个${name}，`}每盘分 □ 个${name}${cur % k && pl ? `，还剩 □ 个${name}` : ''}`, a: cur % k && pl ? [per, cur % k] : per }); lead = false }
    if (cur % k && pl) breaks++
    carry = cur % k
  })
  const q = Math.floor(N / k), rem = N % k
  blanks.push(rem ? { t: `${N} ÷ ${k} = □ …… □`, a: [q, rem] } : { t: `${N} ÷ ${k} = □`, a: q })
  return { blanks, q, rem, breaks }
}
const hm = x => `${x.h}:${String(x.m).padStart(2, '0')}`
function makeElapsed(t, v) {
  const at = x => ({ h: evalExpr(fill(x?.h, v)), m: evalExpr(fill(x?.m ?? 0, v)) }), a = at(t.from), b = at(t.to)
  if ([a, b].some(x => !Number.isInteger(x.h) || x.h < 1 || x.h > 12 || !Number.isInteger(x.m) || x.m < 0 || x.m > 55 || x.m % 5)) return 'from、to 要写 { h: 1～12, m: 0～55 且是 5 的倍数 }'
  const d = (b.h % 12 * 60 + b.m - (a.h % 12 * 60 + a.m) + 720) % 720, H = Math.floor(d / 60), M = d % 60
  if (!d) return '开始和结束是同一个时刻'
  const labels = Array.isArray(t.labels) && t.labels.length === 2 ? t.labels.map(x => fill(x, v)) : ['开始', '结束'], ask = fill(t.ask, v) || (H ? '经过了 □ 小时 □ 分' : '经过了 □ 分')
  const n = (ask.match(/□/g) || []).length
  if (n !== 1 && n !== 2) return 'ask 里要有 1 个 □（经过了几分）或 2 个 □（几小时几分）'
  const hand = x => x.m >= 30 ? [{ a: [x.h % 12 + 1, x.m], say: `分针过了 6，时针还没走到 ${x.h % 12 + 1}，要读 ${x.h} 时` }] : []
  const borrow = b.m < a.m ? `${hm(b)} 的分不够减 ${a.m} 分，要从小时里借 1 小时（60 分）` : ''
  const traps = n === 2
    ? [...(borrow ? [{ a: [H + 1, a.m - b.m], say: borrow }, { a: [H + 1, M], say: `${borrow}，借了以后小时数要少 1` }] : []), { a: [H, M + 60], say: '分满 60 就是 1 小时' }].filter(x => x.a[1] < 60 || x.a[1] === M + 60)
    : [...(borrow ? [{ a: (H + 1) * 60 + a.m - b.m, say: borrow }] : []), { a: H * 100 + M, say: `1 小时是 60 分，${H} 小时 ${M} 分是 ${d} 分` }]
  const blanks = [...(t.read === false ? [] : [{ t: `${labels[0]}：□ 时 □ 分`, a: [a.h, a.m], traps: hand(a) }, { t: `${labels[1]}：□ 时 □ 分`, a: [b.h, b.m], traps: hand(b) }]), { t: ask, a: n === 2 ? [H, M] : d, traps: traps.filter(x => JSON.stringify(x.a) !== JSON.stringify(n === 2 ? [H, M] : d)) }]
  return { fig: { kind: 'clocks', a, b, labels }, blanks, answer: n === 2 ? H : d, d }
}

/**
 * 把一个模板实例化成多道题。返回 { items, problems }，problems 是出不来题的原因（给 Claude 看着改模板）。
 * slots：[lo, hi] 两个整数是整数范围；其他数组是从里面挑一个；"=表达式" 是派生值（按书写顺序计算）。
 */
export function instantiate(t, group, week, boost, n = t.count || 25) {
  const r = rng(hashStr(`${week}|${t.id}`)), pick = a => a[Math.floor(r() * a.length)]
  const items = [], seen = new Set(), problems = {}, keys = { fixed: {}, warn: {} }      // keys：关键词标记自动校正了哪些、哪些可疑（给 Claude 回头改模板看）
  const bad = why => { problems[why] = (problems[why] || 0) + 1 }
  const note = (o, msg, eg) => { (o[msg] ||= { n: 0, eg }).n++ }
  if (!FORMATS.includes(t.format)) return { items, problems: { [`题型 ${t.format} 还不支持`]: 1 } }
  for (let tries = 0; items.length < n && tries < n * 80; tries++) {
    const v = {}
    for (const [k, spec] of Object.entries(t.slots || {})) {
      if (typeof spec === 'string' && spec.startsWith('=')) { v[k] = evalExpr(fill(spec.slice(1), v)); continue }
      v[k] = Array.isArray(spec) && spec.length === 2 && spec.every(Number.isInteger) ? spec[0] + Math.floor(r() * (spec[1] - spec[0] + 1)) : pick(spec)
    }
    if (Object.values(v).some(x => typeof x === 'number' && !Number.isFinite(x))) { bad('派生槽算不出来'); continue }
    if (!(t.where || []).every(w => evalExpr(fill(w, v)) === true)) { bad('不满足 where'); continue }
    const item = { format: t.format, level: t.level, hint: fill(t.hint, v), explain: fill(t.explain, v) }
    if (t.format === 'oral' && t.remainder) {
      // 有余数的除法：商 □ …… □
      const [a, op, b2] = toTokens(fill(t.expression, v))
      if (op !== '÷' || !(b2 > 0)) { bad('remainder 只能用在 a÷b'); continue }
      Object.assign(item, { text: `${a} ÷ ${b2}`, answer: Math.floor(a / b2), rem: a % b2, div: b2 })
      if (!item.rem && !t.allow_zero) { bad('正好除尽，没有余数'); continue }
      item.traps = []
    } else if (t.format === 'oral') {
      item.text = pretty(fill(t.text || t.expression, v)); item.answer = evalExpr(fill(t.expression, v))
      item.traps = (t.traps || []).map(x => ({ value: evalExpr(fill(x.e, v)), error_type: x.error_type || t.error_type, say: fill(x.say, v) })).filter(x => okAnswer(x.value) && x.value !== item.answer)
    } else if (t.format === 'first') {
      item.tokens = t.tokens.map(x => pretty(fill(x, v))); item.first = t.first
      if (!/^[+−×÷]$/.test(item.tokens[t.first] || '')) { bad('first 指的不是运算符'); continue }
      item.answer = evalExpr(item.tokens.join(''))                     // 只用来确认整道题能整除、结果合理
    } else if (t.format === 'clock') {
      // 拨时针：答案是钟面上的位置 0～23（每半小时一格）。几时半最容易错成指在整点上
      const h = Number(fill(t.hour, v)), half = Number(t.minute) === 30 ? 1 : 0
      if (!Number.isInteger(h) || h < 0 || h > 24) { bad('hour 不是 0～24 的整数'); continue }
      item.minute = half ? 30 : 0; item.answer = (h % 12) * 2 + half
      item.text = fill(t.text, v) || `把时针拨到 ${h}:${half ? '30' : '00'} 的位置`
      item.traps = half ? [{ value: (h % 12) * 2, error_type: t.error_type }] : []
    } else if (t.format === 'estimate') {
      // 先估后算：三个连在一起的范围由程序生成，正确范围的位置随机
      item.text = pretty(fill(t.text || t.expression, v)); item.answer = evalExpr(fill(t.expression, v))
      if (!okAnswer(item.answer)) { bad('答案不是万以内的非负整数'); continue }
    if ([t.explain, t.hint].some(x => x && copiedEq(fill(x, v)))) { bad('讲解或提示里等号右边把左边的算式又抄了一遍，要写算出来的数（用派生槽）'); continue }
      const a = item.answer, step = a >= 1000 ? 1000 : a >= 100 ? 100 : 10, lo = Math.floor(a / step) * step
      const start = Math.max(0, lo - step * Math.floor(r() * 3))
      item.ranges = [0, 1, 2].map(i => ({ t: `${start + i * step} ～ ${start + (i + 1) * step - 1}`, ...(start + i * step === lo ? { ok: 1 } : {}) }))
      item.traps = (t.traps || []).map(x => ({ value: evalExpr(fill(x.e, v)), error_type: x.error_type || t.error_type, say: fill(x.say, v) })).filter(x => okAnswer(x.value) && x.value !== a)
    } else if (t.format === 'steps') {
      // 递等式分步：一行填一个数，最后一行就是得数
      item.text = pretty(fill(t.expression, v))
      item.lines = t.lines.map(l => ({ pre: fill(l.pre, v), a: evalExpr(fill(l.e, v)), hint: fill(l.hint, v),
        traps: (l.traps || []).map(x => ({ value: evalExpr(fill(x.e, v)), error_type: x.error_type || t.error_type, say: fill(x.say, v) })).filter(x => okAnswer(x.value)) }))
      if (item.lines.some(l => !okAnswer(l.a))) { bad('某一行不是万以内的非负整数'); continue }
      item.answer = item.lines.at(-1).a
      if (evalExpr(fill(t.expression, v)) !== item.answer) { bad('最后一行和算式结果对不上'); continue }
    } else if (t.format === 'fix') {
      // 小老师改错：shown 是一份有错的递等式，bad 是第一处算错的那一行，孩子点出来再填正确得数
      item.text = pretty(fill(t.expression, v)); item.answer = evalExpr(fill(t.expression, v))
      item.shown = t.shown.map(x => fill(x, v)); item.bad = t.bad
      if (!(Number.isInteger(t.bad) && t.bad >= 0 && t.bad < item.shown.length)) { bad('bad 不是 shown 里的行号'); continue }
    } else if (t.format === 'stat') {
      // 统计表：按记录（正字或 ✓）填表，再答两三个小问。各类的数随机生成、不并列
      const cats = t.cats, [lo, hi] = String(t.vals || '3..15').split('..').map(Number)
      if (!Array.isArray(cats) || cats.length < 3 || !(lo >= 0 && hi > lo)) { bad('cats 至少 3 类，vals 写成 "3..15"'); continue }
      const vals = []
      for (let k = 0; vals.length < cats.length && k < 200; k++) { const x = lo + Math.floor(r() * (hi - lo + 1)); if (!vals.includes(x)) vals.push(x) }
      if (vals.length < cats.length) { bad('vals 的范围太小，凑不出不重复的数'); continue }
      const mx = vals.indexOf(Math.max(...vals)), mn = vals.indexOf(Math.min(...vals))
      const pair = () => { const a = Math.floor(r() * cats.length); let b = Math.floor(r() * (cats.length - 1)); if (b >= a) b++; return vals[a] > vals[b] ? [a, b] : [b, a] }
      Object.assign(item, { record: t.record === 'check' ? 'check' : 'tally', title: fill(t.title || '统计表', v), cats, vals, answer: vals.reduce((a, b) => a + b, 0), unit: t.unit || '人' })
      item.asks = (t.asks || []).map(q => {
        const k = q.ask, [a, b] = k === 'a-b' || k === 'a+b' ? pair() : [mx, mn], name = { a: cats[a], b: cats[b] }
        const base = { kind: k, unit: q.unit || item.unit, units: q.units || [item.unit, '种', '个'] }
        if (k === 'max' || k === 'min') return { ...base, flow: ['pickcat'], t: fill(q.t || `${k === 'max' ? '哪一种最多' : '哪一种最少'}？`, name), ans: k === 'max' ? mx : mn }
        const use = k === 'max-min' ? [mx, '−', mn] : k === 'a-b' ? [a, '−', b] : k === 'a+b' ? [a, '+', b] : null
        if (!use) return null
        return { ...base, flow: ['build', 'say'], use, t: fill(q.t || (k === 'max-min' ? '最多的比最少的多多少？' : k === 'a-b' ? '{a}比{b}多多少？' : '{a}和{b}一共多少？'), name),
          pre: fill(q.pre || (k === 'max-min' ? '答：最多的比最少的多' : k === 'a-b' ? '答：{a}比{b}多' : '答：{a}和{b}一共'), name), ans: calcOp(vals[use[0]], use[1], vals[use[2]]) }
      })
      if (item.asks.some(x => !x)) { bad('asks 里的 ask 只能是 max、min、max-min、a-b、a+b'); continue }
      item.flow = ['table', ...item.asks.flatMap(q => q.flow)]
      item.parts = [0, ...item.asks.flatMap((q, j) => q.flow.map(() => j + 1))]
    } else if (t.format === 'data') {
      // 整理数据：从一串数里点出符合条件的，再数个数。故意放进正好等于界限的数（「超过 20」不包括 20）
      const m = String(t.nums || '12×(10..38)').match(/^(\d+)×\((\d+)\.\.(\d+)\)$/)
      if (!m) { bad('nums 写成 "12×(10..38)"'); continue }
      const [cnt, lo, hi] = m.slice(1).map(Number), over = Array.isArray(t.over) ? pick(t.over) : Number(t.over ?? 20)
      const nums = Array.from({ length: cnt }, () => lo + Math.floor(r() * (hi - lo + 1)))
      if (over >= lo && over <= hi && !nums.includes(over)) nums[Math.floor(r() * cnt)] = over
      const test = { over: x => x > over, under: x => x < over, atleast: x => x >= over }[t.ask || 'over']
      if (!test) { bad('ask 只能是 over、under、atleast'); continue }
      Object.assign(item, { nums, over, kind: t.ask || 'over', answer: nums.filter(test).length, unit: t.unit || '个', units: t.units || [t.unit || '个', '分'],
        text: fill(t.text || '', { ...v, over }), ask: fill(t.pre || '答：', { ...v, over }) })
      if (!item.answer || item.answer === cnt) { bad('一个都不符合或全都符合'); continue }
      item.segs = segsOf(t, item.text || '', { ...v, over })
    } else if (t.format === 'column') {
      // 竖式：模板只写算式，格子由程序排
      const m = fill(t.expression, v).replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−').match(/^\s*(\d+)\s*([+−×÷])\s*(\d+)\s*$/)
      if (!m) { bad('expression 只能是 a+b、a−b、a×b（乘一位数）'); continue }
      const [a, op, b2] = [Number(m[1]), m[2], Number(m[3])]
      if (op === '÷') {
        if (!(b2 >= 2 && b2 <= 9) || a < b2) { bad('除法竖式只做除数是一位数的'); continue }
        const L = divLayout(a, b2)
        Object.assign(item, { a, op, b: b2, div: L, text: `${a} ÷ ${b2}`, answer: Math.floor(a / b2), rem: L.rem })
        if (t.need === 'zero' && !L.zeroMid) { bad('要商中间有 0 的，这一组数没有'); continue }
        if (t.need === 'endzero' && !L.zeroEnd) { bad('要商末尾有 0 的，这一组数没有'); continue }
        if (t.need === 'rem' && !L.rem) { bad('要有余数的，这一组除尽了'); continue }
      } else {
        const cells = columnLayout(a, op, b2)
        if (!cells) { bad('竖式排不出来（乘数要一位数，减法要够减）'); continue }
        Object.assign(item, { a, op, b: b2, cells, text: `${a} ${op} ${b2}`, answer: calcOp(a, op, b2) })
      }
      // 验算：除法用乘法验（商 × 除数 + 余数），加减用逆运算，乘法估一估
      if (t.check) { item.check = op === '÷' ? 'mul' : op === '×' ? 'estimate' : 'back'; item.flow = ['column', 'check'] }
    } else if (t.format === 'multistep') {
      // 分步应用题：每一步「这一步求什么 → 列式 → 得数和单位」，上一步的得数变成下一步的数字卡；有 goals 就先选第一步求什么
      item.text = fill(t.text, v)
      const vv = { ...v }, parts = []
      for (const [k, st] of (t.steps || []).entries()) {
        const e = fill(st.e, vv), val = evalExpr(e), tk = toTokens(e)
        parts.push({ ask: fill(st.ask, vv), pre: fill(st.pre, vv), unit: st.unit, units: st.units || [st.unit], e: pretty(e), v: val, tk, prevAt: k ? tk.findIndex(x => x === parts[k - 1].v) : -1 })
        vv[`s${k + 1}`] = val
      }
      if (parts.length < 2 || parts.some(p => !okAnswer(p.v) || !exprSteps(p.tk))) { bad('steps 至少两步，每一步都要算得出（整除、不出现负数）'); continue }
      if (parts.slice(1).some(p => p.prevAt < 0)) { bad('后一步的 e 要用上前一步的得数（写成 {s1}、{s2}）'); continue }
      if (t.goals) { item.goals = t.goals.map(g => ({ t: fill(g.t, v), ...(g.ok ? { ok: 1 } : {}) })); if (item.goals.filter(g => g.ok).length !== 1) { bad('goals 里必须正好一个 ok'); continue } }
      item.parts = parts; item.answer = parts.at(-1).v; item.unit = parts.at(-1).unit
      Object.assign(item, { ask: fill(t.ask, vv), units: t.units || parts.at(-1).units })
      item.traps = (t.traps || []).map(x => ({ value: evalExpr(fill(x.e, vv)), error_type: x.error_type || t.error_type, say: fill(x.say, vv) })).filter(x => okAnswer(x.value))
      item.segs = segsOf(t, item.text, v)
      item.flow = ['circle', ...(item.goals ? ['goal'] : []), ...parts.flatMap(() => ['build', 'say'])]
      item.stepOf = [-1, ...(item.goals ? [0] : []), ...parts.flatMap((_, k) => [k, k])]
    } else if (t.format === 'multi') {
      // 多空题：一屏几个空，□ 是要填的位置
      item.text = fill(t.text, v)
      // 一行里可以有几个 □（如「3200 米 = □ 千米 □ 米」），e 就写成数组，按顺序对应
      item.blanks = t.blanks.map(b => ({ t: fill(b.t, v), a: Array.isArray(b.e) ? b.e.map(e => evalExpr(fill(e, v))) : evalExpr(fill(b.e, v)) }))
      if (item.blanks.some(b => (Array.isArray(b.a) ? b.a : [b.a]).some(x => !okAnswer(x)))) { bad('某个空的答案不是万以内的非负整数'); continue }
      if (item.blanks.some(b => (b.t.match(/□/g) || []).length !== (Array.isArray(b.a) ? b.a.length : 1))) { bad('□ 的个数和 e 的个数对不上'); continue }
      item.answer = [item.blanks[0].a].flat()[0]
      if (t.fig) {
        // 尺子读数：from、to 是毫米，物体从 from 量到 to；尺子总长 cm 不写就取够用的
        const f = t.fig, from = f.from == null ? 0 : evalExpr(fill(f.from, v)), to = evalExpr(fill(f.to, v))
        if (f.kind !== 'ruler' || !Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to > 190) { bad('fig 要写 kind: "ruler"，from、to 是毫米整数，0 ≤ from < to ≤ 190'); continue }
        item.fig = { kind: 'ruler', from, to, obj: f.obj === 'pencil' ? 'pencil' : 'bar', cm: Math.max(Number(f.cm) || 0, Math.ceil(to / 10) + 1, 6) }
      }
    } else if (t.format === 'draw') {
      // 画线段：在尺子上从 from 画 len 毫米，孩子把端点拖到 from + len 的刻度上
      const from = t.from == null ? 0 : evalExpr(fill(t.from, v)), len = evalExpr(fill(t.len, v))
      if (!Number.isInteger(from) || !Number.isInteger(len) || from < 0 || len < 1 || from + len > 190) { bad('from 是 0 以上的整数毫米，len 是 1 以上的整数毫米，from + len 不超过 190'); continue }
      Object.assign(item, { text: fill(t.text, v), from, len, answer: from + len, cm: Math.max(Number(t.cm) || 0, Math.ceil((from + len) / 10) + 1, 6) })
      if (!item.text) { bad('draw 要写 text'); continue }
    } else if (t.format === 'choice' && t.motion) {
      // 图形的运动（平移、旋转、镜像 / 倒影）参数化生成：输出标准 choice 单选，兼容线上版孩子端
      if (!MOTION_KINDS.includes(t.motion.kind)) { bad(`不认识的 motion.kind：${t.motion.kind}`); continue }
      const g = buildMotion(t.motion, r)
      if (!g || !Array.isArray(g.opts) || g.opts.length < 2) { bad('图形运动题生成失败'); continue }
      const opts = g.opts.map((o, idx) => ({ t: g.autoLabel ? `_${idx}` : String(o.t || ''), ...(o.ok ? { ok: 1 } : {}), ...(o.say ? { say: o.say } : {}), ...(o.error_type ? { err: o.error_type } : {}), ...(o.svg ? { svg: o.svg } : {}) }))
      if (opts.some(o => o.svg && !svgOk(o.svg)) || (g.svg && !svgOk(g.svg))) { bad('生成的 svg 不符合 svgOk 限制'); continue }
      if (opts.filter(o => o.ok).length !== 1) { bad('motion 必须正好一个 ok'); continue }
      item.mode = 'one'; item.text = t.text ? fill(t.text, v) : g.text
      if (g.svg) item.svg = g.svg
      item.opts = opts; item.answer = opts.findIndex(o => o.ok)
      item.hint = t.hint ? fill(t.hint, v) : g.hint
      item.explain = t.explain ? fill(t.explain, v) : g.explain
      if (g.keepOrder || t.shuffle === false) item.keepOrder = 1
      if (g.autoLabel) item.autoLabel = 1
    } else if (t.format === 'choice') {
      // 选择题：one 单选，multi 多选（选对全部且不多选才对），compare 比大小（按钮固定是 ＞ ＜ ＝，程序自己比）
      const mode = ['one', 'multi', 'compare'].includes(t.mode) ? t.mode : 'one', say0 = x => fill(x, v)
      item.mode = mode; item.text = say0(t.text) || (mode === 'compare' ? '比一比，在 ○ 里选一个。' : '')
      if (mode === 'compare') {
        const c = t.compare || {}, lv = evalExpr(fill(c.lv, v)), rv = evalExpr(fill(c.rv, v))
        if (!c.l || !c.r || !Number.isFinite(lv) || !Number.isFinite(rv)) { bad('compare 要写 l、r（显示的文字）和 lv、rv（同一单位下的数）'); continue }
        const right = Math.abs(lv - rv) < 1e-9 ? '＝' : lv > rv ? '＞' : '＜'
        item.stem = { l: say0(c.l), r: say0(c.r) }
        item.opts = ['＞', '＜', '＝'].map(sym => ({ t: sym, ...(sym === right ? { ok: 1 } : { say: say0(c.say) || '先把两边换成同样的单位，再比大小', err: t.error_type }) }))
        item.answer = item.opts.findIndex(o => o.ok)
      } else {
        const opts = (t.opts || []).map(o => ({ t: say0(o.t), ...(o.ok ? { ok: 1 } : {}), ...(o.say ? { say: say0(o.say) } : {}), ...(o.error_type ? { err: o.error_type } : {}), ...(o.svg ? { svg: String(o.svg) } : {}) }))
        const nOk = opts.filter(o => o.ok).length
        if (opts.length < 2 || opts.length > 8 || new Set(opts.map(o => o.t)).size !== opts.length || opts.some(o => !o.t && !o.svg)) { bad('opts 要 2～8 个，每个有 t（或 svg），文字不能重复'); continue }
        if (mode === 'one' ? nOk !== 1 : nOk < 1) { bad(mode === 'one' ? 'one 的 opts 里必须正好一个 ok' : 'multi 的 opts 里至少一个 ok'); continue }
        if (opts.some(o => o.svg && !svgOk(o.svg)) || (t.svg && !svgOk(String(t.svg)))) { bad('svg 要以 <svg 开头、不超过 3000 字，不能有脚本、事件、链接和图片'); continue }
        item.opts = opts; item.answer = nOk
        if (t.svg) item.svg = String(t.svg)
        if (t.shuffle === false) item.keepOrder = 1
      }
    } else if (t.format === 'bins') {
      // 分段分类：程序按周 + 模板 id 随机出 n 个数（dec 位小数），其中 edge 个正好落在区间端点上。每一栏是闭区间 [lo, hi]，不写 lo / hi 就是没有下限 / 上限
      const N = t.nums || {}, n = Number(N.n), dec = Number(N.dec) || 0, S = 10 ** dec, min = Math.round(Number(N.min) * S), max = Math.round(Number(N.max) * S), edge = Number(N.edge) || 0
      if (!(n >= 3 && n <= 24) || !(max > min) || ![0, 1, 2].includes(dec) || !(Array.isArray(t.bins) && t.bins.length >= 2 && t.bins.length <= 6)) { bad('bins 要写 nums: { n: 3～24, min, max, dec: 0～2 } 和 2～6 栏的 bins'); continue }
      const bins = t.bins.map(b => ({ t: String(b.t ?? ''), lo: b.lo == null ? null : Math.round(Number(b.lo) * S), hi: b.hi == null ? null : Math.round(Number(b.hi) * S) }))
      if (bins.some(b => !b.t || (b.lo != null && !Number.isFinite(b.lo)) || (b.hi != null && !Number.isFinite(b.hi)))) { bad('每一栏要有 t，lo、hi 是数'); continue }
      const inBin = (x, b) => (b.lo == null || x >= b.lo) && (b.hi == null || x <= b.hi)
      const edges = [...new Set(bins.flatMap(b => [b.lo, b.hi]).filter(x => x != null && x >= min && x <= max))]
      const xs = new Set()
      for (let k = 0; k < 400 && xs.size < Math.min(edge, edges.length); k++) xs.add(edges[Math.floor(r() * edges.length)])
      for (let k = 0; k < 4000 && xs.size < n; k++) xs.add(min + Math.floor(r() * (max - min + 1)))
      if (xs.size < n) { bad('min 到 max 之间凑不出这么多不一样的数'); continue }
      const list = [...xs]; for (let k = list.length - 1; k > 0; k--) { const j = Math.floor(r() * (k + 1)); [list[k], list[j]] = [list[j], list[k]] }
      const where = list.map(x => bins.flatMap((b, j) => inBin(x, b) ? [j] : []))
      if (where.some(w => w.length !== 1)) { bad('有数落不进任何一栏或同时落进两栏，检查 bins 的 lo、hi'); continue }
      const strs = list.map(x => (x / S).toFixed(dec)), binOf = where.map(w => w[0])
      item.text = fill(t.text, v) || (t.mode === 'count' ? '数一数，每一栏里有几个数。' : '把每个数放进它所在的一栏。')
      item.nums = strs
      if (t.mode === 'count') {
        item.flow = ['blanks']; item.fig = { kind: 'nums', nums: strs }
        item.blanks = bins.map((b, j) => ({ t: fill(t.ask || '{t}的有 □ 个', v).replace('{t}', b.t), a: binOf.filter(x => x === j).length }))
        item.answer = item.blanks[0].a
      } else Object.assign(item, { bins: bins.map(b => ({ t: b.t })), binOf, answer: n })
    } else if (t.format === 'gap') {
      // 间隔摆一摆：先在刻度上摆东西，再填间隔数和个数。总数由程序按形状算，模板自己写的空，最后一空必须对得上
      const g = makeGap(t.gap || {}, v)
      if (typeof g === 'string') { bad(g); continue }
      item.text = fill(t.text, v); item.fig = g.fig
      if (!item.text) { bad('gap 要写 text'); continue }
      const own = t.blanks && ownBlanks(t.blanks, v)
      if (own && [own.at(-1).a].flat().at(-1) !== g.total) { bad(`最后一空要是一共摆几个（${g.total}）`); continue }
      item.blanks = own || g.blanks; item.answer = g.total
    } else if (t.format === 'split') {
      // 拆一拆分一分：百位方块、十位长条、一位小块平均分进 k 个盘子，分不完的拆开到下一位，再填每一步
      const N = evalExpr(fill(t.split?.n, v)), k = evalExpr(fill(t.split?.k, v))
      if (!Number.isInteger(N) || !Number.isInteger(k) || N < 10 || N > 999 || k < 2 || k > 9) { bad('split 要写 n（10～999 的整数）和 k（2～9）'); continue }
      const S = splitRows(N, k)
      if (S.rem && !t.rem) { bad('除不尽：要有余数的题写 rem: true'); continue }
      if (!S.breaks) { bad('每一位都正好分完，用不上拆，换一组数'); continue }
      item.text = fill(t.text, v) || `把 ${N} 平均分到 ${k} 个盘子里，每盘是多少？先拆一拆、分一分。`
      item.fig = { kind: 'blocks', n: N, k }
      const own = t.blanks && ownBlanks(t.blanks, v)
      if (own && [own.at(-1).a].flat()[0] !== S.q) { bad(`最后一空要是商（${S.q}）`); continue }
      item.blanks = own || S.blanks; item.answer = S.q
    } else if (t.format === 'elapsed') {
      // 两个钟面算经过时间：开始、结束两个钟面（分针 5 分一格），先读出两个时刻，再填经过了多久
      const e = makeElapsed(t, v)
      if (typeof e === 'string') { bad(e); continue }
      Object.assign(item, { text: fill(t.text, v) || '看钟面，算一算经过了多长时间。', fig: e.fig, blanks: e.blanks, answer: e.answer })
    } else {
      // word：圈关键词开头；plan（挑战题）：先选「要先求什么」开头。后两步都是选算式、算和答
      if (t.format === 'plan') {
        item.text = fill(t.text, v); item.segs = segsOf(t, item.text, v); item.goals = t.goals.map(g => ({ t: fill(g.t, v), ...(g.ok ? { ok: 1 } : {}) }))
        if (item.goals.filter(g => g.ok).length !== 1) { bad('goals 里必须正好一个 ok'); continue }
      } else item.segs = segsOf(t, '', v)
      item.choices = t.choices.map(c => ({ t: pretty(fill(c.e, v)), v: evalExpr(fill(c.e, v)), ...(c.ok ? { ok: 1 } : {}), trap: c.trap || t.error_type, say: fill(c.say, v) }))
      const ok = item.choices.filter(c => c.ok)
      if (ok.length !== 1) { bad('choices 里必须正好一个 ok'); continue }
      if (new Set(item.choices.map(c => c.t)).size !== item.choices.length) { bad('选项重复'); continue }
      item.answer = ok[0].v
      item.traps = [...item.choices.filter(c => !c.ok && okAnswer(c.v) && c.v !== item.answer).map(c => ({ value: c.v, error_type: c.trap, say: c.say })),
        ...(t.traps || []).map(x => ({ value: evalExpr(fill(x.e, v)), error_type: x.error_type || t.error_type, say: fill(x.say, v) })).filter(x => okAnswer(x.value) && x.value !== item.answer)]
      item.choices = item.choices.map(({ t: text, ok: o, v: val }) => ({ t: text, v: val, ...(o ? { ok: 1 } : {}) }))
      // 拼算式用的数字卡：正确算式里的每个数，标出它在题干哪一段；再找一张用不上的干扰卡（第 2 档用）
      const okT = toTokens(ok[0].t)
      // 答句有几格（复名数、有余数）：answers 写每一格的得数和单位，ask 里用 □ 标出位置
      if (t.answers) {
        item.answers = t.answers.map(x => ({ a: evalExpr(fill(x.e, v)), unit: x.unit }))
        if (item.answers.some(x => !okAnswer(x.a)) || (fill(t.ask, v).match(/□/g) || []).length !== item.answers.length) { bad('answers 每格要是整数，ask 里的 □ 个数要和 answers 一样多'); continue }
        item.remDiv = okT.length === 3 && okT[1] === '÷' && okT[0] % okT[2] !== 0
        item.answer = item.answers[0].a
      }
      if (!exprSteps(okT) && !item.remDiv) { bad('正确算式算不下去（除不尽或出现负数）'); continue }
      const used = new Set(), segOf = n => { const i = (item.segs || []).findIndex((sg, j) => !sg.n && !used.has(j) && new RegExp(`(^|\\D)${n}(\\D|$)`).test(sg.t)); if (i >= 0) used.add(i); return i }
      item.chips = okT.filter(x => typeof x === 'number').map(n => ({ v: n, seg: segOf(n) }))
      const have = new Set(item.chips.map(c => c.v))
      const noise = (item.segs || []).flatMap((sg, i) => sg.n ? (sg.t.match(/\d+/g) || []).map(n => ({ v: +n, seg: i })) : []).find(c => !have.has(c.v))
      const other = item.choices.flatMap(c => toTokens(c.t)).find(x => typeof x === 'number' && !have.has(x))
      item.decoy = noise || (other != null ? { v: other, seg: -1 } : null)
      if (t.flow) { if (!Array.isArray(t.flow) || t.flow.some((b, i) => !FLOWS[t.format].includes(b) || (i && FLOWS[t.format].indexOf(b) < FLOWS[t.format].indexOf(t.flow[i - 1]))) || !t.flow.includes('say')) { bad('flow 只能从默认积木里删步骤，并且要有 say'); continue } item.flow = t.flow }
      if (item.remDiv) item.flow = (item.flow || FLOWS[t.format]).filter(b => b !== 'chain')   // 有余数的除法不写递等式
      Object.assign(item, { ask: fill(t.ask, v), unit: t.unit || item.answers?.[0].unit, units: t.units, tail: fill(t.tail, v), why: fill(t.why, v) })
      if (!(item.answers || [{ unit: t.unit }]).every(x => t.units?.includes(x.unit))) { bad('units 里没有正确单位'); continue }
    }
    if (!okAnswer(item.answer)) { bad('答案不是万以内的非负整数'); continue }
    if ([t.explain, t.hint].some(x => x && copiedEq(fill(x, v)))) { bad('讲解或提示里等号右边把左边的算式又抄了一遍，要写算出来的数（用派生槽）'); continue }
    if (item.segs && t.why != null) item.why = fill(t.why, { ...v, ...(item.over != null ? { over: item.over } : {}) })
    // 精审模板保留人工核心/可选标注；只用于题库核查，不进入 publicItem。
    if (t.keyword_policy === 'curated') item.keyword_policy = 'curated'
    if (item.segs) { const r = calibrateSegs(item), eg = item.segs.map(x => x.t).join(''); r.fixed.forEach(m => note(keys.fixed, m, eg)); r.warn.forEach(m => note(keys.warn, m, eg)) }
    const key = JSON.stringify([item.vals, item.nums, item.text, item.tokens, item.segs?.map(s => s.t), item.lines?.map(l => l.pre + l.a), item.shown, item.blanks?.map(b => b.t), item.fig, item.opts?.map(o => o.t), item.opts?.map(o => o.svg), item.stem, item.len, item.svg])
    if (seen.has(key)) { bad('重复'); continue }
    seen.add(key)
    // 三选一的算式、「先求什么」、单位键都打乱后再存进题库包：页面和判分用的是同一份顺序，下标天然对得上
    const id = `${week.slice(5)}-${t.id}-${String(items.length + 1).padStart(3, '0')}`
    for (const k of ['choices', 'goals', 'units']) if (Array.isArray(item[k])) item[k] = mix(item[k], id + k)
    if (item.format === 'choice' && item.mode !== 'compare') {
      if (!item.keepOrder) item.opts = mix(item.opts, id + 'o')
      if (item.autoLabel) { item.opts.forEach((o, k) => { o.t = 'ABCDEFGH'[k] }); delete item.autoLabel }
      delete item.keepOrder
      if (item.mode === 'one') item.answer = item.opts.findIndex(o => o.ok)
    }
    for (const [j, x] of [...(item.format === 'multistep' ? item.parts : []), ...(item.asks || [])].entries()) if (Array.isArray(x.units)) x.units = mix(x.units, `${id}u${j}`)
    items.push({ id, tpl: t.id, group: group.id, bucket: group.bucket,
      kp: t.knowledge_point, err: t.error_type, price: Math.round(priceOf(t.format, t.level, group.bucket, boost, group.boss, t.format === 'oral' ? fill(t.expression, v) : undefined) * 100) / 100, ...item })
  }
  return { items, problems, keys }
}

/** 这份题库按每天都来做，每组够做几天（不重复），返回 [{ id, name, days }]，关底题组每天只抽 1 题 */
/** 检查题库包是不是标准格式、每道题孩子端能不能出。返回问题列表，空数组就是能导入 */
export function checkPack(pack) {
  if (!pack || typeof pack !== 'object') return ['不是题库包文件']
  if (pack.format === LOG_FORMAT) return ['这是答题记录文件，要在家长端读入，不是导入孩子端']
  const bad = []
  if (pack.format !== PACK_FORMAT) bad.push(`format 应该是 ${PACK_FORMAT}`)
  if (pack.v !== PACK_VERSION) bad.push(`v 应该是 ${PACK_VERSION}（这个文件是 ${pack.v ?? '没写'}）`)
  if (!/^\d{4}-W\d{2}$/.test(pack.week || '')) bad.push('week 要写成 2026-W41 这样')
  if (!Array.isArray(pack.groups) || !pack.groups.length) bad.push('没有 groups（分组）')
  if (!Array.isArray(pack.items) || !pack.items.length) bad.push('没有 items（题目）')
  if (bad.length) return bad
  const gids = new Set(pack.groups.map(g => g?.id)), ids = new Set()
  const sec = pack.tuning?.sections
  if (sec && !(Number.isInteger(sec) && sec >= 2 && Array.isArray(pack.tuning.section_names) && pack.tuning.section_names.filter(n => n?.name).length >= sec)) bad.push('tuning.sections 要是 2 以上的整数，并且 tuning.section_names 至少写 sections 个名字（{ name, sub }）')
  for (const g of pack.groups) if (!g?.id || !g.name) bad.push(`有分组缺 id 或 name`)
  for (const it of pack.items) {
    const who = `题目 ${it?.id ?? '（没有 id）'}`
    if (!it?.id || ids.has(it.id)) { bad.push(`${who}：id 缺了或重复`); continue }
    ids.add(it.id)
    if (!FORMATS.includes(it.format)) bad.push(`${who}：不认识的题型 ${it.format}`)
    else if (!gids.has(it.group)) bad.push(`${who}：分组 ${it.group} 不存在`)
    else if (!LEVELS.includes(it.level) || !it.kp || !it.err || !(it.price > 0) || it.answer == null) bad.push(`${who}：缺难度、知识点、错因、金币或答案`)
    else try { publicItem(it) } catch { bad.push(`${who}：内容不完整，孩子端出不了这道题`) }
    if (it.format === 'choice' && [it.svg, ...(it.opts || []).map(o => o.svg)].some(x => x != null && !(typeof x === 'string' && svgOk(x)))) bad.push(`${who}：选项里的图不合格`)
    if (bad.length >= 8) { bad.push('……'); break }
  }
  return bad
}
export function packDays(pack) {
  return pack.groups.filter(g => !g.mix).map(g => ({ id: g.id, name: g.name, days: Math.floor(pack.items.filter(it => it.group === g.id).length / dailyOf(g)) }))
}

/** 由周 md 里的「题库」（{ groups, templates, tuning }）生成题库包。 */
export function buildPack(bank, week) {
  const report = []
  // 每个模板生成多少道：够这一组每天抽 daily 题、做 PACK_DAYS 天（留余量），至少 25 道
  const perTpl = g => Math.max(25, Math.ceil(dailyOf(g) * PACK_DAYS * PACK_MARGIN / bank.templates.filter(t => t.group === g.id).length))
  const items = bank.templates.flatMap(t => {
    const g = bank.groups.find(x => x.id === t.group)
    if (!g) { report.push({ id: t.id, made: 0, problems: { [`没有分组 ${t.group}`]: 1 } }); return [] }
    const { items, problems, keys } = instantiate(t, g, week, Number(bank.tuning?.focus_boost) || 0, t.count || perTpl(g))
    report.push({ id: t.id, made: items.length, problems, keys })
    return items
  })
  report.days = packDays({ groups: bank.groups, items })
  return { pack: { format: PACK_FORMAT, v: PACK_VERSION, week, created: new Date().toISOString(), tuning: { unit_hint: 1, blank_hint: 1, slow: 1, bedtime: '21:30', daily_total: DAILY_TOTAL, sections: DAILY_SECTIONS, section_names: SECTION_NAMES, ...bank.tuning }, groups: bank.groups, items }, report }
}

/**
 * 发给孩子端页面的题目：去掉答案、陷阱值、关键词标记和正确选项。题目按积木 flow 发，每块只带这一步要显示的东西。
 * o.tier：拼算式的档位（0 选算式、1 拼算式、2 加一张干扰卡），由后端按孩子最近的状态定。
 */
export function publicItem(it, o = {}) {
  const p = { id: it.id, group: it.group, format: it.format, level: it.level, err: it.err, max: maxCoins(it) }
  if (it.segs) p.segs = it.segs.map(s => ({ t: s.t }))
  if (it.segs && flowOf(it).includes('circle')) { const a = askSeg(it); if (a >= 0) p.qseg = a }      // 先圈问句
  if (['plan', 'clock', 'multi', 'multistep', 'draw', 'choice', 'bins', 'gap', 'split', 'elapsed'].includes(it.format)) p.text = it.text
  const tier = it.level === '同构' ? Math.min(1, o.tier ?? 1) : o.tier ?? 1
  if (it.format === 'stat') p.title = it.title
  p.flow = flowOf(it).map((type, j) => {
    const q = it.asks?.[(it.parts?.[j] || 0) - 1], part = it.parts ? { part: it.parts[j] } : {}
    if (it.format === 'stat') {
      if (type === 'table') return { type, part: 0, record: it.record, cats: it.cats, head: it.unit === '人' ? '人数' : '数量', marks: it.vals.map(n => it.record === 'check' ? '✓'.repeat(n) : '正'.repeat(Math.floor(n / 5)) + ['', '一', '丅', '下', '止'][n % 5]) }
      if (type === 'pickcat') return { type, ...part, t: q.t, opts: it.cats }
      if (type === 'build') return { type, ...part, t: q.t, tier: 1, stat: 1, chips: it.cats.map((l, cat) => ({ cat, l })) }
      if (type === 'say') return { type, ...part, t: q.t, ask: q.pre, units: q.units, tail: '' }
    }
    if (type === 'column' && it.op === '÷') return { type, a: it.a, op: '÷', b: it.b, qcols: it.div.q.map(x => x != null), rows: it.div.rows.map(r => ({ kind: r.kind, len: String(r.v).length, col: r.col })) }
    if (type === 'check') return { type, kind: it.check, a: it.a, op: it.op, b: it.b }
    if (type === 'column') return { type, a: it.a, op: it.op, b: it.b, carries: it.cells.filter(c => c.kind === 'carry').map(c => c.col), width: Math.max(...it.cells.filter(c => c.kind === 'digit').map(c => c.col), String(it.a).length - 1) + 1 + (it.op === '−' ? 0 : 1) }
    if (it.format === 'multistep') {
      const k = it.stepOf[j], P = it.parts[k], last = k === it.parts.length - 1
      if (type === 'goal') return { type, opts: it.goals.map(g => g.t) }
      if (type === 'build') return { type, ms: k, head: `第${'一二三四'[k]}步${it.goals && !k ? '' : `：求${P.ask}`}`, tier: 1, chips: P.tk.flatMap((x, i) => typeof x === 'number' ? [{ v: i === P.prevAt ? null : x, from: i === P.prevAt ? k - 1 : null, seg: -1 }] : []) }
      if (type === 'say') return { type, ms: k, ask: last ? it.ask : P.pre, units: last ? it.units : P.units, tail: '', mid: !last }
    }
    if (type === 'tapnum') return { type, text: it.text || `下面这些数里，${{ over: '超过', under: '少于', atleast: '不少于' }[it.kind]} ${it.over} 的有几个？先点出来，再数一数。`, nums: it.nums, ask: it.ask, units: it.units }
    if (type === 'fill') return { type, text: it.format === 'fix' ? '' : it.text, ...(it.rem != null ? { rem: 1 } : {}) }
    if (type === 'first') return { type, tokens: it.tokens }
    if (type === 'clock') return { type, minute: it.minute }
    if (type === 'range') return { type, text: it.text, opts: it.ranges.map(x => x.t) }
    if (type === 'chain') return { type, ...(it.format === 'steps' ? { start: toTokens(it.text) } : {}) }
    if (type === 'spot') return { type, text: it.text, shown: it.shown }
    if (type === 'blanks') return { type, blanks: it.blanks.map(b => b.t), ...(it.fig ? { fig: it.fig } : {}) }
    if (type === 'draw') return { type, from: it.from, cm: it.cm }
    if (type === 'place') return { type, fig: it.fig }
    if (type === 'share') return { type, n: it.fig.n, k: it.fig.k }
    if (type === 'choose') return { type, mode: it.mode, opts: it.opts.map(o => ({ t: o.t, ...(o.svg ? { svg: o.svg } : {}) })), ...(it.stem ? { stem: it.stem } : {}), ...(it.svg ? { svg: it.svg } : {}) }
    if (type === 'bins') return { type, nums: it.nums, bins: it.bins.map(b => b.t) }
    if (type === 'circle') return { type }
    if (type === 'goal') return { type, opts: it.goals.map(g => g.t) }
    if (type === 'build') return tier === 0 || !it.chips ? { type, tier: 0, choices: it.choices.map(c => c.t) }
      : { type, tier, chips: [...it.chips, ...(tier === 2 && it.decoy ? [it.decoy] : [])].map((c, i) => [hashStr(it.id + i), c]).sort((a, b) => a[1].seg - b[1].seg || a[0] - b[0]).map(x => x[1]) }
    if (type === 'say') return { type, ask: it.ask, units: it.units, tail: it.tail, ...(it.answers ? { cells: it.answers.length } : {}) }
    return { type }
  })
  return p
}
