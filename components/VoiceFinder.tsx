/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { Sparkles, Loader2, X, ArrowRight, Wand2 } from 'lucide-react';
import { Voice, AiRecommendation } from '../types';

interface VoiceFinderProps {
  voices: Voice[];
  onRecommendation: (rec: AiRecommendation | null) => void;
  onClose: () => void;
}

const VoiceFinder: React.FC<VoiceFinderProps> = ({ onRecommendation, onClose }) => {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    textAreaRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }

      if (e.key !== 'Tab' || !modalRef.current) return;

      const focusableElements = modalRef.current.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      const firstElement = focusableElements[0] as HTMLElement;
      const lastElement = focusableElements[focusableElements.length - 1] as HTMLElement;

      if (e.shiftKey) {
        if (document.activeElement === firstElement) {
          lastElement?.focus();
          e.preventDefault();
        }
      } else {
        if (document.activeElement === lastElement) {
          firstElement?.focus();
          e.preventDefault();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const examples = [
    { label: 'Irish male', text: 'A high pitch male with a strong Irish accent.' },
    { label: 'Singaporean female', text: 'An energetic Singaporean female with a strong Singlish accent.' },
  ];

  const handleAnalyze = async () => {
    if (!query.trim()) return;

    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/cast-voices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: query.trim() }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Voice casting failed. Please try again.');
      }

      onRecommendation({
        voiceNames: data.voiceNames,
        systemInstruction: data.systemInstruction,
        sampleText: data.sampleText,
      });
    } catch (err: any) {
      setError(err?.message || 'Analysis failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="casting-title"
    >
      <div
        className="absolute inset-0 bg-zinc-900/60 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
      ></div>

      <div
        ref={modalRef}
        className="relative w-full max-w-2xl bg-white dark:bg-zinc-900 rounded-3xl shadow-2xl overflow-hidden animate-slide-up ring-1 ring-zinc-900/5"
      >
        <div className="relative p-8 sm:p-10">
          <div className="flex justify-between items-start mb-8">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 mb-2">
                <Wand2 size={20} />
                <span className="text-sm font-bold tracking-wider uppercase">AI Casting Director</span>
              </div>
              <h2
                id="casting-title"
                className="text-4xl font-serif font-medium tracking-tight text-zinc-900 dark:text-white"
              >
                Describe your character.
              </h2>
              <p className="text-lg text-zinc-500 dark:text-zinc-400 font-light">
                Analyze the voice library and find the closest vocal match.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors"
              aria-label="Close"
            >
              <X size={20} />
            </button>
          </div>

          <div className="relative group">
            <label htmlFor="casting-query" className="sr-only">
              Character description
            </label>
            <textarea
              id="casting-query"
              ref={textAreaRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. A friendly, energetic narrator for a children's book about space exploration..."
              className="w-full h-32 bg-zinc-50 dark:bg-zinc-800 rounded-xl p-4 text-xl font-sans text-zinc-900 dark:text-white placeholder-zinc-300 dark:placeholder-zinc-600 border border-zinc-200 dark:border-zinc-700 focus:ring-2 focus:ring-indigo-100 dark:focus:ring-indigo-900 focus:border-indigo-300 dark:focus:border-indigo-600 focus:bg-white dark:focus:bg-zinc-900 resize-none transition-all leading-relaxed"
              disabled={loading}
              autoFocus
            />

            <div className="flex flex-wrap items-center gap-2 mt-3 px-1">
              <span className="text-xs font-semibold text-zinc-400 dark:text-zinc-500 uppercase tracking-wide">
                Try:
              </span>
              {examples.map((ex) => (
                <button
                  key={ex.label}
                  type="button"
                  onClick={() => {
                    setQuery(ex.text);
                    textAreaRef.current?.focus();
                  }}
                  className="px-3 py-1 text-xs font-medium rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-700 hover:bg-indigo-50 dark:hover:bg-indigo-900/30 hover:text-indigo-600 dark:hover:text-indigo-300 transition-colors"
                >
                  {ex.label}
                </button>
              ))}
            </div>

            <div className="flex justify-between items-center mt-6 gap-4">
              <div className="text-zinc-400 dark:text-zinc-500 text-sm font-medium min-w-0">
                {error && (
                  <span role="alert" className="text-red-500 dark:text-red-400 flex items-center gap-1.5">
                    <X size={14} className="shrink-0" />
                    <span className="truncate">{error}</span>
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleAnalyze}
                disabled={loading || !query.trim()}
                className="flex items-center gap-2 px-6 py-3 bg-zinc-900 dark:bg-indigo-600 hover:bg-indigo-600 dark:hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium rounded-full transition-all shadow-lg whitespace-nowrap shrink-0"
              >
                {loading ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
                <span>Find Voices</span>
                {!loading && <ArrowRight size={16} />}
              </button>
            </div>
          </div>
        </div>

        {loading && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-zinc-100 dark:bg-zinc-800">
            <div className="h-full bg-indigo-600 dark:bg-indigo-500 animate-google-colors"></div>
          </div>
        )}
      </div>
    </div>
  );
};

export default VoiceFinder;