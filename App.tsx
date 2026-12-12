/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { VOICE_DATA } from './constants';
import Carousel3D from './components/Carousel3D';
import GridView from './components/GridView';
import FilterBar from './components/FilterBar';
import VoiceFinder from './components/VoiceFinder';
import AiResultCard from './components/AiResultCard';
import VideoVoiceoverStudio from './components/VideoVoiceoverStudio';
import { FilterState, AiRecommendation, WorkspaceMode } from './types';
import { Info } from 'lucide-react';

const App: React.FC = () => {
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('view') === 'library') return 'library';
    }
    return 'studio';
  });

  const [playingVoice, setPlayingVoice] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiRecommendation | null>(null);
  const [isAiCardVisible, setIsAiCardVisible] = useState(false);
  const [showVoiceFinder, setShowVoiceFinder] = useState(false);
  const [viewMode, setViewMode] = useState<'carousel' | 'grid'>('carousel');
  const [isDarkMode, setIsDarkMode] = useState(false);

  const [activeIndex, setActiveIndex] = useState(0);

  const [filters, setFilters] = useState<FilterState>({
    gender: 'All',
    pitch: 'All',
    search: '',
  });

  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  const toggleTheme = () => setIsDarkMode((prev) => !prev);

  const uniqueGenders = useMemo(
    () => Array.from(new Set(VOICE_DATA.map((v) => v.analysis.gender))).sort(),
    []
  );
  const uniquePitches = useMemo(
    () => Array.from(new Set(VOICE_DATA.map((v) => v.analysis.pitch))).sort(),
    []
  );

  const filteredVoices = useMemo(() => {
    const baseData = VOICE_DATA;
    if (aiResult) {
      const recommended = aiResult.voiceNames
        .map((name) => VOICE_DATA.find((v) => v.name === name))
        .filter((v): v is (typeof VOICE_DATA)[0] => !!v);
      return recommended.length > 0 ? recommended : baseData;
    }

    return baseData.filter((voice) => {
      const matchGender = filters.gender === 'All' || voice.analysis.gender === filters.gender;
      const matchPitch = filters.pitch === 'All' || voice.analysis.pitch === filters.pitch;

      const searchLower = filters.search.toLowerCase();
      const matchSearch =
        filters.search === '' ||
        voice.name.toLowerCase().includes(searchLower) ||
        voice.characteristics.some((c) => c.toLowerCase().includes(searchLower)) ||
        voice.analysis.characteristics.some((c) => c.toLowerCase().includes(searchLower)) ||
        voice.analysis.gender.toLowerCase().startsWith(searchLower) ||
        voice.pitch.toLowerCase().includes(searchLower) ||
        voice.analysis.pitch.toLowerCase().includes(searchLower);

      return matchGender && matchPitch && matchSearch;
    });
  }, [filters, aiResult]);

  useEffect(() => {
    setActiveIndex(0);
  }, [filteredVoices.length]);

  const handlePlayToggle = (voiceName: string) => {
    setPlayingVoice((current) => (current === voiceName ? null : voiceName));
  };

  const clearAiResult = () => {
    setAiResult(null);
    setIsAiCardVisible(false);
    setFilters((prev) => ({ ...prev, search: '' }));
  };

  const handleWorkspaceModeChange = (mode: WorkspaceMode) => {
    setPlayingVoice(null);
    setWorkspaceMode(mode);
  };

  const isModalOpen = Boolean(showVoiceFinder || (aiResult && isAiCardVisible));

  return (
    <div className="h-screen w-screen bg-[#FDFDFD] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 font-sans overflow-hidden flex flex-col relative transition-colors duration-300">
      <div
        className="flex flex-col flex-1 overflow-hidden"
        aria-hidden={isModalOpen}
        inert={isModalOpen}
        style={isModalOpen ? { pointerEvents: 'none' } : {}}
      >
        <FilterBar
          workspaceMode={workspaceMode}
          onWorkspaceModeChange={handleWorkspaceModeChange}
          filters={filters}
          onFilterChange={setFilters}
          uniqueGenders={uniqueGenders}
          uniquePitches={uniquePitches}
          onOpenAiCasting={() => setShowVoiceFinder(true)}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          isDarkMode={isDarkMode}
          toggleTheme={toggleTheme}
        />

        <main className="flex-1 relative flex flex-col overflow-hidden">
          {workspaceMode === 'studio' ? (
            <VideoVoiceoverStudio voices={VOICE_DATA} />
          ) : (
            <>
              {filteredVoices.length > 0 ? (
                viewMode === 'carousel' ? (
                  <div className="w-full flex-1 flex items-center justify-center pb-8 min-h-0">
                    <Carousel3D
                      voices={filteredVoices}
                      activeIndex={activeIndex}
                      onChange={setActiveIndex}
                      playingVoice={playingVoice}
                      onPlayToggle={handlePlayToggle}
                      disabled={isModalOpen}
                    />
                  </div>
                ) : (
                  <div className="flex-1 overflow-y-auto">
                    <GridView
                      voices={filteredVoices}
                      playingVoice={playingVoice}
                      onPlayToggle={handlePlayToggle}
                    />
                  </div>
                )
              ) : (
                <div className="w-full h-full flex items-center justify-center pb-24">
                  <div className="text-center animate-fade-in">
                    <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 mb-6 shadow-sm">
                      <Info size={32} className="text-zinc-300 dark:text-zinc-500" />
                    </div>
                    <h2 className="text-xl font-serif text-zinc-900 dark:text-white mb-2">
                      No voices found
                    </h2>
                    <p className="text-zinc-500 dark:text-zinc-400 mb-6">
                      Try adjusting your filters or use AI Casting.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowVoiceFinder(true)}
                      className="px-4 py-2 bg-zinc-900 dark:bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-zinc-800 dark:hover:bg-indigo-500 transition-colors"
                    >
                      Open AI Casting
                    </button>
                  </div>
                </div>
              )}

              {!aiResult && filteredVoices.length > 0 && viewMode === 'carousel' && (
                <div className="absolute bottom-6 left-0 right-0 text-center pointer-events-none">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums tracking-widest uppercase bg-white/80 dark:bg-zinc-900/80 backdrop-blur-sm inline-block px-3 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800">
                    {activeIndex + 1} / {filteredVoices.length}
                  </p>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {showVoiceFinder && (
        <VoiceFinder
          voices={VOICE_DATA}
          onRecommendation={(rec) => {
            if (rec) {
              setAiResult(rec);
              setIsAiCardVisible(true);
              setFilters((prev) => ({ ...prev, search: '' }));
            }
            setShowVoiceFinder(false);
          }}
          onClose={() => setShowVoiceFinder(false)}
        />
      )}

      {aiResult && isAiCardVisible && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-zinc-900/60 backdrop-blur-sm animate-fade-in"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-result-title"
        >
          <div className="absolute inset-0" onClick={clearAiResult}></div>
          <div className="relative w-full max-w-5xl animate-slide-up max-h-[90vh] overflow-hidden rounded-2xl">
            <AiResultCard result={aiResult} voices={filteredVoices} onClose={clearAiResult} />
          </div>
        </div>
      )}
    </div>
  );
};

export default App;