/* Acsus-Google-Thinking | AGPL-3.0-or-later */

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

// src/shared/json.ts
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function stringValue(value, fallback = "") {
  return typeof value === "string" ? value : fallback;
}
function numberValue(value, fallback) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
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
var VERSION = true ? "0.1.5" : "0.1.5";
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

// src/server/host-adapter.ts
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// src/server/additional-parameters.ts
var UNSAFE_KEYS = /* @__PURE__ */ new Set(["__proto__", "constructor", "prototype"]);
var RESERVED_HEADERS = /^(authorization|proxy-authorization|x-api-key|api-key|x-goog-api-key|cookie|set-cookie|host|content-length)$/i;
function isPlainObject(value) {
  if (!isObject(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
function parseYamlSafe(input, parseYaml) {
  if (typeof input !== "string" || !input.trim()) return void 0;
  try {
    return parseYaml(input);
  } catch {
    return void 0;
  }
}
function collectPlainObjects(parsed) {
  if (isPlainObject(parsed)) return [parsed];
  if (Array.isArray(parsed)) return parsed.filter(isPlainObject);
  return [];
}
function deepMerge(target, source) {
  for (const [key, value] of Object.entries(source)) {
    if (UNSAFE_KEYS.has(key)) continue;
    const existing = target[key];
    if (isPlainObject(existing) && isPlainObject(value)) {
      deepMerge(existing, value);
    } else if (isPlainObject(value)) {
      const copy = {};
      deepMerge(copy, value);
      target[key] = copy;
    } else {
      target[key] = structuredClone(value);
    }
  }
}
function extractExcludePaths(parsed) {
  if (typeof parsed === "string") return parsed.trim() ? [parsed.trim()] : [];
  if (Array.isArray(parsed)) {
    return parsed.filter((item) => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
  }
  if (isPlainObject(parsed)) return Object.keys(parsed);
  return [];
}
function deletePath(target, path2) {
  if (!path2) return;
  if (!UNSAFE_KEYS.has(path2) && Object.hasOwn(target, path2)) {
    delete target[path2];
    return;
  }
  const segments = path2.split(".");
  if (segments.some((segment) => !segment || UNSAFE_KEYS.has(segment))) return;
  let cursor = target;
  for (let index = 0; index < segments.length - 1; index++) {
    const key = segments[index];
    if (isPlainObject(cursor)) {
      if (!Object.hasOwn(cursor, key)) return;
      cursor = cursor[key];
    } else if (Array.isArray(cursor) && /^\d+$/.test(key)) {
      const itemIndex = Number(key);
      if (itemIndex < 0 || itemIndex >= cursor.length) return;
      cursor = cursor[itemIndex];
    } else {
      return;
    }
  }
  const last = segments[segments.length - 1];
  if (isPlainObject(cursor)) {
    if (Object.hasOwn(cursor, last)) delete cursor[last];
  } else if (Array.isArray(cursor) && /^\d+$/.test(last)) {
    const itemIndex = Number(last);
    if (itemIndex >= 0 && itemIndex < cursor.length) cursor.splice(itemIndex, 1);
  }
}
function createNativeAdditionalParameters(module) {
  const getParams = module.getAdditionalParameters;
  const applyBodyParams = module.applyAdditionalBodyParameters;
  const getHeaders = module.getAdditionalHeaders;
  if (typeof getParams !== "function" || typeof applyBodyParams !== "function" || typeof getHeaders !== "function") {
    return null;
  }
  const readParams = getParams;
  const applyParams = applyBodyParams;
  const readHeaders = getHeaders;
  return {
    applyBody(body, requestBody) {
      const applied = applyParams(body, readParams(requestBody));
      return isObject(applied) ? applied : body;
    },
    headers(requestBody) {
      const raw = readHeaders(readParams(requestBody));
      const result = {};
      if (isObject(raw)) {
        for (const [key, value] of Object.entries(raw)) {
          if (typeof value === "string") result[key] = value;
        }
      }
      return result;
    }
  };
}
function createFallbackAdditionalParameters(parseYaml) {
  return {
    applyBody(body, requestBody) {
      const raw = isObject(requestBody.additional_parameters) ? requestBody.additional_parameters : {};
      for (const entry of collectPlainObjects(parseYamlSafe(raw.include_body, parseYaml))) {
        deepMerge(body, entry);
      }
      for (const path2 of extractExcludePaths(parseYamlSafe(raw.exclude_body, parseYaml))) {
        deletePath(body, path2);
      }
      return body;
    },
    headers(requestBody) {
      const raw = isObject(requestBody.additional_parameters) ? requestBody.additional_parameters : {};
      const result = {};
      for (const entry of collectPlainObjects(parseYamlSafe(raw.include_headers, parseYaml))) {
        for (const [key, value] of Object.entries(entry)) {
          const name = key.trim();
          if (!name || UNSAFE_KEYS.has(name) || RESERVED_HEADERS.test(name)) continue;
          if (value === null || value === void 0 || typeof value === "object") continue;
          result[name] = String(value);
        }
      }
      return result;
    }
  };
}

// src/server/host-adapter.ts
function callable(module, name) {
  if (typeof module[name] !== "function") throw new Error(`Host export unavailable: ${name}`);
  return module[name];
}
async function namespace(file) {
  const value = await import(pathToFileURL(file).href);
  if (!isObject(value)) throw new Error("Invalid host module");
  return value;
}
function objectArray(value) {
  if (!Array.isArray(value) || !value.every(isObject)) throw new Error("Invalid host constants");
  return value;
}
function findHostRoot(start = process.cwd()) {
  for (const candidate of [start, path.dirname(fileURLToPath(import.meta.url))]) {
    let current = path.resolve(candidate);
    for (let depth = 0; depth < 12; depth++) {
      if (existsSync(path.join(current, "src/prompt-converters.js")) && existsSync(path.join(current, "server.js"))) return current;
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  throw new Error("SillyTavern host directory not found");
}
async function loadAdditionalParameters(resolve, requireHost) {
  const nativePath = resolve("src/additional-parameters.js");
  if (existsSync(nativePath)) {
    const nativeApi = createNativeAdditionalParameters(await namespace(nativePath));
    if (nativeApi) return nativeApi;
  }
  const yamlModule = await namespace(requireHost.resolve("yaml"));
  const parseSource = typeof yamlModule.parse === "function" ? yamlModule : isObject(yamlModule.default) ? yamlModule.default : yamlModule;
  return createFallbackAdditionalParameters(callable(parseSource, "parse"));
}
async function loadHost(root = findHostRoot()) {
  const resolve = (relative) => path.join(root, relative);
  const requireHost = createRequire(resolve("package.json"));
  const [prompt, secrets, google, constants, util, transport, additionalParameters] = await Promise.all([
    namespace(resolve("src/prompt-converters.js")),
    namespace(resolve("src/endpoints/secrets.js")),
    namespace(resolve("src/endpoints/google.js")),
    namespace(resolve("src/constants.js")),
    namespace(resolve("src/util.js")),
    namespace(requireHost.resolve("node-fetch")),
    loadAdditionalParameters(resolve, requireHost)
  ]);
  const keys = secrets.SECRET_KEYS;
  if (!isObject(keys) || typeof keys.MAKERSUITE !== "string" || typeof keys.VERTEXAI_SERVICE_ACCOUNT !== "string") throw new Error("Invalid host secret contract");
  return {
    postProcessPrompt: callable(prompt, "postProcessPrompt"),
    convertGooglePrompt: callable(prompt, "convertGooglePrompt"),
    calculateGoogleBudgetTokens: callable(prompt, "calculateGoogleBudgetTokens"),
    getPromptNames: callable(prompt, "getPromptNames"),
    readSecret: callable(secrets, "readSecret"),
    getVertexAIAuth: callable(google, "getVertexAIAuth"),
    getProjectIdFromServiceAccount: callable(google, "getProjectIdFromServiceAccount"),
    getConfigValue: callable(util, "getConfigValue"),
    flattenSchema: callable(util, "flattenSchema"),
    secretKeys: { makersuite: keys.MAKERSUITE, vertexServiceAccount: keys.VERTEXAI_SERVICE_ACCOUNT },
    safety: objectArray(constants.GEMINI_SAFETY),
    vertexSafety: objectArray(constants.VERTEX_SAFETY),
    additionalParameters,
    fetch: callable(transport, "default")
  };
}

// src/server/errors.ts
var AgtError = class extends Error {
  constructor(status, code, message, retryable = false, thinkingUnsupported = false, signatureUnsupported = false, envelopeUnsupported = false) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.thinkingUnsupported = thinkingUnsupported;
    this.signatureUnsupported = signatureUnsupported;
    this.envelopeUnsupported = envelopeUnsupported;
    this.name = "AgtError";
  }
};
var GATEWAY = /* @__PURE__ */ new Set([502, 503, 504, 524]);
var BLOCKED = /\b(PROHIBITED_CONTENT|SAFETY|RECITATION|MAX_TOKENS)\b/;
var MESSAGES = {
  400: "Google \u62D2\u7EDD\u4E86\u8BF7\u6C42\u53C2\u6570\uFF0C\u8BF7\u68C0\u67E5\u6A21\u578B\u3001\u601D\u8003\u6863\u4F4D\u6216\u63D0\u793A\u8BCD\u8BBE\u7F6E\u3002",
  401: "Google \u9274\u6743\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u5F53\u524D\u8FDE\u63A5\u4F7F\u7528\u7684\u5BC6\u94A5\u3002",
  403: "Google \u62D2\u7EDD\u8BBF\u95EE\uFF0C\u8BF7\u68C0\u67E5\u8D26\u53F7\u6743\u9650\u6216\u5730\u533A\u9650\u5236\u3002",
  404: "Google \u672A\u627E\u5230\u8BE5\u6A21\u578B\u6216\u63A5\u53E3\uFF0C\u8BF7\u68C0\u67E5 Custom Models \u4E2D\u7684\u6A21\u578B\u540D\u3002",
  429: "Google \u8BF7\u6C42\u9650\u6D41\u6216\u989D\u5EA6\u4E0D\u8DB3\uFF0C\u8BF7\u7A0D\u540E\u624B\u52A8\u91CD\u8BD5\u3002",
  502: "\u4EE3\u7406\u8FD4\u56DE HTTP 502\uFF0C\u4E0A\u6E38\u7F51\u5173\u8FDE\u63A5\u5931\u8D25\u3002",
  503: "\u4E0A\u6E38\u670D\u52A1\u6682\u65F6\u4E0D\u53EF\u7528\uFF08HTTP 503\uFF09\u3002",
  504: "\u4EE3\u7406\u7B49\u5F85\u4E0A\u6E38\u54CD\u5E94\u8D85\u65F6\uFF08HTTP 504\uFF09\u3002",
  524: "Cloudflare 524 \u4EE3\u7406\u54CD\u5E94\u7B49\u5F85\u8D85\u65F6\u3002"
};
function upstreamError(status, text) {
  const reason = text.match(BLOCKED)?.[1];
  if (reason) return new AgtError(status >= 400 ? status : 422, reason, `Google \u7EC8\u6B62\u4E86\u751F\u6210\uFF08${reason}\uFF09\uFF0C\u6CA1\u6709\u81EA\u52A8\u91CD\u8BD5\u3002`);
  const parsed = parseObject(text);
  const nested = parsed && isObject(parsed.error) ? parsed.error : null;
  const hasSafety = Boolean(parsed?.promptFeedback && isObject(parsed.promptFeedback) && parsed.promptFeedback.blockReason);
  const parameterError = status === 400 && !hasSafety && !nested?.blockReason;
  const thinking = parameterError && /thinkingLevel|thinking_level|thinkingConfig|thinking_config/i.test(text);
  const signature = parameterError && /\b(?:thoughtSignature|thought_signature)\b/i.test(text);
  const envelope = parameterError && /(?:HARM_CATEGORY_JAILBREAK|enableEnhancedCivicAnswers|enable_enhanced_civic_answers|(?:unknown|invalid|unrecognized|unsupported|unexpected|extra)[^"'\n]{0,40}["'`\s.]store\b|["'.]store["'])/i.test(text);
  const code = signature ? "SIGNATURE_UNSUPPORTED" : thinking ? "THINKING_UNSUPPORTED" : envelope ? "ENVELOPE_UNSUPPORTED" : `UPSTREAM_HTTP_${status}`;
  const message = signature ? "\u8BE5\u6A21\u578B\u62D2\u7EDD\u4E86\u5386\u53F2\u601D\u8003\u7B7E\u540D\uFF1B\u81EA\u52A8\u79FB\u9664\u673A\u4F1A\u5DF2\u7528\u5B8C\u6216\u8BF7\u6C42\u6CA1\u6709\u53EF\u79FB\u9664\u7684\u7B7E\u540D\u3002" : thinking ? "\u8BE5\u6A21\u578B\u62D2\u7EDD\u4E86\u601D\u8003\u6863\u4F4D\uFF1B\u81EA\u52A8\u964D\u7EA7\u673A\u4F1A\u5DF2\u7528\u5B8C\u6216\u6CA1\u6709\u53EF\u964D\u7EA7\u6863\u4F4D\u3002" : envelope ? "\u4E0A\u6E38\u62D2\u7EDD\u4E86\u6269\u5C55\u8FC7\u6EE4\u6216\u9690\u79C1\u53C2\u6570\uFF1B\u81EA\u52A8\u5265\u79BB\u673A\u4F1A\u5DF2\u7528\u5B8C\u6216\u8BF7\u6C42\u672A\u643A\u5E26\u76F8\u5173\u5B57\u6BB5\u3002" : MESSAGES[status] ?? `Google \u8BF7\u6C42\u5931\u8D25\uFF08HTTP ${status}\uFF09\u3002`;
  return new AgtError(
    status >= 400 ? status : 502,
    code,
    message,
    GATEWAY.has(status) && !hasSafety && !nested?.blockReason,
    thinking,
    signature,
    envelope
  );
}
function isConnectionReset(error, depth = 0) {
  if (depth > 3 || !isObject(error)) return false;
  if (typeof error.code === "string" && ["ECONNRESET", "EPIPE", "ERR_STREAM_PREMATURE_CLOSE", "UND_ERR_SOCKET"].includes(error.code)) return true;
  return isConnectionReset(error.cause, depth + 1);
}
function publicError(error, attempts = 1, downgrades = 0, signatureFallbacks = 0, envelopeFallbacks = 0) {
  return {
    error: { message: error.message, code: error.code, attempts, downgrades, signatureFallbacks, envelopeFallbacks },
    message: error.message
  };
}

// src/shared/model-policy.ts
var NON_TEXT = /(?:-image|imagen|-tts|embedding|aqa|learnlm|gemma)/i;
var TEXT_REASONING = /^(?:gemini-2\.5-(?:flash|pro)|gemini-helium(?:-|$)|gemini-(?:[3-9]|\d{2,}))/i;
var GEMINI_4_OR_HIGHER = /^(?:gemini-helium(?:-|$)|gemini-(?:[4-9]|\d{2,}))/i;
var XHIGH_THINKING = /^(?:gemini-helium(?:-|$)|gemini-4-(?:neon|hydrogen|helium)(?:-|$))/i;
var NO_MINIMAL_THINKING = /^(?:gemini-4(?:$|-(?!helium(?:-|$)))|gemini-3\.[78]-flash)/i;
var NO_SAMPLING_PARAMS = /^(?:gemini-helium(?:-|$)|gemini-4(?:-|$)|gemini-3\.[678]-flash|gemini-3\.5-flash-lite)/i;
var UPPER_LEVELS = {
  minimal: "MINIMAL",
  low: "LOW",
  medium: "MEDIUM",
  high: "HIGH",
  xhigh: "XHIGH"
};
function isGemini4OrHigher(model) {
  return GEMINI_4_OR_HIGHER.test(model);
}
function supportsXHighThinking(model) {
  return XHIGH_THINKING.test(model);
}
function disablesMinimalThinking(model) {
  return NO_MINIMAL_THINKING.test(model);
}
function disablesSamplingParams(model) {
  return NO_SAMPLING_PARAMS.test(model);
}
function acceptsModel(model, controls) {
  if (NON_TEXT.test(model)) return false;
  if (controls.exclusions.some((word) => word && model.toLowerCase().includes(word.toLowerCase()))) return false;
  return controls.forceAllModels || TEXT_REASONING.test(model);
}
function resolveThinkingLevel(model, effort) {
  let level = null;
  if (effort === "min") level = disablesMinimalThinking(model) ? "low" : "minimal";
  else if (effort === "low") level = "low";
  else if (effort === "medium") level = "medium";
  else if (effort === "high") level = "high";
  else if (effort === "max") level = supportsXHighThinking(model) ? "xhigh" : "high";
  if (!level) return null;
  return isGemini4OrHigher(model) ? UPPER_LEVELS[level] : level;
}
function createThinkingConfig(model, effort, include, maxTokens, budget, vertex = false) {
  const config = { includeThoughts: include };
  if (/^gemini-2\.5-/i.test(model)) {
    const value = budget(maxTokens, typeof effort === "string" && effort ? effort : "auto", model);
    if (typeof value === "number" && Number.isInteger(value)) config.thinkingBudget = value;
    if (vertex && value === 0) config.includeThoughts = false;
  } else if (typeof effort === "string") {
    const level = resolveThinkingLevel(model, effort);
    if (level) config.thinkingLevel = level;
  }
  return config;
}
function downgradeThinking(config) {
  if (!config.thinkingLevel) return null;
  const upper = config.thinkingLevel === config.thinkingLevel.toUpperCase();
  switch (config.thinkingLevel.toLowerCase()) {
    case "xhigh":
      return { includeThoughts: config.includeThoughts, thinkingLevel: upper ? "HIGH" : "high" };
    case "minimal":
      return { includeThoughts: config.includeThoughts, thinkingLevel: upper ? "LOW" : "low" };
    case "low":
    case "medium":
    case "high":
      return { includeThoughts: config.includeThoughts };
    default:
      return null;
  }
}

// src/server/tools.ts
function buildTools(request) {
  const declarations = [];
  const custom = [];
  for (const tool of Array.isArray(request.tools) ? request.tools : []) {
    if (!isObject(tool)) continue;
    if (tool.type === "function" && isObject(tool.function)) {
      const fn2 = structuredClone(tool.function);
      if (isObject(fn2.parameters)) {
        delete fn2.parameters.$schema;
        if (isObject(fn2.parameters.properties) && Object.keys(fn2.parameters.properties).length === 0) {
          delete fn2.parameters;
        }
      }
      declarations.push(fn2);
    } else if (typeof tool.type === "string" && tool[tool.type]) {
      custom.push({ [tool.type]: tool[tool.type] });
    }
  }
  const tools = declarations.length ? [{ function_declarations: declarations }] : custom;
  const noSearch = [
    "gemini-2.0-flash-lite",
    "gemini-2.0-flash-lite-001",
    "gemini-2.0-flash-lite-preview-02-05",
    "gemini-robotics-er-1.5-preview"
  ];
  if (request.enable_web_search && !declarations.length && !noSearch.includes(request.model) && !/gemma-3|learnlm/.test(request.model)) tools.push({ google_search: {} });
  if (!tools.length) return {};
  const result = { tools };
  const choices = { none: "NONE", required: "ANY", auto: "AUTO" };
  const choice = request.tool_choice;
  const fn = isObject(choice) && isObject(choice.function) ? choice.function : {};
  const name = stringValue(fn.name);
  const config = typeof choice === "string" && choices[choice] ? { mode: choices[choice] } : name ? { mode: "ANY", allowedFunctionNames: [name] } : null;
  if (config) result.toolConfig = { functionCallingConfig: config };
  return result;
}

// src/server/signatures.ts
function applyThoughtSignatures(parts, message, requireToolSignature) {
  for (const part of parts) {
    if (part.functionCall) {
      if (requireToolSignature && !part.thoughtSignature) part.thoughtSignature = "skip_thought_signature_validator";
      continue;
    }
    if (typeof part.text === "string") {
      if (typeof message.signature === "string" && message.signature) part.thoughtSignature = message.signature;
      else delete part.thoughtSignature;
    }
  }
}
function removeEmptyText(parts) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i];
    if (isObject(part) && part.text === "" && Object.keys(part).every((key) => key === "text" || key === "thoughtSignature")) {
      parts.splice(i, 1);
    }
  }
}
function textSignature(part) {
  if (part.functionCall || typeof part.text !== "string" || !part.text) return;
  return typeof part.thoughtSignature === "string" ? part.thoughtSignature : void 0;
}
function activeBlockSize(contents, depth) {
  let signedCount = 0;
  for (const content of contents) {
    if (content.role !== "model" || !Array.isArray(content.parts)) continue;
    if (content.parts.some((part) => isObject(part) && textSignature(part))) signedCount++;
  }
  if (!signedCount) return 0;
  const keepStart = Math.floor((signedCount - 1) / depth) * depth;
  return signedCount - keepStart;
}
function limitSignatureReplay(contents, depth = DEFAULT_SIGNATURE_REPLAY_DEPTH, observeFloor, mode = "sliding") {
  let remaining = mode === "chunked" && depth > 0 ? activeBlockSize(contents, depth) : depth;
  for (let index = contents.length - 1; index >= 0; index--) {
    const content = contents[index];
    if (!Array.isArray(content.parts)) continue;
    const signatures = /* @__PURE__ */ new Set();
    let hasEmptyText = false;
    for (const part of content.parts) {
      if (!isObject(part)) continue;
      if (!part.functionCall && part.text === "") {
        if (content.role === "model" || Object.hasOwn(part, "thoughtSignature")) hasEmptyText = true;
        continue;
      }
      const signature = textSignature(part);
      if (!signature) continue;
      if (content.role === "model") signatures.add(signature);
      if (remaining === 0 || content.role !== "model" && depth !== -1) delete part.thoughtSignature;
    }
    if (hasEmptyText) removeEmptyText(content.parts);
    if (!content.parts.length) contents.splice(index, 1);
    if (!signatures.size) continue;
    observeFloor?.(signatures, remaining !== 0);
    if (remaining > 0) remaining--;
  }
}
function stripThoughtSignatures(body) {
  let changed = false;
  const contents = Array.isArray(body.contents) ? body.contents : [];
  for (let index = contents.length - 1; index >= 0; index--) {
    const content = contents[index];
    if (!isObject(content) || !Array.isArray(content.parts)) continue;
    if (!stripParts(content.parts)) continue;
    changed = true;
    if (!content.parts.length) contents.splice(index, 1);
  }
  const system = body.systemInstruction;
  if (isObject(system) && Array.isArray(system.parts) && stripParts(system.parts)) {
    changed = true;
    if (!system.parts.length) delete body.systemInstruction;
  }
  return changed;
}
function stripParts(parts) {
  let changed = false;
  for (const part of parts) {
    if (!isObject(part) || !Object.hasOwn(part, "thoughtSignature")) continue;
    delete part.thoughtSignature;
    changed = true;
  }
  if (changed) removeEmptyText(parts);
  return changed;
}

// src/server/google-history.ts
function preprocessGoogleHistory(request, host, names, replay) {
  const originals = replay ? [...request.messages] : [];
  const snapshots = originals.map((message) => structuredClone(message));
  const positions = new Map(originals.map((message, index) => [message, index]));
  if (request.custom_prompt_post_processing) {
    request.messages = host.postProcessPrompt(request.messages, stringValue(request.custom_prompt_post_processing), names);
  }
  const sources = /* @__PURE__ */ new Map();
  let end = originals.length;
  for (let index = request.messages.length - 1; replay && index >= 0; index--) {
    const message = request.messages[index];
    const start = positions.get(message);
    sources.set(message, start === void 0 ? [structuredClone(message)] : snapshots.slice(start, end));
    if (start !== void 0) end = start;
  }
  return sources;
}
function originalSegments(message, sources, request, host, names) {
  const originals = sources.get(message) ?? [];
  if (originals.length < 2 || Array.isArray(message.tool_calls) && message.tool_calls.length) return [message];
  return originals.map((original) => {
    const segment = structuredClone(original);
    if (request.custom_prompt_post_processing) {
      host.postProcessPrompt([segment], stringValue(request.custom_prompt_post_processing), names);
    }
    segment.role = "model";
    delete segment.tool_calls;
    delete segment.tool_call_id;
    return segment;
  });
}
function appendParts(target, incoming) {
  const separate = target.some((existing) => typeof existing.text === "string" && existing.text !== "");
  for (const part of incoming) {
    if (separate && part.text) target.push({ text: "\n\n" });
    target.push(part);
  }
}
function replayGoogleHistory(prompt, request, host, names, sources) {
  const native25 = /^gemini-2\.5-/i.test(request.model);
  const groups = [];
  for (const message of request.messages) {
    if (groups.at(-1)?.[0]?.role === message.role) groups.at(-1).push(message);
    else groups.push([message]);
  }
  if (groups.length !== prompt.contents.length) throw new AgtError(502, "HOST_HISTORY", "\u5BBF\u4E3B\u5386\u53F2\u6D88\u606F\u5206\u7EC4\u4E0D\u517C\u5BB9\uFF0C\u5DF2\u505C\u6B62\u7B7E\u540D\u56DE\u653E\u3002");
  groups.forEach((group, index) => {
    const content = prompt.contents[index];
    if (content.role !== group[0]?.role) throw new AgtError(502, "HOST_HISTORY", "\u5BBF\u4E3B\u5386\u53F2\u89D2\u8272\u4E0D\u5339\u914D\uFF0C\u5DF2\u505C\u6B62\u7B7E\u540D\u56DE\u653E\u3002");
    if (content.role !== "model") return;
    if (native25 && !group.some((message) => sources.get(message)?.some((source) => source.signature))) return;
    const parts = [];
    for (const message of group) {
      for (const original of originalSegments(message, sources, request, host, names)) {
        const segment = structuredClone(original);
        segment.role = "model";
        const converted = host.convertGooglePrompt([segment], request.model, false, names).contents[0]?.parts;
        if (!Array.isArray(converted) || !converted.every(isObject)) {
          throw new AgtError(502, "HOST_PARTS", "\u5BBF\u4E3B\u5386\u53F2\u5206\u6BB5\u683C\u5F0F\u4E0D\u517C\u5BB9\uFF0C\u5DF2\u505C\u6B62\u7B7E\u540D\u56DE\u653E\u3002");
        }
        applyThoughtSignatures(converted, segment, !native25);
        appendParts(parts, converted);
      }
    }
    content.parts = parts;
  });
}

// src/server/google-body.ts
var JAILBREAK_CATEGORY = "HARM_CATEGORY_JAILBREAK";
var CARBON_ARGON_MODEL = /^gemini-4-(?:carbon|argon)(?:-|$)/i;
function buildSafetySettings(host, source, controls) {
  const result = [];
  const seen = /* @__PURE__ */ new Set();
  const append = (item) => {
    const category = typeof item.category === "string" ? item.category : "";
    if (category && seen.has(category)) return;
    if (category) seen.add(category);
    result.push({ ...item });
  };
  if (controls.safetyBaseOff) {
    for (const item of host.safety) append(item);
    if (source === "vertexai") {
      for (const item of host.vertexSafety) {
        if (item.category !== JAILBREAK_CATEGORY) append(item);
      }
    }
  }
  if (controls.safetyJailbreakOff) append({ category: JAILBREAK_CATEGORY, threshold: "OFF" });
  return result;
}
function stripSafetyEnvelope(body) {
  let changed = false;
  if (Array.isArray(body.safetySettings)) {
    const filtered = body.safetySettings.filter((item) => !(isObject(item) && item.category === JAILBREAK_CATEGORY));
    if (filtered.length !== body.safetySettings.length) {
      if (filtered.length) body.safetySettings = filtered;
      else delete body.safetySettings;
      changed = true;
    }
  }
  if (isObject(body.generationConfig) && Object.hasOwn(body.generationConfig, "enableEnhancedCivicAnswers")) {
    delete body.generationConfig.enableEnhancedCivicAnswers;
    changed = true;
  }
  if (Object.hasOwn(body, "store")) {
    delete body.store;
    changed = true;
  }
  return changed;
}
function buildGenerationConfig(request, schema, host, controls, supported) {
  const generation = {
    stopSequences: request.stop,
    candidateCount: 1,
    maxOutputTokens: request.max_tokens,
    temperature: request.temperature,
    topP: request.top_p,
    topK: request.top_k || void 0,
    responseMimeType: request.responseMimeType ?? (request.json_schema ? "application/json" : void 0),
    responseSchema: request.responseSchema ?? schema.value,
    seed: request.seed
  };
  if (!Array.isArray(request.stop) || !request.stop.length) delete generation.stopSequences;
  if (disablesSamplingParams(request.model)) {
    for (const key of ["temperature", "topP", "topK", "candidateCount"]) delete generation[key];
  }
  if (CARBON_ARGON_MODEL.test(request.model) && typeof generation.maxOutputTokens === "number") {
    const maxLimit = Boolean(request.stream) ? 65536 : 32768;
    if (generation.maxOutputTokens > maxLimit) generation.maxOutputTokens = maxLimit;
  }
  if (supported) {
    generation.thinkingConfig = createThinkingConfig(
      request.model,
      request.reasoning_effort,
      Boolean(request.include_reasoning),
      numberValue(request.max_tokens, 0),
      host.calculateGoogleBudgetTokens,
      request.chat_completion_source === "vertexai"
    );
  }
  if (controls.disableCivicAnswers) generation.enableEnhancedCivicAnswers = false;
  return generation;
}
function buildGoogleBody(input, host, controls, observeFloor) {
  const request = structuredClone(input.body);
  delete request._agt;
  const wrapper = { ...input, body: request };
  const names = host.getPromptNames(wrapper);
  const supported = acceptsModel(request.model, controls);
  const sources = preprocessGoogleHistory(request, host, names, supported);
  const schema = isObject(request.json_schema) ? request.json_schema : {};
  if (schema.value) schema.value = host.flattenSchema(schema.value, request.chat_completion_source);
  const system = Boolean(request.use_sysprompt) && !/gemma-3/.test(request.model);
  const prompt = host.convertGooglePrompt(request.messages, request.model, system, names);
  if (supported) {
    replayGoogleHistory(prompt, request, host, names, sources);
    const enabled = host.getConfigValue("gemini.thoughtSignatures", true, "boolean");
    limitSignatureReplay(prompt.contents, enabled ? controls.signatureReplayDepth : 0, observeFloor, controls.signatureReplayMode);
  }
  const generation = buildGenerationConfig(request, schema, host, controls, supported);
  const safetySettings = buildSafetySettings(host, request.chat_completion_source, controls);
  const body = {
    contents: prompt.contents,
    ...safetySettings.length ? { safetySettings } : {},
    generationConfig: generation,
    ...buildTools(request)
  };
  if (system && prompt.system_instruction.parts.length) body.systemInstruction = prompt.system_instruction;
  if (controls.disableUpstreamStore) body.store = false;
  return host.additionalParameters ? host.additionalParameters.applyBody(body, request) : body;
}

// src/server/google-endpoint.ts
function baseUrl(value, fallback) {
  const url = new URL(stringValue(value) || fallback);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new AgtError(400, "INVALID_PROXY", "\u4EE3\u7406\u5730\u5740\u5FC5\u987B\u662F HTTP \u6216 HTTPS \u5730\u5740\uFF0C\u4E14\u4E0D\u80FD\u628A\u9274\u6743\u5199\u8FDB\u5730\u5740\u3002");
  }
  return url.toString().replace(/\/$/, "");
}
async function vertexEndpoint(request, host, model, action, stream) {
  const input = request.body;
  const auth = await host.getVertexAIAuth(request);
  const region = stringValue(input.vertexai_region, "us-central1") || "us-central1";
  const suffix = stream ? "?alt=sse" : "";
  if (auth.authType === "proxy") {
    return {
      url: `${baseUrl(input.reverse_proxy, "https://us-central1-aiplatform.googleapis.com")}/v1/publishers/google/models/${model}:${action}${suffix}`,
      headers: { Authorization: auth.authHeader }
    };
  }
  if (auth.authType === "express") {
    const key = encodeURIComponent(auth.authHeader.replace(/^Bearer /, ""));
    const project2 = stringValue(input.vertexai_express_project_id);
    const base2 = region === "global" ? "https://aiplatform.googleapis.com" : `https://${region}-aiplatform.googleapis.com`;
    const prefix = project2 ? `https://aiplatform.googleapis.com/v1/projects/${encodeURIComponent(project2)}/locations/${encodeURIComponent(region)}` : `${base2}/v1`;
    return { url: `${prefix}/publishers/google/models/${model}:${action}?key=${key}${stream ? "&alt=sse" : ""}`, headers: {} };
  }
  if (auth.authType !== "full") throw new AgtError(400, "VERTEX_AUTH", "\u5BBF\u4E3B\u8FD4\u56DE\u4E86\u4E0D\u652F\u6301\u7684 Vertex AI \u9274\u6743\u65B9\u5F0F\u3002");
  const account = host.readSecret(request.user.directories, host.secretKeys.vertexServiceAccount, input.secret_id);
  if (!account) throw new AgtError(400, "VERTEX_AUTH", "\u8BF7\u5148\u5728\u9152\u9986\u4E2D\u4FDD\u5B58 Vertex AI \u670D\u52A1\u8D26\u53F7\u3002");
  const parsed = JSON.parse(account);
  const project = host.getProjectIdFromServiceAccount(parsed);
  const base = region === "global" ? "https://aiplatform.googleapis.com" : `https://${region}-aiplatform.googleapis.com`;
  return {
    url: `${base}/v1/projects/${encodeURIComponent(project)}/locations/${encodeURIComponent(region)}/publishers/google/models/${model}:${action}${suffix}`,
    headers: { Authorization: auth.authHeader }
  };
}
async function buildUpstreamPlan(request, host, controls, observeFloor) {
  const input = request.body;
  const stream = Boolean(input.stream);
  const action = stream ? "streamGenerateContent" : "generateContent";
  const model = encodeURIComponent(input.model);
  const body = buildGoogleBody(request, host, controls, observeFloor);
  let endpoint;
  if (input.chat_completion_source === "vertexai") {
    endpoint = await vertexEndpoint(request, host, model, action, stream);
  } else {
    const key = input.reverse_proxy ? stringValue(input.proxy_password) : host.readSecret(request.user.directories, host.secretKeys.makersuite, input.secret_id);
    if (!key && !input.reverse_proxy) throw new AgtError(400, "MISSING_KEY", "\u8BF7\u5148\u5728\u9152\u9986\u4E2D\u4FDD\u5B58 Google AI Studio \u5BC6\u94A5\u3002");
    const version = String(host.getConfigValue("gemini.apiVersion", "v1beta"));
    endpoint = { url: `${baseUrl(input.reverse_proxy, "https://generativelanguage.googleapis.com")}/${version}/models/${model}:${action}?key=${encodeURIComponent(key ?? "")}${stream ? "&alt=sse" : ""}`, headers: {} };
  }
  const extraHeaders = host.additionalParameters ? host.additionalParameters.headers(input) : {};
  return { ...endpoint, headers: { "Content-Type": "application/json", ...endpoint.headers, ...extraHeaders }, body, stream };
}

// src/server/generate.ts
import { setTimeout as delay } from "node:timers/promises";
import { inspect } from "node:util";

// src/server/transfer.ts
import { once } from "node:events";

// src/server/response-usage.ts
import { createHash } from "node:crypto";
var MAX_FINGERPRINTS = 128;
function signatureFingerprint(signature) {
  return createHash("sha256").update(signature, "utf8").digest("hex");
}
function count(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function collectResponseUsage(data, usage) {
  for (const metadata of [data.usage_metadata, data.usageMetadata]) {
    if (!isObject(metadata)) continue;
    const prompt = count(metadata.promptTokenCount) ?? count(metadata.prompt_token_count);
    const cached = count(metadata.cachedContentTokenCount) ?? count(metadata.cached_content_token_count);
    usage.promptTokenCount = prompt ?? usage.promptTokenCount;
    if (cached !== null) usage.cachedTokenCount = cached;
    else if (prompt !== null) usage.cachedTokenCount ??= 0;
    usage.candidatesTokenCount = count(metadata.candidatesTokenCount) ?? count(metadata.candidates_token_count) ?? usage.candidatesTokenCount;
    usage.thoughtsTokenCount = count(metadata.thoughtsTokenCount) ?? count(metadata.thoughts_token_count) ?? usage.thoughtsTokenCount;
  }
  if (!Array.isArray(data.candidates) || usage.fingerprints.size >= MAX_FINGERPRINTS) return;
  for (const candidate of data.candidates) {
    if (!isObject(candidate) || !isObject(candidate.content) || !Array.isArray(candidate.content.parts)) continue;
    for (const part of candidate.content.parts) {
      if (!isObject(part)) continue;
      const signature = part.thoughtSignature ?? part.thought_signature;
      if (typeof signature !== "string" || !signature.trim() || signature === "skip_thought_signature_validator") continue;
      usage.fingerprints.add(signatureFingerprint(signature));
      if (usage.fingerprints.size >= MAX_FINGERPRINTS) return;
    }
  }
}
function finishResponseUsage(usage) {
  if (usage.promptTokenCount === null) usage.cachedTokenCount = null;
  return usage;
}

// src/server/sse.ts
async function* splitSseFrames(body) {
  const decoder = new TextDecoder();
  let pending = "";
  for await (const chunk of body) {
    if (!(chunk instanceof Uint8Array) && typeof chunk !== "string") throw new AgtError(502, "BAD_STREAM", "\u4E0A\u6E38\u6D41\u6570\u636E\u683C\u5F0F\u5F02\u5E38\u3002");
    pending += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
    if (pending.length > 4 * 1024 * 1024) throw new AgtError(502, "OVERSIZED_EVENT", "\u4E0A\u6E38\u5355\u4E2A\u6D41\u5F0F\u4E8B\u4EF6\u8FC7\u5927\uFF0C\u5DF2\u505C\u6B62\u63A5\u6536\u3002");
    let match;
    while (match = /\r\n\r\n|\n\n|\r\r/.exec(pending)) {
      const end = match.index + match[0].length;
      yield pending.slice(0, end);
      pending = pending.slice(end);
    }
  }
  pending += decoder.decode();
  if (pending.trim()) throw new AgtError(502, "INCOMPLETE_EVENT", "\u4E0A\u6E38\u8FDE\u63A5\u7ED3\u675F\u65F6\uFF0C\u6D41\u5F0F\u4E8B\u4EF6\u4E0D\u5B8C\u6574\u3002");
}
function inspectGoogleEvent(frame, state) {
  const lines = frame.split(/\r\n|\n|\r/).filter((line) => line.startsWith("data:"));
  if (!lines.length) return state.sawCandidate;
  const raw = lines.map((line) => line.slice(5).replace(/^ /, "")).join("\n");
  if (raw === "[DONE]") {
    finishGoogleStream(state);
    return true;
  }
  const data = parseObject(raw);
  if (!data) throw new AgtError(502, "BAD_STREAM", "\u4E0A\u6E38\u8FD4\u56DE\u4E86\u65E0\u6CD5\u89E3\u6790\u7684\u6D41\u5F0F\u6570\u636E\u683C\u5F0F\u3002");
  return inspectGooglePayload(data, state, raw);
}
function inspectGooglePayload(data, state, raw) {
  if (data.error) {
    const source = upstreamError(502, raw ?? JSON.stringify(data));
    throw new AgtError(source.status, source.code, source.message);
  }
  if (isObject(data.promptFeedback) && data.promptFeedback.blockReason) {
    throw new AgtError(422, "PROMPT_BLOCKED", "Google \u62E6\u622A\u4E86\u8F93\u5165\u5185\u5BB9\uFF08promptFeedback.blockReason\uFF09\uFF0C\u6CA1\u6709\u81EA\u52A8\u91CD\u8BD5\u3002");
  }
  collectResponseUsage(data, state.usage);
  if (!Array.isArray(data.candidates)) return state.sawCandidate;
  if (!data.candidates.length) return state.sawCandidate;
  const first = data.candidates[0];
  if (!isObject(first)) throw new AgtError(502, "BAD_CANDIDATE", "Google \u8FD4\u56DE\u7684\u5019\u9009\u6570\u636E\u683C\u5F0F\u5F02\u5E38\u3002");
  state.sawCandidate = true;
  const content = isObject(first.content) ? first.content : {};
  const parts = Array.isArray(content.parts) ? content.parts : [];
  state.usable ||= parts.some((part) => isObject(part) && !part.thought && (typeof part.text === "string" && part.text.length > 0 || part.functionCall || part.inlineData));
  const reason = typeof first.finishReason === "string" ? first.finishReason : "";
  if (["PROHIBITED_CONTENT", "SAFETY", "RECITATION", "MALFORMED_FUNCTION_CALL"].includes(reason)) {
    throw new AgtError(422, reason, `Google \u7EC8\u6B62\u4E86\u751F\u6210\uFF08${reason}\uFF09\uFF0C\u6CA1\u6709\u81EA\u52A8\u91CD\u8BD5\u3002`);
  }
  if (reason) {
    state.terminal = true;
    if (!state.usable) throw new AgtError(422, reason, `Google \u5DF2\u7ED3\u675F\u751F\u6210\uFF08${reason}\uFF09\uFF0C\u4F46\u6CA1\u6709\u56DE\u590D\u6B63\u6587\u6216\u5DE5\u5177\u8C03\u7528\u3002`);
  }
  return true;
}
function finishGoogleStream(state) {
  if (!state.sawCandidate || !state.usable) throw new AgtError(422, "EMPTY_RESPONSE", "Google \u672A\u8FD4\u56DE\u56DE\u590D\u6B63\u6587\u6216\u5DE5\u5177\u8C03\u7528\u3002");
  if (!state.terminal) throw new AgtError(502, "INCOMPLETE_STREAM", "\u4E0A\u6E38\u8FDE\u63A5\u63D0\u524D\u7ED3\u675F\uFF0C\u56DE\u590D\u53EF\u80FD\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u624B\u52A8\u91CD\u8BD5\u3002");
}

// src/server/stream-state.ts
function createStreamState() {
  return {
    sawCandidate: false,
    usable: false,
    terminal: false,
    usage: {
      promptTokenCount: null,
      cachedTokenCount: null,
      candidatesTokenCount: null,
      thoughtsTokenCount: null,
      fingerprints: /* @__PURE__ */ new Set()
    }
  };
}

// src/server/transfer.ts
async function readLimitedText(body, limit = 16 * 1024 * 1024) {
  if (!body) return "";
  const decoder = new TextDecoder();
  let result = "";
  let size = 0;
  for await (const chunk of body) {
    const bytes = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    if (!(bytes instanceof Uint8Array)) throw new AgtError(502, "BAD_RESPONSE", "\u4E0A\u6E38\u8FD4\u56DE\u4E86\u5F02\u5E38\u7684\u6570\u636E\u683C\u5F0F\u3002");
    size += bytes.byteLength;
    result += decoder.decode(bytes, { stream: true });
    if (size > limit) {
      body.destroy();
      return result.slice(0, limit);
    }
  }
  return result + decoder.decode();
}
function flush(response) {
  if ("flush" in response && typeof response.flush === "function") response.flush();
}
async function transferStream(upstream, response, signal) {
  if (!upstream.body) throw new AgtError(502, "EMPTY_STREAM", "\u4E0A\u6E38\u6CA1\u6709\u8FD4\u56DE\u6D41\u5F0F\u6570\u636E\u3002");
  const state = createStreamState();
  for await (const frame of splitSseFrames(upstream.body)) {
    signal.throwIfAborted();
    if (!inspectGoogleEvent(frame, state)) continue;
    if (!response.headersSent) {
      response.status(200);
      response.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("X-Accel-Buffering", "no");
    }
    const drained = response.write(frame);
    flush(response);
    if (!drained) await once(response, "drain", { signal });
  }
  signal.throwIfAborted();
  finishGoogleStream(state);
  response.end();
  return finishResponseUsage(state.usage);
}
async function transferJson(upstream, response) {
  const raw = await readLimitedText(upstream.body);
  const data = parseObject(raw);
  if (!data) throw new AgtError(502, "BAD_JSON", "\u4E0A\u6E38\u8FD4\u56DE\u4E86\u65E0\u6CD5\u89E3\u6790\u7684 JSON\uFF0C\u5DF2\u963B\u6B62\u9519\u8BEF\u9875\u9762\u8FDB\u5165\u804A\u5929\u3002");
  const state = createStreamState();
  inspectGooglePayload(data, state);
  if (!state.usable) throw new AgtError(422, "EMPTY_RESPONSE", "Google \u6CA1\u6709\u8FD4\u56DE\u56DE\u590D\u6B63\u6587\u6216\u5DE5\u5177\u8C03\u7528\u3002");
  const first = Array.isArray(data.candidates) ? data.candidates[0] : null;
  const content = isObject(first) ? first.content ?? first.output : null;
  const parts = isObject(content) && Array.isArray(content.parts) ? content.parts : [];
  const text = parts.filter(isObject).filter((part) => !part.thought).map((part) => typeof part.text === "string" ? part.text : "").join("\n\n");
  const usage = finishResponseUsage(state.usage);
  if (usage.promptTokenCount !== null) {
    response.setHeader("X-AGT-Usage", JSON.stringify({
      promptTokens: usage.promptTokenCount,
      cachedTokens: usage.cachedTokenCount ?? 0,
      thoughtsTokens: usage.thoughtsTokenCount,
      candidatesTokens: usage.candidatesTokenCount
    }));
  }
  response.status(200).json({ choices: [{ message: { content: text } }], responseContent: content });
  return usage;
}

// src/server/generate.ts
var THINKING_LEVELS = /* @__PURE__ */ new Set(["minimal", "low", "medium", "high", "xhigh"]);
function downgrade(plan) {
  const generation = plan.body.generationConfig;
  if (!isObject(generation) || !isObject(generation.thinkingConfig)) return false;
  const current = generation.thinkingConfig;
  if (typeof current.includeThoughts !== "boolean" || typeof current.thinkingLevel !== "string" || !THINKING_LEVELS.has(current.thinkingLevel.toLowerCase())) return false;
  const replacement = downgradeThinking(current);
  if (!replacement) return false;
  generation.thinkingConfig = replacement;
  return true;
}
function formatRequestBody(body) {
  return inspect(body, {
    depth: null,
    maxArrayLength: null,
    maxStringLength: null,
    colors: Boolean(process.stdout?.isTTY)
  });
}
function reportFailure(response, error, attempts, downgrades, signatureFallbacks, envelopeFallbacks) {
  if (response.destroyed || response.writableEnded) return;
  const payload = publicError(error, attempts, downgrades, signatureFallbacks, envelopeFallbacks);
  if (!response.headersSent) response.status(error.status).json(payload);
  else response.end(`event: error
data: ${JSON.stringify(payload)}

`);
}
async function generate(plan, host, controls, response, signal, retryBaseMs = 1e3) {
  const logger = createLogger("transport", () => controls.log);
  let retries = 0;
  let downgrades = 0;
  let signatureFallbacks = 0;
  let envelopeFallbacks = 0;
  let attempts = 0;
  while (!signal.aborted) {
    let upstream = null;
    attempts++;
    try {
      if (controls.logRequestBody) console.log("[AGT] Google request:", formatRequestBody(plan.body));
      upstream = await host.fetch(plan.url, {
        method: "POST",
        headers: plan.headers,
        body: JSON.stringify(plan.body),
        signal,
        redirect: "error"
      });
      upstream.body?.on("error", () => {
      });
      signal.throwIfAborted();
      if (upstream.status !== 200) throw upstreamError(upstream.status, await readLimitedText(upstream.body, 65536));
      response.setHeader("X-AGT-Attempts", String(attempts));
      const usage = plan.stream ? await transferStream(upstream, response, signal) : await transferJson(upstream, response);
      logger.info("\u751F\u6210\u8F6C\u53D1\u5B8C\u6210\u3002", { attempts, retries, downgrades, signatureFallbacks, envelopeFallbacks });
      return { usage, stripped: signatureFallbacks > 0 };
    } catch (caught) {
      if (signal.aborted || response.destroyed) return;
      const error = caught instanceof AgtError ? caught : new AgtError(502, "UPSTREAM_CONNECTION", "\u4E0A\u6E38\u8FDE\u63A5\u4E2D\u65AD\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u6216\u7A0D\u540E\u624B\u52A8\u91CD\u8BD5\u3002", isConnectionReset(caught));
      if (!response.headersSent && error.thinkingUnsupported && !downgrades && downgrade(plan)) {
        downgrades++;
        logger.warn("\u4E0A\u6E38\u62D2\u7EDD\u601D\u8003\u6863\u4F4D\uFF0C\u964D\u7EA7\u4E00\u6B21\u540E\u91CD\u53D1\u3002", { attempts, downgrades });
        continue;
      }
      if (!response.headersSent && error.signatureUnsupported && !signatureFallbacks && stripThoughtSignatures(plan.body)) {
        signatureFallbacks++;
        logger.warn("\u4E0A\u6E38\u62D2\u7EDD\u5386\u53F2\u601D\u8003\u7B7E\u540D\uFF0C\u79FB\u9664\u5206\u6BB5\u7B7E\u540D\u540E\u91CD\u53D1\u4E00\u6B21\u3002", { attempts, signatureFallbacks });
        continue;
      }
      if (!response.headersSent && error.envelopeUnsupported && !envelopeFallbacks && stripSafetyEnvelope(plan.body)) {
        envelopeFallbacks++;
        logger.warn("\u4E0A\u6E38\u62D2\u7EDD\u6269\u5C55\u8FC7\u6EE4\u6216\u9690\u79C1\u53C2\u6570\uFF0C\u5265\u79BB\u5916\u5C42\u6269\u5C55\u5B57\u6BB5\u540E\u91CD\u53D1\u4E00\u6B21\u3002", { attempts, envelopeFallbacks });
        continue;
      }
      if (!response.headersSent && error.retryable && retries < controls.maxRetries) {
        retries++;
        logger.warn("\u9996\u4E2A\u4E8B\u4EF6\u5C1A\u672A\u53D1\u51FA\uFF0C\u6309\u8BBE\u7F6E\u91CD\u8BD5\u3002", { status: error.status, retries });
        upstream?.body?.destroy();
        try {
          await delay(retryBaseMs * 2 ** (retries - 1), void 0, { signal });
        } catch {
          return;
        }
        continue;
      }
      logger.warn("\u751F\u6210\u5931\u8D25\u3002", { status: error.status, attempts, retries, downgrades, signatureFallbacks, envelopeFallbacks });
      reportFailure(response, error, attempts, downgrades, signatureFallbacks, envelopeFallbacks);
      return;
    } finally {
      upstream?.body?.destroy();
    }
  }
}

// src/server/signature-stats.ts
function cache(map, key, value, limit) {
  map.delete(key);
  map.set(key, value);
  if (map.size > limit) map.delete(map.keys().next().value);
}
function emptyStats() {
  return {
    sentCount: 0,
    skippedCount: 0,
    sentThoughtTokens: 0,
    savedThoughtTokens: 0,
    sentUnknown: false,
    skippedUnknown: false,
    promptTokenCount: null,
    thoughtsTokenCount: null,
    cachedTokenCount: null,
    candidatesTokenCount: null
  };
}
function withoutReplay(stats) {
  return {
    ...emptyStats(),
    skippedCount: stats.sentCount + stats.skippedCount,
    savedThoughtTokens: stats.sentThoughtTokens + stats.savedThoughtTokens,
    skippedUnknown: stats.sentUnknown || stats.skippedUnknown
  };
}
function createSignatureStats(maxRecords = 512, maxUsers = 32) {
  const users = /* @__PURE__ */ new Map();
  function begin(root) {
    const stats = emptyStats();
    const records = root ? users.get(root)?.records : void 0;
    const accessed = /* @__PURE__ */ new Set();
    const observeFloor = (signatures, sent) => {
      if (sent) stats.sentCount++;
      else stats.skippedCount++;
      const measured = /* @__PURE__ */ new Set();
      for (const signature of signatures) {
        const key = signatureFingerprint(signature);
        const record = records?.get(key);
        if (!records || !record) {
          if (sent) stats.sentUnknown = true;
          else stats.skippedUnknown = true;
          continue;
        }
        accessed.add(key);
        measured.add(record);
      }
      for (const record of measured) {
        if (sent) stats.sentThoughtTokens += record.tokens;
        else stats.savedThoughtTokens += record.tokens;
      }
    };
    function complete(usage, stripped) {
      if (!root) return;
      const { promptTokenCount, cachedTokenCount, candidatesTokenCount, thoughtsTokenCount, fingerprints } = usage;
      const latest = {
        ...stripped ? withoutReplay(stats) : stats,
        promptTokenCount,
        thoughtsTokenCount,
        cachedTokenCount,
        candidatesTokenCount
      };
      const current = users.get(root)?.records ?? /* @__PURE__ */ new Map();
      for (const key of [...accessed].reverse()) {
        const hit = current.get(key);
        if (hit) cache(current, key, hit, maxRecords);
      }
      if (thoughtsTokenCount !== null) {
        const record = { tokens: thoughtsTokenCount };
        for (const key of fingerprints) cache(current, key, record, maxRecords);
      }
      cache(users, root, { records: current, latest }, maxUsers);
    }
    return { observeFloor, complete };
  }
  return { begin, latest: (root) => root ? users.get(root)?.latest : void 0 };
}

// src/server/routes.ts
var CONTROL_KEYS = /* @__PURE__ */ new Set([
  "forceAllModels",
  "exclusions",
  "maxRetries",
  "signatureReplayDepth",
  "signatureReplayMode",
  "logRequestBody",
  "safetyBaseOff",
  "safetyJailbreakOff",
  "disableCivicAnswers",
  "disableUpstreamStore",
  "log"
]);
var LOG_KEYS = /* @__PURE__ */ new Set(["enabled", "level", "modules"]);
function validLog(value) {
  return isObject(value) && Object.keys(value).every((key) => LOG_KEYS.has(key)) && (value.enabled === void 0 || typeof value.enabled === "boolean") && (value.level === void 0 || LOG_LEVELS.some((level) => level === value.level)) && (value.modules === void 0 || value.modules === "*" || Array.isArray(value.modules) && value.modules.length <= MAX_LOG_MODULES && value.modules.every((item) => typeof item === "string"));
}
function validControls(value) {
  return isObject(value) && Object.keys(value).every((key) => CONTROL_KEYS.has(key)) && (value.forceAllModels === void 0 || typeof value.forceAllModels === "boolean") && (value.logRequestBody === void 0 || typeof value.logRequestBody === "boolean") && (value.safetyBaseOff === void 0 || typeof value.safetyBaseOff === "boolean") && (value.safetyJailbreakOff === void 0 || typeof value.safetyJailbreakOff === "boolean") && (value.disableCivicAnswers === void 0 || typeof value.disableCivicAnswers === "boolean") && (value.disableUpstreamStore === void 0 || typeof value.disableUpstreamStore === "boolean") && (value.signatureReplayDepth === void 0 || validReplayDepth(value.signatureReplayDepth)) && (value.signatureReplayMode === void 0 || value.signatureReplayMode === "sliding" || value.signatureReplayMode === "chunked") && (value.maxRetries === void 0 || value.maxRetries === 0 || value.maxRetries === 1 || value.maxRetries === 2) && (value.exclusions === void 0 || Array.isArray(value.exclusions) && value.exclusions.length <= MAX_EXCLUSIONS && value.exclusions.every((item) => typeof item === "string" && item.length <= MAX_EXCLUSION_LENGTH)) && (value.log === void 0 || validLog(value.log));
}
function requestControls(request, body) {
  const values = request.headersDistinct[CONTROLS_HEADER.toLowerCase()];
  if (!values) return normalizeControls(body._agt);
  const raw = values[0];
  const parsed = values.length === 1 && raw && Buffer.byteLength(raw) <= MAX_CONTROLS_HEADER_BYTES ? parseObject(raw) : null;
  if (!validControls(parsed)) throw new AgtError(400, "INVALID_CONTROLS_HEADER", "\u601D\u8003\u900F\u4F20\u8BF7\u6C42\u5934\u4E2D\u7684\u8BBE\u7F6E\u65E0\u6548\u3002\u8BF7\u5237\u65B0\u9152\u9986\u540E\u91CD\u8BD5\u3002");
  return normalizeControls(parsed);
}
function googleRequest(value) {
  if (!isObject(value) || typeof value.model !== "string" || !value.model || !Array.isArray(value.messages) || !value.messages.every(isObject) || !["makersuite", "vertexai"].includes(String(value.chat_completion_source))) {
    throw new AgtError(400, "INVALID_REQUEST", "\u672C\u63D2\u4EF6\u53EA\u63A5\u6536\u6709\u6548\u7684 Google \u804A\u5929\u751F\u6210\u8BF7\u6C42\u3002");
  }
  return value;
}
function directories(request) {
  const candidate = "user" in request ? request.user : null;
  if (!isObject(candidate) || !isObject(candidate.directories) || !Object.values(candidate.directories).every((value) => typeof value === "string")) {
    return void 0;
  }
  return candidate.directories;
}
function registerRoutes(router, host, active, retryBaseMs = 1e3) {
  const stats = createSignatureStats();
  router.get("/health", (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.status(host ? 200 : 503).json({
      id: PLUGIN_ID,
      protocol: PROTOCOL,
      version: VERSION,
      ready: Boolean(host),
      controlsHeader: true,
      signatureReplay: true,
      signatureChunked: true,
      safetyEnvelope: true,
      textSignaturesEnabled: Boolean(host?.getConfigValue("gemini.thoughtSignatures", true, "boolean")),
      signatureStats: stats.latest(directories(request)?.root),
      message: host ? "\u540E\u53F0\u63D2\u4EF6\u5DF2\u5C31\u7EEA\u3002" : "\u5BBF\u4E3B\u63A5\u53E3\u4E0D\u517C\u5BB9\uFF0C\u8BF7\u67E5\u770B\u7EC8\u7AEF\u4E2D\u7684\u63D2\u4EF6\u542F\u52A8\u63D0\u793A\u3002"
    });
  });
  router.post("/generate", async (request, response) => {
    response.setHeader("X-AGT-Server", VERSION);
    const controller = new AbortController();
    const stop = () => {
      if (!response.writableEnded) controller.abort();
    };
    request.once("aborted", stop);
    response.once("close", stop);
    active.add(controller);
    try {
      if (!host) throw new AgtError(503, "HOST_INCOMPATIBLE", "\u540E\u53F0\u63D2\u4EF6\u5C1A\u672A\u5C31\u7EEA\uFF0C\u8BF7\u91CD\u65B0\u68C0\u6D4B\u8FDE\u63A5\u72B6\u6001\u3002");
      const body = googleRequest(request.body);
      const controls = requestControls(request, body);
      const dirs = directories(request);
      if (!dirs) throw new AgtError(401, "HOST_IDENTITY", "\u5BBF\u4E3B\u6CA1\u6709\u63D0\u4F9B\u5F53\u524D\u767B\u5F55\u7528\u6237\u8EAB\u4EFD\uFF0C\u8BF7\u5237\u65B0\u9152\u9986\u540E\u91CD\u8BD5\u3002");
      const input = { body, user: { directories: dirs } };
      const history = stats.begin(dirs.root);
      const plan = await buildUpstreamPlan(input, host, controls, history.observeFloor);
      if (controller.signal.aborted) return;
      const result = await generate(plan, host, controls, response, controller.signal, retryBaseMs);
      if (result && !controller.signal.aborted) history.complete(result.usage, result.stripped);
    } catch (caught) {
      if (!controller.signal.aborted && !response.headersSent) {
        const error = caught instanceof AgtError ? caught : new AgtError(400, "HOST_CONVERSION", "\u5BBF\u4E3B\u65E0\u6CD5\u8F6C\u6362\u8BE5\u8BF7\u6C42\u6216\u5B8C\u6210\u9274\u6743\uFF0C\u8BF7\u68C0\u67E5 Google \u8FDE\u63A5\u914D\u7F6E\u3002");
        response.status(error.status).json(publicError(error));
      }
    } finally {
      active.delete(controller);
      request.off("aborted", stop);
      response.off("close", stop);
    }
  });
}

// src/server/index.ts
var info = {
  id: PLUGIN_ID,
  name: "Acsus-Google-Thinking",
  description: "Google \u601D\u8003\u900F\u4F20\u3001\u53D7\u9650\u91CD\u8BD5\u4E0E\u9519\u8BEF\u63D0\u793A\u3002"
};
function createRuntime() {
  const active = /* @__PURE__ */ new Set();
  const logger = createLogger("host");
  return {
    async init(router) {
      let host = null;
      try {
        host = await loadHost();
      } catch {
        logger.warn("\u5BBF\u4E3B\u63A5\u53E3\u52A0\u8F7D\u5931\u8D25\u3002\u8BF7\u4F7F\u7528\u517C\u5BB9\u7684 SillyTavern \u7248\u672C\uFF1B\u8BF7\u6C42\u5C06\u4FDD\u7559\u539F\u751F\u8DEF\u5F84\u3002");
      }
      registerRoutes(router, host, active);
    },
    async exit() {
      for (const controller of active) controller.abort();
      active.clear();
    }
  };
}
var runtime = createRuntime();
var init = (router) => runtime.init(router);
var exit = () => runtime.exit();
export {
  exit,
  info,
  init
};
