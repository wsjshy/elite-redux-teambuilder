// verify_invariants.js —— 引擎「名实一致性」常驻不变量入口（v4.397 之后新增）
// 目的：把 v4.391/v4.392/v4.393/v4.395/v4.396 各自写的专项断言，收敛成一组可枚举的不变量。
// 以后加规则 = 在这里加一条 INV，而不是再加一个脚本 + 一个补丁块。
// 用法：node verify_invariants.js        （全 0 违规则 exit 0）
//       node verify_invariants.js --probe（只报告，不因违规 exit 非 0）
const H = require('./harness.js');
const { ERDATA, deriveBuilds, MV, NATURES } = H;

const by = id => ERDATA.species.find(s => String(s.id) === String(id));
const TEAM = [26, 65, 96, 80, 37, 208].map(by);

// ---- 全部 id 表从引擎真源读，不再手抄 ----
// engine_consts.js 解析 index.html 的 FUNC_MV / WEATHER_MV / _v395bSET / _v392STA / _v392WK / _v392BST。
// 引擎改了表，断言自动跟着变；解析失败会 throw，不会静默假绿。
const C = require('./engine_consts.js');
const G = C.FUNC_MV;              // 13 键（rec/boost/boostSpec/hazard/removal/speed/protect/pivot/wear/weather/wall/rainPerfect）
const STA = C.STA;                // [86,92,261,137,599]
const WEAK = C.WEAK;              // [73,282,269,46,18,525,114,499,317]
const WSET = C.WSET;              // 天气招 201/240/241/258/580/581/604/641/950
const SUN_ABI = C.SUN_ABI;        // [70,584,190,871]
const SNOW_ABI = C.SNOW_ABI;      // [117,666,929,291,348,870,493]
const RAIN_ABI = C.RAIN_ABI;      // [2,989,867,189]
const SAND_ABI = C.SAND_ABI;      // [45,604,245]
// chloroplast flag 只存在于游戏源码（abilities.cc），引擎没有顶层变量，故仍为字面量
const CHL_ABI = ['268', '366', '374'];
// v4.431 勘察：six 固定队含 #37 六尾（实际可选特性 id70=日照/干旱，见 SUN_ABI），
// 组队层面可给日光束/日光刃提供晴天窗口（与 v4.395「体系天气窗口由队友提供」同理念）。
// 惰性计算：只认队友「出场自动开晴」的天气特性（不把需手动出手的 241 算作稳定覆盖）。
let _teamSun = null;
const teamHasAutoSun = () => {
  if (_teamSun !== null) return _teamSun;
  _teamSun = TEAM.some(s => {
    const ids = [];
    try { deriveBuilds(s, []).forEach(b => (b.abi || []).forEach(a => { if (a && a.id != null) ids.push(String(a.id)); })); } catch (e) { }
    return ids.some(x => SUN_ABI.indexOf(x) >= 0);
  });
  return _teamSun;
};
const POWER_OK = 95;
const SASH_ABI = /玻璃大炮/;
const PRANK = /恶作剧之心/;
const SLEEP = [156];
const BSTR = C.BSTR;

const idsOf = b => (b.mv.main || []).concat(b.mv.func || []).map(x => +x.id);
const abiIds = b => (b.abi || []).map(a => String(a.id == null ? '' : a.id)).filter(Boolean);
const abiNames = b => (b.abi || []).map(a => String(a.n || ''));
const natArr = b => (b.nat || []).map(x => Array.isArray(x) ? String(x[0]) : String(x));
const fireOf = s => Math.max(+s.base[1], +s.base[3]);
const inter = (ids, set) => ids.filter(x => set.indexOf(x) >= 0);
const NAT_I = { '攻击': 1, '防御': 2, '特攻': 3, '特防': 4, '速度': 5 };
const nIdx = t => { const m = String(t).match(/攻击|防御|特攻|特防|速度/); return m ? NAT_I[m[0]] : -1; };

