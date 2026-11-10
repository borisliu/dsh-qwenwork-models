import assert from 'node:assert/strict';import {apply} from './index.js';
let adapter;apply({effect:f=>f(),inject(){},llm:{registerAdapter(p,a){adapter=a;return()=>{}},registerConfigurableProviders(){return()=>{}}}},{});
const tool={name:'echo',description:'Return the supplied value',parameters:{type:'object',properties:{value:{type:'string'}},required:['value']}};
for(const model of ['qwen3.8-max','qwen3.7-plus','glm-5.2']){
const start=Date.now(), messages=[{role:'user',content:[{type:'text',text:'Call echo with value PONG. After its result, reply with only its value.'}]}];let blocks=[],finish;
for await(const c of adapter.stream({provider:'qwenwork',model,messages,tools:[tool],maxTokens:1024,signal:AbortSignal.timeout(60000)})){if(c.type==='block-end')blocks.push(c.block);if(c.type==='finish')finish=c.reason.kind}
assert.equal(finish,'tool-calls',model+' did not call echo');const calls=blocks.filter(b=>b.type==='tool-call');assert(calls.length>0);messages.push({role:'assistant',content:blocks});for(const c of calls){assert.equal(c.name,'echo');messages.push({role:'tool',toolCallId:c.id,content:[{type:'text',text:JSON.parse(c.arguments).value}]})}
let text='',end;for await(const c of adapter.stream({provider:'qwenwork',model,messages,tools:[tool],maxTokens:1024,signal:AbortSignal.timeout(60000)})){if(c.type==='text-delta')text+=c.text;if(c.type==='finish')end=c.reason.kind}
assert.equal(end,'stop');assert.match(text,/PONG/);console.log(model,JSON.stringify({toolCalls:calls.length,answer:text,finish:end,ms:Date.now()-start}));}
