// Mneme 찾아보기 — 웹 검색을 못 하는 AI(딥시크 등)도 바깥 정보에 답하도록, 앱이 먼저 찾아서 그 결과를 AI에 같이 보낸다.
// 날씨·미세먼지(Open-Meteo), 환율(Frankfurter, 안 되면 ExchangeRate-API), 다른 도시 시간(기기 안)은 키 없이 찾는다.
// 그 밖의 바깥 정보는 사용자가 설정에 넣은 검색 키(Tavily 또는 Brave)로 찾는다.
// 여기 함수는 인터넷 부르는 방법(getJson, search)을 받아서 쓴다. 시험에서는 가짜를 넣는다.

const DOW = ["일", "월", "화", "수", "목", "금", "토"];

// 자주 묻는 곳: 이름 → [위도, 경도, 시간대]. 여기 없으면 Open-Meteo 지명 찾기로 찾는다.
const PLACES = {
  서울: [37.5665, 126.978, "Asia/Seoul"], 부산: [35.1796, 129.0756, "Asia/Seoul"], 대구: [35.8714, 128.6014, "Asia/Seoul"],
  인천: [37.4563, 126.7052, "Asia/Seoul"], 광주: [35.1595, 126.8526, "Asia/Seoul"], 대전: [36.3504, 127.3845, "Asia/Seoul"],
  울산: [35.5384, 129.3114, "Asia/Seoul"], 세종: [36.48, 127.289, "Asia/Seoul"], 수원: [37.2636, 127.0286, "Asia/Seoul"],
  성남: [37.4201, 127.1267, "Asia/Seoul"], 고양: [37.6584, 126.832, "Asia/Seoul"], 용인: [37.2411, 127.1776, "Asia/Seoul"],
  창원: [35.2285, 128.6811, "Asia/Seoul"], 청주: [36.6424, 127.489, "Asia/Seoul"], 전주: [35.8242, 127.148, "Asia/Seoul"],
  천안: [36.8151, 127.1139, "Asia/Seoul"], 포항: [36.019, 129.3435, "Asia/Seoul"], 춘천: [37.8813, 127.7298, "Asia/Seoul"],
  강릉: [37.7519, 128.8761, "Asia/Seoul"], 속초: [38.207, 128.5918, "Asia/Seoul"], 여수: [34.7604, 127.6622, "Asia/Seoul"],
  경주: [35.8562, 129.2247, "Asia/Seoul"], 제주: [33.4996, 126.5312, "Asia/Seoul"], 서귀포: [33.2541, 126.56, "Asia/Seoul"],
  도쿄: [35.6762, 139.6503, "Asia/Tokyo"], 오사카: [34.6937, 135.5023, "Asia/Tokyo"], 후쿠오카: [33.5904, 130.4017, "Asia/Tokyo"],
  삿포로: [43.0618, 141.3545, "Asia/Tokyo"], 교토: [35.0116, 135.7681, "Asia/Tokyo"], 오키나와: [26.2124, 127.6809, "Asia/Tokyo"],
  베이징: [39.9042, 116.4074, "Asia/Shanghai"], 상하이: [31.2304, 121.4737, "Asia/Shanghai"], 홍콩: [22.3193, 114.1694, "Asia/Hong_Kong"],
  타이베이: [25.033, 121.5654, "Asia/Taipei"], 방콕: [13.7563, 100.5018, "Asia/Bangkok"], 다낭: [16.0544, 108.2022, "Asia/Ho_Chi_Minh"],
  하노이: [21.0278, 105.8342, "Asia/Ho_Chi_Minh"], 호찌민: [10.8231, 106.6297, "Asia/Ho_Chi_Minh"], 싱가포르: [1.3521, 103.8198, "Asia/Singapore"],
  세부: [10.3157, 123.8854, "Asia/Manila"], 마닐라: [14.5995, 120.9842, "Asia/Manila"], 발리: [-8.4095, 115.1889, "Asia/Makassar"],
  괌: [13.4443, 144.7937, "Pacific/Guam"], 하와이: [21.3069, -157.8583, "Pacific/Honolulu"], 호놀룰루: [21.3069, -157.8583, "Pacific/Honolulu"],
  뉴욕: [40.7128, -74.006, "America/New_York"], 로스앤젤레스: [34.0522, -118.2437, "America/Los_Angeles"], 엘에이: [34.0522, -118.2437, "America/Los_Angeles"],
  샌프란시스코: [37.7749, -122.4194, "America/Los_Angeles"], 시애틀: [47.6062, -122.3321, "America/Los_Angeles"], 시카고: [41.8781, -87.6298, "America/Chicago"],
  밴쿠버: [49.2827, -123.1207, "America/Vancouver"], 토론토: [43.6532, -79.3832, "America/Toronto"], 런던: [51.5074, -0.1278, "Europe/London"],
  파리: [48.8566, 2.3522, "Europe/Paris"], 베를린: [52.52, 13.405, "Europe/Berlin"], 로마: [41.9028, 12.4964, "Europe/Rome"],
  바르셀로나: [41.3874, 2.1686, "Europe/Madrid"], 마드리드: [40.4168, -3.7038, "Europe/Madrid"], 프라하: [50.0755, 14.4378, "Europe/Prague"],
  시드니: [-33.8688, 151.2093, "Australia/Sydney"], 멜버른: [-37.8136, 144.9631, "Australia/Melbourne"], 두바이: [25.2048, 55.2708, "Asia/Dubai"],
};
const ALIAS = { 서울시: "서울", 제주도: "제주", LA: "로스앤젤레스", la: "로스앤젤레스", 호치민: "호찌민", 타이페이: "타이베이", 대만: "타이베이", 일본: "도쿄", 미국: "뉴욕", 영국: "런던", 프랑스: "파리", 독일: "베를린", 중국: "베이징", 태국: "방콕", 베트남: "하노이", 호주: "시드니" };
// 시간대 → 사용자가 있을 법한 도시(장소를 말하지 않았을 때)
const TZ_HOME = {
  "Asia/Seoul": "서울", "Asia/Tokyo": "도쿄", "Asia/Shanghai": "상하이", "Asia/Hong_Kong": "홍콩", "Asia/Taipei": "타이베이", "Asia/Bangkok": "방콕",
  "Asia/Ho_Chi_Minh": "호찌민", "Asia/Singapore": "싱가포르", "Asia/Manila": "마닐라", "Asia/Dubai": "두바이", "America/New_York": "뉴욕",
  "America/Los_Angeles": "로스앤젤레스", "America/Chicago": "시카고", "America/Toronto": "토론토", "America/Vancouver": "밴쿠버",
  "Europe/London": "런던", "Europe/Paris": "파리", "Europe/Berlin": "베를린", "Europe/Madrid": "마드리드", "Europe/Rome": "로마",
  "Australia/Sydney": "시드니", "Australia/Melbourne": "멜버른", "Pacific/Honolulu": "호놀룰루",
};

