import {randomBytes,randomUUID,createHash} from 'node:crypto'
const ORIGIN='https://gateway.qwenwork.cn'
const CLIENT='e883ade2-e6e3-4d6d-adf7-f92ceff5fdcb'
// 验证用的候选模型：旗舰版里同一个模型可能只认一种协议，
// 所以先试 OpenAI 兼容端点，再试 Anthropic 端点，只要有一个能回一句话就算凭证可用。
const VERIFY_OPENAI_MODELS=['pro','deepseek-v4-pro','deepseek-flash','glm-5.3-flash','glm-5.3','qwen3.8-max-preview','qwen3.8-flash','qwen4-max','flash']
const VERIFY_ANTHROPIC_MODELS=['qwen3.8-max-preview','qwen3.8-flash','qwen4-max','flash','pro','deepseek-v4-pro']
const ALLOWED_HOSTS=['qwenwork.cn','mulerun.cn','xiaoluozi.cn']
function allowedHost(hostname){return ALLOWED_HOSTS.some(d=>hostname===d||hostname.endsWith('.'+d))}
export function createWebLogin({addCredential,fetchImpl=fetch,now=Date.now,verifyModel=true}) {
  let job=null,busy=false
  const headers={accept:'application/json','user-agent':'deepseek-harness/0.2.1-rc.2 (+https://github.com/deepseek-ai/deepseek-harness)'}
  function publicState(){if(!job)return {phase:'idle'};return {id:job.id,phase:job.phase,url:job.phase==='pending'?job.url:undefined,expiresAt:new Date(job.deadline).toISOString(),message:job.message??null}}
  async function json(url,options={}){const r=await fetchImpl(url,{...options,headers:{...headers,...options.headers},redirect:'error',signal:job.controller.signal});if(!r.ok){await r.body?.cancel();throw Error('授权服务返回 HTTP '+r.status+'；请在官方页面完成登录或验证后重试')}return r.json()}
  // 凭证有效性验证：候选模型逐个试，两种协议都试，全失败才拒绝入池。
  async function verifyCredential(baseUrl,accessKey){
    for(const model of VERIFY_OPENAI_MODELS){
      try{const proof=await json(baseUrl+'/chat/completions',{method:'POST',headers:{authorization:'Bearer '+accessKey,'content-type':'application/json'},body:JSON.stringify({model,messages:[{role:'user',content:'Reply only OK'}],max_tokens:64,stream:false})});if(proof?.choices?.[0]?.message)return model}catch{}
    }
    for(const model of VERIFY_ANTHROPIC_MODELS){
      try{const proof=await json(baseUrl+'/messages',{method:'POST',headers:{'x-api-key':accessKey,authorization:'Bearer '+accessKey,'anthropic-version':'2023-06-01','content-type':'application/json'},body:JSON.stringify({model,max_tokens:64,messages:[{role:'user',content:'Reply only OK'}]})});if(Array.isArray(proof?.content)&&proof.content.length)return model}catch{}
    }
    throw Error('模型调用验证失败，拒绝入池：这个账号的模型目录里没有可用的模型')
  }
  return {
    start(label){if(busy)throw Error('上一项授权请求尚未结束，请稍后重试');if(job&&['pending','verifying'].includes(job.phase))throw Error('已有登录任务，请先完成或取消');const verifier=randomBytes(48).toString('base64url'),challenge=createHash('sha256').update(verifier).digest('base64url'),nonce=randomUUID();const u=new URL('/device/selectAccounts',ORIGIN);u.search=new URLSearchParams({challenge,challenge_method:'S256',nonce,machine_id:randomUUID(),client_id:CLIENT,redirect_uri:'qwenwork-cn://'});job={id:randomUUID(),phase:'pending',verifier,challenge,nonce,url:u.href,label:String(label??'').trim().slice(0,80),deadline:now()+300000,controller:new AbortController()};return publicState()},
    status(){if(job&&now()>job.deadline&&['pending','verifying'].includes(job.phase)){job.controller.abort();job.phase='expired';job.message='授权链接已过期，请重新添加账号'}return publicState()},
    cancel(){if(job){job.controller.abort();job.phase='cancelled';job.verifier=''}return publicState()},
    async poll(id){if(!job||id!==job.id)throw Error('登录任务不存在');this.status();if(job.phase!=='pending'||busy)return publicState();busy=true;const active=job;let timeout=setTimeout(()=>active.controller.abort(),20000)
      try {
        const u=new URL('/api/v1/deviceToken/poll',ORIGIN);u.search=new URLSearchParams({nonce:active.nonce,verifier:active.verifier,challenge_method:'S256'})
        const r=await fetchImpl(u,{headers,redirect:'error',signal:active.controller.signal});if(r.status===404){await r.body?.cancel();return publicState()}if(!r.ok){await r.body?.cancel();throw Error('授权轮询返回 HTTP '+r.status+'；请完成官方验证或重新开始')}
        const token=await r.json();if(!token.token)return publicState();if(token.nonce!==active.nonce||token.code_challenge!==active.challenge||token.code_challenge_method!=='S256')throw Error('授权绑定校验失败，拒绝入池')
        active.phase='verifying'
        const context=await json(ORIGIN+'/api/v1/adapter/user/account-context?include=user,plan,quota,page,data_sharing',{headers:{authorization:'Bearer '+token.token}})
        const account=context.data?.user??context.data??context.user??context
        const uid=account.id??account.user_id??account.uid
        if(typeof uid!=='string'||!uid)throw Error('官方账号信息缺少稳定身份，拒绝入池')
        const minted=await json(ORIGIN+'/api/desktop-sessions',{method:'POST',headers:{authorization:'Bearer '+token.token,'content-type':'application/json'},body:JSON.stringify({})})
        const base=new URL(minted.base_url)
        if(base.protocol!=='https:'||!allowedHost(base.hostname))throw Error('模型凭证返回未知服务地址，拒绝入池')
        if(typeof minted.access_token!=='string'||!minted.access_token||!Number.isFinite(minted.expires_at_ms)||minted.expires_at_ms<=now()+60000)throw Error('未取得有效模型凭证，账号尚未加入')
        const baseUrl=base.href.replace(/\/+$/,'').replace(/\/v1$/,'')+'/v1'
        if(verifyModel)await verifyCredential(baseUrl,minted.access_token)
        if(active!==job||active.controller.signal.aborted)throw Error('登录已取消')
        await addCredential({accessKey:minted.access_token,baseUrl,expiresAtMs:minted.expires_at_ms,ttlMs:minted.ttl_ms??7200000,balanceAuth:{token:token.token,userId:uid,expiresAtMs:typeof token.expires_at==='string'?Date.parse(token.expires_at):(typeof token.expires_in==='number'?now()+token.expires_in*1000:0)},accountIdentity:'web:'+uid,identity:'web:'+uid+'|'+String(minted.session_id??'')},active.label||account.name||'网页登录账号')
        active.phase='complete';active.message='官方授权和模型验证通过，已加入账号池';active.verifier=''
      }catch(e){if(active===job&&active.phase!=='cancelled'){active.phase='failed';active.message=e.name==='AbortError'?'授权请求超时或已取消，请重试':String(e.message??'授权失败');active.verifier=''}}finally{clearTimeout(timeout);busy=false}
      return publicState()
    },
  }
}
