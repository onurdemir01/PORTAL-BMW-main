// server/util/ocp-girdi.cjs - `ocp_pod_status` playbook'una giden namespace ve etiket seciciyi denetler.
//
// Cagiranlar: AI Analist araci ve Admin > OCP Yapilandirma "Pod Durumu". Degerler jump server'da
// `oc get pods` komutuna girer; bicim burada denetlenir, playbook ayrica tirnaklar.
'use strict';

const NAMESPACE_RE = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/;
const ETIKET_RE = /^[\w./=!, ()-]{1,253}$/;
// Kubernetes'te etiket adi da degeri de tireyle baslamaz: boyle baslayan parca komut secenegidir.
const TIREYLE_BASLAYAN_RE = /(?:^|[^\w./-])-/;

const ret = (mesaj) => Object.assign(new Error(mesaj), { status: 400 });

/** Bos deger serbest; dolu deger Kubernetes ad / etiket seciciyi biciminde degilse 400 firlatir. */
function ocpGirdisi({ namespace, labelSelector }) {
  if (namespace && !NAMESPACE_RE.test(namespace)) {
    throw ret('Geçersiz namespace adı.');
  }
  if (
    labelSelector &&
    (!ETIKET_RE.test(labelSelector) || TIREYLE_BASLAYAN_RE.test(labelSelector))
  ) {
    throw ret('Geçersiz label selector.');
  }
}

module.exports = { ocpGirdisi };
