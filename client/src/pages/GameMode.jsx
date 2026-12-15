import { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { useCamera } from '../hooks/useCamera';
import { useMultiPose } from '../hooks/useMultiPose';
import { useWhistle } from '../hooks/useWhistle';
import { useSpeech } from '../hooks/useSpeech';
import { useVideoFrames } from '../hooks/useVideoFrames';
import { GAME_SPORTS, FOUL_RULES, GAME_EVENT_TYPES, trackPlayers } from '../utils/gameRules';
import { useNavigate } from 'react-router-dom';
import { apiUrl, authFetch } from '../utils/api';
import { db } from '../services/firebase';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import VideoAnalysisPlayer from '../components/VideoAnalysisPlayer';
import { FieldAnchorTracker } from '../utils/fieldAnchor';
import { TeamDetector } from '../utils/teamDetection';
import { FoulTriggerEngine } from '../utils/foulTrigger';
import AmputeeRefereeScreen from '../components/game/AmputeeRefereeScreen';
import DualCameraAnalysis from '../components/game/DualCameraAnalysis';

const GAME_PHASE = {
  SETUP_SPORT: 'setup_sport',
  CHOOSE_MODE: 'choose_mode',
  SETUP_TEAMS: 'setup_teams',
  SCANNING: 'scanning',
  READY: 'ready',
  PLAYING: 'playing',
  HALF_TIME: 'half_time',
  FULL_TIME: 'full_time',
  VIDEO_UPLOAD: 'video_upload',
  VIDEO_ANALYZING: 'video_analyzing',
  VIDEO_REVIEW: 'video_review',
  ASSISTANT_REF: 'assistant_ref',       // Stage 5: the amputee-football assistant referee (WAFF laws)
  DUAL_ANALYSIS: 'dual_analysis',       // two phones' camera tracks → one pitch → one referee (owner 2026-12-15)
};

export default function GameMode() {
  const { t } = useTranslation();
  const { user, userProfile } = useAuth();
  const navigate = useNavigate();
  const canvasRef = useRef(null);

  const lang = userProfile?.lang === 'en' ? 'en-US' : 'he-IL';
  const isHe = lang.startsWith('he');
  const playerName = userProfile?.name || '';

  const { videoRef, active: cameraActive, start: startCamera, stop: stopCamera } = useCamera();
  const { ready: poseReady, allPoses, playerCount, detect, startLoop, stopLoop } = useMultiPose(canvasRef);
  const { shortWhistle, longWhistle, foulHorn, goalHorn, halfTimeWhistle } = useWhistle();
  const { speakPriority, stop: stopSpeech } = useSpeech(lang);
  const { extractBatch, getTotalBatches, release: releaseVideo, progress: extractProgress, duration: videoDuration, abort: abortExtraction, reset: resetExtraction } = useVideoFrames();
  const [liveFrames, setLiveFrames] = useState([]);      // the batch being analysed now — shown while the analysis runs
  const [liveIdx, setLiveIdx] = useState(0);
  const [refFile, setRefFile] = useState(null);         // an uploaded amputee game → the live assistant referee screen

  // Setup state
  const [gamePhase, setGamePhase] = useState(GAME_PHASE.SETUP_SPORT);
  const [selectedSport, setSelectedSport] = useState(null);
  const [playersPerTeam, setPlayersPerTeam] = useState(7);
  const [halfLength, setHalfLength] = useState(25);

  // Game state
  const [scoreA, setScoreA] = useState(0);
  const [scoreB, setScoreB] = useState(0);
  const [currentHalf, setCurrentHalf] = useState(1);
  const [gameTimer, setGameTimer] = useState(0);
  const [gamePaused, setGamePaused] = useState(false);
  const gameTimerRef = useRef(null);
  const trackedPlayersRef = useRef([]);

  // Event log
  const [events, setEvents] = useState([]);

  // Foul detection throttle
  const lastFoulTimeRef = useRef(0);

  // AI Referee systems
  const fieldTrackerRef = useRef(null);
  const teamDetectorRef = useRef(null);
  const foulEngineRef = useRef(null);
  const frameCaptureCanvasRef = useRef(null);
  const [teamCalibrated, setTeamCalibrated] = useState(false);
  const [calibrationProgress, setCalibrationProgress] = useState(0);
  const [varOverlay, setVarOverlay] = useState(null); // null | 'checking' | 'foul' | 'clean'
  const varOverlayTimerRef = useRef(null);
  const frameCountForTeamRef = useRef(0);

  // Video upload state
  const [videoFile, setVideoFile] = useState(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState(null);
  const [analysisProgress, setAnalysisProgress] = useState({ current: 0, total: 0 });
  const [analysisError, setAnalysisError] = useState(null);
  const abortControllerRef = useRef(null);

  const sportOptions = Object.values(GAME_SPORTS);

  // Start camera for scanning
  const handleStartScanning = useCallback(async () => {
    await startCamera();
    setTimeout(() => {
      if (videoRef.current) startLoop(videoRef.current);
    }, 500);
    setGamePhase(GAME_PHASE.SCANNING);

    speakPriority(
      isHe
        ? `${playerName}, כוון את המצלמה למגרש. אני מזהה שחקנים.`
        : `${playerName}, point the camera at the field. I'm detecting players.`,
      { rate: 1.1 }
    );
  }, [startCamera, startLoop, videoRef, speakPriority, isHe, playerName]);

  // Announce player count when it changes during scanning
  useEffect(() => {
    if (gamePhase !== GAME_PHASE.SCANNING) return;
    if (playerCount > 0) {
      setGamePhase(GAME_PHASE.READY);
    }
  }, [playerCount, gamePhase]);

  // Announce ready
  useEffect(() => {
    if (gamePhase === GAME_PHASE.READY && playerCount > 0) {
      speakPriority(
        isHe
          ? `אני רואה ${playerCount} שחקנים. מוכנים להתחיל?`
          : `I see ${playerCount} players. Ready to start?`,
        { rate: 1.1 }
      );
    }
  }, [gamePhase]);

  // Capture a JPEG frame from the live video for VAR
  function captureVideoFrame() {
    if (!videoRef.current || videoRef.current.readyState < 2) return null;
    if (!frameCaptureCanvasRef.current) {
      frameCaptureCanvasRef.current = document.createElement('canvas');
    }
    const c = frameCaptureCanvasRef.current;
    const v = videoRef.current;
    c.width = 320; // small for fast base64
    c.height = Math.round(320 * (v.videoHeight / v.videoWidth));
    const ctx = c.getContext('2d');
    ctx.drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.6).split(',')[1]; // base64 without prefix
  }

  // VAR trigger handler — sends frame to Claude for analysis
  async function handleVARTrigger(triggerData) {
    if (varOverlay) return; // already checking
    setVarOverlay('checking');

    try {
      const frame = triggerData.frames?.[0]?.data || captureVideoFrame();
      if (!frame) { setVarOverlay(null); return; }

      const resp = await authFetch(apiUrl('/api/coach/analyze-var'), {
        method: 'POST',
        body: JSON.stringify({
          frame,
          sport: selectedSport?.key || 'football',
          triggerReason: triggerData.reasonText || triggerData.reason,
          teamContext: { playerA: triggerData.playerA, playerB: triggerData.playerB },
        }),
      });

      const result = await resp.json();

      if (result.isFoul) {
        setVarOverlay('foul');
        const team = triggerData.playerA !== '?' ? triggerData.playerA : '?';
        addFoul(team, result.reason);
      } else {
        setVarOverlay('clean');
        shortWhistle();
      }
    } catch (err) {
      console.error('VAR error:', err);
      setVarOverlay(null);
      return;
    }

    // Clear overlay after 2.5s
    clearTimeout(varOverlayTimerRef.current);
    varOverlayTimerRef.current = setTimeout(() => setVarOverlay(null), 2500);
  }

  // Start game
  function handleStartGame() {
    setScoreA(0);
    setScoreB(0);
    setCurrentHalf(1);
    setGameTimer(0);
    setEvents([]);
    setGamePaused(false);
    setGamePhase(GAME_PHASE.PLAYING);
    setTeamCalibrated(false);
    setCalibrationProgress(0);
    setVarOverlay(null);
    frameCountForTeamRef.current = 0;

    // Initialize AI referee systems
    const sportKey = selectedSport?.key || 'football';
    fieldTrackerRef.current = new FieldAnchorTracker(sportKey);
    teamDetectorRef.current = new TeamDetector();
    foulEngineRef.current = new FoulTriggerEngine(sportKey);

    longWhistle();
    speakPriority(
      isHe ? 'המשחק מתחיל! יאללה!' : 'Game starts! Let\'s go!',
      { rate: 1.3, pitch: 1.1 }
    );

    // Start game timer
    gameTimerRef.current = setInterval(() => {
      setGameTimer(prev => {
        const newTime = prev + 1;
        if (newTime >= halfLength * 60) {
          clearInterval(gameTimerRef.current);
          return newTime;
        }
        return newTime;
      });
    }, 1000);
  }

  // Check for half/full time
  useEffect(() => {
    if (gamePhase !== GAME_PHASE.PLAYING) return;
    if (gameTimer >= halfLength * 60) {
      clearInterval(gameTimerRef.current);
      if (currentHalf === 1) {
        setGamePhase(GAME_PHASE.HALF_TIME);
        halfTimeWhistle();
        speakPriority(
          isHe ? 'מחצית! תוצאה: ' + scoreA + ' - ' + scoreB : 'Half time! Score: ' + scoreA + ' - ' + scoreB,
          { rate: 1.1 }
        );
      } else {
        setGamePhase(GAME_PHASE.FULL_TIME);
        longWhistle();
        setTimeout(() => longWhistle(), 800);
        speakPriority(
          isHe ? 'סיום! התוצאה הסופית: ' + scoreA + ' - ' + scoreB : 'Full time! Final score: ' + scoreA + ' - ' + scoreB,
          { rate: 1.1 }
        );
      }
    }
  }, [gameTimer, gamePhase]);

  // Start second half
  function handleStartSecondHalf() {
    setCurrentHalf(2);
    setGameTimer(0);
    setGamePhase(GAME_PHASE.PLAYING);
    shortWhistle();
    speakPriority(
      isHe ? 'מחצית שנייה! יאללה!' : 'Second half! Let\'s go!',
      { rate: 1.3 }
    );
    clearInterval(gameTimerRef.current);
    gameTimerRef.current = setInterval(() => {
      setGameTimer(prev => {
        if (prev + 1 >= halfLength * 60) {
          clearInterval(gameTimerRef.current);
        }
        return prev + 1;
      });
    }, 1000);
  }

  // Pause/resume
  function handleTogglePause() {
    if (gamePaused) {
      setGamePaused(false);
      shortWhistle();
      clearInterval(gameTimerRef.current);
      gameTimerRef.current = setInterval(() => {
        setGameTimer(prev => {
          if (prev + 1 >= halfLength * 60) clearInterval(gameTimerRef.current);
          return prev + 1;
        });
      }, 1000);
    } else {
      setGamePaused(true);
      shortWhistle();
      clearInterval(gameTimerRef.current);
    }
  }

  // Add goal
  function addGoal(team) {
    if (team === 'A') setScoreA(prev => prev + 1);
    else setScoreB(prev => prev + 1);
    goalHorn();
    const time = formatTime(gameTimer);
    setEvents(prev => [...prev, {
      type: 'goal', team, time: gameTimer, timeStr: time,
      text: isHe ? `גול! קבוצה ${team === 'A' ? "א'" : "ב'"} - ${time}` : `Goal! Team ${team} - ${time}`
    }]);
    speakPriority(
      isHe ? `גול! קבוצה ${team === 'A' ? "א'" : "ב'"}!` : `Goal! Team ${team}!`,
      { rate: 1.3, pitch: 1.2 }
    );
  }

  // Add foul
  function addFoul(team, foulType) {
    foulHorn();
    const time = formatTime(gameTimer);
    const foulName = foulType || (isHe ? 'עבירה' : 'Foul');
    setEvents(prev => [...prev, {
      type: 'foul', team, time: gameTimer, timeStr: time,
      text: isHe ? `עבירה: ${foulName} - קבוצה ${team === 'A' ? "א'" : "ב'"} - ${time}` : `Foul: ${foulName} - Team ${team} - ${time}`
    }]);
    speakPriority(
      isHe ? `עבירה! ${foulName}!` : `Foul! ${foulName}!`,
      { rate: 1.25, pitch: 1.05 }
    );
  }

  // AI Referee: track players, detect teams, check fouls, capture frames
  useEffect(() => {
    if (gamePhase !== GAME_PHASE.PLAYING || gamePaused) return;
    if (allPoses.length < 1) return;

    // Track players with stable IDs
    trackedPlayersRef.current = trackPlayers(trackedPlayersRef.current, allPoses);
    const tracked = trackedPlayersRef.current;

    // Update field anchor tracking (camera pan compensation)
    if (fieldTrackerRef.current) {
      fieldTrackerRef.current.update(tracked);
    }

    // Capture frame into foul engine ring buffer (every 2nd frame to save CPU)
    frameCountForTeamRef.current++;
    if (foulEngineRef.current && frameCountForTeamRef.current % 2 === 0) {
      const frameB64 = captureVideoFrame();
      if (frameB64) foulEngineRef.current.pushFrame(frameB64);
    }

    // Team color sampling (every 10 frames during first 60s)
    const td = teamDetectorRef.current;
    if (td && !td.isCalibrated() && frameCountForTeamRef.current % 10 === 0 && videoRef.current) {
      for (const p of tracked) {
        if (p.landmarks) {
          const rgb = td.sampleTorsoColor(
            videoRef.current, p.landmarks,
            videoRef.current.videoWidth, videoRef.current.videoHeight
          );
          td.addSample(p.trackId, rgb);
        }
      }
      td.classify();
      setCalibrationProgress(td.getProgress());
      if (td.isCalibrated() && !teamCalibrated) {
        setTeamCalibrated(true);
        speakPriority(
          isHe ? 'זיהיתי את הקבוצות!' : 'Teams identified!',
          { rate: 1.1 }
        );
      }
    }

    // Run foul trigger engine (needs ≥2 players)
    if (foulEngineRef.current && tracked.length >= 2) {
      const triggerResult = foulEngineRef.current.update(tracked, td, null);
      if (triggerResult && triggerResult.trigger) {
        handleVARTrigger(triggerResult);
      }
    }
  }, [allPoses, gamePhase, gamePaused]);

  // Save game report to Firestore
  const [gameSaved, setGameSaved] = useState(false);

  async function saveGameReport(source = 'live') {
    if (!user || gameSaved) return;
    try {
      const goalEvents = events.filter(e => e.type === 'goal' || e.type === 'basket_2pt' || e.type === 'basket_3pt');
      const foulEvents = events.filter(e => e.type === 'foul');

      const videoScoreA = goalEvents.filter(e => e.team === 'A').length;
      const videoScoreB = goalEvents.filter(e => e.team === 'B').length;
      const finalScoreA = source === 'video_upload' ? videoScoreA : scoreA;
      const finalScoreB = source === 'video_upload' ? videoScoreB : scoreB;

      await addDoc(collection(db, 'users', user.uid, 'games'), {
        sport: selectedSport?.key || 'unknown',
        sportName: isHe ? selectedSport?.name?.he : selectedSport?.name?.en,
        date: serverTimestamp(),
        source,
        teamA: { score: finalScoreA },
        teamB: { score: finalScoreB },
        events: events.map(e => ({
          type: e.type,
          team: e.team,
          time: e.time || e.timestamp,
          timeStr: e.timeStr || formatTime(e.timestamp || 0),
          confidence: e.confidence,
        })),
        totalGoals: goalEvents.length,
        totalFouls: foulEvents.length,
        duration: source === 'video_upload' ? Math.floor(videoDuration) : gameTimer,
        halfLength,
        playersPerTeam,
        currentHalf,
      });
      setGameSaved(true);
    } catch (err) {
      console.error('Failed to save game report:', err);
    }
  }

  // End game
  function handleEndGame() {
    clearInterval(gameTimerRef.current);
    clearTimeout(varOverlayTimerRef.current);
    setVarOverlay(null);
    setGamePhase(GAME_PHASE.FULL_TIME);
    longWhistle();
    speakPriority(
      isHe ? 'המשחק הסתיים!' : 'Game over!',
      { rate: 1.1 }
    );
  }

  // Auto-save when reaching FULL_TIME
  useEffect(() => {
    if (gamePhase === GAME_PHASE.FULL_TIME && !gameSaved) {
      saveGameReport('live');
    }
  }, [gamePhase]);

  // Cleanup
  useEffect(() => {
    return () => {
      clearInterval(gameTimerRef.current);
      clearTimeout(varOverlayTimerRef.current);
      stopLoop();
      stopCamera();
      stopSpeech();
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
      if (fieldTrackerRef.current) fieldTrackerRef.current = null;
      if (teamDetectorRef.current) { teamDetectorRef.current.reset(); teamDetectorRef.current = null; }
      if (foulEngineRef.current) { foulEngineRef.current.reset(); foulEngineRef.current = null; }
    };
  }, []);

  function formatTime(s) {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  }

  // === VIDEO UPLOAD HANDLERS ===

  function handleVideoFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    // Size checks
    if (file.size > 1024 * 1024 * 1024) {
      setAnalysisError(t('game.videoBlocked'));
      return;
    }
    if (file.size > 500 * 1024 * 1024) {
      setAnalysisError(t('game.videoTooLarge'));
    } else {
      setAnalysisError(null);
    }

    setVideoFile(file);
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    setVideoPreviewUrl(URL.createObjectURL(file));
  }

  async function handleStartVideoAnalysis() {
    if (!videoFile || !selectedSport) return;
    // AMPUTEE FOOTBALL: the uploaded game runs through the assistant referee LIVE — the video, the markings, the
    // suggestions and the VAR while it plays, the report at the end (owner 2026-12-06: not a waiting screen)
    if (selectedSport.key === 'footballAmputee') { setRefFile(videoFile); setGamePhase(GAME_PHASE.ASSISTANT_REF); return; }
    setGamePhase(GAME_PHASE.VIDEO_ANALYZING);
    setEvents([]);
    setLiveFrames([]);
    setAnalysisError(null);
    setGameSaved(false);
    resetExtraction();

    // one AI request, with a time limit (a hung request never blocks the progress) and one retry
    const analyse = async (frames, i, totalBatches, previous) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        if (abortControllerRef.current.signal.aborted) return null;
        const ctl = new AbortController();
        const onAbort = () => ctl.abort();
        abortControllerRef.current.signal.addEventListener('abort', onAbort);
        const timer = setTimeout(() => ctl.abort(), 90000);
        try {
          const resp = await authFetch(apiUrl('/api/coach/analyze-game-frames'), {
            method: 'POST',
            body: JSON.stringify({ frames, sport: selectedSport.key, batchIndex: i, totalBatches, previousEvents: previous.slice(-10) }),
            signal: ctl.signal,
          });
          if (resp.ok) return (await resp.json()).events || [];
          console.error(`Batch ${i} failed: ${resp.status}`);
        } catch (e) {
          if (abortControllerRef.current.signal.aborted) return null;
          console.error(`Batch ${i} error:`, e.message);
        } finally {
          clearTimeout(timer);
          abortControllerRef.current.signal.removeEventListener('abort', onAbort);
        }
      }
      return [];                                     // skipped — the analysis goes on
    };

    try {
      abortControllerRef.current = new AbortController();
      const { totalBatches } = await getTotalBatches(videoFile);
      setAnalysisProgress({ current: 0, total: totalBatches });
      let allEvents = [];
      let next = extractBatch(videoFile, 0);         // the frames of the next batch are prepared WHILE the AI works
      for (let i = 0; i < totalBatches; i++) {
        if (abortControllerRef.current.signal.aborted) break;
        const { frames, aborted } = await next;
        if (aborted || frames.length === 0) break;
        setLiveFrames(frames); setLiveIdx(0);
        next = i + 1 < totalBatches ? extractBatch(videoFile, i + 1) : Promise.resolve({ frames: [] });
        const found = await analyse(frames, i, totalBatches, allEvents);
        if (found === null) break;
        if (found.length) { allEvents = [...allEvents, ...found]; setEvents([...allEvents]); }
        setAnalysisProgress({ current: i + 1, total: totalBatches });
      }

      if (!abortControllerRef.current.signal.aborted) {
        setGamePhase(GAME_PHASE.VIDEO_REVIEW);
      }
    } catch (err) {
      console.error('Video analysis error:', err);
      setAnalysisError(err.message || t('game.analysisError'));
      setGamePhase(GAME_PHASE.VIDEO_UPLOAD);
    }
  }

  // the frames under analysis play as a slideshow (with the events of their time) — never a blank waiting screen
  useEffect(() => {
    if (gamePhase !== GAME_PHASE.VIDEO_ANALYZING || liveFrames.length < 2) return undefined;
    const id = setInterval(() => setLiveIdx(k => (k + 1) % liveFrames.length), 700);
    return () => clearInterval(id);
  }, [gamePhase, liveFrames]);

  function handleCancelAnalysis() {
    abortControllerRef.current?.abort();
    abortExtraction();
    releaseVideo();
    setGamePhase(GAME_PHASE.VIDEO_UPLOAD);
  }

  // Auto-save when video review is reached
  useEffect(() => {
    if (gamePhase === GAME_PHASE.VIDEO_REVIEW && !gameSaved && events.length > 0) {
      saveGameReport('video_upload');
    }
  }, [gamePhase]);

  // Helper: get event type info
  function getEventTypeInfo(type) {
    const sportKey = selectedSport?.key || 'football';
    const types = GAME_EVENT_TYPES[sportKey] || GAME_EVENT_TYPES.football;
    return types[type] || { color: '#6b7280', he: type, en: type };
  }

  // amputee football: both modes (live / a video) run the WAFF assistant referee
  const isAmputee = selectedSport?.key === 'footballAmputee';

  if (gamePhase === GAME_PHASE.DUAL_ANALYSIS) {
    return <DualCameraAnalysis onExit={() => setGamePhase(GAME_PHASE.CHOOSE_MODE)} />;
  }

  if (gamePhase === GAME_PHASE.ASSISTANT_REF) {
    return <AmputeeRefereeScreen isHe={isHe} initialFile={refFile} onExit={() => { setRefFile(null); setGamePhase(GAME_PHASE.CHOOSE_MODE); }} />;
  }

  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-gray-800">{t('game.title')}</h1>
        <button onClick={() => { clearInterval(gameTimerRef.current); stopLoop(); stopCamera(); stopSpeech(); handleCancelAnalysis?.(); navigate('/'); }}
          className="text-sm text-gray-500 hover:text-red-500">
          {t('game.endGame')}
        </button>
      </div>

      {/* === SETUP: Sport Selection === */}
      {gamePhase === GAME_PHASE.SETUP_SPORT && (
        <div className="bg-white rounded-xl shadow p-6 space-y-4">
          <h2 className="text-lg font-semibold text-gray-800">{t('game.selectSport')}</h2>
          <div className="grid grid-cols-3 gap-3">
            {sportOptions.map(sport => (
              <button
                key={sport.key}
                onClick={() => {
                  setSelectedSport(sport);
                  setPlayersPerTeam(sport.playersPerTeam);
                  setHalfLength(sport.defaultHalfLength);
                  setGamePhase(GAME_PHASE.CHOOSE_MODE);
                }}
                className="p-4 rounded-xl border-2 border-gray-200 hover:border-blue-500 transition text-center space-y-2"
              >
                <div className="text-3xl">{sport.icon}</div>
                <div className="text-sm font-medium">{isHe ? sport.name.he : sport.name.en}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* === CHOOSE MODE: Live vs Video === */}
      {gamePhase === GAME_PHASE.CHOOSE_MODE && selectedSport && (
        <div className="bg-white rounded-xl shadow p-6 space-y-4">
          <h2 className="text-lg font-semibold text-gray-800">{t('game.chooseMode')}</h2>
          <div className="text-center text-4xl mb-2">{selectedSport.icon}</div>
          <p className="text-center text-gray-600">{isHe ? selectedSport.name.he : selectedSport.name.en}</p>

          <div className="grid grid-cols-2 gap-4">
            <button
              onClick={() => { if (isAmputee) { setRefFile(null); setGamePhase(GAME_PHASE.ASSISTANT_REF); } else setGamePhase(GAME_PHASE.SETUP_TEAMS); }}
              className="p-6 rounded-xl border-2 border-gray-200 hover:border-green-500 transition text-center space-y-3 group"
            >
              <div className="text-4xl group-hover:scale-110 transition-transform">&#127909;</div>
              <div className="font-bold text-gray-800">{t('game.liveGame')}</div>
              <p className="text-xs text-gray-500">{isAmputee ? (isHe ? 'מצלמה חיה + שיפוט עזר לפי חוקי WAFF' : 'Live camera + WAFF assistant referee') : t('game.liveGameDesc')}</p>
            </button>

            <button
              onClick={() => { setVideoFile(null); setVideoPreviewUrl(null); setAnalysisError(null); setGamePhase(GAME_PHASE.VIDEO_UPLOAD); }}
              className="p-6 rounded-xl border-2 border-gray-200 hover:border-purple-500 transition text-center space-y-3 group"
            >
              <div className="text-4xl group-hover:scale-110 transition-transform">&#128229;</div>
              <div className="font-bold text-gray-800">{t('game.uploadVideo')}</div>
              <p className="text-xs text-gray-500">{isAmputee ? (isHe ? 'סרטון משחק + אותו שיפוט עזר, בזמן אמת על הווידאו' : 'A game video + the same assistant referee, live on the video') : t('game.uploadVideoDesc')}</p>
            </button>
          </div>

          {/* amputee football: BOTH modes run the same WAFF assistant referee (one engine, one rulebook) */}
          {isAmputee && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-900 space-y-1">
              <div className="font-bold">{'🧑‍⚖️'} {isHe ? 'בשני המצבים: שופט עזר חכם לפי חוקי WAFF' : 'Both modes: the smart assistant referee (WAFF laws)'}</div>
              <div>{isHe ? 'הצעות לגולים, חוצים בבעיטה, קרנות ובעיטות שער, יד בקב, גלישות, שוער מחוץ לרחבה ופנדלים — אתה מאשר או דוחה כל החלטה, עם VAR ודוח אנליטי בסוף.' : 'Goals, kick-ins, corners, goal kicks, crutch handballs, slides, the keeper outside his area, penalties — you confirm every decision; VAR and an analytic report.'}</div>
            </div>
          )}
          {isAmputee && (
            <button onClick={() => setGamePhase(GAME_PHASE.DUAL_ANALYSIS)} className="w-full p-3 rounded-xl border-2 border-gray-200 hover:border-indigo-500 text-sm font-bold text-gray-800">
              {'🎥🎥'} {isHe ? 'ניתוח שני טלפונים (או מצלמה אחת) ממסלולי מצלמה שנשמרו' : 'Two-phone analysis from saved camera tracks'}
            </button>
          )}

          <button
            onClick={() => setGamePhase(GAME_PHASE.SETUP_SPORT)}
            className="w-full text-sm text-gray-400 hover:text-gray-600 transition"
          >
            {isHe ? 'חזרה לבחירת ענף' : 'Back to sport selection'}
          </button>
        </div>
      )}

      {/* === VIDEO UPLOAD === */}
      {gamePhase === GAME_PHASE.VIDEO_UPLOAD && selectedSport && (
        <div className="bg-white rounded-xl shadow p-6 space-y-4">
          <h2 className="text-lg font-semibold text-gray-800">{t('game.uploadVideo')}</h2>
          <div className="text-center text-4xl mb-2">{selectedSport.icon}</div>

          {/* File input */}
          <label className="block">
            <div className="border-2 border-dashed border-gray-300 rounded-xl p-8 text-center hover:border-purple-400 transition cursor-pointer">
              <div className="text-4xl mb-2">&#128193;</div>
              <p className="text-gray-600 font-medium">{t('game.selectVideo')}</p>
              <p className="text-xs text-gray-400 mt-1">.mp4, .webm, .mov</p>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime,video/*"
                onChange={handleVideoFileSelect}
                className="hidden"
              />
            </div>
          </label>

          {/* Error */}
          {analysisError && (
            <div className="bg-red-50 text-red-600 rounded-lg p-3 text-sm">
              {analysisError}
            </div>
          )}

          {/* Preview */}
          {videoPreviewUrl && (
            <div className="space-y-3">
              <video
                src={videoPreviewUrl}
                controls
                className="w-full rounded-xl bg-black"
                style={{ maxHeight: '300px' }}
              />
              <div className="text-sm text-gray-500 text-center">
                {videoFile?.name} ({(videoFile?.size / (1024 * 1024)).toFixed(1)} MB)
              </div>

              <button
                onClick={handleStartVideoAnalysis}
                disabled={videoFile?.size > 1024 * 1024 * 1024}
                className="w-full py-3 bg-gradient-to-r from-purple-500 to-indigo-600 text-white rounded-lg font-bold text-lg hover:opacity-90 transition disabled:opacity-50"
              >
                {t('game.startAnalysis')} &#9654;
              </button>
            </div>
          )}

          <button
            onClick={() => setGamePhase(GAME_PHASE.CHOOSE_MODE)}
            className="w-full text-sm text-gray-400 hover:text-gray-600 transition"
          >
            {isHe ? 'חזרה' : 'Back'}
          </button>
        </div>
      )}

      {/* === VIDEO ANALYZING === */}
      {gamePhase === GAME_PHASE.VIDEO_ANALYZING && (
        <div className="bg-white rounded-xl shadow p-6 space-y-4">
          <h2 className="text-lg font-semibold text-gray-800 text-center">{t('game.analyzing')}</h2>

          {/* Progress bar */}
          <div className="space-y-2">
            <div className="h-4 bg-gray-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-purple-500 to-indigo-600 rounded-full transition-all duration-500"
                style={{ width: `${analysisProgress.total > 0 ? (analysisProgress.current / analysisProgress.total) * 100 : 0}%` }}
              />
            </div>
            <p className="text-sm text-gray-500 text-center">
              {t('game.analysisBatch', { current: analysisProgress.current, total: analysisProgress.total })}
            </p>
          </div>

          {/* the frame under analysis now (the batch plays as a slideshow) + the events found at its time */}
          {liveFrames[liveIdx] && (
            <div className="relative rounded-xl overflow-hidden bg-black">
              <img src={`data:image/jpeg;base64,${liveFrames[liveIdx].data}`} alt="" className="w-full" />
              <span className="absolute top-2 left-2 bg-black/70 text-white text-xs font-mono rounded px-2 py-0.5">{formatTime(liveFrames[liveIdx].timestamp)}</span>
              {events.filter(ev => Math.abs((ev.timestamp ?? -99) - liveFrames[liveIdx].timestamp) <= 2).map((ev, i) => {
                const info = getEventTypeInfo(ev.type);
                return <span key={i} className="absolute bottom-2 right-2 text-white text-sm font-bold rounded px-2 py-1" style={{ backgroundColor: info.color }}>{isHe ? info.he : info.en}</span>;
              })}
            </div>
          )}

          {/* Live events appearing */}
          {events.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-sm font-medium text-gray-600">
                {t('game.eventsDetected')}: {events.length}
              </h3>
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {[...events].reverse().map((ev, i) => {
                  const info = getEventTypeInfo(ev.type);
                  return (
                    <div key={i} className="text-sm px-3 py-1.5 rounded flex items-center gap-2 bg-gray-50">
                      <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: info.color }} />
                      <span className="font-mono text-xs text-gray-400">{formatTime(ev.timestamp)}</span>
                      <span className="font-medium">{isHe ? info.he : info.en}</span>
                      <span className="text-gray-400 text-xs">
                        {isHe ? `קבוצה ${ev.team === 'A' ? "א'" : "ב'"}` : `Team ${ev.team}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <button
            onClick={handleCancelAnalysis}
            className="w-full py-2 bg-red-100 text-red-600 rounded-lg font-medium hover:bg-red-200 transition"
          >
            {t('game.cancelAnalysis')}
          </button>
        </div>
      )}

      {/* === VIDEO REVIEW === */}
      {gamePhase === GAME_PHASE.VIDEO_REVIEW && (
        <div className="space-y-4">
          {/* Video player with timeline */}
          <VideoAnalysisPlayer
            videoFile={videoFile}
            events={events}
            sport={selectedSport?.key || 'football'}
            isHe={isHe}
          />

          {/* Game Report */}
          <div className="bg-white rounded-xl shadow p-6 space-y-4">
            <h2 className="text-xl font-bold text-gray-800 text-center">{t('game.gameReport')}</h2>

            {/* Score from detected goals */}
            {(() => {
              const goalTypes = ['goal', 'basket_2pt', 'basket_3pt'];
              const goalsA = events.filter(e => goalTypes.includes(e.type) && e.team === 'A').length;
              const goalsB = events.filter(e => goalTypes.includes(e.type) && e.team === 'B').length;
              return (
                <div className="text-center">
                  <div className="text-6xl font-bold text-gray-800">{goalsA} - {goalsB}</div>
                  <div className="flex justify-center gap-8 mt-2 text-sm text-gray-500">
                    <span>{t('game.teamA')}</span>
                    <span>{t('game.teamB')}</span>
                  </div>
                </div>
              );
            })()}

            {/* Event type counts */}
            <div className="grid grid-cols-3 gap-3 text-center">
              {Object.entries(
                events.reduce((acc, e) => { acc[e.type] = (acc[e.type] || 0) + 1; return acc; }, {})
              ).map(([type, count]) => {
                const info = getEventTypeInfo(type);
                return (
                  <div key={type} className="rounded-lg p-3" style={{ backgroundColor: info.color + '15' }}>
                    <div className="text-2xl font-bold" style={{ color: info.color }}>{count}</div>
                    <div className="text-xs text-gray-500">{isHe ? info.he : info.en}</div>
                  </div>
                );
              })}
            </div>

            {/* Event list */}
            {events.length > 0 && (
              <div>
                <h3 className="font-medium text-gray-700 mb-2">{isHe ? 'סיכום אירועים' : 'Event Summary'}</h3>
                <div className="space-y-1 max-h-60 overflow-y-auto">
                  {events.map((ev, i) => {
                    const info = getEventTypeInfo(ev.type);
                    return (
                      <div key={i} className="text-sm px-3 py-1.5 rounded flex items-center gap-2 bg-gray-50">
                        <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: info.color }} />
                        <span className="font-mono text-xs text-gray-400">{formatTime(ev.timestamp)}</span>
                        <span className="font-medium">{isHe ? info.he : info.en}</span>
                        <span className="text-gray-400 text-xs">
                          {isHe ? `קבוצה ${ev.team === 'A' ? "א'" : "ב'"}` : `Team ${ev.team}`}
                        </span>
                        <span className="text-gray-400 text-xs ml-auto">
                          {isHe ? ev.description_he : ev.description_en}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {events.length === 0 && (
              <p className="text-center text-gray-400">{t('game.noEvents')}</p>
            )}

            {/* Save status */}
            {gameSaved && (
              <p className="text-center text-green-500 text-sm font-medium">
                {isHe ? 'הדו"ח נשמר!' : 'Report saved!'}
              </p>
            )}

            <button onClick={() => navigate('/')}
              className="w-full py-3 bg-gradient-to-r from-blue-600 to-purple-600 text-white rounded-lg font-medium hover:opacity-90 transition">
              {t('training.backToPlan')}
            </button>
          </div>
        </div>
      )}

      {/* === SETUP: Teams (Live mode) === */}
      {gamePhase === GAME_PHASE.SETUP_TEAMS && selectedSport && (
        <div className="bg-white rounded-xl shadow p-6 space-y-4">
          <h2 className="text-lg font-semibold text-gray-800">{t('game.teamSetup')}</h2>
          <div className="text-center text-4xl mb-2">{selectedSport.icon}</div>
          <p className="text-center text-gray-600">{isHe ? selectedSport.name.he : selectedSport.name.en}</p>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('game.playersPerTeam')}</label>
            <div className="flex gap-2">
              {[3, 4, 5, 6, 7, 8].map(n => (
                <button key={n} onClick={() => setPlayersPerTeam(n)}
                  className={`flex-1 py-3 rounded-lg text-sm font-bold border-2 transition ${
                    playersPerTeam === n ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200'
                  }`}>
                  {n}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('game.halfLength')}</label>
            <div className="flex gap-2">
              {[5, 10, 15, 20, 25, 45].map(n => (
                <button key={n} onClick={() => setHalfLength(n)}
                  className={`flex-1 py-3 rounded-lg text-sm font-bold border-2 transition ${
                    halfLength === n ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200'
                  }`}>
                  {n}'
                </button>
              ))}
            </div>
          </div>

          <button onClick={handleStartScanning}
            className="w-full py-3 bg-gradient-to-r from-green-500 to-emerald-600 text-white rounded-lg font-bold text-lg hover:opacity-90 transition">
            {isHe ? 'סרוק מגרש' : 'Scan Field'} &#128247;
          </button>
        </div>
      )}

      {/* === Camera + Pose View === */}
      {(gamePhase === GAME_PHASE.SCANNING || gamePhase === GAME_PHASE.READY || gamePhase === GAME_PHASE.PLAYING || gamePhase === GAME_PHASE.HALF_TIME) && (
        <div className="relative bg-black rounded-xl overflow-hidden" style={{ aspectRatio: '16/9' }}>
          <video ref={videoRef} className="w-full h-full object-cover" playsInline muted style={{ transform: 'scaleX(-1)' }} />
          <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" style={{ transform: 'scaleX(-1)' }} />

          {/* Loading pose */}
          {!poseReady && cameraActive && (
            <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
              <div className="text-white text-center space-y-2">
                <div className="animate-spin inline-block w-8 h-8 border-4 border-white border-t-transparent rounded-full"></div>
                <p>{t('training.loadingPose')}</p>
              </div>
            </div>
          )}

          {/* Player count badge */}
          <div className="absolute top-3 left-3 bg-black/70 text-white px-3 py-1 rounded-full text-sm font-bold">
            {t('game.playersDetected')}: {playerCount}
          </div>

          {/* Scanning overlay */}
          {gamePhase === GAME_PHASE.SCANNING && playerCount === 0 && (
            <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
              <div className="text-white text-center space-y-3">
                <div className="animate-pulse text-4xl">&#128269;</div>
                <p className="text-lg">{t('game.scanPlayers')}</p>
                <p className="text-sm text-white/70">{t('game.noPlayersYet')}</p>
              </div>
            </div>
          )}

          {/* Ready overlay */}
          {gamePhase === GAME_PHASE.READY && (
            <div className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/80 p-6">
              <div className="text-center space-y-3">
                <p className="text-green-400 font-bold text-lg">{t('game.ready')}</p>
                <button onClick={handleStartGame}
                  className="px-8 py-3 bg-gradient-to-r from-green-500 to-emerald-600 text-white rounded-lg font-bold text-lg hover:opacity-90 transition">
                  {t('game.startGame')} &#9654;
                </button>
              </div>
            </div>
          )}

          {/* PLAYING: Scoreboard + Timer + AI Referee overlays */}
          {gamePhase === GAME_PHASE.PLAYING && (
            <>
              {/* Scoreboard */}
              <div className="absolute top-3 right-3 bg-black/80 text-white rounded-xl px-4 py-2 text-center">
                <div className="text-xs text-white/60">{t('game.halfTime')} {currentHalf}</div>
                <div className="text-3xl font-bold">{scoreA} - {scoreB}</div>
                <div className="flex justify-between text-xs text-white/70 px-1">
                  <span>{t('game.teamA')}</span>
                  <span>{t('game.teamB')}</span>
                </div>
              </div>

              {/* Timer */}
              <div className="absolute bottom-3 right-3 bg-black/80 text-white rounded-xl px-4 py-2">
                <span className="text-2xl font-bold font-mono">{formatTime(gameTimer)}</span>
                {gamePaused && <span className="ml-2 text-yellow-400 text-sm animate-pulse">||</span>}
              </div>

              {/* Team calibration progress */}
              {!teamCalibrated && (
                <div className="absolute bottom-3 left-3 bg-black/70 text-white rounded-lg px-3 py-1.5 text-xs">
                  <div className="flex items-center gap-2">
                    <div className="w-16 h-1.5 bg-white/30 rounded-full overflow-hidden">
                      <div className="h-full bg-green-400 rounded-full transition-all" style={{ width: `${calibrationProgress * 100}%` }} />
                    </div>
                    <span>{isHe ? 'מזהה קבוצות...' : 'Detecting teams...'}</span>
                  </div>
                </div>
              )}

              {/* Team calibrated badge */}
              {teamCalibrated && (
                <div className="absolute bottom-3 left-3 bg-green-600/80 text-white rounded-lg px-3 py-1.5 text-xs font-medium">
                  {isHe ? 'קבוצות זוהו' : 'Teams detected'}
                </div>
              )}

              {/* VAR overlay */}
              {varOverlay === 'checking' && (
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center pointer-events-none">
                  <div className="bg-yellow-500 text-black px-6 py-3 rounded-xl text-xl font-bold animate-pulse">
                    VAR {isHe ? 'בודק...' : 'Checking...'}
                  </div>
                </div>
              )}
              {varOverlay === 'foul' && (
                <div className="absolute inset-0 bg-red-500/30 flex items-center justify-center pointer-events-none">
                  <div className="bg-red-600 text-white px-6 py-3 rounded-xl text-xl font-bold">
                    {isHe ? 'עבירה!' : 'FOUL!'}
                  </div>
                </div>
              )}
              {varOverlay === 'clean' && (
                <div className="absolute inset-0 bg-green-500/20 flex items-center justify-center pointer-events-none">
                  <div className="bg-green-600 text-white px-6 py-3 rounded-xl text-xl font-bold">
                    {isHe ? 'משחק נקי' : 'Play On'}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Half time overlay */}
          {gamePhase === GAME_PHASE.HALF_TIME && (
            <div className="absolute inset-0 bg-black/70 flex items-center justify-center">
              <div className="text-center space-y-4">
                <div className="text-4xl">&#9200;</div>
                <div className="text-white text-2xl font-bold">{t('game.halfTime')}</div>
                <div className="text-white text-5xl font-bold">{scoreA} - {scoreB}</div>
                <button onClick={handleStartSecondHalf}
                  className="px-8 py-3 bg-gradient-to-r from-blue-600 to-purple-600 text-white rounded-lg font-bold text-lg">
                  {isHe ? 'התחל מחצית שנייה' : 'Start Second Half'} &#9654;
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* === PLAYING: Controls === */}
      {gamePhase === GAME_PHASE.PLAYING && (
        <div className="bg-white rounded-xl shadow p-4 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => addGoal('A')}
              className="py-3 bg-red-500 text-white rounded-lg font-bold hover:bg-red-600 transition">
              {t('game.addGoal')} - {t('game.teamA')}
            </button>
            <button onClick={() => addGoal('B')}
              className="py-3 bg-blue-500 text-white rounded-lg font-bold hover:bg-blue-600 transition">
              {t('game.addGoal')} - {t('game.teamB')}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button onClick={() => addFoul('A')}
              className="py-2 bg-yellow-500 text-white rounded-lg text-sm font-medium hover:bg-yellow-600 transition">
              {t('game.addFoul')} - {t('game.teamA')}
            </button>
            <button onClick={() => addFoul('B')}
              className="py-2 bg-yellow-500 text-white rounded-lg text-sm font-medium hover:bg-yellow-600 transition">
              {t('game.addFoul')} - {t('game.teamB')}
            </button>
          </div>
          <div className="flex gap-3">
            <button onClick={handleTogglePause}
              className="flex-1 py-2 bg-gray-200 text-gray-700 rounded-lg font-medium hover:bg-gray-300 transition">
              {gamePaused ? t('game.resumeGame') : t('game.pauseGame')}
            </button>
            <button onClick={handleEndGame}
              className="flex-1 py-2 bg-red-100 text-red-600 rounded-lg font-medium hover:bg-red-200 transition">
              {t('game.endGame')}
            </button>
          </div>
        </div>
      )}

      {/* === Event Log (Live mode) === */}
      {events.length > 0 && (gamePhase === GAME_PHASE.PLAYING || gamePhase === GAME_PHASE.HALF_TIME) && (
        <div className="bg-white rounded-xl shadow p-4">
          <h3 className="font-semibold text-gray-800 mb-2">{isHe ? 'אירועים' : 'Events'}</h3>
          <div className="space-y-1 max-h-40 overflow-y-auto">
            {[...events].reverse().map((ev, i) => (
              <div key={i} className={`text-sm px-3 py-1 rounded ${
                ev.type === 'goal' ? 'bg-green-50 text-green-700' : 'bg-yellow-50 text-yellow-700'
              }`}>
                <span className="font-mono text-xs mr-2">{ev.timeStr}</span>
                {ev.text}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* === FULL TIME: Game Report (Live mode) === */}
      {gamePhase === GAME_PHASE.FULL_TIME && (
        <div className="bg-white rounded-xl shadow p-6 space-y-4">
          <h2 className="text-xl font-bold text-gray-800 text-center">{t('game.gameReport')}</h2>
          <div className="text-center">
            <div className="text-6xl font-bold text-gray-800">{scoreA} - {scoreB}</div>
            <div className="flex justify-center gap-8 mt-2 text-sm text-gray-500">
              <span>{t('game.teamA')}</span>
              <span>{t('game.teamB')}</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-center">
            <div className="bg-green-50 rounded-lg p-3">
              <div className="text-2xl font-bold text-green-600">{events.filter(e => e.type === 'goal').length}</div>
              <div className="text-xs text-gray-500">{t('game.goal')}</div>
            </div>
            <div className="bg-yellow-50 rounded-lg p-3">
              <div className="text-2xl font-bold text-yellow-600">{events.filter(e => e.type === 'foul').length}</div>
              <div className="text-xs text-gray-500">{t('game.foul')}</div>
            </div>
          </div>

          {events.length > 0 && (
            <div>
              <h3 className="font-medium text-gray-700 mb-2">{isHe ? 'סיכום אירועים' : 'Event Summary'}</h3>
              <div className="space-y-1">
                {events.map((ev, i) => (
                  <div key={i} className={`text-sm px-3 py-1 rounded ${
                    ev.type === 'goal' ? 'bg-green-50 text-green-700' : 'bg-yellow-50 text-yellow-700'
                  }`}>
                    <span className="font-mono text-xs mr-2">{ev.timeStr}</span>
                    {ev.text}
                  </div>
                ))}
              </div>
            </div>
          )}

          <button onClick={() => navigate('/')}
            className="w-full py-3 bg-gradient-to-r from-blue-600 to-purple-600 text-white rounded-lg font-medium hover:opacity-90 transition">
            {t('training.backToPlan')}
          </button>
        </div>
      )}
    </div>
  );
}
