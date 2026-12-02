// src/components/IntranetSpaPage.tsx — Nginx ARK SPA > Intranet SPA (/ark-spa/intranet-spa).
//
// İKİ SEKME (2026-12-01). Kullanıcı: "Intranet SPA envanterini tekrar getir, 'Intranet SPA Offload
// Geçişleri' diye ayrı bir sekme oluştur. insanları oraya yönlendireceğim."
//   Envanter                        canlı Intranet SPA raporu (IntranetSpaEnvanter.tsx): Dynatrace,
//                                   ekip beyanı, intranet sunucu kurulumu, paket kurulumu (Admin)
//   Intranet SPA Offload Geçişleri  geçiş takvimi + set ilerlemesi (IntranetSpaGecisler.tsx)
//
// DERİN LİNK: sekme adresten TÜRETİLİR (Admin sayfasıyla aynı kalıp, `?tab=`):
//   /ark-spa/intranet-spa?tab=gecisler   → Intranet SPA Offload Geçişleri
//   /ark-spa/intranet-spa?tab=envanter   → Envanter
// Parametre yoksa ya da bilinmeyen bir değerse Envanter (varsayılan). `?sekme=` de okunur: kullanıcıya
// verilen ilk linkler bu Türkçe adla yazılmış olabilir (eski bir adres yok; yazılan ad `?tab=`,
// AdminPage kalıbı). İkisi birlikte gelirse geçerli olan kazanır, ikisi de geçerliyse `tab`.
// Sekme değişince adres `?tab=` ile yazılır, `sekme` silinir, öteki parametreler korunur.
// `replace`: sekme gezintisi tarayıcı geçmişini doldurmaz (geri tuşu sayfadan çıkar).
//
// VARSAYILAN ENVANTER: sayfanın adı ve 2026-11-27 öncesi içeriği envanterdir; geçişlere
// yönlendirilen kişi `?tab=gecisler` linkiyle gelir. Yalnız açık sekme mount edilir: Envanter'de
// yazılan beyan sunucu önbelleğini siler, Geçişler sekmesi açılınca tazesini okur.
import { useSearchParams } from 'react-router-dom';
import IntranetSpaEnvanter from '@/components/IntranetSpaEnvanter';
import IntranetSpaGecisler from '@/components/IntranetSpaGecisler';

const INTRANET_SEKMELER = [
  { id: 'envanter', ad: 'Envanter' },
  { id: 'gecisler', ad: 'Intranet SPA Offload Geçişleri' },
] as const;
type IntranetSekme = (typeof INTRANET_SEKMELER)[number]['id'];
const VARSAYILAN: IntranetSekme = 'envanter';

const sekmeMi = (v: string | null): v is IntranetSekme => INTRANET_SEKMELER.some((s) => s.id === v);

/** Adresteki sekme: geçerliyse `tab`, değilse geçerliyse `sekme`; ikisi de değilse varsayılan. */
function adrestekiSekme(p: URLSearchParams): IntranetSekme {
  return [p.get('tab'), p.get('sekme')].find(sekmeMi) ?? VARSAYILAN;
}

export default function IntranetSpaPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const aktif = adrestekiSekme(searchParams);
  const sec = (id: IntranetSekme) =>
    setSearchParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete('sekme');
        n.set('tab', id);
        return n;
      },
      { replace: true },
    );

  return (
    <div className="p-4 space-y-3">
      <h1 className="text-lg font-semibold">Intranet SPA</h1>
      <div
        className="inline-flex flex-wrap rounded-lg border p-0.5"
        style={{ borderColor: 'var(--border-subtle)', background: 'var(--bg-elevated)' }}
        role="tablist"
        aria-label="Intranet SPA görünümü"
      >
        {INTRANET_SEKMELER.map(({ id, ad }) => (
          <button
            key={id}
            id={`intranet-sekme-${id}`}
            type="button"
            role="tab"
            aria-selected={aktif === id}
            aria-controls="intranet-sekme-icerik"
            onClick={() => sec(id)}
            className={`px-3 py-1 text-xs font-medium rounded-md ${aktif === id ? 'shadow-sm' : ''}`}
            style={{
              background: aktif === id ? 'var(--bg-surface)' : 'transparent',
              color: aktif === id ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            {ad}
          </button>
        ))}
      </div>
      <div id="intranet-sekme-icerik" role="tabpanel" aria-labelledby={`intranet-sekme-${aktif}`}>
        {aktif === 'gecisler' ? <IntranetSpaGecisler /> : <IntranetSpaEnvanter />}
      </div>
    </div>
  );
}
