"use client";
import { useEffect } from "react";
import { Notice } from "./ui/notice";

declare global {
  var startedUp: (() => void) | undefined;
}

// Buttons can be seen before the code behind them has loaded. Until then this keeps the last one that was pressed, and it
// reloads the page once if some of the code doesn't arrive. Written for old browsers, because those need the message most.
const WAIT = `(function () {
  var waiting = true, pressed;
  function press(event) { pressed = event.target.closest("button"); }
  function stuck() { if (waiting) document.getElementById("stuck").hidden = false; }
  addEventListener("click", press, true);
  addEventListener("error", function (event) {
    if (!waiting || event.target.tagName !== "SCRIPT") return;
    if (sessionStorage.getItem("reloaded")) return stuck();
    sessionStorage.setItem("reloaded", "yes");
    location.reload();
  }, true);
  addEventListener("load", function () { setTimeout(stuck, 10000); });
  startedUp = function () {
    if (!waiting) return;
    waiting = false;
    removeEventListener("click", press, true);
    document.getElementById("stuck").hidden = true;
    if (pressed && pressed.isConnected) pressed.click();
    sessionStorage.removeItem("reloaded");
  };
})()`;

/** Goes in <head>, before the site's own scripts. */
export const WaitForCode = () => <script dangerouslySetInnerHTML={{ __html: WAIT }} />;

export function StartUp() {
  useEffect(() => globalThis.startedUp?.(), []);
  return (
    <div id="stuck" hidden className="container-page pt-4">
      <Notice tone="error">
        A part of this page didn&apos;t load, so its buttons don&apos;t work. Check your connection and{" "}
        <a href="" className="font-medium underline">
          reload the page
        </a>
        . If that doesn&apos;t help, update your browser or try another one.
      </Notice>
    </div>
  );
}
