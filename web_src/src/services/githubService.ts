import { GitHubRepo, GitHubTreeFile, RepoSearchResult } from '../types/module';
import { analyzeFeatureIntent } from './intentSearch';

const SEARCH_CACHE_KEY = 'mf_gh_search_cache_v3';
const TRANS_CACHE_KEY = 'mf_ko_trans_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 30; // 30 min (helps preserve unauthenticated GitHub rate limit)
const DEFAULT_PER_PAGE = 30;

interface CacheEntry<T> {
  ts: number;
  data: T;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const transMemoryCache = new Map<string, string>();

function readCache<T>(key: string): T | null {
  const mem = memoryCache.get(key);
  if (mem && Date.now() - mem.ts < CACHE_TTL_MS) {
    return mem.data as T;
  }
  try {
    const raw = sessionStorage.getItem(`${SEARCH_CACHE_KEY}_${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (Date.now() - parsed.ts < CACHE_TTL_MS) {
      memoryCache.set(key, parsed);
      return parsed.data;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeCache<T>(key: string, data: T): void {
  const entry: CacheEntry<T> = { ts: Date.now(), data };
  memoryCache.set(key, entry);
  try {
    sessionStorage.setItem(`${SEARCH_CACHE_KEY}_${key}`, JSON.stringify(entry));
  } catch {
    // ignore quota errors
  }
}

function readTransCache(text: string): string | null {
  const k = text.trim();
  if (!k) return null;
  const mem = transMemoryCache.get(k);
  if (mem) return mem;
  try {
    const raw = localStorage.getItem(TRANS_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    if (map && typeof map[k] === 'string') {
      transMemoryCache.set(k, map[k]);
      return map[k];
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeTransCache(text: string, translated: string): void {
  const k = text.trim();
  if (!k || !translated.trim()) return;
  transMemoryCache.set(k, translated);
  try {
    const raw = localStorage.getItem(TRANS_CACHE_KEY);
    const map = (raw ? JSON.parse(raw) : {}) as Record<string, string>;
    const entries = Object.entries(map);
    const trimmedMap: Record<string, string> =
      entries.length > 250 ? Object.fromEntries(entries.slice(-180)) : map;
    trimmedMap[k] = translated;
    localStorage.setItem(TRANS_CACHE_KEY, JSON.stringify(trimmedMap));
  } catch {
    // ignore quota errors
  }
}

/**
 * Unified multilingual query mapping (Korean / Japanese / Chinese / English -> EN + ZH).
 */
const QUERY_TERMS: Array<{ re: RegExp; en: string; zh: string }> = [
  { re: /뽀모도로|포모도로|집중\s*타이머|番茄钟|番茄鐘|ポモドーロ/gi, en: 'pomodoro timer', zh: '番茄钟' },
  { re: /스톱워치|초시계|秒表|碼表|ストップウォッチ/gi, en: 'stopwatch', zh: '秒表' },
  { re: /카운트다운|倒计时|倒計時|カウントダウン/gi, en: 'countdown timer', zh: '倒计时' },
  { re: /타이머|알람\s*시계|计时器|計時器|タイマー/gi, en: 'timer', zh: '计时器' },
  { re: /카운터|계수기|점수\s*판|计数器|計數器|カウンター/gi, en: 'counter', zh: '计数器' },
  { re: /체크리스트|할\s*일\s*목록|할\s*일|투두|todo\s*list|todo|待办事项|待辦事項|待办|待辦|清单|清單/gi, en: 'todo list', zh: '待办' },
  { re: /더치\s*페이|엔빵|n빵|팁\s*계산|할인\s*계산|bill\s*split|tip\s*calculator/gi, en: 'tip calculator', zh: '计算器' },
  { re: /계산기|사칙\s*연산|calculator|计算器|計算器|電卓/gi, en: 'calculator', zh: '计算器' },
  { re: /컬러\s*피커|색상\s*선택|색\s*선택|팔레트|그라데이션|color\s*picker|palette|取色器|颜色选择器|顏色選擇器/gi, en: 'color picker', zh: '取色器' },
  { re: /마크다운|markdown|编辑器|編輯器/gi, en: 'markdown editor', zh: 'markdown 编辑器' },
  { re: /디데이|d-?day|날짜\s*계산|기념일|date\s*calculator/gi, en: 'date calculator', zh: '日期计算' },
  { re: /달력|캘린더|일정\s*표|스케줄|calendar|日历|日曆|カレンダー/gi, en: 'calendar', zh: '日历' },
  { re: /세계\s*시간|아날로그\s*시계|디지털\s*시계|시계|clock|时钟|時鐘|時計/gi, en: 'clock', zh: '时钟' },
  { re: /차트|그래프|시각화|통계|chart|图表|圖表/gi, en: 'chart', zh: '图表' },
  { re: /플래시\s*카드|단어장|암기|flashcard|抽认卡/gi, en: 'flashcard', zh: '抽认卡' },
  { re: /퀴즈|quiz|测验|測驗/gi, en: 'quiz app', zh: '测验' },
  { re: /메모장|메모|노트|일기|다이어리|notepad|notes|sticky\s*note|备忘录|備忘錄|笔记|筆記/gi, en: 'notes app', zh: '备忘录' },
  { re: /단위\s*변환|온도\s*변환|변환기|환율|converter|转换器|轉換器|换算/gi, en: 'unit converter', zh: '单位转换' },
  { re: /글자\s*수|단어\s*수|word\s*count|字数统计/gi, en: 'word counter', zh: '字数统计' },
  { re: /랜덤|추첨|뽑기|룰렛|돌림판|주사위|동전|spinner|wheel|dice|random|抽奖|转盘|骰子/gi, en: 'random picker', zh: '转盘 抽奖' },
  { re: /비밀번호|패스워드|암호\s*생성|비번|password|密码生成|密碼生成|密码|密碼/gi, en: 'password generator', zh: '密码生成' },
  { re: /json|제이슨|포맷터|정렬기|json\s*formatter|格式化/gi, en: 'json formatter', zh: 'json 格式化' },
  { re: /qr|큐알|바코드|qrcode|barcode|二维码|二維碼/gi, en: 'qr code', zh: '二维码' },
  { re: /그림판|그리기|드로잉|스케치|화이트보드|서명|사인\s*패드|drawing|whiteboard|signature|画板|白板|签名/gi, en: 'drawing board', zh: '画板' },
  { re: /날씨|기온|예보|weather|天气|天氣|天気/gi, en: 'weather app', zh: '天气' },
  { re: /메트로놈|백색\s*소음|화이트\s*노이즈|metronome|white\s*noise|节拍器|白噪音/gi, en: 'metronome', zh: '节拍器' },
  { re: /음악|오디오|사운드|플레이어|audio\s*player|music\s*player|播放器|音乐/gi, en: 'audio player', zh: '音乐播放器' },
  { re: /타자|타이핑|typing|wpm|打字/gi, en: 'typing test', zh: '打字练习' },
  { re: /테트리스|tetris|俄罗斯方块/gi, en: 'tetris', zh: '俄罗斯方块' },
  { re: /스네이크|뱀\s*게임|snake|贪吃蛇/gi, en: 'snake game', zh: '贪吃蛇' },
  { re: /지뢰\s*찾기|minesweeper|扫雷/gi, en: 'minesweeper', zh: '扫雷' },
  { re: /틱택토|오목|tic\s*tac\s*toe|井字棋|五子棋/gi, en: 'tic tac toe', zh: '五子棋' },
  { re: /2048|퍼즐|게임|game|小游戏|小遊戲|游戏|遊戲/gi, en: 'mini game', zh: '小游戏' },
  { re: /모달|팝업|modal|dialog|弹窗|彈窗/gi, en: 'modal dialog', zh: '弹窗' },
  { re: /슬라이더|캐러셀|carousel|slider|轮播|輪播/gi, en: 'carousel slider', zh: '轮播' },
  { re: /토스트|알림|toast|notification|提示|通知/gi, en: 'toast notification', zh: '消息提示' },
  { re: /표|테이블|csv|스프레드시트|엑셀|table|spreadsheet|表格/gi, en: 'data table', zh: '表格' },
  { re: /이미지\s*압축|이미지\s*편집|사진\s*편집|리사이즈|크기\s*조절|자르기|image\s*compress|image\s*editor|图片压缩|图片编辑/gi, en: 'image compressor', zh: '图片压缩' },
  { re: /정규식|regex|텍스트\s*비교|diff|base64|正则|对比/gi, en: 'regex tester', zh: '正则 测试' },
  { re: /습관|루틴|트래커|출석|habit\s*tracker|习惯|打卡/gi, en: 'habit tracker', zh: '习惯打卡' },
  { re: /칸반|보드|kanban|看板/gi, en: 'kanban board', zh: '看板' },
  { re: /가계부|지출|예산|expense\s*tracker|budget|记账/gi, en: 'expense tracker', zh: '记账' },
  { re: /채팅|메신저|chat|聊天/gi, en: 'chat app', zh: '聊天' },
  { re: /지도|맵|위치|map|地图/gi, en: 'interactive map', zh: '地图' },
  { re: /pdf|문서\s*뷰어|뷰어|viewer/gi, en: 'pdf viewer', zh: 'pdf 阅读器' },
  { re: /번역기|번역|translator|翻译/gi, en: 'translator', zh: '翻译' },
  { re: /검색|필터|search|搜索/gi, en: 'search filter', zh: '搜索' },
  { re: /이모지|emoji|表情/gi, en: 'emoji picker', zh: '表情' },
  { re: /카메라|웹캠|사진|camera|webcam|相机/gi, en: 'camera app', zh: '相机' },
  { re: /음성|녹음|voice|recorder|录音/gi, en: 'voice recorder', zh: '录音' },
  { re: /대시보드|dashboard|仪表盘/gi, en: 'dashboard', zh: '仪表盘' },
  { re: /에디터|편집기|editor/gi, en: 'editor', zh: '编辑器' },
  { re: /태그|하이라이트|tag|highlight|标签/gi, en: 'tag filter', zh: '标签' },
  { re: /바닐라\s*js|자바스크립트|웹\s*컴포넌트|위젯|단일\s*html|原生\s*js|组件|組件|小工具/gi, en: 'vanilla js', zh: '原生js' },
];

export interface TranslatedQueryResult {
  apiQuery: string;
  enQuery: string;
  zhQuery: string;
  label: string;
  translated: boolean;
}

/**
 * Translates Korean/Japanese/Chinese/English query text into BOTH English and Chinese
 * GitHub search terms so Korean queries find great English and Chinese repos alike.
 */
export function translateSearchQuery(rawQuery = ''): TranslatedQueryResult {
  const trimmed = String(rawQuery || '').trim();
  if (!trimmed) {
    return { apiQuery: '', enQuery: '', zhQuery: '', label: '', translated: false };
  }

  let enParts: string[] = [];
  let zhParts: string[] = [];
  let enWorking = trimmed;
  let matchedAny = false;

  for (const entry of QUERY_TERMS) {
    // Reset stateful global regexes
    entry.re.lastIndex = 0;
    if (entry.re.test(trimmed)) {
      matchedAny = true;
      enParts.push(entry.en);
      zhParts.push(entry.zh);
      entry.re.lastIndex = 0;
      enWorking = enWorking.replace(entry.re, ' ');
    }
  }

  // Keep any explicit English/model tokens (skip bare numbers like '25' from '25분', keep '2048'/'base64'/'html5')
  const leftoverAscii = enWorking
    .replace(/[가-힣ㄱ-ㅎㅏ-ㅣ\u4e00-\u9fff\u3040-\u30ff]+/g, ' ')
    .replace(/\b\d{1,3}\b/g, ' ')
    .replace(/[^A-Za-z0-9+.#\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (leftoverAscii && !enParts.some((p) => p.toLowerCase().includes(leftoverAscii.toLowerCase()))) {
    enParts.push(leftoverAscii);
  }

  // Deduplicate words nicely and keep queries concise (1-3 terms) for high GitHub recall
  const uniqEn = Array.from(new Set(enParts.join(' ').split(/\s+/).filter(Boolean)));
  const uniqZh = Array.from(new Set(zhParts.join(' ').split(/\s+/).filter(Boolean)));

  const hasNonAsciiOnly = !leftoverAscii && !matchedAny;
  const enQuery =
    uniqEn.slice(0, 3).join(' ') ||
    (hasNonAsciiOnly ? 'web app widget' : trimmed);
  const zhQuery = uniqZh.slice(0, 2).join(' ');

  const changed =
    enQuery.toLowerCase() !== trimmed.toLowerCase() || Boolean(zhQuery);
  const label = zhQuery
    ? `"${trimmed}" → EN "${enQuery}" · ZH "${zhQuery}"`
    : changed
      ? `"${trimmed}" → "${enQuery}"`
      : `"${trimmed}"`;

  return {
    apiQuery: enQuery,
    enQuery,
    zhQuery,
    label,
    translated: changed,
  };
}

export function detectTextLanguage(text = ''): 'ko' | 'en' | 'zh' | 'mixed' {
  const s = String(text || '');
  const koCount = (s.match(/[가-힣]/g) || []).length;
  const zhCount = (s.match(/[\u4e00-\u9fff]/g) || []).length;
  const enCount = (s.match(/[A-Za-z]/g) || []).length;

  if (koCount > 0 && zhCount === 0 && enCount <= Math.max(6, koCount * 0.4)) return 'ko';
  if (zhCount >= 2 && enCount < zhCount * 3) return 'zh';
  if (koCount >= 2 && (zhCount > 0 || enCount > 6)) return 'mixed';
  if (enCount > 0) return 'en';
  return 'ko';
}

// Ordered longest-phrase-first so multi-word English phrases translate naturally
const EN_TO_KO_PHRASES: Array<[RegExp, string]> = [
  [/\bno dependencies required\b|\bzero dependencies\b|\bno dependencies\b|\bwithout dependencies\b|\bdependency[- ]free\b/gi, '외부 의존성 없음'],
  [/\bbuilt with html,?\s*css,?\s*and (?:vanilla )?(?:javascript|js)\b/gi, 'HTML·CSS·순수 JS로 제작'],
  [/\bwritten in (?:vanilla )?(?:javascript|js)\b/gi, '순수 JS로 작성'],
  [/\bmade with (?:vanilla )?(?:javascript|js)\b/gi, '순수 JS로 제작'],
  [/\bbuilt with (?:vanilla )?(?:javascript|js)\b/gi, '순수 JS로 제작'],
  [/\bpowered by\b/gi, '기반:'],
  [/\binspired by\b/gi, '영감:'],
  [/\bcopy to clipboard\b/gi, '클립보드 복사'],
  [/\bdrag and drop\b|\bdrag & drop\b/gi, '드래그 앤 드롭'],
  [/\bsingle[- ]page (?:web )?(?:app|application)\b|\bspa\b/gi, '단일 페이지 웹 앱'],
  [/\bsingle[- ]file\b/gi, '단일 파일'],
  [/\bopen[- ]source\b|\bopen source\b/gi, '오픈소스'],
  [/\bfree and open[- ]source\b/gi, '무료 오픈소스'],
  [/\breal[- ]time\b/gi, '실시간'],
  [/\bcross[- ]platform\b/gi, '크로스 플랫폼'],
  [/\bmobile[- ]friendly\b/gi, '모바일 친화'],
  [/\buser[- ]friendly\b|\beasy[- ]to[- ]use\b|\beasy to use\b|\bsimple to use\b/gi, '사용하기 쉬운'],
  [/\bbrowser[- ]based\b|\bin the browser\b|\bin your browser\b|\bright in your browser\b|\bfor the browser\b/gi, '브라우저 기반'],
  [/\bclient[- ]side\b/gi, '클라이언트 전용'],
  [/\boffline[- ]first\b/gi, '오프라인 우선'],
  [/\bdark mode\b|\bdark theme\b/gi, '다크 모드'],
  [/\blight mode\b|\blight theme\b/gi, '라이트 모드'],
  [/\blocal\s?storage\b/gi, '로컬 저장소'],
  [/\bweb app(?:lication)?\b/gi, '웹 앱'],
  [/\bdesktop app(?:lication)?\b/gi, '데스크톱 앱'],
  [/\bmobile app(?:lication)?\b/gi, '모바일 앱'],
  [/\bprogressive web app\b/gi, 'PWA 웹 앱'],
  [/\bvanilla\s+(?:javascript|js)\b|\bpure\s+(?:javascript|js)\b/gi, '순수 JS'],
  [/\btodo\s*list\b|\bto-do\s*list\b/gi, '할 일 목록'],
  [/\btask\s*manager\b/gi, '할 일 관리자'],
  [/\bcolor\s*picker\b/gi, '컬러 피커'],
  [/\bqr\s*code\b/gi, 'QR 코드'],
  [/\bpassword\s*generator\b/gi, '비밀번호 생성기'],
  [/\bunit\s*converter\b/gi, '단위 변환기'],
  [/\bcurrency\s*converter\b/gi, '환율 변환기'],
  [/\btemperature\s*converter\b/gi, '온도 변환기'],
  [/\bword\s*counter\b/gi, '글자·단어 수 계산기'],
  [/\bcharacter\s*counter\b/gi, '글자 수 계산기'],
  [/\brandom\s*picker\b/gi, '랜덤 추첨기'],
  [/\bspin(?:ning)?\s*wheel\b/gi, '돌림판 룰렛'],
  [/\bmarkdown\s*editor\b/gi, '마크다운 에디터'],
  [/\bimage\s*compressor\b/gi, '이미지 압축기'],
  [/\bimage\s*editor\b/gi, '이미지 편집기'],
  [/\bsignature\s*pad\b/gi, '서명 패드'],
  [/\bdrawing\s*(?:app|board|canvas)\b/gi, '그림판'],
  [/\bwhite\s*noise\b/gi, '백색 소음'],
  [/\btyping\s*test\b/gi, '타자 속도 측정'],
  [/\bhabit\s*tracker\b/gi, '습관 트래커'],
  [/\bexpense\s*tracker\b/gi, '가계부'],
  [/\bmini\s*game\b/gi, '미니 게임'],
  [/\bmemory\s*game\b/gi, '기억력 게임'],
  [/\btoast\s*notification\b/gi, '토스트 알림'],
  [/\bdata\s*table\b/gi, '데이터 표'],
  [/\bcsv\s*viewer\b/gi, 'CSV 뷰어'],
  [/\bjson\s*formatter\b/gi, 'JSON 정렬기'],
  [/\bregex\s*tester\b/gi, '정규식 테스트기'],
  [/\bsupports?\b/gi, '지원:'],
  [/\bfeatures?:?\b/gi, '기능:'],
  [/\ballows? you to\b/gi, '지원 기능:'],
  [/\bdesigned for\b/gi, '용도:'],
  [/\bbuilt with\b|\bmade with\b|\bcreated with\b|\bwritten in\b/gi, '제작 기술:'],
  [/\bstopwatch\b/gi, '스톱워치'],
  [/\bcountdown\b/gi, '카운트다운'],
  [/\bpomodoro\b/gi, '포모도로'],
  [/\btimer\b/gi, '타이머'],
  [/\bcounter\b/gi, '카운터'],
  [/\bchecklist\b/gi, '체크리스트'],
  [/\btodo\b/gi, '할 일'],
  [/\bcalculator\b/gi, '계산기'],
  [/\bconverter\b/gi, '변환기'],
  [/\bgenerator\b/gi, '생성기'],
  [/\bformatter\b/gi, '정렬기'],
  [/\bvalidator\b/gi, '검사기'],
  [/\bcompressor\b/gi, '압축기'],
  [/\beditor\b/gi, '에디터'],
  [/\bviewer\b/gi, '뷰어'],
  [/\bpreview\b/gi, '미리보기'],
  [/\btracker\b/gi, '트래커'],
  [/\bmanager\b/gi, '관리자'],
  [/\bdashboard\b/gi, '대시보드'],
  [/\bcalendar\b/gi, '달력'],
  [/\bclock\b/gi, '시계'],
  [/\balarm\b/gi, '알람'],
  [/\bchart\b|\bgraph\b/gi, '차트'],
  [/\bweather\b/gi, '날씨'],
  [/\bquiz\b/gi, '퀴즈'],
  [/\bflashcards?\b/gi, '플래시카드'],
  [/\bnotes?\b/gi, '메모'],
  [/\bnotepad\b/gi, '메모장'],
  [/\bmarkdown\b/gi, '마크다운'],
  [/\bpalette\b/gi, '팔레트'],
  [/\bgradient\b/gi, '그라데이션'],
  [/\bpicker\b/gi, '선택기'],
  [/\bcarousel\b/gi, '캐러셀'],
  [/\bslider\b/gi, '슬라이더'],
  [/\bmodal\b|\bpopup\b/gi, '모달'],
  [/\bnotification\b/gi, '알림'],
  [/\bsearch\b/gi, '검색'],
  [/\bfilter\b/gi, '필터'],
  [/\bsort\b/gi, '정렬'],
  [/\bspreadsheet\b/gi, '스프레드시트'],
  [/\btable\b/gi, '표'],
  [/\bwhiteboard\b/gi, '화이트보드'],
  [/\bcanvas\b/gi, '캔버스'],
  [/\bmetronome\b/gi, '메트로놈'],
  [/\baudio\b/gi, '오디오'],
  [/\bmusic\b/gi, '음악'],
  [/\bplayer\b/gi, '플레이어'],
  [/\brecorder\b/gi, '녹음기'],
  [/\bvideo\b/gi, '비디오'],
  [/\bimage\b/gi, '이미지'],
  [/\bphoto\b/gi, '사진'],
  [/\bbarcode\b/gi, '바코드'],
  [/\bpassword\b/gi, '비밀번호'],
  [/\bencryption\b/gi, '암호화'],
  [/\btranslator\b/gi, '번역기'],
  [/\bemoji\b/gi, '이모지'],
  [/\bkanban\b/gi, '칸반'],
  [/\bgame\b/gi, '게임'],
  [/\bpuzzle\b/gi, '퍼즐'],
  [/\bwidget\b/gi, '위젯'],
  [/\bcomponent\b/gi, '컴포넌트'],
  [/\bplugin\b/gi, '플러그인'],
  [/\bextension\b/gi, '확장 프로그램'],
  [/\blibrary\b/gi, '라이브러리'],
  [/\bframework\b/gi, '프레임워크'],
  [/\btemplate\b/gi, '템플릿'],
  [/\btool\b|\butility\b/gi, '도구'],
  [/\bstudio\b/gi, '스튜디오'],
  [/\blightweight\b/gi, '경량'],
  [/\bminimalist\b|\bminimal\b/gi, '미니멀'],
  [/\bmodern\b/gi, '모던'],
  [/\bclean\b/gi, '깔끔한'],
  [/\bsimple\b/gi, '간단한'],
  [/\bbeautiful\b|\belegant\b/gi, '세련된'],
  [/\bresponsive\b/gi, '반응형'],
  [/\binteractive\b/gi, '인터랙티브'],
  [/\bcustomizable\b/gi, '커스터마이즈 가능한'],
  [/\bportable\b/gi, '휴대용'],
  [/\boffline\b/gi, '오프라인'],
  [/\bfast\b|\bquick\b/gi, '빠른'],
  [/\btiny\b|\bsmall\b|\bcompact\b/gi, '소형'],
  [/\bfree\b/gi, '무료'],
  [/\bpowerful\b/gi, '강력한'],
  [/\bjavascript\b/gi, '자바스크립트'],
  [/\btypescript\b/gi, '타입스크립트'],
  [/\bapp\b|\bapplication\b/gi, '앱'],
  [/\bwebsite\b/gi, '웹사이트'],
  [/\bproject\b/gi, '프로젝트'],
  [/\bhistory\b/gi, '기록'],
  [/\bexport\b/gi, '내보내기'],
  [/\bimport\b/gi, '가져오기'],
  [/\btheme\b/gi, '테마'],
  [/\bcustom\b/gi, '맞춤'],
  [/\busing\b/gi, '사용:'],
  [/\bwith\b/gi, '·'],
  [/\band\b/gi, '및'],
  [/\bfor\b/gi, '용'],
  [/\b(?:a|an|the)\b/gi, ' '],
];

// Ordered longest-phrase-first for Simplified + Traditional Chinese descriptions
const ZH_TO_KO_PHRASES: Array<[RegExp, string]> = [
  [/这是一个|這是一個|这是一个使用|这是一个基于/g, ''],
  [/基于/g, '기반 '],
  [/使用/g, '사용 '],
  [/实现的|實現的/g, '구현된 '],
  [/实现|實現/g, '구현'],
  [/打造的/g, '제작한 '],
  [/开发的|開發的/g, '개발한 '],
  [/开发|開發/g, '개발'],
  [/构建|構建/g, '구축'],
  [/支持科学计算|支持科學計算/g, '과학 계산 지원'],
  [/历史记录|歷史記錄/g, '기록 저장'],
  [/无需依赖|無需依賴|零依赖|零依賴|无依赖|無依賴/g, '외부 의존성 없음'],
  [/纯前端|純前端/g, '순수 프론트엔드'],
  [/原生\s*js|原生\s*javascript/gi, '순수 JS'],
  [/单文件|單文件/g, '단일 파일'],
  [/单页应用|單頁應用/g, '단일 페이지 앱'],
  [/开源免费|開源免費|免费开源|免費開源/g, '무료 오픈소스'],
  [/开源|開源/g, '오픈소스'],
  [/免费|免費/g, '무료'],
  [/轻量级|輕量級|轻量|輕量/g, '경량'],
  [/简洁|簡潔/g, '깔끔한'],
  [/简易|簡易|简单|簡單/g, '간단한'],
  [/美观|美觀/g, '미려한'],
  [/现代|現代/g, '모던'],
  [/极简|極簡/g, '미니멀'],
  [/功能强大|功能強大|强大|強大/g, '강력한'],
  [/高效/g, '고효율'],
  [/快速/g, '빠른'],
  [/响应式|響應式/g, '반응형'],
  [/移动端|移動端/g, '모바일'],
  [/跨平台/g, '크로스 플랫폼'],
  [/浏览器|瀏覽器/g, '브라우저'],
  [/离线|離線/g, '오프라인'],
  [/本地存储|本地存儲/g, '로컬 저장소'],
  [/实时|實時/g, '실시간'],
  [/可视化|可視化/g, '시각화'],
  [/拖拽|拖放/g, '드래그 앤 드롭'],
  [/深色模式|暗黑模式/g, '다크 모드'],
  [/浅色模式|亮色模式/g, '라이트 모드'],
  [/自定义|自定義|可定制|可定製/g, '커스터마이즈'],
  [/交互式/g, '인터랙티브'],
  [/支持/g, '지원 '],
  [/包含/g, '포함 '],
  [/提供/g, '제공 '],
  [/无需|無需/g, '불필요 '],
  [/一键|一鍵/g, '원클릭 '],
  [/复制|複製/g, '복사'],
  [/剪贴板|剪貼板/g, '클립보드'],
  [/导出|導出/g, '내보내기'],
  [/导入|導入/g, '가져오기'],
  [/待办事项|待辦事項|待办|待辦/g, '할 일 목록'],
  [/番茄钟|番茄鐘/g, '포모도로 타이머'],
  [/倒计时|倒計時/g, '카운트다운'],
  [/计时器|計時器/g, '타이머'],
  [/秒表|碼表/g, '스톱워치'],
  [/计数器|計數器/g, '카운터'],
  [/计算器|計算器/g, '계산기'],
  [/备忘录|備忘錄/g, '메모장'],
  [/便利贴|便利貼/g, '포스트잇 메모'],
  [/笔记|筆記/g, '노트'],
  [/任务|任務/g, '할 일'],
  [/清单|清單/g, '체크리스트'],
  [/密码生成|密碼生成/g, '비밀번호 생성'],
  [/密码|密碼/g, '비밀번호'],
  [/二维码|二維碼/g, 'QR 코드'],
  [/条形码|條形碼/g, '바코드'],
  [/单位转换|單位轉換/g, '단위 변환'],
  [/转换器|轉換器/g, '변환기'],
  [/生成器/g, '생성기'],
  [/编辑器|編輯器/g, '에디터'],
  [/查看器|閱讀器|阅读器/g, '뷰어'],
  [/播放器/g, '플레이어'],
  [/预览|預覽/g, '미리보기'],
  [/取色器|颜色选择器|顏色選擇器/g, '컬러 피커'],
  [/调色板|調色板/g, '팔레트'],
  [/渐变|漸變/g, '그라데이션'],
  [/画板|畫板|白板/g, '그림판'],
  [/绘图|繪圖/g, '그리기'],
  [/签名|簽名/g, '서명'],
  [/日历|日曆/g, '달력'],
  [/时钟|時鐘/g, '시계'],
  [/闹钟|鬧鐘/g, '알람'],
  [/天气|天氣/g, '날씨'],
  [/预报|預報/g, '예보'],
  [/图表|圖表/g, '차트'],
  [/统计|統計/g, '통계'],
  [/数据|數據/g, '데이터'],
  [/表格/g, '표'],
  [/搜索/g, '검색'],
  [/筛选|篩選/g, '필터'],
  [/排序/g, '정렬'],
  [/弹窗|彈窗/g, '팝업'],
  [/提示|通知/g, '알림'],
  [/轮播|輪播/g, '캐러셀'],
  [/滑块|滑塊/g, '슬라이더'],
  [/图片压缩|圖片壓縮/g, '이미지 압축'],
  [/图片|圖片/g, '이미지'],
  [/压缩|壓縮/g, '압축'],
  [/裁剪/g, '자르기'],
  [/视频|視頻/g, '비디오'],
  [/音频|音頻/g, '오디오'],
  [/音乐|音樂/g, '음악'],
  [/节拍器|節拍器/g, '메트로놈'],
  [/白噪音/g, '백색 소음'],
  [/贪吃蛇|貪吃蛇/g, '스네이크 게임'],
  [/俄罗斯方块|俄羅斯方塊/g, '테트리스'],
  [/扫雷|掃雷/g, '지뢰 찾기'],
  [/五子棋/g, '오목'],
  [/井字棋/g, '틱택토'],
  [/小游戏|小遊戲|游戏|遊戲/g, '미니 게임'],
  [/测验|測驗/g, '퀴즈'],
  [/抽认卡|抽認卡/g, '플래시카드'],
  [/打字/g, '타자'],
  [/测速|測速/g, '속도 측정'],
  [/正则|正則/g, '정규식'],
  [/格式化/g, '정렬'],
  [/校验|校驗/g, '검사'],
  [/编码|編碼/g, '인코딩'],
  [/解码|解碼/g, '디코딩'],
  [/字数统计|字數統計/g, '글자 수 계산'],
  [/随机|隨機/g, '랜덤'],
  [/抽奖|抽獎/g, '추첨'],
  [/转盘|轉盤/g, '룰렛'],
  [/骰子/g, '주사위'],
  [/习惯|習慣/g, '습관'],
  [/打卡/g, '체크'],
  [/记账|記賬/g, '가계부'],
  [/看板/g, '칸반'],
  [/聊天/g, '채팅'],
  [/地图|地圖/g, '지도'],
  [/翻译|翻譯/g, '번역'],
  [/小工具|工具/g, '도구'],
  [/网页应用|網頁應用|应用|應用/g, '앱'],
  [/网页|網頁|网站|網站/g, '웹'],
  [/项目|項目/g, '프로젝트'],
  [/插件/g, '플러그인'],
  [/组件|組件/g, '컴포넌트'],
  [/模板/g, '템플릿'],
  [/仪表盘|儀表盤/g, '대시보드'],
  [/系统|系統/g, '시스템'],
  [/管理/g, '관리'],
  [/工作室/g, '스튜디오'],
  [/图像|圖像/g, '이미지'],
  [/人工智能/g, 'AI'],
  [/中文|简体中文/g, '중국어'],
  [/英文/g, '영어'],
  [/多语言|多語言/g, '다국어'],
  [/一款|一个|一個|用于|用於|适合|適合|面向|这是|這是/g, ' '],
  [/等等/g, '등'],
  [/以及|和|与|與/g, ', '],
  [/的/g, ' '],
];

function polishTranslatedKo(text: string): string {
  return text
    .replace(/，/g, ', ')
    .replace(/。/g, '. ')
    .replace(/、/g, ', ')
    .replace(/：/g, ': ')
    .replace(/；/g, '; ')
    .replace(/（/g, ' (')
    .replace(/）/g, ') ')
    .replace(/！/g, '! ')
    .replace(/？/g, '? ')
    .replace(/【|「/g, '[')
    .replace(/】|」/g, ']')
    .replace(/([가-힣])([A-Za-z])/g, '$1 $2')
    .replace(/([A-Za-z])([가-힣])/g, '$1 $2')
    .replace(/\s+,/g, ',')
    .replace(/\s+\./g, '.')
    .replace(/,\s*,+/g, ', ')
    .replace(/·\s*·+/g, '· ')
    .replace(/:\s*:/g, ':')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,·:]+|[\s,]+$/g, '')
    .trim();
}

export function translateRepoDescriptionToKo(desc: string | null): string {
  const text = String(desc || '').trim();
  if (!text) return '설명이 등록되지 않은 저장소입니다.';

  // Check cached online translation first!
  const cachedOnline = readTransCache(text);
  if (cachedOnline) return cachedOnline;

  const lang = detectTextLanguage(text);
  if (lang === 'ko') return text;

  let out = text;

  // Apply Chinese translations if CJK present (pad with space so compound tokens stay readable)
  if (/[\u4e00-\u9fff]/.test(out)) {
    for (const [re, ko] of ZH_TO_KO_PHRASES) {
      out = out.replace(re, ko ? ` ${ko} ` : ' ');
    }
  }

  // Always apply English phrase/term translations (handles mixed Korean+English or Chinese+English too!)
  if (/[A-Za-z]/.test(out)) {
    for (const [re, ko] of EN_TO_KO_PHRASES) {
      out = out.replace(re, ko);
    }
  }

  return polishTranslatedKo(out) || text;
}

/**
 * Optional online precision translation to Korean via CORS-friendly MyMemory API.
 * Strictly cached in localStorage and silently falls back to local dictionary on any failure.
 */
export async function translateTextOnlineToKo(text: string): Promise<string> {
  const clean = String(text || '').trim();
  if (!clean) return '설명이 등록되지 않은 저장소입니다.';

  const cached = readTransCache(clean);
  if (cached) return cached;

  const lang = detectTextLanguage(clean);
  if (lang === 'ko') return clean;

  const srcLang = lang === 'zh' ? 'zh-CN' : 'en';
  const snippet = clean.slice(0, 320);

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(snippet)}&langpair=${srcLang}|ko`;
    const res = await fetch(url);
    if (!res.ok) return translateRepoDescriptionToKo(clean);
    const data = (await res.json()) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    };
    const translated = data?.responseData?.translatedText?.trim();
    if (
      data?.responseStatus === 200 &&
      translated &&
      !/MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(translated)
    ) {
      writeTransCache(clean, translated);
      return translated;
    }
  } catch {
    // Offline or blocked — keep local instant translation
  }
  return translateRepoDescriptionToKo(clean);
}

function scoreRepository(repo: GitHubRepo): { score: number; reasons: string[] } {
  let score = 50;
  const reasons: string[] = [];
  const desc = (repo.description || '').toLowerCase();
  const name = repo.full_name.toLowerCase();
  const topics = (repo.topics || []).join(' ').toLowerCase();
  const hay = `${name} ${desc} ${topics}`;

  if (/vanilla|no-dep|zero-dep|single[- ]file|pure js|html5|原生/.test(hay)) {
    score += 20;
    reasons.push('순수 JS/경량');
  }
  if (/react|vue|angular|svelte|next\.js|nuxt|webpack|vite/.test(hay)) {
    score -= 18;
    reasons.push('프레임워크 의존 주의');
  }
  if (repo.size > 0 && repo.size <= 500) {
    score += 12;
    reasons.push('소형 저장소');
  } else if (repo.size > 5000) {
    score -= 8;
  }

  const lic = repo.license?.spdx_id;
  if (lic && ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'Unlicense'].includes(lic)) {
    score += 10;
    reasons.push(`${lic} 허용 라이선스`);
  }

