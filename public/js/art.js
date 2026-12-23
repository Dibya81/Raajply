// Photographs of real wood used as small thumbnails, in place of drawings.
const pic = (n, ext = 'jpg') => `<img src="/img/app/${n}.${ext}" alt="" width="40" height="40" loading="lazy" decoding="async">`;
const BY_CATEGORY = { 'Teak decorative': 't-teak', Shuttering: 't-wenge', 'Block board': 't-oak', 'BWP Marine': 't-walnut' };

/** Thumbnail for a product: its face wood, or the edge of a plywood stack. */
export function productArt(p) {
  if (p.category === 'By-products') return pic('t-log', 'png');
  return pic(BY_CATEGORY[p.category] || 't-ply');
}
export function speciesArt(s) { return pic(/teak/i.test(s.name) ? 't-teak' : /pine/i.test(s.name) ? 't-pine' : 't-oak'); }
export function logArt() { return pic('t-log', 'png'); }
/** The end of a log, for use inside an <svg viewBox="0 0 100 100">. */
export function rings() { return '<image href="/img/app/t-log.png" width="100" height="100"/>'; }
