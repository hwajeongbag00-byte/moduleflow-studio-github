# ModuleFlow — 단일 HTML 모듈 병합 스튜디오

GitHub에서 JS/HTML/CSS 소스를 검색·분석해 **충돌 없이 하나의 오프라인 단일 HTML 앱**으로 병합하고, 실시간 에러 진단·자동 수정·내보내기를 지원하는 웹 도구입니다.

## 주요 기능

- **다국어 GitHub 검색**: 한글·중국어·일본어·영문 자동 변환, 라이선스 필터, 호환성 점수, API 응답 캐싱, jsDelivr CDN 폴백
- **자동 파일 묶음**: 저장소에서 JS 선택 시 같은 폴더의 CSS/HTML 자동 연결, 단일 HTML 파일의 `<style>`/마크업/`<script>` 자동 분리
- **충돌 격리 엔진**: 구문/주석 인식 DOM 스코핑, `@media`/`@keyframes` 지원 CSS 스코핑, Shadow DOM 완전 격리 모드
- **실시간 검증 · 자동 수정**: 정적 구문 검사, 모듈 간 ID/클래스 충돌 탐지, ESM 자동 감싸기, `DOMContentLoaded`/`window.onload` 안전 실행, 샌드박스 런타임 에러 리포트
- **내보내기**: 병합 결과 단일 HTML 저장, 병합 조합 GitHub ZIP 저장, 이 스튜디오 앱 자체의 단일 HTML & GitHub ZIP 다운로드

## 로컬 실행

```bash
npm install
npm run dev
```

## 빌드

```bash
# 일반 배포 빌드 (dist/)
npm run build

# 단일 HTML + GitHub용 ZIP 다시 생성
npm run build:single
```

## GitHub Pages 자동 배포

이 저장소에는 `.github/workflows/deploy.yml` 파일이 포함되어 있습니다.

1. GitHub에 새 저장소를 만들고 이 파일들을 업로드(push)합니다.
2. 저장소 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 선택합니다.
3. `main` 브랜치에 push되면 자동으로 빌드 및 배포됩니다.

## 바로 실행용 단일 HTML

빌드된 단일 HTML 파일은 `single/moduleflow-studio.html` 경로에 포함되어 있습니다. 브라우저에서 바로 열어 오프라인으로 사용할 수 있습니다.
