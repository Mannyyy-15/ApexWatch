import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, Play, RotateCw, X, Server, Globe, Users, Subtitles, ListVideo, Cast, Zap, FastForward, Gauge, RefreshCw, WifiOff } from 'lucide-react';
import { useAppContext } from '../context/AppContext';
import { tmdb } from '../utils/tmdb';
import { providersFor, getProvider, buildStreamUrl, getPreferredProviderId, rememberProvider, parsePlayerEvent } from '../config/streamProviders';
import { fetchTitle as fetchArchiveTitle } from '../utils/archive';
import { useTVBackHandler } from '../hooks/useTV';
import { firestoreService } from '../utils/firestore';
import { CastModal } from './CastModal';
import { CastRemoteControl } from './CastRemoteControl';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import { Capacitor } from '@capacitor/core';
import { StatusBar } from '@capacitor/status-bar';

export function VideoPlayer() {
 const { activeMovieId, setCurrentView, user, activeProfile, activeSeason, setActiveSeason, activeEpisode, setActiveEpisode, activeMediaType, activeParty, isPartyHost, leaveWatchParty, updatePartyState, goBack } = useAppContext();

 useTVBackHandler(() => {
 if (activeParty) {
 leaveWatchParty();
 } else {
 goBack();
 }
 });

 const [movie, setMovie] = useState(null);
 const [startTime, setStartTime] = useState(0);
 const [streamIndex, setStreamIndex] = useState(0);
 const videoRef = useRef(null);
 const [loading, setLoading] = useState(true);
 const [playerReady, setPlayerReady] = useState(false);
 const [isPortrait, setIsPortrait] = useState(window.innerHeight > window.innerWidth);
 const [savedProgress, setSavedProgress] = useState(null);
 const [showResumeToast, setShowResumeToast] = useState(false);
 const [selectedServer, setSelectedServer] = useState(() => getPreferredProviderId(activeMediaType === 'tv' ? 'tv' : 'movie'));
 const [showServerMenu, setShowServerMenu] = useState(false);
 const [showCastModal, setShowCastModal] = useState(false);
 const [activeCastSession, setActiveCastSession] = useState(null);

 // Watch Party & Custom Caption States
 const [localTime, setLocalTime] = useState(0);
 const [duration, setDuration] = useState(0);
 const [subStyles, setSubStyles] = useState({
 size: 'normal',
 color: '#ffffff',
 bgOpacity: '0.4'
 });
 const [showSubMenu, setShowSubMenu] = useState(false);

 // Episodes Sidebar States
 const [showEpisodesMenu, setShowEpisodesMenu] = useState(false);
 const [episodesList, setEpisodesList] = useState([]);
 const [fetchingEpisodes, setFetchingEpisodes] = useState(false);

 // Next Episode Countdown States
 const [countdown, setCountdown] = useState(15);
 const [showNextEpPopup, setShowNextEpPopup] = useState(false);
 const [cancelAutoPlay, setCancelAutoPlay] = useState(false);

 // Auto-hide controls state
 const [showControls, setShowControls] = useState(true);
 const controlsTimeoutRef = useRef(null);

  // Auto-fallback state
  const [autoSwitched, setAutoSwitched] = useState(false);
  const [showFallbackToast, setShowFallbackToast] = useState(false);

  // Pro Controls & Smart Actions
  const [hudToast, setHudToast] = useState(null);
  const [showSkipIntro, setShowSkipIntro] = useState(true);
  const [speed, setSpeed] = useState(1.0);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);

  // The speed control used to do nothing (it never reached the iframe). Native
  // archive playback can honour it.
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed, streamIndex, movie?.id]);
  const [doubleTapFeedback, setDoubleTapFeedback] = useState(null);
  const lastTapRef = useRef({ left: 0, right: 0 });

  const showHud = useCallback((text) => {
    setHudToast(text);
    setTimeout(() => setHudToast(null), 2000);
  }, []);

  // Refs for control handlers that run outside the React render cycle.
  const localTimeRef = useRef(0);
  const durationRef = useRef(0);
  const iframePausedRef = useRef(false);
  const mutedRef = useRef(false);
  const hostReportsTimeRef = useRef(false);
  const lastIframeSaveRef = useRef(0);
  const selectedServerRef = useRef(selectedServer);
  useEffect(() => { localTimeRef.current = localTime; }, [localTime]);
  useEffect(() => { durationRef.current = duration; }, [duration]);
  useEffect(() => { selectedServerRef.current = selectedServer; }, [selectedServer]);

  // Send a command to the embedded player. Hosts that listen apply it;
  // hosts that send nothing (Cinezo) ignore it and show the source's own UI.
  const postToPlayer = useCallback((payload, asString = false) => {
    const iframe = iframeRef.current;
    if (!iframe || !iframe.contentWindow) return false;
    try {
      iframe.contentWindow.postMessage(asString ? JSON.stringify(payload) : payload, '*');
      return true;
    } catch (_) {
      return false;
    }
  }, []);

  const handleSkipIntro = useCallback(() => {
    setShowSkipIntro(false);
    const video = videoRef.current;
    if (video) {
      const target = Math.min(video.duration || Infinity, (video.currentTime || 0) + 85);
      video.currentTime = target;
      setLocalTime(target);
      showHud('⚡ Skipped Intro (+85s)');
      return;
    }
    const server = selectedServerRef.current;
    const target = (localTimeRef.current || 0) + 85;
    if (server === 'trailer') {
      setStartTime(target);
      setLocalTime(target);
      showHud('⚡ Skipped Intro (+85s)');
      return;
    }
    const sent = postToPlayer({ type: 'player', action: 'seek', time: target });
    if (server === 'bingeapi') postToPlayer({ source: 'apex_sender', event: 'seek', info: target });
    showHud(sent && server !== 'cinezo' ? '⚡ Skip intro sent' : 'Skip is not available on this source');
  }, [showHud, postToPlayer]);

  const handleSeek = useCallback((delta) => {
    const video = videoRef.current;
    if (video) {
      const target = Math.max(0, Math.min(video.duration || Infinity, (video.currentTime || 0) + delta));
      video.currentTime = target;
      setLocalTime(target);
      showHud(delta > 0 ? `⏩ +${delta}s` : `⏪ ${delta}s`);
      return;
    }
    const server = selectedServerRef.current;
    const target = Math.max(0, (localTimeRef.current || 0) + delta);
    if (server === 'trailer') {
      setStartTime(target);
      setLocalTime(target);
      showHud(delta > 0 ? `⏩ +${delta}s` : `⏪ ${delta}s`);
      return;
    }
    const sent = postToPlayer({ type: 'player', action: 'seek', time: target });
    if (server === 'bingeapi') postToPlayer({ source: 'apex_sender', event: 'seek', info: target });
    if (sent && server !== 'cinezo') {
      setLocalTime(target);
      showHud(delta > 0 ? `⏩ +${delta}s` : `⏪ ${delta}s`);
    } else {
      showHud("Use the source player's seek bar");
    }
  }, [showHud, postToPlayer]);

  const togglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (video) {
      if (video.paused) {
        video.play().catch(() => {});
        iframePausedRef.current = false;
        showHud('Play');
      } else {
        video.pause();
        iframePausedRef.current = true;
        showHud('Pause');
      }
      return;
    }
    if (!iframeRef.current) return;
    const nextPaused = !iframePausedRef.current;
    iframePausedRef.current = nextPaused;
    if (selectedServerRef.current === 'trailer') {
      postToPlayer({ event: 'command', func: nextPaused ? 'pauseVideo' : 'playVideo', args: '' }, true);
    } else {
      postToPlayer({ type: 'player', action: nextPaused ? 'pause' : 'play' });
    }
    showHud(nextPaused ? 'Pause' : 'Play');
  }, [postToPlayer, showHud]);

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    const video = videoRef.current;
    if (video) {
      video.muted = next;
    } else if (selectedServerRef.current === 'trailer') {
      postToPlayer({ event: 'command', func: next ? 'mute' : 'unMute', args: '' }, true);
    } else {
      postToPlayer({ type: 'player', action: next ? 'mute' : 'unmute' });
    }
    showHud(next ? 'Muted' : 'Unmuted');
  }, [postToPlayer, showHud]);

  const handleDoubleTap = (side) => {
    const now = Date.now();
    const last = lastTapRef.current[side];
    if (now - last < 320) {
      // Double tap detected!
      setDoubleTapFeedback(side);
      setTimeout(() => setDoubleTapFeedback(null), 800);
      handleSeek(side === 'right' ? 10 : -10);
    }
    lastTapRef.current[side] = now;
  };

  // Gesture states
  const [brightness, setBrightness] = useState(1);
  const touchStartY = useRef(null);
  const currentBrightnessRef = useRef(1);

  const handleTouchStart = (e) => {
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchMoveBrightness = (e) => {
    if (touchStartY.current === null) return;
    const deltaY = touchStartY.current - e.touches[0].clientY;
    const sensitivity = 0.005;
    let newBright = currentBrightnessRef.current + (deltaY * sensitivity);
    newBright = Math.max(0.1, Math.min(newBright, 1)); // Clamp 0.1 to 1.0
    setBrightness(newBright);
    showHud(`🔆 Brightness: ${Math.round(newBright * 100)}%`);
  };

  const handleTouchMoveVolume = (e) => {
    if (touchStartY.current === null) return;
    const deltaY = touchStartY.current - e.touches[0].clientY;
    if (Math.abs(deltaY) > 20) {
      showHud(`🔊 Use device volume buttons`);
    }
  };

  const handleTouchEnd = () => {
    touchStartY.current = null;
    currentBrightnessRef.current = brightness;
  };

  // Global Keyboard Shortcuts Listener
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
      const key = e.key.toLowerCase();
      if (key === 'i') {
        handleSkipIntro();
      } else if (key === 'arrowright' || key === 'l') {
        handleSeek(10);
      } else if (key === 'arrowleft' || key === 'j') {
        handleSeek(-10);
      } else if (key === 's') {
        setShowServerMenu(prev => !prev);
      } else if (key === 'e' && movie?.type === 'tv') {
        setShowEpisodesMenu(prev => !prev);
      } else if (key === 'f') {
        if (!document.fullscreenElement) {
          document.documentElement.requestFullscreen?.().catch(() => {});
          showHud('🖥️ Fullscreen');
        } else {
          document.exitFullscreen?.().catch(() => {});
          showHud('Exit Fullscreen');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleSkipIntro, handleSeek, movie?.type, showHud]);

  // Backgrounding & Memory Release Handler for TV / Mobile
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        // App went to background (TV input switch or app minimized) -> pause audio/video playback
        const iframe = document.querySelector('.video-player-container iframe');
        if (iframe) {
          try {
            iframe.contentWindow?.postMessage('{"event":"command","func":"pauseVideo","args":""}', '*');
          } catch(e) {}
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Safe popup limiter: prevents popup spam without crashing embed scripts
  useEffect(() => {
    const originalOpen = window.open;
    const dummyWin = { closed: false, focus: () => {}, blur: () => {}, close: () => {}, postMessage: () => {} };
    window.open = function(url, target, features) {
      if (url && (String(url).includes('github.com') || String(url).includes('apex-watch') || String(url).includes('apk'))) {
        return originalOpen.apply(window, arguments);
      }
      return dummyWin;
    };
    return () => {
      window.open = originalOpen;
    };
  }, []);

 // Watch Party Iframe Ref
 const iframeRef = useRef(null);

  const resetControlsTimeout = useCallback(() => {
    setShowControls(true);
    if (controlsTimeoutRef.current) {
      clearTimeout(controlsTimeoutRef.current);
    }
    controlsTimeoutRef.current = setTimeout(() => {
      setShowControls(false);
    }, 4500);
  }, []);

  const toggleControls = useCallback((e) => {
    if (e && e.target && e.target.closest('button, [role="button"], input, select, .pointer-events-auto')) {
      return;
    }
    setShowControls(prev => {
      if (prev) {
        if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
        return false;
      } else {
        if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
        controlsTimeoutRef.current = setTimeout(() => {
          setShowControls(false);
        }, 4500);
        return true;
      }
    });
  }, []);

  useEffect(() => {
    resetControlsTimeout();
    return () => {
      if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    };
  }, [resetControlsTimeout]);

  // Reveal player controls on TV remote key activity
  useEffect(() => {
    const handleKeyActivity = () => {
      resetControlsTimeout();
    };
    window.addEventListener('keydown', handleKeyActivity);
    return () => window.removeEventListener('keydown', handleKeyActivity);
  }, [resetControlsTimeout]);

 // Fetch episodes when menu is opened or season changes
 useEffect(() => {
    if (movie?.type !== 'tv' || !activeMovieId || !activeSeason || !showEpisodesMenu) return;

    const fetchEpisodes = async () => {
      setFetchingEpisodes(true);
      try {
        const data = await tmdb.fetchTVSeasonDetails(activeMovieId, activeSeason);
        if (data && data.episodes) {
          setEpisodesList(data.episodes);
        }
      } catch (error) {
        console.error("Error fetching episodes:", error);
      } finally {
        setFetchingEpisodes(false);
      }
    };

    fetchEpisodes();
  }, [activeMovieId, activeSeason, movie?.type, showEpisodesMenu]);

  // Providers that can serve this title's type (movie / tv).
  const servers = providersFor(movie?.type || activeMediaType || 'movie');

  const [fallbackMessage, setFallbackMessage] = useState('');
  const [showSlowPrompt, setShowSlowPrompt] = useState(false);
  const watchdogTimerRef = useRef(null);
  // How many times we silently moved the user to another host for this
  // episode. Reset per title, not per host, so the chain actually completes.
  const autoHopsRef = useRef(0);
  // Real playback events (play / time) prove the host is actually playing.
  // The browser losing focus to a click inside the frame only proves the user
  // interacted with it. Random analytics messages prove nothing.
  const playbackConfirmedRef = useRef(false);
  const progressRef = useRef(0);
  const userEngagedRef = useRef(false);

  const advanceServer = useCallback(() => {
    // The trailer is a deliberate user choice, never part of the auto rotation.
    const list = providersFor(movie?.type || activeMediaType || 'movie').filter((s) => s.id !== 'trailer');
    const currentIndex = list.findIndex((s) => s.id === selectedServer);
    const next = list[(currentIndex + 1) % list.length];
    if (!next || next.id === selectedServer) return false;
    setSelectedServer(next.id);
    setShowSlowPrompt(false);
    setFallbackMessage(`That source didn't respond — trying ${next.label}…`);
    setShowFallbackToast(true);
    setTimeout(() => setShowFallbackToast(false), 4000);
    return true;
  }, [selectedServer, movie?.type, activeMediaType]);

  const handleIframeError = useCallback(() => {
    advanceServer();
  }, [advanceServer]);

  // Health watchdog. An iframe never fires `error` for a 403 or a "video not
  // found" page, and only some hosts report playback back to us, so the only
  // real signals are: playback progress, a postMessage from the frame, or the
  // parent window losing focus when the user clicks inside the frame.
  // Walk the host chain up to 3 times, then stop and ask.
  useEffect(() => {
    // Archive titles play in a native <video>; there is no embed host to rotate.
    if (movie?.source === 'archive') return;
    setShowSlowPrompt(false);
    playbackConfirmedRef.current = false;
    userEngagedRef.current = false;
    if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);

    // Clicking into a cross-origin iframe blurs the parent window — that means
    // the host drew something the user could click (Cinezo sends no events).
    const onBlur = () => { userEngagedRef.current = true; };
    window.addEventListener('blur', onBlur);

    const grace = selectedServer === 'cinezo' ? 25000 : 22000;
    watchdogTimerRef.current = setTimeout(() => {
      // progressRef is used instead of localTime because this effect must not
      // restart every time playback time changes.
      if (progressRef.current > 0 || playbackConfirmedRef.current || userEngagedRef.current) return;
      // Cinezo sends no postMessage events, so a playing iframe looks the same
      // as a stuck one from here. Never yank the user off the verified primary
      // host automatically — only offer the switch prompt.
      const canAutoHop = selectedServer !== 'cinezo';
      if (canAutoHop && autoHopsRef.current < 3 && advanceServer()) {
        autoHopsRef.current += 1;
      } else {
        setShowSlowPrompt(true);
      }
    }, grace);

    return () => {
      window.removeEventListener('blur', onBlur);
      if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);
    };
  }, [selectedServer, activeMovieId, activeSeason, activeEpisode]);

  // New title: the hop budget starts over and the clock goes back to zero.
  useEffect(() => {
    autoHopsRef.current = 0;
    setStreamIndex(0);
    setLocalTime(0);
    localTimeRef.current = 0;
  }, [activeMovieId, activeSeason, activeEpisode]);

  // Playback confirmed: remember this host and cancel the watchdog.
  useEffect(() => {
    progressRef.current = localTime;
    if (localTime > 0) {
      playbackConfirmedRef.current = true;
      setShowSlowPrompt(false);
      if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);
      if (selectedServer !== 'trailer') rememberProvider(selectedServer);
    }
  }, [localTime, selectedServer]);


 useEffect(() => {
 // Lock to landscape when player opens
 const lockLandscape = async () => {
  try {
  await ScreenOrientation.unlock();
  setIsPortrait(false);
  } catch (e) {
  // Only try Web API on native mobile platforms — desktop doesn't support it
  try {
  if (Capacitor.isNativePlatform() && window.screen?.orientation?.lock) {
  await window.screen.orientation.lock('landscape');
  setIsPortrait(false);
  }
  } catch (_) {}
  // If both fail, show the rotate button so user can tap manually
  }
 };

 lockLandscape();

 if (Capacitor.isNativePlatform()) {
 StatusBar.hide().catch(() => {});
 Capacitor.Plugins.AppPIP?.setPipEnabled({ enabled: true }).catch(() => {});
 }

 const checkOrientation = () => {
 setIsPortrait(window.innerHeight > window.innerWidth);
 if (Capacitor.isNativePlatform()) {
 StatusBar.hide().catch(() => {});
 }
 };
 window.addEventListener('resize', checkOrientation);
 window.addEventListener('orientationchange', checkOrientation);

 return () => {
 // Unlock orientation when player closes
 ScreenOrientation.lock({ orientation: 'portrait' }).catch(() => {
 try { window.screen?.orientation?.lock('portrait')?.catch(() => {}); } catch (_) {}
 });
 if (Capacitor.isNativePlatform()) {
 StatusBar.show().catch(() => {});
 Capacitor.Plugins.AppPIP?.setPipEnabled({ enabled: false }).catch(() => {});
 }
 window.removeEventListener('resize', checkOrientation);
 window.removeEventListener('orientationchange', checkOrientation);
 };
 }, []);

 useEffect(() => {
 if (!activeMovieId) return;

 const loadMovieAndProgress = async () => {
 setLoading(true);
 try {
 // Internet Archive titles are self-contained: no TMDB round trip, and the
 // MP4 list is resolved once.
 if (activeMediaType === 'archive') {
 const item = await fetchArchiveTitle(activeMovieId);
 if (!item) throw new Error('Archive title not found');
 setMovie(item);
 if (activeParty) setStartTime(activeParty.currentTime || 0);
 setPlayerReady(true);
 setLoading(false);
 return;
 }

 let data;
 if (activeMediaType === 'movie') {
 data = await tmdb.fetchMovieDetails(activeMovieId);
 if (!data || (!data.title && !data.id)) {
 data = await tmdb.fetchTVDetails(activeMovieId);
 }
 } else {
 data = await tmdb.fetchTVDetails(activeMovieId);
 if (!data || (!data.name && !data.id)) {
 data = await tmdb.fetchMovieDetails(activeMovieId);
 }
 }

 if (!data || (!data.id && !data.title && !data.name)) {
 throw new Error("Movie not found or failed to load from TMDB");
 }

 const formatted = tmdb.formatMovie(data);
 const trailer = data?.videos?.results?.find(v => v.type === 'Trailer' && v.site === 'YouTube');
 const runtimeMinutes = data?.runtime || data?.episode_run_time?.[0] || 0;
 setMovie({ ...formatted, trailerKey: trailer?.key || null, runtimeSeconds: runtimeMinutes * 60 });
 if (runtimeMinutes > 0) setDuration(prev => prev || runtimeMinutes * 60);

        // If joining a Watch Party, sync starting time from the active room
        if (activeParty) {
          setStartTime(activeParty.currentTime || 0);
        } else if (user && activeProfile) {
          try {
            const progress = await firestoreService.getWatchProgress(user.uid, activeProfile.id, activeMovieId);
            if (progress && progress.progressSeconds > 30) { 
              setSavedProgress(progress);
              setShowResumeToast(true);
              setTimeout(() => setShowResumeToast(false), 10000);
              if (progress.durationSeconds) setDuration(prev => prev || progress.durationSeconds);
            }
            
            // Save to history
            await firestoreService.saveWatchProgress(user.uid, activeProfile.id, formatted.id, {
              progressSeconds: progress?.progressSeconds || 0,
              durationSeconds: progress?.durationSeconds || 0,
              completed: progress?.completed || false,
              contentType: formatted.type,
              title: formatted.title,
              poster: formatted.poster,
              backdrop: formatted.backdrop,
              year: formatted.year,
              season: activeSeason,
              episode: activeEpisode,
              genres: formatted.tags || []
            });
          } catch (progressErr) {
            console.warn('Progress load warning (fallback to local):', progressErr);
          }
        }
        setPlayerReady(true);
      } catch (error) {
        console.error('Error loading movie for player:', error instanceof Error ? (error.stack || error.message) : JSON.stringify(error));
        setPlayerReady(true);
      } finally {
        setLoading(false);
      }
 };

 loadMovieAndProgress();
 }, [activeMovieId, user, activeProfile, activeParty?.partyCode]);

  // Handle messages and watch progress updates with high-efficiency throttling
  const lastSavedTimeRef = useRef(0);
  const lastThrottleTimeRef = useRef(0);

  useEffect(() => {
    if (!movie) return;

    const handleMessage = (event) => {
      try {
        const fromPlayer = iframeRef.current && event.source === iframeRef.current.contentWindow;
        let payload = event.data;
        if (typeof payload === 'string') {
          try {
            payload = JSON.parse(payload);
          } catch (_) {
            return;
          }
        }
        const evt = fromPlayer ? parsePlayerEvent(payload) : null;
        if (evt) {
          // A host that reports a dead source moves on immediately instead of
          // making the user wait for the watchdog.
          if (evt.kind === 'error') {
            if (!playbackConfirmedRef.current && autoHopsRef.current < 3 && advanceServer()) {
              autoHopsRef.current += 1;
            }
            return;
          }

          if (evt.kind === 'play' || evt.kind === 'time' || evt.kind === 'seek') {
            playbackConfirmedRef.current = true;
            if (evt.kind === 'time' || evt.kind === 'play') hostReportsTimeRef.current = true;
          }

          const eventName = evt.kind === 'time' ? 'timeupdate' : evt.kind;
          const currentTime = evt.currentTime;
          const videoDuration = evt.duration;
          const now = Date.now();
            
            // Throttle state update to at most once per 1.5s
            if (currentTime !== undefined && (now - lastThrottleTimeRef.current > 1500 || eventName === 'pause')) {
              lastThrottleTimeRef.current = now;
              setLocalTime(currentTime);
            }
            if (videoDuration !== undefined && videoDuration > 0 && duration === 0) {
              setDuration(videoDuration);
            }

            // If host, sync active plays/pauses to Firestore
            if (activeParty && isPartyHost) {
              if (eventName === 'pause') {
                updatePartyState({ isPlaying: false, currentTime });
              } else if (eventName === 'play') {
                updatePartyState({ isPlaying: true, currentTime });
              }
            }

            // Save watch progress at most once every 15 seconds or when paused
            if (user && activeProfile && currentTime !== undefined && (Math.abs(currentTime - lastSavedTimeRef.current) >= 15 || eventName === 'pause')) {
              lastSavedTimeRef.current = currentTime;
              firestoreService.saveWatchProgress(user.uid, activeProfile.id, movie.id, {
                progressSeconds: currentTime || 0,
                durationSeconds: videoDuration || duration || 0,
                completed: ((currentTime || 0) / (videoDuration || duration || 1)) >= 0.95,
                contentType: movie.type,
                title: movie.title,
                poster: movie.poster,
                backdrop: movie.backdrop,
                year: movie.year,
                season: activeSeason,
                episode: activeEpisode,
                genres: movie.tags || []
              }).catch(() => {});
            }
        }
      } catch (_) {}
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [movie?.id, user?.uid, activeProfile?.id, activeParty?.partyCode, isPartyHost, duration, activeSeason, activeEpisode, advanceServer]);

  // Iframe hosts that send no time events (Cinezo) get an estimated clock, so
  // progress, History and Continue Watching still work. Hosts that send real
  // events set hostReportsTimeRef and this clock stops.
  useEffect(() => {
    if (!movie || !playerReady) return;
    if (movie.source === 'archive' || movie.streams?.length > 0) return;
    hostReportsTimeRef.current = false;
    const base = Math.max(0, startTime || 0, localTimeRef.current || 0);
    lastIframeSaveRef.current = base;
    let elapsed = 0;
    const save = (seconds) => {
      if (!user || !activeProfile || seconds <= 0) return;
      const total = durationRef.current || movie.runtimeSeconds || 0;
      firestoreService.saveWatchProgress(user.uid, activeProfile.id, movie.id, {
        progressSeconds: seconds,
        durationSeconds: total,
        completed: total > 0 && seconds / total >= 0.95,
        contentType: movie.type,
        title: movie.title,
        poster: movie.poster,
        backdrop: movie.backdrop,
        year: movie.year,
        season: activeSeason,
        episode: activeEpisode,
        genres: movie.tags || []
      }).catch(() => {});
    };
    const timer = setInterval(() => {
      if (document.hidden || iframePausedRef.current || hostReportsTimeRef.current) return;
      elapsed += 1;
      const t = base + elapsed;
      localTimeRef.current = t;
      setLocalTime(t);
      if (t - lastIframeSaveRef.current >= 15) {
        lastIframeSaveRef.current = t;
        lastSavedTimeRef.current = t;
        save(t);
      }
    }, 1000);
    return () => {
      clearInterval(timer);
      save(localTimeRef.current);
    };
  }, [movie?.id, playerReady, selectedServer, activeSeason, activeEpisode, startTime, user?.uid, activeProfile?.id]);

  // Progress saving for native <video> playback (Archive).
  useEffect(() => {
    if (!movie || !playerReady) return;
    if (!(movie.source === 'archive' || movie.streams?.length > 0)) return;
    if (!user || !activeProfile) return;
    const t = localTime;
    if (t <= 0 || Math.abs(t - lastSavedTimeRef.current) < 15) return;
    lastSavedTimeRef.current = t;
    const total = durationRef.current || 0;
    firestoreService.saveWatchProgress(user.uid, activeProfile.id, movie.id, {
      progressSeconds: t,
      durationSeconds: total,
      completed: total > 0 && t / total >= 0.95,
      contentType: movie.type,
      title: movie.title,
      poster: movie.poster,
      backdrop: movie.backdrop,
      year: movie.year,
      season: activeSeason,
      episode: activeEpisode,
      genres: movie.tags || []
    }).catch(() => {});
  }, [localTime, movie?.id, playerReady, user?.uid, activeProfile?.id, activeSeason, activeEpisode]);

 // Host Watch Party Periodical Sync Effect
 useEffect(() => {
 if (!activeParty || !isPartyHost) return;
 
 const timer = setInterval(() => {
 if (localTime > 0) {
 updatePartyState({
 currentTime: localTime,
 isPlaying: true
 });
 }
 }, 4000);

 return () => clearInterval(timer);
 }, [activeParty?.partyCode, isPartyHost, localTime]);

 // Guest Watch Party Sync Effect
 useEffect(() => {
 if (!activeParty || isPartyHost) return;

 const iframe = iframeRef.current;
 if (!iframe || !iframe.contentWindow) return;

 // Sync Play/Pause
 if (activeParty.isPlaying) {
 iframe.contentWindow.postMessage({ type: 'player', action: 'play' }, '*');
 } else {
 iframe.contentWindow.postMessage({ type: 'player', action: 'pause' }, '*');
 }

 // Sync Seek (only if the time difference is greater than 3 seconds)
 if (activeParty.currentTime !== undefined && Math.abs(localTime - activeParty.currentTime) > 3) {
 iframe.contentWindow.postMessage({ type: 'player', action: 'seek', time: activeParty.currentTime }, '*');
 setLocalTime(activeParty.currentTime);
 }
 }, [activeParty?.isPlaying, activeParty?.currentTime, isPartyHost]);

 // Auto-Play countdown timer
 useEffect(() => {
 if (activeMediaType !== 'tv' || cancelAutoPlay || duration === 0) return;
 
 const remaining = duration - localTime;
 if (remaining > 0 && remaining < 15) {
 setShowNextEpPopup(true);
 } else {
 setShowNextEpPopup(false);
 }
 }, [localTime, duration, cancelAutoPlay, activeMediaType]);

 useEffect(() => {
 if (!showNextEpPopup || cancelAutoPlay) return;

 const interval = setInterval(() => {
 setCountdown(prev => {
 if (prev <= 1) {
 clearInterval(interval);
 handleNextEpisode();
 return 15;
 }
 return prev - 1;
 });
 }, 1000);

 return () => clearInterval(interval);
 }, [showNextEpPopup, cancelAutoPlay]);

 const handleNextEpisode = () => {
 setActiveEpisode(prev => prev + 1);
 setStartTime(0);
 setLocalTime(0);
 setDuration(0);
 setCountdown(15);
 setShowNextEpPopup(false);
 setPlayerReady(false);
 setTimeout(() => setPlayerReady(true), 200);
 };

 const handleClose = (e) => {
 if (e) e.stopPropagation();
 if (activeParty) {
 leaveWatchParty();
 } else {
 goBack();
 }
 };

 // Global shortcuts from MainLayout (Space / M / Esc).
 useEffect(() => {
 const handleGlobalShortcut = (e) => {
 const key = (e.detail?.key || '').toLowerCase();
 if (key === ' ' || key === 'spacebar' || e.detail?.code === 'Space') {
 togglePlayPause();
 } else if (key === 'm') {
 toggleMute();
 } else if (key === 'escape') {
 if (activeParty) leaveWatchParty(); else goBack();
 }
 };
 window.addEventListener('global_shortcut', handleGlobalShortcut);
 return () => window.removeEventListener('global_shortcut', handleGlobalShortcut);
 }, [togglePlayPause, toggleMute, activeParty, leaveWatchParty, goBack]);

 // Remote control commands sent from a phone to this TV receiver.
 useEffect(() => {
 const handleCastCommand = (e) => {
 const cmd = e.detail || {};
 const video = videoRef.current;
 if (cmd.command === 'PLAY') {
 iframePausedRef.current = false;
 if (video) video.play().catch(() => {});
 else postToPlayer({ type: 'player', action: 'play' });
 } else if (cmd.command === 'PAUSE') {
 iframePausedRef.current = true;
 if (video) video.pause();
 else postToPlayer({ type: 'player', action: 'pause' });
 } else if (cmd.command === 'SEEK') {
 const target = Math.max(0, Number(cmd.time) || 0);
 if (video) {
 video.currentTime = target;
 setLocalTime(target);
 } else if (selectedServerRef.current === 'trailer') {
 setStartTime(target);
 setLocalTime(target);
 } else {
 postToPlayer({ type: 'player', action: 'seek', time: target });
 setLocalTime(target);
 }
 } else if (cmd.command === 'NEXT_EPISODE' && movie?.type === 'tv') {
 setActiveEpisode(typeof cmd.episode === 'number' && cmd.episode > 0 ? cmd.episode : activeEpisode + 1);
 } else if (cmd.command === 'CHANGE_SERVER' && cmd.server) {
 setSelectedServer(cmd.server);
 }
 };
 window.addEventListener('apex_cast_command', handleCastCommand);
 return () => window.removeEventListener('apex_cast_command', handleCastCommand);
 }, [movie?.type, activeEpisode, postToPlayer, setActiveEpisode]);

 const handleManualRotate = async () => {
 try {
 if (isPortrait) {
 await ScreenOrientation.lock({ orientation: 'landscape' });
 setIsPortrait(false);
 } else {
 await ScreenOrientation.lock({ orientation: 'portrait' });
 setIsPortrait(true);
 }
 } catch (e) {
 try {
 if (Capacitor.isNativePlatform() && window.screen?.orientation?.lock) {
 if (isPortrait) {
 await window.screen.orientation.lock('landscape');
 setIsPortrait(false);
 } else {
 await window.screen.orientation.lock('portrait');
 setIsPortrait(true);
 }
 }
 } catch (_) {}
 }
 };

 if (loading || !movie) {
  return (
  <div className="fixed inset-0 bg-[#030303] z-50 flex flex-col items-center justify-center gap-6">
  {/* Animated Logo */}
  <div className="relative flex items-center justify-center">
  {/* Pulsing ring */}
  <div className="absolute w-28 h-28 rounded-full border border-accent/20 animate-ping" style={{ animationDuration: '2s' }} />
  <div className="absolute w-20 h-20 rounded-full border border-white/5" />
  {/* Logo */}
  <motion.div
  animate={{ scale: [1, 1.06, 1], opacity: [0.85, 1, 0.85] }}
  transition={{ duration: 2.5, repeat: Infinity, ease: 'easeInOut' }}
  className="w-16 h-16 rounded-2xl overflow-hidden shadow-2xl"
  >
  <img src="/logo.png" alt="ApexWatch" className="w-full h-full object-cover" />
  </motion.div>
  </div>
  {/* Loading text */}
  <div className="flex flex-col items-center gap-1.5">
  <motion.p
  initial={{ opacity: 0, y: 6 }}
  animate={{ opacity: 1, y: 0 }}
  transition={{ delay: 0.3 }}
  className="text-white/80 text-sm font-black uppercase tracking-[0.3em]"
  >
  ApexWatch
  </motion.p>
  <motion.div
  initial={{ width: 0 }}
  animate={{ width: '100%' }}
  transition={{ duration: 2.5, ease: 'easeInOut', repeat: Infinity }}
  className="h-[2px] bg-gradient-to-r from-transparent via-accent to-transparent rounded-full"
  style={{ maxWidth: '120px' }}
  />
  </div>
  </div>
  );
  }

  const getEmbedUrl = () => {
    if (!movie) return null;
    if (movie.source === 'archive') return null; // native <video>, not an embed
    return buildStreamUrl(getProvider(selectedServer), movie, activeSeason, activeEpisode, startTime);
  };

  const copyRoomCode = () => {
    if (activeParty) {
      navigator.clipboard.writeText(activeParty.partyCode);
      alert("Watch Party room code copied!");
    }
  };

  const embedUrl = getEmbedUrl();

  return (
    <motion.div 
      initial={{ opacity: 0 }} 
      animate={{ opacity: 1 }} 
      exit={{ opacity: 0 }} 
      className="fixed inset-0 z-50 bg-black flex items-center justify-center overflow-hidden video-player-container"
      style={{ filter: `brightness(${brightness})` }}
    >
      <div className="flex w-full h-full relative">
        {/* Left Side: Video Player Column */}
        <div className={`relative h-full transition-all duration-300 ${activeParty ? 'w-full md:w-[calc(100%-320px)]' : 'w-full'}`}>
          
          {playerReady && movie?.streams?.length > 0 && (
            <div className="absolute inset-0 w-full h-full bg-black">
              <video
                key={movie.streams[streamIndex]}
                ref={videoRef}
                src={movie.streams[streamIndex]}
                poster={movie.backdrop}
                controls
                autoPlay
                playsInline
                preload="metadata"
                className="w-full h-full"
                onTimeUpdate={(e) => {
                  setLocalTime(e.currentTarget.currentTime);
                  if (e.currentTarget.duration) setDuration(e.currentTarget.duration);
                }}
                onLoadedMetadata={(e) => {
                  if (startTime > 0 && startTime < e.currentTarget.duration) {
                    e.currentTarget.currentTime = startTime;
                  }
                }}
                onError={() => {
                  // The archive often has several encodes; try the next one
                  // before showing a failure.
                  if (streamIndex + 1 < movie.streams.length) setStreamIndex((i) => i + 1);
                  else setShowSlowPrompt(true);
                }}
              />
            </div>
          )}

          {playerReady && embedUrl && (
            <motion.div 
              initial={{ opacity: 0 }} 
              animate={{ opacity: 1 }} 
              className="absolute inset-0 w-full h-full"
            >              <iframe 
                key={embedUrl}
                ref={iframeRef}
                src={embedUrl} 
                className="w-full h-full border-none" 
                allowFullScreen={true}
                allow="autoplay *; encrypted-media *; picture-in-picture *; fullscreen *; presentation *; accelerometer *; gyroscope *; clipboard-write *"
                referrerPolicy="no-referrer"
                title={movie?.title || 'Player'}
                onError={handleIframeError}
              />
            </motion.div>
          )}

          {/* Nothing playable: never leave a black screen. */}
          {playerReady && !embedUrl && !(movie?.streams?.length > 0) && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-8 text-center">
              <WifiOff size={40} className="text-white/25" />
              <h3 className="text-white font-black text-lg uppercase tracking-wider">No source answered for this title</h3>
              <p className="text-white/50 text-sm max-w-sm">
                Every configured source failed. Switch source from the menu, or play the trailer.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {movie?.trailerKey && (
                  <button
                    onClick={() => setSelectedServer('trailer')}
                    className="flex items-center gap-2 px-6 py-3 bg-accent text-white font-black text-xs uppercase tracking-wider rounded-xl hover:bg-accent-hover"
                  >
                    <Play size={14} fill="currentColor" /> Play trailer
                  </button>
                )}
                <button
                  onClick={() => setShowServerMenu(true)}
                  className="flex items-center gap-2 px-6 py-3 bg-white/10 border border-white/15 text-white font-black text-xs uppercase tracking-wider rounded-xl hover:bg-white/15"
                >
                  <Server size={14} /> Choose source
                </button>
              </div>
            </div>
          )}

          {/* Top Hover & Tap Area (Non-blocking: middle of screen is 100% click-through for player play/pause) */}
          <div 
            className="absolute top-0 left-0 right-0 h-24 z-30 pointer-events-none"
            onMouseMove={resetControlsTimeout}
          />

          {/* Left Swipe Zone (Brightness) */}
          <div 
            className="absolute top-24 bottom-24 left-0 w-[15%] z-30 pointer-events-auto"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMoveBrightness}
            onTouchEnd={handleTouchEnd}
            onClick={() => handleDoubleTap('left')}
          />

          {/* Right Swipe Zone (Volume Info) */}
          <div 
            className="absolute top-24 bottom-24 right-0 w-[15%] z-30 pointer-events-auto"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMoveVolume}
            onTouchEnd={handleTouchEnd}
            onClick={() => handleDoubleTap('right')}
          />

          {/* Floating Top Controls Toggle Pill (Allows 1-tap toggle without blocking video center) */}
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 pointer-events-auto">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowControls(prev => !prev);
              }}
              className="px-3.5 py-1 bg-black/70 hover:bg-black/90 backdrop-blur-xl border border-white/15 rounded-full text-[10px] font-bold text-white/70 hover:text-white transition-all shadow-lg flex items-center gap-1.5 cursor-pointer active:scale-95"
              title="Toggle Controls & Server Menu"
            >
              <Server size={12} className="text-accent" />
              <span>{showControls ? 'Hide Controls' : 'Servers & Controls'}</span>
            </button>
          </div>
          {/* Top-Left Controls: Back */}
          <AnimatePresence>
            {showControls && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
                className="absolute top-6 left-6 pointer-events-auto z-50"
              >
                <button
                  onClick={(e) => { e.stopPropagation(); handleClose(e); }}
                  tabIndex={0}
                  className="w-12 h-12 bg-black/60 backdrop-blur-md rounded-full border border-white/15 flex items-center justify-center text-white hover:bg-white hover:text-black transition-all shadow-lg cursor-pointer tv-focusable"
                  title="Go Back"
                >
                  <ArrowLeft size={22} />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Top-Right Controls: Cast, Server, Episodes, Rotate */}
          <AnimatePresence>
            {showControls && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.2 }}
                className="absolute top-6 right-6 pointer-events-auto z-50 flex items-center gap-2.5"
              >
                <button
                  onClick={(e) => { e.stopPropagation(); setShowSubMenu(true); }}
                  tabIndex={0}
                  className="flex items-center gap-1.5 bg-black/60 backdrop-blur-md p-3 rounded-full border border-white/15 text-white hover:bg-white hover:text-black transition-all shadow-xl cursor-pointer tv-focusable"
                  title="Subtitles"
                >
                  <Subtitles size={17} />
                </button>

                {/* Playback Speed Switcher */}
                <div className="relative">
                  <button
                    onClick={(e) => { e.stopPropagation(); setShowSpeedMenu(prev => !prev); }}
                    tabIndex={0}
                    className="flex items-center gap-1 bg-black/60 backdrop-blur-md px-3 py-2 rounded-full border border-white/15 text-white hover:bg-white hover:text-black transition-all shadow-xl cursor-pointer tv-focusable font-bold text-[11px]"
                    title="Playback Speed"
                  >
                    <Gauge size={15} />
                    <span>{speed}x</span>
                  </button>

                  <AnimatePresence>
                    {showSpeedMenu && (
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.95 }}
                        className="absolute top-12 right-0 bg-[#0e0e0e]/95 backdrop-blur-xl border border-white/15 rounded-2xl p-1.5 shadow-2xl z-50 flex flex-col gap-1 w-24"
                      >
                        {[0.75, 1.0, 1.25, 1.5, 2.0].map((s) => (
                          <button
                            key={s}
                            onClick={() => {
                              setSpeed(s);
                              setShowSpeedMenu(false);
                              if (videoRef.current) {
                                videoRef.current.playbackRate = s;
                                showHud(`Speed: ${s}x`);
                              } else if (selectedServer === 'trailer') {
                                postToPlayer({ type: 'player', action: 'speed', value: s });
                                showHud(`Speed: ${s}x`);
                              } else {
                                postToPlayer({ type: 'player', action: 'speed', value: s });
                                showHud('Use the source player for speed');
                              }
                            }}
                            className={`py-1.5 px-3 rounded-xl text-xs font-bold transition-all text-left cursor-pointer ${speed === s ? 'bg-accent text-white' : 'text-white/70 hover:bg-white/10 hover:text-white'}`}
                          >
                            {s}x {s === 1.0 && '(Normal)'}
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <button
                  onClick={(e) => { e.stopPropagation(); setShowCastModal(true); }}
                  tabIndex={0}
                  className="flex items-center gap-1.5 bg-black/60 backdrop-blur-md p-3 rounded-full border border-white/15 text-white hover:bg-accent hover:border-accent transition-all shadow-xl cursor-pointer tv-focusable"
                  title="Cast to TV"
                >
                  <Cast size={18} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); setShowServerMenu(true); }}
                  tabIndex={0}
                  className="flex items-center gap-1.5 bg-black/60 backdrop-blur-md p-3 rounded-full border border-white/15 text-white hover:bg-white hover:text-black transition-all shadow-xl cursor-pointer tv-focusable"
                  title="Select Server"
                >
                  <Server size={18} />
                </button>
                {movie?.type === 'tv' && (
                  <button
                    onClick={(e) => { e.stopPropagation(); setShowEpisodesMenu(true); }}
                    tabIndex={0}
                    className="flex items-center gap-1.5 bg-black/60 backdrop-blur-md px-3.5 py-2 rounded-full border border-white/15 text-white hover:bg-white hover:text-black transition-all shadow-xl cursor-pointer tv-focusable"
                    title="Episodes"
                  >
                    <ListVideo size={16} />
                    <span className="font-bold text-[11px] uppercase tracking-wider hidden sm:inline">
                      Episodes
                    </span>
                  </button>
                )}
                {Capacitor.isNativePlatform() && (
                  <button
                    onClick={(e) => { e.stopPropagation(); handleManualRotate(); }}
                    tabIndex={0}
                    className="flex items-center gap-1.5 bg-black/70 backdrop-blur-md px-3.5 py-2 rounded-full border border-white/15 text-white hover:bg-white/20 transition-all shadow-xl cursor-pointer tv-focusable"
                  >
                    <RotateCw size={15} className="text-accent" />
                    <span className="font-bold text-[11px] uppercase tracking-wider hidden sm:inline">
                      {isPortrait ? 'Landscape' : 'Portrait'}
                    </span>
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Double Tap Zones for Mobile Seeking */}
          <div 
            className="md:hidden absolute top-24 bottom-24 left-0 w-1/4 z-20 pointer-events-auto"
            onClick={() => handleDoubleTap('left')}
          >
            {doubleTapFeedback === 'left' && (
              <div className="h-full flex items-center justify-center">
                <div className="p-3.5 bg-black/80 backdrop-blur-md rounded-2xl border border-white/20 text-white font-black text-xs animate-ping">
                  ⏪ -10s
                </div>
              </div>
            )}
          </div>

          <div 
            className="md:hidden absolute top-24 bottom-24 right-0 w-1/4 z-20 pointer-events-auto"
            onClick={() => handleDoubleTap('right')}
          >
            {doubleTapFeedback === 'right' && (
              <div className="h-full flex items-center justify-center">
                <div className="p-3.5 bg-black/80 backdrop-blur-md rounded-2xl border border-white/20 text-white font-black text-xs animate-ping">
                  ⏩ +10s
                </div>
              </div>
            )}
          </div>

          {/* Floating Skip Intro Action Pill */}
          <AnimatePresence>
            {showSkipIntro && (
              <motion.div
                initial={{ opacity: 0, y: 30, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 30, scale: 0.9 }}
                className="absolute bottom-8 left-6 z-[60] pointer-events-auto"
              >
                <button
                  onClick={handleSkipIntro}
                  className="px-4 py-2.5 bg-black/80 hover:bg-accent/90 backdrop-blur-xl border border-white/20 hover:border-accent text-white rounded-2xl flex items-center gap-2 shadow-[0_0_25px_rgba(0,0,0,0.8)] font-black text-xs uppercase tracking-wider transition-all active:scale-95 cursor-pointer tv-focusable group"
                  title="Skip Intro (+85 seconds)"
                >
                  <Zap size={15} className="text-accent group-hover:text-white animate-pulse" />
                  <span>Skip Intro (+85s)</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Centered HUD Toast for Shortcuts & Gestures */}
          <AnimatePresence>
            {hudToast && (
              <motion.div
                initial={{ opacity: 0, scale: 0.8, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.8, y: -20 }}
                className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 z-[80] pointer-events-none"
              >
                <div className="bg-black/90 backdrop-blur-2xl border border-white/25 px-6 py-3 rounded-2xl shadow-2xl flex items-center gap-2.5">
                  <span className="text-white text-sm md:text-base font-black uppercase tracking-wider">{hudToast}</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Guest Synced Pause Blur Overlay */}
          {activeParty && !activeParty.isPlaying && !isPartyHost && (
            <div className="absolute inset-0 z-40 bg-black/75 backdrop-blur-md flex flex-col items-center justify-center pointer-events-auto text-center p-6">
              <div className="w-20 h-20 bg-accent/10 rounded-full flex items-center justify-center mb-6 border border-accent/20 animate-pulse">
                <Play size={36} className="text-accent ml-1" />
              </div>
              <h3 className="text-2xl font-black uppercase tracking-widest italic text-white mb-2">Watch Party Paused</h3>
              <p className="text-white/40 text-sm max-w-xs font-semibold">The host has paused streaming. Sync will resume automatically.</p>
            </div>
          )}

          {/* Netflix-style Next Episode Auto-Play Countdown Popup */}
          <AnimatePresence>
            {showNextEpPopup && (
              <motion.div
                initial={{ opacity: 0, y: 50, scale: 0.9 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 50, scale: 0.9 }}
                className="absolute bottom-24 right-8 z-[60] pointer-events-auto bg-[#0a0a0a]/95 border border-white/10 rounded-2xl p-5 w-72 border-r-4 border-r-accent"
              >
                <h4 className="text-[10px] font-black text-accent uppercase tracking-widest mb-1.5">Next Episode playing</h4>
                <p className="text-white font-bold text-sm mb-3">Season {activeSeason}, Episode {activeEpisode + 1}</p>
                <div className="flex items-center justify-between gap-3">
                  <button 
                    onClick={handleNextEpisode}
                    className="flex-1 py-2 px-3 bg-accent text-white font-black text-[10px] uppercase tracking-wider rounded-lg active:scale-95 transition-all cursor-pointer"
                  >
                    Play Now ({countdown}s)
                  </button>
                  <button 
                    onClick={() => setCancelAutoPlay(true)}
                    className="py-2 px-3 bg-white/5 hover:bg-white/10 text-white/60 hover:text-white font-black text-[10px] uppercase tracking-wider rounded-lg transition-all cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Resume Playback Toast */}
          <AnimatePresence>
            {showResumeToast && savedProgress && (
              <motion.div
                initial={{ opacity: 0, x: 50, scale: 0.9 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 50, scale: 0.9 }}
                className="absolute top-24 right-6 z-[70] pointer-events-auto"
              >
                <button 
                  onClick={() => {
                    const target = savedProgress.progressSeconds || 0;
                    setStartTime(target);
                    setLocalTime(target);
                    localTimeRef.current = target;
                    if (videoRef.current) {
                      setPlayerReady(false);
                      setTimeout(() => setPlayerReady(true), 200);
                    } else if (selectedServer === 'trailer') {
                      // The URL changes with startTime, so the frame reloads there.
                    } else {
                      postToPlayer({ type: 'player', action: 'seek', time: target });
                      showHud('Resume sent to source player');
                    }
                    setShowResumeToast(false);
                  }}
                  className="bg-black/90 backdrop-blur-2xl border border-white/20 p-4 rounded-2xl flex items-center gap-4 hover:bg-white/10 transition-all group border-l-4 border-l-red-600"
                >
                  <div className="w-10 h-10 bg-red-600 rounded-xl flex items-center justify-center text-white group-hover:scale-110 transition-transform">
                    <Play size={20} fill="currentColor" className="ml-1" />
                  </div>
                  <div className="text-left pr-4">
                    <p className="text-white font-black text-[10px] uppercase tracking-widest mb-0.5 opacity-50">Resume Playback?</p>
                    <p className="text-white text-sm font-bold">
                      Last watched at {Math.floor(savedProgress.progressSeconds / 60)}:{(Math.floor(savedProgress.progressSeconds % 60)).toString().padStart(2, '0')}
                    </p>
                  </div>
                  <div 
                    onClick={(e) => { e.stopPropagation(); setShowResumeToast(false); }}
                    className="p-2 hover:bg-white/10 rounded-full text-white/30 hover:text-white transition-all ml-2"
                  >
                    <X size={16} />
                  </div>
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Slow Server Response / Buffering Watchdog Alert */}
          <AnimatePresence>
            {showSlowPrompt && (
              <motion.div
                initial={{ opacity: 0, y: 30, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 30, scale: 0.95 }}
                className="absolute bottom-24 left-1/2 -translate-x-1/2 z-[70] pointer-events-auto w-[90%] max-w-md"
              >
                <div className="bg-[#0e0e0e]/95 backdrop-blur-2xl border border-yellow-500/30 rounded-2xl p-4 shadow-[0_0_35px_rgba(234,179,8,0.2)] flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-yellow-500/10 border border-yellow-500/30 flex items-center justify-center text-yellow-500 flex-shrink-0">
                      <RefreshCw size={20} className="animate-spin" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-white text-xs font-black uppercase tracking-wider">This server isn't responding</h4>
                      <p className="text-white/60 text-[10px] truncate">Try another source, or watch the official trailer.</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                      onClick={advanceServer}
                      className="py-2 px-3 bg-yellow-500 hover:bg-yellow-400 text-black font-black text-[10px] uppercase tracking-wider rounded-xl transition-all cursor-pointer active:scale-95 shadow-md"
                    >
                      Next Source
                    </button>
                    {movie?.trailerKey && (
                      <button
                        onClick={() => { setShowSlowPrompt(false); setSelectedServer('trailer'); }}
                        className="p-2 hover:bg-white/10 text-white/60 hover:text-white rounded-lg transition-all cursor-pointer"
                        title="Play trailer instead"
                      >
                        <Play size={16} />
                      </button>
                    )}
                    <button
                      onClick={() => setShowSlowPrompt(false)}
                      className="p-2 hover:bg-white/10 text-white/40 hover:text-white rounded-lg transition-all cursor-pointer"
                      title="Keep waiting"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Auto-Fallback Toast */}
          <AnimatePresence>
            {showFallbackToast && (
              <motion.div
                initial={{ opacity: 0, y: -20, x: '-50%' }}
                animate={{ opacity: 1, y: 0, x: '-50%' }}
                exit={{ opacity: 0, y: -20, x: '-50%' }}
                className="absolute top-6 left-1/2 z-[70] pointer-events-none"
              >
                <div className="bg-black/90 backdrop-blur-2xl border border-white/20 px-6 py-3 rounded-full flex items-center gap-3 shadow-2xl">
                  <Server size={18} className="text-yellow-500 animate-pulse" />
                  <span className="text-white text-xs font-bold uppercase tracking-wider">{fallbackMessage}</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Right Side: Watch Party Sidebar */}
        {activeParty && (
          <div className="hidden md:flex w-80 h-full bg-[#080808]/95 border-l border-white/10 flex-col p-6 justify-between relative z-40">
            <div className="space-y-6">
              <div className="pb-4 border-b border-white/5">
                <div className="flex items-center gap-2 mb-1">
                  <Users size={20} className="text-accent" />
                  <h3 className="text-lg font-black uppercase tracking-wider italic text-white">Watch Party</h3>
                </div>
                <p className="text-[10px] text-white/40 uppercase font-black tracking-widest">Co-streaming room</p>
              </div>

              {/* Room Code Info Box */}
              <div className="p-4 bg-white/5 border border-white/5 rounded-2xl flex flex-col items-center justify-center text-center">
                <span className="text-[9px] font-black text-white/30 uppercase tracking-widest mb-1.5">Invite Room Code</span>
                <h4 className="text-2xl font-black tracking-widest text-accent font-mono mb-3">{activeParty.partyCode}</h4>
                <button 
                  onClick={copyRoomCode}
                  className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-white text-[9px] font-black uppercase tracking-wider rounded-lg transition-all active:scale-95 cursor-pointer"
                >
                  Copy Code
                </button>
              </div>

              {/* Members Joined List */}
              <div className="space-y-3">
                <h5 className="text-[9px] font-black text-white/40 uppercase tracking-widest">Members ({activeParty.members?.length || 1})</h5>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1 hide-scrollbar">
                  {activeParty.members?.map((member, idx) => (
                    <div key={idx} className="flex items-center justify-between p-2 rounded-xl bg-white/3 border border-white/5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-full overflow-hidden border border-white/15">
                          <img src={member.avatar} alt="" className="w-full h-full object-cover" />
                        </div>
                        <span className="text-xs font-bold text-white truncate">{member.name}</span>
                      </div>
                      {activeParty.hostId === user?.uid && idx === 0 ? (
                        <span className="text-[7px] font-black bg-accent text-white py-0.5 px-1.5 rounded uppercase tracking-wider">Host</span>
                      ) : (
                        <span className="text-[7px] font-black bg-white/10 text-white/60 py-0.5 px-1.5 rounded uppercase tracking-wider">Member</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer Control: Leave Room */}
            <div className="space-y-4">
              <div className="p-3 bg-white/5 border border-white/5 rounded-2xl flex items-center gap-2.5 text-[9px] text-white/40 font-black uppercase tracking-wide">
                <div className="w-2.5 h-2.5 rounded-full bg-green-500 animate-ping"></div>
                <span>Party Session Active</span>
              </div>
              <button 
                onClick={handleClose}
                className="w-full py-3.5 bg-accent hover:bg-red-700 text-white font-black uppercase tracking-widest text-[10px] rounded-xl transition-all active:scale-95 cursor-pointer"
              >
                Leave Watch Party
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Sliding Server Switcher Drawer */}
      <AnimatePresence>
        {showServerMenu && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowServerMenu(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm z-[70] pointer-events-auto"
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 26, stiffness: 220 }}
              className="absolute top-0 right-0 bottom-0 w-80 md:w-96 max-h-screen bg-[#080808]/95 backdrop-blur-2xl border-l border-white/10 z-[80] p-4 md:p-6 landscape:p-3 landscape:w-80 flex flex-col pointer-events-auto justify-between overflow-hidden"
            >
              <div className="space-y-3 landscape:space-y-2 flex-1 overflow-hidden flex flex-col min-h-0">
                <div className="flex items-center justify-between pb-2.5 md:pb-4 border-b border-white/5 flex-shrink-0">
                  <div className="flex items-center gap-2">
                    <Server size={18} className="text-accent" />
                    <h3 className="text-base md:text-lg font-black uppercase tracking-wider italic">Stream Sources</h3>
                  </div>
                  <button 
                    onClick={() => setShowServerMenu(false)} 
                    className="p-1 hover:bg-white/10 rounded-full transition-all cursor-pointer text-white/50 hover:text-white"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="hidden sm:block p-3 bg-white/5 rounded-xl border border-white/5 text-[11px] text-white/60 space-y-1 leading-relaxed flex-shrink-0">
                  <div className="flex items-center gap-1.5 font-bold text-white uppercase tracking-wider text-[9px]">
                    <Globe size={11} className="text-accent" />
                    <span>Language & Subtitles</span>
                  </div>
                  <p className="text-[10px]">
                    If subtitles are missing or audio is wrong, switch source. Sources are third-party and not guaranteed.
                  </p>
                </div>

                <div className="space-y-2 overflow-y-auto flex-1 pr-1 pb-2 min-h-0 touch-pan-y overscroll-contain">
                  {servers.map((srv) => {
                    const isSelected = selectedServer === srv.id;
                    return (
                      <button
                        key={srv.id}
                        onClick={() => {
                          setSelectedServer(srv.id);
                          setShowServerMenu(false);
                        }}
                        className={`w-full flex items-center justify-between p-3 md:p-4 rounded-xl border font-bold text-[11px] md:text-xs uppercase tracking-wider transition-all cursor-pointer active:scale-98 text-left ${
                          isSelected
                            ? 'bg-accent border-accent text-white shadow-lg'
                            : 'bg-white/5 border-white/10 text-white/70 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <div className={`w-2 h-2 rounded-full ${isSelected ? 'bg-white animate-pulse' : 'bg-white/20'}`} />
                          <span>{srv.label}</span>
                        </div>
                        {isSelected && <span className="text-[9px] bg-white/20 px-2 py-0.5 rounded-full">Active</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Sliding Episodes Drawer */}
      <AnimatePresence>
        {showEpisodesMenu && movie?.type === 'tv' && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowEpisodesMenu(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm z-[70] pointer-events-auto"
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 26, stiffness: 220 }}
              className="absolute top-0 right-0 bottom-0 w-80 md:w-[400px] max-h-screen bg-[#080808]/95 backdrop-blur-2xl border-l border-white/10 z-[80] p-4 md:p-6 landscape:p-3 landscape:w-80 flex flex-col pointer-events-auto justify-between overflow-hidden"
            >
              <div className="space-y-3 landscape:space-y-2 flex-1 overflow-hidden flex flex-col min-h-0">
                <div className="flex items-center justify-between pb-2.5 md:pb-4 border-b border-white/5 flex-shrink-0">
                  <div className="flex items-center gap-2">
                    <ListVideo size={18} className="text-accent" />
                    <h3 className="text-base md:text-lg font-black uppercase tracking-wider italic">Episodes</h3>
                  </div>
                  <button 
                    onClick={() => setShowEpisodesMenu(false)} 
                    className="p-1 hover:bg-white/10 rounded-full transition-all cursor-pointer text-white/50 hover:text-white"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="flex gap-2 items-center flex-shrink-0">
                  <select 
                    value={activeSeason} 
                    onChange={(e) => setActiveSeason(Number(e.target.value))}
                    className="appearance-none bg-white/5 border border-white/10 rounded-lg px-3 py-2 font-bold text-white focus:outline-none focus:ring-2 focus:ring-red-600 transition-all text-[11px] uppercase tracking-wider w-full cursor-pointer"
                  >
                    {movie.seasons?.filter(s => s.season_number > 0).map(s => (
                      <option key={s.id} value={s.season_number} className="bg-[#050505]">Season {s.season_number}</option>
                    ))}
                  </select>
                </div>

                <div className="space-y-2 overflow-y-auto flex-1 pr-1 pb-2 min-h-0 touch-pan-y overscroll-contain">
                  {fetchingEpisodes ? (
                    <div className="text-center text-white/40 text-xs py-8 font-bold uppercase tracking-widest animate-pulse">Loading Episodes...</div>
                  ) : (
                    episodesList.map((ep) => {
                      const isSelected = activeEpisode === ep.episode_number;
                      return (
                        <button
                          key={ep.id}
                          onClick={() => {
                            setActiveEpisode(ep.episode_number);
                            setShowEpisodesMenu(false);
                          }}
                          className={`w-full flex items-center justify-between p-2.5 rounded-xl border transition-all cursor-pointer active:scale-98 text-left gap-2.5 ${
                            isSelected
                              ? 'bg-accent/10 border-accent/40 shadow-[0_0_15px_rgba(229,9,20,0.15)]'
                              : 'bg-white/5 border-white/5 text-white/60 hover:text-white hover:bg-white/10 hover:border-white/10'
                          }`}
                        >
                          <div className="relative w-16 aspect-video rounded-md overflow-hidden flex-shrink-0 bg-white/5 border border-white/5">
                            <img 
                              src={ep.still_path ? tmdb.getBackdropUrl(ep.still_path, 'w300') : movie.backdrop} 
                              className="w-full h-full object-cover" 
                              alt="" 
                            />
                          </div>
                          <div className="flex-1 min-w-0 py-0.5">
                            <h4 className={`text-[10px] md:text-[11px] font-black uppercase tracking-wider line-clamp-1 leading-tight ${isSelected ? 'text-accent' : 'text-white'}`}>
                              {ep.episode_number}. {ep.name}
                            </h4>
                            <p className="text-[8px] md:text-[9px] text-white/40 mt-0.5 line-clamp-1 leading-normal">{ep.overview || "No description."}</p>
                          </div>
                          {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-accent animate-ping flex-shrink-0 mr-1"></div>}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Sliding Subtitles Styling Drawer */}
      <AnimatePresence>
        {showSubMenu && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowSubMenu(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm z-[70] pointer-events-auto"
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 26, stiffness: 220 }}
              className="absolute top-0 right-0 bottom-0 w-80 md:w-96 max-h-screen bg-[#080808]/95 backdrop-blur-2xl border-l border-white/10 z-[80] p-4 md:p-6 landscape:p-3 landscape:w-80 flex flex-col pointer-events-auto justify-between overflow-y-auto"
            >
              <div className="space-y-4 landscape:space-y-2">
                <div className="flex items-center justify-between pb-3 border-b border-white/5">
                  <div className="flex items-center gap-2">
                    <Subtitles size={18} className="text-accent" />
                    <h3 className="text-base md:text-lg font-black uppercase tracking-wider italic">Subtitle Options</h3>
                  </div>
                  <button 
                    onClick={() => setShowSubMenu(false)} 
                    className="p-1 hover:bg-white/10 rounded-full transition-all cursor-pointer text-white/50 hover:text-white"
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Text Size */}
                <div className="space-y-1.5">
                  <label className="text-[9px] font-black uppercase tracking-widest text-white/40">Text Size</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {['small', 'normal', 'large'].map((sz) => (
                      <button
                        key={sz}
                        onClick={() => setSubStyles(prev => ({ ...prev, size: sz }))}
                        className={`py-1.5 px-2 rounded-lg border font-bold text-[9px] uppercase tracking-widest transition-all ${
                          subStyles.size === sz
                            ? 'bg-accent border-accent text-white'
                            : 'bg-white/5 border-white/5 text-white/60 hover:text-white'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Color */}
                <div className="space-y-1.5">
                  <label className="text-[9px] font-black uppercase tracking-widest text-white/40">Text Color</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { code: '#ffffff', name: 'White' },
                      { code: '#ffff00', name: 'Yellow' },
                      { code: '#00ffff', name: 'Cyan' }
                    ].map((color) => (
                      <button
                        key={color.code}
                        onClick={() => setSubStyles(prev => ({ ...prev, color: color.code }))}
                        className={`py-1.5 px-2 rounded-lg border font-bold text-[9px] uppercase tracking-widest transition-all ${
                          subStyles.color === color.code
                            ? 'bg-accent border-accent text-white'
                            : 'bg-white/5 border-white/5 text-white/60 hover:text-white'
                        }`}
                      >
                        {color.name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Background Opacity */}
                <div className="space-y-1.5">
                  <label className="text-[9px] font-black uppercase tracking-widest text-white/40">Background Opacity</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { code: '0', name: 'None' },
                      { code: '0.4', name: 'Medium' },
                      { code: '0.8', name: 'Dark' }
                    ].map((op) => (
                      <button
                        key={op.code}
                        onClick={() => setSubStyles(prev => ({ ...prev, bgOpacity: op.code }))}
                        className={`py-1.5 px-2 rounded-lg border font-bold text-[9px] uppercase tracking-widest transition-all ${
                          subStyles.bgOpacity === op.code
                            ? 'bg-accent border-accent text-white'
                            : 'bg-white/5 border-white/5 text-white/60 hover:text-white'
                        }`}
                      >
                        {op.name}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="text-[9px] text-white/30 uppercase font-black tracking-widest text-center pt-3 border-t border-white/5">
                Subtitle Options
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Cast to TV Modal */}
      <CastModal
        isOpen={showCastModal}
        onClose={() => setShowCastModal(false)}
        currentMedia={{
          id: movie.id || movie.tmdbId,
          tmdbId: movie.tmdbId || movie.id,
          title: movie.title,
          type: movie.type,
          season: activeSeason || 1,
          episode: activeEpisode || 1,
          poster: movie.poster,
          backdrop: movie.backdrop,
          currentTime: localTime,
          duration: duration,
          server: selectedServer,
          url: embedUrl
        }}
        onCastStarted={(sessionInfo) => {
          setActiveCastSession({
            ...sessionInfo,
            title: movie.title,
            mediaType: movie.type,
            season: activeSeason || 1,
            episode: activeEpisode || 1,
            currentTime: localTime,
            duration: duration,
            server: selectedServer
          });
        }}
      />

      {/* Active Cast Remote Control */}
      {activeCastSession && (
        <CastRemoteControl
          castSession={activeCastSession}
          onDisconnect={() => setActiveCastSession(null)}
        />
      )}
    </motion.div>
  );
}
