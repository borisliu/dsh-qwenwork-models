import {readFileSync,mkdirSync,writeFileSync,renameSync,existsSync} from 'node:fs'
import {dirname} from 'node:path'
import {execFileSync} from 'node:child_process'

// 账号池里的凭证按 DPAPI 加密落盘：DPAPI 只有 Windows 有，密钥绑在 Windows 用户账号上。
// 非 Windows 上没有等价能力，这里明确拒绝，而不是让 powershell.exe 报一个看不懂的 ENOENT。
export const VAULT_UNSUPPORTED = '账号池落盘依赖 Windows DPAPI，当前系统不支持；非 Windows 上插件可以加载和列出模型，但没有可用的凭证来源。'

export function createVault(file) {
  function crypt(input,protect){
    if(process.platform!=='win32') throw Error(VAULT_UNSUPPORTED)
    const op=protect?'Protect':'Unprotect';const script=`$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$s=[Console]::In.ReadToEnd();$b=[Convert]::FromBase64String($s);$o=[System.Security.Cryptography.ProtectedData]::${op}($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser);[Console]::Out.Write([Convert]::ToBase64String($o))`;return Buffer.from(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{input:input.toString('base64'),encoding:'utf8',windowsHide:true,timeout:10000}).trim(),'base64')}
  return {
    load(){if(!existsSync(file))return {version:1,accounts:[]};let state;try{state=JSON.parse(crypt(readFileSync(file),false).toString('utf8'))}catch{throw Error('账号池解密失败，请确认使用同一 Windows 用户；不会覆盖已有账号池')}if(state.version!==1||!Array.isArray(state.accounts))throw Error('账号池格式不支持');return state},
    save(state){const sealed=crypt(Buffer.from(JSON.stringify(state)),true);mkdirSync(dirname(file),{recursive:true});const temp=file+'.tmp';writeFileSync(temp,sealed,{mode:0o600});renameSync(temp,file)},
    saveTo(otherFile,state){const sealed=crypt(Buffer.from(JSON.stringify(state)),true);mkdirSync(dirname(otherFile),{recursive:true});const temp=otherFile+'.tmp';writeFileSync(temp,sealed,{mode:0o600});renameSync(temp,otherFile)},
    loadFrom(otherFile,fallback){if(!existsSync(otherFile))return fallback;try{return JSON.parse(crypt(readFileSync(otherFile),false).toString('utf8'))}catch{return fallback}},
  }
}
