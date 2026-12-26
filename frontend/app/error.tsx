"use client";
import { Button } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";

export default function ErrorPage({ retry }: { error: Error; retry: () => void }) {
  return (
    <div className="container-page pt-16">
      <StatePanel state="error" title="Something went wrong on this page">
        <Button onClick={retry}>Try again</Button>
      </StatePanel>
    </div>
  );
}