const WEATHER = /(날씨|기온|온도|최고\s?기온|최저\s?기온|일기\s?예보|예보|우산|비\s?(가|와|올|오|왔|내리|소식)|눈\s?(이\s?(와|오|올|왔)|와|올|오|왔|내리|소식)|덥|더워|더웠|춥|추워|추웠|쌀쌀|습도|바람|강수|소나기|태풍|장마|맑|흐리|흐렸|흐릴)/;
const AIR = /(미세\s?먼지|초미세|황사|공기\s?(질|어때|어땠|나빠|좋)|대기\s?질)/;
const FX = /(환율|달러|엔화|\d\s?엔|엔\s?(이|은|으로|에)|유로|위안|파운드|바트|베트남\s?동|싱가포르\s?달러|홍콩\s?달러|원\s?달러|\b(usd|jpy|eur|cny|gbp|thb|vnd|twd|hkd|sgd|aud|cad|chf)\b)/i;
const TIME = /(몇\s?시|현지\s?시간|시차|지금\s?시간|시간이\s?(몇|어떻게))/;
// 내 일을 묻는 질문: 메모로 답하니까 검색하지 않는다
const PERSONAL = /(내가|나는|난\s|내\s|내꺼|우리\s?(집|애|아이|가족)|했지|했더라|했었|뒀지|뒀더라|두었|놔뒀|샀지|샀더라|먹었|갔었|갔지|갔더라|만났|적었|메모|약속|일정|할\s?일|비밀번호)/;
// 혼잣말·제안을 바라는 질문: 검색할 거리가 아니다
const MUSING = /(뭐\s?(먹|하|입|사|볼)|할까|갈까|살까|먹을까|볼까|좋을까|어떡하|어쩌지|괜찮을까)/;

