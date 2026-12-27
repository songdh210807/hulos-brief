'use strict';
// hulos-brief 기사 수집기 (2026-12-04 동현님 지시: 아침브리핑이 승인 버튼 없이 돌아가게)
// - GitHub Actions(.github/workflows/collect.yml)가 평일 아침에 돌려 feeds.json 을 만든다.
// - 아침브리핑 예약작업은 고정 주소를 직접 열지 않고 이 파일만 읽어 기사 후보를 고른다.
// - 주소 목록은 아침브리핑 메모(car-news-briefing)의 소스 목록과 같다. 바꾸면 메모도 같이 고친다.
// - 외부 패키지 없이 Node 20+ 의 fetch 만 쓴다.
const fs = require('fs');

const UA = 'hulos-brief-collector/1.0 (+https://github.com/songdh210807/hulos-brief)';
// 빙: GitHub(미국 서버)에서도 한국 기사가 최신순으로 오도록 시장·정렬을 지정한다
const bing = q => 'https://www.bing.com/news/search?q=' + encodeURIComponent(q).replace(/%20/g, '+') +
  '&format=rss&mkt=ko-KR&cc=KR&setlang=ko-KR&qft=' + encodeURIComponent('sortbydate="1"');

// group: car(자동차 매체) · car-issue(빙 이슈 키워드) · car-partner(빙 협력사) · car-parts(빙 부품사·배터리) · news(종합)
const SOURCES = [
  { group: 'car', name: '오토트리뷴', type: 'rss', url: 'https://www.autotribune.co.kr/rss/allArticle.xml' },
  { group: 'car', name: '오토헤럴드', type: 'rss', url: 'http://www.autoherald.co.kr/rss/allArticle.xml' },
  { group: 'car', name: '모터그래프', type: 'rss', url: 'https://www.motorgraph.com/rss/allArticle.xml' },
  { group: 'car', name: '더구루', type: 'guru', url: 'https://www.theguru.co.kr/news/articleList.html?view_type=sm' },
  { group: 'car', name: '에너지경제', type: 'ekn', url: 'https://www.ekn.kr/web/section.php?sec=industry' },
  ...['현대차 노조', '기아 노조', '현대차 공장', '기아 공장', '현대차 근무', '현대글로비스 하청', '자동차 관세', '현대차 기아']
    .map(q => ({ group: 'car-issue', name: '빙 · ' + q, type: 'rss', url: bing(q) })),
  ...['현대글로비스', 'LX판토스', 'LG마그나', '삼보모터스그룹', '프라코', '서연오토비전', '서연이화', 'ZKW', '모트라스', '현대모비스', 'LG에너지솔루션']
    .map(q => ({ group: 'car-partner', name: '빙 · ' + q, type: 'rss', url: bing(q) })),
  ...['HL만도', '한국타이어', '삼성SDI', 'SK온', '에코프로']
    .map(q => ({ group: 'car-parts', name: '빙 · ' + q, type: 'rss', url: bing(q) })),
  { group: 'news', name: 'SBS 속보', type: 'rss', url: 'https://news.sbs.co.kr/news/newsflashRssFeed.do' },
  { group: 'news', name: '뉴시스 속보', type: 'rss', url: 'https://www.newsis.com/RSS/sokbo.xml' },
  { group: 'news', name: '한국경제 전체', type: 'rss', url: 'https://www.hankyung.com/feed/all-news' },
  // 2026-12-28 추가(범위 넓히기): 언론사가 직접 내놓는 기사 목록. 막는 곳은 우회하지 않고 뺀다.
  { group: 'news', name: '머니투데이 전체', type: 'rss', url: 'http://rss.mt.co.kr/mt_news.xml' },
  { group: 'news', name: '서울경제 전체', type: 'rss', url: 'https://www.sedaily.com/rss/newsall' },
  { group: 'news', name: '아시아경제 전체', type: 'rss', url: 'https://view.asiae.co.kr/rss/all.htm' },
  { group: 'news', name: '아주경제 속보', type: 'rss', url: 'https://www.ajunews.com/rss/sokbo.xml' },
  { group: 'news', name: '이데일리 전체', type: 'rss', url: 'http://rss.edaily.co.kr/edaily_news.xml' },
  { group: 'news', name: '이투데이 전체', type: 'rss', url: 'https://rss.etoday.co.kr/eto/etoday_news_all.xml' },
  { group: 'news', name: '파이낸셜뉴스 전체', type: 'rss', url: 'https://www.fnnews.com/rss/r20/fn_realnews_all.xml' },
  { group: 'news', name: '헤럴드경제 전체', type: 'rss', url: 'https://biz.heraldcorp.com/rss/google/newsAll' },
  { group: 'news', name: '조선비즈 전체', type: 'rss', url: 'https://biz.chosun.com/arc/outboundfeeds/rss/?outputType=xml' },
  { group: 'news', name: '매일경제 기업', type: 'rss', url: 'https://www.mk.co.kr/rss/50100032/' },
  ...[['economy', '경제'], ['politic', '정치'], ['society', '사회'], ['international', '국제']]
    .map(([p, n]) => ({ group: 'news', name: '세계일보 ' + n, type: 'rss', url: `https://www.segye.com/Articles/RSSList/segye_${p}.xml` })),
  ...[['politics', '정치'], ['economic', '경제'], ['society', '사회'], ['foreign', '국제']]
    .map(([p, n]) => ({ group: 'news', name: '다음 ' + n, type: 'daum', url: 'https://news.daum.net/' + p })),
];

