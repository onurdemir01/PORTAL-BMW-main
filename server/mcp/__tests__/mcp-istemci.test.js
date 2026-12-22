// server/mcp/__tests__/mcp-istemci.test.js — MCP istemcisi GERCEK bir HTTP sunucusuna karsi.
//
// Baglanti katmani hazir pakettir (@modelcontextprotocol/client). Paket degisince portalin gordugu davranis
// degismesin diye beklentiler paketin ic adlariyla degil, sunucuya GIDEN istekle ve portala DONEN sonucla yazilir.
//   MI1 el sikisma: kimlik, ayarlanan basliklar ve oturum numarasi her istekte
//   MI2 verilen adres olmazsa /mcp yolu; ikinci cagri yeniden el sikismaz
//   MI3 arac yaniti: JSON ve SSE ayni sonucu verir; duz metin, isError, metinsiz icerik
//   MI4 arac listesi: sema aynen gecer, butun sayfalar gelir; cikti semasi denetlenmez
//   MI5 sunucunun hata metni ve HTTP durumu kaybolmaz (401, JSON-RPC hatasi)
//   MI6 sunucu oturumu unutunca ya da kapanip acilinca istemci kendiliginden toparlar; suren baska cagrilar
//       kesilmez, baska hatada istek tekrarlanmaz
//   MI7 yanit vermeyen sunucu sure sinirinda birakilir, yarim baglanti kapanir
//   MI8 yonlendirme yalniz ayni sunucuda izlenir; ayarlanan baslik baska sunucuya gitmez
'use strict';

// Modul yuklenirken okunur: sure siniri testi 10 saniye beklemesin.
process.env.MCP_CONNECT_TIMEOUT_MS = '600';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createMcpClient } = require('../client.cjs');

const JSON_TURU = { 'content-type': 'application/json' };
const metin = (text) => ({ content: [{ type: 'text', text }] });

/**
 * Sahte MCP sunucusu. `ayar.yanitla(m)` arac cagrisinin sonucunu verir; `ayar.araya` istegi devralabilir;
 * `ayar.oturumsuz` oturum numarasi vermez; `ayar.yol` MCP yolu (varsayilan /mcp).
 */
async function sunucuAc(ayar = {}) {
  const istekler = [];
  const oturumlar = new Set();
  const baglantilar = new Set();
  const sonuc = (m) => {
    if (m.method === 'initialize') {
      return {
        protocolVersion: m.params.protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'sahte', version: '1' },
        instructions: 'Once ortami sor.'
      };
    }
    if (m.method === 'tools/list') {
      const sayfalar = ayar.sayfalar || [[]];
      const i = Number(m.params?.cursor || 0);
      return {
        tools: sayfalar[i],
        ...(i + 1 < sayfalar.length ? { nextCursor: String(i + 1) } : {})
      };
    }
    return ayar.yanitla ? ayar.yanitla(m) : metin('{}');
  };
  const isle = (req, res, m) => {
    istekler.push({ yontem: req.method, yol: req.url, basliklar: req.headers, m });
    if (ayar.araya?.(req, res, m)) {
      return;
    }
    if (req.url !== (ayar.yol || '/mcp')) {
      res.writeHead(404).end('bulunamadi');
      return;
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    const baslik = { ...JSON_TURU };
    if (ayar.oturumsuz) {
      // Oturum numarasi vermez, denetlemez.
    } else if (m.method === 'initialize') {
      baslik['mcp-session-id'] = `oturum-${oturumlar.size + 1}`;
      oturumlar.add(baslik['mcp-session-id']);
    } else if (!oturumlar.has(req.headers['mcp-session-id'])) {
      const error = { code: -32001, message: 'Session not found' };
      res.writeHead(404, JSON_TURU).end(JSON.stringify({ jsonrpc: '2.0', id: null, error }));
      return;
    }
    if (m.id === undefined) {
      res.writeHead(202).end();
      return;
    }
    const r = sonuc(m);
    const govde = JSON.stringify({ jsonrpc: '2.0', id: m.id, ...(r.error ? r : { result: r }) });
    if (ayar.sse) {
      baslik['content-type'] = 'text/event-stream';
      res.writeHead(200, baslik).end(`event: message\ndata: ${govde}\n\n`);
      return;
    }
    res.writeHead(200, baslik).end(govde);
  };
  const s = http.createServer((req, res) => {
    let ham = '';
    req.on('data', (d) => (ham += d));
    req.on('end', () => isle(req, res, ham ? JSON.parse(ham) : null));
  });
  s.on('connection', (b) => {
    baglantilar.add(b);
    b.on('close', () => baglantilar.delete(b));
  });
  const dinle = (port) => new Promise((r) => s.listen(port, '127.0.0.1', r));
  await dinle(0);
  const { port } = s.address();
  const kapat = () =>
    new Promise((r) => {
      s.close(r);
      baglantilar.forEach((b) => b.destroy());
    });
  return {
    istekler,
    oturumlar,
    port,
    kok: `http://127.0.0.1:${port}`,
    adet: (yontem) => istekler.filter((i) => i.m?.method === yontem).length,
    kapat,
    ac: () => dinle(port)
  };
}

