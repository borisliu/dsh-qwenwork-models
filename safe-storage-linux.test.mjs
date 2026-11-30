// Linux 路径的单测：钥匙环取密钥、v11 解密、以及两个平台的分派逻辑。
// 全部离线：钥匙环与外部命令都用注入的假实现，不碰真实密钥。
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCipheriv, randomBytes, pbkdf2Sync } from 'node:crypto'
import { writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import {
  osCryptKey,
  safeStorageDecrypt,
  linuxKeyFromKeyring,
  resetOsCryptKeyCache,
  KEYRING_SALT,
  KEYRING_ITERATIONS,
} from './safe-storage.js'
import { keyringPassword } from './keyring.js'

const PASSWORD = Buffer.from('test-keyring-password', 'utf8')
const LINUX_KEY = pbkdf2Sync(PASSWORD, KEYRING_SALT, KEYRING_ITERATIONS, 16, 'sha1')

const tmp = (name, data) => {
  const file = path.join(tmpdir(), 'dsh-qwenwork-linux-' + name)
  writeFileSync(file, data)
  return file
}

/** 按桌面端的写法封一个 v11 密文（AES-128-CBC + PKCS7）。 */
function sealV11(text, key = LINUX_KEY) {
  const iv = randomBytes(16)
  const cipher = createCipheriv('aes-128-cbc', key, iv)
  const enc = Buffer.concat([cipher.update(Buffer.from(text, 'utf8')), cipher.final()])
  return Buffer.concat([Buffer.from('v11'), iv, enc])
}

test('linux key is derived from the keyring password', () => {
  assert.deepEqual(linuxKeyFromKeyring({ password: PASSWORD }), LINUX_KEY)
  assert.equal(LINUX_KEY.length, 16)
})

test('an empty keyring password is refused', () => {
  assert.throws(() => linuxKeyFromKeyring({ password: Buffer.alloc(0) }), /空的 safeStorage 密码/)
})

test('v11 blobs round-trip on linux', () => {
  const payload = JSON.stringify({ schemaVersion: 2, credentials: { __default__: { accessKey: 'k' } } })
  const file = tmp('v11.dat', sealV11(payload))
  try {
    assert.equal(JSON.parse(safeStorageDecrypt(file, LINUX_KEY)).schemaVersion, 2)
  } finally {
    rmSync(file, { force: true })
  }
})

test('a v11 blob needs the 16 byte linux key', () => {
  const file = tmp('v11-badkey.dat', sealV11('{"a":1}'))
  try {
    assert.throws(() => safeStorageDecrypt(file, Buffer.alloc(32, 1)), /16 字节 AES-128 密钥/)
  } finally {
    rmSync(file, { force: true })
  }
})

test('a truncated plaintext keeps its JSON prefix', () => {
  // 实测桌面端偶尔丢掉明文开头 16 字节，表现为 ':2,"identityFingerprint"'。
  const file = tmp('v11-cut.dat', sealV11(':2,"identityFingerprint":"x","credentials":{}}'))
  try {
    const text = safeStorageDecrypt(file, LINUX_KEY)
    assert.ok(text.startsWith('{"schemaVersion"'), text.slice(0, 40))
    assert.equal(JSON.parse(text).schemaVersion, 2)
  } finally {
    rmSync(file, { force: true })
  }
})

test('a truncated auth blob (authRealm first) is repaired too', () => {
  // auth-v2.dat 的截断形态不同：以 ':2,"authRealm"' 开头。
  const file = tmp('v11-auth.dat', sealV11(':2,"authRealm":"premiumIam","token":"t","user":{"id":"u"}}'))
  try {
    const parsed = JSON.parse(safeStorageDecrypt(file, LINUX_KEY))
    assert.equal(parsed.schemaVersion, 2)
    assert.equal(parsed.authRealm, 'premiumIam')
    assert.equal(parsed.user.id, 'u')
  } finally {
    rmSync(file, { force: true })
  }
})

test('a plaintext missing both the prefix and schemaVersion is still repaired', () => {
  const file = tmp('v11-noproto.dat', sealV11('"authRealm":"premiumIam","token":"t"}'))
  try {
    const parsed = JSON.parse(safeStorageDecrypt(file, LINUX_KEY))
    assert.equal(parsed.schemaVersion, 2)
    assert.equal(parsed.token, 't')
  } finally {
    rmSync(file, { force: true })
  }
})

test('osCryptKey dispatches to the linux keyring branch', () => {
  resetOsCryptKeyCache()
  assert.deepEqual(osCryptKey({ platform: 'linux', password: PASSWORD }), LINUX_KEY)
})

test('osCryptKey still uses the windows branch when asked', () => {
  resetOsCryptKeyCache()
  const state = tmp('state-win.json', JSON.stringify({
    os_crypt: { encrypted_key: Buffer.concat([Buffer.from('DPAPI'), Buffer.alloc(32, 3)]).toString('base64') },
  }))
  try {
    const key = osCryptKey({ platform: 'win32', useCache: false, localStatePath: state, unprotect: () => Buffer.alloc(32, 3) })
    assert.equal(key.length, 32)
  } finally {
    rmSync(state, { force: true })
  }
})

test('safeStorageDecrypt picks v10 or v11 by file header', () => {
  const v10 = (() => {
    const key = Buffer.alloc(32, 5)
    const nonce = randomBytes(12)
    const c = createCipheriv('aes-256-gcm', key, nonce)
    const enc = Buffer.concat([c.update(Buffer.from('{"p":"v10"}', 'utf8')), c.final()])
    return { blob: Buffer.concat([Buffer.from('v10'), nonce, enc, c.getAuthTag()]), key }
  })()
  const f10 = tmp('hdr-v10.dat', v10.blob)
  const f11 = tmp('hdr-v11.dat', sealV11('{"p":"v11"}'))
  try {
    assert.deepEqual(JSON.parse(safeStorageDecrypt(f10, v10.key)), { p: 'v10' })
    assert.deepEqual(JSON.parse(safeStorageDecrypt(f11, LINUX_KEY)), { p: 'v11' })
  } finally {
    rmSync(f10, { force: true })
    rmSync(f11, { force: true })
  }
})

test('an unknown safeStorage header is reported', () => {
  const file = tmp('hdr-bad.dat', Buffer.from('v99garbage'))
  try {
    assert.throws(() => safeStorageDecrypt(file, LINUX_KEY), /v10\/v11/)
  } finally {
    rmSync(file, { force: true })
  }
})

test('keyring lookup falls back when the first backend fails', () => {
  // secret-tool 失败、python3-dbus 成功时应当拿到密码。
  const calls = []
  const exec = (file, args) => {
    calls.push(file)
    if (file === 'secret-tool') throw new Error('secret-tool missing')
    return Buffer.from('from-keyring').toString('base64')
  }
  const password = keyringPassword({ exec })
  assert.equal(password.toString('utf8'), 'from-keyring')
  assert.deepEqual(calls, ['secret-tool', 'python3'])
})

test('keyring lookup reports an actionable error when every backend fails', () => {
  assert.throws(
    () => keyringPassword({ exec: () => { throw new Error('no bus') } }),
    /密钥环.*已解锁/,
  )
})
