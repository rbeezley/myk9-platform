import { useState, useCallback, useRef, useMemo } from 'react';
import { z } from 'zod';

export interface FormFieldInputProps {
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
  ref: React.RefCallback<HTMLElement>;
}

export interface FormValidation<T> {
  data: T;
  errors: Record<string, string>;
  /**
   * Set one field. `value` may be an UPDATER — `(previous) => next` — for a
   * field derived from its own current value: two `setValue` calls for
   * different keys of the same object in one tick otherwise both read the same
   * stale render closure and the first is lost (MYK9-570 round 2).
   */
  setValue: (field: keyof T, value: unknown | ((previous: unknown) => unknown)) => void;
  setValues: (partial: Partial<T>) => void;
  /**
   * Put into the form a change that is already saved elsewhere: the same update to the field and
   * to the baseline, so it is not counted as an unsaved edit.
   */
  markSaved: <K extends keyof T>(field: K, update: (previous: T[K]) => T[K]) => void;
  getError: (field: keyof T) => string | undefined;
  getFieldProps: (field: keyof T) => FormFieldInputProps;
  touchField: (field: keyof T) => void;
  handleSubmit: (
    onSave: (data: T) => Promise<void> | void,
    onValidationFail?: (firstErrorField: string) => void
  ) => () => Promise<void>;
  isSubmitting: boolean;
  isValid: boolean;
  reset: (data?: T) => void;
  /** True once Save was attempted. Gates the footer error summary; inline errors show on touch. */
  submitted?: boolean;
  hasChanges: boolean;
}

export function useFormValidation<T extends Record<string, unknown>>(
  schema: z.ZodSchema<T>,
  initialData: T
): FormValidation<T> {
  const [data, setData] = useState<T>(initialData);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const initialDataRef = useRef(initialData);
  const fieldRefs = useRef<Map<string, HTMLElement>>(new Map());

  // Validate entire form against schema
  const validationErrors = useMemo(() => {
    const result = schema.safeParse(data);
    if (result.success) return {};
    const errors: Record<string, string> = {};
    result.error.issues.forEach(issue => {
      if (issue.path.length > 0) {
        const key = issue.path[0] as string;
        if (!errors[key]) errors[key] = issue.message;
      }
    });
    return errors;
  }, [data, schema]);

  const isValid = Object.keys(validationErrors).length === 0;

  // Visible errors: only show for touched or submitted fields
  const errors = useMemo(() => {
    const visible: Record<string, string> = {};
    for (const [field, message] of Object.entries(validationErrors)) {
      if (touched.has(field) || submitted) {
        visible[field] = message;
      }
    }
    return visible;
  }, [validationErrors, touched, submitted]);

  const hasChanges = useMemo(
    () => JSON.stringify(data) !== JSON.stringify(initialDataRef.current),
    [data]
  );

  const setValue = useCallback(
    (field: keyof T, value: unknown | ((previous: unknown) => unknown)) => {
      setData(prev => ({
        ...prev,
        [field]:
          typeof value === 'function' ? (value as (p: unknown) => unknown)(prev[field]) : value,
      }));
    },
    []
  );

  const setValues = useCallback((partial: Partial<T>) => {
    setData(prev => ({ ...prev, ...partial }));
  }, []);

  const markSaved = useCallback(<K extends keyof T>(field: K, update: (previous: T[K]) => T[K]) => {
    const baseline = initialDataRef.current;
    initialDataRef.current = { ...baseline, [field]: update(baseline[field]) };
    setData(prev => ({ ...prev, [field]: update(prev[field]) }));
  }, []);

  const getError = useCallback(
    (field: keyof T): string | undefined => errors[field as string],
    [errors]
  );

  const touchField = useCallback((field: keyof T) => {
    setTouched(prev => {
      const next = new Set(prev);
      next.add(field as string);
      return next;
    });
  }, []);

  const getFieldProps = useCallback(
    (field: keyof T): FormFieldInputProps => {
      const fieldStr = field as string;
      const hasError = !!errors[fieldStr];
      return {
        'aria-invalid': hasError,
        'aria-describedby': hasError ? `${fieldStr}-error` : undefined,
        ref: (el: HTMLElement | null) => {
          if (el) fieldRefs.current.set(fieldStr, el);
          else fieldRefs.current.delete(fieldStr);
        },
      };
    },
    [errors]
  );

  const handleSubmit = useCallback(
    (
      onSave: (data: T) => Promise<void> | void,
      onValidationFail?: (firstErrorField: string) => void
    ) => {
      return async () => {
        setSubmitted(true);
        // Mark all fields as touched
        const allFields = Object.keys(data);
        setTouched(new Set(allFields));

        const result = schema.safeParse(data);
        if (!result.success) {
          // Find first error field and scroll to it
          const firstErrorField = result.error.issues[0]?.path[0] as string;
          if (firstErrorField) {
            // Notify caller (e.g., for tab switching in tabbed forms)
            onValidationFail?.(firstErrorField);

            // Direct scroll (works when field is already in DOM)
            const el = fieldRefs.current.get(firstErrorField);
            if (el) {
              el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
              if (
                el instanceof HTMLInputElement ||
                el instanceof HTMLSelectElement ||
                el instanceof HTMLTextAreaElement
              ) {
                el.focus();
              }
              // Trigger pulse animation on error message
              const errorEl = document.getElementById(`${firstErrorField}-error`);
              if (errorEl) {
                errorEl.classList.remove('animate-pulse-error');
                // Force reflow to restart animation
                void errorEl.offsetWidth;
                errorEl.classList.add('animate-pulse-error');
              }
            }
          }
          return;
        }

        try {
          setIsSubmitting(true);
          await onSave(result.data);
        } finally {
          setIsSubmitting(false);
        }
      };
    },
    [data, schema]
  );

  const reset = useCallback((newData?: T) => {
    const resetTo = newData ?? initialDataRef.current;
    setData(resetTo);
    setTouched(new Set());
    setSubmitted(false);
    if (newData) initialDataRef.current = newData;
  }, []);

  return {
    data,
    errors,
    setValue,
    setValues,
    markSaved,
    getError,
    getFieldProps,
    touchField,
    handleSubmit,
    isSubmitting,
    isValid,
    reset,
    hasChanges,
    submitted,
  };
}
