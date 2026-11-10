/**
 * 千问办公模型反代 — 把本机「千问办公」桌面端的对话模型注册成 DSH 的 LLM provider。
 *
 * 它自己的对话不走公开 API，链路是：
 *
 *   登录态（Electron safeStorage 加密）
 *     → POST {gateway}/api/desktop-sessions  换 MaaS access key
 *     → 结果缓存在 %USERPROFILE%\.qwenworkcn\engine-maas-key.dat
 *     → OpenAI 兼容端点 {baseUrl}/chat/completions
 *
 * 本插件读懂那份缓存：Electron 的 v10 格式（AES-256-GCM），密钥由 DPAPI
 * 包在 QwenWorkCN\Local State 的 os_crypt.encrypted_key 里。解出来之后，
 * 把千问办公的模型挂成 provider `qwenwork`。
 *
 * 三条刻意为之的边界：
 *  - 使用 access-tokens/exchange 到期前自动续签；原授权过期或失效时提示恢复登录，
 *    绝不伪造登录态，也不自动发送聊天触发续签。
 *  - 不 import @deepseek-ai/dsh-llm：本插件以 link: 目录安装，解析不到打在
 *    app.asar 里的 Harness 包；llm.registerAdapter 只做鸭子校验，
 *    所以这里实现同构的适配器对象。
 *  - access key 只在进程内使用，不打印、不落盘、不写日志。
 */

import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { createDecipheriv } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { streamChunks } from './stream.js'
import { createCredentialManager } from './credentials.js'
import { createAccountPool } from './pool.js'
import { createVault } from './vault.js'
import { poolHandler } from './pool-http.js'
import { createWebLogin } from './web-login.js'
import { createWatchdog } from './watchdog.js'
import { createModelSettings, DEFAULT_CONTEXT_WINDOW } from './model-settings.js'
let modelSettings = null
function models() {
  if (!modelSettings) {
    const file = path.join(process.env.LOCALAPPDATA ?? path.join(homedir(), 'AppData', 'Local'), 'dsh-qwenwork-models', 'models.dpapi')
    const vault = createVault(file)
    modelSettings = createModelSettings({load: () => vault.loadFrom(file, {version: 1, models: {}}), save: state => vault.saveTo(file, state)})
  }
  return modelSettings
}
let watchdog = null
const webLogin = createWebLogin({addCredential:(c,label)=>accountPool().addCredential(c,label)})

export const name = 'qwenwork-models'

export const inject = ['llm']

const PROVIDER = 'qwenwork'
const DISPLAY_NAME = '千问办公'

const LOCAL_STATE_CANDIDATES = [
  process.env.APPDATA ? path.join(process.env.APPDATA, 'QwenWorkCN', 'Local State') : '',
  path.join(homedir(), 'AppData', 'Roaming', 'QwenWorkCN', 'Local State'),
].filter(Boolean)

const MAAS_CACHE_CANDIDATES = [
  path.join(homedir(), '.qwenworkcn', 'engine-maas-key.dat'),
  process.env.USERPROFILE ? path.join(process.env.USERPROFILE, '.qwenworkcn', 'engine-maas-key.dat') : '',
].filter(Boolean)

/** 过期前留一分钟余量，避免边界上把请求发出去再失败。 */
const EXPIRY_SKEW_MS = 60_000

const DEFAULT_BASE_URL = 'https://api9.qwenwork.cn/v1'

/**
 * 兜底模型目录。上游 /models 返回 404（它不提供目录发现），所以这份就是
 * 实际可选清单 —— 三个都已实测可对话。
 * vision 为真机探测结果：给模型发 64×64 纯色 PNG，看它能否正确说出颜色。
 */
const KNOWN_MODELS = [
  { id: 'qwen3.8-max', name: 'Qwen 3.8 Max', vision: true },
  { id: 'qwen3.7-plus', name: 'Qwen 3.7 Plus', vision: true },
  { id: 'glm-5.2', name: 'GLM 5.2', vision: false },
]

function firstExisting(candidates) {
  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      readFileSync(candidate)
      return candidate
    } catch {
      // 文件不存在就试下一个候选。
    }
  }
  return null
}

