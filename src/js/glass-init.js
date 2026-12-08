import { LiquidGlass } from 'https://cdn.jsdelivr.net/npm/@ybouane/liquidglass@1.0.3/dist/index.js';

LiquidGlass.init({
    root: document.body,
    glassElements: document.querySelectorAll('.glass'),
    defaults: { blurAmount: 0.4, refraction: 0.6, chromAberration: 0.03, edgeHighlight: 0.05, specular: 0, fresnel: 1, cornerRadius: 14, zRadius: 16, saturation: 0, tintStrength: 0, brightness: -0.3, shadowOpacity: 0.3, shadowSpread: 10, shadowOffsetY: 1 }
});