/** Sunucuyu ve istemciyi kurar, konsolu susturur, sonunda ikisini de kapatir. */
async function kosul(ayar, is) {
  const eski = { log: console.log, warn: console.warn, error: console.error };
  const satirlar = [];
  const yaz = (...a) => satirlar.push(a.map(String).join(' '));
  Object.assign(console, { log: yaz, warn: yaz, error: yaz });
  const s = await sunucuAc(ayar);
  const istemci = createMcpClient({
    name: 'sahte',
    url: ayar.url ? ayar.url(s) : `${s.kok}/mcp`,
    headers: { 'x-portal-dene': 'deger-1' },
    _backoffBaseMs: 1,
    _backoffMaxMs: 1,
    ...ayar.istemci
  });
  try {
    await is({ s, istemci, satirlar });
  } finally {
    await istemci.disconnect();
    await s.kapat();
    Object.assign(console, eski);
  }
}

test('MI1 el sikisma: kimlik, ayarlanan basliklar ve oturum numarasi her istekte', async () => {
  await kosul({}, async ({ s, istemci }) => {
    await istemci.callTool('durum', { a: 1 });
    const [ilk] = s.istekler;
    assert.equal(ilk.m.method, 'initialize');
    assert.deepEqual(ilk.m.params.clientInfo, { name: 'bmw-portal', version: '1.0' });
    assert.deepEqual(ilk.m.params.capabilities, {});
    assert.match(ilk.m.params.protocolVersion, /^2025-/);
    assert.equal(ilk.basliklar['mcp-session-id'], undefined);
    assert.equal(s.adet('notifications/initialized'), 1);
    for (const { yontem, basliklar, m } of s.istekler) {
      assert.equal(basliklar['x-portal-dene'], 'deger-1', `${yontem} ${m?.method}`);
      if (yontem === 'POST') {
        assert.match(basliklar['content-type'], /^application\/json/);
        assert.match(basliklar.accept, /application\/json/);
        assert.match(basliklar.accept, /text\/event-stream/);
      }
      if (m?.method !== 'initialize') {
        assert.equal(basliklar['mcp-session-id'], 'oturum-1', `${yontem} ${m?.method}`);
      }
    }
    const cagri = s.istekler.find((i) => i.m?.method === 'tools/call').m;
    assert.equal(cagri.params.name, 'durum');
    assert.deepEqual(cagri.params.arguments, { a: 1 });
    assert.equal(await istemci.getServerInstructions(), 'Once ortami sor.');
  });
});

test('MI2 verilen adres olmazsa /mcp yolu denenir; sonraki cagri yeniden el sikismaz', async () => {
  await kosul({ url: (s) => `${s.kok}/` }, async ({ s, istemci }) => {
    assert.equal(await istemci.checkConnect(), true);
    const d = istemci.getStatus();
    assert.equal(d.connected, true);
    assert.equal(d.connectedUrl, `${s.kok}/mcp`);
    assert.equal(d.lastError, null);
    await istemci.callTool('bir');
    await istemci.callTool('iki');
    assert.equal(
      s.istekler.filter((i) => i.yol === '/mcp' && i.m?.method === 'initialize').length,
      1
    );
    assert.equal(s.adet('tools/call'), 2);
  });
});

