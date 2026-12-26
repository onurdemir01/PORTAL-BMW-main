// src/components/__tests__/HataYokDegil.test.tsx
//
// "OKUNAMADI" ILE "YOK" AYNI SEY DEGIL (2026-10-07).
//
// Gercek tarayici taramasinda ("her API 500 doner" durumu) su ekranlar HATA yerine BOS-DURUM
// gosterdi:
//   Dashboard "Kuyrukta is yok" + "Yayinda servis yok"   · Ansible "AWX sunucusu bulunamadi,
//   .env'e ekleyin"   · Admin Kullanicilar "Henuz manuel rol atamasi yok"   · Playbook
//   Kayitlari "Henuz playbook kaydi yok"   · Sayfa Erisimi bos tablo   · Envanter Gorunurlugu
//   "Kapsamda tablo yok"   · Logo "Henuz yuklenmedi"   · Sistem'de sonsuz "yukleniyor…"
//
// Kok ortak: `safeJson` basarisiz JSON'da reddetmez, cagiranlar `r.items ?? []` ile bos liste
// uretiyor ya da hatayi `.catch(() => {})` ile yutuyordu. Hata gosterilse bile uc saniyelik
// bir bildirimdi; ekranda "yok" kaliyordu.
//
// Bu testler API'yi TAKLIT ETMEZ: gercek istemciler calisir, yalnizca `fetch` sahtedir.
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor, fireEvent } from '@testing-library/react';
import { render } from '@/test/test-utils';
import { ertelenen } from '@/test/ertelenen';
import { AuthContext } from '@/contexts/AuthContext';
import { AppDataProvider, useAppData } from '@/contexts/AppContext';
import { JobTrackerProvider } from '@/contexts/JobTrackerContext';
import { nobetciApi } from '@/api/nobetciApi';
import { dynatraceApi } from '@/api/dynatraceApi';
import { inventoryApi } from '@/api/inventoryApi';
import LoadError from '@/components/common/LoadError';
import UserManagementTab from '@/components/admin/tabs/UserManagementTab';
import PlaybookRegistryTab from '@/components/admin/tabs/PlaybookRegistryTab';
import PageVisibilityTab from '@/components/admin/tabs/PageVisibilityTab';
import InventoryVisibilityTab from '@/components/admin/tabs/InventoryVisibilityTab';
import BrandingTab from '@/components/admin/tabs/BrandingTab';
import SystemConfigTab from '@/components/admin/tabs/SystemConfigTab';
import AnsiblePage from '@/components/ansible/AnsiblePage';
import ScopeStep from '@/components/scalex/steps/ScopeStep';
import DashboardPage from '@/components/DashboardPage';
import HistoryScopePanel from '@/components/admin/tabs/HistoryScopePanel';
import { ColumnFilterDropdown } from '@/components/envanter/ColumnFilterDropdown';
import DutyRosterPage from '@/components/DutyRosterPage';
import InventoryGapsTab from '@/components/admin/tabs/InventoryGapsTab';
import DbBackupTab from '@/components/admin/tabs/DbBackupTab';
import OcoSchedulesPanel from '@/components/admin/tabs/OcoSchedulesPanel';
import SmartTicketsTab from '@/components/admin/tabs/SmartTicketsTab';
import LogXErisim from '@/components/admin/tabs/logxv2/LogXErisim';
import {
  EnvSuffixSection,
  MaskRulesSection,
  RequestsSection
} from '@/components/admin/tabs/logxv2/LogXBolumleri';
import AuditLogTab from '@/components/admin/tabs/AuditLogTab';
import DenetimAccessTab from '@/components/admin/tabs/DenetimAccessTab';
import DenetimPage from '@/components/DenetimPage';
import EnvanterPage from '@/components/EnvanterPage';
import LogXv2AdminTab from '@/components/admin/tabs/LogXv2AdminTab';
import OcoTakvimiPage from '@/components/OcoTakvimiPage';
import ScaleXAdminTab, { IsGecmisiPanel } from '@/components/admin/tabs/ScaleXAdminTab';
import OcoSchedulePanel from '@/components/scalex/OcoSchedulePanel';
import AnsibleConfigTab from '@/components/admin/tabs/AnsibleConfigTab';
import QueryHelpPanel from '@/components/envanter/QueryHelpPanel';
import { DriftTab } from '@/components/nginx_console/DriftTab';
import { CisTab } from '@/components/nginx_console/CisTab';
import NginxConsolePage from '@/components/nginx_console/NginxConsolePage';
import CokluKarsilastir from '@/components/nginx_console/yukTesti/CokluKarsilastir';
import Karsilastir from '@/components/nginx_console/yukTesti/Karsilastir';
import KosuListesi from '@/components/nginx_console/yukTesti/KosuListesi';
import Senaryolar from '@/components/nginx_console/yukTesti/Senaryolar';
import ServerHubPage, { FindingsTab } from '@/components/server_hub/ServerHubPage';
import * as shOnbellek from '@/components/server_hub/shOnbellek';

type Yanit = () => Response | Promise<Response>;
const json =
  (status: number, body: unknown): Yanit =>
  () =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const HATA = (mesaj: string) => json(500, { ok: false, message: mesaj });

