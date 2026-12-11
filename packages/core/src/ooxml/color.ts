import { localName, type XmlNode } from "./xml";

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const toLinear = (value: number) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
const toGamma = (value: number) => value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
type Triple = [number, number, number];

function toHsl([r, g, b]: Triple): Triple {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), range = max - min, lightness = (max + min) / 2;
  if (!range) return [0, 0, lightness];
  const hue = max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return [hue, range / (1 - Math.abs(2 * lightness - 1)), lightness];
}
function fromHsl([hue, saturation, lightness]: Triple): Triple {
  const reach = saturation * Math.min(lightness, 1 - lightness);
  return [0, 8, 4].map(step => {
    const position = (step + hue * 2) % 12;
    return lightness - reach * Math.max(-1, Math.min(position - 3, 9 - position, 1));
  }) as Triple;
}

/** Apply the DrawingML adjustments below a colour element, in document order.
 * Transparency belongs to the fill and stays with the caller. `unsupported` reports
 * adjustments that were left out, so that the caller can mention the approximation. */
export function applyOfficeColorTransforms(color: string, transforms: readonly XmlNode[]): { color: string; unsupported: boolean } {
  if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) throw new TypeError("Office colour adjustments require a #RRGGBB colour");
  let rgb = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255) as Triple, unsupported = false, changed = false;
  for (const transform of transforms) {
    const name = localName(transform.name), text = transform.attributes.val ?? "";
    if (name === "alpha") continue;
    const value = /^-?\d+$/.test(text) ? Number(text) / 100000 : /^-?\d+(?:\.\d+)?%$/.test(text) ? parseFloat(text) / 100 : NaN;
    if (!Number.isFinite(value)) { unsupported = true; continue; }
    if (name === "shade" || name === "tint") {
      // Both blend the light itself, towards black and white, rather than the stored channel values.
      const share = clamp(value);
      rgb = rgb.map(channel => clamp(toGamma(toLinear(channel) * share + (name === "tint" ? 1 - share : 0)))) as Triple;
    } else if (/^(?:lum|sat)(?:Mod|Off)$/.test(name)) {
      const hsl = toHsl(rgb), index = name.startsWith("lum") ? 2 : 1;
      hsl[index] = clamp(name.endsWith("Mod") ? hsl[index] * value : hsl[index] + value);
      rgb = fromHsl(hsl);
    } else { unsupported = true; continue; }
    changed = true;
  }
  return { color: changed ? `#${rgb.map(channel => Math.round(clamp(channel) * 255).toString(16).padStart(2, "0")).join("").toUpperCase()}` : color, unsupported };
}
