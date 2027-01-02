import { MergeOptions, ModuleItem, ValidationIssue } from '../types/module';
import {
  autoFixModuleJs,
  detectEsmSyntax,
  detectExternalDependencies,
  detectGlobalEventHooks,
  detectTypeScriptSyntax,
  hasTopLevelAwait,
  injectMissingRuntimeStubs,
  scanAndScopeDomQueries,
  stripBasicTypeScript,
  wrapEsmForInlineScript,
} from './domScoper';
import {
  detectJsxSyntax,
  stripBom,
  transpileBasicJsx,
} from './jsTranspiler';
import { extractCssSelectors } from './cssScoper';

export interface RuntimeErrorInput {
  modId: string;
  name?: string;
  message: string;
}

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
  ...args: string[]
) => unknown;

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
 * Validates module JS syntax using the exact wrapper signature used at runtime.
 * Supports top-level `await` via AsyncFunction when detected.
 */
export function getModuleSyntaxError(js: string): string | null {
  if (!js.trim()) return null;
  const isAsync = hasTopLevelAwait(js);
  try {
    const Ctor = isAsync ? AsyncFunction : Function;
    // eslint-disable-next-line no-new-func
    new Ctor('host', 'meta', 'shadowRoot', '__scopedDoc', '__scopedWin', js);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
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

    // 1. JS syntax validation (both raw and post-DOM-scoping)
    if (mod.js.trim()) {
      const scopedJs = scanAndScopeDomQueries(mod.js, {
        hostVar: 'host',
        docVar: '__scopedDoc',
        winVar: '__scopedWin',
        allowDocumentFallback: options.allowDocumentFallback,
        autoRunReadyHooks: options.autoRunReadyHooks,
      });
      const syntaxErr = getModuleSyntaxError(mod.js) || getModuleSyntaxError(scopedJs);
      if (syntaxErr) {
        const esm = detectEsmSyntax(mod.js);
        const origEsm = detectEsmSyntax(mod.originalJs);
        const hasJsx = detectJsxSyntax(mod.js) || detectJsxSyntax(mod.originalJs);
        const fixableByRewrap =
          esm.isEsm ||
          esm.hasCommonJs ||
          esm.hasTypeScriptSyntax ||
          hasJsx ||
          (mod.esmWrapped && (origEsm.isEsm || origEsm.hasTypeScriptSyntax)) ||
          /unexpected token|cannot use import/i.test(syntaxErr);
        issues.push({
          id: `syntax_${mod.id}`,
          severity: 'error',
          category: esm.isEsm ? 'esm' : 'syntax',
          modId: mod.id,
          modName: label,
          message: esm.isEsm
            ? `ESM/모듈 구문 오류 (자동 변환 가능): ${syntaxErr}`
            : hasJsx
              ? `JSX/TSX 문법 감지 (자동 변환 가능): ${syntaxErr}`
              : mod.esmWrapped
                ? `이전 변환본 구문 오류 (원본 기반 재변환 권장): ${syntaxErr}`
                : `JavaScript 구문 오류: ${syntaxErr}`,
          detail: fixableByRewrap
            ? '재컴파일 · 미리보기를 실행하면 향상된 TS/JSX/ESM 변환기로 자동 복구합니다.'
            : '코드 편집 탭에서 괄호, 따옴표, 예약어 오류를 확인하거나 원본 복원 후 재컴파일해 주세요.',
          autoFixable: fixableByRewrap,
        });
      }
    }

    // 2. Unwrapped ESM / CommonJS / import.meta / TypeScript detection
    const esm = detectEsmSyntax(mod.js);
    if (esm.isEsm && (!mod.esmWrapped || esm.hasImportMeta || esm.hasExportStar)) {
      issues.push({
        id: `esm_${mod.id}`,
        severity: 'warning',
        category: 'esm',
        modId: mod.id,
        modName: label,
        message: esm.hasImportMeta
          ? 'import.meta 문법이 남아 있어 단일 HTML에서 오류가 발생합니다.'
          : 'import/export (ESM) 문법이 변환되지 않은 상태로 남아 있습니다.',
        detail:
          esm.relativeImports.length > 0
            ? `상대 경로 import 발견: ${esm.relativeImports.join(', ')}`
            : '재컴파일 · 미리보기를 실행하면 인라인 실행 가능 코드로 자동 변환합니다.',
        autoFixable: true,
      });
    } else if (mod.esmWrapped) {
      const origEsm = detectEsmSyntax(mod.originalJs);
      if (origEsm.relativeImports.length > 0) {
        issues.push({
          id: `esm_rel_${mod.id}`,
          severity: 'info',
          category: 'dependency',
          modId: mod.id,
          modName: label,
          message: `상대 경로 import ${origEsm.relativeImports.length}건이 안전 스텁으로 대체되었습니다.`,
          detail: origEsm.relativeImports.join(', '),
        });
      }
    }

    if (
      (esm.hasCommonJs && !mod.js.includes('var require = (typeof require')) ||
      (esm.hasProcessEnv && !mod.js.includes('var process = (typeof process'))
    ) {
      issues.push({
        id: `cjs_${mod.id}`,
        severity: 'warning',
        category: 'esm',
        modId: mod.id,
        modName: label,
        message: 'Node/CommonJS 문법(require/module.exports/process.env)이 감지되었습니다.',
        detail: '재컴파일 · 미리보기를 실행하면 브라우저 호환 스텁을 자동 삽입합니다.',
        autoFixable: true,
      });
    }

    if (esm.hasTopLevelAwait) {
      issues.push({
        id: `tla_${mod.id}`,
        severity: 'info',
        category: 'esm',
        modId: mod.id,
        modName: label,
        message: '최상위 await(비동기 모듈)가 감지되어 자동 async 래핑으로 실행됩니다.',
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

  // 6. Cross-module ID / CSS collisions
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
 * Applies multi-stage automatic recovery to all active modules & options:
 * - Re-wraps broken/legacy ESM-wrapped modules from `originalJs`
 * - Strips basic TypeScript declarations when present
 * - Replaces import.meta, dynamic import(), CommonJS, process.env
 * - Replaces destructive document.body.innerHTML & document.write/writeln
 * - Injects safe stubs for live runtime `ReferenceError: X is not defined`
 */
export function autoOptimizeCombination(
  modules: ModuleItem[],
  options: MergeOptions,
  runtimeErrors: RuntimeErrorInput[] = []
): {
  modules: ModuleItem[];
  options: MergeOptions;
  fixLog: string[];
} {
  const fixLog: string[] = [];
  let fixedCount = 0;

  const runtimeErrByMod = new Map<string, string[]>();
  for (const err of runtimeErrors) {
    if (!err.modId || err.modId === 'window' || err.modId === 'promise') continue;
    const list = runtimeErrByMod.get(err.modId) || [];
    list.push(err.message);
    runtimeErrByMod.set(err.modId, list);
  }

  const updatedModules = modules.map((mod) => {
    if (!mod.enabled) return mod;

    let nextJs = stripBom(mod.js);
    const cleanOrig = stripBom(mod.originalJs);
    let nextWrapped = mod.esmWrapped;
    let nextWarning = mod.esmWarning;
    const modChanges: string[] = [];

    if (nextJs !== mod.js) {
      modChanges.push('시작 BOM 문자 제거');
    }

    const modRuntimeMsgs = runtimeErrByMod.get(mod.id) || [];
    const currentSyntaxErr = getModuleSyntaxError(nextJs);
    const hasLegacyBrokenWrap =
      Boolean(mod.esmWrapped) &&
      !nextJs.includes('/* __MF_ESM_WRAPPED__ */') &&
      Boolean(cleanOrig.trim());
    const hasModuleRuntimeSyntaxErr = modRuntimeMsgs.some((msg) =>
      /cannot use import|unexpected token\s+'export'|syntax\s*error|구문 오류/i.test(msg)
    );

    // Stage 1: Recover from `originalJs` whenever legacy wrap, syntax error, or module runtime error occurs
    if (
      cleanOrig.trim() &&
      (hasLegacyBrokenWrap ||
        hasModuleRuntimeSyntaxErr ||
        currentSyntaxErr !== null ||
        (mod.esmWrapped && modRuntimeMsgs.length > 0))
    ) {
      const origEsm = detectEsmSyntax(cleanOrig);
      const origHasJsx = detectJsxSyntax(cleanOrig);
      if (
        origEsm.isEsm ||
        origEsm.hasCommonJs ||
        origEsm.hasProcessEnv ||
        origEsm.hasTypeScriptSyntax ||
        origHasJsx
      ) {
        const rewrapped = wrapEsmForInlineScript(cleanOrig);
        const rewrapErr = getModuleSyntaxError(rewrapped);
        if (
          rewrapped !== nextJs &&
          (currentSyntaxErr !== null ? rewrapErr === null || hasLegacyBrokenWrap : true)
        ) {
          nextJs = rewrapped;
          nextWrapped = true;
          nextWarning = '향상된 ESM/TS/JSX 변환기로 원본에서 재컴파일했습니다.';
          modChanges.push('원본 기반 재컴파일(ESM·TS·JSX 호환 변환)');
        }
      }
    }

    // Stage 2: Transform unwrapped ESM / import.meta / TypeScript / JSX syntax
    const esmCheck = detectEsmSyntax(nextJs);
    const hasUnwrappedEsm =
      (esmCheck.isEsm && !nextJs.includes('/* __MF_ESM_WRAPPED__ */')) ||
      esmCheck.hasImportMeta ||
      esmCheck.hasExportStar;

    if (hasUnwrappedEsm) {
      nextJs = wrapEsmForInlineScript(nextJs);
      nextWrapped = true;
      nextWarning = '모듈 문법(ESM/import.meta/스텁)을 단일 HTML에 맞게 자동 변환했습니다.';
      modChanges.push('ESM·import 호환 변환 및 스텁 연결');
    } else if (getModuleSyntaxError(nextJs) !== null) {
      if (detectTypeScriptSyntax(nextJs)) {
        const tsRes = stripBasicTypeScript(nextJs);
        if (tsRes.changed && getModuleSyntaxError(tsRes.code) === null) {
          nextJs = tsRes.code;
          modChanges.push('TypeScript 전용 문법 제거');
        }
      }
      if (getModuleSyntaxError(nextJs) !== null && detectJsxSyntax(nextJs)) {
        const jsxRes = transpileBasicJsx(nextJs);
        if (jsxRes.changed && getModuleSyntaxError(jsxRes.code) === null) {
          nextJs = jsxRes.code;
          modChanges.push('JSX 문법 브라우저 호환 변환');
        }
      }
    }

    // Stage 3: Safe DOM / CommonJS / process.env / dynamic import / BOM fixes
    const bodyAndWriteFix = autoFixModuleJs(nextJs);
    if (bodyAndWriteFix.changes.length > 0) {
      nextJs = bodyAndWriteFix.code;
      modChanges.push(...bodyAndWriteFix.changes);
    }

    // Stage 4: Targeted fix for live runtime `ReferenceError: <name> is not defined`
    if (modRuntimeMsgs.length > 0) {
      const missingVars: string[] = [];
      for (const msg of modRuntimeMsgs) {
        const refMatch = msg.match(
          /(?:^|\b)([A-Za-z_$][A-Za-z0-9_$]*)\s+is not defined\b/
        );
        if (refMatch && refMatch[1]) {
          missingVars.push(refMatch[1]);
        }
      }
      if (missingVars.length > 0) {
        const stubRes = injectMissingRuntimeStubs(nextJs, missingVars);
        if (stubRes.added.length > 0) {
          nextJs = stubRes.code;
          nextWarning = `미정의 식별자(${stubRes.added.join(', ')})를 안전 스텁으로 보호했습니다.`;
          modChanges.push(`미정의 변수(${stubRes.added.join(', ')}) 안전 스텁 삽입`);
        }
      }
    }

    // Stage 5: Record exact remaining syntax error reason if still broken after recompile
    const finalSyntaxErr = getModuleSyntaxError(nextJs);
    if (finalSyntaxErr) {
      fixLog.push(`${mod.name} (미해결 구문 오류): ${finalSyntaxErr}`);
    } else if (modChanges.length > 0) {
      fixedCount++;
      modChanges.forEach((c) => fixLog.push(`${mod.name}: ${c}`));
    }

    const finalOrigEsm = detectEsmSyntax(cleanOrig);
    return {
      ...mod,
      js: nextJs,
      esmDetected: mod.esmDetected || esmCheck.isEsm || finalOrigEsm.isEsm,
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
