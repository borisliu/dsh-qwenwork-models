import test from 'node:test';import assert from 'node:assert/strict';import {buildOpenAiMessages,buildOpenAiTools,buildAnthropicMessages,buildAnthropicTools,imageOf,textOf} from './messages.js';
const RED='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('openai messages keep system separate and flatten assistant tool calls',()=>{const out=buildOpenAiMessages('你是助手',[{role:'user',content:[{type:'text',text:'在吗'}]},{role:'assistant',content:[{type:'text',text:'在'},{type:'tool-call',id:'c1',name:'echo',arguments:'{"value":"hello"}'}]},{role:'tool',toolCallId:'c1',content:[{type:'text',text:'回显'}]}]);assert.equal(out[0].role,'system');assert.equal(out[1].role,'user');assert.equal(out[1].content[0].text,'在吗');assert.equal(out[2].tool_calls[0].function.name,'echo');assert.equal(out[2].tool_calls[0].function.arguments,'{"value":"hello"}');assert.equal(out[3].role,'tool');assert.equal(out[3].tool_call_id,'c1')});

test('openai messages carry images as image_url parts',()=>{const out=buildOpenAiMessages('',[{role:'user',content:[{type:'text',text:'这图什么颜色'},{type:'image',image:'data:image/png;base64,'+RED}]}]);assert.equal(out[0].content[1].type,'image_url');assert.ok(out[0].content[1].image_url.url.startsWith('data:image/png;base64,'))});

test('openai tools keep the function shape',()=>{const tools=buildOpenAiTools([{name:'echo',description:'Echo',parameters:{type:'object',properties:{value:{type:'string'}}}}]);assert.equal(tools[0].type,'function');assert.equal(tools[0].function.name,'echo');assert.equal(buildOpenAiTools([]),undefined)});

test('anthropic messages lift system to the top level',()=>{const built=buildAnthropicMessages('你是助手',[{role:'user',content:'在吗'}]);assert.equal(built.system,'你是助手');assert.equal(built.messages[0].role,'user');assert.equal(built.messages[0].content[0].text,'在吗')});

test('anthropic tool calls become tool_use blocks and tool results become user blocks',()=>{const built=buildAnthropicMessages('',[{role:'user',content:'call echo'},{role:'assistant',content:[{type:'tool-call',id:'toolu_1',name:'echo',arguments:'{"value":"hello"}'}]},{role:'tool',toolCallId:'toolu_1',content:'回显'}]);const assistant=built.messages.find(m=>m.role==='assistant');assert.equal(assistant.content[0].type,'tool_use');assert.equal(assistant.content[0].id,'toolu_1');assert.deepEqual(assistant.content[0].input,{value:'hello'});const last=built.messages[built.messages.length-1];assert.equal(last.role,'user');assert.equal(last.content[0].type,'tool_result');assert.equal(last.content[0].tool_use_id,'toolu_1');assert.equal(last.content[0].content,'回显')});

test('anthropic merges consecutive same-role messages',()=>{const built=buildAnthropicMessages('',[{role:'user',content:'一'},{role:'user',content:'二'}]);assert.equal(built.messages.length,1);assert.equal(built.messages[0].content.length,2)});

test('anthropic reasoning parts are not replayed upstream',()=>{const built=buildAnthropicMessages('',[{role:'assistant',content:[{type:'reasoning',text:'想了一下'},{type:'text',text:'答案'}]}]);assert.equal(built.messages[0].content.length,1);assert.equal(built.messages[0].content[0].text,'答案')});

test('anthropic images become base64 image blocks',()=>{const built=buildAnthropicMessages('',[{role:'user',content:[{type:'text',text:'看图'},{type:'image',image:'data:image/png;base64,'+RED}]}]);const block=built.messages[0].content[1];assert.equal(block.type,'image');assert.equal(block.source.type,'base64');assert.equal(block.source.media_type,'image/png');assert.equal(block.source.data,RED)});

test('anthropic tools use input_schema',()=>{const tools=buildAnthropicTools([{name:'echo',description:'Echo',parameters:{type:'object',properties:{value:{type:'string'}}}}]);assert.equal(tools[0].name,'echo');assert.equal(tools[0].input_schema.type,'object');assert.equal(buildAnthropicTools([]),undefined)});

test('several image part shapes are accepted, unknown ones are ignored',()=>{assert.equal(imageOf({type:'image_url',image_url:{url:'https://x/y.png'}}).kind,'url');assert.equal(imageOf({type:'image',source:{type:'base64',media_type:'image/jpeg',data:'AA'}}).mediaType,'image/jpeg');assert.equal(imageOf({type:'text',text:'x'}),null);assert.equal(textOf('abc'),'abc');assert.equal(textOf([{type:'text',text:'a'},{type:'text',text:'b'}]),'ab')});
