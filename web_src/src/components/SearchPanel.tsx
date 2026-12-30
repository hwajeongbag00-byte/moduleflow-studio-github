import React, { useState } from 'react';
import {
  Search,
  ExternalLink,
  Plus,
  Eye,
  FileCode2,
  FolderOpen,
  Upload,
  Check,
  X,
  ArrowRight,
  Layers,
  Loader2,
} from 'lucide-react';
import {
  GitHubRepo,
  GitHubTreeFile,
  ModuleItem,
  OutputLayout,
  RepoSearchResult,
} from '../types/module';
import {
  BUILTIN_TEMPLATES,
  CURATED_PRESETS,
  instantiateTemplate,
} from '../data/builtinLibrary';
import {
  buildRawUrl,
  fetchRepoFiles,
  fetchTextWithFallback,
  normalizeSourceUrls,
  searchGitHubRepos,
  SearchFilterOptions,
} from '../services/githubService';
import {
  detectEsmSyntax,
  detectExternalDependencies,
  detectGlobalEventHooks,
  wrapEsmForInlineScript,
} from '../engine/domScoper';
import { parseHtmlIntoModule } from '../engine/htmlParser';
import { formatBytes } from '../engine/merger';

interface SearchPanelProps {
  wrapEsmDefault: boolean;
  onAddModule: (mod: ModuleItem, autoCheck?: boolean) => void;
  onApplyPreset: (modules: ModuleItem[], layout: OutputLayout, title: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const QUICK_QUERIES = [
  { label: '스톱워치', query: '스톱워치' },
  { label: '타이머', query: '타이머' },
  { label: '투두 리스트', query: '투두' },
  { label: '계산기', query: '계산기' },
  { label: '컬러 피커', query: '컬러 피커' },
  { label: '달력', query: '달력' },
  { label: '마크다운', query: '마크다운' },
  { label: 'QR 코드', query: 'QR' },
];

type SourceTab = 'github' | 'library' | 'direct';

export default function SearchPanel({
  wrapEsmDefault,
  onAddModule,
  onApplyPreset,
  onNotify,
}: SearchPanelProps) {
  const [tab, setTab] = useState<SourceTab>('github');

  // GitHub search state
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<SearchFilterOptions>({
    sort: 'stars',
    licenseFilter: 'all',
    vanillaOnly: true,
  });
  const [searching, setSearching] = useState(false);
  const [searchStatus, setSearchStatus] = useState('');
  const [searchError, setSearchError] = useState('');
  const [results, setResults] = useState<RepoSearchResult[]>([]);

  // File tree state
  const [selectedRepo, setSelectedRepo] = useState<{
    repo: GitHubRepo;
    license: string;
  } | null>(null);
  const [files, setFiles] = useState<GitHubTreeFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [includeCompanions, setIncludeCompanions] = useState(true);
  const [addingPath, setAddingPath] = useState<string | null>(null);

  // Code preview before adding
  const [previewFile, setPreviewFile] = useState<{
    path: string;
    code: string;
    file: GitHubTreeFile;
  } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Direct URL / Paste / Upload state
  const [directUrl, setDirectUrl] = useState('');
  const [directLicense, setDirectLicense] = useState('MIT');
  const [loadingUrl, setLoadingUrl] = useState(false);
  const [pasteName, setPasteName] = useState('');
  const [pasteMode, setPasteMode] = useState<'html' | 'split'>('html');
  const [pasteHtml, setPasteHtml] = useState('');
  const [pasteCss, setPasteCss] = useState('');
  const [pasteJs, setPasteJs] = useState('');

  const buildModuleFromContent = (params: {
    name: string;
    url: string;
    license: string;
    sourceKind: ModuleItem['sourceKind'];
    html: string;
    css: string;
    js: string;
    notes?: string;
  }): ModuleItem => {
    const esm = detectEsmSyntax(params.js);
    const shouldWrap = esm.isEsm && wrapEsmDefault;
    const finalJs = shouldWrap ? wrapEsmForInlineScript(params.js) : params.js;
    const esmWarning = esm.isEsm
      ? shouldWrap
        ? 'import/export 감지됨 · 자동 감싸기 적용됨'
        : 'import/export 감지됨 · 원본 상태 (감싸기 권장)'
      : '';
    const uid = `mod_${params.sourceKind}_${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 90 + 10)}`;

    return {
      id: uid,
      name: params.name.trim() || 'custom-module',
      url: params.url,
      license: params.license.trim() || 'UNKNOWN',
      sourceKind: params.sourceKind,
      enabled: true,
      html: params.html,
      css: params.css,
      js: finalJs,
      originalHtml: params.html,
      originalCss: params.css,
      originalJs: params.js,
      esmDetected: esm.isEsm,
      esmWrapped: shouldWrap,
      esmWarning,
      globalEventWarnings: detectGlobalEventHooks(finalJs),
      externalDeps: detectExternalDependencies(
        `${params.html}\n${params.css}\n${params.js}`
      ),
      notes: params.notes,
    };
  };

  const handleSearch = async (overrideQuery?: string) => {
    const targetQ = (overrideQuery ?? query).trim();
    if (!targetQ) {
      setSearchError('한글, 중국어, 일본어 또는 영문 키워드를 입력해 주세요.');
      return;
    }
    setSearching(true);
    setSearchError('');
    setSelectedRepo(null);
    setFiles([]);
    setPreviewFile(null);
    setSearchStatus('GitHub 저장소를 검색하고 호환성을 분석 중입니다...');
    try {
      const res = await searchGitHubRepos(targetQ, filters);
      setResults(res.results);
      if (res.results.length === 0) {
        setSearchStatus(`${res.queryLabel} 결과가 없습니다. '순수 JS 우선' 필터를 해제하거나 다른 키워드로 검색해 보세요.`);
      } else {
        setSearchStatus(
          `${res.queryLabel} · 추천 저장소 ${res.results.length}건${res.fromCache ? ' (캐시됨)' : ''}`
        );
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : '검색 중 오류가 발생했습니다.');
      setSearchStatus('');
    } finally {
      setSearching(false);
    }
  };

  const handleOpenRepo = async (item: RepoSearchResult) => {
    setSelectedRepo({ repo: item.repo, license: item.licenseLabel });
    setFiles([]);
    setPreviewFile(null);
    setLoadingFiles(true);
    try {
      const tree = await fetchRepoFiles(item.repo);
      setFiles(tree);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : '파일 목록을 불러오지 못했습니다.',
        'error'
      );
    } finally {
      setLoadingFiles(false);
    }
  };

  const handlePreviewFile = async (file: GitHubTreeFile) => {
    if (!selectedRepo) return;
    setLoadingPreview(true);
    try {
      const rawUrl = buildRawUrl(
        selectedRepo.repo.full_name,
        selectedRepo.repo.default_branch || 'main',
        file.path
      );
      const { text } = await fetchTextWithFallback(rawUrl);
      setPreviewFile({
        path: file.path,
        code: text.slice(0, 12000),
        file,
      });
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : '미리보기 로딩 실패',
        'error'
      );
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleAddRepoFile = async (file: GitHubTreeFile) => {
    if (!selectedRepo) return;
    const branch = selectedRepo.repo.default_branch || 'main';
    const rawUrl = buildRawUrl(selectedRepo.repo.full_name, branch, file.path);
    setAddingPath(file.path);

    try {
      const { text, resolvedUrl } = await fetchTextWithFallback(rawUrl);
      const baseName =
        file.path.split('/').pop()?.replace(/\.(html?|js)$/i, '') ||
        selectedRepo.repo.full_name.split('/')[1] ||
        'gh-mod';

      if (file.kind === 'html') {
        const parsed = parseHtmlIntoModule(text);
        let mergedCss = parsed.css;

        // If the HTML references relative local stylesheets in same directory, try pulling them
        if (includeCompanions && parsed.externalStylesheets.length > 0) {
          const dir = file.path.includes('/')
            ? file.path.slice(0, file.path.lastIndexOf('/'))
            : '';
          for (const href of parsed.externalStylesheets.slice(0, 2)) {
            if (/^https?:\/\//i.test(href)) continue;
            const cleanHref = href.replace(/^\.\//, '');
            const relPath = dir ? `${dir}/${cleanHref}` : cleanHref;
            try {
              const cssRes = await fetchTextWithFallback(
                buildRawUrl(selectedRepo.repo.full_name, branch, relPath)
              );
              mergedCss += `\n\n/* ${relPath} */\n${cssRes.text}`;
            } catch {
              // ignore optional stylesheet fetch failure
            }
          }
        }

        const mod = buildModuleFromContent({
          name: parsed.title || baseName,
          url: resolvedUrl,
          license: selectedRepo.license,
          sourceKind: 'github',
          html: parsed.html,
          css: mergedCss.trim(),
          js: parsed.js,
          notes: `단일 HTML에서 자동 분리됨 (${file.path})`,
        });
        onAddModule(mod, true);
        onNotify(`'${mod.name}' HTML 모듈이 추가되고 검증되었습니다.`, 'success');
      } else {
        let companionCssText = '';
        let companionHtmlText = '';
        const notes: string[] = [];

        if (includeCompanions && file.companionCss?.length) {
          for (const cssPath of file.companionCss) {
            try {
              const res = await fetchTextWithFallback(
                buildRawUrl(selectedRepo.repo.full_name, branch, cssPath)
              );
              companionCssText += `\n\n/* ${cssPath} */\n${res.text}`;
              notes.push(`CSS 연결: ${cssPath}`);
            } catch {
              // ignore
            }
          }
        }

        if (includeCompanions && file.companionHtml?.length) {
          try {
            const res = await fetchTextWithFallback(
              buildRawUrl(selectedRepo.repo.full_name, branch, file.companionHtml[0])
            );
            const parsed = parseHtmlIntoModule(res.text);
            if (parsed.html.trim()) {
              companionHtmlText = parsed.html;
              notes.push(`HTML 마크업 연결: ${file.companionHtml[0]}`);
            }
            if (!companionCssText && parsed.css.trim()) {
              companionCssText = parsed.css;
            }
          } catch {
            // ignore
          }
        }

        const mod = buildModuleFromContent({
          name: baseName,
          url: resolvedUrl,
          license: selectedRepo.license,
          sourceKind: 'github',
          html: companionHtmlText,
          css: companionCssText.trim(),
          js: text,
          notes: notes.join(' · ') || undefined,
        });
        onAddModule(mod, true);
        onNotify(
          `'${mod.name}' 추가 완료${notes.length ? ` (연결 파일 ${notes.length}건 병합)` : ''}`,
          'success'
        );
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? `파일 불러오기 실패: ${err.message}` : '파일 추가 실패',
        'error'
      );
    } finally {
      setAddingPath(null);
    }
  };

  const handleAddDirectUrl = async () => {
    const trimmed = directUrl.trim();
    if (!trimmed) {
      onNotify('가져올 URL을 입력해 주세요.', 'error');
      return;
    }
    setLoadingUrl(true);
    try {
      const { fileName } = normalizeSourceUrls(trimmed);
      const { text, resolvedUrl } = await fetchTextWithFallback(trimmed);
      const isHtml = /\.html?$/i.test(fileName) || /<!doctype html|<html\b/i.test(text);

      if (isHtml) {
        const parsed = parseHtmlIntoModule(text);
        const mod = buildModuleFromContent({
          name: parsed.title || fileName.replace(/\.html?$/i, ''),
          url: resolvedUrl,
          license: directLicense,
          sourceKind: 'url',
          html: parsed.html,
          css: parsed.css,
          js: parsed.js,
          notes: 'URL HTML 자동 분리',
        });
        onAddModule(mod, true);
      } else if (/\.css$/i.test(fileName)) {
        const mod = buildModuleFromContent({
          name: fileName.replace(/\.css$/i, ''),
          url: resolvedUrl,
          license: directLicense,
          sourceKind: 'url',
          html: '',
          css: text,
          js: '',
        });
        onAddModule(mod, true);
      } else {
        const mod = buildModuleFromContent({
          name: fileName.replace(/\.js$/i, ''),
          url: resolvedUrl,
          license: directLicense,
          sourceKind: 'url',
          html: '',
          css: '',
          js: text,
        });
        onAddModule(mod, true);
      }
      setDirectUrl('');
      onNotify(`URL 모듈을 추가하고 검증했습니다.`, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? `URL 가져오기 실패: ${err.message}` : 'URL 가져오기 실패',
        'error'
      );
    } finally {
      setLoadingUrl(false);
    }
  };

  const handleUploadLocalFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const baseName = file.name.replace(/\.(html?|js|css)$/i, '');
      if (/\.html?$/i.test(file.name) || /<!doctype html|<html\b/i.test(text)) {
        const parsed = parseHtmlIntoModule(text);
        onAddModule(
          buildModuleFromContent({
            name: parsed.title || baseName,
            url: `local://${file.name}`,
            license: 'LOCAL',
            sourceKind: 'file',
            html: parsed.html,
            css: parsed.css,
            js: parsed.js,
          }),
          true
        );
      } else if (/\.css$/i.test(file.name)) {
        onAddModule(
          buildModuleFromContent({
            name: baseName,
            url: `local://${file.name}`,
            license: 'LOCAL',
            sourceKind: 'file',
            html: '',
            css: text,
            js: '',
          }),
          true
        );
      } else {
        onAddModule(
          buildModuleFromContent({
            name: baseName,
            url: `local://${file.name}`,
            license: 'LOCAL',
            sourceKind: 'file',
            html: '',
            css: '',
            js: text,
          }),
          true
        );
      }
      onNotify(`로컬 파일 '${file.name}' 추가 완료`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '파일 읽기 실패', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const handleAddPastedCode = () => {
    const name = pasteName.trim() || '직접 입력 모듈';
    if (pasteMode === 'html') {
      if (!pasteHtml.trim()) {
        onNotify('HTML 또는 코드 내용을 입력해 주세요.', 'error');
        return;
      }
      const parsed = parseHtmlIntoModule(pasteHtml);
      onAddModule(
        buildModuleFromContent({
          name: parsed.title || name,
          url: 'local://paste-html',
          license: directLicense || 'CUSTOM',
          sourceKind: 'paste',
          html: parsed.html,
          css: parsed.css,
          js: parsed.js,
        }),
        true
      );
      setPasteHtml('');
    } else {
      if (!pasteHtml.trim() && !pasteCss.trim() && !pasteJs.trim()) {
        onNotify('HTML, CSS, JS 중 하나 이상 입력해 주세요.', 'error');
        return;
      }
      onAddModule(
        buildModuleFromContent({
          name,
          url: 'local://paste-split',
          license: directLicense || 'CUSTOM',
          sourceKind: 'paste',
          html: pasteHtml,
          css: pasteCss,
          js: pasteJs,
        }),
        true
      );
      setPasteHtml('');
      setPasteCss('');
      setPasteJs('');
    }
    setPasteName('');
    onNotify(`'${name}' 모듈이 추가되었습니다.`, 'success');
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            소스 검색 및 추가
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            한글·중국어·영문으로 GitHub를 검색하거나 내장 위젯·URL·로컬 파일을 바로 조합하세요.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(
            [
              { id: 'github', label: 'GitHub 검색' },
              { id: 'library', label: '내장 · 프리셋' },
              { id: 'direct', label: 'URL · 직접 입력' },
            ] as Array<{ id: SourceTab; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: GitHub Search */}
      {tab === 'github' && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSearch();
                  }
                }}
                placeholder="예: 스톱워치, 计时器, calculator, todo list..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
            </div>
            <button
              type="button"
              disabled={searching}
              onClick={() => handleSearch()}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              검색
            </button>
          </div>

          {/* Search Filters + Quick Categories */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_QUERIES.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => {
                    setQuery(chip.query);
                    handleSearch(chip.query);
                  }}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-700 dark:text-slate-300 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={filters.vanillaOnly}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, vanillaOnly: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                순수 JS 우선
              </label>
              <select
                value={filters.sort}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    sort: e.target.value as SearchFilterOptions['sort'],
                  }))
                }
                aria-label="정렬 기준"
                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus:outline-none"
              >
                <option value="stars">별점순</option>
                <option value="updated">최신순</option>
                <option value="best">정확도순</option>
              </select>
              <select
                value={filters.licenseFilter}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    licenseFilter: e.target.value as SearchFilterOptions['licenseFilter'],
                  }))
                }
                aria-label="라이선스 필터"
                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus:outline-none"
              >
                <option value="all">전체 라이선스</option>
                <option value="MIT">MIT</option>
                <option value="Apache-2.0">Apache-2.0</option>
                <option value="BSD-3-Clause">BSD-3-Clause</option>
              </select>
            </div>
          </div>

          {searchError && (
            <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {searchError}
            </div>
          )}

          {searchStatus && !searchError && (
            <div className="text-xs text-slate-500 dark:text-slate-400">{searchStatus}</div>
          )}

          {/* Repo Results Grid */}
          {results.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[300px] overflow-y-auto custom-scroll pr-1">
              {results.map((item) => {
                const isSelected = selectedRepo?.repo.id === item.repo.id;
                const scoreColor =
                  item.compatibilityScore >= 80
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : item.compatibilityScore >= 60
                      ? 'text-indigo-700 dark:text-indigo-400'
                      : 'text-amber-700 dark:text-amber-400';

                return (
                  <button
                    key={item.repo.id}
                    type="button"
                    onClick={() => handleOpenRepo(item)}
                    className={`text-left p-3 rounded-lg border transition-colors flex flex-col gap-1.5 cursor-pointer ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-50/40 dark:bg-indigo-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.repo.full_name}
                      </span>
                      <span className={`text-xs font-semibold tabular-nums shrink-0 ${scoreColor}`}>
                        호환 {item.compatibilityScore}
                      </span>
                    </div>
                    <p
                      className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2"
                      title={item.repo.description || ''}
                    >
                      {item.translatedDesc}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-auto pt-1">
                      <span>★ {item.repo.stargazers_count.toLocaleString()}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.licenseLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes((item.repo.size || 0) * 1024)}</span>
                      {item.compatibilityReasons[0] && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.compatibilityReasons[0]}</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Empty state before search */}
          {results.length === 0 && !searching && !searchError && (
            <div className="py-6 px-4 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
              <span>
                검색어를 입력하거나 위 버튼을 눌러 호환성 높은 GitHub 소스를 찾아보세요.
              </span>
              <button
                type="button"
                onClick={() => setTab('library')}
                className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium cursor-pointer"
              >
                처음이라면 검증된 내장 위젯 · 프리셋부터 시작하기 →
              </button>
            </div>
          )}

          {/* Selected Repo File Tree Picker */}
          {selectedRepo && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FolderOpen className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {selectedRepo.repo.full_name}
                  </span>
                  <a
                    href={selectedRepo.repo.html_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0"
                    title="GitHub에서 열기"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={includeCompanions}
                      onChange={(e) => setIncludeCompanions(e.target.checked)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    연결 CSS/HTML 함께 가져오기
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedRepo(null);
                      setPreviewFile(null);
                    }}
                    className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                    aria-label="파일 탐색기 닫기"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {loadingFiles && (
                <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  HTML/JS/CSS 파일 구조를 분석 중입니다...
                </div>
              )}

              {!loadingFiles && files.length === 0 && (
                <div className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  병합 가능한 HTML 또는 JS 파일을 찾지 못했습니다. 'URL · 직접 입력' 탭을 이용해 보세요.
                </div>
              )}

              {!loadingFiles && files.length > 0 && (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-[240px] overflow-y-auto custom-scroll">
                  {files.map((file) => (
                    <div
                      key={file.path}
                      className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <FileCode2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-mono text-slate-800 dark:text-slate-200 truncate">
                            {file.path}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {file.kind === 'html' ? '단일 HTML' : 'JS 모듈'}
                            <span aria-hidden="true"> · </span>
                            {formatBytes(file.size)}
                            {file.companionCss && file.companionCss.length > 0 && (
                              <>
                                <span aria-hidden="true"> · </span>
                                CSS {file.companionCss.length}개 연결됨
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handlePreviewFile(file)}
                          className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          보기
                        </button>
                        <button
                          type="button"
                          disabled={addingPath === file.path}
                          onClick={() => handleAddRepoFile(file)}
                          className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-medium flex items-center gap-1 cursor-pointer"
                        >
                          {addingPath === file.path ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Plus className="w-3 h-3" />
                          )}
                          추가
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Inline code preview before adding */}
              {(loadingPreview || previewFile) && (
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-medium text-slate-700 dark:text-slate-300 truncate">
                      미리보기: {previewFile?.path || '로딩 중...'}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {previewFile && (
                        <button
                          type="button"
                          onClick={() => {
                            handleAddRepoFile(previewFile.file);
                            setPreviewFile(null);
                          }}
                          className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer"
                        >
                          이 파일 추가
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPreviewFile(null)}
                        className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <pre className="text-[11px] font-mono text-slate-700 dark:text-slate-300 max-h-40 overflow-auto custom-scroll whitespace-pre-wrap break-all">
                    {loadingPreview ? '소스를 불러오는 중...' : previewFile?.code}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Built-in Offline Library & Curated Presets */}
      {tab === 'library' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              추천 조합 프리셋 (원클릭 적용)
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {CURATED_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    const mods = preset.moduleKeys
                      .map((k) => instantiateTemplate(k, 'builtin'))
                      .filter((m): m is ModuleItem => m !== null);
                    onApplyPreset(mods, preset.layout, preset.title);
                  }}
                  className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-indigo-500 bg-slate-50/50 dark:bg-slate-950/40 transition-colors flex flex-col gap-1 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {preset.title}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {preset.description}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              오프라인 검증 위젯 ({BUILTIN_TEMPLATES.length}종)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {BUILTIN_TEMPLATES.map((tpl) => (
                <div
                  key={tpl.key}
                  className="flex items-center justify-between gap-2.5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {tpl.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {tpl.category} · {tpl.license}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const mod = instantiateTemplate(tpl.key, 'builtin');
                      if (mod) {
                        onAddModule(mod, true);
                        onNotify(`'${tpl.name}' 위젯이 추가되었습니다.`, 'success');
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    + 추가
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Direct URL / Local Upload / Paste Code */}
      {tab === 'direct' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              GitHub Raw / Blob URL 또는 단일 HTML/JS/CSS 주소
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={directUrl}
                onChange={(e) => setDirectUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAddDirectUrl();
                }}
                placeholder="https://github.com/user/repo/blob/main/index.html"
                className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
              <input
                type="text"
                value={directLicense}
                onChange={(e) => setDirectLicense(e.target.value)}
                placeholder="라이선스"
                className="w-24 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none"
              />
              <button
                type="button"
                disabled={loadingUrl}
                onClick={handleAddDirectUrl}
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {loadingUrl ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                가져오기
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              로컬 파일 직접 불러오기 (.html, .js, .css)
            </span>
            <label className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              파일 선택
              <input
                type="file"
                accept=".html,.htm,.js,.css,text/html,text/javascript,text/css"
                onChange={handleUploadLocalFile}
                className="hidden"
              />
            </label>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                코드 직접 붙여넣기
              </span>
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                <button
                  type="button"
                  onClick={() => setPasteMode('html')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer ${
                    pasteMode === 'html'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  단일 HTML 자동 분리
                </button>
                <button
                  type="button"
                  onClick={() => setPasteMode('split')}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer ${
                    pasteMode === 'split'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  HTML / CSS / JS 분리
                </button>
              </div>
            </div>

            <input
              type="text"
              value={pasteName}
              onChange={(e) => setPasteName(e.target.value)}
              placeholder="모듈 이름 (예: 환율 계산기)"
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none"
            />

            {pasteMode === 'html' ? (
              <textarea
                value={pasteHtml}
                onChange={(e) => setPasteHtml(e.target.value)}
                rows={4}
                placeholder="<style>...</style><div>...</div><script>...</script> 전체 HTML을 붙여넣으세요."
                className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <textarea
                  value={pasteHtml}
                  onChange={(e) => setPasteHtml(e.target.value)}
                  rows={4}
                  placeholder="HTML 마크업"
                  className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs focus:outline-none"
                />
                <textarea
                  value={pasteCss}
                  onChange={(e) => setPasteCss(e.target.value)}
                  rows={4}
                  placeholder="CSS 스타일"
                  className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs focus:outline-none"
                />
                <textarea
                  value={pasteJs}
                  onChange={(e) => setPasteJs(e.target.value)}
                  rows={4}
                  placeholder="JavaScript 코드"
                  className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-xs focus:outline-none"
                />
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleAddPastedCode}
                className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold cursor-pointer"
              >
                모듈로 추가
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
