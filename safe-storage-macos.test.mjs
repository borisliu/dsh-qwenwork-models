// macOS 路径的单测：钥匙环取密钥、v10（AES-128-CBC + 固定 IV）解密、以及平台分派。
// 全部离线：钥匙环与外部命令都用注入的假实现，不碰真实密钥。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCipheriv, randomBytes, pbkdf2Sync } from 'node:crypto'
import { writeFileSync, rmSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import path from 'node:path'

import {
  osCryptKey,
  safeStorageDecrypt,
  macKeyFromKeychain,
  readDesktopAuth,
  resetOsCryptKeyCache,
  DESKTOP_ROAMING,
  KEYCHAIN_SALT,
  KEYCHAIN_ITERATIONS,
} from './safe-storage.js'
import { keychainPassword, KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT } from './keychain.js'

const PASSWORD = Buffer.from('test-keychain-password', 'utf8')
const MAC_KEY = pbkdf2Sync(PASSWORD, KEYCHAIN_SALT, KEYCHAIN_ITERATIONS, 16, 'sha1')
/** Electron 在 macOS 上写死的 IV：16 个空格。 */
const MAC_IV = Buffer.from('                ', 'utf8')

const tmp = (name, data) => {
  const file = path.join(tmpdir(), 'dsh-qwenwork-macos-' + name)
  writeFileSync(file, data)
  return file
}

/** 按桌面端的写法封一个 macOS v10 密文（"v10" + AES-128-CBC + 固定 IV）。 */
function sealV10Mac(text, key = MAC_KEY) {
  const cipher = createCipheriv('aes-128-cbc', key, MAC_IV)
  const enc = Buffer.concat([cipher.update(Buffer.from(text, 'utf8')), cipher.final()])
  return Buffer.concat([Buffer.from('v10'), enc])
}

test('macos key is derived from the keychain password', () => {
  assert.deepEqual(macKeyFromKeychain({ password: PASSWORD }), MAC_KEY)
  assert.equal(MAC_KEY.length, 16)
})

test('macos key derivation is not the linux one', () => {
  // Linux 是 1 轮迭代、macOS 是 1003 轮：两个平台的主密钥不能混用。
  const linux = pbkdf2Sync(PASSWORD, 'saltysalt', 1, 16, 'sha1')
  assert.notDeepEqual(MAC_KEY, linux)
})

test('an empty keychain password is refused', () => {
  assert.throws(() => macKeyFromKeychain({ password: Buffer.alloc(0) }), /空的 safeStorage 密码/)
})

test('v10 blobs round-trip on macos', () => {
  const payload = JSON.stringify({ schemaVersion: 2, credentials: { __default__: { accessKey: 'k' } } })
  const file = tmp('v10.dat', sealV10Mac(payload))
  try {
    assert.equal(JSON.parse(safeStorageDecrypt(file, MAC_KEY)).schemaVersion, 2)
  } finally {
    rmSync(file, { force: true })
  }
})

test('a macos auth blob exposes the login state fields', () => {
  const payload = JSON.stringify({
    schemaVersion: 2,
    authRealm: 'premiumIam',
    endpoints: { apiOrigin: 'https://tenant.vpc.qwenwork.cn' },
    token: 'login-token',
    user: { id: 'uid-1', name: '测试', email: 'a@b.c' },
  })
  const file = tmp('auth.dat', sealV10Mac(payload))
  try {
    const auth = readDesktopAuth({ key: MAC_KEY, authPath: file })
    assert.equal(auth.apiOrigin, 'https://tenant.vpc.qwenwork.cn')
    assert.equal(auth.token, 'login-token')
    assert.equal(auth.userId, 'uid-1')
  } finally {
    rmSync(file, { force: true })
  }
})

test('a v10 blob with a 32 byte key still uses the windows GCM path', () => {
  // 同一个 "v10" 头在两个平台上含义不同，只能靠密钥长度区分。
  const key = Buffer.alloc(32, 5)
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  const enc = Buffer.concat([cipher.update(Buffer.from('{"p":"win"}', 'utf8')), cipher.final()])
  const file = tmp('v10-win.dat', Buffer.concat([Buffer.from('v10'), nonce, enc, cipher.getAuthTag()]))
  try {
    assert.deepEqual(JSON.parse(safeStorageDecrypt(file, key)), { p: 'win' })
  } finally {
    rmSync(file, { force: true })
  }
})

test('osCryptKey dispatches to the macos keychain branch', () => {
  resetOsCryptKeyCache()
  assert.deepEqual(osCryptKey({ platform: 'darwin', password: PASSWORD }), MAC_KEY)
})

test('the keychain password loses the trailing newline of `security -w`', () => {
  // 少剥这一个换行，派生出来的主密钥就是错的。
  const password = keychainPassword({ exec: () => 'secret-password\n' })
  assert.equal(password.toString('utf8'), 'secret-password')
})

test('the keychain lookup asks for the desktop item', () => {
  const calls = []
  const exec = (file, args) => {
    calls.push([file, ...args])
    return 'pw\n'
  }
  keychainPassword({ exec })
  assert.deepEqual(calls, [['security', 'find-generic-password', '-w', '-s', KEYCHAIN_SERVICE, '-a', KEYCHAIN_ACCOUNT]])
})

test('a missing keychain item is reported with an actionable hint', () => {
  assert.throws(
    () => keychainPassword({ exec: () => { throw new Error('The specified item could not be found') } }),
    /钥匙环.*网页登录添加账号/s,
  )
})

test('the desktop user data dir on macos lives under Application Support', () => {
  if (process.platform !== 'darwin') return
  assert.equal(DESKTOP_ROAMING, path.join(homedir(), 'Library', 'Application Support', 'QwenWorkCN'))
})