/** URL parcasina gore yanit; eslesmeyen her istek "basarili ve bos". Kurallar degistirilebilir. */
let kurallar: [string, Yanit][] = [];
function fetchKur(k: [string, Yanit][]) {
  kurallar = k;
}
beforeEach(() => {
  kurallar = [];
  nobetciApi.invalidate();
  inventoryApi.invalidateCache();
  shOnbellek._sifirlaForTest();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (girdi: RequestInfo | URL) => {
      const u = typeof girdi === 'string' ? girdi : girdi instanceof URL ? girdi.href : girdi.url;
      for (const [parca, y] of kurallar) {
        if (u.includes(parca)) {
          return y();
        }
      }
      return json(200, { ok: true })();
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const cagriSayisi = (parca: string) =>
  (fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter((c) =>
    String(c[0]).includes(parca)
  ).length;

/** Suren bekleme gostergesi (donen logo, iskelet). Gizli kaptaki sayilmaz. */
const bekleyenler = () =>
  [...document.querySelectorAll('.portal-loading-logo, .skeleton')].filter(
    (e) => !e.closest('[hidden]')
  );
const csvDugmeleri = () =>
  screen.queryAllByRole('button', { name: /CSV|Excel/ }) as HTMLButtonElement[];

describe('LoadError bileseni', () => {
  it('HY1 ne okunamadigini, sebebini soyler; "Tekrar dene" cagirir; deneme surerken kapali', () => {
    const tekrar = vi.fn();
    const { rerender } = render(
      <LoadError title="Roller okunamadı" message="DB yok" onRetry={tekrar} testId="h" />
    );
    const kutu = screen.getByTestId('h');
    expect(kutu.getAttribute('role')).toBe('alert');
    expect(kutu.textContent).toMatch(/Roller okunamadı/);
    expect(kutu.textContent).toMatch(/DB yok/);
    fireEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }));
    expect(tekrar).toHaveBeenCalledTimes(1);
    rerender(<LoadError title="x" onRetry={tekrar} retrying />);
    expect(
      (screen.getByRole('button', { name: 'Tekrar dene' }) as HTMLButtonElement).disabled
    ).toBe(true);
    rerender(<LoadError title="x" />);
    expect(screen.queryByRole('button', { name: 'Tekrar dene' })).toBeNull();
  });
});

// [ad, bilesen, dusen uc, hata kutusunun testid'i, hata varken GORUNMEMESI gereken bos-durum
//  metni, basarili bos yanit, basarida gorunen metin]
type Senaryo = {
  ad: string;
  ui: () => React.ReactElement;
  uc: string;
  kutu: string;
  yokMetni: RegExp;
  bosYanit: unknown;
  bosMetni: RegExp;
  /** Ekranin cizilmesi icin gereken baska yanitlar (dusen uc bunlardan ONCE eslesir). */
  digerleri?: [string, Yanit][];
  /** Sekmesini adresten okuyan sayfalar icin. */
  adres?: string;
  /** Cizilince basilacak ic sekme. */
  sekme?: string;
};
const ciz = (s: Pick<Senaryo, 'ui' | 'adres' | 'sekme'>) => {
  render(s.ui(), s.adres ? { initialEntries: [s.adres] } : undefined);
  if (s.sekme) {
    fireEvent.click(screen.getByRole('button', { name: s.sekme }));
  }
};
/** LogX erisim ekraninin yonetici bolumleri yalniz kaynak listesi okununca cizilir. */
const LOGX_YONETICI: [string, Yanit][] = [
  ['/manage/resources', json(200, { ok: true, isAdmin: true, resources: [] })]
];
const yetki = { refreshVisibility: async () => true, canSee: () => true } as never;
const yonetici = {
  user: { username: 'u', role: 'Admin' },
  canSee: () => true,
  canViewPage: () => true
} as never;
/** Sayfa butunuyle cizilir: oturum ve is izleyici gercek saglayicidan gelir. */
const Sayfa = ({ children }: Readonly<{ children: React.ReactNode }>) => (
  <AuthContext.Provider value={yonetici}>
    <JobTrackerProvider>{children}</JobTrackerProvider>
  </AuthContext.Provider>
);
const ENVANTER_TABLO: [string, Yanit][] = [
  ['/api/inventory/tables', json(200, { ok: true, tables: ['Inventory'] })],
  ['/api/inventory/columns/', json(200, { ok: true, columns: [{ COLUMN_NAME: 'ad' }] })],
  ['/api/inventory/health', json(200, { ok: true, mssqlAvailable: true })]
];
const BOS_TABLO = {
  ok: true,
  rows: [],
  pagination: { page: 1, pages: 1, total: 0, limit: 200, exact: true, hasMore: false }
};
/** Uc tablo birlikte okunur; dusen uc bunlardan once eslesir. */
const LOGX_TABLOLARI = [
  '/admin/ocp-cluster-index',
  '/admin/ocp-vault-keys',
  '/admin/ocp-terminal-host-map'
].map((uc): [string, Yanit] => [uc, json(200, { ok: true, rows: [] })]);
const nginxSekmesi = (sekme: string) => ({
  ui: () => (
    <Sayfa>
      <NginxConsolePage />
    </Sayfa>
  ),
  adres: `/nginx-console?tab=${sekme}`
});
const SENARYOLAR: Senaryo[] = [
  {
    ad: 'Admin > Kullanıcılar',
    ui: () => <UserManagementTab />,
    uc: '/api/roles',
    kutu: 'roller-yukleme-hatasi',
    yokMetni: /Henüz manuel rol ataması yok/,
    bosYanit: { ok: true, roles: {} },
    bosMetni: /Henüz manuel rol ataması yok/
  },
  {
    ad: 'Admin > Playbook Kayıtları',
    ui: () => <PlaybookRegistryTab />,
    uc: '/api/ansible/playbooks',
    kutu: 'playbook-yukleme-hatasi',
    yokMetni: /Henüz playbook kaydı yok/,
    bosYanit: { ok: true, playbooks: [] },
    bosMetni: /Henüz playbook kaydı yok/
  },
  {
    ad: 'Admin > Sayfa Erişimi',
    ui: () => (
      <AuthContext.Provider value={yetki}>
        <PageVisibilityTab />
      </AuthContext.Provider>
    ),
    uc: '/api/visibility/elements',
    kutu: 'gorunurluk-yukleme-hatasi',
    yokMetni: /Kaydet/,
    bosYanit: { ok: true, elements: [], rules: [] },
    bosMetni: /Kaydet/
  },
  {
    ad: 'Admin > Envanter Görünürlüğü',
    ui: () => <InventoryVisibilityTab />,
    uc: '/api/inventory/table-visibility',
    kutu: 'envanter-gorunurluk-hatasi',
    yokMetni: /Tüm tabloları göster/,
    bosYanit: { ok: true, tables: [], allTablesVisible: { User: false, Admin: true } },
    bosMetni: /Tüm tabloları göster/
  },
  {
    ad: 'Admin > Envanter Görünürlüğü > Geçmiş Kapsamı',
    ui: () => <InventoryVisibilityTab />,
    uc: '/api/inventory/history/config',
    kutu: 'gecmis-kapsami-hatasi',
    yokMetni: /Kapsamda tablo yok/,
    bosYanit: { ok: true, configured: [], candidates: [] },
    bosMetni: /Kapsamda tablo yok/
  },
  {
    ad: 'Admin > Logo',
    ui: () => <BrandingTab />,
    uc: '/api/admin/branding',
    kutu: 'logo-yukleme-hatasi',
    yokMetni: /Henüz yüklenmedi/,
    bosYanit: { ok: true, favicon: null, logo: null, limits: null },
    bosMetni: /Henüz yüklenmedi/
  },
  {
    ad: 'Ansible sayfası',
    ui: () => <AnsiblePage />,
    uc: '/api/ansible/servers',
    kutu: 'ansible-sunucu-hatasi',
    yokMetni: /\.env dosyasına/,
    bosYanit: { ok: true, servers: [] },
    bosMetni: /Yapılandırılmış AWX sunucusu bulunamadı/
  },
  {
    ad: 'Admin > Ansible > şablon özeti',
    ui: () => <AnsibleConfigTab />,
    uc: '/api/ansible/awx/templates/all',
    kutu: 'awx-sablon-ozeti-hatasi',
    yokMetni: /AWX sunucusu bulunamadı/,
    bosYanit: { ok: true, summary: [], total: 0 },
    bosMetni: /AWX sunucusu bulunamadı/
  },
  {
    ad: 'Envanter > sorgu yardımı',
    ui: () => <QueryHelpPanel onInsertExample={() => {}} />,
    uc: '/api/inventory/tables',
    kutu: 'sorgu-yardimi-hatasi',
    yokMetni: /Erişebildiğiniz tablo yok/,
    bosYanit: { ok: true, tables: [] },
    bosMetni: /Erişebildiğiniz tablo yok/
  },
  {
    ad: 'ScaleX kapsam adımı',
    ui: () => <ScopeStep busy={false} onSubmit={() => {}} />,
    uc: '/api/scalex/clusters',
    kutu: 'scalex-cluster-hatasi',
    yokMetni: /cluster seçildi/,
    bosYanit: { ok: true, tree: { PROD: { ARK: ['c1'] } } },
    bosMetni: /PROD/
  },
  {
    ad: 'Envanter > kolon süzgeci',
    ui: () => (
      <ColumnFilterDropdown
        table="Inventory"
        col="env"
        selected={[]}
        activeFilters={{}}
        anchorEl={document.body}
        onApply={() => {}}
        onClose={() => {}}
      />
    ),
    uc: '/api/inventory/distinct/',
    kutu: 'kolon-degerleri-hatasi',
    yokMetni: /Değer bulunamadı/,
    bosYanit: { ok: true, values: [] },
    bosMetni: /Değer bulunamadı/
  },
  {
    ad: 'Nöbet Çizelgesi > takvim',
    ui: () => <DutyRosterPage />,
    uc: '/api/nobetci/list',
    kutu: 'nobet-takvimi-hatasi',
    yokMetni: /Nöbet kaydı yok|0 kayıt/,
    bosYanit: { ok: true, records: [] },
    bosMetni: /Nöbet kaydı yok/
  },
  {
    ad: 'Admin > Envanter Boşlukları',
    ui: () => <InventoryGapsTab />,
    uc: '/admin/inventory-gaps',
    kutu: 'envanter-bosluk-hatasi',
    yokMetni: /Elle girilmiş ad yok|^0$/,
    bosYanit: { ok: true, rows: [] },
    bosMetni: /Elle girilmiş ad yok/
  },
  {
    ad: 'Admin > DB Yedekleme',
    ui: () => <DbBackupTab />,
    uc: '/api/admin/db-full-backup/status',
    kutu: 'yedek-durumu-hatasi',
    yokMetni: /Beklemede/,
    bosYanit: { ok: true, state: { status: 'idle', failedTables: [] }, config: null },
    bosMetni: /Beklemede/
  },
  {
    ad: 'LogX Erişim > kaynaklar',
    ui: () => <LogXErisim />,
    uc: '/manage/resources',
    kutu: 'logx-kaynak-hatasi',
    yokMetni: /Sahibi olduğunuz bir kaynak yok|yalnızca sahibi olduğunuz/,
    bosYanit: { ok: true, isAdmin: false, resources: [] },
    bosMetni: /yalnızca sahibi olduğunuz/
  },
  {
    ad: 'LogX Erişim > altyapı',
    ui: () => <LogXErisim />,
    uc: '/manage/infra',
    kutu: 'logx-altyapi-hatasi',
    yokMetni: /kimlik alanı eksiği yok/,
    bosYanit: { ok: true, clusters: [] },
    bosMetni: /kimlik alanı eksiği yok/,
    digerleri: LOGX_YONETICI
  },
  {
    ad: 'LogX Erişim > red günlüğü',
    ui: () => <LogXErisim />,
    uc: '/manage/denials',
    kutu: 'logx-red-gunlugu-hatasi',
    yokMetni: /Kayıtlı red yok/,
    bosYanit: { ok: true, denials: [] },
    bosMetni: /Kayıtlı red yok/,
    digerleri: LOGX_YONETICI
  },
  {
    ad: 'LogX Erişim > ortam listesi',
    ui: () => <LogXErisim />,
    uc: '/manage/env-labels',
    kutu: 'logx-erisim-liste-hatasi',
    yokMetni: /QA9/,
    bosYanit: { ok: true, labels: [{ label: 'QA9', sources: ['legacy', 'ocp'] }] },
    bosMetni: /Kaynak kısıtla/,
    digerleri: LOGX_YONETICI
  },
  {
    ad: 'Nginx Hub > Tutarlılık',
    ui: () => <DriftTab onOpen={() => {}} />,
    uc: '/api/nginx-console/drift',
    kutu: 'tutarlilik-hatasi',
    yokMetni: /Karşılaştırılacak grup yok/,
    bosYanit: { ok: true, groups: [], services: [], generatedAt: '' },
    bosMetni: /Karşılaştırılacak grup yok/
  },
  {
    ad: 'Nginx Hub > CIS',
    ui: () => (
      <JobTrackerProvider>
        <CisTab isAdmin={false} onOpenHost={() => {}} />
      </JobTrackerProvider>
    ),
    uc: '/api/nginx-cis/overview',
    kutu: 'cis-yukleme-hatasi',
    yokMetni: /Eşleşen sunucu yok/,
    bosYanit: { ok: true, hosts: [], perItem: [], catalog: [], exceptions: [], overrides: [] },
    bosMetni: /Eşleşen sunucu yok/
  },
  {
    ad: 'Nginx Hub > Dashboard',
    ...nginxSekmesi('dashboard'),
    uc: '/api/nginx-console/hosts',
    kutu: 'nc-hosts-hata',
    yokMetni: /production nginx sunucusu yok|^0$/,
    bosYanit: { ok: true, hosts: [], consoleDir: '/x', inventoryError: null },
    bosMetni: /production nginx sunucusu yok/
  },
  {
    ad: 'Nginx Hub > Instances',
    ...nginxSekmesi('instances'),
    uc: '/api/nginx-console/hosts',
    kutu: 'nc-hosts-hata',
    yokMetni: /Envanterde nginx sunucusu yok|^0$/,
    bosYanit: { ok: true, hosts: [], consoleDir: '/x', inventoryError: null },
    bosMetni: /Envanterde nginx sunucusu yok/
  },
  {
    ad: 'Nginx Hub > Konfigürasyon',
    ...nginxSekmesi('config'),
    uc: '/api/nginx-console/hosts',
    kutu: 'nc-konfig-sunucu-hatasi',
    yokMetni: /^Sunucu yok\.$|^0$/,
    bosYanit: { ok: true, hosts: [], consoleDir: '/x', inventoryError: null },
    bosMetni: /^Sunucu yok\.$/
  },
  {
    ad: 'Nginx Hub > Sertifikalar',
    ...nginxSekmesi('certs'),
    uc: '/api/nginx-console/certs',
    kutu: 'nc-certs-hata',
    yokMetni: /^0 sertifika$|Henüz dokum yok/,
    bosYanit: { ok: true, hostsScanned: 0, certs: [], summary: { total: 0 } },
    bosMetni: /^0 kayıt$/
  },
  {
    ad: 'Nginx Hub > Kullanılmayan',
    ...nginxSekmesi('orphans'),
    uc: '/api/nginx-console/orphans',
    kutu: 'nc-orphans-hata',
    yokMetni: /^0 sunucu$/,
    bosYanit: { ok: true, hosts: [], summary: { hostsScanned: 0 } },
    bosMetni: /^0 sunucu$/
  },
  {
    ad: 'Nginx Hub > Yük Testi koşuları',
    ui: () => <KosuListesi onAc={() => {}} />,
    uc: '/kosular',
    kutu: 'kosu-listesi-hatasi',
    yokMetni: /Henüz yük testi koşusu yok/,
    bosYanit: { ok: true, kosular: [], dahaVar: false },
    bosMetni: /Henüz yük testi koşusu yok/
  },
  {
    ad: 'Nginx Hub > Yük Testi senaryoları',
    ui: () => <Senaryolar isAdmin />,
    uc: '/senaryolar',
    kutu: 'senaryo-listesi-hatasi',
    yokMetni: /Henüz senaryo yok/,
    bosYanit: { ok: true, senaryolar: [] },
    bosMetni: /Henüz senaryo yok/
  },
  {
    ad: 'Nginx Hub > Yük Testi çoklu karşılaştırma',
    ui: () => <CokluKarsilastir />,
    uc: '/kosular',
    kutu: 'coklu-kosu-hatasi',
    yokMetni: /Henüz bitmiş koşu yok/,
    bosYanit: { ok: true, kosular: [], dahaVar: false },
    bosMetni: /Henüz bitmiş koşu yok/
  },
  {
    ad: 'Server Hub > Sunucular',
    ui: () => (
      <Sayfa>
        <ServerHubPage />
      </Sayfa>
    ),
    uc: '/api/server-hub/overview',
    kutu: 'sunucular-hatasi',
    yokMetni: /Henüz tarama verisi yok/,
    bosYanit: { ok: true, hosts: [], latestScan: null },
    bosMetni: /Henüz tarama verisi yok/
  },
  {
    ad: 'Server Hub > Bulgular',
    ui: () => (
      <Sayfa>
        <FindingsTab />
      </Sayfa>
    ),
    uc: '/api/server-hub/findings',
    kutu: 'bulgular-hatasi',
    yokMetni: /Bulgu yok|Kayıt bulunamadı|0 bulgu|doğrulananlar \(0\)/,
    bosYanit: { ok: true, findings: [], latestScan: null },
    bosMetni: /Bulgu yok/
  },
  {
    ad: 'Envanter',
    ui: () => (
      <Sayfa>
        <EnvanterPage />
      </Sayfa>
    ),
    uc: '/api/inventory/data/',
    kutu: 'envanter-tablo-hatasi',
    yokMetni: /Kayıt bulunamadı|0 kayıt|Toplam: 0/,
    bosYanit: BOS_TABLO,
    bosMetni: /Kayıt bulunamadı/,
    digerleri: ENVANTER_TABLO
  },
  {
    ad: 'Envanter > kolonlar',
    ui: () => (
      <Sayfa>
        <EnvanterPage />
      </Sayfa>
    ),
    uc: '/api/inventory/columns/',
    kutu: 'envanter-tablo-hatasi',
    yokMetni: /Kayıt bulunamadı/,
    bosYanit: { ok: true, columns: [{ COLUMN_NAME: 'ad' }] },
    bosMetni: /Kayıt bulunamadı/,
    digerleri: [['/api/inventory/data/', json(200, BOS_TABLO)], ...ENVANTER_TABLO]
  },
  {
    ad: 'OCO Takvimi > Liste',
    ui: () => <OcoTakvimiPage />,
    adres: '/oco-takvimi?gorunum=liste',
    uc: '/api/oco/calendar',
    kutu: 'oco-liste-hatasi',
    yokMetni: /Bu dönemde OCO yok/,
    bosYanit: { ok: true, rows: [] },
    bosMetni: /Bu dönemde OCO yok/
  },
  {
    ad: 'OCO Takvimi > Tablo',
    ui: () => <OcoTakvimiPage />,
    adres: '/oco-takvimi?gorunum=tablo',
    uc: '/api/oco/calendar',
    kutu: 'oco-liste-hatasi',
    // Üstteki sayaçlar da (Tümü / Açtığımız / Bize açılan) okunmadan "0" yazmaz.
    yokMetni: /eşleşen OCO yok|0 \/ 0 OCO|^0$/,
    bosYanit: { ok: true, rows: [] },
    bosMetni: /eşleşen OCO yok/
  },
  {
    ad: 'Denetim > init script',
    ui: () => (
      <Sayfa>
        <DenetimPage />
      </Sayfa>
    ),
    adres: '/denetim?tab=init',
    uc: '/api/denetim/init-scripts',
    kutu: 'script-sapma-hata',
    yokMetni: /Kayıt bulunamadı|^0 kayıt$/,
    bosYanit: {
      ok: true,
      hosts: 0,
      scripts: [],
      hostRows: [],
      missingColumns: [],
      roots: ['vhosting']
    },
    bosMetni: /Kayıt bulunamadı|^0 kayıt$/
  },
  {
    ad: 'Admin > Denetim Kaydı',
    ui: () => <AuditLogTab />,
    uc: '/api/portal-audit?',
    kutu: 'denetim-kaydi-hatasi',
    yokMetni: /Kayıt bulunamadı|0 kayıt/,
    bosYanit: { ok: true, logs: [] },
    bosMetni: /Kayıt bulunamadı/
  },
  {
    ad: 'Admin > Denetim erişimi',
    ui: () => <DenetimAccessTab />,
    uc: '/api/visibility/denetim-access',
    kutu: 'erisim-listesi-hatasi',
    yokMetni: /Henüz kimseye açılmamış/,
    bosYanit: { ok: true, tabs: ['ocp'], grants: [] },
    bosMetni: /Henüz kimseye açılmamış/
  },
  {
    ad: 'Admin > zamanlanmış işler',
    ui: () => <OcoSchedulesPanel />,
    uc: '/ss/oco/scheduled/all',
    kutu: 'oco-zamanlama-hatasi',
    yokMetni: /Zamanlanmış iş yok|^0 kayıt$/,
    bosYanit: { ok: true, items: [], total: 0 },
    bosMetni: /Zamanlanmış iş yok/
  },
  {
    ad: 'Admin > Smart talepleri',
    ui: () => <SmartTicketsTab />,
    uc: '/ss/smart-tickets/all',
    kutu: 'smart-talep-hatasi',
    yokMetni: /Kayıt bulunamadı|^0$|0 \/ 0/,
    bosYanit: { ok: true, tickets: [], total: 0, summary: {} },
    bosMetni: /Kayıt bulunamadı/
  },
  {
    ad: 'Admin > LogX istekleri',
    ui: () => <RequestsSection />,
    uc: '/admin/requests',
    kutu: 'logx-istek-hatasi',
    yokMetni: /Hiç LogX isteği yok|^0 kayıt$/,
    bosYanit: { ok: true, requests: [] },
    bosMetni: /Hiç LogX isteği yok/
  },
  {
    ad: 'Admin > LogX maskeleme kuralları',
    ui: () => <MaskRulesSection />,
    uc: '/admin/mask-rules',
    kutu: 'maske-kurali-hatasi',
    yokMetni: /^Kayıt yok\.$|^Ekle$/,
    bosYanit: { ok: true, rows: [] },
    bosMetni: /^Kayıt yok\.$/
  },
  {
    ad: 'Admin > LogX ortam son ekleri',
    ui: () => <EnvSuffixSection />,
    uc: '/admin/env-suffix-map',
    kutu: 'logx-ortam-eki-hatasi',
    yokMetni: /^Kayıt yok\.$|^Ekle$/,
    bosYanit: { ok: true, rows: [] },
    bosMetni: /^Kayıt yok\.$/
  },
  {
    ad: 'Admin > OCP cluster listesi',
    ui: () => <LogXv2AdminTab />,
    uc: '/admin/ocp-cluster-index',
    kutu: 'ocp-cluster-hatasi',
    yokMetni: /^Kayıt yok\.$|^Ekle$/,
    bosYanit: { ok: true, rows: [] },
    bosMetni: /^Kayıt yok\.$/,
    digerleri: LOGX_TABLOLARI
  },
  {
    ad: 'Admin > OCP vault anahtarları',
    ui: () => <LogXv2AdminTab />,
    sekme: 'Vault Anahtarları',
    uc: '/admin/ocp-vault-keys',
    kutu: 'vault-anahtari-hatasi',
    yokMetni: /^Kayıt yok\.$|^Ekle$/,
    bosYanit: { ok: true, rows: [] },
    bosMetni: /^Kayıt yok\.$/,
    digerleri: LOGX_TABLOLARI
  },
  {
    ad: 'Admin > OCP terminal eşlemesi',
    ui: () => <LogXv2AdminTab />,
    sekme: 'Terminal/Bastion Host',
    uc: '/admin/ocp-terminal-host-map',
    kutu: 'terminal-esleme-hatasi',
    yokMetni: /^Kayıt yok\.$|^Ekle$/,
    bosYanit: { ok: true, rows: [] },
    bosMetni: /^Kayıt yok\.$/,
    digerleri: LOGX_TABLOLARI
  },
  {
    ad: 'Admin > ScaleX iş geçmişi',
    ui: () => <IsGecmisiPanel />,
    uc: '/api/scalex/history',
    kutu: 'scalex-gecmis-hatasi',
    yokMetni: /Henüz ScaleX işlemi yok|^0 \/ 0$/,
    bosYanit: { ok: true, items: [] },
    bosMetni: /Henüz ScaleX işlemi yok/
  },
  {
    ad: 'Admin > ScaleX AWX bağlantısı',
    ui: () => <ScaleXAdminTab />,
    uc: '/api/ansible/playbooks',
    kutu: 'scalex-awx-hatasi',
    yokMetni: /^Tanımsız$|AWX Template ID girin/,
    bosYanit: { ok: true, playbooks: [] },
    bosMetni: /^Tanımsız$/
  },
  {
    ad: 'Admin > ScaleX cluster yetenekleri',
    ui: () => <ScaleXAdminTab />,
    uc: '/admin/cluster-caps',
    kutu: 'scalex-yetenek-hatasi',
    yokMetni: /tarama kaydı yok|taranmış cluster yok/,
    bosYanit: { ok: true, items: [] },
    bosMetni: /tarama kaydı yok/
  }
];

/** Hatayi kendi kutusunda gosteren listeler: hata gorunurken "yok" satiri cizilmez. */
const LISTELER: Pick<Senaryo, 'ad' | 'ui' | 'uc' | 'yokMetni' | 'bosYanit'>[] = [
  {
    ad: 'Admin > ScaleX RBAC bulguları',
    ui: () => <ScaleXAdminTab />,
    uc: '/admin/rbac-findings',
    yokMetni: /okunamayan bir tip görülmedi/,
    bosYanit: { ok: true, findings: [] }
  },
  {
    ad: 'Admin > ScaleX keşif süreleri',
    ui: () => <ScaleXAdminTab />,
    uc: '/admin/discovery-timing',
    yokMetni: /Henüz ölçüm yok/,
    bosYanit: { ok: true, rows: [] }
  },
  {
    ad: 'ScaleX > zamanlanmış işlemler',
    ui: () => <OcoSchedulePanel />,
    uc: '/api/scalex/oco-schedules',
    yokMetni: /zamanlanmış işlem yok/i,
    bosYanit: { ok: true, items: [] }
  }
];

/** Suzgeci olan listeler: ilk istek yoldayken suzgec degisir, ilk yanit SONRA gelir. */
const SUZGECLER: {
  ad: string;
  ui: () => React.ReactElement;
  /** Yalniz ikinci istegin adresinde gecen parca. */
  yeni: string;
  uc: string;
  suz: () => void;
  yanit: (kim: string) => unknown;
}[] = [
  {
    ad: 'Admin > LogX istekleri',
    ui: () => <RequestsSection />,
    uc: '/admin/requests',
    yeni: 'platform=legacy',
    suz: () =>
      fireEvent.change(screen.getByLabelText('Platforma göre süz'), {
        target: { value: 'legacy' }
      }),
    yanit: (kim) => ({
      ok: true,
      requests: [{ id: `${kim}-no`, username: kim, platform: 'legacy', state: 'ready' }]
    })
  },
  {
    ad: 'LogX Erişim > red günlüğü',
    ui: () => <LogXErisim />,
    uc: '/manage/denials',
    yeni: 'username=sonraki',
    suz: () => {
      const kutu = screen.getByPlaceholderText('kullanıcıya göre süz');
      fireEvent.change(kutu, { target: { value: 'sonraki' } });
      fireEvent.click(kutu.parentElement?.querySelector('button') as HTMLButtonElement);
    },
    yanit: (kim) => ({ ok: true, denials: [{ id: 1, at: null, username: kim }] })
  },
  {
    ad: 'Nginx Hub > Tutarlılık',
    ui: () => <DriftTab onOpen={() => {}} />,
    uc: 'includeLocal=0',
    yeni: '/api/nginx-console/drift',
    suz: () => fireEvent.click(screen.getByLabelText(/sunucuya özel dosyaları da göster/)),
    yanit: (kim) => ({
      ok: true,
      services: [],
      generatedAt: '',
      groups: [
        {
          key: kim,
          service: kim,
          env: 'Prod',
          hosts: ['a', 'b'],
          dumped: ['a', 'b'],
          dumpMissing: [],
          files: [],
          counts: { same: 1, differ: 0, missing: 0, local: 0 }
        }
      ]
    })
  }
];

describe('Suzgec degisince gec gelen eski yanit', () => {
  it.each(SUZGECLER)('HY18 $ad: yeni suzgecin satirlarinin yerini almaz', async (s) => {
    let cevapla: (r: Response) => void = () => {};
    const ilk: [string, Yanit] = [s.uc, () => new Promise<Response>((r) => (cevapla = r))];
    const ikinci: [string, Yanit] = [s.yeni, json(200, s.yanit('sonraki'))];
    // Iki adresten dar olan once eslesir.
    fetchKur([...(s.yeni.startsWith('/') ? [ilk, ikinci] : [ikinci, ilk]), ...LOGX_YONETICI]);
    render(s.ui());
    await waitFor(() => expect(cagriSayisi(s.uc)).toBe(1));
    s.suz();
    expect(await screen.findByText('sonraki')).toBeTruthy();
    cevapla((await json(200, s.yanit('onceki'))()) as Response);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText('onceki')).toBeNull();
    expect(screen.getByText('sonraki')).toBeTruthy();
  });
});

