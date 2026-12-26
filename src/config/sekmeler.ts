// src/config/sekmeler.ts — sayfa içi sekmeler (Ctrl+K araması için).
//
// Sayfaların kendi sekme listeleri sayfayla birlikte SONRADAN yüklenir; aramanın onları açılışta bilmesi için ad ve
// kimlik burada da durur. İki listenin aynı kaldığını src/__tests__/sekme-listesi.test.js denetler.

export interface SayfaSekmeleri {
  /** elements.ts PAGES kimliği */
  sayfa: string;
  /** Görünürlük anahtarının öneki (`<onek><id>`) */
  onek: string;
  sekmeler: readonly (readonly [id: string, ad: string])[];
}

export const SAYFA_SEKMELERI: readonly SayfaSekmeleri[] = [
  {
    sayfa: 'NginxConsole',
    onek: 'tab:nginx:',
    sekmeler: [
      ['dashboard', 'Dashboard'],
      ['envanter', 'Envanter'],
      ['instances', 'Instances'],
      ['config', 'Konfigürasyon'],
      ['changes', 'Değişiklikler'],
      ['certs', 'Sertifikalar'],
      ['orphans', 'Kullanılmayan'],
      ['drift', 'Tutarlılık'],
      ['cis', 'CIS'],
      ['ratelimit', 'Rate Limit'],
      ['rvpsecim', 'RP Seçimi'],
      ['spadiscovery', 'SPA Uygulamaları'],
      ['api', 'API Envanteri'],
      ['audit', 'Audit']
    ]
  },
  {
    sayfa: 'ServerHub',
    onek: 'tab:serverhub:',
    sekmeler: [
      ['hosts', 'Sunucular'],
      ['findings', 'Bulgular'],
      ['kopyadurumu', 'Kopya Durumu'],
      ['uygulama360', 'Uygulama 360'],
      ['analiz', 'Retirement Analizi'],
      ['readiness', 'Açılış Hazırlığı'],
      ['envanter', 'Uygulama Envanteri'],
      ['kurallar', 'Kurallar & Limitler'],
      ['topluautostart', 'Toplu Auto-Start'],
      ['toplurestart', 'Toplu Restart'],
      ['eartemizlik', 'EAR Temizliği']
    ]
  },
  {
    sayfa: 'Denetim',
    onek: 'tab:denetim:',
    sekmeler: [
      ['ocp', 'OpenShift'],
      ['ocproute', 'OpenShift Route'],
      ['init', 'Init Script'],
      ['deploy', 'Deployment Scripts'],
      ['envanter', 'Envanter'],
      ['degisim', 'Envanter Değişim'],
      ['appenvs', 'JBoss/WAS'],
      ['webapp', 'Web-App'],
      ['katalog', 'Veri Kataloğu']
    ]
  },
  {
    sayfa: 'Performance',
    onek: 'Perf:',
    sekmeler: [
      ['problems', 'Problemler'],
      ['events', 'Events'],
      ['entities', 'Entities'],
      ['metrics', 'Metrikler'],
      ['instana', 'Instana'],
      ['splunk', 'Splunk']
    ]
  },
  {
    sayfa: 'Admin',
    onek: 'admintab:',
    sekmeler: [
      ['logxv2', 'OCP Yapılandırma'],
      ['logx', 'LogX Yönetimi'],
      ['scalex', 'ScaleX Yönetimi'],
      ['audit', 'Denetim Kaydı'],
      ['smarttickets', 'Smart Talepleri'],
      ['dbbackup', 'DB Yedekleme'],
      ['ansible', 'Ansible Info'],
      ['playbooks', 'Playbook Kayıtları'],
      ['veriisleri', 'Veri İşleri'],
      ['sstasima', 'Self Servis Taşıma'],
      ['system', 'Sistem'],
      ['users', 'Kullanıcılar'],
      ['visibility', 'Sayfa Erişimi'],
      ['denetimaccess', 'Denetim Erişimi'],
      ['nginxaccess', 'Nginx Hub Erişimi'],
      ['cryptoaccess', 'Crypto Hub Erişimi'],
      ['inventoryvis', 'Envanter Görünürlüğü'],
      ['kurumayari', 'Kurum Ayarı'],
      ['branding', 'Logo']
    ]
  }
];
