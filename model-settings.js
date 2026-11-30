// 每个模型的启用状态、上下文窗口、输入类型。
// 校验在写入时完成：非法值直接拒绝，不让坏配置落盘后引发整张模型目录作废。
export const DEFAULT_CONTEXT_WINDOW = 200000
export const MIN_CONTEXT_WINDOW = 1024
export const MAX_CONTEXT_WINDOW = 2000000
export const MODALITIES = ['text', 'image']

export function createModelSettings({load, save}) {
  const saved = load()
  let models = sanitizeAll(saved?.models ?? {})
  const persist = () => save({version: 1, models})
  return {
    list() { return {...models} },
    /** 返回该模型的有效配置；没有配置时用兜底值（兜底值来自模型目录）。 */
    get(id, fallback = {}) {
      const entry = models[id]
      return {
        enabled: entry ? entry.enabled !== false : true,
        contextWindow: entry?.contextWindow ?? fallback.contextWindow ?? null,
        inputModalities: entry?.inputModalities ?? fallback.inputModalities ?? ['text'],
      }
    },
    update(id, patch) {
      if (typeof id !== 'string' || id.trim() === '') throw Error('模型 id 不能为空')
      const next = {...(models[id] ?? {enabled: true, contextWindow: null, inputModalities: ['text']})}
      if (patch.enabled !== undefined) {
        if (typeof patch.enabled !== 'boolean') throw Error('启用状态必须是布尔值')
        next.enabled = patch.enabled
      }
      if (patch.contextWindow !== undefined) {
        if (patch.contextWindow === null) next.contextWindow = null
        else {
          const value = Number(patch.contextWindow)
          if (!Number.isInteger(value) || value < MIN_CONTEXT_WINDOW || value > MAX_CONTEXT_WINDOW) {
            throw Error(`上下文窗口必须是 ${MIN_CONTEXT_WINDOW}–${MAX_CONTEXT_WINDOW} 之间的整数`)
          }
          next.contextWindow = value
        }
      }
      if (patch.inputModalities !== undefined) {
        const list = Array.isArray(patch.inputModalities) ? [...new Set(patch.inputModalities)] : null
        if (!list || list.length === 0 || !list.every(m => MODALITIES.includes(m))) {
          throw Error('输入类型只能是 text 和/或 image')
        }
        next.inputModalities = list
      }
      models[id] = next
      persist()
      return {...models}
    },
    reset(id) { delete models[id]; persist(); return {...models} },
  }
}

function sanitizeAll(raw) {
  const out = {}
  for (const [id, entry] of Object.entries(raw ?? {})) {
    if (typeof id !== 'string' || !entry || typeof entry !== 'object') continue
    const clean = {enabled: entry.enabled !== false, contextWindow: null, inputModalities: ['text']}
    const cw = Number(entry.contextWindow)
    if (Number.isInteger(cw) && cw >= MIN_CONTEXT_WINDOW && cw <= MAX_CONTEXT_WINDOW) clean.contextWindow = cw
    const mods = Array.isArray(entry.inputModalities) ? [...new Set(entry.inputModalities)].filter(m => MODALITIES.includes(m)) : []
    if (mods.length) clean.inputModalities = mods
    out[id] = clean
  }
  return out
}
