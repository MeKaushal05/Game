(function () {
  'use strict';

  var L = window.SpaceDodgerLogic;
  var STATES = L.GAME_STATES;
  var CFG = L.CONFIG;
  var PU_CFG = L.POWERUP_CONFIG;

  // =========================================================================
  // 1. WEB AUDIO API PROCEDURAL SOUND ENGINE
  // =========================================================================
  var SoundEngine = (function () {
    var ctx = null;
    var masterGain = null;
    var muted = L.loadMuted();

    function ensureContext() {
      if (muted) return null;
      try {
        if (!ctx) {
          var AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (!AudioCtx) return null;
          ctx = new AudioCtx();
          masterGain = ctx.createGain();
          masterGain.gain.value = 0.28;
          masterGain.connect(ctx.destination);
        }
        if (ctx.state === 'suspended') {
          ctx.resume();
        }
        return ctx;
      } catch (_err) {
        return null;
      }
    }

    function unlock() {
      if (!muted) {
        ensureContext();
      }
    }

    function isMuted() {
      return muted;
    }

    function setMuted(nextMuted) {
      muted = Boolean(nextMuted);
      L.saveMuted(muted);
      try {
        if (masterGain && ctx) {
          masterGain.gain.setValueAtTime(muted ? 0 : 0.28, ctx.currentTime);
        }
      } catch (_err) {
        // Ignore audio state errors on locked contexts
      }
      return muted;
    }

    function playTone(freqStart, freqEnd, duration, type, volume, delay) {
      var audio = ensureContext();
      if (!audio || muted) return;
      try {
        var now = audio.currentTime + (delay || 0);
        var osc = audio.createOscillator();
        var gain = audio.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freqStart, now);
        if (freqEnd !== freqStart) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
        }
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(volume || 0.25, now + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
        osc.connect(gain);
        gain.connect(masterGain);
        osc.start(now);
        osc.stop(now + duration + 0.02);
      } catch (_err) {
        // Ignore transient oscillator errors
      }
    }

    function playNoiseBurst(duration, cutoffFreq, volume) {
      var audio = ensureContext();
      if (!audio || muted) return;
      try {
        var sampleRate = audio.sampleRate;
        var frameCount = Math.max(1, Math.floor(sampleRate * duration));
        var buffer = audio.createBuffer(1, frameCount, sampleRate);
        var data = buffer.getChannelData(0);
        for (var i = 0; i < frameCount; i++) {
          data[i] = (Math.random() * 2 - 1) * (1 - i / frameCount);
        }
        var source = audio.createBufferSource();
        source.buffer = buffer;

        var filter = audio.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(cutoffFreq, audio.currentTime);
        filter.frequency.exponentialRampToValueAtTime(110, audio.currentTime + duration);

        var gain = audio.createGain();
        gain.gain.setValueAtTime(volume || 0.35, audio.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);

        source.connect(filter);
        filter.connect(gain);
        gain.connect(masterGain);
        source.start();
      } catch (_err) {
        // Ignore buffer errors
      }
    }

    return {
      unlock: unlock,
      isMuted: isMuted,
      setMuted: setMuted,
      playLaunch: function () {
        playTone(280, 620, 0.16, 'triangle', 0.2);
        playTone(420, 840, 0.18, 'sine', 0.14, 0.05);
      },
      playDodge: function (multiplier) {
        var boost = Math.min(1.6, 1 + (multiplier - 1) * 0.12);
        playTone(520 * boost, 880 * boost, 0.09, 'sine', 0.14);
        playTone(760 * boost, 1080 * boost, 0.08, 'triangle', 0.09, 0.02);
      },
      playHit: function () {
        playNoiseBurst(0.28, 1200, 0.5);
        playTone(170, 42, 0.26, 'sawtooth', 0.32);
      },
      playShieldBreak: function () {
        playTone(920, 320, 0.22, 'sine', 0.22);
        playTone(1360, 480, 0.18, 'triangle', 0.16, 0.03);
      },
      playPowerup: function (type) {
        if (type === 'star') {
          playTone(660, 990, 0.1, 'triangle', 0.22);
          playTone(990, 1320, 0.14, 'sine', 0.22, 0.06);
          return;
        }
        if (type === 'slowmo') {
          playTone(720, 340, 0.24, 'sine', 0.22);
          playTone(540, 260, 0.26, 'triangle', 0.16, 0.05);
          return;
        }
        playTone(440, 660, 0.09, 'triangle', 0.2);
        playTone(660, 880, 0.1, 'triangle', 0.2, 0.06);
        playTone(880, 1180, 0.14, 'sine', 0.2, 0.12);
      },
      playGameOver: function () {
        playNoiseBurst(0.38, 900, 0.45);
        playTone(340, 220, 0.18, 'sawtooth', 0.24, 0);
        playTone(220, 140, 0.22, 'sawtooth', 0.22, 0.16);
        playTone(140, 65, 0.36, 'triangle', 0.25, 0.34);
      },
    };
  })();

  // =========================================================================
  // 2. DOM REFERENCES & UI BINDING
  // =========================================================================
  var canvas = document.getElementById('gameCanvas');
  var ctx = canvas.getContext('2d');

  var els = {
    hud: document.getElementById('hud'),
    scoreValue: document.getElementById('scoreValue'),
    comboBadge: document.getElementById('comboBadge'),
    comboFill: document.getElementById('comboFill'),
    hudBestValue: document.getElementById('hudBestValue'),
    powerupsHud: document.getElementById('powerupsHud'),
    livesDisplay: document.getElementById('livesDisplay'),
    muteBtn: document.getElementById('muteBtn'),
    soundOnIcon: document.getElementById('soundOnIcon'),
    soundOffIcon: document.getElementById('soundOffIcon'),
    pauseBtn: document.getElementById('pauseBtn'),

    titleScreen: document.getElementById('titleScreen'),
    titleBestValue: document.getElementById('titleBestValue'),
    titleMuteBtn: document.getElementById('titleMuteBtn'),
    titleMuteLabel: document.getElementById('titleMuteLabel'),
    startBtn: document.getElementById('startBtn'),

    pauseScreen: document.getElementById('pauseScreen'),
    pauseReason: document.getElementById('pauseReason'),
    resumeBtn: document.getElementById('resumeBtn'),
    pauseRestartBtn: document.getElementById('pauseRestartBtn'),
    pauseMuteBtn: document.getElementById('pauseMuteBtn'),

    gameOverScreen: document.getElementById('gameOverScreen'),
    newBestBanner: document.getElementById('newBestBanner'),
    finalScoreValue: document.getElementById('finalScoreValue'),
    finalBestValue: document.getElementById('finalBestValue'),
    finalTimeValue: document.getElementById('finalTimeValue'),
    finalComboValue: document.getElementById('finalComboValue'),
    restartBtn: document.getElementById('restartBtn'),

    touchControls: document.getElementById('touchControls'),
    touchLeftBtn: document.getElementById('touchLeftBtn'),
    touchRightBtn: document.getElementById('touchRightBtn'),
    touchHint: document.querySelector('.touch-hint'),
  };

  // =========================================================================
  // 3. GAME STATE & RENDER BUFFERS
  // =========================================================================
  var MAX_PARTICLES = 240;
  var MAX_TRAIL = 28;
  var MAX_POPUPS = 16;

  var viewport = L.computeViewportMetrics(window.innerWidth, window.innerHeight);
  var dpr = Math.min(window.devicePixelRatio || 1, 2);

  var state = {
    mode: STATES.TITLE,
    highScore: L.loadHighScore(),
    elapsed: 0,
    score: 0,
    streak: 0,
    peakMultiplier: 1.0,
    nearMissCount: 0,
    lives: CFG.MAX_LIVES,
    invincibleTimer: 0,
    shieldTimer: 0,
    slowmoTimer: 0,
    magnetTimer: 0,
    asteroidSpawnTimer: 0.3,
    powerupSpawnTimer: 8.5,
    gameOverCooldown: 0,
    shakeTime: 0,
    shakeDuration: 0.25,
    shakeIntensity: 0,
    hitFlash: 0,
    hasSeenTouch: false,
    isTouchMode: (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || window.innerWidth <= 768,
    ship: {
      x: viewport.logicalWidth / 2,
      y: viewport.logicalHeight - 92,
      vx: 0,
      bankAngle: 0,
    },
    asteroids: [],
    titleAsteroids: [],
    powerups: [],
    particles: [],
    shockwaves: [],
    popups: [],
    trail: [],
    stars: [],
  };

  var input = {
    left: false,
    right: false,
    touchLeft: false,
    touchRight: false,
    pointerDragging: false,
    pointerHoverActive: false,
    pointerTargetX: viewport.logicalWidth / 2,
    activePointerId: null,
  };

  // Pre-build 3 parallax star layers
  function initStars() {
    state.stars.length = 0;
    var layers = [
      { count: 48, speed: 24, sizeMin: 0.8, sizeMax: 1.4, alpha: 0.38 },
      { count: 36, speed: 58, sizeMin: 1.1, sizeMax: 2.0, alpha: 0.65 },
      { count: 22, speed: 115, sizeMin: 1.5, sizeMax: 2.6, alpha: 0.92 },
    ];
    var tints = ['#e2e8f0', '#bae6fd', '#ddd6fe', '#fef3c7'];
    for (var l = 0; l < layers.length; l++) {
      var cfg = layers[l];
      for (var i = 0; i < cfg.count; i++) {
        state.stars.push({
          x: Math.random() * viewport.logicalWidth,
          y: Math.random() * viewport.logicalHeight,
          speed: cfg.speed,
          size: L.lerp(cfg.sizeMin, cfg.sizeMax, Math.random()),
          alpha: cfg.alpha * (0.65 + 0.35 * Math.random()),
          twinklePhase: Math.random() * Math.PI * 2,
          color: tints[Math.floor(Math.random() * tints.length)],
        });
      }
    }
  }

  function initTitleBackdropAsteroids() {
    state.titleAsteroids.length = 0;
    for (var i = 0; i < 8; i++) {
      var r = L.lerp(16, 40, Math.random());
      var built = L.createAsteroidShape(r, 10, Math.random);
      state.titleAsteroids.push({
        x: Math.random() * viewport.logicalWidth,
        y: Math.random() * viewport.logicalHeight,
        vx: (Math.random() * 2 - 1) * 20,
        vy: L.lerp(45, 110, Math.random()),
        radius: r,
        maxRadius: built.maxRadius,
        shape: built.shape,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() * 2 - 1) * 0.8,
        palette: { fill: '#1c243b', stroke: '#475569', core: '#64748b' },
      });
    }
  }

  function getShipY() {
    var bottomPad = state.isTouchMode ? 148 : 88;
    return viewport.logicalHeight - bottomPad;
  }

  function resizeCanvas() {
    var rect = canvas.parentElement.getBoundingClientRect();
    viewport = L.computeViewportMetrics(rect.width || window.innerWidth, rect.height || window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.max(1, Math.floor(viewport.cssWidth * dpr));
    canvas.height = Math.max(1, Math.floor(viewport.cssHeight * dpr));

    var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    var nextTouch = state.hasSeenTouch || coarse || window.innerWidth <= 768;
    if (nextTouch !== state.isTouchMode) {
      state.isTouchMode = nextTouch;
      syncScreens();
    }

    state.ship.y = getShipY();
    state.ship.x = L.clamp(state.ship.x, 28, viewport.logicalWidth - 28);
    input.pointerTargetX = L.clamp(input.pointerTargetX, 28, viewport.logicalWidth - 28);

    // Reposition any stars that ended up outside wider resized area
    for (var i = 0; i < state.stars.length; i++) {
      if (state.stars[i].x > viewport.logicalWidth) {
        state.stars[i].x = Math.random() * viewport.logicalWidth;
      }
      if (state.stars[i].y > viewport.logicalHeight) {
        state.stars[i].y = Math.random() * viewport.logicalHeight;
      }
    }
  }

  // =========================================================================
  // 4. VISUAL FX HELPERS
  // =========================================================================
  function spawnParticles(x, y, count, color, speedMin, speedMax, lifeMin, lifeMax, sizeMin, sizeMax) {
    for (var i = 0; i < count; i++) {
      if (state.particles.length >= MAX_PARTICLES) {
        state.particles.shift();
      }
      var angle = Math.random() * Math.PI * 2;
      var speed = L.lerp(speedMin, speedMax, Math.random());
      state.particles.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: L.lerp(lifeMin, lifeMax, Math.random()),
        maxLife: 1,
        size: L.lerp(sizeMin, sizeMax, Math.random()),
        color: color,
      });
      state.particles[state.particles.length - 1].maxLife =
        state.particles[state.particles.length - 1].life;
    }
  }

  function spawnShockwave(x, y, maxRadius, color) {
    state.shockwaves.push({
      x: x,
      y: y,
      radius: 8,
      maxRadius: maxRadius,
      life: 0.38,
      maxLife: 0.38,
      color: color,
    });
  }

  function spawnPopup(x, y, text, color) {
    if (state.popups.length >= MAX_POPUPS) {
      state.popups.shift();
    }
    state.popups.push({
      x: L.clamp(x, 60, viewport.logicalWidth - 60),
      y: y,
      text: text,
      color: color,
      life: 0.95,
      maxLife: 0.95,
    });
  }

  function triggerShake(intensity, duration) {
    state.shakeIntensity = Math.max(state.shakeIntensity, intensity);
    state.shakeDuration = duration;
    state.shakeTime = duration;
  }

  // =========================================================================
  // 5. HUD & OVERLAY UPDATES
  // =========================================================================
  var lastRenderedLives = -1;
  var lastPowerupHtml = '';

  function renderLives() {
    if (lastRenderedLives === state.lives) return;
    lastRenderedLives = state.lives;
    var html = '';
    for (var i = 0; i < CFG.MAX_LIVES; i++) {
      var lostClass = i >= state.lives ? ' lost' : '';
      html +=
        '<svg class="life-icon' + lostClass + '" viewBox="0 0 24 24" aria-hidden="true">' +
        '<polygon points="12,2 21,20 12,16 3,20" fill="currentColor"></polygon>' +
        '</svg>';
    }
    els.livesDisplay.innerHTML = html;
    els.livesDisplay.setAttribute('aria-label', state.lives + ' of ' + CFG.MAX_LIVES + ' lives remaining');
  }

  function renderPowerupTimers() {
    var active = [];
    if (state.shieldTimer > 0) {
      active.push({ cfg: PU_CFG.shield, time: state.shieldTimer, suffix: ' • 1 HIT' });
    }
    if (state.slowmoTimer > 0) {
      active.push({ cfg: PU_CFG.slowmo, time: state.slowmoTimer, suffix: '' });
    }
    if (state.magnetTimer > 0) {
      active.push({ cfg: PU_CFG.magnet, time: state.magnetTimer, suffix: '' });
    }

    if (active.length === 0) {
      if (lastPowerupHtml !== '') {
        els.powerupsHud.innerHTML = '';
        lastPowerupHtml = '';
      }
      return;
    }

    var html = '';
    for (var i = 0; i < active.length; i++) {
      var item = active[i];
      var pct = L.clamp((item.time / item.cfg.duration) * 100, 0, 100).toFixed(1);
      var expiring = item.time <= 2.3 ? ' expiring' : '';
      html +=
        '<div class="powerup-pill' + expiring + '" style="--pu-color:' + item.cfg.color + ';--pu-glow:' + item.cfg.glow + ';">' +
        '<div class="powerup-pill-head"><span>' + item.cfg.label + '</span>' +
        '<span class="powerup-pill-time">' + item.time.toFixed(1) + 's</span></div>' +
        '<div class="powerup-bar-track"><div class="powerup-bar-fill" style="width:' + pct + '%"></div></div>' +
        '</div>';
    }
    if (html !== lastPowerupHtml) {
      els.powerupsHud.innerHTML = html;
      lastPowerupHtml = html;
    }
  }

  function updateMuteUI() {
    var muted = SoundEngine.isMuted();
    els.soundOnIcon.classList.toggle('hidden', muted);
    els.soundOffIcon.classList.toggle('hidden', !muted);
    els.muteBtn.classList.toggle('muted', muted);
    els.titleMuteLabel.textContent = muted ? 'SFX OFF' : 'SFX ON';
    els.titleMuteBtn.classList.toggle('muted', muted);
    els.pauseMuteBtn.textContent = muted ? 'SOUND: OFF' : 'SOUND: ON';
  }

  function updateHUD() {
    var displayScore = Math.floor(state.score);
    els.scoreValue.textContent = String(displayScore);
    els.hudBestValue.textContent = String(Math.max(state.highScore, displayScore));

    var combo = L.getComboInfo(state.streak);
    els.comboBadge.textContent = (Number.isInteger(combo.multiplier) ? combo.multiplier : combo.multiplier.toFixed(1)) + 'x';
    els.comboBadge.classList.toggle('hot', combo.multiplier >= 2.0 && combo.multiplier < 4.0);
    els.comboBadge.classList.toggle('max', combo.multiplier >= 4.0);
    els.comboFill.style.width = Math.round(combo.tierProgress * 100) + '%';

    renderLives();
    renderPowerupTimers();
  }

  function syncScreens() {
    var mode = state.mode;
    els.titleScreen.classList.toggle('hidden', mode !== STATES.TITLE);
    els.pauseScreen.classList.toggle('hidden', mode !== STATES.PAUSED);
    els.gameOverScreen.classList.toggle('hidden', mode !== STATES.GAMEOVER);
    els.hud.classList.toggle('hidden', mode === STATES.TITLE);
    els.touchControls.classList.toggle('hidden', !(mode === STATES.PLAYING && state.isTouchMode));

    if (mode === STATES.TITLE) {
      els.titleBestValue.textContent = String(state.highScore);
    }
  }

  // =========================================================================
  // 6. STATE TRANSITIONS
  // =========================================================================
  function clearActiveInputs() {
    input.left = false;
    input.right = false;
    input.touchLeft = false;
    input.touchRight = false;
    input.pointerDragging = false;
    input.pointerHoverActive = false;
    input.activePointerId = null;
    els.touchLeftBtn.classList.remove('active');
    els.touchRightBtn.classList.remove('active');
  }

  function resetRunState() {
    state.elapsed = 0;
    state.score = 0;
    state.streak = 0;
    state.peakMultiplier = 1.0;
    state.nearMissCount = 0;
    state.lives = CFG.MAX_LIVES;
    state.invincibleTimer = 0;
    state.shieldTimer = 0;
    state.slowmoTimer = 0;
    state.magnetTimer = 0;
    state.asteroidSpawnTimer = 0.25;
    state.powerupSpawnTimer = 8.5;
    state.gameOverCooldown = 0;
    state.shakeTime = 0;
    state.shakeIntensity = 0;
    state.hitFlash = 0;

    state.asteroids.length = 0;
    state.powerups.length = 0;
    state.particles.length = 0;
    state.shockwaves.length = 0;
    state.popups.length = 0;
    state.trail.length = 0;

    state.ship.x = viewport.logicalWidth / 2;
    state.ship.y = getShipY();
    state.ship.vx = 0;
    state.ship.bankAngle = 0;
    input.pointerTargetX = state.ship.x;

    lastRenderedLives = -1;
    lastPowerupHtml = '';
    if (els.touchHint) {
      els.touchHint.style.opacity = '1';
    }
  }

  function startGame() {
    SoundEngine.unlock();
    SoundEngine.playLaunch();
    clearActiveInputs();
    resetRunState();
    state.mode = STATES.PLAYING;
    updateHUD();
    syncScreens();
  }

  function pauseGame(reasonText) {
    if (state.mode !== STATES.PLAYING) return;
    clearActiveInputs();
    state.mode = STATES.PAUSED;
    els.pauseReason.textContent = reasonText || 'Take a breather, pilot.';
    syncScreens();
  }

  function resumeGame() {
    if (state.mode !== STATES.PAUSED) return;
    SoundEngine.unlock();
    clearActiveInputs();
    state.mode = STATES.PLAYING;
    syncScreens();
  }

  function triggerGameOver() {
    SoundEngine.playGameOver();
    clearActiveInputs();
    state.mode = STATES.GAMEOVER;
    state.gameOverCooldown = 0.25;
    state.shieldTimer = 0;
    state.slowmoTimer = 0;
    state.magnetTimer = 0;

    var finalScore = Math.floor(state.score);
    var saved = L.saveHighScore(finalScore);
    state.highScore = saved.highScore;

    els.finalScoreValue.textContent = String(finalScore);
    els.finalBestValue.textContent = String(state.highScore);
    els.finalTimeValue.textContent = state.elapsed.toFixed(1) + 's';
    els.finalComboValue.textContent =
      (Number.isInteger(state.peakMultiplier) ? state.peakMultiplier : state.peakMultiplier.toFixed(1)) + 'x';
    els.newBestBanner.classList.toggle('hidden', !saved.isNewBest);

    updateHUD();
    syncScreens();
  }

  // =========================================================================
  // 7. SIMULATION STEP (DELTA-TIME)
  // =========================================================================
  function spawnPowerUp() {
    if (state.powerups.length >= CFG.MAX_POWERUPS_ON_SCREEN) return;
    var type = L.choosePowerUpType(state.magnetTimer > 0, Math.random);
    var cfg = PU_CFG[type];
    var margin = cfg.radius + 20;
    var x = margin + Math.random() * Math.max(40, viewport.logicalWidth - margin * 2);
    state.powerups.push({
      type: type,
      x: x,
      y: -cfg.radius - 14,
      vy: type === 'star' ? 150 : 125,
      radius: cfg.radius,
      phase: Math.random() * Math.PI * 2,
    });
  }

  function applyPowerUp(pu) {
    var cfg = PU_CFG[pu.type];
    SoundEngine.playPowerup(pu.type);
    spawnParticles(pu.x, pu.y, 18, cfg.color, 60, 220, 0.25, 0.55, 2, 4.5);
    spawnShockwave(pu.x, pu.y, 68, cfg.color);

    if (pu.type === 'shield') {
      state.shieldTimer = cfg.duration;
      spawnPopup(pu.x, pu.y - 12, 'SHIELD READY!', cfg.color);
    } else if (pu.type === 'slowmo') {
      state.slowmoTimer = cfg.duration;
      spawnPopup(pu.x, pu.y - 12, 'SLOW-MO!', cfg.color);
    } else if (pu.type === 'magnet') {
      state.magnetTimer = cfg.duration;
      spawnPopup(pu.x, pu.y - 12, 'MAGNET!', cfg.color);
    } else if (pu.type === 'star') {
      state.streak += 2;
      var combo = L.getComboInfo(state.streak);
      state.peakMultiplier = Math.max(state.peakMultiplier, combo.multiplier);
      var pts = L.calculateBonusPoints(CFG.BONUS_STAR_BASE_POINTS, combo.multiplier);
      state.score += pts;
      spawnPopup(pu.x, pu.y - 12, '+' + pts + ' STAR!', cfg.color);
    }
  }

  function updateShip(dt) {
    var ship = state.ship;
    var minX = 26;
    var maxX = viewport.logicalWidth - 26;
    var moveDir = (input.right || input.touchRight ? 1 : 0) - (input.left || input.touchLeft ? 1 : 0);

    if (moveDir !== 0) {
      input.pointerHoverActive = false;
      var targetVx = moveDir * CFG.SHIP_SPEED;
      var diffVx = targetVx - ship.vx;
      var maxDelta = CFG.SHIP_ACCEL * dt;
      ship.vx += L.clamp(diffVx, -maxDelta, maxDelta);
      ship.x += ship.vx * dt;
      input.pointerTargetX = ship.x;
    } else if (input.pointerDragging || input.pointerHoverActive) {
      var targetX = L.clamp(input.pointerTargetX, minX, maxX);
      var dx = targetX - ship.x;
      var step = dx * (1 - Math.exp(-22 * dt));
      var maxStep = CFG.SHIP_DRAG_SPEED * dt;
      step = L.clamp(step, -maxStep, maxStep);
      ship.vx = dt > 1e-5 ? step / dt : 0;
      ship.x += step;
    } else {
      // Smooth braking when idle
      var brake = CFG.SHIP_ACCEL * 1.15 * dt;
      if (Math.abs(ship.vx) <= brake) {
        ship.vx = 0;
      } else {
        ship.vx -= Math.sign(ship.vx) * brake;
      }
      ship.x += ship.vx * dt;
    }

    if (ship.x <= minX) {
      ship.x = minX;
      if (ship.vx < 0) ship.vx = 0;
    } else if (ship.x >= maxX) {
      ship.x = maxX;
      if (ship.vx > 0) ship.vx = 0;
    }

    ship.y = getShipY();
    var targetBank = L.clamp(ship.vx / CFG.SHIP_SPEED, -1, 1) * 0.34;
    ship.bankAngle += (targetBank - ship.bankAngle) * Math.min(1, dt * 14);

    // Record thruster trail
    if (state.mode === STATES.PLAYING) {
      state.trail.push({
        x: ship.x - Math.sin(ship.bankAngle) * 18,
        y: ship.y + 18,
        life: 0.24,
        maxLife: 0.24,
        size: 5.5 + Math.random() * 2.5,
      });
      if (state.trail.length > MAX_TRAIL) {
        state.trail.shift();
      }
    }
  }

  function updateEffects(dt) {
    // Parallax stars
    var speedFactor = state.mode === STATES.PLAYING
      ? (state.slowmoTimer > 0 ? 0.52 : 1 + Math.min(0.9, state.elapsed / 90))
      : 0.45;
    for (var s = 0; s < state.stars.length; s++) {
      var star = state.stars[s];
      star.y += star.speed * speedFactor * dt;
      star.twinklePhase += dt * 3.2;
      if (star.y > viewport.logicalHeight + 4) {
        star.y = -4;
        star.x = Math.random() * viewport.logicalWidth;
      }
    }

    // Engine trail
    for (var t = state.trail.length - 1; t >= 0; t--) {
      state.trail[t].y += 140 * dt;
      state.trail[t].life -= dt;
      if (state.trail[t].life <= 0) {
        state.trail.splice(t, 1);
      }
    }

    // Particles
    for (var p = state.particles.length - 1; p >= 0; p--) {
      var pt = state.particles[p];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= Math.pow(0.2, dt);
      pt.vy *= Math.pow(0.2, dt);
      pt.life -= dt;
      if (pt.life <= 0) {
        state.particles.splice(p, 1);
      }
    }

    // Shockwaves
    for (var w = state.shockwaves.length - 1; w >= 0; w--) {
      var sw = state.shockwaves[w];
      sw.life -= dt;
      var ratio = 1 - sw.life / sw.maxLife;
      sw.radius = L.lerp(8, sw.maxRadius, 1 - Math.pow(1 - ratio, 2));
      if (sw.life <= 0) {
        state.shockwaves.splice(w, 1);
      }
    }

    // Score Popups
    for (var k = state.popups.length - 1; k >= 0; k--) {
      var pop = state.popups[k];
      pop.y -= 44 * dt;
      pop.life -= dt;
      if (pop.life <= 0) {
        state.popups.splice(k, 1);
      }
    }

    // Screen shake & hit flash
    if (state.shakeTime > 0) {
      state.shakeTime = Math.max(0, state.shakeTime - dt);
      if (state.shakeTime === 0) state.shakeIntensity = 0;
    }
    if (state.hitFlash > 0) {
      state.hitFlash = Math.max(0, state.hitFlash - dt * 2.8);
    }
  }

  function updatePlaying(dt) {
    state.elapsed += dt;
    if (state.elapsed > 4 && els.touchHint) {
      els.touchHint.style.opacity = '0';
    }

    // Decrement active timers
    if (state.invincibleTimer > 0) state.invincibleTimer = Math.max(0, state.invincibleTimer - dt);
    if (state.shieldTimer > 0) state.shieldTimer = Math.max(0, state.shieldTimer - dt);
    if (state.slowmoTimer > 0) state.slowmoTimer = Math.max(0, state.slowmoTimer - dt);
    if (state.magnetTimer > 0) state.magnetTimer = Math.max(0, state.magnetTimer - dt);

    updateShip(dt);

    // Survival score accumulation
    var comboInfo = L.getComboInfo(state.streak);
    state.peakMultiplier = Math.max(state.peakMultiplier, comboInfo.multiplier);
    state.score = L.addSurvivalScore(state.score, dt, comboInfo.multiplier);

    // Spawning
    var diff = L.getDifficultyParams(state.elapsed, viewport.logicalWidth);
    var spawnDt = state.slowmoTimer > 0 ? dt * CFG.SLOWMO_SPAWN_FACTOR : dt;
    state.asteroidSpawnTimer -= spawnDt;
    while (state.asteroidSpawnTimer <= 0) {
      var spawned = L.spawnAsteroid(
        state.asteroids,
        state.elapsed,
        viewport.logicalWidth,
        state.ship.x,
        Math.random
      );
      if (spawned) {
        state.asteroids.push(spawned);
      }
      state.asteroidSpawnTimer += diff.spawnInterval * L.lerp(0.75, 1.25, Math.random());
    }

    state.powerupSpawnTimer -= dt;
    if (state.powerupSpawnTimer <= 0) {
      spawnPowerUp();
      state.powerupSpawnTimer = state.magnetTimer > 0 ? L.lerp(5.2, 8.2, Math.random()) : L.lerp(7.5, 11.5, Math.random());
    }

    // Update asteroids & collisions
    var timeScale = state.slowmoTimer > 0 ? CFG.SLOWMO_SPEED_FACTOR : 1.0;
    for (var i = state.asteroids.length - 1; i >= 0; i--) {
      var a = state.asteroids[i];
      a.x += a.vx * timeScale * dt;
      a.y += a.vy * timeScale * dt;
      a.angle += a.spin * timeScale * dt;

      // Bounce softly off horizontal edges so drifted asteroids stay in play
      if (a.x < a.radius && a.vx < 0) a.vx = -a.vx;
      if (a.x > viewport.logicalWidth - a.radius && a.vx > 0) a.vx = -a.vx;

      var col = L.checkShipAsteroidCollision(state.ship, a);
      if (col.hit) {
        a.nearMissPending = false;
        var hitRes = L.resolveHit({
          lives: state.lives,
          shieldTimer: state.shieldTimer,
          invincibleTimer: state.invincibleTimer,
        });

        if (hitRes.outcome !== 'ignored') {
          state.asteroids.splice(i, 1);
          if (hitRes.outcome === 'shield_absorbed') {
            state.shieldTimer = 0;
            state.invincibleTimer = hitRes.invincibleTimer;
            SoundEngine.playShieldBreak();
            triggerShake(7, 0.25);
            spawnParticles(a.x, a.y, 26, '#22d3ee', 80, 300, 0.28, 0.6, 2, 5);
            spawnShockwave(state.ship.x, state.ship.y, 85, '#22d3ee');
            spawnPopup(state.ship.x, state.ship.y - 34, 'SHIELD SAVED!', '#22d3ee');
          } else {
            state.lives = hitRes.lives;
            state.invincibleTimer = hitRes.invincibleTimer;
            state.streak = 0;
            state.hitFlash = 0.85;
            triggerShake(13, 0.34);
            spawnParticles(state.ship.x, state.ship.y, 34, '#f43f5e', 90, 340, 0.3, 0.75, 2.5, 6);
            spawnParticles(a.x, a.y, 18, a.palette.core, 70, 260, 0.25, 0.55, 2, 4.5);
            spawnShockwave(state.ship.x, state.ship.y, 105, '#f43f5e');
            if (hitRes.outcome === 'game_over') {
              triggerGameOver();
              return;
            } else {
              SoundEngine.playHit();
              spawnPopup(state.ship.x, state.ship.y - 34, 'HULL HIT! COMBO LOST', '#fb7185');
            }
          }
          continue;
        }
      } else {
        // Track near-miss without awarding prematurely while asteroid is still above ship
        if (state.invincibleTimer <= 0 && col.minClearance <= CFG.NEAR_MISS_MARGIN) {
          a.nearMissPending = true;
        }
        if (a.nearMissPending && !a.nearMissDone && a.y > state.ship.y + 14) {
          a.nearMissDone = true;
          a.nearMissPending = false;
          state.nearMissCount += 1;
          state.streak += 3;
          var updatedCombo = L.getComboInfo(state.streak);
          state.peakMultiplier = Math.max(state.peakMultiplier, updatedCombo.multiplier);
          var bonus = L.calculateBonusPoints(CFG.NEAR_MISS_BASE_POINTS, updatedCombo.multiplier);
          state.score += bonus;
          SoundEngine.playDodge(updatedCombo.multiplier);
          spawnParticles(state.ship.x, state.ship.y, 8, '#38bdf8', 40, 130, 0.2, 0.4, 1.5, 3);
          spawnPopup(state.ship.x, state.ship.y - 30, 'NEAR MISS +' + bonus + '!', '#38bdf8');
        }
      }

      if (a.y > viewport.logicalHeight + a.maxRadius + 30) {
        if (!a.nearMissDone) {
          state.streak += 1;
        }
        state.asteroids.splice(i, 1);
      }
    }

    // Update power-ups & magnet attraction
    for (var j = state.powerups.length - 1; j >= 0; j--) {
      var pu = state.powerups[j];
      pu.phase += dt * 4.5;
      if (state.magnetTimer > 0) {
        var dx = state.ship.x - pu.x;
        var dy = state.ship.y - pu.y;
        var dist = Math.hypot(dx, dy);
        if (dist > 1 && dist <= CFG.MAGNET_RADIUS) {
          var pull = CFG.MAGNET_PULL_SPEED * dt;
          pu.x += (dx / dist) * pull;
          pu.y += (dy / dist) * pull;
        } else {
          pu.y += pu.vy * dt;
        }
      } else {
        pu.y += pu.vy * dt;
      }

      if (L.checkCircleOverlap(state.ship.x, state.ship.y, 21, pu.x, pu.y, pu.radius)) {
        state.powerups.splice(j, 1);
        applyPowerUp(pu);
        continue;
      }

      if (pu.y > viewport.logicalHeight + 40) {
        state.powerups.splice(j, 1);
      }
    }

    updateEffects(dt);
    updateHUD();
  }

  function updateTitleBackdrop(dt) {
    for (var i = 0; i < state.titleAsteroids.length; i++) {
      var a = state.titleAsteroids[i];
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      a.angle += a.spin * dt;
      if (a.y > viewport.logicalHeight + a.maxRadius + 20) {
        a.y = -a.maxRadius - 20;
        a.x = Math.random() * viewport.logicalWidth;
      }
      if (a.x < -a.maxRadius) a.x = viewport.logicalWidth + a.maxRadius;
      if (a.x > viewport.logicalWidth + a.maxRadius) a.x = -a.maxRadius;
    }
    updateEffects(dt);
  }

  // =========================================================================
  // 8. NEON CANVAS RENDERER
  // =========================================================================
  function drawBackground() {
    var w = viewport.logicalWidth;
    var h = viewport.logicalHeight;

    // Deep space radial nebula
    var bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.25, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
    bgGrad.addColorStop(0, state.slowmoTimer > 0 ? '#18133a' : '#0c1430');
    bgGrad.addColorStop(0.55, '#070b1e');
    bgGrad.addColorStop(1, '#03050e');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle parallax stars
    for (var i = 0; i < state.stars.length; i++) {
      var st = state.stars[i];
      var twinkle = 0.72 + 0.28 * Math.sin(st.twinklePhase);
      ctx.globalAlpha = st.alpha * twinkle;
      ctx.fillStyle = st.color;
      ctx.beginPath();
      ctx.arc(st.x, st.y, st.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Slow-Mo subtle chrono vignette border
    if (state.slowmoTimer > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.35)';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.restore();
    }
  }

  function drawAsteroid(a, isBackdrop) {
    ctx.save();
    ctx.translate(a.x, a.y);
    ctx.rotate(a.angle);

    ctx.beginPath();
    for (var i = 0; i < a.shape.length; i++) {
      var pt = a.shape[i];
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();

    ctx.fillStyle = a.palette.fill;
    ctx.fill();

    if (!isBackdrop) {
      ctx.shadowColor = a.palette.stroke;
      ctx.shadowBlur = a.tier === 'large' ? 14 : 10;
    }
    ctx.strokeStyle = a.palette.stroke;
    ctx.lineWidth = a.tier === 'large' ? 2.5 : 2;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Inner facet highlight / crater detail
    ctx.beginPath();
    ctx.arc(-a.radius * 0.22, -a.radius * 0.16, a.radius * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = isBackdrop ? 'rgba(148,163,184,0.12)' : 'rgba(255, 255, 255, 0.08)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(a.radius * 0.24, a.radius * 0.2, a.radius * 0.14, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawPowerUp(pu) {
    var cfg = PU_CFG[pu.type];
    var pulse = 1 + Math.sin(pu.phase) * 0.09;
    ctx.save();
    ctx.translate(pu.x, pu.y);
    ctx.scale(pulse, pulse);

    // Outer halo
    ctx.beginPath();
    ctx.arc(0, 0, pu.radius + 5, 0, Math.PI * 2);
    ctx.fillStyle = cfg.glow;
    ctx.globalAlpha = 0.24;
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.shadowColor = cfg.color;
    ctx.shadowBlur = 14;

    if (pu.type === 'star') {
      // 5-pointed star
      ctx.beginPath();
      for (var i = 0; i < 10; i++) {
        var r = i % 2 === 0 ? pu.radius : pu.radius * 0.46;
        var ang = (i * Math.PI) / 5 - Math.PI / 2 + Math.sin(pu.phase * 0.5) * 0.15;
        var sx = Math.cos(ang) * r;
        var sy = Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.closePath();
      ctx.fillStyle = '#fde047';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      // Glowing badge orb
      ctx.beginPath();
      ctx.arc(0, 0, pu.radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(9, 14, 32, 0.9)';
      ctx.fill();
      ctx.strokeStyle = cfg.color;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#ffffff';
      ctx.fillStyle = cfg.color;
      ctx.lineWidth = 2;

      if (pu.type === 'shield') {
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.lineTo(7, -4);
        ctx.lineTo(6, 4);
        ctx.lineTo(0, 9);
        ctx.lineTo(-6, 4);
        ctx.lineTo(-7, -4);
        ctx.closePath();
        ctx.strokeStyle = cfg.color;
        ctx.stroke();
      } else if (pu.type === 'slowmo') {
        ctx.beginPath();
        ctx.arc(0, 0, 7, 0, Math.PI * 2);
        ctx.strokeStyle = cfg.color;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -4.5);
        ctx.moveTo(0, 0);
        ctx.lineTo(3.5, 2);
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
      } else if (pu.type === 'magnet') {
        ctx.beginPath();
        ctx.arc(0, -1, 6.5, Math.PI, 0, false);
        ctx.lineTo(6.5, 6);
        ctx.moveTo(-6.5, -1);
        ctx.lineTo(-6.5, 6);
        ctx.strokeStyle = cfg.color;
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  function drawShip() {
    if (state.mode === STATES.GAMEOVER) return;

    // Blink effect during post-hit invincibility
    if (state.invincibleTimer > 0 && Math.floor(state.invincibleTimer * 16) % 2 === 0) {
      return;
    }

    var ship = state.ship;

    // Draw fading engine trail behind ship
    for (var i = 0; i < state.trail.length; i++) {
      var tr = state.trail[i];
      var alpha = (tr.life / tr.maxLife) * 0.48;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = state.slowmoTimer > 0 ? '#c084fc' : '#22d3ee';
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, tr.size * (tr.life / tr.maxLife), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.bankAngle);

    // Magnet field aura ring
    if (state.magnetTimer > 0) {
      var magPulse = 36 + Math.sin(state.elapsed * 7) * 5;
      ctx.beginPath();
      ctx.arc(0, 2, magPulse, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.35)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Thruster flame
    var flameLen = 13 + Math.random() * 8;
    var flameGrad = ctx.createLinearGradient(0, 14, 0, 14 + flameLen);
    flameGrad.addColorStop(0, '#ffffff');
    flameGrad.addColorStop(0.35, '#22d3ee');
    flameGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = flameGrad;
    ctx.beginPath();
    ctx.moveTo(-6, 15);
    ctx.lineTo(0, 16 + flameLen);
    ctx.lineTo(6, 15);
    ctx.closePath();
    ctx.fill();

    // Main starfighter delta hull
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 16;

    var hullGrad = ctx.createLinearGradient(0, -24, 0, 20);
    hullGrad.addColorStop(0, '#f8fafc');
    hullGrad.addColorStop(0.45, '#38bdf8');
    hullGrad.addColorStop(1, '#0284c7');

    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(19, 14);
    ctx.lineTo(8, 12);
    ctx.lineTo(4, 18);
    ctx.lineTo(-4, 18);
    ctx.lineTo(-8, 12);
    ctx.lineTo(-19, 14);
    ctx.closePath();
    ctx.fillStyle = hullGrad;
    ctx.fill();
    ctx.strokeStyle = '#a5f3fc';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    ctx.shadowBlur = 0;

    // Wing accent stripes
    ctx.fillStyle = '#f43f5e';
    ctx.beginPath();
    ctx.moveTo(-14, 8);
    ctx.lineTo(-17, 13);
    ctx.lineTo(-10, 11);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(14, 8);
    ctx.lineTo(17, 13);
    ctx.lineTo(10, 11);
    ctx.closePath();
    ctx.fill();

    // Glowing cockpit canopy
    ctx.beginPath();
    ctx.ellipse(0, -4, 4.2, 8.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.restore();

    // Shield energy bubble around ship
    if (state.shieldTimer > 0) {
      var flicker = state.shieldTimer <= 2.3 && Math.floor(state.shieldTimer * 10) % 2 === 0;
      if (!flicker) {
        ctx.save();
        ctx.translate(ship.x, ship.y);
        ctx.beginPath();
        ctx.arc(0, 0, 31, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(34, 211, 238, 0.12)';
        ctx.fill();
        ctx.shadowColor = '#22d3ee';
        ctx.shadowBlur = 14;
        ctx.strokeStyle = '#22d3ee';
        ctx.lineWidth = 2.2;
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function drawEffects() {
    // Shockwaves
    for (var w = 0; w < state.shockwaves.length; w++) {
      var sw = state.shockwaves[w];
      ctx.save();
      ctx.globalAlpha = Math.max(0, sw.life / sw.maxLife) * 0.75;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Particles
    for (var p = 0; p < state.particles.length; p++) {
      var pt = state.particles[p];
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.4 + 0.6 * (pt.life / pt.maxLife)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Score & Near-Miss Popups
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '800 14px ui-sans-serif, system-ui, sans-serif';
    for (var k = 0; k < state.popups.length; k++) {
      var pop = state.popups[k];
      ctx.globalAlpha = Math.min(1, (pop.life / pop.maxLife) * 1.4);
      ctx.fillStyle = '#040712';
      ctx.fillText(pop.text, pop.x + 1, pop.y + 1);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.restore();
  }

  function render() {
    ctx.save();
    ctx.setTransform(dpr * viewport.scale, 0, 0, dpr * viewport.scale, 0, 0);

    // Apply screen shake offset
    if (state.shakeTime > 0 && state.shakeIntensity > 0) {
      var decay = state.shakeTime / Math.max(0.01, state.shakeDuration);
      var mag = state.shakeIntensity * decay;
      ctx.translate((Math.random() * 2 - 1) * mag, (Math.random() * 2 - 1) * mag);
    }

    drawBackground();

    if (state.mode === STATES.TITLE) {
      for (var i = 0; i < state.titleAsteroids.length; i++) {
        drawAsteroid(state.titleAsteroids[i], true);
      }
    } else {
      for (var j = 0; j < state.powerups.length; j++) {
        drawPowerUp(state.powerups[j]);
      }
      for (var k = 0; k < state.asteroids.length; k++) {
        drawAsteroid(state.asteroids[k], false);
      }
      drawShip();
      drawEffects();
    }

    // Subtle red hit flash
    if (state.hitFlash > 0) {
      ctx.fillStyle = 'rgba(244, 63, 94, ' + (state.hitFlash * 0.24).toFixed(3) + ')';
      ctx.fillRect(0, 0, viewport.logicalWidth, viewport.logicalHeight);
    }

    ctx.restore();
  }

  // =========================================================================
  // 9. INPUT LISTENERS & AUTO-PAUSE
  // =========================================================================
  function clientXToLogicalX(clientX) {
    var rect = canvas.getBoundingClientRect();
    return ((clientX - rect.left) / Math.max(1, rect.width)) * viewport.logicalWidth;
  }

  window.addEventListener('keydown', function (e) {
    SoundEngine.unlock();
    var code = e.code;

    if (code === 'ArrowLeft' || code === 'KeyA') {
      input.left = true;
      if (state.mode === STATES.PLAYING) e.preventDefault();
    } else if (code === 'ArrowRight' || code === 'KeyD') {
      input.right = true;
      if (state.mode === STATES.PLAYING) e.preventDefault();
    } else if (code === 'KeyM') {
      SoundEngine.setMuted(!SoundEngine.isMuted());
      updateMuteUI();
    } else if (code === 'KeyP' || code === 'Escape') {
      if (state.mode === STATES.PLAYING) {
        e.preventDefault();
        pauseGame();
      } else if (state.mode === STATES.PAUSED) {
        e.preventDefault();
        resumeGame();
      }
    } else if (code === 'Space' || code === 'Enter') {
      e.preventDefault();
      if (state.mode === STATES.TITLE) {
        startGame();
      } else if (state.mode === STATES.GAMEOVER && state.gameOverCooldown <= 0) {
        startGame();
      } else if (state.mode === STATES.PAUSED) {
        resumeGame();
      }
    }
  });

  window.addEventListener('keyup', function (e) {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') input.left = false;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') input.right = false;
  });

  // Pointer steering on canvas (mouse drag + smooth desktop pointer + touch drag)
  canvas.addEventListener('pointerdown', function (e) {
    SoundEngine.unlock();
    if (e.pointerType === 'touch') {
      state.hasSeenTouch = true;
      if (!state.isTouchMode) {
        state.isTouchMode = true;
        state.ship.y = getShipY();
        syncScreens();
      }
    } else if (e.pointerType === 'mouse') {
      state.hasSeenTouch = false;
      var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      if (!coarse && window.innerWidth > 768 && state.isTouchMode) {
        state.isTouchMode = false;
        state.ship.y = getShipY();
        syncScreens();
      }
    }
    if (state.mode !== STATES.PLAYING) return;
    input.pointerDragging = true;
    input.activePointerId = e.pointerId;
    input.pointerTargetX = clientXToLogicalX(e.clientX);
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (_err) {
      // Ignore synthetic event errors
    }
  });

  canvas.addEventListener('pointermove', function (e) {
    if (state.mode !== STATES.PLAYING) return;
    if (input.pointerDragging && e.pointerId === input.activePointerId) {
      input.pointerTargetX = clientXToLogicalX(e.clientX);
    } else if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      // Gentle responsive mouse steering when moving mouse inside playfield below top HUD
      var rect = canvas.getBoundingClientRect();
      if (e.clientY - rect.top > 72) {
        input.pointerHoverActive = true;
        input.pointerTargetX = clientXToLogicalX(e.clientX);
      }
    }
  });

  function endCanvasDrag(e) {
    if (e.pointerId === input.activePointerId) {
      input.pointerDragging = false;
      input.activePointerId = null;
    }
  }
  canvas.addEventListener('pointerup', endCanvasDrag);
  canvas.addEventListener('pointercancel', endCanvasDrag);
  canvas.addEventListener('pointerleave', function () {
    input.pointerHoverActive = false;
  });

  // On-screen touch arrow buttons
  function bindTouchPad(btn, prop) {
    var activeId = null;
    btn.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      e.stopPropagation();
      SoundEngine.unlock();
      activeId = e.pointerId;
      input[prop] = true;
      btn.classList.add('active');
      try {
        btn.setPointerCapture(e.pointerId);
      } catch (_err) {
        // Ignore
      }
    });
    function release(e) {
      if (activeId === null || e.pointerId === activeId) {
        activeId = null;
        input[prop] = false;
        btn.classList.remove('active');
      }
    }
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('lostpointercapture', release);
  }
  bindTouchPad(els.touchLeftBtn, 'touchLeft');
  bindTouchPad(els.touchRightBtn, 'touchRight');

  // UI Buttons
  function blurOnActivate(fn) {
    return function (e) {
      if (e && e.currentTarget && typeof e.currentTarget.blur === 'function') {
        e.currentTarget.blur();
      }
      fn(e);
    };
  }

  els.startBtn.addEventListener('click', blurOnActivate(startGame));
  els.restartBtn.addEventListener('click', blurOnActivate(startGame));
  els.resumeBtn.addEventListener('click', blurOnActivate(resumeGame));
  els.pauseRestartBtn.addEventListener('click', blurOnActivate(startGame));

  els.pauseBtn.addEventListener('click', blurOnActivate(function (e) {
    e.stopPropagation();
    SoundEngine.unlock();
    if (state.mode === STATES.PLAYING) pauseGame();
    else if (state.mode === STATES.PAUSED) resumeGame();
  }));

  function toggleMuteFromBtn(e) {
    e.stopPropagation();
    if (e && e.currentTarget && typeof e.currentTarget.blur === 'function') {
      e.currentTarget.blur();
    }
    SoundEngine.setMuted(!SoundEngine.isMuted());
    SoundEngine.unlock();
    updateMuteUI();
  }
  els.muteBtn.addEventListener('click', toggleMuteFromBtn);
  els.titleMuteBtn.addEventListener('click', toggleMuteFromBtn);
  els.pauseMuteBtn.addEventListener('click', toggleMuteFromBtn);

  // Auto-pause on tab/window focus loss
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      clearActiveInputs();
      if (state.mode === STATES.PLAYING) {
        pauseGame('Auto-paused when tab lost focus.');
      }
    }
  });

  window.addEventListener('blur', function () {
    clearActiveInputs();
    if (state.mode === STATES.PLAYING) {
      pauseGame('Auto-paused when window lost focus.');
    }
  });

  window.addEventListener('resize', resizeCanvas);

  // =========================================================================
  // 10. MAIN 60FPS DELTA-TIME LOOP
  // =========================================================================
  var lastTime = performance.now();

  function frame(now) {
    var dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    if (state.mode === STATES.PLAYING) {
      updatePlaying(dt);
    } else if (state.mode === STATES.TITLE) {
      updateTitleBackdrop(dt);
    } else if (state.mode === STATES.GAMEOVER) {
      if (state.gameOverCooldown > 0) {
        state.gameOverCooldown = Math.max(0, state.gameOverCooldown - dt);
      }
      updateEffects(dt);
    }

    render();
    requestAnimationFrame(frame);
  }

  // Bootstrap
  resizeCanvas();
  initStars();
  initTitleBackdropAsteroids();
  updateMuteUI();
  updateHUD();
  syncScreens();
  requestAnimationFrame(frame);
})();
