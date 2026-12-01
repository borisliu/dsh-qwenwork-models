// macOS 上的 safeStorage 主密钥来自登录钥匙环里的通用密码条目，
// 与 Windows 用 DPAPI 封装 os_crypt、Linux 用 Secret Service 都不一样。
//
// 实测链路（千问办公 macOS 2.3.0 / Electron）：
//   1. 桌面端 safeStorage 把密码存在钥匙环条目里：
//      服务名「QwenWorkCN Safe Storage」，账户名「QwenWorkCN Key」（class genp）。
//   2. Chromium 用 PBKDF2-SHA1(密码, "saltysalt", 1003 轮) 派生 16 字节 AES 密钥。
//   3. 磁盘上的密文是 "v10" + AES-128-CBC 密文，IV 固定为 16 个空格。
//
// 本模块只读钥匙环：不新增、不修改、不删除任何条目。
import { execFileSync } from 'node:child_process'

/** 桌面端在钥匙环里登记的服务名。 */
export const KEYCHAIN_SERVICE = 'QwenWorkCN Safe Storage'

/** 桌面端在钥匙环里登记的账户名。 */
export const KEYCHAIN_ACCOUNT = 'QwenWorkCN Key'

/** Chromium 在 macOS 上派生子密钥时使用的固定盐。 */
export const KEYCHAIN_SALT = 'saltysalt'

/** Chromium 在 macOS 上派生密钥的迭代次数。 */
export const KEYCHAIN_ITERATIONS = 1003

/**
 * 读取钥匙环里保存的桌面端密码。
 *
 * 用 `security find-generic-password -w`：
 *   -w 只把密码打到 stdout，其它属性留在 stderr，不会把密码和诊断信息混在一起；
 *   - 命令退出码非 0 表示条目不存在、钥匙串被锁或访问被拒。
 *
 * @param {object} [options]
 * @param {string} [options.service] 钥匙环条目的服务名。
 * @param {string} [options.account] 钥匙环条目的账户名。
 * @param {(file: string, args: string[]) => string} [options.exec]
 *   执行外部命令的实现，便于测试注入。
 * @returns {Buffer} 钥匙环里的密码原文。
 */
export function keychainPassword({
  service = KEYCHAIN_SERVICE,
  account = KEYCHAIN_ACCOUNT,
  exec = defaultExec,
} = {}) {
  let out
  try {
    out = exec('security', ['find-generic-password', '-w', '-s', service, '-a', account])
  } catch (cause) {
    throw new Error(
      '读不到 macOS 钥匙环里的千问办公密钥（' + (cause instanceof Error ? cause.message : String(cause)) + '）。' +
      '请确认已启动千问办公桌面端登录过一次、钥匙串已解锁，并允许本进程访问「' + service + '」条目；' +
      '也可以改用设置页里的「网页登录添加账号」，那条链路只走官方 HTTPS 接口。',
    )
  }
  // `security -w` 会在密码后面补一个换行；不去掉的话派生出来的密钥是错的。
  const text = String(out).replace(/\r?\n$/, '')
  if (text === '') throw new Error('macOS 钥匙环里的千问办公密钥是空的。')
  return Buffer.from(text, 'utf8')
}

function defaultExec(file, args) {
  return execFileSync(file, args, {
    encoding: 'utf8',
    timeout: 15000,
    // 密钥只走 stdout；stderr 吞掉，避免把诊断噪声当成密钥。
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}
