import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { StatePanel } from "@/components/ui/state-panel";
import { BASE_PATH } from "@/lib/site";

export default function NotFound() {
  return (
    <div className="container-page pt-16">
      <StatePanel state="empty" title="We couldn't find that page">
        <Link href="/tools" className={buttonClass()}>
          See all tools
        </Link>
        {/* Hosts show this one page for wrong addresses in both languages. */}
        <p lang="bn">
          এই পৃষ্ঠাটি পাওয়া যায়নি।{" "}
          <a href={`${BASE_PATH}/bn/tools`} className="font-medium text-brand-700 underline">
            বাংলায় সব টুল দেখুন
          </a>
        </p>
      </StatePanel>
    </div>
  );
}
