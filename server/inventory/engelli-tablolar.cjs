// server/inventory/engelli-tablolar.cjs - Envanter'den HICBIR yolla okunamayan tablolar (Admin dahil)
//
// Portal tablolari envanter tablolariyla ayni veritabaninda (dbo) durur. Envanter gezgini, kolon ucu ve
// ozel SQL ayni denetimden gecer. Buraya sir (oturum kimligi, token, parola), baskasinin kisisel kaydi ya
// da bunlarin kopyasini tasiyan tablo yazilir; ekranlar bu tablolari kendi uclarindan, maskeli okur.
//
// HARF DUYARSIZ: SQL Server tablo adini harf duyarsiz cozer; 'Servers' ile 'servers' ayni tablodur.
'use strict';

const ENGELLI = new Set([
  // Sistem
  'sys',
  'sysdiagrams',
  'msreplication_options',
  'dtproperties',
  // Oturum, kullanici, denetim
  'portal_sessions',
  'portal_users',
  'portal_user_preferences',
  'portal_audit_logs',
  'logx_sessions',
  'logx_audit_logs',
  'logx_permissions',
  // Ayar ve baglanti kimlikleri
  'portal_env_overrides',
  'portal_settings',
  'portal_config_blobs',
  'ansible_awx_servers',
  'ansible_ocp_clusters',
  // Bekleyen is paketleri (anket parolalari), is ciktisi, indirme belirteci
  'oco_scheduled_launches',
  'smart_tickets',
  'ansible_job_output',
  'opsx_dump_downloads',
  'crypto_hub_node_changes',
  // Sohbetler
  'ai_conversations',
  'ai_messages',
  // Baska tablolarin satir kopyasi: tablo gorunurlugunu dolanir
  'inventory_history',
  'inventory_hosts',
  'servers'
]);

/** Tablo Envanter'e kapali mi? (harf duyarsiz) */
function engelliTablo(ad) {
  return ENGELLI.has(String(ad || '').trim().toLowerCase());
}

module.exports = { engelliTablo };
