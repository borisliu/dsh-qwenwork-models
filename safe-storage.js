// 桌面端的两把钥匙都在本机：
//  - Windows：Local State 里的 os_crypt.encrypted_key 是 DPAPI 封装的 safeStorage 主密钥；
//    有了它，就能解开桌面端用 safeStorage 加密的 auth-v2.dat / engine-maas-key.dat。
//    DPAPI 只有 Windows 的 CryptUnprotectData 能解，Node 没有内置绑定，只能借 powershell.exe 代劳。
//  - Linux：没有 Local State。Electron 把主密钥放进系统钥匙环（Secret Service）的
//    Chromium 条目里，密文是 "v11" + 16 字节 IV + AES-128-CBC。插件只读该条目，不改写。
// 这里单独成文件，是为了让凭证读取、模型目录、签发链路都只依赖这一处密钥来源，
// 也方便测试注入一个假的 unprotect 实现。
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { createDecipheriv, pbkdf2Sync } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { keyringPassword, KEYRING_SALT, KEYRING_ITERATIONS } from './keyring.js'

// 转发密钥环常量，调用方只依赖本模块即可（跨平台适配集中在这里）。
export { KEYRING_SALT, KEYRING_ITERATIONS }

export const IS_WINDOWS = process.platform === 'win32'

/** 桌面端的 Electron userData 目录：Windows 在 %APPDATA%，其它平台在 XDG 配置目录。 */
export const DESKTOP_ROAMING = IS_WINDOWS
  ? path.join(process.env.APPDATA ?? path.join(homedir(), 'AppData', 'Roaming'), 'QwenWorkCN')
  : path.join(process.env.XDG_CONFIG_HOME ?? path.join(homedir(), '.config'), 'QwenWorkCN')

/** 插件自己的数据目录（账号池、模型设置、保管密钥）。 */
export const PLUGIN_DATA_DIR = IS_WINDOWS
  ? path.join(process.env.LOCALAPPDATA ?? path.join(homedir(), 'AppData', 'Local'), 'dsh-qwenwork-models')
  : path.join(process.env.XDG_CONFIG_HOME ?? path.join(homedir(), '.config'), 'dsh-qwenwork-models')

/**
 * DPAPI 只有 Windows 有。Linux 走系统钥匙环那条路（linuxKeyFromKeyring），
 * 所以这里挡住的只是「在非 Windows 上直接调用 DPAPI」这一种误用。
 */
export function assertWindowsDpapiSupport(platform = process.platform) {
  if (platform !== 'win32') {
    throw new Error('Windows DPAPI 只能在 Windows 上使用，当前系统是 ' + platform +
      '；Linux 上由系统钥匙环提供 safeStorage 密钥。')
  }
}

/**
 * DPAPI 解包必须走 Windows 的 CryptUnprotectData，Node 没有内置绑定。
 * 用 -EncodedCommand 传脚本：一是不用临时文件，二是不受命令行转义和执行策略影响。
 */