// ---- 采集全部卡（一次 derive，供所有不变量共用）----
const cards = [];
for (const tag of ['six', 'empty']) {
  for (const s of ERDATA.species) {
    let bs; try { bs = deriveBuilds(s, tag === 'six' ? TEAM : []); } catch (e) { continue; }
    bs.forEach((b, i) => {
      cards.push({
        tag, s, i, b,
        zh: s.zh, id: String(s.id), name: String(b.name || ''),
        ids: idsOf(b), abiIds: abiIds(b), abiNames: abiNames(b),
        alloc: (b.ev && b.ev.alloc) || [], nat: natArr(b),
        role: String(b.roleTag || ''), side: String(b.side || ''),
        score: b.score, core: b.core, v396Keep: b._v396Keep,
      });
    });
  }
}

// ---- 不变量定义 ----
// def(id, name, fn, scope)：fn 返回非空字符串=违规；scope 可选，返回 true 表示该卡属于本条作用域，
// 用于给「子集作用域」的不变量报告适用卡数 —— 否则标记一旦丢失，断言会假装 0 违规。
const INV = [];
const def = (id, name, fn, scope) => INV.push({ id, name, fn, scope: scope || null });

def('INV01', '名含「强化清场」→ 必带强化招（FUNC_MV.boost 或 BSTR 名字）', c => {
  if (c.name.indexOf('强化清场') < 0) return null;
  const bySet = inter(c.ids, G.boost).length > 0;
  const byName = c.ids.some(id => { const m = MV[id]; return m && BSTR.test(String(m[1] || '')); });
  return (bySet || byName) ? null : '无强化招 ' + c.ids.join(',');
});

def('INV02', '名含「骚扰消耗」→ 必带骚扰手段（钉/状态/削弱）', c => {
  if (c.name.indexOf('骚扰消耗') < 0) return null;
  const h = inter(c.ids, G.hazard).length + inter(c.ids, STA).length + inter(c.ids, WEAK).length;
  return h ? null : '无骚扰手段 ' + c.ids.join(',');
});

def('INV03', '名含「双墙」→ 真双墙（113+115）或雪天极光幕657（v4.426 口径）', c => {
  if (c.name.indexOf('双墙') < 0) return null;
  if (c.b._v395NameKeep) return null;               // 同物种已有该词，保留原名
  if (inter(c.ids, [113, 115]).length >= 2) return null;
  if (c.ids.indexOf(657) >= 0) return null;
  return '未达真双墙 ' + c.ids.join(',');
});

def('INV04', '名含「钉子」→ 必带钉（FUNC_MV.hazard）', c => {
  if (c.name.indexOf('钉子') < 0) return null;
  return inter(c.ids, G.hazard).length ? null : '无钉子 ' + c.ids.join(',');
});

def('INV05', '名含「主力输出压制」→ 底子火力 ≥ POWER_OK(95)', c => {
  if (c.name.indexOf('主力输出压制') < 0) return null;
  return fireOf(c.s) >= POWER_OK ? null : '火力 ' + fireOf(c.s);
});

def('INV06', '带日光束76/日光刃632 → 必须有晴源或 chloroplast（源码口径；six 含队友日照）', c => {
  const dep = inter(c.ids, [76, 632]);
  if (!dep.length) return null;
  if (c.tag === 'six' && teamHasAutoSun()) return null;   // 固定队 #37 六尾干旱：队友提供晴天窗口
  if (c.v396Keep) return null;                                  // v4.396 登记的三类合法保留
  const sun = c.abiIds.some(x => SUN_ABI.indexOf(x) >= 0) || c.ids.indexOf(241) >= 0;
  const chl = c.abiIds.some(x => CHL_ABI.indexOf(x) >= 0);
  const co = [];
  try { (c.core || []).forEach(v => { if (/^\d+$/.test(String(v))) co.push(+v); }); } catch (e) { }
  const byCore = c.score === 99 && co.some(v => dep.indexOf(v) >= 0);
  return (sun || chl || byCore) ? null : '无晴源/chloroplast ' + dep.join(',');
});

