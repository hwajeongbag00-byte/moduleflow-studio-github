import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Wrench,
  Copy,
  Download,
  RefreshCw,
  Monitor,
  Tablet,
  Smartphone,
  Info,
  FolderArchive,
  Maximize2,
  Minimize2,
  ExternalLink,
  Terminal,
  Trash2,
  Loader2,
} from 'lucide-react';
import {
  ModuleRuntimeStatus,
  OutputTheme,
  PreviewConsoleEntry,
  ValidationIssue,
  ViewportMode,
} from '../types/module';
import { formatBytes } from '../engine/merger';

interface OutputWorkbenchProps {
  mergedHtml: string;
  mergedHtmlBytes?: number;
  previewHtml: string;
  appTitle: string;
  activeModuleCount: number;
  previewKey: number;
  buildNumber: number;
  compiledAt: number;
  needsRecompile: boolean;
  recompiling?: boolean;
  focusTabSignal?: { tab: WorkbenchTab; seq: number } | null;
  outputTheme?: OutputTheme;
  issues: ValidationIssue[];
  runtimeMap: Record<string, ModuleRuntimeStatus>;
  runtimeErrors: Array<{ modId: string; name: string; message: string; stack?: string }>;
  consoleLogs: PreviewConsoleEntry[];
  fixLog: string[];
  onClearConsole: () => void;
  onRunAutoFix: () => void;
  onRefreshPreview: () => void;
  onCopySource: () => void;
  onSaveHtml: () => void;
  onExportComboZip: () => void;
}

type WorkbenchTab = 'preview' | 'diagnostics' | 'source';

