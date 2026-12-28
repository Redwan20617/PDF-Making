import { FileType, HardDrive, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Faqs, PageHeading } from "@/components/section";
import { AttachmentViewer, AttachTool, RemoveAttachmentsTool } from "@/components/tools/attachment-tools";
import { AccessibilityTool, DirectionTool, FontsTool } from "@/components/tools/check-tools";
import { BijoyTool } from "@/components/tools/bijoy-tool";
import { BrowserOfficeTool } from "@/components/tools/browser-office-tool";
import { CompareTool } from "@/components/tools/compare-tool";
import { ComposeTool } from "@/components/tools/compose-tool";
import { CompressTool } from "@/components/tools/compress-tool";
import { CropTool } from "@/components/tools/crop-tool";
import { EditorTool, SignTool } from "@/components/tools/editor-tool";
import { ExtractImagesTool, ExtractLinksTool } from "@/components/tools/extract-tools";
import { FlattenTool } from "@/components/tools/flatten-tool";
import { CreateFormTool, FillFormTool } from "@/components/tools/form-tools";
import { GrayscaleTool } from "@/components/tools/grayscale-tool";
import { HeaderFooterTool } from "@/components/tools/header-footer-tool";
import { HtmlTool } from "@/components/tools/html-tool";
import { ImagesToPdfTool } from "@/components/tools/images-to-pdf-tool";
import { RepairTool, WebTool } from "@/components/tools/repair-tools";
import { RedactTool } from "@/components/tools/redact-tool";
import { LinksTool } from "@/components/tools/links-tool";
import { MergeTool } from "@/components/tools/merge-tool";
import { MetadataTool, PermissionsTool, RemoveMetadataTool } from "@/components/tools/metadata-tools";
import { OcrTool } from "@/components/tools/ocr-tool";
import { OfficeToPdfTool } from "@/components/tools/office-to-pdf-tool";
import { OrganizeTool } from "@/components/tools/organize-tool";
import { PageNumbersTool } from "@/components/tools/page-numbers-tool";
import { PageSizeTool } from "@/components/tools/page-size-tool";
import { PdfToImagesTool } from "@/components/tools/pdf-to-images-tool";
import { PdfToOfficeTool } from "@/components/tools/pdf-to-office-tool";
import { PdfToTextTool } from "@/components/tools/pdf-to-text-tool";
import { ExtractTool, RemoveTool } from "@/components/tools/pick-pages-tool";
import { ProtectTool, UnlockTool } from "@/components/tools/security-tools";
import { ScanToOfficeTool } from "@/components/tools/scan-to-office-tool";
import { SignaturesTool } from "@/components/tools/signatures-tool";
import { SplitTool } from "@/components/tools/split-tool";
import { StampTool } from "@/components/tools/stamp-tool";
import { ExtractTablesTool, PdfToCsvTool, PdfToEpubTool, PdfToHtmlTool, PdfToJsonTool, PdfToMarkdownTool } from "@/components/tools/structure-tools";
import { WatermarkTool } from "@/components/tools/watermark-tool";
import { StatusBadge } from "@/components/ui/badge";
import { Breadcrumbs, type Crumb } from "@/components/ui/breadcrumbs";
import { buttonClass } from "@/components/ui/button";
import { ToolCard } from "@/components/ui/tool-card";
import { BRAND, SITE_URL } from "@/lib/site";
import { CATEGORIES, categoryBySlug, toolBySlug, TOOLS, toolsIn, type Category, type Tool } from "@/lib/tools";

