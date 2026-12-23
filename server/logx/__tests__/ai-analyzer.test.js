// server/logx/__tests__/ai-analyzer.test.js - log analizinin dis AI'ya giden istegi: satirlar ve ek baglam maskelenir.
'use strict';

const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const { sahteSir, sirAyari } = require('../../__tests__/fixtures/sahte-sir.cjs');
const saglayici = require('../../ai/provider.cjs');

// Analizci bu islevi yuklenirken alir: sahtesi once kurulur.
const post = mock.method(saglayici, 'httpsPost', async () => ({
  content: [{ text: '```json\n{"summary":"ozet","severity":"info"}\n```' }]
}));
const { analyze } = require('../ai-analyzer.cjs');

Object.assign(process.env, sirAyari('ANTHROPIC_API_KEY'), { AI_PROVIDER: 'anthropic' });

const giden = () => post.mock.calls.at(-1).arguments[3].messages[0].content;
const govde = (metin) => `Aşağıdaki log satırlarını analiz et:\n\`\`\`\n${metin}\n\`\`\``;

test('AIZ1 log satirlari ve ek baglam maskeli gider, uzun satir kesilir', async () => {
  const sir = sahteSir('analiz');
  const satirlar = [`token=${sir}`, 'ali@ornek.com', 42, 'u'.repeat(600)];
  const sonuc = await analyze(satirlar, `ek secret=${sir}\nali@ornek.com`, 'aiz1');
  assert.equal(
    giden(),
    `\nEk bağlam: ek secret=***\n[EMAIL]\n${govde(`token=***\n[EMAIL]\n42\n${'u'.repeat(500)}`)}`
  );
  assert.deepEqual([sonuc.summary, sonuc.maskedCount], ['ozet', 1]);

  await analyze(['tek satir'], '', 'aiz1');
  assert.equal(giden(), govde('tek satir'));
});
