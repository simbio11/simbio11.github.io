// Mneme AI 연결 — 사용자가 넣은 키로 여러 회사의 모델을 부른다(키는 이 브라우저에만 있다).
// cfg = { key, base }
import { harnessFor, freeHarness, harnessLines } from "./harness.js";

export const PROVIDERS = {
  deepseek: { label: "DeepSeek", kind: "openai", base: "https://api.deepseek.com", suggest: ["deepseek-chat", "deepseek-reasoner"] },
  anthropic: { label: "Claude (Anthropic)", kind: "anthropic", base: "https://api.anthropic.com/v1", suggest: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2"] },
  openai: { label: "OpenAI", kind: "openai", base: "https://api.openai.com/v1", suggest: [] },
  gemini: { label: "Google Gemini", kind: "gemini", base: "https://generativelanguage.googleapis.com/v1beta", suggest: ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"] },
  openrouter: { label: "OpenRouter (여러 회사 모델을 키 하나로)", kind: "openai", base: "https://openrouter.ai/api/v1", suggest: [] },
  xai: { label: "xAI Grok", kind: "openai", base: "https://api.x.ai/v1", suggest: [] },
  groq: { label: "Groq", kind: "openai", base: "https://api.groq.com/openai/v1", suggest: [] },
  mistral: { label: "Mistral", kind: "openai", base: "https://api.mistral.ai/v1", suggest: [] },
  custom: { label: "직접 입력 (OpenAI 호환 주소)", kind: "openai", base: "", custom: true, suggest: [] },
};
export const PIDS = Object.keys(PROVIDERS);
export const shortLabel = (pid) => PROVIDERS[pid].label.split(" (")[0];
const ANTHROPIC_VERSION = "2026-10-21";
// 거절(refusal) 시 서버가 다른 모델로 이어서 답하게 하는 옵션을 쓰는 Claude 모델
const FALLBACK_MODELS = /^claude-(fable-5|mythos-5|opus-5|sonnet-5-5)/;

export class ApiError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

async function call(url, init, label) {
  let res;
  try {
    res = await fetch(url, init);
  } catch (e) {
    if (e && e.name === "AbortError") throw new ApiError("cancelled", "멈췄어요");
    throw new ApiError("network", `${label}에 연결하지 못했어요. 인터넷을 확인해 주세요. 계속 안 되면 이 회사가 브라우저에서 바로 부르는 것을 막아 둔 경우예요(OpenRouter로 같은 모델을 쓸 수 있어요).`);
  }
  if (res.ok) return res;
  let detail = "";
  try { const j = await res.clone().json(); detail = (j.error && (j.error.message || j.error)) || j.message || ""; } catch { try { detail = await res.text(); } catch { /* 없음 */ } }
  detail = String(detail).slice(0, 220);
  if (res.status === 401 || res.status === 403) throw new ApiError("auth", `${label} 키가 맞지 않거나 권한이 없어요. ${detail}`);
  if (res.status === 429) throw new ApiError("rate", `${label} 사용 한도에 걸렸어요. 잠시 뒤 다시 하거나 잔액을 확인해 주세요. ${detail}`);
  if (res.status === 404) throw new ApiError("notfound", `${label}에서 이 모델을 찾지 못했어요. 모델 이름을 확인해 주세요. ${detail}`);
  throw new ApiError("http" + res.status, `${label} 오류 ${res.status}. ${detail}`);
}
const anthropicHeaders = (cfg, extra = {}) => ({
  "x-api-key": cfg.key, "anthropic-version": ANTHROPIC_VERSION,
  "anthropic-dangerous-direct-browser-access": "true", "content-type": "application/json", ...extra,
});
const bearer = (cfg) => ({ authorization: `Bearer ${cfg.key}`, "content-type": "application/json" });

const NOT_CHAT = /(embed|tts|whisper|transcri|dall-e|image|moderation|realtime|audio|search|babbage|davinci|sora|computer-use|guard|rerank|ocr)/i;

// 그 회사의 지금 모델 목록. { chat: [...], stt: [...] } 최신순
export async function fetchModels(pid, cfg) {
  const p = PROVIDERS[pid], label = p.label;
  let items = [];
  if (p.kind === "anthropic") {
    const j = await (await call(`${cfg.base}/models?limit=1000`, { headers: anthropicHeaders(cfg) }, label)).json();
    items = (j.data || []).map((m) => ({ id: m.id, created: Date.parse(m.created_at) || 0 }));
  } else if (p.kind === "gemini") {
    const j = await (await call(`${cfg.base}/models?pageSize=1000`, { headers: { "x-goog-api-key": cfg.key } }, label)).json();
    items = (j.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m) => ({ id: String(m.name || "").replace(/^models\//, ""), created: 0 }))
      .filter((m) => m.id && !/(tts|image|embedding|live|native-audio)/i.test(m.id));
  } else {
    const j = await (await call(`${cfg.base}/models`, { headers: bearer(cfg) }, label)).json();
    items = (j.data || j.models || []).map((m) => ({ id: m.id || m.name, created: (m.created || 0) * (m.created > 1e12 ? 1 : 1000) }));
  }
  const all = items.filter((m) => m.id);
  // 최신순: 만든 날을 주는 회사는 그 순서, Gemini는 버전 숫자가 큰 것이 위로, 나머지는 회사가 준 순서
  if (all.some((m) => m.created)) all.sort((a, b) => b.created - a.created);
  else if (p.kind === "gemini") all.sort((a, b) => b.id.localeCompare(a.id, "en", { numeric: true }));
  return {
    chat: all.filter((m) => !NOT_CHAT.test(m.id)).map((m) => m.id),
    stt: all.filter((m) => /(transcri|whisper)/i.test(m.id)).map((m) => m.id),
  };
}

// ---- 빠르게: 가벼운 모델 고르기와 '생각' 줄이기 (@명령처럼 바로 답이 필요한 곳)
// 회사별로 빠른 모델을 받은 목록(또는 추천 목록)에서 찾는다. 없으면 null → 고른 모델 그대로
const FAST_MODELS = {
  anthropic: [/^claude-haiku-5-5$/, /^claude-haiku-/],
  gemini: [/flash-lite/, /flash/],
  openai: [/^gpt-[\d.]+-mini$/, /-mini$/, /-nano$/],
  deepseek: [/^deepseek-chat$/],
  xai: [/fast/],
  mistral: [/^mistral-small/, /small/],
};
export function fastModelOf(pid, ids) {
  for (const re of FAST_MODELS[pid] || []) { const m = (ids || []).find((x) => re.test(x)); if (m) return m; }
  return null;
}
// 모델마다 받는 설정이 달라서, 아는 것만 보낸다 (모르는 모델이면 아무것도 더하지 않는다)
export function fastParams(pid, model) {
  const m = String(model || "");
  if (pid === "anthropic") {
    // Haiku 5.5·Opus 5·Sonnet 5: 생각을 끌 수 있다(낮은 effort에서). Sonnet 5.5는 between_tools가 '끄기'. Opus 5.5·Fable은 끌 수 없어 effort만 낮춘다
    if (/^claude-(haiku-5-5|opus-5$|sonnet-5$)/.test(m)) return { thinking: { type: "disabled" }, output_config: { effort: "low" } };
    if (/^claude-sonnet-5-5/.test(m)) return { thinking: { type: "between_tools" }, output_config: { effort: "low" } };
    if (/^claude-(opus-5|fable-|mythos-|opus-4-[678]|sonnet-4-6)/.test(m)) return { output_config: { effort: "low" } };
    return {};
  }
  if (pid === "gemini") {
    if (/^gemini-2\.5-flash/.test(m)) return { thinkingConfig: { thinkingBudget: 0 } };
    if (/^gemini-([3-9]|\d\d)/.test(m)) return { thinkingConfig: { thinkingLevel: "low" } };
    return {};
  }
  if (pid === "openai" && /^(o\d|gpt-([5-9]|\d\d))/.test(m)) return { reasoning_effort: "low" };
  if (pid === "openrouter") return { reasoning: { effort: "low" } };
  return {};
}
// 빠르게 설정을 모델이 받지 않으면(400) 설정 없이 한 번 더
const FAST_REJECT = /thinking|effort|reasoning|output_config|between_tools|unknown|unrecognized|not supported|extra inputs/i;
async function tryFast(extra, run) {
  if (!Object.keys(extra).length) return run({});
  try { return await run(extra); } catch (e) {
    if (e && e.code === "http400" && FAST_REJECT.test(e.message)) return run({});
    throw e;
  }
}

// ---- 흘려 받기(SSE): 답을 다 기다리지 않고 쓰는 대로 받는다
async function* sseData(res, signal) {
  const take = (raw) => raw.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
  if (!res.body || !res.body.getReader) {
    for (const raw of (await res.text()).split(/\r?\n\r?\n/)) { const d = take(raw); if (d) yield d; }
    return;
  }
  const rd = res.body.getReader(), dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let m;
      while ((m = /\r?\n\r?\n/.exec(buf))) {
        const d = take(buf.slice(0, m.index));
        buf = buf.slice(m.index + m[0].length);
        if (d) yield d;
      }
    }
    buf += dec.decode();
    const d = take(buf);
    if (d) yield d;
  } catch (e) {
    if ((signal && signal.aborted) || (e && e.name === "AbortError")) throw new ApiError("cancelled", "멈췄어요");
    throw new ApiError("network", "답을 받다가 연결이 끊겼어요. 다시 해 보세요.");
  }
}
const parse = (d) => { try { return JSON.parse(d); } catch { return null; } };
// 흘려 받기를 모르는 주소(직접 입력 등)는 보통 JSON 한 번으로 답한다
const isJson = (res) => /application\/json/i.test(res.headers.get("content-type") || "");

// json: 정리 양식처럼 JSON으로 받을 때 true, @명령처럼 글로 받을 때 false
// onText(지금까지 받은 글): 주면 흘려 받으며 부른다. fast: 생각을 줄여 빨리
export async function complete(pid, cfg, model, prompt, signal, { json = true, onText = null, fast = false } = {}) {
  const p = PROVIDERS[pid], label = p.label;
  const extra = fast ? fastParams(pid, model) : {};
  let acc = "";
  const push = (t) => { if (t) { acc += t; onText(acc); } };
  if (p.kind === "anthropic") {
    const fallback = FALLBACK_MODELS.test(model);
    const headers = anthropicHeaders(cfg, fallback ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {});
    return tryFast(extra, async (more) => {
      const body = { model, max_tokens: 16000, messages: [{ role: "user", content: prompt }], ...more };
      if (fallback) body.fallbacks = "default";
      if (onText) body.stream = true;
      const res = await call(`${cfg.base}/messages`, { method: "POST", headers, body: JSON.stringify(body), signal }, label);
      const refused = () => new ApiError("refused", "Claude가 이 내용의 정리를 거절했어요. 내용이나 모델을 바꿔 보세요.");
      if (!onText || isJson(res)) {
        const j = await res.json();
        if (j.stop_reason === "refusal") throw refused();
        const out = (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
        if (onText) onText(out);
        return out;
      }
      acc = "";
      for await (const d of sseData(res, signal)) {
        const ev = parse(d);
        if (!ev) continue;
        if (ev.type === "content_block_delta" && ev.delta && ev.delta.type === "text_delta") push(ev.delta.text);
        else if (ev.type === "message_delta" && ev.delta && ev.delta.stop_reason === "refusal") throw refused();
        else if (ev.type === "error") throw new ApiError("http500", `${label} 오류. ${((ev.error && ev.error.message) || "").slice(0, 200)}`);
      }
      return acc;
    });
  }
  if (p.kind === "gemini") {
    return tryFast(extra, async (more) => {
      const gen = { ...(json ? { responseMimeType: "application/json" } : {}), ...more };
      const body = { contents: [{ role: "user", parts: [{ text: prompt }] }], ...(Object.keys(gen).length ? { generationConfig: gen } : {}) };
      const verb = onText ? "streamGenerateContent?alt=sse" : "generateContent";
      const res = await call(`${cfg.base}/models/${encodeURIComponent(model)}:${verb}`, {
        method: "POST", headers: { "x-goog-api-key": cfg.key, "content-type": "application/json" }, body: JSON.stringify(body), signal,
      }, label);
      const textOf = (j) => { const cand = ((j && j.candidates) || [])[0]; return cand ? ((cand.content || {}).parts || []).filter((x) => !x.thought).map((x) => x.text || "").join("") : null; };
      if (!onText || isJson(res)) {
        const j = await res.json();
        const out = textOf(Array.isArray(j) ? { candidates: j.flatMap((x) => x.candidates || []) } : j);
        if (out == null) throw new ApiError("refused", "Gemini가 답을 주지 않았어요. 내용이나 모델을 바꿔 보세요.");
        if (onText) onText(out);
        return out;
      }
      acc = "";
      let any = false;
      for await (const d of sseData(res, signal)) {
        const ev = parse(d);
        if (!ev) continue;
        if (ev.error) throw new ApiError("http500", `${label} 오류. ${String(ev.error.message || "").slice(0, 200)}`);
        const t = textOf(ev);
        if (t != null) any = true;
        push(t);
      }
      if (!any) throw new ApiError("refused", "Gemini가 답을 주지 않았어요. 내용이나 모델을 바꿔 보세요.");
      return acc;
    });
  }
  const send = (json, more) => call(`${cfg.base}/chat/completions`, {
    method: "POST", headers: bearer(cfg), signal,
    body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], ...(json ? { response_format: { type: "json_object" } } : {}), ...(onText ? { stream: true } : {}), ...more }),
  }, label);
  return tryFast(extra, async (more) => {
    let res;
    if (!json) res = await send(false, more);
    else try { res = await send(true, more); } catch (e) {
      if (e.code === "http400" && /response_format|json/i.test(e.message)) res = await send(false, more); // JSON 모드를 모르는 모델
      else throw e;
    }
    const contentOf = (msg) => (Array.isArray(msg && msg.content) ? msg.content.map((c) => c.text || "").join("") : (msg && msg.content) || "");
    if (!onText || isJson(res)) {
      const j = await res.json();
      const content = contentOf((((j.choices || [])[0] || {}).message) || {});
      if (!content) throw new ApiError("empty", `${label}의 답이 비어 있어요. 다른 모델로 해 보세요.`);
      if (onText) onText(content);
      return content;
    }
    acc = "";
    for await (const d of sseData(res, signal)) {
      if (d.trim() === "[DONE]") break;
      const ev = parse(d);
      if (!ev) continue;
      if (ev.error) throw new ApiError("http500", `${label} 오류. ${String(ev.error.message || ev.error).slice(0, 200)}`);
      push(contentOf(((ev.choices || [])[0] || {}).delta));
    }
    if (!acc) throw new ApiError("empty", `${label}의 답이 비어 있어요. 다른 모델로 해 보세요.`);
    return acc;
  });
}

// ---- 웹 검색을 붙여 한 번 묻기 (메모의 ?질문 답하기). 되는 회사: Claude, Gemini, OpenAI, OpenRouter
// 돌려주는 것: { text, sources: [주소나 사이트 이름], searched: 실제로 찾아봤는지 }
// 이 모델·키에서 웹 검색을 받지 않으면(400) ApiError("noweb") → 부르는 쪽이 검색 없이 다시 묻는다
export const WEB_PIDS = ["anthropic", "gemini", "openai", "openrouter"];
export const webCapable = (pid) => WEB_PIDS.includes(pid);
// Claude 4.6 뒤 모델은 새 웹 검색(결과를 걸러 읽기), 그 앞 모델은 기본 웹 검색
const NEW_WEB = /^claude-(fable|mythos|opus-5|sonnet-5|haiku-5|opus-4-[6-9]|sonnet-4-[6-9])/;
const uniq = (a) => [...new Set(a.filter(Boolean))];
export async function completeWeb(pid, cfg, model, prompt, signal, { fast = false, tz = "" } = {}) {
  const p = PROVIDERS[pid], label = p.label;
  if (!webCapable(pid)) throw new ApiError("noweb", `${label}는 웹 검색을 못 해요`);
  const extra = fast ? fastParams(pid, model) : {};
  const noweb = (e) => {
    if (e && (e.code === "http400" || (pid === "openai" && e.code === "notfound"))) throw new ApiError("noweb", e.message);
    throw e;
  };
  try {
    if (p.kind === "anthropic") {
      const fallback = FALLBACK_MODELS.test(model);
      const headers = anthropicHeaders(cfg, fallback ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {});
      const tool = { type: NEW_WEB.test(model) ? "web_search_20260318" : "web_search_20250305", name: "web_search", max_uses: 3, ...(tz ? { user_location: { type: "approximate", timezone: tz } } : {}) };
      return await tryFast(extra, async (more) => {
        const messages = [{ role: "user", content: prompt }];
        let blocks = [];
        for (let k = 0; k < 4; k++) {
          const body = { model, max_tokens: 4000, messages, tools: [tool], ...more };
          if (fallback) body.fallbacks = "default";
          const j = await (await call(`${cfg.base}/messages`, { method: "POST", headers, body: JSON.stringify(body), signal }, label)).json();
          if (j.stop_reason === "refusal") throw new ApiError("refused", "Claude가 이 질문에 답하지 않았어요.");
          blocks = blocks.concat(j.content || []);
          if (j.stop_reason !== "pause_turn") break;
          messages.push({ role: "assistant", content: j.content || [] }); // 검색이 길어져 잠시 멈춘 것: 이어서
        }
        const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("");
        const cited = blocks.flatMap((b) => (b.type === "text" && b.citations) || []).map((c) => c.url);
        const found = blocks.filter((b) => b.type === "web_search_tool_result" && Array.isArray(b.content)).flatMap((b) => b.content.map((r) => r.url));
        return { text, sources: uniq(cited.length ? cited : found), searched: blocks.some((b) => b.type === "server_tool_use") };
      });
    }
    if (p.kind === "gemini") {
      return await tryFast(extra, async (more) => {
        const body = { contents: [{ role: "user", parts: [{ text: prompt }] }], tools: [{ google_search: {} }], ...(Object.keys(more).length ? { generationConfig: more } : {}) };
        const j = await (await call(`${cfg.base}/models/${encodeURIComponent(model)}:generateContent`, {
          method: "POST", headers: { "x-goog-api-key": cfg.key, "content-type": "application/json" }, body: JSON.stringify(body), signal,
        }, label)).json();
        const cand = ((j && j.candidates) || [])[0];
        if (!cand) throw new ApiError("refused", "Gemini가 답을 주지 않았어요.");
        const text = ((cand.content || {}).parts || []).filter((x) => !x.thought).map((x) => x.text || "").join("");
        const g = cand.groundingMetadata || {};
        // Gemini가 주는 주소는 구글을 거쳐 가는 긴 주소라 사이트 이름만 쓴다
        const sources = uniq((g.groundingChunks || []).map((c) => c.web && (c.web.title || "")));
        return { text, sources, searched: Boolean((g.webSearchQueries || []).length || sources.length) };
      });
    }
    if (pid === "openai") {
      // 웹 검색은 Responses API로
      const more = extra.reasoning_effort ? { reasoning: { effort: extra.reasoning_effort } } : {};
      return await tryFast(more, async (m2) => {
        const body = { model, input: prompt, tools: [{ type: "web_search" }], ...m2 };
        const j = await (await call(`${cfg.base}/responses`, { method: "POST", headers: bearer(cfg), body: JSON.stringify(body), signal }, label)).json();
        const parts = (j.output || []).filter((o) => o.type === "message").flatMap((o) => o.content || []).filter((c) => c.type === "output_text");
        const text = parts.map((c) => c.text || "").join("");
        const sources = uniq(parts.flatMap((c) => c.annotations || []).filter((a) => a.type === "url_citation").map((a) => a.url));
        return { text, sources, searched: (j.output || []).some((o) => o.type === "web_search_call") };
      });
    }
    // OpenRouter: 웹 플러그인
    return await tryFast(extra, async (more) => {
      const body = { model, messages: [{ role: "user", content: prompt }], plugins: [{ id: "web", max_results: 3 }], ...more };
      const j = await (await call(`${cfg.base}/chat/completions`, { method: "POST", headers: bearer(cfg), body: JSON.stringify(body), signal }, label)).json();
      const msg = (((j.choices || [])[0] || {}).message) || {};
      const text = Array.isArray(msg.content) ? msg.content.map((c) => c.text || "").join("") : msg.content || "";
      const sources = uniq((msg.annotations || []).filter((a) => a.type === "url_citation").map((a) => (a.url_citation || {}).url));
      return { text, sources, searched: sources.length > 0 };
    });
  } catch (e) { return noweb(e); }
}

export function parseJsonLoose(text) {
  const t = String(text || "").trim();
  try { return JSON.parse(t); } catch { /* 다음 방법 */ }
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(t);
  if (fence) { try { return JSON.parse(fence[1]); } catch { /* 다음 방법 */ } }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* 실패 */ } }
  throw new ApiError("json", "정리 결과의 형식이 어긋났어요. 다시 누르거나 다른 모델로 해 보세요.");
}