/** The working part of each live tool. Its text is in lib/live-tools.ts. */
const WORKSPACES: Record<string, ReactNode> = {
  "merge-pdf": <MergeTool />,
  "repair-pdf": <RepairTool />,
  "html-to-pdf": <HtmlTool />,
  "text-to-pdf": <ComposeTool kind="text" />,
  "markdown-to-pdf": <ComposeTool kind="markdown" />,
  "compare-pdf": <CompareTool />,
  "validate-pdf-signatures": <SignaturesTool />,
  "optimize-pdf-for-web": <WebTool />,
  "add-pages-to-pdf": <MergeTool pagesFirst />,
  "split-pdf": <SplitTool />,
  "extract-pdf-pages": <ExtractTool />,
  "remove-pdf-pages": <RemoveTool />,
  "organize-pdf-pages": <OrganizeTool suffix="organized" />,
  "reorder-pdf-pages": <OrganizeTool suffix="reordered" />,
  "rotate-pdf": <OrganizeTool suffix="rotated" allSelected />,
  "duplicate-pdf-pages": <OrganizeTool suffix="organized" />,
  "insert-blank-pages": <OrganizeTool suffix="organized" />,
  "reverse-pdf": <OrganizeTool suffix="reversed" reversed />,
  "jpg-to-pdf": <ImagesToPdfTool />,
  "png-to-pdf": <ImagesToPdfTool />,
  "pdf-to-jpg": <PdfToImagesTool format="jpg" />,
  "pdf-to-png": <PdfToImagesTool format="png" />,
  "compress-pdf": <CompressTool />,
  "word-to-pdf": process.env.SERVER_TOOLS ? <OfficeToPdfTool tool="word-to-pdf" /> : <BrowserOfficeTool app="Word" />,
  "excel-to-pdf": process.env.SERVER_TOOLS ? <OfficeToPdfTool tool="excel-to-pdf" /> : <BrowserOfficeTool app="Excel" />,
  "powerpoint-to-pdf": process.env.SERVER_TOOLS ? <OfficeToPdfTool tool="powerpoint-to-pdf" /> : <BrowserOfficeTool app="PowerPoint" />,
  "pdf-to-word": <PdfToOfficeTool tool="pdf-to-word" />,
  "pdf-to-excel": <PdfToOfficeTool tool="pdf-to-excel" />,
  "pdf-to-powerpoint": <PdfToOfficeTool tool="pdf-to-powerpoint" />,
  "pdf-to-text": <PdfToTextTool />,
  "ocr-pdf": <OcrTool />,
  "bangla-ocr": <OcrTool />,
  "image-to-text": <OcrTool textOnly />,
  "bijoy-to-unicode": <BijoyTool />,
  "scanned-pdf-to-word": <ScanToOfficeTool tool="scanned-pdf-to-word" />,
  "scanned-pdf-to-excel": <ScanToOfficeTool tool="scanned-pdf-to-excel" />,
  "pdf-editor": <EditorTool />,
  "annotate-pdf": <EditorTool annotating />,
  "create-pdf-form": <CreateFormTool />,
  "fill-pdf-form": <FillFormTool />,
  "detect-form-fields": <CreateFormTool finding />,
  "watermark-pdf": <WatermarkTool />,
  "stamp-pdf": <StampTool />,
  "pdf-header-footer": <HeaderFooterTool />,
  "add-page-numbers": <PageNumbersTool />,
  "crop-pdf": <CropTool />,
  "change-pdf-page-size": <PageSizeTool />,
  "grayscale-pdf": <GrayscaleTool />,
  "pdf-links-and-bookmarks": <LinksTool />,
  "redact-pdf": <RedactTool />,
  "attach-files-to-pdf": <AttachTool />,
  "remove-pdf-attachments": <RemoveAttachmentsTool />,
  "pdf-attachment-viewer": <AttachmentViewer />,
  "protect-pdf": <ProtectTool />,
  "unlock-pdf": <UnlockTool />,
  "pdf-metadata-viewer": <MetadataTool />,
  "remove-pdf-metadata": <RemoveMetadataTool />,
  "pdf-permissions": <PermissionsTool />,
  "sign-pdf": <SignTool />,
  "flatten-pdf": <FlattenTool />,
  "extract-pdf-images": <ExtractImagesTool />,
  "extract-pdf-links": <ExtractLinksTool />,
  "detect-page-orientation": <DirectionTool />,
  "pdf-font-inspector": <FontsTool />,
  "pdf-accessibility-checker": <AccessibilityTool />,
  "pdf-to-markdown": <PdfToMarkdownTool />,
  "pdf-to-html": <PdfToHtmlTool />,
  "pdf-to-epub": <PdfToEpubTool />,
  "pdf-to-json": <PdfToJsonTool />,
  "pdf-to-csv": <PdfToCsvTool />,
  "extract-pdf-tables": <ExtractTablesTool />,
};

export const dynamicParams = false;
export const generateStaticParams = () => [...TOOLS, ...CATEGORIES].map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: PageProps<"/tools/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const tool = toolBySlug(slug);
  const category = categoryBySlug(slug);
  // Pages without a working tool stay out of search results until there is something to use.
  const useful = tool ? !!tool.live : toolsIn(slug).some((item) => item.live);
  return {
    title: tool?.live?.title ?? tool?.name ?? category?.name,
    description: tool?.description ?? category?.description,
    alternates: { canonical: `/tools/${slug}` },
    robots: useful ? undefined : { index: false },
  };
}

