"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

// Simple yes/no confirmation, same look as ReasonPrompt but without a text box.
export default function ConfirmPrompt({
  title,
  body,
  confirmLabel = "Confirm",
  onCancel,
  onConfirm,
}: {
  title: string;
  body?: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}) {
  const [saving, setSaving] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onCancel();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel, saving]);

  if (!mounted) return null;

  async function submit() {
    if (saving) return;
    setSaving(true);
    await onConfirm();
    setSaving(false);
  }

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
        onClick={() => !saving && onCancel()}
      />
      <div
        className="relative w-full max-w-[420px] rounded-2xl bg-white p-6"
        style={{ boxShadow: "0 24px 64px -12px rgba(15,11,26,0.35)" }}
      >
        <h3 className="text-[17px] font-semibold text-[var(--ink)] leading-snug">{title}</h3>
        {body && <p className="text-[12px] text-[var(--muted)] mt-1.5">{body}</p>}
        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            onClick={onCancel}
            disabled={saving}
            className="rounded-lg px-3.5 py-2 text-[13px] font-medium text-[var(--muted)] hover:text-[var(--ink)] disabled:opacity-50"
          >
            Back
          </button>
          <button
            onClick={submit}
            disabled={saving}
            className="rounded-lg px-4 py-2 text-[13px] font-medium text-white disabled:opacity-40"
            style={{ background: "var(--violet)" }}
          >
            {saving ? "Saving…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
