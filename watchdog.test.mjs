import test from 'node:test';import assert from 'node:assert/strict';import {createWatchdog} from './watchdog.js';
function poolOf(accounts,ticking){return {ticks:0,async tick(){this.ticks++;if(ticking==='throw')throw Error('tick boom')},count(){return accounts.length},status(){return {strategy:'session-sticky',accounts}}}}
const acc=(over={})=>({id:'a',label:'A',enabled:true,state:'ready',lastRenewError:null,...over});
test('healthy pool reports healthy and never logs in',async()=>{const p=poolOf([acc()]);const w=createWatchdog({pool:p});const s=await w.run();assert.equal(s.lastResult,'healthy');assert.equal(p.ticks,1);assert.deepEqual(s.alarms,[])});
test('expired account raises alarm, not auto-login',async()=>{const p=poolOf([acc({state:'expired'})]);const w=createWatchdog({pool:p});const s=await w.run();assert.equal(s.lastResult,'attention');assert.equal(s.alarms.length,1);assert.match(s.alarms[0].reason,/过期/)});
test('renewal error surfaces its own reason',async()=>{const p=poolOf([acc({state:'renewal-error',lastRenewError:'续签授权已失效'})]);const s=await createWatchdog({pool:p}).run();assert.match(s.alarms[0].reason,/续签授权已失效/)});
test('disabled accounts are not alarms',async()=>{const p=poolOf([acc({enabled:false,state:'disabled'})]);const s=await createWatchdog({pool:p}).run();assert.equal(s.lastResult,'healthy')});
test('tick failure is recorded, not swallowed as healthy',async()=>{const p=poolOf([acc()],'throw');const s=await createWatchdog({pool:p}).run();assert.equal(s.lastResult,'error');assert.equal(s.consecutiveFailures,1)});
test('empty pool does not call tick and stays healthy',async()=>{const p=poolOf([]);const s=await createWatchdog({pool:p}).run();assert.equal(p.ticks,0);assert.equal(s.lastResult,'healthy')});