describe('Liste okunamadiginda ekran "yok" demez', () => {
  it.each(SENARYOLAR)('HY2 $ad: hata + sebep gorunur, bos-durum metni GORUNMEZ', async (s) => {
    fetchKur([[s.uc, HATA('Veritabanına ulaşılamadı.')], ...(s.digerleri ?? [])]);
    ciz(s);
    const kutu = await screen.findByTestId(s.kutu);
    expect(kutu.textContent).toMatch(/okunamadı/);
    expect(kutu.textContent).toMatch(/Veritabanına ulaşılamadı\./);
    expect(screen.queryByText(s.yokMetni)).toBeNull();
    // Okuma bitti: "suruyor" gorunumu kalmaz, okunmamis liste dosyaya inmez.
    await waitFor(() => expect(bekleyenler()).toEqual([]));
    expect(csvDugmeleri().filter((d) => !d.disabled)).toEqual([]);
  });

  it.each(SENARYOLAR)('HY3 $ad: "Tekrar dene" yeniden ceker; basarida hata gider', async (s) => {
    fetchKur([[s.uc, HATA('Geçici hata')], ...(s.digerleri ?? [])]);
    ciz(s);
    const kutu = await screen.findByTestId(s.kutu);
    const once = cagriSayisi(s.uc);
    const yolda = ertelenen<Response>();
    fetchKur([[s.uc, () => yolda.soz], ...(s.digerleri ?? [])]);
    fireEvent.click(kutu.querySelector('button') as HTMLButtonElement);
    await waitFor(() => expect(cagriSayisi(s.uc)).toBeGreaterThan(once));
    // Yeniden okunurken de "yok" denmez.
    expect(screen.queryByText(s.yokMetni)).toBeNull();
    fetchKur([[s.uc, json(200, s.bosYanit)], ...(s.digerleri ?? [])]);
    yolda.coz((await json(200, s.bosYanit)()) as Response);
    await waitFor(() => expect(screen.queryByTestId(s.kutu)).toBeNull());
    expect(cagriSayisi(s.uc)).toBeGreaterThan(once);
    expect((await screen.findAllByText(s.bosMetni)).length).toBeGreaterThan(0);
    await waitFor(() => expect(bekleyenler()).toEqual([]));
    expect(csvDugmeleri().filter((d) => !d.disabled)).toEqual([]);
  });

  it.each([...SENARYOLAR, ...LISTELER] as Pick<
    Senaryo,
    'ad' | 'ui' | 'uc' | 'yokMetni' | 'digerleri' | 'adres' | 'sekme'
  >[])('HY24 $ad: ilk yanit gelene dek "yok" denmez', async (s) => {
    fetchKur([[s.uc, () => ertelenen<Response>().soz], ...(s.digerleri ?? [])]);
    ciz(s);
    await waitFor(() => expect(cagriSayisi(s.uc)).toBeGreaterThan(0));
    expect(screen.queryByText(s.yokMetni)).toBeNull();
    expect(csvDugmeleri().filter((d) => !d.disabled)).toEqual([]);
  });

  it.each(LISTELER)('HY17 $ad: hata gorunurken "yok" satiri cizilmez', async (s) => {
    fetchKur([[s.uc, HATA('Veritabanına ulaşılamadı.')]]);
    const { unmount } = render(s.ui());
    expect(await screen.findByText(/Veritabanına ulaşılamadı\./)).toBeTruthy();
    expect(screen.queryByText(s.yokMetni)).toBeNull();
    unmount();
    fetchKur([[s.uc, json(200, s.bosYanit)]]);
    render(s.ui());
    expect(await screen.findByText(s.yokMetni)).toBeTruthy();
    expect(screen.queryByText(/Veritabanına ulaşılamadı\./)).toBeNull();
  });

  const GUN = '2026-10-07T10:00:00Z';
  it.each([
    {
      ad: 'Admin > zamanlanmış işler',
      yanit: {
        ok: true,
        total: 1,
        items: [
          {
            id: 1,
            username: 'k1',
            ocoNumber: '7',
            runAt: GUN,
            windowEnd: GUN,
            status: 'CANCELLED',
            createdAt: GUN
          }
        ]
      },
      kalir: false
    },
    {
      ad: 'Admin > Smart talepleri',
      yanit: {
        ok: true,
        total: 1,
        summary: {},
        tickets: [{ id: 1, username: 'k1', status: 'LAUNCHED', createdAt: GUN }]
      },
      kalir: false
    },
    {
      ad: 'Admin > LogX istekleri',
      yanit: {
        ok: true,
        requests: [
          { id: 'istek-1', username: 'k1', platform: 'legacy', state: 'ready', createdAt: GUN }
        ]
      },
      kalir: false
    },
    {
      ad: 'Admin > ScaleX iş geçmişi',
      yanit: {
        ok: true,
        items: [{ id: 1, username: 'k1', env: 'test', action: 'stop', created_at: GUN }]
      },
      kalir: true
    },
    {
      ad: 'Nginx Hub > Yük Testi koşuları',
      yanit: {
        ok: true,
        dahaVar: false,
        kosular: [{ id: 1, islem: 'kosu', etiket: 'k1', durum: 'DONE', createdAt: GUN }]
      },
      kalir: true
    }
  ])(
    'HY27 $ad: dolu listede "yok" ve bekleme yok; tazeleme duserse satir ya kalkar ya da eski oldugu yazilir',
    async (d) => {
      const s = SENARYOLAR.find((x) => x.ad === d.ad) as Senaryo;
      fetchKur([[s.uc, json(200, d.yanit)]]);
      ciz(s);
      expect(await screen.findByText('k1')).toBeTruthy();
      expect(screen.queryByText(s.bosMetni)).toBeNull();
      expect(screen.queryByText(/Süzgece uyan/)).toBeNull();
      expect(bekleyenler()).toEqual([]);
      expect(csvDugmeleri().filter((b) => b.disabled)).toEqual([]);
      fetchKur([[s.uc, HATA('Geçici hata')]]);
      fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
      const kutu = await screen.findByTestId(s.kutu);
      expect(kutu.textContent).toContain('Geçici hata');
      expect(kutu.textContent).toMatch(
        d.kalir ? /tazelenemedi; liste önceki okumadan/ : /okunamadı/
      );
      expect(screen.queryAllByText('k1')).toHaveLength(d.kalir ? 1 : 0);
      expect(csvDugmeleri().filter((b) => b.disabled !== !d.kalir)).toEqual([]);
      expect(screen.queryByText(s.bosMetni)).toBeNull();
    }
  );

  it('HY25 Karşılaştır: okunamayan koşu listesi sebebini yazar; tekrar denenince seçenekler gelir', async () => {
    fetchKur([['/kosular', HATA('Geçici hata')]]);
    render(<Karsilastir />);
    const kutu = await screen.findByTestId('karsilastir-kosu-hatasi');
    expect(kutu.textContent).toMatch(/Koşular okunamadı.*Geçici hata/);
    fetchKur([['/kosular', json(200, { ok: true, kosular: [], dahaVar: false })]]);
    fireEvent.click(kutu.querySelector('button') as HTMLButtonElement);
    await waitFor(() => expect(screen.queryByTestId('karsilastir-kosu-hatasi')).toBeNull());
  });

  it('HY22 Smart talepleri: yenilenen liste okununca hata kalkar', async () => {
    fetchKur([['/ss/smart-tickets/all', HATA('Geçici hata')]]);
    render(<SmartTicketsTab />);
    expect(await screen.findByText(/Geçici hata/)).toBeTruthy();
    fetchKur([]);
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    expect(await screen.findByText(/Kayıt bulunamadı/)).toBeTruthy();
    expect(screen.queryByText(/Geçici hata/)).toBeNull();
  });

  it('HY26 LogX istekleri: süzgeç değişince önceki süzgecin satırları yenisinin altında beklemez', async () => {
    const satir = {
      id: 'istek-1',
      username: 'k1',
      platform: 'legacy',
      state: 'FAILED',
      createdAt: '2026-10-07T10:00:00Z',
      updatedAt: '2026-10-07T10:00:00Z'
    };
    fetchKur([['/admin/requests', json(200, { ok: true, requests: [satir] })]]);
    render(<RequestsSection />);
    expect(await screen.findByText('1 kayıt')).toBeTruthy();
    fetchKur([['/admin/requests?platform=openshift', () => ertelenen<Response>().soz]]);
    fireEvent.change(screen.getByLabelText('Platforma göre süz'), {
      target: { value: 'openshift' }
    });
    await waitFor(() => expect(cagriSayisi('platform=openshift')).toBeGreaterThan(0));
    expect(screen.queryByText('k1')).toBeNull();
    expect(screen.queryByText('1 kayıt')).toBeNull();
  });

  it('HY23 Tutarlilik: sonraki okuma duserse onceki sayilar gizlenir', async () => {
    const UC = '/api/nginx-console/drift';
    fetchKur([[UC, json(200, { ok: true, groups: [], services: [], generatedAt: '' })]]);
    render(<DriftTab onOpen={() => {}} />);
    expect(await screen.findByText('aynı dosya')).toBeTruthy();
    fetchKur([[UC, HATA('Geçici hata')]]);
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }));
    expect(await screen.findByTestId('tutarlilik-hatasi')).toBeTruthy();
    expect(screen.queryByText('aynı dosya')).toBeNull();
  });

  it('HY4 Sistem: degerler okunamazsa "yukleniyor…" SONSUZA DEK kalmaz', async () => {
    fetchKur([['/api/admin/system-config', HATA('Ayar dosyası okunamadı.')]]);
    render(<SystemConfigTab />);
    const kutu = await screen.findByTestId('sistem-ayar-hatasi');
    expect(kutu.textContent).toMatch(/Ortam değişkenleri okunamadı/);
    expect(kutu.textContent).toMatch(/Ayar dosyası okunamadı\./);
    expect(screen.queryByText('yükleniyor…')).toBeNull();
    expect(screen.getAllByText('okunamadı').length).toBeGreaterThan(5);

    fetchKur([
      [
        '/api/admin/system-config',
        json(200, {
          ok: true,
          values: [{ key: 'PORT', value: '3000', defined: true, masked: false }]
        })
      ]
    ]);
    fireEvent.click(kutu.querySelector('button') as HTMLButtonElement);
    expect(await screen.findByText('3000')).toBeTruthy();
    expect(screen.queryByTestId('sistem-ayar-hatasi')).toBeNull();
    expect(screen.queryByText('okunamadı')).toBeNull();
  });
});

