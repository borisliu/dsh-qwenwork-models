// Linux 上的 safeStorage 主密钥来自桌面环境的密钥环（Secret Service over D-Bus），
// 与 Windows 用 DPAPI 封装 os_crypt 的做法完全不同。
//
// 实测链路（千问办公 Linux 2.2.1 / Electron）：
//   1. 桌面端 safeStorage 把密钥存在 Chromium 的 "Chromium Safe Storage" 条目里，
//      该条目的 attributes 是 application=QwenWorkCN。
//   2. 条目内容是明文密码字符串；Chromium 用 PBKDF2-SHA1(密码, "saltysalt", 1 轮)
//      派生 16 字节 AES 密钥。
//   3. 磁盘上的密文是 "v11" + 16 字节 IV + AES-128-CBC 密文（末段含 PKCS7 填充）。
//
// 本模块只读密钥环：不新增、不修改、不删除任何条目。
import { execFileSync } from 'node:child_process'

/** 桌面端在密钥环里登记的应用名（Chromium 的 application 属性）。 */
export const KEYRING_APPLICATION = 'QwenWorkCN'

/** Chromium 在 Linux 上派生子密钥时使用的固定盐。 */
export const KEYRING_SALT = 'saltysalt'

/** Chromium 在 Linux 上派生密钥的迭代次数。 */
export const KEYRING_ITERATIONS = 1

/**
 * 读取密钥环里保存的桌面端密码。
 *
 * 后端按可用性依次尝试：
 *   - `secret-tool`（libsecret 自带，最简单）
 *   - Python `dbus`（多数发行版的 python3-dbus 提供）
 *
 * @param {object} [options]
 * @param {string} [options.application] 密钥环条目的 application 属性。
 * @param {(file: string, args: string[]) => string} [options.exec]
 *   执行外部命令的实现，便于测试注入。
 * @returns {Buffer} 密钥环里的密码原文。
 */
export function keyringPassword({ application = KEYRING_APPLICATION, exec = defaultExec } = {}) {
  const attempts = [
    () => viaSecretTool(application, exec),
    () => viaPythonDbus(application, exec),
  ]
  const failures = []
  for (const attempt of attempts) {
    try {
      const password = attempt()
      if (password.length > 0) return password
    } catch (cause) {
      failures.push(cause instanceof Error ? cause.message : String(cause))
    }
  }
  throw new Error(
    '读不到 Linux 密钥环里的千问办公密钥（Secret Service 不可用）。' +
    '请确认当前桌面会话里的密钥环（gnome-keyring / KWallet）已解锁，并已启动千问办公桌面端登录过一次。' +
    (failures.length > 0 ? ' 尝试结果：' + failures.join('；') : ''),
  )
}

function defaultExec(file, args) {
  return execFileSync(file, args, {
    encoding: 'utf8',
    timeout: 15000,
    // 密钥只走 stdout；stderr 吞掉，避免把诊断噪声当成密钥。
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

/** libsecret 的 secret-tool：lookup application <name>。 */
function viaSecretTool(application, exec) {
  const out = exec('secret-tool', ['lookup', 'application', application])
  const text = String(out).replace(/\n$/, '')
  if (text === '') throw new Error('secret-tool 没有返回内容')
  return Buffer.from(text, 'utf8')
}

/**
 * 通过 python3-dbus 读取条目。
 * 输出 base64，避免密码里的换行/不可见字符被 shell 层改写。
 */
function viaPythonDbus(application, exec) {
  const script = [
    'import base64, sys',
    'import dbus',
    'bus = dbus.SessionBus()',
    'svc = bus.get_object("org.freedesktop.secrets", "/org/freedesktop/secrets")',
    'coll = bus.get_object("org.freedesktop.secrets", "/org/freedesktop/secrets/collection/login")',
    'paths = dbus.Interface(coll, "org.freedesktop.DBus.Properties").Get(',
    '    "org.freedesktop.Secret.Collection", "Items")',
    'for path in paths:',
    '    it = bus.get_object("org.freedesktop.secrets", path)',
    '    props = dbus.Interface(it, "org.freedesktop.DBus.Properties")',
    '    attrs = props.Get("org.freedesktop.Secret.Item", "Attributes")',
    `    if dict(attrs).get("application") != ${JSON.stringify(application)}:`,
    '        continue',
    '    iface = dbus.Interface(svc, "org.freedesktop.Secret.Service")',
    '    _, session = iface.OpenSession("plain", dbus.String("", variant_level=1))',
    '    secret = dbus.Interface(it, "org.freedesktop.Secret.Item").GetSecret(session)',
    '    sys.stdout.write(base64.b64encode(bytes(secret[2])).decode())',
    '    sys.exit(0)',
    'sys.stderr.write("no matching keyring entry")',
    'sys.exit(3)',
  ].join('\n')
  const out = exec('python3', ['-c', script])
  const text = String(out).trim()
  if (text === '') throw new Error('python3-dbus 没有返回内容')
  return Buffer.from(text, 'base64')
}
