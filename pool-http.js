export function poolHandler(pool, login, modelSettings) {
  return async (req,res) => {
    const reply=(code,data)=>{res.writeHead(code,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(data))}
    const address=req.socket?.remoteAddress
    if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address)) return reply(403,{ok:false,error:'仅允许本机管理账号池'})
    if(req.method!=='POST')return reply(405,{ok:false,error:'只接受 POST'})
    if(req.headers['x-qwenwork-action']!=='pool-v1')return reply(403,{ok:false,error:'缺少管理操作标记'})
    const origin=req.headers.origin
    if(origin && !['null','dsh-app://app'].includes(origin)) {
      try {const o=new URL(origin);if(!['127.0.0.1','localhost','[::1]'].includes(o.hostname)||o.host!==req.headers.host)return reply(403,{ok:false,error:'拒绝跨站管理请求'})}catch{return reply(403,{ok:false,error:'无效请求来源'})}
    }
    if(!String(req.headers['content-type']??'').startsWith('application/json'))return reply(415,{ok:false,error:'需要 JSON'})
    try {
      let text='';for await(const c of req){text+=c;if(Buffer.byteLength(text)>16384)throw Error('请求过大')}
      const body=JSON.parse(text)
      if(body.action==='login-start'){return reply(200,{ok:true,login:login.start(body.label)})}
      if(body.action==='login-poll'){return reply(200,{ok:true,login:await login.poll(body.id)})}
      if(body.action==='login-cancel'){return reply(200,{ok:true,login:login.cancel()})}
      if(body.action==='model-update'){if(!modelSettings)throw Error('模型设置不可用');return reply(200,{ok:true,models:modelSettings().update(body.id,{enabled:body.enabled,contextWindow:body.contextWindow,inputModalities:body.inputModalities})})}
      if(body.action==='model-reset'){if(!modelSettings)throw Error('模型设置不可用');return reply(200,{ok:true,models:modelSettings().reset(body.id)})}
      if(body.action==='preferred')pool().setPreferred(body.id)
      else if(body.action==='capture')await pool().capture(body.label)
      else if(body.action==='update')pool().update(body.id,{label:body.label,enabled:body.enabled})
      else if(body.action==='remove')pool().remove(body.id)
      else throw Error('未知账号池操作')
      reply(200,{ok:true,pool:pool().status()})
    }catch(e){reply(400,{ok:false,error:e.message??'账号池操作失败'})}
  }
}
