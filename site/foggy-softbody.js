(() => {
  'use strict';

  const PERIMETER_NODE_COUNT = 32;
  const DENSE_CURVE_SAMPLE_COUNT = 240;
  const MASCOT_VIEWBOX_SIZE = 512;
  const MASCOT_BODY_CENTER_X = 256;
  const MASCOT_BODY_CENTER_Y = 268;
  const MASCOT_BODY_TOP_Y = 84;
  const MASCOT_BODY_REST_HEIGHT = 358;
  const BODY_SPRING_STIFFNESS = 165;
  const BODY_SPRING_DAMPING = 10.5;
  const GOGGLE_SPRING_STIFFNESS = 220;
  const GOGGLE_SPRING_DAMPING = 16.5;
  const GOGGLE_ROTATION_STIFFNESS = 190;
  const GOGGLE_ROTATION_DAMPING = 14;
  const BRIDGE_TILT_CRACKED_STIFFNESS = 260;
  const BRIDGE_TILT_CRACKED_DAMPING = 13;
  const BRIDGE_TILT_REPAIR_STIFFNESS = 300;
  const BRIDGE_TILT_REPAIR_DAMPING = 30;
  const BRIDGE_TILT_TARGET_DEGREES = 8.0;
  const BRIDGE_TILT_BREAK_IMPULSE = 5.2;
  const REPAIR_POP_STIFFNESS = 320;
  const REPAIR_POP_DAMPING = 14;
  const REPAIR_POP_IMPULSE = 2.6;
  const IMPACT_FLASH_DURATION_SECONDS = 0.24;
  const REPAIR_FLASH_DURATION_SECONDS = 0.26;
  const EAR_SPRING_STIFFNESS = 175;
  const EAR_SPRING_DAMPING = 11;
  const ARM_SPRING_STIFFNESS = 165;
  const ARM_SPRING_DAMPING = 10.5;
  const BREATHING_ANGULAR_FREQUENCY = 1.9;
  const INITIAL_BLINK_TIME_SECONDS = 0.85;
  const BLINK_INTERVAL_SECONDS = 3.4;
  const BLINK_DURATION_SECONDS = 0.17;
  const DESKTOP_BREAKPOINT_PIXELS = 1024;
  const MIN_DESKTOP_GUTTER_PIXELS = 112;
  const ANTICIPATION_START_GAP = 64;
  const SELF_REPAIR_REST_GAP = 58;
  const NARROW_SQUISH_END_GAP = -46;
  const NARROW_TUCK_END_GAP = -114;
  const DIVE_START_DIVIDER_GAP = 310;
  const DIVE_END_DIVIDER_GAP = 36;
  const DIVE_SUBMERGED_CLEARANCE_PX = 48;
  const DIVE_PEEK_OFFSET_BELOW_HEADER = 118;
  const DIVE_PEAK_PITCH_DEGREES = 145;
  const CTA_SWIM_OUT_START_VIEWPORT_FRACTION = 0.98;
  const CTA_SWIM_OUT_END_VIEWPORT_FRACTION = 0.6;
  const CTA_SWIM_OUT_START_PITCH_DEGREES = 168;
  const CTA_FLOAT_REST_TILT_DEGREES = -4;
  const CTA_FLOAT_SWAY_DEGREES = 5;
  const CTA_FLOAT_SWAY_ANGULAR_FREQUENCY = 2.3;
  const CTA_FLOAT_BOB_PIXELS = 3.5;
  const CTA_WAVE_ANGULAR_FREQUENCY = 7.2;
  const CTA_BODY_HALF_WIDTH_UNITS = 196;
  const CTA_RAISED_ARM_REACH_UNITS = 250;
  const CTA_BODY_HALF_HEIGHT_UNITS = 184;
  const CTA_CONTENT_CLEARANCE_PIXELS = 18;
  const CTA_VIEWPORT_EDGE_MARGIN_PIXELS = 10;
  const CTA_BORDER_CLEARANCE_PIXELS = 8;
  const CTA_SECTION_BOTTOM_CLEARANCE_PIXELS = 12;
  const DIVE_GOGGLE_ROTATION_STIFFNESS = 340;
  const DIVE_GOGGLE_ROTATION_DAMPING = 36;
  const CONSTRAINT_SOLVER_ITERATIONS = 4;
  const ROUNDNESS_RELAXATION_PASSES = 6;
  const ROUNDNESS_RELAXATION_STRENGTH = 0.5;
  const SHARP_CORNER_TURN_RADIANS = (34 * Math.PI) / 180;
  const LEFT_EAR_ANCHOR_FRACTION = 15 / 16;
  const RIGHT_EAR_ANCHOR_FRACTION = 1 / 16;
  const LEFT_ARM_ANCHOR_FRACTION = 12 / 16;
  const RIGHT_ARM_ANCHOR_FRACTION = 4 / 16;
  const HEADER_CLEARANCE_PIXELS = 2;
  const RADIANS_PER_DEGREE = Math.PI / 180;
  const SWEAT_POOL_SIZE = 3;
  const SWEAT_SPAWN_INTERVAL_SECONDS = 0.2;
  const SWEAT_DROP_LIFETIME_SECONDS = 0.44;
  const CRACK_TRIGGER_SQUEEZE_THRESHOLD = 0.68;
  const CRACK_TRIGGER_SQUISH_FACTOR_THRESHOLD = 0.74;

  // Exact SVG body silhouette from site/brand/foggle-mascot-v2-c.svg
  const BODY_SILHOUETTE_SEGMENTS = [
    [[256, 84], [360, 84], [432, 146], [438, 240]],
    [[438, 240], [443, 318], [424, 380], [376, 412]],
    [[376, 412], [342, 434], [302, 442], [256, 442]],
    [[256, 442], [210, 442], [170, 434], [136, 412]],
    [[136, 412], [88, 380], [69, 318], [74, 240]],
    [[74, 240], [80, 146], [152, 84], [256, 84]],
  ];

  // Deterministic right-lens hairline spiderweb crack geometry in 512-viewBox lens coordinates (r = 75)
  const RIGHT_LENS_IMPACT_ORIGIN = { x: 20, y: -24 };
  const RIGHT_LENS_CRACK_BRANCHES = [
    [[20, -24], [38, -46], [56, -58]],
    [[20, -24], [48, -18], [74, -10]],
    [[20, -24], [34, 8], [52, 34], [64, 52]],
    [[20, -24], [-6, -2], [-28, 28], [-42, 62]],
    [[20, -24], [-14, -40], [-42, -62]],
  ];
  const RIGHT_LENS_SPIDER_RINGS = [
    [[32, -39], [39, -20], [29, -4], [4, -11], [2, -33], [32, -39]],
    [[47, -52], [61, -14], [43, 21], [-17, 13], [-27, -50]],
  ];

  const clampNumber = (value, minimum, maximum) => {
    if (value < minimum) return minimum;
    if (value > maximum) return maximum;
    return value;
  };

  const linearInterpolate = (startValue, endValue, progress) =>
    startValue + (endValue - startValue) * progress;

  const smoothStep = (edgeStart, edgeEnd, inputValue) => {
    const normalized = clampNumber((inputValue - edgeStart) / (edgeEnd - edgeStart), 0, 1);
    return normalized * normalized * (3 - 2 * normalized);
  };

  const evaluateCubicBezierPoint = (segment, progress) => {
    const inverse = 1 - progress;
    const inverseSquared = inverse * inverse;
    const progressSquared = progress * progress;
    const weightStart = inverseSquared * inverse;
    const weightControlOne = 3 * inverseSquared * progress;
    const weightControlTwo = 3 * inverse * progressSquared;
    const weightEnd = progressSquared * progress;

    return {
      x:
        weightStart * segment[0][0] +
        weightControlOne * segment[1][0] +
        weightControlTwo * segment[2][0] +
        weightEnd * segment[3][0],
      y:
        weightStart * segment[0][1] +
        weightControlOne * segment[1][1] +
        weightControlTwo * segment[2][1] +
        weightEnd * segment[3][1],
    };
  };

  const sampleRestPerimeterNodes = () => {
    const stepsPerSegment = DENSE_CURVE_SAMPLE_COUNT / BODY_SILHOUETTE_SEGMENTS.length;
    const rawPoints = BODY_SILHOUETTE_SEGMENTS.flatMap((segment) =>
      Array.from({ length: stepsPerSegment }, (_, stepIndex) =>
        evaluateCubicBezierPoint(segment, stepIndex / stepsPerSegment)
      )
    );

    const cumulativeSamples = rawPoints.reduce((accumulator, point, index) => {
      if (index === 0) return [{ x: point.x, y: point.y, distance: 0 }];
      const previous = accumulator[accumulator.length - 1];
      const stepLength = Math.hypot(point.x - previous.x, point.y - previous.y);
      return [...accumulator, { x: point.x, y: point.y, distance: previous.distance + stepLength }];
    }, []);

    const firstSample = cumulativeSamples[0];
    const lastSample = cumulativeSamples[cumulativeSamples.length - 1];
    const closingLength = Math.hypot(firstSample.x - lastSample.x, firstSample.y - lastSample.y);
    const totalPerimeterLength = lastSample.distance + closingLength;

    return Array.from({ length: PERIMETER_NODE_COUNT }, (_, nodeIndex) => {
      const targetDistance = (nodeIndex / PERIMETER_NODE_COUNT) * totalPerimeterLength;
      const matchIndex = cumulativeSamples.findIndex((sample) => sample.distance >= targetDistance);
      const interpolated = interpolateSampleAtDistance(cumulativeSamples, matchIndex, targetDistance);
      return {
        x: interpolated.x - MASCOT_BODY_CENTER_X,
        y: interpolated.y - MASCOT_BODY_CENTER_Y,
      };
    });
  };

  const interpolateSampleAtDistance = (samples, matchIndex, targetDistance) => {
    if (matchIndex <= 0) return samples[0];
    const previousSample = samples[matchIndex - 1];
    const currentSample = samples[matchIndex];
    const segmentSpan = currentSample.distance - previousSample.distance;
    const fraction = segmentSpan > 1e-6 ? (targetDistance - previousSample.distance) / segmentSpan : 0;
    return {
      x: linearInterpolate(previousSample.x, currentSample.x, fraction),
      y: linearInterpolate(previousSample.y, currentSample.y, fraction),
    };
  };

  const computePolygonArea = (points) => {
    const doubleArea = points.reduce((sum, point, index) => {
      const nextPoint = points[(index + 1) % points.length];
      return sum + point.x * nextPoint.y - nextPoint.x * point.y;
    }, 0);
    return Math.abs(doubleArea) * 0.5;
  };

  const REST_PERIMETER_NODES = sampleRestPerimeterNodes();
  const REST_NEIGHBOR_DISTANCES = REST_PERIMETER_NODES.map((node, index) => {
    const nextNode = REST_PERIMETER_NODES[(index + 1) % PERIMETER_NODE_COUNT];
    return Math.hypot(nextNode.x - node.x, nextNode.y - node.y);
  });
  const REST_POLYGON_AREA = computePolygonArea(REST_PERIMETER_NODES);

  const stepDampedSpring = (currentValue, currentVelocity, targetValue, stiffness, damping, deltaSeconds) => {
    const acceleration = (targetValue - currentValue) * stiffness - currentVelocity * damping;
    const nextVelocity = currentVelocity + acceleration * deltaSeconds;
    return {
      value: currentValue + nextVelocity * deltaSeconds,
      velocity: nextVelocity,
    };
  };

  const stepBlinkState = (blinkState, elapsedTimeSeconds, deltaSeconds) => {
    if (blinkState.blinkElapsedSeconds < 0) {
      if (elapsedTimeSeconds < blinkState.nextBlinkAtSeconds) {
        return { ...blinkState, blinkAmount: 0 };
      }
      return {
        blinkAmount: 0,
        blinkElapsedSeconds: 0,
        nextBlinkAtSeconds: blinkState.nextBlinkAtSeconds,
      };
    }

    const nextElapsed = blinkState.blinkElapsedSeconds + deltaSeconds;
    if (nextElapsed >= BLINK_DURATION_SECONDS) {
      return {
        blinkAmount: 0,
        blinkElapsedSeconds: -1,
        nextBlinkAtSeconds: elapsedTimeSeconds + BLINK_INTERVAL_SECONDS,
      };
    }

    const progress = nextElapsed / BLINK_DURATION_SECONDS;
    const closingSplit = 0.42;
    const blinkAmount =
      progress < closingSplit
        ? smoothStep(0, closingSplit, progress)
        : 1 - smoothStep(closingSplit, 1, progress);

    return {
      blinkAmount,
      blinkElapsedSeconds: nextElapsed,
      nextBlinkAtSeconds: blinkState.nextBlinkAtSeconds,
    };
  };

  const createEmptySweatDrop = () => ({
    active: false,
    x: 0,
    y: 0,
    velocityX: 0,
    velocityY: 0,
    ageSeconds: 0,
    maxAgeSeconds: SWEAT_DROP_LIFETIME_SECONDS,
    dropSize: 1,
    sideSign: 1,
  });

  const createSweatDropPool = () =>
    Array.from({ length: SWEAT_POOL_SIZE }, () => createEmptySweatDrop());

  const advanceSingleSweatDrop = (sweatDrop, gravity, deltaSeconds) => {
    if (!sweatDrop.active) return sweatDrop;
    const nextAgeSeconds = sweatDrop.ageSeconds + deltaSeconds;
    if (nextAgeSeconds >= sweatDrop.maxAgeSeconds) {
      return { ...sweatDrop, active: false, ageSeconds: 0 };
    }
    return {
      ...sweatDrop,
      x: sweatDrop.x + sweatDrop.velocityX * deltaSeconds,
      y: sweatDrop.y + sweatDrop.velocityY * deltaSeconds,
      velocityY: sweatDrop.velocityY + gravity * deltaSeconds,
      ageSeconds: nextAgeSeconds,
    };
  };

  const createSpawnedSweatDrop = (spawnIndex, goggleCenterX, goggleCenterY, targetScale) => {
    const sideSign = spawnIndex % 2 === 0 ? 1 : -1;
    const variantIndex = spawnIndex % 3;
    return {
      active: true,
      x: goggleCenterX + sideSign * (126 + variantIndex * 8) * targetScale,
      y: goggleCenterY - (56 + variantIndex * 12) * targetScale,
      velocityX: sideSign * (78 + variantIndex * 16) * targetScale,
      velocityY: (-66 - variantIndex * 14) * targetScale,
      ageSeconds: 0,
      maxAgeSeconds: SWEAT_DROP_LIFETIME_SECONDS,
      dropSize: (11 + variantIndex * 2) * targetScale,
      sideSign,
    };
  };

  const stepSweatDropPool = (
    previousDrops,
    panicAmount,
    phase,
    headerGap,
    goggleCenterX,
    goggleCenterY,
    targetScale,
    previousCooldownSeconds,
    previousSpawnIndex,
    deltaSeconds
  ) => {
    if (phase === 'rest' && headerGap > SELF_REPAIR_REST_GAP) {
      return {
        sweatDrops: previousDrops.map((sweatDrop) =>
          sweatDrop.active ? { ...sweatDrop, active: false, ageSeconds: 0 } : sweatDrop
        ),
        sweatCooldownSeconds: 0,
        sweatSpawnIndex: 0,
      };
    }

    const gravity = 280 * targetScale;
    const advancedDrops = previousDrops.map((sweatDrop) =>
      advanceSingleSweatDrop(sweatDrop, gravity, deltaSeconds)
    );
    const decrementedCooldown = Math.max(0, previousCooldownSeconds - deltaSeconds);
    const shouldSpawnDrop = panicAmount > 0.22 && phase === 'anticipate' && decrementedCooldown <= 0;
    if (!shouldSpawnDrop) {
      return {
        sweatDrops: advancedDrops,
        sweatCooldownSeconds: decrementedCooldown,
        sweatSpawnIndex: previousSpawnIndex,
      };
    }

    const emptySlotIndex = advancedDrops.findIndex((sweatDrop) => !sweatDrop.active);
    if (emptySlotIndex === -1) {
      return {
        sweatDrops: advancedDrops,
        sweatCooldownSeconds: decrementedCooldown,
        sweatSpawnIndex: previousSpawnIndex,
      };
    }

    const spawnedDrop = createSpawnedSweatDrop(
      previousSpawnIndex,
      goggleCenterX,
      goggleCenterY,
      targetScale
    );
    return {
      sweatDrops: advancedDrops.map((sweatDrop, slotIndex) =>
        slotIndex === emptySlotIndex ? spawnedDrop : sweatDrop
      ),
      sweatCooldownSeconds: SWEAT_SPAWN_INTERVAL_SECONDS,
      sweatSpawnIndex: previousSpawnIndex + 1,
    };
  };

  const buildPoseResult = (overrides, sharedGeometry) => ({
    phase: 'rest',
    targetCenterX: sharedGeometry.restCenterX,
    targetCenterY: sharedGeometry.restCenterY,
    targetRotationRadians: -8 * RADIANS_PER_DEGREE,
    targetScale: sharedGeometry.baseScale,
    breathingScaleX: sharedGeometry.breathingScaleX,
    breathingScaleY: sharedGeometry.breathingScaleY,
    squishFactor: 0,
    panicFactor: 0,
    wrapFactor: 0,
    peekFactor: 0,
    diveFactor: 0,
    streamlineFactor: 0,
    tuckProgress: 0,
    eyeTargetX: 0,
    eyeTargetY: 0,
    frameTop: sharedGeometry.frameTop,
    frameBottom: sharedGeometry.frameBottom,
    frameRight: sharedGeometry.frameRight,
    frameLeft: sharedGeometry.frameLeft,
    tryAskingTop: sharedGeometry.tryAskingTop,
    headerBottom: sharedGeometry.headerBottom,
    headerGap: sharedGeometry.headerGap,
    dividerViewportY: sharedGeometry.dividerViewportY,
    ctaDividerViewportY: sharedGeometry.ctaDividerViewportY,
    waveFactor: 0,
    elapsedTimeSeconds: sharedGeometry.elapsedTimeSeconds,
    hasDesktopGutter: sharedGeometry.hasDesktopGutter,
    canvasOriginX: sharedGeometry.canvasOriginX,
    canvasOriginY: sharedGeometry.canvasOriginY,
    ...overrides,
  });

  const computeNarrowScreenPose = (headerGap, sharedGeometry) => {
    const baseScale = sharedGeometry.baseScale;
    const headerFloorY = sharedGeometry.headerBottom + HEADER_CLEARANCE_PIXELS;
    const desktopRimFloor =
      sharedGeometry.frameTop + 26 * (baseScale / (168 / MASCOT_VIEWBOX_SIZE));
    const rimFloorY = Math.min(desktopRimFloor, sharedGeometry.tryAskingTop - 4);
    const corridorHeight = Math.max(24 * baseScale, rimFloorY - headerFloorY);
    const corridorMidY = headerFloorY + corridorHeight * 0.52;
    const squishedCenterY = Math.max(headerFloorY + 18 * baseScale, corridorMidY);

    if (headerGap > NARROW_SQUISH_END_GAP) {
      const squishFactor = smoothStep(0, NARROW_SQUISH_END_GAP, headerGap);
      const blendedCenterY = linearInterpolate(sharedGeometry.restCenterY, corridorMidY, squishFactor);
      const residualPanic = 1 - smoothStep(0, 0.55, squishFactor);
      return buildPoseResult(
        {
          phase: 'squish',
          squishFactor,
          panicFactor: residualPanic,
          targetCenterY: Math.max(headerFloorY + 18 * baseScale, blendedCenterY),
          targetRotationRadians: linearInterpolate(-3, 2, squishFactor) * RADIANS_PER_DEGREE,
          eyeTargetY: -22 * residualPanic,
        },
        sharedGeometry
      );
    }

    // Physical zero-opacity tuck: slide smoothly UP behind .site-header's solid bottom edge
    const tuckProgress = smoothStep(NARROW_SQUISH_END_GAP, NARROW_TUCK_END_GAP, headerGap);
    const tuckedCenterY = linearInterpolate(
      squishedCenterY,
      sharedGeometry.headerBottom - 195 * baseScale,
      tuckProgress
    );
    return buildPoseResult(
      {
        phase: 'tuck',
        squishFactor: 1,
        panicFactor: 0,
        tuckProgress,
        targetCenterY: tuckedCenterY,
        targetRotationRadians: 2 * RADIANS_PER_DEGREE,
      },
      sharedGeometry
    );
  };

  const computeDesktopScrollPose = (headerGap, sharedGeometry, layout, elapsedTimeSeconds) => {
    const baseScale = sharedGeometry.baseScale;
    const headerFloorY = sharedGeometry.headerBottom + HEADER_CLEARANCE_PIXELS;
    const peekScale = Math.min(baseScale * 0.72, (layout.rightGutter - 20) / 380);
    const safePeekCenterX = Math.min(
      layout.viewportWidth - 196 * peekScale - 8,
      sharedGeometry.frameRight + 12 + 190 * peekScale
    );

    if (headerGap > -44) {
      const squishFactor = smoothStep(0, -44, headerGap);
      const residualPanic = 1 - smoothStep(0, 0.55, squishFactor);
      const availableHeight = Math.max(54, sharedGeometry.frameTop + 26 - headerFloorY);
      return buildPoseResult(
        {
          phase: 'squish',
          squishFactor,
          panicFactor: residualPanic,
          targetCenterX: sharedGeometry.restCenterX + squishFactor * 24,
          targetCenterY: headerFloorY + availableHeight * 0.52,
          targetRotationRadians: linearInterpolate(-3, 5, squishFactor) * RADIANS_PER_DEGREE,
          eyeTargetX: squishFactor * 8,
          eyeTargetY: linearInterpolate(-22, -4, squishFactor),
        },
        sharedGeometry
      );
    }

    if (headerGap > -128) {
      const wrapFactor = smoothStep(-44, -128, headerGap);
      const inverseWrap = 1 - wrapFactor;
      const startX = sharedGeometry.restCenterX + 26;
      const startY = headerFloorY + 42;
      const midX = sharedGeometry.frameRight + 28;
      const midY = Math.max(sharedGeometry.headerBottom + 50, sharedGeometry.frameTop + 18);
      const endX = sharedGeometry.frameRight + 14 + 190 * peekScale;
      const endY = Math.max(sharedGeometry.headerBottom + 82, sharedGeometry.frameTop + 56);

      return buildPoseResult(
        {
          phase: 'wrap',
          wrapFactor,
          squishFactor: linearInterpolate(1, 0.48, wrapFactor),
          targetScale: linearInterpolate(baseScale, peekScale, wrapFactor * 0.78),
          targetCenterX:
            inverseWrap * inverseWrap * startX +
            2 * inverseWrap * wrapFactor * midX +
            wrapFactor * wrapFactor * endX,
          targetCenterY:
            inverseWrap * inverseWrap * startY +
            2 * inverseWrap * wrapFactor * midY +
            wrapFactor * wrapFactor * endY,
          targetRotationRadians: linearInterpolate(5, 18, Math.sin(wrapFactor * Math.PI)) * RADIANS_PER_DEGREE,
          eyeTargetX: linearInterpolate(12, -10, wrapFactor),
          eyeTargetY: linearInterpolate(8, 2, wrapFactor),
        },
        sharedGeometry
      );
    }

    if (headerGap > -180) {
      const popProgress = smoothStep(-128, -180, headerGap);
      return buildPoseResult(
        {
          phase: 'pop',
          peekFactor: popProgress,
          targetScale: linearInterpolate(linearInterpolate(baseScale, peekScale, 0.78), peekScale, popProgress),
          targetCenterX: safePeekCenterX,
          targetCenterY: Math.max(
            sharedGeometry.headerBottom + 86,
            linearInterpolate(sharedGeometry.frameTop + 62, sharedGeometry.headerBottom + 116, popProgress)
          ),
          targetRotationRadians: linearInterpolate(12, -11, popProgress) * RADIANS_PER_DEGREE,
          eyeTargetX: -16,
          eyeTargetY: 2,
        },
        sharedGeometry
      );
    }

    const desiredPeekY =
      sharedGeometry.headerBottom +
      DIVE_PEEK_OFFSET_BELOW_HEADER +
      Math.sin(elapsedTimeSeconds * BREATHING_ANGULAR_FREQUENCY) * 2.2;
    const dividerViewportY = sharedGeometry.dividerViewportY;
    const hasFiniteDivider = Number.isFinite(dividerViewportY);
    const dividerGap = hasFiniteDivider ? dividerViewportY - desiredPeekY : Infinity;

    if (hasFiniteDivider && dividerGap <= DIVE_END_DIVIDER_GAP) {
      return buildPoseResult(
        {
          phase: 'submerged',
          diveFactor: 1,
          streamlineFactor: 1,
          panicFactor: 0,
          squishFactor: 0,
          targetScale: peekScale,
          targetCenterX: safePeekCenterX,
          targetCenterY: dividerViewportY + 260 * peekScale + 56,
          targetRotationRadians: DIVE_PEAK_PITCH_DEGREES * RADIANS_PER_DEGREE,
          breathingScaleX: 0.945,
          breathingScaleY: 1.06,
          eyeTargetX: 0,
          eyeTargetY: -18,
        },
        sharedGeometry
      );
    }

    if (hasFiniteDivider && dividerGap <= DIVE_START_DIVIDER_GAP) {
      return computeDesktopSwimmerDivePose(
        dividerGap,
        dividerViewportY,
        desiredPeekY,
        peekScale,
        safePeekCenterX,
        sharedGeometry,
        layout
      );
    }

    return buildPoseResult(
      {
        phase: 'peek',
        peekFactor: 1,
        targetScale: peekScale,
        targetCenterX: safePeekCenterX,
        targetCenterY: hasFiniteDivider ? desiredPeekY : Math.min(desiredPeekY, sharedGeometry.frameBottom - 90),
        targetRotationRadians: -11 * RADIANS_PER_DEGREE,
        eyeTargetX: -17,
        eyeTargetY: 2,
      },
      sharedGeometry
    );
  };

  const computeDesktopSwimmerDivePose = (
    dividerGap,
    dividerViewportY,
    desiredPeekY,
    peekScale,
    safePeekCenterX,
    sharedGeometry,
    layout
  ) => {
    const rawDive = clampNumber(
      (DIVE_START_DIVIDER_GAP - dividerGap) / (DIVE_START_DIVIDER_GAP - DIVE_END_DIVIDER_GAP),
      0,
      1
    );
    const anticipationWave = Math.sin(clampNumber(rawDive / 0.32, 0, 1) * Math.PI);
    const hopLiftY = -28 * anticipationWave;
    const streamlineFactor = smoothStep(0.06, 0.32, rawDive);
    const divePitchProgress = smoothStep(0.12, 0.48, rawDive);
    const entryProgress = smoothStep(0.42, 1.0, rawDive);
    const basePitchDegrees = linearInterpolate(-11, DIVE_PEAK_PITCH_DEGREES, divePitchProgress);
    const anticipationTiltDegrees = -9 * anticipationWave * (1 - divePitchProgress);
    const targetPitchDegrees = basePitchDegrees + anticipationTiltDegrees;

    const submergedTargetY = dividerViewportY + 210 * peekScale + 44;
    const targetCenterY =
      linearInterpolate(desiredPeekY, submergedTargetY, entryProgress) + hopLiftY * (1 - entryProgress);
    const outwardArcX = Math.sin(rawDive * Math.PI) * 12;
    const minSafeDiveX = sharedGeometry.frameRight + 10 + 190 * peekScale;
    const maxSafeDiveX = layout.viewportWidth - 210 * peekScale - 8;
    const targetCenterX = clampNumber(
      safePeekCenterX + outwardArcX,
      Math.min(safePeekCenterX, minSafeDiveX),
      Math.max(safePeekCenterX, maxSafeDiveX)
    );

    return buildPoseResult(
      {
        phase: 'dive',
        diveFactor: rawDive,
        streamlineFactor,
        panicFactor: 0,
        squishFactor: 0,
        targetScale: peekScale,
        targetCenterX,
        targetCenterY,
        targetRotationRadians: targetPitchDegrees * RADIANS_PER_DEGREE,
        breathingScaleX: 1 - 0.055 * streamlineFactor,
        breathingScaleY: 1 + 0.06 * streamlineFactor,
        eyeTargetX: linearInterpolate(-14, 0, streamlineFactor),
        eyeTargetY: linearInterpolate(2, -18, streamlineFactor),
      },
      sharedGeometry
    );
  };

  const isCtaChoreographyPhase = (phase) => phase === 'ctaSwimOut' || phase === 'ctaWave';

  const computeCtaSwimOutProgress = (ctaDividerViewportY, viewportHeight) => {
    if (!Number.isFinite(ctaDividerViewportY)) return 0;
    const startDividerY = viewportHeight * CTA_SWIM_OUT_START_VIEWPORT_FRACTION;
    const endDividerY = viewportHeight * CTA_SWIM_OUT_END_VIEWPORT_FRACTION;
    return smoothStep(startDividerY, endDividerY, ctaDividerViewportY);
  };

  const computeCtaFloatScale = (layout, sharedGeometry) => {
    const rightBreathingRoom = layout.viewportWidth - layout.ctaContentRight;
    const widthFittedScale =
      (rightBreathingRoom - CTA_CONTENT_CLEARANCE_PIXELS - CTA_VIEWPORT_EDGE_MARGIN_PIXELS) /
      (CTA_BODY_HALF_WIDTH_UNITS * 2);
    const heightFittedScale =
      (layout.ctaSectionHeight - CTA_BORDER_CLEARANCE_PIXELS - CTA_SECTION_BOTTOM_CLEARANCE_PIXELS) /
      (CTA_RAISED_ARM_REACH_UNITS + CTA_BODY_HALF_HEIGHT_UNITS);
    return Math.max(0.12, Math.min(sharedGeometry.baseScale * 0.92, widthFittedScale, heightFittedScale));
  };

  const computeCtaFloatPlacement = (layout, sharedGeometry, ctaScale) => {
    const halfDrawnWidth = CTA_BODY_HALF_WIDTH_UNITS * ctaScale;
    const minimumCenterX = layout.ctaContentRight + CTA_CONTENT_CLEARANCE_PIXELS + halfDrawnWidth;
    const maximumCenterX = layout.viewportWidth - CTA_VIEWPORT_EDGE_MARGIN_PIXELS - halfDrawnWidth;
    const breathingRoomCenterX = (layout.ctaContentRight + layout.viewportWidth) / 2;
    const floatCenterX = clampNumber(
      breathingRoomCenterX,
      Math.min(minimumCenterX, maximumCenterX),
      Math.max(minimumCenterX, maximumCenterX)
    );

    const ctaDividerViewportY = sharedGeometry.ctaDividerViewportY;
    const minimumCenterY =
      ctaDividerViewportY + CTA_BORDER_CLEARANCE_PIXELS + CTA_RAISED_ARM_REACH_UNITS * ctaScale;
    const maximumCenterY =
      ctaDividerViewportY +
      layout.ctaSectionHeight -
      CTA_SECTION_BOTTOM_CLEARANCE_PIXELS -
      CTA_BODY_HALF_HEIGHT_UNITS * ctaScale;
    const rowCenterY = ctaDividerViewportY + layout.ctaSectionHeight * 0.5;
    const floatCenterY = clampNumber(
      rowCenterY,
      Math.min(minimumCenterY, maximumCenterY),
      Math.max(minimumCenterY, maximumCenterY)
    );
    return { floatCenterX, floatCenterY };
  };

  const computeQuadraticBezierValue = (startValue, controlValue, endValue, progress) => {
    const inverse = 1 - progress;
    return inverse * inverse * startValue + 2 * inverse * progress * controlValue + progress * progress * endValue;
  };

  const computeCtaSwimWavePose = (swimOutProgress, layout, sharedGeometry, elapsedTimeSeconds) => {
    const ctaScale = computeCtaFloatScale(layout, sharedGeometry);
    const placement = computeCtaFloatPlacement(layout, sharedGeometry, ctaScale);
    const ctaDividerViewportY = sharedGeometry.ctaDividerViewportY;
    const hiddenCenterY = ctaDividerViewportY - (CTA_BODY_HALF_HEIGHT_UNITS + 30) * ctaScale;
    const emergeProgress = smoothStep(0, 0.86, swimOutProgress);
    const uprightProgress = smoothStep(0.3, 0.92, swimOutProgress);
    const streamlineFactor = 1 - smoothStep(0.22, 0.8, swimOutProgress);
    const waveFactor = smoothStep(0.8, 1, swimOutProgress);

    const swimArcControlX = placement.floatCenterX + 26 * ctaScale;
    const swimArcControlY = ctaDividerViewportY + 40 * ctaScale;
    const buoyantBobY =
      Math.sin(elapsedTimeSeconds * BREATHING_ANGULAR_FREQUENCY) * CTA_FLOAT_BOB_PIXELS * waveFactor;
    const joyfulSwayDegrees =
      Math.sin(elapsedTimeSeconds * CTA_FLOAT_SWAY_ANGULAR_FREQUENCY) * CTA_FLOAT_SWAY_DEGREES * waveFactor;
    const swimPitchDegrees = linearInterpolate(
      CTA_SWIM_OUT_START_PITCH_DEGREES,
      CTA_FLOAT_REST_TILT_DEGREES,
      uprightProgress
    );

    return buildPoseResult(
      {
        phase: swimOutProgress >= 1 ? 'ctaWave' : 'ctaSwimOut',
        streamlineFactor,
        waveFactor,
        panicFactor: 0,
        squishFactor: 0,
        targetScale: ctaScale,
        targetCenterX: computeQuadraticBezierValue(
          placement.floatCenterX,
          swimArcControlX,
          placement.floatCenterX,
          emergeProgress
        ),
        targetCenterY:
          computeQuadraticBezierValue(hiddenCenterY, swimArcControlY, placement.floatCenterY, emergeProgress) +
          buoyantBobY,
        targetRotationRadians: (swimPitchDegrees + joyfulSwayDegrees) * RADIANS_PER_DEGREE,
        eyeTargetX: linearInterpolate(0, -6, waveFactor),
        eyeTargetY: linearInterpolate(-16, 0, uprightProgress),
      },
      sharedGeometry
    );
  };

  const computeTargetPose = (layout, scrollOffsetY, elapsedTimeSeconds) => {
    const effectiveScrollOffsetY = layout.isAnchoredMobileMode ? Math.max(0, scrollOffsetY) : scrollOffsetY;
    const canvasOriginX = layout.isAnchoredMobileMode ? layout.documentCanvasLeft : 0;
    const canvasOriginY = layout.isAnchoredMobileMode ? layout.documentCanvasTop - effectiveScrollOffsetY : 0;
    const baseScale = layout.anchorSize / MASCOT_VIEWBOX_SIZE;
    const frameTop = layout.documentFrameTop - effectiveScrollOffsetY - canvasOriginY;
    const frameBottom = layout.documentFrameBottom - effectiveScrollOffsetY - canvasOriginY;
    const tryAskingTop = layout.documentTryAskingTop - effectiveScrollOffsetY - canvasOriginY;
    const restCenterX = layout.documentAnchorLeft - canvasOriginX + layout.anchorSize * 0.5;
    const restCenterY =
      layout.documentAnchorTop -
      effectiveScrollOffsetY -
      canvasOriginY +
      (MASCOT_BODY_CENTER_Y / MASCOT_VIEWBOX_SIZE) * layout.anchorSize;
    const restBodyTop =
      layout.documentAnchorTop -
      effectiveScrollOffsetY -
      canvasOriginY +
      (MASCOT_BODY_TOP_Y / MASCOT_VIEWBOX_SIZE) * layout.anchorSize;
    const headerBottom = layout.headerBottom - canvasOriginY;
    const headerGap = restBodyTop - (headerBottom + HEADER_CLEARANCE_PIXELS);
    const dividerViewportY = Number.isFinite(layout.documentDividerTop)
      ? layout.documentDividerTop - effectiveScrollOffsetY - canvasOriginY
      : Infinity;
    const ctaDividerViewportY = Number.isFinite(layout.documentCtaDividerTop)
      ? layout.documentCtaDividerTop - effectiveScrollOffsetY - canvasOriginY
      : Infinity;
    const breathingWave = Math.sin(elapsedTimeSeconds * BREATHING_ANGULAR_FREQUENCY);
    const hasDesktopGutter =
      layout.viewportWidth >= DESKTOP_BREAKPOINT_PIXELS && layout.rightGutter >= MIN_DESKTOP_GUTTER_PIXELS;

    const sharedGeometry = {
      baseScale,
      frameTop,
      frameBottom,
      frameRight: layout.documentFrameRight - canvasOriginX,
      frameLeft: layout.documentFrameLeft - canvasOriginX,
      tryAskingTop,
      headerBottom,
      headerGap,
      dividerViewportY,
      ctaDividerViewportY,
      viewportHeight: layout.viewportHeight,
      elapsedTimeSeconds,
      hasDesktopGutter,
      canvasOriginX,
      canvasOriginY,
      restCenterX,
      restCenterY,
      breathingScaleX: 1 + breathingWave * 0.016,
      breathingScaleY: 1 - breathingWave * 0.018,
    };

    if (headerGap > ANTICIPATION_START_GAP) {
      return buildPoseResult(
        {
          phase: 'rest',
          targetCenterY: restCenterY + breathingWave * 1.2,
        },
        sharedGeometry
      );
    }

    if (headerGap > 0) {
      const panicFactor = smoothStep(ANTICIPATION_START_GAP, 0, headerGap);
      const nervousEyeDartX = Math.sin(elapsedTimeSeconds * 52) * 1.8 * panicFactor;
      return buildPoseResult(
        {
          phase: 'anticipate',
          panicFactor,
          eyeTargetX: nervousEyeDartX,
          eyeTargetY: -28 * panicFactor,
          targetRotationRadians: linearInterpolate(-8, -3, panicFactor) * RADIANS_PER_DEGREE,
        },
        sharedGeometry
      );
    }

    const isDesktopWidth = layout.viewportWidth >= DESKTOP_BREAKPOINT_PIXELS;
    const ctaSwimOutProgress = isDesktopWidth
      ? computeCtaSwimOutProgress(ctaDividerViewportY, layout.viewportHeight)
      : 0;
    if (ctaSwimOutProgress > 0) {
      return computeCtaSwimWavePose(ctaSwimOutProgress, layout, sharedGeometry, elapsedTimeSeconds);
    }

    if (!sharedGeometry.hasDesktopGutter) {
      return computeNarrowScreenPose(headerGap, sharedGeometry);
    }

    return computeDesktopScrollPose(headerGap, sharedGeometry, layout, elapsedTimeSeconds);
  };

  const createInitialNodes = (targetPose) => {
    const cosine = Math.cos(targetPose.targetRotationRadians);
    const sine = Math.sin(targetPose.targetRotationRadians);
    return REST_PERIMETER_NODES.map((restPoint) => {
      const scaledX = restPoint.x * targetPose.targetScale;
      const scaledY = restPoint.y * targetPose.targetScale;
      return {
        x: targetPose.targetCenterX + scaledX * cosine - scaledY * sine,
        y: targetPose.targetCenterY + scaledX * sine + scaledY * cosine,
        velocityX: 0,
        velocityY: 0,
      };
    });
  };

  const integrateNodeSprings = (nodes, targetPose, impulseX, impulseY, deltaSeconds) => {
    const cosine = Math.cos(targetPose.targetRotationRadians);
    const sine = Math.sin(targetPose.targetRotationRadians);
    const dampingMultiplier = Math.exp(-BODY_SPRING_DAMPING * deltaSeconds);
    const widthScale = targetPose.breathingScaleX * (1 + targetPose.squishFactor * 0.16);
    const heightScale = targetPose.breathingScaleY * (1 - targetPose.squishFactor * 0.14);

    return nodes.map((node, index) => {
      const restPoint = REST_PERIMETER_NODES[index];
      const scaledX = restPoint.x * targetPose.targetScale * widthScale;
      const scaledY = restPoint.y * targetPose.targetScale * heightScale;
      const targetX = targetPose.targetCenterX + scaledX * cosine - scaledY * sine;
      const targetY = targetPose.targetCenterY + scaledX * sine + scaledY * cosine;

      const accelerationX = (targetX - node.x) * BODY_SPRING_STIFFNESS + impulseX * 9;
      const accelerationY = (targetY - node.y) * BODY_SPRING_STIFFNESS + impulseY * 9;
      const nextVelocityX = (node.velocityX + accelerationX * deltaSeconds) * dampingMultiplier;
      const nextVelocityY = (node.velocityY + accelerationY * deltaSeconds) * dampingMultiplier;

      return {
        x: node.x + nextVelocityX * deltaSeconds,
        y: node.y + nextVelocityY * deltaSeconds,
        velocityX: nextVelocityX,
        velocityY: nextVelocityY,
      };
    });
  };

  const enforceNeighborCohesion = (nodes, targetScale) => {
    const edgeOffsets = nodes.map((currentNode, index) => {
      const nextNode = nodes[(index + 1) % PERIMETER_NODE_COUNT];
      const restDistance = REST_NEIGHBOR_DISTANCES[index] * targetScale;
      const deltaX = nextNode.x - currentNode.x;
      const deltaY = nextNode.y - currentNode.y;
      const currentDistance = Math.hypot(deltaX, deltaY) || 1e-4;
      const correctionFactor = ((currentDistance - restDistance) / currentDistance) * 0.28;
      return {
        offsetX: deltaX * correctionFactor,
        offsetY: deltaY * correctionFactor,
      };
    });

    return nodes.map((node, index) => {
      const forwardOffset = edgeOffsets[index];
      const backwardOffset = edgeOffsets[(index + PERIMETER_NODE_COUNT - 1) % PERIMETER_NODE_COUNT];
      return {
        ...node,
        x: node.x + forwardOffset.offsetX - backwardOffset.offsetX,
        y: node.y + forwardOffset.offsetY - backwardOffset.offsetY,
      };
    });
  };

  const enforceAreaConservation = (nodes, targetArea) => {
    const currentArea = computePolygonArea(nodes);
    const areaDifference = targetArea - currentArea;
    if (Math.abs(areaDifference) <= 1) return nodes;

    const perimeterLength = nodes.reduce((total, currentNode, index) => {
      const nextNode = nodes[(index + 1) % PERIMETER_NODE_COUNT];
      return total + Math.hypot(nextNode.x - currentNode.x, nextNode.y - currentNode.y);
    }, 0);
    const outwardPush = clampNumber((areaDifference / Math.max(1, perimeterLength)) * 0.45, -6, 6);

    return nodes.map((node, index) => {
      const previousNode = nodes[(index + PERIMETER_NODE_COUNT - 1) % PERIMETER_NODE_COUNT];
      const nextNode = nodes[(index + 1) % PERIMETER_NODE_COUNT];
      const tangentX = nextNode.x - previousNode.x;
      const tangentY = nextNode.y - previousNode.y;
      const tangentLength = Math.hypot(tangentX, tangentY) || 1;
      return {
        ...node,
        x: node.x + (tangentY / tangentLength) * outwardPush,
        y: node.y - (tangentX / tangentLength) * outwardPush,
      };
    });
  };

  const pushNodeOutsideRoundedRect = (node, bounds, cornerRadius, margin) => {
    const expandedLeft = bounds.frameLeft - margin;
    const expandedRight = bounds.frameRight + margin;
    const expandedTop = bounds.frameTop - margin;
    const expandedBottom = bounds.frameBottom + margin;
    const isOutsideBoundingBox =
      node.x <= expandedLeft ||
      node.x >= expandedRight ||
      node.y <= expandedTop ||
      node.y >= expandedBottom;
    if (isOutsideBoundingBox) return node;

    const expandedRadius = cornerRadius + margin;
    const clampedX = clampNumber(node.x, bounds.frameLeft + cornerRadius, bounds.frameRight - cornerRadius);
    const clampedY = clampNumber(node.y, bounds.frameTop + cornerRadius, bounds.frameBottom - cornerRadius);
    const deltaX = node.x - clampedX;
    const deltaY = node.y - clampedY;
    const distanceToCornerCenter = Math.hypot(deltaX, deltaY);

    const isInCornerHorizontal = node.x > bounds.frameRight - cornerRadius || node.x < bounds.frameLeft + cornerRadius;
    const isInCornerVertical = node.y < bounds.frameTop + cornerRadius || node.y > bounds.frameBottom - cornerRadius;

    if (distanceToCornerCenter > 1e-4 && isInCornerHorizontal && isInCornerVertical) {
      if (distanceToCornerCenter >= expandedRadius) return node;
      const pushDistance = expandedRadius - distanceToCornerCenter;
      return {
        ...node,
        x: node.x + (deltaX / distanceToCornerCenter) * pushDistance,
        y: node.y + (deltaY / distanceToCornerCenter) * pushDistance,
      };
    }

    const distanceTop = node.y - expandedTop;
    const distanceRight = expandedRight - node.x;
    const distanceLeft = node.x - expandedLeft;
    const distanceBottom = expandedBottom - node.y;
    const nearestEdgeDistance = Math.min(distanceTop, distanceRight, distanceLeft, distanceBottom);

    if (nearestEdgeDistance === distanceRight) return { ...node, x: expandedRight };
    if (nearestEdgeDistance === distanceTop) return { ...node, y: expandedTop };
    if (nearestEdgeDistance === distanceLeft) return { ...node, x: expandedLeft };
    return { ...node, y: expandedBottom };
  };

  const clampNodeBelowHeader = (node, headerFloorY) => {
    if (node.y >= headerFloorY) return node;
    return {
      ...node,
      y: headerFloorY,
      velocityY: node.velocityY < 0 ? node.velocityY * -0.12 : node.velocityY,
    };
  };

  const clampNodeForPhaseContact = (node, targetPose, layout) => {
    if (targetPose.phase === 'wrap') {
      return pushNodeOutsideRoundedRect(node, targetPose, layout.frameRadius, 2);
    }

    if (targetPose.phase === 'pop' || targetPose.phase === 'peek' || targetPose.phase === 'dive') {
      const minimumX = targetPose.frameRight + 8;
      const maximumX = layout.viewportWidth - 4;
      return {
        ...node,
        x: clampNumber(node.x, minimumX, maximumX),
      };
    }

    if (targetPose.phase === 'squish' || targetPose.phase === 'tuck') {
      const desktopRimFloor = targetPose.frameTop + 26 * (targetPose.targetScale / (168 / MASCOT_VIEWBOX_SIZE));
      const promptSafeFloor = targetPose.tryAskingTop - 3;
      const rimFloorY = targetPose.hasDesktopGutter
        ? desktopRimFloor
        : Math.min(desktopRimFloor, promptSafeFloor);
      if (node.y <= rimFloorY) return node;
      return {
        ...node,
        y: rimFloorY,
        velocityY: node.velocityY > 0 ? node.velocityY * -0.1 : node.velocityY,
      };
    }

    return node;
  };





  const computeNodeTurnRadians = (previousNode, node, nextNode) => {
    const incomingAngle = Math.atan2(node.y - previousNode.y, node.x - previousNode.x);
    const outgoingAngle = Math.atan2(nextNode.y - node.y, nextNode.x - node.x);
    const rawTurn = outgoingAngle - incomingAngle;
    return Math.atan2(Math.sin(rawTurn), Math.cos(rawTurn));
  };

  // Gentle circular-roundness relaxation: only nodes sitting on a sharp corner (turn well above the
  // ~13 deg rest maximum) ease toward the smooth curve through their neighbours, so spikes and boxy
  // corners left by contact clamps melt into full, pillowy curves while smooth arcs keep their
  // plump rest profile. Contact clamps run again afterwards, so pressed edges stay pressed.
  const relaxSharpCornersTowardRoundness = (nodes) => {
    const nodeCount = nodes.length;
    return Array.from({ length: ROUNDNESS_RELAXATION_PASSES }).reduce((currentNodes) => {
      const relaxedNodes = currentNodes.map((node, index) => {
        const previousNode = currentNodes[(index + nodeCount - 1) % nodeCount];
        const nextNode = currentNodes[(index + 1) % nodeCount];
        const turnRadians = Math.abs(computeNodeTurnRadians(previousNode, node, nextNode));
        if (turnRadians <= SHARP_CORNER_TURN_RADIANS) return node;
        const cornerWeight = smoothStep(SHARP_CORNER_TURN_RADIANS, SHARP_CORNER_TURN_RADIANS * 2, turnRadians);
        const neighborMidpointX = (previousNode.x + nextNode.x) * 0.5;
        const neighborMidpointY = (previousNode.y + nextNode.y) * 0.5;
        return {
          ...node,
          x: linearInterpolate(node.x, neighborMidpointX, ROUNDNESS_RELAXATION_STRENGTH * cornerWeight),
          y: linearInterpolate(node.y, neighborMidpointY, ROUNDNESS_RELAXATION_STRENGTH * cornerWeight),
        };
      });
      return relaxedNodes;
    }, nodes);
  };

  const solvePerimeterConstraints = (initialNodes, targetPose, layout) => {
    const targetArea = REST_POLYGON_AREA * targetPose.targetScale * targetPose.targetScale;
    const headerFloorY = targetPose.headerBottom + HEADER_CLEARANCE_PIXELS;
    const allowTuckBehindHeader = !targetPose.hasDesktopGutter && targetPose.phase === 'tuck';

    const applyContactClamps = (nodes) => {
      const afterHeader = allowTuckBehindHeader
        ? nodes
        : nodes.map((node) => clampNodeBelowHeader(node, headerFloorY));
      const afterPhase = afterHeader.map((node) => clampNodeForPhaseContact(node, targetPose, layout));
      if (allowTuckBehindHeader) return afterPhase;
      return afterPhase.map((node) =>
        node.y < headerFloorY ? { ...node, y: headerFloorY } : node
      );
    };

    const constrainedNodes = Array.from({ length: CONSTRAINT_SOLVER_ITERATIONS }).reduce((currentNodes) => {
      const afterCohesion = enforceNeighborCohesion(currentNodes, targetPose.targetScale);
      const afterArea = enforceAreaConservation(afterCohesion, targetArea);
      return applyContactClamps(afterArea);
    }, initialNodes);

    const relaxedNodes = relaxSharpCornersTowardRoundness(constrainedNodes);
    const areaRestoredNodes = enforceAreaConservation(relaxedNodes, targetArea);
    return applyContactClamps(areaRestoredNodes);
  };

  const measureBodyBounds = (nodes) => {
    const initialAccumulator = {
      minimumX: Infinity,
      maximumX: -Infinity,
      minimumY: Infinity,
      maximumY: -Infinity,
      sumX: 0,
      sumY: 0,
      velocitySum: 0,
    };

    const totals = nodes.reduce(
      (accumulator, node) => ({
        minimumX: Math.min(accumulator.minimumX, node.x),
        maximumX: Math.max(accumulator.maximumX, node.x),
        minimumY: Math.min(accumulator.minimumY, node.y),
        maximumY: Math.max(accumulator.maximumY, node.y),
        sumX: accumulator.sumX + node.x,
        sumY: accumulator.sumY + node.y,
        velocitySum: accumulator.velocitySum + Math.hypot(node.velocityX, node.velocityY),
      }),
      initialAccumulator
    );

    return {
      minimumX: totals.minimumX,
      maximumX: totals.maximumX,
      minimumY: totals.minimumY,
      maximumY: totals.maximumY,
      bodyCenterX: totals.sumX / PERIMETER_NODE_COUNT,
      bodyCenterY: totals.sumY / PERIMETER_NODE_COUNT,
      wobbleEnergy: totals.velocitySum / PERIMETER_NODE_COUNT,
    };
  };

  const createInitialSimulationState = (initialScrollY) => ({
    initialized: false,
    elapsedTimeSeconds: 0,
    lastScrollOffsetY: initialScrollY,
    scrollVelocity: 0,
    smoothedScrollVelocity: 0,
    wobbleEnergy: 0,
    peakWobbleEnergy: 0,
    phase: 'rest',
    squeezeAmount: 0,
    panicAmount: 0,
    cracked: false,
    impactFlash: 0,
    repairFlash: 0,
    repairPop: 0,
    repairPopVelocity: 0,
    bridgeTiltRadians: 0,
    bridgeTiltVelocity: 0,
    sweatCooldownSeconds: 0,
    sweatSpawnIndex: 0,
    sweatDrops: createSweatDropPool(),
    minGlobalAlpha: 1,
    perimeterNodes: [],
    goggleCenterX: 0,
    goggleCenterY: 0,
    goggleVelocityX: 0,
    goggleVelocityY: 0,
    goggleRotationRadians: -8 * RADIANS_PER_DEGREE,
    goggleAngularVelocity: 0,
    goggleUniformScale: 1,
    pupilOffsetX: 0,
    pupilOffsetY: 0,
    blinkState: {
      blinkAmount: 0,
      blinkElapsedSeconds: -1,
      nextBlinkAtSeconds: INITIAL_BLINK_TIME_SECONDS,
    },
    leftEarAngleRadians: 0,
    leftEarAngularVelocity: 0,
    rightEarAngleRadians: 0,
    rightEarAngularVelocity: 0,
    leftArmAngleRadians: 0,
    leftArmAngularVelocity: 0,
    rightArmAngleRadians: 0,
    rightArmAngularVelocity: 0,
    lastFrameMilliseconds: 0,
  });

  const translateStateByScrollDelta = (state, scrollDeltaY) => {
    if (scrollDeltaY === 0) return state;
    return {
      ...state,
      perimeterNodes: state.perimeterNodes.map((node) => ({
        ...node,
        y: node.y - scrollDeltaY,
      })),
      goggleCenterY: state.goggleCenterY - scrollDeltaY,
    };
  };

  const resolveBreakTransition = (previousState, targetPose, nextSqueezeAmount, deltaSeconds) => {
    const decayedImpactFlash = Math.max(0, previousState.impactFlash - deltaSeconds / IMPACT_FLASH_DURATION_SECONDS);
    const decayedRepairFlash = Math.max(0, previousState.repairFlash - deltaSeconds / REPAIR_FLASH_DURATION_SECONDS);

    const shouldBreakGoggles =
      !previousState.cracked &&
      (nextSqueezeAmount >= CRACK_TRIGGER_SQUEEZE_THRESHOLD ||
        targetPose.squishFactor >= CRACK_TRIGGER_SQUISH_FACTOR_THRESHOLD);
    if (shouldBreakGoggles) {
      return {
        cracked: true,
        impactFlash: 1,
        repairFlash: decayedRepairFlash,
        bridgeTiltVelocity: previousState.bridgeTiltVelocity + BRIDGE_TILT_BREAK_IMPULSE,
        repairPopVelocity: previousState.repairPopVelocity,
      };
    }

    const shouldRepairGoggles =
      previousState.cracked && targetPose.phase === 'rest' && targetPose.headerGap > SELF_REPAIR_REST_GAP;
    if (shouldRepairGoggles) {
      return {
        cracked: false,
        impactFlash: decayedImpactFlash,
        repairFlash: 1,
        bridgeTiltVelocity: previousState.bridgeTiltVelocity,
        repairPopVelocity: previousState.repairPopVelocity + REPAIR_POP_IMPULSE,
      };
    }

    return {
      cracked: previousState.cracked,
      impactFlash: decayedImpactFlash,
      repairFlash: decayedRepairFlash,
      bridgeTiltVelocity: previousState.bridgeTiltVelocity,
      repairPopVelocity: previousState.repairPopVelocity,
    };
  };

  const stepGoggleBreakState = (previousState, targetPose, nextSqueezeAmount, deltaSeconds) => {
    const transition = resolveBreakTransition(previousState, targetPose, nextSqueezeAmount, deltaSeconds);
    const targetBridgeTilt = transition.cracked ? BRIDGE_TILT_TARGET_DEGREES * RADIANS_PER_DEGREE : 0;
    const bridgeSpring = stepDampedSpring(
      previousState.bridgeTiltRadians,
      transition.bridgeTiltVelocity,
      targetBridgeTilt,
      transition.cracked ? BRIDGE_TILT_CRACKED_STIFFNESS : BRIDGE_TILT_REPAIR_STIFFNESS,
      transition.cracked ? BRIDGE_TILT_CRACKED_DAMPING : BRIDGE_TILT_REPAIR_DAMPING,
      deltaSeconds
    );
    const repairPopSpring = stepDampedSpring(
      previousState.repairPop,
      transition.repairPopVelocity,
      0,
      REPAIR_POP_STIFFNESS,
      REPAIR_POP_DAMPING,
      deltaSeconds
    );

    const isCleanRest =
      !transition.cracked && targetPose.phase === 'rest' && targetPose.headerGap > SELF_REPAIR_REST_GAP;
    const isBridgeAtRestZero =
      isCleanRest && Math.abs(bridgeSpring.value) < 0.008 && Math.abs(bridgeSpring.velocity) < 0.08;
    const isRepairPopAtRestZero = isCleanRest && Math.abs(repairPopSpring.value) < 0.001;

    return {
      cracked: transition.cracked,
      impactFlash: transition.impactFlash,
      repairFlash: transition.repairFlash,
      bridgeTiltRadians: isBridgeAtRestZero ? 0 : bridgeSpring.value,
      bridgeTiltVelocity: isBridgeAtRestZero ? 0 : bridgeSpring.velocity,
      repairPop: isRepairPopAtRestZero ? 0 : repairPopSpring.value,
      repairPopVelocity: isRepairPopAtRestZero ? 0 : repairPopSpring.velocity,
    };
  };

  const computeClampedGoggleY = (springY, targetPose, headerFloorY, goggleHalfHeight, allowTuckBehindHeader) => {
    const headerClampedY = allowTuckBehindHeader ? springY : Math.max(headerFloorY + goggleHalfHeight, springY);
    const isNarrowSquishOrTuck =
      !targetPose.hasDesktopGutter && (targetPose.phase === 'squish' || targetPose.phase === 'tuck');
    if (!isNarrowSquishOrTuck) return headerClampedY;
    const promptSafeGoggleFloor = targetPose.tryAskingTop - 6 - goggleHalfHeight;
    return Math.min(headerClampedY, promptSafeGoggleFloor);
  };

  const stepSimulationState = (previousState, layout, scrollOffsetY, deltaSeconds) => {
    const effectiveScrollOffsetY = layout.isAnchoredMobileMode ? Math.max(0, scrollOffsetY) : scrollOffsetY;
    const scrollDeltaY = effectiveScrollOffsetY - previousState.lastScrollOffsetY;
    const rawScrollVelocity = deltaSeconds > 1e-4 ? scrollDeltaY / deltaSeconds : 0;
    const elapsedTimeSeconds = previousState.elapsedTimeSeconds + deltaSeconds;
    const smoothedScrollVelocity = linearInterpolate(
      previousState.smoothedScrollVelocity,
      rawScrollVelocity,
      clampNumber(deltaSeconds * 12, 0, 1)
    );
    const nextBlinkState = stepBlinkState(previousState.blinkState, elapsedTimeSeconds, deltaSeconds);
    const targetPose = computeTargetPose(layout, effectiveScrollOffsetY, elapsedTimeSeconds);

    const initializedState = previousState.initialized
      ? previousState
      : {
          ...previousState,
          initialized: true,
          perimeterNodes: createInitialNodes(targetPose),
          goggleCenterX: targetPose.targetCenterX,
          goggleCenterY: targetPose.targetCenterY - 56 * targetPose.targetScale,
          goggleRotationRadians: targetPose.targetRotationRadians,
          goggleUniformScale: targetPose.targetScale,
        };

    const isNarrowRimAnchoredPhase =
      !targetPose.hasDesktopGutter && (targetPose.phase === 'rest' || targetPose.phase === 'anticipate');
    const shouldTranslateFixedNarrowNodes = !layout.isAnchoredMobileMode && isNarrowRimAnchoredPhase;
    const baseState = shouldTranslateFixedNarrowNodes
      ? translateStateByScrollDelta(initializedState, scrollDeltaY)
      : initializedState;

    const normalizedVelocity = clampNumber(rawScrollVelocity / 1400, -1.8, 1.8);
    const impulseY = isNarrowRimAnchoredPhase ? 0 : clampNumber(normalizedVelocity * 28, -42, 42);
    const isCornerTransition = targetPose.phase === 'wrap' || targetPose.phase === 'pop';
    const impulseX = isCornerTransition ? clampNumber(normalizedVelocity * 22, -34, 34) : 0;

    const integratedNodes = integrateNodeSprings(
      baseState.perimeterNodes,
      targetPose,
      impulseX,
      impulseY,
      deltaSeconds
    );
    const solvedNodes = solvePerimeterConstraints(integratedNodes, targetPose, layout);
    const bodyBounds = measureBodyBounds(solvedNodes);

    const isDividerDivePhase =
      targetPose.phase === 'dive' || targetPose.phase === 'submerged' || isCtaChoreographyPhase(targetPose.phase);
    const restHeight = MASCOT_BODY_REST_HEIGHT * targetPose.targetScale;
    const measuredSqueeze = isDividerDivePhase
      ? 0
      : clampNumber((1 - (bodyBounds.maximumY - bodyBounds.minimumY) / restHeight) * 2.15, 0, 1);
    const nextSqueezeAmount = isDividerDivePhase
      ? 0
      : linearInterpolate(
          baseState.squeezeAmount,
          Math.max(measuredSqueeze, targetPose.squishFactor * 0.85),
          clampNumber(deltaSeconds * 14, 0, 1)
        );
    const isCalmDesktopExitPhase = isDividerDivePhase || targetPose.phase === 'peek';
    const nextPanicAmount = isCalmDesktopExitPhase
      ? 0
      : linearInterpolate(
          baseState.panicAmount,
          targetPose.panicFactor,
          clampNumber(deltaSeconds * 16, 0, 1)
        );

    const breakState = stepGoggleBreakState(baseState, targetPose, nextSqueezeAmount, deltaSeconds);

    const headerFloorY = targetPose.headerBottom + HEADER_CLEARANCE_PIXELS;
    const allowTuckBehindHeader = !targetPose.hasDesktopGutter && targetPose.phase === 'tuck';
    const repairScaleBoost = 1 + clampNumber(breakState.repairPop * 0.42, -0.04, 0.09);
    const targetGoggleScale = targetPose.targetScale * (1 - nextSqueezeAmount * 0.06) * repairScaleBoost;
    const goggleOffsetY = (-52 + nextSqueezeAmount * 28) * targetPose.targetScale;
    const targetGoggleRotation = isDividerDivePhase
      ? targetPose.targetRotationRadians
      : targetPose.targetRotationRadians + clampNumber(normalizedVelocity * 0.14, -0.22, 0.22);

    const goggleRotationSpring = stepDampedSpring(
      baseState.goggleRotationRadians,
      baseState.goggleAngularVelocity,
      targetGoggleRotation,
      isDividerDivePhase ? DIVE_GOGGLE_ROTATION_STIFFNESS : GOGGLE_ROTATION_STIFFNESS,
      isDividerDivePhase ? DIVE_GOGGLE_ROTATION_DAMPING : GOGGLE_ROTATION_DAMPING,
      deltaSeconds
    );
    const coupledRotation = isDividerDivePhase ? goggleRotationSpring.value : targetPose.targetRotationRadians;
    const coupledGoggleX = bodyBounds.bodyCenterX - Math.sin(coupledRotation) * goggleOffsetY;
    const coupledGoggleY = allowTuckBehindHeader
      ? bodyBounds.bodyCenterY + Math.cos(coupledRotation) * goggleOffsetY
      : Math.max(
          headerFloorY + 84 * targetGoggleScale + 2,
          bodyBounds.bodyCenterY + Math.cos(coupledRotation) * goggleOffsetY
        );

    const gogglePosStiffness = isDividerDivePhase ? 520 : GOGGLE_SPRING_STIFFNESS;
    const gogglePosDamping = isDividerDivePhase ? 44 : GOGGLE_SPRING_DAMPING;
    const goggleXSpring = stepDampedSpring(
      baseState.goggleCenterX,
      baseState.goggleVelocityX,
      coupledGoggleX,
      gogglePosStiffness,
      gogglePosDamping,
      deltaSeconds
    );
    const goggleYSpring = stepDampedSpring(
      baseState.goggleCenterY,
      baseState.goggleVelocityY,
      coupledGoggleY,
      gogglePosStiffness,
      gogglePosDamping,
      deltaSeconds
    );
    const maxDiveGoggleLag = 3 * targetPose.targetScale;
    const maxPeekGoggleLag = 14 * targetPose.targetScale;
    const maxAllowedLag = isDividerDivePhase ? maxDiveGoggleLag : maxPeekGoggleLag;
    const shouldClampGoggleLag = isDividerDivePhase || targetPose.phase === 'peek';
    const resolvedGoggleX = shouldClampGoggleLag
      ? clampNumber(goggleXSpring.value, coupledGoggleX - maxAllowedLag, coupledGoggleX + maxAllowedLag)
      : goggleXSpring.value;
    const resolvedGoggleY = shouldClampGoggleLag
      ? clampNumber(goggleYSpring.value, coupledGoggleY - maxAllowedLag, coupledGoggleY + maxAllowedLag)
      : goggleYSpring.value;
    const nextGoggleScale = linearInterpolate(
      baseState.goggleUniformScale,
      targetGoggleScale,
      clampNumber(deltaSeconds * 16, 0, 1)
    );

    const goggleHalfHeight = 86 * nextGoggleScale;
    const clampedGoggleY = computeClampedGoggleY(
      resolvedGoggleY,
      targetPose,
      headerFloorY,
      goggleHalfHeight,
      allowTuckBehindHeader
    );
    const isPeekPhase = targetPose.phase === 'peek' || targetPose.phase === 'pop';
    const minimumPeekGoggleX = targetPose.frameRight + 8 + 168 * nextGoggleScale;
    const clampedGoggleX = isPeekPhase ? Math.max(minimumPeekGoggleX, resolvedGoggleX) : resolvedGoggleX;

    const panicBrace = clampNumber(
      nextPanicAmount * 1.15 + (targetPose.phase === 'squish' ? (1 - targetPose.squishFactor) * 0.45 : 0),
      0,
      1
    );
    const panicWiggle = Math.sin(elapsedTimeSeconds * 38) * 0.09 * nextPanicAmount;
    const earTremble = Math.sin(elapsedTimeSeconds * 58) * 0.08 * nextPanicAmount;
    const wrapArmBonus = targetPose.phase === 'wrap' ? -0.55 : 0;
    const earVelocityImpulse = clampNumber(normalizedVelocity * 0.35, -0.45, 0.45);
    const armVelocityImpulse = clampNumber(normalizedVelocity * 0.5, -0.6, 0.6);

    const leftEarSpring = stepDampedSpring(
      baseState.leftEarAngleRadians,
      baseState.leftEarAngularVelocity,
      -0.31 - nextSqueezeAmount * 0.85 - nextPanicAmount * 0.34 + earTremble + earVelocityImpulse,
      EAR_SPRING_STIFFNESS,
      EAR_SPRING_DAMPING,
      deltaSeconds
    );
    const rightEarSpring = stepDampedSpring(
      baseState.rightEarAngleRadians,
      baseState.rightEarAngularVelocity,
      0.28 + nextSqueezeAmount * 0.85 + nextPanicAmount * 0.34 - earTremble + earVelocityImpulse,
      EAR_SPRING_STIFFNESS,
      EAR_SPRING_DAMPING,
      deltaSeconds
    );

    const targetLeftArmAngle =
      linearInterpolate(0.56 - nextSqueezeAmount * 0.55, -0.42, panicBrace) + panicWiggle + armVelocityImpulse;
    const targetRightArmAngle =
      linearInterpolate(0.42 + nextSqueezeAmount * 0.48 + wrapArmBonus, -1.16, panicBrace) -
      panicWiggle +
      armVelocityImpulse;

    const leftArmSpring = stepDampedSpring(
      baseState.leftArmAngleRadians,
      baseState.leftArmAngularVelocity,
      targetLeftArmAngle,
      ARM_SPRING_STIFFNESS,
      ARM_SPRING_DAMPING,
      deltaSeconds
    );
    const rightArmSpring = stepDampedSpring(
      baseState.rightArmAngleRadians,
      baseState.rightArmAngularVelocity,
      targetRightArmAngle,
      ARM_SPRING_STIFFNESS,
      ARM_SPRING_DAMPING,
      deltaSeconds
    );

    const sweatStep = isCalmDesktopExitPhase
      ? {
          sweatDrops: createSweatDropPool(),
          sweatCooldownSeconds: 0,
          sweatSpawnIndex: baseState.sweatSpawnIndex,
        }
      : stepSweatDropPool(
          baseState.sweatDrops,
          nextPanicAmount,
          targetPose.phase,
          targetPose.headerGap,
          clampedGoggleX,
          clampedGoggleY,
          targetPose.targetScale,
          baseState.sweatCooldownSeconds,
          baseState.sweatSpawnIndex,
          deltaSeconds
        );

    const nextState = {
      ...baseState,
      elapsedTimeSeconds,
      lastScrollOffsetY: effectiveScrollOffsetY,
      scrollVelocity: rawScrollVelocity,
      smoothedScrollVelocity,
      wobbleEnergy: bodyBounds.wobbleEnergy,
      peakWobbleEnergy: Math.max(baseState.peakWobbleEnergy, bodyBounds.wobbleEnergy),
      phase: targetPose.phase,
      squeezeAmount: nextSqueezeAmount,
      panicAmount: nextPanicAmount,
      cracked: breakState.cracked,
      impactFlash: breakState.impactFlash,
      repairFlash: breakState.repairFlash,
      repairPop: breakState.repairPop,
      repairPopVelocity: breakState.repairPopVelocity,
      bridgeTiltRadians: breakState.bridgeTiltRadians,
      bridgeTiltVelocity: breakState.bridgeTiltVelocity,
      sweatCooldownSeconds: sweatStep.sweatCooldownSeconds,
      sweatSpawnIndex: sweatStep.sweatSpawnIndex,
      sweatDrops: sweatStep.sweatDrops,
      minGlobalAlpha: Math.min(baseState.minGlobalAlpha, 1),
      perimeterNodes: solvedNodes,
      goggleCenterX: clampedGoggleX,
      goggleCenterY: clampedGoggleY,
      goggleVelocityX: goggleXSpring.velocity,
      goggleVelocityY: goggleYSpring.velocity,
      goggleRotationRadians: goggleRotationSpring.value,
      goggleAngularVelocity: goggleRotationSpring.velocity,
      goggleUniformScale: nextGoggleScale,
      pupilOffsetX: linearInterpolate(baseState.pupilOffsetX, targetPose.eyeTargetX, clampNumber(deltaSeconds * 16, 0, 1)),
      pupilOffsetY: linearInterpolate(baseState.pupilOffsetY, targetPose.eyeTargetY, clampNumber(deltaSeconds * 16, 0, 1)),
      blinkState: nextBlinkState,
      leftEarAngleRadians: leftEarSpring.value,
      leftEarAngularVelocity: leftEarSpring.velocity,
      rightEarAngleRadians: rightEarSpring.value,
      rightEarAngularVelocity: rightEarSpring.velocity,
      leftArmAngleRadians: leftArmSpring.value,
      leftArmAngularVelocity: leftArmSpring.velocity,
      rightArmAngleRadians: rightArmSpring.value,
      rightArmAngularVelocity: rightArmSpring.velocity,
    };

    return {
      state: nextState,
      targetPose,
      bodyBounds,
    };
  };

  const distanceBetweenPoints = (pointA, pointB) => Math.hypot(pointB.x - pointA.x, pointB.y - pointA.y);

  // Centripetal (alpha = 0.5) Catmull-Rom segment converted to a cubic Bezier.
  // Unlike the uniform form, it never forms cusps or loops when contact clamps bunch nodes together.
  const computeCentripetalControlPoints = (pointZero, pointOne, pointTwo, pointThree) => {
    const spanZeroOne = Math.sqrt(distanceBetweenPoints(pointZero, pointOne)) || 1e-4;
    const spanOneTwo = Math.sqrt(distanceBetweenPoints(pointOne, pointTwo)) || 1e-4;
    const spanTwoThree = Math.sqrt(distanceBetweenPoints(pointTwo, pointThree)) || 1e-4;
    const tangentOne = {
      x:
        (pointOne.x - pointZero.x) / spanZeroOne -
        (pointTwo.x - pointZero.x) / (spanZeroOne + spanOneTwo) +
        (pointTwo.x - pointOne.x) / spanOneTwo,
      y:
        (pointOne.y - pointZero.y) / spanZeroOne -
        (pointTwo.y - pointZero.y) / (spanZeroOne + spanOneTwo) +
        (pointTwo.y - pointOne.y) / spanOneTwo,
    };
    const tangentTwo = {
      x:
        (pointTwo.x - pointOne.x) / spanOneTwo -
        (pointThree.x - pointOne.x) / (spanOneTwo + spanTwoThree) +
        (pointThree.x - pointTwo.x) / spanTwoThree,
      y:
        (pointTwo.y - pointOne.y) / spanOneTwo -
        (pointThree.y - pointOne.y) / (spanOneTwo + spanTwoThree) +
        (pointThree.y - pointTwo.y) / spanTwoThree,
    };
    return {
      controlOneX: pointOne.x + (tangentOne.x * spanOneTwo) / 3,
      controlOneY: pointOne.y + (tangentOne.y * spanOneTwo) / 3,
      controlTwoX: pointTwo.x - (tangentTwo.x * spanOneTwo) / 3,
      controlTwoY: pointTwo.y - (tangentTwo.y * spanOneTwo) / 3,
    };
  };

  const traceClosedCatmullRomPath = (canvasContext, perimeterNodes) => {
    canvasContext.beginPath();
    const nodeCount = perimeterNodes.length;
    perimeterNodes.forEach((pointOne, index) => {
      const pointZero = perimeterNodes[(index + nodeCount - 1) % nodeCount];
      const pointTwo = perimeterNodes[(index + 1) % nodeCount];
      const pointThree = perimeterNodes[(index + 2) % nodeCount];
      if (index === 0) canvasContext.moveTo(pointOne.x, pointOne.y);
      const controls = computeCentripetalControlPoints(pointZero, pointOne, pointTwo, pointThree);
      canvasContext.bezierCurveTo(
        controls.controlOneX,
        controls.controlOneY,
        controls.controlTwoX,
        controls.controlTwoY,
        pointTwo.x,
        pointTwo.y
      );
    });
    canvasContext.closePath();
  };

  const drawOuterHoverGlow = (canvasContext, bodyBounds, targetScale) => {
    const glowRadius = 240 * targetScale;
    const hoverGradient = canvasContext.createRadialGradient(
      bodyBounds.bodyCenterX,
      bodyBounds.bodyCenterY,
      0,
      bodyBounds.bodyCenterX,
      bodyBounds.bodyCenterY,
      glowRadius
    );
    hoverGradient.addColorStop(0, 'rgba(127,176,255,0.46)');
    hoverGradient.addColorStop(0.6, 'rgba(127,176,255,0.16)');
    hoverGradient.addColorStop(1, 'rgba(127,176,255,0)');
    canvasContext.fillStyle = hoverGradient;
    canvasContext.beginPath();
    canvasContext.ellipse(
      bodyBounds.bodyCenterX,
      bodyBounds.bodyCenterY,
      glowRadius,
      glowRadius * 0.92,
      0,
      0,
      Math.PI * 2
    );
    canvasContext.fill();
  };

  const drawRimContactShadow = (canvasContext, targetPose, bodyBounds, squeezeAmount) => {
    const shouldShowRimShadow =
      targetPose.phase === 'rest' || targetPose.phase === 'anticipate' || targetPose.phase === 'squish';
    if (!shouldShowRimShadow) return;

    const targetScale = targetPose.targetScale;
    const shadowRadiusX = (130 + squeezeAmount * 74) * targetScale;
    const shadowRadiusY = (18 + squeezeAmount * 6) * targetScale;
    const shadowCenterY = Math.min(bodyBounds.maximumY + 8 * targetScale, targetPose.frameTop + 14);
    const shadowOpacity = 0.42 + squeezeAmount * 0.36;

    const shadowGradient = canvasContext.createRadialGradient(
      bodyBounds.bodyCenterX,
      shadowCenterY,
      0,
      bodyBounds.bodyCenterX,
      shadowCenterY,
      shadowRadiusX
    );
    shadowGradient.addColorStop(0, `rgba(16,32,74,${(shadowOpacity * 0.85).toFixed(3)})`);
    shadowGradient.addColorStop(0.45, `rgba(76,141,255,${(shadowOpacity * 0.72).toFixed(3)})`);
    shadowGradient.addColorStop(1, 'rgba(76,141,255,0)');

    canvasContext.save();
    canvasContext.translate(bodyBounds.bodyCenterX, shadowCenterY);
    canvasContext.scale(1, shadowRadiusY / shadowRadiusX);
    canvasContext.beginPath();
    canvasContext.arc(0, 0, shadowRadiusX, 0, Math.PI * 2);
    canvasContext.fillStyle = shadowGradient;
    canvasContext.fill();
    canvasContext.restore();
  };

  const drawSpringLimb = (
    canvasContext,
    anchorX,
    anchorY,
    radiusX,
    radiusY,
    angleRadians,
    targetScale,
    headerFloorY,
    allowAboveHeader
  ) => {
    const resolvedY = allowAboveHeader
      ? anchorY
      : Math.max(headerFloorY + Math.min(radiusX, radiusY) + 1, anchorY);
    canvasContext.save();
    canvasContext.translate(anchorX, resolvedY);
    canvasContext.rotate(angleRadians);
    canvasContext.beginPath();
    canvasContext.ellipse(0, 0, radiusX, radiusY, 0, 0, Math.PI * 2);
    canvasContext.fillStyle = '#b3d0fa';
    canvasContext.fill();
    canvasContext.lineWidth = Math.max(1.2, 5 * targetScale);
    canvasContext.strokeStyle = '#3b66b8';
    canvasContext.stroke();
    canvasContext.restore();
  };

  // Exact luminous pearlescent body palette from site/brand/foggle-mascot-v2-c.svg
  const drawShadedBodyContour = (canvasContext, simulationState, bodyBounds, targetScale) => {
    const perimeterNodes = simulationState.perimeterNodes;
    const bodyWidth = Math.max(40, bodyBounds.maximumX - bodyBounds.minimumX);
    const bodyHeight = Math.max(40, bodyBounds.maximumY - bodyBounds.minimumY);
    const gradientCenterX = bodyBounds.minimumX + bodyWidth * 0.38;
    const gradientCenterY = bodyBounds.minimumY + bodyHeight * 0.26;
    const gradientRadius = Math.max(bodyWidth, bodyHeight) * 0.84;

    traceClosedCatmullRomPath(canvasContext, perimeterNodes);
    const bodyGradient = canvasContext.createRadialGradient(
      gradientCenterX,
      gradientCenterY,
      0,
      gradientCenterX,
      gradientCenterY,
      gradientRadius
    );
    bodyGradient.addColorStop(0, '#eaf3ff');
    bodyGradient.addColorStop(0.62, '#b9d4fb');
    bodyGradient.addColorStop(1, '#7fa9ee');
    canvasContext.fillStyle = bodyGradient;
    canvasContext.fill();

    canvasContext.save();
    traceClosedCatmullRomPath(canvasContext, perimeterNodes);
    canvasContext.clip();

    canvasContext.fillStyle = 'rgba(91,143,230,0.28)';
    canvasContext.beginPath();
    canvasContext.ellipse(
      bodyBounds.bodyCenterX,
      bodyBounds.maximumY + bodyHeight * 0.08,
      bodyWidth * 0.62,
      bodyHeight * 0.32,
      0,
      0,
      Math.PI * 2
    );
    canvasContext.fill();

    const bellyCenterY = bodyBounds.maximumY - bodyHeight * 0.18;
    const bellyGradient = canvasContext.createRadialGradient(
      bodyBounds.bodyCenterX,
      bellyCenterY,
      0,
      bodyBounds.bodyCenterX,
      bellyCenterY,
      bodyWidth * 0.38
    );
    bellyGradient.addColorStop(0, 'rgba(255,255,255,0.32)');
    bellyGradient.addColorStop(1, 'rgba(255,255,255,0)');
    canvasContext.fillStyle = bellyGradient;
    canvasContext.beginPath();
    canvasContext.ellipse(bodyBounds.bodyCenterX, bellyCenterY, bodyWidth * 0.38, bodyHeight * 0.16, 0, 0, Math.PI * 2);
    canvasContext.fill();

    const foreheadCenterX = bodyBounds.bodyCenterX - bodyWidth * 0.17;
    const foreheadCenterY = bodyBounds.minimumY + bodyHeight * 0.16;
    const foreheadGradient = canvasContext.createRadialGradient(
      foreheadCenterX,
      foreheadCenterY,
      0,
      foreheadCenterX,
      foreheadCenterY,
      bodyWidth * 0.22
    );
    foreheadGradient.addColorStop(0, 'rgba(255,255,255,0.62)');
    foreheadGradient.addColorStop(1, 'rgba(255,255,255,0)');
    canvasContext.fillStyle = foreheadGradient;
    canvasContext.beginPath();
    canvasContext.ellipse(
      foreheadCenterX,
      foreheadCenterY,
      bodyWidth * 0.22,
      bodyHeight * 0.09,
      -0.28,
      0,
      Math.PI * 2
    );
    canvasContext.fill();

    canvasContext.save();
    canvasContext.translate(simulationState.goggleCenterX, simulationState.goggleCenterY);
    canvasContext.rotate(simulationState.goggleRotationRadians);
    const strapHalfHeight = 27 * simulationState.goggleUniformScale;
    const strapGradient = canvasContext.createLinearGradient(0, -strapHalfHeight, 0, strapHalfHeight);
    strapGradient.addColorStop(0, '#3b4250');
    strapGradient.addColorStop(1, '#232833');
    canvasContext.fillStyle = strapGradient;
    canvasContext.fillRect(
      -300 * simulationState.goggleUniformScale,
      -strapHalfHeight,
      600 * simulationState.goggleUniformScale,
      strapHalfHeight * 2
    );
    canvasContext.restore();

    canvasContext.restore();

    traceClosedCatmullRomPath(canvasContext, perimeterNodes);
    canvasContext.lineWidth = Math.max(1.2, 5 * targetScale);
    canvasContext.strokeStyle = '#3b66b8';
    canvasContext.stroke();
  };

  const traceMouthCurve = (canvasContext, phase, squeezeAmount, mouthY) => {
    if (squeezeAmount > 0.15) {
      const strainProgress = smoothStep(0.15, 0.9, squeezeAmount);
      const halfWidth = linearInterpolate(34, 30, strainProgress);
      const wavePeakY = mouthY + linearInterpolate(28, -8, strainProgress);
      const waveTroughY = mouthY + linearInterpolate(28, 16, strainProgress);
      const waveCenterY = mouthY + linearInterpolate(28, 4, strainProgress);
      canvasContext.moveTo(-halfWidth, mouthY + 6 * strainProgress);
      canvasContext.bezierCurveTo(-halfWidth * 0.5, wavePeakY, -halfWidth * 0.15, waveTroughY, 0, waveCenterY);
      canvasContext.bezierCurveTo(halfWidth * 0.15, waveTroughY, halfWidth * 0.5, wavePeakY, halfWidth, mouthY + 6 * strainProgress);
      return;
    }

    if (phase === 'ctaWave') {
      canvasContext.moveTo(-36, mouthY - 2);
      canvasContext.bezierCurveTo(-24, mouthY + 26, 24, mouthY + 26, 36, mouthY - 2);
      return;
    }

    if (phase === 'peek' || phase === 'pop') {
      canvasContext.moveTo(-30, mouthY + 2);
      canvasContext.bezierCurveTo(-18, mouthY + 22, 8, mouthY + 24, 34, mouthY - 4);
      return;
    }

    canvasContext.moveTo(-34, mouthY);
    canvasContext.bezierCurveTo(-25, mouthY + 19, -12, mouthY + 28, 0, mouthY + 28);
    canvasContext.bezierCurveTo(12, mouthY + 28, 25, mouthY + 19, 34, mouthY);
  };

  const drawPanicBraceMouth = (canvasContext, mouthY, panicMouthWeight, elapsedTimeSeconds) => {
    const jawWobble = Math.sin(elapsedTimeSeconds * 48) * 1.8 * panicMouthWeight;
    const mouthHalfWidth = linearInterpolate(24, 34, panicMouthWeight);
    const mouthHalfHeight = linearInterpolate(4, 17, panicMouthWeight);
    const mouthCenterY = mouthY + 12;

    canvasContext.save();
    canvasContext.beginPath();
    canvasContext.moveTo(-mouthHalfWidth, mouthCenterY + jawWobble);
    canvasContext.bezierCurveTo(
      -mouthHalfWidth * 0.75,
      mouthCenterY - mouthHalfHeight,
      mouthHalfWidth * 0.75,
      mouthCenterY - mouthHalfHeight,
      mouthHalfWidth,
      mouthCenterY - jawWobble
    );
    canvasContext.bezierCurveTo(
      mouthHalfWidth * 0.82,
      mouthCenterY + mouthHalfHeight * 1.12,
      -mouthHalfWidth * 0.82,
      mouthCenterY + mouthHalfHeight * 1.12,
      -mouthHalfWidth,
      mouthCenterY + jawWobble
    );
    canvasContext.closePath();

    canvasContext.fillStyle = `rgba(27,34,51,${(0.92 * panicMouthWeight).toFixed(3)})`;
    canvasContext.fill();

    canvasContext.save();
    canvasContext.clip();
    canvasContext.fillStyle = `rgba(248,251,255,${(0.92 * panicMouthWeight).toFixed(3)})`;
    canvasContext.fillRect(
      -mouthHalfWidth,
      mouthCenterY - mouthHalfHeight - 2,
      mouthHalfWidth * 2,
      mouthHalfHeight * 0.55
    );
    canvasContext.restore();

    canvasContext.lineWidth = 7.5;
    canvasContext.lineCap = 'round';
    canvasContext.lineJoin = 'round';
    canvasContext.strokeStyle = '#232a3a';
    canvasContext.stroke();
    canvasContext.restore();
  };

  const drawBlushAndMouth = (canvasContext, simulationState, targetPose) => {
    const squeezeAmount = simulationState.squeezeAmount;
    const panicAmount = simulationState.panicAmount;

    canvasContext.save();
    traceClosedCatmullRomPath(canvasContext, simulationState.perimeterNodes);
    canvasContext.clip();
    canvasContext.translate(simulationState.goggleCenterX, simulationState.goggleCenterY);
    canvasContext.rotate(simulationState.goggleRotationRadians);
    canvasContext.scale(simulationState.goggleUniformScale, simulationState.goggleUniformScale);

    const cheekY = linearInterpolate(118, 96, squeezeAmount);
    const cheekRadiusX = linearInterpolate(27, 33, Math.max(squeezeAmount, panicAmount * 0.6));
    const cheekOpacity = linearInterpolate(0.62, 0.88, Math.max(squeezeAmount, panicAmount * 0.7));
    canvasContext.fillStyle = `rgba(255,179,193,${cheekOpacity.toFixed(3)})`;
    canvasContext.beginPath();
    canvasContext.ellipse(-114, cheekY, cheekRadiusX, 14, 0, 0, Math.PI * 2);
    canvasContext.ellipse(114, cheekY, cheekRadiusX, 14, 0, 0, Math.PI * 2);
    canvasContext.fill();

    const mouthY = linearInterpolate(110, 92, squeezeAmount);
    const panicMouthWeight = panicAmount * (1 - smoothStep(0.18, 0.55, squeezeAmount));
    if (panicMouthWeight > 0.08) {
      drawPanicBraceMouth(canvasContext, mouthY, panicMouthWeight, simulationState.elapsedTimeSeconds);
    } else {
      canvasContext.beginPath();
      traceMouthCurve(canvasContext, targetPose.phase, squeezeAmount, mouthY);
      canvasContext.lineWidth = 9;
      canvasContext.lineCap = 'round';
      canvasContext.strokeStyle = '#232a3a';
      canvasContext.stroke();
    }
    canvasContext.restore();
  };

  const drawEyelidCrease = (canvasContext, isLeftLens, squeezeAmount, blinkAmount, upperLidY) => {
    canvasContext.beginPath();
    if (squeezeAmount > 0.28) {
      const directionSign = isLeftLens ? 1 : -1;
      const chevronProgress = smoothStep(0.28, 0.85, squeezeAmount);
      const chevronApexX = directionSign * 24 * chevronProgress;
      const chevronOuterX = -directionSign * 34;
      const chevronTopY = linearInterpolate(upperLidY + 4, -20, chevronProgress);
      const chevronBottomY = linearInterpolate(upperLidY + 4, 28, chevronProgress);
      const controlY = linearInterpolate(upperLidY + 10, 4, chevronProgress);
      canvasContext.moveTo(chevronOuterX, chevronTopY);
      canvasContext.quadraticCurveTo(chevronApexX * 0.5, controlY, chevronApexX, 4);
      canvasContext.quadraticCurveTo(chevronApexX * 0.5, controlY, chevronOuterX, chevronBottomY);
    } else {
      canvasContext.moveTo(-58, upperLidY);
      canvasContext.quadraticCurveTo(0, upperLidY + 14 * blinkAmount, 58, upperLidY);
    }
    canvasContext.lineWidth = 8.5;
    canvasContext.lineCap = 'round';
    canvasContext.lineJoin = 'round';
    canvasContext.strokeStyle = '#232a3a';
    canvasContext.stroke();
  };

  const drawLensPupil = (canvasContext, pupilOffsetX, pupilOffsetY, squeezeAmount, panicAmount) => {
    const pupilVisibility = clampNumber(1 - squeezeAmount * 1.15, 0, 1);
    if (pupilVisibility <= 0.01) return;

    const panicPupilScale = linearInterpolate(1, 0.72, panicAmount);
    canvasContext.save();
    canvasContext.translate(pupilOffsetX, 7 + pupilOffsetY);
    canvasContext.scale(panicPupilScale, panicPupilScale * linearInterpolate(1, 0.35, squeezeAmount));
    canvasContext.beginPath();
    canvasContext.ellipse(0, 0, 29, 34, 0, 0, Math.PI * 2);
    canvasContext.fillStyle = '#1b2233';
    canvasContext.fill();

    canvasContext.beginPath();
    canvasContext.arc(11 - pupilOffsetX * 0.12, -13 - pupilOffsetY * 0.12, 12, 0, Math.PI * 2);
    canvasContext.fillStyle = '#ffffff';
    canvasContext.fill();

    canvasContext.beginPath();
    canvasContext.arc(-10 - pupilOffsetX * 0.12, 12 - pupilOffsetY * 0.12, 5.5, 0, Math.PI * 2);
    canvasContext.fillStyle = 'rgba(255,255,255,0.85)';
    canvasContext.fill();
    canvasContext.restore();
  };

  const drawWorriedBrowArc = (canvasContext, isLeftLens, panicAmount, squeezeAmount) => {
    if (panicAmount <= 0.15 || squeezeAmount >= 0.3) return;
    const browAlpha = clampNumber((panicAmount - 0.15) * 0.65, 0, 0.55);
    const tiltDirection = isLeftLens ? -1 : 1;
    canvasContext.beginPath();
    canvasContext.moveTo(-42, -52 + tiltDirection * 6);
    canvasContext.quadraticCurveTo(0, -64, 42, -52 - tiltDirection * 6);
    canvasContext.lineWidth = 5;
    canvasContext.lineCap = 'round';
    canvasContext.strokeStyle = `rgba(35,42,58,${browAlpha.toFixed(3)})`;
    canvasContext.stroke();
  };

  const drawLensEyelids = (canvasContext, isLeftLens, squeezeAmount, blinkAmount) => {
    const eyelidCloseAmount = Math.max(blinkAmount, squeezeAmount * 0.92);
    if (eyelidCloseAmount <= 0.01) return;

    const upperLidY = linearInterpolate(-82, 8, eyelidCloseAmount);
    const lowerLidY = linearInterpolate(82, 16, eyelidCloseAmount * 0.85);

    canvasContext.beginPath();
    canvasContext.moveTo(-80, -82);
    canvasContext.lineTo(80, -82);
    canvasContext.lineTo(80, upperLidY);
    canvasContext.quadraticCurveTo(0, upperLidY + 14 * eyelidCloseAmount, -80, upperLidY);
    canvasContext.closePath();
    canvasContext.fillStyle = '#c6dcfb';
    canvasContext.fill();

    canvasContext.beginPath();
    canvasContext.moveTo(-80, 82);
    canvasContext.lineTo(80, 82);
    canvasContext.lineTo(80, lowerLidY);
    canvasContext.quadraticCurveTo(0, lowerLidY - 12 * eyelidCloseAmount, -80, lowerLidY);
    canvasContext.closePath();
    canvasContext.fillStyle = '#b9d4fb';
    canvasContext.fill();

    drawEyelidCrease(canvasContext, isLeftLens, squeezeAmount, blinkAmount, upperLidY);
  };

  const strokePolylineList = (canvasContext, polylines, offsetX, offsetY, lineWidth, strokeStyle) => {
    canvasContext.beginPath();
    polylines.forEach((crackSegment) => {
      crackSegment.forEach((point, pointIndex) => {
        if (pointIndex === 0) {
          canvasContext.moveTo(point[0] + offsetX, point[1] + offsetY);
          return;
        }
        canvasContext.lineTo(point[0] + offsetX, point[1] + offsetY);
      });
    });
    canvasContext.lineWidth = lineWidth;
    canvasContext.lineCap = 'round';
    canvasContext.lineJoin = 'round';
    canvasContext.strokeStyle = strokeStyle;
    canvasContext.stroke();
  };

  const drawRightLensSpiderwebCracks = (canvasContext) => {
    canvasContext.save();
    canvasContext.beginPath();
    canvasContext.arc(0, 0, 74, 0, Math.PI * 2);
    canvasContext.clip();

    strokePolylineList(canvasContext, RIGHT_LENS_CRACK_BRANCHES, 1.8, 1.8, 4.2, 'rgba(14,32,68,0.72)');
    strokePolylineList(canvasContext, RIGHT_LENS_SPIDER_RINGS, 1.4, 1.4, 2.6, 'rgba(18,38,78,0.46)');
    strokePolylineList(canvasContext, RIGHT_LENS_CRACK_BRANCHES, 0, 0, 2.5, 'rgba(246,252,255,0.97)');
    strokePolylineList(canvasContext, RIGHT_LENS_SPIDER_RINGS, 0, 0, 1.6, 'rgba(232,246,255,0.90)');

    canvasContext.beginPath();
    canvasContext.arc(RIGHT_LENS_IMPACT_ORIGIN.x, RIGHT_LENS_IMPACT_ORIGIN.y, 4.2, 0, Math.PI * 2);
    canvasContext.fillStyle = '#f8fbff';
    canvasContext.fill();
    canvasContext.lineWidth = 1.6;
    canvasContext.strokeStyle = 'rgba(14,32,68,0.65)';
    canvasContext.stroke();

    canvasContext.restore();
  };

  const drawGlintStar = (canvasContext, centerX, centerY, outerRadius, innerRadius, alpha) => {
    if (alpha <= 0.01) return;
    canvasContext.save();
    canvasContext.translate(centerX, centerY);

    const flashGlow = canvasContext.createRadialGradient(0, 0, 2, 0, 0, outerRadius * 1.4);
    flashGlow.addColorStop(0, `rgba(255,255,255,${(0.95 * alpha).toFixed(3)})`);
    flashGlow.addColorStop(0.45, `rgba(190,232,255,${(0.55 * alpha).toFixed(3)})`);
    flashGlow.addColorStop(1, 'rgba(190,232,255,0)');
    canvasContext.fillStyle = flashGlow;
    canvasContext.beginPath();
    canvasContext.arc(0, 0, outerRadius * 1.4, 0, Math.PI * 2);
    canvasContext.fill();

    canvasContext.beginPath();
    Array.from({ length: 8 }).forEach((_, vertexIndex) => {
      const vertexRadius = vertexIndex % 2 === 0 ? outerRadius : innerRadius;
      const vertexAngle = (vertexIndex * Math.PI) / 4;
      const vertexX = Math.cos(vertexAngle) * vertexRadius;
      const vertexY = Math.sin(vertexAngle) * vertexRadius;
      if (vertexIndex === 0) {
        canvasContext.moveTo(vertexX, vertexY);
        return;
      }
      canvasContext.lineTo(vertexX, vertexY);
    });
    canvasContext.closePath();
    canvasContext.fillStyle = `rgba(255,255,255,${(0.96 * alpha).toFixed(3)})`;
    canvasContext.fill();
    canvasContext.restore();
  };

  const drawGoggleLens = (
    canvasContext,
    lensOffsetX,
    lensOffsetY,
    lensTiltRadians,
    isLeftLens,
    simulationState
  ) => {
    const squeezeAmount = simulationState.squeezeAmount;
    const panicAmount = simulationState.panicAmount;
    const blinkAmount = simulationState.blinkState.blinkAmount;

    canvasContext.save();
    canvasContext.translate(lensOffsetX, lensOffsetY);
    canvasContext.rotate(lensTiltRadians);

    canvasContext.beginPath();
    canvasContext.arc(0, 0, 84, 0, Math.PI * 2);
    canvasContext.fillStyle = '#f8fbff';
    canvasContext.fill();
    canvasContext.lineWidth = 3;
    canvasContext.strokeStyle = '#64748b';
    canvasContext.stroke();

    canvasContext.beginPath();
    canvasContext.arc(0, 0, 75, 0, Math.PI * 2);
    canvasContext.fillStyle = '#f3f7ff';
    canvasContext.fill();

    canvasContext.save();
    canvasContext.beginPath();
    canvasContext.arc(0, 0, 75, 0, Math.PI * 2);
    canvasContext.clip();

    drawLensPupil(canvasContext, simulationState.pupilOffsetX, simulationState.pupilOffsetY, squeezeAmount, panicAmount);
    drawWorriedBrowArc(canvasContext, isLeftLens, panicAmount, squeezeAmount);
    drawLensEyelids(canvasContext, isLeftLens, squeezeAmount, blinkAmount);

    canvasContext.restore();

    const glassGradient = canvasContext.createRadialGradient(-22, -30, 4, 0, 0, 128);
    glassGradient.addColorStop(0, 'rgba(156,196,255,0.28)');
    glassGradient.addColorStop(0.55, 'rgba(76,141,255,0.38)');
    glassGradient.addColorStop(1, 'rgba(47,111,224,0.50)');
    canvasContext.beginPath();
    canvasContext.arc(0, 0, 75, 0, Math.PI * 2);
    canvasContext.fillStyle = glassGradient;
    canvasContext.fill();
    canvasContext.lineWidth = 2.5;
    canvasContext.strokeStyle = 'rgba(42,95,196,0.45)';
    canvasContext.stroke();

    canvasContext.beginPath();
    canvasContext.moveTo(-50, 28);
    canvasContext.lineTo(-15, -52);
    canvasContext.lineTo(2, -52);
    canvasContext.lineTo(-33, 28);
    canvasContext.closePath();
    canvasContext.fillStyle = 'rgba(255,255,255,0.60)';
    canvasContext.fill();

    canvasContext.beginPath();
    canvasContext.moveTo(11, 28);
    canvasContext.lineTo(43, -36);
    canvasContext.lineTo(56, -26);
    canvasContext.lineTo(24, 28);
    canvasContext.closePath();
    canvasContext.fillStyle = 'rgba(255,255,255,0.36)';
    canvasContext.fill();

    if (simulationState.cracked && !isLeftLens) {
      drawRightLensSpiderwebCracks(canvasContext);
    }

    if (!isLeftLens && simulationState.impactFlash > 0.01) {
      drawGlintStar(
        canvasContext,
        RIGHT_LENS_IMPACT_ORIGIN.x,
        RIGHT_LENS_IMPACT_ORIGIN.y,
        42,
        10,
        simulationState.impactFlash
      );
    }

    canvasContext.restore();
  };

  const drawGoggleBridge = (canvasContext, simulationState) => {
    canvasContext.save();
    canvasContext.rotate(simulationState.bridgeTiltRadians);

    canvasContext.beginPath();
    canvasContext.moveTo(-26, -16);
    canvasContext.bezierCurveTo(-17, -29, 17, -29, 26, -16);
    canvasContext.lineCap = 'round';
    canvasContext.lineWidth = 19;
    canvasContext.strokeStyle = '#64748b';
    canvasContext.stroke();
    canvasContext.lineWidth = 14;
    canvasContext.strokeStyle = '#f8fbff';
    canvasContext.stroke();

    if (simulationState.cracked) {
      canvasContext.beginPath();
      canvasContext.moveTo(4, -27);
      canvasContext.lineTo(0, -19);
      canvasContext.lineTo(6, -14);
      canvasContext.lineWidth = 2.6;
      canvasContext.strokeStyle = '#334155';
      canvasContext.stroke();
    }

    canvasContext.restore();
  };

  // Independent 3-assembly goggle rig: Bridge + Left Lens + Right Lens (aspect ratio === 1.000)
  const drawRigidGoggles = (canvasContext, simulationState) => {
    canvasContext.save();
    canvasContext.translate(simulationState.goggleCenterX, simulationState.goggleCenterY);
    canvasContext.rotate(simulationState.goggleRotationRadians);
    canvasContext.scale(simulationState.goggleUniformScale, simulationState.goggleUniformScale);

    const bridgeTiltRadians = simulationState.bridgeTiltRadians;
    const verticalLensShift = Math.sin(bridgeTiltRadians) * 86;

    drawGoggleBridge(canvasContext, simulationState);
    drawGoggleLens(canvasContext, -86, -verticalLensShift * 0.55, bridgeTiltRadians * 0.65, true, simulationState);
    drawGoggleLens(canvasContext, 86, verticalLensShift * 0.55, bridgeTiltRadians * 0.85, false, simulationState);

    if (simulationState.repairFlash > 0.01) {
      drawGlintStar(canvasContext, 0, -24, 38, 9, simulationState.repairFlash);
      drawGlintStar(canvasContext, 86, -34, 24, 6, simulationState.repairFlash * 0.85);
    }

    canvasContext.restore();
  };

  const drawSweatDrops = (canvasContext, sweatDrops) => {
    sweatDrops.forEach((sweatDrop) => {
      if (!sweatDrop.active) return;
      const lifeRatio = clampNumber(1 - sweatDrop.ageSeconds / sweatDrop.maxAgeSeconds, 0, 1);
      const dropRadius = sweatDrop.dropSize * (0.7 + lifeRatio * 0.3);
      const dropAngle = Math.atan2(sweatDrop.velocityY, sweatDrop.velocityX) + Math.PI * 0.5;

      canvasContext.save();
      canvasContext.translate(sweatDrop.x, sweatDrop.y);
      canvasContext.rotate(dropAngle);
      canvasContext.beginPath();
      canvasContext.moveTo(0, -dropRadius * 1.45);
      canvasContext.bezierCurveTo(
        dropRadius * 0.95,
        -dropRadius * 0.15,
        dropRadius * 0.95,
        dropRadius * 0.85,
        0,
        dropRadius * 0.95
      );
      canvasContext.bezierCurveTo(
        -dropRadius * 0.95,
        dropRadius * 0.85,
        -dropRadius * 0.95,
        -dropRadius * 0.15,
        0,
        -dropRadius * 1.45
      );
      canvasContext.closePath();
      canvasContext.fillStyle = `rgba(220,244,255,${(0.95 * lifeRatio).toFixed(3)})`;
      canvasContext.fill();
      canvasContext.lineWidth = Math.max(1, dropRadius * 0.22);
      canvasContext.strokeStyle = `rgba(84,174,255,${(0.9 * lifeRatio).toFixed(3)})`;
      canvasContext.stroke();

      canvasContext.beginPath();
      canvasContext.arc(-dropRadius * 0.24, dropRadius * 0.18, dropRadius * 0.22, 0, Math.PI * 2);
      canvasContext.fillStyle = `rgba(255,255,255,${(0.95 * lifeRatio).toFixed(3)})`;
      canvasContext.fill();
      canvasContext.restore();
    });
  };

  const applyDesktopDividerClip = (canvasContext, layout, targetPose, bodyBounds) => {
    const isDiveOrSubmerged = targetPose.phase === 'dive' || targetPose.phase === 'submerged';
    if (!isDiveOrSubmerged || !Number.isFinite(targetPose.dividerViewportY)) {
      return { isVisible: true, clipTop: 0, clipBottom: layout.canvasHeight };
    }

    const clipTop = Math.max(0, targetPose.headerBottom);
    const clipBottom = clampNumber(targetPose.dividerViewportY, clipTop, layout.canvasHeight);
    const clipHeight = Math.max(0, clipBottom - clipTop);
    const isCompletelySubmerged =
      bodyBounds.minimumY - DIVE_SUBMERGED_CLEARANCE_PX * targetPose.targetScale >= clipBottom;
    if (clipHeight <= 0 || isCompletelySubmerged) {
      return { isVisible: false, clipTop, clipBottom };
    }

    canvasContext.beginPath();
    canvasContext.rect(0, clipTop, layout.canvasWidth, clipHeight);
    canvasContext.clip();
    return { isVisible: true, clipTop, clipBottom };
  };

  const applyDesktopCtaBorderClip = (canvasContext, layout, targetPose, bodyBounds) => {
    const clipTop = clampNumber(targetPose.ctaDividerViewportY + 1, 0, layout.canvasHeight);
    const clipBottom = layout.canvasHeight;
    const clipHeight = Math.max(0, clipBottom - clipTop);
    const isHiddenAboveCtaBorder =
      bodyBounds.maximumY + DIVE_SUBMERGED_CLEARANCE_PX * targetPose.targetScale <= clipTop;
    if (clipHeight <= 0 || isHiddenAboveCtaBorder) {
      return { isVisible: false, clipTop, clipBottom };
    }

    canvasContext.beginPath();
    canvasContext.rect(0, clipTop, layout.canvasWidth, clipHeight);
    canvasContext.clip();
    return { isVisible: true, clipTop, clipBottom };
  };

  const applyNarrowViewportClip = (canvasContext, layout, targetPose, bodyBounds) => {
    if (isCtaChoreographyPhase(targetPose.phase) && Number.isFinite(targetPose.ctaDividerViewportY)) {
      return applyDesktopCtaBorderClip(canvasContext, layout, targetPose, bodyBounds);
    }

    if (targetPose.hasDesktopGutter) {
      return applyDesktopDividerClip(canvasContext, layout, targetPose, bodyBounds);
    }

    const clipTop = Math.max(0, targetPose.headerBottom);
    const clipBottom = Math.min(layout.canvasHeight, targetPose.tryAskingTop - 2);
    const clipHeight = Math.max(0, clipBottom - clipTop);
    const isCompletelyAboveHeader = bodyBounds.maximumY + 30 * targetPose.targetScale < clipTop;
    if (clipHeight <= 0 || isCompletelyAboveHeader) {
      return { isVisible: false, clipTop, clipBottom };
    }

    canvasContext.beginPath();
    canvasContext.rect(0, clipTop, layout.canvasWidth, clipHeight);
    canvasContext.clip();
    return { isVisible: true, clipTop, clipBottom };
  };

  const computeLimbDrawSpecs = (perimeterNodes, bodyBounds, simulationState, targetPose, panicBraceLift) => {
    const targetScale = targetPose.targetScale;
    const squeezeAmount = simulationState.squeezeAmount;
    const leftEarNode =
      perimeterNodes[Math.round(LEFT_EAR_ANCHOR_FRACTION * perimeterNodes.length) % perimeterNodes.length];
    const rightEarNode =
      perimeterNodes[Math.round(RIGHT_EAR_ANCHOR_FRACTION * perimeterNodes.length) % perimeterNodes.length];
    const leftArmNode =
      perimeterNodes[Math.round(LEFT_ARM_ANCHOR_FRACTION * perimeterNodes.length) % perimeterNodes.length];
    const rightArmNode =
      perimeterNodes[Math.round(RIGHT_ARM_ANCHOR_FRACTION * perimeterNodes.length) % perimeterNodes.length];

    const defaultLimbs = [
      {
        x: leftEarNode.x - (4 + squeezeAmount * 34) * targetScale,
        y: leftEarNode.y - (6 - squeezeAmount * 10) * targetScale,
        radiusX: 17 * targetScale,
        radiusY: 24 * targetScale,
        angleRadians: simulationState.leftEarAngleRadians,
      },
      {
        x: rightEarNode.x + (4 + squeezeAmount * 34) * targetScale,
        y: rightEarNode.y - (6 - squeezeAmount * 10) * targetScale,
        radiusX: 17 * targetScale,
        radiusY: 24 * targetScale,
        angleRadians: simulationState.rightEarAngleRadians,
      },
      {
        x: leftArmNode.x - (10 + panicBraceLift * 10) * targetScale,
        y: leftArmNode.y - (8 + panicBraceLift * 84) * targetScale,
        radiusX: 24 * targetScale,
        radiusY: 46 * targetScale,
        angleRadians: simulationState.leftArmAngleRadians,
      },
      {
        x: rightArmNode.x + (12 + panicBraceLift * 8) * targetScale,
        y: rightArmNode.y + (8 - panicBraceLift * 92) * targetScale,
        radiusX: 42 * targetScale,
        radiusY: 23 * targetScale,
        angleRadians: simulationState.rightArmAngleRadians,
      },
    ];

    const streamlineFactor = targetPose.streamlineFactor || 0;
    const waveFactor = targetPose.waveFactor || 0;
    if (waveFactor > 0.001) {
      return [
        defaultLimbs[0],
        defaultLimbs[1],
        defaultLimbs[2],
        computeShoulderPivotingWaveArm(defaultLimbs[3], rightArmNode, bodyBounds, targetPose),
      ];
    }
    if (streamlineFactor <= 0.001) return defaultLimbs;

    const theta = simulationState.goggleRotationRadians;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const bodyLocalToWorld = (localX, localY) => ({
      x: bodyBounds.bodyCenterX + (localX * cosT - localY * sinT) * targetScale,
      y: bodyBounds.bodyCenterY + (localX * sinT + localY * cosT) * targetScale,
    });

    const leftEarStreamline = bodyLocalToWorld(-98, -160);
    const rightEarStreamline = bodyLocalToWorld(98, -160);
    // Both arms stretched straight out overhead/forward meeting in a swimmer's streamline point above the crown
    const leftArmStreamline = bodyLocalToWorld(-30, -232);
    const rightArmStreamline = bodyLocalToWorld(30, -232);
    const equivalentRightRestAngle = simulationState.rightArmAngleRadians - Math.PI * 0.5;

    return [
      {
        x: linearInterpolate(defaultLimbs[0].x, leftEarStreamline.x, streamlineFactor),
        y: linearInterpolate(defaultLimbs[0].y, leftEarStreamline.y, streamlineFactor),
        radiusX: 17 * targetScale,
        radiusY: 24 * targetScale,
        angleRadians: linearInterpolate(defaultLimbs[0].angleRadians, theta - 0.52, streamlineFactor),
      },
      {
        x: linearInterpolate(defaultLimbs[1].x, rightEarStreamline.x, streamlineFactor),
        y: linearInterpolate(defaultLimbs[1].y, rightEarStreamline.y, streamlineFactor),
        radiusX: 17 * targetScale,
        radiusY: 24 * targetScale,
        angleRadians: linearInterpolate(defaultLimbs[1].angleRadians, theta + 0.52, streamlineFactor),
      },
      {
        x: linearInterpolate(defaultLimbs[2].x, leftArmStreamline.x, streamlineFactor),
        y: linearInterpolate(defaultLimbs[2].y, leftArmStreamline.y, streamlineFactor),
        radiusX: linearInterpolate(24, 19, streamlineFactor) * targetScale,
        radiusY: linearInterpolate(46, 66, streamlineFactor) * targetScale,
        angleRadians: linearInterpolate(defaultLimbs[2].angleRadians, theta + 0.22, streamlineFactor),
      },
      {
        x: linearInterpolate(defaultLimbs[3].x, rightArmStreamline.x, streamlineFactor),
        y: linearInterpolate(defaultLimbs[3].y, rightArmStreamline.y, streamlineFactor),
        radiusX: linearInterpolate(23, 19, streamlineFactor) * targetScale,
        radiusY: linearInterpolate(42, 66, streamlineFactor) * targetScale,
        angleRadians: linearInterpolate(equivalentRightRestAngle, theta - 0.22, streamlineFactor),
      },
    ];
  };

  // Pivot Foggy's normal right arm around his shoulder, preserving its original stubby rounded shape.
  const computeShoulderPivotingWaveArm = (restingArm, shoulderNode, bodyBounds, targetPose) => {
    const waveFactor = targetPose.waveFactor;
    const waveSwing = Math.sin(targetPose.elapsedTimeSeconds * CTA_WAVE_ANGULAR_FREQUENCY);
    const bodyOutwardAngle = Math.atan2(
      shoulderNode.y - bodyBounds.bodyCenterY,
      shoulderNode.x - bodyBounds.bodyCenterX
    );
    const raisedAngle = bodyOutwardAngle - 0.65 + waveSwing * 0.55;
    const shoulderOffsetDistance = 30 * targetPose.targetScale;
    const restingAngle = Math.atan2(restingArm.y - shoulderNode.y, restingArm.x - shoulderNode.x);
    const orbitAngle = linearInterpolate(restingAngle, raisedAngle, waveFactor);
    const orbitDistance = linearInterpolate(
      Math.hypot(restingArm.x - shoulderNode.x, restingArm.y - shoulderNode.y),
      shoulderOffsetDistance,
      waveFactor
    );
    return {
      ...restingArm,
      x: shoulderNode.x + Math.cos(orbitAngle) * orbitDistance,
      y: shoulderNode.y + Math.sin(orbitAngle) * orbitDistance,
      angleRadians: linearInterpolate(restingArm.angleRadians, raisedAngle, waveFactor),
    };
  };

  const renderSoftBodyFrame = (canvasContext, layout, simulationStep) => {
    const renderStartMs = performance.now();
    const { state: simulationState, targetPose, bodyBounds } = simulationStep;

    canvasContext.setTransform(layout.devicePixelRatio, 0, 0, layout.devicePixelRatio, 0, 0);
    canvasContext.clearRect(0, 0, layout.canvasWidth, layout.canvasHeight);

    canvasContext.save();
    canvasContext.globalAlpha = 1.0;

    const clipResult = applyNarrowViewportClip(canvasContext, layout, targetPose, bodyBounds);
    if (!clipResult.isVisible) {
      canvasContext.restore();
      return {
        lastFrameMilliseconds: performance.now() - renderStartMs,
        goggleDiameter: 168 * simulationState.goggleUniformScale,
        clipTop: clipResult.clipTop,
        clipBottom: clipResult.clipBottom,
        isVisible: false,
      };
    }

    const targetScale = targetPose.targetScale;
    const headerFloorY = targetPose.headerBottom + HEADER_CLEARANCE_PIXELS;
    const allowAboveHeader = !targetPose.hasDesktopGutter && targetPose.phase === 'tuck';
    const perimeterNodes = simulationState.perimeterNodes;
    const squeezeAmount = simulationState.squeezeAmount;
    const panicAmount = simulationState.panicAmount;
    const panicBraceLift = clampNumber(
      panicAmount * 1.15 + (targetPose.phase === 'squish' ? (1 - targetPose.squishFactor) * 0.45 : 0),
      0,
      1
    );

    const trembleX =
      panicAmount > 0.02
        ? (Math.sin(simulationState.elapsedTimeSeconds * 64) * 0.85 +
            Math.sin(simulationState.elapsedTimeSeconds * 101) * 0.45) *
          panicAmount
        : 0;
    const trembleY =
      panicAmount > 0.02 ? Math.cos(simulationState.elapsedTimeSeconds * 76) * 0.6 * panicAmount : 0;

    canvasContext.translate(trembleX, trembleY);

    drawOuterHoverGlow(canvasContext, bodyBounds, targetScale);
    drawRimContactShadow(canvasContext, targetPose, bodyBounds, squeezeAmount);

    const limbSpecs = computeLimbDrawSpecs(
      perimeterNodes,
      bodyBounds,
      simulationState,
      targetPose,
      panicBraceLift
    );
    limbSpecs.forEach((limb) => {
      drawSpringLimb(
        canvasContext,
        limb.x,
        limb.y,
        limb.radiusX,
        limb.radiusY,
        limb.angleRadians,
        targetScale,
        headerFloorY,
        allowAboveHeader
      );
    });

    drawShadedBodyContour(canvasContext, simulationState, bodyBounds, targetScale);
    drawBlushAndMouth(canvasContext, simulationState, targetPose);
    drawRigidGoggles(canvasContext, simulationState);
    drawSweatDrops(canvasContext, simulationState.sweatDrops);

    canvasContext.restore();

    return {
      lastFrameMilliseconds: performance.now() - renderStartMs,
      goggleDiameter: 168 * simulationState.goggleUniformScale,
      clipTop: clipResult.clipTop,
      clipBottom: clipResult.clipBottom,
      isVisible: true,
    };
  };

  const publishLiveMetrics = (simulationStep, renderStats, runtimeStats) => {
    const { state: simulationState, targetPose, bodyBounds } = simulationStep;
    const originX = targetPose.canvasOriginX;
    const originY = targetPose.canvasOriginY;
    const roundedDiameter = Number(renderStats.goggleDiameter.toFixed(2));
    const activeSweatDrops = simulationState.sweatDrops.filter((sweatDrop) => sweatDrop.active).length;

    window.__foggyMetrics = {
      approach: 'softbody-canvas',
      phase: simulationState.phase,
      squeeze: Number(simulationState.squeezeAmount.toFixed(3)),
      panicAmount: Number(simulationState.panicAmount.toFixed(3)),
      cracked: simulationState.cracked,
      bridgeTiltDeg: Number((simulationState.bridgeTiltRadians / RADIANS_PER_DEGREE).toFixed(2)),
      impactFlash: Number(simulationState.impactFlash.toFixed(3)),
      repairFlash: Number(simulationState.repairFlash.toFixed(3)),
      activeSweatDrops,
      goggleWidth: roundedDiameter,
      goggleHeight: roundedDiameter,
      goggleAspectRatio: 1.0,
      bodyTopY: Number((bodyBounds.minimumY + originY).toFixed(2)),
      bodyBottomY: Number((bodyBounds.maximumY + originY).toFixed(2)),
      bodyLeftX: Number((bodyBounds.minimumX + originX).toFixed(2)),
      bodyRightX: Number((bodyBounds.maximumX + originX).toFixed(2)),
      headerBottom: Number((targetPose.headerBottom + originY).toFixed(2)),
      frameRight: Number((targetPose.frameRight + originX).toFixed(2)),
      wobbleEnergy: Number(simulationState.wobbleEnergy.toFixed(2)),
      peakWobble: Number(simulationState.peakWobbleEnergy.toFixed(2)),
      lastFrameMs: Number(renderStats.lastFrameMilliseconds.toFixed(3)),
      tuckAlpha: 1,
      minGlobalAlpha: Number(simulationState.minGlobalAlpha.toFixed(3)),
      diveFactor: Number((targetPose.diveFactor || 0).toFixed(3)),
      streamlineFactor: Number((targetPose.streamlineFactor || 0).toFixed(3)),
      pitchDeg: Number((simulationState.goggleRotationRadians / RADIANS_PER_DEGREE).toFixed(2)),
      dividerViewportY: Number.isFinite(targetPose.dividerViewportY)
        ? Number((targetPose.dividerViewportY + originY).toFixed(2))
        : null,
      ctaDividerViewportY: Number.isFinite(targetPose.ctaDividerViewportY)
        ? Number((targetPose.ctaDividerViewportY + originY).toFixed(2))
        : null,
      waveFactor: Number((targetPose.waveFactor || 0).toFixed(3)),
      rightArmAngleDeg: Number((simulationState.rightArmAngleRadians / RADIANS_PER_DEGREE).toFixed(2)),
      isVisible: renderStats.isVisible,
      isRafIdle: Boolean(runtimeStats && runtimeStats.isRafIdle),
      rafTicks: runtimeStats ? runtimeStats.rafTicks : 0,
      clipTop: Number((renderStats.clipTop + originY).toFixed(2)),
      clipBottom: Number((renderStats.clipBottom + originY).toFixed(2)),
      perimeterPoints: simulationState.perimeterNodes.map((node) => ({
        x: Number((node.x + originX).toFixed(2)),
        y: Number((node.y + originY).toFixed(2)),
      })),
    };
  };

  const measurePageLayout = (
    desktopCanvasElement,
    mobileCanvasElement,
    anchorElement,
    headerElement,
    chatFrameElement,
    tryAskingElement,
    dividerElement,
    closingSectionElement
  ) => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const devicePixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const isAnchoredMobileMode = Boolean(mobileCanvasElement) && viewportWidth < DESKTOP_BREAKPOINT_PIXELS;
    const activeCanvasElement = isAnchoredMobileMode ? mobileCanvasElement : desktopCanvasElement;
    const scrollOffsetY = window.scrollY;
    const activeCanvasRect = activeCanvasElement.getBoundingClientRect();
    const canvasWidth = isAnchoredMobileMode ? Math.max(1, Math.round(activeCanvasRect.width)) : viewportWidth;
    const canvasHeight = isAnchoredMobileMode ? Math.max(1, Math.round(activeCanvasRect.height)) : viewportHeight;

    activeCanvasElement.width = Math.round(canvasWidth * devicePixelRatio);
    activeCanvasElement.height = Math.round(canvasHeight * devicePixelRatio);

    const anchorRect = anchorElement.getBoundingClientRect();
    const headerRect = headerElement ? headerElement.getBoundingClientRect() : { bottom: 64 };
    const chatFrameRect = chatFrameElement.getBoundingClientRect();
    const tryAskingRect = tryAskingElement ? tryAskingElement.getBoundingClientRect() : null;
    const dividerRect = dividerElement ? dividerElement.getBoundingClientRect() : null;
    const closingRect = closingSectionElement ? closingSectionElement.getBoundingClientRect() : null;
    const ctaContentRightEdges = closingSectionElement
      ? ['.closing-title', '.closing-subline', '.closing-inner a']
          .map((selector) => closingSectionElement.querySelector(selector))
          .filter(Boolean)
          .map((element) => element.getBoundingClientRect().right)
      : [];
    const computedRadius = parseFloat(window.getComputedStyle(chatFrameElement).borderTopRightRadius) || 20;

    return {
      viewportWidth,
      viewportHeight,
      canvasWidth,
      canvasHeight,
      devicePixelRatio,
      isAnchoredMobileMode,
      documentCanvasLeft: isAnchoredMobileMode ? activeCanvasRect.left : 0,
      documentCanvasTop: isAnchoredMobileMode ? activeCanvasRect.top + scrollOffsetY : 0,
      headerBottom: headerRect.bottom,
      anchorSize: anchorRect.width || 168,
      documentAnchorLeft: anchorRect.left,
      documentAnchorTop: anchorRect.top + scrollOffsetY,
      documentFrameTop: chatFrameRect.top + scrollOffsetY,
      documentFrameBottom: chatFrameRect.bottom + scrollOffsetY,
      documentFrameLeft: chatFrameRect.left,
      documentFrameRight: chatFrameRect.right,
      documentTryAskingTop: tryAskingRect
        ? tryAskingRect.top + scrollOffsetY
        : chatFrameRect.top + scrollOffsetY + 96,
      documentDividerTop: dividerRect ? dividerRect.top + scrollOffsetY : Infinity,
      documentCtaDividerTop: closingRect ? closingRect.top + scrollOffsetY : Infinity,
      ctaSectionHeight: closingRect ? closingRect.height : 0,
      ctaContentRight: ctaContentRightEdges.length > 0 ? Math.max(...ctaContentRightEdges) : viewportWidth,
      rightGutter: viewportWidth - chatFrameRect.right,
      frameRadius: computedRadius,
    };
  };

  const initializeSoftBodyStage = () => {
    const desktopCanvasElement = document.getElementById('foggy-stage-canvas');
    const mobileCanvasElement = document.getElementById('foggy-mobile-canvas');
    const anchorElement = document.querySelector('.hero-mascot');
    const chatFrameElement = document.querySelector('.chat-frame');
    const headerElement = document.querySelector('.site-header');
    const tryAskingElement = document.querySelector('.try-asking');
    const dividerElement = document.getElementById('how-it-works');
    const closingSectionElement = document.getElementById('pricing');
    if (!desktopCanvasElement || !anchorElement || !chatFrameElement) return;

    const desktopContext = desktopCanvasElement.getContext('2d');
    const mobileContext = mobileCanvasElement ? mobileCanvasElement.getContext('2d') : null;
    if (!desktopContext) return;

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reducedMotionQuery.matches) return;

    document.documentElement.classList.add('foggy-softbody-active');

    let currentLayout = measurePageLayout(
      desktopCanvasElement,
      mobileCanvasElement,
      anchorElement,
      headerElement,
      chatFrameElement,
      tryAskingElement,
      dividerElement,
      closingSectionElement
    );
    let currentSimulationState = createInitialSimulationState(window.scrollY);
    let isManualSteppingEnabled = false;
    let isStageStopped = false;
    let isIdleSubmerged = false;
    let lastRenderIsVisible = true;
    let rafTicks = 0;
    let lastTimestampMs = performance.now();

    const getActiveCanvasContext = (layout) =>
      layout.isAnchoredMobileMode && mobileContext ? mobileContext : desktopContext;

    const clearInactiveCanvas = (layout) => {
      if (layout.isAnchoredMobileMode) {
        desktopContext.setTransform(1, 0, 0, 1, 0, 0);
        desktopContext.clearRect(0, 0, desktopCanvasElement.width, desktopCanvasElement.height);
        return;
      }
      if (!mobileContext || !mobileCanvasElement) return;
      mobileContext.setTransform(1, 0, 0, 1, 0, 0);
      mobileContext.clearRect(0, 0, mobileCanvasElement.width, mobileCanvasElement.height);
    };

    const anchorSubmergedForPopOut = (scrollOffsetY) => {
      const targetPose = computeTargetPose(currentLayout, scrollOffsetY, currentSimulationState.elapsedTimeSeconds);
      const popStartCenterY = Number.isFinite(targetPose.dividerViewportY)
        ? targetPose.dividerViewportY + 140 * targetPose.targetScale + 26
        : targetPose.targetCenterY;
      const anchoredPose = {
        ...targetPose,
        targetCenterY: popStartCenterY,
        targetRotationRadians: DIVE_PEAK_PITCH_DEGREES * RADIANS_PER_DEGREE,
      };
      return {
        ...currentSimulationState,
        lastScrollOffsetY: scrollOffsetY,
        perimeterNodes: createInitialNodes(anchoredPose),
        goggleCenterX: anchoredPose.targetCenterX,
        goggleCenterY: popStartCenterY,
        goggleVelocityX: 0,
        goggleVelocityY: 0,
        goggleRotationRadians: anchoredPose.targetRotationRadians,
        goggleAngularVelocity: 0,
      };
    };

    const advanceAndRenderFrame = (deltaSeconds) => {
      const clampedDelta = clampNumber(deltaSeconds, 1 / 240, 0.05);
      const simulationStep = stepSimulationState(currentSimulationState, currentLayout, window.scrollY, clampedDelta);
      currentSimulationState = simulationStep.state;
      const renderStats = renderSoftBodyFrame(getActiveCanvasContext(currentLayout), currentLayout, simulationStep);
      lastRenderIsVisible = renderStats.isVisible;
      const shouldSleepSubmerged =
        !isManualSteppingEnabled && currentSimulationState.phase === 'submerged' && !lastRenderIsVisible;
      isIdleSubmerged = shouldSleepSubmerged;
      publishLiveMetrics(simulationStep, renderStats, { isRafIdle: isIdleSubmerged, rafTicks });
      return window.__foggyMetrics;
    };

    const refreshLayout = () => {
      if (isStageStopped) return;
      const previousIsAnchoredMobileMode = currentLayout.isAnchoredMobileMode;
      currentLayout = measurePageLayout(
        desktopCanvasElement,
        mobileCanvasElement,
        anchorElement,
        headerElement,
        chatFrameElement,
        tryAskingElement,
        dividerElement,
        closingSectionElement
      );
      clearInactiveCanvas(currentLayout);
      if (previousIsAnchoredMobileMode !== currentLayout.isAnchoredMobileMode) {
        currentSimulationState = {
          ...currentSimulationState,
          initialized: false,
          lastScrollOffsetY: currentLayout.isAnchoredMobileMode ? Math.max(0, window.scrollY) : window.scrollY,
        };
      }
      const wasIdleSubmerged = isIdleSubmerged;
      advanceAndRenderFrame(1 / 120);
      if (wasIdleSubmerged && !isIdleSubmerged && !isManualSteppingEnabled) {
        lastTimestampMs = performance.now();
        requestAnimationFrame(animationFrameLoop);
      }
    };

    const animationFrameLoop = (timestampMs) => {
      if (isManualSteppingEnabled || isStageStopped) return;
      rafTicks += 1;
      const deltaSeconds = (timestampMs - lastTimestampMs) / 1000;
      lastTimestampMs = timestampMs;
      advanceAndRenderFrame(deltaSeconds);
      if (isIdleSubmerged) return;
      requestAnimationFrame(animationFrameLoop);
    };

    const anchorHiddenAboveCtaBorder = (scrollOffsetY) => {
      const targetPose = computeTargetPose(currentLayout, scrollOffsetY, currentSimulationState.elapsedTimeSeconds);
      const hiddenCenterY = Number.isFinite(targetPose.ctaDividerViewportY)
        ? targetPose.ctaDividerViewportY - (CTA_BODY_HALF_HEIGHT_UNITS + 30) * targetPose.targetScale
        : targetPose.targetCenterY;
      const hiddenPose = {
        ...targetPose,
        targetCenterY: hiddenCenterY,
        targetRotationRadians: CTA_SWIM_OUT_START_PITCH_DEGREES * RADIANS_PER_DEGREE,
      };
      return {
        ...currentSimulationState,
        lastScrollOffsetY: scrollOffsetY,
        perimeterNodes: createInitialNodes(hiddenPose),
        goggleCenterX: hiddenPose.targetCenterX,
        goggleCenterY: hiddenCenterY,
        goggleVelocityX: 0,
        goggleVelocityY: 0,
        goggleRotationRadians: hiddenPose.targetRotationRadians,
        goggleAngularVelocity: 0,
      };
    };

    const shouldWakeForCtaSwimOut = () => {
      if (currentLayout.viewportWidth < DESKTOP_BREAKPOINT_PIXELS) return false;
      if (!Number.isFinite(currentLayout.documentCtaDividerTop)) return false;
      const ctaDividerViewportY = currentLayout.documentCtaDividerTop - window.scrollY;
      return computeCtaSwimOutProgress(ctaDividerViewportY, currentLayout.viewportHeight) > 0;
    };

    const shouldWakeForDividerPopOut = () => {
      if (!Number.isFinite(currentLayout.documentDividerTop)) return false;
      const dividerViewportY = currentLayout.documentDividerTop - window.scrollY;
      const desiredPeekY = currentLayout.headerBottom + DIVE_PEEK_OFFSET_BELOW_HEADER;
      return dividerViewportY - desiredPeekY > DIVE_END_DIVIDER_GAP;
    };

    const wakeFromSubmergedOnScroll = () => {
      if (!isIdleSubmerged || isManualSteppingEnabled || isStageStopped) return;
      const wakeForCtaSwimOut = shouldWakeForCtaSwimOut();
      if (!wakeForCtaSwimOut && !shouldWakeForDividerPopOut()) return;

      isIdleSubmerged = false;
      currentSimulationState = wakeForCtaSwimOut
        ? anchorHiddenAboveCtaBorder(window.scrollY)
        : anchorSubmergedForPopOut(window.scrollY);
      lastTimestampMs = performance.now();
      advanceAndRenderFrame(1 / 120);
      requestAnimationFrame(animationFrameLoop);
    };

    const stopStageForReducedMotion = (event) => {
      if (!event.matches) return;
      isStageStopped = true;
      document.documentElement.classList.remove('foggy-softbody-active');
      desktopContext.clearRect(0, 0, desktopCanvasElement.width, desktopCanvasElement.height);
      if (mobileContext && mobileCanvasElement) {
        mobileContext.clearRect(0, 0, mobileCanvasElement.width, mobileCanvasElement.height);
      }
    };

    window.addEventListener('scroll', wakeFromSubmergedOnScroll, { passive: true });
    window.addEventListener('resize', refreshLayout, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', refreshLayout, { passive: true });
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(refreshLayout);
    }
    const observeLayoutElements = (elements, onResize) => {
      if (typeof ResizeObserver !== 'function') return;
      const layoutResizeObserver = new ResizeObserver(onResize);
      elements.filter(Boolean).forEach((element) => layoutResizeObserver.observe(element));
    };
    observeLayoutElements([document.querySelector('.hero-grid'), chatFrameElement, dividerElement, closingSectionElement], refreshLayout);
    reducedMotionQuery.addEventListener('change', stopStageForReducedMotion);
    document.addEventListener('click', (event) => {
      const targetElement = event.target;
      if (!targetElement || !targetElement.closest || !targetElement.closest('.prompt-pill')) return;
      requestAnimationFrame(refreshLayout);
    });

    window.__foggyControl = {
      setManual(enabled) {
        isManualSteppingEnabled = Boolean(enabled);
        if (isManualSteppingEnabled || isStageStopped) return;
        lastTimestampMs = performance.now();
        requestAnimationFrame(animationFrameLoop);
      },
      step(deltaSeconds = 1 / 60) {
        return advanceAndRenderFrame(deltaSeconds);
      },
      resetPeakWobble() {
        currentSimulationState = { ...currentSimulationState, peakWobbleEnergy: 0 };
      },
      remeasure() {
        refreshLayout();
      },
    };

    requestAnimationFrame(animationFrameLoop);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeSoftBodyStage, { once: true });
  } else {
    initializeSoftBodyStage();
  }
})();

