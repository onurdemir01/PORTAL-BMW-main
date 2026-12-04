// src/components/nginx_console/HacHucresi.tsx — ortam matrisi H / A / C gösterimi ve göstergesi (2026-12-04, kullanıcı
// kararı Q5 / I5 / I25; eski denetim/HacCell.tsx 2026-12-01'de silinmişti, bugünkü veriyle yeniden kuruldu).
//
// Her harf bir dizin / dosya; BÜYÜK = var (yeşil), küçük = YOK (kırmızı):
//   H  /hysdeploy/<ns>/<app>/                  dağıtım paketinin açıldığı dizin
//   A  /usr/nginx/applications/<ns>/<app>/     Nginx'in servis ettiği dosyalar; dizin var ama BOŞSA küçük "a" (I25)
//   C  application-confs/<app>-<ns>.conf       uygulamanın Nginx konfigürasyonu
// Kutu: H ve A var -> yeşil zemin (hazır); ölçülen H ya da A eksik -> kırmızı zemin. Ölçülemeyen harf gri ve "?"
// ipucuyla: "yok" DEĞİL (sunucu taranmadı / döküm yok). PROD'da H ölçülmüyor (Nginx Hub dökümünde /hysdeploy yok):
// PROD kutusu A'ya göre (A var -> yeşil), aksi halde sağlam PROD sunucusu ölçülemeyenle aynı gri görünürdü.
import React from 'react';
import type { SpaMatrisSunucu } from '@/api/nginxConsoleApi';
import * as G from './spaOzetGenelSaf';

const HARF_RENGI = {
  var: { color: 'var(--status-success)', fontWeight: 700 },
  yok: { color: 'var(--status-danger-text)' },
  olculemedi: { color: 'var(--text-muted)', textDecoration: 'underline dotted' }
} as const;
const KUTU_ZEMINI = {
  hazir: 'var(--status-success-bg)',
  eksik: 'var(--status-danger-bg)',
  olculemedi: 'var(--bg-elevated)'
} as const;
const KUTU_IPUCU = {
  hazir: 'hazır (H ve A var)',
  eksik: 'eksik (H ya da A yok)',
  olculemedi: 'bir kısmı ölçülemedi'
} as const;
const PROD_KUTU_IPUCU = {
  hazir: 'hazır (A var; H PROD’da ölçülmüyor)',
  eksik: 'eksik (A yok ya da boş)',
  olculemedi: 'A ölçülemedi'
} as const;

/** Tek sunucunun H A C kutusu. prod: H tasarım gereği ölçülmüyor (kutu A'ya göre). */
export function HacKutusu({
  s,
  prod = false,
  testId
}: Readonly<{
  s: Pick<SpaMatrisSunucu, 'h' | 'a' | 'c'>;
  prod?: boolean;
  testId?: string;
}>) {
  const ton = G.kutuTonu(s, prod);
  const harfler = [
    G.harfGorunumu('H', s.h, prod),
    G.harfGorunumu('A', s.a),
    G.harfGorunumu('C', s.c)
  ];
  return (
    <span
      className="inline-flex gap-0.5 font-mono text-[11px] px-1 rounded"
      style={{ background: KUTU_ZEMINI[ton] }}
      title={(prod ? PROD_KUTU_IPUCU : KUTU_IPUCU)[ton]}
      data-testid={testId}
      data-ton={ton}
    >
      {harfler.map((g) => (
        <span key={g.title} style={HARF_RENGI[g.durum]} title={g.title} data-durum={g.durum}>
          {g.harf}
        </span>
      ))}
    </span>
  );
}

const Ornek = ({
  s,
  metin,
  prod = false
}: {
  s: Pick<SpaMatrisSunucu, 'h' | 'a' | 'c'>;
  metin: string;
  prod?: boolean;
}) => (
  <div className="flex items-center gap-2">
    <HacKutusu s={s} prod={prod} />
    <span>{metin}</span>
  </div>
);

/** Gösterge: H A C ne demek (katlanır, varsayılan kapalı). */
export function HacLegend() {
  return (
    <details
      className="rounded-lg border px-3 py-2"
      style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-surface)' }}
      data-testid="hac-gosterge"
    >
      <summary className="text-xs font-semibold cursor-pointer select-none">
        Hücre gösterimi — H A C ne demek?
      </summary>
      <div
        className="mt-2 grid gap-3 md:grid-cols-2 text-[11px]"
        style={{ color: 'var(--text-secondary)' }}
      >
        <div className="space-y-1">
          <div>
            Her sunucuda üç harf: <b>büyük harf = var</b>, <b>küçük harf = YOK</b>. Yeşil zemin =
            hazır (H ve A var), kırmızı zemin = eksik. Gri ve noktalı harf ölçülemedi demektir
            (sunucu taranmadı ya da Nginx Hub dökümü yok), “yok” değil.
          </div>
          <div>
            <b className="font-mono">H</b> /hysdeploy/&lt;ns&gt;/&lt;app&gt;/ — dağıtım paketinin
            açıldığı dizin. PROD’da ölçülmüyor (Nginx Hub dökümünde yok): PROD kutusu A’ya göre
            renklenir.
          </div>
          <div>
            <b className="font-mono">A</b> /usr/nginx/applications/&lt;ns&gt;/&lt;app&gt;/ —
            Nginx’in servis ettiği dosyalar. Dizin var ama boşsa küçük{' '}
            <b className="font-mono">a</b>.
          </div>
          <div>
            <b className="font-mono">C</b> application-confs/&lt;app&gt;-&lt;ns&gt;.conf —
            uygulamanın Nginx konfigürasyonu (PROD’da dökümdeki uygulama conf’u).
          </div>
        </div>
        <div className="space-y-1.5">
          <Ornek s={{ h: true, a: true, c: true }} metin="üçü de var — kurulu ve tanımlı" />
          <Ornek s={{ h: true, a: true, c: false }} metin="dosyalar var, konfigürasyon yok" />
          <Ornek s={{ h: true, a: 'bos', c: true }} metin="uygulama dizini var ama boş" />
          <Ornek
            s={{ h: true, a: false, c: false }}
            metin="yalnız paket dizini — deploy yarım kalmış"
          />
          <Ornek
            s={{ h: null, a: true, c: true }}
            prod
            metin="PROD: H ölçülmüyor, A ve C var — hazır"
          />
          <Ornek
            s={{ h: null, a: true, c: true }}
            metin="PROD dışı: H ölçülemedi (taranmadı), A ve C var"
          />
        </div>
      </div>
    </details>
  );
}
