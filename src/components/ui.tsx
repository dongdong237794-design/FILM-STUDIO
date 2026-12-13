import { useEffect, type ReactNode } from "react";

export function Toggle({
  label,
  hint,
  checked,
  onChange,
  tone = "light",
  testId,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  tone?: "light" | "dark";
  testId?: string;
}) {
  const dark = tone === "dark";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      data-testid={testId}
      className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition ${
        dark ? "bg-paper/5 hover:bg-paper/10" : "bg-paper/70 hover:bg-paper"
      }`}
    >
      <span className="min-w-0">
        <span className={`block text-sm font-semibold ${dark ? "text-cream" : "text-espresso"}`}>{label}</span>
        {hint && <span className={`thai block text-[11px] leading-snug ${dark ? "text-sand" : "text-umber"}`}>{hint}</span>}
      </span>
      <span
        className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${
          checked ? "bg-amber" : dark ? "bg-brown" : "bg-sand"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
            checked ? "translate-x-[18px]" : "translate-x-0.5"
          }`}
        />
      </span>
    </button>
  );
}

export function Sheet({ open, onClose, title, children, tone = "light" }: { open: boolean; onClose: () => void; title: string; children: ReactNode; tone?: "light" | "dark" }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="ปิด" className="absolute inset-0 animate-fade bg-night/50" onClick={onClose} />
      <div
        data-tone={tone}
        className="sk-panel relative max-h-[82dvh] w-full max-w-[560px] animate-rise overflow-y-auto rounded-t-2xl px-[max(16px,env(safe-area-inset-left))] pb-[calc(16px+env(safe-area-inset-bottom))] pt-3 shadow-2xl"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-sand" />
        <h2 className="engraved mb-3 text-[11px] font-semibold text-umber">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function Confirm({
  open,
  title,
  body,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-6" role="alertdialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 animate-fade bg-night/60" onClick={onCancel} />
      <div className="sk-panel relative w-full max-w-xs animate-rise rounded-xl border p-5 text-espresso shadow-2xl" style={{ borderColor: "var(--sk-line)" }}>
        <h2 className="thai text-base font-semibold">{title}</h2>
        <p className="thai mt-1.5 text-sm leading-relaxed text-brown">{body}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="thai rounded-lg px-4 py-2 text-sm font-medium text-brown hover:bg-beige">
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={onConfirm}
            data-testid="confirm-yes"
            className="thai rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-white hover:brightness-110"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Toast({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(104px+env(safe-area-inset-top))] z-[60] flex justify-center px-4">
      <div role="status" className="sk-toast thai animate-rise max-w-[92vw] rounded-2xl px-4 py-2 text-center text-sm leading-snug" data-testid="toast">
        {message}
      </div>
    </div>
  );
}