export function dpapiUnprotect(blob, platform = process.platform) {
  assertWindowsDpapiSupport(platform)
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

/**
 * Linux：用钥匙环密码 + Chromium 的 PBKDF2 规则派生 AES-128 密钥。
 * 返回值只用来解 v11 密文，长度固定 16 字节。
 */
export function linuxKeyFromKeyring({ password } = {}) {
  const secret = password ?? keyringPassword()
  if (!Buffer.isBuffer(secret) || secret.length === 0) {
    throw new Error('Linux 钥匙环返回了空的 safeStorage 密码。')
  }
  return pbkdf2Sync(secret, KEYRING_SALT, KEYRING_ITERATIONS, 16, 'sha1')
}

/**
 * 取 safeStorage 主密钥。
 * - Windows：32 字节 AES-256 密钥（DPAPI 解包）。
 * - Linux：16 字节 AES-128 密钥（钥匙环 + PBKDF2）。
 *
 * 两者长度不同是协议决定的，调用方应把它当作不透明密钥交给 safeStorageDecrypt。
 * unprotect / password / platform 可注入，便于离线测试。
 */
export function osCryptKey({
  unprotect = dpapiUnprotect,
  localStatePath,
  useCache = true,
  password,
  platform = process.platform,
} = {}) {
  if (useCache && cachedOsCryptKey) return cachedOsCryptKey

  if (platform !== 'win32') {
    const key = linuxKeyFromKeyring({ password })
    if (useCache && platform === process.platform) cachedOsCryptKey = key
    return key
  }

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
  // 显式注入 platform 的调用来自测试，不写入缓存以免串味。
  if (useCache && platform === process.platform) cachedOsCryptKey = key
  return key
}

/** 仅供测试：清掉主密钥缓存。 */
export function resetOsCryptKeyCache() {
  cachedOsCryptKey = null
}

/**
 * 解 Electron safeStorage 密文，按文件头的版本号自动分派：
 *   - v10：AES-256-GCM（Windows，密钥 32 字节）
 *   - v11：AES-128-CBC + PKCS7（Linux，密钥 16 字节）
 */
export function safeStorageDecrypt(file, key) {
  const raw = readFileSync(file)
  const version = raw.subarray(0, 3).toString()
  if (version === 'v10') return decryptV10(raw, key)
  if (version === 'v11') return decryptV11(raw, key)
  throw new Error('文件不是 Electron v10/v11 加密格式：' + file)
}

/** Windows：v10 = AES-256-GCM。 */
function decryptV10(raw, key) {
  const nonce = raw.subarray(3, 15)
  const sealed = raw.subarray(15)
  const tag = sealed.subarray(sealed.length - 16)
  const cipher = sealed.subarray(0, sealed.length - 16)
  const decipher = createDecipheriv('aes-256-gcm', key, nonce)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(cipher), decipher.final()]).toString('utf8')
}

/**
 * Linux：v11 = AES-128-CBC。
 *
 * 实测两个细节，缺一不可：
 *  - 末尾是 PKCS7 填充，但桌面端有时写成尾部空白，需要按填充值剥离；
 *  - 明文偶尔会丢掉开头 16 字节（'{"schemaVersion":2,' 正好 19 字符），
 *    表现为以 ':2,' 或直接以字段名开头，需要把 '{"schemaVersion"' 补回去。
 */
function decryptV11(raw, key) {
  if (key.length !== 16) {
    throw new Error('v11 密文需要 16 字节 AES-128 密钥，实际拿到 ' + key.length + ' 字节。')
  }
  const iv = raw.subarray(3, 19)
  const body = raw.subarray(19)
  const decipher = createDecipheriv('aes-128-cbc', key, iv)
  decipher.setAutoPadding(false)
  let plain = Buffer.concat([decipher.update(body), decipher.final()])

  // 去 PKCS7 填充：末字节是重复次数。
  const pad = plain[plain.length - 1]
  if (pad >= 1 && pad <= 16) plain = plain.subarray(0, plain.length - pad)

  let text = plain.toString('utf8').replace(/[\t \x00]+$/, '')
  if (text.startsWith('{')) return text

  // 桌面端截断开头时，schemaVersion 只剩 ':2'；补回完整前缀。
  if (text.startsWith(':2,')) return '{"schemaVersion"' + text
  // 更极端：连 ':2,' 都被截掉，直接以第一个字段名开头。
  if (/^"[A-Za-z_]+"\s*:/.test(text)) return '{"schemaVersion":2,' + text
  const at = text.indexOf('{')
  if (at >= 0) return text.slice(at)
  return text
}

/**
 * 读桌面端登录态（auth-v2.dat）。
 * 旗舰版部署里这里记的是 premiumIam 登录域：token、账号信息、网关地址。
 */
export function readDesktopAuth({ key, authPath, platform = process.platform } = {}) {
  const file = authPath ?? path.join(DESKTOP_ROAMING, 'auth-v2.dat')
  const masterKey = key ?? osCryptKey({ platform })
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
