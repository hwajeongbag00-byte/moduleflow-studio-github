/**
 * Brace-depth-aware CSS scoper.
 * Properly handles comments, multi-line rules, @media/@supports/@container,
 * @keyframes (renaming animation names per module to avoid collisions),
 * and :root / html / body selector remapping.
 */

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function splitTopLevelBlocks(css: string): Array<{ selector: string; body: string }> {
  const blocks: Array<{ selector: string; body: string }> = [];
  let i = 0;
  const len = css.length;

  while (i < len) {
    // Skip whitespace
    while (i < len && /\s/.test(css[i])) i++;
    if (i >= len) break;

    // Handle comments
    if (css[i] === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end === -1) break;
      i = end + 2;
      continue;
    }

    // Read selector/prelude up to '{' or ';'
    let start = i;
    while (i < len && css[i] !== '{' && css[i] !== ';') {
      if (css[i] === '"' || css[i] === "'") {
        const q = css[i++];
        while (i < len && css[i] !== q) {
          if (css[i] === '\\') i++;
          i++;
        }
      }
      i++;
    }

    if (i >= len) break;

    if (css[i] === ';') {
      // Standalone at-rule like @import or @charset
      i++;
      continue;
    }

    const selector = css.slice(start, i).trim();
    i++; // consume '{'

    let depth = 1;
    const bodyStart = i;
    while (i < len && depth > 0) {
      if (css[i] === '/' && css[i + 1] === '*') {
        const end = css.indexOf('*/', i + 2);
        if (end === -1) {
          i = len;
          break;
        }
        i = end + 2;
        continue;
      }
      if (css[i] === '"' || css[i] === "'") {
        const q = css[i++];
        while (i < len && css[i] !== q) {
          if (css[i] === '\\') i++;
          i++;
        }
      } else if (css[i] === '{') {
        depth++;
      } else if (css[i] === '}') {
        depth--;
      }
      i++;
    }

    const body = css.slice(bodyStart, Math.max(bodyStart, i - 1)).trim();
    if (selector) {
      blocks.push({ selector, body });
    }
  }

  return blocks;
}

function splitSelectors(selectorList: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let parenDepth = 0;
  let bracketDepth = 0;

  for (let i = 0; i < selectorList.length; i++) {
    const ch = selectorList[i];
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);

    if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      if (buf.trim()) parts.push(buf.trim());
      buf = '';
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) parts.push(buf.trim());
  return parts;
}

function scopeSelector(rawSel: string, scopeAttr: string, isShadow: boolean): string {
  const sel = rawSel.trim();
  if (!sel) return sel;

  if (isShadow) {
    if (/^(html|body|:root)$/i.test(sel)) {
      return ':host';
    }
    return sel
      .replace(/(^|[\s,>+~])(html|body)(?=[\s,>+~:#.[]|$)/gi, '$1:host')
      .replace(/:root\b/g, ':host');
  }

  // Remap root/html/body to module container (including html.dark / body.loaded modifiers)
  if (/^(html|body|:root|\*)$/i.test(sel)) {
    return sel === '*' ? `${scopeAttr}, ${scopeAttr} *` : scopeAttr;
  }

  if (/^(html|body|:root)(?=[\s,>+~:#.[]|$)/i.test(sel)) {
    return sel.replace(/^(html|body|:root)/i, scopeAttr);
  }

  if (sel.startsWith(scopeAttr)) {
    return sel;
  }

  return `${scopeAttr} ${sel}`;
}

export function scopeCss(css = '', modId: string, isShadow = false): string {
  const cleaned = String(css || '').trim();
  if (!cleaned) return '';

  const scopeAttr = `[data-mod="${modId}"]`;
  const keyframeMap = new Map<string, string>();
  const prefix = `m_${modId.replace(/[^a-zA-Z0-9_]/g, '_')}_`;

  // First pass: collect @keyframes names so animation references can be prefixed
  const kfRegex = /@(?:-webkit-)?keyframes\s+([a-zA-Z0-9_-]+)/g;
  let kfMatch: RegExpExecArray | null;
  while ((kfMatch = kfRegex.exec(stripCssComments(cleaned))) !== null) {
    const orig = kfMatch[1];
    if (!isShadow && !keyframeMap.has(orig)) {
      keyframeMap.set(orig, `${prefix}${orig}`);
    }
  }

  const escapeRegExp = (str: string): string =>
    str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  const renameAnimationsInBody = (body: string): string => {
    if (keyframeMap.size === 0) return body;
    let out = body;
    keyframeMap.forEach((scopedName, origName) => {
      const safeName = escapeRegExp(origName);
      const re = new RegExp(
        `(animation(?:-name)?\\s*:[^;]*?(?:^|[\\s,:]))${safeName}(?=$|[\\s,;])`,
        'gi'
      );
      out = out.replace(re, `$1${scopedName}`);
    });
    return out;
  };

  const processBlocks = (input: string, indent = ''): string => {
    const blocks = splitTopLevelBlocks(input);
    return blocks
      .map(({ selector, body }) => {
        // @keyframes
        if (/^@(?:-webkit-)?keyframes\s+/i.test(selector)) {
          if (isShadow) {
            return `${indent}${selector} {\n${indent}  ${body}\n${indent}}`;
          }
          const renamed = selector.replace(
            /(@(?:-webkit-)?keyframes\s+)([a-zA-Z0-9_-]+)/i,
            (_, pre: string, name: string) => `${pre}${keyframeMap.get(name) || name}`
          );
          return `${indent}${renamed} {\n${indent}  ${body}\n${indent}}`;
        }

        // Nested at-rules (@media, @supports, @container)
        if (/^@(media|supports|container|layer)\b/i.test(selector)) {
          const inner = processBlocks(body, `${indent}  `);
          return `${indent}${selector} {\n${inner}\n${indent}}`;
        }

        // Other at-rules (@font-face, etc.)
        if (selector.startsWith('@')) {
          return `${indent}${selector} {\n${indent}  ${body}\n${indent}}`;
        }

        const scopedSelectors = splitSelectors(selector)
          .map((s) => scopeSelector(s, scopeAttr, isShadow))
          .join(', ');

        return `${indent}${scopedSelectors} { ${renameAnimationsInBody(body)} }`;
      })
      .join('\n');
  };

  return processBlocks(cleaned);
}

/**
 * Extracts raw class names and IDs from CSS for cross-module collision analysis.
 */
export function extractCssSelectors(css = ''): { classes: string[]; ids: string[] } {
  const classes = new Set<string>();
  const ids = new Set<string>();
  const blocks = splitTopLevelBlocks(stripCssComments(css));

  const walk = (list: Array<{ selector: string; body: string }>) => {
    for (const { selector, body } of list) {
      if (/^@(media|supports|container|layer)\b/i.test(selector)) {
        walk(splitTopLevelBlocks(body));
        continue;
      }
      if (selector.startsWith('@')) continue;

      const cleanSelector = selector.replace(/\[[^\]]*\]/g, '');
      let m: RegExpExecArray | null;
      const clsRe = /\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g;
      while ((m = clsRe.exec(cleanSelector)) !== null) classes.add(m[1]);
      const idRe = /#([a-zA-Z_-][a-zA-Z0-9_-]*)/g;
      while ((m = idRe.exec(cleanSelector)) !== null) ids.add(m[1]);
    }
  };

  walk(blocks);
  return {
    classes: Array.from(classes),
    ids: Array.from(ids),
  };
}
