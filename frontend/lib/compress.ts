import { formatBytes } from "./format";
import type { WorkOptions } from "./pdf/document";
import { PdfError } from "./pdf/error";

export type CompressOptions = { level: "light" | "balanced" | "strong" } | { level: "custom"; dpi: number; quality: number } | { level: "target"; target: number };
export type Compressed = {
  blob: Blob;
  original: number;
  size: number;
  /** The page with the largest changed picture, counted from 0. */
  page: number | null;
  /** Whether the size asked for was reached. Null when none was. */
  reached: boolean | null;
};
type Status = {
  state: "uploading" | "queued" | "running" | "done" | "failed";
  ahead: number;
  progress: { stage?: "pictures" | "writing" | "checking"; step?: number; steps?: number; attempt?: number };
  result: (Omit<Compressed, "blob"> & { smaller: boolean }) | null;
  error: { message: string } | null;
};

const UNREACHABLE = "We couldn't reach our server. Check your connection and try again.";
const problem = (body: unknown) => new PdfError((body as { error?: { message?: string } } | null)?.error?.message ?? UNREACHABLE);

/** Uploads a PDF to our server, waits while it's compressed there, brings back the result and has both files deleted. */
export async function compressPdf(file: File, options: CompressOptions, { signal, onProgress }: Required<WorkOptions>): Promise<Compressed> {
  const query = new URLSearchParams(Object.entries(options).map(([key, value]) => [key, String(value)]));
  const { id, token } = await upload(`/api/v1/jobs/compress-pdf?${query}`, file, signal, (sent) =>
    onProgress(sent < file.size ? { step: sent, steps: file.size, label: `Uploading: ${formatBytes(sent)} of ${formatBytes(file.size)}` } : { label: "Uploaded. Waiting for the server" }),
  );
  const url = `/api/v1/jobs/${id}`;
  const headers = { Authorization: `Bearer ${token}` };
  const ask = async (address: string) => {
    const answer = await fetch(address, { headers, signal, cache: "no-store" }).catch((error) => {
      throw signal.aborted ? error : new PdfError(UNREACHABLE);
    });
    if (!answer.ok) throw problem(await answer.json().catch(() => null));
    return answer;
  };

  try {
    for (;;) {
      const { state, ahead, progress, result, error }: Status = await (await ask(url)).json();
      if (error) throw problem({ error });
      if (state === "done" && result) {
        if (!result.smaller) throw new PdfError("This setting can't make your PDF any smaller. Try a stronger one, or keep the file you have.");
        onProgress({ label: `Downloading the new file: ${formatBytes(result.size)}` });
        const blob = await (await ask(`${url}/result`)).blob();
        if (blob.size !== result.size) throw new PdfError("The new file didn't arrive complete. Please try again.");
        return { ...result, blob };
      }
      onProgress(state === "running" ? describe(progress) : { label: ahead ? `Waiting. Files ahead of yours: ${ahead}` : "Waiting for the server" });
      await new Promise((resolve) => setTimeout(resolve, 500));
      signal.throwIfAborted();
    }
  } finally {
    // Also stops the work after Cancel. If this doesn't arrive, the server deletes the files on its own schedule.
    void fetch(url, { method: "DELETE", headers, keepalive: true }).catch(() => undefined);
  }
}

function describe({ stage, step, steps, attempt = 1 }: Status["progress"]) {
  if (stage === "pictures" && step !== undefined && steps) return { step, steps, label: `${attempt > 1 ? `Try ${attempt}: ` : ""}Compressing picture ${step + 1} of ${steps}` };
  return { label: stage === "writing" ? "Writing the new PDF" : stage === "checking" ? "Comparing it with your original" : "Reading your PDF" };
}

/** `fetch` can't say how much has been sent, so this uses the older way. */
function upload(url: string, file: File, signal: AbortSignal, onSent: (bytes: number) => void) {
  return new Promise<{ id: string; token: string }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", url);
    request.responseType = "json";
    request.setRequestHeader("Content-Type", "application/pdf");
    request.upload.onprogress = ({ loaded }) => onSent(loaded);
    request.onload = () => (request.status === 202 ? resolve(request.response) : reject(problem(request.response)));
    request.onerror = () => reject(new PdfError(UNREACHABLE));
    request.onabort = () => reject(signal.reason);
    signal.throwIfAborted();
    signal.addEventListener("abort", () => request.abort());
    onSent(0);
    request.send(file);
  });
}