  if (repo.stargazers_count >= 100) score += 8;
  else if (repo.stargazers_count >= 20) score += 4;

  const clamped = Math.max(10, Math.min(99, score));
  return { score: clamped, reasons };
}

export interface SearchFilterOptions {
  sort: 'stars' | 'updated' | 'best';
  licenseFilter: 'all' | 'MIT' | 'Apache-2.0' | 'BSD-3-Clause';
  vanillaOnly: boolean;
  includeChinese: boolean;
}

export interface SearchGitHubResponse {
  results: RepoSearchResult[];
  queryLabel: string;
  usedQuery: string;
  totalCount: number;
  page: number;
  hasMore: boolean;
  fromCache: boolean;
  relaxedFallback?: boolean;
  chineseCount?: number;
}

interface RawSearchPage {
  results: RepoSearchResult[];
  totalCount: number;
  fromCache: boolean;
}

function mergeUniqueResults(
  primary: RepoSearchResult[],
  secondary: RepoSearchResult[]
): RepoSearchResult[] {
  const seen = new Set<number>();
  const merged: RepoSearchResult[] = [];
  for (const item of [...primary, ...secondary]) {
    if (!seen.has(item.repo.id)) {
      seen.add(item.repo.id);
      merged.push(item);
    }
  }
  return merged.sort(
    (a, b) =>
      b.compatibilityScore - a.compatibilityScore ||
      b.repo.stargazers_count - a.repo.stargazers_count
  );
}

