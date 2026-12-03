// The doc center wears FundedGym's brand: VitePress's default theme with our colours and fonts.
// The fonts are plain files in docs/public/fonts (scripts/site/docs-fonts.mjs), preloaded by the
// config, so reading never waits for them and text never jumps when they arrive.
import DefaultTheme from 'vitepress/theme-without-fonts';
import './custom.css';

export default DefaultTheme;