// 날씨: AccuWeather 는 자동 수집을 막아(403) 공개 날씨 API Open-Meteo 로 받는다 (섭씨, 키 불필요)
const REGIONS = [
  ['광명', 37.4786, 126.8646], ['시흥', 37.3800, 126.8030], ['안산', 37.3219, 126.8309], ['화성', 37.1996, 126.8312],
];
const WMO = { 0: '맑음', 1: '대체로 맑음', 2: '구름 조금', 3: '흐림', 45: '안개', 48: '안개', 51: '약한 이슬비', 53: '이슬비', 55: '강한 이슬비',
  56: '어는 이슬비', 57: '어는 이슬비', 61: '약한 비', 63: '비', 65: '강한 비', 66: '어는 비', 67: '어는 비', 71: '약한 눈', 73: '눈', 75: '강한 눈',
  77: '싸락눈', 80: '소나기', 81: '소나기', 82: '강한 소나기', 85: '눈 소나기', 86: '강한 눈 소나기', 95: '뇌우', 96: '우박 동반 뇌우', 99: '우박 동반 뇌우' };

const PER_SOURCE = { car: 60, news: 200 };   // 시험용: 08:23에 켜도 07:41 이전 기사가 남도록 늘림(원래 40)
//   // 소스당 최대 건수 (나머지 그룹은 car 기준)
const SUMMARY_LEN = 120;                     // 요약 글자 수 (종합은 아래에서 60자로 더 줄임)

// ---- 시각 (모두 한국시간 문자열 'YYYY-MM-DD HH:MM') ----
const kst = ms => new Date(ms + 9 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
function sinceKst(nowMs) {   // 직전 평일 07:00 (월요일이면 금요일 07:00)
  let d = new Date(nowMs + 9 * 3600e3);
  do { d = new Date(d.getTime() - 86400e3); } while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10) + ' 07:00';
}
function parseDate(s) {
  if (!s) return '';
  const t = Date.parse(s.trim().replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d(:\d\d)?)$/, '$1T$2+09:00'));
  return isNaN(t) ? '' : kst(t);
}

