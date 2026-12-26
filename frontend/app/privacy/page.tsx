import type { Metadata } from "next";
import { PageHeading } from "@/components/section";
import { Notice } from "@/components/ui/notice";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What happens to your documents when you use our PDF tools.",
  alternates: { canonical: "/privacy" },
};

const FACTS = [
  { title: "Your documents", text: "Every tool available today works inside your browser. Your files aren't uploaded, so we never receive, see or store them. They're cleared from memory when you close or reload the page." },
  { title: "Tools that will need a server", text: "Some planned tools can't run in a browser. Before you add a file, their pages will say that it's uploaded, where it's processed, how long it's kept and how to delete it." },
  { title: "AI providers", text: "No document content is sent to an AI provider today, because the AI tools don't exist yet. Those pages will name the provider before you use them." },
  { title: "Accounts, cookies and tracking", text: "There are no accounts. This site sets no cookies and has no analytics or advertising scripts." },
  { title: "Web server records", text: "Like any website, the company hosting this site may record basic request details such as IP address and page address." },
];

export default function PrivacyPage() {
  return (
    <div className="container-page grid gap-10 pt-12">
      <PageHeading title="Privacy">What happens to your documents, in plain words.</PageHeading>
      <div className="grid max-w-3xl gap-8">
        <Notice>This describes how the site works today. A full Privacy Policy, reviewed by a lawyer, is needed before accounts or uploads open.</Notice>
        {FACTS.map(({ title, text }) => (
          <section key={title} className="grid gap-2">
            <h2 className="text-xl">{title}</h2>
            <p className="text-pretty text-muted">{text}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
