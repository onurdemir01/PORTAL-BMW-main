// server/util/undici-h1.cjs — undici dispatcher'lari HTTP/1.1 ile kurar (2026-12-02, undici 8).
//
// undici 8 HTTPS'te HTTP/2'yi VARSAYILAN acar (allowH2). Portal'in disari giden istemcileri (OCO, SMART,
// MCP / Dynatrace) kurum vekili ve TLS ile HTTP/1.1'de dogrulandi; 7.x davranisi `allowH2: false` ile
// aynen korunur. ProxyAgent secenegi ic Agent'a ve tunel baglayicisina gecirir (undici 8
// lib/dispatcher/proxy-agent.js). Bu modul disinda `new Agent(` / `new ProxyAgent(` yazilmaz (UH2 bekcisi).
'use strict';

/** Her dispatcher'a eklenen secenek: HTTP/2 kapali. */
const HTTP1 = Object.freeze({ allowH2: false });

/** HTTP/1.1 Agent (dogrudan baglanti). */
function agent(secenekler = {}) {
  const { Agent } = require('undici');
  return new Agent({ ...secenekler, ...HTTP1 });
}

/** HTTP/1.1 ProxyAgent (vekil uzerinden; tunel icindeki istek de HTTP/1.1). */
function proxyAgent(secenekler = {}) {
  const { ProxyAgent } = require('undici');
  return new ProxyAgent({ ...secenekler, ...HTTP1 });
}

/**
 * undici 8 dispatcher'i ile istek: npm undici'nin KENDI fetch'i. Node'un yerlesik fetch'i (Node 22'de eski
 * gomulu undici) undici 8 Agent'inin isleyici arayuzunu tasiyamaz; istek sessizce duser (CI, Node 22:
 * uzun is Teams kartlari gitmedi). `dispatcher` verilen her fetch buradan gecer (UH4 bekcisi).
 */
function fetch(url, init) {
  return require('undici').fetch(url, init);
}

module.exports = { HTTP1, agent, proxyAgent, fetch };
