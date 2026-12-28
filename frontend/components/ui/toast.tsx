"use client";
import { X } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Notice, type Tone } from "./notice";

type Toast = { id: number; tone: Tone; message: string };
let toasts: Toast[] = [];
let nextId = 0;
const listeners = new Set<() => void>();
const NONE: Toast[] = [];

function update(next: Toast[]) {
  toasts = next;
  listeners.forEach((listener) => listener());
}
const dismiss = (id: number) => update(toasts.filter((toast) => toast.id !== id));

/** Call from any client code. <Toaster /> in the root layout shows it. */
export function toast(message: string, tone: Tone = "info") {
  const id = nextId++;
  update([...toasts.slice(-2), { id, tone, message }]);
  setTimeout(() => dismiss(id), 6000);
}

export function Toaster() {
  const items = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => toasts,
    () => NONE,
  );
  // Never over the buttons that a tool has at the bottom. An editor has them at the top as well, so there it goes just above the lowest.
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-4 top-20 z-50 grid gap-2 sm:left-auto sm:w-96 [body:has([role=application])_&]:top-auto [body:has([role=application])_&]:bottom-42 sm:[body:has([role=application])_&]:bottom-20">
      {items.map(({ id, tone, message }) => (
        <div key={id} className="enter pointer-events-auto relative rounded-control shadow-raised [&>div]:pr-12">
          <Notice tone={tone}>{message}</Notice>
          <button onClick={() => dismiss(id)} aria-label="Dismiss" className="absolute top-1 right-1 grid size-9 place-items-center rounded-control">
            <X className="size-4" aria-hidden />
          </button>
        </div>
      ))}
    </div>
  );
}
