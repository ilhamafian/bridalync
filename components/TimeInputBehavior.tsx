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
 * Every time field is picker-only. On desktop the native clock icon is the
 * only hit target, so that target is stretched over the whole control.
 * Typing and pasting are ignored.
 */
export function TimeInputBehavior() {
  useEffect(() => {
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

    document.addEventListener("keydown", blockTyping, true);
    document.addEventListener("paste", blockPaste, true);
    return () => {
      document.removeEventListener("keydown", blockTyping, true);
      document.removeEventListener("paste", blockPaste, true);
    };
  }, []);

  return (
    <style>{`
      @media (hover: hover) and (pointer: fine) {
        input[type="time"]:not(:disabled) {
          position: relative;
          cursor: pointer;
        }

        input[type="time"]::-webkit-calendar-picker-indicator {
          position: absolute;
          inset: 0;
          width: auto;
          height: auto;
          margin: 0;
          padding: 0;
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