for (const sse of [false, true]) {
  test(`MI3 arac yaniti portala ayni bicimde ulasir (${sse ? 'SSE' : 'JSON'})`, async () => {
    const yanitlar = {
      nesne: metin('{"n":1,"ad":"İş ğüşöç"}'),
      duz: metin('satir 1\nsatir 2'),
      hatali: { ...metin('Yetki yok: ornek'), isError: true },
      resim: { content: [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }] },
      bos: { content: [] }
    };
    await kosul({ sse, yanitla: (m) => yanitlar[m.params.name] }, async ({ istemci }) => {
      assert.deepEqual(await istemci.callTool('nesne'), { n: 1, ad: 'İş ğüşöç' });
      assert.deepEqual(await istemci.callTool('duz'), { text: 'satir 1\nsatir 2' });
      assert.deepEqual(await istemci.callTool('hatali'), { text: 'Yetki yok: ornek' });
      assert.deepEqual(await istemci.callTool('resim'), yanitlar.resim);
      assert.deepEqual(await istemci.callTool('bos'), yanitlar.bos);
    });
  });
}

test('MI4 arac listesi: sema aynen gecer, butun sayfalar gelir', async () => {
  const inputSchema = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    properties: {
      ortam: { type: 'string', enum: ['prod', 'test'], description: 'Ortam' },
      suzgec: { anyOf: [{ type: 'null' }, { type: 'array', items: { type: 'integer' } }] }
    },
    required: ['ortam'],
    additionalProperties: false
  };
  const sayfalar = [
    [
      { name: 'a', description: 'A araci', inputSchema },
      { name: 'b', inputSchema: { type: 'object' } }
    ],
    [{ name: 'c', description: 'C araci', inputSchema: { type: 'object' } }]
  ];
  await kosul({ sayfalar }, async ({ istemci }) => {
    const tam = await istemci.listToolsFull();
    assert.deepEqual(tam[0], { name: 'a', description: 'A araci', inputSchema });
    assert.equal(tam[1].description, '');
    assert.deepEqual(
      tam.map((t) => t.name),
      ['a', 'b', 'c']
    );
    assert.deepEqual((await istemci.listTools())[0], { name: 'a', description: 'A araci' });
  });
});

test('MI4b aracin cikti semasi denetlenmez: bozuk ya da uymayan sema cagriyi engellemez', async () => {
  const inputSchema = { type: 'object' };
  const semali = (name, tur) => ({
    name,
    inputSchema,
    outputSchema: { type: 'object', properties: { n: { type: tur } } }
  });
  const sayfalar = [[semali('bozuk', 'olmayan-tur'), semali('uymaz', 'number')]];
  const yanitla = () => ({ ...metin('{"n":"yazi"}'), structuredContent: { n: 'yazi' } });
  await kosul({ sayfalar, yanitla }, async ({ istemci }) => {
    assert.equal((await istemci.listToolsFull()).length, 2);
    assert.deepEqual(await istemci.callTool('bozuk'), { n: 'yazi' });
    assert.deepEqual(await istemci.callTool('uymaz'), { n: 'yazi' });
  });
});

test('MI5 sunucunun hata metni ve HTTP durumu kaybolmaz', async () => {
  const araya = (req, res) => {
    res.writeHead(401, { 'content-type': 'text/plain' }).end('Unauthorized: gecerli anahtar yok');
    return true;
  };
  await kosul({ araya }, async ({ istemci }) => {
    await assert.rejects(istemci.callTool('x'), /Unauthorized: gecerli anahtar yok/);
    const d = istemci.getStatus();
    assert.equal(d.connected, false);
    assert.match(d.lastError.message, /Unauthorized: gecerli anahtar yok/);
    assert.match(d.lastError.message, /\b401\b/);
    assert.equal(d.consecutiveFailures, 1);
  });
  const yanitla = () => ({ error: { code: -32602, message: 'ortam alani gerekli' } });
  await kosul({ yanitla }, async ({ istemci }) => {
    await assert.rejects(istemci.callTool('x'), /ortam alani gerekli/);
    assert.equal(istemci.getStatus().connected, true, 'arac hatasi baglantiyi dusurmez');
  });
});

test('MI6 oturum unutulunca ve sunucu yeniden acilinca istemci toparlar', async () => {
  await kosul({ yanitla: () => metin('{"tamam":true}') }, async ({ s, istemci }) => {
    assert.deepEqual(await istemci.callTool('x'), { tamam: true });
    s.oturumlar.clear();
    assert.deepEqual(await istemci.callTool('x'), { tamam: true }, 'oturum unutuldu');
    await s.kapat();
    await assert.rejects(istemci.callTool('x'));
    s.oturumlar.clear();
    await s.ac();
    assert.deepEqual(await istemci.callTool('x'), { tamam: true }, 'sunucu yeniden acildi');
  });
});

