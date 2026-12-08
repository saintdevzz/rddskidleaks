import { LiquidGlass } from 'https://cdn.jsdelivr.net/npm/@ybouane/liquidglass@1.0.3/dist/index.js';

LiquidGlass.init({
    root: document.body,
    glassElements: document.querySelectorAll('.glass'),
    defaults: { blurAmount: 0.55, refraction: 0.35, chromAberration: 0.03, edgeHighlight: 0.18, specular: 0.35, fresnel: 0.7, cornerRadius: 14, zRadius: 20, saturation: 0.1, tintStrength: 0, brightness: 0.02, shadowOpacity: 0.25, shadowSpread: 18, shadowOffsetY: 2 }
});