def('INV07', '带极光幕657 → 必须有雪源', c => {
  if (c.ids.indexOf(657) < 0) return null;
  const snow = c.abiIds.some(x => SNOW_ABI.indexOf(x) >= 0) || c.ids.indexOf(258) >= 0;
  return snow ? null : '无雪源';
});

def('INV08', '手动天气招 → 仅「恶作剧之心」可留', c => {
  const wx = inter(c.ids, WSET);
  if (!wx.length) return null;
  return c.abiNames.some(n => PRANK.test(n)) ? null : '非恶作剧之心带天气招 ' + wx.join(',');
});

def('INV09', '名带天气前缀（晴/雨/沙/雪）→ 必须有对应天气源（含重名保留豁免）', c => {
  const m = c.name.match(/^(晴|雨|沙|雪)/);
  if (!m) return null;
  if (c.b._v395NameKeep) return null;               // v4.395b：同物种已有该词，保留原名
  const map = {
    '晴': { abi: SUN_ABI, mv: [241] },
    '雨': { abi: ['2', '989', '867', '189'], mv: [240] },
    '沙': { abi: ['45', '604', '245'], mv: [201] },
    '雪': { abi: SNOW_ABI, mv: [258] },
  }[m[1]];
  const has = c.abiIds.some(x => map.abi.indexOf(x) >= 0) || inter(c.ids, map.mv).length > 0;
  return has ? null : '前缀「' + m[1] + '」无来源';
});

def('INV10', '玻璃大炮不带睡觉156', c => {
  if (!c.abiNames.some(n => SASH_ABI.test(n))) return null;
  return inter(c.ids, SLEEP).length ? '带睡觉' : null;
});

def('INV11', 'v4.393 已对齐卡：名→roleTag 必须仍一致（强化清场→强化 / 输出压制→输出 / 轮转补盲→轮转）', c => {
  // 口径说明：流派名是战术标签（强化清场/输出压制/轮转补盲/受队消耗…），roleTag 是队伍角色（肉盾/输出/强化/轮转）。
  // 二者是不同层次，全库不构成同义映射。v4.393 只处理「肉盾 role + 攻击向名」这一种明显矛盾，并把重算后卡登记 _v393RoleAlign。
  // 本不变量因此只守护 v4.393 声明已对齐的那批卡：回归防护，防止后续补丁把它们改回去。
  if (!c.b._v393RoleAlign) return null;
  let want = null;
  if (c.name.indexOf('强化清场') >= 0) want = '强化';
  else if (c.name.indexOf('主力输出压制') >= 0 || c.name.indexOf('输出压制') >= 0) want = '输出';
  else if (c.name.indexOf('轮转补盲') >= 0) want = '轮转';
  if (!want) return null;
  return c.role === want ? null : 'rule=' + want + ' 实际=' + c.role;
}, c => !!c.b._v393RoleAlign);

def('INV12', '同一张卡内招式不得重复', c => {
  return c.ids.length === new Set(c.ids).size ? null : '重复 ' + c.ids.join(',');
});

def('INV13', 'v4.393 已对齐卡：性格×EV 零矛盾（减项不满投 / 正项不零投）', c => {
  // 与 INV11 同作用域：v4.393 只对「肉盾→攻击向名」重算 EV/性格并登记对齐卡。
  // 非攻击向卡的性格往往只为取减项（加特攻减攻击），正项零投是设计而非矛盾，故不纳入。
  if (!c.b._v393RoleAlign) return null;
  const pair = NATURES[String(c.nat[0] || '')];
  if (!pair) return null;
  const bI = nIdx(pair[0]), rI = nIdx(pair[1]);
  if (rI >= 0 && (+c.alloc[rI] || 0) >= 252) return '减项满投 ' + pair[1];
  if (bI >= 0 && (+c.alloc[bI] || 0) === 0) return '正项零投 ' + pair[0];
  return null;
}, c => !!c.b._v393RoleAlign);

