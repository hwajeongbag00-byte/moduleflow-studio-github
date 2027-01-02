import { MergeOptions, ModuleItem } from '../types/module';
import { scopeCss } from './cssScoper';
import {
  buildRuntimeScopeShim,
  detectGlobalEventHooks,
  hasTopLevelAwait,
  scanAndScopeDomQueries,
} from './domScoper';

function escapeComment(text = ''): string {
  return String(text).replace(/-->/g, '--&gt;').replace(/\/\*/g, '/ *');
}

function escapeHtml(text = ''): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeScriptClose(code = ''): string {
  return String(code).replace(/<\/script(?=[\s/>])/gi, '<\\/script');
}

function escapeStyleClose(css = ''): string {
  return String(css).replace(/<\/style(?=[\s/>])/gi, '<\\00002fstyle');
}

export function buildMergedSingleHtml(
  allModules: ModuleItem[],
  options: MergeOptions,
  runId = 0,
  previewBridge = false
): string {
  const modules = allModules.filter((m) => m.enabled);
  const title = escapeHtml(options.appTitle.trim() || '병합된 단일 HTML 앱');
  const isShadow = options.isolation === 'shadow';
  const layout = options.layout || 'stack';
  const outputTheme = options.outputTheme || 'light';

  let totalWarns = 0;
  const wrappedCount = modules.filter((m) => m.esmWrapped).length;

  const manifest = modules
    .map((m, idx) => {
      const warns =
        Array.isArray(m.globalEventWarnings) && m.globalEventWarnings.length > 0
          ? m.globalEventWarnings
          : detectGlobalEventHooks(m.js || '');
      totalWarns += warns.length;
      const esmStatus = m.esmWrapped ? 'wrapped' : m.esmDetected ? 'esm-raw' : 'raw';
      return ` * [${idx + 1}] ${escapeComment(m.name)} (${m.id}) | ${escapeComment(m.license || 'UNKNOWN')} | esm: ${esmStatus} | isolation: ${options.isolation} | events: ${warns.length} | ${escapeComment(m.url)}`;
    })
    .join('\n');

  const isTabLayout = layout === 'tabs';

  const tabBarHtml =
    isTabLayout && modules.length > 0
      ? `  <nav class="tab-bar" role="tablist" aria-label="모듈 탭">\n${modules
          .map(
            (m, i) =>
              `    <button type="button" class="tab-btn${i === 0 ? ' active' : ''}" data-tab-target="${escapeHtml(m.id)}" role="tab" aria-selected="${i === 0 ? 'true' : 'false'}">${escapeHtml(m.name)}</button>`
          )
          .join('\n')}\n  </nav>`
      : '';

  const headerHtml =
    options.showModuleHeaders || options.includeThemeToggle
      ? `<header class="app-header">
  <h1 class="app-title">${title}</h1>
  ${
    options.includeThemeToggle
      ? '<button type="button" id="mf-theme-toggle" class="theme-btn" aria-label="테마 전환">다크 모드</button>'
      : ''
  }
</header>`
      : '';

  const sectionsHtml =
    modules.length === 0
      ? `  <div class="empty-state">활성화된 모듈이 없습니다. 좌측에서 모듈을 추가하거나 활성화하세요.</div>`
      : modules
          .map((m, idx) => {
            const modHeader =
              options.showModuleHeaders && !isTabLayout
                ? `<div class="mod-meta"><span class="mod-name">${escapeHtml(m.name)}</span><span class="mod-lic">${escapeHtml(m.license || 'MIT')}</span></div>`
                : '';
            const activeClass = isTabLayout && idx === 0 ? ' is-active' : '';
            const inlineMarkup = !isShadow && m.html.trim() ? m.html : '';
            return `  <!-- Source: ${escapeComment(m.url)} (${escapeComment(m.license || 'UNKNOWN')}) -->
  <section class="mod-card${activeClass}" data-card="${escapeHtml(m.id)}">
    ${modHeader}
    <div id="mount-${escapeHtml(m.id)}" data-mod="${escapeHtml(m.id)}" class="mod-host">${inlineMarkup}</div>
  </section>`;
          })
          .join('\n');

  const scopedStyles = escapeStyleClose(
    isShadow
      ? ''
      : modules
          .map(
            (m) =>
              `/* === ${escapeComment(m.name)} | ${escapeComment(m.license || 'UNKNOWN')} === */\n${scopeCss(m.css || '', m.id, false)}`
          )
          .filter(Boolean)
          .join('\n\n')
  );

  const runtimeShim = buildRuntimeScopeShim(
    options.allowDocumentFallback,
    options.autoRunReadyHooks
  );

  const moduleScriptTags = modules
    .map((m) => {
      const scopedJs = scanAndScopeDomQueries(m.js || '', {
        hostVar: 'host',
        docVar: '__scopedDoc',
        winVar: '__scopedWin',
        allowDocumentFallback: options.allowDocumentFallback,
        autoRunReadyHooks: options.autoRunReadyHooks,
      });

      const shadowCss = isShadow ? escapeStyleClose(scopeCss(m.css || '', m.id, true)) : '';
      const metaJson = JSON.stringify({
        id: m.id,
        name: m.name,
        url: m.url,
        license: m.license || 'UNKNOWN',
        isolation: options.isolation,
      });

      const mountIdExpr = JSON.stringify(`mount-${m.id}`);
      const setupHost = isShadow
        ? `var host = document.getElementById(${mountIdExpr});
  var shadowRoot = null;
  if (host) {
    shadowRoot = host.shadowRoot || host.attachShadow({ mode: "open" });
    var __shadowBaseStyle = document.createElement("style");
    __shadowBaseStyle.textContent = ${JSON.stringify(
      `:host { display: block; color: inherit; font-family: inherit; } *, *::before, *::after { box-sizing: border-box; }\n${shadowCss}`
    )};
    var __shadowContent = document.createElement("div");
    __shadowContent.className = "mf-shadow-body";
    ${m.html.trim() ? `__shadowContent.innerHTML = ${JSON.stringify(m.html)};` : ''}
    shadowRoot.innerHTML = "";
    shadowRoot.appendChild(__shadowBaseStyle);
    shadowRoot.appendChild(__shadowContent);
    host = __shadowContent;
  }`
        : `var host = document.getElementById(${mountIdExpr});
  var shadowRoot = null;`;

      // Pre-validate syntax per module (using AsyncFunction when top-level await is present)
      const needsAsyncWrapper = hasTopLevelAwait(scopedJs);
      let syntaxErrorMsg: string | null = null;
      if (scopedJs.trim()) {
        try {
          const AsyncFn = Object.getPrototypeOf(async function () {}).constructor as new (
            ...args: string[]
          ) => unknown;
          const Ctor = needsAsyncWrapper ? AsyncFn : Function;
          // eslint-disable-next-line no-new-func
          new Ctor(
            'host',
            'meta',
            'shadowRoot',
            '__scopedDoc',
            '__scopedWin',
            scopedJs
          );
        } catch (err) {
          syntaxErrorMsg = err instanceof Error ? err.message : String(err);
        }
      }

      if (syntaxErrorMsg !== null) {
        const postSyntaxErr = previewBridge
          ? `  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({
        type: "MERGE_RUNTIME_ERROR",
        runId: window.__MF_RUN_ID,
        modId: meta.id,
        name: meta.name,
        message: msg
      }, "*");
    }
  } catch (e) {}`
          : '';
        const errBlock = `(function(meta){
  var host = document.getElementById(${mountIdExpr});
  var msg = ${JSON.stringify(`구문 오류(자동 수정 권장): ${syntaxErrorMsg}`)};
  if (host) {
    var pre = document.createElement("pre");
    pre.style.cssText = "color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;padding:10px;border-radius:8px;font-size:12px;white-space:pre-wrap;margin:0;";
    pre.textContent = meta.name + " " + msg;
    host.innerHTML = "";
    host.appendChild(pre);
  }
${postSyntaxErr}
})(${metaJson});`;
        return `<script>\n/* === ${escapeComment(m.name)} (SYNTAX ERROR GUARD) === */\n${escapeScriptClose(errBlock)}\n<\/script>`;
      }

      const postOkCode = previewBridge
        ? `    var __dur = Math.round(((typeof performance !== "undefined" ? performance.now() : Date.now()) - __t0) * 10) / 10;
    var __bytes = host ? (host.innerHTML || "").length : 0;
    var __children = host ? host.children.length : 0;
    var __hasExports = false;
    try {
      if (typeof __exports === "object" && __exports !== null && Object.keys(__exports).length > 0) {
        __hasExports = true;
      }
    } catch (e) {}
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: "MERGE_MODULE_OK",
          runId: window.__MF_RUN_ID,
          modId: meta.id,
          name: meta.name,
          renderedBytes: __bytes,
          childCount: __children,
          durationMs: __dur,
          hasExports: __hasExports
        }, "*");
      }
    } catch (e) {}`
        : '';

      const postErrCode = previewBridge
        ? `    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: "MERGE_RUNTIME_ERROR",
          runId: window.__MF_RUN_ID,
          modId: meta.id,
          name: meta.name,
          message: err && err.message ? err.message : String(err),
          stack: err && err.stack ? String(err.stack).split("\\n").slice(0, 3).join(" | ") : ""
        }, "*");
      }
    } catch (e) {}`
        : '';

      const postOkCodeAsync = previewBridge
        ? `    var __dur = Math.round(((typeof performance !== "undefined" ? performance.now() : Date.now()) - __t0) * 10) / 10;
    var __bytes = host ? (host.innerHTML || "").length : 0;
    var __children = host ? host.children.length : 0;
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          type: "MERGE_MODULE_OK",
          runId: window.__MF_RUN_ID,
          modId: meta.id,
          name: meta.name,
          renderedBytes: __bytes,
          childCount: __children,
          durationMs: __dur,
          hasExports: __mfHasExports
        }, "*");
      }
    } catch (e) {}`
        : '';

      const block = needsAsyncWrapper
        ? `(function(meta){
  var __t0 = (typeof performance !== "undefined" ? performance.now() : Date.now());
  ${setupHost}
  ${runtimeShim}
  var __mfHasExports = false;
  var __mfReportErr = function(err) {
    try { console.error("[MERGE_ERR]", meta.id, err); } catch (e) {}
${postErrCode}
    if (host) {
      var pre = document.createElement("pre");
      pre.style.cssText = "color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;padding:10px;border-radius:8px;font-size:12px;white-space:pre-wrap;margin:0;";
      pre.textContent = meta.name + " 실행 오류: " + (err && err.message ? err.message : String(err));
      host.innerHTML = "";
      host.appendChild(pre);
    }
  };
  (async function(){
    try {
${scopedJs}
    } finally {
      try {
        if (typeof __exports === "object" && __exports !== null && Object.keys(__exports).length > 0) {
          __mfHasExports = true;
        }
      } catch (e) {}
    }
  })().then(function(){
${postOkCodeAsync}
  }).catch(__mfReportErr);
})(${metaJson});`
        : `(function(meta){
  var __t0 = (typeof performance !== "undefined" ? performance.now() : Date.now());
  ${setupHost}
  ${runtimeShim}
  try {
${scopedJs}
${postOkCode}
  } catch (err) {
    try { console.error("[MERGE_ERR]", meta.id, err); } catch (e) {}
${postErrCode}
    if (host) {
      var pre = document.createElement("pre");
      pre.style.cssText = "color:#b91c1c;background:#fef2f2;border:1px solid #fecaca;padding:10px;border-radius:8px;font-size:12px;white-space:pre-wrap;margin:0;";
      pre.textContent = meta.name + " 실행 오류: " + (err && err.message ? err.message : String(err));
      host.innerHTML = "";
      host.appendChild(pre);
    }
  }
})(${metaJson});`;

      return `<script>\n/* === ${escapeComment(m.name)} | ${escapeComment(m.license || 'UNKNOWN')} | ${escapeComment(m.url)} === */\n${escapeScriptClose(block)}\n<\/script>`;
    })
    .join('\n');

  const layoutCss =
    layout === 'grid'
      ? '#app-root { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; align-items: start; }'
      : layout === 'compact'
        ? '#app-root { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; align-items: start; }\n  .mod-card { padding: 12px; }'
        : layout === 'tabs'
          ? '#app-root { display: block; }\n  .mod-card { display: none; }\n  .mod-card.is-active { display: block; }'
          : '#app-root { display: grid; gap: 14px; }';

  const initialDarkClass = outputTheme === 'dark' ? ' class="dark"' : '';

  const themeScript =
    outputTheme === 'auto'
      ? `if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) { document.documentElement.classList.add('dark'); }`
      : '';

  const toggleScript = options.includeThemeToggle
    ? `var __themeBtn = document.getElementById("mf-theme-toggle");
if (__themeBtn) {
  var __syncThemeBtn = function() {
    __themeBtn.textContent = document.documentElement.classList.contains("dark") ? "라이트 모드" : "다크 모드";
  };
  __syncThemeBtn();
  __themeBtn.addEventListener("click", function() {
    document.documentElement.classList.toggle("dark");
    __syncThemeBtn();
  });
}`
    : '';

  const tabScript = isTabLayout
    ? `document.querySelectorAll(".tab-btn").forEach(function(btn){
  btn.addEventListener("click", function(){
    var target = btn.getAttribute("data-tab-target");
    document.querySelectorAll(".tab-btn").forEach(function(b){
      var active = b === btn;
      b.classList.toggle("active", active);
      b.setAttribute("aria-selected", active ? "true" : "false");
    });
    document.querySelectorAll(".mod-card").forEach(function(card){
      card.classList.toggle("is-active", card.getAttribute("data-card") === target);
    });
  });
});`
    : '';

  return `<!DOCTYPE html>
<html lang="ko"${initialDarkClass}>
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${title}</title>
<!--
  AUTO-MERGED SINGLE HTML
  LAYOUT: ${layout}
  ISOLATION: ${options.isolation}
  TOTAL_GLOBAL_EVENT_WARNINGS: ${totalWarns}
  WRAPPED_ESM_MODULES: ${wrappedCount}
${manifest}
-->
<style>
  *, *::before, *::after { box-sizing: border-box; }
  :root {
    color-scheme: light;
    --mf-bg: #f8fafc;
    --mf-surface: #ffffff;
    --mf-border: #e2e8f0;
    --mf-text: #0f172a;
    --mf-muted: #64748b;
    --mf-accent: #4f46e5;
  }
  html.dark {
    color-scheme: dark;
    --mf-bg: #0b1120;
    --mf-surface: #0f172a;
    --mf-border: #1e293b;
    --mf-text: #f1f5f9;
    --mf-muted: #94a3b8;
    --mf-accent: #6366f1;
  }
  body {
    margin: 0;
    padding: 16px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans KR", sans-serif;
    background: var(--mf-bg);
    color: var(--mf-text);
    line-height: 1.5;
  }
  .mf-shell {
    max-width: ${layout === 'grid' || layout === 'compact' ? '1120px' : '920px'};
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .app-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--mf-border);
  }
  .app-title {
    margin: 0;
    font-size: 18px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  .theme-btn {
    padding: 6px 12px;
    border-radius: 8px;
    border: 1px solid var(--mf-border);
    background: var(--mf-surface);
    color: var(--mf-text);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
  }
  .tab-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 4px;
    border-radius: 10px;
    border: 1px solid var(--mf-border);
    background: var(--mf-surface);
  }
  .tab-btn {
    padding: 7px 14px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: var(--mf-muted);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
  }
  .tab-btn.active {
    background: var(--mf-accent);
    color: #ffffff;
  }
  ${layoutCss}
  .mod-card {
    background: var(--mf-surface);
    border: 1px solid var(--mf-border);
    border-radius: 12px;
    padding: 16px;
    overflow: hidden;
  }
  .mod-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 10px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--mf-border);
    font-size: 12px;
    color: var(--mf-muted);
  }
  .mod-name {
    font-weight: 600;
    color: var(--mf-text);
  }
  .empty-state {
    padding: 40px 20px;
    text-align: center;
    color: var(--mf-muted);
    background: var(--mf-surface);
    border: 1px dashed var(--mf-border);
    border-radius: 12px;
    font-size: 14px;
  }
${scopedStyles}
</style>
</head>
<body>
<div class="mf-shell">
${headerHtml}
${tabBarHtml}
<main id="app-root">
${sectionsHtml}
</main>
</div>
<script>
${
  previewBridge
    ? `window.__MF_RUN_ID = ${Number.isFinite(runId) ? runId : 0};
(function(){
  var serializeArg = function(v){
    if (v === null) return "null";
    if (v === undefined) return "undefined";
    if (v instanceof Error) return v.name + ": " + v.message;
    if (typeof v === "string") return v;
    if (typeof v === "number" || typeof v === "boolean") return String(v);
    if (typeof v === "object") {
      try {
        if (v && v.nodeType === 1 && v.tagName) return "<" + v.tagName.toLowerCase() + (v.id ? "#" + v.id : "") + ">";
        var seen = [];
        return JSON.stringify(v, function(key, val){
          if (typeof val === "object" && val !== null) {
            if (seen.indexOf(val) !== -1) return "[Circular]";
            seen.push(val);
          }
          return val;
        });
      } catch (e) {
        return Object.prototype.toString.call(v);
      }
    }
    return String(v);
  };
  var emitConsole = function(level, args){
    try {
      if (args && args[0] === "[MERGE_ERR]") return;
      if (window.parent && window.parent !== window) {
        var msg = Array.prototype.slice.call(args).map(serializeArg).join(" ");
        if (msg.length > 500) msg = msg.slice(0, 500) + "...";
        window.parent.postMessage({
          type: "MERGE_CONSOLE",
          runId: window.__MF_RUN_ID,
          modId: "console",
          name: "콘솔",
          level: level,
          message: msg,
          ts: Date.now()
        }, "*");
      }
    } catch (e) {}
  };
  ["log", "info", "warn", "error"].forEach(function(lvl){
    try {
      var orig = console[lvl];
      console[lvl] = function(){
        emitConsole(lvl, arguments);
        if (typeof orig === "function") return orig.apply(console, arguments);
      };
    } catch (e) {}
  });
})();`
    : ''
}
// Safe in-memory storage fallback for sandboxed/strict browsers (prevents SecurityError)
(function(){
  var makeMemStorage = function(){
    var store = {};
    return {
      getItem: function(k){ return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem: function(k, v){ store[String(k)] = String(v); },
      removeItem: function(k){ delete store[String(k)]; },
      clear: function(){ store = {}; },
      key: function(i){ return Object.keys(store)[i] || null; },
      get length(){ return Object.keys(store).length; }
    };
  };
  ["localStorage", "sessionStorage"].forEach(function(prop){
    try {
      var s = window[prop];
      var t = "__mf_t__";
      s.setItem(t, "1");
      s.removeItem(t);
    } catch (e) {
      try {
        Object.defineProperty(window, prop, { value: makeMemStorage(), configurable: true });
      } catch (e2) {}
    }
  });
})();
${themeScript}
${
  previewBridge
    ? `window.addEventListener("error", function(ev){
  try {
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({
        type: "MERGE_RUNTIME_ERROR",
        runId: window.__MF_RUN_ID,
        modId: "window",
        name: "전역",
        message: (ev && ev.message) || "알 수 없는 런타임 오류"
      }, "*");
    }
  } catch (e) {}
});
window.addEventListener("unhandledrejection", function(ev){
  try {
    if (window.parent && window.parent !== window) {
      var reason = ev && ev.reason;
      window.parent.postMessage({
        type: "MERGE_RUNTIME_ERROR",
        runId: window.__MF_RUN_ID,
        modId: "promise",
        name: "비동기(Promise)",
        message: reason && reason.message ? reason.message : String(reason || "Promise 거부됨")
      }, "*");
    }
  } catch (e) {}
});`
    : ''
}
${toggleScript}
${tabScript}
<\/script>
${moduleScriptTags}
</body>
</html>`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export async function shareOrDownloadHtml(
  htmlContent: string,
  appTitle: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const safeBase = (appTitle || 'merged-app')
    .replace(/[^a-zA-Z0-9가-힣_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'merged-app';
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
  const fileName = `${safeBase}-${stamp}.html`;
  const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });

  try {
    const file = new File([blob], fileName, { type: 'text/html' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({
        files: [file],
        title: appTitle || '병합된 단일 HTML 앱',
        text: '단일 HTML 파일 저장',
      });
      return 'shared';
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return 'cancelled';
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return 'downloaded';
}
