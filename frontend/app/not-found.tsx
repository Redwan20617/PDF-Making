import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";

export default function NotFound() {
  return (
    <div className="container-page pt-16">
      <StatePanel state="empty" title="We couldn't find that page">
        <Link href="/tools" className={buttonClass()}>
          See all tools
        </Link>
      </StatePanel>
    </div>
  );
}
