// 旗舰版（premiumIam 专属部署）的内置模型目录。
//
// 网关不提供模型目录接口（/maas/v1/models 返回 404），所以清单只能来自客户端：
//  - 服务端下发的 chat-modes 目录有 9 个模型，其中 5 个走 OpenAI 兼容协议、
//    4 个走 Anthropic Messages 协议（同一个模型 id 在两种端点上表现不同）。
//  - 桌面端把服务端下发的原始目录写进自己的日志，这里能把它读回来，
//    用于发现内置表之外的新模型、刷新显示名与上下文窗口。
//
// 内置表里的协议与视觉能力都是真机探过的结论，日志里的 is_vl 只作为新模型的线索：
// Anthropic 端点实测拒绝图片入参（上游 400），所以那一路的视觉一律按不支持处理。
import { readdirSync, readFileSync, statSync, existsSync, openSync } from 'node:fs'
import path from 'node:path'
import { DESKTOP_ROAMING } from './safe-storage.js'

export const OPENAI = 'openai'
export const ANTHROPIC = 'anthropic'

/**
 * 实测结论：id、显示名、协议、视觉、推理、上下文窗口、输出上限。
 *
 * maxOutputTokens 的来源：
 *  - deepseek / glm 四个模型取 dsh-xdpool 对同名模型声明的值（同一类上游）。
 *  - Qwen 系列在 xdpool 里没有对应项，取 xdpool 在 1M 上下文模型上的常见值 64000。
 *  - 这些是「上限」不是预占；实测 9 个模型均接受 128000，取小值只会更保守。
 *
 * reasoning 标志：deepseek / glm 四个模型实测会产出 reasoning token，
 * 原先标 false 与实测不符。
 */
export const FLAGSHIP_MODELS = [
  { id: 'pro', name: '高级 Pro', protocol: OPENAI, vision: false, reasoning: true, contextWindow: 1000000, maxOutputTokens: 64000 },
  { id: 'flash', name: '标准 Standard', protocol: ANTHROPIC, vision: false, reasoning: true, contextWindow: 1000000, maxOutputTokens: 64000 },
  { id: 'qwen4-max', name: 'Qwen4-Max', protocol: ANTHROPIC, vision: false, reasoning: true, contextWindow: 1000000, maxOutputTokens: 64000 },
  { id: 'qwen3.8-max-preview', name: 'Qwen3.8-Max', protocol: ANTHROPIC, vision: false, reasoning: true, contextWindow: 1000000, maxOutputTokens: 64000 },
  { id: 'qwen3.8-flash', name: 'Qwen3.8-Flash', protocol: ANTHROPIC, vision: false, reasoning: true, contextWindow: 1000000, maxOutputTokens: 64000 },
  { id: 'deepseek-v4-pro', name: 'Deepseek-V4-Pro', protocol: OPENAI, vision: true, reasoning: true, contextWindow: 1000000, maxOutputTokens: 128000 },
  { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', protocol: OPENAI, vision: true, reasoning: true, contextWindow: 1000000, maxOutputTokens: 128000 },
  { id: 'glm-5.3', name: 'GLM-5.3', protocol: OPENAI, vision: false, reasoning: true, contextWindow: 1000000, maxOutputTokens: 64000 },
  { id: 'glm-5.3-flash', name: 'GLM-5.3-Flash', protocol: OPENAI, vision: true, reasoning: true, contextWindow: 1000000, maxOutputTokens: 131072 },
]

/** 桌面端日志目录：logs/<时间戳>/main.log。 */
function logsRoot() {
  return path.join(DESKTOP_ROAMING, 'logs')
}

/** 最新的 main.log 路径；没有就返回 null。 */
export function latestDesktopLog() {
  const root = logsRoot()
  if (!existsSync(root)) return null
  let best = null
  let bestTime = 0
  for (const dir of readdirSync(root)) {
    const file = path.join(root, dir, 'main.log')
    try {
      const st = statSync(file)
      if (st.isFile() && st.mtimeMs > bestTime) { bestTime = st.mtimeMs; best = file }
    } catch {
      // 没有 main.log 的目录直接跳过。
    }
  }
  return best
}

/** 只读文件尾部，避免桌面端日志很大时把内存吃满。 */
function readTail(file, maxBytes = 16 * 1024 * 1024) {
  const size = statSync(file).size
  if (size <= maxBytes) return readFileSync(file, 'utf8')
  const fd = openSync(file, 'r')
  try {
    const buf = Buffer.alloc(maxBytes)
    fd.readSync(buf, 0, maxBytes, size - maxBytes)
    return buf.toString('utf8')
  } finally {
    fd.closeSync()
  }
}

/**
 * 从桌面端日志里解析服务端下发的模型目录。
 * 日志里存的是原始 JSON：{"icon_url":…,"key":"<id>","i18n":{…},"enable":true,…,"format":"openai/chat-completions"}
 */
export function parseDesktopCatalog(text) {
  const out = []
  const starts = []
  let idx = text.indexOf('{"icon_url":')
  while (idx !== -1) { starts.push(idx); idx = text.indexOf('{"icon_url":', idx + 10) }
  for (let i = 0; i < starts.length; i++) {
    const chunk = text.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : starts[i] + 4000)
    const pick = (re) => { const m = chunk.match(re); return m ? m[1] : '' }
    const key = pick(/"key":"([^"]+)"/)
    if (!key) continue
    const enable = pick(/"enable":(true|false)/)
    if (enable === 'false') continue
    const format = pick(/"format":"([^"]+)"/)
    const protocol = format.includes('anthropic') ? ANTHROPIC : format.includes('openai') ? OPENAI : ''
    const maxInput = Number(pick(/"max_input_tokens":(\d+)/))
    out.push({
      id: key,
      name: pick(/"display_name":\{"en":"[^"]*","zh":"([^"]+)"/) || pick(/"display_name":\{"en":"([^"]+)"/) || key,
      protocol,
      vision: pick(/"is_vl":(true|false)/) === 'true',
      reasoning: pick(/"is_reasoning":(true|false)/) === 'true',
      contextWindow: Number.isInteger(maxInput) && maxInput > 0 ? maxInput : 0,
    })
  }
  return out
}

