// ── CONFIG ──────────────────────────────────────────────────────────────────
const EXERCISES = {
  pushup: {
    name: 'PUSH-UP',
    icon: '💪',
    tip: 'Side view works best',
    joints: { a: 'left_shoulder', b: 'left_elbow', c: 'left_wrist' },
    altJoints: { a: 'right_shoulder', b: 'right_elbow', c: 'right_wrist' },
    downAngle: 70,
    upAngle: 155,
    cueName: 'Elbow angle'
  },
  squat: {
    name: 'SQUAT',
    icon: '🦵',
    tip: 'Side view, full body in frame',
    joints: { a: 'left_hip', b: 'left_knee', c: 'left_ankle' },
    altJoints: { a: 'right_hip', b: 'right_knee', c: 'right_ankle' },
    downAngle: 80,
    upAngle: 160,
    cueName: 'Knee angle'
  },
  curl: {
    name: 'BICEP CURL',
    icon: '🏋️',
    tip: 'Side view, elbow visible',
    joints: { a: 'left_shoulder', b: 'left_elbow', c: 'left_wrist' },
    altJoints: { a: 'right_shoulder', b: 'right_elbow', c: 'right_wrist' },
    downAngle: 155,
    upAngle: 55,
    cueName: 'Curl angle',
    inverted: true
  },
  situp: {
    name: 'SIT-UP',
    icon: '🔥',
    tip: 'Side view, lie flat to start',
    joints: { a: 'left_shoulder', b: 'left_hip', c: 'left_knee' },
    altJoints: { a: 'right_shoulder', b: 'right_hip', c: 'right_knee' },
    downAngle: 160,
    upAngle: 70,
    cueName: 'Hip angle',
    inverted: true
  }
};

const REST_SECONDS = 30;
const TARGET_SETS = 3;

// ── STATE ────────────────────────────────────────────────────────────────────
let detector = null;
let animFrame = null;
let stream = null;

let currentExercise = null;
let repCount = 0;
let setCount = 0;
let setReps = [];
let phase = 'up'; // 'up' | 'down'
let isRunning = false;
let totalRepsSession = 0;
let sessionHistory = JSON.parse(localStorage.getItem('repcount_history') || '[]');
let workoutStartTime = null;

// ── DOM ──────────────────────────────────────────────────────────────────────
const homeScreen = document.getElementById('home-screen');
const workoutScreen = document.getElementById('workout-screen');
const summaryScreen = document.getElementById('summary-screen');
const video = document.getElementById('video');
const canvas = document.getElementById('pose-canvas');
const ctx = canvas.getContext('2d');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingText = document.getElementById('loading-text');
const permissionError = document.getElementById('permission-error');
const restOverlay = document.getElementById('rest-overlay');
const restTimerEl = document.getElementById('rest-timer');

const repNumberEl = document.getElementById('rep-number');
const exerciseTitleOverlay = document.getElementById('exercise-title-overlay');
const phaseDot = document.getElementById('phase-dot');
const phaseTextEl = document.getElementById('phase-text');
const angleTextEl = document.getElementById('angle-text');
const setsDisplay = document.getElementById('sets-display');

// home stats
const statTotalReps = document.getElementById('stat-total-reps');
const statTotalSessions = document.getElementById('stat-total-sessions');
const statBestSet = document.getElementById('stat-best-set');

// summary
const summaryExerciseName = document.getElementById('summary-exercise-name');
const summaryTotalReps = document.getElementById('summary-total-reps');
const summarySets = document.getElementById('summary-sets');
const summaryDuration = document.getElementById('summary-duration');
const setBreakdownList = document.getElementById('set-breakdown-list');

// ── INIT ─────────────────────────────────────────────────────────────────────
function init() {
  updateHomeStats();
  renderExerciseCards();
}

function updateHomeStats() {
  const totalReps = sessionHistory.reduce((s, h) => s + h.totalReps, 0);
  const bestSet = sessionHistory.reduce((best, h) => {
    const sessionBest = Math.max(...(h.sets || [0]));
    return sessionBest > best ? sessionBest : best;
  }, 0);
  statTotalReps.textContent = totalReps;
  statTotalSessions.textContent = sessionHistory.length;
  statBestSet.textContent = bestSet || '–';
}

function renderExerciseCards() {
  const list = document.getElementById('exercise-list');
  list.innerHTML = '';
  Object.entries(EXERCISES).forEach(([key, ex]) => {
    const card = document.createElement('div');
    card.className = 'exercise-card';
    card.innerHTML = `
      <div class="exercise-icon">${ex.icon}</div>
      <div class="exercise-info">
        <div class="exercise-name">${ex.name}</div>
        <div class="exercise-tip">${ex.tip}</div>
      </div>
      <div class="exercise-arrow">›</div>
    `;
    card.addEventListener('click', () => startWorkout(key));
    list.appendChild(card);
  });
}

