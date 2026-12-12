/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { FilterState, WorkspaceMode } from '../types';
import { Search, Sparkles, ChevronDown, Mic, LayoutGrid, GalleryHorizontalEnd, Sun, Moon } from 'lucide-react';

interface FilterBarProps {
  workspaceMode: WorkspaceMode;
  onWorkspaceModeChange: (mode: WorkspaceMode) => void;
  filters: FilterState;
  onFilterChange: (newFilters: FilterState) => void;
  uniqueGenders: string[];
  uniquePitches: string[];
  onOpenAiCasting: () => void;
  viewMode: 'carousel' | 'grid';
  onViewModeChange: (mode: 'carousel' | 'grid') => void;
  isDarkMode: boolean;
  toggleTheme: () => void;
}

const FilterBar: React.FC<FilterBarProps> = ({
  workspaceMode,
  onWorkspaceModeChange,
  filters,
  onFilterChange,
  uniqueGenders,
  uniquePitches,
  onOpenAiCasting,
  viewMode,
  onViewModeChange,
  isDarkMode,
  toggleTheme,
}) => {
  const handleGenderChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    onFilterChange({ ...filters, gender: e.target.value });
  };

  const handlePitchChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    onFilterChange({ ...filters, pitch: e.target.value });
  };

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onFilterChange({ ...filters, search: e.target.value });
  };

  return (
    <header className="relative z-50 w-full bg-white/85 dark:bg-zinc-900/85 backdrop-blur-xl border-b border-zinc-200 dark:border-zinc-800 transition-colors duration-300 shrink-0">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16">
        <div className="flex items-center justify-between h-full gap-4">
          {/* Zone 1: Brand Title */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 bg-zinc-900 dark:bg-zinc-100 rounded-lg flex items-center justify-center shrink-0">
              <Mic size={16} className="text-white dark:text-zinc-900" />
            </div>
            <h1 className="hidden sm:block text-base font-bold tracking-tight text-zinc-900 dark:text-white font-display whitespace-nowrap">
              Remix Voice Library
            </h1>
          </div>

          {/* Zone 2: Navigation & Library Filters */}
          <div className="flex items-center gap-2 sm:gap-5 min-w-0">
            <nav aria-label="Primary" className="flex items-center gap-1 p-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 shrink-0">
              <button
                type="button"
                onClick={() => onWorkspaceModeChange('studio')}
                aria-current={workspaceMode === 'studio' ? 'page' : undefined}
                className={`px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  workspaceMode === 'studio'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                <span className="hidden sm:inline">Video Script Studio</span>
                <span className="sm:hidden">Video Studio</span>
              </button>
              <button
                type="button"
                onClick={() => onWorkspaceModeChange('library')}
                aria-current={workspaceMode === 'library' ? 'page' : undefined}
                className={`px-2.5 sm:px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  workspaceMode === 'library'
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                    : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                <span className="hidden sm:inline">Voice Library</span>
                <span className="sm:hidden">Voices</span>
              </button>
            </nav>

            {workspaceMode === 'library' && (
              <div className="hidden md:flex items-center gap-2 min-w-0">
                <div className="relative w-44">
                  <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-zinc-400">
                    <Search size={13} />
                  </div>
                  <label htmlFor="voice-search-input" className="sr-only">
                    Search voices
                  </label>
                  <input
                    id="voice-search-input"
                    type="text"
                    placeholder="Search voices..."
                    value={filters.search}
                    onChange={handleSearchChange}
                    className="block w-full pl-8 pr-2.5 py-1.5 bg-zinc-100 dark:bg-zinc-800 border border-transparent focus:bg-white dark:focus:bg-zinc-900 focus:border-indigo-300 dark:focus:border-indigo-700 rounded-lg text-xs text-zinc-900 dark:text-white placeholder-zinc-400 focus:outline-none transition-colors"
                  />
                </div>

                <div className="hidden xl:flex gap-2 shrink-0">
                  <div className="relative">
                    <label htmlFor="gender-filter" className="sr-only">
                      Filter by gender
                    </label>
                    <select
                      id="gender-filter"
                      value={filters.gender}
                      onChange={handleGenderChange}
                      className="appearance-none bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 py-1.5 pl-3 pr-7 rounded-lg text-xs font-medium focus:outline-none hover:bg-zinc-50 dark:hover:bg-zinc-700 cursor-pointer"
                    >
                      <option value="All">All Genders</option>
                      {uniqueGenders.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-zinc-400">
                      <ChevronDown size={12} />
                    </div>
                  </div>

                  <div className="relative">
                    <label htmlFor="pitch-filter" className="sr-only">
                      Filter by pitch
                    </label>
                    <select
                      id="pitch-filter"
                      value={filters.pitch}
                      onChange={handlePitchChange}
                      className="appearance-none bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 py-1.5 pl-3 pr-7 rounded-lg text-xs font-medium focus:outline-none hover:bg-zinc-50 dark:hover:bg-zinc-700 cursor-pointer"
                    >
                      <option value="All">All Pitches</option>
                      {uniquePitches.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-zinc-400">
                      <ChevronDown size={12} />
                    </div>
                  </div>
                </div>

                <div className="flex bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-lg border border-zinc-200 dark:border-zinc-700 shrink-0">
                  <button
                    type="button"
                    onClick={() => onViewModeChange('carousel')}
                    className={`p-1.5 rounded-md transition-colors ${
                      viewMode === 'carousel'
                        ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                    }`}
                    aria-label="Carousel View"
                    title="Carousel View"
                  >
                    <GalleryHorizontalEnd size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onViewModeChange('grid')}
                    className={`p-1.5 rounded-md transition-colors ${
                      viewMode === 'grid'
                        ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200'
                    }`}
                    aria-label="Grid View"
                    title="Grid View"
                  >
                    <LayoutGrid size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Zone 3: Primary Action & Theme Switch */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenAiCasting}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-zinc-900 dark:bg-indigo-600 hover:bg-zinc-800 dark:hover:bg-indigo-500 text-white rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles size={13} />
              <span className="hidden sm:inline">AI Casting Director</span>
              <span className="sm:hidden">Casting</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white transition-colors shrink-0"
              aria-label={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            >
              {isDarkMode ? <Sun size={14} /> : <Moon size={14} />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Library Filters Sub-bar */}
      {workspaceMode === 'library' && (
        <div className="xl:hidden border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/70">
          <div className="px-4 py-2 flex items-center gap-2 overflow-x-auto">
            <input
              type="text"
              placeholder="Search voices..."
              value={filters.search}
              onChange={handleSearchChange}
              aria-label="Search voices"
              className="md:hidden w-36 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-white py-1 px-2.5 rounded-md text-xs"
            />
            <select
              value={filters.gender}
              onChange={handleGenderChange}
              aria-label="Filter by gender"
              className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 py-1 px-2.5 rounded-md text-xs font-medium"
            >
              <option value="All">All Genders</option>
              {uniqueGenders.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <select
              value={filters.pitch}
              onChange={handlePitchChange}
              aria-label="Filter by pitch"
              className="bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 py-1 px-2.5 rounded-md text-xs font-medium"
            >
              <option value="All">All Pitches</option>
              {uniquePitches.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <div className="md:hidden flex bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-md border border-zinc-200 dark:border-zinc-700 ml-auto shrink-0">
              <button
                type="button"
                onClick={() => onViewModeChange('carousel')}
                className={`p-1 rounded ${
                  viewMode === 'carousel'
                    ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white'
                    : 'text-zinc-400'
                }`}
                aria-label="Carousel View"
              >
                <GalleryHorizontalEnd size={13} />
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange('grid')}
                className={`p-1 rounded ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-white'
                    : 'text-zinc-400'
                }`}
                aria-label="Grid View"
              >
                <LayoutGrid size={13} />
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};

export default FilterBar;