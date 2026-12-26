import React, { useState } from 'react';
import { Eye, EyeOff, Copy } from 'lucide-react';

export function PasswordInput({
  value,
  onChange,
  placeholder = 'Password',
  required = false,
  minLength,
  style = {},
  showCopy = true
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', width: '100%', ...style }}>
      <input
        type={visible ? 'text' : 'password'}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        minLength={minLength}
        style={{
          width: '100%',
          padding: showCopy ? '8px 58px 8px 10px' : '8px 34px 8px 10px',
          borderRadius: 8,
          border: '1px solid var(--border-strong)',
          background: 'var(--bg-input)',
          fontSize: 'inherit',
          userSelect: 'text',
          WebkitUserSelect: 'text'
        }}
      />
      <div
        style={{
          position: 'absolute',
          right: 6,
          display: 'flex',
          alignItems: 'center',
          gap: 2
        }}
      >
        {showCopy && value && (
          <button
            type="button"
            className="bubble-btn"
            style={{ width: 24, height: 24 }}
            onClick={() => navigator.clipboard?.writeText(value)}
            title="Copy password"
            aria-label="Copy password"
          >
            <Copy size={13} />
          </button>
        )}
        <button
          type="button"
          className="bubble-btn"
          style={{ width: 24, height: 24 }}
          onClick={() => setVisible((v) => !v)}
          title={visible ? 'Hide password' : 'Show password'}
          aria-label={visible ? 'Hide password' : 'Show password'}
        >
          {visible ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      </div>
    </div>
  );
}