describe('Sorgu yardimi: kolonlar', () => {
  it('HY19 kolonlar okunamazsa "yukleniyor…" kalmaz: sebep yazilir, "Tekrar dene" okur; takma ad sart degil', async () => {
    fetchKur([
      ['/api/inventory/table-aliases', () => Promise.reject(new Error('ag yok'))],
      ['/api/inventory/tables', json(200, { ok: true, tables: ['Inventory'] })],
      ['/api/inventory/columns/', json(503, { ok: false, error: 'Tablo kilitli.' })]
    ]);
    render(<QueryHelpPanel onInsertExample={() => {}} />);
    const tablo = await screen.findByRole('button', { name: /Inventory/ });
    fireEvent.click(tablo);
    const kutu = await screen.findByTestId('sorgu-yardimi-kolon-hatasi');
    expect(kutu.textContent).toContain('Tablo kilitli.');
    expect(screen.queryByText('yükleniyor…')).toBeNull();
    fetchKur([
      [
        '/api/inventory/columns/',
        json(200, { ok: true, columns: [{ COLUMN_NAME: 'hostName', DATA_TYPE: 'nvarchar' }] })
      ]
    ]);
    fireEvent.click(kutu.querySelector('button') as HTMLButtonElement);
    expect(await screen.findByText('hostName')).toBeTruthy();
    expect(screen.queryByTestId('sorgu-yardimi-kolon-hatasi')).toBeNull();
    // Acilip kapaninca okunan kolonlar yeniden istenmez.
    const istek = cagriSayisi('/api/inventory/columns/');
    fireEvent.click(tablo);
    fireEvent.click(tablo);
    expect(await screen.findByText('hostName')).toBeTruthy();
    expect(cagriSayisi('/api/inventory/columns/')).toBe(istek);
  });
});

