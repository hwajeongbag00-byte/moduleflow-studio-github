import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import JSZip from 'jszip';

process.env.NODE_ENV = 'production';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const tmpDir = path.join(rootDir, '.tmp-single-build');
const outDir = path.join(rootDir, 'public', 'downloads');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function escapeInlineScript(code) {
  return code.replace(/<\/script/gi, '<\\/script');
}

function collectFilesRecursive(dir, baseDir = dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(baseDir, full).replace(/\\/g, '/');
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursive(full, baseDir));
    } else if (entry.isFile()) {
      results.push({ full, rel });
    }
  }
  return results;
}

async function buildStandaloneHtml() {
  if (fs.existsSync(tmpDir)) {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  await build({
    root: rootDir,
    configFile: false,
    mode: 'production',
    base: './',
    define: {
      'process.env.NODE_ENV': JSON.stringify('production'),
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: { '@': rootDir },
    },
    build: {
      outDir: tmpDir,
      emptyOutDir: true,
      copyPublicDir: false,
      cssCodeSplit: false,
      assetsInlineLimit: 100000000,
      minify: 'esbuild',
      rollupOptions: {
        output: {
          codeSplitting: false,
        },
      },
    },
  });

  const htmlPath = path.join(tmpDir, 'index.html');
  if (!fs.existsSync(htmlPath)) {
    throw new Error('임시 빌드에서 index.html을 찾지 못했습니다.');
  }

  let html = fs.readFileSync(htmlPath, 'utf-8');

  // Remove modulepreload hints that point to relative files
  html = html.replace(/<link[^>]*rel=["']modulepreload["'][^>]*>\s*/gi, '');

  // Inline all local stylesheet <link> tags
  const cssLinkRegex = /<link[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi;
  const cssMatches = Array.from(html.matchAll(cssLinkRegex));
  for (const match of cssMatches) {
    const [fullTag, href] = match;
    if (/^https?:\/\//i.test(href)) continue;
    const cleanHref = href.replace(/^\.?\//, '');
    const cssFile = path.join(tmpDir, cleanHref);
    if (fs.existsSync(cssFile)) {
      const cssContent = fs.readFileSync(cssFile, 'utf-8').replace(/<\/style/gi, '<\\/style');
      html = html.replace(fullTag, () => `<style>\n${cssContent}\n</style>`);
    }
  }

  // Inline all local <script> tags and move them to end of <body> for reliable file:// boot
  const scriptRegex = /<script[^>]*src=["']([^"']+)["'][^>]*><\/script>\s*/gi;
  const scriptMatches = Array.from(html.matchAll(scriptRegex));
  const inlinedScripts = [];
  for (const match of scriptMatches) {
    const [fullTag, src] = match;
    if (/^https?:\/\//i.test(src)) continue;
    const cleanSrc = src.replace(/^\.?\//, '');
    const jsFile = path.join(tmpDir, cleanSrc);
    if (fs.existsSync(jsFile)) {
      const jsContent = escapeInlineScript(fs.readFileSync(jsFile, 'utf-8'));
      const isModule = /type=["']module["']/i.test(fullTag);
      inlinedScripts.push(
        `<script${isModule ? ' type="module"' : ''}>\n${jsContent}\n</script>`
      );
      html = html.replace(fullTag, '');
    }
  }

  if (inlinedScripts.length > 0) {
    const combined = inlinedScripts.join('\n');
    html = html.replace(/<\/body>/i, () => `${combined}\n</body>`);
  }

  // Append clean generation metadata comment
  const stamp = new Date().toISOString();
  html = html.replace(
    /<!doctype html>/i,
    `<!doctype html>\n<!-- Standalone Single-HTML Build: ModuleFlow Studio (${stamp}) -->`
  );

  ensureDir(outDir);
  const singleOutPath = path.join(outDir, 'moduleflow-studio.html');
  fs.writeFileSync(singleOutPath, html, 'utf-8');

  fs.rmSync(tmpDir, { recursive: true, force: true });

  const sizeKb = (fs.statSync(singleOutPath).size / 1024).toFixed(1);
  console.log(`[OK] Standalone HTML built: ${path.relative(rootDir, singleOutPath)} (${sizeKb} KB)`);
  return { singleOutPath, html };
}

function createCleanPackageJson() {
  return JSON.stringify(
    {
      name: 'moduleflow-studio',
      private: true,
      version: '1.0.0',
      type: 'module',
      description: '단일 HTML 모듈 병합 스튜디오 — GitHub 소스 검색, 스코핑 충돌 방지, 실시간 에러 진단 및 내보내기',
      scripts: {
        dev: 'vite --port=3000 --host=0.0.0.0',
        build: 'vite build',
        'build:single': 'node scripts/build-exports.mjs',
        preview: 'vite preview',
        lint: 'tsc --noEmit',
      },
      dependencies: {
        '@tailwindcss/vite': '^4.3.3',
        '@vitejs/plugin-react': '^6.1.1',
        jszip: '^3.10.1',
        'lucide-react': '^0.546.0',
        react: '^19.0.1',
        'react-dom': '^19.0.1',
        vite: '^8.3.0',
      },
      devDependencies: {
        '@types/node': '^22.14.0',
        '@types/react': '^19.3.0',
        '@types/react-dom': '^19.3.0',
        autoprefixer: '^10.4.21',
        tailwindcss: '^4.3.3',
        typescript: '^7.0.2',
      },
    },
    null,
    2
  );
}

function createCleanViteConfig() {
  return `import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
`;
}

function createReadme() {
  return `# ModuleFlow — 단일 HTML 모듈 병합 스튜디오

GitHub에서 JS/HTML/CSS 소스를 검색·분석해 **충돌 없이 하나의 오프라인 단일 HTML 앱**으로 병합하고, 실시간 에러 진단·자동 수정·내보내기를 지원하는 웹 도구입니다.

## 주요 기능

- **다국어 GitHub 검색**: 한글·중국어·일본어·영문 자동 변환, 라이선스 필터, 호환성 점수, API 응답 캐싱, jsDelivr CDN 폴백
- **자동 파일 묶음**: 저장소에서 JS 선택 시 같은 폴더의 CSS/HTML 자동 연결, 단일 HTML 파일의 \`<style>\`/마크업/\`<script>\` 자동 분리
- **충돌 격리 엔진**: 구문/주석 인식 DOM 스코핑, \`@media\`/\`@keyframes\` 지원 CSS 스코핑, Shadow DOM 완전 격리 모드
- **실시간 검증 · 자동 수정**: 정적 구문 검사, 모듈 간 ID/클래스 충돌 탐지, ESM 자동 감싸기, \`DOMContentLoaded\`/\`window.onload\` 안전 실행, 샌드박스 런타임 에러 리포트
- **내보내기**: 병합 결과 단일 HTML 저장, 병합 조합 GitHub ZIP 저장, 이 스튜디오 앱 자체의 단일 HTML & GitHub ZIP 다운로드

## 로컬 실행

\`\`\`bash
npm install
npm run dev
\`\`\`

## 빌드

\`\`\`bash
# 일반 배포 빌드 (dist/)
npm run build

# 단일 HTML + GitHub용 ZIP 다시 생성
npm run build:single
\`\`\`

## GitHub Pages 자동 배포

이 저장소에는 \`.github/workflows/deploy.yml\` 파일이 포함되어 있습니다.

1. GitHub에 새 저장소를 만들고 이 파일들을 업로드(push)합니다.
2. 저장소 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 선택합니다.
3. \`main\` 브랜치에 push되면 자동으로 빌드 및 배포됩니다.

## 바로 실행용 단일 HTML

빌드된 단일 HTML 파일은 \`single/moduleflow-studio.html\` 경로에 포함되어 있습니다. 브라우저에서 바로 열어 오프라인으로 사용할 수 있습니다.
`;
}

function createGitignore() {
  return `node_modules
dist
.tmp-single-build
.env
.env.*
!.env.example
.DS_Store
*.log
`;
}

function createDeployWorkflow() {
  return `name: Deploy to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm install
      - run: npm run build
      - uses: actions/upload-pages-artifact@v3
        with:
          path: ./dist

  deploy:
    environment:
      name: github-pages
      url: \${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    needs: build
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
`;
}

async function buildGitHubZip(singleHtml) {
  const zip = new JSZip();
  const folder = zip.folder('moduleflow-studio');

  // Core config & docs
  folder.file('package.json', createCleanPackageJson());
  folder.file('vite.config.ts', createCleanViteConfig());
  folder.file('README.md', createReadme());
  folder.file('.gitignore', createGitignore());
  folder.file('.github/workflows/deploy.yml', createDeployWorkflow());

  // Copy index.html and tsconfig.json
  for (const name of ['index.html', 'tsconfig.json']) {
    const filePath = path.join(rootDir, name);
    if (fs.existsSync(filePath)) {
      folder.file(name, fs.readFileSync(filePath, 'utf-8'));
    }
  }

  // Copy build-exports script so users can rebuild single HTML locally
  const scriptSelf = path.join(rootDir, 'scripts', 'build-exports.mjs');
  if (fs.existsSync(scriptSelf)) {
    folder.file('scripts/build-exports.mjs', fs.readFileSync(scriptSelf, 'utf-8'));
  }

  // Copy all src/ files
  const srcFiles = collectFilesRecursive(path.join(rootDir, 'src'));
  for (const item of srcFiles) {
    folder.file(`src/${item.rel}`, fs.readFileSync(item.full));
  }

  // Include ready-to-run standalone HTML inside single/
  folder.file('single/moduleflow-studio.html', singleHtml);

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  ensureDir(outDir);
  const zipOutPath = path.join(outDir, 'moduleflow-studio-github.zip');
  fs.writeFileSync(zipOutPath, zipBuffer);

  const sizeKb = (zipBuffer.length / 1024).toFixed(1);
  console.log(`[OK] GitHub ZIP built: ${path.relative(rootDir, zipOutPath)} (${sizeKb} KB)`);
}

async function main() {
  const { html } = await buildStandaloneHtml();
  await buildGitHubZip(html);
}

main().catch((err) => {
  console.error('[EXPORT_BUILD_ERROR]', err);
  process.exit(1);
});
