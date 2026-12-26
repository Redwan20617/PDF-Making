"use client";
import { useRouter } from "next/navigation";
import { Dropzone } from "@/components/ui/dropzone";
import { handOff } from "@/lib/handoff";

export function HeroDropzone() {
  const router = useRouter();
  return (
    <Dropzone
      title="Drop PDFs here to merge them"
      buttonLabel="Choose PDF files"
      accept=".pdf,application/pdf"
      hint="Merged in your browser. Your files never leave your device."
      onFiles={(files) => {
        handOff(files);
        router.push("/tools/merge-pdf");
      }}
    />
  );
}
