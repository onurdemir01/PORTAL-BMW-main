// scripts/kuruma-gitmeyen.cjs — kurumsal depoya GITMEYEN dizinler (tek kaynak).
//
// Kapsam raporu (scripts/kapsam-yayinla.cjs), kurumsal prova (scripts/kurumsal-prova.cjs) ve kurumsal
// Sonar taklidi (scripts/sonar-kapi.cjs, K15) bu listeyi kullanir: kurumun gordugu agaca yaklasmak icin.
// Teslim imzasi 2026-12-04'te kaldirildi (kullanici karari): kurumsal tarafta dosya alinir, silinir ya da
// degistirilir; kurumsal derleme main ile birebir esitlik ARAMAZ.
'use strict';

const KURUMA_GITMEYEN = ['.github/', '.claude/', '.agent/', 'sunum/', 'server/ansible/playbooks/'];

module.exports = { KURUMA_GITMEYEN };
