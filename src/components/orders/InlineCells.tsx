import React, { useEffect, useRef, useState } from 'react';
import { formatShortDateVN } from '@/lib/saleOrders';

interface InlineTextCellProps {
  value: string;
  placeholder?: string;
  align?: 'left' | 'center' | 'right';
  className?: string;
  toneClass?: string;
  inputClassName?: string;
  datalistId?: string;
  onCommit: (next: string) => Promise<void> | void;
}

/**
 * Click-to-edit inline text cell (Excel-style):
 * Click to edit, Enter or blur to auto-save, Escape to cancel.
 */
export const InlineTextCell: React.FC<InlineTextCellProps> = ({
  value,
  placeholder = '—',
  align = 'left',
  className = '',
  toneClass = '',
  inputClassName = '',
  datalistId,
  onCommit,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = async () => {
    setEditing(false);
    const trimmed = draft.trim();
    if (trimmed === value.trim()) return;
    setSaving(true);
    try {
      await onCommit(trimmed);
    } catch {
      setDraft(value);
    } finally {
      setSaving(false);
    }
  };

  const alignCls =
    align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        list={datalistId}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            inputRef.current?.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setDraft(value);
            setEditing(false);
          }
        }}
        className={`w-full min-w-[70px] px-1.5 py-1 rounded border-2 border-blue-500 bg-white text-slate-900 text-xs font-medium focus:outline-none shadow-xs ${alignCls} ${inputClassName}`}
      />
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => setEditing(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'F2') {
          e.preventDefault();
          setEditing(true);
        }
      }}
      title={value ? `${value} (Bấm để sửa trực tiếp)` : 'Bấm để nhập trực tiếp'}
      className={`min-h-[24px] px-1.5 py-0.5 rounded border transition cursor-text ${
        toneClass || 'border-transparent'
      } hover:border-blue-400 hover:bg-blue-50/80 ${alignCls} ${
        saving ? 'opacity-60' : ''
      } ${className}`}
    >
      {value ? (
        <span>{value}</span>
      ) : (
        <span className="text-slate-300 font-normal select-none">{placeholder}</span>
      )}
    </div>
  );
};

interface InlineNumberCellProps {
  value: number | null;
  placeholder?: string;
  format?: (n: number) => string;
  className?: string;
  onCommit: (next: number | null) => Promise<void> | void;
  allowEmpty?: boolean;
}

export const InlineNumberCell: React.FC<InlineNumberCellProps> = ({
  value,
  placeholder = '—',
  format,
  className = '',
  onCommit,
  allowEmpty = true,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value !== null ? String(value) : '');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setDraft(value !== null ? String(value) : '');
  }, [value, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  const commit = async () => {
    setEditing(false);
    const cleaned = draft.replace(/[,\s]/g, '').trim();
    if (cleaned === '') {
      if (!allowEmpty) {
        if (value !== 0) {
          setSaving(true);
          try {
            await onCommit(0);
          } finally {
            setSaving(false);
          }
        }
        return;
      }
      if (value !== null) {
        setSaving(true);
        try {
          await onCommit(null);
        } finally {
          setSaving(false);
        }
      }
      return;
    }
    const num = Number(cleaned);
    if (!Number.isFinite(num) || num < 0) {
      setDraft(value !== null ? String(value) : '');
      return;
    }
    if (num === value) return;
    setSaving(true);
    try {
      await onCommit(num);
    } catch {
      setDraft(value !== null ? String(value) : '');
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="text"
        inputMode="decimal"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            inputRef.current?.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setDraft(value !== null ? String(value) : '');
            setEditing(false);
          }
        }}
        className="w-full min-w-[78px] px-1.5 py-1 rounded border-2 border-blue-500 bg-white text-slate-900 text-xs font-mono font-bold text-right focus:outline-none shadow-xs"
      />
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => setEditing(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'F2') {
          e.preventDefault();
          setEditing(true);
        }
      }}
      title="Bấm để sửa số trực tiếp"
      className={`min-h-[24px] px-1.5 py-0.5 rounded border border-transparent hover:border-blue-300 hover:bg-blue-50/70 transition cursor-text text-right font-mono ${
        saving ? 'opacity-60' : ''
      } ${className}`}
    >
      {value !== null ? (
        format ? format(value) : value.toLocaleString('vi-VN')
      ) : (
        <span className="text-slate-300 font-normal select-none">{placeholder}</span>
      )}
    </div>
  );
};

interface InlineDateCellProps {
  value: string | null;
  className?: string;
  onCommit: (next: string | null) => Promise<void> | void;
}

export const InlineDateCell: React.FC<InlineDateCellProps> = ({
  value,
  className = '',
  onCommit,
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? '');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setDraft(value ?? '');
  }, [value, editing]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
    }
  }, [editing]);

  const commit = async (val: string) => {
    setEditing(false);
    const next = val.trim() || null;
    if (next === (value || null)) return;
    setSaving(true);
    try {
      await onCommit(next);
    } catch {
      setDraft(value ?? '');
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        type="date"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit((e.target as HTMLInputElement).value);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setDraft(value ?? '');
            setEditing(false);
          }
        }}
        className="w-[126px] px-1 py-0.5 rounded border-2 border-blue-500 bg-white text-slate-900 text-xs font-mono focus:outline-none shadow-xs"
      />
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => setEditing(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'F2') {
          e.preventDefault();
          setEditing(true);
        }
      }}
      title="Bấm để chọn / đổi ngày trực tiếp"
      className={`min-h-[24px] px-1.5 py-0.5 rounded border border-transparent hover:border-blue-300 hover:bg-blue-50/70 transition cursor-pointer text-center font-mono text-xs whitespace-nowrap ${
        saving ? 'opacity-60' : ''
      } ${className}`}
    >
      {value ? (
        formatShortDateVN(value)
      ) : (
        <span className="text-slate-300 font-normal select-none">—</span>
      )}
    </div>
  );
};
