import { useCallback, useEffect, useMemo, useState } from 'react';

export interface PanelSizes {
  leftWidth: number;
  rightWidth: number;
  timelineHeight: number;
}

export interface PanelBounds {
  minLeft: number;
  maxLeft: number;
  defaultLeft: number;
  minRight: number;
  maxRight: number;
  defaultRight: number;
  minCenter: number;
  minTimeline: number;
  maxTimeline: number;
  defaultTimeline: number;
  minStageHeight: number;
  usableWidth: number;
  usableHeight: number;
}

const STORAGE_KEY = 'captify_panel_sizes_v1';
const NAV_RAIL_WIDTH = 74;
const VERTICAL_HANDLES_WIDTH = 12; // two 6px resize handles
const TOP_HEADER_HEIGHT = 56;
const HORIZONTAL_HANDLE_HEIGHT = 6;

export function getResponsiveDefaults(
  viewportWidth: number,
  viewportHeight: number,
  hasNavRail: boolean
): PanelBounds {
  const navOverhead = hasNavRail ? NAV_RAIL_WIDTH : 0;
  const usableWidth = Math.max(
    460,
    viewportWidth - navOverhead - VERTICAL_HANDLES_WIDTH
  );
  const usableHeight = Math.max(
    300,
    viewportHeight - TOP_HEADER_HEIGHT - HORIZONTAL_HANDLE_HEIGHT
  );

  let minLeft: number;
  let minRight: number;
  let minCenter: number;
  let defaultLeft: number;
  let defaultRight: number;

  if (viewportWidth >= 1360) {
    minLeft = 240;
    minRight = 250;
    minCenter = 380;
    defaultLeft = 320;
    defaultRight = 320;
  } else if (viewportWidth >= 1080) {
    minLeft = 220;
    minRight = 230;
    minCenter = 320;
    defaultLeft = 285;
    defaultRight = 285;
  } else if (viewportWidth >= 820) {
    minLeft = 195;
    minRight = 205;
    minCenter = 250;
    defaultLeft = 235;
    defaultRight = 240;
  } else {
    const scale = Math.min(1, usableWidth / 660);
    minLeft = Math.max(150, Math.floor(195 * scale));
    minRight = Math.max(160, Math.floor(205 * scale));
    minCenter = Math.max(180, usableWidth - minLeft - minRight);
    defaultLeft = Math.max(minLeft, Math.floor(usableWidth * 0.28));
    defaultRight = Math.max(minRight, Math.floor(usableWidth * 0.29));
  }

  // Guarantee defaults never violate available width
  const maxDefaultSideSum = Math.max(minLeft + minRight, usableWidth - minCenter);
  if (defaultLeft + defaultRight > maxDefaultSideSum) {
    const ratio = maxDefaultSideSum / (defaultLeft + defaultRight || 1);
    defaultLeft = Math.max(minLeft, Math.floor(defaultLeft * ratio));
    defaultRight = Math.max(
      minRight,
      Math.min(defaultRight, maxDefaultSideSum - defaultLeft)
    );
  }

  let minTimeline: number;
  let minStageHeight: number;
  let defaultTimeline: number;

  if (viewportHeight >= 820) {
    minTimeline = 165;
    minStageHeight = 280;
    defaultTimeline = 240;
  } else if (viewportHeight >= 660) {
    minTimeline = 152;
    minStageHeight = 220;
    defaultTimeline = 210;
  } else {
    minTimeline = Math.max(132, Math.floor(usableHeight * 0.26));
    minStageHeight = Math.max(160, Math.floor(usableHeight * 0.36));
    defaultTimeline = Math.max(
      minTimeline,
      Math.min(200, usableHeight - minStageHeight)
    );
  }

  const maxTimeline = Math.max(
    minTimeline,
    Math.min(Math.floor(usableHeight * 0.56), usableHeight - minStageHeight)
  );
  defaultTimeline = Math.max(minTimeline, Math.min(maxTimeline, defaultTimeline));

  const maxLeftCap = Math.max(minLeft, Math.floor(usableWidth * 0.45));
  const maxRightCap = Math.max(minRight, Math.floor(usableWidth * 0.45));

  return {
    minLeft,
    maxLeft: Math.min(maxLeftCap, Math.max(minLeft, usableWidth - minCenter - minRight)),
    defaultLeft,
    minRight,
    maxRight: Math.min(maxRightCap, Math.max(minRight, usableWidth - minCenter - minLeft)),
    defaultRight,
    minCenter,
    minTimeline,
    maxTimeline,
    defaultTimeline,
    minStageHeight,
    usableWidth,
    usableHeight,
  };
}

