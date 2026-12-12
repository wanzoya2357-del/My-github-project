/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Upload,
  Film,
  Play,
  Pause,
  Square,
  Volume2,
  VolumeX,
  Copy,
  Check,
  Download,
  Loader2,
  AlertCircle,
  RotateCcw,
  Link as LinkIcon,
  Wand2,
} from 'lucide-react';
import { Voice, VoiceoverTone, VoiceoverScriptResult, VoiceoverCue } from '../types';
import {
  DEFAULT_VOICEOVER_PROMPT,
  UPLOAD_CHUNK_BYTES,
  CHUNKED_UPLOAD_THRESHOLD_BYTES,
  formatFileSize,
  validateVideoFile,
  formatTimestamp,
  getActiveCueIndex,
  getCuePacingStatus,
  exportToSrt,
  exportToMarkdown,
  exportToSpokenText,
} from '../lib/voiceoverScript';

interface VideoVoiceoverStudioProps {
  voices: Voice[];
}

type VideoSource =
  | { kind: 'none' }
  | { kind: 'file'; file: File; objectUrl: string; label: string }
  | { kind: 'sample'; sampleName: string; url: string; label: string }
  | { kind: 'youtube'; url: string; label: string };

const SAMPLE_CLIPS = [
  {
    id: 'studio_reel.mp4',
    title: 'Studio Desk Reveal',
    durationLabel: '10.1s · 4 visual cuts',
    url: '/samples/studio_reel.mp4',
  },
  {
    id: 'trail_cut.mp4',
    title: 'Mountain Trail Sequence',
    durationLabel: '9.0s · 3 visual cuts',
    url: '/samples/trail_cut.mp4',
  },
];

const TONE_OPTIONS: Array<{ id: VoiceoverTone; label: string }> = [
  { id: 'conversational', label: 'Conversational' },
  { id: 'product', label: 'Product' },
  { id: 'documentary', label: 'Documentary' },
  { id: 'social', label: 'Social Reel' },
];