describe('Admin > Ansible: AWX baglantisi', () => {
  const SAGLIK = '/api/ansible/awx/health';
  const SABLON = '/api/ansible/awx/templates/all';
  const sunucu = (ek: object) => ({
    serverId: 1,
    serverName: 'AWX1',
    ok: true,
    templates: [{ id: 9, name: 'Sablon A', playbook: 'a.yml' }],
    ...ek
  });

  it('HY20 yanit gelene dek "Erisilemiyor" denmez; reddin sebebi yazilir', async () => {
    let cevapla: (r: Response) => void = () => {};
    fetchKur([[SAGLIK, () => new Promise<Response>((r) => (cevapla = r))]]);
    render(<AnsibleConfigTab />);
    expect(screen.getByText('Bağlantı denetleniyor…')).toBeTruthy();
    expect(screen.queryByText('AWX Erişilemiyor')).toBeNull();
    await waitFor(() => expect(cagriSayisi(SAGLIK)).toBe(1));
    // Reddedilen okuma AWX hakkinda bir sey soylemez; "erisilemiyor" sunucu listesi tasiyan yanitin sozudur.
    cevapla((await json(409, { ok: false, message: 'Yetki yok.' })()) as Response);
    expect(await screen.findByText('AWX durumu okunamadı')).toBeTruthy();
    expect(screen.getByText('Yetki yok.')).toBeTruthy();
    expect(screen.queryByText('Bağlantı denetleniyor…')).toBeNull();
    const yenile = () => fireEvent.click(screen.getAllByRole('button', { name: 'Yenile' })[0]);
    fetchKur([[SAGLIK, json(200, { ok: false, servers: [], message: 'AWX yanıt vermedi.' })]]);
    yenile();
    expect(await screen.findByText('AWX Erişilemiyor')).toBeTruthy();
    fetchKur([[SAGLIK, () => Promise.reject(new Error('ağ yok'))]]);
    yenile();
    expect(await screen.findByText('AWX durumu okunamadı')).toBeTruthy();
    expect(screen.getByText('ağ yok')).toBeTruthy();
  });

  it('HY21 okunamayan sunucu icin "0 sablon" yazilmaz; sonraki okuma duserse toplam gizlenir', async () => {
    fetchKur([
      [
        SABLON,
        json(200, {
          ok: true,
          total: 1,
          summary: [
            sunucu({}),
            sunucu({
              serverId: 2,
              serverName: 'AWX2',
              ok: false,
              templates: [],
              error: 'zaman asimi'
            })
          ]
        })
      ]
    ]);
    render(<AnsibleConfigTab />);
    expect(await screen.findByText('a.yml')).toBeTruthy();
    expect(screen.getByText('(1 şablon)')).toBeTruthy();
    expect(screen.getByText('zaman asimi')).toBeTruthy();
    expect(screen.queryByText('(0 şablon)')).toBeNull();
    expect(screen.getByText('(1 toplam)')).toBeTruthy();

    fetchKur([[SABLON, HATA('Geçici hata')]]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Yenile' })[0]);
    expect((await screen.findByTestId('awx-sablon-ozeti-hatasi')).textContent).toContain(
      'Geçici hata'
    );
    expect(screen.queryByText('(1 toplam)')).toBeNull();
    expect(screen.queryByText('a.yml')).toBeNull();
  });
});

describe('Gecmis kapsami: anahtar kolonlari', () => {
  const KAPSAM: [string, Yanit] = [
    '/api/inventory/history/config',
    json(200, { ok: true, configured: [], candidates: ['T1', 'T2'] })
  ];
  const kolonlar = (...columns: string[]) => json(200, { ok: true, columns });
  const tabloSec = async (t: string) =>
    fireEvent.change(await screen.findByLabelText('Kapsama eklenecek tablo'), {
      target: { value: t }
    });

  it('HY15 kolonlar okunamazsa "okunuyor…" kalmaz: sebep yazilir, "Tekrar dene" yeniden ceker', async () => {
    fetchKur([KAPSAM, ['/history/columns/T1', HATA('Şema okunamadı.')]]);
    render(<HistoryScopePanel />);
    expect(await screen.findByRole('option', { name: 'T1' })).toBeTruthy();
    await tabloSec('T1');
    const kutu = await screen.findByTestId('gecmis-kolon-hatasi');
    expect(kutu.textContent).toMatch(/Kolonlar okunamadı/);
    expect(kutu.textContent).toMatch(/Şema okunamadı\./);
    expect(screen.queryByText('Kolonlar okunuyor…')).toBeNull();
    fetchKur([KAPSAM, ['/history/columns/T1', kolonlar('host', 'app')]]);
    fireEvent.click(kutu.querySelector('button') as HTMLButtonElement);
    expect(await screen.findByRole('button', { name: 'host' })).toBeTruthy();
    expect(screen.queryByTestId('gecmis-kolon-hatasi')).toBeNull();
    // Kolonsuz yanit da "okunuyor…" diye beklemez.
    fetchKur([KAPSAM, ['/history/columns/T2', kolonlar()]]);
    await tabloSec('T2');
    expect((await screen.findByTestId('gecmis-kolon-hatasi')).textContent).toMatch(
      /Tabloda kolon bulunamadı/
    );
  });

  it('HY16 gec gelen eski yanit, sonra secilen tablonun kolonlarinin yerini almaz', async () => {
    let cevapla: (r: Response) => void = () => {};
    fetchKur([
      KAPSAM,
      ['/history/columns/T1', () => new Promise<Response>((r) => (cevapla = r))],
      ['/history/columns/T2', kolonlar('t2_kolonu')]
    ]);
    render(<HistoryScopePanel />);
    expect(await screen.findByRole('option', { name: 'T1' })).toBeTruthy();
    await tabloSec('T1');
    expect(await screen.findByText('Kolonlar okunuyor…')).toBeTruthy();
    await tabloSec('T2');
    expect(await screen.findByRole('button', { name: 't2_kolonu' })).toBeTruthy();
    cevapla((await kolonlar('t1_kolonu')()) as Response);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('button', { name: 't1_kolonu' })).toBeNull();
    expect(screen.getByRole('button', { name: 't2_kolonu' })).toBeTruthy();
  });
});