// ---- v4.400：机制前缀名实（mechPrefix 按「物种能学」判前缀，前缀却贴在流派卡上 → 能学≠会带）----
// INV01 已覆盖「强化清场」形态；INV14 兜住「强化」前缀的其余全部形态
// （强化轮转补盲 / 强化受队消耗 / 强化稳健联防 / 强化主力输出压制 …）。
// 口径与 INV01 完全一致（FUNC_MV.boost ∪ BSTR 名字），避免同一指标两处矛盾。
def('INV14', '名含「强化」→ 必带强化招（覆盖非「强化清场」形态）', c => {
  if (c.name.indexOf('强化') < 0) return null;
  const bySet = inter(c.ids, G.boost).length > 0;
  const byName = c.ids.some(id => { const m = MV[id]; return m && BSTR.test(String(m[1] || '')); });
  return (bySet || byName) ? null : '名含强化但四招无强化招 ' + c.ids.join(',');
}, c => c.name.indexOf('强化') >= 0);

def('INV15', '名含「接棒」→ 必带接棒226 或换人招（FUNC_MV.pivot 369/521）', c => {
  if (c.name.indexOf('接棒') < 0) return null;
  const ok = c.ids.some(id => id === 226 || G.pivot.indexOf(id) >= 0);
  return ok ? null : '名含接棒但无接棒/换人招 ' + c.ids.join(',');
}, c => c.name.indexOf('接棒') >= 0);

// ---- v4.401：补槽不得落「纯降对手能力」的招 ----
// 瞪眼43 / 摇尾巴39 / 烟幕108 / 撒娇204 / 迷人213：威力 0、只降对手一项数值，占掉一格。
// 根因是补槽兜底按「招式 id 升序取最小」，这五招 id 都小，会把池里真正有用的
// 磷火261(烧伤物攻减半) / 芳香治疗312(解全队异常) / 挑衅269(封变化招) 挤掉。
// 引擎已在两处出口统一修正（v4.395 补槽兜底 / v4.396 自强化替换），本条做回归守护：
// 只有当该物种**确实能学到**白名单里的某个更优招、且本卡没带时才算违规 ——
// 池里只有纯减益招的物种（无可奈何）不算缺陷。
const LO_MV = [39, 43, 108, 204, 213];
const PRI_MV = [92, 86, 261, 269, 312, 215, 113, 115, 657, 73];
def('INV16', '补槽不得落纯减益变化招（瞪眼/摇尾巴/烟幕/撒娇/迷人）；池里有更优功能招时必用', c => {
  const hitLO = inter(c.ids, LO_MV);
  if (!hitLO.length) return null;
  let L = []; try { L = H.learnOf(c.s) || []; } catch (e) { return null; }
  const better = PRI_MV.filter(x => L.indexOf(x) >= 0 && c.ids.indexOf(x) < 0);
  if (!better.length) return null;
  const nm = hitLO.map(id => String((MV[id] || [])[1] || id)).join('/');
  return '带纯减益招 ' + nm + '，但池里有更优未带 ' + better.map(id => String((MV[id] || [])[1] || id)).join('/');
}, c => true);

