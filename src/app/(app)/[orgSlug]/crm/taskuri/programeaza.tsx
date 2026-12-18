"use client";

import { CalendarPlus, Plus } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { SARCINI_DICT } from "@/lib/i18n/dictionaries/sarcini-ui";
import { ETICHETE_TIP_SARCINA, MAX_NOTA, MAX_TITLU, TIPURI_SARCINA, ziuaPeste, type TipSarcina } from "@/lib/sarcini";

import { Button } from "../components/ui/button";
import { Dialog } from "../components/ui/dialog";
import { Input, Label, Select, Textarea } from "../components/ui/input";
import { useLocale } from "../lib/locale-context";
import { cautaFirmePentruSarcina, creeazaSarcina, optiuniSarcina, type OptiuniSarcina } from "./actions";

type Firma = { id: string; nume: string };

const aziLocal = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bucharest" }).format(new Date());

// Butonul + fereastra „programează”: se folosește în Task-uri, în calendar, pe fișa firmei și în lista de companii (varianta „iconita”).
export function ProgrameazaButton({ firma, varianta = "buton" }: { firma?: Firma; varianta?: "buton" | "iconita" | "secundar" }) {
  const locale = useLocale();
  const d = SARCINI_DICT[locale];
  const [deschis, setDeschis] = useState(false);
  const eticheta = firma ? d.programeazaPentru(firma.nume) : d.adauga;

  return (
    <>
      {varianta === "iconita" ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            setDeschis(true);
          }}
          title={eticheta}
          aria-label={eticheta}
          className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--ci-text-faint)] transition-colors hover:bg-[var(--ci-surface-2)] hover:text-[var(--ci-primary)] focus-visible:ring-2 focus-visible:ring-[var(--ci-primary)] focus-visible:outline-none"
        >
          <CalendarPlus className="h-4 w-4" aria-hidden />
        </button>
      ) : (
        <Button variant={varianta === "secundar" ? "secondary" : "primary"} size="sm" onClick={() => setDeschis(true)}>
          {firma ? <CalendarPlus className="h-4 w-4" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
          {firma ? d.programeaza : d.adauga}
        </Button>
      )}
      {/* Fereastra se montează doar cât e deschisă: fiecare deschidere pornește cu formularul curat. */}
      {deschis && <FereastraSarcina firma={firma} titlu={eticheta} onClose={() => setDeschis(false)} />}
    </>
  );
}

