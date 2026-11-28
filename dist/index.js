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
var LOG_LEVELS = ["debug", "info", "warn", "error"];
function defaultSettings(development = false) {
  return {
    enabled: true,
    forceAllModels: false,
    exclusions: [],
    maxRetries: 1,
    logRequestBody: true,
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
    logRequestBody: value.logRequestBody !== false,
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
var TEXT_REASONING = /^(?:gemini-2\.5-(?:flash|pro)|gemini-(?:[3-9]|\d{2,}))/i;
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
    const header = native && backend.controlsHeader ? encodeControlsHeader(normalizeControls(latest)) : null;
    let response;
    if (native && header !== null) {
      native.init.signal?.throwIfAborted();
      native.init.headers.set(CONTROLS_HEADER, header);
      url.pathname = `${PLUGIN_PATH}/generate`;
      response = await originalFetch(url, native.init);
    } else {
      const generation = decoded ?? await readGeneration(input, init, url);
      const legacySettings = decoded ? latest : settings();
      if (!generation || !enabled() || !legacySettings.enabled || !acceptsModel(generation.model, legacySettings)) return originalFetch(input, init);
      generation.request.signal.throwIfAborted();
      url.pathname = `${PLUGIN_PATH}/generate`;
      const redirected = new Request(url, generation.request);
      const updated = new Request(redirected, { body: JSON.stringify({ ...generation.payload, _agt: normalizeControls(legacySettings) }) });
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
function createHealthChecker(fetch, origin, changed, timeoutMs = 3e3) {
  let value = { ready: false, version: "", message: "\u5C1A\u672A\u68C0\u6D4B\u540E\u53F0\u63D2\u4EF6\u3002" };
  let checkedAt = 0;
  let current = null;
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
    cancel,
    async check(force = false) {
      if (current) return current;
      if (!force && checkedAt && Date.now() - checkedAt < 3e4) return value;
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
  <button class="menu_button agt-btn" type="button" data-agt="recheck">\u68C0\u6D4B</button>
</div>
<label class="checkbox_label agt-check">
  <input type="checkbox" data-agt="enabled">
  <span class="agt-label">\u542F\u7528\u601D\u8003\u900F\u4F20</span>
</label>
<label class="checkbox_label agt-check">
  <input type="checkbox" data-agt="log-request-body">
  <span class="agt-label">\u7EC8\u7AEF\u6253\u5370\u53D1\u9001\u5185\u5BB9\uFF08\u4E16\u754C\u4E66/\u63D0\u793A\u8BCD\uFF09</span>
</label>
<label class="agt-row">
  <span class="agt-label">\u8D85\u65F6\u81EA\u52A8\u91CD\u8BD5</span>
  <select class="text_pole agt-select" data-agt="retries">
    <option value="0">0 \u6B21</option>
    <option value="1">1 \u6B21</option>
    <option value="2">2 \u6B21</option>
  </select>
</label>
<details class="agt-guide" data-agt="guide">
  <summary class="agt-guide-summary">\u540E\u53F0\u6FC0\u6D3B\u547D\u4EE4</summary>
  <div class="agt-guide-body">
    <input class="text_pole agt-input" type="url" data-agt="repository" aria-label="\u516C\u5F00\u4ED3\u5E93\u5730\u5740" placeholder="GitHub \u4ED3\u5E93\u5730\u5740\uFF08\u9009\u586B\uFF0C\u7559\u7A7A\u7528\u672C\u5730\uFF09" spellcheck="false">
    <div class="agt-actions">
      <button class="menu_button agt-btn agt-copy-btn" type="button" data-agt="copy-termux">\u590D\u5236\u624B\u673A Termux \u547D\u4EE4</button>
      <button class="menu_button agt-btn agt-copy-btn" type="button" data-agt="copy-powershell">\u590D\u5236\u7535\u8111 PowerShell \u547D\u4EE4</button>
    </div>
    <p class="agt-note" data-agt="copy-status" role="status" aria-live="polite" hidden></p>
  </div>
</details>`;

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
  enabled.checked = settings.enabled;
  logRequestBody.checked = settings.logRequestBody;
  retries.value = String(settings.maxRetries);
  repository.value = settings.repositoryUrl;
  guide.querySelector("summary")?.addEventListener("click", () => {
    userToggledGuide = true;
  }, { signal });
  const syncSettings = () => {
    settings.enabled = enabled.checked;
    settings.logRequestBody = logRequestBody.checked;
    settings.maxRetries = retries.value === "0" ? 0 : retries.value === "2" ? 2 : 1;
    settings.repositoryUrl = repository.value;
    changed();
  };
  root.addEventListener("change", syncSettings, { signal });
  repository.addEventListener("input", syncSettings, { signal });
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
    if (!disposed) applyHealthBadge(root, guide, health, userToggledGuide || guide.contains(document.activeElement));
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
  const controller = createFetchController(window, config, () => health.check(), () => health.invalidate(), () => context);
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
    const session = openSettingsPopup(context, settings, health.value(), save, () => health.check(true), () => {
      finished = true;
      popup = null;
    });
    if (!finished) popup = session;
    if (popup && !health.value().ready) void health.check();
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
