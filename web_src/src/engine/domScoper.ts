import { GlobalEventWarning, LineDiffSummary } from '../types/module';
import {
  detectJsxSyntax,
  stripBom,
  stripTypeScriptAdvanced,
  transpileBasicJsx,
} from './jsTranspiler';

export interface EsmAnalysis {
  isEsm: boolean;
  hasImport: boolean;
  hasRelativeImport: boolean;
  hasExportDefault: boolean;
  hasExportNamed: boolean;
  hasExportStar: boolean;
  hasImportMeta: boolean;
  hasTopLevelAwait: boolean;
  hasCommonJs: boolean;
  hasProcessEnv: boolean;
  hasTypeScriptSyntax: boolean;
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

const JS_KEYWORDS = new Set([
  'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
  'default', 'delete', 'do', 'else', 'enum', 'export', 'extends', 'false',
  'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'let',
  'new', 'null', 'return', 'super', 'switch', 'this', 'throw', 'true', 'try',
  'typeof', 'undefined', 'var', 'void', 'while', 'with', 'yield', 'async',
  'from', 'as', 'of', 'type',
]);

const RESERVED_GLOBALS = new Set([
  'window', 'document', 'host', 'meta', 'shadowRoot', 'console', 'Math', 'JSON',
  'Date', 'Array', 'Object', 'String', 'Number', 'Boolean', 'Symbol', 'RegExp',
  'Error', 'TypeError', 'ReferenceError', 'SyntaxError', 'Promise', 'Map', 'Set',
  'WeakMap', 'WeakSet', 'URL', 'URLSearchParams', 'Blob', 'File', 'FormData',
  'Headers', 'Request', 'Response', 'Event', 'CustomEvent', 'HTMLElement',
  'Element', 'Node', 'EventTarget', 'MutationObserver', 'ResizeObserver',
  'IntersectionObserver', 'localStorage', 'sessionStorage', 'location',
  'history', 'navigator', 'screen', 'performance', 'crypto', 'fetch',
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'requestAnimationFrame', 'cancelAnimationFrame', 'atob', 'btoa',
  '__scopedDoc', '__scopedWin', '__exports', '__defaultExport', '__root',
  '__origDoc', '__origWin', '__mfImportStub', '__mfMissingStub', '__mfH',
]);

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

/**
 * Accurately checks if `await` is used at module top level (outside any function body).
 */
export function hasTopLevelAwait(code = ''): boolean {
  const masked = maskCodeForAnalysis(code);
  if (!/\bawait\b/.test(masked)) return false;

  // Tokenize lightly to track function brace depth vs control block brace depth
  const tokens: Array<{ val: string; pos: number }> = [];
  const tokenRe = /[A-Za-z_$][A-Za-z0-9_$]*|=>|[{}()[\];,.]/g;
  let tm: RegExpExecArray | null;
  while ((tm = tokenRe.exec(masked)) !== null) {
    tokens.push({ val: tm[0], pos: tm.index });
  }

  const braceStack: Array<'fn' | 'block'> = [];
  let fnDepth = 0;
  let pendingFn = false;
  let parenDepth = 0;
  let pendingArrowExprDepth: number | null = null;

  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i].val;
    const prev = i > 0 ? tokens[i - 1].val : '';
    const next = i + 1 < tokens.length ? tokens[i + 1].val : '';

    if (pendingArrowExprDepth !== null) {
      if (tk === '{') {
        braceStack.push('fn');
        fnDepth++;
        pendingArrowExprDepth = null;
        continue;
      }
      if (tk === ';' || tk === ',' || parenDepth < pendingArrowExprDepth) {
        pendingArrowExprDepth = null;
      } else if (tk === 'await') {
        // Inside an arrow expression (e.g. async x => await x)
        continue;
      }
    }

    if (tk === 'function') {
      pendingFn = true;
      continue;
    }

    if (tk === '=>') {
      if (next === '{') {
        pendingFn = true;
      } else {
        pendingArrowExprDepth = parenDepth;
      }
      continue;
    }

    if (tk === '(') {
      parenDepth++;
      continue;
    }
    if (tk === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      if (pendingArrowExprDepth !== null && parenDepth < pendingArrowExprDepth) {
        pendingArrowExprDepth = null;
      }
      continue;
    }

    if (tk === '{') {
      if (pendingFn) {
        braceStack.push('fn');
        fnDepth++;
        pendingFn = false;
      } else {
        braceStack.push('block');
      }
      continue;
    }

