// src/components/admin/__tests__/PlaybookKayitSilme.test.tsx - PKU1..PKU4 (2026-11-02).
// PKU7..PKU8 reddedilen kayıt / silme / geri yükleme (2026-12-24).
//
// Admin > Playbook Kayıtları: silinen varsayılan satırlar restart'ta geri geliyordu. Artık
// silme onayı kaydı kullanan Portal özelliğini söyler, silinen varsayılanlar ayrı bölümde
// listelenir ve "Geri yükle" ile geri getirilir. Gerçek istemci çalışır; yalnız fetch sahtedir.
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import PlaybookRegistryTab, { silmeOnayMetni } from '@/components/admin/tabs/PlaybookRegistryTab';
import { toast } from '@/hooks/useToast';

const satir = {
  id: 7,
  keyName: 'nginx_loadtest_run',
  displayName: 'Nginx Yük Testi',
  description: '',
  category: 'nginx',
  handler: 'host_target',
  playbookPath: '',
  awxTemplateId: 12,
  awxServerId: null,
  envVarName: '',
  enabled: true,
  sourceType: 'awx_template',
  isReadonly: false,
  visibility: 'Admin',
  sortOrder: 0,
  effectiveTemplateId: 12,
  varsayilan: true,
  kullanan: 'Nginx Hub > Yük Testi'
};
const silinen = {
  keyName: 'jvm_heap_status',
  displayName: 'JVM Heap/GC Durumu',
  category: 'jvm',
  deletedBy: 'ali',
  deletedAt: null
};

