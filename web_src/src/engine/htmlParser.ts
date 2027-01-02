export interface ParsedHtmlModule {
  title: string;
  html: string;
  css: string;
  js: string;
  externalStylesheets: string[];
  externalScripts: string[];
}

/**
 * Parses a standalone HTML file (from GitHub, file upload, or paste) into
 * clean { html, css, js, externalDeps } parts so it can be merged seamlessly.
 */
export function parseHtmlIntoModule(rawHtml = ''): ParsedHtmlModule {
  const src = String(rawHtml || '');
  const externalStylesheets: string[] = [];
  const externalScripts: string[] = [];

  if (typeof DOMParser !== 'undefined') {
    const parser = new DOMParser();
    const doc = parser.parseFromString(src, 'text/html');

    const title = doc.title?.trim() || '';

    // Collect CSS from <style> tags and external <link rel="stylesheet">
    const cssParts: string[] = [];
    doc.querySelectorAll('style').forEach((styleEl) => {
      if (styleEl.textContent?.trim()) {
        cssParts.push(styleEl.textContent.trim());
      }
      styleEl.remove();
    });

    doc.querySelectorAll('link[rel~="stylesheet"]').forEach((linkEl) => {
      const href = linkEl.getAttribute('href');
      if (href) externalStylesheets.push(href);
      linkEl.remove();
    });

    // Collect JS from inline <script> tags and external <script src="...">
    const jsParts: string[] = [];
    doc.querySelectorAll('script').forEach((scriptEl) => {
      const srcAttr = scriptEl.getAttribute('src');
      const typeAttr = (scriptEl.getAttribute('type') || '').toLowerCase();
      if (srcAttr) {
        externalScripts.push(srcAttr);
      } else if (
        !typeAttr ||
        typeAttr === 'text/javascript' ||
        typeAttr === 'application/javascript' ||
        typeAttr === 'module'
      ) {
        const text = scriptEl.textContent?.trim();
        if (text) jsParts.push(text);
      }
      scriptEl.remove();
    });

    const bodyHtml = (doc.body?.innerHTML || '').trim();

    return {
      title,
      html: bodyHtml,
      css: cssParts.join('\n\n'),
      js: jsParts.join('\n\n'),
      externalStylesheets,
      externalScripts,
    };
  }

  // Regex fallback if DOMParser unavailable
  const titleMatch = src.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const styles = Array.from(src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)).map((m) =>
    m[1].trim()
  );
  const scripts = Array.from(
    src.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)
  ).map((m) => m[1].trim());
  const bodyMatch = src.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const bodyHtml = (bodyMatch ? bodyMatch[1] : src)
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .trim();

  return {
    title: titleMatch ? titleMatch[1].trim() : '',
    html: bodyHtml,
    css: styles.join('\n\n'),
    js: scripts.join('\n\n'),
    externalStylesheets,
    externalScripts,
  };
}
