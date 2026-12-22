import React from 'react';
import { useAura } from '../context/AuraContext';

export default function ToastContainer() {
  const { toasts } = useAura();

  return (
    <div id="toast-container">
      {toasts.map((toast) => {
        const icon =
          toast.type === 'success'
            ? 'fa-check-circle'
            : toast.type === 'error'
              ? 'fa-times-circle'
              : 'fa-info-circle';
        return (
          <div key={toast.id} className={`toast ${toast.type} ${toast.phase}`}>
            <i className={`fas ${icon}`} />
            <span>{toast.message}</span>
          </div>
        );
      })}
    </div>
  );
}
