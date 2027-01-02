import React, { useState } from 'react';
import {
  ChevronUp,
  ChevronDown,
  Trash2,
  Copy,
  Code2,
  RotateCcw,
  Download,
  Upload,
  SlidersHorizontal,
  FilePlus2,
} from 'lucide-react';
import {
  IsolationMode,
  MergeOptions,
  ModuleItem,
  ModuleRuntimeStatus,
  OutputLayout,
  OutputTheme,
} from '../types/module';
import { summarizeLineDiff, wrapEsmForInlineScript } from '../engine/domScoper';

interface ModuleQueueProps {
  modules: ModuleItem[];
  options: MergeOptions;
  runtimeMap: Record<string, ModuleRuntimeStatus>;
  storageInfo: string;
  onUpdateOptions: (patch: Partial<MergeOptions>) => void;
  onUpdateModule: (id: string, patch: Partial<ModuleItem>) => void;
  onMoveModule: (index: number, delta: number) => void;
  onDuplicateModule: (index: number) => void;
  onRemoveModule: (id: string) => void;
  onClearAll: () => void;
  onLoadSamples: () => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onRequestNewWork?: () => void;
  onRequestReset: () => void;
}

type EditorTab = 'js' | 'css' | 'html' | 'diff';

export default function ModuleQueue({
  modules,
  options,
  runtimeMap,
  storageInfo,
  onUpdateOptions,
  onUpdateModule,
  onMoveModule,
  onDuplicateModule,
  onRemoveModule,
  onClearAll,
  onLoadSamples,
  onExportJson,
  onImportJson,
  onRequestNewWork,
  onRequestReset,
}: ModuleQueueProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [editorTab, setEditorTab] = useState<EditorTab>('js');
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const activeCount = modules.filter((m) => m.enabled).length;
  const isAllSamples =
    modules.length > 0 && modules.every((m) => m.sourceKind === 'sample');

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col gap-4">
      {/* Header & JSON Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            모듈 조합 ({activeCount}/{modules.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
            {storageInfo}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onExportJson}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            JSON
          </button>
          <label className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            복원
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onImportJson(file);
                e.target.value = '';
              }}
              className="hidden"
            />
          </label>
          {modules.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setExpandedId(null);
                onClearAll();
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/30 hover:text-red-700 dark:hover:text-red-300 text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              전체 비우기
            </button>
          )}
          {onRequestNewWork && (
            <button
              type="button"
              onClick={() => {
                setExpandedId(null);
                onRequestNewWork();
              }}
              className="px-2.5 py-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-xs font-medium text-indigo-700 dark:text-indigo-300 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              새 작업
            </button>
          )}
          <button
            type="button"
            onClick={onRequestReset}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            초기화
          </button>
        </div>
      </div>

      {/* Output Configuration (Beginner-Friendly Core 4) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            앱 이름
          </span>
          <input
            type="text"
            value={options.appTitle}
            onChange={(e) => onUpdateOptions({ appTitle: e.target.value })}
            placeholder="예: 나만의 도구 모음"
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            화면 배치
          </span>
          <select
            value={options.layout}
            onChange={(e) =>
              onUpdateOptions({ layout: e.target.value as OutputLayout })
            }
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none"
          >
            <option value="grid">나란히 보기 (그리드)</option>
            <option value="stack">위에서 아래로 (스택)</option>
            <option value="tabs">탭으로 전환하기</option>
            <option value="compact">작게 모아보기</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            충돌 방지 모드
          </span>
          <select
            value={options.isolation}
            onChange={(e) =>
              onUpdateOptions({ isolation: e.target.value as IsolationMode })
            }
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none"
          >
            <option value="scoped">기본 보호 (권장)</option>
            <option value="shadow">완전 분리 (Shadow DOM)</option>
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            저장 앱 테마
          </span>
          <select
            value={options.outputTheme}
            onChange={(e) =>
              onUpdateOptions({ outputTheme: e.target.value as OutputTheme })
            }
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs focus:outline-none"
          >
            <option value="light">밝은 화면</option>
            <option value="dark">어두운 화면</option>
            <option value="auto">기기 설정 자동</option>
          </select>
        </label>
      </div>

      {/* Collapsible Advanced Options */}
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setAdvancedOpen((prev) => !prev)}
          aria-expanded={advancedOpen}
          className="self-start text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          {advancedOpen ? '고급 설정 숨기기' : '고급 설정 펼치기'}
        </button>

        {advancedOpen && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs text-slate-700 dark:text-slate-300">
            <label
              title="모듈 내부에서 찾지 못한 요소를 전체 문서에서 대신 찾습니다."
              className="inline-flex items-center gap-2 cursor-pointer select-none"
            >
              <input
                type="checkbox"
                checked={options.allowDocumentFallback}
                onChange={(e) =>
                  onUpdateOptions({ allowDocumentFallback: e.target.checked })
                }
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              요소 탐색 전체 문서 폴백 허용
            </label>
            <label
              title="import/export 문법이 포함된 소스를 단일 HTML에서 실행되도록 변환합니다."
              className="inline-flex items-center gap-2 cursor-pointer select-none"
            >
              <input
                type="checkbox"
                checked={options.wrapEsm}
                onChange={(e) => onUpdateOptions({ wrapEsm: e.target.checked })}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              최신 모듈(ESM) 자동 변환
            </label>
            <label
              title="페이지 로딩 완료 대기 이벤트가 멈추지 않고 즉시 실행되도록 합니다."
              className="inline-flex items-center gap-2 cursor-pointer select-none"
            >
              <input
                type="checkbox"
                checked={options.autoRunReadyHooks}
                onChange={(e) =>
                  onUpdateOptions({ autoRunReadyHooks: e.target.checked })
                }
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              로딩 대기 코드 즉시 실행
            </label>
            <label
              title="각 모듈 카드 상단에 이름과 라이선스를 표시합니다."
              className="inline-flex items-center gap-2 cursor-pointer select-none"
            >
              <input
                type="checkbox"
                checked={options.showModuleHeaders}
                onChange={(e) =>
                  onUpdateOptions({ showModuleHeaders: e.target.checked })
                }
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              모듈 제목 바 표시
            </label>
            <label
              title="저장된 단일 HTML 안에 라이트/다크 전환 버튼을 넣습니다."
              className="inline-flex items-center gap-2 cursor-pointer select-none"
            >
              <input
                type="checkbox"
                checked={options.includeThemeToggle}
                onChange={(e) =>
                  onUpdateOptions({ includeThemeToggle: e.target.checked })
                }
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              결과 앱에 테마 전환 버튼 포함
            </label>
          </div>
        )}
      </div>

      {/* Quiet optional sample notice */}
      {isAllSamples && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300">
          <span>기본 선택된 3개는 동작 확인용 예시입니다. 필수 항목이 아니므로 자유롭게 지우고 조합하세요.</span>
          <button
            type="button"
            onClick={() => {
              setExpandedId(null);
              onClearAll();
            }}
            className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap cursor-pointer"
          >
            예시 비우기
          </button>
        </div>
      )}

      {/* Module List */}
      {modules.length === 0 ? (
        <div className="py-8 px-4 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-3">
          <span>추가된 모듈이 없습니다. 위에서 GitHub 소스를 검색하거나 내장 위젯을 추가해 주세요.</span>
          <button
            type="button"
            onClick={onLoadSamples}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            예시 3종 다시 불러오기
          </button>
        </div>
      ) : (
        <div className="flex flex-col divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
          {modules.map((mod, idx) => {
            const isExpanded = expandedId === mod.id;
            const rt = runtimeMap[mod.id];
            const diff = summarizeLineDiff(mod.originalJs, mod.js);

            return (
              <div
                key={mod.id}
                className={`p-3 transition-colors ${
                  mod.enabled
                    ? 'bg-white dark:bg-slate-900'
                    : 'bg-slate-50 dark:bg-slate-950/60 opacity-70'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={mod.enabled}
                      onChange={(e) =>
                        onUpdateModule(mod.id, { enabled: e.target.checked })
                      }
                      aria-label={`${mod.name} 활성화`}
                      className="mt-1 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 flex-1 flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-mono text-slate-400 tabular-nums">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <input
                          type="text"
                          value={mod.name}
                          onChange={(e) =>
                            onUpdateModule(mod.id, { name: e.target.value })
                          }
                          aria-label="모듈 이름"
                          className="text-xs font-semibold text-slate-900 dark:text-slate-100 bg-transparent border-b border-transparent hover:border-slate-300 dark:hover:border-slate-700 focus:border-indigo-500 focus:outline-none px-0.5 py-0.5 min-w-[100px] max-w-[200px]"
                        />
                        <input
                          type="text"
                          value={mod.license}
                          onChange={(e) =>
                            onUpdateModule(mod.id, { license: e.target.value })
                          }
                          aria-label="라이선스"
                          className="text-[11px] text-slate-500 dark:text-slate-400 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:outline-none w-20 px-0.5 py-0.5"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span className="truncate max-w-[240px]" title={mod.url}>
                          {mod.url.replace(/^https?:\/\/raw\.githubusercontent\.com\//i, '')}
                        </span>
                        {mod.enabled && rt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                rt.status === 'error'
                                  ? 'text-red-600 dark:text-red-400 font-medium'
                                  : rt.status === 'ok'
                                    ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                    : 'text-slate-500'
                              }
                            >
                              {rt.status === 'error'
                                ? '런타임 오류'
                                : rt.status === 'ok'
                                  ? `정상 (${rt.durationMs}ms)`
                                  : '검사 중'}
                            </span>
                          </>
                        )}
                        {mod.globalEventWarnings.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 dark:text-amber-400">
                              전역 훅 {mod.globalEventWarnings.length}건
                            </span>
                          </>
                        )}
                        {mod.esmWarning && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-700 dark:text-amber-400">
                              {mod.esmWarning}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Module Actions */}
                  <div className="flex flex-wrap items-center gap-1 shrink-0 pl-6 sm:pl-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onMoveModule(idx, -1)}
                      className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 text-slate-600 dark:text-slate-400 cursor-pointer"
                      aria-label="위로 이동"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === modules.length - 1}
                      onClick={() => onMoveModule(idx, 1)}
                      className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 text-slate-600 dark:text-slate-400 cursor-pointer"
                      aria-label="아래로 이동"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isExpanded) setExpandedId(null);
                        else {
                          setExpandedId(mod.id);
                          setEditorTab('js');
                        }
                      }}
                      className={`px-2 py-1 rounded text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                        isExpanded
                          ? 'bg-indigo-600 text-white'
                          : 'border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      편집
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicateModule(idx)}
                      className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                      title="복제"
                      aria-label="모듈 복제"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (expandedId === mod.id) setExpandedId(null);
                        onRemoveModule(mod.id);
                      }}
                      className="p-1.5 rounded hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 cursor-pointer"
                      title="삭제"
                      aria-label="모듈 삭제"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Expandable Code Editor & Diff */}
                {isExpanded && (
                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
                        {(['js', 'css', 'html', 'diff'] as EditorTab[]).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setEditorTab(t)}
                            className={`px-2.5 py-1 text-[11px] font-medium rounded cursor-pointer uppercase ${
                              editorTab === t
                                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {t === 'diff' ? '원본 비교' : t}
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {(mod.esmDetected || mod.esmWrapped) && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextWrap = !mod.esmWrapped;
                              onUpdateModule(mod.id, {
                                esmWrapped: nextWrap,
                                js: nextWrap
                                  ? wrapEsmForInlineScript(mod.originalJs)
                                  : mod.originalJs,
                                esmWarning: nextWrap
                                  ? 'ESM 감싸기 적용됨'
                                  : 'ESM 원본 상태',
                              });
                            }}
                            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium cursor-pointer"
                          >
                            {mod.esmWrapped ? 'ESM 해제' : 'ESM 감싸기'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateModule(mod.id, {
                              html: mod.originalHtml,
                              css: mod.originalCss,
                              js: mod.originalJs,
                              esmWrapped: false,
                              esmWarning: mod.esmDetected ? '원본 복원됨' : '',
                            })
                          }
                          className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          원본 복원
                        </button>
                      </div>
                    </div>

                    {editorTab === 'js' && (
                      <textarea
                        value={mod.js}
                        onChange={(e) =>
                          onUpdateModule(mod.id, { js: e.target.value })
                        }
                        rows={8}
                        spellCheck={false}
                        className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px] leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                      />
                    )}
                    {editorTab === 'css' && (
                      <textarea
                        value={mod.css}
                        onChange={(e) =>
                          onUpdateModule(mod.id, { css: e.target.value })
                        }
                        rows={7}
                        spellCheck={false}
                        placeholder="이 모듈에만 적용될 CSS (자동 스코핑됨)"
                        className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px] leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                      />
                    )}
                    {editorTab === 'html' && (
                      <textarea
                        value={mod.html}
                        onChange={(e) =>
                          onUpdateModule(mod.id, { html: e.target.value })
                        }
                        rows={6}
                        spellCheck={false}
                        placeholder="초기 HTML 마크업 (선택 사항)"
                        className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px] leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                      />
                    )}
                    {editorTab === 'diff' && (
                      <div className="flex flex-col gap-2">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {diff.changedLines === 0
                            ? `원본과 동일 (${diff.currCount}줄)`
                            : `원본 ${diff.origCount}줄 → 현재 ${diff.currCount}줄 (+${diff.addedLines} / -${diff.removedLines})`}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                          <div>
                            <div className="text-[11px] text-slate-500 mb-1">현재 JS</div>
                            <textarea
                              readOnly
                              value={mod.js}
                              rows={6}
                              className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px]"
                            />
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-500 mb-1">원본 JS</div>
                            <textarea
                              readOnly
                              value={mod.originalJs}
                              rows={6}
                              className="w-full p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono text-[11px]"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