// 질문 하나가 바깥에서 무엇을 찾아야 하는지
export function questionNeeds(q) {
  const s = String(q || "");
  const need = { weather: WEATHER.test(s), air: AIR.test(s), fx: FX.test(s), time: TIME.test(s) && Boolean(placeIn(s)) };
  need.data = need.weather || need.air || need.fx || need.time;
  need.personal = PERSONAL.test(s);
  need.search = !need.data && !need.personal && !MUSING.test(s);
  return need;
}

// 글 안에 나온 장소 이름 (표에 있는 것만)
export function placeIn(s) {
  const t = String(s || "");
  let best = "";
  for (const name of [...Object.keys(PLACES), ...Object.keys(ALIAS)]) {
    if (t.includes(name) && name.length > best.length) best = name;
  }
  return best ? ALIAS[best] || best : "";
}
// 표에 없는 장소: '날씨' 같은 말 바로 앞 낱말을 지명으로 짐작한다
const NOT_PLACE = /^(어제|오늘|내일|모레|그제|그저께|지금|요즘|이번|다음|지난|주말|아침|저녁|밤|오후|오전|낮|새벽|요새|올해|이번주|다음주|내일모레|거기|여기|밖|바깥|우리|동네|집)$/;
export function guessPlaceWord(s) {
  const m = /([가-힣A-Za-z]{2,14})\s*(?:날씨|기온|미세\s?먼지|예보|현지\s?시간)/.exec(String(s || ""));
  if (!m) return "";
  // 끝의 조사를 뗀다 ('이'·'시'는 지명 끝에 흔해서 두고: 치앙마이, 하와이)
  const w = m[1].replace(/(에서|의|은|는|가|에|도)$/, "");
  if (w.length < 2 || NOT_PLACE.test(w)) return "";
  return w;
}

const pad = (n) => String(n).padStart(2, "0");
function dayOf(iso) { // "2026-12-10" → 12월 10일(목)
  const [y, mo, d] = String(iso).split("-").map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return `${mo}월 ${d}일(${DOW[dt.getUTCDay()]})`;
}
const isoDay = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const num = (v, k = 1) => (typeof v === "number" && isFinite(v) ? String(Math.round(v * 10 ** k) / 10 ** k) : "?");

export function weatherWord(code) {
  const c = Number(code);
  if (c === 0) return "맑음";
  if (c === 1) return "대체로 맑음";
  if (c === 2) return "구름 조금";
  if (c === 3) return "흐림";
  if (c === 45 || c === 48) return "안개";
  if (c >= 51 && c <= 57) return "이슬비";
  if (c === 61) return "약한 비";
  if (c === 63) return "비";
  if (c === 65) return "강한 비";
  if (c === 66 || c === 67) return "어는 비";
  if (c === 71) return "약한 눈";
  if (c === 73) return "눈";
  if (c === 75) return "많은 눈";
  if (c === 77) return "싸락눈";
  if (c >= 80 && c <= 82) return "소나기";
  if (c === 85 || c === 86) return "눈 소나기";
  if (c === 95) return "뇌우";
  if (c === 96 || c === 99) return "우박을 동반한 뇌우";
  return "날씨 정보 없음";
}
function pmGrade(v, fine) { // 한국 환경부 기준
  if (typeof v !== "number") return "";
  const [a, b, c] = fine ? [15, 35, 75] : [30, 80, 150];
  return v <= a ? "좋음" : v <= b ? "보통" : v <= c ? "나쁨" : "매우 나쁨";
}

