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
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 max-sm:[body:has([role=application])_&]:bottom-36 grid gap-2 sm:left-auto sm:w-96">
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
