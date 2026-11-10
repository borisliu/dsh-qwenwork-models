// OpenAI SSE -> Harness chunks. Completion is protocol-driven, never transport-EOF-driven.
export async function* streamChunks(response, signal, idleMs = 90000) {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('模型没有返回响应体')
  const decoder = new TextDecoder()
  let buffer = '', nextIndex = 0, active = null, terminal = false, finish = null, usage = null
  const tools = new Map()
  const abortError = () => signal?.reason ?? new DOMException('请求已取消', 'AbortError')
  const abort = () => { reader.cancel().catch(() => {}) }
  signal?.addEventListener('abort', abort, { once: true })
  function closeActive() {
    if (!active) return []
    const e = { type: 'block-end', index: active.index, block: { type: active.type, text: active.text } }
    active = null
    return [e]
  }
  function parse(line) {
    if (!line.trim() || line.startsWith(':')) return []
    if (!line.startsWith('data:')) throw new Error('模型返回的内容不是合法 SSE 数据')
    const value = line.slice(5).trim()
    if (value === '[DONE]') { terminal = true; return [] }
    let c
    try { c = JSON.parse(value) } catch { throw new Error('模型返回了损坏的 JSON 流事件') }
    if (c.error) throw new Error('模型流错误：' + String(c.error.message ?? c.error.code ?? 'unknown'))
    if (c.usage) usage = {
      inputTokens: Math.max(0, Number(c.usage.prompt_tokens ?? 0) - Number(c.usage.prompt_tokens_details?.cached_tokens ?? 0)), outputTokens: Number(c.usage.completion_tokens ?? 0),
      totalTokens: Number(c.usage.total_tokens ?? 0),
      cacheReadTokens: Number(c.usage.prompt_tokens_details?.cached_tokens ?? 0),
      reasoningTokens: Number(c.usage.completion_tokens_details?.reasoning_tokens ?? 0),
    }
    const choice = c.choices?.[0]
    if (!choice) return []
    if (choice.finish_reason) finish = choice.finish_reason
    const d = choice.delta ?? {}, out = []
    for (const [field, type] of [['reasoning_content','reasoning'], ['content','text']]) {
      const text = d[field]
      if (typeof text !== 'string' || !text) continue
      if (active?.type !== type) {
        out.push(...closeActive())
        active = { index: nextIndex++, type, text: '' }
        out.push({ type: 'block-start', index: active.index, blockType: type })
      }
      active.text += text
      out.push({ type: type + '-delta', index: active.index, text })
    }
    for (const call of d.tool_calls ?? []) {
      out.push(...closeActive())
      const pos = call.index ?? 0
      if (!tools.has(pos)) {
        const entry = { index: nextIndex++, id: call.id ?? '', name: '', args: '' }
        tools.set(pos, entry)
        out.push({ type: 'block-start', index: entry.index, blockType: 'tool-call' })
      }
      const entry = tools.get(pos)
      if (call.id) entry.id = call.id
      if (call.function?.name) entry.name += call.function.name
      const args = call.function?.arguments ?? ''
      entry.args += args
      if (entry.id && entry.name) out.push({ type: 'tool-call-delta', index: entry.index, id: entry.id, name: entry.name, argumentsDelta: args })
    }
    return out
  }
  try {
    while (!terminal) {
      if (signal?.aborted) throw abortError()
      let timer
      const read = await Promise.race([
        reader.read(),
        new Promise((_, reject) => { timer = setTimeout(() => { reject(new Error('模型流超过 ' + idleMs + 'ms 没有数据，已停止等待')); reader.cancel().catch(() => {}) }, idleMs) }),
      ]).finally(() => clearTimeout(timer))
      if (signal?.aborted) throw abortError()
      if (read.done) {
        buffer += decoder.decode()
        if (buffer.trim()) for (const c of parse(buffer.replace(/\r$/, ''))) yield c
        break
      }
      buffer += decoder.decode(read.value, { stream: true })
      let i
      while (!terminal && (i = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, i).replace(/\r$/, '')
        buffer = buffer.slice(i + 1)
        for (const c of parse(line)) yield c
      }
    }
    if (signal?.aborted) throw abortError()
    if (!terminal && !finish) throw new Error('模型连接在完成前断开，未收到完成标记')
    for (const c of closeActive()) yield c
    for (const e of (finish === 'length' ? [] : tools.values())) {
      if (!e.id || !e.name) throw new Error('模型返回了不完整的工具调用')
      try { JSON.parse(e.args || '{}') } catch { throw new Error('模型工具参数 JSON 不完整') }
      yield { type: 'block-end', index: e.index, block: { type: 'tool-call', id: e.id, name: e.name, arguments: e.args || '{}' } }
    }
    if (!nextIndex) throw new Error('模型返回空响应')
    if (usage) yield { type: 'usage', usage }
    yield { type: 'finish', reason: { kind: finish === 'length' ? 'max-tokens' : tools.size ? 'tool-calls' : 'stop' } }
  } finally {
    signal?.removeEventListener('abort', abort)
    reader.cancel().catch(() => {})
  }
}
