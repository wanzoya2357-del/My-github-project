/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
*/

export interface VoiceAnalysis {
  gender: string;
  pitch: string;
  characteristics: string[];
  visualDescription: string;
}

export interface Voice {
  name: string;
  pitch: string;
  characteristics: string[];
  audioSampleUrl: string;
  fileUri: string;
  analysis: VoiceAnalysis;
  // Added for UI rendering
  imageUrl: string; 
}

export interface FilterState {
  gender: string | 'All';
  pitch: string | 'All';
  search: string;
}

export interface AiRecommendation {
  voiceNames: string[];
  systemInstruction: string;
  sampleText: string;
}

export type WorkspaceMode = 'library' | 'studio';

export type VoiceoverTone = 'conversational' | 'product' | 'documentary' | 'social';

export interface VoiceoverCue {
  id: string;
  startTime: string;
  endTime: string;
  startSeconds: number;
  endSeconds: number;
  visualCut: string;
  spokenLine: string;
  pauseAfter: string;
}

export interface VoiceoverScriptResult {
  title: string;
  summary: string;
  recommendedVoice: string;
  voiceDirection: string;
  cues: VoiceoverCue[];
}