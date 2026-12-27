import { FileCheck, Gift, Languages, Laptop, MousePointerClick, Tag } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AiPreview } from "@/components/ai-preview";
import { HeroDropzone } from "@/components/hero-dropzone";
import { Faqs, Section } from "@/components/section";
import { ToolDirectory } from "@/components/tool-directory";
import { StatusBadge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { PricingCard } from "@/components/ui/pricing-card";
import { Tabs } from "@/components/ui/tabs";
import { ToolCard } from "@/components/ui/tool-card";
import { formatBytes } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import { PLANS } from "@/lib/plans";
import { TAGLINE } from "@/lib/site";
import { POPULAR, toolBySlug, TOOLS, toolsIn, type Tool } from "@/lib/tools";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const pick = (slugs: string[]) => slugs.map((slug) => toolBySlug(slug)).filter((tool): tool is Tool => !!tool);

const LIVE_TOOLS = TOOLS.filter((tool) => tool.live);

const STEPS = [
  { title: "Add your document", text: "Drop a file on the page or choose one from your device." },
  { title: "Pick what to do", text: "Each tool shows only the settings it needs, with sensible defaults." },
  { title: "Download the result", text: "The new file is checked before you get the download button." },
];

const REASONS = [
  { icon: Laptop, title: "Works on your device", text: "Most tools run in your browser, so there is no upload to wait for. A tool that needs our server says so before you add a file." },
  { icon: FileCheck, title: "Checked results", text: "Every new PDF is reopened and checked before you can download it." },
  { icon: MousePointerClick, title: "One job per page", text: "Each tool has its own page with the options for that job and nothing else." },
  { icon: Tag, title: "Honest labels", text: "If a tool isn't finished it says “Soon”. You won't find buttons that do nothing." },
  { icon: Languages, title: "Bangla that works", text: "Add Bangla text to a PDF with its joined letters intact. It can still be searched and copied afterwards." },
  { icon: Gift, title: "Free, without an account", text: "Every tool that runs in your browser is free, as often as you like." },
];

const USE_CASES = [
  { name: "Students", text: "Put lecture notes, readings and assignments into one file before a deadline, and highlight what matters.", tools: ["merge-pdf", "annotate-pdf", "extract-pdf-pages"] },
  { name: "Teachers", text: "Bundle worksheets for a class, number the pages, and make a form that students can fill in.", tools: ["merge-pdf", "add-page-numbers", "create-pdf-form"] },
  { name: "Researchers", text: "Save just the pages you need from a long paper, add your comments, and copy out the text.", tools: ["extract-pdf-pages", "annotate-pdf", "pdf-to-text"] },
  { name: "Businesses", text: "Combine invoices and reports, number the pages, and put a password on what you send.", tools: ["merge-pdf", "add-page-numbers", "protect-pdf"] },
  { name: "Freelancers", text: "Send a proposal, contract and portfolio as one PDF, with your logo on the pages and hidden details removed.", tools: ["merge-pdf", "watermark-pdf", "remove-pdf-metadata"] },
  { name: "Legal professionals", text: "Assemble case files in order, stamp drafts, and remove confidential details for good.", tools: ["organize-pdf-pages", "stamp-pdf", "redact-pdf"] },
];

const FAQS = [
  { q: "Which tools work today?", a: `${LIVE_TOOLS.map(({ name }) => name).join(", ")}. The others are listed so you can see where the product is going, and each one is marked “Soon” until it really works.` },
  { q: "Are there file limits?", a: `Up to ${formatBytes(LIMITS.totalBytes)} at a time, and each tool lists its own limits. Tools that run in your browser can be used as often as you like.` },
  { q: "Is my document private?", a: toolBySlug("compress-pdf")?.live
      ? "Most tools never upload your file. A few jobs, such as compressing, reading scans or converting to and from Word, need our server. Those pages say so before you add a file, and we delete it as soon as you have the result."
      : "Yes. Every tool that works today runs in your browser, so your file is never uploaded." },
  { q: "How is my file processed?", a: "In most tools your browser reads the file, does the work on your device, and checks the result before offering the download. Each tool's page says where the work happens." },
  { q: "How good will PDF to Word and Excel be?", a: toolBySlug("pdf-to-word")?.live
      ? "Text, headings, lists, tables, links and pictures become real Word or Excel content, and you can compare each Word page with your PDF before you download it. Scans have their own two tools, and complicated layouts need checking."
      : "Those two need our server, which isn't switched on yet. Their pages will say what they keep and what they don't." },
  { q: "What are AI credits?", a: "They'll measure use of the planned AI tools, because each request has a real cost. There are no credits to buy yet." },
  { q: "Can I subscribe?", a: "Not yet. Paid plans will open once the tools they include are ready. Nothing on this site takes a payment today." },
  { q: "Do I need an account?", a: "No. Accounts will arrive with saved files and history, and are planned as an option rather than a requirement for basic tools." },
];

export default function Home() {
  return (
    <>
      <section className="border-b border-line bg-[radial-gradient(var(--color-line)_1px,transparent_1px)] [background-size:22px_22px]">
        <div className="container-page grid items-center gap-10 py-14 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:py-24">
          <div className="grid gap-6">
            <h1 className="text-4xl leading-[1.08] sm:text-5xl lg:text-[3.4rem]">{TAGLINE}</h1>
            <p className="max-w-xl text-lg text-pretty text-muted">Merge, split, edit, fill in and protect your PDFs, right in your browser. It&apos;s free, and you don&apos;t need an account.</p>
            <Link href="/tools" className={`${buttonClass({ variant: "secondary", size: "lg" })} justify-self-start`}>
              See all tools
            </Link>
            <p className="text-sm text-muted">{LIVE_TOOLS.length} tools are ready to use. The others are being built and are marked “Soon”.</p>
          </div>
          <HeroDropzone />
        </div>
      </section>

      <Section id="popular" title="Popular tools">
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {pick(POPULAR).filter((tool) => tool.live).slice(0, 8).map((tool) => (
            <li key={tool.slug}>
              <ToolCard tool={tool} />
            </li>
          ))}
        </ul>
      </Section>

      <Section id="assistant" title="AI document assistant" intro="We're planning AI tools that answer from your file and show the page they used. If the answer isn't there, they'll say so.">
        <div className="grid items-start gap-10 lg:grid-cols-2">
          <AiPreview />
          <ul className="divide-y divide-line">
            {toolsIn("ai-pdf-tools").slice(0, 5).map((tool) => (
              <li key={tool.slug} className="flex items-center gap-4 py-4 first:pt-0">
                <tool.icon className="size-5 shrink-0 text-accent-600" aria-hidden />
                <span className="grid flex-1">
                  <Link href={`/tools/${tool.slug}`} prefetch={false} className="font-medium hover:text-brand-700 hover:underline">
                    {tool.name}
                  </Link>
                  <span className="text-sm text-muted">{tool.description}</span>
                </span>
                <StatusBadge live={!!tool.live} />
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <Section id="all-tools" title="Find the tool you need" intro="Search by name or by what you want to do.">
        <ToolDirectory initialCategory="organize-pdf" />
      </Section>

      <Section id="how" title="How it works">
        <ol className="grid gap-8 md:grid-cols-3">
          {STEPS.map(({ title, text }, index) => (
            <li key={title} className="grid content-start gap-2 border-t-2 border-brand-600 pt-4">
              <span className="text-sm font-semibold text-brand-600">Step {index + 1}</span>
              <h3 className="text-lg">{title}</h3>
              <p className="text-pretty text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </Section>

      <Section id="why" title="Why choose us">
        <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
          {REASONS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="grid content-start gap-2">
              <Icon className="size-6 text-brand-600" aria-hidden />
              <h3 className="text-base">{title}</h3>
              <p className="text-sm text-pretty text-muted">{text}</p>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="use-cases" title="Made for the documents you deal with">
        <Tabs
          label="Who it's for"
          tabs={USE_CASES.map(({ name, text, tools }) => ({
            name,
            content: (
              <div className="grid gap-6">
                <p className="max-w-2xl text-lg text-pretty">{text}</p>
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {pick(tools).map((tool) => (
                    <li key={tool.slug}>
                      <ToolCard tool={tool} />
                    </li>
                  ))}
                </ul>
              </div>
            ),
          }))}
        />
      </Section>

      <Section id="pricing" title="Pricing" intro="Everything that works today is free. Paid plans will open when the tools in them are ready.">
        <div className="grid gap-4 md:grid-cols-3">
          {PLANS.map((plan) => (
            <PricingCard key={plan.name} plan={plan} />
          ))}
        </div>
      </Section>

      <Section id="faq" title="Questions and answers">
        <Faqs items={FAQS} />
      </Section>
    </>
  );
}
