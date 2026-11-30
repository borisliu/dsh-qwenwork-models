// 账号池与模型设置的落盘加密。
//
//  - Windows：DPAPI（CurrentUser 范围），和桌面端同一套口径，换用户就读不到了。
//  - 其它平台：没有 DPAPI 可用，改用 AES-256-GCM，主密钥放在本机自己的配置目录里（0600）。
//    这是「只在本机可解」的口径，不等同于 DPAPI 的用户级隔离，
//    但密钥不出本机、文件不进版本库，权限位收紧到只有属主可读。
import {readFileSync,mkdirSync,writeFileSync,renameSync,existsSync} from 'node:fs'
import {dirname,join} from 'node:path'
import {execFileSync} from 'node:child_process'

import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto'
import {IS_WINDOWS,PLUGIN_DATA_DIR} from './safe-storage.js'

/** 本机保管密钥的落点。 */
const VAULT_KEY_FILE = join(PLUGIN_DATA_DIR, 'vault.key')

/** 取（必要时生成）本机保管密钥，32 字节。 */
function localKey(keyFile) {
  if (existsSync(keyFile)) {
    const raw = readFileSync(keyFile)
    if (raw.length === 32) return raw
  }
  const key = randomBytes(32)
  mkdirSync(dirname(keyFile), {recursive: true})
  const temp = keyFile + '.tmp'
  writeFileSync(temp, key, {mode: 0o600})
  renameSync(temp, keyFile)
  return key
}

/** AES-256-GCM 封装：'qwg1' + nonce(12) + 密文 + 认证标签(16)。 */
function gcmSeal(input, keyFile) {
  const key = localKey(keyFile)
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  const body = Buffer.concat([cipher.update(input), cipher.final()])
  return Buffer.concat([Buffer.from('qwg1'), nonce, body, cipher.getAuthTag()])
}

/** 解开 gcmSeal 的封装。 */
function gcmOpen(sealed, keyFile) {
  if (sealed.subarray(0, 4).toString() !== 'qwg1') throw Error('保管文件格式不支持')
  const key = localKey(keyFile)
  const nonce = sealed.subarray(4, 16)
  const tag = sealed.subarray(sealed.length - 16)
  const body = sealed.subarray(16, sealed.length - 16)
  const decipher = createDecipheriv('aes-256-gcm', key, nonce)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(body), decipher.final()])
}

export function createVault(file, {keyFile = VAULT_KEY_FILE} = {}) {
  function crypt(input, protect) {
    if (!IS_WINDOWS) return protect ? gcmSeal(input, keyFile) : gcmOpen(input, keyFile)
    const op = protect ? 'Protect' : 'Unprotect'
    const script = `$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$s=[Console]::In.ReadToEnd();$b=[Convert]::FromBase64String($s);$o=[System.Security.Cryptography.ProtectedData]::${op}($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser);[Console]::Out.Write([Convert]::ToBase64String($o))`
    return Buffer.from(execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {input: input.toString('base64'), encoding: 'utf8', windowsHide: true, timeout: 10000}).trim(), 'base64')
  }
  const decryptHint = IS_WINDOWS
    ? '账号池解密失败，请确认使用同一 Windows 用户；不会覆盖已有账号池'
    : '账号池解密失败，保管密钥可能已丢失或被改动；不会覆盖已有账号池'

  return {
    load(){if(!existsSync(file))return {version:1,accounts:[]};let state;try{state=JSON.parse(crypt(readFileSync(file),false).toString('utf8'))}catch{throw Error(decryptHint)}if(state.version!==1||!Array.isArray(state.accounts))throw Error('账号池格式不支持');return state},
    save(state){const sealed=crypt(Buffer.from(JSON.stringify(state)),true);mkdirSync(dirname(file),{recursive:true});const temp=file+'.tmp';writeFileSync(temp,sealed,{mode:0o600});renameSync(temp,file)},
    saveTo(otherFile,state){const sealed=crypt(Buffer.from(JSON.stringify(state)),true);mkdirSync(dirname(otherFile),{recursive:true});const temp=otherFile+'.tmp';writeFileSync(temp,sealed,{mode:0o600});renameSync(temp,otherFile)},
    loadFrom(otherFile,fallback){if(!existsSync(otherFile))return fallback;try{return JSON.parse(crypt(readFileSync(otherFile),false).toString('utf8'))}catch{return fallback}},
  }
}