/** DPAPI 解包必须走 Windows 的 CryptUnprotectData，Node 没有内置绑定。 */
function dpapiUnprotect(blob) {
  const script = [
    'Add-Type -AssemblyName System.Security',
    '$in=[Convert]::FromBase64String($env:DSH_DPAPI_BLOB)',
    '$out=[System.Security.Cryptography.ProtectedData]::Unprotect($in,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Convert]::ToBase64String($out)',
  ].join('; ')
  const stdout = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    env: { ...process.env, DSH_DPAPI_BLOB: blob.toString('base64') },
    windowsHide: true,
    timeout: 10000,
  })
  return Buffer.from(stdout.trim(), 'base64')
}

function credentialHint() {
  return '请先启动「千问办公」桌面端并登录，在里面随便发一句话让它换取模型凭证，然后重试。'
}

/**
 * 读一次当前可用的凭证。每次调用都现读：千问办公重签后 key 和 baseUrl 都会变。
 * 返回 { accessKey, baseUrl, expiresAtMs }。
 */
function loadCredential() {
  const cachePath = firstExisting(MAAS_CACHE_CANDIDATES)
  if (!cachePath) {
    throw new Error('找不到千问办公的模型凭证（~/.qwenworkcn/engine-maas-key.dat）。' + credentialHint())
  }
  const localStatePath = firstExisting(LOCAL_STATE_CANDIDATES)
  if (!localStatePath) {
    throw new Error('找不到 QwenWork 的 Local State，无法解密模型凭证。请确认千问办公已在这台机器上启动过。')
  }

  let state
  try {
    state = JSON.parse(readFileSync(localStatePath, 'utf8'))
  } catch (cause) {
    throw new Error('读不了 QwenWork 的 Local State：' + (cause instanceof Error ? cause.message : String(cause)))
  }

  const encoded = state?.os_crypt?.encrypted_key
  if (typeof encoded !== 'string' || encoded === '') {
    throw new Error('QwenWork 的 Local State 里没有 os_crypt.encrypted_key，无法解出模型密钥。')
  }
  const wrapped = Buffer.from(encoded, 'base64')
  if (wrapped.subarray(0, 5).toString() !== 'DPAPI') {
    throw new Error('QwenWork 的 os_crypt 密钥不是预期的 DPAPI 封装格式。')
  }

  let osCryptKey
  try {
    osCryptKey = dpapiUnprotect(wrapped.subarray(5))
  } catch (cause) {
    throw new Error('DPAPI 解不开 QwenWork 的模型密钥（通常意味着这份凭证属于另一个 Windows 用户）。' +
      (cause instanceof Error ? ' 原因：' + cause.message : ''))
  }
  if (osCryptKey.length !== 32) {
    throw new Error('解出的 os_crypt 密钥长度不是 32 字节，环境不符合预期。')
  }

  const raw = readFileSync(cachePath)
  if (raw.subarray(0, 3).toString() !== 'v10') {
    throw new Error('模型凭证缓存不是 Electron v10 格式。' + credentialHint())
  }
  const nonce = raw.subarray(3, 15)
  const sealed = raw.subarray(15)
  const tag = sealed.subarray(sealed.length - 16)
  const cipher = sealed.subarray(0, sealed.length - 16)

  let parsed
  try {
    const decipher = createDecipheriv('aes-256-gcm', osCryptKey, nonce)
    decipher.setAuthTag(tag)
    parsed = JSON.parse(Buffer.concat([decipher.update(cipher), decipher.final()]).toString('utf8'))
  } catch {
    throw new Error('模型凭证缓存解不开或已损坏。' + credentialHint())
  }

  if (parsed?.schemaVersion !== 2 || typeof parsed?.credentials !== 'object' || parsed.credentials === null) {
    throw new Error('模型凭证缓存的格式不是预期的 schemaVersion 2。' + credentialHint())
  }

  const entries = Object.entries(parsed.credentials).filter(
    ([, value]) => value && typeof value.accessKey === 'string' && value.accessKey !== ''
  )
  if (entries.length === 0) {
    throw new Error('模型凭证缓存里没有可用的 access key。' + credentialHint())
  }

  const [, value] = entries.find(([key]) => key === '__default__') ?? entries[0]
  const expiresAtMs = typeof value.expiresAtMs === 'number' ? value.expiresAtMs : 0
  // Expiry is handled by the renewal manager, not while reading the desktop cache.

  const baseUrl = typeof value.baseUrl === 'string' && value.baseUrl.trim() !== ''
    ? value.baseUrl.trim().replace(/\/+$/, '')
    : DEFAULT_BASE_URL

  return { accessKey: value.accessKey, baseUrl, expiresAtMs, ttlMs: value.ttlMs ?? 7200000,
    accountIdentity: String(parsed.identityFingerprint ?? ''),
    identity: String(parsed.identityFingerprint ?? '') + '|' + String(value.maasSessionId ?? '') }
}

