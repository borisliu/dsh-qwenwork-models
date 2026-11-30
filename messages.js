// Harness 的消息形状 → 上游协议的转换。
// 两种上游协议对同一份 Harness 消息的要求不同：
//  - OpenAI 兼容端点：content 是字符串或 [{type:'text'|'image_url',…}]，工具调用用 tool_calls。
//  - Anthropic Messages：system 单独顶层，content 是块数组，工具调用用 tool_use 块，
//    工具结果要作为 user 消息里的 tool_result 块回传。
// 图片块的形状在不同版本里不一样，这里把见过的几种都认下来，认不出就当纯文本处理。

/** 把 Harness 的 content 摊平成片段数组。 */
export function contentParts(content) {
  if (typeof content === 'string') return content === '' ? [] : [{ type: 'text', text: content }]
  if (!Array.isArray(content)) return []
  return content.filter(part => part && typeof part === 'object')
}

/** 片段里的纯文本。 */
export function textOf(content) {
  if (typeof content === 'string') return content
  return contentParts(content)
    .filter(part => part?.type === 'text' && typeof part.text === 'string')
    .map(part => part.text)
    .join('')
}

/** 取出工具调用的参数文本（上游给的是 JSON 字符串）。 */
export function argumentsText(call) {
  const raw = call?.arguments
  if (typeof raw === 'string') return raw
  if (raw === undefined || raw === null) return '{}'
  try {
    return JSON.stringify(raw)
  } catch {
    return '{}'
  }
}

/**
 * 图片片段归一化。
 * 返回 {kind:'base64', mediaType, data} 或 {kind:'url', url}，认不出返回 null。
 */
export function imageOf(part) {
  if (!part) return null
  if (part.type === 'image_url') {
    const url = typeof part.image_url === 'string' ? part.image_url : part.image_url?.url
    return fromUrl(url)
  }
  if (part.type !== 'image') return null
  if (part.source && typeof part.source === 'object') {
    const source = part.source
    if (source.type === 'base64' && typeof source.data === 'string') {
      return { kind: 'base64', mediaType: String(source.media_type ?? 'image/png'), data: source.data }
    }
    if (typeof source.url === 'string') return fromUrl(source.url)
  }
  const raw = part.image
  if (typeof raw === 'string') return fromUrl(raw)
  if (raw && typeof raw === 'object') {
    if (typeof raw.url === 'string') return fromUrl(raw.url)
    if (typeof raw.data === 'string') {
      return { kind: 'base64', mediaType: String(raw.mediaType ?? raw.media_type ?? 'image/png'), data: raw.data }
    }
  }
  return null
}

function fromUrl(url) {
  if (typeof url !== 'string' || url === '') return null
  const match = /^data:([^;,]+);base64,(.+)$/s.exec(url)
  if (match) return { kind: 'base64', mediaType: match[1], data: match[2] }
  return { kind: 'url', url }
}

/** OpenAI 兼容端点的 content 片段。 */
export function toOpenAiPart(part) {
  if (part?.type === 'text') return { type: 'text', text: String(part.text ?? '') }
  if (part?.type === 'tool-call') return null
  if (part?.type === 'reasoning') return null
  const image = imageOf(part)
  if (!image) return null
  const url = image.kind === 'base64'
    ? `data:${image.mediaType};base64,${image.data}`
    : image.url
  return { type: 'image_url', image_url: { url } }
}

/** Anthropic Messages 的 content 片段。 */
export function toAnthropicPart(part) {
  if (part?.type === 'text') return { type: 'text', text: String(part.text ?? '') }
  if (part?.type === 'tool-call') {
    let input = {}
    try {
      input = JSON.parse(argumentsText(part) || '{}')
    } catch {
      input = {}
    }
    return { type: 'tool_use', id: String(part.id ?? ''), name: String(part.name ?? ''), input }
  }
  if (part?.type === 'reasoning') return null
  const image = imageOf(part)
  if (!image) return null
  if (image.kind === 'base64') {
    return { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } }
  }
  return { type: 'image', source: { type: 'url', url: image.url } }
}

/** OpenAI 兼容端点的 messages。 */
export function buildOpenAiMessages(system, messages) {
  const out = []
  if (typeof system === 'string' && system !== '') out.push({ role: 'system', content: system })

  for (const message of messages ?? []) {
    const role = message?.role
    if (role === 'system' || role === 'developer') {
      const text = textOf(message.content)
      if (text !== '') out.push({ role: 'system', content: text })
      continue
    }
    if (role === 'tool') {
      out.push({
        role: 'tool',
        tool_call_id: String(message.toolCallId ?? ''),
        content: textOf(message.content),
      })
      continue
    }
    if (role === 'assistant') {
      const parts = contentParts(message.content)
      const text = textOf(message.content)
      const calls = parts.filter(part => part?.type === 'tool-call')
      const reasoning = parts.filter(part => part?.type === 'reasoning').map(part => part.text ?? '').join('')
      const entry = { role: 'assistant', content: text, ...(reasoning ? { reasoning_content: reasoning } : {}) }
      if (calls.length > 0) {
        entry.tool_calls = calls.map(call => ({
          id: String(call.id ?? ''),
          type: 'function',
          function: {
            name: String(call.name ?? ''),
            arguments: argumentsText(call),
          },
        }))
      }
      out.push(entry)
      continue
    }
    const content = contentParts(message.content)
      .map(part => toOpenAiPart(part))
      .filter(Boolean)
    if (content.length === 0) {
      const text = textOf(message.content)
      if (text === '') continue
      out.push({ role: 'user', content: text })
      continue
    }
    out.push({ role: 'user', content })
  }
  return out
}

/** Anthropic Messages 的 messages（system 单独顶层）。 */
export function buildAnthropicMessages(system, messages) {
  const systemText = typeof system === 'string' && system !== '' ? [system] : []
  const out = []
  const push = (role, blocks) => {
    if (!blocks.length) return
    const last = out[out.length - 1]
    if (last && last.role === role) {
      last.content.push(...blocks)
      return
    }
    out.push({ role, content: blocks })
  }

  for (const message of messages ?? []) {
    const role = message?.role
    if (role === 'system' || role === 'developer') {
      const text = textOf(message.content)
      if (text !== '') systemText.push(text)
      continue
    }
    if (role === 'tool') {
      push('user', [{
        type: 'tool_result',
        tool_use_id: String(message.toolCallId ?? ''),
        content: textOf(message.content),
      }])
      continue
    }
    if (role === 'assistant') {
      const blocks = contentParts(message.content)
        .map(part => toAnthropicPart(part))
        .filter(Boolean)
      push('assistant', blocks)
      continue
    }
    const blocks = contentParts(message.content)
      .map(part => toAnthropicPart(part))
      .filter(Boolean)
    push('user', blocks)
  }

  const systemBody = systemText.join('\n\n')
  return { system: systemBody, messages: out }
}
/** OpenAI 兼容端点的 tools。 */
export function buildOpenAiTools(tools) {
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

/** Anthropic Messages 的 tools。 */
export function buildAnthropicTools(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined
  return tools.map(tool => ({
    name: tool.name,
    description: tool.description ?? '',
    input_schema: tool.parameters ?? { type: 'object', properties: {} },
  }))
}