// ---- 문자열 정리 ----
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”' };
function clean(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ').trim();
}
const cut = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);
const tag = (block, name) => { const m = block.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i')); return m ? m[1] : ''; };
const abs = (href, base) => { try { return new URL(href.replace(/&amp;/g, '&'), base).href; } catch (e) { return ''; } };

// ---- 소스별 해석 ----
function parseRss(xml, src) {
  const out = [];
  for (const block of xml.split(/<item[\s>]/i).slice(1)) {
    let link = clean(tag(block, 'link'));
    const m = link.match(/[?&]url=([^&]+)/);              // 빙: 클릭 추적 주소 → 실제 기사 주소
    if (m && /bing\.com/i.test(link)) link = decodeURIComponent(m[1]);
    link = link.replace(/^http:\/\//i, 'https://');     // 브리핑의 WebFetch 는 https 로 바꿔 열므로 처음부터 https 로 적는다
    const media = clean(tag(block, 'News:Source'));
    out.push({ title: clean(tag(block, 'title')), link, published: parseDate(clean(tag(block, 'pubDate')) || clean(tag(block, 'dc:date'))),
      media: media || '', summary: cut(clean(tag(block, 'description')), SUMMARY_LEN) });
  }
  return out;
}
function parseGuru(html, src) {
  const out = [];
  for (const m of html.matchAll(/<a[^>]*href="([^"]*article\.html\?no=\d+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const h = m[2].match(/<h2[^>]*>([\s\S]*?)<\/h2>/i);
    if (!h) continue;
    const d = m[2].match(/class="date">([^<]+)</);
    const p = m[2].match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    out.push({ title: clean(h[1]), link: abs(m[1], src.url), published: parseDate(d && d[1]), media: '', summary: cut(clean(p && p[1]), SUMMARY_LEN) });
  }
  return out;
}
function parseLinks(html, src, re, dateOf) {   // 목록 페이지: 같은 주소의 앵커 중 가장 긴 글을 제목으로
  const by = new Map();
  for (const m of html.matchAll(re)) {
    const link = abs(m[1], src.url);
    const title = clean(m[2]);
    if (title.length < 8) continue;
    if (!by.has(link) || by.get(link).title.length < title.length) by.set(link, { title, link, published: dateOf(link), media: '', summary: '' });
  }
  return [...by.values()];
}
const yyyymmdd = s => s ? s.slice(0, 4) + '-' + s.slice(4, 6) + '-' + s.slice(6, 8) : '';
function parseEkn(html, src) {
  return parseLinks(html, src, /<a[^>]*href="([^"]*view\.php\?key=\d+)"[^>]*>([\s\S]*?)<\/a>/gi,
    l => yyyymmdd((l.match(/key=(\d{8})/) || [])[1]));
}
function parseDaum(html, src) {
  const by = new Map();
  for (const m of html.matchAll(/<a[^>]*href="(https:\/\/v\.daum\.net\/v\/(\d{14})\d*)"[^>]*>/gi)) {
    const dt = m[0].match(/data-title="([^"]*)"/);
    let title = '';
    try { title = dt ? clean(decodeURIComponent(dt[1])) : ''; } catch (e) { title = ''; }
    if (!title) { const rest = html.slice(m.index, m.index + 3000); const t = rest.match(/class="tit_txt">([\s\S]*?)<\//); title = clean(t && t[1]); }
    if (title.length < 8 || by.has(m[1])) continue;
    const s = m[2];
    by.set(m[1], { title, link: m[1], published: `${yyyymmdd(s)} ${s.slice(8, 10)}:${s.slice(10, 12)}`, media: '', summary: '' });
  }
  return [...by.values()];
}
const PARSERS = { rss: parseRss, guru: parseGuru, ekn: parseEkn, daum: parseDaum };

async function get(url, accept) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept || '*/*' }, redirect: 'follow', signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.text();
}