// 장소 이름 → { name, lat, lon, tz }
async function findPlace(name, getJson, signal) {
  if (PLACES[name]) { const [lat, lon, tz] = PLACES[name]; return { name, lat, lon, tz }; }
  const j = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=ko&format=json`, signal);
  const r = j && j.results && j.results[0];
  if (!r || typeof r.latitude !== "number") return null;
  return { name: r.name || name, lat: r.latitude, lon: r.longitude, tz: r.timezone || "auto", where: [r.admin1, r.country].filter(Boolean).join(", ") };
}
function placeFor(q, tz) {
  const known = placeIn(q);
  if (known) return { name: known, guessed: false };
  const word = guessPlaceWord(q);
  if (word) return { name: word, guessed: false };
  const home = TZ_HOME[tz] || (tz && tz.includes("/") ? tz.split("/").pop().replace(/_/g, " ") : "");
  return home ? { name: home, guessed: true } : null;
}

async function weatherFact(p, getJson, signal) {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}`
    + "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m"
    + "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max"
    + `&timezone=${encodeURIComponent(p.tz || "auto")}&past_days=3&forecast_days=7&wind_speed_unit=ms`;
  const j = await getJson(u, signal);
  if (!j || !j.daily || !Array.isArray(j.daily.time)) return null;
  const c = j.current || {}, d = j.daily;
  const lines = [];
  if (c.time) lines.push(`지금(${String(c.time).replace("T", " ")} 현지): ${num(c.temperature_2m)}°C(체감 ${num(c.apparent_temperature)}°C), ${weatherWord(c.weather_code)}, 습도 ${num(c.relative_humidity_2m, 0)}%, 바람 ${num(c.wind_speed_10m)}m/s`);
  d.time.forEach((t, k) => {
    const pr = d.precipitation_probability_max && d.precipitation_probability_max[k];
    lines.push(`${dayOf(t)}: ${weatherWord(d.weather_code[k])}, 최저 ${num(d.temperature_2m_min[k])}°C · 최고 ${num(d.temperature_2m_max[k])}°C, 강수 ${num(d.precipitation_sum[k])}mm${typeof pr === "number" ? `, 비 올 확률 ${pr}%` : ""}`);
  });
  return lines.join("\n");
}
async function airFact(p, getJson, signal) {
  const u = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${p.lat}&longitude=${p.lon}`
    + `&current=pm10,pm2_5&hourly=pm10,pm2_5&timezone=${encodeURIComponent(p.tz || "auto")}&past_days=1&forecast_days=2`;
  const j = await getJson(u, signal);
  if (!j) return null;
  const lines = [];
  const c = j.current || {};
  if (typeof c.pm10 === "number") lines.push(`지금: 미세먼지(PM10) ${num(c.pm10, 0)}㎍/㎥ ${pmGrade(c.pm10)}, 초미세먼지(PM2.5) ${num(c.pm2_5, 0)}㎍/㎥ ${pmGrade(c.pm2_5, true)}`);
  const h = j.hourly;
  if (h && Array.isArray(h.time)) {
    const byDay = new Map();
    h.time.forEach((t, k) => {
      const day = String(t).slice(0, 10);
      const e = byDay.get(day) || { p10: [], p25: [] };
      if (typeof h.pm10[k] === "number") e.p10.push(h.pm10[k]);
      if (typeof h.pm2_5[k] === "number") e.p25.push(h.pm2_5[k]);
      byDay.set(day, e);
    });
    for (const [day, e] of byDay) {
      if (!e.p10.length) continue;
      const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
      const a10 = avg(e.p10), a25 = e.p25.length ? avg(e.p25) : NaN;
      lines.push(`${dayOf(day)} 하루 평균: 미세먼지 ${num(a10, 0)} ${pmGrade(a10)}, 초미세먼지 ${num(a25, 0)} ${pmGrade(a25, true)}`);
    }
  }
  return lines.length ? lines.join("\n") : null;
}

// 통화: 말 → 코드
const CUR = [
  [/(싱가포르\s?달러|sgd)/i, "SGD"], [/(홍콩\s?달러|hkd)/i, "HKD"], [/(호주\s?달러|aud)/i, "AUD"], [/(캐나다\s?달러|cad)/i, "CAD"],
  [/(대만\s?달러|twd)/i, "TWD"], [/(달러|usd)/i, "USD"], [/(엔|jpy)/i, "JPY"], [/(유로|eur)/i, "EUR"], [/(위안|cny|런민비)/i, "CNY"],
  [/(파운드|gbp)/i, "GBP"], [/(바트|thb)/i, "THB"], [/(베트남\s?동|vnd)/i, "VND"], [/(스위스\s?프랑|chf)/i, "CHF"],
];
export function currenciesIn(s) {
  let t = String(s || "");
  const out = [];
  for (const [re, code] of CUR) {
    if (re.test(t) && !out.includes(code)) { out.push(code); t = t.replace(new RegExp(re.source, "gi"), " "); }
  }
  return out;
}
async function fxFact(code, getJson, signal, now) {
  if (code === "KRW") return null;
  const unit = code === "JPY" || code === "VND" ? 100 : 1;
  const start = isoDay(new Date(now.getTime() - 9 * 864e5));
  // 1) Frankfurter (유럽중앙은행 고시, 주말·휴일은 없음): 지난 일주일 흐름까지
  for (const host of ["https://api.frankfurter.dev/v1", "https://api.frankfurter.app"]) {
    try {
      const j = await getJson(`${host}/${start}..?from=${code}&to=KRW`, signal);
      if (j && j.rates && typeof j.rates === "object") {
        const days = Object.keys(j.rates).sort();
        if (days.length) {
          const lines = days.slice(-6).map((d) => `${dayOf(d)}: ${unit} ${code} = ${num(j.rates[d].KRW * unit, 2)}원`);
          return { text: lines.join("\n"), source: "Frankfurter(유럽중앙은행 고시)" };
        }
      }
    } catch (e) { if (e && e.name === "AbortError") throw e; }
  }
  // 2) ExchangeRate-API 무료판 (하루 한 번 바뀜): 지금 값만
  const j = await getJson(`https://open.er-api.com/v6/latest/${code}`, signal);
  if (j && j.rates && typeof j.rates.KRW === "number") {
    return { text: `${unit} ${code} = ${num(j.rates.KRW * unit, 2)}원 (${j.time_last_update_utc || "최근"} 기준)`, source: "ExchangeRate-API" };
  }
  return null;
}
function timeFact(p, now) {
  try {
    const f = new Intl.DateTimeFormat("ko-KR", { timeZone: p.tz, year: "numeric", month: "long", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false });
    return `${p.name} 지금 시각: ${f.format(now)} (시간대 ${p.tz})`;
  } catch { return null; }
}

