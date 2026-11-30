// 桌面端的两把钥匙都在本机：
//  - Local State 里的 os_crypt.encrypted_key 是 DPAPI 封装的 safeStorage 主密钥；
//  - 有了它，就能解开桌面端用 safeStorage 加密的 auth-v2.dat / engine-maas-key.dat。
// DPAPI 只有 Windows 的 CryptUnprotectData 能解，Node 没有内置绑定，只能借 powershell.exe 代劳。
// 这里单独成文件，是为了让凭证读取、模型目录、签发链路都只依赖这一处密钥来源，
// 也方便测试注入一个假的 unprotect 实现。
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { createDecipheriv } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const APPDATA = process.env.APPDATA ?? path.join(homedir(), 'AppData', 'Roaming')
export const DESKTOP_ROAMING = path.join(APPDATA, 'QwenWorkCN')

/**
 * 桌面端凭证只存在于 Windows。
 * 千问办公桌面端只有 Windows 版，它的凭证文件又用 Windows DPAPI 保护，
 * 所以 Linux/macOS 上走不了「读取桌面端凭证」这条路——那边请用「网页登录」添加账号。
 * 这个判断放在最前面，免得用户在别的系统上看到「DPAPI 解不开」这种误导性报错。
 */
export function assertDesktopCredentialSupport(platform = process.platform) {
  if (platform !== 'win32') {
    throw new Error('读取千问办公桌面端凭证依赖 Windows DPAPI，当前系统是 ' + platform +
      '。千问办公桌面端只有 Windows 版；在这类系统上请改用「网页登录」添加账号。')
  }
}

/** 插件自己的数据目录：Windows 用 LOCALAPPDATA，其他平台按 XDG 约定。 */
export function pluginDataDir(name = 'dsh-qwenwork-models') {
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA ?? path.join(homedir(), 'AppData', 'Local'), name)
  }
  const base = process.env.XDG_DATA_HOME ?? path.join(homedir(), '.local', 'share')
  return path.join(base, name)
}

/**
 * DPAPI 解包必须走 Windows 的 CryptUnprotectData，Node 没有内置绑定。
 * 用 -EncodedCommand 传脚本：一是不用临时文件，二是不受命令行转义和执行策略影响。
 */
export function dpapiUnprotect(blob, platform = process.platform) {
  assertDesktopCredentialSupport(platform)
  const script = [
    'Add-Type -AssemblyName System.Security',
    '$in=[Convert]::FromBase64String($env:DSH_DPAPI_BLOB)',
    '$out=[System.Security.Cryptography.ProtectedData]::Unprotect($in,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Convert]::ToBase64String($out)',
  ].join('; ')
  const stdout = execFileSync('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64'),
  ], {
    encoding: 'utf8',
    env: { ...process.env, DSH_DPAPI_BLOB: blob.toString('base64') },
    windowsHide: true,
    timeout: 15000,
  })
  return Buffer.from(stdout.trim(), 'base64')
}

// os_crypt 主密钥对同一个 Windows 用户是稳定的，缓存起来：
// 否则每读一次凭证就要拉一个 powershell.exe，每个模型请求都会多出几百毫秒。
let cachedOsCryptKey = null

/** 取 safeStorage 主密钥（32 字节）。unprotect 可注入，便于离线测试。 */
export function osCryptKey({ unprotect = dpapiUnprotect, localStatePath, useCache = true, platform = process.platform } = {}) {
  assertDesktopCredentialSupport(platform)
  if (useCache && cachedOsCryptKey) return cachedOsCryptKey
  const file = localStatePath ?? path.join(DESKTOP_ROAMING, 'Local State')
  let state
  try {
    state = JSON.parse(readFileSync(file, 'utf8'))
  } catch (cause) {
    throw new Error('读不了 QwenWork 的 Local State：' + (cause instanceof Error ? cause.message : String(cause)))
  }
  const encoded = state?.os_crypt?.encrypted_key
  if (typeof encoded !== 'string' || encoded === '') {
    throw new Error('QwenWork 的 Local State 里没有 os_crypt.encrypted_key，无法解出模型密钥。')
  }
  const wrapped = Buffer.from(encoded, 'base64')
  if (wrapped.subarray(0, 5).toString() !== 'DPAPI') {
    throw new Error('QwenWork 的 os_crypt 密钥不是预期的 DPAPI 封装格式。')
  }
  let key
  try {
    key = unprotect(wrapped.subarray(5))
  } catch (cause) {
    throw new Error('DPAPI 解不开 QwenWork 的模型密钥（通常意味着这份凭证属于另一个 Windows 用户）。' +
      (cause instanceof Error ? ' 原因：' + cause.message : ''))
  }
  if (key.length !== 32) {
    throw new Error('解出的 os_crypt 密钥长度不是 32 字节，环境不符合预期。')
  }
  if (useCache) cachedOsCryptKey = key
  return key
}

/** 解 Electron safeStorage v10 格式（Electron 的 AES-256-GCM 封装）。 */
export function safeStorageDecrypt(file, key) {
  const raw = readFileSync(file)
  if (raw.subarray(0, 3).toString() !== 'v10') {
    throw new Error('文件不是 Electron v10 加密格式：' + file)
  }
  const nonce = raw.subarray(3, 15)
  const sealed = raw.subarray(15)
  const tag = sealed.subarray(sealed.length - 16)
  const cipher = sealed.subarray(0, sealed.length - 16)
  const decipher = createDecipheriv('aes-256-gcm', key, nonce)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(cipher), decipher.final()]).toString('utf8')
}

/**
 * 读桌面端登录态（auth-v2.dat）。
 * 旗舰版部署里这里记的是 premiumIam 登录域：token、账号信息、网关地址。
 */
export function readDesktopAuth({ key, authPath, platform = process.platform } = {}) {
  assertDesktopCredentialSupport(platform)
  const file = authPath ?? path.join(DESKTOP_ROAMING, 'auth-v2.dat')
  const masterKey = key ?? osCryptKey()
  let auth
  try {
    auth = JSON.parse(safeStorageDecrypt(file, masterKey))
  } catch (cause) {
    throw new Error('读不了千问办公的登录态：' + (cause instanceof Error ? cause.message : String(cause)))
  }
  if (!auth || typeof auth !== 'object') throw new Error('千问办公的登录态格式异常。')
  const apiOrigin = String(auth.endpoints?.apiOrigin ?? auth.openApiBase ?? '').replace(/\/+$/, '')
  if (!apiOrigin) throw new Error('千问办公的登录态里没有 API 地址。')
  if (typeof auth.token !== 'string' || auth.token === '') throw new Error('千问办公的登录态里没有访问令牌。')
  return {
    apiOrigin,
    authRealm: String(auth.authRealm ?? ''),
    token: auth.token,
    refreshToken: typeof auth.refreshToken === 'string' ? auth.refreshToken : '',
    expiresAt: typeof auth.expiresAt === 'string' ? auth.expiresAt : '',
    userId: String(auth.user?.id ?? ''),
    userName: String(auth.user?.name ?? ''),
    userEmail: String(auth.user?.email ?? ''),
    tier: String(auth.user?.tier ?? ''),
    planId: String(auth.user?.planId ?? ''),
  }
}
