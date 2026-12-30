import { GitHubRepo, GitHubTreeFile, RepoSearchResult } from '../types/module';

const SEARCH_CACHE_KEY = 'mf_gh_search_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 10; // 10 min

interface CacheEntry<T> {
  ts: number;
  data: T;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();

function readCache<T>(key: string): T | null {
  const mem = memoryCache.get(key);
  if (mem && Date.now() - mem.ts < CACHE_TTL_MS) {
    return mem.data as T;
  }
  try {
    const raw = sessionStorage.getItem(`${SEARCH_CACHE_KEY}_${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (Date.now() - parsed.ts < CACHE_TTL_MS) {
      memoryCache.set(key, parsed);
      return parsed.data;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCache<T>(key: string, data: T): void {
  const entry: CacheEntry<T> = { ts: Date.now(), data };
  memoryCache.set(key, entry);
  try {
    sessionStorage.setItem(`${SEARCH_CACHE_KEY}_${key}`, JSON.stringify(entry));
  } catch {
    // ignore quota errors
  }
}

/**
 * Unified multilingual query translator (Korean + Chinese + Japanese -> English GitHub keywords).
 * Fixes the duplicate function override bug in the original HTML app.
 */
export function translateSearchQuery(rawQuery = ''): {
  apiQuery: string;
  label: string;
  translated: boolean;
} {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) return { apiQuery: '', label: '', translated: false };

  const dict: Array<{ re: RegExp; en: string }> = [
    { re: /스톱워치|초시계|秒表|碼表|ストップウォッチ/g, en: 'stopwatch' },
    { re: /타이머|카운트다운|뽀모도로|포모도로|计时器|計時器|倒计时|倒計時|タイマー/g, en: 'timer countdown' },
    { re: /카운터|계수기|计数器|計數器|カウンター/g, en: 'counter' },
    { re: /투두|할\s*일|체크리스트|待办|待辦|清单|清單/g, en: 'todo list' },
    { re: /계산기|计算器|計算器|電卓/g, en: 'calculator' },
    { re: /컬러\s*피커|색상\s*선택기|팔레트|取色器|颜色选择器|顏色選擇器/g, en: 'color picker' },
    { re: /마크다운|에디터|编辑器|編輯器/g, en: 'markdown editor' },
    { re: /달력|캘린더|日历|日曆|カレンダー/g, en: 'calendar' },
    { re: /시계|디지털\s*시계|时钟|時鐘|時計/g, en: 'clock' },
    { re: /차트|그래프|图表|圖表/g, en: 'chart' },
    { re: /퀴즈|测验|測驗/g, en: 'quiz' },
    { re: /메모|노트|笔记|筆記|备忘录|備忘錄/g, en: 'notes' },
    { re: /단위\s*변환|변환기|转换器|轉換器/g, en: 'converter' },
    { re: /모달|팝업|弹窗|彈窗/g, en: 'modal' },
    { re: /슬라이더|캐러셀|轮播|輪播/g, en: 'slider carousel' },
    { re: /토스트|알림|提示|通知/g, en: 'toast notification' },
    { re: /날씨|天气|天氣|天気/g, en: 'weather' },
    { re: /암호|비밀번호|패스워드|密码|密碼/g, en: 'password generator' },
    { re: /QR|큐알/gi, en: 'qr code' },
    { re: /게임|테트리스|스네이크|游戏|遊戲/g, en: 'mini game' },
    { re: /바닐라\s*js|자바스크립트|웹\s*컴포넌트|위젯|단일\s*html|原生\s*js|组件|組件|小工具/gi, en: 'vanilla js' },
  ];

  let converted = trimmed;
  let matchedAny = false;
  for (const entry of dict) {
    if (entry.re.test(converted)) {
      matchedAny = true;
      converted = converted.replace(entry.re, ` ${entry.en} `);
    }
  }

  const asciiOnly = converted
    .replace(/[가-힣ㄱ-ㅎㅏ-ㅣ\u4e00-\u9fff\u3040-\u30ff]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const apiQuery = asciiOnly || (matchedAny ? 'vanilla js widget' : trimmed);
  const changed = apiQuery.toLowerCase() !== trimmed.toLowerCase();
  return {
    apiQuery,
    label: changed ? `"${trimmed}" → "${apiQuery}"` : `"${trimmed}"`,
    translated: changed,
  };
}

export function translateRepoDescriptionToKo(desc: string | null): string {
  const text = String(desc || '').trim();
  if (!text) return '설명이 등록되지 않은 저장소입니다.';
  if (/[가-힣]/.test(text) && !/[\u4e00-\u9fff]/.test(text)) {
    return text;
  }

  const phraseMap: Array<[RegExp, string]> = [
    [/\bstopwatch\b|秒表|碼表/gi, '스톱워치'],
    [/\bcountdown\b|倒计时|倒計時/gi, '카운트다운'],
    [/\bpomodoro\b|番茄钟/gi, '포모도로'],
    [/\btimer\b|计时器|計時器/gi, '타이머'],
    [/\bcounter\b|计数器|計數器/gi, '카운터'],
    [/\btodo\s*list\b|\btodo\b|待办事项|待辦事項|待办|待辦/gi, '할 일 목록'],
    [/\bcalculator\b|计算器|計算器/gi, '계산기'],
    [/\bcolor\s*picker\b|取色器|颜色选择器|顏色選擇器/gi, '컬러 피커'],
    [/\bmarkdown\b/gi, '마크다운'],
    [/\beditor\b|编辑器|編輯器/gi, '에디터'],
    [/\bcalendar\b|日历|日曆/gi, '달력'],
    [/\bclock\b|时钟|時鐘/gi, '시계'],
    [/\bchart\b|图表|圖表/gi, '차트'],
    [/\bwidget\b|小工具|挂件/gi, '위젯'],
    [/\bcomponent\b|组件|組件/gi, '컴포넌트'],
    [/\blightweight\b|轻量级|輕量級|轻量/gi, '경량'],
    [/\bsimple\b|简单|簡單/gi, '간단한'],
    [/\bvanilla\s*js\b|\bvanilla\s*javascript\b|原生\s*js/gi, '순수 JS'],
    [/\bjavascript\b/gi, '자바스크립트'],
    [/\bresponsive\b|响应式|響應式/gi, '반응형'],
    [/\bdark\s*mode\b|暗黑模式|深色模式/gi, '다크모드'],
    [/\bgenerator\b|生成器/gi, '생성기'],
    [/\bconverter\b|转换器|轉換器/gi, '변환기'],
  ];

  let out = text;
  for (const [re, ko] of phraseMap) {
    out = out.replace(re, ko);
  }
  return out;
}

function scoreRepository(repo: GitHubRepo): { score: number; reasons: string[] } {
  let score = 50;
  const reasons: string[] = [];
  const desc = (repo.description || '').toLowerCase();
  const name = repo.full_name.toLowerCase();
  const topics = (repo.topics || []).join(' ').toLowerCase();
  const hay = `${name} ${desc} ${topics}`;

  if (/vanilla|no-dep|zero-dep|single[- ]file|pure js|html5/.test(hay)) {
    score += 20;
    reasons.push('순수 JS/경량');
  }
  if (/react|vue|angular|svelte|next\.js|nuxt|webpack|vite/.test(hay)) {
    score -= 18;
    reasons.push('프레임워크 의존 주의');
  }
  if (repo.size > 0 && repo.size <= 500) {
    score += 12;
    reasons.push('소형 저장소');
  } else if (repo.size > 5000) {
    score -= 8;
  }

  const lic = repo.license?.spdx_id;
  if (lic && ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'Unlicense'].includes(lic)) {
    score += 10;
    reasons.push(`${lic} 허용 라이선스`);
  }

  if (repo.stargazers_count >= 100) score += 8;
  else if (repo.stargazers_count >= 20) score += 4;

  const clamped = Math.max(10, Math.min(99, score));
  return { score: clamped, reasons };
}

export interface SearchFilterOptions {
  sort: 'stars' | 'updated' | 'best';
  licenseFilter: 'all' | 'MIT' | 'Apache-2.0' | 'BSD-3-Clause';
  vanillaOnly: boolean;
}

export async function searchGitHubRepos(
  rawKeyword: string,
  filters: SearchFilterOptions
): Promise<{
  results: RepoSearchResult[];
  queryLabel: string;
  fromCache: boolean;
}> {
  const translated = translateSearchQuery(rawKeyword);
  if (!translated.apiQuery) {
    return { results: [], queryLabel: '', fromCache: false };
  }

  const parts = [translated.apiQuery];
  if (filters.vanillaOnly) parts.push('vanilla');
  parts.push('language:javascript');
  if (filters.licenseFilter !== 'all') {
    parts.push(`license:${filters.licenseFilter.toLowerCase()}`);
  }
  const fullQ = parts.join(' ');
  const sortParam = filters.sort === 'best' ? '' : `&sort=${filters.sort}&order=desc`;
  const cacheKey = `${fullQ}|${filters.sort}`;
  const cached = readCache<RepoSearchResult[]>(cacheKey);
  if (cached) {
    return { results: cached, queryLabel: translated.label, fromCache: true };
  }

  const apiUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(fullQ)}${sortParam}&per_page=8`;
  const res = await fetch(apiUrl, {
    headers: { Accept: 'application/vnd.github+json' },
  });

  if (!res.ok) {
    if (res.status === 403 || res.status === 429) {
      const resetHeader = res.headers.get('x-ratelimit-reset');
      let waitMsg = '잠시 후 다시 시도해 주세요.';
      if (resetHeader) {
        const secs = Math.max(1, Math.round(Number(resetHeader) - Date.now() / 1000));
        waitMsg = `약 ${secs}초 후 초기화됩니다.`;
      }
      throw new Error(`GitHub API 요청 한도에 도달했습니다 (${waitMsg}).`);
    }
    throw new Error(`GitHub 검색 실패 (HTTP ${res.status})`);
  }

  const data = (await res.json()) as { items?: GitHubRepo[] };
  const items = Array.isArray(data.items) ? data.items : [];

  const results: RepoSearchResult[] = items
    .map((repo) => {
      const lic =
        repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
          ? repo.license.spdx_id
          : 'UNKNOWN';
      const scored = scoreRepository(repo);
      return {
        repo,
        translatedDesc: translateRepoDescriptionToKo(repo.description),
        licenseLabel: lic,
        compatibilityScore: scored.score,
        compatibilityReasons: scored.reasons,
      };
    })
    .sort((a, b) => b.compatibilityScore - a.compatibilityScore);

  writeCache(cacheKey, results);
  return { results, queryLabel: translated.label, fromCache: false };
}

function getDirPath(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? '' : filePath.slice(0, idx);
}

/**
 * Fetches repo file tree and groups JS/HTML/CSS files with auto-detected companion files
 * so importing a widget pulls its matching styles and markup together.
 */
export async function fetchRepoFiles(repo: GitHubRepo): Promise<GitHubTreeFile[]> {
  const branch = repo.default_branch || 'main';
  const cacheKey = `tree_${repo.full_name}_${branch}`;
  const cached = readCache<GitHubTreeFile[]>(cacheKey);
  if (cached) return cached;

  const treeUrl = `https://api.github.com/repos/${repo.full_name}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
  const res = await fetch(treeUrl, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!res.ok) {
    throw new Error(`저장소 파일 목록 조회 실패 (HTTP ${res.status})`);
  }

  const data = (await res.json()) as {
    tree?: Array<{ path: string; type: string; size?: number }>;
  };
  const blobs = (Array.isArray(data.tree) ? data.tree : []).filter(
    (item) =>
      item.type === 'blob' &&
      /\.(html?|js|css)$/i.test(item.path) &&
      !/(node_modules\/|dist\/|build\/|test\/|spec\/|__tests__\/|\.min\.(js|css)$|webpack\.|vite\.config|babel\.|eslint|jest\.|postcss\.|tailwind\.config)/i.test(
        item.path
      )
  );

  const cssByDir = new Map<string, string[]>();
  const htmlByDir = new Map<string, string[]>();
  blobs.forEach((b) => {
    const dir = getDirPath(b.path);
    if (/\.css$/i.test(b.path)) {
      const arr = cssByDir.get(dir) || [];
      arr.push(b.path);
      cssByDir.set(dir, arr);
    } else if (/\.html?$/i.test(b.path)) {
      const arr = htmlByDir.get(dir) || [];
      arr.push(b.path);
      htmlByDir.set(dir, arr);
    }
  });

  const files: GitHubTreeFile[] = blobs
    .map((b) => {
      const kind: 'html' | 'js' | 'css' = /\.html?$/i.test(b.path)
        ? 'html'
        : /\.css$/i.test(b.path)
          ? 'css'
          : 'js';
      const dir = getDirPath(b.path);
      const size = b.size || 0;
      let score = kind === 'html' ? 95 : kind === 'js' ? 80 : 60;
      if (/^index\.html$/i.test(b.path)) score += 15;
      if (/(main|app|script|widget|index)\.js$/i.test(b.path)) score += 10;
      if (!dir) score += 8;
      if (size > 0 && size <= 30000) score += 5;
      if (size > 150000) score -= 25;

      return {
        path: b.path,
        size,
        type: 'blob' as const,
        kind,
        companionCss: kind === 'js' ? (cssByDir.get(dir) || []).slice(0, 2) : undefined,
        companionHtml: kind === 'js' ? (htmlByDir.get(dir) || []).slice(0, 1) : undefined,
        score,
      };
    })
    .filter((f) => f.kind !== 'css')
    .sort((a, b) => b.score - a.score || a.size - b.size)
    .slice(0, 18);

  writeCache(cacheKey, files);
  return files;
}

/**
 * Normalizes any GitHub URL (raw, blob, jsdelivr) into raw fetch URLs + CDN fallback.
 */
export function normalizeSourceUrls(inputUrl = ''): {
  primaryUrl: string;
  fallbackUrl: string | null;
  fileName: string;
} {
  const t = inputUrl.trim();
  const blobMatch = t.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i);
  if (blobMatch) {
    const [, user, repo, branch, filePath] = blobMatch;
    return {
      primaryUrl: `https://raw.githubusercontent.com/${user}/${repo}/${branch}/${filePath}`,
      fallbackUrl: `https://cdn.jsdelivr.net/gh/${user}/${repo}@${branch}/${filePath}`,
      fileName: filePath.split('/').pop() || 'module',
    };
  }

  const rawMatch = t.match(
    /^https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/i
  );
  if (rawMatch) {
    const [, user, repo, branch, filePath] = rawMatch;
    return {
      primaryUrl: t,
      fallbackUrl: `https://cdn.jsdelivr.net/gh/${user}/${repo}@${branch}/${filePath}`,
      fileName: filePath.split('/').pop() || 'module',
    };
  }

  let fileName = 'module';
  try {
    fileName = new URL(t).pathname.split('/').filter(Boolean).pop() || 'module';
  } catch {
    fileName = 'module';
  }

  return {
    primaryUrl: t,
    fallbackUrl: null,
    fileName,
  };
}

export async function fetchTextWithFallback(
  url: string
): Promise<{ text: string; resolvedUrl: string }> {
  const { primaryUrl, fallbackUrl } = normalizeSourceUrls(url);
  try {
    const res = await fetch(primaryUrl, { cache: 'no-store' });
    if (res.ok) {
      return { text: await res.text(), resolvedUrl: primaryUrl };
    }
    throw new Error(`HTTP ${res.status}`);
  } catch (primaryErr) {
    if (fallbackUrl) {
      const fbRes = await fetch(fallbackUrl, { cache: 'no-store' });
      if (fbRes.ok) {
        return { text: await fbRes.text(), resolvedUrl: fallbackUrl };
      }
    }
    throw primaryErr instanceof Error ? primaryErr : new Error('파일을 가져올 수 없습니다.');
  }
}

export function buildRawUrl(repoFullName: string, branch: string, filePath: string): string {
  return `https://raw.githubusercontent.com/${repoFullName}/${branch}/${filePath}`;
}