describe('Uygulama verisi (AppContext)', () => {
  const Sonda: React.FC = () => {
    const { selfSrvCount, selfSrvLoading, nobetci } = useAppData();
    return (
      <p data-testid="sonda">
        {JSON.stringify({
          selfSrvCount,
          selfSrvLoading,
          nobetci: nobetci && [nobetci.ok, nobetci.message]
        })}
      </p>
    );
  };
  const oku = () => JSON.parse(screen.getByTestId('sonda').textContent || '{}');

  const kur = (kapali: string[] = []) =>
    render(
      <AuthContext.Provider
        value={{ canViewPage: (k: string) => !kapali.includes(k), visibilityReady: true } as never}
      >
        <AppDataProvider>
          <Sonda />
        </AppDataProvider>
      </AuthContext.Provider>
    );

  it('HY5 katalog okunamazsa sayi `null` olur (0 = "okundu, servis yok" ile karismaz)', async () => {
    fetchKur([['/api/ansible/ss/items', HATA('x')]]);
    kur();
    await waitFor(() => expect(oku().selfSrvLoading).toBe(false));
    expect(oku().selfSrvCount).toBeNull();
  });

  it('HY6 katalog okunup BOS geldiyse sayi 0 kalir', async () => {
    fetchKur([['/api/ansible/ss/items', json(200, { ok: true, items: [] })]]);
    kur();
    await waitFor(() => expect(oku().selfSrvLoading).toBe(false));
    expect(oku().selfSrvCount).toBe(0);
  });

  it('HY7 nobet istegi DUSERSE kart sonsuza dek iskelet gostermez: sonuc "okunamadi" olur', async () => {
    fetchKur([
      [
        '/api/nobetci/today',
        () => {
          throw new TypeError('Failed to fetch');
        }
      ]
    ]);
    kur();
    await waitFor(() => expect(oku().nobetci).not.toBeNull());
    expect(oku().nobetci[0]).toBe(false);
    expect(oku().nobetci[1]).toMatch(/Failed to fetch|alınamadı/);
  });

  it('HY12 sayfasi kapali kartin verisi hic istenmez (uc ayni yetkiyi ister, 403 uretilmez)', async () => {
    const istenen = () =>
      vi
        .mocked(fetch)
        .mock.calls.map(([u]) => String(u))
        .filter((u) => /nobetci|ss\/items/.test(u));
    // Kosulsuz istenen saglik ucu, yuklemenin gercekten calistigini gosterir.
    dynatraceApi.invalidateCache();
    const { unmount } = kur(['Nöbet', 'Self Service']);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(istenen()).toEqual([]);
    unmount();
    kur();
    await waitFor(() => expect(istenen()).toEqual(['/api/nobetci/today', '/api/ansible/ss/items']));
  });
});

