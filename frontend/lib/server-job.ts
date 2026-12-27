import { formatBytes } from "./format";
import type { WorkOptions, WorkProgress } from "./pdf/document";
import { PdfError } from "./pdf/error";
import { BASE_PATH } from "./site";

/** What the server is doing. Which of these arrive depends on the tool. */
export type Stage = { stage?: "pictures" | "reading" | "writing" | "converting" | "checking"; step?: number; steps?: number; attempt?: number };
type Status<Result> = {
  state: "uploading" | "queued" | "running" | "done" | "failed";
  ahead: number;
  progress: Stage;
  result: Result | null;
  error: { message: string } | null;
};
type Settings<Result> = {
  describe: (progress: Stage) => WorkProgress;
  /** Throw a PdfError here if there is nothing to download. */
  check?: (result: Result) => void;
  /** Whether to also bring back a PDF that shows how the new file looks. */
  wantsPreview?: (result: Result) => boolean;
  /** Whether to also bring back the text that was read. */
  wantsText?: boolean;
};

const UNREACHABLE = "We couldn't reach our server. Check your connection and try again.";
const problem = (body: unknown) => new PdfError((body as { error?: { message?: string } } | null)?.error?.message ?? UNREACHABLE);

/** Uploads a file to our server, waits while the work is done there, brings back the new file and has both deleted. */
export async function runOnServer<Result extends { size: number }>(tool: string, file: File, { signal, onProgress }: Required<WorkOptions>, { describe, check, wantsPreview, wantsText }: Settings<Result>) {
  const { id, token } = await upload(`${BASE_PATH}/api/v1/jobs/${tool}`, file, signal, (sent) =>
    onProgress(sent < file.size ? { step: sent, steps: file.size, label: `Uploading: ${formatBytes(sent)} of ${formatBytes(file.size)}` } : { label: "Uploaded. Waiting for the server" }),
  );
  const url = `${BASE_PATH}/api/v1/jobs/${id}`;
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
      const { state, ahead, progress, result, error }: Status<Result> = await (await ask(url)).json();
      if (error) throw problem({ error });
      if (state === "done" && result) {
        check?.(result);
        onProgress({ label: `Downloading the new file: ${formatBytes(result.size)}` });
        const blob = await (await ask(`${url}/result`)).blob();
        if (blob.size !== result.size) throw new PdfError("The new file didn't arrive complete. Please try again.");
        const drawing = wantsPreview?.(result) ? await ask(`${url}/preview`).then((answer) => answer.blob(), () => undefined) : undefined; // never blocks the download
        const text = wantsText ? await (await ask(`${url}/text`)).blob() : undefined;
        signal.throwIfAborted();
        return { ...result, blob, drawing, text };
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

/** `fetch` can't say how much has been sent, so this uses the older way. */
function upload(url: string, file: File, signal: AbortSignal, onSent: (bytes: number) => void) {
  return new Promise<{ id: string; token: string }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", url);
    request.responseType = "json";
    request.setRequestHeader("Content-Type", "application/octet-stream");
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
