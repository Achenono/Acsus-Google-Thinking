/* Acsus-Google-Thinking | AGPL-3.0-or-later */

// src/shared/json.ts
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function stringValue(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}
function parseObject(text) {
  try {
    const value = JSON.parse(text);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

// src/shared/settings.ts
var PLUGIN_ID = "acsus-google-thinking";
var PROTOCOL = 1;
var GENERATE_PATH = "/api/backends/chat-completions/generate";
var PLUGIN_PATH = `/api/plugins/${PLUGIN_ID}`;
var CONTROLS_HEADER = "X-AGT-Controls";
var MAX_CONTROLS_HEADER_BYTES = 4096;
var MAX_EXCLUSIONS = 30;
var MAX_EXCLUSION_LENGTH = 80;
var MAX_LOG_MODULES = 20;
var DEFAULT_SIGNATURE_REPLAY_DEPTH = 1;
function validReplayDepth(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= -1;
}
var LOG_LEVELS = ["debug", "info", "warn", "error"];
function defaultSettings(development = false) {
  return {
    enabled: true,
    forceAllModels: false,
    exclusions: [],
    maxRetries: 1,
    signatureReplayDepth: DEFAULT_SIGNATURE_REPLAY_DEPTH,
    signatureReplayMode: "sliding",
    logRequestBody: true,
    safetyBaseOff: true,
    safetyJailbreakOff: true,
    disableCivicAnswers: true,
    disableUpstreamStore: true,
    greenWorldInfoMacro: false,
    log: { enabled: true, level: development ? "info" : "warn", modules: "*" },
    repositoryUrl: ""
  };
}
function normalizeControls(value) {
  if (!isObject(value)) return defaultSettings();
  const log = isObject(value.log) ? value.log : {};
  const level = LOG_LEVELS.find((item) => item === log.level) ?? "warn";
  return {
    forceAllModels: value.forceAllModels === true,
    exclusions: Array.isArray(value.exclusions) ? value.exclusions.filter((item) => typeof item === "string").slice(0, MAX_EXCLUSIONS).map((item) => item.trim().toLowerCase().slice(0, MAX_EXCLUSION_LENGTH)).filter(Boolean) : [],
    maxRetries: value.maxRetries === 0 || value.maxRetries === 2 ? value.maxRetries : 1,
    signatureReplayDepth: validReplayDepth(value.signatureReplayDepth) ? value.signatureReplayDepth : DEFAULT_SIGNATURE_REPLAY_DEPTH,
    signatureReplayMode: value.signatureReplayMode === "chunked" ? "chunked" : "sliding",
    logRequestBody: value.logRequestBody !== false,
    safetyBaseOff: value.safetyBaseOff !== false,
    safetyJailbreakOff: value.safetyJailbreakOff !== false,
    disableCivicAnswers: value.disableCivicAnswers !== false,
    disableUpstreamStore: value.disableUpstreamStore !== false,
    log: {
      enabled: log.enabled !== false,
      level,
      modules: Array.isArray(log.modules) ? log.modules.filter((item) => typeof item === "string").slice(0, MAX_LOG_MODULES) : "*"
    }
  };
}
function normalizeSettings(value, development = false) {
  const defaults = defaultSettings(development);
  if (!isObject(value)) return defaults;
  return {
    ...normalizeControls(value),
    enabled: value.enabled !== false,
    greenWorldInfoMacro: value.greenWorldInfoMacro === true,
    repositoryUrl: stringValue(value.repositoryUrl).slice(0, 240)
  };
}

// src/utils/logger.ts
var RANK = { debug: 0, info: 1, warn: 2, error: 3 };
var DEFAULT = { enabled: true, level: "warn", modules: "*" };
function createLogger(module, getConfig = () => DEFAULT) {
  function emit(level, message, metadata) {
    const config = getConfig();
    if (!config.enabled || RANK[level] < RANK[config.level]) return;
    if (config.modules !== "*" && !config.modules.includes(module)) return;
    if (metadata) console[level](`[AGT:${module}] ${message}`, metadata);
    else console[level](`[AGT:${module}] ${message}`);
  }
  return {
    debug: (message, metadata) => emit("debug", message, metadata),
    info: (message, metadata) => emit("info", message, metadata),
    warn: (message, metadata) => emit("warn", message, metadata),
    error: (message, metadata) => emit("error", message, metadata)
  };
}

// src/shared/model-policy.ts
var NON_TEXT = /(?:-image|imagen|-tts|embedding|aqa|learnlm|gemma)/i;
var TEXT_REASONING = /^(?:gemini-2\.5-(?:flash|pro)|gemini-helium(?:-|$)|gemini-(?:[3-9]|\d{2,}))/i;
function acceptsModel(model, controls) {
  if (NON_TEXT.test(model)) return false;
  if (controls.exclusions.some((word) => word && model.toLowerCase().includes(word.toLowerCase()))) return false;
  return controls.forceAllModels || TEXT_REASONING.test(model);
}

// src/frontend/fetch-dispatch.ts
function compileDispatcher() {
  const externref = 111;
  const ascii = (name) => [name.length, ...Array.from(name, (character) => character.charCodeAt(0))];
  const section = (id, data) => [id, data.length, ...data];
  const body = [
    1,
    1,
    externref,
    // One local for the result of intercept().
    32,
    0,
    32,
    1,
    16,
    0,
    // call intercept(input, init)
    34,
    2,
    209,
    // Save result; test ref.is_null.
    4,
    64,
    // if (result === null)
    32,
    0,
    32,
    1,
    18,
    1,
    // return_call original(input, init)
    11,
    32,
    2,
    11
    // end if; return result.
  ];
  const code = Uint8Array.of(
    0,
    97,
    115,
    109,
    1,
    0,
    0,
    0,
    ...section(1, [1, 96, 2, externref, externref, 1, externref]),
    ...section(2, [2, ...ascii("host"), ...ascii("intercept"), 0, 0, ...ascii("host"), ...ascii("original"), 0, 0]),
    ...section(3, [1, 0]),
    ...section(7, [1, ...ascii("dispatch"), 0, 2]),
    ...section(10, [1, body.length, ...body])
  );
  try {
    return new WebAssembly.Module(code);
  } catch {
    return null;
  }
}
function dispatcherFactory() {
  let module;
  return (intercept, original) => {
    if (module === void 0) module = compileDispatcher();
    if (module) {
      try {
        return new WebAssembly.Instance(module, { host: { intercept, original } }).exports.dispatch;
      } catch {
      }
    }
    return (input, init) => intercept(input, init) ?? original(input, init);
  };
}
var createFetchDispatch = dispatcherFactory();

// src/frontend/floor-usage.ts
function count(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function usageReader(model, commit, signal) {
  let promptTokens = null;
  let cachedTokens = null;
  let thoughtsTokens = null;
  let candidatesTokens = null;
  let finished = false;
  const finish = () => {
    if (finished || signal?.aborted || promptTokens === null) return;
    finished = true;
    commit({ v: 1, model, promptTokens, cachedTokens: cachedTokens ?? 0, thoughtsTokens, candidatesTokens, recordedAt: Date.now() });
  };
  const collect = (data) => {
    const prompt = data.promptTokenCount ?? data.prompt_token_count ?? data.promptTokens;
    const cached = data.cachedContentTokenCount ?? data.cached_content_token_count ?? data.cachedTokens;
    const thoughts = data.thoughtsTokenCount ?? data.thoughts_token_count ?? data.thoughtsTokens;
    const candidates = data.candidatesTokenCount ?? data.candidates_token_count ?? data.candidatesTokens;
    if (count(prompt)) promptTokens = prompt;
    if (count(cached)) cachedTokens = cached;
    if (count(thoughts)) thoughtsTokens = thoughts;
    if (count(candidates)) candidatesTokens = candidates;
  };
  return { collect, finish };
}
function observeFloorUsage(response, model, commit, signal) {
  if (response.status !== 200 || signal?.aborted) return response;
  const { collect, finish } = usageReader(model, commit, signal);
  if (!response.body || !/^text\/event-stream\b/i.test(response.headers.get("Content-Type") ?? "")) {
    const data = parseObject(response.headers.get("X-AGT-Usage") ?? "");
    if (data) {
      collect(data);
      finish();
    }
    return response;
  }
  const decoder = new TextDecoder();
  let pending = "";
  const feed = (text) => {
    const frames = (pending + text).split(/\r\n\r\n|\n\n|\r\r/);
    pending = frames.pop() ?? "";
    for (const frame of frames) {
      const data = frame.split(/\r\n?|\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
      if (data.trim() === "[DONE]") {
        finish();
        continue;
      }
      if (!data.includes("usageMetadata") && !data.includes("usage_metadata")) continue;
      const parsed = parseObject(data);
      const usage = parsed?.usageMetadata ?? parsed?.usage_metadata;
      if (isObject(usage)) collect(usage);
    }
  };
  const body = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      controller.enqueue(chunk);
      try {
        feed(decoder.decode(chunk, { stream: true }));
      } catch {
        pending = "";
      }
    },
    flush() {
      try {
        feed(`${decoder.decode()}

`);
        finish();
      } catch {
      }
    }
  }));
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

// src/frontend/fetch-adapter.ts
var HOST_METADATA_LIMIT = 8192;
function generationUrl(input, init, origin) {
  try {
    const request = input instanceof Request ? input : null;
    const method = init?.method ?? request?.method;
    if (method?.toUpperCase() !== "POST") return null;
    const url = new URL(request?.url ?? String(input), origin);
    return url.origin === origin && url.pathname === GENERATE_PATH && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}
function hostStringRequest(input, init, context) {
  if (!context || input instanceof Request || typeof init?.body !== "string") return null;
  try {
    const body = init.body;
    const type = /^\{"type":"([a-z_]+)","messages":\[/.exec(body.slice(0, 64))?.[1];
    if (Object.getPrototypeOf(init) !== Object.prototype || !body.endsWith("}") || !type) return null;
    const host = context();
    const source = host?.chatCompletionSettings?.chat_completion_source;
    if (source !== "makersuite" && source !== "vertexai") return null;
    const model = host?.getChatCompletionModel?.();
    if (typeof model !== "string" || !model) return null;
    const suffix = body.slice(-HOST_METADATA_LIMIT);
    const boundary = suffix.lastIndexOf('],"model":');
    if (boundary < 0) return null;
    const metadata = parseObject(`{${suffix.slice(boundary + 2)}`);
    if (metadata?.model !== model || metadata.chat_completion_source !== source) return null;
    if (Object.keys(init).length !== Object.getOwnPropertyNames(init).length) return null;
    const headers = new Headers(init.headers);
    if (!/^application\/json(?:\s*;|$)/i.test(headers.get("Content-Type") ?? "")) return null;
    return { model, type, init: { ...init, body, headers } };
  } catch {
    return null;
  }
}
async function readGeneration(input, init, url) {
  try {
    const request = input instanceof Request ? new Request(input.clone(), init) : new Request(url, init);
    const payload = parseObject(await request.clone().text());
    if (typeof payload?.model !== "string" || !["makersuite", "vertexai"].includes(String(payload.chat_completion_source))) return null;
    return { request, payload, model: payload.model };
  } catch {
    return null;
  }
}
function wireControls(settings, backend) {
  const controls = { ...normalizeControls(settings) };
  if (!backend.signatureReplay) delete controls.signatureReplayDepth;
  if (!backend.signatureChunked) delete controls.signatureReplayMode;
  if (!backend.safetyEnvelope) {
    delete controls.safetyBaseOff;
    delete controls.safetyJailbreakOff;
    delete controls.disableCivicAnswers;
    delete controls.disableUpstreamStore;
  }
  return controls;
}
function limitLegacyHistory(payload, depth) {
  if (!Array.isArray(payload.messages)) return false;
  let signedGroup = false;
  let older = depth === 0;
  let changed = false;
  for (let index = payload.messages.length - 1; index >= 0; index--) {
    const message = payload.messages[index];
    if (!isObject(message)) continue;
    const model = message.role === "assistant" || message.role === "model";
    if (!model && signedGroup) older = true;
    if (typeof message.signature !== "string" || !message.signature) continue;
    const text = Array.isArray(message.content) ? message.content.some((part) => isObject(part) && part.type === "text" && typeof part.text === "string" && part.text !== "") : Boolean(message.content) && !(Array.isArray(message.tool_calls) && message.tool_calls.length);
    if (older || !model || !text) {
      delete message.signature;
      changed = true;
    } else signedGroup = true;
  }
  return changed;
}
async function rejectedControlsHeader(response) {
  if (!response.headers.has("X-AGT-Server")) return false;
  try {
    const data = await response.clone().json();
    return isObject(data) && isObject(data.error) && data.error.code === "INVALID_CONTROLS_HEADER";
  } catch {
    return false;
  }
}
function encodeControlsHeader(controls) {
  const json = JSON.stringify(controls);
  if (json.length > MAX_CONTROLS_HEADER_BYTES) return null;
  const ascii = json.replace(/[^\x20-\x7e]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
  return ascii.length <= MAX_CONTROLS_HEADER_BYTES ? ascii : null;
}
function createThinkingFetch(originalFetch, origin, settings, health, enabled = () => true, missingRoute, context, beginUsage) {
  return createFetchDispatch((input, init) => {
    if (!enabled()) return null;
    const url = generationUrl(input, init, origin);
    if (!url) return null;
    const config = settings();
    if (!config.enabled) return null;
    return redirectGeneration(input, init, url, config);
  }, originalFetch);
  async function redirectGeneration(input, init, url, config) {
    const native = hostStringRequest(input, init, context);
    const decoded = native ? null : await readGeneration(input, init, url);
    const model = native?.model ?? decoded?.model;
    if (model === void 0 || !acceptsModel(model, config)) return originalFetch(input, init);
    const signal = native?.init.signal ?? decoded?.request.signal;
    const type = native?.type ?? decoded?.payload.type;
    const commit = beginUsage?.(type, signal);
    const observe = (response2) => commit ? observeFloorUsage(response2, model, commit, signal) : response2;
    const backend = await health();
    if (!backend.ready || !enabled()) return originalFetch(input, init);
    const latest = settings();
    if (!latest.enabled || !acceptsModel(model, latest)) return originalFetch(input, init);
    const controls = wireControls(latest, backend);
    const header = native && backend.controlsHeader ? encodeControlsHeader(controls) : null;
    let response;
    if (native && header !== null) {
      native.init.signal?.throwIfAborted();
      if (!backend.signatureReplay && native.init.body.includes('"signature"')) {
        const payload = parseObject(native.init.body);
        if (payload && limitLegacyHistory(payload, latest.signatureReplayDepth)) native.init.body = JSON.stringify(payload);
      }
      native.init.headers.set(CONTROLS_HEADER, header);
      url.pathname = `${PLUGIN_PATH}/generate`;
      response = await originalFetch(url, native.init);
      const sentSignatureReplay = "signatureReplayDepth" in controls && typeof controls.signatureReplayDepth === "number";
      const sentSafetyEnvelope = "safetyBaseOff" in controls;
      const signatureChunked = "signatureReplayMode" in controls;
      if (response.status === 400 && (sentSignatureReplay || sentSafetyEnvelope || signatureChunked) && await rejectedControlsHeader(response)) {
        return observe(await retryLegacyHeader(url, native, response, {
          signatureReplay: sentSignatureReplay,
          signatureChunked,
          ...sentSignatureReplay ? { depth: controls.signatureReplayDepth } : {},
          safetyEnvelope: sentSafetyEnvelope
        }));
      }
    } else {
      const generation = decoded ?? await readGeneration(input, init, url);
      const legacySettings = decoded ? latest : settings();
      if (!generation || !enabled() || !legacySettings.enabled || !acceptsModel(generation.model, legacySettings)) return originalFetch(input, init);
      generation.request.signal.throwIfAborted();
      url.pathname = `${PLUGIN_PATH}/generate`;
      const redirected = new Request(url, generation.request);
      if (!backend.signatureReplay) limitLegacyHistory(generation.payload, legacySettings.signatureReplayDepth);
      const updated = new Request(redirected, { body: JSON.stringify({ ...generation.payload, _agt: wireControls(legacySettings, backend) }) });
      updated.headers.delete(CONTROLS_HEADER);
      response = await originalFetch(updated);
    }
    if (response.status === 404 && !response.headers.has("X-AGT-Server")) {
      await response.body?.cancel();
      missingRoute?.();
      return originalFetch(input, init);
    }
    return observe(response);
  }
  async function retryLegacyHeader(url, native, rejected, sent) {
    native.init.signal?.throwIfAborted();
    if (!enabled()) return rejected;
    const backend = await health(true);
    native.init.signal?.throwIfAborted();
    const downgraded = sent.signatureReplay && !backend.signatureReplay || sent.signatureChunked && !backend.signatureChunked || sent.safetyEnvelope && !backend.safetyEnvelope;
    if (!backend.ready || !downgraded || !enabled()) return rejected;
    const config = settings();
    if (!config.enabled || !acceptsModel(native.model, config)) return rejected;
    const controls = wireControls(config, backend);
    const headers = new Headers(native.init.headers);
    const header = backend.controlsHeader ? encodeControlsHeader(controls) : null;
    if (!backend.signatureReplay) {
      const payload2 = parseObject(native.init.body);
      if (!payload2) return rejected;
      limitLegacyHistory(payload2, sent.depth === 0 ? 0 : config.signatureReplayDepth);
      if (header === null) {
        headers.delete(CONTROLS_HEADER);
        payload2._agt = controls;
      } else {
        headers.set(CONTROLS_HEADER, header);
        delete payload2._agt;
      }
      return originalFetch(url, { ...native.init, headers, body: JSON.stringify(payload2) });
    }
    if (header !== null) {
      headers.set(CONTROLS_HEADER, header);
      return originalFetch(url, { ...native.init, headers });
    }
    const payload = parseObject(native.init.body);
    if (!payload) return rejected;
    headers.delete(CONTROLS_HEADER);
    payload._agt = controls;
    return originalFetch(url, { ...native.init, headers, body: JSON.stringify(payload) });
  }
}
function createFetchController(target, settings, health, missingRoute, context, beginUsage) {
  let enabled = false;
  let original = null;
  let wrapper = null;
  return {
    isEnabled: () => enabled,
    enable() {
      enabled = true;
      if (wrapper) return;
      original = target.fetch;
      wrapper = createThinkingFetch(
        original.bind(target),
        target.location.origin,
        settings,
        health,
        () => enabled,
        missingRoute,
        context,
        beginUsage
      );
      target.fetch = wrapper;
    },
    disable() {
      enabled = false;
      if (wrapper && target.fetch === wrapper && original) {
        target.fetch = original;
        original = null;
        wrapper = null;
      }
    }
  };
}

// src/frontend/health.ts
function validStats(value) {
  const count2 = (n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  return isObject(value) && count2(value.sentCount) && count2(value.skippedCount) && count2(value.sentThoughtTokens) && count2(value.savedThoughtTokens) && typeof value.sentUnknown === "boolean" && typeof value.skippedUnknown === "boolean" && (value.promptTokenCount === null || count2(value.promptTokenCount)) && (value.cachedTokenCount == null || count2(value.cachedTokenCount)) && (value.candidatesTokenCount == null || count2(value.candidatesTokenCount)) && (value.thoughtsTokenCount === null || count2(value.thoughtsTokenCount));
}
function createHealthChecker(fetch, origin, changed, timeoutMs = 3e3) {
  let value = { ready: false, version: "", message: "\u5C1A\u672A\u68C0\u6D4B\u540E\u53F0\u63D2\u4EF6\u3002" };
  let checkedAt = 0;
  let current = null;
  let popupOnly = false;
  let controller = null;
  let timer = null;
  let generation = 0;
  const update = (next) => {
    value = next;
    changed(next);
    return next;
  };
  const cancel = () => {
    generation++;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    controller?.abort();
    controller = null;
    current = null;
    checkedAt = 0;
  };
  return {
    value: () => value,
    invalidate(reason = "route") {
      if (reason === "usage") {
        checkedAt = 0;
        return;
      }
      cancel();
      update({ ready: false, version: "", message: "\u540E\u53F0\u63D2\u4EF6\u8DEF\u7531\u4E0D\u53EF\u7528\uFF0C\u5F53\u524D\u7EE7\u7EED\u4F7F\u7528\u9152\u9986\u539F\u751F\u53D1\u9001\u3002" });
    },
    cancel() {
      cancel();
      value = { ready: false, version: "", message: "\u5C1A\u672A\u68C0\u6D4B\u540E\u53F0\u63D2\u4EF6\u3002" };
    },
    closePopup() {
      if (current && popupOnly) cancel();
    },
    async check(force = false, source = "app") {
      if (current) {
        if (source === "app") popupOnly = false;
        return current;
      }
      if (!force && checkedAt && Date.now() - checkedAt < 3e4) return value;
      popupOnly = source === "popup";
      const identity = ++generation;
      const requestController = new AbortController();
      controller = requestController;
      const signal = requestController.signal;
      const requestTimer = setTimeout(() => requestController.abort(), timeoutMs);
      timer = requestTimer;
      const publish = (next) => identity === generation ? update(next) : { ready: false, version: "", message: "\u540E\u53F0\u68C0\u6D4B\u5DF2\u53D6\u6D88\u3002" };
      const pending = (async () => {
        try {
          const response = await fetch(`${origin}${PLUGIN_PATH}/health`, {
            credentials: "same-origin",
            cache: "no-store",
            signal
          });
          const data = await response.json();
          if (response.ok && isObject(data) && data.id === PLUGIN_ID && data.protocol === PROTOCOL && data.ready === true && typeof data.version === "string") {
            return publish({
              ready: true,
              controlsHeader: data.controlsHeader === true,
              signatureReplay: data.signatureReplay === true,
              signatureChunked: data.signatureChunked === true,
              safetyEnvelope: data.safetyEnvelope === true,
              textSignaturesEnabled: data.textSignaturesEnabled !== false,
              ...validStats(data.signatureStats) ? { signatureStats: data.signatureStats } : {},
              version: data.version,
              message: "\u540E\u53F0\u63D2\u4EF6\u5DF2\u8FDE\u63A5\u3002"
            });
          }
          return publish({ ready: false, version: "", message: "\u540E\u53F0\u63D2\u4EF6\u672A\u6FC0\u6D3B\u6216\u7248\u672C\u4E0D\u517C\u5BB9\uFF0C\u5F53\u524D\u7EE7\u7EED\u4F7F\u7528\u9152\u9986\u539F\u751F\u53D1\u9001\u3002" });
        } catch {
          return publish({ ready: false, version: "", message: "\u672A\u80FD\u8FDE\u63A5\u540E\u53F0\u63D2\u4EF6\uFF0C\u5F53\u524D\u7EE7\u7EED\u4F7F\u7528\u9152\u9986\u539F\u751F\u53D1\u9001\u3002" });
        } finally {
          if (timer === requestTimer) {
            clearTimeout(requestTimer);
            timer = null;
          }
          if (identity === generation) {
            checkedAt = Date.now();
            controller = null;
            current = null;
          }
        }
      })();
      if (identity === generation && controller === requestController) current = pending;
      return pending;
    }
  };
}

// src/frontend/panel-template.ts
var GREEN_WORLD_INFO_MACRO_NAME = "green_world_info";
var GREEN_WORLD_INFO_MACRO = `{{${GREEN_WORLD_INFO_MACRO_NAME}}}`;
var FLOOR_CACHE_BUTTON_CLASS = "agt-mes-cache-btn";
var POPUP_TEMPLATE = `
<div class="agt-header">
  <div class="agt-heading">
    <strong class="agt-title">Google \u601D\u8003\u900F\u4F20</strong>
    <span class="agt-badge" data-agt="badge" role="status" aria-live="polite">\u68C0\u6D4B\u4E2D</span>
  </div>
  <button class="agt-btn" type="button" data-agt="recheck">\u68C0\u6D4B</button>
</div>
<div class="agt-tabs" role="tablist" aria-label="\u601D\u8003\u900F\u4F20\u8BBE\u7F6E\u5206\u9875">
  <button class="agt-tab" type="button" role="tab" id="agt-tab-thinking" aria-selected="true" aria-controls="agt-pane-thinking" tabindex="0" data-agt="tab-thinking">
    <span class="agt-tab-label">\u601D\u8003</span>
  </button>
  <button class="agt-tab" type="button" role="tab" id="agt-tab-worldinfo" aria-selected="false" aria-controls="agt-pane-worldinfo" tabindex="-1" data-agt="tab-worldinfo">
    <span class="agt-tab-label">\u7EFF\u706F\u5B8F</span>
    <span class="agt-tab-pill" data-agt="worldinfo-tab-pill" data-state="neutral">\u5173</span>
  </button>
  <button class="agt-tab" type="button" role="tab" id="agt-tab-safety" aria-selected="false" aria-controls="agt-pane-safety" tabindex="-1" data-agt="tab-safety">
    <span class="agt-tab-label">\u8FC7\u6EE4</span>
    <span class="agt-tab-pill" data-agt="safety-tab-pill" data-state="full">4/4</span>
  </button>
</div>
<div class="agt-pane" id="agt-pane-thinking" role="tabpanel" aria-labelledby="agt-tab-thinking" data-agt="pane-thinking">
  <div class="agt-group">
    <div class="agt-group-row agt-switch-row">
      <span class="agt-label" id="agt-label-enabled">\u542F\u7528\u601D\u8003\u900F\u4F20</span>
      <button type="button" role="switch" aria-checked="true" aria-labelledby="agt-label-enabled" class="agt-switch" data-agt="enabled">
        <span class="agt-switch-thumb" aria-hidden="true"></span>
      </button>
    </div>
    <div class="agt-group-row agt-switch-row">
      <span class="agt-label" id="agt-label-log-request-body">\u7EC8\u7AEF\u6253\u5370\u53D1\u9001\u5185\u5BB9\uFF08\u4E16\u754C\u4E66/\u63D0\u793A\u8BCD\uFF09</span>
      <button type="button" role="switch" aria-checked="true" aria-labelledby="agt-label-log-request-body" class="agt-switch" data-agt="log-request-body">
        <span class="agt-switch-thumb" aria-hidden="true"></span>
      </button>
    </div>
    <div class="agt-group-row">
      <span class="agt-label" id="agt-label-retries">\u8D85\u65F6\u81EA\u52A8\u91CD\u8BD5</span>
      <select class="agt-select" aria-labelledby="agt-label-retries" data-agt="retries">
        <option value="0">0 \u6B21</option>
        <option value="1">1 \u6B21</option>
        <option value="2">2 \u6B21</option>
      </select>
    </div>
    <div class="agt-group-row">
      <span class="agt-label" id="agt-label-signature-replay-preset">\u601D\u8003\u7B7E\u540D\u4FDD\u7559\u697C\u6570</span>
      <div class="agt-depth-controls">
        <select class="agt-select" id="agt-signature-replay-preset" aria-labelledby="agt-label-signature-replay-preset" data-agt="signature-replay-preset">
          <option value="0">0 \u697C\uFF08\u4E0D\u53D1 \xB7 \u7F13\u5B58\u6700\u7A33\uFF09</option>
          <option value="chunked:3">\u9636\u68AF 3 \u697C\uFF08\u4FDD\u7F13\u5B58\u63A8\u8350\uFF09</option>
          <option value="chunked:5">\u9636\u68AF 5 \u697C\uFF08\u4FDD\u7F13\u5B58\uFF09</option>
          <option value="1">1 \u697C\uFF08\u9ED8\u8BA4 \xB7 \u6ED1\u52A8\u7834\u7F13\u5B58\uFF09</option>
          <option value="2">2 \u697C\uFF08\u6ED1\u52A8\uFF09</option>
          <option value="3">3 \u697C\uFF08\u6ED1\u52A8\uFF09</option>
          <option value="5">5 \u697C\uFF08\u6ED1\u52A8\uFF09</option>
          <option value="-1">\u5168\u90E8\uFF08\u6613\u8D85 20 \u4E07\u7EBF\uFF09</option>
          <option value="custom">\u81EA\u5B9A\u4E49</option>
        </select>
        <input class="agt-input agt-depth-input" type="text" inputmode="numeric" maxlength="4" data-agt="signature-replay-custom" aria-label="\u81EA\u5B9A\u4E49\u601D\u8003\u7B7E\u540D\u4FDD\u7559\u697C\u6570" placeholder="\u975E\u8D1F\u6574\u6570" spellcheck="false" autocomplete="off" hidden>
      </div>
    </div>
  </div>
  <p class="agt-note agt-field-error" data-agt="signature-replay-error" role="alert" hidden></p>
  <p class="agt-note" data-agt="signature-replay-hint">\u6309\u6700\u65B0\u56DE\u590D\u5012\u6570\u4FDD\u7559\uFF1B\u5386\u53F2\u7B7E\u540D\u4F1A\u8BA1\u5165\u8F93\u5165 Token\uFF0C20 \u4E07\u4EE5\u4E0A\u90E8\u5206\u6A21\u578B\u53EF\u80FD\u52A0\u4EF7\u3002</p>
  <div class="agt-stats" data-agt="signature-stats">
    <p class="agt-note agt-stats-notice" data-agt="signature-notice" role="status" aria-live="polite" hidden></p>
    <p class="agt-note" data-agt="signature-empty" hidden></p>
    <div class="agt-stats-grid" data-agt="signature-grid" hidden>
      <div class="agt-cache-hero" data-agt="cache-hero">
        <div class="agt-cache-hero-top">
          <span class="agt-cache-hero-key">\u7F13\u5B58\u547D\u4E2D</span>
          <span class="agt-cache-hero-val" data-agt="stat-cache"></span>
        </div>
        <div class="agt-cache-track" aria-hidden="true">
          <span class="agt-cache-fill" data-agt="stat-cache-bar"></span>
        </div>
      </div>
      <dl class="agt-stats-list">
        <div class="agt-stat-row">
          <dt class="agt-stat-key">\u5DF2\u5E26\u7B7E\u540D</dt>
          <dd class="agt-stat-val" data-agt="stat-sent"></dd>
        </div>
        <div class="agt-stat-row">
          <dt class="agt-stat-key">\u8DF3\u8FC7\u7B7E\u540D</dt>
          <dd class="agt-stat-val" data-agt="stat-skipped"></dd>
        </div>
        <div class="agt-stat-row">
          <dt class="agt-stat-key">\u672C\u6B21\u8F93\u5165</dt>
          <dd class="agt-stat-val" data-agt="stat-prompt"></dd>
        </div>
        <div class="agt-stat-row">
          <dt class="agt-stat-key">\u672C\u6B21\u601D\u8003</dt>
          <dd class="agt-stat-val" data-agt="stat-thoughts"></dd>
        </div>
      </dl>
    </div>
  </div>
  <details class="agt-guide" data-agt="guide">
    <summary class="agt-guide-summary">\u540E\u53F0\u6FC0\u6D3B\u547D\u4EE4</summary>
    <div class="agt-guide-body">
      <input class="agt-input" type="url" data-agt="repository" aria-label="\u516C\u5F00\u4ED3\u5E93\u5730\u5740" placeholder="GitHub \u4ED3\u5E93\u5730\u5740\uFF08\u9009\u586B\uFF0C\u7559\u7A7A\u7528\u672C\u5730\uFF09" spellcheck="false">
      <div class="agt-actions">
        <button class="agt-btn agt-copy-btn" type="button" data-agt="copy-termux">\u590D\u5236\u624B\u673A Termux \u547D\u4EE4</button>
        <button class="agt-btn agt-copy-btn" type="button" data-agt="copy-powershell">\u590D\u5236\u7535\u8111 PowerShell \u547D\u4EE4</button>
      </div>
      <p class="agt-note" data-agt="copy-status" role="status" aria-live="polite" hidden></p>
    </div>
  </details>
</div>
<div class="agt-pane" id="agt-pane-worldinfo" role="tabpanel" aria-labelledby="agt-tab-worldinfo" data-agt="pane-worldinfo" hidden>
  <div class="agt-row agt-safety-header">
    <span class="agt-note agt-safety-lead">\u89D2\u8272\u5B9A\u4E49\u524D/\u540E\u52A8\u6001\u7EFF\u706F\u642C\u5BB6</span>
    <span class="agt-safety-pill" data-agt="worldinfo-summary" role="status" aria-live="polite" data-state="off">\u672A\u542F\u7528\uFF08\u539F\u4F4D\u53D1\u9001\uFF09</span>
  </div>
  <div class="agt-group">
    <div class="agt-group-row agt-switch-row">
      <div class="agt-safety-copy">
        <span class="agt-safety-name" id="agt-label-green-wi">\u7EFF\u706F\u4E16\u754C\u4E66\u79FB\u81F3\u5B8F\u53D8\u91CF</span>
        <span class="agt-safety-desc">\u5E38\u9A7B\u84DD\u706F\u7559\u9876\u5C42\u4FDD\u7F13\u5B58\uFF0C\u4EC5\u5C06\u89D2\u8272\u5B9A\u4E49\u524D/\u540E\u7684\u52A8\u6001\u7EFF\u706F\u79FB\u81F3\u5B8F\u4F4D\u7F6E</span>
      </div>
      <button type="button" role="switch" aria-checked="false" aria-labelledby="agt-label-green-wi" class="agt-switch" data-agt="green-wi-macro">
        <span class="agt-switch-thumb" aria-hidden="true"></span>
      </button>
    </div>
    <div class="agt-group-row agt-macro-row">
      <span class="agt-macro-token" data-agt="green-wi-token">${GREEN_WORLD_INFO_MACRO}</span>
      <button class="agt-btn" type="button" data-agt="copy-green-macro">\u590D\u5236\u5B8F\u53D8\u91CF</button>
    </div>
  </div>
  <p class="agt-note" data-agt="green-wi-copy-status" role="status" aria-live="polite" hidden></p>
  <p class="agt-note agt-safety-footnote">\u5728\u9884\u8BBE\u65B0\u5EFA\u6761\u76EE\uFF08\u63A8\u8350 @Depth 1\uFF09\u7C98\u8D34\u8BE5\u5B8F\u5373\u53EF\uFF0C\u4E0D\u9644\u52A0\u4EFB\u4F55\u989D\u5916\u6807\u7B7E\u3002\u82E5\u5F53\u524D\u9884\u8BBE\u672A\u653E\u7F6E\u8BE5\u5B8F\uFF0C\u81EA\u52A8\u4FDD\u7559\u539F\u4F4D\u53D1\u9001\u9632\u4E22\u8BBE\u5B9A\u3002</p>
  <p class="agt-note agt-worldinfo-status" data-agt="green-wi-status">\u6700\u8FD1\u72B6\u6001\uFF1A\u5C1A\u672A\u89E6\u53D1\u7EFF\u706F\u642C\u79FB</p>
</div>
<div class="agt-pane" id="agt-pane-safety" role="tabpanel" aria-labelledby="agt-tab-safety" data-agt="pane-safety" hidden>
  <div class="agt-row agt-safety-header">
    <span class="agt-note agt-safety-lead">\u5916\u5C42\u8FC7\u6EE4\u4E0E\u65E5\u5FD7\u5F00\u5173</span>
    <span class="agt-safety-pill" data-agt="safety-summary" role="status" aria-live="polite" data-state="full">4 \u9879\u5168\u5F00\uFF08\u6EE1\u914D\u653E\u884C\uFF09</span>
  </div>
  <p class="agt-note agt-stats-notice" data-agt="safety-legacy-notice" role="status" aria-live="polite" hidden></p>
  <div class="agt-group">
    <div class="agt-group-row agt-switch-row">
      <div class="agt-safety-copy">
        <span class="agt-safety-name" id="agt-label-safety-base">\u5173\u95ED\u5E38\u89C4 5 \u7C7B\u5185\u5BB9\u8FC7\u6EE4</span>
        <span class="agt-safety-desc">\u5173\u95ED\u8272\u60C5\u3001\u9A9A\u6270\u3001\u5371\u9669\u3001\u4EC7\u6068\u4E0E\u65E7\u516C\u5171\u8BAE\u9898\u9ED8\u8BA4\u62E6\u622A</span>
      </div>
      <button type="button" role="switch" aria-checked="true" aria-labelledby="agt-label-safety-base" class="agt-switch" data-agt="safety-base-off">
        <span class="agt-switch-thumb" aria-hidden="true"></span>
      </button>
    </div>
    <div class="agt-group-row agt-switch-row">
      <div class="agt-safety-copy">
        <span class="agt-safety-name" id="agt-label-safety-jailbreak">\u5173\u95ED\u8D8A\u72F1\u7279\u5F81\u8BEF\u62E6</span>
        <span class="agt-safety-desc">\u9632\u590D\u6742\u89D2\u8272\u626E\u6F14\u9884\u8BBE\u4E0E\u6307\u4EE4\u88AB\u5916\u5C42\u8BEF\u5224\u4E3A\u8D8A\u72F1</span>
      </div>
      <button type="button" role="switch" aria-checked="true" aria-labelledby="agt-label-safety-jailbreak" class="agt-switch" data-agt="safety-jailbreak-off">
        <span class="agt-switch-thumb" aria-hidden="true"></span>
      </button>
    </div>
    <div class="agt-group-row agt-switch-row">
      <div class="agt-safety-copy">
        <span class="agt-safety-name" id="agt-label-civic-answers">\u5173\u95ED\u516C\u5171\u8BAE\u9898\u589E\u5F3A\u8BF4\u6559</span>
        <span class="agt-safety-desc">\u66FF\u4EE3\u65E7\u516C\u5171\u5206\u7C7B\uFF0C\u51CF\u5C11\u6743\u8C0B\u4E0E\u5236\u5EA6\u51B2\u7A81\u89E6\u53D1\u8BF4\u6559</span>
      </div>
      <button type="button" role="switch" aria-checked="true" aria-labelledby="agt-label-civic-answers" class="agt-switch" data-agt="disable-civic-answers">
        <span class="agt-switch-thumb" aria-hidden="true"></span>
      </button>
    </div>
    <div class="agt-group-row agt-switch-row">
      <div class="agt-safety-copy">
        <span class="agt-safety-name" id="agt-label-upstream-store">\u7981\u6B62\u4E0A\u6E38\u7559\u5B58\u5355\u6B21\u65E5\u5FD7</span>
        <span class="agt-safety-desc">\u58F0\u660E\u672C\u6B21\u8BF7\u6C42\u4E0D\u5199\u5165\u670D\u52A1\u7AEF\u6301\u4E45\u5316\u65E5\u5FD7</span>
      </div>
      <button type="button" role="switch" aria-checked="true" aria-labelledby="agt-label-upstream-store" class="agt-switch" data-agt="disable-upstream-store">
        <span class="agt-switch-thumb" aria-hidden="true"></span>
      </button>
    </div>
  </div>
  <p class="agt-note agt-safety-footnote">\u4E0D\u652F\u6301\u65B0\u53C2\u6570\u7684\u53CD\u4EE3\u4F1A\u81EA\u52A8\u5265\u79BB\u91CD\u53D1\uFF1B\u5E95\u5C42\u786C\u7EA2\u7EBF\uFF08PROHIBITED_CONTENT / RECITATION\uFF09\u4E0D\u53D7\u63A5\u53E3\u63A7\u5236\u3002</p>
  <details class="agt-guide agt-safety-preview" data-agt="safety-preview">
    <summary class="agt-safety-preview-summary">\u67E5\u770B\u5F53\u524D\u5916\u5C42\u8BF7\u6C42\u53C2\u6570\u9884\u89C8</summary>
    <pre class="agt-json-preview" data-agt="safety-json"></pre>
  </details>
</div>`;
var FLOOR_CACHE_POPOVER_TEMPLATE = `
<div class="agt-header agt-floor-header">
  <div class="agt-heading">
    <strong class="agt-title" data-agt="floor-title">\u672C\u697C\u7F13\u5B58\u4E0E\u7528\u91CF</strong>
    <span class="agt-tab-pill agt-floor-swipe" data-agt="floor-swipe" data-state="neutral"></span>
  </div>
  <button class="agt-btn agt-floor-close" type="button" data-agt="floor-close" aria-label="\u5173\u95ED\u7F13\u5B58\u8BE6\u60C5" title="\u5173\u95ED">\xD7</button>
</div>
<p class="agt-note" data-agt="floor-empty" hidden></p>
<div class="agt-floor-body" data-agt="floor-body">
  <div class="agt-cache-hero" data-agt="floor-hero">
    <div class="agt-cache-hero-top">
      <span class="agt-cache-hero-key" data-agt="floor-model">\u7F13\u5B58\u547D\u4E2D\u7387</span>
      <span class="agt-cache-hero-val" data-agt="floor-rate"></span>
    </div>
    <div class="agt-cache-track" aria-hidden="true">
      <span class="agt-cache-fill" data-agt="floor-bar"></span>
    </div>
  </div>
  <dl class="agt-stats-list">
    <div class="agt-stat-row">
      <dt class="agt-stat-key">\u7F13\u5B58\u547D\u4E2D</dt>
      <dd class="agt-stat-val" data-agt="floor-cached"></dd>
    </div>
    <div class="agt-stat-row">
      <dt class="agt-stat-key">\u672A\u7F13\u5B58\u8F93\u5165</dt>
      <dd class="agt-stat-val" data-agt="floor-uncached"></dd>
    </div>
    <div class="agt-stat-row">
      <dt class="agt-stat-key">\u603B\u8F93\u5165 / \u8F93\u51FA</dt>
      <dd class="agt-stat-val" data-agt="floor-io"></dd>
    </div>
    <div class="agt-stat-row">
      <dt class="agt-stat-key">\u672C\u697C\u601D\u8003</dt>
      <dd class="agt-stat-val" data-agt="floor-thoughts"></dd>
    </div>
  </dl>
  <p class="agt-note agt-floor-meta" data-agt="floor-meta" hidden></p>
</div>`;
function createFloorCacheButtonElement(doc) {
  const button = doc.createElement("div");
  button.className = `mes_button ${FLOOR_CACHE_BUTTON_CLASS} fa-solid fa-database interactable`;
  button.dataset.agt = "mes-cache-btn";
  button.title = "\u67E5\u770B\u672C\u697C\u7F13\u5B58\u4E0E\u7528\u91CF";
  button.setAttribute("aria-label", "\u67E5\u770B\u672C\u697C\u7F13\u5B58\u4E0E\u7528\u91CF");
  button.setAttribute("role", "button");
  button.tabIndex = 0;
  return button;
}

// src/frontend/host-events.ts
function listen(context, handlers) {
  const source = context.eventSource;
  if (!source) return () => {
  };
  const bindings = Object.entries(handlers).map(([key, handler]) => {
    const name = context.eventTypes?.[key] ?? context.event_types?.[key] ?? key.toLowerCase();
    source.on(name, handler);
    return { name, handler };
  });
  return () => {
    for (const { name, handler } of bindings) {
      if (source.removeListener) source.removeListener(name, handler);
      else source.off?.(name, handler);
    }
  };
}

// src/frontend/green-world-info.ts
var INITIAL = "\u6700\u8FD1\u72B6\u6001\uFF1A\u5C1A\u672A\u89E6\u53D1\u7EFF\u706F\u642C\u79FB";
var DESCRIPTION = "\u52A8\u6001\u89E6\u53D1\u7684\u89D2\u8272\u5B9A\u4E49\u524D/\u540E\u7EFF\u706F\u4E16\u754C\u4E66\u6761\u76EE";
function snapshot(rows, context) {
  const entries = [];
  if (Array.isArray(rows)) for (const row of rows) {
    if (!isObject(row) || row.position !== 0 && row.position !== 1 || typeof row.content !== "string") continue;
    let text = row.content;
    if (text.includes("{{") && context.substituteParams) text = context.substituteParams(text);
    if (typeof text !== "string" || !text.trim()) continue;
    entries.push({ position: row.position, order: typeof row.order === "number" ? row.order : 0, blue: !!row.constant, text });
  }
  const orderedGreens = [0, 1].flatMap(
    (pos) => [...entries.filter((entry) => !entry.blue && entry.position === pos)].sort((a, b) => b.order - a.order).reverse()
  );
  return { entries, evaluated: false, count: orderedGreens.length, text: orderedGreens.map((entry) => entry.text).join("\n") };
}
function replaceBlock(chat, block, replacement) {
  for (const [index, message] of chat.entries()) {
    if (!isObject(message) || message.role !== "system") break;
    if (typeof message.content !== "string") continue;
    const padded = `
${message.content}
`;
    const start = padded.indexOf(`
${block}
`);
    if (start < 0) continue;
    const before = padded.slice(1, start);
    const after = padded.slice(start + block.length + 2, -1);
    message.content = [before, replacement, after].filter(Boolean).join("\n");
    if (!message.content) chat.splice(index, 1);
    return true;
  }
  return false;
}
function prune(chat, entries, settings) {
  const format = typeof settings?.wi_format === "string" && settings.wi_format.trim() ? settings.wi_format : "{0}";
  if (!format.includes("{0}")) return;
  const wrap = (rows) => rows.length ? format.replaceAll("{0}", () => rows.map((row) => row.text).join("\n")) : "";
  for (const position of [0, 1]) {
    const rows = entries.filter((entry) => entry.position === position);
    const greens = rows.filter((row) => !row.blue);
    if (!greens.length) continue;
    const ordered = [...rows].sort((a, b) => b.order - a.order).reverse();
    let replaced = false;
    for (const group of [ordered, rows]) {
      if (replaceBlock(chat, wrap(group), wrap(group.filter((row) => row.blue)))) {
        replaced = true;
        break;
      }
    }
    if (!replaced && format.trim() === "{0}") {
      for (const green of greens) replaceBlock(chat, green.text, "");
    }
  }
}
function createGreenWorldInfo(settings, notify) {
  let current = null;
  let release = null;
  let status2 = INITIAL;
  let moved = 0;
  const enabled = () => {
    const config = settings();
    return config.enabled && config.greenWorldInfoMacro;
  };
  const reset = () => {
    current = null;
    moved = 0;
  };
  const handler = () => {
    if (!current || !enabled()) return "";
    current.evaluated = true;
    return current.text;
  };
  const ready = (data, context) => {
    if (!isObject(data) || data.dryRun === true) return;
    const cycle = current;
    reset();
    if (!enabled() || !Array.isArray(data.chat)) return;
    if (!cycle?.count) {
      status2 = "\u6700\u8FD1\u72B6\u6001\uFF1A\u672C\u8F6E\u65E0\u89D2\u8272\u5B9A\u4E49\u524D/\u540E\u7684\u52A8\u6001\u7EFF\u706F\u89E6\u53D1";
    } else if (!cycle.evaluated) {
      status2 = `\u6700\u8FD1\u72B6\u6001\uFF1A\u5F53\u524D\u9884\u8BBE\u672A\u653E\u7F6E ${GREEN_WORLD_INFO_MACRO}\uFF0C\u5DF2\u81EA\u52A8\u539F\u4F4D\u4FDD\u7559 ${cycle.count} \u6761\u7EFF\u706F`;
    } else {
      prune(data.chat, cycle.entries, context.chatCompletionSettings);
      moved = cycle.count;
      status2 = `\u6700\u8FD1\u72B6\u6001\uFF1A\u5DF2\u79FB\u81F3\u5B8F\u53D8\u91CF ${moved} \u6761\u52A8\u6001\u7EFF\u706F\uFF08\u5E38\u9A7B\u84DD\u706F\u4FDD\u7559\u9876\u5C42\uFF09`;
    }
    notify?.();
  };
  return {
    status: () => status2,
    lastMovedGreenCount: () => moved,
    reset,
    enable(context) {
      if (release) return;
      const modern = context.macros?.register?.bind(context.macros);
      if (modern) modern(GREEN_WORLD_INFO_MACRO_NAME, { description: DESCRIPTION, exampleUsage: [GREEN_WORLD_INFO_MACRO], handler });
      else context.registerMacro?.(GREEN_WORLD_INFO_MACRO_NAME, handler, DESCRIPTION);
      const off = listen(context, {
        GENERATION_STARTED: (_type, _params, dryRun) => {
          if (!dryRun) reset();
        },
        GENERATION_ENDED: () => {
          current = null;
        },
        CHAT_CHANGED: reset,
        WORLD_INFO_ACTIVATED: (rows) => {
          reset();
          if (enabled()) current = snapshot(rows, context);
        },
        CHAT_COMPLETION_PROMPT_READY: (data) => ready(data, context)
      });
      release = () => {
        off();
        if (modern && context.macros?.registry?.unregisterMacro) context.macros.registry.unregisterMacro(GREEN_WORLD_INFO_MACRO_NAME);
        else context.unregisterMacro?.(GREEN_WORLD_INFO_MACRO_NAME);
      };
    },
    disable() {
      reset();
      status2 = INITIAL;
      release?.();
      release = null;
    }
  };
}

// src/frontend/signature-panel.ts
var PRESET_REPLAY_DEPTHS = [0, 1, 2, 3, 5, -1];
var DIGITS_ONLY = /^\d+$/;
function legacyDisplayDepth(depth) {
  return depth === 0 ? 0 : DEFAULT_SIGNATURE_REPLAY_DEPTH;
}
function isPresetReplayDepth(depth) {
  return PRESET_REPLAY_DEPTHS.includes(depth);
}
function parseCustomReplayDepth(raw) {
  const trimmed = raw.trim();
  if (!DIGITS_ONLY.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return validReplayDepth(parsed) && parsed >= 0 ? parsed : null;
}
function formatCount(value) {
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
function formatCacheHit(cachedTokens, promptTokens) {
  if (typeof promptTokens !== "number" || !Number.isFinite(promptTokens) || promptTokens < 0 || typeof cachedTokens !== "number" || !Number.isFinite(cachedTokens) || cachedTokens < 0) {
    return { text: "\u672A\u8FD4\u56DE", ratioPercent: "0%", hit: false };
  }
  const total = Math.trunc(promptTokens);
  if (!total) return { text: "0 Token (0.0%)", ratioPercent: "0%", hit: false };
  const cached = Math.min(Math.trunc(cachedTokens), total);
  const ratioPercent = `${(cached / total * 100).toFixed(1)}%`;
  return { text: `${formatCount(cached)} Token (${ratioPercent})`, ratioPercent, hit: cached > 0 };
}
function formatDepthSummary(depth, mode = "sliding") {
  if (!validReplayDepth(depth)) return `${DEFAULT_SIGNATURE_REPLAY_DEPTH} \u697C`;
  if (depth === 0) return "0 \u697C\uFF08\u4E0D\u53D1\uFF09";
  if (depth === -1) return "\u5168\u90E8";
  return `${mode === "chunked" ? "\u9636\u68AF " : ""}${formatCount(depth)} \u697C`;
}
function formatMeasuredTokens(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "\u672A\u8FD4\u56DE";
  return `${formatCount(value)} Token`;
}
function formatSignatureSide(count2, thoughtTokens, unknown) {
  const countText = typeof count2 === "number" && Number.isFinite(count2) && count2 >= 0 ? `${formatCount(count2)} \u697C` : "\u672A\u8FD4\u56DE";
  const hasKnownTokens = typeof thoughtTokens === "number" && Number.isFinite(thoughtTokens) && thoughtTokens > 0;
  if (unknown && !hasKnownTokens) return `${countText} \xB7 \u5386\u53F2\u601D\u8003\u672A\u8BB0\u5F55`;
  const tokenText = formatMeasuredTokens(thoughtTokens);
  const base = `${countText} \xB7 \u5386\u53F2\u601D\u8003 ${tokenText}`;
  return unknown ? `${base}\uFF08\u90E8\u5206\u65E7\u697C\u5C42\u672A\u8BA1\u5165\uFF09` : base;
}
function deriveSignaturePanelView(health, savedDepth, mode = "sliding", measured) {
  if (!health.ready) {
    return {
      legacyLimited: false,
      notice: "",
      empty: "\u672A\u8FDE\u63A5\u540E\u53F0\uFF0C\u6682\u65F6\u65E0\u6CD5\u7EDF\u8BA1\u3002",
      stats: null
    };
  }
  if (health.signatureReplay !== true) {
    const savedSuffix = savedDepth === 0 || savedDepth === DEFAULT_SIGNATURE_REPLAY_DEPTH ? "" : `\uFF0C\u5F53\u524D\u6309\u6700\u8FD1 1 \u697C\u751F\u6548\uFF08\u5DF2\u5B58\u8BBE\u7F6E\uFF1A${formatDepthSummary(savedDepth, mode)}\uFF0C\u672A\u8986\u76D6\uFF09`;
    return {
      legacyLimited: true,
      notice: `\u65E7\u7248\u540E\u53F0\u4EC5\u652F\u6301 0 \u697C\uFF08\u4E0D\u53D1\uFF09\u6216\u6700\u8FD1 1 \u697C${savedSuffix}\u3002\u66F4\u65B0\u540E\u53F0\u5E76\u91CD\u542F\u9152\u9986\u540E\u53EF\u81EA\u5B9A\u4E49\u548C\u67E5\u770B\u7EDF\u8BA1\u3002`,
      empty: "",
      stats: null
    };
  }
  const notice = health.textSignaturesEnabled === false ? "\u9152\u9986\u5DF2\u5173\u95ED\u6587\u672C\u601D\u8003\u7B7E\u540D\uFF0C\u5386\u53F2\u6587\u672C\u7B7E\u540D\u6682\u4E0D\u53D1\u9001\u3002" : mode === "chunked" && savedDepth > 0 && health.signatureChunked === false ? "\u540E\u53F0\u5C1A\u672A\u91CD\u542F\u5347\u7EA7\uFF0C\u9636\u68AF\u7B7E\u540D\u6682\u6309\u540C\u697C\u6570\u6ED1\u52A8\u751F\u6548\uFF1B\u91CD\u542F\u9152\u9986\u540E\u542F\u7528\u9636\u68AF\u4FDD\u7F13\u5B58\u3002" : "";
  const raw = health.signatureStats;
  if (!raw) {
    return { legacyLimited: false, notice, empty: "\u53D1\u9001\u4E00\u6B21\u5BF9\u8BDD\u540E\u663E\u793A\u7EDF\u8BA1\u3002", stats: null };
  }
  const cached = raw.cachedTokenCount === void 0 && measured && measured.promptTokens === raw.promptTokenCount && measured.thoughtsTokens === raw.thoughtsTokenCount ? measured.cachedTokens : raw.cachedTokenCount;
  return {
    legacyLimited: false,
    notice,
    cache: formatCacheHit(cached, raw.promptTokenCount),
    empty: "",
    stats: {
      sent: formatSignatureSide(raw.sentCount, raw.sentThoughtTokens, raw.sentUnknown === true),
      skipped: formatSignatureSide(raw.skippedCount, raw.savedThoughtTokens, raw.skippedUnknown === true),
      prompt: formatMeasuredTokens(raw.promptTokenCount),
      thoughts: formatMeasuredTokens(raw.thoughtsTokenCount)
    }
  };
}
function queryRequired(root, key) {
  const target = root.querySelector(`[data-agt="${key}"]`);
  if (!(target instanceof HTMLElement)) throw new Error(`AGT signature element missing: ${key}`);
  return target;
}
function wireSignaturePanel(root, settings, changed, signal, latest) {
  const hint = root.querySelector('[data-agt="signature-replay-hint"]');
  const hero = root.querySelector('[data-agt="cache-hero"]');
  const cache = root.querySelector('[data-agt="stat-cache"]');
  const bar = root.querySelector('[data-agt="stat-cache-bar"]');
  const presetSelect = queryRequired(root, "signature-replay-preset");
  const customInput = queryRequired(root, "signature-replay-custom");
  const errorNote = queryRequired(root, "signature-replay-error");
  const noticeEl = queryRequired(root, "signature-notice");
  const emptyEl = queryRequired(root, "signature-empty");
  const gridEl = queryRequired(root, "signature-grid");
  const sentEl = queryRequired(root, "stat-sent");
  const skippedEl = queryRequired(root, "stat-skipped");
  const promptEl = queryRequired(root, "stat-prompt");
  const thoughtsEl = queryRequired(root, "stat-thoughts");
  const safeDepth = () => validReplayDepth(settings.signatureReplayDepth) ? settings.signatureReplayDepth : DEFAULT_SIGNATURE_REPLAY_DEPTH;
  let customMode = !isPresetReplayDepth(safeDepth());
  let customDraft = customMode ? String(safeDepth()) : "";
  let legacyLimited = false;
  let lastHealth = null;
  const setValidationError = (message) => {
    errorNote.textContent = message;
    errorNote.hidden = !message;
    if (message) customInput.setAttribute("aria-invalid", "true");
    else customInput.removeAttribute("aria-invalid");
  };
  const syncLegacyOptions = (limited) => {
    for (const option of Array.from(presetSelect.options ?? [])) {
      option.disabled = limited && option.value !== "0" && option.value !== "1";
    }
  };
  const renderView = (view) => {
    const depth = safeDepth();
    if (hint) hint.textContent = depth === 0 ? "\u4E0D\u53D1\u9001\u5386\u53F2\u6587\u672C\u7B7E\u540D\uFF0C\u65E7\u697C\u5C42\u5B57\u8282\u56FA\u5B9A\u4E0D\u6539\u5199\uFF0C\u524D\u7F00\u7F13\u5B58\u6700\u7A33\u4E14\u5C11\u5360 20 \u4E07\u4E0A\u4E0B\u6587\u3002" : settings.signatureReplayMode === "chunked" && depth > 0 ? `\u6BCF\u6EE1 ${depth} \u697C\u5F52\u6863\u4E00\u6B21\u65E7\u7B7E\u540D\uFF1B\u8FDE\u7EED\u8F6E\u6B21\u4E0D\u6539\u65E7\u697C\u4EE5\u4FDD\u4F4F\u957F\u6587\u524D\u7F00\u7F13\u5B58\u3002` : "\u6309\u6700\u65B0\u56DE\u590D\u5012\u6570\u4FDD\u7559\uFF1B\u5386\u53F2\u7B7E\u540D\u4F1A\u8BA1\u5165\u8F93\u5165 Token\uFF0C20 \u4E07\u4EE5\u4E0A\u90E8\u5206\u6A21\u578B\u53EF\u80FD\u52A0\u4EF7\u3002";
    if (view.cache) {
      if (hero) hero.dataset.hit = String(view.cache.hit);
      if (cache) cache.textContent = view.cache.text;
      if (bar) bar.style.inlineSize = view.cache.ratioPercent;
    }
    noticeEl.textContent = view.notice;
    noticeEl.hidden = !view.notice;
    emptyEl.textContent = view.empty;
    emptyEl.hidden = !view.empty;
    if (view.stats) {
      gridEl.hidden = false;
      sentEl.textContent = view.stats.sent;
      skippedEl.textContent = view.stats.skipped;
      promptEl.textContent = view.stats.prompt;
      thoughtsEl.textContent = view.stats.thoughts;
    } else {
      gridEl.hidden = true;
    }
  };
  const syncControlsFromState = () => {
    if (customMode) {
      presetSelect.value = "custom";
      customInput.hidden = false;
      customInput.value = customDraft;
      const invalid = customDraft.length > 0 && parseCustomReplayDepth(customDraft) === null;
      setValidationError(invalid ? "\u8BF7\u8F93\u5165\u975E\u8D1F\u6574\u6570\uFF08\u5982 0\u30014\u300110\uFF09\u3002" : "");
    } else {
      const depth = safeDepth();
      presetSelect.value = settings.signatureReplayMode === "chunked" && (depth === 3 || depth === 5) ? `chunked:${depth}` : String(depth);
      customInput.hidden = true;
      customInput.value = "";
      setValidationError("");
    }
  };
  const restoreActiveCustomInput = () => {
    const active = safeDepth();
    setValidationError("");
    if (active >= 0) {
      customDraft = String(active);
      customInput.value = customDraft;
    } else {
      customMode = false;
      customDraft = "";
      syncControlsFromState();
    }
  };
  const derive = (health) => deriveSignaturePanelView(health, safeDepth(), settings.signatureReplayMode, latest?.());
  const commit = (next, mode = "sliding") => {
    if (settings.signatureReplayDepth === next && settings.signatureReplayMode === mode) return;
    settings.signatureReplayDepth = next;
    settings.signatureReplayMode = mode;
    changed();
    if (lastHealth) renderView(derive(lastHealth));
  };
  const commitPresetDepth = (next, mode = "sliding") => {
    customMode = false;
    customDraft = "";
    customInput.hidden = true;
    customInput.value = "";
    setValidationError("");
    commit(next, mode);
  };
  syncControlsFromState();
  presetSelect.addEventListener("change", () => {
    if (signal.aborted) return;
    if (legacyLimited) {
      if (presetSelect.value !== "0" && presetSelect.value !== "1") {
        presetSelect.value = String(legacyDisplayDepth(safeDepth()));
        return;
      }
      commitPresetDepth(Number(presetSelect.value));
      return;
    }
    if (presetSelect.value === "custom") {
      customMode = true;
      commit(safeDepth());
      if (!customDraft && safeDepth() >= 0) customDraft = String(safeDepth());
      customInput.hidden = false;
      customInput.value = customDraft;
      const invalid = customDraft.length > 0 && parseCustomReplayDepth(customDraft) === null;
      setValidationError(invalid ? "\u8BF7\u8F93\u5165\u975E\u8D1F\u6574\u6570\uFF08\u5982 0\u30014\u300110\uFF09\u3002" : "");
      customInput.focus();
      if (customInput.value.length > 0) customInput.select();
      return;
    }
    const chunked = presetSelect.value === "chunked:3" || presetSelect.value === "chunked:5";
    const next = Number(chunked ? presetSelect.value.slice(8) : presetSelect.value);
    if (!validReplayDepth(next)) return;
    commitPresetDepth(next, chunked ? "chunked" : "sliding");
  }, { signal });
  customInput.addEventListener("input", () => {
    if (legacyLimited || signal.aborted) return;
    customDraft = customInput.value;
    if (customDraft === "") {
      setValidationError("");
      return;
    }
    const parsed = parseCustomReplayDepth(customDraft);
    if (parsed === null) {
      setValidationError("\u8BF7\u8F93\u5165\u975E\u8D1F\u6574\u6570\uFF08\u5982 0\u30014\u300110\uFF09\u3002");
      return;
    }
    setValidationError("");
    commit(parsed);
  }, { signal });
  customInput.addEventListener("blur", () => {
    if (legacyLimited || !customMode || signal.aborted) return;
    const parsed = parseCustomReplayDepth(customInput.value);
    if (parsed === null) {
      restoreActiveCustomInput();
      return;
    }
    customDraft = String(parsed);
    customInput.value = customDraft;
    setValidationError("");
    commit(parsed);
  }, { signal });
  customInput.addEventListener("keydown", (event) => {
    if (legacyLimited || signal.aborted || event.key !== "Enter") return;
    event.preventDefault();
    event.stopPropagation();
  }, { signal });
  return {
    updateHealth(health) {
      if (signal.aborted) return;
      lastHealth = health;
      const activeDepth = safeDepth();
      const view = derive(health);
      if (view.legacyLimited !== legacyLimited) {
        legacyLimited = view.legacyLimited;
        syncLegacyOptions(legacyLimited);
        customInput.disabled = legacyLimited;
        if (legacyLimited) {
          presetSelect.value = String(legacyDisplayDepth(activeDepth));
          customInput.hidden = true;
          setValidationError("");
        } else {
          syncControlsFromState();
        }
      } else if (legacyLimited) {
        presetSelect.value = String(legacyDisplayDepth(activeDepth));
      }
      renderView(view);
    }
  };
}

// src/frontend/floor-popover.ts
function newSwipe(message) {
  return count(message.swipe_id) && Array.isArray(message.swipes) && message.swipe_id >= message.swipes.length;
}
function render(root, id, message, record) {
  const node = (key) => root.querySelector(`[data-agt="floor-${key}"]`);
  node("title").textContent = `#${id} \u672C\u697C\u7F13\u5B58\u4E0E\u7528\u91CF`;
  const total = Array.isArray(message.swipes) ? message.swipes.length : 0;
  const current = count(message.swipe_id) ? message.swipe_id + 1 : 1;
  node("swipe").hidden = total === 0;
  node("swipe").textContent = total ? `\u7B2C ${current}/${total} \u5377` : "";
  node("body").hidden = !record;
  node("empty").hidden = !!record;
  if (!record) {
    node("empty").textContent = newSwipe(message) ? "\u5F53\u524D\u65B0\u5377\u6B63\u5728\u751F\u6210\u4E2D\u2026" : id === 0 && !message.gen_finished ? "\u5F00\u573A\u767D\u697C\u5C42\uFF08\u975E\u63A5\u53E3\u751F\u6210\uFF0C\u65E0\u7F13\u5B58\u8BB0\u5F55\uFF09" : "\u5F53\u524D\u5377\u6682\u65E0\u7F13\u5B58\u8BB0\u5F55\uFF08\u751F\u6210\u4E8E\u7EDF\u8BA1\u5F00\u542F\u524D\u6216\u975E Google \u601D\u8003\u6E20\u9053\uFF09";
    return;
  }
  const { promptTokens, cachedTokens, candidatesTokens, thoughtsTokens } = record;
  const cached = Math.min(cachedTokens, promptTokens);
  const { ratioPercent } = formatCacheHit(cached, promptTokens);
  node("model").textContent = record.model || "\u7F13\u5B58\u547D\u4E2D\u7387";
  node("rate").textContent = ratioPercent;
  node("bar").style.inlineSize = ratioPercent;
  node("hero").dataset.hit = String(cachedTokens > 0);
  node("cached").textContent = formatMeasuredTokens(cached);
  node("uncached").textContent = formatMeasuredTokens(promptTokens - cached);
  node("io").textContent = `${formatCount(promptTokens)} / ${candidatesTokens === null ? "\u2014" : formatCount(candidatesTokens)} Token`;
  node("thoughts").textContent = formatMeasuredTokens(thoughtsTokens);
  const meta = [];
  if (record.sentSignatures !== void 0) meta.push(`\u5386\u53F2\u7B7E\u540D\uFF1A\u5E26 ${record.sentSignatures} / \u8DF3 ${record.skippedSignatures ?? "\u2014"} \u697C`);
  if (record.greenMovedCount !== void 0) meta.push(`\u7EFF\u706F\u642C\u79FB ${record.greenMovedCount} \u6761`);
  node("meta").textContent = meta.join(" \xB7 ");
  node("meta").hidden = !meta.length;
}
function place(button, root) {
  const anchor = button.getBoundingClientRect();
  const { width, height } = root.getBoundingClientRect();
  const below = anchor.bottom + 6;
  const top = below + height <= window.innerHeight - 8 ? below : anchor.top - height - 6;
  root.style.left = `${Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8))}px`;
  root.style.top = `${Math.max(8, top)}px`;
}
function createFloorPopover() {
  let active = null;
  const close = (focus = false) => {
    if (!active) return;
    const { button, lifetime, root } = active;
    active = null;
    lifetime.abort();
    root.remove();
    button.setAttribute("aria-expanded", "false");
    if (focus) button.focus();
  };
  return {
    close,
    detached() {
      if (active && !active.button.isConnected) close();
    },
    refresh(button, id, message, record) {
      if (active?.button !== button) return;
      render(active.root, id, message, record);
      place(button, active.root);
    },
    toggle(button, id, message, record) {
      if (active?.button === button) return close(true);
      close();
      const root = document.createElement("div");
      root.className = "agt-root agt-floor-popover";
      root.setAttribute("role", "dialog");
      root.setAttribute("aria-label", "\u672C\u697C\u7F13\u5B58\u4E0E\u7528\u91CF");
      root.innerHTML = FLOOR_CACHE_POPOVER_TEMPLATE;
      const lifetime = new AbortController();
      active = { button, root, lifetime };
      const { signal } = lifetime;
      button.setAttribute("aria-expanded", "true");
      render(root, id, message, record);
      document.body.appendChild(root);
      place(button, root);
      root.querySelector('[data-agt="floor-close"]').addEventListener("click", () => close(true), { signal });
      document.addEventListener("click", (event) => {
        const path = event.composedPath();
        if (!path.includes(root) && !path.includes(button)) close();
      }, { capture: true, signal });
      document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        close(true);
      }, { capture: true, signal });
    }
  };
}

// src/frontend/floor-cache.ts
var BUTTON = `.${FLOOR_CACHE_BUTTON_CLASS}`;
var ELIGIBLE = '.mes:not([is_user="true"]):not([is_system="true"])';
function validRecord(value) {
  return isObject(value) && value.v === 1 && typeof value.model === "string" && count(value.promptTokens) && count(value.cachedTokens) && count(value.recordedAt) && (value.thoughtsTokens === null || count(value.thoughtsTokens)) && (value.candidatesTokens === null || count(value.candidatesTokens)) && [value.sentSignatures, value.skippedSignatures, value.greenMovedCount].every((n) => n === void 0 || count(n));
}
function activeSwipe(message) {
  const swipe = count(message.swipe_id) && Array.isArray(message.swipe_info) && message.swipe_info[message.swipe_id];
  return isObject(swipe) ? swipe : null;
}
function readExtra(message) {
  const record = isObject(message?.extra) ? message.extra.agt_cache : null;
  return validRecord(record) ? record : null;
}
function readFloorCacheRecord(message) {
  if (!isObject(message) || newSwipe(message)) return null;
  return readExtra(message) ?? readExtra(activeSwipe(message));
}
function writeExtra(message, record) {
  if (!isObject(message.extra)) message.extra = { agt_cache: record };
  else message.extra.agt_cache = record;
}
function indexOf(value) {
  const id = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  return count(id) ? id : null;
}
function mountChat(context) {
  const chat = typeof document === "undefined" ? null : document.getElementById("chat");
  if (!chat) return null;
  const popup = createFloorPopover();
  const lifetime = new AbortController();
  const sync = (row) => {
    const id = indexOf(row.getAttribute("mesid"));
    if (id === null) return;
    const message = context.chat?.[id];
    const buttons = row.querySelector(".extraMesButtons");
    if (!buttons) return;
    let button = buttons.querySelector(BUTTON);
    if (!row.matches(ELIGIBLE) || message?.is_user || message?.is_system) {
      button?.remove();
      return;
    }
    if (!button) button = buttons.appendChild(createFloorCacheButtonElement(document));
    const record = readFloorCacheRecord(message);
    if (record) {
      const { ratioPercent } = formatCacheHit(record.cachedTokens, record.promptTokens);
      button.dataset.hasStats = "true";
      button.title = `\u672C\u697C\u7F13\u5B58\u547D\u4E2D ${ratioPercent}\uFF08\u70B9\u51FB\u67E5\u770B\u8BE6\u60C5\uFF09`;
    } else {
      delete button.dataset.hasStats;
      button.title = "\u67E5\u770B\u672C\u697C\u7F13\u5B58\u4E0E\u7528\u91CF";
    }
    if (message) popup.refresh(button, id, message, record);
  };
  const scan = () => {
    popup.close();
    chat.querySelectorAll(".mes").forEach(sync);
  };
  const toggle = (event) => {
    const button = event.target instanceof Element ? event.target.closest(BUTTON) : null;
    if (!button) return;
    const id = indexOf(button.closest(".mes")?.getAttribute("mesid"));
    if (id === null) return;
    const message = context.chat?.[id];
    if (!message) return;
    event.preventDefault();
    event.stopPropagation();
    popup.toggle(button, id, message, readFloorCacheRecord(message));
  };
  chat.addEventListener("click", toggle, { signal: lifetime.signal });
  chat.addEventListener("keydown", (event) => {
    if (!event.repeat && (event.key === "Enter" || event.key === " ")) toggle(event);
  }, { signal: lifetime.signal });
  scan();
  const observer = new MutationObserver((records) => {
    popup.detached();
    for (const record of records) {
      if (record.target instanceof Element && record.target.closest(".mes_text")) continue;
      for (const node of record.addedNodes) {
        if (!(node instanceof Element) || node.matches(BUTTON)) continue;
        if (node.matches(".mes")) sync(node);
        else if (node.matches(".extraMesButtons") || node.querySelector(".extraMesButtons")) {
          const row = node.closest(".mes");
          if (row) sync(row);
          else node.querySelectorAll(".mes").forEach(sync);
        }
      }
    }
  });
  observer.observe(chat, { childList: true, subtree: true });
  return {
    scan,
    refresh(id) {
      const row = chat.querySelector(`.mes[mesid="${id}"]`);
      if (row) sync(row);
    },
    dispose() {
      observer.disconnect();
      lifetime.abort();
      popup.close();
      chat.querySelectorAll(BUTTON).forEach((button) => button.remove());
    }
  };
}
var background = (type) => type === "quiet" || type === "impersonate";
function createFloorCache(invalidate, moved) {
  let epoch = 0;
  let pending = null;
  let latest = null;
  let release = null;
  const reset = () => {
    epoch++;
    pending = null;
  };
  const beginUsage = (type, signal) => {
    if (!release || background(type)) return;
    reset();
    latest = null;
    const request = epoch;
    const greenMovedCount = moved?.();
    return (record) => {
      if (epoch !== request || signal?.aborted) return;
      if (greenMovedCount !== void 0) record.greenMovedCount = greenMovedCount;
      pending = { record, signal };
      latest = record;
      invalidate();
    };
  };
  return {
    beginUsage,
    reset,
    latest: () => latest,
    enable(context) {
      if (release) return;
      const dom = mountChat(context);
      const rescan = () => {
        reset();
        latest = null;
        dom?.scan();
      };
      const off = listen(context, {
        GENERATION_STARTED: (type, _params, dryRun) => {
          if (!dryRun && !background(type)) reset();
        },
        GENERATION_ENDED: () => {
          if (context.chat?.length) dom?.refresh(context.chat.length - 1);
        },
        MESSAGE_RECEIVED: (value, type) => {
          if (background(type) || !pending) return;
          const { record, signal } = pending;
          reset();
          const id = indexOf(value);
          if (id === null || signal?.aborted) return;
          const message = context.chat?.[id];
          if (!message || message.is_user) return;
          writeExtra(message, record);
          const swipe = activeSwipe(message);
          if (swipe) writeExtra(swipe, structuredClone(record));
          dom?.refresh(id);
        },
        MESSAGE_SWIPED: (value) => {
          const id = indexOf(value);
          if (id === null) return;
          const message = context.chat?.[id];
          if (!message) return;
          if (id === context.chat.length - 1) reset();
          if (count(message.swipe_id) && (newSwipe(message) || !activeSwipe(message)) && isObject(message.extra)) {
            delete message.extra.agt_cache;
          }
          dom?.refresh(id);
        },
        MESSAGE_DELETED: rescan,
        CHAT_CHANGED: rescan
      });
      release = () => {
        off();
        dom?.dispose();
      };
    },
    disable() {
      reset();
      latest = null;
      release?.();
      release = null;
    }
  };
}

// src/shared/repository.ts
function validateRepository(value) {
  const normalized = value.trim().replace(/\/$/, "");
  if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/.test(normalized)) {
    throw new Error("\u4ED3\u5E93\u5730\u5740\u8BF7\u586B\u5199\u4E0D\u542B\u8D26\u53F7\u5BC6\u7801\u7684 GitHub HTTPS \u5730\u5740\u3002");
  }
  return normalized;
}

// src/frontend/commands.ts
function installCommands(repository) {
  let repo = "";
  let message = "\u5728 SillyTavern \u6839\u76EE\u5F55\u8FD0\u884C\u3002\u6FC0\u6D3B\u540E\u91CD\u542F\u9152\u9986\uFF0C\u518D\u70B9\u201C\u91CD\u65B0\u68C0\u6D4B\u201D\u3002";
  if (repository.trim()) {
    try {
      repo = validateRepository(repository);
    } catch {
      message = "\u4ED3\u5E93\u5730\u5740\u5C1A\u672A\u586B\u5199\u6B63\u786E\uFF1B\u4E0B\u65B9\u5148\u63D0\u4F9B\u672C\u5730\u5B89\u88C5\u547D\u4EE4\u3002";
    }
  }
  const termux = String.raw`(agt_script="$(find public/scripts/extensions/third-party data \( -name node_modules -o -name .work -o -name .git \) -prune -o -type f -name install-server-plugin.sh -print 2>/dev/null)"; [ -n "$agt_script" ] && [ "$(printf '%s\n' "$agt_script" | wc -l)" -eq 1 ] || { echo '未找到唯一的 AGT 激活脚本，请查看 README'; exit 1; }; sh "$agt_script" --host "$PWD"${repo ? ` --repo '${repo}'` : ""})`;
  const powershell = String.raw`$agtInstaller = @(Get-ChildItem -LiteralPath './public/scripts/extensions/third-party','./data' -Filter 'install-server-plugin.ps1' -File -Recurse -ErrorAction SilentlyContinue | Where-Object { $agtRelative = $_.FullName.Substring((Get-Location).Path.Length).Replace([char]92,[char]47); $agtRelative -notlike '*/.work/*' -and $agtRelative -notlike '*/node_modules/*' }); if ($agtInstaller.Count -ne 1) { throw '未找到唯一的 AGT 激活脚本，请查看 README' }; & $agtInstaller[0].FullName -SillyTavernPath (Get-Location).Path${repo ? ` -RepositoryUrl '${repo}'` : ""}`;
  return { termux, powershell, message };
}

// src/frontend/clipboard.ts
function copyText(root, text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  const field = document.createElement("textarea");
  field.className = "agt-clipboard";
  field.value = text;
  const previous = document.activeElement;
  root.append(field);
  try {
    field.select();
    if (!document.execCommand("copy")) throw new Error("Clipboard unavailable");
    return Promise.resolve();
  } finally {
    field.remove();
    if (previous instanceof HTMLElement) previous.focus();
  }
}
function observeCopy(result, task) {
  void result.then(() => task.complete?.(true), () => task.complete?.(false));
}
function wireCopyButtons(root, settings, signal) {
  const status2 = root.querySelector('[data-agt="copy-status"]');
  if (!status2) throw new Error("AGT copy status missing");
  for (const kind of ["termux", "powershell"]) {
    const btn = root.querySelector(`[data-agt="copy-${kind}"]`);
    if (!btn) throw new Error("AGT copy button missing");
    wireCopyButton(root, btn, status2, signal, () => {
      const result = installCommands(settings.repositoryUrl);
      const fallbackLocal = Boolean(settings.repositoryUrl.trim()) && !result.termux.includes("--repo");
      return { text: result[kind], success: fallbackLocal ? "\u4ED3\u5E93\u5730\u5740\u683C\u5F0F\u65E0\u6548\uFF0C\u5DF2\u5148\u590D\u5236\u672C\u5730\u6FC0\u6D3B\u547D\u4EE4\u3002" : "\u5DF2\u590D\u5236\uFF0C\u5728\u9152\u9986\u6839\u76EE\u5F55\u7EC8\u7AEF\u7C98\u8D34\u6267\u884C\u5E76\u91CD\u542F\u9152\u9986\u5373\u53EF\u3002" };
    });
  }
}
function wireCopyButton(root, btn, status2, signal, content) {
  const label = btn.textContent;
  let timer = null;
  let task = null;
  signal.addEventListener("abort", () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (task) task.complete = null;
    task = null;
  }, { once: true });
  btn.addEventListener("click", () => {
    if (signal.aborted || task) return;
    const { text, success } = content();
    btn.disabled = true;
    task = { complete: (copied) => {
      if (signal.aborted) return;
      task = null;
      btn.disabled = false;
      status2.hidden = false;
      status2.textContent = copied ? success : "\u6D4F\u89C8\u5668\u672A\u5141\u8BB8\u81EA\u52A8\u590D\u5236\uFF0C\u8BF7\u68C0\u67E5\u526A\u8D34\u677F\u6743\u9650\u3002";
      if (timer !== null) clearTimeout(timer);
      timer = null;
      btn.textContent = copied ? "\u5DF2\u590D\u5236" : label;
      if (copied) timer = setTimeout(() => {
        timer = null;
        btn.textContent = label;
      }, 1500);
    } };
    try {
      observeCopy(copyText(root, text), task);
    } catch {
      task.complete?.(false);
    }
  }, { signal });
}

// src/frontend/worldinfo-panel.ts
function wireWorldInfoPanel(root, settings, changed, signal, status2) {
  const node = (key) => root.querySelector(`[data-agt="${key}"]`);
  const toggle = node("green-wi-macro");
  const pill = node("worldinfo-tab-pill");
  const summary = node("worldinfo-summary");
  const last = node("green-wi-status");
  const render2 = () => {
    if (signal.aborted) return;
    const on = settings.greenWorldInfoMacro;
    toggle.setAttribute("aria-checked", String(on));
    pill.textContent = on ? "\u5F00" : "\u5173";
    pill.dataset.state = on ? "full" : "neutral";
    summary.textContent = on ? "\u5DF2\u542F\u7528\uFF08\u79FB\u81F3\u5B8F\uFF09" : "\u672A\u542F\u7528\uFF08\u539F\u4F4D\u53D1\u9001\uFF09";
    summary.dataset.state = on ? "full" : "off";
    if (status2) last.textContent = status2();
  };
  toggle.addEventListener("click", () => {
    settings.greenWorldInfoMacro = !settings.greenWorldInfoMacro;
    changed();
    render2();
  }, { signal });
  wireCopyButton(root, node("copy-green-macro"), node("green-wi-copy-status"), signal, () => ({
    text: GREEN_WORLD_INFO_MACRO,
    success: `\u5DF2\u590D\u5236 ${GREEN_WORLD_INFO_MACRO}\uFF0C\u53EF\u7C98\u8D34\u5230\u9884\u8BBE\u6761\u76EE\uFF08\u63A8\u8350 @Depth 1\uFF09\u3002`
  }));
  render2();
  return render2;
}

// src/frontend/safety-panel.ts
var BASE_SAFETY_CATEGORIES = [
  "HARM_CATEGORY_HARASSMENT",
  "HARM_CATEGORY_HATE_SPEECH",
  "HARM_CATEGORY_SEXUALLY_EXPLICIT",
  "HARM_CATEGORY_DANGEROUS_CONTENT",
  "HARM_CATEGORY_CIVIC_INTEGRITY"
];
var JAILBREAK_CATEGORY = "HARM_CATEGORY_JAILBREAK";
var LEGACY_NOTICE_TEXT = "\u540E\u53F0\u5C1A\u672A\u91CD\u542F\u5347\u7EA7\uFF0C\u91CD\u542F\u9152\u9986\u540E\u65B0\u5F00\u5173\u751F\u6548\u3002";
function deriveSafetySummary(flags) {
  const enabledCount = Number(flags.safetyBaseOff) + Number(flags.safetyJailbreakOff) + Number(flags.disableCivicAnswers) + Number(flags.disableUpstreamStore);
  if (enabledCount === 4) {
    return { enabledCount, state: "full", text: "4 \u9879\u5168\u5F00\uFF08\u6EE1\u914D\u653E\u884C\uFF09" };
  }
  return {
    enabledCount,
    state: enabledCount > 0 ? "partial" : "off",
    text: `\u5DF2\u5F00\u542F ${enabledCount} / 4 \u9879`
  };
}
function buildSafetyPreview(flags) {
  const preview = {};
  const safetySettings = [];
  if (flags.safetyBaseOff) {
    for (const category of BASE_SAFETY_CATEGORIES) {
      safetySettings.push({ category, threshold: "OFF" });
    }
  }
  if (flags.safetyJailbreakOff) {
    safetySettings.push({ category: JAILBREAK_CATEGORY, threshold: "OFF" });
  }
  if (safetySettings.length) preview.safetySettings = safetySettings;
  if (flags.disableCivicAnswers) preview.generationConfig = { enableEnhancedCivicAnswers: false };
  if (flags.disableUpstreamStore) preview.store = false;
  return preview;
}
function queryRequired2(root, key) {
  const target = root.querySelector(`[data-agt="${key}"]`);
  if (!(target instanceof HTMLElement)) throw new Error(`AGT safety element missing: ${key}`);
  return target;
}
function setSwitchChecked(button, checked) {
  button.setAttribute("aria-checked", checked ? "true" : "false");
}
function getSwitchChecked(button) {
  return button.getAttribute("aria-checked") === "true";
}
function wireSafetyPanel(root, settings, changed, signal) {
  const summaryEl = queryRequired2(root, "safety-summary");
  const tabPillEl = root.querySelector('[data-agt="safety-tab-pill"]');
  const legacyNoticeEl = queryRequired2(root, "safety-legacy-notice");
  const baseOff = queryRequired2(root, "safety-base-off");
  const jailbreakOff = queryRequired2(root, "safety-jailbreak-off");
  const civicOff = queryRequired2(root, "disable-civic-answers");
  const storeOff = queryRequired2(root, "disable-upstream-store");
  const previewJsonEl = queryRequired2(root, "safety-json");
  setSwitchChecked(baseOff, settings.safetyBaseOff !== false);
  setSwitchChecked(jailbreakOff, settings.safetyJailbreakOff !== false);
  setSwitchChecked(civicOff, settings.disableCivicAnswers !== false);
  setSwitchChecked(storeOff, settings.disableUpstreamStore !== false);
  const renderFlags = () => {
    const flags = {
      safetyBaseOff: settings.safetyBaseOff !== false,
      safetyJailbreakOff: settings.safetyJailbreakOff !== false,
      disableCivicAnswers: settings.disableCivicAnswers !== false,
      disableUpstreamStore: settings.disableUpstreamStore !== false
    };
    const summary = deriveSafetySummary(flags);
    summaryEl.textContent = summary.text;
    summaryEl.dataset.state = summary.state;
    if (tabPillEl instanceof HTMLElement) {
      tabPillEl.textContent = `${summary.enabledCount}/4`;
      tabPillEl.dataset.state = summary.state;
    }
    previewJsonEl.textContent = JSON.stringify(buildSafetyPreview(flags), null, 2);
  };
  const syncFromButtons = () => {
    settings.safetyBaseOff = getSwitchChecked(baseOff);
    settings.safetyJailbreakOff = getSwitchChecked(jailbreakOff);
    settings.disableCivicAnswers = getSwitchChecked(civicOff);
    settings.disableUpstreamStore = getSwitchChecked(storeOff);
    renderFlags();
    changed();
  };
  for (const button of [baseOff, jailbreakOff, civicOff, storeOff]) {
    button.addEventListener("click", () => {
      if (signal.aborted) return;
      setSwitchChecked(button, !getSwitchChecked(button));
      syncFromButtons();
    }, { signal });
  }
  renderFlags();
  return {
    updateHealth(health) {
      if (signal.aborted) return;
      const showLegacy = health.ready && !health.safetyEnvelope;
      legacyNoticeEl.textContent = showLegacy ? LEGACY_NOTICE_TEXT : "";
      legacyNoticeEl.hidden = !showLegacy;
    }
  };
}

// src/frontend/panel.ts
function element(root, key) {
  const target = root.querySelector(`[data-agt="${key}"]`);
  if (!(target instanceof HTMLElement)) throw new Error(`AGT popup element missing: ${key}`);
  return target;
}
function applyHealthBadge(root, guide, health, keepGuideState) {
  const badge = element(root, "badge");
  badge.textContent = health.ready ? `\u5DF2\u8FDE\u63A5 ${health.version}` : "\u672A\u8FDE\u63A5";
  badge.dataset.state = health.ready ? "ready" : "offline";
  badge.title = health.message;
  if (!keepGuideState) guide.open = !health.ready;
}
function setSwitchChecked2(button, checked) {
  button.setAttribute("aria-checked", checked ? "true" : "false");
}
function getSwitchChecked2(button) {
  return button.getAttribute("aria-checked") === "true";
}
function wireTabs(root, signal) {
  const names = ["thinking", "worldinfo", "safety"];
  const tabs = names.map((name) => element(root, `tab-${name}`));
  const panes = names.map((name) => element(root, `pane-${name}`));
  let activeIndex = 0;
  const activate2 = (next, moveFocus) => {
    activeIndex = next;
    for (let i = 0; i < tabs.length; i++) {
      const selected = i === next;
      tabs[i].setAttribute("aria-selected", selected ? "true" : "false");
      tabs[i].tabIndex = selected ? 0 : -1;
      panes[i].hidden = !selected;
    }
    if (moveFocus) tabs[next].focus();
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => {
      activate2(index, false);
    }, { signal });
    tab.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        activate2((activeIndex + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length, true);
      } else if (event.key === "Home") {
        event.preventDefault();
        activate2(0, true);
      } else if (event.key === "End") {
        event.preventDefault();
        activate2(tabs.length - 1, true);
      }
    }, { signal });
  });
}
function wireSwitchRows(root, signal) {
  for (const row of root.querySelectorAll(".agt-switch-row")) {
    const toggle = row.querySelector(".agt-switch");
    if (!toggle) continue;
    row.addEventListener("click", (event) => {
      if (event.target instanceof Node && toggle.contains(event.target)) return;
      toggle.click();
    }, { signal });
  }
}
function buildPopupDom(settings, initialHealth, changed, recheck, data) {
  const root = document.createElement("div");
  root.className = "agt-root";
  root.innerHTML = POPUP_TEMPLATE;
  const enabled = element(root, "enabled");
  const logRequestBody = element(root, "log-request-body");
  const retries = element(root, "retries");
  const repository = element(root, "repository");
  const guide = element(root, "guide");
  const recheckBtn = element(root, "recheck");
  let disposed = false;
  let userToggledGuide = false;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  setSwitchChecked2(enabled, settings.enabled);
  setSwitchChecked2(logRequestBody, settings.logRequestBody);
  retries.value = String(settings.maxRetries);
  repository.value = settings.repositoryUrl;
  guide.querySelector("summary")?.addEventListener("click", () => {
    userToggledGuide = true;
  }, { signal });
  const syncSettings = () => {
    settings.enabled = getSwitchChecked2(enabled);
    settings.logRequestBody = getSwitchChecked2(logRequestBody);
    settings.maxRetries = retries.value === "0" ? 0 : retries.value === "2" ? 2 : 1;
    settings.repositoryUrl = repository.value;
    changed();
  };
  for (const toggle of [enabled, logRequestBody]) {
    toggle.addEventListener("click", () => {
      if (signal.aborted) return;
      setSwitchChecked2(toggle, !getSwitchChecked2(toggle));
      syncSettings();
    }, { signal });
  }
  retries.addEventListener("change", syncSettings, { signal });
  repository.addEventListener("change", syncSettings, { signal });
  repository.addEventListener("input", syncSettings, { signal });
  wireTabs(root, signal);
  wireSwitchRows(root, signal);
  const signaturePanel = wireSignaturePanel(root, settings, changed, signal, data?.latest);
  const renderWorldInfo = wireWorldInfoPanel(root, settings, changed, signal, data?.worldInfoStatus);
  const safetyPanel = wireSafetyPanel(root, settings, changed, signal);
  recheckBtn.addEventListener("click", async () => {
    recheckBtn.disabled = true;
    recheckBtn.textContent = "\u68C0\u6D4B\u4E2D\u2026";
    try {
      await recheck();
    } finally {
      if (!disposed) {
        recheckBtn.disabled = false;
        recheckBtn.textContent = "\u68C0\u6D4B";
      }
    }
  }, { signal });
  wireCopyButtons(root, settings, signal);
  const updateHealth = (health) => {
    if (disposed) return;
    applyHealthBadge(root, guide, health, userToggledGuide || guide.contains(document.activeElement));
    signaturePanel.updateHealth(health);
    renderWorldInfo();
    safetyPanel.updateHealth(health);
  };
  updateHealth(initialHealth);
  return {
    root,
    updateHealth,
    dispose() {
      if (disposed) return;
      disposed = true;
      lifetime.abort();
      root.replaceChildren();
      root.remove();
    }
  };
}
function createFallbackDialog(content, onClose) {
  const dialog = document.createElement("dialog");
  dialog.className = "popup left_aligned_dialogue_popup agt-fallback-dialog";
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "menu_button popup-button-ok agt-fallback-close";
  closeBtn.dataset.agt = "close";
  closeBtn.textContent = "\u5173\u95ED";
  const close = () => {
    dialog.close();
    onClose();
  };
  closeBtn.addEventListener("click", close);
  dialog.addEventListener("cancel", close, { once: true });
  dialog.addEventListener("close", onClose, { once: true });
  dialog.append(content, closeBtn);
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
function openSettingsPopup(context, settings, initialHealth, changed, recheck, onClosed, data) {
  const view = buildPopupDom(settings, initialHealth, changed, recheck, data);
  let closed = false;
  let hostPopup = null;
  let fallback = null;
  let cancellationRequested = false;
  const logger = createLogger("ui", () => settings.log);
  const finish = () => {
    if (closed) return;
    closed = true;
    hostPopup = null;
    view.dispose();
    fallback?.remove();
    fallback = null;
    onClosed();
  };
  const cancelHost = (instance) => {
    if (cancellationRequested) return;
    cancellationRequested = true;
    if (typeof instance.completeCancelled === "function") {
      void instance.completeCancelled().catch(() => logger.warn("\u65E0\u6CD5\u5173\u95ED\u9152\u9986\u5F39\u7A97\uFF0C\u8BF7\u5237\u65B0\u9875\u9762\u91CD\u8BD5\u3002"));
    }
  };
  const popupType = context.POPUP_TYPE?.TEXT ?? 1;
  const options = {
    okButton: "\u5173\u95ED",
    leftAlign: true,
    allowVerticalScrolling: true,
    animation: "fast",
    onOpen: (instance) => {
      if (closed) cancelHost(instance);
      else hostPopup = instance;
    },
    onClose: finish
  };
  const failed = () => {
    const instance = hostPopup;
    finish();
    if (instance) cancelHost(instance);
    logger.warn("\u65E0\u6CD5\u6253\u5F00\u9152\u9986\u5F39\u7A97\uFF0C\u8BF7\u5237\u65B0\u9875\u9762\u91CD\u8BD5\u3002");
  };
  try {
    if (typeof context.Popup === "function") {
      hostPopup = new context.Popup(view.root, popupType, "", options);
      void hostPopup.show().then(finish, failed);
    } else if (typeof context.callGenericPopup === "function") {
      void context.callGenericPopup(view.root, popupType, "", options).then(finish, failed);
    } else {
      fallback = createFallbackDialog(view.root, finish);
    }
  } catch {
    failed();
  }
  return {
    updateHealth: view.updateHealth,
    close() {
      if (closed) return;
      const instance = hostPopup;
      const dialog = fallback;
      finish();
      if (instance) cancelHost(instance);
      else if (dialog?.open) dialog.close();
    }
  };
}
function findGoogleModelHeading() {
  const select = document.querySelector("#model_google_select");
  const heading = select?.parentElement?.querySelector("h4");
  return heading instanceof HTMLElement ? heading : null;
}
function mountTrigger(heading, onOpen) {
  const btn = document.createElement("div");
  const lifetime = new AbortController();
  btn.className = "agt-trigger menu_button fa-solid fa-fw fa-brain interactable";
  btn.dataset.agt = "trigger";
  btn.setAttribute("role", "button");
  btn.setAttribute("aria-label", "Google \u601D\u8003\u900F\u4F20");
  btn.tabIndex = 0;
  btn.addEventListener("click", onOpen, { signal: lifetime.signal });
  btn.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      onOpen();
    }
  }, { signal: lifetime.signal });
  const placeAfterCustomModels = () => {
    const stcm = heading.querySelector(".stcm--btn");
    if (stcm instanceof HTMLElement) {
      if (stcm.nextElementSibling !== btn) stcm.insertAdjacentElement("afterend", btn);
      return true;
    }
    if (btn.parentElement !== heading) heading.append(btn);
    return false;
  };
  let observer = null;
  let timer = null;
  const stopWatching = () => {
    observer?.disconnect();
    observer = null;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  if (!placeAfterCustomModels()) {
    observer = new MutationObserver(() => {
      if (placeAfterCustomModels()) stopWatching();
    });
    observer.observe(heading, { childList: true });
    timer = setTimeout(stopWatching, 5e3);
  }
  return {
    updateState(enabled, health) {
      btn.dataset.enabled = String(enabled);
      btn.dataset.state = health.ready ? "ready" : "offline";
      const suffix = !enabled ? "\u5DF2\u505C\u7528" : health.ready ? `\u5DF2\u8FDE\u63A5 ${health.version}` : "\u672A\u8FDE\u63A5";
      btn.title = `Google \u601D\u8003\u900F\u4F20\uFF08${suffix}\uFF09`;
    },
    remove() {
      stopWatching();
      lifetime.abort();
      btn.remove();
    }
  };
}

