// 客户端身份头：网关据此识别调用方。
//
// 这里描述的是「签发登录态的那个桌面端」，而不是当前跑插件的机器：
//  - Windows 版千问办公发的是 win32 / x64 / 2.2.1 / qwork；
//  - macOS 版发的是 darwin / arm64 / 2.3.0 / standard。
// 登录态是本机桌面端签的，所以照抄它自己发过的那一组头最稳妥，
// 不然桌面端升级后版本号一变就可能对不上。
//
// 取值优先级：
//  1. 桌面端最新日志里的 X-QwenWork-* 头：那就是桌面端自己发的那一组，最忠实；
//  2. 本机的 versions.json + Info.plist：桌面端没留下日志时从文件里读；
//  3. 常量兜底。
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { DESKTOP_ROAMING } from './safe-storage.js'
import { latestDesktopLog, readTail } from './desktop-log.js'

/** 需要照抄的客户端身份头。 */
export const IDENTITY_HEADERS = [
  'X-QwenWork-Version',
  'X-QwenWork-Release-Version',
  'X-QwenWork-Build',
  'X-QwenWork-Platform',
  'X-QwenWork-Arch',
  'X-QwenWork-Channel',
  'X-QwenWork-App-Mode',
]

/** macOS 桌面端 2.3.0 的兜底身份（前两项随桌面端版本变化，只作最后兜底）。 */
export const MACOS_FALLBACK_IDENTITY = {
  'X-QwenWork-Version': '2.3.0',
  'X-QwenWork-Release-Version': '2.3.0-26113001',
  'X-QwenWork-Build': '26113001',
  'X-QwenWork-Platform': 'darwin',
  'X-QwenWork-Arch': 'arm64',
  'X-QwenWork-Channel': 'stable',
  'X-QwenWork-App-Mode': 'standard',
}

/**
 * 从桌面端日志里取它自己发过的身份头。
 * 日志里每条请求都带这一组头，取最后一次出现的值。
 */
export function identityFromLog(desktopDir = DESKTOP_ROAMING) {
  try {
    const file = latestDesktopLog(desktopDir)
    if (!file) return null
    const text = readTail(file, 4 * 1024 * 1024)
    const found = {}
    for (const name of IDENTITY_HEADERS) {
      const re = new RegExp('"' + name + '":"([^"]*)"', 'g')
      const hits = text.match(re)
      if (!hits || hits.length === 0) continue
      const value = hits[hits.length - 1].match(new RegExp('"' + name + '":"([^"]*)"'))
      if (value) found[name] = value[1]
    }
    // 只认 macOS 桌面端自己发的头：日志里可能混着别的客户端的请求。
    if (found['X-QwenWork-Platform'] !== 'darwin') return null
    return Object.keys(found).length > 0 ? found : null
  } catch {
    return null
  }
}

/**
 * 从本机的桌面端文件里读身份信息：versions.json 给版本与架构，
 * Info.plist 给构建号（Release-Version 的后半段）。
 */
export function identityFromFiles(desktopDir = DESKTOP_ROAMING) {
  try {
    const file = path.join(desktopDir, 'versions.json')
    if (!existsSync(file)) return null
    const info = JSON.parse(readFileSync(file, 'utf8'))
    const version = typeof info.qoderwork === 'string' ? info.qoderwork.trim() : ''
    if (!version) return null
    const build = appBundleBuild()
    const arch = typeof info.arch === 'string' && info.arch ? info.arch : process.arch
    const identity = {
      'X-QwenWork-Version': version,
      'X-QwenWork-Release-Version': build ? version + '-' + build : version,
      'X-QwenWork-Build': build,
      'X-QwenWork-Platform': 'darwin',
      'X-QwenWork-Arch': arch,
      'X-QwenWork-Channel': 'stable',
      'X-QwenWork-App-Mode': 'standard',
    }
    if (!identity['X-QwenWork-Build']) delete identity['X-QwenWork-Build']
    return identity
  } catch {
    return null
  }
}

/** 本机桌面端 app bundle 的构建号（Info.plist 的 CFBundleVersion）。 */
export function appBundleBuild() {
  const candidates = [
    '/Applications/QwenWorkCN.app/Contents/Info.plist',
    path.join(homedir(), 'Applications', 'QwenWorkCN.app', 'Contents', 'Info.plist'),
  ]
  for (const file of candidates) {
    const build = plistValue(file, 'CFBundleVersion')
    if (build) return build
  }
  return ''
}

/** 读 Info.plist 里的一个字符串键。 */
function plistValue(file, key) {
  try {
    if (!existsSync(file)) return ''
    const out = execFileSync('plutil', ['-extract', key, 'raw', '-o', '-', file], {
      encoding: 'utf8',
      timeout: 10000,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return String(out).trim()
  } catch {
    return ''
  }
}

/**
 * 本机桌面端的身份头；拿不到就用兜底值。
 * 只在 macOS 上用得到：Windows / Linux 走各自固定的 identity。
 */
export function desktopIdentityHeaders(desktopDir = DESKTOP_ROAMING) {
  return identityFromLog(desktopDir) ?? identityFromFiles(desktopDir) ?? { ...MACOS_FALLBACK_IDENTITY }
}
