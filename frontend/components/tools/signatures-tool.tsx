"use client";
import { CircleAlert, CircleCheck, CircleHelp } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { LOCALE } from "@/lib/bangla";
import { baseName, plural } from "@/lib/format";
import type { Signature } from "@/lib/pdf/signatures";
import { saveFile } from "@/lib/save-file";
import { Panel } from "./job";
import { Reading } from "./reading";
import { FileBar, SinglePdf } from "./single-pdf";

export const SignaturesTool = () => (
  <SinglePdf locked="read">
    {(pdf) => (
      <Panel>
        <FileBar pdf={pdf} />
        <Reading pdf={pdf} read={async ({ file, password }) => (await import("@/lib/pdf/signatures")).readSignatures(file, password)} failed="The signatures of this PDF couldn't be read." show={(found) => <Signatures {...found} file={pdf.file} />} />
      </Panel>
    )}
  </SinglePdf>
);

function Signatures({ signatures, empty, file }: { signatures: Signature[]; empty: number; file: File }) {
  const places = empty > 0 && <p>{plural(empty, "place")} to sign {empty === 1 ? "is" : "are"} still empty.</p>;
  if (!signatures.length) {
    return (
      <Notice>
        <div className="grid gap-2">
          <p>This PDF has no digital signatures. A signature that&apos;s drawn or typed on the page, such as one from Sign PDF, is a picture. There&apos;s nothing in it to check.</p>
          {places}
        </div>
      </Notice>
    );
  }
  const bad = signatures.filter(({ state }) => state === "changed").length;
  const open = signatures.filter(({ state }) => state === "unknown").length;
  return (
    <div className="grid gap-4">
      {bad > 0 ? (
        <Notice tone="error">{signatures.length === 1 ? "The signature doesn't" : `${bad} of ${signatures.length} signatures ${bad === 1 ? "doesn't" : "don't"}`} match this file. Don&apos;t rely on {bad === 1 ? "it" : "them"}.</Notice>
      ) : open > 0 ? (
        <Notice tone="warning">{signatures.length === 1 ? "The signature" : `${open} of ${signatures.length} signatures`} couldn&apos;t be checked.</Notice>
      ) : !signatures.some(({ whole }) => whole) ? (
        <Notice tone="warning">What was signed hasn&apos;t changed, but something was added after the last signature. Look at the version that was signed before you rely on it.</Notice>
      ) : (
        <Notice tone="success">{signatures.length === 1 ? "What was signed hasn't changed since." : `What the ${signatures.length} signatures cover hasn't changed since.`}</Notice>
      )}
      <Notice>
        <div className="grid gap-2">
          <p>This checks whether the file is still the one that was signed. It can&apos;t confirm who the signers are, because it doesn&apos;t know which issuers can be trusted, or whether a certificate was withdrawn. Adobe Acrobat can check that.</p>
          {places}
        </div>
      </Notice>
      <ol aria-label="Signatures" className="grid gap-4">
        {signatures.map((one, i) => (
          <Card key={i} signature={one} onSave={() => saveFile(`${baseName(file.name)}-as-signed.pdf`, file.slice(0, one.end, "application/pdf"))} />
        ))}
      </ol>
    </div>
  );
}

const LOOKS = {
  same: { icon: CircleCheck, color: "text-success-700", text: "What was signed hasn't changed." },
  changed: { icon: CircleAlert, color: "text-danger-700", text: "The file was changed after it was signed, or this signature belongs to another file." },
  unknown: { icon: CircleHelp, color: "text-warning-700", text: "This signature couldn't be checked." },
};
const day = (date: Date) => date.toLocaleDateString(LOCALE, { dateStyle: "medium" });

function Card({ signature, onSave }: { signature: Signature; onSave: () => void }) {
  const { stamp, signer, issuer, valid, time, reason, place, state, why, weak, whole } = signature;
  const { icon: Icon, color, text } = LOOKS[state];
  const outside = valid && time && (time.at < valid[0] || time.at > valid[1]);
  const details: [string, ReactNode][] = [
    ["Certificate from", valid && (issuer ?? "The signer. Anyone can make a certificate like this, with any name.")],
    ["Time", time && `${time.at.toLocaleString(LOCALE, { dateStyle: "medium", timeStyle: "short" })}, ${time.proven ? "from a time service" : "from the clock of the signer's computer"}`],
    ["Certificate valid", valid && `${day(valid[0])} to ${day(valid[1])}${outside ? ". It wasn't valid when this was signed." : ""}`],
    ["Reason", reason],
    ["Place", place],
  ];
  return (
    <li className="flex gap-3 rounded-control border border-line p-4 text-sm">
      <Icon className={`mt-0.5 size-5 shrink-0 ${color}`} aria-hidden />
      <div className="grid min-w-0 flex-1 gap-3">
        <div className="grid gap-1">
          <h2 className="text-base break-words">{stamp ? "Time stamp" : "Signed"}{signer ? ` by ${signer}` : ""}</h2>
          <p className={color}>
            {text} {why}
          </p>
          {weak && <p className="text-warning-700">It uses SHA-1, an old method that can be forged today.</p>}
        </div>
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[9rem_1fr]">
          {details.map(
            ([name, value]) =>
              value && (
                <div key={name} className="contents">
                  <dt className="text-muted">{name}</dt>
                  <dd className="mb-1 min-w-0 break-words sm:mb-0">{value}</dd>
                </div>
              ),
          )}
        </dl>
        {!whole && state === "same" && (
          <div className="grid justify-items-start gap-2 border-t border-line pt-3">
            <p>Something was added to the file after this. That&apos;s normal when someone else signed later, or a form was filled in. To see what was signed, open that version.</p>
            <Button variant="secondary" onClick={onSave}>
              Download what was signed
            </Button>
          </div>
        )}
      </div>
    </li>
  );
}
