export type IsolationMode = 'scoped' | 'shadow';
export type OutputLayout = 'stack' | 'grid' | 'tabs' | 'compact';
export type OutputTheme = 'light' | 'dark' | 'auto';
export type ViewportMode = 'desktop' | 'tablet' | 'mobile';
export type SourceKind = 'sample' | 'builtin' | 'github' | 'url' | 'paste' | 'file';

export interface GlobalEventWarning {
  line: number;
  hook: string;
  snippet: string;
}

export interface ModuleItem {
  id: string;
  name: string;
  url: string;
  license: string;
  sourceKind: SourceKind;
  enabled: boolean;
  html: string;
  css: string;
  js: string;
  originalHtml: string;
  originalCss: string;
  originalJs: string;
  esmDetected: boolean;
  esmWrapped: boolean;
  esmWarning: string;
  globalEventWarnings: GlobalEventWarning[];
  externalDeps: string[];
  notes?: string;
}

export interface MergeOptions {
  appTitle: string;
  dark: boolean;
  layout: OutputLayout;
  isolation: IsolationMode;
  outputTheme: OutputTheme;
  allowDocumentFallback: boolean;
  wrapEsm: boolean;
  autoRunReadyHooks: boolean;
  showModuleHeaders: boolean;
  includeThemeToggle: boolean;
}

export type IssueSeverity = 'error' | 'warning' | 'info';
export type IssueCategory = 'syntax' | 'runtime' | 'esm' | 'global-hook' | 'collision' | 'dependency' | 'dom' | 'css';

export interface ValidationIssue {
  id: string;
  severity: IssueSeverity;
  category: IssueCategory;
  modId: string;
  modName: string;
  message: string;
  detail?: string;
  autoFixable?: boolean;
}

export interface RuntimeEventPayload {
  type:
    | 'MERGE_RUNTIME_ERROR'
    | 'MERGE_RUNTIME_WARN'
    | 'MERGE_MODULE_OK'
    | 'MERGE_HEALTH_REPORT'
    | 'MERGE_CONSOLE';
  runId?: number;
  modId: string;
  name: string;
  message?: string;
  stack?: string;
  level?: 'log' | 'info' | 'warn' | 'error';
  ts?: number;
  renderedBytes?: number;
  childCount?: number;
  durationMs?: number;
  hasExports?: boolean;
}

export interface PreviewConsoleEntry {
  id: number;
  level: 'log' | 'info' | 'warn' | 'error';
  message: string;
  source?: string;
  ts: number;
}

export interface ModuleRuntimeStatus {
  modId: string;
  name: string;
  status: 'pending' | 'ok' | 'error' | 'warning';
  renderedBytes: number;
  childCount: number;
  durationMs: number;
  errors: string[];
  hasExports?: boolean;
}

export interface GitHubRepo {
  id: number;
  full_name: string;
  description: string | null;
  stargazers_count: number;
  forks_count: number;
  updated_at: string;
  default_branch: string;
  html_url: string;
  size: number;
  language: string | null;
  license?: {
    spdx_id?: string;
    name?: string;
  } | null;
  topics?: string[];
}

export interface GitHubTreeFile {
  path: string;
  size: number;
  type: 'blob' | 'tree';
  kind: 'html' | 'js' | 'css';
  companionCss?: string[];
  companionHtml?: string[];
  score: number;
}

export interface RepoSearchResult {
  repo: GitHubRepo;
  translatedDesc: string;
  descLang?: 'ko' | 'en' | 'zh' | 'mixed';
  matchedLang?: 'EN' | 'ZH';
  licenseLabel: string;
  compatibilityScore: number;
  compatibilityReasons: string[];
}

export interface SavedState {
  version: number;
  savedAt: number;
  modules: ModuleItem[];
  options: MergeOptions;
}

export interface PresetBundle {
  id: string;
  title: string;
  description: string;
  layout: OutputLayout;
  moduleKeys: string[];
}

export interface LineDiffSummary {
  origCount: number;
  currCount: number;
  deltaLines: number;
  addedLines: number;
  removedLines: number;
  changedLines: number;
}
