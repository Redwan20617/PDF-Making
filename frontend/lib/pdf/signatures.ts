import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFString, type PDFObject } from "@cantoo/pdf-lib";
import { fromBER, OctetString, UTCTime, GeneralizedTime } from "asn1js";
import { Certificate, ContentInfo, SignedData, SignedDataVerifyError, TSTInfo, type RelativeDistinguishedNames } from "pkijs";
import { openPdf } from "./document";

const key = PDFName.of;
const said = (dict: PDFDict, name: string) => {
  const value = dict.lookup(key(name));
  return value instanceof PDFString || value instanceof PDFHexString ? value.decodeText().trim() || undefined : undefined;
};

export type Signature = {
  /** Only says when the file existed, not who signed it. */
  stamp: boolean;
  /** From the certificate, or else what the file claims. */
  signer?: string;
  /** Who made the certificate. Missing when it was the signer. */
  issuer?: string;
  valid?: [from: Date, to: Date];
  /** `proven` by a time service, not just the clock of the signer's computer. */
  time?: { at: Date; proven: boolean };
  reason?: string;
  place?: string;
  /** Whether what was signed is still the same. `unknown` when this can't be checked, for the reason in `why`. */
  state: "same" | "changed" | "unknown";
  why?: string;
  /** Made with a method that can be forged today. */
  weak: boolean;
  /** Where the version that was signed ends. The file is longer when something was added after that. */
  end: number;
  whole: boolean;
};

const buffer = (bytes: Uint8Array) => bytes.slice().buffer as ArrayBuffer;
const sameBytes = (a: ArrayBuffer, b: ArrayBuffer) => a.byteLength === b.byteLength && new Uint8Array(a).every((byte, i) => byte === new Uint8Array(b)[i]);
const HASHES: Record<string, string> = { "1.3.14.3.2.26": "SHA-1", "2.16.840.1.101.3.4.2.1": "SHA-256", "2.16.840.1.101.3.4.2.2": "SHA-384", "2.16.840.1.101.3.4.2.3": "SHA-512" };

/** The common name in a certificate, or the organization. */
function nameIn({ typesAndValues }: RelativeDistinguishedNames) {
  const find = (type: string) => typesAndValues.find((one) => one.type === type)?.value.valueBlock.value as string | undefined;
  return find("2.5.4.3") ?? find("2.5.4.10") ?? find("1.2.840.113549.1.9.1");
}

function read(der: Uint8Array) {
  const { result, offset } = fromBER(buffer(der));
  if (offset < 0) throw new Error("This isn't a signature.");
  const { contentType, content } = new ContentInfo({ schema: result });
  if (contentType !== ContentInfo.SIGNED_DATA) throw new Error("This isn't a signature.");
  return new SignedData({ schema: content });
}

/** What a signature stores inside itself, such as a time or a sum of the file. */
const inside = ({ encapContentInfo }: SignedData) => encapContentInfo.eContent instanceof OctetString ? encapContentInfo.eContent.getValue() : undefined;

/** Checks a signature against what it signed. Fails when it can't be checked. */
async function verify(signed: SignedData, data: ArrayBuffer) {
  const [{ signedAttrs, digestAlgorithm }] = signed.signerInfos;
  const sum = signedAttrs?.attributes.find(({ type }) => type === "1.2.840.113549.1.9.4")?.values[0];
  const hash = HASHES[digestAlgorithm.algorithmId];
  const differs = hash && sum instanceof OctetString && !sameBytes(sum.getValue(), await crypto.subtle.digest(hash, inside(signed) ?? data));
  try {
    const { signatureVerified, signerCertificate } = await signed.verify({ signer: 0, data, checkChain: false, extendedMode: true });
    return { good: !!signatureVerified, certificate: signerCertificate ?? undefined };
  } catch (error) {
    if (error instanceof SignedDataVerifyError && error.signerCertificate && (differs || error.signatureVerified === false)) return { good: false, certificate: error.signerCertificate };
    throw error;
  }
}

/** Checks a time from a time service. It names a sum of what it saw. */
async function checkStamp(signed: SignedData, data: ArrayBuffer) {
  const at = new TSTInfo({ schema: fromBER(inside(signed) ?? new ArrayBuffer(0)).result }).genTime;
  return { ...(await verify(signed, data)), at };
}

