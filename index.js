/**
 * 千问办公模型反代 — 把本机「千问办公」桌面端的对话模型注册成 DSH 的 LLM provider。
 *
 * 它自己的对话不走公开 API，链路是：
 *
 *   登录态（Electron safeStorage 加密）
 *     → POST {gateway}/api/desktop-sessions  换 MaaS access key
 *     → 结果缓存在桌面端自己的用户目录（Windows: %USERPROFILE%\.qwenworkcn\engine-maas-key.dat）
 *     → OpenAI 兼容端点 {baseUrl}/chat/completions
 *                 或 Anthropic 端点 {baseUrl}/messages
 *
 * 旗舰版（premiumIam 专属部署）有两条链路上的变化，这里都要照顾到：
 *  - 模型清单不再是固定三个：服务端下发 9 个模型，其中 5 个走 OpenAI 兼容协议、
 *    4 个走 Anthropic Messages 协议，同一个 id 在两个端点上的结果不一样。
 *  - 磁盘缓存里的 MaaS key 只有约 2 小时有效期，过期后连续签接口也救不回来；
 *    登录态是长期的，所以凭证过期时用登录态重新签发，客户端没开也能继续用。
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
import { streamChunks } from './stream.js'
import { anthropicChunks } from './anthropic.js'
import { createCredentialManager } from './credentials.js'
import { createAccountPool } from './pool.js'
import { createVault } from './vault.js'
import { poolHandler } from './pool-http.js'
import { createWebLogin } from './web-login.js'
import { createWatchdog } from './watchdog.js'
import { createModelSettings, DEFAULT_CONTEXT_WINDOW } from './model-settings.js'
import { createCatalog, ANTHROPIC } from './catalog.js'
import { createMinter, sessionIdentityHeaders } from './mint.js'

import { osCryptKey, safeStorageDecrypt, PLUGIN_DATA_DIR } from './safe-storage.js'

import {
  buildOpenAiMessages,
  buildOpenAiTools,
  buildAnthropicMessages,
  buildAnthropicTools,
} from './messages.js'

let modelSettings = null
function models() {
  if (!modelSettings) {

    const file = path.join(PLUGIN_DATA_DIR, 'models.dpapi')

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

const MAAS_CACHE_CANDIDATES = [
  path.join(homedir(), '.qwenworkcn', 'engine-maas-key.dat'),
  process.env.USERPROFILE ? path.join(process.env.USERPROFILE, '.qwenworkcn', 'engine-maas-key.dat') : '',
].filter(Boolean)

const DEFAULT_BASE_URL = 'https://api9.qwenwork.cn/v1'

/** 模型目录：内置表是实测结论，桌面端日志里的服务端目录用来补新模型。 */
const catalog = createCatalog()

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

function credentialHint() {
  return '请先启动「千问办公」桌面端并登录，在里面随便发一句话让它换取模型凭证，然后重试。'
}

/**
 * 读一次当前可用的凭证。每次调用都现读：千问办公重签后 key 和 baseUrl 都会变。
 * 返回 { accessKey, baseUrl, expiresAtMs }。读不到就返回 null，交给上层走重新签发。
 */
