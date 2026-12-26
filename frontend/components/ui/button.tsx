import type { ComponentProps } from "react";

const VARIANTS = {
  primary: "bg-brand-600 text-white hover:bg-brand-700",
  secondary: "border border-line-strong bg-surface text-ink hover:border-brand-600 hover:text-brand-700",
  ghost: "text-muted hover:bg-brand-50 hover:text-brand-700",
  danger: "bg-danger-700 text-white hover:brightness-90",
};
const SIZES = {
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-6 text-base",
  icon: "size-10 text-sm",
};

type Style = { variant?: keyof typeof VARIANTS; size?: keyof typeof SIZES };

/** The same look for links: <Link className={buttonClass()}>. */
export function buttonClass({ variant = "primary", size = "md" }: Style = {}) {
  return `inline-flex shrink-0 items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap transition-[transform,background-color,border-color,color] duration-150 ease-out active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45 ${VARIANTS[variant]} ${SIZES[size]}`;
}

export function Button({ variant, size, className = "", ...props }: ComponentProps<"button"> & Style) {
  return <button type="button" className={`${buttonClass({ variant, size })} ${className}`} {...props} />;
}
