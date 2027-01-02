import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  History,
  Wand2,
  Languages,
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
  translateTextOnlineToKo,
} from '../services/githubService';
import {
  detectEsmSyntax,
  detectExternalDependencies,
  detectGlobalEventHooks,
  wrapEsmForInlineScript,
} from '../engine/domScoper';
import { parseHtmlIntoModule } from '../engine/htmlParser';
import { formatBytes } from '../engine/merger';

import { analyzeFeatureIntent } from '../services/intentSearch';

interface SearchPanelProps {
  wrapEsmDefault: boolean;
  currentModuleCount?: number;
  maxModules?: number;
  onAddModule: (mod: ModuleItem, autoCheck?: boolean) => void;
  onAddModules: (mods: ModuleItem[], autoCheck?: boolean) => number;
  onApplyPreset: (modules: ModuleItem[], layout: OutputLayout, title: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const QUICK_QUERIES = [
  { label: '25분 집중 타이머', query: '25분 집중하고 쉬는 시간 알려주는 타이머' },
  { label: '할 일 체크리스트', query: '할 일 목록 추가하고 완료 체크하는 기능' },
  { label: '비밀번호 생성기', query: '안전한 비밀번호 랜덤으로 만들어주는 도구' },
  { label: '글자 수 계산기', query: '글자 수랑 단어 수 세주는 도구' },
  { label: '더치페이 계산', query: '몇 명이서 금액 나눠내는 더치페이 계산기' },
  { label: 'D-Day 계산기', query: '시험이나 목표일까지 남은 날 계산' },
  { label: 'QR 코드', query: 'QR 코드 만들어주는 도구' },
  { label: '그림판 캔버스', query: '그림 그리는 화이트보드 캔버스' },
];

const HISTORY_STORAGE_KEY = 'mf_search_history_v1';

function loadSearchHistory(): string[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}

type SourceTab = 'github' | 'library' | 'direct';

export default function SearchPanel({
  wrapEsmDefault,
  currentModuleCount = 0,
  maxModules = 12,
  onAddModule,
  onAddModules,
  onApplyPreset,
  onNotify,
}: SearchPanelProps) {
  const remainingSlots = Math.max(0, maxModules - currentModuleCount);
  const [tab, setTab] = useState<SourceTab>('github');

  // GitHub search state
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<SearchFilterOptions>({
    sort: 'stars',
    licenseFilter: 'all',
    vanillaOnly: false,
    includeChinese: true,
  });
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [showOriginalDesc, setShowOriginalDesc] = useState(false);
  const [searchStatus, setSearchStatus] = useState('');
  const [searchError, setSearchError] = useState('');
  const [results, setResults] = useState<RepoSearchResult[]>([]);
  const [lastSearchQuery, setLastSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [resultFilter, setResultFilter] = useState('');
  const [localSort, setLocalSort] = useState<'compat' | 'stars' | 'updated'>('compat');
  const [libraryFilter, setLibraryFilter] = useState('');
  const [searchHistory, setSearchHistory] = useState<string[]>(() => loadSearchHistory());
  const searchAbortRef = useRef<AbortController | null>(null);
  const resultsRef = useRef<RepoSearchResult[]>([]);
  const uidCounterRef = useRef(0);

  useEffect(() => {
    resultsRef.current = results;
  }, [results]);

  const intentAnalysis = useMemo(() => analyzeFeatureIntent(query), [query]);

  const visibleResults = useMemo(() => {
    const q = resultFilter.trim().toLowerCase();
    const filtered = q
      ? results.filter((item) => {
          const hay = `${item.repo.full_name} ${item.repo.description || ''} ${item.translatedDesc} ${(item.repo.topics || []).join(' ')} ${item.licenseLabel}`.toLowerCase();
          return hay.includes(q);
        })
      : results;

    return [...filtered].sort((a, b) => {
      if (localSort === 'stars') return b.repo.stargazers_count - a.repo.stargazers_count;
      if (localSort === 'updated') {
        return new Date(b.repo.updated_at).getTime() - new Date(a.repo.updated_at).getTime();
      }
      return (
        b.compatibilityScore - a.compatibilityScore ||
        b.repo.stargazers_count - a.repo.stargazers_count
      );
    });
  }, [results, resultFilter, localSort]);

  const filteredBuiltins = useMemo(() => {
    const q = libraryFilter.trim().toLowerCase();
    if (!q) return BUILTIN_TEMPLATES;
    return BUILTIN_TEMPLATES.filter((tpl) =>
      `${tpl.name} ${tpl.category} ${tpl.description} ${tpl.license}`.toLowerCase().includes(q)
    );
  }, [libraryFilter]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  const pushSearchHistory = (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setSearchHistory((prev) => {
      const next = [clean, ...prev.filter((item) => item !== clean)].slice(0, 6);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  };

  // File tree state
  const [selectedRepo, setSelectedRepo] = useState<{
    repo: GitHubRepo;
    license: string;
  } | null>(null);
  const [files, setFiles] = useState<GitHubTreeFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [includeCompanions, setIncludeCompanions] = useState(true);
  const [addingPath, setAddingPath] = useState<string | null>(null);
  const [addingBatch, setAddingBatch] = useState(false);
  const [selectedFilePaths, setSelectedFilePaths] = useState<string[]>([]);
  const [selectedBuiltinKeys, setSelectedBuiltinKeys] = useState<string[]>([]);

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
    uidCounterRef.current += 1;
    const uid = `mod_${params.sourceKind}_${Date.now().toString(36).slice(-4)}${uidCounterRef.current.toString(36)}`;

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
      setSearchError('원하는 기능 설명(예: "비밀번호 랜덤 생성기")이나 키워드를 입력해 주세요.');
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    pushSearchHistory(targetQ);
    setSearching(true);
    setLoadingMore(false);
    setSearchError('');
    setSelectedRepo(null);
    setFiles([]);
    setSelectedFilePaths([]);
    setPreviewFile(null);
    setResultFilter('');
    setPage(1);
    setLastSearchQuery(targetQ);
    setSearchStatus('설명에서 핵심 기능을 분석해 GitHub 저장소를 넓게 찾고 있습니다...');
    try {
      const res = await searchGitHubRepos(targetQ, filters, controller.signal, 1);
      if (controller.signal.aborted) return;
      setResults(res.results);
      setTotalCount(res.totalCount);
      setHasMore(res.hasMore);
      setPage(res.page);
      if (res.results.length === 0) {
        setSearchStatus(
          `${res.queryLabel} 검색 결과가 없습니다. 위의 추천 내장 위젯을 바로 쓰거나 다른 표현으로 검색해 보세요.`
        );
      } else {
        const totalLabel =
          res.totalCount > res.results.length
            ? `총 ${res.totalCount.toLocaleString()}건 중 ${res.results.length}건 표시`
            : `${res.results.length}건`;
        const zhNote =
          res.chineseCount && res.chineseCount > 0
            ? ` · 중국어 저장소 ${res.chineseCount}건 포함`
            : '';
        setSearchStatus(
          `${res.queryLabel} · ${totalLabel}${zhNote}${res.fromCache ? ' (캐시됨)' : ''}${res.relaxedFallback ? ' · 자동 확장 검색' : ''}`
        );
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setSearchError(err instanceof Error ? err.message : '검색 중 오류가 발생했습니다.');
      setSearchStatus('');
    } finally {
      if (searchAbortRef.current === controller) {
        setSearching(false);
      }
    }
  };

  const handleLoadMore = async () => {
    if (!lastSearchQuery || loadingMore || !hasMore) return;
    const nextPage = page + 1;
    setLoadingMore(true);
    setSearchError('');
    try {
      const res = await searchGitHubRepos(lastSearchQuery, filters, undefined, nextPage);
      const prev = resultsRef.current;
      const seen = new Set(prev.map((item) => item.repo.id));
      const extra = res.results.filter((item) => !seen.has(item.repo.id));
      const combined = [...prev, ...extra];
      resultsRef.current = combined;
      setResults(combined);
      setSearchStatus(
        `${res.queryLabel} · 총 ${Math.max(res.totalCount, combined.length).toLocaleString()}건 중 ${combined.length}건 표시${res.fromCache ? ' (캐시됨)' : ''}`
      );
      setPage(nextPage);
      setTotalCount((p) => Math.max(p, res.totalCount));
      setHasMore(res.hasMore);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : '추가 결과 로딩 중 오류가 발생했습니다.');
    } finally {
      setLoadingMore(false);
    }
  };

  const handleTranslateVisible = async () => {
    if (translating || visibleResults.length === 0) return;
    const targets = visibleResults
      .filter((item) => item.repo.description && item.descLang !== 'ko')
      .slice(0, 12);
    if (targets.length === 0) {
      onNotify('번역할 외국어 설명이 없습니다.', 'info');
      return;
    }
    setTranslating(true);
    setShowOriginalDesc(false);
    try {
      const updates = new Map<number, string>();
      await Promise.all(
        targets.map(async (item) => {
          const text = item.repo.description || '';
          const ko = await translateTextOnlineToKo(text);
          if (ko) updates.set(item.repo.id, ko);
        })
      );
      if (updates.size > 0) {
        setResults((prev) =>
          prev.map((item) => {
            const ko = updates.get(item.repo.id);
            return ko ? { ...item, translatedDesc: ko } : item;
          })
        );
        onNotify(`상위 ${updates.size}건 설명을 한글로 번역했습니다.`, 'success');
      }
    } finally {
      setTranslating(false);
    }
  };

  const handleAddMatchedBuiltins = (keys: string[]) => {
    const mods = keys
      .map((key) => instantiateTemplate(key, 'builtin'))
      .filter((m): m is ModuleItem => m !== null);
    if (mods.length === 0) return;
    const added = onAddModules(mods, true);
    if (added > 0) {
      onNotify(`추천 내장 위젯 ${added}개를 한 번에 추가했습니다.`, 'success');
    }
  };

  const handleOpenRepo = async (item: RepoSearchResult) => {
    setSelectedRepo({ repo: item.repo, license: item.licenseLabel });
    setFiles([]);
    setSelectedFilePaths([]);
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

  const fetchRepoFileAsModule = async (
    repo: GitHubRepo,
    license: string,
    file: GitHubTreeFile
  ): Promise<{ mod: ModuleItem; companionCount: number }> => {
    const branch = repo.default_branch || 'main';
    const rawUrl = buildRawUrl(repo.full_name, branch, file.path);
    const { text, resolvedUrl } = await fetchTextWithFallback(rawUrl);
    const baseName =
      file.path.split('/').pop()?.replace(/\.(html?|js|css)$/i, '') ||
      repo.full_name.split('/')[1] ||
      'gh-mod';

    if (file.kind === 'html') {
      const parsed = parseHtmlIntoModule(text);
      let mergedCss = parsed.css;
      let companionCount = 0;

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
              buildRawUrl(repo.full_name, branch, relPath)
            );
            mergedCss += `\n\n/* ${relPath} */\n${cssRes.text}`;
            companionCount++;
          } catch {
            // ignore optional stylesheet fetch failure
          }
        }
      }

      const mod = buildModuleFromContent({
        name: parsed.title || baseName,
        url: resolvedUrl,
        license,
        sourceKind: 'github',
        html: parsed.html,
        css: mergedCss.trim(),
        js: parsed.js,
        notes: `단일 HTML에서 자동 분리됨 (${file.path})`,
      });
      return { mod, companionCount };
    }

    let companionCssText = '';
    let companionHtmlText = '';
    const notes: string[] = [];

    if (includeCompanions && file.companionCss?.length) {
      for (const cssPath of file.companionCss) {
        try {
          const res = await fetchTextWithFallback(
            buildRawUrl(repo.full_name, branch, cssPath)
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
          buildRawUrl(repo.full_name, branch, file.companionHtml[0])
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
      license,
      sourceKind: 'github',
      html: companionHtmlText,
      css: companionCssText.trim(),
      js: text,
      notes: notes.join(' · ') || undefined,
    });
    return { mod, companionCount: notes.length };
  };

  const handleAddRepoFile = async (file: GitHubTreeFile) => {
    if (!selectedRepo) return;
    setAddingPath(file.path);
    try {
      const { mod, companionCount } = await fetchRepoFileAsModule(
        selectedRepo.repo,
        selectedRepo.license,
        file
      );
      const added = onAddModules([mod], true);
      if (added > 0) {
        onNotify(
          `'${mod.name}' 추가 완료${companionCount ? ` (연결 파일 ${companionCount}건 병합)` : ''}`,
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

  const toggleFilePath = (path: string) => {
    setSelectedFilePaths((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]
    );
  };

  const allFilesSelected =
    files.length > 0 && selectedFilePaths.length === files.length;

  const toggleAllFiles = () => {
    if (allFilesSelected) {
      setSelectedFilePaths([]);
    } else {
      setSelectedFilePaths(files.map((f) => f.path));
    }
  };

  const handleAddSelectedRepoFiles = async () => {
    if (!selectedRepo || selectedFilePaths.length === 0 || addingBatch) return;
    if (remainingSlots <= 0) {
      onNotify(`최대 ${maxModules}개 모듈까지 조합할 수 있습니다.`, 'error');
      return;
    }
    const targets = files.filter((f) => selectedFilePaths.includes(f.path));
    if (targets.length === 0) return;

    const cappedTargets = targets.slice(0, remainingSlots);
    setAddingBatch(true);
    try {
      const settled = await Promise.allSettled(
        cappedTargets.map((file) =>
          fetchRepoFileAsModule(selectedRepo.repo, selectedRepo.license, file)
        )
      );
      const loadedMods: ModuleItem[] = [];
      let failCount = 0;
      settled.forEach((res) => {
        if (res.status === 'fulfilled') {
          loadedMods.push(res.value.mod);
        } else {
          failCount++;
        }
      });
      const added = onAddModules(loadedMods, true);
      setSelectedFilePaths([]);
      if (added > 0) {
        const extraNote =
          failCount > 0 ? ` · 실패 ${failCount}건` : '';
        const capNote =
          cappedTargets.length < targets.length
            ? ` (남은 자리 ${remainingSlots}개만 처리)`
            : '';
        onNotify(
          `선택한 소스 ${added}개를 일괄 추가하고 자동 검증했습니다${extraNote}${capNote}.`,
          failCount > 0 ? 'info' : 'success'
        );
      } else if (failCount > 0) {
        onNotify(`선택한 ${failCount}개 파일을 모두 불러오지 못했습니다.`, 'error');
      }
    } finally {
      setAddingBatch(false);
    }
  };

  const toggleBuiltinKey = (key: string) => {
    setSelectedBuiltinKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const allVisibleBuiltinsSelected =
    filteredBuiltins.length > 0 &&
    filteredBuiltins.every((tpl) => selectedBuiltinKeys.includes(tpl.key));

  const toggleAllVisibleBuiltins = () => {
    const visibleKeys = filteredBuiltins.map((tpl) => tpl.key);
    if (allVisibleBuiltinsSelected) {
      setSelectedBuiltinKeys((prev) => prev.filter((k) => !visibleKeys.includes(k)));
    } else {
      setSelectedBuiltinKeys((prev) => Array.from(new Set([...prev, ...visibleKeys])));
    }
  };

  const handleAddSelectedBuiltins = () => {
    if (selectedBuiltinKeys.length === 0) return;
    const mods = selectedBuiltinKeys
      .map((key) => instantiateTemplate(key, 'builtin'))
      .filter((m): m is ModuleItem => m !== null);
    if (mods.length === 0) return;
    const added = onAddModules(mods, true);
    setSelectedBuiltinKeys([]);
    if (added > 0) {
      onNotify(`선택한 내장 위젯 ${added}개를 일괄 추가했습니다.`, 'success');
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
    const fileList = Array.from(e.target.files || []);
    if (fileList.length === 0) return;
    try {
      const parsedMods: ModuleItem[] = [];
      let failCount = 0;
      const settled = await Promise.allSettled(
        fileList.map(async (file) => {
          const text = await file.text();
          const baseName = file.name.replace(/\.(html?|js|css)$/i, '');
          if (/\.html?$/i.test(file.name) || /<!doctype html|<html\b/i.test(text)) {
            const parsed = parseHtmlIntoModule(text);
            return buildModuleFromContent({
              name: parsed.title || baseName,
              url: `local://${file.name}`,
              license: 'LOCAL',
              sourceKind: 'file',
              html: parsed.html,
              css: parsed.css,
              js: parsed.js,
            });
          }
          if (/\.css$/i.test(file.name)) {
            return buildModuleFromContent({
              name: baseName,
              url: `local://${file.name}`,
              license: 'LOCAL',
              sourceKind: 'file',
              html: '',
              css: text,
              js: '',
            });
          }
          return buildModuleFromContent({
            name: baseName,
            url: `local://${file.name}`,
            license: 'LOCAL',
            sourceKind: 'file',
            html: '',
            css: '',
            js: text,
          });
        })
      );
      settled.forEach((res) => {
        if (res.status === 'fulfilled') parsedMods.push(res.value);
        else failCount++;
      });
      const added = onAddModules(parsedMods, true);
      if (added > 0) {
        const msg =
          fileList.length === 1
            ? `로컬 파일 '${fileList[0].name}' 추가 완료`
            : `로컬 파일 ${added}개를 일괄 추가했습니다${failCount > 0 ? ` (실패 ${failCount}건)` : ''}`;
        onNotify(msg, failCount > 0 ? 'info' : 'success');
      } else if (failCount > 0) {
        onNotify('파일을 읽지 못했습니다.', 'error');
      }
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
            키워드는 물론 “비밀번호 랜덤 생성”, “타이머랑 할일 같이”처럼 원하는 기능을 문장으로 설명해도 코드를 찾아줍니다.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {(
            [
              { id: 'github', label: '검색 · 기능 찾기' },
              { id: 'library', label: `내장 (${BUILTIN_TEMPLATES.length})` },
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

      {/* TAB 1: GitHub Search + Natural-Language Intent Engine */}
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
                placeholder="원하는 기능을 설명하거나 키워드 입력 (예: 25분 집중 타이머랑 메모장)"
                className="w-full pl-9 pr-8 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="검색어 지우기"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={searching}
              onClick={() => handleSearch()}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              코드 찾기
            </button>
          </div>

          {/* Instant Natural-Language Intent Recommendations */}
          {query.trim().length >= 2 && intentAnalysis.summary && (
            <div className="p-3 rounded-lg border border-indigo-200 dark:border-indigo-900/70 bg-indigo-50/50 dark:bg-indigo-950/30 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-900 dark:text-indigo-200">
                  <Wand2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{intentAnalysis.summary}</span>
                </div>
                {intentAnalysis.matchedBuiltins.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAddMatchedBuiltins(
                        intentAnalysis.matchedBuiltins.map((b) => b.key)
                      )
                    }
                    className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                  >
                    추천 위젯 {intentAnalysis.matchedBuiltins.length}개 한 번에 추가
                  </button>
                )}
              </div>

              {intentAnalysis.matchedBuiltins.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {intentAnalysis.matchedBuiltins.map((b) => (
                    <div
                      key={b.key}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {b.label}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {b.reason}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddMatchedBuiltins([b.key])}
                        className="px-2 py-1 rounded bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        바로 추가
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {intentAnalysis.matchedPresets.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {intentAnalysis.matchedPresets.map((p) => {
                    const preset = CURATED_PRESETS.find((cp) => cp.id === p.presetId);
                    if (!preset) return null;
                    return (
                      <button
                        key={p.presetId}
                        type="button"
                        onClick={() => {
                          const mods = preset.moduleKeys
                            .map((k) => instantiateTemplate(k, 'builtin'))
                            .filter((m): m is ModuleItem => m !== null);
                          onApplyPreset(mods, preset.layout, preset.title);
                        }}
                        className="px-2.5 py-1 rounded-md border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-900/40 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 cursor-pointer"
                      >
                        추천 프리셋 적용: {preset.title}
                      </button>
                    );
                  })}
                </div>
              )}

              {intentAnalysis.githubQueryCandidates.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                  <span className="shrink-0">GitHub 추천 검색어:</span>
                  {intentAnalysis.githubQueryCandidates.map((cand) => (
                    <button
                      key={cand}
                      type="button"
                      onClick={() => handleSearch(cand)}
                      className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-indigo-500 text-slate-700 dark:text-slate-200 font-mono cursor-pointer"
                    >
                      {cand}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Recent Search History */}
          {searchHistory.length > 0 && !query && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <History className="w-3 h-3 shrink-0" />
              <span className="shrink-0">최근 검색:</span>
              {searchHistory.map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => {
                    setQuery(item);
                    handleSearch(item);
                  }}
                  className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 max-w-[180px] truncate cursor-pointer"
                >
                  {item}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setSearchHistory([]);
                  try {
                    localStorage.removeItem(HISTORY_STORAGE_KEY);
                  } catch {
                    // ignore
                  }
                }}
                className="ml-auto text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                기록 삭제
              </button>
            </div>
          )}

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
              <label
                title="한국어로 검색할 때 영어와 중국어(간체) 저장소를 함께 찾아 합칩니다."
                className="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap"
              >
                <input
                  type="checkbox"
                  checked={filters.includeChinese}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, includeChinese: e.target.checked }))
                  }
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                영어+중국어 검색
              </label>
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
            <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex flex-col gap-1.5">
              <span>{searchError}</span>
              <button
                type="button"
                onClick={() => setTab('library')}
                className="self-start text-[11px] font-semibold underline underline-offset-2 cursor-pointer"
              >
                요청 한도 중에는 오프라인 내장 위젯({BUILTIN_TEMPLATES.length}종) 바로 쓰기 →
              </button>
            </div>
          )}

          {searchStatus && !searchError && (
            <div className="text-xs text-slate-500 dark:text-slate-400">{searchStatus}</div>
          )}

          {/* Client-side Filter & Instant Sort Bar for Loaded Results */}
          {results.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <input
                type="text"
                value={resultFilter}
                onChange={(e) => setResultFilter(e.target.value)}
                placeholder="찾은 결과 안에서 키워드 거르기..."
                className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                disabled={translating}
                onClick={handleTranslateVisible}
                title="상위 12건의 영어·중국어 설명을 온라인 정밀 번역기로 한글 변환 (캐시 저장)"
                className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 text-[11px] font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                {translating ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Languages className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                )}
                정밀 번역
              </button>
              <button
                type="button"
                onClick={() => setShowOriginalDesc((v) => !v)}
                className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap cursor-pointer"
              >
                {showOriginalDesc ? '한글 보기' : '원문 보기'}
              </button>
              <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md shrink-0">
                {(
                  [
                    { id: 'compat', label: '호환도순' },
                    { id: 'stars', label: '별점순' },
                    { id: 'updated', label: '최신순' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setLocalSort(s.id)}
                    className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                      localSort === s.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Repo Results Grid */}
          {visibleResults.length > 0 && (
            <div className="flex flex-col gap-2.5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[460px] overflow-y-auto custom-scroll pr-1">
                {visibleResults.map((item) => {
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
                        title={
                          showOriginalDesc
                            ? item.translatedDesc
                            : item.repo.description || ''
                        }
                      >
                        {showOriginalDesc
                          ? item.repo.description || '설명이 등록되지 않은 저장소입니다.'
                          : item.translatedDesc}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-auto pt-1">
                        <span>★ {item.repo.stargazers_count.toLocaleString()}</span>
                        {item.matchedLang && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{item.matchedLang}</span>
                          </>
                        )}
                        {item.repo.language && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{item.repo.language}</span>
                          </>
                        )}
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

              {hasMore && !resultFilter.trim() && (
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={handleLoadMore}
                  className="w-full py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  {loadingMore ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  결과 더 불러오기 (현재 {results.length}건 / 전체 {totalCount.toLocaleString()}건)
                </button>
              )}
            </div>
          )}

          {results.length > 0 && visibleResults.length === 0 && (
            <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
              &quot;{resultFilter}&quot; 조건과 일치하는 항목이 없습니다. 필터를 지워 전체 {results.length}건을 확인하세요.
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
                      setSelectedFilePaths([]);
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
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={allFilesSelected}
                        onChange={toggleAllFiles}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>
                        {allFilesSelected ? '선택 해제' : '전체 선택'} ({selectedFilePaths.length}/{files.length})
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        · 남은 자리 {remainingSlots}개
                      </span>
                    </label>
                    <button
                      type="button"
                      disabled={selectedFilePaths.length === 0 || addingBatch || remainingSlots <= 0}
                      onClick={handleAddSelectedRepoFiles}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      {addingBatch ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      {selectedFilePaths.length > 0
                        ? `선택한 ${selectedFilePaths.length}개 파일 일괄 추가`
                        : '선택 소스 일괄 추가'}
                    </button>
                  </div>

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-[260px] overflow-y-auto custom-scroll">
                    {files.map((file) => {
                      const checked = selectedFilePaths.includes(file.path);
                      return (
                        <div
                          key={file.path}
                          className={`flex items-center justify-between gap-2 px-3 py-2 transition-colors ${
                            checked
                              ? 'bg-indigo-50/60 dark:bg-indigo-950/30'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleFilePath(file.path)}
                              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                            />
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
                          </label>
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
                              disabled={addingPath === file.path || addingBatch}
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
                      );
                    })}
                  </div>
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

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                오프라인 검증 위젯 ({filteredBuiltins.length}/{BUILTIN_TEMPLATES.length}종)
              </div>
              <input
                type="text"
                value={libraryFilter}
                onChange={(e) => setLibraryFilter(e.target.value)}
                placeholder="위젯 이름·기능 검색..."
                className="w-48 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none focus:border-indigo-500"
              />
            </div>

            {filteredBuiltins.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allVisibleBuiltinsSelected}
                    onChange={toggleAllVisibleBuiltins}
                    className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span>
                    {allVisibleBuiltinsSelected ? '선택 해제' : '전체 선택'} ({selectedBuiltinKeys.length}개 선택됨)
                  </span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    · 남은 자리 {remainingSlots}개
                  </span>
                </label>
                <button
                  type="button"
                  disabled={selectedBuiltinKeys.length === 0 || remainingSlots <= 0}
                  onClick={handleAddSelectedBuiltins}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {selectedBuiltinKeys.length > 0
                    ? `선택한 ${selectedBuiltinKeys.length}개 위젯 일괄 추가`
                    : '선택 위젯 일괄 추가'}
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {filteredBuiltins.map((tpl) => {
                const checked = selectedBuiltinKeys.includes(tpl.key);
                return (
                  <div
                    key={tpl.key}
                    className={`flex items-center justify-between gap-2.5 p-2.5 rounded-lg border transition-colors ${
                      checked
                        ? 'border-indigo-400 bg-indigo-50/50 dark:border-indigo-600 dark:bg-indigo-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleBuiltinKey(tpl.key)}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {tpl.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {tpl.category} · {tpl.license}
                        </div>
                      </div>
                    </label>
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
                );
              })}
            </div>
            {filteredBuiltins.length === 0 && (
              <div className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                검색 조건에 맞는 내장 위젯이 없습니다.
              </div>
            )}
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
              로컬 파일 직접 불러오기 (.html, .js, .css · 복수 선택 가능)
            </span>
            <label className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              파일 선택 (복수)
              <input
                type="file"
                multiple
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