// ---- 녹음 받아쓰기 (Gemini, OpenAI)
function blobToBase64(blob) {
  return new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] || ""); r.onerror = () => bad(r.error); r.readAsDataURL(blob); });
}
export async function transcribe(mode, cfg, model, blob, signal) {
  const mime = (blob.type || "audio/webm").split(";")[0];
  if (mode === "gemini") {
    if (blob.size > 19 * 1024 * 1024) throw new ApiError("big", "녹음이 20MB를 넘어요. 나눠서 녹음해 주세요.");
    const body = { contents: [{ role: "user", parts: [
      { inlineData: { mimeType: mime, data: await blobToBase64(blob) } },
      { text: "이 녹음을 들리는 그대로 받아 적어 주세요. 문장마다 줄을 바꾸고, 받아 적은 말 외에는 아무것도 쓰지 마세요." },
    ] }] };
    const j = await (await call(`${cfg.base}/models/${encodeURIComponent(model || "gemini-3.5-flash-lite")}:generateContent`, {
      method: "POST", headers: { "x-goog-api-key": cfg.key, "content-type": "application/json" }, body: JSON.stringify(body), signal,
    }, "Google Gemini")).json();
    return (((j.candidates || [])[0] || {}).content || { parts: [] }).parts.map((x) => x.text || "").join("").trim();
  }
  if (mode === "openai") {
    if (blob.size > 24 * 1024 * 1024) throw new ApiError("big", "녹음이 25MB를 넘어요. 나눠서 녹음해 주세요.");
    const fd = new FormData();
    fd.append("file", blob, `recording.${mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm"}`);
    fd.append("model", model || "whisper-1");
    fd.append("language", "ko");
    const j = await (await call(`${cfg.base}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${cfg.key}` }, body: fd, signal }, "OpenAI")).json();
    return String(j.text || "").trim();
  }
  throw new ApiError("mode", "받아쓰기 방식을 확인해 주세요.");
}