let liste: Record<string, unknown>;
let sunucular: Record<string, unknown>;
/** Yazma isteklerinin (POST/PUT/DELETE) yanıtı; verilmezse kabul edilir. */
let yazmaYaniti: (() => Promise<Response>) | null;
const istekler: { url: string; method: string }[] = [];
const yanit = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  istekler.length = 0;
  liste = { ok: true, playbooks: [satir], silinenVarsayilanlar: [silinen], silinenHata: null };
  sunucular = { ok: true, servers: [] };
  yazmaYaniti = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (girdi: RequestInfo | URL, init?: RequestInit) => {
      const url = String(girdi);
      const method = init?.method || 'GET';
      istekler.push({ url, method });
      if (url === '/api/ansible/playbooks' && method === 'GET') {
        return yanit(liste);
      }
      if (method !== 'GET' && yazmaYaniti) {
        return yazmaYaniti();
      }
      if (url.includes('/geri-yukle')) {
        liste = { ok: true, playbooks: [satir], silinenVarsayilanlar: [], silinenHata: null };
        return yanit({ ok: true });
      }
      if (method === 'DELETE') {
        return yanit({ ok: true, varsayilan: true, kullanan: satir.kullanan });
      }
      return yanit(sunucular, sunucular.ok ? 200 : 503);
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('Playbook Kayıtları silme / geri yükleme', () => {
  it('PKU1 onay metni kullanan özelliği ve varsayılan notunu söyler', () => {
    const m = silmeOnayMetni(satir);
    expect(m).toContain('Bu kaydı Nginx Hub > Yük Testi kullanıyor; silerseniz o ekran çalışmaz.');
    expect(m).toContain('Silinen varsayılanlar');
    const yalin = silmeOnayMetni({ displayName: 'X', kullanan: null, varsayilan: false });
    expect(yalin).not.toContain('kullanıyor');
    expect(yalin).not.toContain('varsayılan kayıt');
  });

  it('PKU2 silme onayı kullanan uyarısıyla sorulur, onaylanınca silinir (engellenmez)', async () => {
    render(<PlaybookRegistryTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nginx Yük Testi kaydını sil' }));
    const pencere = await screen.findByRole('dialog');
    expect(pencere).toHaveTextContent(
      'Bu kaydı Nginx Hub > Yük Testi kullanıyor; silerseniz o ekran çalışmaz.'
    );
    expect(istekler.some((i) => i.method === 'DELETE')).toBe(false);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sil' }));
    await waitFor(() =>
      expect(
        istekler.some((i) => i.method === 'DELETE' && i.url === '/api/ansible/playbooks/7')
      ).toBe(true)
    );
  });

  it('PKU3 "Silinen varsayılanlar (N)" listelenir; Geri yükle POST atar ve listeyi tazeler', async () => {
    render(<PlaybookRegistryTab />);
    expect(await screen.findByText('Silinen varsayılanlar (1)')).toBeTruthy();
    expect(screen.getByText('JVM Heap/GC Durumu')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Geri yükle/ }));
    await waitFor(() =>
      expect(
        istekler.some(
          (i) =>
            i.method === 'POST' &&
            i.url === '/api/ansible/playbooks/silinen/jvm_heap_status/geri-yukle'
        )
      ).toBe(true)
    );
    await waitFor(() => expect(screen.queryByTestId('silinen-varsayilanlar')).toBeNull());
  });

  it('PKU4 silinenler okunamadıysa "(0)" değil "okunamadı" der; hiç yoksa bölüm görünmez', async () => {
    liste = { ok: true, playbooks: [satir], silinenVarsayilanlar: null, silinenHata: 'tablo yok' };
    const { unmount } = render(<PlaybookRegistryTab />);
    expect(await screen.findByText(/Silinen varsayılanlar okunamadı: tablo yok/)).toBeTruthy();
    expect(screen.queryByText(/Silinen varsayılanlar \(0\)/)).toBeNull();
    unmount();
    liste = { ok: true, playbooks: [satir], silinenVarsayilanlar: [], silinenHata: null };
    render(<PlaybookRegistryTab />);
    await screen.findByText('Nginx Yük Testi');
    expect(screen.queryByTestId('silinen-varsayilanlar')).toBeNull();
  });

  it('PKU5 sunucu listesi okunamadıysa kayıtlı AWX sunucusu "Varsayılan" görünmez', async () => {
    Element.prototype.scrollIntoView = vi.fn(); // jsdom'da yok; form açılınca çağrılır
    liste = { ...liste, playbooks: [{ ...satir, awxServerId: 3 }] };
    render(<PlaybookRegistryTab />);
    fireEvent.click(await screen.findByRole('button', { name: /kaydını düzenle/ }));
    const sec = (await screen.findByLabelText(/^AWX Sunucusu/)) as HTMLSelectElement;
    expect(sec.value).toBe('3');
    expect(sec.selectedOptions[0].textContent).toBe('#3 (listede yok)');
  });

  it('PKU6 AWX sunucu listesi okunamazsa sebep yazar, kayıtlı seçim korunur, tekrar denenir', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    liste = { ...liste, playbooks: [{ ...satir, awxServerId: 3 }] };
    sunucular = { ok: false, message: 'Sunucu tablosu okunamadı.' };
    render(<PlaybookRegistryTab />);
    fireEvent.click(await screen.findByRole('button', { name: /kaydını düzenle/ }));
    const secili = () =>
      (screen.getByLabelText(/^AWX Sunucusu/) as HTMLSelectElement).selectedOptions[0].textContent;
    const kutu = await screen.findByTestId('awx-sunucu-listesi-hatasi');
    expect(kutu.textContent).toMatch(/Sunucu tablosu okunamadı\./);
    expect(secili()).toBe('#3 (ad okunamadı)');
    sunucular = { ok: true, servers: [{ id: 3, name: 'AWX Üç', configured: true }] };
    fireEvent.click(within(kutu).getByRole('button', { name: 'Tekrar dene' }));
    await waitFor(() => expect(secili()).toMatch(/AWX Üç/));
    expect(screen.queryByTestId('awx-sunucu-listesi-hatasi')).toBeNull();
  });

  it('PKU7 reddedilen ya da düşen kayıt: sebep yazılır, form ve yazılanlar durur; kabul edilince kapanır', async () => {
    const hata = vi.spyOn(toast, 'error').mockImplementation(() => {});
    render(<PlaybookRegistryTab />);
    fireEvent.click(await screen.findByText('Yeni Kayıt'));
    const anahtar = () => screen.queryByPlaceholderText('ör. dns_lookup_check') as HTMLInputElement;
    fireEvent.change(anahtar(), { target: { value: 'yeni_kayit' } });
    fireEvent.change(screen.getByPlaceholderText('ör. DNS Çözümleme Kontrolü'), {
      target: { value: 'Yeni kayıt' }
    });
    const kaydet = () => fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));

    yazmaYaniti = async () => yanit({ ok: false, message: 'Bu anahtar kullanılıyor.' }, 409);
    kaydet();
    await waitFor(() => expect(hata).toHaveBeenLastCalledWith('Bu anahtar kullanılıyor.'));
    expect(anahtar().value).toBe('yeni_kayit');

    yazmaYaniti = async () => {
      throw new Error('ağ yok');
    };
    kaydet();
    await waitFor(() => expect(hata).toHaveBeenLastCalledWith('ağ yok'));
    expect(anahtar().value).toBe('yeni_kayit');

    const kayit = { ...satir, id: 8, keyName: 'yeni_kayit', displayName: 'Yeni kayıt' };
    yazmaYaniti = async () => yanit({ ok: true, playbook: kayit });
    kaydet();
    expect(await screen.findByText('Yeni kayıt')).toBeTruthy();
    expect(anahtar()).toBeNull();
    expect(hata).toHaveBeenCalledTimes(2);
  });

  it('PKU8 düşen silme ve geri yükleme sebebiyle yazılır; satır ve düğme yerinde kalır', async () => {
    const hata = vi.spyOn(toast, 'error').mockImplementation(() => {});
    yazmaYaniti = async () => {
      throw new Error('ağ yok');
    };
    render(<PlaybookRegistryTab />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nginx Yük Testi kaydını sil' }));
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Kaydı sil' })).getByRole('button', {
        name: 'Sil'
      })
    );
    await waitFor(() => expect(hata).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Nginx Yük Testi')).toBeTruthy();

    const geri = screen.getByRole('button', { name: /Geri yükle/ }) as HTMLButtonElement;
    fireEvent.click(geri);
    await waitFor(() => expect(hata).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(geri.disabled).toBe(false));
    expect(hata).toHaveBeenLastCalledWith('ağ yok');
  });
});
