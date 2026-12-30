import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Moon, Sun, Download, FolderArchive, FileCode2, ChevronDown, Loader2 } from 'lucide-react';
import {
  MergeOptions,
  ModuleItem,
  ModuleRuntimeStatus,
  OutputLayout,
  RuntimeEventPayload,
  SavedState,
} from './types/module';
import { DEFAULT_OPTIONS, getInitialSampleModules } from './data/builtinLibrary';
import {
  detectEsmSyntax,
  detectExternalDependencies,
  detectGlobalEventHooks,
} from './engine/domScoper';
import { analyzeModules, autoOptimizeCombination } from './engine/analyzer';
import {
  buildMergedSingleHtml,
  formatBytes,
  shareOrDownloadHtml,
} from './engine/merger';
import {
  downloadStudioArtifact,
  exportCombinationGitHubZip,
} from './engine/zipExporter';
import SearchPanel from './components/SearchPanel';
import ModuleQueue from './components/ModuleQueue';
import OutputWorkbench from './components/OutputWorkbench';

const STORAGE_KEY = 'module_merger_studio_v2';
const LEGACY_STORAGE_KEY = 'html_merger_state_v1';
const MAX_MODULES = 12;

function hydrateModule(raw: Partial<ModuleItem>, idx: number): ModuleItem {
  const js = typeof raw.js === 'string' ? raw.js : '';
  const css = typeof raw.css === 'string' ? raw.css : '';
  const html = typeof raw.html === 'string' ? raw.html : '';
  const originalJs = typeof raw.originalJs === 'string' ? raw.originalJs : js;
  const originalCss = typeof raw.originalCss === 'string' ? raw.originalCss : css;
  const originalHtml = typeof raw.originalHtml === 'string' ? raw.originalHtml : html;
  const esmDetected =
    typeof raw.esmDetected === 'boolean'
      ? raw.esmDetected
      : detectEsmSyntax(originalJs).isEsm;

  return {
    id: (raw.id && String(raw.id).trim()) || `mod_imp_${idx + 1}_${Date.now().toString(36)}`,
    name: String(raw.name || `모듈 ${idx + 1}`).trim(),
    url: String(raw.url || 'imported://local-json').trim(),
    license: String(raw.license || 'UNKNOWN').trim(),
    sourceKind: raw.sourceKind || 'github',
    enabled: raw.enabled !== false,
    html,
    css,
    js,
    originalHtml,
    originalCss,
    originalJs,
    esmDetected,
    esmWrapped: Boolean(raw.esmWrapped),
    esmWarning: typeof raw.esmWarning === 'string' ? raw.esmWarning : '',
    globalEventWarnings: detectGlobalEventHooks(js),
    externalDeps: detectExternalDependencies(`${html}\n${css}\n${js}`),
    notes: raw.notes,
  };
}

function loadInitialState(): { modules: ModuleItem[]; options: MergeOptions; savedAt: number | null } {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedState>;
      if (parsed && Array.isArray(parsed.modules) && parsed.modules.length > 0) {
        const hydrated = parsed.modules
          .slice(0, MAX_MODULES)
          .map((m, idx) => hydrateModule(m, idx));
        return {
          modules: hydrated,
          options: { ...DEFAULT_OPTIONS, ...(parsed.options || {}) },
          savedAt: parsed.savedAt || Date.now(),
        };
      }
    }
  } catch {
    // ignore corrupt storage
  }
  return {
    modules: getInitialSampleModules(),
    options: { ...DEFAULT_OPTIONS },
    savedAt: null,
  };
}