function buildBroadenedQuery(query: string): string {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return query.trim();
  return words.slice(0, Math.min(2, words.length - 1)).join(' ');
}

export async function searchGitHubRepos(
  rawKeyword: string,
  filters: SearchFilterOptions,
  signal?: AbortSignal,
  page = 1
): Promise<SearchGitHubResponse> {
  // Analyze raw keyword FIRST so we keep Chinese translations derived from Korean words
  const directTranslated = translateSearchQuery(rawKeyword);
  const intent = analyzeFeatureIntent(rawKeyword);
  const enTranslated = translateSearchQuery(intent.primaryGithubQuery || rawKeyword);

  const enQuery = enTranslated.enQuery || directTranslated.enQuery;
  const zhQuery = directTranslated.zhQuery || enTranslated.zhQuery;

  if (!enQuery && !zhQuery) {
    return {
      results: [],
      queryLabel: '',
      usedQuery: '',
      totalCount: 0,
      page,
      hasMore: false,
      fromCache: false,
    };
  }

  const runQuery = async (
    baseQuery: string,
    useVanilla: boolean,
    license: SearchFilterOptions['licenseFilter'],
    includeHtmlLang: boolean,
    targetPage: number,
    matchedLang: 'EN' | 'ZH'
  ): Promise<RawSearchPage> => {
    const parts = [baseQuery.trim()];
    if (useVanilla) parts.push(matchedLang === 'ZH' ? '原生' : 'vanilla');
    parts.push(
      includeHtmlLang ? 'language:javascript language:html' : 'language:javascript'
    );
    if (license !== 'all') {
      parts.push(`license:${license.toLowerCase()}`);
    }
    const fullQ = parts.join(' ');
    const sortParam = filters.sort === 'best' ? '' : `&sort=${filters.sort}&order=desc`;
    const cacheKey = `${fullQ}|${filters.sort}|p${targetPage}|n${DEFAULT_PER_PAGE}`;
    const cached = readCache<{ results: RepoSearchResult[]; totalCount: number }>(cacheKey);
    if (cached) {
      return {
        results: cached.results.map((r) => ({ ...r, matchedLang })),
        totalCount: cached.totalCount,
        fromCache: true,
      };
    }

    const apiUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(fullQ)}${sortParam}&per_page=${DEFAULT_PER_PAGE}&page=${targetPage}`;
    const res = await fetch(apiUrl, {
      headers: { Accept: 'application/vnd.github+json' },
      signal,
    });

    if (!res.ok) {
      if (res.status === 403 || res.status === 429) {
        const resetHeader = res.headers.get('x-ratelimit-reset');
        let waitMsg = '잠시 후 다시 시도해 주세요.';
        if (resetHeader) {
          const secs = Math.max(1, Math.round(Number(resetHeader) - Date.now() / 1000));
          waitMsg = `약 ${secs}초 후 초기화됩니다.`;
        }
        throw new Error(`GitHub API 요청 한도에 도달했습니다 (${waitMsg}).`);
      }
      throw new Error(`GitHub 검색 실패 (HTTP ${res.status})`);
    }

    const data = (await res.json()) as {
      items?: GitHubRepo[];
      total_count?: number;
    };
    const items = Array.isArray(data.items) ? data.items : [];
    const totalCount =
      typeof data.total_count === 'number' ? data.total_count : items.length;

    const results: RepoSearchResult[] = items
      .map((repo) => {
        const lic =
          repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
            ? repo.license.spdx_id
            : 'UNKNOWN';
        const scored = scoreRepository(repo);
        return {
          repo,
          translatedDesc: translateRepoDescriptionToKo(repo.description),
          descLang: detectTextLanguage(repo.description || ''),
          matchedLang,
          licenseLabel: lic,
          compatibilityScore: scored.score,
          compatibilityReasons: scored.reasons,
        };
      })
      .sort(
        (a, b) =>
          b.compatibilityScore - a.compatibilityScore ||
          b.repo.stargazers_count - a.repo.stargazers_count
      );

    writeCache(cacheKey, { results, totalCount });
    return { results, totalCount, fromCache: false };
  };

  // Attempt 1: high-recall English JS + HTML search
  const first = await runQuery(
    enQuery,
    filters.vanillaOnly,
    filters.licenseFilter,
    true,
    page,
    'EN'
  );

  let combinedResults = first.results;
  let totalCount = first.totalCount;
  let fromCache = first.fromCache;
  let relaxedFallback = false;
  let chineseCount = 0;

  // Attempt 2 (page 1): merge Chinese translated repo search when enabled & zhQuery available
  const shouldSearchChinese =
    page === 1 &&
    filters.includeChinese &&
    Boolean(zhQuery) &&
    zhQuery.toLowerCase() !== enQuery.toLowerCase();

  if (shouldSearchChinese) {
    try {
      const zhPage = await runQuery(
        zhQuery,
        false,
        filters.licenseFilter,
        true,
        1,
        'ZH'
      );
      const beforeIds = new Set(combinedResults.map((r) => r.repo.id));
      const newZh = zhPage.results.filter((r) => !beforeIds.has(r.repo.id));
      chineseCount = newZh.length;
      combinedResults = mergeUniqueResults(combinedResults, zhPage.results);
      totalCount = Math.max(totalCount, zhPage.totalCount, combinedResults.length);
      fromCache = fromCache && zhPage.fromCache;
    } catch {
      // Gracefully keep English hits if Chinese search hits rate limit
    }
  }

  // Attempt 3: if still fewer than 10 hits on page 1, broaden English query once and merge
  if (page === 1 && combinedResults.length < 10) {
    const candidatePool = [
      intent.githubQueryCandidates[1],
      buildBroadenedQuery(enQuery),
    ].filter((q): q is string => Boolean(q && q.trim()));
    const fallbackQuery =
      candidatePool.find((q) => q.toLowerCase() !== enQuery.toLowerCase()) || enQuery;

    try {
      const second = await runQuery(
        fallbackQuery,
        false,
        filters.licenseFilter === 'all'
          ? 'all'
          : combinedResults.length === 0
            ? 'all'
            : filters.licenseFilter,
        true,
        1,
        'EN'
      );
      combinedResults = mergeUniqueResults(combinedResults, second.results);
      totalCount = Math.max(totalCount, second.totalCount, combinedResults.length);
      fromCache = fromCache && second.fromCache;
      relaxedFallback = true;
    } catch {
      // Keep whatever results we already collected
    }
  }

  const queryLabel =
    shouldSearchChinese && zhQuery
      ? `"${rawKeyword.trim()}" → EN "${enQuery}" · ZH "${zhQuery}"`
      : enQuery.toLowerCase() !== rawKeyword.trim().toLowerCase()
        ? `"${rawKeyword.trim()}" → "${enQuery}"`
        : `"${enQuery}"`;

  return {
    results: combinedResults,
    queryLabel,
    usedQuery: enQuery,
    totalCount,
    page,
    hasMore: first.totalCount > page * DEFAULT_PER_PAGE && first.results.length > 0,
    fromCache,
    relaxedFallback,
    chineseCount,
  };
}

function getDirPath(filePath: string): string {
  const idx = filePath.lastIndexOf('/');
  return idx === -1 ? '' : filePath.slice(0, idx);
}

/**
 * Fetches repo file tree and groups JS/HTML/CSS files with auto-detected companion files
 * so importing a widget pulls its matching styles and markup together.
 */
export async function fetchRepoFiles(repo: GitHubRepo): Promise<GitHubTreeFile[]> {
  const branch = repo.default_branch || 'main';
  const cacheKey = `tree_${repo.full_name}_${branch}`;
  const cached = readCache<GitHubTreeFile[]>(cacheKey);
  if (cached) return cached;

  const treeUrl = `https://api.github.com/repos/${repo.full_name}/git/trees/${encodeURIComponent(branch)}?recursive=1`;
  const res = await fetch(treeUrl, {
    headers: { Accept: 'application/vnd.github+json' },
  });
  if (!res.ok) {
    throw new Error(`저장소 파일 목록 조회 실패 (HTTP ${res.status})`);
  }

  const data = (await res.json()) as {
    tree?: Array<{ path: string; type: string; size?: number }>;
  };
  const blobs = (Array.isArray(data.tree) ? data.tree : []).filter(
    (item) =>
      item.type === 'blob' &&
      /\.(html?|js|css)$/i.test(item.path) &&
      !/(node_modules\/|dist\/|build\/|test\/|spec\/|__tests__\/|\.min\.(js|css)$|(?:webpack|vite|babel|eslint|jest|postcss|tailwind|next|prettier|rollup|tsup|nuxt|svelte|astro)\.config\.)/i.test(
        item.path
      )
  );

  const cssByDir = new Map<string, string[]>();
  const htmlByDir = new Map<string, string[]>();
  blobs.forEach((b) => {
    const dir = getDirPath(b.path);
    if (/\.css$/i.test(b.path)) {
      const arr = cssByDir.get(dir) || [];
      arr.push(b.path);
      cssByDir.set(dir, arr);
    } else if (/\.html?$/i.test(b.path)) {
      const arr = htmlByDir.get(dir) || [];
      arr.push(b.path);
      htmlByDir.set(dir, arr);
    }
  });

  const files: GitHubTreeFile[] = blobs
    .map((b) => {
      const kind: 'html' | 'js' | 'css' = /\.html?$/i.test(b.path)
        ? 'html'
        : /\.css$/i.test(b.path)
          ? 'css'
          : 'js';
      const dir = getDirPath(b.path);
      const size = b.size || 0;
      let score = kind === 'html' ? 95 : kind === 'js' ? 80 : 60;
      if (/^index\.html$/i.test(b.path)) score += 15;
      if (/(main|app|script|widget|index)\.js$/i.test(b.path)) score += 10;
      if (!dir) score += 8;
      if (size > 0 && size <= 30000) score += 5;
      if (size > 150000) score -= 25;

      return {
        path: b.path,
        size,
        type: 'blob' as const,
        kind,
        companionCss: kind === 'js' ? (cssByDir.get(dir) || []).slice(0, 2) : undefined,
        companionHtml: kind === 'js' ? (htmlByDir.get(dir) || []).slice(0, 1) : undefined,
        score,
      };
    })
    .filter((f) => f.kind !== 'css')
    .sort((a, b) => b.score - a.score || a.size - b.size)
    .slice(0, 18);

  writeCache(cacheKey, files);
  return files;
}