const credentialManager = createCredentialManager({read: loadCredential})
let pool
function accountPool() {
  if (!pool) {
    const vault = createVault(path.join(process.env.LOCALAPPDATA ?? path.join(homedir(),'AppData','Local'), 'dsh-qwenwork-models', 'accounts.dpapi'))
    pool = createAccountPool({load:()=>vault.load(),save:s=>vault.save(s),desktop:async()=>credentialManager.get()})
  }
  return pool
}

/** 只有链路原因才值得重试；凭证问题是确定性失败。 */
function retryPolicy() {
  return {
    mode: 'normal',
    maxRetries: 2,
    retryableCodes: ['TRANSPORT', 'TIMEOUT', 'SERVER', 'RATE_LIMIT', 'THROTTLED'],
    initialDelayMs: 800,
    maxDelayMs: 15000,
    jitterRatio: 0.2,
  }
}

function contentText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter(part => part?.type === 'text' && typeof part.text === 'string')
    .map(part => part.text)
    .join('')
}

/** 把 Harness 的消息形状摊平成 OpenAI 兼容的 messages。 */
function buildMessages(system, messages) {
  const out = []
  if (typeof system === 'string' && system !== '') out.push({ role: 'system', content: system })

  for (const message of messages ?? []) {
    const role = message?.role
    if (role === 'system' || role === 'developer') {
      const text = contentText(message.content)
      if (text !== '') out.push({ role: 'system', content: text })
      continue
    }
    if (role === 'tool') {
      out.push({
        role: 'tool',
        tool_call_id: String(message.toolCallId ?? ''),
        content: contentText(message.content),
      })
      continue
    }
    if (role === 'assistant') {
      const text = contentText(message.content)
      const calls = (Array.isArray(message.content) ? message.content : [])
        .filter(part => part?.type === 'tool-call')
      const reasoning = (Array.isArray(message.content) ? message.content : []).filter(p => p?.type === 'reasoning').map(p => p.text ?? '').join('')
      const entry = { role: 'assistant', content: text, ...(reasoning ? { reasoning_content: reasoning } : {}) }
      if (calls.length > 0) {
        entry.tool_calls = calls.map(call => ({
          id: String(call.id ?? ''),
          type: 'function',
          function: {
            name: String(call.name ?? ''),
            arguments: typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments ?? {}),
          },
        }))
      }
      out.push(entry)
      continue
    }
    const text = contentText(message?.content)
    if (text !== '') out.push({ role: 'user', content: text })
  }
  return out
}

function buildTools(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined
  return tools.map(tool => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description ?? '',
      parameters: tool.parameters ?? { type: 'object', properties: {} },
    },
  }))
}

/**
 * 把上游 OpenAI 兼容的 SSE 流转成 Harness 的 StreamChunk 序列。
 * 处理文本、推理、工具调用三种增量，最后补 usage 与 finish。
 */

