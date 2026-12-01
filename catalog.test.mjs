import test from 'node:test';import assert from 'node:assert/strict';import {createCatalog,parseDesktopCatalog,mergeCatalog,FLAGSHIP_MODELS,ANTHROPIC,OPENAI} from './catalog.js';
const entry=(over={})=>`{"icon_url":"https://img/x.svg","icon_size":"sm","key":"${over.key??'pro'}","i18n":{"display_name":{"en":"${over.en??'Pro'}","zh":"${over.zh??'高级'}","zh-TW":"高級"},"description":{"en":"d","zh":"d","zh-TW":"d"}},"enable":${over.enable??true},"order":${over.order??1},"is_default":${over.isDefault??true},"source":"system","price_factor":1,"cost_factor":1,"show_zero_price_factor":true,"max_input_tokens":${over.maxInput??1000000},"context_config":{"1M":{"token_count":1000000,"is_default":true}},"is_vl":${over.isVl??false},"is_reasoning":${over.isReasoning??true},"harness":"oc","format":"${over.format??'openai/chat-completions'}","mode_revision":3}`;

test('desktop log entry is parsed into id, protocol, vision and context',()=>{const rows=parseDesktopCatalog(entry());assert.equal(rows.length,1);assert.equal(rows[0].id,'pro');assert.equal(rows[0].protocol,OPENAI);assert.equal(rows[0].vision,false);assert.equal(rows[0].reasoning,true);assert.equal(rows[0].contextWindow,1000000);assert.equal(rows[0].name,'高级')});

test('anthropic format maps to the anthropic protocol',()=>{const rows=parseDesktopCatalog(entry({key:'qwen4-max',format:'anthropic/messages',isVl:true}));assert.equal(rows[0].protocol,ANTHROPIC);assert.equal(rows[0].vision,true)});

test('disabled entries never enter the catalog',()=>{assert.equal(parseDesktopCatalog(entry({enable:false})).length,0)});

test('builtin table keeps its verified protocol even when the desktop says otherwise',()=>{const merged=mergeCatalog(FLAGSHIP_MODELS,[{id:'pro',name:'高级',protocol:ANTHROPIC,vision:true,reasoning:true,contextWindow:1000000}]);const pro=merged.find(m=>m.id==='pro');assert.equal(pro.protocol,OPENAI);assert.equal(pro.vision,false)});

test('desktop discovers models missing from the builtin table',()=>{const merged=mergeCatalog(FLAGSHIP_MODELS,[{id:'new-one',name:'新模型',protocol:OPENAI,vision:true,reasoning:false,contextWindow:1000000}]);const added=merged.find(m=>m.id==='new-one');assert.ok(added);assert.equal(added.source,'desktop');assert.equal(added.vision,true)});

test('desktop-only anthropic model is treated as text-only because that endpoint rejects images',()=>{const merged=mergeCatalog(FLAGSHIP_MODELS,[{id:'new-anthropic',name:'新模型',protocol:ANTHROPIC,vision:true,reasoning:false,contextWindow:1000000}]);assert.equal(merged.find(m=>m.id==='new-anthropic').vision,false)});

test('builtin table covers the flagship deployment',()=>{const ids=FLAGSHIP_MODELS.map(m=>m.id);for(const id of ['pro','flash','qwen4-max','qwen3.8-max-preview','qwen3.8-flash','deepseek-v4-pro','deepseek-flash','glm-5.3','glm-5.3-flash'])assert.ok(ids.includes(id),id);assert.equal(FLAGSHIP_MODELS.filter(m=>m.protocol===OPENAI).length,5);assert.equal(FLAGSHIP_MODELS.filter(m=>m.protocol===ANTHROPIC).length,4)});

test('catalog falls back to the builtin table when the desktop log is unreadable',()=>{const c=createCatalog({readDesktop:()=>{throw new Error('日志读不到')}});const list=c.refresh();assert.equal(list.length,FLAGSHIP_MODELS.length);assert.equal(c.get('deepseek-v4-pro').protocol,OPENAI);assert.equal(c.get('不存在的模型'),null)});

test('every builtin model declares a positive maxOutputTokens',()=>{for(const m of FLAGSHIP_MODELS){assert.ok(Number.isSafeInteger(m.maxOutputTokens)&&m.maxOutputTokens>0,`${m.id} missing maxOutputTokens`)}});

test('deepseek and glm entries are marked as reasoning because they emit reasoning tokens',()=>{for(const id of ['deepseek-v4-pro','deepseek-flash','glm-5.3','glm-5.3-flash']){const m=FLAGSHIP_MODELS.find(e=>e.id===id);assert.equal(m.reasoning,true,id)}});

test('mergeCatalog keeps the builtin maxOutputTokens when the desktop refreshes other fields',()=>{const merged=mergeCatalog(FLAGSHIP_MODELS,[{id:'deepseek-flash',name:'DeepSeek',protocol:OPENAI,vision:true,reasoning:true,contextWindow:900000}]);const m=merged.find(e=>e.id==='deepseek-flash');assert.equal(m.maxOutputTokens,128000);assert.equal(m.contextWindow,900000)});

test('a desktop-only model carries no maxOutputTokens so the adapter falls back to the configured default',()=>{const merged=mergeCatalog(FLAGSHIP_MODELS,[{id:'new-one',name:'n',protocol:OPENAI,vision:false,reasoning:false,contextWindow:1000000}]);assert.equal(merged.find(e=>e.id==='new-one').maxOutputTokens,undefined)});