export function FereastraSarcina({ firma, titlu, dataInitiala, onClose }: { firma?: Firma; titlu: string; dataInitiala?: string; onClose: () => void }) {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const router = useRouter();
  const locale = useLocale();
  const d = SARCINI_DICT[locale];
  const tipuri = ETICHETE_TIP_SARCINA[locale];
  const azi = aziLocal();

  const [tip, setTip] = useState<TipSarcina>("followup");
  const [text, setText] = useState(firma ? d.titluImplicit(tipuri.followup, firma.nume) : "");
  const [textSchimbat, setTextSchimbat] = useState(false);
  const [scadenta, setScadenta] = useState(dataInitiala ?? ziuaPeste(azi, 1));
  const [ora, setOra] = useState("");
  const [nota, setNota] = useState("");
  const [firmaAleasa, setFirmaAleasa] = useState<Firma | null>(firma ?? null);
  const [cautare, setCautare] = useState("");
  const [gasite, setGasite] = useState<Firma[]>([]);
  const [optiuni, setOptiuni] = useState<OptiuniSarcina | null>(null);
  const [contactId, setContactId] = useState("");
  const [responsabilId, setResponsabilId] = useState("");
  const [eroare, setEroare] = useState("");
  const [seSalveaza, setSeSalveaza] = useState(false);

  useEffect(() => {
    let activ = true;
    optiuniSarcina(orgSlug, firmaAleasa?.id ?? null)
      .then((o) => {
        if (!activ) return;
        setOptiuni(o);
        setResponsabilId((r) => r || o.euId);
      })
      .catch(() => {});
    return () => {
      activ = false;
    };
  }, [orgSlug, firmaAleasa?.id]);

  useEffect(() => {
    if (firmaAleasa || cautare.trim().length < 2) return;
    let activ = true;
    const t = setTimeout(() => {
      cautaFirmePentruSarcina(orgSlug, cautare)
        .then((r) => activ && setGasite(r))
        .catch(() => {});
    }, 250);
    return () => {
      activ = false;
      clearTimeout(t);
    };
  }, [orgSlug, cautare, firmaAleasa]);

  function alegeTip(t: TipSarcina) {
    setTip(t);
    if (firmaAleasa && !textSchimbat) setText(d.titluImplicit(tipuri[t], firmaAleasa.nume));
  }

  function alegeFirma(f: Firma | null) {
    setFirmaAleasa(f);
    setContactId("");
    setCautare("");
    setGasite([]);
    if (f && !textSchimbat) setText(d.titluImplicit(tipuri[tip], f.nume));
  }

  async function salveaza(e: React.FormEvent) {
    e.preventDefault();
    setSeSalveaza(true);
    setEroare("");
    try {
      const r = await creeazaSarcina(orgSlug, { tip, titlu: text, scadenta, ora, nota, companyId: firmaAleasa?.id ?? null, contactId: contactId || null, responsabilId: responsabilId || null });
      if (r.error) {
        setEroare(r.error);
        return;
      }
      onClose();
      router.refresh();
    } catch {
      setEroare(d.erori.generala);
    } finally {
      setSeSalveaza(false);
    }
  }

  const rapide = [
    { eticheta: d.form.maine, zile: 1 },
    { eticheta: d.form.treiZile, zile: 3 },
    { eticheta: d.form.saptamana, zile: 7 },
  ];

  return (
    <Dialog open onClose={onClose} title={titlu}>
      <form onSubmit={salveaza} className="space-y-3 text-left" onClick={(e) => e.stopPropagation()}>
        <div>
          <Label htmlFor="s-tip">{d.form.tip}</Label>
          <Select id="s-tip" value={tip} onChange={(e) => alegeTip(e.target.value as TipSarcina)}>
            {TIPURI_SARCINA.map((t) => (
              <option key={t} value={t}>
                {tipuri[t]}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <Label htmlFor="s-titlu">{d.form.titlu}</Label>
          <Input
            id="s-titlu"
            value={text}
            maxLength={MAX_TITLU}
            placeholder={d.form.titluExemplu}
            onChange={(e) => {
              setText(e.target.value);
              setTextSchimbat(true);
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="s-data">{d.form.data}</Label>
            <Input id="s-data" type="date" value={scadenta} onChange={(e) => setScadenta(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="s-ora">{d.form.ora}</Label>
            <Input id="s-ora" type="time" value={ora} onChange={(e) => setOra(e.target.value)} />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {rapide.map((r) => (
            <button
              key={r.zile}
              type="button"
              onClick={() => setScadenta(ziuaPeste(azi, r.zile))}
              aria-pressed={scadenta === ziuaPeste(azi, r.zile)}
              className="rounded-full border border-[var(--ci-border)] px-3 py-1 text-[12px] font-semibold text-[var(--ci-text-muted)] hover:bg-[var(--ci-surface-2)] aria-pressed:border-[var(--ci-primary)] aria-pressed:text-[var(--ci-primary)]"
            >
              {r.eticheta}
            </button>
          ))}
        </div>
        {!firma && (
          <div>
            <Label htmlFor="s-firma">{d.form.firma}</Label>
            {firmaAleasa ? (
              <p className="flex items-center justify-between gap-2 text-[13px] font-medium text-[var(--ci-text)]">
                {firmaAleasa.nume}
                <button type="button" onClick={() => alegeFirma(null)} className="text-[12px] text-[var(--ci-text-muted)] underline">
                  {d.form.scoate}
                </button>
              </p>
            ) : (
              <>
                <Input id="s-firma" value={cautare} onChange={(e) => setCautare(e.target.value)} placeholder={d.form.cautaFirma} autoComplete="off" />
                {cautare.trim().length >= 2 && gasite.length > 0 && (
                  <ul className="mt-1 rounded-[var(--ci-radius-btn)] border border-[var(--ci-border)]">
                    {gasite.map((f) => (
                      <li key={f.id}>
                        <button type="button" onClick={() => alegeFirma(f)} className="block w-full px-3 py-1.5 text-left text-[13px] text-[var(--ci-text)] hover:bg-[var(--ci-surface-2)]">
                          {f.nume}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        )}
        {firmaAleasa && (optiuni?.contacte.length ?? 0) > 0 && (
          <div>
            <Label htmlFor="s-contact">{d.form.contact}</Label>
            <Select id="s-contact" value={contactId} onChange={(e) => setContactId(e.target.value)}>
              <option value="">{d.form.faraContact}</option>
              {optiuni!.contacte.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nume}
                </option>
              ))}
            </Select>
          </div>
        )}
        {(optiuni?.responsabili.length ?? 0) > 0 && (
          <div>
            <Label htmlFor="s-resp">{d.form.responsabil}</Label>
            <Select id="s-resp" value={responsabilId} onChange={(e) => setResponsabilId(e.target.value)}>
              {optiuni!.responsabili.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nume}
                </option>
              ))}
            </Select>
          </div>
        )}
        <div>
          <Label htmlFor="s-nota">{d.form.nota}</Label>
          <Textarea id="s-nota" rows={3} maxLength={MAX_NOTA} value={nota} onChange={(e) => setNota(e.target.value)} />
        </div>
        {eroare && (
          <p role="alert" className="text-[12.5px] text-[var(--ci-red)]">
            {eroare}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" size="sm" type="button" onClick={onClose}>
            {d.form.renunta}
          </Button>
          <Button variant="primary" size="sm" type="submit" loading={seSalveaza}>
            {d.form.salveaza}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
