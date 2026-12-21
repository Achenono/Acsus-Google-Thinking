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
    logRequestBody: true,
    safetyBaseOff: true,
    safetyJailbreakOff: true,
    disableCivicAnswers: true,
    disableUpstreamStore: true,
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
    if (Object.getPrototypeOf(init) !== Object.prototype || !body.endsWith("}") || !/^\{"type":"[a-z_]+","messages":\[/.test(body.slice(0, 64))) return null;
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
    return { model, init: { ...init, body, headers } };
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
function createThinkingFetch(originalFetch, origin, settings, health, enabled = () => true, missingRoute, context) {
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
      if (response.status === 400 && (sentSignatureReplay || sentSafetyEnvelope) && await rejectedControlsHeader(response)) {
        return retryLegacyHeader(url, native, response, {
          signatureReplay: sentSignatureReplay,
          ...sentSignatureReplay ? { depth: controls.signatureReplayDepth } : {},
          safetyEnvelope: sentSafetyEnvelope
        });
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
    return response;
  }
  async function retryLegacyHeader(url, native, rejected, sent) {
    native.init.signal?.throwIfAborted();
    if (!enabled()) return rejected;
    const backend = await health(true);
    native.init.signal?.throwIfAborted();
    const downgraded = sent.signatureReplay && !backend.signatureReplay || sent.safetyEnvelope && !backend.safetyEnvelope;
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
function createFetchController(target, settings, health, missingRoute, context) {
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
        context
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
  const count = (n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
  return isObject(value) && count(value.sentCount) && count(value.skippedCount) && count(value.sentThoughtTokens) && count(value.savedThoughtTokens) && typeof value.sentUnknown === "boolean" && typeof value.skippedUnknown === "boolean" && (value.promptTokenCount === null || count(value.promptTokenCount)) && (value.thoughtsTokenCount === null || count(value.thoughtsTokenCount));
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
    invalidate() {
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
  const labels = { termux: "\u590D\u5236\u624B\u673A Termux \u547D\u4EE4", powershell: "\u590D\u5236\u7535\u8111 PowerShell \u547D\u4EE4" };
  for (const kind of ["termux", "powershell"]) {
    const btn = root.querySelector(`[data-agt="copy-${kind}"]`);
    if (!btn) throw new Error("AGT copy button missing");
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
      const result = installCommands(settings.repositoryUrl);
      btn.disabled = true;
      task = { complete: (copied) => {
        if (signal.aborted) return;
        task = null;
        btn.disabled = false;
        status2.hidden = false;
        if (!copied) {
          status2.textContent = "\u6D4F\u89C8\u5668\u672A\u5141\u8BB8\u81EA\u52A8\u590D\u5236\uFF0C\u8BF7\u68C0\u67E5\u526A\u8D34\u677F\u6743\u9650\u3002";
          return;
        }
        const fallbackLocal = Boolean(settings.repositoryUrl.trim()) && !result.termux.includes("--repo");
        status2.textContent = fallbackLocal ? "\u4ED3\u5E93\u5730\u5740\u683C\u5F0F\u65E0\u6548\uFF0C\u5DF2\u5148\u590D\u5236\u672C\u5730\u6FC0\u6D3B\u547D\u4EE4\u3002" : "\u5DF2\u590D\u5236\uFF0C\u5728\u9152\u9986\u6839\u76EE\u5F55\u7EC8\u7AEF\u7C98\u8D34\u6267\u884C\u5E76\u91CD\u542F\u9152\u9986\u5373\u53EF\u3002";
        btn.textContent = "\u5DF2\u590D\u5236";
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          btn.textContent = labels[kind];
        }, 1500);
      } };
      try {
        observeCopy(copyText(root, result[kind]), task);
      } catch {
        task?.complete?.(false);
      }
    }, { signal });
  }
}

// src/frontend/panel-template.ts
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
    <span class="agt-tab-label">\u601D\u8003\u4E0E\u7B7E\u540D</span>
  </button>
  <button class="agt-tab" type="button" role="tab" id="agt-tab-safety" aria-selected="false" aria-controls="agt-pane-safety" tabindex="-1" data-agt="tab-safety">
    <span class="agt-tab-label">\u8FC7\u6EE4\u4E0E\u9690\u79C1</span>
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
          <option value="0">0 \u697C\uFF08\u4E0D\u53D1\uFF09</option>
          <option value="1">1 \u697C\uFF08\u9ED8\u8BA4\uFF09</option>
          <option value="2">2 \u697C</option>
          <option value="3">3 \u697C</option>
          <option value="5">5 \u697C</option>
          <option value="-1">\u5168\u90E8</option>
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
      <p class="agt-stats-caption">\u6700\u8FD1\u4E00\u6B21\u6210\u529F\u8BF7\u6C42</p>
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
function queryRequired(root, key) {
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
  const summaryEl = queryRequired(root, "safety-summary");
  const tabPillEl = root.querySelector('[data-agt="safety-tab-pill"]');
  const legacyNoticeEl = queryRequired(root, "safety-legacy-notice");
  const baseOff = queryRequired(root, "safety-base-off");
  const jailbreakOff = queryRequired(root, "safety-jailbreak-off");
  const civicOff = queryRequired(root, "disable-civic-answers");
  const storeOff = queryRequired(root, "disable-upstream-store");
  const previewJsonEl = queryRequired(root, "safety-json");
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
function formatDepthSummary(depth) {
  if (!validReplayDepth(depth)) return `${DEFAULT_SIGNATURE_REPLAY_DEPTH} \u697C`;
  if (depth === 0) return "0 \u697C\uFF08\u4E0D\u53D1\uFF09";
  if (depth === -1) return "\u5168\u90E8";
  return `${formatCount(depth)} \u697C`;
}
function formatMeasuredTokens(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return "\u672A\u8FD4\u56DE";
  return `${formatCount(value)} Token`;
}
function formatSignatureSide(count, thoughtTokens, unknown) {
  const countText = typeof count === "number" && Number.isFinite(count) && count >= 0 ? `${formatCount(count)} \u697C` : "\u672A\u8FD4\u56DE";
  const hasKnownTokens = typeof thoughtTokens === "number" && Number.isFinite(thoughtTokens) && thoughtTokens > 0;
  if (unknown && !hasKnownTokens) return `${countText} \xB7 \u5386\u53F2\u601D\u8003\u672A\u8BB0\u5F55`;
  const tokenText = formatMeasuredTokens(thoughtTokens);
  const base = `${countText} \xB7 \u5386\u53F2\u601D\u8003 ${tokenText}`;
  return unknown ? `${base}\uFF08\u90E8\u5206\u65E7\u697C\u5C42\u672A\u8BA1\u5165\uFF09` : base;
}
function deriveSignaturePanelView(health, savedDepth) {
  if (!health.ready) {
    return {
      legacyLimited: false,
      notice: "",
      empty: "\u672A\u8FDE\u63A5\u540E\u53F0\uFF0C\u6682\u65F6\u65E0\u6CD5\u7EDF\u8BA1\u3002",
      stats: null
    };
  }
  if (health.signatureReplay !== true) {
    const savedSuffix = savedDepth === 0 || savedDepth === DEFAULT_SIGNATURE_REPLAY_DEPTH ? "" : `\uFF0C\u5F53\u524D\u6309\u6700\u8FD1 1 \u697C\u751F\u6548\uFF08\u5DF2\u5B58\u8BBE\u7F6E\uFF1A${formatDepthSummary(savedDepth)}\uFF0C\u672A\u8986\u76D6\uFF09`;
    return {
      legacyLimited: true,
      notice: `\u65E7\u7248\u540E\u53F0\u4EC5\u652F\u6301 0 \u697C\uFF08\u4E0D\u53D1\uFF09\u6216\u6700\u8FD1 1 \u697C${savedSuffix}\u3002\u66F4\u65B0\u540E\u53F0\u5E76\u91CD\u542F\u9152\u9986\u540E\u53EF\u81EA\u5B9A\u4E49\u548C\u67E5\u770B\u7EDF\u8BA1\u3002`,
      empty: "",
      stats: null
    };
  }
  const notice = health.textSignaturesEnabled === false ? "\u9152\u9986\u5DF2\u5173\u95ED\u6587\u672C\u601D\u8003\u7B7E\u540D\uFF0C\u5386\u53F2\u6587\u672C\u7B7E\u540D\u6682\u4E0D\u53D1\u9001\u3002" : "";
  const raw = health.signatureStats;
  if (!raw) {
    return { legacyLimited: false, notice, empty: "\u53D1\u9001\u4E00\u6B21\u5BF9\u8BDD\u540E\u663E\u793A\u7EDF\u8BA1\u3002", stats: null };
  }
  return {
    legacyLimited: false,
    notice,
    empty: "",
    stats: {
      sent: formatSignatureSide(raw.sentCount, raw.sentThoughtTokens, raw.sentUnknown === true),
      skipped: formatSignatureSide(raw.skippedCount, raw.savedThoughtTokens, raw.skippedUnknown === true),
      prompt: formatMeasuredTokens(raw.promptTokenCount),
      thoughts: formatMeasuredTokens(raw.thoughtsTokenCount)
    }
  };
}
function queryRequired2(root, key) {
  const target = root.querySelector(`[data-agt="${key}"]`);
  if (!(target instanceof HTMLElement)) throw new Error(`AGT signature element missing: ${key}`);
  return target;
}
function wireSignaturePanel(root, settings, changed, signal) {
  const presetSelect = queryRequired2(root, "signature-replay-preset");
  const customInput = queryRequired2(root, "signature-replay-custom");
  const errorNote = queryRequired2(root, "signature-replay-error");
  const noticeEl = queryRequired2(root, "signature-notice");
  const emptyEl = queryRequired2(root, "signature-empty");
  const gridEl = queryRequired2(root, "signature-grid");
  const sentEl = queryRequired2(root, "stat-sent");
  const skippedEl = queryRequired2(root, "stat-skipped");
  const promptEl = queryRequired2(root, "stat-prompt");
  const thoughtsEl = queryRequired2(root, "stat-thoughts");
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
      presetSelect.value = String(safeDepth());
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
  const commitPresetDepth = (next) => {
    customMode = false;
    customDraft = "";
    customInput.hidden = true;
    customInput.value = "";
    setValidationError("");
    if (settings.signatureReplayDepth !== next) {
      settings.signatureReplayDepth = next;
      changed();
    }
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
      if (lastHealth) renderView(deriveSignaturePanelView(lastHealth, safeDepth()));
      return;
    }
    if (presetSelect.value === "custom") {
      customMode = true;
      if (!customDraft && safeDepth() >= 0) customDraft = String(safeDepth());
      customInput.hidden = false;
      customInput.value = customDraft;
      const invalid = customDraft.length > 0 && parseCustomReplayDepth(customDraft) === null;
      setValidationError(invalid ? "\u8BF7\u8F93\u5165\u975E\u8D1F\u6574\u6570\uFF08\u5982 0\u30014\u300110\uFF09\u3002" : "");
      customInput.focus();
      if (customInput.value.length > 0) customInput.select();
      return;
    }
    const next = Number(presetSelect.value);
    if (!validReplayDepth(next)) return;
    commitPresetDepth(next);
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
    if (settings.signatureReplayDepth !== parsed) {
      settings.signatureReplayDepth = parsed;
      changed();
    }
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
    if (settings.signatureReplayDepth !== parsed) {
      settings.signatureReplayDepth = parsed;
      changed();
    }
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
      const view = deriveSignaturePanelView(health, activeDepth);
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
  const tabThinking = element(root, "tab-thinking");
  const tabSafety = element(root, "tab-safety");
  const paneThinking = element(root, "pane-thinking");
  const paneSafety = element(root, "pane-safety");
  const tabs = [tabThinking, tabSafety];
  const panes = [paneThinking, paneSafety];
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
    const target = index;
    tab.addEventListener("click", () => {
      activate2(target, false);
    }, { signal });
    tab.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        activate2(activeIndex === 0 ? 1 : 0, true);
      } else if (event.key === "Home") {
        event.preventDefault();
        activate2(0, true);
      } else if (event.key === "End") {
        event.preventDefault();
        activate2(1, true);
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
function buildPopupDom(settings, initialHealth, changed, recheck) {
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
  const signaturePanel = wireSignaturePanel(root, settings, changed, signal);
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
function openSettingsPopup(context, settings, initialHealth, changed, recheck, onClosed) {
  const view = buildPopupDom(settings, initialHealth, changed, recheck);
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
  const controller = createFetchController(window, config, health.check, () => health.invalidate(), () => context);
  const save = () => {
    if (!context || !settings) return;
    context.extensionSettings[PLUGIN_ID] = settings;
    context.saveSettingsDebounced();
    if (settings.enabled) controller.enable();
    else controller.disable();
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
    });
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
