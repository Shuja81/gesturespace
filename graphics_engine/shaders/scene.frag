#version 330 core
// uMode: 0 lit object, 1 flat colour (outlines, target ring), 2 floor, 3 soft shadow
in vec3 vWorld;
in vec3 vNormal;
in vec3 vLocal;
uniform int uMode;
uniform vec4 uColour;
uniform vec3 uCamPos;
uniform float uGlow;
uniform float uTime;
out vec4 frag;

const vec3 kLightDir = normalize(vec3(-0.45, 0.85, 0.35));
const vec3 kSky = vec3(0.094, 0.110, 0.133);

float gridLine(vec2 p, float spacing, float width) {
    vec2 g = abs(fract(p / spacing - 0.5) - 0.5) / fwidth(p / spacing);
    return 1.0 - clamp(min(g.x, g.y) / width, 0.0, 1.0);
}

void main() {
    if (uMode == 1) { frag = uColour; return; }
    if (uMode == 3) {
        float d = length(vLocal.xz);
        frag = vec4(0.0, 0.0, 0.0, uColour.a * smoothstep(1.0, 0.0, d));
        return;
    }
    if (uMode == 2) {
        float r = length(vWorld.xz);
        vec3 base = mix(vec3(0.133, 0.157, 0.192), vec3(0.094, 0.110, 0.133), smoothstep(2.0, 16.0, r));
        float g = gridLine(vWorld.xz, 1.0, 1.1) * 0.09 + gridLine(vWorld.xz, 5.0, 1.4) * 0.14;
        // The workspace boundary the objects are confined to.
        vec2 b = abs(vWorld.xz) - vec2(7.6, 5.6);
        float edge = 1.0 - clamp(min(abs(max(b.x, b.y)) / fwidth(max(b.x, b.y)), 1.0) , 0.0, 1.0);
        vec3 col = base + vec3(g) + vec3(0.306, 0.659, 0.871) * edge * 0.45 * step(max(b.x, b.y), 0.05);
        float fade = smoothstep(26.0, 8.0, r);
        frag = vec4(mix(kSky, col, fade), 1.0);
        return;
    }
    vec3 n = normalize(vNormal);
    if (!gl_FrontFacing) n = -n;
    vec3 v = normalize(uCamPos - vWorld);
    vec3 h = normalize(kLightDir + v);
    float diff = max(dot(n, kLightDir), 0.0);
    float spec = pow(max(dot(n, h), 0.0), 48.0) * 0.35;
    float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.25;
    float hemi = 0.5 + 0.5 * n.y;
    // Soft stripes in object space make rotation easy to see on every shape.
    float stripe = smoothstep(0.42, 0.5, abs(fract(vLocal.x * 2.2) - 0.5));
    vec3 albedo = mix(uColour.rgb, uColour.rgb * 0.82, stripe * 0.55);
    vec3 col = albedo * (0.24 * hemi + 0.82 * diff) + vec3(spec) + vec3(0.45, 0.72, 0.90) * rim;
    col += uColour.rgb * uGlow * (0.18 + 0.07 * sin(uTime * 6.0));
    frag = vec4(col, 1.0);
}