describe('Dashboard', () => {
  const oturum = {
    user: { username: 'u', role: 'Admin', displayName: 'Deneme' },
    canViewPage: () => true,
    canSee: () => true,
    visibilityReady: true
  };
  const ac = (kapali: string[] = []) =>
    render(
      <AuthContext.Provider
        value={{ ...oturum, canViewPage: (k: string) => !kapali.includes(k) } as never}
      >
        <AppDataProvider>
          <DashboardPage />
        </AppDataProvider>
      </AuthContext.Provider>
    );

  it('HY8 kuyruk ve katalog okunamazsa "is yok" / "servis yok" DENMEZ', async () => {
    fetchKur([
      ['/api/ansible/awx/recent-jobs', HATA('AWX kuyruğu okunamadı.')],
      ['/api/ansible/ss/items', HATA('x')],
      ['/api/nobetci/today', json(200, { ok: true, name: 'Ayşe Yılmaz' })]
    ]);
    ac();
    expect(await screen.findByText(/Liste alınamadı: AWX kuyruğu okunamadı\./)).toBeTruthy();
    expect(screen.queryByText('Kuyrukta iş yok.')).toBeNull();
    expect(await screen.findByText('Katalog okunamadı')).toBeTruthy();
    expect(screen.queryByText('Yayında servis yok')).toBeNull();
  });

  it('HY9 kuyruk okunup BOS geldiyse "Kuyrukta is yok" denir (hata yok)', async () => {
    fetchKur([
      ['/api/ansible/awx/recent-jobs', json(200, { ok: true, servers: [] })],
      ['/api/ansible/ss/items', json(200, { ok: true, items: [] })],
      ['/api/nobetci/today', json(200, { ok: true, name: 'Ayşe Yılmaz' })]
    ]);
    ac();
    expect(await screen.findByText('Kuyrukta iş yok.')).toBeTruthy();
    expect(screen.queryByText(/Liste alınamadı/)).toBeNull();
    expect(await screen.findByText('Yayında servis yok')).toBeTruthy();
  });

  it('HY10 bugun icin nobetci yoksa aciklamasiz "?" yerine durum yazilir', async () => {
    fetchKur([['/api/nobetci/today', json(200, { ok: true, name: null })]]);
    ac();
    expect(await screen.findByText('Bugün için nöbetçi tanımlı değil.')).toBeTruthy();
    expect(screen.queryByText('?')).toBeNull();
  });

  const saglik: [string, Yanit] = [
    '/api/dynatrace/health',
    json(200, { ok: true, configured: true, reachable: true, mcpConnected: true })
  ];

  it('HY13 Problems sekmesi kapaliysa sorun listesi istenmez ve "sorun yok" DENMEZ', async () => {
    const sorunIstendi = () =>
      vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('/api/dynatrace/problems'));
    dynatraceApi.invalidateCache();
    fetchKur([saglik]);
    const { unmount } = ac(['Perf:problems']);
    expect(await screen.findByText('Bağlı')).toBeTruthy();
    expect(screen.queryByText('Açık sorun yok')).toBeNull();
    expect(sorunIstendi()).toBe(false);
    unmount();
    ac();
    expect(await screen.findByText('Açık sorun yok')).toBeTruthy();
    expect(sorunIstendi()).toBe(true);
    dynatraceApi.invalidateCache();
  });

  it('HY14 sorun listesi okunamazsa "sorun yok" DENMEZ', async () => {
    dynatraceApi.invalidateCache();
    fetchKur([saglik, ['/api/dynatrace/problems', json(502, { ok: false, message: 'hata' })]]);
    ac();
    expect(await screen.findByText('Sorun listesi okunamadı')).toBeTruthy();
    expect(screen.queryByText('Açık sorun yok')).toBeNull();
    dynatraceApi.invalidateCache();
  });

  it('HY11 durum satirlari klavyeyle de acilir (Enter)', async () => {
    fetchKur([['/api/ansible/ss/items', json(200, { ok: true, items: [{ id: 1 }] })]]);
    ac();
    // Tiklanabilir satir yerel bir <button>: tarayici onu odak sirasina alir ve Enter / Space ile
    // calistirir (eskiden role="button" + tabindex="0" + elle tus dinleyicisi). Yukleniyor satiri
    // tiklanamaz bir div oldugundan once katalog sonucu beklenir.
    await screen.findByText('1 servis yayında');
    const satir = screen.getByText('Self service kataloğu').closest('button');
    expect(satir).toBeTruthy();
    expect(satir?.getAttribute('type')).toBe('button');
    expect(satir?.hasAttribute('disabled')).toBe(false);
    expect(satir?.getAttribute('tabindex')).not.toBe('-1');
  });
});
