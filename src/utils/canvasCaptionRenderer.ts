import { CaptionStyleConfig, TranscriptSegment } from '../types/editor';
import { splitWordsIntoLines } from './captionsParser';

type AnyCanvas2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function drawRoundedRectPath(
  ctx: AnyCanvas2DContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function getSourceDimensions(source: CanvasImageSource): { width: number; height: number } {
  if (typeof HTMLVideoElement !== 'undefined' && source instanceof HTMLVideoElement) {
    return { width: source.videoWidth, height: source.videoHeight };
  }
  if (typeof VideoFrame !== 'undefined' && source instanceof VideoFrame) {
    return {
      width: source.displayWidth || source.codedWidth,
      height: source.displayHeight || source.codedHeight,
    };
  }
  const sized = source as { width?: number; height?: number };
  return {
    width: typeof sized.width === 'number' ? sized.width : 0,
    height: typeof sized.height === 'number' ? sized.height : 0,
  };
}

export function drawVideoFrameContain(
  ctx: AnyCanvas2DContext,
  source: CanvasImageSource,
  canvasWidth: number,
  canvasHeight: number
) {
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  const { width: vw, height: vh } = getSourceDimensions(source);
  if (!vw || !vh) return;

  const scale = Math.min(canvasWidth / vw, canvasHeight / vh);
  const drawW = vw * scale;
  const drawH = vh * scale;
  const drawX = (canvasWidth - drawW) / 2;
  const drawY = (canvasHeight - drawH) / 2;

  ctx.drawImage(source, drawX, drawY, drawW, drawH);
}

interface PositionedWord {
  text: string;
  globalIdx: number;
  x: number;
  width: number;
  isEmoji: boolean;
}

interface MeasuredLine {
  items: PositionedWord[];
  totalWidth: number;
}

function setCanvasLetterSpacing(
  ctx: AnyCanvas2DContext,
  letterSpacingPx: number
): boolean {
  const extCtx = ctx as AnyCanvas2DContext & { letterSpacing?: string };
  if ('letterSpacing' in extCtx) {
    extCtx.letterSpacing = `${letterSpacingPx}px`;
    return true;
  }
  return false;
}

function measureTextWithSpacing(
  ctx: AnyCanvas2DContext,
  text: string,
  letterSpacingPx: number,
  nativeSpacingSupported: boolean
): number {
  if (nativeSpacingSupported || letterSpacingPx === 0 || text.length <= 1) {
    return ctx.measureText(text).width;
  }
  let width = 0;
  for (let i = 0; i < text.length; i++) {
    width += ctx.measureText(text[i]).width;
    if (i < text.length - 1) width += letterSpacingPx;
  }
  return width;
}

function drawTextRun(
  ctx: AnyCanvas2DContext,
  text: string,
  x: number,
  y: number,
  letterSpacingPx: number,
  nativeSpacingSupported: boolean,
  mode: 'fill' | 'stroke'
) {
  if (nativeSpacingSupported || letterSpacingPx === 0 || text.length <= 1) {
    if (mode === 'stroke') {
      ctx.strokeText(text, x, y);
    } else {
      ctx.fillText(text, x, y);
    }
    return;
  }

  let cursorX = x;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (mode === 'stroke') {
      ctx.strokeText(ch, cursorX, y);
    } else {
      ctx.fillText(ch, cursorX, y);
    }
    cursorX += ctx.measureText(ch).width + letterSpacingPx;
  }
}

export const STUDIO_GOOGLE_FONTS_CSS_URL =
  'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@700;800&family=Bricolage+Grotesque:wght@600;700;800&family=JetBrains+Mono:wght@400;500;600&family=Oswald:wght@600;700&family=Outfit:wght@500;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';

let workerFontsInitPromise: Promise<void> | null = null;

