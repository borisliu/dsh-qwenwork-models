import test from 'node:test';import assert from 'node:assert/strict';import {createCipheriv,randomBytes} from 'node:crypto';import {writeFileSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import path from 'node:path';import {osCryptKey,safeStorageDecrypt,assertDesktopCredentialSupport,pluginDataDir} from './safe-storage.js';

const KEY=Buffer.alloc(32,7);
const seal=(text,key=KEY)=>{const nonce=randomBytes(12);const c=createCipheriv('aes-256-gcm',key,nonce);const enc=Buffer.concat([c.update(text,'utf8'),c.final()]);return Buffer.concat([Buffer.from('v10'),nonce,enc,c.getAuthTag()])};
const tmp=(name,data)=>{const file=path.join(tmpdir(),'dsh-qwenwork-'+name);writeFileSync(file,data);return file};

test('safe storage v10 blobs round-trip',()=>{const file=tmp('safe.dat',seal('{"hello":"world"}'));try{assert.equal(safeStorageDecrypt(file,KEY),'{"hello":"world"}')}finally{rmSync(file,{force:true})}});

test('a wrong key is rejected instead of returning garbage',()=>{const file=tmp('safe-bad.dat',seal('{"a":1}'));try{assert.throws(()=>safeStorageDecrypt(file,Buffer.alloc(32,9)))}finally{rmSync(file,{force:true})}});

test('a non-v10 file is refused',()=>{const file=tmp('safe-plain.dat',Buffer.from('not encrypted'));try{assert.throws(()=>safeStorageDecrypt(file,KEY),/v10/)}finally{rmSync(file,{force:true})}});

test('os_crypt key is unwrapped from the local state',()=>{const state=tmp('state.json',JSON.stringify({os_crypt:{encrypted_key:Buffer.concat([Buffer.from('DPAPI'),KEY]).toString('base64')}}));try{assert.deepEqual(osCryptKey({useCache:false,platform:'win32',unprotect:()=>KEY,localStatePath:state}),KEY)}finally{rmSync(state,{force:true})}});

test('a broken local state is reported clearly',()=>{const noKey=tmp('state-nokey.json',JSON.stringify({os_crypt:{}}));try{assert.throws(()=>osCryptKey({useCache:false,platform:'win32',unprotect:()=>KEY,localStatePath:noKey}),/没有 os_crypt/)}finally{rmSync(noKey,{force:true})}
const badMagic=tmp('state-bad.json',JSON.stringify({os_crypt:{encrypted_key:Buffer.from('XXXXX').toString('base64')}}));try{assert.throws(()=>osCryptKey({useCache:false,platform:'win32',unprotect:()=>KEY,localStatePath:badMagic}),/DPAPI/)}finally{rmSync(badMagic,{force:true})}});

test('a key of the wrong length is refused',()=>{const state=tmp('state-short.json',JSON.stringify({os_crypt:{encrypted_key:Buffer.concat([Buffer.from('DPAPI'),Buffer.alloc(8)]).toString('base64')}}));try{assert.throws(()=>osCryptKey({useCache:false,platform:'win32',unprotect:()=>Buffer.alloc(8),localStatePath:state}),/32 字节/) }finally{rmSync(state,{force:true})}});

test('a failing unprotect is reported as another windows user',()=>{const state=tmp('state-fail.json',JSON.stringify({os_crypt:{encrypted_key:Buffer.concat([Buffer.from('DPAPI'),KEY]).toString('base64')}}));try{assert.throws(()=>osCryptKey({useCache:false,platform:'win32',unprotect:()=>{throw new Error('boom')},localStatePath:state}),/另一个 Windows 用户/) }finally{rmSync(state,{force:true})}});
test('desktop credentials are refused on platforms without DPAPI',()=>{for(const platform of ['linux','darwin']){assert.throws(()=>assertDesktopCredentialSupport(platform),/Windows DPAPI/);assert.throws(()=>assertDesktopCredentialSupport(platform),/网页登录/)}assert.doesNotThrow(()=>assertDesktopCredentialSupport('win32'))});
test('the plugin data dir follows the platform convention',()=>{const dir=pluginDataDir();assert.ok(dir.endsWith('dsh-qwenwork-models'));assert.ok(path.isAbsolute(dir));assert.ok(pluginDataDir('other').endsWith('other'))});
