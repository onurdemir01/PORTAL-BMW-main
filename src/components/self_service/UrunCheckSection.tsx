// src/components/self_service/UrunCheckSection.tsx — BMW Hub > "Ürün Sorgu" (2026-12-07): yapıştırılan
// sunucu adı / IP listesinde her sunucuda hangi ürün (NGINX, IHS, RHA, JBOSS, WAS, CTG) kurulu, sürümüyle.
// Veri dbo.Inventory'den (POST /urun-check; kurallar server/selfservice/urun-sorgu.cjs).
import { useState } from 'react';
import { selfServiceApi, type UrunCheckResult } from '@/api/selfServiceApi';
import { Field, Textarea, useFieldId } from '@/components/ui/Form';
import {
  MagnifyingGlassIcon,
  ClipboardDocumentIcon,
  ExclamationTriangleIcon
} from '@heroicons/react/24/outline';
import { girdiAyikla, tsvUret, urunListesi } from './urunSorgu';

export default function UrunCheckSection() {
  const [raw, setRaw] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<UrunCheckResult | null>(null);
  const [kopyalandi, setKopyalandi] = useState(false);

  const listeId = useFieldId();
  const { girdiler, ip, sunucu, gecersiz } = girdiAyikla(raw);
  const girdiVar = girdiler.length > 0;
  const sayaclar = [`${ip} IP`, `${sunucu} sunucu`];
  if (gecersiz > 0) {
    sayaclar.push(`${gecersiz} geçersiz`);
  }
  const sayacMetni = `${sayaclar.join(', ')} tespit edildi`;

  async function sorgula() {
    if (!girdiVar) {
      setError('En az bir sunucu adı ya da IP girmelisiniz.');
      return;
    }
    setLoading(true);
    setError('');
    setSummary(null);
    setKopyalandi(false);
    try {
      setSummary(await selfServiceApi.urunCheck(girdiler));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  async function kopyala() {
    if (!summary) {
      return;
    }
    try {
      await navigator.clipboard.writeText(tsvUret(summary));
      setKopyalandi(true);
    } catch {
      setError('Sonuçlar panoya kopyalanamadı.');
    }
  }

  const urunler = summary ? urunListesi(summary) : [];
  const bulunamayan = summary ? summary.sonuclar.filter((s) => !s.bulundu) : [];
  const satirlar = summary
    ? summary.sonuclar.flatMap((s) => s.eslesmeler.map((e) => ({ girdi: s.girdi, e })))
    : [];

  return (
    <div className="space-y-4">
      <p className="text-sm text-[--text-muted]">
        Sunucu adı ya da IP yapıştırın; her sunucuda hangi ürünün kurulu olduğunu (NGINX, IHS, RHA,
        JBOSS, WAS, CTG) sürümüyle birlikte envanterden gösterir. IP'ler önce sunucuya çevrilir.
      </p>

      <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3 shadow-[var(--shadow-md)]">
        <Field
          label="Sunucu veya IP Listesi"
          htmlFor={listeId}
          required
          hint="Her satıra bir tane ya da virgül veya boşlukla ayırarak"
        >
          <Textarea
            id={listeId}
            rows={6}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder={'GXXXXT01\n10.0.0.1\nGXXXXT02.ornek.local'}
          />
        </Field>

        {error && (
          <div className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between">
          <span className="text-xs text-[--text-muted]">{girdiVar ? sayacMetni : ''}</span>
          <button
            onClick={sorgula}
            disabled={loading || !girdiVar}
            className="flex items-center gap-1.5 px-4 py-2 text-sm bg-[#060C17] text-white rounded-xl hover:bg-gray-800 transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <MagnifyingGlassIcon className="w-4 h-4" />
            {loading ? 'Sorgulanıyor...' : 'Sorgula'}
          </button>
        </div>
      </div>

      {summary && (
        <div className="bg-white rounded-2xl border border-gray-100 p-5 space-y-3 shadow-[var(--shadow-md)]">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-gray-900">Sonuçlar</h3>
              <p className="text-xs text-[--text-muted]">
                {summary.toplamGirdi} girdi, {summary.bulunan} tanesi bulundu ·{' '}
                {summary.sunucuSayisi} sunucu
                {summary.truncated ? (
                  <span className="text-[var(--status-danger)] font-semibold">
                    {' '}
                    — son {summary.truncated} girdi DEĞERLENDİRİLMEDİ (tek seferde en fazla{' '}
                    {summary.maxItems})
                  </span>
                ) : null}
              </p>
            </div>
            <button
              onClick={kopyala}
              disabled={summary.sonuclar.length === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-gray-200 rounded-lg hover:bg-gray-50 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ClipboardDocumentIcon className="w-4 h-4" />
              {kopyalandi ? 'Kopyalandı' : 'Sonuçları Kopyala (TSV)'}
            </button>
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Ürün özeti">
            {urunler.map((u) => (
              <span
                key={u}
                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-gray-50 px-2.5 py-1 text-xs"
              >
                <span className="font-semibold text-gray-900">{u}</span>
                <span className="text-gray-600">{summary.urunSayilari[u]} sunucu</span>
              </span>
            ))}
          </div>

          {summary.eksikUrunSutunlari.length > 0 && (
            <div className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
              <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0" />
              <span>
                Envanter tablosunda {summary.eksikUrunSutunlari.join(', ')} sütunu yok; bu ürünlerin
                kurulu olup olmadığı bilinmiyor.
              </span>
            </div>
          )}

          {summary.ipEnvanteriBos && (
            <div className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
              <ExclamationTriangleIcon className="w-4 h-4 flex-shrink-0" />
              <span>
                IP envanteri (dbo.IPInventory) şu an boş; günlük yükleme sürüyor olabilir. IP
                girdileri yalnız sunucu envanterindeki IP sütunundan arandı, biraz sonra tekrar
                deneyin.
              </span>
            </div>
          )}

          {(bulunamayan.length > 0 || summary.gecersiz.length > 0) && (
            <div className="rounded-xl border border-amber-100 bg-amber-50/40 px-4 py-3 space-y-1 text-xs text-amber-800">
              {bulunamayan.length > 0 && (
                <>
                  <p className="font-semibold">Bulunamadı ({bulunamayan.length}):</p>
                  <ul className="list-disc pl-5 space-y-0.5">
                    {bulunamayan.map((s) => (
                      <li key={s.girdi}>
                        <span className="font-medium">{s.girdi}</span>
                        {s.neden ? ` — ${s.neden}` : ''}
                      </li>
                    ))}
                  </ul>
                </>
              )}
              {summary.gecersiz.length > 0 && (
                <p>
                  <span className="font-semibold">Geçersiz girdi:</span>{' '}
                  {summary.gecersiz.join(', ')}
                </p>
              )}
            </div>
          )}

          {satirlar.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[--text-muted]">
                    <th className="font-semibold pr-4 py-1">Girdi</th>
                    <th className="font-semibold pr-4 py-1">Sunucu</th>
                    <th className="font-semibold pr-4 py-1">Ortam</th>
                    <th className="font-semibold pr-4 py-1">OS</th>
                    <th className="font-semibold pr-4 py-1">Ürünler</th>
                  </tr>
                </thead>
                <tbody>
                  {satirlar.map(({ girdi, e }) => (
                    <tr key={`${girdi}-${e.host}`} className="border-t border-gray-100 align-top">
                      <td className="pr-4 py-1.5 text-gray-600">{girdi}</td>
                      <td className="pr-4 py-1.5 font-medium text-gray-900">{e.host}</td>
                      <td className="pr-4 py-1.5 text-gray-700">{e.ortam ?? '—'}</td>
                      <td className="pr-4 py-1.5 text-gray-700">
                        {[e.os, e.osSurum].filter(Boolean).join(' ') || '—'}
                      </td>
                      <td className="pr-4 py-1.5">
                        {e.urunler.length === 0 ? (
                          <span className="text-gray-500">Ürün kaydı yok</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {e.urunler.map((u) => (
                              <span
                                key={u.urun}
                                className="inline-flex items-center gap-1 rounded-md border border-blue-100 bg-blue-50 px-1.5 py-0.5"
                              >
                                <span className="font-semibold text-blue-900">{u.urun}</span>
                                <span className="text-blue-700">{u.surum}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