// 질문들에 필요한 자료를 모은다.
// opts: { tz, now, signal, getJson(url, signal) → JSON, search: { service, key, run(service, key, query, signal) → [{title,url,content}] , answer? } | null, maxSearch }
// 돌려주는 것: { facts: [{ qi, title, text, source, urls }], searched: bool, needSearch: [질문 번호들], failed: [말] }
export async function gatherFacts(qs, opts = {}) {
  const { tz = "", now = new Date(), signal, getJson, search = null, maxSearch = 2 } = opts;
  const facts = [], failed = [], needSearch = [];
  const placeCache = new Map();
  const place = async (name) => {
    if (!placeCache.has(name)) placeCache.set(name, findPlace(name, getJson, signal).catch((e) => { if (e && e.name === "AbortError") throw e; return null; }));
    return placeCache.get(name);
  };
  const doneKeys = new Set();
  let searches = 0, searched = false, searchError = null;
  for (let qi = 0; qi < qs.length; qi++) {
    const q = qs[qi].q, need = questionNeeds(q);
    const tryIt = async (key, fn) => {
      if (doneKeys.has(key)) return;
      doneKeys.add(key);
      try { const f = await fn(); if (f) facts.push({ qi, ...f }); }
      catch (e) { if (e && e.name === "AbortError") throw e; failed.push(key); }
    };
    if (need.weather || need.air || need.time) {
      const pf = placeFor(q, tz);
      const p = pf && (await place(pf.name));
      if (!p && pf) failed.push(`장소 '${pf.name}'`);
      if (p) {
        const label = `${p.name}${p.where ? ` (${p.where})` : ""}${pf.guessed ? ", 장소를 말하지 않아 사용자 시간대로 짐작" : ""}`;
        if (need.weather) await tryIt(`weather:${p.name}`, async () => { const t = await weatherFact(p, getJson, signal); return t && { title: `${label} 날씨 (어제 전후 포함, 현지 날짜)`, text: t, source: "Open-Meteo" }; });
        if (need.air) await tryIt(`air:${p.name}`, async () => { const t = await airFact(p, getJson, signal); return t && { title: `${label} 미세먼지`, text: t, source: "Open-Meteo 대기질" }; });
        if (need.time && p.tz && p.tz !== "auto") await tryIt(`time:${p.name}`, async () => { const t = timeFact(p, now); return t && { title: `${p.name} 현지 시각`, text: t, source: "" }; });
      }
    }
    if (need.fx) {
      const codes = currenciesIn(q).filter((c) => c !== "KRW");
      for (const code of (codes.length ? codes : ["USD"]).slice(0, 2)) {
        await tryIt(`fx:${code}`, async () => { const r = await fxFact(code, getJson, signal, now); return r && { title: `${code}→원 환율`, text: r.text, source: r.source }; });
      }
    }
    if (need.search) {
      needSearch.push(qi);
      if (search && search.key && searches < maxSearch) {
        searches++;
        try {
          const rs = await search.run(search.service, search.key, q.replace(/[?？]+\s*$/, ""), signal);
          searched = true;
          if (rs && (rs.results || []).length) {
            const text = [rs.answer ? `요약: ${clip(rs.answer, 400)}` : "", ...rs.results.slice(0, 5).map((r, k) => `(${k + 1}) ${clip(r.title, 120)}${r.date ? ` · ${r.date}` : ""}\n${clip(r.content, 350)}\n${r.url}`)].filter(Boolean).join("\n");
            facts.push({ qi, title: `웹 검색: ${clip(q, 60)}`, text, source: "", urls: rs.results.slice(0, 5).map((r) => r.url).filter(Boolean) });
          }
        } catch (e) {
          if (e && e.name === "AbortError") throw e;
          failed.push(`검색: ${(e && e.message) || "실패"}`);
          if (e && e.code) searchError = e;
        }
      }
    }
  }
  return { facts, searched, needSearch, failed, searchError };
}
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n) + "…" : t; };

