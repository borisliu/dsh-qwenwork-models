import {createHash} from 'node:crypto'
import {createCredentialManager} from './credentials.js'
import {createBalanceReader} from './balance.js'
import {IS_WINDOWS} from './safe-storage.js'

/** 凭证落盘方式的名字，给设置面板显示。 */
const STORAGE_LABEL = IS_WINDOWS ? 'Windows DPAPI' : '本机 AES-256-GCM（密钥 0600）'

export function createAccountPool({load,save,desktop,now=Date.now,fetchImpl=fetch}) {
  const saved=load(), rows=saved.accounts ?? [], managers=new Map(), sticky=new Map()
  let cursor=0, preferred=saved.preferred ?? 'auto'
  const readBalance=createBalanceReader({now,fetchImpl})
  const readyRows=(exclude)=>rows.filter(r=>r.enabled&&!(r.cooldownUntil>now())&&!exclude.has(r.id))
  function state(r){if(!r.enabled)return 'disabled';if(r.cooldownUntil>now())return 'cooldown';if(r.credential.expiresAtMs<=now())return 'expired';if(manager(r).status().lastRenewError)return 'renewal-error';return 'ready'}
  const persist=()=>save({version:1,accounts:rows,preferred})
  function manager(row) {
    if(!managers.has(row.id)) managers.set(row.id,createCredentialManager({read:()=>row.credential,now,fetchImpl,onUpdate:c=>{if(rows.includes(row)){row.credential=c;persist()}}}))
    return managers.get(row.id)
  }
  function find(id){const row=rows.find(r=>r.id===id);if(!row)throw Error('账号不存在');return row}
  return {
    status(){const active=preferred==='auto'?null:rows.find(r=>r.id===preferred)??null;return {strategy:active?'fixed-preferred':'session-sticky',preferred,preferredValid:preferred==='auto'||active!==null,storage:STORAGE_LABEL,accounts:rows.map(r=>({id:r.id,label:r.label,enabled:r.enabled,preferred:r.id===preferred,state:state(r),balance:r.balance??{state:'unknown',remaining:null,checkedAt:null,message:'尚未查询'},expiresAt:new Date(r.credential.expiresAtMs).toISOString(),cooldownUntil:r.cooldownUntil>now()?new Date(r.cooldownUntil).toISOString():null,lastError:r.lastError??null,...manager(r).status()}))}},
    setPreferred(id){if(id!=='auto')find(id);preferred=id;sticky.clear();persist();return {preferred}},
    sessions(){return [...new Set(sticky.values())].map(accountId=>({accountId,label:rows.find(r=>r.id===accountId)?.label??accountId}))},
    async capture(label){return this.addCredential(await desktop(),label)},
    async addCredential(c,label){if(c.expiresAtMs<=now()+15000)throw Error('当前客户端凭证已过期，请先在千问办公登录并发一句话');const identity=c.accountIdentity || c.identity;if(!identity)throw Error('无法确认当前账号身份，拒绝加入账号池');const id=createHash('sha256').update(identity).digest('hex').slice(0,24);let row=rows.find(r=>r.id===id);if(!row){if(rows.length>=20)throw Error('账号池最多支持20个账号');row={id,label:String(label||'账号 '+(rows.length+1)).trim().slice(0,80),enabled:true,credential:c};rows.push(row)}else{row.credential=c;if(label)row.label=String(label).trim().slice(0,80);row.cooldownUntil=0;row.lastError=null;managers.delete(id)}persist();return {id,updated:true}},
    update(id,patch){const row=find(id);if(typeof patch.enabled==='boolean')row.enabled=patch.enabled;if(typeof patch.label==='string'){if(!patch.label.trim())throw Error('账号名称不能为空');row.label=patch.label.trim().slice(0,80)}persist();sticky.clear()},
    remove(id){find(id);rows.splice(rows.findIndex(r=>r.id===id),1);managers.delete(id);sticky.clear();if(preferred===id)preferred='auto';persist()},
    async acquire(sessionId,exclude=new Set()){
      if(!rows.length)return {id:'desktop',credential:await desktop()}
      const ready=readyRows(exclude);if(!ready.length)throw Error(preferred!=='auto'?'指定的账号当前不可用（已停用、过期或冷却中），且没有其他可用账号':'没有可用账号：账号可能已停用、过期或处于冷却期')
      const bound=sticky.get(sessionId)
      const preferRow=preferred==='auto'?null:ready.find(r=>r.id===preferred)
      const chosen=preferRow??ready.find(r=>r.id===bound)??ready[cursor++%ready.length]
      try{const credential=await manager(chosen).get();if(!chosen.enabled||!rows.includes(chosen))throw Error('账号已停用或删除');if(sessionId){if(sticky.size>=500)sticky.delete(sticky.keys().next().value);sticky.set(sessionId,chosen.id)}return {id:chosen.id,credential}}
      catch(e){chosen.lastError='凭证不可用，需要重新导入或登录';chosen.cooldownUntil=now()+60000;exclude.add(chosen.id);if(exclude.size<rows.length)return this.acquire(sessionId,exclude);throw e}
    },
    failed(id,status){if(id==='desktop')return;const row=find(id);row.lastError='上游 HTTP '+status;row.cooldownUntil=now()+(status===401||status===403?300000:60000);sticky.clear()},
    async tick(){await Promise.all(rows.filter(r=>r.enabled).map(r=>manager(r).get().catch(()=>{})))},
    async refreshBalances(){if(!rows.length)return this.status();const result=await Promise.all(rows.map(async r=>{const b=await readBalance(r);return [r,b]}));for(const [r,b] of result)r.balance=b;return this.status()},
    async preview(){if(!rows.length)return desktop();const row=(preferred==='auto'?null:rows.find(r=>r.id===preferred&&r.enabled&&!(r.cooldownUntil>now())))??readyRows(new Set())[0];if(!row)throw Error('账号池中没有可用账号');return manager(row).get()},
    count(){return rows.length},
  }
}