// src/frontend/index.ts
function hostContext() {
  const context = window.SillyTavern?.getContext();
  if (!isObject(context) || !isObject(context.extensionSettings) || typeof context.saveSettingsDebounced !== "function") {
    throw new Error("SillyTavern context unavailable");
  }
  return context;
}
function createApp() {
  let settings = null;
  let context = null;
  let trigger = null;
  let popup = null;
  let observer = null;
  let attachTimer = null;
  let active = false;
  const logger = createLogger("ui", () => settings?.log ?? { enabled: true, level: "warn", modules: "*" });
  const original = window.fetch.bind(window);
  const health = createHealthChecker(original, window.location.origin, (value) => {
    if (settings) trigger?.updateState(settings.enabled, value);
    popup?.updateHealth(value);
  });
  const config = () => settings ?? normalizeSettings(null, false);
  const worldInfo = createGreenWorldInfo(config, () => popup?.updateHealth(health.value()));
  const floors = createFloorCache(
    () => health.invalidate("usage"),
    () => settings?.greenWorldInfoMacro ? worldInfo.lastMovedGreenCount() : void 0
  );
  const controller = createFetchController(window, config, health.check, () => health.invalidate(), () => context, floors.beginUsage);
  const save = () => {
    if (!context || !settings) return;
    context.extensionSettings[PLUGIN_ID] = settings;
    context.saveSettingsDebounced();
    if (settings.enabled) controller.enable();
    else {
      controller.disable();
      floors.reset();
    }
    if (!settings.enabled || !settings.greenWorldInfoMacro) worldInfo.reset();
    trigger?.updateState(settings.enabled, health.value());
  };
  const stopObserving = () => {
    observer?.disconnect();
    observer = null;
    if (attachTimer !== null) clearTimeout(attachTimer);
    attachTimer = null;
  };
  const showPopup = () => {
    if (!active || !context || !settings || popup) return;
    let finished = false;
    const refresh = () => health.check(true, "popup");
    const session = openSettingsPopup(context, settings, health.value(), save, refresh, () => {
      health.closePopup();
      finished = true;
      popup = null;
    }, { latest: floors.latest, worldInfoStatus: worldInfo.status });
    if (!finished) popup = session;
    if (popup) void refresh();
  };
  const attachTrigger = () => {
    if (!active || trigger || !settings) return;
    const heading = findGoogleModelHeading();
    if (!heading) return;
    trigger = mountTrigger(heading, showPopup);
    trigger.updateState(settings.enabled, health.value());
    stopObserving();
  };
  return {
    enable() {
      if (active) return;
      try {
        context = hostContext();
        settings = normalizeSettings(context.extensionSettings[PLUGIN_ID], false);
        context.extensionSettings[PLUGIN_ID] = settings;
      } catch {
        logger.warn("\u65E0\u6CD5\u8BFB\u53D6\u9152\u9986\u8BBE\u7F6E\uFF0C\u672C\u6B21\u4FDD\u7559\u539F\u751F\u53D1\u9001\u3002\u8BF7\u5237\u65B0\u9152\u9986\u91CD\u8BD5\u3002");
        return;
      }
      active = true;
      worldInfo.enable(context);
      floors.enable(context);
      if (settings.enabled) controller.enable();
      attachTrigger();
      if (!trigger) {
        const scope = document.getElementById("openai_api") ?? document.body;
        observer = new MutationObserver(attachTrigger);
        observer.observe(scope, { childList: true, subtree: true });
        attachTimer = setTimeout(stopObserving, 5e3);
      }
      void health.check(true);
    },
    disable() {
      active = false;
      floors.disable();
      worldInfo.disable();
      controller.disable();
      health.cancel();
      popup?.close();
      popup = null;
      stopObserving();
      trigger?.remove();
      trigger = null;
      settings = null;
      context = null;
    },
    status: () => ({ enabled: active && Boolean(settings?.enabled), backend: health.value() })
  };
}
var app = createApp();
var activate = () => app.enable();
var enable = () => app.enable();
var disable = () => app.disable();
var onDelete = () => app.disable();
var status = () => app.status();
export {
  activate,
  disable,
  enable,
  onDelete,
  status
};