export default async function Page({ params }: PageProps<"/tools/[slug]">) {
  const { slug } = await params;
  const tool = toolBySlug(slug);
  if (tool) return <ToolPage tool={tool} />;
  const category = categoryBySlug(slug);
  if (category) return <CategoryPage category={category} />;
  notFound();
}

function CategoryPage({ category }: { category: Category }) {
  return (
    <div className="container-page grid gap-8 pt-8">
      <Breadcrumbs crumbs={[{ name: "Tools", href: "/tools" }, { name: category.name, href: `/tools/${category.slug}` }]} />
      <PageHeading title={category.name}>{category.description}</PageHeading>
      <CardGrid tools={toolsIn(category.slug)} />
    </div>
  );
}

function ToolPage({ tool }: { tool: Tool }) {
  const category = categoryBySlug(tool.category)!;
  const crumbs: Crumb[] = [
    { name: "Tools", href: "/tools" },
    { name: category.name, href: `/tools/${category.slug}` },
    { name: tool.name, href: `/tools/${tool.slug}` },
  ];
  const { live } = tool;
  const related = live ? live.related.map((slug) => toolBySlug(slug)!) : toolsIn(tool.category).filter((other) => other !== tool).slice(0, 3);

  return (
    <div className="container-page grid gap-8 pt-8">
      <Breadcrumbs crumbs={crumbs} />
      <PageHeading title={tool.name}>{tool.description}</PageHeading>

      {live ? (
        <>
          {WORKSPACES[tool.slug]}
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            {[
              { icon: FileType, term: "File type", text: live.formats },
              { icon: HardDrive, term: "Limit", text: live.limit },
              { icon: ShieldCheck, term: "Privacy", text: live.privacy },
            ].map(({ icon: Icon, term, text }) => (
              <div key={term} className="flex gap-3">
                <Icon className="mt-0.5 size-5 shrink-0 text-brand-600" aria-hidden />
                <div>
                  <dt className="font-medium">{term}</dt>
                  <dd className="text-muted">{text}</dd>
                </div>
              </div>
            ))}
          </dl>
          <section className="grid gap-5 pt-10">
            <h2 className="text-2xl">How to use {tool.name}</h2>
            <ol className="grid gap-6 md:grid-cols-3">
              {live.steps.map((step, index) => (
                <li key={step} className="border-t-2 border-brand-600 pt-3">
                  <span className="text-sm font-semibold text-brand-600">Step {index + 1}</span>
                  <p className="mt-1 text-pretty">{step}</p>
                </li>
              ))}
            </ol>
          </section>
          <section className="grid gap-5 pt-10">
            <h2 className="text-2xl">Questions about {tool.name}</h2>
            <Faqs items={live.faqs} />
          </section>
          <JsonLd
            data={[
              {
                "@type": "WebApplication",
                name: `${tool.name} by ${BRAND}`,
                description: tool.description,
                url: `${SITE_URL}/tools/${tool.slug}`,
                applicationCategory: "UtilitiesApplication",
                operatingSystem: "Any",
                offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
              },
              {
                "@type": "BreadcrumbList",
                itemListElement: crumbs.map((crumb, index) => ({ "@type": "ListItem", position: index + 1, name: crumb.name, item: `${SITE_URL}${crumb.href}` })),
              },
            ]}
          />
        </>
      ) : (
        <div className="grid justify-items-start gap-4 rounded-card border border-line bg-surface p-6 shadow-card sm:p-10">
          <StatusBadge live={false} />
          <p className="text-xl font-semibold tracking-tight">{tool.name} isn&apos;t ready yet</p>
          <p className="max-w-xl text-pretty text-muted">
            We&apos;re building this tool and will open it here once it works properly and has been tested.
          </p>
          <Link href="/tools" className={buttonClass({ variant: "secondary" })}>
            See the tools that work today
          </Link>
        </div>
      )}

      <section className="grid gap-5 pt-10">
        <h2 className="text-2xl">Related tools</h2>
        <CardGrid tools={related} />
      </section>
    </div>
  );
}

const CardGrid = ({ tools }: { tools: Tool[] }) => (
  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
    {tools.map((tool) => (
      <li key={tool.slug}>
        <ToolCard tool={tool} />
      </li>
    ))}
  </ul>
);

const JsonLd = ({ data }: { data: object[] }) => (
  <script
    type="application/ld+json"
    dangerouslySetInnerHTML={{ __html: JSON.stringify({ "@context": "https://schema.org", "@graph": data }).replace(/</g, "\\u003c") }}
  />
);
