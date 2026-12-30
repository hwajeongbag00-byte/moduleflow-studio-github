import { MergeOptions, ModuleItem, ValidationIssue } from '../types/module';
import {
  autoFixModuleJs,
  detectEsmSyntax,
  detectExternalDependencies,
  detectGlobalEventHooks,
  wrapEsmForInlineScript,
} from './domScoper';
import { extractCssSelectors } from './cssScoper';

function extractHtmlIds(html = ''): string[] {
  const ids = new Set<string>();
  const re = /\bid\s*=\s*["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (m[1].trim()) ids.add(m[1].trim());
  }
  return Array.from(ids);
}

/**
 * Performs comprehensive static analysis and cross-module collision checks.
 */
export function analyzeModules(
  modules: ModuleItem[],
  options: MergeOptions
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const active = modules.filter((m) => m.enabled);

  const idOwners = new Map<string, string[]>();
  const classOwners = new Map<string, string[]>();

  active.forEach((mod, idx) => {
    const label = `#${idx + 1} ${mod.name}`;

    // 1. JS syntax validation
    if (mod.js.trim()) {
      try {
        // Test parsing inside an async-friendly wrapper matching the real runtime environment
        // eslint-disable-next-line no-new-func
        new Function(
          'host',
          'meta',
          'shadowRoot',
          '__scopedDoc',
          '__scopedWin',
          mod.js
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const esm = detectEsmSyntax(mod.js);
        issues.push({
          id: `syntax_${mod.id}`,
          severity: 'error',
          category: esm.isEsm ? 'esm' : 'syntax',
          modId: mod.id,
          modName: label,
          message: esm.isEsm
            ? `ESM 구문 오류 (import/export 미감싸기): ${message}`
            : `JavaScript 구문 오류: ${message}`,
          detail: esm.isEsm
            ? '자동 수정을 실행하면 import/export 구문을 인라인 스크립트로 변환합니다.'
            : '코드 편집 탭에서 해당 모듈의 괄호, 따옴표, 예약어 오류를 확인하세요.',
          autoFixable: esm.isEsm,
        });
      }
    }

    // 2. Unwrapped ESM detection
    const esm = detectEsmSyntax(mod.js);
    if (esm.isEsm && !mod.esmWrapped) {
      issues.push({
        id: `esm_${mod.id}`,
        severity: 'warning',
        category: 'esm',
        modId: mod.id,
        modName: label,
        message: 'import/export (ESM) 문법이 원본 상태로 남아 있습니다.',
        detail:
          esm.relativeImports.length > 0
            ? `상대 경로 import 발견: ${esm.relativeImports.join(', ')}`
            : '단일 HTML 병합 시 일반 <script> 환경에서 에러가 발생할 수 있습니다.',
        autoFixable: true,
      });
    } else if (mod.esmWrapped && esm.relativeImports.length > 0) {
      issues.push({
        id: `esm_rel_${mod.id}`,
        severity: 'warning',
        category: 'dependency',
        modId: mod.id,
        modName: label,
        message: `감싸기가 적용되었지만 상대 경로 import ${esm.relativeImports.length}건이 주석 처리되었습니다.`,
        detail: esm.relativeImports.join(', '),
      });
    }

    // 3. Global event hooks / dangerous patterns
    const hooks = detectGlobalEventHooks(mod.js);
    hooks.forEach((h, hi) => {
      const isDangerous =
        h.hook === 'document.body.innerHTML' || h.hook === 'document.write';
      issues.push({
        id: `hook_${mod.id}_${hi}`,
        severity: isDangerous ? 'error' : 'info',
        category: 'global-hook',
        modId: mod.id,
        modName: label,
        message: `L${h.line} · ${h.hook} 감지됨`,
        detail: h.snippet,
        autoFixable: isDangerous || !options.autoRunReadyHooks,
      });
    });

    // 4. External dependencies
    const deps = detectExternalDependencies(`${mod.html}\n${mod.css}\n${mod.js}`);
    if (deps.length > 0) {
      issues.push({
        id: `dep_${mod.id}`,
        severity: 'warning',
        category: 'dependency',
        modId: mod.id,
        modName: label,
        message: `외부 CDN/리소스 참조 ${deps.length}건 (오프라인 환경에서 동작 주의)`,
        detail: deps.slice(0, 3).join(' · '),
      });
    }

    // 5. Empty module warning
    if (!mod.html.trim() && !mod.js.trim()) {
      issues.push({
        id: `empty_${mod.id}`,
        severity: 'warning',
        category: 'dom',
        modId: mod.id,
        modName: label,
        message: 'HTML과 JS 내용이 모두 비어 있어 화면에 표시되지 않습니다.',
      });
    }

    // Collect HTML/JS IDs and CSS classes for cross-module collision check
    const ids = new Set<string>([
      ...extractHtmlIds(mod.html),
      ...extractHtmlIds(mod.js),
    ]);
    ids.forEach((id) => {
      const arr = idOwners.get(id) || [];
      arr.push(mod.name);
      idOwners.set(id, arr);
    });

    const cssSel = extractCssSelectors(mod.css);
    cssSel.classes.forEach((cls) => {
      const arr = classOwners.get(cls) || [];
      arr.push(mod.name);
      classOwners.set(cls, arr);
    });
  });

  // 6. Cross-module ID / CSS collisions (informational if isolated, warning if fallback enabled)
  const dupIds = Array.from(idOwners.entries()).filter(([, owners]) => owners.length > 1);
  if (dupIds.length > 0) {
    const names = dupIds
      .slice(0, 4)
      .map(([id, owners]) => `#${id} (${owners.join(', ')})`)
      .join(' · ');
    issues.push({
      id: 'collision_ids',
      severity: options.isolation === 'shadow' ? 'info' : 'warning',
      category: 'collision',
      modId: 'global',
      modName: '모듈 간 충돌 검사',
      message:
        options.isolation === 'shadow'
          ? `동일 ID ${dupIds.length}건이 감지되었으나 Shadow DOM 격리로 안전하게 보호됩니다.`
          : `모듈 간 동일 ID ${dupIds.length}건 발견 (Shadow DOM 격리 권장)`,
      detail: names,
      autoFixable: options.isolation !== 'shadow',
    });
  }

  const dupClasses = Array.from(classOwners.entries()).filter(
    ([, owners]) => owners.length > 1
  );
  if (dupClasses.length > 0 && options.isolation !== 'shadow') {
    const names = dupClasses
      .slice(0, 4)
      .map(([cls, owners]) => `.${cls} (${owners.join(', ')})`)
      .join(' · ');
    issues.push({
      id: 'collision_css',
      severity: 'info',
      category: 'css',
      modId: 'global',
      modName: 'CSS 스코핑',
      message: `공통 클래스 ${dupClasses.length}건이 감지되어 [data-mod] 범위로 자동 격리되었습니다.`,
      detail: names,
    });
  }

  return issues;
}

/**
 * Applies deterministic automatic fixes to all active modules & options
 * so the resulting single HTML merges cleanly with zero avoidable errors.
 */
export function autoOptimizeCombination(
  modules: ModuleItem[],
  options: MergeOptions
): {
  modules: ModuleItem[];
  options: MergeOptions;
  fixLog: string[];
} {
  const fixLog: string[] = [];
  let fixedCount = 0;

  const updatedModules = modules.map((mod) => {
    if (!mod.enabled) return mod;

    let nextJs = mod.js;
    let nextWrapped = mod.esmWrapped;
    let nextWarning = mod.esmWarning;
    const esmCheck = detectEsmSyntax(mod.js);

    if (esmCheck.isEsm && !mod.esmWrapped) {
      nextJs = wrapEsmForInlineScript(mod.js);
      nextWrapped = true;
      nextWarning = '모듈 문법(import/export)을 단일 HTML에 맞게 자동 변환했습니다.';
      fixedCount++;
      fixLog.push(`${mod.name}: 최신 JS 문법 자동 변환`);
    }

    const bodyAndWriteFix = autoFixModuleJs(nextJs);
    if (bodyAndWriteFix.changes.length > 0) {
      nextJs = bodyAndWriteFix.code;
      fixedCount++;
      bodyAndWriteFix.changes.forEach((c) => fixLog.push(`${mod.name}: ${c}`));
    }

    return {
      ...mod,
      js: nextJs,
      esmDetected: mod.esmDetected || esmCheck.isEsm,
      esmWrapped: nextWrapped,
      esmWarning: nextWarning,
      globalEventWarnings: detectGlobalEventHooks(nextJs),
      externalDeps: detectExternalDependencies(`${mod.html}\n${mod.css}\n${nextJs}`),
    };
  });

  // Check if duplicate IDs exist across active modules -> suggest Shadow DOM automatically
  const idOwners = new Map<string, number>();
  updatedModules
    .filter((m) => m.enabled)
    .forEach((m) => {
      const ids = new Set<string>([...extractHtmlIds(m.html), ...extractHtmlIds(m.js)]);
      ids.forEach((id) => idOwners.set(id, (idOwners.get(id) || 0) + 1));
    });
  const hasIdCollision = Array.from(idOwners.values()).some((c) => c > 1);

  const updatedOptions: MergeOptions = {
    ...options,
    autoRunReadyHooks: true,
    wrapEsm: true,
    isolation: hasIdCollision ? 'shadow' : options.isolation,
    allowDocumentFallback: hasIdCollision ? false : options.allowDocumentFallback,
  };

  if (hasIdCollision && options.isolation !== 'shadow') {
    fixLog.push('모듈 간 동일 ID 충돌이 감지되어 Shadow DOM 완전 격리 모드로 자동 전환했습니다.');
  }
  if (!options.autoRunReadyHooks) {
    fixLog.push('DOMContentLoaded/window.onload 자동 실행 호환 옵션을 켰습니다.');
  }
  if (fixedCount === 0 && fixLog.length === 0) {
    fixLog.push('모든 활성 모듈이 이미 최적화 상태입니다.');
  }

  return {
    modules: updatedModules,
    options: updatedOptions,
    fixLog,
  };
}
