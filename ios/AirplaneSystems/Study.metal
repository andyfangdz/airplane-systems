#include <metal_stdlib>
using namespace metal;

struct GridUniforms {
    float4x4 projection;
    float4 color;
    float4 plane; // Ground height and minor spacing in metres.
};
struct GridRaster {
    float4 position [[position]];
    float2 cell;
    float4 color [[flat]];
};

vertex GridRaster gridVertex(uint id [[vertex_id]], constant GridUniforms &grid [[buffer(2)]]) {
    float2 cell = float2((id & 1) ? 20 : -20, (id & 2) ? 20 : -20);
    float2 world = cell * grid.plane.y;
    return {grid.projection * float4(world.x, grid.plane.x, world.y, 1), cell, grid.color};
}

float gridLines(float2 cell, float2 pixel, float width) {
    float2 distance = abs(fract(cell - 0.5) - 0.5) / max(pixel, 1e-6);
    return saturate(1 - min(distance.x, distance.y) / width);
}

fragment float4 gridFragment(GridRaster in [[stage_in]]) {
    float2 pixel = fwidth(in.cell);
    float minorFade = 1 - smoothstep(0.12, 0.3, max(pixel.x, pixel.y));
    float minor = gridLines(in.cell, pixel, 1.25) * minorFade;
    float major = gridLines(in.cell / 5, pixel / 5, 1.75);
    float fade = 1 - smoothstep(5.4, 18.0, length(in.cell));
    return float4(in.color.rgb, in.color.a * max(0.7 * minor, major) * fade);
}

// Matches Export/mesh.mjs. Adjacent vertices from the same part share a transform.
struct Vertex {
    packed_float3 point;
    char4 normal;
    uint part;
    ushort2 uv;
};

struct Appearance {
    float4x4 transform;
    float4 color;
    float4 flags; // render pass, pickable, highlight, displacement weight (-1 paint, -2/-3 cockpit)
};
struct Uniforms {
    float4x4 projection;
    float4 eye;
    float4 pass; // opaque (0), transparent (1), picking solid (2) or shell (3), NDC pick position and scale
};
struct Raster {
    float4 position [[position]];
    float3 normal;
    float3 view;
    float4 color;
    float highlight;
    float display;
    float2 uv;
};

vertex Raster studyVertex(uint id [[vertex_id]],
                          device const Vertex *vertices [[buffer(0)]],
                          device const Appearance *parts [[buffer(1)]],
                          constant Uniforms &frame [[buffer(2)]],
                          device const packed_float3 *delta [[buffer(3)]]) {
    Vertex v = vertices[id];
    Appearance part = parts[v.part];
    bool pick = frame.pass.x >= 2;
    Raster out = {};
    float layer = pick ? frame.pass.x - 2 : frame.pass.x;
    if (part.flags.x != layer || (pick && part.flags.y == 0)) {
        out.position = float4(0, 0, -1, 1);
        return out;
    }
    float3 p = float3(v.point);
    if (part.flags.w > 0) p += float3(delta[id]) * part.flags.w;
    float4 world = part.transform * float4(p, 1);
    out.position = frame.projection * world;
    if (pick) {
        out.position.xy = (out.position.xy - frame.pass.yz * out.position.w) * frame.pass.w;
        uint code = v.part + 1;
        out.color = float4(float(code & 255), float((code >> 8) & 255), 0, 255) / 255.0;
        out.highlight = -1;
        return out;
    }
    out.view = frame.eye.xyz - world.xyz;
    out.normal = (part.transform * float4(float3(v.normal.xyz) / 127.0, 0)).xyz;
    out.color = part.color;
    out.highlight = part.flags.z;
    out.display = part.flags.w < -1 ? -part.flags.w - 1 : 0;
    out.uv = part.flags.w < 0 ? float2(v.uv) / 65535.0 : float2(-1);
    return out;
}

fragment float4 studyFragment(Raster in [[stage_in]], texture2d<float> paint [[texture(0)]],
                              texture2d<float> cockpit [[texture(1)]],
                              texture2d<float> faces [[texture(2)]]) {
    constexpr sampler linearPaint(coord::normalized, address::clamp_to_edge, filter::linear, mip_filter::linear);
    if (in.highlight < 0) return in.color;
    float3 n = normalize(in.normal);
    float3 v = normalize(in.view);
    if (in.display > 0) {
        if (dot(n,v) < 0) discard_fragment();
        if (in.display > 2.5) return faces.sample(linearPaint, in.uv);
        float2 uv = float2((in.uv.x + in.display - 1) * 0.5, in.uv.y);
        return cockpit.sample(linearPaint, uv);
    }
    bool inside = dot(n,v) < 0;
    if (inside) n = -n;
    // From the cabin, glass is clear. A lower alpha marks the windows painted on the skin.
    if (inside && in.color.a > 2.5) discard_fragment();
    if (inside && in.color.a > 1 && in.uv.x >= 0 && paint.sample(linearPaint, in.uv).a < 0.95) discard_fragment();
    float3 light = normalize(float3(0.4, 0.85, 0.45));
    float diffuse = 0.56 + 0.34 * saturate(dot(n,light)) + 0.18 * saturate(dot(n,v));
    float shine = pow(saturate(dot(n,normalize(light+v))), 28.0) * 0.17;
    float rim = pow(1.0 - saturate(dot(n,v)), 2.0);
    float3 albedo = in.uv.x >= 0 && !(inside && in.color.a > 1) ? paint.sample(linearPaint, in.uv).rgb : in.color.rgb;
    float3 rgb = albedo * diffuse + shine + rim * (0.10 + in.highlight * 0.32);
    float alpha = in.color.a < 1 ? in.color.a * (0.44 + 1.6 * rim) : 1;
    return float4(rgb, saturate(alpha));
}
