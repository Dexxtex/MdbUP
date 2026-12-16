import {
  cloneElement,
  forwardRef,
  isValidElement,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { cn } from "../../lib/cn";
import { IconSpinner, IconX } from "./icons";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost" | "success";
type ButtonSize = "sm" | "md";

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    "cta-blue border border-transparent shadow-[0_10px_30px_-16px_rgb(37_99_235/0.9)] disabled:cursor-not-allowed disabled:opacity-50",
  success:
    "cta-sync border border-transparent shadow-[0_10px_30px_-16px_rgb(16_185_129/0.9)] disabled:cursor-not-allowed disabled:opacity-60",
  secondary:
    "border border-line-control bg-surface-elevated text-ink hover:border-line-strong hover:bg-surface-muted disabled:text-ink-faint disabled:cursor-not-allowed",
  danger:
    "border border-transparent bg-danger-strong text-white hover:bg-danger-strong/90 disabled:opacity-50 disabled:cursor-not-allowed",
  ghost: "text-ink-muted hover:bg-surface-muted hover:text-ink",
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3 text-xs",
  md: "min-h-10 px-4 text-sm",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  busy?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = "primary",
      size = "md",
      busy = false,
      className,
      children,
      disabled,
      ...rest
    },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={rest.type ?? "button"}
        aria-busy={busy || undefined}
        disabled={disabled || busy}
        className={cn(
          "inline-flex items-center justify-center gap-2 rounded-lg font-semibold tracking-tight transition-[filter,background-color,border-color,color]",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-page",
          "disabled:cursor-not-allowed",
          buttonSizes[size],
          buttonVariants[variant],
          className,
        )}
        {...rest}
      >
        {busy ? <IconSpinner width={14} height={14} /> : null}
        {children}
      </button>
    );
  },
);

const controlClasses =
  "min-h-10 w-full rounded-lg border border-line-control bg-surface-inset px-3 py-2 text-sm text-ink placeholder:text-ink-faint " +
  "focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 " +
  "disabled:cursor-not-allowed disabled:bg-surface-muted disabled:text-ink-faint aria-[invalid=true]:border-danger";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...rest }, ref) {
    return <input ref={ref} className={cn(controlClasses, className)} {...rest} />;
  },
);

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, children, ...rest }, ref) {
    return (
      <select ref={ref} className={cn(controlClasses, "pr-8", className)} {...rest}>
        {children}
      </select>
    );
  },
);

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn(controlClasses, "min-h-20", className)} {...rest} />;
});

export interface CheckboxProps extends InputHTMLAttributes<HTMLInputElement> {
  label: ReactNode;
}

export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  function Checkbox({ label, className, id, ...rest }, ref) {
    return (
      <div className="flex items-start gap-3">
        <input
          ref={ref}
          id={id}
          type="checkbox"
          className={cn(
            "mt-0.5 h-5 w-5 shrink-0 rounded border-line-control bg-surface-inset",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-page",
            className,
          )}
          {...rest}
        />
        <label htmlFor={id} className="text-sm text-ink">
          {label}
        </label>
      </div>
    );
  },
);

export interface FieldProps {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

export function Field({ id, label, error, hint, required, children, className }: FieldProps) {
  const describedBy =
    [hint && !error ? `${id}-hint` : null, error ? `${id}-error` : null]
      .filter(Boolean)
      .join(" ") || undefined;
  const control = isValidElement<Record<string, unknown>>(children)
    ? cloneElement(children, {
        ...(describedBy ? { "aria-describedby": describedBy } : {}),
        ...(error ? { "aria-invalid": true } : {}),
      })
    : children;
  return (
    <div className={cn("space-y-1.5", className)}>
      <label htmlFor={id} className="block text-sm font-medium text-ink">
        {label}
        {required ? (
          <span aria-hidden="true" className="text-danger">
            {" "}
            *
          </span>
        ) : null}
      </label>
      {control}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Card({
  children,
  className,
  testId,
}: {
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  return (
    <section
      data-testid={testId}
      className={cn(
        "rounded-xl border border-line bg-surface p-4 shadow-card sm:p-5",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  meta,
  testId,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  eyebrow?: string;
  meta?: ReactNode;
  testId?: string;
}) {
  return (
    <header
      data-testid={testId}
      className="mb-6 flex flex-col gap-4 border-b border-line/80 pb-6 sm:flex-row sm:items-end sm:justify-between"
    >
      <div className="min-w-0">
        {eyebrow ? (
          <p className="mb-1.5 text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-accent">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight text-ink">
          {title}
        </h1>
        {description ? (
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-muted">
            {description}
          </p>
        ) : null}
        {meta ? <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/** Etichetta di sezione compatta: uppercase, tracking ampio, colore muted. */
export function SectionLabel({
  children,
  className,
  as: Tag = "p",
}: {
  children: ReactNode;
  className?: string;
  as?: "p" | "h2" | "h3" | "legend";
}) {
  return <Tag className={cn("section-label", className)}>{children}</Tag>;
}

export function ToggleChip({
  pressed,
  onClick,
  children,
  className,
  disabled,
  testId,
  title,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  testId?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      data-testid={testId}
      title={title}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-page",
        "disabled:cursor-not-allowed disabled:opacity-50",
        pressed
          ? "border-accent/60 bg-accent-soft text-accent-on-soft shadow-[inset_0_0_0_1px_rgb(59_130_246/0.25)]"
          : "border-line bg-surface-inset text-ink-muted hover:border-line-strong hover:text-ink",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Chip selezionata con rimozione inline (es. provider selezionato). */
export function Chip({
  children,
  onRemove,
  removeLabel,
  testId,
  className,
}: {
  children: ReactNode;
  onRemove?: () => void;
  removeLabel?: string;
  testId?: string;
  className?: string;
}) {
  return (
    <span
      data-testid={testId}
      className={cn(
        "inline-flex min-h-8 items-center gap-1.5 rounded-full border border-accent/50 bg-accent-soft px-3 text-xs font-medium text-accent-on-soft",
        className,
      )}
    >
      {children}
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel ?? "Rimuovi"}
          className="-mr-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-accent-on-soft/80 hover:bg-accent/20 hover:text-accent-on-soft"
        >
          <IconX width={11} height={11} />
        </button>
      ) : null}
    </span>
  );
}

/** Switch on/off accessibile (role="switch"). */
export function Switch({
  checked,
  onChange,
  id,
  label,
  disabled,
  title,
  testId,
  className,
}: {
  checked: boolean;
  onChange?: (next: boolean) => void;
  id?: string;
  label?: string;
  disabled?: boolean;
  title?: string;
  testId?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={title}
      disabled={disabled}
      data-testid={testId}
      onClick={() => onChange?.(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-page",
        checked
          ? "border-success/60 bg-success/80"
          : "border-line bg-surface-muted",
        disabled && "cursor-not-allowed opacity-50",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform",
          checked ? "translate-x-[1.15rem]" : "translate-x-[0.15rem]",
        )}
      />
    </button>
  );
}

/** Slider numerico con badge valore (voto medio, ecc.). */
export function RangeSlider({
  id,
  min,
  max,
  step,
  value,
  onChange,
  label,
  disabled,
  testId,
}: {
  id?: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (next: number) => void;
  label: string;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      disabled={disabled}
      data-testid={testId}
      onChange={(event) => onChange(Number(event.target.value))}
      className="slider w-full min-w-24 flex-1"
    />
  );
}