// 질문 하나에 붙일 출처: 자료 이름과 검색 주소
export function sourcesFor(facts, qi) {
  const out = [];
  for (const f of facts || []) {
    if (f.qi !== qi) continue;
    if (f.urls && f.urls.length) out.push(...f.urls.slice(0, 2));
    else if (f.source) out.push(f.source);
  }
  return [...new Set(out)].slice(0, 2);
}

// ---- 검색 키 서비스 ----
export const SEARCH_SERVICES = {
  tavily: { label: "Tavily", signup: "https://app.tavily.com", note: "가입하면 한 달 1,000번 무료" },
  brave: { label: "Brave Search", signup: "https://brave.com/search/api/", note: "요금제는 Brave 사이트에서 확인" },
};
export class SearchError extends Error { constructor(code, message) { super(message); this.code = code; } }

// 검색 요청 모양 (주소·머리글·본문). 앱·컴퓨터 앱·웹이 같은 모양으로 보낸다.
export function searchRequest(service, key, query) {
  const q = String(query || "").slice(0, 380);
  if (service === "brave") {
    return { method: "GET", url: `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(q)}&count=5&search_lang=ko&country=KR`, headers: { Accept: "application/json", "X-Subscription-Token": key } };
  }
  return { method: "POST", url: "https://api.tavily.com/search", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ query: q, max_results: 5, search_depth: "basic", include_answer: true }) };
}
// 검색 응답 → { answer, results: [{ title, url, content, date }] }
export function readSearch(service, status, json) {
  const label = (SEARCH_SERVICES[service] || SEARCH_SERVICES.tavily).label;
  if (status === 401 || status === 403) throw new SearchError("auth", `${label} 검색 키가 맞지 않아요`);
  if (status === 429 || status === 432 || status === 433) throw new SearchError("rate", `${label} 검색 한도를 다 썼어요`);
  if (status && (status < 200 || status >= 300)) throw new SearchError("http", `${label} 검색 오류 ${status}`);
  const j = json || {};
  if (service === "brave") {
    const rs = ((j.web && j.web.results) || []).map((r) => ({ title: r.title || "", url: r.url || "", content: stripTags(r.description || ""), date: r.age || "" }));
    return { answer: "", results: rs };
  }
  const rs = (j.results || []).map((r) => ({ title: r.title || "", url: r.url || "", content: r.content || "", date: r.published_date || "" }));
  return { answer: j.answer || "", results: rs };
}
const stripTags = (s) => String(s).replace(/<[^>]+>/g, "");
