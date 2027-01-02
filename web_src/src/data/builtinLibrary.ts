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
  const clean = s.replace(/[^0-9+\\-*/(). ]/g, "").replace(/\\s+/g, "");
  if (!clean) return "0";
  const tokens = clean.match(/(\\d+\\.?\\d*|\\.\\d+|[+\\-*/])/g) || [];
  if (!tokens.length) return "0";
  const fixed = [];
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if ((tk === "-" || tk === "+") && (i === 0 || ["+","-","*","/"].includes(tokens[i - 1])) && i + 1 < tokens.length && !["+","-","*","/"].includes(tokens[i + 1])) {
      fixed.push(tk + tokens[i + 1]);
      i++;
    } else {
      fixed.push(tk);
    }
  }
  const firstNum = parseFloat(fixed[0]);
  if (isNaN(firstNum)) return "0";
  const nums = [firstNum];
  const ops = [];
  for (let i = 1; i < fixed.length; i += 2) {
    const op = fixed[i], rhs = parseFloat(fixed[i + 1]);
    if (!["+","-","*","/"].includes(op) || isNaN(rhs)) break;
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
  {
    key: 'password_gen',
    name: '비밀번호 생성기',
    category: '보안',
    license: 'MIT',
    description: '길이·대문자·숫자·특수문자 조합으로 안전한 랜덤 비밀번호 생성',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 10px; }
.title { font-size: 14px; font-weight: 700; }
.out-row { display: flex; gap: 6px; align-items: center; }
.out { flex: 1; min-width: 0; padding: 8px 10px; border-radius: 8px; border: 1px solid #cbd5e1; font-family: monospace; font-size: 13px; background: transparent; color: inherit; }
.btn { padding: 7px 12px; border-radius: 8px; border: 0; background: #4f46e5; color: #fff; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.btn.sub { background: transparent; color: inherit; border: 1px solid #cbd5e1; }
.opts { display: flex; flex-wrap: wrap; gap: 10px; font-size: 12px; align-items: center; }
.len { width: 58px; padding: 4px 6px; border: 1px solid #cbd5e1; border-radius: 6px; background: transparent; color: inherit; font-variant-numeric: tabular-nums; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="title">비밀번호 생성기</div><div class="out-row"><input class="out" id="pwOut" readonly /><button type="button" class="btn" id="pwGen">생성</button><button type="button" class="btn sub" id="pwCopy">복사</button></div><div class="opts"><label>길이 <input class="len" id="pwLen" type="number" min="6" max="48" value="16" /></label><label><input type="checkbox" id="pwUp" checked /> 대문자</label><label><input type="checkbox" id="pwNum" checked /> 숫자</label><label><input type="checkbox" id="pwSym" checked /> 특수문자</label></div></div>';
const out = document.getElementById("pwOut");
const copyBtn = document.getElementById("pwCopy");
const generate = () => {
  let pool = "abcdefghijklmnopqrstuvwxyz";
  if (document.getElementById("pwUp").checked) pool += "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  if (document.getElementById("pwNum").checked) pool += "0123456789";
  if (document.getElementById("pwSym").checked) pool += "!@#$%^&*_-+=";
  const len = Math.max(6, Math.min(48, parseInt(document.getElementById("pwLen").value || "16", 10) || 16));
  const arr = new Uint32Array(len);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(arr);
  else for (let i = 0; i < len; i++) arr[i] = Math.floor(Math.random() * 1e9);
  let res = "";
  for (let i = 0; i < len; i++) res += pool[arr[i] % pool.length];
  out.value = res;
};
document.getElementById("pwGen").addEventListener("click", generate);
copyBtn.addEventListener("click", () => {
  out.select();
  document.execCommand("copy");
  copyBtn.textContent = "복사됨";
  setTimeout(() => { copyBtn.textContent = "복사"; }, 1200);
});
generate();`,
  },
  {
    key: 'word_counter',
    name: '글자 수 · 단어 수 계산기',
    category: '유틸리티',
    license: 'MIT',
    description: '공백 포함/제외 글자 수, 단어 수, 줄 수, 예상 읽기 시간 즉시 계산',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 8px; }
.title { font-size: 14px; font-weight: 700; }
.area { width: 100%; min-height: 92px; padding: 9px; border-radius: 8px; border: 1px solid #cbd5e1; background: transparent; color: inherit; font-size: 13px; resize: vertical; font-family: inherit; }
.stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; font-size: 12px; font-variant-numeric: tabular-nums; }
.box { padding: 6px 8px; border-radius: 7px; border: 1px solid #e2e8f0; display: flex; justify-content: space-between; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="title">글자 수 계산기</div><textarea class="area" id="wcIn" placeholder="분석할 문장을 입력하세요..."></textarea><div class="stats"><div class="box"><span>공백 포함</span><strong id="wcAll">0자</strong></div><div class="box"><span>공백 제외</span><strong id="wcNo">0자</strong></div><div class="box"><span>단어 수</span><strong id="wcWord">0개</strong></div><div class="box"><span>예상 읽기</span><strong id="wcRead">0초</strong></div></div></div>';
const inp = document.getElementById("wcIn");
const sync = () => {
  const t = inp.value;
  const noSpace = t.replace(/\\s/g, "").length;
  const words = t.trim() ? t.trim().split(/\\s+/).length : 0;
  const sec = Math.ceil(words * 0.35);
  document.getElementById("wcAll").textContent = t.length + "자";
  document.getElementById("wcNo").textContent = noSpace + "자";
  document.getElementById("wcWord").textContent = words + "개";
  document.getElementById("wcRead").textContent = sec >= 60 ? Math.floor(sec / 60) + "분 " + (sec % 60) + "초" : sec + "초";
};
inp.addEventListener("input", sync);`,
  },
  {
    key: 'random_picker',
    name: '랜덤 추첨 · 주사위 · 동전',
    category: '유틸리티',
    license: 'MIT',
    description: '쉼표로 구분한 항목 추첨, 1~6 주사위, 앞/뒤 동전 던지기',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 10px; }
.title { font-size: 14px; font-weight: 700; }
.inp { width: 100%; padding: 7px 10px; border-radius: 8px; border: 1px solid #cbd5e1; background: transparent; color: inherit; font-size: 12px; }
.row { display: flex; flex-wrap: wrap; gap: 6px; }
.btn { padding: 6px 11px; border-radius: 8px; border: 1px solid #cbd5e1; background: transparent; color: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
.btn.primary { background: #4f46e5; border-color: #4f46e5; color: #fff; }
.res { padding: 10px; border-radius: 8px; border: 1px dashed #cbd5e1; font-size: 15px; font-weight: 700; text-align: center; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="title">랜덤 추첨기</div><input class="inp" id="rpList" value="김치찌개, 비빔밥, 초밥, 파스타, 국밥" placeholder="항목을 쉼표(,)로 구분" /><div class="row"><button type="button" class="btn primary" id="rpPick">항목 추첨</button><button type="button" class="btn" id="rpDice">주사위 (1~6)</button><button type="button" class="btn" id="rpCoin">동전 던지기</button></div><div class="res" id="rpRes">버튼을 눌러 결과를 확인하세요</div></div>';
const res = document.getElementById("rpRes");
document.getElementById("rpPick").addEventListener("click", () => {
  const items = document.getElementById("rpList").value.split(",").map((s) => s.trim()).filter(Boolean);
  if (!items.length) { res.textContent = "항목을 입력해 주세요"; return; }
  res.textContent = "당첨: " + items[Math.floor(Math.random() * items.length)];
});
document.getElementById("rpDice").addEventListener("click", () => {
  res.textContent = "주사위 결과: " + (Math.floor(Math.random() * 6) + 1);
});
document.getElementById("rpCoin").addEventListener("click", () => {
  res.textContent = "동전 결과: " + (Math.random() < 0.5 ? "앞면" : "뒷면");
});`,
  },
  {
    key: 'date_dday',
    name: 'D-Day 날짜 계산기',
    category: '생산성',
    license: 'MIT',
    description: '목표 날짜를 선택하면 오늘 기준 남은 일수 또는 경과일을 계산',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 10px; }
.title { font-size: 14px; font-weight: 700; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.inp { padding: 6px 10px; border-radius: 8px; border: 1px solid #cbd5e1; background: transparent; color: inherit; font-size: 13px; }
.out { font-size: 22px; font-weight: 700; color: #4f46e5; font-variant-numeric: tabular-nums; }
.sub { font-size: 12px; color: #64748b; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="title">D-Day 계산기</div><div class="row"><input type="date" class="inp" id="ddDate" /><input type="text" class="inp" id="ddLabel" placeholder="일정 이름" value="목표일" style="flex:1;min-width:100px;" /></div><div><div class="out" id="ddOut">날짜를 선택하세요</div><div class="sub" id="ddSub"></div></div></div>';
const dateEl = document.getElementById("ddDate");
const labelEl = document.getElementById("ddLabel");
const outEl = document.getElementById("ddOut");
const subEl = document.getElementById("ddSub");
const nextMonth = new Date(Date.now() + 30 * 86400000);
const pad2 = (n) => String(n).padStart(2, "0");
dateEl.value = nextMonth.getFullYear() + "-" + pad2(nextMonth.getMonth() + 1) + "-" + pad2(nextMonth.getDate());
const calc = () => {
  if (!dateEl.value) return;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const [y, m, d] = dateEl.value.split("-").map(Number);
  const target = new Date(y, m - 1, d).getTime();
  const diff = Math.round((target - today) / 86400000);
  const name = labelEl.value.trim() || "목표일";
  if (diff === 0) { outEl.textContent = "D-DAY"; subEl.textContent = name + " 오늘입니다."; }
  else if (diff > 0) { outEl.textContent = "D-" + diff; subEl.textContent = name + "까지 " + diff + "일 남았습니다."; }
  else { outEl.textContent = "D+" + Math.abs(diff); subEl.textContent = name + "로부터 " + Math.abs(diff) + "일 지났습니다."; }
};
dateEl.addEventListener("change", calc);
labelEl.addEventListener("input", calc);
calc();`,
  },
  {
    key: 'tip_split',
    name: '더치페이 · 비율 계산기',
    category: '유틸리티',
    license: 'MIT',
    description: '총액, 인원 수, 할인/팁 비율을 입력해 1인당 금액을 바로 계산',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 10px; }
.title { font-size: 14px; font-weight: 700; }
.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.fld { display: flex; flex-direction: column; gap: 3px; font-size: 11px; color: #64748b; }
.inp { width: 100%; padding: 6px 8px; border-radius: 7px; border: 1px solid #cbd5e1; background: transparent; color: inherit; font-size: 13px; font-variant-numeric: tabular-nums; }
.out { padding: 9px 12px; border-radius: 8px; border: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: baseline; font-variant-numeric: tabular-nums; }
.per { font-size: 18px; font-weight: 700; color: #4f46e5; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="title">더치페이 계산기</div><div class="grid"><label class="fld">총액(원)<input class="inp" id="spAmt" type="number" value="60000" min="0" /></label><label class="fld">인원(명)<input class="inp" id="spCnt" type="number" value="3" min="1" /></label><label class="fld">할인/팁(%)<input class="inp" id="spPct" type="number" value="0" /></label></div><div class="out"><span style="font-size:12px;">1인당 결제 금액</span><span class="per" id="spPer">20,000원</span></div></div>';
const calc = () => {
  const amt = Math.max(0, parseFloat(document.getElementById("spAmt").value || "0") || 0);
  const cnt = Math.max(1, parseInt(document.getElementById("spCnt").value || "1", 10) || 1);
  const pct = parseFloat(document.getElementById("spPct").value || "0") || 0;
  const total = amt * (1 + pct / 100);
  const per = Math.ceil(total / cnt);
  document.getElementById("spPer").textContent = per.toLocaleString("ko-KR") + "원";
};
["spAmt", "spCnt", "spPct"].forEach((id) => document.getElementById(id).addEventListener("input", calc));`,
  },
  {
    key: 'json_formatter',
    name: 'JSON 정렬 · 검사기',
    category: '개발',
    license: 'MIT',
    description: 'JSON 문법 오류 확인, 보기 좋게 들여쓰기 정렬, 한 줄 압축 지원',
    html: '',
    css: `.wrap { display: flex; flex-direction: column; gap: 8px; }
.title { font-size: 14px; font-weight: 700; }
.area { width: 100%; min-height: 100px; padding: 8px; border-radius: 8px; border: 1px solid #cbd5e1; background: transparent; color: inherit; font-family: monospace; font-size: 12px; resize: vertical; }
.row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.btn { padding: 5px 11px; border-radius: 7px; border: 1px solid #cbd5e1; background: transparent; color: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
.btn.primary { background: #4f46e5; border-color: #4f46e5; color: #fff; }
.msg { font-size: 11px; color: #64748b; }`,
    js: `host.innerHTML = '<div class="wrap"><div class="title">JSON 정렬 · 검사기</div><textarea class="area" id="jsIn">{"name":"ModuleFlow","items":[1,2,3],"ok":true}</textarea><div class="row"><button type="button" class="btn primary" id="jsFmt">보기 좋게 정렬</button><button type="button" class="btn" id="jsMin">한 줄 압축</button><span class="msg" id="jsMsg">대기 중</span></div></div>';
const area = document.getElementById("jsIn");
const msg = document.getElementById("jsMsg");
const run = (indent) => {
  try {
    const parsed = JSON.parse(area.value);
    area.value = JSON.stringify(parsed, null, indent);
    msg.textContent = "정상 JSON입니다.";
    msg.style.color = "#059669";
  } catch (e) {
    msg.textContent = "오류: " + (e && e.message ? e.message : String(e));
    msg.style.color = "#dc2626";
  }
};
document.getElementById("jsFmt").addEventListener("click", () => run(2));
document.getElementById("jsMin").addEventListener("click", () => run(0));`,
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
    id: 'preset_daily',
    title: '일상 간편 도구',
    description: 'D-Day 계산기 · 더치페이 계산기 · 랜덤 추첨기',
    layout: 'grid',
    moduleKeys: ['date_dday', 'tip_split', 'random_picker'],
  },
  {
    id: 'preset_dev_toolkit',
    title: '개발자 미니 툴킷',
    description: 'JSON 정렬기 · 비밀번호 생성기 · 글자 수 계산기',
    layout: 'grid',
    moduleKeys: ['json_formatter', 'password_gen', 'word_counter'],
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
