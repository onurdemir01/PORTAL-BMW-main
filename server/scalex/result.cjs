// server/scalex/result.cjs — playbook'un `set_stats` ile yayinladigi artifact'i okur.
//
// AWX'in artifact'i UC farkli sekilde sunabildigi uretimde GORULDU (controller surumune
// gore degisiyor). OpsX'teki `extractStatsKey` toleransinin (server/opsx/index.cjs:234)
// aynisi — yeni bir tolerans icat etmiyoruz, calisan deseni kullaniyoruz.
'use strict';

// ── PAKET SURUM SOZLESMESI ──────────────────────────────────────────────────
// `server/ansible/playbooks/bmw_portal/scalex/scalex_app/VERSION` ile AYNI sayi olmali (test kilitler).
// Paket AWX'e ELLE kopyalaniyor; bu iki sayinin ayrismasi "portal yeni, AWX eski"
// durumunun TEK kaniti. Pakette portalin okudugu bir alan degistiginde artirilir.
const EXPECTED_PACKAGE_VERSION = '25';

function extractStatsKey(rawArtifacts, key) {
  const a = rawArtifacts || {};
  const direct = a[key] ?? a.data?.[key] ?? a.ansible_stats?.data?.[key];
  // STRING KONTROLU DONUSTEN ONCE OLMALI. Ilk yazimda `direct` dolu ise KOSULSUZ
  // donuluyordu; deger bir JSON STRING oldugunda (bazi AWX kurulumlarinda oyle geliyor)
  // ham string donuyor ve asagidaki ayristirma dali OLU KOD kaliyordu. Kendi testim
  // yakaladi.
  if (typeof direct === 'string') {
    const t = direct.trim();
    if (!t) {
      return null;
    }
    try {
      return JSON.parse(t);
    } catch {
      return null;
    }
  }
  if (direct !== undefined && direct !== null) {
    return direct;
  }
  // Bazi kurulumlar degeri ayri bir `<key>_json` alaninda sunuyor.
  for (const candidate of [a[`${key}_json`], a.data?.[`${key}_json`]]) {
    if (typeof candidate === 'string' && candidate.trim()) {
      try {
        return JSON.parse(candidate);
      } catch {
        /* bozuksa yok say */
      }
    }
  }
  return null;
}

// `overall_status` KATLAMALI SKALERDE uretiliyor ve bu depoda uretimde "      failed"
// olarak yayinlandigi GORULDU. Playbook tarafinda `| trim` var ama portal ona GUVENMEZ:
// sozlesmenin iki ucu da ayni anda yanlis olabilir ve sonucu kullanici oder.
function normalizeStatus(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase();
}

// Jinja/`set_stats` bir bool'u JSON `true` OLARAK DA, `"True"` STRING'I OLARAK DA
// gonderebilir (AWX controller surumune ve `| bool` filtresinin nerede uygulandigina
// gore degisiyor). `=== true` karsilastirmasi ikincisini SESSIZCE kacirir: kirpilmis
// bir sonuc "kirpilmadi" gorunur ve kullanici eksik listeye tam liste sanip bakar.
// TEK yardimci — her bool alan bundan gecer.
function toBool(value) {
  if (value === true) {
    return true;
  }
  if (typeof value === 'string') {
    return ['true', 'yes', '1'].includes(value.trim().toLowerCase());
  }
  return false;
}