// ---- AI 정리 양식 (note-tools/templates 의 음성 양식과 같은 내용)
export const TEMPLATES = [
  {
    name: "생각 정리", tags: ["음성메모"],
    instructions: "떠오른 생각을 메모하거나 말로 남긴 것이다.\n내용을 빠짐없이 살리되 \"어, 그러니까\" 같은 군더더기와 같은 말 반복은 버린다.\n메모 말투(~함, ~하자)로 쓴다. 쓰지 않은 내용은 더하지 않는다.\n할 일은 분명히 해야 할 일로 나온 것만 뽑는다.",
    shape: { title: "20자 안팎 제목", tags: ["주제 태그 1~3개, # 없이"], body: "다듬은 본문. 문단은 빈 줄로 구분", todos: ["해야 할 일. 없으면 빈 배열"] },
    skeleton: "# {title}\n\n{body}\n\n## 할 일\n{todos}\n\n> [!quote]- 원래 메모\n> {source}",
  },
  {
    name: "회의록", tags: ["회의"],
    instructions: "여러 사람이 나눈 대화를 받아쓰거나 메모한 것이다. 회의록으로 정리한다.\n제목은 \"회의 - 주제\" 형식으로 쓴다. 누가 말했는지 표시가 없으면 화자를 짐작해 붙이지 않는다.\n결정된 것과 할 일은 실제로 합의된 것만 적는다. 담당자와 기한은 나온 경우에만 붙인다.",
    shape: { title: "회의 - 주제", tags: ["주제 태그 1~3개, # 없이"], oneLine: "한 줄 요약", decisions: ["합의된 결정. 없으면 빈 배열"], todos: ["할 일. 없으면 빈 배열"], discussion: "논의 흐름을 주제별로 정리한 글" },
    skeleton: "# {title}\n\n## 한 줄 요약\n{oneLine}\n\n## 결정된 것\n{decisions}\n\n## 할 일\n{todos}\n\n## 논의 내용\n{discussion}\n\n> [!quote]- 원래 메모\n> {source}",
  },
  {
    name: "공부 노트", tags: ["공부"],
    instructions: "강의나 논문 내용을 정리한 메모다. 핵심 3줄, 개념 정리, 더 찾아볼 것을 뽑는다.\n나온 출처(책, 논문 이름)는 개념 정리에 그대로 적는다. 나오지 않은 출처, PMID, 수치는 절대 만들지 않는다.",
    shape: { title: "주제", tags: ["주제 태그 1~3개, # 없이"], keyPoints: ["핵심 3줄. 각 한 문장"], concepts: "개념별로 정리한 글", questions: ["더 찾아볼 것. 없으면 빈 배열"] },
    skeleton: "# {title}\n\n## 핵심 3줄\n{keyPoints}\n\n## 개념 정리\n{concepts}\n\n## 더 찾아볼 것\n{questions}\n\n> [!quote]- 원래 메모\n> {source}",
  },
];

