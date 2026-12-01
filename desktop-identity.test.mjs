// 客户端身份头的单测：日志优先、其次本机文件、最后兜底。
// 全部离线：只读临时目录里伪造的日志与 versions.json。
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import {
  identityFromLog,
  identityFromFiles,
  desktopIdentityHeaders,
  MACOS_FALLBACK_IDENTITY,
} from './desktop-identity.js'

const tmp = (name) => {
  const dir = path.join(tmpdir(), 'dsh-qwenwork-identity-' + name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  return dir
}

/** 造一份桌面端日志：每条请求都带一组身份头。 */
function writeLog(dir, headers) {
  const logs = path.join(dir, 'logs', '202612011957')
  mkdirSync(logs, { recursive: true })
  const line = Object.entries(headers).map(([k, v]) => `"${k}":"${v}"`).join(',')
  writeFileSync(path.join(logs, 'main.log'), `[INFO] [AuthManager] OpenAPI request {"headers":{${line}}}`)
}

const MAC_HEADERS = {
  'X-QwenWork-Version': '2.3.0',
  'X-QwenWork-Release-Version': '2.3.0-26113001',
  'X-QwenWork-Build': '26113001',
  'X-QwenWork-Platform': 'darwin',
  'X-QwenWork-Arch': 'arm64',
  'X-QwenWork-Channel': 'stable',
  'X-QwenWork-App-Mode': 'standard',
}

test('identity headers are taken from the desktop log', () => {
  const dir = tmp('log')
  try {
    writeLog(dir, MAC_HEADERS)
    const identity = identityFromLog(dir)
    assert.equal(identity['X-QwenWork-Platform'], 'darwin')
    assert.equal(identity['X-QwenWork-Version'], '2.3.0')
    assert.equal(identity['X-QwenWork-App-Mode'], 'standard')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the last identity header in the log wins', () => {
  const dir = tmp('log-last')
  try {
    const logs = path.join(dir, 'logs', '202612011957')
    mkdirSync(logs, { recursive: true })
    const head = Object.entries(MAC_HEADERS).map(([k, v]) => `"${k}":"${v}"`).join(',')
    writeFileSync(path.join(logs, 'main.log'),
      `{"headers":{${head}}}\n{"headers":{${head.replace('"2.3.0"', '"2.4.0"')}}}`)
    assert.equal(identityFromLog(dir)['X-QwenWork-Version'], '2.4.0')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a log written by another client is ignored', () => {
  const dir = tmp('log-other')
  try {
    writeLog(dir, { ...MAC_HEADERS, 'X-QwenWork-Platform': 'win32' })
    assert.equal(identityFromLog(dir), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the version files are used when there is no log', () => {
  const dir = tmp('files')
  try {
    writeFileSync(path.join(dir, 'versions.json'), JSON.stringify({ qoderwork: '2.3.1', arch: 'arm64' }))
    const identity = identityFromFiles(dir)
    assert.equal(identity['X-QwenWork-Version'], '2.3.1')
    assert.equal(identity['X-QwenWork-Platform'], 'darwin')
    assert.equal(identity['X-QwenWork-Arch'], 'arm64')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a missing desktop leaves the fallback identity', () => {
  const dir = tmp('empty')
  try {
    const identity = desktopIdentityHeaders(dir)
    assert.equal(identity['X-QwenWork-Platform'], 'darwin')
    assert.ok(identity['X-QwenWork-Version'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the fallback identity describes the macos desktop', () => {
  assert.equal(MACOS_FALLBACK_IDENTITY['X-QwenWork-Platform'], 'darwin')
  assert.equal(MACOS_FALLBACK_IDENTITY['X-QwenWork-App-Mode'], 'standard')
})
