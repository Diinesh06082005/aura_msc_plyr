import React, { useEffect, useRef, useState } from 'react';
import { auraApi } from '../api/auraApi';
import { useAura } from '../context/AuraContext';

const QUICK_PROMPTS = [
  'Suggest chill songs for late-night coding',
  'What genres dominate my library?',
  'Recommend upbeat workout music',
  'Give me a fun fact about lo-fi music',
];

export default function AiAssistantView() {
  const { chatHistory, setChatHistory, dbConnected, showToast } = useAura();
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const messagesEndRef = useRef(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory, thinking]);

  const sendMessage = async (overrideMsg) => {
    const message = (typeof overrideMsg === 'string' ? overrideMsg : input).trim();
    if (!message || thinking) return;

    const tempUser = { id: `tmp-${Date.now()}`, role: 'user', content: message };
    setChatHistory((prev) => [...prev, tempUser]);
    if (typeof overrideMsg !== 'string') setInput('');
    setThinking(true);

    try {
      const res = await auraApi.sendAiChat(message);
      setChatHistory((prev) => [
        ...prev.filter((m) => m.id !== tempUser.id),
        res.userMessage,
        res.assistantMessage,
      ]);
    } catch (err) {
      setChatHistory((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: err.message || 'An error occurred while contacting Aura AI.',
        },
      ]);
    } finally {
      setThinking(false);
    }
  };

  const handleClear = async () => {
    if (dbConnected) {
      await auraApi.clearAiChat().catch(() => {});
    }
    setChatHistory([]);
    showToast('Chat history cleared.', 'info');
  };

  return (
    <>
      <header className="dashboard-header">
        <h2>AI Assistant</h2>
        {chatHistory.length > 0 && (
          <div className="ai-chat-header-actions">
            <button className="action-button secondary" onClick={handleClear}>
              <i className="fas fa-trash" /> Clear
            </button>
          </div>
        )}
      </header>
      <div className="ai-assistant-container">
        <div id="chat-messages">
          <div className="chat-message assistant">
            <div className="avatar">
              <i className="fas fa-robot" />
            </div>
            <div className="content">
              Hello! I&apos;m Aura&apos;s AI assistant. Ask me to recommend songs, analyze your
              music library, or tell you about a track.
            </div>
          </div>

          {chatHistory.length === 0 && (
            <div className="ai-prompt-chips">
              {QUICK_PROMPTS.map((p) => (
                <button key={p} className="ai-prompt-chip" onClick={() => sendMessage(p)}>
                  {p}
                </button>
              ))}
            </div>
          )}

          {chatHistory.map((msg) => (
            <div key={msg.id} className={`chat-message ${msg.role}`}>
              {msg.role === 'assistant' && (
                <div className="avatar">
                  <i className="fas fa-robot" />
                </div>
              )}
              <div className="content">{msg.content}</div>
            </div>
          ))}

          {thinking && (
            <div className="chat-message assistant thinking">
              <div className="avatar">
                <i className="fas fa-robot" />
              </div>
              <div className="content">
                <span className="dot" />
                <span className="dot" />
                <span className="dot" />
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        <div id="chat-input-container">
          <input
            type="text"
            id="ai-chat-input"
            placeholder="Message Aura AI..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') sendMessage();
            }}
          />
          <button
            id="ai-chat-send-btn"
            className="action-button"
            disabled={thinking}
            onClick={() => sendMessage()}
          >
            <i className="fas fa-paper-plane" />
          </button>
        </div>
      </div>
    </>
  );
}
