/**
 * Natural-language feature intent search engine.
 * Lets users describe the feature they want in plain Korean, English, Chinese, or Japanese
 * (e.g. "25분 집중하고 쉬는 시간 알려주는 타이머", "비밀번호 랜덤으로 만들어주는 도구",
 * "타이머랑 할일목록 같이") and immediately maps it to:
 *   1. Verified built-in offline widgets (multi-intent supported!)
 *   2. Curated preset bundles
 *   3. Optimized GitHub search query candidates
 */

export interface IntentMatch {
  id: string;
  label: string;
  reason: string;
  builtinKey?: string;
  presetId?: string;
  githubQueries: string[];
  score: number;
}

export interface IntentAnalysis {
  rawQuery: string;
  isNaturalSentence: boolean;
  summary: string;
  matchedBuiltins: Array<{
    key: string;
    label: string;
    reason: string;
    score: number;
  }>;
  matchedPresets: Array<{
    presetId: string;
    label: string;
    score: number;
  }>;
  githubQueryCandidates: string[];
  primaryGithubQuery: string;
}

interface IntentRule {
  id: string;
  label: string;
  reason: string;
  keywords: RegExp[];
  boostPhrases?: RegExp[];
  builtinKey?: string;
  presetId?: string;
  githubQueries: string[];
}