const pad = (n) => String(n).padStart(2, "0");
export const stamp = (d) => ({ y: d.getFullYear(), m: pad(d.getMonth() + 1), d: pad(d.getDate()), hh: pad(d.getHours()), mm: pad(d.getMinutes()) });
const sentences = (t) => String(t || "").split("\n").flatMap((l) => l.replace(/\s+/g, " ").trim().split(/(?<=[.?!])\s+/)).filter(Boolean);
function renderField(name, v) {
  if (name === "source") return sentences(v).join("\n");
  if (name === "todos") return (v || []).filter(Boolean).map((x) => `- [ ] ${x}`).join("\n");
  if (Array.isArray(v)) return v.filter(Boolean).map((x) => `- ${x}`).join("\n");
  return v == null ? "" : String(v).trim();
}
export function renderSkeleton(skeleton, data) {
  const PH = /\{(\w+)\}/g;
  const blocks = [[]];
  for (const line of skeleton.split("\n")) {
    if (/^#{1,6}\s/.test(line) || /^>\s*\[!/.test(line)) blocks.push([line]);
    else blocks[blocks.length - 1].push(line);
  }
  const out = [];
  for (const block of blocks.filter((b) => b.length)) {
    const names = [...block.join("\n").matchAll(PH)].map((m) => m[1]);
    const values = Object.fromEntries(names.map((n) => [n, renderField(n, data[n])]));
    if (names.length && names.every((n) => !values[n])) continue;
    for (const line of block) {
      const only = /^([>\s]*)\{(\w+)\}\s*$/.exec(line);
      if (only) {
        const v = values[only[2]];
        if (!v) continue;
        out.push(...v.split("\n").map((l) => (only[1] + l).replace(/\s+$/, "")));
        continue;
      }
      out.push(line.replace(PH, (_, n) => (values[n] || "").replace(/\s*\n\s*/g, " ")));
    }
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
function yamlScalar(v) {
  const s = String(v);
  const needs = /^[\s\-?:,\[\]{}#&*!|>'"%@`]/.test(s) || /:\s|:$|\s#|[,\[\]{}]/.test(s) || /\s$/.test(s) || /^(true|false|yes|no|null|~)$/i.test(s);
  return needs ? JSON.stringify(s) : s;
}
export function toFrontmatter(obj) {
  const lines = ["---"];
  for (const [k, v] of Object.entries(obj)) {
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) continue;
    lines.push(Array.isArray(v) ? `${k}: [${v.map(yamlScalar).join(", ")}]` : `${k}: ${yamlScalar(v)}`);
  }
  lines.push("---");
  return lines.join("\n");
}
export const safeTitle = (t) => String(t || "").replace(/[\\/:*?"<>|#^\[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80).trim() || "제목 없음";
const str = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));
const arr = (v) => (Array.isArray(v) ? v.map((x) => str(x).trim()).filter(Boolean) : typeof v === "string" && v.trim() ? [v.trim()] : []);
export function coerce(tpl, raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const data = {};
  for (const [k, ex] of Object.entries(tpl.shape)) data[k] = Array.isArray(ex) ? arr(src[k]) : str(src[k]).trim();
  return data;
}
export function organizedNote(tpl, data, source, at, model) {
  const title = data.title || (sentences(source)[0] || "").slice(0, 24) || "제목 없음";
  const tags = [...new Set(["Mneme", ...tpl.tags, ...(data.tags || []).map((t) => t.replace(/^#/, "").replace(/\s+/g, ""))])].filter(Boolean);
  const p = stamp(at);
  const fm = toFrontmatter({ title, created: `${p.y}-${p.m}-${p.d} ${p.hh}:${p.mm}`, tags, 양식: tpl.name, 모델: model });
  return `${fm}\n${renderSkeleton(tpl.skeleton, { ...data, title, source })}`;
}
export function buildPrompt(tpl, text) {
  return [
    "너는 사용자의 메모(직접 쓴 글이거나 말로 받아쓴 글)를 정리하는 비서다. 아래 [메모]를 [양식 지시]에 따라 정리해서 JSON 객체 하나로만 답한다. 다른 말이나 코드 블록 표시는 쓰지 않는다.",
    "",
    "규칙",
    "- 메모에 없는 사실, 숫자, 이름, 출처(PMID, DOI 등)는 만들지 않는다. 모르면 빈 문자열이나 빈 배열로 둔다.",
    "- 받아쓰기가 잘못 알아들은 낱말은 문맥에 맞게 바로잡는다.",
    "- 한국어로 쓴다. 값 안에 마크다운 제목(#)은 쓰지 않는다.",
    "",
    `[양식 지시: ${tpl.name}]`,
    tpl.instructions,
    "",
    "[JSON 형식] 키는 이대로 두고, 값의 설명 대신 실제 내용을 채운다:",
    JSON.stringify(tpl.shape, null, 2),
    "",
    "[메모]",
    '"""', text, '"""',
  ].join("\n");
}

// ---- @명령: 메모 안에서 AI에게 시키기
const DOW_FULL = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];
export function nowText(d) {
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW_FULL[d.getDay()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
// ai: parseAiLine 결과, memo: @줄을 뺀 메모
// 답은 메모의 @줄 자리에 바로 들어간다. 메모 전체를 고치는 일이면 고친 메모 전체를 받아 바꿔 보여 준다
export const EDIT_MARK = "[전체 수정]";
export function buildAskPrompt(ai, memo, now) {
  const p = ai.preset;
  let ask = p ? p.ask.replace("{arg}", ai.arg || p.arg || "").trim() : ai.text;
  if (p && ai.arg && !p.ask.includes("{arg}")) ask += `\n덧붙인 요청: ${ai.arg}`;
  const m = String(memo || "").trim();
  // 명령마다(자유 질문이면 질문의 종류마다) 답의 꼴이 다르다
  const h = p ? harnessFor(p, ai.arg) : freeHarness(ai.text);
  const how = p
    ? p.mode === "edit"
      ? ["- 고친 메모 전체만 쓴다. 메모에 없던 설명이나 덧붙이는 말은 쓰지 않는다."]
      : ["- 메모의 @줄 자리에 들어갈 내용만 쓴다."]
    : [
      `- 요청이 메모 전체를 고치는 일(고쳐 쓰기, 말투 바꾸기, 줄이기, 번역 등)이면 첫 줄에 ${EDIT_MARK}이라고만 쓰고, 다음 줄부터 고친 메모 전체를 쓴다. 이때는 아래 [답의 꼴]을 따르지 않는다.`,
      "- 그 밖의 요청(질문, 새로 쓰기, 뽑아내기 등)이면 메모의 @줄 자리에 들어갈 내용만 쓴다.",
    ];
  return [
    "너는 메모 앱 'Mneme' 안의 비서다. 사용자가 메모를 쓰다가 '@'로 시킨 일을 한다.",
    `지금: ${nowText(now)} (한국 시간)`,
    "",
    "규칙",
    "- 결과만 쓴다. 인사, '물론이죠' 같은 말, 요청을 되풀이하는 말, 끝인사는 쓰지 않는다.",
    "- 메모에 바로 붙여 넣을 수 있게 깔끔하게 쓴다. 굵게(**)나 마크다운 제목(# 제목)은 쓰지 않는다.",
    "- 줄의 꼴(목록 기호, 번호, 들여쓰기, 표)은 아래 [답의 꼴]을 그대로 따른다. [답의 꼴]에 말이 없을 때만 목록을 '- '로 쓴다.",
    ...how,
    "- 따로 말이 없으면 한국어로 답한다.",
    "- 모르는 사실은 지어내지 않는다. 오늘 날씨, 시세처럼 지금 알 수 없는 정보는 알 수 없다고 짧게 말한다.",
    "",
    ...harnessLines(h),
    "",
    "[메모]",
    '"""', m ? m.slice(0, 16000) : "(빈 메모)", '"""',
    "",
    "[요청]",
    ask,
  ].join("\n");
}
// AI 답 → { mode: "add" | "edit", text }
function tidy(t) {
  let x = String(t || "").replace(/\r\n?/g, "\n").trim();
  const fence = /^```[\w-]*\n([\s\S]*?)\n?```$/.exec(x);
  if (fence) x = fence[1].trim();
  return x.replace(/\*\*(.+?)\*\*/g, "$1").replace(/[ \t]+$/gm, "");
}
// 흘려 받는 중인 답 → { mode, text } (자유 요청에서 [전체 수정] 표시가 아직 다 안 왔으면 null)
export function readPartial(out, ai) {
  let x = String(out || "").replace(/\r\n?/g, "\n").replace(/^\s+/, "");
  let mode = ai && ai.preset ? ai.preset.mode || "add" : "add";
  if (!(ai && ai.preset)) {
    const mark = /^\[\s*전체\s*수정\s*\]\s*/.exec(x);
    if (mark) { mode = "edit"; x = x.slice(mark[0].length); }
    else if (/^\[[^\]\n]{0,8}$/.test(x)) return null;
  }
  if (/^`{1,3}[\w-]*$/.test(x)) return null; // 코드 울타리가 오는 중
  x = x.replace(/^```[\w-]*\n/, "").replace(/\n?`{1,3}$/, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/[ \t]+$/gm, "");
  return x ? { mode, text: x } : null;
}
export function readAnswer(out, ai) {
  let x = tidy(out), mode = ai && ai.preset ? ai.preset.mode || "add" : "add";
  const mark = /^\[\s*전체\s*수정\s*\]\s*/.exec(x);
  if (mark) { x = tidy(x.slice(mark[0].length)); mode = "edit"; }
  return { mode, text: x };
}