/**
 * Normalizes any GitHub URL (raw, blob, jsdelivr) into raw fetch URLs + CDN fallback.
 */
export function normalizeSourceUrls(inputUrl = ''): {
  primaryUrl: string;
  fallbackUrl: string | null;
  fileName: string;
} {
  const t = inputUrl.trim();
  const blobMatch = t.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/i);
  if (blobMatch) {
    const [, user, repo, branch, filePath] = blobMatch;
    return {
      primaryUrl: `https://raw.githubusercontent.com/${user}/${repo}/${branch}/${filePath}`,
      fallbackUrl: `https://cdn.jsdelivr.net/gh/${user}/${repo}@${branch}/${filePath}`,
      fileName: filePath.split('/').pop() || 'module',
    };
  }

  const rawMatch = t.match(
    /^https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/i
  );
  if (rawMatch) {
    const [, user, repo, branch, filePath] = rawMatch;
    return {
      primaryUrl: t,
      fallbackUrl: `https://cdn.jsdelivr.net/gh/${user}/${repo}@${branch}/${filePath}`,
      fileName: filePath.split('/').pop() || 'module',
    };
  }

  let fileName = 'module';
  try {
    fileName = new URL(t).pathname.split('/').filter(Boolean).pop() || 'module';
  } catch {
    fileName = 'module';
  }

  return {
    primaryUrl: t,
    fallbackUrl: null,
    fileName,
  };
}

export async function fetchTextWithFallback(
  url: string
): Promise<{ text: string; resolvedUrl: string }> {
  const { primaryUrl, fallbackUrl } = normalizeSourceUrls(url);
  try {
    const res = await fetch(primaryUrl, { cache: 'no-store' });
    if (res.ok) {
      return { text: await res.text(), resolvedUrl: primaryUrl };
    }
    throw new Error(`HTTP ${res.status}`);
  } catch (primaryErr) {
    if (fallbackUrl) {
      const fbRes = await fetch(fallbackUrl, { cache: 'no-store' });
      if (fbRes.ok) {
        return { text: await fbRes.text(), resolvedUrl: fallbackUrl };
      }
    }
    throw primaryErr instanceof Error ? primaryErr : new Error('파일을 가져올 수 없습니다.');
  }
}

export function buildRawUrl(repoFullName: string, branch: string, filePath: string): string {
  return `https://raw.githubusercontent.com/${repoFullName}/${branch}/${filePath}`;
}