function extractPrimaryFontName(fontFamily: string): string {
  const first = fontFamily.split(',')[0] ?? '';
  return first.replace(/["']/g, '').trim().toLowerCase();
}

export async function ensureWorkerCaptionFontsLoaded(
  fontFamily: string
): Promise<void> {
  const workerFonts = (self as unknown as { fonts?: FontFaceSet }).fonts;
  if (!workerFonts || typeof FontFace === 'undefined') return;

  if (!workerFontsInitPromise) {
    workerFontsInitPromise = (async () => {
      try {
        const res = await fetch(STUDIO_GOOGLE_FONTS_CSS_URL);
        if (!res.ok) return;
        const css = await res.text();
        const targetPrimary = extractPrimaryFontName(fontFamily);

        const blocks = css.match(/@font-face\s*\{[^}]+\}/g) ?? [];
        const loadPromises: Promise<void>[] = [];

        for (const block of blocks) {
          const familyMatch = block.match(/font-family:\s*([^;]+);/i);
          const srcMatch = block.match(/src:\s*(url\([^)]+\)[^;]*);/i);
          if (!familyMatch || !srcMatch) continue;

          const cleanFamily = familyMatch[1].replace(/["']/g, '').trim();
          // Load matching font family immediately (and skip unused families unless needed)
          if (targetPrimary && cleanFamily.toLowerCase() !== targetPrimary) {
            continue;
          }

          const weightMatch = block.match(/font-weight:\s*([^;]+);/i);
          const styleMatch = block.match(/font-style:\s*([^;]+);/i);
          const rangeMatch = block.match(/unicode-range:\s*([^;]+);/i);

          const descriptors: FontFaceDescriptors = {
            weight: weightMatch ? weightMatch[1].trim() : '400',
            style: styleMatch ? styleMatch[1].trim() : 'normal',
            ...(rangeMatch ? { unicodeRange: rangeMatch[1].trim() } : {}),
          };

          const face = new FontFace(cleanFamily, srcMatch[1].trim(), descriptors);
          loadPromises.push(
            face
              .load()
              .then((loaded) => {
                workerFonts.add(loaded);
              })
              .catch(() => {})
          );
        }

        await Promise.race([
          Promise.all(loadPromises),
          new Promise<void>((resolve) => setTimeout(resolve, 2500)),
        ]);
      } catch {
        // Non-fatal: falls back to system fonts in offline environments
      }
    })();
  }

  await workerFontsInitPromise;
}

export async function ensureCaptionFontsLoaded(fontFamily: string): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await Promise.race([
        Promise.all([
          document.fonts.ready,
          document.fonts.load(`800 48px ${fontFamily}`),
          document.fonts.load(`700 48px ${fontFamily}`),
        ]),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    } catch {
      // Non-fatal: system fallback font will be used if font loading fails
    }
    return;
  }

  await ensureWorkerCaptionFontsLoaded(fontFamily);
}

export function renderCaptionOnCanvas(
  ctx: AnyCanvas2DContext,
  segment: TranscriptSegment,
  currentTime: number,
  styleConfig: CaptionStyleConfig,
  canvasWidth: number,
  canvasHeight: number
) {
  const rawWords = segment.text.trim().split(/\s+/).filter(Boolean);
  if (rawWords.length === 0) return;

  const words = styleConfig.uppercase
    ? rawWords.map((w) => w.toUpperCase())
    : rawWords;

  const effectiveLines: 1 | 2 | 3 =
    styleConfig.wordsPerCaption <= 1 || words.length <= 1
      ? 1
      : styleConfig.linesPerCaption;
  const wordLines = splitWordsIntoLines(words, effectiveLines);
  if (wordLines.length === 0) return;

  // Match preview stage proportion (~500px stage height)
  const scale = canvasHeight / 500;
  const previewFontSize = Math.max(13, Math.round(styleConfig.fontSize * 0.44));
  let fontSizePx = previewFontSize * scale;

  const segDuration = Math.max(0.1, segment.end - segment.start);
  const elapsed = Math.max(0, currentTime - segment.start);
  const segProgress = Math.min(0.999, elapsed / segDuration);
  const activeWordIdx = Math.floor(segProgress * words.length);

  // Cue-level animation entrance
  let cueAlpha = 1;
  let cueScale = 1;
  let cueSlideY = 0;

  if (styleConfig.animationType === 'fade-slide') {
    const t = Math.min(1, elapsed / 0.16);
    const eased = 1 - Math.pow(1 - t, 3);
    cueAlpha = eased;
    cueSlideY = (1 - eased) * 10 * scale;
  } else if (styleConfig.animationType === 'pop-scale') {
    const t = Math.min(1, elapsed / 0.14);
    cueScale = t < 0.7 ? 0.85 + (t / 0.7) * 0.2 : 1.05 - ((t - 0.7) / 0.3) * 0.05;
  }

  const hasBackdrop = styleConfig.backdropStyle !== 'none';
  const padX = hasBackdrop ? 12 * scale : 8 * scale;
  const padY = hasBackdrop ? 6 * scale : 2 * scale;
  const maxContentWidth = canvasWidth * 0.9 - padX * 2;
  const letterSpacingPx = styleConfig.letterSpacing * scale;
  const nativeSpacingSupported = setCanvasLetterSpacing(ctx, letterSpacingPx);

  const measureAllLines = (targetFontPx: number): {
    lines: MeasuredLine[];
    maxLineWidth: number;
    lineHeightPx: number;
    wordGapPx: number;
  } => {
    ctx.font = `800 ${targetFontPx}px ${styleConfig.fontFamily}`;
    const wordGapPx = targetFontPx * 0.28;
    const emojiGapPx = targetFontPx * 0.24;
    const lineHeightPx = targetFontPx * styleConfig.lineHeight;

    const measuredLines: MeasuredLine[] = [];
    let maxLineWidth = 0;
    let globalIdx = 0;

    wordLines.forEach((lineWords, lineIdx) => {
      const items: PositionedWord[] = [];
      let cursorX = 0;

      if (lineIdx === 0 && styleConfig.autoEmojis && segment.emoji) {
        const emojiW = ctx.measureText(segment.emoji).width;
        items.push({
          text: segment.emoji,
          globalIdx: -1,
          x: cursorX,
          width: emojiW,
          isEmoji: true,
        });
        cursorX += emojiW + emojiGapPx;
      }

      lineWords.forEach((word, wordInLineIdx) => {
        const idx = globalIdx++;
        const w = measureTextWithSpacing(
          ctx,
          word,
          letterSpacingPx,
          nativeSpacingSupported
        );
        items.push({
          text: word,
          globalIdx: idx,
          x: cursorX,
          width: w,
          isEmoji: false,
        });
        cursorX += w;
        if (wordInLineIdx < lineWords.length - 1) {
          cursorX += wordGapPx;
        }
      });

      maxLineWidth = Math.max(maxLineWidth, cursorX);
      measuredLines.push({ items, totalWidth: cursorX });
    });

    return { lines: measuredLines, maxLineWidth, lineHeightPx, wordGapPx };
  };

  let layout = measureAllLines(fontSizePx);
  if (layout.maxLineWidth > maxContentWidth && layout.maxLineWidth > 0) {
    const shrinkFactor = Math.max(0.25, maxContentWidth / layout.maxLineWidth);
    fontSizePx = fontSizePx * shrinkFactor;
    layout = measureAllLines(fontSizePx);
  }

  const boxWidth = layout.maxLineWidth + padX * 2;
  const boxHeight = layout.lines.length * layout.lineHeightPx + padY * 2;

  const anchorX = canvasWidth * (0.5 + styleConfig.positionX * 0.0088);
  const anchorY = canvasHeight * (0.5 + styleConfig.positionY * 0.0082);

  const boxX = anchorX - boxWidth * (0.5 + styleConfig.positionX * 0.01);
  const boxY = anchorY - boxHeight * (0.5 + styleConfig.positionY * 0.01) + cueSlideY;

  const centerX = boxX + boxWidth / 2;
  const centerY = boxY + boxHeight / 2;

  ctx.save();
  ctx.globalAlpha = cueAlpha;

  if (cueScale !== 1) {
    ctx.translate(centerX, centerY);
    ctx.scale(cueScale, cueScale);
    ctx.translate(-centerX, -centerY);
  }

  // Backdrop box
  if (hasBackdrop) {
    const radius = 12 * scale;
    ctx.save();
    if (styleConfig.shadowEnabled) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 16 * scale;
      ctx.shadowOffsetY = 6 * scale;
    }

    drawRoundedRectPath(ctx, boxX, boxY, boxWidth, boxHeight, radius);
    if (styleConfig.backdropStyle === 'dark') {
      ctx.fillStyle = 'rgba(11, 14, 20, 0.88)';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = Math.max(1, 1 * scale);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.stroke();
    } else if (styleConfig.backdropStyle === 'frost') {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.68)';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = Math.max(1, 1 * scale);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.stroke();
    } else if (styleConfig.backdropStyle === 'accent') {
      ctx.fillStyle = '#6366F1';
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.font = `800 ${fontSizePx}px ${styleConfig.fontFamily}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  setCanvasLetterSpacing(ctx, letterSpacingPx);

  const previewStroke = Math.max(0, Math.round(styleConfig.outlineWidth * 0.45));
  const strokeLineWidth = previewStroke * scale * 1.45;
  const wordSlotDuration = segDuration / Math.max(1, words.length);
  const wordProgress =
    (elapsed - activeWordIdx * wordSlotDuration) / Math.max(0.05, wordSlotDuration);

  layout.lines.forEach((line, lineIdx) => {
    let lineStartX: number;
    if (styleConfig.alignment === 'left') {
      lineStartX = boxX + padX;
    } else if (styleConfig.alignment === 'right') {
      lineStartX = boxX + boxWidth - padX - line.totalWidth;
    } else {
      lineStartX = boxX + (boxWidth - line.totalWidth) / 2;
    }

    const lineCenterY = boxY + padY + (lineIdx + 0.5) * layout.lineHeightPx;

    line.items.forEach((item) => {
      const itemCenterX = lineStartX + item.x + item.width / 2;
      const itemCenterY = lineCenterY;

      let wordScale = 1;
      const isCurrentWord = !item.isEmoji && item.globalIdx === activeWordIdx;

      if (isCurrentWord) {
        if (styleConfig.animationType === 'word-bounce') {
          wordScale = wordProgress < 0.4 ? 1 + 0.08 * (1 - wordProgress / 0.4) : 1.05;
        } else if (
          styleConfig.animationType === 'karaoke-sweep' ||
          styleConfig.animationType === 'pop-scale'
        ) {
          wordScale = 1.06;
        }
      }

      const isEmphasized =
        !item.isEmoji &&
        segment.highlightWords.some(
          (hw) => hw.toLowerCase() === item.text.toLowerCase()
        );
      const isHighlighted =
        !item.isEmoji &&
        (styleConfig.animationType === 'karaoke-sweep'
          ? item.globalIdx <= activeWordIdx
          : isEmphasized || isCurrentWord);

      const textColor = item.isEmoji
        ? '#FFFFFF'
        : isHighlighted
        ? styleConfig.highlightColor
        : styleConfig.fillColor;

      ctx.save();
      if (wordScale !== 1) {
        ctx.translate(itemCenterX, itemCenterY);
        ctx.scale(wordScale, wordScale);
        ctx.translate(-itemCenterX, -itemCenterY);
      }

      const drawX = lineStartX + item.x;

      if (styleConfig.shadowEnabled && !item.isEmoji) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
        ctx.shadowBlur = 14 * scale;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 4 * scale;
      }

      if (strokeLineWidth > 0 && !item.isEmoji) {
        ctx.lineWidth = strokeLineWidth;
        ctx.strokeStyle = styleConfig.outlineColor;
        ctx.lineJoin = 'round';
        ctx.miterLimit = 2;
        drawTextRun(
          ctx,
          item.text,
          drawX,
          lineCenterY,
          letterSpacingPx,
          nativeSpacingSupported,
          'stroke'
        );
      }

      // Clear shadow before fill pass so fill remains crisp inside stroke
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      ctx.fillStyle = textColor;
      drawTextRun(
        ctx,
        item.text,
        drawX,
        lineCenterY,
        letterSpacingPx,
        nativeSpacingSupported,
        'fill'
      );

      if (styleConfig.underline && !item.isEmoji) {
        const underlineY = lineCenterY + fontSizePx * 0.44;
        const underlineH = Math.max(2, fontSizePx * 0.075);
        ctx.fillStyle = textColor;
        ctx.fillRect(drawX, underlineY, item.width, underlineH);
      }

      ctx.restore();
    });
  });

  setCanvasLetterSpacing(ctx, 0);
  ctx.restore();
}
