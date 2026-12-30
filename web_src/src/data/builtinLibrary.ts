import { MergeOptions, ModuleItem, PresetBundle } from '../types/module';

export const DEFAULT_OPTIONS: MergeOptions = {
  appTitle: '내 조합 단일 HTML 앱',
  dark: false,
  layout: 'grid',
  isolation: 'scoped',
  outputTheme: 'light',
  allowDocumentFallback: true,
  wrapEsm: true,
  autoRunReadyHooks: true,
  showModuleHeaders: true,
  includeThemeToggle: true,
};

interface BuiltinTemplate {
  key: string;
  name: string;
  category: string;
  license: string;
  description: string;
  html: string;
  css: string;
  js: string;
}

export const BUILTIN_TEMPLATES: BuiltinTemplate[] = [
  {
    key: 'counter',
    name: '카운터 위젯',
    category: '유틸리티',
    license: 'MIT',
    description: '증가/감소/초기화와 단위 설정을 지원하는 경량 카운터',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 10px; }
.title { margin: 0; font-size: 14px; font-weight: 700; }
.val { font-size: 28px; font-weight: 700; font-variant-numeric: tabular-nums; }
.row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.btn { padding: 6px 12px; border-radius: 8px; border: 1px solid #cbd5e1; background: #0f172a; color: #fff; font-size: 12px; font-weight: 600; cursor: pointer; }
.btn.sub { background: transparent; color: inherit; }
.step { width: 64px; padding: 5px 8px; border: 1px solid #cbd5e1; border-radius: 8px; background: transparent; color: inherit; font-size: 12px; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="title">카운터</div><div class="val" id="val">0</div><div class="row"><button class="btn" id="inc">+1</button><button class="btn sub" id="dec">-1</button><button class="btn sub" id="rst">초기화</button><label style="font-size:12px;margin-left:auto;display:flex;align-items:center;gap:4px;">단위 <input class="step" id="step" type="number" min="1" value="1" /></label></div></div>';
let n = 0;
const val = document.getElementById("val");
const stepEl = document.getElementById("step");
const getStep = () => Math.max(1, parseInt(stepEl.value || "1", 10) || 1);
const render = () => { val.textContent = String(n); };
document.getElementById("inc").addEventListener("click", () => { n += getStep(); render(); });
document.getElementById("dec").addEventListener("click", () => { n -= getStep(); render(); });
document.getElementById("rst").addEventListener("click", () => { n = 0; render(); });`,
  },
  {
    key: 'temp_converter',
    name: '온도·단위 변환기',
    category: '유틸리티',
    license: 'MIT',
    description: '℃/℉, km/mi, kg/lb를 즉시 양방향 변환하는 도구',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 10px; }
.title { margin: 0; font-size: 14px; font-weight: 700; }
.row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.sel, .inp { padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: transparent; color: inherit; font-size: 13px; }
.inp { width: 108px; font-variant-numeric: tabular-nums; }
.out { font-size: 16px; font-weight: 700; color: #4f46e5; font-variant-numeric: tabular-nums; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="title">단위 변환기</div><div class="row"><select class="sel" id="mode"><option value="c2f">℃ → ℉</option><option value="km2mi">km → mi</option><option value="kg2lb">kg → lb</option></select><input class="inp" id="inp" type="number" value="25" /><span class="out" id="out">77.0 ℉</span></div></div>';
const modeEl = document.getElementById("mode");
const inpEl = document.getElementById("inp");
const outEl = document.getElementById("out");
const calc = () => {
  const v = parseFloat(inpEl.value || "0") || 0;
  const mode = modeEl.value;
  if (mode === "c2f") outEl.textContent = ((v * 9) / 5 + 32).toFixed(1) + " ℉";
  else if (mode === "km2mi") outEl.textContent = (v * 0.621371).toFixed(2) + " mi";
  else outEl.textContent = (v * 2.20462).toFixed(2) + " lb";
};
modeEl.addEventListener("change", calc);
inpEl.addEventListener("input", calc);`,
  },
  {
    key: 'mini_checklist',
    name: '빠른 체크리스트',
    category: '생산성',
    license: 'Apache-2.0',
    description: '추가, 완료 토글, 삭제 및 남은 개수 집계가 되는 할 일 목록',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 8px; }
.head { display: flex; justify-content: space-between; align-items: center; }
.title { font-size: 14px; font-weight: 700; }
.meta { font-size: 11px; color: #64748b; font-variant-numeric: tabular-nums; }
.row { display: flex; gap: 6px; }
.inp { flex: 1; min-width: 120px; padding: 6px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: transparent; color: inherit; font-size: 13px; }
.btn { padding: 6px 12px; border: 0; border-radius: 8px; background: #4f46e5; color: #fff; font-size: 12px; font-weight: 600; cursor: pointer; }
.list { list-style: none; padding: 0; margin: 0; display: grid; gap: 4px; }
.item { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 7px; border: 1px solid #e2e8f0; font-size: 13px; }
.item.done span { text-decoration: line-through; opacity: 0.55; }
.del { margin-left: auto; border: 0; background: transparent; color: #dc2626; font-size: 11px; cursor: pointer; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="head"><span class="title">체크리스트</span><span class="meta" id="stat">0/2 완료</span></div><div class="row"><input class="inp" id="todoIn" placeholder="할 일을 입력 후 Enter" /><button class="btn" id="todoAdd">추가</button></div><ul class="list" id="todoList"></ul></div>';
let items = [
  { text: "모듈 조합 확인하기", done: false },
  { text: "단일 HTML 저장 테스트", done: false }
];
const listEl = document.getElementById("todoList");
const statEl = document.getElementById("stat");
const inpEl = document.getElementById("todoIn");
const render = () => {
  listEl.innerHTML = "";
  items.forEach((it, idx) => {
    const li = document.createElement("li");
    li.className = "item" + (it.done ? " done" : "");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = it.done;
    cb.addEventListener("change", () => { items[idx].done = cb.checked; render(); });
    const sp = document.createElement("span");
    sp.textContent = it.text;
    const del = document.createElement("button");
    del.className = "del";
    del.type = "button";
    del.textContent = "삭제";
    del.addEventListener("click", () => { items.splice(idx, 1); render(); });
    li.append(cb, sp, del);
    listEl.appendChild(li);
  });
  const doneCount = items.filter((i) => i.done).length;
  statEl.textContent = doneCount + "/" + items.length + " 완료";
};
const addItem = () => {
  const t = inpEl.value.trim();
  if (!t) return;
  items.push({ text: t, done: false });
  inpEl.value = "";
  render();
};
document.getElementById("todoAdd").addEventListener("click", addItem);
inpEl.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addItem(); } });
render();`,
  },
  {
    key: 'focus_timer',
    name: '집중 타이머 · 스톱워치',
    category: '생산성',
    license: 'BSD-3-Clause',
    description: '25분 집중 카운트다운과 스톱워치 전환이 가능한 타이머',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 10px; }
.head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.title { font-size: 14px; font-weight: 700; }
.t-val { font-size: 28px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
.row { display: flex; flex-wrap: wrap; gap: 6px; }
.btn { padding: 6px 12px; border-radius: 8px; border: 1px solid #cbd5e1; background: transparent; color: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
.btn.primary { background: #0f172a; border-color: #0f172a; color: #fff; }
.mode-btn.active { border-color: #4f46e5; color: #4f46e5; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="head"><span class="title">타이머</span><div class="row"><button class="btn mode-btn active" id="mSw">스톱워치</button><button class="btn mode-btn" id="mPm">25분 집중</button></div></div><div class="t-val" id="clock">00:00</div><div class="row"><button class="btn primary" id="start">시작</button><button class="btn" id="stop">정지</button><button class="btn" id="reset">초기화</button></div></div>';
let mode = "sw", sec = 0, id = null;
const clockEl = document.getElementById("clock");
const mSw = document.getElementById("mSw");
const mPm = document.getElementById("mPm");
const render = () => {
  const s = Math.max(0, sec);
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  clockEl.textContent = mm + ":" + ss;
};
const stop = () => { if (id) { clearInterval(id); id = null; } };
const setMode = (next) => {
  stop();
  mode = next;
  sec = mode === "pm" ? 1500 : 0;
  mSw.classList.toggle("active", mode === "sw");
  mPm.classList.toggle("active", mode === "pm");
  render();
};
mSw.addEventListener("click", () => setMode("sw"));
mPm.addEventListener("click", () => setMode("pm"));
document.getElementById("start").addEventListener("click", () => {
  if (id) return;
  id = setInterval(() => {
    sec += mode === "pm" ? -1 : 1;
    if (mode === "pm" && sec <= 0) { sec = 0; stop(); }
    render();
  }, 1000);
});
document.getElementById("stop").addEventListener("click", stop);
document.getElementById("reset").addEventListener("click", () => { stop(); sec = mode === "pm" ? 1500 : 0; render(); });`,
  },
  {
    key: 'calculator',
    name: '안전 수식 계산기',
    category: '유틸리티',
    license: 'MIT',
    description: 'eval 없이 안전한 파서로 동작하는 깔끔한 사칙연산 계산기',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 8px; }
.title { font-size: 14px; font-weight: 700; }
.screen { padding: 10px 12px; border-radius: 8px; border: 1px solid #cbd5e1; text-align: right; font-size: 20px; font-weight: 700; font-variant-numeric: tabular-nums; min-height: 46px; }
.grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.key { padding: 8px 0; border-radius: 8px; border: 1px solid #cbd5e1; background: transparent; color: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
.key.op { color: #4f46e5; }
.key.eq { background: #4f46e5; border-color: #4f46e5; color: #fff; grid-column: span 2; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="title">계산기</div><div class="screen" id="scr">0</div><div class="grid" id="keys"></div></div>';
const keys = ["7","8","9","/","4","5","6","*","1","2","3","-","0",".","C","+","⌫","="];
const scr = document.getElementById("scr");
const grid = document.getElementById("keys");
let expr = "";
const safeCalc = (s) => {
  const clean = s.replace(/[^0-9+\\-*/(). ]/g, "");
  if (!clean) return "0";
  const tokens = clean.match(/(\\d+\\.?\\d*|\\.\\d+|[+\\-*/])/g) || [];
  if (!tokens.length) return "0";
  const nums = [parseFloat(tokens[0])];
  const ops = [];
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i], rhs = parseFloat(tokens[i + 1]);
    if (isNaN(rhs)) break;
    if (op === "*") nums[nums.length - 1] *= rhs;
    else if (op === "/") nums[nums.length - 1] = rhs === 0 ? NaN : nums[nums.length - 1] / rhs;
    else { ops.push(op); nums.push(rhs); }
  }
  let res = nums[0];
  for (let i = 0; i < ops.length; i++) res = ops[i] === "+" ? res + nums[i + 1] : res - nums[i + 1];
  return Number.isFinite(res) ? String(Math.round(res * 1e6) / 1e6) : "오류";
};
keys.forEach((k) => {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = k;
  b.className = "key" + (["+","-","*","/"].includes(k) ? " op" : "") + (k === "=" ? " eq" : "");
  b.addEventListener("click", () => {
    if (k === "C") expr = "";
    else if (k === "⌫") expr = expr.slice(0, -1);
    else if (k === "=") expr = safeCalc(expr);
    else expr += k;
    scr.textContent = expr || "0";
  });
  grid.appendChild(b);
});`,
  },
  {
    key: 'color_picker',
    name: '컬러 피커 · HEX/RGB',
    category: '디자인',
    license: 'MIT',
    description: '색상 선택 시 HEX/RGB 코드와 명도 대비 색상을 바로 확인',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 10px; }
.title { font-size: 14px; font-weight: 700; }
.row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.swatch { width: 56px; height: 56px; border-radius: 10px; border: 1px solid #cbd5e1; flex-shrink: 0; }
.info { display: flex; flex-direction: column; gap: 4px; font-size: 12px; font-variant-numeric: tabular-nums; }
.btn { padding: 5px 10px; border-radius: 7px; border: 1px solid #cbd5e1; background: transparent; color: inherit; font-size: 11px; cursor: pointer; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="title">컬러 피커</div><div class="row"><div class="swatch" id="sw" style="background:#4f46e5;"></div><input type="color" id="cp" value="#4f46e5" style="width:44px;height:36px;border:0;background:transparent;cursor:pointer;" /><div class="info"><div id="hex">#4F46E5</div><div id="rgb">rgb(79, 70, 229)</div><button type="button" class="btn" id="copyHex">HEX 복사</button></div></div></div>';
const cp = document.getElementById("cp");
const sw = document.getElementById("sw");
const hexEl = document.getElementById("hex");
const rgbEl = document.getElementById("rgb");
const copyBtn = document.getElementById("copyHex");
const update = () => {
  const h = cp.value;
  sw.style.background = h;
  hexEl.textContent = h.toUpperCase();
  const r = parseInt(h.slice(1, 3), 16), g = parseInt(h.slice(3, 5), 16), b = parseInt(h.slice(5, 7), 16);
  rgbEl.textContent = "rgb(" + r + ", " + g + ", " + b + ")";
};
cp.addEventListener("input", update);
copyBtn.addEventListener("click", () => {
  const t = document.createElement("textarea");
  t.value = cp.value.toUpperCase();
  document.body.appendChild(t);
  t.select();
  document.execCommand("copy");
  document.body.removeChild(t);
  copyBtn.textContent = "복사됨";
  setTimeout(() => { copyBtn.textContent = "HEX 복사"; }, 1200);
});`,
  },
  {
    key: 'quick_memo',
    name: '빠른 메모장',
    category: '생산성',
    license: 'Apache-2.0',
    description: '글자 수/줄 수 실시간 계산과 로컬 자동 임시 저장을 지원하는 메모장',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 8px; }
.head { display: flex; justify-content: space-between; align-items: center; }
.title { font-size: 14px; font-weight: 700; }
.stat { font-size: 11px; color: #64748b; font-variant-numeric: tabular-nums; }
.area { width: 100%; min-height: 110px; padding: 10px; border-radius: 8px; border: 1px solid #cbd5e1; background: transparent; color: inherit; font-size: 13px; resize: vertical; font-family: inherit; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="head"><span class="title">빠른 메모</span><span class="stat" id="mstat">0자 · 1줄</span></div><textarea class="area" id="marea" placeholder="아이디어, 링크, 임시 메모를 입력하세요..."></textarea></div>';
const area = document.getElementById("marea");
const stat = document.getElementById("mstat");
const KEY = "mf_quick_memo_v1";
try { area.value = localStorage.getItem(KEY) || ""; } catch {}
const sync = () => {
  const v = area.value;
  const lines = v ? v.split("\\n").length : 1;
  stat.textContent = v.length + "자 · " + lines + "줄";
  try { localStorage.setItem(KEY, v); } catch {}
};
area.addEventListener("input", sync);
sync();`,
  },
  {
    key: 'tag_highlighter',
    name: '태그 강조 테스트',
    category: '테스트',
    license: 'Apache-2.0',
    description: '동일 .btn 클래스 충돌 방지 및 스코핑 테스트용 위젯',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 10px; }
.title { font-size: 14px; font-weight: 700; }
.btn { padding: 6px 12px; border-radius: 8px; border: 1px solid #0f766e; background: #0f766e; color: #fff; font-size: 12px; font-weight: 600; cursor: pointer; align-self: flex-start; }
.tags { display: flex; flex-wrap: wrap; gap: 6px; }
.tag { padding: 3px 10px; border-radius: 6px; background: #f1f5f9; color: #0f172a; font-size: 12px; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="title">태그 강조</div><button class="btn" id="tgl">강조 전환</button><div class="tags"><span class="tag">스코핑</span><span class="tag">오프라인</span><span class="tag">충돌방지</span></div></div>';
let active = false;
document.getElementById("tgl").addEventListener("click", () => {
  active = !active;
  document.querySelectorAll(".tag").forEach((el) => {
    el.style.background = active ? "#ccfbf1" : "#f1f5f9";
    el.style.color = active ? "#115e59" : "#0f172a";
  });
});`,
  },
];

export const CURATED_PRESETS: PresetBundle[] = [
  {
    id: 'preset_productivity',
    title: '생산성 미니 대시보드',
    description: '체크리스트 · 집중 타이머 · 빠른 메모',
    layout: 'grid',
    moduleKeys: ['mini_checklist', 'focus_timer', 'quick_memo'],
  },
  {
    id: 'preset_utility',
    title: '필수 유틸리티 3종',
    description: '안전 계산기 · 단위 변환기 · 카운터',
    layout: 'grid',
    moduleKeys: ['calculator', 'temp_converter', 'counter'],
  },
  {
    id: 'preset_collision_demo',
    title: '스코핑 충돌 방지 테스트',
    description: '동일 클래스(.btn)와 ID(#val)가 포함된 조합 검증',
    layout: 'stack',
    moduleKeys: ['counter', 'tag_highlighter', 'color_picker'],
  },
];

export function instantiateTemplate(
  key: string,
  sourceKind: 'sample' | 'builtin' = 'builtin'
): ModuleItem | null {
  const tpl = BUILTIN_TEMPLATES.find((t) => t.key === key);
  if (!tpl) return null;
  const uid = `mod_${tpl.key}_${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 90 + 10)}`;
  return {
    id: uid,
    name: tpl.name,
    url: `builtin://library/${tpl.key}`,
    license: tpl.license,
    sourceKind,
    enabled: true,
    html: tpl.html,
    css: tpl.css,
    js: tpl.js,
    originalHtml: tpl.html,
    originalCss: tpl.css,
    originalJs: tpl.js,
    esmDetected: false,
    esmWrapped: false,
    esmWarning: '',
    globalEventWarnings: [],
    externalDeps: [],
    notes: tpl.description,
  };
}

export function getInitialSampleModules(): ModuleItem[] {
  return [
    instantiateTemplate('counter', 'sample'),
    instantiateTemplate('mini_checklist', 'sample'),
    instantiateTemplate('focus_timer', 'sample'),
  ].filter((m): m is ModuleItem => m !== null);
}