function createAdapter(settings) {
  const contextWindow = Number.isInteger(settings?.contextWindow) && settings.contextWindow > 0
    ? settings.contextWindow
    : 200000
  const defaultMaxTokens = Number.isSafeInteger(settings?.maxOutputTokens) && settings.maxOutputTokens > 0
    ? settings.maxOutputTokens
    : 8192

  return {
    providerInfo(provider) {
      return { id: provider, name: DISPLAY_NAME }
    },

    providerRetryPolicy() {
      return retryPolicy()
    },

    // 这个 provider 不接受图片输入，返回 undefined 表示没有图片计费目标。
    imageRequestPricing() {
      return undefined
    },

    imageRequestTarget() {
      return undefined
    },

    async listModels(provider) {
      // 每一项都必须是 {provider, id, name}：Harness 会逐项校验 provider 与原路由
      // 一致、id/name 非空且 id 不重复，任一项不合格整张目录都会作废。
      // 关闭的模型不进目录，因此不出现在模型选择器里。
      const configured = models()
      return KNOWN_MODELS
        .filter(entry => configured.get(entry.id).enabled)
        .map(entry => {
          const cfg = configured.get(entry.id)
          return {
            provider,
            id: entry.id,
            name: entry.name,
            ...(cfg.inputModalities.length > 1 ? { inputModalities: cfg.inputModalities } : {}),
          }
        })
    },

    async resolveModel(provider, model) {
      const known = KNOWN_MODELS.find(entry => entry.id === model)
      const cfg = models().get(model)
      return {
        provider,
        id: model,
        name: known?.name ?? model,
        inputModalities: cfg.inputModalities,
        context: { contextWindow: cfg.contextWindow ?? contextWindow },
        defaultMaxTokens,
      }
    },

    async prepareCall(provider, model, signal) {
      return {
        model: await this.resolveModel(provider, model, signal),
        stream: options => this.stream(options),
      }
    },

    async *stream(options) {
      options.signal?.throwIfAborted()
      const selectedPool = accountPool()
      const excluded = new Set()
      let selected = await selectedPool.acquire(options.sessionId, excluded)
      let credential = selected.credential
      const requestSignal = AbortSignal.any([...(options.signal ? [options.signal] : []), AbortSignal.timeout(settings.requestTimeoutMs ?? 180000)])

      const body = {
        model: options.model,
        messages: buildMessages(options.system, options.messages),
        stream: true,
        stream_options: { include_usage: true },
      }
      const tools = buildTools(options.tools)
      if (tools !== undefined) body.tools = tools
      if (typeof options.temperature === 'number') body.temperature = options.temperature
      if (typeof options.maxTokens === 'number' && options.maxTokens > 0) body.max_tokens = options.maxTokens

      let response
      try {
        for (;;) {
        response = await fetch(credential.baseUrl + '/chat/completions', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'text/event-stream',
            'user-agent': 'deepseek-harness/0.2.1-rc.2 (+https://github.com/deepseek-ai/deepseek-harness)',
            authorization: 'Bearer ' + credential.accessKey,
          },
          body: JSON.stringify(body),
          signal: requestSignal,
          redirect: 'error',
        })
        if (![401,403,429,502,503].includes(response.status) || selected.id === 'desktop') break
        selectedPool.failed(selected.id, response.status)
        excluded.add(selected.id)
        if (excluded.size >= selectedPool.count()) break
        await response.body?.cancel()
        selected = await selectedPool.acquire(options.sessionId, excluded)
        credential = selected.credential
        }
      } catch (cause) {
        throw new Error('连不上千问办公的模型通道（' + credential.baseUrl + '）：' +
          (cause instanceof Error ? cause.message : String(cause)))
      }

      if (!response.ok) {
        const detail = (await response.text().catch(() => '')).slice(0, 400)
        if (response.status === 401 || response.status === 403) {
          throw new Error('千问办公拒绝了模型请求（HTTP ' + response.status + '）：凭证可能刚过期。' +
            credentialHint() + (detail === '' ? '' : ' 上游说明：' + detail))
        }
        throw new Error('千问办公模型通道返回 HTTP ' + response.status +
          (detail === '' ? '' : '：' + detail))
      }

      yield* streamChunks(response, requestSignal, settings.idleTimeoutMs ?? 90000)
    },
  }
}

