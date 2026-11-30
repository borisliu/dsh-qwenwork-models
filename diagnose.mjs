import {apply,__probeCredential} from './index.js';
// 诊断脚本：跑一遍凭证、两种协议的模型与工具调用，看看当前账号到底能用什么。
let adapter;apply({effect:f=>f(),inject(){},llm:{registerAdapter(p,a){adapter=a;return()=>{}},registerConfigurableProviders(){return()=>{}}}},{});
console.log('credential',JSON.stringify(__probeCredential()));
console.log('models',JSON.stringify((await adapter.listModels('qwenwork')).map(m=>m.id)));
// 两种协议各挑一个模型：deepseek-v4-pro 走 OpenAI 兼容端点，qwen3.8-max-preview 走 Anthropic 端点。
for(const model of ['deepseek-v4-pro','qwen3.8-max-preview','pro','glm-5.3-flash']){
const t=Date.now();let n=0,text='',first=null;
try{for await(const c of adapter.stream({provider:'qwenwork',model,messages:[{role:'user',content:[{type:'text',text:'Reply only PONG'}]}],maxTokens:512,signal:AbortSignal.timeout(60000)})){n++;first??=Date.now()-t;if(c.type==='text-delta')text+=c.text}
console.log(model,{n,text,first,ms:Date.now()-t})}catch(e){console.log(model,{error:e.message,ms:Date.now()-t})}}
const t=Date.now();try{for await(const c of adapter.stream({provider:'qwenwork',model:'deepseek-v4-pro',messages:[{role:'user',content:[{type:'text',text:'Call echo with value hello; do not answer in text.'}]}],tools:[{name:'echo',description:'Echo value',parameters:{type:'object',properties:{value:{type:'string'}},required:['value']}}],maxTokens:512,signal:AbortSignal.timeout(60000)})){console.log('toolChunk',JSON.stringify(c))}}catch(e){console.log('toolError',e.message,Date.now()-t)}
