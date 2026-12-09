// Denetim Kayitlari: AWX is tetikleme ozeti (2026-12-08, kim hangi isi tetikledi).
//   IT-U1 baslatma: kaynak > sablon, is no, AWX, hedef; kaynak sablonla bitiyorsa tekrar yok
//   IT-U2 basarisiz: HTTP durumu ve kod; is no yazilmaz
//   IT-U3 zamanlama: zaman ve schedule no
//   IT-U4 baska eylem / bos / bozuk / dizi ayrinti -> null (ekran ham gosterir); eksik alanlar uydurulmaz
//   IT-U5 kodsuz hata basarili gibi okunmaz; yanitsiz hata 'sonuc belirsiz'; basarisiz satirin etiketi
//   IT-U6 ekran adi AWX sablon adindan farkliysa ikisi de gorunur
import { describe, expect, it } from 'vitest';
import {
  IS_TETIKLEME_ETIKETI,
  isTetiklemeEtiketi,
  isTetiklemeOzeti
} from '@/components/admin/tabs/denetimIsTetikleme';

const j = (o: Record<string, unknown>) => JSON.stringify(o);

describe('isTetiklemeOzeti', () => {
  it('IT-U1 baslatma ozeti; kaynak sablonla bitiyorsa sablon tekrarlanmaz', () => {
    expect(
      isTetiklemeOzeti(
        'awx_job_launch',
        j({ kaynak: 'OpsX', sablon: 'opsx_restart', jobId: 9, awx: 'AWX 1', hedef: 'ORNAPP01' })
      )
    ).toBe('OpsX › opsx_restart · iş #9 · AWX 1 · hedef ORNAPP01');
    expect(
      isTetiklemeOzeti(
        'awx_job_launch',
        j({ kaynak: 'Nginx Hub › Nginx RVP Operations', sablon: 'Nginx RVP Operations', jobId: 3 })
      )
    ).toBe('Nginx Hub › Nginx RVP Operations · iş #3');
    // Sablon adi yoksa numarasi; o da yoksa yalniz kaynak.
    expect(
      isTetiklemeOzeti('awx_job_launch', j({ kaynak: 'Telnet', templateId: 12, jobId: 4 }))
    ).toBe('Telnet › şablon #12 · iş #4');
    expect(isTetiklemeOzeti('awx_job_launch', j({ jobId: null }))).toBe('bilinmiyor · iş no yok');
    expect(IS_TETIKLEME_ETIKETI.awx_job_launch).toBe('AWX işi başlatıldı');
  });

  it('IT-U2 basarisiz baslatma: durum ve kod', () => {
    expect(
      isTetiklemeOzeti(
        'awx_job_launch',
        j({ kaynak: 'LogX › ocp_app_discovery', hataDurumu: 400, hataKodu: 'x_kod', jobId: null })
      )
    ).toBe('LogX › ocp_app_discovery · başlatılamadı (HTTP 400, x_kod)');
    expect(isTetiklemeOzeti('awx_job_launch', j({ kaynak: 'OpsX', hataKodu: 'ECONNRESET' }))).toBe(
      'OpsX · başlatılamadı (ECONNRESET)'
    );
  });

  it('IT-U3 zamanlama: zaman ve schedule no', () => {
    const o = isTetiklemeOzeti(
      'awx_job_schedule',
      j({
        kaynak: 'Self Servis Otomasyon (OCO penceresine zamanlandı)',
        sablon: 'Nginx RVP Operations',
        scheduleId: 81,
        zaman: '2026-12-09T22:00:00.000Z'
      })
    );
    expect(o).toMatch(
      /^Self Servis Otomasyon \(OCO penceresine zamanlandı\) › Nginx RVP Operations · zamanlandı: .+ \(schedule #81\)$/
    );
    expect(isTetiklemeOzeti('awx_job_schedule', j({ kaynak: 'X' }))).toBe('X · zamanlandı');
  });

  it('IT-U4 baska eylem, bos, bozuk ya da dizi ayrinti: null', () => {
    expect(isTetiklemeOzeti('scalex_stop', j({ kaynak: 'X' }))).toBeNull();
    expect(isTetiklemeOzeti('awx_job_launch', null)).toBeNull();
    expect(isTetiklemeOzeti('awx_job_launch', '')).toBeNull();
    expect(isTetiklemeOzeti('awx_job_launch', 'bozuk{')).toBeNull();
    expect(isTetiklemeOzeti('awx_job_launch', '[1]')).toBeNull();
    expect(isTetiklemeOzeti('awx_job_launch', 'null')).toBeNull();
    // toString gibi miras anahtarlar eylem sayilmaz.
    expect(isTetiklemeOzeti('toString', j({ kaynak: 'X' }))).toBeNull();
  });

  it('IT-U5 kodsuz hata, belirsiz sonuc, eski kayit (yalniz result fail) ve etiket', () => {
    expect(
      isTetiklemeOzeti('awx_job_launch', j({ kaynak: 'OpsX', basarisiz: true, hataDurumu: null }))
    ).toBe('OpsX · başlatılamadı');
    expect(
      isTetiklemeOzeti(
        'awx_job_launch',
        j({
          kaynak: 'Telnet',
          basarisiz: true,
          hataDurumu: null,
          hataKodu: 'ECONNRESET',
          sonucBelirsiz: true
        })
      )
    ).toBe(
      "Telnet · sonuç belirsiz: AWX yanıtı alınamadı (ECONNRESET), iş başlamış olabilir; AWX'ten bakın"
    );
    // Bayraksiz eski ayrinti: kaydin sonucu 'fail' ise yine basarisiz okunur.
    expect(isTetiklemeOzeti('awx_job_launch', j({ kaynak: 'OpsX', jobId: null }), 'fail')).toBe(
      'OpsX · başlatılamadı'
    );
    expect(isTetiklemeEtiketi('awx_job_launch', 'fail')).toBe('AWX işi başlatılamadı');
    expect(isTetiklemeEtiketi('awx_job_schedule', 'fail')).toBe('AWX işi zamanlanamadı');
    expect(isTetiklemeEtiketi('awx_job_schedule', 'ok')).toBe('AWX işi zamanlandı');
    expect(isTetiklemeEtiketi('toString')).toBeNull();
  });

  it('IT-U6 ekran adi ve AWX sablon adi', () => {
    expect(
      isTetiklemeOzeti(
        'awx_job_launch',
        j({
          kaynak: 'Self Servis Otomasyon',
          ekranAdi: 'Nginx RVP İşlemleri',
          sablon: 'nginx_rvp_ops',
          jobId: 5
        })
      )
    ).toBe('Self Servis Otomasyon › Nginx RVP İşlemleri (AWX: nginx_rvp_ops) · iş #5');
    expect(
      isTetiklemeOzeti(
        'awx_job_launch',
        j({
          kaynak: 'Server Hub › JVM ayarı',
          ekranAdi: 'JVM ayarı',
          sablon: 'server_hub_fix',
          jobId: 6
        })
      )
    ).toBe('Server Hub › JVM ayarı (AWX: server_hub_fix) · iş #6');
  });
});