const INTENT_RULES: IntentRule[] = [
  {
    id: 'focus_timer',
    label: '집중 타이머 · 스톱워치',
    reason: '시간 측정, 카운트다운, 집중/휴식 기능과 일치',
    keywords: [
      /타이머|스톱워치|초시계|뽀모도로|포모도로|카운트다운|알람|计时器|計時器|秒表|タイマー/i,
      /집중\s*시간|시간\s*재기|시간\s*측정|분\s*타이머|초\s*세기|휴식\s*시간|공부\s*시간|pomodoro|stopwatch|countdown|timer/i,
    ],
    boostPhrases: [/25분|집중하고|쉬는\s*시간|뽀모도로|스톱워치/i],
    builtinKey: 'focus_timer',
    githubQueries: ['pomodoro timer', 'stopwatch', 'countdown timer'],
  },
  {
    id: 'mini_checklist',
    label: '빠른 체크리스트',
    reason: '할 일 추가, 완료 체크, 삭제 기능과 일치',
    keywords: [
      /할\s*일|투두|체크리스트|체크\s*박스|todo|checklist|task|待办|待辦|清单|清單/i,
      /해야\s*할|일정\s*체크|완료\s*표시|목록\s*추가|장보기\s*목록|루틴\s*체크/i,
    ],
    boostPhrases: [/할\s*일\s*목록|완료\s*표시|체크해서/i],
    builtinKey: 'mini_checklist',
    githubQueries: ['todo list', 'checklist', 'task manager'],
  },
  {
    id: 'counter',
    label: '카운터 위젯',
    reason: '클릭/버튼으로 숫자를 올리고 내리는 기능과 일치',
    keywords: [
      /카운터|계수기|counter|tally|clicker|计数器|計數器|カウンター/i,
      /숫자\s*(올리|내리|증가|감소|세기|세는)|버튼.*숫자|클릭.*숫자|인원\s*세기|횟수\s*세기|점수\s*판/i,
    ],
    builtinKey: 'counter',
    githubQueries: ['counter app', 'click counter', 'scoreboard'],
  },
  {
    id: 'calculator',
    label: '안전 수식 계산기',
    reason: '사칙연산 및 수치 계산 기능과 일치',
    keywords: [
      /계산기|사칙\s*연산|더하기|빼기|곱하기|나누기|calculator|calc|计算器|計算器|電卓/i,
      /수식\s*계산|간단.*계산|금액\s*계산/i,
    ],
    builtinKey: 'calculator',
    githubQueries: ['calculator', 'scientific calculator', 'web calculator'],
  },
  {
    id: 'tip_split',
    label: '더치페이 · 비율 계산기',
    reason: '총액 나누기, 인원별 정산, 할인/팁 계산과 일치',
    keywords: [
      /더치\s*페이|엔빵|n빵|나눠\s*내|정산|할인\s*계산|퍼센트\s*계산|비율\s*계산|팁\s*계산|tip\s*calculator|split\s*bill|discount/i,
      /몇\s*명.*나누|인원.*나누|1인당|인당\s*얼마|세금\s*포함|부가세/i,
    ],
    boostPhrases: [/더치\s*페이|엔빵|n빵|나눠\s*내|1인당|인당\s*얼마|할인\s*계산|팁\s*계산/i],
    builtinKey: 'tip_split',
    githubQueries: ['tip calculator', 'bill split', 'discount calculator'],
  },
  {
    id: 'temp_converter',
    label: '온도·단위 변환기',
    reason: '온도, 거리, 무게 단위 변환 기능과 일치',
    keywords: [
      /단위\s*변환|변환기|온도\s*변환|섭씨|화씨|킬로|마일|파운드|converter|celsius|fahrenheit|unit/i,
      /단위\s*바꾸|환산|환율|currency|cm|inch|kg|lb|km|mi|转换器|轉換器/i,
    ],
    builtinKey: 'temp_converter',
    githubQueries: ['unit converter', 'temperature converter', 'currency converter'],
  },
  {
    id: 'password_gen',
    label: '비밀번호 생성기',
    reason: '안전한 랜덤 비밀번호 생성 및 강도 확인과 일치',
    keywords: [
      /비밀번호|패스워드|암호\s*생성|비번|password|passphrase|密码|密碼/i,
      /랜덤.*문자|보안.*키|강력한\s*암호|무작위.*암호/i,
    ],
    boostPhrases: [/비밀번호|패스워드|비번|password|암호/i],
    builtinKey: 'password_gen',
    githubQueries: ['password generator', 'passphrase generator', 'password strength'],
  },
  {
    id: 'word_counter',
    label: '글자 수 · 단어 수 계산기',
    reason: '텍스트 글자 수, 공백 제외, 줄 수, 읽기 시간 측정과 일치',
    keywords: [
      /글자\s*수|단어\s*수|문자\s*수|바이트\s*계산|공백\s*제외|자소서\s*글자|word\s*count|char\s*count|character\s*count/i,
      /텍스트\s*길이|읽기\s*시간|몇\s*자|줄\s*수\s*세기/i,
    ],
    builtinKey: 'word_counter',
    githubQueries: ['word counter', 'character counter', 'text analyzer'],
  },
  {
    id: 'random_picker',
    label: '랜덤 추첨 · 주사위 · 동전',
    reason: '항목 추첨, 룰렛, 주사위, 동전 던지기와 일치',
    keywords: [
      /랜덤|추첨|뽑기|룰렛|주사위|동전\s*던지|제비\s*뽑기|사다리|돌림판|dice|coin\s*flip|spinner|wheel|random\s*picker/i,
      /아무거나\s*골라|메뉴\s*추천|점심\s*메뉴|무작위\s*선택|복불복/i,
    ],
    builtinKey: 'random_picker',
    githubQueries: ['random picker', 'spin wheel', 'dice roller'],
  },
  {
    id: 'date_dday',
    label: 'D-Day 날짜 계산기',
    reason: '목표일까지 남은 날, 기념일, 경과일 계산과 일치',
    keywords: [
      /디데이|d-?day|날짜\s*계산|남은\s*날|며칠\s*남|기념일|생일\s*카운트|날짜\s*차이|date\s*diff|countdown\s*date/i,
      /시험.*남은|여행.*남은|몇\s*일\s*지났|만난\s*날/i,
    ],
    builtinKey: 'date_dday',
    githubQueries: ['date calculator', 'countdown timer', 'age calculator'],
  },
  {
    id: 'json_formatter',
    label: 'JSON 정렬 · 검사기',
    reason: 'JSON 문법 검사, 들여쓰기 정렬, 압축 기능과 일치',
    keywords: [
      /json|제이슨|포맷터|정렬기|압축|문법\s*검사|formatter|beautify|minify|validator/i,
      /코드\s*정렬|들여쓰기|예쁘게\s*정리|파싱\s*오류/i,
    ],
    builtinKey: 'json_formatter',
    githubQueries: ['json formatter', 'json viewer', 'json validator'],
  },
  {
    id: 'color_picker',
    label: '컬러 피커 · HEX/RGB',
    reason: '색상 선택, HEX/RGB 변환, 팔레트 확인과 일치',
    keywords: [
      /컬러|색상|색깔|팔레트|hex|rgb|hsl|color\s*picker|palette|取色器|颜色|顏色/i,
      /색\s*코드|색\s*뽑|스포이드|그라데이션|gradient/i,
    ],
    builtinKey: 'color_picker',
    githubQueries: ['color picker', 'color palette', 'gradient generator'],
  },
  {
    id: 'quick_memo',
    label: '빠른 메모장',
    reason: '글쓰기, 임시 메모, 자동 저장 기능과 일치',
    keywords: [
      /메모|노트|필기|일기|글쓰기|스크래치패드|memo|note|notepad|sticky\s*note|笔记|筆記|备忘录/i,
      /적어두|기록|저장해두|아이디어\s*정리/i,
    ],
    builtinKey: 'quick_memo',
    githubQueries: ['notes app', 'sticky notes', 'notepad'],
  },
  {
    id: 'tag_highlighter',
    label: '태그 강조 테스트',
    reason: '태그 필터링, 키워드 하이라이트, 스타일 충돌 테스트와 일치',
    keywords: [
      /태그|하이라이트|강조|배지|필터\s*칩|highlight|tag\s*selector/i,
      /충돌\s*테스트|스코핑\s*테스트/i,
    ],
    builtinKey: 'tag_highlighter',
    githubQueries: ['text highlighter', 'tag input', 'tag filter'],
  },
  // Pure GitHub-search expansion intents (no built-in yet, finds best GitHub repos)
  {
    id: 'gh_qr',
    label: 'QR 코드 생성기',
    reason: 'GitHub 순수 JS QR 코드 도구 검색',
    keywords: [/qr|큐알|바코드|barcode/i],
    githubQueries: ['qrcode generator', 'qr code', 'barcode generator'],
  },
  {
    id: 'gh_markdown',
    label: '마크다운 에디터',
    reason: '실시간 미리보기 마크다운 편집기 검색',
    keywords: [/마크다운|markdown|미리보기\s*편집|编辑器|編輯器/i],
    githubQueries: ['markdown editor', 'markdown preview', 'markdown parser'],
  },
  {
    id: 'gh_calendar',
    label: '달력 · 일정 관리',
    reason: '월간 달력 및 일정 관리 위젯 검색',
    keywords: [/달력|캘린더|스케줄|일정\s*표|calendar|schedule|日历|日曆/i],
    githubQueries: ['calendar', 'event calendar', 'date picker'],
  },
  {
    id: 'gh_clock',
    label: '시계 · 세계 시간',
    reason: '디지털/아날로그 시계 및 세계 시각 위젯 검색',
    keywords: [/시계|현재\s*시간|세계\s*시간|아날로그\s*시계|디지털\s*시계|clock|world\s*time|时钟|時鐘/i],
    githubQueries: ['digital clock', 'analog clock', 'world clock'],
  },
  {
    id: 'gh_chart',
    label: '차트 · 그래프',
    reason: '데이터 시각화, 막대/선/원 그래프 검색',
    keywords: [/차트|그래프|통계|시각화|막대\s*그래프|원\s*그래프|chart|graph|sparkline|图表|圖表/i],
    githubQueries: ['chart js', 'svg chart', 'sparkline'],
  },
  {
    id: 'gh_canvas_draw',
    label: '그림판 · 드로잉 캔버스',
    reason: '마우스/터치로 그림 그리는 화이트보드 도구 검색',
    keywords: [/그림\s*판|그리기|드로잉|스케치|화이트보드|서명|사인\s*패드|drawing|canvas\s*draw|signature\s*pad|whiteboard/i],
    githubQueries: ['drawing app', 'whiteboard', 'signature pad'],
  },
  {
    id: 'gh_weather',
    label: '날씨 위젯',
    reason: '지역 날씨 및 예보 표시 위젯 검색',
    keywords: [/날씨|기온|미세먼지|예보|weather|forecast|天气|天氣/i],
    githubQueries: ['weather app', 'weather widget', 'open-meteo'],
  },
  {
    id: 'gh_audio',
    label: '오디오 · 메트로놈 · 소리',
    reason: '웹 오디오, 메트로놈, 소리 조절/재생기 검색',
    keywords: [/메트로놈|음악|오디오|사운드|비프|백색\s*소음|화이트\s*노이즈|metronome|audio|sound|white\s*noise|player/i],
    githubQueries: ['metronome', 'audio player', 'white noise'],
  },
  {
    id: 'gh_typing',
    label: '타자 연습 · 속도 측정',
    reason: '타자 속도(CPM/WPM) 측정 게임 및 연습 도구 검색',
    keywords: [/타자|타이핑|속도\s*측정|typing|wpm|cpm/i],
    githubQueries: ['typing test', 'typing game', 'wpm'],
  },
  {
    id: 'gh_quiz',
    label: '퀴즈 · 플래시카드 · 단어장',
    reason: '암기 카드 및 객관식 퀴즈 앱 검색',
    keywords: [/퀴즈|플래시\s*카드|단어장|암기|문제\s*풀기|quiz|flashcard|trivia|测验|測驗/i],
    githubQueries: ['quiz app', 'flashcard', 'trivia game'],
  },
  {
    id: 'gh_game',
    label: '미니 게임 (스네이크·테트리스·2048)',
    reason: '단일 HTML로 바로 즐기는 캐주얼 미니 게임 검색',
    keywords: [/게임|테트리스|스네이크|2048|지뢰\s*찾기|오목|틱택토|memory\s*game|snake|tetris|minesweeper|tic\s*tac\s*toe/i],
    githubQueries: ['snake game', 'tetris', 'memory game'],
  },
  {
    id: 'gh_modal_toast',
    label: '모달 · 알림 · 슬라이더 UI',
    reason: 'UI 컴포넌트(팝업, 토스트 알림, 캐러셀) 검색',
    keywords: [/모달|팝업|토스트|알림|슬라이더|캐러셀|아코디언|탭\s*메뉴|modal|toast|carousel|slider|accordion/i],
    githubQueries: ['toast notification', 'carousel slider', 'modal dialog'],
  },
  {
    id: 'gh_table',
    label: '표 · CSV · 정렬 필터',
    reason: '검색/정렬 가능한 데이터 테이블과 CSV 뷰어 검색',
    keywords: [/표|테이블|엑셀|csv|정렬|필터|table|spreadsheet|data\s*grid/i],
    githubQueries: ['csv viewer', 'data table', 'spreadsheet'],
  },
  {
    id: 'gh_image',
    label: '이미지 크기 조절 · 압축 · 변환',
    reason: '브라우저 안에서 처리하는 이미지 편집/압축 도구 검색',
    keywords: [/이미지|사진|압축|리사이즈|크기\s*조절|자르기|워터마크|필터|image\s*resize|image\s*compress|crop/i],
    githubQueries: ['image compressor', 'image cropper', 'image editor'],
  },
  {
    id: 'gh_regex',
    label: '정규식 · 텍스트 비교(Diff)',
    reason: '문자열 검사, 정규식 테스트, 문서 비교 도구 검색',
    keywords: [/정규식|regex|텍스트\s*비교|차이점|diff|인코딩|디코딩|base64|url\s*인코드/i],
    githubQueries: ['regex tester', 'text diff', 'base64 encoder'],
  },
  {
    id: 'gh_habit',
    label: '습관 트래커 · 루틴',
    reason: '매일 습관 체크와 연속 달성 기록 위젯 검색',
    keywords: [/습관|루틴|트래커|출석|연속\s*기록|물\s*마시기|운동\s*기록|habit\s*tracker|streak/i],
    githubQueries: ['habit tracker', 'daily tracker', 'streak app'],
  },
  {
    id: 'preset_productivity',
    label: '생산성 미니 대시보드',
    reason: '할 일 + 타이머 + 메모를 한 번에 묶은 프리셋',
    keywords: [/생산성|업무\s*도구|공부\s*대시보드|올인원\s*대시보드|productivity/i],
    presetId: 'preset_productivity',
    githubQueries: ['productivity dashboard', 'dashboard widget'],
  },
  {
    id: 'preset_dev',
    label: '개발자 미니 툴킷',
    reason: 'JSON 검사기 + 비밀번호 생성기 + 글자 수 계산기 조합',
    keywords: [/개발자\s*(도구|툴|모음)|코딩\s*도구|dev\s*tool/i],
    presetId: 'preset_dev_toolkit',
    githubQueries: ['developer tools', 'web tools'],
  },
];