const VideoVoiceoverStudio: React.FC<VideoVoiceoverStudioProps> = ({ voices }) => {
  const [source, setSource] = useState<VideoSource>({ kind: 'none' });
  const [youtubeInput, setYoutubeInput] = useState('');
  const [showYoutubeInput, setShowYoutubeInput] = useState(false);

  const [prompt, setPrompt] = useState(DEFAULT_VOICEOVER_PROMPT);
  const [tone, setTone] = useState<VoiceoverTone>('conversational');
  const [selectedVoice, setSelectedVoice] = useState<string>('Auto');

  const [isGenerating, setIsGenerating] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    uploadedBytes: number;
    totalBytes: number;
    percent: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [script, setScript] = useState<VoiceoverScriptResult | null>(null);

  // Video playback & upload refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isVideoPlaying, setIsVideoPlaying] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(false);
  const [isDragActive, setIsDragActive] = useState(false);

  // TTS audition state
  const [auditioningId, setAuditioningId] = useState<string | null>(null);
  const [playingTtsId, setPlayingTtsId] = useState<string | null>(null);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  // Copy feedback
  const [copiedType, setCopiedType] = useState<'md' | 'srt' | null>(null);

  // Clean up object URLs on source change or unmount
  useEffect(() => {
    return () => {
      if (source.kind === 'file') {
        URL.revokeObjectURL(source.objectUrl);
      }
    };
  }, [source]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      stopTtsAudio();
    };
  }, []);

  const stopTtsAudio = () => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
      audioElRef.current = null;
    }
    setPlayingTtsId(null);
  };

  const activeCueIndex = useMemo(() => {
    if (!script) return -1;
    return getActiveCueIndex(script.cues, currentTime);
  }, [script, currentTime]);

  const activeVoiceName = useMemo(() => {
    if (selectedVoice !== 'Auto') return selectedVoice;
    if (script?.recommendedVoice) return script.recommendedVoice;
    return voices[0]?.name || 'Kore';
  }, [selectedVoice, script, voices]);

  const handleFileSelect = (file: File | undefined) => {
    if (!file) return;
    const validationError = validateVideoFile(file);
    if (validationError) {
      setError(validationError);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setError(null);
    setScript(null);
    setUploadProgress(null);
    stopTtsAudio();
    setCurrentTime(0);
    setDuration(0);
    setIsVideoPlaying(false);

    const objectUrl = URL.createObjectURL(file);
    setSource({
      kind: 'file',
      file,
      objectUrl,
      label: file.name,
    });
    setShowYoutubeInput(false);
  };

  const handleLoadSample = (sample: (typeof SAMPLE_CLIPS)[number]) => {
    setError(null);
    setScript(null);
    stopTtsAudio();
    setCurrentTime(0);
    setDuration(0);
    setIsVideoPlaying(false);
    setSource({
      kind: 'sample',
      sampleName: sample.id,
      url: sample.url,
      label: sample.title,
    });
    setShowYoutubeInput(false);
  };

  const handleAttachYoutube = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = youtubeInput.trim();
    if (!/^https:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(trimmed)) {
      setError('Enter a valid https://youtube.com or https://youtu.be link.');
      return;
    }
    setError(null);
    setScript(null);
    stopTtsAudio();
    setSource({
      kind: 'youtube',
      url: trimmed,
      label: 'YouTube Video',
    });
    setShowYoutubeInput(false);
  };

  const handleResetSource = () => {
    abortControllerRef.current?.abort();
    stopTtsAudio();
    setSource({ kind: 'none' });
    setScript(null);
    setError(null);
    setUploadProgress(null);
    setCurrentTime(0);
    setDuration(0);
    setIsVideoPlaying(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCancelGeneration = () => {
    abortControllerRef.current?.abort();
  };

  const handleSeek = (seconds: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = Math.max(0, seconds);
    setCurrentTime(video.currentTime);
    if (video.paused) {
      video.play().catch(() => {});
    }
  };

  const toggleVideoPlay = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  };

  const handleGenerateScript = async () => {
    if (source.kind === 'none') {
      setError('Upload a video or pick a sample clip first.');
      return;
    }
    if (!prompt.trim()) {
      setError('Please enter instructions for the voiceover script.');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    let activeChunkUploadId: string | null = null;

    setIsGenerating(true);
    setUploadProgress(null);
    setError(null);
    setTtsError(null);
    stopTtsAudio();

    try {
      let response: Response;

      if (source.kind === 'file') {
        const validationError = validateVideoFile(source.file);
        if (validationError) {
          throw new Error(validationError);
        }

        if (source.file.size > CHUNKED_UPLOAD_THRESHOLD_BYTES) {
          const totalBytes = source.file.size;
          setUploadProgress({ uploadedBytes: 0, totalBytes, percent: 0 });

          const initRes = await fetch('/api/video-upload/init', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              fileName: source.file.name,
              mimeType: source.file.type || '',
              totalSize: totalBytes,
            }),
            signal: controller.signal,
          });
          const initData = await initRes.json().catch(() => ({}));
          if (!initRes.ok || !initData.uploadId) {
            throw new Error(initData.error || `Failed to start video upload (${initRes.status}).`);
          }

          const uploadId = String(initData.uploadId);
          activeChunkUploadId = uploadId;
          const chunkSize = Number(initData.chunkSize) || UPLOAD_CHUNK_BYTES;

          let offset = 0;
          while (offset < totalBytes) {
            const end = Math.min(offset + chunkSize, totalBytes);
            const chunkBlob = source.file.slice(offset, end);

            const chunkRes = await fetch('/api/video-upload/chunk', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/octet-stream',
                'x-upload-id': uploadId,
                'x-chunk-offset': String(offset),
              },
              body: chunkBlob,
              signal: controller.signal,
            });
            const chunkData = await chunkRes.json().catch(() => ({}));
            if (!chunkRes.ok) {
              throw new Error(chunkData.error || `Video chunk upload failed (${chunkRes.status}).`);
            }

            offset = end;
            setUploadProgress({
              uploadedBytes: offset,
              totalBytes,
              percent: Math.min(100, Math.round((offset / totalBytes) * 100)),
            });
          }

          setUploadProgress(null);
          activeChunkUploadId = null;

          response = await fetch('/api/video-voiceover', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              uploadId,
              prompt: prompt.trim(),
              tone,
              voiceName: selectedVoice,
            }),
            signal: controller.signal,
          });
        } else {
          const formData = new FormData();
          formData.append('video', source.file);
          formData.append('prompt', prompt.trim());
          formData.append('tone', tone);
          formData.append('voiceName', selectedVoice);
          response = await fetch('/api/video-voiceover', {
            method: 'POST',
            body: formData,
            signal: controller.signal,
          });
        }
      } else {
        const payload =
          source.kind === 'sample'
            ? { sampleName: source.sampleName, prompt: prompt.trim(), tone, voiceName: selectedVoice }
            : { youtubeUrl: source.url, prompt: prompt.trim(), tone, voiceName: selectedVoice };

        response = await fetch('/api/video-voiceover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
      }

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Failed to generate script (${response.status}).`);
      }

      setScript(data as VoiceoverScriptResult);
    } catch (err: any) {
      if (activeChunkUploadId) {
        fetch(`/api/video-upload/${encodeURIComponent(activeChunkUploadId)}`, { method: 'DELETE' }).catch(() => {});
      }
      if (err?.name === 'AbortError') {
        setError('Video upload or script generation was cancelled.');
      } else {
        setError(err?.message || 'Unable to generate voiceover script.');
      }
    } finally {
      abortControllerRef.current = null;
      setUploadProgress(null);
      setIsGenerating(false);
    }
  };

  const handleAuditionText = async (id: string, textToSpeak: string, syncWithVideo = false) => {
    if (playingTtsId === id) {
      stopTtsAudio();
      return;
    }
    if (!textToSpeak.trim()) return;

    stopTtsAudio();
    setAuditioningId(id);
    setTtsError(null);

    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: textToSpeak,
          voiceName: activeVoiceName,
          style: script?.voiceDirection || 'Natural, conversational delivery with crisp pauses',
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || 'Voice audition failed.');
      }

      const audio = new Audio(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
      audioElRef.current = audio;

      audio.onended = () => {
        setPlayingTtsId(null);
        audioElRef.current = null;
      };
      audio.onerror = () => {
        setTtsError('Could not play generated audio.');
        setPlayingTtsId(null);
      };

      if (syncWithVideo && videoRef.current) {
        videoRef.current.muted = true;
        setIsVideoMuted(true);
        videoRef.current.currentTime = 0;
        videoRef.current.play().catch(() => {});
      }

      await audio.play();
      setPlayingTtsId(id);
    } catch (err: any) {
      setTtsError(err?.message || 'Failed to audition voiceover.');
    } finally {
      setAuditioningId(null);
    }
  };

  const handleUpdateCueLine = (cueId: string, newLine: string) => {
    setScript((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        cues: prev.cues.map((c) => (c.id === cueId ? { ...c, spokenLine: newLine } : c)),
      };
    });
  };

  const handleCopy = (type: 'md' | 'srt') => {
    if (!script) return;
    const content = type === 'md' ? exportToMarkdown(script) : exportToSrt(script.cues);
    navigator.clipboard.writeText(content);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 2000);
  };

  const handleDownloadSrt = () => {
    if (!script) return;
    const srtContent = exportToSrt(script.cues);
    const blob = new Blob([srtContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(script.title || 'voiceover-script').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.srt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const effectiveDuration = useMemo(() => {
    if (duration > 0) return duration;
    if (script?.cues.length) {
      return Math.max(...script.cues.map((c) => c.endSeconds), 10);
    }
    return 10;
  }, [duration, script]);

  return (
    <section
      aria-label="Video Voiceover Script Studio"
      className="flex-1 overflow-y-auto custom-scrollbar"
    >
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-4 lg:py-6">
        {/* Studio Heading */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
          <div>
            <h2 className="text-2xl font-serif font-medium tracking-tight text-zinc-900 dark:text-white text-balance">
              Video Voiceover Script Studio
            </h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
              Load a video clip to generate a conversational voiceover timed to exact visual cuts, then audition it with any Gemini voice.
            </p>
          </div>
          {source.kind !== 'none' && (
            <button
              type="button"
              onClick={handleResetSource}
              className="self-start sm:self-auto inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw size={14} />
              <span>Change Video</span>
            </button>
          )}
        </div>

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 mt-5 items-start">
          {/* Left Column: Video Stage & Timeline */}
          <div className="lg:col-span-5 space-y-4">
            {source.kind === 'none' ? (
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
                {/* Dropzone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragActive(true);
                  }}
                  onDragLeave={() => setIsDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragActive(false);
                    handleFileSelect(e.dataTransfer.files?.[0]);
                  }}
                  className={`border border-dashed rounded-xl p-5 text-center transition-colors ${
                    isDragActive
                      ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30'
                      : 'border-zinc-300 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-950/50'
                  }`}
                >
                  <div className="w-10 h-10 mx-auto mb-3 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-600 dark:text-zinc-300">
                    <Upload size={18} />
                  </div>
                  <h3 className="text-sm font-medium text-zinc-900 dark:text-white">
                    Upload a video to script
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 mb-4">
                    MP4, WebM, or MOV up to 2 GB
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,video/*,.mp4,.webm,.mov,.m4v,.mkv"
                    onChange={(e) => handleFileSelect(e.target.files?.[0])}
                    className="sr-only"
                    id="video-upload-input"
                  />
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-indigo-600 hover:bg-zinc-800 dark:hover:bg-indigo-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                    >
                      Choose Video File
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowYoutubeInput((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                    >
                      <LinkIcon size={13} />
                      <span>YouTube Link</span>
                    </button>
                  </div>
                </div>

                {showYoutubeInput && (
                  <form onSubmit={handleAttachYoutube} className="flex gap-2">
                    <label htmlFor="youtube-url-input" className="sr-only">
                      YouTube video URL
                    </label>
                    <input
                      id="youtube-url-input"
                      type="url"
                      value={youtubeInput}
                      onChange={(e) => setYoutubeInput(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg bg-zinc-900 dark:bg-indigo-600 text-white text-xs font-medium hover:bg-zinc-800 dark:hover:bg-indigo-500 whitespace-nowrap shrink-0"
                    >
                      Load Link
                    </button>
                  </form>
                )}

                {/* Sample Clips */}
                <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800">
                  <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400 mb-2.5">
                    Or test immediately with a multi-cut sample clip:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {SAMPLE_CLIPS.map((sample) => (
                      <button
                        key={sample.id}
                        type="button"
                        onClick={() => handleLoadSample(sample)}
                        className="text-left p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-950/60 hover:border-zinc-400 dark:hover:border-zinc-600 hover:bg-white dark:hover:bg-zinc-800/80 transition-colors"
                      >
                        <div className="flex items-center gap-2 text-xs font-medium text-zinc-900 dark:text-white">
                          <Film size={13} className="text-indigo-600 dark:text-indigo-400 shrink-0" />
                          <span className="truncate">{sample.title}</span>
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 font-mono tabular-nums">
                          {sample.durationLabel}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
                {/* Video Viewport */}
                <div className="relative bg-zinc-950 aspect-video flex items-center justify-center">
                  {source.kind === 'youtube' ? (
                    <div className="p-6 text-center text-zinc-200 space-y-2">
                      <Film size={28} className="mx-auto text-indigo-400" />
                      <p className="text-sm font-medium">YouTube Video Attached</p>
                      <p className="text-xs text-zinc-400 break-all max-w-sm">{source.url}</p>
                    </div>
                  ) : (
                    <video
                      ref={videoRef}
                      src={source.kind === 'file' ? source.objectUrl : source.url}
                      controls
                      playsInline
                      muted={isVideoMuted}
                      onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                      onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
                      onPlay={() => setIsVideoPlaying(true)}
                      onPause={() => setIsVideoPlaying(false)}
                      onEnded={() => setIsVideoPlaying(false)}
                      className="w-full h-full object-contain"
                    />
                  )}
                </div>

                {/* Transport & Timecode Bar */}
                <div className="p-3.5 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-zinc-900 dark:text-white truncate">
                        {source.label}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums mt-0.5">
                        {formatTimestamp(currentTime)} / {formatTimestamp(effectiveDuration)}
                        {source.kind === 'file' ? ` · ${formatFileSize(source.file.size)}` : ''}
                      </p>
                    </div>

                    {source.kind !== 'youtube' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={toggleVideoPlay}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors whitespace-nowrap"
                          aria-label={isVideoPlaying ? 'Pause video' : 'Play video'}
                        >
                          {isVideoPlaying ? <Pause size={13} /> : <Play size={13} />}
                          <span>{isVideoPlaying ? 'Pause' : 'Play'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (videoRef.current) {
                              videoRef.current.muted = !isVideoMuted;
                            }
                            setIsVideoMuted((m) => !m);
                          }}
                          className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white transition-colors"
                          aria-label={isVideoMuted ? 'Unmute video' : 'Mute video'}
                        >
                          {isVideoMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Interactive Visual Cut Scrubber */}
                  {script && script.cues.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                        <span>Cut Timeline</span>
                        <span className="font-mono tabular-nums">{script.cues.length} cues</span>
                      </div>
                      <div className="flex w-full h-7 rounded-lg overflow-hidden border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 gap-px">
                        {script.cues.map((cue, idx) => {
                          const span = Math.max(0.5, cue.endSeconds - cue.startSeconds);
                          const widthPct = Math.max(6, (span / effectiveDuration) * 100);
                          const isActive = idx === activeCueIndex;
                          return (
                            <button
                              key={cue.id}
                              type="button"
                              onClick={() => handleSeek(cue.startSeconds)}
                              style={{ width: `${widthPct}%` }}
                              title={`${cue.startTime} – ${cue.endTime}: ${cue.visualCut}`}
                              aria-label={`Jump to cue ${idx + 1} at ${cue.startTime}`}
                              className={`h-full px-1.5 text-[11px] font-mono tabular-nums truncate transition-colors ${
                                isActive
                                  ? 'bg-indigo-600 text-white font-semibold'
                                  : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                              }`}
                            >
                              {cue.startTime}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Active Cue Live Readout */}
                  {script && activeCueIndex >= 0 && (
                    <div className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800">
                      <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums mb-1">
                        <span>
                          {script.cues[activeCueIndex].startTime} – {script.cues[activeCueIndex].endTime}
                        </span>
                        <span>{script.cues[activeCueIndex].visualCut}</span>
                      </div>
                      <p className="text-sm font-medium text-zinc-900 dark:text-white leading-relaxed">
                        "{script.cues[activeCueIndex].spokenLine}"
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Script Prompt & Voice Direction Form */}
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="voiceover-prompt"
                  className="text-xs font-semibold text-zinc-700 dark:text-zinc-200"
                >
                  Script Direction
                </label>
                {prompt !== DEFAULT_VOICEOVER_PROMPT && (
                  <button
                    type="button"
                    onClick={() => setPrompt(DEFAULT_VOICEOVER_PROMPT)}
                    className="text-xs text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
                  >
                    Reset default
                  </button>
                )}
              </div>

              <textarea
                id="voiceover-prompt"
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                disabled={isGenerating}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 p-2.5 text-[13px] text-zinc-900 dark:text-white placeholder-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-400 resize-none leading-snug"
              />

              {/* Tone Selector */}
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 block">
                  Pacing & Style
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800">
                  {TONE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTone(opt.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        tone === opt.id
                          ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-sm'
                          : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Voice Selection */}
              <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                <div className="flex-1 min-w-0">
                  <label
                    htmlFor="studio-voice-select"
                    className="text-xs font-medium text-zinc-500 dark:text-zinc-400 block mb-1.5"
                  >
                    Casting Voice
                  </label>
                  <select
                    id="studio-voice-select"
                    value={selectedVoice}
                    onChange={(e) => setSelectedVoice(e.target.value)}
                    disabled={isGenerating}
                    className="w-full rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  >
                    <option value="Auto">Auto-cast best match</option>
                    {voices.map((v) => (
                      <option key={v.name} value={v.name}>
                        {v.name} — {v.analysis.gender}, {v.pitch}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={handleGenerateScript}
                  disabled={isGenerating}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-zinc-900 dark:bg-indigo-600 hover:bg-zinc-800 dark:hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 size={16} className="animate-spin" />
                      <span>{uploadProgress ? `Uploading ${uploadProgress.percent}%...` : 'Watching Video...'}</span>
                    </>
                  ) : (
                    <>
                      <Wand2 size={16} />
                      <span>Generate Script</span>
                    </>
                  )}
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs"
                >
                  <AlertCircle size={15} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Timestamped Cue Sheet */}
          <div className="lg:col-span-7">
            {isGenerating ? (
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Loader2 size={18} className="animate-spin text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-zinc-900 dark:text-white">
                        {uploadProgress
                          ? `Uploading video · ${uploadProgress.percent}%`
                          : 'Analyzing visual cuts and pacing...'}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums mt-0.5">
                        {uploadProgress
                          ? `${formatFileSize(uploadProgress.uploadedBytes)} of ${formatFileSize(uploadProgress.totalBytes)}`
                          : 'Detecting scene timestamps and writing natural conversational beats.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelGeneration}
                    className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                </div>

                {uploadProgress && (
                  <div
                    role="progressbar"
                    aria-valuenow={uploadProgress.percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Video upload progress"
                    className="w-full h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden"
                  >
                    <div
                      className="h-full bg-indigo-600 dark:bg-indigo-500 transition-[width] duration-200"
                      style={{ width: `${uploadProgress.percent}%` }}
                    />
                  </div>
                )}

                <div className="space-y-3">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="h-24 rounded-xl bg-zinc-100 dark:bg-zinc-800/70 animate-pulse"
                    />
                  ))}
                </div>
              </div>
            ) : script ? (
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
                {/* Script Header & Export Controls */}
                <div className="p-6 border-b border-zinc-200 dark:border-zinc-800 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="space-y-1">
                      <h3 className="text-xl font-serif font-medium text-zinc-900 dark:text-white">
                        {script.title}
                      </h3>
                      <p className="text-sm text-zinc-500 dark:text-zinc-400">{script.summary}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleAuditionText('full-script', exportToSpokenText(script.cues), source.kind !== 'youtube')
                        }
                        disabled={auditioningId === 'full-script'}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-zinc-900 dark:bg-indigo-600 hover:bg-zinc-800 dark:hover:bg-indigo-500 text-white text-xs font-medium transition-colors whitespace-nowrap"
                      >
                        {auditioningId === 'full-script' ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : playingTtsId === 'full-script' ? (
                          <Square size={13} className="fill-current" />
                        ) : (
                          <Play size={13} className="fill-current" />
                        )}
                        <span>
                          {auditioningId === 'full-script'
                            ? 'Synthesizing...'
                            : playingTtsId === 'full-script'
                              ? 'Stop Audio'
                              : `Audition (${activeVoiceName})`}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopy('md')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors whitespace-nowrap"
                      >
                        {copiedType === 'md' ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                        <span>{copiedType === 'md' ? 'Copied' : 'Copy Script'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadSrt}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors whitespace-nowrap"
                      >
                        <Download size={13} />
                        <span>Export .SRT</span>
                      </button>
                    </div>
                  </div>

                  {/* Voice Direction Metadata (Unboxed typography) */}
                  <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                    <span>
                      Cast Voice: <strong className="text-zinc-900 dark:text-white font-medium">{activeVoiceName}</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{script.voiceDirection}</span>
                  </div>

                  {ttsError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 p-3 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs"
                    >
                      <AlertCircle size={14} className="shrink-0 mt-0.5" />
                      <span>{ttsError}</span>
                    </div>
                  )}
                </div>

                {/* Cue Rows */}
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {script.cues.map((cue: VoiceoverCue, idx: number) => {
                    const isActive = idx === activeCueIndex;
                    const pacing = getCuePacingStatus(cue);
                    const isAuditioningCue = auditioningId === cue.id;
                    const isPlayingCue = playingTtsId === cue.id;

                    return (
                      <div
                        key={cue.id}
                        className={`p-5 transition-colors ${
                          isActive
                            ? 'bg-indigo-50/60 dark:bg-indigo-950/25'
                            : 'hover:bg-zinc-50/70 dark:hover:bg-zinc-800/30'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                            <button
                              type="button"
                              onClick={() => handleSeek(cue.startSeconds)}
                              className={`font-mono tabular-nums font-medium px-2 py-1 rounded-md border transition-colors whitespace-nowrap ${
                                isActive
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700 hover:border-indigo-400'
                              }`}
                              title="Jump video to this cut"
                            >
                              {cue.startTime} – {cue.endTime}
                            </button>
                            <span className="text-zinc-700 dark:text-zinc-200 font-medium">
                              {cue.visualCut}
                            </span>
                            <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-600">
                              ·
                            </span>
                            <span
                              className={`font-mono tabular-nums ${
                                pacing.status === 'tight'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-zinc-500 dark:text-zinc-400'
                              }`}
                            >
                              {pacing.estimatedSeconds}s read / {pacing.windowSeconds}s cut
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleAuditionText(cue.id, cue.spokenLine, false)}
                            disabled={isAuditioningCue}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 transition-colors whitespace-nowrap shrink-0"
                            aria-label={`${isPlayingCue ? 'Stop' : 'Listen to'} cue ${idx + 1}`}
                          >
                            {isAuditioningCue ? (
                              <Loader2 size={12} className="animate-spin" />
                            ) : isPlayingCue ? (
                              <Square size={11} className="fill-current" />
                            ) : (
                              <Volume2 size={12} />
                            )}
                            <span>{isPlayingCue ? 'Stop' : 'Listen'}</span>
                          </button>
                        </div>

                        <label htmlFor={`cue-line-${cue.id}`} className="sr-only">
                          Spoken voiceover line for cue {idx + 1}
                        </label>
                        <textarea
                          id={`cue-line-${cue.id}`}
                          rows={2}
                          value={cue.spokenLine}
                          onChange={(e) => handleUpdateCueLine(cue.id, e.target.value)}
                          className="w-full bg-transparent border border-transparent hover:border-zinc-200 dark:hover:border-zinc-700 focus:border-indigo-400 dark:focus:border-indigo-600 focus:bg-white dark:focus:bg-zinc-950 rounded-lg px-2 py-1.5 -mx-2 text-base text-zinc-900 dark:text-zinc-100 leading-relaxed resize-none focus:outline-none transition-colors"
                        />

                        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                          Pause cue: {cue.pauseAfter}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-10 text-center space-y-3">
                <div className="w-12 h-12 mx-auto rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-400 dark:text-zinc-500">
                  <Film size={20} />
                </div>
                <h3 className="text-lg font-serif font-medium text-zinc-900 dark:text-white">
                  Your timestamped voiceover cue sheet will appear here
                </h3>
                <p className="text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto leading-relaxed">
                  Pick one of the multi-cut sample clips or upload your own video on the left, then click Generate Script to map punchy spoken lines to every visual cut.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};

export default VideoVoiceoverStudio;
