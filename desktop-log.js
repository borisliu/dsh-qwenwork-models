// 桌面端日志的定位。
//
// 千问办公把服务端下发的原始模型目录、以及它自己发出的请求身份头都写进自己的日志，
// 插件靠读它来补全模型目录、还原客户端身份。这两个用途共用同一套定位逻辑，
// 所以单独成文件，避免各处各写一份路径拼接。
import { readdirSync, readFileSync, statSync, existsSync, openSync } from 'node:fs'
import path from 'node:path'
import { DESKTOP_ROAMING } from './safe-storage.js'

/** 桌面端日志目录：logs/<时间戳>/main.log。 */
export function logsRoot(desktopDir = DESKTOP_ROAMING) {
  return path.join(desktopDir, 'logs')
}

/** 最新的 main.log 路径；没有就返回 null。 */
export function latestDesktopLog(desktopDir = DESKTOP_ROAMING) {
  const root = logsRoot(desktopDir)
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
export function readTail(file, maxBytes = 16 * 1024 * 1024) {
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
