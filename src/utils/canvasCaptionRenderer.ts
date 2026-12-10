import { CaptionStyleConfig, TranscriptSegment } from '../types/editor';
import { splitWordsIntoLines } from './captionsParser';

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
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

export function drawVideoFrameContain(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  canvasWidth: number,
  canvasHeight: number
) {
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;

  const scale = Math.min(canvasWidth / vw, canvasHeight / vh);
  const drawW = vw * scale;
  const drawH = vh * scale;
  const drawX = (canvasWidth - drawW) / 2;
  const drawY = (canvasHeight - drawH) / 2;

  ctx.drawImage(video, drawX, drawY, drawW, drawH);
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
  ctx: CanvasRenderingContext2D,
  letterSpacingPx: number
): boolean {
  const extCtx = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in extCtx) {
    extCtx.letterSpacing = `${letterSpacingPx}px`;
    return true;
  }
  return false;
}

function measureTextWithSpacing(
  ctx: CanvasRenderingContext2D,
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
  ctx: CanvasRenderingContext2D,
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

export async function ensureCaptionFontsLoaded(fontFamily: string): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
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
}

export function renderCaptionOnCanvas(
  ctx: CanvasRenderingContext2D,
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
    const shrinkFactor = Math.max(0.55, maxContentWidth / layout.maxLineWidth);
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
