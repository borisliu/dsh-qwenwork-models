// 看护式保活：定时巡检，记录每次续签结果；失效只标记并提示，绝不自动登录或伪造身份。
export function createWatchdog({pool, now = Date.now, intervalMs = 60000, stateFile = null, onEvent = () => {}}) {
  let timer = null, running = false, lastRunAt = null, lastResult = null, failures = new Map(), consecutive = 0
  function snapshot() {
    return {
      enabled: true,
      intervalMs,
      lastRunAt: lastRunAt ? new Date(lastRunAt).toISOString() : null,
      lastResult,
      consecutiveFailures: consecutive,
      alarms: [...failures.values()].map(f => ({...f})),
    }
  }
  async function probeAccount(entry) {
    // 只读状态：不主动登录、不刷新网页令牌。
    const status = entry
    if (!status.enabled) return null
    if (status.state === 'disabled') return null
    if (status.state === 'expired') return {id: status.id, label: status.label, reason: '凭证已过期，需要重新登录或重新导入' }
    if (status.state === 'renewal-error') return {id: status.id, label: status.label, reason: status.lastRenewError ?? '续签失败'}
    if (status.lastRenewError) return {id: status.id, label: status.label, reason: status.lastRenewError}
    return null
  }
  async function run() {
    if (running) return snapshot()
    running = true
    const startedAt = now()
    try {
      if (pool.count()) await pool.tick()
      const statuses = pool.status()
      const alarms = []
      for (const entry of statuses.accounts) {
        const alarm = await probeAccount(entry)
        if (alarm) alarms.push(alarm)
      }
      failures = new Map(alarms.map(a => [a.id, {...a, at: new Date(startedAt).toISOString()}]))
      consecutive = alarms.length
      lastRunAt = startedAt
      lastResult = alarms.length === 0 ? 'healthy' : 'attention'
      if (alarms.length) onEvent({kind: 'accounts-need-attention', accounts: alarms})
      return snapshot()
    } catch (e) {
      consecutive += 1
      lastRunAt = startedAt
      lastResult = 'error'
      onEvent({kind: 'watchdog-error', message: e instanceof Error ? e.message : String(e)})
      return snapshot()
    } finally {
      running = false
    }
  }
  return {
    start() { if (timer) return; timer = setInterval(() => run().catch(() => {}), intervalMs); timer.unref?.(); run().catch(() => {}) },
    stop() { if (timer) { clearInterval(timer); timer = null } },
    run,
    status: snapshot,
  }
}