export function clampPanelSizes(
  raw: PanelSizes,
  viewportWidth: number,
  viewportHeight: number,
  hasNavRail: boolean
): { sizes: PanelSizes; bounds: PanelBounds } {
  const base = getResponsiveDefaults(viewportWidth, viewportHeight, hasNavRail);

  const absMaxLeft = Math.max(base.minLeft, Math.floor(base.usableWidth * 0.45));
  const absMaxRight = Math.max(base.minRight, Math.floor(base.usableWidth * 0.45));

  let leftWidth = Math.round(
    Math.max(base.minLeft, Math.min(absMaxLeft, raw.leftWidth))
  );
  let rightWidth = Math.round(
    Math.max(base.minRight, Math.min(absMaxRight, raw.rightWidth))
  );

  // If left + right squeeze center below minCenter, shrink excess slack proportionally
  const allowedSideBudget = Math.max(
    base.minLeft + base.minRight,
    base.usableWidth - base.minCenter
  );
  if (leftWidth + rightWidth > allowedSideBudget) {
    const excess = leftWidth + rightWidth - allowedSideBudget;
    const leftSlack = Math.max(0, leftWidth - base.minLeft);
    const rightSlack = Math.max(0, rightWidth - base.minRight);
    const totalSlack = leftSlack + rightSlack;

    if (totalSlack > 0) {
      const leftDrop = Math.min(
        leftSlack,
        Math.round((leftSlack / totalSlack) * excess)
      );
      leftWidth -= leftDrop;
      const remainingExcess = excess - leftDrop;
      rightWidth = Math.max(base.minRight, rightWidth - remainingExcess);
    } else {
      leftWidth = base.minLeft;
      rightWidth = base.minRight;
    }
  }

  const timelineHeight = Math.round(
    Math.max(base.minTimeline, Math.min(base.maxTimeline, raw.timelineHeight))
  );

  // Coupled interactive max limits given the opposite panel's clamped width
  const coupledMaxLeft = Math.max(
    base.minLeft,
    Math.min(absMaxLeft, base.usableWidth - base.minCenter - rightWidth)
  );
  const coupledMaxRight = Math.max(
    base.minRight,
    Math.min(absMaxRight, base.usableWidth - base.minCenter - leftWidth)
  );

  return {
    sizes: {
      leftWidth,
      rightWidth,
      timelineHeight,
    },
    bounds: {
      ...base,
      maxLeft: coupledMaxLeft,
      maxRight: coupledMaxRight,
    },
  };
}

function readStoredPanelSizes(fallback: PanelBounds): PanelSizes {
  if (typeof window === 'undefined') {
    return {
      leftWidth: fallback.defaultLeft,
      rightWidth: fallback.defaultRight,
      timelineHeight: fallback.defaultTimeline,
    };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        leftWidth: fallback.defaultLeft,
        rightWidth: fallback.defaultRight,
        timelineHeight: fallback.defaultTimeline,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PanelSizes>;
    return {
      leftWidth:
        typeof parsed.leftWidth === 'number' && Number.isFinite(parsed.leftWidth)
          ? parsed.leftWidth
          : fallback.defaultLeft,
      rightWidth:
        typeof parsed.rightWidth === 'number' && Number.isFinite(parsed.rightWidth)
          ? parsed.rightWidth
          : fallback.defaultRight,
      timelineHeight:
        typeof parsed.timelineHeight === 'number' &&
        Number.isFinite(parsed.timelineHeight)
          ? parsed.timelineHeight
          : fallback.defaultTimeline,
    };
  } catch {
    return {
      leftWidth: fallback.defaultLeft,
      rightWidth: fallback.defaultRight,
      timelineHeight: fallback.defaultTimeline,
    };
  }
}

