import type { SlideCanvasContext } from './canvas-types.ts';
import type { SlideTextRun } from './model.ts';

export function paintTextDecoration<Path, Image>(
  ctx: SlideCanvasContext<Path, Image>,
  run: SlideTextRun,
  text: string,
  x: number,
  baseline: number,
  width: number,
) {
  if (!run.underline && !run.strike) return;
  ctx.save();
  ctx.strokeStyle = run.color;
  const unit = Math.max(0.6, run.fontSize / 24);
  function rule(y: number, style: string) {
    const heavy = style.endsWith('Heavy') || style === 'heavy';
    ctx.lineWidth = heavy ? unit * 2 : unit;
    ctx.lineCap = 'butt';
    ctx.setLineDash(style.startsWith('dotted') ? [unit, unit] :
      style.startsWith('dashLong') ? [8 * unit, 3 * unit] :
      style.startsWith('dash') ? [4 * unit, 2 * unit] : []);
    ctx.beginPath();
    ctx.moveTo(x, y);
    if (style.startsWith('wavy')) {
      // Each half-wave has a peak and a return to the baseline.
      const step = Math.max(unit, width / (32 * Math.max(1, text.length)));
      for (let i = 1; i * step < width; i++)
        ctx.lineTo(x + i * step, y + Math.sin(i * Math.PI / 2) * unit);
    }
    ctx.lineTo(x + width, y);
    ctx.stroke();
  }
  if (run.underline && (run.underlineStyle !== 'words' || text.trim())) {
    const style = run.underlineStyle ?? 'sng';
    const y = baseline + run.fontSize * 0.1;
    rule(y, style);
    if (style === 'dbl' || style === 'wavyDbl') rule(y + unit * (style === 'dbl' ? 2 : 3), style);
  }
  if (run.strike) {
    const y = baseline - run.fontSize * 0.3;
    rule(y, 'sng');
    if (run.doubleStrike) rule(y + 2 * unit, 'sng');
  }
  ctx.restore();
}
