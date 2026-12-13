(function (globalScope) {
  'use strict';

  var STORAGE_KEYS = {
    highScore: 'space_dodger_high_score_v1',
    muted: 'space_dodger_muted_v1',
  };

  var GAME_STATES = {
    TITLE: 'TITLE',
    PLAYING: 'PLAYING',
    PAUSED: 'PAUSED',
    GAMEOVER: 'GAMEOVER',
  };

  var POWERUP_TYPES = {
    SHIELD: 'shield',
    SLOWMO: 'slowmo',
    MAGNET: 'magnet',
    STAR: 'star',
  };

  var POWERUP_CONFIG = {
    shield: {
      id: 'shield',
      label: 'SHIELD',
      duration: 14,
      color: '#22d3ee',
      glow: 'rgba(34, 211, 238, 0.55)',
      radius: 17,
    },
    slowmo: {
      id: 'slowmo',
      label: 'SLOW-MO',
      duration: 6,
      color: '#a855f7',
      glow: 'rgba(168, 85, 247, 0.55)',
      radius: 17,
    },
    magnet: {
      id: 'magnet',
      label: 'MAGNET',
      duration: 8,
      color: '#34d399',
      glow: 'rgba(52, 211, 153, 0.55)',
      radius: 17,
    },
    star: {
      id: 'star',
      label: 'BONUS STAR',
      duration: 0,
      color: '#fbbf24',
      glow: 'rgba(251, 191, 36, 0.6)',
      radius: 16,
    },
  };

  var CONFIG = {
    BASE_WIDTH: 460,
    BASE_HEIGHT: 740,
    SHIP_SPEED: 540,
    SHIP_ACCEL: 4200,
    SHIP_DRAG_SPEED: 1400,
    SHIP_INVINCIBLE_DURATION: 1.8,
    SHIELD_BREAK_INVINCIBLE: 1.2,
    MAX_LIVES: 3,
    NEAR_MISS_MARGIN: 34,
    SURVIVAL_POINTS_PER_SEC: 10,
    NEAR_MISS_BASE_POINTS: 30,
    BONUS_STAR_BASE_POINTS: 150,
    SLOWMO_SPEED_FACTOR: 0.42,
    SLOWMO_SPAWN_FACTOR: 0.52,
    MAGNET_RADIUS: 390,
    MAGNET_PULL_SPEED: 480,
    MAX_POWERUPS_ON_SCREEN: 3,
    MIN_CORRIDOR_GAP_RATIO: 2.35, // Multiplier over ship collision width (~34)
    SHIP_CORE_WIDTH: 34,
  };

  var COMBO_TIERS = [
    { minStreak: 0, multiplier: 1.0 },
    { minStreak: 4, multiplier: 1.5 },
    { minStreak: 10, multiplier: 2.0 },
    { minStreak: 18, multiplier: 3.0 },
    { minStreak: 28, multiplier: 4.0 },
    { minStreak: 40, multiplier: 5.0 },
  ];

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  /**
   * Computes responsive logical arena dimensions and render scale from CSS viewport pixels.
   * Ensures logicalWidth >= 460 and logicalHeight >= 740 on every device aspect ratio.
   */
  function computeViewportMetrics(cssWidth, cssHeight) {
    var safeW = Math.max(240, Number(cssWidth) || CONFIG.BASE_WIDTH);
    var safeH = Math.max(320, Number(cssHeight) || CONFIG.BASE_HEIGHT);
    var scale = Math.min(safeW / CONFIG.BASE_WIDTH, safeH / CONFIG.BASE_HEIGHT);
    scale = Math.max(0.35, scale);
    return {
      cssWidth: safeW,
      cssHeight: safeH,
      scale: scale,
      logicalWidth: safeW / scale,
      logicalHeight: safeH / scale,
    };
  }

  /**
   * Smooth asymptotic difficulty curve bounded cleanly for fairness.
   * @param {number} elapsedSeconds
   * @param {number} logicalWidth
   */
  function getDifficultyParams(elapsedSeconds, logicalWidth) {
    var t = Math.max(0, Number(elapsedSeconds) || 0);
    var width = Math.max(CONFIG.BASE_WIDTH, Number(logicalWidth) || CONFIG.BASE_WIDTH);

    // Smooth saturating curve: welcoming start, reaches ~38% at 25s, ~68% at 60s, asymptotes to 1.0
    var progress = 1 - Math.exp(-t / 52);
    var widthFactor = Math.max(1, width / 520);
    var effectiveWidthFactor = 1 + (widthFactor - 1) * 0.85;

    var baseInterval = lerp(1.02, 0.29, progress);
    var spawnInterval = Math.max(0.11, baseInterval / effectiveWidthFactor);

    var minSpeed = lerp(120, 295, progress);
    var maxSpeed = lerp(195, 470, progress);

    // Hard cap on simultaneously active asteroids scaled gracefully by width
    var maxActiveAsteroids = Math.min(44, Math.round(lerp(6, 17, progress) * effectiveWidthFactor));

    // Size probabilities shift toward a richer mix of large/fast asteroids over time
    var largeChance = lerp(0.10, 0.28, progress);
    var smallChance = lerp(0.45, 0.36, progress);
    var lateralDriftMax = lerp(18, 52, progress);

    return {
      progress: progress,
      spawnInterval: spawnInterval,
      minSpeed: minSpeed,
      maxSpeed: maxSpeed,
      maxActiveAsteroids: maxActiveAsteroids,
      largeChance: largeChance,
      smallChance: smallChance,
      lateralDriftMax: lateralDriftMax,
    };
  }

  /**
   * Computes current combo multiplier and progress toward next tier.
   */
  function getComboInfo(streak) {
    var safeStreak = Math.max(0, Math.floor(Number(streak) || 0));
    var currentIndex = 0;
    for (var i = 0; i < COMBO_TIERS.length; i++) {
      if (safeStreak >= COMBO_TIERS[i].minStreak) {
        currentIndex = i;
      } else {
        break;
      }
    }
    var current = COMBO_TIERS[currentIndex];
    var next = currentIndex < COMBO_TIERS.length - 1 ? COMBO_TIERS[currentIndex + 1] : null;
    var tierProgress = 1;
    if (next) {
      var span = next.minStreak - current.minStreak;
      tierProgress = clamp((safeStreak - current.minStreak) / span, 0, 1);
    }
    return {
      streak: safeStreak,
      multiplier: current.multiplier,
      isMax: !next,
      nextStreak: next ? next.minStreak : current.minStreak,
      tierProgress: tierProgress,
    };
  }

  function addSurvivalScore(currentScore, dt, multiplier) {
    var safeDt = Math.max(0, Number(dt) || 0);
    var mult = Math.max(1, Number(multiplier) || 1);
    return (Number(currentScore) || 0) + CONFIG.SURVIVAL_POINTS_PER_SEC * safeDt * mult;
  }

  function calculateBonusPoints(basePoints, multiplier) {
    return Math.round(Math.max(0, basePoints) * Math.max(1, multiplier));
  }

  /**
   * Returns the compound hit-circles of the player ship at (px, py) with slight tilt bank.
   * Deliberately inset ~15% from visual hull edges so grazes feel fair.
   */
  function getShipHitCircles(px, py, bankAngle) {
    var angle = Number(bankAngle) || 0;
    var cos = Math.cos(angle);
    var sin = Math.sin(angle);
    var offsets = [
      { ox: 0, oy: -12, r: 6.2 },
      { ox: 0, oy: 2, r: 10.2 },
      { ox: -10, oy: 9, r: 5.5 },
      { ox: 10, oy: 9, r: 5.5 },
    ];
    var circles = [];
    for (var i = 0; i < offsets.length; i++) {
      var o = offsets[i];
      circles.push({
        x: px + o.ox * cos - o.oy * sin,
        y: py + o.ox * sin + o.oy * cos,
        r: o.r,
      });
    }
    return circles;
  }

  function distSq(ax, ay, bx, by) {
    var dx = ax - bx;
    var dy = ay - by;
    return dx * dx + dy * dy;
  }

  function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
    var abx = bx - ax;
    var aby = by - ay;
    var lenSq = abx * abx + aby * aby;
    if (lenSq <= 1e-8) {
      return distSq(px, py, ax, ay);
    }
    var t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
    var cx = ax + t * abx;
    var cy = ay + t * aby;
    return distSq(px, py, cx, cy);
  }

  function isPointInPolygon(px, py, vertices) {
    var inside = false;
    for (var i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
      var xi = vertices[i].x;
      var yi = vertices[i].y;
      var xj = vertices[j].x;
      var yj = vertices[j].y;
      var intersect =
        yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
      if (intersect) {
        inside = !inside;
      }
    }
    return inside;
  }

  /**
   * Computes world-space polygon vertices for an asteroid.
   */
  function getAsteroidWorldVertices(asteroid) {
    var shape = asteroid.shape;
    var angle = asteroid.angle || 0;
    var cos = Math.cos(angle);
    var sin = Math.sin(angle);
    var verts = new Array(shape.length);
    for (var i = 0; i < shape.length; i++) {
      var pt = shape[i];
      verts[i] = {
        x: asteroid.x + pt.x * cos - pt.y * sin,
        y: asteroid.y + pt.x * sin + pt.y * cos,
      };
    }
    return verts;
  }

  /**
   * Accurate circle-vs-polygon collision check.
   * Returns true if circle overlaps polygon interior or boundary.
   */
  function circleIntersectsPolygon(cx, cy, cr, vertices) {
    if (!vertices || vertices.length < 3) {
      return false;
    }
    if (isPointInPolygon(cx, cy, vertices)) {
      return true;
    }
    var rSq = cr * cr;
    for (var i = 0; i < vertices.length; i++) {
      var a = vertices[i];
      var b = vertices[(i + 1) % vertices.length];
      if (pointToSegmentDistSq(cx, cy, a.x, a.y, b.x, b.y) <= rSq) {
        return true;
      }
    }
    return false;
  }

  /**
   * Checks minimum distance from a point to a polygon's edges (0 if inside).
   */
  function distancePointToPolygon(px, py, vertices) {
    if (!vertices || vertices.length < 3) {
      return Infinity;
    }
    if (isPointInPolygon(px, py, vertices)) {
      return 0;
    }
    var minDSq = Infinity;
    for (var i = 0; i < vertices.length; i++) {
      var a = vertices[i];
      var b = vertices[(i + 1) % vertices.length];
      var dSq = pointToSegmentDistSq(px, py, a.x, a.y, b.x, b.y);
      if (dSq < minDSq) {
        minDSq = dSq;
      }
    }
    return Math.sqrt(minDSq);
  }

  /**
   * Checks whether the player ship collides with an asteroid and measures edge clearance for near-misses.
   */
  function checkShipAsteroidCollision(ship, asteroid) {
    var broadR = (asteroid.maxRadius || asteroid.radius) + 24 + CONFIG.NEAR_MISS_MARGIN;
    if (distSq(ship.x, ship.y, asteroid.x, asteroid.y) > broadR * broadR) {
      return { hit: false, minClearance: Infinity };
    }

    var circles = getShipHitCircles(ship.x, ship.y, ship.bankAngle || 0);

    // Fallback to simple circle collision if asteroid has no polygon shape
    if (!asteroid.shape || asteroid.shape.length < 3) {
      var ar = asteroid.radius || 20;
      var minClearance = Infinity;
      for (var c = 0; c < circles.length; c++) {
        var circle = circles[c];
        var d = Math.sqrt(distSq(circle.x, circle.y, asteroid.x, asteroid.y)) - (circle.r + ar);
        if (d <= 0) {
          return { hit: true, minClearance: 0 };
        }
        if (d < minClearance) {
          minClearance = d;
        }
      }
      return { hit: false, minClearance: minClearance };
    }

    var verts = getAsteroidWorldVertices(asteroid);
    var minDist = Infinity;
    for (var i = 0; i < circles.length; i++) {
      var sc = circles[i];
      if (circleIntersectsPolygon(sc.x, sc.y, sc.r, verts)) {
        return { hit: true, minClearance: 0 };
      }
      var edgeDist = distancePointToPolygon(sc.x, sc.y, verts) - sc.r;
      if (edgeDist < minDist) {
        minDist = edgeDist;
      }
    }
    return { hit: false, minClearance: Math.max(0, minDist) };
  }

  function checkCircleOverlap(ax, ay, ar, bx, by, br) {
    var r = ar + br;
    return distSq(ax, ay, bx, by) <= r * r;
  }

  /**
   * Builds a jagged faceted asteroid polygon centered at (0, 0).
   */
  function createAsteroidShape(radius, vertexCount, rng) {
    var rand = rng || Math.random;
    var count = Math.max(7, vertexCount || 10);
    var pts = [];
    var maxRadius = 0;
    for (var i = 0; i < count; i++) {
      var angle = (i / count) * Math.PI * 2;
      var jitter = 0.78 + rand() * 0.30; // 0.78 .. 1.08 of nominal radius
      var r = radius * jitter;
      if (r > maxRadius) {
        maxRadius = r;
      }
      pts.push({
        x: Math.cos(angle) * r,
        y: Math.sin(angle) * r,
      });
    }
    return { shape: pts, maxRadius: maxRadius };
  }

  /**
   * Verifies that spawning a new asteroid at candidateX with candidateRadius
   * leaves at least one navigable horizontal gap across the upper spawn band.
   */
  function isSpawnFair(candidateX, candidateRadius, activeAsteroids, logicalWidth) {
    var topBandLimit = 175;
    var intervals = [];
    for (var i = 0; i < activeAsteroids.length; i++) {
      var a = activeAsteroids[i];
      if (a.y < topBandLimit) {
        var r = a.maxRadius || a.radius;
        intervals.push([clamp(a.x - r, 0, logicalWidth), clamp(a.x + r, 0, logicalWidth)]);
      }
    }
    intervals.push([
      clamp(candidateX - candidateRadius, 0, logicalWidth),
      clamp(candidateX + candidateRadius, 0, logicalWidth),
    ]);

    intervals.sort(function (u, v) {
      return u[0] - v[0];
    });

    // Merge overlapping/adjacent horizontal intervals and track largest open gap
    var merged = [];
    for (var j = 0; j < intervals.length; j++) {
      var curr = intervals[j];
      if (!merged.length || curr[0] > merged[merged.length - 1][1]) {
        merged.push([curr[0], curr[1]]);
      } else {
        merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], curr[1]);
      }
    }

    var requiredGap = CONFIG.SHIP_CORE_WIDTH * CONFIG.MIN_CORRIDOR_GAP_RATIO; // ~80 units
    var maxGap = 0;
    var cursor = 0;
    for (var k = 0; k < merged.length; k++) {
      var gap = merged[k][0] - cursor;
      if (gap > maxGap) {
        maxGap = gap;
      }
      cursor = Math.max(cursor, merged[k][1]);
    }
    maxGap = Math.max(maxGap, logicalWidth - cursor);

    return maxGap >= requiredGap;
  }

  /**
   * Generates a balanced asteroid object respecting spawn caps and fair corridor gaps.
   * Returns null if cap is reached or no fair horizontal lane is available.
   */
  function spawnAsteroid(activeAsteroids, elapsedSeconds, logicalWidth, playerX, rng) {
    var rand = rng || Math.random;
    var params = getDifficultyParams(elapsedSeconds, logicalWidth);
    if (activeAsteroids.length >= params.maxActiveAsteroids) {
      return null;
    }

    var roll = rand();
    var tier = 'medium';
    var radius;
    var speedScale;
    if (roll < params.smallChance) {
      tier = 'small';
      radius = lerp(14, 20, rand());
      speedScale = 1.18;
    } else if (roll < params.smallChance + params.largeChance) {
      tier = 'large';
      radius = lerp(34, 46, rand());
      speedScale = 0.80;
    } else {
      tier = 'medium';
      radius = lerp(22, 31, rand());
      speedScale = 1.0;
    }

    var margin = radius + 12;
    var usableWidth = Math.max(40, logicalWidth - margin * 2);

    var candidateX = null;
    for (var attempt = 0; attempt < 6; attempt++) {
      var x;
      // Mildly pressure near player's column so camping in a corner cannot win indefinitely
      var pressureChance = 0.18 + 0.10 * params.progress;
      if (attempt === 0 && typeof playerX === 'number' && rand() < pressureChance) {
        x = clamp(playerX + (rand() * 2 - 1) * 165, margin, logicalWidth - margin);
      } else {
        x = margin + rand() * usableWidth;
      }
      if (isSpawnFair(x, radius * 1.08, activeAsteroids, logicalWidth)) {
        var overlapsTop = false;
        for (var k = 0; k < activeAsteroids.length; k++) {
          var other = activeAsteroids[k];
          if (other.y < 48 && Math.abs(other.x - x) < (other.maxRadius + radius) * 0.72) {
            overlapsTop = true;
            break;
          }
        }
        if (!overlapsTop) {
          candidateX = x;
          break;
        }
      }
    }

    if (candidateX === null) {
      return null;
    }

    var vertexCount = tier === 'large' ? 12 : tier === 'medium' ? 10 : 8;
    var built = createAsteroidShape(radius, vertexCount, rand);
    var vy = lerp(params.minSpeed, params.maxSpeed, rand()) * speedScale;
    var vx = (rand() * 2 - 1) * params.lateralDriftMax;
    var spin = (rand() * 2 - 1) * (tier === 'small' ? 2.6 : tier === 'medium' ? 1.7 : 1.0);

    var palettes = [
      { fill: '#2e1b3b', stroke: '#f43f5e', core: '#fb7185' },
      { fill: '#351f2d', stroke: '#fb923c', core: '#fdba74' },
      { fill: '#22223d', stroke: '#ec4899', core: '#f472b6' },
      { fill: '#1f293b', stroke: '#f87171', core: '#fca5a5' },
    ];
    var palette = palettes[Math.floor(rand() * palettes.length)];

    return {
      x: candidateX,
      y: -built.maxRadius - 12,
      vx: vx,
      vy: vy,
      radius: radius,
      maxRadius: built.maxRadius,
      shape: built.shape,
      angle: rand() * Math.PI * 2,
      spin: spin,
      tier: tier,
      palette: palette,
      nearMissPending: false,
      nearMissDone: false,
    };
  }

  /**
   * Resolves an impact against the player ship (considering invincibility and shield).
   */
  function resolveHit(playerState) {
    if (playerState.invincibleTimer > 0) {
      return { outcome: 'ignored', lives: playerState.lives, hasShield: playerState.shieldTimer > 0 };
    }
    if (playerState.shieldTimer > 0) {
      return {
        outcome: 'shield_absorbed',
        lives: playerState.lives,
        hasShield: false,
        invincibleTimer: CONFIG.SHIELD_BREAK_INVINCIBLE,
        resetCombo: false,
      };
    }
    var nextLives = Math.max(0, playerState.lives - 1);
    return {
      outcome: nextLives > 0 ? 'life_lost' : 'game_over',
      lives: nextLives,
      hasShield: false,
      invincibleTimer: nextLives > 0 ? CONFIG.SHIP_INVINCIBLE_DURATION : 0,
      resetCombo: true,
    };
  }

  function choosePowerUpType(magnetActive, rng) {
    var rand = rng || Math.random;
    var r = rand();
    if (magnetActive) {
      if (r < 0.56) return POWERUP_TYPES.STAR;
      if (r < 0.76) return POWERUP_TYPES.SHIELD;
      if (r < 0.92) return POWERUP_TYPES.SLOWMO;
      return POWERUP_TYPES.MAGNET;
    }
    if (r < 0.38) return POWERUP_TYPES.STAR;
    if (r < 0.62) return POWERUP_TYPES.SHIELD;
    if (r < 0.82) return POWERUP_TYPES.SLOWMO;
    return POWERUP_TYPES.MAGNET;
  }

  function safeStorageGet(key, fallback) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) {
        return fallback;
      }
      var raw = localStorage.getItem(key);
      return raw === null ? fallback : raw;
    } catch (_err) {
      return fallback;
    }
  }

  function safeStorageSet(key, value) {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) {
        return false;
      }
      localStorage.setItem(key, String(value));
      return true;
    } catch (_err) {
      return false;
    }
  }

  function loadHighScore() {
    var raw = safeStorageGet(STORAGE_KEYS.highScore, '0');
    var parsed = parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }

  function saveHighScore(score) {
    var clean = Math.max(0, Math.floor(Number(score) || 0));
    var best = loadHighScore();
    if (clean > best) {
      safeStorageSet(STORAGE_KEYS.highScore, clean);
      return { highScore: clean, isNewBest: true };
    }
    return { highScore: best, isNewBest: false };
  }

  function loadMuted() {
    return safeStorageGet(STORAGE_KEYS.muted, 'false') === 'true';
  }

  function saveMuted(muted) {
    safeStorageSet(STORAGE_KEYS.muted, muted ? 'true' : 'false');
  }

  var api = {
    STORAGE_KEYS: STORAGE_KEYS,
    GAME_STATES: GAME_STATES,
    POWERUP_TYPES: POWERUP_TYPES,
    POWERUP_CONFIG: POWERUP_CONFIG,
    CONFIG: CONFIG,
    COMBO_TIERS: COMBO_TIERS,
    clamp: clamp,
    lerp: lerp,
    computeViewportMetrics: computeViewportMetrics,
    getDifficultyParams: getDifficultyParams,
    getComboInfo: getComboInfo,
    addSurvivalScore: addSurvivalScore,
    calculateBonusPoints: calculateBonusPoints,
    getShipHitCircles: getShipHitCircles,
    getAsteroidWorldVertices: getAsteroidWorldVertices,
    circleIntersectsPolygon: circleIntersectsPolygon,
    distancePointToPolygon: distancePointToPolygon,
    checkShipAsteroidCollision: checkShipAsteroidCollision,
    checkCircleOverlap: checkCircleOverlap,
    createAsteroidShape: createAsteroidShape,
    isSpawnFair: isSpawnFair,
    spawnAsteroid: spawnAsteroid,
    resolveHit: resolveHit,
    choosePowerUpType: choosePowerUpType,
    safeStorageGet: safeStorageGet,
    safeStorageSet: safeStorageSet,
    loadHighScore: loadHighScore,
    saveHighScore: saveHighScore,
    loadMuted: loadMuted,
    saveMuted: saveMuted,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  globalScope.SpaceDodgerLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