/** 读桌面端日志里的目录；读不到就返回空数组，不影响内置表。 */
export function readDesktopCatalog() {
  try {
    const file = latestDesktopLog()
    if (!file) return []
    return parseDesktopCatalog(readTail(file))
  } catch {
    return []
  }
}

/**
 * 合并目录：内置表是基线（协议与视觉为实测结论），
 * 桌面端目录用于补新模型、刷新显示名与上下文窗口。
 */
export function mergeCatalog(builtin = FLAGSHIP_MODELS, desktop = []) {
  const merged = new Map()
  for (const m of builtin) merged.set(m.id, { ...m, source: 'builtin' })
  for (const d of desktop) {
    const base = merged.get(d.id)
    if (base) {
      merged.set(d.id, {
        ...base,
        name: d.name || base.name,
        contextWindow: d.contextWindow > 0 ? d.contextWindow : base.contextWindow,
        reasoning: base.reasoning || d.reasoning,
      })
      continue
    }
    if (!d.protocol) continue
    merged.set(d.id, {
      id: d.id,
      name: d.name,
      protocol: d.protocol,
      // Anthropic 端点实测拒绝图片入参，新模型一律先按纯文本对待。
      vision: d.protocol === OPENAI ? d.vision : false,
      reasoning: d.reasoning,
      contextWindow: d.contextWindow > 0 ? d.contextWindow : 1000000,
      source: 'desktop',
    })
  }
  return [...merged.values()]
}

/** 目录实例：list() 给出模型清单，get(id) 取单个模型。 */
export function createCatalog({ readDesktop = readDesktopCatalog } = {}) {
  let models = mergeCatalog(FLAGSHIP_MODELS, [])
  let refreshed = false
  return {
    list() { return models.map(m => ({ ...m })) },
    get(id) { const m = models.find(entry => entry.id === id); return m ? { ...m } : null },
    /** 首次调用时才去读桌面端日志，避免插件启动时做多余 IO。 */
    refresh() {
      if (refreshed) return models
      refreshed = true
      try {
        models = mergeCatalog(FLAGSHIP_MODELS, readDesktop() ?? [])
      } catch {
        // 目录读不出来就继续用内置表。
      }
      return models
    },
  }
}
