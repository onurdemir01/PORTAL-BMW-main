// server/logx/audit.cjs — LogX denetim kaydi (logx_audit_logs).
//
// Zincir portal geneliyle ORTAKTIR (server/audit/zincir.cjs): tek yazar kuyrugu, DB
// yazilamadiginda diske alma, sayfali dogrulama. Buradaki eski kopya son kaydin ozetini okuyamayinca
// bos ozetle yaziyor, dogrulama o noktayi KIRIK sayiyordu; dusen kayit da kayboluyordu.
//
// v1 / v2 ozetli eski satirlar dogrulanamaz (v1 saklanmayan zamani ozetliyordu, v2 yaris altinda
// yazilmis olabilir); verifyChain onlari legacyCount olarak sayar.
'use strict';

const { createAuditChain } = require('../audit/zincir.cjs');

module.exports = createAuditChain('logx_audit_logs');