export function useResizablePanels(hasNavRail: boolean) {
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1440,
    height: typeof window !== 'undefined' ? window.innerHeight : 900,
  }));

  useEffect(() => {
    const handleResize = () => {
      setViewport({
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const [rawSizes, setRawSizes] = useState<PanelSizes>(() => {
    const initialW = typeof window !== 'undefined' ? window.innerWidth : 1440;
    const initialH = typeof window !== 'undefined' ? window.innerHeight : 900;
    const base = getResponsiveDefaults(initialW, initialH, hasNavRail);
    return readStoredPanelSizes(base);
  });

  const { sizes, bounds } = useMemo(
    () => clampPanelSizes(rawSizes, viewport.width, viewport.height, hasNavRail),
    [rawSizes, viewport.width, viewport.height, hasNavRail]
  );

  // Persist user's clamped preferences
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sizes));
    } catch {
      // ignore storage errors
    }
  }, [sizes]);

  const updateLeftWidth = useCallback(
    (nextWidth: number) => {
      setRawSizes((prev) => {
        const clamped = Math.round(
          Math.max(bounds.minLeft, Math.min(bounds.maxLeft, nextWidth))
        );
        return { ...prev, leftWidth: clamped };
      });
    },
    [bounds.minLeft, bounds.maxLeft]
  );

  const updateRightWidth = useCallback(
    (nextWidth: number) => {
      setRawSizes((prev) => {
        const clamped = Math.round(
          Math.max(bounds.minRight, Math.min(bounds.maxRight, nextWidth))
        );
        return { ...prev, rightWidth: clamped };
      });
    },
    [bounds.minRight, bounds.maxRight]
  );

  const updateTimelineHeight = useCallback(
    (nextHeight: number) => {
      setRawSizes((prev) => {
        const clamped = Math.round(
          Math.max(bounds.minTimeline, Math.min(bounds.maxTimeline, nextHeight))
        );
        return { ...prev, timelineHeight: clamped };
      });
    },
    [bounds.minTimeline, bounds.maxTimeline]
  );

  const resetLeftWidth = useCallback(() => {
    setRawSizes((prev) => ({
      ...prev,
      leftWidth: Math.min(bounds.maxLeft, Math.max(bounds.minLeft, bounds.defaultLeft)),
    }));
  }, [bounds.defaultLeft, bounds.minLeft, bounds.maxLeft]);

  const resetRightWidth = useCallback(() => {
    setRawSizes((prev) => ({
      ...prev,
      rightWidth: Math.min(
        bounds.maxRight,
        Math.max(bounds.minRight, bounds.defaultRight)
      ),
    }));
  }, [bounds.defaultRight, bounds.minRight, bounds.maxRight]);

  const resetTimelineHeight = useCallback(() => {
    setRawSizes((prev) => ({
      ...prev,
      timelineHeight: Math.min(
        bounds.maxTimeline,
        Math.max(bounds.minTimeline, bounds.defaultTimeline)
      ),
    }));
  }, [bounds.defaultTimeline, bounds.minTimeline, bounds.maxTimeline]);

  return {
    sizes,
    bounds,
    viewport,
    updateLeftWidth,
    updateRightWidth,
    updateTimelineHeight,
    resetLeftWidth,
    resetRightWidth,
    resetTimelineHeight,
  };
}
