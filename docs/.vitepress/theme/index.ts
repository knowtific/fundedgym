// The doc center wears FundedGym's brand: VitePress's default theme with our colours and fonts.
// The fonts are plain files in docs/public/fonts (scripts/site/docs-fonts.mjs), preloaded by the
// config, so reading never waits for them and text never jumps when they arrive.
import DefaultTheme from 'vitepress/theme-without-fonts';
import { inBrowser, type Theme } from 'vitepress';
import { setupLightbox } from './lightbox';
import './custom.css';

export default {
  extends: DefaultTheme,
  // Screenshots open full size in a modal when clicked (lightbox.ts).
  enhanceApp() {
    if (inBrowser) setupLightbox();
  },
} satisfies Theme;
