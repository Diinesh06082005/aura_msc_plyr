import React, { useState } from 'react';
import { useAura } from '../context/AuraContext';

const EQ_BARS = [38, 66, 92, 54, 82, 100, 62, 46, 88, 72, 40, 76, 58, 90, 48, 68];

export default function AuthScreen() {
  const { login, register } = useAura();
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(username.trim(), password);
      } else {
        await register({
          username: username.trim(),
          displayName: displayName.trim(),
          email: email.trim(),
          password,
        });
      }
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-stage">
      {/* Ambient glowing sound orbs */}
      <div className="auth-orb orb-1" />
      <div className="auth-orb orb-2" />
      <div className="auth-orb orb-3" />

      {/* Floating musical glyphs */}
      <span className="auth-float-note n1">♪</span>
      <span className="auth-float-note n2">♫</span>
      <span className="auth-float-note n3">♩</span>
      <span className="auth-float-note n4">♬</span>

      <div className="auth-shell">
        {/* Left: Vinyl Record + Waveform Studio Visual */}
        <section className="auth-showcase">
          <div className="auth-brand-top">
            <span className="auth-brand-dot" />
            <span>AURA SOUND STUDIO</span>
          </div>

          <div className="vinyl-rig">
            <div className="sound-ring r1" />
            <div className="sound-ring r2" />
            <div className="vinyl-disc">
              <div className="vinyl-grooves" />
              <div className="vinyl-label">
                <i className="fas fa-compact-disc" />
                <span>AURA</span>
                <small>HI-RES</small>
              </div>
            </div>
            <div className="tonearm" />
          </div>

          <div className="auth-eq-wave" aria-hidden="true">
            {EQ_BARS.map((h, i) => (
              <span
                key={i}
                style={{
                  '--bar-h': `${h}%`,
                  animationDelay: `${i * 0.08}s`,
                }}
              />
            ))}
          </div>

          <div className="auth-showcase-copy">
            <h1>Feel the Frequency.</h1>
            <p>
              Stream local lossless tracks, discover music, watch cinema videos with subtitles,
              and control sound with earbuds DSP &amp; AI.
            </p>
            <div className="auth-feature-pills">
              <span><i className="fas fa-headphones" /> Spatial Earbuds</span>
              <span><i className="fas fa-film" /> Cinema Video</span>
              <span><i className="fas fa-shield-halved" /> Role-Based Auth</span>
            </div>
          </div>
        </section>

        {/* Right: Frosted Glass Login / Signup Console */}
        <section className="auth-card">
          <div className="auth-mode-switch" role="tablist">
            <button
              type="button"
              className={mode === 'login' ? 'active' : ''}
              onClick={() => {
                setMode('login');
                setError('');
              }}
            >
              <i className="fas fa-right-to-bracket" /> Sign In
            </button>
            <button
              type="button"
              className={mode === 'register' ? 'active' : ''}
              onClick={() => {
                setMode('register');
                setError('');
              }}
            >
              <i className="fas fa-user-plus" /> Create Account
            </button>
          </div>

          <div className="auth-card-head">
            <h2>{mode === 'login' ? 'Drop Back In' : 'Join the Soundwave'}</h2>
            <p>
              {mode === 'login'
                ? 'Sign in with your Aura account to unlock your library & playlists.'
                : 'Create your listener pass. Standard accounts get full music, AI & video access.'}
            </p>
          </div>

          <form className="auth-form" onSubmit={handleSubmit}>
            <div className="auth-field">
              <label>Username</label>
              <div className="auth-input-wrap">
                <i className="fas fa-at" />
                <input
                  type="text"
                  autoComplete="username"
                  required
                  placeholder={mode === 'login' ? 'Enter username' : 'Choose a username'}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
            </div>

            {mode === 'register' && (
              <>
                <div className="auth-field">
                  <label>Display Name</label>
                  <div className="auth-input-wrap">
                    <i className="fas fa-music" />
                    <input
                      type="text"
                      placeholder="How should Aura greet you?"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                  </div>
                </div>
                <div className="auth-field">
                  <label>Email (optional)</label>
                  <div className="auth-input-wrap">
                    <i className="fas fa-envelope" />
                    <input
                      type="email"
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                </div>
              </>
            )}

            <div className="auth-field">
              <label>Password</label>
              <div className="auth-input-wrap">
                <i className="fas fa-lock" />
                <input
                  type={showPass ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={6}
                  placeholder="Enter password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="auth-eye-btn"
                  onClick={() => setShowPass((p) => !p)}
                  aria-label="Toggle password visibility"
                >
                  <i className={`fas ${showPass ? 'fa-eye-slash' : 'fa-eye'}`} />
                </button>
              </div>
            </div>

            {error && (
              <div className="auth-error-box">
                <i className="fas fa-circle-exclamation" />
                <span>{error}</span>
              </div>
            )}

            <button type="submit" className="auth-submit-btn" disabled={submitting}>
              {submitting ? (
                <>
                  <i className="fas fa-spinner fa-spin" /> Tuning in...
                </>
              ) : mode === 'login' ? (
                <>
                  <i className="fas fa-play" /> Enter Aura Studio
                </>
              ) : (
                <>
                  <i className="fas fa-wand-magic-sparkles" /> Create My Pass
                </>
              )}
            </button>
          </form>

          <div className="auth-footer-note">
            <i className="fas fa-shield-halved" />
            <span>
              Secured by JWT &amp; MongoDB Atlas · MCP &amp; Admin Governance restricted to
              authorized admins.
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
