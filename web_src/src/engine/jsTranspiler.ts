/**
 * Lightweight, zero-dependency TypeScript & JSX transpiler helpers
 * used during module normalization and auto-recompile recovery.
 *
 * Every transform is strictly masked (ignoring strings, template literals,
 * regex literals, and comments) and only applied when verified to fix
 * or improve syntax parseability in a classic browser <script>.
 */

export function stripBom(code = ''): string {
  return String(code || '').replace(/^\uFEFF+/, '');
}

function canStartRegex(prevNonSpace: string, prevWord: string): boolean {
  if (!prevNonSpace) return true;
  if (/[(=,:[!&|?{};+\-*%^~<>]/.test(prevNonSpace)) return true;
  return /^(return|case|throw|delete|void|typeof|yield|await|new|in|of|else|do)$/.test(
    prevWord
  );
}

function maskCode(code: string): string {
  let out = '';
  let i = 0;
  const len = code.length;
  let prevNonSpace = '';
  let prevWord = '';

  while (i < len) {
    const ch = code[i];
    const next = code[i + 1];

    if (ch === '/' && next === '/') {
      while (i < len && code[i] !== '\n') {
        out += ' ';
        i++;
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      out += '  ';
      i += 2;
      while (i < len && !(code[i] === '*' && code[i + 1] === '/')) {
        out += code[i] === '\n' ? '\n' : ' ';
        i++;
      }
      if (i < len) {
        out += '  ';
        i += 2;
      }
      continue;
    }

    if (ch === '/' && canStartRegex(prevNonSpace, prevWord)) {
      out += '/';
      i++;
      let inClass = false;
      while (i < len && code[i] !== '\n') {
        if (code[i] === '\\' && i + 1 < len) {
          out += '  ';
          i += 2;
          continue;
        }
        if (code[i] === '[') inClass = true;
        else if (code[i] === ']') inClass = false;
        else if (code[i] === '/' && !inClass) {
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

    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      out += quote;
      i++;
      while (i < len) {
        if (code[i] === '\\' && i + 1 < len) {
          out += code[i + 1] === '\n' ? ' \n' : '  ';
          i += 2;
          continue;
        }
        if (code[i] === quote) {
          out += quote;
          i++;
          break;
        }
        out += code[i] === '\n' ? '\n' : ' ';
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

function findMatchingDelim(
  str: string,
  openIdx: number,
  openCh: string,
  closeCh: string
): number {
  let depth = 1;
  let i = openIdx + 1;
  while (i < str.length && depth > 0) {
    if (str[i] === openCh) depth++;
    else if (str[i] === closeCh) depth--;
    i++;
  }
  return depth === 0 ? i - 1 : -1;
}

function blankKeepNewlines(slice: string): string {
  return slice.replace(/[^\n]/g, ' ');
}

function convertEnumBlock(name: string, rawBody: string): string {
  const entries: string[] = [];
  let nextAutoVal = 0;

  // Split enum members respecting quotes and nested parens
  const members: string[] = [];
  let buf = '';
  let depth = 0;
  let quote = '';
  for (let i = 0; i < rawBody.length; i++) {
    const ch = rawBody[i];
    if (quote) {
      buf += ch;
      if (ch === '\\' && i + 1 < rawBody.length) {
        buf += rawBody[++i];
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === '/' && rawBody[i + 1] === '/') {
      while (i < rawBody.length && rawBody[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && rawBody[i + 1] === '*') {
      i += 2;
      while (i < rawBody.length && !(rawBody[i] === '*' && rawBody[i + 1] === '/')) i++;
      i++;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (buf.trim()) members.push(buf.trim());
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) members.push(buf.trim());

  for (const member of members) {
    const eqIdx = member.indexOf('=');
    if (eqIdx !== -1) {
      const key = member.slice(0, eqIdx).trim();
      const val = member.slice(eqIdx + 1).trim();
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) || /^["'].*["']$/.test(key)) {
        entries.push(`${key}: ${val}`);
        const num = Number(val);
        if (Number.isFinite(num)) nextAutoVal = num + 1;
      }
    } else if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(member)) {
      entries.push(`${member}: ${nextAutoVal}`);
      nextAutoVal++;
    }
  }

  return `const ${name} = { ${entries.join(', ')} };`;
}

/**
 * Strips TypeScript-only syntax cleanly (multiline types, interfaces, enums,
 * abstract classes, implements, declare, as Type / as const, satisfies,
 * non-null assertions, generic <T> params, and simple parameter/return annotations).
 */
export function stripTypeScriptAdvanced(code = ''): { code: string; changed: boolean } {
  let out = stripBom(code);
  const before = out;

  // 1. Remove `export interface ... { ... }` and `interface ... { ... }`
  let guard = 0;
  while (guard++ < 80) {
    const masked = maskCode(out);
    const m = masked.match(
      /(?:^|[;\n])[ \t]*(?:export\s+)?interface\s+[A-Za-z_$][A-Za-z0-9_$]*(?:\s*<[^>]*>)?(?:\s+extends\s+[^{]+)?\s*\{/
    );
    if (!m || m.index === undefined) break;
    const openBrace = m.index + m[0].length - 1;
    const closeBrace = findMatchingDelim(masked, openBrace, '{', '}');
    if (closeBrace === -1) break;
    const lead = m[0].startsWith(';') || m[0].startsWith('\n') ? m[0][0] : '';
    out =
      out.slice(0, m.index) +
      lead +
      blankKeepNewlines(out.slice(m.index + lead.length, closeBrace + 1)) +
      out.slice(closeBrace + 1);
  }

  // 2. Remove multiline brace/depth-aware `[export] type Foo<T> = ...;`
  guard = 0;
  while (guard++ < 100) {
    const masked = maskCode(out);
    const m = masked.match(
      /(?:^|[;\n])[ \t]*(?:export\s+)?type\s+[A-Za-z_$][A-Za-z0-9_$]*(?:\s*<[^>]*>)?\s*=/
    );
    if (!m || m.index === undefined) break;
    const lead = m[0].startsWith(';') || m[0].startsWith('\n') ? m[0][0] : '';
    let i = m.index + m[0].length;
    let braceDepth = 0;
    let parenDepth = 0;
    let bracketDepth = 0;
    let angleDepth = 0;
    let endIdx = -1;

    while (i < masked.length) {
      const ch = masked[i];
      if (ch === '{') braceDepth++;
      else if (ch === '}') {
        if (braceDepth > 0) braceDepth--;
        if (braceDepth === 0 && parenDepth === 0 && bracketDepth === 0 && angleDepth === 0) {
          // Check optional trailing semicolon or union continuation
          let j = i + 1;
          while (j < masked.length && /[ \t]/.test(masked[j])) j++;
          if (masked[j] === ';') {
            endIdx = j;
            break;
          }
          if (masked[j] === '\n' || j >= masked.length) {
            let k = j + 1;
            while (k < masked.length && /[ \t\n]/.test(masked[k])) k++;
            if (masked[k] !== '|' && masked[k] !== '&') {
              endIdx = i;
              break;
            }
          }
        }
      } else if (ch === '(') parenDepth++;
      else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
      else if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      else if (ch === '<') angleDepth++;
      else if (ch === '>') {
        if (angleDepth > 0 && masked[i - 1] !== '=') angleDepth--;
      } else if (
        ch === ';' &&
        braceDepth === 0 &&
        parenDepth === 0 &&
        bracketDepth === 0 &&
        angleDepth === 0
      ) {
        endIdx = i;
        break;
      } else if (
        ch === '\n' &&
        braceDepth === 0 &&
        parenDepth === 0 &&
        bracketDepth === 0 &&
        angleDepth === 0
      ) {
        // Handle ASI-terminated single-line type alias
        let prev = i - 1;
        while (prev >= 0 && /[ \t]/.test(masked[prev])) prev--;
        let next = i + 1;
        while (next < masked.length && /[ \t\n]/.test(masked[next])) next++;
        const prevCh = masked[prev] || '';
        const nextCh = masked[next] || '';
        if (
          prevCh !== '|' &&
          prevCh !== '&' &&
          prevCh !== '=' &&
          prevCh !== '?' &&
          prevCh !== ':' &&
          prevCh !== ',' &&
          nextCh !== '|' &&
          nextCh !== '&'
        ) {
          endIdx = i - 1;
          break;
        }
      }
      i++;
    }
    if (endIdx === -1) endIdx = masked.length - 1;
    out =
      out.slice(0, m.index) +
      lead +
      blankKeepNewlines(out.slice(m.index + lead.length, endIdx + 1)) +
      out.slice(endIdx + 1);
  }

  // 3. Convert `[export] [const] enum Name { ... }` to runtime JS object
  guard = 0;
  while (guard++ < 40) {
    const masked = maskCode(out);
    const m = masked.match(
      /(?:^|[;\n])[ \t]*(?:(export)\s+)?(?:const\s+)?enum\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\{/
    );
    if (!m || m.index === undefined) break;
    const isExported = Boolean(m[1]);
    const enumName = m[2];
    const openBrace = m.index + m[0].length - 1;
    const closeBrace = findMatchingDelim(masked, openBrace, '{', '}');
    if (closeBrace === -1) break;
    const lead = m[0].startsWith(';') || m[0].startsWith('\n') ? m[0][0] : '';
    const body = out.slice(openBrace + 1, closeBrace);
    const jsEnum = `${lead}${isExported ? 'export ' : ''}${convertEnumBlock(enumName, body)}`;
    out = out.slice(0, m.index) + jsEnum + out.slice(closeBrace + 1);
  }

  // 4. Remove `declare ...` statements
  out = out.replace(
    /(^|[;\n])([ \t]*(?:export\s+)?declare\s+(?:const|let|var|function|class|module|namespace|global|type|enum)\b[^;\n]*(?:;|\n|$))/gm,
    (_, pre: string, stmt: string) => `${pre}/* [TS_DECLARE] ${stmt.replace(/\*\//g, '* /').trim()} */`
  );

  // 5. Strip `abstract` keyword on class declarations and `implements ...` clauses
  out = out.replace(
    /(^|[;\n])([ \t]*(?:export\s+(?:default\s+)?)?)abstract\s+(class\s+)/gm,
    '$1$2$3'
  );
  out = out.replace(
    /\b(class\s+[A-Za-z_$][A-Za-z0-9_$]*(?:\s+extends\s+[^{]+?)?)\s+implements\s+[^{]+(?=\{)/g,
    '$1 '
  );

  // 6. Strip `as const`, `satisfies <Type>`, and `as <Type>` assertions in masked range order
  {
    const masked = maskCode(out);
    const ranges: Array<{ start: number; end: number }> = [];

    // as const
    const asConstRe = /\s+as\s+const\b/g;
    let m: RegExpExecArray | null;
    while ((m = asConstRe.exec(masked)) !== null) {
      ranges.push({ start: m.index, end: m.index + m[0].length });
    }

    // satisfies Type
    const satRe = /\s+satisfies\s+/g;
    while ((m = satRe.exec(masked)) !== null) {
      let p = m.index + m[0].length;
      let dAngle = 0;
      let dParen = 0;
      let dBracket = 0;
      let dBrace = 0;
      while (p < masked.length) {
        const ch = masked[p];
        if (ch === '<') dAngle++;
        else if (ch === '>') dAngle = Math.max(0, dAngle - 1);
        else if (ch === '(') dParen++;
        else if (ch === ')') {
          if (dParen === 0) break;
          dParen--;
        } else if (ch === '[') dBracket++;
        else if (ch === ']') {
          if (dBracket === 0) break;
          dBracket--;
        } else if (ch === '{') dBrace++;
        else if (ch === '}') {
          if (dBrace === 0) break;
          dBrace--;
        } else if (
          dAngle === 0 &&
          dParen === 0 &&
          dBracket === 0 &&
          dBrace === 0 &&
          (ch === ';' || ch === ',' || ch === '\n')
        ) {
          break;
        }
        p++;
      }
      ranges.push({ start: m.index, end: p });
    }

    // `expr as Type` (careful: never strip inside `import ... as ...` or `export { a as b }`)
    const asTypeRe = /([A-Za-z0-9_$)\]}'"`])\s+as\s+(?=(?:[A-Z_$]|string\b|number\b|boolean\b|any\b|unknown\b|never\b|void\b|null\b|undefined\b|object\b|Record\b|Partial\b|Readonly\b|Array\b|Promise\b|\{|\(|\[))/g;
    while ((m = asTypeRe.exec(masked)) !== null) {
      // Check line context to avoid import/export `as`
      const lineStart = masked.lastIndexOf('\n', m.index) + 1;
      const linePrefix = masked.slice(lineStart, m.index + m[1].length);
      if (/^\s*(?:import|export)\s+(?:type\s+)?\{?/.test(linePrefix) && !/=/.test(linePrefix)) {
        continue;
      }
      const start = m.index + m[1].length;
      if (ranges.some((r) => start >= r.start && start < r.end)) continue;

      let p = m.index + m[0].length;
      let dAngle = 0;
      let dParen = 0;
      let dBracket = 0;
      let dBrace = 0;
      while (p < masked.length) {
        const ch = masked[p];
        if (ch === '<') dAngle++;
        else if (ch === '>') {
          if (dAngle > 0 && masked[p - 1] !== '=') dAngle--;
          else if (dAngle === 0) break;
        } else if (ch === '(') dParen++;
        else if (ch === ')') {
          if (dParen === 0) break;
          dParen--;
        } else if (ch === '[') dBracket++;
        else if (ch === ']') {
          if (dBracket === 0) break;
          dBracket--;
        } else if (ch === '{') dBrace++;
        else if (ch === '}') {
          if (dBrace === 0) break;
          dBrace--;
        } else if (
          dAngle === 0 &&
          dParen === 0 &&
          dBracket === 0 &&
          dBrace === 0 &&
          (ch === ';' || ch === ',' || ch === '\n' || ch === '.' || ch === '?' || ch === ':' || ch === '=')
        ) {
          break;
        }
        p++;
      }
      if (p > start) {
        ranges.push({ start, end: p });
      }
    }

    // Dedupe overlapping ranges before applying from end to start
    const sorted = ranges.sort((a, b) => a.start - b.start || b.end - a.end);
    const merged: Array<{ start: number; end: number }> = [];
    for (const r of sorted) {
      const last = merged[merged.length - 1];
      if (!last || r.start > last.end) {
        merged.push({ ...r });
      } else if (r.end > last.end) {
        last.end = r.end;
      }
    }
    for (let k = merged.length - 1; k >= 0; k--) {
      const r = merged[k];
      out = out.slice(0, r.start) + out.slice(r.end);
    }
  }

  // 7. Strip TypeScript non-null assertion `el!.prop`, `arr![0]`, `fn!()`, `arg!,`
  {
    const masked = maskCode(out);
    const bangs: number[] = [];
    const bangRe = /([A-Za-z0-9_$)\]])!(?=[.[(,;\n)\]}])/g;
    let bm: RegExpExecArray | null;
    while ((bm = bangRe.exec(masked)) !== null) {
      const bangIdx = bm.index + 1;
      if (masked[bangIdx + 1] === '=') continue; // != or !==
      bangs.push(bangIdx);
    }
    for (let k = bangs.length - 1; k >= 0; k--) {
      out = out.slice(0, bangs[k]) + out.slice(bangs[k] + 1);
    }
  }

  // 8. Strip generic type params `<T, U>` on function declarations and TS parameter / return annotations
  out = stripFunctionTypeAnnotations(out);

  return { code: out, changed: out !== before };
}

function stripFunctionTypeAnnotations(code: string): string {
  const masked = maskCode(code);
  const fnRe = /\bfunction\*?\s*(?:[A-Za-z_$][A-Za-z0-9_$]*)?\s*(<[^>]*>)?\s*\(/g;
  const edits: Array<{ start: number; end: number; replacement: string }> = [];

  let fm: RegExpExecArray | null;
  while ((fm = fnRe.exec(masked)) !== null) {
    const openParen = fm.index + fm[0].length - 1;
    const closeParen = findMatchingDelim(masked, openParen, '(', ')');
    if (closeParen === -1) continue;

    // Remove generic <T> if present
    if (fm[1]) {
      const genStart = masked.indexOf('<', fm.index);
      const genEnd = genStart + fm[1].length;
      if (genStart !== -1 && genEnd <= openParen) {
        edits.push({ start: genStart, end: genEnd, replacement: '' });
      }
    }

    // Strip parameter type annotations inside (...)
    const rawParams = code.slice(openParen + 1, closeParen);
    if (rawParams.includes(':')) {
      const cleanParams = stripParamListTypes(rawParams);
      if (cleanParams !== rawParams) {
        edits.push({
          start: openParen + 1,
          end: closeParen,
          replacement: cleanParams,
        });
      }
    }

    // Strip return type annotation between ')' and '{'
    let p = closeParen + 1;
    while (p < masked.length && /\s/.test(masked[p])) p++;
    if (masked[p] === ':') {
      let q = p + 1;
      let dAngle = 0;
      let dParen = 0;
      let dBracket = 0;
      let dBrace = 0;
      while (q < masked.length) {
        const ch = masked[q];
        if (ch === '<') dAngle++;
        else if (ch === '>') dAngle = Math.max(0, dAngle - 1);
        else if (ch === '(') dParen++;
        else if (ch === ')') dParen = Math.max(0, dParen - 1);
        else if (ch === '[') dBracket++;
        else if (ch === ']') dBracket = Math.max(0, dBracket - 1);
        else if (ch === '{') {
          if (dAngle === 0 && dParen === 0 && dBracket === 0 && dBrace === 0) break;
          dBrace++;
        } else if (ch === '}') {
          dBrace = Math.max(0, dBrace - 1);
        } else if (
          dAngle === 0 &&
          dParen === 0 &&
          dBracket === 0 &&
          dBrace === 0 &&
          ch === ';'
        ) {
          break;
        }
        q++;
      }
      edits.push({ start: p, end: q, replacement: ' ' });
    }
  }

  // Apply non-overlapping edits from end to start
  let out = code;
  edits
    .sort((a, b) => b.start - a.start)
    .forEach((e) => {
      out = out.slice(0, e.start) + e.replacement + out.slice(e.end);
    });
  return out;
}

function stripParamListTypes(rawParams: string): string {
  const parts: string[] = [];
  let buf = '';
  let dAngle = 0;
  let dParen = 0;
  let dBracket = 0;
  let dBrace = 0;
  let quote = '';

  for (let i = 0; i < rawParams.length; i++) {
    const ch = rawParams[i];
    if (quote) {
      buf += ch;
      if (ch === '\\' && i + 1 < rawParams.length) buf += rawParams[++i];
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === '<') dAngle++;
    else if (ch === '>') dAngle = Math.max(0, dAngle - 1);
    else if (ch === '(') dParen++;
    else if (ch === ')') dParen = Math.max(0, dParen - 1);
    else if (ch === '[') dBracket++;
    else if (ch === ']') dBracket = Math.max(0, dBracket - 1);
    else if (ch === '{') dBrace++;
    else if (ch === '}') dBrace = Math.max(0, dBrace - 1);

    if (ch === ',' && dAngle === 0 && dParen === 0 && dBracket === 0 && dBrace === 0) {
      parts.push(buf);
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf) parts.push(buf);

  return parts
    .map((param) => {
      const trimmed = param.trim();
      if (!trimmed) return param;
      // Preserve leading access modifiers stripped (public/private/protected/readonly)
      const noMod = trimmed.replace(/^(?:public|private|protected|readonly)\s+/, '');
      // Simple identifier param: `foo?: string = "x"` -> `foo = "x"`
      const m = noMod.match(/^(\.\.\.)?([A-Za-z_$][A-Za-z0-9_$]*)\??\s*:/);
      if (m) {
        const rest = noMod.slice(m[0].length);
        // Find top-level '=' default value if present
        let dA = 0;
        let dP = 0;
        let dBr = 0;
        let dBc = 0;
        let eqIdx = -1;
        for (let i = 0; i < rest.length; i++) {
          const c = rest[i];
          if (c === '<') dA++;
          else if (c === '>') dA = Math.max(0, dA - 1);
          else if (c === '(') dP++;
          else if (c === ')') dP = Math.max(0, dP - 1);
          else if (c === '[') dBr++;
          else if (c === ']') dBr = Math.max(0, dBr - 1);
          else if (c === '{') dBc++;
          else if (c === '}') dBc = Math.max(0, dBc - 1);
          else if (c === '=' && rest[i + 1] !== '>' && dA === 0 && dP === 0 && dBr === 0 && dBc === 0) {
            eqIdx = i;
            break;
          }
        }
        const prefix = m[1] || '';
        return eqIdx !== -1
          ? `${prefix}${m[2]} = ${rest.slice(eqIdx + 1).trim()}`
          : `${prefix}${m[2]}`;
      }
      // Destructured object/array param `{ a, b }: Props = {}` -> `{ a, b } = {}`
      if (noMod.startsWith('{') || noMod.startsWith('[')) {
        const openCh = noMod[0];
        const closeCh = openCh === '{' ? '}' : ']';
        const closeIdx = findMatchingDelim(noMod, 0, openCh, closeCh);
        if (closeIdx !== -1) {
          const after = noMod.slice(closeIdx + 1);
          const colonMatch = after.match(/^\??\s*:/);
          if (colonMatch) {
            const eqIdx = after.indexOf('=', colonMatch[0].length);
            return eqIdx !== -1
              ? `${noMod.slice(0, closeIdx + 1)} ${after.slice(eqIdx).trim()}`
              : noMod.slice(0, closeIdx + 1);
          }
        }
      }
      return noMod;
    })
    .join(', ');
}

/**
 * Checks whether code likely contains JSX/TSX element syntax.
 */
export function detectJsxSyntax(code = ''): boolean {
  const masked = maskCode(code);
  return (
    /return\s*\(?\s*<(?:[A-Za-z][A-Za-z0-9_.-]*|>)/.test(masked) ||
    /=>\s*\(?\s*<(?:[A-Za-z][A-Za-z0-9_.-]*|>)/.test(masked) ||
    /(?:^|[:=,(\[])\s*<(?:div|span|section|main|header|footer|button|input|form|h[1-6]|p|ul|li|a|img|canvas|svg)\b/m.test(
      masked
    ) ||
    /<>[\s\S]*<\/>/.test(masked)
  );
}

const MF_JSX_HELPER = `const __mfH = (typeof __mfH === 'function') ? __mfH : function(tag, props) {
  var children = Array.prototype.slice.call(arguments, 2);
  if (tag === null) return children;
  if (typeof tag === 'function') {
    try { return tag(Object.assign({}, props, { children: children })); } catch (e) { return null; }
  }
  if (typeof document === 'undefined' || typeof tag !== 'string') return null;
  var el = document.createElement(tag);
  if (props && typeof props === 'object') {
    Object.keys(props).forEach(function(k) {
      var v = props[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'className') el.className = String(v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (/^on[A-Z]/.test(k) && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k !== 'key' && k !== 'ref' && k !== 'children') {
        try { el.setAttribute(k, v === true ? '' : String(v)); } catch (e) {}
      }
    });
  }
  var append = function(item) {
    if (item === null || item === undefined || item === false || item === true) return;
    if (Array.isArray(item)) item.forEach(append);
    else if (item && item.nodeType) el.appendChild(item);
    else el.appendChild(document.createTextNode(String(item)));
  };
  children.forEach(append);
  return el;
};`;

/**
 * Recursive-descent lightweight JSX -> __mfH() transpiler for browser fallback.
 * Handles fragments (<>...</>), self-closing tags, attributes, spreads, and expressions.
 */
export function transpileBasicJsx(code = ''): { code: string; changed: boolean } {
  if (!detectJsxSyntax(code)) return { code, changed: false };
  const src = String(code);
  const len = src.length;
  let i = 0;

  const parseJsxElement = (): string | null => {
    const start = i;
    if (src[i] !== '<') return null;

    // Fragment <>...</>
    if (src[i + 1] === '>') {
      i += 2;
      const children = parseJsxChildren('');
      if (children === null) {
        i = start;
        return null;
      }
      return `__mfH(null${children.length ? `, ${children.join(', ')}` : ''})`;
    }

    const tagMatch = src.slice(i + 1).match(/^([A-Za-z_$][A-Za-z0-9_$.-]*)/);
    if (!tagMatch) return null;
    const tagName = tagMatch[1];
    i += 1 + tagName.length;

    // Parse attributes
    const propParts: string[] = [];
    let spreadUsed = false;

    while (i < len) {
      while (i < len && /\s/.test(src[i])) i++;
      if (src.startsWith('/>', i)) {
        i += 2;
        const tagExpr = /^[a-z]/.test(tagName) ? JSON.stringify(tagName) : tagName;
        const propsExpr = buildPropsExpr(propParts, spreadUsed);
        return `__mfH(${tagExpr}, ${propsExpr})`;
      }
      if (src[i] === '>') {
        i++;
        break;
      }
      if (src[i] === '{') {
        const expr = readBalancedBraces();
        if (expr === null) {
          i = start;
          return null;
        }
        const trimmed = expr.trim();
        if (trimmed.startsWith('...')) {
          spreadUsed = true;
          propParts.push(trimmed);
        }
        continue;
      }
      const attrMatch = src.slice(i).match(/^([A-Za-z_:][A-Za-z0-9_.:-]*)/);
      if (!attrMatch) {
        i = start;
        return null;
      }
      const attrName = attrMatch[1];
      i += attrName.length;
      while (i < len && /\s/.test(src[i])) i++;
      if (src[i] === '=') {
        i++;
        while (i < len && /\s/.test(src[i])) i++;
        if (src[i] === '"' || src[i] === "'") {
          const q = src[i++];
          const valStart = i;
          while (i < len && src[i] !== q) {
            if (src[i] === '\\') i++;
            i++;
          }
          const rawVal = src.slice(valStart, i);
          i++; // closing quote
          propParts.push(`${JSON.stringify(attrName)}: ${JSON.stringify(rawVal)}`);
        } else if (src[i] === '{') {
          const expr = readBalancedBraces();
          if (expr === null) {
            i = start;
            return null;
          }
          const transformedExpr = transpileBasicJsxInner(expr);
          propParts.push(`${JSON.stringify(attrName)}: (${transformedExpr})`);
        } else {
          i = start;
          return null;
        }
      } else {
        propParts.push(`${JSON.stringify(attrName)}: true`);
      }
    }

    const children = parseJsxChildren(tagName);
    if (children === null) {
      i = start;
      return null;
    }
    const tagExpr = /^[a-z]/.test(tagName) ? JSON.stringify(tagName) : tagName;
    const propsExpr = buildPropsExpr(propParts, spreadUsed);
    return `__mfH(${tagExpr}, ${propsExpr}${children.length ? `, ${children.join(', ')}` : ''})`;
  };

  const buildPropsExpr = (parts: string[], _hasSpread: boolean): string => {
    if (parts.length === 0) return 'null';
    return `{ ${parts.join(', ')} }`;
  };

  const readBalancedBraces = (): string | null => {
    if (src[i] !== '{') return null;
    i++; // consume '{'
    const start = i;
    let depth = 1;
    while (i < len && depth > 0) {
      const ch = src[i];
      if (ch === '"' || ch === "'" || ch === '`') {
        const q = ch;
        i++;
        while (i < len && src[i] !== q) {
          if (src[i] === '\\') i++;
          i++;
        }
        i++;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      if (depth > 0) i++;
    }
    if (depth !== 0) return null;
    const inner = src.slice(start, i);
    i++; // consume '}'
    return inner;
  };

  const parseJsxChildren = (closingTag: string): string[] | null => {
    const children: string[] = [];
    let textBuf = '';

    const flushText = () => {
      if (!textBuf) return;
      const collapsed = textBuf.replace(/\s+/g, ' ');
      if (collapsed.trim()) {
        children.push(JSON.stringify(collapsed.trim()));
      }
      textBuf = '';
    };

    while (i < len) {
      if (src.startsWith('</', i)) {
        flushText();
        i += 2;
        if (closingTag === '') {
          if (src[i] === '>') {
            i++;
            return children;
          }
          return null;
        }
        const closeMatch = src.slice(i).match(/^([A-Za-z_$][A-Za-z0-9_$.-]*)\s*>/);
        if (!closeMatch || closeMatch[1] !== closingTag) return null;
        i += closeMatch[0].length;
        return children;
      }

      if (src[i] === '{') {
        flushText();
        const expr = readBalancedBraces();
        if (expr === null) return null;
        const trimmed = expr.trim();
        if (trimmed && !/^\/\*[\s\S]*\*\/$/.test(trimmed)) {
          children.push(transpileBasicJsxInner(trimmed));
        }
        continue;
      }

      if (src[i] === '<') {
        flushText();
        const child = parseJsxElement();
        if (child !== null) {
          children.push(child);
          continue;
        }
        textBuf += src[i++];
        continue;
      }

      textBuf += src[i++];
    }

    return null;
  };

  const transpileBasicJsxInner = (inner: string): string => {
    return detectJsxSyntax(inner) ? transpileBasicJsx(inner).code.replace(MF_JSX_HELPER + '\n', '') : inner;
  };

  let out = '';
  let changed = false;
  let prevNonSpace = '';
  let prevWord = '';

  while (i < len) {
    const ch = src[i];
    const next = src[i + 1];

    if (ch === '/' && next === '/') {
      const start = i;
      while (i < len && src[i] !== '\n') i++;
      out += src.slice(start, i);
      continue;
    }
    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i = Math.min(len, i + 2);
      out += src.slice(start, i);
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch;
      const start = i;
      i++;
      while (i < len && src[i] !== q) {
        if (src[i] === '\\') i++;
        i++;
      }
      i = Math.min(len, i + 1);
      out += src.slice(start, i);
      prevNonSpace = q;
      prevWord = '';
      continue;
    }

    // Only attempt JSX parse when '<' is in an expression position (prevents matching a < b)
    const isAfterArrow =
      prevNonSpace === '>' &&
      i >= 2 &&
      src.slice(0, i).trimEnd().endsWith('=>');
    const canStartJsx =
      ch === '<' &&
      (next === '>' || /[A-Za-z]/.test(next || '')) &&
      (prevNonSpace === '' ||
        isAfterArrow ||
        /[(=,:[!&|?{};]/.test(prevNonSpace) ||
        /^(return|case|throw|yield|await|else|do)$/.test(prevWord));

    if (canStartJsx) {
      const elem = parseJsxElement();
      if (elem !== null) {
        out += elem;
        changed = true;
        prevNonSpace = ')';
        prevWord = '';
        continue;
      }
    }

    out += ch;
    if (!/\s/.test(ch)) {
      prevNonSpace = ch;
      if (/[A-Za-z0-9_$]/.test(ch)) prevWord = (prevWord + ch).slice(-16);
      else prevWord = '';
    }
    i++;
  }

  if (!changed) return { code, changed: false };
  const needsHelper = !out.includes('const __mfH =');
  return {
    code: needsHelper ? `${MF_JSX_HELPER}\n${out}` : out,
    changed: true,
  };
}
