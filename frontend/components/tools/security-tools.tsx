"use client";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { baseName, plural } from "@/lib/format";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { FileBar, PasswordFields, SinglePdf, type OnePdf } from "./single-pdf";

export const ProtectTool = () => <SinglePdf>{(pdf) => <Protect pdf={pdf} />}</SinglePdf>;
export const UnlockTool = () => <SinglePdf locked="read">{(pdf) => <Unlock pdf={pdf} />}</SinglePdf>;

function Protect({ pdf }: { pdf: OnePdf }) {
  const { file } = pdf;
  const runner = useJob();
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const different = again !== "" && again !== password;

  function protect(event: FormEvent) {
    event.preventDefault();
    if (!password || again !== password) return;
    void runner.run(async (options) => {
      const { protectPdf } = await import("@/lib/pdf/security");
      const { blob, pages } = await protectPdf(file, password, options);
      return { outputs: [{ name: `${baseName(file.name)}-protected.pdf`, blob, detail: plural(pages, "page") }], note: "Keep the password somewhere safe. Nobody can recover it, including us." };
    });
  }

  const view = <JobView runner={runner} title="Your PDF is locked" backLabel="Change the password" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <form onSubmit={protect} className="grid gap-5">
        <PasswordFields
          isNew
          fields={[
            { label: "Password", value: password, onChange: setPassword, hint: "A few random words are strong and easy to remember." },
            { label: "Password again", value: again, onChange: setAgain, error: different ? "The passwords don't match." : undefined },
          ]}
        />
        {view}
        <ActionBar>
          <p className="text-sm text-muted sm:self-center">Anyone opening the file will need this password.</p>
          <Button type="submit" size="lg" disabled={!password || again !== password}>
            Protect PDF
          </Button>
        </ActionBar>
      </form>
    </Panel>
  );
}

function Unlock({ pdf }: { pdf: OnePdf }) {
  const { file, password } = pdf;
  const runner = useJob();
  const unlock = () =>
    runner.run(async (options) => {
      const { unlockPdf } = await import("@/lib/pdf/security");
      const { blob, pages } = await unlockPdf(file, password!, options);
      return { outputs: [{ name: `${baseName(file.name)}-unlocked.pdf`, blob, detail: plural(pages, "page") }] };
    });

  const view = <JobView runner={runner} title="Your PDF is unlocked" backLabel="Back" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  return (
    <Panel>
      <FileBar pdf={pdf} />
      {password === undefined ? (
        <Notice>This PDF has no password and no restrictions, so there is nothing to unlock.</Notice>
      ) : (
        <>
          {view}
          <ActionBar>
            <p className="text-sm text-muted sm:self-center">
              {password
                ? "The password is right. The new file will open without one and have no restrictions."
                : "This PDF opens without a password, but its owner has limited what you can do with it, such as printing or copying. Unlock it only if it's yours, or if you have permission."}
            </p>
            <Button size="lg" onClick={unlock}>
              Unlock PDF
            </Button>
          </ActionBar>
        </>
      )}
    </Panel>
  );
}