function toFileSlug(title: string): string {
  const cleaned = String(title || 'merged-app')
    .trim()
    .replace(/[^a-zA-Z0-9가-힣_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return `${cleaned || 'merged-app'}.html`;
}

function formatLogTime(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export default function OutputWorkbench({
  mergedHtml,
  mergedHtmlBytes,
  previewHtml,
  appTitle,
  activeModuleCount,
  previewKey,
  buildNumber,
  compiledAt,
  needsRecompile,
  recompiling = false,
  focusTabSignal,
  outputTheme = 'light',
  issues,
  runtimeMap,
  runtimeErrors,
  consoleLogs,
  fixLog,
  onClearConsole,
  onRunAutoFix,
  onRefreshPreview,
  onCopySource,
  onSaveHtml,
  onExportComboZip,
}: OutputWorkbenchProps) {
  const [viewTab, setViewTab] = useState<WorkbenchTab>('preview');
  const [viewport, setViewport] = useState<ViewportMode>('desktop');
  const [fullscreen, setFullscreen] = useState(false);
  const [previewMode, setPreviewMode] = useState<'srcdoc' | 'blob'>('srcdoc');
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [blobUrl, setBlobUrl] = useState<string>('');
  const [exportBlobUrl, setExportBlobUrl] = useState<string>('');

  useEffect(() => {
    if (!focusTabSignal) return;
    setViewTab(focusTabSignal.tab);
  }, [focusTabSignal]);

  // Blob URL for in-app preview fallback mode (uses bridged previewHtml)
  useEffect(() => {
    if (previewMode !== 'blob') {
      setBlobUrl('');
      return;
    }
    const blob = new Blob([previewHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    setBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [previewMode, previewHtml]);

  // Blob URL for "새 탭 테스트" (opens exact clean production HTML before exporting)
  useEffect(() => {
    const blob = new Blob([mergedHtml], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    setExportBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [mergedHtml]);

  useEffect(() => {
    if (!fullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen]);

  const staticErrorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const totalErrors = staticErrorCount + runtimeErrors.length;
  const fixableCount = issues.filter((i) => i.autoFixable).length;
  const byteSize = useMemo(
    () => (typeof mergedHtmlBytes === 'number' ? mergedHtmlBytes : new Blob([mergedHtml]).size),
    [mergedHtml, mergedHtmlBytes]
  );

  const runtimeEntries = useMemo(() => Object.values(runtimeMap), [runtimeMap]);
  const okCount = runtimeEntries.filter((r) => r.status === 'ok').length;
  const errCount = runtimeEntries.filter((r) => r.status === 'error').length;
  const pendingCount = runtimeEntries.filter((r) => r.status === 'pending').length;
  const totalRunMs = useMemo(
    () => Math.round(runtimeEntries.reduce((sum, r) => sum + (r.durationMs || 0), 0) * 10) / 10,
    [runtimeEntries]
  );

  const consoleErrorCount = useMemo(
    () => consoleLogs.filter((l) => l.level === 'error').length,
    [consoleLogs]
  );
  const consoleWarnCount = useMemo(
    () => consoleLogs.filter((l) => l.level === 'warn').length,
    [consoleLogs]
  );

  const exportReady =
    !needsRecompile &&
    activeModuleCount > 0 &&
    totalErrors === 0 &&
    pendingCount === 0 &&
    okCount === activeModuleCount;

  const compiledTimeLabel = formatLogTime(compiledAt);

  const iframeMaxWidth =
    viewport === 'mobile'
      ? 'max-w-[390px]'
      : viewport === 'tablet'
        ? 'max-w-[768px]'
        : 'max-w-full';

  const viewportLabel =
    viewport === 'mobile' ? '390px' : viewport === 'tablet' ? '768px' : '100%';

  const previewFileLabel = `file:///${toFileSlug(appTitle)}`;

  const renderBrowserPreview = (isFullscreen: boolean) => (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-slate-900/95 p-3 sm:p-5 flex flex-col gap-2.5'
          : 'flex-1 min-h-[540px] flex flex-col gap-2.5'
      }
    >
      {/* Fullscreen Top Action Row */}
      {isFullscreen && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-white text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold">
              전체 화면 구동 테스트 (Esc 키로 닫기)
            </span>
            <span className="text-slate-300 tabular-nums">
              {errCount > 0
                ? `오류 ${errCount}건`
                : activeModuleCount === 0
                  ? '활성 모듈 없음'
                  : pendingCount > 0
                    ? `구동 확인 중 (${okCount}/${activeModuleCount})`
                    : `정상 구동 ${okCount}/${activeModuleCount} · ${totalRunMs}ms`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'desktop', icon: Monitor, label: '데스크톱' },
                { id: 'tablet', icon: Tablet, label: '태블릿' },
                { id: 'mobile', icon: Smartphone, label: '모바일' },
              ] as const
            ).map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setViewport(id)}
                title={label}
                aria-label={`${label} 화면 보기`}
                className={`p-1.5 rounded-md cursor-pointer transition-colors ${
                  viewport === id
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white/10 text-slate-200 hover:bg-white/20'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
            <button
              type="button"
              onClick={() => setConsoleOpen((o) => !o)}
              className={`px-2.5 py-1.5 rounded-md inline-flex items-center gap-1.5 cursor-pointer tabular-nums ${
                consoleErrorCount > 0
                  ? 'bg-red-600 text-white'
                  : consoleOpen
                    ? 'bg-white text-slate-900'
                    : 'bg-white/10 text-slate-100 hover:bg-white/20'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              콘솔 ({consoleLogs.length})
            </button>
            <button
              type="button"
              onClick={onRefreshPreview}
              title="다시 실행"
              className="p-1.5 rounded-md bg-white/10 text-slate-100 hover:bg-white/20 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              className="px-3 py-1.5 rounded-md bg-white/15 hover:bg-white/25 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              닫기
            </button>
          </div>
        </div>
      )}

      {/* Browser-Frame Test Drive Shell */}
      <div className="flex-1 flex flex-col rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden bg-slate-100 dark:bg-slate-950">
        {/* Simulated Browser Chrome Bar */}
        <div className="px-3 py-2 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-mono text-slate-600 dark:text-slate-300 min-w-0 flex-1 max-w-[360px]">
              <span className="truncate" title={previewFileLabel}>
                {previewFileLabel}
              </span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap hidden sm:inline">
              {viewportLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span
              className={`font-medium tabular-nums whitespace-nowrap ${
                errCount > 0 || runtimeErrors.length > 0
                  ? 'text-red-600 dark:text-red-400'
                  : activeModuleCount === 0
                    ? 'text-slate-500'
                    : pendingCount > 0
                      ? 'text-slate-500 dark:text-slate-400'
                      : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {errCount > 0 || runtimeErrors.length > 0
                ? `구동 오류 ${Math.max(errCount, runtimeErrors.length)}건`
                : activeModuleCount === 0
                  ? '활성 모듈 없음'
                  : pendingCount > 0
                    ? `구동 확인 중 (${okCount}/${activeModuleCount})`
                    : `구동 정상 ${okCount}/${activeModuleCount} · ${totalRunMs}ms`}
            </span>

            {exportBlobUrl && (
              <a
                href={exportBlobUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="내보내기 전 실제 배포 HTML을 새 브라우저 탭에서 직접 구동 테스트"
                className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-medium inline-flex items-center gap-1 whitespace-nowrap"
              >
                <ExternalLink className="w-3 h-3" />
                새 탭 테스트
              </a>
            )}
          </div>
        </div>

        {/* Viewport Canvas */}
        <div
          className={`flex-1 flex justify-center overflow-auto ${
            viewport === 'desktop' ? 'p-0' : 'p-3'
          } bg-slate-100/90 dark:bg-slate-950`}
        >
          <div
            className={`w-full ${isFullscreen ? 'h-full' : ''} ${
              isFullscreen && viewport === 'desktop' ? 'max-w-full' : iframeMaxWidth
            } ${outputTheme === 'dark' ? 'bg-slate-950' : 'bg-white'} ${
              viewport === 'desktop'
                ? ''
                : 'rounded-md border border-slate-300 dark:border-slate-700 shadow-sm'
            } overflow-hidden transition-all duration-200 flex`}
          >
            {previewMode === 'srcdoc' || blobUrl ? (
              <iframe
                key={`${previewKey}_${previewMode}`}
                title="조합 앱 내보내기 전 미리 구동 테스트"
                sandbox="allow-scripts allow-modals allow-forms allow-downloads"
                {...(previewMode === 'blob'
                  ? { src: blobUrl }
                  : { srcDoc: previewHtml })}
                className={`w-full ${
                  isFullscreen
                    ? consoleOpen
                      ? 'h-[calc(100vh-260px)] min-h-[280px]'
                      : 'h-[calc(100vh-120px)] min-h-[380px]'
                    : consoleOpen
                      ? 'h-[420px] lg:h-[500px]'
                      : 'h-[560px] lg:h-[660px]'
                } border-0 ${
                  outputTheme === 'dark' ? 'bg-slate-950' : 'bg-white'
                } block`}
              />
            ) : (
              <div
                className={`w-full ${
                  isFullscreen ? 'h-[calc(100vh-120px)]' : 'h-[560px] lg:h-[660px]'
                } flex items-center justify-center text-xs text-slate-500`}
              >
                구동 테스트 환경 준비 중…
              </div>
            )}
          </div>
        </div>

        {/* Collapsible Live Runtime Console Drawer */}
        {consoleOpen && (
          <div className="border-t border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-200 flex flex-col">
            <div className="px-3 py-1.5 border-b border-slate-800 flex items-center justify-between text-[11px]">
              <div className="flex items-center gap-2 font-medium">
                <Terminal className="w-3.5 h-3.5 text-slate-400" />
                <span>실행 콘솔</span>
                <span className="text-slate-500 tabular-nums">
                  {consoleLogs.length}건
                  {consoleErrorCount > 0 ? ` · 오류 ${consoleErrorCount}` : ''}
                  {consoleWarnCount > 0 ? ` · 주의 ${consoleWarnCount}` : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClearConsole}
                  className="text-slate-400 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  비우기
                </button>
                <button
                  type="button"
                  onClick={() => setConsoleOpen(false)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  접기
                </button>
              </div>
            </div>
            <div className="max-h-[150px] overflow-y-auto custom-scroll font-mono text-[11px] divide-y divide-slate-800/80">
              {consoleLogs.length === 0 ? (
                <div className="px-3 py-4 text-slate-500 text-center">
                  아직 출력된 콘솔 로그나 오류가 없습니다. 미리보기 안의 버튼을 직접 눌러 테스트해 보세요.
                </div>
              ) : (
                consoleLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className={`px-3 py-1.5 flex items-start gap-2 ${
                      entry.level === 'error'
                        ? 'bg-red-950/50 text-red-300'
                        : entry.level === 'warn'
                          ? 'bg-amber-950/40 text-amber-200'
                          : entry.level === 'info'
                            ? 'text-sky-300'
                            : 'text-slate-200'
                    }`}
                  >
                    <span className="text-slate-500 shrink-0 tabular-nums">
                      {formatLogTime(entry.ts)}
                    </span>
                    <span className="uppercase text-[10px] font-semibold w-10 shrink-0">
                      {entry.level}
                    </span>
                    <span className="break-all flex-1">{entry.message}</span>
                    {entry.source && (
                      <span className="text-slate-500 shrink-0 truncate max-w-[120px]">
                        {entry.source}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Quiet Per-Module Runtime Health Strip */}
        {runtimeEntries.length > 0 && (
          <div className="px-3 py-2 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums">
            <span className="text-slate-500 dark:text-slate-400 font-medium shrink-0">
              모듈 구동 상태:
            </span>
            {runtimeEntries.map((rt) => {
              const isBlank =
                rt.status === 'ok' && rt.childCount === 0 && rt.renderedBytes === 0;
              const isLogicOnly = isBlank && Boolean(rt.hasExports);
              const statusColor =
                rt.status === 'error'
                  ? 'text-red-600 dark:text-red-400 font-semibold hover:underline cursor-pointer'
                  : isLogicOnly
                    ? 'text-slate-600 dark:text-slate-300 font-medium'
                    : isBlank
                      ? 'text-amber-700 dark:text-amber-400 font-medium'
                      : rt.status === 'ok'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-500';
              const statusText =
                rt.status === 'error'
                  ? '오류'
                  : isLogicOnly
                    ? '로직 로드됨 (UI 없음)'
                    : isBlank
                      ? '화면 없음'
                      : rt.status === 'ok'
                        ? `정상 ${rt.durationMs}ms`
                        : '대기';
              return rt.status === 'error' ? (
                <button
                  key={rt.modId}
                  type="button"
                  onClick={() => setViewTab('diagnostics')}
                  className={statusColor}
                  title="클릭해 오류 상세 진단 보기"
                >
                  {rt.name} · {statusText}
                </button>
              ) : (
                <span key={rt.modId} className={statusColor}>
                  {rt.name} · {statusText}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col gap-4 h-full">
      {/* One-Click Optimize / Recompile / Export Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          {totalErrors > 0 ? (
            <XCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
          ) : activeModuleCount === 0 ? (
            <Info className="w-5 h-5 text-slate-400 dark:text-slate-500 shrink-0" />
          ) : needsRecompile || pendingCount > 0 ? (
            <AlertTriangle className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
          ) : warningCount > 0 ? (
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {totalErrors > 0
                ? `에러 ${totalErrors}건 발견 · 진단 후 재컴파일 필요`
                : activeModuleCount === 0
                  ? '선택된 모듈 없음 · 모듈을 추가해 주세요'
                  : needsRecompile
                    ? '변경 사항 있음 · 재컴파일 중'
                    : exportReady
                      ? `빌드 v${buildNumber} 검증 완료 · 내보내기 준비 완료`
                      : warningCount > 0
                        ? `주의 사항 ${warningCount}건 (실행 가능)`
                        : '빌드 확인 중'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              v{buildNumber} ({compiledTimeLabel}) · 배포 용량 {formatBytes(byteSize)}
              {fixableCount > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  자동 수정 가능 {fixableCount}건
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={recompiling}
            onClick={onRunAutoFix}
            className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-70 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            {recompiling ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wrench className="w-3.5 h-3.5" />
            )}
            {recompiling ? '재컴파일 중...' : '재컴파일 · 미리보기'}
          </button>
          <button
            type="button"
            onClick={onSaveHtml}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
              exportReady
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 text-emerald-800 dark:text-emerald-300'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            단일 HTML
          </button>
          <button
            type="button"
            onClick={onExportComboZip}
            className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <FolderArchive className="w-3.5 h-3.5" />
            조합 ZIP
          </button>
        </div>
      </div>

      {/* Fix log feedback banner */}
      {fixLog.length > 0 && (
        <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300">
          {fixLog.join(' · ')}
        </div>
      )}

      {/* Workbench View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setViewTab('preview')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              viewTab === 'preview'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            구동 테스트 미리보기
          </button>
          <button
            type="button"
            onClick={() => setViewTab('diagnostics')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer tabular-nums ${
              viewTab === 'diagnostics'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            에러 진단 ({totalErrors + warningCount})
          </button>
          <button
            type="button"
            onClick={() => setViewTab('source')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              viewTab === 'source'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            배포 HTML 소스
          </button>
        </div>

        {/* Contextual Toolbar */}
        {viewTab === 'preview' && (
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'desktop', icon: Monitor, label: '데스크톱' },
                { id: 'tablet', icon: Tablet, label: '태블릿' },
                { id: 'mobile', icon: Smartphone, label: '모바일' },
              ] as const
            ).map(({ id, icon: Icon, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => setViewport(id)}
                title={label}
                aria-label={`${label} 화면 보기`}
                className={`p-1.5 rounded-md cursor-pointer transition-colors ${
                  viewport === id
                    ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
            <button
              type="button"
              onClick={() => setConsoleOpen((o) => !o)}
              title="실행 콘솔 열기/닫기"
              className={`px-2 py-1 rounded-md text-[11px] font-medium border inline-flex items-center gap-1 cursor-pointer ml-1 tabular-nums transition-colors ${
                consoleErrorCount > 0
                  ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                  : consoleOpen
                    ? 'border-slate-900 dark:border-indigo-500 bg-slate-900 dark:bg-indigo-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Terminal className="w-3 h-3" />
              콘솔 ({consoleLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode((m) => (m === 'srcdoc' ? 'blob' : 'srcdoc'))}
              title="일부 모바일/웹뷰에서 미리보기가 비어 보일 때 Blob 모드로 전환"
              className={`px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                previewMode === 'blob'
                  ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {previewMode === 'blob' ? 'Blob' : 'srcDoc'}
            </button>
            <button
              type="button"
              onClick={onRefreshPreview}
              title="처음부터 다시 구동 테스트"
              aria-label="미리보기 새로고침"
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setFullscreen(true)}
              title="전체 화면 구동 테스트"
              aria-label="전체 화면 미리보기"
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {viewTab === 'source' && (
          <button
            type="button"
            onClick={onCopySource}
            className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            전체 소스 복사
          </button>
        )}
      </div>

      {/* Inline Runtime Error Note inside Preview Tab */}
      {viewTab === 'preview' && runtimeErrors.length > 0 && (
        <div className="px-3 py-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-2 text-xs text-red-800 dark:text-red-300">
          <span className="truncate flex-1 min-w-[160px]">
            실행 오류 {runtimeErrors.length}건 감지 · {runtimeErrors[0].name}: {runtimeErrors[0].message}
          </span>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onRunAutoFix}
              className="px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer inline-flex items-center gap-1"
            >
              <Wrench className="w-3 h-3" />
              오류 자동 수정 · 재컴파일
            </button>
            <button
              type="button"
              onClick={() => setConsoleOpen(true)}
              className="font-semibold underline underline-offset-2 cursor-pointer"
            >
              콘솔 열기
            </button>
            <button
              type="button"
              onClick={() => setViewTab('diagnostics')}
              className="font-semibold underline underline-offset-2 cursor-pointer"
            >
              진단 보기
            </button>
          </div>
        </div>
      )}

      {/* VIEW 1: Pre-Export Live Test-Drive Browser Frame */}
      {viewTab === 'preview' && renderBrowserPreview(fullscreen)}

      {/* VIEW 2: Static & Live Runtime Diagnostics */}
      {viewTab === 'diagnostics' && (
        <div className="flex-1 min-h-[540px] flex flex-col gap-4 overflow-y-auto custom-scroll">
          {/* Runtime Health Summary Table */}
          {runtimeEntries.length > 0 && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300">
                실시간 샌드박스 구동 결과
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
                    <tr>
                      <th className="px-3 py-2 font-medium">모듈</th>
                      <th className="px-3 py-2 font-medium">상태</th>
                      <th className="px-3 py-2 font-medium text-right">DOM 노드</th>
                      <th className="px-3 py-2 font-medium text-right">렌더 크기</th>
                      <th className="px-3 py-2 font-medium text-right">실행 시간</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                    {runtimeEntries.map((rt) => (
                      <tr key={rt.modId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                          {rt.name}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={
                              rt.status === 'error'
                                ? 'text-red-600 dark:text-red-400 font-medium'
                                : rt.status === 'ok' && rt.childCount === 0 && rt.renderedBytes === 0 && rt.hasExports
                                  ? 'text-slate-600 dark:text-slate-300 font-medium'
                                  : rt.status === 'ok' && rt.childCount === 0 && rt.renderedBytes === 0
                                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                                    : rt.status === 'ok'
                                      ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                      : 'text-slate-500'
                            }
                          >
                            {rt.status === 'error'
                              ? '오류'
                              : rt.status === 'ok' && rt.childCount === 0 && rt.renderedBytes === 0 && rt.hasExports
                                ? '로직/설정'
                                : rt.status === 'ok' && rt.childCount === 0 && rt.renderedBytes === 0
                                  ? '화면 없음'
                                  : rt.status === 'ok'
                                    ? '정상'
                                    : '대기'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-400">
                          {rt.childCount}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-400">
                          {formatBytes(rt.renderedBytes)}
                        </td>
                        <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-400">
                          {rt.durationMs} ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Runtime Errors */}
          {runtimeErrors.length > 0 && (
            <div className="flex flex-col gap-2">
              <div className="text-xs font-semibold text-red-700 dark:text-red-400">
                구동 테스트 런타임 에러 ({runtimeErrors.length}건)
              </div>
              {runtimeErrors.map((err, i) => (
                <div
                  key={`${err.modId}_${i}`}
                  className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs flex flex-col gap-1"
                >
                  <div className="font-semibold text-red-800 dark:text-red-300">
                    {err.name} · {err.message}
                  </div>
                  {err.stack && (
                    <div className="font-mono text-[11px] text-red-700/80 dark:text-red-400/80 break-all">
                      {err.stack}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Static Issues */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                코드 · 충돌 검사 ({issues.length}건)
              </div>
              {fixableCount > 0 && (
                <button
                  type="button"
                  onClick={onRunAutoFix}
                  className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  자동 수정 가능 {fixableCount}건 한 번에 해결 →
                </button>
              )}
            </div>
            {issues.length === 0 ? (
              <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/20 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                구문 오류, ESM 미처리, 전역 충돌 경고 없이 깔끔한 조합입니다.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {issues.map((issue) => (
                  <div
                    key={issue.id}
                    className={`p-3 rounded-lg border text-xs flex items-start gap-2.5 ${
                      issue.severity === 'error'
                        ? 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
                        : issue.severity === 'warning'
                          ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {issue.severity === 'error' ? (
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : issue.severity === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                      <div className="font-semibold">
                        {issue.modName} · {issue.message}
                      </div>
                      {issue.detail && (
                        <div className="text-[11px] font-mono opacity-85 break-all">
                          {issue.detail}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Diagnostics Next-Step Action Bar: Recompile -> Preview -> Export */}
          <div className="mt-auto pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-600 dark:text-slate-400">
              {totalErrors > 0
                ? '에러를 자동 수정하거나 편집한 뒤 재컴파일해서 완성된 앱을 미리보기로 확인하세요.'
                : '진단이 완료되었습니다. 재컴파일 후 미리보기로 최종 확인하고 내보내세요.'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRunAutoFix}
                className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <Wrench className="w-3.5 h-3.5" />
                진단 반영 · 재컴파일 → 미리보기
              </button>
              <button
                type="button"
                onClick={() => setViewTab('preview')}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer"
              >
                미리보기 열기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 3: Clean Export Single HTML Source */}
      {viewTab === 'source' && (
        <div className="flex-1 flex flex-col gap-2">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            미리보기용 콘솔·통신 코드를 제거한 순수 배포용 단일 HTML 소스입니다.
          </div>
          <textarea
            readOnly
            value={mergedHtml}
            spellCheck={false}
            className="flex-1 min-h-[520px] lg:h-[640px] w-full p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 font-mono text-[11px] leading-relaxed text-slate-800 dark:text-slate-200 focus:outline-none custom-scroll"
          />
        </div>
      )}
    </div>
  );
}