function toInt(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

// OLCULEMEDI ile SIFIR ayri seyler. Betik olcemedigi degeri '-' ile bildirir
// (bkz. scalex_runner.sh `ms_delta`); `toInt` onu 0'a cevirirdi ve ekran
// "bu adim bedava" derdi. Burada eksik deger `null` kalir ve ekran "olculmedi"
// diyebilir.
function msOrNull(value) {
  if (value === undefined || value === null || value === '' || value === '-') {
    return null;
  }
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// Mutasyon isinin sonucu. Playbook IKI bicim yayinlayabilir:
//   * tam sonuc          — rapor asamasina gelinebilen calistirmalar
//   * `stage: validation` — girdi dogrulamasi dustugunde (portalin en sik gordugu sinif)
// Ikisini de AYNI sekle indirger; ekran tek bir bicim okur.
function extractScaleXResult(rawArtifacts) {
  const raw = extractStatsKey(rawArtifacts, 'scalex_result');
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const counts = raw.counts || {};
  return {
    overallStatus: normalizeStatus(raw.overall_status),
    stage: String(raw.stage || 'execution'),
    mode: String(raw.mode || ''),
    action: String(raw.action || ''),
    namespace: String(raw.namespace || ''),
    platform: String(raw.platform || ''),
    environment: String(raw.environment || ''),
    catalogSource: String(raw.catalog_source || 'file'),
    // AWX'te KOSAN paketin surumu. Paket AWX'e elle kopyalaniyor; ekran bugune kadar
    // "guncel surum kopyalanmamis olabilir" diye TAHMIN ediyordu. "0" = surum
    // bildirmeyen eski bir paket kosuyor.
    packageVersion: String(raw.package_version || '0').trim() || '0',
    // PORTALIN BEKLEDIGI surum — karsilastirmayi ekran degil sunucu soyler ki tek
    // yerden guncellensin.
    expectedPackageVersion: EXPECTED_PACKAGE_VERSION,
    clusterMode: String(raw.cluster_mode || ''),
    clusters: Array.isArray(raw.clusters) ? raw.clusters : [],
    apps: Array.isArray(raw.apps) ? raw.apps : [],
    targetReplicas:
      raw.target_replicas === '' || raw.target_replicas == null
        ? null
        : String(raw.target_replicas),
    // `strict_blocked` FAIL'DEN AYRI gosterilmeli: hicbir sey uygulanmadi cunku on
    // kontrol dustu ve kismi calistirma kapaliydi — cluster'da HICBIR degisiklik yok.
    // Bu, kullanici icin kotu degil IYI haber ve oyle sunulmali.
    strictBlocked: toBool(raw.strict_blocked),
    counts: {
      planned: toInt(counts.planned),
      ok: toInt(counts.ok),
      warn: toInt(counts.warn),
      fail: toInt(counts.fail),
      precheckFail: toInt(counts.precheck_fail),
      verifyOk: toInt(counts.verify_ok),
      verifyFail: toInt(counts.verify_fail),
      blocked: toInt(counts.blocked),
      hpaSeen: toInt(counts.hpa_seen)
    },
    targets: (Array.isArray(raw.targets) ? raw.targets : []).map((t) => ({
      cluster: String(t.cluster || ''),
      app: String(t.app || ''),
      kind: String(t.kind || '-'),
      status: normalizeStatus(t.status),
      detail: String(t.detail || ''),
      // ISTENEN DEGISIKLIK CLUSTER'DA UYGULANDI MI — `status`tan AYRI bir soru.
      // Bir hedef WARN olabilir ama degisiklik uygulanmis olabilir: acmada pod'un
      // hazir olmasi 5 dk'yi gecerse betik uyarir, `oc patch` calismistir ve durum
      // ConfigMap'i SILINMISTIR. Portal `status !== 'OK'` diye bakinca AYAKTA olan
      // bir uygulamaya "geri alinamadi" yaziyordu (2026-09-17, is #3326330).
      //
      // `=== true` SART: paket 7 ve oncesi bu alani HIC gondermez ve `undefined`
      // kalir — o zaman eski davranis (yalnizca `status`) gecerli olur.
      verified: t.verified === true
    })),
    targetsTruncated: toBool(raw.targets_truncated),
    targetsTotal: toInt(raw.targets_total),
    rows: Array.isArray(raw.rows) ? raw.rows : [],
    rowsTruncated: toBool(raw.rows_truncated),
    rowsTotal: toInt(raw.rows_total),
    validationError: raw.validation_error ? String(raw.validation_error) : null,
    failedTask: raw.failed_task ? String(raw.failed_task) : null,
    jobId: String(raw.job_id || '')
  };
}

// Kesif satirlarindaki `detail` alani `anahtar=deger` ciftleri tasir. Bosluk ayrac;
// DEGERLER bosluk ICERMEZ — playbook tarafinda `disc_val` her degeri temizler
// (server/ansible/playbooks/bmw_portal/scalex/scalex_app/files/scalex_runner.sh, `discover` fazi).
function parseDetailPairs(detail) {
  const out = {};
  for (const part of String(detail || '').split(' ')) {
    const i = part.indexOf('=');
    if (i > 0) {
      out[part.slice(0, i)] = part.slice(i + 1);
    }
  }
  return out;
}

// LIVE degeri: sayi, ya da "-" / bos -> null (bilinmiyor; 0 DEGIL).
function sayiYaDaNull(v) {
  if (/^\d+$/.test(String(v ?? ''))) {
    return Number(v);
  }
  return null;
}

function alanYaDaNull(v) {
  if (v && v !== '-') {
    return String(v);
  }
  return null;
}

function okunamayanKaydi(i, d, satirNs) {
  return { cluster: String(i.cluster || ''), namespace: satirNs(d), tipler: d.unreadable };
}

/** Tek LIVE satiri -> canli nesne kaydi. */
function canliSatiri(i, satirNs) {
  const d = parseDetailPairs(i.detail);
  const kayit = { cluster: String(i.cluster || ''), namespace: satirNs(d) };
  kayit.appName = String(i.app || '');
  kayit.kind = String(i.kind || '-');
  kayit.name = alanYaDaNull(d.name);
  // `workload_absent=yes`: hicbir tipte yok (bu da bir CEVAP); `workload_unknown=yes`: okunamayan tip var.
  kayit.workloadAbsent = d.workload_absent === 'yes';
  kayit.workloadUnknown = d.workload_unknown === 'yes';
  kayit.specReplicas = sayiYaDaNull(d.spec);
  kayit.statusReplicas = sayiYaDaNull(d.status);
  kayit.readyReplicas = sayiYaDaNull(d.ready);
  kayit.ref = alanYaDaNull(d.ref);
  kayit.gitops = alanYaDaNull(d.gitops);
  kayit.paused = d.paused === 'true';
  kayit.phase = alanYaDaNull(d.phase);
  return kayit;
}

// Kesif isinin sonucu. Ham satirlari ekranin dogrudan kullanabilecegi nesnelere cevirir.
function extractDiscoveryResult(rawArtifacts) {
  const raw = extractStatsKey(rawArtifacts, 'scalex_discovery_result');
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const items = Array.isArray(raw.items) ? raw.items : [];
  const counts = raw.counts || {};
  const base = {
    // Kesifte durumlar KUCUK harf ('ok'|'warning'|'partial'|'error') — mutasyon
    // sonucundan (OK/WARN/FAIL) BILEREK farkli, ikisi karistirilmasin.
    overallStatus: String(raw.overall_status ?? '')
      .trim()
      .toLowerCase(),
    mode: String(raw.mode || ''),
    namespace: String(raw.namespace || ''),
    // TARANAN NAMESPACE'LERIN TAMAMI. Tekil `namespace` alani geriye uyumluluk
    // icin DURUYOR (ilk namespace'i tasir); yazicilar SATIR BASINA namespace
    // kullanir. Bu liste "hangi namespace'ler GERCEKTEN tarandi" sorusunu
    // cevaplar — katalog supurmesi (`is_deleted=1`) yalnizca taranmis bir
    // namespace icin mesrudur.
    namespaces: (() => {
      if (Array.isArray(raw.namespaces)) {
        return raw.namespaces.map((x) => String(x).trim()).filter(Boolean);
      }
      if (String(raw.namespace || '').trim()) {
        return [String(raw.namespace).trim()];
      }
      return [];
    })(),
    platform: String(raw.platform || ''),
    environment: String(raw.environment || ''),
    catalogSource: String(raw.catalog_source || 'file'),
    clusters: Array.isArray(raw.clusters) ? raw.clusters : [],
    failedClusters: Array.isArray(raw.failed_clusters) ? raw.failed_clusters : [],
    counts: { ok: toInt(counts.ok), warn: toInt(counts.warn), fail: toInt(counts.fail) },
    // PDB namespace duzeyinde bildirilir (hangi workload'u kapsadigi ucuza kanitlanamaz).
    pdbWarning: items.find((i) => String(i.step) === 'PDB')?.detail || null,
    problems: items
      .filter((i) => normalizeStatus(i.status) === 'FAIL' || normalizeStatus(i.status) === 'WARN')
      .map((i) => ({
        cluster: String(i.cluster || ''),
        step: String(i.step || ''),
        status: normalizeStatus(i.status),
        detail: String(i.detail || '')
      }))
  };

  // ── SATIR BASINA NAMESPACE ─────────────────────────────────────────────────
  //
  // Bir is artik BIRDEN FAZLA namespace tarayabiliyor (tek AWX isi, tek `oc
  // login`). Ust duzeydeki `namespace` alani o durumda YALNIZCA ILKIDIR ve onu
  // tum satirlara uygulamak SESSIZ VERI KAYBI uretirdi:
  //   * `putApps` gorulmeyen uygulamalari `is_deleted=1` yapar — B namespace'inin
  //     is yuklerini A altina yazmak, B'nin katalogunu SILERDI.
  //   * `refreshDrift` sapma isaretlerini yanlis namespace'e yazardi.
  //   * `scalex_rbac_findings` UNIQUE(env,tenant,cluster,namespace,kind) — yanlis
  //     satiri gunceller.
  //
  // GERI DUSUS SART: `namespace=` alanini basmayan ESKI bir paket kosuyorsa ust
  // duzey deger dogrudur (o paket zaten tek namespace tariyordu).
  const satirNs = (d) =>
    d?.namespace && d.namespace !== '-' ? String(d.namespace) : base.namespace;

  // ── SURE OLCUMU ────────────────────────────────────────────────────────────
  //
  // Betik her kesif isinde cluster basina BIR `TIMING` satiri basar. Bu olcumun
  // varlik sebebi: "kesif yavas" sikayeti uzun sure NEREDE yavas oldugu
  // bilinmeden tartisildi. `setup_ms` (bastion + `oc login` + kubeconfig) ile
  // `discover_ms` (tip taramasi) AYRI gelir — toplam sureye bakip `oc` cagrisi
  // azaltmak, darbogaz login tarafindaysa hicbir sey kazandirmaz.
  //
  // Satir `INFO` statusundedir: sayaclara, `overall_status`a ve `problems[]`e
  // KARISMAZ. Olcum bir ariza degildir.
  //
  // `TIMING` satiri basmayan ESKI bir paket kosuyorsa dizi BOS kalir ve ekran
  // "olculmedi" der — sifir YAZMAZ. Uydurulmus bir sifir, grafikte "bu adim
  // bedava" diye okunur ve yanlis kaldiraca yatirim yaptirir.
  base.timing = items
    .filter((i) => String(i.step) === 'TIMING')
    .map((i) => {
      const d = parseDetailPairs(i.detail);
      return {
        cluster: String(i.cluster || ''),
        mode: d.mode && d.mode !== '-' ? String(d.mode) : '',
        namespace: d.namespace && d.namespace !== '-' ? String(d.namespace) : '',
        // `kinds` yalnizca `workloads` modunda anlamli; diger modlar '-' gonderir.
        kinds: msOrNull(d.kinds),
        // ucuncu bir deger var: onbellegin HIC sorulmadigi modlar ('-' → null).
        // `false` demek "onbellek vardi ama tutmadi" olurdu — ayri bir arizadir.
        cached: (() => {
          if (d.cached === 'yes') {
            return true;
          }
          if (d.cached === 'no') {
            return false;
          }
          return null;
        })(),
        setupMs: msOrNull(d.setup_ms),
        discoverMs: msOrNull(d.discover_ms),
        elapsedMs: msOrNull(d.elapsed_ms)
      };
    });

  // ── PLAYBOOK SURE KIRILIMI ─────────────────────────────────────────────────
  //
  // Runner'in TIMING satiri yalnizca cluster ICINI olcer. "40 sn nerede"
  // sorusunun cevabi ise runner'in DISINDAYDI (SSH modul turlari, AWX
  // 3365168/81/88). Playbook kendi paylarini `playbook_timing` ile yayinlar;
  // olculemeyen deger -1 gelir ve burada NULL olur. Alan yoksa (eski playbook)
  // `null` — ekran "olculmedi" der, sifir uydurmaz.
  const pt = raw.playbook_timing;
  base.playbookTiming =
    pt && typeof pt === 'object'
      ? {
          startEpochMs: msOrNull(pt.start_epoch_ms),
          prepMs: msOrNull(pt.prep_ms),
          transportMs: msOrNull(pt.transport_ms),
          publishMs: msOrNull(pt.publish_ms)
        }
      : null;

  // ── CLUSTER YETENEK TARAMASI ───────────────────────────────────────────────
  //
  // `capabilities` modu CLUSTER DUZEYI bir envanter uretir: olceklenebilir CRD
  // listesi + yetki yoklamasi. Kesifteki en pahali iki kalem burada BIR KEZ
  // hesaplanir ve portal onu saklar.
  //
  // CLUSTER BASINA gruplanir: her cluster kendi yetenegini tasir ve portal her
  // birini AYRI satira yazar. Tek bir birlesik liste yazmak, bir cluster'da
  // olmayan bir CRD'yi orada VARMIS gibi gostermek olurdu.
  //
  // MODA DEGIL SATIRA BAKILIR. `workloads` kesfi de soguk yolda ayni satirlari
  // basiyor (`source=discovery`): CRD listesini zaten hesapliyor ve yalnizca
  // kendi taramasinda kullanip atmak, bir sonraki kesfin ayni ~50 `oc get --raw`
  // cagrisini yeniden odemesi demekti. Mod kosulu, o satirlari SESSIZCE yok
  // sayardi — yazildigi halde hicbir yere ulasmayan bir ozellik sinifi.
  if (items.some((i) => String(i.step || '').startsWith('CAP_'))) {
    const perCluster = new Map();
    const al = (c) => {
      const k = String(c || '');
      if (!perCluster.has(k)) {
        perCluster.set(k, {
          cluster: k,
          kinds: [],
          rbac: {},
          resourcesReadable: true,
          scanned: false
        });
      }
      return perCluster.get(k);
    };
    for (const i of items) {
      const step = String(i.step || '');
      if (step === 'CAP_KIND') {
        const d = parseDetailPairs(i.detail);
        if (d.kind) {
          al(i.cluster).kinds.push(String(d.kind));
        }
      } else if (step === 'CAP_RBAC') {
        const d = parseDetailPairs(i.detail);
        if (d.resource) {
          al(i.cluster).rbac[String(d.resource)] = String(d.allowed) === 'yes';
        }
      } else if (step === 'CAP_SUMMARY') {
        const d = parseDetailPairs(i.detail);
        const c = al(i.cluster);
        // `resources_readable` YALNIZCA 'yes' iken true. Eksik/bilinmeyen deger
        // "okunabildi" SAYILMAZ — o varsayim, okunamamis bir taramayi gecerli
        // onbellek olarak yazdirirdi.
        c.resourcesReadable = String(d.resources_readable) === 'yes';
        c.scanned = true;
      }
    }
    base.capabilities = [...perCluster.values()];
  }

  if (base.mode === 'workloads') {
    // TIP BASINA RAPOR: "baktim, N tane buldum" / "bakamadim, cunku ...".
    // Bu ayrim olmadan ekran "StatefulSet yok" ile "StatefulSet'e bakamadim"i
    // ayirt edemiyordu ve uretimde hangisinin yasandigini kimse soyleyemiyordu.
    base.kindReports = items
      .filter((i) => String(i.step) === 'WORKLOAD_KIND')
      .map((i) => {
        const d = parseDetailPairs(i.detail);
        return {
          cluster: String(i.cluster || ''),
          namespace: satirNs(d),
          kind: String(d.kind || ''),
          display: String(i.kind || d.kind || ''),
          // TAM KAYNAK ADI ("statefulsets.apps"). RBAC kurallari tam adla yazilir ve
          // `oc auth can-i list sts` kisa adi guvenilir cozmez; kullaniciya `sts`
          // demek, platform ekibine YANLIS metin goturmesi demektir. Runner bu alani
          // basiyordu ama portal DUSURUYORDU: ekran yine kisa adi yaziyordu.
          resource: d.resource || null,
          readable: normalizeStatus(i.status) === 'OK',
          found: toInt(d.found),
          scalable: d.scalable !== 'no',
          // 'no_permission' kullanicinin platformdan ISTEYEBILECEGI bir sey;
          // 'api_absent' ise hakkinda yapacak bir sey olmayan bir olgu.
          reason: d.reason || null,
          verb: d.verb || null
        };
      });

    base.workloads = items
      .filter((i) => String(i.step) === 'WORKLOAD' && normalizeStatus(i.status) === 'OK')
      .map((i) => {
        const d = parseDetailPairs(i.detail);
        const prev = /^\d+$/.test(d.previous_replicas || '') ? Number(d.previous_replicas) : null;
        return {
          cluster: String(i.cluster || ''),
          namespace: satirNs(d),
          name: String(i.app || ''),
          kind: String(i.kind || '-'),
          // OLCEKLENEBILIRLIK. DaemonSet dugum sayisiyla olceklenir, CronJob
          // `spec.suspend` ile durdurulur — ikisi de replica semantigi TASIMAZ ve
          // ekran onlari SECTIRMEZ. Alan gelmiyorsa (surum bildirmeyen eski paket)
          // `true` varsayilir: eski paket zaten yalnizca olceklenebilir tipleri
          // listeliyordu.
          scalable: d.scalable !== 'no',
          notScalableReason: d.scalable === 'no' ? d.reason || null : null,
          // CronJob'a ozgu; digerlerinde null. `disc_val` bosluklari alt cizgiye
          // cevirdigi icin cron ifadesi geri cevrilir ("0_2_*_*_*" -> "0 2 * * *").
          schedule: d.schedule ? String(d.schedule).replaceAll('_', ' ') : null,
          suspended: (() => {
            if (d.suspended === 'true') {
              return true;
            }
            if (d.suspended === 'false') {
              return false;
            }
            return null;
          })(),
          // DaemonSet'e ozgu: dugum sayisi.
          desired: d.desired == null ? null : toInt(d.desired),
          resource: d.resource || '',
          specReplicas: toInt(d.spec),
          statusReplicas: toInt(d.status),
          readyReplicas: toInt(d.ready),
          hasHpa: d.hpa === 'yes',
          image: d.image && d.image !== '-' ? d.image : null,
          // EKRANIN ASIL KARAR GIRDISI: geri alinabilir bir durum var mi?
          // `Geri Al` yalnizca burasi doluyken secilebilir olacak — bugun bu,
          // is calistiktan SONRA `STATE;FAIL` olarak ogreniliyor.
          statePhase: d.state_phase && d.state_phase !== '-' ? d.state_phase : null,
          previousReplicas: prev,
          restorable: prev !== null,
          // GitOps: `argocd:<app>` ya da `managed_by:<x>`; `no` ise bos birakilir.
          // ArgoCD auto-sync acikken replica 0 birkac DAKIKADA sessizce geri alinir —
          // dogrula-ve-tut penceresi (15 sn) bunu yakalayamaz, o yuzden ONCEDEN uyariyoruz.
          gitops: d.gitops && d.gitops !== 'no' ? d.gitops : null
        };
      });
  }

  if (base.mode === 'state') {
    // TARANAN (CLUSTER, NAMESPACE) CIFTLERI (2026-12-10): calistirici her BASARILI namespace taramasindan
    // sonra `TIMING ... phase=discover namespace=<ns>` satiri yazar; erisilemeyen namespace `NAMESPACE FAIL`
    // ile atlanir ve TIMING yazmaz. Sapma yalniz bu ciftlerde "cluster'da yok" der. Hic TIMING yoksa (eski
    // paket) null: cagiran cluster kuralina duser.
    const ciftler = items
      .filter((i) => String(i.step) === 'TIMING')
      .map((i) => ({ cluster: String(i.cluster || ''), d: parseDetailPairs(i.detail) }))
      .filter(
        (x) => x.cluster && x.d.phase === 'discover' && x.d.namespace && x.d.namespace !== '-'
      )
      .map((x) => ({ cluster: x.cluster, namespace: x.d.namespace }));
    base.scannedPairs = ciftler.length ? ciftler : null;
    base.states = items
      .filter((i) => String(i.step) === 'STATE' && normalizeStatus(i.status) === 'OK')
      .map((i) => {
        const d = parseDetailPairs(i.detail);
        return {
          cluster: String(i.cluster || ''),
          namespace: satirNs(d),
          appName: String(i.app || ''),
          kind: String(i.kind || '-'),
          configMap: d.cm || '',
          // Eski onekli (`chaos-scale-state-`) kayit — ilk basarili geri almadan sonra
          // kendiliginden yok olur. Ekran kucuk bir "eski bicim" rozetiyle gosterir.
          legacy: d.legacy === 'yes',
          previousReplicas: /^\d+$/.test(d.previous_replicas || '')
            ? Number(d.previous_replicas)
            : null,
          phase: d.phase && d.phase !== '-' ? d.phase : null,
          createdAt: d.created_at && d.created_at !== '-' ? d.created_at : null,
          createdBy: d.created_by && d.created_by !== '-' ? d.created_by : null,
          jobId: d.job_id && d.job_id !== '-' ? d.job_id : null
        };
      });
  }

  if (base.mode === 'state') {
    // CANLI REPLICA — "ConfigMap yok" ile "uygulama kapali" AYRI SORULAR.
    //
    // ConfigMap yoksa portal bugune kadar "biri elle geri almis olabilir" diye bir
    // TAHMIN yaziyordu ve iki farkli gercegi ayni sekilde gosteriyordu: uygulama
    // AYAKTA olabilir (sorun yok, kayit anlamsiz kalmis) ya da 0'DA olabilir (geri
    // alma bilgisi KAYIP — asil bakilmasi gereken durum). Ayirt etmek icin canli
    // replica gerekiyordu.
    // PAKET 25 (2026-12-11): uygulama basina eslesen HER nesne ayri satir (ayni ad ya da Rollout `workloadRef`);
    // `workload_unknown` = bir tip okunamadi (yetki) ve eslesme yok — "yok" DEGIL. Uygulamasiz (`-`) satir
    // namespace'te okunamayan tipleri soyler. Eski paketin satirlari ayni alanlarla okunur (ad / ref yok).
    const canliSatirlari = items.filter((i) => String(i.step) === 'LIVE');
    base.live = canliSatirlari
      .filter((i) => String(i.app || '-') !== '-')
      .map((i) => canliSatiri(i, satirNs));
    base.okunamayan = canliSatirlari
      .map((i) => ({ i, d: parseDetailPairs(i.detail) }))
      .filter(({ d }) => d.unreadable && d.unreadable !== '-')
      .map(({ i, d }) => okunamayanKaydi(i, d, satirNs));
    // Taranamayan namespace (`oc project` basarisiz). Paket 25 `namespace=` ve kesinse `reason=` ekler.
    base.failedPairs = items
      .filter((i) => String(i.step) === 'NAMESPACE' && normalizeStatus(i.status) === 'FAIL')
      .map((i) => ({ cluster: String(i.cluster || ''), d: parseDetailPairs(i.detail) }))
      .filter(({ d }) => d.namespace && d.namespace !== '-')
      .map(({ cluster, d }) => ({ cluster, namespace: d.namespace, reason: d.reason || null }));
  }

  if (base.mode === 'health') {
    base.health = items
      .filter((i) => ['PODS', 'EVENTS'].includes(String(i.step)))
      .map((i) => ({
        cluster: String(i.cluster || ''),
        app: String(i.app || ''),
        step: String(i.step),
        status: normalizeStatus(i.status),
        detail: String(i.detail || '')
      }));
  }

  return base;
}

module.exports = {
  extractStatsKey,
  extractScaleXResult,
  extractDiscoveryResult,
  parseDetailPairs,
  msOrNull,
  normalizeStatus,
  toBool,
  EXPECTED_PACKAGE_VERSION
};