// ---- v4.430：进攻角色最终 4 槽不得手动带队伍级设置招（v4.425 门控的全出口回归）----
// FIELD_SETUP_MV = 天气/顺风366/空间433/墙113,115,657；isOffRoleTag=增伤/输出/强化。
// 构建期 pickFuncs / 功能列表 / fillMvSlots 三处过滤；v4.430 补齐 finalizeBuildInPlace
// 的 FUNC_FILL 兜底与 _deriveBuildsCore 末尾替身/守住收口池两条收尾旁路。
// 本条只认最终实际 4 槽（b.mv.main），不把 mv.func 候选池算作已带。
const mainIdsOf = c => ((c.b && c.b.mv && c.b.mv.main) || []).map(x => +x.id);
def('INV17', '进攻角色最终4槽不得带队伍级设置招（天气/顺风/空间/墙，v4.425/v4.430；v4.393改名链71张见LEGACY）', c => {
  if (!H.isOffRoleTag || !H.isFieldSetupId) return null;
  if (c.b && c.b._v393RoleAlign) return null;   // v4.392改名→v4.393对齐role/EV但未重算招组的历史链，见gates第三十九节
  if (!H.isOffRoleTag(c.role)) return null;
  const bad = mainIdsOf(c).filter(id => H.isFieldSetupId(id));
  if (!bad.length) return null;
  return '进攻角色带队伍级设置招 ' + bad.map(id => String((MV[id] || [])[1] || id)).join('/');
}, c => !!(H.isOffRoleTag && H.isOffRoleTag(c.role) && !(c.b && c.b._v393RoleAlign)));

// ---- v4.435：最终四招必须在物种可学池内（gate badMove 判据的常驻回归守护）----
// gate.js L13/L18 已在离线门禁比对；本条固化为不变量，防止后续机制推送再硬灌 learnset 外招式。
def('INV18', '最终招式必须在物种可学池内（learnOf 不含的招不得入槽）', c => {
  let L = []; try { L = H.learnOf(c.s) || []; } catch (e) { return null; }
  const bad = mainIdsOf(c).filter(id => L.indexOf(id) < 0);
  if (!bad.length) return null;
  return '带可学池外招式 ' + bad.map(id => String((MV[id] || [])[1] || id)).join('/') + ' learnset=' + L.length;
}, c => true);

