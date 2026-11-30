import test from 'node:test';import assert from 'node:assert/strict';import {anthropicChunks} from './anthropic.js';

const sse=(lines)=>lines.map(l=>l+'\n').join('');

test('thinking and text blocks become harness chunks',async()=>{const body=sse([
'event:message_start',
'data: {"message":{"content":[],"id":"msg_1","model":"qwen3.8-max-preview","role":"assistant","usage":{"input_tokens":14,"output_tokens":0}},"type":"message_start"}',
'event:content_block_start',
'data: {"content_block":{"signature":"","thinking":"","type":"thinking"},"index":0,"type":"content_block_start"}',
'event:content_block_delta',
'data: {"delta":{"thinking":"想一下","type":"thinking_delta"},"index":0,"type":"content_block_delta"}',
'event:content_block_stop',
'data: {"index":0,"type":"content_block_stop"}',
'event:content_block_start',
'data: {"content_block":{"text":"","type":"text"},"index":1,"type":"content_block_start"}',
'event:content_block_delta',
'data: {"delta":{"text":"PONG","type":"text_delta"},"index":1,"type":"content_block_delta"}',
'event:content_block_stop',
'data: {"index":1,"type":"content_block_stop"}',
'event:message_delta',
'data: {"delta":{"stop_reason":"end_turn","stop_sequence":null},"type":"message_delta","usage":{"cache_creation_input_tokens":0,"cache_read_input_tokens":0,"input_tokens":14,"output_tokens":20}}',
'event:message_stop',
'data: {"type":"message_stop"}',
]);const chunks=[];for await(const c of anthropicChunks(new Response(body),AbortSignal.timeout(5000),5000))chunks.push(c);
assert.deepEqual(chunks.map(c=>c.type),['block-start','reasoning-delta','block-end','block-start','text-delta','block-end','usage','finish']);
assert.equal(chunks[0].blockType,'reasoning');
assert.equal(chunks[1].text,'想一下');
assert.equal(chunks[2].block.text,'想一下');
assert.equal(chunks[4].text,'PONG');
assert.equal(chunks[6].usage.inputTokens,14);
assert.equal(chunks[6].usage.outputTokens,20);
assert.equal(chunks[6].usage.totalTokens,34);
assert.deepEqual(chunks[7].reason,{kind:'stop'})});

test('tool use blocks are collected into one tool-call block',async()=>{const body=sse([
'event:message_start',
'data: {"message":{"content":[],"id":"msg_2","role":"assistant","usage":{"input_tokens":322,"output_tokens":0}},"type":"message_start"}',
'event:content_block_start',
'data: {"content_block":{"id":"toolu_01","input":{},"name":"echo","type":"tool_use"},"index":1,"type":"content_block_start"}',
'event:content_block_delta',
'data: {"delta":{"partial_json":"{\\"value\\": \\"hello\\"","type":"input_json_delta"},"index":1,"type":"content_block_delta"}',
'event:content_block_delta',
'data: {"delta":{"partial_json":"}","type":"input_json_delta"},"index":1,"type":"content_block_delta"}',
'event:content_block_stop',
'data: {"index":1,"type":"content_block_stop"}',
'event:message_delta',
'data: {"delta":{"stop_reason":"tool_use","stop_sequence":null},"type":"message_delta","usage":{"input_tokens":322,"output_tokens":54}}',
'event:message_stop',
'data: {"type":"message_stop"}',
]);const chunks=[];for await(const c of anthropicChunks(new Response(body),AbortSignal.timeout(5000),5000))chunks.push(c);
const end=chunks.find(c=>c.type==='block-end'&&c.block.type==='tool-call');
assert.ok(end);assert.equal(end.block.id,'toolu_01');assert.equal(end.block.name,'echo');assert.deepEqual(JSON.parse(end.block.arguments),{value:'hello'});
const deltas=chunks.filter(c=>c.type==='tool-call-delta');assert.equal(deltas.length,2);assert.equal(deltas[0].name,'echo');
assert.deepEqual(chunks[chunks.length-1].reason,{kind:'tool-calls'})});

test('max_tokens stop reason maps to the max-tokens finish kind',async()=>{const body=sse([
'event:message_start',
'data: {"message":{"content":[],"id":"msg_3","role":"assistant","usage":{"input_tokens":10,"output_tokens":0}},"type":"message_start"}',
'event:content_block_start',
'data: {"content_block":{"text":"","type":"text"},"index":0,"type":"content_block_start"}',
'event:content_block_delta',
'data: {"delta":{"text":"半句","type":"text_delta"},"index":0,"type":"content_block_delta"}',
'event:message_delta',
'data: {"delta":{"stop_reason":"max_tokens"},"type":"message_delta","usage":{"input_tokens":10,"output_tokens":200}}',
'event:message_stop',
'data: {"type":"message_stop"}',
]);const chunks=[];for await(const c of anthropicChunks(new Response(body),AbortSignal.timeout(5000),5000))chunks.push(c);
assert.deepEqual(chunks[chunks.length-1].reason,{kind:'max-tokens'})});

test('ping events are ignored and a truncated stream is rejected',async()=>{const ok=sse(['event:ping','data: {"type":"ping"}','event:message_start','data: {"message":{"usage":{"input_tokens":1,"output_tokens":0}},"type":"message_start"}','event:message_stop','data: {"type":"message_stop"}']);const chunks=[];for await(const c of anthropicChunks(new Response(ok),AbortSignal.timeout(5000),5000))chunks.push(c);assert.deepEqual(chunks.map(c=>c.type),['usage','finish']);assert.equal(chunks[0].usage.inputTokens,1);assert.deepEqual(chunks[1].reason,{kind:'stop'});
const truncated=sse(['event:message_start','data: {"message":{"usage":{"input_tokens":1,"output_tokens":0}},"type":"message_start"}']);await assert.rejects(async()=>{for await(const c of anthropicChunks(new Response(truncated),AbortSignal.timeout(5000),5000))void c},/完成前断开/)});

test('a stream error event is surfaced',async()=>{const body=sse(['event:error','data: {"type":"error","error":{"type":"overloaded_error","message":"模型过载"}}']);await assert.rejects(async()=>{for await(const c of anthropicChunks(new Response(body),AbortSignal.timeout(5000),5000))void c},/模型流错误/)});
