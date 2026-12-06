"use client";

import { useEffect } from "react";

const ALLOWED_KEYS = new Set([
  "Tab",
  "Escape",
  "Enter",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);

function isTimeInput(target: EventTarget | null): target is HTMLInputElement {
  return target instanceof HTMLInputElement && target.type === "time";
}

/**
 * Every time field is picker-only. Typing and pasting are ignored. On desktop
 * the clock icon is the only native hit target, so a click anywhere on the
 * field opens the same picker. The icon stays in its normal place; stretching
 * it across the control pins a tiny clock on top of the hour.
 */
export function TimeInputBehavior() {
  useEffect(() => {
    const desktopPointer = window.matchMedia("(hover: hover) and (pointer: fine)");

    function blockTyping(event: KeyboardEvent) {
      if (!isTimeInput(event.target) || event.target.disabled) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (ALLOWED_KEYS.has(event.key)) return;
      event.preventDefault();
    }

    function blockPaste(event: ClipboardEvent) {
      if (!isTimeInput(event.target) || event.target.disabled) return;
      event.preventDefault();
    }

    function openPicker(event: PointerEvent) {
      if (!desktopPointer.matches) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const target = event.target;
      if (!isTimeInput(target) || target.disabled || target.readOnly) return;
      if (typeof target.showPicker !== "function") return;
      // The clock icon already opens the picker. Opening it again closes it.
      const rect = target.getBoundingClientRect();
      if (event.clientX >= rect.right - 32) return;
      try {
        target.showPicker();
      } catch {
        // Already open, or this browser only allows the native icon.
      }
    }

    document.addEventListener("keydown", blockTyping, true);
    document.addEventListener("paste", blockPaste, true);
    document.addEventListener("pointerdown", openPicker);
    return () => {
      document.removeEventListener("keydown", blockTyping, true);
      document.removeEventListener("paste", blockPaste, true);
      document.removeEventListener("pointerdown", openPicker);
    };
  }, []);

  return (
    <style>{`
      /* Tailwind's preflight sizes these with 1lh and inline-flex. On a phone
         that paints the segments outside the box, so date / time fields in a
         narrow card overlap. Desktop keeps the native clock icon. */
      @media (hover: none) and (pointer: coarse) {
        input[type="date"],
        input[type="time"],
        input[type="datetime-local"] {
          display: block;
          width: 100%;
          max-width: 100%;
          min-width: 0;
          -webkit-appearance: none;
          appearance: none;
        }

        input[type="date"]::-webkit-date-and-time-value,
        input[type="time"]::-webkit-date-and-time-value,
        input[type="datetime-local"]::-webkit-date-and-time-value {
          margin: 0;
          min-height: 1.5em;
          text-align: start;
        }

        input[type="date"]::-webkit-datetime-edit,
        input[type="time"]::-webkit-datetime-edit,
        input[type="datetime-local"]::-webkit-datetime-edit,
        input[type="date"]::-webkit-datetime-edit-fields-wrapper,
        input[type="time"]::-webkit-datetime-edit-fields-wrapper,
        input[type="datetime-local"]::-webkit-datetime-edit-fields-wrapper {
          display: inline-block;
          min-width: 0;
          max-width: 100%;
          padding: 0;
          overflow: hidden;
        }
      }

      @media (hover: hover) and (pointer: fine) {
        input[type="time"]:not(:disabled) {
          cursor: pointer;
        }

        input[type="time"]::-webkit-calendar-picker-indicator {
          cursor: pointer;
        }

        input[type="time"]::-webkit-datetime-edit {
          pointer-events: none;
        }

        input[type="time"]::-webkit-datetime-edit-fields-wrapper {
          pointer-events: none;
        }

        input[type="time"]::-webkit-datetime-edit-hour-field {
          pointer-events: none;
        }

        input[type="time"]::-webkit-datetime-edit-minute-field {
          pointer-events: none;
        }

        input[type="time"]::-webkit-datetime-edit-ampm-field {
          pointer-events: none;
        }
      }
    `}</style>
  );
}
