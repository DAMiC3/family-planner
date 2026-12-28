"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "@/components/toast";
import { errorMessage } from "@/lib/form";

type Flash = { kind: "ok" | "error"; text: string } | null;

/** Briefly show ✓ / ✕ with a word in a button after it runs. */
function useFlash() {
  const [flash, setFlash] = useState<Flash>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const show = (f: NonNullable<Flash>) => {
    if (timer.current) clearTimeout(timer.current);
    setFlash(f);
    timer.current = setTimeout(() => setFlash(null), 1800);
  };
  return [flash, show] as const;
}

const short = (s: string) => (s.length > 28 ? "Didn't work" : s);

type Props = {
  onSubmit: (form: FormData) => Promise<void>;
  children: ReactNode;
  submitLabel: string;
  className?: string;
  resetOnSuccess?: boolean;
  /** Shown in the button and as a message when it works (default "Saved"). */
  successMessage?: string;
};

/** A form that runs an async handler: ✓ + message when it works, ✕ + the reason (kept under the button) when not. */
export function ActionForm({ onSubmit, children, submitLabel, className, resetOnSuccess = true, successMessage = "Saved" }: Props) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, showFlash] = useFlash();
  const ref = useRef<HTMLFormElement>(null);

  async function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await onSubmit(new FormData(e.currentTarget));
      if (resetOnSuccess) ref.current?.reset();
      showFlash({ kind: "ok", text: successMessage });
      toast(successMessage);
    } catch (err) {
      const msg = errorMessage(err);
      setError(msg);
      showFlash({ kind: "error", text: short(msg) });
      toast(msg, "error");
    } finally {
      setPending(false);
    }
  }

  return (
    <form ref={ref} onSubmit={handle} className={className ?? "flex flex-col gap-3"}>
      {children}
      <div className="flex flex-col gap-1.5">
        <Button type="submit" disabled={pending} flash={flash} className="self-start">
          {pending ? "Saving…" : submitLabel}
        </Button>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}

export function Button({
  variant = "primary",
  className,
  flash,
  children,
  ...props
}: React.ComponentProps<"button"> & { variant?: "primary" | "ghost" | "danger"; flash?: Flash }) {
  const styles = flash
    ? flash.kind === "ok"
      ? "bg-emerald-600 text-white"
      : "bg-red-600 text-white"
    : {
        primary: "bg-brand-600 text-white hover:bg-brand-500 active:scale-[0.98]",
        ghost: "text-ink underline-offset-2 hover:bg-zinc-100",
        danger: "text-red-600 hover:bg-red-50",
      }[variant];
  return (
    <button
      type="button"
      {...props}
      className={`rounded-xl ${/\bp[xy]?-/.test(className ?? "") ? "" : "px-5 py-3"} text-[15px] font-semibold transition disabled:opacity-60 ${styles} ${className ?? ""}`}
    >
      {flash ? (
        <span className="toast-in inline-flex items-center gap-1.5">
          <span aria-hidden>{flash.kind === "ok" ? "✓" : "✕"}</span>
          {flash.text}
        </span>
      ) : (
        children
      )}
    </button>
  );
}

/** A normal button that runs an async action and flashes ✓ / ✕ in itself (plus a message). */
export function RunButton({
  run,
  success = "Saved",
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, "onClick" | "flash"> & { run: () => Promise<void>; success?: string }) {
  const [pending, setPending] = useState(false);
  const [flash, showFlash] = useFlash();
  return (
    <Button
      {...props}
      flash={flash}
      disabled={pending || props.disabled}
      onClick={async () => {
        setPending(true);
        try {
          await run();
          showFlash({ kind: "ok", text: success });
          toast(success);
        } catch (e) {
          const msg = errorMessage(e);
          showFlash({ kind: "error", text: short(msg) });
          toast(msg, "error");
        } finally {
          setPending(false);
        }
      }}
    >
      {children}
    </Button>
  );
}

/** Small icon-style button that runs an async action (toggle / delete) and confirms with a message. */
export function ActButton({
  run,
  label,
  children,
  className,
  disabled,
  success = "Saved",
}: {
  /** Return false when nothing happened (e.g. the person cancelled a confirm) — no message then. */
  run: () => Promise<void | boolean>;
  label: string;
  children: ReactNode;
  className?: string;
  /** e.g. a parent's house rule is pausing this right now */
  disabled?: boolean;
  /** Message when it works, e.g. "Removed". */
  success?: string;
}) {
  const [pending, setPending] = useState(false);
  const [flash, showFlash] = useFlash();
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={pending || disabled}
      className={`tap disabled:opacity-50 ${className ?? ""}`}
      onClick={async () => {
        setPending(true);
        try {
          if ((await run()) === false) return;
          showFlash({ kind: "ok", text: success });
          toast(success);
        } catch (e) {
          showFlash({ kind: "error", text: "" });
          toast(errorMessage(e), "error");
        } finally {
          setPending(false);
        }
      }}
    >
      {flash ? <span className={flash.kind === "ok" ? "text-emerald-600" : "text-red-600"}>{flash.kind === "ok" ? "✓" : "✕"}</span> : children}
    </button>
  );
}
