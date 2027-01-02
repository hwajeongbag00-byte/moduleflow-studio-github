import JSZip from 'jszip';
import { MergeOptions, ModuleItem } from '../types/module';

function slugify(name: string, fallback = 'module'): string {
  const cleaned = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9가-힣_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Downloads the pre-built standalone HTML or GitHub ZIP for this entire studio app.
 */
export async function downloadStudioArtifact(
  kind: 'single-html' | 'github-zip'
): Promise<string> {
  const isHtml = kind === 'single-html';
  const fileName = isHtml ? 'moduleflow-studio.html' : 'moduleflow-studio-github.zip';
  const candidateUrls = [`./downloads/${fileName}`, `/downloads/${fileName}`];

  let res: Response | null = null;
  for (const url of candidateUrls) {
    try {
      const attempt = await fetch(url, { cache: 'no-store' });
      const ct = (attempt.headers.get('content-type') || '').toLowerCase();
      if (attempt.ok && (isHtml || !ct.includes('text/html'))) {
        res = attempt;
        break;
      }
    } catch {
      // try next candidate
    }
  }

  if (!res) {
    throw new Error(
      isHtml
        ? '단일 HTML 배포 파일을 찾을 수 없습니다.'
        : 'GitHub ZIP 배포 파일을 찾을 수 없습니다.'
    );
  }

  const blob = await res.blob();
  const typedBlob = new Blob([blob], {
    type: isHtml ? 'text/html;charset=utf-8' : 'application/zip',
  });

  // Support mobile Web Share API when available
  try {
    const shareFile = new File([typedBlob], fileName, { type: typedBlob.type });
    if (navigator.canShare && navigator.canShare({ files: [shareFile] })) {
      await navigator.share({
        files: [shareFile],
        title: isHtml ? 'ModuleFlow 단일 HTML 앱' : 'ModuleFlow GitHub ZIP',
      });
      return fileName;
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('CANCELLED');
    }
  }

  triggerBlobDownload(typedBlob, fileName);
  return fileName;
}

/**
 * Builds a clean GitHub-ready ZIP from the user's current merged module combination
 * directly in the browser (includes index.html, modules/*, config.json, README.md, deploy.yml).
 */
export async function exportCombinationGitHubZip(
  modules: ModuleItem[],
  options: MergeOptions,
  mergedHtml: string
): Promise<string> {
  const zip = new JSZip();
  const repoSlug = slugify(options.appTitle, 'merged-app');
  const root = zip.folder(repoSlug);
  if (!root) {
    throw new Error('ZIP 아카이브 생성에 실패했습니다.');
  }

  root.file('index.html', mergedHtml);
  root.file(
    'config.json',
    JSON.stringify(
      {
        version: 2,
        exportedAt: new Date().toISOString(),
        options,
        modules,
      },
      null,
      2
    )
  );

  root.file(
    '.gitignore',
    `node_modules\n.DS_Store\n*.log\n`
  );

  const readmeList = modules
    .map(
      (m, i) =>
        `${i + 1}. **${m.name}** (${m.enabled ? '활성' : '비활성'}) — 라이선스: \`${m.license || 'UNKNOWN'}\` · 출처: ${m.url}`
    )
    .join('\n');

  root.file(
    'README.md',
    `# ${options.appTitle || '병합된 단일 HTML 앱'}

ModuleFlow 스튜디오로 병합된 정적 웹 앱입니다.

## 포함된 모듈 (${modules.length}개)

${readmeList || '- 없음'}

## 사용 방법

- **로컬 실행**: \`index.html\`을 브라우저에서 바로 열어 실행합니다.
- **GitHub Pages 배포**: 저장소의 **Settings → Pages → Build and deployment → Source**에서 \`main\` 브랜치 루트를 선택하거나 포함된 \`.github/workflows/deploy.yml\`을 사용하세요.
- **모듈 원본**: \`modules/\` 폴더에 분리된 HTML/CSS/JS 파일이 저장되어 있습니다.
- **재편집 복원**: \`config.json\`을 ModuleFlow 스튜디오의 JSON 복원 기능으로 불러오면 다시 수정할 수 있습니다.
`
  );

  root.file(
    '.github/workflows/deploy.yml',
    `name: Deploy Static HTML to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: '.'
      - uses: actions/deploy-pages@v4
`
  );

  modules.forEach((m, idx) => {
    const dirName = `${String(idx + 1).padStart(2, '0')}-${slugify(m.name, `mod-${idx + 1}`)}`;
    const modFolder = root.folder(`modules/${dirName}`);
    if (!modFolder) return;
    if (m.html.trim()) modFolder.file('index.html', m.html);
    if (m.css.trim()) modFolder.file('style.css', m.css);
    if (m.js.trim()) modFolder.file('script.js', m.js);
    modFolder.file(
      'meta.json',
      JSON.stringify(
        {
          id: m.id,
          name: m.name,
          url: m.url,
          license: m.license,
          enabled: m.enabled,
          esmDetected: m.esmDetected,
          esmWrapped: m.esmWrapped,
        },
        null,
        2
      )
    );
  });

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const fileName = `${repoSlug}-github.zip`;
  triggerBlobDownload(blob, fileName);
  return fileName;
}
