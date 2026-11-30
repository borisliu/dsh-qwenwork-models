import assert from 'node:assert/strict';import {apply} from './index.js';
// 真实网关联调：两种协议各跑一遍完整工具调用回路。
// 旗舰版里 OpenAI 兼容端点与 Anthropic 端点的模型是不重叠的，两边都要覆盖。
let adapter;apply({effect:f=>f(),inject(){},llm:{registerAdapter(p,a){adapter=a;return()=>{}},registerConfigurableProviders(){return()=>{}}}},{});
const tool={name:'echo',description:'Return the supplied value',parameters:{type:'object',properties:{value:{type:'string'}},required:['value']}};
const models=await adapter.listModels('qwenwork');
console.log('模型目录:',models.map(m=>m.id).join(', '));
assert(models.length>0,'模型目录为空');
assert(models.some(m=>m.id==='deepseek-v4-pro'),'目录里缺少 deepseek-v4-pro');
assert(models.some(m=>m.id==='qwen3.8-max-preview'),'目录里缺少 qwen3.8-max-preview');
for(const model of ['deepseek-v4-pro','qwen3.8-max-preview']){
const start=Date.now(), messages=[{role:'user',content:[{type:'text',text:'Call echo with value PONG. After its result, reply with only its value.'}]}];let blocks=[],finish;
for await(const c of adapter.stream({provider:'qwenwork',model,messages,tools:[tool],maxTokens:1024,signal:AbortSignal.timeout(60000)})){if(c.type==='block-end')blocks.push(c.block);if(c.type==='finish')finish=c.reason.kind}
assert.equal(finish,'tool-calls',model+' did not call echo');const calls=blocks.filter(b=>b.type==='tool-call');assert(calls.length>0);messages.push({role:'assistant',content:blocks});for(const c of calls){assert.equal(c.name,'echo');messages.push({role:'tool',toolCallId:c.id,content:[{type:'text',text:JSON.parse(c.arguments).value}]})}
let text='',end;for await(const c of adapter.stream({provider:'qwenwork',model,messages,tools:[tool],maxTokens:1024,signal:AbortSignal.timeout(60000)})){if(c.type==='text-delta')text+=c.text;if(c.type==='finish')end=c.reason.kind}
assert.equal(end,'stop');assert.match(text,/PONG/);console.log(model,JSON.stringify({toolCalls:calls.length,answer:text,finish:end,ms:Date.now()-start}));}