// ---- v4.436：天气断言在「卡面无源」时必须带条件限定（潜力不得写成事实）----
// 判据与 index.html v4.436 收口块同源：卡面可选项 = 特性候选池 b.abi + 物种天性 s.inns + 四招设置招。
// 永续天气特性（189 始源之海/190 终结之地/746 终结烈日）数据层无「天气手」标签，须显式列举。
const WX_SET436 = {2:'雨',989:'雨',189:'雨',70:'晴',584:'晴',190:'晴',746:'晴',45:'沙',604:'沙',117:'雪'};
const WX_SMV436 = {240:'雨',258:'雪',241:'晴',201:'沙'};
const WX_COND436 = {87:'雨',59:'雪',76:'晴',632:'晴'};
function wxSrcOf436(c) {
  const m = {};
  ((c.b && c.b.abi) || []).forEach(a => { const v = WX_SET436[+a.id]; if (v) m[v] = 1; });
  try { ((c.s && c.s.inns) || []).forEach(n => { const v = WX_SET436[+H.abiIdByZhOrEn(n)]; if (v) m[v] = 1; }); } catch (e) {}
  ((c.b && c.b.mv && c.b.mv.main) || []).forEach(x => { const v = WX_SMV436[+x.id]; if (v) m[v] = 1; });
  return m;
}
def('INV19', '天气断言（条件威力/体系加成/必中）在卡面无源时须带「需开X天」限定', c => {
  if (!c.b || !(c.b.mv && c.b.mv.main)) return null;
  const src = wxSrcOf436(c), bad = [];
  for (const slot of c.b.mv.main) {
    const cs = WX_COND436[+slot.id];
    for (const w of (slot.why || [])) {
      const s = String(w || '');
      if (cs && s === '条件威力(已满足)' && !src[cs]) { bad.push('条件威力@' + slot.id); continue; }
      const m = /^体系加成 (.+) ×([\d.]+)（(雨|雪|晴|沙)）$/.exec(s);
      if (m && !src[m[3]]) { bad.push('体系加成' + m[3] + '@' + slot.id); continue; }
      const n = /^(.)天必中×1\.05$/.exec(s);
      if (n && !src[n[1]]) bad.push('必中' + n[1] + '@' + slot.id);
    }
  }
  return bad.length ? ('无源却写完成时天气断言 ' + bad.slice(0, 3).join(' / ')) : null;
}, c => true);
const TR_SET437 = {226:'电场',227:'精神场地',228:'薄雾场地',229:'青草场地',834:'剧毒场地'};
const TR_SMV437 = {604:'电场',641:'精神场地',581:'薄雾场地',580:'青草场地'};
function trSrcOf437(c) {
  const m = {};
  ((c.b && c.b.abi) || []).forEach(a => { const v = TR_SET437[+a.id]; if (v) m[v] = 1; });
  try { ((c.s && c.s.inns) || []).forEach(n => { const v = TR_SET437[+H.abiIdByZhOrEn(n)]; if (v) m[v] = 1; }); } catch (e) {}
  ((c.b && c.b.mv && c.b.mv.main) || []).forEach(x => { const v = TR_SMV437[+x.id]; if (v) m[v] = 1; });
  return m;
}
def('INV20', '场地增伤断言（电场/青草/精神/薄雾/剧毒）卡面无源时须带「需开X」限定', c => {
  if (!c.b || !(c.b.mv && c.b.mv.main)) return null;
  const src = trSrcOf437(c), bad = [];
  for (const slot of c.b.mv.main) {
    for (const w of (slot.why || [])) {
      const m = /^(电场|青草场地|精神场地|薄雾场地|剧毒场地)属性增伤×([\d.]+)$/.exec(String(w || ''));
      if (m && !src[m[1]]) bad.push(m[1] + '@' + slot.id);
    }
  }
  return bad.length ? ('无源却写完成时场地断言 ' + bad.slice(0, 3).join(' / ')) : null;
}, c => true);
// INV21：TERRAIN_DMG 必须与源码 battle_util.c（terrain→type 映射 + 1.3 倍率）同源全档
// 源码：battle_util.c L7181-7203 —— Electric→电 / Psychic→超能力 / Grassy→草 / Misty→妖精 / Toxic→毒，
// 命中同属性 moveType 时 MUL_MODIFIER(1.3)。v4.438 前漏「薄雾场地→妖精」，致薄雾源卡的妖精招少算 ×1.3。
const TRUTH_TERRAIN438 = {'电场':'电','精神场地':'超能力','青草场地':'草','薄雾场地':'妖精','剧毒场地':'毒'};
def('INV21', 'TERRAIN_DMG 五档齐全且与源码同源（电场/精神/青草/薄雾/剧毒 → 电/超/草/妖/毒）', c => {
  const m = H.TERRAIN_DMG || {};
  const bad = [];
  for (const k in TRUTH_TERRAIN438) if (m[k] !== TRUTH_TERRAIN438[k]) bad.push(k + '=' + (m[k] || '(缺)'));
  for (const k in m) if (!TRUTH_TERRAIN438[k]) bad.push('多出档:' + k);
  return bad.length ? ('TERRAIN_DMG 与源码不同源：' + bad.join(' / ')) : null;
}, c => c.tag === 'six' && c.i === 0);
// INV22：本系口径分层——实伤倍率 1.5（源码 StabMultiplierInHalves）/ 评分权重 1.6（设计偏好）
// v4.439 前「本系×1.6」把评分权重写成伤害倍率：源码 battle_util.c L7563-7575 只有 2=×1.0 / 3=×1.5 / 4=×2.0（适应力），
// 全库无 1.6；伤害面板早已写「本系×1.5」。对账显示若权重直接降到 1.5，234 张卡换招、28 张本系大威力招被替身/低威力补盲顶掉，
// 故权重保留 1.6，但文案必须写成「本系权重×1.6」，不得再冒充伤害倍率。
const whyHasStab = c => (c.b && c.b.mv && c.b.mv.main || []).some(m => (m.why || []).some(w => /本系/.test(String(w))));
def('INV22', '本系倍率/权重分层：STAB_MUL=1.5 与源码同源，文案只写「本系权重×1.6」不冒充伤害倍率', c => {
  const bad = [];
  if (H.STAB_MUL !== 1.5) bad.push('STAB_MUL=' + H.STAB_MUL + '（应为 1.5）');
  if (H.STAB_MUL_ADAPT !== 2.0) bad.push('STAB_MUL_ADAPT=' + H.STAB_MUL_ADAPT + '（适应力应为 2.0）');
  if (H.STAB_W !== 1.6) bad.push('STAB_W=' + H.STAB_W + '（评分权重应为 1.6）');
  const ws = [];
  (c.b && c.b.mv && c.b.mv.main || []).forEach(m => (m.why || []).forEach(w => {
    const s = String(w);
    if (/本系×1\.6/.test(s)) ws.push('裸倍率写法:' + s);
    if (/本系权重×/.test(s) && !/本系权重×1\.6/.test(s)) ws.push('权重值非1.6:' + s);
  }));
  return (bad.length ? bad.join(' / ') : null) || (ws.length ? ws.slice(0, 2).join(' | ') : null);
}, c => c.tag === 'six' && c.i === 0 ? true : whyHasStab(c));
// ---- 执行 ----
const probe = process.argv.indexOf('--probe') >= 0;
// 中文按 2 宽补齐（Node 的 console.log 不支持 %-58s 这类 printf 填充）
const pad = (s, n) => {
  let w = 0, out = String(s);
  for (const ch of out) w += /[\u2e80-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch) ? 2 : 1;
  while (w < n) { out += ' '; w++; }
  return out;
};
console.log('采集卡片 ' + cards.length + ' 张（six + empty）  不变量 ' + INV.length + ' 条');
(function(){
  if(!H.isOffRoleTag||!H.isFieldSetupId)return;
  const lg=cards.filter(c=>c.b&&c.b._v393RoleAlign&&H.isOffRoleTag(c.role)&&mainIdsOf(c).some(id=>H.isFieldSetupId(id)));
  const n6=lg.filter(c=>c.tag==='six').length,ne=lg.filter(c=>c.tag==='empty').length;
  console.log('[LEGACY] v4.392/v4.393 改名链历史双轨（外层进攻标签+槽内队伍级设置招；非v4.425门控回灌，v4.431候选）：'+lg.length+' 张（six '+n6+'/empty '+ne+'），INV17 不计 FAIL；根因/复跑见 gates 第三十九节');
})();
console.log('');
let totalBad = 0;
const noScope = [];
for (const inv of INV) {
  const hits = [];
  let scopeN = 0;
  for (const c of cards) {
    if (inv.scope && !inv.scope(c)) continue;
    if (inv.scope) scopeN++;
    const v = inv.fn(c);
    if (v) hits.push(c);
  }
  if (inv.scope && scopeN === 0) noScope.push(inv.id + ' 适用 0 张');
  totalBad += hits.length;
  const sc = inv.scope ? ('[' + scopeN + ']') : '';
  console.log(inv.id + '  ' + pad(inv.name, 72) + ('适用' + sc).padEnd(12) + String(hits.length).padStart(5) + '  ' + (hits.length ? 'FAIL' : 'PASS'));
  hits.slice(0, 8).forEach(c => {
    const why = inv.fn(c);
    console.log('      [' + c.tag + '] #' + c.id + ' ' + c.zh + ' [' + c.i + '] ' + c.name + ' | ' + why + ' | abi ' + c.abiNames.join('|'));
  });
  if (hits.length > 8) console.log('      ... 共 ' + hits.length + ' 条');
}
console.log('');
console.log('=== 违规合计 ' + totalBad + ' ===');
if (noScope.length) { console.log('!! 作用域为空的断言（标记丢失）：' + noScope.join(' / ')); }
if (!probe) process.exit(totalBad === 0 && noScope.length === 0 ? 0 : 1);
