// Same exchange contract as the desktop: POST /v1/access-tokens/exchange {ttl_ms}.
// Renewed credentials stay in this process; never modify the desktop's credential files.
export function createCredentialManager({read, fetchImpl = fetch, now = Date.now, marginMs = 300000, cooldownMs = 60000, onUpdate = () => {}}) {
  let current = null, flight = null, blockedUntil = 0, lastError = null, renewedAt = null
  function sync() {
    const disk = read()
    if (!current || disk.identity !== current.identity || disk.expiresAtMs > current.expiresAtMs) {
      current = disk; blockedUntil = 0; lastError = null
    }
    return current
  }
  function valid(c) { return c && c.expiresAtMs > now() + 15000 }
  async function renew(c) {
    if (flight) return flight
    if (now() < blockedUntil) {
      if (valid(c)) return c
      throw new Error(lastError ?? '凭证续签暂时冷却中，请稍后重试')
    }
    flight = Promise.resolve().then(async () => {
      try {
        if (!valid(c)) throw new Error('原凭证已过期，无法交换新凭证；请在千问办公发一句话恢复登录凭证')
        const url = new URL(c.baseUrl)
        if (url.protocol !== 'https:' || !(url.hostname === 'qwenwork.cn' || url.hostname.endsWith('.qwenwork.cn') || url.hostname === 'maas.xiaoluozi.cn')) throw new Error('拒绝向未知域名发送续签凭证')
        url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '') + '/v1/access-tokens/exchange'
        url.search = ''; url.hash = ''
        const r = await fetchImpl(url, {method:'POST', redirect:'error', headers:{authorization:'Bearer '+c.accessKey,'content-type':'application/json',accept:'application/json','user-agent':'deepseek-harness/0.2.1-rc.2 (+https://github.com/deepseek-ai/deepseek-harness)'}, body:JSON.stringify({ttl_ms:c.ttlMs || 7200000}), signal:AbortSignal.timeout(15000)})
        if (!r.ok) { await r.body?.cancel(); throw new Error(r.status === 401 || r.status === 403 ? '续签授权已失效，请在千问办公重新登录或发一句话恢复凭证' : '续签接口返回 HTTP '+r.status) }
        const data = await r.json()
        const expiry = data.expires_at
        if (typeof data.access_token !== 'string' || !data.access_token || !Number.isFinite(expiry) || expiry <= now()+marginMs) throw new Error('续签接口返回无效凭证或有效期过短')
        const next = {...c, accessKey:data.access_token, expiresAtMs:expiry}
        // Do not install a result issued for an identity which changed during exchange.
        const latest = read()
        if (latest.identity !== c.identity) { current=latest; throw new Error('续签期间账号已切换，请重试') }
        onUpdate(next)
        current=next; renewedAt=now(); lastError=null; blockedUntil=0
        return next
      } catch (e) {
        lastError=e instanceof Error ? e.message : '续签失败'; blockedUntil=now()+cooldownMs
        if (valid(c)) return c
        throw new Error(lastError)
      } finally { flight=null }
    })
    return flight
  }
  return {
    async get({force=false}={}) { const c=sync(); if (force || c.expiresAtMs <= now()+marginMs) return renew(c); return c },
    status() {return {autoRenew:true,renewing:!!flight,renewedAt:renewedAt ? new Date(renewedAt).toISOString():null,lastRenewError:lastError,retryAfter:blockedUntil>now()?new Date(blockedUntil).toISOString():null}},
  }
}
