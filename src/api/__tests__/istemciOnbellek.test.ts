// İstemci önbellekleri: OKUNAMAYAN yanıt saklanmaz, yoksa "Tekrar dene" süre dolana kadar aynı
// hatayı gösterirdi.
//   IO1 okunan yanıt saklanır; okunamayan (ok:false / düşen istek) sonraki çağrıda yeniden okunur
//   IO2 yoldaki istek paylaşılır; "bugün kayıt yok" okunmuş yanıttır
//   IO3 hızlı bağlantılar yalnız etkin Nöbet bağlantılarıdır; okunamazsa reddeder
//   IO4 sohbet listesi: `degraded` (DB okunamadı) boş liste sayılmaz
//   IO5 servis kaldırma: sunucunun reddi (409) sebebiyle reddedilir, "kaldırıldı" sayılmaz
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nobetciApi } from '../nobetciApi';
import { dynatraceApi } from '../dynatraceApi';
import { aiAnalystApi } from '../aiAnalystApi';
import { inventoryApi } from '../inventoryApi';
import { ansibleApi } from '../ansibleApi';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const getir = vi.fn();
const sirala = (...yanitlar: (Response | Error)[]) => {
  for (const y of yanitlar) {
    if (y instanceof Error) {
      getir.mockRejectedValueOnce(y);
    } else {
      getir.mockResolvedValueOnce(y);
    }
  }
};

beforeEach(() => {
  getir.mockReset();
  vi.stubGlobal('fetch', getir);
  nobetciApi.invalidate();
  dynatraceApi.invalidateCache();
});
afterEach(() => vi.unstubAllGlobals());

describe('İstemci önbellekleri', () => {
  const SAGLIKLI_AI = { ok: true, configured: true };
  const kolonlar = () => inventoryApi.columns('Inventory');
  it.each([
    ['nöbet bugün', nobetciApi.today, { ok: false, source: 'none' }, { ok: true, name: 'A' }],
    ['nöbet takvimi', nobetciApi.list, { ok: false, error: 'x' }, { ok: true, records: [] }],
    ['Dynatrace', dynatraceApi.health, { ok: true, mcpConnected: false }, { mcpConnected: true }],
    ['AI Analist', aiAnalystApi.health, { ok: true, configured: false }, SAGLIKLI_AI],
    ['envanter kolonları', kolonlar, { ok: false, error: 'x' }, { ok: true, columns: [] }]
  ] as [string, () => Promise<unknown>, object, object][])(
    'IO1 %s: yalnız okunan yanıt saklanır',
    async (_ad, oku, okunamayan, okunan) => {
      sirala(json(okunamayan), new Error('ağ yok'), json(okunan));
      expect(await oku()).toEqual(okunamayan);
      await expect(oku()).rejects.toThrow('ağ yok');
      expect(await oku()).toEqual(okunan);
      expect(await oku()).toEqual(okunan);
      expect(getir).toHaveBeenCalledTimes(3);
    }
  );

  it('IO2 yoldaki istek paylaşılır; "bugün kayıt yok" saklanır; invalidate yeniden okutur', async () => {
    const yok = { ok: false, source: 'api', message: 'Bugün için kayıt yok.' };
    sirala(json(yok), json({ ok: true, name: 'A' }));
    expect(await Promise.all([nobetciApi.today(), nobetciApi.today()])).toEqual([yok, yok]);
    expect(await nobetciApi.today()).toEqual(yok);
    expect(getir).toHaveBeenCalledTimes(1);
    nobetciApi.invalidate();
    expect(await nobetciApi.today()).toMatchObject({ name: 'A' });
  });

  it('IO3 bağlantılar: etkin Nöbet olanlar; okunamazsa reddeder ve saklanmaz', async () => {
    const bag = (id: string, ek: object) => ({ id, label: id, url: '/', ...ek });
    sirala(
      json({ ok: false, message: 'Bağlantı tablosu yok.' }),
      json({
        ok: true,
        links: [
          bag('a', { category: 'Nöbet' }),
          bag('b', { category: 'Nöbet', isActive: false }),
          bag('c', { category: 'Genel' })
        ]
      })
    );
    await expect(nobetciApi.links()).rejects.toThrow('Bağlantı tablosu yok.');
    expect((await nobetciApi.links()).map((l) => l.id)).toEqual(['a']);
    await nobetciApi.links();
    expect(getir).toHaveBeenCalledTimes(2);
  });

  it('IO4 sohbet listesi: DB okunamadıysa (degraded) boş liste sayılmaz', async () => {
    const liste = [{ id: 1, title: 'Bir' }];
    sirala(
      json({ ok: true, conversations: [], degraded: true, error: 'DB kapalı' }),
      json({ ok: false, message: 'Yetkiniz yok.' }),
      json({ ok: true, conversations: liste })
    );
    await expect(aiAnalystApi.listConversations()).rejects.toThrow('DB kapalı');
    await expect(aiAnalystApi.listConversations()).rejects.toThrow('Yetkiniz yok.');
    expect(await aiAnalystApi.listConversations()).toEqual(liste);
  });

  it('IO5 servis kaldırma reddi sebebiyle gelir', async () => {
    sirala(json({ ok: false, message: 'Açık talep var.' }, 409), json({ ok: true, items: [] }));
    await expect(ansibleApi.deleteSsItem('a1')).rejects.toThrow('Açık talep var.');
    expect(await ansibleApi.deleteSsItem('a1')).toEqual({ ok: true, items: [] });
  });
});
