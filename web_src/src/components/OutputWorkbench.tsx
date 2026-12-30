import React, { useState } from 'react';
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
} from 'lucide-react';
import {
  ModuleRuntimeStatus,
  ValidationIssue,
  ViewportMode,
} from '../types/module';
import { formatBytes } from '../engine/merger';

interface OutputWorkbenchProps {
  mergedHtml: string;
  previewKey: number;
  issues: ValidationIssue[];
  runtimeMap: Record<string, ModuleRuntimeStatus>;
  runtimeErrors: Array<{ modId: string; name: string; message: string; stack?: string }>;
  fixLog: string[];
  onRunAutoFix: () => void;
  onRefreshPreview: () => void;
  onCopySource: () => void;
  onSaveHtml: () => void;
  onExportComboZip: () => void;
}

type WorkbenchTab = 'preview' | 'diagnostics' | 'source';

export default function OutputWorkbench({
  mergedHtml,
  previewKey,
  issues,
  runtimeMap,
  runtimeErrors,
  fixLog,
  onRunAutoFix,
  onRefreshPreview,
  onCopySource,
  onSaveHtml,
  onExportComboZip,
}: OutputWorkbenchProps) {
  const [viewTab, setViewTab] = useState<WorkbenchTab>('preview');
  const [viewport, setViewport] = useState<ViewportMode>('desktop');

  const staticErrorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const totalErrors = staticErrorCount + runtimeErrors.length;
  const fixableCount = issues.filter((i) => i.autoFixable).length;
  const byteSize = new Blob([mergedHtml]).size;

  const iframeMaxWidth =
    viewport === 'mobile'
      ? 'max-w-[390px]'
      : viewport === 'tablet'
        ? 'max-w-[768px]'
        : 'max-w-full';

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col gap-4 h-full">
      {/* One-Click Optimize & Status Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          {totalErrors > 0 ? (
            <XCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
          ) : warningCount > 0 ? (
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {totalErrors > 0
                ? `에러 ${totalErrors}건 발견`
                : warningCount > 0
                  ? `주의 사항 ${warningCount}건 (실행 가능)`
                  : '에러 없음 · 저장 준비 완료'}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              출력 용량 {formatBytes(byteSize)}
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
            onClick={onRunAutoFix}
            className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <Wrench className="w-3.5 h-3.5" />
            자동 최적화 · 검증
          </button>
          <button
            type="button"
            onClick={onSaveHtml}
            className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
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
            실시간 미리보기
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
            HTML 소스
          </button>
        </div>

        {/* Contextual Toolbar */}
        {viewTab === 'preview' && (
          <div className="flex items-center gap-1">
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
              onClick={onRefreshPreview}
              title="미리보기 새로고침"
              aria-label="미리보기 새로고침"
              className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer ml-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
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

      {/* VIEW 1: Sandbox Preview */}
      {viewTab === 'preview' && (
        <div className="flex-1 min-h-[520px] rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-950 p-2 flex justify-center overflow-auto">
          <div
            className={`w-full ${iframeMaxWidth} bg-white rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden transition-all duration-200`}
          >
            <iframe
              key={previewKey}
              title="단일 HTML 실시간 미리보기"
              sandbox="allow-scripts allow-modals allow-forms"
              srcDoc={mergedHtml}
              className="w-full h-[540px] lg:h-[640px] border-0 bg-white block"
            />
          </div>
        </div>
      )}

      {/* VIEW 2: Static & Live Runtime Diagnostics */}
      {viewTab === 'diagnostics' && (
        <div className="flex-1 min-h-[520px] flex flex-col gap-4 overflow-y-auto custom-scroll">
          {/* Runtime Health Summary Table */}
          {Object.keys(runtimeMap).length > 0 && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300">
                실시간 샌드박스 실행 결과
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
                    {Object.values(runtimeMap).map((rt) => (
                      <tr key={rt.modId} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                          {rt.name}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={
                              rt.status === 'error'
                                ? 'text-red-600 dark:text-red-400 font-medium'
                                : rt.status === 'ok' && rt.childCount === 0 && rt.renderedBytes === 0
                                  ? 'text-amber-700 dark:text-amber-400 font-medium'
                                  : rt.status === 'ok'
                                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                    : 'text-slate-500'
                            }
                          >
                            {rt.status === 'error'
                              ? '오류'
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
                미리보기 런타임 에러 ({runtimeErrors.length}건)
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
        </div>
      )}

      {/* VIEW 3: Generated Single HTML Source */}
      {viewTab === 'source' && (
        <textarea
          readOnly
          value={mergedHtml}
          spellCheck={false}
          className="flex-1 min-h-[520px] lg:h-[640px] w-full p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 font-mono text-[11px] leading-relaxed text-slate-800 dark:text-slate-200 focus:outline-none custom-scroll"
        />
      )}
    </div>
  );
}
