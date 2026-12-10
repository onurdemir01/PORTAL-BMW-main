// src/config/veriIsiEslemesi.ts — ekran sekmesi -> o sekmenin verisini yazan veri işleri (2026-12-10, Veri İşleri V2).
//
// İş kimlikleri server/katalog/veri-isleri.json'dadır; ekran `<VeriKaynagi isler={...} />` ile kaynağı, son başarılı
// koşuyu ve (Admin) "Şimdi çalıştır"ı gösterir. Katalogda olmayan kaynaklar (konsol dökümü, elle tutulan liste,
// portal ayarı) burada YOKTUR: onlar sekmenin kendi kaynak notunda kalır. Bilinmeyen sekme boş liste döner.

/** Denetim sayfası sekmeleri. */
export function denetimVeriIsleri(sekme: string): readonly string[] {
  switch (sekme) {
    case 'ocp':
      return ['openshift_inventory'];
    case 'ocproute':
      return ['openshift_route_inventory'];
    case 'init':
      return ['init_scripts_inventory'];
    case 'deploy':
      return ['deployment_scripts_inventory'];
    case 'envanter':
      return ['middleware_inventory', 'jboss_applications_inventory'];
    case 'appenvs':
      return ['jboss_applications_inventory', 'was_applications_inventory'];
    case 'webapp':
      return ['certificates_inventory', 'jboss_applications_inventory'];
    default:
      return [];
  }
}

/** Nginx Hub sekmeleri (konsol dökümü, RP listesi ve yük testi katalogda değil: kendi notlarında). */
export function nginxVeriIsleri(sekme: string): readonly string[] {
  switch (sekme) {
    case 'audit':
      return ['nginx_audit'];
    case 'cis':
      return ['nginx_cis_scan'];
    case 'api':
    case 'ratelimit':
      return ['nginx_ratelimit_inventory'];
    case 'envanter':
      return ['nginx_metadata', 'nginx_audit'];
    default:
      return [];
  }
}

/** Envanter sayfası (genel tablo gezgini). */
export const ENVANTER_VERI_ISLERI: readonly string[] = ['middleware_inventory', 'ipv4_inventory'];

/** Crypto Hub sayfası. */
export const CRYPTO_VERI_ISLERI: readonly string[] = ['crypto_hub_inventory'];

/** Application Hub sayfası. */
export const APP_HUB_VERI_ISLERI: readonly string[] = ['app_hub_ocp_filo', 'openshift_inventory'];
