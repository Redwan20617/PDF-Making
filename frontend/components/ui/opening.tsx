"use client";
import { LoaderCircle } from "lucide-react";
import { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

/** Inside a link: shows its icon, and a turning circle from the click until the next page is there. */
export const Opening = ({ children }: { children: ReactNode }) =>
  useLinkStatus().pending ? <LoaderCircle className="size-5 animate-spin [animation-duration:700ms]" role="status" aria-label="Opening" /> : children;
