import React, { useRef } from 'react';
import { THEMES, useAura } from '../context/AuraContext';

export default function ThemeView() {
  const { settings, updateSettings, showToast } = useAura();
  const bgInputRef = useRef(null);

  const handleUploadBg = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Please select a valid image file.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      updateSettings({ customBackground: ev.target.result });
      showToast('Background updated!', 'success');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <>
      <header className="dashboard-header">
        <h2>Theme Customizer</h2>
      </header>
      <div className="theme-customizer-container">
        <div className="theme-section">
          <h3>Base Theme</h3>
          <div id="theme-selection-container" className="theme-selection-container">
            {Object.entries(THEMES).map(([id, { name, colors }]) => (
              <div
                key={id}
                className={`theme-card${
                  !settings.useCustomTheme && settings.activeTheme === id ? ' active' : ''
                }`}
                onClick={() => updateSettings({ activeTheme: id, useCustomTheme: false })}
              >
                <div className="theme-preview">
                  <span style={{ backgroundColor: colors[0] }} />
                  <span style={{ backgroundColor: colors[1] }} />
                  <span style={{ backgroundColor: colors[2] }} />
                  <span style={{ backgroundColor: colors[3] }} />
                </div>
                <h3>{name}</h3>
              </div>
            ))}
          </div>
        </div>

        <div className="theme-section">
          <h3>Custom Accent Colors</h3>
          <div className="custom-color-row">
            <label className="color-picker-item">
              <span>Primary Color</span>
              <input
                type="color"
                value={settings.customPrimaryColor || '#00c6ff'}
                onChange={(e) =>
                  updateSettings({ customPrimaryColor: e.target.value, useCustomTheme: true })
                }
              />
            </label>
            <label className="color-picker-item">
              <span>Secondary Color</span>
              <input
                type="color"
                value={settings.customSecondaryColor || '#0072ff'}
                onChange={(e) =>
                  updateSettings({ customSecondaryColor: e.target.value, useCustomTheme: true })
                }
              />
            </label>
            <button
              className="action-button secondary"
              onClick={() => updateSettings({ useCustomTheme: false })}
            >
              Reset to Preset
            </button>
          </div>
        </div>

        <div className="theme-section">
          <h3>Appearance</h3>
          <div className="custom-slider-container">
            <label htmlFor="anim-speed-slider">Animation Speed</label>
            <input
              type="range"
              id="anim-speed-slider"
              min="0.5"
              max="1.5"
              step="0.1"
              value={settings.animationSpeed ?? 1}
              onChange={(e) => updateSettings({ animationSpeed: parseFloat(e.target.value) })}
            />
            <span id="anim-speed-value">{Number(settings.animationSpeed ?? 1).toFixed(1)}s</span>
          </div>
          <div className="custom-slider-container">
            <label htmlFor="color-intensity-slider">Color Intensity</label>
            <input
              type="range"
              id="color-intensity-slider"
              min="50"
              max="150"
              step="1"
              value={settings.colorIntensity ?? 100}
              onChange={(e) => updateSettings({ colorIntensity: parseInt(e.target.value, 10) })}
            />
            <span id="color-intensity-value">{settings.colorIntensity ?? 100}%</span>
          </div>
        </div>

        <div className="theme-section">
          <h3>Custom Background</h3>
          <div className="background-controls">
            <input
              ref={bgInputRef}
              type="file"
              id="bg-upload-input"
              hidden
              accept="image/*"
              onChange={handleUploadBg}
            />
            <button
              id="upload-bg-btn"
              className="action-button"
              onClick={() => bgInputRef.current?.click()}
            >
              <i className="fas fa-upload" /> Upload Image
            </button>
            <button
              id="clear-bg-btn"
              className="action-button secondary"
              onClick={() => {
                updateSettings({ customBackground: '' });
                showToast('Background image cleared.', 'info');
              }}
            >
              <i className="fas fa-trash" /> Clear
            </button>
          </div>
          <div className="custom-slider-container">
            <label htmlFor="bg-blur-slider">Background Blur</label>
            <input
              type="range"
              id="bg-blur-slider"
              min="0"
              max="20"
              step="1"
              value={settings.backgroundBlur ?? 5}
              onChange={(e) => updateSettings({ backgroundBlur: parseInt(e.target.value, 10) })}
            />
            <span id="bg-blur-value">{settings.backgroundBlur ?? 5}px</span>
          </div>
        </div>
      </div>
    </>
  );
}