    if (tk === '}') {
      const popped = braceStack.pop();
      if (popped === 'fn') fnDepth = Math.max(0, fnDepth - 1);
      continue;
    }

    if (tk === 'await' && fnDepth === 0 && pendingArrowExprDepth === null) {
      // Ignore property access like obj.await or object key { await: 1 }
      if (prev !== '.' && next !== ':') {
        return true;
      }
    }
  }

  return false;
}

export function detectTypeScriptSyntax(code = ''): boolean {
  const masked = maskCodeForAnalysis(stripBom(code));
  return (
    /(?:^|[;\n])\s*import\s+type\s+/m.test(masked) ||
    /(?:^|[;\n])\s*export\s+(?:type|interface)\s+[A-Za-z_$]/m.test(masked) ||
    /(?:^|[;\n])\s*(?:export\s+)?(?:const\s+)?enum\s+[A-Za-z_$][A-Za-z0-9_$]*\s*\{/m.test(masked) ||
    /(?:^|[;\n])\s*(?:export\s+(?:default\s+)?)?abstract\s+class\s+/m.test(masked) ||
    /(?:^|[;\n])\s*interface\s+[A-Za-z_$][A-Za-z0-9_$]*\s*(?:<[^>]*>)?\s*(?:extends\s+[^{]+)?\{/m.test(masked) ||
    /(?:^|[;\n])\s*(?:export\s+)?type\s+[A-Za-z_$][A-Za-z0-9_$]*(?:\s*<[^>]*>)?\s*=/m.test(masked) ||
    /(?:^|[;\n])\s*(?:export\s+)?declare\s+(?:const|let|var|function|class|module|namespace|global)\b/m.test(masked) ||
    /\bas\s+const\b/.test(masked) ||
    /\bsatisfies\s+[A-Za-z_$]/.test(masked) ||
    /\bclass\s+[A-Za-z_$][A-Za-z0-9_$]*(?:\s+extends\s+[^{]+?)?\s+implements\s+[^{]+\{/.test(masked) ||
    /([A-Za-z0-9_$)\]])!(?=[.[(,;\n)\]}])/.test(masked.replace(/!==?/g, '  ')) ||
    /\bfunction\*?\s*[A-Za-z_$][A-Za-z0-9_$]*\s*<[^>]+>\s*\(/.test(masked) ||
    /\bfunction\*?\s*(?:[A-Za-z_$][A-Za-z0-9_$]*)?\s*\([^)]*[A-Za-z_$]\??\s*:\s*[A-Za-z_$]/.test(masked) ||
    /[A-Za-z0-9_$)\]}'"`]\s+as\s+(?:[A-Z_$]|string\b|number\b|boolean\b|any\b|unknown\b|never\b|void\b|Record\b|Partial\b|Array\b)/.test(masked)
  );
}

export function detectEsmSyntax(code = ''): EsmAnalysis {
  const src = stripBom(code);
  const masked = maskCodeForAnalysis(src);

  const importMatches: string[] = [];
  // Match import keyword at statement start (line start or after semicolon) in masked code
  const importStartRe = /(?:^|[;\n])[ \t]*import\b/gm;
  let im: RegExpExecArray | null;
  while ((im = importStartRe.exec(masked)) !== null) {
    const startIdx = im.index + im[0].length - 6;
    const slice = src.slice(startIdx);
    const maskedSlice = masked.slice(startIdx);
    // Ignore import(...) dynamic call and import.meta
    if (/^import\s*(?:\(|\.meta\b)/.test(maskedSlice)) continue;
    const endInfo = findImportStatementEnd(slice, maskedSlice);
    if (!endInfo) continue;
    const specMatch = endInfo.raw.match(/["'`]([^"'`]+)["'`]\s*;?\s*$/);
    if (specMatch) {
      importMatches.push(specMatch[1]);
    }
  }

  const relativeImports = importMatches.filter(
    (p) => p.startsWith('./') || p.startsWith('../') || p.startsWith('/') || p.startsWith('@/')
  );
  const externalImports = importMatches.filter(
    (p) => !relativeImports.includes(p)
  );

  const hasImport = importMatches.length > 0;
  const hasExportDefault = /(?:^|[;\n])[ \t]*export\s+default\b/m.test(masked);
  const hasExportNamed = /(?:^|[;\n])[ \t]*export\s+(?:async\s+)?(?:const|let|var|function|class|type|interface|\{)/m.test(masked);
  const hasExportStar = /(?:^|[;\n])[ \t]*export\s+\*\s+(?:as\s+[A-Za-z_$][A-Za-z0-9_$]*\s+)?from\b/m.test(masked);
  const hasImportMeta = /\bimport\.meta\b/.test(masked);
  const topAwait = hasTopLevelAwait(src);
  const hasCommonJs =
    /\bmodule\.exports\b/.test(masked) ||
    /\bexports\.[A-Za-z_$]/.test(masked) ||
    /\brequire\s*\(/.test(masked);
  const hasProcessEnv = /\bprocess\.env\b/.test(masked);
  const hasTypeScriptSyntax = detectTypeScriptSyntax(src);

  return {
    isEsm: hasImport || hasExportDefault || hasExportNamed || hasExportStar || hasImportMeta,
    hasImport,
    hasRelativeImport: relativeImports.length > 0,
    hasExportDefault,
    hasExportNamed,
    hasExportStar,
    hasImportMeta,
    hasTopLevelAwait: topAwait,
    hasCommonJs,
    hasProcessEnv,
    hasTypeScriptSyntax,
    externalImports,
    relativeImports,
  };
}

/**
 * Finds the exact end of a single JS `import` statement starting at index 0 of `raw`
 * so side-effect imports NEVER greedily swallow subsequent code up to the next `from`.
 */
function findImportStatementEnd(
  raw: string,
  masked: string
): { raw: string; length: number; specifier: string; isTypeOnly: boolean; bindings: string[] } | null {
  // Pattern 1: side-effect import './foo.css';
  const sideEffect = masked.match(/^import\s*["'`]([^"'`]*)["'`]\s*;?/);
  if (sideEffect) {
    const rawStmt = raw.slice(0, sideEffect[0].length);
    const specM = rawStmt.match(/["'`]([^"'`]+)["'`]/);
    return {
      raw: rawStmt,
      length: sideEffect[0].length,
      specifier: specM ? specM[1] : '',
      isTypeOnly: false,
      bindings: [],
    };
  }

  // Pattern 2: import [type] <clause> from 'spec';
  // Walk masked until `from` outside braces/strings, then consume the quoted specifier
  let depth = 0;
  let i = 6; // after 'import'
  const len = masked.length;
  let fromPos = -1;

  while (i < len) {
    const ch = masked[i];
    if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
    else if (ch === ';' && depth === 0) {
      // Statement ended before any `from` — not a valid import-from
      return null;
    } else if (
      depth === 0 &&
      ch === 'f' &&
      masked.startsWith('from', i) &&
      (i === 0 || !/[A-Za-z0-9_$]/.test(masked[i - 1])) &&
      (i + 4 >= len || !/[A-Za-z0-9_$]/.test(masked[i + 4]))
    ) {
      fromPos = i;
      break;
    }
    // Guard against runaway scanning if file has an incomplete import
    if (i > 4000) return null;
    i++;
  }

  if (fromPos === -1) return null;

  const afterFrom = masked.slice(fromPos + 4);
  const specInMasked = afterFrom.match(
    /^\s*["'`]([^"'`]*)["'`](?:\s+(?:with|assert)\s*\{[^}]*\})?\s*;?/
  );
  if (!specInMasked) return null;

  const totalLen = fromPos + 4 + specInMasked[0].length;
  const rawStmt = raw.slice(0, totalLen);
  const specM = raw.slice(fromPos + 4, totalLen).match(/["'`]([^"'`]+)["'`]/);
  const specifier = specM ? specM[1] : '';

  const clauseRaw = raw.slice(6, fromPos).trim();
  const isTypeOnly = /^type\s+/.test(clauseRaw);
  const bindings: string[] = [];

  if (!isTypeOnly) {
    // Strip brace contents to inspect default / namespace parts
    const outsideBraces = clauseRaw.replace(/\{[\s\S]*?\}/g, ' ').replace(/,/g, ' ').trim();
    const nsMatch = outsideBraces.match(/\*\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (nsMatch) {
      bindings.push(nsMatch[1]);
    } else {
      const defMatch = outsideBraces.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\b/);
      if (defMatch && !JS_KEYWORDS.has(defMatch[1])) {
        bindings.push(defMatch[1]);
      }
    }

    const braceMatch = clauseRaw.match(/\{([\s\S]*?)\}/);
    if (braceMatch) {
      braceMatch[1]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((item) => {
          if (/^type\s+/.test(item)) return;
          const parts = item.split(/\s+as\s+/).map((p) => p.trim());
          const localName = parts[1] || parts[0];
          if (localName && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(localName) && !JS_KEYWORDS.has(localName)) {
            bindings.push(localName);
          }
        });
    }
  }

  return { raw: rawStmt, length: totalLen, specifier, isTypeOnly, bindings };
}

function findMatchingBrace(masked: string, openIdx: number): number {
  let depth = 1;
  let i = openIdx + 1;
  while (i < masked.length && depth > 0) {
    if (masked[i] === '{') depth++;
    else if (masked[i] === '}') depth--;
    i++;
  }
  return depth === 0 ? i - 1 : -1;
}

/**
 * Strips TypeScript-only declarations using the advanced brace/depth-aware transpiler.
 */
export function stripBasicTypeScript(code = ''): { code: string; changed: boolean } {
  return stripTypeScriptAdvanced(code);
}

function collectLocalDeclarations(code: string): Set<string> {
  const masked = maskCodeForAnalysis(code);
  const decls = new Set<string>();
  const re = /\b(?:const|let|var|function|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(masked)) !== null) {
    decls.add(m[1]);
  }
  // Also collect destructured identifiers: `const { a, b: c } = ...` / `const [x, y] = ...`
  const objDestrRe = /\b(?:const|let|var)\s*\{([^}]+)\}/g;
  while ((m = objDestrRe.exec(masked)) !== null) {
    m[1].split(',').forEach((part) => {
      const cleaned = part.replace(/=.*$/, '').trim();
      const aliasParts = cleaned.split(':').map((s) => s.trim());
      const localName = aliasParts[aliasParts.length - 1].replace(/^\.\.\./, '').trim();
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(localName) && !JS_KEYWORDS.has(localName)) {
        decls.add(localName);
      }
    });
  }
  const arrDestrRe = /\b(?:const|let|var)\s*\[([^\]]+)\]/g;
  while ((m = arrDestrRe.exec(masked)) !== null) {
    m[1].split(',').forEach((part) => {
      const localName = part.replace(/=.*$/, '').replace(/^\.\.\./, '').trim();
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(localName) && !JS_KEYWORDS.has(localName)) {
        decls.add(localName);
      }
    });
  }
  return decls;
}

const STUB_HELPER_CODE = `const __mfStubCache = {};
const __mfImportStub = function(spec, name) {
  const key = String(spec) + "::" + String(name);
  if (__mfStubCache[key]) return __mfStubCache[key];
  try { console.warn("[미연결 import] " + spec + " → " + name + " (단일 HTML 환경 스텁 대체)"); } catch (e) {}
  const makeProxy = function(path) {
    const fn = function() { return makeProxy(path + "()"); };
    return new Proxy(fn, {
      get: function(_, prop) {
        if (prop === Symbol.toPrimitive) return function() { return ""; };
        if (prop === "toString" || prop === "valueOf") return function() { return ""; };
        if (prop === "then") return undefined;
        if (prop === "length") return 0;
        if (prop === "__esModule") return true;
        if (prop === Symbol.iterator) return function() { return [][Symbol.iterator](); };
        if (prop === "default") return makeProxy(path);
        return makeProxy(path + "." + String(prop));
      },
      construct: function() { return makeProxy("new " + path); },
      has: function() { return false; },
      ownKeys: function(target) { return Reflect.ownKeys(target); },
      getOwnPropertyDescriptor: function(target, prop) {
        const desc = Reflect.getOwnPropertyDescriptor(target, prop);
        if (desc && !desc.configurable) return desc;
        return { configurable: true, enumerable: false, value: undefined };
      }
    });
  };
  const stub = makeProxy(name || spec || "import");
  __mfStubCache[key] = stub;
  return stub;
};`;

const CJS_SHIM_CODE = `var module = (typeof module !== 'undefined' && module) ? module : { exports: {} };
var exports = (typeof exports !== 'undefined' && exports) ? exports : module.exports;
var require = (typeof require === 'function') ? require : function(id) { return __mfImportStub(id, 'require'); };`;

const PROCESS_SHIM_CODE = `var process = (typeof process !== 'undefined' && process && process.env) ? process : { env: { NODE_ENV: 'production' } };`;

/**
 * Safely transforms ES Module, CommonJS, import.meta, and basic TypeScript syntax
 * so real-world GitHub JS files execute inside an inline classic <script> without SyntaxError.
 */
export function wrapEsmForInlineScript(code = ''): string {
  const rawInput = stripBom(code);
  // Avoid double-wrapping already wrapped modules
  if (rawInput.includes('/* __MF_ESM_WRAPPED__ */')) {
    return rawInput;
  }

  let out = rawInput;
  const masked0 = maskCodeForAnalysis(out);

  // 1. Strip import statements precisely (zero greedy swallowing!) and collect missing bindings
  const missingImports: Array<{ name: string; specifier: string }> = [];
  const seenBindings = new Set<string>();
  const importReplacements: Array<{ start: number; end: number; replacement: string }> = [];

  const importStartRe = /(?:^|[;\n])[ \t]*import\b/gm;
  let im: RegExpExecArray | null;
  while ((im = importStartRe.exec(masked0)) !== null) {
    const keywordStart = im.index + im[0].length - 6;
    const rawSlice = out.slice(keywordStart);
    const maskedSlice = masked0.slice(keywordStart);
    if (/^import\s*(?:\(|\.meta\b)/.test(maskedSlice)) continue;
    const parsed = findImportStatementEnd(rawSlice, maskedSlice);
    if (!parsed) continue;

    if (!parsed.isTypeOnly) {
      for (const b of parsed.bindings) {
        if (!seenBindings.has(b) && !RESERVED_GLOBALS.has(b) && !JS_KEYWORDS.has(b)) {
          seenBindings.add(b);
          missingImports.push({ name: b, specifier: parsed.specifier });
        }
      }
    }

    const commented = parsed.raw
      .split('\n')
      .map((line) => `// [ESM_IMPORT] ${line}`)
      .join('\n');
    importReplacements.push({
      start: keywordStart,
      end: keywordStart + parsed.length,
      replacement: commented,
    });
  }

  for (let k = importReplacements.length - 1; k >= 0; k--) {
    const r = importReplacements[k];
    out = out.slice(0, r.start) + r.replacement + out.slice(r.end);
  }

  // 2. Strip TypeScript-only constructs (types, interfaces, enums, abstract, assertions, annotations)
  if (detectTypeScriptSyntax(out)) {
    out = stripTypeScriptAdvanced(out).code;
  }

  // 3. Rewrite dynamic import(...) and import.meta outside strings/comments
  out = rewriteImportMetaAndDynamic(out);

  // 3.5. Transpile basic JSX if present (safe fallback for React/Next.js .js/.jsx files)
  if (detectJsxSyntax(out)) {
    const jsxRes = transpileBasicJsx(out);
    if (jsxRes.changed) {
      out = jsxRes.code;
    }
  }

  // 4. Rewrite export statements accurately (fixes the old `function Foo; const __defaultExport = Foo()` bug!)
  const exportTrailers: string[] = [];
  let defaultExportDeclared = false;

  // 4a. export * from '...' / export * as ns from '...'
  out = out.replace(
    /(^|[;\n])([ \t]*export\s+\*(?:\s+as\s+[A-Za-z_$][A-Za-z0-9_$]*)?\s+from\s*["'`][^"'`]+["'`]\s*;?)/gm,
    '$1// [ESM_REEXPORT] (외부 전체 재내보내기 제외됨)'
  );

  // 4b. export { a, b as c } from '...' (single or multi-line)
  out = out.replace(
    /(^|[;\n])([ \t]*export\s+\{[\s\S]*?\}\s*from\s*["'`][^"'`]+["'`]\s*;?)/gm,
    '$1// [ESM_REEXPORT] (외부 재내보내기 제외됨)'
  );

  // 4c. export { a, b as c } (no `from`)
  out = out.replace(
    /(^|[;\n])[ \t]*export\s+\{([^}]*)\}\s*;?/gm,
    (_, pre: string, names: string) => {
      const stmts = names
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && !/^type\s+/.test(s))
        .map((pair) => {
          const [local, exported] = pair.split(/\s+as\s+/).map((p) => p.trim());
          if (!local || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(local)) return '';
          const key = exported || local;
          return `if (typeof ${local} !== 'undefined') __exports[${JSON.stringify(key)}] = ${local};`;
        })
        .filter(Boolean);
      if (stmts.length > 0) {
        exportTrailers.push(...stmts);
      }
      return `${pre}// [ESM_EXPORT_LIST]`;
    }
  );

  // 4d. export default async function Name(...) / export default function Name(...) / export default class Name
  out = out.replace(
    /(^|[;\n])[ \t]*export\s+default\s+(async\s+)?(function\*?|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm,
    (_, pre: string, asyncKw = '', kind: string, name: string) => {
      exportTrailers.push(
        `if (typeof ${name} !== 'undefined') __exports.default = ${name};`
      );
      return `${pre}${asyncKw}${kind} ${name}`;
    }
  );

  // 4e. Remaining export default <expr> (anonymous function/class, object, array, identifier)
  out = out.replace(
    /(^|[;\n])[ \t]*export\s+default\s+/gm,
    (_, pre: string) => {
      if (!defaultExportDeclared) {
        defaultExportDeclared = true;
        return `${pre}const __defaultExport = `;
      }
      return `${pre}__exports.default = `;
    }
  );

  // 4f. export async function Name / export function Name / export class Name
  out = out.replace(
    /(^|[;\n])[ \t]*export\s+(async\s+)?(function\*?|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm,
    (_, pre: string, asyncKw = '', kind: string, name: string) => {
      exportTrailers.push(
        `if (typeof ${name} !== 'undefined') __exports[${JSON.stringify(name)}] = ${name};`
      );
      return `${pre}${asyncKw}${kind} ${name}`;
    }
  );

  // 4g. export const/let/var Name
  out = out.replace(
    /(^|[;\n])[ \t]*export\s+(const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm,
    (_, pre: string, decl: string, name: string) => {
      exportTrailers.push(
        `if (typeof ${name} !== 'undefined') __exports[${JSON.stringify(name)}] = ${name};`
      );
      return `${pre}${decl} ${name}`;
    }
  );

  // 4h. export const { a, b } = ... or export const [a, b] = ...
  out = out.replace(
    /(^|[;\n])[ \t]*export\s+(const|let|var)\s+/gm,
    '$1$2 '
  );

  // Remove stub declarations for any identifier that is actually declared locally in the file
  const localDecls = collectLocalDeclarations(out);
  const effectiveStubs = missingImports.filter((m) => !localDecls.has(m.name));

  const maskedAfter = maskCodeForAnalysis(out);
  const needsCjsShim =
    /\bmodule\.exports\b/.test(maskedAfter) ||
    /\bexports\.[A-Za-z_$]/.test(maskedAfter) ||
    /\brequire\s*\(/.test(maskedAfter);
  const needsProcessShim = /\bprocess\./.test(maskedAfter);
  const needsStubHelper = effectiveStubs.length > 0 || needsCjsShim || /\b__mfImportStub\b/.test(out);

  const preamble: string[] = ['/* __MF_ESM_WRAPPED__ */', 'const __exports = {};'];
  if (needsStubHelper) preamble.push(STUB_HELPER_CODE);
  if (needsCjsShim) preamble.push(CJS_SHIM_CODE);
  if (needsProcessShim) preamble.push(PROCESS_SHIM_CODE);
  if (effectiveStubs.length > 0) {
    preamble.push(
      ...effectiveStubs.map(
        (s) =>
          `var ${s.name} = __mfImportStub(${JSON.stringify(s.specifier)}, ${JSON.stringify(s.name)});`
      )
    );
  }

  const trailer: string[] = [];
  if (defaultExportDeclared) {
    trailer.push("if (typeof __defaultExport !== 'undefined') __exports.default = __defaultExport;");
  }
  if (needsCjsShim) {
    trailer.push(
      "if (typeof module !== 'undefined' && module.exports && Object.keys(__exports).length === 0) { try { Object.assign(__exports, module.exports); } catch (e) {} }"
    );
  }
  trailer.push(...exportTrailers);
  trailer.push("if (host && host.dataset) host.dataset.esmWrapped = 'true';");

  return [...preamble, out, ...trailer].join('\n');
}

function rewriteImportMetaAndDynamic(code: string): string {
  const masked = maskCodeForAnalysis(code);
  const replacements: Array<{ start: number; end: number; replacement: string }> = [];

  // import.meta.env
  const envRe = /\bimport\.meta\.env\b/g;
  let m: RegExpExecArray | null;
  while ((m = envRe.exec(masked)) !== null) {
    replacements.push({
      start: m.index,
      end: m.index + m[0].length,
      replacement: "({ MODE: 'production', DEV: false, PROD: true, BASE_URL: './' })",
    });
  }

  // import.meta.url
  const urlRe = /\bimport\.meta\.url\b/g;
  while ((m = urlRe.exec(masked)) !== null) {
    replacements.push({
      start: m.index,
      end: m.index + m[0].length,
      replacement: '(typeof location !== "undefined" ? location.href : "")',
    });
  }

  // Remaining bare import.meta (avoid overlapping already queued ranges)
  const metaRe = /\bimport\.meta\b/g;
  while ((m = metaRe.exec(masked)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (replacements.some((r) => start >= r.start && start < r.end)) continue;
    replacements.push({
      start,
      end,
      replacement: "({ url: (typeof location !== 'undefined' ? location.href : ''), env: { MODE: 'production', DEV: false, PROD: true } })",
    });
  }

  // Dynamic import(...) -> safe resolved stub promise
  const dynRe = /\bimport\s*\(/g;
  while ((m = dynRe.exec(masked)) !== null) {
    const openParen = m.index + m[0].length - 1;
    let depth = 1;
    let p = openParen + 1;
    while (p < masked.length && depth > 0) {
      if (masked[p] === '(') depth++;
      else if (masked[p] === ')') depth--;
      p++;
    }
    if (depth === 0) {
      const innerArg = code.slice(openParen + 1, p - 1).trim();
      replacements.push({
        start: m.index,
        end: p,
        replacement: `Promise.resolve(typeof __mfImportStub === 'function' ? __mfImportStub(${innerArg || "'dynamic'"}, 'default') : {})`,
      });
    }
  }

  let out = code;
  replacements
    .sort((a, b) => b.start - a.start)
    .forEach(({ start, end, replacement }) => {
      out = out.slice(0, start) + replacement + out.slice(end);
    });
  return out;
}

/**
 * Injects safe stub bindings for runtime `ReferenceError: X is not defined` identifiers.
 */
export function injectMissingRuntimeStubs(
  code: string,
  missingNames: string[]
): { code: string; added: string[] } {
  const validNames = Array.from(
    new Set(
      missingNames.filter(
        (n) =>
          /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(n) &&
          !JS_KEYWORDS.has(n) &&
          !RESERVED_GLOBALS.has(n)
      )
    )
  );
  if (validNames.length === 0) return { code, added: [] };

  const localDecls = collectLocalDeclarations(code);
  const toAdd = validNames.filter((n) => !localDecls.has(n));
  if (toAdd.length === 0) return { code, added: [] };

  const lines: string[] = [];
  if (!code.includes('const __mfImportStub =')) {
    lines.push(STUB_HELPER_CODE);
  }
  toAdd.forEach((name) => {
    lines.push(
      `var ${name} = (typeof ${name} !== 'undefined') ? ${name} : __mfImportStub('runtime', ${JSON.stringify(name)});`
    );
  });

  return {
    code: `${lines.join('\n')}\n${code}`,
    added: toAdd,
  };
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

  let out = '';
  let i = 0;
  const len = src.length;
  let prevNonSpace = '';
  let prevWord = '';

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

    // Regex literal
    if (ch === '/' && canStartRegex(prevNonSpace, prevWord)) {
      const start = i;
      i++;
      let inClass = false;
      while (i < len && src[i] !== '\n') {
        if (src[i] === '\\' && i + 1 < len) {
          i += 2;
          continue;
        }
        if (src[i] === '[') inClass = true;
        else if (src[i] === ']') inClass = false;
        else if (src[i] === '/' && !inClass) {
          i++;
          break;
        }
        i++;
      }
      out += src.slice(start, i);
      prevNonSpace = '/';
      prevWord = '';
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
      prevNonSpace = quote;
      prevWord = '';
      continue;
    }

    const prevChar = i > 0 ? src[i - 1] : '';
    const isWordBoundary = !/[A-Za-z0-9_$.]/.test(prevChar);

    if (isWordBoundary && src.startsWith('window.document.', i)) {
      const after = src.slice(i + 16);
      const docMethodMatch = after.match(
        /^(getElementById|querySelector|querySelectorAll|getElementsByClassName|getElementsByTagName|addEventListener|removeEventListener|body\.innerHTML|body)\b/
      );
      if (docMethodMatch) {
        const member = docMethodMatch[1];
        if (member === 'body.innerHTML') out += 'host.innerHTML';
        else if (member === 'body') out += 'host';
        else out += `${docVar}.${member}`;
        i += 16 + member.length;
        prevNonSpace = member[member.length - 1];
        prevWord = member;
        continue;
      }
    }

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
          prevNonSpace = 'L';
          prevWord = 'innerHTML';
          continue;
        }
        if (member === 'body') {
          out += 'host';
          i += 9 + member.length;
          prevNonSpace = 't';
          prevWord = 'host';
          continue;
        }
        out += `${docVar}.${member}`;
        i += 9 + member.length;
        prevNonSpace = member[member.length - 1];
        prevWord = member;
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
        prevNonSpace = member[member.length - 1];
        prevWord = member;
        continue;
      }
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
  const __isRootAlias = function(idOrSel) {
    const k = String(idOrSel || '').trim().replace(/^#/, '');
    return /^(app|root|main|container|widget|mount|app-root|canvas-container|wrapper)$/i.test(k);
  };
  const __scopedDoc = {
    getElementById(id) {
      if (__root) {
        const esc = (typeof CSS !== 'undefined' && CSS.escape) ? CSS.escape(String(id)) : String(id).replace(/[^a-zA-Z0-9_-]/g, '\\\\$&');
        const found = __root.querySelector('#' + esc);
        if (found) return found;
      }
      if (__allowFallback) {
        const globalFound = __origDoc.getElementById(id);
        if (globalFound) return globalFound;
      }
      if (host && __isRootAlias(id)) return host;
      return null;
    },
    querySelector(sel) {
      const trimmedSel = String(sel || '').trim();
      if (trimmedSel === 'body' || trimmedSel === 'html' || trimmedSel === ':root') {
        return host || __root;
      }
      if (__root) {
        const found = __root.querySelector(sel);
        if (found) return found;
      }
      if (__allowFallback) {
        const globalFound = __origDoc.querySelector(sel);
        if (globalFound) return globalFound;
      }
      if (host && /^#[A-Za-z0-9_-]+$/.test(trimmedSel) && __isRootAlias(trimmedSel)) return host;
      return null;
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
        listener.call(__scopedDoc, new Event('DOMContentLoaded'));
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
        listener.call(__origWin, new Event(type));
        return;
      }
      return __origWin.addEventListener(type, listener, opts);
    },
    removeEventListener(type, listener, opts) {
      return __origWin.removeEventListener(type, listener, opts);
    },
    set onload(fn) {
      if (__autoReady && typeof fn === 'function') {
        fn.call(__origWin, new Event('load'));
      }
    },
    get onload() {
      return null;
    }
  };`;
}

/**
 * Safely replaces document.body.innerHTML, document.write/writeln, import.meta,
 * and adds CommonJS / process shims when referenced without declaration.
 */
export function autoFixModuleJs(code = ''): { code: string; changes: string[] } {
  let out = stripBom(code);
  const changes: string[] = [];
  if (out !== String(code || '')) {
    changes.push('파일 시작 BOM 문자를 제거했습니다.');
  }

  // 1. Replace document.body.innerHTML = outside strings/comments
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

  // 2. Replace document.write(...) / document.writeln(...)
  const maskedForWrite = maskCodeForAnalysis(out);
  const writeRegex = /\bdocument\.write(?:ln)?\s*\(/g;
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

  // 3. Rewrite import.meta / dynamic import(...) if still present
  const maskedMeta = maskCodeForAnalysis(out);
  if (/\bimport\.meta\b/.test(maskedMeta) || /\bimport\s*\(/.test(maskedMeta)) {
    const rewritten = rewriteImportMetaAndDynamic(out);
    if (rewritten !== out) {
      out = rewritten;
      changes.push('모듈 전용 문법(import.meta / dynamic import)을 단일 HTML 호환 코드로 변환했습니다.');
    }
  }

  // 4. Add safe CommonJS / process shims if referenced without being defined
  const maskedShims = maskCodeForAnalysis(out);
  const shimPreamble: string[] = [];
  const needsCjs =
    (/\bmodule\.exports\b/.test(maskedShims) ||
      /\bexports\.[A-Za-z_$]/.test(maskedShims) ||
      /\brequire\s*\(/.test(maskedShims)) &&
    !out.includes('var require = (typeof require');
  const needsProcess =
    /\bprocess\.env\b/.test(maskedShims) && !out.includes('var process = (typeof process');

  if (needsCjs) {
    if (!out.includes('const __mfImportStub =')) {
      shimPreamble.push(STUB_HELPER_CODE);
    }
    shimPreamble.push(CJS_SHIM_CODE);
    changes.push('CommonJS(require/module.exports) 호환 스텁을 추가했습니다.');
  }
  if (needsProcess) {
    shimPreamble.push(PROCESS_SHIM_CODE);
    changes.push('브라우저 환경용 process.env 호환 스텁을 추가했습니다.');
  }
  if (shimPreamble.length > 0) {
    out = `${shimPreamble.join('\n')}\n${out}`;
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
