import {readFileSync,mkdirSync,writeFileSync,renameSync,existsSync} from 'node:fs'
import {dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
export function createVault(file) {
  function crypt(input,protect){const op=protect?'Protect':'Unprotect';const script=`$ErrorActionPreference='Stop';Add-Type -AssemblyName System.Security;$s=[Console]::In.ReadToEnd();$b=[Convert]::FromBase64String($s);$o=[System.Security.Cryptography.ProtectedData]::${op}($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser);[Console]::Out.Write([Convert]::ToBase64String($o))`;return Buffer.from(execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{input:input.toString('base64'),encoding:'utf8',windowsHide:true,timeout:10000}).trim(),'base64')}
  return {
    load(){if(!existsSync(file))return {version:1,accounts:[]};let state;try{state=JSON.parse(crypt(readFileSync(file),false).toString('utf8'))}catch{throw Error('账号池解密失败，请确认使用同一 Windows 用户；不会覆盖已有账号池')}if(state.version!==1||!Array.isArray(state.accounts))throw Error('账号池格式不支持');return state},
    save(state){const sealed=crypt(Buffer.from(JSON.stringify(state)),true);mkdirSync(dirname(file),{recursive:true});const temp=file+'.tmp';writeFileSync(temp,sealed,{mode:0o600});renameSync(temp,file)},
    saveTo(otherFile,state){const sealed=crypt(Buffer.from(JSON.stringify(state)),true);mkdirSync(dirname(otherFile),{recursive:true});const temp=otherFile+'.tmp';writeFileSync(temp,sealed,{mode:0o600});renameSync(temp,otherFile)},
    loadFrom(otherFile,fallback){if(!existsSync(otherFile))return fallback;try{return JSON.parse(crypt(readFileSync(otherFile),false).toString('utf8'))}catch{return fallback}},
  }
}
