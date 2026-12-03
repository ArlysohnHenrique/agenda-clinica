import { clsx } from 'clsx';
import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

const controlClass = (hasError: boolean) =>
  clsx(
    'w-full rounded-xl border bg-white px-3.5 text-sm text-slate-800 placeholder:text-slate-400 transition focus:outline-none focus:ring-4',
    hasError
      ? 'border-rose-300 focus:border-rose-400 focus:ring-rose-100'
      : 'border-slate-200 focus:border-brand-500 focus:ring-brand-100',
  );

interface FieldWrapperProps {
  label: string;
  error?: string;
  hint?: string;
  children: (id: string, describedBy?: string) => ReactNode;
  className?: string;
}

function FieldWrapper({ label, error, hint, children, className }: FieldWrapperProps) {
  const id = useId();
  const messageId = `${id}-msg`;
  return (
    <div className={clsx('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      {children(id, error || hint ? messageId : undefined)}
      {error ? (
        <p id={messageId} role="alert" className="text-xs text-rose-600">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-xs text-slate-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type BaseProps = { label: string; error?: string; hint?: string; containerClassName?: string };

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & BaseProps>(
  ({ label, error, hint, containerClassName, className, ...props }, ref) => (
    <FieldWrapper label={label} error={error} hint={hint} className={containerClassName}>
      {(id, describedBy) => (
        <input
          ref={ref}
          id={id}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          className={clsx(controlClass(!!error), 'h-11', className)}
          {...props}
        />
      )}
    </FieldWrapper>
  ),
);
Input.displayName = 'Input';

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & BaseProps>(
  ({ label, error, hint, containerClassName, className, children, ...props }, ref) => (
    <FieldWrapper label={label} error={error} hint={hint} className={containerClassName}>
      {(id, describedBy) => (
        <select
          ref={ref}
          id={id}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          className={clsx(controlClass(!!error), 'h-11', className)}
          {...props}
        >
          {children}
        </select>
      )}
    </FieldWrapper>
  ),
);
Select.displayName = 'Select';

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & BaseProps>(
  ({ label, error, hint, containerClassName, className, ...props }, ref) => (
    <FieldWrapper label={label} error={error} hint={hint} className={containerClassName}>
      {(id, describedBy) => (
        <textarea
          ref={ref}
          id={id}
          rows={3}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          className={clsx(controlClass(!!error), 'py-2.5', className)}
          {...props}
        />
      )}
    </FieldWrapper>
  ),
);
Textarea.displayName = 'Textarea';

export const Checkbox = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: string }>(
  ({ label, hint, className, ...props }, ref) => {
    const id = useId();
    return (
      <label htmlFor={id} className={clsx('flex cursor-pointer items-start gap-3 rounded-xl p-1 text-sm', className)}>
        <input ref={ref} id={id} type="checkbox" className="mt-0.5 size-5 shrink-0 rounded accent-brand-600" {...props} />
        <span>
          <span className="text-slate-700">{label}</span>
          {hint && <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>}
        </span>
      </label>
    );
  },
);
Checkbox.displayName = 'Checkbox';