export default function App() {
  const initial = useMemo(() => loadInitialState(), []);
  const [modules, setModules] = useState<ModuleItem[]>(initial.modules);
  const [options, setOptions] = useState<MergeOptions>(initial.options);
  const [savedAt, setSavedAt] = useState<number | null>(initial.savedAt);
  const [savedSize, setSavedSize] = useState<number>(0);

  const [previewKey, setPreviewKey] = useState<number>(1);
  const [runtimeMap, setRuntimeMap] = useState<Record<string, ModuleRuntimeStatus>>({});
  const [runtimeErrors, setRuntimeErrors] = useState<
    Array<{ modId: string; name: string; message: string; stack?: string }>
  >([]);
  const [fixLog, setFixLog] = useState<string[]>([]);
  const [resetConfirmOpen, setResetConfirmOpen] = useState<boolean>(false);
  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const [toast, setToast] = useState<{ msg: string; tone: 'info' | 'success' | 'error' } | null>(
    null
  );
  const toastTimerRef = useRef<number | null>(null);
  const modulesRef = useRef<ModuleItem[]>(modules);
  const optionsRef = useRef<MergeOptions>(options);

  useEffect(() => {
    modulesRef.current = modules;
  }, [modules]);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  const notify = useCallback(
    (msg: string, tone: 'info' | 'success' | 'error' = 'info') => {
      setToast({ msg, tone });
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
    },
    []
  );

  // Sync dark mode class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', options.dark);
  }, [options.dark]);

  // Debounced snapshot of modules/options so typing inside editors stays 60fps smooth
  const [debouncedState, setDebouncedState] = useState<{
    modules: ModuleItem[];
    options: MergeOptions;
  }>({ modules: initial.modules, options: initial.options });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedState({ modules, options });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [modules, options]);

  // Debounced persist to localStorage (avoids synchronous disk write on every keystroke)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const now = Date.now();
        const payload: SavedState = {
          version: 2,
          savedAt: now,
          modules,
          options,
        };
        const serialized = JSON.stringify(payload);
        localStorage.setItem(STORAGE_KEY, serialized);
        setSavedAt(now);
        setSavedSize(new Blob([serialized]).size);
      } catch {
        // ignore storage quota errors
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [modules, options]);

  // Memoized static analysis & generated HTML output (computed from debounced snapshot)
  const issues = useMemo(
    () => analyzeModules(debouncedState.modules, debouncedState.options),
    [debouncedState.modules, debouncedState.options]
  );

  const mergedHtml = useMemo(
    () => buildMergedSingleHtml(debouncedState.modules, debouncedState.options),
    [debouncedState.modules, debouncedState.options]
  );

  // Reset runtime telemetry whenever preview reloads
  const resetRuntimeStatus = useCallback(() => {
    setRuntimeErrors([]);
    const nextMap: Record<string, ModuleRuntimeStatus> = {};
    modules
      .filter((m) => m.enabled)
      .forEach((m) => {
        nextMap[m.id] = {
          modId: m.id,
          name: m.name,
          status: 'pending',
          renderedBytes: 0,
          childCount: 0,
          durationMs: 0,
          errors: [],
        };
      });
    setRuntimeMap(nextMap);
    setPreviewKey((k) => k + 1);
  }, [modules]);

  // Listen to postMessage events from sandboxed preview iframe
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as RuntimeEventPayload | undefined;
      if (!data || !data.type) return;

      if (data.type === 'MERGE_MODULE_OK') {
        setRuntimeMap((prev) => ({
          ...prev,
          [data.modId]: {
            modId: data.modId,
            name: data.name,
            status: 'ok',
            renderedBytes: data.renderedBytes || 0,
            childCount: data.childCount || 0,
            durationMs: data.durationMs || 0,
            errors: [],
          },
        }));
      } else if (data.type === 'MERGE_RUNTIME_ERROR') {
        const message = data.message || '알 수 없는 런타임 오류';
        setRuntimeErrors((prev) => {
          // Deduplicate identical errors within same preview run
          if (
            prev.some((e) => e.modId === data.modId && e.message === message)
          ) {
            return prev;
          }
          return [
            ...prev,
            {
              modId: data.modId,
              name: data.name || data.modId,
              message,
              stack: data.stack,
            },
          ];
        });
        if (data.modId && data.modId !== 'window' && data.modId !== 'promise') {
          setRuntimeMap((prev) => ({
            ...prev,
            [data.modId]: {
              modId: data.modId,
              name: data.name || data.modId,
              status: 'error',
              renderedBytes: prev[data.modId]?.renderedBytes || 0,
              childCount: prev[data.modId]?.childCount || 0,
              durationMs: prev[data.modId]?.durationMs || 0,
              errors: [...(prev[data.modId]?.errors || []), message],
            },
          }));
        }
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Re-initialize pending runtime map when active modules or merge options change
  useEffect(() => {
    setRuntimeErrors([]);
    const nextMap: Record<string, ModuleRuntimeStatus> = {};
    modules
      .filter((m) => m.enabled)
      .forEach((m) => {
        nextMap[m.id] = {
          modId: m.id,
          name: m.name,
          status: 'pending',
          renderedBytes: 0,
          childCount: 0,
          durationMs: 0,
          errors: [],
        };
      });
    setRuntimeMap(nextMap);
  }, [modules, options]);

  const handleUpdateOptions = useCallback((patch: Partial<MergeOptions>) => {
    setOptions((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleUpdateModule = useCallback(
    (id: string, patch: Partial<ModuleItem>) => {
      setModules((prev) =>
        prev.map((m) => {
          if (m.id !== id) return m;
          const next = { ...m, ...patch };
          if (patch.js !== undefined) {
            next.globalEventWarnings = detectGlobalEventHooks(next.js);
            next.esmDetected = detectEsmSyntax(next.originalJs).isEsm;
          }
          if (
            patch.html !== undefined ||
            patch.css !== undefined ||
            patch.js !== undefined
          ) {
            next.externalDeps = detectExternalDependencies(
              `${next.html}\n${next.css}\n${next.js}`
            );
          }
          return next;
        })
      );
    },
    []
  );

  const handleAddModule = useCallback(
    (mod: ModuleItem, autoCheck = false) => {
      const currentModules = modulesRef.current;
      const currentOptions = optionsRef.current;
      if (currentModules.length >= MAX_MODULES) {
        notify(`최대 ${MAX_MODULES}개 모듈까지 조합할 수 있습니다.`, 'error');
        return;
      }
      const nextList = [...currentModules, mod];
      if (autoCheck) {
        const opt = autoOptimizeCombination(nextList, currentOptions);
        setModules(opt.modules);
        setFixLog(opt.fixLog);
        if (
          opt.options.isolation !== currentOptions.isolation ||
          opt.options.allowDocumentFallback !== currentOptions.allowDocumentFallback ||
          opt.options.autoRunReadyHooks !== currentOptions.autoRunReadyHooks
        ) {
          setOptions(opt.options);
        }
      } else {
        setModules(nextList);
      }
      setPreviewKey((k) => k + 1);
    },
    [notify]
  );

  const handleApplyPreset = useCallback(
    (presetModules: ModuleItem[], layout: OutputLayout, title: string) => {
      setModules(presetModules);
      setOptions((prev) => ({ ...prev, layout, appTitle: title }));
      setFixLog([`'${title}' 프리셋(${presetModules.length}개 모듈)이 적용되었습니다.`]);
      setPreviewKey((k) => k + 1);
      notify(`'${title}' 프리셋을 불러왔습니다.`, 'success');
    },
    [notify]
  );

  const handleMoveModule = useCallback((index: number, delta: number) => {
    setModules((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = prev.slice();
      const [picked] = copy.splice(index, 1);
      copy.splice(target, 0, picked);
      return copy;
    });
  }, []);

  const handleDuplicateModule = useCallback(
    (index: number) => {
      setModules((prev) => {
        if (prev.length >= MAX_MODULES) {
          notify(`최대 ${MAX_MODULES}개까지 추가할 수 있습니다.`, 'error');
          return prev;
        }
        const src = prev[index];
        if (!src) return prev;
        const copy: ModuleItem = {
          ...src,
          id: `${src.id}_copy_${Date.now().toString(36).slice(-3)}`,
          name: `${src.name} 사본`,
        };
        const next = prev.slice();
        next.splice(index + 1, 0, copy);
        return next;
      });
    },
    [notify]
  );

  const handleRemoveModule = useCallback(
    (id: string) => {
      setModules((prev) => prev.filter((m) => m.id !== id));
      notify('모듈을 제거했습니다.', 'info');
    },
    [notify]
  );

  const handleRunAutoFix = useCallback(() => {
    const result = autoOptimizeCombination(modules, options);
    setModules(result.modules);
    setOptions(result.options);
    setFixLog(result.fixLog);
    resetRuntimeStatus();
    notify('자동 최적화 및 실시간 검증을 완료했습니다.', 'success');
  }, [modules, options, resetRuntimeStatus, notify]);

  const handleCopySource = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(mergedHtml);
      notify('단일 HTML 소스가 클립보드에 복사되었습니다.', 'success');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = mergedHtml;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      notify('단일 HTML 소스가 복사되었습니다.', 'success');
    }
  }, [mergedHtml, notify]);

  const handleSaveHtml = useCallback(async () => {
    setExportMenuOpen(false);
    const res = await shareOrDownloadHtml(mergedHtml, options.appTitle);
    if (res === 'shared') {
      notify('공유/저장 시트를 열었습니다.', 'success');
    } else if (res === 'downloaded') {
      notify('단일 HTML 파일 다운로드를 시작했습니다.', 'success');
    } else {
      notify('저장을 취소했습니다.', 'info');
    }
  }, [mergedHtml, options.appTitle, notify]);

  const handleExportComboZip = useCallback(async () => {
    setExportMenuOpen(false);
    setDownloadingKey('combo-zip');
    try {
      const fileName = await exportCombinationGitHubZip(modules, options, mergedHtml);
      notify(`병합 조합 ZIP 생성 완료: ${fileName}`, 'success');
    } catch (err) {
      notify(
        err instanceof Error ? `ZIP 생성 실패: ${err.message}` : 'ZIP 생성 실패',
        'error'
      );
    } finally {
      setDownloadingKey(null);
    }
  }, [modules, options, mergedHtml, notify]);

  const handleDownloadStudio = useCallback(
    async (kind: 'single-html' | 'github-zip') => {
      setExportMenuOpen(false);
      setDownloadingKey(kind);
      try {
        const fileName = await downloadStudioArtifact(kind);
        notify(`다운로드 시작: ${fileName}`, 'success');
      } catch (err) {
        if (err instanceof Error && err.message === 'CANCELLED') {
          notify('다운로드를 취소했습니다.', 'info');
        } else {
          notify(
            err instanceof Error ? err.message : '파일 다운로드에 실패했습니다.',
            'error'
          );
        }
      } finally {
        setDownloadingKey(null);
      }
    },
    [notify]
  );

  // Close export dropdown on outside click
  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [exportMenuOpen]);

  const handleExportJson = useCallback(() => {
    const payload = {
      version: 2,
      exportedAt: new Date().toISOString(),
      modules,
      options,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `module-combo-${Date.now().toString(36)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify(`구성 백업 완료 (${modules.length}개 모듈)`, 'success');
  }, [modules, options, notify]);

  const handleImportJson = useCallback(
    async (file: File) => {
      try {
        const parsed = JSON.parse(await file.text()) as
          | Partial<SavedState>
          | Partial<ModuleItem>[];
        const rawList = Array.isArray(parsed) ? parsed : parsed?.modules;
        if (!Array.isArray(rawList) || rawList.length === 0) {
          throw new Error('유효한 모듈 배열이 없습니다.');
        }
        const hydrated = rawList
          .slice(0, MAX_MODULES)
          .map((m, idx) => hydrateModule(m, idx));
        setModules(hydrated);
        if (!Array.isArray(parsed) && parsed.options) {
          setOptions((prev) => ({ ...prev, ...parsed.options }));
        }
        setFixLog([`JSON에서 ${hydrated.length}개 모듈을 복원했습니다.`]);
        setPreviewKey((k) => k + 1);
        notify(`JSON 복원 완료 (${hydrated.length}개 모듈)`, 'success');
      } catch (err) {
        notify(
          err instanceof Error ? `복원 실패: ${err.message}` : 'JSON 복원 실패',
          'error'
        );
      }
    },
    [notify]
  );

  const performReset = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LEGACY_STORAGE_KEY);
    setModules(getInitialSampleModules());
    setOptions({ ...DEFAULT_OPTIONS });
    setFixLog(['기본 샘플 구성으로 초기화되었습니다.']);
    setResetConfirmOpen(false);
    setPreviewKey((k) => k + 1);
    notify('샘플 구성으로 초기화되었습니다.', 'info');
  }, [notify]);

  // Keyboard shortcuts: Ctrl/Cmd+Enter -> Auto optimize, Ctrl/Cmd+S -> Save HTML
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleRunAutoFix();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveHtml();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRunAutoFix, handleSaveHtml]);

  const storageInfo = savedAt
    ? `자동 저장 ${new Date(savedAt).toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
      })} · ${formatBytes(savedSize)}`
    : '저장 기록 없음';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar: Clean 3-Zone Contract */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-[1480px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            ModuleFlow
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
            <a
              href="#search-section"
              className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              소스 검색
            </a>
            <a
              href="#queue-section"
              className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              모듈 조합
            </a>
            <a
              href="#preview-section"
              className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              검증 · 미리보기
            </a>
          </nav>

          <div className="relative shrink-0" ref={exportMenuRef}>
            <button
              type="button"
              onClick={() => setExportMenuOpen((prev) => !prev)}
              aria-expanded={exportMenuOpen}
              className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              내보내기
              <ChevronDown className="w-3.5 h-3.5 opacity-80" />
            </button>

            {exportMenuOpen && (
              <div className="absolute right-0 mt-2 w-64 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-1.5 z-50 flex flex-col gap-0.5">
                <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  이 스튜디오 앱 전체 다운로드
                </div>
                <button
                  type="button"
                  onClick={() => handleDownloadStudio('single-html')}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs flex items-center gap-2.5 cursor-pointer"
                >
                  <FileCode2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      앱 단일 HTML (.html)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      오프라인 단독 실행 파일
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadStudio('github-zip')}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs flex items-center gap-2.5 cursor-pointer"
                >
                  <FolderArchive className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      앱 GitHub ZIP (.zip)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      소스·README·Pages 배포 포함
                    </div>
                  </div>
                </button>

                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  현재 병합 조합 내보내기
                </div>
                <button
                  type="button"
                  onClick={handleSaveHtml}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs flex items-center gap-2.5 cursor-pointer"
                >
                  <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      병합 결과 HTML (.html)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      선택 모듈 통합 단일 파일
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={handleExportComboZip}
                  className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs flex items-center gap-2.5 cursor-pointer"
                >
                  <FolderArchive className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      병합 조합 ZIP (.zip)
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      index.html + 모듈 분리 폴더
                    </div>
                  </div>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main
        id="top"
        className="flex-1 w-full max-w-[1480px] mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5"
      >
        {/* Workspace Title & Utility Row */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              단일 HTML 모듈 병합 스튜디오
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              GitHub 소스를 찾아 자동 스코핑·에러 진단 후 하나의 오프라인 HTML 앱으로 조합합니다.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={downloadingKey === 'single-html'}
              onClick={() => handleDownloadStudio('single-html')}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              {downloadingKey === 'single-html' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileCode2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              )}
              앱 단일 HTML
            </button>
            <button
              type="button"
              disabled={downloadingKey === 'github-zip'}
              onClick={() => handleDownloadStudio('github-zip')}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              {downloadingKey === 'github-zip' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FolderArchive className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              )}
              GitHub ZIP
            </button>
            <button
              type="button"
              onClick={() => handleUpdateOptions({ dark: !options.dark })}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              {options.dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {options.dark ? '라이트 모드' : '다크 모드'}
            </button>
          </div>
        </div>

        {/* Beginner 3-Step Flow Guide */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <a
            href="#search-section"
            className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-400 dark:hover:border-indigo-600 transition-colors"
          >
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              1단계 · 소스 담기
            </span>
            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
              {modules.filter((m) => m.enabled).length}개 사용 중
            </span>
          </a>
          <button
            type="button"
            onClick={handleRunAutoFix}
            className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-400 dark:hover:border-indigo-600 transition-colors text-left cursor-pointer"
          >
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              2단계 · 자동 최적화 · 검사
            </span>
            <span
              className={`tabular-nums font-medium ${
                issues.filter((i) => i.severity === 'error').length + runtimeErrors.length > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {issues.filter((i) => i.severity === 'error').length + runtimeErrors.length > 0
                ? `에러 ${issues.filter((i) => i.severity === 'error').length + runtimeErrors.length}건`
                : '문제 없음'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleSaveHtml}
            className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-500 dark:hover:border-emerald-600 transition-colors text-left cursor-pointer"
          >
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              3단계 · 단일 HTML 저장
            </span>
            <span className="text-slate-500 dark:text-slate-400 tabular-nums">
              {formatBytes(new Blob([mergedHtml]).size)}
            </span>
          </button>
        </div>

        {/* Inline Reset Confirmation Bar */}
        {resetConfirmOpen && (
          <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="font-semibold text-amber-900 dark:text-amber-200">
              샘플 구성으로 초기화하기 전에 현재 조합을 JSON으로 백업할까요?
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  handleExportJson();
                  performReset();
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold cursor-pointer"
              >
                백업 후 초기화
              </button>
              <button
                type="button"
                onClick={performReset}
                className="px-3 py-1.5 rounded-lg border border-amber-400 dark:border-amber-600 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 font-medium cursor-pointer"
              >
                바로 초기화
              </button>
              <button
                type="button"
                onClick={() => setResetConfirmOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 font-medium cursor-pointer"
              >
                취소
              </button>
            </div>
          </div>
        )}

        {/* 2-Column Studio Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Search + Module Queue */}
          <div className="lg:col-span-5 flex flex-col gap-5 min-w-0">
            <section id="search-section" className="scroll-mt-20">
              <SearchPanel
                wrapEsmDefault={options.wrapEsm}
                onAddModule={handleAddModule}
                onApplyPreset={handleApplyPreset}
                onNotify={notify}
              />
            </section>

            <section id="queue-section" className="scroll-mt-20">
              <ModuleQueue
                modules={modules}
                options={options}
                runtimeMap={runtimeMap}
                storageInfo={storageInfo}
                onUpdateOptions={handleUpdateOptions}
                onUpdateModule={handleUpdateModule}
                onMoveModule={handleMoveModule}
                onDuplicateModule={handleDuplicateModule}
                onRemoveModule={handleRemoveModule}
                onExportJson={handleExportJson}
                onImportJson={handleImportJson}
                onRequestReset={() => setResetConfirmOpen(true)}
              />
            </section>
          </div>

          {/* Right Column: Live Workbench (Preview / Diagnostics / Source) */}
          <section
            id="preview-section"
            className="lg:col-span-7 lg:sticky lg:top-[76px] scroll-mt-20 min-w-0"
          >
            <OutputWorkbench
              mergedHtml={mergedHtml}
              previewKey={previewKey}
              issues={issues}
              runtimeMap={runtimeMap}
              runtimeErrors={runtimeErrors}
              fixLog={fixLog}
              onRunAutoFix={handleRunAutoFix}
              onRefreshPreview={resetRuntimeStatus}
              onCopySource={handleCopySource}
              onSaveHtml={handleSaveHtml}
              onExportComboZip={handleExportComboZip}
            />
          </section>
        </div>
      </main>

      {/* Quiet Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg border text-xs font-medium shadow-sm transition-all ${
            toast.tone === 'error'
              ? 'bg-red-600 border-red-700 text-white'
              : toast.tone === 'success'
                ? 'bg-emerald-600 border-emerald-700 text-white'
                : 'bg-slate-900 border-slate-800 text-white dark:bg-slate-100 dark:border-slate-200 dark:text-slate-900'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
