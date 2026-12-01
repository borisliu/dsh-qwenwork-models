// 用桌面端的登录态换一张新的 MaaS 凭证。
//
// 桌面端每次需要模型凭证时都会走这条路：
//   POST {apiOrigin}/api/desktop-sessions
//     Authorization: Bearer <登录态 token>
//     X-QwenWork-* 客户端身份头
//     {"session_id":"<user.id>"}
//   → 201 {access_token, expires_at_ms, ttl_ms, session_id, base_url}
//
// 为什么插件要自己走一遍：磁盘缓存里的凭证只有约 2 小时有效期，
// 客户端一关就过期，而过期的凭证连续签接口都救不回来（exchange 也返回 401）。
// 登录态本身是长期的（实测 3 天以上），所以用登录态重新签发，插件才能在客户端没开时继续工作。
// 这里只读桌面端的登录态，不写回任何桌面端文件。
import { createHash } from 'node:crypto'
import { readDesktopAuth } from './safe-storage.js'
import { desktopIdentityHeaders } from './desktop-identity.js'

/**
 * 客户端身份头：网关据此识别调用方，缺了会被判成签名不合法。
 *
 * 这里描述的是签发登录态的那个桌面端，而不是当前跑插件的机器：
 * Windows 版千问办公发的是 win32/x64/2.2.1/qwork，这里保持原样不动。
 */
export function clientIdentityHeaders(appVersion = '2.2.1', releaseVersion = '26112207') {
  return {
    'X-QwenWork-Version': appVersion,
    'X-QwenWork-Release-Version': releaseVersion,
    'X-QwenWork-Build': releaseVersion,
    'X-QwenWork-Platform': 'win32',
    'X-QwenWork-Arch': 'x64',
    'X-QwenWork-Channel': 'stable',
    'X-QwenWork-App-Mode': 'qwork',
  }
}

/**
 * 按运行平台给出客户端身份头。
 *
 * - Windows / Linux：沿用固定的 Windows 身份（历史行为不变）。
 * - macOS：照抄本机桌面端发过的那一组（日志 → 本机文件 → 兜底），
 *   因为 macOS 版桌面端发的是 darwin/arm64/standard，和 Windows 那组不一样。
 */
export function sessionIdentityHeaders(platform = process.platform) {
  if (platform !== 'darwin') return clientIdentityHeaders()
  return desktopIdentityHeaders()
}

/**
 * 账号指纹：和桌面端用同一个算法（sha256(host\0签发地址\0用户 id) 取前 16 位），
 * 这样「磁盘缓存里的凭证」和「刚签发的凭证」在插件看来属于同一个账号，不会互相顶掉。
 */
export function identityFingerprint(mintUrl, userId) {
  return createHash('sha256').update(`host\0${mintUrl}\0${userId}`).digest('hex').slice(0, 16)
}

/** 把签发接口的错误翻译成人能看懂的话。 */
function explain(status, body) {
  const detail = String(body ?? '').slice(0, 200)
  switch (status) {
    case 401:
    case 403:
      return '签发接口拒绝了登录态（HTTP ' + status + '）：请在千问办公重新登录。' + (detail ? ' 上游：' + detail : '')
    case 404:
      return '该部署没有开放桌面端签发接口（HTTP 404）：请在千问办公里发一句话，让它自己签发凭证。'
    case 503:
      return '该部署未开启桌面端签发能力（HTTP 503）：请在千问办公里发一句话，让它自己签发凭证。'
    default:
      return '签发接口返回 HTTP ' + status + (detail ? '：' + detail : '')
  }
}

/**
 * 创建签发器。readAuth 可注入，便于离线测试。
 * mint() 返回插件内部统一的凭证形状。
 */
export function createMinter({ readAuth = readDesktopAuth, fetchImpl = fetch, headers = clientIdentityHeaders() } = {}) {
  return {
    async mint() {
      const auth = readAuth()
      const mintUrl = auth.apiOrigin + '/api/desktop-sessions'
      let response
      try {
        response = await fetchImpl(mintUrl, {
          method: 'POST',
          headers: {
            ...headers,
            Authorization: 'Bearer ' + auth.token,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify(auth.userId ? { session_id: auth.userId } : {}),
          signal: AbortSignal.timeout(15000),
        })
      } catch (cause) {
        throw new Error('连不上千问办公的签发接口（' + mintUrl + '）：' +
          (cause instanceof Error ? cause.message : String(cause)))
      }
      const text = await response.text().catch(() => '')
      if (!response.ok) throw new Error(explain(response.status, text))
      let data
      try {
        data = JSON.parse(text)
      } catch {
        throw new Error('签发接口返回的不是合法 JSON。')
      }
      if (typeof data.access_token !== 'string' || data.access_token === '') {
        throw new Error('签发接口返回了空的访问凭证。')
      }
      const baseUrl = (typeof data.base_url === 'string' && data.base_url.trim() !== ''
        ? data.base_url.trim()
        : auth.apiOrigin).replace(/\/+$/, '')
      const expiresAtMs = typeof data.expires_at_ms === 'number' ? data.expires_at_ms : 0
      const ttlMs = typeof data.ttl_ms === 'number' ? data.ttl_ms : 7200000
      const fingerprint = identityFingerprint(mintUrl, auth.userId)
      const sessionId = String(data.session_id ?? '')
      return {
        accessKey: data.access_token,
        baseUrl: baseUrl.endsWith('/v1') ? baseUrl : baseUrl + '/v1',
        expiresAtMs,
        ttlMs,
        identity: fingerprint + '|' + sessionId,
        accountIdentity: fingerprint,
        maasSessionId: sessionId,
        accountIdentityHint: auth.userId,
        userName: auth.userName,
        tier: auth.tier,
        planId: auth.planId,
      }
    },
  }
}