function loadCredential() {
  const cachePath = firstExisting(MAAS_CACHE_CANDIDATES)
  if (!cachePath) return null
  // 主密钥按平台来：Windows 用 DPAPI 解 os_crypt 主密钥；Linux 与 macOS 用
  // 各自的钥匙环密码派生 AES-128 密钥。三种平台都只读桌面端写下的缓存，
  // 不改写、不代为登录。
  let key
  try {
    key = osCryptKey()
  } catch (cause) {
    throw new Error(cause instanceof Error ? cause.message : String(cause))
  }

  // Windows 上是 v10（AES-256-GCM），Linux 上是 v11（AES-128-CBC），
  // macOS 上是 v10（AES-128-CBC）；
  // safeStorageDecrypt 自己按文件头与密钥长度分派，这里只挡住不认识的格式。
  const raw = readFileSync(cachePath)
  const version = raw.subarray(0, 3).toString()
  if (version !== 'v10' && version !== 'v11') {
    throw new Error('模型凭证缓存不是 Electron v10/v11 格式。' + credentialHint())
  }

  let parsed
  try {
    parsed = JSON.parse(safeStorageDecrypt(cachePath, key))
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

  const fingerprint = String(parsed.identityFingerprint ?? '')
  const sessionId = String(value.maasSessionId ?? '')
  return {
    accessKey: value.accessKey,
    baseUrl,
    expiresAtMs,
    ttlMs: value.ttlMs ?? 7200000,
    accountIdentity: fingerprint,
    identity: fingerprint + '|' + sessionId,
    maasSessionId: sessionId,
  }
}

/** 用桌面端登录态重新签发一张 MaaS 凭证（只在磁盘缓存不可用时用）。 */
// 身份头按运行平台给出：Windows/Linux 沿用原来的固定值，macOS 照抄本机桌面端那一组。
const minter = createMinter({ headers: sessionIdentityHeaders() })

const credentialManager = createCredentialManager({
  read: loadCredential,
  mint: async () => minter.mint(),
})
let pool
function accountPool() {
  if (!pool) {

    const vault = createVault(path.join(PLUGIN_DATA_DIR, 'accounts.dpapi'))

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

/** 目录里的模型（内置表 + 桌面端日志里的服务端目录）。 */
function providerModels() {
  return catalog.refresh()
}

/** 模型的默认输入类型：目录说支持图片就带上图片。 */
function defaultModalities(entry) {
  return entry?.vision ? ['text', 'image'] : ['text']
}

function createAdapter(settings) {
  const contextWindow = Number.isInteger(settings?.contextWindow) && settings.contextWindow > 0
    ? settings.contextWindow
    : DEFAULT_CONTEXT_WINDOW
  const defaultMaxTokens = Number.isSafeInteger(settings?.maxOutputTokens) && settings.maxOutputTokens > 0
    ? settings.maxOutputTokens
    : 32768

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
      return providerModels()
        .filter(entry => configured.get(entry.id).enabled)
        .map(entry => {
          const cfg = configured.get(entry.id, { inputModalities: defaultModalities(entry) })
          const modalities = cfg.inputModalities
          return {
            provider,
            id: entry.id,
            name: entry.name,
            ...(modalities.length > 1 ? { inputModalities: modalities } : {}),
          }
        })
    },

    async resolveModel(provider, model) {
      const entry = catalog.get(model)
      const cfg = models().get(model, { inputModalities: defaultModalities(entry) })
      // 输出上限优先取模型级声明，其次退回插件配置里的兜底值。
      const perModelMaxTokens = cfg.maxOutputTokens ?? entry?.maxOutputTokens
      const maxTokens = Number.isSafeInteger(perModelMaxTokens) && perModelMaxTokens > 0
        ? perModelMaxTokens
        : defaultMaxTokens
      return {
        provider,
        id: model,
        name: entry?.name ?? model,
        inputModalities: cfg.inputModalities,
        context: { contextWindow: cfg.contextWindow ?? entry?.contextWindow ?? contextWindow },
        defaultMaxTokens: maxTokens,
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

      const entry = catalog.get(options.model)
      // 旗舰版里同一个模型可能只认一种协议，协议不对上游会判 invalid_model_id。
      const useAnthropic = entry?.protocol === ANTHROPIC
      const base = credential.baseUrl.replace(/\/+$/, '')
      const url = base + (useAnthropic ? '/messages' : '/chat/completions')

      const headers = useAnthropic
        ? {
            'content-type': 'application/json',
            accept: 'text/event-stream',
            'user-agent': 'deepseek-harness/0.2.1-rc.2 (+https://github.com/deepseek-ai/deepseek-harness)',
            'x-api-key': credential.accessKey,
            authorization: 'Bearer ' + credential.accessKey,
            'anthropic-version': '2023-06-01',
          }
        : {
            'content-type': 'application/json',
            accept: 'text/event-stream',
            'user-agent': 'deepseek-harness/0.2.1-rc.2 (+https://github.com/deepseek-ai/deepseek-harness)',
            authorization: 'Bearer ' + credential.accessKey,
          }

      let body
      if (useAnthropic) {
        const built = buildAnthropicMessages(options.system, options.messages)
        body = {
          model: options.model,
          messages: built.messages,
          max_tokens: typeof options.maxTokens === 'number' && options.maxTokens > 0 ? options.maxTokens : defaultMaxTokens,
          stream: true,
        }
        if (built.system !== '') body.system = built.system
        const tools = buildAnthropicTools(options.tools)
        if (tools !== undefined) body.tools = tools
        if (typeof options.temperature === 'number') body.temperature = options.temperature
      } else {
        body = {
          model: options.model,
          messages: buildOpenAiMessages(options.system, options.messages),
          stream: true,
          stream_options: { include_usage: true },
        }
        const tools = buildOpenAiTools(options.tools)
        if (tools !== undefined) body.tools = tools
        if (typeof options.temperature === 'number') body.temperature = options.temperature
        if (typeof options.maxTokens === 'number' && options.maxTokens > 0) body.max_tokens = options.maxTokens
      }

      let response
      try {
        for (;;) {
        response = await fetch(url, {
          method: 'POST',
          headers,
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
        if (response.status === 400 && detail.includes('invalid_model_id')) {
          throw new Error('旗舰版网关不认这个模型 id（' + options.model + '）：' +
            '它可能只开放了另一种协议，或不在当前账号的模型目录里。' +
            (entry ? '当前目录里它的协议是 ' + entry.protocol + '。' : '') + ' 上游说明：' + detail)
        }
        throw new Error('千问办公模型通道返回 HTTP ' + response.status +
          (detail === '' ? '' : '：' + detail))
      }

      if (useAnthropic) {
        yield* anthropicChunks(response, requestSignal, settings.idleTimeoutMs ?? 90000)
        return
      }
      yield* streamChunks(response, requestSignal, settings.idleTimeoutMs ?? 90000)
    },
  }
}

export function apply(ctx, config) {
  const settings = { contextWindow: 200000, maxOutputTokens: 32768, ...config }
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

    const modelRows = () => providerModels().map(entry => {
      const cfg = models().get(entry.id, { inputModalities: defaultModalities(entry) })
      return {
        id: entry.id,
        name: entry.name,
        protocol: entry.protocol,
        vision: entry.vision === true,
        reasoning: entry.reasoning === true,
        defaultContextWindow: entry.contextWindow,
        ...cfg,
      }
    })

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
            models: modelRows(),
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
          models: modelRows(),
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
  return {changed:before?.accessKey !== after.accessKey, expiresBefore:new Date(before?.expiresAtMs ?? 0).toISOString(), expiresAfter:new Date(after.expiresAtMs).toISOString(), ...credentialManager.status()}
}

/** 供离线自测：解一次凭证（只回报结构，不回传密钥本体）。 */
export function __probeCredential() {
  const credential = loadCredential()
  if (!credential) throw new Error('磁盘上没有可读的千问办公凭证缓存')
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
