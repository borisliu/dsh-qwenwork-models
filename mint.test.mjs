import test from 'node:test';import assert from 'node:assert/strict';import {createMinter,clientIdentityHeaders,identityFingerprint} from './mint.js';
const auth={apiOrigin:'https://tenant.vpc.qwenwork.cn',authRealm:'premiumIam',token:'login-token',refreshToken:'',expiresAt:'2026-12-03T06:21:39Z',userId:'uid-1',userName:'刘立军',userEmail:'a@b.c',tier:'Enterprise',planId:'qwenwork-enterprise'};

test('mint posts the desktop session request with identity headers',async()=>{let seen=null;const m=createMinter({readAuth:()=>auth,fetchImpl:async(url,init)=>{seen={url,init};return new Response(JSON.stringify({access_token:'sk-qwm-v1-test',expires_at_ms:1700000000000,ttl_ms:7200000,session_id:'sess-1',base_url:'https://tenant.vpc.qwenwork.cn/maas'}),{status:201,headers:{'content-type':'application/json'}})}});
const credential=await m.mint();
assert.equal(seen.url,'https://tenant.vpc.qwenwork.cn/api/desktop-sessions');
assert.equal(seen.init.method,'POST');
assert.equal(seen.init.headers.Authorization,'Bearer login-token');
assert.equal(seen.init.headers['X-QwenWork-Platform'],'win32');
assert.ok(seen.init.headers['X-QwenWork-Version']);
assert.deepEqual(JSON.parse(seen.init.body),{session_id:'uid-1'});
assert.equal(credential.accessKey,'sk-qwm-v1-test');
assert.equal(credential.baseUrl,'https://tenant.vpc.qwenwork.cn/maas/v1');
assert.equal(credential.ttlMs,7200000);
assert.equal(credential.maasSessionId,'sess-1')});

test('minted credential keeps the desktop account fingerprint so both sources share one identity',()=>{const url='https://tenant.vpc.qwenwork.cn/api/desktop-sessions';assert.equal(identityFingerprint(url,'uid-1'),identityFingerprint(url,'uid-1'));assert.notEqual(identityFingerprint(url,'uid-1'),identityFingerprint(url,'uid-2'));assert.equal(identityFingerprint(url,'uid-1').length,16)});

test('mint failures are explained instead of leaking the response body',async()=>{const m401=createMinter({readAuth:()=>auth,fetchImpl:async()=>new Response('nope',{status:401})});await assert.rejects(()=>m401.mint(),/重新登录/);
const m404=createMinter({readAuth:()=>auth,fetchImpl:async()=>new Response('',{status:404})});await assert.rejects(()=>m404.mint(),/没有开放桌面端签发接口/);
const m503=createMinter({readAuth:()=>auth,fetchImpl:async()=>new Response('',{status:503})});await assert.rejects(()=>m503.mint(),/未开启桌面端签发能力/);
const m500=createMinter({readAuth:()=>auth,fetchImpl:async()=>new Response('boom',{status:500})});await assert.rejects(()=>m500.mint(),/HTTP 500/)});

test('an empty access token is treated as a failure',async()=>{const m=createMinter({readAuth:()=>auth,fetchImpl:async()=>new Response(JSON.stringify({access_token:''}),{status:201})});await assert.rejects(()=>m.mint(),/空的访问凭证/)});

test('identity headers always describe the desktop client that issued the session',()=>{const h=clientIdentityHeaders();assert.equal(h['X-QwenWork-Platform'],'win32');assert.equal(h['X-QwenWork-Arch'],'x64');assert.equal(h['X-QwenWork-App-Mode'],'qwork')});