async function collectSource(src, since) {
  const rec = { group: src.group, name: src.name, url: src.url, ok: false, count: 0, newest: '', error: '' };
  try {
    const all = PARSERS[src.type](await get(src.url), src).filter(x => x.title && /^https?:\/\//.test(x.link));
    rec.ok = true;
    rec.newest = all.map(x => x.published).filter(Boolean).sort().pop() || '';
    // 날짜를 모르는 항목은 남기고, 날짜만 아는 항목(YYYY-MM-DD)은 날짜로 비교
    const items = all.filter(x => !x.published || x.published >= (x.published.length === 10 ? since.slice(0, 10) : since))
      .slice(0, PER_SOURCE[src.group] || PER_SOURCE.car)
      .map(x => ({ group: src.group, source: src.name, ...x, summary: src.group === 'news' ? cut(x.summary.replace(/…$/, ''), 60) : x.summary }));
    rec.count = items.length;
    return { rec, items };
  } catch (e) {
    rec.error = String(e.message || e).slice(0, 120);
    return { rec, items: [] };
  }
}

async function weather() {
  const lat = REGIONS.map(r => r[1]).join(','), lon = REGIONS.map(r => r[2]).join(',');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
    '&daily=temperature_2m_max,temperature_2m_min,weather_code,precipitation_probability_max&timezone=Asia%2FSeoul&forecast_days=2';
  try {
    let arr = JSON.parse(await get(url, 'application/json'));
    if (!Array.isArray(arr)) arr = [arr];
    return { source: 'Open-Meteo (섭씨)', regions: arr.map((w, i) => ({
      name: REGIONS[i][0],
      days: w.daily.time.map((date, j) => ({ date, min: w.daily.temperature_2m_min[j], max: w.daily.temperature_2m_max[j],
        condition: WMO[w.daily.weather_code[j]] || ('코드 ' + w.daily.weather_code[j]), rain_pct: w.daily.precipitation_probability_max[j] })),
    })) };
  } catch (e) {
    return { source: 'Open-Meteo', error: String(e.message || e).slice(0, 120), regions: [] };
  }
}

(async () => {
  const now = Date.now();
  const since = sinceKst(now);
  const results = [];
  for (let i = 0; i < SOURCES.length; i += 6) {                    // 6곳씩 나눠 받기
    results.push(...await Promise.all(SOURCES.slice(i, i + 6).map(s => collectSource(s, since))));
  }
  const seen = new Set();
  const items = [];
  for (const r of results) for (const x of r.items) {
    const key = x.link.replace(/^https?:\/\/(www\.|m\.)?/, '').replace(/[?#].*$/, m => (/no=|key=|id=|idxno=/i.test(m) ? m : ''));
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(x);
  }
  items.sort((a, b) => (b.published || '').localeCompare(a.published || ''));
  const out = {
    date: kst(now).slice(0, 10),
    generated_at: kst(now) + ' KST',
    since: since + ' KST',
    note: '아침브리핑 기사 후보. 고정 주소를 직접 열지 말고 이 파일을 쓴다. 기사 본문은 items 의 link 만 연다.',
    sources: results.map(r => r.rec),
    weather: await weather(),
    items,
  };
  // 한 줄에 항목 하나씩 써서 grep 으로 고르기 쉽게 한다
  const head = JSON.stringify({ ...out, items: undefined }, null, 1).replace(/\n}$/, '');
  const body = items.map(x => '  ' + JSON.stringify(x)).join(',\n');
  fs.writeFileSync('feeds.json', head + ',\n "items": [\n' + body + '\n ]\n}\n');
  JSON.parse(fs.readFileSync('feeds.json', 'utf8'));
  const bad = results.filter(r => !r.rec.ok).map(r => r.rec.name + ' (' + r.rec.error + ')');
  console.log(`feeds.json: ${items.length}건, 소스 ${results.length - bad.length}/${results.length} 성공, 날씨 ${out.weather.regions.length}곳`);
  if (bad.length) console.log('실패: ' + bad.join(', '));
  if (results.length - bad.length < SOURCES.length / 2) process.exitCode = 1;   // 절반 넘게 실패하면 Actions 에 실패로 표시
})();