/** A time as PDFs write it: D:20250131093000+06'00' */
function timeIn(text?: string) {
  const parts = text?.match(/^D:(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?(?:Z|([+-])(\d\d)'?(\d\d)?)?/);
  if (!parts) return undefined;
  const [year, month = "01", day = "01", hour = "00", minute = "00", second = "00", sign, hours = "00", minutes = "00"] = parts.slice(1);
  const at = new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}${sign ? `${sign}${hours}:${minutes}` : "Z"}`);
  return Number.isNaN(at.getTime()) ? undefined : at;
}

async function check(bytes: Uint8Array, dict: PDFDict): Promise<Signature> {
  const kind = dict.lookup(key("SubFilter"));
  const form = kind instanceof PDFName ? kind.decodeText() : "";
  const claimed = timeIn(said(dict, "M"));
  const result: Signature = {
    stamp: form === "ETSI.RFC3161", signer: said(dict, "Name"), time: claimed && { at: claimed, proven: false }, reason: said(dict, "Reason"), place: said(dict, "Location"),
    state: "unknown", weak: false, end: bytes.length, whole: false,
  };
  const range = dict.lookup(key("ByteRange"));
  const [start, first, second, length] = range instanceof PDFArray ? range.asArray().map((_, i) => (range.lookup(i) as PDFObject instanceof PDFNumber ? (range.lookup(i) as PDFNumber).asNumber() : NaN)) : [];
  // Everything but the signature itself must be signed, or something could be hidden in the gap.
  const gap = second > first && first > 0 ? new TextDecoder("latin1").decode(bytes.subarray(first, second)) : "";
  if (start !== 0 || !/^<[\da-f\s]*>$/i.test(gap) || !(second + length <= bytes.length)) return { ...result, why: "It doesn't say properly which part of the file it covers. It's damaged, or someone changed it." };
  result.end = second + length;
  result.whole = !new TextDecoder("latin1").decode(bytes.subarray(result.end)).trim();
  const data = new Uint8Array(first + length);
  data.set(bytes.subarray(0, first));
  data.set(bytes.subarray(second, second + length), first);

  let signed: SignedData;
  try {
    signed = read(Uint8Array.from(gap.slice(1, -1).replace(/\s/g, "").match(/../g) ?? [], (pair) => parseInt(pair, 16)));
  } catch {
    return { ...result, why: form === "adbe.x509.rsa_sha1" ? "It's of an old kind that this tool can't check." : "The signature itself is damaged." };
  }
  try {
    const [info] = signed.signerInfos;
    if (!info) return { ...result, why: "Nobody has signed it." };
    let certificate: Certificate | undefined;
    let good: boolean;
    if (result.stamp) {
      const stamp = await checkStamp(signed, buffer(data));
      ({ good, certificate } = stamp);
      if (good) result.time = { at: stamp.at, proven: true };
    } else {
      const own = inside(signed); // older signatures store a sum of the file, and sign that
      ({ good, certificate } = await verify(signed, buffer(data)));
      if (own) good &&= sameBytes(own, await crypto.subtle.digest("SHA-1", data));
      const clock = info.signedAttrs?.attributes.find(({ type }) => type === "1.2.840.113549.1.9.5")?.values[0];
      if (!result.time && (clock instanceof UTCTime || clock instanceof GeneralizedTime)) result.time = { at: clock.toDate(), proven: false };
      const token = info.unsignedAttrs?.attributes.find(({ type }) => type === "1.2.840.113549.1.9.16.2.14")?.values[0];
      if (token) {
        try {
          const stamp = await checkStamp(read(new Uint8Array(token.toBER())), info.signature.getValue());
          if (stamp.good) result.time = { at: stamp.at, proven: true };
        } catch {
          // A stamp that can't be checked proves nothing, so the time stays the one that's claimed.
        }
      }
      result.weak = !!own;
    }
    const { algorithmId } = info.digestAlgorithm;
    result.weak ||= HASHES[algorithmId] === "SHA-1";
    if (certificate) {
      result.signer = nameIn(certificate.subject) ?? result.signer;
      result.issuer = certificate.issuer.isEqual(certificate.subject) ? undefined : (nameIn(certificate.issuer) ?? "an unnamed issuer");
      result.valid = [certificate.notBefore.value, certificate.notAfter.value];
    }
    return { ...result, state: good ? "same" : "changed" };
  } catch (error) {
    console.error(error);
    return { ...result, why: "It uses a method that your browser or this tool doesn't know." };
  }
}

/** Every signature in a PDF, in the order in which they were made, and how many places to sign are still empty. */
export async function readSignatures(file: File, password?: string) {
  const { context } = await openPdf(file, password);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const fields = context.enumerateIndirectObjects().flatMap(([, object]) => (object instanceof PDFDict && object.lookup(key("FT")) === key("Sig") ? [object] : []));
  const signed = new Set(fields.map((field) => field.lookup(key("V"))).filter((value) => value instanceof PDFDict));
  const signatures = await Promise.all([...signed].map((dict) => check(bytes, dict)));
  return { signatures: signatures.sort((a, b) => a.end - b.end), empty: fields.filter((field) => !(field.lookup(key("V")) instanceof PDFDict)).length };
}
