(() => {
  'use strict';

  const PERIMETER_NODE_COUNT = 16;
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
  const EAR_SPRING_STIFFNESS = 175;
  const EAR_SPRING_DAMPING = 11;
  const ARM_SPRING_STIFFNESS = 150;
  const ARM_SPRING_DAMPING = 10;
  const BREATHING_ANGULAR_FREQUENCY = 1.9;
  const INITIAL_BLINK_TIME_SECONDS = 0.85;
  const BLINK_INTERVAL_SECONDS = 3.4;
  const BLINK_DURATION_SECONDS = 0.17;
  const DESKTOP_BREAKPOINT_PIXELS = 1024;
  const MIN_DESKTOP_GUTTER_PIXELS = 112;
  const NARROW_SQUISH_END_GAP = -48;
  const NARROW_TUCK_END_GAP = -88;
  const CONSTRAINT_SOLVER_ITERATIONS = 4;
  const HEADER_CLEARANCE_PIXELS = 2;
  const RADIANS_PER_DEGREE = Math.PI / 180;

  // Exact SVG body silhouette from site/brand/foggle-mascot-v2-c.svg
  const BODY_SILHOUETTE_SEGMENTS = [
    [[256, 84], [360, 84], [432, 146], [438, 240]],
    [[438, 240], [443, 318], [424, 380], [376, 412]],
    [[376, 412], [342, 434], [302, 442], [256, 442]],
    [[256, 442], [210, 442], [170, 434], [136, 412]],
    [[136, 412], [88, 380], [69, 318], [74, 240]],
    [[74, 240], [80, 146], [152, 84], [256, 84]],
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
      const sampledPoint = interpolateSampleAtDistance(cumulativeSamples, matchIndex, targetDistance);
      return {
        x: sampledPoint.x - MASCOT_BODY_CENTER_X,
        y: sampledPoint.y - MASCOT_BODY_CENTER_Y,
      };
    });
  };

  const interpolateSampleAtDistance = (samples, matchIndex, targetDistance) => {
    if (matchIndex <= 0) return samples[0];
    const previousSample = samples[matchIndex - 1];
    const currentSample = samples[matchIndex];
    const segmentSpan = Math.max(1e-5, currentSample.distance - previousSample.distance);
    const fraction = (targetDistance - previousSample.distance) / segmentSpan;
    return {
      x: linearInterpolate(previousSample.x, currentSample.x, fraction),
      y: linearInterpolate(previousSample.y, currentSample.y, fraction),
    };
  };

  const computePolygonArea = (points) => {
    const signedDoubleArea = points.reduce((total, currentPoint, index) => {
      const nextPoint = points[(index + 1) % points.length];
      return total + (currentPoint.x * nextPoint.y - nextPoint.x * currentPoint.y);
    }, 0);
    return Math.abs(signedDoubleArea) * 0.5;
  };

  const REST_PERIMETER_NODES = sampleRestPerimeterNodes();
  const REST_POLYGON_AREA = computePolygonArea(REST_PERIMETER_NODES);
  const REST_NEIGHBOR_DISTANCES = REST_PERIMETER_NODES.map((point, index) => {
    const nextPoint = REST_PERIMETER_NODES[(index + 1) % PERIMETER_NODE_COUNT];
    return Math.hypot(nextPoint.x - point.x, nextPoint.y - point.y);
  });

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
      if (elapsedTimeSeconds < blinkState.nextBlinkAtSeconds) return blinkState;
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

  const buildPoseResult = (overrides, sharedGeometry) => ({
    phase: 'rest',
    targetCenterX: sharedGeometry.restCenterX,
    targetCenterY: sharedGeometry.restCenterY,
    targetRotationRadians: -8 * RADIANS_PER_DEGREE,
    targetScale: sharedGeometry.baseScale,
    breathingScaleX: sharedGeometry.breathingScaleX,
    breathingScaleY: sharedGeometry.breathingScaleY,
    squishFactor: 0,
    wrapFactor: 0,
    peekFactor: 0,
    tuckOpacity: 1,
    eyeTargetX: 0,
    eyeTargetY: 0,
    frameTop: sharedGeometry.frameTop,
    frameBottom: sharedGeometry.frameBottom,
    frameRight: sharedGeometry.frameRight,
    frameLeft: sharedGeometry.frameLeft,
    tryAskingTop: sharedGeometry.tryAskingTop,
    headerBottom: sharedGeometry.headerBottom,
    headerGap: sharedGeometry.headerGap,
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

    if (headerGap > NARROW_SQUISH_END_GAP) {
      const squishFactor = smoothStep(0, NARROW_SQUISH_END_GAP, headerGap);
      const blendedCenterY = linearInterpolate(sharedGeometry.restCenterY, corridorMidY, squishFactor);
      return buildPoseResult(
        {
          phase: 'squish',
          squishFactor,
          targetCenterY: Math.max(headerFloorY + 18 * baseScale, blendedCenterY),
          targetRotationRadians: linearInterpolate(-3, 2, squishFactor) * RADIANS_PER_DEGREE,
          eyeTargetY: -12 * (1 - squishFactor),
        },
        sharedGeometry
      );
    }

    const tuckProgress = smoothStep(NARROW_SQUISH_END_GAP, NARROW_TUCK_END_GAP, headerGap);
    const promptFade = clampNumber((rimFloorY - headerFloorY - 14 * baseScale) / (28 * baseScale), 0, 1);
    return buildPoseResult(
      {
        phase: 'tuck',
        squishFactor: 1,
        targetCenterY: Math.max(headerFloorY + 18 * baseScale, corridorMidY),
        targetRotationRadians: 2 * RADIANS_PER_DEGREE,
        tuckOpacity: Math.min(1 - tuckProgress, promptFade),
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
      const availableHeight = Math.max(54, sharedGeometry.frameTop + 26 - headerFloorY);
      return buildPoseResult(
        {
          phase: 'squish',
          squishFactor,
          targetCenterX: sharedGeometry.restCenterX + squishFactor * 24,
          targetCenterY: headerFloorY + availableHeight * 0.52,
          targetRotationRadians: linearInterpolate(-3, 5, squishFactor) * RADIANS_PER_DEGREE,
          eyeTargetX: squishFactor * 8,
          eyeTargetY: linearInterpolate(-18, -4, squishFactor),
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
      sharedGeometry.headerBottom + 118 + Math.sin(elapsedTimeSeconds * BREATHING_ANGULAR_FREQUENCY) * 2.2;
    const bottomFadeOpacity =
      sharedGeometry.frameBottom < sharedGeometry.headerBottom + 160
        ? clampNumber((sharedGeometry.frameBottom - (sharedGeometry.headerBottom + 30)) / 130, 0, 1)
        : 1;

    return buildPoseResult(
      {
        phase: 'peek',
        peekFactor: 1,
        targetScale: peekScale,
        targetCenterX: safePeekCenterX,
        targetCenterY: Math.min(desiredPeekY, sharedGeometry.frameBottom - 90),
        targetRotationRadians: -11 * RADIANS_PER_DEGREE,
        tuckOpacity: bottomFadeOpacity,
        eyeTargetX: -17,
        eyeTargetY: 2,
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
      hasDesktopGutter,
      canvasOriginX,
      canvasOriginY,
      restCenterX,
      restCenterY,
      breathingScaleX: 1 + breathingWave * 0.016,
      breathingScaleY: 1 - breathingWave * 0.018,
    };

    if (headerGap > 56) {
      return buildPoseResult(
        {
          phase: 'rest',
          targetCenterY: restCenterY + breathingWave * 1.2,
        },
        sharedGeometry
      );
    }

    if (headerGap > 0) {
      const anticipationProgress = smoothStep(56, 0, headerGap);
      return buildPoseResult(
        {
          phase: 'anticipate',
          eyeTargetX: 3 * anticipationProgress,
          eyeTargetY: -22 * anticipationProgress,
          targetRotationRadians: linearInterpolate(-8, -3, anticipationProgress) * RADIANS_PER_DEGREE,
        },
        sharedGeometry
      );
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
    const expandedTop = bounds.frameTop - margin;
    const expandedRight = bounds.frameRight + margin;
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

    if (targetPose.phase === 'pop' || targetPose.phase === 'peek') {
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

  const solvePerimeterConstraints = (initialNodes, targetPose, layout) => {
    const targetArea = REST_POLYGON_AREA * targetPose.targetScale * targetPose.targetScale;
    const headerFloorY = targetPose.headerBottom + HEADER_CLEARANCE_PIXELS;

    return Array.from({ length: CONSTRAINT_SOLVER_ITERATIONS }).reduce((currentNodes) => {
      const afterCohesion = enforceNeighborCohesion(currentNodes, targetPose.targetScale);
      const afterArea = enforceAreaConservation(afterCohesion, targetArea);
      const afterHeader = afterArea.map((node) => clampNodeBelowHeader(node, headerFloorY));
      const afterPhase = afterHeader.map((node) => clampNodeForPhaseContact(node, targetPose, layout));
      return afterPhase.map((node) =>
        node.y < headerFloorY ? { ...node, y: headerFloorY } : node
      );
    }, initialNodes);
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
    tuckOpacity: 1,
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

    const restHeight = MASCOT_BODY_REST_HEIGHT * targetPose.targetScale;
    const measuredSqueeze = clampNumber((1 - (bodyBounds.maximumY - bodyBounds.minimumY) / restHeight) * 2.15, 0, 1);
    const nextSqueezeAmount = linearInterpolate(
      baseState.squeezeAmount,
      Math.max(measuredSqueeze, targetPose.squishFactor * 0.85),
      clampNumber(deltaSeconds * 14, 0, 1)
    );

    const headerFloorY = targetPose.headerBottom + HEADER_CLEARANCE_PIXELS;
    const targetGoggleScale = targetPose.targetScale * (1 - nextSqueezeAmount * 0.06);
    const goggleOffsetY = (-52 + nextSqueezeAmount * 28) * targetPose.targetScale;
    const targetGoggleX = bodyBounds.bodyCenterX - Math.sin(targetPose.targetRotationRadians) * goggleOffsetY;
    const targetGoggleY = Math.max(
      headerFloorY + 84 * targetGoggleScale + 2,
      bodyBounds.bodyCenterY + Math.cos(targetPose.targetRotationRadians) * goggleOffsetY
    );
    const targetGoggleRotation =
      targetPose.targetRotationRadians + clampNumber(normalizedVelocity * 0.14, -0.22, 0.22);

    const goggleXSpring = stepDampedSpring(
      baseState.goggleCenterX,
      baseState.goggleVelocityX,
      targetGoggleX,
      GOGGLE_SPRING_STIFFNESS,
      GOGGLE_SPRING_DAMPING,
      deltaSeconds
    );
    const goggleYSpring = stepDampedSpring(
      baseState.goggleCenterY,
      baseState.goggleVelocityY,
      targetGoggleY,
      GOGGLE_SPRING_STIFFNESS,
      GOGGLE_SPRING_DAMPING,
      deltaSeconds
    );
    const goggleRotationSpring = stepDampedSpring(
      baseState.goggleRotationRadians,
      baseState.goggleAngularVelocity,
      targetGoggleRotation,
      GOGGLE_ROTATION_STIFFNESS,
      GOGGLE_ROTATION_DAMPING,
      deltaSeconds
    );
    const nextGoggleScale = linearInterpolate(
      baseState.goggleUniformScale,
      targetGoggleScale,
      clampNumber(deltaSeconds * 16, 0, 1)
    );

    const goggleHalfHeight = 86 * nextGoggleScale;
    const clampedGoggleY = Math.max(headerFloorY + goggleHalfHeight, goggleYSpring.value);
    const isPeekPhase = targetPose.phase === 'peek' || targetPose.phase === 'pop';
    const minimumPeekGoggleX = targetPose.frameRight + 8 + 168 * nextGoggleScale;
    const clampedGoggleX = isPeekPhase ? Math.max(minimumPeekGoggleX, goggleXSpring.value) : goggleXSpring.value;

    const anticipationBonus = targetPose.phase === 'anticipate' ? 1 : 0;
    const wrapArmBonus = targetPose.phase === 'wrap' ? -0.55 : 0;
    const earVelocityImpulse = clampNumber(normalizedVelocity * 0.35, -0.45, 0.45);
    const armVelocityImpulse = clampNumber(normalizedVelocity * 0.5, -0.6, 0.6);

    const leftEarSpring = stepDampedSpring(
      baseState.leftEarAngleRadians,
      baseState.leftEarAngularVelocity,
      -0.31 - nextSqueezeAmount * 0.85 - anticipationBonus * 0.22 + earVelocityImpulse,
      EAR_SPRING_STIFFNESS,
      EAR_SPRING_DAMPING,
      deltaSeconds
    );
    const rightEarSpring = stepDampedSpring(
      baseState.rightEarAngleRadians,
      baseState.rightEarAngularVelocity,
      0.28 + nextSqueezeAmount * 0.85 + anticipationBonus * 0.22 + earVelocityImpulse,
      EAR_SPRING_STIFFNESS,
      EAR_SPRING_DAMPING,
      deltaSeconds
    );
    const leftArmSpring = stepDampedSpring(
      baseState.leftArmAngleRadians,
      baseState.leftArmAngularVelocity,
      0.56 - nextSqueezeAmount * 0.55 - anticipationBonus * 0.35 + armVelocityImpulse,
      ARM_SPRING_STIFFNESS,
      ARM_SPRING_DAMPING,
      deltaSeconds
    );
    const rightArmSpring = stepDampedSpring(
      baseState.rightArmAngleRadians,
      baseState.rightArmAngularVelocity,
      0.42 + nextSqueezeAmount * 0.48 + wrapArmBonus + armVelocityImpulse,
      ARM_SPRING_STIFFNESS,
      ARM_SPRING_DAMPING,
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
      tuckOpacity: linearInterpolate(baseState.tuckOpacity, targetPose.tuckOpacity, clampNumber(deltaSeconds * 16, 0, 1)),
      perimeterNodes: solvedNodes,
      goggleCenterX: clampedGoggleX,
      goggleCenterY: clampedGoggleY,
      goggleVelocityX: goggleXSpring.velocity,
      goggleVelocityY: goggleYSpring.velocity,
      goggleRotationRadians: goggleRotationSpring.value,
      goggleAngularVelocity: goggleRotationSpring.velocity,
      goggleUniformScale: nextGoggleScale,
      pupilOffsetX: linearInterpolate(baseState.pupilOffsetX, targetPose.eyeTargetX, clampNumber(deltaSeconds * 14, 0, 1)),
      pupilOffsetY: linearInterpolate(baseState.pupilOffsetY, targetPose.eyeTargetY, clampNumber(deltaSeconds * 14, 0, 1)),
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

  const traceClosedCatmullRomPath = (canvasContext, perimeterNodes) => {
    canvasContext.beginPath();
    const nodeCount = perimeterNodes.length;
    perimeterNodes.forEach((pointOne, index) => {
      const pointZero = perimeterNodes[(index + nodeCount - 1) % nodeCount];
      const pointTwo = perimeterNodes[(index + 1) % nodeCount];
      const pointThree = perimeterNodes[(index + 2) % nodeCount];
      if (index === 0) canvasContext.moveTo(pointOne.x, pointOne.y);
      const controlOneX = pointOne.x + (pointTwo.x - pointZero.x) / 6;
      const controlOneY = pointOne.y + (pointTwo.y - pointZero.y) / 6;
      const controlTwoX = pointTwo.x - (pointThree.x - pointOne.x) / 6;
      const controlTwoY = pointTwo.y - (pointThree.y - pointOne.y) / 6;
      canvasContext.bezierCurveTo(controlOneX, controlOneY, controlTwoX, controlTwoY, pointTwo.x, pointTwo.y);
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

  const drawSpringLimb = (canvasContext, anchorX, anchorY, radiusX, radiusY, angleRadians, targetScale, headerFloorY) => {
    const clampedY = Math.max(headerFloorY + Math.min(radiusX, radiusY) + 1, anchorY);
    canvasContext.save();
    canvasContext.translate(anchorX, clampedY);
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

  const traceMouthCurve = (canvasContext, phase, squeezeAmount, mouthY, headerGap) => {
    if (phase === 'anticipate') {
      const anticipationProgress = smoothStep(56, 0, headerGap);
      const halfWidth = linearInterpolate(34, 18, anticipationProgress);
      const smileDepth = linearInterpolate(28, 12, anticipationProgress);
      canvasContext.moveTo(-halfWidth, mouthY);
      canvasContext.bezierCurveTo(-halfWidth * 0.72, mouthY + smileDepth, -halfWidth * 0.35, mouthY + smileDepth, 0, mouthY + smileDepth);
      canvasContext.bezierCurveTo(halfWidth * 0.35, mouthY + smileDepth, halfWidth * 0.72, mouthY + smileDepth, halfWidth, mouthY);
      return;
    }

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

    if (phase === 'peek' || phase === 'pop') {
      canvasContext.moveTo(-30, mouthY + 2);
      canvasContext.bezierCurveTo(-18, mouthY + 22, 8, mouthY + 24, 34, mouthY - 4);
      return;
    }

    canvasContext.moveTo(-34, mouthY);
    canvasContext.bezierCurveTo(-25, mouthY + 19, -12, mouthY + 28, 0, mouthY + 28);
    canvasContext.bezierCurveTo(12, mouthY + 28, 25, mouthY + 19, 34, mouthY);
  };

  const drawBlushAndMouth = (canvasContext, simulationState, targetPose) => {
    const squeezeAmount = simulationState.squeezeAmount;
    const headerGap = targetPose.headerGap;

    canvasContext.save();
    traceClosedCatmullRomPath(canvasContext, simulationState.perimeterNodes);
    canvasContext.clip();
    canvasContext.translate(simulationState.goggleCenterX, simulationState.goggleCenterY);
    canvasContext.rotate(simulationState.goggleRotationRadians);
    canvasContext.scale(simulationState.goggleUniformScale, simulationState.goggleUniformScale);

    const cheekY = linearInterpolate(118, 96, squeezeAmount);
    const cheekRadiusX = linearInterpolate(27, 33, squeezeAmount);
    const cheekOpacity = linearInterpolate(0.62, 0.88, squeezeAmount);
    canvasContext.fillStyle = `rgba(255,179,193,${cheekOpacity.toFixed(3)})`;
    canvasContext.beginPath();
    canvasContext.ellipse(-114, cheekY, cheekRadiusX, 14, 0, 0, Math.PI * 2);
    canvasContext.ellipse(114, cheekY, cheekRadiusX, 14, 0, 0, Math.PI * 2);
    canvasContext.fill();

    const mouthY = linearInterpolate(110, 92, squeezeAmount);
    canvasContext.beginPath();
    traceMouthCurve(canvasContext, targetPose.phase, squeezeAmount, mouthY, headerGap);
    canvasContext.lineWidth = 9;
    canvasContext.lineCap = 'round';
    canvasContext.strokeStyle = '#232a3a';
    canvasContext.stroke();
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

  const drawGoggleLens = (canvasContext, lensOffsetX, lensOffsetY, isLeftLens, simulationState) => {
    const squeezeAmount = simulationState.squeezeAmount;
    const blinkAmount = simulationState.blinkState.blinkAmount;
    const pupilOffsetX = simulationState.pupilOffsetX;
    const pupilOffsetY = simulationState.pupilOffsetY;

    canvasContext.save();
    canvasContext.translate(lensOffsetX, lensOffsetY);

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

    const pupilVisibility = clampNumber(1 - squeezeAmount * 1.15, 0, 1);
    if (pupilVisibility > 0.01) {
      canvasContext.save();
      canvasContext.translate(pupilOffsetX, 7 + pupilOffsetY);
      canvasContext.scale(1, linearInterpolate(1, 0.35, squeezeAmount));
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
    }

    const eyelidCloseAmount = Math.max(blinkAmount, squeezeAmount * 0.92);
    if (eyelidCloseAmount > 0.01) {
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
    }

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

    canvasContext.restore();
  };

  const drawRigidGoggles = (canvasContext, simulationState) => {
    canvasContext.save();
    canvasContext.translate(simulationState.goggleCenterX, simulationState.goggleCenterY);
    canvasContext.rotate(simulationState.goggleRotationRadians);
    canvasContext.scale(simulationState.goggleUniformScale, simulationState.goggleUniformScale);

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

    drawGoggleLens(canvasContext, -86, 0, true, simulationState);
    drawGoggleLens(canvasContext, 86, 0, false, simulationState);
    canvasContext.restore();
  };

  const renderSoftBodyFrame = (canvasContext, layout, simulationStep) => {
    const renderStartMs = performance.now();
    const { state: simulationState, targetPose, bodyBounds } = simulationStep;

    canvasContext.setTransform(layout.devicePixelRatio, 0, 0, layout.devicePixelRatio, 0, 0);
    canvasContext.clearRect(0, 0, layout.canvasWidth, layout.canvasHeight);

    if (simulationState.tuckOpacity <= 0.01) {
      return {
        lastFrameMilliseconds: performance.now() - renderStartMs,
        goggleDiameter: 168 * simulationState.goggleUniformScale,
      };
    }

    canvasContext.save();
    canvasContext.globalAlpha = simulationState.tuckOpacity;

    const targetScale = targetPose.targetScale;
    const headerFloorY = targetPose.headerBottom + HEADER_CLEARANCE_PIXELS;
    const perimeterNodes = simulationState.perimeterNodes;
    const squeezeAmount = simulationState.squeezeAmount;

    drawOuterHoverGlow(canvasContext, bodyBounds, targetScale);
    drawRimContactShadow(canvasContext, targetPose, bodyBounds, squeezeAmount);

    const leftEarNode = perimeterNodes[15];
    const rightEarNode = perimeterNodes[1];
    const leftArmNode = perimeterNodes[12];
    const rightArmNode = perimeterNodes[4];

    drawSpringLimb(
      canvasContext,
      leftEarNode.x - (4 + squeezeAmount * 34) * targetScale,
      leftEarNode.y - (6 - squeezeAmount * 10) * targetScale,
      17 * targetScale,
      24 * targetScale,
      simulationState.leftEarAngleRadians,
      targetScale,
      headerFloorY
    );
    drawSpringLimb(
      canvasContext,
      rightEarNode.x + (4 + squeezeAmount * 34) * targetScale,
      rightEarNode.y - (6 - squeezeAmount * 10) * targetScale,
      17 * targetScale,
      24 * targetScale,
      simulationState.rightEarAngleRadians,
      targetScale,
      headerFloorY
    );
    drawSpringLimb(
      canvasContext,
      leftArmNode.x - 10 * targetScale,
      leftArmNode.y - 8 * targetScale,
      24 * targetScale,
      46 * targetScale,
      simulationState.leftArmAngleRadians,
      targetScale,
      headerFloorY
    );
    drawSpringLimb(
      canvasContext,
      rightArmNode.x + 12 * targetScale,
      rightArmNode.y + 8 * targetScale,
      42 * targetScale,
      23 * targetScale,
      simulationState.rightArmAngleRadians,
      targetScale,
      headerFloorY
    );

    drawShadedBodyContour(canvasContext, simulationState, bodyBounds, targetScale);
    drawBlushAndMouth(canvasContext, simulationState, targetPose);
    drawRigidGoggles(canvasContext, simulationState);

    canvasContext.restore();

    return {
      lastFrameMilliseconds: performance.now() - renderStartMs,
      goggleDiameter: 168 * simulationState.goggleUniformScale,
    };
  };

  const publishLiveMetrics = (simulationStep, renderStats) => {
    const { state: simulationState, targetPose, bodyBounds } = simulationStep;
    const originX = targetPose.canvasOriginX;
    const originY = targetPose.canvasOriginY;
    const roundedDiameter = Number(renderStats.goggleDiameter.toFixed(2));
    window.__foggyMetrics = {
      approach: 'softbody-canvas',
      phase: simulationState.phase,
      squeeze: Number(simulationState.squeezeAmount.toFixed(3)),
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
      tuckAlpha: Number(simulationState.tuckOpacity.toFixed(3)),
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
    tryAskingElement
  ) => {
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const devicePixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const isAnchoredMobileMode = viewportWidth < DESKTOP_BREAKPOINT_PIXELS && mobileCanvasElement !== null;
    const activeCanvasElement = isAnchoredMobileMode ? mobileCanvasElement : desktopCanvasElement;
    const activeCanvasRect = activeCanvasElement.getBoundingClientRect();
    const canvasWidth = isAnchoredMobileMode ? Math.max(1, Math.round(activeCanvasRect.width)) : viewportWidth;
    const canvasHeight = isAnchoredMobileMode ? Math.max(1, Math.round(activeCanvasRect.height)) : viewportHeight;

    activeCanvasElement.width = Math.round(canvasWidth * devicePixelRatio);
    activeCanvasElement.height = Math.round(canvasHeight * devicePixelRatio);

    const scrollOffsetY = window.scrollY;
    const headerRect = headerElement.getBoundingClientRect();
    const anchorRect = anchorElement.getBoundingClientRect();
    const chatFrameRect = chatFrameElement.getBoundingClientRect();
    const tryAskingRect = tryAskingElement ? tryAskingElement.getBoundingClientRect() : null;
    const computedRadius = parseFloat(getComputedStyle(chatFrameElement).borderTopRightRadius) || 20;

    return {
      viewportWidth,
      viewportHeight,
      devicePixelRatio,
      isAnchoredMobileMode,
      canvasWidth,
      canvasHeight,
      documentCanvasLeft: isAnchoredMobileMode ? activeCanvasRect.left : 0,
      documentCanvasTop: isAnchoredMobileMode ? activeCanvasRect.top + scrollOffsetY : 0,
      headerBottom: Math.round(headerRect.bottom),
      documentAnchorLeft: anchorRect.left,
      documentAnchorTop: anchorRect.top + scrollOffsetY,
      anchorSize: anchorRect.width || 168,
      documentFrameLeft: chatFrameRect.left,
      documentFrameTop: chatFrameRect.top + scrollOffsetY,
      documentFrameRight: chatFrameRect.right,
      documentFrameBottom: chatFrameRect.bottom + scrollOffsetY,
      documentTryAskingTop: tryAskingRect ? tryAskingRect.top + scrollOffsetY : chatFrameRect.top + scrollOffsetY + 24,
      frameRadius: computedRadius,
      rightGutter: viewportWidth - chatFrameRect.right,
    };
  };

  const initializeSoftBodyStage = () => {
    const desktopCanvasElement = document.getElementById('foggy-stage-canvas');
    const mobileCanvasElement = document.getElementById('foggy-mobile-canvas');
    const anchorElement = document.querySelector('.hero-mascot');
    const headerElement = document.querySelector('.site-header');
    const chatFrameElement = document.querySelector('.chat-frame');
    const tryAskingElement = document.querySelector('.try-asking-label');
    if (!desktopCanvasElement || !anchorElement || !headerElement || !chatFrameElement) return;

    const desktopCanvasContext = desktopCanvasElement.getContext('2d', { alpha: true });
    if (!desktopCanvasContext) return;
    const mobileCanvasContext = mobileCanvasElement ? mobileCanvasElement.getContext('2d', { alpha: true }) : null;

    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reducedMotionQuery.matches) return;

    let cachedLayout = measurePageLayout(
      desktopCanvasElement,
      mobileCanvasElement,
      anchorElement,
      headerElement,
      chatFrameElement,
      tryAskingElement
    );
    let currentSimulationState = createInitialSimulationState(window.scrollY);
    let isManualSteppingEnabled = false;
    let isStageStopped = false;
    let lastTimestampMs = performance.now();

    const getActiveCanvasContext = (layout) =>
      layout.isAnchoredMobileMode && mobileCanvasContext ? mobileCanvasContext : desktopCanvasContext;

    const clearInactiveCanvas = (layout) => {
      if (layout.isAnchoredMobileMode) {
        desktopCanvasContext.clearRect(0, 0, desktopCanvasElement.width, desktopCanvasElement.height);
        return;
      }
      if (!mobileCanvasElement || !mobileCanvasContext) return;
      mobileCanvasContext.clearRect(0, 0, mobileCanvasElement.width, mobileCanvasElement.height);
    };

    const advanceAndRenderFrame = (deltaSeconds) => {
      const scrollOffsetY = window.scrollY;
      const simulationStep = stepSimulationState(currentSimulationState, cachedLayout, scrollOffsetY, deltaSeconds);
      currentSimulationState = simulationStep.state;
      const activeCanvasContext = getActiveCanvasContext(cachedLayout);
      const renderStats = renderSoftBodyFrame(activeCanvasContext, cachedLayout, simulationStep);
      publishLiveMetrics(simulationStep, renderStats);
      return window.__foggyMetrics;
    };

    const refreshLayout = () => {
      const previousMobileMode = cachedLayout.isAnchoredMobileMode;
      cachedLayout = measurePageLayout(
        desktopCanvasElement,
        mobileCanvasElement,
        anchorElement,
        headerElement,
        chatFrameElement,
        tryAskingElement
      );
      clearInactiveCanvas(cachedLayout);
      if (previousMobileMode !== cachedLayout.isAnchoredMobileMode) {
        currentSimulationState = createInitialSimulationState(window.scrollY);
      }
    };

    const animationFrameLoop = (timestampMs) => {
      if (isManualSteppingEnabled || isStageStopped) return;
      const deltaSeconds = clampNumber((timestampMs - lastTimestampMs) / 1000, 1 / 240, 1 / 30);
      lastTimestampMs = timestampMs;
      advanceAndRenderFrame(deltaSeconds);
      requestAnimationFrame(animationFrameLoop);
    };

    const stopStageForReducedMotion = (event) => {
      if (!event.matches) return;
      isStageStopped = true;
      document.documentElement.classList.remove('foggy-softbody-active');
      desktopCanvasContext.clearRect(0, 0, desktopCanvasElement.width, desktopCanvasElement.height);
      if (!mobileCanvasElement || !mobileCanvasContext) return;
      mobileCanvasContext.clearRect(0, 0, mobileCanvasElement.width, mobileCanvasElement.height);
    };

    advanceAndRenderFrame(1 / 60);
    document.documentElement.classList.add('foggy-softbody-active');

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
    observeLayoutElements([document.querySelector('.hero-grid'), chatFrameElement], refreshLayout);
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
