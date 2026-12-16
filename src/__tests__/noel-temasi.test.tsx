// src/__tests__/noel-temasi.test.tsx — Noel teması + kar yağışı (2026-12-16).
//
// Kullanıcı: "Noel'e özel hafif bir noel teması getirmeni ve üstten hafif bir kar yağışı eklemeni rica ediyorum".
//   NT1 sezon penceresi: 15 Aralık – 6 Ocak (iki uç dahil), dışı kapalı
//   NT2 sezonda: <html data-sezon="noel">, kar katmanı aria-hidden ve tıklamayı engellemez; düğme kapatır,
//       tercih yerel ve sunucuya (bmw-kar) yazılır; yeniden açılır
//   NT3 sezon dışında: tema özniteliği, kar katmanı ve düğme YOK
//   NT4 hareket azaltma tercihinde kar hiç çizilmez
//   NT5 sunucudaki kapalı tercih girişte uygulanır
//   NT6 CSS bekçisi: kar / Noel token'ları iki temada tanımlı; kar katmanı pointer-events: none ve üst bandın
//       altında (z < 40); animasyon yalnız transform; Noel kuralları data-sezon altında; renk körü modunda şerit
//       turuncu / mavi
//   NT7 sezon saatlik yeniden hesaplanır: açık sekmede 6 → 7 Ocak'ta tema ve kar kalkar
//   NT8 tane şekli: altı kollu dallı kar kristali (tek <symbol>, her tane <use>); nokta değil
//   NT9 Noel Baba şapkası: sezonda üst banttaki logoda var, sezon dışında yok
//   NT10 giriş ekranı: kar (koyu zemin) + şapkalı logo bağlı; sağlayıcısız çizimde patlamaz
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AuthContext } from '@/contexts/AuthContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import Masthead from '@/components/layout/Masthead';
import KarYagisi, { KAR_TANE_SAYISI, KAR_SEKLI_ID } from '@/components/layout/KarYagisi';
import { NoelLogo } from '@/components/layout/NoelSapkasi';
import { noelSezonuMu } from '@/utils/noel';
import { prefsApi } from '@/api/prefsApi';

const KOK = path.resolve(__dirname, '..', '..');
const css = fs.readFileSync(path.join(KOK, 'src/index.css'), 'utf8');

let sunucuPrefs: Record<string, string> = {};
let yazilan: Record<string, string>[] = [];
let hareketAz = false;

beforeEach(() => {
  sunucuPrefs = {};
  yazilan = [];
  hareketAz = false;
  // prefsApi modul onbellegi testler arasinda tasinmasin (NT5 sunucu tercihini GERCEKTEN okusun).
  prefsApi._resetForTests();
  document.documentElement.removeAttribute('data-sezon');
  try {
    localStorage.removeItem('bmw-kar');
  } catch {
    /* yok */
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        const g = JSON.parse(String(init.body));
        yazilan.push(g.prefs || g);
      }
      return new Response(JSON.stringify({ ok: true, prefs: sunucuPrefs }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    })
  );
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: q.includes('reduced-motion') ? hareketAz : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {}
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const tarih = (s: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(s));
};

const ciz = () =>
  render(
    <AuthContext.Provider
      value={
        {
          user: { username: 'ayse', displayName: 'Ayşe', role: 'User' },
          logout: vi.fn(),
          canViewPage: () => true
        } as never
      }
    >
      <ThemeProvider>
        <MemoryRouter>
          <Masthead onToggleNav={() => {}} />
          <KarYagisi />
        </MemoryRouter>
      </ThemeProvider>
    </AuthContext.Provider>
  );

