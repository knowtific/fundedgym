/**
 * Screenshots in the docs are drawn at the text column's width, which makes a full-window capture
 * hard to read. Clicking one (or Enter when it has focus) opens it in a modal at up to its real size.
 * A picture still bigger than the window fits it first; clicking it then shows it at 100% and the
 * modal scrolls. The arrow keys and the buttons step through the page's pictures; Esc, the close
 * button or a click beside the picture closes it.
 *
 * A native <dialog>: it traps focus, closes on Esc and gives focus back, with no library. The
 * pictures it can open are the ones config.mts marks with data-zoom (local pictures, not links).
 */
const SELECTOR = '.vp-doc img[data-zoom]';

export function setupLightbox(): void {
  let dialog: HTMLDialogElement | null = null;
  let big: HTMLImageElement;
  let caption: HTMLElement;
  let counter: HTMLElement;
  let images: HTMLImageElement[] = [];
  let index = 0;

  function build(): HTMLDialogElement {
    const d = document.createElement('dialog');
    d.className = 'fg-lightbox';
    d.innerHTML = `
      <div class="fg-lightbox-stage"><img alt="" decoding="async" /></div>
      <div class="fg-lightbox-bar">
        <button type="button" class="fg-lightbox-btn" data-step="-1" aria-label="Previous picture">&#8249;</button>
        <p class="fg-lightbox-caption"><span></span> <span class="fg-lightbox-count"></span></p>
        <button type="button" class="fg-lightbox-btn" data-step="1" aria-label="Next picture">&#8250;</button>
      </div>
      <button type="button" class="fg-lightbox-btn fg-lightbox-close" aria-label="Close">&#215;</button>`;
    big = d.querySelector('img')!;
    caption = d.querySelector('.fg-lightbox-caption span')!;
    counter = d.querySelector('.fg-lightbox-count')!;

    d.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const step = t.closest<HTMLElement>('[data-step]');
      if (step) return go(Number(step.dataset.step));
      if (t.closest('.fg-lightbox-close')) return d.close();
      // The picture itself switches between "fit the window" and 100% when it is bigger than the window.
      if (t === big) {
        if (d.classList.contains('can-zoom')) d.classList.toggle('is-actual');
        return;
      }
      // Anywhere else (the dark area around the picture) closes, like most image viewers.
      if (!t.closest('.fg-lightbox-bar')) d.close();
    });
    d.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
    });
    d.addEventListener('close', () => {
      document.documentElement.classList.remove('fg-lightbox-open');
      big.removeAttribute('src');
    });
    // Whether the picture fits is only known once it is laid out at the window's size.
    big.addEventListener('load', measure);
    window.addEventListener('resize', () => d.open && measure());
    document.body.append(d);
    return d;
  }

  function measure(): void {
    if (!dialog || dialog.classList.contains('is-actual')) return;
    const fits = big.naturalWidth <= big.clientWidth + 1 && big.naturalHeight <= big.clientHeight + 1;
    dialog.classList.toggle('can-zoom', !fits);
  }

  function show(): void {
    const src = images[index];
    dialog!.classList.remove('is-actual', 'can-zoom');
    // Width and height up front, so the modal does not jump while the full picture loads.
    for (const a of ['width', 'height'] as const) {
      const v = src.getAttribute(a);
      if (v) big.setAttribute(a, v);
      else big.removeAttribute(a);
    }
    big.src = src.currentSrc || src.src;
    big.alt = src.alt;
    caption.textContent = src.alt;
    counter.textContent = images.length > 1 ? `${index + 1} / ${images.length}` : '';
    dialog!.classList.toggle('is-single', images.length < 2);
    if (big.complete) measure();
  }

  function go(step: number): void {
    if (images.length < 2) return;
    index = (index + step + images.length) % images.length;
    show();
  }

  function open(img: HTMLImageElement): void {
    images = Array.from(document.querySelectorAll<HTMLImageElement>(SELECTOR));
    index = Math.max(0, images.indexOf(img));
    dialog ??= build();
    document.documentElement.classList.add('fg-lightbox-open');
    dialog.showModal();
    show();
  }

  document.addEventListener('click', (e) => {
    const img = (e.target as HTMLElement).closest<HTMLImageElement>(SELECTOR);
    if (img) open(img);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const img = (e.target as HTMLElement).closest?.<HTMLImageElement>(SELECTOR);
    if (!img) return;
    e.preventDefault();
    open(img);
  });
}
