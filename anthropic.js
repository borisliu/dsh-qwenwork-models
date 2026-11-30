// Anthropic Messages 的 SSE → Harness 的 StreamChunk。
//
// 旗舰版里有 4 个模型（Qwen4-Max、Qwen3.8-Max/Flash、标准）只认 Anthropic 协议，
// 走 OpenAI 兼容端点会被上游判成 invalid_model_id，所以这一路必须自己解析。
//
// 上游事件：ping / message_start / content_block_start / content_block_delta /
// content_block_stop / message_delta / message_stop。
// 产出的 chunk 词汇表与 stream.js（OpenAI 那一路）保持一致，
// 这样 Harness 侧的适配器不需要区分协议。
export async function* anthropicChunks(response, signal, idleMs = 90000) {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('模型没有返回响应体')
  const decoder = new TextDecoder()
  let buffer = ''
  let terminal = false
  let finish = null
  let usage = null
  let nextIndex = 0
  const blocks = new Map()

  const abortError = () => signal?.reason ?? new DOMException('请求已取消', 'AbortError')
  const abort = () => { reader.cancel().catch(() => {}) }
  signal?.addEventListener('abort', abort, { once: true })

  function closeBlock(index) {
    const block = blocks.get(index)
    if (!block) return []
    // 工具调用的 block-end 统一在流结束时补齐，和 OpenAI 那一路的时序保持一致，
    // 所以这里不能把它从表里删掉。
    if (block.type === 'tool-call') return []
    blocks.delete(index)
    if (block.type === 'reasoning') return [{ type: 'block-end', index, block: { type: 'reasoning', text: block.text } }]
    return [{ type: 'block-end', index, block: { type: 'text', text: block.text } }]
  }

  function handle(event) {
    const out = []
    if (!event || typeof event !== 'object') return out
    switch (event.type) {
      case 'ping':
        return out
      case 'message_start': {
        const u = event.message?.usage
        if (u) {
          usage = {
            inputTokens: Number(u.input_tokens ?? 0),
            outputTokens: Number(u.output_tokens ?? 0),
            totalTokens: Number(u.input_tokens ?? 0) + Number(u.output_tokens ?? 0),
            cacheReadTokens: Number(u.cache_read_input_tokens ?? 0),
            reasoningTokens: 0,
          }
        }
        return out
      }
      case 'content_block_start': {
        const index = Number(event.index ?? nextIndex)
        const block = event.content_block ?? {}
        if (block.type === 'thinking' || block.type === 'redacted_thinking') {
          blocks.set(index, { type: 'reasoning', text: '' })
          out.push({ type: 'block-start', index, blockType: 'reasoning' })
          return out
        }
        if (block.type === 'tool_use') {
          blocks.set(index, { type: 'tool-call', id: String(block.id ?? ''), name: String(block.name ?? ''), args: '' })
          out.push({ type: 'block-start', index, blockType: 'tool-call' })
          return out
        }
        blocks.set(index, { type: 'text', text: '' })
        out.push({ type: 'block-start', index, blockType: 'text' })
        return out
      }
      case 'content_block_delta': {
        const index = Number(event.index ?? 0)
        const delta = event.delta ?? {}
        const block = blocks.get(index)
        if (!block) return out
        if (delta.type === 'thinking_delta') {
          const text = String(delta.thinking ?? '')
          if (text === '') return out
          block.text += text
          out.push({ type: 'reasoning-delta', index, text })
          return out
        }
        if (delta.type === 'text_delta') {
          const text = String(delta.text ?? '')
          if (text === '') return out
          block.text += text
          out.push({ type: 'text-delta', index, text })
          return out
        }
        if (delta.type === 'input_json_delta') {
          const args = String(delta.partial_json ?? '')
          if (args === '') return out
          block.args += args
          out.push({ type: 'tool-call-delta', index, id: block.id, name: block.name, argumentsDelta: args })
          return out
        }
        // signature_delta 之类的元信息不影响正文，忽略。
        return out
      }
      case 'content_block_stop': {
        out.push(...closeBlock(Number(event.index ?? 0)))
        return out
      }
      case 'message_delta': {
        if (event.delta?.stop_reason) finish = String(event.delta.stop_reason)
        const u = event.usage
        if (u) {
          const inputTokens = Number(u.input_tokens ?? usage?.inputTokens ?? 0)
          const outputTokens = Number(u.output_tokens ?? usage?.outputTokens ?? 0)
          usage = {
            inputTokens,
            outputTokens,
            totalTokens: inputTokens + outputTokens,
            cacheReadTokens: Number(u.cache_read_input_tokens ?? usage?.cacheReadTokens ?? 0),
            reasoningTokens: usage?.reasoningTokens ?? 0,
          }
        }
        return out
      }
      case 'message_stop':
        terminal = true
        return out
      case 'error':
        throw new Error('模型流错误：' + String(event.error?.message ?? event.error?.type ?? 'unknown'))
      default:
        return out
    }
  }

  function parseLine(line) {
    if (!line.trim() || line.startsWith(':')) return []
    // Anthropic 的事件名和 data 里的 type 是重复的，event: 行直接忽略。
    if (line.startsWith('event:')) return []
    if (!line.startsWith('data:')) throw new Error('模型返回的内容不是合法 SSE 数据')
    const value = line.slice(5).trim()
    if (value === '[DONE]') { terminal = true; return [] }
    let parsed
    try { parsed = JSON.parse(value) } catch { throw new Error('模型返回了损坏的 JSON 流事件') }
    if (parsed?.error) throw new Error('模型流错误：' + String(parsed.error.message ?? parsed.error.code ?? 'unknown'))
    return handle(parsed)
  }

  try {
    while (!terminal) {
      if (signal?.aborted) throw abortError()
      let timer
      const read = await Promise.race([
        reader.read(),
        new Promise((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error('模型流超过 ' + idleMs + 'ms 没有数据，已停止等待'))
            reader.cancel().catch(() => {})
          }, idleMs)
        }),
      ]).finally(() => clearTimeout(timer))
      if (signal?.aborted) throw abortError()
      if (read.done) {
        buffer += decoder.decode()
        if (buffer.trim()) for (const c of parseLine(buffer.replace(/\r$/, ''))) yield c
        break
      }
      buffer += decoder.decode(read.value, { stream: true })
      let i
      while (!terminal && (i = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, i).replace(/\r$/, '')
        buffer = buffer.slice(i + 1)
        for (const c of parseLine(line)) yield c
      }
    }
    if (signal?.aborted) throw abortError()
    if (!terminal && !finish) throw new Error('模型连接在完成前断开，未收到完成标记')

    // 工具调用的 block-end 统一在流结束时补齐，和 OpenAI 那一路的时序保持一致。
    for (const [index, block] of [...blocks.entries()]) {
      if (block.type !== 'tool-call') continue
      blocks.delete(index)
      if (!block.id || !block.name) throw new Error('模型返回了不完整的工具调用')
      let args = block.args
      if (args === '') args = '{}'
      try { JSON.parse(args) } catch { throw new Error('模型工具参数 JSON 不完整') }
      yield { type: 'block-end', index, block: { type: 'tool-call', id: block.id, name: block.name, arguments: args } }
    }
    if (usage) yield { type: 'usage', usage }
    const kind = finish === 'max_tokens' ? 'max-tokens' : finish === 'tool_use' ? 'tool-calls' : 'stop'
    yield { type: 'finish', reason: { kind } }
  } finally {
    signal?.removeEventListener('abort', abort)
    reader.cancel().catch(() => {})
  }
}