// ── WORKOUT START ────────────────────────────────────────────────────────────
async function startWorkout(exerciseKey) {
  currentExercise = EXERCISES[exerciseKey];
  repCount = 0;
  setCount = 0;
  setReps = [];
  phase = 'up';
  isRunning = false;
  workoutStartTime = Date.now();

  showScreen('workout');
  exerciseTitleOverlay.textContent = currentExercise.name;
  repNumberEl.textContent = '0';
  renderSets();

  loadingOverlay.classList.remove('hidden');
  permissionError.classList.add('hidden');
  loadingText.textContent = 'Requesting camera…';

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false
    });
    video.srcObject = stream;
    await video.play();
  } catch (err) {
    loadingOverlay.classList.add('hidden');
    permissionError.classList.remove('hidden');
    console.error('Camera error:', err);
    return;
  }

  loadingText.textContent = 'Loading pose model…\n(first load may take 10s)';

  if (!detector) {
    try {
      const model = poseDetection.SupportedModels.MoveNet;
      detector = await poseDetection.createDetector(model, {
        modelType: poseDetection.movenet.modelType.SINGLEPOSE_LIGHTNING
      });
    } catch (err) {
      loadingText.textContent = 'Failed to load model. Check your connection.';
      console.error('Model error:', err);
      return;
    }
  }

  loadingOverlay.classList.add('hidden');
  isRunning = true;
  detectLoop();
}

// ── POSE DETECTION LOOP ──────────────────────────────────────────────────────
async function detectLoop() {
  if (!isRunning) return;

  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;

  try {
    const poses = await detector.estimatePoses(video);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (poses.length > 0) {
      const keypoints = poses[0].keypoints;
      drawSkeleton(keypoints);
      processRep(keypoints);
    }
  } catch (e) {
    // silently continue
  }

  animFrame = requestAnimationFrame(detectLoop);
}

// ── ANGLE CALCULATION ────────────────────────────────────────────────────────
function getAngle(kps, jointNames) {
  const get = name => kps.find(k => k.name === name);
  const a = get(jointNames.a);
  const b = get(jointNames.b);
  const c = get(jointNames.c);

  if (!a || !b || !c) return null;
  if (a.score < 0.3 || b.score < 0.3 || c.score < 0.3) return null;

  const radians = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(a.y - b.y, a.x - b.x);
  let angle = Math.abs(radians * (180 / Math.PI));
  if (angle > 180) angle = 360 - angle;
  return Math.round(angle);
}

// ── REP LOGIC ────────────────────────────────────────────────────────────────
function processRep(keypoints) {
  const ex = currentExercise;
  let angle = getAngle(keypoints, ex.joints);
  if (angle === null) angle = getAngle(keypoints, ex.altJoints);
  if (angle === null) {
    phaseTextEl.textContent = 'Position yourself in frame';
    angleTextEl.textContent = '–°';
    return;
  }

  angleTextEl.textContent = `${angle}°`;

  const isInverted = ex.inverted;

  if (!isInverted) {
    // e.g. pushup: go DOWN (small angle), then back UP (large angle)
    if (phase === 'up' && angle < ex.downAngle) {
      phase = 'down';
      phaseDot.className = 'phase-dot down';
      phaseTextEl.textContent = 'Hold… now push up';
    } else if (phase === 'down' && angle > ex.upAngle) {
      phase = 'up';
      countRep();
      phaseDot.className = 'phase-dot active';
      phaseTextEl.textContent = 'Go down';
    } else if (phase === 'up') {
      phaseDot.className = 'phase-dot active';
      phaseTextEl.textContent = 'Go down';
    }
  } else {
    // e.g. curl: go UP (small angle), then back DOWN (large angle)
    if (phase === 'up' && angle > ex.downAngle) {
      phase = 'down';
      phaseDot.className = 'phase-dot active';
      phaseTextEl.textContent = 'Curl up';
    } else if (phase === 'down' && angle < ex.upAngle) {
      phase = 'up';
      countRep();
      phaseDot.className = 'phase-dot down';
      phaseTextEl.textContent = 'Lower down';
    } else if (phase === 'up') {
      phaseDot.className = 'phase-dot active';
      phaseTextEl.textContent = 'Curl up';
    }
  }
}

function countRep() {
  repCount++;
  totalRepsSession++;
  repNumberEl.textContent = repCount;

  // pulse animation
  repNumberEl.classList.remove('pulse');
  void repNumberEl.offsetWidth;
  repNumberEl.classList.add('pulse');
  setTimeout(() => repNumberEl.classList.remove('pulse'), 150);

  // haptic
  if (navigator.vibrate) navigator.vibrate(40);
}

// ── SET MANAGEMENT ───────────────────────────────────────────────────────────
function endSet() {
  if (repCount === 0) return;

  setReps.push(repCount);
  setCount++;
  repCount = 0;
  phase = 'up';

  repNumberEl.textContent = '0';
  renderSets();

  if (setCount >= TARGET_SETS) {
    finishWorkout();
    return;
  }

  // show rest timer
  startRest();
}

function renderSets() {
  setsDisplay.innerHTML = '';
  for (let i = 0; i < TARGET_SETS; i++) {
    const dot = document.createElement('div');
    if (i < setCount) dot.className = 'set-dot done';
    else if (i === setCount) dot.className = 'set-dot active';
    else dot.className = 'set-dot';
    setsDisplay.appendChild(dot);
  }
}