describe('Noel teması', () => {
  it('NT1 sezon penceresi 15 Aralık – 6 Ocak', () => {
    expect(noelSezonuMu(new Date(2026, 11, 14, 23, 59))).toBe(false);
    expect(noelSezonuMu(new Date(2026, 11, 15, 0, 0))).toBe(true);
    expect(noelSezonuMu(new Date(2026, 11, 25))).toBe(true);
    expect(noelSezonuMu(new Date(2027, 0, 1))).toBe(true);
    expect(noelSezonuMu(new Date(2027, 0, 6, 23, 59))).toBe(true);
    expect(noelSezonuMu(new Date(2027, 0, 7, 0, 0))).toBe(false);
    expect(noelSezonuMu(new Date(2027, 6, 15))).toBe(false);
  });

  it('NT2 sezonda tema + kar; düğme kapatır ve tercihi yazar, yeniden açar', async () => {
    tarih('2026-12-20T10:00:00');
    ciz();
    await waitFor(() => expect(document.documentElement.getAttribute('data-sezon')).toBe('noel'));
    const katman = screen.getByTestId('kar-katmani');
    expect(katman.getAttribute('aria-hidden')).toBe('true');
    expect(katman.className).toContain('kar-katmani');
    expect(katman.querySelectorAll('.kar-tanesi').length).toBe(KAR_TANE_SAYISI);
    const d = screen.getByTestId('kar-dugme');
    expect(d.getAttribute('aria-pressed')).toBe('true');
    expect(d.getAttribute('aria-label')).toBe('Kar yağışını kapat');
    fireEvent.click(d);
    expect(screen.queryByTestId('kar-katmani')).toBeNull();
    expect(d.getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem('bmw-kar')).toBe('yok');
    await waitFor(() => expect(yazilan.some((p) => p['bmw-kar'] === 'yok')).toBe(true));
    fireEvent.click(d);
    expect(screen.getByTestId('kar-katmani')).toBeTruthy();
    expect(localStorage.getItem('bmw-kar')).toBe('acik');
  });

  it('NT3 sezon dışında tema, kar ve düğme yok', async () => {
    tarih('2027-02-10T10:00:00');
    ciz();
    await new Promise((r) => setTimeout(r, 0));
    expect(document.documentElement.hasAttribute('data-sezon')).toBe(false);
    expect(screen.queryByTestId('kar-katmani')).toBeNull();
    expect(screen.queryByTestId('kar-dugme')).toBeNull();
  });

  it('NT4 hareket azaltma tercihinde kar çizilmez (düğme yine var)', () => {
    tarih('2026-12-24T10:00:00');
    hareketAz = true;
    ciz();
    expect(screen.queryByTestId('kar-katmani')).toBeNull();
    expect(screen.getByTestId('kar-dugme')).toBeTruthy();
  });

  it('NT5 sunucudaki kapalı tercih girişte uygulanır', async () => {
    tarih('2026-12-24T10:00:00');
    sunucuPrefs = { 'bmw-kar': 'yok' };
    ciz();
    await waitFor(() => expect(screen.queryByTestId('kar-katmani')).toBeNull());
    expect(localStorage.getItem('bmw-kar')).toBe('yok');
  });

  it('NT6 CSS bekçisi: token iki temada, katman tıklamayı engellemez, Noel kuralları sezon altında', () => {
    const root = css.slice(css.indexOf(':root {'), css.indexOf(':root[data-theme="dark"]'));
    const koyu = css.slice(css.indexOf(':root[data-theme="dark"]'));
    for (const t of ['--kar-renk', '--noel-kirmizi', '--noel-yesil', '--noel-altin']) {
      expect(root, `${t} açık temada yok`).toMatch(new RegExp(`${t}:\\s*#`));
      expect(koyu, `${t} koyu temada yok`).toMatch(new RegExp(`${t}:\\s*#`));
    }
    const katman = css.slice(css.indexOf('.kar-katmani {'));
    const katmanKurali = katman.slice(0, katman.indexOf('}'));
    expect(katmanKurali).toMatch(/pointer-events: none/);
    const z = Number(/z-index:\s*(\d+)/.exec(katmanKurali)?.[1]);
    expect(z, 'kar üst bandın (40) üstüne çıkıyor: açık kullanıcı menüsüne düşer').toBeLessThan(40);
    for (const blok of [
      ':root[data-renk="cvd"] {',
      ':root[data-theme="dark"][data-renk="cvd"] {'
    ]) {
      const g = css.slice(css.indexOf(blok), css.indexOf('}', css.indexOf(blok)));
      expect(g, `${blok} Noel kırmızısı`).toMatch(/--noel-kirmizi:\s*#/);
      expect(g, `${blok} Noel yeşili`).toMatch(/--noel-yesil:\s*#/);
    }
    const kf = css.slice(css.indexOf('@keyframes kar-dus'));
    expect(kf.slice(0, kf.indexOf('\n}'))).not.toMatch(/top:|left:|margin/);
    expect(css).toMatch(/:root\[data-sezon="noel"\] \.pf-masthead \{/);
    expect(css).not.toMatch(/^\.pf-masthead \{[^}]*noel/m);
  });

  it('NT7 açık sekmede sezon bitince tema ve kar kendiliğinden kalkar', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(new Date('2027-01-06T23:30:00'));
    ciz();
    expect(screen.getByTestId('kar-katmani')).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(60 * 60 * 1000);
    });
    expect(screen.queryByTestId('kar-katmani')).toBeNull();
    expect(screen.queryByTestId('kar-dugme')).toBeNull();
    expect(document.documentElement.hasAttribute('data-sezon')).toBe(false);
  });

  it('NT8 tane altı kollu dallı kar kristali (nokta değil)', () => {
    tarih('2026-12-20T10:00:00');
    ciz();
    const sembol = document.getElementById(KAR_SEKLI_ID);
    expect(sembol?.tagName.toLowerCase()).toBe('symbol');
    const kollar = sembol!.querySelectorAll('path');
    expect(kollar.length).toBe(6);
    const acilar = [...kollar].map((k) => k.getAttribute('transform'));
    expect(new Set(acilar).size).toBe(6);
    // her kolda gövde + iki çift dal (5 alt yol)
    expect((kollar[0].getAttribute('d') || '').match(/M/g)?.length).toBe(5);
    const taneler = screen.getByTestId('kar-katmani').querySelectorAll('.kar-tanesi');
    for (const t of taneler) {
      expect(t.tagName.toLowerCase()).toBe('svg');
      expect(t.querySelector('use')?.getAttribute('href')).toBe(`#${KAR_SEKLI_ID}`);
    }
    const kural = css.slice(css.indexOf('.kar-tanesi {'));
    expect(kural.slice(0, kural.indexOf('}'))).not.toMatch(/border-radius/);
  });

  it('NT9 sezonda logoda Noel Baba şapkası; sezon dışında yok', () => {
    tarih('2026-12-20T10:00:00');
    const { unmount } = ciz();
    expect(screen.getByTestId('noel-sapka').getAttribute('aria-hidden')).toBe('true');
    unmount();
    tarih('2027-03-01T10:00:00');
    ciz();
    expect(screen.queryByTestId('noel-sapka')).toBeNull();
  });

  it('NT10 giriş ekranı: koyu zeminli kar + şapkalı logo; sağlayıcısız çizimde kar yok, şapka sezona göre', () => {
    const giris = fs.readFileSync(path.join(KOK, 'src/components/LoginPage.tsx'), 'utf8');
    expect(giris).toMatch(/<KarYagisi koyuZemin \/>/);
    expect(giris).toMatch(/<NoelLogo>\s*<PortalLogo[^>]*withWordmark/);
    expect(css).toMatch(/\.kar-katmani--koyu \{[^}]*--kar-renk:\s*#/);
    // giriş kartı karın üstünde (kar zeminde yağar, beyaz kartın arkasında kalır)
    const koyuZ = Number(/\.kar-katmani--koyu \{[^}]*z-index:\s*(\d+)/.exec(css)?.[1]);
    const kartZ = Number(/\.giris-karti-kat \{[^}]*z-index:\s*(\d+)/.exec(css)?.[1]);
    expect(kartZ).toBeGreaterThan(koyuZ);
    expect(css).toMatch(/\.giris-karti-kat \{[^}]*position: relative/);
    expect(giris).toMatch(/className="giris-karti-kat /);
    // yazdırmada kar basılmaz
    expect(css).toMatch(/@media print \{\s*\.kar-katmani \{\s*display: none;/);
    tarih('2026-12-20T10:00:00');
    render(
      <>
        <NoelLogo>
          <span>logo</span>
        </NoelLogo>
        <KarYagisi koyuZemin />
      </>
    );
    expect(screen.getByTestId('noel-sapka')).toBeTruthy();
    expect(screen.queryByTestId('kar-katmani')).toBeNull();
  });

  it('NT10b giriş ekranında kar koyu zemin sınıfıyla çizilir', () => {
    tarih('2026-12-20T10:00:00');
    render(
      <ThemeProvider>
        <KarYagisi koyuZemin />
      </ThemeProvider>
    );
    expect(screen.getByTestId('kar-katmani').className).toContain('kar-katmani--koyu');
  });
});