// Korean conversational stop words / suffixes stripped when generating fallback GitHub terms
const FILLER_WORDS_RE =
  /(만들어\s*줘|만들어\s*주는|알려\s*줘|알려\s*주는|보여\s*줘|보여\s*주는|찾아\s*줘|찾아\s*봐|추천\s*해\s*줘|해\s*줘|해주세요|하고\s*싶어|싶은데|할\s*수\s*있는|있는\s*거|하는\s*거|되는\s*거|같은\s*거|기능|도구|위젯|소스|코드|앱|페이지|프로그램|화면|좀|같이|함께|그리고|이랑|랑|하고|에서|으로|를|을|이|가|은|는|의|에|도|거|것)/g;

export function analyzeFeatureIntent(rawInput = ''): IntentAnalysis {
  const rawQuery = String(rawInput || '').trim();
  if (!rawQuery) {
    return {
      rawQuery: '',
      isNaturalSentence: false,
      summary: '',
      matchedBuiltins: [],
      matchedPresets: [],
      githubQueryCandidates: [],
      primaryGithubQuery: '',
    };
  }

  const isNaturalSentence =
    rawQuery.length >= 8 ||
    /\s/.test(rawQuery) ||
    /(주는|있는|하는|같은|기능|도구|찾아|만들|추천|싶|같이|랑|하고)/.test(rawQuery);

  const matches: IntentMatch[] = [];

  for (const rule of INTENT_RULES) {
    let score = 0;
    for (const kw of rule.keywords) {
      if (kw.test(rawQuery)) {
        score += 55;
        break;
      }
    }
    if (score > 0 && rule.boostPhrases) {
      for (const bp of rule.boostPhrases) {
        if (bp.test(rawQuery)) score += 20;
      }
    }
    if (score > 0) {
      matches.push({
        id: rule.id,
        label: rule.label,
        reason: rule.reason,
        builtinKey: rule.builtinKey,
        presetId: rule.presetId,
        githubQueries: rule.githubQueries,
        score: Math.min(99, score),
      });
    }
  }

  matches.sort((a, b) => b.score - a.score);

  const matchedBuiltins = matches
    .filter((m): m is IntentMatch & { builtinKey: string } => Boolean(m.builtinKey))
    .slice(0, 6)
    .map((m) => ({
      key: m.builtinKey,
      label: m.label,
      reason: m.reason,
      score: m.score,
    }));

  const matchedPresets = matches
    .filter((m): m is IntentMatch & { presetId: string } => Boolean(m.presetId))
    .slice(0, 3)
    .map((m) => ({
      presetId: m.presetId,
      label: m.label,
      score: m.score,
    }));

  const querySet = new Set<string>();
  for (const m of matches.slice(0, 4)) {
    m.githubQueries.forEach((q) => querySet.add(q));
  }

  // Extract ASCII/English tokens user might have typed directly alongside Korean
  const cleanedRaw = rawQuery.replace(FILLER_WORDS_RE, ' ').replace(/\s+/g, ' ').trim();
  const asciiTokens = cleanedRaw.match(/[A-Za-z0-9][A-Za-z0-9+.#-]{1,}/g);
  if (asciiTokens && asciiTokens.length > 0) {
    querySet.add(asciiTokens.join(' '));
  }

  const githubQueryCandidates = Array.from(querySet).slice(0, 6);
  const primaryGithubQuery =
    githubQueryCandidates[0] ||
    (asciiTokens?.length ? asciiTokens.join(' ') : cleanedRaw || rawQuery);

  let summary = '';
  if (matchedBuiltins.length > 1) {
    summary = `설명에서 ${matchedBuiltins.length}가지 기능(${matchedBuiltins.map((b) => b.label).join(', ')})을 찾았습니다.`;
  } else if (matchedBuiltins.length === 1) {
    summary = `'${matchedBuiltins[0].label}' 기능으로 이해했습니다. 내장 위젯을 바로 쓰거나 GitHub 코드를 더 찾을 수 있습니다.`;
  } else if (matches.length > 0) {
    summary = `'${matches[0].label}' 관련 GitHub 검색어로 자동 변환했습니다.`;
  } else if (isNaturalSentence) {
    summary = `입력하신 설명에서 핵심 키워드를 추출해 GitHub 검색을 준비했습니다.`;
  }

  return {
    rawQuery,
    isNaturalSentence,
    summary,
    matchedBuiltins,
    matchedPresets,
    githubQueryCandidates,
    primaryGithubQuery,
  };
}