let restInterval = null;
function startRest() {
  let remaining = REST_SECONDS;
  restOverlay.classList.remove('hidden');
  restTimerEl.textContent = remaining;

  restInterval = setInterval(() => {
    remaining--;
    restTimerEl.textContent = remaining;
    if (remaining <= 0) skipRest();
  }, 1000);
}

function skipRest() {
  clearInterval(restInterval);
  restOverlay.classList.add('hidden');
}

// ── FINISH ───────────────────────────────────────────────────────────────────
function finishWorkout() {
  isRunning = false;
  cancelAnimationFrame(animFrame);
  stopCamera();
  skipRest();

  const duration = Math.round((Date.now() - workoutStartTime) / 1000);
  const totalReps = setReps.reduce((s, r) => s + r, 0);

  // save to history
  const record = {
    date: new Date().toISOString(),
    exercise: currentExercise.name,
    sets: setReps,
    totalReps,
    duration
  };
  sessionHistory.push(record);
  localStorage.setItem('repcount_history', JSON.stringify(sessionHistory));

  showSummary(record);
}

function showSummary(record) {
  summaryExerciseName.textContent = record.exercise;
  summaryTotalReps.textContent = record.totalReps;
  summarySets.textContent = record.sets.length;
  summaryDuration.textContent = formatDuration(record.duration);

  setBreakdownList.innerHTML = '';
  record.sets.forEach((reps, i) => {
    const chip = document.createElement('div');
    chip.className = 'set-chip';
    chip.textContent = `Set ${i + 1}: ${reps}`;
    setBreakdownList.appendChild(chip);
  });

  showScreen('summary');
  updateHomeStats();
}

function formatDuration(secs) {
  if (secs < 60) return `${secs}s`;
  return `${Math.floor(secs / 60)}m ${secs % 60}s`;
}

// ── CAMERA CLEANUP ───────────────────────────────────────────────────────────
function stopCamera() {
  if (stream) {
    stream.getTracks().forEach(t => t.stop());
    stream = null;
  }
}

// ── SKELETON DRAWING ─────────────────────────────────────────────────────────
const CONNECTIONS = [
  ['left_shoulder', 'right_shoulder'],
  ['left_shoulder', 'left_elbow'], ['left_elbow', 'left_wrist'],
  ['right_shoulder', 'right_elbow'], ['right_elbow', 'right_wrist'],
  ['left_shoulder', 'left_hip'], ['right_shoulder', 'right_hip'],
  ['left_hip', 'right_hip'],
  ['left_hip', 'left_knee'], ['left_knee', 'left_ankle'],
  ['right_hip', 'right_knee'], ['right_knee', 'right_ankle']
];

function drawSkeleton(keypoints) {
  const kpMap = {};
  keypoints.forEach(kp => { kpMap[kp.name] = kp; });

  // lines
  ctx.strokeStyle = 'rgba(200, 241, 53, 0.6)';
  ctx.lineWidth = 2.5;
  CONNECTIONS.forEach(([a, b]) => {
    const kpA = kpMap[a], kpB = kpMap[b];
    if (kpA?.score > 0.3 && kpB?.score > 0.3) {
      ctx.beginPath();
      ctx.moveTo(kpA.x, kpA.y);
      ctx.lineTo(kpB.x, kpB.y);
      ctx.stroke();
    }
  });

  // joints
  keypoints.forEach(kp => {
    if (kp.score > 0.3) {
      ctx.beginPath();
      ctx.arc(kp.x, kp.y, 5, 0, 2 * Math.PI);
      ctx.fillStyle = '#c8f135';
      ctx.fill();
    }
  });
}

// ── SCREEN ROUTING ────────────────────────────────────────────────────────────
function showScreen(name) {
  homeScreen.classList.toggle('hidden', name !== 'home');
  workoutScreen.classList.toggle('hidden', name !== 'workout');
  summaryScreen.classList.toggle('hidden', name !== 'summary');
}

function goHome() {
  isRunning = false;
  cancelAnimationFrame(animFrame);
  stopCamera();
  skipRest();
  showScreen('home');
}

// ── EVENT LISTENERS ───────────────────────────────────────────────────────────
document.getElementById('btn-end-set').addEventListener('click', endSet);
document.getElementById('btn-stop').addEventListener('click', () => {
  if (repCount > 0 || setCount > 0) {
    setReps.push(repCount);
    finishWorkout();
  } else {
    goHome();
  }
});
document.getElementById('btn-skip-rest').addEventListener('click', skipRest);
document.getElementById('btn-again').addEventListener('click', () => {
  const exKey = Object.keys(EXERCISES).find(k => EXERCISES[k].name === currentExercise.name);
  startWorkout(exKey);
});
document.getElementById('btn-home').addEventListener('click', goHome);
document.getElementById('btn-retry-camera').addEventListener('click', () => {
  permissionError.classList.add('hidden');
  startWorkout(Object.keys(EXERCISES).find(k => EXERCISES[k].name === currentExercise.name));
});

// ── SERVICE WORKER ────────────────────────────────────────────────────────────
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// ── START ─────────────────────────────────────────────────────────────────────
init();