test('MI6b ayni anda suren cagrilar: oturum kaybinda hepsi sonuc alir, el sikisma bir kez', async () => {
  // Uc cagri hemen 404 alir; biri eski oturumda ISLENMEYE devam eder ve kesilmemelidir.
  const bekleyen = [];
  const araya = (req, res, m) => {
    if (m?.method !== 'tools/call' || m.params.name !== 'yavas') {
      return false;
    }
    bekleyen.push(() => {
      const result = metin('{"yavas":true}');
      res.writeHead(200, JSON_TURU).end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }));
    });
    return true;
  };
  await kosul({ araya, yanitla: (m) => metin(`"${m.params.name}"`) }, async ({ s, istemci }) => {
    await istemci.callTool('ilk');
    s.oturumlar.clear();
    const yavas = istemci.callTool('yavas');
    const sonuclar = await Promise.all(['a', 'b', 'c'].map((ad) => istemci.callTool(ad)));
    assert.deepEqual(sonuclar, ['a', 'b', 'c']);
    assert.equal(bekleyen.length, 1);
    bekleyen[0]();
    assert.deepEqual(await yavas, { yavas: true });
    assert.equal(s.adet('initialize'), 2, 'ilk baglanti ve bir yeniden baglanma');
  });
});

test('MI6d sonradan kapatilan eski istemci yeni baglantiyi dusurmez', async () => {
  await kosul({ istemci: { _eskiKapatMs: 20 } }, async ({ s, istemci }) => {
    await istemci.callTool('x');
    s.oturumlar.clear();
    await istemci.callTool('x');
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(istemci.getStatus().connected, true);
    await istemci.callTool('x');
    assert.equal(s.adet('initialize'), 2);
  });
});

test('MI6c tekrar yalniz oturum kaybinda: oturumsuz sunucuda 404 ve baska hatalar bir kez denenir', async () => {
  const kurallar = [
    { durum: 404, oturum: false, cagri: 1 },
    { durum: 500, oturum: true, cagri: 1 },
    { durum: 400, metni: 'Bad Request: eksik alan', oturum: true, cagri: 1 },
    { durum: 400, metni: 'Bad Request: No valid session ID provided', oturum: true, cagri: 2 },
    { durum: 404, oturum: true, cagri: 2 }
  ];
  for (const { durum, metni = 'yok', oturum, cagri } of kurallar) {
    const araya = (req, res, m) => {
      if (m?.method !== 'tools/call') {
        return false;
      }
      res.writeHead(durum, { 'content-type': 'text/plain' }).end(metni);
      return true;
    };
    await kosul({ araya, oturumsuz: !oturum }, async ({ s, istemci }) => {
      await assert.rejects(istemci.callTool('x'), new RegExp(metni));
      assert.equal(s.adet('tools/call'), cagri, `${durum} ${metni} oturum=${oturum}`);
    });
  }
});

test('MI7 yanit vermeyen sunucu sure sinirinda birakilir', async () => {
  let kapandi = 0;
  const araya = (req, res) => {
    res.on('close', () => kapandi++);
    return true;
  };
  await kosul({ araya }, async ({ s, istemci }) => {
    const t = Date.now();
    await assert.rejects(istemci.callTool('x'), /timeout/i);
    const ms = Date.now() - t;
    assert.ok(ms >= 550 && ms < 4000, `${ms} ms`);
    assert.equal(istemci.getStatus().connected, false);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(s.istekler.length, 1);
    assert.equal(kapandi, 1, 'yarim kalan el sikisma acik kaldi');
  });
});

test('MI8 yonlendirme yalniz ayni sunucuda izlenir', async () => {
  const yonlendir = (hedef) => (req, res) => {
    if (req.url !== '/mcp') {
      return false;
    }
    res.writeHead(307, { location: hedef }).end();
    return true;
  };
  // Ayni sunucu: /mcp -> /mcp/ (sondaki egik cizgi; Python tabanli MCP sunucularinda siradandir).
  await kosul({ yol: '/mcp/', araya: yonlendir('/mcp/') }, async ({ s, istemci }) => {
    assert.deepEqual(await istemci.callTool('x'), {});
    assert.equal(s.istekler.at(-1).yol, '/mcp/');
  });
  const baska = await sunucuAc();
  try {
    await kosul({ araya: yonlendir(`${baska.kok}/mcp`) }, async ({ istemci }) => {
      await assert.rejects(istemci.callTool('x'), /redirect/i);
    });
    assert.deepEqual(baska.istekler, []);
  } finally {
    await baska.kapat();
  }
});
