import { GlobalEventWarning, LineDiffSummary } from '../types/module';

export interface EsmAnalysis {
  isEsm: boolean;
  hasImport: boolean;
  hasRelativeImport: boolean;
  hasExportDefault: boolean;
  hasExportNamed: boolean;
  externalImports: string[];
  relativeImports: string[];
}

export interface DomScopeOptions {
  hostVar?: string;
  docVar?: string;
  winVar?: string;
  allowDocumentFallback?: boolean;
  autoRunReadyHooks?: boolean;
}

function canStartRegex(prevNonSpace: string, prevWord: string): boolean {
  if (!prevNonSpace) return true;
  if (/[(=,:[!&|?{};+\-*%^~<>]/.test(prevNonSpace)) return true;
  return /^(return|case|throw|delete|void|typeof|yield|await|new|in|of|else|do)$/.test(
    prevWord
  );
}

/**
 * Strip comments and mask string/regex literals while preserving exact character length/newlines
 * so analysis and rewriting never produce false positives inside strings, regexes, or comments.
 */
export function maskCodeForAnalysis(code = ''): string {
  const src = String(code);
  let out = '';
  let i = 0;
  const len = src.length;
  let prevNonSpace = '';
  let prevWord = '';

  while (i < len) {
    const ch = src[i];
    const next = src[i + 1];

    // Single-line comment
    if (ch === '/' && next === '/') {
      while (i < len && src[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) {
        out += src[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < len) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    // Regex literal
    if (ch === '/' && canStartRegex(prevNonSpace, prevWord)) {
      out += '/';
      i++;
      let inClass = false;
      while (i < len && src[i] !== '\n') {
        if (src[i] === '\\' && i + 1 < len) {
          out += '  ';
          i += 2;
          continue;
        }
        if (src[i] === '[') inClass = true;
        else if (src[i] === ']') inClass = false;
        else if (src[i] === '/' && !inClass) {
          out += '/';
          i++;
          break;
        }
        out += ' ';
        i++;
      }
      prevNonSpace = '/';
      prevWord = '';
      continue;
    }

    // Quoted strings or template literals
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      out += quote;
      i++;
      while (i < len) {
        if (src[i] === '\\' && i + 1 < len) {
          out += src[i + 1] === '\n' ? ' \n' : '  ';
          i += 2;
          continue;
        }
        if (src[i] === quote) {
          out += quote;
          i++;
          break;
        }
        out += src[i] === '\n' ? '\n' : ' ';
        i++;
      }
      prevNonSpace = quote;
      prevWord = '';
      continue;
    }

    out += ch;
    if (!/\s/.test(ch)) {
      prevNonSpace = ch;
      if (/[A-Za-z0-9_$]/.test(ch)) {
        prevWord = (prevWord + ch).slice(-16);
      } else {
        prevWord = '';
      }
    }
    i++;
  }

  return out;
}

export function detectEsmSyntax(code = ''): EsmAnalysis {
  const stripped = String(code)
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');

  const importMatches: string[] = [];
  const importRegex = /(?:^|[;\n])\s*import\s+(?:[\w*{}\s,$]+from\s+)?["'`]([^"'`]+)["'`]/gm;
  let m: RegExpExecArray | null;
  while ((m = importRegex.exec(stripped)) !== null) {
    importMatches.push(m[1]);
  }

  const relativeImports = importMatches.filter(
    (p) => p.startsWith('./') || p.startsWith('../') || p.startsWith('/')
  );
  const externalImports = importMatches.filter(
    (p) => !relativeImports.includes(p)
  );

  const hasImport = importMatches.length > 0;
  const hasExportDefault = /(?:^|[;\n])\s*export\s+default\b/m.test(stripped);
  const hasExportNamed = /(?:^|[;\n])\s*export\s+(?:async\s+)?(?:const|let|var|function|class|\{)/m.test(stripped);

  return {
    isEsm: hasImport || hasExportDefault || hasExportNamed,
    hasImport,
    hasRelativeImport: relativeImports.length > 0,
    hasExportDefault,
    hasExportNamed,
    externalImports,
    relativeImports,
  };
}

/**
 * Safely transforms ES Module syntax so it can execute inside an inline classic <script>.
 * Handles multi-line imports, export default function/class/expression, named exports, and export { ... }.
 */
export function wrapEsmForInlineScript(code = ''): string {
  let out = String(code);

  // Comment out multi-line and single-line import statements
  out = out.replace(
    /(^|\n)([ \t]*import\s+(?:[\s\S]*?\s+from\s+)?["'`][^"'`]+["'`]\s*;?)/gm,
    (_, pre: string, stmt: string) => {
      const commented = stmt
        .split('\n')
        .map((line) => `// [ESM_IMPORT] ${line}`)
        .join('\n');
      return `${pre}${commented}`;
    }
  );

  // Side-effect import './style.css';
  out = out.replace(
    /(^|\n)([ \t]*import\s+["'`][^"'`]+["'`]\s*;?)/gm,
    '$1// [ESM_SIDE_EFFECT_IMPORT] $2'
  );

  // export default function Foo() / export default class Foo
  out = out.replace(
    /(^|\n)[ \t]*export\s+default\s+(async\s+)?(function|class)\s+([A-Za-z0-9_$]+)/gm,
    '$1$2$3 $4; const __defaultExport = $4'
  );

  // export default <expression>
  out = out.replace(
    /(^|\n)[ \t]*export\s+default\s+/gm,
    '$1const __defaultExport = '
  );

  // export { a, b as c } from '...'
  out = out.replace(
    /(^|\n)[ \t]*export\s+\{[^}]*\}\s*from\s*["'`][^"'`]+["'`]\s*;?/gm,
    '$1// [ESM_REEXPORT] (외부 재내보내기 제외됨)'
  );

  // export { a, b }
  out = out.replace(
    /(^|\n)[ \t]*export\s+\{([^}]*)\}\s*;?/gm,
    (_, pre: string, names: string) => {
      const entries = names
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((pair) => {
          const [local, exported] = pair.split(/\s+as\s+/).map((p) => p.trim());
          const key = exported || local;
          return `if (typeof ${local} !== 'undefined') __exports[${JSON.stringify(key)}] = ${local};`;
        })
        .join(' ');
      return `${pre}${entries}`;
    }
  );

  // export const/let/var/function/class
  out = out.replace(
    /(^|\n)[ \t]*export\s+(async\s+)?(function|class)\s+([A-Za-z0-9_$]+)/gm,
    '$1$2$3 $4'
  );
  out = out.replace(
    /(^|\n)[ \t]*export\s+(const|let|var)\s+/gm,
    '$1$2 '
  );

  return [
    'const __exports = {};',
    out,
    "if (typeof __defaultExport !== 'undefined') __exports.default = __defaultExport;",
    "if (host && host.dataset) host.dataset.esmWrapped = 'true';",
  ].join('\n');
}

export function detectGlobalEventHooks(code = ''): GlobalEventWarning[] {
  const masked = maskCodeForAnalysis(code);
  const rawLines = String(code || '').split('\n');
  const maskedLines = masked.split('\n');
  const warnings: GlobalEventWarning[] = [];

  const patterns = [
    { label: 'document.addEventListener', re: /\bdocument\.addEventListener\s*\(/ },
    { label: 'window.addEventListener', re: /\bwindow\.addEventListener\s*\(/ },
    { label: 'window.onload', re: /\bwindow\.onload\s*=/ },
    { label: 'document.onload', re: /\bdocument\.onload\s*=/ },
    { label: 'document.body.innerHTML', re: /\bdocument\.body\.innerHTML\s*=/ },
    { label: 'document.write', re: /\bdocument\.write\s*\(/ },
  ];

  maskedLines.forEach((mLine, idx) => {
    for (const p of patterns) {
      if (p.re.test(mLine)) {
        warnings.push({
          line: idx + 1,
          hook: p.label,
          snippet: (rawLines[idx] || '').trim().slice(0, 90),
        });
      }
    }
  });

  return warnings;
}

export function detectExternalDependencies(code = ''): string[] {
  const deps = new Set<string>();
  const src = String(code || '');

  // fetch / import / script src / url(...)
  const urlRegex = /https?:\/\/[^\s"'`<>)]+/g;
  let match: RegExpExecArray | null;
  while ((match = urlRegex.exec(src)) !== null) {
    const u = match[0].replace(/[.,;]+$/, '');
    if (
      !/raw\.githubusercontent\.com|github\.com\/example|builtin:\/\//i.test(u) &&
      (u.endsWith('.js') ||
        u.endsWith('.mjs') ||
        u.endsWith('.css') ||
        /cdn\.|unpkg\.|jsdelivr|cdnjs|googleapis|esm\.sh/i.test(u))
    ) {
      deps.add(u);
    }
  }

  return Array.from(deps).slice(0, 10);
}

/**
 * Replaces DOM lookup and lifecycle calls outside strings/comments so each module runs
 * safely inside its own scoped container (`__scopedDoc` / `__scopedWin` / `host`).
 */
export function scanAndScopeDomQueries(
  code = '',
  options: DomScopeOptions = {}
): string {
  const docVar = options.docVar || '__scopedDoc';
  const winVar = options.winVar || '__scopedWin';
  const src = String(code || '');

  // Rewrite tokens outside strings and comments using a single-pass scanner
  let out = '';
  let i = 0;
  const len = src.length;

  while (i < len) {
    const ch = src[i];
    const next = src[i + 1];

    // Line comment
    if (ch === '/' && next === '/') {
      const start = i;
      while (i < len && src[i] !== '\n') i++;
      out += src.slice(start, i);
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i = Math.min(len, i + 2);
      out += src.slice(start, i);
      continue;
    }

    // String / template literal
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      const start = i;
      i++;
      while (i < len) {
        if (src[i] === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (src[i] === quote) {
          i++;
          break;
        }
        i++;
      }
      out += src.slice(start, i);
      continue;
    }

    // Check document.<member> only at word boundary (not preceded by '.' or identifier char)
    const prevChar = i > 0 ? src[i - 1] : '';
    const isWordBoundary = !/[A-Za-z0-9_$.]/.test(prevChar);

    if (isWordBoundary && src.startsWith('document.', i)) {
      const after = src.slice(i + 9);
      const docMethodMatch = after.match(
        /^(getElementById|querySelector|querySelectorAll|getElementsByClassName|getElementsByTagName|addEventListener|removeEventListener|body\.innerHTML|body)\b/
      );
      if (docMethodMatch) {
        const member = docMethodMatch[1];
        if (member === 'body.innerHTML') {
          out += 'host.innerHTML';
          i += 9 + member.length;
          continue;
        }
        if (member === 'body') {
          out += 'host';
          i += 9 + member.length;
          continue;
        }
        out += `${docVar}.${member}`;
        i += 9 + member.length;
        continue;
      }
    }

    if (isWordBoundary && src.startsWith('window.', i)) {
      const after = src.slice(i + 7);
      const winMethodMatch = after.match(
        /^(addEventListener|removeEventListener|onload)\b/
      );
      if (winMethodMatch) {
        const member = winMethodMatch[1];
        out += `${winVar}.${member}`;
        i += 7 + member.length;
        continue;
      }
    }

    out += ch;
    i++;
  }

  return out;
}

/**
 * Generates the runtime scoping shim injected inside each module's IIFE.
 */
export function buildRuntimeScopeShim(
  allowDocumentFallback: boolean,
  autoRunReadyHooks: boolean
): string {
  return `const __root = (typeof shadowRoot !== 'undefined' && shadowRoot) ? shadowRoot : host;
  const __allowFallback = ${allowDocumentFallback ? 'true' : 'false'};
  const __autoReady = ${autoRunReadyHooks ? 'true' : 'false'};
  const __origDoc = document;
  const __origWin = window;
  const __scopedDoc = {
    getElementById(id) {
      if (__root) {
        const esc = (typeof CSS !== 'undefined' && CSS.escape) ? CSS.escape(String(id)) : String(id).replace(/[^a-zA-Z0-9_-]/g, '\\\\$&');
        const found = __root.querySelector('#' + esc);
        if (found) return found;
      }
      return __allowFallback ? __origDoc.getElementById(id) : null;
    },
    querySelector(sel) {
      if (__root) {
        const found = __root.querySelector(sel);
        if (found) return found;
      }
      return __allowFallback ? __origDoc.querySelector(sel) : null;
    },
    querySelectorAll(sel) {
      if (__root) {
        const found = __root.querySelectorAll(sel);
        if (found && found.length > 0) return found;
      }
      return __allowFallback ? __origDoc.querySelectorAll(sel) : __origDoc.createDocumentFragment().querySelectorAll('*');
    },
    getElementsByClassName(cls) {
      if (__root && __root.getElementsByClassName) {
        const found = __root.getElementsByClassName(cls);
        if (found && found.length > 0) return found;
      }
      if (__root) {
        const selector = String(cls).trim().split(/\\s+/).map(function(c){ return '.' + c; }).join('');
        const found = __root.querySelectorAll(selector);
        if (found && found.length > 0) return found;
      }
      return __allowFallback ? __origDoc.getElementsByClassName(cls) : [];
    },
    getElementsByTagName(tag) {
      if (__root) {
        const found = __root.querySelectorAll(tag);
        if (found && found.length > 0) return found;
      }
      return __allowFallback ? __origDoc.getElementsByTagName(tag) : [];
    },
    addEventListener(type, listener, opts) {
      if (type === 'DOMContentLoaded' && __autoReady && typeof listener === 'function') {
        try { listener.call(__scopedDoc, new Event('DOMContentLoaded')); } catch (e) { throw e; }
        return;
      }
      return __origDoc.addEventListener(type, listener, opts);
    },
    removeEventListener(type, listener, opts) {
      return __origDoc.removeEventListener(type, listener, opts);
    }
  };
  const __scopedWin = {
    addEventListener(type, listener, opts) {
      if ((type === 'load' || type === 'DOMContentLoaded') && __autoReady && typeof listener === 'function') {
        try { listener.call(__origWin, new Event(type)); } catch (e) { throw e; }
        return;
      }
      return __origWin.addEventListener(type, listener, opts);
    },
    removeEventListener(type, listener, opts) {
      return __origWin.removeEventListener(type, listener, opts);
    },
    set onload(fn) {
      if (__autoReady && typeof fn === 'function') {
        try { fn.call(__origWin, new Event('load')); } catch (e) { throw e; }
      }
    },
    get onload() {
      return null;
    }
  };`;
}

/**
 * Safely replaces document.body.innerHTML and document.write() outside strings,
 * regex literals, and comments so user text is never corrupted.
 */
export function autoFixModuleJs(code = ''): { code: string; changes: string[] } {
  let out = String(code || '');
  const changes: string[] = [];

  // Replace document.body.innerHTML = outside strings/comments
  const maskedForBody = maskCodeForAnalysis(out);
  const bodyRegex = /\bdocument\.body\.innerHTML\s*=/g;
  const bodyMatches: Array<{ start: number; end: number }> = [];
  let bm: RegExpExecArray | null;
  while ((bm = bodyRegex.exec(maskedForBody)) !== null) {
    bodyMatches.push({ start: bm.index, end: bm.index + bm[0].length });
  }
  if (bodyMatches.length > 0) {
    for (let k = bodyMatches.length - 1; k >= 0; k--) {
      const { start, end } = bodyMatches[k];
      out = `${out.slice(0, start)}host.innerHTML =${out.slice(end)}`;
    }
    changes.push('전체 화면 덮어쓰기(document.body)를 이 모듈 영역으로 안전하게 바꿨습니다.');
  }

  // Replace document.write(...) with balanced parenthesis scanning
  const maskedForWrite = maskCodeForAnalysis(out);
  const writeRegex = /\bdocument\.write\s*\(/g;
  const writeMatches: Array<{ start: number; openParen: number; closeParen: number }> = [];
  let wm: RegExpExecArray | null;
  while ((wm = writeRegex.exec(maskedForWrite)) !== null) {
    const openParen = wm.index + wm[0].length - 1;
    let depth = 1;
    let p = openParen + 1;
    while (p < maskedForWrite.length && depth > 0) {
      if (maskedForWrite[p] === '(') depth++;
      else if (maskedForWrite[p] === ')') depth--;
      p++;
    }
    if (depth === 0) {
      writeMatches.push({ start: wm.index, openParen, closeParen: p - 1 });
    }
  }
  if (writeMatches.length > 0) {
    for (let k = writeMatches.length - 1; k >= 0; k--) {
      const { start, openParen, closeParen } = writeMatches[k];
      const innerArg = out.slice(openParen + 1, closeParen);
      out = `${out.slice(0, start)}(host && host.insertAdjacentHTML("beforeend", String(${innerArg})))${out.slice(closeParen + 1)}`;
    }
    changes.push('오류를 일으키는 document.write()를 안전한 삽입 방식으로 변환했습니다.');
  }

  return { code: out, changes };
}

export function summarizeLineDiff(originalCode = '', currentCode = ''): LineDiffSummary {
  const origLines = String(originalCode || '').split('\n');
  const currLines = String(currentCode || '').split('\n');

  const countMap = (lines: string[]) => {
    const map = new Map<string, number>();
    for (const raw of lines) {
      const k = raw.trimEnd();
      map.set(k, (map.get(k) || 0) + 1);
    }
    return map;
  };

  const oMap = countMap(origLines);
  const cMap = countMap(currLines);
  let removedLines = 0;
  let addedLines = 0;

  for (const [k, v] of oMap.entries()) {
    const c = cMap.get(k) || 0;
    if (v > c) removedLines += v - c;
  }
  for (const [k, v] of cMap.entries()) {
    const o = oMap.get(k) || 0;
    if (v > o) addedLines += v - o;
  }

  return {
    origCount: origLines.length,
    currCount: currLines.length,
    deltaLines: currLines.length - origLines.length,
    addedLines,
    removedLines,
    changedLines: addedLines + removedLines,
  };
}
