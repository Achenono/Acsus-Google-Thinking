/* Acsus-Google-Thinking | AGPL-3.0-or-later */

// src/installer/cli.ts
import path6 from "node:path";
import { fileURLToPath } from "node:url";

// src/installer/install.ts
import { readFile as readFile3, realpath as realpath2 } from "node:fs/promises";
import { existsSync as existsSync3 } from "node:fs";
import path5 from "node:path";

// src/shared/json.ts
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseObject(text) {
  try {
    const value = JSON.parse(text);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

// src/installer/config.ts
import { createRequire } from "node:module";
import { copyFile, readFile, rename, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path2 from "node:path";

// src/installer/paths.ts
import { lstat, realpath } from "node:fs/promises";
import path from "node:path";
function assertInside(root, candidate) {
  const absolute = path.resolve(candidate);
  const relative = path.relative(path.resolve(root), absolute);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("\u5B89\u88C5\u76EE\u6807\u8D85\u51FA\u6307\u5B9A\u76EE\u5F55\uFF0C\u5DF2\u505C\u6B62\u3002");
  return absolute;
}
async function rejectSymlink(file) {
  try {
    if ((await lstat(file)).isSymbolicLink()) throw new Error("\u5B89\u88C5\u76EE\u6807\u5305\u542B\u7B26\u53F7\u94FE\u63A5\uFF0C\u4E3A\u4FDD\u62A4\u539F\u76EE\u5F55\u5DF2\u505C\u6B62\u3002");
  } catch (error) {
    if (typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
}
async function checkPluginsDirectory(hostRoot, plugins) {
  await rejectSymlink(plugins);
  const actualHost = await realpath(hostRoot);
  const actualPlugins = await realpath(plugins);
  assertInside(actualHost, actualPlugins);
}

// src/installer/config.ts
function loadYaml(hostRoot) {
  const candidate = createRequire(path2.join(hostRoot, "package.json"))("yaml");
  if (!isObject(candidate) || typeof candidate.parseDocument !== "function" || typeof candidate.isMap !== "function") {
    throw new Error("\u9152\u9986\u7F3A\u5C11\u81EA\u5DF1\u7684 YAML \u89E3\u6790\u5668\u3002\u8BF7\u5148\u5B8C\u6210 SillyTavern \u7684\u6B63\u5E38\u5B89\u88C5\u3002");
  }
  return candidate;
}
function activateConfig(source, yaml) {
  const document = yaml.parseDocument(source);
  if (document.errors.length || !yaml.isMap(document.contents)) throw new Error("config.yaml \u4E0D\u662F\u6709\u6548\u7684\u5355\u6587\u6863\u914D\u7F6E\uFF0C\u672A\u8FDB\u884C\u4FEE\u6539\u3002");
  const node = document.get("enableServerPlugins", true);
  let result;
  if (node === void 0) {
    const ending = source.includes("\r\n") ? "\r\n" : "\n";
    const marker = /^\.\.\.[ \t]*(?:#.*)?(?:\r?\n|$)/m.exec(source);
    const position = marker?.index ?? source.length;
    const before = source.slice(0, position);
    const separator = before.length && !before.endsWith("\n") ? ending : "";
    result = `${before}${separator}enableServerPlugins: true${ending}${source.slice(position)}`;
  } else {
    if (!isObject(node) || typeof node.value !== "boolean" || !Array.isArray(node.range) || typeof node.range[0] !== "number" || typeof node.range[1] !== "number") {
      throw new Error("enableServerPlugins \u5FC5\u987B\u662F\u666E\u901A YAML \u5E03\u5C14\u503C\uFF0C\u672A\u8FDB\u884C\u4FEE\u6539\u3002");
    }
    if (node.value === true) return source;
    result = source.slice(0, node.range[0]) + "true" + source.slice(node.range[1]);
  }
  const checked = yaml.parseDocument(result);
  if (checked.errors.length || checked.get("enableServerPlugins") !== true) throw new Error("\u914D\u7F6E\u6539\u5199\u590D\u6838\u5931\u8D25\uFF0C\u539F\u914D\u7F6E\u4FDD\u6301\u4E0D\u53D8\u3002");
  return result;
}
async function prepareConfig(hostRoot, configPath) {
  const file = path2.resolve(configPath ?? path2.join(hostRoot, "config.yaml"));
  await rejectSymlink(file);
  const metadata = await stat(file);
  const source = await readFile(file, "utf8");
  const result = activateConfig(source, loadYaml(hostRoot));
  return {
    file,
    changed: source !== result,
    async commit() {
      if (source === result) return null;
      if (await readFile(file, "utf8") !== source) throw new Error("\u914D\u7F6E\u5728\u5B89\u88C5\u671F\u95F4\u88AB\u5176\u4ED6\u7A0B\u5E8F\u4FEE\u6539\uFF0C\u5DF2\u505C\u6B62\u5199\u5165\u3002");
      const backup = `${file}.agt-backup-${randomUUID()}`;
      await copyFile(file, backup);
      const temporary = `${file}.agt-${randomUUID()}.tmp`;
      await writeFile(temporary, result, { mode: metadata.mode, flag: "wx" });
      await rename(temporary, file);
      return backup;
    }
  };
}

// src/installer/repository.ts
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path3 from "node:path";

// src/shared/repository.ts
function validateRepository(value) {
  const normalized = value.trim().replace(/\/$/, "");
  if (!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\.git)?$/.test(normalized)) {
    throw new Error("\u4ED3\u5E93\u5730\u5740\u8BF7\u586B\u5199\u4E0D\u542B\u8D26\u53F7\u5BC6\u7801\u7684 GitHub HTTPS \u5730\u5740\u3002");
  }
  return normalized;
}

// src/installer/repository.ts
function git(args, directory) {
  return execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true }).trim();
}
function publicRepository(sourceRoot, override) {
  if (override) return validateRepository(override);
  if (!existsSync(path3.join(sourceRoot, ".git"))) return null;
  try {
    if (git(["branch", "--show-current"], sourceRoot) !== "main") return null;
    return validateRepository(git(["config", "--get", "remote.origin.url"], sourceRoot));
  } catch {
    return null;
  }
}

// src/installer/sync.ts
import { copyFile as copyFile2, lstat as lstat2, mkdir, readFile as readFile2, rename as rename2, rm, writeFile as writeFile2 } from "node:fs/promises";
import { existsSync as existsSync2 } from "node:fs";
import { randomUUID as randomUUID2 } from "node:crypto";
import path4 from "node:path";

// runtime-files.json
var runtime_files_default = [
  ".gitattributes",
  ".gitignore",
  "LICENSE",
  "README.md",
  "dist/index.css",
  "dist/index.js",
  "dist/install.mjs",
  "dist/server.mjs",
  "index.mjs",
  "install-server-plugin.ps1",
  "install-server-plugin.sh",
  "manifest.json"
];

// src/shared/settings.ts
var PLUGIN_ID = "acsus-google-thinking";
var PLUGIN_PATH = `/api/plugins/${PLUGIN_ID}`;

// src/installer/sync.ts
async function validateRuntime(directory) {
  for (const file of runtime_files_default) {
    const absolute = assertInside(directory, path4.join(directory, file));
    if (!(await lstat2(absolute)).isFile()) throw new Error(`\u7F3A\u5C11\u53EF\u76F4\u63A5\u8FD0\u884C\u7684\u6587\u4EF6\uFF1A${file}`);
  }
  const manifest = parseObject(await readFile2(path4.join(directory, "manifest.json"), "utf8"));
  const entry = await readFile2(path4.join(directory, "index.mjs"), "utf8");
  if (manifest?.js !== "dist/index.js" || manifest.css !== "dist/index.css" || !entry.includes("./dist/server.mjs")) {
    throw new Error("\u76EE\u6807\u4E0D\u662F\u517C\u5BB9\u7684 AGT \u8FD0\u884C\u76EE\u5F55\uFF0C\u5DF2\u505C\u6B62\u5B89\u88C5\u3002");
  }
}
async function copyRuntime(source, destination) {
  for (const file of runtime_files_default) {
    const target = assertInside(destination, path4.join(destination, file));
    await rejectSymlink(path4.dirname(target));
    await rejectSymlink(target);
    await mkdir(path4.dirname(target), { recursive: true });
    const temporary = `${target}.agt-${randomUUID2()}.tmp`;
    await copyFile2(path4.join(source, file), temporary);
    await rename2(temporary, target);
  }
}
async function updateClone(destination, repository) {
  if (git(["config", "--get", "remote.origin.url"], destination).replace(/\.git$/, "") !== repository.replace(/\.git$/, "")) {
    throw new Error("\u540E\u53F0\u63D2\u4EF6\u7684 origin \u4E0E\u6240\u586B\u4ED3\u5E93\u4E0D\u540C\uFF0C\u672A\u5207\u6362\u6216\u8986\u76D6\u73B0\u6709\u4ED3\u5E93\u3002");
  }
  if (git(["branch", "--show-current"], destination) !== "main" || git(["status", "--porcelain", "--untracked-files=all"], destination)) {
    throw new Error("\u540E\u53F0\u63D2\u4EF6\u5B58\u5728\u672C\u5730\u6539\u52A8\u6216\u4E0D\u5728 main\uFF0C\u5DF2\u505C\u6B62\u81EA\u52A8\u540C\u6B65\u3002");
  }
  git(["fetch", "--no-tags", "origin", "main"], destination);
  git(["merge", "--ff-only", "origin/main"], destination);
  await validateRuntime(destination);
}
async function syncPlugin(sourceRoot, hostRoot, repository) {
  const plugins = path4.join(hostRoot, "plugins");
  await mkdir(plugins, { recursive: true });
  await checkPluginsDirectory(hostRoot, plugins);
  const destination = assertInside(plugins, path4.join(plugins, "Acsus-Google-Thinking"));
  await rejectSymlink(destination);
  await validateRuntime(sourceRoot);
  if (existsSync2(destination)) {
    await validateRuntime(destination);
    if (existsSync2(path4.join(destination, ".git"))) {
      if (!repository) throw new Error("\u76EE\u6807\u662F Git \u5B89\u88C5\uFF0C\u8BF7\u63D0\u4F9B\u540C\u4E00\u4E2A\u516C\u5F00\u4ED3\u5E93\u5730\u5740\u8FDB\u884C\u66F4\u65B0\u3002");
      await updateClone(destination, repository);
    } else if (path4.resolve(sourceRoot) !== destination) {
      if (repository) throw new Error("\u76EE\u6807\u4E3A\u672C\u5730\u590D\u5236\u5B89\u88C5\u3002\u8BF7\u5148\u5907\u4EFD\u5E76\u79FB\u8D70\u8BE5\u76EE\u5F55\uFF0C\u518D\u4F7F\u7528\u516C\u5F00\u4ED3\u5E93\u5B89\u88C5\u4EE5\u5F00\u542F\u81EA\u52A8\u66F4\u65B0\u3002");
      await copyRuntime(sourceRoot, destination);
    }
    return destination;
  }
  const staging = assertInside(plugins, path4.join(plugins, `.agt-install-${randomUUID2()}`));
  try {
    if (repository) git(["clone", "--branch", "main", "--single-branch", "--depth", "1", repository, staging], plugins);
    else {
      await mkdir(staging);
      await copyRuntime(sourceRoot, staging);
      await writeFile2(path4.join(staging, ".agt-install.json"), JSON.stringify({ id: PLUGIN_ID, mode: "copy" }));
    }
    await validateRuntime(staging);
    assertInside(plugins, destination);
    assertInside(plugins, staging);
    await rename2(staging, destination);
  } finally {
    if (existsSync2(staging)) {
      assertInside(plugins, staging);
      await rejectSymlink(staging);
      await rm(staging, { recursive: true, force: true });
    }
  }
  return destination;
}

// src/installer/install.ts
async function install(options) {
  const hostRoot = await realpath2(options.hostRoot);
  const metadata = parseObject(await readFile3(path5.join(hostRoot, "package.json"), "utf8"));
  if (metadata?.name !== "sillytavern" || !existsSync3(path5.join(hostRoot, "server.js"))) {
    throw new Error("\u6307\u5B9A\u76EE\u5F55\u4E0D\u662F SillyTavern \u6839\u76EE\u5F55\uFF0C\u8BF7\u4ECE\u9152\u9986\u6839\u76EE\u5F55\u8FD0\u884C\u6216\u663E\u5F0F\u6307\u5B9A --host\u3002");
  }
  await validateRuntime(options.sourceRoot);
  const configuration = await prepareConfig(hostRoot, options.configPath);
  const repository = publicRepository(options.sourceRoot, options.repositoryUrl);
  if (options.dryRun) return {
    dryRun: true,
    directory: path5.join(hostRoot, "plugins/Acsus-Google-Thinking"),
    configChanged: configuration.changed,
    mode: repository ? "git" : "copy",
    backup: null
  };
  const directory = await syncPlugin(options.sourceRoot, hostRoot, repository);
  const backup = await configuration.commit();
  return {
    dryRun: false,
    directory,
    configChanged: configuration.changed,
    mode: repository ? "git" : "copy",
    backup
  };
}
function findInstallHost(start) {
  let current = path5.resolve(start);
  for (let depth = 0; depth < 12; depth++) {
    if (existsSync3(path5.join(current, "server.js")) && existsSync3(path5.join(current, "config.yaml"))) return current;
    const parent = path5.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  throw new Error("\u672A\u627E\u5230 SillyTavern \u6839\u76EE\u5F55\uFF0C\u8BF7\u4F7F\u7528 --host \u6307\u5B9A\u3002");
}

// src/installer/cli.ts
async function main() {
  const arguments_ = process.argv.slice(2);
  const values = /* @__PURE__ */ new Map();
  let dryRun = false;
  for (let index = 0; index < arguments_.length; index++) {
    const name = arguments_[index];
    if (name === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (!name || !["--host", "--config", "--repo"].includes(name)) throw new Error("\u672A\u77E5\u53C2\u6570\u3002\u652F\u6301 --host\u3001--config\u3001--repo\u3001--dry-run\u3002");
    const value = arguments_[++index];
    if (!value || value.startsWith("--")) throw new Error(`${name} \u7F3A\u5C11\u53C2\u6570\u3002`);
    values.set(name, value);
  }
  const sourceRoot = path6.resolve(path6.dirname(fileURLToPath(import.meta.url)), "..");
  const result = await install({
    sourceRoot,
    hostRoot: values.get("--host") ?? findInstallHost(sourceRoot),
    ...values.has("--config") ? { configPath: values.get("--config") } : {},
    ...values.has("--repo") ? { repositoryUrl: values.get("--repo") } : {},
    dryRun
  });
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  process.stdout.write(dryRun ? "\u9884\u68C0\u5B8C\u6210\uFF0C\u6CA1\u6709\u4FEE\u6539\u914D\u7F6E\u6216\u5B89\u88C5\u76EE\u5F55\u3002\n" : "AGT \u540E\u53F0\u63D2\u4EF6\u5DF2\u6FC0\u6D3B\u3002\u8BF7\u91CD\u542F SillyTavern\uFF0C\u5E76\u5728\u6269\u5C55\u8BBE\u7F6E\u4E2D\u70B9\u201C\u91CD\u65B0\u68C0\u6D4B\u201D\u3002\n");
  if (!dryRun && result.mode === "copy") process.stdout.write("\u672C\u5730\u590D\u5236\u5B89\u88C5\uFF1A\u524D\u7AEF\u66F4\u65B0\u540E\u8BF7\u518D\u6B21\u8FD0\u884C\u6FC0\u6D3B\u811A\u672C\u540C\u6B65\u540E\u53F0\u3002\u516C\u5F00\u4ED3\u5E93\u5B89\u88C5\u652F\u6301\u5BBF\u4E3B\u81EA\u52A8\u66F4\u65B0\u3002\n");
}
main().catch((error) => {
  const detail = error instanceof Error && /[\u4e00-\u9fff]/.test(error.message) ? error.message : "\u76EE\u5F55\u3001\u914D\u7F6E\u3001\u4ED3\u5E93\u6216\u6587\u4EF6\u68C0\u67E5\u672A\u901A\u8FC7\uFF0C\u8BF7\u68C0\u67E5\u8DEF\u5F84\u3001Git \u5DE5\u4F5C\u533A\u548C README\u3002";
  process.stderr.write(`AGT \u6FC0\u6D3B\u5931\u8D25\uFF1A${detail}
`);
  process.exitCode = 1;
});
