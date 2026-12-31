// CARC homepage hero: Route 66 outside Albuquerque in 1959, as a live three.js scene.
//
// This is the entry point web/index.html loads once the page has finished; the scene itself is
// gg-hero/scene.js. WebGPU is tried first, then the same scene in WebGL2. The page is already
// showing gg-hero/still-<season>-<day|night>.webp, and keeps it if neither works.
//
// The scene: a Googie neon sign for CARC, Lobo and Sparky in a turquoise 1959 Eldorado Biarritz,
// ray-traced mesas and mountains, and at night the 6,300 brightest stars over Albuquerque in their
// true places. Each season has its own light, plants and weather.
const V = new URL(import.meta.url).search; // the page's ?v=..., passed on to every file of the hero
const SEASONS = ['Winter', 'Spring', 'Summer', 'Fall'];

/**
 * @param {object} o
 * @param {HTMLElement} o.hero      the hero section (pointer parallax)
 * @param {HTMLElement} o.host      element the canvas goes into
 * @param {HTMLElement} o.overlay   wraps the copy; when it lies over the picture, the car and sign keep clear of the panel
 * @param {HTMLElement} o.panel     the copy itself
 * @param {{motion: HTMLButtonElement, season: HTMLButtonElement}} o.controls
 * @param {() => boolean} o.isDark  current site theme
 * @param {number} o.season         0 winter, 1 spring, 2 summer, 3 fall: the season of the picture already showing
 */
export async function startHero({ hero, host, overlay, panel, controls, isDark, season }) {
  const today = season,
    still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let night,
    running = !still,
    live = null;
  const { start } = await import(`./gg-hero/scene.js${V}`);

  let why = null;
  for (const forceWebGL of [false, true]) {
    let gpuError = '',
      s = null;
    night = isDark();
    try {
      s = await start({
        host,
        hero,
        overlay,
        panel,
        season,
        night,
        still,
        forceWebGL,
        onError: m => {
          gpuError ||= m;
        },
      });
      s.run(running);
      await s.probe();
      await s.settle();
      const frame = await s.probe();
      if (gpuError) throw new Error(gpuError);
      if (!frame.ok && !forceWebGL) throw new Error('WebGPU drew an empty frame');
      live = s;
      break;
    } catch (e) {
      why = e;
      s?.stop();
      host.querySelectorAll('canvas').forEach(c => c.remove());
    }
  }
  if (!live) throw why;
  hero.dataset.renderer = live.backend.toLowerCase();
  host.classList.add('gg-live');

  // controls: pause/play (WCAG 2.2.2) and a season preview
  const { motion, season: seasonBtn } = controls;
  const sync = () => {
    seasonBtn.hidden = false;
    seasonBtn.textContent = SEASONS[season];
    seasonBtn.setAttribute(
      'aria-label',
      `Season: ${SEASONS[season]}${season === today ? ', matching today' : ''}. Show ${SEASONS[(season + 1) % 4].toLowerCase()}`,
    );
    motion.textContent = running ? 'Pause' : 'Play';
  };
  const show = () => live.set(season, night).catch(e => console.warn('CARC hero: could not load that season', e));
  seasonBtn.addEventListener('click', () => {
    season = (season + 1) % 4;
    sync();
    show();
  });
  motion.addEventListener('click', () => {
    running = !running;
    live.run(running);
    sync();
  });
  // follow the site's day/night toggle (data-theme on <html>)
  const follow = () => {
    if (isDark() !== night) {
      night = !night;
      show();
    }
  };
  new MutationObserver(follow).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  sync();
  follow(); // the theme may have changed while the scene was loading
}