export function apply(ctx, config) {
  const settings = { contextWindow: 200000, maxOutputTokens: 8192, ...config }
  ctx.effect(() => {
    // Only exchange within five minutes of expiry. Never generate chat to renew.
    watchdog = createWatchdog({pool: accountPool(), intervalMs: 60000})
    watchdog.start()
    return () => {
      watchdog?.stop()
      watchdog = null
    }
  })

  // ---- 设置面板的数据面 ------------------------------------------------
  // webServer 在部分 profile 里不存在，缺了也不影响 provider 本身。
  ctx.inject(['webServer'], sub => {
    const webServer = sub.get('webServer')
    if (!webServer) return

    const sendJson = (res, status, body) => {
      res.writeHead(status, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      })
      res.end(JSON.stringify(body))
    }

    /** 真的问一次 llm 服务，而不是自报家门。 */
    const providerRegistered = () => {
      try {
        const llm = sub.get('llm')
        if (!llm || typeof llm.listProviders !== 'function') return null
        return llm.listProviders().some(entry => entry?.id === PROVIDER)
      } catch {
        return null
      }
    }

    const disposePool = webServer.register({kind:'exact',path:'/plugins/qwenwork-models/pool',handler:poolHandler(accountPool, webLogin, models)})
    const dispose = webServer.register({
      kind: 'exact',
      path: '/plugins/qwenwork-models/status',
      handler: async (_req, res) => {
        // 面板要的是「现在能不能用」，所以这里真去解一次凭证。
        const registered = providerRegistered()
        await accountPool().refreshBalances()
        let credential
        try {
          credential = await accountPool().preview()
        } catch (cause) {
          sendJson(res, 200, {
            ok: false,
            registered,
            provider: PROVIDER,
            pool: accountPool().status(),
            message: cause instanceof Error ? cause.message : String(cause),
            models: KNOWN_MODELS.map(entry => ({
            id: entry.id,
            name: entry.name,
            vision: entry.vision === true,
            ...models().get(entry.id),
          })),
          })
          return
        }
        sendJson(res, 200, {
          ok: true,
          registered,
          provider: PROVIDER,
          build: '1.3.0-balance',
          watchdog: watchdog?.status() ?? null,
          pool: accountPool().status(),
          ...credentialManager.status(),
          requestTimeoutMs: settings.requestTimeoutMs ?? 180000,
          idleTimeoutMs: settings.idleTimeoutMs ?? 90000,
          baseUrl: credential.baseUrl,
          expiresAt: new Date(credential.expiresAtMs).toLocaleString(),
          keyPrefix: credential.accessKey.slice(0, 9),
          models: KNOWN_MODELS.map(entry => ({
            id: entry.id,
            name: entry.name,
            vision: entry.vision === true,
            ...models().get(entry.id),
          })),
        })
      },
    })

    return () => {
      webLogin.cancel()
      try {
        disposePool()
        dispose()
      } catch {
        // 路由注销失败不影响其它清理。
      }
    }
  })

  ctx.effect(() => {
    const adapter = createAdapter(settings)

    const disposeDirectory = ctx.llm.registerConfigurableProviders([{
      provider: PROVIDER,
      displayName: DISPLAY_NAME,
      settingsNs: 'qwenwork-models',
      settingsPath: [],
    }])
    const disposeAdapter = ctx.llm.registerAdapter([PROVIDER], adapter)

    return () => {
      try {
        disposeAdapter()
      } catch {
        // 注册与注销的顺序不影响结果，异常交给框架兜底。
      }
      try {
        disposeDirectory()
      } catch {
        // 同上。
      }
    }
  })
}

export async function __probeRenewal() {
  const before = loadCredential()
  const after = await credentialManager.get({force:true})
  return {changed:before.accessKey !== after.accessKey, expiresBefore:new Date(before.expiresAtMs).toISOString(), expiresAfter:new Date(after.expiresAtMs).toISOString(), ...credentialManager.status()}
}

/** 供离线自测：解一次凭证（只回报结构，不回传密钥本体）。 */
export function __probeCredential() {
  const credential = loadCredential()
  return {
    baseUrl: credential.baseUrl,
    expiresAt: new Date(credential.expiresAtMs).toISOString(),
    keyPrefix: credential.accessKey.slice(0, 9),
    keyLength: credential.accessKey.length,
  }
}

/** 供离线自测：跑一次真实的流式对话并收集 chunk。 */
export async function __probeStream(model, prompt) {
  const adapter = createAdapter({ contextWindow: 200000, maxOutputTokens: 256 })
  const chunks = []
  for await (const chunk of adapter.stream({
    provider: PROVIDER,
    model,
    messages: [{ role: 'user', content: prompt }],
    maxTokens: 200,
  })) {
    chunks.push(chunk)
  }
  return chunks
}
