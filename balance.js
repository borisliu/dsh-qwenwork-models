export function parseBalance(payload, expectedUid) {
  const data=payload?.data??payload
  const user=data?.user??data
  const uid=user?.id??user?.user_id??user?.uid
  if(typeof uid!=='string'||!uid)throw Error('账号信息缺少身份，无法确认余额归属')
  if(expectedUid && uid!==expectedUid)throw Error('余额账号身份不匹配')
  const quota=data?.quota??user?.quota
  if(!quota||typeof quota!=='object')throw Error('官方未提供额度信息')
  const number=v=>typeof v==='number'&&Number.isFinite(v)?v:null
  const own=quota.user_quota??quota.userQuota??quota
  const remaining=number(quota.remaining)??number(own.remaining)
  if(remaining===null)throw Error('官方未提供可确认的剩余积分')
  return {remaining,unit:typeof own.unit==='string'?own.unit:'credits',used:number(own.used),total:number(own.total),exhausted:quota.exceeded===true||remaining<=0}
}
export function createBalanceReader({now=Date.now,fetchImpl=fetch,ttlMs=60000}={}) {
  const cache=new Map(),pending=new Map()
  return async function read(row) {
    const auth=row.credential?.balanceAuth
    if(!auth?.token)return {state:'unavailable',remaining:null,checkedAt:null,message:'此账号没有余额查询授权，请重新网页登录添加'}
    const key=row.id+'|'+auth.token
    const old=cache.get(key)
    if(old&&now()-old.at<ttlMs)return old.result
    if(pending.has(key))return pending.get(key)
    const task=(async()=>{
      let result
      try {
        if(auth.expiresAtMs&&auth.expiresAtMs<=now())throw Error('余额查询授权已过期，请重新网页登录；模型凭证状态独立显示')
        const r=await fetchImpl('https://gateway.qwenwork.cn/api/v1/adapter/user/account-context?include=user,quota',{headers:{authorization:'Bearer '+auth.token,accept:'application/json','user-agent':'deepseek-harness/0.2.1-rc.2 (+https://github.com/deepseek-ai/deepseek-harness)'},redirect:'error',signal:AbortSignal.timeout(10000)})
        if(!r.ok){await r.body?.cancel();throw Error(r.status===401||r.status===403?'余额查询授权失效，请重新网页登录':'余额查询返回 HTTP '+r.status)}
        result={state:'ok',...parseBalance(await r.json(),auth.userId),checkedAt:new Date(now()).toISOString(),message:null}
      }catch(e){result={state:'error',remaining:null,checkedAt:new Date(now()).toISOString(),message:e.message??'余额查询失败'}}
      cache.set(key,{at:now(),result});if(cache.size>40)cache.delete(cache.keys().next().value)
      return result
    })().finally(()=>pending.delete(key))
    pending.set(key,task);return task
  }
}
